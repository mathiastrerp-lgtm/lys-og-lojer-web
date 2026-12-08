'use strict';
// Administration af guides under »Inspiration« (/admin/inspiration): liste, opret, ret og slet.
// Alt går gennem HTTP som en admin, der er logget ind: formularerne læses fra siden og sendes, som en browser ville gøre det.
// De forventede værdier er skrevet af efter designbeskrivelsens afsnit 9, 3.3, 4.4, 10.4, 2 og 15 – ikke hentet fra koden.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

const { setup, csrfOf, productId } = require('./helpers');
const catalog = require('../src/catalog');

// Et billede begynder med sin filsignatur – administrationen tjekker filens første bytes (her PNG).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const LIST = '/admin/inspiration';
const NEW = '/admin/inspiration/ny';
const SEED_DIR = path.join(__dirname, '..', 'public', 'img', 'seed');

// De to guides fra demo-indholdet (designbeskrivelsens afsnit 4.4) – og en tredje, som testene selv lægger ind,
// fordi ingen af demo-guiderne hører til et produkt.
const PAASKE = 'paaskepynt-hjemme-butik-kontor';
const PAASKE_TITEL = 'Sådan pynter du op til påske – hjemme, i butikken og på kontoret';
const CAFE = 'cafeindgang-fire-saesoner';
const HARE = 'stil-paaskeharen-op';

// Guiden til et produkt: påskeharen, med produktets tegning som billede og fem trin. Den står sidst (rækkefølge 3).
function hareGuide(db) {
  db.run(
    `INSERT INTO guides (slug, title, summary, image_url, image_alt, steps, package_id, product_id, active, sort)
     VALUES (:slug, 'Sådan stiller du påskeharen op', 'Fem råd til en påskehare, der står godt og kan ses fra vejen.',
             '/img/seed/paaskehare.svg', 'Påskehare i forhaven ved siden af en person', :steps, NULL, :product, 1, 3)`,
    {
      slug: HARE,
      product: db.get("SELECT id FROM products WHERE slug = 'paaskehare-120-cm'").id,
      steps: [
        'Find et sted, der kan ses fra vejen\nHaren er 120 cm høj og ses bedst på plænen eller ved indgangen.',
        'Stil den på fast grund\nPå græs fastgøres haren med de medfølgende jordspyd.',
        'Gå udenom pladsen til æggene\nKæmpe påskeæg foran haren giver et samlet udtryk.',
        'Tjek vejret\nHaren tåler regn, men skal ikke stå i læ for blæsten.',
        'Aflever den igen efter påske\nSå skal pynten ikke opbevares.',
      ].join('\n\n'),
    },
  );
}

// ---------- Hjælpere ----------

async function adminSetup() {
  const ctx = setup();
  hareGuide(ctx.db);
  const _csrf = await csrfOf(ctx.agent, '/admin/login');
  await ctx.agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
  ctx.uploadDir = ctx.app.locals.uploadDir;
  return ctx;
}

const guideBySlug = (db, slug) => db.get('SELECT * FROM guides WHERE slug = :slug', { slug });
const guideById = (db, id) => db.get('SELECT * FROM guides WHERE id = :id', { id });
const guideCount = (db) => db.get('SELECT COUNT(*) AS n FROM guides').n;
const allGuides = (db) => db.all('SELECT * FROM guides ORDER BY id');
const editUrl = (db, slug) => `/admin/inspiration/${guideBySlug(db, slug).id}`;
const packageRow = (db, slug) => db.get('SELECT * FROM packages WHERE slug = :slug', { slug });
const productRow = (db, slug) => db.get('SELECT * FROM products WHERE slug = :slug', { slug });
const marked = (db) => db.all('SELECT url FROM inspiration_images ORDER BY url').map((r) => r.url);
const uploads = (ctx) => (fs.existsSync(ctx.uploadDir) ? fs.readdirSync(ctx.uploadDir) : []);
const onDisk = (ctx, url) => fs.existsSync(path.join(ctx.uploadDir, path.basename(url)));
// Filer slettes i baggrunden – giv det et øjeblik, før mappen tjekkes.
const settle = () => new Promise((resolve) => { setTimeout(resolve, 60); });

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#34;|&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? unescape(m[1]) : null;
};
const hasAttr = (tag, name) => new RegExp(`\\s${name}(?=[\\s>=])`).test(tag);
const openTag = (html) => html.slice(0, html.indexOf('>') + 1);
const plain = (html) => unescape(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const count = (html, re) => (html.match(re) || []).length;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function cut(html, startTag, endTag) {
  const from = html.indexOf(startTag);
  assert.ok(from >= 0, `fandt ikke ${startTag} på siden`);
  const to = html.indexOf(endTag, from);
  assert.ok(to > from, `fandt ikke ${endTag} efter ${startTag}`);
  return html.slice(from, to + endTag.length);
}
const mainOf = (html) => cut(html, '<main', '</main>');

// Den formular på siden, der sender til adressen.
function formHtml(html, action) {
  const start = html.search(new RegExp(`<form\\b[^>]*\\saction="${escapeRe(action)}"`));
  assert.ok(start >= 0, `ingen formular til ${action}`);
  return html.slice(start, html.indexOf('</form>', start));
}

// Felterne, som en browser ville sende dem: [navn, værdi]-par. Filer og knapper er ikke med.
function formFields(html, action) {
  const form = formHtml(html, action);
  const fields = [];
  for (const [tag] of form.matchAll(/<input\b[^>]*>/g)) {
    const type = attr(tag, 'type') || 'text';
    const name = attr(tag, 'name');
    if (!name || type === 'file' || type === 'submit') continue;
    if ((type === 'checkbox' || type === 'radio') && !hasAttr(tag, 'checked')) continue;
    fields.push([name, attr(tag, 'value') ?? (type === 'checkbox' ? 'on' : '')]);
  }
  for (const m of form.matchAll(/<textarea\b[^>]*>([\s\S]*?)<\/textarea>/g)) {
    const name = attr(openTag(m[0]), 'name');
    if (name) fields.push([name, unescape(m[1])]);
  }
  for (const m of form.matchAll(/<select\b[^>]*>([\s\S]*?)<\/select>/g)) {
    const name = attr(openTag(m[0]), 'name');
    if (!name) continue;
    const options = [...m[1].matchAll(/<option\b[^>]*>/g)].map(([o]) => o);
    const chosen = options.find((o) => hasAttr(o, 'selected')) || options[0];
    fields.push([name, chosen ? attr(chosen, 'value') ?? '' : '']);
  }
  return fields;
}

// Erstatter felter: { navn: værdi } eller { navn: null } (feltet sendes ikke – fx et flueben, der fjernes).
function withFields(fields, changes) {
  const out = fields.filter(([name]) => !(name in changes));
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) continue;
    out.push([name, String(value)]);
  }
  return out;
}
const valueOf = (fields, name) => (fields.find(([n]) => n === name) || [])[1];

// Sender som formularen med filer (multipart). files: [feltnavn, filnavn, evt. indholdstype].
function post(agent, url, fields, files = []) {
  let req = agent.post(url);
  for (const [name, value] of fields) req = req.field(name, String(value));
  for (const [name, filename, contentType] of files) req = req.attach(name, PNG, { filename, contentType: contentType || 'image/png' });
  return req;
}

// Henter formularen, retter felterne og sender den – som en admin, der ændrer noget og trykker Gem. Giver svaret tilbage.
async function save(ctx, url, changes = {}, files = []) {
  const page = await ctx.agent.get(url).expect(200);
  return post(ctx.agent, url, withFields(formFields(page.text, url), changes), files);
}

// Som save(), men kræver, at der blev gemt (svaret sender videre til guidens formular).
async function saved(ctx, url, changes = {}, files = []) {
  const res = await save(ctx, url, changes, files);
  assert.equal(res.status, 302, `${url} blev ikke gemt: ${plain((res.text.match(/<div class="error-summary"[\s\S]*?<\/div>/) || [''])[0])}`);
  assert.match(res.headers.location, /^\/admin\/inspiration\/\d+$/);
  return res;
}

// Opretter en guide gennem formularen og giver rækken tilbage.
const STEPS = 'Find midten af døren\nMål bredden, og sæt et lille mærke.\n\nHæng kransen op\nBrug krogen, der følger med.';
async function create(ctx, changes = {}, files = []) {
  const res = await saved(ctx, NEW, { title: 'Sådan hænger du en dørkrans op', steps: STEPS, ...changes }, files);
  return guideById(ctx.db, Number(res.headers.location.split('/').pop()));
}

// Som en afvist formular ser ud: svaret er 422, og siden er formularen igen.
async function rejected(ctx, url, changes = {}, files = []) {
  const res = await save(ctx, url, changes, files);
  assert.equal(res.status, 422, `${url} skulle være afvist`);
  return res;
}

// Feltet med id'et – som det står i html'en – og de fejl, der står på siden.
const fieldTag = (html, id) => {
  const m = html.match(new RegExp(`<(input|select|textarea)\\b[^>]*\\sid="${id}"[^>]*>`));
  assert.ok(m, `intet felt med id="${id}"`);
  return m[0];
};
const errorText = (html, key) => {
  const m = html.match(new RegExp(`<p class="error" id="${key}-fejl">([\\s\\S]*?)</p>`));
  return m ? unescape(m[1]) : null;
};
// Kræver, at feltet er markeret med fejlen: aria-invalid, og aria-describedby peger på fejlens tekst.
function assertFieldError(html, id, key, text) {
  const shown = errorText(html, key);
  assert.ok(shown !== null, `ingen fejl ved ${key}`);
  if (text instanceof RegExp) assert.match(shown, text);
  else assert.equal(shown, text);
  const tag = fieldTag(html, id);
  assert.equal(attr(tag, 'aria-invalid'), 'true', `${id} skal have aria-invalid`);
  assert.ok((attr(tag, 'aria-describedby') || '').split(' ').includes(`${key}-fejl`), `${id} skal pege på ${key}-fejl`);
  // Fejlen står også i oversigten øverst – med et link til feltet
  const summary = cut(html, '<div class="error-summary"', '</div>');
  assert.match(summary, /role="alert"/);
  assert.ok(summary.includes(`href="#${id}"`), `oversigten skal linke til #${id}`);
  assert.ok(plain(summary).includes(shown), 'oversigten skal gentage fejlen');
}
const focused = (html) => [...html.matchAll(/<(?:input|select|textarea)\b[^>]*\sautofocus[^>]*>/g)].map((m) => attr(m[0], 'id'));

