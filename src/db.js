'use strict';
// Database: Node's indbyggede SQLite (node:sqlite). Ingen native moduler at bygge.
const fs = require('node:fs');
const path = require('node:path');

// Skjul den eksperimentelle advarsel for node:sqlite, men behold alle andre advarsler.
const origEmit = process.emitWarning;
process.emitWarning = function (warning, ...args) {
  const msg = typeof warning === 'string' ? warning : warning && warning.message;
  if (msg && msg.includes('SQLite is an experimental feature')) return;
  return origEmit.call(process, warning, ...args);
};
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS occasions (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  hero_heading TEXT NOT NULL DEFAULT '',
  hero_text TEXT NOT NULL DEFAULT '',
  hero_image TEXT NOT NULL DEFAULT '',
  card_image TEXT NOT NULL DEFAULT '',
  button_label TEXT NOT NULL DEFAULT '',
  season_start TEXT NOT NULL DEFAULT '',
  season_end TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  placement TEXT NOT NULL DEFAULT 'udendoers',
  price INTEGER NOT NULL DEFAULT 0,
  included_days INTEGER NOT NULL DEFAULT 7,
  extra_day_price INTEGER NOT NULL DEFAULT 0,
  deposit INTEGER NOT NULL DEFAULT 0,
  dimensions TEXT NOT NULL DEFAULT '',
  includes TEXT NOT NULL DEFAULT '',
  needs_power INTEGER NOT NULL DEFAULT 0,
  power_note TEXT NOT NULL DEFAULT '',
  setup TEXT NOT NULL DEFAULT 'ingen',
  setup_note TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  featured INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS product_occasions (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  occasion_id INTEGER NOT NULL REFERENCES occasions(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, occasion_id)
);

CREATE TABLE IF NOT EXISTS product_images (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS packages (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  included_days INTEGER NOT NULL DEFAULT 7,
  extra_day_price INTEGER NOT NULL DEFAULT 0,
  deposit INTEGER NOT NULL DEFAULT 0,
  image_url TEXT NOT NULL DEFAULT '',
  occasion_id INTEGER REFERENCES occasions(id) ON DELETE SET NULL,
  featured INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS package_items (
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (package_id, product_id)
);

CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY,
  ref TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'modtaget',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days INTEGER NOT NULL,
  fulfilment TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  postcode TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  wants_setup INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL DEFAULT 0,
  deposit_total INTEGER NOT NULL DEFAULT 0,
  delivery_price INTEGER,
  setup_price INTEGER,
  final_total INTEGER,
  customer_note TEXT NOT NULL DEFAULT '',
  internal_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inquiry_items (
  id INTEGER PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  line_price INTEGER NOT NULL,
  deposit INTEGER NOT NULL DEFAULT 0,
  components TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS status_log (
  id INTEGER PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  handled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inquiries_status ON inquiries(status);
CREATE INDEX IF NOT EXISTS idx_inquiry_items_inquiry ON inquiry_items(inquiry_id);
`;

function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  migrate(db);

  // Små hjælpere, så resten af koden bliver kort.
  db.all = (sql, params = {}) => db.prepare(sql).all(params);
  db.get = (sql, params = {}) => db.prepare(sql).get(params);
  db.run = (sql, params = {}) => db.prepare(sql).run(params);
  db.tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
  db.getSetting = (key, fallback = '') => {
    const row = db.get('SELECT value FROM settings WHERE key = :key', { key });
    return row ? row.value : fallback;
  };
  db.setSetting = (key, value) =>
    db.run('INSERT INTO settings (key, value) VALUES (:key, :value) ON CONFLICT(key) DO UPDATE SET value = excluded.value', {
      key,
      value: String(value ?? ''),
    });
  return db;
}

// Tilføjer nye kolonner og tabeller til databaser, der er oprettet med en ældre version.
function migrate(db) {
  const addColumn = (table, column, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  };
  // Version 2: opsætninger med "Passer det hos dig?" og tilvalg
  addColumn('products', 'weatherproof', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('products', 'clearance', "TEXT NOT NULL DEFAULT ''");
  addColumn('packages', 'situation', "TEXT NOT NULL DEFAULT ''");
  addColumn('packages', 'space_needed', "TEXT NOT NULL DEFAULT ''");
  addColumn('packages', 'power_needed', "TEXT NOT NULL DEFAULT ''");
  addColumn('packages', 'setup_time', "TEXT NOT NULL DEFAULT ''");
  addColumn('packages', 'not_included', "TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE TABLE IF NOT EXISTS package_addons (
    package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (package_id, product_id)
  )`);
}

module.exports = { openDb };
