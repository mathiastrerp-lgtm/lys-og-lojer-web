'use strict';
// Forespørgsler mod sortimentet: anledninger og grupper, produkter, pakker, priser og filtre –
// samt guides, erhvervsgalleriet og forsidens valg. Her er kun data; sider og ruter ligger andre steder.
const { kr, plural, today, parseDate, lowerFirst } = require('./format');

// ---------- Faste lister ----------

// De faste lister er opslagstabeller uden arvede nøgler: LISTE['constructor'] er undefined – ikke en funktion.
// Så kan en værdi fra adressen eller en formular ikke ligne et gyldigt valg ved et tilfælde.
const lookup = (entries) => Object.freeze(Object.assign(Object.create(null), entries));

// En værdi fra adressen kan være hvad som helst (Express giver en liste for ?a=1&a=2). Kun en tekst er et valg.
const text = (v) => (typeof v === 'string' ? v : '');
// Et id som helt tal – eller 0, som ingen række har.
function rowId(v) {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN;
  return Number.isInteger(n) ? n : 0;
}

const PLACEMENTS = lookup({
  udendoers: 'Udendørs',
  indendoers: 'Indendørs',
  begge: 'Inde og ude',
});

const SETUP_OPTIONS = lookup({
  ingen: 'Nem at sætte op selv',
  mulig: 'Vi kan sætte den op for dig',
  kraeves: 'Opsætning udføres af os',
});

// Kataloget samles i fem grupper. Rækkefølgen gælder overalt.
const GROUPS = Object.freeze([
  { slug: 'bryllup', name: 'Bryllup' },
  { slug: 'fest', name: 'Fest og fejring' },
  { slug: 'hoejtider', name: 'Højtider' },
  { slug: 'erhverv', name: 'Erhverv' },
  { slug: 'have', name: 'Have og sommer' },
].map((g) => Object.freeze(g)));

// Erhvervsgalleriet: samme sted (område) i fire sæsoner.
const AREAS = lookup({ indgang: 'Caféindgang', vindue: 'Butiksvindue', reception: 'Reception' });
const SEASONS = lookup({ foraar: 'Forår', sommer: 'Sommer', efteraar: 'Efterår', jul: 'Jul' });
// Sæsonen i en sætning – bruges i galleriets billedbeskrivelser (»Caféindgang om foråret: …«).
const SEASON_PHRASES = lookup({ foraar: 'om foråret', sommer: 'om sommeren', efteraar: 'om efteråret', jul: 'til jul' });
// Typen af sted i et forslag til virksomhed.
const PLACES = lookup({ cafe: 'Café eller restaurant', butik: 'Butik', reception: 'Kontor eller reception', andet: 'Andet' });

// Filtret »sted« på pakker: nøglen i adressen og den placering, alle dele skal kunne tåle.
const STEDER = lookup({ inde: 'Indendørs', ude: 'Udendørs' });
const STED_PLACEMENT = lookup({ inde: 'indendoers', ude: 'udendoers' });

// Budgetvalg som data: en vare er med, når min < pris <= max (max = null betyder intet loft).
// Teksterne laves med kr(), så beløbene skrives ens overalt.
function budgetList(limits, lastKey) {
  const list = limits.map((max, i) => {
    const min = i === 0 ? 0 : limits[i - 1];
    return i === 0
      ? { key: `u${max}`, label: `Op til ${kr(max)}`, min, max }
      : { key: `${min}-${max}`, label: `${kr(min).replace(' kr.', '')}–${kr(max)}`, min, max };
  });
  const top = limits[limits.length - 1];
  list.push({ key: lastKey, label: `Over ${kr(top)}`, min: top, max: null });
  return Object.freeze(list.map((b) => Object.freeze(b)));
}
const PRODUCT_BUDGETS = budgetList([250, 500, 1000], 'o1000');
const PACKAGE_BUDGETS = budgetList([1000, 2500], 'o2500');

// ---------- Priser og »efter aftale« ----------

