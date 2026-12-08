'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fitPackage } = require('../src/finder');

// En bordbaseret pakke som »Lille festpakke til otte borde« med tilvalget »To ekstra borddekorationer«.
function pakke(over = {}) {
  const addon = { id: 7, name: 'Borddekoration', price: 60, included_days: 0, extra_day_price: 0, unitQty: 2, addsTables: 2, maxCount: 4 };
  return { price: 995, included_days: 0, extra_day_price: 0, tables: 8, addons: [addon], tableAddon: addon, ...over };
}

test('fitPackage: pakken dækker antallet, som den er', () => {
  assert.deepEqual(fitPackage(pakke(), 8), { status: 'daekker', covered: 8, total: 995 });
  assert.equal(fitPackage(pakke(), 3).status, 'daekker');
});

test('fitPackage: ti borde kræver ét bord-tilvalg, og kun det ekstra koster', () => {
  const r = fitPackage(pakke(), 10);
  assert.equal(r.status, 'med-tilvalg');
  assert.equal(r.count, 1);
  assert.equal(r.covered, 10);
  assert.equal(r.extra, 120); // 1 × 2 stk. × 60 kr.
  assert.equal(r.total, 1115);
});

test('fitPackage: ni borde runder op til ét tilvalg, seksten bruger alle fire', () => {
  assert.equal(fitPackage(pakke(), 9).count, 1);
  const r = fitPackage(pakke(), 16);
  assert.equal(r.count, 4);
  assert.equal(r.covered, 16);
  assert.equal(r.total, 995 + 4 * 120);
});

test('fitPackage: flere borde, end tilvalget rækker til, giver »for-mange«', () => {
  assert.deepEqual(fitPackage(pakke(), 17), { status: 'for-mange', covered: 16 });
  assert.deepEqual(fitPackage(pakke({ addons: [], tableAddon: null }), 9), { status: 'for-mange', covered: 8 });
});

test('fitPackage: en pakke uden borde er »uden-borde«; uden et antal fra kunden dækker en bordpakke', () => {
  assert.deepEqual(fitPackage(pakke({ tables: 0 }), 10), { status: 'uden-borde', total: 995 });
  assert.equal(fitPackage(pakke(), 0).status, 'daekker');
  assert.equal(fitPackage(pakke(), 'abc').status, 'daekker');
  assert.equal(fitPackage(pakke(), undefined).covered, 8);
});

test('fitPackage: »Pris efter aftale« giver ingen samlet pris', () => {
  assert.equal(fitPackage(pakke({ price: 0 }), 8).total, null);
  const p = pakke();
  p.tableAddon.price = 0;
  const r = fitPackage(p, 10);
  assert.equal(r.status, 'med-tilvalg');
  assert.equal(r.extra, null);
  assert.equal(r.total, null);
});

test('fitPackage: ekstra dage tæller med, når pakken har en lejeperiode', () => {
  const r = fitPackage(pakke({ included_days: 3, extra_day_price: 100 }), 8, 5);
  assert.equal(r.total, 995 + 2 * 100);
});

// ---------- Pakkefinderens øvrige regler (designbeskrivelsens afsnit 6.3) ----------

const finder = require('../src/finder');

const OCC = {
  konfirmation: { slug: 'konfirmation', name: 'Konfirmation', group_slug: 'fest' },
  fest: { slug: 'fest', name: 'Fødselsdag og fest', group_slug: 'fest' },
  bryllup: { slug: 'bryllup', name: 'Bryllup', group_slug: 'bryllup' },
  sommer: { slug: 'sommer', name: 'Have og sommer', group_slug: 'have' },
  erhverv: { slug: 'erhverv', name: 'Erhverv', group_slug: 'erhverv' },
};

// En pakke, som kataloget ville give den: første anledning er den primære, og delene afgør stedet.
function katalogPakke(slug, { price = 995, tables = 0, occasions = ['fest'], placements = ['begge'], addon = null, ...over } = {}) {
  const occ = occasions.map((o, i) => ({ ...OCC[o], primary: i === 0 }));
  const tableAddon = addon && { id: 7, name: 'Borddekoration', addonLabel: 'To ekstra borddekorationer', price: 110, included_days: 0, extra_day_price: 0, unitQty: 2, addsTables: 2, maxCount: 4, ...addon };
  return {
    slug, name: slug, url: `/opsaetninger/${slug}`, active: 1, price, included_days: 0, extra_day_price: 0, tables,
    occasion: occ[0] || null, occasions: occ, group: occ[0] ? occ[0].group_slug : '',
    items: placements.map((placement) => ({ placement })),
    addons: tableAddon ? [tableAddon] : [], tableAddon: tableAddon || null,
    ...over,
  };
}

