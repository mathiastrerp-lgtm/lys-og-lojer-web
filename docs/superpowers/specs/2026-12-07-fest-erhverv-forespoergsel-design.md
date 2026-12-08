# Design: Fest, erhverv, søgning og »Min forespørgsel« (version 3)

Dato: 2026-12-07 · Kilder: `docs/kilder/Prompt-Lys-og-Loejer.txt` (byggeprompten) og `docs/kilder/LEGO-analyse-uddrag.md`.
Status: godkendt til bygning (»behold browserens datovælger og byg videre«). Beskrivelsen er gennemgået af tre uafhængige læsere; deres fund er indarbejdet.

## 1. Formål

Lys og Løjer er et lokalt firma i Roskilde, der udlejer dekorationer, styler private fester og tilbyder sæsonudsmykning til virksomheder. Siden skal hjælpe kunden med at finde en løsning og sende en **kvalificeret forespørgsel**. Teamet kontrollerer dato, lager og bemanding, før det afgiver tilbud og bekræfter en booking. **Siden afgør derfor aldrig selv, om noget kan bookes** – den samler oplysninger og viser, hvad der kræver et tilbud.

Kunden kan starte tre steder (princippet fra LEGOs gavefinder): med en **anledning** (pakkefinder), et **budget** (budgetvalg og filtre) eller en **bestemt vare** (søgning).

Tre forløb skal virke fra start til slut:

1. En familie forespørger på festpakken til otte borde med tilvalget »To ekstra borddekorationer« (ti borde).
2. En café beder om forslag til en sæsonaftale med fire årlige skift.
3. En kunde søger »fotobaggrund«, åbner den direkte fra søgeforslaget og forespørger kun på den.

Desuden: en søgning uden resultater, en ugyldig dato og en fejl ved afsendelse skal håndteres pænt på dansk.

### Mål, ikke-mål og det, der ville være en fiasko

- **Mål:** det ovenstående; alt på dansk; brugbart på mobil og med tastatur; alt indhold (billeder, pakker, sæson, priser, serviceområde, guides) kan rettes i `/admin`.
- **Ikke-mål:** onlinebetaling, kundelogin, loyalitetsprogram, kundeudtalelser (vi har ingen ægte), flere sprog, en specialbygget kalender (browserens egen datovælger bruges).
- **Fiasko:** opdigtede kontaktoplysninger, åbningstider, udtalelser eller påstande (»mest populære«, svartider); beløb, der fremstår endelige, før de er godkendt; en kunde, der tror, bookingen er bekræftet, når den kun er sendt; valg, der forsvinder ved fejl; en kunde, der ikke kan sende sin forespørgsel, fordi siden mener, noget er optaget.

### Tilgange

1. **Byg videre på den eksisterende Express/EJS/SQLite-side (valgt).** Den har allerede opsætninger, tilvalg, ledighedsberegning, forespørgsler, mails og admin.
2. Start forfra med et nyt framework – kasserer fungerende logik uden gevinst.
3. Flyt til en hjemmesidebygger/Shopify – et forløb med »kræver tilbud« og sæsonaftaler passer dårligt til en kurv med betaling.

Teknik uændret: Node ≥ 22.13, Express 5, EJS, `node:sqlite`, cookie-session, ingen build-step, **ingen nye afhængigheder**. CSP er `default-src 'self'` – ingen inline scripts eller styles i nye skabeloner ud over det, der findes i dag, og ingen eksterne ressourcer. Al tekst og alle kodekommentarer skrives på dansk. Tiltale: »du«; »I« kun, når forespørgslen udelukkende er et forslag til virksomhed, og på `/erhverv`. Citationstegn »…«. Beløb formateres med `kr()`.

## 2. Udtryk

Creme og sand som baggrund, dyb grøn til primære knapper, mørk tekst. Sæsonfarverne kommer fra billederne – brugerfladen er den samme hele året. Skrifttyperne (Fraunces til overskrifter, Nunito til tekst) beholdes.

| Token | Værdi | Brug |
|---|---|---|
| `--cream` | `#fbf6ee` | sidebaggrund |
| `--sand` | `#f3eadb` | skiftende sektioner (erstatter hvid `section-alt`) |
| `--paper` | `#ffffff` | kort og paneler |
| `--line` | `#e6dccb` | streger og rammer |
| `--ink` | `#1f2a25` | tekst og fokusring på lyse flader |
| `--ink-soft` | `#46524b` | sekundær tekst |
| `--muted` | `#5c675f` | hjælpetekst (mindst 4,5:1 på creme, sand, hvid og grøn-blød) |
| `--green` | `#1f5a41` | primære knapper, links, aktive valg |
| `--green-dark` | `#164330` | hover, sidefod |
| `--green-soft` | `#e4efe8` | positive beskeder, valgte chips |
| `--gold` | `#f4b63f` | små mærker (»Eksempelpris«, »Inspiration«) og fokusring på mørke flader |
| `--gold-soft` | `#fff1cf` | notitser |
| `--danger` / `--danger-soft` | `#b3261e` / `#fdecea` | fejl |

- De gamle `--night*`- og `--berry*`-farver udgår helt (også i mails, favicon, logo og `theme-color`).
- Header: lys (`--paper`) med mørk tekst og en tynd sandfarvet streg. Sidefod: `--green-dark` med creme tekst.
- `.btn-primary` = grøn. `.btn-gold` udgår. `.btn-light` (på billeder) og `.btn-ghost` (mørk ramme) beholdes.
- Mobil først. Trykflader mindst 44 px. Fokusring: 3 px `--ink` på lyse flader, `--gold` på grønne/mørke flader og på billeder (mindst 3:1). Tekstkontrast mindst 4,5:1 på alle baggrunde, teksten faktisk står på.
- **Billeder mærkes som inspiration, når de ikke er egne fotos:** `isInspiration(url)` er sand, når adressen begynder med `/img/seed/` (tegnede pladsholdere), eller når adressen står i tabellen `inspiration_images` (sættes med et flueben ved upload i admin: »Mærk som inspiration (ikke vores eget foto af opsætningen)«). Sådanne billeder får et lille mærke »Inspiration« med skjult tekst »Billedet er en illustration og viser et eksempel på opsætningen« – på kort, i gallerier, på forsiden, i guides og i erhvervsgalleriet.
- **Billedbeskrivelser:** alle indholdsbilleder har en dansk `alt`-tekst (pakker: `image_alt`; produktbilleder: `alt`; guides: `image_alt`; forsiden: `hero_image_alt`; galleri: »<område> om <sæson>: <billedtekst>«). Rent dekorative gentagelser har `alt=""`.
- **Datofelter** er browserens egne `<input type="date">` (besluttet af ejeren). Ved feltet vises den valgte dato skrevet ud på dansk (fx »lørdag den 8. maj 2027«). Alle formularer har `novalidate`, så fejl altid kommer fra serveren på dansk ved det enkelte felt.

## 3. Datamodel (migration i `src/db.js`, alt bagudkompatibelt)

Nye kolonner tilføjes med `addColumn` i `migrate()` (efter at den tabel, de hører til, findes). Nye tabeller med `CREATE TABLE IF NOT EXISTS`. `SCHEMA` må ikke nævne nye kolonner på gamle tabeller (det kører før `migrate()`).

### 3.1 Grupper og anledninger

Kataloget samles i fem **grupper** (fast liste `GROUPS` i `src/catalog.js`; rækkefølgen gælder overalt):

| slug | navn |
|---|---|
| `bryllup` | Bryllup |
| `fest` | Fest og fejring |
| `hoejtider` | Højtider |
| `erhverv` | Erhverv |
| `have` | Have og sommer |

`occasions` får `group_slug TEXT NOT NULL DEFAULT ''`. Anledninger efter seed v3 (samme værdier ved ny installation og opgradering):

| slug | navn | gruppe | sort | sæson (forsidens sæsonplads) |
|---|---|---|---|---|
| `jul` | Jul | hoejtider | 1 | 11-01 – 12-31 |
| `halloween` | Halloween | hoejtider | 2 | 09-15 – 10-31 |
| `paaske` | Påske | hoejtider | 3 | 02-15 – 04-30 |
| `fest` | Fødselsdag og fest | fest | 4 | – |
| `bryllup` | Bryllup | bryllup | 5 | – |
| `konfirmation` | Konfirmation | fest | 6 | – |
| `sommer` | Have og sommer | have | 7 | 05-01 – 09-14 |
| `erhverv` | Erhverv | erhverv | 8 | – |

Opgradering af den gamle `fest` (»Fest og bryllup«):
- Navnet ændres kun, hvis det stadig er »Fest og bryllup«. `intro` ændres kun, hvis den er uændret (ny: »Bordpynt, velkomstskilt og fotobaggrund til fødselsdagen og festen.«).
- Sæsonen fjernes kun, hvis den stadig er præcis 05-01 – 09-14. Kun i så fald får den nye `sommer` sæsonen 05-01 – 09-14; ellers oprettes `sommer` uden sæson.
- `sommer` oprettes altid fra seed-konstanterne (billede `fest-hero`, »Lys til sommerens fester« osv.) – aldrig ved at kopiere rækken (så uploadede billeder ikke deles).
- Er forsiden låst til `fest` (`frontpage_occasion` = dens id), og blev sæsonen flyttet, flyttes låsen til `sommer`.
- `group_slug` sættes efter slug, hvor den er tom. Anledninger oprettet i admin beholder tom gruppe, til de får én.

Pakker får mange-til-mange som produkterne: ny tabel `package_occasions(package_id, occasion_id, PRIMARY KEY(package_id, occasion_id))` med `ON DELETE CASCADE` på begge. `packages.occasion_id` beholdes som **primær** anledning (brødkrummer, sæson, forsidens valg) og skal altid også stå i `package_occasions`: admin sørger for det ved gem, opgraderingen udfylder tabellen for alle eksisterende pakker, og når en primær anledning slettes, bliver pakkens første tilbageværende anledning primær.

Et produkt/en pakke hører til en gruppe, hvis mindst én af dens anledninger gør. Sådan kan samme vare optræde flere steder.

### 3.2 Produkter og pakker

