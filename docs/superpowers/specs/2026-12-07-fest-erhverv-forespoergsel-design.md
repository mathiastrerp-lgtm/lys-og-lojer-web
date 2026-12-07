# Design: Fest, erhverv, søgning og »Min forespørgsel« (version 3)

Dato: 2026-12-07 · Kilder: `docs/kilder/Prompt-Lys-og-Loejer.txt` (byggeprompten) og `docs/kilder/LEGO-analyse-uddrag.md`.

## 1. Formål

Lys og Løjer er et lokalt firma i Roskilde, der udlejer dekorationer, styler private fester og tilbyder sæsonudsmykning til virksomheder. Siden skal hjælpe kunden med at finde en løsning og sende en **kvalificeret forespørgsel**. Teamet kontrollerer dato, lager og bemanding, før det afgiver tilbud og bekræfter en booking. Kunden kan starte tre steder (princippet fra LEGOs gavefinder): med en **anledning** (pakkefinder), et **budget** (filtre) eller en **bestemt vare** (søgning).

Tre forløb skal virke fra start til slut:

1. En familie forespørger på en konfirmationspakke til otte borde med tilvalget »To ekstra borddekorationer« (ti borde).
2. En café beder om forslag til en sæsonaftale med fire årlige skift.
3. En kunde søger »fotobaggrund«, åbner den direkte fra søgeforslaget og forespørger kun på den.

Desuden: en søgning uden resultater, en ugyldig dato og en fejl ved afsendelse skal håndteres pænt på dansk.

### Mål, ikke-mål og det, der ville være en fiasko

- **Mål:** det ovenstående; alt på dansk; brugbart på mobil og med tastatur; alt indhold (billeder, pakker, sæson, priser, serviceområde, guides) kan rettes i `/admin`.
- **Ikke-mål:** onlinebetaling, kundelogin, loyalitetsprogram, kundeudtalelser (vi har ingen ægte), flere sprog.
- **Fiasko:** opdigtede kontaktoplysninger eller udtalelser; priser der fremstår endelige, før de er godkendt; en kunde der tror, bookingen er bekræftet, når den kun er sendt; valg der forsvinder ved fejl.

### Tilgange

1. **Byg videre på den eksisterende Express/EJS/SQLite-side (valgt).** Den har allerede opsætninger, tilvalg, ledighed, forespørgsler, mails og admin. Vi udvider datamodellen og tilføjer sider.
2. Start forfra med et nyt framework – kasserer fungerende ledigheds- og adminlogik uden gevinst.
3. Flyt til en hjemmesidebygger/Shopify – forespørgselsflowet med »kræver tilbud« og sæsonaftaler passer dårligt til en kurv med betaling.

Teknik uændret: Node ≥ 22.13, Express 5, EJS, `node:sqlite`, cookie-session, ingen build-step, ingen nye afhængigheder. CSP er `default-src 'self'` – ingen inline scripts, ingen eksterne ressourcer. Al tekst og alle kodekommentarer skrives på dansk. Tiltale: »du« til private, »I« til erhverv. Citationstegn »…«. Beløb formateres med `kr()`.

## 2. Udtryk

Creme og sand som baggrund, dyb grøn til primære knapper, mørk tekst. Sæsonfarverne kommer fra billederne – brugerfladen er den samme hele året. Skrifttyperne (Fraunces til overskrifter, Nunito til tekst) beholdes.

| Token | Værdi | Brug |
|---|---|---|
| `--cream` | `#fbf6ee` | sidebaggrund |
| `--sand` | `#f3eadb` | skiftende sektioner (erstatter hvid `section-alt`) |
| `--paper` | `#ffffff` | kort og paneler |
| `--line` | `#e6dccb` | streger og rammer |
| `--ink` | `#1f2a25` | tekst |
| `--ink-soft` | `#46524b` | sekundær tekst |
| `--muted` | `#66716a` | hjælpetekst (mindst 4,5:1 på creme) |
| `--green` | `#1f5a41` | primære knapper, links, aktive valg |
| `--green-dark` | `#164330` | hover, sidefod |
| `--green-soft` | `#e4efe8` | positive beskeder, valgte chips |
| `--gold` | `#f4b63f` | fokusring, små mærker (»Eksempelpris«, »Inspiration«) |
| `--gold-soft` | `#fff1cf` | notitser |
| `--danger` / `--danger-soft` | `#b3261e` / `#fdecea` | fejl |

- De gamle `--night*`- og `--berry*`-farver udgår helt (også i mails, favicon, logo og `theme-color`).
- Header: lys (`--paper`) med mørk tekst og en tynd sandfarvet streg; ingen lyskæde-pynt. Sidefod: `--green-dark` med creme tekst.
- `.btn-primary` = grøn. `.btn-gold` udgår (brug `.btn-primary`). `.btn-light` (på billeder) beholdes. Sekundær knap `.btn-ghost` med mørk ramme.
- Mobil først. Trykflader mindst 44 px. Synlig fokusring. Tekstkontrast mindst 4,5:1.
- **Illustrationer mærkes:** Et billede, hvis adresse begynder med `/img/seed/`, er en tegnet pladsholder. Det får et lille mærke »Inspiration« (med `title`/skjult tekst: »Illustration – viser et eksempel på opsætningen«) på kort, i gallerier og på forsiden. Uploadede fotos (`/uploads/…`) får intet mærke. Hjælper: `isIllustration(url)`.
- Datofelter er browserens egne `<input type="date">` (bedst på mobil og med tastatur). Ved siden af vises den valgte dato skrevet ud på dansk (fx »lørdag den 8. maj 2027«), og alle etiketter, hjælpetekster og fejl er på dansk.

## 3. Datamodel (migration i `src/db.js`, alt bagudkompatibelt)

