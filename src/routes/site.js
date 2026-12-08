'use strict';
const express = require('express');
const catalog = require('../catalog');
const { verifyCsrf } = require('../app');
const { SETTING_DEFAULTS } = require('../mail');
const { today } = require('../format');
const { db } = require('./faelles');

// Emnerne i kontaktformularen. Et andet emne kan komme med i adressen (?emne=…).
const CONTACT_TOPICS = ['Spørgsmål om leje', 'Påskepynt', 'Halloweenpynt', 'Julepynt', 'Pynt til butik eller virksomhed', 'Andet'];

// En værdi fra adressen kan være hvad som helst (Express giver en liste for ?a=1&a=2). Kun en tekst er et svar.
const text = (v) => (typeof v === 'string' ? v.trim() : '');

// Forsidens hero. En indstilling kan være gemt som en tom tekst: overskriften falder tilbage på standarden,
// og uden billede vises teksten alene.
function heroOf(settings) {
  const url = text(settings.hero_image);
  return {
    heading: text(settings.frontpage_heading) || SETTING_DEFAULTS.frontpage_heading,
    text: text(settings.hero_text),
    tagline: text(settings.tagline),
    image: url ? { url, alt: text(settings.hero_image_alt) || `Dekorationer fra ${settings.company_name || SETTING_DEFAULTS.company_name}` } : null,
  };
}

// Sæsonens plads: op til fire fremhævede for sæsonen – først pakker med sæsonen som primær anledning, derefter produkter.
// En pakke, der allerede står blandt de tre opsætninger længere oppe, vises ikke igen.
function seasonHighlights(d, season, picks) {
  if (!season) return [];
  const shown = new Set(picks.map((pick) => pick.pkg.id));
  const packages = catalog.listPackages(d, { occasion: season.slug, featured: true })
    .filter((pk) => pk.occasion_id === season.id && !shown.has(pk.id));
  const products = catalog.listProducts(d, { occasion: season.slug, featured: true });
  return [
    ...packages.map((item) => ({ kind: 'package', item })),
    ...products.map((item) => ({ kind: 'product', item })),
  ].slice(0, 4);
}

// Sæsonens billede har ikke sit eget beskrivelsesfelt i admin. Er det samme fil som et beskrevet billede i kataloget
// (en pakke, en guide eller et produktbillede), bruges den beskrivelse – ellers en kort, almindelig dansk tekst.
function seasonImageAlt(d, season) {
  const row = d.get(`SELECT alt FROM (
      SELECT image_alt AS alt, 1 AS rang, id FROM packages WHERE image_url = :url AND TRIM(image_alt) != ''
      UNION ALL SELECT image_alt, 2, id FROM guides WHERE image_url = :url AND TRIM(image_alt) != ''
      UNION ALL SELECT alt, 3, id FROM product_images WHERE url = :url AND TRIM(alt) != ''
    ) ORDER BY rang, id LIMIT 1`, { url: season.hero_image });
  return row ? row.alt : `Eksempel på pynt til ${season.name.toLowerCase()}`;
}

// De tre målgrupper på forsiden. Billederne er tegninger (mærket »Inspiration«) af pynt fra sortimentet.
const AUDIENCES = Object.freeze([
  {
    type: 'privat', eyebrow: 'Private', title: 'Haven, hoveddøren og terrassen',
    text: 'Lej pynt til haven, hoveddøren eller terrassen – og slip for at opbevare den bagefter.',
    cta: 'Få et tilbud til hjemmet',
    image: '/img/seed/doerkrans-foraar.svg', alt: 'Forårskrans med lyse blade, små blomster og æg på en hoveddør',
  },
  {
    type: 'butik', eyebrow: 'Butikker', title: 'Butiksvinduet og indgangen',
    text: 'Skab blikfang i butiksvinduet, eller byd kunderne velkommen med sæsonpynt ved indgangen.',
    cta: 'Få et tilbud til butikken',
    image: '/img/seed/erhverv-vindue-foraar.svg', alt: 'Butiksvindue om foråret med grene med påskeæg og forårsblomster i udstillingen og to plantekummer med forårsblomster foran',
  },
  {
    type: 'erhverv', eyebrow: 'Øvrige virksomheder', title: 'Receptionen og fællesarealerne',
    text: 'Pynt receptionen, indgangspartiet eller fællesarealerne op til højtiden.',
    cta: 'Få et tilbud til virksomheden',
    image: '/img/seed/erhverv-reception-foraar.svg', alt: 'Reception om foråret med en forårsbuket på skranken og blomstrende grene i en gulvvase',
  },
].map((a) => Object.freeze(a)));

// Billedbeskrivelser på en side, hvor samme billedfil kan stå flere steder (på forsiden fx sæsonens billede og pakkens kort
// lige efter): første gang får billedet sin beskrivelse, en gentagelse er ren pynt og får alt="" (designbeskrivelsens afsnit 2).
// Funktionen kaldes i den rækkefølge, billederne står på siden.
function describeOnce() {
  const shown = new Set();
  return (url, alt) => {
    if (shown.has(url)) return '';
    shown.add(url);
    return alt;
  };
}