- `products.keywords`, `packages.keywords` (`TEXT NOT NULL DEFAULT ''`) – søgeord adskilt med komma.
- `packages.tables INTEGER NOT NULL DEFAULT 0` – antal borde, opsætningen pynter (0 = ikke bordbaseret).
- `packages.image_alt TEXT NOT NULL DEFAULT ''`.
- `package_addons` får `quantity INTEGER NOT NULL DEFAULT 1` (stk. af produktet pr. valg), `adds_tables INTEGER NOT NULL DEFAULT 0` (ekstra borde pr. valg) og `max_count INTEGER NOT NULL DEFAULT 1` (1 = afkrydsning, >1 = antal-vælger). I koden hedder de `a.unitQty`, `a.addsTables`, `a.maxCount` (kolonnen `quantity` må ikke overskrive produktets lagerantal – brug alias i SQL). Admin gemmer alle tre felter, hver gang en opsætning gemmes.
- **»Efter aftale«** (regler samlet i `src/catalog.js`):
  - `hasPrice(item)` = `item.price > 0`. `price = 0` vises som »Pris efter aftale«, og linjen kræver tilbud.
  - `included_days = 0` vises som »Lejeperiode efter aftale«.
  - `priceFor(item, days)` returnerer `item.price`, når `price` er 0 eller `included_days` er 0 (ingen ekstra dage).
  - Admin tillader 0 i begge felter (`min: 0`, tomt felt = 0 for nye).
  - »Spar X kr.« vises kun, når pakken og alle dele har en pris, **og** priserne er godkendt (se 3.6).
- Tabel `inspiration_images(url TEXT PRIMARY KEY)` (se 2).

### 3.3 Guides og erhvervsgalleri

```sql
CREATE TABLE IF NOT EXISTS guides (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', image_alt TEXT NOT NULL DEFAULT '',
  steps TEXT NOT NULL DEFAULT '',            -- trin adskilt af en tom linje; første linje i hvert trin er trinets overskrift
  package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS showcase (       -- samme sted i fire sæsoner (erhvervssiden)
  id INTEGER PRIMARY KEY, area TEXT NOT NULL, season TEXT NOT NULL,
  image_url TEXT NOT NULL DEFAULT '', caption TEXT NOT NULL DEFAULT '',
  package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
  UNIQUE(area, season)
);
```

Faste lister i `src/catalog.js`: `AREAS = { indgang: 'Caféindgang', vindue: 'Butiksvindue', reception: 'Reception' }`, `SEASONS = { foraar: 'Forår', sommer: 'Sommer', efteraar: 'Efterår', jul: 'Jul' }`, `PLACES = { cafe: 'Café eller restaurant', butik: 'Butik', reception: 'Kontor eller reception', andet: 'Andet' }`. `currentSeason(dato)`: forår 03-01–05-31, sommer 06-01–08-31, efterår 09-01–11-14, jul 11-15–02-29.

### 3.4 Forespørgsler

`inquiries` får: `company TEXT NOT NULL DEFAULT ''`, `wants_takedown INTEGER NOT NULL DEFAULT 0`, `takedown_price INTEGER`, `guests INTEGER`, `tables INTEGER`, `when_text TEXT NOT NULL DEFAULT ''`, `context TEXT NOT NULL DEFAULT ''` (fx »Fra pakkefinderen: Konfirmation · Indendørs«), `customer_mail_sent INTEGER NOT NULL DEFAULT 0`, `shop_mail_sent INTEGER NOT NULL DEFAULT 0`.
`inquiry_items` får: `note TEXT NOT NULL DEFAULT ''`, `needs_quote INTEGER NOT NULL DEFAULT 0`.

- **Uden kendt dato:** `start_date = ''`, `end_date = ''`, `days = 0`, kundens tekst i `when_text`. Sådan en forespørgsel reserverer intet.
- **Forslag til virksomhed** gemmes som en linje: `kind = 'agreement'`, `ref_id = 0`, `quantity = 1`, `unit_price = 0`, `line_price = 0`, `deposit = 0`, `components = '[]'`, `needs_quote = 1`, samt `name` og `note` (se 8.3).
- **Linjer uden pris** (`!hasPrice` i kataloget) gemmes med `needs_quote = 1` og pris 0. `needs_quote` afgøres af katalogprisen, ikke af den beregnede periodepris.
- `fulfilment` kan være `afhentning`, `levering` eller `aftale` (kun forslag til virksomhed; vises overalt som »Levering og opsætning indgår i forslaget«).
- `postcode` gemmes altid. `address` og `city` gemmes, når de er udfyldt.
- Referencen `LL-ÅÅÅÅ-NNNN` bruger startdatoens år, eller årstallet fra `today()`, når datoen er ukendt. Den ændres aldrig bagefter.
- **Status:** `modtaget` (Modtaget) → `tilbud` (Tilbud sendt) → `bekraeftet` (Bekræftet) → `afsluttet` (Afsluttet); `annulleret` (Annulleret). Kun `bekraeftet` og `afsluttet` reserverer lager (som i dag).
- **Robusthed over for tomme datoer:** `peakReserved`/`findConflicts`/`conflictsFor` returnerer tomt resultat, når en dato mangler, og ser bort fra rækker med `start_date = ''`. `changeStatus` afviser `bekraeftet` med en dansk fejl, når datoerne mangler, og mindst én linje har komponenter. Lister sorterer `ORDER BY start_date = '', start_date, id`.

### 3.5 Mail og testtilstand (`src/mail.js`)

- Afsender = `MAIL_FROM` eller `Firmanavn <settings.email>`. Modtager af teamets besked = `NOTIFY_EMAIL` eller `settings.email`. Mangler en af dem, springes den pågældende mail over.
- `mailer.status()` → `{ testMode, missing: [...] }`. **Testtilstand** er slået til, når der mangler en mailserver (`SMTP_HOST`), en afsender eller en modtager. Et transportlag givet til `createApp({ transport })` regnes som en rigtig mailserver; `createApp({ testMode: true|false })` kan tvinge værdien (til tests).
- Uden mailserver gemmes mails fortsat som `.eml` i `DATA_DIR/outbox`, men de tæller som **ikke sendt**.
- `inquiryReceived()` returnerer `{ customer, shop }` (sand, når mailen faktisk blev afleveret til en rigtig mailserver). Skabeloner renderes inde i `try`, så en fejl i en mail aldrig giver kunden en fejlside.
- `.env.example`: `MAIL_FROM` og `NOTIFY_EMAIL` uden opdigtede adresser.

### 3.6 Indstillinger (tabellen `settings`, standardværdier i `src/mail.js`)

| nøgle | standard | bemærkning |
|---|---|---|
| `frontpage_heading` | `Lej dekorationer til fest og erhverv i Roskilde` | ny standard |
| `tagline` | `Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.` | ny standard |
| `hero_image`, `hero_image_alt` | `/img/seed/forside-hero.svg`, `Langbord i en have om aftenen med lyskæder, borddekorationer og en blomsterbue` | forsidens ene store billede |
| `email`, `phone`, `opening_hours` | tom | **kun bekræftede oplysninger** – vises kun, når de er udfyldt |
| `response_time` | tom | fx »inden for én hverdag« – vises kun, når den er udfyldt |
| `address`, `pickup_address` | `Roskilde` | |
| `service_area` | `Roskilde og nærmeste omegn` | vises ved levering og på Praktisk info |
| `prices_approved` | `0` | `0` → prismærket er »Eksempelpris inkl. moms«; `1` → »inkl. moms« |
| `agreement_price`, `agreement_areas`, `agreement_shifts` | `1795`, `2`, `4` | sæsonaftalens regneeksempel pr. måned |
| `about_text`, `date_change_note`, `return_note` | se 10 | |
| `delivery_note` | `Levering kræver et tilbud. Prisen afhænger af adressen.` | ny standard |
| `setup_note` | `Opsætning og nedtagning kræver et tilbud. Prisen afhænger af omfanget.` | ny standard |
| `deposit_note`, `payment_note`, `cvr`, `min_lead_days`, `max_days` | uændret (payment_note omskrives, så den taler om »tilbud« i stedet for »bekræftet lejen«) | |

**Prismærket** (`priceNote(settings)`) står ved **alle** beløb fra kataloget: kort, pakke- og produktsider, søgeresultater og søgeforslag, pakkefinder, sammenligning, erhvervssiden, »Min forespørgsel«, kvittering og kvitteringsmail (én linje pr. prisblok er nok: »Alle beløb er eksempelpriser inkl. moms«). Det gælder også depositum og pris pr. ekstra dag. Beløb, teamet selv skriver i et tilbud eller en bekræftelse, mærkes ikke.

Opgradering af gemte indstillinger: en gemt værdi ændres kun, hvis den stadig er lig den gamle standard (overskrift, tagline, `delivery_note`, `setup_note`, `payment_note`). **Undtagelse:** en gemt telefon »12 34 56 78«, en gemt mail »hej@lysogloejer.dk« og de gamle opdigtede åbningstider slettes (de var pladsholdere). Alle andre gemte kontaktoplysninger røres ikke. Admin-formularen må ikke længere gemme standardværdien, når et felt er tomt.

## 4. Demo-indhold (seed v3)

`upgradeSeed` omskrives til nummererede trin i én transaktion: `v = Number(seed_version || 1)`; `if (v < 2) tilV2(); if (v < 3) tilV3();` og derefter `seed_version = '3'`. En ny installation kører de samme »sørg for«-funktioner. Rækkefølge i `tilV3`: (1) manglende anledninger og `group_slug`; (2) manglende produkter, derefter `INSERT OR IGNORE` af anledningskoblinger for alle seed-produkter og søgeord, hvor feltet er tomt; (3) manglende pakker med indhold og tilvalg, derefter udfyldning af `package_occasions` for **alle** pakker, flytning af primær anledning hvor den stadig er den gamle standard, og sekundære koblinger; (4) indstillinger (3.6); (5) guides og galleri med `INSERT OR IGNORE`. Seed-hjælperne kaster en fejl ved et ukendt slug i stedet for at springe over. Navne, priser og tekster, der er rettet i admin, overskrives aldrig. Påstande, vi ikke kan stå inde for, fjernes fra standardteksterne (og ved opgradering, hvis teksten er uændret): »Vores mest populære juleopsætning.« og »Det er et af vores mest populære produkter til bryllupper.«

