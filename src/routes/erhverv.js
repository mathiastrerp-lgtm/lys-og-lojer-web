'use strict';
const express = require('express');
const catalog = require('../catalog');
const cartLib = require('../cart');
const { kr, plural, today } = require('../format');
const { db } = require('./faelles');
const { isBusiness: isBusinessGuide } = require('./inspiration');

// Erhvervssiden (/erhverv) – designbeskrivelsens afsnit 10.1. Delene står i den rækkefølge, de vises:
// top, galleriet »Samme sted – fire sæsoner«, sammenligningen, formularen #forslag, »Lej en enkelt sæson« og links videre.
// På denne side tiltales kunden »I« og »jeres«.

// Guiden om caféens indgang, som siden linker til, når den findes og er aktiv. Har ejeren givet den en anden adresse
// (eller skrevet sin egen), bruges den første synlige guide, der hører til erhverv (se guideOf).
const GUIDE_SLUG = 'cafeindgang-fire-saesoner';
// Rækkefølgen af formularens felter – i fejloversigten og i beskeden fra POST /forespoergsel/aftale.
const FORM_FIELDS = [['place', 'place-cafe'], ['areas', 'areas-1'], ['seasons', 'seasons-foraar']];
// Valgene i »Hvor mange områder?« – de samme tre værdier, som cartLib.parseAgreement tager imod.
const AREA_CHOICES = [[1, '1 område'], [2, '2 områder'], [3, '3 eller flere']];

const text = (v) => (typeof v === 'string' ? v.trim() : '');

// Et tal fra indstillingerne. Et tomt felt, en tekst og et tal under 1 giver 0 – så udelades tallet på siden.
// Tallet læses, som det skrives på dansk: »1.795« er 1795 (punktum før præcis tre cifre er tusindtalsskilletegn), komma er decimaltegn.
function positive(value) {
  let s = text(String(value ?? '')).replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d*)?$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n >= 1 ? n : 0;
}
const whole = (value) => Math.floor(positive(value));

// Sæsonaftalens regneeksempel fra indstillingerne som tal: { areas, shifts, price } – 0, når et tal mangler eller ikke kan bruges.
// Administrationen (/admin/erhverv) viser de samme tal, så de to sider altid er enige om, hvad der står i sammenligningen.
function agreementExample(settings) {
  return {
    areas: whole(settings.agreement_areas),
    shifts: whole(settings.agreement_shifts),
    price: Math.round(positive(settings.agreement_price)),
  };
}

// Galleriet: kun de steder og sæsoner, der faktisk har et billede. Ejeren kan have færre end tolv –
// et sted uden billeder og en sæson uden billede vises slet ikke, så der hverken er huller eller knapper uden indhold.
function galleryOf(d) {
  return catalog.listShowcase(d)
    .map((sted) => ({
      area: sted.area,
      name: sted.name,
      rows: sted.rows.filter((r) => text(r.image_url)).map((r) => ({
        season: r.season,
        seasonName: r.seasonName,
        title: `${r.areaName} ${catalog.SEASON_PHRASES[r.season]}`, // »Caféindgang til jul«
        image: { url: r.image_url, alt: r.alt, inspiration: r.inspiration },
        caption: text(r.caption),
        package: r.package,
      })),
    }))
    .filter((sted) => sted.rows.length);
}

// Toppens billede: den aktuelle sæson. Galleriet lige under starter på det første sted, så toppen tager billedet fra
// et af de andre steder, når det findes – så er de to første billeder på siden ikke det samme.
function heroOf(gallery, season) {
  const order = [...gallery.slice(1), ...gallery.slice(0, 1)];
  for (const sted of order) {
    const row = sted.rows.find((r) => r.season === season);
    if (row) return row;
  }
  return gallery.length ? gallery[0].rows[0] : null;
}

