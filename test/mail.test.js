'use strict';
// Mails og testtilstand (designbeskrivelsens afsnit 3.5 og 8.7): hvornår siden er i testtilstand, hvem mails sendes fra og til,
// hvad der gemmes om afsendelsen – og indholdet af de fire mails om en forespørgsel (kvittering, besked til teamet, tilbud
// og bekræftelse) for en forespørgsel med dato, en forespørgsel uden dato og et forslag til en virksomhed.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const ejs = require('ejs');

// Hjælperne sætter også testenes faste dato (LYS_TODAY = 2026-11-20), før appen hentes.
const { csrfOf, productId } = require('./helpers');
const { createApp } = require('../src/app');
const { openDb } = require('../src/db');
const inquiries = require('../src/inquiries');
const { createTransport, createMailer, testModeNote } = require('../src/mail');

// ---------- Hjælpere ----------

const FROM = 'Pyntvognen <kontakt@eksempel.dk>';
const TEAM = 'team@eksempel.dk';
const KUNDE = 'mette@eksempel.dk';
const KONTAKT = { name: 'Mette Madsen', email: KUNDE, phone: '20 30 40 50', accept: '1' };

// Mailopsætningen læses fra miljøet, hver gang den bruges. Hver test sætter den selv (start gør det), så testene ikke arver noget.
function mailEnv({ from = FROM, notify = TEAM } = {}) {
  if (from) process.env.MAIL_FROM = from; else delete process.env.MAIL_FROM;
  if (notify) process.env.NOTIFY_EMAIL = notify; else delete process.env.NOTIFY_EMAIL;
  delete process.env.SMTP_HOST;
}

// En app. transport: true = testens eget transportlag (tæller som en rigtig mailserver), false = intet (mails havner i outbox),
// eller en funktion, der får hver mail. testMode gives kun videre, når den er sat.
function start({ env = {}, transport = true, testMode } = {}) {
  mailEnv(env);
  const sent = [];
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-mail-'));
  const db = openDb(':memory:');
  const options = { db, dataDir, adminPassword: 'hemmelig', sessionSecret: 'test' };
  if (transport) {
    options.transport = { sendMail: async (m) => { if (typeof transport === 'function') await transport(m); sent.push(m); return {}; } };
  }
  if (testMode !== undefined) options.testMode = testMode;
  const app = createApp(options);
  bordFixtures(db);
  // Filerne i outbox: modtageren står i klartekst i hver fil.
  const outbox = () => {
    const dir = path.join(dataDir, 'outbox');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.endsWith('.eml')).map((f) => (fs.readFileSync(path.join(dir, f), 'utf8').match(/^To: (.+)$/m) || [])[1]).sort();
  };
  return { app, db, sent, dataDir, outbox, mailer: app.locals.mailer };
}

// Sæsonpynten i seed-data har hverken bordbaserede pakker, tilvalg med ekstra borde eller ydelser uden fast pris. Mekanismen
// findes stadig, så testene lægger selv en lille bordpakke ind: otte bordlanterner og et skilt på staffeli, tilvalget
// »To ekstra bordlanterner« (to borde mere pr. valg) og ydelsen »Opsætning af pynt« uden fast pris. Lejeperiode efter aftale
// (0 dage) og intet depositum.
function bordFixtures(db) {
  const AFTALE = 'included_days, extra_day_price, deposit';
  const product = (slug, name, price, quantity, extra = {}) => Number(db.run(
    `INSERT INTO products (slug, name, summary, placement, price, ${AFTALE}, dimensions, quantity, setup_note)
     VALUES (:slug, :name, :summary, 'begge', :price, 0, 0, 0, :dimensions, :quantity, :setup_note)`,
    { slug, name, price, quantity, summary: `${name}.`, dimensions: '', setup_note: '', ...extra },
  ).lastInsertRowid);
  const lanterne = product('bordlanterne', 'Bordlanterne til ét bord', 110, 30, { dimensions: 'Højde 28 cm' });
  const skilt = product('skilt-paa-staffeli', 'Skilt på staffeli', 295, 4, { dimensions: 'Højde 150 cm · bredde 60 cm' });
  product('opsaetning-af-pynt', 'Opsætning af pynt', 0, 5, { setup_note: 'Vi sætter pynten op og tager den ned igen.' });
  const pkg = Number(db.run(
    `INSERT INTO packages (slug, name, summary, price, ${AFTALE}, tables, sort)
     VALUES ('lille-bordpakke', 'Lille bordpakke til otte borde', 'En bordlanterne til hvert af otte borde og et skilt ved indgangen.', 995, 0, 0, 0, 8, 99)`,
  ).lastInsertRowid);
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pkg, :pid, 8)', { pkg, pid: lanterne });
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pkg, :pid, 1)', { pkg, pid: skilt });
  db.run(`INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
          VALUES (:pkg, :pid, 'To ekstra bordlanterner', 0, 2, 2, 4)`, { pkg, pid: lanterne });
}

const form = (agent, url, data) => agent.post(url).type('form').send(data);
const packageId = (db, slug) => db.get('SELECT id FROM packages WHERE slug = :slug', { slug }).id;
const row = (db, id) => ({ ...db.get('SELECT * FROM inquiries WHERE id = :id', { id }) });
const mailMarks = (db, id) => { const r = row(db, id); return [r.customer_mail_sent, r.shop_mail_sent]; };
const logOf = (db, id) => db.all('SELECT status, note FROM status_log WHERE inquiry_id = :id ORDER BY id', { id }).map((l) => `${l.status}: ${l.note}`);

// De tre slags forespørgsler: hvad kunden lægger i, felterne i trin 1 og det, der er særligt ved kontaktoplysningerne.
const TYPER = {
  // Med dato: bordpakken med tilvalget »To ekstra bordlanterner« (fra pakkefinderen), opsætning uden fast pris
  // og to oplyste rensdyr (depositum og strøm) – med levering, opsætning og nedtagning.
  medDato: {
    async fill({ agent, _csrf, db }) {
      await form(agent, '/forespoergsel/opsaetning', {
        _csrf, id: packageId(db, 'lille-bordpakke'), [`addon_count_${productId(db, 'bordlanterne')}`]: '1',
        tables: '10', finder_occasion: 'erhverv', finder_place: 'inde',
      }).expect(302);
      await form(agent, '/forespoergsel/tilfoej', { _csrf, kind: 'product', id: productId(db, 'opsaetning-af-pynt'), qty: 1 }).expect(302);
      await form(agent, '/forespoergsel/tilfoej', { _csrf, kind: 'product', id: productId(db, 'oplyst-rensdyr'), qty: 2 }).expect(302);
    },
    step1: {
      date_mode: 'dato', start: '2027-05-07', end: '2027-05-09', postcode: '4000', fulfilment: 'levering',
      address: 'Algade 12', city: 'Roskilde', wants_setup: '1', wants_takedown: '1', guests: '60', tables: '10',
    },
    contact: { message: 'Vi holder forårsmarked i forsamlingshuset.\nKan I komme fredag eftermiddag?' },
  },
  // Uden dato: kun to plantekummer med sommerblomster, som kunden selv henter.
  udenDato: {
    async fill({ agent, _csrf, db }) {
      await form(agent, '/forespoergsel/tilfoej', { _csrf, kind: 'product', id: productId(db, 'plantekummer-sommer'), qty: 1 }).expect(302);
    },
    step1: { date_mode: 'senere', when_text: 'En lørdag i juni 2027', postcode: '4000', fulfilment: 'afhentning' },
    contact: {},
  },
  // Kun et forslag til en virksomhed: ingen varer, ingen dato og ingen priser.
  forslag: {
    async fill({ agent, _csrf }) {
      await form(agent, '/forespoergsel/aftale', { _csrf, place: 'cafe', areas: '2', seasons: ['foraar', 'sommer', 'efteraar', 'jul'] }).expect(302);
    },
    step1: { postcode: '4000', when_text: 'Gerne fra foråret', address: 'Stændertorvet 1', city: 'Roskilde' },
    contact: { company: 'Café Kornblomst', message: 'Vi har to indgange.' },
  },
};

// En ny kunde lægger sine valg i og udfylder trin 1 – klar til oversigten.
async function prepare(ctx, type, step1 = {}) {
  const agent = request.agent(ctx.app);
  const _csrf = await csrfOf(agent);
  await TYPER[type].fill({ agent, _csrf, db: ctx.db });
  const next = await form(agent, '/forespoergsel', { _csrf, action: 'continue', ...TYPER[type].step1, ...step1 }).expect(302);
  assert.equal(next.headers.location, '/forespoergsel/oversigt');
  return { agent, _csrf, type };
}

async function send(k, contact = {}) {
  const res = await form(k.agent, '/forespoergsel/send', { _csrf: k._csrf, ...KONTAKT, ...TYPER[k.type].contact, ...contact }).expect(302);
  assert.equal(res.headers.location, '/forespoergsel/tak');
  return res;
}

// Hele vejen: en kunde sender en forespørgsel af den givne slags.
async function inquiry(ctx, type, { step1, contact } = {}) {
  const k = await prepare(ctx, type, step1);
  await send(k, contact);
  return k;
}

async function login(ctx) {
  const admin = request.agent(ctx.app);
  let _csrf = await csrfOf(admin, '/admin/login');
  await form(admin, '/admin/login', { _csrf, password: 'hemmelig' }).expect(302);
  _csrf = await csrfOf(admin, '/admin/indstillinger');
  return { admin, _csrf };
}

