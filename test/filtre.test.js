'use strict';
// Filtre på de to lister (/pynt og /opsaetninger) og sammenligning af pakker (/opsaetninger/sammenlign) –
// designbeskrivelsens afsnit 6.1 og 6.2 med afklaringerne i afsnit 15 (budgetgrænser, filter på anledning, sted).
// De forventede varer og pakker er skrevet af efter demo-indholdet i afsnit 4 (seed v4: kun sæsonpynt), ikke hentet fra koden.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Hjælperne sætter også testenes faste dato (LYS_TODAY), før appen hentes.
const { setup } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// ---------- Hjælpere ----------

const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#34;/g, '"').replace(/&#39;/g, "'");
const textOf = (html) => unescape(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function cut(html, from, to) {
  const start = html.indexOf(from);
  assert.ok(start >= 0, `fandt ikke »${from}« på siden`);
  const end = html.indexOf(to, start + from.length);
  assert.ok(end > start, `fandt ikke »${to}« efter »${from}«`);
  return html.slice(start, end + to.length);
}

const mainOf = (html) => cut(html, '<main', '</main>');
const headOf = (html) => cut(html, '<head>', '</head>');
const titleOf = (html) => unescape((html.match(/<title>([^<]*)<\/title>/) || [])[1] || '');
const h1Of = (html) => textOf((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '');
const metaOf = (html) => unescape((html.match(/<meta name="description" content="([^"]*)">/) || [])[1] || '');
const noindex = (html) => /<meta name="robots" content="noindex">/.test(headOf(html));

// Filtrenes links ender på ankeret #filtre (så man lander ved filtrene efter et valg). Hjælperne her giver adressen uden
// ankeret i href og den fulde adresse i raw – ankeret har sin egen test.
const ANKER = '#filtre';
const utenAnker = (href) => (href.endsWith(ANKER) ? href.slice(0, -ANKER.length) : href);

// Alle links i et stykke html som { href, raw, text }.
function links(html) {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ href: utenAnker(unescape(m[1])), raw: unescape(m[1]), text: textOf(m[2]) }));
}

// Listens resultater: området med antal, kort og – uden resultater – forklaringen.
const resultsOf = (html) => cut(mainOf(html), '<section class="list-results"', '</section>');

// Adresserne (slugs) på de kort, der vises som resultat, i sidens rækkefølge.
function shown(html) {
  return [...resultsOf(html).matchAll(/<h2 class="card-title"><a href="\/(?:pynt|opsaetninger)\/([^"]+)">/g)].map((m) => m[1]);
}
const sorted = (list) => [...list].sort();

// Ét kort i resultaterne.
function cardFor(html, slug) {
  const card = resultsOf(html).split('<article').find((part) => new RegExp(`href="/(?:pynt|opsaetninger)/${slug}"`).test(part));
  assert.ok(card, `fandt ikke et kort for ${slug}`);
  return card.slice(0, card.indexOf('</article>'));
}

// Linjen med antallet af resultater (role="status").
function statusOf(html) {
  const m = resultsOf(html).match(/<p class="result-count" role="status"(?: data-announce)?>([\s\S]*?)<\/p>/);
  assert.ok(m, 'fandt ikke antallet af resultater (role="status")');
  return textOf(m[1]);
}

// Chips i én filterrække: { label, href, current }. label er chippens synlige tekst.
function chips(html, row) {
  const nav = cut(mainOf(html), '<nav class="filters"', '</nav>');
  const start = nav.indexOf(`data-filter="${row}"`);
  if (start < 0) return null;
  const list = nav.slice(start, nav.indexOf('</ul>', start));
  return [...list.matchAll(/<a class="chip" href="([^"]*)"( aria-current="true")?>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: utenAnker(unescape(m[1])),
    raw: unescape(m[1]),
    current: !!m[2],
    label: textOf(m[3].replace(/<span class="visually-hidden">[\s\S]*?<\/span>/g, '')),
    hidden: textOf((m[3].match(/<span class="visually-hidden">([\s\S]*?)<\/span>/) || [])[1] || ''),
  }));
}
const labels = (list) => list.map((c) => c.label);
const chip = (html, row, label) => {
  const found = chips(html, row).find((c) => c.label === label);
  assert.ok(found, `fandt ikke chippen »${label}« i rækken ${row}`);
  return found;
};
const currentIn = (html, row) => chips(html, row).filter((c) => c.current).map((c) => c.label);

const get = async (agent, url) => (await agent.get(url).expect(200)).text;

// En ydelse uden pris, lejeperiode og mål (»Pris efter aftale«) – demo-indholdet har ingen længere, så testene opretter den.
function opsaetningAfPynt(db, occasions = ['jul', 'erhverv']) {
  db.run(`INSERT INTO products (slug, name, summary, placement, price, included_days, extra_day_price, deposit, dimensions, setup, quantity, sort, active)
    VALUES ('opsaetning-af-pynt', 'Opsætning af pynt', 'Vi sætter pynten op og tager den ned igen.', 'begge', 0, 0, 0, 0, '', 'ingen', 5, 50, 1)`);
  const id = db.get("SELECT id FROM products WHERE slug = 'opsaetning-af-pynt'").id;
  for (const slug of occasions) {
    db.run('INSERT INTO product_occasions (product_id, occasion_id) SELECT :id, id FROM occasions WHERE slug = :slug', { id, slug });
  }
  return id;
}

// En pakke til borde med et tilvalg, der giver pynt til flere borde. Demo-indholdet har ingen borde længere, men
// mekanismen (packages.tables og package_addons.adds_tables) findes stadig – så testene opretter pakken selv.
function lysTilOtteBorde(db) {
  db.run(`INSERT INTO products (slug, name, summary, placement, price, included_days, extra_day_price, dimensions, setup, quantity, sort, active)
    VALUES ('bordlanterner', 'Bordlanterner til ét bord', 'Tre lanterner med LED-lys til ét bord.', 'begge', 45, 7, 5, 'Højde 20 cm', 'ingen', 40, 60, 1)`);
  db.run(`INSERT INTO packages (slug, name, summary, situation, price, included_days, extra_day_price, tables, occasion_id, power_needed, sort, active)
    VALUES ('lys-til-otte-borde', 'Lys til otte borde', 'Bordlanterner til otte borde.', 'Til kantiner og caféer med op til otte borde',
      395, 7, 25, 8, (SELECT id FROM occasions WHERE slug = 'erhverv'), 'Kræver ikke strøm – lanternerne har LED-lys på batteri', 90, 1)`);
  const pk = db.get("SELECT id FROM packages WHERE slug = 'lys-til-otte-borde'").id;
  const pr = db.get("SELECT id FROM products WHERE slug = 'bordlanterner'").id;
  db.run("INSERT INTO package_occasions (package_id, occasion_id) SELECT :pk, id FROM occasions WHERE slug = 'erhverv'", { pk });
  db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pk, :pr, 8)', { pk, pr });
  db.run(`INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
    VALUES (:pk, :pr, 'To ekstra bordlanterner', 0, 2, 2, 4)`, { pk, pr });
  return pk;
}

// Demo-indholdet (afsnit 4 – og de varer, der var der i forvejen).
const ALLE_VARER = 22;
const ALLE_PAKKER = [
  'cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul', 'sommerfest-lille-have', 'julehuset',
  'firmaets-indgang', 'uhyggelig-indkoersel', 'paaskehaven',
];

// ---------- /pynt: hvert filter for sig ----------

describe('/pynt – hvert filter for sig', () => {
  test('uden filtre vises alle varer, og antallet meldes', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt');
    assert.equal(shown(html).length, ALLE_VARER);
    assert.equal(new Set(shown(html)).size, ALLE_VARER);
    assert.equal(statusOf(html), '22 varer');
    assert.equal(h1Of(html), 'Lej enkeltvis');
    assert.equal(titleOf(html), 'Lej pynt enkeltvis – Pyntvognen');
    assert.ok(metaOf(html).length >= 40);
    assert.equal(noindex(html), false);
  });

  test('budget: fire intervaller på grundprisen', async () => {
    const { agent, db } = setup();
    assert.deepEqual(sorted(shown(await get(agent, '/pynt?budget=u250'))), sorted([
      'doerkrans-foraar', 'blomsterguirlande', 'doerkrans-efteraar', 'bordlys-led', 'lysende-gaveaesker',
      'julekrans-med-lys', 'graeskarlygter', 'skelet-160-cm', 'spindelvaev-saet', 'paasketrae', 'lyskaede-20-m',
    ]));
    assert.deepEqual(sorted(shown(await get(agent, '/pynt?budget=250-500'))), sorted([
      'plantekummer-foraar', 'plantekummer-sommer', 'plantekummer-efteraar', 'grantraeer-i-krukker',
      'oplyst-rensdyr', 'julemand-180-cm', 'lysende-spoegelse', 'paaskehare-120-cm', 'kaempe-paaskeaeg',
    ]));
    const mellem = await get(agent, '/pynt?budget=500-1000');
    assert.deepEqual(sorted(shown(mellem)), ['juletrae-med-lys', 'lysbuer']);
    assert.equal(statusOf(mellem), '2 varer passer til: 500–1.000 kr.');
    // Ingen vare i demo-indholdet koster over 1.000 kr. – med en dyrere lysbue er den den eneste.
    assert.deepEqual(shown(await get(agent, '/pynt?budget=o1000')), []);
    db.run("UPDATE products SET price = 1250 WHERE slug = 'lysbuer'");
    const over = await get(agent, '/pynt?budget=o1000');
    assert.deepEqual(shown(over), ['lysbuer']);
    assert.equal(statusOf(over), '1 vare passer til: Over 1.000 kr.');
  });

  test('budgetrækken: »Alle« og de fire valg med beløb skrevet som på resten af siden', async () => {
    const { agent, db } = setup();
    // Det øverste valg vises kun, når en vare koster over 1.000 kr. (se »budget« nedenfor).
    db.run("UPDATE products SET price = 1250 WHERE slug = 'lysbuer'");
    const html = await get(agent, '/pynt');
    assert.deepEqual(labels(chips(html, 'budget')), ['Alle', 'Op til 250 kr.', '250–500 kr.', '500–1.000 kr.', 'Over 1.000 kr.']);
    assert.deepEqual(currentIn(html, 'budget'), ['Alle']);
    assert.equal(chip(html, 'budget', 'Op til 250 kr.').href, '/pynt?budget=u250');
    assert.equal(chip(html, 'budget', 'Over 1.000 kr.').href, '/pynt?budget=o1000');
  });

  test('gruppe: en vare er med, når mindst én af dens anledninger hører til gruppen', async () => {
    const { agent } = setup();
    assert.deepEqual(sorted(shown(await get(agent, '/pynt?gruppe=have'))), sorted([
      'plantekummer-sommer', 'blomsterguirlande', 'bordlys-led', 'lyskaede-20-m', 'lysbuer',
    ]));
    assert.deepEqual(sorted(shown(await get(agent, '/pynt?gruppe=erhverv'))), sorted([
      'plantekummer-foraar', 'doerkrans-foraar', 'plantekummer-sommer', 'blomsterguirlande', 'plantekummer-efteraar', 'doerkrans-efteraar',
      'grantraeer-i-krukker', 'julemand-180-cm', 'lysende-gaveaesker', 'julekrans-med-lys', 'juletrae-med-lys',
    ]));
    const hoejtider = shown(await get(agent, '/pynt?gruppe=hoejtider'));
    assert.equal(hoejtider.length, 18);
    // Lyskæden hører både til jul og have og sommer – og er med i begge grupper.
    assert.ok(hoejtider.includes('lyskaede-20-m'));
    for (const kunHave of ['plantekummer-sommer', 'blomsterguirlande', 'bordlys-led', 'lysbuer']) assert.ok(!hoejtider.includes(kunHave), kunHave);
  });

  test('grupperækken: »Alle« og de tre grupper i fast rækkefølge', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt');
    assert.deepEqual(labels(chips(html, 'gruppe')), ['Alle', 'Højtider', 'Butik og erhverv', 'Have og sommer']);
    assert.deepEqual(currentIn(html, 'gruppe'), ['Alle']);
    assert.equal(chip(html, 'gruppe', 'Højtider').href, '/pynt?gruppe=hoejtider');
    assert.equal(chips(html, 'anledning'), null, 'uden gruppe er der ingen række med anledninger');
  });

  test('anledning alene virker fortsat – og gruppen, den hører til, er markeret', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt?anledning=halloween');
    assert.deepEqual(sorted(shown(html)), sorted(['plantekummer-efteraar', 'doerkrans-efteraar', 'graeskarlygter', 'skelet-160-cm', 'lysende-spoegelse', 'spindelvaev-saet']));
    assert.deepEqual(currentIn(html, 'gruppe'), ['Højtider']);
    assert.deepEqual(currentIn(html, 'anledning'), ['Halloween']);
    assert.equal(statusOf(html), '6 varer passer til: Halloween');
    const paaske = await get(agent, '/pynt?anledning=paaske');
    assert.deepEqual(sorted(shown(paaske)), ['doerkrans-foraar', 'kaempe-paaskeaeg', 'paaskehare-120-cm', 'paasketrae', 'plantekummer-foraar']);
  });

  test('inde eller ude: placering=indendoers|udendoers – det, der kan stå begge steder, er med begge gange', async () => {
    const { agent } = setup();
    const inde = await get(agent, '/pynt?placering=indendoers');
    assert.deepEqual(sorted(shown(inde)), sorted([
      'blomsterguirlande', 'bordlys-led', 'julemand-180-cm', 'lysende-gaveaesker', 'juletrae-med-lys', 'graeskarlygter', 'skelet-160-cm',
      'spindelvaev-saet', 'paasketrae', 'lyskaede-20-m',
    ]));
    assert.equal(statusOf(inde), '10 varer passer til: Indendørs');
    const ude = shown(await get(agent, '/pynt?placering=udendoers'));
    assert.equal(ude.length, 19);
    for (const kunInde of ['juletrae-med-lys', 'spindelvaev-saet', 'paasketrae']) assert.ok(!ude.includes(kunInde), kunInde);
    for (const begge of ['blomsterguirlande', 'lyskaede-20-m', 'oplyst-rensdyr']) assert.ok(ude.includes(begge), begge);

    const html = await get(agent, '/pynt');
    assert.deepEqual(labels(chips(html, 'sted')), ['Alle', 'Indendørs', 'Udendørs']);
    assert.equal(chip(html, 'sted', 'Indendørs').href, '/pynt?placering=indendoers');
    assert.equal(chip(html, 'sted', 'Udendørs').href, '/pynt?placering=udendoers');
  });
});

