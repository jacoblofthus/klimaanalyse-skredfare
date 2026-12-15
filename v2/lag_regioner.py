"""Bygger src/data/snoskredregioner.json: {kommunenr: [regionId]} for snøskredvarslingens A-regioner.
Henter Detail for hver kjente regions-id for én uke og leser MunicipalityList. Kjøres sjelden, for hånd."""
import json, os, urllib.request
HER = os.path.dirname(os.path.abspath(__file__))
UA = "klimaanalyse-skredfare/2 github.com/jacoblofthus/klimaanalyse-skredfare"
URL = "https://api01.nve.no/hydrology/forecast/avalanche/v6.3.0/api/AvalancheWarningByRegion/Detail/{r}/1/2023-12-01/2023-12-07"

def hent(r):
    req = urllib.request.Request(URL.format(r=r), headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=120) as f:
            d = json.load(f)
    except Exception:
        return None
    return d if isinstance(d, list) and d else None

kart = {}
for r in range(3001, 3051):
    d = hent(r)
    if not d or d[0].get("RegionTypeName") != "A":
        continue
    for k in d[0]["MunicipalityList"]:
        kart.setdefault(k["Id"].zfill(4), []).append(r)
    print(r, d[0]["RegionName"], len(d[0]["MunicipalityList"]))
kart = {k: sorted(set(v)) for k, v in sorted(kart.items())}
with open(os.path.join(HER, "src/data/snoskredregioner.json"), "w", encoding="utf-8") as f:
    json.dump(kart, f, separators=(",", ":"), ensure_ascii=False)
print(len(kart), "kommuner")
