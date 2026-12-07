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
    images: [['lysbuer', 'Tre lysbuer over en havegang']],
  },
];

const PACKAGES = [
  {
    slug: 'julehuset', name: 'Julehuset', occasion: 'jul', featured: 1,
    summary: 'Alt hvad forhaven skal bruge: rensdyr, julemand, gaveæsker og krans.',
    description: 'Vores mest populære julepakke. Du får et komplet udtryk med lys, figurer og krans – og sparer i forhold til at leje tingene hver for sig.',
    price: 1095, included_days: 30, extra_day_price: 30, deposit: 1000, image_url: IMG('jul-hero'),
    items: [['oplyst-rensdyr', 1], ['julemand-180-cm', 1], ['lysende-gaveaesker', 1], ['julekrans-med-lys', 1]],
  },
  {
    slug: 'uhyggelig-indkoersel', name: 'Uhyggelig indkørsel', occasion: 'halloween', featured: 1,
    summary: 'Græskarlygter, skelet og spøgelse til den perfekte halloweenaften.',
    description: 'Pakken giver en komplet halloweenforhave, der er klar til slik eller ballade.',
    price: 595, included_days: 14, extra_day_price: 20, deposit: 500, image_url: IMG('halloween-hero'),
    items: [['graeskarlygter', 1], ['skelet-160-cm', 1], ['lysende-spoegelse', 1]],
  },
  {
    slug: 'paaskehaven', name: 'Påskehaven', occasion: 'paaske', featured: 1,
    summary: 'Påskehare og kæmpe påskeæg til forhaven.',
    description: 'En glad påskehave til familier, børnehaver og butikker.',
    price: 525, included_days: 14, extra_day_price: 15, deposit: 450, image_url: IMG('paaske-hero'),
    items: [['paaskehare-120-cm', 1], ['kaempe-paaskeaeg', 1]],
  },
  {
    slug: 'havefesten', name: 'Havefesten', occasion: 'fest', featured: 0,
    summary: 'To lyskæder og tre lysbuer til fødselsdag, konfirmation eller bryllup.',
    description: 'Lys over bordet og en lysende indgang. Vi sætter buerne op, så du kan koncentrere dig om gæsterne.',
    price: 995, included_days: 7, extra_day_price: 60, deposit: 800, image_url: IMG('fest-hero'),
    items: [['lyskaede-20-m', 2], ['lysbuer', 1]],
  },
];

function seedIfEmpty(db) {
  if (db.get('SELECT COUNT(*) AS n FROM occasions').n > 0) return false;
  db.tx(() => {
    const occIds = {};
    for (const o of OCCASIONS) {
      occIds[o.slug] = Number(db.run(
        `INSERT INTO occasions (slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort)
         VALUES (:slug, :name, :intro, :hero_heading, :hero_text, :hero_image, :card_image, :button_label, :season_start, :season_end, :sort)`, o,
      ).lastInsertRowid);
    }
    const prodIds = {};
    PRODUCTS.forEach((p, i) => {
      const { occasions, images, ...row } = p;
      const pid = Number(db.run(
        `INSERT INTO products (slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes,
           needs_power, power_note, setup, setup_note, quantity, featured, sort)
         VALUES (:slug, :name, :summary, :description, :placement, :price, :included_days, :extra_day_price, :deposit, :dimensions, :includes,
           :needs_power, :power_note, :setup, :setup_note, :quantity, :featured, :sort)`, { ...row, sort: i },
      ).lastInsertRowid);
      prodIds[p.slug] = pid;
      for (const o of occasions) db.run('INSERT INTO product_occasions (product_id, occasion_id) VALUES (:pid, :oid)', { pid, oid: occIds[o] });
      images.forEach(([img, alt], k) => db.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:pid, :url, :alt, :k)', { pid, url: IMG(img), alt, k }));
    });
    PACKAGES.forEach((pk, i) => {
      const { items, occasion, ...row } = pk;
      const id = Number(db.run(
        `INSERT INTO packages (slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, sort)
         VALUES (:slug, :name, :summary, :description, :price, :included_days, :extra_day_price, :deposit, :image_url, :occasion_id, :featured, :sort)`,
        { ...row, occasion_id: occIds[occasion], sort: i },
      ).lastInsertRowid);
      for (const [slug, qty] of items) db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :pid, :qty)', { id, pid: prodIds[slug], qty });
    });
    db.setSetting('frontpage_occasion', 'auto');
  });
  return true;
}

module.exports = { seedIfEmpty };