// ---------- /pynt: kombinationer ----------

describe('/pynt – filtrene kombineret', () => {
  test('gruppe + budget + placering: kun det, der opfylder det hele', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt?gruppe=have&budget=u250&placering=udendoers');
    assert.deepEqual(sorted(shown(html)), ['blomsterguirlande', 'bordlys-led', 'lyskaede-20-m']);
    assert.equal(statusOf(html), '3 varer passer til: Op til 250 kr. · Have og sommer · Udendørs');
    assert.deepEqual(currentIn(html, 'budget'), ['Op til 250 kr.']);
    assert.deepEqual(currentIn(html, 'gruppe'), ['Have og sommer']);
    assert.deepEqual(currentIn(html, 'sted'), ['Udendørs']);
  });

  test('anledning + placering og anledning + budget', async () => {
    const { agent } = setup();
    assert.deepEqual(shown(await get(agent, '/pynt?anledning=paaske&placering=indendoers')), ['paasketrae']);
    assert.deepEqual(sorted(shown(await get(agent, '/pynt?anledning=jul&budget=250-500'))), ['grantraeer-i-krukker', 'julemand-180-cm', 'oplyst-rensdyr']);
    assert.deepEqual(sorted(shown(await get(agent, '/pynt?gruppe=erhverv&placering=indendoers&budget=u250'))), ['blomsterguirlande', 'lysende-gaveaesker']);
  });

  test('hver chip fører til sit valg sammen med de øvrige valg – og rækkefølgen i adressen er fast', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt?gruppe=hoejtider&placering=udendoers');
    assert.equal(chip(html, 'budget', 'Op til 250 kr.').href, '/pynt?budget=u250&gruppe=hoejtider&placering=udendoers');
    assert.equal(chip(html, 'gruppe', 'Butik og erhverv').href, '/pynt?gruppe=erhverv&placering=udendoers');
    assert.equal(chip(html, 'gruppe', 'Alle').href, '/pynt?placering=udendoers');
    assert.equal(chip(html, 'anledning', 'Jul').href, '/pynt?anledning=jul&placering=udendoers');
    assert.equal(chip(html, 'sted', 'Indendørs').href, '/pynt?gruppe=hoejtider&placering=indendoers');
    assert.equal(chip(html, 'sted', 'Alle').href, '/pynt?gruppe=hoejtider');
    // Alle filtrenes links er almindelige GET-adresser på listen selv – de virker uden JavaScript.
    for (const row of ['budget', 'gruppe', 'anledning', 'sted']) {
      for (const c of chips(html, row)) assert.match(c.href, /^\/pynt(\?[a-z0-9=&%-]+)?$/, `${row}: ${c.href}`);
    }
  });

  test('filtrenes links ender på #filtre, så man lander ved filtrene efter et valg – og ankeret findes', async () => {
    const { agent } = setup();
    for (const url of ['/pynt?gruppe=hoejtider&placering=udendoers', '/opsaetninger?anledning=jul&budget=u1000']) {
      const html = await get(agent, url);
      assert.equal((html.match(/\sid="filtre"/g) || []).length, 1, url);
      for (const row of ['budget', 'gruppe', 'anledning', 'sted']) {
        for (const c of chips(html, row)) assert.ok(c.raw.endsWith('#filtre'), `${url} ${row}: ${c.raw}`);
      }
      const nulstil = links(resultsOf(html)).find((l) => l.text === 'Nulstil filtre');
      assert.ok(nulstil.raw.endsWith('#filtre'));
    }
    const tom = links(resultsOf(await get(agent, '/opsaetninger?gruppe=have&budget=1000-2500&sted=ude')));
    for (const l of tom.filter((x) => x.text.startsWith('Fjern »') || x.text === 'Nulstil filtre')) assert.ok(l.raw.endsWith('#filtre'), l.raw);
    // Andre links på siden har ikke ankeret.
    assert.ok(!tom.find((l) => l.text === 'Spørg os').raw.includes('#'));
    // På brede skærme bliver siden stående øverst: ankeret har en margen på hele vinduets højde.
    assert.match(read('public/css/find.css'), /@media \(min-width: 700\.02px\) \{\s*#filtre \{ scroll-margin-top: 100vh; \}/);
  });

  test('en valgt chip er markeret med aria-current og kan slås fra igen', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt?budget=u250&anledning=jul&placering=udendoers');
    const budget = chip(html, 'budget', 'Op til 250 kr.');
    assert.equal(budget.current, true);
    assert.equal(budget.href, '/pynt?anledning=jul&placering=udendoers');
    assert.match(budget.hidden, /valgt/i);
    const gruppe = chip(html, 'gruppe', 'Højtider');
    assert.equal(gruppe.current, true);
    assert.equal(gruppe.href, '/pynt?budget=u250&placering=udendoers');
    const jul = chip(html, 'anledning', 'Jul');
    assert.equal(jul.current, true);
    assert.equal(jul.href, '/pynt?budget=u250&gruppe=hoejtider&placering=udendoers', 'uden anledningen står gruppen tilbage');
    const sted = chip(html, 'sted', 'Udendørs');
    assert.equal(sted.current, true);
    assert.equal(sted.href, '/pynt?budget=u250&anledning=jul');
    // Der er præcis én markeret chip i hver række, og »Alle« er ikke markeret, når der er valgt noget.
    for (const row of ['budget', 'gruppe', 'anledning', 'sted']) assert.equal(currentIn(html, row).length, 1, row);
    // Adressen fra en slået-fra chip giver faktisk listen uden det filter.
    assert.equal(statusOf(await get(agent, budget.href)), `${shown(await get(agent, '/pynt?anledning=jul&placering=udendoers')).length} varer passer til: Jul · Udendørs`);
  });

  test('»Nulstil filtre« står ved antallet, når der er valgt noget – og ikke ellers', async () => {
    const { agent } = setup();
    const med = resultsOf(await get(agent, '/pynt?budget=u250'));
    assert.ok(links(med).some((l) => l.href === '/pynt' && l.text === 'Nulstil filtre'));
    const uden = resultsOf(await get(agent, '/pynt'));
    assert.ok(!links(uden).some((l) => l.text === 'Nulstil filtre'));
  });
});

// ---------- Budget: grænser, skjulte valg og »Pris efter aftale« ----------

