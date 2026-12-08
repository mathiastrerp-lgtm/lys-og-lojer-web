'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fitPackage } = require('../src/finder');

// En bordbaseret pakke som »Lille festpakke til otte borde« med tilvalget »To ekstra borddekorationer«.
function pakke(over = {}) {
  const addon = { id: 7, name: 'Borddekoration', price: 60, included_days: 0, extra_day_price: 0, unitQty: 2, addsTables: 2, maxCount: 4 };
  return { price: 995, included_days: 0, extra_day_price: 0, tables: 8, addons: [addon], tableAddon: addon, ...over };
}

test('fitPackage: pakken dækker antallet, som den er', () => {
  assert.deepEqual(fitPackage(pakke(), 8), { status: 'daekker', covered: 8, total: 995 });
  assert.equal(fitPackage(pakke(), 3).status, 'daekker');
});

test('fitPackage: ti borde kræver ét bord-tilvalg, og kun det ekstra koster', () => {
  const r = fitPackage(pakke(), 10);
  assert.equal(r.status, 'med-tilvalg');
  assert.equal(r.count, 1);
  assert.equal(r.covered, 10);
  assert.equal(r.extra, 120); // 1 × 2 stk. × 60 kr.
  assert.equal(r.total, 1115);
});

test('fitPackage: ni borde runder op til ét tilvalg, seksten bruger alle fire', () => {
  assert.equal(fitPackage(pakke(), 9).count, 1);
  const r = fitPackage(pakke(), 16);
  assert.equal(r.count, 4);
  assert.equal(r.covered, 16);
  assert.equal(r.total, 995 + 4 * 120);
});

test('fitPackage: flere borde, end tilvalget rækker til, giver »for-mange«', () => {
  assert.deepEqual(fitPackage(pakke(), 17), { status: 'for-mange', covered: 16 });
  assert.deepEqual(fitPackage(pakke({ addons: [], tableAddon: null }), 9), { status: 'for-mange', covered: 8 });
});

test('fitPackage: en pakke uden borde er »uden-borde«; uden et antal fra kunden dækker en bordpakke', () => {
  assert.deepEqual(fitPackage(pakke({ tables: 0 }), 10), { status: 'uden-borde', total: 995 });
  assert.equal(fitPackage(pakke(), 0).status, 'daekker');
  assert.equal(fitPackage(pakke(), 'abc').status, 'daekker');
  assert.equal(fitPackage(pakke(), undefined).covered, 8);
});

test('fitPackage: »Pris efter aftale« giver ingen samlet pris', () => {
  assert.equal(fitPackage(pakke({ price: 0 }), 8).total, null);
  const p = pakke();
  p.tableAddon.price = 0;
  const r = fitPackage(p, 10);
  assert.equal(r.status, 'med-tilvalg');
  assert.equal(r.extra, null);
  assert.equal(r.total, null);
});

test('fitPackage: ekstra dage tæller med, når pakken har en lejeperiode', () => {
  const r = fitPackage(pakke({ included_days: 3, extra_day_price: 100 }), 8, 5);
  assert.equal(r.total, 995 + 2 * 100);
});