// Det, kontaktsiden skal bruge – både når den vises første gang, og når formularen kommer tilbage med fejl.
function contactPage(res, { values = {}, errors = {}, sent = false } = {}) {
  // Emnet fra adressen står øverst på listen, når det ikke er et af de faste.
  const topics = values.topic && !CONTACT_TOPICS.includes(values.topic) ? [values.topic, ...CONTACT_TOPICS] : CONTACT_TOPICS;
  res.render('contact', {
    pageTitle: 'Kontakt',
    metaDescription: 'Kontakt Pyntvognen i Roskilde. Skriv til os om leje af sæsonpynt til påske, halloween og jul – til hjemmet, butikken eller virksomheden.',
    errors, values, sent, topics,
  });
}

// Forside, informationssider, kontakt og robots.txt.
module.exports = function siteRoutes() {
  const r = express.Router();

  // ---------- Forside ----------
  // Delene står i den rækkefølge, de vises: hero med påsken, de tre målgrupper, det gør vi for dig, sæsonens pynt,
  // andre sæsoner, inspiration og kontakt.
  r.get('/', (req, res) => {
    const d = db(req);
    const season = catalog.frontpageOccasion(d, today());
    // Andre sæsoner: de øvrige anledninger i højtiderne og haven – erhverv er en målgruppe, ikke en sæson.
    const otherSeasons = catalog.listOccasions(d).filter((o) => o.group_slug !== 'erhverv' && (!season || o.id !== season.id));
    res.render('home', {
      hero: heroOf(res.locals.settings),
      audiences: AUDIENCES,
      season,
      seasonAlt: season && season.hero_image ? seasonImageAlt(d, season) : '',
      seasonItems: seasonHighlights(d, season, []),
      otherSeasons,
      guides: catalog.listGuides(d, { limit: 3 }),
      altOnce: describeOnce(),
      metaDescription: 'Pyntvognen udlejer sæsonpynt til private, butikker og virksomheder i Roskilde og omegn. Vi pynter op til påske, halloween og jul – og henter pynten igen bagefter.',
    });
  });

  // ---------- Adresser, der sender videre ----------
  // Pakkerne ligger på /opsaetninger. /pakker er det, man gætter på ud fra menuen, og sender videre dertil (afsnit 5.4) –
  // et filter i adressen (?gruppe=…) følger med.
  r.get('/pakker', (req, res) => res.redirect(301, `/opsaetninger${req.url.slice('/pakker'.length)}`));

  // ---------- Information ----------
  // Den gamle adresse sender videre.
  r.get('/saadan-fungerer-det', (req, res) => res.redirect(301, '/praktisk-info'));

  r.get('/praktisk-info', (req, res) => {
    res.render('praktisk-info', {
      pageTitle: 'Praktisk info',
      metaDescription: 'Praktisk info om at leje sæsonpynt hos Pyntvognen: betaling, depositum, levering, afhentning, opsætning, returnering og ændring af dato.',
    });
  });

  // Om os: teksterne og de to billeder fra Admin → Om os.
  const aboutPage = (settings) => {
    const get = (key) => text(settings[key]) || SETTING_DEFAULTS[key];
    return {
      heading: get('about_heading'), intro: get('about_intro'), team: get('about_team'), heading2: get('about_heading2'), text: get('about_text'),
      image: { url: get('about_image'), alt: get('about_image_alt') },
      teamImage: { url: get('about_team_image'), alt: get('about_team_image_alt') },
    };
  };

  r.get('/om-os', (req, res) => {
    res.render('om-os', {
      pageTitle: 'Om os',
      // Et tomt felt i admin giver standardteksten – siden skal aldrig stå tom.
      about: aboutPage(res.locals.settings),
      metaDescription: 'Vi er Mathias, Kenneth og Benjamin Debes fra Roskilde. Hos Pyntvognen kan du leje pynt til påske, halloween og jul – og aflevere den igen bagefter.',
    });
  });

  // ---------- Kontakt ----------
  r.get('/kontakt', (req, res) => {
    contactPage(res, { values: { topic: text(req.query.emne).slice(0, 120) }, sent: req.query.sendt === '1' });
  });

  r.post('/kontakt', verifyCsrf, async (req, res, next) => {
    try {
      const values = {
        name: String(req.body.name || '').trim().slice(0, 120),
        email: String(req.body.email || '').trim().slice(0, 200),
        phone: String(req.body.phone || '').trim().slice(0, 30),
        topic: String(req.body.topic || '').trim().slice(0, 120),
        message: String(req.body.message || '').trim().slice(0, 4000),
      };
      const errors = {};
      if (!values.name) errors.name = 'Skriv dit navn.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = 'Skriv en gyldig mailadresse, fx navn@mail.dk.';
      // En tom besked og en besked på et par tegn får hver sin tekst: »Skriv kort« giver ikke mening for den, der lige har skrevet »Hej«.
      if (!values.message) errors.message = 'Skriv kort, hvad vi kan hjælpe med.';
      else if (values.message.length < 5) errors.message = 'Skriv lidt mere om, hvad vi kan hjælpe med.';
      if (req.body.website) errors.form = 'Beskeden kunne ikke sendes.';
      if (Object.keys(errors).length) return contactPage(res.status(422), { values, errors });
      db(req).run('INSERT INTO messages (name, email, phone, topic, message) VALUES (:name, :email, :phone, :topic, :message)', values);
      await req.app.locals.mailer.contactMessage(values);
      res.redirect('/kontakt?sendt=1#besked');
    } catch (err) {
      next(err);
    }
  });

  r.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /admin\nDisallow: /forespoergsel\n'));

  return r;
};