// »op til 2 områder og 4 årlige skift« – det, regneeksemplet dækker. Tom tekst, når tallene mangler.
function exampleScope(areas, shifts) {
  return [
    areas > 0 ? `op til ${plural(areas, 'område', 'områder')}` : '',
    shifts > 0 ? plural(shifts, 'årligt skift', 'årlige skift') : '',
  ].filter(Boolean).join(' og ');
}

// Sammenligningen »Engangsudsmykning eller sæsonaftale?«. Tallene kommer fra indstillingerne (regneeksemplet) og fra
// den billigste aktive erhvervspakke med en pris. Mangler et tal, står der en tekst uden tal – aldrig »0« eller »NaN«.
// Hver celle er { text, lead, amount, tail }: teksten og – når der er et beløb – »– <lead> <beløb> <tail>« med prismærke.
function comparisonOf(packages, settings) {
  const { areas, shifts, price } = agreementExample(settings);
  const cheapest = packages.filter((p) => p.hasPrice).reduce((min, p) => (!min || p.price < min.price ? p : min), null);
  const cell = (label, more = {}) => ({ text: label, lead: '', amount: '', tail: '', ...more });
  const scope = exampleScope(areas, shifts);
  return {
    cheapest,
    rows: [
      {
        label: 'Antal områder',
        single: cell('Ét område pr. opsætning'),
        agreement: cell(areas > 1 ? `Op til ${areas} områder` : areas === 1 ? 'Ét område' : 'Efter aftale'),
      },
      {
        label: 'Årlige skift',
        single: cell('Ét – til den sæson, I vælger'),
        agreement: cell(shifts > 0 ? plural(shifts, 'årligt skift', 'årlige skift') : 'Efter aftale'),
      },
      {
        label: 'Inkluderet service',
        single: cell('Selvafhentning. Levering, opsætning og nedtagning kan tilkøbes'),
        agreement: cell('Lokal levering og opsætning i aftalt omfang'),
      },
      {
        label: 'Prisgrundlag',
        single: cell('Pris pr. opsætning', cheapest ? { lead: 'fra', amount: kr(cheapest.price) } : {}),
        agreement: price
          ? cell('Fast pris pr. måned', { lead: 'regneeksempel:', amount: kr(price), tail: 'pr. måned' })
          : cell('Fast pris pr. måned – den står i jeres tilbud'),
      },
    ],
    // Sæsonaftalens beløb er et regneeksempel, ikke et tilbud – det siges med ord lige under tabellen.
    note: price
      ? `Sæsonaftalens pris er et regneeksempel${scope ? ` med ${scope}` : ''}. Jeres pris afhænger af stedet og omfanget og står i tilbuddet.`
      : 'Prisen på en sæsonaftale afhænger af stedet og omfanget. I får den i tilbuddet.',
  };
}

// »Lej en enkelt sæson«: opsætningen bag et af galleriets billeder i den aktuelle sæson står først og for sig selv
// (»Lige nu: Jul«) – resten vises som små kort. Findes der ingen til sæsonen, er alle pakkerne små kort.
function seasonalFirst(packages, gallery, season) {
  let current = null;
  for (const sted of gallery) {
    const row = sted.rows.find((r) => r.season === season && r.package);
    current = row ? packages.find((p) => p.id === row.package.id) || null : null;
    if (current) break;
  }
  return {
    current,
    // »Grantræer med lys i krukker (sæt af 2), Julekrans med lys …« – det, der er med i sæsonens opsætning
    contents: current ? cartLib.contentsText(current.items) : '',
    others: packages.filter((p) => p !== current),
  };
}

