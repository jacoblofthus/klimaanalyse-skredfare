"""Henter stasjonsdata fra MET Frost for alle norske stasjoner og lagrer et sammendrag i data/frost/stasjoner.json.

Bruk: FROST_CLIENT_ID=... python3 verktoy/hent_frost.py [--bare SN13420,SN8450]
Kjøres av arbeidsflyten «Oppdater værstasjoner (Frost)» (.github/workflows/frost-stasjoner.yml).

Per stasjon:
- vind: timesverdier 10 m (eller nærmeste nivå) 2013–2025, fordelt på 8 retninger og 4 vindstyrkeklasser,
  for alle timer og for vinterhalvåret (oktober–april).
- nedbør: største døgnnedbør og 3-døgnsnedbør per vinterår (bare vinterår med minst 330 døgn med data).
- snø: største snødybde per vinterår (minst 150 døgn med data).
Vinterår er september–august, navngitt etter året det slutter (som i verktøyet). Vinteråret som pågår, tas ikke med.
Bare tidsserier med minst 5 år (vind) eller 10 år (nedbør, snø) tas med.
"""
import collections, datetime as dt, math, os, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from felles import hent_json, skriv_json

F = "https://frost.met.no"
ROT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UT = os.path.join(ROT, "data", "frost", "stasjoner.json")
VIND_FRA, VIND_TIL = "2013-01-01", "2026-01-01"
GRENSER = [0, 4, 8, 12]           # m/s, klasser 0–4, 4–8, 8–12, ≥ 12
NEDBOR = "sum(precipitation_amount P1D)"
SNO = "surface_snow_thickness"
ID = os.environ.get("FROST_CLIENT_ID", "").strip()


def q(s):
    from urllib.parse import quote
    return quote(s, safe=",:()/")


def vinteraar(d):
    return int(d[:4]) + (1 if int(d[5:7]) >= 9 else 0)


def ferdig(y):
    i_dag = dt.date.today()
    return y < i_dag.year or (y == i_dag.year and i_dag.month >= 9)


def stasjonsliste():
    d = hent_json(f"{F}/sources/v0.jsonld?types=SensorSystem&country=NO&fields=id,name,masl,geometry", ID)
    ut = {}
    for s in d["data"]:
        g = (s.get("geometry") or {}).get("coordinates")
        if g:
            ut[s["id"]] = {"id": s["id"], "navn": s.get("name", s["id"]).title(), "moh": s.get("masl"),
                           "lon": round(g[0], 5), "lat": round(g[1], 5)}
    return ut


def tilgjengelig():
    d = hent_json(f"{F}/observations/availableTimeSeries/v0.jsonld?elements={q('wind_speed,wind_from_direction,' + NEDBOR + ',' + SNO)}"
                  "&fields=sourceId,elementId,validFrom,validTo,timeResolution,timeOffset,level", ID)
    serier = collections.defaultdict(list)
    for x in d["data"]:
        serier[(x["sourceId"].split(":")[0], x["elementId"])].append(x)
    return serier


