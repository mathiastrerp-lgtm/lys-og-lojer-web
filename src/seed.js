'use strict';
// Demo-indhold (seed v4), så siden kan vises og afprøves med det samme – og opgraderingen af
// databaser fra version 1, 2 og 3. Priser, mål og antal er eksempler – ret dem i admin.
//
// Opbygning:
//   1. Indholdet: anledninger, produkter, opsætninger, erhvervsgalleri og guides
//   2. Små hjælpere til opslag og indsættelse (kaster en fejl ved et ukendt slug)
//   3. »Sørg for«-funktioner, som både en ny installation og opgraderingen bruger
//   4. Opgraderingens nummererede trin (tilV2, tilV3) og de to indgange seedIfEmpty og upgradeSeed
//
// Regler for en opgradering – ejerens arbejde i admin går forud for demo-indholdet:
//   – Hver række hører til den version, den kom til i (»since«). En opgradering opretter kun det, der er kommet
//     til efter den version, databasen kommer fra. Det ældre har ejeren enten beholdt, rettet eller slettet –
//     og en sletning er også en rettelse: det slettede genskabes ikke.
//   – Navne, priser, tekster og koblinger, der er rettet i admin, overskrives aldrig. En standardtekst skiftes
//     kun ud, hvis den står præcis, som vi selv skrev den.
//   – Findes der allerede en række med samme webadresse (slug) som noget nyt, er den ejerens egen. Den røres
//     ikke, men bruges, hvor det nye peger på den (som del af en opsætning eller mål for en guide).
//   – En ny opsætning vises kun med det samme, når alle dens dele er vores egne og synlige. Mangler en del,
//     er den skjult, eller er den ejerens egen vare, oprettes opsætningen skjult, så ejeren kan tage stilling.
const { SETTING_DEFAULTS } = require('./mail');

const SEED_VERSION = 4;
const IMG = (name) => `/img/seed/${name}.svg`;

// ---------- 1. Indholdet ----------

// Rækkefølgen er også den rækkefølge, anledningerne oprettes i (id og sort følges ad på en ny installation).
// »since« er den version, rækken kom til i: de fire første fandtes fra version 1, resten er nye i version 3.
const OCCASIONS = [
  {
    slug: 'jul', since: 1, name: 'Jul', group_slug: 'hoejtider', sort: 1, season_start: '11-01', season_end: '12-31',
    intro: 'Oplyste rensdyr, julemænd i fuld størrelse og lyskæder, der får huset til at stråle hele december.',
    hero_heading: 'Gør huset til det mest julede på vejen',
    hero_text: 'Lej julefigurer, lys og pynt til haven og stuen, og aflever det hele igen efter jul – ingen opbevaring på loftet.',
    hero_image: IMG('jul-hero'), card_image: IMG('rensdyr'), button_label: 'Se julepynt',
  },
  {
    slug: 'halloween', since: 1, name: 'Halloween', group_slug: 'hoejtider', sort: 2, season_start: '09-15', season_end: '10-31',
    intro: 'Græskarlygter, skeletter og spøgelser, der giver gåsehud i forhaven.',
    hero_heading: 'Den mest uhyggelige indkørsel i byen',
    hero_text: 'Lej græskarlygter, skeletter og spøgelser til halloween – klar til at stille op.',
    hero_image: IMG('halloween-hero'), card_image: IMG('graeskar'), button_label: 'Se halloweenpynt',
  },
  {
    slug: 'paaske', since: 1, name: 'Påske', group_slug: 'hoejtider', sort: 3, season_start: '02-15', season_end: '04-30',
    intro: 'Store påskeharer, kæmpe æg og påsketræer, der byder foråret velkommen.',
    hero_heading: 'Påskeharen er flyttet ind i forhaven',
    hero_text: 'Lej påskeharer, kæmpe påskeæg og påsketræer til haven og hjemmet.',
    hero_image: IMG('paaske-hero'), card_image: IMG('paaskeaeg'), button_label: 'Se påskepynt',
  },
  {
    slug: 'fest', since: 1, name: 'Fødselsdag og fest', group_slug: 'fest', sort: 4, season_start: '', season_end: '',
    intro: 'Bordpynt, velkomstskilt og fotobaggrund til fødselsdagen og festen.',
    hero_heading: 'Pynt til fødselsdagen og festen',
    hero_text: 'Lej borddekorationer, velkomstskilt og fotobaggrund – klar til at stille frem.',
    hero_image: IMG('festpakke-fotobaggrund'), card_image: IMG('velkomstskilt'), button_label: 'Se festpynt',
  },
  {
    slug: 'bryllup', since: 3, name: 'Bryllup', group_slug: 'bryllup', sort: 5, season_start: '', season_end: '',
    intro: 'Bryllupsbue, velkomstskilt og borddekorationer til vielsen og festen.',
    hero_heading: 'Pynt til brylluppet',
    hero_text: 'Lej bryllupsbue, velkomstskilt og borddekorationer til vielsen og festen.',
    hero_image: IMG('bryllupspakke'), card_image: IMG('bryllupsbue'), button_label: 'Se bryllupspynt',
  },
  {
    slug: 'konfirmation', since: 3, name: 'Konfirmation', group_slug: 'fest', sort: 6, season_start: '', season_end: '',
    intro: 'Borddekorationer, velkomstskilt og fotobaggrund til konfirmationen.',
    hero_heading: 'Pynt til konfirmationen',
    hero_text: 'Lej borddekorationer, velkomstskilt og fotobaggrund til den store dag.',
    hero_image: IMG('konfirmation-borde'), card_image: IMG('borddekoration'), button_label: 'Se pynt til konfirmation',
  },
  {
    slug: 'sommer', since: 3, name: 'Have og sommer', group_slug: 'have', sort: 7, season_start: '05-01', season_end: '09-14',
    intro: 'Lyskæder, lysbuer og blomster til haven og terrassen.',
    hero_heading: 'Lys til sommerens fester',
    hero_text: 'Lej lyskæder og lysbuer, der gør haven klar til fest – også når solen går ned.',
    hero_image: IMG('fest-hero'), card_image: IMG('lyskaede'), button_label: 'Se pynt til haven',
  },
  {
    slug: 'erhverv', since: 3, name: 'Erhverv', group_slug: 'erhverv', sort: 8, season_start: '', season_end: '',
    intro: 'Plantekummer, kranse og lys til caféens, butikkens eller kontorets indgang.',
    hero_heading: 'Sæsonudsmykning til virksomheder',
    hero_text: 'Plantekummer, kranse og lys til indgangen – skiftet efter årstiden.',
    hero_image: IMG('erhverv-indgang-sommer'), card_image: IMG('plantekummer-sommer'), button_label: 'Se pynt til erhverv',
  },
];

// Den gamle »Fest og bryllup« fra version 1 og 2 – bruges til at se, hvad der er rettet i admin.
// Teksterne og billederne handlede om sommerfester og følger nu med over til »Have og sommer«.
const OLD_FEST = {
  name: 'Fest og bryllup',
  intro: 'Lyskæder og lysbuer til haven, når der skal holdes fødselsdag, konfirmation eller bryllup.',
  hero_heading: 'Lys til sommerens fester',
  hero_text: 'Lej lyskæder og lysbuer, der gør haven klar til fest – også når solen går ned.',
  hero_image: IMG('fest-hero'), card_image: IMG('lysbuer'),
  season_start: '05-01', season_end: '09-14',
};
// De felter på »fest«, der skiftes ud ved opgradering – hvert for sig og kun, hvis det stadig er den gamle standard.
const FEST_FIELDS = ['name', 'intro', 'hero_heading', 'hero_text', 'hero_image', 'card_image'];

