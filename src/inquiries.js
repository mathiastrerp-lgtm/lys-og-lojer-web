'use strict';
// Forespørgsler: oprettelse, tilbud, statusskift, lejeperiode og reservationer.
const { requiredByProduct, findConflicts, RESERVING_STATUSES } = require('./availability');
const { cartPeriod, finderContext, clip, facts, contentsText, quoteList } = require('./cart');
const { PRICE_ON_REQUEST, hasPrice, priceFor } = require('./catalog');
const { today, kr, parseDate, rentalDays, period: periodText, plural } = require('./format');

// Forløbet: modtaget → tilbud → bekraeftet → afsluttet. En forespørgsel kan annulleres undervejs.
// Kun bekraeftet og afsluttet reserverer lager (RESERVING_STATUSES i availability.js).
const STATUSES = {
  modtaget: 'Modtaget',
  tilbud: 'Tilbud sendt',
  bekraeftet: 'Bekræftet',
  afsluttet: 'Afsluttet',
  annulleret: 'Annulleret',
};
// Kun en tekst, der står på listen selv, er en status (»constructor« er det ikke).
const isStatus = (status) => typeof status === 'string' && Object.hasOwn(STATUSES, status);
// Et tilbud kan sendes – og sendes igen – indtil kunden har sagt ja.
const OFFER_STATUSES = ['modtaget', 'tilbud'];
// Lejeperioden kan sættes eller rettes, så længe forespørgslen er i gang.
const PERIOD_STATUSES = ['modtaget', 'tilbud', 'bekraeftet'];

// Så lange må kontaktfelterne være (tegn). Navn, mail, telefon og virksomhed ligger også i kundens cookie.
const CONTACT_LIMITS = Object.freeze({ name: 80, email: 120, phone: 30, company: 100, message: 3000 });

// Kontaktoplysningerne i trin 2. Virksomhed tilbydes altid og er påkrævet, når forespørgslen har et forslag til virksomhed.
// onlyAgreement: forespørgslen er udelukkende et forslag til en virksomhed – så siger fejlene »I« i stedet for »du«.
function validateContact(input, { requireCompany = false, onlyAgreement = false } = {}) {
  const errors = {};
  const str = (v) => (typeof v === 'string' ? v : '');
  const name = clip(input.name, CONTACT_LIMITS.name);
  const rawEmail = str(input.email).trim();
  const email = rawEmail.slice(0, CONTACT_LIMITS.email);
  const phone = clip(input.phone, CONTACT_LIMITS.phone);
  const company = clip(input.company, CONTACT_LIMITS.company);
  // Browseren sender linjeskift som to tegn (CR+LF), men tæller dem som ét i feltets maxlength – så tæller vi dem også som ét.
  const message = str(input.message).replace(/\r\n?/g, '\n').trim().slice(0, CONTACT_LIMITS.message);
  if (!name) errors.name = onlyAgreement ? 'Skriv navnet på jeres kontaktperson.' : 'Skriv dit navn.';
  if (rawEmail.length > CONTACT_LIMITS.email) errors.email = `Mailadressen må højst være ${CONTACT_LIMITS.email} tegn.`;
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Skriv en gyldig mailadresse, fx navn@mail.dk.';
  if (phone.replace(/[^\d]/g, '').length < 8) errors.phone = 'Skriv et telefonnummer med mindst 8 cifre.';
  if (requireCompany && !company) errors.company = 'Skriv virksomhedens navn.';
  if (input.accept !== '1') errors.accept = `Sæt flueben for at bekræfte, at ${onlyAgreement ? 'I' : 'du'} ved, hvornår der er en aftale.`;
  return { errors, value: { name, email, phone, company, message } };
}

