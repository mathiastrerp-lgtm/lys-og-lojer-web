'use strict';
// Pakkesiden (/opsaetninger/<adresse>) og produktsiden (/pynt/<adresse>) – designbeskrivelsens afsnit 7.1 og 7.2.
// De forventede tekster og beløb er regnet ud fra demo-indholdet (afsnit 4) – ikke hentet fra skabelonerne.
// Regnestykket bag pakkesiden (finder.packageQuote) har sine egne tests i test/finder.test.js.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

// Hjælperne sætter også testenes faste dato (LYS_TODAY = 2026-11-20), før appen hentes. Tidligste lejedag er derfor 22. november 2026.
const { setup, csrfOf, productId, sendInquiry } = require('./helpers');
process.env.MAIL_FROM = 'Pyntvognen <kontakt@eksempel.dk>';
process.env.NOTIFY_EMAIL = 'kontakt@eksempel.dk';
const inquiries = require('../src/inquiries');
const format = require('../src/format');

// ---------- Hjælpere ----------

const packageId = (db, slug) => db.get('SELECT id FROM packages WHERE slug = :slug', { slug }).id;
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// Teksten i et stykke html: uden mærker, med ét mellemrum mellem ordene.
const textOf = (html) => decode(html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const mainOf = (html) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const page = async (agent, url) => (await agent.get(url).expect(200)).text;

// Ét stykke af siden, fra et start-mærke til det første slut-mærke efter det.
function cut(html, startTag, endTag) {
  const from = html.indexOf(startTag);
  assert.ok(from >= 0, `fandt ikke ${startTag} på siden`);
  const to = html.indexOf(endTag, from);
  assert.ok(to > from, `fandt ikke ${endTag} efter ${startTag}`);
  return html.slice(from, to + endTag.length);
}
const links = (html) => [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ href: decode(m[1]), text: textOf(m[2]) }));
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? decode(m[1]) : null; };
const has = (tag, name) => new RegExp(`\\s${name}(?=[\\s>=])`).test(tag);

// Tingene står i den rækkefølge på siden. Hvert led er en tekst eller et mønster.
function assertOrder(html, parts, what = 'siden') {
  let at = -1;
  for (const part of parts) {
    const rest = html.slice(at + 1);
    const found = typeof part === 'string' ? rest.indexOf(part) : rest.search(part);
    assert.ok(found >= 0, `${what}: »${part}« mangler eller står før det forrige led`);
    at += 1 + found;
  }
}

// Det, browseren ville sende, hvis formularen blev sendt, som den står i siden: skjulte felter, afkrydsede felter og det valgte i hver
// select. Felter, der er slået fra (disabled), sendes ikke.
function formFields(formHtml) {
  const fields = [];
  for (const [tag] of formHtml.matchAll(/<input\b[^>]*>/g)) {
    const name = attr(tag, 'name');
    const type = attr(tag, 'type') || 'text';
    if (!name || has(tag, 'disabled')) continue;
    if ((type === 'checkbox' || type === 'radio') && !has(tag, 'checked')) continue;
    fields.push([name, attr(tag, 'value') ?? (type === 'checkbox' ? 'on' : '')]);
  }
  for (const m of formHtml.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    const name = attr(`<select${m[1]}>`, 'name');
    if (!name || has(`<select${m[1]}>`, 'disabled')) continue;
    const options = [...m[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map((o) => ({ tag: `<option${o[1]}>`, text: textOf(o[2]) }));
    const chosen = options.find((o) => has(o.tag, 'selected')) || options[0];
    fields.push([name, chosen ? attr(chosen.tag, 'value') ?? chosen.text : '']);
  }
  return fields;
}
const orderFormOf = (html) => cut(html, '<form class="pk-order" id="pakke-form"', '</form>');
const dateFormOf = (html) => cut(html, '<form class="pk-date-form"', '</form>');
const addFormOf = (html) => cut(html, '<form class="add-form pv-add"', '</form>');
const valueOf = (fields, name) => fields.filter(([n]) => n === name).map(([, v]) => v);
// Teksten, som kunden ser den uden JavaScript: rækker og linjer med hidden er ikke med.
const visibleText = (html) => textOf(html.replace(/<(tr|li|p)\b[^>]*\shidden(?=[\s>])[^>]*>[\s\S]*?<\/\1>/g, ''));
const postFields = (agent, url, fields) => agent.post(url).type('form').send(new URLSearchParams(fields).toString());

// Kundens cookie, som browseren ville få den.
function cartOf(res) {
  const raw = (res.headers['set-cookie'] || []).find((c) => c.startsWith('lol='));
  assert.ok(raw, 'svaret satte ingen cookie');
  return JSON.parse(Buffer.from(raw.split(';')[0].slice(4), 'base64').toString('utf8')).cart;
}

// En bekræftet booking, der optager al den pynt, der er af varen, i perioden.
async function bookAll(ctx, slug, start, end) {
  ctx.db.run('UPDATE products SET quantity = 1 WHERE slug = :slug', { slug });
  const other = request.agent(ctx.app);
  await sendInquiry({ agent: other, db: ctx.db }, { slug, start, end, fulfilment: 'afhentning' });
  const _csrf = await csrfOf(other);
  await other.post('/forespoergsel/send').type('form').send({ _csrf, name: 'Anden Kunde', email: 'anden@eksempel.dk', phone: '12345678', accept: '1' }).expect(302);
  const id = ctx.db.get('SELECT MAX(id) AS id FROM inquiries').id;
  inquiries.changeStatus(ctx.db, id, 'bekraeftet');
}

const LEDIG = 'Ser ledig ud i perioden. Vi tjekker dato, lager og bemanding, før du får et tilbud.';
const OPTAGET = 'Ser optaget ud i perioden. Du kan stadig sende en forespørgsel – så foreslår vi et alternativ.';
const FORSLAG = '/tilbud';

// ---------- Testens egne varer og pakker ----------
// Demo-indholdet (version 4) har ingen bordbaserede opsætninger, ingen ydelser og ingen vare med fri plads mere. Pakkesiden og
// produktsiden kan stadig vise dem, så testene, der skal bruge dem, opretter dem selv med bordopsaetninger(db):
//   – »Lanterner til otte borde«: 8 bordlanterner og et skilt, dækker 8 borde, tilvalg »To ekstra bordlanterner« (op til 4 gange)
//     og en lyskæde,
//   – »Reception med bue og ti borde«: blomsterbue, skilt, bordlys og 10 bordlanterner, dækker 10 borde (op til 5 tilvalg),
//   – »Lanterner og blomstervæg til otte borde«: som den første med en blomstervæg oveni,
//   – »Opsætning af pynt«: en ydelse uden pris, lejeperiode og mål.
// Alle hører til »Butik og erhverv«. Lejeperioden er efter aftale (0 dage), og ingen har depositum.
const AFTALE = { included_days: 0, extra_day_price: 0, deposit: 0 };
const TESTVARER = [
  {
    slug: 'bordlanterne', name: 'Bordlanterne til ét bord', placement: 'begge', weatherproof: 0, price: 110, ...AFTALE,
    summary: 'Lanterne med LED-lys og en bordløber – pynt til ét bord.', description: 'Én lanterne pynter ét bord.',
    dimensions: 'Højde 28 cm · fylder ca. 40 × 25 cm på bordet', includes: 'Lanterne med LED-lys\nBordløber, 2 m',
    needs_power: 0, power_note: 'Lyset kører på batteri.', setup: 'ingen', setup_note: 'Læg løberen midt på bordet, og stil lanternen ovenpå.', quantity: 30,
    image: ['bordlys', 'Lanterne med LED-lys på en bordløber midt på et dækket bord'],
  },
  {
    slug: 'skilt-paa-staffeli', name: 'Skilt på staffeli', placement: 'begge', weatherproof: 0, price: 295, ...AFTALE,
    summary: 'Et skilt på staffeli, der byder kunderne velkommen ved indgangen.', description: 'Skiltet står på et staffeli i træ.',
    dimensions: 'Højde 150 cm · bredde 60 cm', includes: 'Tavle\nStaffeli i træ',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Slå staffeliet ud, og stil tavlen på.', quantity: 4,
    image: ['firma-indgang', 'Skilt på staffeli ved indgangen til en butik'],
  },
  {
    slug: 'blomsterbue', name: 'Blomsterbue til indgangen', placement: 'begge', weatherproof: 1, price: 1195, ...AFTALE,
    summary: 'En rund bue med kunstige blomster til indgangen.', description: 'Buen er et rundt stel med kunstige blomster og tåler regn.',
    dimensions: 'Bredde 180 cm · højde 230 cm · dybde 50 cm', includes: 'Bue med fødder\nKunstige blomster',
    needs_power: 0, power_note: '', setup: 'mulig', setup_note: 'Samles af to personer på ca. 30 minutter. Vi kan også stille den op for dig.', quantity: 1,
    clearance: 'Fri passage 150 cm i bredden og 215 cm i højden',
    image: ['om-os-have', 'Blomsterbue med kunstige blomster foran en indgang, en person ved siden af som målestok'],
  },
  {
    slug: 'blomstervaeg', name: 'Blomstervæg med lys', placement: 'indendoers', weatherproof: 0, price: 895, ...AFTALE, featured: 1,
    summary: 'En væg på 2,2 × 2,2 m med stof, kunstige blomster og lyskæder.', description: 'Blomstervæggen står på gulvet op ad en væg.',
    dimensions: 'Bredde 220 cm · højde 220 cm · dybde 60 cm', includes: 'Stel med fødder\nStof\nKunstige blomster\nLyskæder med batterier',
    needs_power: 0, power_note: 'Lyskæderne kører på batterier.', setup: 'mulig', setup_note: 'Samles af to personer på ca. 20 minutter. Vi kan også stille den op for dig.', quantity: 2,
    clearance: 'Kræver 2,5 m fri væg og 2,4 m til loftet',
    image: ['erhverv-vindue-sommer', 'Blomstervæg med lyskæder i en reception, to personer foran som målestok'],
  },
  {
    slug: 'opsaetning-af-pynt', name: 'Opsætning af pynt', placement: 'begge', weatherproof: 0, price: 0, ...AFTALE,
    summary: 'Vi sætter pynten op og tager den ned igen.', description: 'Vi sætter pynten op og tager den ned igen. Fortæl os om stedet, så sender vi et tilbud.',
    dimensions: '', includes: 'Opsætning af pynten\nNedtagning af pynten', needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Vi sætter pynten op og tager den ned igen.', quantity: 5,
    image: ['erhverv-vindue-jul', 'Butiksvindue med julepynt'],
  },
];
const BORD_TILVALG = (max) => ['bordlanterne', 'To ekstra bordlanterner', { quantity: 2, adds_tables: 2, max_count: max }];
const BORD_IKKE_MED = 'Borde, stole, duge og service på billedet.';
const TESTPAKKER = [
  {
    slug: 'lanterner-otte-borde', name: 'Lanterner til otte borde', tables: 8, price: 995, ...AFTALE, image_url: '/img/seed/erhverv-reception-jul.svg',
    image_alt: 'Otte dækkede borde i en kantine set lidt oppefra, en lanterne på hvert bord og et skilt ved døren',
    situation: 'Til receptionen, kantinen eller butikken med op til otte borde',
    summary: 'En lanterne til hvert af otte borde og et skilt ved indgangen.', description: 'Du får en lanterne med bordløber til hvert bord og et skilt til indgangen.',
    space_needed: 'Hver lanterne fylder ca. 40 × 25 cm midt på bordet. Skiltet fylder ca. 60 × 60 cm på gulvet.',
    power_needed: 'Kræver ikke strøm – lanternerne har LED-lys på batteri', setup_time: 'Ca. 30 minutter for 2 personer', not_included: BORD_IKKE_MED,
    items: [['bordlanterne', 8], ['skilt-paa-staffeli', 1]],
    addons: [BORD_TILVALG(4), ['lyskaede-20-m', 'Tilføj lyskæde over bordene']],
  },
  {
    slug: 'reception-ti-borde', name: 'Reception med bue og ti borde', tables: 10, price: 2495, ...AFTALE, image_url: '/img/seed/erhverv-reception-foraar.svg',
    image_alt: 'Skilt med lanterner forrest, blomsterbue bagved og dækkede borde med lanterner længere tilbage',
    situation: 'Til receptioner med op til ti borde – ved selvafhentning',
    summary: 'Blomsterbue, skilt med lanterner og en bordlanterne til hvert af ti borde.', description: 'Pakken dækker indgangen, skiltet og bordene.',
    space_needed: 'Buen fylder 180 × 50 cm og kræver fri passage på 150 cm i bredden. Skiltet fylder ca. 1,5 × 1 m.',
    power_needed: 'Kræver ikke strøm – alt lys kører på batterier', setup_time: 'Ca. 1 time for 2 personer. Vi kan også stille op – det kræver et tilbud.', not_included: BORD_IKKE_MED,
    items: [['blomsterbue', 1], ['skilt-paa-staffeli', 1], ['bordlys-led', 1], ['bordlanterne', 10]],
    addons: [BORD_TILVALG(5), ['blomstervaeg', 'Tilføj blomstervæg'], ['lysbuer', 'Tilføj lysbuer langs stien']],
  },
  {
    slug: 'lanterner-og-blomstervaeg', name: 'Lanterner og blomstervæg til otte borde', tables: 8, price: 1795, ...AFTALE, image_url: '/img/seed/erhverv-reception-sommer.svg',
    image_alt: 'Reception med blomstervæg for enden og otte dækkede borde med lanterner foran',
    situation: 'Til receptionen eller kantinen med op til otte borde – indendørs',
    summary: 'Lanterner til otte borde, et skilt og en blomstervæg.', description: 'Pakken er lanternerne til otte borde med en blomstervæg oveni.',
    space_needed: 'Blomstervæggen kræver 2,5 m fri væg og 2,4 m til loftet.',
    power_needed: 'Kræver ikke strøm – alt lys kører på batterier', setup_time: 'Ca. 1 time for 2 personer', not_included: BORD_IKKE_MED,
    items: [['bordlanterne', 8], ['skilt-paa-staffeli', 1], ['blomstervaeg', 1]],
    addons: [BORD_TILVALG(4), ['lyskaede-20-m', 'Tilføj lyskæde over bordene']],
  },
];

// Opretter testens varer og pakker (se ovenfor) i en ny database fra setup().
function bordopsaetninger(db) {
  const erhverv = db.get("SELECT id FROM occasions WHERE slug = 'erhverv'").id;
  const cols = (row) => Object.keys(row);
  const insert = (table, row) => {
    db.run(`INSERT INTO ${table} (${cols(row).join(', ')}) VALUES (${cols(row).map((c) => `:${c}`).join(', ')})`, row);
    return db.get('SELECT last_insert_rowid() AS id').id;
  };
  for (const { image: [img, alt], ...p } of TESTVARER) {
    const pid = insert('products', p);
    db.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:pid, :url, :alt, 0)', { pid, url: `/img/seed/${img}.svg`, alt });
    db.run('INSERT INTO product_occasions (product_id, occasion_id) VALUES (:pid, :erhverv)', { pid, erhverv });
  }
  for (const { items, addons, ...pk } of TESTPAKKER) {
    const id = insert('packages', { ...pk, occasion_id: erhverv });
    db.run('INSERT INTO package_occasions (package_id, occasion_id) VALUES (:id, :erhverv)', { id, erhverv });
    for (const [slug, quantity] of items) db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :pid, :quantity)', { id, pid: productId(db, slug), quantity });
    addons.forEach(([slug, label, extra = {}], sort) => db.run(
      `INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
       VALUES (:id, :pid, :label, :sort, :quantity, :adds_tables, :max_count)`,
      { id, pid: productId(db, slug), label, sort, quantity: 1, adds_tables: 0, max_count: 1, ...extra },
    ));
  }
}
// setup() med testens egne varer og pakker.
function setupMedBorde() {
  const ctx = setup();
  bordopsaetninger(ctx.db);
  return ctx;
}
// Lysbuerne kræver, at vi selv sætter dem op. Ingen pakke i demo-indholdet har dem som del, så testene lægger dem i
// »Sommerlys i en lille have«, når de skal se, hvad det betyder for opsætning og nedtagning.
function medLysbuer(db) {
  db.run(`INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :pid, 1)`, { id: packageId(db, 'sommerfest-lille-have'), pid: productId(db, 'lysbuer') });
}