const PRICE_ON_REQUEST = 'Pris efter aftale';
const PERIOD_ON_REQUEST = 'Lejeperiode efter aftale';

// Pris 0 betyder »Pris efter aftale« – linjen kræver et tilbud.
function hasPrice(item) {
  return Number(item && item.price) > 0;
}

// Prisen for en periode. Uden pris eller med »Lejeperiode efter aftale« (0 dage) er der ingen ekstra dage.
function priceFor(item, days) {
  if (!hasPrice(item) || !(item.included_days > 0)) return item.price;
  const extra = Math.max(0, (Number(days) || 0) - item.included_days) * item.extra_day_price;
  return item.price + extra;
}

// »895 kr.« eller »Pris efter aftale«.
function priceText(item) {
  return hasPrice(item) ? kr(item.price) : PRICE_ON_REQUEST;
}

// »for op til 7 dage« eller »Lejeperiode efter aftale«.
function periodLabel(item) {
  return item.included_days > 0 ? `for op til ${plural(item.included_days, 'dag', 'dage')}` : PERIOD_ON_REQUEST;
}

// Prisen med lejeperioden, når begge kendes: »395 kr. for op til 14 dage«, »995 kr.« eller »Pris efter aftale«.
function priceLabel(item) {
  if (!hasPrice(item)) return PRICE_ON_REQUEST;
  return item.included_days > 0 ? `${kr(item.price)} ${periodLabel(item)}` : kr(item.price);
}

// Linjen under prisen: hvad ekstra dage koster – eller at lejeperioden er efter aftale.
function extraDayLabel(item) {
  if (!(item.included_days > 0)) return PERIOD_ON_REQUEST;
  if (!hasPrice(item)) return `Lejeperiode op til ${plural(item.included_days, 'dag', 'dage')}`;
  return item.extra_day_price > 0 ? `Derefter ${kr(item.extra_day_price)} pr. ekstra dag` : 'Samme pris uanset lejeperiodens længde';
}

// Merprisen for et tilvalg: antal valg × stk. pr. valg × produktets pris for perioden.
function addonPrice(addon, count = 1, days = 0) {
  const n = Math.max(0, Math.floor(Number(count)) || 0);
  return n * (addon.unitQty || 1) * priceFor(addon, days);
}

// ---------- Prismærke ----------

// Priserne er eksempler, indtil ejeren har sat fluebenet »Priserne er godkendt« i admin.
function pricesApproved(settings) {
  return String((settings && settings.prices_approved) ?? '') === '1';
}

// Mærket ved et enkelt beløb fra kataloget.
function priceNote(settings) {
  return pricesApproved(settings) ? 'inkl. moms' : 'Eksempelpris inkl. moms';
}

// Én linje til en hel prisblok (fx en tabel med flere beløb).
function priceNoteBlock(settings) {
  return pricesApproved(settings) ? 'Alle beløb er inkl. moms' : 'Alle beløb er eksempelpriser inkl. moms';
}

// »Spar X kr.«: forskellen mellem delene hver for sig og pakken – men kun når pakken og alle dele har en pris,
// og priserne er godkendt. Ellers 0, og så vises der ingenting.
// Har pakken eller en af delene »Lejeperiode efter aftale«, kan en periode ikke sammenlignes (den enes pris ville
// vokse med dagene, den andens ikke) – så regnes der på grundpriserne.
function savings(pkg, settings, days = 0) {
  if (!pricesApproved(settings)) return 0;
  if (!hasPrice(pkg) || !pkg.items.length || !pkg.items.every(hasPrice)) return 0;
  const period = [pkg, ...pkg.items].every((x) => x.included_days > 0) ? days : 0;
  const separate = pkg.items.reduce((sum, i) => sum + priceFor(i, period) * i.quantity, 0);
  return Math.max(0, separate - priceFor(pkg, period));
}

// ---------- Vejr og opsætning ----------

// En ydelse – fx styling af festlokalet – har hverken pris, lejeperiode eller mål. Den står ikke ude i regnen,
// og der er intet, kunden skal sætte op, så den får hverken vejr- eller opsætningsmærke.
function isService(item) {
  return !hasPrice(item) && !(item.included_days > 0) && !String(item.dimensions ?? '').trim();
}

