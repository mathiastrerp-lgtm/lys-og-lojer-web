'use strict';
// Administration af den nye datamodel: opsætninger, produkter, anledninger, forside og indstillinger.
// Alt går gennem HTTP som en admin, der er logget ind. Formularerne læses fra siden og sendes, som en browser ville gøre det.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

const { setup, csrfOf, productId, sendInquiry } = require('./helpers');
const catalog = require('../src/catalog');
const { siteSettings, SETTING_DEFAULTS } = require('../src/mail');

// Et billede begynder med sin filsignatur – administrationen tjekker filens første bytes (her PNG).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const INSPIRATION = 'Mærk som inspiration (ikke vores eget foto af opsætningen)';
const PLADSHOLDERE = ['12 34 56 78', 'hej@lysogloejer.dk'];

// ---------- Hjælpere ----------

async function adminSetup() {
  const ctx = setup();
  const _csrf = await csrfOf(ctx.agent, '/admin/login');
  await ctx.agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
  ctx.uploadDir = path.join(ctx.app.locals.uploadDir);
  return ctx;
}

// Bord-tilvalget (»To ekstra …« med ekstra borde) bruges ikke af sæsonpynten i kataloget, men maskineriet findes stadig.
// Testene lægger derfor selv en opsætning til otte borde ind: bordlanterner på hvert bord og et skilt ved indgangen,
// med jul som primær anledning og butik og erhverv som den anden. Svar: opsætningens id.
function bordpakke(db) {
  const vare = (slug, name, price, quantity) => db.run(
    `INSERT INTO products (slug, name, summary, placement, price, included_days, extra_day_price, deposit, dimensions, quantity, sort)
     VALUES (:slug, :name, :name, 'begge', :price, 0, 0, 0, 'Højde 30 cm', :quantity, 90)`,
    { slug, name, price, quantity }).lastInsertRowid;
  const lanterner = vare('bordlanterner', 'Bordlanterner til ét bord', 110, 30);
  const skilt = vare('skilt-paa-staffeli', 'Skilt på staffeli', 295, 4);
  const occ = (slug) => db.get('SELECT id FROM occasions WHERE slug = :slug', { slug }).id;
  const pakke = db.run(
    `INSERT INTO packages (slug, name, summary, price, included_days, extra_day_price, deposit, occasion_id, tables, keywords, image_alt, sort)
     VALUES ('lille-bordpakke', 'Lille bordpakke til otte borde', 'Bordlanterner til otte borde og et skilt ved indgangen.', 995, 0, 0, 0, :jul, 8,
             'bordpynt, pynt til otte borde, julefrokost i firmaet', 'Otte dækkede borde med en lanterne på hvert bord og et skilt ved døren', 90)`,
    { jul: occ('jul') }).lastInsertRowid;
  db.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:pakke, :jul), (:pakke, :erhverv)', { pakke, jul: occ('jul'), erhverv: occ('erhverv') });
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pakke, :lanterner, 8), (:pakke, :skilt, 1)', { pakke, lanterner, skilt });
  db.run(`INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
          VALUES (:pakke, :lanterner, 'To ekstra bordlanterner', 0, 2, 2, 4), (:pakke, :lyskaede, 'Tilføj lyskæde over bordene', 1, 1, 0, 1)`,
  { pakke, lanterner, lyskaede: db.get("SELECT id FROM products WHERE slug = 'lyskaede-20-m'").id });
  return pakke;
}

const occasionId = (db, slug) => db.get('SELECT id FROM occasions WHERE slug = :slug', { slug }).id;
const packageId = (db, slug) => db.get('SELECT id FROM packages WHERE slug = :slug', { slug }).id;
const stored = (db, key) => db.get('SELECT value FROM settings WHERE key = :key', { key });
const marked = (db) => db.all('SELECT url FROM inspiration_images ORDER BY url').map((r) => r.url);

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? unescape(m[1]) : null;
};
const hasAttr = (tag, name) => new RegExp(`\\s${name}(?=[\\s>=])`).test(tag);
const openTag = (html) => html.slice(0, html.indexOf('>') + 1);

