'use strict';
// Administration af erhvervssiden (designbeskrivelsens afsnit 9): de tolv pladser i galleriet »Samme sted – fire sæsoner«
// og sæsonaftalens regneeksempel. Alt går gennem HTTP som en admin, der er logget ind: formularerne læses fra siden og sendes,
// som en browser ville gøre det – og bagefter læses erhvervssiden /erhverv, som en kunde ser den.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { setup, csrfOf } = require('./helpers');
const catalog = require('../src/catalog');
const { openDb } = require('../src/db');

// Et billede begynder med sin filsignatur – administrationen tjekker filens første bytes (her PNG).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const INSPIRATION = 'Mærk som inspiration (ikke vores eget foto af opsætningen)';
const SEED_DIR = path.join(__dirname, '..', 'public', 'img', 'seed');

// ---------- Hjælpere ----------

async function adminSetup() {
  const ctx = setup();
  const _csrf = await csrfOf(ctx.agent, '/admin/login');
  await ctx.agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
  ctx.uploadDir = ctx.app.locals.uploadDir;
  return ctx;
}

const decode = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
// Teksten uden mærker. Mærker inde i en linje (span, strong, a …) fjernes helt; alle andre bliver til et mellemrum.
const plain = (html) => decode(html.replace(/<\/?(?:span|strong|em|a|b)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decode(m[1]) : null;
};
const hasAttr = (tag, name) => new RegExp(`\\s${name}(?=[\\s>=])`).test(tag);
const openTag = (html) => html.slice(0, html.indexOf('>') + 1);
const count = (html, re) => (html.match(re) || []).length;
const mainOf = (html) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
    if (name) fields.push([name, decode(m[1])]);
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

// Sender som formularen med filer (multipart). En fil er [feltnavn, filnavn] eller [feltnavn, filnavn, indholdstype].
function post(agent, url, fields, files = []) {
  let req = agent.post(url);
  for (const [name, value] of fields) req = req.field(name, String(value));
  for (const [name, filename, contentType = 'image/png'] of files) req = req.attach(name, PNG, { filename, contentType });
  return req;
}
const postForm = (agent, url, fields) => agent.post(url).type('form').send(new URLSearchParams(fields).toString());

const placeUrl = (area, season) => `/admin/erhverv/${area}/${season}`;

// Henter pladsens formular, retter felterne og trykker Gem. Giver svaret tilbage.
async function save(ctx, area, season, changes = {}, files = []) {
  const url = placeUrl(area, season);
  const page = await ctx.agent.get(url).expect(200);
  return post(ctx.agent, url, withFields(formFields(page.text, url), changes), files);
}
// Som save(), men kræver, at pladsen blev gemt – og giver beskeden på listen tilbage. Efter at have gemt lander ejeren på
// gitteret ved den plads, der lige er gemt (ankeret), og beskeden står ved pladsen – ikke øverst på en lang side.
const backAt = (area, season) => `/admin/erhverv?gemt=${area}-${season}#${area}-${season}`;
async function saved(ctx, area, season, changes = {}, files = []) {
  const res = await save(ctx, area, season, changes, files);
  assert.equal(res.status, 302, `${area}/${season} blev ikke gemt: ${plain(mainOf(res.text || '')).slice(0, 300)}`);
  assert.equal(res.headers.location, backAt(area, season));
  const list = await ctx.agent.get(res.headers.location.split('#')[0]).expect(200);
  assert.doesNotMatch(list.text, /<div class="flash flash-success"/); // ikke også øverst
  const card = list.text.match(new RegExp(`<li class="erh-adm-plads[^"]*" id="${area}-${season}">([\\s\\S]*?)</li>`));
  assert.ok(card, `pladsen ${area}-${season} findes ikke på listen`);
  const note = card[1].match(/<p class="erh-adm-gemt" role="status">([\s\S]*?)<\/p>/);
  return note ? plain(note[1]) : '';
}
// Fjerner pladsens billede: siden med spørgsmålet hentes, og dens formular sendes.
async function removed(ctx, area, season) {
  const url = `${placeUrl(area, season)}/fjern`;
  const page = await ctx.agent.get(url).expect(200);
  await postForm(ctx.agent, url, formFields(page.text, url)).expect(302).expect('Location', backAt(area, season));
}

const row = (db, area, season) => db.get('SELECT * FROM showcase WHERE area = :area AND season = :season', { area, season });
const packageId = (db, slug) => db.get('SELECT id FROM packages WHERE slug = :slug', { slug }).id;
const marked = (db) => db.all('SELECT url FROM inspiration_images ORDER BY url').map((r) => r.url);
const uploads = (ctx) => (fs.existsSync(ctx.uploadDir) ? fs.readdirSync(ctx.uploadDir) : []);
const onDisk = (ctx, url) => fs.existsSync(path.join(ctx.uploadDir, path.basename(url)));
// Filer slettes i baggrunden – vent et øjeblik, før mappen læses.
const settle = () => new Promise((resolve) => { setTimeout(resolve, 60); });

// Listens tolv pladser, som de står i html'en: ét objekt pr. plads, i sidens rækkefølge.
function places(html) {
  const out = [];
  for (const section of html.matchAll(/<section class="erh-adm-sted" aria-labelledby="sted-([a-z]+)">([\s\S]*?)<\/section>/g)) {
    const areaName = plain(section[2].match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)[1]);
    for (const li of section[2].matchAll(/<li class="(erh-adm-plads[^"]*)" id="([a-z]+)-([a-z]+)">([\s\S]*?)<\/li>/g)) {
      const body = li[4];
      const img = body.match(/<img\b[^>]*>/);
      const heading = body.match(/<h3>([\s\S]*?)<\/h3>/)[1];
      const caption = body.match(/<p class="erh-adm-tekst[^"]*">([\s\S]*?)<\/p>/);
      const pkg = body.match(/Opsætning: <a href="([^"]+)">([\s\S]*?)<\/a>/);
      const action = body.match(/<p class="erh-adm-handling"><a class="([^"]+)" href="([^"]+)">([\s\S]*?)<\/a><\/p>/);
      out.push({
        area: section[1], areaName, season: li[3], id: `${li[2]}-${li[3]}`,
        empty: /erh-adm-plads-tom/.test(li[1]),
        src: img ? attr(img[0], 'src') : null,
        alt: img ? attr(img[0], 'alt') : null,
        mark: /<span class="mark mark-inspiration">Inspiration</.test(body),
        seasonName: plain(heading.replace(/<span class="tag">[\s\S]*?<\/span>/, '')),
        current: /<span class="tag">Sæsonen lige nu<\/span>/.test(heading),
        caption: caption ? plain(caption[1]) : null,
        package: pkg ? { href: pkg[1], name: plain(pkg[2]), hidden: /\(skjult/.test(body) } : null,
        text: plain(body),
        action: action ? { cls: action[1], href: action[2], text: plain(action[3]) } : null,
      });
    }
  }
  return out;
}
const placeOn = (html, area, season) => places(html).find((p) => p.area === area && p.season === season);
const listPage = async (ctx) => (await ctx.agent.get('/admin/erhverv').expect(200)).text;

