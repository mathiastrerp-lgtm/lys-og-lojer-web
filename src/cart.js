'use strict';
// »Min forespørgsel«: kundens valg gemmes i den (signerede) cookie, indtil forespørgslen er sendt.
//
// Indholdet i sessionen (req.session.cart):
//   { items: [{ kind: 'product'|'package', id, qty }],          højst 30 linjer
//     dateMode: 'dato'|'senere', start, end, whenText,
//     postcode, fulfilment: 'afhentning'|'levering', address, city,
//     wantsSetup, wantsTakedown, guests, tables,
//     finder: null | { occasion, place },
//     pkgTables: det antal borde, pakkesiden selv har sat (så det kan ryge ud sammen med pakken),
//     token: engangsnøglen til afsendelsen (sættes på oversigten, se sendToken),
//     agreement: null | { place, areas, seasons: [...] } }
//
// Siden afgør aldrig selv, om noget kan bookes. Her samles oplysningerne, og det vises, hvad der kræver et tilbud.
const crypto = require('node:crypto');
const catalog = require('./catalog');
const { getProduct, getPackage, priceFor, hasPrice } = catalog;
const { rentalDays, parseDate, today, addDays, longDate, period: periodText, plural, kr } = require('./format');
const { requiredByProduct, findConflicts } = require('./availability');

const MAX_QTY = 50;
const MAX_LINES = 30;
const LINES_FULL = `En forespørgsel kan højst have ${MAX_LINES} linjer. Fjern en linje, eller skriv resten i beskeden til os.`;
// En periode længere end det her er aldrig gyldig – uanset hvad der står i indstillingerne.
const MAX_PERIOD_DAYS = 366;
// Så lange må de frie tekster i cookien være (tegn). Sammen med 30 linjer holder det cookien under 3.500 bytes.
const LIMITS = Object.freeze({ whenText: 120, address: 100, city: 60 });
const MAX_GUESTS = 5000;
const MAX_TABLES = 500;

const BUSY_NOTE = 'Ser optaget ud i perioden – send alligevel, så foreslår vi et alternativ.';
const AGREEMENT_FULFILMENT = 'Levering og opsætning aftales i forslaget';

// ---------- Små hjælpere ----------

// Kun en tekst er en tekst (Express giver en liste for a=1&a=2).
const text = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

// Klipper en fri tekst til, så den aldrig fylder for meget i cookien: højst `max` tegn og højst 1,5 × `max` bytes.
// Almindelig dansk tekst rammer kun tegngrænsen; grænsen i bytes fanger tekst skrevet udelukkende med tegn, der fylder flere bytes.
function clip(value, max) {
  let out = text(value).replace(/\s+/g, ' ').trim().slice(0, max);
  const maxBytes = Math.floor(max * 1.5);
  while (Buffer.byteLength(out) > maxBytes) out = out.slice(0, -1);
  return out.trim();
}

function clampQty(q) {
  const n = Math.floor(Number(q));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_QTY);
}

// Et valgfrit helt tal fra en formular: null når feltet er tomt, NaN når det ikke er et tal i området.
function optionalCount(value, max) {
  const raw = text(value).trim();
  if (!raw) return null;
  if (!/^\d{1,5}$/.test(raw)) return NaN;
  const n = Number(raw);
  return n >= 1 && n <= max ? n : NaN;
}

// ---------- Indholdet i sessionen ----------

const KINDS = ['product', 'package'];

// Rydder op i det, der ligger i cookien (også en kurv fra en ældre version af siden), så resten af koden kan stole på formen.
function normalize(cart) {
  const c = cart && typeof cart === 'object' ? cart : {};
  c.items = (Array.isArray(c.items) ? c.items : [])
    .filter((i) => i && KINDS.includes(i.kind) && Number.isInteger(i.id) && i.id > 0)
    .slice(0, MAX_LINES)
    .map((i) => ({ kind: i.kind, id: i.id, qty: clampQty(i.qty) }));
  c.dateMode = c.dateMode === 'senere' ? 'senere' : 'dato';
  if (!c.agreement || typeof c.agreement !== 'object') c.agreement = null;
  if (!c.finder || typeof c.finder !== 'object') c.finder = null;
  return c;
}

