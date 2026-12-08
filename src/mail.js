'use strict';
// Mails og testtilstand.
//
// Afsender  = MAIL_FROM – eller firmanavnet og mailadressen under Indstillinger.
// Modtager  = NOTIFY_EMAIL – eller mailadressen under Indstillinger (teamets besked om nye forespørgsler og beskeder).
// Mangler afsenderen, kan ingen mails sendes. Mangler modtageren, springes teamets mails over.
//
// Testtilstand er slået til, når der mangler en mailserver (SMTP_HOST), en afsender eller en modtager.
// Uden mailserver gemmes mails som .eml-filer i DATA_DIR/outbox, så forløbet kan afprøves – men de tæller som ikke sendt.
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const nodemailer = require('nodemailer');
const { priceNoteBlock, PRICE_ON_REQUEST } = require('./catalog');
const { summaryFromInquiry } = require('./inquiries');
const { kr, plural } = require('./format');

const VIEWS = path.join(__dirname, '..', 'views', 'mails');

// Det, der kan mangle, før siden kan sende mails. Navnene bruges også i banneret i administrationen.
const MISSING = Object.freeze({
  mailserver: 'en mailserver (SMTP_HOST)',
  afsender: 'en afsender (MAIL_FROM eller mailadressen under Indstillinger)',
  modtager: 'en modtager (NOTIFY_EMAIL eller mailadressen under Indstillinger)',
});

const MAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
// Alt, der ender i en mails hoved (emne, navn, adresse), holdes på én linje.
const oneLine = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();

// Så længe venter vi på mailserveren (millisekunder). Uden grænser venter nodemailer i minutter på en server, der ikke svarer.
const SMTP_TIMEOUTS = Object.freeze({ dnsTimeout: 5000, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000 });

