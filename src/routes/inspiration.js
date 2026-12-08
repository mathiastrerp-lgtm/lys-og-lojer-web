'use strict';
const express = require('express');
const catalog = require('../catalog');
const { plural } = require('../format');
const { db } = require('./faelles');

// Inspiration: listen med guides (/inspiration) og den enkelte guide (/inspiration/<adresse>) – designbeskrivelsens afsnit 10.4.
// Guiden er kundens vej fra at læse til at handle: den viser trinene, hvad der skal bruges, og ét tydeligt link videre.

const BUSINESS = 'erhverv';

// Billedbeskrivelser på en side, hvor samme billedfil kan stå flere steder (to guides kan dele et billede):
// første gang får billedet sin beskrivelse, en gentagelse er ren pynt og får alt="" (designbeskrivelsens afsnit 2).
// Kortene (partials/guide-card) bruger funktionen, når siden har den.
function describeOnce() {
  const shown = new Set();
  return (url, alt) => {
    if (shown.has(url)) return '';
    shown.add(url);
    return alt;
  };
}

// Hører guiden til erhverv? Det afgør, hvor linket videre peger hen.
// En pakke hører til den gruppe, dens primære anledning har. Et produkt har ingen primær anledning – det hører kun
// til erhverv, når det ikke også hører til en af de andre grupper. Er pakken eller produktet skjult, følger det ikke
// med på siden, men vi ved stadig, hvem guiden er skrevet til.
function isBusiness(d, guide) {
  if (guide.package_id) {
    const pkg = guide.package || catalog.getPackage(d, { id: guide.package_id, includeInactive: true });
    if (pkg) return pkg.group === BUSINESS;
  }
  if (guide.product_id) {
    const product = guide.product || catalog.getProduct(d, { id: guide.product_id, includeInactive: true });
    if (product) return product.groups.length === 1 && product.groups[0] === BUSINESS;
  }
  return false;
}

// Linket videre – ét pr. guide:
//   erhverv – en guide til virksomheder ender ved formularen »Få forslag til min virksomhed«
//   pakke   – guidens pakke; er pakken til borde, følger antallet med i adressen, så pakkesiden viser »Til 8 borde«
//   finder  – ellers tilbudsformularen (også når guidens pakke er skjult eller slettet)
function onwardLink(guide, business) {
  if (business) {
    return {
      kind: 'erhverv', href: '/erhverv#forslag', label: 'Få forslag til min virksomhed',
      heading: 'Skal vi komme med et forslag?',
      text: 'Fortæl os, hvad det er for et sted, og hvilke sæsoner du vil have pyntet. Det er uforpligtende – du får et tilbud, før noget er aftalt.',
    };
  }
  const pkg = guide.package;
  if (pkg) {
    const borde = Number(pkg.tables) > 0 ? Number(pkg.tables) : 0;
    return {
      kind: 'pakke',
      href: borde ? `${pkg.url}?borde=${borde}` : pkg.url,
      label: borde ? `Se pakken til ${plural(borde, 'bord', 'borde')}` : 'Se pakken',
      tables: borde,
    };
  }
  return {
    kind: 'finder', href: '/tilbud', label: 'Få et tilbud',
    heading: 'Vil du have hjælp til at vælge?',
    text: 'Fortæl os, hvor du gerne vil have pyntet op, og hvornår det skal stå klar, så foreslår vi pynt, der passer til stedet.',
  };
}

// Det lille billede ved pakken eller produktet under »Det skal du bruge«. Er det samme fil som guidens eget billede,
// vises det ikke igen. En pakke uden eget billede låner sin første dels billede – det står allerede i listen over delene.
function thumbOf(item, guide, { own = true } = {}) {
  const image = own && item ? item.image : null;
  if (!image || !image.url) return null;
  return guide.image && guide.image.url === image.url ? null : image;
}

module.exports = function inspirationRoutes() {
  const r = express.Router();

  // ---------- Listen med guides ----------
  // Har ejeren skjult alle guides, er siden stadig en venlig side med veje videre – ikke en fejl.
  r.get('/inspiration', (req, res) => {
    res.render('inspiration', {
      pageTitle: 'Inspiration og guides',
      metaDescription: 'Inspiration og korte guides fra Pyntvognen i Roskilde: trin for trin til at vælge, placere og stille pynten op – hjemme, i butikken og i virksomheden.',
      guides: catalog.listGuides(db(req)),
      altOnce: describeOnce(),
    });
  });

  // ---------- Den enkelte guide ----------
  // En skjult eller ukendt guide findes ikke (404). En guide, hvis pakke eller produkt er skjult eller slettet, vises
  // stadig – uden afsnittet »Det skal du bruge« og med et andet link videre.
  r.get('/inspiration/:slug', (req, res, next) => {
    const d = db(req);
    const guide = catalog.getGuide(d, { slug: req.params.slug });
    if (!guide) return next();
    const business = isBusiness(d, guide);
    const pkg = guide.package;
    // Er produktet allerede en del af pakken, står det i pakkens liste og vises ikke én gang til.
    const product = guide.product && !(pkg && pkg.items.some((i) => i.id === guide.product.id)) ? guide.product : null;
    res.render('guide', {
      pageTitle: guide.title,
      metaDescription: guide.summary || `Guide fra Pyntvognen: ${guide.title}`,
      guide, pkg, product,
      pkgThumb: thumbOf(pkg, guide, { own: !!(pkg && pkg.image_url) }),
      productThumb: thumbOf(product, guide),
      videre: onwardLink(guide, business),
      more: catalog.listGuides(d).filter((g) => g.id !== guide.id).slice(0, 3),
      altOnce: describeOnce(),
    });
  });

  return r;
};

// Til erhvervssiden (src/routes/erhverv.js): findes caféindgangens guide ikke på sin adresse, linkes der til en anden guide til erhverv.
module.exports.isBusiness = isBusiness;