describe('budget', () => {
  test('grænserne: nedre grænse er ikke med, øvre er med (varer)', async () => {
    const { agent, db } = setup();
    db.run("UPDATE products SET price = 250 WHERE slug = 'paaskehare-120-cm'");
    db.run("UPDATE products SET price = 500 WHERE slug = 'juletrae-med-lys'");
    db.run("UPDATE products SET price = 1000 WHERE slug = 'lysbuer'");
    const u250 = shown(await get(agent, '/pynt?budget=u250'));
    const m250 = shown(await get(agent, '/pynt?budget=250-500'));
    const m500 = shown(await get(agent, '/pynt?budget=500-1000'));
    assert.ok(u250.includes('paaskehare-120-cm') && !m250.includes('paaskehare-120-cm'), '250 kr. hører til »Op til 250 kr.«');
    assert.ok(m250.includes('juletrae-med-lys') && !m500.includes('juletrae-med-lys'), '500 kr. hører til »250–500 kr.«');
    assert.ok(m500.includes('lysbuer'), '1.000 kr. hører til »500–1.000 kr.«');
    // Nu koster intet over 1.000 kr.: valget vises ikke, og adressen giver ingen resultater.
    const html = await get(agent, '/pynt');
    assert.deepEqual(labels(chips(html, 'budget')), ['Alle', 'Op til 250 kr.', '250–500 kr.', '500–1.000 kr.']);
    assert.deepEqual(shown(await get(agent, '/pynt?budget=o1000')), []);
  });

  test('grænserne: 1.000 kr. hører til »Op til 1.000 kr.«, og 2.500 kr. til »1.000–2.500 kr.« (pakker)', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET price = 1000 WHERE slug = 'cafe-indgang-foraar'");
    db.run("UPDATE packages SET price = 2500 WHERE slug = 'julehuset'");
    db.run("UPDATE packages SET price = 1001 WHERE slug = 'firmaets-indgang'");
    const u1000 = shown(await get(agent, '/opsaetninger?budget=u1000'));
    const mellem = shown(await get(agent, '/opsaetninger?budget=1000-2500'));
    assert.ok(u1000.includes('cafe-indgang-foraar') && !mellem.includes('cafe-indgang-foraar'));
    assert.ok(mellem.includes('julehuset'));
    assert.ok(mellem.includes('firmaets-indgang') && !u1000.includes('firmaets-indgang'));
    assert.deepEqual(shown(await get(agent, '/opsaetninger?budget=o2500')), []);
    db.run("UPDATE packages SET price = 2501 WHERE slug = 'julehuset'");
    assert.deepEqual(shown(await get(agent, '/opsaetninger?budget=o2500')), ['julehuset']);
    assert.ok(!shown(await get(agent, '/opsaetninger?budget=1000-2500')).includes('julehuset'));
  });

  test('et budgetvalg, der ikke ville give resultater med de øvrige valg, vises ikke', async () => {
    const { agent } = setup();
    // Påskepynten koster 145–395 kr.
    const paaske = await get(agent, '/pynt?anledning=paaske');
    assert.deepEqual(labels(chips(paaske, 'budget')), ['Alle', 'Op til 250 kr.', '250–500 kr.']);
    // Indendørs påskepynt er kun påsketræet til 165 kr.
    assert.deepEqual(labels(chips(await get(agent, '/pynt?anledning=paaske&placering=indendoers'), 'budget')), ['Alle', 'Op til 250 kr.']);
    // Ingen pakke i demo-indholdet koster over 2.500 kr.
    const pakker = await get(agent, '/opsaetninger');
    assert.deepEqual(labels(chips(pakker, 'budget')), ['Alle', 'Op til 1.000 kr.', '1.000–2.500 kr.']);
    // Erhvervspakkerne koster alle under 1.000 kr.
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?gruppe=erhverv'), 'budget')), ['Alle', 'Op til 1.000 kr.']);
    // Højtidspakkerne ligger i begge intervaller: »Jul i forhaven« koster over 1.000 kr., de andre under.
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?gruppe=hoejtider'), 'budget')), ['Alle', 'Op til 1.000 kr.', '1.000–2.500 kr.']);
    // De to pakker til halloween koster begge under 1.000 kr.
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?anledning=halloween'), 'budget')), ['Alle', 'Op til 1.000 kr.']);
  });

  test('det valgte budget står der altid, så det kan slås fra – også når det ikke giver noget', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt?anledning=paaske&budget=o1000');
    assert.deepEqual(shown(html), []);
    assert.deepEqual(labels(chips(html, 'budget')), ['Alle', 'Op til 250 kr.', '250–500 kr.', 'Over 1.000 kr.']);
    assert.deepEqual(currentIn(html, 'budget'), ['Over 1.000 kr.']);
    assert.equal(chip(html, 'budget', 'Over 1.000 kr.').href, '/pynt?anledning=paaske');
  });

  test('en vare med »Pris efter aftale« vises kun uden budgetfilter', async () => {
    const { agent, db } = setup();
    opsaetningAfPynt(db);
    const alle = await get(agent, '/pynt?gruppe=erhverv');
    assert.ok(shown(alle).includes('opsaetning-af-pynt'));
    const card = cardFor(alle, 'opsaetning-af-pynt');
    assert.match(card, /Pris efter aftale/);
    assert.doesNotMatch(card, /price-note|inkl\. moms/);
    for (const budget of ['u250', '250-500', '500-1000', 'o1000']) {
      assert.ok(!shown(await get(agent, `/pynt?budget=${budget}`)).includes('opsaetning-af-pynt'), budget);
      assert.ok(!shown(await get(agent, `/pynt?gruppe=erhverv&budget=${budget}`)).includes('opsaetning-af-pynt'), budget);
    }
  });

  test('en pakke med »Pris efter aftale« vises kun uden budgetfilter', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET price = 0 WHERE slug = 'paaskehaven'");
    const alle = await get(agent, '/opsaetninger');
    assert.ok(shown(alle).includes('paaskehaven'));
    assert.match(cardFor(alle, 'paaskehaven'), /Pris efter aftale/);
    assert.doesNotMatch(cardFor(alle, 'paaskehaven'), /price-note|inkl\. moms/);
    for (const budget of ['u1000', '1000-2500', 'o2500']) assert.ok(!shown(await get(agent, `/opsaetninger?budget=${budget}`)).includes('paaskehaven'), budget);
    // Påskepakken er den eneste pakke til påske: med den uden pris er der intet budgetvalg at tilbyde.
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?anledning=paaske'), 'budget')), ['Alle']);
  });
});

// ---------- Gruppe og anledning ----------

describe('gruppe og anledning', () => {
  test('en gruppe med flere anledninger får en række med dem – en gruppe med én gør ikke', async () => {
    const { agent } = setup();
    const hoejtider = await get(agent, '/pynt?gruppe=hoejtider');
    assert.deepEqual(labels(chips(hoejtider, 'anledning')), ['Påske', 'Halloween', 'Jul']);
    assert.deepEqual(currentIn(hoejtider, 'anledning'), []);
    assert.equal(chip(hoejtider, 'anledning', 'Halloween').href, '/pynt?anledning=halloween');
    const pakker = await get(agent, '/opsaetninger?gruppe=hoejtider');
    assert.deepEqual(labels(chips(pakker, 'anledning')), labels(chips(hoejtider, 'anledning')));
    assert.equal(chip(pakker, 'anledning', 'Påske').href, '/opsaetninger?anledning=paaske');
    for (const g of ['erhverv', 'have']) {
      assert.equal(chips(await get(agent, `/pynt?gruppe=${g}`), 'anledning'), null, g);
      assert.equal(chips(await get(agent, `/opsaetninger?gruppe=${g}`), 'anledning'), null, g);
    }
  });

  test('rækken med anledninger følger det, der er aktivt i admin', async () => {
    const { agent, db } = setup();
    db.run("UPDATE occasions SET active = 0 WHERE slug = 'halloween'");
    assert.deepEqual(labels(chips(await get(agent, '/pynt?gruppe=hoejtider'), 'anledning')), ['Påske', 'Jul']);
    db.run("UPDATE occasions SET active = 0 WHERE slug = 'paaske'");
    assert.equal(chips(await get(agent, '/pynt?gruppe=hoejtider'), 'anledning'), null, 'én anledning tilbage: ingen række');
    // En skjult anledning er ikke et filter.
    assert.equal(shown(await get(agent, '/pynt?anledning=halloween')).length, ALLE_VARER);
  });

  test('en anledning, der ikke hører til den valgte gruppe, er ikke et filter', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger?gruppe=have&anledning=jul');
    assert.deepEqual(sorted(shown(html)), ['cafe-indgang-sommer', 'sommerfest-lille-have']);
    assert.deepEqual(currentIn(html, 'gruppe'), ['Have og sommer']);
    assert.equal(h1Of(html), 'Pakker til have og sommer');
    // Hører den til gruppen, gælder anledningen.
    const jul = await get(agent, '/opsaetninger?gruppe=hoejtider&anledning=jul');
    assert.deepEqual(sorted(shown(jul)), ['cafe-indgang-jul', 'firmaets-indgang', 'julehuset']);
    assert.deepEqual(currentIn(jul, 'anledning'), ['Jul']);
  });

  test('en anledning uden gruppe (oprettet i admin) kan stadig vælges med adressen – og slås fra igen', async () => {
    const { agent, db } = setup();
    db.run("INSERT INTO occasions (slug, name, intro, sort, active) VALUES ('nytaar', 'Nytår', 'Glimmer og lys til årets sidste aften.', 20, 1)");
    const id = db.get("SELECT id FROM occasions WHERE slug = 'nytaar'").id;
    db.run('INSERT INTO product_occasions (product_id, occasion_id) SELECT id, :id FROM products WHERE slug = :slug', { id, slug: 'lyskaede-20-m' });
    const html = await get(agent, '/pynt?anledning=nytaar');
    assert.deepEqual(shown(html), ['lyskaede-20-m']);
    assert.equal(h1Of(html), 'Pynt til nytår');
    // Ingen gruppe er valgt – og »Alle« er det heller ikke, for der er jo valgt en anledning.
    assert.deepEqual(currentIn(html, 'gruppe'), []);
    assert.equal(chip(html, 'gruppe', 'Alle').href, '/pynt');
    assert.deepEqual(chips(html, 'anledning').map((c) => [c.label, c.current, c.href]), [['Nytår', true, '/pynt']]);
    assert.equal(metaOf(html), 'Glimmer og lys til årets sidste aften.');
  });

  test('titel, overskrift og metabeskrivelse følger gruppen og anledningen (varer)', async () => {
    const { agent } = setup();
    const gruppe = await get(agent, '/pynt?gruppe=hoejtider');
    assert.equal(h1Of(gruppe), 'Pynt til højtider');
    assert.equal(titleOf(gruppe), 'Pynt til højtider – lej enkeltvis – Pyntvognen');
    assert.match(metaOf(gruppe), /højtider/);
    const jul = await get(agent, '/pynt?anledning=jul');
    assert.equal(h1Of(jul), 'Pynt til jul');
    assert.equal(titleOf(jul), 'Pynt til jul – lej enkeltvis – Pyntvognen');
    assert.equal(metaOf(jul), 'Oplyste rensdyr, julemænd i fuld størrelse og lyskæder, der får huset til at stråle hele december.');
    assert.match(textOf(cut(mainOf(jul), '<header class="page-head"', '</header>')), /Oplyste rensdyr, julemænd i fuld størrelse/);
    const erhverv = await get(agent, '/pynt?gruppe=erhverv');
    assert.equal(h1Of(erhverv), 'Pynt til butik og erhverv');
    // De øvrige valg står i titlen, så to filtrerede sider ikke hedder det samme.
    assert.equal(titleOf(await get(agent, '/pynt?budget=u250&gruppe=erhverv&placering=indendoers')), 'Pynt til butik og erhverv – lej enkeltvis · Op til 250 kr. · Indendørs – Pyntvognen');
    assert.notEqual(metaOf(gruppe), metaOf(await get(agent, '/pynt')));
  });

  test('titel, overskrift og metabeskrivelse følger gruppen og anledningen (pakker)', async () => {
    const { agent } = setup();
    const alle = await get(agent, '/opsaetninger');
    assert.equal(h1Of(alle), 'Pakker');
    assert.equal(titleOf(alle), 'Pakker – færdige opsætninger – Pyntvognen');
    const gruppe = await get(agent, '/opsaetninger?gruppe=have');
    assert.equal(h1Of(gruppe), 'Pakker til have og sommer');
    assert.equal(titleOf(gruppe), 'Pakker til have og sommer – Pyntvognen');
    assert.match(metaOf(gruppe), /have og sommer/);
    const konf = await get(agent, '/opsaetninger?anledning=halloween');
    assert.equal(h1Of(konf), 'Pakker til halloween');
    assert.equal(titleOf(konf), 'Pakker til halloween – Pyntvognen');
    assert.match(metaOf(konf), /halloween/i);
    assert.notEqual(metaOf(konf), metaOf(alle));
    assert.equal(titleOf(await get(agent, '/opsaetninger?budget=u1000&sted=ude')), 'Pakker – færdige opsætninger · Op til 1.000 kr. · Udendørs – Pyntvognen');
    // Hver side har stadig præcis én h1.
    for (const html of [alle, gruppe, konf]) assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  });
});

// ---------- /opsaetninger: hvert filter for sig og kombineret ----------