// Mærket lover kun det, vi ved: at tingen tåler regn. (Frost står i beskrivelsen af de ting, der tåler det.)
const WEATHER_RAIN = 'Tåler regn';

function weatherLabel(product) {
  if (isService(product)) return '';
  if (product.placement === 'indendoers') return 'Kun til indendørs brug';
  return product.weatherproof ? WEATHER_RAIN : 'Skal stå i ly for regn';
}

function setupLabel(product) {
  return isService(product) ? '' : SETUP_OPTIONS[text(product.setup)] || '';
}

// ---------- Inspirationsmærke ----------

// Billeder, der ikke er vores egne fotos af opsætningen, får et lille mærke med en skjult forklaring.
const INSPIRATION_LABEL = 'Inspiration';
const INSPIRATION_TEXT = 'Billedet er en illustration og viser et eksempel på opsætningen';
const SEED_IMAGES = '/img/seed/';

// Tegningerne fra demo-indholdet. De er altid inspiration; mærket kan kun rettes på andre billeder.
function isSeedImage(url) {
  return text(url).startsWith(SEED_IMAGES);
}

// Sand for de tegnede pladsholdere og for billeder, der er mærket ved upload i admin.
function isInspiration(db, url) {
  if (!text(url)) return false;
  if (isSeedImage(url)) return true;
  return !!db.get('SELECT 1 AS x FROM inspiration_images WHERE url = :url', { url });
}

// Samme svar som isInspiration, men med ét opslag for mange billeder: giver en funktion (url) => sand/falsk.
function inspirationCheck(db) {
  const marked = new Set(db.all('SELECT url FROM inspiration_images').map((r) => r.url));
  return (url) => isSeedImage(url) || (!!text(url) && marked.has(url));
}

function markInspiration(db, url) {
  if (!url) return;
  db.run('INSERT OR IGNORE INTO inspiration_images (url) VALUES (:url)', { url: String(url) });
}

function unmarkInspiration(db, url) {
  if (!url) return;
  db.run('DELETE FROM inspiration_images WHERE url = :url', { url: String(url) });
}

// Til fluebenet i admin: sætter eller fjerner mærket.
function setInspiration(db, url, on) {
  if (on) markInspiration(db, url);
  else unmarkInspiration(db, url);
}

// ---------- Anledninger og grupper ----------

function listOccasions(db, { activeOnly = true } = {}) {
  return db.all(`SELECT * FROM occasions ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY sort, name`);
}

function getOccasion(db, slug) {
  return text(slug) ? db.get('SELECT * FROM occasions WHERE slug = :slug AND active = 1', { slug }) : undefined;
}

function getGroup(slug) {
  return GROUPS.find((g) => g.slug === slug) || null;
}

// Gruppen for en anledning. Anledninger oprettet i admin har ingen gruppe, før de får én.
function groupOf(occasion) {
  return occasion ? getGroup(occasion.group_slug) : null;
}

function occasionsInGroup(db, groupSlug, { activeOnly = true } = {}) {
  if (!text(groupSlug)) return [];
  return db.all(`SELECT * FROM occasions WHERE group_slug = :group ${activeOnly ? 'AND active = 1' : ''} ORDER BY sort, name`, { group: groupSlug });
}

// De fem grupper med deres aktive anledninger – til filtre og fliser.
function listGroups(db) {
  const occasions = listOccasions(db);
  return GROUPS.map((g) => ({ ...g, occasions: occasions.filter((o) => o.group_slug === g.slug) }));
}

