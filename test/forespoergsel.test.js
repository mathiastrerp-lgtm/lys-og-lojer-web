'use strict';
// »Min forespørgsel«: kurven, trin 1, oversigten, afsendelsen og kvitteringen (designbeskrivelsens afsnit 3.4, 7.1 og 8).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

// Hjælperne sætter også testenes faste dato (LYS_TODAY = 2026-11-20), før appen hentes.
const { setup, csrfOf, productId } = require('./helpers');
// Mail er sat op i disse tests (afsender og modtager), så mails faktisk afleveres til testens transportlag.
// Testtilstand og manglende afsender/modtager afprøves i test/mail.test.js.
process.env.MAIL_FROM = 'Pyntvognen <kontakt@eksempel.dk>';
process.env.NOTIFY_EMAIL = 'kontakt@eksempel.dk';
const cartLib = require('../src/cart');
const inquiries = require('../src/inquiries');

const packageId = (db, slug) => db.get('SELECT id FROM packages WHERE slug = :slug', { slug }).id;

// Kundens cookie, som browseren ville få den: størrelsen i bytes og indholdet.
function sessionOf(res) {
  const raw = (res.headers['set-cookie'] || []).find((c) => c.startsWith('lol='));
  if (!raw) return null;
  const pair = raw.split(';')[0];
  return { bytes: Buffer.byteLength(pair), data: JSON.parse(Buffer.from(pair.slice(4), 'base64').toString('utf8')) };
}

const form = (agent, url, data) => agent.post(url).type('form').send(data);
const KONTAKT = { name: 'Mette Madsen', email: 'mette@eksempel.dk', phone: '20 30 40 50', accept: '1' };
const AFHENTNING = { action: 'continue', date_mode: 'dato', start: '2027-05-07', end: '2027-05-09', postcode: '4000', fulfilment: 'afhentning' };

// Sæsonpynten i seed-data har hverken bordbaserede pakker, tilvalg med ekstra borde eller ydelser uden fast pris. Mekanismen
// findes stadig, så testene lægger selv en lille bordpakke ind: otte bordlanterner og et skilt på staffeli, tilvalgene
// »To ekstra bordlanterner« (to borde mere pr. valg, højst fire gange) og »Tilføj lyskæde over bordene« samt ydelsen
// »Opsætning af pynt« uden fast pris. Lejeperiode efter aftale (0 dage) og intet depositum.
function bordFixtures(db) {
  const product = (slug, name, price, quantity, extra = {}) => Number(db.run(
    `INSERT INTO products (slug, name, summary, placement, price, included_days, extra_day_price, deposit, dimensions, quantity, setup_note)
     VALUES (:slug, :name, :summary, 'begge', :price, 0, 0, 0, :dimensions, :quantity, :setup_note)`,
    { slug, name, price, quantity, summary: `${name}.`, dimensions: '', setup_note: '', ...extra },
  ).lastInsertRowid);
  const lanterne = product('bordlanterne', 'Bordlanterne til ét bord', 110, 30, { dimensions: 'Højde 28 cm' });
  const skilt = product('skilt-paa-staffeli', 'Skilt på staffeli', 295, 4, { dimensions: 'Højde 150 cm · bredde 60 cm' });
  product('opsaetning-af-pynt', 'Opsætning af pynt', 0, 5, { setup_note: 'Vi sætter pynten op og tager den ned igen.' });
  const pkg = Number(db.run(
    `INSERT INTO packages (slug, name, summary, price, included_days, extra_day_price, deposit, tables, sort)
     VALUES ('lille-bordpakke', 'Lille bordpakke til otte borde', 'En bordlanterne til hvert af otte borde og et skilt ved indgangen.', 995, 0, 0, 0, 8, 99)`,
  ).lastInsertRowid);
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pkg, :pid, 8)', { pkg, pid: lanterne });
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pkg, :pid, 1)', { pkg, pid: skilt });
  const addon = `INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
                 VALUES (:pkg, :pid, :label, :sort, :quantity, :adds, :max)`;
  db.run(addon, { pkg, pid: lanterne, label: 'To ekstra bordlanterner', sort: 0, quantity: 2, adds: 2, max: 4 });
  db.run(addon, { pkg, pid: productId(db, 'lyskaede-20-m'), label: 'Tilføj lyskæde over bordene', sort: 1, quantity: 1, adds: 0, max: 1 });
}

async function start(url = '/kontakt') {
  const ctx = setup();
  bordFixtures(ctx.db);
  ctx._csrf = await csrfOf(ctx.agent, url);
  return ctx;
}

const addProduct = (ctx, slug, qty = 1) =>
  form(ctx.agent, '/forespoergsel/tilfoej', { _csrf: ctx._csrf, kind: 'product', id: productId(ctx.db, slug), qty }).expect(302);

const addAgreement = (ctx, data = { place: 'cafe', areas: '2', seasons: ['foraar', 'sommer', 'efteraar', 'jul'] }) =>
  form(ctx.agent, '/forespoergsel/aftale', { _csrf: ctx._csrf, ...data });

const step1 = (ctx, data) => form(ctx.agent, '/forespoergsel', { _csrf: ctx._csrf, ...data });
const send = (ctx, data = KONTAKT) => form(ctx.agent, '/forespoergsel/send', { _csrf: ctx._csrf, ...data });

// Hele rækken fra tabellen – alle kolonner.
const row = (db, id = 1) => ({ ...db.get('SELECT * FROM inquiries WHERE id = :id', { id }) });
const items = (db, id = 1) => db.all('SELECT * FROM inquiry_items WHERE inquiry_id = :id ORDER BY id', { id }).map((r) => ({ ...r }));

describe('kurvens hjælpere', () => {
  test('isEmpty: tom betyder ingen linjer og intet forslag', () => {
    assert.equal(cartLib.isEmpty(null), true);
    assert.equal(cartLib.isEmpty({ items: [] }), true);
    assert.equal(cartLib.isEmpty({ items: [], agreement: null }), true);
    assert.equal(cartLib.isEmpty({ items: [{ kind: 'product', id: 1, qty: 1 }] }), false);
    assert.equal(cartLib.isEmpty({ items: [], agreement: { place: 'cafe', areas: 1, seasons: ['jul'] } }), false);
  });

  test('cartCount: summen af antal + 1 for et forslag til virksomhed', () => {
    const req = (cart) => ({ session: { cart } });
    assert.equal(cartLib.cartCount({ session: {} }), 0);
    assert.equal(cartLib.cartCount(req({ items: [] })), 0);
    assert.equal(cartLib.cartCount(req({ items: [{ kind: 'product', id: 1, qty: 2 }, { kind: 'package', id: 3, qty: 1 }] })), 3);
    assert.equal(cartLib.cartCount(req({ items: [], agreement: { place: 'cafe', areas: 1, seasons: ['jul'] } })), 1);
    assert.equal(cartLib.cartCount(req({ items: [{ kind: 'product', id: 1, qty: 2 }], agreement: { place: 'cafe', areas: 1, seasons: ['jul'] } })), 3);
  });

  test('cartPeriod: kun en periode, når kunden kender datoen, og datoerne hænger sammen', () => {
    const none = { start: '', end: '', days: 0 };
    assert.deepEqual(cartLib.cartPeriod({ dateMode: 'dato', start: '2027-05-07', end: '2027-05-09' }), { start: '2027-05-07', end: '2027-05-09', days: 3 });
    assert.deepEqual(cartLib.cartPeriod({ start: '2027-05-07', end: '2027-05-07' }), { start: '2027-05-07', end: '2027-05-07', days: 1 }); // en kurv fra før dateMode
    assert.deepEqual(cartLib.cartPeriod({ dateMode: 'senere', start: '2027-05-07', end: '2027-05-09' }), none); // datoerne ligger der stadig
    assert.deepEqual(cartLib.cartPeriod({ dateMode: 'dato', start: '2027-05-09', end: '2027-05-07' }), none);
    assert.deepEqual(cartLib.cartPeriod({ dateMode: 'dato', start: '2027-05-07', end: '' }), none);
    assert.deepEqual(cartLib.cartPeriod({ dateMode: 'dato', start: 'i morgen', end: '2027-05-07' }), none);
    assert.deepEqual(cartLib.cartPeriod({ dateMode: 'dato', start: '2027-01-01', end: '9999-12-31' }), none);
    assert.deepEqual(cartLib.cartPeriod(undefined), none);
  });

  test('validateDates: for tidligt, slut før start, for længe og vrøvl giver danske fejl', () => {
    const { db } = setup();
    const ok = cartLib.validateDates(db, { start: '2026-11-22', end: '2026-11-24' }); // tidligst i dag + 2 dage
    assert.deepEqual(ok, { errors: {}, value: { start: '2026-11-22', end: '2026-11-24' }, days: 3 });

    const early = cartLib.validateDates(db, { start: '2026-11-21', end: '2026-11-24' });
    assert.equal(early.errors.start, 'Lejen kan tidligst starte 22. november 2026.');
    assert.equal(early.days, 0);
    assert.deepEqual(early.value, { start: '2026-11-21', end: '2026-11-24' }); // det indtastede bevares

    assert.equal(cartLib.validateDates(db, { start: '2026-12-10', end: '2026-12-01' }).errors.end, 'Sidste dag kan ikke ligge før første dag.');
    assert.match(cartLib.validateDates(db, { start: '2026-12-01', end: '2027-03-01' }).errors.end, /højst vare 90 dage/);
    assert.deepEqual(cartLib.validateDates(db, { start: '2026-12-01', end: '2027-02-28' }).errors, {}); // præcis 90 dage

    const junk = cartLib.validateDates(db, { start: 'i morgen', end: '2026-02-31' });
    assert.match(junk.errors.start, /Datoen er ikke gyldig/);
    assert.match(junk.errors.end, /Datoen er ikke gyldig/);
    assert.deepEqual(junk.value, { start: '', end: '' });

    const blank = cartLib.validateDates(db, {});
    assert.ok(blank.errors.start && blank.errors.end);
    assert.ok(cartLib.validateDates(db, { start: ['2026-12-01', '2026-12-02'], end: { a: 1 } }).errors.start); // ikke tekst

    // Fristerne kommer fra indstillingerne
    db.setSetting('min_lead_days', '10');
    db.setSetting('max_days', '5');
    assert.equal(cartLib.validateDates(db, { start: '2026-11-25', end: '2026-11-26' }).errors.start, 'Lejen kan tidligst starte 30. november 2026.');
    assert.match(cartLib.validateDates(db, { start: '2026-12-01', end: '2026-12-06' }).errors.end, /højst vare 5 dage/);
  });

  test('validateDelivery: postnummer altid; afhentning/levering kun med varelinjer', () => {
    const lines = { hasLines: true, hasAgreement: false };
    assert.deepEqual(cartLib.validateDelivery({ postcode: '4000', fulfilment: 'afhentning' }, lines).errors, {});
    assert.equal(cartLib.validateDelivery({ fulfilment: 'afhentning' }, lines).errors.postcode, 'Skriv dit postnummer.');
    for (const bad of ['400', '40000', '4ooo', '40 00']) {
      assert.equal(cartLib.validateDelivery({ postcode: bad, fulfilment: 'afhentning' }, lines).errors.postcode, 'Skriv et postnummer med 4 cifre.', bad);
    }
    assert.equal(cartLib.validateDelivery({ postcode: '4000' }, lines).errors.fulfilment, 'Vælg, om du vil hente pynten eller have den leveret.');
    assert.ok(cartLib.validateDelivery({ postcode: '4000', fulfilment: 'aftale' }, lines).errors.fulfilment); // kan ikke vælges af kunden

    const delivery = cartLib.validateDelivery({ postcode: '4000', fulfilment: 'levering' }, lines);
    assert.deepEqual(delivery.errors, { address: 'Skriv den adresse, vi skal levere til.', city: 'Skriv bynavnet.' });
    const full = cartLib.validateDelivery({ postcode: '4000', fulfilment: 'levering', address: ' Algade 1 ', city: 'Roskilde', wants_setup: '1' }, lines);
    assert.deepEqual(full, { errors: {}, value: { postcode: '4000', address: 'Algade 1', city: 'Roskilde', fulfilment: 'levering', wantsSetup: true, wantsTakedown: false } });

    // Kun et forslag til virksomhed: der spørges ikke om afhentning/levering, og adresse og by er valgfri
    const only = { hasLines: false, hasAgreement: true };
    assert.deepEqual(cartLib.validateDelivery({ postcode: '4000' }, only), { errors: {}, value: { postcode: '4000', address: '', city: '' } });
    assert.deepEqual(cartLib.validateDelivery({}, only).errors, { postcode: 'Skriv jeres postnummer.' }); // »I«, når det kun er et forslag
    // Begge dele: som varelinjer
    assert.ok(cartLib.validateDelivery({ postcode: '4000' }, { hasLines: true, hasAgreement: true }).errors.fulfilment);
  });

  test('forslagets navn og note følger antallet af sæsoner', () => {
    const four = cartLib.agreementLine({ place: 'cafe', areas: 2, seasons: ['jul', 'foraar', 'efteraar', 'sommer'] });
    assert.equal(four.name, 'Sæsonaftale med 4 årlige skift');
    assert.equal(four.note, 'Café eller restaurant · 2 områder · Forår, sommer, efterår og jul');
    assert.deepEqual([four.kind, four.id, four.quantity, four.unitPrice, four.linePrice, four.deposit, four.components, four.needsQuote], ['agreement', 0, 1, 0, 0, 0, [], true]);

    const two = cartLib.agreementLine({ place: 'butik', areas: 1, seasons: ['jul', 'foraar'] });
    assert.equal(two.name, 'Sæsonaftale med 2 årlige skift');
    assert.equal(two.note, 'Butik · 1 område · Forår og jul');

    const one = cartLib.agreementLine({ place: 'reception', areas: 3, seasons: ['jul'] });
    assert.equal(one.name, 'Engangsudsmykning – Jul');
    assert.equal(one.note, 'Kontor eller reception · 3 eller flere områder · Jul');

    assert.equal(cartLib.agreementLine(null), null);
    assert.equal(cartLib.agreementLine({ place: 'cafe', areas: 2, seasons: [] }), null);
  });

  test('parseAgreement: mindst én sæson, kendt sted og 1–3 områder', () => {
    assert.deepEqual(cartLib.parseAgreement({ place: 'cafe', areas: '3', seasons: 'jul' }), { errors: {}, value: { place: 'cafe', areas: 3, seasons: ['jul'] } });
    assert.deepEqual(cartLib.parseAgreement({ place: 'cafe', areas: '2', seasons: ['sommer', 'foraar', 'vinter'] }).value.seasons, ['foraar', 'sommer']);
    assert.equal(cartLib.parseAgreement({ place: 'cafe', areas: '2' }).errors.seasons, 'Vælg mindst én sæson.');
    assert.ok(cartLib.parseAgreement({ place: 'constructor', areas: '2', seasons: 'jul' }).errors.place);
    assert.ok(cartLib.parseAgreement({ place: 'cafe', areas: '4', seasons: 'jul' }).errors.areas);
    assert.ok(cartLib.parseAgreement({ place: 'cafe', areas: 'toString', seasons: 'jul' }).errors.areas);
  });
});