// Seed v3 i lille format: de tre festpakker, en havepakke uden borde og en erhvervspakke, der også har en sommeranledning.
function sortiment() {
  return [
    katalogPakke('bryllupspakke', { price: 2495, tables: 10, occasions: ['bryllup'], addon: { maxCount: 5 } }),
    katalogPakke('lille-festpakke', { price: 995, tables: 8, occasions: ['konfirmation', 'fest'], addon: {} }),
    katalogPakke('festpakke-fotobaggrund', { price: 1795, tables: 8, occasions: ['fest', 'konfirmation'], placements: ['begge', 'indendoers'], addon: {} }),
    katalogPakke('cafe-indgang-sommer', { price: 545, occasions: ['erhverv', 'sommer'], placements: ['udendoers', 'begge'] }),
    katalogPakke('sommerfest', { price: 325, occasions: ['sommer', 'fest'] }),
    katalogPakke('havefesten', { price: 995, occasions: ['bryllup', 'sommer'], placements: ['begge', 'udendoers'] }),
  ];
}
const slugs = (list) => list.map((e) => e.pkg.slug);

test('isPartyPackage: aktive pakker, hvis primære anledning ikke er i gruppen erhverv', () => {
  assert.equal(finder.isPartyPackage(katalogPakke('a', { occasions: ['fest'] })), true);
  assert.equal(finder.isPartyPackage(katalogPakke('b', { occasions: ['erhverv', 'sommer'] })), false, 'primær anledning er erhverv');
  assert.equal(finder.isPartyPackage(katalogPakke('c', { occasions: ['sommer', 'erhverv'] })), true, 'erhverv er kun en sekundær anledning');
  assert.equal(finder.isPartyPackage(katalogPakke('d', { occasions: ['fest'], active: 0 })), false, 'skjult pakke');
  assert.equal(finder.isPartyPackage(katalogPakke('e', { occasions: [] })), true, 'uden anledning er pakken ikke en erhvervspakke');
  assert.equal(finder.isPartyPackage(null), false);
});

test('findPackages: uden valg er alle festpakker med – og ingen erhvervspakker', () => {
  const r = finder.findPackages(sortiment());
  assert.deepEqual(slugs(r.results).sort(), ['bryllupspakke', 'festpakke-fotobaggrund', 'havefesten', 'lille-festpakke', 'sommerfest']);
  assert.deepEqual(r.nearest, []);
  assert.equal(r.ceiling, null);
});

test('findPackages: anledningen gælder alle pakkens anledninger, men erhvervspakker er aldrig med', () => {
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'konfirmation' }).results), ['lille-festpakke', 'festpakke-fotobaggrund']);
  // »sommer«: havefesten har den som sekundær anledning; caféens indgang har den også, men er en erhvervspakke.
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'sommer' }).results), ['sommerfest', 'havefesten']);
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'erhverv' }).results), [], 'erhverv er ikke en fest');
});

test('findPackages: stedet – alle dele skal kunne stå der', () => {
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'konfirmation', sted: 'ude' }).results), ['lille-festpakke']);
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'bryllup', sted: 'inde' }).results), ['bryllupspakke']);
  // Begge kan stå ude. Bordpakken står først (»dækker« før »uden borde«), selv om den er dyrest.
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'bryllup', sted: 'ude' }).results), ['bryllupspakke', 'havefesten']);
  // Et ukendt sted er ikke et valg.
  assert.equal(finder.findPackages(sortiment(), { anledning: 'bryllup', sted: 'constructor' }).results.length, 2);
});

test('findPackages: hvert resultat har pakken, hvordan den passer, og den samlede pris', () => {
  const [lille] = finder.findPackages(sortiment(), { anledning: 'konfirmation', borde: 10 }).results;
  assert.equal(lille.pkg.slug, 'lille-festpakke');
  assert.equal(lille.fit.status, 'med-tilvalg');
  assert.equal(lille.fit.count, 1);
  assert.equal(lille.total, 995 + 220);
  assert.deepEqual(lille.labels, []);
  const [otte] = finder.findPackages(sortiment(), { anledning: 'konfirmation', borde: 8 }).results;
  assert.deepEqual(otte.fit, { status: 'daekker', covered: 8, total: 995 });
  assert.equal(otte.total, 995);
});