**Beløb:** Virksomhedsplanen giver fire beløb: lille festpakke 995 kr., fotobaggrund 895 kr., bryllupspakke 2.495 kr. (velkomstområde, bue og op til ti mindre borddekorationer ved selvafhentning) og sæsonaftale 1.795 kr. pr. måned. Alle øvrige beløb herunder er eksempler, vi har sat for at kunne vise merpris, sammenligning og budget – de mærkes »Eksempelpris inkl. moms« og skal gennemgås af ejeren. Planen nævner ikke lejeperioder eller depositum for de nye varer, så de får **»Lejeperiode efter aftale«** (`included_days = 0`, `extra_day_price = 0`) og intet depositum (`deposit = 0`).

### 4.1 Nye produkter (alle: dage 0, ekstra dag 0, depositum 0)

| slug | navn | pris | lager | placering / vejr | strøm | opsætning | anledninger |
|---|---|---|---|---|---|---|---|
| `borddekoration` | Borddekoration til ét bord | 110 | 30 | begge / skal stå i ly | nej | ingen | konfirmation, bryllup, fest |
| `velkomstskilt` | Velkomstskilt på staffeli | 295 | 4 | begge / skal stå i ly | nej | ingen | konfirmation, bryllup, fest |
| `fotobaggrund` | Fotobaggrund med blomster og lys | 895 | 2 | indendørs | nej (batterilys) | mulig | konfirmation, bryllup, fest |
| `bryllupsbue` | Bryllupsbue med blomster | 1.195 | 1 | begge / tåler regn | nej | mulig | bryllup, konfirmation |
| `styling-af-festen` | Styling af festlokalet | 0 (Pris efter aftale) | 5 | begge / – | nej | ingen | bryllup, konfirmation, fest |
| `plantekummer-foraar` | Plantekummer med forårsblomster (sæt af 2) | 395 | 4 | udendørs / tåler regn | nej | ingen | erhverv |
| `doerkrans-foraar` | Forårskrans til døren | 145 | 6 | udendørs / tåler regn | nej | ingen | erhverv, paaske |
| `plantekummer-sommer` | Plantekummer med sommerblomster (sæt af 2) | 395 | 4 | udendørs / tåler regn | nej | ingen | erhverv, sommer |
| `blomsterguirlande` | Blomsterguirlande til dør eller vindue, 3 m | 225 | 4 | begge / tåler regn | nej | mulig | erhverv, sommer, bryllup |
| `plantekummer-efteraar` | Plantekummer med lyng og græskar (sæt af 2) | 395 | 4 | udendørs / tåler regn | nej | ingen | erhverv, halloween |
| `doerkrans-efteraar` | Efterårskrans til døren | 145 | 6 | udendørs / tåler regn | nej | ingen | erhverv, halloween |
| `grantraeer-i-krukker` | Grantræer med lys i krukker (sæt af 2) | 445 | 4 | udendørs / tåler regn | nej (batterilys) | ingen | erhverv, jul |

Detaljer:
- `borddekoration`: lanterne med LED-lys, vase med kunstige blomster, bordløber 2 m. Mål »Højde 28 cm · fylder ca. 40 × 25 cm på bordet«. Søgeord: bordpynt, borddekorationer, bordopsats, pynt til bordet, konfirmationspynt.
- `velkomstskilt`: søgeord skilt, staffeli, velkommen, bordplan, velkomstområde. Mål »Højde 150 cm · bredde 60 cm«.
- `fotobaggrund`: mål »Bredde 220 cm · højde 220 cm · dybde 60 cm«; `clearance`: »Kræver 2,5 m fri væg og 2,4 m til loftet«. Fremhævet. Søgeord: fotovæg, backdrop, baggrund til billeder, photobooth, fotohjørne, selfievæg.
- `bryllupsbue`: mål »Bredde 180 cm · højde 230 cm · dybde 50 cm«; `clearance`: »Fri passage 150 cm i bredden og 215 cm i højden«. To billeder: `bryllupsbue` (ved indgangen til et festlokale, person som skala) og `bryllupsbue-have`. Søgeord: blomsterbue, vielsesbue, bue til indgang, portal, ceremonibue, lysbue.
- `styling-af-festen`: »Vi pynter lokalet før festen og tager pynten ned igen. Fortæl os om stedet og antallet af gæster, så sender vi et tilbud.« Billede `festpakke-fotobaggrund`. Søgeord: styling, pyntning, borddækning, hjælp til pynt, dekoratør. Viser både »Pris efter aftale« og »Lejeperiode efter aftale«.
- Billeder: ét pr. produkt med samme navn som slug (se 4.5), alle med dansk `alt`.

Eksisterende produkter får flere anledninger: `bordlys-led` → + konfirmation, bryllup, sommer; `lyskaede-20-m` → + bryllup, sommer; `lysbuer` → + bryllup, sommer (søgeord: lysbue, lysbuer, bue); `julemand-180-cm`, `julekrans-med-lys`, `lysende-gaveaesker`, `juletrae-med-lys` → + erhverv. Alle eksisterende produkter får et par oplagte søgeord (kun hvor feltet er tomt).

### 4.2 Nye pakker (alle: dage 0, ekstra dag 0, depositum 0)

| sort | slug | navn | indhold | pris | borde | anledninger (primær først) | billede |
|---|---|---|---|---|---|---|---|
| 0 | `bryllupspakke` | Bryllupspakke med bue og velkomstområde | 1 × bryllupsbue, 1 × velkomstskilt, 1 × bordlys-led (velkomstområdet), 10 × borddekoration | 2.495 | 10 | bryllup | `bryllupspakke` |
| 1 | `lille-festpakke` | Lille festpakke til otte borde | 8 × borddekoration, 1 × velkomstskilt | 995 | 8 | konfirmation, fest | `konfirmation-borde` |
| 2 | `festpakke-fotobaggrund` | Festpakke med fotobaggrund | 8 × borddekoration, 1 × velkomstskilt, 1 × fotobaggrund | 1.795 | 8 | fest, konfirmation | `festpakke-fotobaggrund` |
| 3 | `cafe-indgang-foraar` | Caféens indgang – forår | plantekummer-foraar, doerkrans-foraar | 475 | 0 | erhverv | `erhverv-indgang-foraar` |
| 4 | `cafe-indgang-sommer` | Caféens indgang – sommer | plantekummer-sommer, blomsterguirlande | 545 | 0 | erhverv, sommer | `erhverv-indgang-sommer` |
| 5 | `cafe-indgang-efteraar` | Caféens indgang – efterår | plantekummer-efteraar, doerkrans-efteraar, graeskarlygter | 675 | 0 | erhverv, halloween | `erhverv-indgang-efteraar` |
| 6 | `cafe-indgang-jul` | Caféens indgang – jul | grantraeer-i-krukker, julekrans-med-lys, lysende-gaveaesker | 745 | 0 | erhverv, jul | `erhverv-indgang-jul` |

De gamle pakker får sort 10 og opefter ved ny installation; ved opgradering får de nye negative sort-værdier (−7 … −1), så de kommer før de gamle. De tre første er `featured`; `cafe-indgang-*` er ikke.

- `lille-festpakke`: situation »Til konfirmation, fødselsdag og andre fester med op til otte borde«. »Ikke med: Borde, stole, duge og service på billedet.« Søgeord: konfirmationspakke, pynt til konfirmation, pynt til otte borde, pynt til 8 borde, bordpynt, konfirmationsfest. **Tilvalg:** borddekoration med teksten »To ekstra borddekorationer« (`quantity 2`, `adds_tables 2`, `max_count 4`), lyskaede-20-m (»Tilføj lyskæde over bordene«). (Fotobaggrund er ikke et tilvalg her – i stedet linkes til Festpakke med fotobaggrund, som er billigere end summen.)
- `festpakke-fotobaggrund`: tilvalg borddekoration »To ekstra borddekorationer« (2/2/4) og lyskaede-20-m.
- `bryllupspakke`: situation »Til bryllupper med op til ti borde – ved selvafhentning«. Tilvalg borddekoration »To ekstra borddekorationer« (2/2/5), fotobaggrund (»Tilføj fotobaggrund«), lysbuer (»Tilføj lysbuer langs stien«).
- `cafe-indgang-jul`: tilvalg juletrae-med-lys (»Tilføj juletræ med lys indenfor«).
- Alle pakker får `image_alt`, plads/strøm/opsætningstid i korte, nøgterne vendinger.
- Eksisterende pakker: `havefesten` → bryllup (primær), sommer. `sommerfest-lille-have` → sommer (primær), fest. `firmaets-indgang` → erhverv (primær), jul. Den primære anledning flyttes kun ved opgradering, hvis den stadig er den gamle standard (`fest`, `fest`, `jul`).

### 4.3 Erhvervsgalleri (`showcase`), 12 rækker

`area` × `season` med billedet `/img/seed/erhverv-<area>-<season>.svg` og en kort billedtekst (fx »Plantekummer med påskeliljer og en krans på døren«). Rækkerne for `indgang` peger på den tilsvarende `cafe-indgang-*`-pakke; `vindue` og `reception` har ingen pakke (løses med forslag og tilbud).

### 4.4 Guides (3 stk.)

1. `otte-konfirmationsborde` – »Sådan pynter du otte konfirmationsborde« → pakken `lille-festpakke`. Billede `konfirmation-borde`. 4–5 korte trin (én dekoration midt på hvert bord, tænd lanternerne, velkomstskiltet ved indgangen, har du ti borde: vælg »To ekstra borddekorationer«).
2. `cafeindgang-fire-saesoner` – »Sådan får caféens indgang fire udtryk på et år« → pakken `cafe-indgang-foraar` og et link til `/erhverv#forslag`. Billede `erhverv-indgang-foraar`.
3. `placer-fotobaggrunden` – »Sådan placerer du en fotobaggrund« → produktet `fotobaggrund`. Billede `fotobaggrund`.

### 4.5 Illustrationer (pladsholdere i `public/img/seed/`, 1200 × 900)