describe('forløb 1: bordpakken til otte borde med »To ekstra bordlanterner«', () => {
  // Felterne fra pakkesiden: uden ?borde=10 (kunden vælger selv tilvalget) og med (pakkefinderen har valgt det på forhånd).
  const VARIANTER = [
    ['tilvalget valgt på pakkesiden', (bd) => ({ [`addon_count_${bd}`]: '1' }), ''],
    ['fra en side med ?borde=10', (bd) => ({ [`addon_count_${bd}`]: '1', tables: '10', finder_occasion: 'erhverv', finder_place: 'inde' }), 'Fra pakkefinderen: Butik og erhverv · Indendørs'],
  ];
  for (const [navn, felter, context] of VARIANTER) {
    test(`${navn}: pakke × 1, bordlanterne × 2 og ti borde – helt til den gemte forespørgsel`, async () => {
      const ctx = await start('/opsaetninger/lille-bordpakke');
      const { agent, db, sent } = ctx;
      const pkg = packageId(db, 'lille-bordpakke');
      const bd = productId(db, 'bordlanterne');
      const added = await form(agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: pkg, ...felter(bd) }).expect(302);
      assert.equal(added.headers.location, '/forespoergsel'); // altid til trin 1
      const cart = sessionOf(added).data.cart;
      assert.deepEqual(cart.items, [{ kind: 'package', id: pkg, qty: 1 }, { kind: 'product', id: bd, qty: 2 }]);
      assert.equal(cart.tables, 10);
      assert.deepEqual(cart.finder, context ? { occasion: 'erhverv', place: 'inde' } : null);

      const page = await agent.get('/forespoergsel').expect(200);
      assert.match(page.text, /Lille bordpakke til otte borde er føjet til din forespørgsel/);
      assert.match(page.text, /<h1>Min forespørgsel<\/h1>/);
      assert.match(page.text, /class="badge">3</); // pakke 1 + bordlanterne 2
      assert.doesNotMatch(page.text, /name="tables"/); // trin 1 spørger ikke selv om borde – antallet følger med fra pakkesiden
      assert.match(page.text, /Kendte priser/);
      assert.match(page.text, /1\.215 kr\./); // 995 + 2 × 110
      assert.match(page.text, /Alle beløb er eksempelpriser inkl\. moms/);
      assert.match(page.text, /Vi sender et tilbud\. Intet er aftalt, før du har sagt ja\./);

      const next = await step1(ctx, { ...AFHENTNING, guests: '48', tables: '10' }).expect(302);
      assert.equal(next.headers.location, '/forespoergsel/oversigt');
      const overview = await agent.get('/forespoergsel/oversigt').expect(200);
      assert.match(overview.text, /1 × Lille bordpakke til otte borde/);
      assert.match(overview.text, /2 × Bordlanterne til ét bord/);
      assert.match(overview.text, /7\. maj 2027 – 9\. maj 2027 \(3 dage\)/);
      assert.match(overview.text, /<dt>Antal borde<\/dt><dd>10<\/dd>/);
      assert.match(overview.text, /<dt>Antal gæster<\/dt><dd>48<\/dd>/);
      assert.match(overview.text, />Send forespørgsel<\/button>/);
      assert.match(overview.text, /jeg ved, at forespørgslen først er en aftale, når jeg har sagt ja til jeres tilbud/);

      const done = await send(ctx, { ...KONTAKT, message: 'Pynten skal stå i forsamlingshuset.' }).expect(302);
      assert.equal(done.headers.location, '/forespoergsel/tak');
      assert.deepEqual(sessionOf(done).data.cart, { items: [] }); // kurven er tømt

      const { id, created_at, updated_at, ...inq } = row(db);
      assert.ok(id === 1 && created_at && updated_at);
      assert.deepEqual(inq, {
        ref: 'PV-2027-0001', status: 'modtaget',
        start_date: '2027-05-07', end_date: '2027-05-09', days: 3, when_text: '',
        fulfilment: 'afhentning', address: '', postcode: '4000', city: '',
        wants_setup: 0, wants_takedown: 0, guests: 48, tables: 10, context,
        name: 'Mette Madsen', email: 'mette@eksempel.dk', phone: '20 30 40 50', company: '', message: 'Pynten skal stå i forsamlingshuset.',
        subtotal: 1215, deposit_total: 0,
        delivery_price: null, setup_price: null, takedown_price: null, final_total: null, customer_note: '', internal_note: '',
        customer_mail_sent: 1, shop_mail_sent: 1,
      });
      const lines = items(db).map(({ id: _id, inquiry_id, components, ...l }) => ({ ...l, components: JSON.parse(components) }));
      assert.deepEqual(lines, [
        {
          kind: 'package', ref_id: pkg, name: 'Lille bordpakke til otte borde', quantity: 1, unit_price: 995, line_price: 995, deposit: 0, note: '', needs_quote: 0,
          components: [
            { product_id: bd, quantity: 8, name: 'Bordlanterne til ét bord' },
            { product_id: productId(db, 'skilt-paa-staffeli'), quantity: 1, name: 'Skilt på staffeli' },
          ],
        },
        {
          kind: 'product', ref_id: bd, name: 'Bordlanterne til ét bord', quantity: 2, unit_price: 110, line_price: 220, deposit: 0, note: '', needs_quote: 0,
          components: [{ product_id: bd, quantity: 1, name: 'Bordlanterne til ét bord' }],
        },
      ]);
      assert.deepEqual(db.all('SELECT status, note FROM status_log WHERE inquiry_id = 1').map((l) => ({ ...l })), [{ status: 'modtaget', note: 'Sendt fra hjemmesiden' }]);
      assert.equal(sent.length, 2); // kunden og teamet

      const thanks = await agent.get('/forespoergsel/tak').expect(200);
      assert.match(thanks.text, /<h1>Vi har modtaget din forespørgsel<\/h1>/);
      assert.match(thanks.text, /PV-2027-0001/);
      assert.match(thanks.text, /Vi vurderer nu opgaven: vi tjekker dato, lager og bemanding og vender tilbage med et tilbud\. Der er ikke aftalt noget endnu\./);
      assert.match(thanks.text, /Vi har sendt en kopi til <strong>mette@eksempel\.dk<\/strong>/);
      assert.match(thanks.text, /2 × Bordlanterne til ét bord/);
      assert.match(thanks.text, /1\.215 kr\./);
      assert.match(thanks.text, /Pynten skal stå i forsamlingshuset\./);
      assert.match((await agent.get('/forespoergsel')).text, /Din forespørgsel er tom/);
    });
  }

  test('pakken lægges kun i én gang, og et tilvalg beholder det største antal', async () => {
    const ctx = await start();
    const { db } = ctx;
    const pkg = packageId(db, 'lille-bordpakke');
    const bd = productId(db, 'bordlanterne');
    const lk = productId(db, 'lyskaede-20-m');
    const post = (data) => form(ctx.agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: pkg, ...data }).expect(302);

    // Tre gange »To ekstra bordlanterner« + lyskæden som afkrydsning (et ukendt id gør ingenting)
    let res = await post({ [`addon_count_${bd}`]: '3', addons: [String(lk), '999'] });
    assert.deepEqual(sessionOf(res).data.cart.items, [{ kind: 'package', id: pkg, qty: 1 }, { kind: 'product', id: bd, qty: 6 }, { kind: 'product', id: lk, qty: 1 }]);
    assert.equal(sessionOf(res).data.cart.tables, 14); // 8 + 3 × 2

    // Igen med færre: pakken ligger der allerede, og linjen beholder det største antal
    res = await post({ [`addon_count_${bd}`]: '1' });
    assert.deepEqual(sessionOf(res).data.cart.items.map((i) => i.qty), [1, 6, 1]);
    assert.equal(sessionOf(res).data.cart.tables, 10); // det seneste valg på pakkesiden
    assert.match((await ctx.agent.get('/forespoergsel')).text, /ligger allerede i din forespørgsel/);

    // Mere end tilvalgets loft (max_count 4) og vrøvl
    res = await post({ [`addon_count_${bd}`]: '99' });
    assert.equal(sessionOf(res).data.cart.items[1].qty, 8); // 4 × 2
    res = await post({ [`addon_count_${bd}`]: 'mange', [`addon_count_${lk}`]: '-3' });
    assert.deepEqual(sessionOf(res).data.cart.items.map((i) => i.qty), [1, 8, 1]);
    assert.equal(sessionOf(res).data.cart.tables, 8); // intet bord-tilvalg valgt denne gang

    // En linje, kunden selv har lagt i, sættes ikke ned af et mindre tilvalg
    const other = await start();
    await addProduct(other, 'bordlanterne', 5);
    res = await form(other.agent, '/forespoergsel/opsaetning', { _csrf: other._csrf, id: packageId(other.db, 'lille-bordpakke'), [`addon_count_${productId(other.db, 'bordlanterne')}`]: '1' }).expect(302);
    assert.deepEqual(sessionOf(res).data.cart.items.map((i) => [i.kind, i.qty]), [['product', 5], ['package', 1]]);
  });

  test('det, pakkesiden sender i dag (afkrydsning, dato, afhentning og opsætning), virker stadig – og sender til trin 1', async () => {
    const ctx = await start('/opsaetninger/sommerfest-lille-have');
    const { agent, db } = ctx;
    const res = await form(agent, '/forespoergsel/opsaetning', {
      _csrf: ctx._csrf, id: packageId(db, 'sommerfest-lille-have'), addons: String(productId(db, 'bordlys-led')),
      start: '2026-12-01', end: '2026-12-07', fulfilment: 'afhentning', wants_setup: '1',
    }).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    const cart = sessionOf(res).data.cart;
    assert.deepEqual(cart.items.map((i) => [i.kind, i.qty]), [['package', 1], ['product', 1]]);
    assert.deepEqual([cart.dateMode, cart.start, cart.end, cart.fulfilment, cart.wantsSetup], ['dato', '2026-12-01', '2026-12-07', 'afhentning', true]);
    assert.equal(cart.tables, undefined); // pakken er ikke bordbaseret
    const page = await agent.get('/forespoergsel').expect(200);
    assert.match(page.text, /value="2026-12-01"/);
    assert.match(page.text, /tirsdag den 1\. december 2026/); // datoen skrevet ud ved feltet
    assert.match(page.text, /mandag den 7\. december 2026/);

    // Ugyldige datoer gemmes ikke, og en ukendt pakke giver en dansk besked
    const b = await start();
    const r2 = await form(b.agent, '/forespoergsel/opsaetning', { _csrf: b._csrf, id: packageId(b.db, 'julehuset'), start: '2026-11-01', end: '2026-11-05', fulfilment: 'levering' }).expect(302);
    assert.equal(r2.headers.location, '/forespoergsel');
    assert.deepEqual([sessionOf(r2).data.cart.start, sessionOf(r2).data.cart.fulfilment], [undefined, 'levering']);
    const r3 = await form(b.agent, '/forespoergsel/opsaetning', { _csrf: b._csrf, id: '9999' }).expect(302);
    assert.equal(r3.headers.location, '/opsaetninger');
    assert.match((await b.agent.get('/forespoergsel')).text, /Pakken findes ikke længere/);
  });
});

describe('forløb 2: en café beder om forslag til en sæsonaftale', () => {
  test('kun et forslag: linjen agreement, fulfilment aftale, virksomhed påkrævet og ingen dato', async () => {
    const ctx = await start();
    const { agent, db } = ctx;
    const added = await addAgreement(ctx).expect(302);
    assert.equal(added.headers.location, '/forespoergsel');
    assert.deepEqual(sessionOf(added).data.cart.agreement, { place: 'cafe', areas: 2, seasons: ['foraar', 'sommer', 'efteraar', 'jul'] });

    const page = await agent.get('/forespoergsel').expect(200);
    assert.match(page.text, /class="badge">1</); // forslaget tæller 1
    assert.match(page.text, /Sæsonaftale med 4 årlige skift/);
    assert.match(page.text, /Café eller restaurant · 2 områder · Forår, sommer, efterår og jul/);
    assert.match(page.text, /Kræver tilbud/);
    // Regneeksemplet er hjælpetekst – ikke en pris
    assert.match(page.text, /Regneeksempel: en sæsonaftale med op til 2 områder og 4 årlige skift koster 1\.795 kr\. pr\. måned \(Eksempelpris inkl\. moms\)/);
    assert.match(page.text, /Ingen endnu\. I får prisen i tilbuddet\./);
    assert.match(page.text, /Hvornår vil I gerne i gang\?/);

    // Kun postnummer kræves i trin 1
    const next = await step1(ctx, { action: 'continue', postcode: '4000', when_text: 'Fra 1. marts' }).expect(302);
    assert.equal(next.headers.location, '/forespoergsel/oversigt');
    const overview = await agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /Levering og opsætning aftales i forslaget/);
    assert.match(overview.text, /<dt>Hvornår<\/dt><dd>Fra 1\. marts<\/dd>/);
    assert.match(overview.text, /Intet er aftalt, før I har sagt ja/);
    assert.doesNotMatch(overview.text, /\(valgfrit\)<\/span><\/label>\s*<input type="text" id="company"/); // virksomhed er ikke valgfri her

    // Virksomhed er påkrævet
    const missing = await send(ctx).expect(422);
    assert.match(missing.text, /Skriv virksomhedens navn\./);
    assert.match(missing.text, /id="company"[^>]*aria-describedby="company-fejl"/);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);

    await send(ctx, { ...KONTAKT, company: 'Café Kornblomst' }).expect(302);
    const { id, created_at, updated_at, ...inq } = row(db);
    assert.deepEqual(inq, {
      ref: 'PV-2026-0001', status: 'modtaget', // datoen er ukendt: årstallet i dag
      start_date: '', end_date: '', days: 0, when_text: 'Fra 1. marts',
      fulfilment: 'aftale', address: '', postcode: '4000', city: '',
      wants_setup: 0, wants_takedown: 0, guests: null, tables: null, context: '',
      name: 'Mette Madsen', email: 'mette@eksempel.dk', phone: '20 30 40 50', company: 'Café Kornblomst', message: '',
      subtotal: 0, deposit_total: 0,
      delivery_price: null, setup_price: null, takedown_price: null, final_total: null, customer_note: '', internal_note: '',
      customer_mail_sent: 1, shop_mail_sent: 1,
    });
    assert.deepEqual(items(db).map(({ id: _id, inquiry_id, ...l }) => l), [{
      kind: 'agreement', ref_id: 0, name: 'Sæsonaftale med 4 årlige skift', quantity: 1, unit_price: 0, line_price: 0, deposit: 0,
      components: '[]', note: 'Café eller restaurant · 2 områder · Forår, sommer, efterår og jul', needs_quote: 1,
    }]);

    const thanks = await agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /Vi har modtaget jeres forespørgsel/);
    assert.match(thanks.text, /PV-2026-0001/);
    assert.match(thanks.text, /Sæsonaftale med 4 årlige skift/);
    assert.match(thanks.text, /Café Kornblomst/);
    assert.match(thanks.text, /Levering og opsætning aftales i forslaget/);
    assert.doesNotMatch(thanks.text, /0 kr\./); // aldrig et beløb ved et forslag
  });

  test('adresse og by er valgfri til et forslag – og gemmes, når de er udfyldt', async () => {
    const ctx = await start();
    await addAgreement(ctx, { place: 'butik', areas: '1', seasons: 'jul' }).expect(302);
    await step1(ctx, { action: 'continue', postcode: '4000', address: 'Algade 12', city: 'Roskilde' }).expect(302);
    await send(ctx, { ...KONTAKT, company: 'Butik Bjørn' }).expect(302);
    const inq = row(ctx.db);
    assert.deepEqual([inq.fulfilment, inq.address, inq.postcode, inq.city, inq.when_text], ['aftale', 'Algade 12', '4000', 'Roskilde', '']);
    assert.equal(items(ctx.db)[0].name, 'Engangsudsmykning – Jul');
    assert.equal(items(ctx.db)[0].note, 'Butik · 1 område · Jul');
  });

  test('uden sæson: dansk fejl og tilbage til formularen på erhvervssiden', async () => {
    const ctx = await start();
    const res = await addAgreement(ctx, { place: 'cafe', areas: '2' }).expect(302);
    assert.equal(res.headers.location, '/erhverv#forslag');
    assert.deepEqual(sessionOf(res).data.flash, { type: 'error', text: 'Vælg mindst én sæson.' });
    assert.equal(sessionOf(res).data.cart, undefined); // intet er lagt i forespørgslen
    for (const bad of [{ place: 'ukendt', areas: '2', seasons: 'jul' }, { place: 'cafe', areas: '7', seasons: 'jul' }]) {
      const r = await addAgreement(ctx, bad).expect(302);
      assert.equal(r.headers.location, '/erhverv#forslag');
    }
    await form(ctx.agent, '/forespoergsel/aftale', { place: 'cafe', areas: '2', seasons: 'jul' }).expect(403); // uden CSRF-token
  });

  test('et nyt forslag erstatter det gamle, og forslaget kan fjernes', async () => {
    const ctx = await start();
    await addAgreement(ctx).expect(302);
    const replaced = await addAgreement(ctx, { place: 'reception', areas: '3', seasons: ['jul', 'foraar'] }).expect(302);
    assert.deepEqual(sessionOf(replaced).data.cart.agreement, { place: 'reception', areas: 3, seasons: ['foraar', 'jul'] });
    const page = await ctx.agent.get('/forespoergsel');
    assert.match(page.text, /Sæsonaftale med 2 årlige skift/);
    assert.match(page.text, /Kontor eller reception · 3 eller flere områder · Forår og jul/);
    assert.doesNotMatch(page.text, /Café eller restaurant/);
    assert.match(page.text, /name="action" value="remove:agreement"/);
    assert.match(page.text, /href="\/erhverv#forslag">Ret forslaget/);

    const removed = await step1(ctx, { action: 'remove:agreement', postcode: '4000' }).expect(302);
    assert.equal(sessionOf(removed).data.cart.agreement, null);
    assert.equal(sessionOf(removed).data.cart.postcode, '4000'); // det indtastede bevares
    assert.match((await ctx.agent.get('/forespoergsel')).text, /Din forespørgsel er tom/);
  });
});

