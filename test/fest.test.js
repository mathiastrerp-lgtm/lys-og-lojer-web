'use strict';
// Pakkefinderen »Find pynt til min fest« (/fest) – designbeskrivelsens afsnit 6.3.
// De forventede pakker, tekster og beløb er regnet ud fra demo-indholdet i afsnit 4.2 – ikke hentet fra skabelonen.
// De rene regler (src/finder.js) har deres egne tests i test/finder.test.js.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { setup } = require('./helpers');

// ---------- Hjælpere ----------

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// Teksten i et stykke html: uden mærker, med ét mellemrum mellem ordene.
const textOf = (html) => decode(html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// Ét stykke af siden, fra et start-mærke til det første slut-mærke efter det.
function cut(html, startTag, endTag) {
  const from = html.indexOf(startTag);
  assert.ok(from >= 0, `fandt ikke ${startTag} på siden`);
  const to = html.indexOf(endTag, from);
  assert.ok(to > from, `fandt ikke ${endTag} efter ${startTag}`);
  return html.slice(from, to + endTag.length);
}
const resultOf = (html) => cut(html, '<section class="section section-alt fest-result" id="resultat"', '</section>');
const formOf = (html) => cut(html, '<form class="fest-form"', '</form>');

function links(html) {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ href: decode(m[1]), text: textOf(m[2]) }));
}

// Pakkekortene i resultatet, i den rækkefølge de står: { slug, href, text, html }.
function cards(html) {
  return resultOf(html).split('<article').slice(1).map((part) => {
    const card = part.slice(0, part.indexOf('</article>'));
    const m = card.match(/class="card-title"><a href="([^"]+)"/);
    assert.ok(m, 'kortet har et link på navnet');
    const href = decode(m[1]);
    return { slug: href.replace('/opsaetninger/', '').split('?')[0], href, text: textOf(card), html: card };
  });
}
const slugs = (html) => cards(html).map((c) => c.slug);
const card = (html, slug) => {
  const found = cards(html).find((c) => c.slug === slug);
  assert.ok(found, `fandt ikke kortet for ${slug}`);
  return found;
};
const statusOf = (html) => {
  const m = resultOf(html).match(/<p class="result-count" id="resultat-antal" role="status">([\s\S]*?)<\/p>/);
  assert.ok(m, 'antallet af resultater står i et element med role="status"');
  return textOf(m[1]);
};

