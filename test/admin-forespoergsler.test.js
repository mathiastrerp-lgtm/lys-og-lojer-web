'use strict';
// Teamets håndtering af forespørgsler i administrationen (designbeskrivelsens afsnit 3.4, 8.5 og 9): siden om en forespørgsel,
// listen, »Send tilbud«, »Kunden har sagt ja – bekræft booking«, »Sæt/ret lejeperiode«, afslut/annullér/genåbn og reservationer.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

// Hjælperne sætter også testenes faste dato (LYS_TODAY = 2026-11-20), før appen hentes.
const { setup, csrfOf, productId } = require('./helpers');
// Mail er sat op i disse tests (afsender og modtager), så mails faktisk afleveres til testens transportlag.
// Testtilstand og manglende afsender/modtager afprøves i test/mail.test.js.
process.env.MAIL_FROM = 'Pyntvognen <kontakt@eksempel.dk>';
process.env.NOTIFY_EMAIL = 'team@eksempel.dk';
const inquiries = require('../src/inquiries');
const { peakReserved } = require('../src/availability');

// ---------- Hjælpere ----------

const KUNDE = 'mette@eksempel.dk';
const KONTAKT = { name: 'Mette Madsen', email: KUNDE, phone: '20 30 40 50', accept: '1' };
const NEEDS_DATES = 'Forespørgslen har ingen lejeperiode endnu. Sæt første og sidste dag, før bookingen bekræftes.';

const form = (agent, url, data) => agent.post(url).type('form').send(data);
const packageId = (db, slug) => db.get('SELECT id FROM packages WHERE slug = :slug', { slug }).id;
const row = (db, id) => ({ ...db.get('SELECT * FROM inquiries WHERE id = :id', { id }) });
const lines = (db, id) => db.all('SELECT name, quantity, unit_price, line_price, needs_quote FROM inquiry_items WHERE inquiry_id = :id ORDER BY id', { id }).map((l) => ({ ...l }));
const logOf = (db, id) => db.all('SELECT status, note FROM status_log WHERE inquiry_id = :id ORDER BY id', { id }).map((l) => `${l.status}: ${l.note}`);
const reserved = (db, slug, from, to) => peakReserved(db, from, to).get(productId(db, slug)) || 0;

// Teamets håndtering af borde, ydelser uden fast pris og varer med få på lager bruges ikke af sæsonpynten i kataloget,
// men maskineriet findes stadig. Testene lægger derfor selv deres varer ind: bordlanterner (bord-tilvalget), et skilt,
// en lysvæg (to på lager, lejeperiode efter aftale), en ydelse uden fast pris og en pakke til otte borde.
function bordpynt(db) {
  const vare = (slug, name, price, quantity, dimensions, placement = 'begge') => db.run(
    `INSERT INTO products (slug, name, summary, placement, price, included_days, extra_day_price, deposit, dimensions, quantity, sort)
     VALUES (:slug, :name, :name, :placement, :price, 0, 0, 0, :dimensions, :quantity, 90)`,
    { slug, name, price, quantity, dimensions, placement }).lastInsertRowid;
  const lanterner = vare('bordlanterner', 'Bordlanterner til ét bord', 110, 30, 'Højde 28 cm');
  const skilt = vare('skilt-paa-staffeli', 'Skilt på staffeli', 295, 4, 'Højde 150 cm · bredde 60 cm');
  vare('lysvaeg', 'Lysvæg med blomster og lys', 895, 2, 'Bredde 220 cm · højde 220 cm', 'indendoers');
  vare('opsaetning-af-pynt', 'Opsætning af pynten', 0, 5, ''); // en ydelse: ingen pris, ingen lejeperiode, ingen mål
  const erhverv = db.get("SELECT id FROM occasions WHERE slug = 'erhverv'").id;
  const pakke = db.run(
    `INSERT INTO packages (slug, name, summary, price, included_days, extra_day_price, deposit, occasion_id, tables, sort)
     VALUES ('lille-bordpakke', 'Lille bordpakke til otte borde', 'Bordlanterner til otte borde og et skilt ved indgangen.', 995, 0, 0, 0, :erhverv, 8, 90)`,
    { erhverv }).lastInsertRowid;
  db.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:pakke, :erhverv)', { pakke, erhverv });
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pakke, :lanterner, 8), (:pakke, :skilt, 1)', { pakke, lanterner, skilt });
  db.run(`INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
          VALUES (:pakke, :lanterner, 'To ekstra bordlanterner', 0, 2, 2, 4), (:pakke, :lyskaede, 'Tilføj lyskæde over bordene', 1, 1, 0, 1)`,
  { pakke, lanterner, lyskaede: db.get("SELECT id FROM products WHERE slug = 'lyskaede-20-m'").id });
}

// Teamet er logget ind (ctx.agent); kunderne får hver deres egen browser.
async function adminSetup() {
  const ctx = setup();
  bordpynt(ctx.db);
  const _csrf = await csrfOf(ctx.agent, '/admin/login');
  await form(ctx.agent, '/admin/login', { _csrf, password: 'hemmelig' }).expect(302);
  ctx._csrf = await csrfOf(ctx.agent, '/admin/indstillinger');
  return ctx;
}

// En kunde sender en forespørgsel gennem siden. Svar: forespørgslens id. Mails om modtagelsen ryddes væk bagefter,
// så ctx.sent kun indeholder det, teamets handlinger sender.
async function forespoergsel(ctx, { pakke = null, varer = [], forslag = false, step1, contact = {} }) {
  const agent = request.agent(ctx.app);
  const _csrf = await csrfOf(agent);
  if (pakke) await form(agent, '/forespoergsel/opsaetning', { _csrf, id: packageId(ctx.db, pakke.slug), ...pakke.felter(ctx.db) }).expect(302);
  for (const [slug, qty] of varer) await form(agent, '/forespoergsel/tilfoej', { _csrf, kind: 'product', id: productId(ctx.db, slug), qty }).expect(302);
  if (forslag) await form(agent, '/forespoergsel/aftale', { _csrf, place: 'cafe', areas: '2', seasons: ['foraar', 'sommer', 'efteraar', 'jul'] }).expect(302);
  const next = await form(agent, '/forespoergsel', { _csrf, action: 'continue', ...step1 }).expect(302);
  assert.equal(next.headers.location, '/forespoergsel/oversigt');
  const res = await form(agent, '/forespoergsel/send', { _csrf, ...KONTAKT, ...contact }).expect(302);
  assert.equal(res.headers.location, '/forespoergsel/tak');
  ctx.sent.length = 0;
  return ctx.db.get('SELECT MAX(id) AS id FROM inquiries').id;
}

const periode = (start, end) => ({ date_mode: 'dato', start, end, postcode: '4000', fulfilment: 'afhentning' });

// Pakke med dato: bordpakken med tilvalget »To ekstra bordlanterner« (fra pakkefinderen), opsætning uden fast pris og to oplyste
// rensdyr (depositum) – med levering, opsætning og nedtagning.
const medPakke = (ctx) => forespoergsel(ctx, {
  pakke: { slug: 'lille-bordpakke', felter: (db) => ({ [`addon_count_${productId(db, 'bordlanterner')}`]: '1', tables: '10', finder_occasion: 'erhverv', finder_place: 'inde' }) },
  varer: [['opsaetning-af-pynt', 1], ['oplyst-rensdyr', 2]],
  step1: {
    date_mode: 'dato', start: '2027-05-07', end: '2027-05-09', postcode: '4000', fulfilment: 'levering',
    address: 'Algade 12', city: 'Roskilde', wants_setup: '1', wants_takedown: '1', guests: '60', tables: '10',
  },
  contact: { company: 'Madsen ApS', message: 'Vi vil have pynt i butikken og ved indgangen.' },
});
// Uden dato: en lysvæg, som kunden selv henter.
const udenDato = (ctx) => forespoergsel(ctx, {
  varer: [['lysvaeg', 1]],
  step1: { date_mode: 'senere', when_text: 'En lørdag i juni 2027', postcode: '4000', fulfilment: 'afhentning' },
});
// Kun et forslag til en virksomhed.
const forslag = (ctx) => forespoergsel(ctx, {
  forslag: true, step1: { postcode: '4000', when_text: 'Gerne fra foråret' }, contact: { company: 'Café Kornblomst' },
});
// Lysvægge (der er to på lager) i en periode.
const lysvaeg = (ctx, qty, start, end) => forespoergsel(ctx, { varer: [['lysvaeg', qty]], step1: periode(start, end) });