// Den formular på siden, der sender til adressen.
function formHtml(html, action) {
  const start = html.search(new RegExp(`<form\\b[^>]*\\saction="${action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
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

// Erstatter felter: { navn: værdi }, { navn: [flere] } eller { navn: null } (feltet sendes ikke).
function withFields(fields, changes) {
  const out = fields.filter(([name]) => !(name in changes));
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) continue;
    for (const one of [].concat(value)) out.push([name, String(one)]);
  }
  return out;
}

const valueOf = (fields, name) => (fields.find(([n]) => n === name) || [])[1];
const valuesOf = (fields, name) => fields.filter(([n]) => n === name).map(([, v]) => v);

// Sender som formularen med filer (multipart).
function post(agent, url, fields, files = []) {
  let req = agent.post(url);
  for (const [name, value] of fields) req = req.field(name, String(value));
  for (const [name, filename] of files) req = req.attach(name, PNG, { filename, contentType: 'image/png' });
  return req;
}

// Sender som en almindelig formular uden filer.
const postForm = (agent, url, fields) => agent.post(url).type('form').send(new URLSearchParams(fields).toString());

// Henter formularen, retter felterne og sender den – som en admin, der ændrer noget og trykker Gem. Giver svaret tilbage.
async function save(ctx, url, changes = {}, files = []) {
  const page = await ctx.agent.get(url).expect(200);
  const res = await post(ctx.agent, url, withFields(formFields(page.text, url), changes), files);
  return res;
}

// Som save(), men kræver, at der blev gemt (svaret sender videre).
async function saved(ctx, url, changes = {}, files = []) {
  const res = await save(ctx, url, changes, files);
  assert.equal(res.status, 302, `${url} blev ikke gemt`);
  return res;
}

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

// Feltets navn, som en skærmlæser siger det: aria-label, ellers <label for>, ellers den omsluttende <label>.
const plain = (html) => unescape(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
function accessibleNames(html, action) {
  const form = formHtml(html, action);
  const names = [];
  for (const m of form.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0];
    const type = attr(tag, 'type');
    if (type === 'hidden' || type === 'submit') continue;
    const id = attr(tag, 'id');
    const labelFor = id ? form.match(new RegExp(`<label\\b[^>]*\\sfor="${id}"[^>]*>([\\s\\S]*?)</label>`)) : null;
    const open = form.lastIndexOf('<label', m.index);
    const wrapped = open > form.lastIndexOf('</label>', m.index) ? plain(form.slice(form.indexOf('>', open) + 1, form.indexOf('</label>', m.index))) : '';
    const visible = labelFor ? plain(labelFor[1]) : wrapped;
    names.push({ name: attr(tag, 'aria-label') ?? visible, visible, field: attr(tag, 'name') });
  }
  return names;
}
// Felter, der deler navn med et andet felt i samme formular.
function sharedNames(html, action) {
  const names = accessibleNames(html, action);
  const count = new Map();
  for (const { name } of names) count.set(name, (count.get(name) || 0) + 1);
  return names.filter(({ name }) => !name || count.get(name) > 1).map(({ name, field }) => `${field}: ${name}`);
}
// Felter, hvis navn ikke rummer den tekst, der står ved feltet (så tale-styring kan finde feltet på det, der ses).
const hiddenLabels = (html, action) => accessibleNames(html, action).filter(({ name, visible }) => !name.includes(visible)).map(({ name, field }) => `${field}: ${name}`);

const packageState = (db, id) => ({
  row: db.get('SELECT * FROM packages WHERE id = :id', { id }),
  items: db.all('SELECT product_id, quantity FROM package_items WHERE package_id = :id ORDER BY product_id', { id }),
  // Rækkefølgen af tilvalg skal også være den samme
  addons: db.all('SELECT product_id, label, quantity, adds_tables, max_count FROM package_addons WHERE package_id = :id ORDER BY sort, product_id', { id }),
  occasions: db.all('SELECT occasion_id FROM package_occasions WHERE package_id = :id ORDER BY occasion_id', { id }).map((r) => r.occasion_id),
});

const productState = (db, id) => ({
  row: db.get('SELECT * FROM products WHERE id = :id', { id }),
  occasions: db.all('SELECT occasion_id FROM product_occasions WHERE product_id = :id ORDER BY occasion_id', { id }).map((r) => r.occasion_id),
  images: db.all('SELECT id, url, alt, sort FROM product_images WHERE product_id = :id ORDER BY id', { id }),
});

const addonRows = (db, id) => db.all(
  `SELECT p.slug, pa.label, pa.quantity, pa.adds_tables, pa.max_count FROM package_addons pa JOIN products p ON p.id = pa.product_id
   WHERE pa.package_id = :id ORDER BY pa.sort, pa.product_id`, { id },
).map((a) => [a.slug, a.label, a.quantity, a.adds_tables, a.max_count]);

const packageOccasions = (db, id) => db.all(
  'SELECT o.slug FROM package_occasions po JOIN occasions o ON o.id = po.occasion_id WHERE po.package_id = :id ORDER BY o.slug', { id },
).map((o) => o.slug);

const primarySlug = (db, id) => {
  const row = db.get('SELECT o.slug FROM packages pk LEFT JOIN occasions o ON o.id = pk.occasion_id WHERE pk.id = :id', { id });
  return row.slug;
};

// ---------- Opsætninger ----------

describe('admin: opsætninger', () => {
  test('formularen viser de nye felter med de gemte værdier, og alle felter har en etiket', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = bordpakke(db);
    const url = `/admin/pakker/${id}`;
    const page = await agent.get(url).expect(200);
    for (const text of ['Primær anledning', 'Antal borde', 'Søgeord', 'Billedbeskrivelse', INSPIRATION, 'Antal pr. valg', 'Dækker ekstra borde', 'Kan vælges op til']) {
      assert.ok(page.text.includes(text), `mangler »${text}«`);
    }
    assert.match(page.text, /0 betyder »Pris efter aftale«/);
    assert.match(page.text, /0 betyder »Lejeperiode efter aftale«/);
    assert.deepEqual(unlabelled(page.text, url), []);

    const fields = formFields(page.text, url);
    assert.equal(valueOf(fields, 'tables'), '8');
    assert.match(valueOf(fields, 'keywords'), /pynt til otte borde/);
    assert.equal(valueOf(fields, 'image_alt'), db.get('SELECT image_alt FROM packages WHERE id = :id', { id }).image_alt);
    assert.ok(valueOf(fields, 'image_alt').length > 10);
    assert.equal(valueOf(fields, 'price'), '995');
    assert.equal(valueOf(fields, 'included_days'), '0');
    assert.equal(valueOf(fields, 'occasion_id'), String(occasionId(db, 'jul')));
    assert.deepEqual(valuesOf(fields, 'occasions').sort(), [occasionId(db, 'erhverv'), occasionId(db, 'jul')].map(String).sort());

    const bd = productId(db, 'bordlanterner');
    const lk = productId(db, 'lyskaede-20-m');
    assert.equal(valueOf(fields, `addon_${bd}`), '1');
    assert.deepEqual(['label', 'qty', 'tables', 'max'].map((k) => valueOf(fields, `addon_${k}_${bd}`)), ['To ekstra bordlanterner', '2', '2', '4']);
    assert.equal(valueOf(fields, `addon_${lk}`), '1');
    assert.deepEqual(['qty', 'tables', 'max'].map((k) => valueOf(fields, `addon_${k}_${lk}`)), ['1', '0', '1']);
    // Et produkt, der ikke er tilvalg, er ikke krydset af og viser de neutrale tal
    const vs = productId(db, 'skilt-paa-staffeli');
    assert.equal(valueOf(fields, `addon_${vs}`), undefined);
    assert.deepEqual(['qty', 'tables', 'max'].map((k) => valueOf(fields, `addon_${k}_${vs}`)), ['1', '0', '1']);

    const blank = await agent.get('/admin/pakker/ny').expect(200);
    assert.deepEqual(unlabelled(blank.text, '/admin/pakker/ny'), []);
    assert.ok(blank.text.includes(INSPIRATION));
  });

  test('at gemme en opsætning uden at ændre noget ændrer ingenting – heller ikke tilvalgenes rækkefølge', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    for (const { id, slug } of db.all('SELECT id, slug FROM packages ORDER BY id')) {
      const before = packageState(db, id);
      const res = await save(ctx, `/admin/pakker/${id}`);
      assert.equal(res.status, 302, slug);
      assert.deepEqual(packageState(db, id), before, slug);
    }
    assert.deepEqual(marked(db), []);
  });

  test('gemmer flere anledninger, og den primære står altid også blandt dem', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = packageId(db, 'julehuset');
    const url = `/admin/pakker/${id}`;
    const occ = (slug) => occasionId(db, slug);

    // Primær valgt uden flueben ved den: den kommer alligevel med
    await saved(ctx, url, { occasions: [occ('halloween'), occ('sommer')], occasion_id: occ('jul') });
    assert.equal(primarySlug(db, id), 'jul');
    assert.deepEqual(packageOccasions(db, id), ['halloween', 'jul', 'sommer']);
    const pkg = catalog.getPackage(db, { id });
    assert.equal(pkg.occasions[0].slug, 'jul');
    assert.deepEqual(pkg.groups, ['hoejtider', 'have']);
    // Formularen viser bagefter alle tre som valgt
    const page = await ctx.agent.get(url).expect(200);
    assert.deepEqual(valuesOf(formFields(page.text, url), 'occasions').map(Number).sort((a, b) => a - b), [occ('halloween'), occ('jul'), occ('sommer')].sort((a, b) => a - b));

    // Primær skiftes til en af de afkrydsede; den gamle primære falder ud, når den ikke længere er valgt
    await saved(ctx, url, { occasions: [occ('halloween'), occ('sommer')], occasion_id: occ('sommer') });
    assert.equal(primarySlug(db, id), 'sommer');
    assert.deepEqual(packageOccasions(db, id), ['halloween', 'sommer']);

    // Ingen primær valgt: den første afkrydsede (laveste rækkefølge) bliver primær
    await saved(ctx, url, { occasions: [occ('sommer'), occ('jul'), occ('halloween')], occasion_id: '' });
    assert.equal(primarySlug(db, id), 'halloween');
    assert.deepEqual(packageOccasions(db, id), ['halloween', 'jul', 'sommer']);

    // Ukendte anledninger springes over uden fejl
    await saved(ctx, url, { occasions: ['99999', 'abc', occ('erhverv')], occasion_id: '99999' });
    assert.equal(primarySlug(db, id), 'erhverv');
    assert.deepEqual(packageOccasions(db, id), ['erhverv']);

    // Ingen anledninger overhovedet
    await saved(ctx, url, { occasions: null, occasion_id: '' });
    assert.equal(primarySlug(db, id), null);
    assert.deepEqual(packageOccasions(db, id), []);
    await ctx.agent.get(url).expect(200);
  });

  test('gemmer antal borde, søgeord og billedbeskrivelse', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = packageId(db, 'sommerfest-lille-have');
    await saved(ctx, `/admin/pakker/${id}`, { tables: '12', keywords: 'sommerlys, lysbuer i haven', image_alt: 'Lysbuer langs en havesti ved skumring' });
    const row = db.get('SELECT tables, keywords, image_alt FROM packages WHERE id = :id', { id });
    assert.deepEqual([row.tables, row.keywords, row.image_alt], [12, 'sommerlys, lysbuer i haven', 'Lysbuer langs en havesti ved skumring']);
    assert.equal(catalog.getPackage(db, { id }).imageAlt, 'Lysbuer langs en havesti ved skumring');
    // Tomt eller ugyldigt antal borde bliver 0 (ikke bordbaseret)
    await saved(ctx, `/admin/pakker/${id}`, { tables: '', keywords: '', image_alt: '' });
    const cleared = db.get('SELECT tables, keywords, image_alt FROM packages WHERE id = :id', { id });
    assert.deepEqual([cleared.tables, cleared.keywords, cleared.image_alt], [0, '', '']);
    await saved(ctx, `/admin/pakker/${id}`, { tables: '-4' });
    assert.equal(db.get('SELECT tables FROM packages WHERE id = :id', { id }).tables, 0);
  });

  test('tilvalg gemmes med tekst, antal pr. valg, ekstra borde og højeste antal – hver gang opsætningen gemmes', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = bordpakke(db);
    const url = `/admin/pakker/${id}`;
    const bd = productId(db, 'bordlanterner');
    const lk = productId(db, 'lyskaede-20-m');
    const fb = productId(db, 'juletrae-med-lys');

    // Ret tallene på bord-tilvalget, og tilføj et nyt tilvalg
    await saved(ctx, url, {
      [`addon_label_${bd}`]: 'Tre ekstra bordlanterner', [`addon_qty_${bd}`]: '3', [`addon_tables_${bd}`]: '3', [`addon_max_${bd}`]: '6',
      [`addon_${fb}`]: '1', [`addon_label_${fb}`]: 'Tilføj juletræ med lys', [`addon_qty_${fb}`]: '1', [`addon_tables_${fb}`]: '0', [`addon_max_${fb}`]: '1',
    });
    assert.deepEqual(addonRows(db, id), [
      ['bordlanterner', 'Tre ekstra bordlanterner', 3, 3, 6],
      ['lyskaede-20-m', 'Tilføj lyskæde over bordene', 1, 0, 1],
      ['juletrae-med-lys', 'Tilføj juletræ med lys', 1, 0, 1], // nye tilvalg lægges sidst
    ]);
    const pkg = catalog.getPackage(db, { id });
    assert.deepEqual([pkg.tableAddon.id, pkg.tableAddon.unitQty, pkg.tableAddon.addsTables, pkg.tableAddon.maxCount], [bd, 3, 3, 6]);
    assert.equal(pkg.tableAddon.stock, 30, 'tilvalgets antal må ikke overskrive produktets lager');

    // Gem igen med andre tal: de nye tal står der, og de andre tilvalg er uændrede
    await saved(ctx, url, { [`addon_qty_${bd}`]: '2', [`addon_tables_${bd}`]: '2', [`addon_max_${bd}`]: '4' });
    assert.deepEqual(addonRows(db, id), [
      ['bordlanterner', 'Tre ekstra bordlanterner', 2, 2, 4],
      ['lyskaede-20-m', 'Tilføj lyskæde over bordene', 1, 0, 1],
      ['juletrae-med-lys', 'Tilføj juletræ med lys', 1, 0, 1],
    ]);

    // Tomme og ugyldige tal bliver til de neutrale: 1 stk., 0 borde, højst 1
    await saved(ctx, url, { [`addon_qty_${bd}`]: '', [`addon_tables_${bd}`]: '', [`addon_max_${bd}`]: '', [`addon_qty_${lk}`]: '0', [`addon_tables_${lk}`]: '-2', [`addon_max_${lk}`]: 'mange' });
    assert.deepEqual(addonRows(db, id).slice(0, 2), [
      ['bordlanterner', 'Tre ekstra bordlanterner', 1, 0, 1],
      ['lyskaede-20-m', 'Tilføj lyskæde over bordene', 1, 0, 1],
    ]);
    assert.equal(catalog.getPackage(db, { id }).tableAddon, null);

    // Fluebenet fjernes: tilvalget forsvinder, uanset hvad der står i felterne
    await saved(ctx, url, { [`addon_${fb}`]: null, [`addon_${lk}`]: null });
    assert.deepEqual(addonRows(db, id).map((a) => a[0]), ['bordlanterner']);
  });

  test('et tilvalg på et skjult produkt forsvinder ikke, når opsætningen gemmes', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = bordpakke(db);
    const url = `/admin/pakker/${id}`;
    const lk = productId(db, 'lyskaede-20-m');
    db.run('UPDATE products SET active = 0 WHERE id = :lk', { lk });
    const before = addonRows(db, id);
    const page = await ctx.agent.get(url).expect(200);
    assert.equal(valueOf(formFields(page.text, url), `addon_${lk}`), '1');
    await saved(ctx, url);
    assert.deepEqual(addonRows(db, id), before);
  });

  test('pris og dage må være 0, og tomme felter betyder 0 for en ny opsætning', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const vs = productId(db, 'paaskehare-120-cm');

    // Ny opsætning med tomme felter for pris og dage
    const created = await save(ctx, '/admin/pakker/ny', { name: 'Pynt efter mål', price: '', included_days: '', [`qty_${vs}`]: '1', occasions: [occasionId(db, 'paaske')] });
    assert.equal(created.status, 302);
    const id = Number(created.headers.location.split('/').pop());
    const row = db.get('SELECT * FROM packages WHERE id = :id', { id });
    assert.deepEqual([row.price, row.included_days, row.slug], [0, 0, 'pynt-efter-maal']);
    assert.equal(primarySlug(db, id), 'paaske');
    assert.deepEqual(packageOccasions(db, id), ['paaske']);
    const pkg = catalog.getPackage(db, { id });
    assert.deepEqual([pkg.priceText, pkg.periodLabel], ['Pris efter aftale', 'Lejeperiode efter aftale']);
    // Admin skriver aldrig »0 kr.« for en opsætning uden pris
    const list = await agent.get('/admin/pakker').expect(200);
    const line = list.text.split('<tr>').find((tr) => tr.includes('Pynt efter mål'));
    assert.match(line, /Pris efter aftale/);
    assert.doesNotMatch(line, /(^|[^\d.])0 kr\./);

    // En eksisterende opsætning kan sættes til 0 i begge felter
    const old = packageId(db, 'julehuset');
    await saved(ctx, `/admin/pakker/${old}`, { price: '0', included_days: '0' });
    assert.deepEqual(Object.values(db.get('SELECT price, included_days FROM packages WHERE id = :old', { old })), [0, 0]);
    await saved(ctx, `/admin/pakker/${old}`, { price: '1095', included_days: '30' });
    // Et tomt felt på en eksisterende opsætning sletter ikke prisen eller lejeperioden ved en fejl
    await saved(ctx, `/admin/pakker/${old}`, { price: '', included_days: '' });
    assert.deepEqual(Object.values(db.get('SELECT price, included_days FROM packages WHERE id = :old', { old })), [1095, 30]);
    // Negative tal bliver til 0
    await saved(ctx, `/admin/pakker/${old}`, { price: '-5', included_days: '-1' });
    assert.deepEqual(Object.values(db.get('SELECT price, included_days FROM packages WHERE id = :old', { old })), [0, 0]);
  });

  test('et uploadet billede kan mærkes som inspiration, og mærket følger billedet', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = packageId(db, 'sommerfest-lille-have');
    const url = `/admin/pakker/${id}`;

    // Tegningen fra demo-indholdet er altid inspiration og kræver ingen række
    assert.equal(catalog.getPackage(db, { id }).image.inspiration, true);

    // Upload uden flueben: vores eget foto
    await saved(ctx, url, { image_alt: 'Vores eget foto af haven med sommerlys' }, [['image', 'eget.png']]);
    const own = db.get('SELECT image_url FROM packages WHERE id = :id', { id }).image_url;
    assert.match(own, /^\/uploads\/.+\.png$/);
    assert.deepEqual(marked(db), []);
    assert.equal(catalog.getPackage(db, { id }).image.inspiration, false);
    await request(ctx.app).get(own).expect(200);

    // Upload med flueben: mærket som inspiration, og det gamle billede er væk
    await saved(ctx, url, { image_inspiration: '1' }, [['image', 'laant.png']]);
    const borrowed = db.get('SELECT image_url FROM packages WHERE id = :id', { id }).image_url;
    assert.notEqual(borrowed, own);
    assert.deepEqual(marked(db), [borrowed]);
    assert.equal(catalog.getPackage(db, { id }).image.inspiration, true);
    // Formularen viser fluebenet, så et gem uden ændringer beholder mærket
    const page = await agent.get(url).expect(200);
    assert.equal(valueOf(formFields(page.text, url), 'image_inspiration'), '1');
    await saved(ctx, url);
    assert.deepEqual(marked(db), [borrowed]);

    // Fluebenet kan fjernes igen uden nyt upload
    await saved(ctx, url, { image_inspiration: null });
    assert.deepEqual(marked(db), []);
    assert.equal(db.get('SELECT image_url FROM packages WHERE id = :id', { id }).image_url, borrowed);

    // Et nyt billede uden flueben arver ikke mærket, og det gamle billedes mærke ryddes væk
    await saved(ctx, url, { image_inspiration: '1' });
    await saved(ctx, url, { image_inspiration: null }, [['image', 'nyt.png']]);
    assert.deepEqual(marked(db), []);

    // Fjernes billedet, forsvinder mærket også
    await saved(ctx, url, { image_inspiration: '1' });
    assert.equal(marked(db).length, 1);
    await saved(ctx, url, { remove_image: '1' });
    assert.equal(db.get('SELECT image_url FROM packages WHERE id = :id', { id }).image_url, '');
    assert.deepEqual(marked(db), []);

    // Slettes opsætningen, forsvinder mærket også
    await saved(ctx, url, { image_inspiration: '1' }, [['image', 'sidste.png']]);
    assert.equal(marked(db).length, 1);
    const _csrf = await csrfOf(agent, url);
    await agent.post(`${url}/slet`).type('form').send({ _csrf }).expect(302);
    assert.deepEqual(marked(db), []);
  });

  test('en fejl i formularen bevarer de nye felter', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = bordpakke(db);
    const url = `/admin/pakker/${id}`;
    const bd = productId(db, 'bordlanterner');
    const before = packageState(db, id);
    const res = await save(ctx, url, {
      name: '', tables: '9', keywords: 'ni borde', image_alt: 'Ni dækkede borde', occasions: [occasionId(db, 'halloween')], occasion_id: occasionId(db, 'halloween'),
      [`addon_qty_${bd}`]: '3', [`addon_tables_${bd}`]: '3', [`addon_max_${bd}`]: '7', image_inspiration: '1',
    }, [['image', 'fejl.png']]);
    assert.equal(res.status, 422);
    assert.match(res.text, /Opsætningen skal have et navn\./);
    assert.match(res.text, /De valgte billeder blev ikke gemt – vælg dem igen\./);
    const fields = formFields(res.text, url);
    assert.deepEqual(['tables', 'keywords', 'image_alt', 'occasion_id'].map((k) => valueOf(fields, k)), ['9', 'ni borde', 'Ni dækkede borde', String(occasionId(db, 'halloween'))]);
    assert.deepEqual(valuesOf(fields, 'occasions'), [String(occasionId(db, 'halloween'))]);
    assert.deepEqual(['label', 'qty', 'tables', 'max'].map((k) => valueOf(fields, `addon_${k}_${bd}`)), ['To ekstra bordlanterner', '3', '3', '7']);
    // Intet er gemt, og det uploadede billede er hverken taget i brug eller mærket
    assert.deepEqual(packageState(db, id), before);
    assert.deepEqual(marked(db), []);
  });
});

// ---------- Produkter ----------

describe('admin: produkter', () => {
  test('formularen viser søgeord, forklaringen om 0 og mærket ved upload – og alle felter har en etiket', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = productId(db, 'plantekummer-foraar');
    const url = `/admin/produkter/${id}`;
    const page = await agent.get(url).expect(200);
    assert.ok(page.text.includes('Søgeord'));
    assert.ok(page.text.includes(INSPIRATION));
    assert.match(page.text, /0 betyder »Pris efter aftale«/);
    assert.match(page.text, /0 betyder »Lejeperiode efter aftale«/);
    assert.deepEqual(unlabelled(page.text, url), []);
    const fields = formFields(page.text, url);
    assert.match(valueOf(fields, 'keywords'), /påskeliljer/);
    assert.equal(valueOf(fields, 'included_days'), '0');
    const blank = await agent.get('/admin/produkter/ny').expect(200);
    assert.deepEqual(unlabelled(blank.text, '/admin/produkter/ny'), []);
    assert.ok(blank.text.includes(INSPIRATION));
  });

  test('at gemme et produkt uden at ændre noget ændrer ingenting', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    for (const { id, slug } of db.all('SELECT id, slug FROM products ORDER BY id')) {
      const before = productState(db, id);
      const res = await save(ctx, `/admin/produkter/${id}`);
      assert.equal(res.status, 302, slug);
      assert.deepEqual(productState(db, id), before, slug);
    }
    assert.deepEqual(marked(db), []);
  });

  test('gemmer søgeord, og pris og dage må være 0', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = productId(db, 'lysbuer');
    const url = `/admin/produkter/${id}`;
    await saved(ctx, url, { keywords: 'lysbue, bue, portal af lys', price: '0', included_days: '0' });
    const row = db.get('SELECT keywords, price, included_days FROM products WHERE id = :id', { id });
    assert.deepEqual([row.keywords, row.price, row.included_days], ['lysbue, bue, portal af lys', 0, 0]);
    const p = catalog.getProduct(db, { id });
    assert.deepEqual([p.priceText, p.periodLabel], ['Pris efter aftale', 'Lejeperiode efter aftale']);
    // Listen i admin skriver »Pris efter aftale« og aldrig »0 kr.« eller »0 dage«
    const list = await agent.get('/admin/produkter').expect(200);
    const line = list.text.split('<tr>').find((tr) => tr.includes(`/admin/produkter/${id}"`));
    assert.match(line, /Pris efter aftale/);
    assert.match(line, /Lejeperiode efter aftale/);
    assert.doesNotMatch(line, /(^|[^\d.])0 (kr\.|dage)/);

    // Et tomt felt på et eksisterende produkt sletter ikke prisen eller lejeperioden ved en fejl
    await saved(ctx, url, { price: '650', included_days: '7' });
    await saved(ctx, url, { price: '', included_days: '', keywords: '' });
    const kept = db.get('SELECT keywords, price, included_days FROM products WHERE id = :id', { id });
    assert.deepEqual([kept.keywords, kept.price, kept.included_days], ['', 650, 7]);
  });

  test('tomme felter for pris og dage betyder 0 for et nyt produkt', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const created = await save(ctx, '/admin/produkter/ny', { name: 'Ballonbue efter mål', price: '', included_days: '', keywords: 'ballonbue, balloner' });
    assert.equal(created.status, 302);
    const id = Number(created.headers.location.split('/').pop());
    const row = db.get('SELECT * FROM products WHERE id = :id', { id });
    assert.deepEqual([row.slug, row.price, row.included_days, row.keywords], ['ballonbue-efter-maal', 0, 0, 'ballonbue, balloner']);
    assert.equal(catalog.getProduct(db, { id }).priceLabel, 'Pris efter aftale');
    // Sendes felterne slet ikke med, er det også 0 (og ikke de gamle 14 dage)
    const _csrf = await csrfOf(ctx.agent, '/admin/produkter/ny');
    const bare = await ctx.agent.post('/admin/produkter/ny').field('_csrf', _csrf).field('name', 'Uden felter').field('active', '1').expect(302);
    const bareRow = db.get('SELECT price, included_days FROM products WHERE id = :id', { id: Number(bare.headers.location.split('/').pop()) });
    assert.deepEqual([bareRow.price, bareRow.included_days], [0, 0]);
  });

  test('nye billeder kan mærkes som inspiration ved upload, og mærket kan rettes for hvert billede', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = productId(db, 'julemand-180-cm');
    const url = `/admin/produkter/${id}`;
    const seedImage = db.get('SELECT id, url FROM product_images WHERE product_id = :id', { id });

    // To billeder i samme upload, mærket som inspiration
    await saved(ctx, url, { images_inspiration: '1' }, [['images', 'a.png'], ['images', 'b.png']]);
    const uploaded = db.all("SELECT id, url FROM product_images WHERE product_id = :id AND url LIKE '/uploads/%' ORDER BY id", { id });
    assert.equal(uploaded.length, 2);
    assert.deepEqual(marked(db), uploaded.map((i) => i.url).sort());
    const p = catalog.getProduct(db, { id });
    assert.deepEqual(p.images.map((i) => i.inspiration), [true, true, true]);

    // Formularen viser mærket for hvert uploadet billede; fluebenet til nye billeder er ikke sat på forhånd
    let fields = formFields((await agent.get(url).expect(200)).text, url);
    assert.deepEqual(uploaded.map((i) => valueOf(fields, `insp_${i.id}`)), ['1', '1']);
    assert.equal(valueOf(fields, 'images_inspiration'), undefined);
    assert.equal(valueOf(fields, `insp_${seedImage.id}`), undefined, 'tegningen er altid inspiration og har intet flueben');

    // Et gem uden ændringer beholder mærkerne
    await saved(ctx, url);
    assert.equal(marked(db).length, 2);

    // Mærket fjernes for det ene billede – det er vores eget foto
    await saved(ctx, url, { [`insp_${uploaded[0].id}`]: null });
    assert.deepEqual(marked(db), [uploaded[1].url]);
    assert.equal(catalog.getProduct(db, { id }).images.find((i) => i.id === uploaded[0].id).inspiration, false);
    assert.equal(catalog.getProduct(db, { id }).images.find((i) => i.id === seedImage.id).inspiration, true);

    // Upload uden flueben mærker ikke det nye billede og rører ikke de andre
    await saved(ctx, url, {}, [['images', 'c.png']]);
    assert.deepEqual(marked(db), [uploaded[1].url]);

    // Slettes billedet, forsvinder mærket også
    const _csrf = await csrfOf(agent, url);
    await agent.post(`${url}/billeder/${uploaded[1].id}/slet`).type('form').send({ _csrf }).expect(302);
    assert.deepEqual(marked(db), []);

    // Slettes produktet, forsvinder mærkerne for dets billeder
    await saved(ctx, url, { [`insp_${uploaded[0].id}`]: '1' });
    assert.deepEqual(marked(db), [uploaded[0].url]);
    await agent.post(`${url}/slet`).type('form').send({ _csrf }).expect(302);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM products WHERE id = :id', { id }).n, 0);
    assert.deepEqual(marked(db), []);
  });

  test('en fejl i formularen bevarer søgeordene', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = productId(db, 'lysbuer');
    const url = `/admin/produkter/${id}`;
    const res = await save(ctx, url, { name: '', keywords: 'bue af lys' }, [['images', 'fejl.png']]);
    assert.equal(res.status, 422);
    assert.equal(valueOf(formFields(res.text, url), 'keywords'), 'bue af lys');
    assert.deepEqual(marked(db), []);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM product_images WHERE product_id = :id', { id }).n, 1);
  });
});

