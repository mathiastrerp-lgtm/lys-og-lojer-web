'use strict';
const { hasPrice, priceFor, addonPrice, fitsPlace, packageBudget, PACKAGE_BUDGETS, STEDER } = require('./catalog');
const { kr, plural } = require('./format');

// Pakkefinderens regler som rene funktioner, så de kan testes uden database.

// Passer pakken til antallet af borde – evt. med bord-tilvalget (»To ekstra borddekorationer«)?
// status:
//   'uden-borde'  – pakken er ikke bordbaseret
//   'daekker'     – pakken dækker antallet, som den er (også når kunden ikke har sagt, hvor mange borde)
//   'med-tilvalg' – pakken dækker antallet med `count` × bord-tilvalget
//   'for-mange'   – flere borde, end pakken kan dække: her laver vi et forslag
// `total` er prisen for pakken inkl. de nødvendige bord-tilvalg, eller null når noget af det er »Pris efter aftale«.
function fitPackage(pkg, borde, dage = 0) {
  const n = Math.floor(Number(borde)) || 0;
  const price = hasPrice(pkg) ? priceFor(pkg, dage) : null;
  const tables = Number(pkg.tables) || 0;
  if (!(tables > 0)) return { status: 'uden-borde', total: price };
  if (n <= tables) return { status: 'daekker', covered: tables, total: price };
  const addon = pkg.tableAddon || (pkg.addons || []).find((a) => a.addsTables > 0) || null;
  if (!addon) return { status: 'for-mange', covered: tables };
  const count = Math.ceil((n - tables) / addon.addsTables);
  if (count > (addon.maxCount || 1)) return { status: 'for-mange', covered: tables + (addon.maxCount || 1) * addon.addsTables };
  const extra = hasPrice(addon) ? addonPrice(addon, count, dage) : null;
  return {
    status: 'med-tilvalg', count, addon,
    covered: tables + count * addon.addsTables,
    extra, total: price === null || extra === null ? null : price + extra,
  };
}

// ---------- Svarene i pakkefinderen ----------

// Så mange borde kan man skrive i pakkefinderen. Er der flere, laver vi et forslag.
const MAX_TABLES = 40;

// »Hvor?« – teksterne ved de to steder. Nøglerne er de samme som filtret »sted« på pakkelisten (catalog.STEDER).
// `label` er hele teksten; `short` og `detail` er de to halvdele, så siden kan fremhæve det første ord.
const FINDER_PLACES = Object.freeze([
  { key: 'inde', short: 'Indendørs', detail: 'hjemme, i butikken eller på kontoret' },
  { key: 'ude', short: 'Udendørs', detail: 'have, terrasse eller telt' },
].map((p) => Object.freeze({ ...p, label: `${p.short} – ${p.detail}` })));

// Det, de nærmeste pakker mærkes med, når intet passer: hvad der er slækket på (afsnit 6.3).
// »Lidt over dit budget« står kun, når prisen faktisk er over loftet. Kortet viser selv prisen, så kunden kan se, hvor meget.
const LABEL_OVER_BUDGET = 'Lidt over dit budget';
const LABEL_OTHER_PLACE = 'Passer til en anden placering';
// Så mange af de nærmeste pakker vises, når intet passer.
const NEAREST_MAX = 3;

// En værdi fra adressen kan være hvad som helst (Express giver en liste for ?a=1&a=2). Kun en tekst er et svar.
const text = (v) => (typeof v === 'string' ? v : '');

// Budgettet er et loft i pakkefinderen – ikke et interval som på pakkelisten: »Op til 2.500 kr.« tager også pakken til 995 kr. med.
// max = null betyder intet loft (o2500 i afsnit 6.3). Det valg hedder »Intet loft« – »Over 2.500 kr.« ville love, at pakkerne
// koster mere end 2.500 kr., men alle pakker kommer med. `label` står på valget, `chosen` under »Dine valg«.
// Nøglerne er de samme som på pakkelisten, så et budgetvalg kan følge med fra forsiden.
function finderBudgets() {
  return PACKAGE_BUDGETS.map((b) => (b.max === null
    ? { key: b.key, max: null, label: 'Intet loft', chosen: 'Budget uden loft' }
    : { key: b.key, max: b.max, label: `Op til ${kr(b.max)}`, chosen: `Op til ${kr(b.max)}` }));
}

// Loftet i kroner for et budgetvalg – eller null, når der ikke er noget loft (»Intet loft«, »Ved ikke endnu« eller et ukendt valg).
function budgetCeiling(key) {
  const bucket = packageBudget(text(key));
  return bucket ? bucket.max : null;
}

