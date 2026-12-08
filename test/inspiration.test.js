'use strict';
// Inspiration: listen med guides (/inspiration) og den enkelte guide (/inspiration/<adresse>).
// De forventede værdier er skrevet af efter designbeskrivelsens afsnit 10.4, 4.4, 3.3, 2 og 15 – ikke hentet fra skabelonerne.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { setup, productId } = require('./helpers');
const catalog = require('../src/catalog');

// ---------- Hjælpere ----------

// Skærer ét stykke ud af siden, så en test ikke kommer til at ramme tekst et andet sted på siden.
function cut(html, startTag, endTag) {
  const from = html.indexOf(startTag);
  assert.ok(from >= 0, `fandt ikke ${startTag} på siden`);
  const to = html.indexOf(endTag, from);
  assert.ok(to > from, `fandt ikke ${endTag} efter ${startTag}`);
  return html.slice(from, to + endTag.length);
}
const mainOf = (html) => cut(html, '<main', '</main>');
const headerOf = (html) => cut(html, '<header class="site-header"', '</header>');

// Tegn, skabelonerne skriver som koder (&amp; &lt; …), tilbage til almindelig tekst.
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#34;|&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
// Teksten i et stykke html uden mærker og ekstra mellemrum.
const textOf = (html) => decode(html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

// Alle links i et stykke html som { href, text, cls }.
function links(html) {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: decode((m[1].match(/\bhref="([^"]*)"/) || [])[1] || ''),
    cls: (m[1].match(/\bclass="([^"]*)"/) || [])[1] || '',
    text: textOf(m[2]),
  }));
}
const count = (html, re) => (html.match(re) || []).length;
const images = (html) => [...html.matchAll(/<img\b[^>]*>/g)].map((m) => ({
  tag: m[0], src: (m[0].match(/\bsrc="([^"]*)"/) || [])[1], alt: decode((m[0].match(/\balt="([^"]*)"/) || [, null])[1] ?? '\u0000'),
}));

// Guidekortene på en side – i den rækkefølge, de står.
const cards = (html) => [...html.matchAll(/<article\b[\s\S]*?<\/article>/g)].map((m) => m[0]);
const cardHrefs = (html) => cards(html).map((card) => links(card)[0].href);

// Delene af guidesiden.
const stepsOf = (main) => cut(main, '<ol class="step-list insp-steps"', '</ol>');
const stepItems = (main) => [...stepsOf(main).matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => ({
  html: m[1],
  heading: decode((m[1].match(/<h3>([\s\S]*?)<\/h3>/) || [, ''])[1]),
  text: decode((m[1].match(/<p[^>]*>([\s\S]*?)<\/p>/) || [, ''])[1]),
}));
const needOf = (main) => cut(main, '<section class="panel insp-need" id="det-skal-du-bruge"', '</section>');
const hasNeed = (main) => main.includes('id="det-skal-du-bruge"');
const figureOf = (main) => cut(main, '<div class="media insp-figure"', '</div>');
// Linket videre: præcis ét pr. guide.
function onward(main) {
  const found = links(main).filter((l) => /\binsp-videre\b/.test(l.cls));
  assert.equal(found.length, 1, `der skal være præcis ét link videre – fandt ${found.length}`);
  return found[0];
}
// Rækkerne i listen over pakkens dele som tekst, fx »8 × Borddekoration til ét bord …«.
const partRows = (need) => [...need.matchAll(/<li class="insp-part">([\s\S]*?)<\/li>/g)].map((m) => ({ html: m[1], text: textOf(m[1]), links: links(m[1]) }));

const GUIDES = {
  borde: { slug: 'otte-konfirmationsborde', title: 'Sådan pynter du otte konfirmationsborde', image: '/img/seed/konfirmation-borde.svg' },
  cafe: { slug: 'cafeindgang-fire-saesoner', title: 'Sådan får caféens indgang fire udtryk på et år', image: '/img/seed/erhverv-indgang-foraar.svg' },
  foto: { slug: 'placer-fotobaggrunden', title: 'Sådan placerer du en fotobaggrund', image: '/img/seed/fotobaggrund.svg' },
};
const urlOf = (g) => `/inspiration/${g.slug}`;
const guideRow = (db, slug) => db.get('SELECT * FROM guides WHERE slug = :slug', { slug });
const setGuide = (db, slug, column, value) => db.run(`UPDATE guides SET ${column} = :value WHERE slug = :slug`, { slug, value });
const pageOf = async (agent, url) => mainOf((await agent.get(url).expect(200)).text);

// Det, ingen side må indeholde (designbeskrivelsens afsnit 1, 8.6 og 12).
const FORBIDDEN = ['12 34 56 78', 'hej@lysogloejer.dk', 'mest populære', 'lejeforespørgsel', 'Lyskæden 1', 'undefined', 'NaN', 'kurv', 'Bestil', 'bestil'];

// ---------- Listen (/inspiration) ----------

