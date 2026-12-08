'use strict';
const catalog = require('../catalog');
const { slugify } = require('../format');

// Administration af guides under »Inspiration« (designbeskrivelsens afsnit 9, 3.3 og 10.4): liste, opret, ret og slet.
// `r` er administrationens router (kun for den, der er logget ind); `tools` er de fælles værktøjer fra admin.js.
//
// Adresser (alle under /admin):
//   GET  /inspiration             listen med guides
//   GET  /inspiration/ny          formularen til en ny guide
//   GET  /inspiration/<id>        formularen til en guide, der findes
//   POST /inspiration/ny | <id>   gemmer. Felter: title, slug, summary, steps, image (fil), image_alt, image_inspiration,
//                                 remove_image, package_id, product_id, active, sort
//   GET  /inspiration/<id>/slet   spørger, om guiden skal slettes (virker uden JavaScript)
//   POST /inspiration/<id>/slet   sletter – kun med bekraeft=1, som siden med spørgsmålet sender med
//
// Trinene skrives i ét felt og gemmes, som de er skrevet: trin adskilt af en tom linje, og første linje i hvert trin er
// trinets overskrift (catalog.parseSteps læser dem på samme måde på hjemmesiden).

// Så meget må der stå i felterne. En for lang tekst afvises med en besked ved feltet – den bliver ikke bare klippet af.
const LIMITS = { title: 120, summary: 300, image_alt: 300, steps: 6000, stepHeading: 120, stepCount: 20 };
// Så meget af en for lang tekst vises igen i feltet, så den kan gøres kortere.
const TYPED_MAX = 20000;

// Felterne i den rækkefølge, de står i formularen – til fejloversigten øverst. `id` er det felt, linket hopper til.
const FIELDS = [
  { key: 'title', id: 'title', label: 'Titel' },
  { key: 'summary', id: 'summary', label: 'Intro' },
  { key: 'steps', id: 'steps', label: 'Trin' },
  { key: 'files', id: 'image', label: 'Billede' },
  { key: 'image_alt', id: 'image_alt', label: 'Billedbeskrivelse' },
  { key: 'link', id: 'package_id', label: 'Pakke og produkt' },
  { key: 'package_id', id: 'package_id', label: 'Pakke' },
  { key: 'product_id', id: 'product_id', label: 'Produkt' },
  { key: 'slug', id: 'slug', label: 'Webadresse' },
];

// Er teksten længere, end der læses (TYPED_MAX), kendes det præcise antal ikke – så siges det.
const tooLong = (what, max, length) => `${what} må højst være ${max} tegn. Du har skrevet ${length >= TYPED_MAX ? `mere end ${TYPED_MAX}` : length}.`;
// Et id fra adressen eller en formular: et helt tal – alt andet er 0, som ingen række har.
const idOf = (v) => (/^\d{1,9}$/.test(String(v ?? '')) ? Number(v) : 0);
// Kan teksten blive til en webadresse? slugify() giver en standardtekst, når intet i teksten kan bruges – det skal siges i stedet.
const usableAsSlug = (text) => /[a-z0-9æøå]/.test(String(text).toLowerCase().normalize('NFKD'));

