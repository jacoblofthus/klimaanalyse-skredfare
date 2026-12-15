# Klimaanalyse skredfare, versjon 2: design

Dato: 15.12.2026. Status: godkjent 15.12.2026 med endret regel for fakta og tolkning (kap. 3).

## 1 Hensikt

Versjon 1 leverer et ferdig klimakapittel på kort tid. Det gjør verktøyet utsatt for passiv bruk. Fagpersoner velger verdien i cellen der koordinaten ligger uten å se på spennet i cellene rundt, og de limer inn figurer og tall uten å ta stilling til hva de betyr for skredfarevurderingen. Fordi alt går fort og ser ferdig ut, får brukeren ikke eierskap til valgene.

Versjon 2 skal få brukeren til å ta aktive valg der vurderingen skjer. Den skal vise bare det som er relevant for skredtypene i prosjektet, og den skal bare skrive fakta. All vurdering skriver brukeren selv.

## 2 Mål, ikke-mål og anti-mål

**Mål**
- Brukeren tar stilling til representativ celle eller celler for løsneområdet, og begrunner valget.
- Brukeren formulerer en forventning før hver figur vises, og en vurdering etterpå.
- Innhold og datahenting styres av valgte skredtyper.
- Kapittelet kan eksporteres helt eller tema for tema, også før alt er vurdert. Det som ikke er vurdert, er synlig.
- Alle kilder har direkte lenke, både ved hvert tema og samlet.

**Ikke-mål**
- Gjøre datahenting eller beregning tregere.
- Server, mellomtjeneste eller innlogging.
- Automatisk vind for nye punkter. Vind hentes manuelt via NVE-lenker som i versjon 1.
- Indikatorer for grovkornet snø og tele.
- Terskelverdier for sørpeskred. Slike finnes ikke (Jaedicke mfl. 2022, kap. 4.2).
- Vurderende tekst skrevet av verktøyet.

**Anti-mål** (fiasko selv om alt virker)
- Et kapittel som ser ferdig og profesjonelt ut uten at brukeren har tenkt.
- Friksjon som bare irriterer: krav om utfylling der det ikke er en reell vurdering å gjøre.

## 3 Rammer

- Statisk side på GitHub Pages: `https://jacoblofthus.github.io/klimaanalyse-skredfare/v2/`. Den skal også kunne lastes ned og åpnes som én HTML-fil. Ingen installasjon, og den skal virke i Edge.
- Versjon 1 (rot i repoet) endres ikke.
- Bokmål. Statens vegvesens stil: nøkternt, tall og SI-enheter.
- **Bare fakta skrives av verktøyet**: tall, datakilder, periode, metode og hva figuren viser. Om en setning er fakta eller tolkning, avgjøres av om den følger entydig av dataene eller av en oppgitt kilde. Ordvalget alene avgjør det ikke.
  - *Fakta, tillatt:* «Dominerende vindretning ved snøfall er SØ (31 % av døgn med nysnø)», fordi det er sektoren med størst andel og andelen oppgis. «Kritisk døgnnedbør etter Sandersen mfl. (1996), 8 % av årsnormal, er 96 mm», fordi det er knyttet til en oppgitt terskel.
  - *Tolkning, ikke tillatt:* at cellen er representativ for løsneområdet, at noe er tilstrekkelig eller lite eller stort i betydning, hva et funn betyr for skredfaren, og anbefalinger.
  - Når et slikt ord brukes, skal kriteriet eller kilden stå i samme setning.
- **Myk sperre:** Eksport er alltid mulig. Det som mangler forventning eller vurdering, vises som tydelig merkede hull i teksten og som en liste øverst i dokumentet.
- Data hentes bare fra kilder som tillater nettleserhenting (CORS): thredds.met.no, api01.nve.no, api.met.no og wms.geonorge.no.

## 4 Tilnærminger som ble vurdert