describe('/inspiration – listen med guides', () => {
  test('har dansk titel, én h1, en metabeskrivelse og er markeret i menuen', async () => {
    const { agent } = setup();
    const res = await agent.get('/inspiration').expect(200);
    assert.match(res.text, /<html lang="da">/);
    assert.match(res.text, /<title>Inspiration[^<]* – Lys og Løjer<\/title>/);
    assert.match(res.text, /<meta name="description" content="[^"]{40,}">/);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assert.match(mainOf(res.text), /<h1>Inspiration<\/h1>/);
    assert.match(headerOf(res.text), /<a href="\/inspiration" aria-current="page">Inspiration<\/a>/);
  });

  test('viser de tre guides som kort i rækkefølge – med overskrift, intro, billede og mærket »Inspiration«', async () => {
    const { agent, db } = setup();
    const main = await pageOf(agent, '/inspiration');
    assert.deepEqual(cardHrefs(main), [urlOf(GUIDES.borde), urlOf(GUIDES.cafe), urlOf(GUIDES.foto)]);
    for (const [i, g] of [GUIDES.borde, GUIDES.cafe, GUIDES.foto].entries()) {
      const card = cards(main)[i];
      const row = guideRow(db, g.slug);
      // Kortet står lige under sidens h1 – derfor h2
      assert.match(card, new RegExp(`<h2 class="card-title"><a href="${urlOf(g)}">${g.title}</a></h2>`));
      assert.ok(textOf(card).includes(row.summary), `${g.slug}: introen mangler på kortet`);
      const [img] = images(card);
      assert.equal(img.src, g.image);
      assert.equal(img.alt, row.image_alt, `${g.slug}: billedet skal have guidens danske beskrivelse`);
      assert.ok(img.alt.length > 20);
      // Tegningerne fra demo-indholdet er inspiration – med den skjulte forklaring
      assert.match(card, /<span class="mark mark-inspiration">Inspiration<span class="visually-hidden">: Billedet er en illustration og viser et eksempel på opsætningen<\/span><\/span>/);
    }
  });

  test('har veje videre til pakkefinderen, pakkerne og erhverv', async () => {
    const { agent } = setup();
    const hrefs = links(await pageOf(agent, '/inspiration')).map((l) => l.href);
    for (const href of ['/fest', '/opsaetninger', '/erhverv']) assert.ok(hrefs.includes(href), `linket til ${href} mangler`);
  });

  test('følger rækkefølgen (sort), og en skjult guide er ikke med', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.foto.slug, 'sort', 0);
    assert.deepEqual(cardHrefs(await pageOf(agent, '/inspiration')), [urlOf(GUIDES.foto), urlOf(GUIDES.borde), urlOf(GUIDES.cafe)]);
    setGuide(db, GUIDES.borde.slug, 'active', 0);
    assert.deepEqual(cardHrefs(await pageOf(agent, '/inspiration')), [urlOf(GUIDES.foto), urlOf(GUIDES.cafe)]);
  });

  test('uden guides er siden stadig en venlig side med veje videre – ikke en fejl', async () => {
    const { agent, db } = setup();
    db.run('UPDATE guides SET active = 0');
    const res = await agent.get('/inspiration').expect(200);
    const main = mainOf(res.text);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assert.equal(cards(main).length, 0);
    assert.match(textOf(main), /Der er ingen guides at læse lige nu\./);
    const hrefs = links(main).map((l) => l.href);
    for (const href of ['/fest', '/opsaetninger', '/erhverv', '/kontakt']) assert.ok(hrefs.includes(href), `linket til ${href} mangler`);
    assert.ok(!hrefs.some((h) => h.startsWith('/inspiration/')));
    // … og det gælder også, når tabellen er helt tom
    db.run('DELETE FROM guides');
    assert.equal(cards(await pageOf(agent, '/inspiration')).length, 0);
    await agent.get('/').expect(200);
  });

  test('deler to guides samme billede, beskrives det kun første gang (en gentagelse er pynt)', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.cafe.slug, 'image_url', GUIDES.borde.image);
    const [first, second] = cards(await pageOf(agent, '/inspiration'));
    assert.equal(images(first)[0].alt, guideRow(db, GUIDES.borde.slug).image_alt);
    assert.equal(images(second)[0].alt, '');
  });
});

// ---------- Guidesiden (/inspiration/<adresse>) ----------

