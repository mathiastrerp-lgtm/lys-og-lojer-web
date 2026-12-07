'use strict';
const express = require('express');
const catalog = require('../catalog');
const { verifyCsrf } = require('../app');
const { SETTING_DEFAULTS } = require('../mail');
const { today } = require('../format');
const { db } = require('./faelles');

// Emnerne i kontaktformularen. Et andet emne kan komme med i adressen (?emne=…), fx fra pakkefinderen.
const CONTACT_TOPICS = ['Spørgsmål om leje', 'Forslag til fest', 'Større udsmykning', 'Firma eller forening', 'Særlig løsning', 'Andet'];

// En værdi fra adressen kan være hvad som helst (Express giver en liste for ?a=1&a=2). Kun en tekst er et svar.
const text = (v) => (typeof v === 'string' ? v.trim() : '');

// Forsidens hero. En indstilling kan være gemt som en tom tekst: overskriften falder tilbage på standarden,
// og uden billede vises teksten alene.
function heroOf(settings) {
  const url = text(settings.hero_image);
  return {
    heading: text(settings.frontpage_heading) || SETTING_DEFAULTS.frontpage_heading,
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

// Det, kontaktsiden skal bruge – både når den vises første gang, og når formularen kommer tilbage med fejl.
function contactPage(res, { values = {}, errors = {}, sent = false } = {}) {
  // Emnet fra adressen står øverst på listen, når det ikke er et af de faste.
  const topics = values.topic && !CONTACT_TOPICS.includes(values.topic) ? [values.topic, ...CONTACT_TOPICS] : CONTACT_TOPICS;
  res.render('contact', {
    pageTitle: 'Kontakt',
    metaDescription: 'Kontakt Lys og Løjer i Roskilde. Skriv til os om leje af dekorationer, pynt til festen eller sæsonudsmykning til din virksomhed.',
    errors, values, sent, topics,
  });
}

// Forside, informationssider, kontakt og robots.txt.
module.exports = function siteRoutes() {
  const r = express.Router();

  // ---------- Forside ----------
  // Delene står i den rækkefølge, de vises: hero, tre opsætninger, budget, sæsonens plads, grupper, guides og de tre trin.
  r.get('/', (req, res) => {
    const d = db(req);
    const dato = today();
    const picks = catalog.frontpagePackages(d, dato);
    const season = catalog.frontpageOccasion(d, dato);
    res.render('home', {
      hero: heroOf(res.locals.settings),
      picks,
      budgets: catalog.frontpageBudgets(d),
      season,
      seasonItems: seasonHighlights(d, season, picks),
      groups: catalog.listGroups(d),
      guides: catalog.listGuides(d, { limit: 3 }),
      metaDescription: 'Lej dekorationer til fest og erhverv hos Lys og Løjer i Roskilde. Find en færdig pakke, eller lej pynten enkeltvis, og send en uforpligtende forespørgsel.',
    });
  });

  // ---------- Information ----------
  // Den gamle adresse sender videre.
  r.get('/saadan-fungerer-det', (req, res) => res.redirect(301, '/praktisk-info'));

  r.get('/praktisk-info', (req, res) => {
    res.render('praktisk-info', {
      pageTitle: 'Praktisk info',
      metaDescription: 'Praktisk info om at leje dekorationer hos Lys og Løjer: betaling, depositum, levering, afhentning, opsætning, returnering og ændring af dato.',
    });
  });

  r.get('/om-os', (req, res) => {
    res.render('om-os', {
      pageTitle: 'Om os',
      // En tom tekst i indstillingerne giver standardteksten – siden skal aldrig stå tom.
      aboutText: text(res.locals.settings.about_text) || SETTING_DEFAULTS.about_text,
      metaDescription: 'Lys og Løjer er et lokalt firma i Roskilde, der udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.',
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
      if (values.message.length < 5) errors.message = 'Skriv kort, hvad vi kan hjælpe med.';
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