// Felter uden etiket i formularen: hverken <label for>, en omsluttende <label> eller aria-label.
function unlabelled(html, action) {
  const form = formHtml(html, action);
  const missing = [];
  for (const m of form.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0];
    const type = attr(tag, 'type');
    if (type === 'hidden' || type === 'submit') continue;
    const id = attr(tag, 'id');
    const wrapped = /<label\b[^>]*>\s*$/.test(form.slice(Math.max(0, m.index - 200), m.index));
    const labelFor = !!id && new RegExp(`<label\\b[^>]*\\sfor="${id}"`).test(form);
    if (!wrapped && !labelFor && !attr(tag, 'aria-label')) missing.push(tag);
  }
  return missing;
}

// Rækkerne i listen: én pr. guide, i den rækkefølge de står.
const listRows = (html) => [...cut(mainOf(html), '<tbody>', '</tbody>').matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
const rowFor = (html, id) => {
  const row = listRows(html).find((r) => r.includes(`href="/admin/inspiration/${id}"`));
  assert.ok(row, `guiden ${id} står ikke i listen`);
  return row;
};
const cellOf = (row, label) => plain((row.match(new RegExp(`<td[^>]*data-label="${label}"[^>]*>([\\s\\S]*?)</td>`)) || [, ''])[1]);

// Den offentlige side: trinene som [{ heading, text }] og afsnittet »Det skal du bruge«.
const publicSteps = (html) => [...cut(html, '<ol class="step-list insp-steps"', '</ol>').matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => ({
  heading: unescape((m[1].match(/<h3>([\s\S]*?)<\/h3>/) || [, ''])[1]),
  text: unescape((m[1].match(/<p[^>]*>([\s\S]*?)<\/p>/) || [, ''])[1]),
}));
const hrefs = (html) => [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => unescape(m[1]));

// ---------- Adgang ----------

describe('admin: inspiration – adgang', () => {
  test('uden log ind sender alle sider til log ind, og intet kan gemmes eller slettes', async () => {
    const ctx = setup();
    const { app, db } = ctx;
    hareGuide(db);
    const id = guideBySlug(db, PAASKE).id;
    const before = allGuides(db);
    const anon = () => request(app);

    for (const url of [LIST, NEW, `/admin/inspiration/${id}`, `/admin/inspiration/${id}/slet`]) {
      const res = await anon().get(url);
      assert.equal(res.status, 302, url);
      assert.equal(res.headers.location, `/admin/login?til=${encodeURIComponent(url)}`);
    }
    const posts = [
      [NEW, [['title', 'Uden adgang'], ['steps', 'Et trin'], ['active', '1']]],
      [`/admin/inspiration/${id}`, [['title', 'Overskrevet'], ['steps', 'Et trin']]],
      [`/admin/inspiration/${id}/slet`, [['bekraeft', '1']]],
    ];
    for (const [url, fields] of posts) {
      const res = await post(anon(), url, fields, url.endsWith('/slet') ? [] : [['image', 'billede.png']]);
      assert.equal(res.status, 302, url);
      assert.match(res.headers.location, /^\/admin\/login/);
    }
    await settle();
    assert.deepEqual(allGuides(db), before);
    assert.deepEqual(fs.existsSync(app.locals.uploadDir) ? fs.readdirSync(app.locals.uploadDir) : [], []);
  });
});

// ---------- Listen ----------

describe('admin: inspiration – listen', () => {
  test('står i menuen og har dansk titel, én h1 og »Opret guide«', async () => {
    const { agent } = await adminSetup();
    const res = await agent.get(LIST).expect(200);
    assert.match(res.text, /<html lang="da">/);
    assert.match(res.text, /<title>Inspiration – Administration – Pyntvognen<\/title>/);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assert.match(mainOf(res.text), /<h1>Inspiration<\/h1>/);
    assert.match(res.text, /<a href="\/admin\/inspiration" aria-current="page">Inspiration<\/a>/);
    assert.match(mainOf(res.text), /<a class="btn btn-primary" href="\/admin\/inspiration\/ny">Opret guide<\/a>/);
    // Menupunktet står på alle administrationens sider – uden at være markeret dér
    const other = await agent.get('/admin/produkter').expect(200);
    assert.match(other.text, /<a href="\/admin\/inspiration" >Inspiration<\/a>/);
  });

  test('viser hver guide med billede, titel, adresse, det den hører til, trin, rækkefølge, synlighed og et link til hjemmesiden', async () => {
    const { agent, db } = await adminSetup();
    const res = await agent.get(LIST).expect(200);
    const rows = listRows(res.text);
    assert.equal(rows.length, 3);
    const expected = [
      [PAASKE, PAASKE_TITEL, '/img/seed/paaske-indgang.svg', `Pakke: ${packageRow(db, 'paaskehaven').name}`, '0', '4'],
      [CAFE, 'Sådan får caféens indgang fire udtryk på et år', '/img/seed/erhverv-indgang-foraar.svg', `Pakke: ${packageRow(db, 'cafe-indgang-foraar').name}`, '2', '5'],
      [HARE, 'Sådan stiller du påskeharen op', '/img/seed/paaskehare.svg', `Produkt: ${productRow(db, 'paaskehare-120-cm').name}`, '3', '5'],
    ];
    expected.forEach(([slug, title, image, linked, sort, steps], n) => {
      const row = rows[n];
      const id = guideBySlug(db, slug).id;
      assert.ok(row.includes(`<img class="thumb" src="${image}" alt="">`), `${slug}: billedet`);
      assert.match(row, new RegExp(`<a href="/admin/inspiration/${id}"><strong>${escapeRe(title)}</strong></a>`));
      assert.ok(plain(row).includes(`/inspiration/${slug}`), `${slug}: adressen`);
      assert.equal(cellOf(row, 'Hører til'), linked);
      assert.equal(cellOf(row, 'Trin'), steps);
      assert.equal(cellOf(row, 'Rækkefølge'), sort);
      assert.equal(cellOf(row, 'Synlig'), 'Ja');
      assert.ok(hrefs(row).includes(`/inspiration/${slug}`), `${slug}: linket til hjemmesiden`);
    });
    // Linkene til hjemmesiden virker
    for (const [slug] of expected) await agent.get(`/inspiration/${slug}`).expect(200);
  });

  test('følger rækkefølgen, og en skjult guide står som »Skjult« uden link til hjemmesiden', async () => {
    const { agent, db } = await adminSetup();
    db.run("UPDATE guides SET sort = -5 WHERE slug = :slug", { slug: HARE });
    db.run("UPDATE guides SET active = 0 WHERE slug = :slug", { slug: CAFE });
    const res = await agent.get(LIST).expect(200);
    const rows = listRows(res.text);
    assert.deepEqual(rows.map((r) => (r.match(/href="\/admin\/inspiration\/(\d+)"/) || [])[1]).map(Number),
      [HARE, PAASKE, CAFE].map((slug) => guideBySlug(db, slug).id));
    const hidden = rowFor(res.text, guideBySlug(db, CAFE).id);
    assert.equal(cellOf(hidden, 'Synlig'), 'Skjult');
    assert.equal(cellOf(hidden, 'Hjemmeside'), 'Vises ikke');
    assert.ok(!hrefs(hidden).includes(`/inspiration/${CAFE}`));
    assert.ok(hrefs(rowFor(res.text, guideBySlug(db, PAASKE).id)).includes(`/inspiration/${PAASKE}`));
  });

  test('en skjult pakke eller et skjult produkt står med »(skjult)« – og en guide uden noget siger det', async () => {
    const { agent, db } = await adminSetup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'paaskehaven'");
    db.run("UPDATE products SET active = 0 WHERE slug = 'paaskehare-120-cm'");
    db.run('UPDATE guides SET package_id = NULL WHERE slug = :slug', { slug: CAFE });
    const res = await agent.get(LIST).expect(200);
    assert.equal(cellOf(rowFor(res.text, guideBySlug(db, PAASKE).id), 'Hører til'), `Pakke: ${packageRow(db, 'paaskehaven').name} (skjult)`);
    assert.equal(cellOf(rowFor(res.text, guideBySlug(db, HARE).id), 'Hører til'), `Produkt: ${productRow(db, 'paaskehare-120-cm').name} (skjult)`);
    assert.equal(cellOf(rowFor(res.text, guideBySlug(db, CAFE).id), 'Hører til'), 'Ingen pakke eller produkt');
  });

  test('uden guides er listen en venlig side med en vej til at oprette den første', async () => {
    const { agent, db } = await adminSetup();
    db.run('DELETE FROM guides');
    const res = await agent.get(LIST).expect(200);
    const main = mainOf(res.text);
    assert.ok(!main.includes('<table'));
    assert.match(plain(main), /Der er ingen guides endnu\./);
    assert.ok(hrefs(main).filter((h) => h === NEW).length >= 1);
  });
});

// ---------- Formularen ----------

describe('admin: inspiration – formularen', () => {
  test('har alle felterne med en etiket, novalidate og filupload', async () => {
    const { agent, db } = await adminSetup();
    for (const url of [NEW, editUrl(db, PAASKE)]) {
      const res = await agent.get(url).expect(200);
      assert.equal(count(res.text, /<h1[\s>]/g), 1, url);
      const form = formHtml(res.text, url);
      const tag = openTag(form);
      assert.equal(attr(tag, 'method'), 'post');
      assert.equal(attr(tag, 'enctype'), 'multipart/form-data');
      assert.ok(hasAttr(tag, 'novalidate'), 'formularen skal have novalidate');
      assert.deepEqual(unlabelled(res.text, url), [], url);
      for (const id of ['title', 'summary', 'steps', 'image', 'image_alt', 'package_id', 'product_id', 'sort', 'slug']) fieldTag(form, id);
      assert.equal(attr(fieldTag(form, 'image'), 'type'), 'file');
      assert.equal(attr(fieldTag(form, 'image'), 'accept'), 'image/jpeg,image/png,image/webp');
      for (const name of ['image_inspiration', 'active']) assert.match(form, new RegExp(`<input type="checkbox" name="${name}" value="1"`));
      assert.ok(plain(form).includes('Mærk som inspiration (ikke vores eget foto af opsætningen)'));
      // Ingen felter kræves af browseren – fejlene kommer fra serveren på dansk
      assert.ok(!/<(input|select|textarea)\b[^>]*\srequired/.test(form));
      assert.deepEqual(focused(res.text), [], 'uden fejl tager intet felt fokus');
    }
  });

  test('forklarer, hvordan trinene skrives, og viser et lille eksempel', async () => {
    const { agent } = await adminSetup();
    const res = await agent.get(NEW).expect(200);
    const main = mainOf(res.text);
    const steps = fieldTag(main, 'steps');
    assert.ok((attr(steps, 'aria-describedby') || '').split(' ').includes('steps-hint'));
    assert.match(plain(cut(main, '<p class="hint" id="steps-hint">', '</p>')), /Første linje i et trin er trinets overskrift\. Teksten står på linjerne under\. En tom linje begynder et nyt trin\./);
    // Eksemplet står, som det skal skrives: to trin adskilt af en tom linje – og kan læses som to trin
    const example = unescape((main.match(/<pre[^>]*>([\s\S]*?)<\/pre>/) || [, ''])[1]);
    const parsed = catalog.parseSteps(example);
    assert.equal(parsed.length, 2);
    for (const step of parsed) assert.ok(step.heading && step.text, 'hvert trin i eksemplet har overskrift og tekst');
    assert.match(example, /\n\n/);
    assert.match(plain(main), /På guiden bliver det til:/);
  });

  test('viser de gemte værdier – og hvordan teksten er delt i trin', async () => {
    const { agent, db } = await adminSetup();
    const guide = guideBySlug(db, PAASKE);
    const url = `/admin/inspiration/${guide.id}`;
    const res = await agent.get(url).expect(200);
    const fields = formFields(res.text, url);
    assert.equal(valueOf(fields, 'title'), guide.title);
    assert.equal(valueOf(fields, 'summary'), guide.summary);
    assert.equal(valueOf(fields, 'steps'), guide.steps);
    assert.equal(valueOf(fields, 'image_alt'), guide.image_alt);
    assert.equal(valueOf(fields, 'slug'), PAASKE);
    assert.equal(valueOf(fields, 'sort'), '0');
    assert.equal(valueOf(fields, 'active'), '1');
    assert.equal(valueOf(fields, 'package_id'), String(packageRow(db, 'paaskehaven').id));
    assert.equal(valueOf(fields, 'product_id'), '');
    const main = mainOf(res.text);
    assert.ok(main.includes('src="/img/seed/paaske-indgang.svg"'));
    assert.ok(hrefs(main).includes(`/inspiration/${PAASKE}`), 'et link til guiden på hjemmesiden');
    const read = cut(main, '<div class="insp-admin-read">', '</div>');
    assert.match(plain(read), /\(4 trin\)/);
    assert.deepEqual([...read.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => plain(m[1])), catalog.parseSteps(guide.steps).map((s) => s.heading));
  });

  test('skjulte pakker og produkter kan vælges og står med »(skjult)«', async () => {
    const { agent, db } = await adminSetup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'sommerfest-lille-have'");
    db.run("UPDATE products SET active = 0 WHERE slug = 'lysbuer'");
    const res = await agent.get(NEW).expect(200);
    const options = (id) => [...cut(res.text, `<select id="${id}"`, '</select>').matchAll(/<option value="(\d*)"[^>]*>([\s\S]*?)<\/option>/g)].map((m) => [m[1], unescape(m[2]).trim()]);
    const packages = options('package_id');
    const products = options('product_id');
    assert.deepEqual(packages[0], ['', 'Ingen']);
    assert.deepEqual(products[0], ['', 'Ingen']);
    assert.equal(packages.length - 1, db.get('SELECT COUNT(*) AS n FROM packages').n, 'alle pakker – også de skjulte');
    assert.equal(products.length - 1, db.get('SELECT COUNT(*) AS n FROM products').n, 'alle produkter – også de skjulte');
    const hiddenPackage = packageRow(db, 'sommerfest-lille-have');
    const hiddenProduct = productRow(db, 'lysbuer');
    assert.deepEqual(packages.find(([id]) => id === String(hiddenPackage.id)), [String(hiddenPackage.id), `${hiddenPackage.name} (skjult)`]);
    assert.deepEqual(products.find(([id]) => id === String(hiddenProduct.id)), [String(hiddenProduct.id), `${hiddenProduct.name} (skjult)`]);
    assert.equal(packages.filter(([, name]) => name.endsWith('(skjult)')).length, 1);
    assert.equal(products.filter(([, name]) => name.endsWith('(skjult)')).length, 1);
    // En skjult pakke kan gemmes på guiden – den vises bare ikke på hjemmesiden, før den er synlig igen
    const ctx = { agent, db };
    const guide = await create(ctx, { package_id: hiddenPackage.id });
    assert.equal(guide.package_id, hiddenPackage.id);
    const page = await agent.get(`/inspiration/${guide.slug}`).expect(200);
    assert.ok(!page.text.includes('id="det-skal-du-bruge"'));
  });

  test('en ukendt guide findes ikke', async () => {
    const { agent } = await adminSetup();
    for (const url of ['/admin/inspiration/99999', '/admin/inspiration/abc', '/admin/inspiration/1e3', '/admin/inspiration/99999/slet']) {
      await agent.get(url).expect(404);
    }
  });
});

// ---------- Opret ----------

describe('admin: inspiration – opret', () => {
  test('en ny guide står på /inspiration og har sin egen side med trinene', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const res = await saved(ctx, NEW, {
      title: 'Sådan hænger du en dørkrans op',
      summary: 'Tre korte trin fra kassen til en krans, der hænger lige.',
      steps: 'Find midten af døren\nMål bredden, og sæt et lille mærke.\n\nHæng kransen op\nBrug krogen, der følger med.\nDen skader ikke døren.\n\nTænd lyset',
    });
    const guide = guideById(db, Number(res.headers.location.split('/').pop()));
    assert.equal(guideCount(db), 4);
    assert.equal(guide.title, 'Sådan hænger du en dørkrans op');
    assert.equal(guide.slug, 'saadan-haenger-du-en-doerkrans-op', 'adressen laves af titlen');
    assert.equal(guide.active, 1);
    assert.equal(guide.sort, 4, 'en ny guide lægges sidst');
    assert.equal(guide.image_url, '');
    assert.equal(guide.package_id, null);
    assert.equal(guide.product_id, null);

    // Kvitteringen efter gemningen
    const after = await agent.get(res.headers.location).expect(200);
    assert.match(after.text, /<div class="flash flash-success" role="status">Guiden er oprettet\.<\/div>/);

    // I listen på hjemmesiden
    const list = await agent.get('/inspiration').expect(200);
    assert.ok(hrefs(mainOf(list.text)).includes('/inspiration/saadan-haenger-du-en-doerkrans-op'));
    assert.ok(plain(mainOf(list.text)).includes('Sådan hænger du en dørkrans op'));
    assert.ok(plain(mainOf(list.text)).includes('Tre korte trin fra kassen til en krans, der hænger lige.'));

    // Guidens egen side: overskrift, intro og de tre trin i rækkefølge
    const page = await agent.get('/inspiration/saadan-haenger-du-en-doerkrans-op').expect(200);
    const main = mainOf(page.text);
    assert.match(main, /<h1>Sådan hænger du en dørkrans op<\/h1>/);
    assert.ok(plain(main).includes('Tre korte trin fra kassen til en krans, der hænger lige.'));
    assert.deepEqual(publicSteps(main), [
      { heading: 'Find midten af døren', text: 'Mål bredden, og sæt et lille mærke.' },
      { heading: 'Hæng kransen op', text: 'Brug krogen, der følger med.\nDen skader ikke døren.' },
      { heading: 'Tænd lyset', text: '' },
    ]);
    // Og i administrationens liste
    const admin = await agent.get(LIST).expect(200);
    assert.equal(cellOf(rowFor(admin.text, guide.id), 'Trin'), '3');
  });

  test('adressen kan skrives selv og bliver gjort til en webadresse', async () => {
    const ctx = await adminSetup();
    const guide = await create(ctx, { slug: 'Min egen Adresse – æøå' });
    assert.equal(guide.slug, 'min-egen-adresse-aeoeaa');
    await ctx.agent.get('/inspiration/min-egen-adresse-aeoeaa').expect(200);
  });

  test('en titel uden bogstaver og tal får stadig en adresse, der virker', async () => {
    const ctx = await adminSetup();
    const guide = await create(ctx, { title: '»???«' });
    assert.equal(guide.slug, 'guide');
    const page = await ctx.agent.get('/inspiration/guide').expect(200);
    assert.match(mainOf(page.text), /<h1>»\?\?\?«<\/h1>/);
  });

  test('er adressen optaget, får guiden et tal efter adressen – og det siges', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    // Samme titel to gange
    const first = await create(ctx);
    const res = await saved(ctx, NEW, { title: first.title, steps: STEPS });
    const second = guideById(db, Number(res.headers.location.split('/').pop()));
    assert.equal(first.slug, 'saadan-haenger-du-en-doerkrans-op');
    assert.equal(second.slug, 'saadan-haenger-du-en-doerkrans-op-2');
    const after = await agent.get(res.headers.location).expect(200);
    assert.match(plain(after.text), /Guiden er oprettet\. Adressen \/inspiration\/saadan-haenger-du-en-doerkrans-op var optaget, så guiden har fået \/inspiration\/saadan-haenger-du-en-doerkrans-op-2\./);
    await agent.get(`/inspiration/${first.slug}`).expect(200);
    await agent.get(`/inspiration/${second.slug}`).expect(200);

    // En adresse, der er skrevet selv og tilhører en anden guide
    const third = await create(ctx, { title: 'En helt anden guide', slug: PAASKE });
    assert.equal(third.slug, `${PAASKE}-2`);
    assert.equal(guideBySlug(db, PAASKE).title, PAASKE_TITEL, 'den første guide beholder sin adresse');
    const own = await agent.get(`/inspiration/${PAASKE}-2`).expect(200);
    assert.match(mainOf(own.text), /<h1>En helt anden guide<\/h1>/);
    const seed = await agent.get(`/inspiration/${PAASKE}`).expect(200);
    assert.ok(mainOf(seed.text).includes(`<h1>${PAASKE_TITEL}</h1>`));

    // Også når en eksisterende guide rettes til en adresse, der er optaget
    const edited = await saved(ctx, `/admin/inspiration/${third.id}`, { slug: HARE });
    assert.equal(guideById(db, third.id).slug, `${HARE}-2`);
    assert.match(plain((await agent.get(edited.headers.location).expect(200)).text), new RegExp(`Adressen /inspiration/${HARE} var optaget`));
  });

  test('en lang adresse med et tal efter: at gemme guiden igen uændret beholder adressen – uden beskeden om, at den var optaget', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const lang = 'a'.repeat(80);
    const first = await create(ctx, { title: 'Første', slug: lang });
    const second = await create(ctx, { title: 'Anden', slug: lang });
    const third = await create(ctx, { title: 'Tredje', slug: lang });
    assert.deepEqual([first.slug, second.slug, third.slug], [lang, `${lang}-2`, `${lang}-3`]);
    const url = `/admin/inspiration/${third.id}`;
    await saved(ctx, url, {});
    const page = (await agent.get(url).expect(200)).text;
    assert.match(page, /<div class="flash flash-success" role="status">Guiden er gemt\.<\/div>/);
    assert.equal(guideById(db, third.id).slug, `${lang}-3`);
    // Også når guiden foran slettes, bliver adressen stående: den skifter kun, når nogen retter i feltet
    db.run('DELETE FROM guides WHERE id = :id', { id: second.id });
    await saved(ctx, url, { summary: 'Ny intro' });
    assert.equal(guideById(db, third.id).slug, `${lang}-3`);
    await agent.get(`/inspiration/${lang}-3`).expect(200);
  });

  test('rækkefølgen: en ny guide lægges sidst – også når feltet tømmes – og en gemt guide beholder sin plads', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    assert.equal(valueOf(formFields((await agent.get(NEW).expect(200)).text, NEW), 'sort'), '4');
    const last = await create(ctx, { sort: '' });
    assert.equal(last.sort, 4);
    const first = await create(ctx, { title: 'Først', sort: '-2' });
    assert.equal(first.sort, -2);
    await saved(ctx, `/admin/inspiration/${first.id}`, { sort: '' });
    assert.equal(guideById(db, first.id).sort, -2);
    const order = hrefs(mainOf((await agent.get('/inspiration').expect(200)).text)).filter((h) => /^\/inspiration\/[a-z]/.test(h));
    assert.equal(order[0], `/inspiration/${first.slug}`);
    assert.equal(order[order.length - 1], `/inspiration/${last.slug}`);
  });

  test('linjeskift fra Windows og ekstra mellemrum gemmes pænt', async () => {
    const ctx = await adminSetup();
    const guide = await create(ctx, {
      title: '  Sådan   stiller du\r\nlygterne  ', summary: 'Første linje\r\nanden linje', steps: 'Et\r\nTekst et\r\n\r\n\r\nTo\r\nTekst to\r\n',
    });
    assert.equal(guide.title, 'Sådan stiller du lygterne');
    assert.equal(guide.summary, 'Første linje anden linje');
    assert.ok(!guide.steps.includes('\r'));
    assert.deepEqual(catalog.parseSteps(guide.steps), [{ heading: 'Et', text: 'Tekst et' }, { heading: 'To', text: 'Tekst to' }]);
  });
});