function getCart(req) {
  req.session.cart = normalize(req.session.cart);
  return req.session.cart;
}

// Gemmer kurven som et nyt objekt, så sessionen med sikkerhed bliver skrevet.
function saveCart(req, cart) {
  req.session.cart = { ...cart };
  return req.session.cart;
}

function emptyCart() {
  return { items: [] };
}

// »Tom« = ingen linjer og intet forslag til virksomhed.
function isEmpty(cart) {
  return !cart || (!(cart.items && cart.items.length) && !cart.agreement);
}

// Antallet ved »Min forespørgsel«: summen af linjernes antal + 1 for et forslag til virksomhed.
function cartCount(req) {
  const cart = req.session && req.session.cart;
  if (!cart) return 0;
  const lines = Array.isArray(cart.items) ? cart.items.reduce((n, i) => n + (Number(i && i.qty) || 0), 0) : 0;
  return lines + (cart.agreement ? 1 : 0);
}

const findItem = (cart, kind, id) => cart.items.find((i) => i.kind === kind && i.id === id);

function hasItem(cart, kind, id) {
  return !!findItem(cart, kind, id);
}

// Er der plads til `extra` nye linjer?
function hasRoom(cart, extra = 1) {
  return cart.items.length + extra <= MAX_LINES;
}

// Lægger en vare i forespørgslen. Findes linjen, lægges antallet oveni. Er der allerede 30 linjer, sker der ingenting,
// og svaret har en dansk besked: { ok: false, error }.
function addItem(cart, kind, id, qty) {
  const existing = findItem(cart, kind, id);
  if (existing) {
    existing.qty = clampQty(existing.qty + clampQty(qty));
    return { ok: true };
  }
  if (!hasRoom(cart)) return { ok: false, error: LINES_FULL };
  cart.items.push({ kind, id, qty: clampQty(qty) });
  return { ok: true };
}

// Sørger for, at der er mindst `qty` af varen (bruges til tilvalg: findes linjen, gælder det største antal).
function ensureItem(cart, kind, id, qty) {
  const existing = findItem(cart, kind, id);
  if (existing) {
    existing.qty = Math.max(existing.qty, clampQty(qty));
    return { ok: true };
  }
  if (!hasRoom(cart)) return { ok: false, error: LINES_FULL };
  cart.items.push({ kind, id, qty: clampQty(qty) });
  return { ok: true };
}

function setQty(cart, kind, id, qty) {
  const item = findItem(cart, kind, id);
  if (item) item.qty = clampQty(qty);
}

function removeItem(cart, kind, id) {
  cart.items = cart.items.filter((i) => !(i.kind === kind && i.id === id));
}

// Pakkefinderens valg og det antal borde, pakkesiden satte, hører til pakken. Er den sidste pakke ude af forespørgslen,
// ryger de med – ellers ville de følge en helt anden forespørgsel. Et antal borde, kunden selv har skrevet, bliver stående.
// Kaldes, efter at formularens felter er lagt i kurven: feltet »Antal borde« sendes med, også når en linje fjernes.
function tidyPackageChoices(cart) {
  if (cart.items.some((i) => i.kind === 'package')) return cart;
  cart.finder = null;
  if (cart.pkgTables != null && cart.tables === cart.pkgTables) cart.tables = null;
  delete cart.pkgTables;
  return cart;
}

// Engangsnøglen til afsendelsen: den samme forespørgsel kan kun gemmes én gang, også når der trykkes to gange på »Send forespørgsel«.
function sendToken(cart) {
  if (!/^[A-Za-z0-9_-]{16}$/.test(text(cart.token))) cart.token = crypto.randomBytes(12).toString('base64url');
  return cart.token;
}

// ---------- Datoer ----------

function rules(db) {
  return {
    minLeadDays: Number(db.getSetting('min_lead_days', '2')) || 0,
    maxDays: Number(db.getSetting('max_days', '90')) || 90,
  };
}

function earliestStart(db) {
  return addDays(today(), rules(db).minLeadDays);
}