// Erhvervssidens galleri, som kunden får det: ét objekt pr. billede.
function figures(html) {
  const out = [];
  for (const m of html.matchAll(/<section class="erh-sted" data-area="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)) {
    for (const [fig] of m[2].matchAll(/<figure\b[\s\S]*?<\/figure>/g)) {
      const img = fig.match(/<img\b[^>]*>/)[0];
      const caption = fig.match(/<span class="erh-billedtekst">([\s\S]*?)<\/span>/);
      const link = fig.match(/<a\b[^>]*>[\s\S]*?<\/a>/);
      out.push({
        area: m[1], season: attr(fig, 'data-season'),
        // Beskrivelsen står i data-alt (vælgeren bruger den). Billedet i rækken har alt="", når det samme billede står øverst på siden.
        src: attr(img, 'src'), alt: attr(fig, 'data-alt'), imgAlt: attr(img, 'alt'),
        caption: caption ? plain(caption[1]) : '',
        mark: /<span class="mark mark-inspiration">Inspiration</.test(fig),
        link: link ? { href: attr(link[0], 'href'), text: plain(link[0]) } : null,
      });
    }
  }
  return out;
}
const publicPage = async (ctx) => (await ctx.agent.get('/erhverv').expect(200)).text;
const figureOn = (html, area, season) => figures(html).find((f) => f.area === area && f.season === season);

// Fejlene på en afvist formular: oversigten øverst og teksten ved feltet.
function errorsOf(html) {
  const summary = html.match(/<div class="error-summary" role="alert">([\s\S]*?)<\/div>/);
  return {
    summary: summary ? [...summary[1].matchAll(/<li><a href="#([^"]+)">([\s\S]*?)<\/a><\/li>/g)].map((m) => ({ id: m[1], text: plain(m[2]) })) : [],
    at: Object.fromEntries([...html.matchAll(/<p class="error" id="([a-z_]+)-fejl">([\s\S]*?)<\/p>/g)].map((m) => [m[1], plain(m[2])])),
  };
}
const fieldTag = (html, id) => (html.match(new RegExp(`<(?:input|select|textarea)\\b[^>]*\\sid="${id}"[^>]*>`)) || [''])[0];

// ---------- Adgang ----------

describe('admin erhverv: kun for den, der er logget ind', () => {
  test('uden login sendes alle adresser til log ind – og intet ændres', async () => {
    const ctx = setup();
    ctx.uploadDir = ctx.app.locals.uploadDir;
    const before = JSON.stringify(ctx.db.all('SELECT * FROM showcase ORDER BY id'));
    for (const url of ['/admin/erhverv', '/admin/erhverv/indgang/jul', '/admin/erhverv/indgang/jul/fjern']) {
      const res = await ctx.agent.get(url).expect(302);
      assert.equal(res.headers.location, `/admin/login?til=${encodeURIComponent(url)}`);
    }
    const _csrf = await csrfOf(ctx.agent, '/admin/login');
    const gem = await post(ctx.agent, '/admin/erhverv/indgang/jul', [['_csrf', _csrf], ['image_alt', 'Fremmed'], ['caption', 'Fremmed tekst']], [['image', 'fremmed.png']]);
    assert.equal(gem.status, 302);
    assert.match(gem.headers.location, /^\/admin\/login\?til=/);
    const fjern = await postForm(ctx.agent, '/admin/erhverv/indgang/jul/fjern', [['_csrf', _csrf], ['bekraeft', '1']]);
    assert.equal(fjern.status, 302);
    assert.match(fjern.headers.location, /^\/admin\/login\?til=/);
    await settle();
    assert.equal(JSON.stringify(ctx.db.all('SELECT * FROM showcase ORDER BY id')), before);
    assert.deepEqual(uploads(ctx), []);
  });

  test('efter log ind fører »til« tilbage til pladsen, og siderne må ikke gemmes eller findes af søgemaskiner', async () => {
    const ctx = setup();
    const _csrf = await csrfOf(ctx.agent, '/admin/login');
    const ind = await ctx.agent.post(`/admin/login?til=${encodeURIComponent('/admin/erhverv/vindue/sommer')}`).type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    assert.equal(ind.headers.location, '/admin/erhverv/vindue/sommer');
    for (const url of ['/admin/erhverv', '/admin/erhverv/vindue/sommer', '/admin/erhverv/vindue/sommer/fjern']) {
      const res = await ctx.agent.get(url).expect(200);
      assert.equal(res.headers['cache-control'], 'no-store', url);
      assert.equal(res.headers['x-robots-tag'], 'noindex', url);
      assert.match(res.text, /<meta name="robots" content="noindex">/);
    }
  });
});

// ---------- Listen: de tolv pladser ----------

describe('admin erhverv: gitteret med de tolv pladser', () => {
  test('tre steder med hver fire sæsoner – billede, billedtekst, opsætning og »Ret«', async () => {
    const ctx = await adminSetup();
    const res = await ctx.agent.get('/admin/erhverv').expect(200);
    const html = res.text;
    assert.match(html, /<html lang="da">/);
    assert.match(html, /<title>Erhverv – Administration – Lys og Løjer<\/title>/);
    assert.equal(count(html, /<h1\b/g), 1);
    assert.match(html, /<h1>Erhverv<\/h1>/);
    // Menuen har fået sit punkt, og det viser, hvor man er
    assert.match(html, /<a href="\/admin\/erhverv" aria-current="page">Erhverv<\/a>/);
    // En kort forklaring og vejen til siden selv
    assert.match(html, /<a class="more-link" href="\/erhverv" target="_blank" rel="noopener">Se erhvervssiden ↗<\/a>/);
    const main = mainOf(html);
    assert.match(plain(main), /Galleriet »Samme sted – fire sæsoner« på erhvervssiden viser det samme sted gennem året/);
    assert.match(plain(main), /En plads uden billede vises ikke på siden\./);
    assert.match(plain(main), /12 af 12 pladser har et billede\. 12 af billederne er tegninger fra demo-indholdet\./);

    const list = places(html);
    assert.equal(list.length, 12);
    assert.deepEqual([...new Set(list.map((p) => `${p.area}:${p.areaName}`))], ['indgang:Caféindgang', 'vindue:Butiksvindue', 'reception:Reception']);
    for (const area of Object.keys(catalog.AREAS)) {
      const egne = list.filter((p) => p.area === area);
      assert.deepEqual(egne.map((p) => p.season), ['foraar', 'sommer', 'efteraar', 'jul'], area);
      assert.deepEqual(egne.map((p) => p.seasonName), ['Forår', 'Sommer', 'Efterår', 'Jul'], area);
    }
    // Hver plads viser det, erhvervssiden viser: samme billede, samme beskrivelse og samme billedtekst
    const rows = catalog.listShowcase(ctx.db).flatMap((sted) => sted.rows);
    for (const p of list) {
      const r = rows.find((x) => x.area === p.area && x.season === p.season);
      assert.equal(p.empty, false);
      assert.equal(p.src, r.image_url);
      assert.equal(p.alt, r.alt);
      assert.equal(p.caption, r.caption);
      assert.equal(p.mark, true); // tegningerne er altid mærket
      assert.match(p.text, /Tegning fra demo-indholdet/);
      assert.deepEqual(p.action, { cls: 'btn btn-ghost btn-small', href: `/admin/erhverv/${p.area}/${p.season}`, text: `Ret billedet til ${p.areaName} – ${p.seasonName}` });
      assert.equal(p.current, p.season === 'jul'); // testenes dato ligger i julesæsonen
      await ctx.agent.get(p.action.href).expect(200);
    }
    assert.equal(new Set(list.map((p) => p.id)).size, 12);
    // Indgangens fire billeder har hver sin opsætning; de andre steder har ingen
    assert.deepEqual(list.filter((p) => p.area === 'indgang').map((p) => p.package), ['foraar', 'sommer', 'efteraar', 'jul'].map((s) => ({
      href: `/admin/pakker/${packageId(ctx.db, `cafe-indgang-${s}`)}`, name: `Caféens indgang – ${{ foraar: 'forår', sommer: 'sommer', efteraar: 'efterår', jul: 'jul' }[s]}`, hidden: false,
    })));
    for (const p of list.filter((x) => x.area !== 'indgang')) {
      assert.equal(p.package, null);
      assert.match(p.text, /Ingen opsætning tilknyttet/);
    }
    // Overskrifterne i orden: stederne er h2, sæsonerne h3
    assert.deepEqual([...main.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => plain(m[1])), ['Caféindgang', 'Butiksvindue', 'Reception', 'Sæsonaftalens regneeksempel']);
    assert.equal(count(main, /<h3>/g), 12);
  });

  test('ingen kode i siderne: hverken style- eller on…-attributter, scripts i siden eller eksterne adresser', async () => {
    const ctx = await adminSetup();
    for (const url of ['/admin/erhverv', '/admin/erhverv/reception/efteraar', '/admin/erhverv/reception/efteraar/fjern']) {
      const res = await ctx.agent.get(url).expect(200);
      assert.match(res.headers['content-security-policy'], /script-src 'self'/);
      const main = mainOf(res.text);
      assert.doesNotMatch(main, /\sstyle="/, url);
      assert.doesNotMatch(main, /\son[a-z]+="/, url);
      assert.doesNotMatch(main, /<script\b/, url);
      assert.doesNotMatch(main, /(?:src|href|action)="(?:https?:)?\/\//, url);
      assert.match(res.text, /<link rel="stylesheet" href="\/css\/erhverv\.css">/);
      assert.doesNotMatch(plain(main), /undefined|NaN|\[object/, url);
      // Ordene fra ordlisten i 8.6 – og ingen opdigtede oplysninger
      assert.doesNotMatch(plain(main), /\bkurv|\bbestil|\bkøb|lejeforespørgsel|mest populære|12 34 56 78|hej@lysogloejer\.dk/i, url);
    }
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'erhverv.css'), 'utf8');
    for (const cls of ['erh-adm-sted', 'erh-adm-raekke', 'erh-adm-plads', 'erh-adm-billede', 'erh-adm-tom', 'erh-adm-om', 'erh-adm-eksempel', 'erh-adm-bekraeft']) {
      assert.match(css, new RegExp(`\\.${cls}\\b`), `stilarket mangler .${cls}`);
    }
  });

  test('en tom plads står som »Intet billede endnu« med »Tilføj« – uanset om rækken mangler eller bare er uden billede', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    db.run("DELETE FROM showcase WHERE area = 'reception' AND season = 'sommer'"); // rækken findes ikke
    db.run("UPDATE showcase SET image_url = '', caption = '' WHERE area = 'indgang' AND season = 'efteraar'"); // rækken er uden billede
    const html = await listPage(ctx);
    assert.equal(places(html).length, 12); // gitteret har stadig alle tolv pladser
    for (const [area, season, title] of [['reception', 'sommer', 'Reception – Sommer'], ['indgang', 'efteraar', 'Caféindgang – Efterår']]) {
      const p = placeOn(html, area, season);
      assert.equal(p.empty, true);
      assert.equal(p.src, null);
      assert.equal(p.caption, null);
      assert.match(p.text, /^Intet billede endnu /);
      assert.doesNotMatch(p.text, /Tegning fra demo-indholdet/);
      assert.deepEqual(p.action, { cls: 'btn btn-primary btn-small', href: placeUrl(area, season), text: `Tilføj et billede til ${title}` });
    }
    // Opsætningen er stadig knyttet til den tomme plads ved indgangen – og det kan ses
    assert.equal(placeOn(html, 'indgang', 'efteraar').package.name, 'Caféens indgang – efterår');
    assert.equal(placeOn(html, 'reception', 'sommer').package, null);
    assert.match(plain(mainOf(html)), /10 af 12 pladser har et billede\. 10 af billederne er tegninger/);
    assert.doesNotMatch(html, /\ssrc=""/);
    // Formularen til en tom plads kan hentes og beder om et billede
    const form = await ctx.agent.get(placeUrl('reception', 'sommer')).expect(200);
    assert.match(form.text, /<p class="erh-adm-tom erh-adm-tom-stor">Intet billede endnu<\/p>/);
    assert.match(form.text, /<label for="image">Vælg et billede<\/label>/);
    assert.doesNotMatch(form.text, /Fjern billedet/);
  });

  test('en skjult opsætning står med »(skjult)« – og rækker, siden ikke kender, vises ikke', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    db.run("UPDATE packages SET active = 0 WHERE slug = 'cafe-indgang-sommer'");
    db.run("INSERT INTO showcase (area, season, image_url, caption) VALUES ('lager', 'jul', '/img/seed/erhverv-indgang-jul.svg', 'Et ukendt sted')");
    db.run("INSERT INTO showcase (area, season, image_url, caption) VALUES ('indgang', 'vinter', '/img/seed/erhverv-indgang-jul.svg', 'En ukendt sæson')");
    const html = await listPage(ctx);
    assert.equal(places(html).length, 12);
    const p = placeOn(html, 'indgang', 'sommer');
    assert.deepEqual(p.package, { href: `/admin/pakker/${packageId(db, 'cafe-indgang-sommer')}`, name: 'Caféens indgang – sommer', hidden: true });
    assert.match(p.text, /\(skjult – billedet får ikke linket »Se opsætningen«\)/);
    assert.equal(placeOn(html, 'indgang', 'jul').package.hidden, false);
    assert.doesNotMatch(html, /Et ukendt sted|En ukendt sæson/);
  });
});

// ---------- Regneeksemplet ----------

describe('admin erhverv: sæsonaftalens regneeksempel', () => {
  // Designbeskrivelsens afsnit 9: »Erhverv: … og sæsonaftalens regneeksempel«. Tallene rettes her – det er de samme
  // indstillinger som under Indstillinger, så de to steder altid viser det samme.
  const EXAMPLE = '/admin/erhverv/regneeksempel';
  const example = (html) => {
    const card = html.match(/<section class="admin-card erh-adm-eksempel" id="regneeksempel"[^>]*>([\s\S]*?)<\/section>/);
    assert.ok(card, 'siden mangler regneeksemplet');
    const fields = formFields(card[1], EXAMPLE);
    return { html: card[1], values: Object.fromEntries(fields.filter(([n]) => n.startsWith('agreement_'))), text: plain(card[1]) };
  };
  const saveExample = async (ctx, values) => {
    const html = await listPage(ctx);
    return postForm(ctx.agent, EXAMPLE, withFields(formFields(html, EXAMPLE), values));
  };

  test('tre felter med de gældende tal, en ledetekst og en hjælpetekst hver – og hvad erhvervssiden viser nu', async () => {
    const ctx = await adminSetup();
    const html = await listPage(ctx);
    const ex = example(html);
    assert.deepEqual(ex.values, { agreement_price: '1795', agreement_areas: '2', agreement_shifts: '4' });
    const form = formHtml(ex.html, EXAMPLE);
    assert.match(form, /^<form class="erh-adm-eksempel-form" method="post" action="\/admin\/erhverv\/regneeksempel" novalidate>/);
    for (const [key, label] of [['agreement_price', 'Pris pr. måned (kr.)'], ['agreement_areas', 'Antal områder'], ['agreement_shifts', 'Årlige skift']]) {
      assert.match(form, new RegExp(`<label for="${key}">${escapeRe(label)}</label>`));
      // Et tekstfelt med taltastatur: et talfelt i browseren kan læse »1.795« som et decimaltal
      const tag = form.match(new RegExp(`<input [^>]*id="${key}"[^>]*>`))[0];
      assert.equal(attr(tag, 'type'), 'text');
      assert.equal(attr(tag, 'inputmode'), 'numeric');
      assert.equal(attr(tag, 'aria-describedby'), `${key}-hint`);
    }
    assert.match(plain(form), /Et helt tal fra 1 til 1\.000\.000\./);
    assert.match(ex.text, /På erhvervssiden nu: 1\.795 kr\. pr\. måned Eksempelpris inkl\. moms Gem/);
    assert.match(ex.html, /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    assert.match(ex.text, /De er et regneeksempel og ikke en fast pris\./);
    assert.match(form, /<button class="btn btn-primary btn-small" type="submit">Gem regneeksemplet<\/button>/);
    // »fra«-prisen i samme sammenligning: den billigste synlige erhvervsopsætning med en pris
    assert.match(ex.html, new RegExp(`<a href="/admin/pakker/${packageId(ctx.db, 'cafe-indgang-foraar')}">Caféens indgang – forår</a> til 475 kr\\.`));
  });

  test('gemt her: erhvervssiden og Indstillinger viser de nye tal – og »1.795« er 1.795 kr.', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const res = await saveExample(ctx, { agreement_price: '2.450', agreement_areas: ' 3 ', agreement_shifts: '6' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/admin/erhverv?gemt=regneeksempel#regneeksempel');
    assert.deepEqual(['agreement_price', 'agreement_areas', 'agreement_shifts'].map((k) => db.getSetting(k)), ['2450', '3', '6']);
    // Beskeden står ved regneeksemplet, hvor ejeren lander – ikke øverst på siden
    const list = (await agent.get('/admin/erhverv?gemt=regneeksempel').expect(200)).text;
    assert.match(example(list).html, /<p class="flash flash-success erh-adm-gemt" role="status">Regneeksemplet er gemt og står nu på erhvervssiden\.<\/p>/);
    assert.doesNotMatch(list, /<div class="flash flash-success"/);
    assert.deepEqual(example(list).values, { agreement_price: '2450', agreement_areas: '3', agreement_shifts: '6' });
    const side = plain(mainOf(await publicPage(ctx)));
    assert.match(side, /Op til 3 områder/);
    assert.match(side, /6 årlige skift/);
    assert.match(side, /regneeksempel: 2\.450 kr\. pr\. måned/);
    const indstillinger = await agent.get('/admin/indstillinger').expect(200);
    assert.match(indstillinger.text, /id="agreement_price" name="agreement_price"[^>]*value="2450"/);

    // Og omvendt: rettes tallene under Indstillinger, står de her
    const _csrf = await csrfOf(agent, '/admin/indstillinger');
    await postForm(agent, '/admin/indstillinger', [['_csrf', _csrf], ['agreement_price', '1.995'], ['agreement_areas', '2'], ['agreement_shifts', '4'], ['prices_approved', '1']]).expect(302);
    assert.equal(db.getSetting('agreement_price'), '1995'); // »1.995« er 1.995 kr. – ikke 2 kr.
    const ex = example(await listPage(ctx));
    assert.deepEqual(ex.values, { agreement_price: '1995', agreement_areas: '2', agreement_shifts: '4' });
    assert.match(ex.text, /På erhvervssiden nu: 1\.995 kr\. pr\. måned inkl\. moms Gem/);
    assert.doesNotMatch(ex.html, /Eksempelpris/);
  });

  test('tal, der ikke kan bruges, afvises ved feltet – intet gemmes, og det skrevne står der stadig', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = ['agreement_price', 'agreement_areas', 'agreement_shifts'].map((k) => db.getSetting(k));
    const res = await saveExample(ctx, { agreement_price: '1795,50', agreement_areas: '', agreement_shifts: 'mange' });
    assert.equal(res.status, 422);
    assert.deepEqual(['agreement_price', 'agreement_areas', 'agreement_shifts'].map((k) => db.getSetting(k)), before);
    const ex = example(res.text);
    assert.deepEqual(ex.values, { agreement_price: '1795,50', agreement_areas: '', agreement_shifts: 'mange' });
    const fejl = Object.fromEntries([...ex.html.matchAll(/<p class="error" id="(agreement_\w+)-fejl">([^<]+)<\/p>/g)].map((m) => [m[1], decode(m[2])]));
    assert.deepEqual(fejl, {
      agreement_price: 'Skriv et helt tal, fx 1.795.',
      agreement_areas: 'Skriv antallet af områder, fx 2.',
      agreement_shifts: 'Skriv antallet af årlige skift som et tal, fx 4.',
    });
    // Oversigten linker til felterne, og det første felt med en fejl får fokus
    assert.match(ex.html, /<div class="error-summary" role="alert">\s*<h3>Regneeksemplet blev ikke gemt\. Ret felterne, og prøv igen\.<\/h3>/);
    assert.deepEqual([...ex.html.matchAll(/<li><a href="#(agreement_\w+)">/g)].map((m) => m[1]), ['agreement_price', 'agreement_areas', 'agreement_shifts']);
    const price = ex.html.match(/<input [^>]*id="agreement_price"[^>]*>/)[0];
    assert.equal(attr(price, 'aria-invalid'), 'true');
    assert.equal(attr(price, 'aria-describedby'), 'agreement_price-fejl agreement_price-hint');
    assert.ok(hasAttr(price, 'autofocus'));
    assert.equal(count(ex.html, /\sautofocus/g), 1);
    // For store og for små tal
    const res2 = await saveExample(ctx, { agreement_price: '0', agreement_areas: '21', agreement_shifts: '13' });
    assert.equal(res2.status, 422);
    assert.deepEqual(Object.values(Object.fromEntries([...example(res2.text).html.matchAll(/<p class="error" id="(agreement_\w+)-fejl">([^<]+)<\/p>/g)].map((m) => [m[1], decode(m[2])]))), [
      'Skriv et tal fra 1 til 1.000.000.', 'Skriv et tal fra 1 til 20.', 'Skriv et tal fra 1 til 12.',
    ]);
    // Uden token: intet gemmes
    await postForm(ctx.agent, EXAMPLE, [['agreement_price', '999']]).expect(403);
    assert.equal(db.getSetting('agreement_price'), before[0]);
  });

  test('tomme eller ulæselige tal: ingen »0 kr.« og ingen »NaN« – og ingen »fra«-pris uden en erhvervsopsætning med pris', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    for (const [key, value] of [['agreement_price', ''], ['agreement_areas', 'mange'], ['agreement_shifts', '0']]) db.setSetting(key, value);
    db.run("UPDATE packages SET price = 0 WHERE slug LIKE 'cafe-indgang-%' OR slug = 'firmaets-indgang'");
    const ex = example(await listPage(ctx));
    assert.match(ex.text, /På erhvervssiden nu: ingen pris – siden skriver, at prisen står i tilbuddet Gem/);
    assert.doesNotMatch(ex.text, /\b0 kr\.|NaN|undefined/);
    assert.match(ex.text, /Engangsudsmykningen står uden »fra«-pris i sammenligningen/);
    assert.doesNotMatch(ex.html, /price-note/);
  });
});

// ---------- Formularen ----------

describe('admin erhverv: formularen til én plads', () => {
  test('felterne: billede, beskrivelse, billedtekst, opsætning og »Mærk som inspiration« – hvert med sin ledetekst', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    db.run("UPDATE packages SET active = 0 WHERE slug = 'julehuset'");
    const url = placeUrl('indgang', 'jul');
    const res = await ctx.agent.get(url).expect(200);
    const html = res.text;
    assert.match(html, /<title>Caféindgang – Jul – Administration – Lys og Løjer<\/title>/);
    assert.equal(count(html, /<h1\b/g), 1);
    assert.match(html, /<h1>Caféindgang – Jul<\/h1>/);
    assert.match(html, /<a class="btn-link" href="\/admin\/erhverv">← Erhvervsgalleriet<\/a>/);
    assert.match(html, /<a href="\/admin\/erhverv" aria-current="page">Erhverv<\/a>/);
    const form = formHtml(html, url);
    const tag = html.match(new RegExp(`<form\\b[^>]*\\saction="${escapeRe(url)}"[^>]*>`))[0];
    assert.equal(attr(tag, 'method'), 'post');
    assert.equal(attr(tag, 'enctype'), 'multipart/form-data');
    assert.ok(hasAttr(tag, 'novalidate'));
    // Det nuværende billede vises, som erhvervssiden viser det: med beskrivelse og mærke
    assert.match(form, /<img src="\/img\/seed\/erhverv-indgang-jul\.svg" alt="Caféindgang til jul: Grantræer med lys i krukker, en julekrans med lys på døren og lysende gaveæsker" width="800" height="600">/);
    assert.match(form, /<span class="mark mark-inspiration">Inspiration</);
    assert.match(plain(form), /Billedet er en tegning fra demo-indholdet\. Den er altid mærket »Inspiration« og bliver ikke slettet, når du skifter billede\./);

    // Hvert felt har en ledetekst, der peger på det, og en hjælpetekst
    const labels = Object.fromEntries([...form.matchAll(/<label for="([^"]+)">([\s\S]*?)<\/label>/g)].map((m) => [m[1], plain(m[2])]));
    assert.deepEqual(labels, {
      image: 'Nyt billede (erstatter det nuværende)', image_alt: 'Billedbeskrivelse', caption: 'Billedtekst', package_id: 'Tilknyttet opsætning',
    });
    for (const id of Object.keys(labels)) {
      const felt = fieldTag(form, id);
      assert.ok(felt, `feltet ${id} mangler`);
      assert.equal(attr(felt, 'name'), id);
      assert.equal(attr(felt, 'aria-describedby'), `${id}-hint`);
      assert.match(form, new RegExp(`<p class="hint" id="${id}-hint">`));
      assert.ok(!hasAttr(felt, 'required'), `${id}: fejl skal komme fra serveren`);
    }
    assert.equal(attr(fieldTag(form, 'image'), 'type'), 'file');
    assert.equal(attr(fieldTag(form, 'image'), 'accept'), 'image/jpeg,image/png,image/webp');
    assert.match(form, new RegExp(`<label class="check"><input type="checkbox" name="inspiration" value="1" ><span>${escapeRe(INSPIRATION)}</span></label>`));
    assert.match(form, /<button class="btn btn-primary btn-block" type="submit">Gem<\/button>/);

    // Felterne er udfyldt med det, der er gemt. Tegningen har ingen egen beskrivelse: den laves af sted, sæson og billedtekst.
    const fields = formFields(html, url);
    assert.deepEqual(fields.map(([n]) => n), ['_csrf', 'image_alt', 'caption', 'package_id']);
    assert.equal(valueOf(fields, 'image_alt'), '');
    assert.equal(valueOf(fields, 'caption'), 'Grantræer med lys i krukker, en julekrans med lys på døren og lysende gaveæsker');
    assert.equal(valueOf(fields, 'package_id'), String(packageId(db, 'cafe-indgang-jul')));
    assert.match(plain(form), /Står feltet tomt ved tegningen, bruges »Caféindgang til jul« og billedteksten\./);

    // Opsætningen vælges blandt alle – også de skjulte, som står med »(skjult)« – eller ingen
    const select = form.match(/<select id="package_id"[^>]*>([\s\S]*?)<\/select>/)[1];
    const options = [...select.matchAll(/<option value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/g)].map((m) => [m[1], plain(m[2])]);
    assert.deepEqual(options[0], ['', 'Ingen opsætning']);
    const all = db.all('SELECT id, name, active FROM packages');
    assert.equal(options.length, all.length + 1);
    for (const p of all) assert.deepEqual(options.find(([v]) => v === String(p.id)), [String(p.id), p.active ? p.name : `${p.name} (skjult)`]);
    assert.ok(options.some(([, text]) => text === 'Sneklædt julehus med figurer (skjult)') || options.some(([, text]) => / \(skjult\)$/.test(text)));
    assert.equal(count(select, /\sselected/g), 1);
    // Erhvervsopsætningerne står først
    assert.deepEqual([...select.matchAll(/<optgroup label="([^"]+)">/g)].map((m) => m[1]), ['Erhvervsopsætninger', 'Andre opsætninger']);
    const erhverv = select.slice(0, select.indexOf('<optgroup label="Andre opsætninger">'));
    assert.deepEqual(
      [...erhverv.matchAll(/<option value="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b),
      catalog.listPackages(db, { primaryGroup: 'erhverv', includeInactive: true }).map((p) => p.id).sort((a, b) => a - b),
    );
    // Vejen til at fjerne billedet går over et spørgsmål – ikke en knap, der sletter med det samme
    assert.match(html, /<a class="btn btn-danger btn-small" href="\/admin\/erhverv\/indgang\/jul\/fjern">Fjern billedet<\/a>/);
    assert.doesNotMatch(form, /fjern/i);
  });

  test('alle tolv pladser har deres egen formular med sted og sæson i overskriften', async () => {
    const ctx = await adminSetup();
    for (const [area, areaName] of Object.entries(catalog.AREAS)) {
      for (const [season, seasonName] of Object.entries(catalog.SEASONS)) {
        const res = await ctx.agent.get(placeUrl(area, season)).expect(200);
        assert.match(res.text, new RegExp(`<h1>${areaName} – ${seasonName}</h1>`));
        assert.match(res.text, new RegExp(`<form class="erh-adm-form" method="post" enctype="multipart/form-data" action="/admin/erhverv/${area}/${season}" novalidate>`));
        assert.match(res.text, new RegExp(`src="/img/seed/erhverv-${area}-${season}\\.svg"`));
      }
    }
  });

  test('kun billedteksten rettes: tegningen bliver stående, og erhvervssiden får den nye tekst – også i beskrivelsen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const flash = await saved(ctx, 'vindue', 'jul', { caption: '  Juletræ og   gaver\r\ni udstillingen ' });
    assert.equal(flash, 'Butiksvindue – Jul er gemt.');
    const r = row(db, 'vindue', 'jul');
    assert.equal(r.image_url, '/img/seed/erhverv-vindue-jul.svg');
    assert.equal(r.caption, 'Juletræ og gaver i udstillingen'); // én linje: linjeskift og flere mellemrum er ét mellemrum
    assert.equal(r.image_alt, '');
    const fig = figureOn(await publicPage(ctx), 'vindue', 'jul');
    assert.equal(fig.caption, 'Juletræ og gaver i udstillingen');
    assert.equal(fig.alt, 'Butiksvindue til jul: Juletræ og gaver i udstillingen');
    assert.equal(fig.mark, true);
    assert.equal(placeOn(await listPage(ctx), 'vindue', 'jul').caption, 'Juletræ og gaver i udstillingen');
    // De andre elleve pladser er urørte
    assert.equal(db.get("SELECT COUNT(*) AS n FROM showcase WHERE image_url LIKE '/img/seed/%' AND caption != ''").n, 12);
  });

  test('en tegning kan få sin egen beskrivelse – og mærket »Inspiration« kan ikke tages af den', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await saved(ctx, 'reception', 'foraar', { image_alt: 'Skranken med en buket tulipaner og grene i en gulvvase', inspiration: null });
    assert.equal(row(db, 'reception', 'foraar').image_alt, 'Skranken med en buket tulipaner og grene i en gulvvase');
    let fig = figureOn(await publicPage(ctx), 'reception', 'foraar');
    assert.equal(fig.alt, 'Skranken med en buket tulipaner og grene i en gulvvase');
    assert.equal(fig.mark, true);
    // Med flueben sker der heller ikke noget: tegningerne får ingen række i inspiration_images
    await saved(ctx, 'reception', 'foraar', { inspiration: '1' });
    assert.deepEqual(marked(db), []);
    // Tømmes feltet igen, laves beskrivelsen af sted, sæson og billedtekst
    await saved(ctx, 'reception', 'foraar', { image_alt: '' });
    fig = figureOn(await publicPage(ctx), 'reception', 'foraar');
    assert.equal(fig.alt, `Reception om foråret: ${row(db, 'reception', 'foraar').caption}`);
    assert.ok(fs.existsSync(path.join(SEED_DIR, 'erhverv-reception-foraar.svg')));
  });
});

// ---------- Upload ----------

describe('admin erhverv: upload af et billede', () => {
  test('et uploadet billede med beskrivelse vises på erhvervssiden – uden mærket »Inspiration«', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const flash = await saved(ctx, 'reception', 'jul', {
      image_alt: 'Vores reception med juletræ og gaver ved skranken', caption: 'Juletræ, gaver og en krans over skranken',
    }, [['image', 'reception.png']]);
    assert.equal(flash, 'Billedet til Reception – Jul er skiftet.');
    await settle();
    const r = row(db, 'reception', 'jul');
    assert.match(r.image_url, /^\/uploads\/\d+-[0-9a-f]+\.png$/);
    assert.equal(r.image_alt, 'Vores reception med juletræ og gaver ved skranken');
    assert.equal(r.caption, 'Juletræ, gaver og en krans over skranken');
    assert.deepEqual(uploads(ctx), [path.basename(r.image_url)]);
    await agent.get(r.image_url).expect(200).expect('Content-Type', /png/);
    assert.deepEqual(marked(db), []);
    // Tegningen, der stod der før, ligger stadig på disken
    assert.ok(fs.existsSync(path.join(SEED_DIR, 'erhverv-reception-jul.svg')));

    // Erhvervssiden: det nye billede, beskrivelsen og billedteksten – og intet mærke
    const side = await publicPage(ctx);
    const fig = figureOn(side, 'reception', 'jul');
    assert.equal(fig.src, r.image_url);
    assert.equal(fig.alt, 'Vores reception med juletræ og gaver ved skranken');
    assert.equal(fig.caption, 'Juletræ, gaver og en krans over skranken');
    assert.equal(fig.mark, false);
    assert.equal(figures(side).length, 12);
    assert.equal(figures(side).filter((f) => f.mark).length, 11);

    // Listen og formularen viser det samme
    const list = await listPage(ctx);
    const p = placeOn(list, 'reception', 'jul');
    assert.equal(p.src, r.image_url);
    assert.equal(p.alt, 'Vores reception med juletræ og gaver ved skranken');
    assert.equal(p.mark, false);
    assert.doesNotMatch(p.text, /Tegning fra demo-indholdet/);
    assert.match(plain(mainOf(list)), /12 af 12 pladser har et billede\. 11 af billederne er tegninger/);
    const form = await agent.get(placeUrl('reception', 'jul')).expect(200);
    assert.equal(valueOf(formFields(form.text, placeUrl('reception', 'jul')), 'image_alt'), 'Vores reception med juletræ og gaver ved skranken');
    assert.doesNotMatch(mainOf(form.text), /mark-inspiration|tegning fra demo-indholdet/);
    assert.match(plain(mainOf(form.text)), /Skriv en ny beskrivelse, når du skifter billede\./);
  });

  test('med »Mærk som inspiration« får det uploadede billede mærket – og fluebenet kan tages af igen', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    await saved(ctx, 'vindue', 'sommer', { image_alt: 'Et butiksvindue med sommerblomster', inspiration: '1' }, [['image', 'laant.png']]);
    const url = row(db, 'vindue', 'sommer').image_url;
    assert.deepEqual(marked(db), [url]);
    let fig = figureOn(await publicPage(ctx), 'vindue', 'sommer');
    assert.equal(fig.src, url);
    assert.equal(fig.mark, true);
    assert.equal(placeOn(await listPage(ctx), 'vindue', 'sommer').mark, true);
    // Formularen husker fluebenet
    const form = await agent.get(placeUrl('vindue', 'sommer')).expect(200);
    assert.match(form.text, /<input type="checkbox" name="inspiration" value="1" checked>/);
    assert.match(mainOf(form.text), /<span class="mark mark-inspiration">Inspiration</);

    // Gemmes pladsen igen uden at røre noget, bliver mærket stående
    await saved(ctx, 'vindue', 'sommer');
    assert.deepEqual(marked(db), [url]);
    // Uden flueben forsvinder mærket – billedet er det samme
    await saved(ctx, 'vindue', 'sommer', { inspiration: null });
    assert.deepEqual(marked(db), []);
    assert.equal(row(db, 'vindue', 'sommer').image_url, url);
    fig = figureOn(await publicPage(ctx), 'vindue', 'sommer');
    assert.equal(fig.mark, false);
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(url)]);
  });

  test('et nyt billede erstatter det gamle: det gamle upload slettes fra disken, og dets mærke følger ikke med', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await saved(ctx, 'indgang', 'foraar', { image_alt: 'Første foto af indgangen', inspiration: '1' }, [['image', 'et.png']]);
    const first = row(db, 'indgang', 'foraar').image_url;
    await settle();
    assert.ok(onDisk(ctx, first));
    assert.deepEqual(marked(db), [first]);

    const flash = await saved(ctx, 'indgang', 'foraar', { image_alt: 'Andet foto af indgangen', inspiration: null }, [['image', 'to.png']]);
    assert.equal(flash, 'Billedet til Caféindgang – Forår er skiftet.');
    const second = row(db, 'indgang', 'foraar').image_url;
    assert.notEqual(second, first);
    await settle();
    assert.equal(onDisk(ctx, first), false, 'det gamle upload ligger stadig på disken');
    assert.ok(onDisk(ctx, second));
    assert.deepEqual(uploads(ctx), [path.basename(second)]);
    assert.deepEqual(marked(db), []); // det gamle billedes mærke er ryddet væk, og det nye er ikke mærket
    const fig = figureOn(await publicPage(ctx), 'indgang', 'foraar');
    assert.deepEqual([fig.src, fig.alt, fig.mark], [second, 'Andet foto af indgangen', false]);
    // Opsætningen bag billedet er den samme som før
    assert.equal(fig.link.href, '/opsaetninger/cafe-indgang-foraar');

    // Og omvendt: det nye billede kan mærkes, mens det gamle mærke ikke kommer igen
    await saved(ctx, 'indgang', 'foraar', { image_alt: 'Tredje foto', inspiration: '1' }, [['image', 'tre.png']]);
    const third = row(db, 'indgang', 'foraar').image_url;
    await settle();
    assert.deepEqual(marked(db), [third]);
    assert.deepEqual(uploads(ctx), [path.basename(third)]);
  });

  test('et uploadet billede skal have en beskrivelse: formularen afvises, filen slettes igen, og det skrevne står der stadig', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = JSON.stringify(row(db, 'vindue', 'efteraar'));
    const jul = packageId(db, 'cafe-indgang-jul');
    const res = await save(ctx, 'vindue', 'efteraar', { caption: 'Græskar i hele vinduet', package_id: jul, inspiration: '1' }, [['image', 'vindue.png']]);
    assert.equal(res.status, 422);
    await settle();
    assert.deepEqual(uploads(ctx), [], 'det afviste billede ligger stadig på disken');
    assert.equal(JSON.stringify(row(db, 'vindue', 'efteraar')), before);
    assert.deepEqual(marked(db), []);

    // Fejlen står øverst og ved feltet, og feltet peger på den
    const html = res.text;
    assert.match(html, /<title>Butiksvindue – Efterår – Administration/);
    const fejl = errorsOf(html);
    assert.match(html, /<h2>Pladsen blev ikke gemt\. Ret felterne, og prøv igen\.<\/h2>/);
    assert.deepEqual(fejl.summary, [
      { id: 'image', text: 'Billede: Billedet blev ikke gemt – vælg det igen.' },
      { id: 'image_alt', text: 'Billedbeskrivelse: Beskriv kort, hvad billedet viser.' },
    ]);
    assert.deepEqual(fejl.at, { image: 'Billedet blev ikke gemt – vælg det igen.', image_alt: 'Beskriv kort, hvad billedet viser.' });
    const alt = fieldTag(html, 'image_alt');
    assert.equal(attr(alt, 'aria-describedby'), 'image_alt-fejl image_alt-hint');
    assert.equal(attr(alt, 'aria-invalid'), 'true');
    assert.equal(attr(fieldTag(html, 'image'), 'aria-describedby'), 'image-fejl image-hint');
    assert.equal(count(html, /\sautofocus/g), 1); // det første felt med en fejl får fokus
    assert.match(html, /<div class="field has-error"><label for="image_alt">/);

    // Det, der blev skrevet og valgt, står der stadig – og billedet på pladsen er det gamle
    const url = placeUrl('vindue', 'efteraar');
    const fields = formFields(html, url);
    assert.equal(valueOf(fields, 'caption'), 'Græskar i hele vinduet');
    assert.equal(valueOf(fields, 'package_id'), String(jul));
    assert.equal(valueOf(fields, 'inspiration'), '1');
    assert.equal(valueOf(fields, 'image_alt'), '');
    assert.match(formHtml(html, url), /<img src="\/img\/seed\/erhverv-vindue-efteraar\.svg"/);
    // Erhvervssiden er uændret
    assert.equal(figureOn(await publicPage(ctx), 'vindue', 'efteraar').src, '/img/seed/erhverv-vindue-efteraar.svg');

    // Rettes fejlen, og vælges billedet igen, gemmes det hele
    await post(ctx.agent, url, withFields(fields, { image_alt: 'Butiksvinduet med græskar og lyng' }), [['image', 'vindue.png']]).expect(302);
    const r = row(db, 'vindue', 'efteraar');
    assert.match(r.image_url, /^\/uploads\//);
    assert.deepEqual([r.image_alt, r.caption, r.package_id], ['Butiksvinduet med græskar og lyng', 'Græskar i hele vinduet', jul]);
    assert.deepEqual(marked(db), [r.image_url]);
  });

  test('tegningens beskrivelse kan ikke genbruges til et eget billede – og et uploadet billede kan ikke stå uden beskrivelse', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await saved(ctx, 'reception', 'sommer', { image_alt: 'Tegning af skranken med sommerblomster' });
    let res = await save(ctx, 'reception', 'sommer', {}, [['image', 'foto.png']]);
    assert.equal(res.status, 422);
    assert.equal(errorsOf(res.text).at.image_alt, 'Beskrivelsen hører til tegningen. Skriv, hvad dit eget billede viser.');
    assert.equal(row(db, 'reception', 'sommer').image_url, '/img/seed/erhverv-reception-sommer.svg');
    await saved(ctx, 'reception', 'sommer', { image_alt: 'Vores skranke med en stor buket' }, [['image', 'foto.png']]);
    const url = row(db, 'reception', 'sommer').image_url;

    // Beskrivelsen kan rettes senere, men ikke fjernes, så længe billedet er vores eget
    res = await save(ctx, 'reception', 'sommer', { image_alt: '   ' });
    assert.equal(res.status, 422);
    assert.deepEqual(errorsOf(res.text).at, { image_alt: 'Beskriv kort, hvad billedet viser.' });
    assert.equal(count(res.text, /Billedet blev ikke gemt/g), 0); // der var ikke valgt et billede
    assert.equal(row(db, 'reception', 'sommer').image_alt, 'Vores skranke med en stor buket');
    await saved(ctx, 'reception', 'sommer', { image_alt: 'Skranken set fra døren' });
    assert.deepEqual([row(db, 'reception', 'sommer').image_url, row(db, 'reception', 'sommer').image_alt], [url, 'Skranken set fra døren']);
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(url)]);
  });

  test('for lange tekster afvises ved feltet – de klippes ikke af', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = JSON.stringify(row(db, 'indgang', 'sommer'));
    const lang = 'Blomster '.repeat(23).trim(); // 206 tegn
    const beskrivelse = 'x'.repeat(301);
    const res = await save(ctx, 'indgang', 'sommer', { caption: lang, image_alt: beskrivelse });
    assert.equal(res.status, 422);
    assert.deepEqual(errorsOf(res.text).at, {
      image_alt: 'Billedbeskrivelsen må højst være 300 tegn. Du har skrevet 301.',
      caption: `Billedteksten må højst være 200 tegn. Du har skrevet ${lang.length}.`,
    });
    assert.deepEqual(errorsOf(res.text).summary.map((e) => e.id), ['image_alt', 'caption']);
    const fields = formFields(res.text, placeUrl('indgang', 'sommer'));
    assert.equal(valueOf(fields, 'caption'), lang);
    assert.equal(valueOf(fields, 'image_alt'), beskrivelse);
    assert.equal(JSON.stringify(row(db, 'indgang', 'sommer')), before);
    assert.match(res.text, /Højst 200 tegn\./);
    // Lige på grænsen går det
    await saved(ctx, 'indgang', 'sommer', { caption: 'a'.repeat(200), image_alt: 'b'.repeat(300) });
    assert.equal(row(db, 'indgang', 'sommer').caption.length, 200);
    assert.equal(row(db, 'indgang', 'sommer').image_alt.length, 300);
  });

  test('en fil, der ikke er et billede, gemmes ikke: fejlen står ved feltet, og pladsen beholder sit billede', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id'));
    for (const contentType of ['image/svg+xml', 'text/html', 'application/pdf', 'image/heic', 'constructor', '__proto__']) {
      const res = await save(ctx, 'indgang', 'jul', { image_alt: 'Et forsøg', caption: 'Ny tekst til billedet' }, [['image', 'fil.png', contentType]]);
      assert.equal(res.status, 422, contentType);
      assert.deepEqual(errorsOf(res.text).at, { image: 'Filen er ikke et billede, vi kan vise. Vælg en JPG-, PNG- eller WebP-fil.' }, contentType);
      assert.equal(valueOf(formFields(res.text, placeUrl('indgang', 'jul')), 'caption'), 'Ny tekst til billedet'); // det skrevne står der stadig
    }
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.equal(JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id')), before);
    // De fire typer, administrationen tager imod, gemmes med den rigtige endelse
    for (const [contentType, ext] of [['image/jpeg', '.jpg'], ['image/png', '.png'], ['image/webp', '.webp'], ['image/gif', '.gif']]) {
      await saved(ctx, 'indgang', 'jul', { image_alt: `Foto som ${ext}` }, [['image', 'foto.bin', contentType]]);
      assert.ok(row(db, 'indgang', 'jul').image_url.endsWith(ext), contentType);
    }
    await settle();
    assert.equal(uploads(ctx).length, 1); // hvert nyt billede har afløst det forrige
  });

  test('en html- eller svg-fil, der er omdøbt til .png, afvises ved feltet – filens første bytes afgør, om det er et billede', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const url = placeUrl('indgang', 'jul');
    const before = JSON.stringify(row(db, 'indgang', 'jul'));
    const fakes = [
      ['side.png', Buffer.from('<!DOCTYPE html><html><body>Hej</body></html>')],
      ['tegning.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>')],
      ['tom.png', Buffer.alloc(0)],
      ['kort.jpg', Buffer.from([0xff, 0xd8])],
    ];
    for (const [filename, bytes] of fakes) {
      const page = await ctx.agent.get(url).expect(200);
      let req = ctx.agent.post(url);
      for (const [name, value] of withFields(formFields(page.text, url), { image_alt: 'Et forsøg', caption: 'Ny tekst' })) req = req.field(name, String(value));
      const res = await req.attach('image', bytes, { filename, contentType: filename.endsWith('.jpg') ? 'image/jpeg' : 'image/png' });
      assert.equal(res.status, 422, filename);
      assert.deepEqual(errorsOf(res.text).at, { image: 'Filen er ikke et billede, vi kan vise. Vælg en JPG-, PNG- eller WebP-fil.' }, filename);
    }
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.equal(JSON.stringify(row(db, 'indgang', 'jul')), before);
    // Rigtige billeder af de fire typer tages imod
    const real = {
      'foto.jpg': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]),
      'foto.webp': Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]),
      'foto.gif': Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1'),
    };
    for (const [filename, bytes] of Object.entries(real)) {
      const page = await ctx.agent.get(url).expect(200);
      let req = ctx.agent.post(url);
      for (const [name, value] of withFields(formFields(page.text, url), { image_alt: `Foto som ${filename}` })) req = req.field(name, String(value));
      const type = { jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[filename.split('.').pop()];
      const res = await req.attach('image', bytes, { filename, contentType: type });
      assert.equal(res.status, 302, filename);
    }
  });

  test('for mange filer eller et alt for langt felt giver en forklaring på dansk – ikke »Der skete en fejl«', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id'));
    const errors = [];
    const original = console.error;
    console.error = (...args) => errors.push(args);
    try {
      const files = Array.from({ length: 13 }, (_, i) => ['image', `foto-${i}.png`]);
      const many = await save(ctx, 'vindue', 'jul', { image_alt: 'Mange billeder' }, files);
      assert.equal(many.status, 413);
      assert.match(many.text, /<h1[^>]*>Det fylder for meget<\/h1>/);
      assert.match(plain(many.text), /Formularen havde for mange billeder eller for meget tekst\./);
      const long = await save(ctx, 'vindue', 'jul', { caption: 'x'.repeat(2 * 1024 * 1024) });
      assert.equal(long.status, 413);
      assert.doesNotMatch(long.text, /Der skete en fejl/);
    } finally {
      console.error = original;
    }
    assert.deepEqual(errors, [], 'intet stakspor i loggen');
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.equal(JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id')), before);
  });

  test('kun ét billede pr. plads: det første under feltet »image« gemmes, og filer under andre navne slettes igen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await saved(ctx, 'vindue', 'foraar', { image_alt: 'Vinduet om foråret' }, [['image', 'et.png'], ['image', 'to.png'], ['billede', 'fremmed.png'], ['constructor', 'skaev.png']]);
    await settle();
    assert.deepEqual(uploads(ctx), [path.basename(row(db, 'vindue', 'foraar').image_url)]);
  });
});