// Antal borde som et helt tal mellem 1 og 40 – eller 0, når det ikke er et antal.
function tableCount(v) {
  const n = typeof v === 'number' ? v : /^\d{1,4}$/.test(text(v).trim()) ? Number(text(v).trim()) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_TABLES ? n : 0;
}

// Feltet »Antal borde«: valgfrit, 1–40. `value` er antallet (0 = ikke oplyst), `text` det, der skal stå i feltet igen,
// og `error` en dansk fejl til feltet. En liste eller et objekt fra adressen er ikke et svar – og heller ikke en fejl, kunden kan rette.
function parseTables(raw) {
  const typed = text(raw).trim();
  if (!typed) return { value: 0, text: '', error: '' };
  const value = tableCount(typed);
  if (value) return { value, text: String(value), error: '' };
  const tooMany = /^\d+$/.test(typed) && Number(typed) > MAX_TABLES;
  return {
    value: 0,
    // Det, kunden skrev, står i feltet igen – uden styretegn og aldrig som en hel roman.
    text: typed.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 12),
    error: tooMany
      ? `Her kan du vælge mellem 1 og ${MAX_TABLES} borde. Har du flere, så fortæl os om stedet – vi sender et forslag.`
      : `Skriv antal borde som et helt tal mellem 1 og ${MAX_TABLES}, fx 8.`,
  };
}

// Svarene fra adressen (/fest?anledning=…&sted=…&budget=…&borde=…). Alt, der ikke er et kendt valg, er »Ved ikke endnu«.
// `occasions` er de anledninger, man kan vælge (aktive, uden for gruppen erhverv). `any` er sand, når mindst ét svar gælder.
function parseChoices(query, occasions = []) {
  const q = query && typeof query === 'object' && !Array.isArray(query) ? query : {};
  const slug = text(q.anledning);
  const occasion = (slug && (occasions || []).find((o) => o.slug === slug)) || null;
  const sted = STEDER[text(q.sted)] ? q.sted : '';
  const budget = packageBudget(text(q.budget)) ? q.budget : '';
  const tables = parseTables(q.borde);
  return {
    anledning: occasion ? occasion.slug : '', occasion, sted, budget,
    borde: tables.value, bordeText: tables.text,
    errors: tables.error ? { borde: tables.error } : {},
    any: !!(occasion || sted || budget || tables.value),
  };
}

// ---------- Hvilke pakker passer? ----------

// Kandidater: aktive pakker, hvis primære anledning ikke er i gruppen erhverv. (En pakke uden anledning er ikke en erhvervspakke.)
function isPartyPackage(pkg) {
  if (!pkg || pkg.active === 0) return false;
  const group = pkg.group ?? (pkg.occasion && pkg.occasion.group_slug) ?? '';
  return group !== 'erhverv';
}

// Har pakken anledningen? Det gælder alle pakkens anledninger – ikke kun den primære.
function hasOccasion(pkg, slug) {
  return (pkg.occasions || []).some((o) => o.slug === slug) || (!!pkg.occasion && pkg.occasion.slug === slug);
}

// Rækkefølgen efter, hvordan pakken passer til bordene. »for-mange« står efter de andre: her skal vi lave et forslag.
const FIT_ORDER = { daekker: 0, 'med-tilvalg': 1, 'uden-borde': 2, 'for-mange': 3 };

// Én pakke set med kundens svar: hvordan den passer til bordene, hvad den koster i alt, og hvad der i givet fald ikke passer.
//   total      – prisen inkl. de nødvendige bord-tilvalg; null, når noget er »Pris efter aftale«, eller vi skal lave et forslag
//   priceless  – vi kan ikke sige en samlet pris (pakken eller tilvalget er »Pris efter aftale«): sådan en pakke står sidst
//   overBudget – den pris, vi kender, er over loftet. En pakke uden pris er aldrig »over«.
//   otherPlace – ikke alle dele kan stå det valgte sted
//   labels     – det, der ikke passer, skrevet ud: »Lidt over dit budget« og »Passer til en anden placering«
function assess(pkg, { sted, ceiling, borde }) {
  const fit = fitPackage(pkg, borde);
  const own = hasPrice(pkg) ? priceFor(pkg, 0) : null; // pakkens egen pris
  const total = fit.total ?? null;
  const tooMany = fit.status === 'for-mange';
  // Det mindste, vi ved, det koster: den samlede pris – ellers pakkens egen (flere borde end pakken dækker, eller et tilvalg uden pris).
  const known = total ?? own;
  const overBudget = ceiling !== null && known !== null && known > ceiling;
  const otherPlace = !fitsPlace(pkg, sted);
  return {
    pkg, fit, total,
    priceless: tooMany ? own === null : total === null,
    overBudget, otherPlace,
    labels: [
      overBudget && LABEL_OVER_BUDGET,
      otherPlace && LABEL_OTHER_PLACE,
    ].filter(Boolean),
    sortPrice: known ?? 0,
  };
}

