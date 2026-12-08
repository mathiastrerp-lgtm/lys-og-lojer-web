'use strict';
const express = require('express');
const catalog = require('../catalog');
const cartLib = require('../cart');
const { validateContact, createInquiry, findBySendToken, isUntouched, getInquiry, summaryFromInquiry } = require('../inquiries');
const { verifyCsrf } = require('../app');
const { kr, plural } = require('../format');
const { db } = require('./faelles');
const { agreementExample: agreementNumbers } = require('./erhverv');

// Alt under /forespoergsel: »Min forespørgsel« fra første valg til kvittering.
// Siden afgør aldrig selv, om noget kan bookes: »ser optaget ud« er en venlig besked og spærrer aldrig.

// »I« bruges kun, når forespørgslen udelukkende er et forslag til en virksomhed. Ellers »du«.
const sendFailed = (I) => `Forespørgslen blev ikke sendt. ${I ? 'Jeres' : 'Dine'} valg er gemt – prøv igen om lidt.`;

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

  // En side med fejl er svaret på en indsendt formular. Med »no-store« viser browseren sin egen fejlside
  // (»Bekræft genindsendelse af formular«), når kunden trykker Tilbage til den. »private, no-cache« lader browseren beholde
  // siden til netop det – stadig kun hos kunden selv, og aldrig uden at spørge serveren, når siden hentes på ny.
  const keepForBack = (res) => res.set('Cache-Control', 'private, no-cache');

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

  // Tilbage til pakkesiden efter »Lej kun denne«: pakkens egen adresse, evt. med perioden og pakkefinderens valg (borde, anledning, sted).
  const BACK_PARAM = '(?:fra=\\d{4}-\\d{2}-\\d{2}|til=\\d{4}-\\d{2}-\\d{2}|borde=\\d{1,2}|anledning=[a-z0-9-]{1,40}|sted=(?:inde|ude))';
  const BACK_RE = new RegExp(`^/opsaetninger/[a-z0-9-]+(?:\\?${BACK_PARAM}(?:&${BACK_PARAM})*)?$`);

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
    // Tallet kommer fra pakken – det huskes, så det kan ryge ud igen sammen med pakken (tidyPackageChoices).
    if (tables || pkg.tables > 0) cart.pkgTables = cart.tables;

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
  // Ved fejl: alle fejl står i beskeden, og det, kunden nåede at vælge, gemmes i req.session.agreementDraft
  // ({ place, areas, seasons } – kun kendte værdier). Siden med formularen henter det én gang med
  // cartLib.takeAgreementDraft(req), som svarer { value, errors } med en fejl pr. felt (place, areas, seasons) – så kan
  // formularen vises igen med kundens valg og fejlen ved det enkelte felt.
  r.post('/forespoergsel/aftale', verifyCsrf, (req, res) => {
    const { errors, value } = cartLib.parseAgreement(req.body);
    const messages = ['place', 'areas', 'seasons'].map((key) => errors[key]).filter(Boolean);
    if (messages.length) {
      req.session.agreementDraft = value;
      req.flash('error', messages.join(' '));
      return res.redirect('/erhverv#forslag');
    }
    delete req.session.agreementDraft;
    const cart = cartLib.getCart(req);
    cart.agreement = value;
    cartLib.saveCart(req, cart);
    // Er forslaget det eneste i forespørgslen, tiltales kunden »I«.
    req.flash('success', `Forslaget er føjet til ${cart.items.length ? 'din' : 'jeres'} forespørgsel.`);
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

  // Kurven, som den ser ud nu. Varer, der er skjult eller slettet siden sidst, ryger ud af forespørgslen – og det siges til
  // kunden: `dropped` er det, der røg ud i netop denne forespørgsel til serveren, og `droppedNote` er beskeden om det.
  function currentState(req, res) {
    const d = db(req);
    const cart = cartLib.getCart(req);
    const resolved = cartLib.resolveCart(d, cart);
    const dropped = resolved.dropped;
    if (dropped.length) {
      cart.items = resolved.lines.map((l) => ({ kind: l.kind, id: l.id, qty: l.quantity }));
      cartLib.tidyPackageChoices(cart);
      cartLib.saveCart(req, cart);
      res.locals.cartCount = cartLib.cartCount(req); // tallet i sidehovedet skal passe med det, der er tilbage
    }
    const conflicts = busyLines(d, cart, resolved);
    cartLib.markBusy(resolved, conflicts);
    return { cart, resolved, conflicts, dropped, droppedNote: cartLib.droppedNote(dropped, resolved.onlyAgreement ? 'jeres' : 'din') };
  }

  const stepOptions = (resolved) => ({
    hasLines: resolved.hasLines, hasAgreement: !!resolved.agreement, setupRequired: resolved.setupRequired,
  });

  // Sæsonaftalens regneeksempel – vises som hjælpetekst ved forslaget, aldrig som en pris.
  // Tallene læses som på erhvervssiden (src/routes/erhverv.js), så de to sider altid er enige.
  function agreementExample(settings) {
    const { price, areas, shifts } = agreementNumbers(settings);
    if (!price) return '';
    const scope = [areas > 0 ? `op til ${plural(areas, 'område', 'områder')}` : '', shifts > 0 ? plural(shifts, 'årligt skift', 'årlige skift') : ''].filter(Boolean).join(' og ');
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
    if (status !== 200) keepForBack(res);
    res.status(status).render('cart', {
      pageTitle: 'Min forespørgsel',
      metaDescription: 'Saml dine valg, og send en forespørgsel. Vi vender tilbage med et tilbud.',
      cart, resolved, errors, errorList: errorList(errors, STEP1_FIELDS),
      notice: state.droppedNote || '',
      values: fieldValues(cart, body),
      totals: cartLib.totalsOf(resolved),
      earliest: cartLib.earliestStart(d),
      maxDays: cartLib.rules(d).maxDays,
      limits: cartLib.LIMITS,
      example: resolved.agreement && resolved.agreement.isSeasonal ? agreementExample(res.locals.settings) : '',
      step: 1,
    });
  }

  r.get('/forespoergsel', (req, res) => {
    const state = currentState(req, res);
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
    cartLib.tidyPackageChoices(cart); // er den sidste pakke fjernet, ryger pakkefinderens valg og pakkens antal borde med
    cartLib.saveCart(req, cart);

    // Antal ændret med scriptet på siden: siden hentes ikke igen. Svaret er det, scriptet ikke selv kan regne ud:
    // tallet til sidehovedet og de linjer, der ser optaget ud med det nye antal ({ "<kind>_<id>": besked }).
    if (action === 'update' && req.get('X-Requested-With') === 'fetch') {
      const busy = {};
      for (const l of currentState(req, res).resolved.lines) if (l.busy) busy[`${l.kind}_${l.id}`] = l.busy;
      return res.json({ count: cartLib.cartCount(req), busy });
    }
    if (action !== 'continue') return res.redirect('/forespoergsel#valg');
    if (!resolved.hasLines && !resolved.agreement) {
      // En vare, der lige er taget ud af sortimentet, kan være grunden – så siger siden det (currentState på næste side).
      if (!resolved.dropped.length) req.flash('error', 'Din forespørgsel er tom. Find en pakke eller en vare først.');
      return res.redirect('/forespoergsel');
    }
    if (Object.keys(errors).length) return renderCart(req, res, currentState(req, res), { errors, status: 422, body: req.body });
    res.redirect('/forespoergsel/oversigt');
  });

  // ---------- Trin 2: oversigt, kontakt og afsendelse ----------

  // Sendes kunden tilbage til trin 1, følger beskeden om det, der er taget ud, med til den side.
  function overviewState(req, res) {
    const state = currentState(req, res);
    const back = (url) => {
      if (state.droppedNote) req.flash('error', state.droppedNote);
      return { redirect: url };
    };
    if (!state.resolved.hasLines && !state.resolved.agreement) return back('/forespoergsel');
    const { errors } = cartLib.validateStep1(db(req), cartLib.cartInput(state.cart), stepOptions(state.resolved));
    if (Object.keys(errors).length) return back('/forespoergsel?tjek=1');
    return state;
  }

  function renderOverview(req, res, state, { errors = {}, values = {}, status = 200 } = {}) {
    const settings = res.locals.settings;
    const I = state.resolved.onlyAgreement;
    if (status !== 200) keepForBack(res);
    // Engangsnøglen følger kurven fra nu af (og står i formularen), så et ekstra tryk på »Send forespørgsel« kan genkendes.
    if (!state.cart.token) {
      cartLib.sendToken(state.cart);
      cartLib.saveCart(req, state.cart);
    }
    res.status(status).render('overview', {
      pageTitle: 'Oversigt og kontaktoplysninger',
      metaDescription: `Tjek ${I ? 'jeres' : 'din'} forespørgsel, og skriv ${I ? 'jeres' : 'dine'} kontaktoplysninger, før ${I ? 'I' : 'du'} sender den.`,
      notice: status === 200 ? state.droppedNote || '' : '',
      sendToken: state.cart.token,
      cart: state.cart, resolved: state.resolved,
      summary: cartLib.summaryFromCart(state.cart, state.resolved, { settings }),
      errors, errorList: errorList(errors, STEP2_FIELDS), values,
      companyRequired: !!state.resolved.agreement,
      step: 2,
    });
  }

  r.get('/forespoergsel/oversigt', (req, res) => {
    const state = overviewState(req, res);
    if (state.redirect) return res.redirect(state.redirect);
    renderOverview(req, res, state, { values: req.session.contact || {} });
  });

  // Rækkefølgen er vigtig: 0) er den allerede sendt? 1) valider, 2) gem forespørgslen, 3) tøm kurven og husk kvitteringen,
  // 4) prøv at sende mails, 5) videre til kvitteringen. En mailfejl er aldrig en fejl for kunden.
  r.post('/forespoergsel/send', verifyCsrf, async (req, res, next) => {
    try {
      const d = db(req);

      // 0. Et ekstra tryk på »Send forespørgsel« (dobbelttryk, eller Tilbage og send igen) må ikke give en forespørgsel mere.
      //    Kurvens engangsnøgle afgør det: er der allerede gemt en forespørgsel med den, er det den, kunden får kvitteringen for.
      //    En nøgle, der kun står i formularen, gælder kun kundens egen seneste forespørgsel.
      const cartToken = text(cartLib.getCart(req).token);
      let already = cartToken ? findBySendToken(d, cartToken) : null;
      if (already) req.session.cart = cartLib.emptyCart();
      else if (req.session.lastInquiry) {
        const hit = findBySendToken(d, text(req.body.send_token));
        if (hit && hit.id === req.session.lastInquiry) already = hit;
      }
      if (already) {
        req.session.lastInquiry = already.id;
        return res.redirect('/forespoergsel/tak');
      }

      const state = overviewState(req, res);
      if (state.redirect) return res.redirect(state.redirect);
      const I = state.resolved.onlyAgreement;

      // 1. Valider. Navn, mail, telefon og virksomhed huskes ved hvert forsøg – beskeden gemmes aldrig i cookien.
      const { errors, value } = validateContact(req.body, { requireCompany: !!state.resolved.agreement, onlyAgreement: I });
      req.session.contact = { name: value.name, email: value.email, phone: value.phone, company: value.company };
      const posted = { ...value, accept: req.body.accept === '1' ? '1' : '' };
      // Noget er lige taget ud af forespørgslen, fordi det ikke længere kan lejes: så sendes den ikke, før kunden har set det.
      if (state.droppedNote) {
        const note = `${state.droppedNote} Tjek ${I ? 'jeres' : 'din'} forespørgsel, og send den igen.`;
        return renderOverview(req, res, state, { errors: { form: note }, values: posted, status: 409 });
      }
      if (req.body.website) errors.form = 'Forespørgslen kunne ikke sendes. Prøv igen.'; // spamfælde
      if (Object.keys(errors).length) return renderOverview(req, res, state, { errors, values: posted, status: 422 });

      // 2. Gem i én transaktion. Fejler det, er kurven urørt, og felterne er udfyldt fra det indsendte.
      let inquiry;
      try {
        inquiry = createInquiry(d, { cart: state.cart, resolved: state.resolved, contact: value, token: cartLib.sendToken(state.cart) });
      } catch (err) {
        console.error('[forespørgsel] Forespørgslen kunne ikke gemmes:', err.message);
        return renderOverview(req, res, state, { errors: { form: sendFailed(I) }, values: posted, status: 503 });
      }

      // 3. Kurven tømmes, og kvitteringen huskes.
      req.session.cart = cartLib.emptyCart();
      req.session.lastInquiry = inquiry.id;

      // 4. Mails forsøges sendt, og resultatet gemmes: { customer, shop } er kun sande, når mailen faktisk blev afleveret
      //    til en rigtig mailserver (i testtilstand er de falske). conflicts er det, der ser optaget ud – kun til teamet.
      //    Kunden venter højst mailWaitMs på mailserveren: svarer den langsomt, vises kvitteringen alligevel, og mails
      //    sendes færdig bagefter (resultatet gemmes, når det kendes).
      const mails = Promise.resolve()
        .then(() => req.app.locals.mailer.inquiryReceived(inquiry, { needsPower: state.resolved.needsPower, conflicts: state.conflicts }))
        .then((result) => {
          const sent = result || {};
          d.run('UPDATE inquiries SET customer_mail_sent = :customer, shop_mail_sent = :shop WHERE id = :id', {
            id: inquiry.id, customer: sent.customer ? 1 : 0, shop: sent.shop ? 1 : 0,
          });
        })
        .catch((err) => console.error(`[forespørgsel] Mails om ${inquiry.ref} kunne ikke sendes:`, err.message));
      let timer;
      const patience = new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, Number(req.app.locals.mailWaitMs) || 0)); });
      await Promise.race([mails, patience]);
      clearTimeout(timer);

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
    const your = summary.onlyAgreement ? 'jeres' : 'din';
    res.render('thanks', {
      pageTitle: `Vi har modtaget ${your} forespørgsel`,
      metaDescription: `Kvittering for ${your} forespørgsel hos ${settings.company_name}.`,
      inquiry, summary,
      // Kvitteringen viser kun det, kunden sendte, så længe teamet ikke har rørt forespørgslen (se isUntouched).
      untouched: isUntouched(inquiry),
      step: 3,
    });
  });

  return r;
};