// De afkrydsede radioknapper og feltet »Antal borde« i formularen.
function chosen(html) {
  const form = formOf(html);
  const out = {};
  for (const m of form.matchAll(/<input type="radio"[^>]*>/g)) {
    if (!/\schecked\b/.test(m[0])) continue;
    out[m[0].match(/name="([^"]+)"/)[1]] = m[0].match(/value="([^"]*)"/)[1];
  }
  out.borde = decode(form.match(/<input[^>]*name="borde"[^>]*value="([^"]*)"/)[1]);
  return out;
}

const FESTPAKKER = ['bryllupspakke', 'festpakke-fotobaggrund', 'havefesten', 'julehuset', 'lille-festpakke', 'paaskehaven', 'sommerfest-lille-have', 'uhyggelig-indkoersel'];
const ERHVERVSPAKKER = ['cafe-indgang-foraar', 'cafe-indgang-sommer', 'cafe-indgang-efteraar', 'cafe-indgang-jul', 'firmaets-indgang'];
const FORSLAG = '/kontakt?emne=Forslag%20til%20fest';

// ---------- Siden og formularen ----------

describe('/fest – siden og formularen', () => {
  test('svarer 200 med dansk titel, én h1, en metabeskrivelse og links videre', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest').expect(200);
    assert.match(res.text, /<title>Find pynt til min fest – Lys og Løjer<\/title>/);
    assert.equal(res.text.match(/<h1[\s>]/g).length, 1);
    assert.match(res.text, /<h1[^>]*>Find pynt til min fest<\/h1>/);
    assert.match(res.text, /<meta name="description" content="[^"]{40,}">/);
    const main = cut(res.text, '<main', '</main>');
    const all = links(main);
    assert.ok(all.some((l) => l.href === '/erhverv' && l.text === 'Se løsninger til erhverv'), 'link til erhverv');
    assert.match(textOf(main), /Er det til en virksomhed\? Se løsninger til erhverv/);
    assert.ok(all.some((l) => l.href === '/pynt'), 'link til /pynt');
    assert.ok(all.some((l) => l.href === FORSLAG && l.text === 'Fortæl os om festen, så sender vi et forslag'), 'vejen videre');
  });

  test('øverst står billedet af den lille festpakke – mærket »Inspiration«, så længe det er en tegning', async () => {
    const { agent, db } = setup();
    const res = await agent.get('/fest').expect(200);
    const top = cut(res.text, '<div class="media fest-media"', '</div>');
    assert.match(top, /<img src="\/img\/seed\/konfirmation-borde\.svg" alt="[^"]{10,}"/);
    assert.match(top, /mark-inspiration[^>]*>Inspiration<span class="visually-hidden">: Billedet er en illustration/);
    assert.ok(res.text.indexOf('fest-media') < res.text.indexOf('<form class="fest-form"'), 'billedet står før formularen');
    // Samme billedfil på pakkens kort længere nede er en gentagelse og har en tom beskrivelse.
    assert.match(card(res.text, 'lille-festpakke').html, /<img src="\/img\/seed\/konfirmation-borde\.svg" alt=""/);
    assert.match(card(res.text, 'bryllupspakke').html, /<img src="\/img\/seed\/bryllupspakke\.svg" alt="[^"]{10,}"/);

    // Ejerens eget foto er ikke inspiration.
    db.run("UPDATE packages SET image_url = '/uploads/eget-foto.jpg' WHERE slug = 'lille-festpakke'");
    const own = cut((await agent.get('/fest').expect(200)).text, '<div class="media fest-media"', '</div>');
    assert.match(own, /<img src="\/uploads\/eget-foto\.jpg"/);
    assert.doesNotMatch(own, /Inspiration/);
  });

  test('uden den lille festpakke vises en anden festpakkes billede – siden virker stadig', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'lille-festpakke'");
    const res = await agent.get('/fest').expect(200);
    const top = cut(res.text, '<div class="media fest-media"', '</div>');
    assert.doesNotMatch(top, /konfirmation-borde/);
    assert.match(top, /<img src="\/img\/seed\/[a-z-]+\.svg" alt="[^"]+"/);
    db.run('UPDATE packages SET active = 0');
    const tom = await agent.get('/fest').expect(200);
    assert.doesNotMatch(tom.text, /fest-media/);
    assert.ok(links(tom.text).some((l) => l.href === FORSLAG));
  });

  test('formularen er en GET-formular med novalidate, der hopper til resultatet', async () => {
    const { agent } = setup();
    const form = formOf((await agent.get('/fest').expect(200)).text);
    assert.match(form, /^<form class="fest-form"[^>]*method="get"/);
    assert.match(form, /^<form[^>]*action="\/fest#resultat"/);
    assert.match(form, /^<form[^>]*novalidate/);
    assert.doesNotMatch(form, /_csrf/, 'en GET-formular har ingen CSRF-nøgle i adressen');
    assert.match(form, /<button[^>]*type="submit"/);
  });

  test('»Hvad skal I fejre?«: alle aktive anledninger undtagen gruppen erhverv, plus »Ved ikke endnu«', async () => {
    const { agent, db } = setup();
    const form = formOf((await agent.get('/fest').expect(200)).text);
    const group = cut(form, '<fieldset', '</fieldset>');
    assert.match(group, /<legend[^>]*>Hvad skal I fejre\?<\/legend>/);
    const values = [...group.matchAll(/<input type="radio"[^>]*name="anledning"[^>]*value="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual([...values].sort(), ['', 'bryllup', 'fest', 'halloween', 'jul', 'konfirmation', 'paaske', 'sommer']);
    assert.match(textOf(group), /Konfirmation/);
    assert.match(textOf(group), /Fødselsdag og fest/);
    assert.match(textOf(group), /Ved ikke endnu/);
    assert.doesNotMatch(textOf(group), /Erhverv/);

    // En skjult anledning kan ikke vælges; en ny anledning uden gruppe kan.
    db.run("UPDATE occasions SET active = 0 WHERE slug = 'halloween'");
    db.run("INSERT INTO occasions (slug, name, sort, active, group_slug) VALUES ('barnedaab', 'Barnedåb', 20, 1, '')");
    db.run("INSERT INTO occasions (slug, name, sort, active, group_slug) VALUES ('julefrokost-firma', 'Firmajulefrokost', 21, 1, 'erhverv')");
    const after = cut(formOf((await agent.get('/fest').expect(200)).text), '<fieldset', '</fieldset>');
    const now = [...after.matchAll(/name="anledning"[^>]*value="([^"]*)"/g)].map((m) => m[1]);
    assert.ok(now.includes('barnedaab'));
    assert.ok(!now.includes('halloween'));
    assert.ok(!now.includes('julefrokost-firma'));
  });

  test('»Hvor?«, »Budget« og »Antal borde« – radioknapper i fieldset med legend, og en etiket på feltet', async () => {
    const { agent } = setup();
    const form = formOf((await agent.get('/fest').expect(200)).text);
    const groups = form.split('<fieldset').slice(1).map((part) => part.slice(0, part.indexOf('</fieldset>')));
    assert.equal(groups.length, 3);
    const [, hvor, budget] = groups;

    assert.match(hvor, /<legend[^>]*>Hvor\?<\/legend>/);
    assert.deepEqual([...hvor.matchAll(/name="sted"[^>]*value="([^"]*)"/g)].map((m) => m[1]), ['inde', 'ude', '']);
    assert.match(textOf(hvor), /Indendørs – hjemme eller i et festlokale/);
    assert.match(textOf(hvor), /Udendørs – have, terrasse eller telt/);
    assert.match(textOf(hvor), /Ved ikke endnu/);

    assert.match(budget, /<legend[^>]*>Budget<\/legend>/);
    assert.deepEqual([...budget.matchAll(/name="budget"[^>]*value="([^"]*)"/g)].map((m) => m[1]), ['u1000', '1000-2500', 'o2500', '']);
    assert.match(textOf(budget), /Op til 1\.000 kr\./);
    assert.match(textOf(budget), /Op til 2\.500 kr\./);
    assert.match(textOf(budget), /Intet loft/); // o2500 er intet loft (6.3) – ikke »Over 2.500 kr.«
    assert.match(textOf(budget), /Ved ikke endnu/);

    // Hver radioknap har sin egen etiket.
    for (const m of form.matchAll(/<input type="radio"[^>]*id="([^"]+)"/g)) assert.ok(form.includes(`for="${m[1]}"`), `etiket til ${m[1]}`);
    assert.match(form, /<label for="borde">Antal borde/);
    assert.match(form, /<input[^>]*id="borde"[^>]*name="borde"[^>]*inputmode="numeric"/);
  });

  test('uden svar er »Ved ikke endnu« valgt i alle tre grupper, og feltet er tomt', async () => {
    const { agent } = setup();
    assert.deepEqual(chosen((await agent.get('/fest').expect(200)).text), { anledning: '', sted: '', budget: '', borde: '' });
  });

  test('svarene bliver stående i formularen', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=konfirmation&sted=inde&budget=1000-2500&borde=10').expect(200);
    assert.deepEqual(chosen(res.text), { anledning: 'konfirmation', sted: 'inde', budget: '1000-2500', borde: '10' });
  });
});

// ---------- Resultatet ----------

describe('/fest – hvilke pakker passer', () => {
  test('uden valg: alle festpakker og ingen erhvervspakker', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest').expect(200);
    assert.deepEqual(slugs(res.text).sort(), FESTPAKKER);
    for (const slug of ERHVERVSPAKKER) assert.ok(!res.text.includes(`/opsaetninger/${slug}`), `${slug} er en erhvervspakke`);
    assert.match(statusOf(res.text), /^8 pakker$/);
    // Linkene har ingen valg med.
    for (const c of cards(res.text)) assert.equal(c.href, `/opsaetninger/${c.slug}`);
    // Bordpakkerne står først (billigste først), derefter pakkerne uden borde (billigste først).
    assert.deepEqual(slugs(res.text), [
      'lille-festpakke', 'festpakke-fotobaggrund', 'bryllupspakke',
      'sommerfest-lille-have', 'paaskehaven', 'uhyggelig-indkoersel', 'havefesten', 'julehuset',
    ]);
  });

  test('kandidater: pakken skal have anledningen – men en erhvervspakke med anledningen er ikke med', async () => {
    const { agent } = setup();
    const sommer = await agent.get('/fest?anledning=sommer').expect(200);
    // »Caféens indgang – sommer« har også anledningen sommer, men dens primære anledning er erhverv.
    assert.deepEqual(slugs(sommer.text), ['sommerfest-lille-have', 'havefesten']);
    const jul = await agent.get('/fest?anledning=jul').expect(200);
    assert.deepEqual(slugs(jul.text), ['julehuset']); // ikke »Caféens indgang – jul« og »Pynt til firmaets indgang«
    assert.match(statusOf(jul.text), /^1 pakke passer til dine valg$/);
    // Sekundær anledning tæller: den lille festpakke er primært til konfirmation, men også til fest.
    const fest = await agent.get('/fest?anledning=fest').expect(200);
    assert.deepEqual(slugs(fest.text), ['lille-festpakke', 'festpakke-fotobaggrund', 'sommerfest-lille-have']);
  });

  test('en skjult pakke er ikke med', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET active = 0 WHERE slug = 'festpakke-fotobaggrund'");
    assert.deepEqual(slugs((await agent.get('/fest?anledning=konfirmation').expect(200)).text), ['lille-festpakke']);
  });

  test('konfirmation, 8 borde: den lille festpakke dækker', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=konfirmation&borde=8').expect(200);
    assert.deepEqual(slugs(res.text), ['lille-festpakke', 'festpakke-fotobaggrund']);
    const lille = card(res.text, 'lille-festpakke');
    assert.match(lille.text, /Lille festpakke til otte borde/);
    assert.match(lille.text, /Dækker op til 8 borde/);
    assert.match(lille.text, /995 kr\. Lejeperiode efter aftale Eksempelpris inkl\. moms/);
    assert.doesNotMatch(lille.text, /ekstra borddekorationer/);
    assert.match(statusOf(res.text), /^2 pakker passer til dine valg$/);
  });

  test('konfirmation, 10 borde: 1 × tilvalget og den samlede pris', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=konfirmation&borde=10').expect(200);
    const lille = card(res.text, 'lille-festpakke');
    assert.match(lille.text, /Med 1 × To ekstra borddekorationer har du pynt til 10 borde/);
    // 995 kr. + 1 × 2 stk. × 110 kr. = 1.215 kr.
    assert.match(lille.text, /1\.215 kr\. i alt Eksempelpris inkl\. moms/);
    assert.match(lille.text, /995 kr\. for pakken \+ 220 kr\. for tilvalget/);
    const foto = card(res.text, 'festpakke-fotobaggrund');
    assert.match(foto.text, /Med 1 × To ekstra borddekorationer har du pynt til 10 borde/);
    assert.match(foto.text, /2\.015 kr\. i alt/);
    // 13 borde runder op til 3 tilvalg = 14 borde: 995 + 3 × 220.
    const tretten = card((await agent.get('/fest?anledning=konfirmation&borde=13').expect(200)).text, 'lille-festpakke');
    assert.match(tretten.text, /Med 3 × To ekstra borddekorationer har du pynt til 14 borde/);
    assert.match(tretten.text, /1\.655 kr\. i alt/);
  });

  test('for mange borde: »Til mere end 16 borde laver vi et forslag« med link til kontakt', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=konfirmation&borde=20').expect(200);
    assert.deepEqual(slugs(res.text), ['lille-festpakke', 'festpakke-fotobaggrund']);
    const lille = card(res.text, 'lille-festpakke');
    assert.match(lille.text, /Til mere end 16 borde laver vi et forslag/);
    assert.ok(links(lille.html).some((l) => l.href === FORSLAG), 'kortet linker til kontakt');
    assert.doesNotMatch(lille.text, /i alt/, 'der er ingen samlet pris, når vi skal lave et forslag');
    // Ingen af pakkerne dækker 20 borde – det siger siden, i stedet for at kalde dem et match.
    assert.match(statusOf(res.text), /^Ingen pakke har pynt til 20 borde, som den er$/);
    assert.doesNotMatch(statusOf(res.text), /passer til dine valg/);
    // Bryllupspakken har ti borde og et tilvalg, der kan vælges fem gange: 20 borde dækkes med 5 × tilvalget.
    const bryllup = card((await agent.get('/fest?anledning=bryllup&borde=20').expect(200)).text, 'bryllupspakke');
    assert.match(bryllup.text, /Med 5 × To ekstra borddekorationer har du pynt til 20 borde/);
    assert.match(bryllup.text, /3\.595 kr\. i alt/);
  });

  test('en pakke uden borde står for sig selv, når nogle pakker dækker for få borde', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=fest&borde=20').expect(200);
    assert.deepEqual(slugs(res.text), ['sommerfest-lille-have', 'lille-festpakke', 'festpakke-fotobaggrund']);
    assert.match(statusOf(res.text), /^1 pakke passer til dine valg$/);
    assert.match(card(res.text, 'sommerfest-lille-have').text, /ikke bundet til et antal borde/);
    assert.match(textOf(resultOf(res.text)), /Pakker til færre borde/);
  });

  test('budgettet er et loft, der regnes inkl. de nødvendige bord-tilvalg', async () => {
    const { agent } = setup();
    // 8 borde for højst 1.000 kr.: den lille festpakke (995 kr.) passer; fotopakken (1.795 kr.) gør ikke.
    const otte = await agent.get('/fest?anledning=konfirmation&budget=u1000&borde=8').expect(200);
    assert.deepEqual(slugs(otte.text), ['lille-festpakke']);
    assert.doesNotMatch(otte.text, /over dit budget/i);
    // 10 borde: 1.215 kr. med tilvalget er over loftet, selv om pakken alene er under.
    const ti = await agent.get('/fest?anledning=konfirmation&budget=u1000&borde=10').expect(200);
    assert.match(statusOf(ti.text), /^Ingen pakker passer til alle dine valg$/);
    assert.match(card(ti.text, 'lille-festpakke').text, /Lidt over dit budget/);
    assert.match(card(ti.text, 'lille-festpakke').text, /1\.215 kr\. i alt/);
    // »Op til 2.500 kr.« er et loft – ikke et interval: pakken til 995 kr. er med.
    const loft = await agent.get('/fest?anledning=konfirmation&budget=1000-2500').expect(200);
    assert.deepEqual(slugs(loft.text), ['lille-festpakke', 'festpakke-fotobaggrund']);
    // 16 borde: fotopakken koster 1.795 + 4 × 220 = 2.675 kr. og er over 2.500 kr.
    assert.deepEqual(slugs((await agent.get('/fest?anledning=konfirmation&budget=1000-2500&borde=16').expect(200)).text), ['lille-festpakke']);
    // o2500 er intet loft – og hedder det: siden må ikke se ud, som om pakkerne til 325 kr. koster »over 2.500 kr.«.
    const alle = await agent.get('/fest?budget=o2500').expect(200);
    assert.deepEqual(slugs(alle.text).sort(), FESTPAKKER);
    assert.doesNotMatch(alle.text, /Over 2\.500 kr\./);
    assert.match(formOf(alle.text), /id="budget-o2500"[^>]*checked[^>]*>Intet loft</);
    assert.match(textOf(resultOf(alle.text)), /Dine valg: Budget uden loft/);
  });

  test('stedet: alle pakkens dele skal kunne stå der', async () => {
    const { agent } = setup();
    // Fotobaggrunden er kun til indendørs brug.
    assert.deepEqual(slugs((await agent.get('/fest?anledning=konfirmation&sted=ude').expect(200)).text), ['lille-festpakke']);
    assert.deepEqual(slugs((await agent.get('/fest?anledning=konfirmation&sted=inde').expect(200)).text), ['lille-festpakke', 'festpakke-fotobaggrund']);
    // Lysbuerne i »Bryllup i haven« skal stå ude.
    assert.deepEqual(slugs((await agent.get('/fest?anledning=bryllup&sted=inde').expect(200)).text), ['bryllupspakke']);
    assert.deepEqual(slugs((await agent.get('/fest?anledning=bryllup&sted=ude').expect(200)).text), ['bryllupspakke', 'havefesten']);
  });

  test('sortering: dækker → med tilvalg → uden borde; derefter pris', async () => {
    const { agent, db } = setup();
    // 9 borde til fest: begge bordpakker skal have ét tilvalg; sommerfesten (325 kr.) er billigst, men uden borde.
    assert.deepEqual(slugs((await agent.get('/fest?anledning=fest&borde=9').expect(200)).text), ['lille-festpakke', 'festpakke-fotobaggrund', 'sommerfest-lille-have']);
    // Dækker fotopakken ti borde, som den er, kommer den før den billigere pakke, der skal have et tilvalg.
    db.run("UPDATE packages SET tables = 10 WHERE slug = 'festpakke-fotobaggrund'");
    assert.deepEqual(slugs((await agent.get('/fest?anledning=fest&borde=9').expect(200)).text), ['festpakke-fotobaggrund', 'lille-festpakke', 'sommerfest-lille-have']);
    // Uden et antal borde dækker begge – så er den billigste først.
    assert.deepEqual(slugs((await agent.get('/fest?anledning=fest').expect(200)).text), ['lille-festpakke', 'festpakke-fotobaggrund', 'sommerfest-lille-have']);
  });

  test('»Pris efter aftale« står sidst – også med et budget – og uden prismærke', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET price = 0 WHERE slug = 'lille-festpakke'");
    const res = await agent.get('/fest?anledning=fest&budget=1000-2500&borde=8').expect(200);
    assert.deepEqual(slugs(res.text), ['festpakke-fotobaggrund', 'sommerfest-lille-have', 'lille-festpakke']);
    const lille = card(res.text, 'lille-festpakke');
    assert.match(lille.text, /Pris efter aftale/);
    assert.doesNotMatch(lille.text, /0 kr\./);
    assert.doesNotMatch(lille.text, /Eksempelpris/);
    assert.doesNotMatch(lille.text, /over dit budget/i);
  });

  test('et bord-tilvalg uden pris: pakkens pris står der, og tilvalget er »Pris efter aftale«', async () => {
    const { agent, db } = setup();
    db.run("UPDATE products SET price = 0 WHERE slug = 'borddekoration'");
    const res = await agent.get('/fest?anledning=konfirmation&borde=10').expect(200);
    const lille = card(res.text, 'lille-festpakke');
    assert.match(lille.text, /Med 1 × To ekstra borddekorationer har du pynt til 10 borde/);
    assert.match(lille.text, /995 kr\. for pakken/);
    assert.match(lille.text, /Pris efter aftale/);
    assert.doesNotMatch(lille.text, /i alt/);
  });
});

