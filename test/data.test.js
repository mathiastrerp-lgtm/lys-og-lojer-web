'use strict';
// Datamodel, demo-indhold (seed v3) og opgradering fra version 1 og 2.
// De forventede værdier herunder er skrevet af efter designbeskrivelsens afsnit 3 og 4 – ikke hentet fra src/seed.js.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { DatabaseSync } = require('node:sqlite');

// Hjælperne sætter testenes faste dato (LYS_TODAY), før appen hentes.
const { setup } = require('./helpers');
const { createApp } = require('../src/app');
const { openDb } = require('../src/db');
const { SETTING_DEFAULTS: SETTINGS_NOW } = require('../src/mail');
const { seedIfEmpty, upgradeSeed } = require('../src/seed');
const { siteSettings, SETTING_DEFAULTS } = require('../src/mail');

const ROOT = path.join(__dirname, '..');
const IMG = (name) => `/img/seed/${name}.svg`;

// ---------- Hjælpere ----------

function freshDb() {
  const db = openDb(':memory:');
  assert.equal(seedIfEmpty(db), true);
  return db;
}

// Hele databasen som ét objekt: skema og alle rækker. Bruges til at se, at en ny åbning intet ændrer.
function snapshot(db) {
  const out = { schema: db.all("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name") };
  for (const t of db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")) {
    out[t.name] = db.all(`SELECT * FROM ${t.name} ORDER BY rowid`);
  }
  return JSON.parse(JSON.stringify(out));
}

// Al tekst i databasen – til at lede efter ord, der ikke må stå nogen steder.
const allText = (db) => JSON.stringify(snapshot(db));

// Indlæser en database, som den gamle kode efterlod den, og retter i den med gammelt skema – som admin ville have gjort.
function oldDatabase(fixture, edits = () => {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lol-seed-')), 'gammel.db');
  const raw = new DatabaseSync(file);
  raw.exec(fs.readFileSync(path.join(__dirname, 'fixtures', fixture), 'utf8'));
  raw.exec('PRAGMA foreign_keys = ON;');
  edits({
    exec: (sql) => raw.exec(sql),
    get: (sql) => raw.prepare(sql).get(),
    setting: (key, value) => raw.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value)),
  });
  assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), [], 'rettelserne i testen skal selv være gyldige');
  raw.close();
  return file;
}

// Åbner med den nye kode – på samme måde som appen gør ved opstart.
function openNew(file) {
  const db = openDb(file);
  const changed = seedIfEmpty(db);
  return { db, changed };
}

const one = (db, table, slug) => db.get(`SELECT * FROM ${table} WHERE slug = :slug`, { slug });
const occasionId = (db, slug) => one(db, 'occasions', slug).id;
const setting = (db, key) => db.get('SELECT value FROM settings WHERE key = :key', { key })?.value;

const productOccasions = (db, slug) => db.all(
  `SELECT o.slug FROM product_occasions po JOIN occasions o ON o.id = po.occasion_id
   WHERE po.product_id = (SELECT id FROM products WHERE slug = :slug) ORDER BY o.slug`, { slug },
).map((o) => o.slug);

// Opsætningens anledninger med den primære først og resten efter anledningernes rækkefølge.
function packageOccasions(db, slug) {
  const pk = one(db, 'packages', slug);
  return db.all(
    `SELECT o.slug FROM package_occasions po JOIN occasions o ON o.id = po.occasion_id
     WHERE po.package_id = :id ORDER BY o.id = :primary DESC, o.sort, o.name`, { id: pk.id, primary: pk.occasion_id },
  ).map((o) => o.slug);
}
const primaryOccasion = (db, slug) => db.get('SELECT o.slug FROM packages p JOIN occasions o ON o.id = p.occasion_id WHERE p.slug = :slug', { slug })?.slug ?? null;

const packageItems = (db, slug) => Object.fromEntries(db.all(
  `SELECT p.slug, pi.quantity FROM package_items pi JOIN products p ON p.id = pi.product_id
   WHERE pi.package_id = (SELECT id FROM packages WHERE slug = :slug)`, { slug },
).map((i) => [i.slug, i.quantity]));

// Tilvalg i den rækkefølge, de vises: [produkt, tekst, stk. pr. valg, ekstra borde pr. valg, kan vælges op til]
const packageAddons = (db, slug) => db.all(
  `SELECT p.slug, pa.label, pa.quantity, pa.adds_tables, pa.max_count FROM package_addons pa JOIN products p ON p.id = pa.product_id
   WHERE pa.package_id = (SELECT id FROM packages WHERE slug = :slug) ORDER BY pa.sort`, { slug },
).map((a) => [a.slug, a.label, a.quantity, a.adds_tables, a.max_count]);

const columns = (db, table) => Object.fromEntries(db.all(`PRAGMA table_info(${table})`).map((c) => [c.name, c]));
const keywordsOf = (row) => row.keywords.split(',').map((k) => k.trim());
const stepsOf = (guide) => guide.steps.split(/\n\s*\n/).map((s) => { const [heading, ...rest] = s.split('\n'); return { heading, text: rest.join('\n') }; });

// ---------- Det, designbeskrivelsen kræver (afsnit 3 og 4) ----------

// 3.1: slug → [navn, gruppe, sort, sæsonstart, sæsonslut]
const OCCASIONS = {
  jul: ['Jul', 'hoejtider', 1, '11-01', '12-31'],
  halloween: ['Halloween', 'hoejtider', 2, '09-15', '10-31'],
  paaske: ['Påske', 'hoejtider', 3, '02-15', '04-30'],
  fest: ['Fødselsdag og fest', 'fest', 4, '', ''],
  bryllup: ['Bryllup', 'bryllup', 5, '', ''],
  konfirmation: ['Konfirmation', 'fest', 6, '', ''],
  sommer: ['Have og sommer', 'have', 7, '05-01', '09-14'],
  erhverv: ['Erhverv', 'erhverv', 8, '', ''],
};

// 4.1: slug → [navn, pris, lager, placering, tåler regn, opsætning, anledninger]
const NEW_PRODUCTS = {
  borddekoration: ['Borddekoration til ét bord', 110, 30, 'begge', 0, 'ingen', ['konfirmation', 'bryllup', 'fest']],
  velkomstskilt: ['Velkomstskilt på staffeli', 295, 4, 'begge', 0, 'ingen', ['konfirmation', 'bryllup', 'fest']],
  fotobaggrund: ['Fotobaggrund med blomster og lys', 895, 2, 'indendoers', 0, 'mulig', ['konfirmation', 'bryllup', 'fest']],
  bryllupsbue: ['Bryllupsbue med blomster', 1195, 1, 'begge', 1, 'mulig', ['bryllup', 'konfirmation']],
  'styling-af-festen': ['Styling af festlokalet', 0, 5, 'begge', 0, 'ingen', ['bryllup', 'konfirmation', 'fest']],
  'plantekummer-foraar': ['Plantekummer med forårsblomster (sæt af 2)', 395, 4, 'udendoers', 1, 'ingen', ['erhverv']],
  'doerkrans-foraar': ['Forårskrans til døren', 145, 6, 'udendoers', 1, 'ingen', ['erhverv', 'paaske']],
  'plantekummer-sommer': ['Plantekummer med sommerblomster (sæt af 2)', 395, 4, 'udendoers', 1, 'ingen', ['erhverv', 'sommer']],
  blomsterguirlande: ['Blomsterguirlande til dør eller vindue, 3 m', 225, 4, 'begge', 1, 'mulig', ['erhverv', 'sommer', 'bryllup']],
  'plantekummer-efteraar': ['Plantekummer med lyng og græskar (sæt af 2)', 395, 4, 'udendoers', 1, 'ingen', ['erhverv', 'halloween']],
  'doerkrans-efteraar': ['Efterårskrans til døren', 145, 6, 'udendoers', 1, 'ingen', ['erhverv', 'halloween']],
  'grantraeer-i-krukker': ['Grantræer med lys i krukker (sæt af 2)', 445, 4, 'udendoers', 1, 'ingen', ['erhverv', 'jul']],
};

// 4.1, detaljer: mål, fri plads og søgeord
const PRODUCT_DETAILS = {
  borddekoration: { dimensions: 'Højde 28 cm · fylder ca. 40 × 25 cm på bordet', keywords: ['bordpynt', 'borddekorationer', 'bordopsats', 'pynt til bordet', 'konfirmationspynt'] },
  velkomstskilt: { dimensions: 'Højde 150 cm · bredde 60 cm', keywords: ['skilt', 'staffeli', 'velkommen', 'bordplan', 'velkomstområde'] },
  fotobaggrund: {
    dimensions: 'Bredde 220 cm · højde 220 cm · dybde 60 cm', clearance: 'Kræver 2,5 m fri væg og 2,4 m til loftet',
    keywords: ['fotovæg', 'backdrop', 'baggrund til billeder', 'photobooth', 'fotohjørne', 'selfievæg'],
  },
  bryllupsbue: {
    dimensions: 'Bredde 180 cm · højde 230 cm · dybde 50 cm', clearance: 'Fri passage 150 cm i bredden og 215 cm i højden',
    keywords: ['blomsterbue', 'vielsesbue', 'bue til indgang', 'portal', 'ceremonibue', 'lysbue'],
  },
  'styling-af-festen': { keywords: ['styling', 'pyntning', 'borddækning', 'hjælp til pynt', 'dekoratør'] },
};

// 4.1: eksisterende produkter efter seed v3 – alle anledninger
const OLD_PRODUCT_OCCASIONS = {
  'bordlys-led': ['fest', 'konfirmation', 'bryllup', 'sommer'],
  'lyskaede-20-m': ['fest', 'jul', 'bryllup', 'sommer'],
  lysbuer: ['fest', 'bryllup', 'sommer'],
  'julemand-180-cm': ['jul', 'erhverv'],
  'julekrans-med-lys': ['jul', 'erhverv'],
  'lysende-gaveaesker': ['jul', 'erhverv'],
  'juletrae-med-lys': ['jul', 'erhverv'],
  'oplyst-rensdyr': ['jul'],
  graeskarlygter: ['halloween'],
  'skelet-160-cm': ['halloween'],
  'lysende-spoegelse': ['halloween'],
  'spindelvaev-saet': ['halloween'],
  'paaskehare-120-cm': ['paaske'],
  'kaempe-paaskeaeg': ['paaske'],
  paasketrae: ['paaske'],
};

const BORDE = (max) => ['borddekoration', 'To ekstra borddekorationer', 2, 2, max];
// 4.2: de nye opsætninger i rækkefølge (sort 0–6 på en ny installation)
const NEW_PACKAGES = [
  {
    slug: 'bryllupspakke', name: 'Bryllupspakke med bue og velkomstområde', price: 2495, tables: 10, featured: 1, image: 'bryllupspakke', occasions: ['bryllup'],
    items: { bryllupsbue: 1, velkomstskilt: 1, 'bordlys-led': 1, borddekoration: 10 },
    addons: [BORDE(5), ['fotobaggrund', 'Tilføj fotobaggrund', 1, 0, 1], ['lysbuer', 'Tilføj lysbuer langs stien', 1, 0, 1]],
  },
  {
    slug: 'lille-festpakke', name: 'Lille festpakke til otte borde', price: 995, tables: 8, featured: 1, image: 'konfirmation-borde', occasions: ['konfirmation', 'fest'],
    items: { borddekoration: 8, velkomstskilt: 1 },
    addons: [BORDE(4), ['lyskaede-20-m', 'Tilføj lyskæde over bordene', 1, 0, 1]],
  },
  {
    slug: 'festpakke-fotobaggrund', name: 'Festpakke med fotobaggrund', price: 1795, tables: 8, featured: 1, image: 'festpakke-fotobaggrund', occasions: ['fest', 'konfirmation'],
    items: { borddekoration: 8, velkomstskilt: 1, fotobaggrund: 1 },
    addons: [BORDE(4), ['lyskaede-20-m', 'Tilføj lyskæde over bordene', 1, 0, 1]],
  },
  {
    slug: 'cafe-indgang-foraar', name: 'Caféens indgang – forår', price: 475, tables: 0, featured: 0, image: 'erhverv-indgang-foraar', occasions: ['erhverv'],
    items: { 'plantekummer-foraar': 1, 'doerkrans-foraar': 1 }, addons: [],
  },
  {
    slug: 'cafe-indgang-sommer', name: 'Caféens indgang – sommer', price: 545, tables: 0, featured: 0, image: 'erhverv-indgang-sommer', occasions: ['erhverv', 'sommer'],
    items: { 'plantekummer-sommer': 1, blomsterguirlande: 1 }, addons: [],
  },
  {
    slug: 'cafe-indgang-efteraar', name: 'Caféens indgang – efterår', price: 675, tables: 0, featured: 0, image: 'erhverv-indgang-efteraar', occasions: ['erhverv', 'halloween'],
    items: { 'plantekummer-efteraar': 1, 'doerkrans-efteraar': 1, graeskarlygter: 1 }, addons: [],
  },
  {
    slug: 'cafe-indgang-jul', name: 'Caféens indgang – jul', price: 745, tables: 0, featured: 0, image: 'erhverv-indgang-jul', occasions: ['erhverv', 'jul'],
    items: { 'grantraeer-i-krukker': 1, 'julekrans-med-lys': 1, 'lysende-gaveaesker': 1 },
    addons: [['juletrae-med-lys', 'Tilføj juletræ med lys indenfor', 1, 0, 1]],
  },
];

