# Klimaanalyse skredfare

Testversjon av et verktøy for klimaanalyse til skredfarevurderinger, basert på seNorge-data (MET Norway/NVE). Bygget etter samme metode som NVE AV-Klima, med tillegg for romlig variasjon (forhåndsberegnet raster for hele landet), sikkerhetskrav etter N200:2024 og TEK17, og eksport av klimakapittel til Word.

Åpne siden: https://jacoblofthus.github.io/klimaanalyse-skredfare/

Siden henter klimadata direkte fra thredds.met.no og kart fra Kartverket (wms.geonorge.no). Bruksveiledning står i `OPPSETT.txt`.

Data: seNorge_2018 og seNorge_snow (MET Norway, CC BY 4.0), NVE GridTimeSeries (NLOD), Kartverket (CC BY 4.0), Norsk klimaservicesenter.

Status: test. Verdiene er ikke kvalitetssikret for bruk i dimensjonering uten faglig vurdering.