Nye kolonner tilføjes med `addColumn` (som version 2). Nye tabeller med `CREATE TABLE IF NOT EXISTS`.

### 3.1 Grupper og anledninger

Kataloget samles i fem **grupper** (fast liste i `src/catalog.js`, rækkefølgen gælder overalt):

| slug | navn |
|---|---|
| `bryllup` | Bryllup |
| `fest` | Fest og fejring |
| `hoejtider` | Højtider |
| `erhverv` | Erhverv |
| `have` | Have og sommer |

`occasions` får kolonnen `group_slug TEXT NOT NULL DEFAULT ''`. Anledninger efter seed v3:

| slug | navn | gruppe | sæson (forsidens sæsonplads) |
|---|---|---|---|
| `jul` | Jul | hoejtider | 11-01 – 12-31 |
| `halloween` | Halloween | hoejtider | 09-15 – 10-31 |
| `paaske` | Påske | hoejtider | 02-15 – 04-30 |
| `bryllup` | Bryllup | bryllup | – |
| `konfirmation` | Konfirmation | fest | – |
| `fest` | Fødselsdag og fest (før: »Fest og bryllup«) | fest | – (sæsonen flyttes til `sommer`) |
| `sommer` | Have og sommer | have | 05-01 – 09-14 (overtager hero-tekst/-billede fra den gamle `fest`) |
| `erhverv` | Erhverv | erhverv | – |

- Produkter har allerede mange-til-mange (`product_occasions`). Pakker får det samme: ny tabel `package_occasions(package_id, occasion_id, PRIMARY KEY(package_id, occasion_id))`. `packages.occasion_id` beholdes som **primær** anledning (brødkrummer og sæson) og er altid også med i `package_occasions`.
- Et produkt/en pakke hører til en gruppe, hvis mindst én af dens anledninger gør. Sådan kan samme vare optræde flere steder.

### 3.2 Produkter og pakker

- `products.keywords TEXT NOT NULL DEFAULT ''` og `packages.keywords TEXT NOT NULL DEFAULT ''` – søgeord/synonymer adskilt med komma.
- `packages.tables INTEGER NOT NULL DEFAULT 0` – antal borde, opsætningen pynter (0 = ikke bordbaseret).
- `package_addons` får `quantity INTEGER NOT NULL DEFAULT 1` (antal stk. af produktet pr. valg), `adds_tables INTEGER NOT NULL DEFAULT 0` (hvor mange ekstra borde ét valg dækker) og `max_count INTEGER NOT NULL DEFAULT 1` (hvor mange gange tilvalget kan vælges; 1 = afkrydsning, >1 = antal-vælger).
- **»Efter aftale«:** `price = 0` betyder »Pris efter aftale« (linjen kræver tilbud). `included_days = 0` betyder »Lejeperiode efter aftale« (ingen pris pr. ekstra dag; `priceFor` returnerer blot `price`). Admin tillader 0 i begge felter.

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

Faste lister i `src/catalog.js`: `AREAS = { indgang: 'Caféindgang', vindue: 'Butiksvindue', reception: 'Reception' }`, `SEASONS = { foraar: 'Forår', sommer: 'Sommer', efteraar: 'Efterår', jul: 'Jul' }`, `PLACES = { cafe: 'Café eller restaurant', butik: 'Butik', reception: 'Kontor eller reception', andet: 'Andet' }`.

### 3.4 Forespørgsler

`inquiries` får: `company TEXT NOT NULL DEFAULT ''`, `wants_takedown INTEGER NOT NULL DEFAULT 0`, `guests INTEGER`, `tables INTEGER`, `when_text TEXT NOT NULL DEFAULT ''`, `mail_sent INTEGER NOT NULL DEFAULT 0`.
`inquiry_items` får: `note TEXT NOT NULL DEFAULT ''`, `needs_quote INTEGER NOT NULL DEFAULT 0`.

- En forespørgsel **uden kendt dato** gemmes med `start_date = ''`, `end_date = ''`, `days = 0` og kundens tekst i `when_text`. Den reserverer intet. Admin kan sætte datoer bagefter (se 9).
- Forslag til virksomhed gemmes som en linje med `kind = 'agreement'`, `unit_price = 0`, `components = '[]'`, `needs_quote = 1`, navn og `note` (se 8.3).
- Linjer med `unit_price = 0` (»Pris efter aftale«) gemmes med `needs_quote = 1`.
- `postcode` bruges nu altid (også ved afhentning).
- Referencen `LL-ÅÅÅÅ-NNNN` bruger startdatoens år, eller årstallet fra `today()`, når datoen er ukendt.

### 3.5 Indstillinger (tabellen `settings`, standardværdier i `src/mail.js`)

| nøgle | standard | bemærkning |
|---|---|---|
| `frontpage_heading` | `Lej dekorationer til fest og erhverv i Roskilde` | ny standard |
| `tagline` | `Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.` | ny standard |
| `hero_image` | `/img/seed/forside-hero.svg` | forsidens ene store billede (kan uploades i admin) |
| `email`, `phone` | tom | **kun bekræftede kontaktoplysninger** – vises kun, når de er udfyldt i admin |
| `address`, `pickup_address` | `Roskilde` | |
| `service_area` | `Roskilde og nærmeste omegn` | vises ved levering og på Praktisk info |
| `prices_approved` | `0` | `0` → alle priser mærkes »Eksempelpris inkl. moms«; `1` → »inkl. moms« |
| `agreement_price` | `1795` | sæsonaftalens regneeksempel pr. måned |
| `agreement_areas`, `agreement_shifts` | `2`, `4` | regneeksemplets omfang |
| `about_text` | se 10.3 | Om os |
| `date_change_note`, `return_note` | se 10.2 | Praktisk info |
| øvrige | uændret | `delivery_note`, `setup_note`, `deposit_note`, `payment_note`, `opening_hours`, `cvr`, `min_lead_days`, `max_days` |

