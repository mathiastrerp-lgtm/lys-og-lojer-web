# Pyntvognen – hjemmeside

Hjemmeside for Pyntvognen i Roskilde: udlejning af dekorationer til fest og erhverv, styling af private fester og sæsonudsmykning til virksomheder.

Forsiden har to indgange: **»Find pynt til min fest«** og **»Se løsninger til erhverv«**. Kunden kan starte med en færdig pakke, leje pynten enkeltvis eller søge med sine egne ord. Valgene samles i **»Min forespørgsel«**, og kunden trykker **»Send forespørgsel«**. Der er intet login. Teamet tjekker dato, lager og bemanding og sender et tilbud. Først når kunden har sagt ja, er der en aftale. Siden afgør aldrig selv, om noget kan bookes.

Den fulde beskrivelse af, hvad siden skal kunne, står i [`docs/superpowers/specs/2026-12-07-fest-erhverv-forespoergsel-design.md`](docs/superpowers/specs/2026-12-07-fest-erhverv-forespoergsel-design.md). Afsnit 15 rummer de beslutninger, der er truffet undervejs.

## Kom i gang

Kræver Node.js 22.13 eller nyere. Databasen er Nodes indbyggede SQLite, så der er intet ekstra at installere.

```bash
npm install
npm run dev          # http://localhost:3000 – admin på /admin med adgangskoden "admin"
npm test             # kører alle tests
```

På Windows kan du i stedet dobbeltklikke på `start.bat`. Den henter det nødvendige første gang, starter siden og åbner den i browseren. Luk vinduet for at stoppe siden.

Første gang oprettes en database i `data/` med demo-indhold (version 3):

- 8 anledninger i fem grupper
- 27 produkter
- 13 pakker
- 3 guides
- 12 billeder til erhvervssidens galleri

En database fra version 1 eller 2 opgraderes automatisk. Navne, tekster og priser, I selv har rettet, bliver ikke overskrevet, og demo-indhold, I har slettet, kommer ikke tilbage.

Uden mailopsætning kører siden i **testtilstand**: forespørgsler og beskeder gemmes, mails skrives som filer i `data/outbox`, og både kunden og teamet får det tydeligt at vide på siden.

## Sider

| Side | Adresse |
|---|---|
| Forside med to indgange, tre opsætninger, budget, sæson og guides | `/` |
| Pakker med filtre (budget, gruppe, inde/ude) | `/opsaetninger`, fx `/opsaetninger?budget=u1000&sted=ude` |
| Sammenlign 2–3 pakker | `/opsaetninger/sammenlign?p=…&p=…` |
| Pakke | `/opsaetninger/lille-festpakke`, med borde: `?borde=10` |
| Lej enkeltvis med filtre | `/pynt`, fx `/pynt?gruppe=fest&placering=indendoers` |
| Produkt | `/pynt/fotobaggrund` |
| Pakkefinder »Find pynt til min fest« | `/fest` |
| Erhverv: samme sted i fire sæsoner, engangsudsmykning eller sæsonaftale, »Få forslag til min virksomhed« | `/erhverv` |
| Inspiration og guides | `/inspiration`, fx `/inspiration/otte-konfirmationsborde` |
| Søgning (og søgeforslag som JSON) | `/soeg?q=…`, `/soeg/forslag?q=…` |
| Min forespørgsel → Oversigt → Kvittering | `/forespoergsel`, `/forespoergsel/oversigt`, `/forespoergsel/tak` |
| Praktisk info (betaling, depositum, levering, afhentning, opsætning, returnering, ændring af dato) | `/praktisk-info` |
| Om os (historien om Mathias, Kenneth og Benjamin og »Gå på opdagelse i pynten«), Kontakt | `/om-os`, `/kontakt` |
| Administration | `/admin` |

Disse gamle adresser sender videre:

- `/pakker` og `/pyntpakker/…` → `/opsaetninger/…`
- `/saadan-fungerer-det` → `/praktisk-info`

## Sådan virker de vigtigste dele

- **Søgning** forstår kundens egne ord, fx »lysbue«, »fotobaggrund«, »pynt til konfirmation« og »pynt til otte borde«. Den kender synonymer, bøjninger og talord. Ved »otte borde« løftes de pakker, der dækker antallet, og linket forvælger bord-tilvalget.
- **Pakkefinderen** spørger om anledning, sted, budget (som loft) og antal borde. Alle spørgsmål kan springes over. Mangler en pakke borde, regner finderen bord-tilvalget med (»Med 1 × To ekstra borddekorationer har du pynt til 10 borde«). Passer intet, siger den det og giver altid en vej videre.
- **Pakkesiden:**
  - »Det ser du på billedet« viser de enkelte dele, så kunden kan leje en enkelt del alene.
  - Tilvalg har antal, og kunden betaler kun for det ekstra.
  - Når kunden vælger en dato, kommer der en uforpligtende besked: »Ser ledig ud« eller »Ser optaget ud«. Knappen spærres aldrig.