const post = (ctx, id, action, data = {}) => form(ctx.agent, `/admin/forespoergsler/${id}/${action}`, { _csrf: ctx._csrf, ...data });
// »Kunden har sagt ja – bekræft booking«, som browseren sender det: det skjulte felt send_mail=0 og fluebenet send_mail=1.
const sigJa = (ctx, id, data = {}) => post(ctx, id, 'status', { status: 'bekraeftet', send_mail: ['0', '1'], ...data });
const page = async (ctx, id) => (await ctx.agent.get(`/admin/forespoergsler/${id}`).expect(200)).text;

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
// Det, teamet ser på siden: indholdet af <main> uden mærker og med ét mellemrum mellem ordene.
const plain = (html) => unescape(html.slice(html.indexOf('<main')).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const count = (text, re) => (text.match(re) || []).length;
const includes = (text, stykker) => { for (const s of stykker) assert.ok(text.includes(s), `siden mangler: ${s}\n\n${text}`); };
// Beskeden øverst efter en handling: [type, tekst].
const flashOf = (html) => { const m = html.match(/<div class="flash flash-(\w+)" role="status">([^<]*)<\/div>/); return m ? [m[1], unescape(m[2])] : null; };
// Fejlen øverst på siden, når en handling afvises.
const errorOf = (html) => { const m = html.match(/<div class="error-summary" role="alert">\s*<h2>([^<]*)<\/h2>/); return m ? unescape(m[1]) : null; };
// Knapperne i sidens formularer (uden navigationen og »Log ud«, som står nederst på alle sider).
const buttons = (html) => [...html.slice(html.indexOf('<main')).matchAll(/<button\b[^>]*>([^<]*)<\/button>/g)].map((m) => unescape(m[1]).trim()).filter((b) => b !== 'Log ud');

// Felter uden etiket: hvert synligt felt skal have en <label for="…"> eller stå inde i sin egen etiket.
function unlabelled(html) {
  const main = html.slice(html.indexOf('<main'));
  return [...main.matchAll(/<(?:input|textarea|select)\b[^>]*>/g)].filter((m) => !/type="hidden"/.test(m[0])).filter((m) => {
    const id = (m[0].match(/\sid="([^"]+)"/) || [])[1];
    if (id && new RegExp(`<label[^>]* for="${id}"`).test(main)) return false;
    return !(main.lastIndexOf('<label', m.index) > main.lastIndexOf('</label>', m.index));
  }).map((m) => m[0]);
}

// Det, ingen side om en forespørgsel må vise: »0 dage«, et beløb på 0 kr., det gamle ord for en forespørgsel – og værdier,
// der er sluppet uformateret ud af skabelonen.
function assertClean(html) {
  const text = plain(html);
  for (const re of [/\b0 dage\b/, /(?<![\d.])0 kr\./, /lejeforespørgsel/i, /undefined|\bnull\b|NaN|\[object/]) assert.doesNotMatch(text, re);
  assert.equal(count(html, /<h1[ >]/g), 1, 'én overskrift pr. side');
  assert.deepEqual(unlabelled(html), [], 'alle felter har en etiket');
  assert.doesNotMatch(html.slice(html.indexOf('<main')), /<script|\son[a-z]+="|style="/i); // ingen scripts og ingen typografi i mærkerne
}

// ---------- Siden om en forespørgsel ----------

describe('siden om en forespørgsel', () => {
  test('en pakke med dato: kunde, virksomhed, sted, service, pakkefinderens valg, linjer og hvad der kræver tilbud', async () => {
    const ctx = await adminSetup();
    const id = await medPakke(ctx);
    const html = await page(ctx, id);
    assert.match(html, /<title>Forespørgsel PV-2027-0001 – Administration – Pyntvognen<\/title>/);
    assert.match(html, /<h1>Forespørgsel <span class="fqa-nowrap">PV-2027-0001<\/span><\/h1>/);
    assert.match(html, /<span class="status status-modtaget"><span class="visually-hidden">Status: <\/span>Modtaget<\/span>/);
    includes(plain(html), [
      'Kunde Navn Mette Madsen Virksomhed Madsen ApS Mail mette@eksempel.dk Telefon 20 30 40 50 Modtaget',
      'Besked fra kunden Vi vil have pynt i butikken og ved indgangen.',
      'Mails ved modtagelsen Kvittering til kunden Sendt Besked til teamet Sendt',
      'Hvornår, hvor og hvordan Lejeperiode fredag den 7. maj 2027 – søndag den 9. maj 2027 (3 dage) Postnummer 4000 Levering til Algade 12, 4000 Roskilde Opsætning Ja tak Nedtagning Ja tak Antal gæster 60 Antal borde 10 Fra pakkefinderen Butik og erhverv · Indendørs',
      'Indhold 1 × Lille bordpakke til otte borde Indeholder: 8 × Bordlanterner til ét bord, Skilt på staffeli 995 kr.',
      '2 × Bordlanterner til ét bord 110 kr. pr. stk. 220 kr.',
      '1 × Opsætning af pynten Kræver tilbud',
      '2 × Oplyst rensdyr 395 kr. pr. stk. Depositum: 600 kr. 790 kr.',
      'Leje i alt (kendte priser) 2.005 kr. Depositum i alt 600 kr.',
      'Kræver tilbud Levering Opsætning Nedtagning Opsætning af pynten (Pris efter aftale)',
      'Leje i alt er 2.005 kr. (kendte priser). Kunden har bedt om levering, opsætning og nedtagning. Depositum (600 kr.) står særskilt. Lad et felt stå tomt, hvis det ikke er med.',
      'Kunden får tilbuddet på mail (mette@eksempel.dk). Status bliver »Tilbud sendt«. Intet er aftalt, før kunden har svaret ja.',
      'Bekræftelsen bruger priserne og beskeden ovenfor. Lageret tjekkes, og pynten reserveres i perioden.',
      'Historik Modtaget',
    ]);
    // En linje uden fast pris får mærket »Kræver tilbud« – aldrig et beløb
    assert.match(html, /<strong class="fq-sumline-name">1 × Opsætning af pynten<\/strong>\s*<\/div>\s*<div class="fq-sumline-price"><span class="mark-quote">Kræver tilbud<\/span><\/div>/);
    assert.match(html, /<a href="mailto:mette@eksempel\.dk">mette@eksempel\.dk<\/a>/);
    assert.match(html, /<a class="fqa-nowrap" href="tel:20304050">20 30 40 50<\/a>/);
    assert.deepEqual(buttons(html), ['Send tilbud', 'Kunden har sagt ja – bekræft booking', 'Ret lejeperiode', 'Annullér forespørgslen', 'Gem note']);
    // De tre handlinger og deres feltnavne
    assert.match(html, /<form method="post" action="\/admin\/forespoergsler\/1\/tilbud" novalidate>/);
    for (const felt of ['delivery_price', 'setup_price', 'takedown_price', 'final_total']) assert.match(html, new RegExp(`<input type="text" inputmode="numeric" id="${felt}" name="${felt}" value=""`));
    assert.match(html, /<textarea id="customer_note" name="customer_note"/);
    assert.match(html, /<input type="hidden" name="send_mail" value="0">\s*<label class="check"><input type="checkbox" name="send_mail" value="1" checked>/);
    assert.match(html, /<button class="btn btn-ghost btn-block" type="submit" formaction="\/admin\/forespoergsler\/1\/status" name="status" value="bekraeftet">/);
    assert.match(html, /<form method="post" action="\/admin\/forespoergsler\/1\/periode" novalidate>/);
    assert.match(html, /<input type="date" id="start_date" name="start_date" value="2027-05-07">/);
    assert.match(html, /<input type="date" id="end_date" name="end_date" value="2027-05-09" aria-describedby="periode-hint">/);
    assert.doesNotMatch(html, /Ser optaget ud|Sæt lejeperioden, før|Testtilstand/);
    assertClean(html);
  });

  test('uden dato: »Ikke fastlagt endnu«, kundens egen tekst – og besked om, at perioden skal sættes først', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx);
    const html = await page(ctx, id);
    includes(plain(html), [
      'Lejeperiode Ikke fastlagt endnu Kundens »hvornår« En lørdag i juni 2027 Postnummer 4000 Afhentning Kunden henter selv Opsætning Nej Nedtagning Nej',
      'Indhold 1 × Lysvæg med blomster og lys 895 kr. Leje i alt (kendte priser) 895 kr. Kræver tilbud Intet – alt i forespørgslen har en kendt pris.',
      'Kunden har sagt ja Sæt lejeperioden, før bookingen kan bekræftes. Uden datoer kan pynten ikke reserveres.',
      'Sæt lejeperiode Første dag Sidste dag Sæt lejeperiode',
    ]);
    assert.match(html, /<h2 id="periode-titel">Sæt lejeperiode<\/h2>/);
    assert.match(html, /<input type="date" id="start_date" name="start_date" value="">/);
    assert.deepEqual(buttons(html), ['Send tilbud', 'Kunden har sagt ja – bekræft booking', 'Sæt lejeperiode', 'Annullér forespørgslen', 'Gem note']);
    assert.doesNotMatch(plain(html), /\d dage?\b|Virksomhed|Antal gæster|pakkefinderen|Depositum/);
    assertClean(html);
  });

  test('kun et forslag til en virksomhed: ingen lejeperiode, ingen beløb – og levering aftales i forslaget', async () => {
    const ctx = await adminSetup();
    const id = await forslag(ctx);
    const html = await page(ctx, id);
    includes(plain(html), [
      'Navn Mette Madsen Virksomhed Café Kornblomst Mail',
      'Hvornår, hvor og hvordan Kundens »hvornår« Gerne fra foråret Postnummer 4000 Levering Levering og opsætning aftales i forslaget Indhold',
      'Indhold Sæsonaftale med 4 årlige skift Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul Kræver tilbud Kræver tilbud Sæsonaftale med 4 årlige skift (Forslag til virksomhed)',
      'Der er ingen kendte priser – alt kræver tilbud. Lad et felt stå tomt, hvis det ikke er med.',
      'Bekræftelsen bruger priserne og beskeden ovenfor. Et forslag til virksomhed reserverer ikke noget på lageret.',
    ]);
    // Et forslag har ingen lejeperiode at sætte – og bekræftelsen venter ikke på en
    assert.deepEqual(buttons(html), ['Send tilbud', 'Kunden har sagt ja – bekræft booking', 'Annullér forespørgslen', 'Gem note']);
    assert.doesNotMatch(html, /name="start_date"|name="end_date"/);
    assert.doesNotMatch(plain(html), /lejeperiode|\d kr\.|Leje i alt|Afhentning|(Opsætning|Nedtagning) (Ja|Nej)/i);
    assertClean(html);
  });

  test('det, der ser optaget ud i perioden, står øverst og på linjen – så længe forespørgslen ikke er bekræftet', async () => {
    const ctx = await adminSetup();
    const a = await lysvaeg(ctx, 2, '2027-05-07', '2027-05-09'); // begge lysvægge
    const b = await lysvaeg(ctx, 1, '2027-05-09', '2027-05-10'); // overlapper den sidste dag
    assert.doesNotMatch(await page(ctx, b), /Ser optaget ud/); // en forespørgsel reserverer intet
    await sigJa(ctx, a).expect(302);

    const html = await page(ctx, b);
    assert.match(html, /<div class="note note-warning" role="note">\s*<strong>Ser optaget ud i perioden\.<\/strong> Bookingen kan ikke bekræftes, før der er nok ledige – ret perioden, eller foreslå kunden et alternativ i tilbuddet\.\s*<ul><li>Lysvæg med blomster og lys: ønsker 1, ledige 0 af 2<\/li><\/ul>/);
    assert.match(html, /<strong class="fq-sumline-name">1 × Lysvæg med blomster og lys<\/strong>\s*<span class="fqa-busy">Ser optaget ud i perioden<\/span>/);
    assert.equal(errorOf(html), null); // en venlig besked, ikke en fejl
    assert.deepEqual(buttons(html).slice(0, 2), ['Send tilbud', 'Kunden har sagt ja – bekræft booking']); // teamet kan stadig sende et tilbud
    assertClean(html);
    // Den bekræftede booking selv ser ikke optaget ud
    assert.doesNotMatch(await page(ctx, a), /Ser optaget ud/);
  });

  test('kræver login – og en forespørgsel, der ikke findes, giver »Siden findes ikke«', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx);
    const gaest = request.agent(ctx.app);
    for (const url of ['/admin/forespoergsler', `/admin/forespoergsler/${id}`, '/admin/reservationer']) {
      const res = await gaest.get(url).expect(302);
      assert.match(res.headers.location, /^\/admin\/login/);
    }
    const _csrf = await csrfOf(gaest);
    for (const action of ['tilbud', 'status', 'periode', 'note']) {
      const res = await form(gaest, `/admin/forespoergsler/${id}/${action}`, { _csrf, status: 'annulleret', final_total: '1', start_date: '2027-06-12', end_date: '2027-06-13', internal_note: 'x' });
      assert.equal(res.status, 302, action);
      assert.match(res.headers.location, /^\/admin\/login/);
    }
    // Uden gyldigt token afvises formularen
    await ctx.agent.post(`/admin/forespoergsler/${id}/status`).type('form').send({ _csrf: 'forkert', status: 'annulleret' }).expect(403);
    assert.deepEqual([row(ctx.db, id).status, row(ctx.db, id).internal_note, row(ctx.db, id).start_date], ['modtaget', '', '']);

    await ctx.agent.get('/admin/forespoergsler/999').expect(404);
    await post(ctx, 999, 'tilbud', { final_total: '100' }).expect(404);
    await post(ctx, 999, 'status', { status: 'annulleret' }).expect(404);
    await post(ctx, 999, 'periode', { start_date: '2027-06-12', end_date: '2027-06-13' }).expect(404);
    assert.equal(ctx.sent.length, 0);
  });

  test('den interne note gemmes og vises kun her', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx);
    const res = await post(ctx, id, 'note', { internal_note: 'Ring til Mette om opsætning.\nHun er hjemme efter kl. 16.' }).expect(302);
    assert.equal(res.headers.location, `/admin/forespoergsler/${id}`);
    assert.equal(row(ctx.db, id).internal_note, 'Ring til Mette om opsætning.\nHun er hjemme efter kl. 16.');
    const html = await page(ctx, id);
    assert.deepEqual(flashOf(html), ['success', 'Noten er gemt.']);
    assert.match(html, /<label for="internal_note">Kun til jer – vises ikke for kunden<\/label><textarea id="internal_note" name="internal_note">Ring til Mette om opsætning\.\nHun er hjemme efter kl\. 16\.<\/textarea>/);
    // Noten kommer ikke med i mails til kunden
    await post(ctx, id, 'tilbud', { final_total: '895' }).expect(302);
    assert.equal(ctx.sent.length, 1);
    assert.doesNotMatch(ctx.sent[0].text + ctx.sent[0].html, /Ring til Mette/);
  });
});

