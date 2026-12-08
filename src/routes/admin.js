'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const catalog = require('../catalog');
const inquiries = require('../inquiries');
const { peakReserved, RESERVING_STATUSES } = require('../availability');
const { verifyCsrf } = require('../app');
const { slugify, today, addDays, parseDate } = require('../format');
const { SETTING_DEFAULTS } = require('../mail');

const { IMAGE_TYPES, isImageFile } = require('./faelles');
// Tegningerne fra demo-indholdet er altid mærket som inspiration; mærket kan kun rettes på andre billeder.
const { isSeedImage } = catalog;

// ---------- Små hjælpere til formularfelter ----------
// Linjeskift gemmes altid som \n, uanset hvordan browseren sender dem.
const str = (v, max = 5000) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
// Et tal, som det skrives på dansk: »1.795«, »1 795« og »1795« er det samme tal, og komma er decimaltegn (»12,5«).
// Et punktum efterfulgt af præcis tre cifre er tusindtalsskilletegn. NaN, når feltet er tomt eller ikke er et tal.
const number = (v) => {
  let s = String(v ?? '').replace(/\s/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d*)?$/.test(s)) s = s.replace(/\./g, '');
  return s === '' ? NaN : Number(s.replace(',', '.'));
};
const int = (v, { min = 0, max = 1e9, fallback = 0 } = {}) => {
  const n = Math.round(number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const optInt = (v) => (String(v ?? '').trim() === '' ? null : int(v));
const bool = (v) => (v === '1' || v === 'on' ? 1 : 0);
const monthDay = (v) => (/^\d{2}-\d{2}$/.test(str(v)) ? str(v) : '');
const asArray = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
// Det sidste af flere felter med samme navn – et skjult felt efterfulgt af et flueben sender begge.
const last = (v) => (Array.isArray(v) ? v[v.length - 1] : v);
// Et valg fra en fast liste: værdien skal være en tekst og stå på listen selv (»constructor« står der ikke). Ellers standarden.
const oneOf = (list, v, fallback = '') => (typeof v === 'string' && Object.hasOwn(list, v) ? v : fallback);

function uniqueSlug(db, table, wanted, id = 0) {
  const base = slugify(wanted);
  let slug = base;
  for (let i = 2; db.get(`SELECT id FROM ${table} WHERE slug = :slug AND id != :id`, { slug, id }); i++) slug = `${base}-${i}`;
  return slug;
}

function hashPw(pw) {
  return crypto.createHash('sha256').update(String(pw)).digest();
}

module.exports = function adminRoutes() {
  const r = express.Router();
  const db = (req) => req.app.locals.db;

  r.use((req, res, next) => {
    res.locals.layout = 'admin';
    res.locals.isSeedImage = isSeedImage;
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    next();
  });

  // ---------- Log ind ----------
  const attempts = new Map();
  r.get('/login', (req, res) => {
    res.render('admin/login', { pageTitle: 'Log ind', error: '', configured: !!req.app.locals.adminPassword });
  });

  r.post('/login', verifyCsrf, (req, res) => {
    const configured = req.app.locals.adminPassword;
    const key = req.ip;
    const a = attempts.get(key) || { n: 0, until: 0 };
    if (a.until > Date.now()) {
      return res.status(429).render('admin/login', { pageTitle: 'Log ind', error: 'For mange forsøg. Vent et kvarter, og prøv igen.', configured: !!configured });
    }
    if (configured && crypto.timingSafeEqual(hashPw(req.body.password || ''), hashPw(configured))) {
      attempts.delete(key);
      req.session.admin = true;
      req.session.csrf = crypto.randomBytes(18).toString('base64url');
      return res.redirect(req.query.til && /^\/admin(\/|$)/.test(req.query.til) ? req.query.til : '/admin');
    }
    a.n += 1;
    if (a.n >= 8) { a.until = Date.now() + 15 * 60 * 1000; a.n = 0; }
    attempts.set(key, a);
    res.status(401).render('admin/login', { pageTitle: 'Log ind', error: 'Forkert adgangskode.', configured: !!configured });
  });

  r.post('/logout', verifyCsrf, (req, res) => {
    req.session.admin = false;
    res.redirect('/admin/login');
  });

  r.use((req, res, next) => {
    if (req.session.admin) return next();
    res.redirect(`/admin/login?til=${encodeURIComponent(req.originalUrl)}`);
  });

  r.use((req, res, next) => {
    res.locals.counts = inquiries.statusCounts(db(req));
    res.locals.unreadMessages = db(req).get('SELECT COUNT(*) AS n FROM messages WHERE handled = 0').n;
    next();
  });

  // ---------- Billeder ----------
  const deleteFiles = (files) => files.forEach((f) => fs.rm(f.path, { force: true }, () => {}));
  // Tager imod formularens filer. `fields` siger, hvilke filfelter formularen har, og hvor mange billeder hvert må få:
  // filer under andre navne og overskydende filer slettes igen med det samme, så intet ligger tilbage uden at blive brugt.
  const receive = (fields) => (req, res, next) => {
    const dir = req.app.locals.uploadDir;
    fs.mkdirSync(dir, { recursive: true });
    multer({
      storage: multer.diskStorage({
        destination: dir,
        filename: (rq, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${IMAGE_TYPES[file.mimetype]}`),
      }),
      limits: { fileSize: 8 * 1024 * 1024, files: 12 },
      // En fil af en anden type gemmes ikke. Feltets navn huskes i req.rejectedFiles, så en formular kan sige det ved feltet.
      fileFilter: (rq, file, cb) => {
        const ok = !!IMAGE_TYPES[file.mimetype];
        if (!ok) (rq.rejectedFiles = rq.rejectedFiles || []).push(file.fieldname);
        cb(null, ok);
      },
    }).any()(req, res, (err) => {
      if (err) return next(err);
      const seen = new Map();
      const wanted = (f) => {
        seen.set(f.fieldname, (seen.get(f.fieldname) || 0) + 1);
        return Object.hasOwn(fields, f.fieldname) && seen.get(f.fieldname) <= fields[f.fieldname];
      };
      const all = req.files || [];
      req.files = all.filter(wanted);
      // Typen fra browseren er kun filnavnets endelse. En fil, hvis første bytes ikke er et JPG-, PNG-, WebP- eller GIF-billede
      // (fx en html- eller svg-fil, der er omdøbt til .png), afvises på samme måde som en fil af forkert type.
      const fake = req.files.filter((f) => !isImageFile(f.path));
      if (fake.length) (req.rejectedFiles = req.rejectedFiles || []).push(...fake.map((f) => f.fieldname));
      req.files = req.files.filter((f) => !fake.includes(f));
      deleteFiles(all.filter((f) => !req.files.includes(f)));
      next();
    });
  };
  // Felterne i en formular med filer kan først læses, når filerne er taget imod – så tokenet tjekkes bagefter.
  // Afvises formularen, slettes filerne igen.
  const verifyUploadCsrf = (req, res, next) => verifyCsrf(req, res, (err) => {
    if (err) deleteFiles(req.files || []);
    next(err);
  });
  const upload = (fields) => [receive(fields), verifyUploadCsrf];
  const fileUrl = (f) => `/uploads/${f.filename}`;
  const filesFor = (req, field) => (req.files || []).filter((f) => f.fieldname === field);
  function removeUpload(req, url) {
    if (!url || !url.startsWith('/uploads/')) return;
    const file = path.join(req.app.locals.uploadDir, path.basename(url));
    fs.rm(file, { force: true }, () => {});
  }
  // Når en formular afvises, slettes de uploadede filer igen – og det siges, så billederne bliver valgt på ny.
  function discardUploads(req, errors) {
    const files = req.files || [];
    deleteFiles(files);
    if (files.length) errors.files = 'De valgte billeder blev ikke gemt – vælg dem igen.';
    return errors;
  }
  // Et billede, der ikke bruges længere: filen slettes, og et eventuelt inspirationsmærke ryddes væk.
  function forgetImage(req, url) {
    removeUpload(req, url);
    catalog.unmarkInspiration(db(req), url);
  }

  r.get('/', (req, res) => res.redirect('/admin/forespoergsler'));

  // ---------- Områder med deres egen fil ----------
  // Erhvervsgalleriet og guides ligger i hver sin fil og får de fælles værktøjer med herfra.
  const tools = {
    db, verifyCsrf, upload, fileUrl, filesFor, removeUpload, discardUploads, forgetImage, uniqueSlug,
    str, int, optInt, bool, last, oneOf, asArray, isSeedImage, number,
    // Et felt fra Indstillinger (ledetekst, mindste og største tal, standard) – sæsonaftalens regneeksempel rettes også under Erhverv.
    settingField: (key) => SETTING_FIELDS.find((f) => f.key === key),
  };
  require('./admin-erhverv')(r, tools);
  require('./admin-inspiration')(r, tools);
  require('./admin-om-os')(r, tools);

  // ---------- Forespørgsler ----------
  // Teamets vej gennem en forespørgsel: Modtaget → »Send tilbud« → »Kunden har sagt ja – bekræft booking« → Afsluttet.
  // Siden afgør aldrig selv, om noget kan bookes: det gør teamet her – og først ved bekræftelsen tjekkes lageret.
  const inquiryFormat = require('../format');

  r.get('/forespoergsler', (req, res) => {
    const status = oneOf(inquiries.STATUSES, req.query.status);
    res.render('admin/inquiries', { pageTitle: 'Forespørgsler', list: inquiries.listInquiries(db(req), { status }), status });
  });

  // Siden om én forespørgsel. Ved en fejl vises den igen med det, teamet skrev (values), og fejlene ved felterne (errors).
  // conflicts er det, der ser optaget ud: gives de ikke med, slås de op, så længe forespørgslen ikke er bekræftet.
  function inquiryPage(req, res, inq, { status = 200, error = '', errors = {}, conflicts = null, values = {} } = {}) {
    const d = db(req);
    const open = inquiries.OFFER_STATUSES.includes(inq.status);
    const busy = conflicts || (open ? inquiries.conflictsFor(d, inq) : []);
    const busyIds = new Set(busy.map((c) => c.productId));
    const summary = inquiries.summaryFromInquiry(inq, { settings: res.locals.settings });
    const hasRental = inq.items.some((i) => i.kind !== 'agreement');
    res.status(status).render('admin/inquiry', {
      pageTitle: `Forespørgsel ${inq.ref}`,
      inq, error, errors, values, conflicts: busy,
      // Linjer, hvor noget af indholdet ser optaget ud i perioden
      busyLines: new Set(inq.items.filter((i) => i.components.some((c) => busyIds.has(c.product_id))).map((i) => i.id)),
      quote: summary.totals.quote,
      hasPriced: summary.totals.hasPriced,
      hasRental,
      hasDates: inquiries.hasDates(inq),
      onlyAgreement: inquiries.isOnlyAgreement(inq),
      // Bekræftelse kræver datoer, når der er varer, som skal reserveres
      needsDates: !inquiries.hasDates(inq) && inquiries.hasComponents(inq),
      can: {
        offer: open,
        confirm: open,
        period: inquiries.PERIOD_STATUSES.includes(inq.status) && hasRental,
        finish: inq.status === 'bekraeftet',
        cancel: open || inq.status === 'bekraeftet',
        reopen: inq.status === 'annulleret' ? 'modtaget' : inq.status === 'afsluttet' ? 'bekraeftet' : '',
      },
    });
  }

  r.get('/forespoergsler/:id', (req, res, next) => {
    const inq = inquiries.getInquiry(db(req), req.params.id);
    if (!inq) return next();
    inquiryPage(req, res, inq);
  });

  // Priserne og beskeden i et tilbud eller en bekræftelse. Feltnavne: delivery_price, setup_price, takedown_price, final_total
  // (hele kroner; tomt felt = intet beløb) og customer_note. Et felt, formularen ikke har med, røres ikke (undefined).
  const PRICE_FIELDS = [['delivery_price', 'deliveryPrice'], ['setup_price', 'setupPrice'], ['takedown_price', 'takedownPrice'], ['final_total', 'finalTotal']];
  function offerFields(body) {
    const errors = {};
    const values = {};
    const data = {};
    for (const [field, key] of PRICE_FIELDS) {
      if (body[field] === undefined) continue;
      const raw = String(last(body[field]) ?? '').replace(/\s/g, '').replace(/kr\.?$/i, '');
      values[field] = String(last(body[field]) ?? '').trim().slice(0, 20);
      if (!raw) data[key] = null;
      else if (/^\d{1,7}$/.test(raw)) data[key] = Number(raw);
      else if (/^\d{1,3}(\.\d{3}){1,2}$/.test(raw)) data[key] = Number(raw.replace(/\./g, '')); // 1.300 skrevet med tusindtalspunktum
      else errors[field] = 'Skriv beløbet i hele kroner, fx 250.';
    }
    if (body.customer_note !== undefined) {
      data.customerNote = str(last(body.customer_note), 3000);
      values.customer_note = data.customerNote;
    }
    return { errors, values, data };
  }

  // »Send tilbud«: gemmer priserne og beskeden, sætter status til »Tilbud sendt«, sender tilbudsmailen og skriver en linje
  // i historikken. Kan sendes igen. Felter: delivery_price, setup_price, takedown_price, final_total, customer_note.
  r.post('/forespoergsler/:id/tilbud', verifyCsrf, async (req, res, next) => {
    try {
      const d = db(req);
      const inq = inquiries.getInquiry(d, req.params.id);
      if (!inq) return next();
      const { errors, values, data } = offerFields(req.body);
      if (Object.keys(errors).length) {
        return inquiryPage(req, res, inq, { status: 422, error: 'Tilbuddet blev ikke sendt. Ret felterne, og prøv igen.', errors, values });
      }
      const result = inquiries.saveOffer(d, inq.id, data);
      if (!result.ok) {
        return inquiryPage(req, res, inq, { status: result.errors ? 422 : 409, error: result.error, errors: result.errors || {}, values });
      }
      const offer = result.inquiry;
      const again = result.previous === 'tilbud' ? ' igen' : '';
      const total = offer.final_total != null ? ` Samlet pris: ${inquiryFormat.kr(offer.final_total)}` : ''; // »kr.« slutter selv sætningen
      const sent = await req.app.locals.mailer.inquiryOffer(offer);
      if (sent) {
        inquiries.addLog(d, offer.id, `Tilbud sendt${again} til ${offer.email}.${total}`);
        req.flash('success', `Tilbuddet er sendt${again} til ${offer.email}. Status er »Tilbud sendt«.`);
      } else {
        inquiries.addLog(d, offer.id, `Tilbud gemt${again} – mailen blev ikke sendt.${total}`);
        req.flash('error', `Tilbuddet er gemt, og status er »Tilbud sendt« – men mailen blev ikke sendt${res.locals.testMode ? ' (testtilstand)' : ''}. Kontakt kunden direkte.`);
      }
      res.redirect(`/admin/forespoergsler/${offer.id}`);
    } catch (err) {
      next(err);
    }
  });

  // Statusskift: »Kunden har sagt ja – bekræft booking« (status=bekraeftet), afslut (afsluttet), annullér (annulleret) og genåbn.
  // Felter: status, note (til historikken) – og ved bekræftelse også priserne og beskeden som i tilbuddet, hvis de er med.
  // Bekræftelsen tjekker lageret og sender bekræftelsesmailen, medmindre send_mail=0.
  r.post('/forespoergsler/:id/status', verifyCsrf, async (req, res, next) => {
    try {
      const d = db(req);
      const status = typeof req.body.status === 'string' ? req.body.status : '';
      const again = (code, opts) => {
        const inq = inquiries.getInquiry(d, req.params.id);
        if (!inq) return next();
        return inquiryPage(req, res, inq, { status: code, ...opts });
      };
      // Et tilbud har sin egen formular, så mailen altid kommer med.
      if (status === 'tilbud') return again(409, { error: 'Et tilbud sendes med knappen »Send tilbud«.' });
      const { errors, values, data } = offerFields(req.body);
      if (Object.keys(errors).length) return again(422, { error: 'Status blev ikke ændret. Ret felterne, og prøv igen.', errors, values });

      // En ukendt status afvises af changeStatus selv. Alt, der afvises, svarer 409 – og intet er ændret.
      // Ved en bekræftelse skrives linjen i historikken her, så den også siger, om kunden fik en mail.
      const note = str(last(req.body.note), 500);
      const confirming = status === 'bekraeftet';
      const result = inquiries.changeStatus(d, req.params.id, status, { note, ...data, log: !confirming });
      if (!result.ok) return again(409, { error: result.error, conflicts: result.conflicts || null, values });
      const booking = result.inquiry;
      let type = 'success';
      let msg = `Status er ændret til ${inquiries.STATUSES[status]}.`;
      // Bekræftelsesmailen sendes, når bookingen bliver bekræftet (ikke når en afsluttet booking åbnes igen).
      const confirmedNow = confirming && !RESERVING_STATUSES.includes(result.previous);
      if (confirmedNow) {
        let line = 'Kunden har sagt ja. Der er ikke sendt en bekræftelse på mail.';
        msg = 'Bookingen er bekræftet. Der er ikke sendt en mail til kunden.';
        if (last(req.body.send_mail) !== '0') {
          const sent = await req.app.locals.mailer.inquiryConfirmed(booking);
          if (sent) {
            line = `Kunden har sagt ja. Bekræftelse sendt til ${booking.email}.`;
            msg = `Bookingen er bekræftet, og bekræftelsen er sendt til ${booking.email}.`;
          } else {
            line = 'Kunden har sagt ja. Bekræftelsen blev ikke sendt på mail.';
            type = 'error';
            msg = `Bookingen er bekræftet – men mailen blev ikke sendt${res.locals.testMode ? ' (testtilstand)' : ''}. Kontakt kunden direkte.`;
          }
        }
        inquiries.addLog(d, booking.id, [note, line].filter(Boolean).join(' '));
      } else if (confirming && (result.previous !== status || note)) {
        inquiries.addLog(d, booking.id, note); // en afsluttet booking er åbnet igen
      }
      req.flash(type, msg);
      res.redirect(`/admin/forespoergsler/${booking.id}`);
    } catch (err) {
      next(err);
    }
  });

  // »Sæt/ret lejeperiode« (status modtaget, tilbud og bekræftet). Felter: start_date og end_date (ÅÅÅÅ-MM-DD).
  // Det eneste krav er, at sidste dag ikke ligger før første dag – teamet må fravige hjemmesidens frister.
  r.post('/forespoergsler/:id/periode', verifyCsrf, (req, res, next) => {
    const d = db(req);
    const values = { start_date: str(last(req.body.start_date), 10), end_date: str(last(req.body.end_date), 10) };
    const result = inquiries.setPeriod(d, req.params.id, { start: values.start_date, end: values.end_date });
    if (!result.ok) {
      const inq = inquiries.getInquiry(d, req.params.id);
      if (!inq) return next();
      return inquiryPage(req, res, inq, {
        status: result.conflicts ? 409 : 422, error: result.error, errors: result.errors || {}, conflicts: result.conflicts || null, values,
      });
    }
    const { inquiry: inq, recalculated, untouched } = result;
    // Beskeden ligger i cookien til næste side – så den holdes kort, også når der er mange linjer.
    const names = (list, label) => {
      const shown = list.slice(0, 4).map(label).join(', ');
      return list.length > 4 ? `${shown} og ${list.length - 4} til` : shown;
    };
    let msg = `Lejeperioden er ${result.previous.days ? 'rettet' : 'sat'} til ${inquiryFormat.period(inq.start_date, inq.end_date)} (${inquiryFormat.plural(inq.days, 'dag', 'dage')}).`;
    if (recalculated.length) msg += ` Prisen er genberegnet for: ${names(recalculated, (l) => l.name)}.`;
    if (untouched.length) msg += ` Ikke ændret: ${names(untouched, (l) => `${l.name} (${l.reason})`)}.`;
    if (inq.final_total != null && inq.subtotal !== result.previous.subtotal) msg += ' Lejen har ændret sig – tjek den samlede pris i tilbuddet.';
    req.flash('success', msg.slice(0, 700));
    res.redirect(`/admin/forespoergsler/${inq.id}`);
  });

  r.post('/forespoergsler/:id/note', verifyCsrf, (req, res) => {
    db(req).run("UPDATE inquiries SET internal_note = :note, updated_at = datetime('now') WHERE id = :id", { note: str(req.body.internal_note, 5000), id: Number(req.params.id) });
    req.flash('success', 'Noten er gemt.');
    res.redirect(`/admin/forespoergsler/${req.params.id}`);
  });

  // ---------- Reservationer og ledighed ----------
  // Bekræftede og afsluttede bookinger reserverer pynten i deres periode. En aftale uden lejeperiode (fx en ren sæsonaftale)
  // reserverer intet, men vises for sig, så teamet kan se den.
  r.get('/reservationer', (req, res) => {
    const from = parseDate(req.query.fra) ? req.query.fra : today();
    let to = parseDate(req.query.til) ? req.query.til : addDays(from, 30);
    if (to < from) to = from;
    if (to > addDays(from, 366)) to = addDays(from, 366);
    const reserved = peakReserved(db(req), from, to);
    const products = catalog.listProducts(db(req), { includeInactive: true }).map((p) => ({
      ...p, reserved: reserved.get(p.id) || 0, free: Math.max(0, p.quantity - (reserved.get(p.id) || 0)),
    }));
    const { dated, undated } = inquiries.listBookings(db(req), { from, to });
    res.render('admin/reservations', { pageTitle: 'Reservationer', from, to, products, bookings: dated, undated });
  });

  // ---------- Produkter ----------
  r.get('/produkter', (req, res) => {
    res.render('admin/products', { pageTitle: 'Produkter', products: catalog.listProducts(db(req), { includeInactive: true }) });
  });

  const emptyProduct = () => ({
    id: 0, name: '', slug: '', summary: '', description: '', placement: 'udendoers', price: 0, included_days: 14, extra_day_price: 0,
    deposit: 0, dimensions: '', includes: '', needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 1,
    featured: 0, active: 1, sort: 0, weatherproof: 0, clearance: '', keywords: '', images: [], occasions: [],
  });

  r.get('/produkter/ny', (req, res) => {
    res.render('admin/product-form', { pageTitle: 'Nyt produkt', product: emptyProduct(), occasions: catalog.listOccasions(db(req), { activeOnly: false }), errors: {} });
  });

  r.get('/produkter/:id', (req, res, next) => {
    const product = catalog.getProduct(db(req), { id: req.params.id, includeInactive: true });
    if (!product) return next();
    res.render('admin/product-form', { pageTitle: product.name, product, occasions: catalog.listOccasions(db(req), { activeOnly: false }), errors: {} });
  });

  // Pris 0 betyder »Pris efter aftale«, og 0 dage betyder »Lejeperiode efter aftale«.
  // Et tomt felt er 0 for en ny vare; på en eksisterende beholdes den gemte værdi, så den ikke nulstilles ved en fejl.
  const priceFields = (body, existing) => ({
    price: int(body.price, { fallback: existing ? existing.price : 0 }),
    included_days: int(body.included_days, { min: 0, max: 365, fallback: existing ? existing.included_days : 0 }),
  });

  function productFromBody(body, existing) {
    return {
      name: str(body.name, 120), summary: str(body.summary, 300), description: str(body.description),
      placement: oneOf(catalog.PLACEMENTS, body.placement, 'udendoers'),
      ...priceFields(body, existing), keywords: str(body.keywords, 500),
      extra_day_price: int(body.extra_day_price), deposit: int(body.deposit),
      dimensions: str(body.dimensions, 300), includes: str(body.includes, 2000),
      needs_power: bool(body.needs_power), power_note: str(body.power_note, 300),
      setup: oneOf(catalog.SETUP_OPTIONS, body.setup, 'ingen'), setup_note: str(body.setup_note, 500),
      quantity: int(body.quantity, { min: 0, max: 10000, fallback: 1 }),
      featured: bool(body.featured), active: bool(body.active), sort: int(body.sort, { min: -1000, max: 10000 }),
      weatherproof: bool(body.weatherproof), clearance: str(body.clearance, 300),
    };
  }

  r.post(['/produkter/ny', '/produkter/:id'], upload({ images: 12 }), (req, res, next) => {
    const d = db(req);
    const id = Number(req.params.id || 0);
    const existing = id ? d.get('SELECT * FROM products WHERE id = :id', { id }) : null;
    if (id && !existing) return next();
    const data = productFromBody(req.body, existing);
    // Kun anledninger, der findes – en ukendt værdi må ikke vælte gemningen.
    const knownOccasions = new Set(d.all('SELECT id FROM occasions').map((o) => o.id));
    const occasionIds = asArray(req.body.occasions).map(Number).filter((oid) => knownOccasions.has(oid));
    if (!data.name) {
      const errors = discardUploads(req, { name: 'Produktet skal have et navn.' });
      const product = { ...emptyProduct(), ...data, id, images: id ? catalog.getProduct(d, { id, includeInactive: true }).images : [], occasions: occasionIds.map((oid) => ({ id: oid })) };
      return res.status(422).render('admin/product-form', { pageTitle: 'Produkt', product, occasions: catalog.listOccasions(d, { activeOnly: false }), errors });
    }
    data.slug = uniqueSlug(d, 'products', str(req.body.slug) || data.name, id);
    const productId = d.tx(() => {
      let pid = id;
      if (pid) {
        d.run(`UPDATE products SET ${Object.keys(data).map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`, { ...data, id: pid });
      } else {
        const cols = Object.keys(data);
        pid = Number(d.run(`INSERT INTO products (${cols.join(',')}) VALUES (${cols.map((k) => `:${k}`).join(',')})`, data).lastInsertRowid);
      }
      d.run('DELETE FROM product_occasions WHERE product_id = :pid', { pid });
      for (const oid of occasionIds) d.run('INSERT OR IGNORE INTO product_occasions (product_id, occasion_id) VALUES (:pid, :oid)', { pid, oid });
      // Billedtekster, rækkefølge og inspirationsmærke for eksisterende billeder.
      for (const img of d.all('SELECT id, url FROM product_images WHERE product_id = :pid', { pid })) {
        if (req.body[`alt_${img.id}`] !== undefined) {
          d.run('UPDATE product_images SET alt = :alt, sort = :sort WHERE id = :id', { alt: str(req.body[`alt_${img.id}`], 200), sort: int(req.body[`sort_${img.id}`], { min: -100, max: 1000 }), id: img.id });
          if (!isSeedImage(img.url)) catalog.setInspiration(d, img.url, bool(req.body[`insp_${img.id}`]));
        }
      }
      const maxSort = d.get('SELECT COALESCE(MAX(sort), 0) AS m FROM product_images WHERE product_id = :pid', { pid }).m;
      filesFor(req, 'images').forEach((f, i) => {
        d.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:pid, :url, :alt, :sort)', { pid, url: fileUrl(f), alt: data.name, sort: maxSort + i + 1 });
        // »Mærk som inspiration« gælder de billeder, der uploades nu.
        if (bool(req.body.images_inspiration)) catalog.markInspiration(d, fileUrl(f));
      });
      return pid;
    });
    req.flash('success', id ? 'Produktet er gemt.' : 'Produktet er oprettet.');
    res.redirect(`/admin/produkter/${productId}`);
  });

  r.post('/produkter/:id/billeder/:imageId/slet', verifyCsrf, (req, res) => {
    const img = db(req).get('SELECT * FROM product_images WHERE id = :id AND product_id = :pid', { id: Number(req.params.imageId), pid: Number(req.params.id) });
    if (img) {
      db(req).run('DELETE FROM product_images WHERE id = :id', { id: img.id });
      forgetImage(req, img.url);
      req.flash('success', 'Billedet er slettet.');
    }
    res.redirect(`/admin/produkter/${req.params.id}#billeder`);
  });

  r.post('/produkter/:id/slet', verifyCsrf, (req, res) => {
    const d = db(req);
    const id = Number(req.params.id);
    const used = d.get('SELECT COUNT(*) AS n FROM inquiry_items WHERE components LIKE :pat', { pat: `%"product_id":${id},%` }).n;
    if (used) {
      d.run('UPDATE products SET active = 0 WHERE id = :id', { id });
      req.flash('success', 'Produktet indgår i tidligere forespørgsler, så det er skjult i stedet for slettet.');
      return res.redirect(`/admin/produkter/${id}`);
    }
    const imgs = d.all('SELECT url FROM product_images WHERE product_id = :id', { id });
    d.run('DELETE FROM products WHERE id = :id', { id });
    imgs.forEach((i) => forgetImage(req, i.url));
    req.flash('success', 'Produktet er slettet.');
    res.redirect('/admin/produkter');
  });

  // ---------- Opsætninger ----------
  r.get('/pakker', (req, res) => {
    res.render('admin/packages', { pageTitle: 'Opsætninger', packages: catalog.listPackages(db(req), { includeInactive: true }) });
  });

  const emptyPackage = () => ({
    id: 0, name: '', slug: '', summary: '', description: '', price: 0, included_days: 14, extra_day_price: 0, deposit: 0, image_url: '', image_alt: '',
    occasion_id: null, featured: 0, active: 1, sort: 0, situation: '', space_needed: '', power_needed: '', setup_time: '', not_included: '',
    keywords: '', tables: 0, items: [],
  });

  // Tilvalg og anledninger læses direkte fra tabellerne, så et tilvalg på et skjult produkt også vises –
  // ellers ville det forsvinde, næste gang opsætningen gemmes.
  const storedAddons = (d, id) => d.all(
    'SELECT product_id, label, quantity, adds_tables, max_count FROM package_addons WHERE package_id = :id ORDER BY sort, product_id', { id },
  );
  const storedOccasionIds = (d, id) => d.all('SELECT occasion_id FROM package_occasions WHERE package_id = :id', { id }).map((o) => o.occasion_id);

  function packageForm(req, res, pkg, { errors = {}, addons, occasionIds, imageInspiration } = {}) {
    const d = db(req);
    res.render('admin/package-form', {
      pageTitle: pkg.id ? pkg.name : 'Ny opsætning', pkg, errors,
      products: catalog.listProducts(d, { includeInactive: true }),
      occasions: catalog.listOccasions(d, { activeOnly: false }),
      addons: new Map((addons || storedAddons(d, pkg.id)).map((a) => [a.product_id, a])),
      occasionIds: new Set(occasionIds || [...storedOccasionIds(d, pkg.id), pkg.occasion_id]),
      seedImage: isSeedImage(pkg.image_url),
      imageInspiration: imageInspiration ?? (!isSeedImage(pkg.image_url) && catalog.isInspiration(d, pkg.image_url)),
    });
  }

  r.get('/pakker/ny', (req, res) => packageForm(req, res, emptyPackage()));
  r.get('/pakker/:id', (req, res, next) => {
    const pkg = catalog.getPackage(db(req), { id: req.params.id, includeInactive: true });
    if (!pkg) return next();
    packageForm(req, res, pkg);
  });

  // Anledningerne fra formularen: de afkrydsede plus den primære, som altid også skal stå i package_occasions.
  // Ukendte anledninger springes over. Er ingen valgt som primær, bliver den første afkrydsede det
  // (laveste rækkefølge, derefter navn) – samme regel, som når en primær anledning slettes.
  function packageOccasions(d, body) {
    const known = d.all('SELECT id FROM occasions ORDER BY sort, name, id').map((o) => o.id);
    const wanted = new Set(asArray(body.occasions).map(Number));
    const chosen = Number(last(body.occasion_id));
    const primary = known.includes(chosen) ? chosen : known.find((oid) => wanted.has(oid)) || null;
    return { primary, ids: known.filter((oid) => wanted.has(oid) || oid === primary) };
  }

  // Tilvalg: flueben, tekst og de tre tal for hvert produkt – alle tre gemmes, hver gang opsætningen gemmes.
  // Tilvalg, der allerede findes, beholder deres rækkefølge; nye lægges sidst.
  function packageAddons(d, body, packageId) {
    const order = storedAddons(d, packageId).map((a) => a.product_id);
    const place = (productId) => (order.includes(productId) ? order.indexOf(productId) : order.length);
    return d.all('SELECT id FROM products ORDER BY sort, name, id')
      .filter((p) => body[`addon_${p.id}`] === '1')
      .map((p) => ({
        product_id: p.id, label: str(body[`addon_label_${p.id}`], 120),
        quantity: int(body[`addon_qty_${p.id}`], { min: 1, max: 100, fallback: 1 }), // stk. af produktet pr. valg
        adds_tables: int(body[`addon_tables_${p.id}`], { min: 0, max: 40, fallback: 0 }), // ekstra borde pr. valg
        max_count: int(body[`addon_max_${p.id}`], { min: 1, max: 40, fallback: 1 }), // 1 = afkrydsning, >1 = antal-vælger
      }))
      .sort((a, b) => place(a.product_id) - place(b.product_id))
      .map((a, sort) => ({ ...a, sort }));
  }

  r.post(['/pakker/ny', '/pakker/:id'], upload({ image: 1 }), (req, res, next) => {
    const d = db(req);
    const id = Number(req.params.id || 0);
    const existing = id ? d.get('SELECT * FROM packages WHERE id = :id', { id }) : null;
    if (id && !existing) return next();
    const occasions = packageOccasions(d, req.body);
    const data = {
      name: str(req.body.name, 120), summary: str(req.body.summary, 300), description: str(req.body.description),
      ...priceFields(req.body, existing),
      extra_day_price: int(req.body.extra_day_price), deposit: int(req.body.deposit),
      occasion_id: occasions.primary,
      featured: bool(req.body.featured), active: bool(req.body.active), sort: int(req.body.sort, { min: -1000, max: 10000 }),
      situation: str(req.body.situation, 200), space_needed: str(req.body.space_needed, 400), power_needed: str(req.body.power_needed, 300),
      setup_time: str(req.body.setup_time, 300), not_included: str(req.body.not_included, 400),
      tables: int(req.body.tables, { min: 0, max: 200 }), keywords: str(req.body.keywords, 500), image_alt: str(req.body.image_alt, 300),
    };
    const addons = packageAddons(d, req.body, id);
    const items = d.all('SELECT id FROM products')
      .map((p) => ({ product_id: p.id, quantity: int(req.body[`qty_${p.id}`], { min: 0, max: 100 }) }))
      .filter((i) => i.quantity > 0);
    const errors = {};
    if (!data.name) errors.name = 'Opsætningen skal have et navn.';
    if (!items.length) errors.items = 'Vælg mindst ét produkt til opsætningen.';
    if (Object.keys(errors).length) {
      discardUploads(req, errors);
      const all = catalog.listProducts(d, { includeInactive: true });
      const pkg = {
        ...emptyPackage(), ...existing, ...data, id,
        items: items.map((i) => ({ ...all.find((p) => p.id === i.product_id), quantity: i.quantity })),
      };
      res.status(422);
      return packageForm(req, res, pkg, { errors, addons, occasionIds: occasions.ids, imageInspiration: !!bool(req.body.image_inspiration) });
    }
    data.slug = uniqueSlug(d, 'packages', str(req.body.slug) || data.name, id);
    const newImage = filesFor(req, 'image')[0];
    data.image_url = newImage ? fileUrl(newImage) : req.body.remove_image === '1' ? '' : existing?.image_url || '';
    const replaced = existing && existing.image_url !== data.image_url ? existing.image_url : '';
    const pkgId = d.tx(() => {
      let pid = id;
      if (pid) d.run(`UPDATE packages SET ${Object.keys(data).map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`, { ...data, id: pid });
      else {
        const cols = Object.keys(data);
        pid = Number(d.run(`INSERT INTO packages (${cols.join(',')}) VALUES (${cols.map((k) => `:${k}`).join(',')})`, data).lastInsertRowid);
      }
      d.run('DELETE FROM package_items WHERE package_id = :pid', { pid });
      for (const i of items) d.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:pid, :product_id, :quantity)', { pid, ...i });
      d.run('DELETE FROM package_addons WHERE package_id = :pid', { pid });
      for (const a of addons) {
        d.run(`INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
               VALUES (:pid, :product_id, :label, :sort, :quantity, :adds_tables, :max_count)`, { pid, ...a });
      }
      d.run('DELETE FROM package_occasions WHERE package_id = :pid', { pid });
      for (const oid of occasions.ids) d.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:pid, :oid)', { pid, oid });
      // Inspirationsmærket følger billedet: det gamle billedes mærke ryddes væk, og fluebenet gælder det billede, der står nu.
      if (replaced) catalog.unmarkInspiration(d, replaced);
      if (data.image_url && !isSeedImage(data.image_url)) catalog.setInspiration(d, data.image_url, bool(req.body.image_inspiration));
      return pid;
    });
    if (replaced) removeUpload(req, replaced);
    req.flash('success', id ? 'Opsætningen er gemt.' : 'Opsætningen er oprettet.');
    res.redirect(`/admin/pakker/${pkgId}`);
  });

  r.post('/pakker/:id/slet', verifyCsrf, (req, res) => {
    const pkg = db(req).get('SELECT * FROM packages WHERE id = :id', { id: Number(req.params.id) });
    if (pkg) {
      // Guides, der peger på opsætningen, står bagefter uden – det siges, så de kan få en ny under Inspiration.
      const guides = db(req).all('SELECT title FROM guides WHERE package_id = :id ORDER BY sort, id', { id: pkg.id }).map((g) => `»${g.title}«`);
      db(req).run('DELETE FROM packages WHERE id = :id', { id: pkg.id });
      forgetImage(req, pkg.image_url);
      const guideNote = guides.length
        ? ` ${guides.length === 1 ? 'Guiden' : 'Guiderne'} ${guides.join(' og ')} var knyttet til den og står nu uden opsætning – vælg en ny under Inspiration.`
        : '';
      req.flash('success', `Opsætningen er slettet. Tidligere forespørgsler med den er ikke berørt.${guideNote}`);
    }
    res.redirect('/admin/pakker');
  });

  // ---------- Anledninger og forside ----------
  const clearSetting = (d, key) => d.run('DELETE FROM settings WHERE key = :key', { key });
  // Forsidens store billede er enten standardtegningen eller et billede, der er uploadet her.
  const ownHero = (url) => !!url && url !== SETTING_DEFAULTS.hero_image;

  function frontpageForm(req, res, { errors = {}, values = {} } = {}) {
    const d = db(req);
    const { hero_image: image, hero_image_alt: alt } = res.locals.settings;
    // Ved en fejl vises de valg, der blev sendt – ikke dem, der er gemt.
    const withChoices = (list, chosen) => (chosen ? list.map((p) => ({ ...p, featured: chosen.has(p.id) ? 1 : 0 })) : list);
    res.render('admin/frontpage', {
      pageTitle: 'Forside og anledninger', errors,
      occasions: catalog.listOccasions(d, { activeOnly: false }),
      groups: catalog.GROUPS,
      choice: values.choice ?? d.getSetting('frontpage_occasion', 'auto'),
      current: catalog.frontpageOccasion(d, today()),
      products: withChoices(catalog.listProducts(d, { includeInactive: true }), values.featuredProducts),
      packages: withChoices(catalog.listPackages(d, { includeInactive: true }), values.featuredPackages),
      hero: {
        image, own: ownHero(image), alt: values.alt ?? alt,
        inspiration: values.inspiration ?? (ownHero(image) && catalog.isInspiration(d, image)),
      },
    });
  }

  r.get('/forside', (req, res) => frontpageForm(req, res));

  r.post('/forside', upload({ hero_image: 1 }), (req, res) => {
    const d = db(req);
    const choice = str(req.body.frontpage_occasion) || 'auto';
    const fp = new Set(asArray(req.body.featured_products).map(Number));
    const fk = new Set(asArray(req.body.featured_packages).map(Number));

    // Forsidens store billede: nyt upload, tilbage til standardbilledet eller uændret.
    // Sendes felterne ikke med (fx når kun sæsonen gemmes), røres billedet og beskrivelsen ikke.
    const oldImage = res.locals.settings.hero_image;
    const file = filesFor(req, 'hero_image')[0];
    const reset = !file && req.body.remove_hero_image === '1';
    const image = file ? fileUrl(file) : reset ? SETTING_DEFAULTS.hero_image : oldImage;
    const describes = !!file || req.body.hero_image_alt !== undefined;
    const alt = str(req.body.hero_image_alt, 300);
    const errors = {};
    // Et uploadet billede skal have sin egen beskrivelse – standardbeskrivelsen hører til tegningen.
    if (ownHero(image) && describes) {
      if (!alt) errors.hero_image_alt = 'Beskriv kort, hvad billedet viser.';
      else if (alt === SETTING_DEFAULTS.hero_image_alt) errors.hero_image_alt = 'Beskrivelsen hører til standardbilledet. Skriv, hvad dit eget billede viser.';
    }
    if (Object.keys(errors).length) {
      discardUploads(req, errors);
      res.status(422);
      return frontpageForm(req, res, {
        errors, values: { choice, featuredProducts: fp, featuredPackages: fk, alt, inspiration: !!bool(req.body.hero_image_inspiration) },
      });
    }
    d.tx(() => {
      d.setSetting('frontpage_occasion', choice === 'auto' || d.get('SELECT id FROM occasions WHERE id = :id', { id: Number(choice) }) ? choice : 'auto');
      for (const p of d.all('SELECT id FROM products')) d.run('UPDATE products SET featured = :f WHERE id = :id', { f: fp.has(p.id) ? 1 : 0, id: p.id });
      for (const p of d.all('SELECT id FROM packages')) d.run('UPDATE packages SET featured = :f WHERE id = :id', { f: fk.has(p.id) ? 1 : 0, id: p.id });
      if (reset) {
        // Uden gemte værdier gælder standardbilledet og dets beskrivelse igen.
        clearSetting(d, 'hero_image');
        clearSetting(d, 'hero_image_alt');
      } else {
        if (file) d.setSetting('hero_image', image);
        if (describes) {
          // Til standardbilledet gemmes kun en beskrivelse, der er rettet; et tomt felt giver standardbeskrivelsen igen.
          if (ownHero(image) || (alt && alt !== SETTING_DEFAULTS.hero_image_alt)) d.setSetting('hero_image_alt', alt);
          else clearSetting(d, 'hero_image_alt');
        }
      }
      // Inspirationsmærket følger billedet.
      if (image !== oldImage) catalog.unmarkInspiration(d, oldImage);
      if (ownHero(image) && describes) catalog.setInspiration(d, image, bool(req.body.hero_image_inspiration));
    });
    if (image !== oldImage) removeUpload(req, oldImage);
    req.flash('success', 'Forsiden er opdateret.');
    res.redirect('/admin/forside');
  });

  const emptyOccasion = () => ({
    id: 0, name: '', slug: '', intro: '', hero_heading: '', hero_text: '', hero_image: '', card_image: '', button_label: '',
    season_start: '', season_end: '', group_slug: '', sort: 0, active: 1,
  });

  // Anledningens to billeder. Hvert kan mærkes som inspiration med sit eget flueben (<felt>_inspiration).
  const OCCASION_IMAGES = ['hero_image', 'card_image'];

  // `marks` er fluebenene, som formularen sendte dem (ved en fejl); ellers vises det, der er gemt for billederne.
  function occasionForm(req, res, occ, errors = {}, marks = null) {
    const saved = (url) => !isSeedImage(url) && catalog.isInspiration(db(req), url);
    res.render('admin/occasion-form', {
      pageTitle: occ.id ? occ.name || 'Anledning' : 'Ny anledning', occ, errors, groups: catalog.GROUPS,
      inspiration: marks || Object.fromEntries(OCCASION_IMAGES.map((field) => [field, saved(occ[field])])),
    });
  }

  r.get('/anledninger/ny', (req, res) => occasionForm(req, res, emptyOccasion()));
  r.get('/anledninger/:id', (req, res, next) => {
    const occ = db(req).get('SELECT * FROM occasions WHERE id = :id', { id: Number(req.params.id) });
    if (!occ) return next();
    occasionForm(req, res, occ);
  });

  r.post(['/anledninger/ny', '/anledninger/:id'], upload({ hero_image: 1, card_image: 1 }), (req, res, next) => {
    const d = db(req);
    const id = Number(req.params.id || 0);
    const existing = id ? d.get('SELECT * FROM occasions WHERE id = :id', { id }) : null;
    if (id && !existing) return next();
    const data = {
      name: str(req.body.name, 80), intro: str(req.body.intro, 600), hero_heading: str(req.body.hero_heading, 120),
      hero_text: str(req.body.hero_text, 400), button_label: str(req.body.button_label, 60),
      season_start: monthDay(req.body.season_start), season_end: monthDay(req.body.season_end),
      // En af de fem grupper – eller ingen (tom).
      group_slug: catalog.getGroup(req.body.group_slug) ? req.body.group_slug : '',
      sort: int(req.body.sort, { min: -1000, max: 10000 }), active: bool(req.body.active),
    };
    const marks = Object.fromEntries(OCCASION_IMAGES.map((field) => [field, !!bool(req.body[`${field}_inspiration`])]));
    const errors = {};
    if (!data.name) errors.name = 'Anledningen skal have et navn.';
    // Formularen har novalidate, så formatet tjekkes her: en sæson i et forkert format må ikke bare forsvinde.
    const typed = { season_start: str(req.body.season_start, 20), season_end: str(req.body.season_end, 20) };
    if (typed.season_start && !data.season_start) errors.season_start = 'Sæsonens første dag skal skrives som måned og dag med to cifre hver, fx 11-01.';
    if (typed.season_end && !data.season_end) errors.season_end = 'Sæsonens sidste dag skal skrives som måned og dag med to cifre hver, fx 12-31.';
    if (Object.keys(errors).length) {
      res.status(422);
      // Det indtastede bliver stående i felterne, så det kan rettes.
      return occasionForm(req, res, { ...emptyOccasion(), ...existing, ...data, ...typed, id }, discardUploads(req, errors), marks);
    }
    data.slug = uniqueSlug(d, 'occasions', str(req.body.slug) || data.name, id);
    for (const field of OCCASION_IMAGES) {
      const f = filesFor(req, field)[0];
      data[field] = f ? fileUrl(f) : existing?.[field] || '';
      if (f && existing) forgetImage(req, existing[field]);
      // Inspirationsmærket følger billedet. Tegningerne fra demo-indholdet er altid mærket og får ingen række.
      if (data[field] && !isSeedImage(data[field])) catalog.setInspiration(d, data[field], marks[field]);
    }
    let oid = id;
    if (oid) d.run(`UPDATE occasions SET ${Object.keys(data).map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`, { ...data, id: oid });
    else {
      const cols = Object.keys(data);
      oid = Number(d.run(`INSERT INTO occasions (${cols.join(',')}) VALUES (${cols.map((k) => `:${k}`).join(',')})`, data).lastInsertRowid);
    }
    req.flash('success', 'Anledningen er gemt.');
    res.redirect(`/admin/anledninger/${oid}`);
  });

  r.post('/anledninger/:id/slet', verifyCsrf, (req, res) => {
    const occ = db(req).get('SELECT * FROM occasions WHERE id = :id', { id: Number(req.params.id) });
    if (occ) {
      // Opsætninger med anledningen som primær får deres første tilbageværende anledning som primær – eller ingen.
      // Det sørger databasen selv for, når rækken slettes (se src/db.js).
      db(req).run('DELETE FROM occasions WHERE id = :id', { id: occ.id });
      for (const field of OCCASION_IMAGES) forgetImage(req, occ[field]);
      if (db(req).getSetting('frontpage_occasion') === String(occ.id)) db(req).setSetting('frontpage_occasion', 'auto');
      req.flash('success', 'Anledningen er slettet. Produkter og opsætninger findes stadig.');
    }
    res.redirect('/admin/forside');
  });

  // ---------- Beskeder ----------
  r.get('/beskeder', (req, res) => {
    const { CUSTOMER_TYPES, SEASONS } = require('./tilbud');
    res.render('admin/messages', { pageTitle: 'Beskeder', messages: db(req).all('SELECT * FROM messages ORDER BY handled, id DESC'), CUSTOMER_TYPES, SEASONS });
  });
  // Kundens billede af stedet fra tilbudsformularen. Billederne ligger uden for den offentlige mappe og vises kun her.
  r.get('/beskeder/:id/billede', (req, res, next) => {
    const m = db(req).get('SELECT image_file FROM messages WHERE id = :id', { id: Number(req.params.id) || 0 });
    const file = m && m.image_file ? path.join(req.app.locals.quoteImageDir, path.basename(m.image_file)) : '';
    if (!file || !fs.existsSync(file)) return next();
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(file);
  });
  r.post('/beskeder/:id', verifyCsrf, (req, res) => {
    db(req).run('UPDATE messages SET handled = :h WHERE id = :id', { h: req.body.handled === '1' ? 1 : 0, id: Number(req.params.id) });
    res.redirect('/admin/beskeder');
  });

  // ---------- Indstillinger ----------
  // Tekstfelter gemmes, som de er skrevet – også tomme. Felter med »standard« (tal og firmanavn) kan ikke stå tomme på siden:
  // et tomt felt fjerner den gemte værdi, så standarden gælder, uden at standarden skrives ind i databasen.
  const KUN_BEKRAEFTET = 'Skriv kun oplysninger, der er bekræftet. Feltet vises kun på hjemmesiden, når det er udfyldt.';
  const SETTING_SECTIONS = [
    { title: 'Firma og kontakt', fields: [
      { key: 'company_name', label: 'Firmanavn', standard: SETTING_DEFAULTS.company_name },
      { key: 'email', label: 'Mail (modtager forespørgsler)', type: 'email', hint: KUN_BEKRAEFTET },
      { key: 'sales_email', label: 'Salgsmail (vises på forsiden, ved tilbudsformularen og i bunden)', type: 'email', hint: 'Lad feltet stå tomt for ikke at vise en salgsmail.' },
      { key: 'phone', label: 'Telefon', hint: KUN_BEKRAEFTET },
      { key: 'response_time', label: 'Svartid', hint: 'Fx »inden for én hverdag«. Skriv kun en svartid, I kan holde. Feltet vises kun på hjemmesiden, når det er udfyldt.' },
      { key: 'address', label: 'Adresse' },
      { key: 'pickup_address', label: 'Afhentningsadresse' },
      { key: 'opening_hours', label: 'Tider for afhentning og aflevering', type: 'textarea', hint: KUN_BEKRAEFTET },
      { key: 'service_area', label: 'Serviceområde', hint: 'Hvor I leverer. Vises ved levering og på Praktisk info.' },
      { key: 'cvr', label: 'CVR-nummer' },
    ] },
    { title: 'Forside', intro: 'Teksterne og billederne på Om os retter du under »Om os« i menuen.', fields: [
      { key: 'frontpage_heading', label: 'Overskrift øverst på forsiden' },
      { key: 'hero_text', label: 'Tekst under overskriften: hvad I gør for kunden', type: 'textarea' },
      { key: 'tagline', label: 'Kort beskrivelse (vises i bunden af siden)' },
    ] },
    { title: 'Priser', fields: [
      { key: 'prices_approved', label: 'Priserne er godkendt', type: 'checkbox',
        hint: 'Sæt først flueben, når alle priser, lejeperioder og depositum er gennemgået. Indtil da mærkes alle beløb som eksempelpriser.' },
    ] },
    { title: 'Praktisk info', fields: [
      { key: 'payment_note', label: 'Om betaling', type: 'textarea' },
      { key: 'deposit_note', label: 'Om depositum', type: 'textarea' },
      { key: 'delivery_note', label: 'Om levering (vises ved prisen)', type: 'textarea' },
      { key: 'setup_note', label: 'Om opsætning og nedtagning (vises ved prisen)', type: 'textarea' },
      { key: 'date_change_note', label: 'Om ændring af dato', type: 'textarea' },
      { key: 'return_note', label: 'Om returnering', type: 'textarea' },
    ] },
    { title: 'Sæsonaftale – regneeksempel', intro: 'Tallene bruges i sammenligningen på erhvervssiden. De er et regneeksempel og ikke en fast pris.', fields: [
      { key: 'agreement_price', label: 'Pris pr. måned (kr.)', type: 'number', min: 1, max: 1000000, standard: SETTING_DEFAULTS.agreement_price },
      { key: 'agreement_areas', label: 'Antal områder', type: 'number', min: 1, max: 20, standard: SETTING_DEFAULTS.agreement_areas },
      { key: 'agreement_shifts', label: 'Årlige skift', type: 'number', min: 1, max: 12, standard: SETTING_DEFAULTS.agreement_shifts },
    ] },
    { title: 'Lejeperiode', fields: [
      { key: 'min_lead_days', label: 'Tidligste start: antal dage fra i dag', type: 'number', min: 0, max: 60, standard: SETTING_DEFAULTS.min_lead_days },
      { key: 'max_days', label: 'Længste lejeperiode i dage', type: 'number', min: 1, max: 365, standard: SETTING_DEFAULTS.max_days },
    ] },
  ];
  const SETTING_FIELDS = SETTING_SECTIONS.flatMap((section) => section.fields);

  r.get('/indstillinger', (req, res) => {
    const standards = Object.fromEntries(SETTING_FIELDS.filter((f) => f.standard).map((f) => [f.key, f.standard]));
    res.render('admin/settings', { pageTitle: 'Indstillinger', sections: SETTING_SECTIONS, values: { ...standards, ...res.locals.settings } });
  });

  // Værdien, der skal gemmes for et felt – eller null, når den gemte værdi skal fjernes, så standarden gælder.
  function settingValue(field, raw) {
    if (field.type === 'checkbox') return bool(last(raw)) ? '1' : '0';
    if (field.type === 'number') {
      // Tomt felt, tekst eller et tal under det mindste giver standarden; for store tal sættes ned til det højeste.
      const n = int(last(raw), { min: -1e9, max: field.max, fallback: null });
      return n === null || n < field.min ? null : String(n);
    }
    const text = str(last(raw), field.type === 'textarea' ? 3000 : 1000);
    return !text && field.standard ? null : text;
  }

  r.post('/indstillinger', verifyCsrf, (req, res) => {
    const d = db(req);
    d.tx(() => {
      for (const field of SETTING_FIELDS) {
        // Et felt, der ikke er sendt med, røres ikke.
        if (req.body[field.key] === undefined) continue;
        const value = settingValue(field, req.body[field.key]);
        if (value === null) clearSetting(d, field.key);
        else d.setSetting(field.key, value);
      }
    });
    req.flash('success', 'Indstillingerne er gemt.');
    res.redirect('/admin/indstillinger');
  });

  return r;
};
