'use strict';
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

// Hjælperne sætter også testenes faste dato (LYS_TODAY), før appen hentes.
const { setup, csrfOf, productId, sendInquiry } = require('./helpers');
// Mail er sat op i disse tests (afsender og modtager), så mails faktisk afleveres til testens transportlag.
// Testtilstand og manglende afsender/modtager afprøves i test/mail.test.js.
process.env.MAIL_FROM = 'Pyntvognen <kontakt@eksempel.dk>';
process.env.NOTIFY_EMAIL = 'kontakt@eksempel.dk';
const { openDb } = require('../src/db');
const { priceFor, frontpageOccasion } = require('../src/catalog');
const inquiries = require('../src/inquiries');

describe('lejeforespørgsel fra start til slut', () => {
  let ctx;
  beforeEach(() => { ctx = setup(); });

  test('kunden kan samle pynt, vælge periode og levering og sende forespørgslen', async () => {
    const { agent, db, sent } = ctx;
    const _csrf = await csrfOf(agent);
    // To produkter og en pakke
    await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'product', id: productId(db, 'oplyst-rensdyr'), qty: 2 }).expect(302);
    await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'product', id: productId(db, 'juletrae-med-lys'), qty: 1 }).expect(302);
    const pkgId = db.get("SELECT id FROM packages WHERE slug = 'julehuset'").id;
    const added = await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'package', id: pkgId }).expect(302);
    assert.equal(added.headers.location, '/opsaetninger/julehuset#tilfoejet');
    const pkgPage = await agent.get('/opsaetninger/julehuset');
    assert.match(pkgPage.text, /Jul i forhaven er føjet til din forespørgsel/); // ordvalget i version 3: »Min forespørgsel«
    assert.match(pkgPage.text, /Vælg lejeperiode/);

    const cart = await agent.get('/forespoergsel').expect(200);
    assert.match(cart.text, /Oplyst rensdyr/);
    assert.match(cart.text, /Juletræ med lys/);
    assert.match(cart.text, /Jul i forhaven/);
    assert.match(cart.text, /class="badge">4</);

    // Ændr antal, vælg periode og levering
    const next = await agent.post('/forespoergsel').type('form').send({
      _csrf, action: 'continue', [`qty_product_${productId(db, 'oplyst-rensdyr')}`]: 1,
      start: '2026-12-01', end: '2026-12-20', fulfilment: 'levering', address: 'Nissevej 3', postcode: '8000', city: 'Aarhus C', wants_setup: '1',
    }).expect(302);
    assert.equal(next.headers.location, '/forespoergsel/oversigt');

    const overview = await agent.get('/forespoergsel/oversigt').expect(200);
    // 20 dage: rensdyr 395 + 6×15 = 485, juletræ 595 (30 dage inkl.), Julehuset 1095
    assert.match(overview.text, /485 kr\./);
    assert.match(overview.text, /2\.175 kr\./);
    assert.match(overview.text, /Det kræver et tilbud/); // »Kræver tilbud« i stedet for »Beregnes«
    assert.match(overview.text, /<li[^>]*>Levering<\/li>/);
    assert.match(overview.text, /<li[^>]*>Opsætning<\/li>/);
    assert.match(overview.text, /Depositum/);
    assert.match(overview.text, /Nissevej 3, 8000 Aarhus C/);

    // Mangler accept → dansk fejl
    const bad = await agent.post('/forespoergsel/send').type('form').send({ _csrf, name: 'Mette Jul', email: 'mette@eksempel.dk', phone: '12345678' }).expect(422);
    assert.match(bad.text, /Sæt flueben/);

    const done = await agent.post('/forespoergsel/send').type('form').send({
      _csrf, name: 'Mette Jul', email: 'mette@eksempel.dk', phone: '12 34 56 78', message: 'Ring gerne før levering', accept: '1',
    }).expect(302);
    assert.equal(done.headers.location, '/forespoergsel/tak');
    const thanks = await agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /Vi har modtaget din forespørgsel/);
    assert.match(thanks.text, /PV-2026-0001/);

    // Kurven er tømt
    const empty = await agent.get('/forespoergsel');
    assert.match(empty.text, /Din forespørgsel er tom/);

    // Gemt korrekt
    const inq = inquiries.getInquiry(db, 1);
    assert.equal(inq.status, 'modtaget');
    assert.equal(inq.fulfilment, 'levering');
    assert.equal(inq.wants_setup, 1);
    assert.equal(inq.days, 20);
    assert.equal(inq.subtotal, 485 + 595 + 1095);
    assert.equal(inq.deposit_total, 300 + 500 + 1000);
    assert.equal(inq.items.length, 3);

    // Mail til kunden og til butikken – på dansk
    assert.equal(sent.length, 2);
    const toCustomer = sent.find((m) => m.to === 'mette@eksempel.dk');
    assert.match(toCustomer.subject, /Vi har modtaget din forespørgsel \(PV-2026-0001\)/);
    assert.match(toCustomer.text, /Oplyst rensdyr/);
    assert.match(toCustomer.text, /Levering til: Nissevej 3, 8000 Aarhus C/);
    assert.match(toCustomer.html, /Jul i forhaven/);
    const toShop = sent.find((m) => m.to !== 'mette@eksempel.dk');
    assert.match(toShop.subject, /Ny forespørgsel PV-2026-0001 fra Mette Jul/);
    assert.equal(toShop.replyTo, 'mette@eksempel.dk');
    assert.match(toShop.text, /Ring gerne før levering/);
  });

  test('fejl i periode og adresse vises på dansk', async () => {
    const { agent, db } = ctx;
    const _csrf = await csrfOf(agent);
    await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'product', id: productId(db, 'skelet-160-cm') }).expect(302);
    const res = await agent.post('/forespoergsel').type('form').send({ _csrf, action: 'continue', start: '2026-11-19', end: '2026-11-10', fulfilment: 'levering', postcode: '80' }).expect(422);
    assert.match(res.text, /Lejen kan tidligst starte 22\. november 2026/);
    assert.match(res.text, /Skriv den adresse, vi skal levere til/);
    assert.match(res.text, /Skriv et postnummer med 4 cifre/);

    const res2 = await agent.post('/forespoergsel').type('form').send({ _csrf, action: 'continue', start: '2026-12-10', end: '2026-12-01' }).expect(422);
    assert.match(res2.text, /Sidste dag kan ikke ligge før første dag/);
    assert.match(res2.text, /Vælg, om du vil hente pynten eller have den leveret/);

    // Oversigten kan ikke åbnes uden gyldig periode
    const ov = await agent.get('/forespoergsel/oversigt');
    assert.equal(ov.status, 302);
  });

  test('afhentning kræver ingen adresse, og fjern-knappen virker', async () => {
    const ctx2 = ctx;
    const { res, _csrf } = await sendInquiry(ctx2, { fulfilment: 'afhentning' });
    assert.equal(res.status, 302);
    const id = productId(ctx2.db, 'oplyst-rensdyr');
    await ctx2.agent.post('/forespoergsel').type('form').send({ _csrf, action: `remove:product:${id}` }).expect(302);
    const cart = await ctx2.agent.get('/forespoergsel');
    assert.match(cart.text, /Din forespørgsel er tom/);
  });

  test('formularer uden gyldig CSRF-token afvises', async () => {
    const { agent, db } = ctx;
    await agent.get('/');
    const res = await agent.post('/forespoergsel/tilfoej').type('form').send({ kind: 'product', id: productId(db, 'oplyst-rensdyr') });
    assert.equal(res.status, 403);
    assert.match(res.text, /Siden er udløbet/);
  });
});

