'use strict';
const catalog = require('../catalog');
const { today } = require('../format');
const { agreementExample, comparisonOf } = require('./erhverv');

// Administration af erhvervssiden (designbeskrivelsens afsnit 9, 3.3, 4.3 og 10.1): de tolv pladser i galleriet
// »Samme sted – fire sæsoner« – tre steder gange fire sæsoner – og sæsonaftalens regneeksempel, som også kan rettes her.
// `r` er administrationens router (kun for den, der er logget ind); `tools` er de fælles værktøjer fra admin.js.
//
// Adresser (alle under /admin):
//   GET  /erhverv                        de tolv pladser som et gitter – og sæsonaftalens regneeksempel
//   POST /erhverv/regneeksempel          gemmer regneeksemplet. Felter: agreement_price, agreement_areas, agreement_shifts
//                                        (de samme indstillinger, som også kan rettes under Indstillinger)
//   GET  /erhverv/<sted>/<sæson>         formularen til én plads
//   POST /erhverv/<sted>/<sæson>         gemmer. Felter: image (fil), image_alt, caption, package_id, inspiration
//   GET  /erhverv/<sted>/<sæson>/fjern   spørger, om billedet skal fjernes (virker uden JavaScript)
//   POST /erhverv/<sted>/<sæson>/fjern   fjerner – kun med bekraeft=1, som siden med spørgsmålet sender med
//
// En plads er en række i tabellen showcase. En tom plads er en række uden billede (image_url = '') eller slet ingen række:
// erhvervssiden viser kun de steder og sæsoner, der har et billede, så en tom plads giver ikke et hul på siden.
// Tegningerne fra demo-indholdet (/img/seed/…) slettes aldrig fra disken og er altid mærket »Inspiration«.

// Så meget må der stå i felterne. En for lang tekst afvises med en besked ved feltet – den bliver ikke bare klippet af.
const LIMITS = { image_alt: 300, caption: 200 };
// Så meget af en for lang tekst vises igen i feltet, så den kan gøres kortere.
const TYPED_MAX = 5000;

// Felterne i den rækkefølge, de står i formularen – til fejloversigten øverst. `id` er det felt, linket hopper til.
const FIELDS = [
  { key: 'image', id: 'image', label: 'Billede' },
  { key: 'image_alt', id: 'image_alt', label: 'Billedbeskrivelse' },
  { key: 'caption', id: 'caption', label: 'Billedtekst' },
  { key: 'package_id', id: 'package_id', label: 'Opsætning' },
];

// Regneeksemplets tre tal – i den rækkefølge, de står i formularen. `what` bruges i fejlbeskeden, `example` er et eksempel på et tal.
const EXAMPLE_FIELDS = [
  { key: 'agreement_price', what: 'prisen pr. måned i hele kroner', example: '1.795' },
  { key: 'agreement_areas', what: 'antallet af områder', example: '2' },
  { key: 'agreement_shifts', what: 'antallet af årlige skift', example: '4' },
];

const tooLong = (what, max, length) => `${what} må højst være ${max} tegn. Du har skrevet ${length}.`;
// Et id fra en formular: et helt tal – alt andet er 0, som ingen række har.
const idOf = (v) => (/^\d{1,9}$/.test(String(v ?? '')) ? Number(v) : 0);
const trimmed = (v) => (typeof v === 'string' ? v.trim() : '');

