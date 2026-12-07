'use strict';
// Demo-sortiment, så siden kan vises og afprøves med det samme.
// Priser, mål og antal er eksempler – ret dem i admin.

const IMG = (name) => `/img/seed/${name}.svg`;

const OCCASIONS = [
  {
    slug: 'jul', name: 'Jul', sort: 1, season_start: '11-01', season_end: '12-31',
    intro: 'Oplyste rensdyr, julemænd i fuld størrelse og lyskæder, der får huset til at stråle hele december.',
    hero_heading: 'Gør huset til det mest julede på vejen',
    hero_text: 'Lej julefigurer, lys og pynt til haven og stuen. Vi leverer, og du afleverer efter jul – ingen opbevaring på loftet.',
    hero_image: IMG('jul-hero'), card_image: IMG('rensdyr'), button_label: 'Se julepynt',
  },
  {
    slug: 'halloween', name: 'Halloween', sort: 2, season_start: '09-15', season_end: '10-31',
    intro: 'Græskarlygter, skeletter og spøgelser, der giver gåsehud i forhaven.',
    hero_heading: 'Den mest uhyggelige indkørsel i byen',
    hero_text: 'Lej græskarlygter, skeletter og spøgelser til halloween – klar til at stille op.',
    hero_image: IMG('halloween-hero'), card_image: IMG('graeskar'), button_label: 'Se halloweenpynt',
  },
  {
    slug: 'paaske', name: 'Påske', sort: 3, season_start: '02-15', season_end: '04-30',
    intro: 'Store påskeharer, kæmpe æg og påsketræer, der byder foråret velkommen.',
    hero_heading: 'Påskeharen er flyttet ind i forhaven',
    hero_text: 'Lej påskeharer, kæmpe påskeæg og påsketræer til haven og hjemmet.',
    hero_image: IMG('paaske-hero'), card_image: IMG('paaskeaeg'), button_label: 'Se påskepynt',
  },
  {
    slug: 'fest', name: 'Fest og bryllup', sort: 4, season_start: '05-01', season_end: '09-14',
    intro: 'Lyskæder og lysbuer til haven, når der skal holdes fødselsdag, konfirmation eller bryllup.',
    hero_heading: 'Lys til sommerens fester',
    hero_text: 'Lej lyskæder og lysbuer, der gør haven klar til fest – også når solen går ned.',
    hero_image: IMG('fest-hero'), card_image: IMG('lysbuer'), button_label: 'Se festpynt',
  },
];