describe('/fest – intet passer', () => {
  test('de nærmeste pakker er mærket efter, hvad der er slækket på, og der er en vej videre', async () => {
    const { agent } = setup();
    // Bryllup indendørs for højst 1.000 kr.: bryllupspakken koster 2.495 kr.; »Bryllup i haven« koster 995 kr., men skal stå ude.
    const res = await agent.get('/fest?anledning=bryllup&sted=inde&budget=u1000').expect(200);
    assert.match(statusOf(res.text), /^Ingen pakker passer til alle dine valg$/);
    assert.deepEqual(slugs(res.text), ['bryllupspakke', 'havefesten']);
    const dyr = card(res.text, 'bryllupspakke');
    // Afsnit 6.3 har ét budgetmærke: »Lidt over dit budget«. Prisen står på kortet, så kunden kan se, hvor meget.
    assert.match(dyr.text, /Lidt over dit budget/);
    assert.doesNotMatch(dyr.text.replace(/Lidt over dit budget/g, ''), /Over dit budget/i);
    assert.doesNotMatch(dyr.text, /Passer til en anden placering/);
    assert.match(dyr.text, /2\.495 kr\./);
    const ude = card(res.text, 'havefesten');
    assert.match(ude.text, /Passer til en anden placering/);
    assert.doesNotMatch(ude.text, /over dit budget/i, 'prisen på 995 kr. er ikke over loftet');
    // Vejen videre står i resultatet – før kortene.
    const result = resultOf(res.text);
    const forward = links(result).find((l) => l.href === FORSLAG);
    assert.equal(forward.text, 'Fortæl os om festen, så sender vi et forslag');
    assert.ok(result.indexOf('Fortæl os om festen') < result.indexOf('<article'), 'vejen videre står før de nærmeste pakker');
    assert.ok(links(result).some((l) => l.href.startsWith('/pynt')), 'link til at leje enkeltvis');
  });

  test('begge mærker, når der er slækket på begge dele', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=konfirmation&sted=ude&budget=u1000&borde=10').expect(200);
    assert.deepEqual(slugs(res.text), ['lille-festpakke', 'festpakke-fotobaggrund']);
    const foto = card(res.text, 'festpakke-fotobaggrund');
    assert.match(foto.text, /Lidt over dit budget/); // 2.015 kr. mod et loft på 1.000 kr. – 6.3 har kun dette mærke
    assert.match(foto.text, /Passer til en anden placering/);
    const lille = card(res.text, 'lille-festpakke');
    assert.match(lille.text, /Lidt over dit budget/); // 1.215 kr.
    assert.doesNotMatch(lille.text, /Passer til en anden placering/);
  });

  test('ingen pakker med anledningen: siden siger det og viser vejen videre', async () => {
    const { agent, db } = setup();
    db.run("INSERT INTO occasions (slug, name, sort, active, group_slug) VALUES ('barnedaab', 'Barnedåb', 20, 1, 'fest')");
    const res = await agent.get('/fest?anledning=barnedaab').expect(200);
    assert.match(statusOf(res.text), /^Ingen pakker passer til alle dine valg$/);
    assert.deepEqual(cards(res.text), []);
    const result = resultOf(res.text);
    assert.ok(links(result).some((l) => l.href === FORSLAG && l.text === 'Fortæl os om festen, så sender vi et forslag'));
    assert.ok(links(result).some((l) => l.href.startsWith('/pynt')));
  });
});