// ---------- CSRF ----------

describe('admin erhverv: formularerne kræver sidens token', () => {
  test('uden token eller med et forkert: 403, intet er gemt, og ingen fil ligger tilbage', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const before = JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id'));
    const url = placeUrl('indgang', 'jul');
    const page = await agent.get(url).expect(200);
    for (const token of ['forkert', '', null]) {
      const fields = withFields(formFields(page.text, url), { _csrf: token, image_alt: 'Forfalsket', caption: 'Forfalsket tekst' });
      const res = await post(agent, url, fields, [['image', 'billede.png']]);
      assert.equal(res.status, 403, String(token));
      assert.match(res.text, /Siden er udløbet/);
      // Også som en almindelig formular uden filer
      const plainRes = await postForm(agent, url, fields);
      assert.equal(plainRes.status, 403, String(token));
    }
    // At fjerne et billede kræver også tokenet
    for (const fields of [[['bekraeft', '1']], [['_csrf', 'forkert'], ['bekraeft', '1']]]) {
      const res = await postForm(agent, `${url}/fjern`, fields);
      assert.equal(res.status, 403);
      assert.match(res.text, /Siden er udløbet/);
    }
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.equal(JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id')), before);
  });
});

// ---------- Fjern billedet ----------

describe('admin erhverv: fjern billedet', () => {
  test('først et spørgsmål på sin egen side – at se det ændrer ingenting, og uden bekræftelsen fjernes intet', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const before = JSON.stringify(row(db, 'indgang', 'jul'));
    const url = `${placeUrl('indgang', 'jul')}/fjern`;
    const res = await agent.get(url).expect(200);
    assert.match(res.text, /<title>Fjern billedet – Administration – Lys og Løjer<\/title>/);
    assert.equal(count(res.text, /<h1\b/g), 1);
    assert.match(res.text, /<h1>Vil du fjerne billedet\?<\/h1>/);
    const main = mainOf(res.text);
    assert.match(main, /<h2 id="fjern-title">Caféindgang – Jul<\/h2>/);
    // Tegningen bærer mærket »Inspiration« – også her
    assert.match(main, /<div class="media media-4x3 erh-adm-billede erh-adm-bekraeft-billede"><img src="\/img\/seed\/erhverv-indgang-jul\.svg" alt="Caféindgang til jul: [^"]+" width="120" height="90">\s*<span class="mark mark-inspiration">Inspiration</);
    const tekst = plain(main);
    assert.match(tekst, /Pladsen bliver tom og vises ikke på erhvervssiden, før den får et nyt billede\./);
    assert.match(tekst, /Billedet er en tegning fra demo-indholdet\. Den kan ikke vælges igen her i administrationen/);
    assert.match(tekst, /Opsætningen »Caféens indgang – jul« bliver ikke slettet og er stadig knyttet til pladsen\./);
    // To veje videre: ja (en formular med POST) og nej (et link tilbage)
    const tag = res.text.match(new RegExp(`<form\\b[^>]*\\saction="${escapeRe(url)}"[^>]*>`))[0];
    assert.equal(attr(tag, 'method'), 'post');
    assert.ok(hasAttr(tag, 'novalidate'));
    assert.deepEqual(formFields(res.text, url).map(([n, v]) => (n === '_csrf' ? n : `${n}=${v}`)), ['_csrf', 'bekraeft=1']);
    assert.match(main, /<button class="btn btn-danger" type="submit">Ja, fjern billedet<\/button>/);
    assert.match(main, /<a class="btn btn-ghost" href="\/admin\/erhverv\/indgang\/jul">Nej, behold billedet<\/a>/);
    assert.equal(JSON.stringify(row(db, 'indgang', 'jul')), before);

    // Uden feltet bekraeft (fx et link eller en formular et andet sted fra) spørges der igen
    const _csrf = valueOf(formFields(res.text, url), '_csrf');
    for (const fields of [[['_csrf', _csrf]], [['_csrf', _csrf], ['bekraeft', 'ja']], [['_csrf', _csrf], ['bekraeft', '1'], ['bekraeft', '0']]]) {
      const again = await postForm(agent, url, fields).expect(303);
      assert.equal(again.headers.location, url);
    }
    assert.equal(JSON.stringify(row(db, 'indgang', 'jul')), before);
    assert.equal(figures(await publicPage(ctx)).length, 12);
  });

  test('en tegning fjernes: pladsen bliver tom, erhvervssiden har ikke noget hul, og tegningen ligger stadig på disken', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    await removed(ctx, 'vindue', 'sommer');
    const list = await listPage(ctx);
    assert.match(list, /<div class="flash flash-success" role="status">Billedet er fjernet fra Butiksvindue – Sommer\. Pladsen er tom og vises ikke på erhvervssiden, før den får et nyt billede\.<\/div>/);
    const r = row(db, 'vindue', 'sommer');
    assert.deepEqual([r.image_url, r.image_alt, r.caption], ['', '', '']);
    assert.ok(fs.existsSync(path.join(SEED_DIR, 'erhverv-vindue-sommer.svg')), 'tegningen er slettet fra disken');
    await agent.get('/img/seed/erhverv-vindue-sommer.svg').expect(200);

    // Listen: pladsen er tom
    const p = placeOn(list, 'vindue', 'sommer');
    assert.equal(p.empty, true);
    assert.equal(p.action.text, 'Tilføj et billede til Butiksvindue – Sommer');
    assert.match(plain(mainOf(list)), /11 af 12 pladser har et billede\./);

    // Erhvervssiden: elleve billeder, butiksvinduet har tre sæsoner – ingen tom plads, intet tomt billede
    const side = await publicPage(ctx);
    const figs = figures(side);
    assert.equal(figs.length, 11);
    assert.deepEqual(figs.filter((f) => f.area === 'vindue').map((f) => f.season), ['foraar', 'efteraar', 'jul']);
    assert.doesNotMatch(side, /\ssrc=""/);
    assert.doesNotMatch(side, /erhverv-vindue-sommer/);
    const sted = side.match(/<section class="erh-sted" data-area="vindue"[^>]*>([\s\S]*?)<\/section>/)[1];
    assert.equal(count(sted, /<li>/g), 3);
    assert.equal(count(side, /<h1\b/g), 1);
    for (const f of figs) assert.ok(f.src && f.alt && f.link, `${f.area}/${f.season} er ikke komplet`);

    // Siden med spørgsmålet findes ikke for en tom plads: den sender til formularen
    const fjern = await agent.get(`${placeUrl('vindue', 'sommer')}/fjern`).expect(302);
    assert.equal(fjern.headers.location, placeUrl('vindue', 'sommer'));
    const _csrf = await csrfOf(agent, placeUrl('vindue', 'sommer'));
    await postForm(agent, `${placeUrl('vindue', 'sommer')}/fjern`, [['_csrf', _csrf], ['bekraeft', '1']]).expect(303).expect('Location', placeUrl('vindue', 'sommer'));
  });

  test('et uploadet billede fjernes: filen slettes fra disken, og dets mærke ryddes væk', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    await saved(ctx, 'reception', 'efteraar', { image_alt: 'Skranken med græskar', inspiration: '1' }, [['image', 'skranke.png']]);
    const url = row(db, 'reception', 'efteraar').image_url;
    await settle();
    assert.ok(onDisk(ctx, url));
    assert.deepEqual(marked(db), [url]);
    const sp = await agent.get(`${placeUrl('reception', 'efteraar')}/fjern`).expect(200);
    assert.match(plain(mainOf(sp.text)), /Billedfilen slettes og kan ikke hentes frem igen\./);
    assert.doesNotMatch(plain(mainOf(sp.text)), /tegning fra demo-indholdet|Opsætningen »/);

    await removed(ctx, 'reception', 'efteraar');
    await settle();
    assert.equal(onDisk(ctx, url), false);
    assert.deepEqual(uploads(ctx), []);
    assert.deepEqual(marked(db), []);
    await agent.get(url).expect(404);
    assert.equal(figures(await publicPage(ctx)).length, 11);
  });

  test('en tom plads får et nyt billede: den skal have et billede for at kunne gemmes – og står så på erhvervssiden igen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    await removed(ctx, 'indgang', 'jul');
    // Opsætningen er stadig knyttet til pladsen – forsiden viser fortsat sæsonens opsætning
    assert.equal(row(db, 'indgang', 'jul').package_id, packageId(db, 'cafe-indgang-jul'));
    assert.equal(catalog.showcasePackage(db, 'indgang', 'jul').slug, 'cafe-indgang-jul');

    // Uden billede kan pladsen ikke gemmes – teksten står der stadig
    let res = await save(ctx, 'indgang', 'jul', { image_alt: 'Indgangen med grantræer', caption: 'To grantræer og en krans' });
    assert.equal(res.status, 422);
    assert.deepEqual(errorsOf(res.text).at, { image: 'Vælg et billede. Pladsen vises først på erhvervssiden, når den har et billede.' });
    const fields = formFields(res.text, placeUrl('indgang', 'jul'));
    assert.deepEqual([valueOf(fields, 'image_alt'), valueOf(fields, 'caption')], ['Indgangen med grantræer', 'To grantræer og en krans']);
    assert.equal(valueOf(fields, 'package_id'), String(packageId(db, 'cafe-indgang-jul')));
    assert.equal(row(db, 'indgang', 'jul').image_url, '');
    // Et billede uden beskrivelse går heller ikke
    res = await save(ctx, 'indgang', 'jul', {}, [['image', 'jul.png']]);
    assert.equal(res.status, 422);
    assert.equal(errorsOf(res.text).at.image_alt, 'Beskriv kort, hvad billedet viser.');
    await settle();
    assert.deepEqual(uploads(ctx), []);

    const flash = await saved(ctx, 'indgang', 'jul', { image_alt: 'Indgangen med grantræer', caption: 'To grantræer og en krans' }, [['image', 'jul.png']]);
    assert.equal(flash, 'Billedet til Caféindgang – Jul er gemt og vises nu på erhvervssiden.');
    const side = await publicPage(ctx);
    assert.equal(figures(side).length, 12);
    const fig = figureOn(side, 'indgang', 'jul');
    assert.deepEqual([fig.src, fig.alt, fig.caption, fig.mark], [row(db, 'indgang', 'jul').image_url, 'Indgangen med grantræer', 'To grantræer og en krans', false]);
    assert.deepEqual(fig.link, { href: '/opsaetninger/cafe-indgang-jul', text: 'Se opsætningen: Caféens indgang – jul' });
    assert.equal(db.get('SELECT COUNT(*) AS n FROM showcase').n, 12); // samme række – ikke en ny
  });

  test('en plads uden række i databasen kan også få et billede', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    db.run("DELETE FROM showcase WHERE area = 'reception'");
    assert.equal(figures(await publicPage(ctx)).filter((f) => f.area === 'reception').length, 0);
    await saved(ctx, 'reception', 'efteraar', { image_alt: 'Receptionen om efteråret', caption: 'Lyng på skranken' }, [['image', 'ny.png']]);
    assert.equal(db.get("SELECT COUNT(*) AS n FROM showcase WHERE area = 'reception'").n, 1);
    const figs = figures(await publicPage(ctx)).filter((f) => f.area === 'reception');
    assert.deepEqual(figs.map((f) => [f.season, f.alt, f.caption]), [['efteraar', 'Receptionen om efteråret', 'Lyng på skranken']]);
    assert.equal(places(await listPage(ctx)).filter((p) => p.area === 'reception' && p.empty).length, 3);
  });
});