// ---------- Ret ----------

describe('admin: inspiration – ret', () => {
  test('at gemme en guide uden at ændre noget ændrer ingenting', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = allGuides(db);
    for (const guide of before) await saved(ctx, `/admin/inspiration/${guide.id}`);
    assert.deepEqual(allGuides(db), before);
    assert.deepEqual(marked(db), [], 'tegningerne får ingen række – de er altid inspiration');
    await settle();
    assert.deepEqual(uploads(ctx), []);
  });

  test('titel, intro, trin og rækkefølge kan rettes og ses på hjemmesiden', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const url = editUrl(db, HARE);
    const res = await saved(ctx, url, {
      title: 'Sådan står fotovæggen bedst', summary: 'To ting at tjekke, før du stiller den op.',
      steps: 'Mål væggen\nDer skal være 2,5 meter fri væg.\n\nTjek lyset\nUndgå modlys fra vinduer.', sort: '-3',
    });
    assert.equal(res.headers.location, url);
    const row = guideBySlug(db, HARE);
    assert.equal(row.title, 'Sådan står fotovæggen bedst');
    assert.equal(row.sort, -3);
    assert.match((await agent.get(url).expect(200)).text, /<div class="flash flash-success" role="status">Guiden er gemt\.<\/div>/);
    // Adressen følger ikke titlen, når guiden findes: links udefra skal blive ved med at virke
    const page = await agent.get(`/inspiration/${HARE}`).expect(200);
    const main = mainOf(page.text);
    assert.match(main, /<h1>Sådan står fotovæggen bedst<\/h1>/);
    assert.ok(plain(main).includes('To ting at tjekke, før du stiller den op.'));
    assert.deepEqual(publicSteps(main).map((s) => s.heading), ['Mål væggen', 'Tjek lyset']);
    // Rækkefølgen: guiden står nu først – på /inspiration og på forsiden
    const order = (html) => hrefs(mainOf(html)).filter((h) => /^\/inspiration\/[a-z]/.test(h));
    assert.equal(order((await agent.get('/inspiration').expect(200)).text)[0], `/inspiration/${HARE}`);
    assert.equal(order((await agent.get('/').expect(200)).text)[0], `/inspiration/${HARE}`);
  });

  test('en ændret adresse: den gamle svarer 404, og den nye 200', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const guide = guideBySlug(db, PAASKE);
    await agent.get(`/inspiration/${PAASKE}`).expect(200);
    const res = await saved(ctx, `/admin/inspiration/${guide.id}`, { slug: 'paaskepynt' });
    // Det siges med det samme, at den gamle adresse ikke virker længere (kvitteringen vises på den næste side, der hentes)
    const after = await agent.get(res.headers.location).expect(200);
    assert.match(plain(after.text), /Guiden er gemt\. Adressen er nu \/inspiration\/paaskepynt – den gamle adresse virker ikke længere\./);
    assert.equal(guideById(db, guide.id).slug, 'paaskepynt');
    await agent.get(`/inspiration/${PAASKE}`).expect(404);
    const page = await agent.get('/inspiration/paaskepynt').expect(200);
    assert.ok(mainOf(page.text).includes(`<h1>${PAASKE_TITEL}</h1>`));
    // Alle links til guiden følger med: listen, forsiden og administrationen
    for (const url of ['/inspiration', '/', LIST]) {
      const links = hrefs((await agent.get(url).expect(200)).text);
      assert.ok(links.includes('/inspiration/paaskepynt'), url);
      assert.ok(!links.includes(`/inspiration/${PAASKE}`), url);
    }
    // Et tomt felt laver adressen ud fra titlen igen
    await saved(ctx, `/admin/inspiration/${guide.id}`, { slug: '' });
    assert.equal(guideById(db, guide.id).slug, 'saadan-pynter-du-op-til-paaske-hjemme-i-butikken-og-paa-kontoret');
    await agent.get('/inspiration/paaskepynt').expect(404);
    await agent.get('/inspiration/saadan-pynter-du-op-til-paaske-hjemme-i-butikken-og-paa-kontoret').expect(200);
  });

  test('en skjult guide er væk fra listen, forsiden og søgningen – og kan vises igen', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const guide = await create(ctx, { title: 'Sådan binder du en kastanjekrans', sort: '0' });
    const address = `/inspiration/${guide.slug}`;
    const url = `/admin/inspiration/${guide.id}`;
    const places = ['/inspiration', '/', '/soeg?q=kastanjekrans'];
    for (const place of places) {
      const res = await agent.get(place).expect(200);
      assert.ok(hrefs(res.text).includes(address), `${place}: den synlige guide skal være med`);
    }
    const suggest = async () => (await agent.get('/soeg/forslag?q=kastanjekrans').expect(200)).body.results.map((r) => r.url);
    assert.ok((await suggest()).includes(address));

    // Skjul: fluebenet »Vis på hjemmesiden« fjernes
    const res = await saved(ctx, url, { active: null });
    // Administrationen siger det tydeligt på guidens formular
    const after = await agent.get(res.headers.location).expect(200);
    assert.match(after.text, /<div class="flash flash-success" role="status">Guiden er gemt\.<\/div>/);
    assert.match(plain(mainOf(after.text)), /Guiden er skjult og vises ikke på hjemmesiden\. Sæt flueben ved »Vis på hjemmesiden«/);
    assert.equal(guideById(db, guide.id).active, 0);
    await agent.get(address).expect(404);
    for (const place of places) {
      const page = await agent.get(place).expect(200);
      assert.ok(!page.text.includes(address), `${place}: den skjulte guide må ikke være med`);
    }
    assert.ok(!(await suggest()).includes(address));
    // Formularen linker ikke til en side, der ikke findes
    const form = await agent.get(url).expect(200);
    assert.ok(!hrefs(mainOf(form.text)).includes(address));
    assert.match(plain(mainOf(form.text)), /Guiden er skjult og vises ikke på hjemmesiden\./);
    assert.equal(valueOf(formFields(form.text, url), 'active'), undefined, 'fluebenet er ikke sat');
    // Et gem uden ændringer viser ikke guiden igen
    await saved(ctx, url);
    assert.equal(guideById(db, guide.id).active, 0);

    // Vis igen
    await saved(ctx, url, { active: '1' });
    await agent.get(address).expect(200);
    assert.ok(hrefs((await agent.get('/inspiration').expect(200)).text).includes(address));
  });

  test('pakke eller produkt kan vælges, skiftes og fjernes – og ses under »Det skal du bruge«', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const url = editUrl(db, HARE);
    const address = `/inspiration/${HARE}`;
    const need = async () => {
      const main = mainOf((await agent.get(address).expect(200)).text);
      return main.includes('id="det-skal-du-bruge"') ? cut(main, '<section class="panel insp-need" id="det-skal-du-bruge"', '</section>') : null;
    };
    assert.ok(hrefs(await need()).includes('/pynt/paaskehare-120-cm'));

    // Skift fra produktet til en pakke (en pakke uden påskeharen, så produktets link forsvinder)
    const pkg = packageRow(db, 'julehuset');
    await saved(ctx, url, { package_id: pkg.id, product_id: '' });
    let row = guideBySlug(db, HARE);
    assert.equal(row.package_id, pkg.id);
    assert.equal(row.product_id, null);
    let shown = await need();
    assert.ok(hrefs(shown).includes('/opsaetninger/julehuset'));
    assert.ok(!hrefs(shown).includes('/pynt/paaskehare-120-cm'));
    assert.equal(valueOf(formFields((await agent.get(url).expect(200)).text, url), 'package_id'), String(pkg.id));

    // Og til et andet produkt
    const product = productRow(db, 'kaempe-paaskeaeg');
    await saved(ctx, url, { package_id: '', product_id: product.id });
    row = guideBySlug(db, HARE);
    assert.equal(row.package_id, null);
    assert.equal(row.product_id, product.id);
    assert.ok(hrefs(await need()).includes('/pynt/kaempe-paaskeaeg'));

    // »Ingen« begge steder: guiden vises uden afsnittet
    await saved(ctx, url, { package_id: '', product_id: '' });
    row = guideBySlug(db, HARE);
    assert.equal(row.package_id, null);
    assert.equal(row.product_id, null);
    assert.equal(await need(), null);
  });
});