// ---------- Links, produkter, fejl og prismærke ----------

describe('/fest – links med valgene', () => {
  test('linkene til pakkerne har præcis de valg, der er truffet', async () => {
    const { agent } = setup();
    const alle = await agent.get('/fest?anledning=konfirmation&sted=inde&budget=1000-2500&borde=10').expect(200);
    assert.equal(card(alle.text, 'lille-festpakke').href, '/opsaetninger/lille-festpakke?borde=10&anledning=konfirmation&sted=inde');
    assert.equal(card(alle.text, 'festpakke-fotobaggrund').href, '/opsaetninger/festpakke-fotobaggrund?borde=10&anledning=konfirmation&sted=inde');

    const tilfaelde = [
      ['/fest?borde=10', '/opsaetninger/lille-festpakke?borde=10'],
      ['/fest?anledning=konfirmation', '/opsaetninger/lille-festpakke?anledning=konfirmation'],
      ['/fest?sted=ude', '/opsaetninger/lille-festpakke?sted=ude'],
      ['/fest?budget=u1000', '/opsaetninger/lille-festpakke'], // budgettet følger ikke med
      ['/fest?anledning=fest&sted=inde', '/opsaetninger/lille-festpakke?anledning=fest&sted=inde'],
      ['/fest?anledning=&sted=&budget=&borde=', '/opsaetninger/lille-festpakke'], // »Ved ikke endnu« i det hele
      ['/fest?anledning=konfirmation&borde=99', '/opsaetninger/lille-festpakke?anledning=konfirmation'], // et ugyldigt antal følger ikke med
      ['/fest?anledning=findes-ikke&sted=maanen&borde=8', '/opsaetninger/lille-festpakke?borde=8'],
    ];
    for (const [url, href] of tilfaelde) assert.equal(card((await agent.get(url).expect(200)).text, 'lille-festpakke').href, href, url);
  });

  test('også de nærmeste pakker får valgene med', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=bryllup&sted=inde&budget=u1000').expect(200);
    assert.equal(card(res.text, 'havefesten').href, '/opsaetninger/havefesten?anledning=bryllup&sted=inde');
  });
});