// Produkterne fra version 1 og 2. Rækkefølgen bevares, så de får de samme id'er som i en ældre database.
// »bordlys-led« kom til i version 2 (since: 2); resten fandtes fra version 1.
// »newOccasions« er de anledninger, et ældre produkt får oveni i version 3 (4.1). Ved en opgradering er det kun dem,
// der kobles på – en kobling, ejeren har fjernet, kommer ikke tilbage.
const PRODUCTS_V2 = [
  {
    slug: 'bordlys-led', since: 2, name: 'Bordlys med LED (sæt af 6)', occasions: ['fest', 'konfirmation', 'bryllup', 'sommer'], newOccasions: ['konfirmation', 'bryllup', 'sommer'], placement: 'begge', featured: 1,
    summary: 'Seks lanterner med flakkende LED-lys, der giver hyggeligt lys på bordet – uden levende ild.',
    description: 'Lanternerne kører på genopladelige batterier og holder en hel aften. De kan stå på bordet, langs stien eller på trappen.',
    price: 145, included_days: 7, extra_day_price: 10, deposit: 150, dimensions: 'Højde 22 cm · diameter 12 cm',
    includes: '6 lanterner\nGenopladelige batterier – opladet ved udlevering',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Stil dem frem og tænd.', quantity: 8,
    keywords: 'lanterner, lanterne, bordlys, led-lys, stemningslys',
    images: [['bordlys', 'Seks lanterner med lys på et langbord i haven']],
  },
  {
    slug: 'oplyst-rensdyr', name: 'Oplyst rensdyr', occasions: ['jul'], placement: 'udendoers', featured: 1,
    summary: 'Et stort rensdyr med 300 varmhvide LED-lys, der lyser haven op hele aftenen.',
    description: 'Rensdyret er lavet af en let metalramme med varmhvide LED-lys og står stabilt på plænen med de medfølgende jordspyd. Det tåler regn og frost, og lyset kan styres med den indbyggede timer, så det tænder, når det bliver mørkt.',
    price: 395, included_days: 14, extra_day_price: 15, deposit: 300, dimensions: 'Højde 150 cm · længde 130 cm · bredde 45 cm',
    includes: 'Rensdyr med 300 LED-lys\n4 jordspyd\n10 m forlængerledning til udendørs brug\nTimer (6 timer tændt, 18 timer slukket)',
    needs_power: 1, power_note: 'Kræver en udendørs stikkontakt inden for 10 meter.', setup: 'ingen', setup_note: 'Tager ca. 10 minutter at stille op.', quantity: 4,
    keywords: 'rensdyr, julefigur, lysfigur, julelys',
    images: [['rensdyr', 'Oplyst rensdyr i haven foran et hus om aftenen'], ['jul-hero', 'Rensdyret sammen med julemand og lys på huset']],
  },
  {
    slug: 'julemand-180-cm', name: 'Julemand 180 cm', occasions: ['jul', 'erhverv'], newOccasions: ['erhverv'], placement: 'begge', featured: 1,
    summary: 'En julemand i fuld størrelse, der byder gæsterne velkommen ved hoveddøren.',
    description: 'Julemanden er i vejrbestandigt materiale med en tung fod, så han står fast – også når det blæser. Han kan stå både ude og inde.',
    price: 450, included_days: 14, extra_day_price: 15, deposit: 500, dimensions: 'Højde 180 cm · bredde 70 cm · dybde 55 cm · vægt ca. 18 kg',
    includes: 'Julemandsfigur\nVægtfod',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Kræver to personer at bære.', quantity: 2,
    keywords: 'julemand, nisse, julefigur',
    images: [['julemand', 'Julemand i fuld størrelse ved siden af en hoveddør']],
  },
  {
    slug: 'lysende-gaveaesker', name: 'Lysende gaveæsker (sæt af 3)', occasions: ['jul', 'erhverv'], newOccasions: ['erhverv'], placement: 'begge', featured: 1,
    summary: 'Tre gaveæsker i forskellige størrelser med indbygget lys – flotte i sneen eller under træet.',
    description: 'Gaveæskerne er lavet af hvidt stof på en stålramme med LED-lys indeni, så de gløder i rødt, grønt og blåt. De kan stå på terrassen, i forhaven eller i stuen.',
    price: 245, included_days: 14, extra_day_price: 10, deposit: 200, dimensions: 'Højde 50, 38 og 28 cm',
    includes: '3 gaveæsker\nFælles strømforsyning med 5 m ledning',
    needs_power: 1, power_note: 'Kræver en stikkontakt – ude eller inde.', setup: 'ingen', setup_note: '', quantity: 5,
    keywords: 'gaveæsker, gaver, pakker, julelys',
    images: [['gaveaesker', 'Tre lysende gaveæsker i sneen']],
  },
  {
    slug: 'julekrans-med-lys', name: 'Julekrans med lys', occasions: ['jul', 'erhverv'], newOccasions: ['erhverv'], placement: 'udendoers', featured: 0,
    summary: 'En stor, fyldig krans med batterilys til hoveddøren.',
    description: 'Kransen har kunstig gran med kogler og en rød sløjfe. Lyset kører på batterier med timer, så der ikke skal trækkes ledninger.',
    price: 145, included_days: 30, extra_day_price: 0, deposit: 100, dimensions: 'Diameter 60 cm',
    includes: 'Krans med 50 LED-lys\nDørophæng\nBatterier til hele lejeperioden',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 8,
    keywords: 'krans, dørkrans, julekrans',
    images: [['krans', 'Julekrans med lys på en grøn hoveddør']],
  },
  {
    slug: 'juletrae-med-lys', name: 'Juletræ med lys, 210 cm', occasions: ['jul', 'erhverv'], newOccasions: ['erhverv'], placement: 'indendoers', featured: 1,
    summary: 'Et tæt kunstigt juletræ med lys og pynt – klar til stuen, butikken eller firmafesten.',
    description: 'Træet leveres med lys og pynt monteret, så det står færdigt på få minutter. Godt til butikker, kontorer og hjem, hvor der ikke skal drysses nåle.',
    price: 595, included_days: 30, extra_day_price: 0, deposit: 500, dimensions: 'Højde 210 cm · diameter 120 cm forneden',
    includes: 'Juletræ i 3 dele\nFod\n400 LED-lys\nKugler og stjerne',
    needs_power: 1, power_note: 'Kræver en almindelig stikkontakt.', setup: 'mulig', setup_note: 'Vi kan sætte træet op og pynte det mod betaling.', quantity: 3,
    keywords: 'juletræ, kunstigt juletræ, grantræ',
    images: [['juletrae', 'Pyntet juletræ med lys i en stue']],
  },
  {
    slug: 'graeskarlygter', name: 'Græskarlygter (sæt af 5)', occasions: ['halloween'], placement: 'begge', featured: 1,
    summary: 'Fem udskårne græskar med flakkende LED-lys – vejrfaste og genbrugelige.',
    description: 'Græskarrene ligner rigtige, men holder hele sæsonen. Det flakkende lys kører på batterier, så de kan stå på trappen, i vindueskarmen eller langs indkørslen.',
    price: 225, included_days: 14, extra_day_price: 10, deposit: 150, dimensions: 'Højde 18–35 cm',
    includes: '5 græskar\nBatterier til hele lejeperioden',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 6,
    keywords: 'græskar, græskarlygte, lygter',
    images: [['graeskar', 'Fem græskarlygter på en trappe'], ['halloween-hero', 'Græskarlygterne foran et hus til halloween']],
  },
  {
    slug: 'skelet-160-cm', name: 'Skelet 160 cm', occasions: ['halloween'], placement: 'begge', featured: 1,
    summary: 'Et skelet i næsten naturlig størrelse med bevægelige led.',
    description: 'Skelettet kan sættes i alle mulige stillinger – siddende på en stol, hængende i et træ eller stående i forhaven med det medfølgende stativ.',
    price: 195, included_days: 14, extra_day_price: 10, deposit: 200, dimensions: 'Højde 160 cm',
    includes: 'Skelet\nStativ med jordspyd',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 3,
    keywords: 'skelet, knogler, uhygge',
    images: [['skelet', 'Skelet i forhaven ved siden af en person']],
  },
  {
    slug: 'lysende-spoegelse', name: 'Lysende spøgelse', occasions: ['halloween'], placement: 'udendoers', featured: 0,
    summary: 'Et oppusteligt spøgelse på 180 cm med indbygget lys.',
    description: 'Spøgelset pustes op af en lille blæser og står klar på et par minutter. Om aftenen lyser det indefra.',
    price: 275, included_days: 14, extra_day_price: 10, deposit: 250, dimensions: 'Højde 180 cm',
    includes: 'Oppusteligt spøgelse med blæser\nBardunsnore og pløkke',
    needs_power: 1, power_note: 'Kræver en udendørs stikkontakt.', setup: 'ingen', setup_note: '', quantity: 2,
    keywords: 'spøgelse, oppusteligt, uhygge',
    images: [['spoegelse', 'Lysende spøgelse foran et hus']],
  },
  {
    slug: 'spindelvaev-saet', name: 'Spindelvæv og edderkopper', occasions: ['halloween'], placement: 'indendoers', featured: 0,
    summary: 'Stort spindelvæv med edderkopper til vinduer, hjørner og festlokaler.',
    description: 'Sættet gør det let at forvandle en stue eller et festlokale. Spindelvævet hænges op med de medfølgende kroge, der ikke efterlader mærker.',
    price: 95, included_days: 14, extra_day_price: 0, deposit: 0, dimensions: 'Spindelvæv 2 × 2 m',
    includes: '2 spindelvæv\n6 edderkopper\nKroge',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 10,
    keywords: 'spindelvæv, edderkop, edderkopper',
    images: [['spindelvaev', 'Spindelvæv og edderkopper i et vindue']],
  },
  {
    slug: 'paaskehare-120-cm', name: 'Påskehare 120 cm', occasions: ['paaske'], placement: 'udendoers', featured: 1,
    summary: 'En stor, venlig påskehare, der står fast i forhaven hele påsken.',
    description: 'Haren er i vejrbestandigt materiale og står på en tung fod, så den står fast i forhaven hele påsken.',
    price: 325, included_days: 14, extra_day_price: 10, deposit: 300, dimensions: 'Højde 120 cm · bredde 60 cm',
    includes: 'Påskehare\nVægtfod',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 2,
    keywords: 'påskehare, hare, kanin',
    images: [['paaskehare', 'Påskehare i forhaven ved siden af en person'], ['paaske-hero', 'Påskeharen foran et gult hus']],
  },
  {
    slug: 'kaempe-paaskeaeg', name: 'Kæmpe påskeæg (sæt af 4)', occasions: ['paaske'], placement: 'udendoers', featured: 1,
    summary: 'Fire håndmalede kæmpeæg i forskellige størrelser til plænen.',
    description: 'Æggene er lavet af let, vejrbestandigt materiale og fastgøres med jordspyd, så de ikke blæser væk.',
    price: 275, included_days: 14, extra_day_price: 10, deposit: 200, dimensions: 'Højde 40–80 cm',
    includes: '4 påskeæg\nJordspyd',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 3,
    keywords: 'påskeæg, æg, kæmpeæg',
    images: [['paaskeaeg', 'Fire kæmpe påskeæg på græsplænen']],
  },
  {
    slug: 'paasketrae', name: 'Påsketræ med æg', occasions: ['paaske'], placement: 'indendoers', featured: 0,
    summary: 'Grene i en stor vase med 30 malede påskeæg – klar til spisebordet eller butikken.',
    description: 'Påsketræet er sat op på forhånd, så du bare skal stille det frem. Æggene er af træ og kan flyttes rundt.',
    price: 165, included_days: 14, extra_day_price: 0, deposit: 100, dimensions: 'Højde 110 cm',
    includes: 'Grene i vase\n30 påskeæg',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 4,
    keywords: 'påsketræ, påskegrene, påskeæg',
    images: [['paasketrae', 'Påsketræ med farvede æg i en vase']],
  },
  {
    slug: 'lyskaede-20-m', name: 'Lyskæde 20 m med store pærer', occasions: ['fest', 'jul', 'bryllup', 'sommer'], newOccasions: ['bryllup', 'sommer'], placement: 'begge', featured: 1,
    summary: '20 meter lyskæde med 40 varmhvide pærer – perfekt over terrassen eller teltet.',
    description: 'Lyskæden er til udendørs brug og kan hænges mellem huset, træer eller stænger. Pærerne er LED og bliver ikke varme.',
    price: 225, included_days: 7, extra_day_price: 15, deposit: 200, dimensions: 'Længde 20 m · 40 pærer med 50 cm mellemrum',
    includes: 'Lyskæde\n10 m forlængerledning\nKroge og strips',
    needs_power: 1, power_note: 'Kræver en stikkontakt.', setup: 'mulig', setup_note: 'Vi kan hænge lyskæden op mod betaling.', quantity: 10,
    keywords: 'lyskæde, lyskæder, lysguirlande, guirlande, pærer',
    images: [['lyskaede', 'Lyskæde med store pærer over en terrasse'], ['fest-hero', 'Lyskæder over et festbord i haven']],
  },
  {
    slug: 'lysbuer', name: 'Lysbuer (sæt af 3)', occasions: ['fest', 'bryllup', 'sommer'], newOccasions: ['bryllup', 'sommer'], placement: 'udendoers', featured: 1,
    summary: 'Tre lysbuer, der laver en lysende indgang til festen eller brylluppet.',
    description: 'Buerne sættes over havegangen eller indgangen til teltet.',
    price: 650, included_days: 7, extra_day_price: 40, deposit: 500, dimensions: 'Højde 220 cm · bredde 160 cm pr. bue',
    includes: '3 lysbuer\nJordspyd\nStrømforsyning med 15 m ledning',
    needs_power: 1, power_note: 'Kræver en udendørs stikkontakt inden for 15 meter.', setup: 'kraeves', setup_note: 'Vi stiller buerne op og henter dem igen. Pris efter adresse.', quantity: 2,
    clearance: 'Fri passage 140 cm i bredden og 200 cm i højden',
    keywords: 'lysbue, lysbuer, bue',
    images: [['lysbuer', 'Tre lysbuer over en havegang']],
  },
];

// Nyt i version 3. Planen nævner hverken lejeperiode eller depositum for disse varer, så de får
// »Lejeperiode efter aftale« (0 dage, 0 kr. pr. ekstra dag) og intet depositum.
const AFTALE = { included_days: 0, extra_day_price: 0, deposit: 0 };

