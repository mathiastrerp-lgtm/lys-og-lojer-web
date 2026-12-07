# Lys og Løjer – hjemmeside

Hjemmeside for udlejning af pynt til jul, halloween, påske og fest. Kunden kan finde pynt, se lejeprisen for sin periode og sende en **lejeforespørgsel** fra mobilen. I bekræfter forespørgslen i administrationen, og først da reserveres pynten.

## Kom i gang

Kræver Node.js 22.13 eller nyere (databasen er Nodes indbyggede SQLite – intet ekstra at installere).

```bash
npm install
npm run dev          # http://localhost:3000 – admin på /admin med adgangskoden "admin"
npm test             # kører hele forløbet igennem automatisk
```

Første gang oprettes en database i `data/` med et demo-sortiment (14 produkter, 4 pyntpakker, 4 anledninger). Billederne er tegnede pladsholdere i `public/img/seed/` – udskift dem med rigtige fotos i admin.

## Sider

| Side | Adresse |
|---|---|
| Forside (skifter efter sæson) | `/` |
| Se pynten (filtrér på anledning og inde/ude) | `/pynt`, fx `/pynt?anledning=jul&placering=udendoers` |
| Produktside | `/pynt/oplyst-rensdyr` |
| Pyntpakker | `/pyntpakker`, `/pyntpakker/julehuset` |
| Min lejeforespørgsel → Oversigt → Tak | `/forespoergsel`, `/forespoergsel/oversigt`, `/forespoergsel/tak` |
| Sådan fungerer det | `/saadan-fungerer-det` |
| Kontakt | `/kontakt` |
| Administration | `/admin` |

## Administration (`/admin`)

- **Forespørgsler**: alle forespørgsler med produkter og datoer. Status: Modtaget, Bekræftet, Afsluttet, Annulleret. Ved bekræftelse kan I skrive pris for levering/opsætning, samlet pris og en besked, og sende bekræftelsen på mail.
- **Reservationer**: bekræftede bookinger og ledighed pr. produkt i en valgfri periode.
- **Produkter** og **Pyntpakker**: opret, ret priser, lager, billeder, mål, strøm og opsætning.
- **Forside og anledninger**: vælg forsidens sæson (automatisk efter dato eller fast), fremhævede produkter og pakker, billeder og tekster pr. anledning.
- **Beskeder**: henvendelser fra kontaktformularen.
- **Indstillinger**: kontaktoplysninger og tekster om betaling, depositum, levering og opsætning.

### Sådan undgås dobbeltbooking

Kun **bekræftede** (og afsluttede) forespørgsler reserverer pynt. For hver dag i perioden lægges de reserverede antal sammen – pakker tæller med deres indhold. En forespørgsel kan ikke bekræftes, hvis den ville overstige antallet på lager, og kunder kan ikke sende en forespørgsel på pynt, der allerede er optaget.

## Priser

Hvert produkt og hver pakke har en pris for op til et antal dage plus en pris pr. ekstra dag. Lejeperioden tæller både første og sidste dag. Depositum vises særskilt. Levering og opsætning vises som »Beregnes« og prissættes ved bekræftelsen.

## Drift

Se `.env.example` for miljøvariabler. Vigtigst: `ADMIN_PASSWORD`, `SESSION_SECRET`, `DATA_DIR` (vedvarende disk – her ligger database og uploadede billeder) og SMTP-oplysninger. Uden SMTP gemmes mails som `.eml`-filer i `DATA_DIR/outbox`, så forløbet kan testes uden mailserver. Tag jævnligt backup af `DATA_DIR`.

## Før siden går live

Test hele forløbet på iPhone, Android og computer: vælg flere produkter, skift datoer, send en forespørgsel med levering, tjek at kunden får sin mail, og at I modtager alle oplysninger. Bekræft derefter forespørgslen i admin, og tjek at bekræftelsesmailen kommer frem.