describe('/fest – »Eller lej enkeltvis«', () => {
  const produkter = (html) => {
    const section = cut(html, '<section class="section fest-single"', '</section>');
    return section.split('<article').slice(1).map((part) => part.match(/class="card-title"><a href="\/pynt\/([^"]+)"/)[1]);
  };

  test('op til fire produkter med anledningen', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=konfirmation').expect(200);
    assert.match(res.text, /<h2[^>]*>Eller lej enkeltvis<\/h2>/);
    assert.deepEqual(produkter(res.text), ['borddekoration', 'velkomstskilt', 'fotobaggrund', 'bryllupsbue']);
    assert.ok(res.text.indexOf('fest-single') > res.text.indexOf('id="resultat"'), 'produkterne står under pakkerne');
    assert.ok(links(res.text).some((l) => l.href === '/pynt?anledning=konfirmation'), 'link til alt til anledningen');
    // Jul har andre varer – og ingen af festens.
    const jul = produkter((await agent.get('/fest?anledning=jul').expect(200)).text);
    assert.equal(jul.length, 4);
    assert.ok(jul.includes('oplyst-rensdyr'));
    assert.ok(!jul.includes('borddekoration'));
  });

  test('med et sted vises kun det, der kan stå der', async () => {
    const { agent } = setup();
    const ude = produkter((await agent.get('/fest?anledning=konfirmation&sted=ude').expect(200)).text);
    assert.ok(!ude.includes('fotobaggrund'), 'fotobaggrunden er kun til indendørs brug');
    assert.deepEqual(ude, ['borddekoration', 'velkomstskilt', 'bryllupsbue', 'styling-af-festen']);
  });

  test('uden en anledning er der ingen produkter – kun et link til at leje enkeltvis', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?sted=inde').expect(200);
    assert.doesNotMatch(res.text, /fest-single/);
    assert.doesNotMatch(res.text, /href="\/pynt\/[a-z]/);
    assert.ok(links(res.text).some((l) => l.href === '/pynt'));
  });

  test('en anledning uden varer giver ingen tom sektion', async () => {
    const { agent, db } = setup();
    db.run("INSERT INTO occasions (slug, name, sort, active, group_slug) VALUES ('barnedaab', 'Barnedåb', 20, 1, 'fest')");
    assert.doesNotMatch((await agent.get('/fest?anledning=barnedaab').expect(200)).text, /fest-single/);
  });
});