// Perioden, der regnes pris og ledighed for: kun når kunden kender datoen, og datoerne hænger sammen.
// Ellers er days = 0. De indtastede datoer bliver liggende i kurven, så kunden kan skifte tilbage.
// Alle, der regner pris eller ledighed, bruger denne. Fristerne fra indstillingerne tjekkes af validateDates.
function cartPeriod(cart) {
  const none = { start: '', end: '', days: 0 };
  if (!cart || cart.dateMode === 'senere') return none;
  if (!parseDate(cart.start) || !parseDate(cart.end) || cart.end < cart.start) return none;
  const days = rentalDays(cart.start, cart.end);
  if (days > MAX_PERIOD_DAYS) return none;
  return { start: cart.start, end: cart.end, days };
}

// Tjekker første og sidste dag mod fristerne (tidligst min_lead_days, højst max_days). Fejl pr. felt på dansk.
// Bruges af trin 1 og af pakke- og produktsidens datotjek. days er 0, når noget er galt.
function validateDates(db, input = {}) {
  const errors = {};
  const { maxDays } = rules(db);
  const rawStart = text(input.start).trim();
  const rawEnd = text(input.end).trim();
  const start = parseDate(rawStart) ? rawStart : '';
  const end = parseDate(rawEnd) ? rawEnd : '';
  const first = earliestStart(db);
  if (!rawStart) errors.start = 'Vælg den dag, lejen skal starte.';
  else if (!start) errors.start = 'Datoen er ikke gyldig. Vælg første dag i kalenderen.';
  else if (start < first) errors.start = `Lejen kan tidligst starte ${longDate(first)}.`;
  if (!rawEnd) errors.end = 'Vælg den dag, du afleverer pynten igen.';
  else if (!end) errors.end = 'Datoen er ikke gyldig. Vælg sidste dag i kalenderen.';
  else if (start && end < start) errors.end = 'Sidste dag kan ikke ligge før første dag.';
  else if (start && rentalDays(start, end) > maxDays) errors.end = `En lejeperiode kan højst vare ${maxDays} dage. Kontakt os for længere leje.`;
  const ok = !Object.keys(errors).length;
  return { errors, value: { start, end }, days: ok ? rentalDays(start, end) : 0 };
}

// ---------- Hvor og hvordan ----------

// Postnummer kræves altid. Med varelinjer skal kunden vælge afhentning eller levering (adresse og by kræves ved levering)
// og kan vælge opsætning og nedtagning. Er forespørgslen kun et forslag til virksomhed, spørges der ikke om afhentning/levering,
// og adresse og by er valgfri. `value` har kun de felter, der blev spurgt om.
function validateDelivery(input = {}, { hasLines = true, hasAgreement = false } = {}) {
  const errors = {};
  const onlyAgreement = !hasLines && hasAgreement;
  const postcode = text(input.postcode).trim().slice(0, 10);
  const address = clip(input.address, LIMITS.address);
  const city = clip(input.city, LIMITS.city);
  if (!postcode) errors.postcode = onlyAgreement ? 'Skriv jeres postnummer.' : 'Skriv dit postnummer.';
  else if (!/^\d{4}$/.test(postcode)) errors.postcode = 'Skriv et postnummer med 4 cifre.';
  const value = { postcode, address, city };
  if (!onlyAgreement) {
    const fulfilment = input.fulfilment === 'levering' ? 'levering' : input.fulfilment === 'afhentning' ? 'afhentning' : '';
    if (!fulfilment) errors.fulfilment = 'Vælg, om du vil hente pynten eller have den leveret.';
    if (fulfilment === 'levering') {
      if (!address) errors.address = 'Skriv den adresse, vi skal levere til.';
      if (!city) errors.city = 'Skriv bynavnet.';
    }
    value.fulfilment = fulfilment;
    value.wantsSetup = input.wants_setup === '1' || input.wants_setup === true;
    value.wantsTakedown = input.wants_takedown === '1' || input.wants_takedown === true;
  }
  return { errors, value };
}