// ---------- Fejl i formularen ----------

describe('admin: inspiration – fejl i formularen', () => {
  test('titlen skal udfyldes: fejlen står ved feltet, feltet får fokus, og det skrevne bliver stående', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const pkg = packageRow(db, 'sommerfest-lille-have');
    const res = await rejected(ctx, NEW, {
      title: '   ', summary: 'En intro, der skal blive stående.', steps: 'Første trin\nMed tekst.\n\nAndet trin', slug: 'min-adresse',
      image_alt: 'En beskrivelse', image_inspiration: '1', package_id: pkg.id, sort: '12', active: null,
    });
    assert.equal(guideCount(db), 3, 'intet er gemt');
    assert.match(res.text, /<title>Ny guide – Administration – Pyntvognen<\/title>/);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assertFieldError(res.text, 'title', 'title', 'Guiden skal have en titel.');
    assert.match(plain(cut(res.text, '<div class="error-summary"', '</div>')), /^Guiden blev ikke gemt\. Ret felterne, og prøv igen\./);
    assert.deepEqual(focused(res.text), ['title'], 'det første felt med en fejl får fokus');
    // Det skrevne står der stadig
    const fields = formFields(res.text, NEW);
    assert.equal(valueOf(fields, 'title'), '');
    assert.equal(valueOf(fields, 'summary'), 'En intro, der skal blive stående.');
    assert.equal(valueOf(fields, 'steps'), 'Første trin\nMed tekst.\n\nAndet trin');
    assert.equal(valueOf(fields, 'slug'), 'min-adresse');
    assert.equal(valueOf(fields, 'image_alt'), 'En beskrivelse');
    assert.equal(valueOf(fields, 'image_inspiration'), '1');
    assert.equal(valueOf(fields, 'package_id'), String(pkg.id));
    assert.equal(valueOf(fields, 'sort'), '12');
    assert.equal(valueOf(fields, 'active'), undefined);
    // Og sådan er det skrevne delt i trin
    assert.match(plain(cut(res.text, '<div class="insp-admin-read">', '</div>')), /\(2 trin\) Første trin Andet trin – kun en overskrift$/);

    // Rettes titlen, kan den samme formular gemmes
    const again = await post(ctx.agent, NEW, withFields(fields, { title: 'Nu med titel' }));
    assert.equal(again.status, 302);
    const guide = guideBySlug(db, 'min-adresse');
    assert.equal(guide.title, 'Nu med titel');
    assert.equal(guide.active, 0);
    assert.equal(guide.sort, 12);
    assert.equal(guide.package_id, pkg.id);
  });

  test('der skal være mindst ét trin', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    for (const steps of ['', '   \n\n \t \n']) {
      const res = await rejected(ctx, NEW, { title: 'En guide uden trin', steps });
      assertFieldError(res.text, 'steps', 'steps', 'Skriv mindst ét trin. Første linje i et trin er trinets overskrift.');
      assert.deepEqual(focused(res.text), ['steps']);
      assert.equal(valueOf(formFields(res.text, NEW), 'title'), 'En guide uden trin');
    }
    assert.equal(guideCount(db), 3);
    // Også på en guide, der findes: trinene kan ikke tømmes
    const url = editUrl(db, CAFE);
    const before = guideBySlug(db, CAFE);
    const res = await rejected(ctx, url, { steps: '' });
    assertFieldError(res.text, 'steps', 'steps', /Skriv mindst ét trin/);
    assert.match(mainOf(res.text), /<h1>Sådan får caféens indgang fire udtryk på et år<\/h1>/, 'overskriften er guidens gemte titel');
    assert.deepEqual(guideBySlug(db, CAFE), before);
  });

  test('flere fejl på én gang står ved hver sit felt – og kun det første felt får fokus', async () => {
    const ctx = await adminSetup();
    const res = await rejected(ctx, NEW, { title: '', steps: '', slug: '???' });
    assertFieldError(res.text, 'title', 'title', 'Guiden skal have en titel.');
    assertFieldError(res.text, 'steps', 'steps', /Skriv mindst ét trin/);
    assertFieldError(res.text, 'slug', 'slug', 'Adressen skal indeholde bogstaver eller tal, fx »pynt-til-otte-borde«.');
    assert.deepEqual(focused(res.text), ['title']);
    assert.equal(count(cut(res.text, '<div class="error-summary"', '</div>'), /<li>/g), 3);
    assert.equal(valueOf(formFields(res.text, NEW), 'slug'), '???');
  });

  test('både pakke og produkt giver en fejl på dansk – og begge valg bliver stående', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const url = editUrl(db, PAASKE);
    const before = guideBySlug(db, PAASKE);
    const product = productRow(db, 'paaskehare-120-cm');
    const res = await rejected(ctx, url, { product_id: product.id });
    assert.equal(errorText(res.text, 'link'), 'Vælg enten en pakke eller et produkt – ikke begge.');
    for (const id of ['package_id', 'product_id']) {
      const tag = fieldTag(res.text, id);
      assert.equal(attr(tag, 'aria-invalid'), 'true');
      assert.equal(attr(tag, 'aria-describedby'), 'link-fejl');
    }
    assert.deepEqual(focused(res.text), ['package_id']);
    const summary = cut(res.text, '<div class="error-summary"', '</div>');
    assert.ok(summary.includes('href="#package_id"'));
    assert.match(plain(summary), /Vælg enten en pakke eller et produkt – ikke begge\./);
    const fields = formFields(res.text, url);
    assert.equal(valueOf(fields, 'package_id'), String(before.package_id));
    assert.equal(valueOf(fields, 'product_id'), String(product.id));
    assert.deepEqual(guideBySlug(db, PAASKE), before, 'intet er gemt');
    // Det samme gælder en ny guide
    await rejected(ctx, NEW, { title: 'Begge dele', steps: STEPS, package_id: before.package_id, product_id: product.id });
    assert.equal(guideCount(db), 3);
  });

  test('en pakke eller et produkt, der ikke findes længere, kan ikke gemmes på guiden', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const url = editUrl(db, HARE);
    const before = guideBySlug(db, HARE);
    let res = await rejected(ctx, url, { package_id: '99999', product_id: '' });
    assertFieldError(res.text, 'package_id', 'package_id', 'Pakken findes ikke længere. Vælg en anden – eller »Ingen«.');
    res = await rejected(ctx, url, { product_id: '99999' });
    assertFieldError(res.text, 'product_id', 'product_id', 'Produktet findes ikke længere. Vælg et andet – eller »Ingen«.');
    for (const skaev of ['abc', '1 OR 1=1', '-1', '1.5']) {
      await rejected(ctx, url, { package_id: skaev, product_id: '' });
    }
    assert.deepEqual(guideBySlug(db, HARE), before);
  });

  test('for lange tekster afvises med antallet af tegn – og klippes ikke bare af', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const long = (n) => 'æ'.repeat(n);

    let res = await rejected(ctx, NEW, { title: long(121), steps: STEPS });
    assertFieldError(res.text, 'title', 'title', 'Titlen må højst være 120 tegn. Du har skrevet 121.');
    assert.equal(valueOf(formFields(res.text, NEW), 'title'), long(121), 'hele teksten står i feltet, så den kan forkortes');

    res = await rejected(ctx, NEW, { title: 'Lang intro', steps: STEPS, summary: long(301) });
    assertFieldError(res.text, 'summary', 'summary', 'Introen må højst være 300 tegn. Du har skrevet 301.');

    res = await rejected(ctx, NEW, { title: 'Lang beskrivelse', steps: STEPS, image_alt: long(301) });
    assertFieldError(res.text, 'image_alt', 'image_alt', 'Billedbeskrivelsen må højst være 300 tegn. Du har skrevet 301.');

    res = await rejected(ctx, NEW, { title: 'Lange trin', steps: `Overskrift\n${long(6000)}` });
    assertFieldError(res.text, 'steps', 'steps', 'Trinene må højst være 6000 tegn. Du har skrevet 6011.');
    // En meget lang tekst læses ikke til ende – så loves der heller ikke et præcist antal
    res = await rejected(ctx, NEW, { title: 'Alt for lange trin', steps: `Overskrift\n${long(25000)}` });
    assertFieldError(res.text, 'steps', 'steps', 'Trinene må højst være 6000 tegn. Du har skrevet mere end 20000.');
    assert.equal(guideCount(db), 3);

    // Lige på grænsen går det
    const guide = await create(ctx, { title: long(120), summary: long(300), steps: `Overskrift\n${long(5989)}` });
    assert.equal(guide.title.length, 120);
    assert.equal(guide.summary.length, 300);
    assert.equal(guide.steps.length, 6000);
    await ctx.agent.get(`/inspiration/${guide.slug}`).expect(200);
  });

  test('en overskrift på et trin må ikke være et helt afsnit, og der kan højst være 20 trin', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const heading = 'x'.repeat(121);
    let res = await rejected(ctx, NEW, { title: 'Glemt overskrift', steps: `Et fint trin\nTekst\n\n${heading}\n\nTredje trin` });
    assertFieldError(res.text, 'steps', 'steps', 'Overskriften på trin 2 er for lang (højst 120 tegn). Første linje i et trin er overskriften – skriv teksten på linjen under.');
    const many = (n) => Array.from({ length: n }, (_, i) => `Trin ${i + 1}\nTekst`).join('\n\n');
    res = await rejected(ctx, NEW, { title: 'Mange trin', steps: many(21) });
    assertFieldError(res.text, 'steps', 'steps', 'En guide kan højst have 20 trin. Du har skrevet 21.');
    assert.equal(guideCount(db), 3);
    const guide = await create(ctx, { title: 'Tyve trin', steps: `${'x'.repeat(120)}\nTekst\n\n${many(19)}` });
    assert.equal(catalog.parseSteps(guide.steps).length, 20);
  });
});

