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

const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

// ---------- Små hjælpere til formularfelter ----------
const str = (v, max = 5000) => String(v ?? '').trim().slice(0, max);
const int = (v, { min = 0, max = 1e9, fallback = 0 } = {}) => {
  const n = Math.round(Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')));
  return Number.isFinite(n) && String(v ?? '').trim() !== '' ? Math.min(max, Math.max(min, n)) : fallback;
};
const optInt = (v) => (String(v ?? '').trim() === '' ? null : int(v));
const bool = (v) => (v === '1' || v === 'on' ? 1 : 0);
const monthDay = (v) => (/^\d{2}-\d{2}$/.test(str(v)) ? str(v) : '');
const asArray = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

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
  const upload = (req, res, next) => {
    const dir = req.app.locals.uploadDir;
    fs.mkdirSync(dir, { recursive: true });
    multer({
      storage: multer.diskStorage({
        destination: dir,
        filename: (rq, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${IMAGE_TYPES[file.mimetype]}`),
      }),
      limits: { fileSize: 8 * 1024 * 1024, files: 12 },
      fileFilter: (rq, file, cb) => cb(null, !!IMAGE_TYPES[file.mimetype]),
    }).any()(req, res, next);
  };
  const fileUrl = (f) => `/uploads/${f.filename}`;
  const filesFor = (req, field) => (req.files || []).filter((f) => f.fieldname === field);
  function removeUpload(req, url) {
    if (!url || !url.startsWith('/uploads/')) return;
    const file = path.join(req.app.locals.uploadDir, path.basename(url));
    fs.rm(file, { force: true }, () => {});
  }

  r.get('/', (req, res) => res.redirect('/admin/forespoergsler'));

  // ---------- Forespørgsler ----------
  r.get('/forespoergsler', (req, res) => {
    const status = inquiries.STATUSES[req.query.status] ? req.query.status : '';
    res.render('admin/inquiries', { pageTitle: 'Forespørgsler', list: inquiries.listInquiries(db(req), { status }), status });
  });

  r.get('/forespoergsler/:id', (req, res, next) => {
    const inq = inquiries.getInquiry(db(req), req.params.id);
    if (!inq) return next();
    const conflicts = inq.status === 'modtaget' ? inquiries.conflictsFor(db(req), inq) : [];
    res.render('admin/inquiry', { pageTitle: `Forespørgsel ${inq.ref}`, inq, conflicts, error: '' });
  });

  r.post('/forespoergsler/:id/status', verifyCsrf, async (req, res, next) => {
    try {
      const status = str(req.body.status);
      const result = inquiries.changeStatus(db(req), req.params.id, status, {
        note: str(req.body.note, 500),
        deliveryPrice: optInt(req.body.delivery_price),
        setupPrice: optInt(req.body.setup_price),
        finalTotal: optInt(req.body.final_total),
        customerNote: str(req.body.customer_note, 3000),
      });
      if (!result.ok) {
        const inq = inquiries.getInquiry(db(req), req.params.id);
        if (!inq) return next();
        return res.status(409).render('admin/inquiry', {
          pageTitle: `Forespørgsel ${inq.ref}`, inq, conflicts: result.conflicts || [], error: result.error,
        });
      }
      let msg = `Status er ændret til ${inquiries.STATUSES[status]}.`;
      if (status === 'bekraeftet' && req.body.send_mail === '1') {
        const sent = await req.app.locals.mailer.inquiryConfirmed(result.inquiry);
        msg += sent ? ` Bekræftelsen er sendt til ${result.inquiry.email}.` : ' Men mailen kunne ikke sendes – kontakt kunden direkte.';
      }
      req.flash('success', msg);
      res.redirect(`/admin/forespoergsler/${req.params.id}`);
    } catch (err) {
      next(err);
    }
  });

  r.post('/forespoergsler/:id/note', verifyCsrf, (req, res) => {
    db(req).run("UPDATE inquiries SET internal_note = :note, updated_at = datetime('now') WHERE id = :id", { note: str(req.body.internal_note, 5000), id: Number(req.params.id) });
    req.flash('success', 'Noten er gemt.');
    res.redirect(`/admin/forespoergsler/${req.params.id}`);
  });

  // ---------- Reservationer og ledighed ----------
  r.get('/reservationer', (req, res) => {
    const from = parseDate(req.query.fra) ? req.query.fra : today();
    let to = parseDate(req.query.til) ? req.query.til : addDays(from, 30);
    if (to < from) to = from;
    if (to > addDays(from, 366)) to = addDays(from, 366);
    const reserved = peakReserved(db(req), from, to);
    const products = catalog.listProducts(db(req), { includeInactive: true }).map((p) => ({
      ...p, reserved: reserved.get(p.id) || 0, free: Math.max(0, p.quantity - (reserved.get(p.id) || 0)),
    }));
    const bookings = db(req).all(
      `SELECT * FROM inquiries WHERE status IN (${RESERVING_STATUSES.map((s) => `'${s}'`).join(',')})
       AND end_date >= :from AND start_date <= :to ORDER BY start_date`, { from, to },
    ).map((b) => inquiries.getInquiry(db(req), b.id));
    res.render('admin/reservations', { pageTitle: 'Reservationer', from, to, products, bookings });
  });

  // ---------- Produkter ----------
  r.get('/produkter', (req, res) => {
    res.render('admin/products', { pageTitle: 'Produkter', products: catalog.listProducts(db(req), { includeInactive: true }) });
  });

  const emptyProduct = () => ({
    id: 0, name: '', slug: '', summary: '', description: '', placement: 'udendoers', price: 0, included_days: 14, extra_day_price: 0,
    deposit: 0, dimensions: '', includes: '', needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 1,
    featured: 0, active: 1, sort: 0, weatherproof: 0, clearance: '', images: [], occasions: [],
  });

  r.get('/produkter/ny', (req, res) => {
    res.render('admin/product-form', { pageTitle: 'Nyt produkt', product: emptyProduct(), occasions: catalog.listOccasions(db(req), { activeOnly: false }), errors: {} });
  });

  r.get('/produkter/:id', (req, res, next) => {
    const product = catalog.getProduct(db(req), { id: req.params.id, includeInactive: true });
    if (!product) return next();
    res.render('admin/product-form', { pageTitle: product.name, product, occasions: catalog.listOccasions(db(req), { activeOnly: false }), errors: {} });
  });

  function productFromBody(body) {
    return {
      name: str(body.name, 120), summary: str(body.summary, 300), description: str(body.description),
      placement: catalog.PLACEMENTS[body.placement] ? body.placement : 'udendoers',
      price: int(body.price), included_days: int(body.included_days, { min: 1, max: 365, fallback: 14 }),
      extra_day_price: int(body.extra_day_price), deposit: int(body.deposit),
      dimensions: str(body.dimensions, 300), includes: str(body.includes, 2000),
      needs_power: bool(body.needs_power), power_note: str(body.power_note, 300),
      setup: catalog.SETUP_OPTIONS[body.setup] ? body.setup : 'ingen', setup_note: str(body.setup_note, 500),
      quantity: int(body.quantity, { min: 0, max: 10000, fallback: 1 }),
      featured: bool(body.featured), active: bool(body.active), sort: int(body.sort, { min: -1000, max: 10000 }),
      weatherproof: bool(body.weatherproof), clearance: str(body.clearance, 300),
    };
  }

  r.post(['/produkter/ny', '/produkter/:id'], upload, verifyCsrf, (req, res, next) => {
    const d = db(req);
    const id = Number(req.params.id || 0);
    if (id && !d.get('SELECT id FROM products WHERE id = :id', { id })) return next();
    const data = productFromBody(req.body);
    const occasionIds = asArray(req.body.occasions).map(Number).filter(Boolean);
    if (!data.name) {
      for (const f of req.files || []) fs.rm(f.path, { force: true }, () => {});
      const product = { ...emptyProduct(), ...data, id, images: id ? catalog.getProduct(d, { id, includeInactive: true }).images : [], occasions: occasionIds.map((oid) => ({ id: oid })) };
      return res.status(422).render('admin/product-form', { pageTitle: 'Produkt', product, occasions: catalog.listOccasions(d, { activeOnly: false }), errors: { name: 'Produktet skal have et navn.' } });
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
      // Billedtekster og rækkefølge for eksisterende billeder.
      for (const img of d.all('SELECT id FROM product_images WHERE product_id = :pid', { pid })) {
        if (req.body[`alt_${img.id}`] !== undefined) {
          d.run('UPDATE product_images SET alt = :alt, sort = :sort WHERE id = :id', { alt: str(req.body[`alt_${img.id}`], 200), sort: int(req.body[`sort_${img.id}`], { min: -100, max: 1000 }), id: img.id });
        }
      }
      const maxSort = d.get('SELECT COALESCE(MAX(sort), 0) AS m FROM product_images WHERE product_id = :pid', { pid }).m;
      filesFor(req, 'images').forEach((f, i) => {
        d.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:pid, :url, :alt, :sort)', { pid, url: fileUrl(f), alt: data.name, sort: maxSort + i + 1 });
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
      removeUpload(req, img.url);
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
    imgs.forEach((i) => removeUpload(req, i.url));
    req.flash('success', 'Produktet er slettet.');
    res.redirect('/admin/produkter');
  });

  // ---------- Pyntpakker ----------
  r.get('/pakker', (req, res) => {
    res.render('admin/packages', { pageTitle: 'Opsætninger', packages: catalog.listPackages(db(req), { includeInactive: true }) });
  });

  const emptyPackage = () => ({ id: 0, name: '', slug: '', summary: '', description: '', price: 0, included_days: 14, extra_day_price: 0, deposit: 0, image_url: '', occasion_id: null, featured: 0, active: 1, sort: 0, situation: '', space_needed: '', power_needed: '', setup_time: '', not_included: '', items: [], addons: [] });

  function packageForm(req, res, pkg, errors = {}) {
    res.render('admin/package-form', {
      pageTitle: pkg.id ? pkg.name : 'Ny opsætning', pkg, errors,
      products: catalog.listProducts(db(req), { includeInactive: true }),
      occasions: catalog.listOccasions(db(req), { activeOnly: false }),
    });
  }

  r.get('/pakker/ny', (req, res) => packageForm(req, res, emptyPackage()));
  r.get('/pakker/:id', (req, res, next) => {
    const pkg = catalog.getPackage(db(req), { id: req.params.id, includeInactive: true });
    if (!pkg) return next();
    packageForm(req, res, pkg);
  });

  r.post(['/pakker/ny', '/pakker/:id'], upload, verifyCsrf, (req, res, next) => {
    const d = db(req);
    const id = Number(req.params.id || 0);
    const existing = id ? d.get('SELECT * FROM packages WHERE id = :id', { id }) : null;
    if (id && !existing) return next();
    const data = {
      name: str(req.body.name, 120), summary: str(req.body.summary, 300), description: str(req.body.description),
      price: int(req.body.price), included_days: int(req.body.included_days, { min: 1, max: 365, fallback: 14 }),
      extra_day_price: int(req.body.extra_day_price), deposit: int(req.body.deposit),
      occasion_id: optInt(req.body.occasion_id) || null,
      featured: bool(req.body.featured), active: bool(req.body.active), sort: int(req.body.sort, { min: -1000, max: 10000 }),
      situation: str(req.body.situation, 200), space_needed: str(req.body.space_needed, 400), power_needed: str(req.body.power_needed, 300),
      setup_time: str(req.body.setup_time, 300), not_included: str(req.body.not_included, 400),
    };
    const addons = d.all('SELECT id FROM products')
      .filter((p) => req.body[`addon_${p.id}`] === '1')
      .map((p, k) => ({ product_id: p.id, label: str(req.body[`addon_label_${p.id}`], 120), sort: k }));
    const items = d.all('SELECT id FROM products')
      .map((p) => ({ product_id: p.id, quantity: int(req.body[`qty_${p.id}`], { min: 0, max: 100 }) }))
      .filter((i) => i.quantity > 0);
    const errors = {};
    if (!data.name) errors.name = 'Opsætningen skal have et navn.';
    if (!items.length) errors.items = 'Vælg mindst ét produkt til opsætningen.';
    if (Object.keys(errors).length) {
      for (const f of req.files || []) fs.rm(f.path, { force: true }, () => {});
      const all = catalog.listProducts(d, { includeInactive: true });
      const pkg = {
        ...emptyPackage(), ...existing, ...data, id,
        items: items.map((i) => ({ ...all.find((p) => p.id === i.product_id), quantity: i.quantity })),
        addons: addons.map((a) => ({ id: a.product_id, addon_label: a.label })),
      };
      res.status(422);
      return packageForm(req, res, pkg, errors);
    }
    data.slug = uniqueSlug(d, 'packages', str(req.body.slug) || data.name, id);
    const newImage = filesFor(req, 'image')[0];
    data.image_url = newImage ? fileUrl(newImage) : req.body.remove_image === '1' ? '' : existing?.image_url || '';
    if (existing && existing.image_url !== data.image_url) removeUpload(req, existing.image_url);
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
      for (const a of addons) d.run('INSERT INTO package_addons (package_id, product_id, label, sort) VALUES (:pid, :product_id, :label, :sort)', { pid, ...a });
      return pid;
    });
    req.flash('success', id ? 'Opsætningen er gemt.' : 'Opsætningen er oprettet.');
    res.redirect(`/admin/pakker/${pkgId}`);
  });

  r.post('/pakker/:id/slet', verifyCsrf, (req, res) => {
    const pkg = db(req).get('SELECT * FROM packages WHERE id = :id', { id: Number(req.params.id) });
    if (pkg) {
      db(req).run('DELETE FROM packages WHERE id = :id', { id: pkg.id });
      removeUpload(req, pkg.image_url);
      req.flash('success', 'Opsætningen er slettet. Tidligere forespørgsler med den er ikke berørt.');
    }
    res.redirect('/admin/pakker');
  });

  // ---------- Anledninger og forside ----------
  r.get('/forside', (req, res) => {
    const d = db(req);
    res.render('admin/frontpage', {
      pageTitle: 'Forside og anledninger',
      occasions: catalog.listOccasions(d, { activeOnly: false }),
      choice: d.getSetting('frontpage_occasion', 'auto'),
      current: catalog.frontpageOccasion(d, today()),
      products: catalog.listProducts(d, { includeInactive: true }),
      packages: catalog.listPackages(d, { includeInactive: true }),
    });
  });

  r.post('/forside', verifyCsrf, (req, res) => {
    const d = db(req);
    const choice = str(req.body.frontpage_occasion) || 'auto';
    d.tx(() => {
      d.setSetting('frontpage_occasion', choice === 'auto' || d.get('SELECT id FROM occasions WHERE id = :id', { id: Number(choice) }) ? choice : 'auto');
      const fp = new Set(asArray(req.body.featured_products).map(Number));
      const fk = new Set(asArray(req.body.featured_packages).map(Number));
      for (const p of d.all('SELECT id FROM products')) d.run('UPDATE products SET featured = :f WHERE id = :id', { f: fp.has(p.id) ? 1 : 0, id: p.id });
      for (const p of d.all('SELECT id FROM packages')) d.run('UPDATE packages SET featured = :f WHERE id = :id', { f: fk.has(p.id) ? 1 : 0, id: p.id });
    });
    req.flash('success', 'Forsiden er opdateret.');
    res.redirect('/admin/forside');
  });

  const emptyOccasion = () => ({ id: 0, name: '', slug: '', intro: '', hero_heading: '', hero_text: '', hero_image: '', card_image: '', button_label: '', season_start: '', season_end: '', sort: 0, active: 1 });

  r.get('/anledninger/ny', (req, res) => res.render('admin/occasion-form', { pageTitle: 'Ny anledning', occ: emptyOccasion(), errors: {} }));
  r.get('/anledninger/:id', (req, res, next) => {
    const occ = db(req).get('SELECT * FROM occasions WHERE id = :id', { id: Number(req.params.id) });
    if (!occ) return next();
    res.render('admin/occasion-form', { pageTitle: occ.name, occ, errors: {} });
  });

  r.post(['/anledninger/ny', '/anledninger/:id'], upload, verifyCsrf, (req, res, next) => {
    const d = db(req);
    const id = Number(req.params.id || 0);
    const existing = id ? d.get('SELECT * FROM occasions WHERE id = :id', { id }) : null;
    if (id && !existing) return next();
    const data = {
      name: str(req.body.name, 80), intro: str(req.body.intro, 600), hero_heading: str(req.body.hero_heading, 120),
      hero_text: str(req.body.hero_text, 400), button_label: str(req.body.button_label, 60),
      season_start: monthDay(req.body.season_start), season_end: monthDay(req.body.season_end),
      sort: int(req.body.sort, { min: -1000, max: 10000 }), active: bool(req.body.active),
    };
    if (!data.name) {
      for (const f of req.files || []) fs.rm(f.path, { force: true }, () => {});
      return res.status(422).render('admin/occasion-form', { pageTitle: 'Anledning', occ: { ...emptyOccasion(), ...existing, ...data, id }, errors: { name: 'Anledningen skal have et navn.' } });
    }
    data.slug = uniqueSlug(d, 'occasions', str(req.body.slug) || data.name, id);
    for (const field of ['hero_image', 'card_image']) {
      const f = filesFor(req, field)[0];
      data[field] = f ? fileUrl(f) : existing?.[field] || '';
      if (f && existing) removeUpload(req, existing[field]);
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
      db(req).run('DELETE FROM occasions WHERE id = :id', { id: occ.id });
      removeUpload(req, occ.hero_image);
      removeUpload(req, occ.card_image);
      if (db(req).getSetting('frontpage_occasion') === String(occ.id)) db(req).setSetting('frontpage_occasion', 'auto');
      req.flash('success', 'Anledningen er slettet. Produkterne findes stadig.');
    }
    res.redirect('/admin/forside');
  });

  // ---------- Beskeder ----------
  r.get('/beskeder', (req, res) => {
    res.render('admin/messages', { pageTitle: 'Beskeder', messages: db(req).all('SELECT * FROM messages ORDER BY handled, id DESC') });
  });
  r.post('/beskeder/:id', verifyCsrf, (req, res) => {
    db(req).run('UPDATE messages SET handled = :h WHERE id = :id', { h: req.body.handled === '1' ? 1 : 0, id: Number(req.params.id) });
    res.redirect('/admin/beskeder');
  });

  // ---------- Indstillinger ----------
  const SETTING_FIELDS = [
    ['company_name', 'Firmanavn'], ['frontpage_heading', 'Overskrift øverst på forsiden'], ['tagline', 'Kort beskrivelse (vises i bunden)'], ['email', 'Mail (modtager forespørgsler)'],
    ['phone', 'Telefon'], ['address', 'Adresse'], ['pickup_address', 'Afhentningsadresse'], ['opening_hours', 'Tider for afhentning og aflevering'],
    ['cvr', 'CVR-nummer'], ['payment_note', 'Om betaling'], ['deposit_note', 'Om depositum'], ['delivery_note', 'Om levering (vises ved prisen)'],
    ['setup_note', 'Om opsætning (vises ved prisen)'], ['min_lead_days', 'Tidligste start: antal dage fra i dag'], ['max_days', 'Længste lejeperiode i dage'],
  ];

  r.get('/indstillinger', (req, res) => {
    res.render('admin/settings', { pageTitle: 'Indstillinger', fields: SETTING_FIELDS, values: { min_lead_days: '2', max_days: '90', ...res.locals.settings } });
  });

  r.post('/indstillinger', verifyCsrf, (req, res) => {
    const d = db(req);
    d.tx(() => {
      for (const [key] of SETTING_FIELDS) {
        let v = str(req.body[key], 1000);
        if (key === 'min_lead_days') v = String(int(v, { min: 0, max: 60, fallback: 2 }));
        if (key === 'max_days') v = String(int(v, { min: 1, max: 365, fallback: 90 }));
        if (!v && SETTING_DEFAULTS[key]) v = SETTING_DEFAULTS[key];
        d.setSetting(key, v);
      }
    });
    req.flash('success', 'Indstillingerne er gemt.');
    res.redirect('/admin/indstillinger');
  });

  return r;
};