// ---------- Anledninger ----------

describe('admin: anledninger', () => {
  test('formularen har gruppen med de tre grupper og »Ingen«', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const url = `/admin/anledninger/${occasionId(db, 'paaske')}`;
    const page = await agent.get(url).expect(200);
    assert.deepEqual(unlabelled(page.text, url), []);
    const select = page.text.match(/<select\b[^>]*name="group_slug"[^>]*>([\s\S]*?)<\/select>/);
    assert.ok(select, 'ingen gruppevælger');
    assert.match(page.text, /<label[^>]*for="group_slug"[^>]*>Gruppe<\/label>/);
    const options = [...select[1].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], unescape(m[2]).trim()]);
    assert.deepEqual(options, [['', 'Ingen'], ...catalog.GROUPS.map((g) => [g.slug, g.name])]);
    assert.equal(valueOf(formFields(page.text, url), 'group_slug'), 'hoejtider');
    const blank = await agent.get('/admin/anledninger/ny').expect(200);
    assert.equal(valueOf(formFields(blank.text, '/admin/anledninger/ny'), 'group_slug'), '');
    assert.deepEqual(unlabelled(blank.text, '/admin/anledninger/ny'), []);
  });

  test('at gemme en anledning uden at ændre noget ændrer ingenting', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    for (const before of db.all('SELECT * FROM occasions ORDER BY id')) {
      const res = await save(ctx, `/admin/anledninger/${before.id}`);
      assert.equal(res.status, 302, before.slug);
      assert.deepEqual(db.get('SELECT * FROM occasions WHERE id = :id', { id: before.id }), before, before.slug);
    }
    assert.deepEqual(marked(db), []);
  });

  test('et uploadet billede på en anledning kan mærkes som inspiration, og mærket følger billedet', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = occasionId(db, 'jul');
    const url = `/admin/anledninger/${id}`;
    const images = () => db.get('SELECT hero_image, card_image FROM occasions WHERE id = :id', { id });
    const checks = async () => {
      const fields = formFields((await agent.get(url).expect(200)).text, url);
      return [valueOf(fields, 'hero_image_inspiration'), valueOf(fields, 'card_image_inspiration')];
    };

    // Formularen har et flueben for hvert billede, og hvert har sin egen etiket
    const page = await agent.get(url).expect(200);
    const form = formHtml(page.text, url);
    assert.match(form, /name="hero_image_inspiration"[^>]*><span>Mærk det store billede som inspiration \(ikke vores eget foto\)<\/span>/);
    assert.match(form, /name="card_image_inspiration"[^>]*><span>Mærk kortets billede som inspiration \(ikke vores eget foto\)<\/span>/);
    assert.deepEqual(unlabelled(page.text, url), []);
    assert.deepEqual(await checks(), [undefined, undefined]);

    // Tegningerne fra demo-indholdet er altid inspiration og får ingen række – heller ikke med flueben
    const seed = images();
    assert.equal(catalog.isInspiration(db, seed.hero_image), true);
    await saved(ctx, url, { hero_image_inspiration: '1', card_image_inspiration: '1' });
    assert.deepEqual(marked(db), []);
    assert.deepEqual(images(), seed);

    // Upload uden flueben: vores eget foto
    await saved(ctx, url, {}, [['hero_image', 'eget.png']]);
    const own = images().hero_image;
    assert.match(own, /^\/uploads\/.+\.png$/);
    assert.deepEqual(marked(db), []);
    assert.equal(catalog.isInspiration(db, own), false);

    // Upload med flueben: mærket som inspiration, og det gamle billede er væk
    await saved(ctx, url, { hero_image_inspiration: '1' }, [['hero_image', 'laant.png']]);
    const borrowed = images().hero_image;
    assert.notEqual(borrowed, own);
    assert.deepEqual(marked(db), [borrowed]);
    assert.equal(catalog.isInspiration(db, borrowed), true);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    assert.equal(fs.existsSync(path.join(ctx.uploadDir, path.basename(own))), false);
    // Formularen viser fluebenet, så et gem uden ændringer beholder mærket
    assert.deepEqual(await checks(), ['1', undefined]);
    await saved(ctx, url);
    assert.deepEqual(marked(db), [borrowed]);

    // De to billeder mærkes hver for sig
    await saved(ctx, url, { card_image_inspiration: '1' }, [['card_image', 'kort.png']]);
    const card = images().card_image;
    assert.deepEqual(marked(db), [borrowed, card].sort());
    assert.deepEqual(await checks(), ['1', '1']);
    await saved(ctx, url, { hero_image_inspiration: null });
    assert.deepEqual(marked(db), [card]);
    assert.equal(images().hero_image, borrowed, 'billedet bliver, når fluebenet fjernes');

    // Et nyt billede uden flueben arver ikke mærket, og det gamle billedes mærke ryddes væk
    await saved(ctx, url, { card_image_inspiration: null }, [['card_image', 'nyt-kort.png']]);
    assert.deepEqual(marked(db), []);

    // En fejl i formularen gemmer intet mærke, men husker fluebenene
    const fejl = await save(ctx, url, { name: '', hero_image_inspiration: '1' }, [['hero_image', 'fejl.png']]);
    assert.equal(fejl.status, 422);
    assert.deepEqual(marked(db), []);
    assert.equal(valueOf(formFields(fejl.text, url), 'hero_image_inspiration'), '1');
    assert.equal(images().hero_image, borrowed);

    // Slettes anledningen, forsvinder mærkerne også
    await saved(ctx, url, { hero_image_inspiration: '1', card_image_inspiration: '1' });
    assert.equal(marked(db).length, 2);
    const _csrf = await csrfOf(agent, url);
    await agent.post(`${url}/slet`).type('form').send({ _csrf }).expect(302);
    assert.deepEqual(marked(db), []);
  });

  test('en ny anledning kan få et mærket billede med det samme', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const res = await saved(ctx, '/admin/anledninger/ny', { name: 'Fastelavn', card_image_inspiration: '1' }, [['hero_image', 'top.png'], ['card_image', 'kort.png']]);
    const occ = db.get("SELECT * FROM occasions WHERE slug = 'fastelavn'");
    assert.equal(res.headers.location, `/admin/anledninger/${occ.id}`);
    assert.deepEqual(marked(db), [occ.card_image]);
    assert.equal(catalog.isInspiration(db, occ.hero_image), false);
  });

  test('gruppen kan vælges, fjernes og sættes på en ny anledning', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = occasionId(db, 'paaske');
    const url = `/admin/anledninger/${id}`;
    const group = () => db.get('SELECT group_slug FROM occasions WHERE id = :id', { id }).group_slug;
    // Påskehaven står kun under påske, som hører til højtiderne
    assert.ok(!catalog.listPackages(db, { group: 'have' }).some((p) => p.slug === 'paaskehaven'));

    for (const g of catalog.GROUPS) {
      await saved(ctx, url, { group_slug: g.slug });
      assert.equal(group(), g.slug);
    }
    // Pakkerne med påske som anledning følger med over i den nye gruppe
    await saved(ctx, url, { group_slug: 'have' });
    assert.ok(catalog.listPackages(db, { group: 'have' }).some((p) => p.slug === 'paaskehaven'));
    assert.ok(catalog.listGroups(db).find((g) => g.slug === 'have').occasions.some((o) => o.slug === 'paaske'));

    await saved(ctx, url, { group_slug: '' });
    assert.equal(group(), '');
    assert.equal(catalog.groupOf(db.get('SELECT * FROM occasions WHERE id = :id', { id })), null);
    // En gruppe, der ikke findes, gemmes som ingen gruppe
    await saved(ctx, url, { group_slug: 'hoejtider' });
    await saved(ctx, url, { group_slug: 'findes-ikke' });
    assert.equal(group(), '');

    // Ny anledning med gruppe
    const created = await save(ctx, '/admin/anledninger/ny', { name: 'Fastelavn', group_slug: 'hoejtider', active: '1' });
    assert.equal(created.status, 302);
    const nyId = Number(created.headers.location.split('/').pop());
    assert.deepEqual(Object.values(db.get('SELECT slug, group_slug FROM occasions WHERE id = :nyId', { nyId })), ['fastelavn', 'hoejtider']);
    // Oversigten viser gruppens navn
    const list = await agent.get('/admin/forside').expect(200);
    const line = list.text.split('<tr>').find((tr) => tr.includes(`/admin/anledninger/${nyId}"`));
    assert.match(line, /Højtider/);
  });

  test('når en anledning slettes, får dens opsætninger en ny primær anledning – eller ingen', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const occ = (slug) => occasionId(db, slug);
    const firma = packageId(db, 'firmaets-indgang'); // erhverv (primær) + jul
    const paaske = packageId(db, 'paaskehaven'); // kun påske
    const have = packageId(db, 'sommerfest-lille-have'); // kun sommer
    // Én opsætning med tre anledninger: den første tilbageværende er den med lavest rækkefølge
    await saved(ctx, `/admin/pakker/${have}`, { occasions: [occ('sommer'), occ('halloween'), occ('paaske')], occasion_id: occ('paaske') });
    db.setSetting('frontpage_occasion', String(occ('paaske')));

    const _csrf = await csrfOf(agent, '/admin/forside');
    await agent.post(`/admin/anledninger/${occ('erhverv')}/slet`).type('form').send({ _csrf }).expect(302);
    assert.equal(primarySlug(db, firma), 'jul');
    assert.deepEqual(packageOccasions(db, firma), ['jul']);

    await agent.post(`/admin/anledninger/${occ('paaske')}/slet`).type('form').send({ _csrf }).expect(302);
    assert.equal(primarySlug(db, paaske), null, 'ingen anledninger tilbage');
    assert.deepEqual(packageOccasions(db, paaske), []);
    assert.equal(primarySlug(db, have), 'halloween');
    assert.deepEqual(packageOccasions(db, have), ['halloween', 'sommer']);
    assert.equal(db.getSetting('frontpage_occasion'), 'auto', 'forsiden er ikke længere låst til den slettede anledning');

    // En sekundær anledning kan slettes uden at røre den primære
    await agent.post(`/admin/anledninger/${occ('sommer')}/slet`).type('form').send({ _csrf }).expect(302);
    assert.equal(primarySlug(db, have), 'halloween');
    assert.deepEqual(packageOccasions(db, have), ['halloween']);

    // Den primære står stadig altid i package_occasions, og siderne virker
    for (const pk of db.all('SELECT id, occasion_id FROM packages WHERE occasion_id IS NOT NULL')) {
      assert.ok(db.get('SELECT 1 AS x FROM package_occasions WHERE package_id = :id AND occasion_id = :occasion_id', pk), `opsætning ${pk.id}`);
    }
    for (const url of [`/admin/pakker/${firma}`, `/admin/pakker/${paaske}`, `/admin/pakker/${have}`, '/admin/pakker', '/admin/forside', '/opsaetninger']) {
      assert.equal((await agent.get(url)).status, 200, url);
    }
  });
});