// Gemmer forespørgslen i én transaktion. Fejler noget, er intet gemt.
//   - Uden kendt dato: start_date = '', end_date = '', days = 0 og kundens tekst i when_text. Sådan en forespørgsel reserverer intet.
//   - Et forslag til virksomhed er en linje med kind = 'agreement'. Er det den eneste linje, er fulfilment = 'aftale'.
//   - Linjer uden pris i kataloget gemmes med needs_quote = 1 og pris 0.
//   - Postnummeret gemmes altid; adresse og by, når kunden har udfyldt dem (ved levering eller til et forslag).
//   - Pakkefinderens valg gemmes kun, når forespørgslen har en pakke – de hører til pakken.
//   - token er afsendelsens engangsnøgle (sendToken i cart.js). Den gemmes sammen med forespørgslen, så et ekstra tryk på
//     »Send forespørgsel« kan genkendes (findBySendToken) i stedet for at give en forespørgsel mere.
function createInquiry(db, { cart, resolved, contact, token = '' }) {
  const hasLines = resolved.lines.length > 0;
  const period = cartPeriod(cart);
  const dated = hasLines && period.days > 0;
  const fulfilment = hasLines ? cart.fulfilment : 'aftale';
  const keepAddress = fulfilment !== 'afhentning';
  const count = (n) => (hasLines && Number.isInteger(n) && n > 0 ? n : null);
  return db.tx(() => {
    const res = db.run(
      `INSERT INTO inquiries (start_date, end_date, days, when_text, fulfilment, address, postcode, city,
         wants_setup, wants_takedown, guests, tables, context,
         name, email, phone, company, message, subtotal, deposit_total)
       VALUES (:start, :end, :days, :whenText, :fulfilment, :address, :postcode, :city,
         :wantsSetup, :wantsTakedown, :guests, :tables, :context,
         :name, :email, :phone, :company, :message, :subtotal, :deposit)`,
      {
        start: dated ? period.start : '', end: dated ? period.end : '', days: dated ? period.days : 0,
        whenText: dated ? '' : String(cart.whenText || ''),
        fulfilment,
        address: keepAddress ? String(cart.address || '') : '',
        postcode: String(cart.postcode || ''),
        city: keepAddress ? String(cart.city || '') : '',
        wantsSetup: hasLines && (cart.wantsSetup || resolved.setupRequired) ? 1 : 0,
        wantsTakedown: hasLines && (cart.wantsTakedown || resolved.setupRequired) ? 1 : 0,
        guests: count(cart.guests), tables: count(cart.tables),
        context: resolved.lines.some((l) => l.kind === 'package') ? finderContext(db, cart.finder) : '',
        name: contact.name, email: contact.email, phone: contact.phone, company: contact.company || '', message: contact.message || '',
        subtotal: resolved.subtotal, deposit: resolved.depositTotal,
      },
    );
    const id = Number(res.lastInsertRowid);
    // Referencen bruger startdatoens år – eller årstallet i dag, når datoen er ukendt. Den ændres aldrig bagefter.
    const year = (dated ? period.start : today()).slice(0, 4);
    const ref = `PV-${year}-${String(id).padStart(4, '0')}`;
    db.run('UPDATE inquiries SET ref = :ref WHERE id = :id', { ref, id });
    const lines = resolved.lines.map((l) => ({
      kind: l.kind, refId: l.id, name: l.name, qty: l.quantity,
      unit: l.needsQuote ? 0 : l.unitPrice, line: l.needsQuote ? 0 : l.linePrice,
      deposit: l.deposit, components: JSON.stringify(l.components), note: '', needsQuote: l.needsQuote ? 1 : 0,
    }));
    if (resolved.agreement) {
      lines.push({
        kind: 'agreement', refId: 0, name: resolved.agreement.name, qty: 1, unit: 0, line: 0, deposit: 0,
        components: '[]', note: resolved.agreement.note, needsQuote: 1,
      });
    }
    for (const l of lines) {
      db.run(
        `INSERT INTO inquiry_items (inquiry_id, kind, ref_id, name, quantity, unit_price, line_price, deposit, components, note, needs_quote)
         VALUES (:id, :kind, :refId, :name, :qty, :unit, :line, :deposit, :components, :note, :needsQuote)`,
        { id, ...l },
      );
    }
    db.run("INSERT INTO status_log (inquiry_id, status, note) VALUES (:id, 'modtaget', 'Sendt fra hjemmesiden')", { id });
    if (token) db.run('INSERT INTO inquiry_tokens (token, inquiry_id) VALUES (:token, :id)', { token: String(token), id });
    return getInquiry(db, id);
  });
}