const PRODUCTS = [
  {
    slug: 'bordlys-led', name: 'Bordlys med LED (sæt af 6)', occasions: ['fest'], placement: 'begge', featured: 1,
    summary: 'Seks lanterner med flakkende LED-lys, der giver hyggeligt lys på bordet – uden levende ild.',
    description: 'Lanternerne kører på genopladelige batterier og holder en hel aften. De kan stå på bordet, langs stien eller på trappen.',
    price: 145, included_days: 7, extra_day_price: 10, deposit: 150, dimensions: 'Højde 22 cm · diameter 12 cm',
    includes: '6 lanterner\nGenopladelige batterier – opladet ved udlevering',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Stil dem frem og tænd.', quantity: 8,
    images: [['bordlys', 'Seks lanterner med lys på et langbord i haven']],
  },
  {
    slug: 'oplyst-rensdyr', name: 'Oplyst rensdyr', occasions: ['jul'], placement: 'udendoers', featured: 1,
    summary: 'Et stort rensdyr med 300 varmhvide LED-lys, der lyser haven op hele aftenen.',
    description: 'Rensdyret er lavet af en let metalramme med varmhvide LED-lys og står stabilt på plænen med de medfølgende jordspyd. Det tåler regn og frost, og lyset kan styres med den indbyggede timer, så det tænder, når det bliver mørkt.',
    price: 395, included_days: 14, extra_day_price: 15, deposit: 300, dimensions: 'Højde 150 cm · længde 130 cm · bredde 45 cm',
    includes: 'Rensdyr med 300 LED-lys\n4 jordspyd\n10 m forlængerledning til udendørs brug\nTimer (6 timer tændt, 18 timer slukket)',
    needs_power: 1, power_note: 'Kræver en udendørs stikkontakt inden for 10 meter.', setup: 'ingen', setup_note: 'Tager ca. 10 minutter at stille op.', quantity: 4,
    images: [['rensdyr', 'Oplyst rensdyr i haven foran et hus om aftenen'], ['jul-hero', 'Rensdyret sammen med julemand og lys på huset']],
  },
  {
    slug: 'julemand-180-cm', name: 'Julemand 180 cm', occasions: ['jul'], placement: 'begge', featured: 1,
    summary: 'En julemand i fuld størrelse, der byder gæsterne velkommen ved hoveddøren.',
    description: 'Julemanden er i vejrbestandigt materiale med en tung fod, så han står fast – også når det blæser. Han kan stå både ude og inde og er et sikkert hit hos børnene.',
    price: 450, included_days: 14, extra_day_price: 15, deposit: 500, dimensions: 'Højde 180 cm · bredde 70 cm · dybde 55 cm · vægt ca. 18 kg',
    includes: 'Julemandsfigur\nVægtfod',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Kræver to personer at bære.', quantity: 2,
    images: [['julemand', 'Julemand i fuld størrelse ved siden af en hoveddør']],
  },
  {
    slug: 'lysende-gaveaesker', name: 'Lysende gaveæsker (sæt af 3)', occasions: ['jul'], placement: 'begge', featured: 1,
    summary: 'Tre gaveæsker i forskellige størrelser med indbygget lys – flotte i sneen eller under træet.',
    description: 'Gaveæskerne er lavet af hvidt stof på en stålramme med LED-lys indeni, så de gløder i rødt, grønt og blåt. De kan stå på terrassen, i forhaven eller i stuen.',
    price: 245, included_days: 14, extra_day_price: 10, deposit: 200, dimensions: 'Højde 50, 38 og 28 cm',
    includes: '3 gaveæsker\nFælles strømforsyning med 5 m ledning',
    needs_power: 1, power_note: 'Kræver en stikkontakt – ude eller inde.', setup: 'ingen', setup_note: '', quantity: 5,
    images: [['gaveaesker', 'Tre lysende gaveæsker i sneen']],
  },
  {
    slug: 'julekrans-med-lys', name: 'Julekrans med lys', occasions: ['jul'], placement: 'udendoers', featured: 0,
    summary: 'En stor, fyldig krans med batterilys til hoveddøren.',
    description: 'Kransen har kunstig gran med kogler og en rød sløjfe. Lyset kører på batterier med timer, så der ikke skal trækkes ledninger.',
    price: 145, included_days: 30, extra_day_price: 0, deposit: 100, dimensions: 'Diameter 60 cm',
    includes: 'Krans med 50 LED-lys\nDørophæng\nBatterier til hele lejeperioden',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 8,
    images: [['krans', 'Julekrans med lys på en grøn hoveddør']],
  },
  {
    slug: 'juletrae-med-lys', name: 'Juletræ med lys, 210 cm', occasions: ['jul'], placement: 'indendoers', featured: 1,
    summary: 'Et tæt kunstigt juletræ med lys og pynt – klar til stuen, butikken eller firmafesten.',
    description: 'Træet leveres med lys og pynt monteret, så det står færdigt på få minutter. Godt til butikker, kontorer og hjem, hvor der ikke skal drysses nåle.',
    price: 595, included_days: 30, extra_day_price: 0, deposit: 500, dimensions: 'Højde 210 cm · diameter 120 cm forneden',
    includes: 'Juletræ i 3 dele\nFod\n400 LED-lys\nKugler og stjerne',
    needs_power: 1, power_note: 'Kræver en almindelig stikkontakt.', setup: 'mulig', setup_note: 'Vi kan sætte træet op og pynte det mod betaling.', quantity: 3,
    images: [['juletrae', 'Pyntet juletræ med lys i en stue']],
  },
  {
    slug: 'graeskarlygter', name: 'Græskarlygter (sæt af 5)', occasions: ['halloween'], placement: 'begge', featured: 1,
    summary: 'Fem udskårne græskar med flakkende LED-lys – vejrfaste og genbrugelige.',
    description: 'Græskarrene ligner rigtige, men holder hele sæsonen. Det flakkende lys kører på batterier, så de kan stå på trappen, i vindueskarmen eller langs indkørslen.',
    price: 225, included_days: 14, extra_day_price: 10, deposit: 150, dimensions: 'Højde 18–35 cm',
    includes: '5 græskar\nBatterier til hele lejeperioden',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 6,
    images: [['graeskar', 'Fem græskarlygter på en trappe'], ['halloween-hero', 'Græskarlygterne foran et hus til halloween']],
  },
  {
    slug: 'skelet-160-cm', name: 'Skelet 160 cm', occasions: ['halloween'], placement: 'begge', featured: 1,
    summary: 'Et skelet i næsten naturlig størrelse med bevægelige led.',
    description: 'Skelettet kan sættes i alle mulige stillinger – siddende på en stol, hængende i et træ eller stående i forhaven med det medfølgende stativ.',
    price: 195, included_days: 14, extra_day_price: 10, deposit: 200, dimensions: 'Højde 160 cm',
    includes: 'Skelet\nStativ med jordspyd',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 3,
    images: [['skelet', 'Skelet i forhaven ved siden af en person']],
  },
  {
    slug: 'lysende-spoegelse', name: 'Lysende spøgelse', occasions: ['halloween'], placement: 'udendoers', featured: 0,
    summary: 'Et oppusteligt spøgelse på 180 cm med indbygget lys.',
    description: 'Spøgelset pustes op af en lille blæser og står klar på et par minutter. Om aftenen lyser det indefra.',
    price: 275, included_days: 14, extra_day_price: 10, deposit: 250, dimensions: 'Højde 180 cm',
    includes: 'Oppusteligt spøgelse med blæser\nBardunsnore og pløkke',
    needs_power: 1, power_note: 'Kræver en udendørs stikkontakt.', setup: 'ingen', setup_note: '', quantity: 2,
    images: [['spoegelse', 'Lysende spøgelse foran et hus']],
  },
  {
    slug: 'spindelvaev-saet', name: 'Spindelvæv og edderkopper', occasions: ['halloween'], placement: 'indendoers', featured: 0,
    summary: 'Stort spindelvæv med edderkopper til vinduer, hjørner og festlokaler.',
    description: 'Sættet gør det let at forvandle en stue eller et festlokale. Spindelvævet hænges op med de medfølgende kroge, der ikke efterlader mærker.',
    price: 95, included_days: 14, extra_day_price: 0, deposit: 0, dimensions: 'Spindelvæv 2 × 2 m',
    includes: '2 spindelvæv\n6 edderkopper\nKroge',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 10,
    images: [['spindelvaev', 'Spindelvæv og edderkopper i et vindue']],
  },
  {
    slug: 'paaskehare-120-cm', name: 'Påskehare 120 cm', occasions: ['paaske'], placement: 'udendoers', featured: 1,
    summary: 'En stor, venlig påskehare, der står fast i forhaven hele påsken.',
    description: 'Haren er i vejrbestandigt materiale og står på en tung fod. Den er populær ved børnehaver, butikker og familier, der vil overraske naboerne.',
    price: 325, included_days: 14, extra_day_price: 10, deposit: 300, dimensions: 'Højde 120 cm · bredde 60 cm',
    includes: 'Påskehare\nVægtfod',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 2,
    images: [['paaskehare', 'Påskehare i forhaven ved siden af en person'], ['paaske-hero', 'Påskeharen foran et gult hus']],
  },
  {
    slug: 'kaempe-paaskeaeg', name: 'Kæmpe påskeæg (sæt af 4)', occasions: ['paaske'], placement: 'udendoers', featured: 1,
    summary: 'Fire håndmalede kæmpeæg i forskellige størrelser til plænen.',
    description: 'Æggene er lavet af let, vejrbestandigt materiale og fastgøres med jordspyd, så de ikke blæser væk.',
    price: 275, included_days: 14, extra_day_price: 10, deposit: 200, dimensions: 'Højde 40–80 cm',
    includes: '4 påskeæg\nJordspyd',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 3,
    images: [['paaskeaeg', 'Fire kæmpe påskeæg på græsplænen']],
  },
  {
    slug: 'paasketrae', name: 'Påsketræ med æg', occasions: ['paaske'], placement: 'indendoers', featured: 0,
    summary: 'Grene i en stor vase med 30 malede påskeæg – klar til spisebordet eller butikken.',
    description: 'Påsketræet er sat op på forhånd, så du bare skal stille det frem. Æggene er af træ og kan flyttes rundt.',
    price: 165, included_days: 14, extra_day_price: 0, deposit: 100, dimensions: 'Højde 110 cm',
    includes: 'Grene i vase\n30 påskeæg',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 4,
    images: [['paasketrae', 'Påsketræ med farvede æg i en vase']],
  },
  {
    slug: 'lyskaede-20-m', name: 'Lyskæde 20 m med store pærer', occasions: ['fest', 'jul'], placement: 'begge', featured: 1,
    summary: '20 meter lyskæde med 40 varmhvide pærer – perfekt over terrassen eller teltet.',
    description: 'Lyskæden er til udendørs brug og kan hænges mellem huset, træer eller stænger. Pærerne er LED og bliver ikke varme.',
    price: 225, included_days: 7, extra_day_price: 15, deposit: 200, dimensions: 'Længde 20 m · 40 pærer med 50 cm mellemrum',
    includes: 'Lyskæde\n10 m forlængerledning\nKroge og strips',
    needs_power: 1, power_note: 'Kræver en stikkontakt.', setup: 'mulig', setup_note: 'Vi kan hænge lyskæden op mod betaling.', quantity: 10,
    images: [['lyskaede', 'Lyskæde med store pærer over en terrasse'], ['fest-hero', 'Lyskæder over et festbord i haven']],
  },
  {
    slug: 'lysbuer', name: 'Lysbuer (sæt af 3)', occasions: ['fest'], placement: 'udendoers', featured: 1,
    summary: 'Tre lysbuer, der laver en lysende indgang til festen eller brylluppet.',
    description: 'Buerne sættes over havegangen eller indgangen til teltet. Det er et af vores mest populære produkter til bryllupper.',
    price: 650, included_days: 7, extra_day_price: 40, deposit: 500, dimensions: 'Højde 220 cm · bredde 160 cm pr. bue',
    includes: '3 lysbuer\nJordspyd\nStrømforsyning med 15 m ledning',
    needs_power: 1, power_note: 'Kræver en udendørs stikkontakt inden for 15 meter.', setup: 'kraeves', setup_note: 'Vi stiller buerne op og henter dem igen. Pris efter adresse.', quantity: 2,
    clearance: 'Fri passage 140 cm i bredden og 200 cm i højden',
    images: [['lysbuer', 'Tre lysbuer over en havegang']],
  },
];