// ---------- Forside ----------

describe('admin: forside', () => {
  const hero = (db) => {
    const s = siteSettings(db);
    return [s.hero_image, s.hero_image_alt];
  };

  test('viser forsidens store billede med beskrivelse ved siden af sæsonvalget', async () => {
    const ctx = await adminSetup();
    const page = await ctx.agent.get('/admin/forside').expect(200);
    assert.match(page.text, /Hvilken sæson vises/);
    assert.match(page.text, /Forsidens store billede/);
    assert.ok(page.text.includes(`src="${SETTING_DEFAULTS.hero_image}"`));
    assert.ok(page.text.includes(INSPIRATION));
    assert.deepEqual(unlabelled(page.text, '/admin/forside'), []);
    const fields = formFields(page.text, '/admin/forside');
    assert.equal(valueOf(fields, 'hero_image_alt'), SETTING_DEFAULTS.hero_image_alt);
    // Forsiden viser påsken fra start
    assert.equal(valueOf(fields, 'frontpage_occasion'), String(occasionId(ctx.db, 'paaske')));
    assert.match(formHtml(page.text, '/admin/forside'), /<input[^>]*type="file"[^>]*name="hero_image"/);
  });

  test('at gemme forsiden uden at ændre noget ændrer ingenting', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const snapshot = () => ({
      settings: siteSettings(db),
      products: db.all('SELECT id, featured FROM products ORDER BY id'),
      packages: db.all('SELECT id, featured FROM packages ORDER BY id'),
    });
    const before = snapshot();
    await saved(ctx, '/admin/forside');
    assert.deepEqual(snapshot(), before);
    assert.equal(stored(db, 'hero_image'), undefined, 'standardbilledet gemmes ikke som en indstilling');
    assert.equal(stored(db, 'hero_image_alt'), undefined);
  });

  test('et nyt billede med beskrivelse kan uploades sammen med sæsonvalget og fjernes igen', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const jul = occasionId(db, 'jul');
    await saved(ctx, '/admin/forside', { hero_image_alt: 'Vores langbord i haven en sommeraften', frontpage_occasion: jul }, [['hero_image', 'forside.png']]);
    const [image, alt] = hero(db);
    assert.match(image, /^\/uploads\/.+\.png$/);
    assert.equal(alt, 'Vores langbord i haven en sommeraften');
    assert.equal(db.getSetting('frontpage_occasion'), String(jul));
    assert.equal(catalog.isInspiration(db, image), false);
    await request(ctx.app).get(image).expect(200);

    // Siden viser det nye billede, beskrivelsen og muligheden for at gå tilbage til standardbilledet
    const page = await agent.get('/admin/forside').expect(200);
    assert.ok(page.text.includes(`src="${image}"`));
    assert.equal(valueOf(formFields(page.text, '/admin/forside'), 'hero_image_alt'), 'Vores langbord i haven en sommeraften');
    assert.match(page.text, /name="remove_hero_image"/);

    // Beskrivelsen kan rettes uden nyt upload
    await saved(ctx, '/admin/forside', { hero_image_alt: 'Langbord med lyskæder i vores have' });
    assert.deepEqual(hero(db), [image, 'Langbord med lyskæder i vores have']);

    // Et gem uden ændringer beholder billedet
    await saved(ctx, '/admin/forside');
    assert.deepEqual(hero(db), [image, 'Langbord med lyskæder i vores have']);

    // Et nyt upload erstatter det gamle
    await saved(ctx, '/admin/forside', { hero_image_alt: 'Påskehare ved indgangen', hero_image_inspiration: '1' }, [['hero_image', 'nyt.png']]);
    const [second] = hero(db);
    assert.notEqual(second, image);
    assert.deepEqual(marked(db), [second]);
    assert.equal(catalog.isInspiration(db, second), true);
    // Formularen viser fluebenet, så et gem uden ændringer beholder mærket – og det kan fjernes og sættes igen uden nyt upload
    assert.equal(valueOf(formFields((await agent.get('/admin/forside').expect(200)).text, '/admin/forside'), 'hero_image_inspiration'), '1');
    await saved(ctx, '/admin/forside');
    assert.deepEqual(marked(db), [second]);
    await saved(ctx, '/admin/forside', { hero_image_inspiration: null });
    assert.deepEqual(marked(db), []);
    await saved(ctx, '/admin/forside', { hero_image_inspiration: '1' });
    assert.deepEqual(marked(db), [second]);

    // Tilbage til standardbilledet: billede og beskrivelse er standarden igen, og mærket er ryddet væk
    await saved(ctx, '/admin/forside', { remove_hero_image: '1' });
    assert.deepEqual(hero(db), [SETTING_DEFAULTS.hero_image, SETTING_DEFAULTS.hero_image_alt]);
    assert.equal(stored(db, 'hero_image'), undefined);
    assert.equal(stored(db, 'hero_image_alt'), undefined);
    assert.deepEqual(marked(db), []);
    assert.equal(db.getSetting('frontpage_occasion'), String(jul), 'sæsonvalget er urørt');
  });

  test('et uploadet forsidebillede skal have sin egen beskrivelse', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const uploads = () => (fs.existsSync(ctx.uploadDir) ? fs.readdirSync(ctx.uploadDir).length : 0);

    // Uden beskrivelse
    const empty = await save(ctx, '/admin/forside', { hero_image_alt: '', frontpage_occasion: occasionId(db, 'jul') }, [['hero_image', 'forside.png']]);
    assert.equal(empty.status, 422);
    assert.match(empty.text, /Beskriv kort, hvad billedet viser\./);
    assert.match(empty.text, /role="alert"/);
    assert.match(empty.text, /De valgte billeder blev ikke gemt – vælg dem igen\./, 'siden siger, at billedet skal vælges igen');
    // Intet er gemt, og de øvrige valg står stadig i formularen
    assert.deepEqual(hero(db), [SETTING_DEFAULTS.hero_image, SETTING_DEFAULTS.hero_image_alt]);
    assert.equal(db.getSetting('frontpage_occasion'), String(occasionId(db, 'paaske')));
    assert.equal(valueOf(formFields(empty.text, '/admin/forside'), 'frontpage_occasion'), String(occasionId(db, 'jul')));

    // Med standardtegningens beskrivelse – den passer ikke til et andet billede
    const same = await save(ctx, '/admin/forside', {}, [['hero_image', 'forside.png']]);
    assert.equal(same.status, 422);
    assert.match(same.text, /hører til standardbilledet/);
    assert.deepEqual(hero(db), [SETTING_DEFAULTS.hero_image, SETTING_DEFAULTS.hero_image_alt]);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    assert.equal(uploads(), 0, 'de afviste billeder er slettet igen');

    // Beskrivelsen kan heller ikke tømmes bagefter
    await saved(ctx, '/admin/forside', { hero_image_alt: 'Vores egen forside' }, [['hero_image', 'forside.png']]);
    const [image] = hero(db);
    const cleared = await save(ctx, '/admin/forside', { hero_image_alt: '   ' });
    assert.equal(cleared.status, 422);
    assert.deepEqual(hero(db), [image, 'Vores egen forside']);
  });

  test('standardbilledets beskrivelse kan rettes, og et tomt felt giver standardbeskrivelsen igen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await saved(ctx, '/admin/forside', { hero_image_alt: 'Tegning af et langbord i en have' });
    assert.deepEqual(hero(db), [SETTING_DEFAULTS.hero_image, 'Tegning af et langbord i en have']);
    await saved(ctx, '/admin/forside', { hero_image_alt: '' });
    assert.deepEqual(hero(db), [SETTING_DEFAULTS.hero_image, SETTING_DEFAULTS.hero_image_alt]);
    assert.equal(stored(db, 'hero_image_alt'), undefined);
  });

  test('sæsonvalg og fremhævede kan stadig gemmes alene, uden at billedet røres', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    await saved(ctx, '/admin/forside', { hero_image_alt: 'Vores egen forside' }, [['hero_image', 'forside.png']]);
    const before = hero(db);
    const _csrf = await csrfOf(agent, '/admin/forside');
    const halloween = occasionId(db, 'halloween');
    await agent.post('/admin/forside').type('form').send({ _csrf, frontpage_occasion: String(halloween), featured_packages: [String(packageId(db, 'julehuset'))] }).expect(302);
    assert.equal(db.getSetting('frontpage_occasion'), String(halloween));
    assert.deepEqual(db.all('SELECT slug FROM packages WHERE featured = 1').map((p) => p.slug), ['julehuset']);
    assert.deepEqual(hero(db), before);
  });
});