Fest: `forside-hero`, `borddekoration`, `velkomstskilt`, `fotobaggrund`, `bryllupsbue`, `bryllupsbue-have`, `konfirmation-borde` (otte dækkede borde, der kan tælles), `festpakke-fotobaggrund`, `bryllupspakke`.
Erhverv: `erhverv-<indgang|vindue|reception>-<foraar|sommer|efteraar|jul>` (12 stk. – samme sted, samme vinkel, kun pynt, lys og årstid skifter) samt `plantekummer-foraar`, `plantekummer-sommer`, `plantekummer-efteraar`, `doerkrans-foraar`, `doerkrans-efteraar`, `blomsterguirlande`, `grantraeer-i-krukker`.
Modulerne ligger i `scripts/illustrations/fest.js` og `scripts/illustrations/erhverv.js`.

**Ærligt forbehold:** Byggeprompten beder om store, realistiske billeder. Dem har vi ikke. Tegningerne er pladsholdere, mærket »Inspiration«, indtil ejeren uploader egne fotos i admin (se 14).

## 5. Navigation, forside og sidefod

### 5.1 Header (alle sider)

Logo · **Pakker** (`/opsaetninger`) · **Lej enkeltvis** (`/pynt`) · **Erhverv** (`/erhverv`) · **Inspiration** (`/inspiration`) · **Praktisk info** (`/praktisk-info`) · søgning · **Min forespørgsel** (med antal).

- Søgning: `<form role="search" method="get" action="/soeg">` med feltet `q` (synlig eller skjult etiket »Søg«, pladsholder »Søg, fx fotobaggrund«). På mobil ligger søgefeltet synligt i sin egen række under logo-rækken (ikke gemt i menuen).
- Antallet ved »Min forespørgsel« = summen af linjernes antal + 1 for et forslag til virksomhed.

### 5.2 Forside (`/`)

1. **Hero (hele året):** `settings.hero_image` (ét stærkt billede, mærket »Inspiration« når det er en illustration), `<h1>` = `settings.frontpage_heading`, `settings.tagline`, to knapper: **»Find pynt til min fest«** → `/fest` (primær) og **»Se løsninger til erhverv«** → `/erhverv`, og et tredje, mindre link **»Lej enkeltvis«** → `/pynt`. Derunder et søgefelt: »Ved du, hvad du skal bruge? Søg, fx fotobaggrund«.
2. **Tre opsætninger – til bryllup, fest og erhverv:** én pakke fra hver af grupperne `bryllup`, `fest`, `erhverv`. Valg pr. gruppe: pakker med **primær** anledning i gruppen, `featured` først, derefter `sort`; samme pakke vises aldrig to gange. Undtagelse for `erhverv`: findes der en galleripakke for `indgang` i den aktuelle sæson (`currentSeason`), vises den. Med seed v3: Bryllupspakke, Lille festpakke til otte borde og Caféens indgang i sæsonens udgave. Overskrift »Start med en færdig opsætning«, link »Se alle pakker«.
3. **Find efter budget:** tre valg (Op til 1.000 kr. · 1.000–2.500 kr. · Over 2.500 kr.) → `/opsaetninger?budget=…`. Et valg uden pakker vises ikke.
4. **Sæsonens plads:** et afgrænset bånd »Lige nu: Jul« med sæsonens billede, `hero_heading`, `hero_text`, knap (`button_label` → `/pynt?anledning=<slug>`) og op til fire fremhævede produkter/pakker for sæsonen. Styres som i dag (`frontpage_occasion`: automatisk efter dato eller låst i admin). Sæsonen overtager ikke resten af siden.
5. **Find efter gruppe:** fem fliser (Bryllup, Fest og fejring, Højtider, Erhverv, Have og sommer) → `/opsaetninger?gruppe=<slug>`; Erhverv → `/erhverv`.
6. **Inspiration:** op til tre guides.
7. **Sådan foregår det:** 1) Find en løsning, 2) Send en forespørgsel, 3) Vi tjekker dato, lager og bemanding og sender et tilbud – først når du har sagt ja, er der en aftale. Link til Praktisk info.

### 5.3 Sidefod

Tre kolonner: (1) logo + tagline; (2) »Find pynt«: de fem grupper + Inspiration; (3) »Praktisk«: **Om os** (`/om-os`), **Kontakt** (`/kontakt`), **Levering** (`/praktisk-info#levering`), **Afhentning** (`#afhentning`), **Returnering** (`#returnering`), **Ændring af dato** (`#aendring-af-dato`). Telefon og mail vises kun, hvis de er udfyldt; ellers »Skriv til os« → `/kontakt`. CVR kun hvis udfyldt.

### 5.4 Adresser

| Side | Adresse |
|---|---|
| Forside | `/` |
| Pakker (liste, filtre) | `/opsaetninger` (`/pakker` → 301 hertil; `/pyntpakker…` som i dag) |
| Sammenlign pakker | `/opsaetninger/sammenlign?p=<slug>&p=<slug>` |
| Pakke | `/opsaetninger/<slug>` |
| Lej enkeltvis (liste, filtre) | `/pynt` |
| Produkt | `/pynt/<slug>` |
| Pakkefinder | `/fest` |
| Erhverv | `/erhverv` |
| Inspiration / guide | `/inspiration`, `/inspiration/<slug>` |
| Praktisk info | `/praktisk-info` (`/saadan-fungerer-det` → 301 hertil) |
| Om os, Kontakt | `/om-os`, `/kontakt` |
| Søgning | `/soeg?q=…`, forslag: `/soeg/forslag?q=…` (JSON) |
| Min forespørgsel | `/forespoergsel`, `/forespoergsel/oversigt`, `/forespoergsel/tak` |

Hver side har en dansk `<title>`, én `<h1>`, en metabeskrivelse og mindst ét link videre.

## 6. Find og vælg

### 6.1 Filtre på `/pynt` og `/opsaetninger`

Alle filtre er almindelige links/GET-parametre (virker uden JavaScript) og kan kombineres. På mobil står budget først.

- `budget` – produkter: `u250` (Op til 250 kr.), `250-500`, `500-1000`, `o1000` (Over 1.000 kr.). Pakker: `u1000` (Op til 1.000 kr.), `1000-2500`, `o2500` (Over 2.500 kr.). På listesiderne er det intervaller, målt på grundprisen. Varer med »Pris efter aftale« vises kun uden budgetfilter. Et budgetvalg, der ikke ville give nogen resultater med de øvrige valg, vises ikke.
- `gruppe` – de fem grupper + »Alle«. Har den valgte gruppe mere end én anledning, vises en række under med gruppens anledninger (`anledning=<slug>`). `?anledning=<slug>` alene virker fortsat.
- Inde/ude – produkter: `placering=udendoers|indendoers` (som i dag). Pakker: `sted=inde|ude`; en pakke passer »inde«, hvis alle dele kan stå inde (`indendoers`/`begge`), og »ude«, hvis alle kan stå ude.
- Antal resultater vises (`role="status"`). Ingen resultater: sig hvorfor, tilbyd »Nulstil filtre«, link til pakkefinderen og »Spørg os« (`/kontakt`).
- På `/opsaetninger` har hvert kort en afkrydsning »Sammenlign«; knappen »Sammenlign valgte« sender til `/opsaetninger/sammenlign` (GET-formular, virker uden JavaScript).

### 6.2 Sammenligning (`/opsaetninger/sammenlign`)

2–3 pakker side om side: billede, navn, pris med prismærke, lejeperiode, hvem den passer til, antal borde, indhold med antal, plads, strøm, opsætning, tilvalg, og knappen »Se pakken«. På mobil ruller tabellen vandret i et område med `tabindex="0"`, `role="region"` og en etiket. Færre end to gyldige pakker: venlig besked og link tilbage til `/opsaetninger`. På pakkesiden: »Sammenlign med …« for op til to andre pakker fra samme gruppe.

### 6.3 Pakkefinder (`/fest`) – »Find pynt til min fest«

Øverst billedet `konfirmation-borde` (pakken `lille-festpakke`s billede) og en kort GET-formular. Alle spørgsmål kan springes over:

1. **Hvad skal I fejre?** (`anledning`) – alle aktive anledninger undtagen gruppen `erhverv`, plus »Ved ikke endnu«.
2. **Hvor?** (`sted`) – `inde` (Indendørs – hjemme eller i et festlokale), `ude` (Udendørs – have, terrasse eller telt), tom (Ved ikke endnu).
3. **Budget** (`budget`) – her et **loft**: `u1000` = højst 1.000 kr., `1000-2500` = højst 2.500 kr., `o2500` = intet loft, tom (Ved ikke endnu).
4. **Antal borde** (`borde`, valgfrit, 1–40).

Resultat (logik i `src/finder.js`, rene funktioner, så de kan testes):

- Kandidater: aktive pakker, hvis **primære** anledning ikke er i gruppen `erhverv`, og som har den valgte anledning (hvis valgt) og passer til stedet (hvis valgt).
- `fitPackage(pkg, borde, dage)` for bordbaserede pakker:
  - `borde ≤ pkg.tables` → `{ status: 'daekker', covered: pkg.tables, total: pris }` – »Dækker op til 8 borde«.
  - `borde > pkg.tables` og pakken har et bord-tilvalg (`addsTables > 0`): `count = ceil((borde − tables) / addsTables)`; hvis `count ≤ maxCount` → `{ status: 'med-tilvalg', count, covered, extra, total }` – »Med 1 × To ekstra borddekorationer har du pynt til 10 borde« og samlet pris. Ellers `{ status: 'for-mange' }` – »Til mere end N borde laver vi et forslag« (link til kontakt).
  - Ikke bordbaseret → `{ status: 'uden-borde', total: pris }`.