describe('/opsaetninger – filtrene for sig og kombineret', () => {
  test('uden filtre vises alle pakker i den faste rækkefølge', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger');
    assert.deepEqual(shown(html), ALLE_PAKKER);
    assert.equal(statusOf(html), '9 pakker');
    assert.equal(noindex(html), false);
  });

  test('budget: tre intervaller på grundprisen', async () => {
    const { agent } = setup();
    const u1000 = await get(agent, '/opsaetninger?budget=u1000');
    assert.deepEqual(sorted(shown(u1000)), sorted([
      'cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul',
      'sommerfest-lille-have', 'firmaets-indgang', 'uhyggelig-indkoersel', 'paaskehaven',
    ]));
    assert.equal(statusOf(u1000), '8 pakker passer til: Op til 1.000 kr.');
    assert.deepEqual(sorted(shown(await get(agent, '/opsaetninger?budget=1000-2500'))), ['julehuset']);
    assert.equal(chip(u1000, 'budget', '1.000–2.500 kr.').href, '/opsaetninger?budget=1000-2500');
  });

  test('gruppe: alle pakkens anledninger tæller – ikke kun den primære', async () => {
    const { agent } = setup();
    assert.deepEqual(sorted(shown(await get(agent, '/opsaetninger?gruppe=hoejtider'))), sorted([
      'cafe-indgang-efteraar', 'cafe-indgang-jul', 'julehuset', 'firmaets-indgang', 'uhyggelig-indkoersel', 'paaskehaven',
    ]));
    assert.deepEqual(sorted(shown(await get(agent, '/opsaetninger?gruppe=erhverv'))), sorted([
      'cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul', 'firmaets-indgang',
    ]));
    // Caféens sommerindgang hører primært til erhverv, men er også med under have og sommer.
    assert.deepEqual(sorted(shown(await get(agent, '/opsaetninger?gruppe=have'))), ['cafe-indgang-sommer', 'sommerfest-lille-have']);
  });

  test('anledning: også pakker, der har anledningen som den anden (afsnit 15)', async () => {
    const { agent } = setup();
    const jul = await get(agent, '/opsaetninger?anledning=jul');
    assert.deepEqual(sorted(shown(jul)), ['cafe-indgang-jul', 'firmaets-indgang', 'julehuset']);
    assert.deepEqual(currentIn(jul, 'gruppe'), ['Højtider']);
    assert.deepEqual(currentIn(jul, 'anledning'), ['Jul']);
    assert.deepEqual(sorted(shown(await get(agent, '/opsaetninger?anledning=sommer'))), ['cafe-indgang-sommer', 'sommerfest-lille-have']);
    assert.deepEqual(sorted(shown(await get(agent, '/opsaetninger?anledning=halloween'))), ['cafe-indgang-efteraar', 'uhyggelig-indkoersel']);
  });

  test('sted=inde: alle dele kan stå inde. sted=ude: alle dele kan stå ude', async () => {
    const { agent } = setup();
    const inde = await get(agent, '/opsaetninger?sted=inde');
    // Kun sommerlyset har lutter dele, der kan stå inde – de andre pakker har mindst én del, der kun kan stå ude.
    assert.deepEqual(shown(inde), ['sommerfest-lille-have']);
    assert.equal(statusOf(inde), '1 pakke passer til: Indendørs');
    // Alle pakkerne i demo-indholdet kan stå ude.
    const ude = await get(agent, '/opsaetninger?sted=ude');
    assert.deepEqual(sorted(shown(ude)), sorted(ALLE_PAKKER));
    assert.equal(statusOf(ude), '9 pakker passer til: Udendørs');
    assert.deepEqual(labels(chips(inde, 'sted')), ['Alle', 'Indendørs', 'Udendørs']);
    assert.deepEqual(currentIn(inde, 'sted'), ['Indendørs']);
    assert.equal(chip(inde, 'sted', 'Udendørs').href, '/opsaetninger?sted=ude');
    assert.equal(chip(inde, 'sted', 'Indendørs').href, '/opsaetninger', 'det valgte sted kan slås fra');
  });

  test('en pakke passer kun til stedet, så længe alle dele gør', async () => {
    const { agent, db } = setup();
    // LED-bordlysene er med i »Sommerlys i en lille have«. Kan de kun stå inde, kan pakken ikke længere stå ude.
    db.run("UPDATE products SET placement = 'indendoers' WHERE slug = 'bordlys-led'");
    assert.ok(!shown(await get(agent, '/opsaetninger?sted=ude')).includes('sommerfest-lille-have'));
    assert.ok(shown(await get(agent, '/opsaetninger?sted=inde')).includes('sommerfest-lille-have'));
    // Og kan lyskæden kun stå ude, passer pakken til ingen af stederne.
    db.run("UPDATE products SET placement = 'udendoers' WHERE slug = 'lyskaede-20-m'");
    assert.ok(!shown(await get(agent, '/opsaetninger?sted=inde')).includes('sommerfest-lille-have'));
    assert.ok(!shown(await get(agent, '/opsaetninger?sted=ude')).includes('sommerfest-lille-have'));
  });

  test('gruppe + sted + budget: kun det, der opfylder det hele', async () => {
    const { agent } = setup();
    assert.deepEqual(shown(await get(agent, '/opsaetninger?gruppe=have&sted=inde')), ['sommerfest-lille-have']);
    assert.deepEqual(shown(await get(agent, '/opsaetninger?gruppe=hoejtider&budget=1000-2500')), ['julehuset']);
    assert.deepEqual(shown(await get(agent, '/opsaetninger?gruppe=hoejtider&budget=1000-2500&sted=ude')), ['julehuset']);
    assert.deepEqual(shown(await get(agent, '/opsaetninger?gruppe=hoejtider&budget=1000-2500&sted=inde')), []);
    assert.deepEqual(shown(await get(agent, '/opsaetninger?budget=1000-2500&sted=ude')), ['julehuset']);
    assert.deepEqual(shown(await get(agent, '/opsaetninger?anledning=jul&budget=u1000&sted=ude')).sort(), ['cafe-indgang-jul', 'firmaets-indgang']);
    const html = await get(agent, '/opsaetninger?gruppe=have&sted=inde&budget=u1000');
    assert.deepEqual(shown(html), ['sommerfest-lille-have']);
    assert.equal(statusOf(html), '1 pakke passer til: Op til 1.000 kr. · Have og sommer · Indendørs');
    assert.equal(chip(html, 'gruppe', 'Højtider').href, '/opsaetninger?budget=u1000&gruppe=hoejtider&sted=inde');
    assert.equal(chip(html, 'budget', 'Alle').href, '/opsaetninger?gruppe=have&sted=inde');
  });

  test('budgetvalgene regnes med stedet: udendørs er der noget i begge intervaller, indendørs kun i det ene', async () => {
    const { agent } = setup();
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?sted=ude'), 'budget')), ['Alle', 'Op til 1.000 kr.', '1.000–2.500 kr.']);
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?sted=inde'), 'budget')), ['Alle', 'Op til 1.000 kr.']);
    // Med gruppen regnes der også: højtidspakkerne udendørs findes i begge intervaller, havepakkerne kun i det ene.
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?gruppe=hoejtider&sted=ude'), 'budget')), ['Alle', 'Op til 1.000 kr.', '1.000–2.500 kr.']);
    assert.deepEqual(labels(chips(await get(agent, '/opsaetninger?gruppe=have&sted=ude'), 'budget')), ['Alle', 'Op til 1.000 kr.']);
  });

  test('skjulte pakker og varer er aldrig med', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'julehuset'");
    db.run("UPDATE products SET active = 0 WHERE slug = 'oplyst-rensdyr'");
    assert.ok(!shown(await get(agent, '/opsaetninger?anledning=jul')).includes('julehuset'));
    assert.equal(statusOf(await get(agent, '/opsaetninger')), '8 pakker');
    assert.ok(!shown(await get(agent, '/pynt?anledning=jul')).includes('oplyst-rensdyr'));
    assert.equal(statusOf(await get(agent, '/pynt')), '21 varer');
  });
});

// ---------- Ingen resultater ----------

describe('ingen resultater', () => {
  test('pakker: siden siger hvorfor og giver tre veje videre', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger?gruppe=have&budget=1000-2500&sted=ude');
    assert.deepEqual(shown(html), []);
    const results = resultsOf(html);
    assert.equal(statusOf(html), 'Ingen pakker passer til: 1.000–2.500 kr. · Have og sommer · Udendørs');
    assert.match(results, /<h2[^>]*>Ingen pakker passer til alle dine valg<\/h2>/);
    const text = textOf(results);
    assert.match(text, /Du har valgt 1\.000–2\.500 kr\., Have og sommer og Udendørs/);
    const all = links(results);
    assert.ok(all.some((l) => l.href === '/opsaetninger' && l.text === 'Nulstil filtre'), '»Nulstil filtre« mangler');
    assert.ok(all.some((l) => l.href === '/tilbud' && l.text === 'Få et tilbud'), 'link til tilbudsformularen mangler');
    assert.ok(all.some((l) => l.href === '/kontakt' && l.text === 'Spørg os'), '»Spørg os« mangler');
    // Hvilket valg står i vejen? Hvert valg kan fjernes for sig – med antallet, det giver.
    assert.ok(all.some((l) => l.href === '/opsaetninger?gruppe=have&sted=ude' && l.text === 'Fjern »1.000–2.500 kr.«'));
    assert.ok(all.some((l) => l.href === '/opsaetninger?budget=1000-2500&sted=ude' && l.text === 'Fjern »Have og sommer«'));
    assert.match(text, /Fjern »1\.000–2\.500 kr\.« – så er der 2 pakker/);
    assert.match(text, /Fjern »Have og sommer« – så er der 1 pakke\b/);
    // Uden »Udendørs« er der stadig ingen havepakke til 1.000–2.500 kr. – det valg hjælper ikke og nævnes ikke.
    assert.ok(!all.some((l) => l.text === 'Fjern »Udendørs«'));
    // Der er ingen sammenligning uden pakker, og siden skal ikke i søgemaskinerne.
    assert.doesNotMatch(results, /name="p"/);
    assert.equal(noindex(html), true);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  });

  test('varer: samme hjælp på /pynt', async () => {
    const { agent } = setup();
    const html = await get(agent, '/pynt?anledning=paaske&placering=indendoers&budget=250-500');
    assert.deepEqual(shown(html), []);
    assert.equal(statusOf(html), 'Ingen varer passer til: 250–500 kr. · Påske · Indendørs');
    const results = resultsOf(html);
    assert.match(results, /<h2[^>]*>Ingen varer passer til alle dine valg<\/h2>/);
    const all = links(results);
    assert.ok(all.some((l) => l.href === '/pynt' && l.text === 'Nulstil filtre'));
    assert.ok(all.some((l) => l.href === '/tilbud' && l.text === 'Få et tilbud'));
    assert.ok(all.some((l) => l.href === '/kontakt' && l.text === 'Spørg os'));
    assert.ok(all.some((l) => l.href === '/pynt?anledning=paaske&placering=indendoers' && l.text === 'Fjern »250–500 kr.«'));
    assert.match(textOf(results), /Fjern »250–500 kr\.« – så er der 1 vare\b/);
    assert.match(textOf(results), /Fjern »Indendørs« – så er der 3 varer/);
    // At fjerne »Påske« hjælper også: der er indendørs pynt til 250–500 kr. til andre anledninger.
    assert.match(textOf(results), /Fjern »Påske« – så er der \d+ varer?/);
    assert.equal(noindex(html), true);
  });

  test('ét valg uden resultater: forklaringen nævner valget, og der er ikke noget enkelt valg at fjerne', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger?budget=o2500');
    assert.equal(statusOf(html), 'Ingen pakker passer til: Over 2.500 kr.');
    const results = resultsOf(html);
    assert.match(textOf(results), /Du har valgt Over 2\.500 kr\./);
    assert.ok(!links(results).some((l) => l.text.startsWith('Fjern »')));
    assert.ok(links(results).some((l) => l.href === '/opsaetninger' && l.text === 'Nulstil filtre'));
  });

  test('et tomt sortiment: siden svarer stadig pænt – uden filtre at nulstille', async () => {
    const { agent, db } = setup();
    db.run('UPDATE packages SET active = 0');
    const html = await get(agent, '/opsaetninger');
    assert.deepEqual(shown(html), []);
    assert.equal(statusOf(html), 'Ingen pakker');
    const results = resultsOf(html);
    assert.ok(!links(results).some((l) => l.text === 'Nulstil filtre'));
    assert.ok(links(results).some((l) => l.href === '/kontakt' && l.text === 'Spørg os'));
    assert.ok(links(results).some((l) => l.href === '/pynt'), 'link til at leje enkeltvis');
  });
});

// ---------- Ukendte og fjendtlige værdier ----------

