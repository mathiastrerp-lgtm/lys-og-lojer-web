'use strict';
const express = require('express');
const catalog = require('../catalog');
const cartLib = require('../cart');
const { validateContact, createInquiry, getInquiry } = require('../inquiries');
const { verifyCsrf } = require('../app');
const { db } = require('./faelles');

// Alt under /forespoergsel: kundens forespørgsel fra første valg til kvittering.
module.exports = function forespoergselRoutes() {
  const r = express.Router();

  // ---------- Min lejeforespørgsel ----------
  // Gemmer datoerne i forespørgslen, hvis de er gyldige.
  function rememberPeriod(req, cart) {
    if (!req.body.start || !req.body.end) return false;
    const { errors } = cartLib.validatePeriod(db(req), { start: req.body.start, end: req.body.end, fulfilment: 'afhentning' });
    if (Object.keys(errors).length) return false;
    cart.start = req.body.start;
    cart.end = req.body.end;
    return true;
  }

  const BACK_RE = /^\/opsaetninger\/[a-z0-9-]+(\?fra=\d{4}-\d{2}-\d{2}&til=\d{4}-\d{2}-\d{2})?$/;

  r.post('/forespoergsel/tilfoej', verifyCsrf, (req, res) => {
    const kind = req.body.kind === 'package' ? 'package' : 'product';
    const id = Number(req.body.id);
    const item = kind === 'package' ? catalog.getPackage(db(req), { id }) : catalog.getProduct(db(req), { id });
    if (!item) {
      req.flash('error', 'Pynten findes ikke længere.');
      return res.redirect('/pynt');
    }
    const cart = cartLib.getCart(req);
    cartLib.addItem(cart, kind, id, cartLib.clampQty(req.body.qty || 1));
    rememberPeriod(req, cart);
    req.session.cart = { ...cart }; // markér sessionen som ændret
    req.flash('added', `${item.name} er lagt i din lejeforespørgsel.`);
    const back = typeof req.body.back === 'string' && BACK_RE.test(req.body.back) ? req.body.back : item.url;
    res.redirect(`${back}#tilfoejet`);
  });

  // Hele opsætningen med tilvalg, dato og afhentning/levering på én gang.
  r.post('/forespoergsel/opsaetning', verifyCsrf, (req, res) => {
    const pkg = catalog.getPackage(db(req), { id: Number(req.body.id) });
    if (!pkg) {
      req.flash('error', 'Opsætningen findes ikke længere.');
      return res.redirect('/opsaetninger');
    }
    const cart = cartLib.getCart(req);
    cartLib.addItem(cart, 'package', pkg.id, 1);
    const chosenAddons = new Set([].concat(req.body.addons || []).map(Number));
    for (const a of pkg.addons) if (chosenAddons.has(a.id)) cartLib.addItem(cart, 'product', a.id, 1);
    const periodOk = rememberPeriod(req, cart);
    if (req.body.fulfilment === 'afhentning' || req.body.fulfilment === 'levering') cart.fulfilment = req.body.fulfilment;
    if (req.body.wants_setup === '1') cart.wantsSetup = true;
    req.session.cart = { ...cart };
    if (periodOk && cart.fulfilment === 'afhentning') {
      req.flash('success', `${pkg.name} er lagt i din lejeforespørgsel. Tjek oversigten, og skriv dine kontaktoplysninger.`);
      return res.redirect('/forespoergsel/oversigt');
    }
    const missing = !periodOk ? 'Vælg lejeperiode' : cart.fulfilment === 'levering' ? 'Skriv adressen, vi skal levere til' : 'Vælg afhentning eller levering';
    req.flash('success', `${pkg.name} er lagt i din lejeforespørgsel. ${missing} herunder.`);
    res.redirect('/forespoergsel#periode');
  });

  function renderCart(req, res, { errors = {}, values } = {}) {
    const cart = cartLib.getCart(req);
    const resolved = cartLib.resolveCart(db(req), cart);
    const conflicts = cartLib.cartConflicts(db(req), cart, resolved);
    res.render('cart', {
      pageTitle: 'Min lejeforespørgsel',
      cart, resolved, conflicts, errors,
      values: values || cart,
      earliest: cartLib.earliestStart(db(req)),
      maxDays: cartLib.rules(db(req)).maxDays,
      step: 1,
    });
  }

  r.get('/forespoergsel', (req, res) => renderCart(req, res));

  r.post('/forespoergsel', verifyCsrf, (req, res) => {
    const cart = cartLib.getCart(req);
    // Antal kan ændres direkte i listen.
    for (const it of cart.items) {
      const field = req.body[`qty_${it.kind}_${it.id}`];
      if (field !== undefined) it.qty = cartLib.clampQty(field);
    }
    const action = String(req.body.action || 'continue');
    if (action.startsWith('remove:')) {
      const [, kind, id] = action.split(':');
      cartLib.removeItem(cart, kind, Number(id));
    }
    const { errors, value } = cartLib.validatePeriod(db(req), req.body);
    // Gem det kunden har indtastet, også selvom noget mangler.
    Object.assign(cart, value);
    req.session.cart = { ...cart };

    if (action !== 'continue') return res.redirect('/forespoergsel#pynt');
    if (!cart.items.length) {
      req.flash('error', 'Din lejeforespørgsel er tom. Find noget pynt først.');
      return res.redirect('/forespoergsel');
    }
    if (Object.keys(errors).length) {
      res.status(422);
      return renderCart(req, res, { errors });
    }
    res.redirect('/forespoergsel/oversigt');
  });

  function overviewState(req) {
    const cart = cartLib.getCart(req);
    if (!cart.items.length) return { redirect: '/forespoergsel' };
    const { errors } = cartLib.validatePeriod(db(req), cart);
    if (Object.keys(errors).length) return { redirect: '/forespoergsel#periode' };
    const resolved = cartLib.resolveCart(db(req), cart);
    if (!resolved.lines.length) return { redirect: '/forespoergsel' };
    const conflicts = cartLib.cartConflicts(db(req), cart, resolved);
    return { cart, resolved, conflicts };
  }

  r.get('/forespoergsel/oversigt', (req, res) => {
    const state = overviewState(req);
    if (state.redirect) return res.redirect(state.redirect);
    res.render('overview', { pageTitle: 'Oversigt og kontaktoplysninger', ...state, errors: {}, values: req.session.contact || {}, step: 2 });
  });

  r.post('/forespoergsel/send', verifyCsrf, async (req, res, next) => {
    try {
      const state = overviewState(req);
      if (state.redirect) return res.redirect(state.redirect);
      const { errors, value } = validateContact(req.body);
      req.session.contact = { name: value.name, email: value.email, phone: value.phone };
      if (req.body.website) errors.form = 'Forespørgslen kunne ikke sendes.'; // spamfælde
      if (state.conflicts.length) errors.form = 'Noget af pynten er desværre optaget i den valgte periode. Ret din forespørgsel og prøv igen.';
      if (Object.keys(errors).length) {
        return res.status(422).render('overview', { pageTitle: 'Oversigt og kontaktoplysninger', ...state, errors, values: { ...value, accept: req.body.accept }, step: 2 });
      }
      const inquiry = createInquiry(db(req), { cart: state.cart, resolved: state.resolved, contact: value });
      await req.app.locals.mailer.inquiryReceived(inquiry, { needsPower: state.resolved.needsPower });
      req.session.cart = { items: [] };
      req.session.lastInquiry = inquiry.id;
      res.redirect('/forespoergsel/tak');
    } catch (err) {
      next(err);
    }
  });

  r.get('/forespoergsel/tak', (req, res) => {
    const inquiry = req.session.lastInquiry ? getInquiry(db(req), req.session.lastInquiry) : null;
    if (!inquiry) return res.redirect('/forespoergsel');
    res.render('thanks', { pageTitle: 'Vi har modtaget din forespørgsel', inquiry, step: 3 });
  });

  return r;
};
