'use strict';
// Katalogets regler oven på datamodellen: priser, grupper, tilvalg, filtre, budget, forsidens valg,
// prismærke, inspirationsmærke, guides, erhvervsgalleri og ledighed uden dato.
// De forventede værdier er skrevet af efter designbeskrivelsens afsnit 2–7 – ikke hentet fra src/seed.js.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

// Hjælperne sætter testenes faste dato (LYS_TODAY).
const { setup } = require('./helpers');
const { openDb } = require('../src/db');
const { seedIfEmpty } = require('../src/seed');
const { siteSettings } = require('../src/mail');
const catalog = require('../src/catalog');
const availability = require('../src/availability');
const inquiries = require('../src/inquiries');
const format = require('../src/format');

// ---------- Hjælpere ----------

function freshDb() {
  const db = openDb(':memory:');
  seedIfEmpty(db);
  return db;
}

const slugs = (list) => list.map((x) => x.slug);
const sorted = (list) => [...list].sort();
const pkg = (db, slug) => catalog.getPackage(db, { slug });
const product = (db, slug) => catalog.getProduct(db, { slug });
const idOf = (db, table, slug) => db.get(`SELECT id FROM ${table} WHERE slug = :slug`, { slug }).id;

// Kører fn med en bestemt »i dag« (LYS_TODAY i src/format.js) og sætter testenes faste dato tilbage bagefter.
function paaDato(dato, fn) {
  const foer = process.env.LYS_TODAY;
  process.env.LYS_TODAY = dato;
  try {
    return fn();
  } finally {
    process.env.LYS_TODAY = foer;
  }
}

const ALLE_PRODUKTER = 22;
const ALLE_PAKKER = 9;

// Demo-indholdet har ikke længere bordpynt, pakker med borde eller ydelser uden pris – men mekanikken
// (pakker med borde, tilvalg med ekstra borde, ydelser og »Pris efter aftale«) findes stadig.
// Testene lægger derfor selv de rækker ind, de har brug for.
function nyVare(db, { occasions = [], image = '', ...v }) {
  const id = Number(db.run(
    `INSERT INTO products (slug, name, summary, description, placement, price, included_days, extra_day_price, dimensions,
       setup, setup_note, quantity, weatherproof, keywords)
     VALUES (:slug, :name, :summary, :description, :placement, :price, :included_days, :extra_day_price, :dimensions,
       :setup, :setup_note, :quantity, :weatherproof, :keywords)`,
    {
      summary: `${v.name} til leje.`, description: '', placement: 'begge', included_days: 0, extra_day_price: 0, dimensions: '',
      setup: 'ingen', setup_note: '', weatherproof: 0, keywords: '', ...v,
    },
  ).lastInsertRowid);
  for (const slug of occasions) {
    db.run('INSERT INTO product_occasions (product_id, occasion_id) VALUES (:id, :o)', { id, o: idOf(db, 'occasions', slug) });
  }
  if (image) db.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:id, :url, :alt, 0)', { id, url: image, alt: v.name });
  return id;
}

// En ydelse: ingen pris, ingen lejeperiode og ingen mål.
function medYdelse(db) {
  return nyVare(db, {
    slug: 'opsaetning-af-pynt', name: 'Opsætning af pynt', price: 0, quantity: 5, occasions: ['erhverv'],
    summary: 'Vi sætter pynten op og tager den ned igen.', setup_note: 'Vi sætter pynten op og tager den ned igen.',
    image: '/img/seed/firma-indgang.svg',
  });
}

// En bordpakke med otte borde: bordlanterner til hvert bord og et skilt ved indgangen – 8 × 110 + 295 = 1.175 for delene,
// 995 for pakken. Tilvalg: to ekstra bordlanterner (to borde mere, højst fire gange) og lyskæden over bordene.
function medBordpakke(db) {
  const lanterner = nyVare(db, {
    slug: 'bordlanterner', name: 'Bordlanterner til ét bord', price: 110, quantity: 30, occasions: ['sommer', 'erhverv'],
    dimensions: 'Højde 28 cm', keywords: 'bordpynt, lanterner til bordet', image: '/img/seed/bordlys.svg',
  });
  const skilt = nyVare(db, {
    slug: 'skilt-paa-staffeli', name: 'Skilt på staffeli', price: 295, quantity: 4, occasions: ['erhverv'],
    dimensions: 'Højde 150 cm · bredde 60 cm',
  });
  const id = Number(db.run(
    `INSERT INTO packages (slug, name, summary, price, included_days, extra_day_price, image_url, image_alt, occasion_id, featured, sort, tables, keywords)
     VALUES ('bordlanterner-otte-borde', 'Bordlanterner til otte borde', 'En bordlanterne til hvert af otte borde og et skilt ved indgangen.',
       995, 0, 0, '/img/seed/fest-hero.svg', 'Otte borde på en terrasse med en lanterne på hvert bord og et skilt ved indgangen',
       :sommer, 0, 20, 8, 'bordpynt, pynt til otte borde, pynt til 8 borde, lanterner')`,
    { sommer: idOf(db, 'occasions', 'sommer') },
  ).lastInsertRowid);
  db.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:id, :o)', { id, o: idOf(db, 'occasions', 'sommer') });
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :p, 8)', { id, p: lanterner });
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :p, 1)', { id, p: skilt });
  db.run(`INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
          VALUES (:id, :p, 'To ekstra bordlanterner', 0, 2, 2, 4)`, { id, p: lanterner });
  db.run(`INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
          VALUES (:id, :p, 'Tilføj lyskæde over bordene', 1, 1, 0, 1)`, { id, p: idOf(db, 'products', 'lyskaede-20-m') });
  return id;
}

// ---------- Det, resten af koden allerede bruger ----------

describe('katalogets hidtidige funktioner', () => {
  test('alle tidligere eksporterede navne findes stadig', () => {
    for (const navn of ['priceFor', 'priceLabel', 'extraDayLabel', 'listOccasions', 'getOccasion', 'frontpageOccasion', 'inSeason',
      'listProducts', 'getProduct', 'listPackages', 'getPackage']) {
      assert.equal(typeof catalog[navn], 'function', navn);
    }
    assert.deepEqual(Object.keys(catalog.PLACEMENTS), ['udendoers', 'indendoers', 'begge']);
    assert.deepEqual(Object.keys(catalog.SETUP_OPTIONS), ['ingen', 'mulig', 'kraeves']);
  });

  test('produkter og pakker har stadig de felter, siderne bruger i dag', () => {
    const db = freshDb();
    const p = product(db, 'lysbuer');
    assert.equal(p.url, '/pynt/lysbuer');
    assert.equal(p.quantity, 2, 'quantity er lagerantallet på et produkt');
    assert.equal(p.placementLabel, 'Udendørs');
    assert.equal(p.setupLabel, 'Opsætning udføres af os');
    assert.equal(p.weatherLabel, 'Tåler regn');
    assert.equal(p.image, p.images[0]);
    assert.equal(catalog.getProduct(db, { id: p.id }).slug, 'lysbuer');
    assert.equal(catalog.getProduct(db, { slug: 'findes-ikke' }), null);

    const pk = pkg(db, 'sommerfest-lille-have');
    assert.equal(pk.url, '/opsaetninger/sommerfest-lille-have');
    assert.equal(pk.separatePrice, 145 + 225);
    assert.equal(pk.needsPower, true);
    assert.equal(pk.setupRequired, false);
    assert.equal(pk.setupPossible, true);
    assert.equal(pk.weatherproof, true);
    assert.equal(pk.addons[0].addon_label, 'Tilføj 20 m ekstra lyskæde – til et større område');
    assert.equal(catalog.getPackage(db, { id: pk.id }).slug, 'sommerfest-lille-have');
    assert.equal(catalog.getPackage(db, { slug: 'findes-ikke' }), null);
    // Lysbuerne kræver, at vi sætter dem op – er de en del af opsætningen, gør det hele opsætningen
    db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pk, :p, 1)', { pk: pk.id, p: p.id });
    assert.equal(pkg(db, 'sommerfest-lille-have').setupRequired, true);
    assert.equal(pkg(db, 'sommerfest-lille-have').separatePrice, 145 + 225 + 650);
  });
});

// ---------- Mærker ved produktet: vejr og opsætning (4.1 og 7.2) ----------

describe('vejr og opsætning', () => {
  test('mærket lover regn – ikke frost – og følger placeringen', () => {
    const db = freshDb();
    // 4.1 siger »tåler regn« om buerne, guirlanden, kransene og plantekummerne – ingen har lovet, at blomsterne tåler frost
    for (const slug of ['lysbuer', 'blomsterguirlande', 'plantekummer-foraar', 'plantekummer-sommer', 'plantekummer-efteraar',
      'doerkrans-foraar', 'doerkrans-efteraar', 'grantraeer-i-krukker', 'oplyst-rensdyr', 'paaskehare-120-cm']) {
      assert.equal(product(db, slug).weatherLabel, 'Tåler regn', slug);
    }
    // Indendørs ting, der ikke tåler regn
    assert.equal(product(db, 'paasketrae').weatherLabel, 'Kun til indendørs brug');
    assert.equal(product(db, 'juletrae-med-lys').weatherLabel, 'Kun til indendørs brug');
    assert.equal(product(db, 'spindelvaev-saet').weatherLabel, 'Kun til indendørs brug');
    // En ting til både inde og ude, der ikke tåler regn, skal stå i ly
    medBordpakke(db);
    assert.equal(product(db, 'bordlanterner').weatherLabel, 'Skal stå i ly for regn');
    assert.equal(product(db, 'skilt-paa-staffeli').weatherLabel, 'Skal stå i ly for regn');
    for (const p of catalog.listProducts(db)) assert.doesNotMatch(p.weatherLabel, /frost/, p.slug);
  });

  test('opsætningen har samme mærke: tåler regn, når alle dele gør', () => {
    const db = freshDb();
    assert.equal(pkg(db, 'cafe-indgang-foraar').weatherproof, true);
    assert.equal(pkg(db, 'cafe-indgang-foraar').weatherLabel, 'Tåler regn');
    // Alle opsætninger i demo-indholdet tåler regn
    for (const pk of catalog.listPackages(db)) assert.equal(pk.weatherLabel, 'Tåler regn', pk.slug);
    // Påsketræet står kun indendørs og kommer ikke ud i regnen – det ændrer ikke påskehavens mærke
    db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pk, :p, 1)', {
      pk: idOf(db, 'packages', 'paaskehaven'), p: idOf(db, 'products', 'paasketrae'),
    });
    assert.equal(pkg(db, 'paaskehaven').weatherproof, true);
    // Bordpakken har lanterner og skilt til både inde og ude, der ikke tåler regn
    medBordpakke(db);
    assert.equal(pkg(db, 'bordlanterner-otte-borde').weatherproof, false);
    assert.equal(pkg(db, 'bordlanterner-otte-borde').weatherLabel, 'Noget af pynten skal stå i ly – se de enkelte dele');
    for (const pk of catalog.listPackages(db)) assert.doesNotMatch(pk.weatherLabel, /frost/, pk.slug);
    // En ydelse blandt delene står ikke ude i regnen og ændrer derfor ikke opsætningens mærke
    db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pk, :p, 1)', {
      pk: idOf(db, 'packages', 'cafe-indgang-foraar'), p: medYdelse(db),
    });
    assert.equal(pkg(db, 'cafe-indgang-foraar').items.length, 3);
    assert.equal(pkg(db, 'cafe-indgang-foraar').weatherLabel, 'Tåler regn');
  });

  test('en ydelse (uden pris, lejeperiode og mål) har hverken vejr- eller opsætningsmærke', () => {
    const db = freshDb();
    // Demo-indholdet har ingen ydelser: alt er ting, og de har begge mærker
    for (const p of catalog.listProducts(db)) {
      assert.equal(p.isService, false, p.slug);
      assert.ok(p.weatherLabel && p.setupLabel, p.slug);
    }
    medYdelse(db);
    const ydelse = product(db, 'opsaetning-af-pynt');
    assert.equal(ydelse.isService, true);
    assert.equal(ydelse.weatherLabel, '', 'en ydelse står ikke ude i regnen');
    assert.equal(ydelse.setupLabel, '', 'vi pynter selv – der er intet at sætte op');
    assert.equal(ydelse.setup_note, 'Vi sætter pynten op og tager den ned igen.');
    for (const p of catalog.listProducts(db).filter((x) => x.slug !== 'opsaetning-af-pynt')) {
      assert.equal(p.isService, false, p.slug);
    }
    assert.equal(catalog.isService({ price: 0, included_days: 0, dimensions: ' ' }), true);
    // En ting med »Pris efter aftale« er stadig en ting, når den har mål eller lejeperiode
    assert.equal(catalog.isService({ price: 0, included_days: 0, dimensions: 'Højde 2 m' }), false);
    assert.equal(catalog.isService({ price: 0, included_days: 7, dimensions: '' }), false);
    assert.equal(catalog.isService({ price: 100, included_days: 0, dimensions: '' }), false);
  });
});