| | Beskrivelse | Fordel | Ulempe |
|---|---|---|---|
| A | Stegvis veiviser, én skjerm per trinn i fast rekkefølge | Umulig å hoppe over noe | Tungvint å justere ett tema. Tregt for erfarne brukere |
| **B (valgt)** | Arbeidsbok: tre faste starttrinn, deretter temakort i fri rekkefølge. Hvert kort går fra forventning til figur og fakta til vurdering | Aktive valg der vurderingen skjer. Lett å gå tilbake. Eksport per tema følger naturlig | Mer å bygge enn A |
| C | Versjon 1 med spørsmål lagt på | Raskest å lage | Alt vises fortsatt samtidig, så det løser ikke problemet |

Brukeren valgte B 15.12.2026.

## 5 Brukerflyt

```
┌─ Starttrinn (må gjøres i rekkefølge) ─────────────────────────────┐
│ 1 Prosjekt og skredtyper   2 Sikkerhetskrav   3 Løsneområde       │
└───────────────────────────────────────────────────────────────────┘
┌─ Temakort (bare for valgte skredtyper, fri rekkefølge) ──────────┐
│ [Tema]  ● forventning  ● figur og fakta  ○ vurdering   [Eksporter] │
│ [Tema]  ○ ikke startet                                [Eksporter] │
└───────────────────────────────────────────────────────────────────┘
Statuslinje: 4 av 9 temaer vurdert · 2 påbegynt · 3 ikke startet   [Eksporter kapittel]
```

### 5.1 Starttrinn 1: prosjekt og skredtyper
- Prosjektnavn (valgfritt) og punkt i kart eller koordinater (UTM33).
- Brukeren krysser av for skredtypene som skal vurderes: snøskred, sørpeskred, jord- og flomskred, steinsprang. Minst én må velges.
- Bare data for valgte skredtyper hentes (se kap. 7).

### 5.2 Starttrinn 2: sikkerhetskrav
- Krav etter N200:2024 (ÅDT-klasse) eller TEK17 (S1–S3). Valget gir scenarioets returperiode T.
- Fast faktatekst: T er returperioden for klimaverdien og er ikke årlig skredsannsynlighet.

### 5.3 Starttrinn 3: løsneområde
- Brukeren oppgir høyden på løsneområdet (fra–til, moh.).
- Kartet viser raster for relevant parameter: 3-døgns nysnø (snøskred), 3-døgns nedbør (sørpeskred, jord- og flomskred) eller døgnnedbør beregnet fra hentede data (jord- og flomskred).
- Brukeren **velger celler** ved å klikke i kartet. Det kan være én eller flere celler. Verktøyet viser verdi, høyde og spenn for de valgte cellene sammenlignet med alle cellene rundt.
- **Forventning først:** Før spennet vises, svarer brukeren på: «Tror du punktets celle ligger høyt, midt i eller lavt i spennet for cellene rundt?»
- Brukeren skriver en kort begrunnelse for cellevalget.
- **Bare for jord- og flomskred:** areal (km²) og helning på nedbørfeltet, og valg av varighet som brukeren mener er relevant (1–3 t, 6–24 t, 1–3 døgn) med begrunnelse. Faktatekst fra NVE ekstern rapport 11/2021 om kritisk varighet per region og om sammenhengen mellom feltstørrelse og responstid.
- Verdiene for de valgte cellene brukes videre i alle temakort.

### 5.4 Temakort
Hvert kort har fire tilstander: ikke startet → forventning gitt → figur vist → vurdert.
1. **Forventning:** Et fast spørsmål for temaet. Svaret er et valg, et tall eller kort fritekst.
2. **Figur og fakta:** Figuren vises først etter at forventningen er gitt. Brukeren kan også trykke «Hopp over forventning», og da merkes det i eksporten. Under figuren står automatisk faktatekst, kildelenker og forventningen sammen med det figuren viser.
3. **Vurdering:** Fritekst om hva funnet betyr for skredfarevurderingen. Feltet har en kort ledetekst, men ingen forhåndsutfylt tekst.
4. **Eksporter tema** som Word: figur, tabell, faktatekst, forventning og vurdering.

## 6 Temaer per skredtype

