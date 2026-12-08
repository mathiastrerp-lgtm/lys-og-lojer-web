'use strict';
const express = require('express');
const catalog = require('../catalog');
const finder = require('../finder');
const { plural } = require('../format');
const { db } = require('./faelles');

// Pakkefinderen »Find pynt til min fest« (/fest) – designbeskrivelsens afsnit 6.3.
// Reglerne (hvem er kandidat, hvordan passer bordene, budgettet som loft, rækkefølgen) ligger i src/finder.js.
// Her hentes pakkerne, svarene læses fra adressen, og resultatet gøres klar til skabelonen.

// Vejen videre, når ingen pakke passer: kontaktformularen med emnet valgt på forhånd.
const FORSLAG_URL = `/kontakt?emne=${encodeURIComponent('Forslag til fest')}`;
// Pakken, hvis billede står øverst på siden (»Lille festpakke til otte borde« – tegningen med de otte borde).
const TOP_PACKAGE = 'lille-festpakke';
// Så mange varer vises under »Eller lej enkeltvis«.
const SINGLE_MAX = 4;

// Det, man kan fejre: alle aktive anledninger uden for gruppen erhverv – i gruppernes rækkefølge (bryllup, fest, højtider, have).
// Anledninger uden gruppe (oprettet i admin) står sidst.
function festOccasions(d) {
  const place = (o) => {
    const i = catalog.GROUPS.findIndex((g) => g.slug === o.group_slug);
    return i < 0 ? catalog.GROUPS.length : i;
  };
  return catalog.listOccasions(d)
    .filter((o) => o.group_slug !== 'erhverv')
    .sort((a, b) => place(a) - place(b)); // stabil: inden for gruppen gælder anledningernes egen rækkefølge
}

// Billedet øverst: den lille festpakkes billede. Er pakken skjult eller uden billede, bruges den første festpakke med et billede.
function topPicture(packages) {
  const party = packages.filter(finder.isPartyPackage);
  const pkg = party.find((p) => p.slug === TOP_PACKAGE && p.image) || party.find((p) => p.image) || null;
  return pkg ? { url: pkg.image.url, alt: pkg.imageAlt, inspiration: pkg.image.inspiration, name: pkg.name } : null;
}

// Samme billedfil kan stå flere steder på siden (øverst og på pakkens kort): første gang får billedet sin beskrivelse,
// en gentagelse er ren pynt og får alt="" (designbeskrivelsens afsnit 2). Kaldes i den rækkefølge, billederne står på siden.
function describeOnce() {
  const shown = new Set();
  return (url, alt) => {
    if (shown.has(url)) return '';
    shown.add(url);
    return alt;
  };
}

// Svarene skrevet ud – til linjen »Dine valg« over resultatet.
function choiceLabels(choices, budgets) {
  const budget = budgets.find((b) => b.key === choices.budget);
  return [
    choices.occasion && choices.occasion.name,
    catalog.STEDER[choices.sted],
    budget && budget.chosen,
    choices.borde ? plural(choices.borde, 'bord', 'borde') : '',
  ].filter(Boolean);
}

// Det, resultatets overskrift, antal og tekst afhænger af:
//   alle   – ingen svar endnu: alle festpakker vises
//   passer – mindst én pakke passer til svarene
//   borde  – pakkerne har anledningen, men ingen har pynt til så mange borde: vi laver et forslag
//   intet  – ingen pakke passer til alle svar: de nærmeste vises, og vejen videre står først
function stateOf(choices, fits, tooMany) {
  if (fits.length) return choices.any ? 'passer' : 'alle';
  return tooMany.length ? 'borde' : 'intet';
}

function statusText(state, choices, fits) {
  if (state === 'alle') return plural(fits.length, 'pakke', 'pakker');
  if (state === 'passer') return `${plural(fits.length, 'pakke', 'pakker')} passer til dine valg`;
  if (state === 'borde') return `Ingen pakke har pynt til ${plural(choices.borde, 'bord', 'borde')}, som den er`;
  return choices.any ? 'Ingen pakker passer til alle dine valg' : 'Der er ingen pakker at vise lige nu';
}

module.exports = function festRoutes() {
  const r = express.Router();

  r.get('/fest', (req, res) => {
    const d = db(req);
    const occasions = festOccasions(d);
    const budgets = finder.finderBudgets();
    const choices = finder.parseChoices(req.query, occasions);
    const packages = catalog.listPackages(d);
    const found = finder.findPackages(packages, choices);

    // Hvert kort får pakkens adresse med kundens valg og sætningen om, hvordan pakken passer til bordene.
    const toCard = (entry) => ({ ...entry, href: finder.packageLink(entry.pkg, choices), fitText: finder.fitText(entry.fit) });
    const fits = found.results.filter((e) => e.fit.status !== 'for-mange').map(toCard);
    const tooMany = found.results.filter((e) => e.fit.status === 'for-mange').map(toCard);
    const nearest = found.nearest.map(toCard);
    const state = stateOf(choices, fits, tooMany);

    // »Eller lej enkeltvis«: op til fire varer med anledningen – og kun dem, der kan stå det valgte sted.
    const placement = { inde: 'indendoers', ude: 'udendoers' }[choices.sted] || '';
    const single = choices.occasion ? catalog.listProducts(d, { occasion: choices.anledning, placement }).slice(0, SINGLE_MAX) : [];
    const singleUrl = choices.occasion ? `/pynt?anledning=${choices.anledning}${placement ? `&placering=${placement}` : ''}` : '/pynt';

    res.render('fest', {
      pageTitle: 'Find pynt til min fest',
      metaDescription: 'Fortæl, hvad I skal fejre, hvor festen holdes, og hvor mange borde I har – så viser vi de pakker med pynt, der passer. Eller få et forslag fra os.',
      occasions, places: finder.FINDER_PLACES, budgets, choices, errors: choices.errors,
      top: topPicture(packages), altOnce: describeOnce(),
      state, status: statusText(state, choices, fits), chosen: choiceLabels(choices, budgets),
      fits, tooMany, nearest,
      single, singleUrl, forslagUrl: FORSLAG_URL,
    });
  });

  return r;
};