describe('færdige opsætninger', () => {
  // Version 4: forsiden handler om sæsonpynt med påsken først (hero, målgrupper og knapper testes i test/tilbud.test.js).
  // De gamle indgange »Find pynt til min fest« og »Start med en færdig opsætning« er taget ud – opsætningerne står nu i sæsonfeltet.
  test('forsiden viser påskens opsætning og pynt i sæsonfeltet', async () => {
    const { agent } = setup();
    const res = await agent.get('/').expect(200);
    const saeson = res.text.slice(res.text.indexOf('id="saeson"'), res.text.indexOf('</section>', res.text.indexOf('id="saeson"')));
    assert.match(saeson, /<p class="eyebrow">Pynt til påske<\/p>/);
    assert.match(saeson, /<a href="\/opsaetninger\/paaskehaven">Påske i forhaven<\/a>/);
    assert.match(saeson, /<a href="\/pynt\/paaskehare-120-cm">Påskehare 120 cm<\/a>/);
    assert.match(saeson, /<a class="btn btn-ghost" href="\/pynt\?anledning=paaske">Se påskepynt<\/a>/);
    assert.doesNotMatch(res.text, /href="\/fest"|Find pynt til min fest|Start med en færdig opsætning/);
  });

  test('gamle pyntpakke-adresser sender videre', async () => {
    const { agent } = setup();
    const r1 = await agent.get('/pyntpakker/julehuset').expect(301);
    assert.equal(r1.headers.location, '/opsaetninger/julehuset');
    const r2 = await agent.get('/pyntpakker?anledning=jul').expect(301);
    assert.equal(r2.headers.location, '/opsaetninger?anledning=jul');
  });

  test('opsætningssiden viser indhold, passer-det-oplysninger, pris for perioden og ledighed', async () => {
    const ctx = setup();
    const { agent, db } = ctx;
    const page = await agent.get('/opsaetninger/sommerfest-lille-have').expect(200);
    assert.match(page.text, /Det ser du på billedet/);
    assert.match(page.text, /Lej kun denne/);
    assert.match(page.text, /Passer opsætningen hos dig\?/);
    assert.match(page.text, /Bord, bænke, duge og service på billedet er kundens egne/);
    assert.match(page.text, /Tilføj 20 m ekstra lyskæde/);
    assert.match(page.text, /Vælg dato/);

    // 10 dage: pakken 325 + 3 × 20 = 385
    const dated = await agent.get('/opsaetninger/sommerfest-lille-have?fra=2026-12-01&til=2026-12-10').expect(200);
    assert.match(dated.text, /385 kr\. for 10 dage/);
    // Ledigheden er en uforpligtende besked (designbeskrivelsens afsnit 7.1): »Ser ledig ud«, ikke »Ledig i hele perioden«.
    assert.match(dated.text, /<strong>Ser ledig ud i perioden\.<\/strong> Vi tjekker dato, lager og bemanding, før du får et tilbud\./);
    assert.doesNotMatch(dated.text, /Ledig i hele perioden/);

    const bad = await agent.get('/opsaetninger/sommerfest-lille-have?fra=2026-11-01&til=2026-11-05').expect(200);
    assert.match(bad.text, /Lejen kan tidligst starte/);

    // Optaget når lyskæderne er booket
    db.run("UPDATE products SET quantity = 1 WHERE slug = 'lyskaede-20-m'");
    const other = request.agent(ctx.app);
    await sendInquiry({ agent: other, db }, { slug: 'lyskaede-20-m', start: '2026-12-05', end: '2026-12-06', fulfilment: 'afhentning' });
    const t = await csrfOf(other);
    await other.post('/forespoergsel/send').type('form').send({ _csrf: t, name: 'X', email: 'x@eksempel.dk', phone: '12345678', accept: '1' }).expect(302);
    inquiries.changeStatus(db, 1, 'bekraeftet');
    const busy = await agent.get('/opsaetninger/sommerfest-lille-have?fra=2026-12-01&til=2026-12-10').expect(200);
    // Siden tæller ikke lageret op og spærrer ingenting: den siger, at det ser optaget ud – og knappen virker stadig.
    assert.match(busy.text, /<strong>Ser optaget ud i perioden\.<\/strong> Du kan stadig sende en forespørgsel – så foreslår vi et alternativ\./);
    assert.match(busy.text, /Ser optaget ud i perioden – du kan stadig vælge det/); // tilvalget med ekstra lyskæde
    assert.doesNotMatch(busy.text, /er optaget\.|Kun \d+ ledig|<button\b[^>]*\sdisabled|<input\b[^>]*\sdisabled/);
  });

  // Genvejen direkte til oversigten er fjernet i version 3: kunden sendes altid til trin 1 (postnummer mangler altid).
  test('hele opsætningen med tilvalg, dato og afhentning sender altid til trin 1', async () => {
    const { agent, db } = setup();
    const _csrf = await csrfOf(agent, '/opsaetninger/sommerfest-lille-have');
    const pkg = db.get("SELECT id FROM packages WHERE slug = 'sommerfest-lille-have'");
    const addon = productId(db, 'lysbuer');
    const res = await agent.post('/forespoergsel/opsaetning').type('form')
      .send({ _csrf, id: pkg.id, addons: [String(addon), '999'], start: '2026-12-01', end: '2026-12-07', fulfilment: 'afhentning' }).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    const ov = await agent.get('/forespoergsel').expect(200);
    assert.match(ov.text, /Sommerlys i en lille have/);
    assert.match(ov.text, /Lysbuer \(sæt af 3\)/);
    assert.match(ov.text, /975 kr\./); // 325 + 650

    // Levering uden adresse: også til trin 1
    const b = request.agent(setup().app);
    const t2 = await csrfOf(b, '/opsaetninger/julehuset');
    const r2 = await b.post('/forespoergsel/opsaetning').type('form').send({ _csrf: t2, id: db.get("SELECT id FROM packages WHERE slug = 'julehuset'").id, fulfilment: 'levering' }).expect(302);
    assert.equal(r2.headers.location, '/forespoergsel');
  });

  test('»Lej kun denne« lægger delen i forespørgslen og bliver på opsætningen', async () => {
    const { agent, db } = setup();
    const _csrf = await csrfOf(agent, '/opsaetninger/julehuset');
    const back = '/opsaetninger/julehuset?fra=2026-12-01&til=2026-12-24';
    const res = await agent.post('/forespoergsel/tilfoej').type('form')
      .send({ _csrf, kind: 'product', id: productId(db, 'julemand-180-cm'), qty: 1, back, start: '2026-12-01', end: '2026-12-24' }).expect(302);
    assert.equal(res.headers.location, `${back}#tilfoejet`);
    const cart = await agent.get('/forespoergsel');
    assert.match(cart.text, /Julemand 180 cm/);
    assert.match(cart.text, /value="2026-12-24"/);
    // Ugyldig tilbage-adresse ignoreres
    const evil = await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'product', id: productId(db, 'julemand-180-cm'), back: 'https://ond.example' }).expect(302);
    assert.equal(evil.headers.location, '/pynt/julemand-180-cm#tilfoejet');
  });

  test('admin kan gemme plads, strøm, opsætningstid og tilvalg', async () => {
    const { agent, db } = setup();
    let _csrf = await csrfOf(agent, '/admin/login');
    await agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    _csrf = await csrfOf(agent, '/admin/pakker/1');
    const lk = productId(db, 'lyskaede-20-m');
    const bl = productId(db, 'bordlys-led');
    await agent.post('/admin/pakker/1').field('_csrf', _csrf).field('name', 'Sommerfest i en lille have').field('price', '350')
      .field('included_days', '7').field('active', '1').field(`qty_${lk}`, '1').field('situation', 'Til små haver')
      .field('space_needed', '8 × 4 m').field('setup_time', '30 min').field(`addon_${bl}`, '1').field(`addon_label_${bl}`, 'Flere lanterner')
      .expect(302);
    const pk = db.get('SELECT * FROM packages WHERE id = 1');
    assert.equal(pk.price, 350);
    assert.equal(pk.situation, 'Til små haver');
    assert.equal(pk.setup_time, '30 min');
    assert.deepEqual(db.all('SELECT product_id, label FROM package_addons WHERE package_id = 1').map((a) => [a.product_id, a.label]), [[bl, 'Flere lanterner']]);
  });
});