// Den forespørgsel, der allerede er gemt med denne engangsnøgle – eller null.
function findBySendToken(db, token) {
  if (typeof token !== 'string' || !token) return null;
  const hit = db.get('SELECT inquiry_id FROM inquiry_tokens WHERE token = :token', { token });
  return hit ? getInquiry(db, hit.inquiry_id) : null;
}

// Er forespørgslen urørt, siden kunden sendte den? Kun da er kvitteringen stadig det, kunden sendte: når teamet har sat en
// lejeperiode, sendt et tilbud, bekræftet eller annulleret, viser den gemte forespørgsel noget andet.
function isUntouched(inq) {
  return inq.status === 'modtaget' && inq.log.length <= 1;
}

// Det, kvitteringen viser, bygget af den gemte forespørgsel – samme form som summaryFromCart i cart.js,
// så siden (og mails) kan bruge de samme skabeloner: { onlyAgreement, lines, facts, totals }.
function summaryFromInquiry(inq, { settings = {} } = {}) {
  const rental = inq.items.filter((i) => i.kind !== 'agreement');
  const agreement = inq.items.find((i) => i.kind === 'agreement') || null;
  const hasLines = rental.length > 0;
  const priced = rental.filter((i) => !i.needs_quote);
  const lines = inq.items.map((i) => ({
    kind: i.kind, name: i.name, quantity: i.quantity, needsQuote: !!i.needs_quote,
    priceText: i.kind === 'agreement' ? 'Kræver tilbud' : i.needs_quote ? PRICE_ON_REQUEST : `${i.fromPrice ? 'fra ' : ''}${kr(i.line_price)}`,
    unitText: i.kind === 'agreement' ? '' : i.needs_quote ? PRICE_ON_REQUEST : i.quantity > 1 ? `${i.fromPrice ? 'fra ' : ''}${kr(i.unit_price)} pr. stk.` : '',
    contents: i.kind === 'package' ? contentsText(i.components) : '', note: i.note || '', busy: '',
  }));
  return {
    onlyAgreement: !hasLines && !!agreement,
    lines,
    facts: facts({
      hasLines, start: inq.start_date, end: inq.end_date, days: inq.days, whenText: inq.when_text,
      postcode: inq.postcode, fulfilment: inq.fulfilment, address: inq.address, city: inq.city,
      wantsSetup: !!inq.wants_setup, wantsTakedown: !!inq.wants_takedown, guests: inq.guests, tables: inq.tables,
      pickupAddress: settings.pickup_address || '',
    }),
    totals: {
      hasLines, hasPriced: priced.length > 0, onlyAgreement: !hasLines && !!agreement,
      subtotal: inq.subtotal, from: !!inq.subtotalFrom, days: inq.days, undated: hasLines && !inq.days,
      depositTotal: inq.deposit_total, pickup: inq.fulfilment === 'afhentning',
      quote: quoteList({
        delivery: inq.fulfilment === 'levering', setup: !!inq.wants_setup, takedown: !!inq.wants_takedown,
        agreementName: agreement ? agreement.name : '',
        unpriced: rental.filter((i) => i.needs_quote).map((i) => i.name),
      }),
    },
  };
}

function getInquiry(db, id) {
  const inq = db.get('SELECT * FROM inquiries WHERE id = :id', { id: Number(id) });
  if (!inq) return null;
  return decorate(db, inq);
}

function getInquiryByRef(db, ref) {
  const inq = db.get('SELECT * FROM inquiries WHERE ref = :ref', { ref: String(ref) });
  return inq ? decorate(db, inq) : null;
}

function decorate(db, inq) {
  inq.items = db.all('SELECT * FROM inquiry_items WHERE inquiry_id = :id ORDER BY id', { id: inq.id });
  for (const it of inq.items) it.components = JSON.parse(it.components);
  // Uden kendt dato er prisen en »fra«-pris for de linjer, hvor ekstra dage koster ekstra (samme regel som resolveCart i cart.js).
  // Det slås op i kataloget her, så kvittering, mails og administration siger det samme som oversigten.
  for (const it of inq.items) {
    const item = !inq.days && !it.needs_quote ? catalogItem(db, it) : null;
    it.fromPrice = !!item && item.included_days > 0 && item.extra_day_price > 0;
  }
  inq.subtotalFrom = inq.items.some((it) => it.fromPrice);
  inq.log = db.all('SELECT * FROM status_log WHERE inquiry_id = :id ORDER BY id', { id: inq.id });
  inq.statusLabel = STATUSES[inq.status] || inq.status;
  inq.itemCount = inq.items.reduce((n, i) => n + i.quantity, 0);
  return inq;
}