const offer = (a, id, data) => form(a.admin, `/admin/forespoergsler/${id}/tilbud`, { _csrf: a._csrf, ...data });
// Som browseren sender det: det skjulte felt send_mail=0 og fluebenet send_mail=1.
const confirm = (a, id, data = {}) => form(a.admin, `/admin/forespoergsler/${id}/status`, { _csrf: a._csrf, status: 'bekraeftet', send_mail: ['0', '1'], ...data });
const period = (a, id, start, end) => form(a.admin, `/admin/forespoergsler/${id}/periode`, { _csrf: a._csrf, start_date: start, end_date: end });

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
// Det, en læser ser af en HTML-mail eller en side: uden mærker og med ét mellemrum mellem ordene.
const plain = (html) => unescape(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const count = (text, re) => (text.match(re) || []).length;
const mailTo = (sent, address) => sent.filter((m) => m.to === address);
const bySubject = (sent, re) => {
  const found = sent.filter((m) => re.test(m.subject));
  assert.equal(found.length, 1, `forventede én mail med emnet ${re} – fandt ${found.length} blandt: ${sent.map((m) => m.subject).join(' | ')}`);
  return found[0];
};

const BANNER = /<div class="note note-warning testmode" role="note"><strong>Testtilstand:<\/strong> ([^<]*)<\/div>/;
const bannerOf = (html) => { const m = html.match(BANNER); return m ? unescape(m[1]) : null; };
const KUNDENS_NOTE = /Testtilstand:<\/strong> Der er ikke sat mail op endnu\. Din forespørgsel gemmes, men der sendes ingen mail\./;
const KOPI = /Vi har sendt en kopi til <strong>mette@eksempel\.dk<\/strong>/;

// Farverne i designbeskrivelsens afsnit 2. Mails må ikke bruge andre – og slet ikke de gamle nat- og bærfarver.
const PALET = new Set(['#fbf6ee', '#f3eadb', '#ffffff', '#e6dccb', '#1f2a25', '#46524b', '#5c675f', '#1f5a41', '#164330', '#e4efe8', '#f4b63f', '#fff1cf', '#b3261e', '#fdecea']);
const GAMLE_FARVER = /#16204a|#222e63|#c4314b|#9f2238|#2d6a4a|#e3f1e8/i;
// Det, ingen mail må indeholde: det gamle ord for en forespørgsel, »0 dage«, et beløb på 0 kr., pladsholdere til kontaktoplysninger,
// påstande vi ikke kan stå inde for – og værdier, der er sluppet uformateret ud af en skabelon.
const FORBUDT = [
  /lejeforespørgsel/i, /\b0 dage\b/, /(?<![\d.])0 kr\./, /12 34 56 78/, /hej@lysogloejer\.dk/, /mest populære/i, /\bkurv/i, /Beregnes/,
  /undefined|\bnull\b|NaN|\[object/,
];

function assertClean(mails) {
  assert.ok(mails.length > 0, 'ingen mails at tjekke');
  for (const m of mails) {
    assert.ok(m.from && m.to && m.subject && m.text && m.html, `${m.subject}: afsender, modtager, emne, tekst og HTML skal være der`);
    assert.doesNotMatch(m.subject, /[\r\n]/);
    for (const body of [m.subject, m.text, m.html]) {
      for (const re of FORBUDT) assert.doesNotMatch(body, re, `${m.subject}: ${re}`);
    }
    assert.match(m.html, /^\s*<!DOCTYPE html><html lang="da">/);
    assert.equal(count(m.html, /<h1[ >]/g), 1, `${m.subject}: én overskrift`);
    // Ingen scripts og intet, der hentes udefra
    assert.doesNotMatch(m.html, /<script|<link|<img|<iframe|\ssrc=|url\(|@import|\son[a-z]+=/i, m.subject);
    assert.doesNotMatch(m.html, GAMLE_FARVER, m.subject);
    for (const farve of m.html.match(/#[0-9a-f]{6}\b/gi) || []) assert.ok(PALET.has(farve.toLowerCase()), `${m.subject}: farven ${farve} er ikke fra paletten`);
  }
}

// ---------- Testtilstand ----------

describe('testtilstand: hvornår, og hvad den betyder', () => {
  test('alt er sat op: ingen testtilstand – mails afleveres, og ingen side nævner test', async () => {
    const ctx = start();
    assert.deepEqual(ctx.mailer.status(), { testMode: false, missing: [], customerMail: true });

    const k = await prepare(ctx, 'udenDato');
    assert.doesNotMatch((await k.agent.get('/forespoergsel/oversigt').expect(200)).text, /Testtilstand/);
    await send(k);
    assert.deepEqual(ctx.sent.map((m) => m.to).sort(), [KUNDE, TEAM]);
    assert.deepEqual(mailMarks(ctx.db, 1), [1, 1]);
    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, KOPI);
    assert.doesNotMatch(thanks.text, /Testtilstand/);

    const a = await login(ctx);
    for (const url of ['/admin/forespoergsler', '/admin/forespoergsler/1', '/admin/reservationer', '/admin/indstillinger']) {
      assert.equal(bannerOf((await a.admin.get(url).expect(200)).text), null, url);
    }
    const page = (await a.admin.get('/admin/forespoergsler/1')).text;
    assert.match(page, /<dt>Kvittering til kunden<\/dt><dd><span class="mark mark-soft">Sendt<\/span><\/dd>/);
    assert.match(page, /<dt>Besked til teamet<\/dt><dd><span class="mark mark-soft">Sendt<\/span><\/dd>/);
    assert.doesNotMatch(page, /Ikke sendt|Kunden har ikke fået en kvittering/);
    assert.match(page, /Kunden får tilbuddet på mail \(mette@eksempel\.dk\)\. Status bliver »Tilbud sendt«\./);
    assertClean(ctx.sent);
  });

  test('uden mailserver: mails gemmes som filer i outbox, men tæller som ikke sendt', async (t) => {
    const log = t.mock.method(console, 'log', () => {});
    const ctx = start({ transport: false });
    assert.deepEqual(ctx.mailer.status(), { testMode: true, missing: ['mailserver'], customerMail: false });

    const k = await prepare(ctx, 'medDato');
    assert.match((await k.agent.get('/forespoergsel/oversigt').expect(200)).text, KUNDENS_NOTE);
    await send(k);
    assert.deepEqual(mailMarks(ctx.db, 1), [0, 0]); // gemt i outbox er ikke det samme som sendt
    assert.deepEqual(ctx.outbox(), [KUNDE, TEAM]);
    assert.ok(log.mock.calls.some((c) => /^\[mail\] Testtilstand: ingen mailserver – mailen til mette@eksempel\.dk er ikke sendt, men gemt i /.test(c.arguments[0])));

    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /<h1>Vi har modtaget din forespørgsel<\/h1>/);
    assert.doesNotMatch(thanks.text, /Vi har sendt en kopi/);
    assert.match(thanks.text, KUNDENS_NOTE);

    const a = await login(ctx);
    const page = await a.admin.get('/admin/forespoergsler/1').expect(200);
    assert.equal(bannerOf(page.text), 'Der mangler en mailserver (SMTP_HOST). Forespørgsler og beskeder gemmes, men der sendes ingen mails. Mails gemmes i stedet som filer i mappen outbox.');
    assert.equal(count(page.text, /<span class="tag">Ikke sendt<\/span>/g), 2);
    assert.match(page.text, /Kunden har ikke fået en kvittering på mail\. Forespørgslen er gemt her\./);
    assert.match(page.text, /Testtilstand: tilbuddet gemmes, og status bliver »Tilbud sendt« – men der sendes ingen mail til kunden\./);
    assert.match(page.text, /Testtilstand: der sendes ingen mail til kunden\./);

    // Et tilbud og en bekræftelse gemmes og skifter status – men siger ærligt, at mailen ikke blev sendt
    await offer(a, 1, { final_total: '3500', customer_note: 'Vi leverer fredag eftermiddag.' }).expect(302);
    let after = await a.admin.get('/admin/forespoergsler/1').expect(200);
    assert.match(after.text, /class="flash flash-error" role="status">Tilbuddet er gemt, og status er »Tilbud sendt« – men mailen blev ikke sendt \(testtilstand\)\. Kontakt kunden direkte\.</);
    assert.equal(row(ctx.db, 1).status, 'tilbud');
    assert.deepEqual(ctx.outbox(), [KUNDE, KUNDE, TEAM]);

    await confirm(a, 1).expect(302);
    after = await a.admin.get('/admin/forespoergsler/1').expect(200);
    assert.match(after.text, /class="flash flash-error" role="status">Bookingen er bekræftet – men mailen blev ikke sendt \(testtilstand\)\. Kontakt kunden direkte\.</);
    assert.equal(row(ctx.db, 1).status, 'bekraeftet');
    assert.deepEqual(ctx.outbox(), [KUNDE, KUNDE, KUNDE, TEAM]);
    assert.deepEqual(logOf(ctx.db, 1), [
      'modtaget: Sendt fra hjemmesiden',
      'tilbud: Tilbud gemt – mailen blev ikke sendt. Samlet pris: 3.500 kr.',
      'bekraeftet: Kunden har sagt ja. Bekræftelsen blev ikke sendt på mail.',
    ]);
  });

  test('uden afsender: ingen mails kan sendes – heller ikke til en rigtig mailserver', async (t) => {
    const log = t.mock.method(console, 'log', () => {});
    const ctx = start({ env: { from: '' } });
    assert.deepEqual(ctx.mailer.status(), { testMode: true, missing: ['afsender'], customerMail: false });

    const k = await prepare(ctx, 'udenDato');
    assert.match((await k.agent.get('/forespoergsel/oversigt').expect(200)).text, KUNDENS_NOTE);
    await send(k);
    assert.equal(ctx.sent.length, 0);
    assert.deepEqual(mailMarks(ctx.db, 1), [0, 0]);
    assert.ok(log.mock.calls.some((c) => /^\[mail\] Sprunget over \(ingen afsender\): Vi har modtaget din forespørgsel \(PV-2026-0001\)$/.test(c.arguments[0])));
    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.doesNotMatch(thanks.text, /Vi har sendt en kopi/);
    assert.match(thanks.text, KUNDENS_NOTE);

    const a = await login(ctx);
    const banner = bannerOf((await a.admin.get('/admin/forespoergsler').expect(200)).text);
    // Uden afsender kan ingen mail dannes – så loves der heller ikke filer i outbox
    assert.equal(banner, 'Der mangler en afsender (MAIL_FROM eller mailadressen under Indstillinger). Forespørgsler og beskeder gemmes, men der sendes ingen mails.');

    // En mailadresse, der ikke er en adresse, er ikke en afsender
    ctx.db.setSetting('email', 'ikke en adresse');
    assert.deepEqual(ctx.mailer.status().missing, ['afsender']);
    // Mailadressen under Indstillinger er nok
    ctx.db.setSetting('email', 'butik@eksempel.dk');
    assert.deepEqual(ctx.mailer.status(), { testMode: false, missing: [], customerMail: true });
    assert.equal(bannerOf((await a.admin.get('/admin/forespoergsler').expect(200)).text), null);
    await inquiry(ctx, 'udenDato');
    assert.equal(ctx.sent.length, 2);
    assert.deepEqual(mailMarks(ctx.db, 2), [1, 1]);
    for (const m of ctx.sent) assert.deepEqual(m.from, { name: 'Pyntvognen', address: 'butik@eksempel.dk' });
    assertClean(ctx.sent);
  });

  test('uden modtager: kunden får sin kvittering, teamet får ingen besked – og siden lover ikke kunden andet', async (t) => {
    const log = t.mock.method(console, 'log', () => {});
    const ctx = start({ env: { notify: '' } });
    assert.deepEqual(ctx.mailer.status(), { testMode: true, missing: ['modtager'], customerMail: true });

    const k = await prepare(ctx, 'udenDato');
    // Kunden får sin mail – så må oversigten ikke sige, at der ikke sendes nogen
    assert.doesNotMatch((await k.agent.get('/forespoergsel/oversigt').expect(200)).text, /Testtilstand/);
    await send(k);
    assert.deepEqual(ctx.sent.map((m) => m.to), [KUNDE]);
    assert.equal(ctx.sent[0].replyTo, undefined); // der er ingen adresse hos teamet at svare til
    assert.deepEqual(mailMarks(ctx.db, 1), [1, 0]);
    assert.ok(log.mock.calls.some((c) => /^\[mail\] Sprunget over \(ingen modtager\): Ny forespørgsel PV-2026-0001 fra Mette Madsen$/.test(c.arguments[0])));
    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, KOPI);
    assert.doesNotMatch(thanks.text, /Testtilstand/);

    const a = await login(ctx);
    const page = await a.admin.get('/admin/forespoergsler/1').expect(200);
    assert.equal(bannerOf(page.text), 'Der mangler en modtager (NOTIFY_EMAIL eller mailadressen under Indstillinger). Kunderne får deres mails, men I får ingen mail om nye forespørgsler og beskeder – se dem her i administrationen.');
    assert.match(page.text, /<dt>Kvittering til kunden<\/dt><dd><span class="mark mark-soft">Sendt<\/span><\/dd>/);
    assert.match(page.text, /<dt>Besked til teamet<\/dt><dd><span class="tag">Ikke sendt<\/span><\/dd>/);
    assert.match(page.text, /Kunden får tilbuddet på mail \(mette@eksempel\.dk\)/);
    assert.doesNotMatch(page.text, /Testtilstand: tilbuddet gemmes|Testtilstand: der sendes ingen mail/);

    // Tilbuddet går til kunden, selvom teamets modtager mangler
    await offer(a, 1, { final_total: '895' }).expect(302);
    assert.match((await a.admin.get('/admin/forespoergsler/1')).text, /class="flash flash-success" role="status">Tilbuddet er sendt til mette@eksempel\.dk\. Status er »Tilbud sendt«\.</);
    assert.equal(bySubject(ctx.sent, /^Tilbud på din forespørgsel/).to, KUNDE);

    // Mailadressen under Indstillinger er nok som modtager – og bliver den adresse, kunden svarer til
    ctx.db.setSetting('email', 'butik@eksempel.dk');
    assert.deepEqual(ctx.mailer.status(), { testMode: false, missing: [], customerMail: true });
    ctx.sent.length = 0;
    await inquiry(ctx, 'udenDato');
    assert.deepEqual(ctx.sent.map((m) => [m.to, m.replyTo]).sort(), [['butik@eksempel.dk', KUNDE], [KUNDE, 'butik@eksempel.dk']]);
    assert.deepEqual(mailMarks(ctx.db, 2), [1, 1]);
  });

  test('mangler flere ting, nævner banneret dem alle – og lover kun de filer, der faktisk skrives', async (t) => {
    t.mock.method(console, 'log', () => {});
    const ctx = start({ transport: false, env: { from: '', notify: '' } });
    assert.deepEqual(ctx.mailer.status(), { testMode: true, missing: ['mailserver', 'afsender', 'modtager'], customerMail: false });
    const a = await login(ctx);
    assert.equal(
      bannerOf((await a.admin.get('/admin/forespoergsler').expect(200)).text),
      'Der mangler en mailserver (SMTP_HOST), en afsender (MAIL_FROM eller mailadressen under Indstillinger) og en modtager (NOTIFY_EMAIL eller mailadressen under Indstillinger). Forespørgsler og beskeder gemmes, men der sendes ingen mails.',
    );
    await inquiry(ctx, 'udenDato');
    assert.deepEqual(mailMarks(ctx.db, 1), [0, 0]);
    assert.deepEqual(ctx.outbox(), []); // uden afsender kan ingen mail dannes

    // Mailserver og modtager mangler: kun kundens mails skrives i outbox
    mailEnv({ notify: '' });
    assert.deepEqual(ctx.mailer.status(), { testMode: true, missing: ['mailserver', 'modtager'], customerMail: false });
    assert.equal(
      bannerOf((await a.admin.get('/admin/forespoergsler').expect(200)).text),
      'Der mangler en mailserver (SMTP_HOST) og en modtager (NOTIFY_EMAIL eller mailadressen under Indstillinger). Forespørgsler og beskeder gemmes, men der sendes ingen mails. Mails til kunderne gemmes i stedet som filer i mappen outbox.',
    );
    await inquiry(ctx, 'udenDato');
    assert.deepEqual(mailMarks(ctx.db, 2), [0, 0]);
    assert.deepEqual(ctx.outbox(), [KUNDE]);

    // Banneret skrives ét sted: teksten følger det, status() siger mangler
    assert.equal(testModeNote({ missing: ['mailserver'] }), 'Der mangler en mailserver (SMTP_HOST). Forespørgsler og beskeder gemmes, men der sendes ingen mails. Mails gemmes i stedet som filer i mappen outbox.');
    assert.equal(testModeNote({ missing: [] }), 'Testtilstand er slået til. Forespørgsler og beskeder gemmes, men der sendes ingen mails.');
  });

  test('createApp({ testMode: true }) tvinger testtilstand – og så sendes der heller ingen mails', async () => {
    const ctx = start({ testMode: true }); // mailserver, afsender og modtager er på plads
    assert.deepEqual(ctx.mailer.status(), { testMode: true, missing: [], customerMail: false });

    const k = await prepare(ctx, 'medDato');
    assert.match((await k.agent.get('/forespoergsel/oversigt').expect(200)).text, KUNDENS_NOTE);
    await send(k);
    assert.equal(ctx.sent.length, 0); // siden har lovet, at der ikke sendes mail
    assert.deepEqual(mailMarks(ctx.db, 1), [0, 0]);
    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.doesNotMatch(thanks.text, /Vi har sendt en kopi/);
    assert.match(thanks.text, KUNDENS_NOTE);

    const a = await login(ctx);
    assert.equal(bannerOf((await a.admin.get('/admin/forespoergsler/1').expect(200)).text), 'Testtilstand er slået til. Forespørgsler og beskeder gemmes, men der sendes ingen mails.');
    await offer(a, 1, { final_total: '3500' }).expect(302);
    assert.match((await a.admin.get('/admin/forespoergsler/1')).text, /men mailen blev ikke sendt \(testtilstand\)\. Kontakt kunden direkte\./);
    assert.equal(ctx.sent.length, 0);
    assert.equal(await ctx.mailer.inquiryConfirmed(inquiries.getInquiry(ctx.db, 1)), false);
    assert.equal(await ctx.mailer.contactMessage({ name: 'Bo', email: 'bo@eksempel.dk', phone: '', topic: 'Julepynt', message: 'Hej' }), false);
    assert.equal(ctx.sent.length, 0);
  });

  test('createApp({ testMode: false }) slår testtilstand fra – men lover stadig ikke mails, der ikke blev sendt', async (t) => {
    t.mock.method(console, 'log', () => {});
    const ctx = start({ transport: false, testMode: false, env: { from: '', notify: '' } }); // intet er sat op
    assert.deepEqual(ctx.mailer.status(), { testMode: false, missing: ['mailserver', 'afsender', 'modtager'], customerMail: false });

    const k = await prepare(ctx, 'udenDato');
    assert.doesNotMatch((await k.agent.get('/forespoergsel/oversigt').expect(200)).text, /Testtilstand/);
    await send(k);
    assert.deepEqual(mailMarks(ctx.db, 1), [0, 0]);
    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.doesNotMatch(thanks.text, /Testtilstand|Vi har sendt en kopi/);
    const a = await login(ctx);
    assert.equal(bannerOf((await a.admin.get('/admin/forespoergsler/1').expect(200)).text), null);

    // Med alt sat op ændrer testMode: false ingenting
    const real = start({ testMode: false });
    assert.deepEqual(real.mailer.status(), { testMode: false, missing: [], customerMail: true });
    await inquiry(real, 'udenDato');
    assert.equal(real.sent.length, 2);
    assert.deepEqual(mailMarks(real.db, 1), [1, 1]);
  });

  test('SMTP_HOST giver en rigtig mailserver; uden den er transportlaget mærket som outbox', () => {
    mailEnv();
    const db = openDb(':memory:');
    const outboxDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lol-mail-')), 'outbox');
    process.env.SMTP_HOST = 'smtp.eksempel.dk';
    try {
      const smtp = createTransport({ outboxDir });
      assert.notEqual(smtp.outbox, true);
      assert.deepEqual(createMailer({ transport: smtp, db, helpers: {} }).status(), { testMode: false, missing: [], customerMail: true });
    } finally {
      delete process.env.SMTP_HOST;
    }
    const files = createTransport({ outboxDir });
    assert.equal(files.outbox, true);
    assert.deepEqual(createMailer({ transport: files, db, helpers: {} }).status(), { testMode: true, missing: ['mailserver'], customerMail: false });
    assert.equal(fs.existsSync(outboxDir), false); // mappen oprettes først, når der er en mail at gemme
  });

  test('banneret står på hver side i administrationen – før login uden detaljer', async () => {
    const ctx = start({ testMode: true });
    await inquiry(ctx, 'udenDato');
    const besoeg = request.agent(ctx.app);
    const loginPage = await besoeg.get('/admin/login').expect(200);
    assert.equal(bannerOf(loginPage.text), 'Der er ikke sat mail op endnu.');

    const a = await login(ctx);
    const sider = [
      '/admin/forespoergsler', '/admin/forespoergsler?status=modtaget', '/admin/forespoergsler/1', '/admin/reservationer',
      '/admin/produkter', '/admin/produkter/ny', `/admin/produkter/${productId(ctx.db, 'paaskehare-120-cm')}`,
      '/admin/pakker', '/admin/pakker/ny', `/admin/pakker/${packageId(ctx.db, 'paaskehaven')}`,
      '/admin/forside', '/admin/anledninger/ny', '/admin/beskeder', '/admin/indstillinger',
    ];
    for (const url of sider) {
      const res = await a.admin.get(url).expect(200);
      assert.equal(bannerOf(res.text), 'Testtilstand er slået til. Forespørgsler og beskeder gemmes, men der sendes ingen mails.', url);
      assert.equal(count(res.text, /class="note note-warning testmode"/g), 1, url);
    }

    // Uden testtilstand står banneret ingen steder
    const real = start();
    assert.equal(bannerOf((await request(real.app).get('/admin/login').expect(200)).text), null);
    const b = await login(real);
    for (const url of sider.filter((u) => u !== '/admin/forespoergsler/1')) assert.equal(bannerOf((await b.admin.get(url).expect(200)).text), null, url);
  });
});

// ---------- Afsender, modtager og svaradresse ----------

describe('afsender, modtager og svaradresse', () => {
  test('MAIL_FROM og NOTIFY_EMAIL går forud for mailadressen under Indstillinger', async () => {
    const ctx = start();
    ctx.db.setSetting('email', 'butik@eksempel.dk');
    await inquiry(ctx, 'udenDato');
    const kvittering = bySubject(ctx.sent, /^Vi har modtaget din forespørgsel \(PV-2026-0001\)$/);
    const besked = bySubject(ctx.sent, /^Ny forespørgsel PV-2026-0001 fra Mette Madsen$/);
    assert.deepEqual([kvittering.from, kvittering.to, kvittering.replyTo], [FROM, KUNDE, TEAM]); // kundens svar havner hos teamet
    assert.deepEqual([besked.from, besked.to, besked.replyTo], [FROM, TEAM, KUNDE]); // teamets svar går til kunden

    const a = await login(ctx);
    await offer(a, 1, { final_total: '895' }).expect(302);
    await period(a, 1, '2027-06-12', '2027-06-13').expect(302);
    await confirm(a, 1).expect(302);
    for (const re of [/^Tilbud på din forespørgsel \(PV-2026-0001\)$/, /^Din booking er bekræftet \(PV-2026-0001\)$/]) {
      const m = bySubject(ctx.sent, re);
      assert.deepEqual([m.from, m.to, m.replyTo], [FROM, KUNDE, TEAM]);
    }
    assertClean(ctx.sent);
  });

  test('uden MAIL_FROM og NOTIFY_EMAIL bruges firmanavnet og mailadressen under Indstillinger', async () => {
    const ctx = start({ env: { from: '', notify: '' } });
    ctx.db.setSetting('email', 'butik@eksempel.dk');
    ctx.db.setSetting('company_name', 'Lys & Løjer ApS');
    assert.deepEqual(ctx.mailer.status(), { testMode: false, missing: [], customerMail: true });
    await inquiry(ctx, 'udenDato');
    const fra = { name: 'Lys & Løjer ApS', address: 'butik@eksempel.dk' };
    const kvittering = bySubject(ctx.sent, /^Vi har modtaget/);
    const besked = bySubject(ctx.sent, /^Ny forespørgsel/);
    assert.deepEqual([kvittering.from, kvittering.to, kvittering.replyTo], [fra, KUNDE, 'butik@eksempel.dk']);
    assert.deepEqual([besked.from, besked.to, besked.replyTo], [fra, 'butik@eksempel.dk', KUNDE]);
    // Firmanavnet og adressen fra Indstillinger står også i mailens bund – og kun dér, hvor de er udfyldt
    assert.match(kvittering.text, /Venlig hilsen\nLys & Løjer ApS\n$/);
    assert.match(plain(kvittering.html), /Lys & Løjer ApS · Roskilde butik@eksempel\.dk$/);
    assertClean(ctx.sent);
  });

  test('beskeden fra kontaktformularen går til teamet med kundens adresse som svaradresse', async () => {
    const ctx = start();
    const ok = await ctx.mailer.contactMessage({ name: 'Bo Berg', email: 'bo@eksempel.dk', phone: '', topic: 'Julepynt', message: 'Hej\nKan I pynte butikken op til jul?' });
    assert.equal(ok, true);
    assert.equal(ctx.sent.length, 1);
    const [m] = ctx.sent;
    assert.deepEqual([m.from, m.to, m.replyTo, m.subject], [FROM, TEAM, 'bo@eksempel.dk', 'Ny besked fra hjemmesiden: Julepynt']);
    assert.match(m.text, /^Ny besked: Julepynt\n\nBo Berg · bo@eksempel\.dk\n\nHej\nKan I pynte butikken op til jul\?\n$/);
    assert.match(plain(m.html), /Ny besked: Julepynt Bo Berg bo@eksempel\.dk Hej Kan I pynte butikken op til jul\?/);
    assertClean(ctx.sent);
  });

  test('emne, navn og adresser holdes på én linje – også når nogen prøver at snige en ekstra linje ind', async () => {
    const ctx = start();
    await inquiry(ctx, 'udenDato');
    ctx.sent.length = 0;
    const inq = inquiries.getInquiry(ctx.db, 1);
    await ctx.mailer.inquiryReceived({ ...inq, name: 'Mette\r\nBcc: alle@eksempel.dk', email: 'mette@eksempel.dk\nBcc: alle@eksempel.dk' });
    await ctx.mailer.contactMessage({ name: 'Bo', email: 'bo@eksempel.dk\r\nBcc: alle@eksempel.dk', phone: '', topic: 'Julepynt\r\nBcc: alle@eksempel.dk', message: 'Hej' });
    assert.equal(ctx.sent.length, 3);
    for (const m of ctx.sent) {
      for (const felt of [m.subject, m.to, m.replyTo]) assert.doesNotMatch(String(felt), /[\r\n]/, m.subject);
    }
    assert.equal(bySubject(ctx.sent, /^Ny forespørgsel/).subject, 'Ny forespørgsel PV-2026-0001 fra Mette Bcc: alle@eksempel.dk');
  });
});

// ---------- Hvad der gemmes om afsendelsen ----------

describe('customer_mail_sent og shop_mail_sent', () => {
  test('hver mail tæller for sig: kun den, der faktisk blev afleveret, står som sendt', async (t) => {
    const fejl = t.mock.method(console, 'error', () => {});
    // Mailserveren afviser mails til kunden
    const ctx = start({ transport: async (m) => { if (m.to === KUNDE) throw new Error('modtageren blev afvist'); } });
    const k = await inquiry(ctx, 'udenDato');
    assert.deepEqual(ctx.sent.map((m) => m.to), [TEAM]);
    assert.deepEqual(mailMarks(ctx.db, 1), [0, 1]);
    assert.ok(fejl.mock.calls.some((c) => /^\[mail\] Kunne ikke sende »Vi har modtaget din forespørgsel \(PV-2026-0001\)« til mette@eksempel\.dk:$/.test(c.arguments[0]) && c.arguments[1] === 'modtageren blev afvist'));
    // Kvitteringssiden lover ikke en kopi – og siger heller ikke »testtilstand«, for mail er sat op
    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /PV-2026-0001/);
    assert.doesNotMatch(thanks.text, /Vi har sendt en kopi|Testtilstand/);
    const a = await login(ctx);
    const page = (await a.admin.get('/admin/forespoergsler/1').expect(200)).text;
    assert.match(page, /<dt>Kvittering til kunden<\/dt><dd><span class="tag">Ikke sendt<\/span><\/dd>/);
    assert.match(page, /<dt>Besked til teamet<\/dt><dd><span class="mark mark-soft">Sendt<\/span><\/dd>/);

    // Omvendt: teamets mail fejler, kundens afleveres
    const andet = start({ transport: async (m) => { if (m.to === TEAM) throw new Error('postkassen er fuld'); } });
    const k2 = await inquiry(andet, 'udenDato');
    assert.deepEqual(mailMarks(andet.db, 1), [1, 0]);
    assert.match((await k2.agent.get('/forespoergsel/tak').expect(200)).text, KOPI);
  });

  test('en fejl i en skabelon når aldrig kunden: forespørgslen er gemt, og kvitteringen vises', async (t) => {
    const fejl = t.mock.method(console, 'error', () => {});
    const ctx = start();
    const k = await prepare(ctx, 'medDato');
    // Siderne tegnes af Express (ejs.__express); mailene bruger ejs.renderFile – kun mailene rammes her.
    t.mock.method(ejs, 'renderFile', async () => { throw new Error('skabelonen fejler'); });
    await send(k);
    assert.equal(ctx.sent.length, 0);
    assert.deepEqual(mailMarks(ctx.db, 1), [0, 0]);
    assert.equal(row(ctx.db, 1).status, 'modtaget');
    assert.equal(count(fejl.mock.calls.map((c) => c.arguments.join(' ')).join('\n'), /\[mail\] Kunne ikke sende .* skabelonen fejler/g), 2);
    const thanks = await k.agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /<h1>Vi har modtaget din forespørgsel<\/h1>/);
    assert.doesNotMatch(thanks.text, /Vi har sendt en kopi/);
    // Kurven er tømt – forespørgslen sendes ikke to gange
    assert.match((await k.agent.get('/forespoergsel')).text, /Din forespørgsel er tom/);
    // Også tilbud og bekræftelse svarer bare »ikke sendt«
    const inq = inquiries.getInquiry(ctx.db, 1);
    assert.equal(await ctx.mailer.inquiryOffer(inq), false);
    assert.equal(await ctx.mailer.inquiryConfirmed(inq), false);
  });
});