const PRODUCTS_V3 = [
  {
    slug: 'borddekoration', name: 'Borddekoration til ét bord', occasions: ['konfirmation', 'bryllup', 'fest'], placement: 'begge', weatherproof: 0, featured: 0,
    summary: 'Lanterne med LED-lys, vase med kunstige blomster og en bordløber – pynt til ét bord.',
    description: 'Én borddekoration pynter ét bord. Lanternen har LED-lys på batteri, så der ikke er levende ild på bordet, og blomsterne er kunstige og holder sig pæne hele dagen.\n\nSkal dekorationen stå ude, skal den stå i ly for regn.',
    price: 110, ...AFTALE, dimensions: 'Højde 28 cm · fylder ca. 40 × 25 cm på bordet',
    includes: 'Lanterne med LED-lys\nVase med kunstige blomster\nBordløber, 2 m\nBatteri til lyset',
    needs_power: 0, power_note: 'Lyset kører på batteri.', setup: 'ingen', setup_note: 'Læg løberen midt på bordet, og stil lanterne og vase ovenpå.', quantity: 30,
    keywords: 'bordpynt, borddekorationer, bordopsats, pynt til bordet, konfirmationspynt',
    images: [['borddekoration', 'Borddekoration på et dækket bord: lanterne med LED-lys, lille vase med blomster og bordløber i hør']],
  },
  {
    slug: 'velkomstskilt', name: 'Velkomstskilt på staffeli', occasions: ['konfirmation', 'bryllup', 'fest'], placement: 'begge', weatherproof: 0, featured: 0,
    summary: 'Et skilt på staffeli, der byder gæsterne velkommen ved indgangen.',
    description: 'Skiltet står på et staffeli i træ ved indgangen til festen. Tavlen har teksten »Velkommen« og blomster i hjørnerne.\n\nSkal skiltet stå ude, skal det stå i ly for regn og vind.',
    price: 295, ...AFTALE, dimensions: 'Højde 150 cm · bredde 60 cm',
    includes: 'Tavle med teksten »Velkommen«\nStaffeli i træ',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Slå staffeliet ud, og stil tavlen på.', quantity: 4,
    keywords: 'skilt, staffeli, velkommen, bordplan, velkomstområde',
    images: [['velkomstskilt', 'Velkomstskilt på staffeli ved indgangsdøren med tre lanterner ved foden']],
  },
  {
    slug: 'fotobaggrund', name: 'Fotobaggrund med blomster og lys', occasions: ['konfirmation', 'bryllup', 'fest'], placement: 'indendoers', weatherproof: 0, featured: 1,
    summary: 'En væg på 2,2 × 2,2 m med stof, kunstige blomster og lyskæder, som gæsterne kan tage billeder foran.',
    description: 'Fotobaggrunden er et stel med stof i en afdæmpet grøn farve, kunstige blomster og lyskæder på batteri. Den står på gulvet op ad en væg og skal ikke skrues fast.\n\nDu kan samle den selv efter vejledningen, eller vi kan stille den op for dig.',
    price: 895, ...AFTALE, dimensions: 'Bredde 220 cm · højde 220 cm · dybde 60 cm',
    includes: 'Stel med fødder\nStof\nKunstige blomster\nLyskæder med batterier\nVejledning',
    needs_power: 0, power_note: 'Lyskæderne kører på batterier.', setup: 'mulig', setup_note: 'Samles af to personer på ca. 20 minutter. Vi kan også stille den op for dig.', quantity: 2,
    clearance: 'Kræver 2,5 m fri væg og 2,4 m til loftet',
    keywords: 'fotovæg, backdrop, baggrund til billeder, photobooth, fotohjørne, selfievæg',
    images: [['fotobaggrund', 'Fotobaggrund med blomster og lyskæder i et festlokale, to personer foran som målestok']],
  },
  {
    slug: 'bryllupsbue', name: 'Bryllupsbue med blomster', occasions: ['bryllup', 'konfirmation'], placement: 'begge', weatherproof: 1, featured: 0,
    summary: 'En rund bue med kunstige blomster til vielsen, indgangen eller billederne.',
    description: 'Buen er et rundt stel i messingfarvet metal med kunstige blomster hen over toppen og ned ad den ene side. Den kan stå ved indgangen til festlokalet eller på græsplænen, hvor vielsen holdes, og den tåler regn.\n\nPå græs fastgøres buen med de medfølgende jordspyd.',
    price: 1195, ...AFTALE, dimensions: 'Bredde 180 cm · højde 230 cm · dybde 50 cm',
    includes: 'Bue med fødder\nKunstige blomster\nJordspyd til græs',
    needs_power: 0, power_note: '', setup: 'mulig', setup_note: 'Samles af to personer på ca. 30 minutter. Vi kan også stille den op for dig.', quantity: 1,
    clearance: 'Fri passage 150 cm i bredden og 215 cm i højden',
    keywords: 'blomsterbue, vielsesbue, bue til indgang, portal, ceremonibue, lysbue',
    images: [
      ['bryllupsbue', 'Bryllupsbue med blomster foran indgangsdøren til et festlokale, en person ved siden af som målestok'],
      ['bryllupsbue-have', 'Bryllupsbue med blomster på en græsplæne, stillet op til vielse med to korte stolerækker'],
    ],
  },
  {
    slug: 'styling-af-festen', name: 'Styling af festlokalet', occasions: ['bryllup', 'konfirmation', 'fest'], placement: 'begge', weatherproof: 0, featured: 0,
    summary: 'Vi pynter lokalet før festen og tager pynten ned igen.',
    description: 'Vi pynter lokalet før festen og tager pynten ned igen. Fortæl os om stedet og antallet af gæster, så sender vi et tilbud.',
    price: 0, ...AFTALE, dimensions: '',
    includes: 'Pyntning af lokalet før festen\nNedtagning af pynten efter festen',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Vi pynter lokalet og tager pynten ned igen.', quantity: 5,
    keywords: 'styling, pyntning, borddækning, hjælp til pynt, dekoratør',
    images: [['festpakke-fotobaggrund', 'Festlokale med fotobaggrund for enden og otte dækkede borde med borddekorationer foran']],
  },
  {
    slug: 'plantekummer-foraar', name: 'Plantekummer med forårsblomster (sæt af 2)', occasions: ['erhverv'], placement: 'udendoers', weatherproof: 1, featured: 0,
    summary: 'To plantekummer i træ med påskeliljer og tulipaner – til hver sin side af døren.',
    description: 'Kummerne er plantet til på forhånd og stilles på hver sin side af indgangen. De er spejlvendte, så de passer sammen som et par, og de tåler regn.',
    price: 395, ...AFTALE, dimensions: 'Hver kumme 50 × 50 cm · højde 50 cm uden planter',
    includes: '2 plantekummer i træ\nPåskeliljer, tulipaner og perlehyacinter – plantet til',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Stilles på et plant underlag ved døren.', quantity: 4,
    keywords: 'plantekumme, blomsterkumme, krukker, påskeliljer, tulipaner, forårsblomster',
    images: [['plantekummer-foraar', 'To plantekummer med påskeliljer og tulipaner ved en mur, med en person som målestok']],
  },
  {
    slug: 'doerkrans-foraar', name: 'Forårskrans til døren', occasions: ['erhverv', 'paaske'], placement: 'udendoers', weatherproof: 1, featured: 0,
    summary: 'En krans med lyse blade, små blomster og æg til hoveddøren.',
    description: 'Kransen er bundet af kunstige blade og blomster med små æg imellem. Den hænger på døren i det medfølgende ophæng og tåler regn.',
    price: 145, ...AFTALE, dimensions: 'Diameter 50 cm',
    includes: 'Krans\nDørophæng',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 6,
    keywords: 'krans, dørkrans, forårskrans, påskekrans',
    images: [['doerkrans-foraar', 'Forårskrans med lyse blade, små blomster og æg på en hoveddør']],
  },
  {
    slug: 'plantekummer-sommer', name: 'Plantekummer med sommerblomster (sæt af 2)', occasions: ['erhverv', 'sommer'], placement: 'udendoers', weatherproof: 1, featured: 0,
    summary: 'To plantekummer i træ med sommerblomster – til hver sin side af døren.',
    description: 'Kummerne er plantet til på forhånd med sommerblomster i flere farver. De stilles på hver sin side af indgangen eller ved terrassen og tåler regn.',
    price: 395, ...AFTALE, dimensions: 'Hver kumme 50 × 50 cm · højde 50 cm uden planter',
    includes: '2 plantekummer i træ\nSommerblomster – plantet til',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Stilles på et plant underlag ved døren.', quantity: 4,
    keywords: 'plantekumme, blomsterkumme, krukker, sommerblomster',
    images: [['plantekummer-sommer', 'To plantekummer med sommerblomster ved en mur, med en person som målestok']],
  },
  {
    slug: 'blomsterguirlande', name: 'Blomsterguirlande til dør eller vindue, 3 m', occasions: ['erhverv', 'sommer', 'bryllup'], placement: 'begge', weatherproof: 1, featured: 0,
    summary: 'Tre meter guirlande med kunstige blade og blomster til dørkarmen eller over vinduet.',
    description: 'Guirlanden hænges op om en dørkarm eller over et vindue med de medfølgende kroge og bånd. Blade og blomster er kunstige, så den holder sig pæn i hele perioden, og den tåler regn.',
    price: 225, ...AFTALE, dimensions: 'Længde 3 m',
    includes: 'Guirlande, 3 m\nKroge og bånd til ophængning',
    needs_power: 0, power_note: '', setup: 'mulig', setup_note: 'Hænges op på ca. 15 minutter. Vi kan også hænge den op for dig.', quantity: 4,
    keywords: 'guirlande, blomsterranke, dørpynt, vinduespynt, blomster',
    images: [['blomsterguirlande', 'Blomsterguirlande på tre meter hængt op om en dørkarm, med en person som målestok']],
  },
  {
    slug: 'plantekummer-efteraar', name: 'Plantekummer med lyng og græskar (sæt af 2)', occasions: ['erhverv', 'halloween'], placement: 'udendoers', weatherproof: 1, featured: 0,
    summary: 'To plantekummer i træ med lyng, prydgræs og små græskar – til hver sin side af døren.',
    description: 'Kummerne er plantet til på forhånd med lyng og prydgræs og pyntet med små græskar. De stilles på hver sin side af indgangen og tåler regn.',
    price: 395, ...AFTALE, dimensions: 'Hver kumme 50 × 50 cm · højde 50 cm uden planter',
    includes: '2 plantekummer i træ\nLyng og prydgræs – plantet til\nSmå græskar',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: 'Stilles på et plant underlag ved døren.', quantity: 4,
    keywords: 'plantekumme, blomsterkumme, krukker, lyng, græskar, efterårspynt',
    images: [['plantekummer-efteraar', 'To plantekummer med lyng, prydgræs og små græskar ved en mur, med en person som målestok']],
  },
  {
    slug: 'doerkrans-efteraar', name: 'Efterårskrans til døren', occasions: ['erhverv', 'halloween'], placement: 'udendoers', weatherproof: 1, featured: 0,
    summary: 'En krans med løv i varme farver, kogler og røde bær til hoveddøren.',
    description: 'Kransen er bundet af kunstigt løv med kogler og bær. Den hænger på døren i det medfølgende ophæng og tåler regn.',
    price: 145, ...AFTALE, dimensions: 'Diameter 50 cm',
    includes: 'Krans\nDørophæng',
    needs_power: 0, power_note: '', setup: 'ingen', setup_note: '', quantity: 6,
    keywords: 'krans, dørkrans, efterårskrans, høstkrans',
    images: [['doerkrans-efteraar', 'Efterårskrans med løv i varme farver, kogler og røde bær på en hoveddør']],
  },
  {
    slug: 'grantraeer-i-krukker', name: 'Grantræer med lys i krukker (sæt af 2)', occasions: ['erhverv', 'jul'], placement: 'udendoers', weatherproof: 1, featured: 0,
    summary: 'To små grantræer med lys i krukker – til hver sin side af døren.',
    description: 'Træerne står i hver sin krukke og har lyskæder på batteri, så der ikke skal trækkes ledninger. De stilles på hver sin side af indgangen og tåler regn og frost.',
    price: 445, ...AFTALE, dimensions: 'Højde 130 cm med krukke · krukkens diameter 45 cm',
    includes: '2 grantræer i krukker\nLyskæder med batterier',
    needs_power: 0, power_note: 'Lyset kører på batterier.', setup: 'ingen', setup_note: 'Stilles på et plant underlag ved døren.', quantity: 4,
    keywords: 'grantræ, grantræer, gran, juletræ, julepynt til indgangen',
    images: [['grantraeer-i-krukker', 'To små grantræer med lys i krukker ved en mur i skumringen, med en person som målestok']],
  },
];

const PRODUCTS = [...PRODUCTS_V2.map((p) => ({ since: 1, newOccasions: [], ...p })), ...PRODUCTS_V3.map((p) => ({ since: 3, newOccasions: [], ...p }))];