// ---------- Indstillinger ----------

describe('admin: indstillinger', () => {
  const URL = '/admin/indstillinger';
  const NYE_FELTER = ['service_area', 'response_time', 'date_change_note', 'return_note', 'opening_hours', 'agreement_price', 'agreement_areas', 'agreement_shifts'];
  // Henter formularen, retter felterne og gemmer – som en admin ville gøre det.
  const saveSettings = async (ctx, changes = {}) => {
    const page = await ctx.agent.get(URL).expect(200);
    const res = await postForm(ctx.agent, URL, withFields(formFields(page.text, URL), changes));
    assert.equal(res.status, 302, 'indstillingerne blev ikke gemt');
    assert.equal(res.headers.location, URL);
    return res;
  };

  test('formularen har de nye felter, fluebenet »Priserne er godkendt« med forklaring og en etiket på alle felter', async () => {
    const ctx = await adminSetup();
    const page = await ctx.agent.get(URL).expect(200);
    const form = formHtml(page.text, URL);
    for (const key of [...NYE_FELTER, 'company_name', 'email', 'phone', 'min_lead_days', 'max_days']) {
      assert.match(form, new RegExp(`<(input|textarea)\\b[^>]*\\sname="${key}"`), key);
    }
    assert.match(form, /<input[^>]*type="checkbox"[^>]*name="prices_approved"[^>]*value="1"/);
    assert.ok(form.includes('Priserne er godkendt'));
    assert.ok(form.includes('Sæt først flueben, når alle priser, lejeperioder og depositum er gennemgået. Indtil da mærkes alle beløb som eksempelpriser.'));
    assert.deepEqual(unlabelled(page.text, URL), []);

    // Formularen viser standardværdierne, men ingen opdigtede kontaktoplysninger – heller ikke som eksempler i felterne
    const fields = formFields(page.text, URL);
    assert.equal(valueOf(fields, 'service_area'), SETTING_DEFAULTS.service_area);
    // Teksterne på Om os rettes på deres egen side (Admin → Om os).
    assert.doesNotMatch(form, /name="about_/);
    assert.deepEqual(['agreement_price', 'agreement_areas', 'agreement_shifts', 'min_lead_days', 'max_days'].map((k) => valueOf(fields, k)), ['1795', '2', '4', '2', '90']);
    assert.deepEqual(['email', 'phone', 'opening_hours', 'response_time', 'cvr'].map((k) => valueOf(fields, k)), ['', '', '', '', '']);
    assert.ok(!valuesOf(fields, 'prices_approved').includes('1'), 'priserne er ikke godkendt fra start');
    for (const text of PLADSHOLDERE) assert.ok(!page.text.includes(text), text);
  });

  test('at gemme indstillingerne uden at ændre noget ændrer ikke det, siden viser', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = siteSettings(db);
    await saveSettings(ctx);
    const after = siteSettings(db);
    for (const key of Object.keys(SETTING_DEFAULTS)) assert.equal(after[key], before[key], key);
    assert.equal(after.frontpage_occasion, String(db.get("SELECT id FROM occasions WHERE slug = 'paaske'").id));
    assert.equal(after.seed_version, before.seed_version);
  });

  test('de nye felter gemmes', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const values = {
      service_area: 'Roskilde, Lejre og Greve', response_time: 'inden for én hverdag',
      date_change_note: 'Skriv, hvis datoen ændrer sig.', return_note: 'Aflever pynten samme sted.\r\n\r\nTør sneen af.', opening_hours: 'Efter aftale',
      agreement_price: '1995', agreement_areas: '3', agreement_shifts: '2',
    };
    await saveSettings(ctx, values);
    const s = siteSettings(db);
    for (const key of NYE_FELTER.filter((k) => k !== 'return_note')) assert.equal(s[key], values[key], key);
    assert.equal(s.return_note, 'Aflever pynten samme sted.\n\nTør sneen af.', 'linjeskift gemmes ens, uanset hvordan browseren sender dem');
    // Formularen viser de gemte værdier
    const fields = formFields((await ctx.agent.get(URL).expect(200)).text, URL);
    for (const key of NYE_FELTER.filter((k) => k !== 'return_note')) assert.equal(valueOf(fields, key), values[key], key);
    assert.equal(valueOf(fields, 'return_note'), 'Aflever pynten samme sted.\n\nTør sneen af.');
  });

  test('tomme felter gemmes tomme – standardværdien skrives ikke ind igen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const TEKSTER = ['frontpage_heading', 'tagline', 'email', 'phone', 'address', 'pickup_address', 'opening_hours', 'cvr', 'payment_note', 'deposit_note',
      'delivery_note', 'setup_note', 'service_area', 'response_time', 'date_change_note', 'return_note'];
    await saveSettings(ctx, Object.fromEntries(TEKSTER.map((k) => [k, '  '])));
    const s = siteSettings(db);
    for (const key of TEKSTER) {
      assert.equal(stored(db, key)?.value, '', key);
      assert.equal(s[key], '', key);
    }
    // Formularen viser dem tomme, og næste gem fylder dem ikke ud igen
    const fields = formFields((await ctx.agent.get(URL).expect(200)).text, URL);
    for (const key of TEKSTER) assert.equal(valueOf(fields, key), '', key);
    await saveSettings(ctx);
    for (const key of TEKSTER) assert.equal(siteSettings(db)[key], '', key);
  });

  test('telefon og mail bliver aldrig til pladsholdere igen', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    // En bekræftet telefon og mail gemmes, som de er skrevet
    await saveSettings(ctx, { phone: '46 00 00 00', email: 'kontakt@eksempel.dk' });
    assert.deepEqual([siteSettings(db).phone, siteSettings(db).email], ['46 00 00 00', 'kontakt@eksempel.dk']);
    // Felterne tømmes igen: de er tomme – ikke udfyldt med noget opdigtet
    await saveSettings(ctx, { phone: '', email: '' });
    assert.deepEqual([siteSettings(db).phone, siteSettings(db).email], ['', '']);
    await saveSettings(ctx);
    assert.deepEqual([siteSettings(db).phone, siteSettings(db).email], ['', '']);
    for (const row of db.all('SELECT key, value FROM settings')) {
      for (const text of PLADSHOLDERE) assert.ok(!String(row.value).includes(text), `${row.key}: ${text}`);
    }
    for (const url of [URL, '/admin/forside', '/kontakt', '/']) {
      const page = await agent.get(url).expect(200);
      for (const text of PLADSHOLDERE) assert.ok(!page.text.includes(text), `${url}: ${text}`);
    }
  });

  test('»Priserne er godkendt« kan sættes og fjernes igen', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    assert.equal(catalog.priceNote(siteSettings(db)), 'Eksempelpris inkl. moms');
    // Fluebenet sættes: browseren sender formularens felter og fluebenet oveni
    const blank = formFields((await agent.get(URL).expect(200)).text, URL);
    await postForm(agent, URL, [...blank, ['prices_approved', '1']]).expect(302);
    assert.equal(siteSettings(db).prices_approved, '1');
    assert.equal(catalog.priceNote(siteSettings(db)), 'inkl. moms');
    const fields = formFields((await agent.get(URL).expect(200)).text, URL);
    assert.ok(valuesOf(fields, 'prices_approved').includes('1'), 'fluebenet er sat i formularen');
    // Et gem uden ændringer beholder godkendelsen
    await saveSettings(ctx);
    assert.equal(siteSettings(db).prices_approved, '1');
    // Fluebenet fjernes: browseren sender ikke et flueben, der ikke er sat – kun resten af formularen
    const unchecked = fields.filter(([name, value]) => !(name === 'prices_approved' && value === '1'));
    assert.equal(unchecked.length, fields.length - 1);
    await postForm(agent, URL, unchecked).expect(302);
    assert.equal(siteSettings(db).prices_approved, '0');
    assert.equal(catalog.priceNote(siteSettings(db)), 'Eksempelpris inkl. moms');
    // Kun et flueben uden det skjulte felt virker også
    const _csrf = await csrfOf(agent, URL);
    await agent.post(URL).type('form').send({ _csrf, prices_approved: '1' }).expect(302);
    assert.equal(siteSettings(db).prices_approved, '1');
  });

  test('et felt, der ikke sendes med, røres ikke', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    await saveSettings(ctx, { prices_approved: ['0', '1'], response_time: 'inden for én hverdag', phone: '46 00 00 00' });
    const before = siteSettings(db);
    const _csrf = await csrfOf(agent, URL);
    await agent.post(URL).type('form').send({ _csrf, service_area: 'Hele Sjælland' }).expect(302);
    assert.deepEqual(siteSettings(db), { ...before, service_area: 'Hele Sjælland' });
  });

  test('tal: et tomt felt giver standardværdien uden at gemme den, og tallene holdes inden for rimelige grænser', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const TAL = { agreement_price: '1795', agreement_areas: '2', agreement_shifts: '4', min_lead_days: '2', max_days: '90' };
    await saveSettings(ctx, { agreement_price: '2250', agreement_areas: '3', agreement_shifts: '6', min_lead_days: '5', max_days: '30' });
    assert.deepEqual(Object.keys(TAL).map((k) => stored(db, k).value), ['2250', '3', '6', '5', '30']);

    // Tomme felter: værdien fjernes, så standarden gælder – der står ikke en tom tekst, som siden skulle regne med
    await saveSettings(ctx, Object.fromEntries(Object.keys(TAL).map((k) => [k, ''])));
    for (const key of Object.keys(TAL)) assert.equal(stored(db, key), undefined, key);
    const s = siteSettings(db);
    assert.deepEqual([s.agreement_price, s.agreement_areas, s.agreement_shifts], ['1795', '2', '4']);
    const fields = formFields((await agent.get(URL).expect(200)).text, URL);
    assert.deepEqual(Object.keys(TAL).map((k) => valueOf(fields, k)), Object.values(TAL));

    // Tekst og tal under det mindste giver også standarden; for store tal sættes ned
    await saveSettings(ctx, { agreement_price: '0', agreement_areas: 'to', agreement_shifts: '-1', min_lead_days: '500', max_days: '5000' });
    assert.deepEqual(['agreement_price', 'agreement_areas', 'agreement_shifts'].map((k) => stored(db, k)), [undefined, undefined, undefined]);
    assert.deepEqual([stored(db, 'min_lead_days').value, stored(db, 'max_days').value], ['60', '365']);
    // 0 dages frist er et gyldigt valg
    await saveSettings(ctx, { min_lead_days: '0' });
    assert.equal(stored(db, 'min_lead_days').value, '0');
  });

  test('firmanavnet kan rettes, og et tomt felt giver standardnavnet igen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await saveSettings(ctx, { company_name: 'Lys & Løjer ApS' });
    assert.equal(siteSettings(db).company_name, 'Lys & Løjer ApS');
    await saveSettings(ctx, { company_name: '' });
    assert.equal(siteSettings(db).company_name, SETTING_DEFAULTS.company_name);
    assert.equal(stored(db, 'company_name'), undefined);
  });
});