describe('ledighed og dobbeltbooking', () => {
  test('bekræftede bookinger reserverer pynten, så den ikke kan bookes dobbelt', async () => {
    const ctx = setup();
    const { db } = ctx;
    const rid = productId(db, 'julemand-180-cm'); // 2 på lager
    db.run('UPDATE products SET quantity = 2 WHERE id = :rid', { rid });

    // Kunde A ønsker 2 julemænd 1.–20. dec
    const a = request.agent(ctx.app);
    await sendInquiry({ agent: a, db }, { slug: 'julemand-180-cm', qty: 2, start: '2026-12-01', end: '2026-12-20' });
    let _csrf = await csrfOf(a);
    await a.post('/forespoergsel/send').type('form').send({ _csrf, name: 'A', email: 'a@eksempel.dk', phone: '11111111', accept: '1' }).expect(302);

    // Kunde B ønsker 1 julemand 15.–24. dec (overlapper)
    const b = request.agent(ctx.app);
    await sendInquiry({ agent: b, db }, { slug: 'julemand-180-cm', qty: 1, start: '2026-12-15', end: '2026-12-24' });
    _csrf = await csrfOf(b);
    await b.post('/forespoergsel/send').type('form').send({ _csrf, name: 'B', email: 'b@eksempel.dk', phone: '22222222', accept: '1' }).expect(302);

    // Begge er kun modtaget – intet er reserveret endnu
    assert.equal(inquiries.changeStatus(db, 1, 'bekraeftet').ok, true);
    const blocked = inquiries.changeStatus(db, 2, 'bekraeftet');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.conflicts[0].name, 'Julemand 180 cm');
    assert.equal(blocked.conflicts[0].available, 0);
    assert.equal(inquiries.getInquiry(db, 2).status, 'modtaget');

    // Ny kunde får en venlig besked om, at julemanden ser optaget ud – men kan sende alligevel (det spærrer aldrig)
    const c = request.agent(ctx.app);
    await sendInquiry({ agent: c, db }, { slug: 'julemand-180-cm', qty: 1, start: '2026-12-18', end: '2026-12-22' });
    const cart = await c.get('/forespoergsel');
    assert.match(cart.text, /Ser optaget ud i perioden – send alligevel, så foreslår vi et alternativ/);
    _csrf = await csrfOf(c);
    await c.post('/forespoergsel/send').type('form').send({ _csrf, name: 'C', email: 'c@eksempel.dk', phone: '33333333', accept: '1' }).expect(302);
    assert.equal(inquiries.getInquiry(db, 3).status, 'modtaget');
    assert.equal(inquiries.changeStatus(db, 3, 'bekraeftet').ok, false); // teamet kan stadig ikke dobbeltbooke

    // Uden for perioden er der plads
    const d = request.agent(ctx.app);
    await sendInquiry({ agent: d, db }, { slug: 'julemand-180-cm', qty: 2, start: '2026-12-21', end: '2026-12-28' });
    const ok = await d.get('/forespoergsel/oversigt');
    assert.equal(ok.status, 200);
    assert.doesNotMatch(ok.text, /optaget/);

    // Annullering frigiver pynten igen
    assert.equal(inquiries.changeStatus(db, 1, 'annulleret').ok, true);
    assert.equal(inquiries.changeStatus(db, 2, 'bekraeftet').ok, true);
  });

  test('pakker reserverer deres indhold', async () => {
    const ctx = setup();
    const { db } = ctx;
    db.run("UPDATE products SET quantity = 1 WHERE slug = 'oplyst-rensdyr'");
    const pkgId = db.get("SELECT id FROM packages WHERE slug = 'julehuset'").id;
    const a = request.agent(ctx.app);
    let _csrf = await csrfOf(a);
    await a.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'package', id: pkgId }).expect(302);
    await a.post('/forespoergsel').type('form').send({ _csrf, action: 'continue', start: '2026-12-01', end: '2026-12-24', fulfilment: 'afhentning', postcode: '4000' }).expect(302); // postnummer kræves altid
    await a.post('/forespoergsel/send').type('form').send({ _csrf, name: 'A', email: 'a@eksempel.dk', phone: '11111111', accept: '1' }).expect(302);
    assert.equal(inquiries.changeStatus(db, 1, 'bekraeftet').ok, true);

    const b = request.agent(ctx.app);
    await sendInquiry({ agent: b, db }, { slug: 'oplyst-rensdyr', start: '2026-12-10', end: '2026-12-12' });
    _csrf = await csrfOf(b);
    // Kunden kan sende alligevel – men rensdyret i pakken er reserveret, så teamet kan ikke bekræfte oven i
    await b.post('/forespoergsel/send').type('form').send({ _csrf, name: 'B', email: 'b@eksempel.dk', phone: '22222222', accept: '1' }).expect(302);
    const blocked = inquiries.changeStatus(db, 2, 'bekraeftet');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.conflicts[0].name, 'Oplyst rensdyr');
  });
});