`upgradeSeed` må kun ændre en gemt værdi, hvis den stadig er lig den gamle standard (fx overskriften »Lej pynt til haven, indgangen og festen«, tagline »Udlejning af pynt til jul, halloween, påske og fest«). En gemt mail eller telefon røres ikke.

## 4. Demo-indhold (seed v3)

Indsættes kun, hvis slug ikke findes i forvejen. `seed_version` sættes til `3`. Navne og tekster, der er rettet i admin, overskrives aldrig. Alle beløb er **eksempler** (og vises som »Eksempelpris inkl. moms«, indtil `prices_approved = 1`). De tre beløb fra virksomhedsplanen er: lille festpakke 995 kr., fotobaggrund 895 kr., bryllupspakke 2.495 kr.

### 4.1 Nye produkter

| slug | navn | pris / dage / ekstra dag / depositum / lager | anledninger | noter |
|---|---|---|---|---|
| `borddekoration` | Borddekoration til ét bord | 110 / 3 / 15 / 50 / 30 | konfirmation, bryllup, fest | lanterne med LED-lys, vase med kunstige blomster, bordløber 2 m. Inde og ude (skal stå i ly). Mål »Højde 28 cm · fylder ca. 40 × 25 cm på bordet«. Søgeord: bordpynt, borddekorationer, bordopsats, pynt til bordet, konfirmationspynt |
| `velkomstskilt` | Velkomstskilt på staffeli | 295 / 3 / 20 / 200 / 4 | konfirmation, bryllup, fest | Søgeord: skilt, staffeli, velkommen, bordplan, velkomstområde |
| `fotobaggrund` | Fotobaggrund med blomster og lys | 895 / 3 / 60 / 500 / 2 | konfirmation, bryllup, fest | »Bredde 220 cm · højde 220 cm · dybde 60 cm«. Fri plads: »Kræver 2,5 m fri væg og 2,4 m til loftet«. Batterilys (ingen strøm). Opsætning `mulig`. Fremhævet. Søgeord: fotovæg, backdrop, baggrund til billeder, photobooth, fotohjørne, selfievæg |
| `bryllupsbue` | Bryllupsbue med blomster | 1.195 / 3 / 80 / 800 / 1 | bryllup, konfirmation | »Bredde 180 cm · højde 230 cm · dybde 50 cm«. Fri passage: »150 cm i bredden og 215 cm i højden«. Tåler regn. Opsætning `mulig`. To billeder: `bryllupsbue` (ved indgangen til et festlokale, med person som skala) og `bryllupsbue-have`. Søgeord: blomsterbue, vielsesbue, bue til indgang, portal, ceremonibue, lysbue |
| `plantekummer-foraar` | Plantekummer med forårsblomster (sæt af 2) | 395 / 30 / 10 / 300 / 4 | erhverv | udendørs |
| `doerkrans-foraar` | Forårskrans til døren | 145 / 30 / 0 / 100 / 6 | erhverv, paaske | |
| `plantekummer-sommer` | Plantekummer med sommerblomster (sæt af 2) | 395 / 30 / 10 / 300 / 4 | erhverv, sommer | |
| `blomsterguirlande` | Blomsterguirlande til dør eller vindue, 3 m | 225 / 30 / 0 / 150 / 4 | erhverv, sommer, bryllup | |
| `plantekummer-efteraar` | Plantekummer med lyng og græskar (sæt af 2) | 395 / 30 / 10 / 300 / 4 | erhverv, halloween | |
| `doerkrans-efteraar` | Efterårskrans til døren | 145 / 30 / 0 / 100 / 6 | erhverv, halloween | |
| `grantraeer-i-krukker` | Grantræer med lys i krukker (sæt af 2) | 445 / 30 / 10 / 300 / 4 | erhverv, jul | batterilys |

Eksisterende produkter får flere anledninger: `bordlys-led` → + konfirmation, bryllup, sommer; `lyskaede-20-m` → + bryllup, sommer; `lysbuer` → + bryllup, sommer (søgeord: lysbue, lysbuer, bue); `julemand-180-cm`, `julekrans-med-lys`, `lysende-gaveaesker`, `juletrae-med-lys` → + erhverv. Alle eksisterende produkter får fornuftige søgeord.

### 4.2 Nye pakker

| slug | navn | indhold | pris | borde | anledninger (primær først) | billede |
|---|---|---|---|---|---|---|
| `lille-festpakke` | Lille festpakke til otte borde | 8 × borddekoration, 1 × velkomstskilt | 995 / 3 dage / +70 / dep. 400 | 8 | konfirmation, fest | `konfirmation-borde` |
| `festpakke-fotobaggrund` | Festpakke med fotobaggrund | 8 × borddekoration, 1 × velkomstskilt, 1 × fotobaggrund | 1.795 / 3 / +120 / 800 | 8 | fest, konfirmation | `festpakke-fotobaggrund` |
| `bryllupspakke` | Bryllupspakke med bue og velkomstområde | 1 × bryllupsbue, 1 × velkomstskilt, 1 × bordlys-led (velkomstområdet), 10 × borddekoration | 2.495 / 3 / +160 / 1.200 | 10 | bryllup | `bryllupspakke` |
| `cafe-indgang-foraar` | Caféens indgang – forår | plantekummer-foraar, doerkrans-foraar | 475 / 30 / +10 / 300 | 0 | erhverv | `erhverv-indgang-foraar` |
| `cafe-indgang-sommer` | Caféens indgang – sommer | plantekummer-sommer, blomsterguirlande | 545 / 30 / +10 / 300 | 0 | erhverv, sommer | `erhverv-indgang-sommer` |
| `cafe-indgang-efteraar` | Caféens indgang – efterår | plantekummer-efteraar, doerkrans-efteraar, graeskarlygter | 675 / 30 / +15 / 400 | 0 | erhverv, halloween | `erhverv-indgang-efteraar` |
| `cafe-indgang-jul` | Caféens indgang – jul | grantraeer-i-krukker, julekrans-med-lys, lysende-gaveaesker | 745 / 30 / +15 / 500 | 0 | erhverv, jul | `erhverv-indgang-jul` |

