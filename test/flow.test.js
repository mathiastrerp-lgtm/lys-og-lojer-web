'use strict';
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

process.env.LYS_TODAY = '2026-11-20';
const { createApp } = require('../src/app');
const { openDb } = require('../src/db');
const { priceFor, frontpageOccasion } = require('../src/catalog');
const inquiries = require('../src/inquiries');

function setup() {
  const sent = [];
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-test-'));
  const db = openDb(':memory:');
  const app = createApp({
    db, dataDir, adminPassword: 'hemmelig', sessionSecret: 'test',
    transport: { sendMail: async (m) => { sent.push(m); return {}; } },
  });
  return { app, db, sent, agent: request.agent(app) };
}

async function csrfOf(agent, url = '/kontakt') {
  const res = await agent.get(url);
  const m = res.text.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(m, `ingen CSRF-token på ${url}`);
  return m[1];
}

const productId = (db, slug) => db.get('SELECT id FROM products WHERE slug = :slug', { slug }).id;

async function sendInquiry(ctx, { slug = 'oplyst-rensdyr', qty = 1, start = '2026-12-01', end = '2026-12-20', fulfilment = 'levering' } = {}) {
  const { agent, db } = ctx;
  const _csrf = await csrfOf(agent);
  await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'product', id: productId(db, slug), qty }).expect(302);
  const res = await agent.post('/forespoergsel').type('form').send({
    _csrf, action: 'continue', start, end, fulfilment, address: 'Nissevej 3', postcode: '8000', city: 'Aarhus C',
  });
  return { _csrf, res };
}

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
    assert.equal(added.headers.location, '/pyntpakker/julehuset#tilfoejet');
    const pkgPage = await agent.get('/pyntpakker/julehuset');
    assert.match(pkgPage.text, /Julehuset er lagt i din lejeforespørgsel/);
    assert.match(pkgPage.text, /Vælg lejeperiode/);

    const cart = await agent.get('/forespoergsel').expect(200);
    assert.match(cart.text, /Oplyst rensdyr/);
    assert.match(cart.text, /Juletræ med lys/);
    assert.match(cart.text, /Julehuset/);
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
    assert.match(overview.text, /Beregnes/);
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
    assert.match(thanks.text, /LL-2026-0001/);

    // Kurven er tømt
    const empty = await agent.get('/forespoergsel');
    assert.match(empty.text, /Din lejeforespørgsel er tom/);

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
    assert.match(toCustomer.subject, /Vi har modtaget din lejeforespørgsel \(LL-2026-0001\)/);
    assert.match(toCustomer.text, /Oplyst rensdyr/);
    assert.match(toCustomer.text, /Levering til: Nissevej 3, 8000 Aarhus C/);
    assert.match(toCustomer.html, /Julehuset/);
    const toShop = sent.find((m) => m.to !== 'mette@eksempel.dk');
    assert.match(toShop.subject, /Ny lejeforespørgsel LL-2026-0001 fra Mette Jul/);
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
    assert.match(res2.text, /Slutdatoen skal ligge efter startdatoen/);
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
    assert.match(cart.text, /Din lejeforespørgsel er tom/);
  });

  test('formularer uden gyldig CSRF-token afvises', async () => {
    const { agent, db } = ctx;
    await agent.get('/');
    const res = await agent.post('/forespoergsel/tilfoej').type('form').send({ kind: 'product', id: productId(db, 'oplyst-rensdyr') });
    assert.equal(res.status, 403);
    assert.match(res.text, /Siden er udløbet/);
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

    // Ny kunde ser, at julemanden er optaget, og kan ikke sende
    const c = request.agent(ctx.app);
    await sendInquiry({ agent: c, db }, { slug: 'julemand-180-cm', qty: 1, start: '2026-12-18', end: '2026-12-22' });
    const cart = await c.get('/forespoergsel');
    assert.match(cart.text, /Julemand 180 cm er optaget i perioden/);
    _csrf = await csrfOf(c);
    const refused = await c.post('/forespoergsel/send').type('form').send({ _csrf, name: 'C', email: 'c@eksempel.dk', phone: '33333333', accept: '1' }).expect(422);
    assert.match(refused.text, /optaget i den valgte periode/);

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
    await a.post('/forespoergsel').type('form').send({ _csrf, action: 'continue', start: '2026-12-01', end: '2026-12-24', fulfilment: 'afhentning' }).expect(302);
    await a.post('/forespoergsel/send').type('form').send({ _csrf, name: 'A', email: 'a@eksempel.dk', phone: '11111111', accept: '1' }).expect(302);
    assert.equal(inquiries.changeStatus(db, 1, 'bekraeftet').ok, true);

    const b = request.agent(ctx.app);
    await sendInquiry({ agent: b, db }, { slug: 'oplyst-rensdyr', start: '2026-12-10', end: '2026-12-12' });
    _csrf = await csrfOf(b);
    await b.post('/forespoergsel/send').type('form').send({ _csrf, name: 'B', email: 'b@eksempel.dk', phone: '22222222', accept: '1' }).expect(422);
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
    assert.equal(frontpageOccasion(db, '2026-12-07').slug, 'jul');
    assert.equal(frontpageOccasion(db, '2027-01-03').slug, 'paaske'); // næste sæson efter jul
    assert.equal(frontpageOccasion(db, '2027-03-20').slug, 'paaske');
    assert.equal(frontpageOccasion(db, '2027-10-01').slug, 'halloween');
    assert.equal(frontpageOccasion(db, '2027-06-01').slug, 'fest');
    const hal = db.get("SELECT id FROM occasions WHERE slug = 'halloween'").id;
    db.setSetting('frontpage_occasion', String(hal));
    assert.equal(frontpageOccasion(db, '2026-12-07').slug, 'halloween');
  });

  test('forsiden viser julepynt i december', async () => {
    process.env.LYS_TODAY = '2026-12-07';
    const { agent } = setup();
    const res = await agent.get('/').expect(200);
    assert.match(res.text, /Se julepynt/);
    assert.match(res.text, /Gør huset til det mest julede på vejen/);
    process.env.LYS_TODAY = '2026-11-20';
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
    await customer.post('/forespoergsel/send').type('form').send({ _csrf, name: 'Bo Bryllup', email: 'bo@eksempel.dk', phone: '44444444', accept: '1' }).expect(302);
    sent.length = 0;

    _csrf = await csrfOf(agent, '/admin/login');
    await agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    _csrf = await csrfOf(agent, '/admin/forespoergsler/1');

    const list = await agent.get('/admin/forespoergsler').expect(200);
    assert.match(list.text, /LL-2026-0001/);
    assert.match(list.text, /Bo Bryllup/);

    // Nyt produkt
    const created = await agent.post('/admin/produkter/ny')
      .field('_csrf', _csrf).field('name', 'Nissedør').field('price', '75').field('included_days', '30')
      .field('quantity', '5').field('placement', 'indendoers').field('active', '1').field('summary', 'En lille dør til nissen')
      .attach('images', Buffer.from('\x89PNG\r\n\x1a\n'), { filename: 'nisse.png', contentType: 'image/png' })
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
    assert.match(sent[0].subject, /Din leje er bekræftet/);
    assert.match(sent[0].text, /Vi kommer lørdag kl\. 10\./);
    assert.match(sent[0].text, /Samlet pris: 1\.300 kr\./);

    const res = await agent.get('/admin/reservationer?fra=2026-12-01&til=2026-12-31').expect(200);
    assert.match(res.text, /LL-2026-0001/);

    // Status-filtre
    const confirmed = await agent.get('/admin/forespoergsler?status=bekraeftet').expect(200);
    assert.match(confirmed.text, /Bo Bryllup/);
    const cancelled = await agent.get('/admin/forespoergsler?status=annulleret').expect(200);
    assert.doesNotMatch(cancelled.text, /Bo Bryllup/);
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