// Det, der passer: dækker → med tilvalg → uden borde (→ for mange borde); derefter pris. Pakker uden pris står sidst.
// Sorteringen er stabil, så pakker, der står lige, beholder katalogets rækkefølge.
function byFit(a, b) {
  return (a.priceless - b.priceless) || (FIT_ORDER[a.fit.status] - FIT_ORDER[b.fit.status]) || (a.sortPrice - b.sortPrice);
}

// De nærmeste, når intet passer: først dem, der kun er over budgettet (billigste først – tættest på loftet),
// så dem til en anden placering, og til sidst dem, hvor der er slækket på begge dele.
function byNearness(a, b) {
  const step = (e) => (e.labels.length > 1 ? 2 : e.otherPlace ? 1 : 0);
  return (step(a) - step(b)) || (a.overBudget && b.overBudget ? a.sortPrice - b.sortPrice : 0) || byFit(a, b);
}

// Pakkefinderen. `packages` er pakker fra catalog.listPackages(); `choices` er svarene: { anledning, sted, budget, borde }.
// Giver:
//   results – de pakker, der passer, i den rækkefølge de skal vises (se assess for felterne)
//   nearest – kun når intet passer: højst tre pakker med anledningen, mærket (labels) efter hvad der er slækket på
//   ceiling – budgettets loft i kroner (null = intet loft)
function findPackages(packages, choices) {
  const c = choices && typeof choices === 'object' ? choices : {};
  const anledning = text(c.anledning);
  const sted = STEDER[text(c.sted)] ? c.sted : '';
  const ceiling = budgetCeiling(c.budget);
  const borde = tableCount(c.borde);
  const assessed = (Array.isArray(packages) ? packages : [])
    .filter(isPartyPackage)
    .filter((pkg) => !anledning || hasOccasion(pkg, anledning))
    .map((pkg) => assess(pkg, { sted, ceiling, borde }));
  const results = assessed.filter((e) => !e.labels.length).sort(byFit);
  const nearest = results.length ? [] : assessed.sort(byNearness).slice(0, NEAREST_MAX);
  return { results, nearest, ceiling };
}

// ---------- Tekster og links ----------

// Sætningen om, hvordan pakken passer til bordene: »Dækker op til 8 borde«,
// »Med 1 × To ekstra borddekorationer har du pynt til 10 borde« eller »Til mere end 16 borde laver vi et forslag«.
// Tilvalget nævnes med sin egen tekst (addonLabel). En pakke, der ikke er bordbaseret, har ingen sætning.
function fitText(fit) {
  if (!fit) return '';
  if (fit.status === 'daekker') return `Dækker op til ${plural(fit.covered, 'bord', 'borde')}`;
  if (fit.status === 'med-tilvalg') return `Med ${fit.count} × ${fit.addon.addonLabel || fit.addon.name} har du pynt til ${plural(fit.covered, 'bord', 'borde')}`;
  if (fit.status === 'for-mange') return `Til mere end ${plural(fit.covered, 'bord', 'borde')} laver vi et forslag`;
  return '';
}

// Pakkens adresse med de valg, der er truffet (?borde=10&anledning=konfirmation&sted=inde) – så er tilvalget valgt på forhånd
// på pakkesiden, og valgene følger med i forespørgslen. Kun det, kunden har valgt, kommer med; budgettet gør ikke.
function packageLink(pkg, choices) {
  const c = choices && typeof choices === 'object' ? choices : {};
  const params = [];
  const borde = tableCount(c.borde);
  if (borde) params.push(`borde=${borde}`);
  if (text(c.anledning)) params.push(`anledning=${encodeURIComponent(c.anledning)}`);
  if (STEDER[text(c.sted)]) params.push(`sted=${c.sted}`);
  return params.length ? `${pkg.url}?${params.join('&')}` : pkg.url;
}

// ---------- Pakkesidens regnestykke ----------