- `lille-festpakke`: situation »Til konfirmation, fødselsdag og andre fester med op til otte borde«. »Ikke med: Borde, stole, duge og service på billedet«. Søgeord: konfirmationspakke, pynt til konfirmation, pynt til otte borde, pynt til 8 borde, bordpynt, konfirmationsfest. **Tilvalg:** borddekoration med teksten »To ekstra borddekorationer« (`quantity 2`, `adds_tables 2`, `max_count 4`), fotobaggrund (»Tilføj fotobaggrund – til billeder af konfirmanden og gæsterne«), lyskaede-20-m (»Tilføj lyskæde over bordene«).
- `festpakke-fotobaggrund`: tilvalg borddekoration (2/2/4) og lyskaede-20-m.
- `bryllupspakke`: situation »Til bryllupper med op til ti borde – ved selvafhentning«. Tilvalg borddekoration »To ekstra borddekorationer« (2/2/5), fotobaggrund, lysbuer (»Tilføj lysbuer langs stien«).
- `cafe-indgang-jul`: tilvalg juletrae-med-lys (»Tilføj juletræ med lys indenfor«).
- De tre første er `featured`; af erhvervspakkerne er `cafe-indgang-jul` `featured`.
- Eksisterende pakker: `havefesten` (»Bryllup i haven«) → anledninger bryllup (primær), sommer. `sommerfest-lille-have` → sommer (primær), fest. `firmaets-indgang` → erhverv (primær), jul. `julehuset` → jul. `uhyggelig-indkoersel` → halloween. `paaskehaven` → paaske. Ved opgradering flyttes den primære anledning kun, hvis den stadig er den gamle standard.

### 4.3 Erhvervsgalleri (`showcase`), 12 rækker

`area` × `season` med billedet `/img/seed/erhverv-<area>-<season>.svg` og en kort billedtekst (fx »Forår: plantekummer med påskeliljer og en krans på døren«). Rækkerne for `indgang` peger på den tilsvarende `cafe-indgang-*`-pakke; `vindue` og `reception` har ingen pakke (løses med forslag/tilbud).

### 4.4 Guides (3 stk.)

1. `otte-konfirmationsborde` – »Sådan pynter du otte konfirmationsborde« → pakken `lille-festpakke`. Billede `konfirmation-borde`. 4–5 korte trin (fordel dekorationerne, tænd lanternerne, velkomstskiltet ved indgangen, har du ti borde: vælg »To ekstra borddekorationer«).
2. `caféindgang-fire-saesoner` (slug `cafeindgang-fire-saesoner`) – »Sådan får caféens indgang fire udtryk på et år« → pakken `cafe-indgang-foraar`, og et link til `/erhverv#forslag`. Billede `erhverv-indgang-foraar`.
3. `placer-fotobaggrunden` – »Sådan placerer du en fotobaggrund« → produktet `fotobaggrund`. Billede `fotobaggrund`.

### 4.5 Illustrationer (pladsholdere i `public/img/seed/`, 1200 × 900, genereres af `scripts/illustrations.js`)

Fest: `forside-hero` (aftenstemning: langbord i en dansk have med lyskæder, borddekorationer og en blomsterbue i baggrunden), `borddekoration`, `velkomstskilt`, `fotobaggrund` (i et festlokale, to personer foran som skala), `bryllupsbue` (ved indgangsdøren til et festlokale, person som skala), `bryllupsbue-have`, `konfirmation-borde` (otte dækkede borde i et festlokale, set lidt oppefra, en borddekoration på hvert bord – alle otte borde kan tælles), `festpakke-fotobaggrund`, `bryllupspakke` (velkomstskilt og lanterner, bue, borde bagved).
Erhverv: `erhverv-<indgang|vindue|reception>-<foraar|sommer|efteraar|jul>` (12 stk. – **samme sted, samme vinkel, kun pynt, lys og årstid skifter**), samt produktbillederne `plantekummer-foraar`, `plantekummer-sommer`, `plantekummer-efteraar`, `doerkrans-foraar`, `doerkrans-efteraar`, `blomsterguirlande`, `grantraeer-i-krukker`.

Scriptet deles i moduler, så det kan vedligeholdes: `scripts/illustrations.js` (indgang, fælles `defs`, de eksisterende motiver), `scripts/illustrations/fest.js` og `scripts/illustrations/erhverv.js`. Hvert modul eksporterer `{ filnavn: svgStreng }`.

## 5. Navigation, forside og sidefod

### 5.1 Header (alle sider)

Logo · **Pakker** (`/opsaetninger`) · **Lej enkeltvis** (`/pynt`) · **Erhverv** (`/erhverv`) · **Inspiration** (`/inspiration`) · **Praktisk info** (`/praktisk-info`) · søgning · **Min forespørgsel** (med antal).

- Søgning: `<form role="search" method="get" action="/soeg">` med feltet `q` (etiket »Søg«, pladsholder »Søg, fx fotobaggrund«). På mobil ligger søgefeltet synligt i sin egen række under logo/menu-rækken (ikke gemt i menuen).
- Antallet ved »Min forespørgsel« tæller varelinjernes antal plus 1 for et forslag til virksomhed.

### 5.2 Forside (`/`)

