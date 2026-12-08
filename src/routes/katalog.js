'use strict';
const express = require('express');
const catalog = require('../catalog');
const { kr, plural } = require('../format');
const { db } = require('./faelles');

// Listerne: pynt enkeltvis (/pynt) og pakker (/opsaetninger) med filtre, samt sammenligning af pakker
// (designbeskrivelsens afsnit 6.1 og 6.2). Siderne for den enkelte vare og pakke ligger i vareside.js.
//
// Filtrene er almindelige links med GET-parametre, så de virker uden JavaScript og kan kombineres:
//   budget     – et interval på grundprisen (catalog.PRODUCT_BUDGETS / PACKAGE_BUDGETS)
//   gruppe     – en af de fem grupper; anledning – én anledning (gruppen følger af anledningen)
//   placering  – varer: indendoers | udendoers.   sted – pakker: inde | ude
// Alt i adressen er ukendt indhold: kun en værdi, der står på en af listerne herunder, er et valg. Alt andet
// (lister, ukendte ord, navne på indbyggede egenskaber) springes over og skrives aldrig ud – siderne bygger
// deres links af de valg, der blev genkendt, ikke af adressen.

// ---------- De to lister ----------

const LISTS = {
  pynt: {
    path: '/pynt',
    one: 'vare',
    many: 'varer',
    budgets: catalog.PRODUCT_BUDGETS,
    placeParam: 'placering', // navnet i adressen
    placeFilter: 'placement', // navnet i catalog.listProducts
    places: [{ key: 'indendoers', label: 'Indendørs' }, { key: 'udendoers', label: 'Udendørs' }],
    filterLabel: 'Filtrér varerne',
  },
  pakker: {
    path: '/opsaetninger',
    one: 'pakke',
    many: 'pakker',
    budgets: catalog.PACKAGE_BUDGETS,
    placeParam: 'sted',
    placeFilter: 'sted',
    places: Object.keys(catalog.STEDER).map((key) => ({ key, label: catalog.STEDER[key] })),
    filterLabel: 'Filtrér pakkerne',
  },
};

// Filtrenes links ender på dette anker: efter et valg lander man ved filtrene – med resultaterne lige under – i stedet for
// øverst på siden. (På brede skærme, hvor filtrene kan ses fra toppen, bliver siden stående øverst – se find.css.)
const ANCHOR = '#filtre';

// Så mange pakker kan stå side om side – og så mange værdier fra adressen ser vi højst på.
const COMPARE_MAX = 3;
const COMPARE_ASKED_MAX = 12;
// Så mange pakker vises under varerne på /pynt, når der er valgt en gruppe eller anledning.
const RELATED_MAX = 3;

// ---------- Valgene i adressen ----------

// Læser de fire filtre. Et valg er enten et objekt fra en af vores egne lister eller null.
// Hører en anledning ikke til den valgte gruppe, gælder gruppen. Er der kun en anledning, følger gruppen af den.
function readChoices(list, query, occasions) {
  const budget = list.budgets.find((b) => b.key === query.budget) || null;
  let group = catalog.GROUPS.find((g) => g.slug === query.gruppe) || null;
  let occasion = occasions.find((o) => o.slug === query.anledning) || null;
  if (occasion && group && occasion.group_slug !== group.slug) occasion = null;
  if (occasion && !group) group = catalog.groupOf(occasion);
  const place = list.places.find((p) => p.key === query[list.placeParam]) || null;
  return { budget, group, occasion, place };
}

// Adressen for et sæt valg – altid i samme rækkefølge, og med anledningen alene, når den er valgt (gruppen følger af den).
function listUrl(list, { budget, group, occasion, place } = {}) {
  const params = [];
  if (budget) params.push(['budget', budget.key]);
  if (occasion) params.push(['anledning', occasion.slug]);
  else if (group) params.push(['gruppe', group.slug]);
  if (place) params.push([list.placeParam, place.key]);
  return params.length ? `${list.path}?${params.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}` : list.path;
}

// Valgene, som opslagene i src/catalog.js vil have dem.
function catalogFilters(list, { budget, group, occasion, place }) {
  const filters = {};
  if (budget) filters.budget = budget.key;
  if (occasion) filters.occasion = occasion.slug;
  else if (group) filters.group = group.slug;
  if (place) filters[list.placeFilter] = place.key;
  return filters;
}

