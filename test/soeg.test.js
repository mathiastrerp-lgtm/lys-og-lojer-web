'use strict';
// Søgning i kundernes egne ord (designbeskrivelsens afsnit 6.4): de rene funktioner i src/search.js, søgesiden /soeg,
// søgeforslagene /soeg/forslag og forløb 3 fra afsnit 12 – fra søgeforslag til gemt forespørgsel og mails.
// De forventede resultater er skrevet af efter demo-indholdet (seed v4: sæsonpynt), ikke hentet fra koden.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Hjælperne sætter også testenes faste dato (LYS_TODAY), før appen hentes.
const { setup, csrfOf } = require('./helpers');
// Forløb 3 forventer mails: afsender og modtager skal være sat, før appen bruges.
process.env.MAIL_FROM = 'Pyntvognen <kontakt@eksempel.dk>';
process.env.NOTIFY_EMAIL = 'kontakt@eksempel.dk';
const inquiries = require('../src/inquiries');
const searchLib = require('../src/search');
const { normalize, fold, tokenize, toNumber, stem, isStopWord, synonymsOf, parseQuery, cleanQuery, search } = searchLib;

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// ---------- Hjælpere ----------

const urls = (found) => found.results.map((r) => r.url);
const ofType = (found, type) => found.results.filter((r) => r.type === type);
const hit = (found, url) => found.results.find((r) => r.url === url);
const key = (word) => fold(stem(normalize(word)));

// Søgesidens indhold uden sidehoved og sidefod.
function mainOf(html) {
  const from = html.indexOf('<main');
  const to = html.indexOf('</main>');
  assert.ok(from >= 0 && to > from, 'fandt ikke <main> på siden');
  return html.slice(from, to);
}

// Én række i resultatlisten: den, der linker til adressen.
function rowFor(html, url) {
  const row = mainOf(html).split('<li class="find-result').find((part) => part.includes(`href="${url}"`));
  assert.ok(row, `fandt ikke et resultat med link til ${url}`);
  return row.slice(0, row.indexOf('</li>'));
}

// Alle links i et stykke html som { href, text }.
function links(html) {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: m[1].replace(/&amp;/g, '&'),
    text: m[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
  }));
}

const forslag = async (agent, q) => (await agent.get(`/soeg/forslag?q=${encodeURIComponent(q)}`).expect(200)).body.results;

// ---------- De rene funktioner ----------

describe('søgningens rene funktioner', () => {
  test('normalize: små bogstaver, tegnsætning væk, æ/ø/å bevares', () => {
    assert.equal(normalize('  FOTOBAGGRUND!! '), 'fotobaggrund');
    assert.equal(normalize('Pynt til café (8 borde)?'), 'pynt til cafe 8 borde');
    assert.equal(normalize('Lyskæde – 20 m, PÅSKEÆG & Ørsted'), 'lyskæde 20 m påskeæg ørsted');
    assert.equal(normalize('»Føj til forespørgsel«'), 'føj til forespørgsel');
    assert.equal(normalize('a\u030aben dør'), 'åben dør'); // å skrevet som a + ring
    assert.equal(normalize('<script>alert(1)</script>'), 'script alert 1 script');
    assert.equal(normalize('.*+?^${}()|[]\\'), '');
    assert.equal(normalize(null), '');
    assert.equal(normalize(undefined), '');
    assert.equal(normalize(42), '42');
  });

  test('fold: ae/oe/aa forstås som æ/ø/å', () => {
    assert.equal(fold('lyskæde'), 'lyskaede');
    assert.equal(fold('påskeæg'), 'paaskeaeg');
    assert.equal(fold('fødselsdag'), 'foedselsdag');
    assert.equal(key('lyskaede'), key('lyskæde'));
    assert.equal(key('foedselsdag'), key('fødselsdag'));
    assert.equal(key('paaske'), key('påske'));
  });

  test('tokenize: ordene hver for sig', () => {
    assert.deepEqual(tokenize('Pynt til  otte borde!'), ['pynt', 'til', 'otte', 'borde']);
    assert.deepEqual(tokenize(''), []);
    assert.deepEqual(tokenize('   '), []);
  });

  test('stopord: småordene tæller ikke med', () => {
    for (const word of ['til', 'og', 'med', 'en', 'et', 'i', 'på', 'for', 'min', 'mit', 'vores', 'jeg', 'vil', 'leje']) {
      assert.equal(isStopWord(word), true, word);
    }
    for (const word of ['have', 'fest', 'pynt', 'borde', 'constructor', '__proto__']) assert.equal(isStopWord(word), false, word);
  });

  test('toNumber: talord fra en til tyve og tal med cifre', () => {
    const ord = ['en', 'to', 'tre', 'fire', 'fem', 'seks', 'syv', 'otte', 'ni', 'ti', 'elleve', 'tolv', 'tretten', 'fjorten', 'femten', 'seksten', 'sytten', 'atten', 'nitten', 'tyve'];
    ord.forEach((word, i) => assert.equal(toNumber(word), i + 1, word));
    assert.equal(toNumber('et'), 1);
    assert.equal(toNumber('8'), 8);
    assert.equal(toNumber('012'), 12);
    assert.equal(toNumber('bord'), null);
    assert.equal(toNumber(''), null);
    assert.equal(toNumber('constructor'), null);
    assert.equal(toNumber('12345678901234567890'), null); // ikke et antal
  });

  test('stem: danske endelser skrælles af, så ental og flertal mødes', () => {
    assert.equal(stem('borddekorationer'), 'borddekoration');
    assert.equal(stem('borddekoration'), 'borddekoration');
    assert.equal(stem('lysbuer'), stem('lysbue'));
    for (const form of ['bord', 'borde', 'bordet', 'bordene', 'bordenes']) assert.equal(stem(form), 'bord', form);
    for (const form of ['lyskæde', 'lyskæder', 'lyskæden', 'lyskæderne']) assert.equal(stem(form), stem('lyskæde'), form);
    assert.equal(stem('fotobaggrunden'), 'fotobaggrund');
    assert.equal(stem('brylluppet'), 'bryllup');
    assert.equal(stem('kranse'), 'krans');
    // Ord, der ikke må blive kortere: »krans« og »lys« ender ikke på en endelse.
    assert.equal(stem('krans'), 'krans');
    assert.equal(stem('lys'), 'lys');
    assert.equal(stem('lyset'), 'lys');
    assert.equal(stem('20'), '20');
    assert.equal(stem(''), '');
  });

  test('synonymer gælder begge veje', () => {
    const grupper = [
      ['lysbue', 'lysbuer'],
      ['påskehare', 'hare', 'kanin'],
      ['plantekumme', 'blomsterkumme', 'krukke'],
      ['lyskæde', 'lysguirlande'],
      ['erhverv', 'firma', 'virksomhed', 'butik', 'café', 'cafe', 'kontor', 'reception', 'butiksvindue'],
    ];
    for (const gruppe of grupper) {
      for (const a of gruppe) {
        for (const b of gruppe) {
          if (key(a) === key(b)) continue;
          assert.ok(synonymsOf(a).includes(key(b)), `»${a}« skal også finde »${b}«`);
        }
      }
    }
    // Bøjede former og ae/oe/aa finder de samme synonymer.
    assert.ok(synonymsOf('påskeharer').includes(key('kanin')));
    assert.ok(synonymsOf('paaskehare').includes(key('kanin')));
    assert.ok(synonymsOf('lyskaeder').includes(key('lysguirlande')));
    // »lysbue« og »lysbuer« er samme ord efter stemming.
    assert.equal(key('lysbue'), key('lysbuer'));
    assert.deepEqual(synonymsOf('rensdyr'), []);
    assert.deepEqual(synonymsOf('constructor'), []);
  });

  test('parseQuery: stopord væk, talord til tal, og »N borde« sætter antallet af borde', () => {
    const q = parseQuery('Pynt til otte borde');
    assert.equal(q.query, 'Pynt til otte borde');
    assert.equal(q.tables, 8);
    const required = q.terms.filter((t) => t.required).map((t) => t.key);
    assert.deepEqual(required, ['bord']);
    assert.ok(!q.terms.some((t) => t.key === 'til'), 'stopordet »til« er ikke et søgeord');

    assert.equal(parseQuery('8 borde').tables, 8);
    assert.equal(parseQuery('pynt til 10 borde til konfirmation').tables, 10);
    assert.equal(parseQuery('tyve borde').tables, 20);
    assert.equal(parseQuery('pynt til et bord').tables, 1);
    assert.equal(parseQuery('40 borde').tables, 40);
    // Uden for 1–40 er det ikke et antal borde, vi kan regne på – og uden »borde« er et tal bare et tal.
    assert.equal(parseQuery('41 borde').tables, null);
    assert.equal(parseQuery('0 borde').tables, null);
    assert.equal(parseQuery('borde').tables, null);
    assert.equal(parseQuery('lyskæde 20 m').tables, null);
    assert.equal(parseQuery('en fotobaggrund').tables, null);
  });

  test('parseQuery: »pynt« og »dekoration(er)« vægtes lavt, når der er andre ord', () => {
    const med = parseQuery('pynt til konfirmation');
    const pynt = med.terms.find((t) => t.key === 'pynt');
    const konf = med.terms.find((t) => t.key === 'konfirmation');
    assert.ok(pynt && konf);
    assert.equal(konf.required, true);
    assert.equal(pynt.required, false);
    assert.ok(pynt.weight < konf.weight / 2, 'pynt skal veje langt mindre end konfirmation');
    const dek = parseQuery('dekorationer til bryllup').terms.find((t) => t.key === 'dekoration');
    assert.equal(dek.required, false);
    // Står ordet alene, er det selv det, der søges på.
    const alene = parseQuery('pynt').terms;
    assert.equal(alene.length, 1);
    assert.equal(alene[0].required, true);
    assert.equal(alene[0].weight, 1);
    assert.equal(parseQuery('dekorationer').terms[0].required, true);
  });

  test('parseQuery: kundens småord sorteres fra, men resten bliver', () => {
    const keys = (q) => parseQuery(q).terms.filter((t) => t.required).map((t) => t.key);
    assert.deepEqual(keys('jeg vil leje en fotobaggrund til min fest'), ['fotobaggrund', 'fest']);
    assert.deepEqual(keys('FOTOBAGGRUND'), ['fotobaggrund']);
    assert.deepEqual(keys('borddekorationer'), ['borddekoration']);
    // Kun småord: så er de selv det, der søges på – ellers kunne man ikke søge på dem.
    assert.deepEqual(keys('til'), ['til']);
  });

  test('cleanQuery og parseQuery tåler hvad som helst og skærer lange tekster af', () => {
    for (const value of [undefined, null, 42, true, ['a', 'b'], { a: 1 }, () => 1, Symbol('x')]) {
      assert.equal(cleanQuery(value), '');
      assert.deepEqual(parseQuery(value), { query: '', tables: null, terms: [] });
    }
    assert.equal(cleanQuery('  foto \n\t baggrund \u0000 '), 'foto baggrund');
    assert.equal(cleanQuery('x'.repeat(5000)).length, searchLib.MAX_QUERY);
    assert.ok(searchLib.MAX_QUERY <= 120);
    // Et tegn, der fylder to enheder (emoji), skæres ikke midt over.
    const skaaret = cleanQuery('🎉'.repeat(500));
    assert.doesNotThrow(() => encodeURIComponent(skaaret));
    assert.ok([...skaaret].length <= searchLib.MAX_QUERY);
    // Mange ord giver ikke flere søgeord, end der kan regnes på.
    const mange = parseQuery(Array.from({ length: 60 }, (_, i) => `ord${i}`).join(' '));
    assert.ok(mange.terms.length <= 24, `${mange.terms.length} søgeord`);
    assert.deepEqual(parseQuery('.*+?^${}()|[]\\').terms, []);
  });
});