describe('forløb 3: kun et sæt plantekummer med sommerblomster', () => {
  test('lagt i med sit id – uden dato, med levering, opsætning og nedtagning', async () => {
    const ctx = await start('/pynt/plantekummer-sommer');
    const { agent, db } = ctx;
    const fb = productId(db, 'plantekummer-sommer');
    const added = await form(agent, '/forespoergsel/tilfoej', { _csrf: ctx._csrf, kind: 'product', id: fb }).expect(302);
    assert.equal(added.headers.location, '/pynt/plantekummer-sommer#tilfoejet');
    assert.deepEqual(sessionOf(added).data.cart.items, [{ kind: 'product', id: fb, qty: 1 }]);
    assert.deepEqual(sessionOf(added).data.flash, { type: 'added', text: 'Plantekummer med sommerblomster (sæt af 2) er føjet til din forespørgsel.' });

    const page = await agent.get('/forespoergsel').expect(200);
    assert.match(page.text, /Plantekummer med sommerblomster \(sæt af 2\)/);
    assert.match(page.text, /395 kr\./);

    await step1(ctx, {
      action: 'continue', date_mode: 'senere', when_text: 'En lørdag i maj 2027', postcode: '4000', fulfilment: 'levering',
      address: 'Byvolden 4', city: 'Roskilde', wants_setup: '1', wants_takedown: '1',
    }).expect(302);
    const overview = await agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /<dt>Hvornår<\/dt><dd>En lørdag i maj 2027<\/dd>/);
    assert.doesNotMatch(overview.text, /0 dage/);
    assert.match(overview.text, /<dt>Levering til<\/dt><dd>Byvolden 4, 4000 Roskilde<\/dd>/);
    for (const ting of ['Levering', 'Opsætning', 'Nedtagning']) assert.match(overview.text, new RegExp(`<li[^>]*>${ting}</li>`));

    await send(ctx).expect(302);
    const { id, created_at, updated_at, ...inq } = row(db);
    assert.deepEqual(inq, {
      ref: 'PV-2026-0001', status: 'modtaget',
      start_date: '', end_date: '', days: 0, when_text: 'En lørdag i maj 2027',
      fulfilment: 'levering', address: 'Byvolden 4', postcode: '4000', city: 'Roskilde',
      wants_setup: 1, wants_takedown: 1, guests: null, tables: null, context: '',
      name: 'Mette Madsen', email: 'mette@eksempel.dk', phone: '20 30 40 50', company: '', message: '',
      subtotal: 395, deposit_total: 0,
      delivery_price: null, setup_price: null, takedown_price: null, final_total: null, customer_note: '', internal_note: '',
      customer_mail_sent: 1, shop_mail_sent: 1,
    });
    assert.deepEqual(items(db).map(({ id: _id, inquiry_id, ...l }) => l), [{
      kind: 'product', ref_id: fb, name: 'Plantekummer med sommerblomster (sæt af 2)', quantity: 1, unit_price: 395, line_price: 395, deposit: 0,
      components: JSON.stringify([{ product_id: fb, quantity: 1, name: 'Plantekummer med sommerblomster (sæt af 2)' }]), note: '', needs_quote: 0,
    }]);
    const thanks = await agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /En lørdag i maj 2027/);
    assert.match(thanks.text, /Lejeperioden er ikke fastlagt endnu/);

    // En forespørgsel uden dato reserverer intet – heller ikke hvis nogen sætter den til bekræftet
    db.run("UPDATE inquiries SET status = 'bekraeftet' WHERE id = 1");
    assert.equal(require('../src/availability').peakReserved(db, '2027-05-01', '2027-05-31').size, 0);
  });

  test('en vare, der ikke findes, giver en dansk besked', async () => {
    const ctx = await start();
    const res = await form(ctx.agent, '/forespoergsel/tilfoej', { _csrf: ctx._csrf, kind: 'product', id: '9999' }).expect(302);
    assert.equal(res.headers.location, '/pynt');
    assert.deepEqual(sessionOf(res).data.flash, { type: 'error', text: 'Varen findes ikke længere.' });
  });
});

describe('trin 1 spørger efter indholdet (tabellen i 8.2)', () => {
  const felt = (html, name) => new RegExp(`name="${name}"`).test(html);

  test('kun varelinjer', async () => {
    const ctx = await start();
    await addProduct(ctx, 'plantekummer-sommer');
    const page = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    // Hvornår: dato eller »kender ikke datoen endnu« + tekst
    assert.match(page, /<strong>Jeg kender datoen<\/strong>/);
    assert.match(page, /<strong>Jeg kender ikke datoen endnu<\/strong>/);
    assert.match(page, /<input type="date" id="start" name="start"/);
    assert.match(page, /<input type="date" id="end" name="end"/);
    assert.match(page, /id="when_text" name="when_text" value="" maxlength="120"/);
    // Postnummer med hjælpetekst og serviceområde
    assert.match(page, /Så kan vi se, om vi leverer hos dig\. Serviceområde: Roskilde og nærmeste omegn\./);
    // Afhentning/levering, adresse og by
    assert.match(page, /name="fulfilment" value="afhentning"/);
    assert.match(page, /name="fulfilment" value="levering"/);
    assert.ok(felt(page, 'address') && felt(page, 'city'));
    // Opsætning og nedtagning tilbydes altid – her er de hverken valgt eller låst
    assert.match(page, /id="wants_setup" name="wants_setup" value="1"\s+>/);
    assert.match(page, /id="wants_takedown" name="wants_takedown" value="1"\s+>/);
    // Gæster og borde spørges der ikke længere om (afsnittet »Om arrangementet« er taget ud)
    assert.ok(!felt(page, 'guests') && !felt(page, 'tables'));
    // Intet om områder og sæsonskift
    assert.doesNotMatch(page, /Forslag til virksomhed/);
    assert.doesNotMatch(page, /remove:agreement/);
    // Formularen tjekkes af serveren, ikke af browseren
    assert.match(page, /<form method="post" action="\/forespoergsel" novalidate/);
    assert.doesNotMatch(page, /<input[^>]* required/);

    // Alt det påkrævede mangler: fejl ved felterne og en oversigt øverst
    const bad = await step1(ctx, { action: 'continue' }).expect(422);
    assert.match(bad.text, /<div class="fq-errors" role="alert"/);
    for (const [id, fejl] of [['start', 'Vælg den dag, lejen skal starte.'], ['end', 'Vælg den dag, du afleverer pynten igen.'], ['postcode', 'Skriv dit postnummer.']]) {
      assert.ok(bad.text.includes(`<a href="#${id}">${fejl}</a>`), fejl);
      assert.ok(bad.text.includes(`<p class="error" id="${id}-fejl">${fejl}</p>`), fejl);
      assert.match(bad.text, new RegExp(`id="${id}"[^>]*aria-describedby="[^"]*${id}-fejl"[^>]*aria-invalid="true"`));
    }
    assert.ok(bad.text.includes('<a href="#fulfilment-afhentning">Vælg, om du vil hente pynten eller have den leveret.</a>'));
    assert.match(bad.text, /<fieldset class="fq-group has-error" aria-describedby="fulfilment-fejl">/);
  });

  test('kun et forslag til virksomhed', async () => {
    const ctx = await start();
    await addAgreement(ctx).expect(302);
    const page = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    // Hvornår: valgfrit, og kun teksten
    assert.match(page, /<label for="when_text">Hvornår vil I gerne i gang\? <span class="fq-optional">\(valgfrit\)<\/span><\/label>/);
    assert.ok(!felt(page, 'date_mode') && !felt(page, 'start') && !felt(page, 'end'));
    // Postnummer er påkrævet
    assert.match(page, /Så kan vi se, om vi leverer hos jer\./);
    // Afhentning/levering spørges der ikke om; adresse og by er valgfri
    assert.ok(!felt(page, 'fulfilment'));
    assert.match(page, /Levering og opsætning aftales i forslaget\./);
    assert.match(page, /<label for="address">Adresse <span class="fq-optional">\(valgfrit\)<\/span><\/label>/);
    assert.match(page, /<label for="city">By <span class="fq-optional">\(valgfrit\)<\/span><\/label>/);
    // Opsætning, nedtagning, gæster og borde vises ikke
    assert.ok(!felt(page, 'wants_setup') && !felt(page, 'wants_takedown') && !felt(page, 'guests') && !felt(page, 'tables'));
    // Områder og sæsonskift vises fra forslaget
    assert.match(page, /Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul/);

    const bad = await step1(ctx, { action: 'continue' }).expect(422);
    assert.deepEqual(bad.text.match(/<a href="#[a-z_-]+">[^<]+<\/a>/g).filter((a) => a.includes('Skriv')), ['<a href="#postcode">Skriv jeres postnummer.</a>']);
    assert.doesNotMatch(bad.text, /Vælg den dag|hente pynten eller have den leveret/);
    const long = await step1(ctx, { action: 'continue', postcode: '4000', when_text: 'x'.repeat(121) }).expect(422);
    assert.match(long.text, /Skriv højst 120 tegn\./);
    await step1(ctx, { action: 'continue', postcode: '4000', when_text: '' }).expect(302); // ingen dato nødvendig
  });

  test('begge dele: som varelinjer – og forslaget vises som egen linje', async () => {
    const ctx = await start();
    const { db } = ctx;
    await addProduct(ctx, 'plantekummer-sommer');
    await addAgreement(ctx).expect(302);
    const page = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(page, /class="badge">2</);
    for (const name of ['date_mode', 'start', 'end', 'when_text', 'postcode', 'fulfilment', 'address', 'city', 'wants_setup', 'wants_takedown']) {
      assert.ok(felt(page, name), name);
    }
    assert.ok(!felt(page, 'guests') && !felt(page, 'tables'));
    assert.match(page, /Sæsonaftale med 4 årlige skift/);
    assert.match(page, /Så kan vi se, om vi leverer hos dig\./); // »du«, når der også er varelinjer
    assert.match(page, /Intet er aftalt, før du har sagt ja\./);

    const bad = await step1(ctx, { action: 'continue', date_mode: 'senere' }).expect(422);
    assert.match(bad.text, /Skriv cirka hvornår/);
    assert.match(bad.text, /Skriv dit postnummer\./);
    assert.match(bad.text, /Vælg, om du vil hente pynten eller have den leveret\./);

    await step1(ctx, { ...AFHENTNING, guests: '30' }).expect(302);
    const overview = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /1 × Plantekummer med sommerblomster \(sæt af 2\)/);
    assert.match(overview.text, /Forslag til virksomhed · Café eller restaurant/);
    assert.match(overview.text, /Du henter selv – Roskilde/);
    await send(ctx).expect(422); // virksomhed er påkrævet, når der er et forslag
    await send(ctx, { ...KONTAKT, company: 'Café Kornblomst' }).expect(302);

    const inq = row(db);
    assert.deepEqual(
      [inq.ref, inq.fulfilment, inq.start_date, inq.end_date, inq.days, inq.postcode, inq.guests, inq.company, inq.subtotal],
      ['PV-2027-0001', 'afhentning', '2027-05-07', '2027-05-09', 3, '4000', 30, 'Café Kornblomst', 395],
    );
    assert.deepEqual(items(db).map((l) => [l.kind, l.ref_id, l.quantity, l.line_price, l.needs_quote]), [['product', productId(db, 'plantekummer-sommer'), 1, 395, 0], ['agreement', 0, 1, 0, 1]]);
    const thanks = await ctx.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /Vi har modtaget din forespørgsel/);
    assert.match(thanks.text, /<li>Sæsonaftale med 4 årlige skift <span class="fq-sub">\(Forslag til virksomhed\)<\/span><\/li>/);
  });

  test('en del, vi altid selv sætter op: opsætning og nedtagning er valgt og låst', async () => {
    const ctx = await start();
    await addProduct(ctx, 'lysbuer'); // setup = kraeves
    const page = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(page, /id="wants_setup" name="wants_setup" value="1" checked disabled>/);
    assert.match(page, /id="wants_takedown" name="wants_takedown" value="1" checked disabled>/);
    assert.match(page, /Noget af pynten sætter vi altid selv op og tager ned igen\./);
    for (const ting of ['Opsætning', 'Nedtagning']) assert.match(page, new RegExp(`<li data-fq-quote="[a-z]+" >${ting}</li>`));

    // Låste felter sendes ikke med – serveren vælger dem alligevel
    const next = await step1(ctx, AFHENTNING).expect(302);
    assert.deepEqual([sessionOf(next).data.cart.wantsSetup, sessionOf(next).data.cart.wantsTakedown], [true, true]);
    await send(ctx).expect(302);
    assert.deepEqual([row(ctx.db).wants_setup, row(ctx.db).wants_takedown], [1, 1]);
  });
});

