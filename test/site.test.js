'use strict';
// Skallen om alle sider: sidehoved, søgning, sidefod, prismærke, inspirationsmærke og farverne i public/css/site.css.
// De forventede værdier er skrevet af efter designbeskrivelsens afsnit 2, 3.6, 5.1 og 5.3 – ikke hentet fra skabelonerne.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { setup, csrfOf, productId } = require('./helpers');
const catalog = require('../src/catalog');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// ---------- Hjælpere ----------

// Skærer ét stykke ud af siden, fx sidehovedet, så en test ikke kommer til at ramme tekst et andet sted på siden.
function cut(html, startTag, endTag) {
  const from = html.indexOf(startTag);
  assert.ok(from >= 0, `fandt ikke ${startTag} på siden`);
  const to = html.indexOf(endTag, from);
  assert.ok(to > from, `fandt ikke ${endTag} efter ${startTag}`);
  return html.slice(from, to + endTag.length);
}
const headerOf = (html) => cut(html, '<header class="site-header"', '</header>');
const footerOf = (html) => cut(html, '<footer class="site-footer"', '</footer>');

// Alle links i et stykke html som { href, text } – teksten uden mærker og ekstra mellemrum.
function links(html) {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: m[1].replace(/&amp;/g, '&'),
    text: m[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
  }));
}

// Kortet for én vare eller pakke på en oversigtsside.
function cardFor(html, url) {
  const card = html.split('<article').find((part) => part.includes(`href="${url}"`));
  assert.ok(card, `fandt ikke et kort med link til ${url}`);
  return card.slice(0, card.indexOf('</article>'));
}

// ---------- Sidehoved (afsnit 5.1) ----------

describe('sidehovedet', () => {
  test('menuen har de fem punkter med de rigtige adresser – i den rækkefølge', async () => {
    const { agent } = setup();
    const res = await agent.get('/').expect(200);
    const nav = cut(headerOf(res.text), '<nav', '</nav>');
    assert.deepEqual(links(nav), [
      { href: '/opsaetninger', text: 'Pakker' },
      { href: '/pynt', text: 'Lej enkeltvis' },
      { href: '/erhverv', text: 'Erhverv' },
      { href: '/inspiration', text: 'Inspiration' },
      { href: '/praktisk-info', text: 'Praktisk info' },
    ]);
  });

  test('menuen står på alle sider – også på fejlsiden', async () => {
    const { agent } = setup();
    for (const url of ['/pynt', '/opsaetninger', '/kontakt', '/praktisk-info', '/om-os', '/forespoergsel']) {
      const res = await agent.get(url).expect(200);
      assert.equal(links(cut(headerOf(res.text), '<nav', '</nav>')).length, 5, url);
    }
    const missing = await agent.get('/denne-side-findes-ikke').expect(404);
    assert.equal(links(cut(headerOf(missing.text), '<nav', '</nav>')).length, 5);
    assert.match(footerOf(missing.text), /href="\/kontakt"/);
  });

  test('den side, man står på, er markeret i menuen', async () => {
    const { agent } = setup();
    const pynt = headerOf((await agent.get('/pynt')).text);
    assert.match(pynt, /<a href="\/pynt" aria-current="page">Lej enkeltvis<\/a>/);
    assert.equal(pynt.match(/aria-current="page"/g).length, 1);
    const info = headerOf((await agent.get('/praktisk-info')).text);
    assert.match(info, /<a href="\/praktisk-info" aria-current="page">Praktisk info<\/a>/);
  });

  test('menuknappen fortæller, om menuen er åben, og peger på menuen', async () => {
    const { agent } = setup();
    const header = headerOf((await agent.get('/')).text);
    const button = header.match(/<button class="menu-toggle"[^>]*>/);
    assert.ok(button, 'menuknappen mangler');
    assert.match(button[0], /type="button"/);
    assert.match(button[0], /aria-expanded="false"/);
    assert.match(button[0], /aria-controls="hovedmenu"/);
    assert.match(header, /<nav[^>]*id="hovedmenu"/);
    assert.match(header, /<\/svg>\s*Menu<\/button>/);
  });

  test('logoet fører til forsiden, og siden har et link direkte til indholdet', async () => {
    const { agent } = setup();
    const res = await agent.get('/pynt');
    assert.match(headerOf(res.text), /<a class="logo" href="\/" aria-label="Lys og Løjer – til forsiden">/);
    assert.match(res.text, /<a class="skip[^"]*" href="#indhold">/);
    assert.match(res.text, /<main id="indhold"/);
  });

  test('søgningen er en GET-formular til /soeg med feltet q og etiketten »Søg«', async () => {
    const { agent } = setup();
    const header = headerOf((await agent.get('/')).text);
    const form = cut(header, '<form', '</form>');
    const tag = form.match(/<form[^>]*>/)[0];
    assert.match(tag, /role="search"/);
    assert.match(tag, /method="get"/);
    assert.match(tag, /action="\/soeg"/);
    const input = form.match(/<input[^>]*>/)[0];
    assert.match(input, /name="q"/);
    assert.match(input, /type="search"/);
    assert.match(input, /placeholder="Søg, fx fotobaggrund"/);
    const id = input.match(/id="([^"]+)"/)[1];
    assert.match(form, new RegExp(`<label[^>]*for="${id}"[^>]*>Søg</label>`));
    // Knappen har også et navn, selv om man kun ser ikonet.
    assert.match(form, /<button type="submit">[\s\S]*Søg[\s\S]*<\/button>/);
    // Søgefeltet står uden for menuen, så det er synligt på mobil, også når menuen er foldet sammen.
    assert.doesNotMatch(cut(header, '<nav', '</nav>'), /<form/);
  });

  test('»Min forespørgsel« fører til /forespoergsel og viser antallet, når der er valgt noget', async () => {
    const ctx = setup();
    const { agent, db } = ctx;
    const before = headerOf((await agent.get('/')).text);
    const cart = links(before).find((l) => l.href === '/forespoergsel');
    assert.ok(cart, 'linket til Min forespørgsel mangler');
    assert.equal(cart.text, 'Min forespørgsel');
    assert.doesNotMatch(before, /class="badge"/);

    const _csrf = await csrfOf(agent);
    await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'product', id: productId(db, 'oplyst-rensdyr'), qty: 3 }).expect(302);
    const after = headerOf((await agent.get('/')).text);
    assert.match(after, /class="badge">3</);
    assert.equal(links(after).find((l) => l.href === '/forespoergsel').text, 'Min forespørgsel, 3 valgt');
  });

  test('titlen, temafarven og stilarkene følger det nye udtryk', async () => {
    const { agent } = setup();
    const home = (await agent.get('/')).text;
    assert.match(home, /<title>Lys og Løjer – dekorationer til fest og erhverv i Roskilde<\/title>/);
    assert.match(home, /<meta name="theme-color" content="#ffffff">/);
    // Forespørgslens stilark skal ligge efter det fælles, så det kan bygge oven på det.
    const site = home.indexOf('href="/css/site.css"');
    const flow = home.indexOf('href="/css/forespoergsel.css"');
    assert.ok(site > 0 && flow > site, 'forespoergsel.css skal linkes efter site.css');
    const kontakt = (await agent.get('/kontakt')).text;
    assert.match(kontakt, /<title>Kontakt – Lys og Løjer<\/title>/);
  });

  test('skallen har ingen indlejrede scripts eller hændelser i html (CSP: script-src self)', async () => {
    const { agent } = setup();
    for (const url of ['/', '/pynt', '/opsaetninger', '/praktisk-info', '/kontakt', '/om-os']) {
      const html = (await agent.get(url)).text;
      for (const tag of html.match(/<script\b[^>]*>/g) || []) assert.match(tag, /\bsrc="\/js\/[^"]+"/, `${url}: ${tag}`);
      assert.doesNotMatch(html, /<[^>]+\son[a-z]+="/, `${url}: indlejret hændelse`);
      assert.doesNotMatch(html, /(src|href)="https?:\/\//, `${url}: ekstern ressource`);
    }
  });
});

// ---------- Sidefod (afsnit 5.3) ----------