- **Min forespørgsel:**
  - Kendte priser står for sig, og det, der kræver et tilbud, står for sig.
  - Kunden vælger dato eller »Jeg kender ikke datoen endnu«.
  - Kunden skriver postnummer og vælger afhentning eller levering, opsætning og nedtagning.
  - Private skriver antal gæster og borde. Et forslag til en virksomhed rummer i stedet steder, områder og sæsoner.
  - Forespørgslen gemmes, før kvitteringen vises. Går afsendelsen galt, bevares valgene, og kunden kan prøve igen.
- **Priser:** alle beløb er mærket **»Eksempelpris inkl. moms«**, indtil I sætter flueben ved »Priserne er godkendt« under Indstillinger. En pris eller lejeperiode på 0 vises som »Pris efter aftale« eller »Lejeperiode efter aftale«.
- **Billeder:** tegninger og billeder, I markerer som inspiration, får mærket **»Inspiration«**.

## Administration (`/admin`)

- **Forespørgsler:** I ser alle forespørgsler med varer, datoer, postnummer, gæster og borde, pakkefinderens valg og forslag til virksomheder. Mærket »Kræver tilbud« står ved det, der skal prissættes. Herfra kan I:
  - **sende tilbud** (levering, opsætning, nedtagning, samlet pris og en besked),
  - **bekræfte booking**, når kunden har sagt ja (med lagertjek),
  - **sætte eller rette lejeperioden**,
  - afslutte eller annullere.
- **Reservationer:** bekræftede bookinger og ledighed pr. produkt i en periode.
- **Produkter** og **Opsætninger:** priser, lejeperiode, lager, billeder med beskrivelse og »Mærk som inspiration«, søgeord, anledninger, borde og tilvalg (tekst, antal pr. valg, ekstra borde og højeste antal).
- **Forside og anledninger:** forsidens store billede, sæsonens plads og anledningernes gruppe, tekster og billeder.
- **Inspiration:** guides med billede, trin og tilknyttet pakke eller produkt.
- **Om os:** de tre afsnits tekster, stemningsbilledet øverst og billedet af jer tre. Indtil I uploader et foto af jer, vises et nærbillede af pynt.
- **Erhverv:** de 12 billeder i galleriet »Samme sted – fire sæsoner« og sæsonaftalens regneeksempel.
- **Beskeder:** henvendelser fra kontaktformularen.
- **Indstillinger:** forsidens overskrift, kontaktoplysninger, åbningstider, svartid, serviceområde, tekster om betaling, depositum, levering, returnering og ændring af dato, og »Priserne er godkendt«.

### Sådan undgås dobbeltbooking

Kun **bekræftede** (og afsluttede) forespørgsler reserverer pynt. For hver dag i perioden lægges de reserverede antal sammen, og pakker tæller med deres indhold. En forespørgsel kan ikke bekræftes, hvis den ville overstige lageret. Kunden kan altid sende en forespørgsel: ser noget optaget ud, foreslår I et alternativ.

## Drift

Se `.env.example` for miljøvariablerne. De vigtigste er:

- `ADMIN_PASSWORD`
- `SESSION_SECRET`
- `DATA_DIR`: en vedvarende disk med database og uploadede billeder; tag jævnligt backup af den
- SMTP-oplysningerne
- `MAIL_FROM`: afsender
- `NOTIFY_EMAIL`: modtager af nye forespørgsler

Testtilstanden slår fra af sig selv, når mailserver, afsender og modtager er sat.

## Før siden går live

Følgende er stadig pladsholdere eller mangler jeres godkendelse:

1. **Logo:** logoet ligger i `public/img/logo/`. Der er en mørk udgave til den hvide top (`pyntvognen.png`), en lys udgave til den grønne bund og administrationen (`pyntvognen-lys.png`) og vognen alene som ikon i browserfanen (`mark-…png`). Den oprindelige fil er `pyntvognen-original.webp`.
2. **Billeder:** tegningerne i `public/img/seed/` er illustrationer, ikke fotos. Upload egne fotos i admin, og fjern fluebenet »Mærk som inspiration«, når billedet viser jeres egen opsætning. Upload også et billede af jer tre under Admin → Om os.
3. **Kontaktoplysninger:** telefon, mail, adresse, CVR, åbningstider og svartid er tomme, indtil I udfylder dem under Indstillinger. Siden viser kun det, der er udfyldt.
4. **Priser:** gennemgå alle priser, lejeperioder og depositum, og sæt derefter flueben ved »Priserne er godkendt«.
5. **Mail:** sæt SMTP, afsender og modtager op, så testtilstanden slår fra.
6. **Gennemgang:** test hele forløbet på iPhone, Android og computer. Send en forespørgsel med levering, tjek at kunden får sin kvittering, og at I modtager alle oplysninger. Send et tilbud og bekræft bookingen i admin.