describe('trin 1: datoer, postnummer og levering', () => {
  async function withProduct(slug = 'oplyst-rensdyr') {
    const ctx = await start();
    await addProduct(ctx, slug);
    return ctx;
  }

  test('ugyldige datoer: for tidligt, slut før start, for længe og vrøvl', async () => {
    const ctx = await withProduct();
    const base = { action: 'continue', date_mode: 'dato', postcode: '4000', fulfilment: 'afhentning' };

    const early = await step1(ctx, { ...base, start: '2026-11-21', end: '2026-11-25' }).expect(422);
    assert.match(early.text, /Lejen kan tidligst starte 22\. november 2026\./);
    assert.match(early.text, /name="start" value="2026-11-21"/); // det indtastede bevares
    assert.match(early.text, /name="postcode" value="4000"/);
    assert.equal((await ctx.agent.get('/forespoergsel/oversigt')).headers.location, '/forespoergsel?tjek=1'); // oversigten kan ikke åbnes
    assert.match((await ctx.agent.get('/forespoergsel?tjek=1').expect(200)).text, /Lejen kan tidligst starte 22\. november 2026\./);

    const backwards = await step1(ctx, { ...base, start: '2026-12-10', end: '2026-12-01' }).expect(422);
    assert.match(backwards.text, /Sidste dag kan ikke ligge før første dag\./);
    assert.match(backwards.text, /id="end"[^>]*aria-describedby="end-udskrevet end-fejl" aria-invalid="true"/);

    const long = await step1(ctx, { ...base, start: '2026-12-01', end: '2027-03-01' }).expect(422);
    assert.match(long.text, /En lejeperiode kan højst vare 90 dage\./);

    const junk = await step1(ctx, { ...base, start: 'snart', end: '2026-13-45' }).expect(422);
    assert.match(junk.text, /Datoen er ikke gyldig\. Vælg første dag i kalenderen\./);
    assert.match(junk.text, /Datoen er ikke gyldig\. Vælg sidste dag i kalenderen\./);
    assert.equal(sessionOf(junk).data.cart.start, ''); // vrøvl gemmes ikke

    const blank = await step1(ctx, { ...base, start: '', end: '' }).expect(422);
    assert.match(blank.text, /Vælg den dag, lejen skal starte\./);

    const ok = await step1(ctx, { ...base, start: '2026-11-22', end: '2026-11-22' }).expect(302); // tidligste dag, én dag
    assert.equal(ok.headers.location, '/forespoergsel/oversigt');
    // En periode på én dag skrives som en enkelt dato – ikke som »fra og til« den samme dag.
    const oneDay = (await ctx.agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.match(oneDay, /22\. november 2026 \(1 dag\)/);
    assert.doesNotMatch(oneDay, /22\. november 2026 – 22\. november 2026/);
  });

  test('»Jeg kender ikke datoen endnu« kræver en tekst på højst 120 tegn', async () => {
    const ctx = await withProduct();
    const base = { action: 'continue', date_mode: 'senere', postcode: '4000', fulfilment: 'afhentning' };

    const without = await step1(ctx, { ...base, when_text: '   ' }).expect(422);
    assert.match(without.text, /<a href="#when_text">Skriv cirka hvornår, fx »en lørdag i maj«\.<\/a>/);
    assert.match(without.text, /id="date_mode-senere" name="date_mode" value="senere" checked/);
    assert.doesNotMatch(without.text, /Vælg den dag, lejen skal starte/); // datoerne kræves ikke

    const long = await step1(ctx, { ...base, when_text: 'æ'.repeat(121) }).expect(422);
    assert.match(long.text, /Skriv højst 120 tegn\./);

    // Datoerne bliver liggende, så kunden kan skifte tilbage – men de tæller ikke
    const ok = await step1(ctx, { ...base, when_text: 'En lørdag i maj', start: '2026-12-01', end: '2026-12-20' }).expect(302);
    const cart = sessionOf(ok).data.cart;
    assert.deepEqual([cart.dateMode, cart.whenText, cart.start, cart.end], ['senere', 'En lørdag i maj', '2026-12-01', '2026-12-20']);
    const overview = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /<dt>Hvornår<\/dt><dd>En lørdag i maj<\/dd>/);
    assert.doesNotMatch(overview.text, /Lejeperiode<\/dt>|20 dage/);
    assert.match(overview.text, /fra 395 kr\./); // uden dato er prisen en »fra«-pris: ekstra dage koster ekstra
    assert.match(overview.text, /Lejeperioden er ikke fastlagt endnu/);

    await send(ctx).expect(302);
    const inq = row(ctx.db);
    assert.deepEqual([inq.start_date, inq.end_date, inq.days, inq.when_text, inq.ref, inq.subtotal], ['', '', 0, 'En lørdag i maj', 'PV-2026-0001', 395]);

    // Skifter kunden tilbage til »Jeg kender datoen«, gælder datoerne igen – og teksten gemmes ikke i forespørgslen
    const ctx2 = await withProduct();
    await step1(ctx2, { ...base, when_text: 'Til jul', start: '2026-12-01', end: '2026-12-20' }).expect(302);
    await step1(ctx2, { ...base, date_mode: 'dato', when_text: 'Til jul', start: '2026-12-01', end: '2026-12-20' }).expect(302);
    await send(ctx2).expect(302);
    const dated = row(ctx2.db);
    assert.deepEqual([dated.start_date, dated.end_date, dated.days, dated.when_text, dated.subtotal], ['2026-12-01', '2026-12-20', 20, '', 485]); // 395 + 6 × 15
  });

  test('postnummer er altid påkrævet – også ved afhentning', async () => {
    const ctx = await withProduct();
    const base = { action: 'continue', date_mode: 'dato', start: '2026-12-01', end: '2026-12-05', fulfilment: 'afhentning' };
    assert.match((await step1(ctx, base).expect(422)).text, /Skriv dit postnummer\./);
    for (const bad of ['400', '4000 Roskilde', 'fire']) {
      const res = await step1(ctx, { ...base, postcode: bad }).expect(422);
      assert.match(res.text, /Skriv et postnummer med 4 cifre\./);
    }
    await step1(ctx, { ...base, postcode: ' 4000 ' }).expect(302);
    await send(ctx).expect(302);
    const inq = row(ctx.db);
    assert.deepEqual([inq.fulfilment, inq.postcode, inq.address, inq.city], ['afhentning', '4000', '', '']);
  });

  test('levering kræver adresse og by', async () => {
    const ctx = await withProduct();
    const base = { action: 'continue', date_mode: 'dato', start: '2026-12-01', end: '2026-12-05', postcode: '4000', fulfilment: 'levering' };
    const bad = await step1(ctx, base).expect(422);
    assert.match(bad.text, /<p class="error" id="address-fejl">Skriv den adresse, vi skal levere til\.<\/p>/);
    assert.match(bad.text, /<p class="error" id="city-fejl">Skriv bynavnet\.<\/p>/);
    assert.match(bad.text, /name="fulfilment" value="levering" checked/);
    assert.match((await step1(ctx, { ...base, address: 'Algade 1' }).expect(422)).text, /Skriv bynavnet\./);

    await step1(ctx, { ...base, address: 'Algade 1', city: 'Roskilde' }).expect(302);
    const overview = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /<dt>Levering til<\/dt><dd>Algade 1, 4000 Roskilde<\/dd>/);
    assert.match(overview.text, /<li[^>]*>Levering<\/li>/); // under »Det kræver et tilbud«
    await send(ctx).expect(302);
    assert.deepEqual([row(ctx.db).fulfilment, row(ctx.db).address, row(ctx.db).city], ['levering', 'Algade 1', 'Roskilde']);

    // Skifter kunden til afhentning, følger adressen ikke med i forespørgslen
    const ctx2 = await withProduct();
    await step1(ctx2, { ...base, address: 'Algade 1', city: 'Roskilde' }).expect(302);
    await step1(ctx2, { ...base, fulfilment: 'afhentning', address: 'Algade 1', city: 'Roskilde' }).expect(302);
    await send(ctx2).expect(302);
    assert.deepEqual([row(ctx2.db).fulfilment, row(ctx2.db).address, row(ctx2.db).postcode, row(ctx2.db).city], ['afhentning', '', '4000', '']);
  });

  // Felterne står ikke længere i trin 1, men serveren tager stadig imod dem (fx fra pakkesiden) og tjekker dem.
  test('gæster og borde er valgfri, men skal være hele tal', async () => {
    const ctx = await withProduct();
    const bad = await step1(ctx, { ...AFHENTNING, guests: 'mange', tables: '-2' }).expect(422);
    assert.match(bad.text, /Skriv antal gæster som et helt tal, fx 40\./);
    assert.match(bad.text, /Skriv antal borde som et helt tal, fx 8\./);
    const ok = await step1(ctx, { ...AFHENTNING, guests: '', tables: '12' }).expect(302);
    assert.deepEqual([sessionOf(ok).data.cart.guests, sessionOf(ok).data.cart.tables], [null, 12]);
  });

  test('antal kan ændres og linjer fjernes uden at miste det indtastede', async () => {
    const ctx = await withProduct();
    const rid = productId(ctx.db, 'oplyst-rensdyr');
    await addProduct(ctx, 'bordlys-led', 2);
    const updated = await step1(ctx, { action: 'update', [`qty_product_${rid}`]: '3', date_mode: 'senere', when_text: 'Til jul', postcode: '4000' }).expect(302);
    assert.equal(updated.headers.location, '/forespoergsel#valg'); // ingen fejl vises, før kunden trykker »Fortsæt«
    const cart = sessionOf(updated).data.cart;
    assert.deepEqual(cart.items.map((i) => i.qty), [3, 2]);
    assert.deepEqual([cart.dateMode, cart.whenText, cart.postcode], ['senere', 'Til jul', '4000']);
    assert.match((await ctx.agent.get('/forespoergsel')).text, /class="badge">5</);

    const removed = await step1(ctx, { action: `remove:product:${rid}` }).expect(302); // en knap uden resten af formularen
    assert.deepEqual(sessionOf(removed).data.cart.items.map((i) => i.qty), [2]);
    assert.deepEqual([sessionOf(removed).data.cart.whenText, sessionOf(removed).data.cart.postcode], ['Til jul', '4000']);

    const empty = await step1(ctx, { action: 'remove:product:' + productId(ctx.db, 'bordlys-led') }).expect(302);
    assert.deepEqual(sessionOf(empty).data.cart.items, []);
    const cont = await step1(ctx, { action: 'continue', postcode: '4000' }).expect(302);
    assert.equal(cont.headers.location, '/forespoergsel');
    assert.equal((await ctx.agent.get('/forespoergsel/oversigt')).headers.location, '/forespoergsel'); // tom: ingen oversigt
    await send(ctx).expect(302);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);
  });

  test('en vare, der er skjult siden sidst, ryger ud af forespørgslen', async () => {
    const ctx = await withProduct();
    await addProduct(ctx, 'bordlys-led');
    ctx.db.run("UPDATE products SET active = 0 WHERE slug = 'oplyst-rensdyr'");
    const page = await ctx.agent.get('/forespoergsel').expect(200);
    const lines = page.text.slice(page.text.indexOf('<ul class="fq-lines">'), page.text.indexOf('<div class="fq-line-foot">'));
    assert.equal(lines.match(/data-fq-line /g).length, 1);
    assert.doesNotMatch(lines, /rensdyr/i); // linjen er væk – beskeden øverst siger hvorfor (se »en vare, der ikke længere kan lejes«)
    assert.deepEqual(sessionOf(page).data.cart.items, [{ kind: 'product', id: productId(ctx.db, 'bordlys-led'), qty: 1 }]);
  });
});

describe('højst 30 linjer og en cookie under 3.500 bytes', () => {
  // 25 produkter (22 fra seed-data + testens 3) + 5 pakker = 30 linjer, hver med det største antal
  async function fullCart() {
    const ctx = await start();
    const { db } = ctx;
    const products = db.all('SELECT id FROM products WHERE active = 1 ORDER BY id').map((p) => p.id);
    const packages = db.all('SELECT id FROM packages WHERE active = 1 ORDER BY id').map((p) => p.id);
    assert.ok(products.length >= 25 && packages.length >= 7);
    ctx.lines = [...products.slice(0, 25).map((id) => ['product', id]), ...packages.slice(0, 5).map((id) => ['package', id])];
    ctx.spare = { products: products.slice(25), packages: packages.slice(5) };
    for (const [kind, id] of ctx.lines) await form(ctx.agent, '/forespoergsel/tilfoej', { _csrf: ctx._csrf, kind, id, qty: 50 }).expect(302);
    return ctx;
  }

  test('linje nr. 31 afvises med en dansk besked – men antallet på en linje kan stadig ændres', async () => {
    const ctx = await fullCart();
    const { agent, db } = ctx;
    const extra = ctx.spare.packages[0];
    const res = await form(agent, '/forespoergsel/tilfoej', { _csrf: ctx._csrf, kind: 'package', id: extra }).expect(302);
    assert.doesNotMatch(res.headers.location, /#tilfoejet/);
    assert.deepEqual(sessionOf(res).data.flash, { type: 'error', text: cartLib.LINES_FULL });
    assert.match(cartLib.LINES_FULL, /højst have 30 linjer/);
    assert.equal(sessionOf(res).data.cart.items.length, 30);
    const page = await agent.get('/forespoergsel').expect(200);
    assert.match(page.text, /En forespørgsel kan højst have 30 linjer/);
    assert.equal(page.text.match(/data-fq-line /g).length, 30);

    // En linje, der allerede er der, kan stadig få flere (op til 50 pr. linje)
    const again = await form(agent, '/forespoergsel/tilfoej', { _csrf: ctx._csrf, kind: 'product', id: ctx.lines[0][1], qty: 3 }).expect(302);
    assert.match(again.headers.location, /#tilfoejet$/);
    assert.equal(sessionOf(again).data.cart.items[0].qty, 50);

    // En pakke med tilvalg: enten kommer det hele med, eller også kommer intet
    const pkg = packageId(db, 'lille-bordpakke');
    assert.ok(!ctx.lines.some(([kind, id]) => kind === 'package' && id === pkg));
    const setupRes = await form(agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: pkg, [`addon_count_${productId(db, 'bordlanterne')}`]: '1' }).expect(302);
    assert.equal(setupRes.headers.location, '/forespoergsel');
    assert.equal(sessionOf(setupRes).data.flash.text, cartLib.LINES_FULL);
    assert.equal(sessionOf(setupRes).data.cart.items.length, 30);

    // Hjælperen selv
    const cart = { items: Array.from({ length: 30 }, (_, i) => ({ kind: 'product', id: i + 1, qty: 1 })) };
    assert.deepEqual(cartLib.addItem(cart, 'product', 99, 1), { ok: false, error: cartLib.LINES_FULL });
    assert.deepEqual(cartLib.addItem(cart, 'product', 1, 4), { ok: true });
    assert.equal(cart.items[0].qty, 5);
    assert.equal(cart.items.length, 30);
  });

  // En fuld forespørgsel: 30 linjer, et forslag, pakkefinderens valg og alle fritekstfelter fyldt helt ud.
  for (const [navn, tegn] of [['almindelige bogstaver', 'a'], ['danske bogstaver, der fylder to bytes', 'ø'], ['tegn, der fylder tre bytes', '€']]) {
    test(`cookien holder sig under 3.500 bytes med en fuld forespørgsel (${navn})`, async () => {
      const ctx = await fullCart();
      const { agent, db } = ctx;
      await addAgreement(ctx).expect(302);
      // Pakkefinderens valg og antal borde følger med fra en pakke, der allerede ligger i forespørgslen
      const withPkg = await form(agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: ctx.lines[27][1], tables: '40', finder_occasion: 'erhverv', finder_place: 'inde' }).expect(302);
      assert.deepEqual(sessionOf(withPkg).data.cart.finder, { occasion: 'erhverv', place: 'inde' });

      let biggest = 0;
      const measure = (res) => {
        const s = sessionOf(res);
        if (s) biggest = Math.max(biggest, s.bytes);
        return s;
      };
      const long = (n) => tegn.repeat(n + 50); // længere end felterne tillader
      const posted = await step1(ctx, {
        action: 'update', date_mode: 'dato', start: '2026-12-01', end: '2026-12-20', when_text: tegn.repeat(120), postcode: '4000',
        fulfilment: 'levering', address: long(100), city: long(60), wants_setup: '1', wants_takedown: '1', guests: '5000', tables: '500',
      }).expect(302);
      const cart = measure(posted).data.cart;
      assert.equal(cart.items.length, 30);
      assert.ok(cart.address.length <= 100 && cart.city.length <= 60 && cart.whenText.length <= 120);
      if (tegn === 'a') assert.deepEqual([cart.address.length, cart.city.length, cart.whenText.length], [100, 60, 120]);

      // Et forsøg på at sende med alle kontaktfelter fyldt ud (og en lang besked): navn, mail, telefon og virksomhed huskes
      const mail = `${'m'.repeat(108)}@eksempel.dk`; // 120 tegn
      const attempt = await send(ctx, { name: long(80), email: mail, phone: '1'.repeat(30), company: long(100), message: long(3000) }).expect(422);
      const session = measure(attempt).data;
      assert.equal(session.contact.email, mail);
      assert.equal(session.contact.message, undefined); // beskeden gemmes aldrig i cookien
      assert.ok(!JSON.stringify(session).includes(tegn.repeat(200)));
      measure(await agent.get('/forespoergsel'));
      measure(await step1(ctx, { action: 'continue' })); // også med en besked om fejl undervejs
      assert.ok(biggest > 2000, `cookien er uventet lille: ${biggest}`);
      assert.ok(biggest < 3500, `cookien fylder ${biggest} bytes`);

      // Lige efter et forslag med fejl ligger kladden og fejlbeskeden også i cookien, indtil /erhverv har vist dem.
      // Det er en kort mellemtilstand; den skal stadig have god luft til browsernes grænse på 4.096 bytes.
      const failed = await agent.post('/forespoergsel/aftale').type('form').send({ _csrf: ctx._csrf, areas: '3' }).expect(302);
      const withDraft = sessionOf(failed);
      assert.ok(withDraft.data.agreementDraft && withDraft.data.flash, 'kladde og fejlbesked ligger i cookien');
      assert.ok(withDraft.bytes < 3700, `cookien fylder ${withDraft.bytes} bytes med kladden`);
    });
  }
});

