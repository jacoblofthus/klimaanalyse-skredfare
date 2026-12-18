"""Henter NVE-vinddata (GridTimeSeries) for ett punkt og lagrer dem i data/nve-punkter/.

Bruk: python3 verktoy/hent_nve_punkt.py NORD OST
Kjøres av arbeidsflyten «Hent NVE-vind for punkt» (.github/workflows/hent-nve-punkt.yml).
Filnavnet er seNorge-cellen punktet ligger i (1 × 1 km), slik at alle punkter i samme celle bruker samme fil.
NVE plasserer et punkt på en cellegrense i cellen under/til venstre: cellenummer = ceil(koordinat / 1000).
"""
import datetime as dt, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from felles import hent_json, skriv_json

TEMAER = ["windDirection10m24h06", "windSpeed10m24h06", "rrl"]
START, SLUTT = "2013-01-01", "2025-12-31"
ROT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAPPE = os.path.join(ROT, "data", "nve-punkter")


def celle(nord, ost):
    return math.ceil(nord / 1000), math.ceil(ost / 1000)


def filnavn(nord, ost):
    n, e = celle(nord, ost)
    return f"N{n}_E{e}.json"


def main(nord, ost):
    if not (6_400_000 <= nord <= 7_960_000 and -100_000 <= ost <= 1_120_000):
        sys.exit(f"Punktet N {nord} Ø {ost} ligger utenfor Norge (UTM sone 33).")
    filer = {}
    for t in TEMAER:
        d = hent_json(f"https://gts.nve.no/api/GridTimeSeries/{ost}/{nord}/{START}/{SLUTT}/{t}.json")
        if not d or not isinstance(d.get("Data"), list) or not d["Data"]:
            sys.exit(f"NVE ga ingen data for {t} i N {nord} Ø {ost}.")
        filer[t] = {k: d.get(k) for k in ("Theme", "StartDate", "EndDate", "NoDataValue", "X", "Y", "Altitude", "Data")}
    n, e = celle(nord, ost)
    ut = {"celle": {"nord": n, "ost": e}, "bestilt_for": {"nord": nord, "ost": ost},
          "hentet": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
          "kilde": "NVE GridTimeSeries (gts.nve.no)", "periode": [START, SLUTT], "filer": filer}
    sti = os.path.join(MAPPE, filnavn(nord, ost))
    skriv_json(sti, ut)
    # oversikt over bestilte celler (vises i kartet)
    oversikt_sti = os.path.join(MAPPE, "oversikt.json")
    try:
        import json
        oversikt = json.load(open(oversikt_sti, encoding="utf-8"))
    except (OSError, ValueError):
        oversikt = {"celler": {}}
    oversikt["celler"][f"N{n}_E{e}"] = {"nord": nord, "ost": ost, "hentet": ut["hentet"], "moh": filer[TEMAER[0]].get("Altitude")}
    skriv_json(oversikt_sti, oversikt)
    print(f"Lagret {sti} ({sum(len(f['Data']) for f in filer.values())} verdier).")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        nord, ost = (int(round(float(a.replace(" ", "").replace(",", ".")))) for a in sys.argv[1:3])
    except ValueError:
        sys.exit("Nord og øst må være tall (UTM sone 33, meter).")
    main(nord, ost)