// ---------- En periode på én dag ----------

describe('en lejeperiode skrevet ud', () => {
  test('en periode på én dag er en enkelt dato – flere dage er fra og til', () => {
    assert.equal(format.period('2027-05-07', '2027-05-07'), '7. maj 2027');
    assert.equal(format.period('2027-05-07', '2027-05-09'), '7. maj 2027 – 9. maj 2027');
    assert.equal(format.period('2027-12-31', '2028-01-01'), '31. december 2027 – 1. januar 2028');
    assert.equal(format.period('', '2027-05-09'), '');
    assert.equal(format.period('2027-05-07', ''), '');
  });

  test('pakke- og produktsiden skriver en enkelt dag som »7. maj 2027 (1 dag)«', async () => {
    const { agent } = setup();
    for (const url of ['/opsaetninger/cafe-indgang-foraar', '/pynt/plantekummer-foraar']) {
      const html = textOf(mainOf(await page(agent, `${url}?fra=2027-05-07&til=2027-05-07`)));
      assert.match(html, /Din periode: 7\. maj 2027 \(1 dag\)/, url);
      assert.doesNotMatch(html, /7\. maj 2027 – 7\. maj 2027/, url);
    }
    const flere = textOf(mainOf(await page(agent, '/pynt/plantekummer-foraar?fra=2027-05-07&til=2027-05-09')));
    assert.match(flere, /Din periode: 7\. maj 2027 – 9\. maj 2027 \(3 dage\)/);
  });

  test('oversigten og kvitteringen i »Min forespørgsel« skriver også en enkelt dag som én dato', async () => {
    const ctx = setup();
    const { res, _csrf } = await sendInquiry(ctx, { slug: 'plantekummer-foraar', start: '2027-05-07', end: '2027-05-07', fulfilment: 'afhentning' });
    assert.equal(res.status, 302);
    const oversigt = textOf(mainOf(await page(ctx.agent, '/forespoergsel/oversigt')));
    assert.match(oversigt, /7\. maj 2027 \(1 dag\)/);
    assert.doesNotMatch(oversigt, /7\. maj 2027 – 7\. maj 2027/);
    await ctx.agent.post('/forespoergsel/send').type('form').send({ _csrf, name: 'Mette Madsen', email: 'mette@eksempel.dk', phone: '20304050', accept: '1' }).expect(302);
    assert.doesNotMatch(textOf(mainOf(await page(ctx.agent, '/forespoergsel/tak'))), /7\. maj 2027 – 7\. maj 2027/);
    for (const mail of ctx.sent) assert.doesNotMatch(mail.text, /7\. maj 2027 – 7\. maj 2027/);
  });
});

describe('mål med bredden først', () => {
  test('widthFirst flytter bredden forrest, når den kendes – og lader resten stå', () => {
    assert.equal(format.widthFirst('Højde 150 cm · bredde 60 cm'), 'Bredde 60 cm · højde 150 cm');
    assert.equal(format.widthFirst('Højde 180 cm · bredde 70 cm · dybde 55 cm · vægt ca. 18 kg'), 'Bredde 70 cm · højde 180 cm · dybde 55 cm · vægt ca. 18 kg');
    assert.equal(format.widthFirst('Bredde 220 cm · højde 220 cm · dybde 60 cm'), 'Bredde 220 cm · højde 220 cm · dybde 60 cm'); // står allerede forrest
    assert.equal(format.widthFirst('Diameter 50 cm'), 'Diameter 50 cm'); // ingen bredde
    // Ord efter bredden (»pr. bue«) gælder alle målene: bredden kommer forrest, og ordene står sidst (afsnit 7.2: bredde først).
    assert.equal(format.widthFirst('Højde 220 cm · bredde 160 cm pr. bue'), 'Bredde 160 cm · højde 220 cm pr. bue');
    assert.equal(format.widthFirst('Højde 150 cm · bredde 60 cm (sammenklappet) · dybde 40 cm'), 'Bredde 60 cm (sammenklappet) · højde 150 cm · dybde 40 cm');
    assert.equal(format.widthFirst('Højde 220 cm · bredden 160 cm'), 'Højde 220 cm · bredden 160 cm'); // ikke et mål for bredden
    assert.equal(format.widthFirst(''), '');
    assert.equal(format.widthFirst(null), '');
  });
});

// ---------- Pakkesiden: rækkefølge og indhold ----------