const PACKAGES = [
  {
    slug: 'sommerfest-lille-have', name: 'Sommerfest i en lille have', occasion: 'fest', featured: 1,
    situation: 'Til haver fra ca. 50 m² og fester for 10–30 gæster',
    summary: 'Lyskæde over bordet og lanterner på bordet – haven er klar, når solen går ned.',
    description: 'Opsætningen giver et varmt, jævnt lys over et langbord og stemningslys på selve bordet. Den passer til fødselsdage, konfirmationer og sommerfester i en almindelig villahave.\n\nVil du have en lysende indgang eller lys over et større område, kan du vælge tilvalgene herunder.',
    price: 325, included_days: 7, extra_day_price: 20, deposit: 300, image_url: IMG('fest-hero'),
    space_needed: 'Lyskæden dækker et område på ca. 8 × 4 m. Den skal hænges op mellem huset, træer eller stænger i ca. 2,5 m højde.',
    power_needed: '1 udendørs stikkontakt inden for 10 m',
    setup_time: 'Ca. 30 minutter for 2 personer. Vi kan også gøre det for dig.',
    not_included: 'Bord, bænke, duge og service på billedet er kundens egne.',
    items: [['lyskaede-20-m', 1], ['bordlys-led', 1]],
    addons: [['lyskaede-20-m', 'Tilføj 20 m ekstra lyskæde – til et større område'], ['lysbuer', 'Tilføj lysbuer over indgangen'], ['bordlys-led', 'Tilføj 6 ekstra lanterner']],
  },
  {
    slug: 'julehuset', name: 'Jul i forhaven', occasion: 'jul', featured: 1,
    situation: 'Til villaer og rækkehuse med forhave mod vejen',
    summary: 'Rensdyr, julemand, lysende gaveæsker og krans på døren – det komplette juleudtryk.',
    description: 'Vores mest populære juleopsætning. Du får et samlet udtryk med lys, figurer og krans – og sparer i forhold til at leje tingene hver for sig.',
    price: 1095, included_days: 30, extra_day_price: 30, deposit: 1000, image_url: IMG('jul-hero'),
    space_needed: 'Ca. 4 × 2 m græs eller fliser foran huset',
    power_needed: '2 udendørs stikkontakter – eller 1 med forlænger',
    setup_time: 'Ca. 20 minutter for 2 personer',
    not_included: 'Lyskæden på huset er ikke en del af opsætningen – den kan vælges som tilvalg.',
    items: [['oplyst-rensdyr', 1], ['julemand-180-cm', 1], ['lysende-gaveaesker', 1], ['julekrans-med-lys', 1]],
    addons: [['lyskaede-20-m', 'Tilføj lyskæde til tagrenden'], ['oplyst-rensdyr', 'Tilføj et rensdyr mere']],
  },
  {
    slug: 'firmaets-indgang', name: 'Pynt til firmaets indgang', occasion: 'jul', featured: 1,
    situation: 'Til butikker, kontorer og foreninger, der vil byde kunderne velkommen',
    summary: 'Julemand ved døren, krans og lysende gaveæsker – synligt fra gaden.',
    description: 'En indgang, kunderne lægger mærke til. Opsætningen er nem at stille op før åbningstid og fylder ikke mere, end at døren stadig er fri.',
    price: 725, included_days: 30, extra_day_price: 25, deposit: 700, image_url: IMG('firma-indgang'),
    space_needed: 'Ca. 1,5 × 1 m på hver side af døren. Døren holdes fri.',
    power_needed: '1 stikkontakt til gaveæskerne',
    setup_time: 'Ca. 15 minutter. Vi kan også sætte op uden for åbningstid.',
    not_included: 'Skilte og facade på billedet er kundens egne.',
    items: [['julemand-180-cm', 1], ['julekrans-med-lys', 1], ['lysende-gaveaesker', 1]],
    addons: [['juletrae-med-lys', 'Tilføj juletræ med lys i butikken']],
  },
  {
    slug: 'uhyggelig-indkoersel', name: 'Halloween i indkørslen', occasion: 'halloween', featured: 1,
    situation: 'Til indkørsler og forhaver, hvor børnene kommer forbi',
    summary: 'Græskarlygter, skelet og spøgelse til den perfekte halloweenaften.',
    description: 'Opsætningen giver en komplet halloweenforhave, der er klar til slik eller ballade.',
    price: 595, included_days: 14, extra_day_price: 20, deposit: 500, image_url: IMG('halloween-hero'),
    space_needed: 'Ca. 5 × 2 m langs indkørslen',
    power_needed: '1 udendørs stikkontakt til spøgelset',
    setup_time: 'Ca. 15 minutter',
    not_included: '',
    items: [['graeskarlygter', 1], ['skelet-160-cm', 1], ['lysende-spoegelse', 1]],
    addons: [['graeskarlygter', 'Tilføj 5 græskarlygter mere'], ['spindelvaev-saet', 'Tilføj spindelvæv til vinduerne']],
  },
  {
    slug: 'paaskehaven', name: 'Påske i forhaven', occasion: 'paaske', featured: 1,
    situation: 'Til familier, børnehaver og butikker, der vil byde foråret velkommen',
    summary: 'Påskehare og kæmpe påskeæg til forhaven.',
    description: 'En glad påskehave, der kan ses fra vejen.',
    price: 525, included_days: 14, extra_day_price: 15, deposit: 450, image_url: IMG('paaske-hero'),
    space_needed: 'Ca. 3 × 2 m græsplæne',
    power_needed: 'Kræver ikke strøm',
    setup_time: 'Ca. 10 minutter',
    not_included: '',
    items: [['paaskehare-120-cm', 1], ['kaempe-paaskeaeg', 1]],
    addons: [['paasketrae', 'Tilføj påsketræ til stuen']],
  },
  {
    slug: 'havefesten', name: 'Bryllup i haven', occasion: 'fest', featured: 0,
    situation: 'Til store havefester og bryllupper med telt eller langborde',
    summary: 'To lyskæder og tre lysbuer – lys over bordene og en lysende indgang.',
    description: 'Lys over bordet og en lysende indgang. Vi sætter buerne op, så du kan koncentrere dig om gæsterne.',
    price: 995, included_days: 7, extra_day_price: 60, deposit: 800, image_url: IMG('lysbuer'),
    space_needed: 'Lyskæderne dækker ca. 16 × 4 m. Buerne kræver en sti på mindst 1,6 m i bredden.',
    power_needed: '2 udendørs stikkontakter',
    setup_time: 'Vi sætter op – ca. 1 time',
    not_included: 'Telt, borde og stole er ikke med.',
    items: [['lyskaede-20-m', 2], ['lysbuer', 1]],
    addons: [['bordlys-led', 'Tilføj lanterner til bordene']],
  },
];