● vises som standard når skredtypen er valgt. ○ kan velges til.

| Tema | Snø | Sørpe | Jord/flom | Stein | Forventningsspørsmål (utkast) |
|---|---|---|---|---|---|
| 3-døgns nysnø: returverdier for T, 100, 1000 og 5000 år, med KI og høydekorreksjon | ● | ○ | | | «Hvor mange cm 3-døgns nysnø venter du for T år?» |
| Snødybde og snøsesong | ● | ● | ○ | | «Når starter og slutter snøsesongen her?» |
| Vind (manuell NVE-henting) | ● | | | | «Fra hvilken retning tror du snøfallet kommer?» |
| Døgnnedbør og vanntilførsel (QTT): returverdier og døgnverdier i % av årsnormal | ○ | ○ | ● | ○ | «Hvor mange mm på ett døgn venter du for T år?» |
| Døgn over terskel: METs gule nivå for regn per 24 t i området, og 8 % av årsnormal (Sandersen mfl. 1996) | | | ● | | «Hvor mange døgn per år tror du overstiger terskelen?» |
| Korttidsnedbør 1–6 t: brukeren legger inn IVF-verdi fra Norsk klimaservicesenter | | | ● | | – (verdien hentes av brukeren) |
| Vann på snø: QTT for døgn med snø på bakken, 1, 3 og 5 døgn, og andel regn mot smelting (QSW) | | ● | | | «Kommer de største hendelsene med regn eller med smelting?» |
| Nysnø fulgt av regn: hendelser der stor nysnøtilvekst ble fulgt av regn innen 3 døgn | ○ | ● | | | – |
| Årstid for de største hendelsene | | ● | ● | | «I hvilke måneder venter du de største hendelsene?» |
| Kjente regionale sørpeskredhendelser (1979, 1981, 2010) og rangering i cellens data | | ● | | | «Fanger cellen opp hendelsene?» |
| Varselhistorikk: NVE jordskred (kommune), MET regn og styrtregn (område), NVE snøskred med faregrad 4–5 og naturlig utløste skred (region) | ● | ● | ● | | «Hvor ofte tror du det har vært varslet her?» |
| Fryse-tine (antall nullgradspasseringer per år, fra døgntemperatur) | | | | ● | «Hvor mange nullgradspasseringer venter du per år?» |
| Vær ved kjente skredhendelser (som i versjon 1) | ○ | ○ | ○ | ○ | – |
| Framtidig klima: klimaprofiler for kommune og fylke, sørpeskredrapportens faktorer (tabell 2-1) som tekst, trender i dataene | ● | ● | ● | ● | «Hvilken endring tror du betyr mest for denne skredtypen her?» |

Romlig variasjon er en del av starttrinn 3 og ikke et eget kort.

### 6.1 Telleregler for varsler
- **Snøskred:** døgn per vinter (1.9.–31.8.) i varslingsregionen der faregraden er 4 eller 5 og minst ett skredproblem har `AvalTriggerSimpleName` = «Naturlig utløst». Fra og med vinteren 2012/13. Punkter utenfor A-regionene får teksten «ingen snøskredvarsling for området».
- **Jordskred:** døgn per år per aktsomhetsnivå 2–4 for kommunen, fra og med 2013. Eldre kommunenummer kobles til dagens kommuner. Faktatekst om at NVE ikke sender egne varsler når styrtregn er hovedårsaken (NVE 11/2021, kap. 2).
- **MET regn og styrtregn:** varsler hvis polygon dekker punktet, per år og nivå, fra januar 2019. Terskelen fra feltet `triggerLevel` i varslene for gult nivå regn (mm/24 t) brukes i temaet om døgn over terskel. Hvis det har vært flere terskler, vises alle med antall varsler.
- **Alle varsler:** fast faktatekst om at varsler gjelder region eller område, ikke skredløpet.

## 7 Data