// 4.2: de gamle opsætninger i deres gamle rækkefølge – anledninger med den primære først
const OLD_PACKAGES = [
  ['sommerfest-lille-have', ['sommer', 'fest']],
  ['julehuset', ['jul']],
  ['firmaets-indgang', ['erhverv', 'jul']],
  ['uhyggelig-indkoersel', ['halloween']],
  ['paaskehaven', ['paaske']],
  ['havefesten', ['bryllup', 'sommer']],
];

const AREAS = ['indgang', 'vindue', 'reception'];
const SEASONS = ['foraar', 'sommer', 'efteraar', 'jul'];

// 4.4: slug → [titel, opsætning, produkt, billede]
const GUIDES = {
  'otte-konfirmationsborde': ['Sådan pynter du otte konfirmationsborde', 'lille-festpakke', null, 'konfirmation-borde'],
  'cafeindgang-fire-saesoner': ['Sådan får caféens indgang fire udtryk på et år', 'cafe-indgang-foraar', null, 'erhverv-indgang-foraar'],
  'placer-fotobaggrunden': ['Sådan placerer du en fotobaggrund', null, 'fotobaggrund', 'fotobaggrund'],
};

// 3.6 og 10: standardindstillinger
const SETTINGS = {
  frontpage_heading: 'Lej dekorationer til fest og erhverv i Roskilde',
  tagline: 'Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.',
  hero_image: '/img/seed/forside-hero.svg',
  hero_image_alt: 'Langbord i en have om aftenen med lyskæder, borddekorationer og en blomsterbue',
  email: '', phone: '', opening_hours: '', response_time: '',
  address: 'Roskilde', pickup_address: 'Roskilde',
  service_area: 'Roskilde og nærmeste omegn',
  prices_approved: '0',
  agreement_price: '1795', agreement_areas: '2', agreement_shifts: '4',
  about_heading: 'Vi har altid haft en svaghed for højtiderne',
  about_heading2: 'Derfor startede vi Pyntvognen',
  about_image: '/img/seed/om-os-have.svg',
  about_team_image: '/img/seed/krans.svg',
  date_change_note: 'Skriv til os så tidligt som muligt, hvis datoen ændrer sig. Er pynten ledig på den nye dato, flytter vi gerne bookingen. De præcise vilkår står i dit tilbud.',
  return_note: 'Du afleverer pynten samme sted, som du hentede den, på den sidste dag i lejeperioden. Har vi leveret, henter vi den igen efter aftale. Tør jord og sne af, og pak pynten i de kasser, den kom i.',
  delivery_note: 'Levering kræver et tilbud. Prisen afhænger af adressen.',
  setup_note: 'Opsætning og nedtagning kræver et tilbud. Prisen afhænger af omfanget.',
  deposit_note: 'Depositum betales ved afhentning eller levering og betales tilbage, når pynten er afleveret i god stand.',
  cvr: '',
};

// De gamle standardværdier, som den gamle admin gemte, når formularen blev gemt med tomme felter.
const OLD_DEFAULTS = {
  company_name: 'Lys og Løjer',
  frontpage_heading: 'Lej pynt til haven, indgangen og festen',
  tagline: 'Udlejning af pynt til jul, halloween, påske og fest',
  email: 'hej@lysogloejer.dk',
  phone: '12 34 56 78',
  address: 'Roskilde',
  pickup_address: 'Roskilde',
  opening_hours: 'Afhentning og aflevering efter aftale – typisk hverdage kl. 16–19 og lørdag kl. 10–13',
  cvr: '',
  delivery_note: 'Levering beregnes efter afstand. Du får prisen i vores bekræftelse, før noget er aftalt.',
  setup_note: 'Opsætning beregnes efter omfang. Du får prisen i vores bekræftelse.',
  deposit_note: 'Depositum betales ved afhentning eller levering og betales tilbage, når pynten er afleveret i god stand.',
  payment_note: 'Du betaler først, når vi har bekræftet lejen. Lejen betales senest ved afhentning eller levering med MobilePay eller bankoverførsel.',
  min_lead_days: '2',
  max_days: '90',
};

const FORBIDDEN = ['mest populære', '12 34 56 78', 'hej@lysogloejer.dk', 'lejeforespørgsel'];
// Påstande og løfter, vi ikke kan stå inde for (afsnit 1 »Fiasko«): popularitet, besparelse uden godkendte priser (3.2),
// levering uden tilbud (3.6) og den opdigtede adresse fra version 1.
const CLAIMS = ['populær', 'sikkert hit', 'Vi leverer', 'Lyskæden 1'];
const V1_ADDRESS = 'Lyskæden 1, 8000 Aarhus C';

function assertNoClaims(text, where) {
  for (const word of [...FORBIDDEN, ...CLAIMS]) assert.ok(!text.includes(word), `»${word}« må ikke stå ${where}`);
  assert.doesNotMatch(text, /\bspar/i, `en besparelse må ikke loves ${where}`);
}

// Det nye indhold skal være der efter både ny installation og opgradering.
function assertNewContent(db) {
  for (const [slug, [name, price, quantity, placement, weatherproof, setupOption, occasions]] of Object.entries(NEW_PRODUCTS)) {
    const p = one(db, 'products', slug);
    assert.ok(p, `produktet ${slug} mangler`);
    assert.deepEqual([p.name, p.price, p.quantity, p.placement, p.weatherproof, p.setup], [name, price, quantity, placement, weatherproof, setupOption], slug);
    assert.deepEqual([p.included_days, p.extra_day_price, p.deposit, p.needs_power, p.active], [0, 0, 0, 0, 1], `${slug}: lejeperiode efter aftale, intet depositum, ingen strøm`);
    assert.deepEqual(productOccasions(db, slug), [...occasions].sort(), `${slug}: anledninger`);
  }
  for (const pk of NEW_PACKAGES) {
    const row = one(db, 'packages', pk.slug);
    assert.ok(row, `opsætningen ${pk.slug} mangler`);
    assert.deepEqual([row.name, row.price, row.tables, row.featured, row.image_url], [pk.name, pk.price, pk.tables, pk.featured, IMG(pk.image)], pk.slug);
    assert.deepEqual([row.included_days, row.extra_day_price, row.deposit, row.active], [0, 0, 0, 1], `${pk.slug}: lejeperiode efter aftale, intet depositum`);
    assert.deepEqual(packageItems(db, pk.slug), pk.items, `${pk.slug}: indhold`);
    assert.deepEqual(packageAddons(db, pk.slug), pk.addons, `${pk.slug}: tilvalg`);
    assert.deepEqual(packageOccasions(db, pk.slug), pk.occasions, `${pk.slug}: anledninger med den primære først`);
  }
  assert.equal(db.get('SELECT COUNT(*) AS n FROM guides').n, 3);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM showcase').n, 12);
}

// Ingen opsætning må stå uden kobling: den primære anledning skal altid også stå i package_occasions.
function assertPackageOccasionsFilled(db) {
  const missing = db.all(
    `SELECT slug FROM packages p WHERE occasion_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM package_occasions po WHERE po.package_id = p.id AND po.occasion_id = p.occasion_id)`,
  );
  assert.deepEqual(missing, [], 'primær anledning mangler i package_occasions');
  const none = db.all('SELECT slug FROM packages p WHERE occasion_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM package_occasions po WHERE po.package_id = p.id)');
  assert.deepEqual(none, []);
}

// ---------- Ny installation ----------