// ---------- Valg, der ikke er et valg ----------

describe('ukendte og skæve filterværdier', () => {
  const ARVEDE = ['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty'];

  test('et sted, der hedder som en indbygget egenskab, er ikke et filter', () => {
    const db = freshDb();
    assert.equal(catalog.listPackages(db, { sted: 'ukendt' }).length, ALLE_PAKKER);
    for (const sted of ARVEDE) {
      assert.equal(catalog.listPackages(db, { sted }).length, ALLE_PAKKER, sted);
      assert.equal(catalog.fitsPlace({ items: [{ placement: 'udendoers' }] }, sted), true, sted);
    }
  });

  test('de faste lister har ingen arvede nøgler', () => {
    for (const navn of ['PLACEMENTS', 'SETUP_OPTIONS', 'AREAS', 'SEASONS', 'SEASON_PHRASES', 'PLACES', 'STEDER']) {
      for (const key of ARVEDE) assert.equal(catalog[navn][key], undefined, `${navn}.${key}`);
      assert.ok(Object.isFrozen(catalog[navn]), `${navn} kan ikke ændres ved en fejl`);
    }
    const db = freshDb();
    for (const key of ARVEDE) {
      assert.equal(catalog.getShowcase(db, key, 'jul'), null);
      assert.equal(catalog.getShowcase(db, 'indgang', key), null);
      assert.equal(catalog.getGroup(key), null);
      assert.equal(catalog.productBudget(key), null);
      assert.equal(catalog.packageBudget(key), null);
      assert.equal(catalog.listProducts(db, { group: key, budget: key, placement: key }).length, ALLE_PRODUKTER, key);
      assert.equal(catalog.listPackages(db, { group: key, primaryGroup: key, budget: key }).length, ALLE_PAKKER, key);
    }
  });

  test('en filterværdi, der ikke er en tekst, er ikke et filter – og vælter ikke opslaget', () => {
    // Express giver en liste for ?anledning=jul&anledning=paaske
    const db = freshDb();
    for (const value of [['jul', 'paaske'], { a: 1 }, 7, true, null, undefined, '']) {
      assert.equal(catalog.listProducts(db, { occasion: value, group: value, placement: value, budget: value }).length, ALLE_PRODUKTER);
      assert.equal(catalog.listPackages(db, { occasion: value, group: value, primaryGroup: value, sted: value, budget: value }).length, ALLE_PAKKER);
      assert.deepEqual(catalog.occasionsInGroup(db, value), []);
      assert.ok(catalog.productBudgetChoices(db, { occasion: value }).length > 0);
      assert.ok(catalog.packageBudgetChoices(db, { occasion: value, sted: value }).length > 0);
    }
    assert.deepEqual(catalog.occasionsInGroup(db, ['hoejtider']), []);
  });

  test('et slug, der ikke er en tekst, findes ikke', () => {
    const db = freshDb();
    for (const slug of [['lysbuer'], { slug: 'lysbuer' }, 7, true]) {
      assert.equal(catalog.getProduct(db, { slug }), null);
      assert.equal(catalog.getPackage(db, { slug }), null);
      assert.equal(catalog.getGuide(db, { slug }), null);
      assert.equal(catalog.getOccasion(db, slug), undefined);
      assert.equal(catalog.getShowcase(db, slug, 'jul'), null);
      assert.equal(catalog.getShowcase(db, 'indgang', slug), null);
      assert.equal(catalog.showcasePackage(db, slug, slug), null);
    }
    // Et id, der ikke er et tal, findes heller ikke
    for (const id of [['1'], {}, 'abc', NaN]) {
      assert.equal(catalog.getProduct(db, { id }), null);
      assert.equal(catalog.getPackage(db, { id }), null);
      assert.equal(catalog.getGuide(db, { id }), null);
      assert.equal(catalog.guideFor(db, { packageId: id }), null);
    }
    // Det almindelige opslag virker stadig – også med id som tekst fra adressen
    assert.equal(catalog.getProduct(db, { slug: 'lysbuer' }).slug, 'lysbuer');
    assert.equal(catalog.getProduct(db, { id: String(idOf(db, 'products', 'lysbuer')) }).slug, 'lysbuer');
    assert.equal(catalog.getOccasion(db, 'jul').slug, 'jul');
  });

  test('billedmærket tåler en adresse, der ikke er en tekst', () => {
    const db = freshDb();
    assert.equal(catalog.isInspiration(db, ['/img/seed/x.svg']), false);
    assert.equal(catalog.inspirationCheck(db)(['/img/seed/x.svg']), false);
    assert.equal(catalog.isSeedImage('/img/seed/x.svg'), true);
    assert.equal(catalog.isSeedImage('/uploads/x.jpg'), false);
    assert.equal(catalog.isSeedImage(''), false);
    assert.equal(catalog.isSeedImage(null), false);
  });
});

// ---------- Priser (3.2) ----------

describe('priser og »efter aftale«', () => {
  test('priceFor: de fire kombinationer af pris 0 og dage 0', () => {
    // Pris og lejeperiode kendt: ekstra dage lægges til efter de inkluderede dage
    const begge = { price: 395, included_days: 14, extra_day_price: 15 };
    assert.equal(catalog.priceFor(begge, 0), 395);
    assert.equal(catalog.priceFor(begge, 14), 395);
    assert.equal(catalog.priceFor(begge, 20), 395 + 6 * 15);
    // Pris kendt, lejeperiode efter aftale: ingen ekstra dage, uanset periodens længde
    const udenDage = { price: 995, included_days: 0, extra_day_price: 25 };
    assert.equal(catalog.priceFor(udenDage, 0), 995);
    assert.equal(catalog.priceFor(udenDage, 1), 995);
    assert.equal(catalog.priceFor(udenDage, 30), 995);
    // Pris efter aftale, lejeperiode kendt: stadig 0 – ekstra dage må ikke give en pris
    const udenPris = { price: 0, included_days: 7, extra_day_price: 20 };
    assert.equal(catalog.priceFor(udenPris, 7), 0);
    assert.equal(catalog.priceFor(udenPris, 30), 0);
    // Begge efter aftale
    const ingen = { price: 0, included_days: 0, extra_day_price: 20 };
    assert.equal(catalog.priceFor(ingen, 0), 0);
    assert.equal(catalog.priceFor(ingen, 30), 0);
  });

  test('hasPrice og teksterne »Pris efter aftale« og »Lejeperiode efter aftale«', () => {
    assert.equal(catalog.hasPrice({ price: 1 }), true);
    assert.equal(catalog.hasPrice({ price: 0 }), false);
    assert.equal(catalog.PRICE_ON_REQUEST, 'Pris efter aftale');
    assert.equal(catalog.PERIOD_ON_REQUEST, 'Lejeperiode efter aftale');

    const begge = { price: 395, included_days: 14, extra_day_price: 15 };
    assert.equal(catalog.priceText(begge), '395 kr.');
    assert.equal(catalog.periodLabel(begge), 'for op til 14 dage');
    assert.equal(catalog.priceLabel(begge), '395 kr. for op til 14 dage');
    assert.equal(catalog.extraDayLabel(begge), 'Derefter 15 kr. pr. ekstra dag');
    assert.equal(catalog.periodLabel({ price: 100, included_days: 1 }), 'for op til 1 dag');

    const udenDage = { price: 2495, included_days: 0, extra_day_price: 0 };
    assert.equal(catalog.priceText(udenDage), '2.495 kr.');
    assert.equal(catalog.periodLabel(udenDage), 'Lejeperiode efter aftale');
    assert.equal(catalog.priceLabel(udenDage), '2.495 kr.');
    assert.equal(catalog.extraDayLabel(udenDage), 'Lejeperiode efter aftale');

    const udenPris = { price: 0, included_days: 7, extra_day_price: 20 };
    assert.equal(catalog.priceText(udenPris), 'Pris efter aftale');
    assert.equal(catalog.periodLabel(udenPris), 'for op til 7 dage');
    assert.equal(catalog.priceLabel(udenPris), 'Pris efter aftale');
    assert.doesNotMatch(catalog.extraDayLabel(udenPris), /pr\. ekstra dag/);

    const ingen = { price: 0, included_days: 0, extra_day_price: 0 };
    assert.equal(catalog.priceText(ingen), 'Pris efter aftale');
    assert.equal(catalog.periodLabel(ingen), 'Lejeperiode efter aftale');
    assert.equal(catalog.priceLabel(ingen), 'Pris efter aftale');
    assert.equal(catalog.extraDayLabel(ingen), 'Lejeperiode efter aftale');
  });

  test('produkter og pakker fra kataloget har teksterne med', () => {
    const db = freshDb();
    medYdelse(db);
    const ydelse = product(db, 'opsaetning-af-pynt');
    assert.equal(ydelse.hasPrice, false);
    assert.equal(ydelse.priceText, 'Pris efter aftale');
    assert.equal(ydelse.periodLabel, 'Lejeperiode efter aftale');
    assert.equal(ydelse.priceLabel, 'Pris efter aftale');
    assert.equal(ydelse.extraDayLabel, 'Lejeperiode efter aftale');

    const rensdyr = product(db, 'oplyst-rensdyr');
    assert.equal(rensdyr.hasPrice, true);
    assert.equal(rensdyr.priceText, '395 kr.');
    assert.equal(rensdyr.periodLabel, 'for op til 14 dage');
    assert.equal(rensdyr.priceLabel, '395 kr. for op til 14 dage');

    const kummer = product(db, 'plantekummer-foraar');
    assert.equal(kummer.hasPrice, true);
    assert.equal(kummer.priceText, '395 kr.');
    assert.equal(kummer.periodLabel, 'Lejeperiode efter aftale');
    assert.equal(kummer.priceLabel, '395 kr.');

    const cafe = pkg(db, 'cafe-indgang-foraar');
    assert.equal(cafe.hasPrice, true);
    assert.equal(cafe.priceText, '475 kr.');
    assert.equal(cafe.periodLabel, 'Lejeperiode efter aftale');
    assert.equal(cafe.priceLabel, '475 kr.');
  });

  test('»Spar« regnes kun, når pakken og alle dele har en pris, og priserne er godkendt', () => {
    const db = freshDb();
    medBordpakke(db);
    // 8 × 110 + 295 = 1.175 for delene; pakken koster 995
    assert.equal(pkg(db, 'bordlanterner-otte-borde').separatePrice, 1175);
    assert.equal(catalog.pricesApproved(siteSettings(db)), false);
    assert.equal(catalog.savings(pkg(db, 'bordlanterner-otte-borde'), siteSettings(db)), 0, 'skjult før godkendelse');

    db.setSetting('prices_approved', '1');
    const settings = siteSettings(db);
    assert.equal(catalog.pricesApproved(settings), true);
    assert.equal(catalog.savings(pkg(db, 'bordlanterner-otte-borde'), settings), 180);
    // Påskehaven: 325 + 275 = 600 mod 525
    assert.equal(catalog.savings(pkg(db, 'paaskehaven'), settings), 75);

    // Med en periode: julehuset i 40 dage = 1.095 + 10 × 30 = 1.395; delene 395 + 26 × 15, 450 + 26 × 15, 245 + 26 × 10 og 145 + 10 × 0
    assert.equal(catalog.savings(pkg(db, 'julehuset'), settings, 40), (785 + 840 + 505 + 145) - 1395);

    // Lejeperiode efter aftale: en ukendt periode for pakken kan ikke holdes op mod en kendt for delene,
    // så besparelsen regnes på grundpriserne og vokser ikke med antallet af dage.
    // Græskarlygterne i caféens efterårsindgang har 14 dage og 10 kr. pr. ekstra dag.
    for (const dage of [0, 7, 30, 90]) {
      // Caféens indgang – efterår: 225 + 395 + 145 = 765 mod 675
      assert.equal(catalog.savings(pkg(db, 'cafe-indgang-efteraar'), settings, dage), 90, `cafe-indgang-efteraar i ${dage} dage`);
      // Caféens indgang – jul: 245 + 145 + 445 = 835 mod 745
      assert.equal(catalog.savings(pkg(db, 'cafe-indgang-jul'), settings, dage), 90, `cafe-indgang-jul i ${dage} dage`);
    }
    // … også når det kun er en enkelt del, der har lejeperiode efter aftale: 395 + 450 + 245 + 145 = 1.235 mod 1.095
    db.run("UPDATE products SET included_days = 0 WHERE slug = 'julekrans-med-lys'");
    assert.equal(catalog.savings(pkg(db, 'julehuset'), settings, 40), 140);
    assert.equal(catalog.savings(pkg(db, 'julehuset'), settings, 0), 140);
    db.run("UPDATE products SET included_days = 30 WHERE slug = 'julekrans-med-lys'");

    // En del uden pris: intet at sammenligne med – heller ikke når resten af delene koster mere end pakken
    db.run("UPDATE packages SET price = 500 WHERE slug = 'bordlanterner-otte-borde'");
    assert.equal(catalog.savings(pkg(db, 'bordlanterner-otte-borde'), settings), 675);
    assert.equal(pkg(db, 'bordlanterner-otte-borde').allPriced, true);
    db.run("UPDATE products SET price = 0 WHERE slug = 'skilt-paa-staffeli'");
    assert.equal(catalog.savings(pkg(db, 'bordlanterner-otte-borde'), settings), 0);
    assert.equal(pkg(db, 'bordlanterner-otte-borde').allPriced, false);
    db.run("UPDATE products SET price = 295 WHERE slug = 'skilt-paa-staffeli'");
    // Pakken uden pris
    db.run("UPDATE packages SET price = 0 WHERE slug = 'bordlanterner-otte-borde'");
    assert.equal(catalog.savings(pkg(db, 'bordlanterner-otte-borde'), settings), 0);
    assert.equal(pkg(db, 'bordlanterner-otte-borde').allPriced, false);
    // Pakken dyrere end delene: aldrig et negativt beløb
    db.run("UPDATE packages SET price = 5000 WHERE slug = 'bordlanterner-otte-borde'");
    assert.equal(catalog.savings(pkg(db, 'bordlanterner-otte-borde'), settings), 0);
  });

  test('prismærket før og efter godkendelse (3.6)', () => {
    const db = freshDb();
    assert.equal(catalog.priceNote(siteSettings(db)), 'Eksempelpris inkl. moms');
    assert.equal(catalog.priceNoteBlock(siteSettings(db)), 'Alle beløb er eksempelpriser inkl. moms');
    db.setSetting('prices_approved', '1');
    assert.equal(catalog.priceNote(siteSettings(db)), 'inkl. moms');
    assert.equal(catalog.priceNoteBlock(siteSettings(db)), 'Alle beløb er inkl. moms');
    db.setSetting('prices_approved', '0');
    assert.equal(catalog.priceNote(siteSettings(db)), 'Eksempelpris inkl. moms');
    // Mangler indstillingen helt, er priserne ikke godkendt
    assert.equal(catalog.priceNote({}), 'Eksempelpris inkl. moms');
    assert.equal(catalog.priceNote(undefined), 'Eksempelpris inkl. moms');
  });
});