def spenn(lst, oppl, fra=None):
    """Antall år serien dekker (innen perioden fra…i dag) for gitt tidsoppløsning."""
    best = 0
    for x in lst:
        if x["timeResolution"] != oppl:
            continue
        a = max(x["validFrom"][:10], fra or "0000")
        b = (x.get("validTo") or dt.date.today().isoformat())[:10]
        if b > a:
            best = max(best, (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days / 365.25)
    return best


def observasjoner(sn, elementer, fra, til, oppl, ekstra=""):
    d = hent_json(f"{F}/observations/v0.jsonld?sources={sn}&elements={q(elementer)}&referencetime={fra}/{til}"
                  f"&timeresolutions={oppl}{ekstra}&fields=referenceTime,elementId,value,level,timeOffset", ID)
    return (d or {}).get("data", [])


def vind(sn):
    """Vindrose (8 retninger × 4 klasser) for alle timer og vinterhalvåret."""
    dd, ff, nivaa = {}, {}, collections.Counter()
    a = dt.date.fromisoformat(VIND_FRA)
    while a.isoformat() < VIND_TIL:   # bolker på 4 år (Frost gir maks 100 000 observasjoner per kall)
        b = min(dt.date(a.year + 4, 1, 1), dt.date.fromisoformat(VIND_TIL))
        for o in observasjoner(sn, "wind_from_direction,wind_speed", a.isoformat(), b.isoformat(), "PT1H"):
            t = o["referenceTime"][:13]
            for x in o["observations"]:
                lv = (x.get("level") or {}).get("value")
                if lv not in (None, 10):
                    continue
                m = dd if x["elementId"] == "wind_from_direction" else ff
                if t not in m:
                    m[t] = x["value"]
                    nivaa[lv] += 1
        a = b
    tider = sorted(set(dd) & set(ff))
    if len(tider) < 5 * 365 * 24 * 0.5:
        return None

    def rose(utvalg):
        tab = [[0] * 8 for _ in GRENSER]
        n = 0
        for t in utvalg:
            r, s = dd[t], ff[t]
            if r is None or s is None or s < 0:
                continue
            j = int(((r % 360) + 22.5) // 45) % 8
            k = max(i for i, g in enumerate(GRENSER) if s >= g)
            tab[k][j] += 1
            n += 1
        return n, [[round(100 * v / n, 2) for v in rad] for rad in tab] if n else None

    n_alle, alle = rose(tider)
    n_vinter, vinter = rose([t for t in tider if int(t[5:7]) in (10, 11, 12, 1, 2, 3, 4)])
    fart = [ff[t] for t in tider if ff[t] is not None and ff[t] >= 0]
    return {"nivaa_m": 10, "fra": tider[0][:10], "til": tider[-1][:10], "timer": n_alle, "snitt": round(sum(fart) / len(fart), 1),
            "grenser": GRENSER, "alle": alle, "timer_vinter": n_vinter, "vinter": vinter}


def nedbor_sno(sn, har_nedbor, har_sno):
    el = ",".join(e for e, h in ((NEDBOR, har_nedbor), (SNO, har_sno)) if h)
    rr, sd = {}, {}
    # bolker på 20 år, så svarene ikke blir for store (store svar ble brutt underveis)
    for a in range(1957, dt.date.today().year + 1, 20):
        til = min(dt.date(a + 20, 1, 1), dt.date.today()).isoformat()
        for o in observasjoner(sn, el, f"{a}-01-01", til, "P1D"):
            dag = o["referenceTime"][:10]
            for x in o["observations"]:
                m = rr if x["elementId"] == NEDBOR else sd
                if dag not in m and x.get("value") is not None and x["value"] >= 0:
                    m[dag] = x["value"]
    ut = {}
    if rr:
        dager = sorted(rr)
        per_aar = collections.defaultdict(list)
        for d in dager:
            per_aar[vinteraar(d)].append(d)
        m1, m3 = {}, {}
        rekord1, rekord3 = (None, None), (None, None)
        for y, ds in per_aar.items():
            if len(ds) < 330 or not ferdig(y):
                continue
            v1 = max(ds, key=lambda d: rr[d])
            m1[y] = round(rr[v1], 1)
            if rekord1[0] is None or rr[v1] > rekord1[0]:
                rekord1 = (round(rr[v1], 1), v1)
            # 3-døgnssum: tre påfølgende døgn med data
            best = (None, None)
            for d in ds:
                d0 = dt.date.fromisoformat(d)
                f = [(d0 - dt.timedelta(days=i)).isoformat() for i in (1, 2)]
                if all(x in rr for x in f):
                    s = rr[d] + rr[f[0]] + rr[f[1]]
                    if best[0] is None or s > best[0]:
                        best = (s, d)
            if best[0] is not None:
                m3[y] = round(best[0], 1)
                if rekord3[0] is None or best[0] > rekord3[0]:
                    rekord3 = (round(best[0], 1), best[1])
        if len(m1) >= 10:
            ut["nedbor"] = {"fra": dager[0], "til": dager[-1], "aarsmaks1": m1, "aarsmaks3": m3,
                            "maks1": list(rekord1), "maks3": list(rekord3)}
    if sd:
        per = collections.defaultdict(list)
        for d in sd:
            per[vinteraar(d)].append(d)
        vm, rekord = {}, (None, None)
        for y, ds in per.items():
            if len(ds) < 150 or not ferdig(y):
                continue
            v = max(ds, key=lambda d: sd[d])
            vm[y] = round(sd[v])
            if rekord[0] is None or sd[v] > rekord[0]:
                rekord = (round(sd[v]), v)
        if len(vm) >= 10:
            ut["sno"] = {"fra": min(sd), "til": max(sd), "vintermaks": vm, "maks": list(rekord)}
    return ut


def behandle(sn, info, serier):
    s = dict(info)
    if spenn(serier.get((sn, "wind_speed"), []), "PT1H", VIND_FRA) >= 5 and spenn(serier.get((sn, "wind_from_direction"), []), "PT1H", VIND_FRA) >= 5:
        v = vind(sn)
        if v:
            s["vind"] = v
    har_rr = spenn(serier.get((sn, NEDBOR), []), "P1D") >= 10
    har_sd = spenn(serier.get((sn, SNO), []), "P1D") >= 10
    if har_rr or har_sd:
        s.update(nedbor_sno(sn, har_rr, har_sd))
    return s if any(k in s for k in ("vind", "nedbor", "sno")) else None


def main():
    if not ID:
        sys.exit("Mangler FROST_CLIENT_ID (miljøvariabel / GitHub Secret).")
    bare = sys.argv[sys.argv.index("--bare") + 1].split(",") if "--bare" in sys.argv else None
    st, serier = stasjonsliste(), tilgjengelig()
    kandidater = [sn for sn in st if (bare is None or sn in bare)
                  and any((sn, e) in serier for e in ("wind_speed", NEDBOR, SNO))]
    print(f"{len(st)} norske stasjoner, {len(kandidater)} med vind, nedbør eller snødybde.", flush=True)
    ut, feil = [], []

    def jobb(sn):
        try:
            return behandle(sn, st[sn], serier)
        except Exception as e:          # én stasjon som feiler, stopper ikke resten
            feil.append(f"{sn}: {e}")
            return None
    with ThreadPoolExecutor(6) as ex:
        for i, r in enumerate(ex.map(jobb, kandidater), 1):
            if r:
                ut.append(r)
            if i % 100 == 0:
                print(f"{i}/{len(kandidater)}", flush=True)
    ut.sort(key=lambda s: s["id"])
    skriv_json(UT, {"hentet": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
                    "kilde": "MET Norge, Frost (frost.met.no), CC BY 4.0", "stasjoner": ut, "feil": feil[:50]})
    print(f"Lagret {UT}: {len(ut)} stasjoner "
          f"({sum('vind' in s for s in ut)} med vind, {sum('nedbor' in s for s in ut)} med nedbør, {sum('sno' in s for s in ut)} med snødybde), {len(feil)} feil.")
    if len(feil) > len(kandidater) / 4:
        sys.exit("For mange stasjoner feilet.")


if __name__ == "__main__":
    main()