describe('oversigt, afsendelse og kvittering', () => {
  async function ready(slug = 'oplyst-rensdyr', step = AFHENTNING) {
    const ctx = await start();
    await addProduct(ctx, slug);
    await step1(ctx, step).expect(302);
    return ctx;
  }

  test('kontaktfelterne tjekkes på dansk og huskes ved hvert forsøg – beskeden dog aldrig i cookien', async () => {
    const ctx = await ready();
    const page = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(page.text, /<form method="post" action="\/forespoergsel\/send" novalidate>/);
    assert.match(page.text, /<label for="company">Virksomhed <span class="fq-optional">\(valgfrit\)<\/span><\/label>/); // altid tilbudt
    for (const id of ['name', 'email', 'phone', 'company', 'message', 'accept']) assert.match(page.text, new RegExp(`<label[^>]* for="${id}"`), id);

    const bad = await send(ctx, { name: ' ', email: 'mette(a)eksempel', phone: '1234', company: 'Madsen ApS', message: 'Ring efter kl. 16' }).expect(422);
    for (const [id, fejl] of [['name', 'Skriv dit navn.'], ['email', 'Skriv en gyldig mailadresse, fx navn@mail.dk.'], ['phone', 'Skriv et telefonnummer med mindst 8 cifre.']]) {
      assert.ok(bad.text.includes(`<a href="#${id}">${fejl}</a>`), fejl);
      assert.ok(bad.text.includes(`<p class="error" id="${id}-fejl">${fejl}</p>`), fejl);
    }
    assert.match(bad.text, /<a href="#accept">Sæt flueben/);
    assert.match(bad.text, /name="email" value="mette\(a\)eksempel"/); // det indtastede bevares
    assert.match(bad.text, />Ring efter kl\. 16<\/textarea>/);
    const session = sessionOf(bad).data;
    assert.deepEqual(session.contact, { name: '', email: 'mette(a)eksempel', phone: '1234', company: 'Madsen ApS' });
    assert.ok(!JSON.stringify(session).includes('Ring efter'));
    assert.equal(session.cart.items.length, 1);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);

    // Kommer kunden tilbage til oversigten, er felterne udfyldt fra sessionen
    const again = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(again.text, /name="company" value="Madsen ApS"/);
    assert.doesNotMatch(again.text, /Ring efter/);

    // Spamfælden: et udfyldt skjult felt sender ikke noget
    const spam = await send(ctx, { ...KONTAKT, website: 'http://spam.example' }).expect(422);
    assert.match(spam.text, /Forespørgslen kunne ikke sendes/);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);

    await send(ctx, { ...KONTAKT, company: 'Madsen ApS' }).expect(302);
    assert.equal(row(ctx.db).company, 'Madsen ApS');
  });

  test('fejl ved afsendelse: 503, valgene er gemt, felterne er udfyldt – og næste forsøg lykkes', async (t) => {
    const ctx = await ready();
    const { agent, db, sent } = ctx;
    const log = t.mock.method(console, 'error', () => {});
    const besked = { ...KONTAKT, company: 'Madsen ApS', message: 'Pynten skal stå i haven.\nRing gerne først.' };

    db.exec('ALTER TABLE inquiries RENAME TO inquiries_vaek');
    const failed = await send(ctx, besked).expect(503);
    assert.match(failed.text, /Forespørgslen blev ikke sendt\. Dine valg er gemt – prøv igen om lidt\./);
    assert.match(failed.text, /<div class="fq-errors" role="alert"/);
    // Valgene står der stadig
    assert.match(failed.text, /1 × Oplyst rensdyr/);
    assert.match(failed.text, /7\. maj 2027 – 9\. maj 2027/);
    // Kontaktfelterne – også beskeden – er udfyldt fra det indsendte
    assert.match(failed.text, /name="name" value="Mette Madsen"/);
    assert.match(failed.text, /name="email" value="mette@eksempel\.dk"/);
    assert.match(failed.text, /name="phone" value="20 30 40 50"/);
    assert.match(failed.text, /name="company" value="Madsen ApS"/);
    assert.match(failed.text, />Pynten skal stå i haven\.\nRing gerne først\.<\/textarea>/);
    assert.match(failed.text, /name="accept" value="1" checked/);
    // Kurven er urørt, og beskeden ligger ikke i cookien
    const session = sessionOf(failed).data;
    assert.deepEqual(session.cart.items, [{ kind: 'product', id: productId(db, 'oplyst-rensdyr'), qty: 1 }]);
    assert.deepEqual(session.contact, { name: 'Mette Madsen', email: 'mette@eksempel.dk', phone: '20 30 40 50', company: 'Madsen ApS' });
    assert.equal(session.lastInquiry, undefined);
    assert.ok(!JSON.stringify(session).includes('haven'));
    assert.equal(sent.length, 0);
    assert.ok(log.mock.callCount() >= 1); // fejlen er skrevet i loggen
    // Også trin 1 virker, mens databasen driller
    assert.match((await agent.get('/forespoergsel').expect(200)).text, /Oplyst rensdyr/);
    assert.equal((await agent.get('/forespoergsel/tak')).headers.location, '/forespoergsel'); // ingen kvittering

    db.exec('ALTER TABLE inquiries_vaek RENAME TO inquiries');
    const done = await send(ctx, besked).expect(302);
    assert.equal(done.headers.location, '/forespoergsel/tak');
    const inq = row(db);
    assert.deepEqual([inq.ref, inq.name, inq.company, inq.message, inq.subtotal], ['PV-2027-0001', 'Mette Madsen', 'Madsen ApS', 'Pynten skal stå i haven.\nRing gerne først.', 395]);
    assert.equal(items(db).length, 1);
    assert.equal(sent.length, 2);
    assert.match((await agent.get('/forespoergsel/tak').expect(200)).text, /PV-2027-0001/);
  });

  test('en mailfejl er aldrig en fejl for kunden – men kvitteringen lover ikke en kopi', async (t) => {
    const ctx = await ready();
    t.mock.method(console, 'error', () => {});
    ctx.app.locals.mailer.inquiryReceived = async () => { throw new Error('mailserveren svarer ikke'); };
    const done = await send(ctx).expect(302);
    assert.equal(done.headers.location, '/forespoergsel/tak');
    const inq = row(ctx.db);
    assert.deepEqual([inq.ref, inq.customer_mail_sent, inq.shop_mail_sent], ['PV-2027-0001', 0, 0]);
    const thanks = await ctx.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /Vi har modtaget din forespørgsel/);
    assert.doesNotMatch(thanks.text, /sendt en kopi/);
  });

  test('kvitteringen nævner kun en kopi, når kundens mail er sendt – og kun en svartid, når den er sat', async () => {
    // Kundens mail blev ikke afleveret, teamets gjorde
    const ctx = await ready();
    ctx.app.locals.mailer.inquiryReceived = async () => ({ customer: false, shop: true });
    await send(ctx).expect(302);
    assert.deepEqual([row(ctx.db).customer_mail_sent, row(ctx.db).shop_mail_sent], [0, 1]);
    let thanks = await ctx.agent.get('/forespoergsel/tak').expect(200);
    assert.doesNotMatch(thanks.text, /sendt en kopi/);
    assert.match(thanks.text, /vender tilbage med et tilbud\. Der er ikke aftalt noget endnu\./);

    ctx.db.setSetting('response_time', 'inden for én hverdag');
    ctx.db.run('UPDATE inquiries SET customer_mail_sent = 1 WHERE id = 1');
    thanks = await ctx.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /Vi har sendt en kopi til <strong>mette@eksempel\.dk<\/strong>\./);
    assert.match(thanks.text, /vender tilbage med et tilbud – inden for én hverdag\. Der er ikke aftalt noget endnu\./);

    // Uden en sendt forespørgsel er der ingen kvittering
    assert.equal((await request(ctx.app).get('/forespoergsel/tak')).headers.location, '/forespoergsel');
  });

  test('»ser optaget ud« er en venlig besked og spærrer hverken for at fortsætte eller sende', async () => {
    const ctx = setup();
    const { db } = ctx;
    const rid = productId(db, 'julemand-180-cm');
    db.run('UPDATE products SET quantity = 1 WHERE id = :rid', { rid });
    const periode = { ...AFHENTNING, start: '2026-12-01', end: '2026-12-20' };
    async function customer() {
      const c = { ...ctx, agent: request.agent(ctx.app) };
      c._csrf = await csrfOf(c.agent);
      await addProduct(c, 'julemand-180-cm');
      return c;
    }

    // Kunde A sender og bliver bekræftet: nu er julemanden reserveret
    const a = await customer();
    await step1(a, periode).expect(302);
    assert.doesNotMatch((await a.agent.get('/forespoergsel/oversigt')).text, /Ser optaget ud/);
    await send(a).expect(302);
    assert.equal(inquiries.changeStatus(db, 1, 'bekraeftet').ok, true);

    // Kunde B ser beskeden ved linjen – og kan fortsætte og sende alligevel
    const b = await customer();
    const next = await step1(b, { ...periode, start: '2026-12-15', end: '2026-12-24' }).expect(302);
    assert.equal(next.headers.location, '/forespoergsel/oversigt');
    const note = /Ser optaget ud i perioden – send alligevel, så foreslår vi et alternativ\./;
    const cart = await b.agent.get('/forespoergsel').expect(200);
    assert.match(cart.text, note);
    assert.match(cart.text, /<button class="btn btn-primary fq-block" type="submit" name="action" value="continue">Fortsæt<\/button>/);
    const overview = await b.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, note);
    assert.match(overview.text, /<button class="btn btn-primary fq-block" type="submit">Send forespørgsel<\/button>/);
    assert.doesNotMatch(overview.text, /<button[^>]* disabled/);
    assert.doesNotMatch(overview.text, /\b\d+ ledig|på lager/); // ingen lagerantal
    const done = await send(b).expect(302);
    assert.equal(done.headers.location, '/forespoergsel/tak');
    assert.equal(row(db, 2).status, 'modtaget');

    // Teamet kan stadig ikke bekræfte en dobbeltbooking
    const blocked = inquiries.changeStatus(db, 2, 'bekraeftet');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.conflicts[0].name, 'Julemand 180 cm');

    // Uden for perioden – og uden kendt dato – er der ingen besked
    const c = await customer();
    await step1(c, { ...periode, start: '2026-12-21', end: '2026-12-28' }).expect(302);
    assert.doesNotMatch((await c.agent.get('/forespoergsel')).text, /Ser optaget ud/);
    await step1(c, { ...periode, date_mode: 'senere', when_text: 'Midt i december' }).expect(302);
    assert.doesNotMatch((await c.agent.get('/forespoergsel')).text, /Ser optaget ud/);
  });

  test('en vare uden pris gemmes med needs_quote = 1 og vises som »Pris efter aftale« – aldrig som 0 kr.', async () => {
    const ctx = await start();
    const { agent, db } = ctx;
    const styling = productId(db, 'opsaetning-af-pynt');
    await addProduct(ctx, 'opsaetning-af-pynt');
    await addProduct(ctx, 'skilt-paa-staffeli');

    const cart = await agent.get('/forespoergsel').expect(200);
    assert.match(cart.text, /<span class="fq-tag">Pris efter aftale<\/span>/);
    assert.match(cart.text, /<li>Opsætning af pynt <span class="fq-sub">\(Pris efter aftale\)<\/span><\/li>/); // under »Det kræver et tilbud«
    assert.match(cart.text, /<td data-fq-subtotal>295 kr\.<\/td>/); // kun det, der har en kendt pris

    await step1(ctx, AFHENTNING).expect(302);
    const overview = await agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /1 × Opsætning af pynt/);
    assert.match(overview.text, /<span class="fq-tag">Pris efter aftale<\/span>/);
    await send(ctx).expect(302);

    assert.deepEqual(
      items(db).map((l) => [l.kind, l.ref_id, l.quantity, l.unit_price, l.line_price, l.deposit, l.needs_quote]),
      [['product', styling, 1, 0, 0, 0, 1], ['product', productId(db, 'skilt-paa-staffeli'), 1, 295, 295, 0, 0]],
    );
    assert.equal(row(db).subtotal, 295);
    const thanks = await agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /1 × Opsætning af pynt/);
    assert.match(thanks.text, /<span class="fq-tag">Pris efter aftale<\/span>/);
    assert.match(thanks.text, /<li>Opsætning af pynt <span class="fq-sub">\(Pris efter aftale\)<\/span><\/li>/);
    assert.deepEqual(thanks.text.match(/\b0 kr\./g), ['0 kr.']); // kun »Du henter selv«

    // Sættes prisen til 0 i admin, mens varen ligger i en forespørgsel, gælder katalogprisen: linjen kræver tilbud
    const ctx2 = await start();
    await addProduct(ctx2, 'skilt-paa-staffeli');
    ctx2.db.run("UPDATE products SET price = 0 WHERE slug = 'skilt-paa-staffeli'");
    await step1(ctx2, AFHENTNING).expect(302);
    assert.match((await ctx2.agent.get('/forespoergsel/oversigt')).text, /Ingen endnu\. Du får prisen i tilbuddet\./);
    await send(ctx2).expect(302);
    assert.deepEqual([items(ctx2.db)[0].needs_quote, items(ctx2.db)[0].line_price, row(ctx2.db).subtotal], [1, 0, 0]);
  });

  test('prismærket følger »Priserne er godkendt«, og depositum står for sig', async () => {
    const ctx = await ready('oplyst-rensdyr', { ...AFHENTNING, start: '2026-12-01', end: '2026-12-20' });
    let overview = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /Alle beløb er eksempelpriser inkl\. moms/);
    assert.match(overview.text, /<td data-fq-subtotal>485 kr\.<\/td>/); // 20 dage: 395 + 6 × 15
    assert.match(overview.text, /for 20 dage/);
    assert.match(overview.text, /Depositum<span class="fq-sub">Betales særskilt og fås tilbage<\/span><\/th><td>300 kr\.<\/td>/);
    ctx.db.setSetting('prices_approved', '1');
    overview = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /Alle beløb er inkl\. moms/);
    assert.doesNotMatch(overview.text, /[Ee]ksempelpris/);
    await send(ctx).expect(302);
    assert.deepEqual([row(ctx.db).subtotal, row(ctx.db).deposit_total, row(ctx.db).days], [485, 300, 20]);
  });

  test('referencen bruger startdatoens år – eller årstallet i dag uden dato', async () => {
    const a = await ready('plantekummer-sommer', { ...AFHENTNING, start: '2027-01-02', end: '2027-01-03' });
    await send(a).expect(302);
    assert.equal(row(a.db).ref, 'PV-2027-0001');
    const b = await ready('plantekummer-sommer', { ...AFHENTNING, date_mode: 'senere', when_text: 'Engang i 2028' });
    await send(b).expect(302);
    assert.equal(row(b.db).ref, 'PV-2026-0001'); // testenes »i dag« er 20. november 2026
  });
});