// Er prisen en »fra«-pris? Det er den uden en valgt periode, når ekstra dage koster ekstra (samme regel som i »Min forespørgsel«).
function isFromPrice(item, dage) {
  return hasPrice(item) && !(dage > 0) && item.included_days > 0 && item.extra_day_price > 0;
}

// Antal valg af et tilvalg som et helt tal mellem 0 og max. Alt, der ikke er et antal, er 0.
function addonCount(v, max) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : 0;
}

// Pakkesiden (designbeskrivelsens afsnit 7.1): pakken, tilvalgene og summen for den periode, kunden har valgt.
//   borde  – kundens antal borde (fra pakkefinderen): bord-tilvalget forvælges, præcis som fitPackage siger
//   dage   – lejeperiodens længde; 0 = ingen periode valgt
//   counts – { <produkt-id>: antal valg } for de tilvalg, kunden selv har valgt; går forud for forvalget (0 er også et valg)
// Giver:
//   fit        – fitPackage(pkg, borde, dage)
//   price      – pakkens pris for perioden; null ved »Pris efter aftale«
//   from       – pakkens pris er en »fra«-pris (ingen periode valgt, og ekstra dage koster ekstra)
//   addons     – ét element pr. tilvalg: { addon, count, max, pieces, step, extra, from, tables, deposit }
//                  step   – merprisen for ét valg: stk. pr. valg × produktets pris for perioden; null ved »Pris efter aftale«
//                  extra  – count × step. Merprisen er kun for det ekstra – pakkens egne dele koster ikke mere.
//                  pieces – count × stk. pr. valg (det antal, der lægges i forespørgslen)
//                  tables – de ekstra borde, valget giver pynt til
//   addonTotal – de valgte tilvalg med pris, i alt
//   total      – de kendte priser i alt (pakken + tilvalg med pris); null, når intet af det valgte har en pris
//   totalFrom  – summen er en »fra«-pris
//   deposit    – depositum for pakken og de valgte tilvalg
//   covered    – så mange borde er der pynt til (0 = pakken er ikke bordbaseret)
//   unpriced   – det valgte, der er »Pris efter aftale« (navne) – det kræver et tilbud
function packageQuote(pkg, { borde = 0, dage = 0, counts = null } = {}) {
  const days = Math.max(0, Math.floor(Number(dage)) || 0);
  const fit = fitPackage(pkg, borde, days);
  const chosen = counts && typeof counts === 'object' && !Array.isArray(counts) ? counts : {};
  const price = hasPrice(pkg) ? priceFor(pkg, days) : null;
  const from = isFromPrice(pkg, days);
  const tables = Number(pkg.tables) || 0;

  const addons = (pkg.addons || []).map((addon) => {
    const max = Math.max(1, Number(addon.maxCount) || 1);
    const own = Object.prototype.hasOwnProperty.call(chosen, addon.id);
    const count = own ? addonCount(chosen[addon.id], max) : (fit.status === 'med-tilvalg' && fit.addon === addon ? Math.min(fit.count, max) : 0);
    const step = hasPrice(addon) ? addonPrice(addon, 1, days) : null;
    const pieces = count * (addon.unitQty || 1);
    return {
      addon, count, max, pieces, step,
      extra: step === null ? null : count * step,
      from: isFromPrice(addon, days),
      tables: count * (Number(addon.addsTables) || 0),
      deposit: pieces * (Number(addon.deposit) || 0),
    };
  });

  const picked = addons.filter((a) => a.count > 0);
  const addonTotal = picked.reduce((sum, a) => sum + (a.extra || 0), 0);
  const anyPriced = price !== null || picked.some((a) => a.step !== null);
  return {
    borde: tableCount(borde), fit, price, from, addons, addonTotal,
    total: anyPriced ? (price || 0) + addonTotal : null,
    totalFrom: from || picked.some((a) => a.from),
    deposit: (Number(pkg.deposit) || 0) + picked.reduce((sum, a) => sum + a.deposit, 0),
    covered: tables > 0 ? tables + addons.reduce((sum, a) => sum + a.tables, 0) : 0,
    unpriced: [price === null ? pkg.name : '', ...picked.filter((a) => a.step === null).map((a) => a.addon.addonLabel || a.addon.name)].filter(Boolean),
  };
}

module.exports = {
  fitPackage,
  MAX_TABLES, FINDER_PLACES, LABEL_OVER_BUDGET, LABEL_OTHER_PLACE,
  finderBudgets, budgetCeiling, parseTables, parseChoices,
  isPartyPackage, findPackages, fitText, packageLink,
  isFromPrice, packageQuote,
};
