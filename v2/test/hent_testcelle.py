#!/usr/bin/env python3
"""Henter en ekte MET-punktserie (seNorge, thredds.met.no) for testcellen og lagrer
v2/test/fikstur/met_testcelle.json.

Testcellen er N 6870000 Ø 262000 (UTM33). Cellen og indeksene er de samme som
data_met.js beregner: ci = ceil(ost/1000) - 1, cj = ceil(nord/1000) - 1,
x = ci + 75, y (seNorge_2018, nord først) = 7999 - cj, y (seNorge_snow, sør først) = cj - 6450.

Variabler: rr, tg (seNorge_2018 Archive), sd, fsw, sdfsw, qtt, qsw (seNorge_snow), 1958–2025,
og høyden (geoinfo). Rensingen er den samme som i data_met.js. Verdiene avrundes til 0,1.

Bruk: python3 v2/test/hent_testcelle.py
"""
import json
import math
import os
import ssl
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

NORD, OST = 6870000, 262000
FRA, TIL = 1958, 2025
MET = "https://thredds.met.no/thredds/dodsC/senorge"
SNO = {"sd": ("sd", "snow_depth"), "fsw": ("fsw", "snow_amount"), "sdfsw": ("sdfsw", "snow_depth"),
       "qtt": ("qtt", "runoff_amount"), "qsw": ("qsw", "snow_melt")}
UT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fikstur", "met_testcelle.json")

ci, cj = math.ceil(OST / 1000) - 1, math.ceil(NORD / 1000) - 1
X, YN, YS = ci + 75, 7999 - cj, cj - 6450
CTX = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE") or None)


def dager(y):
    return 366 if (y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)) else 365


def hent(url):
    url = url.replace("[", "%5B").replace("]", "%5D")
    feil = None
    for k in range(5):
        try:
            with urllib.request.urlopen(url, timeout=120, context=CTX) as r:
                return r.read().decode("utf-8")
        except Exception as e:  # nytt forsøk ved nettfeil
            feil = e
            time.sleep(2 * (k + 1))
    raise RuntimeError(f"{url}: {feil}")


def les_ascii(tekst, var):
    """Leser verdiene for var fra et DAP .ascii-svar (Grid: første blokk er dataene)."""
    i = tekst.index(var + "." + var) if (var + "." + var) in tekst else tekst.index(var + "[")
    blokk = tekst[i:].split("\n\n")[0]
    linjer = blokk.split("\n")[1:]
    ut = []
    for l in linjer:
        deler = l.split(",")
        if len(deler) < 2:
            continue
        ut.extend(float(v) for v in deler[1:])
    return ut


def jobb(oppgave):
    navn, y = oppgave
    L = dager(y)
    if navn == "arkiv":
        s = f"[0:1:{L - 1}][{YN}:1:{YN}][{X}:1:{X}]"
        t = hent(f"{MET}/seNorge_2018/Archive/seNorge2018_{y}.nc.ascii?rr{s},tg{s}")
        return y, {"rr": les_ascii(t, "rr"), "tg": les_ascii(t, "tg")}
    mappe, v = SNO[navn]
    s = f"[0:1:{L - 1}][{YS}:1:{YS}][{X}:1:{X}]"
    t = hent(f"{MET}/seNorge_snow/{mappe}/{mappe}_{y}.nc.ascii?{v}{s}")
    verdier = les_ascii(t, v)
    assert len(verdier) == L, (navn, y, len(verdier))
    return y, {navn: verdier}


def gyldig(v):
    return v > -900 and v < 1e20


def main():
    aar = list(range(FRA, TIL + 1))
    oppgaver = [("arkiv", y) for y in aar] + [(k, y) for k in SNO for y in aar]
    per = {y: {} for y in aar}
    with ThreadPoolExecutor(max_workers=8) as ex:
        for n, (y, d) in enumerate(ex.map(jobb, oppgaver), 1):
            per[y].update(d)
            if n % 50 == 0:
                print(f"{n}/{len(oppgaver)}", file=sys.stderr)
    hoyde = les_ascii(hent(f"{MET}/geoinfo/seNorge2018_dem_UTM33.nc.ascii?elevation[{YN}:1:{YN}][{X}:1:{X}]"), "elevation")[0]

    navn = ["rr", "tg", *SNO]
    serier = {k: [] for k in navn}
    for y in aar:
        for k in navn:
            assert len(per[y][k]) == dager(y), (k, y)
            serier[k].extend(per[y][k])
    ut = {k: [] for k in navn}
    for i in range(len(serier["rr"])):
        v = {k: serier[k][i] for k in navn}
        if not gyldig(v["rr"]):
            for k in navn:
                ut[k].append(None)
            continue
        if not gyldig(v["tg"]):
            v["tg"] = None
        if v["sd"] >= 6000:
            v["sd"] = 0
        if v["fsw"] >= 250:
            v["fsw"] = 0
        if v["sdfsw"] >= 6000:
            v["sdfsw"] = 0
        for k in ("qtt", "qsw"):
            if not gyldig(v[k]):
                v[k] = None
        for k in navn:
            ut[k].append(None if v[k] is None else round(v[k], 1))
    data = {
        "kilde": "MET Norway, seNorge_2018 (rr, tg) og seNorge_snow (sd, fsw, sdfsw, qtt, qsw), thredds.met.no",
        "nord": NORD, "ost": OST, "ci": ci, "cj": cj, "t0": "1958-01-01",
        "alt": round(hoyde), "dager": len(ut["rr"]), "serier": ut,
    }
    with open(UT, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"Lagret {UT} ({os.path.getsize(UT) / 1e6:.1f} MB, {len(ut['rr'])} døgn, høyde {round(hoyde)} moh.)", file=sys.stderr)


if __name__ == "__main__":
    main()