module.exports = function adminInspiration(r, tools) {
  const { db, str, int, bool, last, isSeedImage } = tools;
  const typedText = (v, max = TYPED_MAX) => str(last(v), max);
  // Titel, intro og billedbeskrivelse er én linje tekst: linjeskift og flere mellemrum i træk bliver til ét mellemrum.
  const oneLine = (v) => typedText(v).replace(/\s+/g, ' ');
  const guideRow = (d, id) => d.get('SELECT * FROM guides WHERE id = :id', { id: idOf(id) }) || null;

  // ---------- Listen ----------
  // Alle guides – også de skjulte – med det, de hører til. En skjult pakke eller et skjult produkt står med »(skjult)«.
  r.get('/inspiration', (req, res) => {
    const d = db(req);
    const byId = (table) => new Map(d.all(`SELECT id, name, active FROM ${table}`).map((row) => [row.id, row]));
    const packages = byId('packages');
    const products = byId('products');
    const guides = catalog.listGuides(d, { activeOnly: false }).map((g) => {
      const pkg = packages.get(g.package_id);
      const product = products.get(g.product_id);
      return {
        ...g,
        linked: [pkg && { kind: 'Pakke', name: pkg.name, hidden: !pkg.active }, product && { kind: 'Produkt', name: product.name, hidden: !product.active }].filter(Boolean),
      };
    });
    res.render('admin/guides', { pageTitle: 'Inspiration', guides });
  });

  // ---------- Formularen ----------
  // En ny guide lægges sidst i rækkefølgen.
  const emptyGuide = (d) => ({
    id: 0, title: '', slug: '', summary: '', image_url: '', image_alt: '', steps: '', package_id: null, product_id: null, active: 1,
    sort: d.get('SELECT COALESCE(MAX(sort), 0) + 1 AS next FROM guides').next,
  });

  // `guide` er det, felterne viser (ved en fejl: det, der blev skrevet). `saved` er guiden, som den er gemt – eller null for en ny.
  // `inspiration` og `removeImage` er fluebenene, som formularen sendte dem (ved en fejl); ellers gælder det, der er gemt.
  function guideForm(req, res, guide, { saved = null, errors = {}, inspiration, removeImage = false } = {}) {
    const d = db(req);
    const seedImage = isSeedImage(guide.image_url);
    res.render('admin/guide-form', {
      pageTitle: saved ? saved.title : 'Ny guide',
      confirmDelete: false,
      guide, saved, errors, limits: LIMITS, seedImage, removeImage,
      errorList: FIELDS.filter((f) => errors[f.key]).map((f) => ({ ...f, text: errors[f.key] })),
      imageInspiration: inspiration ?? (!seedImage && catalog.isInspiration(d, guide.image_url)),
      // Sådan bliver teksten i feltet delt i trin – vises under feltet, så formatet kan tjekkes uden at forlade siden.
      stepList: catalog.parseSteps(guide.steps),
      packages: d.all('SELECT id, name, active FROM packages ORDER BY sort, name, id'),
      products: d.all('SELECT id, name, active FROM products ORDER BY sort, name, id'),
      publicUrl: saved && saved.active ? `/inspiration/${saved.slug}` : '',
    });
  }

  r.get('/inspiration/ny', (req, res) => guideForm(req, res, emptyGuide(db(req))));

  r.get('/inspiration/:id', (req, res, next) => {
    const guide = guideRow(db(req), req.params.id);
    if (!guide) return next();
    guideForm(req, res, guide, { saved: guide });
  });

  // ---------- Gem ----------
  r.post(['/inspiration/ny', '/inspiration/:id'], tools.upload({ image: 1 }), (req, res, next) => {
    const d = db(req);
    const body = req.body || {};
    const isNew = req.params.id === undefined;
    const existing = isNew ? null : guideRow(d, req.params.id);
    if (!isNew && !existing) {
      tools.discardUploads(req, {});
      return next();
    }
    const id = existing ? existing.id : 0;
    const errors = {};

    // Tekst
    const title = oneLine(body.title);
    const summary = oneLine(body.summary);
    const typedSlug = typedText(body.slug, 200);
    if (!title) errors.title = 'Guiden skal have en titel.';
    else if (title.length > LIMITS.title) errors.title = tooLong('Titlen', LIMITS.title, title.length);
    if (summary.length > LIMITS.summary) errors.summary = tooLong('Introen', LIMITS.summary, summary.length);
    if (typedSlug && !usableAsSlug(typedSlug)) errors.slug = 'Adressen skal indeholde bogstaver eller tal, fx »paaskepynt-i-butikken«.';

    // Trin: mindst ét – og første linje i hvert trin er overskriften, så den må ikke være et helt afsnit.
    const steps = typedText(body.steps);
    const stepList = catalog.parseSteps(steps);
    const longHeading = stepList.findIndex((s) => s.heading.length > LIMITS.stepHeading);
    if (!stepList.length) errors.steps = 'Skriv mindst ét trin. Første linje i et trin er trinets overskrift.';
    else if (steps.length > LIMITS.steps) errors.steps = tooLong('Trinene', LIMITS.steps, steps.length);
    else if (stepList.length > LIMITS.stepCount) errors.steps = `En guide kan højst have ${LIMITS.stepCount} trin. Du har skrevet ${stepList.length}.`;
    else if (longHeading >= 0) {
      errors.steps = `Overskriften på trin ${longHeading + 1} er for lang (højst ${LIMITS.stepHeading} tegn). Første linje i et trin er overskriften – skriv teksten på linjen under.`;
    }

    // Det, guiden hører til: en pakke eller et produkt – ikke begge. `chosen` er det, der blev valgt (til feltet ved en fejl).
    const chosen = { package_id: idOf(typedText(body.package_id, 20)) || null, product_id: idOf(typedText(body.product_id, 20)) || null };
    const known = (field, table, missing) => {
      if (!typedText(body[field], 20)) return null;
      const row = chosen[field] ? d.get(`SELECT id FROM ${table} WHERE id = :id`, { id: chosen[field] }) : null;
      if (!row) errors[field] = missing;
      return row ? row.id : null;
    };
    const packageId = known('package_id', 'packages', 'Pakken findes ikke længere. Vælg en anden – eller »Ingen«.');
    const productId = known('product_id', 'products', 'Produktet findes ikke længere. Vælg et andet – eller »Ingen«.');
    if (packageId && productId) errors.link = 'Vælg enten en pakke eller et produkt – ikke begge.';

    // Billede: nyt upload, fjernet eller uændret. Et billede skal have en beskrivelse til dem, der ikke kan se det.
    const file = tools.filesFor(req, 'image')[0];
    // En fil, der ikke er et billede, vi kan vise (forkert type – eller fx en html-fil omdøbt til .png), afvises ved feltet.
    // Ellers ville guiden blive gemt uden billedet – og en ny beskrivelse lande på det gamle billede.
    if (!file && (req.rejectedFiles || []).includes('image')) errors.files = 'Filen er ikke et billede, vi kan vise. Vælg en JPG-, PNG- eller WebP-fil.';
    const oldImage = existing ? existing.image_url : '';
    const removeImage = !file && !!bool(last(body.remove_image)) && !!oldImage;
    const imageUrl = file ? tools.fileUrl(file) : removeImage ? '' : oldImage;
    const typedAlt = oneLine(body.image_alt);
    if (typedAlt.length > LIMITS.image_alt) errors.image_alt = tooLong('Billedbeskrivelsen', LIMITS.image_alt, typedAlt.length);
    else if (imageUrl && !typedAlt) errors.image_alt = 'Beskriv kort, hvad billedet viser.';
    // Tegningens beskrivelse hører til tegningen – et eget billede skal have sin egen.
    else if (file && isSeedImage(oldImage) && typedAlt === existing.image_alt) errors.image_alt = 'Beskrivelsen hører til tegningen. Skriv, hvad dit eget billede viser.';

    const active = bool(last(body.active));
    // Et tomt felt: guiden beholder sin plads – og en ny guide lægges sidst.
    const sort = int(last(body.sort), { min: -1000, max: 10000, fallback: existing ? existing.sort : emptyGuide(d).sort });
    const inspiration = !!bool(last(body.image_inspiration));

    if (Object.keys(errors).length) {
      // De uploadede filer slettes igen, og det, der blev skrevet, bliver stående i felterne.
      if (tools.discardUploads(req, {}).files && !errors.files) errors.files = 'Billedet blev ikke gemt – vælg det igen.'; // formularen har kun ét billede
      res.status(422);
      return guideForm(req, res, {
        ...(existing || emptyGuide(d)), title, slug: typedSlug, summary, steps, image_alt: typedAlt, ...chosen, active, sort, id,
      }, { saved: existing, errors, inspiration, removeImage });
    }

    // Adressen: det, der står i feltet – ellers laves den af titlen. Er den optaget, får den et tal efter sig.
    const wanted = typedSlug || title;
    const free = slugify(slugify(usableAsSlug(wanted) ? wanted : 'guide'));
    // Står der den adresse, guiden allerede har, beholder den den – også når den er længere, end en ny adresse må være
    // (en adresse på 80 tegn med »-3« efter). Så skifter adressen aldrig, uden at nogen har rettet i feltet.
    const keptOwn = !!existing && typedSlug === existing.slug;
    const slug = keptOwn ? existing.slug : tools.uniqueSlug(d, 'guides', free, id);

    const data = {
      title, slug, summary, steps, image_url: imageUrl,
      // Fjernes billedet, følger beskrivelsen med væk, så den ikke hænger ved det næste billede.
      image_alt: removeImage ? '' : typedAlt,
      package_id: packageId, product_id: productId, active, sort,
    };
    const replaced = oldImage && oldImage !== imageUrl ? oldImage : '';
    let guideId;
    try {
      guideId = d.tx(() => {
        let gid = id;
        const cols = Object.keys(data);
        if (gid) d.run(`UPDATE guides SET ${cols.map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`, { ...data, id: gid });
        else gid = Number(d.run(`INSERT INTO guides (${cols.join(', ')}) VALUES (${cols.map((k) => `:${k}`).join(', ')})`, data).lastInsertRowid);
        // Inspirationsmærket følger billedet: det gamle billedes mærke ryddes væk, og fluebenet gælder det billede, der står nu.
        // Tegningerne fra demo-indholdet er altid mærket og får ingen række.
        if (replaced) catalog.unmarkInspiration(d, replaced);
        if (imageUrl && !isSeedImage(imageUrl)) catalog.setInspiration(d, imageUrl, inspiration);
        return gid;
      });
    } catch (err) {
      // Blev guiden ikke gemt, skal det nye billede heller ikke ligge tilbage.
      tools.discardUploads(req, {});
      return next(err);
    }
    // Det gamle billede slettes først, når guiden er gemt. Tegningerne i /img/seed/ slettes aldrig (kun filer under /uploads/).
    if (replaced) tools.removeUpload(req, replaced);

    let message = id ? 'Guiden er gemt.' : 'Guiden er oprettet.';
    if (slug !== free && !keptOwn) message += ` Adressen /inspiration/${free} var optaget, så guiden har fået /inspiration/${slug}.`;
    else if (existing && existing.slug !== slug) message += ` Adressen er nu /inspiration/${slug} – den gamle adresse virker ikke længere.`;
    req.flash('success', message);
    res.redirect(`/admin/inspiration/${guideId}`);
  });

  // ---------- Slet ----------
  // Først et spørgsmål på sin egen side – så virker det også uden JavaScript. Selve sletningen kræver feltet bekraeft=1,
  // som kun siden med spørgsmålet sender med.
  r.get('/inspiration/:id/slet', (req, res, next) => {
    const d = db(req);
    const guide = guideRow(d, req.params.id);
    if (!guide) return next();
    const name = (table, rowId) => (rowId ? d.get(`SELECT name FROM ${table} WHERE id = :id`, { id: rowId }) : null);
    res.render('admin/guide-form', {
      pageTitle: 'Slet guide',
      confirmDelete: true,
      guide,
      stepCount: catalog.parseSteps(guide.steps).length,
      ownImage: !!guide.image_url && !isSeedImage(guide.image_url),
      linkedPackage: name('packages', guide.package_id),
      linkedProduct: name('products', guide.product_id),
    });
  });

  r.post('/inspiration/:id/slet', tools.verifyCsrf, (req, res, next) => {
    const d = db(req);
    const guide = guideRow(d, req.params.id);
    if (!guide) return next();
    if (last(req.body.bekraeft) !== '1') return res.redirect(303, `/admin/inspiration/${guide.id}/slet`);
    d.run('DELETE FROM guides WHERE id = :id', { id: guide.id });
    // Guidens eget billede slettes fra disken, og dets inspirationsmærke ryddes væk. Tegningerne i /img/seed/ røres ikke.
    tools.forgetImage(req, guide.image_url);
    req.flash('success', `Guiden »${guide.title}« er slettet.`);
    res.redirect('/admin/inspiration');
  });
};