test('findPackages: budgettet er et loft, der sammenlignes med prisen inkl. de nødvendige bord-tilvalg', () => {
  // 8 borde: pakken koster 995 kr. og holder sig under 1.000 kr.
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'konfirmation', budget: 'u1000', borde: 8 }).results), ['lille-festpakke']);
  // 10 borde: med ét tilvalg koster den 1.215 kr. – over loftet, selv om pakken alene er under.
  const ti = finder.findPackages(sortiment(), { anledning: 'konfirmation', budget: 'u1000', borde: 10 });
  assert.deepEqual(ti.results, []);
  assert.equal(ti.ceiling, 1000);
  // »1000-2500« er et loft på 2.500 kr. – ikke et interval: pakken til 995 kr. er med.
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'konfirmation', budget: '1000-2500', borde: 10 }).results), ['lille-festpakke', 'festpakke-fotobaggrund']);
  // 14 borde: 1.795 + 3 × 220 = 2.455 kr. er under 2.500 kr.; 16 borde: 2.675 kr. er over.
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'konfirmation', budget: '1000-2500', borde: 14 }).results), ['lille-festpakke', 'festpakke-fotobaggrund']);
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'konfirmation', budget: '1000-2500', borde: 16 }).results), ['lille-festpakke']);
  // »o2500« og et ukendt budget er intet loft.
  assert.equal(finder.findPackages(sortiment(), { budget: 'o2500' }).results.length, 5);
  assert.equal(finder.findPackages(sortiment(), { budget: 'o2500' }).ceiling, null);
  assert.equal(finder.findPackages(sortiment(), { budget: '__proto__' }).results.length, 5);
});

test('findPackages: grænsen er med – præcis 1.000 kr. er »højst 1.000 kr.«', () => {
  const pk = [katalogPakke('lige-paa', { price: 1000 }), katalogPakke('en-over', { price: 1001 })];
  assert.deepEqual(slugs(finder.findPackages(pk, { budget: 'u1000' }).results), ['lige-paa']);
});

test('findPackages: sortering – dækker, med tilvalg, uden borde; derefter pris', () => {
  const pk = [
    katalogPakke('uden-borde-billig', { price: 100 }),
    katalogPakke('tilvalg-dyr', { price: 1795, tables: 8, addon: {} }),
    katalogPakke('daekker-dyr', { price: 2495, tables: 10 }),
    katalogPakke('tilvalg-billig', { price: 995, tables: 8, addon: {} }),
    katalogPakke('daekker-billig', { price: 1500, tables: 12 }),
    katalogPakke('uden-borde-dyr', { price: 900 }),
  ];
  assert.deepEqual(slugs(finder.findPackages(pk, { borde: 10 }).results),
    ['daekker-billig', 'daekker-dyr', 'tilvalg-billig', 'tilvalg-dyr', 'uden-borde-billig', 'uden-borde-dyr']);
  // Uden et antal borde dækker alle bordpakker – så er det prisen, der afgør rækkefølgen blandt dem.
  assert.deepEqual(slugs(finder.findPackages(pk).results),
    ['tilvalg-billig', 'daekker-billig', 'tilvalg-dyr', 'daekker-dyr', 'uden-borde-billig', 'uden-borde-dyr']);
});

test('findPackages: samme pris og samme status beholder katalogets rækkefølge', () => {
  const pk = [katalogPakke('b', { price: 500 }), katalogPakke('a', { price: 500 })];
  assert.deepEqual(slugs(finder.findPackages(pk).results), ['b', 'a']);
});

test('findPackages: pakker uden pris kommer sidst – også med et budget', () => {
  const pk = [
    katalogPakke('efter-aftale', { price: 0, tables: 12 }),
    katalogPakke('uden-borde', { price: 300 }),
    katalogPakke('med-pris', { price: 995, tables: 8, addon: {} }),
  ];
  const r = finder.findPackages(pk, { borde: 10, budget: '1000-2500' });
  assert.deepEqual(slugs(r.results), ['med-pris', 'uden-borde', 'efter-aftale']);
  assert.equal(r.results[2].priceless, true);
  assert.equal(r.results[2].total, null);
  assert.equal(r.results[0].priceless, false);
  // Et tilvalg uden pris: den samlede pris kendes ikke, så pakken står sidst – men pakkens egen pris tæller stadig mod loftet.
  const tilvalgUdenPris = [katalogPakke('billig', { price: 800 }), katalogPakke('tilvalg-efter-aftale', { price: 600, tables: 8, addon: { price: 0 } })];
  assert.deepEqual(slugs(finder.findPackages(tilvalgUdenPris, { borde: 10, budget: 'u1000' }).results), ['billig', 'tilvalg-efter-aftale']);
  tilvalgUdenPris[1].price = 1200;
  assert.deepEqual(slugs(finder.findPackages(tilvalgUdenPris, { borde: 10, budget: 'u1000' }).results), ['billig']);
});