// ---------- Skæve værdier ----------

// ---------- Om os ----------

describe('admin: Om os', () => {
  const URL = '/admin/om-os';
  const TEKSTER = ['about_heading', 'about_intro', 'about_team', 'about_heading2', 'about_text'];

  test('formularen har teksterne og de to billeder med standardværdierne, og alle felter har en etiket', async () => {
    const ctx = await adminSetup();
    const page = await ctx.agent.get(URL).expect(200);
    assert.deepEqual(unlabelled(page.text, URL), []);
    assert.match(page.text, /<a href="\/admin\/om-os" aria-current="page">Om os<\/a>/);
    const fields = formFields(page.text, URL);
    for (const key of TEKSTER) assert.equal(valueOf(fields, key), SETTING_DEFAULTS[key], key);
    for (const key of ['about_image', 'about_team_image']) {
      assert.match(formHtml(page.text, URL), new RegExp(`<input type="file" id="${key}" name="${key}"`));
      assert.equal(valueOf(fields, `${key}_alt`), SETTING_DEFAULTS[`${key}_alt`]);
      assert.ok(page.text.includes(`src="${SETTING_DEFAULTS[key]}"`), key);
    }
  });

  test('at gemme uden at ændre noget gemmer ingen tekster eller billeder', async () => {
    const ctx = await adminSetup();
    await saved(ctx, URL);
    for (const key of [...TEKSTER, 'about_image', 'about_image_alt', 'about_team_image', 'about_team_image_alt']) assert.equal(stored(ctx.db, key), undefined, key);
    assert.deepEqual(marked(ctx.db), []);
  });

  test('teksterne gemmes og står på siden – et tomt felt giver standardteksten igen', async () => {
    const ctx = await adminSetup();
    await saved(ctx, URL, { about_heading: 'Tre brandmænd og en masse pynt', about_text: 'Første afsnit.\r\n\r\nAndet afsnit.' });
    assert.equal(stored(ctx.db, 'about_text').value, 'Første afsnit.\n\nAndet afsnit.');
    let html = (await ctx.agent.get('/om-os').expect(200)).text;
    assert.match(html, /<h1[^>]*>Tre brandmænd og en masse pynt<\/h1>/);
    assert.match(html, /<p class="pre-line">Andet afsnit\.<\/p>/);
    await saved(ctx, URL, { about_heading: '  ' });
    assert.equal(stored(ctx.db, 'about_heading'), undefined);
    html = (await ctx.agent.get('/om-os').expect(200)).text;
    assert.match(html, /<h1[^>]*>Vi har altid haft en svaghed for højtiderne<\/h1>/);
  });

  test('et foto af os tre skal have sin egen beskrivelse, står uden mærket »Inspiration« og kan fjernes igen', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    // Standardbeskrivelsen hører til tegningen.
    const fejl = await save(ctx, URL, {}, [['about_team_image', 'os-tre.png']]);
    assert.equal(fejl.status, 422);
    assert.match(fejl.text, /Beskrivelsen hører til standardbilledet/);
    assert.match(fejl.text, /De valgte billeder blev ikke gemt/);
    assert.equal(stored(db, 'about_team_image'), undefined);

    await saved(ctx, URL, { about_team_image_alt: 'Mathias, Kenneth og Benjamin Debes foran en pyntet hoveddør' }, [['about_team_image', 'os-tre.png']]);
    const photo = stored(db, 'about_team_image').value;
    assert.match(photo, /^\/uploads\//);
    assert.ok(fs.existsSync(path.join(ctx.uploadDir, path.basename(photo))));
    let main = (await agent.get('/om-os').expect(200)).text;
    assert.ok(main.includes(`<img src="${photo}" alt="Mathias, Kenneth og Benjamin Debes foran en pyntet hoveddør"`));
    assert.equal(catalog.isInspiration(db, photo), false);
    assert.equal((main.match(/mark-inspiration/g) || []).length, 1, 'kun haven (en tegning) er mærket');

    await saved(ctx, URL, { remove_about_team_image: '1' });
    assert.equal(stored(db, 'about_team_image'), undefined);
    assert.equal(stored(db, 'about_team_image_alt'), undefined);
    await new Promise((done) => setTimeout(done, 50)); // filen slettes i baggrunden
    assert.ok(!fs.existsSync(path.join(ctx.uploadDir, path.basename(photo))), 'filen er slettet');
    main = (await agent.get('/om-os').expect(200)).text;
    assert.ok(main.includes(`<img src="${SETTING_DEFAULTS.about_team_image}"`));
  });

  test('et lånt stemningsbillede kan mærkes som inspiration', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await saved(ctx, URL, { about_image_alt: 'Have med lyskæder om aftenen', about_image_inspiration: '1' }, [['about_image', 'have.png']]);
    const url = stored(db, 'about_image').value;
    assert.equal(catalog.isInspiration(db, url), true);
    assert.equal(valueOf(formFields((await ctx.agent.get(URL)).text, URL), 'about_image_inspiration'), '1');
    await saved(ctx, URL, { about_image_inspiration: null });
    assert.equal(catalog.isInspiration(db, url), false);
  });

  test('kræver login', async () => {
    const { agent } = setup();
    const res = await agent.get(URL);
    assert.equal(res.status, 302);
    assert.match(res.headers.location, /\/admin\/login/);
  });
});

