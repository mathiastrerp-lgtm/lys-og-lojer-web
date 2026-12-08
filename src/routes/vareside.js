'use strict';
const express = require('express');
const catalog = require('../catalog');
const { priceFor } = catalog;
const cartLib = require('../cart');
const finder = require('../finder');
const { requiredByProduct, findConflicts } = require('../availability');
const { db } = require('./faelles');

// Siden for den enkelte vare (/pynt/<slug>) og den enkelte pakke (/opsaetninger/<slug>) – designbeskrivelsens afsnit 7.1 og 7.2.
// Listerne og sammenligningen ligger i katalog.js, som afprøves først.
// Siderne afgør aldrig, om noget kan bookes: ledigheden er en venlig besked (»Ser ledig ud« / »Ser optaget ud«),
// der vises ingen lagerantal, og knappen »Føj til forespørgsel« spærres aldrig.

// Vejen videre, når kunden har flere borde, end pakken kan dække: kontaktformularen med emnet valgt på forhånd.
const FORSLAG_URL = `/kontakt?emne=${encodeURIComponent('Forslag til fest')}`;
// Så mange stk. kan vælges på produktsiden. Tallet har intet med lageret at gøre – det tjekker vi, før vi sender et tilbud.
const QTY_CHOICES = 20;
// Så mange varer vises under »Passer godt sammen med«.
const RELATED_MAX = 4;

// En værdi fra adressen kan være hvad som helst (Express giver en liste for ?a=1&a=2). Kun en tekst er et svar.
const text = (v) => (typeof v === 'string' ? v : '');
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Samme billedfil kan stå flere steder på siden (i galleriet og på et kort længere nede): første gang får billedet sin
// beskrivelse, en gentagelse er ren pynt og får alt="". Kaldes i den rækkefølge, billederne står på siden.
function describeOnce() {
  const shown = new Set();
  return (url, alt) => {
    if (shown.has(url)) return '';
    shown.add(url);
    return alt;
  };
}

// Den periode, siden regner pris og ledighed for.
//   – Står der datoer i adressen (?fra=…&til=…), er det dem, kunden lige har valgt: de tjekkes, og fejl vises ved feltet.
//   – Ellers bruges perioden fra »Min forespørgsel«, hvis kunden kender datoen dér, og den stadig gælder.
//     Gamle datoer bag »Jeg kender ikke datoen endnu« bruges ikke (cartPeriod), og datoer, der er blevet for gamle, vises bare ikke.
// days er 0, når der ikke er en gyldig periode – så vises ingen periodepris, og ingen datoer sendes med videre.
function chosenPeriod(req) {
  const d = db(req);
  const none = { typed: false, start: '', end: '', days: 0, errors: {} };
  if (has(req.query, 'fra') || has(req.query, 'til')) {
    const { errors, value, days } = cartLib.validateDates(d, { start: text(req.query.fra), end: text(req.query.til) });
    return { typed: true, start: value.start, end: value.end, days, errors };
  }
  const period = cartLib.cartPeriod(cartLib.getCart(req));
  if (!period.days || !cartLib.validateDates(d, period).days) return none;
  return { ...none, ...period };
}

// Ser noget af det optaget ud i perioden? true/false – eller null, når vi ikke kan sige det (ingen periode, eller opslaget fejlede).
// Det er kun til en venlig besked og må aldrig stoppe kunden.
function looksBusy(d, need, period, onlyProductId = 0) {
  if (!period.days) return null;
  try {
    const conflicts = findConflicts(d, need, period.start, period.end);
    return onlyProductId ? conflicts.some((c) => c.productId === onlyProductId) : conflicts.length > 0;
  } catch (err) {
    console.error('[vareside] Ledigheden kunne ikke slås op:', err.message);
    return null;
  }
}

// Datovalget på siden (partials/pakke-dato): hvor formularen sendes hen, hvad der skal følge med, og hvad der kom ud af det.
function dateChoice(req, period, { url, hidden, resetUrl, busy }) {
  const d = db(req);
  return {
    action: `${url}#dato`,
    hidden: hidden.filter(([, value]) => value !== '' && value != null),
    period, busy,
    earliest: cartLib.earliestStart(d),
    maxDays: cartLib.rules(d).maxDays,
    // »Nulstil dato« giver kun mening for datoer, kunden har valgt her på siden.
    resetUrl: period.typed ? `${resetUrl}#dato` : '',
  };
}

