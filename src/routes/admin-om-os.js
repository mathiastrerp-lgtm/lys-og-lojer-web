'use strict';
const catalog = require('../catalog');
const { SETTING_DEFAULTS } = require('../mail');

// Administration af Om os: de tre afsnits tekster og de to billeder. Alt gemmes som indstillinger.
// Et tomt tekstfelt fjerner den gemte værdi, så standardteksten gælder – siden står aldrig tom.
//
//   GET  /admin/om-os   formularen
//   POST /admin/om-os   gemmer. Felter: teksterne (TEXTS) og for hvert billede (IMAGES): <key> (fil), <key>_alt,
//                       remove_<key> (tilbage til standardbilledet) og <key>_inspiration (mærket »Inspiration«)

const TEXTS = [
  { key: 'about_heading', label: 'Overskrift øverst', max: 200 },
  { key: 'about_intro', label: 'Indledning', type: 'textarea', rows: 5, max: 3000 },
  { key: 'about_team', label: 'Om os tre (står ved billedet af jer)', type: 'textarea', rows: 5, max: 3000 },
  { key: 'about_heading2', label: 'Overskrift over det sidste afsnit', max: 200 },
  { key: 'about_text', label: 'Det sidste afsnit', type: 'textarea', rows: 6, max: 3000 },
];

const IMAGES = [
  { key: 'about_image', title: 'Stemningsbilledet øverst', hint: 'Fx jeres egen pyntede have i skumringen. Bredt billede, gerne mindst 1600 px bredt.' },
  { key: 'about_team_image', title: 'Billedet af jer', hint: 'Et billede af jer tre. Indtil I uploader et, vises et nærbillede af pynt.' },
];

module.exports = function adminOmOs(r, tools) {
  const { db, upload, fileUrl, filesFor, removeUpload, discardUploads, str, bool, last } = tools;
  const own = (img, url) => !!url && url !== SETTING_DEFAULTS[img.key];
  const clear = (d, key) => d.run('DELETE FROM settings WHERE key = :key', { key });

  function form(req, res, { errors = {}, values = null } = {}) {
    const d = db(req);
    const settings = res.locals.settings;
    res.render('admin/om-os', {
      pageTitle: 'Om os', errors, texts: TEXTS,
      values: values || Object.fromEntries(TEXTS.map((t) => [t.key, settings[t.key] ?? SETTING_DEFAULTS[t.key]])),
      images: IMAGES.map((img) => {
        const url = settings[img.key] || SETTING_DEFAULTS[img.key];
        return {
          ...img, url, own: own(img, url),
          alt: values ? values[`${img.key}_alt`] : settings[`${img.key}_alt`] ?? SETTING_DEFAULTS[`${img.key}_alt`],
          inspiration: values ? values[`${img.key}_inspiration`] : own(img, url) && catalog.isInspiration(d, url),
        };
      }),
    });
  }

  r.get('/om-os', (req, res) => form(req, res));

  r.post('/om-os', upload(Object.fromEntries(IMAGES.map((img) => [img.key, 1]))), (req, res) => {
    const d = db(req);
    const body = req.body || {};
    const errors = {};
    const values = {};
    for (const t of TEXTS) {
      const raw = last(body[t.key]);
      values[t.key] = typeof raw === 'string' ? str(raw, t.max) : '';
    }

    // For hvert billede: nyt upload, tilbage til standardbilledet eller uændret – og en beskrivelse, der passer til billedet.
    const plans = IMAGES.map((img) => {
      const old = res.locals.settings[img.key] || SETTING_DEFAULTS[img.key];
      const file = filesFor(req, img.key)[0];
      const reset = !file && bool(body[`remove_${img.key}`]);
      const url = file ? fileUrl(file) : reset ? SETTING_DEFAULTS[img.key] : old;
      const alt = str(last(body[`${img.key}_alt`]), 300);
      const inspiration = !!bool(body[`${img.key}_inspiration`]);
      values[`${img.key}_alt`] = alt;
      values[`${img.key}_inspiration`] = inspiration;
      if (own(img, url)) {
        if (!alt) errors[`${img.key}_alt`] = 'Beskriv kort, hvad billedet viser.';
        else if (alt === SETTING_DEFAULTS[`${img.key}_alt`]) errors[`${img.key}_alt`] = 'Beskrivelsen hører til standardbilledet. Skriv, hvad dit eget billede viser.';
      }
      return { img, old, file, reset, url, alt, inspiration };
    });

    if (Object.keys(errors).length) {
      discardUploads(req, errors);
      res.status(422);
      return form(req, res, { errors, values });
    }

    d.tx(() => {
      for (const t of TEXTS) {
        // Standardteksten gemmes ikke – så kan den rettes i en senere version, uden at jeres egne tekster røres.
        if (values[t.key] && values[t.key] !== SETTING_DEFAULTS[t.key]) d.setSetting(t.key, values[t.key]);
        else clear(d, t.key);
      }
      for (const { img, old, file, reset, url, alt, inspiration } of plans) {
        const altKey = `${img.key}_alt`;
        if (reset) {
          clear(d, img.key);
          clear(d, altKey);
        } else {
          if (file) d.setSetting(img.key, url);
          // Til standardbilledet gemmes kun en beskrivelse, der er rettet; et tomt felt giver standardbeskrivelsen igen.
          if (own(img, url) || (alt && alt !== SETTING_DEFAULTS[altKey])) d.setSetting(altKey, alt);
          else clear(d, altKey);
        }
        // Inspirationsmærket følger billedet.
        if (url !== old) catalog.unmarkInspiration(d, old);
        if (own(img, url)) catalog.setInspiration(d, url, inspiration);
      }
    });
    for (const { old, url } of plans) if (url !== old) removeUpload(req, old);
    req.flash('success', 'Om os er opdateret.');
    res.redirect('/admin/om-os');
  });
};

module.exports.TEXTS = TEXTS;
module.exports.IMAGES = IMAGES;