// ---------- Testdata, som demo-indholdet ikke har længere ----------
// Demo-indholdet har ingen pakker til borde og ingen vare med »Pris efter aftale«. Mekanikken findes stadig
// (pakker med antal borde og et bord-tilvalg, ydelser uden pris), så de test, der prøver den, lægger selv det ind, de skal bruge.

// Tre pakker til borde: to til otte borde med tilvalget »To ekstra bordlanterner« (2 × 110 kr., pynt til to borde mere)
// og én til ti borde uden tilvalg. De to første hører til sommeren, den sidste til julen.
function addBordpakker(db) {
  const occ = (slug) => db.get('SELECT id FROM occasions WHERE slug = :slug', { slug }).id;
  const prod = (slug) => db.get('SELECT id FROM products WHERE slug = :slug', { slug }).id;
  db.run(`INSERT INTO products (slug, name, summary, price, included_days, dimensions, sort)
    VALUES ('ekstra-bordlanterne', 'Ekstra bordlanterne', 'En lanterne med LED-lys til ét bord.', 110, 0, 'Højde 30 cm', 40)`);
  const pakker = [
    // [adresse, navn, pris, dage, borde, anledning, dele, bord-tilvalg, billede, beskrivelse]
    ['bordlanterner-otte-borde', 'Bordlanterner til otte borde', 995, 0, 8, 'sommer', [['bordlys-led', 8]], true, '/img/seed/bordlys.svg', 'Otte borde i haven med en lanterne midt på hvert bord'],
    ['bordlanterner-og-lyskaede', 'Bordlanterner og lyskæde til otte borde', 1795, 0, 8, 'sommer', [['bordlys-led', 8], ['lyskaede-20-m', 1]], true, '', ''],
    ['julelanterner-ti-borde', 'Julelanterner til ti borde', 2495, 7, 10, 'jul', [['bordlys-led', 10], ['julekrans-med-lys', 1]], false, '', ''],
  ];
  pakker.forEach(([slug, name, price, days, tables, occasion, items, addon, image, alt], i) => {
    db.run(`INSERT INTO packages (slug, name, summary, price, included_days, tables, occasion_id, image_url, image_alt, sort)
      VALUES (:slug, :name, 'Lanterner med LED-lys, der står midt på bordene.', :price, :days, :tables, :occ, :image, :alt, :sort)`,
    { slug, name, price, days, tables, occ: occ(occasion), image, alt, sort: 30 + i });
    const id = db.get('SELECT id FROM packages WHERE slug = :slug', { slug }).id;
    db.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:id, :occ)', { id, occ: occ(occasion) });
    for (const [p, quantity] of items) db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :p, :quantity)', { id, p: prod(p), quantity });
    if (addon) {
      db.run(`INSERT INTO package_addons (package_id, product_id, label, quantity, adds_tables, max_count)
        VALUES (:id, :p, 'To ekstra bordlanterner', 2, 2, 1)`, { id, p: prod('ekstra-bordlanterne') });
    }
  });
  return db;
}

// En ydelse uden pris, lejeperiode og mål: »Pris efter aftale«.
function addYdelse(db) {
  db.run(`INSERT INTO products (slug, name, summary, price, included_days, keywords, sort)
    VALUES ('opsaetning-af-pynt', 'Opsætning af pynt', 'Vi stiller pynten op og tager den ned igen.', 0, 0, 'styling, opsætning', 41)`);
  return db;
}

// ---------- Søgekravene i afsnit 6.4 ----------