- Budgetloftet sammenlignes med `total` (inkl. nødvendige bord-tilvalg). Pakker uden pris vises sidst med »Pris efter aftale«.
- Sortering: `daekker` → `med-tilvalg` → `uden-borde`; derefter pris.
- Hvert resultat linker til pakken med de valg, der er truffet (`?borde=<n>&anledning=<slug>&sted=<inde|ude>`), så tilvalget er valgt på forhånd, og valgene følger med i forespørgslen.
- Under pakkerne: »Eller lej enkeltvis« – op til fire produkter med anledningen.
- **Intet passer:** sig det tydeligt og vis de nærmeste pakker, mærket efter hvad der er slækket på: »Lidt over dit budget« (kun når prisen faktisk er over loftet) eller »Passer til en anden placering«. Giv altid en vej videre: »Fortæl os om festen, så sender vi et forslag« → `/kontakt?emne=Forslag til fest`, samt link til `/pynt`.
- Uden valg: formularen og alle festpakker. Link: »Er det til en virksomhed? Se løsninger til erhverv«.

### 6.4 Søgning

`src/search.js` (rene funktioner + opslag): `search(db, q, { limit, settings })` → `{ query, tables, results: [{ type: 'package'|'product'|'guide'|'page', name, url, image, price, priceNote, summary, note, score }] }`. `price` er færdig tekst (»895 kr.« eller »Pris efter aftale«), `priceNote` er prismærket (tomt for sider og guides).

- Normalisering: små bogstaver, tegnsætning væk, æ/ø/å bevares (og `ae/oe/aa` forstås). Stopord (til, og, med, en, et, i, på, for, min, mit, vores, jeg, vil, leje …). »pynt« og »dekoration(er)« vægtes lavt, når der er andre ord.
- Talord → tal (en/et … tyve). »N borde« sætter `tables = N`.
- Let stemming af danske endelser, så »borddekorationer« finder »borddekoration«, og »lysbue« finder »Lysbuer«.
- Synonymer (begge veje): borddekoration/bordpynt/bordopsats · fotobaggrund/fotovæg/backdrop/photobooth/fotohjørne · bryllupsbue/blomsterbue/vielsesbue · lysbue/lysbuer · lyskæde/lysguirlande · erhverv/firma/virksomhed/butik/café/cafe/kontor/reception/butiksvindue · konfirmation/konfirmand · bryllup/vielse · fødselsdag/fest. Dertil hver vares egne `keywords`.
- Felter og vægt: navn > søgeord > anledninger/grupper > kort beskrivelse/situation > indholdets navne (pakker) > lang beskrivelse. Præfiks-match fra 3 tegn (»fotob« finder fotobaggrund).
- Med `tables` sat: pakker, der dækker antallet (evt. med bord-tilvalg, jf. `fitPackage`), løftes og får `note` (»Dækker 8 borde« / »Med tilvalg: pynt til 10 borde«) og `?borde=N` på linket.
- Faste sider kan findes: Erhverv (sæsonaftale, sæsonskift, butiksvindue …), Pakkefinder, Praktisk info (levering, depositum, betaling, afhentning, returnering), Kontakt, Om os.
- Krav: »lysbue«, »fotobaggrund«, »pynt til konfirmation«, »konfirmation«, »pynt til otte borde« og »borddekoration« giver alle relevante resultater øverst.

Sider:

- `GET /soeg?q=` – resultater grupperet (Pakker · Lej enkeltvis · Guides og sider) med billede, navn, pris, prismærke og evt. note. **Ingen resultater:** »Vi fandt ikke noget med »…«« + forslag (»Prøv fx« fotobaggrund, borddekoration, lysbue; de fem grupper; pakkefinderen) + »Spørg os«. Søgefeltet er forudfyldt.
- `GET /soeg/forslag?q=` – JSON `{ results: [{ name, url, type, typeLabel, price, priceNote, image }] }`, højst 6, mindst 2 tegn, `Cache-Control: no-store`.
- `public/js/search.js` – forslag under søgefeltet (ARIA combobox/listbox, piletaster, Enter, Escape, klik uden for lukker; tekst sættes med `textContent`, aldrig `innerHTML`), viser billede, navn, type, pris og prismærke; sidste række »Se alle resultater«. Uden JavaScript virker formularen stadig.

## 7. Pakke- og produktsider

### 7.1 Pakkesiden (`/opsaetninger/<slug>`), rækkefølge på mobil

1. **Miljøfoto** (galleri: pakkens billede + delenes billeder = helhed og detaljer) med mærket »Inspiration«, når det gælder.
2. **Navn, hvem den passer til, prisgrundlag** (»995 kr.« + »Lejeperiode efter aftale« eller »for op til 7 dage«, + prismærke; evt. »Dækker op til 8 borde«) og knappen **»Føj til forespørgsel«** – synlig uden at rulle langt. Knappen hører til den samme formular som længere nede (`form="…"`), så valgte tilvalg og dato kommer med.
3. **»Det ser du på billedet«** – lige under billedet, som `<details>` der åbner de enkelte dele: antal, navn, mål, strøm, enkeltpris og »Lej kun denne«. Det, der ikke er med, står tydeligt.
4. **Indhold og praktisk:** plads, strøm, opsætningstid, vejr, fri passage, mål, lejeperiode, og mulighederne **levering, opsætning og nedtagning** (hver »kræver tilbud«; selvafhentning i Roskilde er 0 kr.).
5. **Vælg dato** (valgfrit) → pris for perioden og en **uforpligtende** besked: »Ser ledig ud i perioden. Vi tjekker dato, lager og bemanding, før du får et tilbud.« eller »Ser optaget ud i perioden. Du kan stadig sende en forespørgsel – så foreslår vi et alternativ.« Ingen lagerantal. Knappen spærres aldrig.
6. **Tilvalg** – hvert tilvalg med foto, tekst og merpris. `maxCount = 1`: afkrydsning (`name="addons"`, værdi = produkt-id). `maxCount > 1`: antal-vælger `addon_count_<produktId>` (0…max). For bord-tilvalg vises virkningen: »Du har pynt til **10 borde**« (opdateres med JavaScript; korrekt fra start uden). Merprisen er kun for det ekstra: `antal × unitQty × produktets pris for perioden`. Tilvalg uden pris viser »Pris efter aftale«.
7. **Service og samlet pris:** afhentning/levering, opsætning, nedtagning (tilbydes altid; har en del `setup = kraeves`, er opsætning og nedtagning valgt og låst). Tabel med pakken, tilvalg, leje i alt, depositum (hvis nogen) og »Det kræver et tilbud«; knappen »Føj til forespørgsel«.
8. »Sammenlign med …« og link til en guide, hvis pakken har en.

`?borde=N` (1–40): forvælger bord-tilvalgets antal som i pakkefinderen og viser »Til N borde«. `borde`, `anledning` og `sted` sendes med som skjulte felter (`tables`, `finder_occasion`, `finder_place`).

**Når formularen sendes** (`POST /forespoergsel/opsaetning`): pakken lægges i forespørgslen (er den der allerede, lægges den ikke i igen). Hvert valgt tilvalg bliver en **almindelig produktlinje** med antal `count × unitQty` (findes linjen allerede, sættes antallet til det største af de to). Derefter er linjerne uafhængige af pakken. `cart.tables` sættes til feltet `tables`, hvis det er med, ellers til `pkg.tables + count × addsTables` for bordbaserede pakker. Gyldige datoer, service og pakkefinderens valg gemmes. Kunden sendes altid til trin 1 (`/forespoergsel`).

### 7.2 Produktsiden (`/pynt/<slug>`)

Galleri (helhed og detaljer). Tæt på knappen, i denne rækkefølge: navn, prisgrundlag + prismærke, **mål** (bredde først, når den kendes), **fri passage/fri plads** (egen linje, når feltet er udfyldt), strøm, vejr, **muligheder for opsætning**, datovalg (»Første dag«/»Sidste dag« → pris for perioden og samme uforpligtende ledighedsbesked som 7.1), antal, **»Føj til forespørgsel«**. Derunder: beskrivelse, »Det følger med«, »Se den i en færdig opsætning«, »Passer godt sammen med«. Ugyldig dato giver en dansk fejl ved feltet og ingen periodepris.

## 8. »Min forespørgsel«

### 8.1 Indhold i sessionen (`req.session.cart`)

```js
{ items: [{ kind: 'product'|'package', id, qty }],        // højst 30 linjer – ellers en dansk besked
  dateMode: 'dato'|'senere', start, end, whenText,
  postcode, fulfilment: 'afhentning'|'levering', address, city,
  wantsSetup, wantsTakedown, guests, tables,
  finder: null | { occasion, place },
  agreement: null | { place, areas, seasons: [...] } }
```

- »Tom« = ingen linjer **og** intet forslag (én hjælper `isEmpty(cart)`, brugt alle steder).
- `cartPeriod(cart)` returnerer `{ start, end, days }` kun når `dateMode === 'dato'` og datoerne er gyldige; ellers `days = 0`. **Alle** der regner pris eller ledighed bruger den. De indtastede datoer bliver liggende, så kunden kan skifte tilbage.
- Validering deles i `validateDates(db, { start, end })` (bruges også af pakke- og produktsidens datotjek) og `validateDelivery(input, { hasLines, hasAgreement })`.
- Kunden kan tilføje, fjerne og ændre antal uden login. Valgene bliver i cookien, også når kunden går tilbage, eller en afsendelse fejler. Beskeden til teamet gemmes aldrig i cookien.

### 8.2 Trin 1 – `/forespoergsel`

Hvad der spørges om, afhænger af indholdet:

| | Kun varelinjer | Kun forslag til virksomhed | Begge |
|---|---|---|---|
| Hvornår? | »Jeg kender datoen« (første/sidste dag) eller »Jeg kender ikke datoen endnu« + tekst (påkrævet, højst 120 tegn) | Valgfrit: »Hvornår vil I gerne i gang?« (`whenText`) | som varelinjer |
| Postnummer | påkrævet (4 cifre) | påkrævet | påkrævet |
| Afhentning / levering | påkrævet; adresse og by påkrævet ved levering | spørges ikke; gemmes som `aftale`; adresse og by valgfri | som varelinjer |
| Opsætning, nedtagning | valgfri (altid tilbudt) | spørges ikke | som varelinjer |
| Gæster, borde | valgfri | vises ikke | valgfri |
| Områder, sæsonskift | – | vises fra forslaget | vises fra forslaget |

