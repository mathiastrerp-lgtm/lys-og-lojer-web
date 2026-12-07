-- Lys og Løjer – database fra version 1 (commit 3268319)
-- Skema og data, præcis som den gamle kode opretter dem på en frisk database.
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
INSERT INTO settings (key, value) VALUES ('frontpage_occasion', 'auto');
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
);
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active) VALUES (1, 'jul', 'Jul', 'Oplyste rensdyr, julemænd i fuld størrelse og lyskæder, der får huset til at stråle hele december.', 'Gør huset til det mest julede på vejen', 'Lej julefigurer, lys og pynt til haven og stuen. Vi leverer, og du afleverer efter jul – ingen opbevaring på loftet.', '/img/seed/jul-hero.svg', '/img/seed/rensdyr.svg', 'Se julepynt', '11-01', '12-31', 1, 1);
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active) VALUES (2, 'halloween', 'Halloween', 'Græskarlygter, skeletter og spøgelser, der giver gåsehud i forhaven.', 'Den mest uhyggelige indkørsel i byen', 'Lej græskarlygter, skeletter og spøgelser til halloween – klar til at stille op.', '/img/seed/halloween-hero.svg', '/img/seed/graeskar.svg', 'Se halloweenpynt', '09-15', '10-31', 2, 1);
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active) VALUES (3, 'paaske', 'Påske', 'Store påskeharer, kæmpe æg og påsketræer, der byder foråret velkommen.', 'Påskeharen er flyttet ind i forhaven', 'Lej påskeharer, kæmpe påskeæg og påsketræer til haven og hjemmet.', '/img/seed/paaske-hero.svg', '/img/seed/paaskeaeg.svg', 'Se påskepynt', '02-15', '04-30', 3, 1);
INSERT INTO occasions (id, slug, name, intro, hero_heading, hero_text, hero_image, card_image, button_label, season_start, season_end, sort, active) VALUES (4, 'fest', 'Fest og bryllup', 'Lyskæder og lysbuer til haven, når der skal holdes fødselsdag, konfirmation eller bryllup.', 'Lys til sommerens fester', 'Lej lyskæder og lysbuer, der gør haven klar til fest – også når solen går ned.', '/img/seed/fest-hero.svg', '/img/seed/lysbuer.svg', 'Se festpynt', '05-01', '09-14', 4, 1);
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
);
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (1, 'oplyst-rensdyr', 'Oplyst rensdyr', 'Et stort rensdyr med 300 varmhvide LED-lys, der lyser haven op hele aftenen.', 'Rensdyret er lavet af en let metalramme med varmhvide LED-lys og står stabilt på plænen med de medfølgende jordspyd. Det tåler regn og frost, og lyset kan styres med den indbyggede timer, så det tænder, når det bliver mørkt.', 'udendoers', 395, 14, 15, 300, 'Højde 150 cm · længde 130 cm · bredde 45 cm', 'Rensdyr med 300 LED-lys
4 jordspyd
10 m forlængerledning til udendørs brug
Timer (6 timer tændt, 18 timer slukket)', 1, 'Kræver en udendørs stikkontakt inden for 10 meter.', 'ingen', 'Tager ca. 10 minutter at stille op.', 4, 1, 1, 0, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (2, 'julemand-180-cm', 'Julemand 180 cm', 'En julemand i fuld størrelse, der byder gæsterne velkommen ved hoveddøren.', 'Julemanden er i vejrbestandigt materiale med en tung fod, så han står fast – også når det blæser. Han kan stå både ude og inde og er et sikkert hit hos børnene.', 'begge', 450, 14, 15, 500, 'Højde 180 cm · bredde 70 cm · dybde 55 cm · vægt ca. 18 kg', 'Julemandsfigur
Vægtfod', 0, '', 'ingen', 'Kræver to personer at bære.', 2, 1, 1, 1, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (3, 'lysende-gaveaesker', 'Lysende gaveæsker (sæt af 3)', 'Tre gaveæsker i forskellige størrelser med indbygget lys – flotte i sneen eller under træet.', 'Gaveæskerne er lavet af hvidt stof på en stålramme med LED-lys indeni, så de gløder i rødt, grønt og blåt. De kan stå på terrassen, i forhaven eller i stuen.', 'begge', 245, 14, 10, 200, 'Højde 50, 38 og 28 cm', '3 gaveæsker
Fælles strømforsyning med 5 m ledning', 1, 'Kræver en stikkontakt – ude eller inde.', 'ingen', '', 5, 1, 1, 2, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (4, 'julekrans-med-lys', 'Julekrans med lys', 'En stor, fyldig krans med batterilys til hoveddøren.', 'Kransen har kunstig gran med kogler og en rød sløjfe. Lyset kører på batterier med timer, så der ikke skal trækkes ledninger.', 'udendoers', 145, 30, 0, 100, 'Diameter 60 cm', 'Krans med 50 LED-lys
Dørophæng
Batterier til hele lejeperioden', 0, '', 'ingen', '', 8, 0, 1, 3, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (5, 'juletrae-med-lys', 'Juletræ med lys, 210 cm', 'Et tæt kunstigt juletræ med lys og pynt – klar til stuen, butikken eller firmafesten.', 'Træet leveres med lys og pynt monteret, så det står færdigt på få minutter. Godt til butikker, kontorer og hjem, hvor der ikke skal drysses nåle.', 'indendoers', 595, 30, 0, 500, 'Højde 210 cm · diameter 120 cm forneden', 'Juletræ i 3 dele
Fod
400 LED-lys
Kugler og stjerne', 1, 'Kræver en almindelig stikkontakt.', 'mulig', 'Vi kan sætte træet op og pynte det mod betaling.', 3, 1, 1, 4, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (6, 'graeskarlygter', 'Græskarlygter (sæt af 5)', 'Fem udskårne græskar med flakkende LED-lys – vejrfaste og genbrugelige.', 'Græskarrene ligner rigtige, men holder hele sæsonen. Det flakkende lys kører på batterier, så de kan stå på trappen, i vindueskarmen eller langs indkørslen.', 'begge', 225, 14, 10, 150, 'Højde 18–35 cm', '5 græskar
Batterier til hele lejeperioden', 0, '', 'ingen', '', 6, 1, 1, 5, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (7, 'skelet-160-cm', 'Skelet 160 cm', 'Et skelet i næsten naturlig størrelse med bevægelige led.', 'Skelettet kan sættes i alle mulige stillinger – siddende på en stol, hængende i et træ eller stående i forhaven med det medfølgende stativ.', 'begge', 195, 14, 10, 200, 'Højde 160 cm', 'Skelet
Stativ med jordspyd', 0, '', 'ingen', '', 3, 1, 1, 6, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (8, 'lysende-spoegelse', 'Lysende spøgelse', 'Et oppusteligt spøgelse på 180 cm med indbygget lys.', 'Spøgelset pustes op af en lille blæser og står klar på et par minutter. Om aftenen lyser det indefra.', 'udendoers', 275, 14, 10, 250, 'Højde 180 cm', 'Oppusteligt spøgelse med blæser
Bardunsnore og pløkke', 1, 'Kræver en udendørs stikkontakt.', 'ingen', '', 2, 0, 1, 7, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (9, 'spindelvaev-saet', 'Spindelvæv og edderkopper', 'Stort spindelvæv med edderkopper til vinduer, hjørner og festlokaler.', 'Sættet gør det let at forvandle en stue eller et festlokale. Spindelvævet hænges op med de medfølgende kroge, der ikke efterlader mærker.', 'indendoers', 95, 14, 0, 0, 'Spindelvæv 2 × 2 m', '2 spindelvæv
6 edderkopper
Kroge', 0, '', 'ingen', '', 10, 0, 1, 8, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (10, 'paaskehare-120-cm', 'Påskehare 120 cm', 'En stor, venlig påskehare, der står fast i forhaven hele påsken.', 'Haren er i vejrbestandigt materiale og står på en tung fod. Den er populær ved børnehaver, butikker og familier, der vil overraske naboerne.', 'udendoers', 325, 14, 10, 300, 'Højde 120 cm · bredde 60 cm', 'Påskehare
Vægtfod', 0, '', 'ingen', '', 2, 1, 1, 9, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (11, 'kaempe-paaskeaeg', 'Kæmpe påskeæg (sæt af 4)', 'Fire håndmalede kæmpeæg i forskellige størrelser til plænen.', 'Æggene er lavet af let, vejrbestandigt materiale og fastgøres med jordspyd, så de ikke blæser væk.', 'udendoers', 275, 14, 10, 200, 'Højde 40–80 cm', '4 påskeæg
Jordspyd', 0, '', 'ingen', '', 3, 1, 1, 10, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (12, 'paasketrae', 'Påsketræ med æg', 'Grene i en stor vase med 30 malede påskeæg – klar til spisebordet eller butikken.', 'Påsketræet er sat op på forhånd, så du bare skal stille det frem. Æggene er af træ og kan flyttes rundt.', 'indendoers', 165, 14, 0, 100, 'Højde 110 cm', 'Grene i vase
30 påskeæg', 0, '', 'ingen', '', 4, 0, 1, 11, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (13, 'lyskaede-20-m', 'Lyskæde 20 m med store pærer', '20 meter lyskæde med 40 varmhvide pærer – perfekt over terrassen eller teltet.', 'Lyskæden er til udendørs brug og kan hænges mellem huset, træer eller stænger. Pærerne er LED og bliver ikke varme.', 'begge', 225, 7, 15, 200, 'Længde 20 m · 40 pærer med 50 cm mellemrum', 'Lyskæde
10 m forlængerledning
Kroge og strips', 1, 'Kræver en stikkontakt.', 'mulig', 'Vi kan hænge lyskæden op mod betaling.', 10, 1, 1, 12, '2026-12-07 20:56:44');
INSERT INTO products (id, slug, name, summary, description, placement, price, included_days, extra_day_price, deposit, dimensions, includes, needs_power, power_note, setup, setup_note, quantity, featured, active, sort, created_at) VALUES (14, 'lysbuer', 'Lysbuer (sæt af 3)', 'Tre lysbuer, der laver en lysende indgang til festen eller brylluppet.', 'Buerne sættes over havegangen eller indgangen til teltet. Det er et af vores mest populære produkter til bryllupper.', 'udendoers', 650, 7, 40, 500, 'Højde 220 cm · bredde 160 cm pr. bue', '3 lysbuer
Jordspyd
Strømforsyning med 15 m ledning', 1, 'Kræver en udendørs stikkontakt inden for 15 meter.', 'kraeves', 'Vi stiller buerne op og henter dem igen. Pris efter adresse.', 2, 1, 1, 13, '2026-12-07 20:56:44');
CREATE TABLE product_occasions (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  occasion_id INTEGER NOT NULL REFERENCES occasions(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, occasion_id)
);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (1, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (2, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (3, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (4, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (5, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (6, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (7, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (8, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (9, 2);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (10, 3);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (11, 3);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (12, 3);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (13, 1);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (13, 4);
INSERT INTO product_occasions (product_id, occasion_id) VALUES (14, 4);
CREATE TABLE product_images (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (1, 1, '/img/seed/rensdyr.svg', 'Oplyst rensdyr i haven foran et hus om aftenen', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (2, 1, '/img/seed/jul-hero.svg', 'Rensdyret sammen med julemand og lys på huset', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (3, 2, '/img/seed/julemand.svg', 'Julemand i fuld størrelse ved siden af en hoveddør', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (4, 3, '/img/seed/gaveaesker.svg', 'Tre lysende gaveæsker i sneen', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (5, 4, '/img/seed/krans.svg', 'Julekrans med lys på en grøn hoveddør', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (6, 5, '/img/seed/juletrae.svg', 'Pyntet juletræ med lys i en stue', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (7, 6, '/img/seed/graeskar.svg', 'Fem græskarlygter på en trappe', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (8, 6, '/img/seed/halloween-hero.svg', 'Græskarlygterne foran et hus til halloween', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (9, 7, '/img/seed/skelet.svg', 'Skelet i forhaven ved siden af en person', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (10, 8, '/img/seed/spoegelse.svg', 'Lysende spøgelse foran et hus', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (11, 9, '/img/seed/spindelvaev.svg', 'Spindelvæv og edderkopper i et vindue', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (12, 10, '/img/seed/paaskehare.svg', 'Påskehare i forhaven ved siden af en person', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (13, 10, '/img/seed/paaske-hero.svg', 'Påskeharen foran et gult hus', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (14, 11, '/img/seed/paaskeaeg.svg', 'Fire kæmpe påskeæg på græsplænen', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (15, 12, '/img/seed/paasketrae.svg', 'Påsketræ med farvede æg i en vase', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (16, 13, '/img/seed/lyskaede.svg', 'Lyskæde med store pærer over en terrasse', 0);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (17, 13, '/img/seed/fest-hero.svg', 'Lyskæder over et festbord i haven', 1);
INSERT INTO product_images (id, product_id, url, alt, sort) VALUES (18, 14, '/img/seed/lysbuer.svg', 'Tre lysbuer over en havegang', 0);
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
);
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort) VALUES (1, 'julehuset', 'Julehuset', 'Alt hvad forhaven skal bruge: rensdyr, julemand, gaveæsker og krans.', 'Vores mest populære julepakke. Du får et komplet udtryk med lys, figurer og krans – og sparer i forhold til at leje tingene hver for sig.', 1095, 30, 30, 1000, '/img/seed/jul-hero.svg', 1, 1, 1, 0);
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort) VALUES (2, 'uhyggelig-indkoersel', 'Uhyggelig indkørsel', 'Græskarlygter, skelet og spøgelse til den perfekte halloweenaften.', 'Pakken giver en komplet halloweenforhave, der er klar til slik eller ballade.', 595, 14, 20, 500, '/img/seed/halloween-hero.svg', 2, 1, 1, 1);
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort) VALUES (3, 'paaskehaven', 'Påskehaven', 'Påskehare og kæmpe påskeæg til forhaven.', 'En glad påskehave til familier, børnehaver og butikker.', 525, 14, 15, 450, '/img/seed/paaske-hero.svg', 3, 1, 1, 2);
INSERT INTO packages (id, slug, name, summary, description, price, included_days, extra_day_price, deposit, image_url, occasion_id, featured, active, sort) VALUES (4, 'havefesten', 'Havefesten', 'To lyskæder og tre lysbuer til fødselsdag, konfirmation eller bryllup.', 'Lys over bordet og en lysende indgang. Vi sætter buerne op, så du kan koncentrere dig om gæsterne.', 995, 7, 60, 800, '/img/seed/fest-hero.svg', 4, 0, 1, 3);
CREATE TABLE package_items (
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (package_id, product_id)
);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (1, 1, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (1, 2, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (1, 3, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (1, 4, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (2, 6, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (2, 7, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (2, 8, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (3, 10, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (3, 11, 1);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (4, 13, 2);
INSERT INTO package_items (package_id, product_id, quantity) VALUES (4, 14, 1);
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
);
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
);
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
CREATE INDEX idx_inquiries_status ON inquiries(status);
CREATE INDEX idx_inquiry_items_inquiry ON inquiry_items(inquiry_id);
COMMIT;