test('findPackages: flere borde, end pakken kan dække, er stadig et resultat – sidst blandt dem med pris', () => {
  const r = finder.findPackages(sortiment(), { anledning: 'fest', borde: 20 });
  assert.deepEqual(slugs(r.results), ['sommerfest', 'lille-festpakke', 'festpakke-fotobaggrund']);
  assert.deepEqual(r.results[1].fit, { status: 'for-mange', covered: 16 });
  assert.equal(r.results[1].total, null, 'der er ingen samlet pris, når vi skal lave et forslag');
  assert.equal(r.results[1].priceless, false, 'pakken har stadig sin egen pris');
  // Mod budgettet tæller pakkens egen pris: er den allerede over loftet, passer pakken ikke.
  assert.deepEqual(slugs(finder.findPackages(sortiment(), { anledning: 'konfirmation', borde: 20, budget: 'u1000' }).results), ['lille-festpakke']);
});

test('findPackages: intet passer – de nærmeste er mærket efter, hvad der er slækket på', () => {
  // Bryllup indendørs for højst 1.000 kr.: bryllupspakken kan stå inde, men koster 2.495 kr.; havefesten koster 995 kr., men skal stå ude.
  const r = finder.findPackages(sortiment(), { anledning: 'bryllup', sted: 'inde', budget: 'u1000' });
  assert.deepEqual(r.results, []);
  assert.deepEqual(r.nearest.map((e) => [e.pkg.slug, e.labels]), [
    ['bryllupspakke', ['Lidt over dit budget']], // afsnit 6.3 har kun dette ene budgetmærke
    ['havefesten', ['Passer til en anden placering']],
  ]);
  assert.equal(finder.LABEL_OVER_BUDGET, 'Lidt over dit budget');
  assert.equal(finder.LABEL_WELL_OVER_BUDGET, undefined, 'mærket »Over dit budget« står ikke i afsnit 6.3');
  assert.equal(finder.LABEL_OTHER_PLACE, 'Passer til en anden placering');
});

test('findPackages: »Lidt over dit budget« er det eneste budgetmærke (afsnit 6.3) – og kun når prisen er over loftet', () => {
  const pk = [1000, 1001, 1250, 1251, 2400].map((price) => katalogPakke(`p${price}`, { price }));
  const r = finder.findPackages(pk, { budget: 'u1000' });
  assert.deepEqual(slugs(r.results), ['p1000'], 'loftet er med');
  assert.deepEqual(finder.findPackages(pk.slice(1), { budget: 'u1000' }).nearest.map((e) => e.labels),
    [['Lidt over dit budget'], ['Lidt over dit budget'], ['Lidt over dit budget']]);
  const dyre = [3125, 3126].map((price) => katalogPakke(`p${price}`, { price }));
  assert.deepEqual(finder.findPackages(dyre, { budget: '1000-2500' }).nearest.map((e) => e.labels[0]), ['Lidt over dit budget', 'Lidt over dit budget']);
});

test('findPackages: »Lidt over dit budget« står kun, når prisen faktisk er over loftet – inkl. bord-tilvalg', () => {
  const r = finder.findPackages(sortiment(), { anledning: 'konfirmation', budget: 'u1000', borde: 10 });
  assert.deepEqual(r.nearest.map((e) => [e.pkg.slug, e.total, e.labels]), [
    ['lille-festpakke', 1215, ['Lidt over dit budget']],
    ['festpakke-fotobaggrund', 2015, ['Lidt over dit budget']],
  ]);
  // Udendørs konfirmation til 10 borde for højst 1.000 kr.: fotobaggrunden er både for dyr og til indendørs brug.
  const ude = finder.findPackages(sortiment(), { anledning: 'konfirmation', sted: 'ude', budget: 'u1000', borde: 10 });
  assert.deepEqual(ude.nearest.map((e) => [e.pkg.slug, e.labels]), [
    ['lille-festpakke', ['Lidt over dit budget']],
    ['festpakke-fotobaggrund', ['Lidt over dit budget', 'Passer til en anden placering']],
  ]);
  // En pakke uden pris er aldrig »over budgettet«.
  const udenPris = [katalogPakke('efter-aftale', { price: 0, placements: ['udendoers'] })];
  assert.deepEqual(finder.findPackages(udenPris, { sted: 'inde', budget: 'u1000' }).nearest.map((e) => e.labels), [['Passer til en anden placering']]);
});

test('findPackages: de nærmeste – først dem, der kun er over budgettet (billigste først), og højst tre', () => {
  const pk = [
    katalogPakke('anden-placering', { price: 500, placements: ['udendoers'] }),
    katalogPakke('dyr', { price: 2400 }),
    katalogPakke('lidt-over', { price: 1100 }),
    katalogPakke('begge-dele', { price: 1500, placements: ['udendoers'] }),
    katalogPakke('noget-over', { price: 1300 }),
  ];
  const r = finder.findPackages(pk, { sted: 'inde', budget: 'u1000' });
  assert.deepEqual(slugs(r.nearest), ['lidt-over', 'noget-over', 'dyr']);
  // Uden de to dyreste kommer den med en anden placering og til sidst den, hvor der er slækket på begge dele.
  assert.deepEqual(slugs(finder.findPackages([pk[0], pk[2], pk[3]], { sted: 'inde', budget: 'u1000' }).nearest), ['lidt-over', 'anden-placering', 'begge-dele']);
});