1. **Dine valg:** linjer med billede, antal, pris (kendt pris – »fra«-pris uden dato – eller »Pris efter aftale«), »Fjern«. Et forslag til virksomhed vises som egen linje med »Kræver tilbud« og kan fjernes (`action=remove:agreement`) eller ændres (link til `/erhverv#forslag`, hvor formularen er forudfyldt).
2. **Hvornår?** Datoregler som i dag (tidligst `min_lead_days`, højst `max_days`). Uden dato tjekkes ledighed først af teamet.
3. **Hvor og hvordan?** Postnummer med hjælpeteksten »Så kan vi se, om vi leverer hos dig« og serviceområdet.
4. **Om arrangementet:** antal gæster og antal borde (forudfyldt fra pakkefinder/pakkeside).
5. **Overblik:** »Kendte priser« (leje i alt, evt. depositum, prismærke) og **»Det kræver et tilbud«** – en liste over alt uden fast pris: levering, opsætning, nedtagning, forslag til virksomhed, linjer med »Pris efter aftale«. Tekst: »Vi sender et tilbud. Intet er aftalt, før du har sagt ja.« Knap: »Fortsæt«.
6. **Ser noget optaget ud** i den valgte periode, vises en venlig besked ved linjen (»Ser optaget ud i perioden – send alligevel, så foreslår vi et alternativ«). Det spærrer aldrig.

Fejl vises på dansk ved feltet (ugyldig dato, manglende postnummer …), og det indtastede bevares.

### 8.3 Forslag til virksomhed (`POST /forespoergsel/aftale`)

Fra formularen på `/erhverv#forslag`: `place` (`PLACES`), `areas` (1, 2 eller 3 = »3 eller flere«), `seasons` (en eller flere af `SEASONS`). Mindst én sæson – ellers vises formularen igen med en dansk fejl. Gemmes i `cart.agreement` (erstatter et tidligere forslag) og sender videre til `/forespoergsel`.

- Navn på linjen: ≥ 2 sæsoner → »Sæsonaftale med N årlige skift«; 1 sæson → »Engangsudsmykning – <sæson>«.
- `note`: »Café eller restaurant · 2 områder · Forår, sommer, efterår og jul«.
- Altid »Kræver tilbud«. Regneeksemplet (10.1) vises som hjælpetekst, ikke som pris.

### 8.4 Trin 2 – `/forespoergsel/oversigt` og afsendelse

Oversigt over valg, dato eller »hvornår«, postnummer, service, gæster/borde og/eller områder/skift, kendte priser og »Det kræver et tilbud«. Kontakt: navn, mail, telefon, **virksomhed** (altid tilbudt; påkrævet ved et forslag til virksomhed), besked, accept (»… jeg ved, at forespørgslen først er en aftale, når jeg har sagt ja til jeres tilbud«). Knap: **»Send forespørgsel«**.

Rækkefølge ved afsendelse:
1. Valider. Navn, mail, telefon og virksomhed gemmes i sessionen ved hvert forsøg.
2. `createInquiry` i en transaktion. **Fejler den**, vises oversigten igen (HTTP 503) med »Forespørgslen blev ikke sendt. Dine valg er gemt – prøv igen om lidt.« Kurven er urørt, og kontaktfelterne (også beskeden) er udfyldt fra det indsendte.
3. Kurven tømmes, og kvitteringen huskes.
4. Mails forsøges sendt; resultatet gemmes i `customer_mail_sent`/`shop_mail_sent`. En mailfejl er aldrig en fejl for kunden.
5. Videre til kvitteringen.

**Testtilstand** (se 3.5): vises tydeligt på oversigten, kvitteringen og `/kontakt`: »Testtilstand: Der er ikke sat mail op endnu. Din forespørgsel gemmes, men der sendes ingen mail.« I admin et banner, der siger, hvad der mangler (mailserver, afsender eller modtager). Kvitteringen skriver kun, at der er sendt en kopi, når `customer_mail_sent = 1`.

### 8.5 Kvittering – `/forespoergsel/tak`

»Vi har modtaget din forespørgsel« + nummer. »Vi vurderer nu opgaven: vi tjekker dato, lager og bemanding og vender tilbage med et tilbud<% hvis response_time %> – <response_time><% slut %>. Der er ikke aftalt noget endnu.« Vis alt det sendte, inkl. »Det kræver et tilbud«.

### 8.6 Ordvalg (gælder overalt, også mails og admin)

»Min forespørgsel« (ikke »lejeforespørgsel«, ikke »kurv«) · knappen **»Føj til forespørgsel«** · **»Send forespørgsel«** · »Kræver tilbud« (ikke »Beregnes«) · »Pris efter aftale« · »Lejeperiode efter aftale« · »Eksempelpris inkl. moms« · »tilbud« før kundens ja, »booking«/»bekræftet« først efter.

### 8.7 Mails

| Mail | Emne | Indhold |
|---|---|---|
| Kvittering til kunden | Vi har modtaget din forespørgsel (LL-…) | som kvitteringen (8.5) + oversigt |
| Besked til teamet | Ny forespørgsel LL-… fra <navn> | alt: kontakt, virksomhed, postnummer/adresse, dato eller »hvornår«, service, gæster/borde, pakkefinderens valg, forslag til virksomhed, linjer, og hvad der ser optaget ud |
| Tilbud til kunden | Tilbud på din forespørgsel (LL-…) | linjer, priser teamet har sat (levering, opsætning, nedtagning, samlet pris), teamets besked, og: »Intet er aftalt, før du har svaret ja. Svar på denne mail, hvis du vil sige ja eller har spørgsmål.« |
| Bekræftelse til kunden | Din booking er bekræftet (LL-…) | den endelige aftale |

Oversigten i mails følger samme regler som siden: uden dato vises »Hvornår: <tekst>« (ingen »0 dage«); `fulfilment = aftale` vises som »Levering og opsætning indgår i forslaget«; linjer med `needs_quote` viser »Kræver tilbud« i stedet for et beløb; prismærket står én gang i kvitteringen. Telefonnummer nævnes kun, hvis det er udfyldt (ellers »svar på denne mail«).

## 9. Administration

- **Opsætninger:** flere anledninger (afkrydsning) + primær; antal borde; søgeord; billedbeskrivelse; »Mærk som inspiration«; tilvalg med tekst, antal pr. valg, »dækker ekstra borde« og »kan vælges op til«. Pris og dage må være 0 (med forklaring: 0 = efter aftale).
- **Produkter:** søgeord; pris og dage må være 0; »Mærk som inspiration« ved upload.
- **Anledninger:** gruppe (de fem + »ingen«).
- **Forside:** sæsonvalg som i dag + upload af forsidens store billede med beskrivelse.
- **Inspiration:** guides (liste, opret, ret, slet; billede med beskrivelse, trin, tilknyttet pakke/produkt).
- **Erhverv:** de 12 galleribilleder (upload, billedtekst, tilknyttet pakke) og sæsonaftalens regneeksempel.
- **Indstillinger:** nye felter (`service_area`, `response_time`, `about_text`, `date_change_note`, `return_note`, `opening_hours`) og afkrydsningen **»Priserne er godkendt«** med teksten »Sæt først flueben, når alle priser, lejeperioder og depositum er gennemgået. Indtil da mærkes alle beløb som eksempelpriser.« Tomme felter gemmes tomme.
- **Forespørgsler:** viser virksomhed, postnummer, gæster/borde, »hvornår«-tekst, pakkefinderens valg, service inkl. nedtagning, forslag til virksomhed, »Kræver tilbud«-mærker (aldrig »0 kr.«), om mails blev sendt, og hvad der ser optaget ud. Handlinger:
  - **Send tilbud:** pris for levering, opsætning, nedtagning, samlet pris og en besked til kunden (fx sæsonaftalens pris pr. måned) → tilbudsmail, status »Tilbud sendt«, linje i loggen. Kan sendes igen.
  - **Kunden har sagt ja – bekræft booking:** status »Bekræftet« med lagertjek (som i dag) og bekræftelsesmail. Kræver datoer, medmindre forespørgslen kun er et forslag til virksomhed.
  - **Sæt/ret lejeperiode** (status modtaget, tilbud, bekræftet): kræver kun slut ≥ start (teamet må fravige frister). Opdaterer datoer og dage, genberegner pris for linjer, hvis vare stadig findes og har en pris (øvrige røres ikke, og det oplyses), logger ændringen. For en bekræftet booking tjekkes ledighed uden at tælle bookingen selv; ved konflikt afvises ændringen.
  - Annullér/afslut som i dag.
- Banner ved testtilstand.

## 10. Erhverv, inspiration og informationssider

### 10.1 `/erhverv`

1. `<h1>` »Sæsonudsmykning til virksomheder« + kort intro + knappen **»Få forslag til min virksomhed«** (→ `#forslag`).
2. **Samme sted – fire sæsoner:** vælg område (Caféindgang · Butiksvindue · Reception) og sæson (Forår · Sommer · Efterår · Jul); det store billede og billedteksten skifter. Uden JavaScript vises alle billeder i rækker pr. område. Er der en pakke til billedet: »Se opsætningen«. Knapper med `aria-pressed`, betjenes med tastatur. Billeder mærkes »Inspiration«, når det gælder.
3. **Engangsudsmykning eller sæsonaftale?** – sammenligningstabel:

   | | Engangsudsmykning | Sæsonaftale |
   |---|---|---|
   | Antal områder | Ét område pr. opsætning | Op til `agreement_areas` områder |
   | Årlige skift | Ét – til den sæson, I vælger | `agreement_shifts` årlige skift |
   | Inkluderet service | Selvafhentning. Levering, opsætning og nedtagning kan tilkøbes | Lokal levering og opsætning i aftalt omfang |
   | Prisgrundlag | Pris pr. opsætning – fra <billigste erhvervspakke med pris> | Fast pris pr. måned – regneeksempel: `agreement_price` kr. pr. måned |

   Begge beløb mærkes »Eksempelpris inkl. moms«.
4. **Formularen `#forslag`:** type sted, antal områder, hvilke sæsoner (alle fire valgt fra start; forudfyldt fra `cart.agreement`, hvis der er et) → knap **»Få forslag til min virksomhed«** (`POST /forespoergsel/aftale`). Hjælpetekst: »Det er uforpligtende. I får et tilbud, før noget er aftalt.«
5. **Lej en enkelt sæson:** pakker med primær anledning i gruppen `erhverv` som kort.
6. Link til guiden om caféindgangen og til kontakt.

