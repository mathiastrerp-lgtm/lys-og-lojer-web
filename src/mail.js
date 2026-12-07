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
  frontpage_heading: 'Lej dekorationer til fest og erhverv i Roskilde',
  tagline: 'Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.',
  // Forsidens ene store billede
  hero_image: '/img/seed/forside-hero.svg',
  hero_image_alt: 'Langbord i en have om aftenen med lyskæder, borddekorationer og en blomsterbue',
  // Kun bekræftede oplysninger – felterne vises kun, når de er udfyldt i admin.
  email: '',
  phone: '',
  opening_hours: '',
  response_time: '',
  address: 'Roskilde',
  pickup_address: 'Roskilde',
  service_area: 'Roskilde og nærmeste omegn',
  cvr: '',
  // 0 = alle beløb mærkes »Eksempelpris inkl. moms«; 1 = »inkl. moms«
  prices_approved: '0',
  // Sæsonaftalens regneeksempel: pris pr. måned, antal områder og årlige skift
  agreement_price: '1795',
  agreement_areas: '2',
  agreement_shifts: '4',
  about_text: 'Lys og Løjer er et lokalt firma i Roskilde. Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.\n\nDu sender en forespørgsel. Vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Først når du har sagt ja, er der en aftale.',
  date_change_note: 'Skriv til os så tidligt som muligt, hvis datoen ændrer sig. Er pynten ledig på den nye dato, flytter vi gerne bookingen. De præcise vilkår står i dit tilbud.',
  return_note: 'Du afleverer pynten samme sted, som du hentede den, på den sidste dag i lejeperioden. Har vi leveret, henter vi den igen efter aftale. Tør jord og sne af, og pak pynten i de kasser, den kom i.',
  delivery_note: 'Levering kræver et tilbud. Prisen afhænger af adressen.',
  setup_note: 'Opsætning og nedtagning kræver et tilbud. Prisen afhænger af omfanget.',
  deposit_note: 'Depositum betales ved afhentning eller levering og betales tilbage, når pynten er afleveret i god stand.',
  payment_note: 'Du betaler først, når du har sagt ja til vores tilbud. Lejen betales senest ved afhentning eller levering med MobilePay eller bankoverførsel.',
  // Tidligste start (dage fra i dag) og længste lejeperiode (dage)
  min_lead_days: '2',
  max_days: '90',
};

function siteSettings(db) {
  const out = { ...SETTING_DEFAULTS };
  for (const row of db.all('SELECT key, value FROM settings')) out[row.key] = row.value;
  return out;
}

module.exports = { createTransport, createMailer, siteSettings, SETTING_DEFAULTS };
