'use strict';
const express = require('express');
const catalog = require('../catalog');
const { priceFor } = catalog;
const cartLib = require('../cart');
const { parseDate, rentalDays } = require('../format');
const { requiredByProduct, findConflicts } = require('../availability');
const { db } = require('./faelles');

// Siden for den enkelte vare (/pynt/<slug>) og den enkelte pakke (/opsaetninger/<slug>).
// Listerne og sammenligningen ligger i katalog.js, som afprøves først.
module.exports = function varesideRoutes() {
  const r = express.Router();

  // ---------- Produktsiden ----------
  r.get('/pynt/:slug', (req, res, next) => {
    const product = catalog.getProduct(db(req), { slug: req.params.slug });
    if (!product) return next();
    const inPackages = catalog.listPackages(db(req)).filter((pk) => pk.items.some((i) => i.id === product.id));
    const related = product.occasions[0]
      ? catalog.listProducts(db(req), { occasion: product.occasions[0].slug }).filter((p) => p.id !== product.id).slice(0, 3)
      : [];
    res.render('product', { pageTitle: product.name, metaDescription: product.summary, product, inPackages, related });
  });

  // ---------- Pakkesiden ----------
  // Pris og ledighed for en opsætning i den periode, kunden har valgt.
  function quoteSetup(req, pkg) {
    const d = db(req);
    const cart = cartLib.getCart(req);
    // Kurvens periode gælder kun, når kunden kender datoen (cartPeriod) – ikke gamle datoer bag »Jeg kender ikke datoen endnu«.
    const period = cartLib.cartPeriod(cart);
    const start = parseDate(req.query.fra) ? req.query.fra : period.start;
    const end = parseDate(req.query.til) ? req.query.til : period.end;
    const chosen = !!(req.query.fra || req.query.til);
    let errors = {};
    let days = 0;
    if (start || end) {
      errors = cartLib.validatePeriod(d, { start, end, fulfilment: 'afhentning' }).errors;
      if (!Object.keys(errors).length) days = rentalDays(start, end);
      else if (!chosen) errors = {}; // gamle datoer i kurven, der ikke længere gælder: vis bare intet
    }
    const need = requiredByProduct([{ quantity: 1, components: pkg.items.map((i) => ({ product_id: i.id, quantity: i.quantity })) }]);
    const conflicts = days ? findConflicts(d, need, start, end) : [];
    for (const i of pkg.items) i.periodPrice = priceFor(i, days) * i.quantity;
    for (const a of pkg.addons) {
      a.periodPrice = priceFor(a, days);
      if (days) {
        const withAddon = new Map(need);
        withAddon.set(a.id, (withAddon.get(a.id) || 0) + 1);
        a.unavailable = findConflicts(d, withAddon, start, end).some((c) => c.productId === a.id);
      }
    }
    return {
      start: days ? start : chosen ? start : '', end: days ? end : chosen ? end : '',
      days, errors, conflicts, price: priceFor(pkg, days),
      separate: pkg.items.reduce((sum, i) => sum + i.periodPrice, 0),
    };
  }

  r.get('/opsaetninger/:slug', (req, res, next) => {
    const pkg = catalog.getPackage(db(req), { slug: req.params.slug });
    if (!pkg) return next();
    const quote = quoteSetup(req, pkg);
    const cart = cartLib.getCart(req);
    res.render('package', {
      pageTitle: pkg.name, metaDescription: pkg.summary, pkg, quote,
      earliest: cartLib.earliestStart(db(req)), fulfilment: cart.fulfilment || '',
      back: `${pkg.url}${quote.days ? `?fra=${quote.start}&til=${quote.end}` : ''}`,
    });
  });

  return r;
};