describe('ny installation (seed v3)', () => {
  test('anledninger og grupper er som i designbeskrivelsen', () => {
    const db = freshDb();
    const rows = db.all('SELECT * FROM occasions ORDER BY sort');
    assert.deepEqual(rows.map((o) => o.slug), Object.keys(OCCASIONS));
    for (const o of rows) {
      assert.deepEqual([o.name, o.group_slug, o.sort, o.season_start, o.season_end], OCCASIONS[o.slug], o.slug);
      assert.equal(o.active, 1);
      for (const field of ['intro', 'hero_heading', 'hero_text', 'hero_image', 'card_image', 'button_label']) assert.ok(o[field], `${o.slug} mangler ${field}`);
    }
    assert.equal(one(db, 'occasions', 'fest').intro, 'Bordpynt, velkomstskilt og fotobaggrund til fødselsdagen og festen.');
    const sommer = one(db, 'occasions', 'sommer');
    assert.equal(sommer.hero_image, IMG('fest-hero'));
    assert.equal(sommer.hero_heading, 'Lys til sommerens fester');
  });

  test('de tolv nye produkter har navn, pris, lager, placering, anledninger, mål og søgeord', () => {
    const db = freshDb();
    assert.equal(db.get('SELECT COUNT(*) AS n FROM products').n, 27);
    assertNewContent(db);
    for (const slug of Object.keys(NEW_PRODUCTS)) {
      const p = one(db, 'products', slug);
      for (const field of ['summary', 'description', 'includes', 'keywords']) assert.ok(p[field].trim(), `${slug} mangler ${field}`);
      // Ét billede pr. produkt med samme navn som slug – og en dansk beskrivelse
      const images = db.all('SELECT url, alt FROM product_images WHERE product_id = :id ORDER BY sort', { id: p.id });
      assert.ok(images.length >= 1, `${slug} mangler billede`);
      if (slug !== 'styling-af-festen') assert.equal(images[0].url, IMG(slug));
      for (const img of images) assert.ok(img.alt.length > 15, `${slug}: billedet mangler beskrivelse`);
    }
    for (const [slug, d] of Object.entries(PRODUCT_DETAILS)) {
      const p = one(db, 'products', slug);
      if (d.dimensions) assert.equal(p.dimensions, d.dimensions, `${slug}: mål`);
      if (d.clearance) assert.equal(p.clearance, d.clearance, `${slug}: fri plads`);
      for (const k of d.keywords) assert.ok(keywordsOf(p).includes(k), `${slug} mangler søgeordet »${k}«`);
    }
    // Borddekorationen: lanterne med LED-lys, vase med kunstige blomster og bordløber på 2 m
    const bord = one(db, 'products', 'borddekoration');
    assert.match(bord.includes, /Lanterne med LED-lys/);
    assert.match(bord.includes, /Vase med kunstige blomster/);
    assert.match(bord.includes, /Bordløber, 2 m/);
    // Fotobaggrunden er fremhævet; de øvrige nye er ikke
    assert.deepEqual(db.all('SELECT slug FROM products WHERE featured = 1 AND sort < 20').map((p) => p.slug), ['fotobaggrund']);
    // Bryllupsbuen har to billeder
    assert.deepEqual(db.all("SELECT url FROM product_images WHERE product_id = (SELECT id FROM products WHERE slug = 'bryllupsbue') ORDER BY sort").map((i) => i.url), [IMG('bryllupsbue'), IMG('bryllupsbue-have')]);
    // Styling: pris og lejeperiode efter aftale, den aftalte tekst og billedet fra festpakken
    const styling = one(db, 'products', 'styling-af-festen');
    assert.equal(styling.description, 'Vi pynter lokalet før festen og tager pynten ned igen. Fortæl os om stedet og antallet af gæster, så sender vi et tilbud.');
    assert.equal(db.get('SELECT url FROM product_images WHERE product_id = :id', { id: styling.id }).url, IMG('festpakke-fotobaggrund'));
    // De nye produkter står først i kataloget, i designbeskrivelsens rækkefølge
    assert.deepEqual(db.all('SELECT slug FROM products ORDER BY sort, name LIMIT 12').map((p) => p.slug), Object.keys(NEW_PRODUCTS));
  });

  test('de eksisterende produkter har fået flere anledninger og søgeord', () => {
    const db = freshDb();
    for (const [slug, occasions] of Object.entries(OLD_PRODUCT_OCCASIONS)) {
      assert.ok(one(db, 'products', slug), `${slug} mangler`);
      assert.deepEqual(productOccasions(db, slug), [...occasions].sort(), slug);
    }
    assert.deepEqual(db.all("SELECT slug FROM products WHERE trim(keywords) = ''"), []);
    assert.deepEqual(keywordsOf(one(db, 'products', 'lysbuer')), ['lysbue', 'lysbuer', 'bue']);
    // De gamle produkter beholder lejeperiode og depositum
    const rensdyr = one(db, 'products', 'oplyst-rensdyr');
    assert.deepEqual([rensdyr.price, rensdyr.included_days, rensdyr.extra_day_price, rensdyr.deposit], [395, 14, 15, 300]);
  });

  test('de syv nye opsætninger har indhold, tilvalg, borde og anledninger med den primære først', () => {
    const db = freshDb();
    assert.equal(db.get('SELECT COUNT(*) AS n FROM packages').n, 13);
    assertNewContent(db);
    // Rækkefølge: de nye 0–6, de gamle fra 10
    assert.deepEqual(
      db.all('SELECT slug, sort FROM packages ORDER BY sort').map((p) => [p.slug, p.sort]),
      [...NEW_PACKAGES.map((p, i) => [p.slug, i]), ...OLD_PACKAGES.map(([slug], i) => [slug, 10 + i])],
    );
    for (const row of db.all('SELECT * FROM packages')) {
      for (const field of ['summary', 'description', 'situation', 'image_alt', 'keywords', 'space_needed', 'power_needed', 'setup_time']) {
        assert.ok(row[field].trim(), `${row.slug} mangler ${field}`);
      }
    }
    const lille = one(db, 'packages', 'lille-festpakke');
    assert.equal(lille.situation, 'Til konfirmation, fødselsdag og andre fester med op til otte borde');
    assert.equal(lille.not_included, 'Borde, stole, duge og service på billedet.');
    for (const k of ['konfirmationspakke', 'pynt til konfirmation', 'pynt til otte borde', 'pynt til 8 borde', 'bordpynt', 'konfirmationsfest']) {
      assert.ok(keywordsOf(lille).includes(k), `lille-festpakke mangler søgeordet »${k}«`);
    }
    assert.equal(one(db, 'packages', 'bryllupspakke').situation, 'Til bryllupper med op til ti borde – ved selvafhentning');
    // Fotobaggrund er ikke et tilvalg til den lille festpakke
    assert.ok(!packageAddons(db, 'lille-festpakke').some((a) => a[0] === 'fotobaggrund'));
  });

  test('de gamle opsætninger har fået nye anledninger og beholder indhold, tilvalg og priser', () => {
    const db = freshDb();
    for (const [slug, occasions] of OLD_PACKAGES) {
      assert.deepEqual(packageOccasions(db, slug), occasions, slug);
      assert.equal(primaryOccasion(db, slug), occasions[0], slug);
      assert.equal(one(db, 'packages', slug).tables, 0);
    }
    assert.deepEqual(packageItems(db, 'havefesten'), { 'lyskaede-20-m': 2, lysbuer: 1 });
    assert.deepEqual(packageAddons(db, 'julehuset'), [['lyskaede-20-m', 'Tilføj lyskæde til tagrenden', 1, 0, 1], ['oplyst-rensdyr', 'Tilføj et rensdyr mere', 1, 0, 1]]);
    const jul = one(db, 'packages', 'julehuset');
    assert.deepEqual([jul.name, jul.price, jul.included_days, jul.extra_day_price, jul.deposit], ['Jul i forhaven', 1095, 30, 30, 1000]);
    assertPackageOccasionsFilled(db);
  });

  test('erhvervsgalleriet har tolv billeder, og indgangen peger på sæsonens opsætning', () => {
    const db = freshDb();
    const rows = db.all('SELECT * FROM showcase');
    assert.equal(rows.length, 12);
    for (const area of AREAS) {
      for (const season of SEASONS) {
        const row = rows.find((r) => r.area === area && r.season === season);
        assert.ok(row, `${area}/${season} mangler`);
        assert.equal(row.image_url, IMG(`erhverv-${area}-${season}`));
        assert.ok(row.caption.length >= 20 && row.caption.length <= 110, `${area}/${season}: billedteksten skal være kort (${row.caption.length} tegn)`);
        const expected = area === 'indgang' ? one(db, 'packages', `cafe-indgang-${season}`).id : null;
        assert.equal(row.package_id, expected, `${area}/${season}: opsætning`);
      }
    }
    assert.equal(new Set(rows.map((r) => r.caption)).size, 12, 'hver række har sin egen billedtekst');
  });

  test('de tre guides har 4–5 korte trin med overskrift og peger på den rigtige vare', () => {
    const db = freshDb();
    const rows = db.all('SELECT * FROM guides ORDER BY sort');
    assert.deepEqual(rows.map((g) => g.slug), Object.keys(GUIDES));
    for (const g of rows) {
      const [title, pkg, product, image] = GUIDES[g.slug];
      assert.equal(g.title, title);
      assert.equal(g.package_id, pkg ? one(db, 'packages', pkg).id : null, `${g.slug}: opsætning`);
      assert.equal(g.product_id, product ? one(db, 'products', product).id : null, `${g.slug}: produkt`);
      assert.equal(g.image_url, IMG(image));
      assert.equal(g.active, 1);
      assert.ok(g.summary && g.image_alt, `${g.slug} mangler intro eller billedbeskrivelse`);
      // Lagringsformat (3.3): trin adskilt af en tom linje; første linje i hvert trin er trinets overskrift
      const parsed = stepsOf(g);
      assert.ok(parsed.length >= 4 && parsed.length <= 5, `${g.slug} har ${parsed.length} trin`);
      for (const s of parsed) {
        assert.ok(s.heading.length >= 5 && s.heading.length <= 60, `${g.slug}: overskriften »${s.heading}«`);
        assert.ok(s.text.length >= 20 && s.text.length <= 220 && !s.text.includes('\n'), `${g.slug}: trinnet »${s.heading}« skal være én kort tekst`);
      }
    }
    assert.match(one(db, 'guides', 'otte-konfirmationsborde').steps, /ti borde/);
    assert.match(one(db, 'guides', 'otte-konfirmationsborde').steps, /»To ekstra borddekorationer«/);
  });

  test('standardindstillingerne er som i afsnit 3.6, og kontaktoplysninger er tomme', () => {
    const db = freshDb();
    const s = siteSettings(db);
    for (const [key, value] of Object.entries(SETTINGS)) {
      assert.equal(SETTING_DEFAULTS[key], value, `standard for ${key}`);
      assert.equal(s[key], value, key);
    }
    assert.equal(s.company_name, 'Pyntvognen');
    // Betalingsteksten taler om tilbud – ikke om, at vi har bekræftet lejen
    assert.match(s.payment_note, /tilbud/);
    assert.doesNotMatch(s.payment_note, /bekræftet lejen/);
    // Kun det nødvendige er gemt i databasen; resten er standardværdier
    assert.deepEqual(db.all('SELECT key, value FROM settings ORDER BY key').map((r) => [r.key, r.value]), [['frontpage_occasion', 'auto'], ['seed_version', '3']]);
  });

  test('alle seed-billeder findes, og intet indhold bruger opdigtede oplysninger eller påstande', () => {
    const db = freshDb();
    const urls = new Set([
      ...db.all('SELECT url FROM product_images').map((r) => r.url),
      ...db.all('SELECT image_url AS url FROM packages').map((r) => r.url),
      ...db.all('SELECT image_url AS url FROM guides').map((r) => r.url),
      ...db.all('SELECT image_url AS url FROM showcase').map((r) => r.url),
      ...db.all('SELECT hero_image AS url FROM occasions UNION SELECT card_image FROM occasions').map((r) => r.url),
      SETTING_DEFAULTS.hero_image,
    ]);
    for (const url of urls) {
      assert.match(url, /^\/img\/seed\/[a-z0-9-]+\.svg$/);
      assert.ok(fs.existsSync(path.join(ROOT, 'public', url)), `billedet ${url} findes ikke`);
    }
    assertNoClaims(allText(db) + JSON.stringify(SETTING_DEFAULTS), 'i demo-indholdet');
    assert.equal(one(db, 'products', 'lysbuer').description, 'Buerne sættes over havegangen eller indgangen til teltet.');
    // Opsætningens tekst lover ingen besparelse – »Spar X kr.« vises først, når priserne er godkendt (3.2)
    assert.equal(one(db, 'packages', 'julehuset').description, 'Du får et samlet udtryk med lys, figurer og krans.');
    // Sæsonbåndets tekst lover ikke levering – levering kræver et tilbud (3.6)
    assert.match(one(db, 'occasions', 'jul').hero_text, /aflever det hele igen efter jul/);
    assert.doesNotMatch(one(db, 'products', 'julemand-180-cm').description, /hit/);
    assert.doesNotMatch(one(db, 'products', 'paaskehare-120-cm').description, /populær/);
    // Ingen billeder er mærket som inspiration i tabellen – seed-billederne kendes på adressen
    assert.equal(db.get('SELECT COUNT(*) AS n FROM inspiration_images').n, 0);
  });

  test('databasen hænger sammen, og seed og opgradering kan køres igen uden at ændre noget', () => {
    const db = freshDb();
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);
    const before = snapshot(db);
    assert.equal(seedIfEmpty(db), false);
    assert.equal(upgradeSeed(db), false);
    assert.deepEqual(snapshot(db), before);
    // Også når trin 3 tvinges til at køre igen, er »sørg for«-funktionerne uden virkning
    db.setSetting('seed_version', '2');
    assert.equal(upgradeSeed(db), true);
    assert.deepEqual(snapshot(db), before);
  });

  test('en ukendt reference i seed-data giver en fejl i stedet for at blive sprunget over', () => {
    // Uden anledningen »erhverv« kan erhvervsprodukterne ikke kobles – det skal kunne ses, ikke gemmes væk.
    const db = openDb(':memory:');
    const realRun = db.run;
    db.run = (sql, params) => (/INSERT INTO occasions/.test(sql) && params.slug === 'erhverv' ? { lastInsertRowid: 0 } : realRun(sql, params));
    assert.throws(() => seedIfEmpty(db), /ukendt anledning »erhverv«/);
    // Transaktionen er rullet tilbage: databasen er stadig tom
    assert.equal(db.get('SELECT COUNT(*) AS n FROM occasions').n, 0);
    assert.equal(setting(db, 'seed_version'), undefined);
  });

  test('siderne kan stadig vises med det nye indhold', async () => {
    const { agent, db } = setup();
    for (const url of ['/', '/pynt', '/opsaetninger', '/kontakt']) {
      const res = await agent.get(url);
      assert.equal(res.status, 200, url);
    }
    for (const p of db.all('SELECT slug FROM products')) assert.equal((await agent.get(`/pynt/${p.slug}`)).status, 200, p.slug);
    for (const p of db.all('SELECT slug FROM packages')) assert.equal((await agent.get(`/opsaetninger/${p.slug}`)).status, 200, p.slug);
    for (const o of db.all('SELECT slug FROM occasions')) assert.equal((await agent.get(`/pynt?anledning=${o.slug}`)).status, 200, o.slug);
  });
});

// ---------- Datamodel ----------

