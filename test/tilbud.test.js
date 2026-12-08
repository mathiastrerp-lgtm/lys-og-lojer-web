'use strict';
// Tilbudsformularen (/tilbud) og forsiden med påsken først.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { setup, csrfOf } = require('./helpers');
process.env.MAIL_FROM = 'Pyntvognen <kontakt@eksempel.dk>';
process.env.NOTIFY_EMAIL = 'kontakt@eksempel.dk';

// Et lille, gyldigt PNG-billede (1 × 1 px).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const textOf = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function post(agent, csrf, fields, file) {
  const req = agent.post('/tilbud').field('_csrf', csrf);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  if (file) req.attach('image', file.buffer, { filename: file.name, contentType: file.type });
  return req;
}

const GOOD = { customer_type: 'butik', season: 'paaske', city: 'Roskilde', period: '23. marts – 7. april', name: 'Ane Butik', email: 'ane@eksempel.dk', phone: '', message: 'To krukker ved døren' };

describe('Forsiden', () => {
  test('påsken står først med overskrift, tekst, hovedknap og salgsmail', async () => {
    const { agent } = setup();
    const html = (await agent.get('/').expect(200)).text;
    const main = html.slice(html.indexOf('<main'));
    assert.match(main, /<h1 id="hero-title">Vi pynter op til påske<\/h1>/);
    assert.ok(main.indexOf('Vi pynter op til påske') < main.indexOf('id="hvem"'), 'påsken står før målgrupperne');
    assert.match(main, /Fortæl os, hvor du gerne vil have pyntet op, og hvornår det skal stå klar\. Vi hjælper dig med at vælge pynt, der passer til stedet\. Efter aftale leverer vi, sætter pynten op og henter den igen, når højtiden er forbi\./);
    assert.match(main, /<a class="btn btn-primary btn-large" href="\/tilbud\?saeson=paaske">Få et tilbud på påskepynt<\/a>/);
    assert.match(main, /href="mailto:salg@pyntvognen\.dk"/);
    assert.match(main, /src="\/img\/seed\/paaske-indgang\.svg"/);
    assert.match(main, /mark-inspiration/, 'stemningsbilledet er mærket som inspiration');
  });

  test('de tre målgrupper med deres tekster og links til formularen', async () => {
    const { agent } = setup();
    const text = textOf((await agent.get('/').expect(200)).text);
    assert.match(text, /Lej pynt til haven, hoveddøren eller terrassen – og slip for at opbevare den bagefter\./);
    assert.match(text, /Skab blikfang i butiksvinduet, eller byd kunderne velkommen med sæsonpynt ved indgangen\./);
    assert.match(text, /Pynt receptionen, indgangspartiet eller fællesarealerne op til højtiden\./);
    const html = (await agent.get('/').expect(200)).text;
    for (const type of ['privat', 'butik', 'erhverv']) assert.ok(html.includes(`href="/tilbud?type=${type}&amp;saeson=paaske"`), type);
  });

  test('jul og halloween er stadig synlige som andre sæsoner', async () => {
    const { agent } = setup();
    const html = (await agent.get('/').expect(200)).text;
    assert.match(html, /href="\/pynt\?anledning=jul"/);
    assert.match(html, /href="\/pynt\?anledning=halloween"/);
  });

  test('ingen bryllup, konfirmation eller pakkefinder på de offentlige sider', async () => {
    const { agent } = setup();
    for (const url of ['/', '/pynt', '/opsaetninger', '/inspiration', '/erhverv', '/kontakt', '/om-os', '/praktisk-info', '/tilbud', '/soeg?q=lys']) {
      const html = (await agent.get(url).expect(200)).text;
      assert.doesNotMatch(html, /bryllup|konfirm|vielse|fotobaggrund|borddekoration|Find pynt til min fest/i, url);
    }
  });

  test('/fest sender videre til tilbudsformularen', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest').expect(301);
    assert.equal(res.headers.location, '/tilbud');
  });
});