1. **Hero (hele året):** `settings.hero_image` (ét stærkt billede), `<h1>` = `settings.frontpage_heading`, `settings.tagline`, og to knapper: **»Find pynt til min fest«** → `/fest` (primær) og **»Se løsninger til erhverv«** → `/erhverv`. Under knapperne et søgefelt: »Ved du, hvad du skal bruge? Søg, fx fotobaggrund«.
2. **Tre opsætninger – til bryllup, fest og erhverv:** én fremhævet pakke fra hver af grupperne `bryllup`, `fest`, `erhverv` (første `featured` i gruppen; ellers første i gruppen). Overskrift »Start med en færdig opsætning«, link »Se alle pakker«.
3. **Sæsonens plads:** et afgrænset bånd »Lige nu: Jul« med sæsonens billede, `hero_heading`, `hero_text`, knap (`button_label` → `/pynt?anledning=<slug>`) og op til fire fremhævede produkter/pakker for sæsonen. Styres som i dag (`frontpage_occasion`: automatisk efter dato eller låst i admin). Sæsonen overtager ikke resten af siden.
4. **Find efter gruppe:** fem fliser (Bryllup, Fest og fejring, Højtider, Erhverv, Have og sommer) → `/opsaetninger?gruppe=<slug>`; Erhverv → `/erhverv`.
5. **Inspiration:** op til tre guides.
6. **Sådan foregår det:** 1) Find en løsning, 2) Send en forespørgsel, 3) Vi tjekker dato, lager og bemanding og sender et tilbud – først når du har sagt ja, er der en aftale. Link til Praktisk info.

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

Alle filtre er almindelige links/GET-parametre (virker uden JavaScript) og kan kombineres:

- `gruppe` – de fem grupper + »Alle«. Har den valgte gruppe mere end én anledning, vises en række under med gruppens anledninger (`anledning=<slug>`). `?anledning=<slug>` alene virker fortsat.
- `budget` – produkter: `u250` (Op til 250 kr.), `250-500`, `500-1000`, `o1000` (Over 1.000 kr.). Pakker: `u1000` (Op til 1.000 kr.), `1000-2500`, `o2500` (Over 2.500 kr.). Der sammenlignes med grundprisen. Varer med »Pris efter aftale« vises kun uden budgetfilter.
- Inde/ude – produkter: `placering=udendoers|indendoers` (som i dag). Pakker: `sted=inde|ude`; en pakke passer »inde«, hvis alle dele kan stå inde (`indendoers`/`begge`), og »ude«, hvis alle kan stå ude.
- Antal resultater vises (`role="status"`). Ingen resultater: forklar hvorfor, tilbyd »Nulstil filtre«, link til pakkefinderen og »Spørg os« (`/kontakt`).
- På `/opsaetninger` har hvert kort en afkrydsning »Sammenlign«; en knap »Sammenlign valgte« sender til `/opsaetninger/sammenlign` (GET-formular, virker uden JavaScript).

### 6.2 Sammenligning (`/opsaetninger/sammenlign`)

2–3 pakker side om side (vandret rul på mobil): billede, navn, pris og prisgrundlag, hvem den passer til, antal borde, indhold med antal, plads, strøm, opsætning, tilvalg, og knappen »Se pakken«. Færre end to gyldige pakker: venlig besked og link tilbage til `/opsaetninger`. På pakkesiden: »Sammenlign med …« for op til to andre pakker fra samme gruppe.

### 6.3 Pakkefinder (`/fest`) – »Find pynt til min fest«

En kort GET-formular med tre spørgsmål og ét valgfrit:

1. **Hvad skal I fejre?** (`anledning`) – alle aktive anledninger undtagen gruppen `erhverv`.
2. **Hvor?** (`sted`) – `inde` (Indendørs – hjemme eller i et festlokale), `ude` (Udendørs – have, terrasse eller telt), tom (Ved ikke endnu).
3. **Budget** (`budget`) – `u1000`, `1000-2500`, `o2500`, tom (Ved ikke endnu).
4. **Antal borde** (`borde`, valgfrit, 1–40).

Resultat (logik i `src/finder.js`, rene funktioner):

- Pakker, der har den valgte anledning og passer til stedet. For bordbaserede pakker med `borde` angivet beregnes `fitPackage(pkg, borde)`:
  - `borde ≤ pkg.tables` → »Dækker op til 8 borde«.
  - `borde > pkg.tables` og pakken har et bord-tilvalg (`adds_tables > 0`): `antal = ceil((borde − tables) / adds_tables)`; hvis `antal ≤ max_count` → »Med 1 × To ekstra borddekorationer har du pynt til 10 borde« og samlet pris = pakke + tilvalg. Ellers → »Til mere end N borde laver vi et forslag« (link til kontakt).
- Budgettet sammenlignes med den samlede pris inkl. nødvendige bord-tilvalg.
- Sortering: passer præcist → passer med tilvalg → øvrige; derefter pris.
- Hvert resultat linker til pakken med `?borde=<n>` (så tilvalget er valgt på forhånd).
- Under pakkerne: »Eller lej enkeltvis« – op til fire produkter med anledningen.
- **Intet passer:** sig det tydeligt, vis de nærmeste pakker uden budgetkravet (»Lidt over dit budget«) og giv en vej videre: »Fortæl os om festen, så sender vi et forslag« → `/kontakt?emne=Forslag til fest`, samt link til `/pynt`.
- Uden valg: vis formularen og alle festpakker. Link: »Er det til en virksomhed? Se løsninger til erhverv«.

### 6.4 Søgning

`src/search.js` (rene funktioner + opslag): `search(db, q, { limit })` → `{ query, tables, results: [{ type: 'package'|'product'|'guide'|'page', name, url, image, price, priceLabel, summary, note, score }] }`.

