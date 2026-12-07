'use strict';
// Forespørgsler mod sortimentet: anledninger, produkter, pakker og priser.
const { kr, plural } = require('./format');

const PLACEMENTS = {
  udendoers: 'Udendørs',
  indendoers: 'Indendørs',
  begge: 'Inde og ude',
};

const SETUP_OPTIONS = {
  ingen: 'Nem at sætte op selv',
  mulig: 'Vi kan sætte den op for dig',
  kraeves: 'Opsætning udføres af os',
};

// ---------- Priser ----------

function priceFor(item, days) {
  const extra = Math.max(0, days - item.included_days) * item.extra_day_price;
  return item.price + extra;
}

function priceLabel(item) {
  return `${kr(item.price)} for op til ${plural(item.included_days, 'dag', 'dage')}`;
}

function extraDayLabel(item) {
  return item.extra_day_price > 0 ? `Derefter ${kr(item.extra_day_price)} pr. ekstra dag` : 'Samme pris uanset lejeperiodens længde';
}

// ---------- Anledninger ----------

function listOccasions(db, { activeOnly = true } = {}) {
  return db.all(`SELECT * FROM occasions ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY sort, name`);
}

function getOccasion(db, slug) {
  return db.get('SELECT * FROM occasions WHERE slug = :slug AND active = 1', { slug });
}

function inSeason(occ, todayStr) {
  if (!occ.season_start || !occ.season_end) return false;
  const md = todayStr.slice(5);
  return occ.season_start <= occ.season_end
    ? md >= occ.season_start && md <= occ.season_end
    : md >= occ.season_start || md <= occ.season_end; // fx 11-01 til 01-06
}

// Den anledning forsiden fremhæver: fast valgt i admin, ellers efter dato.
function frontpageOccasion(db, todayStr) {
  const occasions = listOccasions(db);
  const choice = db.getSetting('frontpage_occasion', 'auto');
  if (choice !== 'auto') {
    const chosen = occasions.find((o) => String(o.id) === choice);
    if (chosen) return chosen;
  }
  // Den sæson der er i gang; ellers den næste der starter.
  const current = occasions.find((o) => inSeason(o, todayStr));
  if (current) return current;
  const md = todayStr.slice(5);
  const upcoming = occasions
    .filter((o) => o.season_start)
    .sort((a, b) => {
      const da = a.season_start >= md ? a.season_start : `9${a.season_start}`;
      const dbb = b.season_start >= md ? b.season_start : `9${b.season_start}`;
      return da < dbb ? -1 : 1;
    });
  return upcoming[0] || occasions[0] || null;
}

// ---------- Produkter ----------

function attachProductExtras(db, products) {
  if (!products.length) return products;
  const ids = products.map((p) => p.id).join(',');
  const images = db.all(`SELECT * FROM product_images WHERE product_id IN (${ids}) ORDER BY sort, id`);
  const occ = db.all(
    `SELECT po.product_id, o.id, o.slug, o.name FROM product_occasions po JOIN occasions o ON o.id = po.occasion_id
     WHERE po.product_id IN (${ids}) ORDER BY o.sort`,
  );
  for (const p of products) {
    p.images = images.filter((i) => i.product_id === p.id);
    p.image = p.images[0] || null;
    p.occasions = occ.filter((o) => o.product_id === p.id);
    p.placementLabel = PLACEMENTS[p.placement] || '';
    p.setupLabel = SETUP_OPTIONS[p.setup] || '';
    p.priceLabel = priceLabel(p);
    p.extraDayLabel = extraDayLabel(p);
    p.url = `/pynt/${p.slug}`;
    p.weatherLabel = p.placement === 'indendoers' ? 'Kun til indendørs brug' : p.weatherproof ? 'Tåler regn og frost' : 'Skal stå i ly for regn';
  }
  return products;
}

