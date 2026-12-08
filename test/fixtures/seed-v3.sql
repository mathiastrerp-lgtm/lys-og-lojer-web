-- Pyntvognen – database fra version 3 (commit 3779b15)
-- Skema og data, præcis som den gamle kode opretter dem på en frisk database.
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
INSERT INTO settings (key, value) VALUES ('frontpage_occasion', 'auto');
INSERT INTO settings (key, value) VALUES ('seed_version', '3');
CREATE TABLE occasions (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  hero_heading TEXT NOT NULL DEFAULT '',
  hero_text TEXT NOT NULL DEFAULT '',
  hero_image TEXT NOT NULL DEFAULT '',
  card_image TEXT NOT NULL DEFAULT '',
  button_label TEXT NOT NULL DEFAULT '',
  season_start TEXT NOT NULL DEFAULT '',
  season_end TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
, group_slug TEXT NOT NULL DEFAULT '');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (1, 'jul', 'Jul', 'Oplyste rensdyr, julemænd i fuld størrelse og lyskæder, der får huset til at stråle hele december.', 'Gør huset til det mest julede på vejen', 'Lej julefigurer, lys og pynt til haven og stuen, og aflever det hele igen efter jul – ingen opbevaring på loftet.', '/img/seed/jul-hero.svg', '/img/seed/rensdyr.svg', 'Se julepynt', '11-01', '12-31', 1, 1, 'hoejtider');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (2, 'halloween', 'Halloween', 'Græskarlygter, skeletter og spøgelser, der giver gåsehud i forhaven.', 'Den mest uhyggelige indkørsel i byen', 'Lej græskarlygter, skeletter og spøgelser til halloween – klar til at stille op.', '/img/seed/halloween-hero.svg', '/img/seed/graeskar.svg', 'Se halloweenpynt', '09-15', '10-31', 2, 1, 'hoejtider');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (3, 'paaske', 'Påske', 'Store påskeharer, kæmpe æg og påsketræer, der byder foråret velkommen.', 'Påskeharen er flyttet ind i forhaven', 'Lej påskeharer, kæmpe påskeæg og påsketræer til haven og hjemmet.', '/img/seed/paaske-hero.svg', '/img/seed/paaskeaeg.svg', 'Se påskepynt', '02-15', '04-30', 3, 1, 'hoejtider');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (4, 'fest', 'Fødselsdag og fest', 'Bordpynt, velkomstskilt og fotobaggrund til fødselsdagen og festen.', 'Pynt til fødselsdagen og festen', 'Lej borddekorationer, velkomstskilt og fotobaggrund – klar til at stille frem.', '/img/seed/festpakke-fotobaggrund.svg', '/img/seed/velkomstskilt.svg', 'Se festpynt', '', '', 4, 1, 'fest');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (5, 'bryllup', 'Bryllup', 'Bryllupsbue, velkomstskilt og borddekorationer til vielsen og festen.', 'Pynt til brylluppet', 'Lej bryllupsbue, velkomstskilt og borddekorationer til vielsen og festen.', '/img/seed/bryllupspakke.svg', '/img/seed/bryllupsbue.svg', 'Se bryllupspynt', '', '', 5, 1, 'bryllup');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (6, 'konfirmation', 'Konfirmation', 'Borddekorationer, velkomstskilt og fotobaggrund til konfirmationen.', 'Pynt til konfirmationen', 'Lej borddekorationer, velkomstskilt og fotobaggrund til den store dag.', '/img/seed/konfirmation-borde.svg', '/img/seed/borddekoration.svg', 'Se pynt til konfirmation', '', '', 6, 1, 'fest');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (7, 'sommer', 'Have og sommer', 'Lyskæder, lysbuer og blomster til haven og terrassen.', 'Lys til sommerens fester', 'Lej lyskæder og lysbuer, der gør haven klar til fest – også når solen går ned.', '/img/seed/fest-hero.svg', '/img/seed/lyskaede.svg', 'Se pynt til haven', '05-01', '09-14', 7, 1, 'have');
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active, group_slug) VALUES (8, 'erhverv', 'Erhverv', 'Plantekummer, kranse og lys til caféens, butikkens eller kontorets indgang.', 'Sæsonudsmykning til virksomheder', 'Plantekummer, kranse og lys til indgangen – skiftet efter årstiden.', '/img/seed/erhverv-indgang-sommer.svg', '/img/seed/plantekummer-sommer.svg', 'Se pynt til erhverv', '', '', 8, 1, 'erhverv');
CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  placement TEXT NOT NULL DEFAULT 'udendoers',
  price INTEGER NOT NULL DEFAULT 0,
  included_days INTEGER NOT NULL DEFAULT 7,
  extra_day_price INTEGER NOT NULL DEFAULT 0,
  deposit INTEGER NOT NULL DEFAULT 0,
  dimensions TEXT NOT NULL DEFAULT '',
  includes TEXT NOT NULL DEFAULT '',
  needs_power INTEGER NOT NULL DEFAULT 0,
  power_note TEXT NOT NULL DEFAULT '',
  setup TEXT NOT NULL DEFAULT 'ingen',
  setup_note TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  featured INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