// Hele trin 1 efter tabellen i designbeskrivelsens afsnit 8.2. Fejlnøglerne er feltnavnene:
// start, end, when_text, postcode, fulfilment, address, city, guests, tables.
// `value` er det, der skal gemmes i kurven – også når noget mangler, så det indtastede bevares.
function validateStep1(db, input = {}, { hasLines = true, hasAgreement = false, setupRequired = false } = {}) {
  const errors = {};
  const value = {};
  const rawWhen = text(input.when_text).replace(/\s+/g, ' ').trim();
  value.whenText = clip(rawWhen, LIMITS.whenText);
  const tooLong = rawWhen.length > LIMITS.whenText || value.whenText.length < Math.min(rawWhen.length, LIMITS.whenText);
  if (hasLines) {
    value.dateMode = input.date_mode === 'senere' ? 'senere' : 'dato';
    const dates = validateDates(db, input);
    value.start = dates.value.start;
    value.end = dates.value.end;
    if (value.dateMode === 'dato') Object.assign(errors, dates.errors);
    else if (!value.whenText) errors.when_text = 'Skriv cirka hvornår, fx »en lørdag i maj«.';
    else if (tooLong) errors.when_text = `Skriv højst ${LIMITS.whenText} tegn.`;
  } else if (tooLong) {
    errors.when_text = `Skriv højst ${LIMITS.whenText} tegn.`;
  }

  const delivery = validateDelivery(input, { hasLines, hasAgreement });
  Object.assign(errors, delivery.errors);
  Object.assign(value, delivery.value);

  if (hasLines) {
    const guests = optionalCount(input.guests, MAX_GUESTS);
    const tables = optionalCount(input.tables, MAX_TABLES);
    if (Number.isNaN(guests)) errors.guests = 'Skriv antal gæster som et helt tal, fx 40.';
    if (Number.isNaN(tables)) errors.tables = 'Skriv antal borde som et helt tal, fx 8.';
    value.guests = Number.isNaN(guests) ? null : guests;
    value.tables = Number.isNaN(tables) ? null : tables;
    // Noget af pynten sætter vi altid selv op og tager ned igen.
    if (setupRequired) {
      value.wantsSetup = true;
      value.wantsTakedown = true;
    }
  }
  return { errors, value };
}

// Kurvens indhold med de samme feltnavne som formularen i trin 1 – så en gemt kurv kan tjekkes igen.
function cartInput(cart) {
  return {
    date_mode: cart.dateMode, start: cart.start || '', end: cart.end || '', when_text: cart.whenText || '',
    postcode: cart.postcode || '', fulfilment: cart.fulfilment || '', address: cart.address || '', city: cart.city || '',
    wants_setup: cart.wantsSetup ? '1' : '', wants_takedown: cart.wantsTakedown ? '1' : '',
    guests: cart.guests == null ? '' : String(cart.guests), tables: cart.tables == null ? '' : String(cart.tables),
  };
}

// Det, trin 1 skal tjekke og gemme: det indsendte – og for tekstfelter, formularen slet ikke havde med, det der allerede ligger i kurven.
// Et valg (radio eller afkrydsning), der mangler, betyder »ikke valgt« – undtagen når hele formularen mangler,
// fx ved en knap, der kun fjerner en linje: så bliver alt, som det var.
const TEXT_FIELDS = ['start', 'end', 'when_text', 'postcode', 'address', 'city', 'guests', 'tables'];
const CHOICE_FIELDS = ['date_mode', 'fulfilment', 'wants_setup', 'wants_takedown'];
function mergeInput(cart, body = {}) {
  const stored = cartInput(cart);
  const input = { ...body };
  const hasForm = [...TEXT_FIELDS, 'date_mode', 'fulfilment'].some((key) => body[key] !== undefined);
  for (const key of TEXT_FIELDS) if (input[key] === undefined) input[key] = stored[key];
  if (!hasForm) for (const key of CHOICE_FIELDS) input[key] = stored[key];
  return input;
}