describe('datamodel (migration)', () => {
  const NEW_COLUMNS = {
    occasions: { group_slug: "''" },
    products: { keywords: "''" },
    packages: { keywords: "''", tables: '0', image_alt: "''" },
    package_addons: { quantity: '1', adds_tables: '0', max_count: '1' },
    inquiries: {
      company: "''", wants_takedown: '0', takedown_price: null, guests: null, tables: null, when_text: "''", context: "''", customer_mail_sent: '0', shop_mail_sent: '0',
    },
    inquiry_items: { note: "''", needs_quote: '0' },
  };

  for (const fixture of [null, 'seed-v1.sql', 'seed-v2.sql']) {
    test(`nye kolonner og tabeller findes ${fixture ? `efter opgradering fra ${fixture}` : 'på en ny database'}`, () => {
      const file = fixture ? oldDatabase(fixture) : ':memory:';
      const db = openDb(file);
      for (const [table, cols] of Object.entries(NEW_COLUMNS)) {
        const info = columns(db, table);
        for (const [name, dflt] of Object.entries(cols)) {
          assert.ok(info[name], `${table}.${name} mangler`);
          assert.equal(info[name].dflt_value, dflt, `${table}.${name}: standardværdi`);
          assert.equal(info[name].notnull, dflt === null ? 0 : 1, `${table}.${name}: NOT NULL`);
        }
      }
      for (const table of ['package_occasions', 'inspiration_images', 'guides', 'showcase']) assert.ok(Object.keys(columns(db, table)).length, `${table} mangler`);
      assert.deepEqual(Object.keys(columns(db, 'guides')), ['id', 'slug', 'title', 'summary', 'image_url', 'image_alt', 'steps', 'package_id', 'product_id', 'active', 'sort']);
      // image_alt er kommet til med administrationen af galleriet: billedets egen beskrivelse (tom = laves af sted, sæson og billedtekst)
      assert.deepEqual(Object.keys(columns(db, 'showcase')), ['id', 'area', 'season', 'image_url', 'caption', 'package_id', 'image_alt']);
      assert.equal(columns(db, 'showcase').image_alt.dflt_value, "''");
      assert.equal(columns(db, 'showcase').image_alt.notnull, 1);
      // Migrationen kan køre igen på den samme fil uden fejl
      if (fixture) { db.close(); openDb(file).close(); }
    });
  }

  test('en forespørgsel uden dato og en linje, der kræver tilbud, kan gemmes', () => {
    const db = freshDb();
    db.run(`INSERT INTO inquiries (ref, start_date, end_date, days, fulfilment, name, email, phone, company, when_text, context, guests, tables)
            VALUES ('LL-2026-0001', '', '', 0, 'aftale', 'Café Test', 'cafe@eksempel.dk', '11111111', 'Café Test ApS', 'Til foråret', 'Fra pakkefinderen: Konfirmation · Indendørs', 40, 10)`);
    db.run(`INSERT INTO inquiry_items (inquiry_id, kind, ref_id, name, quantity, unit_price, line_price, note, needs_quote)
            VALUES (1, 'agreement', 0, 'Sæsonaftale med 4 årlige skift', 1, 0, 0, 'Café eller restaurant · 2 områder · Forår, sommer, efterår og jul', 1)`);
    const inq = db.get('SELECT * FROM inquiries WHERE id = 1');
    assert.deepEqual([inq.wants_takedown, inq.takedown_price, inq.customer_mail_sent, inq.shop_mail_sent], [0, null, 0, 0]);
    assert.equal(db.get('SELECT needs_quote FROM inquiry_items WHERE inquiry_id = 1').needs_quote, 1);
  });

  test('slettes en primær anledning, bliver opsætningens første tilbageværende anledning primær', () => {
    const db = freshDb();
    // lille-festpakke: konfirmation (primær) + fest. festpakke-fotobaggrund: fest (primær) + konfirmation.
    db.run("DELETE FROM occasions WHERE slug = 'konfirmation'");
    assert.equal(primaryOccasion(db, 'lille-festpakke'), 'fest');
    assert.deepEqual(packageOccasions(db, 'lille-festpakke'), ['fest']);
    assert.equal(primaryOccasion(db, 'festpakke-fotobaggrund'), 'fest');
    // bryllupspakke har kun »bryllup« og står bagefter uden anledning; havefesten falder tilbage på »sommer«
    db.run("DELETE FROM occasions WHERE slug = 'bryllup'");
    assert.equal(one(db, 'packages', 'bryllupspakke').occasion_id, null);
    assert.deepEqual(packageOccasions(db, 'bryllupspakke'), []);
    assert.equal(primaryOccasion(db, 'havefesten'), 'sommer');
    // »Første« er den, der står først i anledningernes rækkefølge (sort) – uanset hvornår koblingen blev oprettet
    const id = one(db, 'packages', 'julehuset').id;
    db.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:id, :oid)', { id, oid: occasionId(db, 'erhverv') });
    db.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:id, :oid)', { id, oid: occasionId(db, 'paaske') });
    db.run("DELETE FROM occasions WHERE slug = 'jul'");
    assert.equal(primaryOccasion(db, 'julehuset'), 'paaske');
    // Opsætninger med en anden primær anledning er ikke berørt
    assert.equal(primaryOccasion(db, 'cafe-indgang-jul'), 'erhverv');
    assert.deepEqual(packageOccasions(db, 'cafe-indgang-jul'), ['erhverv']);
    assertPackageOccasionsFilled(db);
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);
  });
});

// ---------- Opgradering ----------

// Rettelser, som de ville se ud efter brug af den gamle admin. Virker på begge gamle skemaer.
function adminEdits(raw, { version }) {
  // Omdøbt opsætning og rettet pris
  raw.exec("UPDATE packages SET name = 'Vores julehave', price = 1195 WHERE slug = 'julehuset'");
  // Rettet pris, navn og lager på et produkt
  raw.exec("UPDATE products SET name = 'Stort rensdyr med lys', price = 425, quantity = 7 WHERE slug = 'oplyst-rensdyr'");
  // Egen anledning og egen opsætning
  raw.exec("INSERT INTO occasions (slug, name, intro, sort) VALUES ('nytaar', 'Nytår', 'Pynt til nytårsaften.', 9)");
  raw.exec(`INSERT INTO packages (slug, name, summary, price, included_days, occasion_id, sort)
            VALUES ('vores-egen', 'Vores egen opsætning', 'Sat sammen i admin', 500, 3, (SELECT id FROM occasions WHERE slug = 'nytaar'), 20)`);
  raw.exec(`INSERT INTO package_items (package_id, product_id, quantity)
            VALUES ((SELECT id FROM packages WHERE slug = 'vores-egen'), (SELECT id FROM products WHERE slug = 'lyskaede-20-m'), 2)`);
  // Fjernet tilvalg (tilvalg findes først fra version 2)
  if (version === 2) {
    raw.exec(`DELETE FROM package_addons WHERE package_id = (SELECT id FROM packages WHERE slug = 'julehuset')
              AND product_id = (SELECT id FROM products WHERE slug = 'oplyst-rensdyr')`);
  }
  // Indstillinger gemt i den gamle admin: tomme felter blev gemt som de gamle standardværdier
  for (const [key, value] of Object.entries(OLD_DEFAULTS)) {
    if (version === 1 && key === 'frontpage_heading') continue; // feltet kom i version 2
    raw.setting(key, value);
  }
  raw.setting('phone', '70 10 20 30'); // et rigtigt nummer, som ejeren selv har skrevet
  raw.setting('setup_note', 'Vi sætter gerne op. Ring og hør nærmere.');
  raw.setting('cvr', '12345678');
  raw.setting('max_days', '60');
  // Forsiden låst til »Fest og bryllup«
  raw.setting('frontpage_occasion', raw.get("SELECT id FROM occasions WHERE slug = 'fest'").id);
  // En forespørgsel fra før opgraderingen
  raw.exec(`INSERT INTO inquiries (ref, status, start_date, end_date, days, fulfilment, name, email, phone, subtotal)
            VALUES ('LL-2026-0001', 'bekraeftet', '2026-12-01', '2026-12-10', 10, 'afhentning', 'Tidligere Kunde', 'kunde@eksempel.dk', '11111111', 425)`);
  raw.exec(`INSERT INTO inquiry_items (inquiry_id, kind, ref_id, name, quantity, unit_price, line_price, deposit, components)
            VALUES (1, 'product', (SELECT id FROM products WHERE slug = 'oplyst-rensdyr'), 'Stort rensdyr med lys', 1, 425, 425, 300, '[]')`);
}

// Det, der skal gælde efter opgradering fra både version 1 og 2.
function assertUpgraded(db, { version }) {
  assert.equal(setting(db, 'seed_version'), '3');
  assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);

  // Intet, der er rettet i admin, er gået tabt
  const jul = one(db, 'packages', 'julehuset');
  assert.deepEqual([jul.name, jul.price], ['Vores julehave', 1195]);
  const rensdyr = one(db, 'products', 'oplyst-rensdyr');
  assert.deepEqual([rensdyr.name, rensdyr.price, rensdyr.quantity], ['Stort rensdyr med lys', 425, 7]);
  const nytaar = one(db, 'occasions', 'nytaar');
  assert.deepEqual([nytaar.name, nytaar.intro, nytaar.sort, nytaar.group_slug], ['Nytår', 'Pynt til nytårsaften.', 9, ''], 'egen anledning beholder tom gruppe');
  const egen = one(db, 'packages', 'vores-egen');
  assert.deepEqual([egen.name, egen.summary, egen.price, egen.included_days, egen.sort, egen.occasion_id], ['Vores egen opsætning', 'Sat sammen i admin', 500, 3, 20, nytaar.id]);
  assert.deepEqual(packageItems(db, 'vores-egen'), { 'lyskaede-20-m': 2 });
  assert.deepEqual(packageAddons(db, 'vores-egen'), []);
  const inq = db.get("SELECT * FROM inquiries WHERE ref = 'LL-2026-0001'");
  assert.deepEqual([inq.status, inq.name, inq.days, inq.subtotal, inq.company, inq.when_text, inq.wants_takedown, inq.guests], ['bekraeftet', 'Tidligere Kunde', 10, 425, '', '', 0, null]);
  assert.deepEqual(db.all('SELECT name, line_price, note, needs_quote FROM inquiry_items WHERE inquiry_id = :id', { id: inq.id }).map((i) => Object.values(i)), [['Stort rensdyr med lys', 425, '', 0]]);

  // Det nye indhold er kommet til
  assertNewContent(db);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM products').n, 27);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM packages').n, 14);
  for (const [slug, [name, group, sort, start, end]] of Object.entries(OCCASIONS)) {
    const o = one(db, 'occasions', slug);
    assert.deepEqual([o.name, o.group_slug, o.sort, o.season_start, o.season_end], [name, group, sort, start, end], `anledningen ${slug}`);
  }
  for (const [slug, occasions] of Object.entries(OLD_PRODUCT_OCCASIONS)) assert.deepEqual(productOccasions(db, slug), [...occasions].sort(), slug);
  assert.deepEqual(db.all("SELECT slug FROM products WHERE trim(keywords) = ''"), []);
  // De nye opsætninger får negative sort-værdier (−7 … −1), så de kommer før de gamle
  assert.deepEqual(db.all('SELECT slug, sort FROM packages WHERE sort < 0 ORDER BY sort').map((p) => [p.slug, p.sort]), NEW_PACKAGES.map((p, i) => [p.slug, i - 7]));
  assert.deepEqual(db.all('SELECT slug FROM packages ORDER BY sort, name LIMIT 7').map((p) => p.slug), NEW_PACKAGES.map((p) => p.slug));
  // … og de nye produkter kommer før de gamle – alle tolv, uden at dele plads med noget, der fandtes i forvejen
  assert.deepEqual(db.all('SELECT slug FROM products ORDER BY sort, name LIMIT 12').map((p) => p.slug), Object.keys(NEW_PRODUCTS));
  const newSorts = Object.keys(NEW_PRODUCTS).map((slug) => one(db, 'products', slug).sort);
  assert.deepEqual(db.all(`SELECT slug FROM products WHERE sort IN (${newSorts.join(',')}) ORDER BY sort`).map((p) => p.slug), Object.keys(NEW_PRODUCTS));

  // package_occasions er udfyldt for ALLE opsætninger – også den, der er oprettet i admin
  assertPackageOccasionsFilled(db);
  assert.deepEqual(packageOccasions(db, 'vores-egen'), ['nytaar']);
  for (const [slug, occasions] of OLD_PACKAGES) {
    assert.deepEqual(packageOccasions(db, slug), occasions, `${slug}: anledninger`);
    assert.equal(primaryOccasion(db, slug), occasions[0], `${slug}: primær anledning`);
  }

  // Sommersæsonen er flyttet fra den gamle »Fest og bryllup« til »Have og sommer« – og forsidens lås er fulgt med
  const fest = one(db, 'occasions', 'fest');
  const sommer = one(db, 'occasions', 'sommer');
  assert.equal(fest.intro, 'Bordpynt, velkomstskilt og fotobaggrund til fødselsdagen og festen.');
  assert.deepEqual([sommer.hero_heading, sommer.hero_image], ['Lys til sommerens fester', IMG('fest-hero')]);
  assert.equal(setting(db, 'frontpage_occasion'), String(sommer.id));

  // Indstillinger: pladsholdere er væk, det rigtige nummer er blevet, gamle standardtekster er skiftet ud
  const s = siteSettings(db);
  assert.equal(setting(db, 'phone'), '70 10 20 30');
  assert.equal(setting(db, 'email'), undefined, 'pladsholder-mailen skal slettes');
  assert.equal(setting(db, 'opening_hours'), undefined, 'de opdigtede åbningstider skal slettes');
  assert.deepEqual([s.phone, s.email, s.opening_hours], ['70 10 20 30', '', '']);
  assert.equal(setting(db, 'tagline'), SETTINGS.tagline);
  assert.equal(setting(db, 'delivery_note'), SETTINGS.delivery_note);
  assert.equal(setting(db, 'payment_note'), SETTING_DEFAULTS.payment_note);
  assert.equal(s.frontpage_heading, SETTINGS.frontpage_heading);
  assert.equal(setting(db, 'setup_note'), 'Vi sætter gerne op. Ring og hør nærmere.');
  assert.deepEqual([setting(db, 'cvr'), setting(db, 'max_days'), setting(db, 'min_lead_days'), setting(db, 'address')], ['12345678', '60', '2', 'Roskilde']);
  assert.equal(setting(db, 'deposit_note'), OLD_DEFAULTS.deposit_note);

  // Uændrede standardtekster har mistet påstandene
  assertNoClaims(allText(db), 'efter opgraderingen');
  assert.equal(one(db, 'products', 'lysbuer').description, 'Buerne sættes over havegangen eller indgangen til teltet.');
  assert.equal(jul.description, 'Du får et samlet udtryk med lys, figurer og krans.');
}

