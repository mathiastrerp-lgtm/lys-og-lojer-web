'use strict';
const express = require('express');
const catalog = require('../catalog');
const { search, cleanQuery, TYPE_LABELS } = require('../search');
const { db } = require('./faelles');

// Søgning i kundernes egne ord (designbeskrivelsens afsnit 6.4): søgesiden /soeg og søgeforslagene /soeg/forslag.
// Selve søgningen og rangeringen ligger i src/search.js. Søgeteksten er ukendt indhold: den renses og skæres af i
// cleanQuery, og siden skriver den kun ud med <%= %>.

const PAGE_LIMIT = 60; // resultater på søgesiden
const SUGGEST_LIMIT = 6; // forslag under søgefeltet
const SUGGEST_MIN = 2; // tegn, før der foreslås noget

// Grupperne på søgesiden, i fast rækkefølge: pakker først, så det, der lejes enkeltvis, og til sidst guides og sider.
const SECTIONS = [
  { id: 'pakker', title: 'Pakker', types: ['package'] },
  { id: 'enkeltvis', title: 'Lej enkeltvis', types: ['product'] },
  { id: 'guides', title: 'Guides og sider', types: ['guide', 'page'] },
];

// »Prøv fx« – ord, der altid giver resultater med vores sortiment.
const TRY_WORDS = ['fotobaggrund', 'borddekoration', 'lysbue'];

// Linjen under gruppens navn, når gruppen ikke har flere anledninger at nævne (samme tekster som på forsiden).
const GROUP_LINES = {
  bryllup: 'Til vielsen, velkomsten og bordene',
  fest: 'Til fødselsdagen og andre fester',
  hoejtider: 'Pynt, der følger kalenderen',
  erhverv: 'Sæsonudsmykning til virksomheder',
  have: 'Til havefesten og sommeraftenen',
};

// De fem grupper som fliser: Erhverv har sin egen side, de andre er listen over pakker med gruppen valgt.
function groupTiles(database) {
  return catalog.listGroups(database).map((g) => {
    const names = g.occasions.map((o) => o.name);
    return {
      name: g.name,
      href: g.slug === 'erhverv' ? '/erhverv' : `/opsaetninger?gruppe=${g.slug}`,
      line: names.length > 1 ? names.join(' · ') : GROUP_LINES[g.slug] || '',
    };
  });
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

module.exports = function soegRoutes() {
  const r = express.Router();

  // ---------- Søgeforslag under søgefeltet ----------
  // Svarer altid med JSON og aldrig fra et mellemlager: priser og prismærke skal være dem, der gælder nu.
  // Søgningen sendes ikke med tilbage – kun det, der blev fundet.
  r.get('/soeg/forslag', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const query = cleanQuery(req.query.q);
    if (Array.from(query).length < SUGGEST_MIN) return res.json({ results: [] });
    const found = search(db(req), query, { limit: SUGGEST_LIMIT, settings: res.locals.settings });
    res.json({
      results: found.results.map((hit) => ({
        name: hit.name,
        url: hit.url,
        type: hit.type,
        typeLabel: TYPE_LABELS[hit.type],
        price: hit.price,
        // Lejeperioden ved beløbet (»for op til 7 dage« eller »Lejeperiode efter aftale«) – tom uden beløb.
        period: hit.period,
        priceNote: hit.priceNote,
        image: hit.image ? hit.image.url : null,
        // Billedet er en tegning eller et lånt billede: forslaget viser mærket »Inspiration« som resten af siden.
        inspiration: !!(hit.image && hit.image.inspiration),
      })),
    });
  });

  // ---------- Søgesiden ----------
  r.get('/soeg', (req, res) => {
    const found = search(db(req), req.query.q, { limit: PAGE_LIMIT, settings: res.locals.settings });
    const { query } = found;
    const sections = SECTIONS
      .map((section) => ({ ...section, results: found.results.filter((hit) => section.types.includes(hit.type)) }))
      .filter((section) => section.results.length);
    const none = !found.results.length;
    res.render('search', {
      pageTitle: query ? `Søgning på »${query}«` : 'Søg',
      metaDescription: 'Søg i pakker, pynt til leje, guides og praktisk info hos Lys og Løjer.',
      noindex: true, // søgeresultater skal ikke med i søgemaskinerne
      scripts: ['/js/find.js'], // læser antallet op, når siden er hentet
      searchQuery: query,
      query,
      found,
      sections,
      typeLabels: TYPE_LABELS,
      tryWords: TRY_WORDS,
      groups: none ? groupTiles(db(req)) : [],
      altOnce: describeOnce(),
    });
  });

  return r;
};