// Med SMTP_HOST sat sendes der rigtige mails. Ellers gemmes de som filer – transportlaget er så mærket med outbox = true.
function createTransport({ outboxDir }) {
  if (process.env.SMTP_HOST) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      ...SMTP_TIMEOUTS,
    });
  }
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  return {
    outbox: true,
    async sendMail(msg) {
      const info = await transport.sendMail(msg);
      fs.mkdirSync(outboxDir, { recursive: true });
      const file = path.join(outboxDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}.eml`);
      fs.writeFileSync(file, info.message);
      console.log(`[mail] Testtilstand: ingen mailserver – mailen til ${msg.to} er ikke sendt, men gemt i ${path.relative(process.cwd(), file)}`);
      return info;
    },
  };
}

function senderOf(settings) {
  const env = oneLine(process.env.MAIL_FROM);
  if (env) return env;
  const address = oneLine(settings.email);
  return MAIL_RE.test(address) ? { name: oneLine(settings.company_name), address } : '';
}

function recipientOf(settings) {
  const env = oneLine(process.env.NOTIFY_EMAIL);
  if (env) return env;
  const address = oneLine(settings.email);
  return MAIL_RE.test(address) ? address : '';
}

// »a«, »a og b« eller »a, b og c«
function listText(parts) {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} og ${parts[parts.length - 1]}`;
}

// Teksten til banneret i administrationen: hvad der mangler, og hvad det betyder.
function testModeNote(status) {
  const missing = (status && status.missing) || [];
  if (!missing.length) return 'Testtilstand er slået til. Forespørgsler og beskeder gemmes, men der sendes ingen mails.';
  const what = `Der mangler ${listText(missing.map((m) => MISSING[m] || m))}.`;
  if (missing.length === 1 && missing[0] === 'modtager') {
    return `${what} Kunderne får deres mails, men I får ingen mail om nye forespørgsler og beskeder – se dem her i administrationen.`;
  }
  // Uden mailserver skrives de mails, der kan dannes, i mappen outbox. Uden afsender kan ingen mail dannes; uden modtager kun kundernes.
  let outbox = '';
  if (missing.includes('mailserver') && !missing.includes('afsender')) {
    outbox = missing.includes('modtager')
      ? ' Mails til kunderne gemmes i stedet som filer i mappen outbox.'
      : ' Mails gemmes i stedet som filer i mappen outbox.';
  }
  return `${what} Forespørgsler og beskeder gemmes, men der sendes ingen mails.${outbox}`;
}

// ---------- Det, skabelonerne viser ----------

const OPEN_PERIOD = 'Lejeperioden er ikke fastlagt endnu – den endelige pris står i tilbuddet';

// Oversigten i en mail følger de samme regler som siderne (summaryFromInquiry i inquiries.js):
// uden dato vises »Hvornår: <tekst>« og aldrig »0 dage«, fulfilment »aftale« vises som »Levering og opsætning aftales i forslaget«,
// og en linje, der kræver tilbud, får aldrig et beløb.
//   kind = 'receipt' (kvittering til kunden) | 'team' (besked til teamet) | 'offer' (tilbud) | 'confirmed' (bekræftelse)
function mailView(inquiry, settings, kind) {
  const summary = summaryFromInquiry(inquiry, { settings });
  const t = summary.totals;
  const fromTeam = kind === 'offer' || kind === 'confirmed';
  // I et tilbud og en bekræftelse er prisen på en linje uden fast pris en del af det, teamet har skrevet:
  // den samlede pris eller beskeden. Har teamet ingen af delene skrevet, henvises der ikke til en besked, der ikke findes.
  const quoteText = !fromTeam ? 'Kræver tilbud'
    : inquiry.final_total != null ? 'Indgår i den samlede pris'
      : String(inquiry.customer_note || '').trim() ? 'Se vores besked' : PRICE_ON_REQUEST;
  const lines = summary.lines.map((l) => ({
    title: `${l.kind === 'agreement' ? '' : `${l.quantity} × `}${l.name}`,
    price: l.needsQuote ? quoteText : l.priceText,
    needsQuote: l.needsQuote,
    // »Kræver tilbud« står som et mærke; teamets henvisning til beskeden eller den samlede pris er almindelig tekst.
    mark: l.needsQuote && !fromTeam,
    details: [
      // I bekræftelsen er forslaget blevet til en aftale – dér står kun, hvad den omfatter.
      l.kind === 'agreement' ? (kind === 'confirmed' ? l.note : `Forslag til virksomhed · ${l.note}`) : '',
      !l.needsQuote && l.unitText ? l.unitText : '',
      l.contents ? `Indeholder: ${l.contents}` : '',
    ].filter(Boolean),
  }));

  // Oplysningerne under linjerne. plain = teksten står alene (den begynder selv med det, der ellers ville være ledeteksten).
  const facts = summary.facts.map((f) => {
    const value = kind === 'team' && f.label === 'Afhentning' ? 'Kunden henter selv' : f.value;
    return { label: f.label, value, plain: value.startsWith(f.label) };
  });

  // Beløbene. Kvitteringen og teamets besked viser de kendte priser; tilbud og bekræftelse også dem, teamet har sat.
  const prices = [];
  if (t.hasPriced) {
    const note = t.days ? `for ${plural(t.days, 'dag', 'dage')}` : t.undated && !fromTeam ? OPEN_PERIOD : '';
    // Uden kendt dato er lejen en »fra«-pris, når ekstra dage koster ekstra – som på oversigten.
    prices.push({ label: 'Leje i alt', note, value: `${t.from ? 'fra ' : ''}${kr(t.subtotal)}`, strong: !fromTeam });
  }
  if (fromTeam) {
    if (inquiry.delivery_price != null) prices.push({ label: 'Levering', note: '', value: kr(inquiry.delivery_price) });
    if (inquiry.setup_price != null) prices.push({ label: 'Opsætning', note: '', value: kr(inquiry.setup_price) });
    if (inquiry.takedown_price != null) prices.push({ label: 'Nedtagning', note: '', value: kr(inquiry.takedown_price) });
    if (inquiry.final_total != null) prices.push({ label: 'Samlet pris', note: '', value: kr(inquiry.final_total), strong: true });
  }
  if (t.depositTotal) prices.push({ label: 'Depositum', note: 'Betales særskilt og fås tilbage', value: kr(t.depositTotal) });

  return {
    I: summary.onlyAgreement, // »I« bruges kun, når forespørgslen udelukkende er et forslag til en virksomhed
    hasLines: t.hasLines,
    firstName: oneLine(inquiry.name).split(' ')[0],
    lines,
    facts,
    prices,
    quote: fromTeam ? [] : t.quote,
    // Prismærket står én gang – og kun i kvitteringen. Beløb, teamet selv skriver i et tilbud, mærkes ikke.
    priceNote: kind === 'receipt' && t.hasPriced ? priceNoteBlock(settings) : '',
  };
}

function createMailer({ transport, db, helpers, testMode }) {
  // Et transportlag givet udefra (eller SMTP) er en rigtig mailserver; filerne i outbox er det ikke.
  const hasServer = !transport.outbox;
  const forced = typeof testMode === 'boolean' ? testMode : null;

  // { testMode, missing }: testtilstand, og hvad der mangler ('mailserver', 'afsender', 'modtager').
  // createApp({ testMode: true|false }) tvinger værdien af testMode; listen siger stadig, hvad der faktisk mangler.
  // customerMail siger desuden, om kunderne faktisk får deres mails (mangler kun modtageren, gør de).
  function status(settings = siteSettings(db)) {
    const missing = [];
    if (!hasServer) missing.push('mailserver');
    if (!senderOf(settings)) missing.push('afsender');
    if (!recipientOf(settings)) missing.push('modtager');
    return {
      testMode: forced === null ? missing.length > 0 : forced,
      missing,
      customerMail: hasServer && !missing.includes('afsender') && forced !== true,
    };
  }

  // Sender én mail. Svaret er kun sandt, når mailen faktisk blev afleveret til en rigtig mailserver.
  // Alt – også skabelonerne – ligger inde i try: en fejl i en mail må aldrig give kunden en fejlside.
  async function send(name, { to, subject, replyTo, data, attachments }) {
    let recipient = '';
    try {
      const settings = siteSettings(db);
      const from = senderOf(settings);
      recipient = oneLine(typeof to === 'function' ? to(settings) : to);
      if (!from) {
        console.log(`[mail] Sprunget over (ingen afsender): ${oneLine(subject)}`);
        return false;
      }
      if (!recipient) {
        console.log(`[mail] Sprunget over (ingen modtager): ${oneLine(subject)}`);
        return false;
      }
      // Tvungen testtilstand: siden lover, at der ikke sendes mail – så bliver der heller ikke sendt nogen.
      if (forced === true && hasServer) return false;
      const locals = { ...helpers, settings, ...(typeof data === 'function' ? data(settings) : data) };
      const html = await ejs.renderFile(path.join(VIEWS, `${name}.ejs`), locals);
      const text = await ejs.renderFile(path.join(VIEWS, `${name}.txt.ejs`), locals);
      const reply = oneLine(typeof replyTo === 'function' ? replyTo(settings) : replyTo);
      await transport.sendMail({ from, to: recipient, subject: oneLine(subject), html, text, replyTo: reply || undefined, ...(attachments && attachments.length ? { attachments } : {}) });
      return hasServer;
    } catch (err) {
      console.error(`[mail] Kunne ikke sende »${oneLine(subject)}«${recipient ? ` til ${recipient}` : ''}:`, err.message);
      return false;
    }
  }

  // Kundens svar på en mail skal havne hos teamet.
  const teamAddress = (settings) => recipientOf(settings);
  const your = (inquiry) => (inquiry.items.some((i) => i.kind !== 'agreement') || !inquiry.items.length ? 'din' : 'jeres');
  const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);

  return {
    status,
    testModeNote,

    // Kvittering til kunden og besked til teamet om en ny forespørgsel. Svar: { customer, shop }.
    // extra: { needsPower, conflicts } – conflicts er det, der ser optaget ud i perioden (kun til teamet).
    async inquiryReceived(inquiry, { needsPower = false, conflicts = [] } = {}) {
      const [customer, shop] = await Promise.all([
        send('inquiry-customer', {
          to: inquiry.email, replyTo: teamAddress,
          subject: `Vi har modtaget ${your(inquiry)} forespørgsel (${inquiry.ref})`,
          data: (settings) => ({ inquiry, needsPower: !!needsPower, view: mailView(inquiry, settings, 'receipt') }),
        }),
        send('inquiry-shop', {
          to: teamAddress, replyTo: inquiry.email,
          subject: `Ny forespørgsel ${inquiry.ref} fra ${inquiry.name}`,
          data: (settings) => ({ inquiry, needsPower: !!needsPower, conflicts: conflicts || [], view: mailView(inquiry, settings, 'team') }),
        }),
      ]);
      return { customer, shop };
    },

    // Tilbud til kunden med de priser og den besked, teamet har skrevet. Svar: sand, når mailen blev sendt.
    async inquiryOffer(inquiry) {
      return send('inquiry-offer', {
        to: inquiry.email, replyTo: teamAddress,
        subject: `Tilbud på ${your(inquiry)} forespørgsel (${inquiry.ref})`,
        data: (settings) => ({ inquiry, view: mailView(inquiry, settings, 'offer') }),
      });
    },

    // Bekræftelse til kunden: den endelige aftale. Svar: sand, når mailen blev sendt.
    async inquiryConfirmed(inquiry) {
      return send('inquiry-confirmed', {
        to: inquiry.email, replyTo: teamAddress,
        subject: `${capital(your(inquiry))} booking er bekræftet (${inquiry.ref})`,
        data: (settings) => ({ inquiry, view: mailView(inquiry, settings, 'confirmed') }),
      });
    },

    // Ønske om tilbud fra tilbudsformularen til teamet – med kundens billede af stedet vedhæftet. Svar: sand, når mailen blev sendt.
    // image: { filename, path } eller null.
    async quoteRequest(msg, image = null) {
      return send('quote-shop', {
        to: teamAddress, replyTo: msg.email,
        subject: `Ønske om tilbud: ${msg.topic} – ${msg.typeName}, ${msg.city}`,
        data: { msg },
        attachments: image ? [{ filename: image.filename, path: image.path }] : [],
      });
    },

    // Besked fra kontaktformularen til teamet. Svar: sand, når mailen blev sendt.
    async contactMessage(msg) {
      return send('contact-shop', {
        to: teamAddress, replyTo: msg.email,
        subject: `Ny besked fra hjemmesiden: ${msg.topic || 'Kontakt'}`,
        data: { msg },
      });
    },
  };
}