// ---------- Listen ----------

describe('listen over forespørgsler', () => {
  test('viser hver slags forespørgsel uden »0 dage« og »0 kr.« – og sorterer efter startdato inden for en status', async () => {
    const ctx = await adminSetup();
    const maj = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09'); // PV-2027-0001
    const senere = await udenDato(ctx); // PV-2026-0002
    const december = await lysvaeg(ctx, 1, '2026-12-05', '2026-12-06'); // PV-2026-0003
    const cafe = await forslag(ctx); // PV-2026-0004
    const pakke = await medPakke(ctx); // PV-2027-0005

    const html = (await ctx.agent.get('/admin/forespoergsler').expect(200)).text;
    assert.match(html, /<h1>Forespørgsler<\/h1>/);
    assert.match(html, /<a class="chip" href="\/admin\/forespoergsler\?status=modtaget" aria-current="false">Modtaget \(5\)<\/a>/);
    for (const kolonne of ['Forespørgsel', 'Kunde', 'Hvornår', 'Indhold', 'Hent/lever', 'Leje', 'Modtaget']) assert.match(html, new RegExp(`<th role="columnheader" scope="col"[^>]*>${kolonne}</th>`));
    const rows = html.split('<tr role="row">').slice(2).map((r) => plain(`<main>${r}`));
    const rowOf = (ref) => rows.find((r) => r.startsWith(ref));
    // Uden filter: nyeste først
    assert.deepEqual(rows.map((r) => r.slice(0, 12)), ['PV-2027-0005', 'PV-2026-0004', 'PV-2026-0003', 'PV-2026-0002', 'PV-2027-0001']);
    assert.deepEqual(inquiries.listInquiries(ctx.db).map((i) => i.id), [pakke, cafe, december, senere, maj]);

    includes(rowOf('PV-2027-0001'), ['PV-2027-0001 Modtaget Mette Madsen 20 30 40 50 7. maj – 9. maj 3 dage 1 × Lysvæg med blomster og lys Afhentning 895 kr.']);
    includes(rowOf('PV-2026-0002'), ['Mette Madsen 20 30 40 50 En lørdag i juni 2027 Ingen dato endnu 1 × Lysvæg med blomster og lys Afhentning 895 kr.']);
    includes(rowOf('PV-2026-0004'), ['Mette Madsen Café Kornblomst 20 30 40 50 Gerne fra foråret Sæsonaftale med 4 årlige skift Indgår i forslaget Kræver tilbud']);
    assert.doesNotMatch(rowOf('PV-2026-0004'), /Ingen dato endnu|kr\./); // en sæsonaftale har ingen lejeperiode og ingen leje
    includes(rowOf('PV-2027-0005'), [
      'Mette Madsen Madsen ApS 20 30 40 50 7. maj – 9. maj 3 dage',
      '1 × Lille bordpakke til otte borde, 2 × Bordlanterner til ét bord, 1 × Opsætning af pynten, 2 × Oplyst rensdyr Levering + opsætning og nedtagning 2.005 kr.',
    ]);
    assert.match(html, /<a class="fqa-ref" href="\/admin\/forespoergsler\/4">PV-2026-0004<\/a> <span class="status status-modtaget">Modtaget<\/span>/);
    assertClean(html);

    // Med en status: efter startdato, og dem uden dato til sidst
    assert.deepEqual(inquiries.listInquiries(ctx.db, { status: 'modtaget' }).map((i) => i.id), [december, maj, pakke, senere, cafe]);
    const filtered = (await ctx.agent.get('/admin/forespoergsler?status=modtaget').expect(200)).text;
    assert.deepEqual(
      filtered.split('<tr role="row">').slice(2).map((r) => plain(`<main>${r}`).slice(0, 12)),
      ['PV-2026-0003', 'PV-2027-0001', 'PV-2027-0005', 'PV-2026-0002', 'PV-2026-0004'],
    );
    assert.match(filtered, /<a class="chip" href="\/admin\/forespoergsler\?status=modtaget" aria-current="true">Modtaget \(5\)<\/a>/);

    // En status uden forespørgsler
    const empty = (await ctx.agent.get('/admin/forespoergsler?status=afsluttet').expect(200)).text;
    assert.match(empty, /Ingen forespørgsler med denne status\./);
    assert.doesNotMatch(empty, /<table/);
    // Når listen flytter sig: et tilbud og en bekræftelse
    await post(ctx, senere, 'tilbud', { final_total: '895' }).expect(302);
    await sigJa(ctx, maj).expect(302);
    const tilbud = (await ctx.agent.get('/admin/forespoergsler?status=tilbud').expect(200)).text;
    assert.match(tilbud, /PV-2026-0002<\/a> <span class="status status-tilbud">Tilbud sendt<\/span>/);
    assert.doesNotMatch(tilbud, /PV-2027-0001/);
    assert.match(tilbud, /aria-current="true">Tilbud sendt \(1\)<\/a>/);
    assert.deepEqual(inquiries.statusCounts(ctx.db), { modtaget: 3, tilbud: 1, bekraeftet: 1, afsluttet: 0, annulleret: 0 });
  });

  test('en tom liste siger det – og forsiden af administrationen er listen', async () => {
    const ctx = await adminSetup();
    const res = await ctx.agent.get('/admin').expect(302);
    assert.equal(res.headers.location, '/admin/forespoergsler');
    const html = (await ctx.agent.get('/admin/forespoergsler').expect(200)).text;
    assert.match(html, /Ingen forespørgsler her endnu\./);
    assertClean(html);
  });
});

// ---------- Send tilbud ----------