// ---------- Den tilknyttede opsætning ----------

describe('admin erhverv: opsætningen bag billedet', () => {
  test('med en opsætning får billedet »Se opsætningen« – og uden får det »Få et forslag«', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const firma = packageId(db, 'firmaets-indgang');
    assert.equal(figureOn(await publicPage(ctx), 'reception', 'jul').link.href, '#forslag');
    await saved(ctx, 'reception', 'jul', { package_id: firma });
    assert.equal(row(db, 'reception', 'jul').package_id, firma);
    assert.deepEqual(figureOn(await publicPage(ctx), 'reception', 'jul').link, { href: '/opsaetninger/firmaets-indgang', text: 'Se opsætningen: Pynt til firmaets indgang' });
    assert.deepEqual(placeOn(await listPage(ctx), 'reception', 'jul').package, { href: `/admin/pakker/${firma}`, name: 'Pynt til firmaets indgang', hidden: false });
    // »Ingen opsætning« fjerner linket igen
    await saved(ctx, 'reception', 'jul', { package_id: '' });
    assert.equal(row(db, 'reception', 'jul').package_id, null);
    assert.deepEqual(figureOn(await publicPage(ctx), 'reception', 'jul').link, { href: '#forslag', text: 'Få et forslag: Reception til jul' });
    assert.equal(placeOn(await listPage(ctx), 'reception', 'jul').package, null);
  });

  test('en skjult opsætning kan vælges, men giver ikke noget link – før den vises igen', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const pid = packageId(db, 'cafe-indgang-sommer');
    db.run('UPDATE packages SET active = 0 WHERE id = :id', { id: pid });
    const flash = await saved(ctx, 'vindue', 'sommer', { package_id: pid });
    assert.equal(flash, 'Butiksvindue – Sommer er gemt. Opsætningen »Caféens indgang – sommer« er skjult, så billedet får ikke linket »Se opsætningen«, før den vises igen.');
    assert.equal(row(db, 'vindue', 'sommer').package_id, pid);
    let side = await publicPage(ctx);
    assert.equal(figureOn(side, 'vindue', 'sommer').link.href, '#forslag');
    assert.equal(figureOn(side, 'indgang', 'sommer').link.href, '#forslag');
    assert.doesNotMatch(side, /cafe-indgang-sommer"/); // den skjulte opsætning linkes der ikke til
    assert.equal(placeOn(await listPage(ctx), 'vindue', 'sommer').package.hidden, true);
    // Formularen viser stadig valget
    const form = await ctx.agent.get(placeUrl('vindue', 'sommer')).expect(200);
    assert.match(form.text, new RegExp(`<option value="${pid}" selected>Caféens indgang – sommer \\(skjult\\)</option>`));

    db.run('UPDATE packages SET active = 1 WHERE id = :id', { id: pid });
    side = await publicPage(ctx);
    assert.equal(figureOn(side, 'vindue', 'sommer').link.href, '/opsaetninger/cafe-indgang-sommer');
    assert.equal(figureOn(side, 'indgang', 'sommer').link.href, '/opsaetninger/cafe-indgang-sommer');
  });

  test('slettes opsætningen i admin, står billedet uden link – og pladsen uden opsætning', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const pid = packageId(db, 'cafe-indgang-efteraar');
    const _csrf = await csrfOf(agent, `/admin/pakker/${pid}`);
    await postForm(agent, `/admin/pakker/${pid}/slet`, [['_csrf', _csrf]]).expect(302);
    assert.equal(row(db, 'indgang', 'efteraar').package_id, null);
    const fig = figureOn(await publicPage(ctx), 'indgang', 'efteraar');
    assert.deepEqual(fig.link, { href: '#forslag', text: 'Få et forslag: Caféindgang om efteråret' });
    assert.equal(fig.src, '/img/seed/erhverv-indgang-efteraar.svg'); // billedet står der stadig
    const p = placeOn(await listPage(ctx), 'indgang', 'efteraar');
    assert.equal(p.package, null);
    assert.match(p.text, /Ingen opsætning tilknyttet/);
    const form = await agent.get(placeUrl('indgang', 'efteraar')).expect(200);
    assert.equal(valueOf(formFields(form.text, placeUrl('indgang', 'efteraar')), 'package_id'), '');
    assert.doesNotMatch(form.text, new RegExp(`<option value="${pid}"`));
  });

  test('en opsætning, der er slettet, mens formularen stod åben, afvises ved feltet', async () => {
    const ctx = await adminSetup();
    const { db } = ctx;
    const before = JSON.stringify(row(db, 'reception', 'sommer'));
    const res = await save(ctx, 'reception', 'sommer', { package_id: 999999, caption: 'Ny tekst' });
    assert.equal(res.status, 422);
    assert.deepEqual(errorsOf(res.text).at, { package_id: 'Opsætningen findes ikke længere. Vælg en anden – eller »Ingen opsætning«.' });
    assert.equal(attr(fieldTag(res.text, 'package_id'), 'aria-invalid'), 'true');
    assert.equal(valueOf(formFields(res.text, placeUrl('reception', 'sommer')), 'caption'), 'Ny tekst');
    assert.equal(JSON.stringify(row(db, 'reception', 'sommer')), before);
  });
});