describe('ordvalg og opbygning på siderne', () => {
  test('»lejeforespørgsel«, »kurv« og »Beregnes« står ingen steder – og hver side har én overskrift', async (t) => {
    t.mock.method(console, 'error', () => {});
    const ctx = await start();
    const { agent } = ctx;
    const pages = [];
    const keep = (name, res) => pages.push([name, res.text]);

    keep('tom forespørgsel', await agent.get('/forespoergsel').expect(200));
    await addProduct(ctx, 'opsaetning-af-pynt');
    await addProduct(ctx, 'lysbuer');
    await addAgreement(ctx).expect(302);
    await form(agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: packageId(ctx.db, 'lille-bordpakke') }).expect(302);
    keep('trin 1', await agent.get('/forespoergsel').expect(200));
    keep('trin 1 med fejl', await step1(ctx, { action: 'continue', date_mode: 'dato', start: 'x', fulfilment: 'levering' }).expect(422));
    await step1(ctx, { ...AFHENTNING, fulfilment: 'levering', address: 'Algade 1', city: 'Roskilde' }).expect(302);
    keep('oversigt', await agent.get('/forespoergsel/oversigt').expect(200));
    keep('oversigt med fejl', await send(ctx, {}).expect(422));
    ctx.db.exec('ALTER TABLE inquiries RENAME TO inquiries_vaek');
    keep('oversigt efter fejl ved afsendelse', await send(ctx, { ...KONTAKT, company: 'Café Kornblomst' }).expect(503));
    ctx.db.exec('ALTER TABLE inquiries_vaek RENAME TO inquiries');
    await send(ctx, { ...KONTAKT, company: 'Café Kornblomst' }).expect(302);
    keep('kvittering', await agent.get('/forespoergsel/tak').expect(200));

    for (const [name, html] of pages) {
      // Kun det, denne del af siden står for: indholdet i <main> (sidehoved og sidefod hører til skallen)
      const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
      assert.ok(main.length > 200, name);
      for (const word of ['lejeforespørgsel', 'Lejeforespørgsel', 'kurv', 'Beregnes', 'mest populære', '12 34 56 78', 'hej@lysogloejer.dk']) {
        assert.ok(!main.includes(word), `»${word}« står på siden: ${name}`);
      }
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `én <h1> på siden: ${name}`);
      assert.match(html, /<title>[^<]*(forespørgsel|Oversigt)[^<]*<\/title>/, name);
      assert.doesNotMatch(main, /<script(?![^>]* src="\/js\/forespoergsel\.js" defer)/, `kun sidens eget script: ${name}`);
      assert.doesNotMatch(main, / on[a-z]+="| style="/, `ingen indlejret kode eller stil: ${name}`);
      // Hvert felt har en etiket
      for (const [, id] of main.matchAll(/<(?:input|select|textarea)(?![^>]*type="hidden")[^>]* id="([^"]+)"/g)) {
        assert.ok(main.includes(`for="${id}"`), `feltet ${id} mangler en etiket: ${name}`);
      }
    }
    const [, step1Html] = pages.find(([name]) => name === 'trin 1');
    assert.match(step1Html, /Føj til forespørgsel|Dine valg/);
    assert.match(step1Html, /<script src="\/js\/forespoergsel\.js" defer><\/script>/);
    assert.match(pages[0][1], /Din forespørgsel er tom/);
    assert.match(pages[0][1], /»Føj til forespørgsel«/);
    // Siderne med kundens egne oplysninger gemmes ikke af browseren
    assert.equal((await agent.get('/forespoergsel')).headers['cache-control'], 'no-store');
  });
});

// ---------- Efter gennemgangen: det, der kunne gå galt ved afsendelsen ----------

describe('afsendelsen kan ikke fordobles', () => {
  // Som i en browser: oversigten hentes først. Dér får kurven sin engangsnøgle, som også står i formularen.
  async function paaOversigten(slug = 'oplyst-rensdyr') {
    const ctx = await start();
    await addProduct(ctx, slug);
    await step1(ctx, AFHENTNING).expect(302);
    const page = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    const token = page.text.match(/<input type="hidden" name="send_token" value="([A-Za-z0-9_-]{16})">/);
    assert.ok(token, 'oversigten har en engangsnøgle i formularen');
    assert.equal(sessionOf(page).data.cart.token, token[1]);
    ctx.token = token[1];
    // Cookien, som browseren har den, mens oversigten står på skærmen
    ctx.cookie = page.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
    ctx.resend = () => request(ctx.app).post('/forespoergsel/send').set('Cookie', ctx.cookie).type('form').send({ _csrf: ctx._csrf, ...KONTAKT, send_token: ctx.token });
    return ctx;
  }
  const antal = (db) => db.get('SELECT COUNT(*) AS n FROM inquiries').n;

  test('to tryk på »Send forespørgsel« fra den samme side giver én forespørgsel og ét sæt mails', async () => {
    const ctx = await paaOversigten();
    const first = await ctx.resend().expect(302);
    const second = await ctx.resend().expect(302); // den samme cookie og den samme formular én gang til
    for (const res of [first, second]) {
      assert.equal(res.headers.location, '/forespoergsel/tak');
      assert.equal(sessionOf(res).data.lastInquiry, 1);
      assert.deepEqual(sessionOf(res).data.cart, { items: [] });
    }
    assert.equal(antal(ctx.db), 1);
    assert.deepEqual(ctx.sent.map((m) => m.subject), ['Vi har modtaget din forespørgsel (PV-2027-0001)', 'Ny forespørgsel PV-2027-0001 fra Mette Madsen']);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM status_log').n, 1);
  });

  test('også når det andet tryk kommer, mens mailserveren arbejder', async () => {
    const ctx = await paaOversigten();
    const real = ctx.app.locals.mailer.inquiryReceived;
    ctx.app.locals.mailer.inquiryReceived = async (...args) => {
      await new Promise((resolve) => { setTimeout(resolve, 120); });
      return real(...args);
    };
    const svar = await Promise.all([ctx.resend(), ctx.resend(), ctx.resend()]);
    for (const res of svar) assert.deepEqual([res.status, res.headers.location], [302, '/forespoergsel/tak']);
    assert.equal(antal(ctx.db), 1);
    assert.equal(ctx.sent.length, 2);
  });

  test('Tilbage til oversigten og »Send« igen fører til kvitteringen – ikke til en forespørgsel mere', async () => {
    const ctx = await paaOversigten();
    await send(ctx, { ...KONTAKT, send_token: ctx.token }).expect(302);
    // Browseren har nu den nye cookie (kurven er tom), men formularen på den gamle side har stadig nøglen
    const again = await send(ctx, { ...KONTAKT, send_token: ctx.token }).expect(302);
    assert.equal(again.headers.location, '/forespoergsel/tak');
    assert.equal(antal(ctx.db), 1);
    assert.equal(ctx.sent.length, 2);

    // En andens nøgle giver ikke adgang til kvitteringen
    const stranger = request.agent(ctx.app);
    const _csrf = await csrfOf(stranger);
    const res = await form(stranger, '/forespoergsel/send', { _csrf, ...KONTAKT, send_token: ctx.token }).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    assert.equal((await stranger.get('/forespoergsel/tak')).headers.location, '/forespoergsel');

    // En ny forespørgsel bagefter får sin egen nøgle og gemmes som nr. 2
    await addProduct(ctx, 'bordlys-led');
    await step1(ctx, AFHENTNING).expect(302);
    const page = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    const next = page.text.match(/name="send_token" value="([^"]+)"/)[1];
    assert.notEqual(next, ctx.token);
    await send(ctx, { ...KONTAKT, send_token: next }).expect(302);
    assert.equal(antal(ctx.db), 2);
    assert.deepEqual(ctx.db.all('SELECT inquiry_id FROM inquiry_tokens ORDER BY inquiry_id').map((r) => r.inquiry_id), [1, 2]);
  });

  test('efter en fejl i kontaktfelterne er det stadig den samme nøgle – og den næste afsendelse går igennem én gang', async () => {
    const ctx = await paaOversigten();
    const bad = await send(ctx, { name: '', send_token: ctx.token }).expect(422);
    assert.match(bad.text, new RegExp(`name="send_token" value="${ctx.token}"`));
    await send(ctx, { ...KONTAKT, send_token: ctx.token }).expect(302);
    await ctx.resend().expect(302); // den gamle side sendt én gang til
    assert.equal(antal(ctx.db), 1);
  });
});

describe('en langsom mailserver holder ikke kunden hen', () => {
  test('kvitteringen vises efter højst mailWaitMs – og resultatet gemmes, når mails er sendt færdig', async () => {
    const ctx = await start();
    assert.equal(ctx.app.locals.mailWaitMs, 8000); // standard: otte sekunder
    ctx.app.locals.mailWaitMs = 40;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const real = ctx.app.locals.mailer.inquiryReceived;
    ctx.app.locals.mailer.inquiryReceived = async (...args) => {
      await gate;
      return real(...args);
    };
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302);
    const begun = Date.now();
    const res = await send(ctx).expect(302);
    assert.ok(Date.now() - begun < 2000, 'kunden venter ikke på mailserveren');
    assert.equal(res.headers.location, '/forespoergsel/tak');
    assert.deepEqual([row(ctx.db).customer_mail_sent, row(ctx.db).shop_mail_sent], [0, 0]);
    const thanks = await ctx.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /PV-2027-0001/);
    assert.doesNotMatch(thanks.text, /Vi har sendt en kopi/); // siden lover ikke en mail, der ikke er sendt endnu

    // Mailserveren svarer til sidst: mails er sendt, og det står på forespørgslen
    release();
    for (let i = 0; i < 100 && !row(ctx.db).customer_mail_sent; i++) await new Promise((resolve) => { setTimeout(resolve, 10); });
    assert.deepEqual([row(ctx.db).customer_mail_sent, row(ctx.db).shop_mail_sent], [1, 1]);
    assert.equal(ctx.sent.length, 2);
    assert.match((await ctx.agent.get('/forespoergsel/tak')).text, /Vi har sendt en kopi til <strong>mette@eksempel\.dk<\/strong>/);
  });

  test('en mailserver, der fejler sent, giver stadig ingen fejl for kunden', async (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    const ctx = await start();
    ctx.app.locals.mailWaitMs = 20;
    let fail;
    const gate = new Promise((_resolve, reject) => { fail = reject; });
    ctx.app.locals.mailer.inquiryReceived = () => gate;
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302);
    await send(ctx).expect(302);
    fail(new Error('forbindelsen røg'));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    assert.equal(row(ctx.db).status, 'modtaget');
    assert.deepEqual([row(ctx.db).customer_mail_sent, row(ctx.db).shop_mail_sent], [0, 0]);
    assert.match(String(errors.mock.calls[0].arguments[0]), /Mails om PV-2027-0001 kunne ikke sendes/);
  });
});

describe('en vare, der ikke længere kan lejes', () => {
  const SKJUL = "UPDATE products SET active = 0 WHERE slug = 'oplyst-rensdyr'";
  const BESKED = '»Oplyst rensdyr« kan ikke lejes lige nu og er taget ud af din forespørgsel.';
  async function toVarer() {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr', 2);
    await addProduct(ctx, 'bordlys-led');
    return ctx;
  }

  test('trin 1 siger, hvad der er taget ud – én gang – og tallet i sidehovedet passer', async () => {
    const ctx = await toVarer();
    ctx.db.run(SKJUL);
    const page = await ctx.agent.get('/forespoergsel').expect(200);
    assert.ok(page.text.includes(`<p class="fq-notice fq-removed" role="status">${BESKED}</p>`));
    assert.match(page.text, /class="badge">1</);
    const again = await ctx.agent.get('/forespoergsel').expect(200);
    assert.doesNotMatch(again.text, /taget ud af din forespørgsel/);
  });

  test('oversigten siger det også, når varen forsvinder mellem trin 1 og 2', async () => {
    const ctx = await toVarer();
    await step1(ctx, AFHENTNING).expect(302);
    ctx.db.run(SKJUL);
    const page = await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    assert.ok(page.text.includes(`<p class="fq-notice fq-removed" role="status">${BESKED}</p>`));
    assert.doesNotMatch(page.text.slice(page.text.indexOf('<ul class="fq-sumlines">'), page.text.indexOf('</ul>', page.text.indexOf('<ul class="fq-sumlines">'))), /rensdyr/i);
  });

  test('forespørgslen sendes ikke uden varen, før kunden har set det', async () => {
    const ctx = await toVarer();
    await step1(ctx, AFHENTNING).expect(302);
    await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    ctx.db.run(SKJUL);
    const stopped = await send(ctx, { ...KONTAKT, message: 'Vi glæder os.' }).expect(409);
    assert.ok(stopped.text.includes(`<h2>${BESKED} Tjek din forespørgsel, og send den igen.</h2>`));
    assert.match(stopped.text, /<div class="fq-errors" role="alert"/);
    assert.match(stopped.text, /name="name" value="Mette Madsen"/); // det indtastede er ikke tabt
    assert.match(stopped.text, />Vi glæder os\.<\/textarea>/);
    assert.equal(stopped.headers['cache-control'], 'private, no-cache');
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);
    assert.equal(ctx.sent.length, 0);

    // Nu har kunden set det: næste tryk sender forespørgslen med det, der er tilbage
    await send(ctx).expect(302);
    assert.deepEqual(items(ctx.db).map((l) => l.name), ['Bordlys med LED (sæt af 6)']);
  });

  test('var det den eneste vare, sendes kunden tilbage til trin 1 med beskeden – og intet gemmes', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302);
    ctx.db.run(SKJUL);
    const res = await send(ctx).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    assert.deepEqual(sessionOf(res).data.flash, { type: 'error', text: BESKED });
    const page = await ctx.agent.get('/forespoergsel').expect(200);
    assert.ok(page.text.includes(BESKED));
    assert.match(page.text, /Din forespørgsel er tom/);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);
  });

  test('beskeden: med navn, uden navn og for mange til at nævne', () => {
    const note = cartLib.droppedNote;
    assert.equal(note([]), '');
    assert.equal(note([{ name: 'Lysbue' }, { name: 'Bordlys' }], 'jeres'), '»Lysbue« og »Bordlys« kan ikke lejes lige nu og er taget ud af jeres forespørgsel.');
    assert.equal(note([{ name: 'A' }, { name: 'B' }, { name: 'C' }]), '»A«, »B« og »C« kan ikke lejes lige nu og er taget ud af din forespørgsel.');
    assert.equal(note([{ name: '' }]), 'En vare kan ikke lejes længere og er taget ud af din forespørgsel.'); // slettet i kataloget
    assert.equal(note([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }]), '4 varer kan ikke lejes længere og er taget ud af din forespørgsel.');
  });
});

describe('Tilbage-knappen efter en fejl', () => {
  test('en side med fejl må vises igen fra browserens historik (private, no-cache) – alt andet gemmes ikke (no-store)', async (t) => {
    t.mock.method(console, 'error', () => {});
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    const bad1 = await step1(ctx, { action: 'continue', date_mode: 'dato', start: '', end: '' }).expect(422);
    assert.equal(bad1.headers['cache-control'], 'private, no-cache');
    const ok1 = await step1(ctx, AFHENTNING).expect(302);
    assert.equal(ok1.headers['cache-control'], 'no-store');
    assert.equal((await ctx.agent.get('/forespoergsel/oversigt').expect(200)).headers['cache-control'], 'no-store');
    const bad2 = await send(ctx, {}).expect(422);
    assert.equal(bad2.headers['cache-control'], 'private, no-cache');
    ctx.db.exec('ALTER TABLE inquiries RENAME TO inquiries_vaek');
    const failed = await send(ctx).expect(503);
    assert.equal(failed.headers['cache-control'], 'private, no-cache');
    ctx.db.exec('ALTER TABLE inquiries_vaek RENAME TO inquiries');
    assert.equal((await send(ctx).expect(302)).headers['cache-control'], 'no-store');
    assert.equal((await ctx.agent.get('/forespoergsel/tak').expect(200)).headers['cache-control'], 'no-store');
  });
});

// ---------- Efter gennemgangen: priser uden dato, pakkens valg og virksomhedsforløbet ----------