// Den gamle samlede kontrol af periode og afhentning/levering. Beholdt til de sider, der stadig kalder den.
function validatePeriod(db, input = {}) {
  const dates = validateDates(db, input);
  const errors = { ...dates.errors };
  const fulfilment = input.fulfilment === 'levering' ? 'levering' : input.fulfilment === 'afhentning' ? 'afhentning' : '';
  if (!fulfilment) errors.fulfilment = 'Vælg, om du vil hente pynten eller have den leveret.';
  const address = clip(input.address, LIMITS.address);
  const postcode = text(input.postcode).trim().slice(0, 10);
  const city = clip(input.city, LIMITS.city);
  if (fulfilment === 'levering') {
    if (!address) errors.address = 'Skriv den adresse, vi skal levere til.';
    if (!/^\d{4}$/.test(postcode)) errors.postcode = 'Skriv et postnummer med 4 cifre.';
    if (!city) errors.city = 'Skriv bynavnet.';
  }
  return {
    errors,
    value: {
      start: dates.value.start, end: dates.value.end, fulfilment, address, postcode, city,
      wantsSetup: input.wants_setup === '1' || input.wants_setup === true,
    },
  };
}

// ---------- Tal fra pakkesiden og pakkefinderen ----------

// Antal borde fra et skjult felt (pakkesiden) – null, når feltet mangler eller ikke er et tal i området.
function tablesFrom(value) {
  const n = optionalCount(value, MAX_TABLES);
  return Number.isNaN(n) ? null : n;
}

// Pakkefinderens valg (anledning og sted), som pakkesiden sender med. Kun kendte værdier gemmes.
function parseFinder(db, input = {}) {
  const slug = text(input.finder_occasion).trim();
  const occasion = /^[a-z0-9-]{1,40}$/.test(slug) && db.get('SELECT slug FROM occasions WHERE slug = :slug', { slug }) ? slug : '';
  const place = catalog.STEDER[text(input.finder_place)] ? text(input.finder_place) : '';
  return occasion || place ? { occasion, place } : null;
}

// »Fra pakkefinderen: Konfirmation · Indendørs« – til teamet. Tom tekst, når kunden ikke kom fra pakkefinderen.
function finderContext(db, finder) {
  if (!finder) return '';
  const occ = finder.occasion ? db.get('SELECT name FROM occasions WHERE slug = :slug', { slug: text(finder.occasion) }) : null;
  const parts = [occ && occ.name, catalog.STEDER[text(finder.place)]].filter(Boolean);
  return parts.length ? `Fra pakkefinderen: ${parts.join(' · ')}` : '';
}

// ---------- Forslag til virksomhed ----------

const AREA_LABELS = Object.freeze({ 1: '1 område', 2: '2 områder', 3: '3 eller flere områder' });

// Formularen på /erhverv#forslag: type sted, antal områder og en eller flere sæsoner.
function parseAgreement(input = {}) {
  const errors = {};
  const place = catalog.PLACES[text(input.place)] ? text(input.place) : '';
  const areas = Number(text(input.areas));
  const chosen = [].concat(input.seasons === undefined ? [] : input.seasons).map(text);
  const seasons = Object.keys(catalog.SEASONS).filter((s) => chosen.includes(s)); // altid i årets rækkefølge
  if (!place) errors.place = 'Vælg, hvilken type sted det er.';
  if (!AREA_LABELS[areas]) errors.areas = 'Vælg, hvor mange områder vi skal pynte.';
  if (!seasons.length) errors.seasons = 'Vælg mindst én sæson.';
  return { errors, value: { place, areas: AREA_LABELS[areas] ? areas : 0, seasons } };
}

// Det seneste forsøg på et forslag, som ikke kunne gemmes (POST /forespoergsel/aftale lægger det i sessionen).
// Hentes én gang af siden med formularen: { value: { place, areas, seasons }, errors: { place?, areas?, seasons? } } – eller null.
function takeAgreementDraft(req) {
  const draft = req.session && req.session.agreementDraft;
  if (!draft || typeof draft !== 'object') return null;
  delete req.session.agreementDraft;
  return parseAgreement({ place: draft.place, areas: String(draft.areas || ''), seasons: [].concat(draft.seasons || []) });
}