describe('ukendte og fjendtlige værdier i adressen', () => {
  const FARLIGT = ['alert(1)', '<script>', 'onerror', 'javascript:', 'constructor', '__proto__', 'hasOwnProperty', 'findes-ikke', 'x-ukendt'];

  test('/pynt: værdien er ikke et filter, giver ingen fejl og står ingen steder på siden', async () => {
    const { agent } = setup();
    const urls = [
      '/pynt?gruppe=constructor',
      '/pynt?gruppe=__proto__',
      '/pynt?gruppe=findes-ikke',
      '/pynt?budget=hasOwnProperty',
      '/pynt?budget=x-ukendt',
      '/pynt?anledning=constructor',
      '/pynt?anledning=findes-ikke',
      '/pynt?placering=constructor',
      '/pynt?placering=begge',
      '/pynt?gruppe=hoejtider&gruppe=have',
      '/pynt?gruppe[]=hoejtider',
      '/pynt?gruppe[slug]=hoejtider',
      '/pynt?budget=u250&budget=o1000',
      '/pynt?budget[key]=u250',
      '/pynt?anledning=jul&anledning=paaske',
      '/pynt?anledning[]=jul',
      '/pynt?placering=indendoers&placering=udendoers',
      '/pynt?__proto__=x&constructor=y&x-ukendt=z',
      `/pynt?anledning=${encodeURIComponent('<script>alert(1)</script>')}`,
      `/pynt?gruppe=${encodeURIComponent('"><img src=x onerror=alert(1)>')}`,
      `/pynt?budget=${encodeURIComponent('javascript:alert(1)')}`,
      `/pynt?placering=${encodeURIComponent("' onerror='alert(1)")}`,
      '/pynt?gruppe=%00&budget=%FF&anledning=%E0%A4%A',
    ];
    for (const url of urls) {
      const res = await agent.get(url);
      assert.equal(res.status, 200, url);
      assert.equal(shown(res.text).length, ALLE_VARER, url);
      assert.equal(statusOf(res.text), '22 varer', url);
      assert.equal(h1Of(res.text), 'Lej enkeltvis', url);
      for (const bad of FARLIGT) assert.ok(!res.text.includes(bad), `${url}: »${bad}« står på siden`);
      for (const row of ['budget', 'gruppe', 'sted']) assert.deepEqual(currentIn(res.text, row), ['Alle'], `${url}: ${row}`);
    }
  });

  test('/opsaetninger: det samme', async () => {
    const { agent } = setup();
    const urls = [
      '/opsaetninger?sted=constructor',
      '/opsaetninger?sted=__proto__',
      '/opsaetninger?sted=begge',
      '/opsaetninger?sted=inde&sted=ude',
      '/opsaetninger?sted[]=inde',
      '/opsaetninger?gruppe=constructor&budget=constructor&anledning=constructor',
      '/opsaetninger?budget=u250',
      '/opsaetninger?budget=u1000&budget=1000-2500',
      '/opsaetninger?placering=indendoers',
      `/opsaetninger?sted=${encodeURIComponent('<script>alert(1)</script>')}`,
      `/opsaetninger?anledning=${encodeURIComponent('jul"><script>alert(1)</script>')}`,
    ];
    for (const url of urls) {
      const res = await agent.get(url);
      assert.equal(res.status, 200, url);
      assert.deepEqual(shown(res.text), ALLE_PAKKER, url);
      assert.equal(statusOf(res.text), '9 pakker', url);
      assert.equal(h1Of(res.text), 'Pakker', url);
      for (const bad of FARLIGT) assert.ok(!res.text.includes(bad), `${url}: »${bad}« står på siden`);
    }
  });

  test('et gyldigt valg gælder stadig, når et andet er ukendt', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger?gruppe=have&budget=constructor&sted=findes-ikke');
    assert.deepEqual(sorted(shown(html)), ['cafe-indgang-sommer', 'sommerfest-lille-have']);
    assert.equal(statusOf(html), '2 pakker passer til: Have og sommer');
    for (const c of [...chips(html, 'budget'), ...chips(html, 'gruppe'), ...chips(html, 'sted')]) assert.doesNotMatch(c.href, /constructor|findes-ikke/);
  });
});

// ---------- Søgemaskiner ----------

describe('filtrerede sider og søgemaskinerne', () => {
  const canonical = (res) => res.headers.link;

  test('med mere end ét valg er siden noindex – med ét valg eller ingen er den ikke', async () => {
    const { agent } = setup();
    for (const url of ['/pynt', '/pynt?gruppe=have', '/pynt?anledning=jul', '/pynt?budget=u250', '/pynt?placering=udendoers',
      '/opsaetninger', '/opsaetninger?gruppe=erhverv', '/opsaetninger?anledning=halloween', '/opsaetninger?budget=u1000', '/opsaetninger?sted=inde']) {
      assert.equal(noindex(await get(agent, url)), false, url);
    }
    for (const url of ['/pynt?gruppe=have&budget=u250', '/pynt?anledning=jul&placering=udendoers', '/pynt?budget=u250&placering=udendoers',
      '/opsaetninger?gruppe=have&sted=inde', '/opsaetninger?budget=u1000&sted=ude', '/opsaetninger?anledning=jul&budget=u1000&sted=ude']) {
      assert.equal(noindex(await get(agent, url)), true, url);
    }
    // Gruppe og anledning er ét valg: anledningen.
    assert.equal(noindex(await get(agent, '/opsaetninger?gruppe=hoejtider&anledning=jul')), false);
  });

  test('sider, der må indekseres, peger på deres egen rene adresse (Link: rel="canonical")', async () => {
    const { agent } = setup();
    assert.equal(canonical(await agent.get('/pynt')), '</pynt>; rel="canonical"');
    assert.equal(canonical(await agent.get('/pynt?x-ukendt=1&gruppe=constructor')), '</pynt>; rel="canonical"');
    assert.equal(canonical(await agent.get('/pynt?anledning=jul')), '</pynt?anledning=jul>; rel="canonical"');
    assert.equal(canonical(await agent.get('/opsaetninger?utm_source=x')), '</opsaetninger>; rel="canonical"');
    assert.equal(canonical(await agent.get('/opsaetninger?gruppe=hoejtider&anledning=jul')), '</opsaetninger?anledning=jul>; rel="canonical"');
    assert.equal(canonical(await agent.get('/opsaetninger?gruppe=have')), '</opsaetninger?gruppe=have>; rel="canonical"');
    // Sider med noindex har ingen.
    assert.equal(canonical(await agent.get('/opsaetninger?gruppe=have&sted=inde')), undefined);
  });
});

// ---------- Listernes opbygning ----------

