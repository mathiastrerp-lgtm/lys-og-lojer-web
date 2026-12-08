'use strict';
// Søgning i kundernes egne ord (designbeskrivelsens afsnit 6.4).
//
// Opbygning:
//   1. Ord: normalisering, stopord, talord, stemming og synonymer – rene funktioner uden database
//   2. Kundens tekst som søgeord: parseQuery
//   3. Det, der kan findes: pakker, produkter, guides og de faste sider – læst ind én gang pr. søgning
//   4. Rangering i hukommelsen og selve søgningen: search
//
// En søgning koster et lille, fast antal databaseopslag (kataloget læses ind én gang), uanset hvor meget der findes.
// Søgeteksten er ukendt indhold: den skæres af, bruges aldrig i et regulært udtryk eller i SQL, og slår aldrig op
// i et almindeligt objekt (kun i Map og Set), så ord som »constructor« er helt almindelige ord.
const catalog = require('./catalog');
const { fitPackage } = require('./finder');
const { plural, kr } = require('./format');

// ---------- 1. Ord ----------

const MAX_QUERY = 100; // tegn i en søgning – resten skæres af
const MAX_WORDS = 12; // ord, der regnes på

// Kundens tekst, som den vises igen på siden: kun en tekst er en søgning (en liste eller et objekt fra adressen er det ikke).
// Styretegn og usynlige tegn fjernes, mellemrum samles, og teksten skæres af ved MAX_QUERY tegn – uden at dele et tegn midt over.
function cleanQuery(value) {
  if (typeof value !== 'string') return '';
  let text = value.slice(0, MAX_QUERY * 20);
  if (typeof text.toWellFormed === 'function') text = text.toWellFormed(); // en halv emoji bliver til U+FFFD
  text = text
    .replace(/[\u0000-\u001f\u007f-\u009f\ufffd]+/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(text).slice(0, MAX_QUERY).join('').trim();
}

// Bogstaver med accent, som dansk har sit eget bogstav for. Alle andre accenter fjernes bare (é → e).
const ACCENTS = new Map([['ä', 'æ'], ['ö', 'ø'], ['ü', 'y']]);

// Små bogstaver, tegnsætning væk, ét mellemrum mellem ordene. æ, ø og å bevares.
function normalize(value) {
  const text = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
  return text
    .normalize('NFC')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .replace(/[^a-z0-9æøå ]/g, (ch) => ACCENTS.get(ch) ?? ch.normalize('NFD').replace(/\p{M}+/gu, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

// Ordene i en tekst, normaliseret.
function tokenize(value) {
  return normalize(value).split(' ').filter(Boolean);
}

// Sammenligningsnøglen: æ, ø og å skrives ae, oe og aa – så finder »lyskaede« også »lyskæde«.
function fold(word) {
  return String(word ?? '').replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa');
}

// Småord, der ikke siger noget om, hvad kunden leder efter.
const STOP_WORDS = new Set([
  'til', 'og', 'med', 'en', 'et', 'i', 'på', 'for', 'min', 'mit', 'mine', 'vores', 'vor', 'jeg', 'vi', 'vil', 'ville', 'gerne',
  'leje', 'lejer', 'lejes', 'udlejning', 'den', 'det', 'de', 'der', 'som', 'af', 'at', 'er', 'har', 'du', 'din', 'dit', 'dine',
  'kan', 'skal', 'må', 'eller', 'om', 'os', 'fra', 'ved', 'hos', 'også', 'noget', 'nogle', 'man', 'sig', 'så', 'når', 'hvor',
  'hvad', 'hvordan', 'hvilke', 'hvilken', 'søger', 'leder', 'efter', 'fx', 'eks', 'ca', 'stk',
]);

function isStopWord(word) {
  return STOP_WORDS.has(word);
}

// Ord, der står i næsten alt, vi har: de vægtes lavt, når søgningen også har andre ord.
const GENERIC_WORDS = new Set(['pynt', 'dekoration']); // stammer

// Talord fra en til tyve. »en« og »et« er også kendeord – i en søgning tæller de kun som tal foran »bord(e)«.
const NUMBER_WORDS = new Map([
  ['en', 1], ['et', 1], ['to', 2], ['tre', 3], ['fire', 4], ['fem', 5], ['seks', 6], ['syv', 7], ['otte', 8], ['ni', 9], ['ti', 10],
  ['elleve', 11], ['tolv', 12], ['tretten', 13], ['fjorten', 14], ['femten', 15], ['seksten', 16], ['sytten', 17], ['atten', 18],
  ['nitten', 19], ['tyve', 20],
]);
const ARTICLES = new Set(['en', 'et']);

// Et talord eller et tal med cifre som tal – ellers null.
function toNumber(word) {
  if (typeof word !== 'string') return null;
  if (/^\d{1,6}$/.test(word)) return Number(word);
  return NUMBER_WORDS.get(word) ?? null;
}

// Let dansk stemming: den længste af endelserne skrælles af, så ental, flertal og bestemt form mødes
// (»borddekorationer« → »borddekoration«, »lysbuer« og »lysbue« → »lysbu«). Et dobbelt medlyd til sidst bliver enkelt
// (»brylluppet« → »bryllup«). Ordet skal være normaliseret. Tal røres ikke.
const ENDINGS = ['ernes', 'erens', 'enes', 'erne', 'eren', 'ene', 'ens', 'ets', 'ers', 'er', 'en', 'et', 'es', 'e'];
const VOWEL = /[aeiouyæøå]/;
const DOUBLE_END = /([^aeiouyæøå\d])\1$/;

function stem(word) {
  if (typeof word !== 'string') return '';
  if (/\d/.test(word)) return word;
  for (const ending of ENDINGS) {
    if (word.length - ending.length < 2 || !word.endsWith(ending)) continue;
    const base = word.slice(0, -ending.length);
    if (!VOWEL.test(base)) continue;
    // Bliver stammen et fyldord (»hare« → »har«), beholdes ordet – ellers ville »hare« finde alt med »du har«.
    if (STOP_WORDS.has(base)) return word;
    return DOUBLE_END.test(base) ? base.slice(0, -1) : base;
  }
  return word;
}

// Nøglen for et normaliseret ord: stammen med ae/oe/aa.
const keyOf = (word) => fold(stem(word));

// Synonymer – gælder begge veje. Dertil kommer hver vares egne søgeord fra admin.
const SYNONYM_GROUPS = [
  ['lysbue', 'lysbuer'],
  ['påskehare', 'hare', 'kanin'],
  ['plantekumme', 'blomsterkumme', 'krukke'],
  ['lyskæde', 'lysguirlande'],
  ['erhverv', 'firma', 'virksomhed', 'butik', 'café', 'cafe', 'kontor', 'reception', 'butiksvindue'],
];
const SYNONYMS = new Map();
for (const group of SYNONYM_GROUPS) {
  const keys = [...new Set(group.map((word) => keyOf(normalize(word))))];
  for (const key of keys) SYNONYMS.set(key, keys.filter((other) => other !== key));
}

// Nøglerne for de ord, der betyder det samme som ordet – eller en tom liste.
function synonymsOf(word) {
  const [first] = tokenize(word);
  return first ? [...(SYNONYMS.get(keyOf(first)) || [])] : [];
}

// Et sammensat ord med et helt almindeligt sidste led siger mest med sit første: »julepynt« handler om jul,
// »konfirmationspakke« om konfirmation. Funktionen giver første led – eller en tom tekst.
const COMMON_TAILS = ['dekorationer', 'dekoration', 'udsmykning', 'pakker', 'pakke', 'pynt'];
function headOf(word) {
  for (const tail of COMMON_TAILS) {
    if (!word.endsWith(tail) || word.length - tail.length < 3) continue;
    const head = word.slice(0, -tail.length);
    return head.length >= 5 && head.endsWith('s') ? head.slice(0, -1) : head; // fuge-s: »bryllupspynt« → »bryllup«
  }
  return '';
}

// ---------- 2. Kundens tekst som søgeord ----------

const SYNONYM_QUALITY = 0.85; // et synonym er næsten lige så godt som ordet selv
const HEAD_QUALITY = 0.7; // første led af et sammensat ord (»jul« for »julepynt«)
const GENERIC_WEIGHT = 0.2; // »pynt« og »dekoration«, når der er andre ord
const COUNT_WEIGHT = 0.5; // selve tallet i »otte borde« – en lille fordel til det, der nævner det

// De former, et ord kan findes i: ordet selv, dets synonymer og – for et sammensat ord – dets første led.
// r er ordet med ae/oe/aa, s er stammen, q er hvor godt et fund på denne form er (0–1), og whole betyder, at formen
// kun findes som et helt ord: et synonym står for et helt ord, mens kundens eget ord også findes som begyndelsen af et ord.
function variantsOf(word) {
  const self = { r: fold(word), s: keyOf(word), q: 1, whole: false };
  const variants = [self];
  for (const key of SYNONYMS.get(self.s) || []) variants.push({ r: key, s: key, q: SYNONYM_QUALITY, whole: true });
  const head = headOf(word);
  if (head) variants.push({ r: fold(head), s: keyOf(head), q: HEAD_QUALITY, whole: false });
  return variants;
}

// Gør kundens tekst til søgeord: { query, tables, terms }.
//   query  – teksten, som den vises igen (renset og skåret af)
//   tables – antallet fra »N borde« (1–40), ellers null
//   terms  – [{ word, key, weight, required, table, variants }]: et påkrævet ord skal findes, for at noget er et resultat;
//            de øvrige giver kun en fordel (»pynt« ved siden af andre ord, tallet foran »borde«, to ord skrevet i ét).
function parseQuery(value) {
  const query = cleanQuery(value);
  const words = tokenize(query).slice(0, MAX_WORDS);
  if (!words.length) return { query, tables: null, terms: [] };

  // »N borde« – med cifre eller talord – sætter antallet af borde.
  let tables = null;
  let countAt = -1;
  for (let i = 0; i + 1 < words.length; i++) {
    const n = toNumber(words[i]);
    if (n !== null && n >= 1 && n <= 40 && stem(words[i + 1]) === 'bord') {
      tables = n;
      countAt = i;
      break;
    }
  }

  // Hvad er hvert ord: antallet foran »borde«, et tal, et stopord, et almindeligt ord (pynt) eller et søgeord?
  const kinds = words.map((word, i) => {
    if (i === countAt) return 'count';
    if (i === countAt + 1 && countAt >= 0) return 'table';
    if (toNumber(word) !== null && !ARTICLES.has(word)) return 'number';
    if (isStopWord(word)) return 'stop';
    return GENERIC_WORDS.has(stem(word)) ? 'generic' : 'word';
  });
  const hasContent = kinds.some((kind) => kind === 'word' || kind === 'table' || kind === 'number');
  const hasGeneric = kinds.includes('generic');
  // Består søgningen kun af småord, er det dem, der søges på – ellers kunne »om os« ikke findes. search() tager så kun det med,
  // der hedder præcis det, kunden skrev (se smallWordsOnly).
  const stopsCount = !hasContent && !hasGeneric;

  const terms = [];
  words.forEach((word, i) => {
    const kind = kinds[i];
    const n = toNumber(word);
    if (kind === 'count' || kind === 'number') {
      const digits = String(n);
      terms.push({ word, key: digits, weight: kind === 'count' ? COUNT_WEIGHT : 1, required: kind === 'number', table: false, variants: [{ r: digits, s: digits, q: 1, whole: true }] });
      return;
    }
    if (kind === 'stop' && !stopsCount) return;
    const required = kind !== 'generic' || !hasContent;
    terms.push({ word, key: keyOf(word), weight: required ? 1 : GENERIC_WEIGHT, required, table: kind === 'table', variants: variantsOf(word) });
  });

  // To ord, der også skrives i ét (»foto baggrund«, »lys kæde«): det samlede ord giver en fordel, hvor det findes.
  for (let i = 0; i + 1 < words.length; i++) {
    const joinable = (kind) => kind === 'word' || kind === 'generic';
    if (!joinable(kinds[i]) || !joinable(kinds[i + 1])) continue;
    const word = words[i] + words[i + 1];
    const variants = variantsOf(word).filter((v) => v.q > HEAD_QUALITY).map((v) => ({ ...v, whole: true }));
    terms.push({ word, key: keyOf(word), weight: 1, required: false, table: false, variants });
  }

  return { query, tables, terms };
}

// ---------- 3. Det, der kan findes ----------

// Felternes vægt: navn > søgeord > anledninger og grupper > kort beskrivelse og situation > indholdets navne > lang beskrivelse.
const WEIGHTS = { name: 10, keywords: 8, occasions: 5, summary: 3.5, items: 2.5, description: 1.5 };
const FIRST_WORD = 8; // ekstra, når ordet er det første i navnet: »Fotobaggrund med …« er selve fotobaggrunden
const OTHER_FIELDS = 0.15; // det bedste felt tæller fuldt, de øvrige felter med en lille del
const TYPE_FACTOR = { package: 1.1, product: 1, guide: 0.85, page: 0.8 };
const TYPE_LABELS = Object.freeze({ package: 'Pakke', product: 'Lej enkeltvis', guide: 'Guide', page: 'Side' });

const DIGITS = /^\d+$/;

// Ordene i et felt, klar til sammenligning. Talord står som cifre (»otte borde« → »8«), så de mødes med kundens tal.
function fieldTokens(text) {
  return tokenize(text).map((word) => {
    const n = ARTICLES.has(word) ? null : toNumber(word);
    if (n !== null) return { r: String(n), s: String(n) };
    return { r: fold(word), s: keyOf(word) };
  });
}

// Et felt, klar til søgning. joined er to ord i træk skrevet i ét (»caféens indgang« → »cafeindgang«),
// så kundens sammenskrevne ord også finder det, vi skriver i to.
function field(name, ...texts) {
  const tokens = fieldTokens(texts.filter(Boolean).join(' '));
  const joined = new Set();
  for (let i = 0; i + 1 < tokens.length; i++) {
    if (!DIGITS.test(tokens[i].r) && !DIGITS.test(tokens[i + 1].r)) joined.add(tokens[i].s + tokens[i + 1].s);
  }
  const firstJoined = tokens.length > 1 ? tokens[0].s + tokens[1].s : '';
  return { name, weight: WEIGHTS[name], tokens, joined, firstJoined };
}

// De faste sider. »sections« er afsnit med eget anker: rammer søgningen et af ordene, går linket lige til afsnittet.
const PAGES = [
  {
    name: 'Erhverv', url: '/erhverv',
    summary: 'Sæsonudsmykning til virksomheder – som engangsudsmykning eller som sæsonaftale med årlige skift.',
    keywords: 'sæsonaftale, sæsonaftaler, sæsonskift, sæsonudsmykning, engangsudsmykning, årlige skift, butiksvindue, caféindgang, reception, virksomhed, firma, butik, café, kontor, forslag til virksomhed',
  },
  {
    name: 'Få et tilbud', url: '/tilbud',
    summary: 'Fortæl os, hvor du gerne vil have pyntet op, og hvornår det skal stå klar. Vi hjælper med at vælge pynten og kan levere, sætte op og hente den igen.',
    keywords: 'tilbud, pris, prisoverslag, hjælp til at vælge, opsætning, nedtagning, levering, påskepynt, privat, butik, erhverv, virksomhed',
  },
  {
    name: 'Praktisk info', url: '/praktisk-info',
    summary: 'Betaling, depositum, levering, afhentning, opsætning, returnering og ændring af dato.',
    keywords: 'praktisk, praktiske oplysninger, vilkår, betingelser, sådan foregår det',
    sections: [
      { anchor: 'levering', label: 'Levering', words: 'levering, levere, leverer, leveret, fragt, transport, serviceområde, bringe' },
      { anchor: 'afhentning', label: 'Afhentning', words: 'afhentning, afhente, hente, selvafhentning' },
      { anchor: 'depositum', label: 'Depositum', words: 'depositum' },
      { anchor: 'betaling', label: 'Betaling', words: 'betaling, betale, betaler' },
      { anchor: 'returnering', label: 'Returnering', words: 'returnering, returnere, aflevering, aflevere, tilbagelevering' },
      { anchor: 'opsaetning', label: 'Opsætning og nedtagning', words: 'opsætning, nedtagning, montering' },
      { anchor: 'aendring-af-dato', label: 'Ændring af dato', words: 'ændring, ændre, dato, datoen, flytte' },
    ],
  },
  {
    name: 'Kontakt', url: '/kontakt',
    summary: 'Skriv til os, hvis du har et spørgsmål eller gerne vil have et forslag.',
    keywords: 'kontakt, kontakte, skriv til os, spørgsmål, besked, henvendelse, telefon, telefonnummer, mail, e-mail, adresse, åbningstider',
  },
  {
    name: 'Om os', url: '/om-os',
    summary: 'Hvem vi er, og hvordan en forespørgsel bliver til en aftale.',
    keywords: 'hvem er vi, roskilde, lokalt',
  },
];

// Billedet i den form, siderne bruger: { url, alt, inspiration } – eller null.
function imageOf(image, fallbackAlt) {
  if (!image || !image.url) return null;
  return { url: image.url, alt: image.alt || fallbackAlt || '', inspiration: !!image.inspiration };
}

// Anledningernes og gruppernes navne for en vare – kun de anledninger, der vises på siden.
function occasionText(item) {
  const active = (item.occasions || []).filter((o) => o.active);
  const groups = catalog.GROUPS.filter((g) => active.some((o) => o.group_slug === g.slug));
  return [...active.map((o) => o.name), ...groups.map((g) => g.name)].join(' ');
}

// Alt, der kan findes, læst ind én gang: aktive pakker, aktive produkter, aktive guides og de faste sider.
// Skjulte varer, pakker og guides er aldrig med. Rækkefølgen er katalogets – den afgør, hvem der står først ved lige mange point.
function loadDocs(db) {
  const packages = catalog.listPackages(db);
  const products = catalog.listProducts(db);
  const guides = catalog.listGuides(db);
  const docs = [];

  for (const pk of packages) {
    docs.push({
      type: 'package', name: pk.name, url: pk.url, summary: pk.summary || pk.situation || '',
      image: imageOf(pk.image, pk.name), price: pk.priceText, hasPrice: pk.hasPrice, period: pk.hasPrice ? pk.periodLabel : '', item: pk,
      fields: [
        field('name', pk.name),
        field('keywords', pk.keywords),
        field('occasions', occasionText(pk)),
        field('summary', pk.summary, pk.situation),
        field('items', ...pk.items.map((i) => i.name)),
        field('description', pk.description),
      ],
    });
  }
  for (const p of products) {
    docs.push({
      type: 'product', name: p.name, url: p.url, summary: p.summary || '',
      image: imageOf(p.image, p.name), price: p.priceText, hasPrice: p.hasPrice, period: p.hasPrice ? p.periodLabel : '', item: p,
      fields: [
        field('name', p.name),
        field('keywords', p.keywords),
        field('occasions', occasionText(p)),
        field('summary', p.summary),
        field('description', p.description, p.includes),
      ],
    });
  }
  for (const g of guides) {
    // Guiden kan også findes på navnet på den pakke eller vare, den handler om – når den stadig vises på siden.
    const about = [packages.find((pk) => pk.id === g.package_id), products.find((p) => p.id === g.product_id)].filter(Boolean);
    docs.push({
      type: 'guide', name: g.title, url: g.url, summary: g.summary || '',
      image: imageOf(g.image, g.title), price: '', hasPrice: false, item: g,
      fields: [
        field('name', g.title),
        field('summary', g.summary),
        field('items', ...about.map((x) => x.name)),
        field('description', g.steps),
      ],
    });
  }
  for (const page of PAGES) {
    const sections = (page.sections || []).map((s) => ({ anchor: s.anchor, label: s.label, keys: new Set(tokenize(s.words).map(keyOf)) }));
    docs.push({
      type: 'page', name: page.name, url: page.url, summary: page.summary,
      image: null, price: '', hasPrice: false, item: page, sections,
      fields: [
        field('name', page.name),
        field('keywords', page.keywords, ...(page.sections || []).map((s) => s.words)),
        field('summary', page.summary),
      ],
    });
  }
  return docs;
}

// ---------- 4. Rangering og søgning ----------

const EXACT = 1; // samme ord
const NEAR = 0.95; // samme ord, hvor kun den ene side er bøjet anderledes (»sommer« og »sommeren«)
const PREFIX = 0.75; // ordet begynder sådan (»fotob« → fotobaggrund, »jul« → julekrans) – fra 3 tegn
const SUFFIX = 0.7; // ordet er sidste led i et sammensat ord (»bue« → bryllupsbue, »krans« → julekrans) – fra 3 tegn
const JOINED = 0.9; // ordet står i to ord i feltet (»caféindgang« → »caféens indgang«)
const LIFT_COVERS = 100; // pakken dækker antallet af borde, som den er
const LIFT_WITH_ADDON = 80; // pakken dækker antallet med bord-tilvalget

// Hvor godt passer en form af søgeordet til et ord i et felt (0–1)? En form med whole findes kun som et helt ord
// (tal, synonymer og to ord skrevet i ét); tal findes aldrig som en del af et andet tal.
function quality(variant, token) {
  if (variant.s === token.s || variant.r === token.r) return EXACT;
  if (DIGITS.test(variant.r) || DIGITS.test(token.r)) return 0;
  if (variant.s === token.r || variant.r === token.s) return NEAR;
  if (variant.whole || variant.r.length < 3) return 0;
  if (token.r.startsWith(variant.r) || (variant.s.length >= 3 && token.s.startsWith(variant.s))) return PREFIX;
  if (token.r.endsWith(variant.r) || (token.s.length > variant.s.length && token.s.endsWith(variant.s))) return SUFFIX;
  return 0;
}

// Point for ét søgeord i ét dokument: det bedste felt tæller fuldt, de øvrige med en lille del.
// Svaret er { score, field } – field er navnet på det felt, ordet stod bedst i.
function termScore(term, doc) {
  let best = 0;
  let sum = 0;
  let bestField = '';
  for (const f of doc.fields) {
    let anywhere = 0;
    let first = 0;
    for (const variant of term.variants) {
      if (variant.q <= anywhere && (f.name !== 'name' || variant.q <= first)) continue; // kan ikke blive bedre
      for (let i = 0; i < f.tokens.length; i++) {
        const q = variant.q * quality(variant, f.tokens[i]);
        if (q > anywhere) anywhere = q;
        if (i === 0 && q > first) first = q;
      }
      if (f.joined.has(variant.s)) {
        const q = variant.q * JOINED;
        if (q > anywhere) anywhere = q;
        if (f.firstJoined === variant.s && q > first) first = q;
      }
    }
    const score = f.name === 'name' ? Math.max(f.weight * anywhere, (f.weight + FIRST_WORD) * first) : f.weight * anywhere;
    sum += score;
    if (score > best) {
      best = score;
      bestField = f.name;
    }
  }
  return { score: best + OTHER_FIELDS * (sum - best), field: bestField };
}

// Rangerer dokumenterne for en søgning. Et dokument er med, når det har flest af de påkrævede ord (helst alle):
// »fotobaggrund til bryllup« giver det, der har begge dele – og ellers det, der har det ene.
// Står ordene kun i den lange beskrivelse (»levering« nævnt i forbifarten), er dokumentet kun med, når der ikke er noget bedre.
// Med et antal borde løftes de pakker, der dækker antallet (evt. med bord-tilvalget, se fitPackage i src/finder.js).
function rank(docs, parsed) {
  const scored = [];
  docs.forEach((doc, index) => {
    const fit = parsed.tables && doc.type === 'package' ? fitPackage(doc.item, parsed.tables) : null;
    const covers = !!fit && (fit.status === 'daekker' || fit.status === 'med-tilvalg');
    let matched = 0;
    let score = 0;
    let strong = covers;
    const hits = [];
    for (const term of parsed.terms) {
      const found = termScore(term, doc);
      // En pakke, der dækker antallet af borde, er »pynt til N borde« – også hvis ordet »bord« ikke står i dens tekst.
      if (term.required && (found.score > 0 || (term.table && covers))) {
        matched += 1;
        hits.push(term);
        if (found.score > 0 && found.field !== 'description') strong = true;
      }
      score += term.weight * found.score;
    }
    if (!matched) return;
    const lift = !covers ? 0 : fit.status === 'daekker' ? LIFT_COVERS : LIFT_WITH_ADDON;
    scored.push({ doc, index, matched, strong, hits, fit: covers ? fit : null, score: score * TYPE_FACTOR[doc.type] + lift });
  });
  const most = scored.reduce((max, entry) => Math.max(max, entry.matched), 0);
  const kept = scored.filter((entry) => entry.matched === most);
  const anyStrong = kept.some((entry) => entry.strong);
  return kept
    .filter((entry) => entry.strong || !anyStrong)
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

// Noten til en pakke, der dækker antallet af borde.
function tableNote(fit, tables) {
  if (fit.status === 'med-tilvalg') return `Med tilvalg: pynt til ${plural(fit.covered, 'bord', 'borde')}`;
  return fit.covered > tables ? `Dækker op til ${plural(fit.covered, 'bord', 'borde')}` : `Dækker ${plural(tables, 'bord', 'borde')}`;
}

// Prisen for en pakke, der kun dækker antallet af borde med bord-tilvalget: den samlede pris fra fitPackage – den samme,
// som pakkesiden viser. Har tilvalget »Pris efter aftale«, står pakkens pris »for pakken«.
// Svaret er { price, priceDetail } – eller null, når grundprisen skal stå, som den er.
function addonPrice(doc, fit) {
  if (!fit || fit.status !== 'med-tilvalg' || !doc.hasPrice) return null;
  if (fit.total !== null && fit.extra !== null) {
    return { price: `${kr(fit.total)} i alt`, priceDetail: `${kr(fit.total - fit.extra)} for pakken + ${kr(fit.extra)} for tilvalget` };
  }
  return { price: `${doc.price} for pakken`, priceDetail: `Tilvalget: ${catalog.PRICE_ON_REQUEST}` };
}

function toResult(entry, parsed, priceNote) {
  const { doc, fit } = entry;
  let url = doc.url;
  let note = '';
  let price = doc.price;
  let priceDetail = '';
  if (fit) {
    url = `${doc.url}?borde=${parsed.tables}`;
    note = tableNote(fit, parsed.tables);
    const withAddon = addonPrice(doc, fit);
    if (withAddon) ({ price, priceDetail } = withAddon);
  }
  // En fast side med afsnit: linket går til det afsnit, søgningen rammer.
  const section = (doc.sections || []).find((s) => entry.hits.some((term) => s.keys.has(term.key)));
  if (section) {
    url = `${doc.url}#${section.anchor}`;
    note = `Afsnittet »${section.label}«`;
  }
  return {
    type: doc.type,
    name: doc.name,
    url,
    image: doc.image,
    price,
    priceDetail,
    period: doc.period || '',
    priceNote: doc.hasPrice ? priceNote : '',
    summary: doc.summary,
    note,
    score: Math.round(entry.score * 100) / 100,
  };
}

// Består søgningen kun af småord (»leje«, »jeg vil gerne leje«, »til og med«), siger den ikke, hvad kunden leder efter.
// Så findes kun det, der hedder præcis det, kunden skrev – en fast side som »Om os« eller en vare med det navn eller søgeord.
// Alt andet ville være tilfældige træf; i stedet får kunden siden uden resultater med »Prøv fx« og grupperne.
function smallWordsOnly(parsed) {
  return parsed.terms.length > 0 && parsed.terms.every((term) => isStopWord(term.word));
}

function namedExactly(docs, query) {
  const wanted = tokenize(query).join(' ');
  const phrases = (doc) => [doc.name, ...String(doc.item.keywords || '').split(',')].map((text) => tokenize(text).join(' '));
  return docs.filter((doc) => phrases(doc).includes(wanted));
}

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;

function limitOf(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_LIMIT) : DEFAULT_LIMIT;
}

// Søger i pakker, produkter, guides og de faste sider.
//   search(db, q, { limit, settings }) → { query, tables, total, results: [{ type, name, url, image, price, priceDetail, period, priceNote, summary, note, score }] }
// type er 'package' | 'product' | 'guide' | 'page'. price er færdig tekst (»895 kr.« eller »Pris efter aftale«), og priceNote er
// prismærket ved et beløb (tomt for sider og guides – og hvor der ikke er et beløb). image er { url, alt, inspiration } eller null.
// note er fx »Dækker 8 borde«; de pakker har også ?borde=N på linket. Skal pakken have bord-tilvalget for at dække antallet,
// er price den samlede pris (»1.215 kr. i alt«) og priceDetail opdelingen (»995 kr. for pakken + 220 kr. for tilvalget«);
// ellers er priceDetail tom. period er lejeperioden ved et beløb (»for op til 7 dage« eller »Lejeperiode efter aftale«) –
// tom uden beløb. total er antallet før limit. Bedste resultat står først.
function search(db, q, options) {
  const { limit, settings } = options || {};
  const parsed = parseQuery(q);
  if (!parsed.terms.length) return { query: parsed.query, tables: parsed.tables, total: 0, results: [] };
  const priceNote = catalog.priceNote(settings || { prices_approved: db.getSetting('prices_approved', '0') });
  const ranked = rank(smallWordsOnly(parsed) ? namedExactly(loadDocs(db), parsed.query) : loadDocs(db), parsed);
  return {
    query: parsed.query,
    tables: parsed.tables,
    total: ranked.length,
    results: ranked.slice(0, limitOf(limit)).map((entry) => toResult(entry, parsed, priceNote)),
  };
}

module.exports = {
  MAX_QUERY, TYPE_LABELS, PAGES,
  cleanQuery, normalize, tokenize, fold, isStopWord, toNumber, stem, synonymsOf, parseQuery, search,
};