describe('admin: skæve værdier fra formularer og adresser', () => {
  test('fluebenet for vejr lover kun det, mærket på siden siger', async () => {
    const ctx = await adminSetup();
    const page = await ctx.agent.get(`/admin/produkter/${productId(ctx.db, 'lysbuer')}`).expect(200);
    assert.match(page.text, /name="weatherproof"[^>]*><span>Tåler regn<\/span>/);
    assert.ok(!/frost/i.test(formHtml(page.text, `/admin/produkter/${productId(ctx.db, 'lysbuer')}`).replace(/<textarea[\s\S]*?<\/textarea>/g, '')));
  });

  test('en ukendt placering eller opsætning gemmes som standardvalget', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = productId(db, 'paaskehare-120-cm');
    const url = `/admin/produkter/${id}`;
    const row = () => db.get('SELECT placement, setup FROM products WHERE id = :id', { id });
    // Navne, alle objekter har i JavaScript, er ikke valg på listen
    for (const skaev of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'ukendt', '']) {
      await saved(ctx, url, { placement: 'indendoers', setup: 'mulig' });
      await saved(ctx, url, { placement: skaev, setup: skaev });
      assert.deepEqual({ ...row() }, { placement: 'udendoers', setup: 'ingen' }, `»${skaev}«`);
    }
    // Det samme felt to gange er heller ikke et valg
    await saved(ctx, url, { placement: ['begge', 'begge'], setup: ['mulig', 'mulig'] });
    assert.deepEqual({ ...row() }, { placement: 'udendoers', setup: 'ingen' });
    // De rigtige valg gemmes stadig
    for (const placement of Object.keys(catalog.PLACEMENTS)) {
      for (const setupOption of Object.keys(catalog.SETUP_OPTIONS)) {
        await saved(ctx, url, { placement, setup: setupOption });
        assert.deepEqual({ ...row() }, { placement, setup: setupOption });
      }
    }
  });

  test('en ukendt status er hverken et filter eller en status, der kan gemmes', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    // En kunde sender en forespørgsel
    const kunde = request.agent(ctx.app);
    await sendInquiry({ agent: kunde, db });
    let _csrf = await csrfOf(kunde);
    await kunde.post('/forespoergsel/send').type('form').send({ _csrf, name: 'Kunde', email: 'kunde@eksempel.dk', phone: '11111111', accept: '1' }).expect(302);
    const inq = db.get('SELECT id, ref, status FROM inquiries');
    assert.equal(inq.status, 'modtaget');

    // Som filter: en ukendt værdi viser alle – også når den hedder som noget, alle objekter har
    for (const skaev of ['constructor', 'toString', '__proto__', 'ukendt']) {
      const list = await agent.get(`/admin/forespoergsler?status=${skaev}`).expect(200);
      assert.ok(list.text.includes(inq.ref), `?status=${skaev} skjuler forespørgslen`);
      assert.match(list.text, /<a class="chip" href="\/admin\/forespoergsler" aria-current="true">Alle<\/a>/);
    }
    const twice = await agent.get('/admin/forespoergsler?status=modtaget&status=modtaget').expect(200);
    assert.ok(twice.text.includes(inq.ref));
    // Et rigtigt filter virker stadig
    const real = await agent.get('/admin/forespoergsler?status=bekraeftet').expect(200);
    assert.ok(!real.text.includes(inq.ref));

    // Som ny status: afvises, og intet ændres
    _csrf = await csrfOf(agent, `/admin/forespoergsler/${inq.id}`);
    for (const skaev of ['constructor', 'toString', '__proto__', 'ukendt', '']) {
      const res = await agent.post(`/admin/forespoergsler/${inq.id}/status`).type('form').send({ _csrf, status: skaev });
      assert.equal(res.status, 409, `status »${skaev}«`);
      assert.match(res.text, /Ukendt status\./);
      assert.equal(db.get('SELECT status FROM inquiries WHERE id = :id', { id: inq.id }).status, 'modtaget');
    }
    assert.equal(db.get('SELECT COUNT(*) AS n FROM status_log WHERE inquiry_id = :id AND status != :s', { id: inq.id, s: 'modtaget' }).n, 0);
    // En rigtig status gemmes stadig
    await agent.post(`/admin/forespoergsler/${inq.id}/status`).type('form').send({ _csrf, status: 'annulleret' }).expect(302);
    assert.equal(db.get('SELECT status FROM inquiries WHERE id = :id', { id: inq.id }).status, 'annulleret');
  });

  test('frist og længste periode har deres standard ét sted', async () => {
    const ctx = await adminSetup();
    assert.deepEqual([SETTING_DEFAULTS.min_lead_days, SETTING_DEFAULTS.max_days], ['2', '90']);
    const s = siteSettings(ctx.db);
    assert.deepEqual([s.min_lead_days, s.max_days], ['2', '90']);
    assert.equal(stored(ctx.db, 'min_lead_days'), undefined);
    assert.equal(stored(ctx.db, 'max_days'), undefined);
  });
});

