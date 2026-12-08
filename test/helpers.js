'use strict';
// Fælles hjælpere til testene. Filen hedder ikke *.test.js og køres derfor ikke selv som test.
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

// Testene regner med en fast »i dag«, så frister og sæson er de samme hver gang.
process.env.LYS_TODAY = '2026-11-20';
const { createApp } = require('../src/app');
const { openDb } = require('../src/db');

function setup() {
  const sent = [];
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-test-'));
  const db = openDb(':memory:');
  const app = createApp({
    db, dataDir, adminPassword: 'hemmelig', sessionSecret: 'test',
    transport: { sendMail: async (m) => { sent.push(m); return {}; } },
  });
  return { app, db, sent, agent: request.agent(app) };
}

async function csrfOf(agent, url = '/kontakt') {
  const res = await agent.get(url);
  const m = res.text.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(m, `ingen CSRF-token på ${url}`);
  return m[1];
}

const productId = (db, slug) => db.get('SELECT id FROM products WHERE slug = :slug', { slug }).id;

async function sendInquiry(ctx, { slug = 'oplyst-rensdyr', qty = 1, start = '2026-12-01', end = '2026-12-20', fulfilment = 'levering' } = {}) {
  const { agent, db } = ctx;
  const _csrf = await csrfOf(agent);
  await agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf, kind: 'product', id: productId(db, slug), qty }).expect(302);
  const res = await agent.post('/forespoergsel').type('form').send({
    _csrf, action: 'continue', start, end, fulfilment, address: 'Nissevej 3', postcode: '8000', city: 'Aarhus C',
  });
  return { _csrf, res };
}

module.exports = { setup, csrfOf, productId, sendInquiry };