// »Forår, sommer, efterår og jul«
function seasonList(seasons) {
  const names = seasons.map((s) => catalog.SEASONS[s]).filter(Boolean).map((n, i) => (i === 0 ? n : n.toLowerCase()));
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}`;
}

// Forslaget som en linje i forespørgslen. Altid »Kræver tilbud«.
//   navn: »Sæsonaftale med N årlige skift« (to eller flere sæsoner) eller »Engangsudsmykning – <sæson>«
//   note: »Café eller restaurant · 2 områder · Forår, sommer, efterår og jul«
function agreementLine(agreement) {
  if (!agreement) return null;
  const seasons = Object.keys(catalog.SEASONS).filter((s) => [].concat(agreement.seasons || []).includes(s));
  if (!seasons.length) return null;
  const placeLabel = catalog.PLACES[text(agreement.place)] || '';
  const areasLabel = AREA_LABELS[Number(agreement.areas)] || '';
  const seasonsLabel = seasonList(seasons);
  const name = seasons.length >= 2
    ? `Sæsonaftale med ${seasons.length} årlige skift`
    : `Engangsudsmykning – ${catalog.SEASONS[seasons[0]]}`;
  return {
    kind: 'agreement', id: 0, quantity: 1, name,
    note: [placeLabel, areasLabel, seasonsLabel].filter(Boolean).join(' · '),
    needsQuote: true, unitPrice: 0, linePrice: 0, deposit: 0, components: [],
    isSeasonal: seasons.length >= 2, placeLabel, areasLabel, seasonsLabel, seasons,
  };
}

// ---------- Opslag og priser ----------

// Listen »Det kræver et tilbud«: alt uden fast pris. Hver række er { label, detail }.
function quoteList({ delivery = false, setup = false, takedown = false, agreementName = '', unpriced = [] } = {}) {
  const list = [];
  if (delivery) list.push({ label: 'Levering', detail: '' });
  if (setup) list.push({ label: 'Opsætning', detail: '' });
  if (takedown) list.push({ label: 'Nedtagning', detail: '' });
  if (agreementName) list.push({ label: agreementName, detail: 'Forslag til virksomhed' });
  for (const name of unpriced) list.push({ label: name, detail: catalog.PRICE_ON_REQUEST });
  return list;
}

// Slår varerne op og regner de kendte priser ud. Linjer uden pris i kataloget (»Pris efter aftale«) kræver tilbud og tæller 0 kr.
// Uden kendt dato er prisen en »fra«-pris for de varer, hvor ekstra dage koster ekstra.
function resolveCart(db, cart) {
  const { start, end, days } = cartPeriod(cart);
  const lines = [];
  const dropped = [];
  for (const it of cart.items) {
    const isPackage = it.kind === 'package';
    const item = isPackage ? getPackage(db, { id: it.id }) : getProduct(db, { id: it.id });
    if (!item) { // varen er fjernet eller skjult siden sidst – navnet slås op, så kunden kan få at vide, hvad der mangler
      const gone = db.get(`SELECT name FROM ${isPackage ? 'packages' : 'products'} WHERE id = :id`, { id: it.id });
      dropped.push({ kind: it.kind, id: it.id, name: gone ? gone.name : '' });
      continue;
    }
    const priced = hasPrice(item);
    const unitPrice = priced ? priceFor(item, days) : 0;
    lines.push({
      kind: it.kind, id: item.id, quantity: it.qty, item, name: item.name, url: item.url, image: item.image,
      needsQuote: !priced, // afgøres af katalogprisen, ikke af den beregnede periodepris
      unitPrice, linePrice: unitPrice * it.qty,
      fromPrice: priced && !days && item.included_days > 0 && item.extra_day_price > 0,
      deposit: item.deposit * it.qty,
      components: isPackage
        ? item.items.map((i) => ({ product_id: i.id, quantity: i.quantity, name: i.name }))
        : [{ product_id: item.id, quantity: 1, name: item.name }],
      needsPower: isPackage ? item.needsPower : !!item.needs_power,
      setup: isPackage
        ? (item.items.some((i) => i.setup === 'kraeves') ? 'kraeves' : item.items.some((i) => i.setup === 'mulig') ? 'mulig' : 'ingen')
        : item.setup,
    });
  }
  for (const l of lines) {
    l.priceText = l.needsQuote ? catalog.PRICE_ON_REQUEST : `${l.fromPrice ? 'fra ' : ''}${kr(l.linePrice)}`;
    l.unitText = l.needsQuote ? catalog.PRICE_ON_REQUEST : `${l.fromPrice ? 'fra ' : ''}${kr(l.unitPrice)} pr. stk.`;
  }
  const agreement = agreementLine(cart.agreement);
  const hasLines = lines.length > 0;
  const setupRequired = lines.some((l) => l.setup === 'kraeves');
  const wantsSetup = hasLines && (!!cart.wantsSetup || setupRequired);
  const wantsTakedown = hasLines && (!!cart.wantsTakedown || setupRequired);
  const delivery = hasLines && cart.fulfilment === 'levering';
  const priced = lines.filter((l) => !l.needsQuote);
  return {
    lines, agreement, hasLines, dropped,
    onlyAgreement: !hasLines && !!agreement, // så tiltales kunden »I«
    start, end, days,
    subtotal: priced.reduce((s, l) => s + l.linePrice, 0),
    subtotalFrom: priced.some((l) => l.fromPrice),
    hasPriced: priced.length > 0,
    depositTotal: lines.reduce((s, l) => s + l.deposit, 0),
    needsPower: lines.some((l) => l.needsPower),
    setupRequired,
    setupPossible: lines.some((l) => l.setup !== 'ingen'),
    wantsSetup, wantsTakedown, delivery,
    pickup: hasLines && cart.fulfilment === 'afhentning',
    quote: quoteList({
      delivery, setup: wantsSetup, takedown: wantsTakedown,
      agreementName: agreement ? agreement.name : '',
      unpriced: lines.filter((l) => l.needsQuote).map((l) => l.name),
    }),
  };
}

// Det, der ser optaget ud i den valgte periode. Kun til en venlig besked ved linjen – det spærrer aldrig.
// Uden gyldig periode (eller uden kendt dato) er svaret tomt: så tjekker teamet ledigheden.
function cartConflicts(db, cart, resolved) {
  const { start, end, days } = cartPeriod(cart);
  if (!days || !resolved.lines.length) return [];
  if (Object.keys(validateDates(db, { start, end }).errors).length) return [];
  return findConflicts(db, requiredByProduct(resolved.lines), start, end);
}

// Sætter beskeden »Ser optaget ud …« på de linjer, det gælder.
function markBusy(resolved, conflicts) {
  const busy = new Set(conflicts.map((c) => c.productId));
  for (const l of resolved.lines) l.busy = l.components.some((c) => busy.has(c.product_id)) ? BUSY_NOTE : '';
  return resolved;
}

// Beskeden, når noget er taget ud af forespørgslen, fordi det ikke længere kan lejes. `your` er »din« eller »jeres«.
//   »Oplyst rensdyr« kan ikke lejes lige nu og er taget ud af din forespørgsel.
function droppedNote(dropped, your = 'din') {
  if (!dropped || !dropped.length) return '';
  const names = dropped.map((d) => d.name).filter(Boolean).map((n) => `»${n}«`);
  // Uden navn (varen er slettet) – eller så mange, at beskeden ville blive for lang til cookien: så siges det med et tal.
  if (names.length !== dropped.length || names.length > 3) {
    return dropped.length === 1
      ? `En vare kan ikke lejes længere og er taget ud af ${your} forespørgsel.`
      : `${dropped.length} varer kan ikke lejes længere og er taget ud af ${your} forespørgsel.`;
  }
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}`;
  return `${list} kan ikke lejes lige nu og er taget ud af ${your} forespørgsel.`;
}