describe('søgning med demo-indholdet (seed v4)', () => {
  const { db } = setup();
  const find = (q, options) => search(db, q, options);
  // Samme demo-indhold med pakkerne til borde og ydelsen lagt ind.
  const bordDb = addYdelse(addBordpakker(setup().db));
  const findBord = (q, options) => search(bordDb, q, options);

  test('resultatet har den aftalte form', () => {
    const found = find('påskeæg');
    assert.deepEqual(Object.keys(found).sort(), ['query', 'results', 'tables', 'total']);
    assert.equal(found.query, 'påskeæg');
    assert.equal(found.tables, null);
    assert.equal(found.total, found.results.length);
    for (const r of found.results) {
      // priceDetail er ny i bølge B's rettelser: opdelingen »995 kr. for pakken + 220 kr. for tilvalget« (ellers tom).
      // period er også ny: lejeperioden ved prisen (»for op til 7 dage« eller »Lejeperiode efter aftale«; tom uden beløb).
      assert.deepEqual(Object.keys(r).sort(), ['image', 'name', 'note', 'period', 'price', 'priceDetail', 'priceNote', 'score', 'summary', 'type', 'url']);
      assert.ok(['package', 'product', 'guide', 'page'].includes(r.type));
      assert.ok(r.url.startsWith('/'));
      assert.ok(r.score > 0);
    }
    // Bedste resultat først.
    const scores = found.results.map((r) => r.score);
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  });

  test('»lysbue« finder Lysbuer – og kun dem', () => {
    for (const q of ['lysbue', 'lysbuer', 'Lysbuer']) {
      const found = find(q);
      assert.equal(found.results[0].url, '/pynt/lysbuer', q);
      assert.equal(found.results[0].name, 'Lysbuer (sæt af 3)');
      assert.deepEqual(urls(found), ['/pynt/lysbuer'], q);
    }
  });

  test('»påskeæg« finder de kæmpe påskeæg øverst, derefter pakken med dem og guiden', () => {
    const found = find('påskeæg');
    assert.equal(found.results[0].url, '/pynt/kaempe-paaskeaeg');
    assert.equal(found.results[0].type, 'product');
    assert.equal(found.results[0].price, '275 kr.');
    assert.equal(found.results[1].url, '/opsaetninger/paaskehaven');
    assert.equal(ofType(found, 'guide')[0].url, '/inspiration/paaskepynt-hjemme-butik-kontor');
    // Påsketræet har æg på – det er med, men efter pakken
    assert.ok(urls(found).includes('/pynt/paasketrae'));
    assert.ok(!urls(found).includes('/pynt/oplyst-rensdyr'));
  });

  test('»pynt til påske« og »påske« finder påskepakken øverst', () => {
    for (const q of ['pynt til påske', 'påske', 'Påske!', 'paaske']) {
      const found = find(q);
      assert.equal(found.results[0].url, '/opsaetninger/paaskehaven', q);
      // Påsken har én pakke.
      assert.deepEqual(ofType(found, 'package').map((r) => r.url), ['/opsaetninger/paaskehaven'], q);
      // Alt det, der hører til påsken, er med – også forårskummerne og -kransen, der både er til påske og erhverv …
      for (const url of ['/pynt/paaskehare-120-cm', '/pynt/kaempe-paaskeaeg', '/pynt/paasketrae', '/pynt/plantekummer-foraar', '/pynt/doerkrans-foraar', '/inspiration/paaskepynt-hjemme-butik-kontor']) {
        assert.ok(urls(found).includes(url), `${q}: ${url} mangler`);
      }
      // … og julen og halloween er ikke.
      for (const url of ['/pynt/oplyst-rensdyr', '/opsaetninger/julehuset', '/opsaetninger/uhyggelig-indkoersel', '/pynt/skelet-160-cm']) {
        assert.ok(!urls(found).includes(url), `${q}: ${url} hører ikke til`);
      }
    }
    // »pynt« må ikke trække alt med, der bare nævner pynt.
    assert.deepEqual(urls(find('pynt til påske')).sort(), urls(find('påske')).sort());
  });

  test('»pynt til otte borde« løfter de pakker, der dækker otte borde, og sender antallet med i linket', () => {
    const found = findBord('pynt til otte borde');
    assert.equal(found.tables, 8);
    assert.deepEqual(found.results.slice(0, 3).map((r) => [r.url, r.note]), [
      ['/opsaetninger/bordlanterner-otte-borde?borde=8', 'Dækker 8 borde'],
      ['/opsaetninger/bordlanterner-og-lyskaede?borde=8', 'Dækker 8 borde'],
      ['/opsaetninger/julelanterner-ti-borde?borde=8', 'Dækker op til 10 borde'],
    ]);
    assert.equal(found.results[0].name, 'Bordlanterner til otte borde');
    // Bordlyset er det første, der kan lejes enkeltvis.
    assert.equal(ofType(found, 'product')[0].url, '/pynt/bordlys-led');
    // Kun pakkerne har en note og et antal i linket.
    for (const r of found.results.slice(3)) {
      assert.equal(r.note, '', r.url);
      assert.doesNotMatch(r.url, /borde=/, r.url);
    }
    // Samme svar med cifre.
    assert.deepEqual(urls(findBord('pynt til 8 borde')).slice(0, 3), urls(found).slice(0, 3));
    // Demo-indholdet har ingen pakker til borde: så får intet en note eller et antal i linket.
    const seed = find('pynt til otte borde');
    assert.equal(seed.tables, 8);
    for (const r of seed.results) {
      assert.equal(r.note, '', r.url);
      assert.doesNotMatch(r.url, /borde=/, r.url);
    }
  });

  test('flere borde, end pakken har: bord-tilvalget regnes med (»Med tilvalg: pynt til 10 borde«)', () => {
    const found = findBord('pynt til 10 borde');
    assert.equal(found.tables, 10);
    // Pakken til ti borde dækker antallet, som den er, og står derfor før dem, der skal have et tilvalg.
    assert.deepEqual(found.results.slice(0, 3).map((r) => [r.url, r.note]), [
      ['/opsaetninger/julelanterner-ti-borde?borde=10', 'Dækker 10 borde'],
      ['/opsaetninger/bordlanterner-otte-borde?borde=10', 'Med tilvalg: pynt til 10 borde'],
      ['/opsaetninger/bordlanterner-og-lyskaede?borde=10', 'Med tilvalg: pynt til 10 borde'],
    ]);
    // Ni borde kræver også ét tilvalg – og det giver pynt til ti.
    assert.equal(hit(findBord('9 borde'), '/opsaetninger/bordlanterner-otte-borde?borde=9').note, 'Med tilvalg: pynt til 10 borde');
    // Med anledningen i søgningen er det kun dens pakker, der løftes.
    const sommer = findBord('sommer 10 borde');
    assert.deepEqual(sommer.results.slice(0, 2).map((r) => r.url), ['/opsaetninger/bordlanterner-otte-borde?borde=10', '/opsaetninger/bordlanterner-og-lyskaede?borde=10']);
    assert.deepEqual(sommer.results.filter((r) => r.note).map((r) => r.url), ['/opsaetninger/bordlanterner-otte-borde?borde=10', '/opsaetninger/bordlanterner-og-lyskaede?borde=10']);
    assert.ok(!sommer.results.some((r) => r.url.startsWith('/opsaetninger/julelanterner-ti-borde')), 'julelanternerne hører ikke til sommeren');
    // Flere borde, end nogen pakke kan dække: ingen note og intet antal i linket.
    const mange = findBord('pynt til 30 borde');
    assert.equal(mange.tables, 30);
    for (const r of mange.results) {
      assert.equal(r.note, '', r.url);
      assert.doesNotMatch(r.url, /borde=/);
    }
    // En pakke uden borde får hverken note eller antal.
    assert.ok(!urls(findBord('otte borde')).some((u) => /cafe-indgang|julehuset|sommerfest/.test(u) && /borde=/.test(u)));
  });

  test('»plantekumme« finder de tre sæt plantekummer øverst og derefter pakkerne med dem', () => {
    for (const q of ['plantekumme', 'plantekummer', 'Plantekummer']) {
      const found = find(q);
      assert.deepEqual(urls(found).slice(0, 3).sort(), ['/pynt/plantekummer-efteraar', '/pynt/plantekummer-foraar', '/pynt/plantekummer-sommer'], q);
      assert.equal(found.results[0].price, '395 kr.');
      const pakker = ofType(found, 'package').map((r) => r.url);
      for (const url of ['/opsaetninger/cafe-indgang-foraar', '/opsaetninger/cafe-indgang-sommer', '/opsaetninger/cafe-indgang-efteraar']) assert.ok(pakker.includes(url), `${q}: ${url} mangler`);
      assert.ok(!urls(found).includes('/pynt/oplyst-rensdyr'));
    }
  });

  test('synonymer: kundens ord finder varen, selv om den hedder noget andet', () => {
    assert.equal(find('kanin').results[0].url, '/pynt/paaskehare-120-cm');
    assert.equal(find('hare').results[0].url, '/pynt/paaskehare-120-cm');
    assert.match(find('blomsterkumme').results[0].url, /^\/pynt\/plantekummer-/);
    const krukke = urls(find('krukke'));
    assert.ok(krukke.includes('/pynt/grantraeer-i-krukker') && krukke.includes('/pynt/plantekummer-foraar'));
    assert.equal(find('lysguirlande').results[0].url, '/pynt/lyskaede-20-m');
    // Erhverv: firma, virksomhed, butik, café, kontor og reception finder erhvervssiden og caféens indgang.
    for (const q of ['firma', 'virksomhed', 'butik', 'café', 'cafe', 'kontor', 'reception', 'erhverv']) {
      const found = find(q);
      assert.ok(urls(found).includes('/erhverv'), `${q}: erhvervssiden mangler`);
      assert.ok(urls(found).includes('/opsaetninger/cafe-indgang-foraar'), `${q}: caféens indgang mangler`);
      assert.ok(!urls(found).includes('/pynt/oplyst-rensdyr'), q);
    }
  });

  test('ae/oe/aa, store bogstaver og delte ord forstås', () => {
    assert.equal(find('lyskaede').results[0].url, '/pynt/lyskaede-20-m');
    assert.equal(find('lyskæde').results[0].url, '/pynt/lyskaede-20-m');
    assert.equal(find('PÅSKEÆG').results[0].url, '/pynt/kaempe-paaskeaeg');
    assert.equal(find('paaskeaeg').results[0].url, '/pynt/kaempe-paaskeaeg');
    assert.equal(find('påske hare').results[0].url, '/pynt/paaskehare-120-cm');
    assert.equal(find('foraarskrans').results[0].url, '/pynt/doerkrans-foraar');
    assert.equal(find('graeskar').results[0].url, '/pynt/graeskarlygter');
    assert.deepEqual(urls(find('paaske')), urls(find('påske')));
    assert.ok(urls(find('paaske')).includes('/opsaetninger/paaskehaven'));
    assert.deepEqual(urls(find('doerkrans')), urls(find('dørkrans')));
    assert.ok(urls(find('doerkrans')).includes('/pynt/doerkrans-efteraar'));
  });

  test('præfiks fra tre tegn: »påskeh« finder påskeharen, mens der skrives', () => {
    assert.equal(find('påskeh').results[0].url, '/pynt/paaskehare-120-cm');
    assert.equal(find('paaskeh').results[0].url, '/pynt/paaskehare-120-cm');
    assert.match(find('plantek').results[0].url, /^\/pynt\/plantekummer-/);
    assert.equal(find('rensd').results[0].url, '/pynt/oplyst-rensdyr');
    // To tegn er for lidt til et præfiks.
    assert.deepEqual(find('re').results, []);
  });

  test('kundernes andre ord: julepynt, pynt til café, bue og krans', () => {
    const jul = find('julepynt');
    assert.equal(jul.results[0].url, '/opsaetninger/julehuset');
    for (const url of ['/opsaetninger/cafe-indgang-jul', '/pynt/julemand-180-cm', '/pynt/oplyst-rensdyr', '/pynt/juletrae-med-lys']) assert.ok(urls(jul).includes(url), `julepynt: ${url} mangler`);
    assert.ok(!urls(jul).includes('/pynt/paaskehare-120-cm'));
    assert.ok(!urls(jul).includes('/pynt/skelet-160-cm'));

    const cafe = find('pynt til café');
    assert.deepEqual(urls(cafe).slice(0, 4), ['/opsaetninger/cafe-indgang-foraar', '/opsaetninger/cafe-indgang-sommer', '/opsaetninger/cafe-indgang-efteraar', '/opsaetninger/cafe-indgang-jul']);
    assert.equal(ofType(cafe, 'page')[0].url, '/erhverv');

    // Sidste led i et sammensat ord: »bue« finder lysbuerne, »krans« alle kransene.
    assert.deepEqual(urls(find('bue')), ['/pynt/lysbuer']);
    const krans = urls(find('krans'));
    for (const url of ['/pynt/julekrans-med-lys', '/pynt/doerkrans-foraar', '/pynt/doerkrans-efteraar']) assert.ok(krans.includes(url), `krans: ${url} mangler`);
  });

  test('guides og de faste sider kan findes', () => {
    assert.equal(find('sæsonaftale').results[0].url, '/erhverv');
    assert.equal(find('saesonaftale').results[0].url, '/erhverv');
    assert.equal(find('sæsonskift').results[0].url, '/erhverv');
    assert.equal(find('butiksvindue').results[0].url, '/erhverv');
    assert.equal(find('tilbud').results[0].url, '/tilbud');
    assert.equal(find('prisoverslag').results[0].url, '/tilbud');
    assert.equal(find('kontakt').results[0].url, '/kontakt');
    assert.equal(find('om os').results[0].url, '/om-os');
    assert.equal(find('praktisk info').results[0].url, '/praktisk-info');
    // Praktisk info: linket går lige til afsnittet.
    for (const [q, anker] of [['levering', 'levering'], ['depositum', 'depositum'], ['betaling', 'betaling'], ['afhentning', 'afhentning'], ['returnering', 'returnering']]) {
      const top = find(q).results[0];
      assert.equal(top.url, `/praktisk-info#${anker}`, q);
      assert.equal(top.type, 'page');
      assert.equal(top.name, 'Praktisk info');
      assert.equal(top.price, '');
      assert.equal(top.priceNote, '');
      assert.equal(top.image, null);
    }
    const guide = find('pynt op til påske hjemme').results[0];
    assert.equal(guide.url, '/inspiration/paaskepynt-hjemme-butik-kontor');
    assert.equal(guide.type, 'guide');
    assert.equal(guide.price, '');
    assert.equal(guide.priceNote, '');
    assert.equal(guide.image.url, '/img/seed/paaske-indgang.svg');
    assert.ok(urls(find('caféindgang')).includes('/inspiration/cafeindgang-fire-saesoner'));
  });

  test('står ordet kun i den lange beskrivelse, vises resultatet kun, når der ikke er noget bedre', () => {
    // »levering« er et afsnit i Praktisk info – og nævnes i forbifarten i et par lange beskrivelser. Dem skal kunden ikke lede i.
    assert.deepEqual(urls(find('levering')), ['/praktisk-info#levering', '/tilbud']);
    assert.deepEqual(urls(find('sæsonaftale')), ['/erhverv']);
    // Sommerlyset og lyskæden er til terrassen – ikke gaveæskerne, lysbuerne og sommerkummerne, der kun nævner terrassen i deres lange tekst.
    assert.deepEqual(urls(find('terrasse')), ['/opsaetninger/sommerfest-lille-have', '/pynt/lyskaede-20-m']);
    // Står ordet kun i lange beskrivelser, er det stadig resultater.
    assert.deepEqual(urls(find('jævnt')), ['/opsaetninger/sommerfest-lille-have']);
  });

  test('en søgning uden resultater giver en tom liste', () => {
    for (const q of ['xyzzy', 'pynt til rumrejse', 'qqqq wwww', '', '   ', '?!']) {
      const found = find(q);
      assert.deepEqual(found.results, [], q);
      assert.equal(found.total, 0);
    }
  });

  test('en søgning med kun småord giver ingen tilfældige resultater – men »om os« finder stadig siden', () => {
    for (const q of ['leje', 'jeg vil gerne leje', 'hvad kan jeg leje', 'vi vil leje noget', 'til og med', 'i', 'med', 'til', 'og']) {
      const found = find(q);
      assert.deepEqual(found.results.map((r) => r.name), [], q);
      assert.equal(found.total, 0, q);
    }
    // Hele navnet på en fast side (eller en vare) består af småord: så er det den, kunden leder efter.
    for (const q of ['om os', 'Om os', 'om  os?']) assert.deepEqual(urls(find(q)), ['/om-os'], q);
  });

  test('fjendtlige søgninger kaster ikke og finder ingenting', () => {
    const hostile = [
      undefined, null, 0, 42, NaN, true, [], ['påskeæg'], { q: 'påskeæg' }, { toString: () => 'påskeæg' },
      '.*', '(', '[', '\\', '^$', '(?=a)', 'a{1,99999}', '%', "' OR 1=1 --", '"; DROP TABLE products; --',
      '<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', '__proto__', 'constructor', 'toString', 'hasOwnProperty',
      '\u0000', '\uD83D', '🎉🎉🎉', 'æ'.repeat(10000), 'a '.repeat(10000), 'påskeæg '.repeat(500),
    ];
    for (const q of hostile) {
      let found;
      assert.doesNotThrow(() => { found = find(q); }, String(typeof q === 'string' ? q.slice(0, 30) : typeof q));
      assert.ok(Array.isArray(found.results));
      assert.ok(typeof found.query === 'string' && [...found.query].length <= searchLib.MAX_QUERY);
    }
    // Det, der ikke er en tekst, er ikke en søgning.
    for (const q of [undefined, null, 42, ['påskeæg'], { q: 'påskeæg' }]) assert.deepEqual(find(q).results, []);
    // En meget lang søgning skæres af og kan stadig finde noget.
    assert.equal(find('påskeæg '.repeat(500)).results[0].url, '/pynt/kaempe-paaskeaeg');
    assert.doesNotThrow(() => find('påskeæg', { limit: -5 }));
    assert.doesNotThrow(() => find('påskeæg', { limit: 'mange' }));
    assert.doesNotThrow(() => find('påskeæg', null));
  });

  test('limit skærer listen af, men total er det hele', () => {
    const alle = find('pynt', { limit: 100 });
    assert.ok(alle.total > 6);
    const seks = find('pynt', { limit: 6 });
    assert.equal(seks.results.length, 6);
    assert.equal(seks.total, alle.total);
    assert.deepEqual(urls(seks), urls(alle).slice(0, 6));
    assert.equal(find('pynt', { limit: 1 }).results.length, 1);
  });

  test('prisen er færdig tekst med prismærke – og »Pris efter aftale« har intet mærke', () => {
    const aeg = find('påskeæg').results[0];
    assert.equal(aeg.price, '275 kr.');
    assert.equal(aeg.priceNote, 'Eksempelpris inkl. moms');
    const pakke = hit(find('påske i forhaven'), '/opsaetninger/paaskehaven');
    assert.equal(pakke.price, '525 kr.');
    assert.equal(pakke.priceNote, 'Eksempelpris inkl. moms');
    const styling = findBord('styling').results[0];
    assert.equal(styling.url, '/pynt/opsaetning-af-pynt');
    assert.equal(styling.price, 'Pris efter aftale');
    assert.equal(styling.priceNote, '');
    // Med godkendte priser – både når indstillingerne gives med, og når søgningen selv slår dem op.
    assert.equal(find('påskeæg', { settings: { prices_approved: '1' } }).results[0].priceNote, 'inkl. moms');
    assert.equal(find('påskeæg', { settings: { prices_approved: '0' } }).results[0].priceNote, 'Eksempelpris inkl. moms');
    const egen = addYdelse(setup().db);
    egen.setSetting('prices_approved', '1');
    assert.equal(search(egen, 'påskeæg').results[0].priceNote, 'inkl. moms');
    assert.equal(search(egen, 'styling').results[0].priceNote, '');
  });

  test('»Med tilvalg«: prisen er den samlede pris med bord-tilvalget – den samme som i pakkefinderen (fitPackage)', () => {
    const { kr } = require('../src/format');
    const { fitPackage } = require('../src/finder');
    const pakker = require('../src/catalog').listPackages(bordDb);
    for (const slug of ['bordlanterner-otte-borde', 'bordlanterner-og-lyskaede']) {
      const fit = fitPackage(pakker.find((p) => p.slug === slug), 10);
      assert.equal(fit.status, 'med-tilvalg', slug);
      const r = hit(findBord('pynt til 10 borde'), `/opsaetninger/${slug}?borde=10`);
      assert.equal(r.price, `${kr(fit.total)} i alt`, slug);
      assert.equal(r.priceDetail, `${kr(fit.total - fit.extra)} for pakken + ${kr(fit.extra)} for tilvalget`, slug);
      assert.equal(r.priceNote, 'Eksempelpris inkl. moms');
    }
    // Tallene står fast i testdataene: 995 + 220 og 1.795 + 220.
    assert.equal(hit(findBord('pynt til 10 borde'), '/opsaetninger/bordlanterner-otte-borde?borde=10').price, '1.215 kr. i alt');
    assert.equal(hit(findBord('pynt til 10 borde'), '/opsaetninger/bordlanterner-og-lyskaede?borde=10').price, '2.015 kr. i alt');
    // En pakke, der dækker antallet, som den er, har sin egen pris og ingen opdeling.
    const ti = hit(findBord('pynt til 10 borde'), '/opsaetninger/julelanterner-ti-borde?borde=10');
    assert.deepEqual([ti.price, ti.priceDetail], ['2.495 kr.', '']);
    // Uden antal borde: grundprisen.
    const uden = hit(findBord('bordlanterner'), '/opsaetninger/bordlanterner-otte-borde');
    assert.deepEqual([uden.price, uden.priceDetail], ['995 kr.', '']);
  });

  test('»Med tilvalg«, hvor tilvalget har »Pris efter aftale«: pakkens pris »for pakken« og tilvalget efter aftale', () => {
    const egen = addBordpakker(setup().db);
    const pk = require('../src/catalog').listPackages(egen).find((p) => p.slug === 'bordlanterner-otte-borde');
    egen.run('UPDATE products SET price = 0 WHERE id = :id', { id: pk.tableAddon.id });
    const r = hit(search(egen, 'pynt til 10 borde'), '/opsaetninger/bordlanterner-otte-borde?borde=10');
    assert.equal(r.note, 'Med tilvalg: pynt til 10 borde');
    assert.equal(r.price, '995 kr. for pakken');
    assert.equal(r.priceDetail, 'Tilvalget: Pris efter aftale');
    assert.equal(r.priceNote, 'Eksempelpris inkl. moms');
  });

  test('lejeperioden står ved prisen – også »Lejeperiode efter aftale« for 0 dage – og aldrig uden et beløb', () => {
    const p = (q, url) => hit(find(q), url);
    assert.deepEqual([p('påskeæg', '/pynt/kaempe-paaskeaeg').price, p('påskeæg', '/pynt/kaempe-paaskeaeg').period], ['275 kr.', 'for op til 14 dage']);
    assert.deepEqual([p('plantekumme', '/pynt/plantekummer-foraar').price, p('plantekumme', '/pynt/plantekummer-foraar').period], ['395 kr.', 'Lejeperiode efter aftale']);
    assert.deepEqual([p('caféindgang', '/opsaetninger/cafe-indgang-foraar').price, p('caféindgang', '/opsaetninger/cafe-indgang-foraar').period], ['475 kr.', 'Lejeperiode efter aftale']);
    assert.equal(p('sommerlys', '/opsaetninger/sommerfest-lille-have').period, 'for op til 7 dage');
    assert.equal(hit(findBord('pynt til 10 borde'), '/opsaetninger/bordlanterner-otte-borde?borde=10').period, 'Lejeperiode efter aftale');
    assert.equal(hit(findBord('styling'), '/pynt/opsaetning-af-pynt').period, '');
    assert.equal(p('levering', '/praktisk-info#levering').period, '');
    assert.equal(find('pynt op til påske hjemme').results[0].period, '');
  });

  test('billedet følger med – med beskrivelse og inspirationsmærke', () => {
    const aeg = find('påskeæg').results[0];
    assert.equal(aeg.image.url, '/img/seed/paaskeaeg.svg');
    assert.match(aeg.image.alt, /kæmpe påskeæg/);
    assert.equal(aeg.image.inspiration, true);
    const pakke = find('påske i forhaven').results[0];
    assert.equal(pakke.url, '/opsaetninger/paaskehaven');
    assert.equal(pakke.image.url, '/img/seed/paaske-hero.svg');
    assert.match(pakke.image.alt, /Have i foråret med stor påskehare/);
  });
});