describe('Tilbudsformularen', () => {
  test('viser Privat, Butik og Erhverv, by, periode, billede og salgsmail', async () => {
    const { agent } = setup();
    const html = (await agent.get('/tilbud?type=erhverv').expect(200)).text;
    assert.match(html, /<h1>Få et tilbud på påskepynt<\/h1>/);
    for (const k of ['privat', 'butik', 'erhverv']) assert.match(html, new RegExp(`id="type-${k}"`));
    assert.match(html, /id="type-erhverv" name="customer_type" value="erhverv" checked/);
    assert.match(html, /name="city"/);
    assert.match(html, /name="period"/);
    assert.match(html, /type="file" id="image" name="image"/);
    assert.match(html, /enctype="multipart\/form-data"/);
    assert.match(html, /salg@pyntvognen\.dk/);
  });

  test('gemmer svaret med billedet og sender teamet en mail med billedet vedhæftet', async () => {
    const ctx = setup();
    const csrf = await csrfOf(ctx.agent, '/tilbud');
    const res = await post(ctx.agent, csrf, GOOD, { buffer: PNG, name: 'butik.png', type: 'image/png' }).expect(303);
    assert.equal(res.headers.location, '/tilbud?sendt=1&saeson=paaske#tak');
    const m = ctx.db.get("SELECT * FROM messages WHERE kind = 'tilbud'");
    assert.equal(m.customer_type, 'butik');
    assert.equal(m.city, 'Roskilde');
    assert.equal(m.period, '23. marts – 7. april');
    assert.equal(m.topic, 'Tilbud på påskepynt');
    assert.ok(m.image_file, 'billedet er gemt');
    const mail = ctx.sent.find((s) => /Ønske om tilbud/.test(s.subject));
    assert.ok(mail, 'teamet får en mail');
    assert.equal(mail.replyTo, 'ane@eksempel.dk');
    assert.equal(mail.attachments.length, 1);
    assert.match(mail.text, /Kunde: Butik/);
    // Billedet er ikke offentligt – kun i administrationen.
    await ctx.agent.get(`/uploads/${m.image_file}`).expect(404);
    const thanks = (await ctx.agent.get('/tilbud?sendt=1').expect(200)).text;
    assert.match(thanks, /Vi vender tilbage med et tilbud/);
  });

  test('billedet kan ses i administrationen', async () => {
    const ctx = setup();
    const csrf = await csrfOf(ctx.agent, '/tilbud');
    await post(ctx.agent, csrf, GOOD, { buffer: PNG, name: 'b.png', type: 'image/png' }).expect(303);
    const id = ctx.db.get("SELECT id FROM messages WHERE kind = 'tilbud'").id;
    await ctx.agent.get(`/admin/beskeder/${id}/billede`).expect(302); // ikke logget ind
    const login = await csrfOf(ctx.agent, '/admin/login');
    await ctx.agent.post('/admin/login').type('form').send({ _csrf: login, password: 'hemmelig' }).expect(302);
    const list = (await ctx.agent.get('/admin/beskeder').expect(200)).text;
    assert.match(list, /Tilbud på påskepynt – Ane Butik/);
    assert.match(list, /Roskilde/);
    const img = await ctx.agent.get(`/admin/beskeder/${id}/billede`).expect(200);
    assert.match(img.headers['content-type'], /image\/png/);
  });

  test('uden billede går det også', async () => {
    const ctx = setup();
    const csrf = await csrfOf(ctx.agent, '/tilbud');
    await post(ctx.agent, csrf, { ...GOOD, customer_type: 'privat' }).expect(303);
    assert.equal(ctx.db.get("SELECT image_file FROM messages WHERE kind = 'tilbud'").image_file, '');
  });

  test('manglende felter giver fejl ved felterne – og intet gemmes', async () => {
    const ctx = setup();
    const csrf = await csrfOf(ctx.agent, '/tilbud');
    const res = await post(ctx.agent, csrf, { ...GOOD, customer_type: '', city: '', period: '', email: 'nej' }, { buffer: PNG, name: 'b.png', type: 'image/png' }).expect(422);
    assert.match(res.text, /Vælg Privat, Butik eller Erhverv\./);
    assert.match(res.text, /Skriv, hvilken by pynten skal stå i\./);
    assert.match(res.text, /Skriv, hvornår pynten skal stå klar/);
    assert.match(res.text, /Skriv en gyldig mailadresse/);
    assert.match(res.text, /Vælg billedet igen/);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM messages').n, 0);
    assert.deepEqual(fs.readdirSync(ctx.app.locals.quoteImageDir), []);
  });

  test('en fil, der ikke er et billede, afvises', async () => {
    const ctx = setup();
    const csrf = await csrfOf(ctx.agent, '/tilbud');
    const res = await post(ctx.agent, csrf, GOOD, { buffer: Buffer.from('<svg></svg>'), name: 'x.png', type: 'image/png' }).expect(422);
    assert.match(res.text, /Billedet skal være et JPG-, PNG- eller WebP-billede\./);
    assert.deepEqual(fs.readdirSync(ctx.app.locals.quoteImageDir).filter((f) => path.extname(f)), []);
  });

  test('uden gyldig formularnøgle gemmes intet', async () => {
    const ctx = setup();
    await ctx.agent.get('/tilbud');
    await post(ctx.agent, 'forkert', GOOD).expect(403);
    assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM messages').n, 0);
  });
});