describe('guidesiden', () => {
  test('hver guide har sin titel, introen som metabeskrivelse, én h1 og en vej tilbage til listen', async () => {
    const { agent, db } = setup();
    for (const g of Object.values(GUIDES)) {
      const res = await agent.get(urlOf(g)).expect(200);
      const row = guideRow(db, g.slug);
      assert.match(res.text, /<html lang="da">/);
      assert.ok(res.text.includes(`<title>${g.title} – Lys og Løjer</title>`), `${g.slug}: titlen`);
      assert.ok(res.text.includes(`<meta name="description" content="${row.summary}">`), `${g.slug}: metabeskrivelsen er guidens intro`);
      assert.equal(count(res.text, /<h1[\s>]/g), 1, `${g.slug}: præcis én h1`);
      const main = mainOf(res.text);
      assert.ok(main.includes(`<h1>${g.title}</h1>`));
      assert.ok(textOf(main).includes(row.summary), `${g.slug}: introen`);
      assert.ok(links(cut(main, '<nav class="crumbs', '</nav>')).some((l) => l.href === '/inspiration' && l.text === 'Inspiration'));
      assert.match(headerOf(res.text), /<a href="\/inspiration" aria-current="page">Inspiration<\/a>/);
    }
  });

  test('billedet har guidens danske beskrivelse og mærket »Inspiration«', async () => {
    const { agent, db } = setup();
    for (const g of Object.values(GUIDES)) {
      const figure = figureOf(await pageOf(agent, urlOf(g)));
      const [img] = images(figure);
      assert.equal(img.src, g.image);
      assert.equal(img.alt, guideRow(db, g.slug).image_alt);
      assert.match(figure, /<span class="mark mark-inspiration">Inspiration<span class="visually-hidden">: Billedet er en illustration og viser et eksempel på opsætningen<\/span><\/span>/);
    }
  });

  test('mærket »Inspiration« følger billedet: ejerens eget foto har det ikke, før det er mærket i admin', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.borde.slug, 'image_url', '/uploads/egne-borde.jpg');
    let figure = figureOf(await pageOf(agent, urlOf(GUIDES.borde)));
    assert.equal(images(figure)[0].src, '/uploads/egne-borde.jpg');
    assert.doesNotMatch(figure, /mark-inspiration/);
    catalog.markInspiration(db, '/uploads/egne-borde.jpg');
    figure = figureOf(await pageOf(agent, urlOf(GUIDES.borde)));
    assert.match(figure, /<span class="mark mark-inspiration">Inspiration</);
  });

  test('uden billede og uden beskrivelse virker siden stadig', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.borde.slug, 'image_url', '');
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    assert.ok(!main.includes('insp-figure'));
    assert.ok(main.includes(`<h1>${GUIDES.borde.title}</h1>`));
    // På listen og under »Flere guides« har kortet ingen tom billedflade – det er bare et kort med tekst
    for (const url of ['/inspiration', urlOf(GUIDES.foto)]) {
      const card = (await pageOf(agent, url)).match(new RegExp(`<article class="card card-guide[^"]*">(?:(?!</article>)[\\s\\S])*?href="${urlOf(GUIDES.borde)}"[\\s\\S]*?</article>`));
      assert.ok(card, `${url}: kortet mangler`);
      assert.doesNotMatch(card[0], /card-img/, url);
    }
    // Et billede uden beskrivelse får guidens titel som beskrivelse
    setGuide(db, GUIDES.foto.slug, 'image_alt', '');
    assert.equal(images(figureOf(await pageOf(agent, urlOf(GUIDES.foto))))[0].alt, GUIDES.foto.title);
    // En guide uden intro har stadig en metabeskrivelse
    setGuide(db, GUIDES.foto.slug, 'summary', '');
    assert.match((await agent.get(urlOf(GUIDES.foto)).expect(200)).text, /<meta name="description" content="[^"]*Sådan placerer du en fotobaggrund[^"]*">/);
  });

  test('trinene står i rækkefølge i en nummereret liste – overskrift (h3) og tekst for hvert trin', async () => {
    const { agent, db } = setup();
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    const items = stepItems(main);
    assert.deepEqual(items.map((s) => s.heading), [
      'Læg en bordløber på hvert bord',
      'Stil én dekoration midt på hvert bord',
      'Tænd lanternerne',
      'Stil velkomstskiltet ved indgangen',
      'Har du ti borde?',
    ]);
    assert.match(items[2].text, /Tænd LED-lysene, lige før gæsterne kommer\./);
    assert.match(items[4].text, /Vælg tilvalget »To ekstra borddekorationer« på pakken, så har du pynt til ti borde\./);
    // Listen er en rigtig <ol>, og den står under sin egen overskrift på niveauet over trinenes
    assert.match(stepsOf(main), /^<ol class="step-list insp-steps"/);
    const how = cut(main, '<section class="insp-how"', '</section>');
    assert.match(how, /<h2 id="trin-title">Trin for trin<\/h2>\s*<ol/);
    assert.equal(count(how, /<h3>/g), 5);
    assert.equal(count(main, /<h[456][\s>]/g) - count(main, /<h4 class="insp-parts-title">/g), 0, 'ingen overskrifter på et forkert niveau');
    // De to andre guides: samme trin som i databasen, i samme rækkefølge
    for (const g of [GUIDES.cafe, GUIDES.foto]) {
      const expected = catalog.parseSteps(guideRow(db, g.slug).steps);
      assert.ok(expected.length >= 4, `${g.slug} skal have 4–5 trin`);
      assert.deepEqual(stepItems(await pageOf(agent, urlOf(g))).map((s) => [s.heading, s.text]), expected.map((s) => [s.heading, s.text]));
    }
  });

  test('»Det skal du bruge«: pakken med pris og prismærke – og dens dele med antal og link', async () => {
    const { agent } = setup();
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    const need = needOf(main);
    assert.match(need, /<h2 id="brug-title">Det skal du bruge<\/h2>/);
    assert.ok(links(need).some((l) => l.href === '/opsaetninger/lille-festpakke' && l.text === 'Lille festpakke til otte borde'), 'pakkens navn linker til pakken');
    const text = textOf(need);
    assert.match(text, /995 kr\. Eksempelpris inkl\. moms/);
    assert.match(text, /Dækker op til 8 borde/);
    const rows = partRows(need);
    assert.equal(rows.length, 2);
    const dekoration = rows.find((r) => r.links.some((l) => l.href === '/pynt/borddekoration'));
    const skilt = rows.find((r) => r.links.some((l) => l.href === '/pynt/velkomstskilt'));
    assert.ok(dekoration && skilt, 'hver del linker til sin vare');
    assert.match(dekoration.text, /^8 × Borddekoration til ét bord/);
    assert.match(skilt.text, /^1 × Velkomstskilt på staffeli/);
    // Delenes små billeder er pynt – navnet står lige ved siden af
    for (const img of images(need)) assert.equal(img.alt, '');
    // Introens genvej fører ned til afsnittet
    assert.ok(links(main).some((l) => l.href === '#det-skal-du-bruge' && l.text === 'Lille festpakke til otte borde'));
    // Og linkene virker
    for (const href of ['/opsaetninger/lille-festpakke', '/pynt/borddekoration', '/pynt/velkomstskilt']) await agent.get(href).expect(200);
  });

  test('guiden om de otte borde sender videre til pakken med antallet af borde', async () => {
    const { agent } = setup();
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    const link = onward(main);
    assert.equal(link.href, '/opsaetninger/lille-festpakke?borde=8');
    assert.equal(link.text, 'Se pakken til 8 borde');
    assert.match(link.cls, /\bbtn-primary\b/);
    await agent.get(link.href).expect(200);
    // Den, der har et andet antal borde, kan gå til pakkefinderen
    assert.ok(links(needOf(main)).some((l) => l.href === '/fest' && l.text === 'Find pynt til min fest'));
  });

  test('en pakke, der ikke er til borde, får ikke et antal med i linket videre', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.borde.slug, 'package_id', db.get("SELECT id FROM packages WHERE slug = 'julehuset'").id);
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    const link = onward(main);
    assert.equal(link.href, '/opsaetninger/julehuset');
    assert.equal(link.text, 'Se pakken');
    assert.doesNotMatch(textOf(needOf(main)), /borde/);
    assert.ok(!links(needOf(main)).some((l) => l.href === '/fest'));
  });

  test('guiden om caféens indgang viser forårspakken med dens dele og sender videre til /erhverv#forslag', async () => {
    const { agent } = setup();
    const main = await pageOf(agent, urlOf(GUIDES.cafe));
    const need = needOf(main);
    assert.ok(links(need).some((l) => l.href === '/opsaetninger/cafe-indgang-foraar' && l.text === 'Caféens indgang – forår'));
    assert.ok(links(need).some((l) => l.href === '/opsaetninger/cafe-indgang-foraar' && /\bbtn\b/.test(l.cls)), 'en tydelig knap til pakken');
    assert.match(textOf(need), /475 kr\. Eksempelpris inkl\. moms/);
    const rows = partRows(need);
    assert.deepEqual(rows.map((r) => r.links[0].href).sort(), ['/pynt/doerkrans-foraar', '/pynt/plantekummer-foraar']);
    for (const r of rows) assert.match(r.text, /^1 × /);
    const link = onward(main);
    assert.equal(link.href, '/erhverv#forslag');
    assert.equal(link.text, 'Få forslag til min virksomhed');
    // Linket videre står for sig selv – ikke inde i »Det skal du bruge«
    assert.ok(!links(need).some((l) => /\binsp-videre\b/.test(l.cls)));
    for (const href of ['/opsaetninger/cafe-indgang-foraar', '/pynt/doerkrans-foraar', '/pynt/plantekummer-foraar']) await agent.get(href).expect(200);
  });

  test('guiden om fotobaggrunden viser varen med pris og prismærke og sender videre til pakkefinderen', async () => {
    const { agent } = setup();
    const main = await pageOf(agent, urlOf(GUIDES.foto));
    const need = needOf(main);
    assert.ok(links(need).some((l) => l.href === '/pynt/fotobaggrund' && l.text === 'Fotobaggrund med blomster og lys'));
    assert.ok(links(need).some((l) => l.href === '/pynt/fotobaggrund' && /\bbtn\b/.test(l.cls)));
    assert.match(textOf(need), /895 kr\. Eksempelpris inkl\. moms/);
    assert.match(textOf(need), /Mål: Bredde 220 cm/);
    assert.equal(partRows(need).length, 0, 'en vare har ingen dele');
    const link = onward(main);
    assert.equal(link.href, '/fest');
    assert.equal(link.text, 'Find pynt til min fest');
    await agent.get('/pynt/fotobaggrund').expect(200);
  });

  test('prismærket: »Eksempelpris inkl. moms«, indtil priserne er godkendt – derefter »inkl. moms«', async () => {
    const { agent, db } = setup();
    for (const g of Object.values(GUIDES)) {
      const need = needOf(await pageOf(agent, urlOf(g)));
      assert.match(need, /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/, g.slug);
      assert.equal(count(need, /class="price-note/g), count(need, /class="amount"/g), `${g.slug}: hvert beløb har sit prismærke`);
    }
    db.setSetting('prices_approved', '1');
    for (const g of Object.values(GUIDES)) {
      const html = (await agent.get(urlOf(g)).expect(200)).text;
      assert.doesNotMatch(html, /[Ee]ksempelpris/, g.slug);
      assert.match(needOf(mainOf(html)), /<span class="price-note">inkl\. moms<\/span>/, g.slug);
    }
  });

  test('en pakke uden pris står som »Pris efter aftale« – uden prismærke', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET price = 0 WHERE slug = 'lille-festpakke'");
    const need = needOf(await pageOf(agent, urlOf(GUIDES.borde)));
    assert.match(textOf(need), /Pris efter aftale/);
    assert.doesNotMatch(need, /price-note/);
    assert.doesNotMatch(textOf(need), /\b0 kr\./);
  });

  test('en del, der er skjult i kataloget, står i listen uden link', async () => {
    const { agent, db } = setup();
    db.run("UPDATE products SET active = 0 WHERE slug = 'velkomstskilt'");
    await agent.get('/pynt/velkomstskilt').expect(404);
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    const rows = partRows(needOf(main));
    assert.equal(rows.length, 2);
    assert.match(rows.find((r) => /Velkomstskilt/.test(r.text)).text, /^1 × Velkomstskilt på staffeli/);
    assert.ok(!links(main).some((l) => l.href === '/pynt/velkomstskilt'), 'ingen links til en side, der ikke findes');
  });

  test('har guiden både en pakke og en vare, vises begge – men en vare, der er en del af pakken, kun én gang', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.borde.slug, 'product_id', productId(db, 'fotobaggrund'));
    let need = needOf(await pageOf(agent, urlOf(GUIDES.borde)));
    assert.ok(links(need).some((l) => l.href === '/opsaetninger/lille-festpakke'));
    assert.ok(links(need).some((l) => l.href === '/pynt/fotobaggrund' && l.text === 'Fotobaggrund med blomster og lys'));
    assert.match(textOf(need), /895 kr\. Eksempelpris inkl\. moms/);
    assert.equal(onward(await pageOf(agent, urlOf(GUIDES.borde))).href, '/opsaetninger/lille-festpakke?borde=8');
    setGuide(db, GUIDES.borde.slug, 'product_id', productId(db, 'borddekoration'));
    need = needOf(await pageOf(agent, urlOf(GUIDES.borde)));
    assert.equal(links(need).filter((l) => l.href === '/pynt/borddekoration').length, 1);
  });

  test('er pakkens billede et andet end guidens, vises det som et lille billede uden beskrivelse', async () => {
    const { agent, db } = setup();
    // Som demo-indholdet er: guiden og pakken deler billede – det vises kun én gang (øverst)
    let main = await pageOf(agent, urlOf(GUIDES.borde));
    assert.equal(images(main).filter((i) => i.src === GUIDES.borde.image).length, 1);
    setGuide(db, GUIDES.borde.slug, 'image_url', '/img/seed/bordlys.svg');
    main = await pageOf(agent, urlOf(GUIDES.borde));
    const thumb = images(needOf(main)).find((i) => i.src === GUIDES.borde.image);
    assert.ok(thumb, 'pakkens billede mangler');
    assert.equal(thumb.alt, '');
  });

  test('»Flere guides« viser de andre guides – ikke guiden selv og ikke skjulte', async () => {
    const { agent, db } = setup();
    let main = await pageOf(agent, urlOf(GUIDES.borde));
    let more = cut(main, '<section class="insp-more"', '</section>');
    assert.match(more, /<h2 id="flere-title">Flere guides<\/h2>/);
    assert.deepEqual(cardHrefs(more), [urlOf(GUIDES.cafe), urlOf(GUIDES.foto)]);
    assert.ok(links(more).some((l) => l.href === '/inspiration'), 'link til hele listen');
    for (const img of images(more)) assert.ok(img.alt.length > 20, 'kortenes billeder er beskrevet');
    setGuide(db, GUIDES.cafe.slug, 'active', 0);
    main = await pageOf(agent, urlOf(GUIDES.borde));
    assert.deepEqual(cardHrefs(cut(main, '<section class="insp-more"', '</section>')), [urlOf(GUIDES.foto)]);
    setGuide(db, GUIDES.foto.slug, 'active', 0);
    main = await pageOf(agent, urlOf(GUIDES.borde));
    assert.ok(!main.includes('Flere guides'));
    assert.ok(links(main).some((l) => l.href === '/inspiration'), 'brødkrummen fører stadig tilbage til listen');
  });

  test('»Flere guides« viser højst tre, og et billede, der allerede står øverst, beskrives ikke igen', async () => {
    const { agent, db } = setup();
    for (let i = 1; i <= 4; i += 1) {
      db.run(`INSERT INTO guides (slug, title, summary, image_url, image_alt, steps, sort) VALUES (:slug, :title, 'En kort intro.', :image, 'En beskrivelse af billedet', 'Trin\nTekst', :sort)`,
        { slug: `ekstra-${i}`, title: `Ekstra guide ${i}`, image: GUIDES.borde.image, sort: -i });
    }
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    const more = cut(main, '<section class="insp-more"', '</section>');
    assert.deepEqual(cardHrefs(more), ['/inspiration/ekstra-4', '/inspiration/ekstra-3', '/inspiration/ekstra-2']);
    for (const img of images(more)) assert.equal(img.alt, '', 'samme billedfil som guidens eget billede');
  });
});