describe('opgradering fra version 2', () => {
  test('rettelser bevares, nyt indhold kommer til, og en ny åbning ændrer intet', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => adminEdits(raw, { version: 2 }));
    const { db, changed } = openNew(file);
    assert.equal(changed, true);
    assertUpgraded(db, { version: 2 });
    // Det fjernede tilvalg er ikke kommet tilbage, og det tilbageværende har fået standardværdier i de nye felter
    assert.deepEqual(packageAddons(db, 'julehuset'), [['lyskaede-20-m', 'Tilføj lyskæde til tagrenden', 1, 0, 1]]);
    assert.deepEqual(packageAddons(db, 'havefesten'), [['bordlys-led', 'Tilføj lanterner til bordene', 1, 0, 1]]);
    // De gamle produkter og opsætninger beholder deres plads og id
    assert.deepEqual(db.all('SELECT slug, sort FROM packages WHERE sort BETWEEN 0 AND 5 ORDER BY sort').map((p) => [p.slug, p.sort]), OLD_PACKAGES.map(([slug], i) => [slug, i]));
    assert.equal(one(db, 'products', 'bordlys-led').id, 1);
    assert.equal(one(db, 'packages', 'sommerfest-lille-have').id, 1);
    // Billedbeskrivelser til seed-billederne; den egne opsætning har intet billede og derfor ingen beskrivelse
    assert.equal(one(db, 'packages', 'julehuset').image_alt, 'Hus om aftenen med lyskæder, oplyst rensdyr og julemand i forhaven');
    assert.equal(one(db, 'packages', 'vores-egen').image_alt, '');

    const before = snapshot(db);
    db.close();
    const again = openNew(file);
    assert.equal(again.changed, false);
    assert.deepEqual(snapshot(again.db), before);
    again.db.close();
  });

  test('en uberørt database fra version 2 ender med samme katalog som en ny installation', () => {
    const { db } = openNew(oldDatabase('seed-v2.sql'));
    const fresh = freshDb();
    // Kun rækkefølgen (sort) af produkter og opsætninger er bevidst forskellig; alt andet er ens
    const rows = (d, sql) => d.all(sql).map((r) => JSON.stringify(r));
    const same = (sql) => assert.deepEqual(rows(db, sql), rows(fresh, sql), sql);
    same('SELECT id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, weatherproof, clearance, keywords FROM products ORDER BY id');
    same('SELECT id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, image_alt, occasion_id, featured, active, situation, space_needed, power_needed, setup_time, not_included, keywords, tables FROM packages ORDER BY id');
    same('SELECT * FROM occasions ORDER BY id');
    same('SELECT * FROM product_occasions ORDER BY product_id, occasion_id');
    same('SELECT * FROM package_occasions ORDER BY package_id, occasion_id');
    same('SELECT * FROM package_items ORDER BY package_id, product_id');
    same('SELECT * FROM package_addons ORDER BY package_id, product_id');
    same('SELECT product_id, url, alt, sort FROM product_images ORDER BY product_id, sort');
    same('SELECT * FROM guides ORDER BY id');
    same('SELECT * FROM showcase ORDER BY id');
    same('SELECT * FROM settings ORDER BY key');
  });

  test('pladsholder-telefonen slettes, mens en rigtig mail og egne tekster bliver stående', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      for (const [key, value] of Object.entries(OLD_DEFAULTS)) raw.setting(key, value);
      raw.setting('email', 'kontakt@eksempel.dk');
      raw.setting('opening_hours', 'Hverdage kl. 9–16');
      raw.setting('tagline', 'Pynt til hele året');
      raw.setting('frontpage_heading', 'Velkommen til Lys og Løjer');
      raw.setting('payment_note', 'Betaling ved afhentning.');
    });
    const { db } = openNew(file);
    assert.equal(setting(db, 'phone'), undefined, 'pladsholder-telefonen skal slettes');
    assert.equal(siteSettings(db).phone, '');
    assert.equal(setting(db, 'email'), 'kontakt@eksempel.dk');
    assert.equal(setting(db, 'opening_hours'), 'Hverdage kl. 9–16');
    assert.equal(setting(db, 'tagline'), 'Pynt til hele året');
    assert.equal(setting(db, 'frontpage_heading'), 'Velkommen til Lys og Løjer');
    assert.equal(setting(db, 'payment_note'), 'Betaling ved afhentning.');
    assert.equal(setting(db, 'delivery_note'), SETTINGS.delivery_note);
    assert.equal(setting(db, 'setup_note'), SETTINGS.setup_note);
    // Forsiden var ikke låst og er det stadig ikke
    assert.equal(setting(db, 'frontpage_occasion'), 'auto');
  });

  test('en rettet »Fest og bryllup« beholder navn, tekst og sæson, og »Have og sommer« oprettes uden sæson', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("UPDATE occasions SET name = 'Fest i haven', intro = 'Vores egen tekst.', season_start = '05-15', season_end = '09-01', hero_image = '/uploads/vores-fest.jpg' WHERE slug = 'fest'");
      raw.setting('frontpage_occasion', raw.get("SELECT id FROM occasions WHERE slug = 'fest'").id);
    });
    const { db } = openNew(file);
    const fest = one(db, 'occasions', 'fest');
    assert.deepEqual([fest.name, fest.intro, fest.season_start, fest.season_end, fest.hero_image, fest.group_slug], ['Fest i haven', 'Vores egen tekst.', '05-15', '09-01', '/uploads/vores-fest.jpg', 'fest']);
    const sommer = one(db, 'occasions', 'sommer');
    assert.deepEqual([sommer.name, sommer.season_start, sommer.season_end, sommer.group_slug], ['Have og sommer', '', '', 'have']);
    // »sommer« er oprettet fra seed-konstanterne og deler ikke det uploadede billede
    assert.equal(sommer.hero_image, IMG('fest-hero'));
    // Sæsonen blev ikke flyttet, så forsidens lås bliver, hvor den var
    assert.equal(setting(db, 'frontpage_occasion'), String(fest.id));
  });

  test('kun navnet er rettet: sæsonen flyttes stadig, og forsidens lås følger med', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("UPDATE occasions SET name = 'Havefest' WHERE slug = 'fest'");
      raw.setting('frontpage_occasion', raw.get("SELECT id FROM occasions WHERE slug = 'fest'").id);
    });
    const { db } = openNew(file);
    const fest = one(db, 'occasions', 'fest');
    assert.deepEqual([fest.name, fest.season_start, fest.season_end], ['Havefest', '', '']);
    assert.equal(fest.intro, 'Bordpynt, velkomstskilt og fotobaggrund til fødselsdagen og festen.');
    const sommer = one(db, 'occasions', 'sommer');
    assert.deepEqual([sommer.season_start, sommer.season_end], ['05-01', '09-14']);
    assert.equal(setting(db, 'frontpage_occasion'), String(sommer.id));
  });

  test('en primær anledning, der er rettet i admin, flyttes ikke, og rettede tekster overskrives ikke', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("INSERT INTO occasions (slug, name, sort) VALUES ('firmafest', 'Firmafest', 9)");
      raw.exec("UPDATE packages SET occasion_id = (SELECT id FROM occasions WHERE slug = 'firmafest') WHERE slug = 'havefesten'");
      raw.exec("UPDATE packages SET occasion_id = (SELECT id FROM occasions WHERE slug = 'paaske') WHERE slug = 'firmaets-indgang'");
      raw.exec("UPDATE packages SET description = 'Vores mest populære juleopsætning. Og vi har selv skrevet videre.' WHERE slug = 'julehuset'");
      raw.exec("UPDATE products SET description = 'Egen tekst om lysbuerne.' WHERE slug = 'lysbuer'");
      raw.exec("DELETE FROM product_occasions WHERE product_id = (SELECT id FROM products WHERE slug = 'juletrae-med-lys')");
    });
    const { db } = openNew(file);
    assert.deepEqual(packageOccasions(db, 'havefesten'), ['firmafest']);
    assert.deepEqual(packageOccasions(db, 'firmaets-indgang'), ['paaske']);
    // Den, der ikke er rettet, flyttes som planlagt
    assert.deepEqual(packageOccasions(db, 'sommerfest-lille-have'), ['sommer', 'fest']);
    assert.equal(one(db, 'packages', 'julehuset').description, 'Vores mest populære juleopsætning. Og vi har selv skrevet videre.');
    assert.equal(one(db, 'products', 'lysbuer').description, 'Egen tekst om lysbuerne.');
    // Kun den anledning, der er ny i version 3, kommer til – den kobling, ejeren fjernede, kommer ikke tilbage
    assert.deepEqual(productOccasions(db, 'juletrae-med-lys'), ['erhverv']);
    assertPackageOccasionsFilled(db);
  });

  test('opgraderingen går ikke i stå, når noget af demo-indholdet er slettet i admin – og det slettede kommer ikke tilbage', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("DELETE FROM occasions WHERE slug IN ('halloween', 'fest')");
      raw.exec("DELETE FROM products WHERE slug IN ('graeskarlygter', 'bordlys-led', 'lysende-spoegelse')");
      raw.exec("DELETE FROM packages WHERE slug = 'paaskehaven'");
    });
    const { db } = openNew(file);
    assert.equal(setting(db, 'seed_version'), '3');
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);
    assertPackageOccasionsFilled(db);
    // En sletning er også en rettelse: intet af det slettede er genskabt
    for (const slug of ['halloween', 'fest']) assert.equal(one(db, 'occasions', slug), undefined, `anledningen ${slug} må ikke komme tilbage`);
    for (const slug of ['graeskarlygter', 'bordlys-led', 'lysende-spoegelse']) assert.equal(one(db, 'products', slug), undefined, `produktet ${slug} må ikke komme tilbage`);
    assert.equal(one(db, 'packages', 'paaskehaven'), undefined);
    // Det, der er nyt i version 3, er kommet til: 4 anledninger, 12 produkter og 7 opsætninger
    assert.deepEqual(db.all('SELECT slug FROM occasions ORDER BY sort').map((o) => o.slug), ['jul', 'paaske', 'bryllup', 'konfirmation', 'sommer', 'erhverv']);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM products').n, 15 - 3 + 12);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM packages').n, 6 - 1 + 7);
    for (const slug of Object.keys(NEW_PRODUCTS)) assert.ok(one(db, 'products', slug), slug);
    for (const pk of NEW_PACKAGES) assert.ok(one(db, 'packages', pk.slug), pk.slug);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM guides').n, 3);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM showcase').n, 12);
    // Koblinger til det slettede springes over
    assert.deepEqual(productOccasions(db, 'borddekoration'), ['bryllup', 'konfirmation']);
    assert.deepEqual(productOccasions(db, 'plantekummer-efteraar'), ['erhverv']);
    assert.deepEqual(packageOccasions(db, 'cafe-indgang-efteraar'), ['erhverv']);
    assert.deepEqual(packageOccasions(db, 'lille-festpakke'), ['konfirmation']);
    // Den primære anledning er slettet: den næste på listen bliver primær
    assert.deepEqual(packageOccasions(db, 'festpakke-fotobaggrund'), ['konfirmation']);
    // En ny opsætning, der mangler en del, oprettes uden delen og skjult – så ejeren kan tage stilling, før den vises
    assert.deepEqual(packageItems(db, 'cafe-indgang-efteraar'), { 'plantekummer-efteraar': 1, 'doerkrans-efteraar': 1 });
    assert.equal(one(db, 'packages', 'cafe-indgang-efteraar').active, 0);
    assert.deepEqual(packageItems(db, 'bryllupspakke'), { bryllupsbue: 1, velkomstskilt: 1, borddekoration: 10 });
    assert.equal(one(db, 'packages', 'bryllupspakke').active, 0);
    // De nye opsætninger, der har alle dele, er aktive
    for (const slug of ['lille-festpakke', 'festpakke-fotobaggrund', 'cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-jul']) {
      assert.equal(one(db, 'packages', slug).active, 1, slug);
    }
    // De opsætninger, der mistede deres anledning, står stadig uden – vi gætter ikke på ejerens vegne
    assert.equal(one(db, 'packages', 'havefesten').occasion_id, null);
    assert.deepEqual(packageOccasions(db, 'havefesten'), []);
    // Ingen holder sommersæsonen: den flyttes kun fra en »Fest og bryllup«, der stadig findes (3.1)
    const sommer = one(db, 'occasions', 'sommer');
    assert.deepEqual([sommer.season_start, sommer.season_end], ['', '']);
    // En ny åbning ændrer intet – det slettede kommer heller ikke tilbage anden gang
    const before = snapshot(db);
    db.close();
    const again = openNew(file);
    assert.equal(again.changed, false);
    assert.deepEqual(snapshot(again.db), before);
    again.db.close();
  });
});