describe('uden dato er prisen en »fra«-pris hele vejen', () => {
  const AABEN = 'Lejeperioden er ikke fastlagt endnu – den endelige pris står i tilbuddet';
  const SENERE = { action: 'continue', date_mode: 'senere', when_text: 'Til jul', postcode: '4000', fulfilment: 'afhentning' };

  test('oversigt, kvittering og mails siger »fra« – og at lejeperioden ikke er fastlagt', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr', 2); // 395 kr. for 14 dage, derefter 15 kr. pr. dag: en »fra«-pris uden dato
    await addProduct(ctx, 'plantekummer-sommer'); // 395 kr. uanset perioden: ikke en »fra«-pris
    await step1(ctx, SENERE).expect(302);

    const sider = [(await ctx.agent.get('/forespoergsel/oversigt').expect(200)).text];
    await send(ctx).expect(302);
    sider.push((await ctx.agent.get('/forespoergsel/tak').expect(200)).text);
    for (const html of sider) {
      assert.match(html, /<div class="fq-sumline-price">fra 790 kr\.<\/div>/);
      assert.match(html, /<span class="fq-sub">fra 395 kr\. pr\. stk\.<\/span>/);
      assert.match(html, /<div class="fq-sumline-price">395 kr\.<\/div>/);
      assert.ok(html.includes(`>${AABEN}</span></th><td data-fq-subtotal>fra 1.685 kr.</td>`));
    }
    assert.deepEqual([row(ctx.db).subtotal, row(ctx.db).days], [1685, 0]);

    const [kvittering, team] = ctx.sent;
    for (const mail of [kvittering, team]) {
      assert.match(mail.text, /\n- 2 × Oplyst rensdyr: fra 790 kr\.\n {2}fra 395 kr\. pr\. stk\.\n/);
      assert.match(mail.text, /\n- 1 × Plantekummer med sommerblomster \(sæt af 2\): 395 kr\.\n/);
      assert.ok(mail.text.includes(`\nLeje i alt (${AABEN.charAt(0).toLowerCase()}${AABEN.slice(1)}): fra 1.685 kr.\n`));
      assert.match(mail.html, />fra 1\.685 kr\.</);
    }
  });

  test('også uden »fra«-priser står der på oversigten, at lejeperioden ikke er fastlagt – som på kvitteringen', async () => {
    const ctx = await start();
    await addProduct(ctx, 'plantekummer-sommer');
    await step1(ctx, SENERE).expect(302);
    const overview = (await ctx.agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.ok(overview.includes(`>${AABEN}</span></th><td data-fq-subtotal>395 kr.</td>`));
    await send(ctx).expect(302);
    const thanks = (await ctx.agent.get('/forespoergsel/tak').expect(200)).text;
    assert.ok(thanks.includes(`>${AABEN}</span></th><td data-fq-subtotal>395 kr.</td>`));
  });

  test('med dato er der hverken »fra« eller forbehold', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr', 2);
    await step1(ctx, AFHENTNING).expect(302);
    const overview = (await ctx.agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.match(overview, />for 3 dage<\/span><\/th><td data-fq-subtotal>790 kr\.<\/td>/);
    await send(ctx).expect(302);
    const thanks = (await ctx.agent.get('/forespoergsel/tak').expect(200)).text;
    // Det, kunden ser (uden mærker – teksten om den åbne periode ligger klar i en attribut til scriptet på trin 1)
    const seen = (html) => html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<[^>]+>/g, ' ');
    for (const html of [overview, thanks]) assert.doesNotMatch(seen(html), /fra \d|ikke fastlagt/);
    assert.doesNotMatch(ctx.sent[0].text, /fra \d|ikke fastlagt/);
  });
});

describe('»Jeg kender ikke datoen endnu« gælder også på pakkesiden', () => {
  test('gamle datoer i kurven bruges ikke, når en pakke lægges i fra pakkesiden', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302); // kunden kender først datoen …
    const later = await step1(ctx, { ...AFHENTNING, action: 'update', date_mode: 'senere', when_text: 'Til sommer' }).expect(302); // … og fortryder
    assert.deepEqual([sessionOf(later).data.cart.dateMode, sessionOf(later).data.cart.start], ['senere', '2027-05-07']); // datoerne ligger der stadig

    const page = (await ctx.agent.get('/opsaetninger/havefesten').expect(200)).text;
    assert.doesNotMatch(page, /<input type="hidden" name="start"/); // pakkesiden sender ingen periode med
    assert.match(page, /id="fra" name="fra" value=""/);
    assert.doesNotMatch(page, /for 3 dage/);

    // Pakken lægges i, som siden sender den – uden datoer
    const added = await form(ctx.agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: packageId(ctx.db, 'havefesten') }).expect(302);
    assert.equal(sessionOf(added).data.cart.dateMode, 'senere');
    const cart = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(cart, /id="date_mode-senere" name="date_mode" value="senere" checked/);
    assert.match(cart, /<span data-fq-line-price>fra 995 kr\.<\/span>/);

    // Vælger kunden selv en periode på pakkesiden, gælder den
    const chosen = (await ctx.agent.get('/opsaetninger/havefesten?fra=2027-06-04&til=2027-06-06').expect(200)).text;
    assert.match(chosen, /<input type="hidden" name="start" value="2027-06-04"><input type="hidden" name="end" value="2027-06-06">/);
  });
});

describe('pakkens valg følger pakken', () => {
  const FINDER = { finder_occasion: 'erhverv', finder_place: 'inde' };
  // Som browseren sender formularen i trin 1, når der trykkes »Fjern«: alle felter er med.
  const fjern = (ctx, pk, tables) => step1(ctx, { action: `remove:package:${pk}`, date_mode: 'dato', start: '', end: '', when_text: '', postcode: '', guests: '', tables });

  test('pakkefinderens valg og pakkens antal borde ryger ud sammen med pakken – og følger ikke en anden forespørgsel', async () => {
    const ctx = await start();
    const pk = packageId(ctx.db, 'lille-bordpakke');
    const added = await form(ctx.agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: pk, ...FINDER }).expect(302);
    assert.deepEqual([sessionOf(added).data.cart.finder, sessionOf(added).data.cart.tables], [{ occasion: 'erhverv', place: 'inde' }, 8]);
    assert.match((await ctx.agent.get('/forespoergsel')).text, /id="tables" name="tables" value="8"/);

    const removed = await fjern(ctx, pk, '8').expect(302);
    const cart = sessionOf(removed).data.cart;
    assert.deepEqual([cart.items, cart.finder, cart.tables, cart.pkgTables], [[], null, null, undefined]);

    // Dagen efter: en helt anden vare
    await addProduct(ctx, 'plantekummer-sommer');
    assert.match((await ctx.agent.get('/forespoergsel')).text, /id="tables" name="tables" value=""/);
    await step1(ctx, { action: 'continue', date_mode: 'senere', when_text: 'Uge 50', postcode: '4000', fulfilment: 'afhentning', guests: '', tables: '' }).expect(302);
    await send(ctx).expect(302);
    assert.deepEqual([row(ctx.db).context, row(ctx.db).tables], ['', null]);
    assert.doesNotMatch(ctx.sent[1].text, /pakkefinder|Antal borde/i);
  });

  test('et antal borde, kunden selv har skrevet, bliver stående – og med pakken i forespørgslen følger valgene med', async () => {
    const ctx = await start();
    const pk = packageId(ctx.db, 'lille-bordpakke');
    await form(ctx.agent, '/forespoergsel/opsaetning', { _csrf: ctx._csrf, id: pk, ...FINDER }).expect(302);
    await addProduct(ctx, 'plantekummer-sommer');
    const typed = await step1(ctx, { ...AFHENTNING, action: 'update', tables: '12' }).expect(302);
    assert.equal(sessionOf(typed).data.cart.tables, 12);
    assert.deepEqual(sessionOf(typed).data.cart.finder, { occasion: 'erhverv', place: 'inde' }); // pakken er der stadig

    const removed = await step1(ctx, { ...AFHENTNING, action: `remove:package:${pk}`, tables: '12' }).expect(302);
    assert.deepEqual([sessionOf(removed).data.cart.finder, sessionOf(removed).data.cart.tables], [null, 12]);

    // Med pakken: pakkefinderens valg og bordene gemmes som før
    const b = await start();
    await form(b.agent, '/forespoergsel/opsaetning', { _csrf: b._csrf, id: pk, ...FINDER }).expect(302);
    await step1(b, { ...AFHENTNING, tables: '8' }).expect(302);
    await send(b).expect(302);
    assert.deepEqual([row(b.db).context, row(b.db).tables], ['Fra pakkefinderen: Butik og erhverv · Indendørs', 8]);
  });

  test('gæster og borde fra varelinjer, der er fjernet igen, gemmes ikke med et rent forslag til virksomhed', async () => {
    const ctx = await start();
    await addProduct(ctx, 'plantekummer-sommer');
    await addAgreement(ctx).expect(302);
    const filled = await step1(ctx, { ...AFHENTNING, action: 'update', guests: '40', tables: '8' }).expect(302);
    assert.deepEqual([sessionOf(filled).data.cart.guests, sessionOf(filled).data.cart.tables], [40, 8]);
    await step1(ctx, { action: `remove:product:${productId(ctx.db, 'plantekummer-sommer')}` }).expect(302);
    await step1(ctx, { action: 'continue', postcode: '4000', when_text: 'Fra foråret' }).expect(302);
    const overview = (await ctx.agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.doesNotMatch(overview, /Antal gæster|Antal borde/);
    await send(ctx, { ...KONTAKT, company: 'Café Kornblomst' }).expect(302);
    const inq = row(ctx.db);
    assert.deepEqual([inq.fulfilment, inq.guests, inq.tables, inq.days, inq.context], ['aftale', null, null, 0, '']);
  });
});

describe('forslag til virksomhed med fejl', () => {
  test('alle fejl nævnes, og det, kunden nåede at vælge, er ikke tabt', async () => {
    const ctx = await start();
    const res = await addAgreement(ctx, { place: 'kontor', areas: '3' }).expect(302); // »kontor« er ikke et kendt sted, og sæsonen mangler
    assert.equal(res.headers.location, '/erhverv#forslag');
    const session = sessionOf(res).data;
    assert.deepEqual(session.flash, { type: 'error', text: 'Vælg, hvilken type sted det er. Vælg mindst én sæson.' });
    assert.deepEqual(session.agreementDraft, { place: '', areas: 3, seasons: [] });
    assert.equal(session.cart, undefined); // intet er lagt i forespørgslen

    // Siden med formularen henter forsøget én gang: valgene og en fejl pr. felt
    const req = { session: { agreementDraft: session.agreementDraft } };
    assert.deepEqual(cartLib.takeAgreementDraft(req), {
      errors: { place: 'Vælg, hvilken type sted det er.', seasons: 'Vælg mindst én sæson.' },
      value: { place: '', areas: 3, seasons: [] },
    });
    assert.deepEqual(req.session, {});
    assert.equal(cartLib.takeAgreementDraft(req), null);
    assert.equal(cartLib.takeAgreementDraft({ session: { agreementDraft: 'vrøvl' } }), null);

    // Et forslag, der går igennem, rydder forsøget væk
    const ok = await addAgreement(ctx).expect(302);
    assert.equal(sessionOf(ok).data.agreementDraft, undefined);
    assert.ok(sessionOf(ok).data.cart.agreement);
  });
});

describe('det rene virksomhedsforløb siger »I« og »jeres«', () => {
  const main = (html) => html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // »du«, »dig«, »din«, »dit« og »dine« som hele ord
  const DU = /(?<![\p{L}])(du|dig|din|dit|dine)(?![\p{L}])/iu;

  test('beskeder, trinviser og fejl følger resten af siden', async (t) => {
    t.mock.method(console, 'error', () => {});
    const ctx = await start();
    const added = await addAgreement(ctx).expect(302);
    assert.equal(sessionOf(added).data.flash.text, 'Forslaget er føjet til jeres forespørgsel.');

    const sider = [];
    const trin1 = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(trin1, /<span class="fq-step-text">Jeres valg<\/span>/);
    sider.push(['trin 1', trin1]);

    const bad1 = (await step1(ctx, { action: 'continue' }).expect(422)).text;
    assert.match(bad1, /<a href="#postcode">Skriv jeres postnummer\.<\/a>/);
    sider.push(['trin 1 med fejl', bad1]);

    await step1(ctx, { action: 'continue', postcode: '4000' }).expect(302);
    const oversigt = (await ctx.agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.match(oversigt, /<a href="\/forespoergsel">Jeres valg<\/a>/);
    sider.push(['oversigt', oversigt]);

    const bad2 = (await send(ctx, {}).expect(422)).text;
    assert.match(bad2, /<a href="#name">Skriv navnet på jeres kontaktperson\.<\/a>/);
    assert.match(bad2, /<a href="#accept">Sæt flueben for at bekræfte, at I ved, hvornår der er en aftale\.<\/a>/);
    sider.push(['oversigt med fejl', bad2]);

    ctx.db.exec('ALTER TABLE inquiries RENAME TO inquiries_vaek');
    const failed = (await send(ctx, { ...KONTAKT, company: 'Café Kornblomst' }).expect(503)).text;
    assert.match(failed, /Forespørgslen blev ikke sendt\. Jeres valg er gemt – prøv igen om lidt\./);
    sider.push(['oversigt efter fejl ved afsendelse', failed]);
    ctx.db.exec('ALTER TABLE inquiries_vaek RENAME TO inquiries');

    await send(ctx, { ...KONTAKT, company: 'Café Kornblomst' }).expect(302);
    const tak = (await ctx.agent.get('/forespoergsel/tak').expect(200)).text;
    assert.match(tak, /<span class="fq-step-text">Jeres valg<\/span>/);
    sider.push(['kvittering', tak]);

    for (const [navn, html] of sider) {
      const hit = main(html).match(DU);
      assert.equal(hit, null, `»${hit && hit[0]}« på siden ${navn}: …${hit ? main(html).slice(Math.max(0, hit.index - 60), hit.index + 40) : ''}…`);
    }
  });

  test('med varer i forespørgslen er det stadig »du« og »din«', async () => {
    const ctx = await start();
    await addProduct(ctx, 'plantekummer-sommer');
    const added = await addAgreement(ctx).expect(302);
    assert.equal(sessionOf(added).data.flash.text, 'Forslaget er føjet til din forespørgsel.');
    const trin1 = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(trin1, /<span class="fq-step-text">Dine valg<\/span>/);
    const bad = (await step1(ctx, { action: 'continue', date_mode: 'senere', when_text: 'Til maj', fulfilment: 'afhentning' }).expect(422)).text;
    assert.match(bad, /Skriv dit postnummer\./);
    await step1(ctx, { action: 'continue', date_mode: 'senere', when_text: 'Til maj', fulfilment: 'afhentning', postcode: '4000' }).expect(302);
    const bad2 = (await send(ctx, {}).expect(422)).text;
    assert.match(bad2, /Skriv dit navn\./);
    assert.match(bad2, /Sæt flueben for at bekræfte, at du ved, hvornår der er en aftale\./);
  });
});

// ---------- Efter gennemgangen: kvitteringen, formularerne og udtrykket ----------

describe('kvitteringen er det, kunden sendte – så længe teamet ikke har rørt forespørgslen', () => {
  test('efter en ændret lejeperiode, et tilbud eller en bekræftelse lover siden ikke længere noget', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302);
    await send(ctx).expect(302);
    const fresh = (await ctx.agent.get('/forespoergsel/tak').expect(200)).text;
    for (const stykke of ['Det har du sendt', 'Der er ikke aftalt noget endnu.', '7. maj 2027 – 9. maj 2027 (3 dage)', 'Kontaktoplysninger']) assert.ok(fresh.includes(stykke), stykke);

    // Teamet retter lejeperioden: nu viser den gemte forespørgsel noget, kunden aldrig har sendt
    assert.equal(inquiries.setPeriod(ctx.db, 1, { start: '2027-06-01', end: '2027-06-20' }).ok, true);
    const moved = (await ctx.agent.get('/forespoergsel/tak').expect(200)).text;
    assert.match(moved, /<h1>Vi har modtaget din forespørgsel<\/h1>/);
    assert.match(moved, /<strong class="fq-ref">PV-2027-0001<\/strong>/);
    assert.match(moved, /Vi har behandlet forespørgslen videre, siden du sendte den\. Det, der gælder nu, står i den seneste mail fra os\./);
    assert.match(moved, /<a href="\/kontakt">skriv til os<\/a>/);
    for (const stykke of ['Det har du sendt', 'Der er ikke aftalt noget endnu', 'vender tilbage med et tilbud', '20 dage', 'Kontaktoplysninger', 'mette@eksempel.dk']) {
      assert.ok(!moved.slice(moved.indexOf('<main'), moved.indexOf('</main>')).includes(stykke), stykke);
    }
    assert.equal((moved.match(/<h1[\s>]/g) || []).length, 1);

    // Bekræftet eller annulleret: stadig den korte side – aldrig »Der er ikke aftalt noget endnu«
    for (const status of ['bekraeftet', 'annulleret']) {
      assert.equal(inquiries.changeStatus(ctx.db, 1, status).ok, true);
      const later = (await ctx.agent.get('/forespoergsel/tak').expect(200)).text;
      assert.match(later, /Vi har behandlet forespørgslen videre/);
      assert.doesNotMatch(later, /Der er ikke aftalt noget endnu|Det har du sendt/);
    }
    assert.equal(inquiries.isUntouched(inquiries.getInquiry(ctx.db, 1)), false);
  });

  test('oversigten og kvitteringen har en metabeskrivelse – som trin 1', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    const meta = (html) => (html.match(/<meta name="description" content="([^"]*)">/) || [])[1];
    assert.equal(meta((await ctx.agent.get('/forespoergsel')).text), 'Saml dine valg, og send en forespørgsel. Vi vender tilbage med et tilbud.');
    await step1(ctx, AFHENTNING).expect(302);
    assert.equal(meta((await ctx.agent.get('/forespoergsel/oversigt')).text), 'Tjek din forespørgsel, og skriv dine kontaktoplysninger, før du sender den.');
    assert.equal(meta((await send(ctx, {}).expect(422)).text), 'Tjek din forespørgsel, og skriv dine kontaktoplysninger, før du sender den.');
    await send(ctx).expect(302);
    assert.equal(meta((await ctx.agent.get('/forespoergsel/tak')).text), 'Kvittering for din forespørgsel hos Pyntvognen.');

    // Kun et forslag til virksomhed: »jeres«
    const b = await start();
    await addAgreement(b).expect(302);
    await step1(b, { action: 'continue', postcode: '4000' }).expect(302);
    assert.equal(meta((await b.agent.get('/forespoergsel/oversigt')).text), 'Tjek jeres forespørgsel, og skriv jeres kontaktoplysninger, før I sender den.');
    await send(b, { ...KONTAKT, company: 'Café Kornblomst' }).expect(302);
    assert.equal(meta((await b.agent.get('/forespoergsel/tak')).text), 'Kvittering for jeres forespørgsel hos Pyntvognen.');
  });
});