test('findPackages: har ingen pakke anledningen, er der hverken resultater eller nærmeste', () => {
  const r = finder.findPackages(sortiment(), { anledning: 'jul' });
  assert.deepEqual(r.results, []);
  assert.deepEqual(r.nearest, []);
});

test('findPackages: tåler alt i svarene uden at kaste', () => {
  for (const vaerdi of [undefined, null, '', 'abc', -1, 1e9, NaN, Infinity, ['a', 'b'], { a: 1 }, '__proto__', 'constructor', true]) {
    const r = finder.findPackages(sortiment(), { anledning: vaerdi, sted: vaerdi, budget: vaerdi, borde: vaerdi });
    assert.ok(Array.isArray(r.results) && Array.isArray(r.nearest));
  }
  assert.deepEqual(finder.findPackages(null).results, []);
  assert.deepEqual(finder.findPackages(undefined, null).results, []);
  // Et antal uden for 1–40 er ikke et antal borde: bordpakkerne »dækker« bare.
  assert.equal(finder.findPackages(sortiment(), { borde: 1e9 }).results.every((e) => e.fit.status !== 'for-mange'), true);
  assert.equal(finder.findPackages(sortiment(), { borde: -3 }).results.find((e) => e.pkg.slug === 'lille-festpakke').fit.status, 'daekker');
});

test('finderBudgets: to lofter og »intet loft« – teksterne skrevet med kr()', () => {
  // »o2500« er intet loft (afsnit 6.3): alle pakker kommer med, også de billige. Teksten må ikke love, at pakkerne koster over 2.500 kr.
  assert.deepEqual(finder.finderBudgets(), [
    { key: 'u1000', max: 1000, label: 'Op til 1.000 kr.', chosen: 'Op til 1.000 kr.' },
    { key: '1000-2500', max: 2500, label: 'Op til 2.500 kr.', chosen: 'Op til 2.500 kr.' },
    { key: 'o2500', max: null, label: 'Intet loft', chosen: 'Budget uden loft' },
  ]);
  for (const b of finder.finderBudgets()) assert.doesNotMatch(b.label + b.chosen, /Over 2\.500/);
  assert.equal(finder.budgetCeiling('u1000'), 1000);
  assert.equal(finder.budgetCeiling('1000-2500'), 2500);
  assert.equal(finder.budgetCeiling('o2500'), null);
  for (const v of ['', 'abc', undefined, null, ['u1000'], { key: 'u1000' }, 'constructor']) assert.equal(finder.budgetCeiling(v), null);
});

test('parseTables: 1–40 er et antal borde; tomt er »ved ikke«; alt andet er en fejl på dansk', () => {
  assert.deepEqual(finder.parseTables('8'), { value: 8, text: '8', error: '' });
  assert.deepEqual(finder.parseTables(' 40 '), { value: 40, text: '40', error: '' });
  assert.deepEqual(finder.parseTables('1'), { value: 1, text: '1', error: '' });
  for (const tom of ['', '   ', undefined, null]) assert.deepEqual(finder.parseTables(tom), { value: 0, text: '', error: '' });
  for (const skidt of ['0', '41', '-1', 'abc', '1e9', '2.5', '2,5', '08x', '١٢', '1000000000']) {
    const r = finder.parseTables(skidt);
    assert.equal(r.value, 0, skidt);
    assert.match(r.error, /mellem 1 og 40/, skidt);
    assert.equal(r.text, skidt);
  }
  // En liste eller et objekt fra adressen er ikke et svar – og heller ikke en fejl, kunden kan rette.
  for (const andet of [['8', '9'], { a: 1 }, 8, true]) assert.deepEqual(finder.parseTables(andet), { value: 0, text: '', error: '' });
  // Det, der vises igen i feltet, er kort – også når nogen sender en meget lang tekst.
  assert.ok(finder.parseTables('9'.repeat(5000)).text.length <= 12);
  assert.equal(finder.parseTables('1\u00002\u0007').text, '12', 'styretegn skrives ikke tilbage');
  assert.match(finder.parseTables('\u0000').error, /mellem 1 og 40/);
  // Flere end 40 borde: fejlen fortæller, at vi laver et forslag.
  assert.match(finder.parseTables('60').error, /forslag/);
});