// ---------- Opgradering: ejerens rettelser, sletninger og egne rækker ----------

const seedVersionOf = (db) => setting(db, 'seed_version');

describe('opgradering: påstande og opdigtede oplysninger i standardteksterne', () => {
  for (const fixture of ['seed-v1.sql', 'seed-v2.sql']) {
    test(`uændrede standardtekster mister påstandene (${fixture})`, () => {
      const { db } = openNew(oldDatabase(fixture));
      assertNoClaims(allText(db), 'efter opgraderingen');
      const fresh = freshDb();
      // De fire tekster er de samme som på en ny installation
      assert.equal(one(db, 'products', 'paaskehare-120-cm').description, one(fresh, 'products', 'paaskehare-120-cm').description);
      assert.equal(one(db, 'products', 'julemand-180-cm').description, one(fresh, 'products', 'julemand-180-cm').description);
      assert.equal(one(db, 'packages', 'julehuset').description, one(fresh, 'packages', 'julehuset').description);
      assert.equal(one(db, 'occasions', 'jul').hero_text, one(fresh, 'occasions', 'jul').hero_text);
    });
  }

  test('tekster, ejeren selv har rettet, overskrives ikke – heller ikke når de ligner', () => {
    const edits = {
      'paaskehare-120-cm': 'Haren er populær hos os. Det har vi selv skrevet.',
      'julemand-180-cm': 'Julemanden er et sikkert hit – skrevet af ejeren.',
    };
    const file = oldDatabase('seed-v2.sql', (raw) => {
      for (const [slug, text] of Object.entries(edits)) raw.exec(`UPDATE products SET description = '${text}' WHERE slug = '${slug}'`);
      raw.exec("UPDATE occasions SET hero_text = 'Vi leverer i hele Roskilde – det har vi aftalt.' WHERE slug = 'jul'");
    });
    const { db } = openNew(file);
    for (const [slug, text] of Object.entries(edits)) assert.equal(one(db, 'products', slug).description, text);
    assert.equal(one(db, 'occasions', 'jul').hero_text, 'Vi leverer i hele Roskilde – det har vi aftalt.');
  });

  test('den opdigtede adresse fra version 1 slettes, så standarden »Roskilde« gælder', () => {
    // Den gamle admin gemte standardværdien for hvert tomt felt – i version 1 var adressen en pladsholder.
    const file = oldDatabase('seed-v1.sql', (raw) => {
      raw.setting('address', V1_ADDRESS);
      raw.setting('pickup_address', ` ${V1_ADDRESS} `);
    });
    const { db } = openNew(file);
    assert.equal(setting(db, 'address'), undefined);
    assert.equal(setting(db, 'pickup_address'), undefined);
    const s = siteSettings(db);
    assert.deepEqual([s.address, s.pickup_address], ['Roskilde', 'Roskilde']);
    assert.ok(!allText(db).includes('8000 Aarhus'));
  });

  test('en rigtig adresse bliver stående – også når kun den ene er rettet', () => {
    const file = oldDatabase('seed-v1.sql', (raw) => {
      raw.setting('address', 'Algade 12, 4000 Roskilde');
      raw.setting('pickup_address', V1_ADDRESS);
    });
    const { db } = openNew(file);
    assert.equal(setting(db, 'address'), 'Algade 12, 4000 Roskilde');
    assert.equal(setting(db, 'pickup_address'), undefined);
    assert.equal(siteSettings(db).pickup_address, 'Roskilde');
  });

  test('ingen offentlig side viser den opdigtede adresse efter opgraderingen', async () => {
    const file = oldDatabase('seed-v1.sql', (raw) => { raw.setting('address', V1_ADDRESS); raw.setting('pickup_address', V1_ADDRESS); });
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-data-'));
    const app = createApp({ dbPath: file, dataDir, adminPassword: 'hemmelig', sessionSecret: 'test', transport: { sendMail: async () => ({}) } });
    const agent = request.agent(app);
    for (const url of ['/', '/kontakt', '/saadan-fungerer-det', '/opsaetninger/julehuset', '/pynt/lysbuer']) {
      const res = await agent.get(url).redirects(1);
      assert.equal(res.status, 200, url);
      assert.ok(!res.text.includes('Lyskæden 1') && !res.text.includes('8000 Aarhus'), `${url} viser den opdigtede adresse`);
    }
    app.locals.db.close();
  });
});

describe('opgradering: det, ejeren har slettet, kommer ikke tilbage', () => {
  test('version 1: slettede opsætninger, produkter og anledninger genskabes ikke – kun det nye kommer til', () => {
    const file = oldDatabase('seed-v1.sql', (raw) => {
      raw.exec('DELETE FROM packages');
      raw.exec("DELETE FROM products WHERE slug IN ('lyskaede-20-m', 'skelet-160-cm')");
      raw.exec("DELETE FROM occasions WHERE slug = 'paaske'");
    });
    const { db, changed } = openNew(file);
    assert.equal(changed, true);
    assert.equal(seedVersionOf(db), '3');
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);
    assertPackageOccasionsFilled(db);
    // De fire opsætninger fra version 1 er væk – og bliver væk
    for (const slug of ['julehuset', 'uhyggelig-indkoersel', 'paaskehaven', 'havefesten']) assert.equal(one(db, 'packages', slug), undefined, slug);
    for (const slug of ['lyskaede-20-m', 'skelet-160-cm']) assert.equal(one(db, 'products', slug), undefined, slug);
    assert.equal(one(db, 'occasions', 'paaske'), undefined);
    // Det, der kom til i version 2 og 3, oprettes: 2 + 7 opsætninger og 1 + 12 produkter
    assert.deepEqual(
      db.all('SELECT slug FROM packages ORDER BY slug').map((p) => p.slug),
      ['firmaets-indgang', 'sommerfest-lille-have', ...NEW_PACKAGES.map((p) => p.slug)].sort(),
    );
    assert.equal(db.get('SELECT COUNT(*) AS n FROM products').n, 14 - 2 + 1 + 12);
    assert.ok(one(db, 'products', 'bordlys-led'));
    // »Sommerfest i en lille have« mangler lyskæden: oprettet uden den og skjult; den har sin nye primære anledning
    assert.deepEqual(packageItems(db, 'sommerfest-lille-have'), { 'bordlys-led': 1 });
    assert.equal(one(db, 'packages', 'sommerfest-lille-have').active, 0);
    assert.deepEqual(packageOccasions(db, 'sommerfest-lille-have'), ['sommer', 'fest']);
    // »Pynt til firmaets indgang« har alle dele og er aktiv
    assert.equal(one(db, 'packages', 'firmaets-indgang').active, 1);
    assert.deepEqual(packageOccasions(db, 'firmaets-indgang'), ['erhverv', 'jul']);
    // Tilvalg, der peger på et slettet produkt, springes over
    assert.deepEqual(packageAddons(db, 'lille-festpakke'), [BORDE(4)]);
    assert.deepEqual(packageAddons(db, 'sommerfest-lille-have').map((a) => a[0]), ['lysbuer', 'bordlys-led']);
    // Koblingen til den slettede anledning springes over
    assert.deepEqual(productOccasions(db, 'doerkrans-foraar'), ['erhverv']);

    const before = snapshot(db);
    db.close();
    const again = openNew(file);
    assert.equal(again.changed, false);
    assert.deepEqual(snapshot(again.db), before);
    again.db.close();
  });

  test('version 2: slettet opsætning, produkt og anledning genskabes ikke', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("DELETE FROM packages WHERE slug IN ('paaskehaven', 'uhyggelig-indkoersel')");
      raw.exec("DELETE FROM products WHERE slug IN ('skelet-160-cm', 'paaskehare-120-cm')");
      raw.exec("DELETE FROM occasions WHERE slug = 'paaske'");
    });
    const { db } = openNew(file);
    for (const slug of ['paaskehaven', 'uhyggelig-indkoersel']) assert.equal(one(db, 'packages', slug), undefined, slug);
    for (const slug of ['skelet-160-cm', 'paaskehare-120-cm']) assert.equal(one(db, 'products', slug), undefined, slug);
    assert.equal(one(db, 'occasions', 'paaske'), undefined);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM packages').n, 6 - 2 + 7);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM products').n, 15 - 2 + 12);
    // Alle nye opsætninger har deres dele og er aktive
    for (const pk of NEW_PACKAGES) {
      assert.deepEqual(packageItems(db, pk.slug), pk.items, pk.slug);
      assert.equal(one(db, 'packages', pk.slug).active, 1, pk.slug);
    }
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);
  });

  test('et skjult produkt bliver ikke vist i en ny, aktiv opsætning', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => raw.exec("UPDATE products SET active = 0 WHERE slug = 'graeskarlygter'"));
    const { db } = openNew(file);
    // Opsætningen har alle sine dele, men er skjult, til ejeren har set på den
    assert.deepEqual(packageItems(db, 'cafe-indgang-efteraar'), { 'plantekummer-efteraar': 1, 'doerkrans-efteraar': 1, graeskarlygter: 1 });
    assert.equal(one(db, 'packages', 'cafe-indgang-efteraar').active, 0);
    assert.equal(one(db, 'products', 'graeskarlygter').active, 0);
    assert.equal(one(db, 'packages', 'cafe-indgang-jul').active, 1);
  });

  test('anledninger, ejeren har fjernet fra et gammelt produkt, kommer ikke tilbage – kun de nye fra version 3 kommer til', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("DELETE FROM product_occasions WHERE product_id = (SELECT id FROM products WHERE slug = 'lyskaede-20-m') AND occasion_id = (SELECT id FROM occasions WHERE slug = 'jul')");
      raw.exec("DELETE FROM product_occasions WHERE product_id = (SELECT id FROM products WHERE slug = 'julemand-180-cm')");
      raw.exec("DELETE FROM product_occasions WHERE product_id = (SELECT id FROM products WHERE slug = 'lysbuer')");
    });
    const { db } = openNew(file);
    // 4.1: lyskaede-20-m → + bryllup, sommer; julemand-180-cm → + erhverv; lysbuer → + bryllup, sommer
    assert.deepEqual(productOccasions(db, 'lyskaede-20-m'), ['bryllup', 'fest', 'sommer']);
    assert.deepEqual(productOccasions(db, 'julemand-180-cm'), ['erhverv']);
    assert.deepEqual(productOccasions(db, 'lysbuer'), ['bryllup', 'sommer']);
    // Uberørte produkter har alle deres anledninger
    assert.deepEqual(productOccasions(db, 'bordlys-led'), ['bryllup', 'fest', 'konfirmation', 'sommer']);
    assert.deepEqual(productOccasions(db, 'oplyst-rensdyr'), ['jul']);
  });

  test('alle anledninger slettet: databasen er ikke tom, så opgraderingen køres – ikke en ny installation', () => {
    for (const [fixture, count] of [['seed-v1.sql', 14 + 1 + 12], ['seed-v2.sql', 15 + 12]]) {
      const file = oldDatabase(fixture, (raw) => raw.exec('DELETE FROM occasions'));
      const { db, changed } = openNew(file);
      assert.equal(changed, true, fixture);
      assert.equal(seedVersionOf(db), '3');
      // Kun de fire anledninger, der er nye i version 3, findes
      assert.deepEqual(db.all('SELECT slug FROM occasions ORDER BY sort').map((o) => o.slug), ['bryllup', 'konfirmation', 'sommer', 'erhverv'], fixture);
      assert.equal(db.get('SELECT COUNT(*) AS n FROM products').n, count, fixture);
      // Påstandene er fjernet, og trin 2 er kørt på en database fra version 1
      assertNoClaims(allText(db), `efter opgraderingen (${fixture})`);
      assert.equal(one(db, 'products', 'lysbuer').weatherproof, 1, fixture);
      assert.equal(one(db, 'products', 'lysbuer').clearance, 'Fri passage 140 cm i bredden og 200 cm i højden', fixture);
      const jul = one(db, 'packages', 'julehuset');
      assert.deepEqual([jul.name, jul.situation], ['Jul i forhaven', 'Til villaer og rækkehuse med forhave mod vejen'], fixture);
      assert.equal(packageAddons(db, 'julehuset').length, 2, fixture);
      // Ingen ny opsætning deler plads med en gammel
      const sorts = db.all('SELECT sort FROM packages WHERE sort < 0').map((p) => p.sort);
      assert.deepEqual(sorts.sort((a, b) => a - b), [-7, -6, -5, -4, -3, -2, -1], fixture);
      assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);
      db.close();
    }
  });

  test('en database, hvor alt demo-indhold er slettet efter version 3, fyldes ikke op igen', () => {
    const db = freshDb();
    db.run('DELETE FROM packages');
    db.run('DELETE FROM products');
    db.run('DELETE FROM occasions');
    const before = snapshot(db);
    assert.equal(seedIfEmpty(db), false);
    assert.deepEqual(snapshot(db), before);
  });
});