module.exports = function adminErhverv(r, tools) {
  const { db, str, bool, last, oneOf, isSeedImage } = tools;
  // Et tekstfelt fra formularen. Sendes feltet flere gange, gælder det sidste; alt andet end tekst er et tomt felt.
  const typed = (v, max = TYPED_MAX) => {
    const one = last(v);
    return typeof one === 'string' ? str(one, max) : '';
  };
  // Billedbeskrivelsen og billedteksten står på én linje på erhvervssiden: linjeskift og flere mellemrum bliver til ét mellemrum.
  const oneLine = (v) => typed(v).replace(/\s+/g, ' ').trim();

  // ---------- Pladserne ----------

  // Stedet og sæsonen fra adressen. Kun de tre steder og fire sæsoner fra kataloget findes – alt andet er »Siden findes ikke«.
  // Tjekket står før modtagelsen af filer, så en ukendt adresse aldrig får lagt et billede på disken.
  const known = (req, res, next) => {
    const area = oneOf(catalog.AREAS, req.params.area);
    const season = oneOf(catalog.SEASONS, req.params.season);
    if (!area || !season) return next('route');
    req.place = { area, season };
    next();
  };

  const rowOf = (d, { area, season }) => d.get('SELECT * FROM showcase WHERE area = :area AND season = :season', { area, season }) || null;
  const packagesById = (d) => new Map(d.all('SELECT id, name, active FROM packages').map((p) => [p.id, p]));

  // Det, siderne viser om én plads. `row` er rækken fra kataloget (med billedbeskrivelse og mærke, som erhvervssiden viser dem)
  // eller null. Opsætningen er med, også når den er skjult – så står der »(skjult)« ved den.
  function placeView(area, season, row, packages) {
    const url = row ? trimmed(row.image_url) : '';
    const pkg = row && row.package_id ? packages.get(row.package_id) : null;
    return {
      area, season,
      areaName: catalog.AREAS[area],
      seasonName: catalog.SEASONS[season],
      title: `${catalog.AREAS[area]} – ${catalog.SEASONS[season]}`, // »Caféindgang – Jul«
      url: `/admin/erhverv/${area}/${season}`,
      image: url ? { url, alt: row.alt, inspiration: row.inspiration } : null,
      seed: isSeedImage(url), // en tegning fra demo-indholdet
      imageAlt: row ? trimmed(row.image_alt) : '',
      caption: row ? trimmed(row.caption) : '',
      // Beskrivelsen, når feltet står tomt: »Caféindgang til jul« efterfulgt af billedteksten
      autoAlt: `${catalog.AREAS[area]} ${catalog.SEASON_PHRASES[season]}`,
      packageId: pkg ? pkg.id : null,
      package: pkg ? { id: pkg.id, name: pkg.name, hidden: !pkg.active } : null,
    };
  }

  const onePlace = (d, { area, season }) => placeView(area, season, catalog.getShowcase(d, area, season), packagesById(d));

  // ---------- Gitteret ----------
  // `saved` er pladsen, der lige er gemt eller tømt (»indgang-jul«): beskeden står så ved pladsen i stedet for øverst,
  // og adressen har pladsens anker, så siden åbner dér. `example` er regneeksemplets felter ved en fejl.
  function grid(req, res, { saved = '', example = null } = {}) {
    const d = db(req);
    const packages = packagesById(d);
    const listed = catalog.listShowcase(d);
    const areas = Object.keys(catalog.AREAS).map((area) => {
      const rows = listed.find((a) => a.area === area).rows;
      return {
        area,
        name: catalog.AREAS[area],
        places: Object.keys(catalog.SEASONS).map((season) => placeView(area, season, rows.find((row) => row.season === season) || null, packages)),
      };
    });
    const all = areas.flatMap((a) => a.places);
    const filled = all.filter((p) => p.image);
    // Regneeksemplet og »fra«-prisen, præcis som erhvervssiden læser dem.
    const comparison = comparisonOf(catalog.listPackages(d, { primaryGroup: 'erhverv' }), res.locals.settings);
    // Beskeden om den plads, der lige er gemt, står ved pladsen.
    const flash = res.locals.flash;
    const savedPlace = saved && flash && flash.type === 'success' ? all.find((p) => `${p.area}-${p.season}` === saved) : null;
    if (savedPlace) {
      savedPlace.savedNote = flash.text;
      res.locals.flash = null;
    }
    const exampleNote = saved === 'regneeksempel' && flash && flash.type === 'success' ? flash.text : '';
    if (exampleNote) res.locals.flash = null;
    const settings = res.locals.settings;
    const errors = example ? example.errors : {};
    res.render('admin/erhverv', {
      pageTitle: 'Erhverv',
      areas,
      counts: { total: all.length, filled: filled.length, drawings: filled.filter((p) => p.seed).length },
      currentSeason: catalog.currentSeason(today()),
      example: agreementExample(settings),
      // Felterne til regneeksemplet: det, der blev skrevet (ved en fejl) – ellers det gemte tal eller standarden.
      exampleFields: EXAMPLE_FIELDS.map((f) => {
        const field = tools.settingField(f.key);
        const stored = settings[f.key] !== undefined && settings[f.key] !== null && String(settings[f.key]).trim() !== '' ? String(settings[f.key]) : String(field.standard ?? '');
        return { key: f.key, label: field.label, min: field.min, max: field.max, value: example ? example.values[f.key] : stored, error: errors[f.key] || '' };
      }),
      exampleNote,
      exampleErrors: EXAMPLE_FIELDS.filter((f) => errors[f.key]).map((f) => ({ id: f.key, text: errors[f.key] })),
      cheapest: comparison.cheapest,
    });
  }

  r.get('/erhverv', (req, res) => {
    const saved = typeof req.query.gemt === 'string' && /^[a-z]+(-[a-z]+)?$/.test(req.query.gemt) ? req.query.gemt : '';
    grid(req, res, { saved });
  });

  // ---------- Sæsonaftalens regneeksempel ----------
  // De samme tre indstillinger som under Indstillinger. Et tal kan skrives, som det står på siden (»1.795«), men skal være et
  // helt tal mellem feltets mindste og største værdi – ellers står fejlen ved feltet, og intet gemmes.
  r.post('/erhverv/regneeksempel', tools.verifyCsrf, (req, res) => {
    const d = db(req);
    const body = req.body || {};
    const values = {};
    const errors = {};
    const numbers = {};
    const fmt = (n) => n.toLocaleString('da-DK');
    for (const f of EXAMPLE_FIELDS) {
      const field = tools.settingField(f.key);
      const typedValue = typed(body[f.key], 40);
      values[f.key] = typedValue;
      const n = tools.number(typedValue);
      if (!typedValue) errors[f.key] = `Skriv ${f.what}, fx ${f.example}.`;
      else if (!Number.isFinite(n)) errors[f.key] = `Skriv ${f.what} som et tal, fx ${f.example}.`;
      else if (!Number.isInteger(n)) errors[f.key] = `Skriv et helt tal, fx ${f.example}.`;
      else if (n < field.min || n > field.max) errors[f.key] = `Skriv et tal fra ${fmt(field.min)} til ${fmt(field.max)}.`;
      else numbers[f.key] = n;
    }
    if (Object.keys(errors).length) {
      res.status(422);
      return grid(req, res, { example: { values, errors } });
    }
    d.tx(() => { for (const [key, n] of Object.entries(numbers)) d.setSetting(key, String(n)); });
    req.flash('success', 'Regneeksemplet er gemt og står nu på erhvervssiden.');
    res.redirect('/admin/erhverv?gemt=regneeksempel#regneeksempel');
  });

  // ---------- Formularen ----------

  // Opsætningerne i feltet »Opsætning bag billedet«: erhvervsopsætningerne først, derefter resten. Skjulte er med og mærkes »(skjult)«.
  function packageChoices(d) {
    const all = d.all(`SELECT pk.id, pk.name, pk.active, COALESCE(o.group_slug, '') AS group_slug
                       FROM packages pk LEFT JOIN occasions o ON o.id = pk.occasion_id ORDER BY pk.sort, pk.name, pk.id`);
    return [
      { label: 'Erhvervsopsætninger', packages: all.filter((p) => p.group_slug === 'erhverv') },
      { label: 'Andre opsætninger', packages: all.filter((p) => p.group_slug !== 'erhverv') },
    ].filter((group) => group.packages.length);
  }

  // `values` er det, felterne viser: ved en fejl det, der blev skrevet – ellers det, der er gemt.
  function placeForm(req, res, place, { values = null, errors = {} } = {}) {
    const d = db(req);
    res.render('admin/erhverv-plads', {
      pageTitle: place.title,
      place, errors, limits: LIMITS,
      errorList: FIELDS.filter((f) => errors[f.key]).map((f) => ({ ...f, text: errors[f.key] })),
      values: values || {
        image_alt: place.imageAlt,
        caption: place.caption,
        package_id: place.packageId ? String(place.packageId) : '',
        // Fluebenet gælder kun et billede, der er uploadet – tegningerne er altid mærket.
        inspiration: !!place.image && !place.seed && place.image.inspiration,
      },
      groups: packageChoices(d),
    });
  }

  r.get('/erhverv/:area/:season', known, (req, res) => {
    placeForm(req, res, onePlace(db(req), req.place));
  });

  // ---------- Gem ----------
  r.post('/erhverv/:area/:season', known, tools.upload({ image: 1 }), (req, res, next) => {
    const d = db(req);
    const body = req.body || {};
    const existing = rowOf(d, req.place);
    const oldImage = existing ? trimmed(existing.image_url) : '';
    const errors = {};

    // Billedet: et nyt upload erstatter det gamle; ellers bliver det gamle stående. En plads uden billede kan ikke gemmes.
    const file = tools.filesFor(req, 'image')[0];
    const wrongType = !file && (req.rejectedFiles || []).includes('image');
    const imageUrl = file ? tools.fileUrl(file) : oldImage;
    if (wrongType) errors.image = 'Filen er ikke et billede, vi kan vise. Vælg en JPG-, PNG- eller WebP-fil.';
    else if (!imageUrl) errors.image = 'Vælg et billede. Pladsen vises først på erhvervssiden, når den har et billede.';

    // Beskrivelsen til dem, der ikke kan se billedet. Et uploadet billede skal have sin egen; til en tegning må feltet stå tomt,
    // og så laves beskrivelsen af stedet, sæsonen og billedteksten.
    const imageAlt = oneLine(body.image_alt);
    const ownImage = !!imageUrl && !isSeedImage(imageUrl);
    if (imageAlt.length > LIMITS.image_alt) errors.image_alt = tooLong('Billedbeskrivelsen', LIMITS.image_alt, imageAlt.length);
    else if (ownImage && !imageAlt) errors.image_alt = 'Beskriv kort, hvad billedet viser.';
    // Tegningens beskrivelse hører til tegningen – et eget billede skal have sin egen.
    else if (file && isSeedImage(oldImage) && imageAlt === trimmed(existing.image_alt)) errors.image_alt = 'Beskrivelsen hører til tegningen. Skriv, hvad dit eget billede viser.';

    const caption = oneLine(body.caption);
    if (caption.length > LIMITS.caption) errors.caption = tooLong('Billedteksten', LIMITS.caption, caption.length);

    // Opsætningen bag billedet: en af dem, der findes (også en skjult) – eller ingen.
    const chosen = typed(body.package_id, 20);
    const pkg = idOf(chosen) ? d.get('SELECT id, name, active FROM packages WHERE id = :id', { id: idOf(chosen) }) : null;
    if (chosen && !pkg) errors.package_id = 'Opsætningen findes ikke længere. Vælg en anden – eller »Ingen opsætning«.';

    const inspiration = !!bool(last(body.inspiration));

    if (Object.keys(errors).length) {
      // Det uploadede billede slettes igen, og det, der blev skrevet, bliver stående i felterne.
      if (tools.discardUploads(req, {}).files && !errors.image) errors.image = 'Billedet blev ikke gemt – vælg det igen.';
      res.status(422);
      return placeForm(req, res, onePlace(d, req.place), { errors, values: { image_alt: imageAlt, caption, package_id: chosen, inspiration } });
    }

    const data = { image_url: imageUrl, image_alt: imageAlt, caption, package_id: pkg ? pkg.id : null };
    const replaced = oldImage && oldImage !== imageUrl ? oldImage : '';
    try {
      d.tx(() => {
        if (existing) {
          d.run('UPDATE showcase SET image_url = :image_url, image_alt = :image_alt, caption = :caption, package_id = :package_id WHERE id = :id', { ...data, id: existing.id });
        } else {
          d.run('INSERT INTO showcase (area, season, image_url, image_alt, caption, package_id) VALUES (:area, :season, :image_url, :image_alt, :caption, :package_id)', { ...req.place, ...data });
        }
        // Inspirationsmærket følger billedet: det gamle billedes mærke ryddes væk, og fluebenet gælder det billede, der står nu.
        // Tegningerne fra demo-indholdet er altid mærket og får ingen række.
        if (replaced) catalog.unmarkInspiration(d, replaced);
        if (ownImage) catalog.setInspiration(d, imageUrl, inspiration);
      });
    } catch (err) {
      // Blev pladsen ikke gemt, skal det nye billede heller ikke ligge tilbage.
      tools.discardUploads(req, {});
      return next(err);
    }
    // Det gamle billede slettes først, når pladsen er gemt. Tegningerne i /img/seed/ slettes aldrig (kun filer under /uploads/).
    if (replaced) tools.removeUpload(req, replaced);

    const title = `${catalog.AREAS[req.place.area]} – ${catalog.SEASONS[req.place.season]}`;
    let message = !file ? `${title} er gemt.` : oldImage ? `Billedet til ${title} er skiftet.` : `Billedet til ${title} er gemt og vises nu på erhvervssiden.`;
    if (pkg && !pkg.active) message += ` Opsætningen »${pkg.name}« er skjult, så billedet får ikke linket »Se opsætningen«, før den vises igen.`;
    req.flash('success', message);
    res.redirect(`/admin/erhverv?gemt=${req.place.area}-${req.place.season}#${req.place.area}-${req.place.season}`);
  });

  // ---------- Fjern billedet ----------
  // Først et spørgsmål på sin egen side – så virker det også uden JavaScript. Selve fjernelsen kræver feltet bekraeft=1,
  // som kun siden med spørgsmålet sender med.
  r.get('/erhverv/:area/:season/fjern', known, (req, res) => {
    const place = onePlace(db(req), req.place);
    // En tom plads har ikke noget at fjerne: så er det formularen, der er brug for.
    if (!place.image) return res.redirect(place.url);
    res.render('admin/erhverv-fjern', { pageTitle: 'Fjern billedet', place });
  });

  r.post('/erhverv/:area/:season/fjern', known, tools.verifyCsrf, (req, res) => {
    const d = db(req);
    const place = onePlace(d, req.place);
    if (!place.image) return res.redirect(303, place.url);
    if (last(req.body.bekraeft) !== '1') return res.redirect(303, `${place.url}/fjern`);
    // Pladsen bliver tom: billedet, dets beskrivelse og billedteksten fjernes. Rækken og den tilknyttede opsætning bliver stående,
    // så forsidens valg af sæsonens erhvervsopsætning ikke ændrer sig, fordi et billede tages ned.
    d.run("UPDATE showcase SET image_url = '', image_alt = '', caption = '' WHERE area = :area AND season = :season", req.place);
    // Et uploadet billede slettes fra disken, og dets inspirationsmærke ryddes væk. Tegningerne i /img/seed/ røres ikke.
    tools.forgetImage(req, place.image.url);
    req.flash('success', `Billedet er fjernet fra ${place.title}. Pladsen er tom og vises ikke på erhvervssiden, før den får et nyt billede.`);
    res.redirect(`/admin/erhverv?gemt=${req.place.area}-${req.place.season}#${req.place.area}-${req.place.season}`);
  });
};