// ---------- Billede ----------

describe('admin: inspiration – billede', () => {
  const figureOf = (html) => (html.includes('<div class="media insp-figure"') ? cut(html, '<div class="media insp-figure"', '</div>') : null);
  const publicPage = async (ctx, slug) => mainOf((await ctx.agent.get(`/inspiration/${slug}`).expect(200)).text);

  test('et billede kan uploades med beskrivelse og mærkes som inspiration – mærket følger billedet', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    // Upload med flueben: ikke vores eget foto
    const guide = await create(ctx, { image_alt: 'En dørkrans med gran og røde bær på en grøn dør', image_inspiration: '1' }, [['image', 'krans.png']]);
    const url = `/admin/inspiration/${guide.id}`;
    assert.match(guide.image_url, /^\/uploads\/[\w-]+\.png$/);
    assert.equal(guide.image_alt, 'En dørkrans med gran og røde bær på en grøn dør');
    assert.ok(onDisk(ctx, guide.image_url));
    await agent.get(guide.image_url).expect(200);
    assert.deepEqual(marked(db), [guide.image_url]);

    // På hjemmesiden: billedet med sin beskrivelse og mærket »Inspiration«
    let figure = figureOf(await publicPage(ctx, guide.slug));
    assert.ok(figure.includes(`src="${guide.image_url}"`));
    assert.ok(figure.includes('alt="En dørkrans med gran og røde bær på en grøn dør"'));
    assert.match(plain(figure), /^Inspiration : Billedet er en illustration og viser et eksempel på opsætningen$/);

    // Formularen viser billedet og fluebenet, så et gem uden ændringer beholder mærket
    const form = await agent.get(url).expect(200);
    assert.ok(mainOf(form.text).includes(`src="${guide.image_url}"`));
    assert.equal(valueOf(formFields(form.text, url), 'image_inspiration'), '1');
    await saved(ctx, url);
    assert.deepEqual(marked(db), [guide.image_url]);
    assert.equal(guideById(db, guide.id).image_url, guide.image_url);

    // Fluebenet kan fjernes igen uden nyt upload: det er vores eget foto
    await saved(ctx, url, { image_inspiration: null });
    assert.deepEqual(marked(db), []);
    figure = figureOf(await publicPage(ctx, guide.slug));
    assert.ok(figure.includes(`src="${guide.image_url}"`));
    assert.ok(!/Inspiration/.test(plain(figure)));
    assert.ok(onDisk(ctx, guide.image_url));
  });

  test('et uploadet billede skal have en beskrivelse', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const res = await rejected(ctx, NEW, { title: 'Med billede', steps: STEPS }, [['image', 'uden-tekst.png']]);
    assertFieldError(res.text, 'image_alt', 'image_alt', 'Beskriv kort, hvad billedet viser.');
    assert.equal(guideCount(db), 3);
    await settle();
    assert.deepEqual(uploads(ctx), [], 'billedet fra den afviste formular er slettet igen');

    // Et billede, der allerede er gemt, kan heller ikke stå uden beskrivelse
    const guide = await create(ctx, { image_alt: 'En krans på en dør' }, [['image', 'krans.png']]);
    const again = await rejected(ctx, `/admin/inspiration/${guide.id}`, { image_alt: '' });
    assertFieldError(again.text, 'image_alt', 'image_alt', 'Beskriv kort, hvad billedet viser.');
    assert.equal(guideById(db, guide.id).image_alt, 'En krans på en dør');
    // Uden billede kræves ingen beskrivelse
    const plainGuide = await create(ctx, { title: 'Uden billede' });
    assert.equal(plainGuide.image_url, '');
  });

  test('tegningens beskrivelse hører til tegningen: et eget billede skal have sin egen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = guideBySlug(db, PAASKE);
    const url = `/admin/inspiration/${before.id}`;
    const res = await rejected(ctx, url, {}, [['image', 'eget-foto.png']]);
    assertFieldError(res.text, 'image_alt', 'image_alt', 'Beskrivelsen hører til tegningen. Skriv, hvad dit eget billede viser.');
    assert.deepEqual(guideBySlug(db, PAASKE), before);
    await settle();
    assert.deepEqual(uploads(ctx), []);

    await saved(ctx, url, { image_alt: 'Vores foto af otte pyntede borde i forsamlingshuset' }, [['image', 'eget-foto.png']]);
    const after = guideBySlug(db, PAASKE);
    assert.match(after.image_url, /^\/uploads\//);
    assert.equal(after.image_alt, 'Vores foto af otte pyntede borde i forsamlingshuset');
    // Vores eget foto er ikke inspiration, og tegningen ligger der stadig (andre sider bruger den)
    assert.deepEqual(marked(db), []);
    const figure = figureOf(await publicPage(ctx, PAASKE));
    assert.ok(figure.includes(`src="${after.image_url}"`));
    assert.ok(!/Inspiration/.test(plain(figure)));
    await settle();
    assert.ok(fs.existsSync(path.join(SEED_DIR, 'paaske-indgang.svg')), 'tegningen må aldrig slettes');
    await ctx.agent.get('/img/seed/paaske-indgang.svg').expect(200);
  });

  test('et nyt billede erstatter det gamle, og den gamle fil slettes – sammen med dens mærke', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const guide = await create(ctx, { image_alt: 'Første billede', image_inspiration: '1' }, [['image', 'et.png']]);
    const url = `/admin/inspiration/${guide.id}`;
    const first = guide.image_url;

    // Nyt billede uden flueben: det arver ikke mærket
    await saved(ctx, url, { image_alt: 'Andet billede', image_inspiration: null }, [['image', 'to.png']]);
    const second = guideById(db, guide.id).image_url;
    assert.notEqual(second, first);
    assert.equal(guideById(db, guide.id).image_alt, 'Andet billede');
    assert.deepEqual(marked(db), []);
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(second)], 'kun det nye billede ligger i mappen');
    await agent.get(first).expect(404);
    await agent.get(second).expect(200);

    // Nyt billede med flueben: mærket gælder det nye billede
    await saved(ctx, url, { image_inspiration: '1' }, [['image', 'tre.png']]);
    const third = guideById(db, guide.id).image_url;
    assert.deepEqual(marked(db), [third]);
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(third)]);

    // Sendes to filer, gemmes kun den første – og filer under andre feltnavne slettes igen
    await saved(ctx, url, {}, [['image', 'fire.png'], ['image', 'fem.png'], ['images', 'forkert-felt.png']]);
    const fourth = guideById(db, guide.id).image_url;
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(fourth)]);
  });

  test('billedet kan fjernes: filen slettes, og guiden vises uden billede', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const guide = await create(ctx, { image_alt: 'Et billede', image_inspiration: '1' }, [['image', 'et.png']]);
    const url = `/admin/inspiration/${guide.id}`;
    assert.ok(formHtml((await agent.get(url).expect(200)).text, url).includes('name="remove_image"'));
    await saved(ctx, url, { remove_image: '1' });
    const after = guideById(db, guide.id);
    assert.equal(after.image_url, '');
    assert.equal(after.image_alt, '', 'beskrivelsen følger billedet væk');
    assert.deepEqual(marked(db), []);
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.equal(figureOf(await publicPage(ctx, guide.slug)), null);
    // Uden billede er der intet at fjerne
    assert.ok(!formHtml((await agent.get(url).expect(200)).text, url).includes('name="remove_image"'));

    // En tegning kan også tages af guiden – men filen bliver liggende
    const seedUrl = editUrl(db, HARE);
    await saved(ctx, seedUrl, { remove_image: '1' });
    assert.equal(guideBySlug(db, HARE).image_url, '');
    await settle();
    assert.ok(fs.existsSync(path.join(SEED_DIR, 'paaskehare.svg')));
    assert.equal(figureOf(await publicPage(ctx, HARE)), null);

    // Vælges et nyt billede samtidig med »Fjern«, er det det nye, der gælder
    const both = await create(ctx, { title: 'Fjern og nyt', image_alt: 'Gammelt' }, [['image', 'gammelt.png']]);
    await saved(ctx, `/admin/inspiration/${both.id}`, { remove_image: '1', image_alt: 'Nyt' }, [['image', 'nyt.png']]);
    const now = guideById(db, both.id);
    assert.match(now.image_url, /^\/uploads\//);
    assert.notEqual(now.image_url, both.image_url);
    assert.equal(now.image_alt, 'Nyt');
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(now.image_url)]);
  });

  test('en afvist formular sletter det uploadede billede og bevarer det, der blev skrevet', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    // En guide, der allerede har sit eget billede
    const guide = await create(ctx, { image_alt: 'Det gemte billede' }, [['image', 'gemt.png']]);
    const url = `/admin/inspiration/${guide.id}`;
    const res = await rejected(ctx, url, {
      title: '', summary: 'Ny intro', steps: 'Nyt trin\nNy tekst', image_alt: 'Det nye billede', image_inspiration: '1', sort: '9',
    }, [['image', 'nyt.png']]);
    assertFieldError(res.text, 'title', 'title', 'Guiden skal have en titel.');
    // Ved filfeltet står, at billedet skal vælges igen – men det er titlen, der får fokus
    assert.equal(errorText(res.text, 'files'), 'Billedet blev ikke gemt – vælg det igen.');
    assert.ok((attr(fieldTag(res.text, 'image'), 'aria-describedby') || '').split(' ').includes('files-fejl'));
    assert.ok(cut(res.text, '<div class="error-summary"', '</div>').includes('href="#image"'));
    assert.deepEqual(focused(res.text), ['title']);
    // Det skrevne står i felterne
    const fields = formFields(res.text, url);
    assert.equal(valueOf(fields, 'summary'), 'Ny intro');
    assert.equal(valueOf(fields, 'steps'), 'Nyt trin\nNy tekst');
    assert.equal(valueOf(fields, 'image_alt'), 'Det nye billede');
    assert.equal(valueOf(fields, 'image_inspiration'), '1');
    assert.equal(valueOf(fields, 'sort'), '9');
    // Intet er gemt, det gemte billede vises stadig, og kun det ligger i mappen
    assert.deepEqual(guideById(db, guide.id), guide);
    assert.deepEqual(marked(db), []);
    assert.ok(mainOf(res.text).includes(`src="${guide.image_url}"`));
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(guide.image_url)]);

    // En afvist ny guide efterlader heller ingenting
    await rejected(ctx, NEW, { title: 'Uden trin', steps: '', image_alt: 'Billede' }, [['image', 'nyt.png']]);
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(guide.image_url)]);
    assert.equal(guideCount(db), 4);
  });

  // Før blev en fil af forkert type smidt væk uden et ord, og guiden blev gemt uden billede – på en guide med et billede landede
  // den nye beskrivelse endda på det gamle billede. Nu afvises formularen med fejlen ved feltet, som på erhvervssidens pladser.
  const WRONG_TYPE = 'Filen er ikke et billede, vi kan vise. Vælg en JPG-, PNG- eller WebP-fil.';

  test('en fil, der ikke er et billede, afvises ved feltet – en ny guide oprettes ikke', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const n = guideCount(db);
    for (const type of ['text/html', 'image/svg+xml', 'application/pdf', 'image/heic', 'constructor']) {
      const res = await rejected(ctx, NEW, { title: `Fil af typen ${type}`, steps: STEPS, image_alt: 'Otte borde med lanterner' }, [['image', 'fil.png', type]]);
      assertFieldError(res.text, 'image', 'files', WRONG_TYPE);
      // Det skrevne står der stadig
      assert.equal(valueOf(formFields(res.text, NEW), 'title'), `Fil af typen ${type}`);
      assert.equal(valueOf(formFields(res.text, NEW), 'image_alt'), 'Otte borde med lanterner');
    }
    assert.equal(guideCount(db), n);
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.deepEqual(marked(db), []);
  });

  test('på en guide med billede: billedet og beskrivelsen er urørte, når filen ikke er et billede', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const url = editUrl(db, PAASKE);
    const before = guideBySlug(db, PAASKE);
    const res = await rejected(ctx, url, { image_alt: 'Vores eget foto: otte runde borde i Roskilde Kongrescenter' }, [['image', 'IMG_0412.HEIC', 'image/heic']]);
    assertFieldError(res.text, 'image', 'files', WRONG_TYPE);
    assert.deepEqual(guideBySlug(db, PAASKE), before);
    // Den offentlige side beskriver stadig tegningen – ikke et foto, der aldrig blev lagt op
    const side = (await ctx.agent.get(`/inspiration/${PAASKE}`).expect(200)).text;
    assert.doesNotMatch(side, /Vores eget foto/);
  });

  test('en html- eller svg-fil, der er omdøbt til .png, afvises også – filens første bytes afgør det', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const n = guideCount(db);
    for (const [filename, bytes] of [['side.png', '<!DOCTYPE html><p>Hej</p>'], ['tegning.png', '<svg xmlns="http://www.w3.org/2000/svg"/>']]) {
      const page = await ctx.agent.get(NEW).expect(200);
      let req = ctx.agent.post(NEW);
      for (const [name, value] of withFields(formFields(page.text, NEW), { title: 'Forklædt fil', steps: STEPS, image_alt: 'Et billede' })) req = req.field(name, String(value));
      const res = await req.attach('image', Buffer.from(bytes), { filename, contentType: 'image/png' });
      assert.equal(res.status, 422, filename);
      assertFieldError(res.text, 'image', 'files', WRONG_TYPE);
    }
    assert.equal(guideCount(db), n);
    await settle();
    assert.deepEqual(uploads(ctx), []);
  });

  test('en ukendt guide kan ikke gemmes – og filen fra forsøget bliver ikke liggende', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const page = await agent.get(NEW).expect(200);
    const fields = withFields(formFields(page.text, NEW), { title: 'Findes ikke', steps: STEPS, image_alt: 'Billede' });
    for (const url of ['/admin/inspiration/99999', '/admin/inspiration/abc']) {
      const res = await post(agent, url, fields, [['image', 'billede.png']]);
      assert.equal(res.status, 404, url);
    }
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.equal(guideCount(db), 3);
  });
});