describe('»Send tilbud«', () => {
  test('gemmer priserne og beskeden, sætter status til »Tilbud sendt«, sender mailen og skriver i historikken – og kan sendes igen', async () => {
    const ctx = await adminSetup();
    const id = await medPakke(ctx);
    const res = await post(ctx, id, 'tilbud', {
      delivery_price: '350', setup_price: '600', takedown_price: '400', final_total: '4.855', customer_note: 'Vi leverer fredag eftermiddag.',
    }).expect(302);
    assert.equal(res.headers.location, `/admin/forespoergsler/${id}`);
    let inq = row(ctx.db, id);
    assert.deepEqual(
      [inq.status, inq.delivery_price, inq.setup_price, inq.takedown_price, inq.final_total, inq.customer_note],
      ['tilbud', 350, 600, 400, 4855, 'Vi leverer fredag eftermiddag.'],
    );
    assert.equal(ctx.sent.length, 1);
    assert.deepEqual([ctx.sent[0].to, ctx.sent[0].subject], [KUNDE, 'Tilbud på din forespørgsel (PV-2027-0001)']);
    assert.match(ctx.sent[0].text, /Vi leverer fredag eftermiddag\.[\s\S]*\nSamlet pris: 4\.855 kr\.\n/);
    assert.deepEqual(logOf(ctx.db, id), ['modtaget: Sendt fra hjemmesiden', 'tilbud: Tilbud sendt til mette@eksempel.dk. Samlet pris: 4.855 kr.']);
    // Et tilbud reserverer intet
    assert.equal(peakReserved(ctx.db, '2027-05-07', '2027-05-09').size, 0);

    let html = await page(ctx, id);
    assert.deepEqual(flashOf(html), ['success', 'Tilbuddet er sendt til mette@eksempel.dk. Status er »Tilbud sendt«.']);
    assert.match(html, /<span class="status status-tilbud"><span class="visually-hidden">Status: <\/span>Tilbud sendt<\/span>/);
    assert.deepEqual(buttons(html), ['Send tilbud igen', 'Kunden har sagt ja – bekræft booking', 'Ret lejeperiode', 'Annullér forespørgslen', 'Gem note']);
    // Formularen er udfyldt med det, der blev sendt
    for (const [felt, value] of [['delivery_price', '350'], ['setup_price', '600'], ['takedown_price', '400'], ['final_total', '4855']]) assert.match(html, new RegExp(`name="${felt}" value="${value}"`));
    assert.match(html, /aria-describedby="besked-hint">Vi leverer fredag eftermiddag\.<\/textarea>/);
    includes(plain(html), ['Historik Modtaget', 'Tilbud sendt · ', 'Tilbud sendt til mette@eksempel.dk. Samlet pris: 4.855 kr.']);
    assertClean(html);

    // Sendt igen med en ny pris: et tomt felt betyder »intet beløb«
    await post(ctx, id, 'tilbud', { delivery_price: '', setup_price: '600', takedown_price: '400', final_total: '4500', customer_note: 'Levering er med i prisen.' }).expect(302);
    inq = row(ctx.db, id);
    assert.deepEqual([inq.status, inq.delivery_price, inq.setup_price, inq.final_total, inq.customer_note], ['tilbud', null, 600, 4500, 'Levering er med i prisen.']);
    assert.equal(ctx.sent.length, 2);
    assert.doesNotMatch(ctx.sent[1].text, /\nLevering: /);
    assert.match(ctx.sent[1].text, /\nSamlet pris: 4\.500 kr\.\n/);
    assert.equal(logOf(ctx.db, id)[2], 'tilbud: Tilbud sendt igen til mette@eksempel.dk. Samlet pris: 4.500 kr.');
    html = await page(ctx, id);
    assert.deepEqual(flashOf(html), ['success', 'Tilbuddet er sendt igen til mette@eksempel.dk. Status er »Tilbud sendt«.']);
    assert.equal(flashOf(await page(ctx, id)), null); // beskeden vises én gang
  });

  test('et tilbud kan være en besked uden beløb – og beløb forstås med punktum, mellemrum og »kr.«', async () => {
    const ctx = await adminSetup();
    const cafe = await forslag(ctx);
    await post(ctx, cafe, 'tilbud', { delivery_price: '', setup_price: '', takedown_price: '', final_total: '', customer_note: 'Sæsonaftalen koster 1.795 kr. pr. måned.' }).expect(302);
    const inq = row(ctx.db, cafe);
    assert.deepEqual([inq.status, inq.final_total, inq.customer_note], ['tilbud', null, 'Sæsonaftalen koster 1.795 kr. pr. måned.']);
    assert.equal(ctx.sent[0].subject, 'Tilbud på jeres forespørgsel (PV-2026-0001)');
    assert.equal(logOf(ctx.db, cafe)[1], 'tilbud: Tilbud sendt til mette@eksempel.dk.'); // uden samlet pris nævnes ingen
    assertClean(await page(ctx, cafe));

    const pakke = await medPakke(ctx);
    await post(ctx, pakke, 'tilbud', { delivery_price: '250 kr.', setup_price: '1 200', takedown_price: ' 400 ', final_total: '4.855' }).expect(302);
    const p = row(ctx.db, pakke);
    assert.deepEqual([p.delivery_price, p.setup_price, p.takedown_price, p.final_total, p.customer_note], [250, 1200, 400, 4855, '']);
  });

  test('forkerte beløb og et tomt tilbud afvises på dansk – intet gemmes, intet sendes, og det indtastede står der stadig', async () => {
    const ctx = await adminSetup();
    const id = await medPakke(ctx);
    const bad = await post(ctx, id, 'tilbud', { delivery_price: 'abc', setup_price: '12,50', takedown_price: '-5', final_total: '1300', customer_note: 'Hej Mette' }).expect(422);
    assert.equal(errorOf(bad.text), 'Tilbuddet blev ikke sendt. Ret felterne, og prøv igen.');
    for (const [felt, label, value] of [['delivery_price', 'Levering', 'abc'], ['setup_price', 'Opsætning', '12,50'], ['takedown_price', 'Nedtagning', '-5']]) {
      assert.match(bad.text, new RegExp(`<li><a href="#${felt}">${label}: Skriv beløbet i hele kroner, fx 250\\.</a></li>`));
      assert.match(bad.text, new RegExp(`id="${felt}" name="${felt}" value="${value}" autocomplete="off" aria-describedby="${felt}-fejl" aria-invalid="true">`));
      assert.match(bad.text, new RegExp(`id="${felt}-fejl"[^>]*>[^<]*Skriv beløbet i hele kroner, fx 250\\.`));
    }
    assert.match(bad.text, /name="final_total" value="1300" autocomplete="off" aria-describedby="pris-hint">/); // det rigtige felt er hverken tømt eller mærket
    assert.match(bad.text, /aria-describedby="besked-hint">Hej Mette<\/textarea>/);
    assertClean(bad.text);

    // Hverken pris eller besked: der er ikke noget tilbud at sende
    const empty = await post(ctx, id, 'tilbud', { delivery_price: '350', setup_price: '', takedown_price: '', final_total: '', customer_note: '   ' }).expect(422);
    assert.equal(errorOf(empty.text), 'Tilbuddet blev ikke sendt.');
    assert.match(empty.text, /<li><a href="#final_total">Samlet pris: Skriv en samlet pris eller en besked til kunden – ellers er der ikke noget tilbud at sende\.<\/a><\/li>/);
    assert.match(empty.text, /name="delivery_price" value="350"/);

    const inq = row(ctx.db, id);
    assert.deepEqual([inq.status, inq.delivery_price, inq.final_total, inq.customer_note], ['modtaget', null, null, '']);
    assert.equal(ctx.sent.length, 0);
    assert.deepEqual(logOf(ctx.db, id), ['modtaget: Sendt fra hjemmesiden']);
  });

  test('blev mailen ikke sendt, er tilbuddet gemt alligevel – og både beskeden og historikken siger det', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx);
    ctx.app.locals.mailer.inquiryOffer = async () => false;
    await post(ctx, id, 'tilbud', { final_total: '895', customer_note: 'Lysvæggen er ledig.' }).expect(302);
    assert.deepEqual([row(ctx.db, id).status, row(ctx.db, id).final_total], ['tilbud', 895]);
    assert.equal(logOf(ctx.db, id)[1], 'tilbud: Tilbud gemt – mailen blev ikke sendt. Samlet pris: 895 kr.');
    assert.deepEqual(flashOf(await page(ctx, id)), ['error', 'Tilbuddet er gemt, og status er »Tilbud sendt« – men mailen blev ikke sendt. Kontakt kunden direkte.']);
    await post(ctx, id, 'tilbud', { final_total: '895' }).expect(302);
    assert.equal(logOf(ctx.db, id)[2], 'tilbud: Tilbud gemt igen – mailen blev ikke sendt. Samlet pris: 895 kr.');
  });

  test('der kan ikke sendes et tilbud, når kunden har sagt ja, eller forespørgslen er annulleret', async () => {
    const ctx = await adminSetup();
    const a = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    await sigJa(ctx, a, { final_total: '895' }).expect(302);
    const b = await udenDato(ctx);
    await post(ctx, b, 'status', { status: 'annulleret' }).expect(302);
    ctx.sent.length = 0;
    for (const [id, status, tekst] of [[a, 'bekraeftet', 'bekræftet'], [b, 'annulleret', 'annulleret']]) {
      const res = await post(ctx, id, 'tilbud', { final_total: '500', customer_note: 'Ny pris' }).expect(409);
      assert.equal(errorOf(res.text), `Der kan ikke sendes et tilbud, når forespørgslen er ${tekst}.`);
      assert.equal(row(ctx.db, id).status, status);
      assert.notEqual(row(ctx.db, id).final_total, 500);
      assert.doesNotMatch(res.text, />Send tilbud( igen)?<\/button>/);
    }
    assert.equal(ctx.sent.length, 0);
  });
});

// ---------- Kunden har sagt ja ----------