const fetchItems = (list, d, filters) => (list === LISTS.pynt ? catalog.listProducts(d, filters) : catalog.listPackages(d, filters));
const budgetChoices = (list, d, filters) => (list === LISTS.pynt ? catalog.productBudgetChoices(d, filters) : catalog.packageBudgetChoices(d, filters));

// De valg, der er truffet, i samme rækkefølge som rækkerne på siden – hvert med adressen uden netop det valg.
function activeChoices(list, choices) {
  const { budget, group, occasion, place } = choices;
  const active = [];
  if (budget) active.push({ label: budget.label, without: { ...choices, budget: null } });
  if (occasion || group) active.push({ label: (occasion || group).name, without: { ...choices, occasion: null, group: null } });
  if (place) active.push({ label: place.label, without: { ...choices, place: null } });
  return active.map((a) => ({ ...a, href: listUrl(list, a.without) + ANCHOR }));
}

// ---------- Filterrækkerne ----------

// En chip er et link. Den valgte er markeret (current) og fører til listen uden valget (removes), så den kan slås fra igen.
function chipFor(list, choices, label, change, selected) {
  return selected
    ? { label, current: true, removes: true, href: listUrl(list, { ...choices, ...change.off }) + ANCHOR }
    : { label, current: false, removes: false, href: listUrl(list, { ...choices, ...change.on }) + ANCHOR };
}
const allChip = (list, choices, off, selected) => ({ label: 'Alle', current: selected, removes: false, href: listUrl(list, { ...choices, ...off }) + ANCHOR });

// Rækkerne i den rækkefølge, de står på siden: budget først (også på mobil), så gruppe med dens anledninger, så inde eller ude.
function filterRows(list, choices, { budgets, groups }) {
  const { budget, group, occasion, place } = choices;

  // Budget: kun de valg, der giver noget med de øvrige valg – og det valgte, så det altid kan slås fra.
  const offered = new Set(budgets.map((b) => b.key));
  const budgetRow = {
    id: 'budget',
    label: 'Budget',
    chips: [
      allChip(list, choices, { budget: null }, !budget),
      ...list.budgets
        .filter((b) => offered.has(b.key) || b === budget)
        .map((b) => chipFor(list, choices, b.label, { on: { budget: b }, off: { budget: null } }, b === budget)),
    ],
  };

  // Gruppe: de fem grupper. Et nyt valg af gruppe nulstiller anledningen.
  const groupRow = {
    id: 'gruppe',
    label: 'Anledning',
    chips: [
      allChip(list, choices, { group: null, occasion: null }, !group && !occasion),
      ...catalog.GROUPS.map((g) => chipFor(list, choices, g.name, { on: { group: g, occasion: null }, off: { group: null, occasion: null } }, !!group && g.slug === group.slug)),
    ],
    sub: null,
  };
  // Under gruppen: dens anledninger, når der er mere end én. En anledning uden gruppe (oprettet i admin) står der alene,
  // når den er valgt med adressen, så den kan ses og slås fra.
  const inGroup = group ? (groups.find((g) => g.slug === group.slug) || { occasions: [] }).occasions : [];
  const subOccasions = inGroup.length > 1 ? inGroup : occasion && !group ? [occasion] : [];
  if (subOccasions.length) {
    groupRow.sub = {
      id: 'anledning',
      label: 'Vis kun',
      hiddenLabel: group ? `én anledning i gruppen ${group.name}` : 'én anledning',
      chips: subOccasions.map((o) => chipFor(list, choices, o.name, { on: { occasion: o }, off: { occasion: null } }, !!occasion && o.id === occasion.id)),
    };
  }

  const placeRow = {
    id: 'sted',
    label: 'Inde eller ude',
    chips: [
      allChip(list, choices, { place: null }, !place),
      ...list.places.map((p) => chipFor(list, choices, p.label, { on: { place: p }, off: { place: null } }, p === place)),
    ],
  };

  return [budgetRow, groupRow, placeRow];
}

// ---------- Tekster ----------