// ---------- Slet ----------

describe('admin: inspiration – slet', () => {
  test('der spørges først – på en side, der virker uden JavaScript', async () => {
    const { agent, db } = await adminSetup();
    const guide = guideBySlug(db, PAASKE);
    const url = `/admin/inspiration/${guide.id}`;
    // Fra formularen går et almindeligt link til spørgsmålet – der er ingen knap, der sletter med det samme
    const form = await agent.get(url).expect(200);
    assert.ok(hrefs(mainOf(form.text)).includes(`${url}/slet`));
    assert.ok(!mainOf(form.text).includes(`action="${url}/slet"`));

    const res = await agent.get(`${url}/slet`).expect(200);
    const main = mainOf(res.text);
    assert.match(res.text, /<title>Slet guide – Administration – Pyntvognen<\/title>/);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assert.match(main, /<h1>Vil du slette guiden\?<\/h1>/);
    assert.ok(plain(main).includes(PAASKE_TITEL));
    assert.match(plain(main), /Guiden forsvinder fra hjemmesiden og kan ikke hentes frem igen\./);
    assert.ok(plain(main).includes(`Pakken »${packageRow(db, 'paaskehaven').name}« bliver ikke slettet.`));
    assert.ok(!/billede slettes/.test(plain(main)), 'en tegning slettes ikke – så det loves heller ikke');
    // Ja er en formular med POST og token; nej er et link tilbage
    const confirm = formHtml(main, `${url}/slet`);
    assert.equal(attr(openTag(confirm), 'method'), 'post');
    assert.match(confirm, /<input type="hidden" name="_csrf" value="[^"]+">/);
    assert.match(confirm, /<button class="btn btn-danger" type="submit">Ja, slet guiden<\/button>/);
    assert.match(main, new RegExp(`<a class="btn btn-ghost" href="${url}">Nej, behold guiden</a>`));
    assert.ok(!/<script|\son\w+="/.test(main));
    // At se spørgsmålet sletter ingenting
    assert.ok(guideById(db, guide.id));
  });

  test('uden bekræftelsen fra siden med spørgsmålet slettes intet', async () => {
    const { agent, db } = await adminSetup();
    const guide = guideBySlug(db, CAFE);
    const url = `/admin/inspiration/${guide.id}/slet`;
    const _csrf = await csrfOf(agent, url);
    for (const body of [{ _csrf }, { _csrf, bekraeft: '0' }, { _csrf, bekraeft: 'ja' }]) {
      const res = await agent.post(url).type('form').send(body);
      assert.equal(res.status, 303);
      assert.equal(res.headers.location, url, 'tilbage til spørgsmålet');
    }
    assert.deepEqual(guideById(db, guide.id), guide);
    await agent.get(`/inspiration/${CAFE}`).expect(200);
  });

  test('»Ja, slet guiden« sletter guiden – pakken, produktet og tegningen består', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const guide = guideBySlug(db, PAASKE);
    const url = `/admin/inspiration/${guide.id}/slet`;
    const page = await agent.get(url).expect(200);
    const res = await agent.post(url).type('form').send(new URLSearchParams(formFields(page.text, url)).toString());
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, LIST);
    assert.equal(guideById(db, guide.id), undefined);
    assert.equal(guideCount(db), 2);
    const list = await agent.get(LIST).expect(200);
    assert.ok(list.text.includes(`<div class="flash flash-success" role="status">Guiden »${PAASKE_TITEL}« er slettet.</div>`));
    assert.equal(listRows(list.text).length, 2);
    // Væk fra hjemmesiden
    await agent.get(`/inspiration/${PAASKE}`).expect(404);
    for (const place of ['/inspiration', '/']) assert.ok(!(await agent.get(place).expect(200)).text.includes(`/inspiration/${PAASKE}`), place);
    // Pakken findes stadig, og tegningen ligger der stadig
    assert.ok(packageRow(db, 'paaskehaven'));
    await agent.get('/opsaetninger/paaskehaven').expect(200);
    await settle();
    assert.ok(fs.existsSync(path.join(SEED_DIR, 'paaske-indgang.svg')), 'tegningen må aldrig slettes');
    // Formularen og spørgsmålet findes ikke længere
    await agent.get(`/admin/inspiration/${guide.id}`).expect(404);
    await agent.get(url).expect(404);
    const again = await agent.post(url).type('form').send({ _csrf: await csrfOf(agent, LIST), bekraeft: '1' });
    assert.equal(again.status, 404);
  });

  test('guidens eget billede slettes fra disken sammen med guiden – og dets mærke ryddes væk', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const product = productRow(db, 'kaempe-paaskeaeg');
    const guide = await create(ctx, { image_alt: 'Et billede', image_inspiration: '1', product_id: product.id }, [['image', 'et.png']]);
    const other = await create(ctx, { title: 'En anden guide', image_alt: 'Et andet billede', image_inspiration: '1' }, [['image', 'andet.png']]);
    assert.equal(marked(db).length, 2);
    const url = `/admin/inspiration/${guide.id}/slet`;
    const page = await agent.get(url).expect(200);
    assert.match(plain(mainOf(page.text)), /Guidens billede slettes også\./);
    assert.ok(plain(mainOf(page.text)).includes(`Produktet »${product.name}« bliver ikke slettet.`));
    await agent.post(url).type('form').send(new URLSearchParams(formFields(page.text, url)).toString()).expect(302);
    assert.equal(guideById(db, guide.id), undefined);
    assert.deepEqual(marked(db), [other.image_url], 'kun den slettede guides mærke er væk');
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(other.image_url)], 'den anden guides billede ligger der stadig');
    await agent.get(guide.image_url).expect(404);
    assert.ok(productRow(db, 'kaempe-paaskeaeg'));
  });
});