- Normalisering: små bogstaver, tegnsætning væk, æ/ø/å bevares (og `ae/oe/aa` forstås). Stopord (til, og, med, en, et, i, på, for, min, mit, vores, jeg, vil, leje …). »pynt« og »dekoration(er)« vægtes lavt, når der er andre ord.
- Talord → tal (en/et … tyve). »N borde« sætter `tables = N`.
- Let stemming af danske endelser (flertal/bestemt form), så »borddekorationer« finder »borddekoration«, og »lysbue« finder »Lysbuer«.
- Synonymer (udvides i begge retninger): borddekoration/bordpynt/bordopsats · fotobaggrund/fotovæg/backdrop/photobooth/fotohjørne · bryllupsbue/blomsterbue/vielsesbue · lysbue/lysbuer · lyskæde/lysguirlande · erhverv/firma/virksomhed/butik/café/cafe/kontor/reception/butiksvindue · konfirmation/konfirmand · bryllup/vielse · fødselsdag/fest. Dertil hver vares egne `keywords`.
- Felter og vægt: navn > søgeord > anledninger/grupper > kort beskrivelse/situation > indholdets navne (pakker) > lang beskrivelse. Præfiks-match fra 3 tegn (»fotob« finder fotobaggrund).
- Med `tables` sat: pakker, der dækker antallet (evt. med bord-tilvalg, jf. `fitPackage`), løftes og får `note` (»Dækker 8 borde« / »Med tilvalg: pynt til 10 borde«) og `?borde=N` på linket.
- Faste sider kan findes: Erhverv (sæsonaftale, sæsonskift, butiksvindue …), Pakkefinder, Praktisk info (levering, depositum, betaling, afhentning, returnering), Kontakt, Om os.
- Krav: »lysbue«, »fotobaggrund«, »pynt til konfirmation«, »konfirmation«, »pynt til otte borde« og »borddekoration« giver alle relevante resultater øverst.

Sider:

- `GET /soeg?q=` – resultater grupperet (Pakker · Lej enkeltvis · Guides og sider) med billede, navn, pris og mærke. **Ingen resultater:** »Vi fandt ikke noget med »…«« + forslag (de fem grupper, pakkefinderen, populære søgninger) + »Spørg os«.
- `GET /soeg/forslag?q=` – JSON `{ results: [{ name, url, type, typeLabel, price, image }] }`, højst 6, mindst 2 tegn, `Cache-Control: no-store`. `price` er den færdige tekst (fx »895 kr.« eller »Pris efter aftale«).
- `public/js/search.js` – forslag under søgefeltet (ARIA combobox/listbox, piletaster, Enter, Escape, klik uden for lukker), viser billede, navn, type og pris; sidste række »Se alle resultater«. Uden JavaScript virker formularen stadig.

## 7. Pakke- og produktsider

### 7.1 Pakkesiden (`/opsaetninger/<slug>`), rækkefølge på mobil

1. **Miljøfoto** (galleri) med mærket »Inspiration«, når det er en illustration.
2. **Navn, hvem den passer til, prisgrundlag** (»995 kr. for op til 3 dage« + »Eksempelpris inkl. moms«; evt. »Dækker op til 8 borde«) og knappen **»Føj til forespørgsel«** – synlig uden at rulle langt. Knappen sender den samme formular som længere nede (`form="…"`), så valgte tilvalg og dato kommer med.
3. **»Det ser du på billedet«** – lige under billedet, som `<details>` der åbner de enkelte dele: antal, navn, mål, strøm, enkeltpris og »Lej kun denne«. Det, der ikke er med, står tydeligt.
4. **Indhold og praktisk:** plads, strøm, opsætningstid, vejr, fri passage, mål, lejeperiode (»op til 3 dage, derefter 70 kr. pr. ekstra dag« eller »Lejeperiode efter aftale«), og mulighederne **levering, opsætning og nedtagning** (hver »kræver tilbud«; selvafhentning i Roskilde er 0 kr.).
5. **Vælg dato** (valgfrit) → pris for perioden og ledighed (som i dag).
6. **Tilvalg** – hvert tilvalg med foto, tekst og merpris. `max_count = 1`: afkrydsning (`name="addons"`, værdi = produkt-id). `max_count > 1`: antal-vælger `addon_count_<produktId>` (0…max). For bord-tilvalg vises virkningen: »Du har pynt til **10 borde**« (opdateres med JavaScript; korrekt fra start uden). Merprisen er kun for det ekstra: `antal × quantity × produktets pris for perioden`.
7. **Service og samlet pris:** afhentning/levering, opsætning, nedtagning; tabel med pakken, tilvalg, leje i alt, depositum og »Det kræver et tilbud«; knappen »Føj til forespørgsel«.
8. »Sammenlign med …« og link til en guide, hvis pakken har en.

`?borde=N` (1–40): forvælger bord-tilvalgets antal som i pakkefinderen, viser »Til N borde« og sendes med som skjult felt `tables`, så »Min forespørgsel« husker antallet.

### 7.2 Produktsiden (`/pynt/<slug>`)

Galleri (helhed og detaljer). Tæt på knappen, i denne rækkefølge: navn, prisgrundlag + prismærke, **mål** (bredde først, når den kendes), **fri passage/fri plads** (egen linje, når feltet er udfyldt), strøm, vejr, **muligheder for opsætning**, datovalg (»Første dag«/»Sidste dag« → pris for perioden og »Ledig: 2 stk.«/»Optaget«), antal, **»Føj til forespørgsel«**. Derunder: beskrivelse, »Det følger med«, »Se den i en færdig opsætning«, »Passer godt sammen med«. Ugyldig dato giver en dansk fejl ved feltet og ingen pris.

## 8. »Min forespørgsel«

### 8.1 Indhold i sessionen (`req.session.cart`)