// ---------- Filer, der ikke skal gemmes ----------

describe('admin: filer, der ikke skal gemmes', () => {
  const uploads = (ctx) => (fs.existsSync(ctx.uploadDir) ? fs.readdirSync(ctx.uploadDir) : []);
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 50); });

  test('en formular med forkert token efterlader ingen filer', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const formularer = [
      [`/admin/pakker/${packageId(db, 'sommerfest-lille-have')}`, 'image'],
      [`/admin/produkter/${productId(db, 'lysbuer')}`, 'images'],
      [`/admin/anledninger/${occasionId(db, 'jul')}`, 'hero_image'],
      ['/admin/forside', 'hero_image'],
    ];
    for (const [url, field] of formularer) {
      const page = await agent.get(url).expect(200);
      for (const token of ['forkert', null]) {
        const res = await post(agent, url, withFields(formFields(page.text, url), { _csrf: token }), [[field, 'billede.png']]);
        assert.equal(res.status, 403, url);
        assert.match(res.text, /Siden er udløbet/);
      }
    }
    await settle();
    assert.deepEqual(uploads(ctx), []);
  });

  test('filer under et ukendt feltnavn slettes igen, og resten gemmes', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const id = productId(db, 'lysbuer');
    const before = db.get('SELECT COUNT(*) AS n FROM product_images WHERE product_id = :id', { id }).n;
    await saved(ctx, `/admin/produkter/${id}`, {}, [['images', 'et.png'], ['andet', 'fremmed.png'], ['images', 'to.png'], ['constructor', 'skaev.png']]);
    await settle();
    const images = db.all("SELECT url FROM product_images WHERE product_id = :id AND url LIKE '/uploads/%'", { id }).map((r) => path.basename(r.url));
    assert.equal(images.length, 2);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM product_images WHERE product_id = :id', { id }).n, before + 2);
    assert.deepEqual(uploads(ctx).sort(), [...images].sort(), 'kun produktets egne billeder ligger i mappen');
  });

  test('en fil, der ikke er et billede, gemmes ikke – heller ikke når typen hedder som noget, alle objekter har', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const id = productId(db, 'lysbuer');
    const url = `/admin/produkter/${id}`;
    const before = db.get('SELECT COUNT(*) AS n FROM product_images WHERE product_id = :id', { id }).n;
    for (const contentType of ['constructor', 'toString', '__proto__', 'text/html', 'image/svg+xml']) {
      const page = await agent.get(url).expect(200);
      let req = agent.post(url);
      for (const [name, value] of formFields(page.text, url)) req = req.field(name, String(value));
      const res = await req.attach('images', PNG, { filename: 'fil.png', contentType });
      assert.equal(res.status, 302, contentType);
    }
    await settle();
    assert.equal(db.get('SELECT COUNT(*) AS n FROM product_images WHERE product_id = :id', { id }).n, before);
    assert.deepEqual(uploads(ctx), []);
  });

  test('et felt med plads til ét billede gemmer kun det første', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const pid = packageId(db, 'sommerfest-lille-have');
    await saved(ctx, `/admin/pakker/${pid}`, {}, [['image', 'et.png'], ['image', 'to.png'], ['images', 'forkert-felt.png']]);
    const oid = occasionId(db, 'jul');
    await saved(ctx, `/admin/anledninger/${oid}`, {}, [['hero_image', 'top.png'], ['card_image', 'kort.png'], ['hero_image', 'top-to.png'], ['image', 'forkert-felt.png']]);
    await settle();
    const pk = db.get('SELECT image_url FROM packages WHERE id = :id', { id: pid });
    const occ = db.get('SELECT hero_image, card_image FROM occasions WHERE id = :id', { id: oid });
    const used = [pk.image_url, occ.hero_image, occ.card_image];
    for (const url of used) assert.match(url, /^\/uploads\/.+\.png$/);
    assert.deepEqual(uploads(ctx).sort(), used.map((u) => path.basename(u)).sort());
  });
});

// ---------- Navne på felterne ----------

describe('admin: hvert felt har sit eget navn', () => {
  test('ingen felter i samme formular deler navn – heller ikke rækkerne med produkter, tilvalg og billeder', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    // Et produkt med flere billeder, hvoraf ét er uploadet (det har også fluebenet for inspiration)
    const pid = productId(db, 'lysbuer');
    await saved(ctx, `/admin/produkter/${pid}`, {}, [['images', 'et.png'], ['images', 'to.png']]);
    const urls = [
      `/admin/pakker/${bordpakke(db)}`, '/admin/pakker/ny',
      `/admin/produkter/${pid}`, '/admin/produkter/ny',
      `/admin/anledninger/${occasionId(db, 'jul')}`, '/admin/anledninger/ny',
      '/admin/forside', '/admin/indstillinger',
    ];
    for (const url of urls) {
      const page = await agent.get(url).expect(200);
      assert.deepEqual(sharedNames(page.text, url), [], url);
      assert.deepEqual(hiddenLabels(page.text, url), [], url);
    }
  });

  test('knapperne »Slet billede« siger, hvilket billede de sletter', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const pid = productId(db, 'lysbuer');
    await saved(ctx, `/admin/produkter/${pid}`, {}, [['images', 'et.png'], ['images', 'to.png']]);
    const page = await agent.get(`/admin/produkter/${pid}`).expect(200);
    const buttons = [...page.text.matchAll(/<button\b[^>]*formaction="[^"]*\/billeder\/\d+\/slet"[^>]*>([\s\S]*?)<\/button>/g)];
    assert.equal(buttons.length, 3);
    const names = buttons.map((b) => attr(openTag(b[0]), 'aria-label') ?? plain(b[1]));
    assert.equal(new Set(names).size, 3, names.join(' | '));
    for (const name of names) assert.match(name, /^Slet billede \d/);
  });
});