// »A«, »A og B« eller »A, B og C«.
function listText(words) {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} og ${words[words.length - 1]}`;
}

// Titel, overskrift, indledning og metabeskrivelse følger den valgte gruppe eller anledning.
// De øvrige valg står kun i titlen, så to filtrerede sider ikke hedder det samme.
function pageTexts(list, choices, company) {
  const { budget, group, occasion, place } = choices;
  const topic = occasion || group;
  const til = topic ? topic.name.toLowerCase() : '';
  const extra = [budget && budget.label, place && place.label].filter(Boolean).map((label) => ` · ${label}`).join('');
  if (list === LISTS.pynt) {
    return {
      heading: topic ? `Pynt til ${til}` : 'Lej enkeltvis',
      pageTitle: `${topic ? `Pynt til ${til} – lej enkeltvis` : 'Lej pynt enkeltvis'}${extra}`,
      lead: (occasion && occasion.intro) || (topic
        ? `Pynt til ${til}, som du kan leje enkeltvis.`
        : 'Alt det pynt, du kan leje enkeltvis hos os. Vælg budget og anledning – eller se kun det, der kan stå inde eller ude.'),
      metaDescription: (occasion && occasion.intro) || (topic
        ? `Lys og pynt til ${til}, som du kan leje enkeltvis hos ${company}. Find efter budget – og se, hvad der kan stå inde eller ude.`
        : `Lej lys og pynt enkeltvis hos ${company}. Find efter budget og anledning – og se, hvad der kan stå inde eller ude.`),
    };
  }
  return {
    heading: topic ? `Pakker til ${til}` : 'Pakker',
    pageTitle: `${topic ? `Pakker til ${til}` : 'Pakker – færdige opsætninger'}${extra}`,
    lead: topic
      ? `Færdige opsætninger til ${til}. Lej det hele samlet til én pris – eller vælg kun de dele, du kan lide.`
      : 'Færdige opsætninger, sat sammen til en bestemt situation. Lej det hele samlet til én pris – eller vælg kun de dele, du kan lide.',
    metaDescription: topic
      ? `Færdige pakker med lys og pynt til ${til} hos ${company}. Se pris og indhold, og send en uforpligtende forespørgsel.`
      : 'Se færdige opsætninger med lys og pynt – lej det hele samlet, eller vælg de dele, du kan lide.',
  };
}

// Linjen med antallet (role="status"): »27 varer« eller »4 varer passer til: Op til 250 kr. · Bryllup · Udendørs«.
function statusLine(list, count, active) {
  return {
    count: count ? plural(count, list.one, list.many) : `Ingen ${list.many}`,
    rest: active.length ? `passer til: ${active.map((a) => a.label).join(' · ')}` : '',
  };
}

// Ingen resultater: hvad er valgt, og hvilket valg står i vejen? Hvert valg kan fjernes for sig – med det antal, det giver.
function emptyState(list, d, active) {
  const hints = active.length > 1
    ? active
      .map((a) => ({ label: a.label, href: a.href, count: fetchItems(list, d, catalogFilters(list, a.without)).length }))
      .filter((hint) => hint.count > 0)
      .map((hint) => ({ ...hint, countText: plural(hint.count, list.one, list.many) }))
    : [];
  return {
    filtered: active.length > 0,
    heading: active.length > 1 ? `Ingen ${list.many} passer til alle dine valg` : active.length ? `Ingen ${list.many} passer til dit valg` : `Der er ingen ${list.many} at vise lige nu`,
    chosen: listText(active.map((a) => a.label)),
    many: active.length > 1,
    hints,
    resetUrl: list.path + ANCHOR,
    // Den anden liste, når der ikke er noget at nulstille.
    other: list === LISTS.pynt ? { href: LISTS.pakker.path, label: 'Se pakkerne' } : { href: LISTS.pynt.path, label: 'Lej enkeltvis' },
  };
}

// Giver billedets beskrivelse første gang, en billedfil vises på siden – og en tom tekst ved gentagelser (så er det ren pynt).
function describeOnce() {
  const seen = new Set();
  return (url, alt) => {
    if (seen.has(url)) return '';
    seen.add(url);
    return alt || '';
  };
}

// Alt det, en liste skal bruge: valgene, resultaterne, filterrækkerne, teksterne og hvad søgemaskinerne må.
function listPage(list, req, res) {
  const d = db(req);
  const groups = catalog.listGroups(d);
  const occasions = catalog.listOccasions(d);
  const choices = readChoices(list, req.query, occasions);
  const filters = catalogFilters(list, choices);
  const items = fetchItems(list, d, filters);
  const active = activeChoices(list, choices);

  // Filtrerede sider må ikke blive til endeløst mange sider i søgemaskinerne: med mere end ét valg – eller uden
  // resultater – er siden noindex. Ellers peger den på sin egen rene adresse (uden ukendte parametre).
  const noindex = active.length > 1 || !items.length;
  if (!noindex) res.set('Link', `<${listUrl(list, choices)}>; rel="canonical"`);

  return {
    d,
    choices,
    items,
    locals: {
      ...pageTexts(list, choices, res.locals.settings.company_name),
      noindex,
      scripts: ['/js/find.js'],
      altOnce: describeOnce(),
      filterLabel: list.filterLabel,
      filterRows: filterRows(list, choices, { budgets: budgetChoices(list, d, filters), groups }),
      status: statusLine(list, items.length, active),
      resetUrl: active.length ? list.path + ANCHOR : '',
      empty: items.length ? null : emptyState(list, d, active),
      topic: choices.occasion || choices.group,
    },
  };
}

// ---------- Sammenligning ----------

// Pakkerne i adressen (?p=<slug>&p=<slug>): kun tekster, hver pakke én gang, kun pakker, der findes og er aktive.
function comparePackages(d, asked) {
  const slugs = [...new Set([].concat(asked ?? [])
    .filter((value) => typeof value === 'string' && value && value.length <= 120)
    .slice(0, COMPARE_ASKED_MAX))];
  const found = slugs.map((slug) => catalog.getPackage(d, { slug })).filter(Boolean);
  // Var der noget i adressen, vi ikke kunne bruge? (Gentagelser tæller ikke – dem har kunden ikke mistet noget ved.)
  const given = new Set([].concat(asked ?? []).filter((value) => value !== '')).size;
  return { packages: found.slice(0, COMPARE_MAX), missing: given > found.length, capped: found.length > COMPARE_MAX };
}

const compareUrl = (packages) => `/opsaetninger/sammenlign?${packages.map((p) => `p=${encodeURIComponent(p.slug)}`).join('&')}`;

// Det, tabellen viser om én pakke – tekster, der er klar til at blive skrevet ud.
function compareColumn(pkg, others) {
  const most = pkg.tableAddon ? pkg.tables + pkg.tableAddon.addsTables * pkg.tableAddon.maxCount : 0;
  const { inde, ude } = pkg.sted;
  return {
    pkg,
    removeUrl: compareUrl(others),
    period: pkg.included_days > 0 ? `Op til ${plural(pkg.included_days, 'dag', 'dage')} er med i prisen` : catalog.PERIOD_ON_REQUEST,
    periodNote: pkg.included_days > 0 && pkg.hasPrice && pkg.extra_day_price > 0 ? pkg.extraDayLabel : '',
    suits: pkg.situation || pkg.summary || '',
    tables: pkg.tables > 0 ? `Op til ${plural(pkg.tables, 'bord', 'borde')}` : 'Ikke bundet til et antal borde',
    tablesNote: pkg.tables > 0 && most > pkg.tables ? `Op til ${plural(most, 'bord', 'borde')} med tilvalg` : '',
    contents: pkg.items.map((i) => ({ quantity: i.quantity, name: i.name })),
    space: pkg.space_needed || '',
    power: pkg.power_needed || (pkg.needsPower ? 'Kræver strøm – se de enkelte dele' : 'Kræver ikke strøm'),
    setup: pkg.setup_time || (pkg.setupRequired ? catalog.SETUP_OPTIONS.kraeves : pkg.setupPossible ? catalog.SETUP_OPTIONS.mulig : catalog.SETUP_OPTIONS.ingen),
    place: !pkg.items.length ? '' : inde && ude ? 'Kan stå inde og ude' : inde ? 'Kun indendørs' : ude ? 'Kun udendørs' : 'Nogle dele skal stå inde, andre ude',
    // Tilvalgets merpris: stk. pr. valg × varens grundpris. Uden pris: »Pris efter aftale«.
    addons: pkg.addons.map((a) => ({
      label: a.addonLabel,
      price: a.hasPrice ? kr(catalog.addonPrice(a, 1, 0)) : catalog.PRICE_ON_REQUEST,
      period: a.hasPrice && a.included_days > 0 ? a.periodLabel : '',
    })),
  };
}

module.exports = function katalogRoutes() {
  const r = express.Router();

  // ---------- Lej enkeltvis ----------
  r.get('/pynt', (req, res) => {
    const list = LISTS.pynt;
    const { d, choices, items, locals } = listPage(list, req, res);
    // Under varerne: pakkerne til samme gruppe eller anledning – de første, med et link til dem alle.
    const topic = choices.occasion ? { occasion: choices.occasion } : choices.group ? { group: choices.group } : null;
    const related = topic ? catalog.listPackages(d, catalogFilters(LISTS.pakker, { ...topic })) : [];
    res.render('catalog', {
      ...locals,
      products: items,
      packages: related.slice(0, RELATED_MAX),
      packagesUrl: topic ? listUrl(LISTS.pakker, topic) : LISTS.pakker.path,
      packagesMore: related.length > RELATED_MAX,
    });
  });

  // ---------- Pakker ----------
  // De gamle adresser fra første version sender videre.
  r.get('/pyntpakker', (req, res) => res.redirect(301, `/opsaetninger${req.url.slice('/pyntpakker'.length)}`));
  r.get('/pyntpakker/:slug', (req, res) => res.redirect(301, `/opsaetninger/${encodeURIComponent(req.params.slug)}`));

  r.get('/opsaetninger', (req, res) => {
    const list = LISTS.pakker;
    const { choices, items, locals } = listPage(list, req, res);
    const topic = choices.occasion ? { occasion: choices.occasion } : choices.group ? { group: choices.group } : {};
    res.render('packages', {
      ...locals,
      packages: items,
      // Der skal være mindst to pakker, før der er noget at sammenligne.
      compare: items.length > 1,
      productsUrl: listUrl(LISTS.pynt, topic),
    });
  });

  // ---------- Sammenlign pakker ----------
  // Står før /opsaetninger/:slug (vareside.js), så adressen ikke bliver læst som en pakke, der hedder »sammenlign«.
  r.get('/opsaetninger/sammenlign', (req, res) => {
    const d = db(req);
    const { packages, missing, capped } = comparePackages(d, req.query.p);
    const enough = packages.length > 1;
    // Med én pakke: forslag til, hvad den kan sammenlignes med – helst pakker fra samme gruppe.
    let suggestions = [];
    if (packages.length === 1) {
      const [only] = packages;
      const near = catalog.comparablePackages(d, only, { limit: COMPARE_MAX });
      const pool = near.length ? near : catalog.listPackages(d).filter((p) => p.id !== only.id).slice(0, COMPARE_MAX);
      suggestions = pool.map((other) => ({ pkg: other, url: compareUrl([only, other]) }));
    }
    const columns = enough ? packages.map((pkg) => compareColumn(pkg, packages.filter((p) => p !== pkg))) : [];
    res.render('compare', {
      pageTitle: 'Sammenlign pakker',
      metaDescription: 'Se to eller tre pakker side om side: pris, lejeperiode, indhold, plads, strøm, opsætning og tilvalg.',
      noindex: true, // en sammenligning er et værktøj, ikke en side til søgemaskinerne
      altOnce: describeOnce(),
      columns,
      only: packages.length === 1 ? packages[0] : null,
      suggestions,
      missing,
      capped,
      // Prismærket under tabellen vises, når der står mindst ét beløb i den.
      anyAmount: columns.some((c) => c.pkg.hasPrice || c.addons.some((a) => a.price !== catalog.PRICE_ON_REQUEST)),
    });
  });

  return r;
};

// Til testene og til andre ruter, der vil linke til en filtreret liste.
module.exports.LISTS = LISTS;
module.exports.listUrl = listUrl;
module.exports.readChoices = readChoices;