```js
{ items: [{ kind: 'product'|'package', id, qty }],
  dateMode: 'dato'|'senere', start, end, whenText,
  postcode, fulfilment: 'afhentning'|'levering', address, city,
  wantsSetup, wantsTakedown, guests, tables,
  agreement: null | { place, areas, seasons: [...] } }
```

Kunden kan tilføje, fjerne og ændre antal uden login. Valgene bliver i cookien, også når kunden går tilbage eller en afsendelse fejler.

### 8.2 Trin 1 – `/forespoergsel`

1. **Dine valg:** linjer med billede, antal, pris (kendt pris, eller »Pris efter aftale«), »Fjern«. Et forslag til virksomhed vises som egen linje med »Kræver tilbud« og kan fjernes (`action=remove:agreement`) eller ændres (link til `/erhverv#forslag`).
2. **Hvornår?** (kun når der er varelinjer) – »Jeg kender datoen« (første og sidste dag; regler som i dag: tidligst `min_lead_days`, højst `max_days`) eller »Jeg kender ikke datoen endnu« (`whenText`, fx »midt i maj 2027« – påkrævet, højst 120 tegn). Uden dato vises priserne som »fra«-priser, og ledighed tjekkes først af teamet. Er der kun et forslag til virksomhed, spørges i stedet valgfrit: »Hvornår vil I gerne i gang?« (`whenText`).
3. **Hvor og hvordan?** – **Postnummer** (altid, 4 cifre; »Så kan vi se, om vi leverer hos dig«), »Jeg henter selv i Roskilde« / »Levering« (adresse og by påkrævet ved levering), »Opsætning«, »Nedtagning og afhentning«. Ved et forslag til virksomhed er adressen valgfri.
4. **Om arrangementet** (kun private varelinjer): antal gæster (valgfrit), antal borde (valgfrit, forudfyldt fra pakkefinder/pakkeside). For erhverv vises valgte områder og sæsonskift fra forslaget.
5. **Overblik:** »Kendte priser« (leje i alt, depositum, prismærke) og **»Det kræver et tilbud«** – en liste over alt uden fast pris: levering, opsætning, nedtagning, forslag til virksomhed, linjer med »Pris efter aftale«. Tekst: »Vi sender et tilbud. Intet er aftalt, før du har sagt ja.« Knap: »Fortsæt«.

Fejl vises på dansk ved feltet, og det indtastede bevares.

### 8.3 Forslag til virksomhed (`POST /forespoergsel/aftale`)

Fra formularen på `/erhverv#forslag`: `place` (`PLACES`), `areas` (1, 2 eller 3 = »3 eller flere«), `seasons` (en eller flere af `SEASONS`). Mindst én sæson. Gemmes i `cart.agreement` (erstatter et tidligere forslag) og sender videre til `/forespoergsel`.

- Navn på linjen: ≥ 2 sæsoner → »Sæsonaftale med N årlige skift«; 1 sæson → »Engangsudsmykning – <sæson>«.
- `note`: »Café eller restaurant · 2 områder · Forår, sommer, efterår og jul«.
- Altid »Kræver tilbud«. Regneeksemplet (se 10.1) vises som hjælpetekst, ikke som pris.

### 8.4 Trin 2 – `/forespoergsel/oversigt` og afsendelse

Oversigt over valg, dato eller »hvornår«, postnummer, service, gæster/borde eller områder/skift, kendte priser og »Det kræver et tilbud«. Kontakt: navn, mail, telefon, **virksomhed** (påkrævet, når der er et forslag til virksomhed; ellers valgfri), besked, accept. Knap: **»Send forespørgsel«**.

- Forespørgslen gemmes i databasen, **før** kvitteringen vises.
- **Fejl ved afsendelse** (databasen fejler): oversigten vises igen (HTTP 503) med »Forespørgslen blev ikke sendt. Dine valg er gemt – prøv igen om lidt«; kurv og kontaktoplysninger er bevaret. En mail, der ikke kan sendes, er ikke en fejl for kunden (forespørgslen er gemt); `mail_sent` sættes derefter.
- **Testtilstand:** Når der ikke er sat mail op (`SMTP_HOST` mangler), er `mailer.testMode = true`. Så vises tydeligt på oversigten og kvitteringen: »Testtilstand: Der er ikke sat mail op endnu. Forespørgslen gemmes, men der sendes ingen mail.« I admin vises det samme som et banner. Kvitteringen påstår kun, at der er sendt en kopi, når det er sandt.
- Ledighed tjekkes kun, når datoen er kendt (som i dag); er noget optaget, kan forespørgslen ikke sendes med de datoer.

### 8.5 Kvittering – `/forespoergsel/tak`

»Vi har modtaget din forespørgsel« + nummer. Forklar: »Vi vurderer nu opgaven: vi tjekker dato, lager og bemanding og vender tilbage med et tilbud – normalt inden for én hverdag. Der er ikke aftalt noget endnu.« Vis alt det sendte, inkl. »Det kræver et tilbud«.

### 8.6 Ordvalg (gælder overalt, også mails og admin)

»Min forespørgsel« (ikke »lejeforespørgsel«, ikke »kurv«) · knappen **»Føj til forespørgsel«** · **»Send forespørgsel«** · »Kræver tilbud« (ikke »Beregnes«) · »Pris efter aftale« · »Lejeperiode efter aftale« · »Eksempelpris inkl. moms«.

## 9. Administration