describe('listernes opbygning', () => {
  test('hver pris på kortene står med sin lejeperiode – også »Lejeperiode efter aftale«, når pakken eller varen har 0 dage', async () => {
    const { agent, db } = setup();
    opsaetningAfPynt(db);
    // Kortets pris: beløbet og perioden lige efter det.
    const prisPaa = (html, href) => {
      const kort = html.split('<article').find((a) => a.includes(`href="${href}"`));
      assert.ok(kort, href);
      return textOf(cut(kort, '<p class="price">', '</p>'));
    };
    const pakker = mainOf(await get(agent, '/opsaetninger'));
    assert.equal(prisPaa(pakker, '/opsaetninger/cafe-indgang-foraar'), '475 kr. Lejeperiode efter aftale');
    assert.equal(prisPaa(pakker, '/opsaetninger/sommerfest-lille-have'), '325 kr. for op til 7 dage');
    assert.equal(prisPaa(pakker, '/opsaetninger/julehuset'), '1.095 kr. for op til 30 dage');
    const pynt = mainOf(await get(agent, '/pynt'));
    assert.equal(prisPaa(pynt, '/pynt/plantekummer-foraar'), '395 kr. Lejeperiode efter aftale');
    assert.equal(prisPaa(pynt, '/pynt/opsaetning-af-pynt'), 'Pris efter aftale');
    // Pakkerne under en vare (»Se den i en færdig opsætning«) bruger det samme kort.
    const vare = await get(agent, '/pynt/plantekummer-foraar');
    assert.ok(vare.includes('475 kr.'));
    assert.equal(prisPaa(vare, '/opsaetninger/cafe-indgang-foraar'), '475 kr. Lejeperiode efter aftale');
  });

  test('budget står først, derefter gruppe (med anledninger) og til sidst inde eller ude', async () => {
    const { agent } = setup();
    for (const url of ['/pynt?gruppe=hoejtider', '/opsaetninger?gruppe=hoejtider']) {
      const nav = cut(mainOf(await get(agent, url)), '<nav class="filters"', '</nav>');
      const order = [...nav.matchAll(/data-filter="([a-z]+)"/g)].map((m) => m[1]);
      assert.deepEqual(order, ['budget', 'gruppe', 'anledning', 'sted'], url);
      assert.match(nav, /^<nav class="filters" id="filtre" aria-label="[^"]+">/);
      // Hver række har en synlig ledetekst, som listen peger på.
      for (const m of nav.matchAll(/<ul class="chip-row[^"]*" aria-labelledby="([^"]+)"/g)) assert.match(nav, new RegExp(`id="${m[1]}"`), `${url}: ${m[1]}`);
      assert.equal([...nav.matchAll(/<ul class="chip-row/g)].length, 4, url);
    }
  });

  test('chiprækkerne ruller i sig selv på mobil – den skjulte tekst på den valgte chip giver ikke siden vandret rul', async () => {
    const { agent } = setup();
    const nav = cut(mainOf(await get(agent, '/pynt?budget=o1000')), '<nav class="filters"', '</nav>');
    for (const m of nav.matchAll(/<ul class="([^"]+)"/g)) assert.match(m[1], /\bchip-row-scroll\b/);
    assert.match(nav, /<a class="chip" href="[^"]+" aria-current="true">Over 1\.000 kr\.<span class="visually-hidden">/);
    // .visually-hidden er absolut placeret: uden en ramme på chippen rækker teksten ud af den rullende række og gør siden
    // bredere end skærmen, når den valgte chip står uden for skærmen (set i en rigtig browser ved 390 px).
    assert.match(read('public/css/find.css'), /\.list-page \.filters \.chip \{ position: relative; \}/);
  });

  test('filtrene står før resultaterne, og resultaterne har et anker', async () => {
    const { agent } = setup();
    const main = mainOf(await get(agent, '/opsaetninger'));
    assert.ok(main.indexOf('<nav class="filters"') < main.indexOf('<section class="list-results"'));
    assert.match(main, /<section class="list-results" id="resultater"/);
  });

  test('ingen inline-scripts, inline-hændelser eller style-attributter på listerne og sammenligningen', async () => {
    const { agent } = setup();
    for (const url of ['/pynt', '/pynt?gruppe=hoejtider&budget=u250', '/opsaetninger', '/opsaetninger?gruppe=have&budget=1000-2500&sted=ude',
      '/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar', '/opsaetninger/sammenlign']) {
      const html = await get(agent, url);
      assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, `${url}: inline-script`);
      assert.doesNotMatch(mainOf(html), /\sstyle="/, `${url}: style-attribut`);
      assert.doesNotMatch(mainOf(html), /\son[a-z]+="/, `${url}: inline-hændelse`);
      assert.doesNotMatch(html, /(?:src|href)="https?:\/\//, `${url}: ekstern ressource`);
    }
  });

  test('listernes script hentes kun på listerne', async () => {
    const { agent } = setup();
    assert.match(headOf(await get(agent, '/opsaetninger')), /<script src="\/js\/find\.js" defer><\/script>/);
    assert.match(headOf(await get(agent, '/pynt')), /<script src="\/js\/find\.js" defer><\/script>/);
    assert.doesNotMatch(headOf(await get(agent, '/kontakt')), /find\.js/);
    assert.ok(fs.existsSync(path.join(ROOT, 'public/js/find.js')));
    // Scriptet sætter aldrig html ind fra data.
    assert.doesNotMatch(read('public/js/find.js'), /innerHTML|insertAdjacentHTML|document\.write/);
  });

  test('under varerne til en gruppe eller anledning står de pakker, der hører til – med link til dem alle', async () => {
    const { agent } = setup();
    const main = mainOf(await get(agent, '/pynt?anledning=halloween'));
    const section = cut(main, '<section class="list-section"', '</section>');
    assert.match(section, /<h2[^>]*>Pakker til halloween<\/h2>/);
    assert.ok(links(section).some((l) => l.href === '/opsaetninger/uhyggelig-indkoersel'));
    assert.ok(links(section).some((l) => l.href === '/opsaetninger?anledning=halloween'));
    // Pakkerne står efter resultaterne og tæller ikke med i antallet.
    assert.ok(main.indexOf('<section class="list-results"') < main.indexOf('<section class="list-section"'));
    assert.doesNotMatch(mainOf(await get(agent, '/pynt')), /<section class="list-section"/);
  });

  test('siderne nævner aldrig lagerantal og bruger husets ord', async () => {
    const { agent } = setup();
    for (const url of ['/pynt', '/opsaetninger', '/opsaetninger/sammenlign?p=julehuset&p=firmaets-indgang&p=sommerfest-lille-have']) {
      const text = textOf(mainOf(await get(agent, url)));
      assert.doesNotMatch(text, /på lager|\bkurv|\bbestil|\bkøb\b|lejeforespørgsel|mest populære/i, url);
    }
  });
});

// ---------- Sammenlign på listen ----------

describe('»Sammenlign« på /opsaetninger', () => {
  test('hvert kort har en afkrydsning med navn, som hører til formularen »Sammenlign valgte«', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger');
    const results = resultsOf(html);
    const form = results.match(/<form\b[^>]*id="sammenlign-form"[^>]*>/);
    assert.ok(form, 'formularen mangler');
    assert.match(form[0], /method="get"/);
    assert.match(form[0], /action="\/opsaetninger\/sammenlign"/);
    assert.match(form[0], /novalidate/);
    const body = cut(results, form[0], '</form>');
    assert.match(body, /<button[^>]*type="submit"[^>]*>\s*Sammenlign valgte\s*<\/button>/);
    assert.doesNotMatch(body, /_csrf/, 'en GET-formular har ingen CSRF-nøgle i adressen');

    for (const slug of ALLE_PAKKER) {
      const card = cardFor(html, slug);
      const input = card.match(/<input\b[^>]*type="checkbox"[^>]*>/);
      assert.ok(input, `${slug}: afkrydsningen mangler`);
      assert.match(input[0], /name="p"/);
      assert.match(input[0], new RegExp(`value="${slug}"`));
      assert.match(input[0], /form="sammenlign-form"/);
      assert.doesNotMatch(input[0], /checked|disabled|required/);
      const id = input[0].match(/id="([^"]+)"/);
      // En rigtig etiket: enten om feltet eller med for=id. Navnet på pakken er med, så felterne kan skelnes.
      const label = card.match(/<label\b[^>]*>[\s\S]*?<\/label>/);
      assert.ok(label, `${slug}: etiketten mangler`);
      assert.ok(label[0].includes(input[0]) || (id && label[0].includes(`for="${id[1]}"`)), `${slug}: etiketten hører ikke til feltet`);
      assert.match(textOf(label[0]), /^Sammenlign /);
      // Afkrydsningen ligger over kortets link (.card-extra), og kortet har stadig kun ét link.
      assert.match(label[0], /class="[^"]*card-extra[^"]*"/);
      assert.equal(links(card).length, 1, slug);
    }
    const ids = [...results.matchAll(/<input\b[^>]*type="checkbox"[^>]*id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, 'id’erne skal være forskellige');
  });

  test('afkrydsningerne følger filtrene – og er der kun én pakke, er der intet at sammenligne', async () => {
    const { agent } = setup();
    const have = resultsOf(await get(agent, '/opsaetninger?gruppe=have'));
    assert.deepEqual([...have.matchAll(/<input\b[^>]*name="p"[^>]*value="([^"]+)"/g)].map((m) => m[1]).sort(), ['cafe-indgang-sommer', 'sommerfest-lille-have']);
    const en = resultsOf(await get(agent, '/opsaetninger?gruppe=hoejtider&budget=1000-2500'));
    assert.doesNotMatch(en, /name="p"/);
    assert.doesNotMatch(en, /sammenlign-form/);
  });

  test('kortene på andre sider har ingen afkrydsning', async () => {
    const { agent } = setup();
    for (const url of ['/', '/pynt?anledning=jul']) assert.doesNotMatch(await get(agent, url), /name="p"/, url);
  });

  test('formularens adresse er den, sammenligningen læser: ?p=<slug>&p=<slug>', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar');
    assert.deepEqual(columns(html).map((c) => c.slug), ['paaskehaven', 'cafe-indgang-foraar']);
  });
});

// ---------- Sammenligningen ----------

// Tabellen på sammenligningssiden.
const tableOf = (html) => cut(mainOf(html), '<table', '</table>');
// Kolonnerne: én pr. pakke, læst fra tabellens hoved.
function columns(html) {
  const head = cut(tableOf(html), '<thead', '</thead>');
  return [...head.matchAll(/<th scope="col"[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1]).filter((cell) => /href="\/opsaetninger\/[a-z0-9-]+"/.test(cell)).map((cell) => ({
    slug: cell.match(/href="\/opsaetninger\/([a-z0-9-]+)"/)[1],
    html: cell,
    text: textOf(cell),
    links: links(cell),
  }));
}
// Rækkerne: { label, cells: [html …] } – label er rækkens overskrift (th scope="row").
function rows(html) {
  const body = tableOf(html).slice(tableOf(html).indexOf('</thead>'));
  return [...body.matchAll(/<tr[^>]*>\s*<th scope="row"[^>]*>([\s\S]*?)<\/th>([\s\S]*?)<\/tr>/g)].map((m) => ({
    label: textOf(m[1]),
    cells: [...m[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]),
  }));
}
const row = (html, label) => {
  const found = rows(html).find((r) => r.label === label);
  assert.ok(found, `fandt ikke rækken »${label}«`);
  return found;
};
const cellTexts = (html, label) => row(html, label).cells.map(textOf);

describe('/opsaetninger/sammenlign', () => {
  const TO = '/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar';
  const TRE = '/opsaetninger/sammenlign?p=julehuset&p=firmaets-indgang&p=sommerfest-lille-have';

  test('to pakker side om side i en rigtig tabel med rækkeoverskrifter', async () => {
    const { agent } = setup();
    const html = await get(agent, TO);
    assert.equal(h1Of(html), 'Sammenlign pakker');
    assert.equal(titleOf(html), 'Sammenlign pakker – Pyntvognen');
    assert.ok(metaOf(html).length >= 20);
    assert.equal(noindex(html), true, 'sammenligninger skal ikke i søgemaskinerne');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);

    const cols = columns(html);
    assert.deepEqual(cols.map((c) => c.slug), ['paaskehaven', 'cafe-indgang-foraar']);
    // Billede med beskrivelse, mærket »Inspiration«, og navnet som link til pakken.
    assert.match(cols[0].html, /<img src="\/img\/seed\/paaske-hero\.svg" alt="[^"]{10,}"/);
    assert.match(cols[0].html, /mark-inspiration/);
    assert.ok(cols[0].links.some((l) => l.href === '/opsaetninger/paaskehaven' && l.text === 'Påske i forhaven'));
    assert.ok(cols[1].links.some((l) => l.href === '/opsaetninger/cafe-indgang-foraar' && l.text === 'Caféens indgang – forår'));

    // Rækkerne i den rækkefølge, designet nævner dem.
    assert.deepEqual(rows(html).map((r) => r.label), [
      'Pris', 'Lejeperiode', 'Passer til', 'Antal borde', 'Indhold', 'Plads', 'Strøm', 'Opsætning', 'Inde eller ude', 'Tilvalg', 'Se pakken',
    ]);
    for (const r of rows(html)) assert.equal(r.cells.length, 2, r.label);

    assert.deepEqual(cellTexts(html, 'Pris'), ['525 kr. Eksempelpris inkl. moms', '475 kr. Eksempelpris inkl. moms']);
    assert.match(cellTexts(html, 'Lejeperiode')[0], /^Op til 14 dage er med i prisen/);
    assert.match(cellTexts(html, 'Lejeperiode')[0], /15 kr\. pr\. ekstra dag/);
    assert.equal(cellTexts(html, 'Lejeperiode')[1], 'Lejeperiode efter aftale');
    assert.deepEqual(cellTexts(html, 'Passer til'), [
      'Til haver, forhaver og indgange, der skal byde påsken velkommen',
      'Til caféer, butikker og kontorer med indgang mod gaden',
    ]);
    assert.deepEqual(cellTexts(html, 'Antal borde'), ['Ikke bundet til et antal borde', 'Ikke bundet til et antal borde']);
    assert.match(cellTexts(html, 'Indhold')[0], /1 × Påskehare 120 cm/);
    assert.match(cellTexts(html, 'Indhold')[0], /1 × Kæmpe påskeæg \(sæt af 4\)/);
    assert.doesNotMatch(cellTexts(html, 'Indhold')[0], /Plantekummer/);
    assert.match(cellTexts(html, 'Indhold')[1], /1 × Plantekummer med forårsblomster \(sæt af 2\)/);
    assert.match(cellTexts(html, 'Indhold')[1], /1 × Forårskrans til døren/);
    assert.match(cellTexts(html, 'Plads')[1], /60 × 60 cm på hver side af døren/);
    assert.deepEqual(cellTexts(html, 'Strøm'), ['Kræver ikke strøm', 'Kræver ikke strøm']);
    assert.match(cellTexts(html, 'Opsætning')[0], /Ca\. 10 minutter/);
    assert.deepEqual(cellTexts(html, 'Inde eller ude'), ['Kun udendørs', 'Kun udendørs']);
    assert.match(cellTexts(html, 'Tilvalg')[0], /Tilføj påsketræ til stuen/);
    assert.match(cellTexts(html, 'Tilvalg')[0], /165 kr\./);
    assert.equal(cellTexts(html, 'Tilvalg')[1], 'Ingen tilvalg');

    // Knappen »Se pakken« fører til hver sin pakke – og siger hvilken.
    const knapper = row(html, 'Se pakken').cells.map((c) => links(c)[0]);
    assert.deepEqual(knapper.map((l) => l.href), ['/opsaetninger/paaskehaven', '/opsaetninger/cafe-indgang-foraar']);
    assert.match(knapper[0].text, /^Se pakken/);
    assert.match(knapper[0].text, /Påske i forhaven/);
    assert.match(row(html, 'Se pakken').cells[0], /class="btn btn-primary[^"]*"/);
  });

  test('tabellen ligger i et område, der kan rulles vandret med tastaturet, og har en beskrivelse', async () => {
    const { agent } = setup();
    const main = mainOf(await get(agent, TO));
    const region = main.match(/<div\b[^>]*class="[^"]*table-scroll[^"]*"[^>]*>/);
    assert.ok(region, 'området om tabellen mangler');
    assert.match(region[0], /role="region"/);
    assert.match(region[0], /tabindex="0"/);
    assert.match(region[0], /aria-label(ledby)?="[^"]+"/);
    assert.ok(main.indexOf(region[0]) < main.indexOf('<table'));
    assert.match(tableOf(main), /<caption[^>]*>[^<]{10,}<\/caption>/);
    // Første kolonne (rækkernes overskrifter) bliver stående, når der rulles.
    const css = read('public/css/find.css');
    assert.match(css, /\.cmp-table[^{}]*th\[scope="row"\][^{}]*\{[^}]*position:\s*sticky;[^}]*left:\s*0/);
  });

  test('tre pakker – med forskellig lejeperiode, strøm og tilvalg', async () => {
    const { agent } = setup();
    const html = await get(agent, TRE);
    assert.deepEqual(columns(html).map((c) => c.slug), ['julehuset', 'firmaets-indgang', 'sommerfest-lille-have']);
    for (const r of rows(html)) assert.equal(r.cells.length, 3, r.label);
    assert.deepEqual(cellTexts(html, 'Pris'), ['1.095 kr. Eksempelpris inkl. moms', '725 kr. Eksempelpris inkl. moms', '325 kr. Eksempelpris inkl. moms']);
    assert.match(cellTexts(html, 'Lejeperiode')[0], /^Op til 30 dage/);
    assert.match(cellTexts(html, 'Lejeperiode')[2], /^Op til 7 dage/);
    assert.deepEqual(cellTexts(html, 'Antal borde'), Array(3).fill('Ikke bundet til et antal borde'));
    assert.match(cellTexts(html, 'Indhold')[0], /1 × Oplyst rensdyr/);
    assert.match(cellTexts(html, 'Indhold')[0], /1 × Julemand 180 cm/);
    assert.equal(cellTexts(html, 'Strøm')[0], '2 udendørs stikkontakter – eller 1 med forlænger');
    assert.equal(cellTexts(html, 'Strøm')[2], '1 udendørs stikkontakt inden for 10 m');
    assert.deepEqual(cellTexts(html, 'Inde eller ude'), ['Kun udendørs', 'Kun udendørs', 'Kan stå inde og ude']);
    assert.match(cellTexts(html, 'Tilvalg')[0], /Tilføj et rensdyr mere/);
    assert.match(cellTexts(html, 'Tilvalg')[0], /395 kr\./);
    assert.match(cellTexts(html, 'Tilvalg')[2], /Tilføj lysbuer over indgangen/);
    assert.match(cellTexts(html, 'Tilvalg')[2], /650 kr\./);
    // Under tabellen står prismærket for alle beløb.
    assert.match(mainOf(html), /<p class="price-note price-note-block price-note-example">Alle beløb er eksempelpriser inkl\. moms<\/p>/);
  });

  test('en pakke til borde: antallet af borde – og hvor mange borde tilvalget rækker til', async () => {
    const { agent, db } = setup();
    lysTilOtteBorde(db);
    const html = await get(agent, '/opsaetninger/sammenlign?p=lys-til-otte-borde&p=paaskehaven');
    assert.deepEqual(columns(html).map((c) => c.slug), ['lys-til-otte-borde', 'paaskehaven']);
    assert.match(cellTexts(html, 'Antal borde')[0], /^Op til 8 borde/);
    assert.match(cellTexts(html, 'Antal borde')[0], /op til 16 borde med tilvalg/i);
    assert.equal(cellTexts(html, 'Antal borde')[1], 'Ikke bundet til et antal borde');
    assert.match(cellTexts(html, 'Indhold')[0], /8 × Bordlanterner til ét bord/);
    assert.equal(cellTexts(html, 'Strøm')[0], 'Kræver ikke strøm – lanternerne har LED-lys på batteri');
    assert.equal(cellTexts(html, 'Inde eller ude')[0], 'Kan stå inde og ude');
    // Tilvalgets pris: to lanterner pr. valg à 45 kr.
    assert.match(cellTexts(html, 'Tilvalg')[0], /To ekstra bordlanterner[^0-9]*90 kr\./);
    // Uden et tilvalg, der giver flere borde, står kun pakkens eget antal.
    db.run("UPDATE package_addons SET adds_tables = 0 WHERE label = 'To ekstra bordlanterner'");
    assert.equal(cellTexts(await get(agent, '/opsaetninger/sammenlign?p=lys-til-otte-borde&p=paaskehaven'), 'Antal borde')[0], 'Op til 8 borde');
  });

  test('hver pakke kan fjernes fra sammenligningen med et link', async () => {
    const { agent } = setup();
    const tre = columns(await get(agent, TRE));
    const fjern = tre.map((c) => c.links.find((l) => /^Fjern/.test(l.text)));
    assert.deepEqual(fjern.map((l) => l.href), [
      '/opsaetninger/sammenlign?p=firmaets-indgang&p=sommerfest-lille-have',
      '/opsaetninger/sammenlign?p=julehuset&p=sommerfest-lille-have',
      '/opsaetninger/sammenlign?p=julehuset&p=firmaets-indgang',
    ]);
    assert.match(fjern[0].text, /Jul i forhaven/);
    assert.deepEqual(columns(await get(agent, fjern[0].href)).map((c) => c.slug), ['firmaets-indgang', 'sommerfest-lille-have']);
    // Med to pakker fører linket til siden med den ene, hvor man kan vælge en anden at sammenligne med.
    const to = columns(await get(agent, TO));
    assert.equal(to[0].links.find((l) => /^Fjern/.test(l.text)).href, '/opsaetninger/sammenlign?p=cafe-indgang-foraar');
  });

  test('prismærket: »Eksempelpris inkl. moms« før godkendelsen – »inkl. moms« efter', async () => {
    const { agent, db } = setup();
    const before = await get(agent, TO);
    assert.match(row(before, 'Pris').cells[0], /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    assert.match(mainOf(before), /Alle beløb er eksempelpriser inkl\. moms/);
    const liste = await get(agent, '/opsaetninger');
    assert.match(cardFor(liste, 'paaskehaven'), /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    assert.match(cardFor(await get(agent, '/pynt?budget=u250'), 'doerkrans-foraar'), /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);

    db.setSetting('prices_approved', '1');
    const after = await get(agent, TO);
    assert.match(row(after, 'Pris').cells[0], /<span class="price-note">inkl\. moms<\/span>/);
    assert.deepEqual(cellTexts(after, 'Pris'), ['525 kr. inkl. moms', '475 kr. inkl. moms']);
    assert.match(mainOf(after), /<p class="price-note price-note-block">Alle beløb er inkl\. moms<\/p>/);
    assert.doesNotMatch(after, /[Ee]ksempelpris/);
    for (const url of ['/opsaetninger', '/opsaetninger?gruppe=have&sted=ude', '/pynt', '/pynt?budget=u250&gruppe=have']) {
      const html = await get(agent, url);
      assert.doesNotMatch(html, /[Ee]ksempelpris/, url);
      assert.match(resultsOf(html), /<span class="price-note">inkl\. moms<\/span>/, url);
    }
  });

  test('en pakke uden pris: »Pris efter aftale« uden prismærke', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET price = 0 WHERE slug = 'paaskehaven'");
    const html = await get(agent, TO);
    assert.equal(cellTexts(html, 'Pris')[0], 'Pris efter aftale');
    assert.doesNotMatch(row(html, 'Pris').cells[0], /price-note/);
    assert.equal(cellTexts(html, 'Pris')[1], '475 kr. Eksempelpris inkl. moms');
  });

  test('et tilvalg uden pris står som »Pris efter aftale« – og en pakke uden tilvalg siger det', async () => {
    const { agent, db } = setup();
    db.run("UPDATE products SET price = 0 WHERE slug = 'lyskaede-20-m'");
    const html = await get(agent, '/opsaetninger/sammenlign?p=sommerfest-lille-have&p=cafe-indgang-foraar');
    assert.match(cellTexts(html, 'Tilvalg')[0], /Tilføj 20 m ekstra lyskæde – til et større område[^0-9]*Pris efter aftale/);
    // De andre tilvalg har stadig deres pris.
    assert.match(cellTexts(html, 'Tilvalg')[0], /Tilføj lysbuer over indgangen[^0-9]*650 kr\./);
    assert.equal(cellTexts(html, 'Tilvalg')[1], 'Ingen tilvalg');
    assert.equal(cellTexts(html, 'Inde eller ude')[1], 'Kun udendørs');
  });

  test('en skjult, en ukendt og en gentaget pakke tæller ikke med', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'julehuset'");
    const html = await get(agent, '/opsaetninger/sammenlign?p=julehuset&p=paaskehaven&p=findes-ikke&p=paaskehaven&p=firmaets-indgang');
    assert.deepEqual(columns(html).map((c) => c.slug), ['paaskehaven', 'firmaets-indgang']);
    assert.doesNotMatch(html, /findes-ikke|Jul i forhaven/);
    assert.match(textOf(mainOf(html)), /kunne vi ikke finde/);
    // Kun gentagelser: ingen besked om noget, der mangler.
    const gentaget = await get(agent, '/opsaetninger/sammenlign?p=paaskehaven&p=firmaets-indgang&p=firmaets-indgang');
    assert.deepEqual(columns(gentaget).map((c) => c.slug), ['paaskehaven', 'firmaets-indgang']);
    assert.doesNotMatch(textOf(mainOf(gentaget)), /kunne vi ikke finde/);
  });

  test('med fire pakker vises de tre første', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar&p=firmaets-indgang&p=julehuset');
    assert.deepEqual(columns(html).map((c) => c.slug), ['paaskehaven', 'cafe-indgang-foraar', 'firmaets-indgang']);
    assert.doesNotMatch(tableOf(html), /julehuset|Jul i forhaven/);
    assert.match(textOf(mainOf(html)), /op til tre pakker/);
    // En ukendt forrest tager ikke en plads.
    const medUkendt = await get(agent, '/opsaetninger/sammenlign?p=findes-ikke&p=paaskehaven&p=cafe-indgang-foraar&p=firmaets-indgang');
    assert.deepEqual(columns(medUkendt).map((c) => c.slug), ['paaskehaven', 'cafe-indgang-foraar', 'firmaets-indgang']);
  });

  test('én pakke: en venlig besked, forslag at sammenligne med og et link tilbage', async () => {
    const { agent } = setup();
    const html = await get(agent, '/opsaetninger/sammenlign?p=cafe-indgang-foraar');
    const main = mainOf(html);
    assert.equal(h1Of(html), 'Sammenlign pakker');
    assert.doesNotMatch(main, /<table/);
    assert.match(textOf(main), /Vælg mindst én pakke mere/);
    assert.match(textOf(main), /Caféens indgang – forår/);
    assert.ok(links(main).some((l) => l.href === '/opsaetninger'), 'link tilbage til pakkerne');
    // Forslag: andre pakker i samme gruppe (primært butik og erhverv) – de tre første.
    const forslag = links(main).filter((l) => l.href.startsWith('/opsaetninger/sammenlign?'));
    assert.deepEqual(forslag.map((l) => l.href), [
      '/opsaetninger/sammenlign?p=cafe-indgang-foraar&p=cafe-indgang-sommer',
      '/opsaetninger/sammenlign?p=cafe-indgang-foraar&p=cafe-indgang-efteraar',
      '/opsaetninger/sammenlign?p=cafe-indgang-foraar&p=cafe-indgang-jul',
    ]);
    assert.match(forslag[0].text, /Sammenlign med Caféens indgang – sommer/);
    assert.equal(noindex(html), true);
  });

  test('ingen eller kun ugyldige pakker: en venlig besked og et link tilbage – aldrig en fejl', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'julehuset'");
    for (const url of [
      '/opsaetninger/sammenlign',
      '/opsaetninger/sammenlign?p=',
      '/opsaetninger/sammenlign?p=findes-ikke',
      '/opsaetninger/sammenlign?p=julehuset&p=findes-ikke',
      '/opsaetninger/sammenlign?p=constructor&p=__proto__&p=toString',
      '/opsaetninger/sammenlign?p[]=paaskehaven&p[]=firmaets-indgang',
      '/opsaetninger/sammenlign?p[slug]=paaskehaven',
      `/opsaetninger/sammenlign?p=${encodeURIComponent('<script>alert(1)</script>')}&p=${encodeURIComponent('" onerror="alert(1)')}`,
      `/opsaetninger/sammenlign?p=${'a'.repeat(5000)}`,
      `/opsaetninger/sammenlign?${Array.from({ length: 300 }, (_, i) => `p=ukendt-${i}`).join('&')}`,
    ]) {
      const res = await agent.get(url);
      assert.equal(res.status, 200, url);
      const main = mainOf(res.text);
      assert.doesNotMatch(main, /<table/, url);
      assert.equal(h1Of(res.text), 'Sammenlign pakker', url);
      assert.match(textOf(main), /Vælg to eller tre pakker/, url);
      assert.ok(links(main).some((l) => l.href === '/opsaetninger'), `${url}: link tilbage mangler`);
      for (const bad of ['alert(1)', '<script>alert', 'onerror', 'constructor', '__proto__', 'findes-ikke', 'ukendt-1', 'aaaaaaaa', 'Jul i forhaven']) {
        assert.ok(!res.text.includes(bad), `${url}: »${bad}« står på siden`);
      }
    }
  });

  test('et gyldigt valg mellem fjendtlige værdier gælder stadig', async () => {
    const { agent } = setup();
    const html = await get(agent, `/opsaetninger/sammenlign?p=constructor&p=paaskehaven&p=${encodeURIComponent('<b>')}&p=firmaets-indgang`);
    assert.deepEqual(columns(html).map((c) => c.slug), ['paaskehaven', 'firmaets-indgang']);
    assert.doesNotMatch(html, /constructor|<b>|&lt;b&gt;/);
  });

  test('sammenligningen ligger før pakkesiden: adressen er ikke en pakke, der hedder »sammenlign«', async () => {
    const { agent } = setup();
    const res = await agent.get('/opsaetninger/sammenlign?p=julehuset&p=uhyggelig-indkoersel');
    assert.equal(res.status, 200);
    assert.match(res.text, /<table/);
    // Pakkesiderne virker som før.
    assert.equal((await agent.get('/opsaetninger/paaskehaven')).status, 200);
    assert.equal((await agent.get('/opsaetninger/findes-ikke')).status, 404);
  });

  test('samme billedfil to gange: gentagelsen har en tom beskrivelse', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET image_url = '/img/seed/paaske-hero.svg' WHERE slug = 'cafe-indgang-foraar'");
    const cols = columns(await get(agent, TO));
    assert.match(cols[0].html, /<img src="\/img\/seed\/paaske-hero\.svg" alt="[^"]{10,}"/);
    assert.match(cols[1].html, /<img src="\/img\/seed\/paaske-hero\.svg" alt=""/);
  });
});

// ---------- Listerne og sammenligningen i en rigtig browser (Chromium via Playwright) ----------
// Det, der kun kan ses i en browser: hvad der dækker hvad, hvor fokus står, og hvad der læses op (public/js/find.js og find.css).

describe('listerne og sammenligningen i en rigtig browser', () => {
  const { before, after } = require('node:test');
  let browser;
  let server;
  let base;

  before(async () => {
    const { chromium } = require('playwright');
    browser = await chromium.launch();
    const { app } = setup();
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

  async function aabnSide(url, { width = 390, height = 844, javaScriptEnabled = true } = {}) {
    const context = await browser.newContext({ viewport: { width, height }, javaScriptEnabled, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.fejl = [];
    page.on('pageerror', (err) => page.fejl.push(String(err)));
    await page.goto(base + url);
    return { page, context };
  }

  // Tab, indtil fokus står på et element, der opfylder betingelsen (højst max gange).
  async function tabTil(page, sel, max = 60) {
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate((s) => document.activeElement && document.activeElement.matches(s), sel)) return;
    }
    assert.fail(`fokus nåede aldrig ${sel}`);
  }

  // Står det fokuserede element frit – ikke bag linjen »Sammenlign valgte« og inden for vinduet?
  const fokusFri = (page) => page.evaluate(() => {
    const el = document.activeElement;
    const r = el.getBoundingClientRect();
    const bar = document.querySelector('.cmp-bar');
    const b = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect() : null;
    return { inde: r.top >= 0 && r.bottom <= window.innerHeight, fri: !b || r.bottom <= b.top, tekst: el.textContent.trim().slice(0, 40) };
  });

  test('et fokuseret pakkenavn havner ikke bag linjen »Sammenlign valgte« – med og uden JavaScript', async () => {
    for (const [width, height, js] of [[390, 844, true], [1280, 900, true], [1280, 900, false], [390, 844, false]]) {
      const { page, context } = await aabnSide('/opsaetninger', { width, height, javaScriptEnabled: js });
      if (js) await page.locator('#sammenlign-paaskehaven').check();
      await page.locator('#filtre .chip').last().focus();
      // Gennem alle kortene: hvert link og hver afkrydsning skal stå frit, når det får fokus.
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
        const f = await fokusFri(page);
        assert.ok(f.inde && f.fri, `${width}x${height} ${js ? 'med' : 'uden'} JavaScript: »${f.tekst}« er dækket`);
      }
      await context.close();
    }
  });

  test('»Ryd valg« flytter fokus til den første valgte pakke – ikke til <body>', async () => {
    for (const width of [390, 1280]) {
      const { page, context } = await aabnSide('/opsaetninger', { width, height: 844 });
      await page.locator('#sammenlign-cafe-indgang-foraar').check();
      await page.locator('#sammenlign-paaskehaven').check();
      await page.locator('[data-compare-clear]').focus();
      await page.keyboard.press('Enter');
      const fokus = await page.evaluate(() => document.activeElement.id);
      const valgtFoerst = await page.evaluate(() => [...document.querySelectorAll('input[name="p"]')].map((b) => b.id).find((id) => ['sammenlign-cafe-indgang-foraar', 'sammenlign-paaskehaven'].includes(id)));
      assert.equal(fokus, valgtFoerst, `${width}`);
      assert.equal(await page.locator('.cmp-bar').isVisible(), false);
      assert.equal(await page.locator('[data-compare-live]').textContent(), 'Ingen pakker er valgt.');
      assert.deepEqual(page.fejl, []);
      await context.close();
    }
  });

  test('antallet læses op efter et filtervalg eller en søgning – men ikke på en liste uden valg', async () => {
    const tilfaelde = [
      ['/opsaetninger?budget=u1000#filtre', /^\d+ pakker? passer til: Op til 1\.000 kr\.$/],
      ['/pynt?gruppe=have#filtre', /^\d+ varer? passer til: Have og sommer$/],
      ['/pynt?budget=o1000&gruppe=have#filtre', /^Ingen varer passer til: /],
      ['/soeg?q=lysbue', /^\d+ resultat(er)?/],
      ['/soeg?q=xyzzy', /^Ingen resultater\. Prøv et andet ord/],
    ];
    for (const [url, forventet] of tilfaelde) {
      const { page, context } = await aabnSide(url);
      const linje = page.locator('[data-announced]');
      assert.equal(await linje.getAttribute('role'), 'status', url);
      assert.equal(await linje.textContent(), '', `${url}: tom, mens siden indlæses`);
      await page.waitForFunction(() => document.querySelector('[data-announced]').textContent !== '', null, { timeout: 3000 });
      assert.match(await linje.textContent(), forventet, url);
      await context.close();
    }
    for (const url of ['/opsaetninger', '/pynt', '/soeg']) {
      const { page, context } = await aabnSide(url);
      await page.waitForTimeout(900);
      assert.equal(await page.locator('[data-announced]').count(), 0, url);
      await context.close();
    }
  });

  test('to pakker står side om side på en telefon – uden vandret rul', async () => {
    for (const width of [320, 390, 600]) {
      const { page, context } = await aabnSide('/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar', { width });
      const maal = await page.evaluate(() => {
        const region = document.querySelector('.cmp-scroll');
        const heads = [...document.querySelectorAll('.cmp-head')].map((h) => h.getBoundingClientRect());
        const r = region.getBoundingClientRect();
        return {
          rul: region.scrollWidth - region.clientWidth,
          side: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          inde: heads.every((h) => h.left >= r.left - 1 && h.right <= r.right + 1),
          bredde: Math.min(...heads.map((h) => h.width)),
          etiketter: [...document.querySelectorAll('.cmp-label-row')].filter((tr) => getComputedStyle(tr).display !== 'none').length,
        };
      });
      assert.equal(maal.rul <= 0 && maal.side <= 0, true, `${width}: ${JSON.stringify(maal)}`);
      assert.equal(maal.inde, true, `${width}: begge pakker kan ses`);
      assert.ok(maal.bredde >= 130, `${width}: kolonnerne er ${maal.bredde} px`);
      assert.equal(maal.etiketter, 10, `${width}: rækkernes navne står over cellerne`);
      // Rækkernes overskrifter er der stadig til skærmlæseren.
      const rows = await page.getByRole('rowheader').allTextContents();
      assert.ok(rows.includes('Pris') && rows.includes('Tilvalg'), JSON.stringify(rows));
      await context.close();
    }
    // Fra 601 px og med tre pakker står navnene i første kolonne, og linjerne over cellerne er skjult.
    for (const [url, width] of [['/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar', 1280], ['/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar&p=julehuset', 390]]) {
      const { page, context } = await aabnSide(url, { width });
      const synlige = await page.evaluate(() => [...document.querySelectorAll('.cmp-label-row')].filter((tr) => getComputedStyle(tr).display !== 'none').length);
      assert.equal(synlige, 0, `${url} ${width}`);
      assert.ok((await page.locator('th[scope="row"]').first().boundingBox()).width > 80);
      await context.close();
    }
  });

  test('tre pakker på en telefon: en celle med fokus gemmer sig ikke bag den klæbende første kolonne', async () => {
    const { page, context } = await aabnSide('/opsaetninger/sammenlign?p=paaskehaven&p=cafe-indgang-foraar&p=julehuset');
    const knapper = page.locator('.cmp-row-actions a');
    await knapper.last().focus();
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Shift+Tab');
      const fri = await page.evaluate(() => {
        const el = document.activeElement;
        const r = el.getBoundingClientRect();
        const kolonne = document.querySelector('.cmp-row-actions th').getBoundingClientRect();
        const midt = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { venstre: r.left >= kolonne.right - 1, ramt: el.contains(midt), tekst: el.textContent };
      });
      assert.ok(fri.venstre && fri.ramt, JSON.stringify(fri));
    }
    await context.close();
  });

  test('filterrækker på en telefon: en chip med fokus står fri af kanten, og en rullet række toner ud til venstre', async () => {
    const { page, context } = await aabnSide('/pynt');
    const raekke = page.locator('[data-filter="gruppe"] > .flt-chips > [data-chip-row]');
    await page.locator('[data-filter="gruppe"] .chip').first().focus();
    const antal = await page.locator('[data-filter="gruppe"] > .flt-chips > [data-chip-row] .chip').count();
    for (let i = 1; i < antal; i++) {
      await page.keyboard.press('Tab');
      const m = await page.evaluate(() => {
        const chip = document.activeElement;
        const row = chip.closest('[data-chip-row]');
        const r = row.getBoundingClientRect();
        const c = chip.getBoundingClientRect();
        const max = row.scrollWidth - row.clientWidth;
        return {
          hoejre: c.right <= r.right - 44 + 1 || row.scrollLeft >= max - 1,
          venstre: c.left >= r.left + 44 - 1 || row.scrollLeft <= 0,
          skaerm: c.right <= window.innerWidth && c.left >= 0,
          tekst: chip.textContent.trim(),
        };
      });
      assert.ok(m.hoejre && m.venstre && m.skaerm, JSON.stringify(m));
    }
    assert.match(await raekke.getAttribute('class'), /is-scrolled/);
    // Tilbage til starten: ingen toning til venstre.
    await raekke.evaluate((row) => { row.scrollLeft = 0; row.dispatchEvent(new Event('scroll')); });
    assert.doesNotMatch(await raekke.getAttribute('class'), /is-scrolled/);
    await context.close();
  });
});