describe('»Kunden har sagt ja – bekræft booking«', () => {
  test('med dato: status »Bekræftet«, pynten er reserveret, bekræftelsen er sendt – og historikken har én linje om det', async () => {
    const ctx = await adminSetup();
    const id = await medPakke(ctx);
    await post(ctx, id, 'tilbud', { delivery_price: '350', setup_price: '600', takedown_price: '400', final_total: '4855', customer_note: 'Vi leverer fredag eftermiddag.' }).expect(302);
    ctx.sent.length = 0;

    // Knappen sender formularens priser og besked med: de gælder bekræftelsen
    const res = await sigJa(ctx, id, { delivery_price: '300', setup_price: '600', takedown_price: '400', final_total: '4805', customer_note: 'Vi ses fredag kl. 15.' }).expect(302);
    assert.equal(res.headers.location, `/admin/forespoergsler/${id}`);
    const inq = row(ctx.db, id);
    assert.deepEqual([inq.status, inq.delivery_price, inq.final_total, inq.customer_note], ['bekraeftet', 300, 4805, 'Vi ses fredag kl. 15.']);
    assert.equal(ctx.sent.length, 1);
    assert.deepEqual([ctx.sent[0].to, ctx.sent[0].subject], [KUNDE, 'Din booking er bekræftet (PV-2027-0001)']);
    assert.match(ctx.sent[0].text, /Vi ses fredag kl\. 15\.[\s\S]*\nLevering: 300 kr\.\n[\s\S]*\nSamlet pris: 4\.805 kr\.\n/);
    assert.deepEqual(logOf(ctx.db, id), [
      'modtaget: Sendt fra hjemmesiden',
      'tilbud: Tilbud sendt til mette@eksempel.dk. Samlet pris: 4.855 kr.',
      'bekraeftet: Kunden har sagt ja. Bekræftelse sendt til mette@eksempel.dk.',
    ]);
    // Nu – og først nu – er pynten reserveret i perioden: pakkens 8 bordlanterner + de 2 ekstra, og de to rensdyr
    assert.equal(reserved(ctx.db, 'bordlanterner', '2027-05-07', '2027-05-09'), 10);
    assert.equal(reserved(ctx.db, 'oplyst-rensdyr', '2027-05-09', '2027-05-09'), 2);
    assert.equal(reserved(ctx.db, 'oplyst-rensdyr', '2027-05-10', '2027-05-12'), 0);

    const html = await page(ctx, id);
    assert.deepEqual(flashOf(html), ['success', 'Bookingen er bekræftet, og bekræftelsen er sendt til mette@eksempel.dk.']);
    assert.match(html, /<span class="status status-bekraeftet"><span class="visually-hidden">Status: <\/span>Bekræftet<\/span>/);
    assert.deepEqual(buttons(html), ['Ret lejeperiode', 'Afslut bookingen', 'Annullér bookingen', 'Gem note']);
    includes(plain(html), [
      'Aftalt pris og besked Levering 300 kr. Opsætning 600 kr. Nedtagning 400 kr. Samlet pris 4.805 kr. Besked til kunden Vi ses fredag kl. 15.',
      'Ledigheden tjekkes i den nye periode. Er der ikke nok ledige, bliver perioden ikke ændret.',
      'Afslut, når pynten er afleveret. En annulleret booking frigiver pynten igen.',
      'Bekræftet · ',
      'Kunden har sagt ja. Bekræftelse sendt til mette@eksempel.dk.',
    ]);
    assertClean(html);

    // Et ekstra klik på knappen sender ikke bekræftelsen igen
    await sigJa(ctx, id).expect(302);
    assert.equal(ctx.sent.length, 1);
    assert.equal(logOf(ctx.db, id).length, 3);
  });

  test('uden flueben sendes ingen mail – og historikken siger, at kunden ikke har fået en bekræftelse', async () => {
    const ctx = await adminSetup();
    const id = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    await post(ctx, id, 'status', { status: 'bekraeftet', send_mail: '0', note: 'Aftalt i telefonen.' }).expect(302);
    assert.equal(row(ctx.db, id).status, 'bekraeftet');
    assert.equal(ctx.sent.length, 0);
    assert.equal(logOf(ctx.db, id)[1], 'bekraeftet: Aftalt i telefonen. Kunden har sagt ja. Der er ikke sendt en bekræftelse på mail.');
    assert.deepEqual(flashOf(await page(ctx, id)), ['success', 'Bookingen er bekræftet. Der er ikke sendt en mail til kunden.']);

    // Kunne mailen ikke sendes, er bookingen bekræftet alligevel – og det står der
    const b = await lysvaeg(ctx, 1, '2027-06-04', '2027-06-06');
    ctx.app.locals.mailer.inquiryConfirmed = async () => false;
    await sigJa(ctx, b).expect(302);
    assert.equal(row(ctx.db, b).status, 'bekraeftet');
    assert.equal(logOf(ctx.db, b)[1], 'bekraeftet: Kunden har sagt ja. Bekræftelsen blev ikke sendt på mail.');
    assert.deepEqual(flashOf(await page(ctx, b)), ['error', 'Bookingen er bekræftet – men mailen blev ikke sendt. Kontakt kunden direkte.']);
  });

  test('uden dato afvises bekræftelsen med en dansk fejl – og går igennem, når lejeperioden er sat', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx);
    const refused = await sigJa(ctx, id, { final_total: '895', customer_note: 'Vi glæder os.' }).expect(409);
    assert.equal(errorOf(refused.text), NEEDS_DATES);
    assert.match(refused.text, /name="final_total" value="895"/); // det indtastede er ikke tabt
    assert.match(refused.text, /aria-describedby="besked-hint">Vi glæder os\.<\/textarea>/);
    assertClean(refused.text);
    const inq = row(ctx.db, id);
    assert.deepEqual([inq.status, inq.final_total, inq.customer_note], ['modtaget', null, '']); // intet er gemt
    assert.equal(ctx.sent.length, 0);
    assert.deepEqual(logOf(ctx.db, id), ['modtaget: Sendt fra hjemmesiden']);
    // Reglen ligger i inquiries.js – ikke kun i formularen
    assert.deepEqual(inquiries.changeStatus(ctx.db, id, 'bekraeftet'), { ok: false, needsDates: true, error: NEEDS_DATES });
    assert.deepEqual(inquiries.changeStatus(ctx.db, id, 'afsluttet'), { ok: false, needsDates: true, error: NEEDS_DATES });
    assert.equal(peakReserved(ctx.db, '2026-11-20', '2027-11-20').size, 0);

    await post(ctx, id, 'periode', { start_date: '2027-06-12', end_date: '2027-06-13' }).expect(302);
    assert.doesNotMatch(await page(ctx, id), /Sæt lejeperioden, før bookingen kan bekræftes/);
    await sigJa(ctx, id, { final_total: '895' }).expect(302);
    assert.equal(row(ctx.db, id).status, 'bekraeftet');
    assert.equal(ctx.sent.length, 1);
    assert.match(ctx.sent[0].text, /\nLejeperiode: 12\. juni 2027 – 13\. juni 2027 \(2 dage\)\n/);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-06-12', '2027-06-13'), 1);
  });

  test('et forslag til en virksomhed kan bekræftes uden dato: der er ingen varer at reservere', async () => {
    const ctx = await adminSetup();
    const id = await forslag(ctx);
    await post(ctx, id, 'tilbud', { customer_note: 'Sæsonaftalen koster 1.795 kr. pr. måned.' }).expect(302);
    ctx.sent.length = 0;
    await sigJa(ctx, id).expect(302);
    assert.deepEqual([row(ctx.db, id).status, row(ctx.db, id).start_date], ['bekraeftet', '']);
    assert.equal(ctx.sent.length, 1);
    assert.equal(ctx.sent[0].subject, 'Jeres booking er bekræftet (PV-2026-0001)');
    assert.equal(logOf(ctx.db, id)[2], 'bekraeftet: Kunden har sagt ja. Bekræftelse sendt til mette@eksempel.dk.');
    assert.equal(peakReserved(ctx.db, '2026-11-20', '2027-11-20').size, 0);

    const html = await page(ctx, id);
    assert.deepEqual(buttons(html), ['Afslut aftalen', 'Annullér aftalen', 'Gem note']); // en aftale – ikke en booking af varer – og ingen lejeperiode
    includes(plain(html), ['Aftalt pris og besked Besked til kunden Sæsonaftalen koster 1.795 kr. pr. måned.', 'Afslut, når aftalen er ophørt. En aftale uden varer reserverer ikke noget på lageret.']);
    assert.doesNotMatch(plain(html), /lejeperiode/i);
    assertClean(html);
  });

  test('afvises, når den ville give dobbeltbooking – indtil pynten er fri igen', async () => {
    const ctx = await adminSetup();
    const a = await lysvaeg(ctx, 2, '2027-05-07', '2027-05-09'); // begge lysvægge
    const b = await lysvaeg(ctx, 1, '2027-05-09', '2027-05-10'); // overlapper den sidste dag
    await sigJa(ctx, a).expect(302);
    ctx.sent.length = 0;

    const refused = await sigJa(ctx, b, { final_total: '895' }).expect(409);
    assert.equal(errorOf(refused.text), 'Der er ikke nok ledige i perioden.');
    assert.match(refused.text, /<div class="error-summary" role="alert">\s*<h2>[^<]*<\/h2>\s*<ul><li>Lysvæg med blomster og lys: ønsker 1, ledige 0 af 2<\/li><\/ul>/);
    assert.match(refused.text, /<span class="fqa-busy">Ser optaget ud i perioden<\/span>/);
    assert.match(refused.text, /name="final_total" value="895"/);
    assertClean(refused.text);
    assert.deepEqual([row(ctx.db, b).status, row(ctx.db, b).final_total], ['modtaget', null]);
    assert.equal(ctx.sent.length, 0);
    assert.deepEqual(logOf(ctx.db, b), ['modtaget: Sendt fra hjemmesiden']);
    // Reglen ligger i inquiries.js – også for et skift direkte til »Afsluttet«
    for (const status of ['bekraeftet', 'afsluttet']) {
      const direct = inquiries.changeStatus(ctx.db, b, status);
      assert.deepEqual([direct.ok, direct.error], [false, 'Der er ikke nok ledige i perioden.']);
      assert.deepEqual(direct.conflicts.map((c) => [c.name, c.requested, c.available, c.stock]), [['Lysvæg med blomster og lys', 1, 0, 2]]);
    }
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-09', '2027-05-10'), 2); // kun A

    // Teamet kan stadig sende et tilbud med et alternativ
    await post(ctx, b, 'tilbud', { customer_note: 'Lysvæggen er optaget den 9. maj. Vi kan tilbyde den fra den 10. maj.' }).expect(302);
    assert.equal(row(ctx.db, b).status, 'tilbud');
    await sigJa(ctx, b).expect(409);

    // Når A annulleres, er pynten fri – og B kan bekræftes
    await post(ctx, a, 'status', { status: 'annulleret', note: 'Kunden aflyste.' }).expect(302);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-07', '2027-05-10'), 0);
    await sigJa(ctx, b).expect(302);
    assert.equal(row(ctx.db, b).status, 'bekraeftet');
    // … og så kan A ikke bekræftes oven i, selvom den åbnes igen
    await post(ctx, a, 'status', { status: 'modtaget' }).expect(302);
    const again = await sigJa(ctx, a).expect(409);
    assert.equal(errorOf(again.text), 'Der er ikke nok ledige i perioden.');
    assert.match(again.text, /Lysvæg med blomster og lys: ønsker 2, ledige 1 af 2/);
    assert.equal(row(ctx.db, a).status, 'modtaget');
  });
});

// ---------- Status i øvrigt ----------