// ---------- Grupper og anledninger (3.1) ----------

describe('grupper og anledninger', () => {
  test('GROUPS er de tre grupper i fast rækkefølge', () => {
    assert.deepEqual(catalog.GROUPS.map((g) => [g.slug, g.name]), [
      ['hoejtider', 'Højtider'], ['erhverv', 'Butik og erhverv'], ['have', 'Have og sommer'],
    ]);
    assert.deepEqual(catalog.getGroup('have'), { slug: 'have', name: 'Have og sommer' });
    assert.equal(catalog.getGroup('findes-ikke'), null);
    assert.equal(catalog.getGroup(''), null);
    // Bryllup og fest er ikke længere grupper
    assert.equal(catalog.getGroup('bryllup'), null);
    assert.equal(catalog.getGroup('fest'), null);
  });

  test('groupOf og occasionsInGroup', () => {
    const db = freshDb();
    assert.equal(catalog.groupOf(catalog.getOccasion(db, 'paaske')).slug, 'hoejtider');
    assert.equal(catalog.groupOf(catalog.getOccasion(db, 'jul')).name, 'Højtider');
    assert.equal(catalog.groupOf(catalog.getOccasion(db, 'sommer')).slug, 'have');
    assert.equal(catalog.groupOf(catalog.getOccasion(db, 'erhverv')).name, 'Butik og erhverv');
    assert.equal(catalog.groupOf(null), null);

    // Påsken står først
    assert.deepEqual(slugs(catalog.occasionsInGroup(db, 'hoejtider')), ['paaske', 'halloween', 'jul']);
    assert.deepEqual(slugs(catalog.occasionsInGroup(db, 'erhverv')), ['erhverv']);
    assert.deepEqual(slugs(catalog.occasionsInGroup(db, 'have')), ['sommer']);
    assert.deepEqual(catalog.occasionsInGroup(db, 'fest'), []);
    assert.deepEqual(catalog.occasionsInGroup(db, 'bryllup'), []);
    assert.deepEqual(catalog.occasionsInGroup(db, 'findes-ikke'), []);

    // En anledning oprettet i admin har ingen gruppe, før den får én
    db.run("INSERT INTO occasions (slug, name, sort) VALUES ('fastelavn', 'Fastelavn', 9)");
    assert.equal(catalog.groupOf(catalog.getOccasion(db, 'fastelavn')), null);
    db.run("UPDATE occasions SET group_slug = 'hoejtider' WHERE slug = 'fastelavn'");
    assert.deepEqual(slugs(catalog.occasionsInGroup(db, 'hoejtider')), ['paaske', 'halloween', 'jul', 'fastelavn']);

    // Skjulte anledninger vises ikke som valg – medmindre der bedes om dem
    db.run("UPDATE occasions SET active = 0 WHERE slug = 'halloween'");
    assert.deepEqual(slugs(catalog.occasionsInGroup(db, 'hoejtider')), ['paaske', 'jul', 'fastelavn']);
    assert.deepEqual(slugs(catalog.occasionsInGroup(db, 'hoejtider', { activeOnly: false })), ['paaske', 'halloween', 'jul', 'fastelavn']);
  });

  test('listGroups giver grupperne med deres anledninger', () => {
    const db = freshDb();
    const groups = catalog.listGroups(db);
    assert.deepEqual(slugs(groups), ['hoejtider', 'erhverv', 'have']);
    assert.deepEqual(groups.map((g) => slugs(g.occasions)), [['paaske', 'halloween', 'jul'], ['erhverv'], ['sommer']]);
    assert.equal(groups[0].name, 'Højtider');
    assert.equal(groups[1].name, 'Butik og erhverv');
  });

  test('en pakke læser sine anledninger fra package_occasions med den primære først', () => {
    const db = freshDb();
    // »erhverv« har højere sort end »jul«, men den primære står stadig først
    const jul = pkg(db, 'cafe-indgang-jul');
    assert.deepEqual(slugs(jul.occasions), ['erhverv', 'jul']);
    assert.deepEqual(jul.occasions.map((o) => o.primary), [true, false]);
    assert.equal(jul.occasion.slug, 'erhverv');
    assert.equal(jul.group, 'erhverv');
    assert.deepEqual(jul.groups, ['hoejtider', 'erhverv'], 'grupperne står i GROUPS-rækkefølge');
    assert.deepEqual(jul.occasions.map((o) => o.group_slug), ['erhverv', 'hoejtider']);

    assert.deepEqual(slugs(pkg(db, 'firmaets-indgang').occasions), ['erhverv', 'jul']);
    assert.deepEqual(slugs(pkg(db, 'cafe-indgang-sommer').occasions), ['erhverv', 'sommer']);
    assert.deepEqual(pkg(db, 'cafe-indgang-sommer').groups, ['erhverv', 'have']);

    const paaske = pkg(db, 'paaskehaven');
    assert.deepEqual(slugs(paaske.occasions), ['paaske']);
    assert.deepEqual(paaske.occasions.map((o) => o.primary), [true]);
    assert.equal(paaske.group, 'hoejtider');
    assert.deepEqual(paaske.groups, ['hoejtider']);
  });

  test('den primære anledning tæller med, også hvis rækken mangler i package_occasions', () => {
    const db = freshDb();
    const id = idOf(db, 'packages', 'julehuset');
    db.run('DELETE FROM package_occasions WHERE package_id = :id', { id });
    const p = pkg(db, 'julehuset');
    assert.deepEqual(slugs(p.occasions), ['jul']);
    assert.deepEqual(p.groups, ['hoejtider']);
    assert.ok(slugs(catalog.listPackages(db, { occasion: 'jul' })).includes('julehuset'));
    assert.ok(slugs(catalog.listPackages(db, { group: 'hoejtider' })).includes('julehuset'));

    // Uden primær anledning: ingen primær, men de øvrige anledninger gælder stadig
    const sommer = idOf(db, 'packages', 'cafe-indgang-sommer');
    db.run('UPDATE packages SET occasion_id = NULL WHERE id = :id', { id: sommer });
    const s = pkg(db, 'cafe-indgang-sommer');
    assert.equal(s.occasion, null);
    assert.equal(s.group, '');
    assert.deepEqual(slugs(s.occasions), ['sommer', 'erhverv']);
    assert.deepEqual(s.occasions.map((o) => o.primary), [false, false]);
    assert.deepEqual(s.groups, ['erhverv', 'have']);
  });

  test('en skjult anledning giver stadig gruppen videre til sine varer', () => {
    const db = freshDb();
    db.run("UPDATE occasions SET active = 0 WHERE slug = 'erhverv'");
    assert.equal(catalog.getOccasion(db, 'erhverv'), undefined, 'anledningen selv er ikke længere et valg');
    assert.deepEqual(catalog.occasionsInGroup(db, 'erhverv'), []);
    // Pakkelisten må ikke miste erhvervspakkerne, fordi anledningen er skjult
    const cafe = pkg(db, 'cafe-indgang-foraar');
    assert.equal(cafe.group, 'erhverv');
    assert.deepEqual(cafe.groups, ['erhverv']);
    assert.deepEqual(cafe.occasions.map((o) => [o.slug, o.active]), [['erhverv', 0]]);
    assert.equal(catalog.listPackages(db, { primaryGroup: 'erhverv' }).length, 5);
    assert.equal(catalog.listPackages(db, { group: 'erhverv' }).length, 5);
    assert.equal(catalog.listProducts(db, { group: 'erhverv' }).length, 11);
    assert.deepEqual(product(db, 'plantekummer-foraar').occasions.map((o) => [o.slug, o.active]), [['paaske', 1], ['erhverv', 0]]);
  });

  test('et produkt hører til en gruppe, hvis mindst én af dets anledninger gør', () => {
    const db = freshDb();
    const kaede = product(db, 'lyskaede-20-m');
    assert.deepEqual(slugs(kaede.occasions), ['jul', 'sommer']);
    assert.deepEqual(kaede.groups, ['hoejtider', 'have']);
    assert.deepEqual(product(db, 'doerkrans-foraar').groups, ['hoejtider', 'erhverv']);
    assert.deepEqual(product(db, 'plantekummer-sommer').groups, ['erhverv', 'have']);
    assert.deepEqual(product(db, 'oplyst-rensdyr').groups, ['hoejtider']);

    // Samme vare optræder i flere grupper
    for (const group of ['hoejtider', 'have']) {
      assert.ok(slugs(catalog.listProducts(db, { group })).includes('lyskaede-20-m'), group);
    }
    assert.ok(!slugs(catalog.listProducts(db, { group: 'erhverv' })).includes('lyskaede-20-m'));
  });
});

// ---------- Pakkens felter og tilvalg (3.2) ----------