// Grupperne for en række anledninger, i GROUPS-rækkefølge. En vare hører til en gruppe, hvis mindst én af dens
// anledninger gør – også når anledningen selv er skjult på siden.
function groupSlugs(occasions) {
  return GROUPS.filter((g) => occasions.some((o) => o.group_slug === g.slug)).map((g) => g.slug);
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

// Erhvervsgalleriets sæson for en dato: forår 03-01–05-31, sommer 06-01–08-31, efterår 09-01–11-14, jul 11-15–02-29.
function currentSeason(dato = today()) {
  const md = (parseDate(dato) ? dato : today()).slice(5);
  if (md >= '03-01' && md <= '05-31') return 'foraar';
  if (md >= '06-01' && md <= '08-31') return 'sommer';
  if (md >= '09-01' && md <= '11-14') return 'efteraar';
  return 'jul';
}

// ---------- Budget ----------

const budgetIn = (list, key) => list.find((b) => b.key === key) || null;
const productBudget = (key) => budgetIn(PRODUCT_BUDGETS, key);
const packageBudget = (key) => budgetIn(PACKAGE_BUDGETS, key);

// Ligger varens grundpris i budgetvalget? Uden budgetvalg er alt med; varer uden pris er aldrig i et budget.
function inBudget(item, bucket) {
  if (!bucket) return true;
  return hasPrice(item) && item.price > bucket.min && (bucket.max === null || item.price <= bucket.max);
}

function budgetWhere(where, params, alias, bucket) {
  if (!bucket) return;
  where.push(`${alias}.price > :budgetMin`);
  params.budgetMin = bucket.min;
  if (bucket.max !== null) {
    where.push(`${alias}.price <= :budgetMax`);
    params.budgetMax = bucket.max;
  }
}

// De budgetvalg, der giver resultater blandt varerne – med antallet (count).
function budgetChoices(list, items) {
  return list
    .map((b) => ({ ...b, count: items.filter((i) => inBudget(i, b)).length }))
    .filter((b) => b.count > 0);
}

// ---------- Produkter ----------

function attachProductExtras(db, products, inspirationFn) {
  if (!products.length) return products;
  const inspiration = inspirationFn || inspirationCheck(db);
  const ids = [...new Set(products.map((p) => p.id))].join(',');
  const images = db.all(`SELECT * FROM product_images WHERE product_id IN (${ids}) ORDER BY sort, id`);
  const occ = db.all(
    `SELECT po.product_id, o.id, o.slug, o.name, o.group_slug, o.active FROM product_occasions po JOIN occasions o ON o.id = po.occasion_id
     WHERE po.product_id IN (${ids}) ORDER BY o.sort, o.name`,
  );
  for (const p of products) {
    p.images = images.filter((i) => i.product_id === p.id).map((i) => ({ ...i, inspiration: inspiration(i.url) }));
    p.image = p.images[0] || null;
    p.occasions = occ.filter((o) => o.product_id === p.id);
    p.groups = groupSlugs(p.occasions);
    p.placementLabel = PLACEMENTS[text(p.placement)] || '';
    p.isService = isService(p);
    p.setupLabel = setupLabel(p);
    p.hasPrice = hasPrice(p);
    p.priceText = priceText(p);
    p.periodLabel = periodLabel(p);
    p.priceLabel = priceLabel(p);
    p.extraDayLabel = extraDayLabel(p);
    p.url = `/pynt/${p.slug}`;
    p.weatherLabel = weatherLabel(p);
  }
  return products;
}

// Rækkerne bag en produktliste. Filtrene kan kombineres; et ukendt budget-, gruppe- eller placeringsvalg er ikke et filter –
// og det er en værdi, der ikke er en tekst, heller ikke.
function productRows(db, { occasion, group, placement, budget, featured, includeInactive = false } = {}) {
  const where = [];
  const params = {};
  if (!includeInactive) where.push('p.active = 1');
  if (text(occasion)) {
    where.push('p.id IN (SELECT po.product_id FROM product_occasions po JOIN occasions o ON o.id = po.occasion_id WHERE o.slug = :occasion)');
    params.occasion = occasion;
  }
  if (getGroup(group)) {
    where.push('p.id IN (SELECT po.product_id FROM product_occasions po JOIN occasions o ON o.id = po.occasion_id WHERE o.group_slug = :group)');
    params.group = group;
  }
  if (placement === 'udendoers' || placement === 'indendoers') {
    where.push("(p.placement = :placement OR p.placement = 'begge')");
    params.placement = placement;
  }
  budgetWhere(where, params, 'p', productBudget(budget));
  if (featured) where.push('p.featured = 1');
  return db.all(`SELECT p.* FROM products p ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.sort, p.name`, params);
}

function listProducts(db, filters = {}) {
  return attachProductExtras(db, productRows(db, filters));
}

// Hvilke budgetvalg ville give resultater med de øvrige valg? (Det valgte budget selv tæller ikke med.)
function productBudgetChoices(db, filters = {}) {
  return budgetChoices(PRODUCT_BUDGETS, productRows(db, { ...filters, budget: undefined }));
}

// Én række på slug eller id. Er der givet et slug, gælder det – og et slug, der ikke er en tekst, findes ikke.
function findRow(db, table, { slug, id, includeInactive = false } = {}) {
  const active = includeInactive ? '' : 'AND active = 1';
  if (slug) return text(slug) ? db.get(`SELECT * FROM ${table} WHERE slug = :slug ${active}`, { slug }) : undefined;
  return db.get(`SELECT * FROM ${table} WHERE id = :id ${active}`, { id: rowId(id) });
}

function getProduct(db, by) {
  const row = findRow(db, 'products', by);
  if (!row) return null;
  return attachProductExtras(db, [row])[0];
}

// ---------- Pakker ----------

// Passer pakken til stedet? »inde«: alle dele kan stå inde. »ude«: alle dele kan stå ude. Uden valg passer alt.
function fitsPlace(pkg, sted) {
  const wanted = STED_PLACEMENT[text(sted)];
  if (!wanted) return true;
  return pkg.items.length > 0 && pkg.items.every((i) => i.placement === wanted || i.placement === 'begge');
}

function attachPackageExtras(db, packages) {
  if (!packages.length) return packages;
  const inspiration = inspirationCheck(db);
  const ids = packages.map((p) => p.id).join(',');
  const items = db.all(
    `SELECT p.*, pi.package_id, pi.quantity AS package_qty FROM package_items pi JOIN products p ON p.id = pi.product_id
     WHERE pi.package_id IN (${ids}) ORDER BY p.sort, p.name`,
  );
  attachProductExtras(db, items, inspiration);
  // quantity = antal i pakken; stock = antal på lager
  for (const i of items) { i.stock = i.quantity; i.quantity = i.package_qty; }
  const occ = db.all('SELECT * FROM occasions');
  // Pakkens anledninger. Den primære (packages.occasion_id) sættes forrest længere nede.
  const pkgOcc = db.all(
    `SELECT po.package_id, o.id, o.slug, o.name, o.group_slug, o.active FROM package_occasions po JOIN occasions o ON o.id = po.occasion_id
     WHERE po.package_id IN (${ids}) ORDER BY o.sort, o.name`,
  );
  // Tilvalgets egne tal får alias, så package_addons.quantity ikke overskriver produktets lagerantal (quantity).
  const addons = db.all(
    `SELECT p.*, pa.package_id, pa.label AS addon_label, pa.quantity AS unit_qty, pa.adds_tables, pa.max_count
     FROM package_addons pa JOIN products p ON p.id = pa.product_id
     WHERE pa.package_id IN (${ids}) AND p.active = 1 ORDER BY pa.sort, p.name`,
  );
  attachProductExtras(db, addons, inspiration);
  for (const a of addons) {
    a.addonLabel = a.addon_label || `Tilføj ${lowerFirst(a.name)}`; // »Tilføj bordlys med LED« – ikke »led«
    a.stock = a.quantity; // antal på lager – som på pakkens dele
    a.unitQty = Math.max(1, a.unit_qty); // stk. af produktet pr. valg
    a.addsTables = Math.max(0, a.adds_tables); // ekstra borde pr. valg
    a.maxCount = Math.max(1, a.max_count); // 1 = afkrydsning, >1 = antal-vælger
  }
  for (const pk of packages) {
    pk.items = items.filter((i) => i.package_id === pk.id);
    pk.occasion = occ.find((o) => o.id === pk.occasion_id) || null;
    pk.occasions = pkgOcc.filter((o) => o.package_id === pk.id).map((o) => ({ ...o, primary: o.id === pk.occasion_id }));
    // Den primære anledning hører altid med – også hvis rækken skulle mangle i package_occasions.
    if (pk.occasion && !pk.occasions.some((o) => o.primary)) {
      const { id, slug, name, group_slug, active } = pk.occasion;
      pk.occasions.push({ package_id: pk.id, id, slug, name, group_slug, active, primary: true });
    }
    pk.occasions.sort((a, b) => b.primary - a.primary); // primær først; resten beholder rækkefølgen
    pk.group = pk.occasion ? pk.occasion.group_slug : ''; // den primære anlednings gruppe
    pk.groups = groupSlugs(pk.occasions);
    pk.separatePrice = pk.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    pk.needsPower = pk.items.some((i) => i.needs_power);
    pk.hasPrice = hasPrice(pk);
    pk.allPriced = pk.hasPrice && pk.items.length > 0 && pk.items.every(hasPrice); // forudsætningen for »Spar«
    pk.priceText = priceText(pk);
    pk.periodLabel = periodLabel(pk);
    pk.priceLabel = priceLabel(pk);
    pk.extraDayLabel = extraDayLabel(pk);
    pk.url = `/opsaetninger/${pk.slug}`;
    pk.image = pk.image_url
      ? { url: pk.image_url, alt: pk.image_alt || pk.name, inspiration: inspiration(pk.image_url) }
      : pk.items[0]?.image || null;
    pk.imageAlt = (pk.image && pk.image.alt) || pk.name; // den beskrivelse, siderne skal bruge (image_alt er den rå kolonne)
    pk.addons = addons.filter((a) => a.package_id === pk.id);
    pk.tableAddon = pk.addons.find((a) => a.addsTables > 0) || null; // tilvalget, der giver pynt til flere borde
    pk.weatherproof = pk.items.length > 0 && pk.items.every((i) => i.weatherproof || i.placement === 'indendoers' || i.isService);
    pk.weatherLabel = pk.weatherproof ? WEATHER_RAIN : 'Noget af pynten skal stå i ly – se de enkelte dele';
    pk.setupRequired = pk.items.some((i) => i.setup === 'kraeves');
    pk.setupPossible = pk.items.some((i) => i.setup !== 'ingen');
    pk.sted = { inde: fitsPlace(pk, 'inde'), ude: fitsPlace(pk, 'ude') };
  }
  return packages;
}

// Pakker, der har en anledning, som opfylder betingelsen – enten i package_occasions eller som primær anledning.
const PACKAGE_HAS_OCCASION = (cond) => `(pk.id IN (SELECT po.package_id FROM package_occasions po JOIN occasions o ON o.id = po.occasion_id WHERE ${cond})
  OR pk.occasion_id IN (SELECT o.id FROM occasions o WHERE ${cond}))`;

// Filtrene kan kombineres. »occasion« og »group« gælder alle pakkens anledninger, »primaryGroup« kun den primære.
// Et ukendt budget-, gruppe- eller stedvalg er ikke et filter – og det er en værdi, der ikke er en tekst, heller ikke.
function listPackages(db, { occasion, group, primaryGroup, sted, budget, featured, includeInactive = false } = {}) {
  const where = [];
  const params = {};
  if (!includeInactive) where.push('pk.active = 1');
  if (text(occasion)) {
    where.push(PACKAGE_HAS_OCCASION('o.slug = :occasion'));
    params.occasion = occasion;
  }
  if (getGroup(group)) {
    where.push(PACKAGE_HAS_OCCASION('o.group_slug = :group'));
    params.group = group;
  }
  if (getGroup(primaryGroup)) {
    where.push('pk.occasion_id IN (SELECT o.id FROM occasions o WHERE o.group_slug = :primaryGroup)');
    params.primaryGroup = primaryGroup;
  }
  budgetWhere(where, params, 'pk', packageBudget(budget));
  if (featured) where.push('pk.featured = 1');
  const sql = `SELECT pk.* FROM packages pk ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY pk.sort, pk.name`;
  // Stedet afhænger af pakkens dele og tjekkes derfor, når de er hentet.
  return attachPackageExtras(db, db.all(sql, params)).filter((pk) => fitsPlace(pk, sted));
}

// Hvilke budgetvalg ville give resultater med de øvrige valg? (Det valgte budget selv tæller ikke med.)
function packageBudgetChoices(db, filters = {}) {
  return budgetChoices(PACKAGE_BUDGETS, listPackages(db, { ...filters, budget: undefined }));
}

function getPackage(db, by) {
  const row = findRow(db, 'packages', by);
  if (!row) return null;
  return attachPackageExtras(db, [row])[0];
}

// »Sammenlign med …«: andre pakker med primær anledning i samme gruppe som pakken.
function comparablePackages(db, pkg, { limit = 2 } = {}) {
  if (!pkg || !pkg.group) return [];
  return listPackages(db, { primaryGroup: pkg.group }).filter((p) => p.id !== pkg.id).slice(0, limit);
}

// ---------- Guides ----------

// Trinene gemmes som én tekst: trin adskilt af en tom linje, og første linje i hvert trin er trinets overskrift.
function parseSteps(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((block) => block.split('\n').map((line) => line.trim()).filter(Boolean))
    .filter((lines) => lines.length)
    .map(([heading, ...rest]) => ({ heading, text: rest.join('\n') }));
}

function decorateGuides(db, guides) {
  if (!guides.length) return guides;
  const inspiration = inspirationCheck(db);
  for (const g of guides) {
    g.url = `/inspiration/${g.slug}`;
    g.image = g.image_url ? { url: g.image_url, alt: g.image_alt || g.title, inspiration: inspiration(g.image_url) } : null;
    g.stepList = parseSteps(g.steps); // »steps« er stadig den rå tekst til admin-formularen
  }
  return guides;
}

function listGuides(db, { activeOnly = true, limit } = {}) {
  const rows = db.all(`SELECT * FROM guides ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY sort, title`);
  return decorateGuides(db, limit > 0 ? rows.slice(0, limit) : rows);
}

// Guiden med trin og det, den hører til: den tilknyttede pakke (med dens dele) eller det tilknyttede produkt.
// En skjult eller slettet pakke eller vare følger ikke med.
function getGuide(db, by) {
  const row = findRow(db, 'guides', by);
  if (!row) return null;
  const [guide] = decorateGuides(db, [row]);
  guide.package = guide.package_id ? getPackage(db, { id: guide.package_id }) : null;
  guide.product = guide.product_id ? getProduct(db, { id: guide.product_id }) : null;
  return guide;
}

// Den første aktive guide til en pakke eller et produkt – til linket »Se guiden« på pakkesiden.
function guideFor(db, { packageId, productId } = {}) {
  const column = packageId ? 'package_id' : productId ? 'product_id' : null;
  if (!column) return null;
  const row = db.get(`SELECT * FROM guides WHERE active = 1 AND ${column} = :id ORDER BY sort, title LIMIT 1`, { id: rowId(packageId || productId) });
  return row ? decorateGuides(db, [row])[0] : null;
}

// ---------- Erhvervsgalleri ----------

function decorateShowcase(db, rows) {
  if (!rows.length) return rows;
  const inspiration = inspirationCheck(db);
  const ids = [...new Set(rows.map((r) => r.package_id).filter(Boolean))];
  const packages = ids.length ? attachPackageExtras(db, db.all(`SELECT * FROM packages WHERE active = 1 AND id IN (${ids.join(',')})`)) : [];
  for (const r of rows) {
    r.areaName = AREAS[r.area];
    r.seasonName = SEASONS[r.season];
    // Billedbeskrivelsen: den, der er skrevet til billedet i admin (image_alt). Er den tom, laves den af stedet, sæsonen
    // og billedteksten: »<område> <sæson>: <billedtekst>«, fx »Caféindgang om foråret: Plantekummer …«
    r.alt = text(r.image_alt).trim() || [`${r.areaName} ${SEASON_PHRASES[r.season]}`, r.caption].filter(Boolean).join(': ');
    r.inspiration = inspiration(r.image_url);
    r.package = packages.find((p) => p.id === r.package_id) || null; // opsætningen bag billedet, hvis den findes og er aktiv
  }
  return rows;
}

// Alle galleribilleder grupperet efter område – og inden for området i sæsonernes rækkefølge.
function listShowcase(db) {
  const rows = decorateShowcase(db, db.all('SELECT * FROM showcase').filter((r) => AREAS[r.area] && SEASONS[r.season]));
  return Object.keys(AREAS).map((area) => ({
    area,
    name: AREAS[area],
    rows: Object.keys(SEASONS).map((season) => rows.find((r) => r.area === area && r.season === season)).filter(Boolean),
  }));
}

// Billedet for ét område i én sæson – eller null.
function getShowcase(db, area, season) {
  if (!AREAS[text(area)] || !SEASONS[text(season)]) return null;
  const row = db.get('SELECT * FROM showcase WHERE area = :area AND season = :season', { area, season });
  return row ? decorateShowcase(db, [row])[0] : null;
}

// Opsætningen bag billedet for et område i en sæson – eller null.
function showcasePackage(db, area, season) {
  const row = getShowcase(db, area, season);
  return row ? row.package : null;
}

// ---------- Forsiden ----------

const FRONTPAGE_GROUPS = ['bryllup', 'fest', 'erhverv'];

// »Start med en færdig opsætning«: én pakke for hver af grupperne bryllup, fest og erhverv.
// Pr. gruppe: pakker med primær anledning i gruppen, fremhævede først, derefter rækkefølge.
// Undtagelse for erhverv: har galleriet en pakke for indgangen i den aktuelle sæson, vises den.
// Samme pakke vises aldrig to gange, og en gruppe uden pakker springes over.
function frontpagePackages(db, dato = today()) {
  const seasonal = showcasePackage(db, 'indgang', currentSeason(dato));
  const used = new Set(seasonal ? [seasonal.id] : []);
  const picks = [];
  for (const slug of FRONTPAGE_GROUPS) {
    let pkg = slug === 'erhverv' ? seasonal : null;
    if (!pkg) {
      const candidates = listPackages(db, { primaryGroup: slug }).sort((a, b) => b.featured - a.featured); // stabil: sort og navn bevares
      pkg = candidates.find((p) => !used.has(p.id)) || null;
    }
    if (!pkg) continue;
    used.add(pkg.id);
    picks.push({ group: getGroup(slug), pkg });
  }
  return picks;
}

// »Find efter budget«: kun de budgetvalg, der har pakker.
function frontpageBudgets(db) {
  return packageBudgetChoices(db);
}

module.exports = {
  PLACEMENTS, SETUP_OPTIONS, GROUPS, AREAS, SEASONS, SEASON_PHRASES, PLACES, STEDER, PRODUCT_BUDGETS, PACKAGE_BUDGETS,
  PRICE_ON_REQUEST, PERIOD_ON_REQUEST, hasPrice, priceFor, priceText, periodLabel, priceLabel, extraDayLabel, addonPrice,
  pricesApproved, priceNote, priceNoteBlock, savings, isService,
  INSPIRATION_LABEL, INSPIRATION_TEXT, isSeedImage, isInspiration, inspirationCheck, markInspiration, unmarkInspiration, setInspiration,
  listOccasions, getOccasion, getGroup, groupOf, occasionsInGroup, listGroups, frontpageOccasion, inSeason, currentSeason,
  productBudget, packageBudget, inBudget, productBudgetChoices, packageBudgetChoices,
  listProducts, getProduct, listPackages, getPackage, fitsPlace, comparablePackages,
  parseSteps, listGuides, getGuide, guideFor,
  listShowcase, getShowcase, showcasePackage,
  frontpagePackages, frontpageBudgets,
};