| Data | Kilde | Hentes når |
|---|---|---|
| RR, TG | thredds.met.no seNorge_2018 | Alltid |
| SD, FSW, SDFSW | thredds.met.no seNorge_snow | Snø- eller sørpeskred valgt |
| QTT, QSW | thredds.met.no seNorge_snow | Sørpeskred eller jord- og flomskred valgt |
| Terrenghøyde | thredds.met.no geoinfo | Alltid |
| Landsraster 3-døgnsverdier (vinterår) | Innebygd fra versjon 1 | Alltid |
| Jordskredvarsler | api01.nve.no landslide | Jord/flom eller sørpe valgt |
| Snøskredvarsler | api01.nve.no avalanche | Snøskred valgt |
| Farevarsler regn og styrtregn | api.met.no metalerts archive | Jord/flom valgt |
| Kart | wms.geonorge.no | Alltid |
| Kommunegrenser, klimaprofiler | Innebygd fra versjon 1 | Alltid |
| Varslingsregioner snøskred (polygoner) | Innebygd, hentet fra NVE | Snøskred valgt |
| Vind | NVE via manuelle lenker | Hvis brukeren legger inn filene |

Svar mellomlagres i nettleseren i 30 døgn, som i versjon 1.

**Tidspunkt for henting:** Hentingen starter når starttrinn 1 er ferdig, for et vindu på 7 × 7 km rundt punktet, og fremdriften vises hele tiden. Brukeren kan gjøre starttrinn 2 og begynne på starttrinn 3 med landsrasteret mens hentingen pågår. Raster og verdier som krever hentede data, kommer når de er klare. Hvis brukeren velger celler utenfor vinduet, hentes et større vindu.

## 8 Lagring og eksport

- Arbeidet lagres automatisk i nettleseren per prosjekt: skredtyper, krav, valgte celler, forventninger, vurderinger og begrunnelser.
- **Prosjektfil:** Prosjektet kan lagres og åpnes som en JSON-fil, slik at arbeidet kan flyttes mellom PC-er eller deles med den som kvalitetssikrer.
- **Word-eksport,** enten hele kapittelet eller ett tema:
  - Øverst står en statusliste over hvilke temaer som er vurdert, hvilke som mangler vurdering og hvilke der forventningen ble hoppet over.
  - Brukerens forventning, begrunnelse og vurdering skrives inn som brukerens tekst. Det som mangler, vises som gul markering med teksten «[IKKE VURDERT]».
  - Kildeliste med lenker.

## 9 Kilder som skal lenkes

- N200:2024 (viewers.vegnorm.vegvesen.no) og TEK17 § 7-3 (dibk.no)
- NVE, Utredning av sikkerhet mot skred i bratt terreng (veiledere.nve.no)
- NVE rapport 22/2014 (ekstremverdier)
- NVE ekstern rapport 11/2021 (jord- og flomskred, klimaanalyse)
- Jaedicke, Kalsnes og Solheim (2022), Klima 2050 rapport 38 (sørpeskred)
- Sandersen mfl. (1996)
- Lussana mfl. (2019) seNorge_2018 og seNorge_snow (MET)
- Norsk klimaservicesenter: klimaprofiler og IVF-kurver
- NVE varsel-API, MET farevarsel-API og Kartverket

## 10 Mine valg (kan overstyres)

1. **Steinsprang** er tatt med som skredtype med temaene fryse-tine og døgnnedbør. Det er ikke diskutert.
2. **Korttidsnedbør** legges inn manuelt av brukeren fra IVF-kurver, fordi døgndata ikke kan gi 1–6 t. Spørsmålet om dette er godt nok er ikke besvart.
3. **«Snø på bakken»** betyr SD ≥ 5 cm. Grensen vises i faktateksten.
4. **Uavhengige hendelser** krever minst 5 døgn mellom hver, som i versjon 1.
5. **Forventningen kan hoppes over,** men det merkes i eksporten.
6. Prosjektfil som JSON.

## 11 Overlatt til den som bygger

- Visuell utforming innenfor stilen i versjon 1.
- Endelig ordlyd i forventningsspørsmål og ledetekster.
- Kode-oppdeling og gjenbruk fra versjon 1 (motor.js, rapport.js og raster).