// Uden filter: nyeste først. Med en status: efter startdato – forespørgsler uden kendt dato kommer sidst.
function listInquiries(db, { status } = {}) {
  const rows = isStatus(status)
    ? db.all("SELECT * FROM inquiries WHERE status = :status ORDER BY start_date = '', start_date, id", { status })
    : db.all('SELECT * FROM inquiries ORDER BY id DESC');
  return rows.map((r) => decorate(db, r));
}

// Bekræftede og afsluttede bookinger, der overlapper perioden – og dem uden lejeperiode (fx en ren sæsonaftale), som ikke
// reserverer noget, men stadig er aftaler, teamet skal kunne se.
function listBookings(db, { from, to }) {
  const reserving = RESERVING_STATUSES.map((s) => `'${s}'`).join(',');
  const dated = db.all(
    `SELECT * FROM inquiries WHERE status IN (${reserving}) AND start_date != '' AND end_date != ''
       AND end_date >= :from AND start_date <= :to ORDER BY start_date = '', start_date, id`, { from, to },
  );
  const undated = db.all(`SELECT * FROM inquiries WHERE status IN (${reserving}) AND (start_date = '' OR end_date = '') ORDER BY id`);
  return { dated: dated.map((r) => decorate(db, r)), undated: undated.map((r) => decorate(db, r)) };
}

function statusCounts(db) {
  const counts = Object.fromEntries(Object.keys(STATUSES).map((s) => [s, 0]));
  for (const r of db.all('SELECT status, COUNT(*) AS n FROM inquiries GROUP BY status')) counts[r.status] = r.n;
  return counts;
}

function conflictsFor(db, inq) {
  const need = requiredByProduct(inq.items.map((i) => ({ quantity: i.quantity, components: i.components })));
  return findConflicts(db, need, inq.start_date, inq.end_date, { excludeInquiryId: inq.id });
}

const hasDates = (inq) => !!parseDate(inq.start_date) && !!parseDate(inq.end_date);
// Har forespørgslen varer, der skal reserveres? (Et forslag til virksomhed har ingen komponenter.)
const hasComponents = (inq) => inq.items.some((i) => i.components.length > 0);
// Er forespørgslen udelukkende et forslag til en virksomhed?
const isOnlyAgreement = (inq) => inq.items.length > 0 && inq.items.every((i) => i.kind === 'agreement');

const NEEDS_DATES = 'Forespørgslen har ingen lejeperiode endnu. Sæt første og sidste dag, før bookingen bekræftes.';

// Skifter status og gemmer de priser og den besked, teamet har skrevet (et felt, der ikke er givet, beholder sin værdi).
//   - En ukendt status afvises.
//   - »Bekræftet« afvises, når datoerne mangler, og mindst én linje har komponenter – og hvis den ville give dobbeltbooking.
//     Det samme gælder ethvert skift til en status, der reserverer lager (også direkte til »Afsluttet«).
//   - log: false springer linjen i historikken over (bruges, når den, der kalder, selv skriver en linje med addLog).
function changeStatus(db, id, status, { note = '', deliveryPrice, setupPrice, takedownPrice, finalTotal, customerNote, log = true } = {}) {
  if (!isStatus(status)) return { ok: false, error: 'Ukendt status.' };
  return db.tx(() => {
    const inq = getInquiry(db, id);
    if (!inq) return { ok: false, error: 'Forespørgslen findes ikke.' };
    if (RESERVING_STATUSES.includes(status)) {
      if (!hasDates(inq) && hasComponents(inq)) return { ok: false, needsDates: true, error: NEEDS_DATES };
      if (!RESERVING_STATUSES.includes(inq.status)) {
        const conflicts = conflictsFor(db, inq);
        if (conflicts.length) return { ok: false, conflicts, error: 'Der er ikke nok ledige i perioden.' };
      }
    }
    db.run(
      `UPDATE inquiries SET status = :status, updated_at = datetime('now'),
         delivery_price = :deliveryPrice, setup_price = :setupPrice, takedown_price = :takedownPrice,
         final_total = :finalTotal, customer_note = :customerNote
       WHERE id = :id`,
      {
        id: inq.id, status,
        deliveryPrice: deliveryPrice === undefined ? inq.delivery_price : deliveryPrice,
        setupPrice: setupPrice === undefined ? inq.setup_price : setupPrice,
        takedownPrice: takedownPrice === undefined ? inq.takedown_price : takedownPrice,
        finalTotal: finalTotal === undefined ? inq.final_total : finalTotal,
        customerNote: customerNote === undefined ? inq.customer_note : customerNote,
      },
    );
    if (log && (status !== inq.status || note)) {
      db.run('INSERT INTO status_log (inquiry_id, status, note) VALUES (:id, :status, :note)', { id: inq.id, status, note });
    }
    return { ok: true, inquiry: getInquiry(db, inq.id), previous: inq.status };
  });
}