// ---------- Ukendte adresser ----------

describe('admin erhverv: ukendt sted eller sæson', () => {
  const UKENDTE = [
    'lager/jul', 'indgang/vinter', 'jul/indgang', 'INDGANG/JUL', 'indgang/jul/ekstra', 'constructor/jul', 'indgang/toString', '__proto__/__proto__',
    'hasOwnProperty/valueOf', 'indgang%20/jul', '1/1', '..%2F..%2Fetc/jul', `${'a'.repeat(300)}/jul`,
  ];

  test('siden findes ikke – hverken formularen eller spørgsmålet', async () => {
    const ctx = await adminSetup();
    for (const sti of UKENDTE) {
      for (const url of [`/admin/erhverv/${sti}`, `/admin/erhverv/${sti}/fjern`]) {
        const res = await ctx.agent.get(url);
        assert.equal(res.status, 404, url);
        assert.match(res.text, /Siden findes ikke/);
      }
    }
    await ctx.agent.get('/admin/erhverv/indgang').expect(404);
    await ctx.agent.get('/admin/erhverv/indgang/jul/fjern/igen').expect(404);
  });

  test('en formular sendt til en ukendt plads gemmer ingenting – heller ikke filen', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const before = JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id'));
    const _csrf = await csrfOf(agent, placeUrl('indgang', 'jul'));
    for (const sti of UKENDTE) {
      const res = await post(agent, `/admin/erhverv/${sti}`, [['_csrf', _csrf], ['image_alt', 'Fremmed'], ['caption', 'Fremmed']], [['image', 'fremmed.png']]);
      assert.equal(res.status, 404, sti);
      const fjern = await postForm(agent, `/admin/erhverv/${sti}/fjern`, [['_csrf', _csrf], ['bekraeft', '1']]);
      assert.equal(fjern.status, 404, sti);
    }
    await settle();
    assert.deepEqual(uploads(ctx), []);
    assert.equal(JSON.stringify(db.all('SELECT * FROM showcase ORDER BY id')), before);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM showcase').n, 12);
  });
});

