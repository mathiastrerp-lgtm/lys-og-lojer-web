'use strict';
// Ledighed: bekræftede (og afsluttede) forespørgsler reserverer det aftalte antal i deres periode.
// En forespørgsel uden kendt dato (start_date = '') reserverer intet, og uden en gyldig periode er svaret altid tomt.
const { addDays, parseDate } = require('./format');

const RESERVING_STATUSES = ['bekraeftet', 'afsluttet'];

// Hvor mange af hvert produkt en række linjer kræver (pakker foldes ud i deres produkter).
function requiredByProduct(lines) {
  const need = new Map();
  for (const line of lines) {
    for (const c of line.components) {
      need.set(c.product_id, (need.get(c.product_id) || 0) + c.quantity * line.quantity);
    }
  }
  return need;
}

// Er begge datoer gyldige? Mangler en af dem, kan der ikke regnes ledighed.
function hasPeriod(start, end) {
  return !!parseDate(start) && !!parseDate(end);
}

// Største antal af hvert produkt, der er reserveret på en enkelt dag i perioden.
// Tomt resultat, når en dato mangler. Rækker uden startdato tæller aldrig med.
function peakReserved(db, start, end, { excludeInquiryId = 0 } = {}) {
  if (!hasPeriod(start, end)) return new Map();
  const inquiries = db.all(
    `SELECT id, start_date, end_date FROM inquiries
     WHERE status IN (${RESERVING_STATUSES.map((s) => `'${s}'`).join(',')})
       AND start_date != '' AND end_date != ''
       AND start_date <= :end AND end_date >= :start AND id != :exclude`,
    { start, end, exclude: excludeInquiryId },
  );
  if (!inquiries.length) return new Map();
  const items = db.all(
    `SELECT inquiry_id, quantity, components FROM inquiry_items WHERE inquiry_id IN (${inquiries.map((i) => i.id).join(',')})`,
  );
  const perInquiry = new Map();
  for (const inq of inquiries) {
    const lines = items
      .filter((it) => it.inquiry_id === inq.id)
      .map((it) => ({ quantity: it.quantity, components: JSON.parse(it.components) }));
    perInquiry.set(inq.id, { inq, need: requiredByProduct(lines) });
  }

  const peak = new Map();
  for (let day = start; day <= end; day = addDays(day, 1)) {
    const dayTotals = new Map();
    for (const { inq, need } of perInquiry.values()) {
      if (inq.start_date <= day && inq.end_date >= day) {
        for (const [pid, qty] of need) dayTotals.set(pid, (dayTotals.get(pid) || 0) + qty);
      }
    }
    for (const [pid, qty] of dayTotals) peak.set(pid, Math.max(peak.get(pid) || 0, qty));
  }
  return peak;
}

// Returnerer de produkter, hvor der ikke er nok ledige i perioden. Tomt resultat, når en dato mangler.
function findConflicts(db, need, start, end, opts = {}) {
  if (!need.size || !hasPeriod(start, end)) return [];
  const reserved = peakReserved(db, start, end, opts);
  const products = db.all(`SELECT id, name, quantity FROM products WHERE id IN (${[...need.keys()].join(',')})`);
  const conflicts = [];
  for (const p of products) {
    const available = Math.max(0, p.quantity - (reserved.get(p.id) || 0));
    const requested = need.get(p.id);
    if (requested > available) conflicts.push({ productId: p.id, name: p.name, requested, available, stock: p.quantity });
  }
  return conflicts;
}

module.exports = { RESERVING_STATUSES, requiredByProduct, peakReserved, findConflicts };
