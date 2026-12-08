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
// Kører ved hver åbning og må derfor kun gøre noget, når det mangler.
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

  // Version 3: grupper, flere anledninger pr. opsætning, søgeord, guides, erhvervsgalleri og forespørgsler uden dato
  addColumn('occasions', 'group_slug', "TEXT NOT NULL DEFAULT ''");
  addColumn('products', 'keywords', "TEXT NOT NULL DEFAULT ''");
  addColumn('packages', 'keywords', "TEXT NOT NULL DEFAULT ''");
  addColumn('packages', 'tables', 'INTEGER NOT NULL DEFAULT 0'); // antal borde, opsætningen pynter (0 = ikke bordbaseret)
  addColumn('packages', 'image_alt', "TEXT NOT NULL DEFAULT ''");
  addColumn('package_addons', 'quantity', 'INTEGER NOT NULL DEFAULT 1'); // stk. af produktet pr. valg
  addColumn('package_addons', 'adds_tables', 'INTEGER NOT NULL DEFAULT 0'); // ekstra borde pr. valg
  addColumn('package_addons', 'max_count', 'INTEGER NOT NULL DEFAULT 1'); // 1 = afkrydsning, >1 = antal-vælger
  db.exec(`
    CREATE TABLE IF NOT EXISTS package_occasions (
      package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
      occasion_id INTEGER NOT NULL REFERENCES occasions(id) ON DELETE CASCADE,
      PRIMARY KEY (package_id, occasion_id)
    );
    CREATE TABLE IF NOT EXISTS inspiration_images (
      url TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS guides (
      id INTEGER PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      image_alt TEXT NOT NULL DEFAULT '',
      steps TEXT NOT NULL DEFAULT '',            -- trin adskilt af en tom linje; første linje i hvert trin er trinets overskrift
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      active INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS showcase (       -- samme sted i fire sæsoner (erhvervssiden)
      id INTEGER PRIMARY KEY,
      area TEXT NOT NULL,
      season TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      UNIQUE(area, season)
    );
  `);
  // Galleriets billeder kan få deres egen beskrivelse (alt) i admin. Er feltet tomt, laves beskrivelsen af stedet, sæsonen og billedteksten.
  addColumn('showcase', 'image_alt', "TEXT NOT NULL DEFAULT ''");
  // Når en primær anledning slettes, bliver opsætningens første tilbageværende anledning primær
  // (laveste sort, derefter navn). Har opsætningen ingen andre, står den uden anledning.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS occasions_keep_primary BEFORE DELETE ON occasions
    BEGIN
      UPDATE packages SET occasion_id = (
        SELECT po.occasion_id FROM package_occasions po JOIN occasions o ON o.id = po.occasion_id
        WHERE po.package_id = packages.id AND po.occasion_id != OLD.id
        ORDER BY o.sort, o.name, o.id LIMIT 1
      ) WHERE occasion_id = OLD.id;
    END;
  `);
  addColumn('inquiries', 'company', "TEXT NOT NULL DEFAULT ''");
  addColumn('inquiries', 'wants_takedown', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('inquiries', 'takedown_price', 'INTEGER');
  addColumn('inquiries', 'guests', 'INTEGER');
  addColumn('inquiries', 'tables', 'INTEGER');
  addColumn('inquiries', 'when_text', "TEXT NOT NULL DEFAULT ''"); // kundens tekst, når datoen ikke er kendt
  addColumn('inquiries', 'context', "TEXT NOT NULL DEFAULT ''"); // fx »Fra pakkefinderen: Konfirmation · Indendørs«
  addColumn('inquiries', 'customer_mail_sent', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('inquiries', 'shop_mail_sent', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('inquiry_items', 'note', "TEXT NOT NULL DEFAULT ''");
  addColumn('inquiry_items', 'needs_quote', 'INTEGER NOT NULL DEFAULT 0');
  // Tilbudsformularen (/tilbud) gemmer sine svar som en besked med disse felter oveni.
  addColumn('messages', 'kind', "TEXT NOT NULL DEFAULT 'kontakt'"); // 'kontakt' eller 'tilbud'
  addColumn('messages', 'customer_type', "TEXT NOT NULL DEFAULT ''"); // privat, butik eller erhverv
  addColumn('messages', 'season', "TEXT NOT NULL DEFAULT ''"); // paaske, halloween, jul eller andet
  addColumn('messages', 'city', "TEXT NOT NULL DEFAULT ''");
  addColumn('messages', 'period', "TEXT NOT NULL DEFAULT ''");
  addColumn('messages', 'image_file', "TEXT NOT NULL DEFAULT ''"); // filnavn i DATA_DIR/tilbud-billeder – ikke offentligt
  // Afsendelsens engangsnøgle: den samme forespørgsel kan kun gemmes én gang, også ved to tryk på »Send forespørgsel«.
  db.exec(`CREATE TABLE IF NOT EXISTS inquiry_tokens (
    token TEXT PRIMARY KEY,
    inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE
  )`);
}

module.exports = { openDb };