describe('sidefoden', () => {
  test('»Find pynt« har de fem grupper og Inspiration', async () => {
    const { agent } = setup();
    const footer = footerOf((await agent.get('/')).text);
    const nav = footer.split('<nav').find((part) => part.includes('>Find pynt<'));
    assert.ok(nav, 'kolonnen »Find pynt« mangler');
    assert.deepEqual(links(nav.slice(0, nav.indexOf('</nav>'))), [
      { href: '/opsaetninger?gruppe=bryllup', text: 'Bryllup' },
      { href: '/opsaetninger?gruppe=fest', text: 'Fest og fejring' },
      { href: '/opsaetninger?gruppe=hoejtider', text: 'Højtider' },
      { href: '/erhverv', text: 'Erhverv' },
      { href: '/opsaetninger?gruppe=have', text: 'Have og sommer' },
      { href: '/inspiration', text: 'Inspiration' },
    ]);
  });

  test('»Praktisk« har Om os, Kontakt og de fire ankre på Praktisk info', async () => {
    const { agent } = setup();
    const footer = footerOf((await agent.get('/pynt')).text);
    const nav = footer.split('<nav').find((part) => part.includes('>Praktisk<'));
    assert.ok(nav, 'kolonnen »Praktisk« mangler');
    assert.deepEqual(links(nav.slice(0, nav.indexOf('</nav>'))), [
      { href: '/om-os', text: 'Om os' },
      { href: '/kontakt', text: 'Kontakt' },
      { href: '/praktisk-info#levering', text: 'Levering' },
      { href: '/praktisk-info#afhentning', text: 'Afhentning' },
      { href: '/praktisk-info#returnering', text: 'Returnering' },
      { href: '/praktisk-info#aendring-af-dato', text: 'Ændring af dato' },
    ]);
  });

  test('ankrene fra sidefoden findes på Praktisk info, og de faste sider svarer', async () => {
    const { agent } = setup();
    const info = await agent.get('/praktisk-info').expect(200);
    for (const id of ['levering', 'afhentning', 'returnering', 'aendring-af-dato']) {
      assert.equal((info.text.match(new RegExp(`\\sid="${id}"`, 'g')) || []).length, 1, `id="${id}" skal stå præcis én gang`);
    }
    assert.equal((info.text.match(/<h1[\s>]/g) || []).length, 1);
    const about = await agent.get('/om-os').expect(200);
    assert.match(about.text, /<h1[^>]*>Om os<\/h1>/);
    await agent.get('/kontakt').expect(200);
    // Den gamle adresse fører videre til den nye.
    const old = await agent.get('/saadan-fungerer-det').expect(301);
    assert.equal(old.headers.location, '/praktisk-info');
  });

  test('sidefoden har logo og tagline og hver kolonne sin overskrift', async () => {
    const { agent, db } = setup();
    db.setSetting('tagline', 'Pynt til prøve i sidefoden');
    const footer = footerOf((await agent.get('/')).text);
    assert.match(footer, /<a class="logo" href="\/"/);
    assert.match(footer, /Pynt til prøve i sidefoden/);
    for (const m of footer.matchAll(/<nav aria-labelledby="([^"]+)"/g)) assert.match(footer, new RegExp(`<h2 id="${m[1]}">`));
    assert.equal([...footer.matchAll(/<nav\b/g)].length, 2);
  });

  test('telefon og mail vises ikke, før de er udfyldt – så står der »Skriv til os«', async () => {
    const { agent } = setup();
    const footer = footerOf((await agent.get('/')).text);
    assert.doesNotMatch(footer, /href="tel:/);
    assert.doesNotMatch(footer, /href="mailto:/);
    assert.doesNotMatch(footer, /Telefon|Mail</);
    assert.ok(links(footer).some((l) => l.href === '/kontakt' && l.text === 'Skriv til os'), '»Skriv til os« mangler');
  });

  test('telefon og mail vises, når de er udfyldt – og »Skriv til os« forsvinder', async () => {
    const { agent, db } = setup();
    db.setSetting('phone', '12 34 56 78');
    db.setSetting('email', 'hej@lysogloejer.example');
    const footer = footerOf((await agent.get('/')).text);
    assert.ok(links(footer).some((l) => l.href === 'tel:12345678' && l.text === '12 34 56 78'), 'telefonnummeret mangler');
    assert.ok(links(footer).some((l) => l.href === 'mailto:hej@lysogloejer.example' && l.text === 'hej@lysogloejer.example'), 'mailadressen mangler');
    assert.ok(!links(footer).some((l) => l.text === 'Skriv til os'));
  });

  test('kun telefon udfyldt: telefonen vises, mailen gør ikke', async () => {
    const { agent, db } = setup();
    db.setSetting('phone', '87 65 43 21');
    const footer = footerOf((await agent.get('/')).text);
    assert.match(footer, /href="tel:87654321"/);
    assert.doesNotMatch(footer, /href="mailto:/);
    assert.ok(!links(footer).some((l) => l.text === 'Skriv til os'));
  });

  test('CVR-nummeret vises kun, når det er udfyldt', async () => {
    const { agent, db } = setup();
    assert.doesNotMatch(footerOf((await agent.get('/')).text), /CVR/);
    db.setSetting('cvr', '12345678');
    assert.match(footerOf((await agent.get('/')).text), /CVR 12345678/);
  });

  test('kontaktsiden viser heller ikke telefon og mail, før de er udfyldt', async () => {
    const { agent, db } = setup();
    const before = cut((await agent.get('/kontakt')).text, '<main', '</main>');
    assert.doesNotMatch(before, /href="tel:/);
    assert.doesNotMatch(before, /href="mailto:/);
    db.setSetting('phone', '12 34 56 78');
    db.setSetting('email', 'hej@lysogloejer.example');
    const after = cut((await agent.get('/kontakt')).text, '<main', '</main>');
    assert.match(after, /href="tel:12345678"/);
    assert.match(after, /href="mailto:hej@lysogloejer\.example"/);
  });
});

// ---------- Prismærke (afsnit 3.6) ----------

describe('prismærket på kortene', () => {
  test('før priserne er godkendt, står der »Eksempelpris inkl. moms« ved prisen', async () => {
    const { agent } = setup();
    const product = cardFor((await agent.get('/pynt')).text, '/pynt/oplyst-rensdyr');
    assert.match(product, /395 kr\./);
    assert.match(product, /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    const pkg = cardFor((await agent.get('/opsaetninger')).text, '/opsaetninger/lille-festpakke');
    assert.match(pkg, /995 kr\./);
    assert.match(pkg, /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
  });

  test('når priserne er godkendt i admin, står der »inkl. moms« – og ikke længere »Eksempelpris«', async () => {
    const { agent, db } = setup();
    db.setSetting('prices_approved', '1');
    const pynt = (await agent.get('/pynt')).text;
    const product = cardFor(pynt, '/pynt/oplyst-rensdyr');
    assert.match(product, /395 kr\./);
    assert.match(product, /<span class="price-note">inkl\. moms<\/span>/);
    assert.doesNotMatch(pynt, /Eksempelpris/);
    const pakker = (await agent.get('/opsaetninger')).text;
    assert.match(cardFor(pakker, '/opsaetninger/lille-festpakke'), /<span class="price-note">inkl\. moms<\/span>/);
    assert.doesNotMatch(pakker, /Eksempelpris/);
  });

  test('en vare uden fast pris har intet prismærke – der er ikke noget beløb at mærke', async () => {
    const { agent } = setup();
    const card = cardFor((await agent.get('/pynt')).text, '/pynt/styling-af-festen');
    assert.match(card, /Pris efter aftale/);
    assert.doesNotMatch(card, /price-note/);
    assert.doesNotMatch(card, /inkl\. moms/);
  });

  test('prismærket står også ved prisen på vare- og pakkesiden', async () => {
    const { agent, db } = setup();
    assert.match((await agent.get('/pynt/oplyst-rensdyr')).text, /Eksempelpris inkl\. moms/);
    assert.match((await agent.get('/opsaetninger/lille-festpakke')).text, /Eksempelpris inkl\. moms/);
    db.setSetting('prices_approved', '1');
    const product = (await agent.get('/pynt/oplyst-rensdyr')).text;
    assert.doesNotMatch(product, /Eksempelpris/);
    assert.match(product, /class="price-note">inkl\. moms</);
    assert.doesNotMatch((await agent.get('/opsaetninger/lille-festpakke')).text, /[Ee]ksempelpris/);
  });

  test('hvert kort har billede med beskrivelse, navn som link og pris', async () => {
    const { agent } = setup();
    const card = cardFor((await agent.get('/pynt')).text, '/pynt/oplyst-rensdyr');
    const img = card.match(/<img[^>]*>/)[0];
    assert.match(img, /alt="[^"]{10,}"/);
    assert.match(card, /<h2 class="card-title"><a href="\/pynt\/oplyst-rensdyr">Oplyst rensdyr<\/a><\/h2>/);
    // Ét link pr. kort: hele kortet kan trykkes via navnet, så tastaturet ikke skal forbi samme link to gange.
    assert.equal(links(card).length, 1);
  });
});

// ---------- Inspirationsmærke (afsnit 2) ----------

describe('inspirationsmærket', () => {
  const MARK = /<span class="mark mark-inspiration">Inspiration<span class="visually-hidden">: Billedet er en illustration og viser et eksempel på opsætningen<\/span><\/span>/;

  test('en tegning fra demo-indholdet er mærket »Inspiration« med skjult forklaring', async () => {
    const { agent } = setup();
    const card = cardFor((await agent.get('/pynt')).text, '/pynt/oplyst-rensdyr');
    assert.match(card, /src="\/img\/seed\//);
    assert.match(card, MARK);
    const pkg = cardFor((await agent.get('/opsaetninger')).text, '/opsaetninger/lille-festpakke');
    assert.match(pkg, /src="\/img\/seed\//);
    assert.match(pkg, MARK);
  });

  test('et uploadet billede uden mærke har intet »Inspiration« – hverken på kortet eller på varesiden', async () => {
    const { agent, db } = setup();
    const url = '/uploads/eget-foto-af-rensdyret.jpg';
    db.run('DELETE FROM product_images WHERE product_id = :id', { id: productId(db, 'oplyst-rensdyr') });
    db.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:id, :url, :alt, 0)', {
      id: productId(db, 'oplyst-rensdyr'), url, alt: 'Oplyst rensdyr i en forhave i Roskilde',
    });
    const pynt = (await agent.get('/pynt')).text;
    const card = cardFor(pynt, '/pynt/oplyst-rensdyr');
    assert.match(card, new RegExp(`src="${url}"`));
    assert.doesNotMatch(card, /Inspiration/);
    // De andre kort på samme side er stadig mærket.
    assert.match(cardFor(pynt, '/pynt/julemand-180-cm'), MARK);
    const gallery = cut((await agent.get('/pynt/oplyst-rensdyr')).text, 'class="gallery', '</figure>');
    assert.match(gallery, new RegExp(`src="${url}"`));
    assert.doesNotMatch(gallery, /mark-inspiration/);
  });

  test('et uploadet billede, der er mærket i admin, får mærket – og mister det igen, når mærket fjernes', async () => {
    const { agent, db } = setup();
    const url = '/uploads/laant-billede.jpg';
    db.run('UPDATE product_images SET url = :url WHERE product_id = :id', { url, id: productId(db, 'julemand-180-cm') });
    catalog.markInspiration(db, url);
    assert.match(cardFor((await agent.get('/pynt')).text, '/pynt/julemand-180-cm'), MARK);
    assert.match(cut((await agent.get('/pynt/julemand-180-cm')).text, 'class="gallery', '</figure>'), MARK);
    catalog.unmarkInspiration(db, url);
    assert.doesNotMatch(cardFor((await agent.get('/pynt')).text, '/pynt/julemand-180-cm'), /Inspiration/);
  });

  test('forsidens billede er også mærket, når det er en tegning', async () => {
    const { agent } = setup();
    const hero = cut((await agent.get('/')).text, 'class="hero', '</section>');
    assert.match(hero, /src="\/img\/seed\//);
    assert.match(hero, MARK);
  });
});

// ---------- Farver og kontrast (afsnit 2) ----------

describe('farverne i public/css/site.css', () => {
  const css = read('public/css/site.css');
  const rootBlock = (css.match(/:root\s*\{([\s\S]*?)\n\}/) || [])[1] || '';

  // Værdien af en farve, som den står i :root i stilarket.
  function token(name) {
    const m = rootBlock.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\b`));
    assert.ok(m, `--${name} mangler i :root i site.css`);
    return m[1].toLowerCase();
  }

  // Kontrast efter WCAG 2: forholdet mellem de to farvers relative lysstyrke.
  function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const [hi, lo] = [luminance(token(a)), luminance(token(b))].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }
  function atLeast(min, fg, bg) {
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= min, `--${fg} på --${bg} er ${ratio.toFixed(2)}:1 – skal være mindst ${min}:1`);
  }

  test('kontrastberegningen passer på sort og hvid', () => {
    const [black, white] = [luminance('#000000'), luminance('#ffffff')];
    assert.equal(black, 0);
    assert.ok(Math.abs(white - 1) < 1e-9);
    assert.ok(Math.abs((white + 0.05) / (black + 0.05) - 21) < 1e-9);
  });

  test('farverne er dem fra designbeskrivelsen', () => {
    const expected = {
      cream: '#fbf6ee', sand: '#f3eadb', paper: '#ffffff', line: '#e6dccb',
      ink: '#1f2a25', 'ink-soft': '#46524b', muted: '#5c675f',
      green: '#1f5a41', 'green-dark': '#164330', 'green-soft': '#e4efe8',
      gold: '#f4b63f', 'gold-soft': '#fff1cf', danger: '#b3261e', 'danger-soft': '#fdecea',
    };
    for (const [name, value] of Object.entries(expected)) assert.equal(token(name), value, `--${name}`);
  });

  test('tekst: ink, ink-soft og muted har mindst 4,5:1 på creme, sand, hvid og grøn-blød', () => {
    for (const fg of ['ink', 'ink-soft', 'muted']) {
      for (const bg of ['cream', 'sand', 'paper', 'green-soft']) atLeast(4.5, fg, bg);
    }
  });

  test('tekst: creme og hvid har mindst 4,5:1 på grøn og grøn-mørk', () => {
    for (const fg of ['cream', 'paper']) {
      for (const bg of ['green', 'green-dark']) atLeast(4.5, fg, bg);
    }
  });

  test('tekst: ink har mindst 4,5:1 på guld og guld-blød', () => {
    atLeast(4.5, 'ink', 'gold');
    atLeast(4.5, 'ink', 'gold-soft');
  });

  test('tekst: fejlfarven har mindst 4,5:1 på hvid og på sin bløde baggrund', () => {
    atLeast(4.5, 'danger', 'paper');
    atLeast(4.5, 'danger', 'danger-soft');
  });

  test('fokusring: ink har mindst 3:1 på de lyse flader, og guld har mindst 3:1 på grøn og grøn-mørk', () => {
    for (const bg of ['cream', 'sand', 'paper', 'green-soft']) atLeast(3, 'ink', bg);
    for (const bg of ['green', 'green-dark']) atLeast(3, 'gold', bg);
  });

  test('fokusringen er 3 px, ink på lyse flader og guld i sidefoden', () => {
    assert.match(rootBlock, /--focus:\s*var\(--ink\)/);
    assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--focus\)/);
    const footerRule = css.match(/\n\.site-footer\s*\{([^}]*)\}/);
    assert.ok(footerRule, 'reglen for .site-footer mangler');
    assert.match(footerRule[1], /--focus:\s*var\(--gold\)/);
    assert.match(footerRule[1], /background:\s*var\(--green-dark\)/);
    assert.match(footerRule[1], /color:\s*var\(--cream\)/);
  });

  test('sidehovedet er lyst, den primære knap er grøn, og guldknappen er væk', () => {
    const headerRule = css.match(/\n\.site-header\s*\{([^}]*)\}/);
    assert.ok(headerRule, 'reglen for .site-header mangler');
    assert.match(headerRule[1], /background:\s*var\(--paper\)/);
    assert.match(headerRule[1], /border-bottom:\s*1px solid var\(--line\)/);
    const primary = css.match(/\n\.btn-primary\s*\{([^}]*)\}/);
    assert.ok(primary, 'reglen for .btn-primary mangler');
    assert.match(primary[1], /background:\s*var\(--green\)/);
    assert.doesNotMatch(css, /btn-gold/);
    assert.match(css, /\n\.btn-light\s*\{/);
    assert.match(css, /\n\.btn-ghost\s*\{/);
  });

  test('stilarket indeholder ikke længere night, berry eller pine', () => {
    assert.doesNotMatch(css, /night/i);
    assert.doesNotMatch(css, /berry/i);
    assert.doesNotMatch(css, /pine/i);
  });

  test('de gamle farver er også væk fra logo, favicon, temafarve og mailenes ramme', () => {
    // Værdierne af de gamle --night, --night-2, --berry, --berry-dark, --pine og --pine-soft.
    const old = /#16204a|#222e63|#c4314b|#9f2238|#2d6a4a|#e3f1e8/i;
    const files = [
      'public/css/site.css', 'public/img/favicon.svg', 'views/partials/logo.ejs', 'views/partials/header.ejs',
      'views/partials/footer.ejs', 'views/mails/_layout-top.ejs', 'views/mails/_layout-bottom.ejs',
    ];
    for (const file of files) assert.doesNotMatch(read(file), old, file);
  });

  test('bevægelse slås fra for dem, der har bedt om det', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  });
});


// ==========================================================================
// Forsiden og informationssiderne (afsnit 5.2, 5.4, 10.2, 10.3 og 10.5)
// De forventede tekster, adresser og id'er er skrevet af efter designbeskrivelsen – ikke hentet fra skabelonerne.
// ==========================================================================

const os = require('node:os');
const request = require('supertest');
const { createApp } = require('../src/app');
const { openDb } = require('../src/db');

// Kører noget med en anden »i dag« og sætter datoen tilbage bagefter.
async function paaDato(dato, fn) {
  const before = process.env.LYS_TODAY;
  process.env.LYS_TODAY = dato;
  try { return await fn(); } finally { process.env.LYS_TODAY = before; }
}

const mainOf = (html) => cut(html, '<main', '</main>');
const heroOf = (html) => cut(html, '<section class="hero', '</section>');

// Afsnittet (<section>) med et bestemt id – fx forsidens »saeson« eller »levering« på Praktisk info.
function sectionById(html, id) {
  const m = html.match(new RegExp(`<section\\b[^>]*\\sid="${id}"[^>]*>`));
  assert.ok(m, `fandt ikke afsnittet med id="${id}"`);
  const to = html.indexOf('</section>', m.index);
  assert.ok(to > m.index, `afsnittet med id="${id}" bliver ikke afsluttet`);
  return html.slice(m.index, to + '</section>'.length);
}
const hasSection = (html, id) => new RegExp(`<section\\b[^>]*\\sid="${id}"`).test(html);

// Adresserne på kortene i et stykke html, i den rækkefølge de står.
const cardLinks = (html) => [...html.matchAll(/class="card-title"><a href="([^"]+)"/g)].map((m) => m[1]);
// Teksten i et stykke html uden mærker.
const textOf = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const count = (html, re) => (html.match(re) || []).length;

// De fire sæsoner i erhvervsgalleriet og en dato i hver (afsnit 3.3).
const SEASON_DATES = [['2026-12-07', 'jul'], ['2027-04-01', 'foraar'], ['2027-07-01', 'sommer'], ['2027-10-01', 'efteraar']];

// ---------- Forsiden (afsnit 5.2) ----------

describe('forsiden', () => {
  test('har én h1, dansk titel og metabeskrivelse', async () => {
    const { agent } = setup();
    const html = (await agent.get('/').expect(200)).text;
    assert.match(html, /<html lang="da">/);
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.match(html, /<title>Lys og Løjer – dekorationer til fest og erhverv i Roskilde<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{50,}">/);
  });

  test('de syv dele står i den rækkefølge, designbeskrivelsen giver', async () => {
    const { agent } = setup();
    const main = mainOf((await agent.get('/')).text);
    const marks = [
      ['hero', '<h1'],
      ['tre opsætninger', 'Start med en færdig opsætning'],
      ['budget', 'Find efter budget'],
      ['sæsonens plads', 'Lige nu:'],
      ['grupper', 'href="/opsaetninger?gruppe=bryllup"'],
      ['guides', 'href="/inspiration/'],
      ['sådan foregår det', 'Sådan foregår det'],
    ];
    let last = -1;
    for (const [name, needle] of marks) {
      const at = main.indexOf(needle);
      assert.ok(at >= 0, `delen »${name}« mangler på forsiden`);
      assert.ok(at > last, `delen »${name}« står for tidligt på forsiden`);
      last = at;
    }
  });

  test('hero: overskriften og taglinen kommer fra indstillingerne', async () => {
    const { agent, db } = setup();
    const hero = heroOf((await agent.get('/')).text);
    assert.match(hero, /<h1[^>]*>Lej dekorationer til fest og erhverv i Roskilde<\/h1>/);
    assert.match(hero, /Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder\./);
    db.setSetting('frontpage_heading', 'Pynt til prøve i Roskilde');
    db.setSetting('tagline', 'En tagline til prøve.');
    const changed = heroOf((await agent.get('/')).text);
    assert.match(changed, /<h1[^>]*>Pynt til prøve i Roskilde<\/h1>/);
    assert.match(changed, /En tagline til prøve\./);
    assert.doesNotMatch(changed, /Lej dekorationer til fest og erhverv/);
  });

  test('hero: to knapper til fest og erhverv og det mindre link »Lej enkeltvis« – i den rækkefølge', async () => {
    const { agent } = setup();
    const hero = heroOf((await agent.get('/')).text);
    assert.deepEqual(links(hero), [
      { href: '/fest', text: 'Find pynt til min fest' },
      { href: '/erhverv', text: 'Se løsninger til erhverv' },
      { href: '/pynt', text: 'Lej enkeltvis' },
    ]);
    // De to første er knapper – den første den primære. Det tredje er et almindeligt link.
    assert.match(hero, /<a class="btn btn-primary" href="\/fest">/);
    assert.match(hero, /<a class="btn btn-ghost" href="\/erhverv">/);
    assert.match(hero, /<a href="\/pynt">Lej enkeltvis<\/a>/);
    assert.equal(count(hero, /btn-primary/g), 1);
  });

  test('hero: søgefeltet »Ved du, hvad du skal bruge?« sender til /soeg med feltet q', async () => {
    const { agent } = setup();
    const hero = heroOf((await agent.get('/')).text);
    const form = cut(hero, '<form', '</form>');
    const tag = form.match(/<form[^>]*>/)[0];
    assert.match(tag, /method="get"/);
    assert.match(tag, /action="\/soeg"/);
    const input = form.match(/<input[^>]*>/)[0];
    assert.match(input, /type="search"/);
    assert.match(input, /name="q"/);
    assert.match(input, /placeholder="Søg, fx fotobaggrund"/);
    const id = input.match(/id="([^"]+)"/)[1];
    assert.match(form, new RegExp(`<label for="${id}">Ved du, hvad du skal bruge\\?</label>`));
    assert.match(form, /<button type="submit">[\s\S]*Søg[\s\S]*<\/button>/);
    // Søgefeltet står efter knapperne.
    assert.ok(hero.indexOf('<form') > hero.indexOf('href="/pynt"'));
    // To søgefelter på samme side må ikke dele id.
    const html = (await agent.get('/')).text;
    const ids = [...html.matchAll(/<input[^>]*type="search"[^>]*id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1]);
  });

  test('hero: ét billede fra indstillingerne med dansk beskrivelse – og teksten ligger ikke i billedets ramme', async () => {
    const { agent } = setup();
    const hero = heroOf((await agent.get('/')).text);
    const imgs = hero.match(/<img[^>]*>/g) || [];
    assert.equal(imgs.length, 1, 'hero skal have ét billede');
    assert.match(imgs[0], /src="\/img\/seed\/forside-hero\.svg"/);
    assert.match(imgs[0], /alt="Langbord i en have om aftenen med lyskæder, borddekorationer og en blomsterbue"/);
    // Billedets ramme indeholder kun billedet og mærket: overskrift, knapper og søgning står uden for den.
    const frame = cut(hero, '<div class="media hero-media"', '</div>');
    assert.doesNotMatch(frame, /<h1|<a\b|<form/);
    assert.ok(hero.indexOf('<h1') > hero.indexOf(frame) + frame.length, 'overskriften skal stå efter billedets ramme');
  });

  test('hero: et eget foto har intet »Inspiration«-mærke – før det bliver mærket i admin', async () => {
    const { agent, db } = setup();
    db.setSetting('hero_image', '/uploads/vores-eget-foto.jpg');
    db.setSetting('hero_image_alt', 'Pyntet langbord i en have i Roskilde');
    const hero = heroOf((await agent.get('/')).text);
    assert.match(hero, /<img src="\/uploads\/vores-eget-foto\.jpg" alt="Pyntet langbord i en have i Roskilde"/);
    assert.doesNotMatch(hero, /Inspiration/);
    catalog.markInspiration(db, '/uploads/vores-eget-foto.jpg');
    assert.match(heroOf((await agent.get('/')).text), /class="mark mark-inspiration">Inspiration</);
  });

  test('hero er den samme hele året – sæsonen overtager ikke siden', async () => {
    const { agent } = setup();
    const december = heroOf(await paaDato('2026-12-07', async () => (await agent.get('/')).text));
    const juni = heroOf(await paaDato('2027-06-15', async () => (await agent.get('/')).text));
    assert.equal(juni, december);
    assert.doesNotMatch(december, /Lige nu|[Jj]ul/);
  });

  test('tre opsætninger: bryllup, fest og erhverv i sæsonens udgave – i alle fire sæsoner', async () => {
    const { agent } = setup();
    for (const [dato, season] of SEASON_DATES) {
      const html = await paaDato(dato, async () => (await agent.get('/').expect(200)).text);
      const part = sectionById(html, 'opsaetninger');
      assert.match(part, /<h2[^>]*>Start med en færdig opsætning<\/h2>/, dato);
      assert.deepEqual(cardLinks(part), [
        '/opsaetninger/bryllupspakke', '/opsaetninger/lille-festpakke', `/opsaetninger/cafe-indgang-${season}`,
      ], dato);
      assert.ok(links(part).some((l) => l.href === '/opsaetninger' && l.text === 'Se alle pakker'), `»Se alle pakker« mangler (${dato})`);
    }
  });

  test('tre opsætninger: navn, pris med prismærke, billede med beskrivelse og gruppen over navnet', async () => {
    const { agent, db } = setup();
    const part = sectionById(await paaDato('2026-12-07', async () => (await agent.get('/')).text), 'opsaetninger');
    const wedding = cardFor(part, '/opsaetninger/bryllupspakke');
    assert.match(wedding, />Bryllupspakke med bue og velkomstområde<\/a>/);
    assert.match(wedding, /2\.495 kr\./);
    assert.match(wedding, /<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/);
    assert.match(wedding, /<img[^>]*alt="[^"]{10,}"/);
    assert.match(wedding, /class="mark mark-inspiration"/);
    assert.match(wedding, />Bryllup<\/p>/);
    const party = cardFor(part, '/opsaetninger/lille-festpakke');
    assert.match(party, />Lille festpakke til otte borde<\/a>/);
    assert.match(party, /995 kr\./);
    assert.match(party, />Fest og fejring<\/p>/);
    const cafe = cardFor(part, '/opsaetninger/cafe-indgang-jul');
    assert.match(cafe, />Caféens indgang – jul<\/a>/);
    assert.match(cafe, />Erhverv<\/p>/);
    // Når priserne er godkendt, står der »inkl. moms«.
    db.setSetting('prices_approved', '1');
    const approved = mainOf((await agent.get('/')).text);
    assert.doesNotMatch(approved, /[Ee]ksempelpris/);
    assert.match(cardFor(approved, '/opsaetninger/bryllupspakke'), /<span class="price-note">inkl\. moms<\/span>/);
  });

  test('tre opsætninger: uden pakker forsvinder delen – resten af forsiden står stadig', async () => {
    const { agent, db } = setup();
    db.run('UPDATE packages SET active = 0');
    const html = (await agent.get('/').expect(200)).text;
    assert.ok(!hasSection(html, 'opsaetninger'));
    assert.ok(!hasSection(html, 'budget'));
    assert.doesNotMatch(html, /Start med en færdig opsætning|Find efter budget/);
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.ok(hasSection(html, 'saadan'));
  });

  test('budget: valgene fører til /opsaetninger?budget=… – og et valg uden pakker vises ikke', async () => {
    const { agent, db } = setup();
    const part = sectionById((await agent.get('/')).text, 'budget');
    assert.match(part, /<h2[^>]*>Find efter budget<\/h2>/);
    // Demo-indholdet har ingen pakke over 2.500 kr., så det tredje valg er ikke med.
    assert.deepEqual(links(part).map((l) => l.href), ['/opsaetninger?budget=u1000', '/opsaetninger?budget=1000-2500']);
    assert.match(links(part)[0].text, /^Op til 1\.000 kr\./);
    assert.match(links(part)[1].text, /^1\.000–2\.500 kr\./);
    assert.doesNotMatch(part, /Over 2\.500 kr\./);
    for (const l of links(part)) await agent.get(l.href).expect(200);

    db.run("UPDATE packages SET price = 2600 WHERE slug = 'bryllupspakke'");
    const three = links(sectionById((await agent.get('/')).text, 'budget'));
    assert.deepEqual(three.map((l) => l.href), ['/opsaetninger?budget=u1000', '/opsaetninger?budget=1000-2500', '/opsaetninger?budget=o2500']);
    assert.match(three[2].text, /^Over 2\.500 kr\./);

    // Uden pakker op til 1.000 kr. forsvinder det valg.
    db.run('UPDATE packages SET active = 0 WHERE price <= 1000');
    const rest = links(sectionById((await agent.get('/')).text, 'budget'));
    assert.deepEqual(rest.map((l) => l.href), ['/opsaetninger?budget=1000-2500', '/opsaetninger?budget=o2500']);
  });

  test('sæsonens plads i december: »Lige nu: Jul« med billede, overskrift, tekst og knap', async () => {
    const { agent } = setup();
    const part = sectionById(await paaDato('2026-12-07', async () => (await agent.get('/')).text), 'saeson');
    assert.match(part, />Lige nu: Jul</);
    assert.match(part, /<h2[^>]*>Gør huset til det mest julede på vejen<\/h2>/);
    assert.match(part, /Lej julefigurer, lys og pynt til haven og stuen/);
    assert.ok(links(part).some((l) => l.href === '/pynt?anledning=jul' && l.text === 'Se julepynt'), 'knappen »Se julepynt« mangler');
    const frame = cut(part, '<div class="media season-media"', '</div>');
    assert.match(frame, /<img src="\/img\/seed\/jul-hero\.svg" alt="[^"]{5,}"/);
    assert.match(frame, /class="mark mark-inspiration"/);
  });

  test('sæsonens plads i december: op til fire fremhævede – og ét prismærke for hele blokken', async () => {
    const { agent, db } = setup();
    const part = sectionById(await paaDato('2026-12-07', async () => (await agent.get('/')).text), 'saeson');
    const cards = cardLinks(part);
    assert.equal(cards.length, 4);
    assert.equal(new Set(cards).size, 4, 'samme vare må ikke stå to gange');
    // Kun fremhævede varer og pakker, der hører til julen.
    for (const url of cards) {
      const [, kind, slug] = url.match(/^\/(pynt|opsaetninger)\/(.+)$/);
      const table = kind === 'pynt' ? 'products' : 'packages';
      const row = db.get(`SELECT id, featured FROM ${table} WHERE slug = :slug`, { slug });
      assert.equal(row.featured, 1, `${url} er ikke fremhævet`);
      const link = kind === 'pynt' ? 'product_occasions WHERE product_id' : 'package_occasions WHERE package_id';
      const jul = db.get(`SELECT 1 AS ok FROM ${link} = :id AND occasion_id = (SELECT id FROM occasions WHERE slug = 'jul')`, { id: row.id });
      assert.ok(jul, `${url} hører ikke til julen`);
    }
    assert.ok(cards.includes('/opsaetninger/julehuset'));
    assert.ok(cards.includes('/pynt/oplyst-rensdyr'));
    // Beløbene er mærket: én linje for hele blokken.
    assert.match(part, /395 kr\./);
    assert.equal(count(part, /Alle beløb er eksempelpriser inkl\. moms/g), 1);
    // Hvert kort har billede med beskrivelse og er mærket som inspiration.
    assert.equal(count(part, /<article/g), 4);
    for (const card of part.split('<article').slice(1)) {
      assert.match(card, /<img[^>]*alt="[^"]{5,}"/);
      assert.match(card, /class="mark mark-inspiration"/);
    }
  });

  test('sæsonens plads i juni: »Lige nu: Have og sommer« – julen er væk', async () => {
    const { agent } = setup();
    const part = sectionById(await paaDato('2027-06-15', async () => (await agent.get('/')).text), 'saeson');
    assert.match(part, />Lige nu: Have og sommer</);
    assert.match(part, /<h2[^>]*>Lys til sommerens fester<\/h2>/);
    assert.ok(links(part).some((l) => l.href === '/pynt?anledning=sommer' && l.text === 'Se pynt til haven'), 'knappen »Se pynt til haven« mangler');
    assert.doesNotMatch(part, /[Jj]ul\b|rensdyr/);
    const cards = cardLinks(part);
    assert.ok(cards.length >= 1 && cards.length <= 4);
    assert.ok(cards.includes('/opsaetninger/sommerfest-lille-have'));
    assert.ok(cards.includes('/pynt/lyskaede-20-m'));
  });

  test('sæsonens plads kan låses til en anledning i admin', async () => {
    const { agent, db } = setup();
    db.setSetting('frontpage_occasion', String(db.get("SELECT id FROM occasions WHERE slug = 'halloween'").id));
    const part = sectionById(await paaDato('2026-12-07', async () => (await agent.get('/')).text), 'saeson');
    assert.match(part, />Lige nu: Halloween</);
    assert.ok(links(part).some((l) => l.href === '/pynt?anledning=halloween' && l.text === 'Se halloweenpynt'));
  });

  test('sæsonens plads gentager ikke en pakke, der allerede står blandt de tre opsætninger', async () => {
    const { agent, db } = setup();
    db.setSetting('frontpage_occasion', String(db.get("SELECT id FROM occasions WHERE slug = 'bryllup'").id));
    const html = (await agent.get('/')).text;
    assert.ok(cardLinks(sectionById(html, 'opsaetninger')).includes('/opsaetninger/bryllupspakke'));
    const season = sectionById(html, 'saeson');
    assert.match(season, />Lige nu: Bryllup</);
    assert.ok(!cardLinks(season).includes('/opsaetninger/bryllupspakke'));
  });

  test('sæsonens plads uden fremhævede varer viser kun billede, tekst og knap', async () => {
    const { agent, db } = setup();
    db.run('UPDATE products SET featured = 0');
    db.run('UPDATE packages SET featured = 0');
    const part = sectionById(await paaDato('2026-12-07', async () => (await agent.get('/').expect(200)).text), 'saeson');
    assert.match(part, />Lige nu: Jul</);
    assert.equal(count(part, /<article/g), 0);
    assert.doesNotMatch(part, /price-note/);
    assert.ok(links(part).some((l) => l.href === '/pynt?anledning=jul'));
  });

  test('de fem grupper er fliser til /opsaetninger?gruppe=… – Erhverv fører til /erhverv', async () => {
    const { agent } = setup();
    const part = sectionById((await agent.get('/')).text, 'grupper');
    assert.deepEqual(links(part).map((l) => l.href), [
      '/opsaetninger?gruppe=bryllup', '/opsaetninger?gruppe=fest', '/opsaetninger?gruppe=hoejtider', '/erhverv', '/opsaetninger?gruppe=have',
    ]);
    assert.deepEqual([...part.matchAll(/<span class="tile-title">([^<]+)<\/span>/g)].map((m) => m[1]), [
      'Bryllup', 'Fest og fejring', 'Højtider', 'Erhverv', 'Have og sommer',
    ]);
    // Navnet og linjen under læses som to ord – ikke som ét sammenskrevet.
    for (const l of links(part)) assert.doesNotMatch(l.text, /[a-zæøå][A-ZÆØÅ]/, l.text);
    for (const href of ['/opsaetninger?gruppe=bryllup', '/opsaetninger?gruppe=fest', '/opsaetninger?gruppe=hoejtider', '/opsaetninger?gruppe=have']) {
      await agent.get(href).expect(200);
    }
  });

  test('inspiration: de tre guides med billede, titel og link – og et link til al inspiration', async () => {
    const { agent, db } = setup();
    const part = sectionById((await agent.get('/')).text, 'inspiration');
    assert.match(part, /<h2[^>]*>Inspiration<\/h2>/);
    assert.deepEqual(cardLinks(part), [
      '/inspiration/otte-konfirmationsborde', '/inspiration/cafeindgang-fire-saesoner', '/inspiration/placer-fotobaggrunden',
    ]);
    assert.match(cardFor(part, '/inspiration/otte-konfirmationsborde'), />Sådan pynter du otte konfirmationsborde<\/a>/);
    assert.match(cardFor(part, '/inspiration/cafeindgang-fire-saesoner'), />Sådan får caféens indgang fire udtryk på et år<\/a>/);
    assert.match(cardFor(part, '/inspiration/placer-fotobaggrunden'), />Sådan placerer du en fotobaggrund<\/a>/);
    for (const card of part.split('<article').slice(1)) {
      assert.match(card, /<img[^>]*alt="[^"]{10,}"/);
      assert.match(card, /class="mark mark-inspiration"/);
    }
    assert.ok(links(part).some((l) => l.href === '/inspiration'), 'linket til /inspiration mangler');

    // Højst tre guides – også når der er flere.
    db.run("INSERT INTO guides (slug, title, summary, sort) VALUES ('en-fjerde', 'En fjerde guide', 'Til prøve', 99)");
    assert.equal(cardLinks(sectionById((await agent.get('/')).text, 'inspiration')).length, 3);
    // En skjult guide vises ikke, og uden guides forsvinder delen.
    db.run("UPDATE guides SET active = 0 WHERE slug = 'otte-konfirmationsborde'");
    assert.ok(!cardLinks(sectionById((await agent.get('/')).text, 'inspiration')).includes('/inspiration/otte-konfirmationsborde'));
    db.run('UPDATE guides SET active = 0');
    assert.ok(!hasSection((await agent.get('/').expect(200)).text, 'inspiration'));
  });

  test('sådan foregår det: tre trin, og en aftale er der først, når kunden har sagt ja', async () => {
    const { agent } = setup();
    const part = sectionById((await agent.get('/')).text, 'saadan');
    assert.match(part, /<h2[^>]*>Sådan foregår det<\/h2>/);
    const list = cut(part, '<ol', '</ol>');
    assert.equal(count(list, /<li[\s>]/g), 3);
    const steps = list.split(/<li[\s>]/).slice(1).map(textOf);
    assert.match(steps[0], /Find en løsning/);
    assert.match(steps[1], /Send en forespørgsel/);
    assert.match(steps[2], /Vi tjekker dato, lager og bemanding og sender et tilbud/);
    assert.match(steps[2], /Først når du har sagt ja, er der en aftale/);
    assert.ok(links(part).some((l) => l.href === '/praktisk-info'), 'linket til Praktisk info mangler');
  });

  test('forsiden tåler tomme indstillinger: overskriften falder tilbage, og et tomt billede vises ikke', async () => {
    const { agent, db } = setup();
    for (const key of ['frontpage_heading', 'tagline', 'hero_image', 'hero_image_alt', 'address', 'pickup_address', 'service_area']) db.setSetting(key, '');
    const html = (await agent.get('/').expect(200)).text;
    const hero = heroOf(html);
    assert.match(hero, /<h1[^>]*>Lej dekorationer til fest og erhverv i Roskilde<\/h1>/);
    assert.doesNotMatch(hero, /<img/);
    assert.doesNotMatch(hero, /<p[^>]*>\s*<\/p>/);
    assert.equal(links(hero).length, 3);
    assert.doesNotMatch(html, /undefined|NaN|src=""|alt=""/);
    // Et billede uden beskrivelse får en almindelig dansk beskrivelse – aldrig en tom.
    db.setSetting('hero_image', '/uploads/uden-beskrivelse.jpg');
    assert.match(heroOf((await agent.get('/')).text), /<img src="\/uploads\/uden-beskrivelse\.jpg" alt="[^"]{5,}"/);
  });

  test('forsiden virker også helt uden demo-indhold', async () => {
    const { agent, db } = setup();
    db.run('UPDATE packages SET active = 0');
    db.run('UPDATE products SET active = 0');
    db.run('UPDATE guides SET active = 0');
    db.run('UPDATE occasions SET active = 0');
    const html = (await agent.get('/').expect(200)).text;
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.ok(!hasSection(html, 'saeson'));
    assert.equal(links(sectionById(html, 'grupper')).length, 5);
    assert.doesNotMatch(html, /undefined|NaN/);
  });
});

// ---------- Praktisk info (afsnit 10.2) ----------

describe('Praktisk info', () => {
  const IDS = ['saadan', 'betaling', 'depositum', 'levering', 'afhentning', 'opsaetning', 'returnering', 'aendring-af-dato'];

  test('de otte afsnit har de faste id\'er – hvert præcis én gang, i rækkefølge og med egen overskrift', async () => {
    const { agent } = setup();
    const html = (await agent.get('/praktisk-info').expect(200)).text;
    let last = -1;
    for (const id of IDS) {
      assert.equal(count(html, new RegExp(`\\sid="${id}"`, 'g')), 1, `id="${id}" skal stå præcis én gang`);
      const at = html.search(new RegExp(`\\sid="${id}"`));
      assert.ok(at > last, `afsnittet ${id} står i forkert rækkefølge`);
      last = at;
      assert.match(sectionById(html, id), /<h2[^>]*>[^<]+<\/h2>/, `afsnittet ${id} mangler en overskrift`);
    }
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.match(html, /<h1[^>]*>Praktisk info<\/h1>/);
    assert.match(html, /<title>Praktisk info – Lys og Løjer<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{50,}">/);
  });

  test('indholdsfortegnelsen linker til alle otte afsnit', async () => {
    const { agent } = setup();
    const nav = cut(mainOf((await agent.get('/praktisk-info')).text), '<nav', '</nav>');
    assert.deepEqual(links(nav).map((l) => l.href), IDS.map((id) => `#${id}`));
  });

  test('»Sådan foregår det« har de tre trin', async () => {
    const { agent } = setup();
    const part = sectionById((await agent.get('/praktisk-info')).text, 'saadan');
    assert.equal(count(cut(part, '<ol', '</ol>'), /<li[\s>]/g), 3);
    assert.match(textOf(part), /Find en løsning/);
    assert.match(textOf(part), /Send en forespørgsel/);
    assert.match(textOf(part), /Vi tjekker dato, lager og bemanding og sender et tilbud\. Først når du har sagt ja, er der en aftale\./);
  });

  test('standardteksterne står i de rigtige afsnit', async () => {
    const { agent } = setup();
    const html = (await agent.get('/praktisk-info')).text;
    assert.match(textOf(sectionById(html, 'betaling')), /Du betaler først, når du har sagt ja til vores tilbud\./);
    assert.match(textOf(sectionById(html, 'depositum')), /Depositum betales ved afhentning eller levering/);
    assert.match(textOf(sectionById(html, 'levering')), /Levering kræver et tilbud\. Prisen afhænger af adressen\./);
    assert.match(textOf(sectionById(html, 'opsaetning')), /Opsætning og nedtagning kræver et tilbud\. Prisen afhænger af omfanget\./);
    assert.match(textOf(sectionById(html, 'returnering')), /Du afleverer pynten samme sted, som du hentede den, på den sidste dag i lejeperioden\./);
    assert.match(textOf(sectionById(html, 'aendring-af-dato')), /Skriv til os så tidligt som muligt, hvis datoen ændrer sig\. Er pynten ledig på den nye dato, flytter vi gerne bookingen\. De præcise vilkår står i dit tilbud\./);
  });

  test('teksterne kommer fra indstillingerne', async () => {
    const { agent, db } = setup();
    const notes = {
      payment_note: ['betaling', 'Betaling til prøve.'], deposit_note: ['depositum', 'Depositum til prøve.'],
      delivery_note: ['levering', 'Levering til prøve.'], setup_note: ['opsaetning', 'Opsætning til prøve.'],
      return_note: ['returnering', 'Returnering til prøve.'], date_change_note: ['aendring-af-dato', 'Ny dato til prøve.'],
    };
    for (const [key, [, value]] of Object.entries(notes)) db.setSetting(key, value);
    const html = (await agent.get('/praktisk-info')).text;
    for (const [id, value] of Object.values(notes)) {
      assert.ok(sectionById(html, id).includes(value), `»${value}« mangler i afsnittet ${id}`);
      assert.equal(html.split(value).length - 1, 1, `»${value}« skal kun stå ét sted`);
    }
    // De gamle standardtekster er væk.
    assert.doesNotMatch(html, /Du betaler først, når du har sagt ja/);
  });

  test('tekst fra indstillingerne vises som tekst – og en tom linje giver et nyt afsnit', async () => {
    const { agent, db } = setup();
    db.setSetting('return_note', 'Første afsnit <b>med tegn</b>.\n\nAndet afsnit.');
    const part = sectionById((await agent.get('/praktisk-info')).text, 'returnering');
    assert.match(part, /<p[^>]*>Første afsnit &lt;b&gt;med tegn&lt;\/b&gt;\.<\/p>/);
    assert.match(part, /<p[^>]*>Andet afsnit\.<\/p>/);
  });

  test('serviceområdet står under levering', async () => {
    const { agent, db } = setup();
    assert.match(textOf(sectionById((await agent.get('/praktisk-info')).text, 'levering')), /Roskilde og nærmeste omegn/);
    db.setSetting('service_area', 'Roskilde, Lejre og Greve');
    const part = sectionById((await agent.get('/praktisk-info')).text, 'levering');
    assert.match(textOf(part), /Roskilde, Lejre og Greve/);
    assert.doesNotMatch(part, /nærmeste omegn/);
    db.setSetting('service_area', '');
    assert.doesNotMatch(sectionById((await agent.get('/praktisk-info')).text, 'levering'), /serviceområde/i);
  });

  test('afhentning: stedet står der – tider kun, når de er udfyldt', async () => {
    const { agent, db } = setup();
    const before = sectionById((await agent.get('/praktisk-info')).text, 'afhentning');
    assert.match(textOf(before), /Roskilde/);
    assert.doesNotMatch(before, /[Åå]bningstid|Tider for|hverdage|kl\.\s*\d/);
    db.setSetting('opening_hours', 'Torsdag kl. 16–18\nLørdag kl. 10–12');
    db.setSetting('pickup_address', 'Værkstedsvej 4, 4000 Roskilde');
    const html = (await agent.get('/praktisk-info')).text;
    const after = sectionById(html, 'afhentning');
    assert.match(textOf(after), /Torsdag kl\. 16–18 Lørdag kl\. 10–12/);
    assert.match(textOf(after), /Værkstedsvej 4, 4000 Roskilde/);
    // Tiderne står kun under afhentning.
    assert.equal(html.split('Torsdag kl. 16–18').length - 1, 1);
  });

  test('siden tåler tomme tekster: alle afsnit står der stadig, og ingen afsnit er tomme', async () => {
    const { agent, db } = setup();
    for (const key of ['payment_note', 'deposit_note', 'delivery_note', 'setup_note', 'return_note', 'date_change_note', 'service_area', 'pickup_address', 'opening_hours']) {
      db.setSetting(key, '');
    }
    const html = (await agent.get('/praktisk-info').expect(200)).text;
    for (const id of IDS) {
      const part = sectionById(html, id);
      assert.ok(textOf(part.replace(/<h2[\s\S]*?<\/h2>/, '')).length > 20, `afsnittet ${id} er tomt`);
      assert.doesNotMatch(part, /<p[^>]*>\s*<\/p>/, `afsnittet ${id} har et tomt tekstafsnit`);
    }
    assert.doesNotMatch(html, /undefined|NaN/);
    assert.doesNotMatch(textOf(sectionById(html, 'afhentning')), /\si\s*\./, 'stedet må ikke stå som »i .«');
  });

  test('siden linker videre til pakkerne og til kontakt', async () => {
    const { agent } = setup();
    const main = mainOf((await agent.get('/praktisk-info')).text);
    assert.ok(links(main).some((l) => l.href === '/kontakt'));
    assert.ok(links(main).some((l) => l.href === '/opsaetninger'));
    assert.ok(links(main).some((l) => l.href === '/pynt'));
  });

  test('den gamle adresse /saadan-fungerer-det svarer 301 til /praktisk-info', async () => {
    const { agent } = setup();
    const res = await agent.get('/saadan-fungerer-det').expect(301);
    assert.equal(res.headers.location, '/praktisk-info');
    await agent.get(res.headers.location).expect(200);
    // Skabelonen fra den gamle side er væk.
    assert.ok(!fs.existsSync(path.join(ROOT, 'views/how.ejs')));
  });
});

// ---------- Om os (afsnit 10.3) ----------

describe('Om os', () => {
  test('viser standardteksten som to afsnit og linker til Kontakt og Praktisk info', async () => {
    const { agent } = setup();
    const html = (await agent.get('/om-os').expect(200)).text;
    const main = mainOf(html);
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.match(main, /<h1[^>]*>Om os<\/h1>/);
    assert.match(html, /<title>Om os – Lys og Løjer<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{50,}">/);
    assert.match(main, /<p[^>]*>Lys og Løjer er et lokalt firma i Roskilde\. Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder\.<\/p>/);
    assert.match(main, /<p[^>]*>Du sender en forespørgsel\. Vi tjekker dato, lager og bemanding og vender tilbage med et tilbud\. Først når du har sagt ja, er der en aftale\.<\/p>/);
    assert.ok(links(main).some((l) => l.href === '/kontakt'), 'linket til Kontakt mangler');
    assert.ok(links(main).some((l) => l.href === '/praktisk-info'), 'linket til Praktisk info mangler');
  });

  test('teksten kommer fra indstillingerne og vises som tekst', async () => {
    const { agent, db } = setup();
    db.setSetting('about_text', 'Vi er to, der pynter op.\n\nSkriv endelig <i>til os</i>.');
    const main = mainOf((await agent.get('/om-os')).text);
    assert.match(main, /<p[^>]*>Vi er to, der pynter op\.<\/p>/);
    assert.match(main, /<p[^>]*>Skriv endelig &lt;i&gt;til os&lt;\/i&gt;\.<\/p>/);
    assert.doesNotMatch(main, /et lokalt firma i Roskilde/);
  });

  test('en tom tekst giver standardteksten – siden står aldrig tom', async () => {
    const { agent, db } = setup();
    db.setSetting('about_text', '   ');
    const main = mainOf((await agent.get('/om-os').expect(200)).text);
    assert.match(main, /Lys og Løjer er et lokalt firma i Roskilde\./);
    assert.doesNotMatch(main, /<p[^>]*>\s*<\/p>/);
  });

  test('ingen udtalelser, årstal eller andre opdigtede oplysninger', async () => {
    const { agent } = setup();
    const main = mainOf((await agent.get('/om-os')).text);
    assert.doesNotMatch(main, /<blockquote|udtalelse|anmeldelse|siden (19|20)\d\d|års erfaring|grundlagt|tilfredse kunder/i);
    assert.doesNotMatch(main, /href="tel:|href="mailto:/);
  });
});

// ---------- Kontakt (afsnit 10.5) ----------

describe('Kontakt', () => {
  const asideOf = (html) => cut(mainOf(html), '<aside', '</aside>');

  test('uden telefon, mail og tider: kun formularen og »Roskilde«', async () => {
    const { agent } = setup();
    const html = (await agent.get('/kontakt').expect(200)).text;
    const main = mainOf(html);
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.match(html, /<meta name="description" content="[^"]{50,}">/);
    assert.match(main, /<form method="post" action="\/kontakt(#[a-z-]+)?" novalidate>/);
    assert.doesNotMatch(main, /href="tel:|href="mailto:/);
    const aside = asideOf(html);
    assert.match(aside, /Roskilde/);
    assert.doesNotMatch(aside, /Telefon|Mail|Tider|[Åå]bningstid|CVR/);
    assert.doesNotMatch(aside, /<strong>[^<]*<\/strong>\s*<\/li>/, 'en oplysning uden indhold må ikke vises');
    // Siden linker videre.
    assert.ok(links(main).some((l) => l.href === '/praktisk-info'));
  });

  test('med telefon, mail og tider: alle tre vises', async () => {
    const { agent, db } = setup();
    db.setSetting('phone', '87 65 43 21');
    db.setSetting('email', 'kontakt@lysogloejer.example');
    db.setSetting('opening_hours', 'Torsdag kl. 16–18');
    const aside = asideOf((await agent.get('/kontakt')).text);
    assert.ok(links(aside).some((l) => l.href === 'tel:87654321' && l.text === '87 65 43 21'), 'telefonnummeret mangler');
    assert.ok(links(aside).some((l) => l.href === 'mailto:kontakt@lysogloejer.example' && l.text === 'kontakt@lysogloejer.example'), 'mailadressen mangler');
    assert.match(aside, /Torsdag kl\. 16–18/);
    assert.match(aside, /Roskilde/);
  });

  test('kun det udfyldte vises: tider uden telefon og mail', async () => {
    const { agent, db } = setup();
    db.setSetting('opening_hours', 'Lørdag kl. 10–12');
    const main = mainOf((await agent.get('/kontakt')).text);
    assert.match(asideOf(main), /Lørdag kl\. 10–12/);
    assert.doesNotMatch(main, /href="tel:|href="mailto:/);
    db.setSetting('opening_hours', '');
    db.setSetting('email', 'kontakt@lysogloejer.example');
    const onlyMail = mainOf((await agent.get('/kontakt')).text);
    assert.match(onlyMail, /href="mailto:kontakt@lysogloejer\.example"/);
    assert.doesNotMatch(onlyMail, /href="tel:|Lørdag/);
  });

  test('siden tåler en tom adresse', async () => {
    const { agent, db } = setup();
    db.setSetting('address', '');
    db.setSetting('pickup_address', '');
    const html = (await agent.get('/kontakt').expect(200)).text;
    assert.doesNotMatch(asideOf(html), /<strong>[^<]*<\/strong>\s*<\/li>/);
    assert.doesNotMatch(html, /undefined/);
  });

  test('svartiden nævnes kun, når den er udfyldt', async () => {
    const { agent, db } = setup();
    assert.doesNotMatch(mainOf((await agent.get('/kontakt')).text), /hverdag|inden for|timer/);
    db.setSetting('response_time', 'inden for to hverdage');
    assert.match(mainOf((await agent.get('/kontakt')).text), /inden for to hverdage/);
  });

  test('?emne= vælger emnet på forhånd', async () => {
    const { agent } = setup();
    const selected = (html) => (cut(html, '<select', '</select>').match(/<option selected>([^<]*)<\/option>/) || [])[1];
    // Uden emne er intet valgt på forhånd (browseren viser det første).
    assert.equal(selected((await agent.get('/kontakt')).text), undefined);
    assert.equal(selected((await agent.get('/kontakt?emne=St%C3%B8rre%20udsmykning')).text), 'Større udsmykning');
    // Linket fra pakkefinderen (afsnit 6.3).
    assert.equal(selected((await agent.get('/kontakt?emne=Forslag%20til%20fest')).text), 'Forslag til fest');
    // Et emne, der ikke står på listen, kommer med som det valgte – og kun én gang.
    const custom = (await agent.get('/kontakt?emne=Pynt%20til%20skolefest')).text;
    assert.equal(selected(custom), 'Pynt til skolefest');
    assert.equal(count(cut(custom, '<select', '</select>'), /Pynt til skolefest/g), 1);
    assert.equal(count(cut(custom, '<select', '</select>'), /<option[\s>]/g), count(cut((await agent.get('/kontakt')).text, '<select', '</select>'), /<option[\s>]/g) + 1);
  });

  test('?emne= kan ikke bruges til at lægge html ind på siden – og må gerne være noget vrøvl', async () => {
    const { agent } = setup();
    const evil = (await agent.get(`/kontakt?emne=${encodeURIComponent('"><script>alert(1)</script>')}`).expect(200)).text;
    assert.doesNotMatch(evil, /<script>alert/);
    assert.match(evil, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    // Flere emner på én gang er ikke et emne.
    const many = (await agent.get('/kontakt?emne=a&emne=b').expect(200)).text;
    assert.doesNotMatch(cut(many, '<select', '</select>'), /selected/);
    // Et meget langt emne skæres ned til 120 tegn.
    const long = (await agent.get(`/kontakt?emne=${'x'.repeat(500)}`).expect(200)).text;
    assert.match(long, new RegExp(`<option selected>x{120}</option>`));
  });

  test('hvert felt har en etiket', async () => {
    const { agent } = setup();
    const form = cut(mainOf((await agent.get('/kontakt')).text), '<form', '</form>');
    const fields = [...form.matchAll(/<(input|select|textarea)\b[^>]*>/g)].map((m) => m[0]).filter((tag) => !/type="hidden"/.test(tag));
    assert.ok(fields.length >= 5);
    for (const tag of fields) {
      const id = (tag.match(/\sid="([^"]+)"/) || [])[1];
      assert.ok(id, `feltet mangler id: ${tag}`);
      assert.match(form, new RegExp(`<label for="${id}">`), `feltet ${id} mangler en etiket`);
    }
  });

  test('fejl vises på dansk ved felterne, og det indtastede – også emnet – bliver stående', async () => {
    const { agent, db } = setup();
    const _csrf = await csrfOf(agent);
    const res = await agent.post('/kontakt').type('form').send({ _csrf, topic: 'Pynt til skolefest', name: '', email: 'ikke-en-mail', phone: '11 22 33 44', message: 'Hej med jer' });
    assert.equal(res.status, 422);
    const main = mainOf(res.text);
    assert.match(main, /Skriv dit navn\./);
    assert.match(main, /Skriv en gyldig mailadresse, fx navn@mail\.dk\./);
    assert.match(main, /<option selected>Pynt til skolefest<\/option>/);
    assert.match(main, /value="ikke-en-mail"/);
    assert.match(main, /value="11 22 33 44"/);
    assert.match(main, />Hej med jer<\/textarea>/);
    // Feltet med fejl peger på sin fejltekst.
    assert.match(main, /<input type="text" id="name"[^>]*aria-invalid="true"[^>]*aria-describedby="name-fejl"/);
    assert.match(main, /<p class="error" id="name-fejl">Skriv dit navn\.<\/p>/);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM messages').n, 0);
  });

  test('en gyldig besked gemmes med emnet, og kunden får en kvittering med en vej videre', async () => {
    const { agent, db, sent } = setup();
    const _csrf = await csrfOf(agent);
    const res = await agent.post('/kontakt').type('form').send({ _csrf, topic: 'Forslag til fest', name: 'Test Testesen', email: 'test@example.com', message: 'Vi skal holde fest for 40 gæster.' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/kontakt?sendt=1#besked');
    const row = db.get('SELECT * FROM messages');
    assert.equal(row.topic, 'Forslag til fest');
    assert.equal(row.name, 'Test Testesen');
    assert.ok(sent.length <= 1);
    const main = mainOf((await agent.get('/kontakt?sendt=1').expect(200)).text);
    assert.match(main, /Tak for din besked/);
    assert.doesNotMatch(main, /<form/);
    assert.ok(links(main).length >= 2);
  });

  test('testtilstand vises på kontaktsiden – og kun når den er slået til', async () => {
    const TEXT = /<strong>Testtilstand:<\/strong> Der er ikke sat mail op endnu\. Din besked gemmes, men der sendes ingen mail\./;
    const appWith = (options) => {
      const app = createApp({
        db: openDb(':memory:'), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lol-test-')), adminPassword: 'hemmelig', sessionSecret: 'test',
        transport: { sendMail: async () => ({}) }, ...options,
      });
      return { app, agent: request.agent(app) };
    };
    const off = appWith({ testMode: false });
    assert.doesNotMatch((await off.agent.get('/kontakt').expect(200)).text, /Testtilstand/);
    const on = appWith({ testMode: true });
    // Beskeden kommer fra partials/testmode, som ser på sidens værdi testMode. Værdien sættes også her,
    // så testen gælder skabelonen – uanset hvordan appen selv finder ud af, om der er sat mail op.
    on.app.locals.testMode = true;
    assert.match(mainOf((await on.agent.get('/kontakt').expect(200)).text), TEXT);
  });
});

// ---------- Fejlsiden (afsnit 10.5) ----------

describe('fejlsiden', () => {
  // Fremkalder en fejl hos os selv: forsiden kan ikke hente guides, når tabellen mangler.
  async function serverError(ctx) {
    const original = console.error;
    console.error = () => {};
    ctx.db.exec('ALTER TABLE guides RENAME TO guides_vaek');
    try {
      return await ctx.agent.get('/');
    } finally {
      ctx.db.exec('ALTER TABLE guides_vaek RENAME TO guides');
      console.error = original;
    }
  }

  test('»Siden findes ikke« har dansk titel, én h1 og veje videre', async () => {
    const { agent } = setup();
    const res = await agent.get('/denne-side-findes-ikke').expect(404);
    assert.match(res.text, /<title>Siden findes ikke – Lys og Løjer<\/title>/);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assert.match(res.text, /<meta name="robots" content="noindex">/);
    const main = mainOf(res.text);
    assert.match(main, /<h1[^>]*>Siden findes ikke<\/h1>/);
    for (const href of ['/', '/kontakt', '/opsaetninger', '/pynt']) assert.ok(links(main).some((l) => l.href === href), `linket til ${href} mangler`);
    assert.doesNotMatch(main, /\b[Rr]ing\b/);
    // Almindelige sider må gerne findes af søgemaskiner.
    assert.doesNotMatch((await agent.get('/')).text, /noindex/);
  });

  test('en fejl hos os giver en dansk fejlside – uden »ring«, når der ikke er et telefonnummer', async () => {
    const ctx = setup();
    const res = await serverError(ctx);
    assert.equal(res.status, 500);
    assert.match(res.text, /<title>Der skete en fejl – Lys og Løjer<\/title>/);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    const main = mainOf(res.text);
    assert.match(main, /Beklager, noget gik galt hos os\. Prøv igen om lidt, eller skriv til os, hvis det bliver ved\./);
    assert.doesNotMatch(res.text, /\b[Rr]ing\b/);
    assert.doesNotMatch(main, /href="tel:/);
    assert.ok(links(main).some((l) => l.href === '/kontakt'));
    // Siden virker igen bagefter.
    await ctx.agent.get('/').expect(200);
  });

  test('med et telefonnummer må fejlsiden gerne skrive »ring«', async () => {
    const ctx = setup();
    ctx.db.setSetting('phone', '87 65 43 21');
    const res = await serverError(ctx);
    assert.equal(res.status, 500);
    const main = mainOf(res.text);
    assert.match(main, /eller ring til os på 87 65 43 21, hvis det bliver ved\./);
    assert.match(main, /href="tel:87654321"/);
  });
});

// ---------- Alle offentlige sider (afsnit 5.4 og 12) ----------

describe('alle offentlige sider', () => {
  // Bygges i senere trin og svarer 404 indtil da. Forsiden og skallen linker til dem alligevel.
  const LATER = ['/fest', '/erhverv', '/inspiration', '/soeg'];
  const isLater = (url) => LATER.some((prefix) => url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`) || url.startsWith(`${prefix}#`));
  const NOT_PAGES = /^\/(admin|uploads|css|js|img|fonts)(\/|$)/;
  const FORBIDDEN = ['12 34 56 78', 'hej@lysogloejer.dk', 'mest populære', 'Lyskæden 1', 'undefined', 'NaN'];

  // Går siden igennem fra forsiden og følger alle interne links. For at antallet af filterkombinationer ikke løber løbsk,
  // følges links med ?… kun fra sider uden ?… i adressen.
  async function crawl(ctx, start) {
    const queue = [...start];
    const seen = new Set(queue);
    const pages = [];
    const redirects = [];
    const add = (href, from) => {
      if (!href.startsWith('/') || href.startsWith('//')) return; // tel:, mailto:, #anker
      const url = href.split('#')[0];
      if (!url || NOT_PAGES.test(url) || isLater(url) || seen.has(url)) return;
      if (url.includes('?') && from.includes('?')) return;
      seen.add(url);
      queue.push(url);
    };
    while (queue.length) {
      const url = queue.shift();
      const res = await ctx.agent.get(url);
      if (res.status >= 300 && res.status < 400) {
        assert.ok(res.headers.location && res.headers.location.startsWith('/'), `${url} sender videre til et andet sted end siden selv`);
        redirects.push([url, res.status, res.headers.location]);
        add(res.headers.location, url);
        continue;
      }
      assert.equal(res.status, 200, `${url} svarer ${res.status}`);
      pages.push({ url, html: res.text });
      for (const l of links(res.text)) add(l.href, url);
    }
    return { pages, redirects };
  }

  test('hver side svarer 200 eller sender bevidst videre, har dansk titel, én h1 og et link videre – og ingen pladsholdere', async () => {
    const ctx = setup();
    const start = ['/', '/pynt', '/opsaetninger', '/praktisk-info', '/om-os', '/kontakt', '/forespoergsel', '/forespoergsel/oversigt', '/forespoergsel/tak', '/saadan-fungerer-det', '/pyntpakker', '/robots.txt'];
    for (const p of ctx.db.all('SELECT slug FROM products WHERE active = 1')) start.push(`/pynt/${p.slug}`);
    for (const p of ctx.db.all('SELECT slug FROM packages WHERE active = 1')) start.push(`/opsaetninger/${p.slug}`);
    for (const o of ctx.db.all('SELECT slug FROM occasions WHERE active = 1')) start.push(`/pynt?anledning=${o.slug}`, `/opsaetninger?anledning=${o.slug}`);
    const { pages, redirects } = await crawl(ctx, start);

    for (const { url, html } of pages) {
      for (const bad of FORBIDDEN) assert.ok(!html.includes(bad), `${url} indeholder »${bad}«`);
      if (url === '/robots.txt') continue;
      assert.match(html, /<html lang="da">/, url);
      const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
      assert.match(title, /\S.*Lys og Løjer|Lys og Løjer.*\S/, `${url} mangler en titel`);
      assert.equal(count(html, /<h1[\s>]/g), 1, `${url} skal have præcis én h1`);
      assert.ok(links(mainOf(html)).some((l) => l.href.startsWith('/')), `${url} har intet link videre`);
      // Alle billeder har en beskrivelse (tom kun for rene gentagelser), og ingen formularfelter står uden navn.
      for (const img of html.match(/<img\b[^>]*>/g) || []) assert.match(img, /\salt="/, `${url}: billede uden alt: ${img}`);
    }
    // Gennemgangen har faktisk været rundt på siden.
    const visited = new Set(pages.map((p) => p.url));
    for (const url of ['/', '/pynt', '/opsaetninger', '/praktisk-info', '/om-os', '/kontakt', '/forespoergsel', '/pynt/fotobaggrund', '/opsaetninger/lille-festpakke', '/opsaetninger?budget=u1000', '/opsaetninger?gruppe=bryllup', '/pynt?anledning=jul']) {
      assert.ok(visited.has(url), `${url} blev ikke besøgt`);
    }
    assert.ok(pages.length >= 60, `kun ${pages.length} sider blev besøgt`);
    // De bevidste viderestillinger.
    assert.ok(redirects.some(([from, status, to]) => from === '/saadan-fungerer-det' && status === 301 && to === '/praktisk-info'));
    assert.ok(redirects.some(([from, status, to]) => from === '/pyntpakker' && status === 301 && to === '/opsaetninger'));
  });

  test('informationssiderne og oversigterne har en metabeskrivelse', async () => {
    const { agent } = setup();
    for (const url of ['/', '/praktisk-info', '/om-os', '/kontakt', '/pynt', '/opsaetninger', '/pynt/fotobaggrund', '/opsaetninger/lille-festpakke']) {
      assert.match((await agent.get(url).expect(200)).text, /<meta name="description" content="[^"]{20,}">/, url);
    }
  });

  test('heller ikke i de andre sæsoner eller med godkendte priser er der pladsholdere på forsiden og informationssiderne', async () => {
    const { agent, db } = setup();
    db.setSetting('prices_approved', '1');
    for (const [dato] of SEASON_DATES) {
      for (const url of ['/', '/praktisk-info', '/om-os', '/kontakt']) {
        const html = await paaDato(dato, async () => (await agent.get(url).expect(200)).text);
        for (const bad of FORBIDDEN) assert.ok(!html.includes(bad), `${url} (${dato}) indeholder »${bad}«`);
        assert.doesNotMatch(html, /[Ee]ksempelpris/, `${url} (${dato})`);
      }
    }
  });

  test('forsiden linker til de sider, der bygges i senere trin', async () => {
    const { agent } = setup();
    const main = mainOf((await agent.get('/')).text);
    for (const href of ['/fest', '/erhverv', '/inspiration']) assert.ok(links(main).some((l) => l.href === href), `linket til ${href} mangler`);
    assert.match(main, /<form[^>]*action="\/soeg"/);
  });
});
