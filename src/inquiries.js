'use strict';
// Lejeforespørgsler: oprettelse, statusskift og reservationer.
const { requiredByProduct, findConflicts } = require('./availability');

const STATUSES = {
  modtaget: 'Modtaget',
  bekraeftet: 'Bekræftet',
  afsluttet: 'Afsluttet',
  annulleret: 'Annulleret',
};

function validateContact(input) {
  const errors = {};
  const name = String(input.name || '').trim().slice(0, 120);
  const email = String(input.email || '').trim().slice(0, 200);
  const phone = String(input.phone || '').trim().slice(0, 30);
  const message = String(input.message || '').trim().slice(0, 3000);
  if (!name) errors.name = 'Skriv dit navn.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Skriv en gyldig mailadresse, fx navn@mail.dk.';
  if (phone.replace(/[^\d]/g, '').length < 8) errors.phone = 'Skriv et telefonnummer med mindst 8 cifre.';
  if (input.accept !== '1') errors.accept = 'Sæt flueben for at bekræfte, at du har læst, hvordan lejen foregår.';
  return { errors, value: { name, email, phone, message } };
}

function createInquiry(db, { cart, resolved, contact }) {
  return db.tx(() => {
    const res = db.run(
      `INSERT INTO inquiries (start_date, end_date, days, fulfilment, address, postcode, city, wants_setup,
         name, email, phone, message, subtotal, deposit_total)
       VALUES (:start, :end, :days, :fulfilment, :address, :postcode, :city, :wantsSetup,
         :name, :email, :phone, :message, :subtotal, :deposit)`,
      {
        start: cart.start, end: cart.end, days: resolved.days, fulfilment: cart.fulfilment,
        address: cart.fulfilment === 'levering' ? cart.address : '',
        postcode: cart.fulfilment === 'levering' ? cart.postcode : '',
        city: cart.fulfilment === 'levering' ? cart.city : '',
        wantsSetup: cart.wantsSetup || resolved.setupRequired ? 1 : 0,
        name: contact.name, email: contact.email, phone: contact.phone, message: contact.message,
        subtotal: resolved.subtotal, deposit: resolved.depositTotal,
      },
    );
    const id = Number(res.lastInsertRowid);
    const ref = `LL-${cart.start.slice(0, 4)}-${String(id).padStart(4, '0')}`;
    db.run('UPDATE inquiries SET ref = :ref WHERE id = :id', { ref, id });
    for (const l of resolved.lines) {
      db.run(
        `INSERT INTO inquiry_items (inquiry_id, kind, ref_id, name, quantity, unit_price, line_price, deposit, components)
         VALUES (:id, :kind, :refId, :name, :qty, :unit, :line, :deposit, :components)`,
        {
          id, kind: l.kind, refId: l.id, name: l.name, qty: l.quantity, unit: l.unitPrice, line: l.linePrice,
          deposit: l.deposit, components: JSON.stringify(l.components),
        },
      );
    }
    db.run("INSERT INTO status_log (inquiry_id, status, note) VALUES (:id, 'modtaget', 'Sendt fra hjemmesiden')", { id });
    return getInquiry(db, id);
  });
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
  inq.log = db.all('SELECT * FROM status_log WHERE inquiry_id = :id ORDER BY id', { id: inq.id });
  inq.statusLabel = STATUSES[inq.status] || inq.status;
  inq.itemCount = inq.items.reduce((n, i) => n + i.quantity, 0);
  return inq;
}

function listInquiries(db, { status } = {}) {
  const rows = status && STATUSES[status]
    ? db.all('SELECT * FROM inquiries WHERE status = :status ORDER BY start_date, id', { status })
    : db.all('SELECT * FROM inquiries ORDER BY id DESC');
  return rows.map((r) => decorate(db, r));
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

// Skifter status. Bekræftelse afvises, hvis den ville give dobbeltbooking.
function changeStatus(db, id, status, { note = '', deliveryPrice, setupPrice, finalTotal, customerNote } = {}) {
  if (!STATUSES[status]) return { ok: false, error: 'Ukendt status.' };
  return db.tx(() => {
    const inq = getInquiry(db, id);
    if (!inq) return { ok: false, error: 'Forespørgslen findes ikke.' };
    if (status === 'bekraeftet' && inq.status !== 'bekraeftet' && inq.status !== 'afsluttet') {
      const conflicts = conflictsFor(db, inq);
      if (conflicts.length) return { ok: false, conflicts, error: 'Der er ikke nok ledige i perioden.' };
    }
    db.run(
      `UPDATE inquiries SET status = :status, updated_at = datetime('now'),
         delivery_price = :deliveryPrice, setup_price = :setupPrice, final_total = :finalTotal, customer_note = :customerNote
       WHERE id = :id`,
      {
        id: inq.id, status,
        deliveryPrice: deliveryPrice === undefined ? inq.delivery_price : deliveryPrice,
        setupPrice: setupPrice === undefined ? inq.setup_price : setupPrice,
        finalTotal: finalTotal === undefined ? inq.final_total : finalTotal,
        customerNote: customerNote === undefined ? inq.customer_note : customerNote,
      },
    );
    if (status !== inq.status || note) {
      db.run('INSERT INTO status_log (inquiry_id, status, note) VALUES (:id, :status, :note)', { id: inq.id, status, note });
    }
    return { ok: true, inquiry: getInquiry(db, inq.id), previous: inq.status };
  });
}

module.exports = {
  STATUSES, validateContact, createInquiry, getInquiry, getInquiryByRef, listInquiries, statusCounts, conflictsFor, changeStatus,
};
