# Klimaanalyse skredfare

Testversjon av et verktøy for klimaanalyse til skredfarevurderinger, basert på seNorge-data (MET Norway/NVE). Bygget etter samme metode som NVE AV-Klima, med tillegg for romlig variasjon (forhåndsberegnet raster for hele landet), sikkerhetskrav etter N200:2024 og TEK17, og eksport av klimakapittel til Word.

Åpne siden: https://jacoblofthus.github.io/klimaanalyse-skredfare/

Siden henter klimadata direkte fra thredds.met.no og kart fra Kartverket (wms.geonorge.no). Bruksveiledning står i `OPPSETT.txt`.

Data: seNorge_2018 og seNorge_snow (MET Norway, CC BY 4.0), NVE GridTimeSeries (NLOD), Kartverket (CC BY 4.0), Norsk klimaservicesenter.

## Data hentet av GitHub Actions

NVE og MET Frost tillater ikke at nettleseren henter data direkte. Disse dataene hentes derfor av arbeidsflyter i `.github/workflows/` og legges i `data/`:

- **Hent NVE-vind for punkt** (`hent-nve-punkt.yml`): startes manuelt med nord og øst (UTM 33). Lagrer NVE-vind 2013–2025 for seNorge-cellen i `data/nve-punkter/`. Versjon 2 laster filen automatisk for punktet.
- **Oppdater værstasjoner (Frost)** (`frost-stasjoner.yml`): kjøres den 2. hver måned. Lagrer sammendrag av vind, nedbør og snødybde for norske stasjoner i `data/frost/stasjoner.json`. Krever GitHub Secret `FROST_CLIENT_ID`.

Skriptene ligger i `verktoy/` og bruker bare Pythons standardbibliotek.

Status: test. Verdiene er ikke kvalitetssikret for bruk i dimensjonering uten faglig vurdering.
