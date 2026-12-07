'use strict';
const express = require('express');
const catalog = require('../catalog');
const cartLib = require('../cart');
const { validateContact, createInquiry, getInquiry, summaryFromInquiry } = require('../inquiries');
const { verifyCsrf } = require('../app');
const { kr, plural } = require('../format');
const { db } = require('./faelles');

// Alt under /forespoergsel: »Min forespørgsel« fra første valg til kvittering.
// Siden afgør aldrig selv, om noget kan bookes: »ser optaget ud« er en venlig besked og spærrer aldrig.

const SEND_FAILED = 'Forespørgslen blev ikke sendt. Dine valg er gemt – prøv igen om lidt.';

// Rækkefølgen i fejloversigten øverst – og det felt, linket i oversigten hopper til.
const STEP1_FIELDS = [
  ['start', 'start'], ['end', 'end'], ['when_text', 'when_text'], ['postcode', 'postcode'],
  ['fulfilment', 'fulfilment-afhentning'], ['address', 'address'], ['city', 'city'], ['guests', 'guests'], ['tables', 'tables'],
];
const STEP2_FIELDS = [['name', 'name'], ['email', 'email'], ['phone', 'phone'], ['company', 'company'], ['accept', 'accept']];

function errorList(errors, fields) {
  return fields.filter(([key]) => errors[key]).map(([key, id]) => ({ key, id, text: errors[key] }));
}

const text = (v) => (typeof v === 'string' ? v : '');