describe('navne inde i en sætning', () => {
  test('lowerFirst gør kun første bogstav småt – og lader forkortelser og egennavne stå', () => {
    assert.equal(format.lowerFirst('Bordlanterne til ét bord'), 'bordlanterne til ét bord');
    assert.equal(format.lowerFirst('Bordlys med LED (sæt af 6)'), 'bordlys med LED (sæt af 6)');
    assert.equal(format.lowerFirst('LED-lyskæde'), 'LED-lyskæde');
    assert.equal(format.lowerFirst('Butik og erhverv'), 'butik og erhverv');
    assert.equal(format.lowerFirst('Å'), 'å');
    assert.equal(format.lowerFirst(''), '');
    assert.equal(format.lowerFirst(null), '');
  });

  test('pakke- og produktsiden skriver »LED« med store bogstaver inde i sætninger', async () => {
    const { agent } = setup();
    const vare = textOf(mainOf(await page(agent, '/pynt/bordlys-led')));
    assert.match(vare, /Om bordlys med LED \(sæt af 6\)/);
    const pakke = textOf(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have')));
    assert.match(pakke, /Se bordlys med LED \(sæt af 6\) for sig/);
    assert.match(pakke, /1 × bordlys med LED \(sæt af 6\)/);
    assert.doesNotMatch(pakke + vare, /med led\b/);
  });
});

describe('pakkesiden – de otte dele i rækkefølge', () => {
  test('delene står i den rækkefølge, de skal læses på mobil', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    assertOrder(html, [
      'class="gallery', '<h1>Lanterner til otte borde</h1>', 'form="pakke-form">Føj til forespørgsel</button>',
      '>Det ser du på billedet</h2>', '>Indhold og praktisk</h2>', '>Vælg dato', '>Tilvalg</h2>', '>Service og samlet pris</h2>',
      'type="submit">Føj til forespørgsel</button>', 'Sammenlign med',
    ], 'pakkesiden');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  });

  test('1: galleriet viser pakkens billede og delenes billeder – med mærket »Inspiration«', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const gallery = cut(html, '<div class="gallery-track"', '</div>');
    const images = [...gallery.matchAll(/<img\b[^>]*>/g)].map(([tag]) => ({ src: attr(tag, 'src'), alt: attr(tag, 'alt') }));
    assert.deepEqual(images.map((i) => i.src), ['/img/seed/erhverv-reception-jul.svg', '/img/seed/bordlys.svg', '/img/seed/firma-indgang.svg']);
    for (const img of images) assert.ok(img.alt.length > 10, `billedet ${img.src} mangler en beskrivelse`);
    assert.equal((gallery.match(/class="mark mark-inspiration"/g) || []).length, 3);
    // Længere nede er de samme billedfiler ren pynt.
    const parts = cut(html, '<section class="pk-parts"', '</section>');
    for (const [tag] of parts.matchAll(/<img\b[^>]*>/g)) assert.equal(attr(tag, 'alt'), '');
  });

  test('2: navn, hvem pakken passer til, prisgrundlag og knappen står før indholdet', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const head = cut(html, '<div class="pk-head', '<div class="pk-main">');
    const text = textOf(head);
    assertOrder(text, ['Lanterner til otte borde', 'Til receptionen, kantinen eller butikken med op til otte borde', '995 kr.', 'Lejeperiode efter aftale', 'Eksempelpris inkl. moms', 'Dækker op til 8 borde', 'Føj til forespørgsel'], 'pakkens hoved');
    // Knappen øverst hører til formularen længere nede, så tilvalg og dato kommer med.
    assert.match(head, /<button class="[^"]*btn-primary[^"]*" type="submit" form="pakke-form">Føj til forespørgsel<\/button>/);
    assert.match(html, /<form class="pk-order" id="pakke-form" method="post" action="\/forespoergsel\/opsaetning" novalidate/);

    // En pakke med fast lejeperiode: »for op til 7 dage«, ekstra dage og depositum.
    const have = textOf(cut(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have')), '<div class="pk-head', '<div class="pk-main">'));
    assertOrder(have, ['325 kr.', 'for op til 7 dage', 'Eksempelpris inkl. moms', 'Derefter 20 kr. pr. ekstra dag', 'Depositum 300 kr.'], 'sommerlysets hoved');
    assert.doesNotMatch(have, /Dækker op til/); // pakken er ikke bundet til borde
  });

  test('3: »Det ser du på billedet« folder hver del ud med antal, navn, mål, strøm, enkeltpris og »Lej kun denne«', async () => {
    const { agent, db } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const parts = cut(html, '<section class="pk-parts"', '</section>');
    const details = [...parts.matchAll(/<details\b[\s\S]*?<\/details>/g)].map((m) => m[0]);
    assert.equal(details.length, 2);
    const bord = textOf(details[0]);
    assertOrder(bord, ['8 ×', 'Bordlanterne til ét bord', 'Antal 8 stk. i pakken', 'Mål Højde 28 cm', 'Strøm Kræver ikke strøm. Lyset kører på batteri.', 'Enkeltpris 110 kr. pr. stk.', 'Eksempelpris inkl. moms', 'Lej kun denne'], 'bordlanternen');
    const skilt = textOf(details[1]);
    assertOrder(skilt, ['1 ×', 'Skilt på staffeli', 'Mål Bredde 60 cm · højde 150 cm', 'Enkeltpris 295 kr. pr. stk.', 'Lej kun denne'], 'skiltet');
    // »Lej kun denne« lægger delen i forespørgslen i det antal, pakken har.
    const fields = formFields(cut(details[0], '<form', '</form>'));
    assert.deepEqual(valueOf(fields, 'kind'), ['product']);
    assert.deepEqual(valueOf(fields, 'id'), [String(productId(db, 'bordlanterne'))]);
    assert.deepEqual(valueOf(fields, 'qty'), ['8']);
    // Det, der ikke er med, står tydeligt lige under delene.
    assert.match(textOf(parts), /Ikke med: Borde, stole, duge og service på billedet\./);
  });

  test('4: indhold og praktisk – plads, strøm, opsætningstid, vejr, fri passage, mål, lejeperiode og mulighederne', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/reception-ti-borde'));
    const facts = cut(html, '<section class="pk-facts', '</section>');
    const text = textOf(facts);
    assertOrder(text, [
      'Indhold og praktisk', 'I pakken: 1 × blomsterbue til indgangen, 10 × bordlanterne til ét bord',
      'Plads Buen fylder 180 × 50 cm', 'Strøm Kræver ikke strøm – alt lys kører på batterier', 'Opsætningstid Ca. 1 time for 2 personer',
      'Vejr Noget af pynten skal stå i ly – se de enkelte dele', 'Fri passage', 'Fri passage 150 cm i bredden og 215 cm i højden',
      'Mål', 'Bredde 180 cm · højde 230 cm · dybde 50 cm', 'Lejeperiode Efter aftale',
      'Du henter selv i Roskilde 0 kr.', 'Levering Kræver tilbud', 'Opsætning Kræver tilbud', 'Nedtagning Kræver tilbud',
    ], 'indhold og praktisk');

    const have = textOf(cut(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have')), '<section class="pk-facts', '</section>'));
    assert.match(have, /Lejeperiode Op til 7 dage er med i prisen\./);
    assert.match(have, /Vejr Tåler regn/);
  });

  test('5: datovalget har »Første dag« og »Sidste dag« som datofelter, og den valgte dato står skrevet ud på dansk', async () => {
    const { agent } = setup();
    const tom = mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have'));
    const form = dateFormOf(tom);
    assert.match(form, /<form class="pk-date-form" method="get" action="\/opsaetninger\/sommerfest-lille-have#dato" novalidate/);
    assert.match(form, /<label for="fra">Første dag<\/label>\s*<input type="date" id="fra" name="fra" value="" min="2026-11-22"/);
    assert.match(form, /<label for="til">Sidste dag<\/label>\s*<input type="date" id="til" name="til" value="" min="2026-11-22"/);
    assert.match(form, /<button class="btn btn-ghost" type="submit">Se pris og ledighed<\/button>/);
    assert.doesNotMatch(tom, /data-pk-date-result/); // uden dato: ingen periodepris og ingen besked om ledighed
    assert.doesNotMatch(textOf(tom), /Ser ledig ud|Ser optaget ud/);

    // 10 dage: pakken 325 + 3 ekstra dage à 20 = 385
    const valgt = mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have?fra=2026-12-01&til=2026-12-10'));
    const dato = cut(valgt, '<section class="pk-date', '</section>');
    assert.match(dato, /id="fra" name="fra" value="2026-12-01"/);
    assert.match(dato, /id="til" name="til" value="2026-12-10" min="2026-12-01"/);
    assert.match(dato, /<p class="pk-date-text" id="fra-udskrevet"[^>]*>tirsdag den 1\. december 2026<\/p>/);
    assert.match(dato, /<p class="pk-date-text" id="til-udskrevet"[^>]*>torsdag den 10\. december 2026<\/p>/);
    assert.match(dato, /id="fra"[^>]*aria-describedby="fra-udskrevet"/);
    const text = textOf(dato);
    assertOrder(text, ['Din periode: 1. december 2026 – 10. december 2026 (10 dage)', '385 kr. for 10 dage', 'Eksempelpris inkl. moms', LEDIG], 'svaret på datovalget');
    // Datoerne følger med, når pakken lægges i forespørgslen.
    assert.match(orderFormOf(valgt), /<input type="hidden" name="start" value="2026-12-01"><input type="hidden" name="end" value="2026-12-10">/);
    assert.ok(links(dato).some((l) => l.href === '/opsaetninger/sommerfest-lille-have#dato' && l.text === 'Nulstil dato'));
  });

  test('6: hvert tilvalg har foto, tekst og merpris – afkrydsning ved ét valg, antal-vælger ved flere', async () => {
    const { agent, db } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const addons = cut(html, '<section class="pk-addons', '</section>');
    const rows = [...addons.matchAll(/<li class="pk-addon[\s\S]*?<\/li>/g)].map((m) => m[0]);
    assert.equal(rows.length, 2);
    const bordId = productId(db, 'bordlanterne');
    const lysId = productId(db, 'lyskaede-20-m');

    // Bord-tilvalget kan vælges op til 4 gange: en antal-vælger 0 … 4, der selv siger, hvad hvert valg koster og dækker.
    const bord = rows[0];
    assert.match(bord, /<img class="pk-addon-img" src="\/img\/seed\/bordlys\.svg" alt=""/);
    assert.match(bord, new RegExp(`<label class="pk-addon-name" for="tilvalg-antal-${bordId}">To ekstra bordlanterner</label>`));
    const select = cut(bord, '<select', '</select>');
    assert.match(select, new RegExp(`<select id="tilvalg-antal-${bordId}" name="addon_count_${bordId}"`));
    const options = [...select.matchAll(/<option value="(\d+)"( selected)?>([^<]*)<\/option>/g)].map((m) => ({ value: m[1], selected: !!m[2], text: m[3] }));
    assert.deepEqual(options.map((o) => o.value), ['0', '1', '2', '3', '4']);
    assert.deepEqual(options.filter((o) => o.selected).map((o) => o.value), ['0']);
    assert.equal(options[0].text, 'Ingen ekstra');
    // Kort nok til at stå helt i feltet på en telefon: stk., merpris og borde i alt.
    assert.equal(options[1].text, '2 stk. · +220 kr. · 10 borde'); // 1 × 2 stk. × 110 kr.
    assert.equal(options[4].text, '8 stk. · +880 kr. · 16 borde');
    assert.match(textOf(bord), /Du har pynt til 8 borde/);
    assert.match(bord, /Du har pynt til <strong data-pk-covered>8 borde<\/strong>/);
    assert.match(textOf(bord), /\+220 kr\. for 2 stk\. Eksempelpris inkl\. moms/);

    // Lyskæden kan vælges én gang: en afkrydsning med produktets id som værdi.
    const lys = rows[1];
    assert.match(lys, /<img class="pk-addon-img" src="[^"]+" alt="[^"]{10,}"/); // billedet står ikke andre steder på siden
    assert.match(lys, new RegExp(`<label class="pk-addon-name" for="tilvalg-${lysId}">Tilføj lyskæde over bordene</label>`));
    assert.match(lys, new RegExp(`<input type="checkbox" id="tilvalg-${lysId}" name="addons" value="${lysId}" data-pk-check>`));
    assert.doesNotMatch(lys, /<select/);
    assert.match(textOf(lys), /\+225 kr\. for op til 7 dage Eksempelpris inkl\. moms/); // lyskæden har sin egen lejeperiode
    assert.doesNotMatch(textOf(lys), /Du har pynt til/); // kun bord-tilvalget viser virkningen på bordene
  });

  test('7: service og samlet pris – afhentning eller levering, opsætning, nedtagning, tabellen og »Det kræver et tilbud«', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const service = cut(html, '<section class="pk-service', '</section>');
    assert.match(service, /<input type="radio" id="hent-selv" name="fulfilment" value="afhentning" data-pk-fulfilment>/);
    assert.match(service, /<input type="radio" id="lever" name="fulfilment" value="levering" data-pk-fulfilment>/);
    // Opsætning og nedtagning tilbydes altid – også når alle dele er nemme at sætte op selv.
    assert.match(service, /<input type="checkbox" id="vil-have-opsat" value="1" data-pk-service="opsaetning" name="wants_setup">/);
    assert.match(service, /<input type="checkbox" id="vil-have-taget-ned" value="1" data-pk-service="nedtagning" name="wants_takedown">/);
    const text = textOf(service);
    assertOrder(text, [
      'Afhentning eller levering', 'Jeg henter selv Roskilde · 0 kr.', 'Lever til mig Kræver tilbud',
      'Opsætning og nedtagning', 'Sæt pynten op for mig Kræver tilbud', 'Tag pynten ned igen Kræver tilbud',
      'Pakken Lejeperiode efter aftale 995 kr.', 'Leje i alt', '995 kr.', 'Alle beløb er eksempelpriser inkl. moms',
      'Det kræver et tilbud', 'Føj til forespørgsel',
    ], 'service og samlet pris');
    // Uden tilvalg og depositum står de rækker der ikke.
    const visible = visibleText(service);
    assert.doesNotMatch(visible, /Depositum|To ekstra bordlanterner|Du henter selv 0 kr\./);
    assert.match(visible, /Ingenting endnu\. Levering, opsætning og nedtagning kræver et tilbud, hvis du vælger dem\./);

    // Depositum og kundens tidligere valg af afhentning vises, når de findes.
    const have = cut(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have')), '<section class="pk-service', '</section>');
    assert.match(visibleText(have), /Depositum Betales særskilt og fås tilbage 300 kr\./);
  });

  test('8: »Sammenlign med …« for andre pakker i samme gruppe – og et link til guiden, når pakken har en', async () => {
    const { agent } = setup();
    const html = mainOf(await page(agent, '/opsaetninger/paaskehaven'));
    const more = links(cut(html, '<section class="pk-more"', '</section>'));
    assert.ok(more.some((l) => l.href === '/opsaetninger/sammenlign?p=paaskehaven&p=julehuset' && l.text.startsWith('Sammenlign med Jul i forhaven')), JSON.stringify(more));
    assert.ok(more.some((l) => l.href === '/inspiration/paaskepynt-hjemme-butik-kontor' && l.text.includes('Sådan pynter du op til påske')), 'link til guiden');

    // To andre pakker i gruppen: ét link til hver – og ét til alle tre.
    const jul = links(cut(mainOf(await page(agent, '/opsaetninger/julehuset')), '<section class="pk-more"', '</section>'));
    assert.ok(jul.some((l) => l.href === '/opsaetninger/sammenlign?p=julehuset&p=uhyggelig-indkoersel'));
    assert.ok(jul.some((l) => l.href === '/opsaetninger/sammenlign?p=julehuset&p=paaskehaven'));
    assert.ok(jul.some((l) => l.href === '/opsaetninger/sammenlign?p=julehuset&p=uhyggelig-indkoersel&p=paaskehaven'));
    assert.ok(!jul.some((l) => l.href.startsWith('/inspiration/')), 'julehuset har ingen guide');

    // Ingen andre pakker i gruppen: intet »Sammenlign«, men stadig en vej videre.
    const have = cut(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have')), '<section class="pk-more"', '</section>');
    assert.doesNotMatch(have, /Sammenlign/);
    assert.ok(links(have).some((l) => l.href.startsWith('/opsaetninger')));
  });
});

// ---------- Flow 1: fra pakkesiden med borde til forespørgslen ----------

describe('flow 1 – lanterner til 10 borde', () => {
  test('(a) pakkesiden med ?borde=10 har bord-tilvalget forvalgt → formularen, som den står, giver pakke × 1, bordlanterne × 2 og 10 borde', async () => {
    const { agent, db } = setupMedBorde();
    // Adressen, som pakkefinderen lavede den: antal borde og anledning.
    const url = '/opsaetninger/lanterner-otte-borde?borde=10&anledning=erhverv';
    const html = mainOf(await page(agent, url));
    const head = textOf(cut(html, '<div class="pk-head', '<div class="pk-main">'));
    assert.match(head, /Til 10 borde/);
    assert.match(head, /Vi har valgt 1 × »To ekstra bordlanterner« for dig, så du har pynt til 10 borde\./);
    assert.match(head, /Leje i alt med dine valg 1\.215 kr\./); // 995 + 1 × 2 × 110
    const bordId = productId(db, 'bordlanterne');
    const form = orderFormOf(html);
    assert.match(form, new RegExp(`<select id="tilvalg-antal-${bordId}" name="addon_count_${bordId}"[^>]*>\\s*<option value="0">Ingen ekstra</option>\\s*<option value="1" selected>`));
    assert.match(form, /Du har pynt til <strong data-pk-covered>10 borde<\/strong>/);

    const fields = formFields(form);
    assert.deepEqual(valueOf(fields, `addon_count_${bordId}`), ['1']);
    assert.deepEqual(valueOf(fields, 'tables'), ['10']);
    assert.deepEqual(valueOf(fields, 'finder_occasion'), ['erhverv']);
    assert.deepEqual(valueOf(fields, 'addons'), []); // lyskæden er ikke valgt
    const res = await postFields(agent, '/forespoergsel/opsaetning', fields).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');

    const cart = cartOf(res);
    assert.deepEqual(cart.items, [{ kind: 'package', id: packageId(db, 'lanterner-otte-borde'), qty: 1 }, { kind: 'product', id: bordId, qty: 2 }]);
    assert.equal(cart.tables, 10);
    assert.equal(cart.finder.occasion, 'erhverv');
    const trin1 = textOf(mainOf(await page(agent, '/forespoergsel')));
    assert.match(trin1, /Lanterner til otte borde/);
    assert.match(trin1, /Bordlanterne til ét bord/);
    assert.match(trin1, /1\.215 kr\./);
  });

  test('(b) uden ?borde: vælger kunden selv ét bord-tilvalg, bliver forespørgslen den samme', async () => {
    const { agent, db } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const bordId = productId(db, 'bordlanterne');
    const fields = formFields(orderFormOf(html));
    assert.deepEqual(valueOf(fields, `addon_count_${bordId}`), ['0']); // intet er valgt på forhånd
    assert.deepEqual(valueOf(fields, 'tables'), []);
    assert.deepEqual(valueOf(fields, 'finder_occasion'), []);
    // Kunden vælger »2 stk. ekstra« i antal-vælgeren.
    const chosen = fields.map(([name, value]) => (name === `addon_count_${bordId}` ? [name, '1'] : [name, value]));
    const res = await postFields(agent, '/forespoergsel/opsaetning', chosen).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    const cart = cartOf(res);
    assert.deepEqual(cart.items, [{ kind: 'package', id: packageId(db, 'lanterner-otte-borde'), qty: 1 }, { kind: 'product', id: bordId, qty: 2 }]);
    assert.equal(cart.tables, 10); // pakkens 8 borde + 1 × 2
    assert.match(textOf(mainOf(await page(agent, '/forespoergsel'))), /1\.215 kr\./);
  });

  test('formularen, som den står uden valg, lægger kun pakken i – og kunden sendes altid til trin 1', async () => {
    const { agent, db } = setupMedBorde();
    const fields = formFields(orderFormOf(await page(agent, '/opsaetninger/lanterner-otte-borde')));
    assert.deepEqual(fields.map(([n]) => n).sort(), ['_csrf', `addon_count_${productId(db, 'bordlanterne')}`, 'id'].sort());
    const res = await postFields(agent, '/forespoergsel/opsaetning', fields).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    const cart = cartOf(res);
    assert.deepEqual(cart.items, [{ kind: 'package', id: packageId(db, 'lanterner-otte-borde'), qty: 1 }]);
    assert.equal(cart.tables, 8);
    assert.ok(!cart.wantsSetup && !cart.wantsTakedown);
  });
});

// ---------- ?borde, anledning og sted fra adressen ----------

describe('pakkesiden med valg fra pakkefinderen', () => {
  test('borde, anledning og sted sendes med som de skjulte felter tables, finder_occasion og finder_place', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde?borde=6&anledning=erhverv&sted=inde'));
    const fields = formFields(orderFormOf(html));
    assert.deepEqual(valueOf(fields, 'tables'), ['6']);
    assert.deepEqual(valueOf(fields, 'finder_occasion'), ['erhverv']);
    assert.deepEqual(valueOf(fields, 'finder_place'), ['inde']);
    const head = textOf(cut(html, '<div class="pk-head', '<div class="pk-main">'));
    assert.match(head, /Til 6 borde Pakken har pynt til op til 8 borde\./);
    // Seks borde er dækket: intet tilvalg er valgt på forhånd.
    assert.match(orderFormOf(html), /<option value="0" selected>Ingen ekstra<\/option>/);
    // Valgene følger også med gennem datotjekket og tilbage fra »Lej kun denne«.
    const dato = formFields(dateFormOf(html));
    assert.deepEqual([valueOf(dato, 'borde'), valueOf(dato, 'anledning'), valueOf(dato, 'sted')], [['6'], ['erhverv'], ['inde']]);
    const back = valueOf(formFields(cut(html, '<form method="post" action="/forespoergsel/tilfoej"', '</form>')), 'back');
    assert.deepEqual(back, ['/opsaetninger/lanterner-otte-borde?borde=6&anledning=erhverv&sted=inde']);

    const valgt = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde?fra=2027-05-07&til=2027-05-09&borde=6&anledning=erhverv&sted=inde'));
    assert.deepEqual(valueOf(formFields(orderFormOf(valgt)), 'tables'), ['6']);
    assert.deepEqual(valueOf(formFields(cut(valgt, '<form method="post" action="/forespoergsel/tilfoej"', '</form>')), 'back'),
      ['/opsaetninger/lanterner-otte-borde?fra=2027-05-07&til=2027-05-09&borde=6&anledning=erhverv&sted=inde']);
  });

  test('»Lej kun denne« kommer tilbage til pakkesiden med de samme valg', async () => {
    const { agent, db } = setupMedBorde();
    const url = '/opsaetninger/lanterner-otte-borde?fra=2027-05-07&til=2027-05-09&borde=10&anledning=erhverv&sted=inde';
    const html = mainOf(await page(agent, url));
    const fields = formFields(cut(html, '<form method="post" action="/forespoergsel/tilfoej"', '</form>'));
    const res = await postFields(agent, '/forespoergsel/tilfoej', fields).expect(302);
    assert.equal(res.headers.location, `${url}#tilfoejet`);
    const cart = cartOf(res);
    assert.deepEqual(cart.items, [{ kind: 'product', id: productId(db, 'bordlanterne'), qty: 8 }]);
    assert.deepEqual([cart.start, cart.end, cart.dateMode], ['2027-05-07', '2027-05-09', 'dato']);
    // En adresse med andet end de kendte valg bruges ikke: så går turen til varens egen side.
    for (const back of ['/opsaetninger/lanterner-otte-borde?borde=10&ond=1', '/opsaetninger/lanterner-otte-borde?sted=månen', '//ond.example/opsaetninger/x', '/opsaetninger/lanterner-otte-borde?borde=10#x']) {
      const evil = await postFields(agent, '/forespoergsel/tilfoej', fields.map(([n, v]) => (n === 'back' ? [n, back] : [n, v]))).expect(302);
      assert.equal(evil.headers.location, '/pynt/bordlanterne#tilfoejet', back);
    }
  });

  test('flere borde, end pakken dækker: bord-tilvalget er forvalgt i det antal, der skal til – og »Til N borde« står på siden', async () => {
    const { agent, db } = setupMedBorde();
    const bordId = productId(db, 'bordlanterne');
    // Receptionen dækker 10 borde, og hvert tilvalg giver 2 mere: 14 borde kræver 2 tilvalg (4 stk. à 110 kr.).
    const html = mainOf(await page(agent, '/opsaetninger/reception-ti-borde?borde=14'));
    const head = textOf(cut(html, '<div class="pk-head', '<div class="pk-main">'));
    assert.match(head, /Til 14 borde Vi har valgt 2 × »To ekstra bordlanterner« for dig, så du har pynt til 14 borde\./);
    assert.match(head, /Leje i alt med dine valg 2\.935 kr\./); // 2.495 + 2 × 2 × 110
    const form = orderFormOf(html);
    assert.deepEqual(valueOf(formFields(form), `addon_count_${bordId}`), ['2']);
    assert.match(form, /Du har pynt til <strong data-pk-covered>14 borde<\/strong>/);
    // Et ulige antal rundes op: 11 borde kræver ét tilvalg og giver pynt til 12.
    const elleve = mainOf(await page(agent, '/opsaetninger/reception-ti-borde?borde=11'));
    assert.deepEqual(valueOf(formFields(orderFormOf(elleve)), `addon_count_${bordId}`), ['1']);
    assert.match(orderFormOf(elleve), /Du har pynt til <strong data-pk-covered>12 borde<\/strong>/);
    assert.deepEqual(valueOf(formFields(orderFormOf(elleve)), 'tables'), ['11']);
  });

  test('flere borde, end pakken kan dække: siden siger det og linker til tilbudsformularen – intet er valgt på forhånd', async () => {
    const { agent, db } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde?borde=30'));
    const head = cut(html, '<div class="pk-head', '<div class="pk-main">');
    assert.match(textOf(head), /Til 30 borde Pakken kan højst dække 16 borde – også med tilvalg\. Fortæl os om stedet, så sender vi et forslag til alle 30 borde\./);
    assert.ok(links(head).some((l) => l.href === FORSLAG && l.text === 'Fortæl os om stedet, så sender vi et forslag'));
    const fields = formFields(orderFormOf(html));
    assert.deepEqual(valueOf(fields, `addon_count_${productId(db, 'bordlanterne')}`), ['0']);
    assert.match(orderFormOf(html), /Du har pynt til <strong data-pk-covered>8 borde<\/strong>/);
    // Knappen virker stadig: kunden kan sende en forespørgsel alligevel.
    assert.doesNotMatch(html, /<button\b[^>]*\sdisabled/);
    await agent.get(FORSLAG).expect(200);

    // En pakke uden borde: tallet følger med, men pakken er ikke bundet til borde.
    const have = mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have?borde=12'));
    assert.match(textOf(cut(have, '<div class="pk-head', '<div class="pk-main">')), /Til 12 borde Pynten i pakken er ikke bundet til et antal borde\./);
  });

  test('fjendtlige og meningsløse værdier i adressen ses der bort fra', async () => {
    const { agent, db } = setupMedBorde();
    const bordId = productId(db, 'bordlanterne');
    const hostile = [
      'borde=abc', 'borde=0', 'borde=-3', 'borde=41', 'borde=999999999999', 'borde=10.5', 'borde=1e1', 'borde=%3Cscript%3Ealert(1)%3C/script%3E',
      'borde=10&borde=12', 'borde[]=10', 'borde[a]=10',
      'anledning=%3Cscript%3Ealert(1)%3C/script%3E', 'anledning=findes-ikke', 'anledning=erhverv&anledning=jul', 'anledning[]=erhverv',
      'sted=m%C3%A5nen', 'sted=inde&sted=ude', 'sted[]=inde', 'fra[]=2027-05-07&til[]=2027-05-09',
    ];
    for (const query of hostile) {
      const res = await agent.get(`/opsaetninger/lanterner-otte-borde?${query}`);
      assert.equal(res.status, 200, query);
      const html = mainOf(res.text);
      const fields = formFields(orderFormOf(html));
      assert.deepEqual([valueOf(fields, 'tables'), valueOf(fields, 'finder_occasion'), valueOf(fields, 'finder_place')], [[], [], []], query);
      assert.deepEqual(valueOf(fields, `addon_count_${bordId}`), ['0'], query);
      assert.deepEqual([valueOf(fields, 'start'), valueOf(fields, 'end')], [[], []], query);
      assert.doesNotMatch(textOf(html), /Til \d+ borde|Til abc/, query);
      assert.doesNotMatch(res.text, /<script>alert|alert\(1\)|månen|findes-ikke/, query);
      assert.doesNotMatch(res.text, /undefined|NaN/, query);
    }
    // Et gyldigt valg sammen med et ugyldigt: det gyldige gælder.
    const blandet = formFields(orderFormOf(await page(agent, '/opsaetninger/lanterner-otte-borde?borde=10&anledning=findes-ikke&sted=ude')));
    assert.deepEqual([valueOf(blandet, 'tables'), valueOf(blandet, 'finder_occasion'), valueOf(blandet, 'finder_place')], [['10'], [], ['ude']]);
  });
});

// ---------- Merpris og tilvalg uden pris ----------

describe('tilvalgenes merpris', () => {
  test('merprisen er kun for det ekstra: antal × stk. pr. valg × produktets pris for perioden', async () => {
    const { agent } = setup();
    // Sommerlyset i 10 dage. Lysbuerne koster 650 kr. for 7 dage + 40 kr. pr. ekstra dag: 650 + 3 × 40 = 770.
    // Lyskæden: 225 + 3 × 15 = 270. Lanternerne: 145 + 3 × 10 = 175.
    const html = mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have?fra=2026-12-01&til=2026-12-10'));
    const rows = [...cut(html, '<section class="pk-addons', '</section>').matchAll(/<li class="pk-addon[\s\S]*?<\/li>/g)].map((m) => textOf(m[0]));
    assert.equal(rows.length, 3);
    assert.match(rows[0], /Tilføj 20 m ekstra lyskæde – til et større område .*\+270 kr\. Eksempelpris inkl\. moms/);
    assert.match(rows[1], /Tilføj lysbuer over indgangen .*\+770 kr\. Eksempelpris inkl\. moms/);
    assert.match(rows[2], /Tilføj 6 ekstra lanterner .*\+175 kr\. Eksempelpris inkl\. moms/);
    // Pakkens egen pris er uændret af tilvalgene: 325 + 3 × 20 = 385.
    const service = textOf(cut(html, '<section class="pk-service', '</section>'));
    assert.match(service, /Pakken for 10 dage 385 kr\./);
    assert.match(service, /Leje i alt for 10 dage 385 kr\./);

    // Uden periode er merprisen produktets grundpris for de dage, der er med – og summen er »fra«, fordi prisen vokser med dagene.
    const uden = mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have'));
    const first = textOf(cut(uden, '<li class="pk-addon', '</li>'));
    assert.match(first, /\+225 kr\. for op til 7 dage Eksempelpris inkl\. moms/);
    assert.match(textOf(cut(uden, '<section class="pk-service', '</section>')), /Leje i alt Vælg dato for at se prisen for din periode fra 325 kr\./);
  });

  test('et forvalgt bord-tilvalg står som sin egen række i tabellen – og summen er pakken plus det ekstra', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde?borde=12'));
    const service = cut(html, '<section class="pk-service', '</section>');
    const visible = visibleText(service);
    assertOrder(visible, ['Pakken Lejeperiode efter aftale 995 kr.', '2 × To ekstra bordlanterner Tilvalg 440 kr.', 'Leje i alt', '1.435 kr.'], 'tabellen');
    assert.doesNotMatch(visible, /Tilføj lyskæde over bordene/); // ikke valgt: rækken er skjult
  });

  test('et tilvalg uden pris viser »Pris efter aftale« – aldrig 0 kr.', async () => {
    const { agent, db } = setupMedBorde();
    db.run("UPDATE products SET price = 0 WHERE slug = 'lyskaede-20-m'");
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const rows = [...cut(html, '<section class="pk-addons', '</section>').matchAll(/<li class="pk-addon[\s\S]*?<\/li>/g)].map((m) => m[0]);
    assert.match(textOf(rows[1]), /Tilføj lyskæde over bordene .*Pris efter aftale$/);
    assert.doesNotMatch(textOf(rows[1]), /\d kr\.|Eksempelpris/);
    assert.match(textOf(rows[0]), /\+220 kr\./); // det andet tilvalg har stadig sin pris

    // Også i antal-vælgeren: bord-tilvalget uden pris tæller ikke med i summen, men står under »Det kræver et tilbud«.
    db.run("UPDATE products SET price = 0 WHERE slug = 'bordlanterne'");
    const forvalgt = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde?borde=10'));
    const select = cut(forvalgt, '<select', '</select>');
    assert.match(select, /<option value="1" selected>2 stk\. · Pris efter aftale · 10 borde<\/option>/);
    const service = cut(forvalgt, '<section class="pk-service', '</section>');
    const visible = visibleText(service);
    assert.match(visible, /1 × To ekstra bordlanterner Tilvalg Pris efter aftale/);
    assert.match(visible, /Leje i alt .*995 kr\./);
    assert.match(visible, /Det kræver et tilbud To ekstra bordlanterner \(pris efter aftale\)/);
    assert.doesNotMatch(visible.replace('Roskilde · 0 kr.', ''), /(^|\s)0 kr\./); // kun afhentningen koster 0 kr.
  });
});

// ---------- Ledighed: en uforpligtende besked ----------

describe('ledighed er en uforpligtende besked', () => {
  test('pakkesiden: »Ser ledig ud« og »Ser optaget ud« – uden lagerantal, og knappen spærres aldrig', async () => {
    const ctx = setup();
    const { agent } = ctx;
    const url = '/opsaetninger/sommerfest-lille-have?fra=2026-12-01&til=2026-12-10';
    const ledig = mainOf(await page(agent, url));
    assert.ok(textOf(ledig).includes(LEDIG));
    assert.ok(!textOf(ledig).includes('Ser optaget ud'));

    // Al lyskæden er booket i to af dagene: pakken ser optaget ud.
    await bookAll(ctx, 'lyskaede-20-m', '2026-12-05', '2026-12-06');
    const optaget = mainOf(await page(agent, url));
    const text = textOf(optaget);
    assert.ok(text.includes(OPTAGET), 'beskeden »Ser optaget ud« mangler');
    assert.ok(!text.includes('Ser ledig ud'));
    // Den gamle side talte lageret op og spærrede knappen. Det gør den nye aldrig.
    assert.doesNotMatch(text, /Ledig i hele perioden|Ikke helt ledig|Kun \d+ ledig|er optaget\.|på lager|\d+ ledige/);
    assert.doesNotMatch(optaget, /<button\b[^>]*\sdisabled/);
    assert.doesNotMatch(optaget, /aria-disabled="true"/);
    assert.equal((optaget.match(/>Føj til forespørgsel<\/button>/g) || []).length, 2);
    // Prisen for perioden står der stadig.
    assert.match(text, /385 kr\. for 10 dage/);
    // Tilvalget med ekstra lyskæde ser også optaget ud – men kan stadig vælges.
    const row = cut(optaget, '<li class="pk-addon', '</li>');
    assert.match(textOf(row), /Ser optaget ud i perioden – du kan stadig vælge det, så foreslår vi et alternativ\./);
    assert.doesNotMatch(row, /<input\b[^>]*\sdisabled/);
    // De andre tilvalg er ikke berørt.
    const rows = [...cut(optaget, '<section class="pk-addons', '</section>').matchAll(/<li class="pk-addon[\s\S]*?<\/li>/g)].map((m) => textOf(m[0]));
    assert.doesNotMatch(rows[1], /Ser optaget ud/);

    // Formularen kan sendes, som den står: pakken og datoerne lander i forespørgslen.
    const res = await postFields(agent, '/forespoergsel/opsaetning', formFields(orderFormOf(optaget))).expect(302);
    assert.equal(res.headers.location, '/forespoergsel');
    const cart = cartOf(res);
    assert.equal(cart.items.length, 1);
    assert.deepEqual([cart.start, cart.end], ['2026-12-01', '2026-12-10']);

    // Uden for de bookede dage ser den ledig ud igen.
    assert.ok(textOf(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have?fra=2026-12-07&til=2026-12-10'))).includes(LEDIG));
  });

  test('et tilvalg kan se optaget ud, selv om pakken ser ledig ud', async () => {
    const ctx = setup();
    await bookAll(ctx, 'lysbuer', '2026-12-05', '2026-12-06');
    const html = mainOf(await page(ctx.agent, '/opsaetninger/sommerfest-lille-have?fra=2026-12-01&til=2026-12-10'));
    assert.ok(textOf(cut(html, '<section class="pk-date', '</section>')).includes(LEDIG));
    const rows = [...cut(html, '<section class="pk-addons', '</section>').matchAll(/<li class="pk-addon[\s\S]*?<\/li>/g)].map((m) => m[0]);
    assert.doesNotMatch(textOf(rows[0]), /Ser optaget ud/);
    assert.match(textOf(rows[1]), /Tilføj lysbuer over indgangen .*Ser optaget ud i perioden/);
    assert.doesNotMatch(rows[1], /<input\b[^>]*\sdisabled/);
  });

  test('produktsiden: samme besked, ingen lagerantal, og knappen spærres aldrig', async () => {
    const ctx = setup();
    const { agent, db } = ctx;
    const url = '/pynt/oplyst-rensdyr?fra=2026-12-01&til=2026-12-16';
    const ledig = mainOf(await page(agent, url));
    assertOrder(textOf(ledig), ['Din periode: 1. december 2026 – 16. december 2026 (16 dage)', '425 kr. for 16 dage', 'Eksempelpris inkl. moms', LEDIG], 'svaret på datovalget'); // 395 + 2 × 15
    // Der er fire rensdyr. Fem ser optaget ud – men siden siger ikke, hvor mange der er.
    const fem = mainOf(await page(agent, `${url}&antal=5`));
    assert.ok(textOf(fem).includes(OPTAGET));
    assert.match(textOf(fem), /2\.125 kr\. for 5 stk\. i 16 dage/);
    assert.match(textOf(fem), /425 kr\. pr\. stk\./);
    assert.doesNotMatch(textOf(fem), /Kun \d|\d+ ledig|på lager|4 stk\./);
    assert.doesNotMatch(fem, /<button\b[^>]*\sdisabled/);
    // Formularen, som den står, lægger alle fem i forespørgslen med datoerne.
    const fields = formFields(addFormOf(fem));
    assert.deepEqual([valueOf(fields, 'qty'), valueOf(fields, 'start'), valueOf(fields, 'end')], [['5'], ['2026-12-01'], ['2026-12-16']]);
    const res = await postFields(agent, '/forespoergsel/tilfoej', fields).expect(302);
    assert.equal(res.headers.location, '/pynt/oplyst-rensdyr#tilfoejet');
    assert.deepEqual(cartOf(res).items, [{ kind: 'product', id: productId(db, 'oplyst-rensdyr'), qty: 5 }]);
  });
});

// ---------- Ugyldige datoer ----------

describe('ugyldige datoer giver en dansk fejl ved feltet og ingen periodepris', () => {
  const CASES = [
    ['før den tidligste dag', 'fra=2026-11-01&til=2026-11-05', 'start', 'Lejen kan tidligst starte 22. november 2026.'],
    ['sidste dag før første dag', 'fra=2027-05-09&til=2027-05-07', 'end', 'Sidste dag kan ikke ligge før første dag.'],
    ['vrøvl i første dag', 'fra=snart&til=2027-05-07', 'start', 'Datoen er ikke gyldig. Vælg første dag i kalenderen.'],
    ['en dato, der ikke findes', 'fra=2027-05-07&til=2027-02-30', 'end', 'Datoen er ikke gyldig. Vælg sidste dag i kalenderen.'],
    ['kun første dag', 'fra=2027-05-07', 'end', 'Vælg den dag, du afleverer pynten igen.'],
    ['kun sidste dag', 'til=2027-05-07', 'start', 'Vælg den dag, lejen skal starte.'],
    ['for lang periode', 'fra=2027-01-01&til=2027-06-01', 'end', 'En lejeperiode kan højst vare 90 dage. Kontakt os for længere leje.'],
    ['fjendtlig tekst', 'fra=%22%3E%3Cscript%3Ealert(1)%3C/script%3E&til=2027-05-07', 'start', 'Datoen er ikke gyldig. Vælg første dag i kalenderen.'],
  ];
  const field = { start: 'fra', end: 'til' };

  for (const [url, name] of [['/opsaetninger/sommerfest-lille-have', 'pakkesiden'], ['/pynt/oplyst-rensdyr', 'produktsiden']]) {
    test(`${name}: fejlen står ved feltet, og intet regnes eller sendes med videre`, async () => {
      const { agent } = setup();
      for (const [what, query, key, message] of CASES) {
        const res = await agent.get(`${url}?${query}`);
        assert.equal(res.status, 200, what);
        const html = mainOf(res.text);
        const dato = cut(html, '<section class="pk-date', '</section>');
        assert.match(dato, new RegExp(`<p class="error" id="${key}-fejl">${message.replace(/[.?]/g, '\\$&')}</p>`), what);
        assert.match(dato, new RegExp(`id="${field[key]}"[^>]*aria-describedby="${field[key]}-udskrevet ${key}-fejl" aria-invalid="true"`), what);
        // Ingen periodepris, ingen besked om ledighed – og ingen datoer i formularerne med »Føj til forespørgsel«.
        assert.doesNotMatch(html, /data-pk-date-result/, what);
        assert.doesNotMatch(textOf(html), /Din periode:|Ser ledig ud|Ser optaget ud|for \d+ dage?(?! er med)/, what);
        assert.doesNotMatch(html, /<input type="hidden" name="(start|end)"/, what);
        assert.doesNotMatch(res.text, /<script>alert|alert\(1\)/, what);
        // Knappen virker stadig: datoen kan vælges i »Min forespørgsel«.
        assert.doesNotMatch(html, /<button\b[^>]*\sdisabled/, what);
      }
    });
  }

  test('en gyldig dato, kunden har skrevet, står i feltet igen – vrøvl gør ikke', async () => {
    const { agent } = setup();
    const tidlig = dateFormOf(await page(agent, '/opsaetninger/sommerfest-lille-have?fra=2026-11-01&til=2026-11-05'));
    assert.match(tidlig, /id="fra" name="fra" value="2026-11-01"/);
    assert.match(tidlig, /id="til" name="til" value="2026-11-05"/);
    const junk = dateFormOf(await page(agent, '/pynt/oplyst-rensdyr?fra=snart&til=2027-05-07'));
    assert.match(junk, /id="fra" name="fra" value=""/);
    assert.match(junk, /id="til" name="til" value="2027-05-07"/);
  });
});

// ---------- Datoer fra »Min forespørgsel« ----------

describe('perioden fra »Min forespørgsel«', () => {
  const STEP1 = { action: 'continue', date_mode: 'dato', start: '2027-05-07', end: '2027-05-09', postcode: '4000', fulfilment: 'afhentning' };
  async function withPeriod() {
    const ctx = setup();
    ctx._csrf = await csrfOf(ctx.agent);
    await ctx.agent.post('/forespoergsel/tilfoej').type('form').send({ _csrf: ctx._csrf, kind: 'product', id: productId(ctx.db, 'bordlys-led'), qty: 1 }).expect(302);
    await ctx.agent.post('/forespoergsel').type('form').send({ _csrf: ctx._csrf, ...STEP1 }).expect(302);
    return ctx;
  }

  test('kender kunden datoen, bruger pakke- og produktsiden den – uden at kunden skal vælge igen', async () => {
    const { agent } = await withPeriod();
    const pakke = mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have'));
    assert.match(dateFormOf(pakke), /id="fra" name="fra" value="2027-05-07"/);
    assert.match(textOf(pakke), /Din periode: 7\. maj 2027 – 9\. maj 2027 \(3 dage\)/);
    assert.match(orderFormOf(pakke), /<input type="hidden" name="start" value="2027-05-07"><input type="hidden" name="end" value="2027-05-09">/);
    // Afhentning er valgt i forespørgslen og står valgt her.
    assert.match(orderFormOf(pakke), /name="fulfilment" value="afhentning" data-pk-fulfilment checked/);
    assert.doesNotMatch(dateFormOf(pakke), /Nulstil dato/); // datoen er ikke valgt her på siden
    const vare = mainOf(await page(agent, '/pynt/oplyst-rensdyr'));
    assert.match(textOf(vare), /Din periode: 7\. maj 2027 – 9\. maj 2027 \(3 dage\)/);
    assert.match(addFormOf(vare), /<input type="hidden" name="start" value="2027-05-07"><input type="hidden" name="end" value="2027-05-09">/);
  });

  test('»Jeg kender ikke datoen endnu« lækker ikke de gamle datoer til pakke- og produktsiden', async () => {
    const ctx = await withPeriod();
    const { agent, db } = ctx;
    const later = await agent.post('/forespoergsel').type('form').send({ _csrf: ctx._csrf, ...STEP1, action: 'update', date_mode: 'senere', when_text: 'Til sommer' }).expect(302);
    const before = cartOf(later);
    assert.deepEqual([before.dateMode, before.start, before.end], ['senere', '2027-05-07', '2027-05-09']); // datoerne ligger der stadig

    for (const url of ['/opsaetninger/sommerfest-lille-have', '/pynt/oplyst-rensdyr']) {
      const html = mainOf(await page(agent, url));
      assert.match(dateFormOf(html), /id="fra" name="fra" value=""/, url);
      assert.match(dateFormOf(html), /id="til" name="til" value=""/, url);
      assert.doesNotMatch(html, /<input type="hidden" name="(start|end)"/, url);
      assert.doesNotMatch(html, /2027-05-0[79]/, url);
      assert.doesNotMatch(textOf(html), /Din periode:|for 3 dage|7\. maj 2027|Ser ledig ud|Ser optaget ud/, url);
    }

    // Lægges pakken og varen i, som siderne sender dem, er svaret stadig »Jeg kender ikke datoen endnu«.
    const pakke = await postFields(agent, '/forespoergsel/opsaetning', formFields(orderFormOf(await page(agent, '/opsaetninger/sommerfest-lille-have')))).expect(302);
    assert.equal(cartOf(pakke).dateMode, 'senere');
    const vare = await postFields(agent, '/forespoergsel/tilfoej', formFields(addFormOf(await page(agent, '/pynt/oplyst-rensdyr')))).expect(302);
    assert.equal(cartOf(vare).dateMode, 'senere');
    assert.equal(cartOf(vare).items.length, 3);
    assert.match(await page(agent, '/forespoergsel'), /id="date_mode-senere" name="date_mode" value="senere" checked/);

    // Vælger kunden selv en periode på siden, gælder den.
    const valgt = await page(agent, '/opsaetninger/sommerfest-lille-have?fra=2027-06-04&til=2027-06-06');
    assert.match(valgt, /<input type="hidden" name="start" value="2027-06-04"><input type="hidden" name="end" value="2027-06-06">/);
    const res = await postFields(agent, '/forespoergsel/opsaetning', formFields(orderFormOf(valgt))).expect(302);
    const after = cartOf(res);
    assert.deepEqual([after.dateMode, after.start, after.end], ['dato', '2027-06-04', '2027-06-06']);
    assert.equal(packageId(db, 'sommerfest-lille-have'), after.items.find((i) => i.kind === 'package').id);
  });
});

// ---------- Opsætning kræves ----------

describe('opsætning og nedtagning', () => {
  test('har en del »opsætning udføres af os«, er opsætning og nedtagning valgt og låst – og følger med i forespørgslen', async () => {
    const { agent, db } = setup();
    medLysbuer(db);
    const html = mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have'));
    const service = cut(html, '<section class="pk-service', '</section>');
    // Låst med aria-disabled (ikke disabled), så de kan nås med tastaturet – se testen længere nede.
    assert.match(service, /<input type="checkbox" id="vil-have-opsat" value="1" data-pk-service="opsaetning" checked aria-disabled="true" aria-describedby="service-laast">/);
    assert.match(service, /<input type="checkbox" id="vil-have-taget-ned" value="1" data-pk-service="nedtagning" checked aria-disabled="true" aria-describedby="service-laast">/);
    assert.match(service, /<input type="hidden" name="wants_setup" value="1"><input type="hidden" name="wants_takedown" value="1">/);
    assert.match(service, /<fieldset class="fieldset pk-setup">/); // forklaringen hænger på hver afkrydsning – ikke to gange
    assert.match(textOf(service), /Lysbuer \(sæt af 3\) sætter vi altid selv op og tager ned igen\. Derfor er begge dele valgt\./);
    // Begge dele står under »Det kræver et tilbud« fra start.
    const visible = visibleText(service);
    assert.match(visible, /Det kræver et tilbud Opsætning Nedtagning/);
    assert.doesNotMatch(visible, /Ingenting endnu/);

    const fields = formFields(orderFormOf(html));
    assert.deepEqual([valueOf(fields, 'wants_setup'), valueOf(fields, 'wants_takedown')], [['1'], ['1']]);
    const cart = cartOf(await postFields(agent, '/forespoergsel/opsaetning', fields).expect(302));
    assert.deepEqual([cart.wantsSetup, cart.wantsTakedown], [true, true]);
  });

  test('ellers er begge dele et frit valg, der ikke er sat på forhånd', async () => {
    const { agent } = setupMedBorde();
    for (const slug of ['lanterner-otte-borde', 'reception-ti-borde', 'sommerfest-lille-have']) {
      const service = cut(mainOf(await page(agent, `/opsaetninger/${slug}`)), '<section class="pk-service', '</section>');
      assert.doesNotMatch(service, /\s(checked|disabled)(?=[\s>])/, slug);
      assert.doesNotMatch(service, /<input type="hidden" name="wants_/, slug);
      assert.match(service, /name="wants_setup">/, slug);
      assert.match(service, /name="wants_takedown">/, slug);
    }
    // Kunden sætter begge flueben: valget lander i forespørgslen sammen med levering.
    const fields = formFields(orderFormOf(await page(agent, '/opsaetninger/lanterner-otte-borde')));
    const cart = cartOf(await postFields(agent, '/forespoergsel/opsaetning', [...fields, ['fulfilment', 'levering'], ['wants_setup', '1'], ['wants_takedown', '1']]).expect(302));
    assert.deepEqual([cart.fulfilment, cart.wantsSetup, cart.wantsTakedown], ['levering', true, true]);
  });
});

// ---------- Prismærke og »Spar« ----------

describe('prismærket og »Spar«', () => {
  test('alle beløb er eksempelpriser, indtil priserne er godkendt – derefter »inkl. moms«', async () => {
    const { agent, db } = setupMedBorde();
    const urls = ['/opsaetninger/lanterner-otte-borde?borde=10&fra=2027-05-07&til=2027-05-09', '/pynt/oplyst-rensdyr?fra=2026-12-01&til=2026-12-16'];
    const before = await Promise.all(urls.map((url) => page(agent, url)));
    // Pakkesiden: ved prisen øverst, ved hver dels enkeltpris, ved periodeprisen, ved hvert tilvalg og under tabellen.
    const pakke = mainOf(before[0]);
    assert.ok((pakke.match(/<span class="price-note price-note-example">Eksempelpris inkl\. moms<\/span>/g) || []).length >= 6);
    assert.match(pakke, /<p class="price-note price-note-block price-note-example">Alle beløb er eksempelpriser inkl\. moms<\/p>/);
    assert.match(cut(pakke, '<div class="price-row pk-price">', '</div>'), /995 kr\.[\s\S]*Eksempelpris inkl\. moms/);
    // Produktsiden: ved prisen og ved periodeprisen.
    const vare = mainOf(before[1]);
    assert.match(cut(vare, '<div class="price-row pk-price">', '</div>'), /395 kr\.[\s\S]*Eksempelpris inkl\. moms/);
    assert.match(cut(vare, '<div class="price-row pk-period-price">', '</div>'), /425 kr\. for 16 dage[\s\S]*Eksempelpris inkl\. moms/);

    db.setSetting('prices_approved', '1');
    for (const url of urls) {
      const html = mainOf(await page(agent, url));
      assert.doesNotMatch(html, /[Ee]ksempelpris/, url);
      assert.match(html, /<span class="price-note">inkl\. moms<\/span>/, url);
    }
    assert.match(mainOf(await page(agent, urls[0])), /<p class="price-note price-note-block">Alle beløb er inkl\. moms<\/p>/);
  });

  test('en vare eller pakke uden pris har intet prismærke ved »Pris efter aftale«', async () => {
    const { agent, db } = setup();
    db.run("UPDATE packages SET price = 0 WHERE slug = 'cafe-indgang-foraar'");
    const head = cut(mainOf(await page(agent, '/opsaetninger/cafe-indgang-foraar')), '<div class="pk-head', '<div class="pk-main">');
    assert.match(textOf(head), /Pris efter aftale/);
    assert.doesNotMatch(cut(head, '<div class="price-row pk-price">', '</div>'), /price-note/);
    const service = cut(mainOf(await page(agent, '/opsaetninger/cafe-indgang-foraar')), '<section class="pk-service', '</section>');
    assert.match(visibleText(service), /Pakken Lejeperiode efter aftale Pris efter aftale Leje i alt Lejeperiode efter aftale Pris efter aftale .*Det kræver et tilbud Caféens indgang – forår \(pris efter aftale\)/);
    assert.doesNotMatch(visibleText(service).replace('Roskilde · 0 kr.', ''), /(^|\s)0 kr\.|[Ee]ksempelpris/);
  });

  test('»Spar« er skjult, indtil priserne er godkendt', async () => {
    const { agent, db } = setupMedBorde();
    assert.doesNotMatch(await page(agent, '/opsaetninger/lanterner-otte-borde'), /Spar \d/);
    db.setSetting('prices_approved', '1');
    // Delene hver for sig: 8 × 110 + 295 = 1.175. Pakken: 995. Forskel: 180.
    assert.match(textOf(mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'))), /Spar 180 kr\. i forhold til at leje delene hver for sig/);
    // Mangler en del sin pris, kan der ikke regnes en besparelse.
    db.run("UPDATE products SET price = 0 WHERE slug = 'skilt-paa-staffeli'");
    assert.doesNotMatch(await page(agent, '/opsaetninger/lanterner-otte-borde'), /Spar \d/);
  });
});

// ---------- Produktsiden ----------

describe('produktsiden', () => {
  test('tæt på knappen står tingene i rækkefølgen: navn, pris, mål, fri plads, strøm, vejr, opsætning, dato, antal og knap', async () => {
    const { agent } = setupMedBorde();
    const html = mainOf(await page(agent, '/pynt/blomstervaeg'));
    assertOrder(html, [
      'class="gallery', '<h1>Blomstervæg med lys</h1>', '<p class="price-big">895 kr.</p>', 'Lejeperiode efter aftale', 'Eksempelpris inkl. moms',
      '<strong>Mål</strong>Bredde 220 cm · højde 220 cm · dybde 60 cm', '<strong>Fri plads</strong>Kræver 2,5 m fri væg og 2,4 m til loftet',
      '<strong>Kræver ikke strøm</strong>Lyskæderne kører på batterier.', '<strong>Kun til indendørs brug</strong>',
      '<strong>Vi kan sætte den op for dig</strong>Samles af to personer på ca. 20 minutter. Vi kan også stille den op for dig. Opsætning kræver et tilbud.',
      '<label for="fra">Første dag</label>', '<label for="til">Sidste dag</label>', '<label for="qty">Antal</label>', 'type="submit">Føj til forespørgsel</button>',
      '>Om blomstervæg med lys</h2>', '>Det følger med</h2>', '>Se den i en færdig opsætning</h2>', '>Passer godt sammen med</h2>',
    ], 'produktsiden');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    // Alt det praktiske står i samme felt som knappen.
    const box = cut(html, '<div class="buy-box pv-box">', '<div class="details-grid');
    for (const part of ['<strong>Mål</strong>', '<strong>Fri plads</strong>', 'id="fra"', 'id="qty"', '>Føj til forespørgsel</button>']) assert.ok(box.includes(part), part);
    // Pakken, den indgår i, og varer til samme anledning.
    assert.ok(links(html).some((l) => l.href === '/opsaetninger/lanterner-og-blomstervaeg'));
    assert.ok(links(cut(html, 'id="rel-title"', '</section>')).some((l) => l.href.startsWith('/pynt/')));
  });

  test('bredden står først i målene, når den kendes', async () => {
    const { agent } = setupMedBorde();
    assert.ok((await page(agent, '/pynt/skilt-paa-staffeli')).includes('<strong>Mål</strong>Bredde 60 cm · højde 150 cm'));
    assert.ok((await page(agent, '/pynt/oplyst-rensdyr')).includes('<strong>Mål</strong>Bredde 45 cm · højde 150 cm · længde 130 cm'));
    assert.ok((await page(agent, '/pynt/julekrans-med-lys')).includes('<strong>Mål</strong>Diameter 60 cm'));
  });

  test('fri passage eller fri plads har sin egen linje, når feltet er udfyldt – og ingen linje, når det er tomt', async () => {
    const { agent, db } = setupMedBorde();
    const bue = await page(agent, '/pynt/blomsterbue');
    assert.ok(bue.includes('<strong>Fri passage</strong>150 cm i bredden og 215 cm i højden'));
    assert.ok(!bue.includes('Fri passage</strong>Fri passage'));
    assertOrder(bue, ['<strong>Mål</strong>', '<strong>Fri passage</strong>', '<strong>Kræver ikke strøm</strong>', '<strong>Tåler regn</strong>'], 'buens linjer');
    assert.ok((await page(agent, '/pynt/blomstervaeg')).includes('<strong>Fri plads</strong>Kræver 2,5 m fri væg og 2,4 m til loftet'));
    const rensdyr = mainOf(await page(agent, '/pynt/oplyst-rensdyr'));
    assert.doesNotMatch(rensdyr, /Fri passage|Fri plads/);
    assert.ok(rensdyr.includes('<strong>Kræver strøm</strong>Kræver en udendørs stikkontakt inden for 10 meter.'));
    // Et felt, ejeren selv har udfyldt, vises som det står.
    db.run("UPDATE products SET clearance = 'Mindst 1 m fri plads rundt om' WHERE slug = 'oplyst-rensdyr'");
    assert.ok((await page(agent, '/pynt/oplyst-rensdyr')).includes('<strong>Fri plads</strong>Mindst 1 m fri plads rundt om'));
  });

  test('en ydelse viser ingen tomme oplysninger, intet vejr- eller opsætningsmærke og intet datovalg – den kræver et tilbud', async () => {
    const { agent, db } = setupMedBorde();
    const html = mainOf(await page(agent, '/pynt/opsaetning-af-pynt?fra=2027-05-07&til=2027-05-09&antal=4'));
    const box = cut(html, '<div class="buy-box pv-box">', '<div class="details-grid');
    const text = textOf(box);
    // Afsnit 4.1: ydelsen viser både »Pris efter aftale« og »Lejeperiode efter aftale«.
    assertOrder(text, ['Opsætning af pynt', 'Pris efter aftale', 'Lejeperiode efter aftale', 'Kræver tilbud', 'Opsætning Vi sætter pynten op og tager den ned igen.', 'Føj til forespørgsel'], 'ydelsens felt');
    assert.doesNotMatch(text, /Mål|Spørg os|strøm|Tåler regn|Skal stå i ly|Kun til indendørs brug|Nem at sætte op selv|Eksempelpris|Antal/);
    assert.doesNotMatch(html, /Vælg dato|Første dag|Sidste dag|id="fra"|id="til"|data-pk-dates|Din periode|<select/);
    assert.doesNotMatch(box, /<strong>\s*<\/strong>|<li>\s*<\/li>|<ul class="facts pv-facts">\s*<\/ul>/);
    // Den lægges i forespørgslen som noget, der kræver et tilbud – uden datoer og altid én.
    const fields = formFields(addFormOf(html));
    assert.deepEqual(fields.map(([n]) => n).sort(), ['_csrf', 'id', 'kind', 'qty']);
    assert.deepEqual(valueOf(fields, 'qty'), ['1']);
    const res = await postFields(agent, '/forespoergsel/tilfoej', fields).expect(302);
    assert.deepEqual(cartOf(res).items, [{ kind: 'product', id: productId(db, 'opsaetning-af-pynt'), qty: 1 }]);
    assert.ok(!cartOf(res).start);
    const trin1 = textOf(mainOf(await page(agent, '/forespoergsel')));
    assert.match(trin1, /Opsætning af pynt/);
    assert.match(trin1, /Det kræver et tilbud .*Opsætning af pynt \(Pris efter aftale\)/);

    // Uden tekst om opsætning er der slet ingen liste med oplysninger.
    db.run("UPDATE products SET setup_note = '' WHERE slug = 'opsaetning-af-pynt'");
    assert.doesNotMatch(mainOf(await page(agent, '/pynt/opsaetning-af-pynt')), /class="facts/);
  });

  test('antal: 1–20 uanset lageret, ?antal vælger på forhånd, og prisen for perioden gælder antallet', async () => {
    const { agent, db } = setupMedBorde();
    // Der er fire skilte på lager – men siden spørger kun, hvor mange kunden vil leje.
    const html = mainOf(await page(agent, '/pynt/skilt-paa-staffeli'));
    const select = cut(html, '<select id="qty" name="qty"', '</select>');
    const options = [...select.matchAll(/<option( selected)?>(\d+)<\/option>/g)].map((m) => ({ selected: !!m[1], value: Number(m[2]) }));
    assert.deepEqual(options.map((o) => o.value), Array.from({ length: 20 }, (_, i) => i + 1));
    assert.deepEqual(options.filter((o) => o.selected).map((o) => o.value), [1]);
    assert.doesNotMatch(textOf(html), /på lager|\d+ ledig|Kun \d/);

    // Tre rensdyr i 16 dage: (395 + 2 × 15) × 3 = 1.275.
    const tre = mainOf(await page(agent, '/pynt/oplyst-rensdyr?fra=2026-12-01&til=2026-12-16&antal=3'));
    assert.match(cut(tre, '<select id="qty" name="qty"', '</select>'), /<option selected>3<\/option>/);
    assert.match(textOf(tre), /1\.275 kr\. for 3 stk\. i 16 dage/);
    assert.match(textOf(tre), /425 kr\. pr\. stk\./);
    assert.deepEqual(valueOf(formFields(dateFormOf(tre)), 'antal'), ['3']); // antallet følger med gennem datotjekket
    const res = await postFields(agent, '/forespoergsel/tilfoej', formFields(addFormOf(tre))).expect(302);
    assert.deepEqual(cartOf(res).items, [{ kind: 'product', id: productId(db, 'oplyst-rensdyr'), qty: 3 }]);

    // Lejeperiode efter aftale: prisen er den samme, og perioden bekræftes i tilbuddet.
    const skilt = textOf(mainOf(await page(agent, '/pynt/skilt-paa-staffeli?fra=2027-05-07&til=2027-05-09&antal=2')));
    assert.match(skilt, /Din periode: 7\. maj 2027 – 9\. maj 2027 \(3 dage\) 590 kr\. for 2 stk\. Eksempelpris inkl\. moms 295 kr\. pr\. stk\. · Lejeperioden er efter aftale/);
    assert.doesNotMatch(skilt, /for 3 dage|i 3 dage/);

    // Meningsløse antal er 1.
    for (const antal of ['abc', '0', '-2', '999', '2.5', '%3Cscript%3E', '3&antal=4']) {
      const page1 = await agent.get(`/pynt/skilt-paa-staffeli?antal=${antal}`);
      assert.equal(page1.status, 200, antal);
      assert.match(cut(mainOf(page1.text), '<select id="qty" name="qty"', '</select>'), /<option selected>1<\/option>/, antal);
      assert.doesNotMatch(page1.text, /undefined|NaN|<script>alert/, antal);
    }
  });

  test('en vare uden pris, der ikke er en ydelse, har stadig mål og datovalg – og »Pris efter aftale« uden prismærke', async () => {
    const { agent, db } = setupMedBorde();
    db.run("UPDATE products SET price = 0 WHERE slug = 'skilt-paa-staffeli'");
    const html = mainOf(await page(agent, '/pynt/skilt-paa-staffeli?fra=2027-05-07&til=2027-05-09'));
    const box = textOf(cut(html, '<div class="buy-box pv-box">', '<div class="details-grid'));
    assertOrder(box, ['Skilt på staffeli', 'Pris efter aftale', 'Mål Bredde 60 cm · højde 150 cm', 'Første dag', 'Din periode: 7. maj 2027 – 9. maj 2027 (3 dage)', 'Varen har ingen fast pris – du får prisen i tilbuddet.', LEDIG, 'Antal', 'Føj til forespørgsel'], 'vare uden pris');
    assert.doesNotMatch(box, /Eksempelpris|(^|\s)0 kr\./);
  });
});

// ---------- Skjulte varer og pakker ----------

describe('skjulte og ukendte adresser', () => {
  test('en skjult vare eller pakke findes ikke – heller ikke med datoer eller borde i adressen', async () => {
    const { agent, db } = setupMedBorde();
    db.run("UPDATE products SET active = 0 WHERE slug = 'blomstervaeg'");
    db.run("UPDATE packages SET active = 0 WHERE slug = 'reception-ti-borde'");
    for (const url of ['/pynt/blomstervaeg', '/pynt/blomstervaeg?fra=2027-05-07&til=2027-05-09', '/opsaetninger/reception-ti-borde', '/opsaetninger/reception-ti-borde?borde=10', '/pynt/findes-ikke', '/opsaetninger/findes-ikke', '/pynt/BLOMSTERVAEG%00']) {
      const res = await agent.get(url);
      assert.equal(res.status, 404, url);
      assert.match(res.text, /<h1/);
    }
    // En skjult del er ikke et link på andre sider: pakken, den indgik i, viser den ikke blandt »Se den i en færdig opsætning«.
    const skilt = mainOf(await page(agent, '/pynt/skilt-paa-staffeli'));
    assert.ok(!links(skilt).some((l) => l.href === '/opsaetninger/reception-ti-borde'));
    assert.ok(links(skilt).some((l) => l.href === '/opsaetninger/lanterner-otte-borde'));
    // Et skjult tilvalg tilbydes ikke.
    db.run("UPDATE products SET active = 0 WHERE slug = 'lysbuer'");
    assert.doesNotMatch(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have')), /Tilføj lysbuer/);
  });
});

// ---------- Rettelser efter kontrollen ----------

describe('pakkesiden – det, kunden hører og ser, når der vælges om', () => {
  test('summen og bordene annonceres i én høflig live-region, der er tom, når siden hentes', async () => {
    const { agent } = setupMedBorde();
    const form = orderFormOf(mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde')));
    assert.match(form, /<p class="visually-hidden" role="status" aria-live="polite" aria-atomic="true" data-pk-announce><\/p>/);
  });

  test('antal-vælgerens merpris følger valget – og uden valg står prisen for ét valg', async () => {
    const { agent } = setupMedBorde();
    const ingen = cut(mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde')), '<li class="pk-addon pk-addon-count', '</li>');
    assert.match(textOf(ingen), /\+220 kr\. for 2 stk\./);
    // 12 borde: to valg er forvalgt, og linjen under vælgeren siger det samme som det valgte.
    const to = cut(mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde?borde=12')), '<li class="pk-addon pk-addon-count', '</li>');
    assert.match(to, /<option value="2" selected>4 stk\. · \+440 kr\. · 12 borde<\/option>/);
    assert.match(textOf(to), /\+440 kr\. for 4 stk\./);
    assert.match(to, /data-pk-addon-amount>\+440 kr\.</);
  });

  test('tegningerne under »Det ser du på billedet« har mærket »Inspiration« – og tilvalgenes små billeder er forklaret', async () => {
    const { agent, db } = setupMedBorde();
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const parts = cut(html, '<section class="pk-parts"', '</section>');
    const frames = [...parts.matchAll(/<div class="pk-part-media">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
    assert.equal(frames.length, 2);
    for (const f of frames) {
      assert.match(f, /<img class="pk-part-img" src="\/img\/seed\//);
      assert.match(f, /<span class="mark mark-inspiration">Inspiration<span class="visually-hidden">/);
    }
    const addons = cut(html, '<section class="pk-addons', '</section>');
    assert.match(textOf(addons), /Inspiration De små billeder er illustrationer og viser et eksempel på pynten\./);
    // Et eget foto (ikke en tegning) får intet mærke – og uden tegninger ved tilvalgene står forklaringen der ikke.
    db.run("UPDATE product_images SET url = '/uploads/eget.jpg' WHERE url LIKE '/img/seed/%'");
    const eget = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    assert.doesNotMatch(cut(eget, '<section class="pk-parts"', '</section>'), /mark-inspiration/);
    assert.doesNotMatch(cut(eget, '<section class="pk-addons', '</section>'), /De små billeder er illustrationer/);
  });

  test('en skjult del står i pakken uden »Lej kun denne« og uden link til en side, der ikke findes', async () => {
    const { agent, db } = setupMedBorde();
    db.run("UPDATE products SET active = 0 WHERE slug = 'skilt-paa-staffeli'");
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde'));
    const details = [...cut(html, '<section class="pk-parts"', '</section>').matchAll(/<details\b[\s\S]*?<\/details>/g)].map((m) => m[0]);
    const skilt = details.find((d) => /Skilt på staffeli/.test(d));
    assert.ok(skilt, 'delen står stadig i pakken');
    assert.match(textOf(skilt), /1 × Skilt på staffeli/);
    assert.match(textOf(skilt), /Bredde 60 cm/);
    assert.doesNotMatch(skilt, /Lej kun denne|<form|\/pynt\/skilt-paa-staffeli/);
    assert.ok(!links(html).some((l) => l.href === '/pynt/skilt-paa-staffeli'));
    // Den aktive del kan stadig lejes alene.
    assert.match(details.find((d) => /Bordlanterne/.test(d)), /Lej kun denne/);
  });
});

describe('opsætning og nedtagning, når en del kræver det', () => {
  test('afkrydsningerne kan nås med tastaturet, er låst med aria-disabled og nævner delen, der kræver det', async () => {
    const { agent, db } = setup();
    medLysbuer(db);
    const service = cut(mainOf(await page(agent, '/opsaetninger/sommerfest-lille-have')), '<section class="pk-service', '</section>');
    for (const id of ['vil-have-opsat', 'vil-have-taget-ned']) {
      const tag = service.match(new RegExp(`<input type="checkbox" id="${id}"[^>]*>`))[0];
      assert.ok(has(tag, 'checked'), id);
      assert.ok(!has(tag, 'disabled'), `${id} må ikke være disabled – så springes den over med Tab`);
      assert.equal(attr(tag, 'aria-disabled'), 'true', id);
      assert.equal(attr(tag, 'aria-describedby'), 'service-laast', id);
      assert.equal(attr(tag, 'name'), null, `${id}: værdien sendes med de skjulte felter`);
    }
    assert.match(textOf(service), /Lysbuer \(sæt af 3\) sætter vi altid selv op og tager ned igen\. Derfor er begge dele valgt\./);
  });
});

describe('produktsiden – ydelser og depositum', () => {
  test('en ydelse viser »Pris efter aftale« og »Lejeperiode efter aftale« i én rolig linje – ikke som en ekstra overskrift', async () => {
    const { agent } = setupMedBorde();
    const box = cut(mainOf(await page(agent, '/pynt/opsaetning-af-pynt')), '<div class="buy-box pv-box">', '<form');
    assert.doesNotMatch(box, /class="price-big"/);
    assert.match(box, /<p class="price-open">Pris efter aftale<\/p>/);
    assertOrder(textOf(box), ['Opsætning af pynt', 'Pris efter aftale', 'Lejeperiode efter aftale', 'Kræver tilbud'], 'ydelsens pris');
  });

  test('depositum for et tilvalg med flere stk. pr. valg er det samme på pakkesiden og i »Min forespørgsel«', async () => {
    const { agent, db } = setupMedBorde();
    db.run("UPDATE products SET deposit = 50 WHERE slug = 'bordlanterne'");
    // 12 borde: 2 valg × 2 stk. = 4 ekstra bordlanterner à 50 kr. Pakkens egne otte har intet eget depositum (pakken har sit eget: 0).
    const html = mainOf(await page(agent, '/opsaetninger/lanterner-otte-borde?borde=12'));
    assert.match(visibleText(cut(html, '<section class="pk-service', '</section>')), /Depositum Betales særskilt og fås tilbage 200 kr\./);
    const fields = formFields(orderFormOf(html));
    await postFields(agent, '/forespoergsel/opsaetning', fields).expect(302);
    const trin1 = textOf(mainOf(await page(agent, '/forespoergsel')));
    assert.match(trin1, /Depositum Betales særskilt og fås tilbage 200 kr\./);
  });
});

// ---------- Siderne som helhed ----------

describe('pakke- og produktsiden som sider', () => {
  const URLS = [
    '/opsaetninger/lanterner-otte-borde', '/opsaetninger/lanterner-otte-borde?borde=10&anledning=erhverv&sted=inde', '/opsaetninger/julehuset?fra=2027-06-04&til=2027-06-06',
    '/opsaetninger/sommerfest-lille-have?fra=2026-11-01&til=2026-11-05', '/pynt/blomstervaeg', '/pynt/oplyst-rensdyr?fra=2026-12-01&til=2026-12-16&antal=3', '/pynt/opsaetning-af-pynt',
  ];

  test('sidens eget script hentes som fil – ingen indlejret kode, ingen indlejrede stilarter', async () => {
    const { agent } = setupMedBorde();
    for (const url of URLS) {
      const html = await page(agent, url);
      assert.match(html, /<script src="\/js\/pakke\.js" defer><\/script>/, url);
      assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/, url);
      assert.doesNotMatch(html, /\sstyle="/, url);
      assert.doesNotMatch(html, /\son[a-z]+="/, url);
    }
    const js = await agent.get('/js/pakke.js').expect(200);
    assert.match(js.headers['content-type'], /javascript/);
    await agent.get('/css/pakke.css').expect(200);
  });

  test('hvert felt har en etiket, hvert billede en beskrivelse, hver formular novalidate – og siden har titel og beskrivelse', async () => {
    const { agent } = setupMedBorde();
    for (const url of URLS) {
      const full = await page(agent, url);
      assert.match(full, /<title>[^<]+ – Pyntvognen<\/title>/, url);
      assert.match(full, /<meta name="description" content="[^"]{20,}">/, url);
      const html = mainOf(full);
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, url);
      for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) assert.ok(attr(tag, 'alt') !== null, `${url}: billede uden alt: ${tag}`);
      for (const [tag] of html.matchAll(/<form\b[^>]*>/g)) assert.match(tag, /\snovalidate(?=[\s>])/, `${url}: ${tag}`);
      const labelled = new Set([...html.matchAll(/<label\b[^>]*\sfor="([^"]+)"/g)].map((m) => m[1]));
      for (const [tag] of html.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)) {
        if (attr(tag, 'type') === 'hidden') continue;
        const id = attr(tag, 'id');
        assert.ok(id && labelled.has(id), `${url}: feltet har ingen etiket: ${tag}`);
      }
      // Ingen dobbelte id'er: etiketter og beskrivelser peger på netop ét felt.
      const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], url);
      assert.ok(links(html).some((l) => l.href.startsWith('/')), `${url} har intet link videre`);
      assert.doesNotMatch(full, /undefined|NaN/, url);
    }
  });

  test('ordvalget: »Føj til forespørgsel« – aldrig kurv, bestil eller køb', async () => {
    const { agent } = setupMedBorde();
    for (const url of URLS) {
      const text = textOf(mainOf(await page(agent, url)));
      assert.match(text, /Føj til forespørgsel/, url);
      assert.doesNotMatch(text, /\bkurv|\bbestil|\bkøb\b|lejeforespørgsel|Læg i kurv/i, url);
    }
  });
});