// ---------- Indholdet af de fire mails ----------

describe('mails om en forespørgsel med dato', () => {
  test('kvittering, besked til teamet, tilbud og bekræftelse', async () => {
    const ctx = start();
    await inquiry(ctx, 'medDato');
    assert.equal(ctx.sent.length, 2);
    const ref = 'PV-2027-0001';
    const linjer = [
      '- 1 × Lille bordpakke til otte borde: 995 kr.',
      '  Indeholder: 8 × Bordlanterne til ét bord, Skilt på staffeli',
      '- 2 × Bordlanterne til ét bord: 220 kr.',
      '  110 kr. pr. stk.',
      '- 1 × Opsætning af pynt: Kræver tilbud',
      '- 2 × Oplyst rensdyr: 790 kr.',
      '  395 kr. pr. stk.',
    ];
    const oplysninger = [
      'Lejeperiode: 7. maj 2027 – 9. maj 2027 (3 dage)',
      'Postnummer: 4000',
      'Levering til: Algade 12, 4000 Roskilde',
      'Opsætning: Ja tak',
      'Nedtagning: Ja tak',
      'Antal gæster: 60',
      'Antal borde: 10',
    ];

    // Kvitteringen til kunden
    const kvittering = bySubject(ctx.sent, /^Vi har modtaget din forespørgsel \(PV-2027-0001\)$/);
    assert.equal(kvittering.to, KUNDE);
    assert.equal(kvittering.text, [
      'Hej Mette',
      '',
      `Vi har modtaget din forespørgsel. Forespørgselsnummer: ${ref}`,
      '',
      'Vi vurderer nu opgaven: vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Der er ikke aftalt noget endnu.',
      '',
      'DET HAR DU SENDT',
      ...linjer,
      '',
      ...oplysninger,
      '',
      'KENDTE PRISER',
      'Leje i alt (for 3 dage): 2.005 kr.',
      'Depositum (betales særskilt og fås tilbage): 600 kr.',
      'Alle beløb er eksempelpriser inkl. moms',
      '',
      'DET KRÆVER ET TILBUD',
      '- Levering',
      '- Opsætning',
      '- Nedtagning',
      '- Opsætning af pynt (Pris efter aftale)',
      '',
      'Vi sender et tilbud. Intet er aftalt, før du har sagt ja.',
      '',
      'Noget af pynten kræver strøm. Sørg for, at der er en stikkontakt i nærheden.',
      '',
      'Din besked til os:',
      'Vi holder forårsmarked i forsamlingshuset.',
      'Kan I komme fredag eftermiddag?',
      '',
      'Har du spørgsmål, så svar på denne mail.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    const html = plain(kvittering.html);
    for (const stykke of [
      'Vi har modtaget din forespørgsel Hej Mette Forespørgselsnummer: PV-2027-0001',
      'Der er ikke aftalt noget endnu. Det har du sendt 1 × Lille bordpakke til otte borde Indeholder: 8 × Bordlanterne til ét bord, Skilt på staffeli 995 kr.',
      '2 × Bordlanterne til ét bord 110 kr. pr. stk. 220 kr.',
      '1 × Opsætning af pynt Kræver tilbud',
      '2 × Oplyst rensdyr 395 kr. pr. stk. 790 kr.',
      'Lejeperiode 7. maj 2027 – 9. maj 2027 (3 dage) Postnummer 4000 Levering til Algade 12, 4000 Roskilde Opsætning Ja tak Nedtagning Ja tak Antal gæster 60 Antal borde 10',
      'Kendte priser Leje i alt for 3 dage 2.005 kr. Depositum Betales særskilt og fås tilbage 600 kr. Alle beløb er eksempelpriser inkl. moms',
      'Det kræver et tilbud Levering Opsætning Nedtagning Opsætning af pynt (Pris efter aftale)',
      'Vi sender et tilbud. Intet er aftalt, før du har sagt ja.',
      'Noget af pynten kræver strøm. Sørg for, at der er en stikkontakt i nærheden.',
      'Din besked til os: Vi holder forårsmarked i forsamlingshuset. Kan I komme fredag eftermiddag?',
      'Har du spørgsmål, så svar på denne mail. Venlig hilsen Pyntvognen',
    ]) assert.ok(html.includes(stykke), `kvitteringen (HTML) mangler: ${stykke}\n\n${html}`);
    // »Kræver tilbud« står som et mærke på linjen – ikke som et beløb
    assert.match(kvittering.html, /<span style="[^"]*border:1px solid #46524b[^"]*">Kræver tilbud<\/span>/);
    // Prismærket står præcis én gang
    assert.equal(count(kvittering.text, /eksempelpris/gi), 1);
    assert.equal(count(kvittering.html, /eksempelpris/gi), 1);

    // Beskeden til teamet
    const besked = bySubject(ctx.sent, /^Ny forespørgsel PV-2027-0001 fra Mette Madsen$/);
    assert.equal(besked.to, TEAM);
    assert.equal(besked.text, [
      `Ny forespørgsel ${ref}`,
      '',
      'KONTAKT',
      'Navn: Mette Madsen',
      'Mail: mette@eksempel.dk',
      'Telefon: 20 30 40 50',
      '',
      'FORESPØRGSLEN',
      ...linjer,
      '',
      ...oplysninger,
      'Fra pakkefinderen: Butik og erhverv · Indendørs',
      'Noget af pynten kræver strøm.',
      '',
      'KENDTE PRISER',
      'Leje i alt (for 3 dage): 2.005 kr.',
      'Depositum (betales særskilt og fås tilbage): 600 kr.',
      '',
      'KRÆVER TILBUD',
      '- Levering',
      '- Opsætning',
      '- Nedtagning',
      '- Opsætning af pynt (Pris efter aftale)',
      '',
      'Besked fra kunden:',
      'Vi holder forårsmarked i forsamlingshuset.',
      'Kan I komme fredag eftermiddag?',
      '',
      'Åbn forespørgslen i administrationen under Forespørgsler for at sende et tilbud.',
      '',
    ].join('\n'));
    const teamHtml = plain(besked.html);
    for (const stykke of [
      'Ny forespørgsel PV-2027-0001 Kontakt Navn Mette Madsen Mail mette@eksempel.dk Telefon 20 30 40 50 Forespørgslen 1 × Lille bordpakke til otte borde',
      'Antal borde 10 Fra pakkefinderen: Butik og erhverv · Indendørs Noget af pynten kræver strøm. Kendte priser Leje i alt for 3 dage 2.005 kr.',
      'Kræver tilbud Levering Opsætning Nedtagning Opsætning af pynt (Pris efter aftale) Besked fra kunden: Vi holder forårsmarked',
    ]) assert.ok(teamHtml.includes(stykke), `beskeden til teamet (HTML) mangler: ${stykke}\n\n${teamHtml}`);
    assert.match(besked.html, /<a href="tel:20304050"[^>]*>20 30 40 50<\/a>/);
    assert.doesNotMatch(besked.text + besked.html, /eksempelpris|optaget/i); // prismærket står kun i kvitteringen

    // Tilbuddet: de priser og den besked, teamet har skrevet
    const a = await login(ctx);
    const note = 'Vi leverer fredag den 7. maj mellem kl. 15 og 17.\nOpsætningen er med i den samlede pris.';
    await offer(a, 1, { delivery_price: '350', setup_price: '600', takedown_price: '400', final_total: '4.855', customer_note: note }).expect(302);
    const tilbud = bySubject(ctx.sent, /^Tilbud på din forespørgsel \(PV-2027-0001\)$/);
    const aftalt = linjer.map((l) => l.replace('Opsætning af pynt: Kræver tilbud', 'Opsætning af pynt: Indgår i den samlede pris'));
    const priser = [
      'PRIS',
      'Leje i alt (for 3 dage): 2.005 kr.',
      'Levering: 350 kr.',
      'Opsætning: 600 kr.',
      'Nedtagning: 400 kr.',
      'Samlet pris: 4.855 kr.',
      'Depositum (betales særskilt og fås tilbage): 600 kr.',
    ];
    assert.equal(tilbud.text, [
      'Hej Mette',
      '',
      `Tak for din forespørgsel ${ref}. Her er vores tilbud.`,
      '',
      note,
      '',
      'DET GÆLDER TILBUDDET',
      ...aftalt,
      '',
      ...oplysninger,
      '',
      ...priser,
      '',
      'Intet er aftalt, før du har svaret ja. Svar på denne mail, hvis du vil sige ja eller har spørgsmål.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    const tilbudHtml = plain(tilbud.html);
    for (const stykke of [
      'Tilbud på din forespørgsel Hej Mette Tak for din forespørgsel PV-2027-0001 . Her er vores tilbud. Vi leverer fredag den 7. maj mellem kl. 15 og 17. Opsætningen er med i den samlede pris. Det gælder tilbuddet',
      '1 × Opsætning af pynt Indgår i den samlede pris',
      'Pris Leje i alt for 3 dage 2.005 kr. Levering 350 kr. Opsætning 600 kr. Nedtagning 400 kr. Samlet pris 4.855 kr. Depositum Betales særskilt og fås tilbage 600 kr.',
      'Intet er aftalt, før du har svaret ja. Svar på denne mail, hvis du vil sige ja eller har spørgsmål. Venlig hilsen Pyntvognen',
    ]) assert.ok(tilbudHtml.includes(stykke), `tilbuddet (HTML) mangler: ${stykke}\n\n${tilbudHtml}`);
    // Teamet har sat prisen – så står der hverken »Kræver tilbud« eller »eksempelpris« i tilbuddet
    assert.doesNotMatch(tilbud.text + tilbud.html, /Kræver tilbud|eksempelpris|Pris efter aftale/i);

    // Bekræftelsen: den endelige aftale
    await confirm(a, 1).expect(302);
    const bekraeftelse = bySubject(ctx.sent, /^Din booking er bekræftet \(PV-2027-0001\)$/);
    assert.equal(bekraeftelse.text, [
      'Hej Mette',
      '',
      `Tak, fordi du sagde ja. Booking ${ref} er bekræftet – her er den endelige aftale.`,
      '',
      note,
      '',
      'AFTALEN',
      ...aftalt,
      '',
      ...oplysninger,
      '',
      ...priser,
      '',
      'Du betaler først, når du har sagt ja til vores tilbud. Lejen betales senest ved afhentning eller levering med MobilePay eller bankoverførsel. Depositum betales ved afhentning eller levering og betales tilbage, når pynten er afleveret i god stand.',
      '',
      'Har du spørgsmål, så svar på denne mail.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    const bekraeftetHtml = plain(bekraeftelse.html);
    for (const stykke of [
      'Din booking er bekræftet Hej Mette Tak, fordi du sagde ja. Booking PV-2027-0001 er bekræftet – her er den endelige aftale.',
      'Aftalen 1 × Lille bordpakke til otte borde',
      'Samlet pris 4.855 kr. Depositum Betales særskilt og fås tilbage 600 kr. Du betaler først, når du har sagt ja til vores tilbud.',
      'Har du spørgsmål, så svar på denne mail. Venlig hilsen Pyntvognen',
    ]) assert.ok(bekraeftetHtml.includes(stykke), `bekræftelsen (HTML) mangler: ${stykke}\n\n${bekraeftetHtml}`);
    assert.doesNotMatch(bekraeftelse.text + bekraeftelse.html, /Kræver tilbud|eksempelpris|Intet er aftalt/i);

    assert.equal(ctx.sent.length, 4);
    assertClean(ctx.sent);
  });

  test('det, der ser optaget ud, står kun i beskeden til teamet', async () => {
    const ctx = start();
    // Alle fire sæt plantekummer er booket 7.–9. maj
    await inquiry(ctx, 'udenDato', { step1: { date_mode: 'dato', start: '2027-05-07', end: '2027-05-09', when_text: '' } });
    ctx.db.run("UPDATE inquiry_items SET quantity = 4 WHERE inquiry_id = 1");
    assert.equal(inquiries.changeStatus(ctx.db, 1, 'bekraeftet').ok, true);
    ctx.sent.length = 0;

    await inquiry(ctx, 'udenDato', { step1: { date_mode: 'dato', start: '2027-05-08', end: '2027-05-10', when_text: '' } });
    const besked = bySubject(ctx.sent, /^Ny forespørgsel PV-2027-0002/);
    assert.match(besked.text, /\nSER OPTAGET UD I PERIODEN\n- Plantekummer med sommerblomster \(sæt af 2\): ønsker 1, ledige 0 af 4\n\nKENDTE PRISER\n/);
    assert.ok(plain(besked.html).includes('Ser optaget ud i perioden Plantekummer med sommerblomster (sæt af 2): ønsker 1, ledige 0 af 4 Kendte priser'));
    const kvittering = bySubject(ctx.sent, /^Vi har modtaget din forespørgsel \(PV-2027-0002\)$/);
    assert.doesNotMatch(kvittering.text + kvittering.html, /optaget|ledige/i); // kunden får tilbuddet fra teamet, ikke en dom fra siden
    assert.match(besked.text, /\nAfhentning: Kunden henter selv\n/);
    assert.match(kvittering.text, /\nAfhentning: Du henter selv – Roskilde\n/);
    assertClean(ctx.sent);
  });
});

describe('mails om en forespørgsel uden dato', () => {
  test('»Hvornår: <tekst>« i stedet for en lejeperiode – og aldrig »0 dage«', async () => {
    const ctx = start();
    await inquiry(ctx, 'udenDato');
    const ref = 'PV-2026-0001'; // datoen er ukendt: årstallet i dag
    const kvittering = bySubject(ctx.sent, /^Vi har modtaget din forespørgsel \(PV-2026-0001\)$/);
    assert.equal(kvittering.text, [
      'Hej Mette',
      '',
      `Vi har modtaget din forespørgsel. Forespørgselsnummer: ${ref}`,
      '',
      'Vi vurderer nu opgaven: vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Der er ikke aftalt noget endnu.',
      '',
      'DET HAR DU SENDT',
      '- 1 × Plantekummer med sommerblomster (sæt af 2): 395 kr.',
      '',
      'Hvornår: En lørdag i juni 2027',
      'Postnummer: 4000',
      'Afhentning: Du henter selv – Roskilde',
      '',
      'KENDTE PRISER',
      'Leje i alt (lejeperioden er ikke fastlagt endnu – den endelige pris står i tilbuddet): 395 kr.',
      'Alle beløb er eksempelpriser inkl. moms',
      '',
      'DET KRÆVER ET TILBUD',
      'Alt i forespørgslen har en kendt pris.',
      '',
      'Vi sender et tilbud. Intet er aftalt, før du har sagt ja.',
      '',
      'Har du spørgsmål, så svar på denne mail.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    const html = plain(kvittering.html);
    for (const stykke of [
      'Det har du sendt 1 × Plantekummer med sommerblomster (sæt af 2) 395 kr. Hvornår En lørdag i juni 2027 Postnummer 4000 Afhentning Du henter selv – Roskilde',
      'Kendte priser Leje i alt Lejeperioden er ikke fastlagt endnu – den endelige pris står i tilbuddet 395 kr. Alle beløb er eksempelpriser inkl. moms',
      'Det kræver et tilbud Alt i forespørgslen har en kendt pris.',
    ]) assert.ok(html.includes(stykke), `kvitteringen (HTML) mangler: ${stykke}\n\n${html}`);

    const besked = bySubject(ctx.sent, /^Ny forespørgsel PV-2026-0001 fra Mette Madsen$/);
    assert.equal(besked.text, [
      `Ny forespørgsel ${ref}`,
      '',
      'KONTAKT',
      'Navn: Mette Madsen',
      'Mail: mette@eksempel.dk',
      'Telefon: 20 30 40 50',
      '',
      'FORESPØRGSLEN',
      '- 1 × Plantekummer med sommerblomster (sæt af 2): 395 kr.',
      '',
      'Hvornår: En lørdag i juni 2027',
      'Postnummer: 4000',
      'Afhentning: Kunden henter selv',
      '',
      'KENDTE PRISER',
      'Leje i alt (lejeperioden er ikke fastlagt endnu – den endelige pris står i tilbuddet): 395 kr.',
      '',
      'KRÆVER TILBUD',
      'Intet – alt i forespørgslen har en kendt pris.',
      '',
      'Åbn forespørgslen i administrationen under Forespørgsler for at sende et tilbud.',
      '',
    ].join('\n'));
    for (const m of ctx.sent) assert.doesNotMatch(m.text + m.html, /Lejeperiode:|\bdage\b|strøm/, m.subject);

    // Tilbuddet kan sendes, før datoen er kendt
    const a = await login(ctx);
    await offer(a, 1, { final_total: '395', customer_note: 'Plantekummerne er ledige alle lørdage i juni.' }).expect(302);
    const tilbud = bySubject(ctx.sent, /^Tilbud på din forespørgsel \(PV-2026-0001\)$/);
    assert.equal(tilbud.text, [
      'Hej Mette',
      '',
      `Tak for din forespørgsel ${ref}. Her er vores tilbud.`,
      '',
      'Plantekummerne er ledige alle lørdage i juni.',
      '',
      'DET GÆLDER TILBUDDET',
      '- 1 × Plantekummer med sommerblomster (sæt af 2): 395 kr.',
      '',
      'Hvornår: En lørdag i juni 2027',
      'Postnummer: 4000',
      'Afhentning: Du henter selv – Roskilde',
      '',
      'PRIS',
      'Leje i alt: 395 kr.',
      'Samlet pris: 395 kr.',
      '',
      'Intet er aftalt, før du har svaret ja. Svar på denne mail, hvis du vil sige ja eller har spørgsmål.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    assert.doesNotMatch(tilbud.text + tilbud.html, /Lejeperiode|\bdage\b/);

    // Bekræftelsen kommer først, når lejeperioden er sat – og viser den så
    await confirm(a, 1).expect(409);
    assert.equal(ctx.sent.length, 3);
    await period(a, 1, '2027-06-12', '2027-06-13').expect(302);
    await confirm(a, 1).expect(302);
    const bekraeftelse = bySubject(ctx.sent, /^Din booking er bekræftet \(PV-2026-0001\)$/);
    assert.match(bekraeftelse.text, /\nAFTALEN\n- 1 × Plantekummer med sommerblomster \(sæt af 2\): 395 kr\.\n\nLejeperiode: 12\. juni 2027 – 13\. juni 2027 \(2 dage\)\n/);
    assert.match(bekraeftelse.text, /\nPRIS\nLeje i alt \(for 2 dage\): 395 kr\.\nSamlet pris: 395 kr\.\n/);
    assert.ok(plain(bekraeftelse.html).includes('Lejeperiode 12. juni 2027 – 13. juni 2027 (2 dage)'));
    assert.equal(ctx.sent.length, 4);
    assertClean(ctx.sent);
  });
});

describe('mails om et forslag til en virksomhed', () => {
  test('»I« og »jeres«, ingen beløb før teamet har sat en pris – og ingen lejeperiode', async () => {
    const ctx = start();
    await inquiry(ctx, 'forslag');
    const ref = 'PV-2026-0001';
    const oplysninger = [
      'Hvornår: Gerne fra foråret',
      'Postnummer: 4000',
      'Levering og opsætning aftales i forslaget',
      'Adresse: Stændertorvet 1, 4000 Roskilde',
    ];
    const kvittering = bySubject(ctx.sent, /^Vi har modtaget jeres forespørgsel \(PV-2026-0001\)$/);
    assert.equal(kvittering.text, [
      'Hej Mette',
      '',
      `Vi har modtaget jeres forespørgsel. Forespørgselsnummer: ${ref}`,
      '',
      'Vi vurderer nu opgaven: vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Der er ikke aftalt noget endnu.',
      '',
      'DET HAR I SENDT',
      '- Sæsonaftale med 4 årlige skift: Kræver tilbud',
      '  Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul',
      '',
      ...oplysninger,
      '',
      'KENDTE PRISER',
      'Ingen endnu. I får prisen i tilbuddet.',
      '',
      'DET KRÆVER ET TILBUD',
      '- Sæsonaftale med 4 årlige skift (Forslag til virksomhed)',
      '',
      'Vi sender et tilbud. Intet er aftalt, før I har sagt ja.',
      '',
      'Jeres besked til os:',
      'Vi har to indgange.',
      '',
      'Har I spørgsmål, så svar på denne mail.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    const html = plain(kvittering.html);
    for (const stykke of [
      'Vi har modtaget jeres forespørgsel Hej Mette',
      'Det har I sendt Sæsonaftale med 4 årlige skift Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul Kræver tilbud',
      'Hvornår Gerne fra foråret Postnummer 4000 Levering og opsætning aftales i forslaget Adresse Stændertorvet 1, 4000 Roskilde',
      'Kendte priser Ingen endnu. I får prisen i tilbuddet. Det kræver et tilbud Sæsonaftale med 4 årlige skift (Forslag til virksomhed)',
      'Vi sender et tilbud. Intet er aftalt, før I har sagt ja.',
      'Jeres besked til os: Vi har to indgange. Har I spørgsmål, så svar på denne mail.',
    ]) assert.ok(html.includes(stykke), `kvitteringen (HTML) mangler: ${stykke}\n\n${html}`);

    const besked = bySubject(ctx.sent, /^Ny forespørgsel PV-2026-0001 fra Mette Madsen$/);
    assert.equal(besked.text, [
      `Ny forespørgsel ${ref}`,
      '',
      'KONTAKT',
      'Navn: Mette Madsen',
      'Virksomhed: Café Kornblomst',
      'Mail: mette@eksempel.dk',
      'Telefon: 20 30 40 50',
      '',
      'FORESPØRGSLEN',
      '- Sæsonaftale med 4 årlige skift: Kræver tilbud',
      '  Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul',
      '',
      ...oplysninger,
      '',
      'KENDTE PRISER',
      'Ingen – alt kræver tilbud.',
      '',
      'KRÆVER TILBUD',
      '- Sæsonaftale med 4 årlige skift (Forslag til virksomhed)',
      '',
      'Besked fra kunden:',
      'Vi har to indgange.',
      '',
      'Åbn forespørgslen i administrationen under Forespørgsler for at sende et tilbud.',
      '',
    ].join('\n'));
    assert.ok(plain(besked.html).includes('Navn Mette Madsen Virksomhed Café Kornblomst Mail mette@eksempel.dk'));
    // Der er ingen priser at mærke og ingen beløb overhovedet – heller ikke regneeksemplet
    for (const m of ctx.sent) assert.doesNotMatch(m.text + m.html, /\d kr\.|moms|Lejeperiode|\bdage\b|Afhentning|Depositum/, m.subject);

    // Tilbud uden samlet pris: prisen står i teamets besked
    const a = await login(ctx);
    const note = 'Sæsonaftalen for to indgange koster 1.795 kr. pr. måned. Vi skifter udsmykningen fire gange om året.';
    await offer(a, 1, { customer_note: note }).expect(302);
    const tilbud = bySubject(ctx.sent, /^Tilbud på jeres forespørgsel \(PV-2026-0001\)$/);
    assert.equal(tilbud.text, [
      'Hej Mette',
      '',
      `Tak for jeres forespørgsel ${ref}. Her er vores tilbud.`,
      '',
      note,
      '',
      'DET GÆLDER TILBUDDET',
      '- Sæsonaftale med 4 årlige skift: Se vores besked',
      '  Forslag til virksomhed · Café eller restaurant · 2 områder · Forår, sommer, efterår og jul',
      '',
      ...oplysninger,
      '',
      'Intet er aftalt, før I har svaret ja. Svar på denne mail, hvis I vil sige ja eller har spørgsmål.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    assert.ok(plain(tilbud.html).includes('Tilbud på jeres forespørgsel Hej Mette Tak for jeres forespørgsel PV-2026-0001 . Her er vores tilbud.'));
    assert.doesNotMatch(tilbud.text + tilbud.html, /Kræver tilbud|PRIS\n|>Pris</);

    // Sendt igen med en samlet pris: nu indgår linjen i den
    ctx.sent.length = 0;
    await offer(a, 1, { final_total: '21540', customer_note: note }).expect(302);
    const igen = bySubject(ctx.sent, /^Tilbud på jeres forespørgsel/);
    assert.match(igen.text, /\n- Sæsonaftale med 4 årlige skift: Indgår i den samlede pris\n/);
    assert.match(igen.text, /\nPRIS\nSamlet pris: 21\.540 kr\.\n\nIntet er aftalt, før I har svaret ja\./);

    // Bekræftelsen kræver ingen dato: der er ingen varer at reservere. Forslaget er blevet til en aftale.
    await confirm(a, 1).expect(302);
    const bekraeftelse = bySubject(ctx.sent, /^Jeres booking er bekræftet \(PV-2026-0001\)$/);
    assert.equal(bekraeftelse.text, [
      'Hej Mette',
      '',
      `Tak, fordi I sagde ja. Booking ${ref} er bekræftet – her er den endelige aftale.`,
      '',
      note,
      '',
      'AFTALEN',
      '- Sæsonaftale med 4 årlige skift: Indgår i den samlede pris',
      '  Café eller restaurant · 2 områder · Forår, sommer, efterår og jul',
      '',
      ...oplysninger,
      '',
      'PRIS',
      'Samlet pris: 21.540 kr.',
      '',
      'Har I spørgsmål, så svar på denne mail.',
      '',
      'Venlig hilsen',
      'Pyntvognen',
      '',
    ].join('\n'));
    assert.ok(plain(bekraeftelse.html).includes('Jeres booking er bekræftet Hej Mette Tak, fordi I sagde ja.'));
    // Betalingsteksten handler om leje af varer – den hører ikke hjemme i en aftale uden varer
    assert.doesNotMatch(bekraeftelse.text + bekraeftelse.html, /Lejen betales|Depositum|Forslag til virksomhed|Lejeperiode/);
    assertClean(ctx.sent);
  });

  test('varer og et forslag i samme forespørgsel: kunden tiltales som »du«', async () => {
    const ctx = start();
    const k = await prepare(ctx, 'udenDato');
    await TYPER.forslag.fill({ agent: k.agent, _csrf: k._csrf });
    await send(k, { company: 'Café Kornblomst' });
    const kvittering = bySubject(ctx.sent, /^Vi har modtaget din forespørgsel \(PV-2026-0001\)$/);
    assert.match(kvittering.text, /\nDET HAR DU SENDT\n- 1 × Plantekummer med sommerblomster \(sæt af 2\): 395 kr\.\n- Sæsonaftale med 4 årlige skift: Kræver tilbud\n/);
    assert.match(kvittering.text, /\nDET KRÆVER ET TILBUD\n- Sæsonaftale med 4 årlige skift \(Forslag til virksomhed\)\n/);
    assert.match(kvittering.text, /Intet er aftalt, før du har sagt ja\./);
    assert.match(bySubject(ctx.sent, /^Ny forespørgsel/).text, /\nVirksomhed: Café Kornblomst\n/);
    assertClean(ctx.sent);
  });
});

// ---------- Det, der kun står, når det er udfyldt ----------

// Alle fire mails om en gemt forespørgsel, sendt direkte gennem mailer-laget.
async function allFour(ctx, id) {
  ctx.sent.length = 0;
  const inq = inquiries.getInquiry(ctx.db, id);
  assert.deepEqual(await ctx.mailer.inquiryReceived(inq), { customer: true, shop: true });
  assert.equal(await ctx.mailer.inquiryOffer(inq), true);
  assert.equal(await ctx.mailer.inquiryConfirmed(inq), true);
  assert.equal(ctx.sent.length, 4);
  return [...ctx.sent];
}

describe('kun det, der er udfyldt', () => {
  test('ingen mail skriver »ring«, før der er et telefonnummer under Indstillinger', async () => {
    const ctx = start();
    await inquiry(ctx, 'medDato');
    await inquiry(ctx, 'udenDato');
    await inquiry(ctx, 'forslag');
    for (const id of [1, 2, 3]) {
      ctx.db.run("UPDATE inquiries SET final_total = 2500, customer_note = 'Vi glæder os.' WHERE id = :id", { id });
      const mails = await allFour(ctx, id);
      for (const m of mails) {
        assert.doesNotMatch(m.text, /\bringe?\b/i, m.subject);
        assert.doesNotMatch(plain(m.html), /\bringe?\b|Telefon (?!20 30 40 50)/i, m.subject); // kun kundens eget nummer i teamets mail
      }
      assertClean(mails);
    }

    ctx.db.setSetting('phone', '11 22 33 44');
    for (const [id, du, Du] of [[1, 'du', 'Du'], [2, 'du', 'Du'], [3, 'I', 'I']]) {
      const mails = await allFour(ctx, id);
      const [kvittering, tilbud, bekraeftelse] = [/^Vi har modtaget/, /^Tilbud på/, /booking er bekræftet/].map((re) => bySubject(mails, re));
      for (const m of [kvittering, bekraeftelse]) {
        assert.ok(m.text.includes(`Har ${du} spørgsmål, så svar på denne mail, eller ring på 11 22 33 44.\n`), m.subject);
        assert.ok(plain(m.html).includes(`Har ${du} spørgsmål, så svar på denne mail, eller ring på 11 22 33 44.`), m.subject);
      }
      assert.ok(tilbud.text.includes(`eller har spørgsmål. ${Du} kan også ringe på 11 22 33 44.\n`));
      assert.ok(plain(tilbud.html).includes(`eller har spørgsmål. ${Du} kan også ringe på 11 22 33 44.`));
      for (const m of [kvittering, tilbud, bekraeftelse]) assert.ok(plain(m.html).includes('Telefon 11 22 33 44'), m.subject); // mailens bund
      assertClean(mails);
    }
  });

  test('svartiden står kun i kvitteringen, når den er sat under Indstillinger', async () => {
    const ctx = start();
    await inquiry(ctx, 'udenDato');
    const uden = bySubject(ctx.sent, /^Vi har modtaget/);
    assert.ok(uden.text.includes('vender tilbage med et tilbud. Der er ikke aftalt noget endnu.'));
    assert.doesNotMatch(uden.text + uden.html, /hverdage|inden for/);

    ctx.db.setSetting('response_time', 'inden for to hverdage');
    const [med] = await allFour(ctx, 1);
    assert.ok(med.text.includes('vender tilbage med et tilbud – inden for to hverdage. Der er ikke aftalt noget endnu.'));
    assert.ok(plain(med.html).includes('vender tilbage med et tilbud – inden for to hverdage. Der er ikke aftalt noget endnu.'));
  });

  test('prismærket står én gang i kvitteringen – og følger »Priserne er godkendt«', async () => {
    const ctx = start();
    await inquiry(ctx, 'medDato');
    ctx.db.run("UPDATE inquiries SET final_total = 4855, delivery_price = 350 WHERE id = 1");
    let [kvittering, besked, tilbud, bekraeftelse] = await allFour(ctx, 1);
    for (const body of [kvittering.text, kvittering.html]) {
      assert.equal(count(body, /Alle beløb er eksempelpriser inkl\. moms/g), 1);
      assert.equal(count(body, /moms/g), 1);
    }
    for (const m of [besked, tilbud, bekraeftelse]) assert.doesNotMatch(m.text + m.html, /moms|eksempelpris/i, m.subject);

    ctx.db.setSetting('prices_approved', '1');
    [kvittering, besked, tilbud, bekraeftelse] = await allFour(ctx, 1);
    for (const body of [kvittering.text, kvittering.html]) {
      assert.equal(count(body, /Alle beløb er inkl\. moms/g), 1);
      assert.doesNotMatch(body, /eksempelpris/i);
    }
    for (const m of [besked, tilbud, bekraeftelse]) assert.doesNotMatch(m.text + m.html, /moms/i, m.subject);
  });

  test('en vare uden pris får aldrig et beløb – heller ikke når den er den eneste linje', async () => {
    const ctx = start();
    const agent = request.agent(ctx.app);
    const _csrf = await csrfOf(agent);
    await form(agent, '/forespoergsel/tilfoej', { _csrf, kind: 'product', id: productId(ctx.db, 'opsaetning-af-pynt'), qty: 1 }).expect(302);
    await form(agent, '/forespoergsel', { _csrf, action: 'continue', date_mode: 'dato', start: '2027-05-07', end: '2027-05-08', postcode: '4000', fulfilment: 'afhentning' }).expect(302);
    await form(agent, '/forespoergsel/send', { _csrf, ...KONTAKT }).expect(302);
    const [kvittering, besked] = [bySubject(ctx.sent, /^Vi har modtaget/), bySubject(ctx.sent, /^Ny forespørgsel/)];
    assert.match(kvittering.text, /\n- 1 × Opsætning af pynt: Kræver tilbud\n\nLejeperiode: 7\. maj 2027 – 8\. maj 2027 \(2 dage\)\n/);
    assert.match(kvittering.text, /\nKENDTE PRISER\nIngen endnu\. Du får prisen i tilbuddet\.\n\nDET KRÆVER ET TILBUD\n- Opsætning af pynt \(Pris efter aftale\)\n/);
    assert.match(besked.text, /\nKENDTE PRISER\nIngen – alt kræver tilbud\.\n/);
    for (const m of ctx.sent) assert.doesNotMatch(m.text + m.html, /\d kr\.|moms/, m.subject);

    // Uden samlet pris henviser tilbuddet til beskeden
    ctx.db.run("UPDATE inquiries SET customer_note = 'Opsætningen koster 1.500 kr.' WHERE id = 1");
    const [, , tilbud] = await allFour(ctx, 1);
    assert.match(tilbud.text, /\n- 1 × Opsætning af pynt: Se vores besked\n/);
    assert.doesNotMatch(tilbud.text, /\nPRIS\n/);
    assertClean(ctx.sent);
  });
});

// ---------- Efter gennemgangen ----------

describe('mailserveren får ikke lov at hænge', () => {
  test('SMTP-forbindelsen har korte tidsgrænser, så en server, der ikke svarer, opgives efter få sekunder', () => {
    mailEnv();
    process.env.SMTP_HOST = 'smtp.eksempel.dk';
    try {
      const transport = createTransport({ outboxDir: path.join(os.tmpdir(), 'lol-ingen-outbox') });
      assert.equal(transport.outbox, undefined); // en rigtig mailserver
      const { dnsTimeout, connectionTimeout, greetingTimeout, socketTimeout } = transport.options;
      assert.deepEqual({ dnsTimeout, connectionTimeout, greetingTimeout, socketTimeout }, { dnsTimeout: 5000, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000 });
      transport.close();
    } finally {
      delete process.env.SMTP_HOST;
    }
  });
});

describe('en bekræftelse uden pris eller besked', () => {
  test('henviser ikke til en besked, der ikke findes: linjen uden fast pris får »Pris efter aftale«', async () => {
    const ctx = start();
    await inquiry(ctx, 'medDato');
    const a = await login(ctx);
    ctx.sent.length = 0;
    await confirm(a, 1).expect(302); // direkte fra »Modtaget« – alle prisfelter og beskeden er tomme
    const mail = bySubject(ctx.sent, /^Din booking er bekræftet/);
    assert.match(mail.text, /\n- 1 × Opsætning af pynt: Pris efter aftale\n/);
    assert.doesNotMatch(mail.text, /Se vores besked|Indgår i den samlede pris/);
    assert.doesNotMatch(plain(mail.html), /Se vores besked/);
    assertClean(ctx.sent);
  });

  test('med en besked henvises der til den – og med en samlet pris til den', async () => {
    const view = (inq) => require('../src/mail').mailView(inq, {}, 'confirmed').lines.map((l) => l.price);
    const ctx = start();
    await inquiry(ctx, 'forslag');
    const inq = inquiries.getInquiry(ctx.db, 1);
    assert.deepEqual(view(inq), ['Pris efter aftale']);
    assert.deepEqual(view({ ...inq, customer_note: '   ' }), ['Pris efter aftale']);
    assert.deepEqual(view({ ...inq, customer_note: 'Sæsonaftalen koster 1.795 kr. pr. måned.' }), ['Se vores besked']);
    assert.deepEqual(view({ ...inq, final_total: 21540 }), ['Indgår i den samlede pris']);
    // Kvitteringen og teamets besked siger stadig »Kræver tilbud«
    assert.deepEqual(require('../src/mail').mailView(inq, {}, 'receipt').lines.map((l) => l.price), ['Kræver tilbud']);
  });
});