// Opsætningerne fra version 1 og 2. »occasions« har den primære anledning først. »oldPrimary« er den
// primære anledning fra version 2 – den flyttes kun ved opgradering, hvis den stadig er den gamle.
// »sommerfest-lille-have« og »firmaets-indgang« kom til i version 2 (since: 2); resten fandtes fra version 1.
const PACKAGES_V2 = [
  {
    slug: 'sommerfest-lille-have', since: 2, name: 'Sommerfest i en lille have', occasions: ['sommer', 'fest'], oldPrimary: 'fest', featured: 1,
    situation: 'Til haver fra ca. 50 m² og fester for 10–30 gæster',
    summary: 'Lyskæde over bordet og lanterner på bordet – haven er klar, når solen går ned.',
    description: 'Opsætningen giver et varmt, jævnt lys over et langbord og stemningslys på selve bordet. Den passer til fødselsdage, konfirmationer og sommerfester i en almindelig villahave.\n\nVil du have en lysende indgang eller lys over et større område, kan du vælge tilvalgene herunder.',
    price: 325, included_days: 7, extra_day_price: 20, deposit: 300, image_url: IMG('fest-hero'),
    image_alt: 'Have med lyskæder over et langbord til fest',
    keywords: 'sommerfest, havefest, lyskæde, lanterner, terrasse',
    space_needed: 'Lyskæden dækker et område på ca. 8 × 4 m. Den skal hænges op mellem huset, træer eller stænger i ca. 2,5 m højde.',
    power_needed: '1 udendørs stikkontakt inden for 10 m',
    setup_time: 'Ca. 30 minutter for 2 personer. Vi kan også gøre det for dig.',
    not_included: 'Bord, bænke, duge og service på billedet er kundens egne.',
    items: [['lyskaede-20-m', 1], ['bordlys-led', 1]],
    addons: [['lyskaede-20-m', 'Tilføj 20 m ekstra lyskæde – til et større område'], ['lysbuer', 'Tilføj lysbuer over indgangen'], ['bordlys-led', 'Tilføj 6 ekstra lanterner']],
  },
  {
    slug: 'julehuset', name: 'Jul i forhaven', occasions: ['jul'], featured: 1,
    situation: 'Til villaer og rækkehuse med forhave mod vejen',
    summary: 'Rensdyr, julemand, lysende gaveæsker og krans på døren – det komplette juleudtryk.',
    description: 'Du får et samlet udtryk med lys, figurer og krans.',
    price: 1095, included_days: 30, extra_day_price: 30, deposit: 1000, image_url: IMG('jul-hero'),
    image_alt: 'Hus om aftenen med lyskæder, oplyst rensdyr og julemand i forhaven',
    keywords: 'julepynt, julebelysning, julefigurer, forhave, udendørs julepynt',
    space_needed: 'Ca. 4 × 2 m græs eller fliser foran huset',
    power_needed: '2 udendørs stikkontakter – eller 1 med forlænger',
    setup_time: 'Ca. 20 minutter for 2 personer',
    not_included: 'Lyskæden på huset er ikke en del af opsætningen – den kan vælges som tilvalg.',
    items: [['oplyst-rensdyr', 1], ['julemand-180-cm', 1], ['lysende-gaveaesker', 1], ['julekrans-med-lys', 1]],
    addons: [['lyskaede-20-m', 'Tilføj lyskæde til tagrenden'], ['oplyst-rensdyr', 'Tilføj et rensdyr mere']],
  },
  {
    slug: 'firmaets-indgang', since: 2, name: 'Pynt til firmaets indgang', occasions: ['erhverv', 'jul'], oldPrimary: 'jul', featured: 1,
    situation: 'Til butikker, kontorer og foreninger, der vil byde kunderne velkommen',
    summary: 'Julemand ved døren, krans og lysende gaveæsker – synligt fra gaden.',
    description: 'En indgang, kunderne lægger mærke til. Opsætningen er nem at stille op før åbningstid og fylder ikke mere, end at døren stadig er fri.',
    price: 725, included_days: 30, extra_day_price: 25, deposit: 700, image_url: IMG('firma-indgang'),
    image_alt: 'Butiksindgang med julemand, krans og lysende gaveæsker',
    keywords: 'firma, butik, kontor, forening, indgang, julepynt til butik',
    space_needed: 'Ca. 1,5 × 1 m på hver side af døren. Døren holdes fri.',
    power_needed: '1 stikkontakt til gaveæskerne',
    setup_time: 'Ca. 15 minutter. Vi kan også sætte op uden for åbningstid.',
    not_included: 'Skilte og facade på billedet er kundens egne.',
    items: [['julemand-180-cm', 1], ['julekrans-med-lys', 1], ['lysende-gaveaesker', 1]],
    addons: [['juletrae-med-lys', 'Tilføj juletræ med lys i butikken']],
  },
  {
    slug: 'uhyggelig-indkoersel', name: 'Halloween i indkørslen', occasions: ['halloween'], featured: 1,
    situation: 'Til indkørsler og forhaver, hvor børnene kommer forbi',
    summary: 'Græskarlygter, skelet og spøgelse til den perfekte halloweenaften.',
    description: 'Opsætningen giver en komplet halloweenforhave, der er klar til slik eller ballade.',
    price: 595, included_days: 14, extra_day_price: 20, deposit: 500, image_url: IMG('halloween-hero'),
    image_alt: 'Hus til halloween med græskarlygter, spøgelse og skelet',
    keywords: 'halloweenpynt, uhygge, indkørsel, græskar, spøgelse, skelet',
    space_needed: 'Ca. 5 × 2 m langs indkørslen',
    power_needed: '1 udendørs stikkontakt til spøgelset',
    setup_time: 'Ca. 15 minutter',
    not_included: '',
    items: [['graeskarlygter', 1], ['skelet-160-cm', 1], ['lysende-spoegelse', 1]],
    addons: [['graeskarlygter', 'Tilføj 5 græskarlygter mere'], ['spindelvaev-saet', 'Tilføj spindelvæv til vinduerne']],
  },
  {
    slug: 'paaskehaven', name: 'Påske i forhaven', occasions: ['paaske'], featured: 1,
    situation: 'Til familier, børnehaver og butikker, der vil byde foråret velkommen',
    summary: 'Påskehare og kæmpe påskeæg til forhaven.',
    description: 'En glad påskehave, der kan ses fra vejen.',
    price: 525, included_days: 14, extra_day_price: 15, deposit: 450, image_url: IMG('paaske-hero'),
    image_alt: 'Have i foråret med stor påskehare og kæmpe påskeæg',
    keywords: 'påskepynt, påskehare, påskeæg, forhave',
    space_needed: 'Ca. 3 × 2 m græsplæne',
    power_needed: 'Kræver ikke strøm',
    setup_time: 'Ca. 10 minutter',
    not_included: '',
    items: [['paaskehare-120-cm', 1], ['kaempe-paaskeaeg', 1]],
    addons: [['paasketrae', 'Tilføj påsketræ til stuen']],
  },
  {
    slug: 'havefesten', name: 'Bryllup i haven', occasions: ['bryllup', 'sommer'], oldPrimary: 'fest', featured: 0,
    situation: 'Til store havefester og bryllupper med telt eller langborde',
    summary: 'To lyskæder og tre lysbuer – lys over bordene og en lysende indgang.',
    description: 'Lys over bordet og en lysende indgang. Vi sætter buerne op, så du kan koncentrere dig om gæsterne.',
    price: 995, included_days: 7, extra_day_price: 60, deposit: 800, image_url: IMG('lysbuer'),
    image_alt: 'Tre lysbuer over en havegang',
    keywords: 'havebryllup, bryllup i haven, havefest, lysbuer, lyskæder, telt',
    space_needed: 'Lyskæderne dækker ca. 16 × 4 m. Buerne kræver en sti på mindst 1,6 m i bredden.',
    power_needed: '2 udendørs stikkontakter',
    setup_time: 'Vi sætter op – ca. 1 time',
    not_included: 'Telt, borde og stole er ikke med.',
    items: [['lyskaede-20-m', 2], ['lysbuer', 1]],
    addons: [['bordlys-led', 'Tilføj lanterner til bordene']],
  },
];

// Tilvalget, der udvider en bordbaseret opsætning: to dekorationer mere pr. valg = to borde mere.
const EKSTRA_BORDE = (maxCount) => ['borddekoration', 'To ekstra borddekorationer', { quantity: 2, adds_tables: 2, max_count: maxCount }];
const CAFE_PLADS = 'Ca. 60 × 60 cm på hver side af døren. Døren holdes fri.';
const CAFE_IKKE_MED = 'Skilt, cafébord og bænk på billedet.';
const CAFE_AFTALE = 'Vil du have indgangen pyntet hele året, kan du bede om et forslag til en sæsonaftale.';

// Nyt i version 3 – i den rækkefølge, de vises (sort 0–6 på en ny installation).
const PACKAGES_V3 = [
  {
    slug: 'bryllupspakke', name: 'Bryllupspakke med bue og velkomstområde', occasions: ['bryllup'], featured: 1, tables: 10,
    situation: 'Til bryllupper med op til ti borde – ved selvafhentning',
    summary: 'Blomsterbue, velkomstskilt med lanterner og en borddekoration til hvert af ti borde.',
    description: 'Pakken dækker de tre steder, gæsterne lægger mærke til: buen ved vielsen eller indgangen, velkomstområdet med skilt og lanterner og bordene med en dekoration på hvert.\n\nPrisen gælder, når du selv henter og afleverer i Roskilde. Levering, opsætning og nedtagning kræver et tilbud.',
    price: 2495, ...AFTALE, image_url: IMG('bryllupspakke'),
    image_alt: 'Velkomstskilt med lanterner forrest, blomsterbue bagved og dækkede borde med borddekorationer længere tilbage i haven',
    keywords: 'bryllupspynt, pynt til bryllup, bryllupsfest, vielse, velkomstområde, blomsterbue',
    space_needed: 'Buen fylder 180 × 50 cm og kræver fri passage på 150 cm i bredden. Velkomstområdet fylder ca. 1,5 × 1 m.',
    power_needed: 'Kræver ikke strøm – alt lys kører på batterier',
    setup_time: 'Ca. 1 time for 2 personer. Vi kan også stille op – det kræver et tilbud.',
    not_included: 'Borde, stole, duge og service på billedet.',
    items: [['bryllupsbue', 1], ['velkomstskilt', 1], ['bordlys-led', 1], ['borddekoration', 10]],
    addons: [EKSTRA_BORDE(5), ['fotobaggrund', 'Tilføj fotobaggrund'], ['lysbuer', 'Tilføj lysbuer langs stien']],
  },
  {
    slug: 'lille-festpakke', name: 'Lille festpakke til otte borde', occasions: ['konfirmation', 'fest'], featured: 1, tables: 8,
    situation: 'Til konfirmation, fødselsdag og andre fester med op til otte borde',
    summary: 'En borddekoration til hvert af otte borde og et velkomstskilt ved indgangen.',
    description: 'Du får en borddekoration med lanterne, blomster og bordløber til hvert bord og et velkomstskilt på staffeli til indgangen.\n\nHar du flere end otte borde, kan du vælge ekstra borddekorationer herunder. Vil du også have en fotobaggrund, så se Festpakke med fotobaggrund.',
    price: 995, ...AFTALE, image_url: IMG('konfirmation-borde'),
    image_alt: 'Otte dækkede borde i et festlokale set lidt oppefra, en borddekoration på hvert bord og et velkomstskilt ved døren',
    keywords: 'konfirmationspakke, pynt til konfirmation, pynt til otte borde, pynt til 8 borde, bordpynt, konfirmationsfest',
    space_needed: 'Hver borddekoration fylder ca. 40 × 25 cm midt på bordet. Skiltet fylder ca. 60 × 60 cm på gulvet.',
    power_needed: 'Kræver ikke strøm – lanternerne har LED-lys på batteri',
    setup_time: 'Ca. 30 minutter for 2 personer',
    not_included: 'Borde, stole, duge og service på billedet.',
    items: [['borddekoration', 8], ['velkomstskilt', 1]],
    addons: [EKSTRA_BORDE(4), ['lyskaede-20-m', 'Tilføj lyskæde over bordene']],
  },
  {
    slug: 'festpakke-fotobaggrund', name: 'Festpakke med fotobaggrund', occasions: ['fest', 'konfirmation'], featured: 1, tables: 8,
    situation: 'Til fødselsdag, konfirmation og andre fester med op til otte borde – indendørs',
    summary: 'Borddekorationer til otte borde, velkomstskilt og en fotobaggrund til billederne.',
    description: 'Pakken er den lille festpakke med en fotobaggrund oveni: en borddekoration til hvert bord, et velkomstskilt til indgangen og en væg med blomster og lys, som gæsterne kan tage billeder foran.\n\nFotobaggrunden skal stå indendørs op ad en fri væg.',
    price: 1795, ...AFTALE, image_url: IMG('festpakke-fotobaggrund'),
    image_alt: 'Festlokale med fotobaggrund for enden og otte dækkede borde med borddekorationer foran',
    keywords: 'festpakke, fødselsdagspynt, pynt til fødselsdag, fotovæg, pynt til otte borde, pynt til 8 borde, bordpynt',
    space_needed: 'Fotobaggrunden kræver 2,5 m fri væg og 2,4 m til loftet. Hver borddekoration fylder ca. 40 × 25 cm midt på bordet.',
    power_needed: 'Kræver ikke strøm – alt lys kører på batterier',
    setup_time: 'Ca. 1 time for 2 personer. Vi kan også stille fotobaggrunden op – det kræver et tilbud.',
    not_included: 'Borde, stole, duge og service på billedet.',
    items: [['borddekoration', 8], ['velkomstskilt', 1], ['fotobaggrund', 1]],
    addons: [EKSTRA_BORDE(4), ['lyskaede-20-m', 'Tilføj lyskæde over bordene']],
  },
  {
    slug: 'cafe-indgang-foraar', name: 'Caféens indgang – forår', occasions: ['erhverv'], featured: 0, tables: 0,
    situation: 'Til caféer, butikker og kontorer med indgang mod gaden',
    summary: 'To plantekummer med forårsblomster og en forårskrans på døren.',
    description: `Kummerne står på hver sin side af døren, og kransen hænger på døren, så indgangen er fri.\n\n${CAFE_AFTALE}`,
    price: 475, ...AFTALE, image_url: IMG('erhverv-indgang-foraar'),
    image_alt: 'Caféindgang om foråret med to plantekummer med påskeliljer og tulipaner og en forårskrans på døren',
    keywords: 'café, butik, kontor, indgang, facade, sæsonudsmykning, forårspynt',
    space_needed: CAFE_PLADS,
    power_needed: 'Kræver ikke strøm',
    setup_time: 'Ca. 15 minutter',
    not_included: CAFE_IKKE_MED,
    items: [['plantekummer-foraar', 1], ['doerkrans-foraar', 1]],
    addons: [],
  },
  {
    slug: 'cafe-indgang-sommer', name: 'Caféens indgang – sommer', occasions: ['erhverv', 'sommer'], featured: 0, tables: 0,
    situation: 'Til caféer, butikker og kontorer med indgang mod gaden',
    summary: 'To plantekummer med sommerblomster og en blomsterguirlande om døren.',
    description: `Kummerne står på hver sin side af døren, og guirlanden på tre meter hænges op om dørkarmen.\n\n${CAFE_AFTALE}`,
    price: 545, ...AFTALE, image_url: IMG('erhverv-indgang-sommer'),
    image_alt: 'Caféindgang om sommeren med to plantekummer med sommerblomster og en blomsterguirlande om døren',
    keywords: 'café, butik, kontor, indgang, facade, sæsonudsmykning, sommerpynt',
    space_needed: CAFE_PLADS,
    power_needed: 'Kræver ikke strøm',
    setup_time: 'Ca. 30 minutter. Vi kan også hænge guirlanden op – det kræver et tilbud.',
    not_included: CAFE_IKKE_MED,
    items: [['plantekummer-sommer', 1], ['blomsterguirlande', 1]],
    addons: [],
  },
  {
    slug: 'cafe-indgang-efteraar', name: 'Caféens indgang – efterår', occasions: ['erhverv', 'halloween'], featured: 0, tables: 0,
    situation: 'Til caféer, butikker og kontorer med indgang mod gaden',
    summary: 'To plantekummer med lyng og græskar, en efterårskrans på døren og fem græskarlygter.',
    description: `Kummerne står på hver sin side af døren, kransen hænger på døren, og græskarlygterne stilles på trinnet og fortovet, hvor de giver lys, når det bliver tidligt mørkt.\n\n${CAFE_AFTALE}`,
    price: 675, ...AFTALE, image_url: IMG('erhverv-indgang-efteraar'),
    image_alt: 'Caféindgang om efteråret med to plantekummer med lyng og græskar, en efterårskrans på døren og fem græskarlygter',
    keywords: 'café, butik, kontor, indgang, facade, sæsonudsmykning, efterårspynt',
    space_needed: CAFE_PLADS,
    power_needed: 'Kræver ikke strøm – græskarlygterne har lys på batteri',
    setup_time: 'Ca. 20 minutter',
    not_included: CAFE_IKKE_MED,
    items: [['plantekummer-efteraar', 1], ['doerkrans-efteraar', 1], ['graeskarlygter', 1]],
    addons: [],
  },
  {
    slug: 'cafe-indgang-jul', name: 'Caféens indgang – jul', occasions: ['erhverv', 'jul'], featured: 0, tables: 0,
    situation: 'Til caféer, butikker og kontorer med indgang mod gaden',
    summary: 'To grantræer med lys i krukker, en julekrans med lys på døren og tre lysende gaveæsker.',
    description: `Grantræerne står på hver sin side af døren, kransen hænger på døren, og gaveæskerne stilles ved trinnet.\n\n${CAFE_AFTALE}`,
    price: 745, ...AFTALE, image_url: IMG('erhverv-indgang-jul'),
    image_alt: 'Caféindgang en vinteraften i sne med to grantræer med lys i krukker, en julekrans med lys på døren og tre lysende gaveæsker',
    keywords: 'café, butik, kontor, indgang, facade, sæsonudsmykning, julepynt til butik',
    space_needed: CAFE_PLADS,
    power_needed: '1 stikkontakt til gaveæskerne. Grantræer og krans har lys på batteri.',
    setup_time: 'Ca. 20 minutter',
    not_included: CAFE_IKKE_MED,
    items: [['grantraeer-i-krukker', 1], ['julekrans-med-lys', 1], ['lysende-gaveaesker', 1]],
    addons: [['juletrae-med-lys', 'Tilføj juletræ med lys indenfor']],
  },
];