// ---------- Oversigten (trin 2 – og samme form som kvitteringens, se summaryFromInquiry i inquiries.js) ----------

// Oplysningerne under linjerne: dato eller »hvornår«, postnummer, afhentning/levering, service, gæster og borde.
function facts({ hasLines, start, end, days, whenText, postcode, fulfilment, address, city, wantsSetup, wantsTakedown, guests, tables, pickupAddress }) {
  const list = [];
  if (hasLines && days > 0) list.push({ label: 'Lejeperiode', value: `${periodText(start, end)} (${plural(days, 'dag', 'dage')})` });
  else if (whenText) list.push({ label: 'Hvornår', value: whenText });
  if (postcode) list.push({ label: 'Postnummer', value: postcode });
  const place = [address, [postcode, city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  if (fulfilment === 'levering') list.push({ label: 'Levering til', value: place });
  else if (fulfilment === 'afhentning') list.push({ label: 'Afhentning', value: `Du henter selv${pickupAddress ? ` – ${pickupAddress}` : ''}` });
  else if (fulfilment === 'aftale') {
    list.push({ label: 'Levering og opsætning', value: AGREEMENT_FULFILMENT });
    if (address || city) list.push({ label: 'Adresse', value: place });
  }
  if (wantsSetup) list.push({ label: 'Opsætning', value: 'Ja tak' });
  if (wantsTakedown) list.push({ label: 'Nedtagning', value: 'Ja tak' });
  if (guests) list.push({ label: 'Antal gæster', value: String(guests) });
  if (tables) list.push({ label: 'Antal borde', value: String(tables) });
  return list;
}

// »8 × Borddekoration til ét bord, Velkomstskilt på staffeli«
function contentsText(components) {
  return components.map((c) => (c.quantity > 1 ? `${c.quantity} × ` : '') + c.name).join(', ');
}

// Det, oversigten på trin 2 viser, bygget af kurven. Kvitteringen bygger det samme af den gemte forespørgsel.
function summaryFromCart(cart, resolved, { settings = {} } = {}) {
  const lines = resolved.lines.map((l) => ({
    kind: l.kind, name: l.name, quantity: l.quantity, needsQuote: l.needsQuote,
    priceText: l.priceText, unitText: l.quantity > 1 || l.needsQuote ? l.unitText : '',
    contents: l.kind === 'package' ? contentsText(l.components) : '', note: '', busy: l.busy || '',
  }));
  if (resolved.agreement) {
    lines.push({
      kind: 'agreement', name: resolved.agreement.name, quantity: 1, needsQuote: true,
      priceText: 'Kræver tilbud', unitText: '', contents: '', note: resolved.agreement.note, busy: '',
    });
  }
  const { hasLines } = resolved;
  return {
    onlyAgreement: resolved.onlyAgreement,
    lines,
    facts: facts({
      hasLines, start: resolved.start, end: resolved.end, days: resolved.days,
      whenText: hasLines && resolved.days ? '' : cart.whenText || '',
      postcode: cart.postcode || '',
      fulfilment: hasLines ? cart.fulfilment : 'aftale',
      address: hasLines && cart.fulfilment !== 'levering' ? '' : cart.address || '',
      city: hasLines && cart.fulfilment !== 'levering' ? '' : cart.city || '',
      wantsSetup: resolved.wantsSetup, wantsTakedown: resolved.wantsTakedown,
      guests: hasLines ? cart.guests : null, tables: hasLines ? cart.tables : null,
      pickupAddress: settings.pickup_address || '',
    }),
    totals: totalsOf(resolved),
  };
}

// Tallene til blokken »Kendte priser« og listen »Det kræver et tilbud«.
function totalsOf(resolved) {
  return {
    hasLines: resolved.hasLines, hasPriced: resolved.hasPriced, onlyAgreement: resolved.onlyAgreement,
    subtotal: resolved.subtotal, from: resolved.subtotalFrom, days: resolved.days, undated: resolved.hasLines && !resolved.days,
    depositTotal: resolved.depositTotal, pickup: resolved.pickup, quote: resolved.quote,
  };
}

module.exports = {
  MAX_QTY, MAX_LINES, LINES_FULL, LIMITS, BUSY_NOTE, AGREEMENT_FULFILMENT, AREA_LABELS,
  clip, clampQty,
  getCart, saveCart, emptyCart, isEmpty, cartCount, hasItem, hasRoom, addItem, ensureItem, setQty, removeItem,
  tidyPackageChoices, sendToken, droppedNote,
  rules, earliestStart, cartPeriod, validateDates, validateDelivery, validateStep1, cartInput, mergeInput, validatePeriod,
  tablesFrom, parseFinder, finderContext,
  parseAgreement, takeAgreementDraft, agreementLine, seasonList,
  quoteList, resolveCart, cartConflicts, markBusy,
  facts, contentsText, summaryFromCart, totalsOf,
};