### 10.2 `/praktisk-info`

Afsnit med faste id’er: `saadan` (de tre trin), `betaling`, `depositum`, `levering` (inkl. serviceområde), `afhentning` (åbningstider kun hvis udfyldt), `opsaetning` (opsætning og nedtagning), `returnering`, `aendring-af-dato`. Teksterne kommer fra indstillingerne. Standard for `date_change_note`: »Skriv til os så tidligt som muligt, hvis datoen ændrer sig. Er pynten ledig på den nye dato, flytter vi gerne bookingen. De præcise vilkår står i dit tilbud.« Standard for `return_note`: »Du afleverer pynten samme sted, som du hentede den, på den sidste dag i lejeperioden. Har vi leveret, henter vi den igen efter aftale. Tør jord og sne af, og pak pynten i de kasser, den kom i.«

### 10.3 `/om-os`

`settings.about_text`, standard: »Lys og Løjer er et lokalt firma i Roskilde. Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.\n\nDu sender en forespørgsel. Vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Først når du har sagt ja, er der en aftale.« Ingen opdigtet historie, ingen udtalelser. Links til Kontakt og Praktisk info.

### 10.4 `/inspiration` og `/inspiration/<slug>`

Liste med guidekort. Guideside: billede (med »Inspiration«-mærke når det gælder), `<h1>`, intro, nummererede trin, »Det skal du bruge« med den tilknyttede pakke og **dens dele** (hver med link) eller det tilknyttede produkt, og et link videre (pakken, pakkefinderen eller `/erhverv#forslag`).

### 10.5 `/kontakt`

Formularen som i dag (emnet kan forudfyldes med `?emne=`). Telefon, mail og åbningstider vises kun, når de er udfyldt i admin; ellers kun formularen og »Roskilde«. Testtilstand vises som i 8.4. Fejlsider og standardtekster skriver kun »ring«, når der er et telefonnummer.

## 11. Kodeopdeling

`src/routes/public.js` samler `src/routes/site.js` (forside, om os, praktisk info, kontakt, robots), `src/routes/katalog.js` (`/pynt`, `/opsaetninger`, sammenlign), `src/routes/forespoergsel.js`, `src/routes/soeg.js`, `src/routes/fest.js`, `src/routes/erhverv.js`, `src/routes/inspiration.js`. Nye moduler: `src/search.js`, `src/finder.js`. Fælles testhjælpere i `test/helpers.js`; nye tests i egne filer pr. område. `public/css/site.css` har ét afsnit pr. område med en tydelig overskriftskommentar.

## 12. Test

`npm test` (node:test + supertest) skal dække:

- de tre forløb fra start til slut, inkl. indholdet af mails (forløb 1: pakke ×1, borddekoration ×2, `tables = 10`, med og uden `?borde=10`; forløb 2: linjen `agreement`, `fulfilment = aftale`, virksomhed påkrævet; forløb 3: fra søgeforslag til gemt forespørgsel);
- søgekravene i 6.4 og en søgning uden resultater;
- ugyldig dato (pakkeside, produktside, trin 1) og »Jeg kender ikke datoen endnu«;
- fejl ved afsendelse med bevarede valg (testen omdøber tabellen `inquiries`, prøver, omdøber tilbage og prøver igen);
- testtilstand og manglende afsender/modtager; `customer_mail_sent`;
- de fire kombinationer af pris 0 / dage 0 i `priceFor`, og at »Pris efter aftale« står i forespørgslen;
- prismærket før/efter godkendelse på sider og i søgeforslag; »Spar« skjult før godkendelse;
- »ser optaget ud« spærrer ikke afsendelse; bekræftelse i admin spærrer stadig ved dobbeltbooking;
- forespørgsel uden dato: kan ikke bekræftes med varer, før datoer er sat; adminsiden virker, efter at en ren sæsonaftale er bekræftet;
- tilbud sendt → status og mail;
- opgradering fra version 1 og fra version 2 (med omdøbt pakke, rettet pris, fjernet tilvalg, egen pakke og egen anledning) uden at miste rettelser; pladsholder-telefon og -mail forsvinder, andre gemte værdier bliver;
- ingen side eller mail indeholder »12 34 56 78«, »hej@lysogloejer.dk«, »mest populære« eller »lejeforespørgsel«;
- alle nye sider svarer 200 med dansk titel; gamle adresser sender videre;
- farveparrene i 2 opfylder 4,5:1 (tekst) og 3:1 (fokusring);
- sessionen fylder under 3.500 bytes med en fuld forespørgsel.

De eksisterende tests i `test/flow.test.js` skrives om, hvor adfærden bevidst er ændret (ordvalg, postnummer, spærring ved optaget, sæsonen `sommer`, forsidens overskrift og knapper, genvejen direkte til oversigten).

## 13. Overladt til den, der bygger

Præcis opsætning og mikrotekster inden for ordvalget i 8.6; illustrationernes streg; hvordan trin i guides skrives; små hjælpetekster i admin.

## 14. Aflevering

- **Forhåndsvisning:** `npm install && npm run dev` starter siden på en frisk database med seed v3 i synlig testtilstand (admin på `/admin` med adgangskoden »admin« i udviklingstilstand). README opdateres til version 3.
- **Gennemgang i en rigtig browser** på 390 px og computer: de tre forløb samt søgning uden resultater, ugyldig dato og fejl ved afsendelse – med skærmbilleder.
- **Det, der stadig er pladsholdere, før siden går live** (står også i README): egne fotos i stedet for tegningerne; bekræftede kontaktoplysninger og evt. åbningstider og svartid; gennemgang af alle priser, lejeperioder og depositum efterfulgt af »Priserne er godkendt«; mailopsætning (SMTP, afsender, modtager).

## 15. Afklaringer fra bygningen

Beslutninger truffet undervejs. Hvor de afviger fra afsnittene ovenfor, gælder de her.

**Etape 1 – datamodel og demo-indhold**

- **Opgradering opretter kun det, der er nyt i versionen.** Demo-indhold, ejeren har slettet i admin, kommer ikke tilbage. Mangler en ny pakke en del (slettet, skjult eller erstattet af ejerens egen vare med samme adresse), oprettes pakken uden den linje og **skjult**.
- **Eksisterende produkter får kun de anledninger, der er nye i version 3.** Koblinger, ejeren har fjernet, kommer ikke tilbage.
- **`seed_version` læses strengt.** Mangler værdien, eller er den ulæselig, udledes versionen af indholdet. En database er kun »tom« uden anledninger, produkter, pakker og `seed_version`.
- **Ejerens egne rækker røres ikke.** En vare eller pakke, ejeren selv har oprettet med samme adresse som en ny demo-række, får ingen demo-tekster, søgeord eller anledninger.
- **Flere pladsholdere fjernes ved opgradering:** adressen »Lyskæden 1, 8000 Aarhus C« (fra version 1) slettes ved nøjagtigt match, så standarden »Roskilde« gælder.
- **Flere påstande er fjernet fra standardteksterne:** »populær« (påskeharen), »sikkert hit« (julemanden), »sparer i forhold til …« (julehuset) og »Vi leverer …« (julens forsidetekst).
- **»Fødselsdag og fest« ved opgradering:** også forsideoverskrift, forsidetekst og de to billeder skiftes, når de stadig er lig den gamle standard.
- **Vejrmærket hedder »Tåler regn«** (ikke »og frost«). En ydelse uden pris, periode og mål (`isService`, fx »Styling af festlokalet«) har hverken vejr- eller opsætningsmærke.
- **»Spar X kr.«** regnes på grundpriser, når pakken eller en del har »Lejeperiode efter aftale«.
- **Budgetgrænser:** nedre grænse er ikke med, øvre er med (1.000 kr. hører til »Op til 1.000 kr.«).
- **Filter på anledning** matcher alle pakkens anledninger, ikke kun den primære.
- **Primær anledning ved sletning** flyttes af en database-trigger (`occasions_keep_primary`).
- **Trin i guides** gemmes som tekst: trin adskilt af en tom linje; første linje er trinets overskrift.
- **Admin:** hvert billede (også anledningernes) kan mærkes som inspiration; mærket følger billedet. `min_lead_days` (2) og `max_days` (90) har deres standard i `SETTING_DEFAULTS`.

**Bølge A – udtryk, forside, »Min forespørgsel«, mails og admin**