const PACKAGES = [...PACKAGES_V2.map((pk) => ({ since: 1, ...pk })), ...PACKAGES_V3.map((pk) => ({ since: 3, ...pk }))];

// Opslag i seed-listerne: tabel → slug → række.
const SEED = {
  occasions: new Map(OCCASIONS.map((o) => [o.slug, o])),
  products: new Map(PRODUCTS.map((p) => [p.slug, p])),
  packages: new Map(PACKAGES.map((pk) => [pk.slug, pk])),
};
const WHAT = { occasions: 'anledning', products: 'produkt', packages: 'opsætning' };

// Gamle demonavne, der må opdateres automatisk (kun hvis de ikke er rettet i admin).
const OLD_PACKAGE_NAMES = { julehuset: 'Julehuset', 'uhyggelig-indkoersel': 'Uhyggelig indkørsel', paaskehaven: 'Påskehaven', havefesten: 'Havefesten' };

// Standardtekster med påstande og løfter, vi ikke kan stå inde for: popularitet, en besparelse (»Spar« vises først,
// når priserne er godkendt) og levering uden tilbud. Står en af dem stadig uændret i databasen, erstattes den af den
// nye standardtekst. Der ledes efter selve teksten – ikke efter webadressen – så en række, der har fået ny webadresse
// i admin, også bliver rettet. [tabel, kolonne, seed-rækken med den nye tekst, den gamle tekst]
const OLD_TEXTS = [
  ['products', 'description', 'lysbuer', 'Buerne sættes over havegangen eller indgangen til teltet. Det er et af vores mest populære produkter til bryllupper.'],
  ['packages', 'description', 'julehuset', 'Vores mest populære juleopsætning. Du får et samlet udtryk med lys, figurer og krans – og sparer i forhold til at leje tingene hver for sig.'],
  // Teksten fra version 1
  ['packages', 'description', 'julehuset', 'Vores mest populære julepakke. Du får et komplet udtryk med lys, figurer og krans – og sparer i forhold til at leje tingene hver for sig.'],
  ['products', 'description', 'paaskehare-120-cm', 'Haren er i vejrbestandigt materiale og står på en tung fod. Den er populær ved børnehaver, butikker og familier, der vil overraske naboerne.'],
  ['products', 'description', 'julemand-180-cm', 'Julemanden er i vejrbestandigt materiale med en tung fod, så han står fast – også når det blæser. Han kan stå både ude og inde og er et sikkert hit hos børnene.'],
  ['occasions', 'hero_text', 'jul', 'Lej julefigurer, lys og pynt til haven og stuen. Vi leverer, og du afleverer efter jul – ingen opbevaring på loftet.'],
];

// Gamle standardindstillinger. En gemt værdi ændres kun, hvis den stadig er lig den gamle standard.
const OLD_SETTINGS = {
  // Version 4 handler om sæsonpynt til private, butikker og virksomheder – fest, bryllup og konfirmation er taget ud.
  frontpage_heading: ['Lej pynt til haven, indgangen og festen', 'Lej dekorationer til fest og erhverv i Roskilde'],
  tagline: ['Udlejning af pynt til jul, halloween, påske og fest', 'Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.'],
  hero_image: '/img/seed/forside-hero.svg',
  hero_image_alt: 'Langbord i en have om aftenen med lyskæder, borddekorationer og en blomsterbue',
  delivery_note: 'Levering beregnes efter afstand. Du får prisen i vores bekræftelse, før noget er aftalt.',
  setup_note: 'Opsætning beregnes efter omfang. Du får prisen i vores bekræftelse.',
  payment_note: 'Du betaler først, når vi har bekræftet lejen. Lejen betales senest ved afhentning eller levering med MobilePay eller bankoverførsel.',
  // Den korte Om os-tekst fra før historien om de tre; teksten står nu under »Derfor startede vi Pyntvognen«.
  about_text: 'Lys og Løjer er et lokalt firma i Roskilde. Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.\n\nDu sender en forespørgsel. Vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Først når du har sagt ja, er der en aftale.',
  // Firmaet hed Lys og Løjer indtil december 2026. Et gemt gammelt navn skiftes ud – et navn, I selv har skrevet, bliver.
  company_name: 'Lys og Løjer',
  about_heading2: 'Derfor startede vi Lys og Løjer',
};
// Om os-teksten fra før version 4 nævnte fest. Den skiftes ud, hvis den står uændret.
OLD_SETTINGS.about_text = [OLD_SETTINGS.about_text, 'Vi synes, det skal være muligt at gå lidt ekstra op i jul, påske, halloween eller en fest, også når man ikke har et helt skur til pynt. Derfor kan du leje dekorationerne hos os, bruge dem, mens du fejrer anledningen, og aflevere dem igen bagefter.\n\nOm du vil overraske ungerne, samle familien eller give folk på vejen noget at smile af, håber vi, du finder noget hos os, der gør dagen lidt mere særlig.'];
// Pladsholdere fra de gamle standardindstillinger. De var opdigtede og slettes, hvis de er blevet gemt.
const PLACEHOLDER_PHONE = '12345678'; // »12 34 56 78« uden mellemrum
const PLACEHOLDER_EMAIL = 'hej@lysogloejer.dk';
const PLACEHOLDER_HOURS = 'Afhentning og aflevering efter aftale – typisk hverdage kl. 16–19 og lørdag kl. 10–13';
const PLACEHOLDER_ADDRESS = 'Lyskæden 1, 8000 Aarhus C'; // adresse og afhentningsadresse i version 1

// Erhvervsgalleriet: samme sted i fire sæsoner. Kun indgangen har en opsætning bag billedet.
const SHOWCASE_CAPTIONS = {
  indgang: {
    foraar: 'Plantekummer med påskeliljer og tulipaner og en forårskrans på døren',
    sommer: 'Plantekummer med sommerblomster og en blomsterguirlande om døren',
    efteraar: 'Plantekummer med lyng og græskar, en efterårskrans på døren og fem græskarlygter',
    jul: 'Grantræer med lys i krukker, en julekrans med lys på døren og lysende gaveæsker',
  },
  vindue: {
    foraar: 'Grene med påskeæg og forårsblomster i udstillingen og plantekummer med forårsblomster foran',
    sommer: 'Buketter af sommerblomster i udstillingen, en blomsterguirlande over ruden og plantekummer foran',
    efteraar: 'Græskar, lyng og efterårsløv i udstillingen og plantekummer med lyng og græskar foran',
    jul: 'Juletræ, gaver og lyskæde i udstillingen og grantræer med lys foran',
  },
  reception: {
    foraar: 'En forårsbuket på skranken og blomstrende grene i en gulvvase',
    sommer: 'Sommerblomster på skranken og en stor buket i en gulvvase',
    efteraar: 'En efterårsbuket på skranken og græskar, lyng og en høj buket på gulvet',
    jul: 'Juletræ med lys og gaver, en julekrans på væggen og en juledekoration på skranken',
  },
};
const SHOWCASE = Object.entries(SHOWCASE_CAPTIONS).flatMap(([area, seasons]) => Object.entries(seasons).map(([season, caption]) => ({
  area, season, caption, image_url: IMG(`erhverv-${area}-${season}`), package: area === 'indgang' ? `cafe-indgang-${season}` : null,
})));

// Guides. Trinene gemmes som én tekst: trin adskilt af en tom linje, og første linje i hvert trin er trinets overskrift.
const steps = (...list) => list.map(([heading, text]) => `${heading}\n${text}`).join('\n\n');