test('parseChoices: kun kendte valg tæller – resten er »Ved ikke endnu«', () => {
  const occasions = [OCC.konfirmation, OCC.fest, OCC.bryllup];
  const c = finder.parseChoices({ anledning: 'konfirmation', sted: 'inde', budget: '1000-2500', borde: '10' }, occasions);
  assert.equal(c.anledning, 'konfirmation');
  assert.equal(c.occasion, OCC.konfirmation);
  assert.equal(c.sted, 'inde');
  assert.equal(c.budget, '1000-2500');
  assert.equal(c.borde, 10);
  assert.equal(c.bordeText, '10');
  assert.deepEqual(c.errors, {});
  assert.equal(c.any, true);

  const tom = finder.parseChoices({}, occasions);
  assert.deepEqual([tom.anledning, tom.occasion, tom.sted, tom.budget, tom.borde, tom.bordeText, tom.any], ['', null, '', '', 0, '', false]);
  assert.deepEqual(tom.errors, {});

  // Erhverv er ikke på listen over det, man kan fejre – og ukendte adresser er ikke et valg.
  for (const slug of ['erhverv', 'findes-ikke', '__proto__', 'constructor', 'toString', '<script>']) {
    assert.equal(finder.parseChoices({ anledning: slug, sted: slug, budget: slug }, occasions).any, false, slug);
  }
  // Lister og objekter (Express giver en liste for ?sted=inde&sted=ude).
  const liste = finder.parseChoices({ anledning: ['konfirmation', 'fest'], sted: ['inde'], budget: { key: 'u1000' }, borde: ['8'] }, occasions);
  assert.deepEqual([liste.anledning, liste.sted, liste.budget, liste.borde, liste.any], ['', '', '', 0, false]);
  assert.deepEqual(liste.errors, {});
  for (const q of [null, undefined, 'tekst', 7, []]) assert.equal(finder.parseChoices(q, occasions).any, false);
  assert.equal(finder.parseChoices({ anledning: 'konfirmation' }).any, false, 'uden en liste af anledninger er ingen anledning kendt');
});

test('parseChoices: et forkert antal borde giver en fejl ved feltet, og resten af svarene gælder stadig', () => {
  const c = finder.parseChoices({ anledning: 'bryllup', sted: 'ude', borde: '41' }, [OCC.bryllup]);
  assert.match(c.errors.borde, /mellem 1 og 40/);
  assert.equal(c.borde, 0);
  assert.equal(c.bordeText, '41');
  assert.deepEqual([c.anledning, c.sted, c.any], ['bryllup', 'ude', true]);
});

test('fitText: sætningen om, hvordan pakken passer – med tilvalgets egen tekst', () => {
  const p = pakke();
  p.tableAddon.addonLabel = 'To ekstra borddekorationer';
  assert.equal(finder.fitText(fitPackage(p, 8)), 'Dækker op til 8 borde');
  assert.equal(finder.fitText(fitPackage(p, 10)), 'Med 1 × To ekstra borddekorationer har du pynt til 10 borde');
  assert.equal(finder.fitText(fitPackage(p, 13)), 'Med 3 × To ekstra borddekorationer har du pynt til 14 borde');
  assert.equal(finder.fitText(fitPackage(p, 20)), 'Til mere end 16 borde laver vi et forslag');
  assert.equal(finder.fitText(fitPackage(pakke({ tables: 1 }), 1)), 'Dækker op til 1 bord');
  assert.equal(finder.fitText(fitPackage(pakke({ tables: 0 }), 10)), '');
  // Uden egen tekst bruges tilvalgets navn.
  assert.equal(finder.fitText(fitPackage(pakke(), 10)), 'Med 1 × Borddekoration har du pynt til 10 borde');
  assert.equal(finder.fitText(null), '');
});

test('packageLink: pakkens adresse med præcis de valg, der er truffet', () => {
  const pk = { url: '/opsaetninger/lille-festpakke' };
  assert.equal(finder.packageLink(pk, { borde: 10, anledning: 'konfirmation', sted: 'inde' }), '/opsaetninger/lille-festpakke?borde=10&anledning=konfirmation&sted=inde');
  assert.equal(finder.packageLink(pk, { borde: 10 }), '/opsaetninger/lille-festpakke?borde=10');
  assert.equal(finder.packageLink(pk, { anledning: 'konfirmation' }), '/opsaetninger/lille-festpakke?anledning=konfirmation');
  assert.equal(finder.packageLink(pk, { sted: 'ude', budget: 'u1000' }), '/opsaetninger/lille-festpakke?sted=ude', 'budgettet følger ikke med');
  assert.equal(finder.packageLink(pk, {}), '/opsaetninger/lille-festpakke');
  assert.equal(finder.packageLink(pk), '/opsaetninger/lille-festpakke');
  assert.equal(finder.packageLink(pk, { borde: 0, anledning: '', sted: '' }), '/opsaetninger/lille-festpakke');
  // Værdierne skrives, så de ikke kan bryde adressen.
  assert.equal(finder.packageLink(pk, { anledning: 'a&b=c' }), '/opsaetninger/lille-festpakke?anledning=a%26b%3Dc');
});