module.exports = function forespoergselRoutes() {
  const r = express.Router();

  // Siderne viser kundens egne valg og oplysninger – de skal ikke gemmes af browseren eller andre undervejs.
  r.use('/forespoergsel', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // ---------- Føj til forespørgslen ----------

  // Gemmer datoerne i forespørgslen, hvis de er gyldige.
  function rememberPeriod(req, cart) {
    if (!req.body.start || !req.body.end) return false;
    const { errors, value } = cartLib.validateDates(db(req), { start: req.body.start, end: req.body.end });
    if (Object.keys(errors).length) return false;
    cart.start = value.start;
    cart.end = value.end;
    cart.dateMode = 'dato';
    return true;
  }

  const BACK_RE = /^\/opsaetninger\/[a-z0-9-]+(\?fra=\d{4}-\d{2}-\d{2}&til=\d{4}-\d{2}-\d{2})?$/;

  // En enkelt vare eller pakke – fra produktsiden, »Lej kun denne« og søgeresultater.
  r.post('/forespoergsel/tilfoej', verifyCsrf, (req, res) => {
    const kind = req.body.kind === 'package' ? 'package' : 'product';
    const id = Number(text(req.body.id));
    const item = kind === 'package' ? catalog.getPackage(db(req), { id }) : catalog.getProduct(db(req), { id });
    if (!item) {
      req.flash('error', 'Varen findes ikke længere.');
      return res.redirect('/pynt');
    }
    const back = text(req.body.back) && BACK_RE.test(req.body.back) ? req.body.back : item.url;
    const cart = cartLib.getCart(req);
    const added = cartLib.addItem(cart, kind, item.id, cartLib.clampQty(text(req.body.qty) || 1));
    if (!added.ok) {
      req.flash('error', added.error);
      return res.redirect(back);
    }
    rememberPeriod(req, cart);
    cartLib.saveCart(req, cart);
    req.flash('added', `${item.name} er føjet til din forespørgsel.`);
    res.redirect(`${back}#tilfoejet`);
  });

  // Pakkesidens formular: pakken, tilvalg, antal borde, dato, service og pakkefinderens valg på én gang.
  // Felter: id, addons (afkrydsning, produkt-id), addon_count_<produktId> (antal-vælger), tables, finder_occasion, finder_place,
  // start, end, fulfilment, wants_setup, wants_takedown. Kunden sendes altid til trin 1.
  r.post('/forespoergsel/opsaetning', verifyCsrf, (req, res) => {
    const d = db(req);
    const pkg = catalog.getPackage(d, { id: Number(text(req.body.id)) });
    if (!pkg) {
      req.flash('error', 'Pakken findes ikke længere.');
      return res.redirect('/opsaetninger');
    }
    const cart = cartLib.getCart(req);

    // Hvor mange gange er hvert tilvalg valgt? Afkrydsning = 1; antal-vælgeren kan give flere (højst maxCount).
    const checked = new Set([].concat(req.body.addons === undefined ? [] : req.body.addons).map((v) => Number(text(v))));
    const chosen = [];
    for (const addon of pkg.addons) {
      const n = Math.floor(Number(text(req.body[`addon_count_${addon.id}`])));
      let count = Number.isFinite(n) ? Math.max(0, Math.min(n, addon.maxCount)) : 0;
      if (checked.has(addon.id)) count = Math.max(count, 1);
      if (count > 0) chosen.push({ addon, count });
    }

    const already = cartLib.hasItem(cart, 'package', pkg.id);
    const newLines = (already ? 0 : 1) + chosen.filter((c) => !cartLib.hasItem(cart, 'product', c.addon.id)).length;
    if (!cartLib.hasRoom(cart, newLines)) {
      req.flash('error', cartLib.LINES_FULL);
      return res.redirect('/forespoergsel');
    }
    // Pakken lægges kun i én gang. Hvert tilvalg bliver en almindelig produktlinje: antal × stk. pr. valg
    // (findes linjen allerede, gælder det største antal). Derefter er linjerne uafhængige af pakken.
    if (!already) cartLib.addItem(cart, 'package', pkg.id, 1);
    for (const { addon, count } of chosen) cartLib.ensureItem(cart, 'product', addon.id, count * addon.unitQty);

    // Antal borde: feltet fra pakkesiden, ellers pakkens borde + det, tilvalgene dækker.
    const tables = cartLib.tablesFrom(req.body.tables);
    if (tables) cart.tables = tables;
    else if (pkg.tables > 0) cart.tables = pkg.tables + chosen.reduce((sum, c) => sum + c.count * c.addon.addsTables, 0);

    const finder = cartLib.parseFinder(d, req.body);
    if (finder) cart.finder = finder;
    rememberPeriod(req, cart);
    if (req.body.fulfilment === 'afhentning' || req.body.fulfilment === 'levering') cart.fulfilment = req.body.fulfilment;
    if (req.body.wants_setup === '1') cart.wantsSetup = true;
    if (req.body.wants_takedown === '1') cart.wantsTakedown = true;
    cartLib.saveCart(req, cart);
    req.flash('success', already
      ? `${pkg.name} ligger allerede i din forespørgsel. Dine valg er opdateret.`
      : `${pkg.name} er føjet til din forespørgsel.`);
    res.redirect('/forespoergsel');
  });

  // Forslag til virksomhed fra formularen på /erhverv#forslag: place, areas (1, 2 eller 3) og seasons (en eller flere).
  // Et nyt forslag erstatter det tidligere.
  r.post('/forespoergsel/aftale', verifyCsrf, (req, res) => {
    const { errors, value } = cartLib.parseAgreement(req.body);
    const error = errors.seasons || errors.place || errors.areas;
    if (error) {
      req.flash('error', error);
      return res.redirect('/erhverv#forslag');
    }
    const cart = cartLib.getCart(req);
    cart.agreement = value;
    cartLib.saveCart(req, cart);
    req.flash('success', 'Forslaget er føjet til din forespørgsel.');
    res.redirect('/forespoergsel');
  });

  // ---------- Fælles for trin 1 og 2 ----------

  // Det, der ser optaget ud. Kan opslaget ikke laves, vises der bare ingen besked – det må aldrig stoppe kunden.
  function busyLines(d, cart, resolved) {
    try {
      return cartLib.cartConflicts(d, cart, resolved);
    } catch (err) {
      console.error('[forespørgsel] Ledigheden kunne ikke slås op:', err.message);
      return [];
    }
  }

  function currentState(req) {
    const d = db(req);
    const cart = cartLib.getCart(req);
    const resolved = cartLib.resolveCart(d, cart);
    // Varer, der er fjernet fra sortimentet siden sidst, ryger ud af forespørgslen.
    if (resolved.lines.length !== cart.items.length) {
      cart.items = resolved.lines.map((l) => ({ kind: l.kind, id: l.id, qty: l.quantity }));
      cartLib.saveCart(req, cart);
    }
    const conflicts = busyLines(d, cart, resolved);
    cartLib.markBusy(resolved, conflicts);
    return { cart, resolved, conflicts };
  }

  const stepOptions = (resolved) => ({
    hasLines: resolved.hasLines, hasAgreement: !!resolved.agreement, setupRequired: resolved.setupRequired,
  });

  // Sæsonaftalens regneeksempel – vises som hjælpetekst ved forslaget, aldrig som en pris.
  function agreementExample(settings) {
    const price = Number(settings.agreement_price) || 0;
    if (price <= 0) return '';
    const areas = Number(settings.agreement_areas) || 0;
    const shifts = Number(settings.agreement_shifts) || 0;
    const scope = [areas > 0 ? `op til ${plural(areas, 'område', 'områder')}` : '', shifts > 0 ? `${shifts} årlige skift` : ''].filter(Boolean).join(' og ');
    return `Regneeksempel: en sæsonaftale${scope ? ` med ${scope}` : ''} koster ${kr(price)} pr. måned (${catalog.priceNote(settings)}). I får jeres egen pris i tilbuddet.`;
  }

  // Felternes indhold i trin 1: det, der ligger i kurven – og ved en fejl det, kunden lige har skrevet, også når det ikke kunne gemmes.
  function fieldValues(cart, body) {
    const values = cartLib.cartInput(cart);
    if (body) {
      for (const key of ['start', 'end', 'when_text', 'postcode', 'guests', 'tables']) {
        if (typeof body[key] === 'string') values[key] = body[key].trim().slice(0, 200);
      }
    }
    return values;
  }

  // ---------- Trin 1: valg, dato, sted og service ----------

  function renderCart(req, res, state, { errors = {}, status = 200, body = null } = {}) {
    const d = db(req);
    const { cart, resolved } = state;
    res.status(status).render('cart', {
      pageTitle: 'Min forespørgsel',
      metaDescription: 'Saml dine valg, og send en forespørgsel. Vi vender tilbage med et tilbud.',
      cart, resolved, errors, errorList: errorList(errors, STEP1_FIELDS),
      values: fieldValues(cart, body),
      totals: cartLib.totalsOf(resolved),
      earliest: cartLib.earliestStart(d),
      maxDays: cartLib.rules(d).maxDays,
      limits: cartLib.LIMITS,
      example: resolved.agreement && resolved.agreement.isSeasonal ? agreementExample(res.locals.settings) : '',
      fqPriceNote: catalog.priceNoteBlock(res.locals.settings),
      step: 1,
    });
  }

  r.get('/forespoergsel', (req, res) => {
    const state = currentState(req);
    // ?tjek=1: kunden prøvede at gå videre med noget, der mangler – vis, hvad det er.
    const check = req.query.tjek === '1' && !cartLib.isEmpty(state.cart);
    const errors = check ? cartLib.validateStep1(db(req), cartLib.cartInput(state.cart), stepOptions(state.resolved)).errors : {};
    renderCart(req, res, state, { errors });
  });

  r.post('/forespoergsel', verifyCsrf, (req, res) => {
    const d = db(req);
    const cart = cartLib.getCart(req);
    // Antal kan ændres direkte i listen.
    for (const it of cart.items) {
      const field = req.body[`qty_${it.kind}_${it.id}`];
      if (typeof field === 'string') it.qty = cartLib.clampQty(field);
    }
    const action = text(req.body.action) || 'continue';
    if (action === 'remove:agreement') cart.agreement = null;
    else if (action.startsWith('remove:')) {
      const [, kind, id] = action.split(':');
      cartLib.removeItem(cart, kind, Number(id));
    }
    const resolved = cartLib.resolveCart(d, cart);
    // Gem det, kunden har indtastet – også selvom noget mangler. Felter, formularen ikke havde med, beholder deres indhold.
    const { errors, value } = cartLib.validateStep1(d, cartLib.mergeInput(cart, req.body), stepOptions(resolved));
    Object.assign(cart, value);
    cartLib.saveCart(req, cart);

    if (action !== 'continue') return res.redirect('/forespoergsel#valg');
    if (!resolved.hasLines && !resolved.agreement) {
      req.flash('error', 'Din forespørgsel er tom. Find en pakke eller en vare først.');
      return res.redirect('/forespoergsel');
    }
    if (Object.keys(errors).length) return renderCart(req, res, currentState(req), { errors, status: 422, body: req.body });
    res.redirect('/forespoergsel/oversigt');
  });

  // ---------- Trin 2: oversigt, kontakt og afsendelse ----------

  function overviewState(req) {
    const state = currentState(req);
    if (!state.resolved.hasLines && !state.resolved.agreement) return { redirect: '/forespoergsel' };
    const { errors } = cartLib.validateStep1(db(req), cartLib.cartInput(state.cart), stepOptions(state.resolved));
    if (Object.keys(errors).length) return { redirect: '/forespoergsel?tjek=1' };
    return state;
  }

  function renderOverview(req, res, state, { errors = {}, values = {}, status = 200 } = {}) {
    const settings = res.locals.settings;
    res.status(status).render('overview', {
      pageTitle: 'Oversigt og kontaktoplysninger',
      cart: state.cart, resolved: state.resolved,
      summary: cartLib.summaryFromCart(state.cart, state.resolved, { settings }),
      errors, errorList: errorList(errors, STEP2_FIELDS), values,
      companyRequired: !!state.resolved.agreement,
      fqPriceNote: catalog.priceNoteBlock(settings),
      step: 2,
    });
  }

  r.get('/forespoergsel/oversigt', (req, res) => {
    const state = overviewState(req);
    if (state.redirect) return res.redirect(state.redirect);
    renderOverview(req, res, state, { values: req.session.contact || {} });
  });

  // Rækkefølgen er vigtig: 1) valider, 2) gem forespørgslen, 3) tøm kurven og husk kvitteringen, 4) prøv at sende mails,
  // 5) videre til kvitteringen. En mailfejl er aldrig en fejl for kunden.
  r.post('/forespoergsel/send', verifyCsrf, async (req, res, next) => {
    try {
      const state = overviewState(req);
      if (state.redirect) return res.redirect(state.redirect);
      const d = db(req);

      // 1. Valider. Navn, mail, telefon og virksomhed huskes ved hvert forsøg – beskeden gemmes aldrig i cookien.
      const { errors, value } = validateContact(req.body, { requireCompany: !!state.resolved.agreement });
      req.session.contact = { name: value.name, email: value.email, phone: value.phone, company: value.company };
      const posted = { ...value, accept: req.body.accept === '1' ? '1' : '' };
      if (req.body.website) errors.form = 'Forespørgslen kunne ikke sendes. Prøv igen.'; // spamfælde
      if (Object.keys(errors).length) return renderOverview(req, res, state, { errors, values: posted, status: 422 });

      // 2. Gem i én transaktion. Fejler det, er kurven urørt, og felterne er udfyldt fra det indsendte.
      let inquiry;
      try {
        inquiry = createInquiry(d, { cart: state.cart, resolved: state.resolved, contact: value });
      } catch (err) {
        console.error('[forespørgsel] Forespørgslen kunne ikke gemmes:', err.message);
        return renderOverview(req, res, state, { errors: { form: SEND_FAILED }, values: posted, status: 503 });
      }

      // 3. Kurven tømmes, og kvitteringen huskes.
      req.session.cart = cartLib.emptyCart();
      req.session.lastInquiry = inquiry.id;

      // 4. Mails forsøges sendt, og resultatet gemmes: { customer, shop } er kun sande, når mailen faktisk blev afleveret
      //    til en rigtig mailserver (i testtilstand er de falske). conflicts er det, der ser optaget ud – kun til teamet.
      try {
        const sent = (await req.app.locals.mailer.inquiryReceived(inquiry, {
          needsPower: state.resolved.needsPower, conflicts: state.conflicts,
        })) || {};
        d.run('UPDATE inquiries SET customer_mail_sent = :customer, shop_mail_sent = :shop WHERE id = :id', {
          id: inquiry.id, customer: sent.customer ? 1 : 0, shop: sent.shop ? 1 : 0,
        });
      } catch (err) {
        console.error(`[forespørgsel] Mails om ${inquiry.ref} kunne ikke sendes:`, err.message);
      }

      // 5. Videre til kvitteringen.
      res.redirect('/forespoergsel/tak');
    } catch (err) {
      next(err);
    }
  });

  // ---------- Kvittering ----------

  r.get('/forespoergsel/tak', (req, res) => {
    const inquiry = req.session.lastInquiry ? getInquiry(db(req), req.session.lastInquiry) : null;
    if (!inquiry) return res.redirect('/forespoergsel');
    const settings = res.locals.settings;
    const summary = summaryFromInquiry(inquiry, { settings });
    res.render('thanks', {
      pageTitle: `Vi har modtaget ${summary.onlyAgreement ? 'jeres' : 'din'} forespørgsel`,
      inquiry, summary,
      fqPriceNote: catalog.priceNoteBlock(settings),
      step: 3,
    });
  });

  return r;
};