// Gamle demonavne, der må opdateres automatisk (kun hvis de ikke er rettet i admin).
const OLD_PACKAGE_NAMES = { julehuset: 'Julehuset', 'uhyggelig-indkoersel': 'Uhyggelig indkørsel', paaskehaven: 'Påskehaven', havefesten: 'Havefesten' };

function insertProduct(db, p, occIds, sort) {
  const { occasions, images, ...row } = p;
  const data = { weatherproof: p.placement === 'indendoers' ? 0 : 1, clearance: '', ...row, sort };
  const cols = Object.keys(data);
  const pid = Number(db.run(`INSERT INTO products (${cols.join(',')}) VALUES (${cols.map((c) => `:${c}`).join(',')})`, data).lastInsertRowid);
  for (const o of occasions) if (occIds[o]) db.run('INSERT INTO product_occasions (product_id, occasion_id) VALUES (:pid, :oid)', { pid, oid: occIds[o] });
  images.forEach(([img, alt], k) => db.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:pid, :url, :alt, :k)', { pid, url: IMG(img), alt, k }));
  return pid;
}

function insertPackage(db, pk, occIds, prodIds, sort) {
  const { items, addons, occasion, ...row } = pk;
  const data = { ...row, occasion_id: occIds[occasion] || null, sort };
  const cols = Object.keys(data);
  const id = Number(db.run(`INSERT INTO packages (${cols.join(',')}) VALUES (${cols.map((c) => `:${c}`).join(',')})`, data).lastInsertRowid);
  for (const [slug, qty] of items) db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :pid, :qty)', { id, pid: prodIds[slug], qty });
  setAddons(db, id, addons, prodIds);
  return id;
}