// ---------- Forfalskede formularer ----------

describe('admin: inspiration – når guidens opsætning slettes', () => {
  test('beskeden efter sletningen nævner guiden, der nu står uden opsætning', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const pkg = packageRow(db, 'cafe-indgang-foraar');
    const _csrf = await csrfOf(agent, `/admin/pakker/${pkg.id}`);
    await agent.post(`/admin/pakker/${pkg.id}/slet`).type('form').send({ _csrf }).expect(302);
    assert.equal(guideBySlug(db, CAFE).package_id, null);
    const list = (await agent.get('/admin/pakker').expect(200)).text;
    assert.match(plain(list), /Opsætningen er slettet\. Tidligere forespørgsler med den er ikke berørt\. Guiden »Sådan får caféens indgang fire udtryk på et år« var knyttet til den og står nu uden opsætning – vælg en ny under Inspiration\./);
    // En opsætning uden guide giver den sædvanlige besked
    const other = packageRow(db, 'sommerfest-lille-have');
    await agent.post(`/admin/pakker/${other.id}/slet`).type('form').send({ _csrf: await csrfOf(agent, `/admin/pakker/${other.id}`) }).expect(302);
    assert.doesNotMatch(plain((await agent.get('/admin/pakker').expect(200)).text), /Guiden/);
  });
});