// Skriver en linje i historikken med den status, forespørgslen har nu.
function addLog(db, id, note) {
  const row = db.get('SELECT id, status FROM inquiries WHERE id = :id', { id: Number(id) });
  if (!row) return false;
  db.run('INSERT INTO status_log (inquiry_id, status, note) VALUES (:id, :status, :note)', { id: row.id, status: row.status, note: String(note || '') });
  return true;
}

// Gemmer et tilbud: priserne for levering, opsætning og nedtagning, den samlede pris og beskeden til kunden – og sætter
// status til »Tilbud sendt«. Kan gentages, indtil kunden har sagt ja. Mailen og linjen i historikken står den, der kalder, for.
function saveOffer(db, id, { deliveryPrice = null, setupPrice = null, takedownPrice = null, finalTotal = null, customerNote = '' } = {}) {
  const inq = getInquiry(db, id);
  if (!inq) return { ok: false, error: 'Forespørgslen findes ikke.' };
  if (!OFFER_STATUSES.includes(inq.status)) {
    return { ok: false, error: `Der kan ikke sendes et tilbud, når forespørgslen er ${inq.statusLabel.toLowerCase()}.` };
  }
  if (finalTotal === null && !String(customerNote || '').trim()) {
    return { ok: false, errors: { final_total: 'Skriv en samlet pris eller en besked til kunden – ellers er der ikke noget tilbud at sende.' }, error: 'Tilbuddet blev ikke sendt.' };
  }
  return changeStatus(db, id, 'tilbud', { deliveryPrice, setupPrice, takedownPrice, finalTotal, customerNote, log: false });
}

// Den vare i kataloget, en linje peger på – også når varen er skjult på hjemmesiden. Tomt svar, når den er slettet.
function catalogItem(db, line) {
  const table = line.kind === 'package' ? 'packages' : line.kind === 'product' ? 'products' : '';
  if (!table) return null;
  return db.get(`SELECT price, included_days, extra_day_price FROM ${table} WHERE id = :id`, { id: line.ref_id }) || null;
}