describe('priser og sæson', () => {
  test('pris pr. ekstra dag lægges til efter de inkluderede dage', () => {
    const item = { price: 395, included_days: 14, extra_day_price: 15 };
    assert.equal(priceFor(item, 1), 395);
    assert.equal(priceFor(item, 14), 395);
    assert.equal(priceFor(item, 15), 410);
    assert.equal(priceFor(item, 30), 395 + 16 * 15);
  });

  test('forsiden følger sæsonen, men kan låses i admin', () => {
    const db = openDb(':memory:');
    require('../src/seed').seedIfEmpty(db);
    // Version 4: en ny installation viser påsken hele året – den er valgt i admin (Forside).
    assert.equal(db.getSetting('frontpage_occasion'), String(db.get("SELECT id FROM occasions WHERE slug = 'paaske'").id));
    assert.equal(frontpageOccasion(db, '2026-12-07').slug, 'paaske');
    assert.equal(frontpageOccasion(db, '2027-10-01').slug, 'paaske');
    // Står valget på »Følg sæsonen«, følger forsiden sæsonen.
    db.setSetting('frontpage_occasion', 'auto');
    assert.equal(frontpageOccasion(db, '2026-12-07').slug, 'jul');
    assert.equal(frontpageOccasion(db, '2027-01-03').slug, 'paaske'); // næste sæson efter jul
    assert.equal(frontpageOccasion(db, '2027-03-20').slug, 'paaske');
    assert.equal(frontpageOccasion(db, '2027-10-01').slug, 'halloween');
    assert.equal(frontpageOccasion(db, '2027-06-01').slug, 'sommer'); // sommersæsonen hører nu til »Have og sommer«
    const hal = db.get("SELECT id FROM occasions WHERE slug = 'halloween'").id;
    db.setSetting('frontpage_occasion', String(hal));
    assert.equal(frontpageOccasion(db, '2026-12-07').slug, 'halloween');
  });

  test('forsiden viser julepynt i december, når den følger sæsonen', async () => {
    process.env.LYS_TODAY = '2026-12-07';
    try {
      const { agent, db } = setup();
      db.setSetting('frontpage_occasion', 'auto');
      const res = await agent.get('/').expect(200);
      const saeson = res.text.slice(res.text.indexOf('id="saeson"'), res.text.indexOf('</section>', res.text.indexOf('id="saeson"')));
      assert.match(saeson, /<p class="eyebrow">Pynt til jul<\/p>/);
      assert.match(saeson, /Gør huset til det mest julede på vejen/); // sæsonens plads viser anledningens egen overskrift (afsnit 5.2)
      assert.match(saeson, /<a href="\/opsaetninger\/julehuset">Jul i forhaven<\/a>/);
      assert.doesNotMatch(res.text, /Populært/);
      assert.match(saeson, /Se julepynt/);
      // Låst til påsken (standarden i version 4) står påsken der også i december.
      db.setSetting('frontpage_occasion', String(db.get("SELECT id FROM occasions WHERE slug = 'paaske'").id));
      assert.match((await agent.get('/').expect(200)).text, /<p class="eyebrow">Pynt til påske<\/p>/);
    } finally {
      process.env.LYS_TODAY = '2026-11-20';
    }
  });
});

