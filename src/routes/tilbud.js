'use strict';
// Tilbudsformularen: »Få et tilbud på påskepynt«. En kort formular, hvor kunden vælger Privat, Butik eller Erhverv,
// skriver by og ønsket periode og kan vedhæfte et billede af stedet. Svaret gemmes som en besked (kind = 'tilbud'),
// og teamet får en mail med billedet vedhæftet. Billederne ligger uden for den offentlige mappe og vises kun i admin.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { verifyCsrf } = require('../app');
const { db, IMAGE_TYPES, isImageFile } = require('./faelles');

// Hvem kunden er – og hvor pynten typisk skal stå. Rækkefølgen er den, valgene vises i.
const CUSTOMER_TYPES = Object.freeze({
  privat: { name: 'Privat', hint: 'Haven, hoveddøren eller terrassen' },
  butik: { name: 'Butik', hint: 'Butiksvinduet eller indgangen' },
  erhverv: { name: 'Erhverv', hint: 'Receptionen, indgangspartiet eller fællesarealer' },
});

// Højtiden. Påsken står først – det er den, forsidens knap handler om.
const SEASONS = Object.freeze({
  paaske: { name: 'Påske', topic: 'Påskepynt' },
  halloween: { name: 'Halloween', topic: 'Halloweenpynt' },
  jul: { name: 'Jul', topic: 'Julepynt' },
  andet: { name: 'En anden sæson', topic: 'Sæsonpynt' },
});

const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
const pick = (table, v) => (typeof v === 'string' && Object.hasOwn(table, v) ? v : '');

const LABELS = { customer_type: 'Hvem skal have pyntet op', city: 'By', period: 'Ønsket periode', name: 'Navn', email: 'Mail', image: 'Billede af stedet' };

function render(res, { values = {}, errors = {}, sent = false, status = 200 } = {}) {
  const season = SEASONS[values.season] || SEASONS.paaske;
  res.status(status).render('tilbud', {
    pageTitle: sent ? 'Tak – vi vender tilbage med et tilbud' : `Få et tilbud på ${season.topic.toLowerCase()}`,
    metaDescription: 'Få et uforpligtende tilbud på påskepynt, halloweenpynt eller julepynt fra Pyntvognen i Roskilde. Vi hjælper med at vælge pynten og kan levere, sætte op og hente den igen.',
    CUSTOMER_TYPES, SEASONS, LABELS, values, errors, sent, season,
  });
}

module.exports = function tilbudRoutes() {
  const r = express.Router();

  r.get('/tilbud', (req, res) => {
    render(res, {
      values: { customer_type: pick(CUSTOMER_TYPES, req.query.type), season: pick(SEASONS, req.query.saeson) || 'paaske' },
      sent: req.query.sendt === '1',
    });
  });

  // Højst ét billede på 8 MB. Typen tjekkes både på browserens oplysning og på filens første bytes.
  const receive = (req, res, next) => {
    const dir = req.app.locals.quoteImageDir;
    fs.mkdirSync(dir, { recursive: true });
    multer({
      storage: multer.diskStorage({
        destination: dir,
        filename: (rq, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${IMAGE_TYPES[file.mimetype]}`),
      }),
      limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 20, fieldSize: 8000 },
      fileFilter: (rq, file, cb) => {
        const ok = file.fieldname === 'image' && !!IMAGE_TYPES[file.mimetype];
        if (!ok && file.originalname) rq.imageRejected = true;
        cb(null, ok);
      },
    }).single('image')(req, res, (err) => {
      if (err && err.code === 'LIMIT_FILE_SIZE') {
        req.imageTooLarge = true;
        return next();
      }
      if (err) return next(err);
      if (req.file && !isImageFile(req.file.path)) {
        fs.rm(req.file.path, { force: true }, () => {});
        req.file = null;
        req.imageRejected = true;
      }
      next();
    });
  };
  const dropFile = (req) => {
    if (req.file) fs.rm(req.file.path, { force: true }, () => {});
    req.file = null;
  };

  r.post('/tilbud', receive, (req, res, next) => {
    // Et for stort billede stopper modtagelsen, før resten af felterne er læst: formularen vises igen med en klar besked.
    if (req.imageTooLarge) {
      dropFile(req);
      const body = req.body || {};
      return render(res, {
        status: 422,
        values: { customer_type: pick(CUSTOMER_TYPES, body.customer_type), season: pick(SEASONS, body.season) || 'paaske', city: text(body.city, 80), period: text(body.period, 200), name: text(body.name, 120), email: text(body.email, 200), phone: text(body.phone, 30), message: text(body.message, 3000) },
        errors: { image: 'Billedet fylder mere end 8 MB. Vælg et mindre billede – eller send formularen uden billede.' },
      });
    }
    verifyCsrf(req, res, (err) => {
      if (err) {
        dropFile(req);
        return next(err);
      }
      handle(req, res).catch((e) => {
        dropFile(req);
        next(e);
      });
    });
  });

  async function handle(req, res) {
    const body = req.body || {};
    const values = {
      customer_type: pick(CUSTOMER_TYPES, body.customer_type),
      season: pick(SEASONS, body.season) || 'paaske',
      city: text(body.city, 80),
      period: text(body.period, 200),
      name: text(body.name, 120),
      email: text(body.email, 200),
      phone: text(body.phone, 30),
      message: text(body.message, 3000),
    };
    const errors = {};
    if (!values.customer_type) errors.customer_type = 'Vælg Privat, Butik eller Erhverv.';
    if (!values.city) errors.city = 'Skriv, hvilken by pynten skal stå i.';
    if (!values.period) errors.period = 'Skriv, hvornår pynten skal stå klar – og gerne hvornår den skal hentes igen.';
    if (!values.name) errors.name = 'Skriv dit navn.';
    if (!MAIL_RE.test(values.email)) errors.email = 'Skriv en gyldig mailadresse, fx navn@mail.dk.';
    if (req.imageRejected) errors.image = 'Billedet skal være et JPG-, PNG- eller WebP-billede.';
    if (body.website) errors.form = 'Formularen kunne ikke sendes.';
    if (Object.keys(errors).length) {
      // Et billede, der kom med, gemmes ikke, når formularen skal rettes – kunden vælger det igen.
      if (req.file) errors.image = errors.image || 'Vælg billedet igen, når du har rettet resten.';
      dropFile(req);
      return render(res, { status: 422, values, errors });
    }

    const type = CUSTOMER_TYPES[values.customer_type];
    const season = SEASONS[values.season];
    const msg = {
      ...values,
      kind: 'tilbud',
      topic: `Tilbud på ${season.topic.toLowerCase()}`,
      typeName: type.name,
      image_file: req.file ? req.file.filename : '',
    };
    db(req).run(
      `INSERT INTO messages (kind, name, email, phone, topic, message, customer_type, season, city, period, image_file)
       VALUES (:kind, :name, :email, :phone, :topic, :message, :customer_type, :season, :city, :period, :image_file)`,
      { kind: msg.kind, name: msg.name, email: msg.email, phone: msg.phone, topic: msg.topic, message: msg.message, customer_type: msg.customer_type, season: msg.season, city: msg.city, period: msg.period, image_file: msg.image_file },
    );
    const image = req.file ? { filename: `billede-af-stedet${path.extname(req.file.filename)}`, path: req.file.path } : null;
    await req.app.locals.mailer.quoteRequest(msg, image);
    res.redirect(303, `/tilbud?sendt=1&saeson=${values.season}#tak`);
  }

  return r;
};

module.exports.CUSTOMER_TYPES = CUSTOMER_TYPES;
module.exports.SEASONS = SEASONS;
