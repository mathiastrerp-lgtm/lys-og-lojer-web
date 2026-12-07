'use strict';
// Mails. Med SMTP_HOST sat sendes der rigtige mails; ellers gemmes de som filer i data/outbox,
// så hele forløbet kan afprøves uden mailserver.
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const nodemailer = require('nodemailer');

const VIEWS = path.join(__dirname, '..', 'views', 'mails');

function createTransport({ outboxDir }) {
  if (process.env.SMTP_HOST) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  return {
    async sendMail(msg) {
      const info = await transport.sendMail(msg);
      fs.mkdirSync(outboxDir, { recursive: true });
      const file = path.join(outboxDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}.eml`);
      fs.writeFileSync(file, info.message);
      console.log(`[mail] Ingen SMTP sat op – mail til ${msg.to} gemt i ${path.relative(process.cwd(), file)}`);
      return info;
    },
  };
}

function createMailer({ transport, db, helpers }) {
  async function render(name, data) {
    const settings = siteSettings(db);
    const locals = { ...helpers, settings, ...data };
    const html = await ejs.renderFile(path.join(VIEWS, `${name}.ejs`), locals);
    const text = await ejs.renderFile(path.join(VIEWS, `${name}.txt.ejs`), locals);
    return { html, text, settings };
  }

  async function send(name, { to, subject, replyTo, data }) {
    const { html, text, settings } = await render(name, data);
    const from = process.env.MAIL_FROM || `${settings.company_name} <${settings.email}>`;
    try {
      await transport.sendMail({ from, to, subject, html, text, replyTo });
      return true;
    } catch (err) {
      console.error(`[mail] Kunne ikke sende "${subject}" til ${to}:`, err.message);
      return false;
    }
  }

  return {
    async inquiryReceived(inquiry, extra) {
      const settings = siteSettings(db);
      const toCustomer = send('inquiry-customer', {
        to: inquiry.email, replyTo: settings.email,
        subject: `Vi har modtaget din lejeforespørgsel (${inquiry.ref})`, data: { inquiry, ...extra },
      });
      const toShop = send('inquiry-shop', {
        to: process.env.NOTIFY_EMAIL || settings.email, replyTo: inquiry.email,
        subject: `Ny lejeforespørgsel ${inquiry.ref} fra ${inquiry.name}`, data: { inquiry, ...extra },
      });
      return Promise.all([toCustomer, toShop]);
    },
    async inquiryConfirmed(inquiry) {
      return send('inquiry-confirmed', {
        to: inquiry.email, replyTo: siteSettings(db).email,
        subject: `Din leje er bekræftet (${inquiry.ref})`, data: { inquiry },
      });
    },
    async contactMessage(msg) {
      const settings = siteSettings(db);
      return send('contact-shop', {
        to: process.env.NOTIFY_EMAIL || settings.email, replyTo: msg.email,
        subject: `Ny besked fra hjemmesiden: ${msg.topic || 'Kontakt'}`, data: { msg },
      });
    },
  };
}

const SETTING_DEFAULTS = {
  company_name: 'Lys og Løjer',
  frontpage_heading: 'Lej pynt til haven, indgangen og festen',
  tagline: 'Udlejning af pynt til jul, halloween, påske og fest',
  email: 'hej@lysogloejer.dk',
  phone: '12 34 56 78',
  address: 'Roskilde',
  pickup_address: 'Roskilde',
  opening_hours: 'Afhentning og aflevering efter aftale – typisk hverdage kl. 16–19 og lørdag kl. 10–13',
  cvr: '',
  delivery_note: 'Levering beregnes efter afstand. Du får prisen i vores bekræftelse, før noget er aftalt.',
  setup_note: 'Opsætning beregnes efter omfang. Du får prisen i vores bekræftelse.',
  deposit_note: 'Depositum betales ved afhentning eller levering og betales tilbage, når pynten er afleveret i god stand.',
  payment_note: 'Du betaler først, når vi har bekræftet lejen. Lejen betales senest ved afhentning eller levering med MobilePay eller bankoverførsel.',
};

function siteSettings(db) {
  const out = { ...SETTING_DEFAULTS };
  for (const row of db.all('SELECT key, value FROM settings')) out[row.key] = row.value;
  return out;
}

module.exports = { createTransport, createMailer, siteSettings, SETTING_DEFAULTS };