// ---------- Pakkesidens regnestykke (designbeskrivelsens afsnit 7.1) ----------

// »Lille festpakke til otte borde« med to tilvalg: »To ekstra borddekorationer« (antal-vælger) og en lyskæde (afkrydsning).
function festpakke(over = {}) {
  const borde = { id: 7, name: 'Borddekoration til ét bord', addonLabel: 'To ekstra borddekorationer', price: 110, included_days: 0, extra_day_price: 0, deposit: 0, unitQty: 2, addsTables: 2, maxCount: 4 };
  const kaede = { id: 9, name: 'Lyskæde 20 m', addonLabel: 'Tilføj lyskæde over bordene', price: 225, included_days: 7, extra_day_price: 15, deposit: 200, unitQty: 1, addsTables: 0, maxCount: 1 };
  return { name: 'Lille festpakke til otte borde', price: 995, included_days: 0, extra_day_price: 0, deposit: 0, tables: 8, addons: [borde, kaede], tableAddon: borde, ...over };
}
const valg = (q, id) => q.addons.find((a) => a.addon.id === id);

test('packageQuote: uden valg er det pakkens egen pris, og ingen tilvalg er valgt', () => {
  const q = finder.packageQuote(festpakke());
  assert.equal(q.price, 995);
  assert.equal(q.total, 995);
  assert.equal(q.addonTotal, 0);
  assert.equal(q.covered, 8);
  assert.equal(q.deposit, 0);
  assert.deepEqual(q.addons.map((a) => [a.addon.id, a.count, a.max, a.step, a.extra]), [[7, 0, 4, 220, 0], [9, 0, 1, 225, 0]]);
  assert.deepEqual(q.unpriced, []);
  assert.equal(q.fit.status, 'daekker');
});

test('packageQuote: ti borde forvælger ét bord-tilvalg – og merprisen er kun for det ekstra', () => {
  const q = finder.packageQuote(festpakke(), { borde: 10 });
  assert.equal(q.fit.status, 'med-tilvalg');
  assert.equal(valg(q, 7).count, 1);
  assert.equal(valg(q, 7).pieces, 2); // 1 valg × 2 stk.
  assert.equal(valg(q, 7).extra, 220); // 1 × 2 stk. × 110 kr. – pakkens egne otte dekorationer koster ikke mere
  assert.equal(valg(q, 7).tables, 2);
  assert.equal(valg(q, 9).count, 0);
  assert.equal(q.price, 995);
  assert.equal(q.addonTotal, 220);
  assert.equal(q.total, 1215);
  assert.equal(q.covered, 10);
  // Ni borde runder op til ét tilvalg; seksten bruger alle fire.
  assert.equal(finder.packageQuote(festpakke(), { borde: 9 }).covered, 10);
  assert.equal(finder.packageQuote(festpakke(), { borde: 16 }).total, 995 + 4 * 220);
});

test('packageQuote: depositum for et tilvalg med flere stk. pr. valg regnes pr. stk. – ikke pr. valg', () => {
  // Hver borddekoration har 50 kr. i depositum; ét valg er 2 stk. Tre valg er 6 stk. = 300 kr. oven i pakkens eget depositum.
  const pk = festpakke({ deposit: 100 });
  pk.addons[0].deposit = 50;
  const q = finder.packageQuote(pk, { counts: { 7: 3 } });
  assert.equal(valg(q, 7).pieces, 6);
  assert.equal(valg(q, 7).deposit, 300);
  assert.equal(q.deposit, 100 + 300);
  // Uden valg er der kun pakkens eget depositum.
  assert.equal(finder.packageQuote(pk).deposit, 100);
});

test('packageQuote: flere borde, end pakken kan dække, forvælger ingenting', () => {
  const q = finder.packageQuote(festpakke(), { borde: 20 });
  assert.equal(q.fit.status, 'for-mange');
  assert.equal(valg(q, 7).count, 0);
  assert.equal(q.total, 995);
  assert.equal(q.covered, 8);
});

