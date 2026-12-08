'use strict';
const express = require('express');
const catalog = require('../catalog');
const { db } = require('./faelles');

// Listerne: pynt enkeltvis (/pynt) og pakker (/opsaetninger) med filtre, samt sammenligning af pakker.
// Siderne for den enkelte vare og pakke ligger i vareside.js.
module.exports = function katalogRoutes() {
  const r = express.Router();

  // ---------- Find pynt enkeltvis ----------
  r.get('/pynt', (req, res) => {
    const occasions = catalog.listOccasions(db(req));
    const occasion = occasions.find((o) => o.slug === req.query.anledning) || null;
    const placement = ['udendoers', 'indendoers'].includes(req.query.placering) ? req.query.placering : '';
    const products = catalog.listProducts(db(req), { occasion: occasion?.slug, placement });
    const packages = occasion ? catalog.listPackages(db(req), { occasion: occasion.slug }) : [];
    res.render('catalog', {
      pageTitle: occasion ? `${occasion.name} – find pynt enkeltvis` : 'Find pynt enkeltvis',
      metaDescription: occasion ? occasion.intro : 'Find det pynt, du vil leje hos Lys og Løjer – enkeltvis.',
      occasions, occasion, placement, products, packages,
    });
  });

  // ---------- Færdige opsætninger ----------
  // De gamle adresser fra første version sender videre.
  r.get('/pyntpakker', (req, res) => res.redirect(301, `/opsaetninger${req.url.slice('/pyntpakker'.length)}`));
  r.get('/pyntpakker/:slug', (req, res) => res.redirect(301, `/opsaetninger/${encodeURIComponent(req.params.slug)}`));

  r.get('/opsaetninger', (req, res) => {
    const occasions = catalog.listOccasions(db(req));
    const occasion = occasions.find((o) => o.slug === req.query.anledning) || null;
    const packages = catalog.listPackages(db(req), { occasion: occasion?.slug });
    res.render('packages', {
      pageTitle: occasion ? `Færdige opsætninger til ${occasion.name.toLowerCase()}` : 'Færdige opsætninger',
      metaDescription: 'Se færdige opsætninger med lys og pynt – lej det hele samlet, eller vælg de dele, du kan lide.',
      occasions, occasion, packages,
    });
  });

  return r;
};