describe('pakkens felter og tilvalg', () => {
  test('borde, søgeord og billedbeskrivelse', () => {
    const db = freshDb();
    // Ingen af demo-indholdets opsætninger pynter borde
    for (const pk of catalog.listPackages(db)) assert.equal(pk.tables, 0, pk.slug);
    assert.match(pkg(db, 'paaskehaven').keywords, /påskepynt/);
    assert.match(product(db, 'paaskehare-120-cm').keywords, /kanin/);

    medBordpakke(db);
    const borde = pkg(db, 'bordlanterner-otte-borde');
    assert.equal(borde.tables, 8);
    assert.match(borde.keywords, /pynt til 8 borde/);
    assert.equal(borde.imageAlt, 'Otte borde på en terrasse med en lanterne på hvert bord og et skilt ved indgangen');
    assert.deepEqual(borde.image, { url: '/img/seed/fest-hero.svg', alt: borde.imageAlt, inspiration: true });
    assert.equal(pkg(db, 'cafe-indgang-foraar').tables, 0);

    // Uden billedbeskrivelse bruges navnet; uden billede bruges første dels billede
    db.run("UPDATE packages SET image_alt = '' WHERE slug = 'bordlanterner-otte-borde'");
    assert.equal(pkg(db, 'bordlanterner-otte-borde').imageAlt, 'Bordlanterner til otte borde');
    assert.equal(pkg(db, 'bordlanterner-otte-borde').image.alt, 'Bordlanterner til otte borde');
    db.run("UPDATE packages SET image_url = '' WHERE slug = 'bordlanterner-otte-borde'");
    const uden = pkg(db, 'bordlanterner-otte-borde');
    assert.equal(uden.image.url, uden.items[0].image.url);
    assert.equal(uden.imageAlt, uden.items[0].image.alt);
  });

  test('indholdet har antal i pakken og lagerantal hver for sig', () => {
    const db = freshDb();
    medBordpakke(db);
    const dele = Object.fromEntries(pkg(db, 'bordlanterner-otte-borde').items.map((i) => [i.slug, i]));
    assert.deepEqual(sorted(Object.keys(dele)), ['bordlanterner', 'skilt-paa-staffeli']);
    assert.equal(dele.bordlanterner.quantity, 8);
    assert.equal(dele.bordlanterner.stock, 30);
    assert.equal(dele['skilt-paa-staffeli'].quantity, 1);
    assert.equal(dele['skilt-paa-staffeli'].stock, 4);
    assert.equal(dele.bordlanterner.url, '/pynt/bordlanterner');
    assert.equal(dele.bordlanterner.image.inspiration, true);

    // Det samme for demo-indholdet: én julemand i firmaets indgang, to på lager
    const firma = Object.fromEntries(pkg(db, 'firmaets-indgang').items.map((i) => [i.slug, i]));
    assert.equal(firma['julemand-180-cm'].quantity, 1);
    assert.equal(firma['julemand-180-cm'].stock, 2);
  });

  test('tilvalg har unitQty, addsTables og maxCount – og produktets lagerantal er urørt', () => {
    const db = freshDb();
    medBordpakke(db);
    const borde = pkg(db, 'bordlanterner-otte-borde');
    assert.deepEqual(slugs(borde.addons), ['bordlanterner', 'lyskaede-20-m']);
    const [lanterner, kaede] = borde.addons;
    assert.equal(lanterner.addonLabel, 'To ekstra bordlanterner');
    assert.equal(lanterner.unitQty, 2);
    assert.equal(lanterner.addsTables, 2);
    assert.equal(lanterner.maxCount, 4);
    assert.equal(lanterner.quantity, 30, 'kolonnen package_addons.quantity må ikke overskrive lagerantallet');
    assert.equal(lanterner.stock, 30);
    // Produktfelterne, siderne skal bruge
    assert.equal(lanterner.id, idOf(db, 'products', 'bordlanterner'));
    assert.equal(lanterner.name, 'Bordlanterner til ét bord');
    assert.equal(lanterner.price, 110);
    assert.equal(lanterner.hasPrice, true);
    assert.equal(lanterner.url, '/pynt/bordlanterner');
    assert.equal(lanterner.image.url, '/img/seed/bordlys.svg');
    assert.ok(lanterner.summary);

    assert.equal(kaede.addonLabel, 'Tilføj lyskæde over bordene');
    assert.equal(kaede.unitQty, 1);
    assert.equal(kaede.addsTables, 0);
    assert.equal(kaede.maxCount, 1);
    assert.equal(kaede.quantity, 10);

    assert.equal(borde.tableAddon.slug, 'bordlanterner');
    assert.equal(borde.tableAddon.maxCount, 4);
    // Demo-indholdets tilvalg giver ingen ekstra borde
    const have = pkg(db, 'sommerfest-lille-have');
    assert.deepEqual(slugs(have.addons), ['lyskaede-20-m', 'lysbuer', 'bordlys-led']);
    assert.deepEqual(have.addons.map((a) => a.addsTables), [0, 0, 0]);
    assert.equal(have.tableAddon, null);
    assert.equal(pkg(db, 'cafe-indgang-jul').tableAddon, null);
    assert.equal(pkg(db, 'cafe-indgang-foraar').addons.length, 0);

    // Uden egen tekst laves en ud fra produktets navn
    db.run("UPDATE package_addons SET label = '' WHERE product_id = :id", { id: kaede.id });
    assert.equal(pkg(db, 'bordlanterner-otte-borde').addons[1].addonLabel, 'Tilføj lyskæde 20 m med store pærer');
    assert.equal(pkg(db, 'sommerfest-lille-have').addons[0].addonLabel, 'Tilføj lyskæde 20 m med store pærer');
  });

  test('merprisen for et tilvalg er antal × unitQty × produktets pris for perioden', () => {
    const db = freshDb();
    medBordpakke(db);
    const [lanterner, kaede] = pkg(db, 'bordlanterner-otte-borde').addons;
    assert.equal(catalog.addonPrice(lanterner), 220); // 1 × 2 × 110
    assert.equal(catalog.addonPrice(lanterner, 3), 660);
    assert.equal(catalog.addonPrice(lanterner, 0), 0);
    assert.equal(catalog.addonPrice(kaede, 1, 10), 225 + 3 * 15); // 7 dage inkluderet, 15 kr. pr. ekstra dag
    // Påsketræet til påskehaven: 14 dage inkluderet og ingen pris pr. ekstra dag
    const [trae] = pkg(db, 'paaskehaven').addons;
    assert.equal(catalog.addonPrice(trae, 1, 30), 165);
    db.run("UPDATE products SET price = 0 WHERE slug = 'bordlanterner'");
    const udenPris = pkg(db, 'bordlanterner-otte-borde').addons[0];
    assert.equal(udenPris.hasPrice, false);
    assert.equal(udenPris.priceText, 'Pris efter aftale');
    assert.equal(catalog.addonPrice(udenPris, 2), 0);
  });

  test('skjulte produkter er ikke tilvalg', () => {
    const db = freshDb();
    medBordpakke(db);
    db.run("UPDATE products SET active = 0 WHERE slug = 'bordlanterner'");
    const borde = pkg(db, 'bordlanterner-otte-borde');
    assert.deepEqual(slugs(borde.addons), ['lyskaede-20-m']);
    assert.equal(borde.tableAddon, null);
    db.run("UPDATE products SET active = 0 WHERE slug = 'paasketrae'");
    assert.deepEqual(pkg(db, 'paaskehaven').addons, []);
  });
});

// ---------- Filtre (6.1) ----------

describe('filtre på produkter', () => {
  test('uden filtre vises alle aktive produkter', () => {
    const db = freshDb();
    assert.equal(catalog.listProducts(db).length, ALLE_PRODUKTER);
    db.run("UPDATE products SET active = 0 WHERE slug = 'skelet-160-cm'");
    assert.equal(catalog.listProducts(db).length, ALLE_PRODUKTER - 1);
    assert.equal(catalog.listProducts(db, { includeInactive: true }).length, ALLE_PRODUKTER);
  });

  test('anledning og gruppe', () => {
    const db = freshDb();
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { occasion: 'paaske' }))),
      ['doerkrans-foraar', 'kaempe-paaskeaeg', 'paaskehare-120-cm', 'paasketrae', 'plantekummer-foraar']);
    // Gruppen »have« = anledningen »sommer«
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { group: 'have' }))),
      ['blomsterguirlande', 'bordlys-led', 'lysbuer', 'lyskaede-20-m', 'plantekummer-sommer']);
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { group: 'erhverv' }))), [
      'blomsterguirlande', 'doerkrans-efteraar', 'doerkrans-foraar', 'grantraeer-i-krukker', 'julekrans-med-lys', 'julemand-180-cm',
      'juletrae-med-lys', 'lysende-gaveaesker', 'plantekummer-efteraar', 'plantekummer-foraar', 'plantekummer-sommer',
    ]);
    // Højtider = påske, halloween og jul: alt undtagen det, der kun hører til haven
    assert.equal(catalog.listProducts(db, { group: 'hoejtider' }).length, 18);
    // Gruppe og anledning kan kombineres
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { group: 'erhverv', occasion: 'jul' }))),
      ['grantraeer-i-krukker', 'julekrans-med-lys', 'julemand-180-cm', 'juletrae-med-lys', 'lysende-gaveaesker']);
    assert.deepEqual(catalog.listProducts(db, { occasion: 'findes-ikke' }), []);
    // De fjernede anledninger findes ikke længere
    assert.deepEqual(catalog.listProducts(db, { occasion: 'konfirmation' }), []);
    // En ukendt gruppe er ikke et filter
    assert.equal(catalog.listProducts(db, { group: 'findes-ikke' }).length, ALLE_PRODUKTER);
    assert.equal(catalog.listProducts(db, { group: 'bryllup' }).length, ALLE_PRODUKTER);
  });

  test('placering', () => {
    const db = freshDb();
    const ude = catalog.listProducts(db, { placement: 'udendoers' });
    const inde = catalog.listProducts(db, { placement: 'indendoers' });
    assert.ok(ude.every((p) => p.placement !== 'indendoers'));
    assert.ok(inde.every((p) => p.placement !== 'udendoers'));
    assert.ok(slugs(inde).includes('paasketrae') && !slugs(ude).includes('paasketrae'));
    assert.ok(slugs(ude).includes('lysbuer') && !slugs(inde).includes('lysbuer'));
    assert.ok(slugs(ude).includes('lyskaede-20-m') && slugs(inde).includes('lyskaede-20-m'));
    assert.equal(ude.length + inde.length - catalog.listProducts(db).filter((p) => p.placement === 'begge').length, ALLE_PRODUKTER);
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { group: 'erhverv', placement: 'indendoers' }))),
      ['blomsterguirlande', 'julemand-180-cm', 'juletrae-med-lys', 'lysende-gaveaesker']);
  });

  test('budgetvalgene er data med nøgle, tekst, min og max', () => {
    assert.deepEqual(catalog.PRODUCT_BUDGETS, [
      { key: 'u250', label: 'Op til 250 kr.', min: 0, max: 250 },
      { key: '250-500', label: '250–500 kr.', min: 250, max: 500 },
      { key: '500-1000', label: '500–1.000 kr.', min: 500, max: 1000 },
      { key: 'o1000', label: 'Over 1.000 kr.', min: 1000, max: null },
    ]);
    assert.deepEqual(catalog.PACKAGE_BUDGETS, [
      { key: 'u1000', label: 'Op til 1.000 kr.', min: 0, max: 1000 },
      { key: '1000-2500', label: '1.000–2.500 kr.', min: 1000, max: 2500 },
      { key: 'o2500', label: 'Over 2.500 kr.', min: 2500, max: null },
    ]);
    assert.equal(catalog.productBudget('250-500').max, 500);
    assert.equal(catalog.packageBudget('o2500').min, 2500);
    assert.equal(catalog.productBudget('u1000'), null, 'pakkernes nøgler gælder ikke for produkter');
    assert.equal(catalog.packageBudget('u250'), null);
    assert.equal(catalog.productBudget(''), null);
    assert.equal(catalog.productBudget(undefined), null);
  });

  test('inBudget: min er eksklusiv, max er inklusiv, og varer uden pris er aldrig med', () => {
    const [u250, m250, m500, o1000] = catalog.PRODUCT_BUDGETS;
    assert.equal(catalog.inBudget({ price: 250 }, u250), true);
    assert.equal(catalog.inBudget({ price: 250 }, m250), false);
    assert.equal(catalog.inBudget({ price: 251 }, m250), true);
    assert.equal(catalog.inBudget({ price: 500 }, m250), true);
    assert.equal(catalog.inBudget({ price: 500 }, m500), false);
    assert.equal(catalog.inBudget({ price: 1000 }, m500), true);
    assert.equal(catalog.inBudget({ price: 1000 }, o1000), false);
    assert.equal(catalog.inBudget({ price: 1001 }, o1000), true);
    assert.equal(catalog.inBudget({ price: 99999 }, o1000), true);
    assert.equal(catalog.inBudget({ price: 0 }, u250), false);
    assert.equal(catalog.inBudget({ price: 100 }, null), true, 'uden budgetvalg er alt med');
  });

  test('hvert budgetvalg giver varerne i intervallet, målt på grundprisen', () => {
    const db = freshDb();
    const antal = (budget) => catalog.listProducts(db, { budget }).length;
    assert.equal(antal('u250'), 11);
    assert.equal(antal('250-500'), 9);
    assert.equal(antal('500-1000'), 2);
    assert.equal(antal('o1000'), 0);
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { budget: '500-1000' }))), ['juletrae-med-lys', 'lysbuer']);
    for (const b of catalog.PRODUCT_BUDGETS) {
      for (const p of catalog.listProducts(db, { budget: b.key })) {
        assert.ok(p.price > b.min && (b.max === null || p.price <= b.max), `${p.slug} i ${b.key}`);
      }
    }
    // Hver vare med pris ligger i præcis ét interval – og alle demo-indholdets varer har en pris
    assert.equal(antal('u250') + antal('250-500') + antal('500-1000') + antal('o1000'), ALLE_PRODUKTER);
    // 1.000 kr. er »500–1.000 kr.«, 1.001 kr. er »Over 1.000 kr.«
    db.run("UPDATE products SET price = 1000 WHERE slug = 'lysbuer'");
    assert.ok(slugs(catalog.listProducts(db, { budget: '500-1000' })).includes('lysbuer'));
    db.run("UPDATE products SET price = 1001 WHERE slug = 'lysbuer'");
    assert.deepEqual(slugs(catalog.listProducts(db, { budget: 'o1000' })), ['lysbuer']);
    // Et ukendt budgetvalg er ikke et filter
    assert.equal(antal('findes-ikke'), ALLE_PRODUKTER);
  });

  test('varer med »Pris efter aftale« vises kun uden budgetfilter', () => {
    const db = freshDb();
    medYdelse(db);
    db.run("UPDATE products SET price = 0 WHERE slug = 'paaskehare-120-cm'");
    for (const slug of ['opsaetning-af-pynt', 'paaskehare-120-cm']) {
      assert.ok(slugs(catalog.listProducts(db)).includes(slug), slug);
      for (const b of catalog.PRODUCT_BUDGETS) {
        assert.ok(!slugs(catalog.listProducts(db, { budget: b.key })).includes(slug), `${slug} i ${b.key}`);
      }
    }
    assert.ok(slugs(catalog.listProducts(db, { group: 'erhverv' })).includes('opsaetning-af-pynt'));
    assert.ok(slugs(catalog.listProducts(db, { occasion: 'paaske' })).includes('paaskehare-120-cm'));
  });

  test('filtrene kan kombineres', () => {
    const db = freshDb();
    assert.deepEqual(slugs(catalog.listProducts(db, { group: 'have', budget: '500-1000' })), ['lysbuer']);
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { group: 'erhverv', budget: '250-500', placement: 'indendoers' }))), ['julemand-180-cm']);
    assert.deepEqual(catalog.listProducts(db, { group: 'erhverv', budget: 'o1000' }), []);
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { occasion: 'paaske', budget: 'u250' }))), ['doerkrans-foraar', 'paasketrae']);
    assert.deepEqual(sorted(slugs(catalog.listProducts(db, { occasion: 'jul', budget: '250-500', featured: true }))), ['julemand-180-cm', 'oplyst-rensdyr']);
  });

  test('productBudgetChoices giver kun de budgetvalg, der har resultater med de øvrige valg', () => {
    const db = freshDb();
    const alle = catalog.productBudgetChoices(db);
    // Intet koster over 1.000 kr.
    assert.deepEqual(alle.map((b) => [b.key, b.count]), [['u250', 11], ['250-500', 9], ['500-1000', 2]]);
    assert.equal(alle[0].label, 'Op til 250 kr.');
    assert.deepEqual(catalog.productBudgetChoices(db, { group: 'erhverv' }).map((b) => [b.key, b.count]), [['u250', 5], ['250-500', 5], ['500-1000', 1]]);
    assert.deepEqual(catalog.productBudgetChoices(db, { group: 'erhverv', placement: 'indendoers' }).map((b) => [b.key, b.count]), [['u250', 2], ['250-500', 1], ['500-1000', 1]]);
    assert.deepEqual(catalog.productBudgetChoices(db, { occasion: 'paaske', placement: 'indendoers' }).map((b) => b.key), ['u250']);
    // Det valgte budget selv tæller ikke med som »øvrige valg«
    assert.deepEqual(catalog.productBudgetChoices(db, { group: 'erhverv', budget: 'u250' }).map((b) => b.key), ['u250', '250-500', '500-1000']);
    assert.deepEqual(catalog.productBudgetChoices(db, { occasion: 'findes-ikke' }), []);
    db.run("UPDATE products SET price = 1195 WHERE slug = 'lysbuer'");
    assert.deepEqual(catalog.productBudgetChoices(db).map((b) => [b.key, b.count]), [['u250', 11], ['250-500', 9], ['500-1000', 1], ['o1000', 1]]);
    // Listen selv ændres ikke
    assert.equal(catalog.PRODUCT_BUDGETS[0].count, undefined);
  });
});