function setAddons(db, id, addons, prodIds) {
  addons.forEach(([slug, label], k) => {
    if (prodIds[slug]) db.run('INSERT OR IGNORE INTO package_addons (package_id, product_id, label, sort) VALUES (:id, :pid, :label, :k)', { id, pid: prodIds[slug], label, k });
  });
}

function seedIfEmpty(db) {
  if (db.get('SELECT COUNT(*) AS n FROM occasions').n > 0) return upgradeSeed(db);
  db.tx(() => {
    const occIds = {};
    for (const o of OCCASIONS) {
      occIds[o.slug] = Number(db.run(
        `INSERT INTO occasions (slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort)
         VALUES (:slug, :name, :intro, :hero_heading, :hero_text, :hero_image, :card_image, :button_label, :season_start, :season_end, :sort)`, o,
      ).lastInsertRowid);
    }
    const prodIds = {};
    PRODUCTS.forEach((p, i) => { prodIds[p.slug] = insertProduct(db, p, occIds, i); });
    PACKAGES.forEach((pk, i) => insertPackage(db, pk, occIds, prodIds, i));
    db.setSetting('frontpage_occasion', 'auto');
    db.setSetting('seed_version', '2');
  });
  return true;
}

// Bringer en database fra version 1 op til version 2 uden at røre ved det, I selv har rettet.
function upgradeSeed(db) {
  if (db.getSetting('seed_version', '1') >= '2') return false;
  db.tx(() => {
    const occIds = Object.fromEntries(db.all('SELECT id, slug FROM occasions').map((o) => [o.slug, o.id]));
    const prodIds = Object.fromEntries(db.all('SELECT id, slug FROM products').map((p) => [p.slug, p.id]));
    db.run("UPDATE products SET weatherproof = 1 WHERE placement != 'indendoers'");
    db.run("UPDATE products SET clearance = 'Fri passage 140 cm i bredden og 200 cm i højden' WHERE slug = 'lysbuer' AND clearance = ''");
    PRODUCTS.forEach((p, i) => { if (!prodIds[p.slug]) prodIds[p.slug] = insertProduct(db, p, occIds, -1 - i); });
    PACKAGES.forEach((pk, i) => {
      const existing = db.get('SELECT * FROM packages WHERE slug = :slug', { slug: pk.slug });
      if (!existing) return insertPackage(db, pk, occIds, prodIds, i);
      const name = existing.name === OLD_PACKAGE_NAMES[pk.slug] ? pk.name : existing.name;
      db.run(`UPDATE packages SET name = :name,
          situation = CASE WHEN situation = '' THEN :situation ELSE situation END,
          space_needed = CASE WHEN space_needed = '' THEN :space ELSE space_needed END,
          power_needed = CASE WHEN power_needed = '' THEN :power ELSE power_needed END,
          setup_time = CASE WHEN setup_time = '' THEN :time ELSE setup_time END,
          not_included = CASE WHEN not_included = '' THEN :notIncl ELSE not_included END
        WHERE id = :id`, { id: existing.id, name, situation: pk.situation, space: pk.space_needed, power: pk.power_needed, time: pk.setup_time, notIncl: pk.not_included });
      if (!db.get('SELECT 1 AS x FROM package_addons WHERE package_id = :id', { id: existing.id })) setAddons(db, existing.id, pk.addons, prodIds);
    });
    db.setSetting('seed_version', '2');
  });
  return true;
}

module.exports = { seedIfEmpty, upgradeSeed };
