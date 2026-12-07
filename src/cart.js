'use strict';
// "Min lejeforespørgsel": gemmes i kundens (signerede) cookie, indtil den sendes.
const { getProduct, getPackage, priceFor } = require('./catalog');
const { rentalDays, parseDate, today, addDays, longDate } = require('./format');
const { requiredByProduct, findConflicts } = require('./availability');

const MAX_QTY = 50;

function getCart(req) {
  if (!req.session.cart) req.session.cart = { items: [] };
  return req.session.cart;
}

function cartCount(req) {
  const cart = req.session && req.session.cart;
  return cart ? cart.items.reduce((n, i) => n + i.qty, 0) : 0;
}

function clampQty(q) {
  const n = Math.floor(Number(q));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_QTY);
}

function addItem(cart, kind, id, qty) {
  const existing = cart.items.find((i) => i.kind === kind && i.id === id);
  if (existing) existing.qty = clampQty(existing.qty + qty);
  else cart.items.push({ kind, id, qty: clampQty(qty) });
}

function setQty(cart, kind, id, qty) {
  const item = cart.items.find((i) => i.kind === kind && i.id === id);
  if (item) item.qty = clampQty(qty);
}

function removeItem(cart, kind, id) {
  cart.items = cart.items.filter((i) => !(i.kind === kind && i.id === id));
}

function rules(db) {
  return {
    minLeadDays: Number(db.getSetting('min_lead_days', '2')) || 0,
    maxDays: Number(db.getSetting('max_days', '90')) || 90,
  };
}

function earliestStart(db) {
  return addDays(today(), rules(db).minLeadDays);
}

// Tjek lejeperiode og afhentning/levering. Returnerer fejl pr. felt på dansk.
function validatePeriod(db, input) {
  const errors = {};
  const { minLeadDays, maxDays } = rules(db);
  const start = parseDate(input.start) ? input.start : null;
  const end = parseDate(input.end) ? input.end : null;
  const first = addDays(today(), minLeadDays);
  if (!start) errors.start = 'Vælg den dag, lejen skal starte.';
  else if (start < first) errors.start = `Lejen kan tidligst starte ${longDate(first)}.`;
  if (!end) errors.end = 'Vælg den dag, du afleverer pynten igen.';
  else if (start && end < start) errors.end = 'Slutdatoen skal ligge efter startdatoen.';
  else if (start && rentalDays(start, end) > maxDays) errors.end = `En lejeperiode kan højst vare ${maxDays} dage. Kontakt os for længere leje.`;

  const fulfilment = input.fulfilment === 'levering' ? 'levering' : input.fulfilment === 'afhentning' ? 'afhentning' : null;
  if (!fulfilment) errors.fulfilment = 'Vælg, om du vil hente pynten eller have den leveret.';
  const address = String(input.address || '').trim().slice(0, 200);
  const postcode = String(input.postcode || '').trim().slice(0, 10);
  const city = String(input.city || '').trim().slice(0, 100);
  if (fulfilment === 'levering') {
    if (!address) errors.address = 'Skriv den adresse, vi skal levere til.';
    if (!/^\d{4}$/.test(postcode)) errors.postcode = 'Skriv et postnummer med 4 cifre.';
    if (!city) errors.city = 'Skriv bynavnet.';
  }
  return {
    errors,
    value: {
      start: start || '', end: end || '', fulfilment: fulfilment || '',
      address, postcode, city,
      wantsSetup: input.wants_setup === '1' || input.wants_setup === true,
    },
  };
}

// Slår produkterne op og regner priser ud for den valgte periode.
function resolveCart(db, cart) {
  const days = cart.start && cart.end ? rentalDays(cart.start, cart.end) : 0;
  const lines = [];
  for (const it of cart.items) {
    if (it.kind === 'product') {
      const p = getProduct(db, { id: it.id });
      if (!p) continue;
      lines.push({
        kind: 'product', id: p.id, quantity: it.qty, item: p, name: p.name, url: p.url, image: p.image,
        unitPrice: days ? priceFor(p, days) : p.price, deposit: p.deposit * it.qty,
        components: [{ product_id: p.id, quantity: 1, name: p.name }],
        needsPower: !!p.needs_power, setup: p.setup,
      });
    } else if (it.kind === 'package') {
      const pk = getPackage(db, { id: it.id });
      if (!pk) continue;
      lines.push({
        kind: 'package', id: pk.id, quantity: it.qty, item: pk, name: pk.name, url: pk.url, image: pk.image,
        unitPrice: days ? priceFor(pk, days) : pk.price, deposit: pk.deposit * it.qty,
        components: pk.items.map((i) => ({ product_id: i.id, quantity: i.quantity, name: i.name })),
        needsPower: pk.needsPower,
        setup: pk.items.some((i) => i.setup === 'kraeves') ? 'kraeves' : pk.items.some((i) => i.setup === 'mulig') ? 'mulig' : 'ingen',
      });
    }
  }
  for (const l of lines) l.linePrice = l.unitPrice * l.quantity;
  const subtotal = lines.reduce((s, l) => s + l.linePrice, 0);
  const depositTotal = lines.reduce((s, l) => s + l.deposit, 0);
  return {
    lines, days, subtotal, depositTotal,
    needsPower: lines.some((l) => l.needsPower),
    setupRequired: lines.some((l) => l.setup === 'kraeves'),
    setupPossible: lines.some((l) => l.setup !== 'ingen'),
  };
}

function cartConflicts(db, cart, resolved) {
  if (!cart.start || !cart.end || !resolved.lines.length) return [];
  return findConflicts(db, requiredByProduct(resolved.lines), cart.start, cart.end);
}

module.exports = {
  getCart, cartCount, addItem, setQty, removeItem, clampQty, validatePeriod, resolveCart, cartConflicts, earliestStart, rules,
};