describe('formularerne tåler det, en browser – eller en anden – sender', () => {
  test('uden CSRF-nøgle afvises alle kundens formularer med 403, og intet er ændret', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302);
    await ctx.agent.get('/forespoergsel/oversigt').expect(200);
    const forsoeg = [
      ['/forespoergsel', { ...AFHENTNING, postcode: '9999' }],
      ['/forespoergsel', { action: `remove:product:${productId(ctx.db, 'oplyst-rensdyr')}` }],
      ['/forespoergsel/tilfoej', { kind: 'product', id: productId(ctx.db, 'bordlys-led'), qty: 2 }],
      ['/forespoergsel/opsaetning', { id: packageId(ctx.db, 'lille-bordpakke') }],
      ['/forespoergsel/aftale', { place: 'cafe', areas: '2', seasons: 'jul' }],
      ['/forespoergsel/send', KONTAKT],
    ];
    for (const [url, data] of forsoeg) {
      for (const _csrf of [undefined, '', 'forkert', ctx._csrf.slice(0, -1)]) {
        const res = await form(ctx.agent, url, _csrf === undefined ? data : { ...data, _csrf }).expect(403);
        assert.match(res.text, /<h1[^>]*>Siden er udløbet<\/h1>/, url);
        assert.equal(sessionOf(res), null, `${url}: kundens cookie er ikke rørt`);
      }
    }
    const page = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.equal(page.match(/data-fq-line /g).length, 1);
    assert.match(page, /class="badge">1</);
    assert.match(page, /name="postcode" value="4000"/);
    assert.doesNotMatch(page, /Forslag til virksomhed ·/);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);
    assert.equal(ctx.sent.length, 0);
  });

  test('en CSRF-nøgle med tegn, der fylder flere bytes, er bare forkert: 403 – ikke en fejl hos os', async (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    for (const _csrf of ['æ'.repeat(ctx._csrf.length), `${ctx._csrf.slice(0, -1)}é`, '€'.repeat(8)]) {
      const res = await step1(ctx, { ...AFHENTNING, _csrf }).expect(403);
      assert.match(res.text, /Siden er udløbet/);
    }
    // Sendt to gange (så får serveren en liste): også bare forkert
    await ctx.agent.post('/forespoergsel').type('form').send(`_csrf=${ctx._csrf}&_csrf=${ctx._csrf}&action=update`).expect(403);
    assert.equal(errors.mock.callCount(), 0);
    await step1(ctx, AFHENTNING).expect(302); // den rigtige nøgle virker stadig
  });

  test('for meget tekst eller for mange felter giver en dansk besked (413) – ikke »noget gik galt hos os«', async (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302);
    const big = await send(ctx, { ...KONTAKT, message: 'a'.repeat(250 * 1024) }).expect(413);
    const many = await ctx.agent.post('/forespoergsel/send').type('form')
      .send(`_csrf=${ctx._csrf}&${Array.from({ length: 1200 }, (_, i) => `felt${i}=1`).join('&')}`).expect(413);
    for (const res of [big, many]) {
      assert.match(res.text, /<h1[^>]*>Det fylder for meget<\/h1>/);
      assert.match(res.text, /Det, du sendte, fylder for meget\. Gå tilbage, gør teksten kortere, og prøv igen\./);
      assert.doesNotMatch(res.text, /noget gik galt hos os/);
      assert.match(res.text, /<html lang="da">/);
    }
    assert.equal(errors.mock.callCount(), 0); // det er ikke en fejl hos os – og skal ikke fylde loggen
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM inquiries').n, 0);
    await send(ctx).expect(302); // kurven er urørt
  });

  test('en alt for lang »hvornår«-tekst gemmes aldrig i cookien', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    const bad = await step1(ctx, { action: 'continue', date_mode: 'senere', when_text: 'ø'.repeat(5000), postcode: '4000', fulfilment: 'afhentning' }).expect(422);
    assert.match(bad.text, /<a href="#when_text">Skriv højst 120 tegn\.<\/a>/);
    const session = sessionOf(bad);
    assert.ok(session.bytes < 3500, `cookien fylder ${session.bytes} bytes`);
    assert.ok(session.data.cart.whenText.length <= 120);
    assert.equal(Buffer.byteLength(session.data.cart.whenText) <= 180, true); // højst 1,5 × 120 bytes
  });

  test('linjeskift i beskeden tæller som ét tegn – som i browserens tæller', async () => {
    // 30 linjer a 99 tegn med linjeskift imellem + ét sidste tegn = 3.000 tegn i feltet; browseren sender hvert linjeskift som to tegn.
    const typed = `${Array.from({ length: 30 }, () => 'a'.repeat(99)).join('\n')}Z`;
    assert.equal(typed.length, 3000);
    const { value } = inquiries.validateContact({ ...KONTAKT, message: typed.replace(/\n/g, '\r\n') });
    assert.equal(value.message, typed);
    assert.equal(inquiries.validateContact({ ...KONTAKT, message: 'a\rb\r\nc' }).value.message, 'a\nb\nc');

    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    await step1(ctx, AFHENTNING).expect(302);
    await send(ctx, { ...KONTAKT, message: typed.replace(/\n/g, '\r\n') }).expect(302);
    assert.equal(row(ctx.db).message, typed);
    assert.ok(row(ctx.db).message.endsWith('aZ')); // det sidste tegn er ikke klippet af
  });

  test('første og sidste dag må være den samme – og fejlen bruger felternes navne', async () => {
    const { db } = setup();
    assert.deepEqual(cartLib.validateDates(db, { start: '2026-12-10', end: '2026-12-10' }), { errors: {}, value: { start: '2026-12-10', end: '2026-12-10' }, days: 1 });
    assert.equal(cartLib.validateDates(db, { start: '2026-12-10', end: '2026-12-09' }).errors.end, 'Sidste dag kan ikke ligge før første dag.');
  });
});

describe('antal ændres uden at siden hentes igen', () => {
  test('scriptets gem i baggrunden: nyt antal, tallet til sidehovedet og det, der ser optaget ud', async () => {
    const ctx = await start();
    await addProduct(ctx, 'bordlys-led'); // 8 på lager
    await addProduct(ctx, 'oplyst-rensdyr');
    const bid = productId(ctx.db, 'bordlys-led');
    const save = (qty) => ctx.agent.post('/forespoergsel').set('X-Requested-With', 'fetch').type('form')
      .send({ _csrf: ctx._csrf, ...AFHENTNING, action: 'update', [`qty_product_${bid}`]: String(qty) });

    const ok = await save(3).expect(200);
    assert.match(ok.headers['content-type'], /^application\/json/);
    assert.deepEqual(ok.body, { count: 4, busy: {} });
    assert.equal(sessionOf(ok).data.cart.items[0].qty, 3);
    assert.equal(sessionOf(ok).data.cart.postcode, '4000'); // resten af formularen gemmes med, som ved »Opdater«

    const busy = await save(9).expect(200);
    assert.deepEqual(busy.body, { count: 10, busy: { [`product_${bid}`]: cartLib.BUSY_NOTE } });

    // Uden CSRF-nøgle: afvist som alle andre
    await ctx.agent.post('/forespoergsel').set('X-Requested-With', 'fetch').type('form').send({ action: 'update' }).expect(403);
    // Uden scriptet virker knappen som før
    assert.equal((await step1(ctx, { action: 'update', [`qty_product_${bid}`]: '2' }).expect(302)).headers.location, '/forespoergsel#valg');
  });

  test('siden og scriptet: formularen sendes ikke ved hvert tryk, og der er et sted at sige »gemt«', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'forespoergsel.js'), 'utf8');
    assert.doesNotMatch(js, /form\.submit\(\)/); // ingen ny sidevisning, når antallet ændres
    assert.match(js, /'X-Requested-With': 'fetch'/);
    // Formularen har knapper med name="action": i browseren er form.action derfor knapperne og ikke adressen.
    assert.doesNotMatch(js, /form\.action\b/);
    assert.match(js, /fetch\(form\.getAttribute\('action'\)/);
    assert.match(js, /data-open/); // uden periode står der altid, at lejeperioden ikke er fastlagt

    const ctx = await start();
    await addProduct(ctx, 'bordlys-led');
    const page = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.match(page, new RegExp(`<li class="fq-line" data-fq-line data-key="product_${productId(ctx.db, 'bordlys-led')}" `));
    assert.match(page, /<p class="visually-hidden" role="status" data-fq-saved data-ok="Antal og priser er opdateret\."/);
    assert.match(page, /<p class="fq-busy" data-fq-busy hidden><\/p>/); // tom og skjult, til scriptet
    assert.match(page, /<button class="btn btn-ghost btn-small" type="submit" name="action" value="update" data-fq-nojs>Opdater antal og priser<\/button>/);
  });
});

describe('udtrykket i »Min forespørgsel« følger resten af siden', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'forespoergsel.css'), 'utf8');
  const rule = (selector) => {
    const m = css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.[\]()]/g, '\\$&')} \\{([^}]*)\\}`));
    assert.ok(m, `reglen ${selector} findes`);
    return m[1];
  };
  const MAERKE = '<p class="price-note price-note-block price-note-example">Alle beløb er eksempelpriser inkl. moms</p>';

  test('prismærket står ved linjernes beløb – i »Dine valg«, på oversigten og i »Kendte priser«', async () => {
    const ctx = await start();
    await addProduct(ctx, 'oplyst-rensdyr');
    const trin1 = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    const valg = trin1.slice(trin1.indexOf('<section class="fq-panel" id="valg"'), trin1.indexOf('<section class="fq-panel" id="periode"'));
    assert.ok(valg.includes(MAERKE), 'prismærket står i panelet med linjerne');
    assert.ok(valg.indexOf(MAERKE) > valg.indexOf('</ul>'), 'lige under linjerne');
    const overblik = trin1.slice(trin1.indexOf('id="overblik"'));
    assert.ok(overblik.includes(MAERKE));
    assert.doesNotMatch(trin1, /fq-pricenote/); // den gamle, umærkede linje er væk

    await step1(ctx, AFHENTNING).expect(302);
    const oversigt = (await ctx.agent.get('/forespoergsel/oversigt').expect(200)).text;
    assert.equal(oversigt.split(MAERKE).length - 1, 2); // under linjerne og i »Kendte priser«
    await send(ctx).expect(302);
    const tak = (await ctx.agent.get('/forespoergsel/tak').expect(200)).text;
    assert.equal(tak.split(MAERKE).length - 1, 1); // én linje pr. prisblok er nok

    // Når priserne er godkendt i admin, er det det almindelige mærke
    ctx.db.setSetting('prices_approved', '1');
    await addProduct(ctx, 'oplyst-rensdyr');
    assert.match((await ctx.agent.get('/forespoergsel')).text, /<p class="price-note price-note-block">Alle beløb er inkl\. moms<\/p>/);
  });

  test('uden kendte priser er der ikke noget prismærke', async () => {
    const ctx = await start();
    await addProduct(ctx, 'opsaetning-af-pynt'); // »Pris efter aftale«
    const trin1 = (await ctx.agent.get('/forespoergsel').expect(200)).text;
    assert.doesNotMatch(trin1.slice(trin1.indexOf('<main')), /price-note/);
  });

  test('links i fejloversigten er mindst 44 px høje', () => {
    assert.match(rule('.fq-errors a'), /display: inline-flex;[^}]*min-height: 44px/);
    assert.match(rule('.fq-errors li'), /margin: 0;/);
  });

  test('paneler, valg og mærker bruger de fælles hjørner, kanter og fokusring', () => {
    assert.match(rule('.fq-panel'), /border: 1px solid var\(--line\); border-radius: var\(--radius-lg\)/);
    assert.match(rule('.fq-empty'), /border-radius: var\(--radius-lg\)/);
    assert.match(rule('.fq-choice'), /border: 1px solid var\(--line-strong\); border-radius: var\(--radius\)/);
    assert.match(rule('.fq-choice:has(input:checked)'), /border-color: var\(--green\); background: var\(--green-soft\); box-shadow: inset 0 0 0 1px var\(--green\)/);
    assert.match(rule('.fq-choice:has(input:focus-visible)'), /outline: 3px solid var\(--focus\)/);
    // »Kræver tilbud«: samme mærke som .mark-quote i site.css
    assert.match(rule('.fq-tag'), /border: 1px solid var\(--ink-soft\); border-radius: 6px; background: var\(--paper\); color: var\(--ink\); font: 800 \.78rem\/1\.3 var\(--body\)/);
    // Ingen egne hjørner i kundens del af stilarket (kun trinviserens runde tal)
    const kunde = css.slice(0, css.indexOf('/* ---------- Administrationen'));
    assert.deepEqual(kunde.match(/border-radius: (?!var\()[^;]+/g), ['border-radius: 50%', 'border-radius: 6px']);
  });
});