const GUIDES = [
  {
    slug: 'otte-konfirmationsborde', title: 'Sådan pynter du otte konfirmationsborde', sort: 1, package: 'lille-festpakke', product: null,
    summary: 'Trin for trin fra kasserne til otte pyntede borde – og hvad du gør, hvis du har ti borde.',
    image_url: IMG('konfirmation-borde'),
    image_alt: 'Otte dækkede borde i et festlokale set lidt oppefra, en borddekoration på hvert bord og et velkomstskilt ved døren',
    steps: steps(
      ['Læg en bordløber på hvert bord', 'Løberen er to meter lang. Læg den hen over midten af bordet, før du dækker op.'],
      ['Stil én dekoration midt på hvert bord', 'Lanternen og vasen står side om side oven på løberen. De fylder ca. 40 × 25 cm, så der er plads til fade og glas omkring.'],
      ['Tænd lanternerne', 'Tænd LED-lysene, lige før gæsterne kommer. Der er ingen levende ild, så lanternerne kan stå tændt under hele festen.'],
      ['Stil velkomstskiltet ved indgangen', 'Slå staffeliet ud, og stil skiltet dér, hvor gæsterne kommer ind. Det er 150 cm højt og 60 cm bredt.'],
      ['Har du ti borde?', 'Vælg tilvalget »To ekstra borddekorationer« på pakken, så har du pynt til ti borde.'],
    ),
  },
  {
    slug: 'cafeindgang-fire-saesoner', title: 'Sådan får caféens indgang fire udtryk på et år', sort: 2, package: 'cafe-indgang-foraar', product: null,
    summary: 'Samme dør, fire årstider: plantekummer, kranse og lys, der skifter med sæsonen.',
    image_url: IMG('erhverv-indgang-foraar'),
    image_alt: 'Caféindgang om foråret med to plantekummer med påskeliljer og tulipaner og en forårskrans på døren',
    steps: steps(
      ['Forår: blomster og en krans', 'To plantekummer med påskeliljer og tulipaner på hver sin side af døren og en forårskrans på døren.'],
      ['Sommer: blomster om døren', 'Kummerne får sommerblomster, og en blomsterguirlande på tre meter hænges op om dørkarmen.'],
      ['Efterår: lyng, græskar og lygter', 'Kummerne får lyng og små græskar, en efterårskrans kommer på døren, og fem græskarlygter giver lys, når det bliver tidligt mørkt.'],
      ['Jul: grantræer og lys', 'To grantræer med lys i krukker, en julekrans med lys på døren og tre lysende gaveæsker ved trinnet.'],
      ['Lej én sæson – eller få et forslag til hele året', 'Hver sæson kan lejes for sig. Med en sæsonaftale står vi for skiftene – bed om et forslag, så får du et tilbud, før noget er aftalt.'],
    ),
  },
  {
    slug: 'placer-fotobaggrunden', title: 'Sådan placerer du en fotobaggrund', sort: 3, package: null, product: 'fotobaggrund',
    summary: 'Find den rigtige væg, tjek målene og tænk på lyset, før gæsterne kommer.',
    image_url: IMG('fotobaggrund'),
    image_alt: 'Fotobaggrund med blomster og lyskæder i et festlokale, to personer foran som målestok',
    steps: steps(
      ['Find 2,5 meter fri væg', 'Fotobaggrunden er 220 cm bred og står op ad en væg. Med 2,5 meter fri væg er der luft i begge sider.'],
      ['Tjek loftshøjden', 'Der skal være mindst 2,4 meter til loftet. Hold øje med lamper, der hænger lavt.'],
      ['Giv gæsterne plads foran', 'Vælg et sted med et par meter fri gulvplads foran, så flere kan stå sammen på billedet – og ikke dér, hvor alle skal forbi.'],
      ['Undgå modlys', 'Stil ikke fotobaggrunden foran et vindue. Lyset skal komme forfra eller fra siden, så ansigterne ikke bliver mørke.'],
      ['Tænd lyskæderne', 'Lyskæderne kører på batterier. Tænd dem, lige før gæsterne kommer.'],
    ),
  },
];

// ---------- Version 4: sæsonpynt til private, butikker og virksomheder ----------
// Siden handler nu kun om sæsonpynt. Bryllup, konfirmation og fest er taget ud:
//  – anledningerne slettes (koblingerne til produkter og opsætninger følger med),
//  – produkter og opsætninger, der kun hørte til dem, skjules ved en opgradering (de kan stå i gamle forespørgsler)
//    og slettes på en ny installation,
//  – guiderne om konfirmationsborde og fotobaggrund slettes, og en påskeguide kommer til.
// Tekster på det, der bliver, skiftes kun ud, hvis de står præcis, som vi selv skrev dem.
const RETIRED = {
  occasions: ['bryllup', 'konfirmation', 'fest'],
  products: ['borddekoration', 'velkomstskilt', 'fotobaggrund', 'bryllupsbue', 'styling-af-festen'],
  packages: ['bryllupspakke', 'lille-festpakke', 'festpakke-fotobaggrund', 'havefesten'],
  guides: ['otte-konfirmationsborde', 'placer-fotobaggrunden'],
};

// [tabel, kolonne, slug, gammel tekst, ny tekst]
const V4_TEXTS = [
  ['occasions', 'hero_heading', 'sommer', 'Lys til sommerens fester', 'Lys og blomster i haven hele sommeren'],
  ['occasions', 'hero_text', 'sommer', 'Lej lyskæder og lysbuer, der gør haven klar til fest – også når solen går ned.', 'Lej lyskæder, lysbuer og plantekummer, der gør haven og terrassen hyggelig – også når solen går ned.'],
  ['occasions', 'intro', 'erhverv', 'Plantekummer, kranse og lys til caféens, butikkens eller kontorets indgang.', 'Plantekummer, kranse og lys til butikkens vindue, indgangen og receptionen – skiftet efter højtiden.'],
  ['occasions', 'name', 'erhverv', 'Erhverv', 'Butik og erhverv'],
  ['occasions', 'hero_text', 'paaske', 'Lej påskeharer, kæmpe påskeæg og påsketræer til haven og hjemmet.', 'Lej påskeharer, kæmpe påskeæg og forårsblomster til haven, hoveddøren, butiksvinduet eller receptionen.'],
  ['products', 'summary', 'lysbuer', 'Tre lysbuer, der laver en lysende indgang til festen eller brylluppet.', 'Tre lysbuer, der laver en lysende indgang over havegangen.'],
  ['products', 'description', 'lysbuer', 'Buerne sættes over havegangen eller indgangen til teltet.', 'Buerne sættes over havegangen eller ved indgangen til terrassen.'],
  ['products', 'summary', 'lyskaede-20-m', '20 meter lyskæde med 40 varmhvide pærer – perfekt over terrassen eller teltet.', '20 meter lyskæde med 40 varmhvide pærer – til terrassen, haven eller tagrenden.'],
  ['products', 'summary', 'juletrae-med-lys', 'Et tæt kunstigt juletræ med lys og pynt – klar til stuen, butikken eller firmafesten.', 'Et tæt kunstigt juletræ med lys og pynt – klar til stuen, butikken eller receptionen.'],
  ['products', 'description', 'spindelvaev-saet', 'Sættet gør det let at forvandle en stue eller et festlokale. Spindelvævet hænges op med de medfølgende kroge, der ikke efterlader mærker.', 'Sættet gør det let at forvandle en stue, et butiksvindue eller en reception. Spindelvævet hænges op med de medfølgende kroge, der ikke efterlader mærker.'],
  ['products', 'summary', 'spindelvaev-saet', 'Stort spindelvæv med edderkopper til vinduer, hjørner og festlokaler.', 'Stort spindelvæv med edderkopper til vinduer, hjørner og butiksruder.'],
  ['packages', 'name', 'sommerfest-lille-have', 'Sommerfest i en lille have', 'Sommerlys i en lille have'],
  ['packages', 'situation', 'sommerfest-lille-have', 'Til haver fra ca. 50 m² og fester for 10–30 gæster', 'Til haver og terrasser fra ca. 50 m²'],
  ['packages', 'description', 'sommerfest-lille-have', 'Opsætningen giver et varmt, jævnt lys over et langbord og stemningslys på selve bordet. Den passer til fødselsdage, konfirmationer og sommerfester i en almindelig villahave.\n\nVil du have en lysende indgang eller lys over et større område, kan du vælge tilvalgene herunder.', 'Opsætningen giver et varmt, jævnt lys over terrassen og stemningslys på bordet, så haven er hyggelig de lange sommeraftener.\n\nVil du have en lysende indgang eller lys over et større område, kan du vælge tilvalgene herunder.'],
  ['packages', 'keywords', 'sommerfest-lille-have', 'sommerfest, havefest, lyskæde, lanterner, terrasse', 'sommer, have, lyskæde, lanterner, terrasse'],
  ['packages', 'image_alt', 'sommerfest-lille-have', 'Have med lyskæder over et langbord til fest', 'Have med lyskæder over et langbord en sommeraften'],
  ['packages', 'situation', 'paaskehaven', 'Til familier, børnehaver og butikker, der vil byde foråret velkommen', 'Til haver, forhaver og indgange, der skal byde påsken velkommen'],
  ['packages', 'description', 'paaskehaven', 'En glad påskehave, der kan ses fra vejen.', 'En glad påskehave, der kan ses fra vejen. Efter aftale stiller vi pynten op og henter den igen efter påske.'],
];
// Billedbeskrivelser på produkternes billeder: [gammel, ny]
const V4_IMAGE_ALTS = [
  ['Lyskæder over et festbord i haven', 'Lyskæder over et langbord i haven en sommeraften'],
];

// Den nye guide til påske. Den nævner kun det, der er i sortimentet.
const V4_GUIDES = [
  {
    slug: 'paaskepynt-hjemme-butik-kontor', title: 'Sådan pynter du op til påske – hjemme, i butikken og på kontoret', sort: 0, package: 'paaskehaven', product: null,
    summary: 'Påskeharer, kæmpe påskeæg og forårsblomster: sådan kan pynten bruges i haven, ved butikkens indgang og i receptionen.',
    image_url: IMG('paaske-indgang'),
    image_alt: 'Indgang pyntet op til påske med to store påskeharer, kæmpe påskeæg og plantekummer med påskeliljer og tulipaner',
    steps: steps(
      ['Hjemme: haven, hoveddøren og terrassen', 'En påskehare og kæmpe påskeæg på plænen kan ses fra vejen. En forårskrans på hoveddøren og et påsketræ på terrassen eller spisebordet gør resten. Når påsken er forbi, afleverer du pynten igen, så den ikke skal opbevares.'],
      ['Butikken: blikfang i vinduet og ved døren', 'Plantekummer med påskeliljer og tulipaner på hver sin side af døren byder kunderne velkommen. Et påsketræ med æg eller en påskehare i vinduet giver noget at kigge på fra gaden.'],
      ['Kontoret: receptionen og indgangspartiet', 'Et påsketræ på skranken eller i receptionen og en forårskrans på døren gør det tydeligt, at det er påske – uden at fylde i hverdagen.'],
      ['Fortæl os om stedet', 'Skriv, hvor du gerne vil have pyntet op, og hvornår det skal stå klar. Send gerne et billede af stedet med, så foreslår vi pynt, der passer. Efter aftale leverer vi, sætter op og henter pynten igen.'],
    ),
  },
];

// Rækkefølge i kataloget (sort).
// Ny installation: det nye fra version 3 står først (fra 0), de gamle produkter fra 20 og de gamle opsætninger fra 10.
// Opgradering: det, der findes, beholder sin plads. Det, der kom til i version 2, får den plads, version 2 selv gav det
// ved opgradering. Det nye fra version 3 lægges foran alt, der findes i forvejen (se sortFor) – på en urørt database
// bliver det −12 … −1 for produkterne og −7 … −1 for opsætningerne.
const SORT = {
  products: { old: PRODUCTS_V2, v3: PRODUCTS_V3, freshOld: 20, upgradeOld: (i) => -1 - i },
  packages: { old: PACKAGES_V2, v3: PACKAGES_V3, freshOld: 10, upgradeOld: (i) => i },
};

// ---------- 2. Hjælpere ----------

const idsOf = (db, table) => Object.fromEntries(db.all(`SELECT id, slug FROM ${table}`).map((r) => [r.slug, r.id]));
const hasRows = (db, table, where = '') => !!db.get(`SELECT 1 AS x FROM ${table} ${where} LIMIT 1`);

// Det, »sørg for«-funktionerne deler under én kørsel: hvilken version databasen kommer fra (0 = ny installation),
// de rækker, der findes, og dem, kørslen selv har oprettet.
function context(db, from) {
  return {
    db, from,
    ids: { occasions: idsOf(db, 'occasions'), products: idsOf(db, 'products'), packages: idsOf(db, 'packages') },
    made: { occasions: new Set(), products: new Set(), packages: new Set() },
    base: {}, // laveste plads (sort) før det nye fra version 3 – regnes ud én gang pr. tabel
  };
}

// Kom rækken til efter den version, databasen kommer fra? Så skal kørslen oprette den, hvis den mangler.
const isNew = (ctx, def) => def.since > ctx.from;
// Seedens egen række fra en tidligere version – ikke oprettet nu og ikke ejerens egen med samme webadresse.
const isOlder = (ctx, def) => def.since <= ctx.from;

