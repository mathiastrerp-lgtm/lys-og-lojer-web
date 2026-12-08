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
  test('menuen har de otte punkter med de rigtige adresser – i den rækkefølge, og »Få et tilbud« er en knap', async () => {
    const { agent } = setup();
    const res = await agent.get('/').expect(200);
    const nav = cut(headerOf(res.text), '<nav', '</nav>');
    assert.deepEqual(links(nav), [
      { href: '/pynt?anledning=paaske', text: 'Påskepynt' },
      { href: '/opsaetninger', text: 'Pakker' },
      { href: '/pynt', text: 'Al pynt' },
      { href: '/erhverv', text: 'Butik og erhverv' },
      { href: '/inspiration', text: 'Inspiration' },
      { href: '/praktisk-info', text: 'Praktisk info' },
      { href: '/om-os', text: 'Om os' },
      { href: '/tilbud', text: 'Få et tilbud' },
    ]);
    assert.match(nav, /<a class="btn btn-primary[^"]*" href="\/tilbud"/);
  });

  test('menuen står på alle sider – også på fejlsiden', async () => {
    const { agent } = setup();
    for (const url of ['/pynt', '/opsaetninger', '/kontakt', '/praktisk-info', '/om-os', '/forespoergsel']) {
      const res = await agent.get(url).expect(200);
      assert.equal(links(cut(headerOf(res.text), '<nav', '</nav>')).length, 8, url);
    }
    const missing = await agent.get('/denne-side-findes-ikke').expect(404);
    assert.equal(links(cut(headerOf(missing.text), '<nav', '</nav>')).length, 8);
    assert.match(footerOf(missing.text), /href="\/kontakt"/);
  });

  test('den side, man står på, er markeret i menuen', async () => {
    const { agent } = setup();
    const pynt = headerOf((await agent.get('/pynt')).text);
    assert.match(pynt, /<a href="\/pynt" aria-current="page">Al pynt<\/a>/);
    assert.equal(pynt.match(/aria-current="page"/g).length, 1);
    // Påskepynten har sit eget menupunkt: så er det det, der er markeret – og ikke »Al pynt«.
    const paaske = headerOf((await agent.get('/pynt?anledning=paaske')).text);
    assert.match(paaske, /<a href="\/pynt\?anledning=paaske" aria-current="page">Påskepynt<\/a>/);
    assert.equal(paaske.match(/aria-current="page"/g).length, 1);
    const tilbud = headerOf((await agent.get('/tilbud')).text);
    assert.match(tilbud, /href="\/tilbud" aria-current="page">Få et tilbud<\/a>/);
    const info = headerOf((await agent.get('/praktisk-info')).text);
    assert.match(info, /<a href="\/praktisk-info" aria-current="page">Praktisk info<\/a>/);
    const about = headerOf((await agent.get('/om-os')).text);
    assert.match(about, /<a href="\/om-os" aria-current="page">Om os<\/a>/);
    assert.equal(about.match(/aria-current="page"/g).length, 1);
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
    assert.match(headerOf(res.text), /<a class="logo" href="\/" aria-label="Pyntvognen – til forsiden">/);
    assert.match(res.text, /<a class="skip[^"]*" href="#indhold">/);
    assert.match(res.text, /<main id="indhold"/);
  });

  test('Pyntvognens logo står i sidehovedet og sidefoden, og ikonet i fanen er vognen', async () => {
    const { agent } = setup();
    const res = await agent.get('/');
    assert.match(headerOf(res.text), /<img class="logo-img" src="\/img\/logo\/pyntvognen\.png" alt="Pyntvognen" width="641" height="160">/);
    // Sidefoden er mørkegrøn og har den lyse udgave.
    assert.match(footerOf(res.text), /<img class="logo-img" src="\/img\/logo\/pyntvognen-lys\.png" alt="Pyntvognen"/);
    assert.match(res.text, /<link rel="icon" href="\/img\/logo\/mark-32\.png" type="image\/png" sizes="32x32">/);
    assert.match(res.text, /<link rel="apple-touch-icon" href="\/img\/logo\/apple-touch-icon\.png">/);
    assert.match(res.text, /<title>Pyntvognen – /);
    assert.doesNotMatch(res.text, /Lys og Løjer|Lys <em>og<\/em> Løjer/);
    for (const file of ['pyntvognen.png', 'pyntvognen-lys.png', 'mark-32.png', 'mark-180.png', 'apple-touch-icon.png']) {
      await agent.get(`/img/logo/${file}`).expect(200).expect('Content-Type', /image\/png/);
    }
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
    assert.match(input, /placeholder="Søg, fx påskehare"/);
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

  test('tabulatoren følger det, man ser: elementerne står i samme rækkefølge i html og på skærmen', async () => {
    const { agent } = setup();
    const header = headerOf((await agent.get('/')).text);
    // Rækkefølgen fra afsnit 5.1: logo, menu, søgning, »Min forespørgsel«. Menuen står lige efter knappen, der åbner den.
    const order = ['<a class="logo"', '<button class="menu-toggle"', '<nav class="main-nav"', '<form class="site-search"', '<a class="cart-link"'].map((tag) => {
      assert.ok(header.includes(tag), `${tag} mangler i sidehovedet`);
      return header.indexOf(tag);
    });
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'sidehovedets elementer står ikke i den rækkefølge, de ses');
    // Stilarket må ikke bytte om på dem igen: så springer fokus rundt på skærmen. Det gælder alle bredder.
    const css = read('public/css/site.css');
    // (Afsnittenes navne står også i indholdsfortegnelsen øverst i stilarket – det er den sidste forekomst, der er afsnittet.)
    const from = css.lastIndexOf('13. Sidehoved');
    const to = css.lastIndexOf('14. Sidefod');
    assert.ok(from > 0 && to > from, 'fandt ikke sidehovedets afsnit i site.css');
    assert.match(css.slice(from, to), /\.site-header\s*\{/);
    assert.doesNotMatch(css.slice(from, to), /[{;\s]order\s*:/, 'sidehovedet flytter elementer med »order«');
    assert.doesNotMatch(css.slice(from, to), /flex-direction:\s*(row|column)-reverse/);
  });

  test('»Min forespørgsel« står som tekst også på telefoner – kun under 360 px er der kun ikonet', async () => {
    const { agent } = setup();
    const header = headerOf((await agent.get('/')).text);
    // Navnet er rigtig tekst i linket (ikke kun en skjult etiket) og står efter ikonet.
    assert.match(header, /<a class="cart-link" href="\/forespoergsel"[^>]*>\s*<svg[\s\S]*?<\/svg>\s*<span class="cart-label">Min forespørgsel<\/span>/);
    // Stilarket skjuler kun navnet ét sted: på de allersmalleste skærme. 360 px og op (de almindelige telefoner) viser det.
    const css = read('public/css/site.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const hidden = [...css.matchAll(/@media\s*([^{]+)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)]
      .filter((m) => /\.cart-label\s*\{[^}]*(clip|display:\s*none|visibility:\s*hidden)/.test(m[2]))
      .map((m) => m[1].trim());
    assert.deepEqual(hidden, ['(max-width: 359.98px)']);
    // Uden for @media er navnet aldrig skjult.
    const outside = css.replace(/@media\s*[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    assert.doesNotMatch(outside, /\.cart-label\s*\{[^}]*(clip|display:\s*none|visibility:\s*hidden)/);
  });

  test('pladsholderen »Søg, fx påskehare« bliver ikke klippet af browserens kryds i et tomt søgefelt', () => {
    // Chrome og Safari holder plads til krydset (»ryd feltet«), også mens feltet er tomt. På en smal skærm koster det
    // pladsholderens sidste bogstav – så krydset vises først, når der står noget i feltet.
    const css = read('public/css/site.css');
    assert.match(css, /input\[type="search"\]:placeholder-shown::-webkit-search-cancel-button\s*\{\s*display:\s*none;\s*\}/);
    // Krydset fjernes ikke helt: uden :placeholder-shown må reglen ikke stå der.
    assert.doesNotMatch(css, /input\[type="search"\]::-webkit-search-cancel-button\s*\{[^}]*display:\s*none/);
  });

  test('titlen, temafarven og stilarkene følger det nye udtryk', async () => {
    const { agent } = setup();
    const home = (await agent.get('/')).text;
    assert.match(home, /<title>Pyntvognen – sæsonpynt til private, butikker og virksomheder i Roskilde<\/title>/);
    assert.match(home, /<meta name="theme-color" content="#ffffff">/);
    // Forespørgslens stilark skal ligge efter det fælles, så det kan bygge oven på det.
    const site = home.indexOf('href="/css/site.css"');
    const flow = home.indexOf('href="/css/forespoergsel.css"');
    assert.ok(site > 0 && flow > site, 'forespoergsel.css skal linkes efter site.css');
    const kontakt = (await agent.get('/kontakt')).text;
    assert.match(kontakt, /<title>Kontakt – Pyntvognen<\/title>/);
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
  test('»Find pynt« har sæsonerne, Butik og erhverv og Inspiration', async () => {
    const { agent } = setup();
    const footer = footerOf((await agent.get('/')).text);
    const nav = footer.split('<nav').find((part) => part.includes('>Find pynt<'));
    assert.ok(nav, 'kolonnen »Find pynt« mangler');
    assert.deepEqual(links(nav.slice(0, nav.indexOf('</nav>'))), [
      { href: '/pynt?anledning=paaske', text: 'Påske' },
      { href: '/pynt?anledning=halloween', text: 'Halloween' },
      { href: '/pynt?anledning=jul', text: 'Jul' },
      { href: '/pynt?anledning=sommer', text: 'Have og sommer' },
      { href: '/erhverv', text: 'Butik og erhverv' },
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
    assert.match(about.text, /<h1[^>]*>Vi har altid haft en svaghed for højtiderne<\/h1>/);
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

  test('en tom tagline giver ikke et tomt afsnit i sidefoden', async () => {
    const { agent, db } = setup();
    db.setSetting('tagline', '');
    const footer = footerOf((await agent.get('/').expect(200)).text);
    assert.doesNotMatch(footer, /<p[^>]*>\s*<\/p>/);
    assert.ok(links(footer).some((l) => l.href === '/tilbud' && l.text === 'Få et tilbud'));
  });

  test('telefon og mail vises ikke, før de er udfyldt – men salgsmailen og »Få et tilbud« står der altid', async () => {
    const { agent } = setup();
    const footer = footerOf((await agent.get('/')).text);
    assert.doesNotMatch(footer, /href="tel:/);
    assert.doesNotMatch(footer, /Telefon|>Mail</);
    // Den eneste mailadresse er salgsmailen fra standardindstillingerne.
    assert.deepEqual(links(footer).filter((l) => l.href.startsWith('mailto:')), [{ href: 'mailto:salg@pyntvognen.dk', text: 'salg@pyntvognen.dk' }]);
    assert.match(footer, /<span class="footer-label">Salg<\/span>/);
    assert.ok(links(footer).some((l) => l.href === '/tilbud' && l.text === 'Få et tilbud'), '»Få et tilbud« mangler');
    assert.ok(!links(footer).some((l) => l.text === 'Skriv til os'));
  });

  test('telefon og mail vises, når de er udfyldt – ved siden af salgsmailen', async () => {
    const { agent, db } = setup();
    db.setSetting('phone', '12 34 56 78');
    db.setSetting('email', 'hej@lysogloejer.example');
    const footer = footerOf((await agent.get('/')).text);
    assert.ok(links(footer).some((l) => l.href === 'tel:12345678' && l.text === '12 34 56 78'), 'telefonnummeret mangler');
    assert.ok(links(footer).some((l) => l.href === 'mailto:hej@lysogloejer.example' && l.text === 'hej@lysogloejer.example'), 'mailadressen mangler');
    assert.ok(links(footer).some((l) => l.href === 'mailto:salg@pyntvognen.dk'), 'salgsmailen mangler');
    assert.ok(links(footer).some((l) => l.href === '/tilbud' && l.text === 'Få et tilbud'));
  });

  test('salgsmailen står kun én gang, når den er den samme som den almindelige mail – og forsvinder, når den er tom', async () => {
    const { agent, db } = setup();
    db.setSetting('email', 'salg@pyntvognen.dk');
    let footer = footerOf((await agent.get('/')).text);
    assert.equal(links(footer).filter((l) => l.href === 'mailto:salg@pyntvognen.dk').length, 1);
    assert.doesNotMatch(footer, />Salg</);
    db.setSetting('email', '');
    db.setSetting('sales_email', '');
    footer = footerOf((await agent.get('/')).text);
    assert.doesNotMatch(footer, /href="mailto:/);
  });

  test('kun telefon udfyldt: telefonen vises, den almindelige mail gør ikke', async () => {
    const { agent, db } = setup();
    db.setSetting('phone', '87 65 43 21');
    const footer = footerOf((await agent.get('/')).text);
    assert.match(footer, /href="tel:87654321"/);
    assert.doesNotMatch(footer, />Mail</);
    assert.deepEqual(links(footer).filter((l) => l.href.startsWith('mailto:')).map((l) => l.href), ['mailto:salg@pyntvognen.dk']);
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
    const pkg = cardFor((await agent.get('/opsaetninger')).text, '/opsaetninger/paaskehaven');
    assert.match(pkg, /525 kr\./);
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
    assert.match(cardFor(pakker, '/opsaetninger/paaskehaven'), /<span class="price-note">inkl\. moms<\/span>/);
    assert.doesNotMatch(pakker, /Eksempelpris/);
  });

  test('en vare uden fast pris har intet prismærke – der er ikke noget beløb at mærke', async () => {
    const { agent, db } = setup();
    // Demo-indholdet har ingen vare uden fast pris længere – så laver testen selv en (pris 0 = »Pris efter aftale«).
    db.run(`INSERT INTO products (slug, name, summary, price, setup, active, sort)
      VALUES ('opsaetning-af-pynt', 'Opsætning af pynt', 'Vi sætter pynten op for dig efter aftale.', 0, 'kraeves', 1, 99)`);
    db.run(`INSERT INTO product_occasions (product_id, occasion_id) SELECT :id, id FROM occasions WHERE slug = 'paaske'`, { id: productId(db, 'opsaetning-af-pynt') });
    const card = cardFor((await agent.get('/pynt')).text, '/pynt/opsaetning-af-pynt');
    assert.match(card, /Pris efter aftale/);
    assert.doesNotMatch(card, /price-note/);
    assert.doesNotMatch(card, /inkl\. moms/);
  });

  test('prismærket står også ved prisen på vare- og pakkesiden', async () => {
    const { agent, db } = setup();
    assert.match((await agent.get('/pynt/oplyst-rensdyr')).text, /Eksempelpris inkl\. moms/);
    assert.match((await agent.get('/opsaetninger/paaskehaven')).text, /Eksempelpris inkl\. moms/);
    db.setSetting('prices_approved', '1');
    const product = (await agent.get('/pynt/oplyst-rensdyr')).text;
    assert.doesNotMatch(product, /Eksempelpris/);
    assert.match(product, /class="price-note">inkl\. moms</);
    assert.doesNotMatch((await agent.get('/opsaetninger/paaskehaven')).text, /[Ee]ksempelpris/);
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

  test('kortets tekst vises hel: den korte beskrivelse står på kortet, og stilarket klipper først efter fire linjer', async () => {
    const { agent, db } = setup();
    // Hele den korte beskrivelse står i kortet – også den længste i demo-indholdet.
    const longest = db.get('SELECT slug, summary FROM products WHERE active = 1 ORDER BY LENGTH(summary) DESC LIMIT 1');
    const card = cardFor((await agent.get('/pynt')).text, `/pynt/${longest.slug}`);
    assert.ok(longest.summary.length >= 60);
    assert.ok(card.includes(`<p class="card-text">${longest.summary}</p>`), `beskrivelsen af ${longest.slug} står ikke hel på kortet`);
    // Med fire kolonner er der godt 25 tegn pr. linje: to linjer klippede de fleste tekster midt i en sætning.
    // Grænsen på fire linjer rummer demo-teksterne (højst omkring 100 tegn) og er kun et værn mod en meget lang tekst fra admin.
    const rule = read('public/css/site.css').match(/\n\.card-text\s*\{([^}]*)\}/);
    assert.ok(rule, 'reglen for .card-text mangler');
    assert.match(rule[1], /-webkit-line-clamp:\s*4;/);
    assert.match(rule[1], /[;\s]line-clamp:\s*4;/);
    for (const row of db.all('SELECT slug, summary FROM products WHERE active = 1')) {
      assert.ok(row.summary.length <= 110, `${row.slug}: beskrivelsen er ${row.summary.length} tegn og bliver klippet på de smalle kort`);
    }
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
    const pkg = cardFor((await agent.get('/opsaetninger')).text, '/opsaetninger/paaskehaven');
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
    // Den generelle regel – forankret til linjens start, så en regel for ét element (fx .chip:has(input:focus-visible)) ikke tæller.
    assert.match(css, /(^|\n):focus-visible\s*\{[^}]*outline:\s*3px solid var\(--focus\)/);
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

  test('de gamle farver er også væk fra logo, temafarve og mailenes ramme', () => {
    // Værdierne af de gamle --night, --night-2, --berry, --berry-dark, --pine og --pine-soft.
    const old = /#16204a|#222e63|#c4314b|#9f2238|#2d6a4a|#e3f1e8/i;
    const files = [
      'public/css/site.css', 'views/partials/logo.ejs', 'views/partials/header.ejs',
      'views/partials/footer.ejs', 'views/mails/_layout-top.ejs', 'views/mails/_layout-bottom.ejs',
    ];
    for (const file of files) assert.doesNotMatch(read(file), old, file);
  });

  test('bevægelse slås fra for dem, der har bedt om det', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  });

  test('en klasse, der står på samme element som .wrap, fjerner ikke sidens luft i kanten', () => {
    // .wrap giver luften i siderne (padding-inline). Sætter en anden klasse på samme element »padding: … 0«,
    // står teksten helt ude i kanten på mobil. Den slags klasser må kun sætte luft over og under.
    const together = new Set();
    const viewDir = path.join(ROOT, 'views');
    const files = fs.readdirSync(viewDir, { recursive: true }).filter((f) => String(f).endsWith('.ejs'));
    assert.ok(files.length > 20);
    for (const file of files) {
      const html = fs.readFileSync(path.join(viewDir, String(file)), 'utf8');
      for (const m of html.matchAll(/class="([^"]*)"/g)) {
        const names = m[1].replace(/<%[\s\S]*?%>/g, ' ').split(/\s+/).filter(Boolean);
        if (names.includes('wrap')) for (const name of names) if (name !== 'wrap') together.add(name);
      }
    }
    assert.ok(together.has('error-page') && together.has('page-end'), 'fandt ikke de klasser, der bruges sammen med .wrap');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = m[1].split(',').map((sel) => sel.replace(/\/\*[\s\S]*?\*\//g, '').trim());
      const hit = selectors.find((sel) => /^\.[\w-]+$/.test(sel) && together.has(sel.slice(1)));
      if (hit) assert.doesNotMatch(m[2], /(^|[;\s])padding(-inline|-left|-right)?\s*:/, `${hit} sætter luften i siderne – brug padding-top og padding-bottom`);
    }
  });
});


// ---------- Trykflader og fokusring (afsnit 2: »Trykflader mindst 44 px. Fokusring: 3 px«) ----------

describe('trykflader og fokusring i public/css/site.css', () => {
  const css = read('public/css/site.css').replace(/\/\*[\s\S]*?\*\//g, '');
  // Alle regler i stilarket som { selectors, body } – også dem, der står inde i @media.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(',').map((x) => x.replace(/\s+/g, ' ').trim()),
    body: m[2],
  }));
  const rulesFor = (selector) => rules.filter((r) => r.selectors.includes(selector));
  // Værdien af en egenskab i px – null, når reglen ikke sætter den.
  const px = (body, prop) => {
    const m = body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*(\\d+(?:\\.\\d+)?)px`));
    return m ? Number(m[1]) : null;
  };
  const RING = /outline:\s*3px solid var\(--focus\)/;

  test('den generelle fokusring gælder alt, der kan få fokus – også formularfelter', () => {
    const general = rulesFor(':focus-visible');
    assert.equal(general.length, 1, 'der skal være præcis én generel regel for :focus-visible');
    assert.match(general[0].body, RING);
    assert.match(general[0].body, /outline-offset:\s*2px/);
    const fields = rulesFor('input:focus-visible');
    assert.equal(fields.length, 1);
    assert.deepEqual(fields[0].selectors, ['input:focus-visible', 'select:focus-visible', 'textarea:focus-visible']);
    assert.match(fields[0].body, RING);
  });

  test('fokusringen fjernes kun på kortets link – og dér tegnes den om hele kortet i stedet', () => {
    const removed = rules.filter((r) => /outline(-width)?:\s*(none|0)\b/.test(r.body)).flatMap((r) => r.selectors);
    assert.deepEqual(removed, ['.card .card-title a:focus-visible', '.card h3 a:focus-visible']);
    const card = rulesFor('.card:has(.card-title a:focus-visible)');
    assert.equal(card.length, 1, 'kortet skal selv tegne ringen, når dets link har fokus');
    assert.match(card[0].body, RING);
    // Ingen regel for fokus gør ringen tyndere end 3 px.
    for (const r of rules.filter((x) => x.selectors.some((sel) => sel.includes(':focus')))) {
      const m = r.body.match(/outline:\s*(\d+(?:\.\d+)?)px/);
      if (m) assert.ok(Number(m[1]) >= 3, `${r.selectors.join(', ')}: fokusringen er kun ${m[1]} px`);
    }
  });

  test('knapper, chips, menupunkter, links der står alene, og felter er mindst 44 px høje – i alle skærmbredder', () => {
    const TARGETS = [
      '.btn', '.btn-small', '.btn-link', '.more-link', '.chip', '.check',
      '.logo', '.menu-toggle', '.main-nav a', '.cart-link', '.site-search input', '.crumbs a',
      '.site-footer nav a', '.footer-contact a:not(.btn)', '.hero-more a', '.info-toc a', '.contact-list a', '.contact-more a', '.error-links a',
      'input[type="text"]', 'input[type="email"]', 'input[type="tel"]', 'input[type="date"]', 'input[type="number"]', 'input[type="password"]',
      'input[type="search"]', 'input[type="file"]', 'select', 'textarea',
      '.table input[type="number"]', '.line-controls select', '.admin-nav a',
    ];
    for (const selector of TARGETS) {
      // Alle regler for elementet tæller – også dem i @media, så en smal skærm ikke får en mindre trykflade.
      const heights = rulesFor(selector).map((r) => px(r.body, 'min-height')).filter((v) => v !== null);
      assert.ok(heights.length >= 1, `${selector}: ingen regel giver en mindste højde`);
      for (const h of heights) assert.ok(h >= 44, `${selector}: min-height er ${h} px – skal være mindst 44 px`);
    }
  });

  test('søgeknapperne, »Min forespørgsel« på mobil og fluebenene i tabeller er mindst 44 px på begge led', () => {
    // Søgeknappen fylder hele feltets højde og er mindst 44 px bred.
    for (const selector of ['.site-search button', '.search-field button']) {
      const widths = rulesFor(selector).map((r) => px(r.body, 'width')).filter((v) => v !== null);
      assert.ok(widths.length >= 1, `${selector}: ingen bredde`);
      for (const w of widths) assert.ok(w >= 44, `${selector}: bredden er ${w} px`);
      assert.match(rulesFor(selector)[0].body, /top:\s*0;\s*bottom:\s*0/);
    }
    // »Min forespørgsel« står som ikon med en lille tekst under på mobil: begge led er sat.
    const cart = rulesFor('.cart-link').filter((r) => px(r.body, 'min-width') !== null);
    assert.ok(cart.length >= 1, 'mobiludgaven af .cart-link mangler en mindste bredde');
    for (const r of cart) {
      assert.ok(px(r.body, 'min-width') >= 44);
      assert.ok(px(r.body, 'min-height') >= 44);
    }
    // Brødkrummer er korte ord: de får også en mindste bredde.
    assert.ok(px(rulesFor('.crumbs a')[0].body, 'min-width') >= 44);
    // Et flueben i en tabel har en etiket på 44 × 44 px om sig.
    const cell = rulesFor('.check-cell');
    assert.equal(cell.length, 1);
    assert.ok(px(cell[0].body, 'width') >= 44 && px(cell[0].body, 'height') >= 44);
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

// Billederne i et stykke html som { src, alt } i den rækkefølge, de står.
const images = (html) => [...html.matchAll(/<img\b[^>]*>/g)].map((m) => ({
  src: (m[0].match(/\ssrc="([^"]*)"/) || [])[1],
  alt: (m[0].match(/\salt="([^"]*)"/) || [])[1],
}));
// Designbeskrivelsens afsnit 2: alle indholdsbilleder har en dansk beskrivelse – kun en gentagelse af samme billedfil
// længere nede på siden er ren pynt og har alt="".
function assertBeskrevetEnGang(html, hvor) {
  const set = new Set();
  for (const img of images(html)) {
    assert.ok(img.src, `${hvor}: billede uden adresse`);
    if (set.has(img.src)) assert.equal(img.alt, '', `${hvor}: ${img.src} gentages og skal have alt=""`);
    else assert.ok(typeof img.alt === 'string' && img.alt.length >= 5, `${hvor}: ${img.src} mangler en beskrivelse første gang, det vises`);
    set.add(img.src);
  }
}

// De fire sæsoner i erhvervsgalleriet og en dato i hver (afsnit 3.3).
const SEASON_DATES = [['2026-12-07', 'jul'], ['2027-04-01', 'foraar'], ['2027-07-01', 'sommer'], ['2027-10-01', 'efteraar']];

// ---------- Forsiden (afsnit 5.2) ----------

describe('forsiden', () => {
  // Demo-indholdet låser sæsonens plads til påsken (Admin → Forside). »auto« lader datoen bestemme sæsonen.
  const automatisk = (db) => db.setSetting('frontpage_occasion', 'auto');
  const occasionId = (db, slug) => String(db.get('SELECT id FROM occasions WHERE slug = :slug', { slug }).id);

  test('har én h1, dansk titel og metabeskrivelse', async () => {
    const { agent } = setup();
    const html = (await agent.get('/').expect(200)).text;
    assert.match(html, /<html lang="da">/);
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.match(html, /<title>Pyntvognen – sæsonpynt til private, butikker og virksomheder i Roskilde<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{50,}">/);
  });

  test('de syv dele står i rækkefølgen: hero, målgrupper, det gør vi for dig, sæsonen, andre sæsoner, inspiration og kontakt', async () => {
    const { agent } = setup();
    const main = mainOf((await agent.get('/')).text);
    const marks = [
      ['hero', '<h1'],
      ['målgrupper', 'id="hvem"'],
      ['det gør vi for dig', 'id="saadan"'],
      ['sæsonens pynt', 'id="saeson"'],
      ['andre sæsoner', 'id="andre-saesoner"'],
      ['inspiration', 'id="inspiration"'],
      ['kontakt', 'Skal vi pynte op hos dig?'],
    ];
    let last = -1;
    for (const [name, needle] of marks) {
      const at = main.indexOf(needle);
      assert.ok(at >= 0, `delen »${name}« mangler på forsiden`);
      assert.ok(at > last, `delen »${name}« står for tidligt på forsiden`);
      last = at;
    }
    // De gamle dele er væk: tre færdige opsætninger, budget, grupperne og søgefeltet i hero.
    assert.doesNotMatch(main, /Start med en færdig opsætning|Find efter budget|Ved du, hvad du skal bruge|opsaetninger\?gruppe=|opsaetninger\?budget=/);
    for (const id of ['opsaetninger', 'budget', 'grupper']) assert.ok(!hasSection(main, id), `afsnittet »${id}« skal være væk`);
  });

  test('hero: overskriften og teksten kommer fra indstillingerne', async () => {
    const { agent, db } = setup();
    const hero = heroOf((await agent.get('/')).text);
    assert.match(hero, /<h1[^>]*>Vi pynter op til påske<\/h1>/);
    assert.match(hero, /<p class="hero-lead">Fortæl os, hvor du gerne vil have pyntet op, og hvornår det skal stå klar\./);
    db.setSetting('frontpage_heading', 'Pynt til prøve i Roskilde');
    db.setSetting('hero_text', 'En tekst til prøve.');
    const changed = heroOf((await agent.get('/')).text);
    assert.match(changed, /<h1[^>]*>Pynt til prøve i Roskilde<\/h1>/);
    assert.match(changed, /<p class="hero-lead">En tekst til prøve\.<\/p>/);
    assert.doesNotMatch(changed, /Vi pynter op til påske/);
  });

  test('hero: knappen »Få et tilbud på påskepynt«, linket til påskepynten og salgsmailen – i den rækkefølge', async () => {
    const { agent, db } = setup();
    const html = (await agent.get('/')).text;
    const hero = heroOf(html);
    assert.deepEqual(links(hero), [
      { href: '/tilbud?saeson=paaske', text: 'Få et tilbud på påskepynt' },
      { href: '/pynt?anledning=paaske', text: 'Se påskepynten' },
      { href: 'mailto:salg@pyntvognen.dk', text: 'salg@pyntvognen.dk' },
    ]);
    // Den første er den primære knap – der er kun én i hero.
    assert.match(hero, /<a class="btn btn-primary btn-large" href="\/tilbud\?saeson=paaske">/);
    assert.match(hero, /<a class="btn btn-ghost" href="\/pynt\?anledning=paaske">/);
    assert.equal(count(hero, /btn-primary/g), 1);
    // Hero har ikke længere sit eget søgefelt: sidehovedets er det eneste på siden.
    assert.doesNotMatch(hero, /<form/);
    assert.equal(count(html, /<input[^>]*type="search"/g), 1);
    // Uden salgsmail står der kun de to knapper – og intet tomt afsnit.
    db.setSetting('sales_email', '');
    const uden = heroOf((await agent.get('/')).text);
    assert.deepEqual(links(uden).map((l) => l.href), ['/tilbud?saeson=paaske', '/pynt?anledning=paaske']);
    assert.doesNotMatch(uden, /hero-more|mailto:/);
  });

  test('hero: ét billede fra indstillingerne med dansk beskrivelse – og teksten ligger ikke i billedets ramme', async () => {
    const { agent } = setup();
    const hero = heroOf((await agent.get('/')).text);
    const imgs = hero.match(/<img[^>]*>/g) || [];
    assert.equal(imgs.length, 1, 'hero skal have ét billede');
    assert.match(imgs[0], /src="\/img\/seed\/paaske-indgang\.svg"/);
    assert.match(imgs[0], /alt="Indgang pyntet op til påske med to store påskeharer, kæmpe påskeæg og plantekummer med påskeliljer og tulipaner"/);
    // Billedets ramme indeholder kun billedet og mærket: overskrift og knapper står uden for den.
    const frame = cut(hero, '<div class="media hero-media"', '</div>');
    assert.doesNotMatch(frame, /<h1|<a\b|<form/);
    assert.ok(hero.indexOf('<h1') > hero.indexOf(frame) + frame.length, 'overskriften skal stå efter billedets ramme');
  });

  test('hero: et eget foto har intet »Inspiration«-mærke – før det bliver mærket i admin', async () => {
    const { agent, db } = setup();
    db.setSetting('hero_image', '/uploads/vores-eget-foto.jpg');
    db.setSetting('hero_image_alt', 'Butiksindgang i Roskilde pyntet op til påske');
    const hero = heroOf((await agent.get('/')).text);
    assert.match(hero, /<img src="\/uploads\/vores-eget-foto\.jpg" alt="Butiksindgang i Roskilde pyntet op til påske"/);
    assert.doesNotMatch(hero, /Inspiration/);
    catalog.markInspiration(db, '/uploads/vores-eget-foto.jpg');
    assert.match(heroOf((await agent.get('/')).text), /class="mark mark-inspiration">Inspiration</);
  });

  test('hero er den samme hele året – sæsonen overtager ikke siden', async () => {
    const { agent, db } = setup();
    automatisk(db);
    const december = heroOf(await paaDato('2026-12-07', async () => (await agent.get('/')).text));
    const juni = heroOf(await paaDato('2027-06-15', async () => (await agent.get('/')).text));
    assert.equal(juni, december);
    assert.doesNotMatch(december, /[Jj]ul/);
  });

  test('målgrupper: private, butikker og øvrige virksomheder – hver med billede, overskrift som link og en opfordring', async () => {
    const { agent } = setup();
    const part = sectionById((await agent.get('/')).text, 'hvem');
    assert.match(part, /<h2[^>]*>Pynt til hjemmet, butikken og virksomheden<\/h2>/);
    assert.equal(count(part, /<article/g), 3);
    assert.deepEqual(links(part), [
      { href: '/tilbud?type=privat&saeson=paaske', text: 'Haven, hoveddøren og terrassen' },
      { href: '/tilbud?type=butik&saeson=paaske', text: 'Butiksvinduet og indgangen' },
      { href: '/tilbud?type=erhverv&saeson=paaske', text: 'Receptionen og fællesarealerne' },
    ]);
    assert.deepEqual([...part.matchAll(/<p class="card-eyebrow">([^<]+)<\/p>/g)].map((m) => m[1]), ['Private', 'Butikker', 'Øvrige virksomheder']);
    assert.deepEqual([...part.matchAll(/<p class="card-cta">([^<]+)<\/p>/g)].map((m) => m[1]), [
      'Få et tilbud til hjemmet', 'Få et tilbud til butikken', 'Få et tilbud til virksomheden',
    ]);
    // Hvert kort har ét beskrevet billede, der er mærket som inspiration – og billedet findes.
    for (const card of part.split('<article').slice(1)) {
      const imgs = images(card);
      assert.equal(imgs.length, 1);
      assert.ok(imgs[0].alt.length >= 10, `${imgs[0].src} mangler en beskrivelse`);
      assert.match(card, /class="mark mark-inspiration"/);
      await agent.get(imgs[0].src).expect(200);
    }
    // Linkene fører til formularen.
    for (const l of links(part)) await agent.get(l.href).expect(200);
  });

  test('det gør vi for dig: tre trin, og en aftale er der først, når kunden har sagt ja', async () => {
    const { agent } = setup();
    const part = sectionById((await agent.get('/')).text, 'saadan');
    assert.match(part, /<h2[^>]*>Det gør vi for dig<\/h2>/);
    const list = cut(part, '<ol', '</ol>');
    assert.equal(count(list, /<li[\s>]/g), 3);
    const steps = list.split(/<li[\s>]/).slice(1).map(textOf);
    assert.match(steps[0], /^Fortæl os om stedet/);
    assert.match(steps[0], /Send gerne et billede af stedet med/);
    assert.match(steps[1], /^Vi finder pynten/);
    assert.match(steps[1], /Intet er aftalt, før du har sagt ja/);
    assert.match(steps[2], /^Vi sætter op og henter igen/);
    assert.ok(links(part).some((l) => l.href === '/praktisk-info'), 'linket til Praktisk info mangler');
    assert.ok(links(part).some((l) => l.href === '/tilbud?saeson=paaske' && l.text === 'Få et tilbud på påskepynt'), 'knappen til formularen mangler');
  });

  test('sæsonens pynt: påsken med billede, overskrift, tekst og knap – også i december, fordi den er valgt i admin', async () => {
    const { agent } = setup();
    const part = sectionById(await paaDato('2026-12-07', async () => (await agent.get('/')).text), 'saeson');
    assert.match(part, /<p class="eyebrow">Pynt til påske<\/p>/);
    assert.match(part, /<h2[^>]*>Påskeharen er flyttet ind i forhaven<\/h2>/);
    assert.match(part, /Lej påskeharer, kæmpe påskeæg og forårsblomster til haven, hoveddøren, butiksvinduet eller receptionen\./);
    assert.ok(links(part).some((l) => l.href === '/pynt?anledning=paaske' && l.text === 'Se påskepynt'), 'knappen »Se påskepynt« mangler');
    const frame = cut(part, '<div class="media season-media"', '</div>');
    assert.match(frame, /<img src="\/img\/seed\/paaske-hero\.svg" alt="[^"]{5,}"/);
    assert.match(frame, /class="mark mark-inspiration"/);
    assert.doesNotMatch(part, /[Jj]ul\b|rensdyr/);
  });

  test('sæsonens pynt: de fremhævede for påsken – pakken først – og ét prismærke for hele blokken', async () => {
    const { agent, db } = setup();
    const part = sectionById((await agent.get('/')).text, 'saeson');
    const cards = cardLinks(part);
    assert.deepEqual(cards, ['/opsaetninger/paaskehaven', '/pynt/paaskehare-120-cm', '/pynt/kaempe-paaskeaeg']);
    // Kun fremhævede varer og pakker, der hører til påsken.
    for (const url of cards) {
      const [, kind, slug] = url.match(/^\/(pynt|opsaetninger)\/(.+)$/);
      const table = kind === 'pynt' ? 'products' : 'packages';
      const row = db.get(`SELECT id, featured FROM ${table} WHERE slug = :slug`, { slug });
      assert.equal(row.featured, 1, `${url} er ikke fremhævet`);
      const link = kind === 'pynt' ? 'product_occasions WHERE product_id' : 'package_occasions WHERE package_id';
      const paaske = db.get(`SELECT 1 AS ok FROM ${link} = :id AND occasion_id = (SELECT id FROM occasions WHERE slug = 'paaske')`, { id: row.id });
      assert.ok(paaske, `${url} hører ikke til påsken`);
    }
    // Beløbene er mærket: én linje for hele blokken.
    assert.match(cardFor(part, '/opsaetninger/paaskehaven'), /525 kr\./);
    assert.match(cardFor(part, '/pynt/paaskehare-120-cm'), /325 kr\./);
    assert.equal(count(part, /Alle beløb er eksempelpriser inkl\. moms/g), 1);
    assert.doesNotMatch(part, /Eksempelpris inkl\. moms/);
    for (const card of part.split('<article').slice(1)) {
      assert.equal(images(card).length, 1);
      assert.match(card, /class="mark mark-inspiration"/);
    }
    assertBeskrevetEnGang(part, 'sæsonens pynt');
    // Når priserne er godkendt, står der »inkl. moms« uden »eksempelpriser«.
    db.setSetting('prices_approved', '1');
    const approved = sectionById((await agent.get('/')).text, 'saeson');
    assert.doesNotMatch(approved, /[Ee]ksempelpris/);
    assert.match(approved, /inkl\. moms/);
  });

  test('højst fire fremhævede i sæsonens pynt', async () => {
    const { agent, db } = setup();
    db.run("UPDATE products SET featured = 1 WHERE slug IN ('paasketrae', 'plantekummer-foraar', 'doerkrans-foraar')");
    const cards = cardLinks(sectionById((await agent.get('/')).text, 'saeson'));
    assert.equal(cards.length, 4);
    assert.equal(new Set(cards).size, 4, 'samme vare må ikke stå to gange');
    assert.equal(cards[0], '/opsaetninger/paaskehaven');
  });

  test('billederne beskrives én gang: sæsonens billede har pakkens beskrivelse, og gentagelser er ren pynt', async () => {
    const { agent, db } = setup();
    const html = (await agent.get('/').expect(200)).text;
    const part = sectionById(html, 'saeson');
    // Sæsonens billede er samme tegning som påskepakkens: beskrivelsen er pakkens – ikke en tom frase.
    const alt = db.get("SELECT image_alt FROM packages WHERE slug = 'paaskehaven'").image_alt;
    assert.ok(alt.length >= 10);
    const frame = cut(part, '<div class="media season-media"', '</div>');
    assert.deepEqual(images(frame), [{ src: '/img/seed/paaske-hero.svg', alt }]);
    assert.doesNotMatch(html, /alt="Eksempel på pynt/);
    // Pakkens kort lige efter viser samme fil: der er billedet ren pynt (afsnit 2: »Rent dekorative gentagelser har alt=""«).
    assert.deepEqual(images(cardFor(part, '/opsaetninger/paaskehaven')), [{ src: '/img/seed/paaske-hero.svg', alt: '' }]);
    // Påskeguiden har samme billede som hero: beskrevet i hero, ren pynt på guidens kort længere nede.
    const guide = cardFor(sectionById(html, 'inspiration'), '/inspiration/paaskepynt-hjemme-butik-kontor');
    assert.deepEqual(images(guide), [{ src: '/img/seed/paaske-indgang.svg', alt: '' }]);
    // Hele forsiden: første gang en fil vises, er den beskrevet; gentagelser har alt="". Også når datoen vælger sæsonen.
    assertBeskrevetEnGang(html, 'forsiden');
    assert.ok(images(html).filter((i) => i.alt === '').length >= 2);
    automatisk(db);
    for (const [dato] of SEASON_DATES) assertBeskrevetEnGang(await paaDato(dato, async () => (await agent.get('/')).text), `forsiden ${dato}`);

    // Et uploadet sæsonbillede, som ingen pakke, guide eller vare beskriver, får en almindelig dansk beskrivelse – aldrig en tom.
    db.setSetting('frontpage_occasion', occasionId(db, 'paaske'));
    db.run("UPDATE occasions SET hero_image = '/uploads/vores-paaskefoto.jpg' WHERE slug = 'paaske'");
    const egen = sectionById((await agent.get('/')).text, 'saeson');
    assert.match(cut(egen, '<div class="media season-media"', '</div>'), /<img src="\/uploads\/vores-paaskefoto\.jpg" alt="[^"]*\bpåske\b[^"]*"/);
    // Nu er pakkens kort det første sted, tegningen vises: så står beskrivelsen dér.
    assert.equal(images(cardFor(egen, '/opsaetninger/paaskehaven'))[0].alt, alt);
  });

  test('uden valg i admin følger sæsonens pynt datoen: jul i december, have og sommer i juni', async () => {
    const { agent, db } = setup();
    automatisk(db);
    const december = sectionById(await paaDato('2026-12-07', async () => (await agent.get('/')).text), 'saeson');
    assert.match(december, /<p class="eyebrow">Pynt til jul<\/p>/);
    assert.match(december, /<h2[^>]*>Gør huset til det mest julede på vejen<\/h2>/);
    assert.ok(links(december).some((l) => l.href === '/pynt?anledning=jul' && l.text === 'Se julepynt'));
    assert.ok(cardLinks(december).includes('/opsaetninger/julehuset'));
    assert.ok(cardLinks(december).includes('/pynt/oplyst-rensdyr'));

    const juni = sectionById(await paaDato('2027-06-15', async () => (await agent.get('/')).text), 'saeson');
    assert.match(juni, /<p class="eyebrow">Pynt til have og sommer<\/p>/);
    assert.ok(links(juni).some((l) => l.href === '/pynt?anledning=sommer' && l.text === 'Se pynt til haven'), 'knappen »Se pynt til haven« mangler');
    assert.doesNotMatch(juni, /[Jj]ul\b|rensdyr/);
    const cards = cardLinks(juni);
    assert.ok(cards.length >= 1 && cards.length <= 4);
    assert.ok(cards.includes('/opsaetninger/sommerfest-lille-have'));
    assert.ok(cards.includes('/pynt/lyskaede-20-m'));
  });

  test('sæsonens pynt kan låses til en anden anledning i admin', async () => {
    const { agent, db } = setup();
    db.setSetting('frontpage_occasion', occasionId(db, 'halloween'));
    const part = sectionById(await paaDato('2027-04-01', async () => (await agent.get('/')).text), 'saeson');
    assert.match(part, /<p class="eyebrow">Pynt til halloween<\/p>/);
    assert.ok(links(part).some((l) => l.href === '/pynt?anledning=halloween' && l.text === 'Se halloweenpynt'));
    assert.ok(cardLinks(part).includes('/opsaetninger/uhyggelig-indkoersel'));
  });

  test('sæsonens pynt uden fremhævede varer viser kun billede, tekst og knap', async () => {
    const { agent, db } = setup();
    db.run('UPDATE products SET featured = 0');
    db.run('UPDATE packages SET featured = 0');
    const part = sectionById((await agent.get('/').expect(200)).text, 'saeson');
    assert.match(part, /<p class="eyebrow">Pynt til påske<\/p>/);
    assert.equal(count(part, /<article/g), 0);
    assert.doesNotMatch(part, /price-note/);
    assert.ok(links(part).some((l) => l.href === '/pynt?anledning=paaske'));
  });

  test('andre sæsoner: fliser til de øvrige sæsoner – ikke den, der står ovenover, og ikke erhverv', async () => {
    const { agent, db } = setup();
    const part = sectionById((await agent.get('/')).text, 'andre-saesoner');
    assert.match(part, /<h2[^>]*>Andre sæsoner<\/h2>/);
    assert.deepEqual(links(part).map((l) => l.href), ['/pynt?anledning=halloween', '/pynt?anledning=jul', '/pynt?anledning=sommer']);
    assert.deepEqual([...part.matchAll(/<span class="tile-title">([^<]+)<\/span>/g)].map((m) => m[1]), ['Halloween', 'Jul', 'Have og sommer']);
    // Navnet og linjen under læses som to ord – ikke som ét sammenskrevet.
    for (const l of links(part)) assert.doesNotMatch(l.text, /[a-zæøå][A-ZÆØÅ]/, l.text);
    for (const l of links(part)) await agent.get(l.href).expect(200);
    // Står julen ovenover, er påsken blandt de andre – og julen er det ikke.
    db.setSetting('frontpage_occasion', occasionId(db, 'jul'));
    const jul = sectionById((await agent.get('/')).text, 'andre-saesoner');
    assert.deepEqual(links(jul).map((l) => l.href), ['/pynt?anledning=paaske', '/pynt?anledning=halloween', '/pynt?anledning=sommer']);
    // En skjult anledning står der ikke.
    db.run("UPDATE occasions SET active = 0 WHERE slug = 'halloween'");
    assert.ok(!links(sectionById((await agent.get('/')).text, 'andre-saesoner')).some((l) => l.href === '/pynt?anledning=halloween'));
  });

  test('inspiration: guiderne med billede, titel og link – påskeguiden først – og et link til al inspiration', async () => {
    const { agent, db } = setup();
    const part = sectionById((await agent.get('/')).text, 'inspiration');
    assert.match(part, /<h2[^>]*>Inspiration<\/h2>/);
    assert.deepEqual(cardLinks(part), ['/inspiration/paaskepynt-hjemme-butik-kontor', '/inspiration/cafeindgang-fire-saesoner']);
    assert.match(cardFor(part, '/inspiration/paaskepynt-hjemme-butik-kontor'), />Sådan pynter du op til påske – hjemme, i butikken og på kontoret<\/a>/);
    assert.match(cardFor(part, '/inspiration/cafeindgang-fire-saesoner'), />Sådan får caféens indgang fire udtryk på et år<\/a>/);
    for (const card of part.split('<article').slice(1)) {
      assert.equal(images(card).length, 1);
      assert.match(card, /class="mark mark-inspiration"/);
    }
    assert.match(cardFor(part, '/inspiration/cafeindgang-fire-saesoner'), /<img[^>]*alt="[^"]{10,}"/);
    assert.ok(links(part).some((l) => l.href === '/inspiration' && l.text === 'Se al inspiration'), 'linket til /inspiration mangler');
    for (const url of cardLinks(part)) await agent.get(url).expect(200);

    // Højst tre guides – også når der er flere.
    db.run("INSERT INTO guides (slug, title, summary, sort) VALUES ('en-tredje', 'En tredje guide', 'Til prøve', 98)");
    db.run("INSERT INTO guides (slug, title, summary, sort) VALUES ('en-fjerde', 'En fjerde guide', 'Til prøve', 99)");
    assert.deepEqual(cardLinks(sectionById((await agent.get('/')).text, 'inspiration')), [
      '/inspiration/paaskepynt-hjemme-butik-kontor', '/inspiration/cafeindgang-fire-saesoner', '/inspiration/en-tredje',
    ]);
    // En skjult guide vises ikke, og uden guides forsvinder delen.
    db.run("UPDATE guides SET active = 0 WHERE slug = 'paaskepynt-hjemme-butik-kontor'");
    assert.ok(!cardLinks(sectionById((await agent.get('/')).text, 'inspiration')).includes('/inspiration/paaskepynt-hjemme-butik-kontor'));
    db.run('UPDATE guides SET active = 0');
    assert.ok(!hasSection((await agent.get('/').expect(200)).text, 'inspiration'));
  });

  test('kontakt: »Skal vi pynte op hos dig?« med knappen til formularen og salgsmailen', async () => {
    const { agent, db } = setup();
    const band = cut(mainOf((await agent.get('/')).text), '<div class="contact-band"', '</section>');
    assert.match(band, /<h2[^>]*>Skal vi pynte op hos dig\?<\/h2>/);
    assert.deepEqual(links(band), [
      { href: 'mailto:salg@pyntvognen.dk', text: 'salg@pyntvognen.dk' },
      { href: '/tilbud?saeson=paaske', text: 'Få et tilbud på påskepynt' },
    ]);
    // Uden salgsmail står kun knappen – og sætningen slutter stadig pænt.
    db.setSetting('sales_email', '');
    const uden = cut(mainOf((await agent.get('/')).text), '<div class="contact-band"', '</section>');
    assert.deepEqual(links(uden).map((l) => l.href), ['/tilbud?saeson=paaske']);
    assert.match(uden, /med et forslag og en pris\.<\/p>/);
  });

  test('forsiden tåler tomme indstillinger: overskriften falder tilbage, og et tomt billede eller en tom tekst vises ikke', async () => {
    const { agent, db } = setup();
    for (const key of ['frontpage_heading', 'hero_text', 'tagline', 'hero_image', 'hero_image_alt', 'sales_email', 'address', 'pickup_address', 'service_area']) db.setSetting(key, '');
    const html = (await agent.get('/').expect(200)).text;
    const hero = heroOf(html);
    assert.match(hero, /<h1[^>]*>Vi pynter op til påske<\/h1>/);
    assert.doesNotMatch(hero, /<img/);
    assert.doesNotMatch(hero, /<p[^>]*>\s*<\/p>/);
    assert.doesNotMatch(hero, /hero-lead/);
    assert.equal(links(hero).length, 2);
    assert.doesNotMatch(html, /undefined|NaN|src=""|mailto:"/);
    assertBeskrevetEnGang(html, 'forsiden med tomme indstillinger');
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
    for (const id of ['saeson', 'andre-saesoner', 'inspiration']) assert.ok(!hasSection(html, id), `afsnittet »${id}« skal forsvinde`);
    // Målgrupperne, trinene og kontakten står der stadig – de kommer ikke fra kataloget.
    assert.ok(hasSection(html, 'hvem'));
    assert.ok(hasSection(html, 'saadan'));
    assert.match(html, /Skal vi pynte op hos dig\?/);
    assert.equal(links(sectionById(html, 'hvem')).length, 3);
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
    assert.match(html, /<title>Praktisk info – Pyntvognen<\/title>/);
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
  test('fortæller historien i tre afsnit med overskrifter, billeder og én knap videre til pynten', async () => {
    const { agent } = setup();
    const html = (await agent.get('/om-os').expect(200)).text;
    const main = mainOf(html);
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.match(main, /<span class="eyebrow">Om os<\/span>\s*<h1[^>]*>Vi har altid haft en svaghed for højtiderne<\/h1>/);
    assert.match(html, /<title>Om os – Pyntvognen<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]{50,}">/);
    assert.match(main, /<p[^>]*>Der er noget særligt ved den aften, hvor man tænder julelysene i haven for første gang\./);
    assert.match(main, /<p[^>]*>Vi er Mathias, Kenneth og Benjamin Debes\. Vi kender hinanden fra brandvæsenet i Roskilde,/);
    assert.match(main, /<h2[^>]*>Derfor startede vi Pyntvognen<\/h2>/);
    assert.match(main, /<p[^>]*>Vi synes, det skal være muligt at gå lidt ekstra op i påske, halloween og jul,/);
    assert.match(main, /<p[^>]*>Om du vil overraske ungerne, give kunderne noget at kigge på i butiksvinduet eller byde gæsterne velkommen i receptionen,/);
    // Om os handler om sæsonpynt – ikke om fester.
    assert.doesNotMatch(main, /\bfest\b/);
    // Stemningsbilledet ved overskriften og et nærbillede af pynt ved os tre – begge tegninger, så de er mærket »Inspiration«.
    assert.match(main, /<img src="\/img\/seed\/om-os-have\.svg" alt="Have i skumringen[^"]+"/);
    assert.match(main, /<img src="\/img\/seed\/krans\.svg" alt="Julekrans med lys på en hoveddør"/);
    assert.equal(count(main, /mark-inspiration/g), 2);
    // Siden slutter med én knap: »Gå på opdagelse i pynten« til udvalget.
    const buttons = [...main.matchAll(/<a class="btn[^"]*" href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(buttons, [['/pynt', 'Gå på opdagelse i pynten']]);
  });

  test('teksterne kommer fra indstillingerne og vises som tekst', async () => {
    const { agent, db } = setup();
    db.setSetting('about_heading', 'Tre brandmænd og en masse pynt');
    db.setSetting('about_text', 'Vi er tre, der pynter op.\n\nSkriv endelig <i>til os</i>.');
    const main = mainOf((await agent.get('/om-os')).text);
    assert.match(main, /<h1[^>]*>Tre brandmænd og en masse pynt<\/h1>/);
    assert.match(main, /<p[^>]*>Vi er tre, der pynter op\.<\/p>/);
    assert.match(main, /<p[^>]*>Skriv endelig &lt;i&gt;til os&lt;\/i&gt;\.<\/p>/);
    assert.doesNotMatch(main, /et helt skur til pynt/);
  });

  test('en tom tekst giver standardteksten – siden står aldrig tom', async () => {
    const { agent, db } = setup();
    for (const key of ['about_heading', 'about_intro', 'about_team', 'about_heading2', 'about_text', 'about_image', 'about_image_alt']) db.setSetting(key, '   ');
    const main = mainOf((await agent.get('/om-os').expect(200)).text);
    assert.match(main, /<h1[^>]*>Vi har altid haft en svaghed for højtiderne<\/h1>/);
    assert.match(main, /Derfor startede vi Pyntvognen/);
    assert.match(main, /<img src="\/img\/seed\/om-os-have\.svg" alt="Have i skumringen/);
    assert.doesNotMatch(main, /<p[^>]*>\s*<\/p>|<h[12][^>]*>\s*<\/h[12]>/);
  });

  test('ingen udtalelser, årstal eller kontaktoplysninger, vi ikke har', async () => {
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
    // Uden adresse lover overskriften ikke, at der står en – og der er ingen tom liste. Linkene videre står der stadig.
    const aside = asideOf(html);
    assert.doesNotMatch(aside, /Her holder vi til|Kontaktoplysninger|Roskilde/);
    assert.doesNotMatch(aside, /<ul[^>]*>\s*<\/ul>/);
    assert.match(aside, /<h2[^>]*>[^<]+<\/h2>/);
    assert.ok(links(aside).some((l) => l.href === '/praktisk-info'));
    // Med adressen udfyldt igen står den under »Her holder vi til«.
    db.setSetting('address', 'Roskilde');
    const withAddress = asideOf((await agent.get('/kontakt')).text);
    assert.match(withAddress, /<h2[^>]*>Her holder vi til<\/h2>/);
    assert.match(withAddress, /Roskilde/);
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

  test('fejloversigten kan få fokus, linker til felterne – og scriptet sætter fokus på den', async () => {
    const { agent } = setup();
    const _csrf = await csrfOf(agent);
    const res = await agent.post('/kontakt').type('form').send({ _csrf, name: '', email: '', message: '' });
    assert.equal(res.status, 422);
    const main = mainOf(res.text);
    // Oversigten står før formularen og kan modtage fokus fra scriptet uden at komme med i tabulatorrækkefølgen.
    const box = main.match(/<div class="error-summary"[^>]*>/);
    assert.ok(box, 'fejloversigten mangler');
    assert.match(box[0], /role="alert"/);
    assert.match(box[0], /tabindex="-1"/);
    assert.match(box[0], /data-error-summary/);
    assert.ok(main.indexOf(box[0]) < main.indexOf('<form'), 'fejloversigten skal stå før formularen');
    // Formularen kommer tilbage til oversigten selv (#fejl): et anker på noget, der kan få fokus, flytter både siden og fokus derhen –
    // også uden JavaScript. (Et anker på hele afsnittet ville få browseren til at fjerne fokus fra oversigten igen.)
    assert.match(box[0], /\sid="fejl"/);
    assert.match(main, /<form method="post" action="\/kontakt#fejl" novalidate>/);
    assert.equal(count(main, /\sid="fejl"/g), 1);
    const summary = cut(main, box[0], '</div>');
    assert.deepEqual(links(summary).map((l) => l.href), ['#name', '#email', '#message']);
    for (const l of links(summary)) assert.match(main, new RegExp(`id="${l.href.slice(1)}"`));
    // Fælles script: fejloversigten får fokus, når siden er hentet, så den bliver læst op, og tastaturet starter dér.
    const js = read('public/js/site.js');
    assert.match(js, /querySelector\('\[data-error-summary\]'\)/);
    assert.match(js, /\.focus\(/);
    // Uden fejl er der ingen oversigt.
    assert.doesNotMatch(mainOf((await agent.get('/kontakt')).text), /error-summary/);
  });

  test('en for kort besked får sin egen fejltekst – ikke »Skriv kort«, når kunden netop har skrevet kort', async () => {
    const { agent, db, sent } = setup();
    const _csrf = await csrfOf(agent);
    const good = { _csrf, topic: 'Andet', name: 'Test Testesen', email: 'test@example.com' };
    const short = await agent.post('/kontakt').type('form').send({ ...good, message: 'Hej' });
    assert.equal(short.status, 422);
    const main = mainOf(short.text);
    assert.match(main, /<p class="error" id="message-fejl">Skriv lidt mere om, hvad vi kan hjælpe med\.<\/p>/);
    assert.doesNotMatch(main, /Skriv kort/);
    // Feltet er markeret, peger på både hjælpeteksten og fejlen, og det indtastede står der stadig.
    const field = main.match(/<textarea id="message"[^>]*>/)[0];
    assert.match(field, /aria-invalid="true"/);
    assert.match(field, /aria-describedby="message-hjaelp message-fejl"/);
    assert.match(main, />Hej<\/textarea>/);
    assert.match(main, /value="Test Testesen"/);
    assert.match(main, /value="test@example\.com"/);
    assert.match(main, /<option selected>Andet<\/option>/);
    // Kun beskeden er forkert.
    assert.doesNotMatch(main, /id="name-fejl"|id="email-fejl"/);
    // Mellemrum tæller ikke som tekst.
    const spaces = await agent.post('/kontakt').type('form').send({ ...good, message: '  Hej   ' });
    assert.equal(spaces.status, 422);
    // En helt tom besked: kunden bliver bedt om at skrive, hvad det drejer sig om.
    const empty = await agent.post('/kontakt').type('form').send({ ...good, message: '' });
    assert.equal(empty.status, 422);
    assert.match(mainOf(empty.text), /<p class="error" id="message-fejl">Skriv kort, hvad vi kan hjælpe med\.<\/p>/);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM messages').n, 0);
    assert.equal(sent.length, 0);
    // Fem tegn er nok.
    await agent.post('/kontakt').type('form').send({ ...good, message: 'Ring.' }).expect(302);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM messages').n, 1);
  });

  test('spamfælden: er det skjulte felt udfyldt, gemmes og sendes der ingenting', async () => {
    const { agent, db, sent } = setup();
    const page = mainOf((await agent.get('/kontakt')).text);
    // Fælden er skjult for skærmlæsere og kan ikke nås med tabulatoren – men har en etiket, hvis den alligevel bliver set.
    const trap = cut(page, '<div class="hp"', '</div>');
    assert.match(trap, /aria-hidden="true"/);
    assert.match(trap, /<label for="website">Lad dette felt være tomt<\/label>/);
    assert.match(trap, /<input type="text" id="website" name="website" tabindex="-1" autocomplete="off">/);
    assert.match(read('public/css/site.css'), /(^|\n)\.hp\s*\{[^}]*position:\s*absolute[^}]*left:\s*-\d{4,}px/);

    const _csrf = await csrfOf(agent);
    const res = await agent.post('/kontakt').type('form').send({
      _csrf, topic: 'Andet', name: 'Test Testesen', email: 'test@example.com', message: 'Vi skal holde fest for 40 gæster.', website: 'https://spam.example',
    });
    assert.equal(res.status, 422);
    const main = mainOf(res.text);
    // Beskeden er det, formularen kommer tilbage til: den har ankeret og kan få fokus.
    assert.match(main, /<div class="flash flash-error" role="alert" id="fejl" tabindex="-1" data-error-summary>Beskeden kunne ikke sendes\.<\/div>/);
    assert.equal(count(main, /\sid="fejl"/g), 1);
    assert.doesNotMatch(main, /Tak for din besked/);
    // Det indtastede står der stadig – men fældens felt bliver ikke fyldt ud igen.
    assert.match(main, /value="Test Testesen"/);
    assert.match(main, />Vi skal holde fest for 40 gæster\.<\/textarea>/);
    assert.doesNotMatch(main, /spam\.example/);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM messages').n, 0);
    assert.equal(sent.length, 0);
    // Uden fælden går den samme besked igennem.
    await agent.post('/kontakt').type('form').send({ _csrf, topic: 'Andet', name: 'Test Testesen', email: 'test@example.com', message: 'Vi skal holde fest for 40 gæster.', website: '' }).expect(302);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM messages').n, 1);
  });

  test('»(valgfrit)« skrives ens: telefon på kontaktsiden som felterne i »Min forespørgsel«', async () => {
    const { agent } = setup();
    const main = mainOf((await agent.get('/kontakt')).text);
    assert.match(main, /<label for="phone">Telefon <span class="muted">\(valgfrit\)<\/span><\/label>/);
    assert.doesNotMatch(main, /\(valgfri\)/);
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
    assert.match(res.text, /<title>Siden findes ikke – Pyntvognen<\/title>/);
    assert.equal(count(res.text, /<h1[\s>]/g), 1);
    assert.match(res.text, /<meta name="robots" content="noindex">/);
    assert.match(res.text, /<meta name="description" content="Vi kunne ikke finde den side, du leder efter\.[^"]*">/);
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
    assert.match(res.text, /<title>Der skete en fejl – Pyntvognen<\/title>/);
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
  // Testes i deres egne filer og følges ikke her. (/fest er væk og sender videre til /tilbud – se test/tilbud.test.js.)
  const LATER = ['/erhverv', '/inspiration', '/soeg'];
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
    const start = ['/', '/pynt', '/opsaetninger', '/praktisk-info', '/om-os', '/kontakt', '/forespoergsel', '/forespoergsel/oversigt', '/forespoergsel/tak', '/saadan-fungerer-det', '/pyntpakker', '/pakker', '/robots.txt'];
    for (const p of ctx.db.all('SELECT slug FROM products WHERE active = 1')) start.push(`/pynt/${p.slug}`);
    for (const p of ctx.db.all('SELECT slug FROM packages WHERE active = 1')) start.push(`/opsaetninger/${p.slug}`);
    for (const o of ctx.db.all('SELECT slug FROM occasions WHERE active = 1')) start.push(`/pynt?anledning=${o.slug}`, `/opsaetninger?anledning=${o.slug}`);
    const { pages, redirects } = await crawl(ctx, start);

    for (const { url, html } of pages) {
      for (const bad of FORBIDDEN) assert.ok(!html.includes(bad), `${url} indeholder »${bad}«`);
      if (url === '/robots.txt') continue;
      assert.match(html, /<html lang="da">/, url);
      const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
      assert.match(title, /\S.*Pyntvognen|Pyntvognen.*\S/, `${url} mangler en titel`);
      assert.equal(count(html, /<h1[\s>]/g), 1, `${url} skal have præcis én h1`);
      // Undtagelse: tilbudsformularen har kun salgsmailen i sit indhold – herfra kommer man videre via menuen og knappen »Send«.
      if (url.split('?')[0] !== '/tilbud') assert.ok(links(mainOf(html)).some((l) => l.href.startsWith('/')), `${url} har intet link videre`);
      // Alle billeder har en beskrivelse (tom kun for rene gentagelser), og ingen formularfelter står uden navn.
      for (const img of html.match(/<img\b[^>]*>/g) || []) assert.match(img, /\salt="/, `${url}: billede uden alt: ${img}`);
    }
    // Gennemgangen har faktisk været rundt på siden.
    const visited = new Set(pages.map((p) => p.url));
    for (const url of ['/', '/pynt', '/opsaetninger', '/praktisk-info', '/om-os', '/kontakt', '/forespoergsel', '/tilbud', '/tilbud?saeson=paaske', '/pynt/paaskehare-120-cm', '/opsaetninger/paaskehaven', '/pynt?anledning=paaske', '/pynt?anledning=jul']) {
      assert.ok(visited.has(url), `${url} blev ikke besøgt`);
    }
    assert.ok(pages.length >= 60, `kun ${pages.length} sider blev besøgt`);
    // De bevidste viderestillinger.
    assert.ok(redirects.some(([from, status, to]) => from === '/saadan-fungerer-det' && status === 301 && to === '/praktisk-info'));
    assert.ok(redirects.some(([from, status, to]) => from === '/pyntpakker' && status === 301 && to === '/opsaetninger'));
    assert.ok(redirects.some(([from, status, to]) => from === '/pakker' && status === 301 && to === '/opsaetninger'));
  });

  test('/pakker svarer 301 til /opsaetninger – og et filter i adressen følger med (afsnit 5.4)', async () => {
    const { agent } = setup();
    const res = await agent.get('/pakker').expect(301);
    assert.equal(res.headers.location, '/opsaetninger');
    await agent.get(res.headers.location).expect(200);
    const filtered = await agent.get('/pakker?gruppe=hoejtider').expect(301);
    assert.equal(filtered.headers.location, '/opsaetninger?gruppe=hoejtider');
    await agent.get(filtered.headers.location).expect(200);
    // Kun selve adressen: noget, der bare begynder med /pakker, er stadig en side, der ikke findes.
    await agent.get('/pakkerne').expect(404);
    await agent.get('/pakker/findes-ikke').expect(404);
  });

  test('informationssiderne og oversigterne har en metabeskrivelse', async () => {
    const { agent } = setup();
    for (const url of ['/', '/praktisk-info', '/om-os', '/kontakt', '/tilbud', '/pynt', '/opsaetninger', '/pynt/paaskehare-120-cm', '/opsaetninger/paaskehaven']) {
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

  test('forsiden linker til tilbudsformularen, påskepynten, inspirationen og Praktisk info – og sidehovedet til erhverv og søgningen', async () => {
    const { agent } = setup();
    const html = (await agent.get('/')).text;
    const main = mainOf(html);
    for (const href of ['/tilbud?saeson=paaske', '/pynt?anledning=paaske', '/inspiration', '/praktisk-info']) assert.ok(links(main).some((l) => l.href === href), `linket til ${href} mangler`);
    assert.ok(!links(main).some((l) => l.href === '/fest'), 'forsiden linker stadig til /fest');
    const header = headerOf(html);
    assert.ok(links(header).some((l) => l.href === '/erhverv'));
    assert.match(header, /<form[^>]*action="\/soeg"/);
  });
});

// ---------- Formularer: fejl kommer fra serveren, på dansk (afsnit 2) ----------

describe('formularer uden browserens egen validering', () => {
  // Alle <form …>-mærker i en skabelon. Et mærke kan have EJS indeni (fx action="<%= … %>"), og det indeholder selv »>«.
  const formTags = (source) => [...source.matchAll(/<form\b(?:<%[\s\S]*?%>|[^>])*>/g)].map((m) => m[0]);

  test('alle formularer i skabelonerne har novalidate – også administrationens', () => {
    const viewDir = path.join(ROOT, 'views');
    const files = fs.readdirSync(viewDir, { recursive: true }).map(String).filter((f) => f.endsWith('.ejs'));
    let forms = 0;
    for (const file of files) {
      for (const tag of formTags(fs.readFileSync(path.join(viewDir, file), 'utf8'))) {
        forms += 1;
        assert.match(tag, /\snovalidate(?=[\s>])/, `${file}: ${tag.slice(0, 90)} mangler novalidate`);
      }
    }
    assert.ok(forms >= 20, `fandt kun ${forms} formularer`);
  });

  test('også de færdige sider: hver formular har novalidate', async () => {
    const { agent, db } = setup();
    const _csrf = await csrfOf(agent, '/admin/login');
    assert.match(formTags((await agent.get('/admin/login')).text).join(''), /novalidate/);
    await agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    const urls = [
      '/', '/kontakt', '/tilbud', '/forespoergsel', '/pynt/paaskehare-120-cm', '/opsaetninger/paaskehaven',
      '/admin/forespoergsler', '/admin/reservationer', '/admin/produkter', '/admin/produkter/ny', `/admin/produkter/${productId(db, 'paaskehare-120-cm')}`,
      '/admin/pakker', '/admin/pakker/ny', `/admin/pakker/${db.get("SELECT id FROM packages WHERE slug = 'paaskehaven'").id}`,
      '/admin/forside', '/admin/anledninger/ny', `/admin/anledninger/${db.get("SELECT id FROM occasions WHERE slug = 'jul'").id}`,
      '/admin/beskeder', '/admin/indstillinger',
    ];
    for (const url of urls) {
      const tags = formTags((await agent.get(url).expect(200)).text);
      assert.ok(tags.length >= 1, `${url}: ingen formular på siden`);
      for (const tag of tags) assert.match(tag, /\snovalidate(?=[\s>])/, `${url}: ${tag}`);
    }
  });

  test('uden browserens hjælp svarer administrationen selv på dansk: tomt navn og tom adgangskode', async () => {
    const { agent, db } = setup();
    let _csrf = await csrfOf(agent, '/admin/login');
    const wrong = await agent.post('/admin/login').type('form').send({ _csrf, password: '' });
    assert.equal(wrong.status, 401);
    assert.match(wrong.text, /Forkert adgangskode\./);
    await agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    _csrf = await csrfOf(agent, '/admin/produkter/ny');
    const res = await agent.post('/admin/produkter/ny').field('_csrf', _csrf).field('name', '').field('price', '100');
    assert.equal(res.status, 422);
    assert.match(res.text, /Produktet skal have et navn\./);
    assert.equal(db.get("SELECT COUNT(*) AS n FROM products WHERE name = ''").n, 0);
  });

  test('en sæson i et forkert format giver en dansk fejl ved feltet – den forsvinder ikke bare', async () => {
    const { agent, db } = setup();
    let _csrf = await csrfOf(agent, '/admin/login');
    await agent.post('/admin/login').type('form').send({ _csrf, password: 'hemmelig' }).expect(302);
    const before = db.get("SELECT * FROM occasions WHERE slug = 'jul'");
    assert.ok(before.season_start && before.season_end, 'julen skal have en sæson i demo-indholdet');
    const url = `/admin/anledninger/${before.id}`;
    _csrf = await csrfOf(agent, url);
    const post = (fields) => {
      let req = agent.post(url).field('_csrf', _csrf).field('name', before.name).field('active', '1');
      for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
      return req;
    };
    const res = await post({ season_start: '1/11', season_end: before.season_end });
    assert.equal(res.status, 422);
    assert.match(res.text, /Sæsonens første dag skal skrives som måned og dag med to cifre hver, fx 11-01\./);
    // Det indtastede står der stadig, og feltet er mærket som forkert og peger på fejlteksten.
    const input = res.text.match(/<input[^>]*id="season_start"[^>]*>/)[0];
    assert.match(input, /value="1\/11"/);
    assert.match(input, /aria-invalid="true"/);
    assert.match(input, /aria-describedby="season_start-fejl"/);
    assert.match(res.text, /<p class="error" id="season_start-fejl">/);
    // Intet er gemt: sæsonen er den samme som før.
    const season = () => ({ ...db.get('SELECT season_start, season_end FROM occasions WHERE id = :id', { id: before.id }) });
    assert.deepEqual(season(), { season_start: before.season_start, season_end: before.season_end });
    // Begge felter tomme er stadig i orden: så har anledningen ingen sæson.
    await post({ season_start: '', season_end: '' }).expect(302);
    assert.deepEqual(season(), { season_start: '', season_end: '' });
    // Og det rigtige format gemmes.
    await post({ season_start: '11-15', season_end: '12-31' }).expect(302);
    assert.deepEqual(season(), { season_start: '11-15', season_end: '12-31' });
  });
});