test('packageQuote: kundens egne valg går forud for forvalget og holdes inden for 0 … max', () => {
  const q = finder.packageQuote(festpakke(), { borde: 10, counts: { 7: 3, 9: 1 } });
  assert.equal(valg(q, 7).count, 3);
  assert.equal(valg(q, 7).extra, 660);
  assert.equal(valg(q, 9).extra, 225);
  assert.equal(q.total, 995 + 660 + 225);
  assert.equal(q.covered, 14);
  assert.equal(q.deposit, 200); // lyskædens depositum
  assert.equal(valg(finder.packageQuote(festpakke(), { counts: { 7: 99 } }), 7).count, 4);
  assert.equal(valg(finder.packageQuote(festpakke(), { counts: { 9: 5 } }), 9).count, 1);
  for (const skidt of [-1, 'abc', NaN, null, [2], {}, '1.5x']) {
    assert.equal(valg(finder.packageQuote(festpakke(), { counts: { 7: skidt } }), 7).count, 0, String(skidt));
  }
  // Et valg på 0 er også et valg: så forvælges tilvalget ikke, selvom antallet af borde siger det.
  assert.equal(valg(finder.packageQuote(festpakke(), { borde: 10, counts: { 7: 0 } }), 7).count, 0);
  // Tal som tekst (fra en formular) tæller.
  assert.equal(valg(finder.packageQuote(festpakke(), { counts: { 7: '2' } }), 7).count, 2);
});

test('packageQuote: merprisen følger perioden – stk. pr. valg × produktets pris for perioden', () => {
  // 10 dage: lyskæden koster 225 + 3 × 15 = 270. Borddekorationen har »Lejeperiode efter aftale« og koster det samme.
  const q = finder.packageQuote(festpakke({ included_days: 7, extra_day_price: 20 }), { dage: 10, counts: { 7: 1, 9: 1 } });
  assert.equal(q.price, 995 + 3 * 20);
  assert.equal(valg(q, 9).step, 270);
  assert.equal(valg(q, 7).step, 220);
  assert.equal(q.total, 1055 + 270 + 220);
  assert.equal(q.from, false);
});

test('packageQuote: uden periode er prisen en »fra«-pris, når ekstra dage koster ekstra', () => {
  const q = finder.packageQuote(festpakke({ included_days: 7, extra_day_price: 20 }), { counts: { 9: 1 } });
  assert.equal(q.from, true);
  assert.equal(valg(q, 9).from, true);
  assert.equal(valg(q, 7).from, false); // »Lejeperiode efter aftale«
  assert.equal(q.totalFrom, true);
  // Uden ekstra dage i prisen er det ikke en »fra«-pris – og et tilvalg tæller kun med, når det er valgt.
  assert.equal(finder.packageQuote(festpakke()).totalFrom, false);
  assert.equal(finder.packageQuote(festpakke(), { counts: { 9: 1 } }).totalFrom, true);
  assert.equal(finder.packageQuote(festpakke({ included_days: 7, extra_day_price: 20 }), { dage: 3 }).totalFrom, false);
});

test('packageQuote: et tilvalg uden pris tæller ikke med i summen og står under »Pris efter aftale«', () => {
  const p = festpakke();
  p.addons[1].price = 0;
  const q = finder.packageQuote(p, { counts: { 7: 1, 9: 1 } });
  assert.equal(valg(q, 9).step, null);
  assert.equal(valg(q, 9).extra, null);
  assert.equal(q.addonTotal, 220);
  assert.equal(q.total, 1215);
  assert.deepEqual(q.unpriced, ['Tilføj lyskæde over bordene']);
  // Ikke valgt: så kræver det heller ikke et tilbud.
  assert.deepEqual(finder.packageQuote(p, { counts: { 7: 1 } }).unpriced, []);
});

test('packageQuote: en pakke uden pris har ingen sum – kun de valgte tilvalg med pris', () => {
  const q = finder.packageQuote(festpakke({ price: 0 }));
  assert.equal(q.price, null);
  assert.equal(q.total, null);
  assert.deepEqual(q.unpriced, ['Lille festpakke til otte borde']);
  const med = finder.packageQuote(festpakke({ price: 0 }), { counts: { 7: 2 } });
  assert.equal(med.total, 440);
});

test('packageQuote: en pakke uden borde har ingen borde at dække – og tåler manglende felter', () => {
  const q = finder.packageQuote({ name: 'Jul i forhaven', price: 1095, included_days: 30, extra_day_price: 30, deposit: 1000, tables: 0, addons: [] }, { borde: 10, dage: 31 });
  assert.equal(q.fit.status, 'uden-borde');
  assert.equal(q.covered, 0);
  assert.equal(q.price, 1125);
  assert.equal(q.total, 1125);
  assert.equal(q.deposit, 1000);
  assert.deepEqual(q.addons, []);
  assert.equal(finder.packageQuote({ name: 'Bar pakke', price: 100 }).total, 100);
});