module.exports = function varesideRoutes() {
  const r = express.Router();

  // ---------- Produktsiden ----------

  // Antal fra adressen (?antal=3): 1–50. Alt andet er 1.
  function qtyFrom(raw) {
    return /^\d{1,2}$/.test(text(raw)) ? cartLib.clampQty(text(raw)) : 1;
  }

  r.get('/pynt/:slug', (req, res, next) => {
    const d = db(req);
    const product = catalog.getProduct(d, { slug: req.params.slug });
    if (!product) return next();

    // En ydelse (fx styling af festlokalet) har ingen lejeperiode: den lægges i forespørgslen som noget, der kræver et tilbud.
    const service = product.isService;
    const period = service ? { typed: false, start: '', end: '', days: 0, errors: {} } : chosenPeriod(req);
    const qty = service ? 1 : qtyFrom(req.query.antal);
    const unit = product.hasPrice ? priceFor(product, period.days) : null;
    const busy = looksBusy(d, new Map([[product.id, qty]]), period);

    const inPackages = catalog.listPackages(d).filter((pk) => pk.items.some((i) => i.id === product.id));
    const related = product.occasions[0]
      ? catalog.listProducts(d, { occasion: product.occasions[0].slug }).filter((p) => p.id !== product.id).slice(0, RELATED_MAX)
      : [];

    // Billederne i galleriet beskrives først; et kort længere nede med samme billedfil får alt="".
    const altOnce = describeOnce();
    for (const img of product.images) altOnce(img.url, img.alt);

    res.render('product', {
      pageTitle: product.name,
      metaDescription: product.summary || product.description.split('\n')[0] || product.name,
      scripts: ['/js/pakke.js'],
      // Perioden ligger i dato.period – »period« er navnet på en hjælper i skabelonerne (src/format.js) og må ikke skygges.
      product, service, qty, unit, altOnce, inPackages, related,
      qtyChoices: Math.max(QTY_CHOICES, qty),
      // Fri passage eller fri plads – efter hvad der står i feltet. Begynder teksten selv med »Fri passage«, står ordene kun i ledeteksten.
      clearanceLabel: /passage/i.test(product.clearance || '') ? 'Fri passage' : 'Fri plads',
      clearanceText: upperFirst(String(product.clearance || '').trim().replace(/^fri passage:?\s+/i, '')),
      from: finder.isFromPrice(product, period.days),
      dato: service ? null : dateChoice(req, period, {
        url: product.url, resetUrl: qty > 1 ? `${product.url}?antal=${qty}` : product.url,
        hidden: [['antal', qty > 1 ? qty : '']], busy,
      }),
    });
  });

  // ---------- Pakkesiden ----------

  // Pakkens adresse med det, der skal følge med rundt: perioden og pakkefinderens valg (borde, anledning, sted).
  function packageUrl(pkg, { period, borde, finderChoice }, { dates = true } = {}) {
    const params = [];
    if (dates && period.days) params.push(`fra=${period.start}`, `til=${period.end}`);
    if (borde) params.push(`borde=${borde}`);
    if (finderChoice && finderChoice.occasion) params.push(`anledning=${finderChoice.occasion}`);
    if (finderChoice && finderChoice.place) params.push(`sted=${finderChoice.place}`);
    return params.length ? `${pkg.url}?${params.join('&')}` : pkg.url;
  }

  r.get('/opsaetninger/:slug', (req, res, next) => {
    const d = db(req);
    const pkg = catalog.getPackage(d, { slug: req.params.slug });
    if (!pkg) return next();
    const cart = cartLib.getCart(req);
    const period = chosenPeriod(req);

    // Fra pakkefinderen: ?borde=N (1–40) forvælger bord-tilvalget, og anledning og sted følger med i forespørgslen.
    // Alt, der ikke er et kendt valg, ses der bort fra.
    const borde = finder.parseTables(req.query.borde).value;
    const finderChoice = cartLib.parseFinder(d, { finder_occasion: text(req.query.anledning), finder_place: text(req.query.sted) });
    const state = { period, borde, finderChoice };

    // Regnestykket: pakken, tilvalgene (bord-tilvalget forvalgt, som fitPackage siger) og summen for perioden.
    const quote = finder.packageQuote(pkg, { borde, dage: period.days });

    // Ledighed – kun til den uforpligtende besked. Pakkens egne dele for sig; hvert tilvalg oven i pakken.
    const need = requiredByProduct([{ quantity: 1, components: pkg.items.map((i) => ({ product_id: i.id, quantity: i.quantity })) }]);
    const busy = looksBusy(d, need, period);
    for (const a of quote.addons) {
      const withAddon = new Map(need);
      withAddon.set(a.addon.id, (withAddon.get(a.addon.id) || 0) + Math.max(1, a.count) * a.addon.unitQty);
      a.busy = looksBusy(d, withAddon, period, a.addon.id) === true;
    }

    // Delene på billedet: enkeltprisen for perioden og prisen for det antal, pakken har.
    const parts = pkg.items.map((i) => {
      const single = i.hasPrice ? priceFor(i, period.days) : null;
      return { item: i, single, sum: single === null ? null : single * i.quantity, from: finder.isFromPrice(i, period.days) };
    });

    // Galleriet: pakkens billede (helheden) og delenes billeder (detaljerne) – samme fil vises kun én gang.
    const seen = new Set();
    const gallery = [pkg.image, ...pkg.items.map((i) => i.image)].filter((img) => img && !seen.has(img.url) && seen.add(img.url));
    const altOnce = describeOnce();
    for (const img of gallery) altOnce(img.url, img.alt);

    const selfUrl = packageUrl(pkg, state);
    const compare = catalog.comparablePackages(d, pkg, { limit: 2 });
    res.render('package', {
      pageTitle: pkg.name,
      metaDescription: pkg.summary || pkg.situation || pkg.name,
      scripts: ['/js/pakke.js'],
      pkg, quote, parts, gallery, altOnce,
      borde, finderChoice,
      fitText: finder.fitText(quote.fit),
      saving: catalog.savings(pkg, res.locals.settings, period.days),
      fulfilment: cart.fulfilment === 'afhentning' || cart.fulfilment === 'levering' ? cart.fulfilment : '',
      back: selfUrl,
      forslagUrl: FORSLAG_URL,
      dato: dateChoice(req, period, {
        url: pkg.url, resetUrl: packageUrl(pkg, state, { dates: false }),
        hidden: [['borde', borde || ''], ['anledning', finderChoice ? finderChoice.occasion : ''], ['sted', finderChoice ? finderChoice.place : '']],
        busy,
      }),
      compare: compare.map((other) => ({ pkg: other, url: `/opsaetninger/sammenlign?p=${pkg.slug}&p=${other.slug}` })),
      compareAll: compare.length > 1 ? `/opsaetninger/sammenlign?p=${[pkg, ...compare].map((p) => p.slug).join('&p=')}` : '',
      guide: catalog.guideFor(d, { packageId: pkg.id }),
    });
  });

  return r;
};
