'use strict';
const express = require('express');
const catalog = require('../catalog');
const cartLib = require('../cart');
const { validateContact, createInquiry, getInquiry } = require('../inquiries');
const { verifyCsrf } = require('../app');
const { today } = require('../format');

module.exports = function publicRoutes() {
  const r = express.Router();
  const db = (req) => req.app.locals.db;

  // ---------- Forside ----------
  r.get('/', (req, res) => {
    const season = catalog.frontpageOccasion(db(req), today());
    let featured = season ? catalog.listProducts(db(req), { occasion: season.slug, featured: true }) : [];
    if (featured.length < 3 && season) {
      const more = catalog.listProducts(db(req), { occasion: season.slug }).filter((p) => !featured.some((f) => f.id === p.id));
      featured = featured.concat(more);
    }
    const packages = catalog.listPackages(db(req), { featured: true });
    packages.sort((a, b) => (b.occasion_id === season?.id) - (a.occasion_id === season?.id));
    res.render('home', {
      season,
      featured: featured.slice(0, 4),
      packages: packages.slice(0, 3),
      occasions: catalog.listOccasions(db(req)),
      metaDescription: 'Lej julepynt, halloweenpynt, påskepynt og festpynt hos Lys og Løjer. Se prisen for lejen og send en lejeforespørgsel direkte fra mobilen.',
    });
  });

  // ---------- Se pynten ----------
  r.get('/pynt', (req, res) => {
    const occasions = catalog.listOccasions(db(req));
    const occasion = occasions.find((o) => o.slug === req.query.anledning) || null;
    const placement = ['udendoers', 'indendoers'].includes(req.query.placering) ? req.query.placering : '';
    const products = catalog.listProducts(db(req), { occasion: occasion?.slug, placement });
    const packages = occasion ? catalog.listPackages(db(req), { occasion: occasion.slug }) : [];
    res.render('catalog', {
      pageTitle: occasion ? `${occasion.name} – se pynten` : 'Se pynten',
      metaDescription: occasion ? occasion.intro : 'Se alt det pynt, du kan leje hos Lys og Løjer.',
      occasions, occasion, placement, products, packages,
    });
  });

  r.get('/pynt/:slug', (req, res, next) => {
    const product = catalog.getProduct(db(req), { slug: req.params.slug });
    if (!product) return next();
    const inPackages = catalog.listPackages(db(req)).filter((pk) => pk.items.some((i) => i.id === product.id));
    const related = product.occasions[0]
      ? catalog.listProducts(db(req), { occasion: product.occasions[0].slug }).filter((p) => p.id !== product.id).slice(0, 3)
      : [];
    res.render('product', { pageTitle: product.name, metaDescription: product.summary, product, inPackages, related });
  });

  // ---------- Pyntpakker ----------
  r.get('/pyntpakker', (req, res) => {
    const occasions = catalog.listOccasions(db(req));
    const occasion = occasions.find((o) => o.slug === req.query.anledning) || null;
    const packages = catalog.listPackages(db(req), { occasion: occasion?.slug });
    res.render('packages', {
      pageTitle: 'Pyntpakker', metaDescription: 'Færdigsammensatte pyntpakker, du lejer samlet til én pris.',
      occasions, occasion, packages,
    });
  });

  r.get('/pyntpakker/:slug', (req, res, next) => {
    const pkg = catalog.getPackage(db(req), { slug: req.params.slug });
    if (!pkg) return next();
    res.render('package', { pageTitle: pkg.name, metaDescription: pkg.summary, pkg });
  });

  // ---------- Min lejeforespørgsel ----------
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
    req.session.cart = { ...cart }; // markér sessionen som ændret
    req.flash('added', `${item.name} er lagt i din lejeforespørgsel.`);
    res.redirect(`${item.url}#tilfoejet`);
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