describe('/fest – antal borde', () => {
  test('et antal uden for 1–40 giver en dansk fejl ved feltet – og resten af svarene gælder stadig', async () => {
    const { agent } = setup();
    for (const borde of ['0', '41', '-1', 'abc', '1e9', '2.5']) {
      const res = await agent.get(`/fest?anledning=konfirmation&sted=inde&borde=${encodeURIComponent(borde)}`).expect(200);
      const form = formOf(res.text);
      assert.match(form, /<p class="error" id="borde-fejl">[^<]*mellem 1 og 40[^<]*<\/p>/, borde);
      assert.match(form, /<input[^>]*id="borde"[^>]*aria-describedby="[^"]*borde-fejl[^"]*"[^>]*aria-invalid="true"/, borde);
      assert.match(form, /class="field[^"]* has-error/, borde);
      // Det, kunden skrev, står stadig i feltet, og de andre svar gælder.
      assert.deepEqual(chosen(res.text), { anledning: 'konfirmation', sted: 'inde', budget: '', borde }, borde);
      assert.deepEqual(slugs(res.text), ['lille-festpakke', 'festpakke-fotobaggrund'], borde);
      assert.equal(card(res.text, 'lille-festpakke').href, '/opsaetninger/lille-festpakke?anledning=konfirmation&sted=inde', borde);
    }
  });

  test('formularen hopper til resultatet – så fejlen står også dér, med et link op til feltet', async () => {
    const { agent } = setup();
    const result = resultOf((await agent.get('/fest?anledning=konfirmation&borde=41').expect(200)).text);
    // Sektionen kan få fokus fra ankeret, og fejlen og antallet læses op sammen med dens overskrift.
    assert.match(result, /^<section[^>]*aria-labelledby="resultat-titel" aria-describedby="resultat-fejl resultat-antal" tabindex="-1">/);
    const summary = cut(result, '<div class="error-summary', '</div>');
    assert.match(summary, /id="resultat-fejl" tabindex="-1" data-error-summary/, 'beskeden får fokus, når siden er hentet uden anker');
    assert.match(textOf(summary), /Antal borde er ikke regnet med/);
    assert.deepEqual(links(summary).map((l) => l.href), ['#borde']);
    assert.match(links(summary)[0].text, /mellem 1 og 40/);
    assert.ok(result.indexOf('error-summary') < result.indexOf('<article'), 'fejlen står før kortene');
    // Uden fejl er der ingen fejlbesked.
    const ok = (await agent.get('/fest?anledning=konfirmation&borde=10').expect(200)).text;
    assert.doesNotMatch(ok, /error-summary|resultat-fejl/);
    // Antallet stod der fra sidens start, så role="status" læser det ikke op: sektionen, der får fokus, beskrives af det.
    assert.match(resultOf(ok), /^<section[^>]*aria-labelledby="resultat-titel" aria-describedby="resultat-antal" tabindex="-1">/);
    assert.match(resultOf(ok), /<p class="result-count" id="resultat-antal" role="status">2 pakker passer til dine valg<\/p>/);
  });

  test('1 og 40 er gyldige, og et tomt felt er ikke en fejl', async () => {
    const { agent } = setup();
    for (const borde of ['1', '40', '', '%20']) {
      const res = await agent.get(`/fest?anledning=konfirmation&borde=${borde}`).expect(200);
      assert.doesNotMatch(res.text, /borde-fejl/, borde);
      assert.doesNotMatch(formOf(res.text), /aria-invalid/, borde);
    }
    // 40 borde er flere, end konfirmationspakkerne kan dække.
    assert.match(card((await agent.get('/fest?anledning=konfirmation&borde=40').expect(200)).text, 'lille-festpakke').text, /Til mere end 16 borde laver vi et forslag/);
  });
});