describe('afslut, annullér, genåbn – og statusser, der ikke findes', () => {
  test('en bekræftet booking kan afsluttes, åbnes igen og annulleres – uden nye mails til kunden', async () => {
    const ctx = await adminSetup();
    const id = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    await sigJa(ctx, id, { final_total: '895' }).expect(302);
    ctx.sent.length = 0;

    // Afslut: pynten er afleveret. Bookingen står stadig i kalenderen for perioden.
    await post(ctx, id, 'status', { status: 'afsluttet', note: 'Pynten er afleveret.' }).expect(302);
    assert.equal(row(ctx.db, id).status, 'afsluttet');
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-07', '2027-05-09'), 1);
    let html = await page(ctx, id);
    assert.deepEqual(flashOf(html), ['success', 'Status er ændret til Afsluttet.']);
    assert.deepEqual(buttons(html), ['Åbn bookingen igen', 'Gem note']); // hverken tilbud, periode eller annullering
    includes(plain(html), ['Åbn igen', 'Status bliver »Bekræftet« igen. Der sendes ingen mail.', 'Aftalt pris og besked Samlet pris 895 kr.']);
    await post(ctx, id, 'periode', { start_date: '2027-05-08', end_date: '2027-05-09' }).expect(422);
    assert.equal(row(ctx.db, id).start_date, '2027-05-07');

    // Åbn igen: bekræftet – men kunden har allerede fået sin bekræftelse
    await post(ctx, id, 'status', { status: 'bekraeftet' }).expect(302);
    assert.equal(row(ctx.db, id).status, 'bekraeftet');
    assert.equal(ctx.sent.length, 0);

    // Annullér: pynten er fri igen, og forespørgslen kan genåbnes som »Modtaget«
    await post(ctx, id, 'status', { status: 'annulleret', note: 'Kunden aflyste.' }).expect(302);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-07', '2027-05-09'), 0);
    html = await page(ctx, id);
    assert.deepEqual(buttons(html), ['Genåbn forespørgslen', 'Gem note']);
    includes(plain(html), ['Seneste tilbud Samlet pris 895 kr.', 'Forespørgslen får status »Modtaget« igen. Der sendes ingen mail.']);
    assertClean(html);
    await post(ctx, id, 'status', { status: 'modtaget' }).expect(302);
    assert.deepEqual(buttons(await page(ctx, id)).slice(0, 2), ['Send tilbud', 'Kunden har sagt ja – bekræft booking']);
    assert.equal(ctx.sent.length, 0);
    assert.deepEqual(logOf(ctx.db, id), [
      'modtaget: Sendt fra hjemmesiden',
      'bekraeftet: Kunden har sagt ja. Bekræftelse sendt til mette@eksempel.dk.',
      'afsluttet: Pynten er afleveret.',
      'bekraeftet: ',
      'annulleret: Kunden aflyste.',
      'modtaget: ',
    ]);
  });

  test('en ukendt status afvises i inquiries.js – og et tilbud kan kun sendes med »Send tilbud«', async () => {
    const ctx = await adminSetup();
    const id = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    for (const skaev of ['ukendt', '', 'constructor', '__proto__', 'toString', 'Bekræftet', 'bekraeftet ', undefined, null, 42, ['bekraeftet']]) {
      assert.deepEqual(inquiries.changeStatus(ctx.db, id, skaev), { ok: false, error: 'Ukendt status.' }, `status »${skaev}«`);
      assert.equal(inquiries.isStatus(skaev), false);
    }
    for (const status of Object.keys(inquiries.STATUSES)) assert.equal(inquiries.isStatus(status), true);
    assert.deepEqual(Object.keys(inquiries.STATUSES), ['modtaget', 'tilbud', 'bekraeftet', 'afsluttet', 'annulleret']);

    const unknown = await post(ctx, id, 'status', { status: 'reserveret' }).expect(409);
    assert.equal(errorOf(unknown.text), 'Ukendt status.');
    const twice = await form(ctx.agent, `/admin/forespoergsler/${id}/status`, `_csrf=${encodeURIComponent(ctx._csrf)}&status=annulleret&status=annulleret`).expect(409);
    assert.equal(errorOf(twice.text), 'Ukendt status.');
    // Status »Tilbud sendt« sættes kun af »Send tilbud«, så mailen altid kommer med
    const offer = await post(ctx, id, 'status', { status: 'tilbud' }).expect(409);
    assert.equal(errorOf(offer.text), 'Et tilbud sendes med knappen »Send tilbud«.');
    // Et forkert beløb i bekræftelsen afvises som i tilbuddet
    const bad = await sigJa(ctx, id, { final_total: 'ca. 900' }).expect(422);
    assert.equal(errorOf(bad.text), 'Status blev ikke ændret. Ret felterne, og prøv igen.');
    assert.match(bad.text, /<li><a href="#final_total">Samlet pris: Skriv beløbet i hele kroner, fx 250\.<\/a><\/li>/);

    assert.equal(row(ctx.db, id).status, 'modtaget');
    assert.deepEqual(logOf(ctx.db, id), ['modtaget: Sendt fra hjemmesiden']);
    assert.equal(ctx.sent.length, 0);
    assert.equal(peakReserved(ctx.db, '2027-05-07', '2027-05-09').size, 0);
  });
});

// ---------- Sæt eller ret lejeperioden ----------

