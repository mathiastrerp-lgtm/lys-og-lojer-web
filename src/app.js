'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const cookieSession = require('cookie-session');

const { openDb } = require('./db');
const { seedIfEmpty } = require('./seed');
const format = require('./format');
const catalog = require('./catalog');
const { cartCount } = require('./cart');
const { createTransport, createMailer, siteSettings } = require('./mail');
const { STATUSES } = require('./inquiries');

const ROOT = path.join(__dirname, '..');

function createApp(options = {}) {
  const dataDir = options.dataDir || process.env.DATA_DIR || path.join(ROOT, 'data');
  const db = options.db || openDb(options.dbPath || path.join(dataDir, 'lys-og-lojer.db'));
  if (options.seed !== false) seedIfEmpty(db);

  const helpers = { ...format, STATUSES, PLACEMENTS: catalog.PLACEMENTS, SETUP_OPTIONS: catalog.SETUP_OPTIONS };
  const transport = options.transport || createTransport({ outboxDir: path.join(dataDir, 'outbox') });
  // testMode: true|false tvinger testtilstanden (til tests); ellers afgør mailopsætningen den (se src/mail.js).
  const mailer = createMailer({ transport, db, helpers, testMode: options.testMode });
  const uploadDir = path.join(dataDir, 'uploads');

  let secret = options.sessionSecret || process.env.SESSION_SECRET;
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    if (process.env.NODE_ENV === 'production') console.warn('[advarsel] SESSION_SECRET er ikke sat – kunder mister deres forespørgsel ved genstart.');
  }

  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.locals.db = db;
  app.locals.mailer = mailer;
  // Så længe venter kunden højst på mailserveren, før kvitteringen vises (millisekunder). Mails sendes færdig bagefter.
  app.locals.mailWaitMs = options.mailWaitMs ?? 8000;
  app.locals.uploadDir = uploadDir;
  // Kundernes billeder fra tilbudsformularen. Mappen er ikke offentlig – billederne vises kun i administrationen.
  app.locals.quoteImageDir = options.quoteImageDir || path.join(dataDir, 'tilbud-billeder');
  app.locals.adminPassword = options.adminPassword ?? process.env.ADMIN_PASSWORD ?? '';
  Object.assign(app.locals, helpers);
  // Faste lister og tekster, som skallen (sidehoved, sidefod og de fælles kort) bruger i alle skabeloner.
  app.locals.GROUPS = catalog.GROUPS;
  app.locals.INSPIRATION_LABEL = catalog.INSPIRATION_LABEL;
  app.locals.INSPIRATION_TEXT = catalog.INSPIRATION_TEXT;

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'",
    });
    next();
  });

  const staticOpts = { maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0 };
  app.use(express.static(path.join(ROOT, 'public'), staticOpts));
  app.use('/fonts/fraunces', express.static(path.join(ROOT, 'node_modules/@fontsource/fraunces/files'), { maxAge: '30d' }));
  app.use('/fonts/nunito', express.static(path.join(ROOT, 'node_modules/@fontsource/nunito/files'), { maxAge: '30d' }));
  app.use('/uploads', express.static(uploadDir, { maxAge: '7d' }));

  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(cookieSession({
    name: 'lol',
    keys: [secret],
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_INSECURE !== 'true',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  }));

  // Fælles værdier til alle sider + beskyttelse mod forfalskede formularer (CSRF).
  app.use((req, res, next) => {
    if (!req.session.csrf) req.session.csrf = crypto.randomBytes(18).toString('base64url');
    res.locals.csrf = req.session.csrf;
    res.locals.settings = siteSettings(db);
    // Testtilstand: der mangler en mailserver, en afsender eller en modtager. testModeNote siger hvad (kun til administrationen).
    const mailStatus = mailer.status(res.locals.settings);
    res.locals.testMode = mailStatus.testMode;
    res.locals.testModeNote = mailStatus.testMode ? mailer.testModeNote(mailStatus) : '';
    // Får kunderne heller ingen mail? (Mangler kun teamets modtager, får de deres kvittering – så må siden ikke sige andet.)
    res.locals.testModeCustomer = mailStatus.testMode && !mailStatus.customerMail;
    Object.assign(res.locals, shellLocals(db, res.locals.settings));
    res.locals.cartCount = cartCount(req);
    res.locals.navOccasions = catalog.listOccasions(db);
    res.locals.path = req.path;
    // Menupunktet »Påskepynt« er /pynt med påsken valgt.
    res.locals.navSeason = typeof req.query.anledning === 'string' ? req.query.anledning : '';
    res.locals.flash = req.session.flash || null;
    res.locals.isAdmin = !!req.session.admin;
    res.locals.pageTitle = '';
    res.locals.metaDescription = '';
    delete req.session.flash;
    req.flash = (type, text) => { req.session.flash = { type, text }; };
    next();
  });

  app.use(require('./routes/public')());
  app.use('/admin', require('./routes/admin')());

  app.use((req, res) => {
    res.status(404).render('error', { pageTitle: 'Siden findes ikke', heading: 'Siden findes ikke', text: 'Vi kunne ikke finde den side, du leder efter. Måske er pynten pakket væk til næste sæson.' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // Fejl kan opstå, før de fælles værdier er sat – sørg for, at fejlsiden altid kan vises.
    Object.assign(res.locals, {
      csrf: res.locals.csrf || '', settings: res.locals.settings || siteSettings(db), cartCount: res.locals.cartCount || 0,
      navOccasions: res.locals.navOccasions || [], path: req.path, flash: null, pageTitle: '', metaDescription: '',
    });
    if (!res.locals.isInspiration) Object.assign(res.locals, shellLocals(db, res.locals.settings));
    if (err.code === 'EBADCSRFTOKEN') {
      return res.status(403).render('error', { pageTitle: 'Siden er udløbet', heading: 'Siden er udløbet', text: 'Formularen var for gammel. Gå tilbage, genindlæs siden og prøv igen.' });
    }
    // En formular, der fylder for meget eller har for mange felter, er ikke en fejl hos os.
    if (err.type === 'entity.too.large' || err.type === 'parameters.too.many') {
      return res.status(413).render('error', { pageTitle: 'Det fylder for meget', heading: 'Det fylder for meget', text: 'Det, du sendte, fylder for meget. Gå tilbage, gør teksten kortere, og prøv igen.' });
    }
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).render('error', { pageTitle: 'Billedet er for stort', heading: 'Billedet er for stort', text: 'Billeder må højst fylde 8 MB. Gå tilbage og vælg et mindre billede.' });
    }
    // Andre grænser i en formular med filer (for mange filer, for lang tekst i et felt, for mange felter …).
    if (err.name === 'MulterError') {
      return res.status(413).render('error', { pageTitle: 'Det fylder for meget', heading: 'Det fylder for meget', text: 'Formularen havde for mange billeder eller for meget tekst. Gå tilbage, vælg færre billeder eller gør teksten kortere, og prøv igen.' });
    }
    // En adresse med en ødelagt %-kode (fx /inspiration/%zz) er bare en side, der ikke findes.
    if (err instanceof URIError || (err.status === 400 && /^Failed to decode param/.test(err.message || ''))) {
      return res.status(404).render('error', { pageTitle: 'Siden findes ikke', heading: 'Siden findes ikke', text: 'Vi kunne ikke finde den side, du leder efter. Måske er pynten pakket væk til næste sæson.' });
    }
    if (err.status === 400 && err.expose) {
      return res.status(400).render('error', { pageTitle: 'Noget gik galt', heading: 'Noget gik galt', text: err.message });
    }
    console.error(err);
    // Fejlsiden skriver kun »ring«, når der er et telefonnummer at ringe til.
    const hjaelp = res.locals.settings.phone ? `ring til os på ${res.locals.settings.phone}` : 'skriv til os';
    res.status(500).render('error', { pageTitle: 'Der skete en fejl', heading: 'Der skete en fejl', text: `Beklager, noget gik galt hos os. Prøv igen om lidt, eller ${hjaelp}, hvis det bliver ved.` });
  });

  return app;
}

// Det, skallen og de fælles kort skal bruge på hver side: prismærket og tjekket af, om et billede er inspiration.
// isInspiration(url) slår højst op i databasen én gang pr. forespørgsel – og slet ikke, hvis siden ikke spørger.
function shellLocals(db, settings) {
  let check = null;
  return {
    priceNote: catalog.priceNote(settings),
    priceNoteBlock: catalog.priceNoteBlock(settings),
    pricesApproved: catalog.pricesApproved(settings),
    isInspiration: (url) => {
      if (!check) check = catalog.inspirationCheck(db);
      return check(url);
    },
  };
}

function verifyCsrf(req, res, next) {
  const token = req.body && req.body._csrf;
  const expected = req.session && req.session.csrf;
  // Sammenligningen sker på bytes: en nøgle med fx »æ« har samme antal tegn, men ikke samme antal bytes – og skal bare afvises.
  const given = Buffer.from(typeof token === 'string' ? token : '');
  const wanted = Buffer.from(typeof expected === 'string' ? expected : '');
  if (!given.length || !wanted.length || given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) {
    const err = new Error('Ugyldig formular');
    err.code = 'EBADCSRFTOKEN';
    return next(err);
  }
  next();
}

module.exports = { createApp, verifyCsrf };