describe('/fest – fjendtlige parametre', () => {
  const ANGREB = [
    'anledning=jul&anledning=fest&sted=inde&sted=ude&budget=u1000&budget=o2500&borde=1&borde=2', // lister
    'anledning[slug]=konfirmation&sted[]=inde&budget[key]=u1000&borde[]=8&borde[x][y]=1', // objekter
    '__proto__=1&constructor=1&prototype=1&hasOwnProperty=1',
    '__proto__[anledning]=konfirmation&constructor[prototype][sted]=inde',
    'anledning=__proto__&sted=constructor&budget=toString&borde=hasOwnProperty',
    'anledning=constructor&sted=__proto__&budget=__proto__&borde=__proto__',
    'anledning=findes-ikke&sted=maanen&budget=gratis',
    'anledning=erhverv',
    'borde=1e9', 'borde=-1', 'borde=abc', 'borde=NaN', 'borde=Infinity', 'borde=0x10', 'borde=%00', 'borde=9999999999999999999999',
    `borde=${'9'.repeat(3000)}`,
    `anledning=${'a'.repeat(3000)}`,
    'anledning=%E0%A4%A&sted=%FF', // ugyldig kodning
    'anledning=%3Cscript%3Ealert(1)%3C%2Fscript%3E&sted=%22%3E%3Cimg%20src%3Dx%20onerror%3D1%3E&budget=%27%3E%3Csvg%20onload%3D1%3E&borde=%3Cscript%3Ealert(2)%3C%2Fscript%3E',
  ];

  test('kaster aldrig – siden svarer 200 med alle festpakker, når intet af det er et valg', async () => {
    const { agent } = setup();
    for (const query of ANGREB) {
      const res = await agent.get(`/fest?${query}`);
      assert.equal(res.status, 200, query);
      assert.match(res.text, /<h1[^>]*>Find pynt til min fest<\/h1>/, query);
      assert.deepEqual(slugs(res.text).sort(), FESTPAKKER, query);
      const valg = chosen(res.text);
      assert.deepEqual([valg.anledning, valg.sted, valg.budget], ['', '', ''], query);
    }
  });

  test('gengives aldrig uden at være kodet', async () => {
    const { agent } = setup();
    const res = await agent.get(`/fest?${ANGREB[ANGREB.length - 1]}`).expect(200);
    assert.doesNotMatch(res.text, /<script>alert/);
    assert.doesNotMatch(res.text, /<img src=x/);
    assert.doesNotMatch(res.text, /<svg onload/);
    assert.doesNotMatch(res.text, /onerror=1>/);
    // Feltet viser det, der blev skrevet – kodet og kortet af.
    assert.match(formOf(res.text), /name="borde"[^>]*value="&lt;script&gt;aler"/);
    // Linkene til pakkerne har ingen af værdierne med.
    for (const c of cards(res.text)) assert.equal(c.href, `/opsaetninger/${c.slug}`);
    const lang = await agent.get(`/fest?borde=${'9'.repeat(3000)}`).expect(200);
    assert.ok(!lang.text.includes('9'.repeat(20)), 'en meget lang værdi skrives ikke tilbage på siden');
  });

  test('en liste er ikke et svar – heller ikke når første værdi er gyldig', async () => {
    const { agent } = setup();
    const res = await agent.get('/fest?anledning=konfirmation&anledning=konfirmation&borde=10&borde=10').expect(200);
    assert.deepEqual(chosen(res.text), { anledning: '', sted: '', budget: '', borde: '' });
    assert.doesNotMatch(res.text, /borde-fejl/);
  });
});