- **Opsætninger:** flere anledninger (afkrydsning) + primær; antal borde; søgeord; tilvalg med tekst, antal pr. valg, »dækker ekstra borde« og »kan vælges op til«. Pris og dage må være 0.
- **Produkter:** søgeord; pris og dage må være 0.
- **Anledninger:** gruppe (de fem + »ingen«).
- **Forside:** sæsonvalg som i dag + upload af forsidens store billede (`hero_image`).
- **Inspiration:** guides (liste, opret, ret, slet; billede, trin, tilknyttet pakke/produkt).
- **Erhverv:** de 12 galleribilleder (upload, billedtekst, tilknyttet pakke) og sæsonaftalens regneeksempel (`agreement_price`, `agreement_areas`, `agreement_shifts`).
- **Indstillinger:** nye felter (`service_area`, `about_text`, `date_change_note`, `return_note`) og afkrydsningen **»Priserne er godkendt«** (`prices_approved`).
- **Forespørgsler:** viser virksomhed, postnummer, gæster/borde, »hvornår«-tekst, service inkl. nedtagning, forslag til virksomhed og »Kræver tilbud«-mærker. En forespørgsel uden datoer kan få datoer sat (»Sæt lejeperiode«), og kan først bekræftes som booking med reservation, når den har datoer – medmindre den kun indeholder et forslag til virksomhed. Testtilstand vises som banner.

## 10. Erhverv, inspiration og informationssider

### 10.1 `/erhverv`

1. `<h1>` »Sæsonudsmykning til virksomheder« + kort intro + knappen **»Få forslag til min virksomhed«** (→ `#forslag`).
2. **Samme sted – fire sæsoner:** vælg område (Caféindgang · Butiksvindue · Reception) og sæson (Forår · Sommer · Efterår · Jul); det store billede og billedteksten skifter. Uden JavaScript vises alle billeder i rækker. Er der en pakke til billedet: »Se opsætningen«. Tastaturbetjening og `aria-pressed`/faner.
3. **Engangsudsmykning eller sæsonaftale?** – sammenligningstabel:

   | | Engangsudsmykning | Sæsonaftale |
   |---|---|---|
   | Antal områder | Ét område pr. opsætning | Op til `agreement_areas` områder |
   | Årlige skift | Ét – til den sæson, I vælger | `agreement_shifts` årlige skift |
   | Inkluderet service | Selvafhentning. Levering, opsætning og nedtagning kan tilkøbes | Lokal levering og opsætning i aftalt omfang |
   | Prisgrundlag | Pris pr. opsætning og lejeperiode – fra <billigste erhvervspakke> | Fast pris pr. måned – regneeksempel: `agreement_price` kr. pr. måned |

   Beløbene mærkes »Eksempelpris inkl. moms«.
4. **Formularen `#forslag`:** type sted, antal områder, hvilke sæsoner (alle fire valgt fra start) → knap **»Få forslag til min virksomhed«** (`POST /forespoergsel/aftale`). Hjælpetekst: »Det er uforpligtende. I får et tilbud, før noget er aftalt.«
5. **Lej en enkelt sæson:** erhvervspakkerne som kort.
6. Link til guiden om caféindgangen og til kontakt.

### 10.2 `/praktisk-info`

Afsnit med faste id’er: `betaling`, `depositum`, `levering` (inkl. serviceområde), `afhentning`, `opsaetning` (opsætning og nedtagning), `returnering`, `aendring-af-dato`. Teksterne kommer fra indstillingerne. Standard for `date_change_note`: »Skriv eller ring så tidligt som muligt, hvis datoen ændrer sig. Er pynten ledig på den nye dato, flytter vi gerne bookingen. De præcise vilkår står i dit tilbud.« Standard for `return_note`: »Du afleverer pynten samme sted, som du hentede den, på den sidste dag i lejeperioden. Har vi leveret, henter vi den igen efter aftale. Tør jord og sne af, og pak pynten i de kasser, den kom i.«

### 10.3 `/om-os`

`settings.about_text`, standard: »Lys og Løjer er et lokalt firma i Roskilde. Vi udlejer dekorationer, styler private fester og laver sæsonudsmykning til virksomheder.\n\nDu sender en forespørgsel. Vi tjekker dato, lager og bemanding og vender tilbage med et tilbud. Først når du har sagt ja, er der en aftale.« Ingen opdigtet historie, ingen udtalelser. Links til Kontakt og Praktisk info.

### 10.4 `/inspiration` og `/inspiration/<slug>`

Liste med guidekort. Guideside: billede (med »Inspiration«-mærke), `<h1>`, intro, nummererede trin, »Det skal du bruge« med den tilknyttede pakke og **dens dele** (hver med link) eller det tilknyttede produkt, og et link videre (pakken, pakkefinderen eller `/erhverv#forslag`).

## 11. Kodeopdeling og ejerskab

For at flere kan arbejde samtidig, deles ruterne: `src/routes/public.js` samler `src/routes/site.js` (forside, om os, praktisk info, kontakt, robots), `src/routes/katalog.js` (`/pynt`, `/opsaetninger`, sammenlign), `src/routes/forespoergsel.js`, `src/routes/soeg.js`, `src/routes/fest.js`, `src/routes/erhverv.js`, `src/routes/inspiration.js`. Nye moduler: `src/search.js`, `src/finder.js`. Fælles testhjælpere i `test/helpers.js`; nye tests i egne filer pr. område. `public/css/site.css` har ét afsnit pr. område med en tydelig overskriftskommentar.

## 12. Test

`npm test` (node:test + supertest) skal dække: de tre forløb fra start til slut; søgekravene i 6.4; søgning uden resultater; ugyldig dato (pakkeside, produktside, forespørgsel); fejl ved afsendelse med bevarede valg; testtilstand; »Pris efter aftale«/»Lejeperiode efter aftale«; prismærket før/efter godkendelse; opgradering af en version 2-database uden at miste egne rettelser; alle nye sider svarer 200 med dansk titel. Dertil gennemgås siderne i en rigtig browser på mobilbredde (390 px) og computer.

## 13. Overladt til den, der bygger

Præcis opsætning og mikrotekster inden for ordvalget i 8.6; illustrationernes streg; hvordan trin i guides skrives; små hjælpetekster i admin.