// ---------- Skjult eller ukendt guide ----------

describe('en skjult eller ukendt guide', () => {
  test('en skjult guide svarer 404 og står hverken i listen, på forsiden eller under »Flere guides«', async () => {
    const { agent, db } = setup();
    await agent.get(urlOf(GUIDES.borde)).expect(200);
    setGuide(db, GUIDES.borde.slug, 'active', 0);
    const res = await agent.get(urlOf(GUIDES.borde)).expect(404);
    assert.match(res.text, /<h1>Siden findes ikke<\/h1>/);
    for (const url of ['/inspiration', '/', urlOf(GUIDES.cafe), urlOf(GUIDES.foto)]) {
      const html = (await agent.get(url).expect(200)).text;
      assert.ok(!html.includes(urlOf(GUIDES.borde)), `${url} linker til den skjulte guide`);
      assert.ok(!html.includes(GUIDES.borde.title), `${url} nævner den skjulte guide`);
    }
    // De andre guides står der stadig
    assert.deepEqual(cardHrefs(await pageOf(agent, '/inspiration')), [urlOf(GUIDES.cafe), urlOf(GUIDES.foto)]);
    assert.ok((await agent.get('/')).text.includes(urlOf(GUIDES.cafe)));
  });

  test('en ukendt adresse svarer 404 på dansk – også mærkelige adresser', async () => {
    const { agent } = setup();
    // Også adresser med en ødelagt %-kode (dem kan Express ikke læse) er bare sider, der ikke findes – ikke »Der skete en fejl«
    for (const url of ['/inspiration/findes-ikke', '/inspiration/constructor', '/inspiration/__proto__', '/inspiration/%3Cscript%3E', '/inspiration/1', `/inspiration/${'a'.repeat(300)}`, '/inspiration/otte-konfirmationsborde/mere',
      '/inspiration/%E0%A4%A', '/inspiration/%', '/inspiration/%zz']) {
      const res = await agent.get(url);
      assert.equal(res.status, 404, url);
      assert.match(res.text, /<html lang="da">/);
      assert.match(res.text, /<h1>Siden findes ikke<\/h1>/);
      assert.doesNotMatch(res.text, /<script>/);
    }
  });
});