describe('filtre på pakker', () => {
  test('uden filtre vises alle aktive pakker i rækkefølge', () => {
    const db = freshDb();
    const alle = catalog.listPackages(db);
    assert.equal(alle.length, ALLE_PAKKER);
    assert.deepEqual(slugs(alle), ['cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul',
      'sommerfest-lille-have', 'julehuset', 'firmaets-indgang', 'uhyggelig-indkoersel', 'paaskehaven']);
    db.run("UPDATE packages SET active = 0 WHERE slug = 'paaskehaven'");
    assert.equal(catalog.listPackages(db).length, ALLE_PAKKER - 1);
    assert.equal(catalog.listPackages(db, { includeInactive: true }).length, ALLE_PAKKER);
  });

  test('anledning gælder alle pakkens anledninger – ikke kun den primære', () => {
    const db = freshDb();
    assert.deepEqual(slugs(catalog.listPackages(db, { occasion: 'jul' })), ['cafe-indgang-jul', 'julehuset', 'firmaets-indgang']);
    assert.deepEqual(slugs(catalog.listPackages(db, { occasion: 'halloween' })), ['cafe-indgang-efteraar', 'uhyggelig-indkoersel']);
    assert.deepEqual(slugs(catalog.listPackages(db, { occasion: 'paaske' })), ['paaskehaven']);
    assert.deepEqual(slugs(catalog.listPackages(db, { occasion: 'sommer' })), ['cafe-indgang-sommer', 'sommerfest-lille-have']);
    assert.deepEqual(catalog.listPackages(db, { occasion: 'findes-ikke' }), []);
    assert.deepEqual(catalog.listPackages(db, { occasion: 'bryllup' }), []);
  });

  test('gruppe: mindst én anledning i gruppen; primaryGroup: den primære anledning i gruppen', () => {
    const db = freshDb();
    assert.deepEqual(slugs(catalog.listPackages(db, { group: 'erhverv' })),
      ['cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul', 'firmaets-indgang']);
    assert.deepEqual(slugs(catalog.listPackages(db, { group: 'hoejtider' })),
      ['cafe-indgang-efteraar', 'cafe-indgang-jul', 'julehuset', 'firmaets-indgang', 'uhyggelig-indkoersel', 'paaskehaven']);
    assert.deepEqual(slugs(catalog.listPackages(db, { group: 'have' })), ['cafe-indgang-sommer', 'sommerfest-lille-have']);

    assert.deepEqual(slugs(catalog.listPackages(db, { primaryGroup: 'hoejtider' })), ['julehuset', 'uhyggelig-indkoersel', 'paaskehaven']);
    assert.deepEqual(slugs(catalog.listPackages(db, { primaryGroup: 'have' })), ['sommerfest-lille-have']);
    assert.deepEqual(slugs(catalog.listPackages(db, { primaryGroup: 'erhverv' })),
      ['cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul', 'firmaets-indgang']);
    // Gruppe og anledning kan kombineres
    assert.deepEqual(slugs(catalog.listPackages(db, { group: 'erhverv', occasion: 'jul' })), ['cafe-indgang-jul', 'firmaets-indgang']);
    assert.equal(catalog.listPackages(db, { group: 'findes-ikke' }).length, ALLE_PAKKER);
    assert.equal(catalog.listPackages(db, { group: 'fest' }).length, ALLE_PAKKER, 'fest er ikke længere en gruppe');
  });

  test('sted: inde, når alle dele kan stå inde – ude, når alle kan stå ude', () => {
    const db = freshDb();
    // Bordlys og lyskæde kan stå både inde og ude
    assert.deepEqual(pkg(db, 'sommerfest-lille-have').sted, { inde: true, ude: true });
    // Plantekummer, kranse og påskeharen er kun til udendørs brug
    assert.deepEqual(pkg(db, 'cafe-indgang-foraar').sted, { inde: false, ude: true });
    assert.deepEqual(pkg(db, 'julehuset').sted, { inde: false, ude: true });
    assert.deepEqual(pkg(db, 'paaskehaven').sted, { inde: false, ude: true });

    assert.deepEqual(slugs(catalog.listPackages(db, { sted: 'inde' })), ['sommerfest-lille-have']);
    assert.equal(catalog.listPackages(db, { sted: 'ude' }).length, ALLE_PAKKER);

    // En opsætning med kun påsketræet (kun indendørs) passer kun inde
    const stue = Number(db.run(
      "INSERT INTO packages (slug, name, price, occasion_id, sort) VALUES ('paasketrae-i-stuen', 'Påsketræ i stuen', 150, :o, 30)",
      { o: idOf(db, 'occasions', 'paaske') },
    ).lastInsertRowid);
    db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:stue, :p, 1)', { stue, p: idOf(db, 'products', 'paasketrae') });
    assert.deepEqual(pkg(db, 'paasketrae-i-stuen').sted, { inde: true, ude: false });
    assert.equal(catalog.fitsPlace(pkg(db, 'paasketrae-i-stuen'), 'inde'), true);
    assert.equal(catalog.fitsPlace(pkg(db, 'paasketrae-i-stuen'), 'ude'), false);
    assert.equal(catalog.fitsPlace(pkg(db, 'paasketrae-i-stuen'), ''), true, 'uden valg passer alt');
    assert.equal(catalog.fitsPlace(pkg(db, 'paasketrae-i-stuen'), 'findes-ikke'), true);
    assert.deepEqual(slugs(catalog.listPackages(db, { sted: 'inde' })), ['sommerfest-lille-have', 'paasketrae-i-stuen']);
    const ude = slugs(catalog.listPackages(db, { sted: 'ude' }));
    assert.equal(ude.length, ALLE_PAKKER);
    assert.ok(!ude.includes('paasketrae-i-stuen'));

    // En blandet pakke (én del kun inde, én del kun ude) passer ingen af stederne
    db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pk, :p, 1)', {
      pk: idOf(db, 'packages', 'paaskehaven'), p: idOf(db, 'products', 'paasketrae'),
    });
    assert.deepEqual(pkg(db, 'paaskehaven').sted, { inde: false, ude: false });
    assert.ok(!slugs(catalog.listPackages(db, { sted: 'inde' })).includes('paaskehaven'));
    assert.ok(!slugs(catalog.listPackages(db, { sted: 'ude' })).includes('paaskehaven'));
    assert.ok(slugs(catalog.listPackages(db)).includes('paaskehaven'));
  });

  test('hvert budgetvalg giver pakkerne i intervallet', () => {
    const db = freshDb();
    assert.equal(catalog.listPackages(db, { budget: 'u1000' }).length, 8);
    assert.deepEqual(slugs(catalog.listPackages(db, { budget: '1000-2500' })), ['julehuset']);
    assert.deepEqual(catalog.listPackages(db, { budget: 'o2500' }), []);
    // 1.000 kr. er »Op til 1.000 kr.«, 2.501 kr. er »Over 2.500 kr.«
    assert.ok(slugs(catalog.listPackages(db, { budget: 'u1000' })).includes('paaskehaven'));
    db.run("UPDATE packages SET price = 1000 WHERE slug = 'paaskehaven'");
    assert.ok(slugs(catalog.listPackages(db, { budget: 'u1000' })).includes('paaskehaven'));
    db.run("UPDATE packages SET price = 2501 WHERE slug = 'julehuset'");
    assert.deepEqual(slugs(catalog.listPackages(db, { budget: 'o2500' })), ['julehuset']);
    assert.equal(catalog.listPackages(db, { budget: 'findes-ikke' }).length, ALLE_PAKKER);
  });

  test('pakker med »Pris efter aftale« vises kun uden budgetfilter', () => {
    const db = freshDb();
    db.run("UPDATE packages SET price = 0 WHERE slug = 'julehuset'");
    assert.ok(slugs(catalog.listPackages(db)).includes('julehuset'));
    assert.ok(slugs(catalog.listPackages(db, { group: 'hoejtider' })).includes('julehuset'));
    for (const b of catalog.PACKAGE_BUDGETS) {
      assert.ok(!slugs(catalog.listPackages(db, { budget: b.key })).includes('julehuset'), b.key);
    }
  });

  test('filtrene kan kombineres', () => {
    const db = freshDb();
    assert.deepEqual(slugs(catalog.listPackages(db, { group: 'have', sted: 'inde', budget: 'u1000' })), ['sommerfest-lille-have']);
    assert.deepEqual(slugs(catalog.listPackages(db, { occasion: 'halloween', sted: 'ude' })), ['cafe-indgang-efteraar', 'uhyggelig-indkoersel']);
    assert.deepEqual(slugs(catalog.listPackages(db, { group: 'hoejtider', budget: 'u1000', sted: 'ude', featured: true })),
      ['firmaets-indgang', 'uhyggelig-indkoersel', 'paaskehaven']);
    assert.deepEqual(catalog.listPackages(db, { group: 'erhverv', sted: 'inde' }), []);
    assert.deepEqual(slugs(catalog.listPackages(db, { group: 'hoejtider', featured: true, budget: '1000-2500' })), ['julehuset']);
  });

  test('fremhævede pakker', () => {
    const db = freshDb();
    // Sæsonernes opsætninger er fremhævet; caféindgangene er ikke
    const fremhaevet = slugs(catalog.listPackages(db, { featured: true }));
    assert.deepEqual(fremhaevet, ['sommerfest-lille-have', 'julehuset', 'firmaets-indgang', 'uhyggelig-indkoersel', 'paaskehaven']);
    assert.ok(!fremhaevet.some((slug) => slug.startsWith('cafe-indgang-')));
    db.run('UPDATE packages SET featured = 0');
    db.run("UPDATE packages SET featured = 1 WHERE slug IN ('cafe-indgang-jul', 'paaskehaven')");
    assert.deepEqual(slugs(catalog.listPackages(db, { featured: true })), ['cafe-indgang-jul', 'paaskehaven']);
    assert.deepEqual(slugs(catalog.listPackages(db, { featured: true, group: 'erhverv' })), ['cafe-indgang-jul']);
  });

  test('packageBudgetChoices giver kun de budgetvalg, der har resultater med de øvrige valg', () => {
    const db = freshDb();
    assert.deepEqual(catalog.packageBudgetChoices(db).map((b) => [b.key, b.count]), [['u1000', 8], ['1000-2500', 1]]);
    assert.deepEqual(catalog.packageBudgetChoices(db, { group: 'erhverv' }).map((b) => b.key), ['u1000']);
    assert.deepEqual(catalog.packageBudgetChoices(db, { group: 'hoejtider' }).map((b) => [b.key, b.count]), [['u1000', 5], ['1000-2500', 1]]);
    // Stedet tæller med: indendørs i haven er der kun sommerlyset under 1.000 kr.
    assert.deepEqual(catalog.packageBudgetChoices(db, { group: 'have', sted: 'inde' }).map((b) => [b.key, b.count]), [['u1000', 1]]);
    assert.deepEqual(catalog.packageBudgetChoices(db, { group: 'hoejtider', sted: 'inde' }), []);
    assert.deepEqual(catalog.packageBudgetChoices(db, { group: 'hoejtider', sted: 'ude', budget: 'u1000' }).map((b) => b.key), ['u1000', '1000-2500']);
    assert.deepEqual(catalog.packageBudgetChoices(db, { occasion: 'findes-ikke' }), []);
    db.run("UPDATE packages SET price = 2600 WHERE slug = 'julehuset'");
    assert.deepEqual(catalog.packageBudgetChoices(db).map((b) => b.key), ['u1000', 'o2500']);
  });

  test('comparablePackages: op til to andre pakker fra samme gruppe', () => {
    const db = freshDb();
    assert.deepEqual(slugs(catalog.comparablePackages(db, pkg(db, 'paaskehaven'))), ['julehuset', 'uhyggelig-indkoersel']);
    assert.deepEqual(slugs(catalog.comparablePackages(db, pkg(db, 'julehuset'))), ['uhyggelig-indkoersel', 'paaskehaven']);
    assert.deepEqual(slugs(catalog.comparablePackages(db, pkg(db, 'cafe-indgang-sommer'))), ['cafe-indgang-foraar', 'cafe-indgang-efteraar']);
    assert.equal(catalog.comparablePackages(db, pkg(db, 'cafe-indgang-sommer'), { limit: 10 }).length, 4);
    // Alene i sin gruppe: intet at sammenligne med
    assert.deepEqual(catalog.comparablePackages(db, pkg(db, 'sommerfest-lille-have')), []);
    db.run("UPDATE packages SET occasion_id = NULL WHERE slug = 'paaskehaven'");
    assert.deepEqual(catalog.comparablePackages(db, pkg(db, 'paaskehaven')), []);
  });
});