// Sætter eller retter lejeperioden (status modtaget, tilbud eller bekræftet). Teamet må fravige hjemmesidens frister:
// det eneste krav er, at sidste dag ikke ligger før første dag.
//   - Datoer og antal dage opdateres. Referencen (PV-ÅÅÅÅ-NNNN; forespørgsler fra før navneskiftet hedder LL-…) ændres aldrig.
//   - Prisen genberegnes for de linjer, hvis vare stadig findes og har en pris. De øvrige røres ikke – svaret siger hvilke.
//   - For en bekræftet booking tjekkes ledigheden i den nye periode uden at tælle bookingen selv; ved konflikt afvises ændringen.
//   - Ændringen skrives i historikken.
// Svar: { ok, inquiry, previous: { start, end, days }, recalculated: [{ name, from, to }], untouched: [{ name, reason }] }
//   eller { ok: false, error, errors?: { start_date, end_date }, conflicts? }.
function setPeriod(db, id, { start, end } = {}) {
  const first = typeof start === 'string' ? start.trim() : '';
  const last = typeof end === 'string' ? end.trim() : '';
  const errors = {};
  if (!first) errors.start_date = 'Vælg første dag.';
  else if (!parseDate(first)) errors.start_date = 'Første dag er ikke en gyldig dato.';
  if (!last) errors.end_date = 'Vælg sidste dag.';
  else if (!parseDate(last)) errors.end_date = 'Sidste dag er ikke en gyldig dato.';
  else if (!errors.start_date && last < first) errors.end_date = 'Sidste dag må ikke ligge før første dag.';
  if (Object.keys(errors).length) return { ok: false, errors, error: 'Lejeperioden blev ikke gemt.' };

  return db.tx(() => {
    const inq = getInquiry(db, id);
    if (!inq) return { ok: false, error: 'Forespørgslen findes ikke.' };
    if (!PERIOD_STATUSES.includes(inq.status)) {
      return { ok: false, error: `Lejeperioden kan ikke ændres, når forespørgslen er ${inq.statusLabel.toLowerCase()}.` };
    }
    if (!inq.items.some((i) => i.kind !== 'agreement')) {
      return { ok: false, error: 'Forespørgslen har ingen varer. Et forslag til virksomhed har ingen lejeperiode.' };
    }
    if (RESERVING_STATUSES.includes(inq.status)) {
      const need = requiredByProduct(inq.items.map((i) => ({ quantity: i.quantity, components: i.components })));
      const conflicts = findConflicts(db, need, first, last, { excludeInquiryId: inq.id });
      if (conflicts.length) {
        return { ok: false, conflicts, error: 'Lejeperioden blev ikke ændret: der er ikke nok ledige i den nye periode.' };
      }
    }

    const days = rentalDays(first, last);
    const recalculated = [];
    const untouched = [];
    for (const line of inq.items) {
      if (line.kind === 'agreement') continue; // forslaget har ingen pris, der afhænger af perioden
      const item = catalogItem(db, line);
      const reason = line.needs_quote ? 'kræver tilbud' : !item ? 'varen findes ikke længere' : !hasPrice(item) ? 'varen har ingen fast pris længere' : '';
      if (reason) {
        untouched.push({ name: line.name, reason });
        continue;
      }
      const unit = priceFor(item, days);
      db.run('UPDATE inquiry_items SET unit_price = :unit, line_price = :total WHERE id = :id', { unit, total: unit * line.quantity, id: line.id });
      recalculated.push({ name: line.name, from: line.line_price, to: unit * line.quantity });
    }
    const subtotal = db.get('SELECT COALESCE(SUM(line_price), 0) AS total FROM inquiry_items WHERE inquiry_id = :id AND needs_quote = 0', { id: inq.id }).total;
    db.run(
      "UPDATE inquiries SET start_date = :first, end_date = :last, days = :days, subtotal = :subtotal, updated_at = datetime('now') WHERE id = :id",
      { first, last, days, subtotal, id: inq.id },
    );

    const now = `${periodText(first, last)} (${plural(days, 'dag', 'dage')})`;
    let note = hasDates(inq) ? `Lejeperioden er ændret fra ${periodText(inq.start_date, inq.end_date)} til ${now}.` : `Lejeperioden er sat til ${now}.`;
    if (subtotal !== inq.subtotal) note += ` Leje i alt: ${kr(inq.subtotal)} → ${kr(subtotal)}`; // »kr.« slutter selv sætningen
    db.run('INSERT INTO status_log (inquiry_id, status, note) VALUES (:id, :status, :note)', { id: inq.id, status: inq.status, note });
    return {
      ok: true, inquiry: getInquiry(db, inq.id),
      previous: { start: inq.start_date, end: inq.end_date, days: inq.days, subtotal: inq.subtotal },
      recalculated, untouched,
    };
  });
}

module.exports = {
  STATUSES, OFFER_STATUSES, PERIOD_STATUSES, CONTACT_LIMITS, isStatus,
  validateContact, createInquiry, findBySendToken, isUntouched, summaryFromInquiry, getInquiry, getInquiryByRef, listInquiries,
  listBookings, statusCounts, conflictsFor, hasDates, hasComponents, isOnlyAgreement, changeStatus, addLog, saveOffer, setPeriod,
};