describe('opgradering: en række, der har fået ny webadresse i admin, giver ingen dublet', () => {
  test('produkt: ingen kopi, og påstanden fjernes fra den omdøbte række', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => raw.exec("UPDATE products SET slug = 'lysbuer-3-stk' WHERE slug = 'lysbuer'"));
    const { db } = openNew(file);
    assert.deepEqual(db.all("SELECT slug, quantity FROM products WHERE name = 'Lysbuer (sæt af 3)'").map((p) => [p.slug, p.quantity]), [['lysbuer-3-stk', 2]]);
    assert.equal(one(db, 'products', 'lysbuer'), undefined);
    assert.equal(one(db, 'products', 'lysbuer-3-stk').description, 'Buerne sættes over havegangen eller indgangen til teltet.');
    // Bryllupspakkens tilvalg »lysbuer« kan ikke findes og springes over; pakken selv er hel
    assert.deepEqual(packageAddons(db, 'bryllupspakke').map((a) => a[0]), ['borddekoration', 'fotobaggrund']);
    assert.equal(one(db, 'packages', 'bryllupspakke').active, 1);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM products').n, 27);
  });

  test('opsætning: ingen kopi, og påstanden fjernes fra den omdøbte række', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => raw.exec("UPDATE packages SET slug = 'jul-i-haven', name = 'Jul i haven' WHERE slug = 'julehuset'"));
    const { db } = openNew(file);
    assert.equal(one(db, 'packages', 'julehuset'), undefined);
    assert.equal(one(db, 'packages', 'jul-i-haven').description, 'Du får et samlet udtryk med lys, figurer og krans.');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM packages').n, 13);
    assert.deepEqual(packageOccasions(db, 'jul-i-haven'), ['jul']);
    assertNoClaims(allText(db), 'efter opgraderingen');
  });

  test('anledning: ingen ny »jul« ved siden af den omdøbte, og julevarerne kobles ikke til to anledninger', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => raw.exec("UPDATE occasions SET slug = 'julen', name = 'Julen' WHERE slug = 'jul'"));
    const { db } = openNew(file);
    assert.equal(one(db, 'occasions', 'jul'), undefined);
    assert.deepEqual(db.all("SELECT slug FROM occasions WHERE season_start = '11-01'").map((o) => o.slug), ['julen']);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM occasions').n, 8);
    assert.deepEqual(productOccasions(db, 'oplyst-rensdyr'), ['julen']);
    assert.deepEqual(productOccasions(db, 'julemand-180-cm'), ['erhverv', 'julen']);
    assert.deepEqual(productOccasions(db, 'grantraeer-i-krukker'), ['erhverv']);
    // Den primære anledning kan ikke genkendes som den gamle standard og flyttes derfor ikke
    assert.deepEqual(packageOccasions(db, 'firmaets-indgang'), ['julen']);
    assert.deepEqual(packageOccasions(db, 'cafe-indgang-jul'), ['erhverv']);
    // Teksten på den omdøbte anledning lover ikke længere levering
    assert.doesNotMatch(one(db, 'occasions', 'julen').hero_text, /Vi leverer/);
    assertPackageOccasionsFilled(db);
  });

  test('»fest« omdøbt: ingen ny »fest«, og »Have og sommer« oprettes uden sæson, når sæsonen ikke er flyttet', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => raw.exec("UPDATE occasions SET slug = 'havefest' WHERE slug = 'fest'"));
    const { db } = openNew(file);
    assert.equal(one(db, 'occasions', 'fest'), undefined);
    const havefest = one(db, 'occasions', 'havefest');
    assert.deepEqual([havefest.name, havefest.season_start, havefest.season_end], ['Fest og bryllup', '05-01', '09-14']);
    const sommer = one(db, 'occasions', 'sommer');
    assert.deepEqual([sommer.season_start, sommer.season_end], ['', ''], 'to anledninger må ikke dele sæson');
    assert.deepEqual(db.all("SELECT slug FROM occasions WHERE season_start = '05-01'").map((o) => o.slug), ['havefest']);
    // Festpakken har »fest« som primær anledning; den findes ikke, så den næste på listen bliver primær
    assert.deepEqual(packageOccasions(db, 'festpakke-fotobaggrund'), ['konfirmation']);
    assertPackageOccasionsFilled(db);
  });
});

describe('opgradering: ejerens egne rækker med samme webadresse som nyt demo-indhold', () => {
  test('ejerens produkter røres ikke, og nye opsætninger bygget på dem oprettes skjult', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("INSERT INTO products (name, slug, placement, price, included_days, quantity, active) VALUES ('Borddekoration med levende lys', 'borddekoration', 'udendoers', 0, 1, 3, 0)");
      raw.exec("INSERT INTO products (name, slug, placement, price, included_days, quantity, active) VALUES ('Velkomstskilt i akryl', 'velkomstskilt', 'udendoers', 199, 14, 1, 1)");
    });
    const before = (() => {
      const raw = new DatabaseSync(file);
      const rows = raw.prepare("SELECT * FROM products WHERE slug IN ('borddekoration', 'velkomstskilt') ORDER BY slug").all();
      raw.close();
      return JSON.parse(JSON.stringify(rows));
    })();
    const { db } = openNew(file);
    // Ejerens rækker står, som de stod: ingen søgeord og ingen anledninger fra demo-indholdet
    const after = db.all("SELECT * FROM products WHERE slug IN ('borddekoration', 'velkomstskilt') ORDER BY slug");
    for (const [i, row] of before.entries()) for (const [key, value] of Object.entries(row)) assert.equal(after[i][key], value, `${row.slug}.${key}`);
    assert.deepEqual(after.map((p) => p.keywords), ['', '']);
    assert.deepEqual(productOccasions(db, 'borddekoration'), []);
    assert.deepEqual(productOccasions(db, 'velkomstskilt'), []);
    assert.equal(db.get("SELECT COUNT(*) AS n FROM products WHERE slug IN ('borddekoration', 'velkomstskilt')").n, 2, 'ingen dublet');
    // De tre nye opsætninger med borddekorationer bygger på ejerens egne varer – og er derfor skjult, til ejeren har set på dem
    for (const slug of ['bryllupspakke', 'lille-festpakke', 'festpakke-fotobaggrund']) {
      assert.equal(one(db, 'packages', slug).active, 0, slug);
      assert.ok(packageItems(db, slug).borddekoration >= 8, slug);
    }
    // Opsætninger uden ejerens varer er aktive
    assert.equal(one(db, 'packages', 'cafe-indgang-foraar').active, 1);
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), []);
  });

  test('ejerens opsætning røres ikke: ingen søgeord, ingen ekstra anledninger – kun den primære i package_occasions', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("INSERT INTO packages (name, slug, price, included_days, occasion_id, active, sort) VALUES ('Min bryllupspakke', 'bryllupspakke', 3000, 3, (SELECT id FROM occasions WHERE slug = 'fest'), 1, 30)");
      raw.exec("INSERT INTO package_items (package_id, product_id, quantity) VALUES ((SELECT id FROM packages WHERE slug = 'bryllupspakke'), (SELECT id FROM products WHERE slug = 'lyskaede-20-m'), 3)");
      raw.exec("INSERT INTO packages (name, slug, price, included_days, occasion_id, active, sort) VALUES ('Festpakke med fotobaggrund', 'festpakke-fotobaggrund', 1500, 3, (SELECT id FROM occasions WHERE slug = 'fest'), 1, 31)");
    });
    const { db } = openNew(file);
    const egen = one(db, 'packages', 'bryllupspakke');
    assert.deepEqual([egen.name, egen.price, egen.included_days, egen.keywords, egen.image_alt, egen.tables, egen.sort, egen.active], ['Min bryllupspakke', 3000, 3, '', '', 0, 30, 1]);
    assert.deepEqual(packageItems(db, 'bryllupspakke'), { 'lyskaede-20-m': 3 });
    assert.deepEqual(packageAddons(db, 'bryllupspakke'), []);
    assert.deepEqual(packageOccasions(db, 'bryllupspakke'), ['fest']);
    // Den anden egne opsætning får heller ikke demo-indholdets sekundære anledning (konfirmation)
    assert.deepEqual(packageOccasions(db, 'festpakke-fotobaggrund'), ['fest']);
    assert.equal(one(db, 'packages', 'festpakke-fotobaggrund').keywords, '');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM packages').n, 6 + 2 + 5);
    assertPackageOccasionsFilled(db);
  });

  test('ejerens egen anledning »bryllup« bruges som anledningen og får gruppen efter sin webadresse (3.1)', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => raw.exec("INSERT INTO occasions (slug, name, intro, sort) VALUES ('bryllup', 'Vores bryllupper', 'Egen tekst.', 9)"));
    const { db } = openNew(file);
    const bryllup = one(db, 'occasions', 'bryllup');
    assert.deepEqual([bryllup.name, bryllup.intro, bryllup.sort, bryllup.group_slug], ['Vores bryllupper', 'Egen tekst.', 9, 'bryllup']);
    assert.equal(db.get("SELECT COUNT(*) AS n FROM occasions WHERE slug = 'bryllup'").n, 1);
    assert.deepEqual(packageOccasions(db, 'bryllupspakke'), ['bryllup']);
  });
});

