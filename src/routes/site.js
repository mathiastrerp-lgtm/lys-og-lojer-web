'use strict';
const express = require('express');
const catalog = require('../catalog');
const { verifyCsrf } = require('../app');
const { today } = require('../format');
const { db } = require('./faelles');

// Forside, informationssider, kontakt og robots.txt.
module.exports = function siteRoutes() {
  const r = express.Router();

  // ---------- Forside ----------
  r.get('/', (req, res) => {
    const season = catalog.frontpageOccasion(db(req), today());
    let featured = season ? catalog.listProducts(db(req), { occasion: season.slug, featured: true }) : [];
    if (featured.length < 4 && season) {
      const more = catalog.listProducts(db(req), { occasion: season.slug }).filter((p) => !featured.some((f) => f.id === p.id));
      featured = featured.concat(more);
    }
    // Opsætninger: sæsonens først, derefter de andre fremhævede.
    const setups = catalog.listPackages(db(req), { featured: true });
    setups.sort((a, b) => (b.occasion_id === season?.id) - (a.occasion_id === season?.id));
    res.render('home', {
      season,
      featured: featured.slice(0, 8),
      setups: setups.slice(0, 6),
      occasions: catalog.listOccasions(db(req)),
      metaDescription: 'Lej færdige opsætninger og pynt til haven, indgangen og festen hos Lys og Løjer. Se prisen for din periode og send en lejeforespørgsel fra mobilen.',
    });
  });

  // ---------- Information ----------
  r.get('/saadan-fungerer-det', (req, res) => {
    res.render('how', { pageTitle: 'Sådan fungerer det', metaDescription: 'Sådan lejer du pynt hos Lys og Løjer: betaling, depositum, afhentning, levering og aflevering.' });
  });

  r.get('/kontakt', (req, res) => {
    res.render('contact', { pageTitle: 'Kontakt', errors: {}, values: { topic: req.query.emne || '' }, sent: req.query.sendt === '1' });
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
      if (Object.keys(errors).length) return res.status(422).render('contact', { pageTitle: 'Kontakt', errors, values, sent: false });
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