describe('»Sæt/ret lejeperiode«', () => {
  test('sæt: datoer og dage gemmes, referencen ændres ikke, og historikken får en linje', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx);
    const res = await post(ctx, id, 'periode', { start_date: '2027-06-12', end_date: '2027-06-13' }).expect(302);
    assert.equal(res.headers.location, `/admin/forespoergsler/${id}`);
    const inq = row(ctx.db, id);
    assert.deepEqual([inq.ref, inq.status, inq.start_date, inq.end_date, inq.days, inq.subtotal, inq.when_text], ['PV-2026-0001', 'modtaget', '2027-06-12', '2027-06-13', 2, 895, 'En lørdag i juni 2027']);
    assert.deepEqual(logOf(ctx.db, id), ['modtaget: Sendt fra hjemmesiden', 'modtaget: Lejeperioden er sat til 12. juni 2027 – 13. juni 2027 (2 dage).']);
    assert.equal(ctx.sent.length, 0); // kunden får først besked med tilbuddet eller bekræftelsen

    const html = await page(ctx, id);
    assert.deepEqual(flashOf(html), ['success', 'Lejeperioden er sat til 12. juni 2027 – 13. juni 2027 (2 dage). Prisen er genberegnet for: Lysvæg med blomster og lys.']);
    includes(plain(html), ['Lejeperiode lørdag den 12. juni 2027 – søndag den 13. juni 2027 (2 dage) Kundens »hvornår« En lørdag i juni 2027']);
    assert.match(html, /<h2 id="periode-titel">Ret lejeperiode<\/h2>/);
    assert.match(html, /name="start_date" value="2027-06-12"/);
    assert.doesNotMatch(html, /Ikke fastlagt endnu|Sæt lejeperioden, før/);
    assertClean(html);

    // Teamet må fravige hjemmesidens frister: i morgen, og længere end 90 dage
    await post(ctx, id, 'periode', { start_date: '2026-11-21', end_date: '2027-03-31' }).expect(302);
    assert.deepEqual([row(ctx.db, id).start_date, row(ctx.db, id).days], ['2026-11-21', 131]);
    // Én dag er også en periode
    await post(ctx, id, 'periode', { start_date: '2027-06-12', end_date: '2027-06-12' }).expect(302);
    assert.deepEqual([row(ctx.db, id).start_date, row(ctx.db, id).end_date, row(ctx.db, id).days], ['2027-06-12', '2027-06-12', 1]);
  });

  test('ret: prisen genberegnes for linjer med fast pris; linjer, der kræver tilbud, røres ikke – og det siges', async () => {
    const ctx = await adminSetup();
    // To oplyste rensdyr (395 kr. for 14 dage, derefter 15 kr. pr. dag) i 20 dage – og opsætning uden fast pris
    const id = await forespoergsel(ctx, { varer: [['oplyst-rensdyr', 2], ['opsaetning-af-pynt', 1]], step1: periode('2026-12-01', '2026-12-20') });
    assert.deepEqual(lines(ctx.db, id), [
      { name: 'Oplyst rensdyr', quantity: 2, unit_price: 485, line_price: 970, needs_quote: 0 },
      { name: 'Opsætning af pynten', quantity: 1, unit_price: 0, line_price: 0, needs_quote: 1 },
    ]);
    await post(ctx, id, 'tilbud', { final_total: '2470', customer_note: 'Opsætningen koster 1.500 kr.' }).expect(302);
    ctx.sent.length = 0;

    await post(ctx, id, 'periode', { start_date: '2026-12-01', end_date: '2026-12-10' }).expect(302);
    const inq = row(ctx.db, id);
    assert.deepEqual([inq.ref, inq.status, inq.start_date, inq.end_date, inq.days, inq.subtotal, inq.deposit_total, inq.final_total], ['PV-2026-0001', 'tilbud', '2026-12-01', '2026-12-10', 10, 790, 600, 2470]);
    assert.deepEqual(lines(ctx.db, id), [
      { name: 'Oplyst rensdyr', quantity: 2, unit_price: 395, line_price: 790, needs_quote: 0 },
      { name: 'Opsætning af pynten', quantity: 1, unit_price: 0, line_price: 0, needs_quote: 1 },
    ]);
    assert.equal(logOf(ctx.db, id)[2], 'tilbud: Lejeperioden er ændret fra 1. december 2026 – 20. december 2026 til 1. december 2026 – 10. december 2026 (10 dage). Leje i alt: 970 kr. → 790 kr.');
    const html = await page(ctx, id);
    assert.deepEqual(flashOf(html), ['success', 'Lejeperioden er rettet til 1. december 2026 – 10. december 2026 (10 dage). Prisen er genberegnet for: Oplyst rensdyr. Ikke ændret: Opsætning af pynten (kræver tilbud). Lejen har ændret sig – tjek den samlede pris i tilbuddet.']);
    includes(plain(html), ['2 × Oplyst rensdyr 395 kr. pr. stk. Depositum: 600 kr. 790 kr.', '1 × Opsætning af pynten Kræver tilbud', 'Leje i alt (kendte priser) 790 kr.']);
    assertClean(html);
    assert.equal(ctx.sent.length, 0);

    // Længere igen: 30 dage = 395 + 16 × 15 kr. pr. rensdyr
    const result = inquiries.setPeriod(ctx.db, id, { start: '2026-12-01', end: '2026-12-30' });
    assert.equal(result.ok, true);
    assert.deepEqual(result.previous, { start: '2026-12-01', end: '2026-12-10', days: 10, subtotal: 790 });
    assert.deepEqual(result.recalculated, [{ name: 'Oplyst rensdyr', from: 790, to: 1270 }]);
    assert.deepEqual(result.untouched, [{ name: 'Opsætning af pynten', reason: 'kræver tilbud' }]);
    assert.deepEqual([result.inquiry.days, result.inquiry.subtotal], [30, 1270]);

    // Samme periode igen: prisen er den samme, og historikken nævner ingen ændring i lejen
    await post(ctx, id, 'periode', { start_date: '2026-12-01', end_date: '2026-12-30' }).expect(302);
    assert.equal(logOf(ctx.db, id).at(-1), 'tilbud: Lejeperioden er ændret fra 1. december 2026 – 30. december 2026 til 1. december 2026 – 30. december 2026 (30 dage).');
    assert.doesNotMatch(flashOf(await page(ctx, id))[1], /Lejen har ændret sig/);
  });

  test('en vare, der ikke længere har en fast pris, beholder sin linje urørt', async () => {
    const ctx = await adminSetup();
    const id = await forespoergsel(ctx, { varer: [['oplyst-rensdyr', 1], ['lysvaeg', 1]], step1: periode('2026-12-01', '2026-12-20') });
    ctx.db.run("UPDATE products SET price = 0 WHERE slug = 'oplyst-rensdyr'"); // nu »Pris efter aftale« i kataloget
    const result = inquiries.setPeriod(ctx.db, id, { start: '2026-12-01', end: '2026-12-10' });
    assert.equal(result.ok, true);
    assert.deepEqual(result.untouched, [{ name: 'Oplyst rensdyr', reason: 'varen har ingen fast pris længere' }]);
    assert.deepEqual(result.recalculated, [{ name: 'Lysvæg med blomster og lys', from: 895, to: 895 }]);
    assert.deepEqual(lines(ctx.db, id).map((l) => [l.name, l.line_price]), [['Oplyst rensdyr', 485], ['Lysvæg med blomster og lys', 895]]); // 20-dages-prisen står der stadig
    assert.equal(row(ctx.db, id).subtotal, 1380);
  });

  test('sidste dag før første dag, tomme felter og vrøvl afvises på dansk – og intet ændres', async () => {
    const ctx = await adminSetup();
    const id = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    const cases = [
      [{ start_date: '2027-05-10', end_date: '2027-05-08' }, 'end_date', 'Sidste dag', 'Sidste dag må ikke ligge før første dag.'],
      [{ start_date: '', end_date: '2027-05-08' }, 'start_date', 'Første dag', 'Vælg første dag.'],
      [{ start_date: '2027-05-10', end_date: '' }, 'end_date', 'Sidste dag', 'Vælg sidste dag.'],
      [{ start_date: 'i morgen', end_date: '2027-05-08' }, 'start_date', 'Første dag', 'Første dag er ikke en gyldig dato.'],
      [{ start_date: '2027-05-10', end_date: '2027-02-30' }, 'end_date', 'Sidste dag', 'Sidste dag er ikke en gyldig dato.'],
    ];
    for (const [data, felt, label, fejl] of cases) {
      const res = await post(ctx, id, 'periode', data).expect(422);
      assert.equal(errorOf(res.text), 'Lejeperioden blev ikke gemt.');
      assert.ok(res.text.includes(`<li><a href="#${felt}">${label}: ${fejl}</a></li>`), fejl);
      assert.match(res.text, new RegExp(`id="${felt}" name="${felt}" value="${data[felt]}"[^>]*aria-invalid="true"`));
      assert.match(res.text, new RegExp(`id="${felt}-fejl"`));
      assertClean(res.text);
    }
    await form(ctx.agent, `/admin/forespoergsler/${id}/periode`, { _csrf: ctx._csrf }).expect(422); // helt uden felter
    const inq = row(ctx.db, id);
    assert.deepEqual([inq.start_date, inq.end_date, inq.days], ['2027-05-07', '2027-05-09', 3]);
    assert.deepEqual(logOf(ctx.db, id), ['modtaget: Sendt fra hjemmesiden']);
  });

  test('en bekræftet booking flyttes kun, når der er ledigt i den nye periode – uden at tælle bookingen selv', async () => {
    const ctx = await adminSetup();
    const a = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    const b = await lysvaeg(ctx, 2, '2027-05-14', '2027-05-16'); // begge lysvægge ugen efter
    await sigJa(ctx, a).expect(302);
    await sigJa(ctx, b).expect(302);
    ctx.sent.length = 0;

    // Ind i B's periode: afvises, og A står, hvor den stod
    const refused = await post(ctx, a, 'periode', { start_date: '2027-05-15', end_date: '2027-05-17' }).expect(409);
    assert.equal(errorOf(refused.text), 'Lejeperioden blev ikke ændret: der er ikke nok ledige i den nye periode.');
    assert.match(refused.text, /<ul><li>Lysvæg med blomster og lys: ønsker 1, ledige 0 af 2<\/li><\/ul>/);
    assert.match(refused.text, /name="start_date" value="2027-05-15"/); // det indtastede står der stadig
    assertClean(refused.text);
    let inq = row(ctx.db, a);
    assert.deepEqual([inq.status, inq.start_date, inq.end_date, inq.days], ['bekraeftet', '2027-05-07', '2027-05-09', 3]);
    assert.equal(logOf(ctx.db, a).length, 2);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-07', '2027-05-09'), 1);

    // En dag senere: overlapper kun bookingen selv – det er ikke en konflikt
    await post(ctx, a, 'periode', { start_date: '2027-05-08', end_date: '2027-05-10' }).expect(302);
    inq = row(ctx.db, a);
    assert.deepEqual([inq.status, inq.start_date, inq.end_date], ['bekraeftet', '2027-05-08', '2027-05-10']);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-07', '2027-05-07'), 0);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-10', '2027-05-10'), 1);
    assert.equal(logOf(ctx.db, a)[2], 'bekraeftet: Lejeperioden er ændret fra 7. maj 2027 – 9. maj 2027 til 8. maj 2027 – 10. maj 2027 (3 dage).');
    // B (begge lysvægge) kan ikke flyttes ind over A
    await post(ctx, b, 'periode', { start_date: '2027-05-10', end_date: '2027-05-12' }).expect(409);
    assert.equal(row(ctx.db, b).start_date, '2027-05-14');
    // B har hele lageret og flyttes én dag inden for sin egen periode: talte bookingen sig selv med, var der ingen ledige
    await post(ctx, b, 'periode', { start_date: '2027-05-15', end_date: '2027-05-17' }).expect(302);
    assert.deepEqual([row(ctx.db, b).status, row(ctx.db, b).start_date, row(ctx.db, b).end_date], ['bekraeftet', '2027-05-15', '2027-05-17']);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-14', '2027-05-14'), 0);
    assert.equal(reserved(ctx.db, 'lysvaeg', '2027-05-17', '2027-05-17'), 2);
    assert.equal(ctx.sent.length, 0);

    // En forespørgsel, der ikke er bekræftet, må gerne flyttes ind i en optaget periode: den reserverer intet, men siden siger det
    const c = await lysvaeg(ctx, 1, '2027-06-04', '2027-06-06');
    await post(ctx, c, 'periode', { start_date: '2027-05-14', end_date: '2027-05-16' }).expect(302);
    assert.equal(row(ctx.db, c).start_date, '2027-05-14');
    assert.match(await page(ctx, c), /<strong>Ser optaget ud i perioden\.<\/strong>/);
  });

  test('perioden kan ikke ændres på en annulleret eller afsluttet forespørgsel – og et forslag har ingen', async () => {
    const ctx = await adminSetup();
    const a = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    await post(ctx, a, 'status', { status: 'annulleret' }).expect(302);
    const cancelled = await post(ctx, a, 'periode', { start_date: '2027-05-08', end_date: '2027-05-09' }).expect(422);
    assert.equal(errorOf(cancelled.text), 'Lejeperioden kan ikke ændres, når forespørgslen er annulleret.');
    assert.equal(row(ctx.db, a).start_date, '2027-05-07');

    const cafe = await forslag(ctx);
    const none = await post(ctx, cafe, 'periode', { start_date: '2027-03-01', end_date: '2027-03-31' }).expect(422);
    assert.equal(errorOf(none.text), 'Forespørgslen har ingen varer. Et forslag til virksomhed har ingen lejeperiode.');
    assert.deepEqual([row(ctx.db, cafe).start_date, row(ctx.db, cafe).days], ['', 0]);
    assert.deepEqual(inquiries.PERIOD_STATUSES, ['modtaget', 'tilbud', 'bekraeftet']);
  });
});

// ---------- Reservationer ----------