describe('opgradering: seed_version, der mangler eller ikke kan læses', () => {
  for (const value of ['abc', 'v2', '2,0', '2 (opgraderet)', 'NaN', 'null', 'true', '-3']) {
    test(`»${value}« på en database fra version 2: trin 3 køres, før databasen mærkes som version 3`, () => {
      const { db, changed } = openNew(oldDatabase('seed-v2.sql', (raw) => raw.setting('seed_version', value)));
      assert.equal(changed, true);
      assert.equal(seedVersionOf(db), '3');
      assertNewContent(db);
      assert.equal(db.get('SELECT COUNT(*) AS n FROM occasions').n, 8);
      assertPackageOccasionsFilled(db);
    });
  }

  for (const value of [null, '', '0', '1']) {
    test(`version 2 uden brugbar seed_version (${value === null ? 'mangler' : `»${value}«`}): trin 2 køres ikke igen oven på ejerens rettelser`, () => {
      const file = oldDatabase('seed-v2.sql', (raw) => {
        if (value === null) raw.exec("DELETE FROM settings WHERE key = 'seed_version'");
        else raw.setting('seed_version', value);
        raw.exec("DELETE FROM package_addons WHERE package_id = (SELECT id FROM packages WHERE slug = 'havefesten')");
        raw.exec("UPDATE packages SET name = 'Julehuset', situation = '' WHERE slug = 'julehuset'");
        raw.exec("UPDATE products SET weatherproof = 0 WHERE slug = 'lyskaede-20-m'");
        raw.exec("UPDATE products SET clearance = '' WHERE slug = 'lysbuer'");
      });
      const { db, changed } = openNew(file);
      assert.equal(changed, true);
      assert.equal(seedVersionOf(db), '3');
      assert.deepEqual(packageAddons(db, 'havefesten'), []);
      const jul = one(db, 'packages', 'julehuset');
      assert.deepEqual([jul.name, jul.situation], ['Julehuset', '']);
      assert.equal(one(db, 'products', 'lyskaede-20-m').weatherproof, 0);
      assert.equal(one(db, 'products', 'lysbuer').clearance, '');
      // Trin 3 er kørt
      assertNewContent(db);
    });
  }

  test('en database fra version 1 uden seed_version får stadig trin 2 og 3', () => {
    const { db } = openNew(oldDatabase('seed-v1.sql'));
    assert.equal(seedVersionOf(db), '3');
    assert.equal(one(db, 'packages', 'julehuset').name, 'Jul i forhaven');
    assert.equal(packageAddons(db, 'julehuset').length, 2);
    assertNewContent(db);
  });

  test('en database på version 3 med ulæselig seed_version røres ikke', () => {
    const db = freshDb();
    db.setSetting('seed_version', 'abc');
    const before = snapshot(db);
    assert.equal(seedIfEmpty(db), false);
    assert.deepEqual(snapshot(db), before);
  });
});

describe('opgradering: »Fødselsdag og fest« får sine egne forsidetekster', () => {
  const OLD_HERO = ['Lys til sommerens fester', 'Lej lyskæder og lysbuer, der gør haven klar til fest – også når solen går ned.', IMG('fest-hero'), IMG('lysbuer')];

  for (const fixture of ['seed-v1.sql', 'seed-v2.sql']) {
    test(`uændrede forsidetekster og billeder skiftes ud, så »fest« og »sommer« ikke deler dem (${fixture})`, () => {
      const { db } = openNew(oldDatabase(fixture));
      const fest = one(db, 'occasions', 'fest');
      const sommer = one(db, 'occasions', 'sommer');
      const expected = one(freshDb(), 'occasions', 'fest');
      assert.deepEqual([fest.hero_heading, fest.hero_text, fest.hero_image, fest.card_image, fest.button_label],
        [expected.hero_heading, expected.hero_text, expected.hero_image, expected.card_image, expected.button_label]);
      assert.equal(fest.hero_heading, 'Pynt til fødselsdagen og festen');
      assert.deepEqual([sommer.hero_heading, sommer.hero_text, sommer.hero_image], OLD_HERO.slice(0, 3));
      assert.notEqual(fest.hero_heading, sommer.hero_heading);
      assert.notEqual(fest.hero_image, sommer.hero_image);
    });
  }

  test('hvert felt skiftes kun, hvis det stadig er den gamle standard', () => {
    const file = oldDatabase('seed-v2.sql', (raw) => {
      raw.exec("UPDATE occasions SET hero_heading = 'Vores egen overskrift', card_image = '/uploads/eget-kort.jpg' WHERE slug = 'fest'");
    });
    const { db } = openNew(file);
    const fest = one(db, 'occasions', 'fest');
    assert.equal(fest.hero_heading, 'Vores egen overskrift');
    assert.equal(fest.card_image, '/uploads/eget-kort.jpg');
    assert.equal(fest.hero_text, 'Lej borddekorationer, velkomstskilt og fotobaggrund – klar til at stille frem.');
    assert.equal(fest.hero_image, IMG('festpakke-fotobaggrund'));
  });
});

describe('demo-indholdets sprog', () => {
  test('»ovenpå« i ét ord uden styrelse, og guidens indledning passer til antallet af trin', () => {
    const db = freshDb();
    const bord = one(db, 'products', 'borddekoration');
    assert.match(bord.setup_note, /stil lanterne og vase ovenpå\.$/);
    const guide = one(db, 'guides', 'otte-konfirmationsborde');
    assert.equal(stepsOf(guide).length, 5);
    assert.doesNotMatch(guide.summary, /fire trin/i);
    assert.match(guide.summary, /ti borde/);
    // Efterårstrinnet henviser ikke til en krans, som sommertrinnet før det ikke har
    const efteraar = stepsOf(one(db, 'guides', 'cafeindgang-fire-saesoner')).find((s) => s.heading.startsWith('Efterår'));
    assert.doesNotMatch(efteraar.text, /skiftes/);
    assert.match(efteraar.text, /efterårskrans/);
  });

  test('»Styling af festlokalet« siger, hvem der pynter', () => {
    const db = freshDb();
    assert.equal(one(db, 'products', 'styling-af-festen').setup_note, 'Vi pynter lokalet og tager pynten ned igen.');
  });
});

describe('opgradering fra version 1', () => {
  test('rettelser bevares, trin 2 og 3 køres, og en ny åbning ændrer intet', () => {
    const file = oldDatabase('seed-v1.sql', (raw) => {
      adminEdits(raw, { version: 1 });
      raw.exec("UPDATE packages SET name = 'Vores egen havefest' WHERE slug = 'havefesten'");
    });
    const { db, changed } = openNew(file);
    assert.equal(changed, true);
    // Version 1 havde de gamle demonavne; de opdateres, hvis de ikke er rettet
    const names = Object.fromEntries(db.all('SELECT slug, name FROM packages').map((p) => [p.slug, p.name]));
    assert.equal(names['uhyggelig-indkoersel'], 'Halloween i indkørslen');
    assert.equal(names.paaskehaven, 'Påske i forhaven');
    assert.equal(names.havefesten, 'Vores egen havefest');
    assertUpgraded(db, { version: 1 });

    // Trin 2: vejr og fri passage på de gamle produkter, felter og tilvalg på de gamle opsætninger
    assert.equal(one(db, 'products', 'lysbuer').weatherproof, 1);
    assert.equal(one(db, 'products', 'lysbuer').clearance, 'Fri passage 140 cm i bredden og 200 cm i højden');
    assert.equal(one(db, 'products', 'juletrae-med-lys').weatherproof, 0);
    assert.equal(one(db, 'packages', 'julehuset').situation, 'Til villaer og rækkehuse med forhave mod vejen');
    assert.deepEqual(packageAddons(db, 'julehuset'), [['lyskaede-20-m', 'Tilføj lyskæde til tagrenden', 1, 0, 1], ['oplyst-rensdyr', 'Tilføj et rensdyr mere', 1, 0, 1]]);
    assert.deepEqual(packageAddons(db, 'havefesten'), [['bordlys-led', 'Tilføj lanterner til bordene', 1, 0, 1]]);
    // … uden at de nye produkter fra version 3 bliver mærket som vejrfaste
    assert.equal(one(db, 'products', 'borddekoration').weatherproof, 0);
    assert.equal(one(db, 'products', 'velkomstskilt').weatherproof, 0);
    // Det, der kom til i version 2, er der også
    assert.ok(one(db, 'products', 'bordlys-led'));
    assert.deepEqual(packageItems(db, 'sommerfest-lille-have'), { 'lyskaede-20-m': 1, 'bordlys-led': 1 });
    assert.deepEqual(packageItems(db, 'firmaets-indgang'), { 'julemand-180-cm': 1, 'julekrans-med-lys': 1, 'lysende-gaveaesker': 1 });
    // De oprindelige opsætninger beholder deres plads
    assert.deepEqual(db.all("SELECT slug, sort FROM packages WHERE slug IN ('julehuset', 'uhyggelig-indkoersel', 'paaskehaven', 'havefesten') ORDER BY sort").map((p) => [p.slug, p.sort]),
      [['julehuset', 0], ['uhyggelig-indkoersel', 1], ['paaskehaven', 2], ['havefesten', 3]]);
    // Havefesten bruger stadig sit gamle billede og får beskrivelsen af netop det billede
    const have = one(db, 'packages', 'havefesten');
    assert.equal(have.image_url, IMG('fest-hero'));
    assert.ok(have.image_alt.length > 15);

    const before = snapshot(db);
    db.close();
    const again = openNew(file);
    assert.equal(again.changed, false);
    assert.deepEqual(snapshot(again.db), before);
    again.db.close();
  });

  test('siderne kan vises på en opgraderet database', async () => {
    const file = oldDatabase('seed-v1.sql', (raw) => adminEdits(raw, { version: 1 }));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-data-'));
    const app = createApp({ dbPath: file, dataDir, adminPassword: 'hemmelig', sessionSecret: 'test', transport: { sendMail: async () => ({}) } });
    const agent = request.agent(app);
    for (const url of ['/', '/pynt', '/opsaetninger', '/opsaetninger/vores-egen', '/opsaetninger/lille-festpakke', '/pynt/fotobaggrund', '/pynt?anledning=nytaar', '/kontakt']) {
      const res = await agent.get(url);
      assert.equal(res.status, 200, url);
      for (const word of ['12 34 56 78', 'hej@lysogloejer.dk', 'mest populære']) assert.ok(!res.text.includes(word), `${url} indeholder »${word}«`);
    }
    app.locals.db.close();
  });
});

describe('Om os: den gamle korte tekst', () => {
  const OLD_ABOUT = 'Lys og Løjer er et lokalt firma i Roskilde. Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.\n\nDu sender en forespørgsel. Vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Først når du har sagt ja, er der en aftale.';

  test('er den gemt uændret i en database på den nyeste version, skiftes den ud ved næste start – en rettet tekst bliver', () => {
    const { db } = setup();
    db.setSetting('about_text', OLD_ABOUT);
    assert.equal(upgradeSeed(db), false, 'ingen opgradering – kun den gamle tekst skiftes ud');
    assert.equal(setting(db, 'about_text'), SETTINGS_NOW.about_text);
    db.setSetting('about_text', 'Vores egen tekst.');
    upgradeSeed(db);
    assert.equal(setting(db, 'about_text'), 'Vores egen tekst.');
  });

  test('det gamle firmanavn skiftes til Pyntvognen, hvis det er gemt uændret – et navn, I selv har skrevet, bliver', () => {
    const { db } = setup();
    db.setSetting('company_name', 'Lys og Løjer');
    upgradeSeed(db);
    assert.equal(setting(db, 'company_name'), 'Pyntvognen');
    db.setSetting('company_name', 'Pyntvognen ApS');
    upgradeSeed(db);
    assert.equal(setting(db, 'company_name'), 'Pyntvognen ApS');
  });
});