// ---------- Fjendtlige værdier ----------

describe('admin erhverv: fjendtlige værdier', () => {
  const KODE = '<script>alert(1)</script><img src=x onerror=alert(2)> "citat" & \'tegn\'';

  test('kode i billedtekst og beskrivelse vises som tekst – i admin og på erhvervssiden', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    await saved(ctx, 'indgang', 'jul', { caption: KODE, image_alt: `Alt: ${KODE}` }, [['image', 'x.png']]);
    assert.equal(row(db, 'indgang', 'jul').caption, KODE);
    const sider = [await publicPage(ctx), await listPage(ctx), (await agent.get(placeUrl('indgang', 'jul')).expect(200)).text, (await agent.get(`${placeUrl('indgang', 'jul')}/fjern`).expect(200)).text];
    for (const html of sider) {
      assert.doesNotMatch(html, /<script>alert/);
      assert.doesNotMatch(html, /<img src=x/);
      assert.doesNotMatch(html, /onerror=alert\(2\)>/);
      assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    }
    const fig = figureOn(sider[0], 'indgang', 'jul');
    assert.equal(fig.caption, KODE);
    assert.equal(fig.alt, `Alt: ${KODE}`);
    assert.equal(placeOn(sider[1], 'indgang', 'jul').alt, `Alt: ${KODE}`);
    // Formularen kan gemmes igen uden at ændre teksten
    await saved(ctx, 'indgang', 'jul');
    assert.equal(row(db, 'indgang', 'jul').caption, KODE);
    assert.equal(row(db, 'indgang', 'jul').image_alt, `Alt: ${KODE}`);
  });

  test('skæve valg af opsætning afvises – og intet andet end et tal fra listen kan gemmes', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const jul = packageId(db, 'cafe-indgang-jul');
    for (const value of ['abc', '1 OR 1=1', `${jul}; DROP TABLE showcase`, '-1', '0', '1e3', `${jul}.0`, ' 12 34 ', '99999999999999999999', 'null', '__proto__', '[object Object]']) {
      const res = await save(ctx, 'indgang', 'jul', { package_id: value });
      assert.equal(res.status, 422, value);
      assert.match(errorsOf(res.text).at.package_id, /^Opsætningen findes ikke længere\./, value);
    }
    assert.equal(row(db, 'indgang', 'jul').package_id, jul);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM showcase').n, 12);

    // Felter sendt flere gange: det sidste gælder. Felter sendt som noget andet end tekst er tomme felter.
    const url = placeUrl('indgang', 'jul');
    const fields = formFields((await agent.get(url).expect(200)).text, url);
    await post(agent, url, withFields(fields, { caption: ['Første', 'Sidste'], package_id: ['abc', String(jul)] })).expect(302);
    assert.equal(row(db, 'indgang', 'jul').caption, 'Sidste');
    assert.equal(row(db, 'indgang', 'jul').package_id, jul);
    await post(agent, url, [...withFields(fields, { caption: null, image_alt: null, package_id: null }), ['caption[a]', 'x'], ['image_alt[__proto__]', 'y'], ['package_id[]', String(jul)], ['package_id[]', 'abc']]).expect(422);
    await post(agent, url, [...withFields(fields, { caption: null, image_alt: null }), ['caption[a]', 'x'], ['image_alt[__proto__][b]', 'y']]).expect(302);
    assert.equal(row(db, 'indgang', 'jul').caption, '');
    assert.equal(row(db, 'indgang', 'jul').image_alt, '');
    assert.doesNotMatch(await publicPage(ctx), /\[object Object\]/);
    assert.equal({}.b, undefined); // ingen egenskaber er sluppet ind på alle objekter
  });

  test('kun de felter, formularen har, kan ændre noget: sted, sæson, billedadresse og id kan ikke sendes med', async () => {
    const ctx = await adminSetup();
    const { db, agent } = ctx;
    const url = placeUrl('vindue', 'jul');
    const before = row(db, 'vindue', 'jul');
    const fields = formFields((await agent.get(url).expect(200)).text, url);
    await post(agent, url, [...fields, ['area', 'indgang'], ['season', 'foraar'], ['image_url', '/uploads/../../etc/passwd'], ['id', '1'], ['remove_image', '1'], ['bekraeft', '1']]).expect(302);
    assert.deepEqual(row(db, 'vindue', 'jul'), before);
    assert.equal(row(db, 'indgang', 'foraar').image_url, '/img/seed/erhverv-indgang-foraar.svg');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM showcase').n, 12);
    // En tekst på flere tusinde tegn vælter ikke siden: den afvises ved feltet og vises afkortet
    const res = await post(agent, url, withFields(fields, { caption: 'æ'.repeat(20000) }));
    assert.equal(res.status, 422);
    assert.match(errorsOf(res.text).at.caption, /^Billedteksten må højst være 200 tegn\. Du har skrevet 5000\.$/);
    assert.equal(valueOf(formFields(res.text, url), 'caption').length, 5000);
  });
});