// ---------- Guidens pakke eller vare er skjult eller slettet ----------

describe('en guide, hvis pakke eller vare er væk', () => {
  test('skjult pakke: siden svarer 200 uden »Det skal du bruge«, og linket videre går til pakkefinderen', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'lille-festpakke'");
    await agent.get('/opsaetninger/lille-festpakke').expect(404);
    const res = await agent.get(urlOf(GUIDES.borde)).expect(200);
    const main = mainOf(res.text);
    assert.ok(!hasNeed(main));
    assert.ok(!textOf(main).includes('Det skal du bruge'));
    assert.ok(!links(main).some((l) => l.href.startsWith('/opsaetninger/lille-festpakke')), 'ingen links til en side, der ikke findes');
    assert.ok(!links(main).some((l) => l.href === '#det-skal-du-bruge'), 'ingen genvej til et afsnit, der ikke er der');
    assert.doesNotMatch(main, /price-note/);
    // Resten af guiden er der stadig
    assert.ok(main.includes(`<h1>${GUIDES.borde.title}</h1>`));
    assert.equal(stepItems(main).length, 5);
    const link = onward(main);
    assert.equal(link.href, '/fest');
    assert.equal(link.text, 'Find pynt til min fest');
  });

  test('slettet pakke: siden svarer 200 uden afsnittet', async () => {
    const { agent, db } = setup();
    db.run("DELETE FROM packages WHERE slug = 'lille-festpakke'");
    assert.equal(guideRow(db, GUIDES.borde.slug).package_id, null, 'koblingen forsvinder med pakken');
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    assert.ok(!hasNeed(main));
    assert.equal(stepItems(main).length, 5);
    assert.equal(onward(main).href, '/fest');
  });

  test('erhvervsguiden sender stadig videre til /erhverv#forslag, når dens pakke er skjult', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'cafe-indgang-foraar'");
    const main = await pageOf(agent, urlOf(GUIDES.cafe));
    assert.ok(!hasNeed(main));
    assert.equal(onward(main).href, '/erhverv#forslag');
    // Er pakken slettet, ved vi ikke længere, hvem guiden er til – så er det pakkefinderen
    db.run("DELETE FROM packages WHERE slug = 'cafe-indgang-foraar'");
    assert.equal(onward(await pageOf(agent, urlOf(GUIDES.cafe))).href, '/fest');
  });

  test('skjult eller slettet vare: siden svarer 200 uden afsnittet', async () => {
    const { agent, db } = setup();
    db.run("UPDATE products SET active = 0 WHERE slug = 'fotobaggrund'");
    let main = await pageOf(agent, urlOf(GUIDES.foto));
    assert.ok(!hasNeed(main));
    assert.ok(!links(main).some((l) => l.href === '/pynt/fotobaggrund'));
    assert.equal(stepItems(main).length, 5);
    assert.equal(onward(main).href, '/fest');
    db.run("DELETE FROM products WHERE slug = 'fotobaggrund'");
    main = await pageOf(agent, urlOf(GUIDES.foto));
    assert.ok(!hasNeed(main));
    assert.equal(onward(main).href, '/fest');
  });

  test('en guide uden pakke og vare har stadig et link videre', async () => {
    const { agent, db } = setup();
    db.run('UPDATE guides SET package_id = NULL, product_id = NULL');
    for (const g of Object.values(GUIDES)) {
      const main = await pageOf(agent, urlOf(g));
      assert.ok(!hasNeed(main));
      assert.equal(onward(main).href, '/fest');
    }
  });

  test('en vare-guide hører kun til erhverv, når varen ikke også hører til en anden gruppe', async () => {
    const { agent, db } = setup();
    db.run('UPDATE guides SET package_id = NULL, product_id = :id WHERE slug = :slug', { id: productId(db, 'plantekummer-foraar'), slug: GUIDES.cafe.slug });
    assert.equal(onward(await pageOf(agent, urlOf(GUIDES.cafe))).href, '/erhverv#forslag');
    // Forårskransen er både til påske og til erhverv
    db.run('UPDATE guides SET product_id = :id WHERE slug = :slug', { id: productId(db, 'doerkrans-foraar'), slug: GUIDES.cafe.slug });
    assert.equal(onward(await pageOf(agent, urlOf(GUIDES.cafe))).href, '/fest');
  });
});