describe('/fest – prismærket', () => {
  test('»Eksempelpris inkl. moms« før priserne er godkendt – »inkl. moms« efter', async () => {
    const { agent, db } = setup();
    const url = '/fest?anledning=konfirmation&borde=10';
    const before = await agent.get(url).expect(200);
    for (const c of cards(before.text)) assert.match(c.text, /kr\. i alt Eksempelpris inkl\. moms/, c.slug);
    // Produkterne under pakkerne er små kort: prismærket står én gang under rækken.
    const single = textOf(cut(before.text, '<section class="section fest-single"', '</section>'));
    assert.match(single, /110 kr\./);
    assert.match(single, /Alle beløb er eksempelpriser inkl\. moms/);

    db.setSetting('prices_approved', '1');
    const after = await agent.get(url).expect(200);
    assert.doesNotMatch(cut(after.text, '<main', '</main>'), /eksempelpris/i);
    for (const c of cards(after.text)) assert.match(c.text, /kr\. i alt inkl\. moms/, c.slug);
    assert.match(textOf(cut(after.text, '<section class="section fest-single"', '</section>')), /Alle beløb er inkl\. moms/);
  });

  test('»Lejeperiode efter aftale« står ved prisen, når pakken ikke har en fast lejeperiode – også med bord-tilvalg', async () => {
    const { agent } = setup();
    // Uden valg: den lille festpakke (dage 0) og sommerfesten (7 dage) står i samme gitter.
    const alle = await agent.get('/fest').expect(200);
    assert.match(card(alle.text, 'lille-festpakke').text, /995 kr\. Lejeperiode efter aftale/);
    assert.match(card(alle.text, 'bryllupspakke').text, /2\.495 kr\. Lejeperiode efter aftale/);
    assert.match(card(alle.text, 'sommerfest-lille-have').text, /325 kr\. for op til 7 dage/);
    assert.doesNotMatch(card(alle.text, 'sommerfest-lille-have').text, /Lejeperiode efter aftale/);
    // Med bord-tilvalget: den samlede pris og perioden.
    const ti = await agent.get('/fest?anledning=konfirmation&borde=10').expect(200);
    assert.match(card(ti.text, 'lille-festpakke').text, /1\.215 kr\. i alt .*Lejeperiode efter aftale/);
  });

  test('hvert beløb fra kataloget i resultatet har prismærket – også uden valg og når intet passer', async () => {
    const { agent } = setup();
    for (const url of ['/fest', '/fest?anledning=bryllup&sted=inde&budget=u1000', '/fest?anledning=konfirmation&borde=20']) {
      const res = await agent.get(url).expect(200);
      assert.ok(cards(res.text).length > 0, url);
      for (const c of cards(res.text)) {
        assert.match(c.text, /\d kr\./, `${url}: ${c.slug} har en pris`);
        assert.match(c.text, /Eksempelpris inkl\. moms/, `${url}: ${c.slug}`);
      }
    }
  });
});

describe('/fest – ordvalg og løfter', () => {
  test('siden afgør ikke, om noget kan bookes, og lover ikke noget, vi ikke ved', async () => {
    const { agent } = setup();
    for (const url of ['/fest', '/fest?anledning=konfirmation&borde=10', '/fest?anledning=bryllup&sted=inde&budget=u1000', '/fest?anledning=konfirmation&borde=20']) {
      const main = textOf(cut((await agent.get(url).expect(200)).text, '<main', '</main>'));
      for (const ord of [/\bkurv/i, /\bbestil/i, /\bkøb/i, /lejeforespørgsel/i, /mest populære/i, /på lager/i, /\budsolgt/i, /12 34 56 78/, /hej@lysogloejer\.dk/]) {
        assert.doesNotMatch(main, ord, `${url}: ${ord}`);
      }
    }
  });
});