// ---------- Datamodel og katalog ----------

describe('galleriets billedbeskrivelse i katalog og database', () => {
  test('kataloget bruger billedets egen beskrivelse, når den er udfyldt – ellers sted, sæson og billedtekst', () => {
    const { db } = setup();
    assert.equal(catalog.getShowcase(db, 'indgang', 'foraar').alt, 'Caféindgang om foråret: Plantekummer med påskeliljer og tulipaner og en forårskrans på døren');
    db.run("UPDATE showcase SET image_alt = 'Caféens dør med to plantekummer' WHERE area = 'indgang' AND season = 'foraar'");
    db.run("UPDATE showcase SET image_alt = '   ' WHERE area = 'indgang' AND season = 'sommer'"); // kun mellemrum tæller som tomt
    assert.equal(catalog.getShowcase(db, 'indgang', 'foraar').alt, 'Caféens dør med to plantekummer');
    assert.match(catalog.getShowcase(db, 'indgang', 'sommer').alt, /^Caféindgang om sommeren: /);
    const rows = catalog.listShowcase(db).flatMap((sted) => sted.rows);
    assert.equal(rows.find((r) => r.area === 'indgang' && r.season === 'foraar').alt, 'Caféens dør med to plantekummer');
    assert.equal(rows.filter((r) => r.alt.startsWith(`${r.areaName} `)).length, 11);
  });

  test('kolonnen image_alt kommer til ved åbning af en ældre database – og de gemte rækker er urørte', () => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lol-galleri-'));
    const file = path.join(dir, 'gammel.db');
    const old = openDb(file);
    // Tabellen, som den så ud, før administrationen af galleriet kom til
    old.exec(`DROP TABLE showcase;
      CREATE TABLE showcase (id INTEGER PRIMARY KEY, area TEXT NOT NULL, season TEXT NOT NULL, image_url TEXT NOT NULL DEFAULT '',
        caption TEXT NOT NULL DEFAULT '', package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL, UNIQUE(area, season));
      INSERT INTO showcase (area, season, image_url, caption) VALUES ('indgang', 'jul', '/uploads/eget.jpg', 'Ejerens egen tekst');`);
    old.close();
    const db = openDb(file);
    const cols = db.all('PRAGMA table_info(showcase)').map((c) => c.name);
    assert.ok(cols.includes('image_alt'));
    const r = db.get("SELECT * FROM showcase WHERE area = 'indgang' AND season = 'jul'");
    assert.deepEqual([r.image_url, r.caption, r.image_alt], ['/uploads/eget.jpg', 'Ejerens egen tekst', '']);
    assert.equal(catalog.getShowcase(db, 'indgang', 'jul').alt, 'Caféindgang til jul: Ejerens egen tekst');
    db.close();
    openDb(file).close(); // migrationen kan køre igen uden fejl
  });
});