// ---------- Trin med skæve input (afsnit 15: trin adskilt af en tom linje, første linje er overskriften) ----------

describe('trin med skæve input', () => {
  test('ét trin giver en liste med ét punkt', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.borde.slug, 'steps', 'Kun ét trin\nMed en enkelt linje tekst.');
    const items = stepItems(await pageOf(agent, urlOf(GUIDES.borde)));
    assert.deepEqual(items.map((s) => [s.heading, s.text]), [['Kun ét trin', 'Med en enkelt linje tekst.']]);
  });

  test('tomme linjer, mellemrum og Windows-linjeskift giver ikke tomme trin – og linjeskift i teksten bevares', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.borde.slug, 'steps', '\r\n\r\n   Første trin  \r\nLinje et\r\n  Linje to  \r\n\r\n\r\n \t \r\n\r\nAndet trin\r\n\r\n\r\n');
    const main = await pageOf(agent, urlOf(GUIDES.borde));
    const items = stepItems(main);
    assert.deepEqual(items.map((s) => [s.heading, s.text]), [['Første trin', 'Linje et\nLinje to'], ['Andet trin', '']]);
    // Linjeskiftet vises (white-space: pre-line), og et trin uden tekst har ikke et tomt afsnit
    assert.match(items[0].html, /<p class="pre-line">Linje et\nLinje to<\/p>/);
    assert.doesNotMatch(items[1].html, /<p/);
  });

  test('html i trin, titel og intro vises som tekst', async () => {
    const { agent, db } = setup();
    setGuide(db, GUIDES.borde.slug, 'steps', '<script>alert(1)</script> & co\n<b>fed</b> "citat" <img src=x onerror=alert(1)>\n\n</li></ol><h1>Falsk</h1>\nTekst');
    setGuide(db, GUIDES.borde.slug, 'title', 'Pynt <i>nemt</i> & hurtigt');
    setGuide(db, GUIDES.borde.slug, 'summary', 'En "intro" med <u>mærker</u>');
    const res = await agent.get(urlOf(GUIDES.borde)).expect(200);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assert.doesNotMatch(res.text, /<script>alert|<b>fed|<img src=x|onerror=alert\(1\)>|<i>nemt|<u>mærker/);
    assert.ok(res.text.includes('<title>Pynt &lt;i&gt;nemt&lt;/i&gt; &amp; hurtigt – Lys og Løjer</title>'));
    const main = mainOf(res.text);
    assert.ok(main.includes('<h1>Pynt &lt;i&gt;nemt&lt;/i&gt; &amp; hurtigt</h1>'));
    assert.ok(main.includes('<h3>&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</h3>'));
    const items = stepItems(main);
    assert.deepEqual(items.map((s) => s.heading), ['<script>alert(1)</script> & co', '</li></ol><h1>Falsk</h1>']);
    assert.equal(items[0].text, '<b>fed</b> "citat" <img src=x onerror=alert(1)>');
    // Også på listen og i »Flere guides«
    for (const url of ['/inspiration', urlOf(GUIDES.foto)]) {
      const html = (await agent.get(url).expect(200)).text;
      assert.doesNotMatch(html, /<i>nemt|<u>mærker/, url);
      assert.ok(html.includes('Pynt &lt;i&gt;nemt&lt;/i&gt; &amp; hurtigt'), url);
    }
  });

  test('uden trin vises siden uden listen', async () => {
    const { agent, db } = setup();
    for (const steps of ['', '   \n\n \t\n']) {
      setGuide(db, GUIDES.borde.slug, 'steps', steps);
      const main = await pageOf(agent, urlOf(GUIDES.borde));
      assert.ok(!main.includes('insp-steps'));
      assert.ok(!main.includes('id="trin-title"'), 'ingen overskrift over en liste, der ikke er der');
      assert.ok(hasNeed(main), '»Det skal du bruge« er der stadig');
      assert.equal(onward(main).href, '/opsaetninger/lille-festpakke?borde=8');
    }
  });
});