// Slår en række op på dens slug og giver id'et.
//  – Et slug, der ikke står i seed-listerne, er en fejl i seed-data og skal opdages med det samme – ikke springes over.
//    Det samme gælder en række, kørslen selv skulle have oprettet.
//  – En række fra en tidligere version, som ikke findes mere, har ejeren slettet (eller givet en ny webadresse).
//    Den genskabes ikke; svaret er null, og den, der spørger, springer koblingen over.
function find(ctx, table, slug) {
  const def = SEED[table].get(slug);
  const id = def && ctx.ids[table][slug];
  if (id) return id;
  if (def && isOlder(ctx, def)) return null;
  throw new Error(`Seed: ukendt ${WHAT[table]} »${slug}«`);
}

// Pladsen (sort) til en række, kørslen opretter.
function sortFor(ctx, table, slug) {
  const { old, v3, freshOld, upgradeOld } = SORT[table];
  const i = old.findIndex((x) => x.slug === slug);
  const k = v3.findIndex((x) => x.slug === slug);
  if (ctx.from === 0) return i >= 0 ? freshOld + i : k;
  if (i >= 0) return upgradeOld(i);
  // Foran alt, der findes – også når noget i forvejen står på en negativ plads (fx »bordlys-led« på −1 efter version 2).
  ctx.base[table] ??= Math.min(0, ctx.db.get(`SELECT MIN(sort) AS m FROM ${table}`).m ?? 0);
  return ctx.base[table] - v3.length + k;
}