function listProducts(db, { occasion, placement, featured, includeInactive = false } = {}) {
  const where = [];
  const params = {};
  if (!includeInactive) where.push('p.active = 1');
  if (occasion) {
    where.push('p.id IN (SELECT po.product_id FROM product_occasions po JOIN occasions o ON o.id = po.occasion_id WHERE o.slug = :occasion)');
    params.occasion = occasion;
  }
  if (placement === 'udendoers' || placement === 'indendoers') {
    where.push("(p.placement = :placement OR p.placement = 'begge')");
    params.placement = placement;
  }
  if (featured) where.push('p.featured = 1');
  const sql = `SELECT p.* FROM products p ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.sort, p.name`;
  return attachProductExtras(db, db.all(sql, params));
}

function getProduct(db, { slug, id, includeInactive = false }) {
  const row = slug
    ? db.get(`SELECT * FROM products WHERE slug = :slug ${includeInactive ? '' : 'AND active = 1'}`, { slug })
    : db.get(`SELECT * FROM products WHERE id = :id ${includeInactive ? '' : 'AND active = 1'}`, { id: Number(id) });
  if (!row) return null;
  return attachProductExtras(db, [row])[0];
}

// ---------- Pakker ----------

function attachPackageExtras(db, packages) {
  if (!packages.length) return packages;
  const ids = packages.map((p) => p.id).join(',');
  const items = db.all(
    `SELECT p.*, pi.package_id, pi.quantity AS package_qty FROM package_items pi JOIN products p ON p.id = pi.product_id
     WHERE pi.package_id IN (${ids}) ORDER BY p.sort, p.name`,
  );
  attachProductExtras(db, items);
  // quantity = antal i pakken; stock = antal på lager
  for (const i of items) { i.stock = i.quantity; i.quantity = i.package_qty; }
  const occ = db.all('SELECT * FROM occasions');
  const addons = db.all(
    `SELECT p.*, pa.package_id, pa.label AS addon_label FROM package_addons pa JOIN products p ON p.id = pa.product_id
     WHERE pa.package_id IN (${ids}) AND p.active = 1 ORDER BY pa.sort, p.name`,
  );
  attachProductExtras(db, addons);
  for (const a of addons) a.addonLabel = a.addon_label || `Tilføj ${a.name.toLowerCase()}`;
  for (const pk of packages) {
    pk.items = items.filter((i) => i.package_id === pk.id);
    pk.occasion = occ.find((o) => o.id === pk.occasion_id) || null;
    pk.separatePrice = pk.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    pk.needsPower = pk.items.some((i) => i.needs_power);
    pk.priceLabel = priceLabel(pk);
    pk.extraDayLabel = extraDayLabel(pk);
    pk.url = `/opsaetninger/${pk.slug}`;
    pk.image = pk.image_url ? { url: pk.image_url, alt: pk.name } : pk.items[0]?.image || null;
    pk.addons = addons.filter((a) => a.package_id === pk.id);
    pk.weatherproof = pk.items.length > 0 && pk.items.every((i) => i.weatherproof || i.placement === 'indendoers');
    pk.setupRequired = pk.items.some((i) => i.setup === 'kraeves');
    pk.setupPossible = pk.items.some((i) => i.setup !== 'ingen');
  }
  return packages;
}

function listPackages(db, { occasion, featured, includeInactive = false } = {}) {
  const where = [];
  const params = {};
  if (!includeInactive) where.push('pk.active = 1');
  if (occasion) {
    where.push('pk.occasion_id = (SELECT id FROM occasions WHERE slug = :occasion)');
    params.occasion = occasion;
  }
  if (featured) where.push('pk.featured = 1');
  const sql = `SELECT pk.* FROM packages pk ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY pk.sort, pk.name`;
  return attachPackageExtras(db, db.all(sql, params));
}

function getPackage(db, { slug, id, includeInactive = false }) {
  const row = slug
    ? db.get(`SELECT * FROM packages WHERE slug = :slug ${includeInactive ? '' : 'AND active = 1'}`, { slug })
    : db.get(`SELECT * FROM packages WHERE id = :id ${includeInactive ? '' : 'AND active = 1'}`, { id: Number(id) });
  if (!row) return null;
  return attachPackageExtras(db, [row])[0];
}

module.exports = {
  PLACEMENTS, SETUP_OPTIONS, priceFor, priceLabel, extraDayLabel,
  listOccasions, getOccasion, frontpageOccasion, inSeason,
  listProducts, getProduct, listPackages, getPackage,
};