describe('reservationer og ledighed', () => {
  const tables = (html) => plain(html);

  test('bekræftede bookinger i perioden, og hvor mange der er ledige på den travleste dag', async () => {
    const ctx = await adminSetup();
    const a = await lysvaeg(ctx, 2, '2027-05-07', '2027-05-09');
    const b = await medPakke(ctx); // 7.–9. maj
    await lysvaeg(ctx, 1, '2027-05-20', '2027-05-21'); // kun en forespørgsel: reserverer intet
    const d = await lysvaeg(ctx, 1, '2027-07-02', '2027-07-04'); // bekræftet, men uden for perioden
    for (const id of [a, b, d]) await sigJa(ctx, id).expect(302);

    const html = (await ctx.agent.get('/admin/reservationer?fra=2027-05-01&til=2027-05-31').expect(200)).text;
    assert.match(html, /<h1>Reservationer og ledighed<\/h1>/);
    assert.match(html, /<label for="fra">Fra<\/label><input type="date" id="fra" name="fra" value="2027-05-01">/);
    assert.match(html, /<label for="til">Til<\/label><input type="date" id="til" name="til" value="2027-05-31">/);
    const text = tables(html);
    includes(text, [
      'Bekræftede bookinger i perioden Booking Periode Kunde Indhold Hent/lever',
      'PV-2027-0001 Bekræftet 7. maj – 9. maj 3 dage Mette Madsen 2 × Lysvæg med blomster og lys Afhentning',
      'PV-2027-0002 Bekræftet 7. maj – 9. maj 3 dage Mette Madsen Madsen ApS 1 × Lille bordpakke til otte borde, 2 × Bordlanterner til ét bord, 1 × Opsætning af pynten, 2 × Oplyst rensdyr Levering: Algade 12, 4000 Roskilde',
      'Ledighed pr. produkt Produkt Lager Reserveret Ledige',
      'Lysvæg med blomster og lys 2 2 0',
      'Bordlanterner til ét bord 30 10 20',
      'Oplyst rensdyr 4 2 2',
      '»Lager« er det antal, I har i alt. »Reserveret« er det højeste antal, der er reserveret på en enkelt dag i perioden.',
    ]);
    assert.doesNotMatch(text, /PV-2027-0003|PV-2027-0004|Bekræftede aftaler uden lejeperiode/);
    assert.match(html, /<td class="num"><strong class="error">0<\/strong><\/td>/); // intet ledigt er markeret
    assert.match(html, /<a class="fqa-ref" href="\/admin\/forespoergsler\/1">PV-2027-0001<\/a>/);
    assertClean(html);

    // Juli: kun den ene booking
    const juli = tables((await ctx.agent.get('/admin/reservationer?fra=2027-07-01&til=2027-07-31').expect(200)).text);
    includes(juli, ['PV-2027-0004 Bekræftet 2. jul. – 4. jul. 3 dage', 'Lysvæg med blomster og lys 2 1 1']);
    assert.doesNotMatch(juli, /PV-2027-0001|PV-2027-0002/);

    // En afsluttet booking står der stadig; en annulleret gør ikke
    await post(ctx, a, 'status', { status: 'afsluttet' }).expect(302);
    await post(ctx, b, 'status', { status: 'annulleret' }).expect(302);
    const efter = tables((await ctx.agent.get('/admin/reservationer?fra=2027-05-01&til=2027-05-31').expect(200)).text);
    includes(efter, ['PV-2027-0001 Afsluttet 7. maj – 9. maj', 'Lysvæg med blomster og lys 2 2 0', 'Oplyst rensdyr 4 0 4']);
    assert.doesNotMatch(efter, /PV-2027-0002/);
  });

  test('efter et bekræftet forslag virker siden stadig: aftalen står for sig og reserverer intet', async () => {
    const ctx = await adminSetup();
    const cafe = await forslag(ctx);
    await sigJa(ctx, cafe, { customer_note: 'Sæsonaftalen koster 1.795 kr. pr. måned.' }).expect(302);
    assert.equal(row(ctx.db, cafe).status, 'bekraeftet');

    const html = (await ctx.agent.get('/admin/reservationer').expect(200)).text; // uden periode: i dag og 30 dage frem
    assert.match(html, /name="fra" value="2026-11-20">/);
    assert.match(html, /name="til" value="2026-12-20">/);
    const text = tables(html);
    includes(text, [
      'Bekræftede bookinger i perioden Ingen bekræftede bookinger i perioden.',
      'Bekræftede aftaler uden lejeperiode Fx en sæsonaftale. De reserverer ikke noget på lageret. Aftale Hvornår Kunde Indhold Hent/lever PV-2026-0001 Bekræftet Gerne fra foråret Mette Madsen Café Kornblomst Sæsonaftale med 4 årlige skift Levering og opsætning aftales i forslaget',
      'Ledighed pr. produkt',
      'Lysvæg med blomster og lys 2 0 2',
    ]);
    assertClean(html);
    assert.deepEqual(inquiries.listBookings(ctx.db, { from: '2026-11-20', to: '2026-12-20' }).undated.map((i) => i.id), [cafe]);
    // Også listen og siden om aftalen selv
    for (const url of ['/admin/forespoergsler', '/admin/forespoergsler?status=bekraeftet', `/admin/forespoergsler/${cafe}`]) {
      const res = await ctx.agent.get(url).expect(200);
      assert.match(res.text, /PV-2026-0001/);
      assertClean(res.text);
    }

    // Aftalen står der uanset perioden – også sammen med en almindelig booking
    const a = await lysvaeg(ctx, 1, '2027-05-07', '2027-05-09');
    await sigJa(ctx, a).expect(302);
    const maj = tables((await ctx.agent.get('/admin/reservationer?fra=2027-05-01&til=2027-05-31').expect(200)).text);
    includes(maj, ['PV-2027-0002 Bekræftet 7. maj – 9. maj 3 dage', 'Bekræftede aftaler uden lejeperiode', 'PV-2026-0001 Bekræftet Gerne fra foråret', 'Lysvæg med blomster og lys 2 1 1']);
    // Når aftalen er annulleret, er den væk
    await post(ctx, cafe, 'status', { status: 'annulleret' }).expect(302);
    assert.doesNotMatch((await ctx.agent.get('/admin/reservationer').expect(200)).text, /PV-2026-0001|Bekræftede aftaler uden lejeperiode/);
  });

  test('en forespørgsel uden dato vælter ikke siden – heller ikke hvis den står som bekræftet i databasen', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx);
    assert.doesNotMatch((await ctx.agent.get('/admin/reservationer').expect(200)).text, /PV-2026-0001/); // en forespørgsel er ikke en booking
    // Kan ikke ske gennem siden (bekræftelsen kræver datoer), men en ældre database kan indeholde det
    ctx.db.run("UPDATE inquiries SET status = 'bekraeftet' WHERE id = :id", { id });
    const html = (await ctx.agent.get('/admin/reservationer?fra=2027-06-01&til=2027-06-30').expect(200)).text;
    includes(tables(html), [
      'Ingen bekræftede bookinger i perioden.',
      'Bekræftede aftaler uden lejeperiode',
      'PV-2026-0001 Bekræftet En lørdag i juni 2027 Mette Madsen 1 × Lysvæg med blomster og lys Afhentning',
      'Lysvæg med blomster og lys 2 0 2', // uden datoer er intet reserveret
    ]);
    assertClean(html);
    assertClean(await page(ctx, id));
    assertClean((await ctx.agent.get('/admin/forespoergsler?status=bekraeftet').expect(200)).text);
  });

  test('skæve datoer i adressen giver stadig en side', async () => {
    const ctx = await adminSetup();
    for (const [query, fra, til] of [
      ['fra=vrøvl&til=2027-01-01', '2026-11-20', '2027-01-01'],
      ['fra=2027-05-10&til=2027-05-01', '2027-05-10', '2027-05-10'], // slut før start: én dag
      ['fra=2027-01-01&til=2030-01-01', '2027-01-01', '2028-01-02'], // højst et år frem
      ['fra=2027-05-01&fra=2027-06-01', '2026-11-20', '2026-12-20'],
    ]) {
      const html = (await ctx.agent.get(`/admin/reservationer?${query}`).expect(200)).text;
      assert.match(html, new RegExp(`name="fra" value="${fra}">`), query);
      assert.match(html, new RegExp(`name="til" value="${til}">`), query);
    }
  });
});

// ---------- Efter gennemgangen ----------

describe('uden lejeperiode er lejen en »fra«-pris – også for teamet', () => {
  test('listen og siden om forespørgslen siger »fra«, indtil lejeperioden er sat', async () => {
    const ctx = await adminSetup();
    // To oplyste rensdyr (395 kr. for 14 dage, derefter 15 kr. pr. dag) uden dato
    const id = await forespoergsel(ctx, {
      varer: [['oplyst-rensdyr', 2]],
      step1: { date_mode: 'senere', when_text: 'Til jul', postcode: '4000', fulfilment: 'afhentning' },
    });
    const liste = plain((await ctx.agent.get('/admin/forespoergsler').expect(200)).text);
    includes(liste, ['2 × Oplyst rensdyr Afhentning fra 790 kr.']);

    const html = await page(ctx, id);
    includes(plain(html), [
      '2 × Oplyst rensdyr fra 395 kr. pr. stk. Depositum: 600 kr. fra 790 kr.',
      'Leje i alt (kendte priser – lejeperioden er ikke fastlagt) fra 790 kr.',
      'Leje i alt er fra 790 kr. (kendte priser).',
    ]);
    assertClean(html);

    // Med en lejeperiode på 20 dage er prisen kendt: 395 + 6 × 15 = 485 kr. pr. stk.
    await post(ctx, id, 'periode', { start_date: '2026-12-01', end_date: '2026-12-20' }).expect(302);
    const efter = plain(await page(ctx, id));
    includes(efter, ['2 × Oplyst rensdyr 485 kr. pr. stk. Depositum: 600 kr. 970 kr.', 'Leje i alt (kendte priser) 970 kr.', 'Leje i alt er 970 kr. (kendte priser).']);
    assert.doesNotMatch(efter, /fra \d|ikke fastlagt/);
    assert.doesNotMatch(plain((await ctx.agent.get('/admin/forespoergsler').expect(200)).text), /fra \d/);
  });

  test('en vare uden pris for ekstra dage er ikke en »fra«-pris', async () => {
    const ctx = await adminSetup();
    const id = await udenDato(ctx); // lysvæg: 895 kr. uanset perioden
    assert.doesNotMatch(plain(await page(ctx, id)), /fra \d/);
    const inq = inquiries.getInquiry(ctx.db, id);
    assert.deepEqual([inq.subtotalFrom, inq.items[0].fromPrice], [false, false]);
  });
});

describe('priserne i tilbuddet', () => {
  test('feltgruppen siger, at beløbene skrives inkl. moms – som alle andre beløb på siden', async () => {
    const ctx = await adminSetup();
    const id = await medPakke(ctx);
    const html = await page(ctx, id);
    assert.match(html, /<legend>Priser i tilbuddet \(hele kroner inkl\. moms\)<\/legend>/);
  });

  test('kræver noget et tilbud, minder siden om prisen eller beskeden ved »Kunden har sagt ja«', async () => {
    const ctx = await adminSetup();
    const PAAMINDELSE = 'Noget kræver tilbud: skriv prisen eller en besked ovenfor, før I bekræfter – bekræftelsen er den endelige aftale.';
    const medLevering = await medPakke(ctx);
    includes(plain(await page(ctx, medLevering)), [PAAMINDELSE]);
    const kunAfhentning = await lysvaeg(ctx, 1, '2027-06-04', '2027-06-06'); // alt har en kendt pris
    assert.ok(!plain(await page(ctx, kunAfhentning)).includes('Noget kræver tilbud'));
  });
});