// ---------- Forsiden (5.2) ----------

describe('forsidens valg', () => {
  test('currentSeason følger datoerne i 3.3', () => {
    const forventet = {
      '2027-03-01': 'foraar', '2027-04-15': 'foraar', '2027-05-31': 'foraar',
      '2027-06-01': 'sommer', '2027-07-15': 'sommer', '2027-08-31': 'sommer',
      '2027-09-01': 'efteraar', '2027-10-15': 'efteraar', '2027-11-14': 'efteraar',
      '2027-11-15': 'jul', '2027-12-24': 'jul', '2027-12-31': 'jul', '2028-01-01': 'jul', '2028-02-29': 'jul', '2027-02-28': 'jul',
    };
    for (const [dato, saeson] of Object.entries(forventet)) assert.equal(catalog.currentSeason(dato), saeson, dato);
    // Uden dato – eller med en ugyldig – bruges »i dag«
    assert.equal(paaDato('2027-07-01', () => catalog.currentSeason()), 'sommer');
    assert.equal(paaDato('2026-11-20', () => catalog.currentSeason()), 'jul');
    assert.equal(paaDato('2027-07-01', () => catalog.currentSeason('ikke-en-dato')), 'sommer');
    assert.equal(paaDato('2027-04-01', () => catalog.currentSeason('')), 'foraar');
    assert.equal(paaDato('2027-10-01', () => catalog.currentSeason(null)), 'efteraar');
  });

  test('de faste lister AREAS, SEASONS og PLACES', () => {
    assert.deepEqual({ ...catalog.AREAS }, { indgang: 'Caféindgang', vindue: 'Butiksvindue', reception: 'Reception' });
    assert.deepEqual({ ...catalog.SEASONS }, { foraar: 'Forår', sommer: 'Sommer', efteraar: 'Efterår', jul: 'Jul' });
    assert.deepEqual({ ...catalog.PLACES }, { cafe: 'Café eller restaurant', butik: 'Butik', reception: 'Kontor eller reception', andet: 'Andet' });
    assert.deepEqual(Object.keys(catalog.SEASONS), ['foraar', 'sommer', 'efteraar', 'jul']);
    // Pakkefiltret »sted« har netop de to valg
    assert.deepEqual({ ...catalog.STEDER }, { inde: 'Indendørs', ude: 'Udendørs' });
  });

  const SAESONER = [
    ['forår', '2027-04-10', 'cafe-indgang-foraar', 'Caféens indgang – forår'],
    ['sommer', '2027-07-01', 'cafe-indgang-sommer', 'Caféens indgang – sommer'],
    ['efterår', '2027-10-01', 'cafe-indgang-efteraar', 'Caféens indgang – efterår'],
    ['jul', '2026-12-07', 'cafe-indgang-jul', 'Caféens indgang – jul'],
  ];
  for (const [navn, dato, slug, pakkenavn] of SAESONER) {
    test(`tre opsætninger (${navn}): højtider, sæsonens caféindgang og haven`, () => {
      const db = freshDb();
      const valg = paaDato(dato, () => catalog.frontpagePackages(db));
      assert.deepEqual(valg.map((v) => v.group.slug), ['hoejtider', 'erhverv', 'have']);
      assert.deepEqual(valg.map((v) => v.group.name), ['Højtider', 'Butik og erhverv', 'Have og sommer']);
      assert.deepEqual(valg.map((v) => v.pkg.slug), ['julehuset', slug, 'sommerfest-lille-have']);
      assert.deepEqual(valg.map((v) => v.pkg.name), ['Jul i forhaven', pakkenavn, 'Sommerlys i en lille have']);
      // Pakkerne er klar til et kort: billede, indhold og pris
      for (const v of valg) {
        assert.ok(v.pkg.image.url && v.pkg.items.length && v.pkg.url, v.pkg.slug);
      }
      // Datoen kan også gives direkte
      assert.equal(catalog.frontpagePackages(db, dato)[1].pkg.slug, slug);
    });
  }

  test('sæsongrænserne: 14. november er efterår, 15. november er jul', () => {
    const db = freshDb();
    assert.equal(paaDato('2027-11-14', () => catalog.frontpagePackages(db))[1].pkg.slug, 'cafe-indgang-efteraar');
    assert.equal(paaDato('2027-11-15', () => catalog.frontpagePackages(db))[1].pkg.slug, 'cafe-indgang-jul');
    assert.equal(paaDato('2028-02-29', () => catalog.frontpagePackages(db))[1].pkg.slug, 'cafe-indgang-jul');
    assert.equal(paaDato('2028-03-01', () => catalog.frontpagePackages(db))[1].pkg.slug, 'cafe-indgang-foraar');
  });

  test('pr. gruppe: primær anledning i gruppen, fremhævede først, derefter rækkefølge', () => {
    const db = freshDb();
    const valgte = () => paaDato('2027-07-01', () => catalog.frontpagePackages(db)).map((v) => v.pkg.slug);
    assert.equal(valgte()[0], 'julehuset');
    // Julehuset, halloweenindkørslen og påskehaven er alle fremhævet: rækkefølgen afgør
    db.run("UPDATE packages SET sort = -5 WHERE slug = 'paaskehaven'");
    assert.equal(valgte()[0], 'paaskehaven', 'blandt fremhævede afgør rækkefølgen');
    db.run("UPDATE packages SET featured = 0 WHERE slug = 'paaskehaven'");
    assert.equal(valgte()[0], 'julehuset', 'fremhævet går forud for rækkefølge');
    // »Caféens indgang – efterår« har halloween som sekundær anledning og må ikke vælges for gruppen højtider
    db.run("UPDATE packages SET featured = 1, sort = -9 WHERE slug = 'cafe-indgang-efteraar'");
    assert.equal(valgte()[0], 'julehuset');
    // Skjulte pakker vælges ikke
    db.run("UPDATE packages SET active = 0 WHERE slug = 'julehuset'");
    assert.equal(valgte()[0], 'uhyggelig-indkoersel');
    // En gruppe uden pakker springes over
    db.run("UPDATE packages SET active = 0 WHERE slug = 'sommerfest-lille-have'");
    assert.deepEqual(valgte(), ['uhyggelig-indkoersel', 'cafe-indgang-sommer']);
  });

  test('erhverv uden galleripakke for sæsonen følger den almindelige regel', () => {
    const db = freshDb();
    const erhverv = () => paaDato('2027-07-01', () => catalog.frontpagePackages(db)).find((v) => v.group.slug === 'erhverv').pkg.slug;
    assert.equal(erhverv(), 'cafe-indgang-sommer');
    // Billedet for sommer peger ikke længere på en pakke: fremhævet pakke med erhverv som primær anledning
    db.run("UPDATE showcase SET package_id = NULL WHERE area = 'indgang' AND season = 'sommer'");
    assert.equal(erhverv(), 'firmaets-indgang');
    db.run("UPDATE packages SET featured = 0 WHERE slug = 'firmaets-indgang'");
    assert.equal(erhverv(), 'cafe-indgang-foraar');
    // Galleripakken er skjult: også den almindelige regel
    db.run("UPDATE showcase SET package_id = (SELECT id FROM packages WHERE slug = 'cafe-indgang-sommer') WHERE area = 'indgang' AND season = 'sommer'");
    assert.equal(erhverv(), 'cafe-indgang-sommer');
    db.run("UPDATE packages SET active = 0 WHERE slug = 'cafe-indgang-sommer'");
    assert.equal(erhverv(), 'cafe-indgang-foraar');
    // Kun galleriet for indgangen tæller
    db.run("UPDATE showcase SET package_id = (SELECT id FROM packages WHERE slug = 'cafe-indgang-jul') WHERE area = 'vindue' AND season = 'sommer'");
    assert.equal(erhverv(), 'cafe-indgang-foraar');
  });

  test('samme pakke vises aldrig to gange', () => {
    const db = freshDb();
    // Galleriet for sommer peger på julehuset: det vises under erhverv, og højtider får sin næste pakke
    db.run("UPDATE showcase SET package_id = (SELECT id FROM packages WHERE slug = 'julehuset') WHERE area = 'indgang' AND season = 'sommer'");
    const valg = paaDato('2027-07-01', () => catalog.frontpagePackages(db));
    assert.deepEqual(valg.map((v) => [v.group.slug, v.pkg.slug]),
      [['hoejtider', 'uhyggelig-indkoersel'], ['erhverv', 'julehuset'], ['have', 'sommerfest-lille-have']]);
    assert.equal(new Set(valg.map((v) => v.pkg.id)).size, valg.length);
  });

  test('find efter budget: kun de valg, der har pakker', () => {
    const db = freshDb();
    assert.deepEqual(catalog.frontpageBudgets(db).map((b) => [b.key, b.label]), [['u1000', 'Op til 1.000 kr.'], ['1000-2500', '1.000–2.500 kr.']]);
    db.run("UPDATE packages SET price = 2995 WHERE slug = 'firmaets-indgang'");
    assert.deepEqual(catalog.frontpageBudgets(db).map((b) => b.key), ['u1000', '1000-2500', 'o2500']);
    db.run('UPDATE packages SET active = 0 WHERE price <= 1000');
    assert.deepEqual(catalog.frontpageBudgets(db).map((b) => b.key), ['1000-2500', 'o2500']);
  });
});

// ---------- Inspirationsmærket (2) ----------