const SETTING_DEFAULTS = {
  company_name: 'Pyntvognen',
  frontpage_heading: 'Vi pynter op til påske',
  // Teksten under overskriften øverst på forsiden: hvad vi gør for kunden.
  hero_text: 'Fortæl os, hvor du gerne vil have pyntet op, og hvornår det skal stå klar. Vi hjælper dig med at vælge pynt, der passer til stedet. Efter aftale leverer vi, sætter pynten op og henter den igen, når højtiden er forbi.',
  tagline: 'Udlejning af sæsonpynt til private, butikker og virksomheder i Roskilde og omegn.',
  // Forsidens ene store billede
  hero_image: '/img/seed/paaske-indgang.svg',
  hero_image_alt: 'Indgang pyntet op til påske med to store påskeharer, kæmpe påskeæg og plantekummer med påskeliljer og tulipaner',
  // Salgsmailen, som vises på forsiden, ved tilbudsformularen og i bunden af siden.
  sales_email: 'salg@pyntvognen.dk',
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
  // Om os: tre afsnit med hver deres overskrift og to billeder (Admin → Om os)
  about_heading: 'Vi har altid haft en svaghed for højtiderne',
  about_intro: 'Der er noget særligt ved den aften, hvor man tænder julelysene i haven for første gang. Eller når børnene stopper op foran huset til halloween og lige skal samle mod, før de tør gå op til døren. Det er den slags øjeblikke, vi altid har elsket at skabe med pynt.',
  about_team: 'Vi er Mathias, Kenneth og Benjamin Debes. Vi kender hinanden fra brandvæsenet i Roskilde, men vi deler også en glæde ved at gøre noget ekstra ud af højtiderne. Vi kan godt lide at finde på idéerne, få hænderne i arbejdet og se folks reaktion, når det hele står klar.',
  about_heading2: 'Derfor startede vi Pyntvognen',
  about_text: 'Vi synes, det skal være muligt at gå lidt ekstra op i påske, halloween og jul, også når man ikke har et helt skur til pynt. Derfor kan du leje pynten hos os, have glæde af den, mens højtiden står på, og aflevere den igen bagefter. Efter aftale kommer vi og sætter den op – og henter den igen.\n\nOm du vil overraske ungerne, give kunderne noget at kigge på i butiksvinduet eller byde gæsterne velkommen i receptionen, håber vi, du finder noget hos os, der gør højtiden lidt mere særlig.',
  about_image: '/img/seed/om-os-have.svg',
  about_image_alt: 'Have i skumringen med lyskæder i træet, en lysbue over havegangen, lanterner og et lille juletræ',
  about_team_image: '/img/seed/krans.svg',
  about_team_image_alt: 'Julekrans med lys på en hoveddør',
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

module.exports = { createTransport, createMailer, siteSettings, SETTING_DEFAULTS, SMTP_TIMEOUTS, mailView, testModeNote };