describe('admin: inspiration – formularer uden gyldigt token', () => {
  test('gem og slet afvises med 403, intet ændres, og ingen filer bliver liggende', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const guide = guideBySlug(db, PAASKE);
    const before = allGuides(db);
    for (const url of [NEW, `/admin/inspiration/${guide.id}`]) {
      const page = await agent.get(url).expect(200);
      const fields = withFields(formFields(page.text, url), { title: 'Forfalsket', steps: STEPS, image_alt: 'Et billede' });
      for (const token of ['forkert', '', null]) {
        const res = await post(agent, url, withFields(fields, { _csrf: token }), [['image', 'billede.png']]);
        assert.equal(res.status, 403, `${url} med token ${token}`);
        assert.match(res.text, /Siden er udløbet/);
      }
    }
    const slet = `/admin/inspiration/${guide.id}/slet`;
    for (const body of [{ bekraeft: '1' }, { bekraeft: '1', _csrf: 'forkert' }]) {
      const res = await agent.post(slet).type('form').send(body);
      assert.equal(res.status, 403);
      assert.match(res.text, /Siden er udløbet/);
    }
    await settle();
    assert.deepEqual(allGuides(db), before);
    assert.deepEqual(uploads(ctx), []);
  });
});

// ---------- Tekst, der ligner html ----------

describe('admin: inspiration – html i teksten', () => {
  test('html i titel, intro, trin og billedbeskrivelse vises som tekst – på hjemmesiden og i administrationen', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const title = '<script>alert(1)</script> & "citat"';
    const summary = '<b>fed</b> intro & <img src=x onerror=alert(2)>';
    const steps = '<img src=x onerror=alert(3)>\n<i>skrå</i> tekst & mere\n\n</li></ol><h1>Overtaget</h1>\n"><script>alert(4)</script>';
    const alt = '"><script>alert(5)</script>';
    const guide = await create(ctx, { title, summary, steps, image_alt: alt, slug: 'html-i-teksten' }, [['image', 'billede.png']]);
    assert.equal(guide.title, title, 'teksten gemmes, som den er skrevet');
    assert.equal(guide.steps, steps);

    const dangerous = /<script>alert|<img src=x|<b>fed|<i>skrå|<h1>Overtaget/;
    const pages = ['/inspiration/html-i-teksten', '/inspiration', LIST, `/admin/inspiration/${guide.id}`, `/admin/inspiration/${guide.id}/slet`, '/soeg?q=citat'];
    for (const url of pages) {
      const res = await agent.get(url).expect(200);
      assert.ok(!dangerous.test(res.text), `${url}: html fra guiden må ikke stå som html`);
      assert.ok(res.text.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &#34;citat&#34;'), `${url}: titlen står som tekst`);
    }
    // Den offentlige side: præcis én h1, trinene som tekst og beskrivelsen inde i alt
    const page = await agent.get('/inspiration/html-i-teksten').expect(200);
    const main = mainOf(page.text);
    assert.equal(count(page.text, /<h1[\s>]/g), 1);
    assert.deepEqual(publicSteps(main), [
      { heading: '<img src=x onerror=alert(3)>', text: '<i>skrå</i> tekst & mere' },
      { heading: '</li></ol><h1>Overtaget</h1>', text: '"><script>alert(4)</script>' },
    ]);
    assert.ok(main.includes('alt="&#34;&gt;&lt;script&gt;alert(5)&lt;/script&gt;"'));
    assert.ok(page.text.includes('<meta name="description" content="&lt;b&gt;fed&lt;/b&gt; intro &amp; &lt;img src=x onerror=alert(2)&gt;">'));
    // Formularen kan gemmes igen uden at ændre teksten
    await saved(ctx, `/admin/inspiration/${guide.id}`);
    assert.deepEqual(guideById(db, guide.id), guide);
  });
});

// ---------- »Se guiden« på pakkesiden ----------

describe('admin: inspiration – guiden til en pakke eller et produkt (catalog.guideFor)', () => {
  test('en guide, der er knyttet til en pakke, findes kun som pakkens guide, når den er synlig', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const pkg = packageRow(db, 'sommerfest-lille-have');
    assert.equal(catalog.guideFor(db, { packageId: pkg.id }), null, 'pakken har ingen guide endnu');

    const guide = await create(ctx, { title: 'Sådan hænger du lyskæden op i haven', package_id: pkg.id });
    const url = `/admin/inspiration/${guide.id}`;
    const found = catalog.guideFor(db, { packageId: pkg.id });
    assert.equal(found.id, guide.id);
    assert.equal(found.title, 'Sådan hænger du lyskæden op i haven');
    assert.equal(found.url, `/inspiration/${guide.slug}`);
    await ctx.agent.get(found.url).expect(200);

    // Skjult: pakken har ingen guide
    await saved(ctx, url, { active: null });
    assert.equal(catalog.guideFor(db, { packageId: pkg.id }), null);
    // Synlig igen
    await saved(ctx, url, { active: '1' });
    assert.equal(catalog.guideFor(db, { packageId: pkg.id }).id, guide.id);
    // Flyttet til et produkt: pakken har ingen guide, men det har produktet
    const product = productRow(db, 'kaempe-paaskeaeg');
    await saved(ctx, url, { package_id: '', product_id: product.id });
    assert.equal(catalog.guideFor(db, { packageId: pkg.id }), null);
    assert.equal(catalog.guideFor(db, { productId: product.id }).id, guide.id);
    // Slettet: ingen af dem har en guide
    const slet = `${url}/slet`;
    const page = await ctx.agent.get(slet).expect(200);
    await ctx.agent.post(slet).type('form').send(new URLSearchParams(formFields(page.text, slet)).toString()).expect(302);
    assert.equal(catalog.guideFor(db, { productId: product.id }), null);
  });

  test('har en pakke flere guides, er det den første synlige i rækkefølgen, der er pakkens guide', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const pkg = packageRow(db, 'paaskehaven');
    const seed = guideBySlug(db, PAASKE);
    assert.equal(catalog.guideFor(db, { packageId: pkg.id }).id, seed.id);
    const first = await create(ctx, { title: 'En guide, der skal stå først', package_id: pkg.id, sort: '-10' });
    assert.equal(catalog.guideFor(db, { packageId: pkg.id }).id, first.id);
    await saved(ctx, `/admin/inspiration/${first.id}`, { active: null });
    assert.equal(catalog.guideFor(db, { packageId: pkg.id }).id, seed.id);
  });
});

// ---------- Siderne som helhed ----------

describe('admin: inspiration – siderne som helhed', () => {
  // Ordvalget fra designbeskrivelsens afsnit 8.6 – og det, ingen side må indeholde (afsnit 12).
  const FORBIDDEN = [/\bkurv/i, /\bbestil/i, /\bkøb/i, /lejeforespørgsel/i, /mest populære/i, /12 34 56 78/, /hej@lysogloejer\.dk/, /\bundefined\b/, /\bNaN\b/];

  test('ingen inline scripts, inline styles eller hændelser – og ingen forbudte ord', async () => {
    const ctx = await adminSetup();
    const { agent, db } = ctx;
    const guide = await create(ctx, { image_alt: 'Et billede', active: null }, [['image', 'et.png']]);
    const error = await rejected(ctx, NEW, { title: '', steps: '' });
    const pages = [
      [LIST, (await agent.get(LIST).expect(200)).text],
      [NEW, (await agent.get(NEW).expect(200)).text],
      ['formularen med en tegning', (await agent.get(editUrl(db, PAASKE)).expect(200)).text],
      ['formularen med eget billede (skjult guide)', (await agent.get(`/admin/inspiration/${guide.id}`).expect(200)).text],
      ['spørgsmålet før sletning', (await agent.get(`/admin/inspiration/${guide.id}/slet`).expect(200)).text],
      ['formularen med fejl', error.text],
    ];
    for (const [name, html] of pages) {
      const main = mainOf(html);
      assert.ok(!/<script/.test(main), `${name}: inline script`);
      assert.ok(!/\sstyle="/.test(main), `${name}: inline style`);
      assert.ok(!/\son[a-z]+="/.test(main), `${name}: hændelse i html'en`);
      assert.equal(count(html, /<h1[\s>]/g), 1, `${name}: én h1`);
      assert.match(html, /<title>[^<]+ – Administration – Pyntvognen<\/title>/, name);
      // Felternes tekst (titler, trin) er guidens egen – ordvalget gælder det, siden selv skriver
      const own = plain(main.replace(/<textarea[\s\S]*?<\/textarea>/g, '').replace(/<option[\s\S]*?<\/option>/g, ''));
      for (const word of FORBIDDEN) assert.ok(!word.test(own), `${name}: ${word}`);
      // Billeder i administrationen er pynt ved siden af navnet
      for (const [img] of main.matchAll(/<img\b[^>]*>/g)) assert.equal(attr(img, 'alt'), '', `${name}: ${img}`);
      // Alle interne links fører et sted hen
      for (const href of new Set(hrefs(main).filter((h) => h.startsWith('/')))) {
        const res = await agent.get(href);
        assert.equal(res.status, 200, `${name}: linket ${href}`);
      }
    }
  });

  test('hvert felt i formularen har sit eget navn for skærmlæsere', async () => {
    const { agent, db } = await adminSetup();
    for (const url of [NEW, editUrl(db, PAASKE)]) {
      const html = (await agent.get(url).expect(200)).text;
      const form = formHtml(html, url);
      const names = [];
      for (const m of form.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
        const tag = m[0];
        if (attr(tag, 'type') === 'hidden') continue;
        const id = attr(tag, 'id');
        const labelFor = id ? form.match(new RegExp(`<label\\b[^>]*\\sfor="${id}"[^>]*>([\\s\\S]*?)</label>`)) : null;
        const open = form.lastIndexOf('<label', m.index);
        const wrapped = open > form.lastIndexOf('</label>', m.index) ? plain(form.slice(form.indexOf('>', open) + 1, form.indexOf('</label>', m.index))) : '';
        names.push(labelFor ? plain(labelFor[1]) : wrapped);
      }
      assert.ok(names.every(Boolean), `${url}: et felt mangler navn`);
      assert.equal(new Set(names).size, names.length, `${url}: to felter deler navn: ${names.join(' | ')}`);
    }
  });

  test('prøver produktets id ikke at være en pakke: felterne blandes ikke sammen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    // Et produkt-id i pakkefeltet er kun gyldigt, hvis der findes en pakke med det id – og så er det pakken, der gemmes
    const product = productRow(db, 'paaskehare-120-cm');
    const guide = await create(ctx, { product_id: product.id });
    assert.equal(guide.product_id, productId(db, 'paaskehare-120-cm'));
    assert.equal(guide.package_id, null);
  });
});