, weatherproof INTEGER NOT NULL DEFAULT 0, clearance TEXT NOT NULL DEFAULT '', keywords TEXT NOT NULL DEFAULT '');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (1, 'bordlys-led', 'Bordlys med LED (sæt af 6)', 'Seks lanterner med flakkende LED-lys, der giver hyggeligt lys på bordet – uden levende ild.', 'Lanternerne kører på genopladelige batterier og holder en hel aften. De kan stå på bordet, langs stien eller på trappen.', 'begge', 145, 7, 10, 150, 'Højde 22 cm · diameter 12 cm', '6 lanterner
Genopladelige batterier – opladet ved udlevering', 0, '', 'ingen', 'Stil dem frem og tænd.', 8, 1, 1, 20, '2026-12-08 17:53:45', 1, '', 'lanterner, lanterne, bordlys, led-lys, stemningslys');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (2, 'oplyst-rensdyr', 'Oplyst rensdyr', 'Et stort rensdyr med 300 varmhvide LED-lys, der lyser haven op hele aftenen.', 'Rensdyret er lavet af en let metalramme med varmhvide LED-lys og står stabilt på plænen med de medfølgende jordspyd. Det tåler regn og frost, og lyset kan styres med den indbyggede timer, så det tænder, når det bliver mørkt.', 'udendoers', 395, 14, 15, 300, 'Højde 150 cm · længde 130 cm · bredde 45 cm', 'Rensdyr med 300 LED-lys
4 jordspyd
10 m forlængerledning til udendørs brug
Timer (6 timer tændt, 18 timer slukket)', 1, 'Kræver en udendørs stikkontakt inden for 10 meter.', 'ingen', 'Tager ca. 10 minutter at stille op.', 4, 1, 1, 21, '2026-12-08 17:53:45', 1, '', 'rensdyr, julefigur, lysfigur, julelys');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (3, 'julemand-180-cm', 'Julemand 180 cm', 'En julemand i fuld størrelse, der byder gæsterne velkommen ved hoveddøren.', 'Julemanden er i vejrbestandigt materiale med en tung fod, så han står fast – også når det blæser. Han kan stå både ude og inde.', 'begge', 450, 14, 15, 500, 'Højde 180 cm · bredde 70 cm · dybde 55 cm · vægt ca. 18 kg', 'Julemandsfigur
Vægtfod', 0, '', 'ingen', 'Kræver to personer at bære.', 2, 1, 1, 22, '2026-12-08 17:53:45', 1, '', 'julemand, nisse, julefigur');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (4, 'lysende-gaveaesker', 'Lysende gaveæsker (sæt af 3)', 'Tre gaveæsker i forskellige størrelser med indbygget lys – flotte i sneen eller under træet.', 'Gaveæskerne er lavet af hvidt stof på en stålramme med LED-lys indeni, så de gløder i rødt, grønt og blåt. De kan stå på terrassen, i forhaven eller i stuen.', 'begge', 245, 14, 10, 200, 'Højde 50, 38 og 28 cm', '3 gaveæsker
Fælles strømforsyning med 5 m ledning', 1, 'Kræver en stikkontakt – ude eller inde.', 'ingen', '', 5, 1, 1, 23, '2026-12-08 17:53:45', 1, '', 'gaveæsker, gaver, pakker, julelys');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (5, 'julekrans-med-lys', 'Julekrans med lys', 'En stor, fyldig krans med batterilys til hoveddøren.', 'Kransen har kunstig gran med kogler og en rød sløjfe. Lyset kører på batterier med timer, så der ikke skal trækkes ledninger.', 'udendoers', 145, 30, 0, 100, 'Diameter 60 cm', 'Krans med 50 LED-lys
Dørophæng
Batterier til hele lejeperioden', 0, '', 'ingen', '', 8, 0, 1, 24, '2026-12-08 17:53:45', 1, '', 'krans, dørkrans, julekrans');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (6, 'juletrae-med-lys', 'Juletræ med lys, 210 cm', 'Et tæt kunstigt juletræ med lys og pynt – klar til stuen, butikken eller firmafesten.', 'Træet leveres med lys og pynt monteret, så det står færdigt på få minutter. Godt til butikker, kontorer og hjem, hvor der ikke skal drysses nåle.', 'indendoers', 595, 30, 0, 500, 'Højde 210 cm · diameter 120 cm forneden', 'Juletræ i 3 dele
Fod
400 LED-lys
Kugler og stjerne', 1, 'Kræver en almindelig stikkontakt.', 'mulig', 'Vi kan sætte træet op og pynte det mod betaling.', 3, 1, 1, 25, '2026-12-08 17:53:45', 0, '', 'juletræ, kunstigt juletræ, grantræ');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (7, 'graeskarlygter', 'Græskarlygter (sæt af 5)', 'Fem udskårne græskar med flakkende LED-lys – vejrfaste og genbrugelige.', 'Græskarrene ligner rigtige, men holder hele sæsonen. Det flakkende lys kører på batterier, så de kan stå på trappen, i vindueskarmen eller langs indkørslen.', 'begge', 225, 14, 10, 150, 'Højde 18–35 cm', '5 græskar
Batterier til hele lejeperioden', 0, '', 'ingen', '', 6, 1, 1, 26, '2026-12-08 17:53:45', 1, '', 'græskar, græskarlygte, lygter');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (8, 'skelet-160-cm', 'Skelet 160 cm', 'Et skelet i næsten naturlig størrelse med bevægelige led.', 'Skelettet kan sættes i alle mulige stillinger – siddende på en stol, hængende i et træ eller stående i forhaven med det medfølgende stativ.', 'begge', 195, 14, 10, 200, 'Højde 160 cm', 'Skelet
Stativ med jordspyd', 0, '', 'ingen', '', 3, 1, 1, 27, '2026-12-08 17:53:45', 1, '', 'skelet, knogler, uhygge');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (9, 'lysende-spoegelse', 'Lysende spøgelse', 'Et oppusteligt spøgelse på 180 cm med indbygget lys.', 'Spøgelset pustes op af en lille blæser og står klar på et par minutter. Om aftenen lyser det indefra.', 'udendoers', 275, 14, 10, 250, 'Højde 180 cm', 'Oppusteligt spøgelse med blæser
Bardunsnore og pløkke', 1, 'Kræver en udendørs stikkontakt.', 'ingen', '', 2, 0, 1, 28, '2026-12-08 17:53:45', 1, '', 'spøgelse, oppusteligt, uhygge');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (10, 'spindelvaev-saet', 'Spindelvæv og edderkopper', 'Stort spindelvæv med edderkopper til vinduer, hjørner og festlokaler.', 'Sættet gør det let at forvandle en stue eller et festlokale. Spindelvævet hænges op med de medfølgende kroge, der ikke efterlader mærker.', 'indendoers', 95, 14, 0, 0, 'Spindelvæv 2 × 2 m', '2 spindelvæv
6 edderkopper
Kroge', 0, '', 'ingen', '', 10, 0, 1, 29, '2026-12-08 17:53:45', 0, '', 'spindelvæv, edderkop, edderkopper');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (11, 'paaskehare-120-cm', 'Påskehare 120 cm', 'En stor, venlig påskehare, der står fast i forhaven hele påsken.', 'Haren er i vejrbestandigt materiale og står på en tung fod, så den står fast i forhaven hele påsken.', 'udendoers', 325, 14, 10, 300, 'Højde 120 cm · bredde 60 cm', 'Påskehare
Vægtfod', 0, '', 'ingen', '', 2, 1, 1, 30, '2026-12-08 17:53:45', 1, '', 'påskehare, hare, kanin');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (12, 'kaempe-paaskeaeg', 'Kæmpe påskeæg (sæt af 4)', 'Fire håndmalede kæmpeæg i forskellige størrelser til plænen.', 'Æggene er lavet af let, vejrbestandigt materiale og fastgøres med jordspyd, så de ikke blæser væk.', 'udendoers', 275, 14, 10, 200, 'Højde 40–80 cm', '4 påskeæg
Jordspyd', 0, '', 'ingen', '', 3, 1, 1, 31, '2026-12-08 17:53:45', 1, '', 'påskeæg, æg, kæmpeæg');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (13, 'paasketrae', 'Påsketræ med æg', 'Grene i en stor vase med 30 malede påskeæg – klar til spisebordet eller butikken.', 'Påsketræet er sat op på forhånd, så du bare skal stille det frem. Æggene er af træ og kan flyttes rundt.', 'indendoers', 165, 14, 0, 100, 'Højde 110 cm', 'Grene i vase
30 påskeæg', 0, '', 'ingen', '', 4, 0, 1, 32, '2026-12-08 17:53:45', 0, '', 'påsketræ, påskegrene, påskeæg');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (14, 'lyskaede-20-m', 'Lyskæde 20 m med store pærer', '20 meter lyskæde med 40 varmhvide pærer – perfekt over terrassen eller teltet.', 'Lyskæden er til udendørs brug og kan hænges mellem huset, træer eller stænger. Pærerne er LED og bliver ikke varme.', 'begge', 225, 7, 15, 200, 'Længde 20 m · 40 pærer med 50 cm mellemrum', 'Lyskæde
10 m forlængerledning
Kroge og strips', 1, 'Kræver en stikkontakt.', 'mulig', 'Vi kan hænge lyskæden op mod betaling.', 10, 1, 1, 33, '2026-12-08 17:53:45', 1, '', 'lyskæde, lyskæder, lysguirlande, guirlande, pærer');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (15, 'lysbuer', 'Lysbuer (sæt af 3)', 'Tre lysbuer, der laver en lysende indgang til festen eller brylluppet.', 'Buerne sættes over havegangen eller indgangen til teltet.', 'udendoers', 650, 7, 40, 500, 'Højde 220 cm · bredde 160 cm pr. bue', '3 lysbuer
Jordspyd
Strømforsyning med 15 m ledning', 1, 'Kræver en udendørs stikkontakt inden for 15 meter.', 'kraeves', 'Vi stiller buerne op og henter dem igen. Pris efter adresse.', 2, 1, 1, 34, '2026-12-08 17:53:45', 1, 'Fri passage 140 cm i bredden og 200 cm i højden', 'lysbue, lysbuer, bue');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (16, 'borddekoration', 'Borddekoration til ét bord', 'Lanterne med LED-lys, vase med kunstige blomster og en bordløber – pynt til ét bord.', 'Én borddekoration pynter ét bord. Lanternen har LED-lys på batteri, så der ikke er levende ild på bordet, og blomsterne er kunstige og holder sig pæne hele dagen.

Skal dekorationen stå ude, skal den stå i ly for regn.', 'begge', 110, 0, 0, 0, 'Højde 28 cm · fylder ca. 40 × 25 cm på bordet', 'Lanterne med LED-lys
Vase med kunstige blomster
Bordløber, 2 m
Batteri til lyset', 0, 'Lyset kører på batteri.', 'ingen', 'Læg løberen midt på bordet, og stil lanterne og vase ovenpå.', 30, 0, 1, 0, '2026-12-08 17:53:45', 0, '', 'bordpynt, borddekorationer, bordopsats, pynt til bordet, konfirmationspynt');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (17, 'velkomstskilt', 'Velkomstskilt på staffeli', 'Et skilt på staffeli, der byder gæsterne velkommen ved indgangen.', 'Skiltet står på et staffeli i træ ved indgangen til festen. Tavlen har teksten »Velkommen« og blomster i hjørnerne.

Skal skiltet stå ude, skal det stå i ly for regn og vind.', 'begge', 295, 0, 0, 0, 'Højde 150 cm · bredde 60 cm', 'Tavle med teksten »Velkommen«
Staffeli i træ', 0, '', 'ingen', 'Slå staffeliet ud, og stil tavlen på.', 4, 0, 1, 1, '2026-12-08 17:53:45', 0, '', 'skilt, staffeli, velkommen, bordplan, velkomstområde');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (18, 'fotobaggrund', 'Fotobaggrund med blomster og lys', 'En væg på 2,2 × 2,2 m med stof, kunstige blomster og lyskæder, som gæsterne kan tage billeder foran.', 'Fotobaggrunden er et stel med stof i en afdæmpet grøn farve, kunstige blomster og lyskæder på batteri. Den står på gulvet op ad en væg og skal ikke skrues fast.

Du kan samle den selv efter vejledningen, eller vi kan stille den op for dig.', 'indendoers', 895, 0, 0, 0, 'Bredde 220 cm · højde 220 cm · dybde 60 cm', 'Stel med fødder
Stof
Kunstige blomster
Lyskæder med batterier
Vejledning', 0, 'Lyskæderne kører på batterier.', 'mulig', 'Samles af to personer på ca. 20 minutter. Vi kan også stille den op for dig.', 2, 1, 1, 2, '2026-12-08 17:53:45', 0, 'Kræver 2,5 m fri væg og 2,4 m til loftet', 'fotovæg, backdrop, baggrund til billeder, photobooth, fotohjørne, selfievæg');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (19, 'bryllupsbue', 'Bryllupsbue med blomster', 'En rund bue med kunstige blomster til vielsen, indgangen eller billederne.', 'Buen er et rundt stel i messingfarvet metal med kunstige blomster hen over toppen og ned ad den ene side. Den kan stå ved indgangen til festlokalet eller på græsplænen, hvor vielsen holdes, og den tåler regn.

På græs fastgøres buen med de medfølgende jordspyd.', 'begge', 1195, 0, 0, 0, 'Bredde 180 cm · højde 230 cm · dybde 50 cm', 'Bue med fødder
Kunstige blomster
Jordspyd til græs', 0, '', 'mulig', 'Samles af to personer på ca. 30 minutter. Vi kan også stille den op for dig.', 1, 0, 1, 3, '2026-12-08 17:53:45', 1, 'Fri passage 150 cm i bredden og 215 cm i højden', 'blomsterbue, vielsesbue, bue til indgang, portal, ceremonibue, lysbue');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (20, 'styling-af-festen', 'Styling af festlokalet', 'Vi pynter lokalet før festen og tager pynten ned igen.', 'Vi pynter lokalet før festen og tager pynten ned igen. Fortæl os om stedet og antallet af gæster, så sender vi et tilbud.', 'begge', 0, 0, 0, 0, '', 'Pyntning af lokalet før festen
Nedtagning af pynten efter festen', 0, '', 'ingen', 'Vi pynter lokalet og tager pynten ned igen.', 5, 0, 1, 4, '2026-12-08 17:53:45', 0, '', 'styling, pyntning, borddækning, hjælp til pynt, dekoratør');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (21, 'plantekummer-foraar', 'Plantekummer med forårsblomster (sæt af 2)', 'To plantekummer i træ med påskeliljer og tulipaner – til hver sin side af døren.', 'Kummerne er plantet til på forhånd og stilles på hver sin side af indgangen. De er spejlvendte, så de passer sammen som et par, og de tåler regn.', 'udendoers', 395, 0, 0, 0, 'Hver kumme 50 × 50 cm · højde 50 cm uden planter', '2 plantekummer i træ
Påskeliljer, tulipaner og perlehyacinter – plantet til', 0, '', 'ingen', 'Stilles på et plant underlag ved døren.', 4, 0, 1, 5, '2026-12-08 17:53:45', 1, '', 'plantekumme, blomsterkumme, krukker, påskeliljer, tulipaner, forårsblomster');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (22, 'doerkrans-foraar', 'Forårskrans til døren', 'En krans med lyse blade, små blomster og æg til hoveddøren.', 'Kransen er bundet af kunstige blade og blomster med små æg imellem. Den hænger på døren i det medfølgende ophæng og tåler regn.', 'udendoers', 145, 0, 0, 0, 'Diameter 50 cm', 'Krans
Dørophæng', 0, '', 'ingen', '', 6, 0, 1, 6, '2026-12-08 17:53:45', 1, '', 'krans, dørkrans, forårskrans, påskekrans');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (23, 'plantekummer-sommer', 'Plantekummer med sommerblomster (sæt af 2)', 'To plantekummer i træ med sommerblomster – til hver sin side af døren.', 'Kummerne er plantet til på forhånd med sommerblomster i flere farver. De stilles på hver sin side af indgangen eller ved terrassen og tåler regn.', 'udendoers', 395, 0, 0, 0, 'Hver kumme 50 × 50 cm · højde 50 cm uden planter', '2 plantekummer i træ
Sommerblomster – plantet til', 0, '', 'ingen', 'Stilles på et plant underlag ved døren.', 4, 0, 1, 7, '2026-12-08 17:53:45', 1, '', 'plantekumme, blomsterkumme, krukker, sommerblomster');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (24, 'blomsterguirlande', 'Blomsterguirlande til dør eller vindue, 3 m', 'Tre meter guirlande med kunstige blade og blomster til dørkarmen eller over vinduet.', 'Guirlanden hænges op om en dørkarm eller over et vindue med de medfølgende kroge og bånd. Blade og blomster er kunstige, så den holder sig pæn i hele perioden, og den tåler regn.', 'begge', 225, 0, 0, 0, 'Længde 3 m', 'Guirlande, 3 m
Kroge og bånd til ophængning', 0, '', 'mulig', 'Hænges op på ca. 15 minutter. Vi kan også hænge den op for dig.', 4, 0, 1, 8, '2026-12-08 17:53:45', 1, '', 'guirlande, blomsterranke, dørpynt, vinduespynt, blomster');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (25, 'plantekummer-efteraar', 'Plantekummer med lyng og græskar (sæt af 2)', 'To plantekummer i træ med lyng, prydgræs og små græskar – til hver sin side af døren.', 'Kummerne er plantet til på forhånd med lyng og prydgræs og pyntet med små græskar. De stilles på hver sin side af indgangen og tåler regn.', 'udendoers', 395, 0, 0, 0, 'Hver kumme 50 × 50 cm · højde 50 cm uden planter', '2 plantekummer i træ
Lyng og prydgræs – plantet til
Små græskar', 0, '', 'ingen', 'Stilles på et plant underlag ved døren.', 4, 0, 1, 9, '2026-12-08 17:53:45', 1, '', 'plantekumme, blomsterkumme, krukker, lyng, græskar, efterårspynt');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (26, 'doerkrans-efteraar', 'Efterårskrans til døren', 'En krans med løv i varme farver, kogler og røde bær til hoveddøren.', 'Kransen er bundet af kunstigt løv med kogler og bær. Den hænger på døren i det medfølgende ophæng og tåler regn.', 'udendoers', 145, 0, 0, 0, 'Diameter 50 cm', 'Krans
Dørophæng', 0, '', 'ingen', '', 6, 0, 1, 10, '2026-12-08 17:53:45', 1, '', 'krans, dørkrans, efterårskrans, høstkrans');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at, weatherproof, clearance, keywords) VALUES (27, 'grantraeer-i-krukker', 'Grantræer med lys i krukker (sæt af 2)', 'To små grantræer med lys i krukker – til hver sin side af døren.', 'Træerne står i hver sin krukke og har lyskæder på batteri, så der ikke skal trækkes ledninger. De stilles på hver sin side af indgangen og tåler regn og frost.', 'udendoers', 445, 0, 0, 0, 'Højde 130 cm med krukke · krukkens diameter 45 cm', '2 grantræer i krukker
Lyskæder med batterier', 0, 'Lyset kører på batterier.', 'ingen', 'Stilles på et plant underlag ved døren.', 4, 0, 1, 11, '2026-12-08 17:53:45', 1, '', 'grantræ, grantræer, gran, juletræ, julepynt til indgangen');
CREATE TABLE product_occasions (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  occasion_id INTEGER NOT NULL REFERENCES occasions(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, occasion_id)
);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (1, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (1, 6);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (1, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (1, 7);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (2, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (3, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (3, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (4, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (4, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (5, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (5, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (6, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (6, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (7, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (8, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (9, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (10, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (11, 3);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (12, 3);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (13, 3);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (14, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (14, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (14, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (14, 7);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (15, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (15, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (15, 7);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (16, 6);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (16, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (16, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (17, 6);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (17, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (17, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (18, 6);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (18, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (18, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (19, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (19, 6);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (20, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (20, 6);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (20, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (21, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (22, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (22, 3);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (23, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (23, 7);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (24, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (24, 7);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (24, 5);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (25, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (25, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (26, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (26, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (27, 8);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (27, 1);
CREATE TABLE product_images (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (1, 1, '/img/seed/bordlys.svg', 'Seks lanterner med lys på et langbord i haven', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (2, 2, '/img/seed/rensdyr.svg', 'Oplyst rensdyr i haven foran et hus om aftenen', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (3, 2, '/img/seed/jul-hero.svg', 'Rensdyret sammen med julemand og lys på huset', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (4, 3, '/img/seed/julemand.svg', 'Julemand i fuld størrelse ved siden af en hoveddør', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (5, 4, '/img/seed/gaveaesker.svg', 'Tre lysende gaveæsker i sneen', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (6, 5, '/img/seed/krans.svg', 'Julekrans med lys på en grøn hoveddør', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (7, 6, '/img/seed/juletrae.svg', 'Pyntet juletræ med lys i en stue', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (8, 7, '/img/seed/graeskar.svg', 'Fem græskarlygter på en trappe', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (9, 7, '/img/seed/halloween-hero.svg', 'Græskarlygterne foran et hus til halloween', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (10, 8, '/img/seed/skelet.svg', 'Skelet i forhaven ved siden af en person', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (11, 9, '/img/seed/spoegelse.svg', 'Lysende spøgelse foran et hus', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (12, 10, '/img/seed/spindelvaev.svg', 'Spindelvæv og edderkopper i et vindue', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (13, 11, '/img/seed/paaskehare.svg', 'Påskehare i forhaven ved siden af en person', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (14, 11, '/img/seed/paaske-hero.svg', 'Påskeharen foran et gult hus', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (15, 12, '/img/seed/paaskeaeg.svg', 'Fire kæmpe påskeæg på græsplænen', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (16, 13, '/img/seed/paasketrae.svg', 'Påsketræ med farvede æg i en vase', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (17, 14, '/img/seed/lyskaede.svg', 'Lyskæde med store pærer over en terrasse', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (18, 14, '/img/seed/fest-hero.svg', 'Lyskæder over et festbord i haven', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (19, 15, '/img/seed/lysbuer.svg', 'Tre lysbuer over en havegang', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (20, 16, '/img/seed/borddekoration.svg', 'Borddekoration på et dækket bord: lanterne med LED-lys, lille vase med blomster og bordløber i hør', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (21, 17, '/img/seed/velkomstskilt.svg', 'Velkomstskilt på staffeli ved indgangsdøren med tre lanterner ved foden', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (22, 18, '/img/seed/fotobaggrund.svg', 'Fotobaggrund med blomster og lyskæder i et festlokale, to personer foran som målestok', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (23, 19, '/img/seed/bryllupsbue.svg', 'Bryllupsbue med blomster foran indgangsdøren til et festlokale, en person ved siden af som målestok', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (24, 19, '/img/seed/bryllupsbue-have.svg', 'Bryllupsbue med blomster på en græsplæne, stillet op til vielse med to korte stolerækker', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (25, 20, '/img/seed/festpakke-fotobaggrund.svg', 'Festlokale med fotobaggrund for enden og otte dækkede borde med borddekorationer foran', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (26, 21, '/img/seed/plantekummer-foraar.svg', 'To plantekummer med påskeliljer og tulipaner ved en mur, med en person som målestok', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (27, 22, '/img/seed/doerkrans-foraar.svg', 'Forårskrans med lyse blade, små blomster og æg på en hoveddør', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (28, 23, '/img/seed/plantekummer-sommer.svg', 'To plantekummer med sommerblomster ved en mur, med en person som målestok', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (29, 24, '/img/seed/blomsterguirlande.svg', 'Blomsterguirlande på tre meter hængt op om en dørkarm, med en person som målestok', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (30, 25, '/img/seed/plantekummer-efteraar.svg', 'To plantekummer med lyng, prydgræs og små græskar ved en mur, med en person som målestok', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (31, 26, '/img/seed/doerkrans-efteraar.svg', 'Efterårskrans med løv i varme farver, kogler og røde bær på en hoveddør', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (32, 27, '/img/seed/grantraeer-i-krukker.svg', 'To små grantræer med lys i krukker ved en mur i skumringen, med en person som målestok', 0);
CREATE TABLE packages (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  included_days INTEGER NOT NULL DEFAULT 7,
  extra_day_price INTEGER NOT NULL DEFAULT 0,
  deposit INTEGER NOT NULL DEFAULT 0,
  image_url TEXT NOT NULL DEFAULT '',
  occasion_id INTEGER REFERENCES occasions(id) ON DELETE SET NULL,
  featured INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
, situation TEXT NOT NULL DEFAULT '', space_needed TEXT NOT NULL DEFAULT '', power_needed TEXT NOT NULL DEFAULT '', setup_time TEXT NOT NULL DEFAULT '', not_included TEXT NOT NULL DEFAULT '', keywords TEXT NOT NULL DEFAULT '', tables INTEGER NOT NULL DEFAULT 0, image_alt TEXT NOT NULL DEFAULT '');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (1, 'sommerfest-lille-have', 'Sommerfest i en lille have', 'Lyskæde over bordet og lanterner på bordet – haven er klar, når solen går ned.', 'Opsætningen giver et varmt, jævnt lys over et langbord og stemningslys på selve bordet. Den passer til fødselsdage, konfirmationer og sommerfester i en almindelig villahave.

Vil du have en lysende indgang eller lys over et større område, kan du vælge tilvalgene herunder.', 325, 7, 20, 300, '/img/seed/fest-hero.svg', 7, 1, 1, 10, 'Til haver fra ca. 50 m² og fester for 10–30 gæster', 'Lyskæden dækker et område på ca. 8 × 4 m. Den skal hænges op mellem huset, træer eller stænger i ca. 2,5 m højde.', '1 udendørs stikkontakt inden for 10 m', 'Ca. 30 minutter for 2 personer. Vi kan også gøre det for dig.', 'Bord, bænke, duge og service på billedet er kundens egne.', 'sommerfest, havefest, lyskæde, lanterner, terrasse', 0, 'Have med lyskæder over et langbord til fest');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (2, 'julehuset', 'Jul i forhaven', 'Rensdyr, julemand, lysende gaveæsker og krans på døren – det komplette juleudtryk.', 'Du får et samlet udtryk med lys, figurer og krans.', 1095, 30, 30, 1000, '/img/seed/jul-hero.svg', 1, 1, 1, 11, 'Til villaer og rækkehuse med forhave mod vejen', 'Ca. 4 × 2 m græs eller fliser foran huset', '2 udendørs stikkontakter – eller 1 med forlænger', 'Ca. 20 minutter for 2 personer', 'Lyskæden på huset er ikke en del af opsætningen – den kan vælges som tilvalg.', 'julepynt, julebelysning, julefigurer, forhave, udendørs julepynt', 0, 'Hus om aftenen med lyskæder, oplyst rensdyr og julemand i forhaven');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (3, 'firmaets-indgang', 'Pynt til firmaets indgang', 'Julemand ved døren, krans og lysende gaveæsker – synligt fra gaden.', 'En indgang, kunderne lægger mærke til. Opsætningen er nem at stille op før åbningstid og fylder ikke mere, end at døren stadig er fri.', 725, 30, 25, 700, '/img/seed/firma-indgang.svg', 8, 1, 1, 12, 'Til butikker, kontorer og foreninger, der vil byde kunderne velkommen', 'Ca. 1,5 × 1 m på hver side af døren. Døren holdes fri.', '1 stikkontakt til gaveæskerne', 'Ca. 15 minutter. Vi kan også sætte op uden for åbningstid.', 'Skilte og facade på billedet er kundens egne.', 'firma, butik, kontor, forening, indgang, julepynt til butik', 0, 'Butiksindgang med julemand, krans og lysende gaveæsker');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (4, 'uhyggelig-indkoersel', 'Halloween i indkørslen', 'Græskarlygter, skelet og spøgelse til den perfekte halloweenaften.', 'Opsætningen giver en komplet halloweenforhave, der er klar til slik eller ballade.', 595, 14, 20, 500, '/img/seed/halloween-hero.svg', 2, 1, 1, 13, 'Til indkørsler og forhaver, hvor børnene kommer forbi', 'Ca. 5 × 2 m langs indkørslen', '1 udendørs stikkontakt til spøgelset', 'Ca. 15 minutter', '', 'halloweenpynt, uhygge, indkørsel, græskar, spøgelse, skelet', 0, 'Hus til halloween med græskarlygter, spøgelse og skelet');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (5, 'paaskehaven', 'Påske i forhaven', 'Påskehare og kæmpe påskeæg til forhaven.', 'En glad påskehave, der kan ses fra vejen.', 525, 14, 15, 450, '/img/seed/paaske-hero.svg', 3, 1, 1, 14, 'Til familier, børnehaver og butikker, der vil byde foråret velkommen', 'Ca. 3 × 2 m græsplæne', 'Kræver ikke strøm', 'Ca. 10 minutter', '', 'påskepynt, påskehare, påskeæg, forhave', 0, 'Have i foråret med stor påskehare og kæmpe påskeæg');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (6, 'havefesten', 'Bryllup i haven', 'To lyskæder og tre lysbuer – lys over bordene og en lysende indgang.', 'Lys over bordet og en lysende indgang. Vi sætter buerne op, så du kan koncentrere dig om gæsterne.', 995, 7, 60, 800, '/img/seed/lysbuer.svg', 5, 0, 1, 15, 'Til store havefester og bryllupper med telt eller langborde', 'Lyskæderne dækker ca. 16 × 4 m. Buerne kræver en sti på mindst 1,6 m i bredden.', '2 udendørs stikkontakter', 'Vi sætter op – ca. 1 time', 'Telt, borde og stole er ikke med.', 'havebryllup, bryllup i haven, havefest, lysbuer, lyskæder, telt', 0, 'Tre lysbuer over en havegang');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (7, 'bryllupspakke', 'Bryllupspakke med bue og velkomstområde', 'Blomsterbue, velkomstskilt med lanterner og en borddekoration til hvert af ti borde.', 'Pakken dækker de tre steder, gæsterne lægger mærke til: buen ved vielsen eller indgangen, velkomstområdet med skilt og lanterner og bordene med en dekoration på hvert.

Prisen gælder, når du selv henter og afleverer i Roskilde. Levering, opsætning og nedtagning kræver et tilbud.', 2495, 0, 0, 0, '/img/seed/bryllupspakke.svg', 5, 1, 1, 0, 'Til bryllupper med op til ti borde – ved selvafhentning', 'Buen fylder 180 × 50 cm og kræver fri passage på 150 cm i bredden. Velkomstområdet fylder ca. 1,5 × 1 m.', 'Kræver ikke strøm – alt lys kører på batterier', 'Ca. 1 time for 2 personer. Vi kan også stille op – det kræver et tilbud.', 'Borde, stole, duge og service på billedet.', 'bryllupspynt, pynt til bryllup, bryllupsfest, vielse, velkomstområde, blomsterbue', 10, 'Velkomstskilt med lanterner forrest, blomsterbue bagved og dækkede borde med borddekorationer længere tilbage i haven');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (8, 'lille-festpakke', 'Lille festpakke til otte borde', 'En borddekoration til hvert af otte borde og et velkomstskilt ved indgangen.', 'Du får en borddekoration med lanterne, blomster og bordløber til hvert bord og et velkomstskilt på staffeli til indgangen.

Har du flere end otte borde, kan du vælge ekstra borddekorationer herunder. Vil du også have en fotobaggrund, så se Festpakke med fotobaggrund.', 995, 0, 0, 0, '/img/seed/konfirmation-borde.svg', 6, 1, 1, 1, 'Til konfirmation, fødselsdag og andre fester med op til otte borde', 'Hver borddekoration fylder ca. 40 × 25 cm midt på bordet. Skiltet fylder ca. 60 × 60 cm på gulvet.', 'Kræver ikke strøm – lanternerne har LED-lys på batteri', 'Ca. 30 minutter for 2 personer', 'Borde, stole, duge og service på billedet.', 'konfirmationspakke, pynt til konfirmation, pynt til otte borde, pynt til 8 borde, bordpynt, konfirmationsfest', 8, 'Otte dækkede borde i et festlokale set lidt oppefra, en borddekoration på hvert bord og et velkomstskilt ved døren');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (9, 'festpakke-fotobaggrund', 'Festpakke med fotobaggrund', 'Borddekorationer til otte borde, velkomstskilt og en fotobaggrund til billederne.', 'Pakken er den lille festpakke med en fotobaggrund oveni: en borddekoration til hvert bord, et velkomstskilt til indgangen og en væg med blomster og lys, som gæsterne kan tage billeder foran.

Fotobaggrunden skal stå indendørs op ad en fri væg.', 1795, 0, 0, 0, '/img/seed/festpakke-fotobaggrund.svg', 4, 1, 1, 2, 'Til fødselsdag, konfirmation og andre fester med op til otte borde – indendørs', 'Fotobaggrunden kræver 2,5 m fri væg og 2,4 m til loftet. Hver borddekoration fylder ca. 40 × 25 cm midt på bordet.', 'Kræver ikke strøm – alt lys kører på batterier', 'Ca. 1 time for 2 personer. Vi kan også stille fotobaggrunden op – det kræver et tilbud.', 'Borde, stole, duge og service på billedet.', 'festpakke, fødselsdagspynt, pynt til fødselsdag, fotovæg, pynt til otte borde, pynt til 8 borde, bordpynt', 8, 'Festlokale med fotobaggrund for enden og otte dækkede borde med borddekorationer foran');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (10, 'cafe-indgang-foraar', 'Caféens indgang – forår', 'To plantekummer med forårsblomster og en forårskrans på døren.', 'Kummerne står på hver sin side af døren, og kransen hænger på døren, så indgangen er fri.

Vil du have indgangen pyntet hele året, kan du bede om et forslag til en sæsonaftale.', 475, 0, 0, 0, '/img/seed/erhverv-indgang-foraar.svg', 8, 0, 1, 3, 'Til caféer, butikker og kontorer med indgang mod gaden', 'Ca. 60 × 60 cm på hver side af døren. Døren holdes fri.', 'Kræver ikke strøm', 'Ca. 15 minutter', 'Skilt, cafébord og bænk på billedet.', 'café, butik, kontor, indgang, facade, sæsonudsmykning, forårspynt', 0, 'Caféindgang om foråret med to plantekummer med påskeliljer og tulipaner og en forårskrans på døren');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (11, 'cafe-indgang-sommer', 'Caféens indgang – sommer', 'To plantekummer med sommerblomster og en blomsterguirlande om døren.', 'Kummerne står på hver sin side af døren, og guirlanden på tre meter hænges op om dørkarmen.

Vil du have indgangen pyntet hele året, kan du bede om et forslag til en sæsonaftale.', 545, 0, 0, 0, '/img/seed/erhverv-indgang-sommer.svg', 8, 0, 1, 4, 'Til caféer, butikker og kontorer med indgang mod gaden', 'Ca. 60 × 60 cm på hver side af døren. Døren holdes fri.', 'Kræver ikke strøm', 'Ca. 30 minutter. Vi kan også hænge guirlanden op – det kræver et tilbud.', 'Skilt, cafébord og bænk på billedet.', 'café, butik, kontor, indgang, facade, sæsonudsmykning, sommerpynt', 0, 'Caféindgang om sommeren med to plantekummer med sommerblomster og en blomsterguirlande om døren');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (12, 'cafe-indgang-efteraar', 'Caféens indgang – efterår', 'To plantekummer med lyng og græskar, en efterårskrans på døren og fem græskarlygter.', 'Kummerne står på hver sin side af døren, kransen hænger på døren, og græskarlygterne stilles på trinnet og fortovet, hvor de giver lys, når det bliver tidligt mørkt.

Vil du have indgangen pyntet hele året, kan du bede om et forslag til en sæsonaftale.', 675, 0, 0, 0, '/img/seed/erhverv-indgang-efteraar.svg', 8, 0, 1, 5, 'Til caféer, butikker og kontorer med indgang mod gaden', 'Ca. 60 × 60 cm på hver side af døren. Døren holdes fri.', 'Kræver ikke strøm – græskarlygterne har lys på batteri', 'Ca. 20 minutter', 'Skilt, cafébord og bænk på billedet.', 'café, butik, kontor, indgang, facade, sæsonudsmykning, efterårspynt', 0, 'Caféindgang om efteråret med to plantekummer med lyng og græskar, en efterårskrans på døren og fem græskarlygter');
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort, situation, space_needed, power_needed, setup_time, not_included, keywords, tables, image_alt) VALUES (13, 'cafe-indgang-jul', 'Caféens indgang – jul', 'To grantræer med lys i krukker, en julekrans med lys på døren og tre lysende gaveæsker.', 'Grantræerne står på hver sin side af døren, kransen hænger på døren, og gaveæskerne stilles ved trinnet.

Vil du have indgangen pyntet hele året, kan du bede om et forslag til en sæsonaftale.', 745, 0, 0, 0, '/img/seed/erhverv-indgang-jul.svg', 8, 0, 1, 6, 'Til caféer, butikker og kontorer med indgang mod gaden', 'Ca. 60 × 60 cm på hver side af døren. Døren holdes fri.', '1 stikkontakt til gaveæskerne. Grantræer og krans har lys på batteri.', 'Ca. 20 minutter', 'Skilt, cafébord og bænk på billedet.', 'café, butik, kontor, indgang, facade, sæsonudsmykning, julepynt til butik', 0, 'Caféindgang en vinteraften i sne med to grantræer med lys i krukker, en julekrans med lys på døren og tre lysende gaveæsker');
CREATE TABLE package_items (
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (package_id, product_id)
);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (1, 14, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (1, 1, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (2, 2, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (2, 3, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (2, 4, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (2, 5, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (3, 3, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (3, 5, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (3, 4, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (4, 7, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (4, 8, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (4, 9, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (5, 11, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (5, 12, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (6, 14, 2);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (6, 15, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (7, 19, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (7, 17, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (7, 1, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (7, 16, 10);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (8, 16, 8);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (8, 17, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (9, 16, 8);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (9, 17, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (9, 18, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (10, 21, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (10, 22, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (11, 23, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (11, 24, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (12, 25, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (12, 26, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (12, 7, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (13, 27, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (13, 5, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (13, 4, 1);
CREATE TABLE inquiries (
  id INTEGER PRIMARY KEY,
  ref TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'modtaget',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days INTEGER NOT NULL,
  fulfilment TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  postcode TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  wants_setup INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL DEFAULT 0,
  deposit_total INTEGER NOT NULL DEFAULT 0,
  delivery_price INTEGER,
  setup_price INTEGER,
  final_total INTEGER,
  customer_note TEXT NOT NULL DEFAULT '',
  internal_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, company TEXT NOT NULL DEFAULT '', wants_takedown INTEGER NOT NULL DEFAULT 0, takedown_price INTEGER, guests INTEGER, tables INTEGER, when_text TEXT NOT NULL DEFAULT '', context TEXT NOT NULL DEFAULT '', customer_mail_sent INTEGER NOT NULL DEFAULT 0, shop_mail_sent INTEGER NOT NULL DEFAULT 0);
CREATE TABLE inquiry_items (
  id INTEGER PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  line_price INTEGER NOT NULL,
  deposit INTEGER NOT NULL DEFAULT 0,
  components TEXT NOT NULL DEFAULT '[]'
, note TEXT NOT NULL DEFAULT '', needs_quote INTEGER NOT NULL DEFAULT 0);
CREATE TABLE status_log (
  id INTEGER PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  handled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE package_addons (
    package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0, quantity INTEGER NOT NULL DEFAULT 1, adds_tables INTEGER NOT NULL DEFAULT 0, max_count INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (package_id, product_id)
  );
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (1, 14, 'Tilføj 20 m ekstra lyskæde – til et større område', 0, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (1, 15, 'Tilføj lysbuer over indgangen', 1, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (1, 1, 'Tilføj 6 ekstra lanterner', 2, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (2, 14, 'Tilføj lyskæde til tagrenden', 0, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (2, 2, 'Tilføj et rensdyr mere', 1, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (3, 6, 'Tilføj juletræ med lys i butikken', 0, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (4, 7, 'Tilføj 5 græskarlygter mere', 0, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (4, 10, 'Tilføj spindelvæv til vinduerne', 1, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (5, 13, 'Tilføj påsketræ til stuen', 0, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (6, 1, 'Tilføj lanterner til bordene', 0, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (7, 16, 'To ekstra borddekorationer', 0, 2, 2, 5);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (7, 18, 'Tilføj fotobaggrund', 1, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (7, 15, 'Tilføj lysbuer langs stien', 2, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (8, 16, 'To ekstra borddekorationer', 0, 2, 2, 4);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (8, 14, 'Tilføj lyskæde over bordene', 1, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (9, 16, 'To ekstra borddekorationer', 0, 2, 2, 4);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (9, 14, 'Tilføj lyskæde over bordene', 1, 1, 0, 1);
INSERT INTO package_addons (package_id, product_id, label, sort, quantity, adds_tables, max_count) VALUES (13, 6, 'Tilføj juletræ med lys indenfor', 0, 1, 0, 1);
CREATE TABLE package_occasions (
      package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
      occasion_id INTEGER NOT NULL REFERENCES occasions(id) ON DELETE CASCADE,
      PRIMARY KEY (package_id, occasion_id)
    );
INSERT INTO package_occasions (package_id, occasion_id) VALUES (1, 7);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (1, 4);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (2, 1);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (3, 8);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (3, 1);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (4, 2);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (5, 3);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (6, 5);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (6, 7);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (7, 5);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (8, 6);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (8, 4);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (9, 4);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (9, 6);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (10, 8);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (11, 8);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (11, 7);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (12, 8);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (12, 2);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (13, 8);
INSERT INTO package_occasions (package_id, occasion_id) VALUES (13, 1);
CREATE TABLE inspiration_images (
      url TEXT PRIMARY KEY
    );
CREATE TABLE guides (
      id INTEGER PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      image_alt TEXT NOT NULL DEFAULT '',
      steps TEXT NOT NULL DEFAULT '',            -- trin adskilt af en tom linje; første linje i hvert trin er trinets overskrift
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      active INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0
    );
INSERT INTO guides (id, slug, title, summary, image_url, image_alt, steps, package_id, product_id, active, sort) VALUES (1, 'otte-konfirmationsborde', 'Sådan pynter du otte konfirmationsborde', 'Trin for trin fra kasserne til otte pyntede borde – og hvad du gør, hvis du har ti borde.', '/img/seed/konfirmation-borde.svg', 'Otte dækkede borde i et festlokale set lidt oppefra, en borddekoration på hvert bord og et velkomstskilt ved døren', 'Læg en bordløber på hvert bord
Løberen er to meter lang. Læg den hen over midten af bordet, før du dækker op.

Stil én dekoration midt på hvert bord
Lanternen og vasen står side om side oven på løberen. De fylder ca. 40 × 25 cm, så der er plads til fade og glas omkring.

Tænd lanternerne
Tænd LED-lysene, lige før gæsterne kommer. Der er ingen levende ild, så lanternerne kan stå tændt under hele festen.

Stil velkomstskiltet ved indgangen
Slå staffeliet ud, og stil skiltet dér, hvor gæsterne kommer ind. Det er 150 cm højt og 60 cm bredt.

Har du ti borde?
Vælg tilvalget »To ekstra borddekorationer« på pakken, så har du pynt til ti borde.', 8, NULL, 1, 1);
INSERT INTO guides (id, slug, title, summary, image_url, image_alt, steps, package_id, product_id, active, sort) VALUES (2, 'cafeindgang-fire-saesoner', 'Sådan får caféens indgang fire udtryk på et år', 'Samme dør, fire årstider: plantekummer, kranse og lys, der skifter med sæsonen.', '/img/seed/erhverv-indgang-foraar.svg', 'Caféindgang om foråret med to plantekummer med påskeliljer og tulipaner og en forårskrans på døren', 'Forår: blomster og en krans
To plantekummer med påskeliljer og tulipaner på hver sin side af døren og en forårskrans på døren.

Sommer: blomster om døren
Kummerne får sommerblomster, og en blomsterguirlande på tre meter hænges op om dørkarmen.

Efterår: lyng, græskar og lygter
Kummerne får lyng og små græskar, en efterårskrans kommer på døren, og fem græskarlygter giver lys, når det bliver tidligt mørkt.

Jul: grantræer og lys
To grantræer med lys i krukker, en julekrans med lys på døren og tre lysende gaveæsker ved trinnet.

Lej én sæson – eller få et forslag til hele året
Hver sæson kan lejes for sig. Med en sæsonaftale står vi for skiftene – bed om et forslag, så får du et tilbud, før noget er aftalt.', 10, NULL, 1, 2);
INSERT INTO guides (id, slug, title, summary, image_url, image_alt, steps, package_id, product_id, active, sort) VALUES (3, 'placer-fotobaggrunden', 'Sådan placerer du en fotobaggrund', 'Find den rigtige væg, tjek målene og tænk på lyset, før gæsterne kommer.', '/img/seed/fotobaggrund.svg', 'Fotobaggrund med blomster og lyskæder i et festlokale, to personer foran som målestok', 'Find 2,5 meter fri væg
Fotobaggrunden er 220 cm bred og står op ad en væg. Med 2,5 meter fri væg er der luft i begge sider.

Tjek loftshøjden
Der skal være mindst 2,4 meter til loftet. Hold øje med lamper, der hænger lavt.

Giv gæsterne plads foran
Vælg et sted med et par meter fri gulvplads foran, så flere kan stå sammen på billedet – og ikke dér, hvor alle skal forbi.

Undgå modlys
Stil ikke fotobaggrunden foran et vindue. Lyset skal komme forfra eller fra siden, så ansigterne ikke bliver mørke.

Tænd lyskæderne
Lyskæderne kører på batterier. Tænd dem, lige før gæsterne kommer.', NULL, 18, 1, 3);
CREATE TABLE showcase (       -- samme sted i fire sæsoner (erhvervssiden)
      id INTEGER PRIMARY KEY,
      area TEXT NOT NULL,
      season TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL, image_alt TEXT NOT NULL DEFAULT '',
      UNIQUE(area, season)
    );
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (1, 'indgang', 'foraar', '/img/seed/erhverv-indgang-foraar.svg', 'Plantekummer med påskeliljer og tulipaner og en forårskrans på døren', 10, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (2, 'indgang', 'sommer', '/img/seed/erhverv-indgang-sommer.svg', 'Plantekummer med sommerblomster og en blomsterguirlande om døren', 11, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (3, 'indgang', 'efteraar', '/img/seed/erhverv-indgang-efteraar.svg', 'Plantekummer med lyng og græskar, en efterårskrans på døren og fem græskarlygter', 12, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (4, 'indgang', 'jul', '/img/seed/erhverv-indgang-jul.svg', 'Grantræer med lys i krukker, en julekrans med lys på døren og lysende gaveæsker', 13, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (5, 'vindue', 'foraar', '/img/seed/erhverv-vindue-foraar.svg', 'Grene med påskeæg og forårsblomster i udstillingen og plantekummer med forårsblomster foran', NULL, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (6, 'vindue', 'sommer', '/img/seed/erhverv-vindue-sommer.svg', 'Buketter af sommerblomster i udstillingen, en blomsterguirlande over ruden og plantekummer foran', NULL, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (7, 'vindue', 'efteraar', '/img/seed/erhverv-vindue-efteraar.svg', 'Græskar, lyng og efterårsløv i udstillingen og plantekummer med lyng og græskar foran', NULL, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (8, 'vindue', 'jul', '/img/seed/erhverv-vindue-jul.svg', 'Juletræ, gaver og lyskæde i udstillingen og grantræer med lys foran', NULL, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (9, 'reception', 'foraar', '/img/seed/erhverv-reception-foraar.svg', 'En forårsbuket på skranken og blomstrende grene i en gulvvase', NULL, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (10, 'reception', 'sommer', '/img/seed/erhverv-reception-sommer.svg', 'Sommerblomster på skranken og en stor buket i en gulvvase', NULL, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (11, 'reception', 'efteraar', '/img/seed/erhverv-reception-efteraar.svg', 'En efterårsbuket på skranken og græskar, lyng og en høj buket på gulvet', NULL, '');
INSERT INTO showcase (id, area, season, image_url, caption, package_id, image_alt) VALUES (12, 'reception', 'jul', '/img/seed/erhverv-reception-jul.svg', 'Juletræ med lys og gaver, en julekrans på væggen og en juledekoration på skranken', NULL, '');
CREATE TABLE inquiry_tokens (
    token TEXT PRIMARY KEY,
    inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE
  );
CREATE INDEX idx_inquiries_status ON inquiries(status);
CREATE INDEX idx_inquiry_items_inquiry ON inquiry_items(inquiry_id);
CREATE TRIGGER occasions_keep_primary BEFORE DELETE ON occasions
    BEGIN
      UPDATE packages SET occasion_id = (
        SELECT po.occasion_id FROM package_occasions po JOIN occasions o ON o.id = po.occasion_id
        WHERE po.package_id = packages.id AND po.occasion_id != OLD.id
        ORDER BY o.sort, o.name, o.id LIMIT 1
      ) WHERE occasion_id = OLD.id;
    END;
COMMIT;