- **Sidehovedet på mobil:** række 2 er søgefelt + »Min forespørgsel« (ikke søgefeltet alene), så rækkefølgen i html og på skærmen er ens uden `order`. Én række fra 820 px. Under 360 px vises »Min forespørgsel« kun som ikon med antal.
- **Én ekstra farve:** `--line-strong` (#7d857d) til kanter på felter og chips, så de når 3:1.
- **Forsiden:** sæsonbåndets varer har overskriften »Pynt til <sæson>« (ikke »Populært til …«). Del 5 hedder »Find efter anledning«, men fliserne er de fem grupper. Vises samme billedfil flere gange på en side, har gentagelserne `alt=""`.
- **Kontakt:** formularen sendes til `/kontakt#fejl`, og fejlbeskeden får fokus. `/pakker` → 301 ligger i `src/routes/site.js`.
- **Testtilstand:** `mailer.status()` har også `customerMail`; kundens besked om testtilstand vises kun, når kunden faktisk ingen mail får. `createApp({ testMode: true })` sender aldrig mail, heller ikke med en rigtig mailserver. Uden afsender skrives intet i udbakken.
- **Mails:** tilbud og bekræftelse skriver ikke »Kræver tilbud« på linjerne, men »Indgår i den samlede pris« (når der er en samlet pris), ellers »Se vores besked« eller »Pris efter aftale«. Er forespørgslen kun et forslag til en virksomhed, står der »jeres« i emne og overskrift. Beløb, teamet selv skriver, mærkes ikke med moms.
- **Uden lejeperiode** står priserne som »fra … kr.« på kvittering, i mails og i admin.
- **Afsendelse:** en engangsnøgle (`inquiry_tokens`) sikrer, at to tryk kun gemmer én forespørgsel. Kunden venter højst 8 sekunder på mail, før kvitteringen vises. En vare, der er skjult eller slettet siden sidst, nævnes i en besked, og afsendelsen stoppes (409), til kunden har set den. Fejlsider efter en POST sendes med `Cache-Control: private, no-cache`. For store formularer giver en 413-side.
- **Kvitteringen** viser kundens egen opsummering, indtil teamet har behandlet forespørgslen; derefter henviser den til den seneste mail.
- **Ordvalg:** datofejlen lyder »Sidste dag kan ikke ligge før første dag.« (samme dag er tilladt).
- **Admin:** statusruten svarer 409 ved enhver afvist ændring (ukendt status, `tilbud` ad den vej, manglende datoer, dobbeltbooking) og 422 ved ugyldige beløb. Dato- og lagertjek gælder ethvert skift til en reserverende status. En bekræftelse skriver én samlet linje i historikken. Teamet kan bekræfte uden pris eller besked; mailen siger da »Pris efter aftale«, og admin viser en påmindelse.
- **Forslag til virksomhed:** `POST /forespoergsel/aftale` melder alle fejl og gemmer det indtastede i `req.session.agreementDraft`; `/erhverv` henter det med `cartLib.takeAgreementDraft(req)`.

**Bølge C – erhverv og inspiration**

- **/erhverv:** knappen hedder altid »Få forslag til min virksomhed«; ligger der allerede et forslag, siger en note, at et nyt afløser det gamle. Et galleribillede uden synlig pakke får »Få et forslag« (→ `#forslag`) i stedet for »Se opsætningen«. Områder og sæsoner uden billede udelades, så der ikke er huller. Ved fejl flytter `id="forslag"` til fejloversigten, så fokus lander dér uden JavaScript. Tabellen har ARIA-roller, fordi rækkerne bliver til gitre under 700 px.
- **Levering i et forslag:** `fulfilment = aftale` vises overalt som »Levering og opsætning **aftales** i forslaget« (ikke »indgår«), så det ikke modsiger tabellens »Engangsudsmykning: Selvafhentning. Levering, opsætning og nedtagning kan tilkøbes«. Erstatter ordlyden i 3.4 og 8.7.
- **Regneeksemplet** (`agreement_price`, `agreement_areas`, `agreement_shifts`) kan redigeres både under Indstillinger og under Erhverv; det er de samme indstillinger. Beløb skrevet som »1.795« eller »1 795« forstås som 1795 overalt i indstillingerne.
- **Erhvervsgalleriet i admin:** ny kolonne `showcase.image_alt`; tom = beskrivelsen sammensættes som før. »Fjern billedet« har en bekræftelsesside, rydder billede, beskrivelse og billedtekst, men beholder den tilknyttede pakke. En demo-tegnings beskrivelse må ikke genbruges uændret til et eget billede.
- **Uploads:** filens første bytes tjekkes (JPG, PNG, WebP, GIF); alt andet afvises med en dansk besked ved feltet. For mange filer eller for store felter giver en 413-side, en ødelagt %-kode i adressen 404.
- **Guides:** en guide er en erhvervsguide, når dens pakke hører til gruppen `erhverv`; dens vej videre er `/erhverv#forslag`, ellers pakken (med `?borde=N`) eller `/fest`. Grænser i admin: titel 120, intro 300, billedbeskrivelse 300, trin 6000 tegn, højst 20 trin. For lange tekster afvises med en optælling. Sletning kræver en bekræftelsesside. Guiden på /erhverv findes ud fra, hvad den hører til, ikke ud fra en fast adresse.
- **Cookien:** grænsen på 3.500 bytes gælder den gemte forespørgsel. Lige efter et forslag med fejl ligger kladden og fejlbeskeden også i cookien, indtil /erhverv har vist dem; den mellemtilstand holdes under 3.700 bytes (browsernes grænse er 4.096).

**Bølge B – søgning, filtre, sammenligning, pakkefinder, pakke- og produktside**

- **`search()`** giver også `total` (antal før `limit`), og hvert resultat har desuden `priceDetail` (fx »995 kr. for pakken + 220 kr. for tilvalget«), `period` (lejeperioden eller »Lejeperiode efter aftale«) og `inspiration`. Med et antal borde er `price` den samlede pris inkl. nødvendige bord-tilvalg – den samme som på /fest og pakkesiden. `/soeg/forslag` har de samme felter.
- **Søgning:** en pakke, der dækker flere borde end ønsket, får noten »Dækker op til N borde«. Et Praktisk info-resultat linker til afsnittet (fx `#levering`). Et resultat, der kun matcher i den lange beskrivelse, falder væk, når der er bedre resultater. Synonymer matcher hele ord; præfiks fra 3 tegn gælder kundens eget ord. Sammensatte ord og to ord skrevet som ét forstås (»julepynt«, »foto baggrund«). En søgning med kun småord (»leje«, »til og med«) finder kun det, der hedder præcis det.
- **Lister:** filterlinks ender på `#filtre`. Hver række har »Alle«, og en valgt chip slår valget fra. En `anledning` uden for den valgte `gruppe` ignoreres. Canonical sendes som HTTP-header ved højst ét filter; flere filtre eller ingen resultater får `noindex`. Antallet læses op efter et filtervalg eller en søgning. På telefon står varerne på `/pynt` to i hver række uden tekstlinje.
- **Sammenligning:** ekstra rækker »Inde eller ude« og tilvalgspriser; to pakker står side om side på en telefon uden vandret rulning. Højst de første 12 `p` læses.
- **Pakkefinder:** budgetvalgene hedder »Op til 1.000 kr.«, »Op til 2.500 kr.« og **»Intet loft«** (nøglerne som i 6.3). Pakker, der ikke kan dække antallet af borde, står i en gruppe »Pakker til færre borde« og tælles ikke med. En pakke uden pris er aldrig over budget. »Eller lej enkeltvis« følger også det valgte sted.
- **Pakkesiden:** intet klæbende knapfelt på telefon; hovedkortet er klæbende fra 960 × 760 px. Boksen »Til N borde« står efter knappen. Låst opsætning/nedtagning er `aria-disabled` (kan nås med tastaturet) og navngiver delen. Små tilvalgsbilleder, der er tegninger, forklares med én linje under listen. En skjult del vises uden link og uden »Lej kun denne«. »Lej kun denne« lægger delen i med pakkens antal. Er `?borde=N` mere, end pakken kan dække, sendes N alligevel med.
- **Produktsiden:** tomme fakta (»Mål: Spørg os«) udelades for alle varer. Antal 1–20 uanset lager. Fra 901 px står beskrivelsen i venstre kolonne under galleriet.
- **Format:** en periode på én dag skrives som én dato (»7. maj 2027 (1 dag)«). Mål skrives med bredden først (»Bredde 160 cm · højde 220 cm pr. bue«). Varenavne midt i en sætning får kun første bogstav gjort småt (»bordlys med LED«).

### Om os (8. december 2026)

Ejerne leverede selv teksten til Om os. Den erstatter den korte standardtekst fra afsnit 10.3.

- **Opbygning:** siden har tre dele.
  1. Øverst står overskriften »Vi har altid haft en svaghed for højtiderne« ved et stemningsbillede af en pyntet have i skumringen. Billedet er en ny tegning, `om-os-have.svg`, og opbygningen genbruger forsidens hero.
  2. Derefter kommer afsnittet om Mathias, Kenneth og Benjamin Debes ved et nærbillede af pynt. Det er `krans.svg`, indtil der uploades et foto af de tre.
  3. Til sidst står »Derfor startede vi Lys og Løjer« og én knap, »Gå på opdagelse i pynten«, som fører til `/pynt`.
- **Fjernet:** fliserne »Det kan vi hjælpe med« og knapperne til Kontakt og Praktisk info.
- **Administration:** de fem tekster og de to billeder rettes under **Admin → Om os** og ikke længere under Indstillinger. Et tomt felt eller standardteksten gemmes ikke, så standarden gælder.
- **Opgradering:** er den gamle korte tekst gemt uændret, skiftes den ud ved næste start. Det gælder også i en database, der allerede er på version 3.
- **Menuen:** »Om os« står nu i menuen og mobilmenuen, efter »Praktisk info«. For at hele pladsholderen »Søg, fx fotobaggrund« stadig kan læses i 1.180 px bredde, også med antallet ved »Min forespørgsel«, er luften i sidehovedet strammet:
  - menupunkterne har 4 px luft til hver side,
  - der er 8 px mellem delene,
  - »Min forespørgsel« har 10 px luft til hver side.

### Nyt navn: Pyntvognen (8. december 2026)

Firmaet har skiftet navn fra Lys og Løjer til **Pyntvognen**, og ejerne har leveret et logo: en vogn med en guldstjerne og navnet.

- **Logoet:** det står i sidehovedet, sidefoden og administrationen og som ikon i browserfanen. Ikonet er vognen alene, og der er også et ikon til hjemmeskærmen på telefoner.
  - Den hvide top bruger logoet i de oprindelige farver.
  - Den grønne bund og administrationen bruger en lys udgave, hvor det grønne er gjort cremefarvet, og stjernen beholder guldfarven.
  - Filerne ligger i `public/img/logo/`. Logoet er et billede: billedet har firmanavnet som beskrivelse, og linket om det beholder sin `aria-label` »Pyntvognen – til forsiden«.
- **Navnet:** standardnavnet er nu »Pyntvognen«. Er det gamle navn gemt uændret i en database, skiftes det ud ved næste start. Det samme gælder overskriften »Derfor startede vi …«.
- **Mails:** toppen af mailene viser »✦ Pyntvognen« som tekst, fordi siden endnu ikke har en fast webadresse, som et billede i en mail kan hentes fra.
- **Forespørgsler:** nye forespørgsler får numre som PV-2027-0001. Gamle forespørgsler beholder deres LL-numre.
- **Uændret:**
  - Filnavnet på databasen (`lys-og-lojer.db`), så eksisterende data bliver fundet.
  - Pakkens navn, som følger navnet på GitHub-projektet.
  - Kildedokumenterne i `docs/kilder/`.
- **Farverne:** sidens farver er ikke ændret. Logoets grønne er lidt mørkere end sidens knapper og passer til dem.