describe('skjult indhold findes aldrig', () => {
  test('en skjult vare, pakke eller guide er væk fra søgningen – og fra forslagene', async () => {
    const { db, agent } = setup();
    addBordpakker(db);
    const soeg = (q) => agent.get(`/soeg?q=${encodeURIComponent(q)}`).expect(200);
    assert.equal(search(db, 'påskehare').results[0].url, '/pynt/paaskehare-120-cm');
    db.run("UPDATE products SET active = 0 WHERE slug = 'paaskehare-120-cm'");
    assert.ok(!urls(search(db, 'påskehare')).includes('/pynt/paaskehare-120-cm'));
    assert.ok(!urls(search(db, 'kanin')).includes('/pynt/paaskehare-120-cm'));
    assert.ok(!(await forslag(agent, 'påskehare')).some((r) => r.url === '/pynt/paaskehare-120-cm'));
    assert.doesNotMatch(mainOf((await soeg('påskehare')).text), /href="\/pynt\/paaskehare-120-cm"/);

    db.run("UPDATE packages SET active = 0 WHERE slug IN ('paaskehaven', 'bordlanterner-otte-borde')");
    assert.ok(!urls(search(db, 'påskehare')).some((u) => u.startsWith('/opsaetninger/paaskehaven')));
    assert.ok(!urls(search(db, 'påske')).some((u) => u.startsWith('/opsaetninger/paaskehaven')));
    assert.ok(!urls(search(db, 'pynt til otte borde')).some((u) => u.startsWith('/opsaetninger/bordlanterner-otte-borde')));
    assert.ok(urls(search(db, 'pynt til otte borde')).includes('/opsaetninger/bordlanterner-og-lyskaede?borde=8'), 'den anden pakke til otte borde er der stadig');

    db.run("UPDATE guides SET active = 0 WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    assert.ok(!urls(search(db, 'påske')).includes('/inspiration/paaskepynt-hjemme-butik-kontor'));
    // Er alt, der passer, skjult, er der ingen resultater – ikke en fejl.
    db.run('UPDATE products SET active = 0');
    db.run('UPDATE packages SET active = 0');
    db.run('UPDATE guides SET active = 0');
    assert.deepEqual(search(db, 'påskeæg').results, []);
    assert.deepEqual(await forslag(agent, 'påskeæg'), []);
    await soeg('påskeæg');
  });

  test('en vare på en skjult anledning findes ikke via anledningens navn', () => {
    const { db } = setup();
    assert.ok(urls(search(db, 'halloween')).includes('/pynt/skelet-160-cm'));
    db.run("UPDATE occasions SET active = 0 WHERE slug = 'halloween'");
    assert.ok(!urls(search(db, 'halloween')).includes('/pynt/skelet-160-cm'));
    assert.equal(search(db, 'skelet').results[0].url, '/pynt/skelet-160-cm'); // varen selv er der stadig
  });

  test('ejerens egne søgeord i admin virker med det samme', () => {
    const { db } = setup();
    assert.deepEqual(search(db, 'æggejagt').results, []);
    db.run("UPDATE products SET keywords = keywords || ', æggejagt' WHERE slug = 'kaempe-paaskeaeg'");
    assert.equal(search(db, 'æggejagt').results[0].url, '/pynt/kaempe-paaskeaeg');
    assert.equal(search(db, 'aeggejagt').results[0].url, '/pynt/kaempe-paaskeaeg');
  });
});

describe('søgningen koster et lille, fast antal databaseopslag', () => {
  // Tæller de sætninger, der forberedes, mens fn kører.
  function count(db, fn) {
    const original = db.prepare;
    let n = 0;
    db.prepare = function (...args) { n += 1; return original.apply(db, args); };
    try { fn(); } finally { db.prepare = original; }
    return n;
  }

  test('lige mange opslag, uanset hvor mange resultater der er – og ingen for en tom søgning', () => {
    const { db } = setup();
    const settings = { prices_approved: '0' };
    // »butik« rammer alt til erhverv: over 20 resultater.
    const mange = count(db, () => assert.ok(search(db, 'butik', { limit: 100, settings }).results.length > 20));
    const faa = count(db, () => assert.ok(search(db, 'påskeæg', { settings }).results.length < 10));
    const ingen = count(db, () => assert.equal(search(db, 'xyzzy', { settings }).results.length, 0));
    assert.equal(mange, faa);
    assert.equal(mange, ingen);
    assert.ok(mange <= 20, `${mange} opslag for én søgning`);
    assert.equal(count(db, () => search(db, '', { settings })), 0);
    assert.equal(count(db, () => search(db, ['påskeæg'], { settings })), 0);
    // Flere varer giver ikke flere opslag.
    for (let i = 0; i < 40; i++) {
      db.run("INSERT INTO products (slug, name, summary, price, keywords) VALUES (:slug, :name, 'Pynt til prøve', 100, 'prøvepynt')", { slug: `proeve-${i}`, name: `Prøvepynt ${i}` });
    }
    assert.equal(count(db, () => assert.ok(search(db, 'prøvepynt', { limit: 100, settings }).results.length >= 40)), mange);
  });
});

// ---------- Søgesiden ----------

describe('søgesiden /soeg', () => {
  const soegUrl = (q) => `/soeg?q=${encodeURIComponent(q)}`;

  test('resultaterne står i grupper med billede, navn, pris, prismærke – og antallet meldes', async () => {
    const { agent, db } = setup();
    const res = await agent.get(soegUrl('påskeæg')).expect(200);
    const html = res.text;
    const main = mainOf(html);
    const found = search(db, 'påskeæg');

    assert.match(html, /<html lang="da">/);
    assert.match(html, /<title>[^<]*påskeæg[^<]* – Pyntvognen<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{20,}">/);
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.match(main, /<h1[^>]*>[^<]*»påskeæg«[^<]*<\/h1>/);
    // Antallet står i et område, der læses op.
    const status = main.match(/<p[^>]*role="status"[^>]*>([\s\S]*?)<\/p>/);
    assert.ok(status, 'antallet skal stå i et element med role="status"');
    assert.match(status[1].replace(/<[^>]+>/g, ''), new RegExp(`\\b${found.total} resultater\\b`));

    // Grupperne i fast rækkefølge.
    const heads = [...main.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    assert.deepEqual(heads.slice(0, 3).map((h) => h.replace(/\s*\d+.*$/, '')), ['Pakker', 'Lej enkeltvis', 'Guides og sider']);
    assert.ok(main.indexOf('href="/opsaetninger/paaskehaven"') < main.indexOf('href="/pynt/kaempe-paaskeaeg"'));
    assert.ok(main.indexOf('href="/pynt/kaempe-paaskeaeg"') < main.indexOf('href="/inspiration/paaskepynt-hjemme-butik-kontor"'));

    // Varen: billede med dansk beskrivelse og inspirationsmærke, navn, pris og prismærke.
    const row = rowFor(html, '/pynt/kaempe-paaskeaeg');
    assert.match(row, /<img[^>]*src="\/img\/seed\/paaskeaeg\.svg"[^>]*alt="Fire kæmpe påskeæg[^"]*"/);
    assert.match(row, /class="mark mark-inspiration">Inspiration<span class="visually-hidden">: Billedet er en illustration/);
    assert.match(row, /<h3[^>]*>\s*<a href="\/pynt\/kaempe-paaskeaeg">Kæmpe påskeæg \(sæt af 4\)<\/a>\s*<\/h3>/);
    assert.match(row, /275 kr\./);
    assert.match(row, /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    // Pakken ligeså.
    const pakke = rowFor(html, '/opsaetninger/paaskehaven');
    assert.match(pakke, /Påske i forhaven/);
    assert.match(pakke, /525 kr\./);
    assert.match(pakke, /Eksempelpris inkl\. moms/);
    // Guiden har hverken pris eller prismærke.
    const guide = rowFor(html, '/inspiration/paaskepynt-hjemme-butik-kontor');
    assert.match(guide, /Sådan pynter du op til påske/);
    assert.doesNotMatch(guide, /kr\.|moms/);

    // Hvert resultat står kun én gang, og alle billeder har en beskrivelse (tom for gentagelser).
    for (const r of found.results) assert.equal(main.split(`href="${r.url.replace(/&/g, '&amp;')}"`).length - 1, 1, r.url);
    for (const img of main.match(/<img\b[^>]*>/g) || []) assert.match(img, /\salt="/, img);
    // En vej videre.
    assert.ok(links(main).some((l) => l.href === '/tilbud'));
    assert.ok(links(main).some((l) => l.href === '/kontakt'));
    assert.doesNotMatch(main, /Vi fandt ikke noget/);
  });

  test('søgefeltet i sidehovedet er forudfyldt med søgningen', async () => {
    const { agent } = setup();
    const html = (await agent.get('/soeg?q=foto+baggrund').expect(200)).text;
    const header = html.slice(html.indexOf('<header class="site-header"'), html.indexOf('</header>'));
    assert.match(header, /<input type="search" id="soeg-felt" name="q" value="foto baggrund"/);
    // På andre sider er feltet tomt.
    const home = (await agent.get('/').expect(200)).text;
    assert.match(home, /<input type="search" id="soeg-felt" name="q" value=""/);
  });

  test('samme billede vises kun med beskrivelse første gang', async () => {
    const { agent } = setup();
    // »caféindgang« finder både caféens forårspakke og guiden om caféens indgang – de har samme billede.
    const main = mainOf((await agent.get(soegUrl('caféindgang')).expect(200)).text);
    const imgs = (main.match(/<img\b[^>]*src="\/img\/seed\/erhverv-indgang-foraar\.svg"[^>]*>/g) || []);
    assert.equal(imgs.length, 2);
    assert.match(imgs[0], /alt="Caféindgang om foråret[^"]*"/);
    assert.match(imgs[1], /alt=""/);
  });

  test('en søgning med antal borde viser noten og sender antallet med i linket', async () => {
    const { agent, db } = setup();
    addBordpakker(db);
    const html = (await agent.get(soegUrl('pynt til otte borde')).expect(200)).text;
    const row = rowFor(html, '/opsaetninger/bordlanterner-otte-borde?borde=8');
    assert.match(row, /Dækker 8 borde/);
    assert.match(row, /995 kr\./);
    assert.match(rowFor(html, '/opsaetninger/julelanterner-ti-borde?borde=8'), /Dækker op til 10 borde/);
    const ti = (await agent.get(soegUrl('10 borde')).expect(200)).text;
    assert.match(rowFor(ti, '/opsaetninger/bordlanterner-otte-borde?borde=10'), /Med tilvalg: pynt til 10 borde/);
    // Linket virker: pakkesiden svarer.
    await agent.get('/opsaetninger/bordlanterner-otte-borde?borde=10').expect(200);
  });

  test('»pynt til 10 borde«: søgesiden, forslagene og pakkesiden viser den samme samlede pris', async () => {
    const { agent, db } = setup();
    addBordpakker(db);
    const tekst = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const html = (await agent.get(soegUrl('pynt til 10 borde')).expect(200)).text;
    const lille = tekst(rowFor(html, '/opsaetninger/bordlanterner-otte-borde?borde=10'));
    assert.match(lille, /1\.215 kr\. i alt/);
    assert.match(lille, /995 kr\. for pakken \+ 220 kr\. for tilvalget · Lejeperiode efter aftale/);
    // Uden tilvalg står perioden lige efter beløbet.
    const kummeHtml = (await agent.get(soegUrl('plantekumme')).expect(200)).text;
    assert.match(tekst(rowFor(kummeHtml, '/pynt/plantekummer-foraar')), /395 kr\. Lejeperiode efter aftale/);
    assert.doesNotMatch(lille.replace('995 kr. for pakken', ''), /995 kr\./, 'grundprisen står ikke alene');
    assert.match(tekst(rowFor(html, '/opsaetninger/bordlanterner-og-lyskaede?borde=10')), /2\.015 kr\. i alt/);
    const json = await forslag(agent, 'pynt til 10 borde');
    const fl = json.find((r) => r.url === '/opsaetninger/bordlanterner-otte-borde?borde=10');
    assert.equal(fl.price, '1.215 kr. i alt');
    assert.equal(fl.period, 'Lejeperiode efter aftale');
    assert.equal(fl.priceNote, 'Eksempelpris inkl. moms');
    // Pakkesiden med samme antal borde siger det samme.
    const pakkeside = tekst(mainOf((await agent.get('/opsaetninger/bordlanterner-otte-borde?borde=10').expect(200)).text));
    assert.match(pakkeside, /Leje i alt med dine valg 1\.215 kr\./);
    assert.match(tekst(mainOf((await agent.get('/opsaetninger/bordlanterner-og-lyskaede?borde=10').expect(200)).text)), /2\.015 kr\./);
  });

  test('prismærket følger »Priserne er godkendt« – og »Pris efter aftale« står uden mærke', async () => {
    const { agent, db } = setup();
    addYdelse(db);
    const before = (await agent.get(soegUrl('påskeæg')).expect(200)).text;
    assert.match(rowFor(before, '/pynt/kaempe-paaskeaeg'), /Eksempelpris inkl\. moms/);
    const styling = rowFor((await agent.get('/soeg?q=styling').expect(200)).text, '/pynt/opsaetning-af-pynt');
    assert.match(styling, /Pris efter aftale/);
    assert.doesNotMatch(styling, /moms|0 kr\./);

    db.setSetting('prices_approved', '1');
    const after = (await agent.get(soegUrl('påskeæg')).expect(200)).text;
    const row = rowFor(after, '/pynt/kaempe-paaskeaeg');
    assert.match(row, /275 kr\./);
    assert.match(row, /<span class="price-note">inkl\. moms<\/span>/);
    assert.doesNotMatch(mainOf(after), /[Ee]ksempelpris/);
    const stylingAfter = rowFor((await agent.get('/soeg?q=styling').expect(200)).text, '/pynt/opsaetning-af-pynt');
    assert.match(stylingAfter, /Pris efter aftale/);
    assert.doesNotMatch(stylingAfter, /moms/);
  });

  // »Prøv fx« – de tre ord på siden uden resultater.
  const PROEV = ['påskehare', 'krans', 'lyskæde'];

  test('ingen resultater: det siges pænt, og der er forslag og en vej videre', async () => {
    const { agent } = setup();
    const html = (await agent.get('/soeg?q=xyzzy').expect(200)).text;
    const main = mainOf(html);
    assert.match(main, /Vi fandt ikke noget med »xyzzy«/);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.match(html, /<title>[^<]*xyzzy[^<]* – Pyntvognen<\/title>/);
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.match(main, /role="status"/);
    assert.doesNotMatch(main, /class="find-result/);
    const all = links(main);
    // »Prøv fx« de tre ord.
    assert.match(main, /Prøv fx/);
    for (const word of PROEV) {
      assert.ok(all.some((l) => l.href === soegUrl(word) && l.text === word), `forslaget »${word}« mangler`);
    }
    // De tre grupper – Butik og erhverv har sin egen side.
    for (const [href, text] of [['/opsaetninger?gruppe=hoejtider', 'Højtider'], ['/erhverv', 'Butik og erhverv'], ['/opsaetninger?gruppe=have', 'Have og sommer']]) {
      assert.ok(all.some((l) => l.href === href && l.text.startsWith(text)), `gruppen ${text} mangler`);
    }
    // Grupperne, der blev taget ud, er væk.
    assert.ok(!all.some((l) => /gruppe=(bryllup|fest)/.test(l.href)));
    // Tilbudsformularen og »Spørg os«.
    assert.ok(all.some((l) => l.href === '/tilbud' && l.text === 'Få et tilbud'));
    assert.ok(all.some((l) => l.href === '/kontakt' && l.text === 'Spørg os'));
    // Søgefeltet på siden er forudfyldt, så et tastefejl kan rettes – og formularen virker uden JavaScript.
    assert.match(main, /<form[^>]*role="search"[^>]*method="get"[^>]*action="\/soeg"[^>]*novalidate/);
    assert.match(main, /<input type="search"[^>]*name="q" value="xyzzy"/);
    // Forslagene fører til resultater.
    for (const word of PROEV) {
      assert.match(mainOf((await agent.get(soegUrl(word)).expect(200)).text), /class="find-result/);
    }
  });

  test('en tom søgning viser de samme forslag uden »fandt ikke«-sætningen', async () => {
    const { agent } = setup();
    for (const url of ['/soeg', '/soeg?q=', '/soeg?q=+++', '/soeg?andet=1']) {
      const html = (await agent.get(url).expect(200)).text;
      const main = mainOf(html);
      assert.doesNotMatch(main, /Vi fandt ikke noget/, url);
      assert.doesNotMatch(main, /»«/, url);
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, url);
      assert.match(html, /<title>Søg – Pyntvognen<\/title>/, url);
      assert.match(html, /<meta name="robots" content="noindex">/, url);
      const all = links(main);
      for (const href of [...PROEV.map(soegUrl), '/opsaetninger?gruppe=hoejtider', '/erhverv', '/tilbud', '/kontakt']) {
        assert.ok(all.some((l) => l.href === href), `${url}: linket til ${href} mangler`);
      }
      assert.match(main, /<input type="search"[^>]*name="q" value=""/, url);
    }
  });

  test('fjendtlige søgninger vises aldrig uescapet og giver aldrig en fejlside', async () => {
    const { agent } = setup();
    const script = '<script>alert(1)</script>';
    const html = (await agent.get(`/soeg?q=${encodeURIComponent(script)}`).expect(200)).text;
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /Vi fandt ikke noget med »&lt;script&gt;alert\(1\)&lt;\/script&gt;«/);
    assert.match(html, /value="&lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
    // Scripts på siden kommer kun fra /js/.
    for (const tag of html.match(/<script\b[^>]*>/g) || []) assert.match(tag, /\bsrc="\/js\/[^"]+"/);

    const attr = '"><img src=x onerror=alert(1)>';
    const html2 = (await agent.get(`/soeg?q=${encodeURIComponent(attr)}`).expect(200)).text;
    assert.doesNotMatch(html2, /<img src=x/);
    assert.doesNotMatch(html2, /<[^>]+\son[a-z]+="/);
    assert.match(html2, /value="&#34;&gt;&lt;img src=x onerror=alert\(1\)&gt;"/);

    // Tegn fra regulære udtryk, SQL, procenttegn og alt det andet.
    for (const q of ['.*+?^${}()|[]\\', "' OR 1=1 --", '%', '%%%', '\u0000', '__proto__', 'constructor', '🎉', 'a'.repeat(3000), 'fotobaggrund '.repeat(200)]) {
      const res = await agent.get(`/soeg?q=${encodeURIComponent(q)}`);
      assert.equal(res.status, 200, `status ${res.status} for ${q.slice(0, 20)}`);
      assert.equal((res.text.match(/<h1[\s>]/g) || []).length, 1);
    }
    // En lang søgning skæres af – også i feltet og overskriften.
    const long = (await agent.get(`/soeg?q=${'a'.repeat(3000)}`).expect(200)).text;
    assert.doesNotMatch(long, /a{121}/);
    assert.match(long, /Vi fandt ikke noget med »a{20,120}«/);
    // Ugyldig kodning i adressen og en adresse uden værdi.
    await agent.get('/soeg?q=%E0%A4%A').expect(200);
    await agent.get('/soeg?q=%').expect(200);
    await agent.get('/soeg?q').expect(200);

    // En liste eller et objekt i adressen er ikke en søgning: siden viser den tomme søgning.
    for (const url of ['/soeg?q=a&q=b', '/soeg?q[]=fotobaggrund', '/soeg?q[a]=b', '/soeg?q[__proto__]=x', '/soeg?q=fotobaggrund&q=lysbue']) {
      const res = await agent.get(url);
      assert.equal(res.status, 200, url);
      assert.doesNotMatch(mainOf(res.text), /class="find-result/, url);
      assert.doesNotMatch(res.text, /\[object Object\]|undefined|NaN/, url);
    }
  });

  test('siden holder sig til CSP: ingen indlejrede scripts, hændelser, style-attributter eller eksterne ressourcer', async () => {
    const { agent } = setup();
    for (const url of ['/soeg', soegUrl('påskeæg'), '/soeg?q=xyzzy', `/soeg?q=${encodeURIComponent('pynt til otte borde')}`]) {
      const html = (await agent.get(url).expect(200)).text;
      for (const tag of html.match(/<script\b[^>]*>/g) || []) assert.match(tag, /\bsrc="\/js\/[^"]+"/, `${url}: ${tag}`);
      assert.doesNotMatch(html, /<[^>]+\son[a-z]+="/, `${url}: indlejret hændelse`);
      assert.doesNotMatch(mainOf(html), /\sstyle="/, `${url}: style-attribut`);
      assert.doesNotMatch(html, /(src|href)="https?:\/\//, `${url}: ekstern ressource`);
      for (const bad of ['undefined', 'NaN', '[object Object]', 'kurv', 'lejeforespørgsel', 'mest populære']) assert.ok(!mainOf(html).includes(bad), `${url} indeholder »${bad}«`);
    }
  });

  test('scriptet til søgeforslag hentes på alle sider med ét udskudt script', async () => {
    const { agent } = setup();
    for (const url of ['/', '/pynt', '/soeg', '/kontakt', '/findes-ikke']) {
      const html = (await agent.get(url)).text;
      assert.equal((html.match(/<script src="\/js\/search\.js" defer><\/script>/g) || []).length, 1, url);
    }
    await agent.get('/js/search.js').expect(200).expect('Content-Type', /javascript/);
  });
});

// ---------- Søgeforslag ----------

describe('søgeforslag /soeg/forslag', () => {
  test('svarer med JSON i den aftalte form – højst seks, og aldrig fra mellemlageret', async () => {
    const { agent, db } = setup();
    const res = await agent.get(`/soeg/forslag?q=${encodeURIComponent('påskeæg')}`).expect(200);
    assert.match(res.headers['content-type'], /^application\/json/);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.deepEqual(Object.keys(res.body), ['results']);
    assert.deepEqual(res.body.results[0], {
      name: 'Kæmpe påskeæg (sæt af 4)',
      url: '/pynt/kaempe-paaskeaeg',
      type: 'product',
      typeLabel: 'Lej enkeltvis',
      price: '275 kr.',
      period: 'for op til 14 dage',
      priceNote: 'Eksempelpris inkl. moms',
      image: '/img/seed/paaskeaeg.svg',
      inspiration: true,
    });
    assert.deepEqual(res.body.results[1], {
      name: 'Påske i forhaven',
      url: '/opsaetninger/paaskehaven',
      type: 'package',
      typeLabel: 'Pakke',
      price: '525 kr.',
      period: 'for op til 14 dage',
      priceNote: 'Eksempelpris inkl. moms',
      image: '/img/seed/paaske-hero.svg',
      inspiration: true,
    });
    const guide = res.body.results.find((r) => r.type === 'guide');
    assert.deepEqual(guide, {
      name: 'Sådan pynter du op til påske – hjemme, i butikken og på kontoret', url: '/inspiration/paaskepynt-hjemme-butik-kontor', type: 'guide', typeLabel: 'Guide',
      price: '', period: '', priceNote: '', image: '/img/seed/paaske-indgang.svg', inspiration: true,
    });
    // »Lejeperiode efter aftale«, når varen ikke har en fast lejeperiode.
    assert.equal((await forslag(agent, 'plantekumme'))[0].period, 'Lejeperiode efter aftale');

    // Højst seks – også når meget passer.
    const mange = await forslag(agent, 'pynt');
    assert.equal(mange.length, 6);
    // inspiration er ny i bølge B's rettelser: om billedet skal have mærket »Inspiration«.
    for (const r of mange) assert.deepEqual(Object.keys(r), ['name', 'url', 'type', 'typeLabel', 'price', 'period', 'priceNote', 'image', 'inspiration']);
    // En fast side har intet billede og ingen pris.
    const side = (await forslag(agent, 'levering'))[0];
    assert.deepEqual(side, { name: 'Praktisk info', url: '/praktisk-info#levering', type: 'page', typeLabel: 'Side', price: '', period: '', priceNote: '', image: null, inspiration: false });
    // Antal borde følger med i linket.
    addBordpakker(db);
    assert.equal((await forslag(agent, 'pynt til otte borde'))[0].url, '/opsaetninger/bordlanterner-otte-borde?borde=8');
  });

  test('mindst to tegn – og ingen resultater er en tom liste', async () => {
    const { agent, db } = setup();
    for (const q of ['', ' ', 'f', ' f ', 'æ']) {
      const res = await agent.get(`/soeg/forslag?q=${encodeURIComponent(q)}`).expect(200);
      assert.deepEqual(res.body, { results: [] }, `»${q}«`);
      assert.equal(res.headers['cache-control'], 'no-store');
    }
    assert.deepEqual((await agent.get('/soeg/forslag').expect(200)).body, { results: [] });
    // Ét tegn, som selve søgningen ville finde noget med: forslagene er stadig tomme – det er grænsen, der virker.
    for (const q of ['5', '3', ' 5 ']) {
      assert.ok(search(db, q).results.length > 0, `søgningen finder noget med »${q}«`);
      assert.deepEqual((await agent.get(`/soeg/forslag?q=${encodeURIComponent(q)}`).expect(200)).body, { results: [] }, `»${q}«`);
    }
    assert.deepEqual(await forslag(agent, 'xyzzy'), []);
    assert.ok((await forslag(agent, 'paa')).length > 0);
    // To tegn er nok til at spørge – »20« står i lyskædens navn.
    assert.equal((await forslag(agent, '20'))[0].url, '/pynt/lyskaede-20-m');
  });

  test('prismærket før og efter »Priserne er godkendt« – og »Pris efter aftale«', async () => {
    const { agent, db } = setup();
    addYdelse(db);
    assert.equal((await forslag(agent, 'påskeæg'))[0].priceNote, 'Eksempelpris inkl. moms');
    const styling = (await forslag(agent, 'styling'))[0];
    assert.deepEqual([styling.url, styling.price, styling.priceNote], ['/pynt/opsaetning-af-pynt', 'Pris efter aftale', '']);
    db.setSetting('prices_approved', '1');
    const after = await forslag(agent, 'påskeæg');
    assert.equal(after[0].price, '275 kr.');
    assert.equal(after[0].priceNote, 'inkl. moms');
    assert.ok(!JSON.stringify(after).includes('Eksempelpris'));
    assert.equal((await forslag(agent, 'styling'))[0].priceNote, '');
  });
  test('fjendtlige søgninger giver altid gyldig JSON', async () => {
    const { agent } = setup();
    const hostile = ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', '.*+?^${}()|[]\\', "' OR 1=1 --", '%', '\u0000\u0000', '__proto__', 'constructor', 'a'.repeat(3000)];
    for (const q of hostile) {
      const res = await agent.get(`/soeg/forslag?q=${encodeURIComponent(q)}`);
      assert.equal(res.status, 200, q.slice(0, 20));
      assert.match(res.headers['content-type'], /^application\/json/);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.ok(Array.isArray(res.body.results));
      // Søgningen sendes ikke tilbage i svaret.
      assert.ok(!res.text.includes('<script>') && !res.text.includes('onerror'));
    }
    for (const url of ['/soeg/forslag?q=a&q=b', '/soeg/forslag?q[]=fotobaggrund', '/soeg/forslag?q[a]=fotobaggrund', '/soeg/forslag?q=%E0%A4%A', '/soeg/forslag?q=fotobaggrund&q=lysbue']) {
      const res = await agent.get(url).expect(200);
      assert.deepEqual(res.body, { results: [] }, url);
    }
  });
});

// ---------- Scriptet og stilarket ----------

describe('public/js/search.js og public/css/find.css', () => {
  const js = read('public/js/search.js');
  const code = js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  test('tekst sættes med textContent – aldrig med innerHTML', () => {
    assert.match(code, /\.textContent\s*=/);
    assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
  });

  test('forslagene følger mønsteret for combobox og listbox', () => {
    for (const attr of ['role', 'combobox', 'listbox', 'option', 'aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-autocomplete', 'aria-selected']) {
      assert.ok(code.includes(attr), `${attr} mangler i scriptet`);
    }
    for (const tast of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']) assert.ok(code.includes(tast), `${tast} håndteres ikke`);
    assert.match(code, /Se alle resultater/);
    assert.match(code, /\/soeg\/forslag\?q=/);
    assert.match(code, /encodeURIComponent/);
    // Forsinket opslag, og et svar på en ældre tekst bruges ikke.
    assert.match(code, /setTimeout/);
    assert.match(code, /clearTimeout/);
  });


  test('scriptet finder alle søgefelter – sidehovedets og »Søg igen« på søgesiden', async () => {
    assert.match(code, /form\[role="search"\]/);
    const { agent } = setup();
    // Forsiden har kun sidehovedets felt …
    const home = (await agent.get('/').expect(200)).text;
    assert.equal((home.match(/<form\b[^>]*role="search"[^>]*>/g) || []).length, 1);
    // … søgesiden også feltet »Søg igen«.
    const soeg = (await agent.get('/soeg?q=xyzzy').expect(200)).text;
    const forms = soeg.match(/<form\b[^>]*role="search"[^>]*>/g) || [];
    assert.equal(forms.length, 2);
    for (const form of forms) assert.match(form, /action="\/soeg"/);
  });

  test('stilarket bruger sidens farver og ruller aldrig siden vandret', () => {
    const css = read('public/css/find.css');
    // Kun farverne fra site.css (og gennemsigtig sort til skygger) – ingen nye farvekoder.
    const uden = css.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(uden, /#[0-9a-f]{3,8}\b/i);
    assert.doesNotMatch(uden, /night|berry|pine/i);
    // Lange ord uden mellemrum (en fjendtlig søgning) må ikke skubbe siden ud til siden.
    assert.match(uden, /overflow-wrap:\s*anywhere/);
  });
});

// ---------- Scriptet i en rigtig browser (Chromium via Playwright) ----------
// Testene ovenfor ser kun på teksten i public/js/search.js. Her køres scriptet i en browser mod appen, så adfærden prøves:
// forkerte og gamle svar, adressekontrollen, at listen kan ses på en telefon, og hvad rækkerne viser.

describe('søgeforslagene i en rigtig browser (public/js/search.js)', () => {
  let browser;
  let server;
  let base;

  before(async () => {
    const { chromium } = require('playwright');
    browser = await chromium.launch();
    const { app, db } = setup();
    // Pakkerne til borde, så rækkerne med »Med tilvalg« kan prøves.
    addBordpakker(db);
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (browser) await browser.close();
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // En ny side i sin egen kontekst. init køres før sidens egne scripts; fejl i konsollen samles.
  async function aabnSide(url, { width = 1280, height = 900, init, reducedMotion = 'no-preference' } = {}) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    page.fejl = [];
    page.on('pageerror', (err) => page.fejl.push(String(err)));
    page.on('console', (msg) => { if (msg.type() === 'error') page.fejl.push(msg.text()); });
    await page.goto(base + url);
    return { page, context };
  }

  // Svarer på /soeg/forslag med det, testen giver – i stedet for appens rigtige svar.
  async function stubForslag(page, svar) {
    await page.route('**/soeg/forslag?*', async (route) => {
      const q = new URL(route.request().url()).searchParams.get('q');
      const { results, delay = 0 } = svar(q);
      if (delay) await new Promise((r) => setTimeout(r, delay));
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ results }) }).catch(() => {});
    });
  }

  const listeAf = (page) => page.locator('#soegeforslag-0');
  const navne = (page) => page.locator('#soegeforslag-0 .search-option-name').allTextContents();

  test('et svar på en ældre tekst bruges ikke – heller ikke uden AbortController', async () => {
    for (const utenAfbryder of [false, true]) {
      const { page, context } = await aabnSide('/', {
        init: utenAfbryder ? () => { delete window.AbortController; window.AbortController = undefined; } : undefined,
      });
      await stubForslag(page, (q) => (q === 'lys'
        ? { delay: 700, results: [{ name: 'Gammelt svar', url: '/pynt/gammel', type: 'product', typeLabel: 'Lej enkeltvis', price: '1 kr.', priceNote: '', image: null }] }
        : { results: [{ name: 'Nyt svar', url: '/pynt/ny', type: 'product', typeLabel: 'Lej enkeltvis', price: '2 kr.', priceNote: '', image: null }] }));
      const felt = page.locator('#soeg-felt');
      await felt.click();
      await felt.pressSequentially('lys');
      await page.waitForTimeout(300); // opslaget for »lys« er sendt og venter
      await felt.pressSequentially('bue');
      await page.waitForTimeout(1200); // det gamle svar er kommet (eller afbrudt)
      assert.deepEqual(await navne(page), ['Nyt svar'], utenAfbryder ? 'uden AbortController' : 'med AbortController');
      assert.equal(await felt.getAttribute('aria-expanded'), 'true');
      assert.deepEqual(page.fejl, []);
      await context.close();
    }
  });

  test('det gamle opslag afbrydes, når der skrives videre', async () => {
    const { page, context } = await aabnSide('/');
    const afbrudt = [];
    page.on('requestfailed', (req) => { if (req.url().includes('/soeg/forslag')) afbrudt.push(new URL(req.url()).searchParams.get('q')); });
    await stubForslag(page, (q) => ({ delay: q === 'lys' ? 1500 : 0, results: [] }));
    const felt = page.locator('#soeg-felt');
    await felt.click();
    await felt.pressSequentially('lys');
    await page.waitForTimeout(300);
    await felt.pressSequentially('bue');
    await page.waitForTimeout(500);
    assert.deepEqual(afbrudt, ['lys']);
    await context.close();
  });

  test('adressekontrollen: kun links og billeder på vores egen side – også med tabulator, linjeskift og skråstreg bagud', async () => {
    const { page, context } = await aabnSide('/');
    const ond = ['javascript:alert(1)', '//ond.example/x', '/\t/ond.example/x', '/\n/ond.example/x', '/\\ond.example/x', '\\\\ond.example', 'https://ond.example/x', ' /pynt/x', '/pynt/x\u0000', 'data:text/html,x'];
    await stubForslag(page, () => ({
      results: [
        ...ond.map((url, i) => ({ name: `Ond ${i}`, url, type: 'product', typeLabel: 'Lej enkeltvis', price: '', priceNote: '', image: null })),
        ...['/\t/ond.example/img.png', '/\n/ond.example/img.png', '//ond.example/img.png', 'javascript:x'].map((image, i) => ({ name: `Godt link ${i}`, url: `/pynt/god-${i}`, type: 'product', typeLabel: 'Lej enkeltvis', price: '', priceNote: '', image })),
        { name: '<img src=x onerror="window.ramt=1">', url: '/pynt/tekst', type: 'product', typeLabel: 'Lej enkeltvis', price: '', priceNote: '', image: '/img/seed/paaskehare.svg' },
      ],
    }));
    const felt = page.locator('#soeg-felt');
    await felt.click();
    await felt.pressSequentially('ond');
    await page.locator('#soegeforslag-0:not([hidden])').waitFor();
    assert.deepEqual(await navne(page), ['Godt link 0', 'Godt link 1', 'Godt link 2', 'Godt link 3', '<img src=x onerror="window.ramt=1">']);
    const origin = new URL(base).origin;
    const hrefs = await page.$$eval('#soegeforslag-0 a', (as) => as.map((a) => a.href));
    for (const href of hrefs) assert.equal(new URL(href).origin, origin, href);
    const srcs = await page.$$eval('#soegeforslag-0 img', (imgs) => imgs.map((img) => img.src));
    assert.deepEqual(srcs, [`${origin}/img/seed/paaskehare.svg`]);
    // Navnet er tekst, ikke html.
    assert.equal(await page.evaluate(() => window.ramt), undefined);
    assert.equal(await page.locator('#soegeforslag-0 img').count(), 1);
    await context.close();
  });

  test('piletaster, Enter og Escape – og »Se alle resultater« sidst', async () => {
    const { page, context } = await aabnSide('/pynt');
    const felt = page.locator('#soeg-felt');
    await felt.click();
    await felt.pressSequentially('rensdyr');
    await page.locator('#soegeforslag-0:not([hidden])').waitFor();
    const rækker = page.locator('#soegeforslag-0 [role="option"]');
    assert.equal(await rækker.last().textContent(), 'Se alle resultater');
    assert.equal(await rækker.last().getAttribute('href'), '/soeg?q=rensdyr');
    await felt.press('ArrowDown');
    assert.equal(await felt.getAttribute('aria-activedescendant'), 'soegeforslag-0-0');
    assert.equal(await rækker.first().getAttribute('aria-selected'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'soeg-felt');
    await felt.press('Escape');
    assert.equal(await listeAf(page).isHidden(), true);
    assert.equal(await felt.inputValue(), 'rensdyr');
    // Pil ned åbner listen igen og markerer første række; Enter går dertil.
    await felt.press('ArrowDown');
    assert.equal(await listeAf(page).isVisible(), true);
    assert.equal(await felt.getAttribute('aria-activedescendant'), 'soegeforslag-0-0');
    await Promise.all([page.waitForURL('**/pynt/oplyst-rensdyr', { timeout: 5000 }), felt.press('Enter')]);
    assert.deepEqual(page.fejl, []);
    await context.close();
  });

  // Listen kan ses hel, og feltet kan stadig ses over den.
  async function kanSes(page, feltId) {
    return page.evaluate((id) => {
      const vv = window.visualViewport;
      const top = vv ? vv.offsetTop : 0;
      const bund = vv ? vv.offsetTop + vv.height : window.innerHeight;
      const liste = document.getElementById('soegeforslag-' + (id === 'soeg-felt' ? 0 : 1)).getBoundingClientRect();
      const felt = document.getElementById(id).getBoundingClientRect();
      const alle = document.querySelector('#soegeforslag-' + (id === 'soeg-felt' ? 0 : 1) + ' .search-option-all').getBoundingClientRect();
      return { liste: liste.top >= top && liste.bottom <= bund, felt: felt.top >= top && felt.bottom <= bund, alle: alle.top >= top && alle.bottom <= bund };
    }, feltId);
  }

  // Forsiden har ikke længere sit eget søgefelt (den nye påskeforside). Sidehovedets felt prøves i stedet.
  test('sidehovedets felt på en telefon og en computer: listen åbner inden for skærmen, og »Se alle resultater« kan ses', async () => {
    for (const [width, height] of [[390, 844], [390, 500], [1280, 900], [1280, 700], [1360, 900]]) {
      const { page, context } = await aabnSide('/', { width, height, reducedMotion: 'reduce' });
      const foer = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const felt = page.locator('#soeg-felt');
      await felt.scrollIntoViewIfNeeded();
      await felt.click();
      await felt.pressSequentially('paaskeh');
      await page.locator('#soegeforslag-0:not([hidden])').waitFor();
      await page.waitForTimeout(100);
      assert.deepEqual(await kanSes(page, 'soeg-felt'), { liste: true, felt: true, alle: true }, `${width}x${height}`);
      // Listen må ikke skubbe siden ud til siden – og siden ruller aldrig vandret.
      const vandret = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(vandret <= foer, `listen giver vandret rul ved ${width}x${height}`);
      assert.ok(vandret <= 0, `vandret rul ved ${width}x${height}`);
      await context.close();
    }
  });

  test('»Søg igen« på et lavt vindue (tastaturet er oppe): listen kan ses – rullet frem eller med sin egen rulning', async () => {
    for (const [width, height] of [[390, 400], [390, 844], [320, 360]]) {
      const { page, context } = await aabnSide('/soeg?q=hoppeborg', { width, height, reducedMotion: 'reduce' });
      const felt = page.locator('#soeg-igen');
      await felt.scrollIntoViewIfNeeded();
      await felt.fill('');
      await felt.pressSequentially('lys');
      await page.locator('#soegeforslag-1:not([hidden])').waitFor();
      await page.waitForTimeout(100);
      const syn = await kanSes(page, 'soeg-igen');
      assert.equal(syn.liste && syn.felt, true, `${width}x${height}: ${JSON.stringify(syn)}`);
      // Den sidste række kan nås: enten står den inden for skærmen, eller listen ruller selv hen til den.
      for (let i = 0; i < 7; i++) await felt.press('ArrowDown');
      assert.equal((await kanSes(page, 'soeg-igen')).alle, true, `${width}x${height}: »Se alle resultater«`);
      await context.close();
    }
  });

  test('rækkerne: tegn ved en fast side, mærket »Inspiration« ved tegningerne, pris og prismærke', async () => {
    const { page, context } = await aabnSide('/kontakt', { width: 390, height: 844 });
    const felt = page.locator('#soeg-felt');
    await felt.click();
    await felt.pressSequentially('levering');
    await page.locator('#soegeforslag-0:not([hidden])').waitFor();
    const side = page.locator('#soegeforslag-0 .search-option').first();
    assert.equal(await side.locator('.search-option-name').textContent(), 'Praktisk info');
    assert.equal(await side.locator('.search-option-img svg').count(), 1, 'tegnet for en fast side');
    assert.equal(await side.locator('.search-option-img img').count(), 0);
    await felt.fill('');
    await felt.pressSequentially('pynt til 10 borde');
    await page.locator('#soegeforslag-0 a[href="/opsaetninger/bordlanterner-otte-borde?borde=10"]').waitFor();
    const lille = page.locator('#soegeforslag-0 a[href="/opsaetninger/bordlanterner-otte-borde?borde=10"]');
    assert.equal(await lille.locator('.search-option-price').textContent(), '1.215 kr. i alt');
    assert.equal(await lille.locator('.search-option-period').textContent(), 'Lejeperiode efter aftale');
    assert.equal(await lille.locator('.price-note').textContent(), 'Eksempelpris inkl. moms');
    const maerke = lille.locator('.search-option-img .mark-inspiration');
    assert.equal(await maerke.textContent(), 'Inspiration');
    assert.equal(await maerke.getAttribute('aria-hidden'), 'true');
    // Mærket står inde i det lille billede.
    const [billede, boks] = await Promise.all([lille.locator('.search-option-img').boundingBox(), maerke.boundingBox()]);
    assert.ok(boks.x >= billede.x && boks.x + boks.width <= billede.x + billede.width + 0.5, 'mærket står inden for billedet');
    assert.deepEqual(page.fejl, []);
    await context.close();
  });
});


// ---------- Forløb 3 (afsnit 1 og 12): fra søgeforslag til gemt forespørgsel ----------

describe('forløb 3: en kunde søger »påskehare« og forespørger kun på den', () => {
  test('søgeforslag → produktsiden → »Føj til forespørgsel« → trin 1 → oversigt → send → gemt forespørgsel og mails', async () => {
    const ctx = setup();
    const { agent, db, sent } = ctx;

    // 1. Kunden skriver i søgefeltet og får forslag.
    const [first] = await forslag(agent, 'påskehare');
    assert.equal(first.name, 'Påskehare 120 cm');
    assert.equal(first.typeLabel, 'Lej enkeltvis');
    assert.equal(first.price, '325 kr.');
    assert.equal(first.priceNote, 'Eksempelpris inkl. moms');

    // 2. Forslaget fører direkte til produktsiden.
    const page = await agent.get(first.url).expect(200);
    assert.equal(first.url, '/pynt/paaskehare-120-cm');
    assert.match(page.text, /<h1>Påskehare 120 cm<\/h1>/);
    assert.match(page.text, /Føj til forespørgsel/);
    const form = page.text.slice(page.text.indexOf('action="/forespoergsel/tilfoej"'));
    assert.ok(form.length > 0 && page.text.includes('action="/forespoergsel/tilfoej"'), 'produktsiden har ingen formular til forespørgslen');
    const id = form.match(/name="id" value="(\d+)"/)[1];
    const kind = form.match(/name="kind" value="([a-z]+)"/)[1];
    const _csrf = page.text.match(/name="_csrf" value="([^"]+)"/)[1];
    assert.equal(kind, 'product');

    // 3. »Føj til forespørgsel« – og kun den.
    const added = await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind, id, qty: 1 }).expect(302);
    assert.equal(added.headers.location, '/pynt/paaskehare-120-cm#tilfoejet');
    assert.match((await agent.get('/pynt/paaskehare-120-cm').expect(200)).text, /Påskehare 120 cm er føjet til din forespørgsel/);

    // 4. Trin 1: valgene, dato, postnummer og afhentning.
    const step1 = await agent.get('/forespoergsel').expect(200);
    assert.match(step1.text, /Påskehare 120 cm/);
    assert.match(step1.text, /class="badge">1</);
    const next = await agent.post('/forespoergsel').type('form').send({
      _csrf, action: 'continue', date_mode: 'dato', start: '2027-03-20', end: '2027-03-21', postcode: '4000', fulfilment: 'afhentning',
    }).expect(302);
    assert.equal(next.headers.location, '/forespoergsel/oversigt');

    // 5. Oversigten: påskeharen til 325 kr. med prismærke.
    const overview = await agent.get('/forespoergsel/oversigt').expect(200);
    assert.match(overview.text, /Påskehare 120 cm/);
    assert.match(overview.text, /325 kr\./);
    assert.match(overview.text, /eksempelpriser inkl\. moms/i);
    assert.match(overview.text, /Send forespørgsel/);

    // 6. Send.
    const done = await agent.post('/forespoergsel/send').type('form').send({
      _csrf, name: 'Sofie Holm', email: 'sofie@eksempel.dk', phone: '20 30 40 50', message: 'Haren skal stå i forhaven i påsken.', accept: '1',
    }).expect(302);
    assert.equal(done.headers.location, '/forespoergsel/tak');
    const thanks = await agent.get('/forespoergsel/tak').expect(200);
    assert.match(thanks.text, /Vi har modtaget din forespørgsel/);
    assert.match(thanks.text, /PV-2027-0001/);

    // 7. Den gemte forespørgsel: én linje – påskeharen.
    const inq = inquiries.getInquiry(db, 1);
    assert.equal(inq.ref, 'PV-2027-0001');
    assert.equal(inq.status, 'modtaget');
    assert.deepEqual([inq.start_date, inq.end_date, inq.days], ['2027-03-20', '2027-03-21', 2]);
    assert.deepEqual([inq.fulfilment, inq.postcode], ['afhentning', '4000']);
    assert.deepEqual([inq.name, inq.email], ['Sofie Holm', 'sofie@eksempel.dk']);
    assert.equal(inq.items.length, 1);
    const [line] = inq.items;
    assert.deepEqual(
      [line.kind, line.ref_id, line.name, line.quantity, line.unit_price, line.line_price, line.needs_quote],
      ['product', Number(id), 'Påskehare 120 cm', 1, 325, 325, 0],
    );
    assert.equal(inq.subtotal, 325);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM inquiries').n, 1);

    // 8. Mails: kvittering til kunden og besked til teamet.
    assert.equal(sent.length, 2);
    const toCustomer = sent.find((m) => m.to === 'sofie@eksempel.dk');
    assert.ok(toCustomer, 'kunden fik ingen kvittering');
    assert.equal(toCustomer.subject, 'Vi har modtaget din forespørgsel (PV-2027-0001)');
    assert.match(toCustomer.text, /Påskehare 120 cm/);
    assert.match(toCustomer.text, /325 kr\./);
    assert.match(toCustomer.html, /Påskehare 120 cm/);
    const toShop = sent.find((m) => m.to !== 'sofie@eksempel.dk');
    assert.equal(toShop.to, 'kontakt@eksempel.dk');
    assert.equal(toShop.subject, 'Ny forespørgsel PV-2027-0001 fra Sofie Holm');
    assert.equal(toShop.replyTo, 'sofie@eksempel.dk');
    assert.match(toShop.text, /Påskehare 120 cm/);
    assert.match(toShop.text, /Haren skal stå i forhaven i påsken\./);
    // Det er noteret på forespørgslen, at begge mails er sendt.
    const stored = db.get('SELECT customer_mail_sent, shop_mail_sent FROM inquiries WHERE id = 1');
    assert.deepEqual([stored.customer_mail_sent, stored.shop_mail_sent], [1, 1]);

    // Forespørgslen er tom igen.
    assert.match((await agent.get('/forespoergsel').expect(200)).text, /Din forespørgsel er tom/);
  });

  test('samme forløb fra søgesiden: resultatet linker til den samme produktside', async () => {
    const { agent } = setup();
    const html = (await agent.get(`/soeg?q=${encodeURIComponent('påskehare')}`).expect(200)).text;
    const row = rowFor(html, '/pynt/paaskehare-120-cm');
    assert.match(row, /Påskehare 120 cm/);
    const page = await agent.get('/pynt/paaskehare-120-cm').expect(200);
    assert.match(page.text, /action="\/forespoergsel\/tilfoej"/);
    await csrfOf(agent, '/pynt/paaskehare-120-cm');
  });
});