describe('inspirationsmærket', () => {
  test('tegnede pladsholdere og mærkede billeder er inspiration', () => {
    const db = freshDb();
    const foto = '/uploads/mit-foto.jpg';
    assert.equal(catalog.isInspiration(db, '/img/seed/paaske-indgang.svg'), true);
    assert.equal(catalog.isInspiration(db, '/img/logo.svg'), false);
    assert.equal(catalog.isInspiration(db, foto), false);
    assert.equal(catalog.isInspiration(db, ''), false);
    assert.equal(catalog.isInspiration(db, null), false);
    assert.equal(catalog.isInspiration(db, undefined), false);

    catalog.markInspiration(db, foto);
    assert.equal(catalog.isInspiration(db, foto), true);
    catalog.markInspiration(db, foto); // to gange er ikke en fejl
    assert.deepEqual(db.all('SELECT url FROM inspiration_images').map((r) => r.url), [foto]);
    assert.equal(catalog.isInspiration(db, '/uploads/et-andet.jpg'), false);

    catalog.unmarkInspiration(db, foto);
    assert.equal(catalog.isInspiration(db, foto), false);
    catalog.unmarkInspiration(db, foto); // heller ikke en fejl
    assert.equal(db.get('SELECT COUNT(*) AS n FROM inspiration_images').n, 0);

    // setInspiration sætter eller fjerner mærket efter fluebenet
    catalog.setInspiration(db, foto, true);
    assert.equal(catalog.isInspiration(db, foto), true);
    catalog.setInspiration(db, foto, false);
    assert.equal(catalog.isInspiration(db, foto), false);
    // En tom adresse gemmes ikke
    catalog.markInspiration(db, '');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM inspiration_images').n, 0);
  });

  test('mærkets tekster er dem fra designbeskrivelsen', () => {
    assert.equal(catalog.INSPIRATION_LABEL, 'Inspiration');
    assert.equal(catalog.INSPIRATION_TEXT, 'Billedet er en illustration og viser et eksempel på opsætningen');
  });

  test('inspirationCheck slår alle mærkede billeder op på én gang', () => {
    const db = freshDb();
    catalog.markInspiration(db, '/uploads/a.jpg');
    const check = catalog.inspirationCheck(db);
    assert.equal(check('/uploads/a.jpg'), true);
    assert.equal(check('/uploads/b.jpg'), false);
    assert.equal(check('/img/seed/paaske-hero.svg'), true);
    assert.equal(check(''), false);
  });

  test('billeder fra kataloget har mærket med', () => {
    const db = freshDb();
    const hare = product(db, 'paaskehare-120-cm');
    assert.equal(hare.images.length, 2);
    assert.ok(hare.images.every((i) => i.inspiration === true));
    assert.equal(hare.image.inspiration, true);
    assert.equal(pkg(db, 'paaskehaven').image.inspiration, true);

    // Ejerens egne fotos er ikke inspiration – medmindre de mærkes ved upload
    const id = idOf(db, 'products', 'paaskehare-120-cm');
    db.run("UPDATE product_images SET url = '/uploads/hare.jpg' WHERE product_id = :id AND sort = 0", { id });
    db.run("UPDATE packages SET image_url = '/uploads/paaske.jpg' WHERE slug = 'paaskehaven'");
    assert.equal(product(db, 'paaskehare-120-cm').image.inspiration, false);
    assert.deepEqual(product(db, 'paaskehare-120-cm').images.map((i) => i.inspiration), [false, true]);
    assert.equal(pkg(db, 'paaskehaven').image.inspiration, false);
    catalog.markInspiration(db, '/uploads/hare.jpg');
    catalog.markInspiration(db, '/uploads/paaske.jpg');
    assert.equal(product(db, 'paaskehare-120-cm').image.inspiration, true);
    assert.equal(pkg(db, 'paaskehaven').image.inspiration, true);
    assert.equal(catalog.listPackages(db).find((p) => p.slug === 'paaskehaven').image.inspiration, true);
  });
});

// ---------- Guides (3.3 og 4.4) ----------