describe('administration', () => {
  test('kræver login og afviser forkert adgangskode', async () => {
    const { agent } = setup();
    const r = await agent.get('/admin/forespoergsler');
    assert.equal(r.status, 302);
    assert.match(r.headers.location, /^\/admin\/login/);
    const _csrf = await csrfOf(agent, '/admin/login');
    const bad = await agent.post('/admin/login').type('form').send({ _csrf, password: 'forkert' });
    assert.equal(bad.status, 401);
    assert.match(bad.text, /Forkert adgangskode/);
  });

  test('kan oprette produkt, bekræfte forespørgsel og sende bekræftelse', async () => {
    const ctx = setup();
    const { agent, db, sent } = ctx;
    // Kundeforespørgsel
    const customer = request.agent(ctx.app);
    await sendInquiry({ agent: customer, db }, { slug: 'lysbuer', qty: 1 });
    let _csrf = await csrfOf(customer);
    await customer.post('/forespoergsel/send').type('form').send({ _csrf, name: 'Bo Lys', email: 'bo@eksempel.dk', phone: '44444444', accept: '1' }).expect(302);
    sent.length = 0;

    _csrf = await csrfOf(agent, '/admin/login');
    await agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    _csrf = await csrfOf(agent, '/admin/forespoergsler/1');

    const list = await agent.get('/admin/forespoergsler').expect(200);
    assert.match(list.text, /PV-2026-0001/);
    assert.match(list.text, /Bo Lys/);

    // Nyt produkt
    const created = await agent.post('/admin/produkter/ny')
      .field('_csrf', _csrf).field('name', 'Nissedør').field('price', '75').field('included_days', '30')
      .field('quantity', '5').field('placement', 'indendoers').field('active', '1').field('summary', 'En lille dør til nissen')
      .attach('images', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), { filename: 'nisse.png', contentType: 'image/png' })
      .expect(302);
    const pid = Number(created.headers.location.split('/').pop());
    const p = db.get('SELECT * FROM products WHERE id = :pid', { pid });
    assert.equal(p.slug, 'nissedoer');
    assert.equal(p.price, 75);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM product_images WHERE product_id = :pid', { pid }).n, 1);
    await request(ctx.app).get('/pynt/nissedoer').expect(200);

    // Bekræft med endelig pris og mail
    const confirm = await agent.post('/admin/forespoergsler/1/status').type('form').send({
      _csrf, status: 'bekraeftet', delivery_price: '250', setup_price: '400', final_total: '1300', customer_note: 'Vi kommer lørdag kl. 10.', send_mail: '1',
    }).expect(302);
    assert.equal(confirm.headers.location, '/admin/forespoergsler/1');
    const inq = inquiries.getInquiry(db, 1);
    assert.equal(inq.status, 'bekraeftet');
    assert.equal(inq.final_total, 1300);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'bo@eksempel.dk');
    assert.match(sent[0].subject, /Din booking er bekræftet/);
    assert.match(sent[0].text, /Vi kommer lørdag kl\. 10\./);
    assert.match(sent[0].text, /Samlet pris: 1\.300 kr\./);

    const res = await agent.get('/admin/reservationer?fra=2026-12-01&til=2026-12-31').expect(200);
    assert.match(res.text, /PV-2026-0001/);

    // Status-filtre
    const confirmed = await agent.get('/admin/forespoergsler?status=bekraeftet').expect(200);
    assert.match(confirmed.text, /Bo Lys/);
    const cancelled = await agent.get('/admin/forespoergsler?status=annulleret').expect(200);
    assert.doesNotMatch(cancelled.text, /Bo Lys/);
  });

  test('en database fra første version opgraderes uden at miste egne rettelser', () => {
    const { DatabaseSync } = require('node:sqlite');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lol-v1-')), 'v1.db');
    // Første versions skema (uden de nye kolonner) med lidt indhold
    const db1 = new DatabaseSync(file);
    db1.exec(`CREATE TABLE products (id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', placement TEXT NOT NULL DEFAULT 'udendoers',
      price INTEGER NOT NULL DEFAULT 0, included_days INTEGER NOT NULL DEFAULT 7, extra_day_price INTEGER NOT NULL DEFAULT 0, deposit INTEGER NOT NULL DEFAULT 0, dimensions TEXT NOT NULL DEFAULT '', includes TEXT NOT NULL DEFAULT '',
      needs_power INTEGER NOT NULL DEFAULT 0, power_note TEXT NOT NULL DEFAULT '', setup TEXT NOT NULL DEFAULT 'ingen', setup_note TEXT NOT NULL DEFAULT '', quantity INTEGER NOT NULL DEFAULT 1, featured INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE packages (id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL DEFAULT 0,
      included_days INTEGER NOT NULL DEFAULT 7, extra_day_price INTEGER NOT NULL DEFAULT 0, deposit INTEGER NOT NULL DEFAULT 0, image_url TEXT NOT NULL DEFAULT '', occasion_id INTEGER,
      featured INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE occasions (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, intro TEXT NOT NULL DEFAULT '', hero_heading TEXT NOT NULL DEFAULT '', hero_text TEXT NOT NULL DEFAULT '',
      hero_image TEXT NOT NULL DEFAULT '', card_image TEXT NOT NULL DEFAULT '', button_label TEXT NOT NULL DEFAULT '', season_start TEXT NOT NULL DEFAULT '', season_end TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
      INSERT INTO occasions (slug, name) VALUES ('jul', 'Jul'), ('fest', 'Fest og bryllup');
      INSERT INTO products (slug, name, placement, price) VALUES ('lyskaede-20-m', 'Lyskæde', 'begge', 225), ('lysbuer', 'Lysbuer', 'udendoers', 650);
      INSERT INTO packages (slug, name) VALUES ('julehuset', 'Julehuset'), ('havefesten', 'Vores egen havefest');`);
    db1.close();
    const db = openDb(file);
    require('../src/seed').seedIfEmpty(db);
    const names = Object.fromEntries(db.all('SELECT slug, name FROM packages').map((p) => [p.slug, p.name]));
    assert.equal(names.julehuset, 'Jul i forhaven'); // demonavn opdateret
    assert.equal(names.havefesten, 'Vores egen havefest'); // eget navn bevaret
    assert.equal(names['sommerfest-lille-have'], 'Sommerlys i en lille have'); // ny opsætning tilføjet – med navnet fra version 4
    // Version 4: fest og bryllup er taget ud. Anledningen slettes, og den gamle havefest skjules – med ejerens eget navn.
    assert.equal(db.get("SELECT active FROM packages WHERE slug = 'havefesten'").active, 0);
    assert.equal(db.get("SELECT COUNT(*) AS n FROM occasions WHERE slug IN ('fest', 'bryllup', 'konfirmation')").n, 0);
    assert.equal(db.get("SELECT weatherproof FROM products WHERE slug = 'lysbuer'").weatherproof, 1);
    assert.ok(db.get('SELECT COUNT(*) AS n FROM package_addons').n > 0);
    assert.equal(require('../src/seed').seedIfEmpty(db), false); // kører kun én gang
  });

  test('admin-sider kan vises', async () => {
    const { agent } = setup();
    let _csrf = await csrfOf(agent, '/admin/login');
    await agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    for (const url of ['/admin/produkter', '/admin/produkter/1', '/admin/produkter/ny', '/admin/pakker', '/admin/pakker/1', '/admin/pakker/ny',
      '/admin/forside', '/admin/anledninger/1', '/admin/anledninger/ny', '/admin/beskeder', '/admin/indstillinger', '/admin/reservationer']) {
      const r = await agent.get(url);
      assert.equal(r.status, 200, url);
    }
    _csrf = await csrfOf(agent, '/admin/forside');
    await agent.post('/admin/forside').type('form').send({ _csrf, frontpage_occasion: '2', featured_products: ['1', '2'] }).expect(302);
  });
});