// Formularens indhold. Rækkefølge: det seneste forsøg, der ikke kunne gemmes (hentes én gang og er væk bagefter),
// ellers forslaget, der allerede ligger i forespørgslen, ellers et tomt valg med alle fire sæsoner sat.
function formOf(req) {
  const draft = cartLib.takeAgreementDraft(req);
  const stored = req.session.cart && req.session.cart.agreement;
  const existing = cartLib.agreementLine(stored); // null, når der ikke ligger et gyldigt forslag
  let values = { place: '', areas: 0, seasons: Object.keys(catalog.SEASONS) };
  let errors = {};
  if (draft) ({ value: values, errors } = draft);
  else if (existing) values = cartLib.parseAgreement({ place: stored.place, areas: stored.areas, seasons: stored.seasons }).value;
  return {
    values,
    errors,
    errorList: FORM_FIELDS.filter(([key]) => errors[key]).map(([key, id]) => ({ key, id, text: errors[key] })),
    existing,
  };
}

// Guiden, siden linker til under »Vil I vide mere?«: caféindgangens guide – ellers den første synlige guide til erhverv
// (en guide, hvis pakke hører til erhverv). Findes ingen, er der ingen guide at linke til.
function guideOf(d) {
  const guides = catalog.listGuides(d);
  return guides.find((g) => g.slug === GUIDE_SLUG) || guides.find((g) => isBusinessGuide(d, g)) || null;
}

// Billedbeskrivelser, når samme billedfil står flere steder på siden (designbeskrivelsens afsnit 2): toppens billede er beskrevet,
// og en gentagelse af det er ren pynt med alt="". Galleriets rækker er skjult, når vælgeren er bygget (public/js/erhverv.js), så
// kortene under »Lej en enkelt sæson« har deres egen beskrivelse – ellers ville en skærmlæser høre mærket »Inspiration« ved
// et billede, den aldrig har fået beskrevet. `urls` er de billeder, der allerede er beskrevet; kortene bruger funktionen selv.
function describeOnce(urls) {
  const shown = new Set(urls);
  return (url, alt) => {
    if (shown.has(url)) return '';
    shown.add(url);
    return alt;
  };
}

module.exports = function erhvervRoutes() {
  const r = express.Router();

  r.get('/erhverv', (req, res) => {
    const d = db(req);
    const settings = res.locals.settings;
    const season = catalog.currentSeason(today());
    const gallery = galleryOf(d);
    const packages = catalog.listPackages(d, { primaryGroup: 'erhverv' });
    const form = formOf(req);

    // Fejlen fra POST /forespoergsel/aftale står ved felterne i formularen. Beskeden øverst på siden er den samme tekst
    // og vises derfor ikke også – kun én gang.
    const flash = res.locals.flash;
    if (flash && flash.type === 'error' && form.errorList.length && flash.text === form.errorList.map((e) => e.text).join(' ')) {
      res.locals.flash = null;
    }
    // Viser siden kundens egne valg (et forsøg med fejl eller forslaget fra forespørgslen), skal browseren ikke gemme den:
    // så viser Tilbage-knappen ikke en gammel fejl, efter at forslaget er gemt.
    if (form.errorList.length || form.existing) res.set('Cache-Control', 'no-store');

    const hero = heroOf(gallery, season);
    res.render('erhverv', {
      pageTitle: 'Sæsonudsmykning til virksomheder',
      metaDescription: 'Sæsonudsmykning til caféer, butikker og kontorer i Roskilde. Se det samme sted i fire sæsoner, sammenlign engangsudsmykning og sæsonaftale, og få et uforpligtende forslag.',
      scripts: ['/js/erhverv.js'],
      season,
      gallery,
      hero,
      comparison: comparisonOf(packages, settings),
      form,
      places: Object.entries(catalog.PLACES),
      areaChoices: AREA_CHOICES,
      seasons: Object.entries(catalog.SEASONS),
      packages,
      single: seasonalFirst(packages, gallery, season),
      seasonName: catalog.SEASONS[season],
      guide: guideOf(d),
      altOnce: describeOnce(hero ? [hero.image.url] : []),
    });
  });

  return r;
};

// Til administrationen af erhvervssiden (src/routes/admin-erhverv.js): de samme tal og den samme »fra«-pris, som siden viser.
module.exports.agreementExample = agreementExample;
module.exports.comparisonOf = comparisonOf;