describe('guides', () => {
  test('parseSteps: trin adskilt af en tom linje, første linje er overskriften', () => {
    assert.deepEqual(catalog.parseSteps('Find væggen\nDen skal være 2,5 m bred.\n\nTænd lyset\nLige før gæsterne kommer.'), [
      { heading: 'Find væggen', text: 'Den skal være 2,5 m bred.' },
      { heading: 'Tænd lyset', text: 'Lige før gæsterne kommer.' },
    ]);
    // Flere tomme linjer, mellemrum, Windows-linjeskift og et trin uden tekst
    assert.deepEqual(catalog.parseSteps('\n\n  Første  \r\nlinje et\r\nlinje to\r\n\r\n \r\n\r\nKun overskrift\n\n'), [
      { heading: 'Første', text: 'linje et\nlinje to' },
      { heading: 'Kun overskrift', text: '' },
    ]);
    assert.deepEqual(catalog.parseSteps(''), []);
    assert.deepEqual(catalog.parseSteps(null), []);
    assert.deepEqual(catalog.parseSteps(undefined), []);
  });

  test('listGuides giver de aktive guides i rækkefølge', () => {
    const db = freshDb();
    const guides = catalog.listGuides(db);
    assert.deepEqual(slugs(guides), ['paaskepynt-hjemme-butik-kontor', 'cafeindgang-fire-saesoner']);
    const [paaske] = guides;
    assert.equal(paaske.title, 'Sådan pynter du op til påske – hjemme, i butikken og på kontoret');
    assert.equal(paaske.url, '/inspiration/paaskepynt-hjemme-butik-kontor');
    assert.ok(paaske.summary);
    assert.deepEqual(paaske.image, { url: '/img/seed/paaske-indgang.svg', alt: paaske.image_alt, inspiration: true });
    assert.ok(paaske.image.alt.length > 10);
    assert.equal(paaske.stepList.length, 4);

    assert.deepEqual(slugs(catalog.listGuides(db, { limit: 1 })), ['paaskepynt-hjemme-butik-kontor']);
    db.run("UPDATE guides SET active = 0 WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    assert.deepEqual(slugs(catalog.listGuides(db)), ['cafeindgang-fire-saesoner']);
    assert.equal(catalog.listGuides(db, { activeOnly: false }).length, 2);
    db.run("UPDATE guides SET active = 1 WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    db.run("UPDATE guides SET sort = -1 WHERE slug = 'cafeindgang-fire-saesoner'");
    assert.deepEqual(slugs(catalog.listGuides(db)), ['cafeindgang-fire-saesoner', 'paaskepynt-hjemme-butik-kontor']);
  });

  test('getGuide giver trin og den tilknyttede pakke med dens dele', () => {
    const db = freshDb();
    const guide = catalog.getGuide(db, { slug: 'paaskepynt-hjemme-butik-kontor' });
    assert.equal(guide.title, 'Sådan pynter du op til påske – hjemme, i butikken og på kontoret');
    assert.equal(guide.stepList.length, 4);
    for (const trin of guide.stepList) {
      assert.ok(trin.heading && trin.text, JSON.stringify(trin));
      assert.doesNotMatch(trin.heading, /\n/);
    }
    assert.equal(guide.stepList[0].heading, 'Hjemme: haven, hoveddøren og terrassen');
    assert.match(guide.stepList.at(-1).text, /billede af stedet/);
    assert.equal(typeof guide.steps, 'string', 'den rå tekst er der stadig til admin-formularen');
    assert.equal(guide.package.slug, 'paaskehaven');
    assert.deepEqual(sorted(slugs(guide.package.items)), ['kaempe-paaskeaeg', 'paaskehare-120-cm']);
    assert.equal(guide.package.items.find((i) => i.slug === 'paaskehare-120-cm').url, '/pynt/paaskehare-120-cm');
    assert.equal(guide.product, null);

    assert.equal(catalog.getGuide(db, { slug: 'cafeindgang-fire-saesoner' }).package.slug, 'cafe-indgang-foraar');
    assert.equal(catalog.getGuide(db, { id: guide.id }).slug, 'paaskepynt-hjemme-butik-kontor');
    assert.equal(catalog.getGuide(db, { slug: 'findes-ikke' }), null);
  });

  // Demo-indholdet har ingen guide til et enkelt produkt længere – testen lægger selv én ind.
  function medProduktguide(db) {
    db.run(
      `INSERT INTO guides (slug, title, summary, image_url, image_alt, steps, product_id, sort)
       VALUES ('haeng-lyskaeden-op', 'Sådan hænger du lyskæden op', 'Fire trin til en lyskæde, der hænger pænt.',
         '/img/seed/lyskaede.svg', 'Lyskæde hængt op over en terrasse', :steps, :p, 5)`,
      { steps: 'Find fastgørelsespunkter\nTræer, huset eller stænger i ca. 2,5 m højde.\n\nTænd lyset\nTjek pærerne, før du hænger den op.', p: idOf(db, 'products', 'lyskaede-20-m') },
    );
  }

  test('getGuide giver det tilknyttede produkt', () => {
    const db = freshDb();
    medProduktguide(db);
    const guide = catalog.getGuide(db, { slug: 'haeng-lyskaeden-op' });
    assert.equal(guide.package, null);
    assert.equal(guide.product.slug, 'lyskaede-20-m');
    assert.equal(guide.product.url, '/pynt/lyskaede-20-m');
    assert.equal(guide.product.priceText, '225 kr.');
    assert.equal(guide.image.url, '/img/seed/lyskaede.svg');
    assert.equal(guide.stepList.length, 2);
  });

  test('skjulte guides, pakker og produkter', () => {
    const db = freshDb();
    db.run("UPDATE guides SET active = 0 WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    assert.equal(catalog.getGuide(db, { slug: 'paaskepynt-hjemme-butik-kontor' }), null);
    assert.equal(catalog.getGuide(db, { slug: 'paaskepynt-hjemme-butik-kontor', includeInactive: true }).slug, 'paaskepynt-hjemme-butik-kontor');
    db.run("UPDATE guides SET active = 1 WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    // En skjult pakke følger ikke med – guiden kan stadig læses
    db.run("UPDATE packages SET active = 0 WHERE slug = 'paaskehaven'");
    assert.equal(catalog.getGuide(db, { slug: 'paaskepynt-hjemme-butik-kontor' }).package, null);
    // Et skjult produkt følger heller ikke med
    medProduktguide(db);
    db.run("UPDATE products SET active = 0 WHERE slug = 'lyskaede-20-m'");
    assert.equal(catalog.getGuide(db, { slug: 'haeng-lyskaeden-op' }).product, null);
    // Slettes pakken, står guiden uden (ON DELETE SET NULL)
    db.run("DELETE FROM packages WHERE slug = 'cafe-indgang-foraar'");
    assert.equal(catalog.getGuide(db, { slug: 'cafeindgang-fire-saesoner' }).package, null);
    // Uden billede
    db.run("UPDATE guides SET image_url = '' WHERE slug = 'cafeindgang-fire-saesoner'");
    assert.equal(catalog.getGuide(db, { slug: 'cafeindgang-fire-saesoner' }).image, null);
  });

  test('guideFor finder guiden til en pakke eller et produkt', () => {
    const db = freshDb();
    medProduktguide(db);
    assert.equal(catalog.guideFor(db, { packageId: idOf(db, 'packages', 'paaskehaven') }).slug, 'paaskepynt-hjemme-butik-kontor');
    assert.equal(catalog.guideFor(db, { packageId: idOf(db, 'packages', 'cafe-indgang-foraar') }).slug, 'cafeindgang-fire-saesoner');
    assert.equal(catalog.guideFor(db, { productId: idOf(db, 'products', 'lyskaede-20-m') }).slug, 'haeng-lyskaeden-op');
    assert.equal(catalog.guideFor(db, { packageId: idOf(db, 'packages', 'julehuset') }), null);
    assert.equal(catalog.guideFor(db, {}), null);
    db.run("UPDATE guides SET active = 0 WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    assert.equal(catalog.guideFor(db, { packageId: idOf(db, 'packages', 'paaskehaven') }), null);
  });
});

// ---------- Erhvervsgalleriet (3.3 og 4.3) ----------

describe('erhvervsgalleriet', () => {
  test('listShowcase giver alle billeder grupperet efter område og sæson', () => {
    const db = freshDb();
    const galleri = catalog.listShowcase(db);
    assert.deepEqual(galleri.map((a) => [a.area, a.name]), [['indgang', 'Caféindgang'], ['vindue', 'Butiksvindue'], ['reception', 'Reception']]);
    for (const omraade of galleri) {
      assert.deepEqual(omraade.rows.map((r) => r.season), ['foraar', 'sommer', 'efteraar', 'jul'], omraade.area);
      assert.deepEqual(omraade.rows.map((r) => r.seasonName), ['Forår', 'Sommer', 'Efterår', 'Jul']);
      for (const r of omraade.rows) {
        assert.equal(r.area, omraade.area);
        assert.equal(r.areaName, omraade.name);
        assert.equal(r.image_url, `/img/seed/erhverv-${r.area}-${r.season}.svg`);
        assert.equal(r.inspiration, true);
        assert.ok(r.caption);
      }
    }
    // Kun indgangen har en opsætning bag billedet
    assert.deepEqual(galleri[0].rows.map((r) => r.package.slug), ['cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul']);
    assert.equal(galleri[0].rows[0].package.url, '/opsaetninger/cafe-indgang-foraar');
    assert.ok(galleri[0].rows[0].package.items.length > 0);
    assert.ok(galleri[1].rows.every((r) => r.package === null));
    assert.ok(galleri[2].rows.every((r) => r.package === null));
  });

  test('billedbeskrivelsen er »<område> <sæson>: <billedtekst>«', () => {
    const db = freshDb();
    db.run("UPDATE showcase SET caption = 'Plantekummer og en krans på døren' WHERE area = 'indgang'");
    db.run("UPDATE showcase SET caption = 'Juletræ i udstillingen' WHERE area = 'vindue' AND season = 'jul'");
    assert.equal(catalog.getShowcase(db, 'indgang', 'foraar').alt, 'Caféindgang om foråret: Plantekummer og en krans på døren');
    assert.equal(catalog.getShowcase(db, 'indgang', 'sommer').alt, 'Caféindgang om sommeren: Plantekummer og en krans på døren');
    assert.equal(catalog.getShowcase(db, 'indgang', 'efteraar').alt, 'Caféindgang om efteråret: Plantekummer og en krans på døren');
    assert.equal(catalog.getShowcase(db, 'vindue', 'jul').alt, 'Butiksvindue til jul: Juletræ i udstillingen');
    // Uden billedtekst
    db.run("UPDATE showcase SET caption = '' WHERE area = 'reception' AND season = 'jul'");
    assert.equal(catalog.getShowcase(db, 'reception', 'jul').alt, 'Reception til jul');
  });

  test('getShowcase og showcasePackage slår ét billede op', () => {
    const db = freshDb();
    const row = catalog.getShowcase(db, 'indgang', 'efteraar');
    assert.equal(row.areaName, 'Caféindgang');
    assert.equal(row.seasonName, 'Efterår');
    assert.equal(row.image_url, '/img/seed/erhverv-indgang-efteraar.svg');
    assert.equal(row.package.slug, 'cafe-indgang-efteraar');
    assert.equal(catalog.showcasePackage(db, 'indgang', 'efteraar').slug, 'cafe-indgang-efteraar');
    assert.equal(catalog.getShowcase(db, 'vindue', 'efteraar').package, null);
    assert.equal(catalog.showcasePackage(db, 'vindue', 'efteraar'), null);
    assert.equal(catalog.getShowcase(db, 'indgang', 'findes-ikke'), null);
    assert.equal(catalog.getShowcase(db, 'findes-ikke', 'jul'), null);
    assert.equal(catalog.showcasePackage(db, 'findes-ikke', 'jul'), null);
    // En række med et område eller en sæson uden for de faste lister vises ikke
    db.run("INSERT INTO showcase (area, season, image_url, caption) VALUES ('tag', 'jul', '/uploads/tag.jpg', 'Lys på taget'), ('indgang', 'vinter', '/uploads/v.jpg', 'Sne')");
    assert.equal(catalog.getShowcase(db, 'tag', 'jul'), null);
    assert.equal(catalog.getShowcase(db, 'indgang', 'vinter'), null);
    assert.equal(catalog.listShowcase(db).flatMap((a) => a.rows).length, 12);
  });

  test('skjulte og slettede pakker, egne fotos og manglende rækker', () => {
    const db = freshDb();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'cafe-indgang-sommer'");
    assert.equal(catalog.getShowcase(db, 'indgang', 'sommer').package, null);
    assert.equal(catalog.showcasePackage(db, 'indgang', 'sommer'), null);
    db.run("DELETE FROM packages WHERE slug = 'cafe-indgang-jul'");
    assert.equal(catalog.getShowcase(db, 'indgang', 'jul').package, null);

    db.run("UPDATE showcase SET image_url = '/uploads/vindue.jpg' WHERE area = 'vindue' AND season = 'foraar'");
    assert.equal(catalog.getShowcase(db, 'vindue', 'foraar').inspiration, false);
    catalog.markInspiration(db, '/uploads/vindue.jpg');
    assert.equal(catalog.getShowcase(db, 'vindue', 'foraar').inspiration, true);

    // Mangler en række, er området der stadig – med de billeder, der findes
    db.run("DELETE FROM showcase WHERE area = 'reception' AND season != 'jul'");
    db.run("DELETE FROM showcase WHERE area = 'vindue'");
    const galleri = catalog.listShowcase(db);
    assert.deepEqual(galleri.map((a) => [a.area, a.rows.map((r) => r.season)]),
      [['indgang', ['foraar', 'sommer', 'efteraar', 'jul']], ['vindue', []], ['reception', ['jul']]]);
  });
});

// ---------- Ledighed uden dato (3.4) ----------

describe('ledighed, når datoen mangler', () => {
  // En bekræftet forespørgsel på julemænd, lagt direkte i databasen.
  function bekraeftet(db, { start, end, qty }) {
    const pid = idOf(db, 'products', 'julemand-180-cm');
    const id = Number(db.run(
      `INSERT INTO inquiries (status, start_date, end_date, days, fulfilment, name, email, phone)
       VALUES ('bekraeftet', :start, :end, 0, 'afhentning', 'Test', 'test@eksempel.dk', '11111111')`, { start, end },
    ).lastInsertRowid);
    db.run(
      `INSERT INTO inquiry_items (inquiry_id, kind, ref_id, name, quantity, unit_price, line_price, components)
       VALUES (:id, 'product', :pid, 'Julemand 180 cm', :qty, 450, 450, :components)`,
      { id, pid, qty, components: JSON.stringify([{ product_id: pid, quantity: 1, name: 'Julemand 180 cm' }]) },
    );
    return { id, pid };
  }

  test('peakReserved er tom, når en dato mangler', () => {
    const db = freshDb();
    bekraeftet(db, { start: '2026-12-01', end: '2026-12-10', qty: 1 });
    for (const [start, end] of [['', ''], ['2026-12-01', ''], ['', '2026-12-10'], [undefined, undefined], [null, '2026-12-10'], ['2026-12-01', 'ikke-en-dato'], ['2026-02-30', '2026-12-10']]) {
      const peak = availability.peakReserved(db, start, end);
      assert.ok(peak instanceof Map, JSON.stringify([start, end]));
      assert.equal(peak.size, 0, JSON.stringify([start, end]));
    }
    // Med gyldige datoer tælles den som før
    const { pid } = bekraeftet(db, { start: '2026-12-05', end: '2026-12-06', qty: 1 });
    assert.equal(availability.peakReserved(db, '2026-12-01', '2026-12-31').get(pid), 2);
    assert.equal(availability.peakReserved(db, '2026-12-07', '2026-12-31').get(pid), 1);
    assert.equal(availability.peakReserved(db, '2026-12-11', '2026-12-31').size, 0);
  });

  test('findConflicts er tom, når en dato mangler', () => {
    const db = freshDb();
    const { pid } = bekraeftet(db, { start: '2026-12-01', end: '2026-12-10', qty: 2 }); // begge julemænd er optaget
    const need = new Map([[pid, 1]]);
    assert.equal(availability.findConflicts(db, need, '2026-12-01', '2026-12-10').length, 1);
    for (const [start, end] of [['', ''], ['2026-12-01', ''], ['', '2026-12-10'], [undefined, undefined], ['2026-12-01', 'i morgen']]) {
      assert.deepEqual(availability.findConflicts(db, need, start, end), [], JSON.stringify([start, end]));
    }
    // Heller ikke når der ønskes flere, end der er på lager: uden periode kan ledighed ikke vurderes
    assert.deepEqual(availability.findConflicts(db, new Map([[pid, 99]]), '', ''), []);
    assert.deepEqual(availability.findConflicts(db, new Map([[pid, 99]]), '2026-12-01', ''), []);
    assert.equal(availability.findConflicts(db, new Map([[pid, 99]]), '2027-06-01', '2027-06-02')[0].available, 2);
    assert.deepEqual(availability.findConflicts(db, new Map(), '2026-12-01', '2026-12-10'), []);
  });

  test('forespørgsler uden dato reserverer intet – heller ikke når de er bekræftet', () => {
    const db = freshDb();
    const uden = bekraeftet(db, { start: '', end: '', qty: 2 });
    bekraeftet(db, { start: '', end: '2027-01-31', qty: 2 }); // halvt udfyldt række
    assert.equal(availability.peakReserved(db, '2026-12-01', '2026-12-31').size, 0);
    assert.equal(availability.peakReserved(db, '2026-01-01', '2027-12-31').size, 0);
    assert.deepEqual(availability.findConflicts(db, new Map([[uden.pid, 2]]), '2026-12-01', '2026-12-31'), []);
    // Og de kan slås op uden fejl
    assert.deepEqual(inquiries.conflictsFor(db, inquiries.getInquiry(db, uden.id)), []);
  });

  test('requiredByProduct er uændret og tom uden linjer', () => {
    assert.equal(availability.requiredByProduct([]).size, 0);
    const need = availability.requiredByProduct([
      { quantity: 2, components: [{ product_id: 1, quantity: 8 }, { product_id: 2, quantity: 1 }] },
      { quantity: 1, components: [{ product_id: 1, quantity: 2 }] },
      { quantity: 1, components: [] }, // fx et forslag til virksomhed
    ]);
    assert.deepEqual([...need], [[1, 18], [2, 2]]);
  });
});

// ---------- Vejr og opsætning på siderne ----------

describe('siderne viser de samme mærker som kataloget', () => {
  test('en ydelse har hverken vejr- eller opsætningsmærke på sin side – kun det, vi gør', async () => {
    const { agent, db } = setup();
    medYdelse(db);
    const res = await agent.get('/pynt/opsaetning-af-pynt').expect(200);
    for (const forkert of ['Skal stå i ly for regn', 'Tåler regn', 'Kun til indendørs brug', 'Nem at sætte op selv', 'Du får en kort vejledning med']) {
      assert.ok(!res.text.includes(forkert), `ydelsen viser »${forkert}«`);
    }
    assert.match(res.text, /<strong>Opsætning<\/strong>\s*Vi sætter pynten op og tager den ned igen\./);
    // Ingen tomme mærker
    assert.ok(!/<strong>\s*<\/strong>/.test(res.text));
  });

  test('en ydelse uden tekst om opsætning får slet ingen linje om opsætning', async () => {
    const { agent, db } = setup();
    medYdelse(db);
    db.run("UPDATE products SET setup_note = '' WHERE slug = 'opsaetning-af-pynt'");
    const res = await agent.get('/pynt/opsaetning-af-pynt').expect(200);
    assert.ok(!res.text.includes('Du får en kort vejledning med'));
    assert.ok(!res.text.includes('<strong>Opsætning</strong>'));
    assert.ok(!/<strong>\s*<\/strong>/.test(res.text));
  });

  test('et almindeligt produkt har stadig begge mærker', async () => {
    const { agent, db } = setup();
    const rensdyr = await agent.get('/pynt/oplyst-rensdyr').expect(200);
    assert.ok(rensdyr.text.includes('<strong>Tåler regn</strong>'));
    assert.ok(rensdyr.text.includes('<strong>Nem at sætte op selv</strong>'));
    const paasketrae = await agent.get('/pynt/paasketrae').expect(200);
    assert.ok(paasketrae.text.includes('<strong>Kun til indendørs brug</strong>'));
    medBordpakke(db);
    const lanterner = await agent.get('/pynt/bordlanterner').expect(200);
    assert.ok(lanterner.text.includes('<strong>Skal stå i ly for regn</strong>'));
  });

  test('ingen side lover, at noget tåler frost, medmindre det står i tingens egen beskrivelse', async () => {
    const { agent, db } = setup();
    for (const p of db.all('SELECT slug, description FROM products WHERE active = 1')) {
      const res = await agent.get(`/pynt/${p.slug}`).expect(200);
      if (!/frost/i.test(p.description)) assert.ok(!/frost/i.test(res.text), `/pynt/${p.slug} nævner frost`);
      assert.ok(!res.text.includes('Tåler regn og frost'), `/pynt/${p.slug}`);
    }
    for (const pk of db.all('SELECT slug FROM packages WHERE active = 1')) {
      const res = await agent.get(`/opsaetninger/${pk.slug}`).expect(200);
      assert.ok(!res.text.includes('Tåler regn og frost'), `/opsaetninger/${pk.slug}`);
    }
  });

  test('opsætningens side viser pakkens vejrmærke', async () => {
    const { agent, db } = setup();
    const foraar = await agent.get('/opsaetninger/cafe-indgang-foraar').expect(200);
    assert.match(foraar.text, /<dt>Vejr<\/dt><dd>Tåler regn<\/dd>/);
    medBordpakke(db);
    const borde = await agent.get('/opsaetninger/bordlanterner-otte-borde').expect(200);
    assert.match(borde.text, /<dt>Vejr<\/dt><dd>Noget af pynten skal stå i ly – se de enkelte dele<\/dd>/);
  });
});

// ---------- Datoer skrevet ud (2) ----------

describe('datoer skrevet ud på dansk', () => {
  test('weekdayDate skriver en ISO-dato som »lørdag den 8. maj 2027«', () => {
    assert.equal(format.weekdayDate('2027-05-08'), 'lørdag den 8. maj 2027');
    assert.equal(format.weekdayDate('2026-12-24'), 'torsdag den 24. december 2026');
    assert.equal(format.weekdayDate('2028-02-29'), 'tirsdag den 29. februar 2028');
    // Ugyldige og tomme datoer giver en tom tekst – aldrig »Invalid Date«
    assert.equal(format.weekdayDate('2027-02-30'), '');
    assert.equal(format.weekdayDate('8. maj'), '');
    assert.equal(format.weekdayDate(''), '');
    assert.equal(format.weekdayDate(undefined), '');
  });
});