function insertRow(db, table, data) {
  const cols = Object.keys(data);
  return Number(db.run(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map((c) => `:${c}`).join(',')})`, data).lastInsertRowid);
}

function remember(ctx, table, slug, id) {
  ctx.ids[table][slug] = id;
  ctx.made[table].add(slug);
  return id;
}

function linkProduct(ctx, pid, occasions) {
  for (const slug of occasions) {
    const oid = find(ctx, 'occasions', slug);
    if (oid) ctx.db.run('INSERT OR IGNORE INTO product_occasions (product_id, occasion_id) VALUES (:pid, :oid)', { pid, oid });
  }
}

// Produktet med billeder, anledninger og søgeord.
function insertProduct(ctx, p) {
  const { occasions, newOccasions, images, since, ...row } = p;
  const pid = insertRow(ctx.db, 'products', { weatherproof: p.placement === 'indendoers' ? 0 : 1, clearance: '', ...row, sort: sortFor(ctx, 'products', p.slug) });
  images.forEach(([img, alt], k) => ctx.db.run('INSERT INTO product_images (product_id, url, alt, sort) VALUES (:pid, :url, :alt, :k)', { pid, url: IMG(img), alt, k }));
  remember(ctx, 'products', p.slug, pid);
  linkProduct(ctx, pid, occasions);
  return pid;
}

// Kan delen vises i en ny opsætning med det samme? Ja, når kørslen selv har oprettet produktet, eller når det er
// seedens eget fra en tidligere version og stadig er synligt. Ejerens egen vare med samme webadresse og et produkt,
// ejeren har skjult, skal ejeren selv tage stilling til.
function canShow(ctx, slug) {
  if (ctx.made.products.has(slug)) return true;
  if (!isOlder(ctx, SEED.products.get(slug))) return false;
  return ctx.db.get('SELECT active FROM products WHERE id = :id', { id: ctx.ids.products[slug] }).active === 1;
}

// Opsætningen med indhold, tilvalg og anledninger. Den primære anledning er den første på listen, der findes.
// Dele og tilvalg, ejeren har slettet, springes over. Er indholdet ikke helt eller ikke klar til at blive vist
// (se canShow), oprettes opsætningen skjult.
function insertPackage(ctx, pk) {
  const { db } = ctx;
  const { items, addons, occasions, oldPrimary, since, ...row } = pk;
  const occIds = occasions.map((slug) => find(ctx, 'occasions', slug)).filter(Boolean);
  const parts = items.map(([slug, qty]) => ({ slug, qty, pid: find(ctx, 'products', slug) }));
  const active = parts.every((part) => part.pid && canShow(ctx, part.slug)) ? 1 : 0;
  const id = insertRow(db, 'packages', { ...row, occasion_id: occIds[0] ?? null, sort: sortFor(ctx, 'packages', pk.slug), active });
  for (const { pid, qty } of parts) {
    if (pid) db.run('INSERT INTO package_items (package_id, product_id, quantity) VALUES (:id, :pid, :qty)', { id, pid, qty });
  }
  setAddons(ctx, id, addons);
  for (const oid of occIds) db.run('INSERT OR IGNORE INTO package_occasions (package_id, occasion_id) VALUES (:id, :oid)', { id, oid });
  return remember(ctx, 'packages', pk.slug, id);
}

// Tilvalg: [produkt, tekst, { quantity, adds_tables, max_count }]. Uden det sidste er det én af produktet som afkrydsning.
function setAddons(ctx, id, addons) {
  addons.forEach(([slug, label, extra = {}], k) => {
    const pid = find(ctx, 'products', slug);
    if (!pid) return;
    ctx.db.run(
      `INSERT OR IGNORE INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count)
       VALUES (:id, :pid, :label, :k, :quantity, :adds_tables, :max_count)`,
      { id, pid, label, k, quantity: 1, adds_tables: 0, max_count: 1, ...extra },
    );
  });
}

// ---------- 3. »Sørg for«-funktioner ----------
// De kan køres igen og igen: anden gang er der intet at oprette og intet at rette.

// Anledninger og grupper. Findes den gamle »Fest og bryllup«, deles den i »Fødselsdag og fest« og »Have og sommer«.
function ensureOccasions(ctx) {
  const { db } = ctx;
  const existing = Object.fromEntries(db.all('SELECT * FROM occasions').map((o) => [o.slug, o]));
  const fest = ctx.from > 0 ? existing.fest : null;
  // Sommersæsonen flyttes kun, hvis den stadig står præcis, som vi satte den – og kun til en »sommer«, vi selv opretter.
  const moveSeason = !!fest && !existing.sommer && fest.season_start === OLD_FEST.season_start && fest.season_end === OLD_FEST.season_end;
  if (fest) {
    const now = SEED.occasions.get('fest');
    for (const field of FEST_FIELDS) {
      if (fest[field] === OLD_FEST[field]) db.run(`UPDATE occasions SET ${field} = :value WHERE id = :id`, { value: now[field], id: fest.id });
    }
    if (moveSeason) db.run("UPDATE occasions SET season_start = '', season_end = '' WHERE id = :id", { id: fest.id });
  }
  for (const o of OCCASIONS) {
    if (existing[o.slug] || !isNew(ctx, o)) continue;
    const { since, ...row } = o;
    // »sommer« oprettes altid fra konstanterne her (aldrig som kopi af »fest«, så uploadede billeder ikke deles).
    // Ved en opgradering får den kun sæsonen, når den netop er flyttet fra »fest« – ellers kunne to anledninger dele sæson.
    const withSeason = o.slug !== 'sommer' || ctx.from === 0 || moveSeason;
    const id = remember(ctx, 'occasions', o.slug, insertRow(db, 'occasions', withSeason ? row : { ...row, season_start: '', season_end: '' }));
    // Var forsiden låst til den gamle »fest«, følger låsen med sæsonen over til »sommer«.
    if (o.slug === 'sommer' && moveSeason && db.getSetting('frontpage_occasion') === String(fest.id)) db.setSetting('frontpage_occasion', id);
  }
  // Gruppen sættes efter slug, hvor den er tom. Anledninger oprettet i admin beholder tom gruppe, til de får én.
  for (const o of OCCASIONS) db.run("UPDATE occasions SET group_slug = :group_slug WHERE slug = :slug AND group_slug = ''", { group_slug: o.group_slug, slug: o.slug });
}

// Produkter: det nye oprettes. Seedens egne produkter fra en tidligere version får de anledninger, der er nye i
// version 3, og søgeord, hvor feltet er tomt. Ejerens egne produkter og det, ejeren har slettet, røres ikke.
function ensureProducts(ctx) {
  const { db } = ctx;
  for (const p of PRODUCTS) {
    const pid = ctx.ids.products[p.slug];
    if (!pid && isNew(ctx, p)) insertProduct(ctx, p);
    if (!pid || !isOlder(ctx, p)) continue;
    linkProduct(ctx, pid, p.newOccasions);
    db.run("UPDATE products SET keywords = :keywords WHERE id = :pid AND keywords = ''", { keywords: p.keywords, pid });
  }
}

// Opsætninger: det nye oprettes med indhold, tilvalg og anledninger; alle opsætninger får deres primære anledning
// i package_occasions; seedens egne fra en tidligere version får søgeord og billedbeskrivelse, hvor feltet er tomt,
// og flyttes til deres nye primære anledning, hvis de stadig har den gamle.
function ensurePackages(ctx) {
  const { db } = ctx;
  for (const pk of PACKAGES) {
    if (!ctx.ids.packages[pk.slug] && isNew(ctx, pk)) insertPackage(ctx, pk);
  }
  const older = PACKAGES.filter((pk) => ctx.ids.packages[pk.slug] && isOlder(ctx, pk)).map((pk) => ({ pk, id: ctx.ids.packages[pk.slug] }));
  // Billedbeskrivelser til seed-billederne, hvor feltet er tomt: først opsætningens egen, derefter – når en opsætning
  // bruger et andet seed-billede – beskrivelsen af netop det billede.
  const alts = {};
  for (const p of PRODUCTS) for (const [img, alt] of p.images) alts[IMG(img)] = alts[IMG(img)] || alt;
  for (const pk of PACKAGES) alts[pk.image_url] = alts[pk.image_url] || pk.image_alt;
  for (const { pk, id } of older) {
    db.run("UPDATE packages SET keywords = :keywords WHERE id = :id AND keywords = ''", { keywords: pk.keywords, id });
    db.run("UPDATE packages SET image_alt = :alt WHERE id = :id AND image_alt = '' AND image_url = :url", { alt: pk.image_alt, id, url: pk.image_url });
  }
  for (const [url, alt] of Object.entries(alts)) db.run("UPDATE packages SET image_alt = :alt WHERE image_alt = '' AND image_url = :url", { alt, url });

  // Alle opsætninger – også dem, der er oprettet i admin – skal have deres primære anledning i package_occasions.
  db.run('INSERT OR IGNORE INTO package_occasions (package_id, occasion_id) SELECT id, occasion_id FROM packages WHERE occasion_id IS NOT NULL');
  for (const { pk, id } of older) {
    const primary = find(ctx, 'occasions', pk.occasions[0]);
    const old = pk.oldPrimary ? find(ctx, 'occasions', pk.oldPrimary) : null;
    let current = db.get('SELECT occasion_id FROM packages WHERE id = :id', { id }).occasion_id;
    // Flyt den primære anledning, hvis den stadig er den gamle standard. Den gamle kobling følger med væk.
    if (primary && old && current === old && current !== primary) {
      db.run('UPDATE packages SET occasion_id = :primary WHERE id = :id', { primary, id });
      db.run('DELETE FROM package_occasions WHERE package_id = :id AND occasion_id = :old', { id, old });
      current = primary;
    }
    // Sekundære koblinger – kun når opsætningen har den primære anledning, vi regner med (ellers er den rettet i admin).
    if (!primary || current !== primary) continue;
    for (const slug of pk.occasions) {
      const oid = find(ctx, 'occasions', slug);
      if (oid) db.run('INSERT OR IGNORE INTO package_occasions (package_id, occasion_id) VALUES (:id, :oid)', { id, oid });
    }
  }
}

// Påstande og løfter, vi ikke kan stå inde for, fjernes – men kun hvor teksten stadig er den gamle standardtekst.
function removeOldClaims(db) {
  for (const [table, column, slug, old] of OLD_TEXTS) {
    db.run(`UPDATE ${table} SET ${column} = :now WHERE ${column} = :old`, { now: SEED[table].get(slug)[column], old });
  }
}

// Indstillinger: en gemt værdi ændres kun, hvis den stadig er lig den gamle standard. Undtagelsen er de
// opdigtede pladsholdere (telefon, mail, åbningstider og adressen fra version 1), som slettes, så de nye
// standardværdier gælder. Alt andet gemt røres ikke.
function replaceOldSettings(db) {
  for (const [key, olds] of Object.entries(OLD_SETTINGS)) {
    for (const old of [].concat(olds)) {
      db.run('UPDATE settings SET value = :now WHERE key = :key AND value = :old', { now: SETTING_DEFAULTS[key], key, old });
    }
  }
}

function ensureSettings(db) {
  if (!db.get("SELECT 1 AS x FROM settings WHERE key = 'frontpage_occasion'")) db.setSetting('frontpage_occasion', 'auto');
  replaceOldSettings(db);
  db.run("DELETE FROM settings WHERE key = 'phone' AND replace(value, ' ', '') = :v", { v: PLACEHOLDER_PHONE });
  db.run("DELETE FROM settings WHERE key = 'email' AND lower(trim(value)) = :v", { v: PLACEHOLDER_EMAIL });
  db.run("DELETE FROM settings WHERE key = 'opening_hours' AND trim(value) = :v", { v: PLACEHOLDER_HOURS });
  db.run("DELETE FROM settings WHERE key IN ('address', 'pickup_address') AND trim(value) = :v", { v: PLACEHOLDER_ADDRESS });
}

// Guides og galleri er nye i version 3 og peger kun på det, der også er nyt – eller på ejerens række med samme webadresse.
function ensureGuides(ctx) {
  for (const g of GUIDES) {
    const { package: pkg, product, ...row } = g;
    ctx.db.run(
      `INSERT OR IGNORE INTO guides (slug, title, summary, image_url, image_alt, steps, package_id, product_id, sort)
       VALUES (:slug, :title, :summary, :image_url, :image_alt, :steps, :package_id, :product_id, :sort)`,
      { ...row, package_id: pkg ? find(ctx, 'packages', pkg) : null, product_id: product ? find(ctx, 'products', product) : null },
    );
  }
}

function ensureShowcase(ctx) {
  for (const s of SHOWCASE) {
    ctx.db.run(
      'INSERT OR IGNORE INTO showcase (area, season, image_url, caption, package_id) VALUES (:area, :season, :image_url, :caption, :package_id)',
      { area: s.area, season: s.season, image_url: s.image_url, caption: s.caption, package_id: s.package ? find(ctx, 'packages', s.package) : null },
    );
  }
}

// ---------- 4. Opgradering og ny installation ----------

// Trin 2 (fra version 1): vejr og fri passage på produkterne, nye navne og »Passer det hos dig?«-felter på
// de opsætninger, der allerede findes, og tilvalg til dem, der ingen har. De opsætninger, der kom til i version 2,
// oprettes i trin 3 sammen med resten.
function tilV2(ctx) {
  const { db } = ctx;
  db.run("UPDATE products SET weatherproof = 1 WHERE placement != 'indendoers'");
  db.run("UPDATE products SET clearance = 'Fri passage 140 cm i bredden og 200 cm i højden' WHERE slug = 'lysbuer' AND clearance = ''");
  // Tilvalgene peger på produkter, der kan være nye – derfor skal anledninger og produkter på plads først.
  ensureOccasions(ctx);
  ensureProducts(ctx);
  for (const pk of PACKAGES.filter((x) => isOlder(ctx, x))) {
    const existing = db.get('SELECT * FROM packages WHERE slug = :slug', { slug: pk.slug });
    if (!existing) continue;
    const name = existing.name === OLD_PACKAGE_NAMES[pk.slug] ? pk.name : existing.name;
    db.run(`UPDATE packages SET name = :name,
        situation = CASE WHEN situation = '' THEN :situation ELSE situation END,
        space_needed = CASE WHEN space_needed = '' THEN :space ELSE space_needed END,
        power_needed = CASE WHEN power_needed = '' THEN :power ELSE power_needed END,
        setup_time = CASE WHEN setup_time = '' THEN :time ELSE setup_time END,
        not_included = CASE WHEN not_included = '' THEN :notIncl ELSE not_included END
      WHERE id = :id`, { id: existing.id, name, situation: pk.situation, space: pk.space_needed, power: pk.power_needed, time: pk.setup_time, notIncl: pk.not_included });
    if (!db.get('SELECT 1 AS x FROM package_addons WHERE package_id = :id', { id: existing.id })) setAddons(ctx, existing.id, pk.addons);
  }
}

// Trin 3 (fra version 2): grupper og nye anledninger, de nye produkter og opsætninger til fest og erhverv,
// flere anledninger pr. opsætning, nye standardindstillinger, guides og erhvervsgalleri.
// En ny installation er det samme trin på en tom database.
function tilV3(ctx) {
  ensureOccasions(ctx); // (1) manglende anledninger og grupper
  ensureProducts(ctx); // (2) manglende produkter, anledninger og søgeord
  ensurePackages(ctx); // (3) manglende opsætninger, package_occasions og primær anledning
  removeOldClaims(ctx.db);
  ensureSettings(ctx.db); // (4) indstillinger
  ensureGuides(ctx); // (5) guides og galleri
  ensureShowcase(ctx);
}

// Trin 4 (fra version 3): siden handler om sæsonpynt til private, butikker og virksomheder. Det, der handlede om
// bryllup, konfirmation og fest, tages ud (se RETIRED), teksterne på det, der bliver, rettes, påsken står først,
// og påskeguiden kommer til. En ny installation kører trin 3 og 4 efter hinanden, og så slettes det udtagne helt.
function tilV4(ctx) {
  const { db } = ctx;
  const fresh = ctx.from === 0;
  for (const [table, column, slug, old, now] of V4_TEXTS) {
    db.run(`UPDATE ${table} SET ${column} = :now WHERE slug = :slug AND ${column} = :old`, { now, slug, old });
  }
  for (const [old, now] of V4_IMAGE_ALTS) db.run('UPDATE product_images SET alt = :now WHERE alt = :old', { now, old });
  db.run("UPDATE packages SET image_alt = 'Have med lyskæder over et langbord en sommeraften' WHERE image_alt = 'Have med lyskæder over et langbord til fest'");

  const list = (slugs) => slugs.map((x) => `'${x}'`).join(',');
  // Hvad sker der med de udgåede rækker?
  //  – Ny installation, eller oprettet af denne opgradering (trin 3 fra version 1 og 2): slettes.
  //  – Seedens egen række fra før opgraderingen: produkter og opsætninger skjules (de kan stå i gamle forespørgsler
  //    og bære ejerens rettelser); anledninger slettes.
  //  – Ejerens egen række med samme webadresse (oprettet, før seeden fik den): røres ikke.
  const had = (table) => (ctx.retiredBefore && ctx.retiredBefore[table]) || [];
  const owners = (table) => had(table).filter((slug) => !(SEED[table].get(slug)?.since <= ctx.from));
  const seedOwn = (table) => RETIRED[table].filter((slug) => !owners(table).includes(slug));
  const inList = (slugs) => (slugs.length ? list(slugs) : "''");
  for (const table of ['packages', 'products']) {
    const created = seedOwn(table).filter((slug) => fresh || !had(table).includes(slug));
    const older = seedOwn(table).filter((slug) => !created.includes(slug));
    db.run(`DELETE FROM ${table} WHERE slug IN (${inList(created)})`);
    db.run(`UPDATE ${table} SET active = 0, featured = 0 WHERE slug IN (${inList(older)})`);
  }
  // Var forsiden låst til en anledning, der forsvinder, vises påsken i stedet.
  const goneOccasions = seedOwn('occasions');
  const gone = db.all(`SELECT id FROM occasions WHERE slug IN (${inList(goneOccasions)})`).map((o) => String(o.id));
  db.run(`DELETE FROM occasions WHERE slug IN (${inList(goneOccasions)})`);
  db.run(`DELETE FROM guides WHERE slug IN (${list(RETIRED.guides)})`);
  // Gruppen »Bryllup« og »Fest og fejring« findes ikke mere. En anledning, ejeren har lagt der, mister sin gruppe.
  db.run("UPDATE occasions SET group_slug = '' WHERE group_slug IN ('bryllup', 'fest')");

  // Påsken først: højtiderne i årets rækkefølge, hvis de stadig står, som vi satte dem.
  const sorts = Object.fromEntries(db.all("SELECT slug, sort FROM occasions WHERE slug IN ('jul', 'halloween', 'paaske')").map((o) => [o.slug, o.sort]));
  if (sorts.jul === 1 && sorts.halloween === 2 && sorts.paaske === 3) {
    db.run("UPDATE occasions SET sort = CASE slug WHEN 'paaske' THEN 1 WHEN 'halloween' THEN 2 WHEN 'jul' THEN 3 END WHERE slug IN ('jul', 'halloween', 'paaske')");
  }
  const paaske = db.get("SELECT id FROM occasions WHERE slug = 'paaske' AND active = 1");
  const choice = String(db.getSetting('frontpage_occasion', 'auto'));
  if (paaske && (choice === 'auto' || gone.includes(choice))) db.setSetting('frontpage_occasion', paaske.id);
  else if (gone.includes(choice)) db.setSetting('frontpage_occasion', 'auto');

  // Plantekummerne med forårsblomster hører også til påsken.
  db.run(`INSERT OR IGNORE INTO product_occasions (product_id, occasion_id)
    SELECT p.id, o.id FROM products p, occasions o WHERE p.slug = 'plantekummer-foraar' AND o.slug = 'paaske'`);

  // Påskeguiden – kun hvis ejeren ikke selv har en guide med samme adresse.
  const pkgId = (slug) => (db.get('SELECT id FROM packages WHERE slug = :slug AND active = 1', { slug }) || {}).id ?? null;
  for (const g of V4_GUIDES) {
    const { package: pkg, product, ...row } = g;
    db.run(
      `INSERT OR IGNORE INTO guides (slug, title, summary, image_url, image_alt, steps, package_id, product_id, sort)
       VALUES (:slug, :title, :summary, :image_url, :image_alt, :steps, :package_id, NULL, :sort)`,
      { ...row, package_id: pkg ? pkgId(pkg) : null },
    );
  }
  replaceOldSettings(db);
}

// Tom = der har aldrig været demo-indhold her. En database, hvor ejeren har slettet noget – også alle anledninger –
// er ikke tom og skal opgraderes, ikke fyldes op igen.
function isEmpty(db) {
  return !hasRows(db, 'occasions') && !hasRows(db, 'products') && !hasRows(db, 'packages') && !hasRows(db, 'settings', "WHERE key = 'seed_version'");
}

// Hvilken version indholdet er på. Tallet i indstillingerne gælder, når det er et helt tal fra 2 og op.
// Mangler det (version 1 skrev det aldrig), eller står der noget andet, afgør indholdet det. Sådan køres et trin
// aldrig igen oven på ejerens rettelser, og ingen database mærkes som opgraderet, uden at trinnene er kørt.
function seedVersion(db) {
  const raw = String(db.getSetting('seed_version', '') ?? '').trim();
  if (/^\d+$/.test(raw) && Number(raw) >= 2) return Number(raw);
  // Version 3 efterlader guides, galleri, grupper og koblinger mellem opsætninger og anledninger.
  if (hasRows(db, 'guides') || hasRows(db, 'showcase') || hasRows(db, 'package_occasions') || hasRows(db, 'occasions', "WHERE group_slug != ''")) return 3;
  // Version 2 efterlader tilvalg, vejrfaste produkter og »Passer det hos dig?«-tekster.
  if (hasRows(db, 'package_addons') || hasRows(db, 'products', 'WHERE weatherproof = 1') || hasRows(db, 'packages', "WHERE situation != ''")) return 2;
  return 1;
}

function seedIfEmpty(db) {
  if (!isEmpty(db)) return upgradeSeed(db);
  db.tx(() => {
    const ctx = context(db, 0);
    tilV3(ctx);
    tilV4(ctx);
    db.setSetting('seed_version', SEED_VERSION);
  });
  return true;
}

// Bringer en ældre database op til den nyeste version – ét nummereret trin ad gangen og i én transaktion,
// så en fejl undervejs ikke efterlader databasen halvt opgraderet.
function upgradeSeed(db) {
  const v = seedVersion(db);
  // En gammel standardtekst, der er gemt i en database på den nyeste version (fx den korte Om os-tekst), skiftes også ud.
  // Det rammer kun tekster, der stadig er lig den gamle standard, så det er ufarligt at gøre ved hver start.
  if (v >= SEED_VERSION) {
    replaceOldSettings(db);
    return false;
  }
  db.tx(() => {
    const ctx = context(db, v);
    // De udgåede rækker, databasen allerede havde, før opgraderingen gik i gang (se tilV4).
    ctx.retiredBefore = Object.fromEntries(['packages', 'products', 'occasions'].map((table) => [table,
      db.all(`SELECT slug FROM ${table} WHERE slug IN (${RETIRED[table].map((x) => `'${x}'`).join(',')})`).map((r) => r.slug)]));
    if (v < 2) tilV2(ctx);
    if (v < 3) tilV3(ctx);
    if (v < 4) tilV4(ctx);
    db.setSetting('seed_version', SEED_VERSION);
  });
  return true;
}

module.exports = { seedIfEmpty, upgradeSeed, SEED_VERSION };