// ---------- Fælles krav til siderne (afsnit 2, 5.4, 8.6 og 12) ----------

describe('inspirationssiderne som helhed', () => {
  const PAGES = ['/inspiration', ...Object.values(GUIDES).map(urlOf)];
  // Bygges af andre og afprøves i deres egne filer.
  const ELSEWHERE = /^\/(fest|erhverv|soeg)(\/|\?|#|$)/;

  test('alle billeder har en beskrivelse, og ingen side har pladsholdere eller forbudte ord', async () => {
    const { agent, db } = setup();
    for (const approved of ['', '1']) {
      db.setSetting('prices_approved', approved);
      for (const url of PAGES) {
        const html = (await agent.get(url).expect(200)).text;
        for (const bad of FORBIDDEN) assert.ok(!html.includes(bad), `${url} indeholder »${bad}«`);
        for (const img of images(html)) assert.match(img.tag, /\salt="/, `${url}: billede uden alt: ${img.tag}`);
        // Alle billeder i demo-indholdet er tegninger: de store (guidens billede og kortenes) er mærket »Inspiration«.
        // De små billeder ved delene er pynt uden beskrivelse.
        const main = mainOf(html);
        const isLarge = (i) => /\swidth="(600|1200)"/.test(i.tag);
        const large = images(main).filter(isLarge);
        const small = images(main).filter((i) => !isLarge(i));
        assert.equal(count(main, /class="mark mark-inspiration">Inspiration<span class="visually-hidden">/g), large.length, `${url}: mærket »Inspiration«`);
        for (const img of large) assert.ok(img.alt.length > 20, `${url}: ${img.src} mangler en beskrivelse`);
        for (const img of small) assert.equal(img.alt, '', `${url}: ${img.src}`);
        // De små billeder er også tegninger: mærket står én gang under »Det skal du bruge« – ikke på hvert lille billede.
        const note = /<p class="insp-need-note"><span class="mark mark-inspiration">Inspiration<\/span> De små billeder er illustrationer og viser et eksempel på pynten\.<\/p>/;
        if (small.length) assert.match(main, note, `${url}: de små billeder mangler mærket »Inspiration«`);
        else assert.doesNotMatch(main, /insp-need-note/, url);
      }
    }
  });

  test('ingen inline scripts, inline styles eller hændelser i html\'en (CSP)', async () => {
    const { agent } = setup();
    for (const url of PAGES) {
      const main = mainOf((await agent.get(url).expect(200)).text);
      assert.doesNotMatch(main, /<script|<style|\sstyle="|\son[a-z]+="/, url);
    }
  });

  test('alle interne links på siderne fører til sider, der findes', async () => {
    const { agent } = setup();
    const seen = new Set();
    for (const url of PAGES) {
      const main = mainOf((await agent.get(url).expect(200)).text);
      assert.ok(links(main).some((l) => l.href.startsWith('/')), `${url} har intet link videre`);
      for (const l of links(main)) {
        if (!l.href.startsWith('/') || ELSEWHERE.test(l.href) || seen.has(l.href)) continue;
        seen.add(l.href);
        const res = await agent.get(l.href);
        assert.equal(res.status, 200, `${url} linker til ${l.href}, som svarer ${res.status}`);
      }
    }
    assert.ok(seen.size >= 8, `kun ${seen.size} links blev afprøvet`);
  });

  test('guiderne siger »du« – også til en virksomhed – og lover ingen svartid', async () => {
    const { agent } = setup();
    for (const url of PAGES) {
      const text = textOf(mainOf((await agent.get(url).expect(200)).text));
      assert.doesNotMatch(text, /\bjeres\b|\bI får\b|\bI kan\b/, url);
      assert.doesNotMatch(text, /inden for \d+|samme dag|hverdage/, url);
    }
  });
});
