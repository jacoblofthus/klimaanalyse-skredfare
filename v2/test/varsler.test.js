const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const V = require("../src/varsler.js");

const les = f => JSON.parse(fs.readFileSync(path.join(__dirname, "fikstur", f), "utf8"));
const MET = les("met_2023-08.json"), JORD = les("nve_jord_1865_2020.json"), SNO = les("nve_sno_3015_2023-01.json");
const OSLO = [10.7507, 59.9171];

test("utm33TilLonLat stemmer med pyproj-referansen", () => {
  const [lon, lat] = V.utm33TilLonLat(262500, 6649800);
  assert.ok(Math.abs(lon - 10.7507) < 0.0005, `lon ${lon}`);
  assert.ok(Math.abs(lat - 59.9171) < 0.0005, `lat ${lat}`);
});

test("punktIPolygon: kvadrat, hull og MultiPolygon", () => {
  const ytre = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], hull = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
  const g = { type: "Polygon", coordinates: [ytre, hull] };
  assert.equal(V.punktIPolygon([2, 2], g), true);
  assert.equal(V.punktIPolygon([5, 5], g), false);
  assert.equal(V.punktIPolygon([12, 5], g), false);
  const mp = { type: "MultiPolygon", coordinates: [[ytre, hull], [[[20, 0], [30, 0], [30, 10], [20, 10], [20, 0]]]] };
  assert.equal(V.punktIPolygon([25, 5], mp), true);
  assert.equal(V.punktIPolygon([5, 5], mp), false);
});

test("parseTerskel", () => {
  assert.deepEqual(V.parseTerskel("60mm/24h"), { mm: 60, timer: 24 });
  assert.deepEqual(V.parseTerskel("20mm/h"), { mm: 20, timer: 1 });
  assert.equal(V.parseTerskel("17.2 m/s"), null);
  assert.equal(V.parseTerskel(undefined), null);
});

test("tellMet: gult regnvarsel i 2023 og terskel 60 mm/24 t for punkt i Østlandet-polygonet", () => {
  const r = V.tellMet(MET.features, OSLO);
  assert.ok(r.perAar[2023].rain.gul >= 1);
  assert.ok(r.terskler.some(t => t.event === "rain" && t.mm === 60 && t.timer === 24 && t.n >= 1));
  assert.equal(r.fra, "2019-01");
  // kuling teller ikke, og varsler som ikke dekker punktet teller ikke
  const sum = x => Object.values(x.rain).concat(Object.values(x.rainFlood)).reduce((a, b) => a + b, 0);
  const nord = V.tellMet(MET.features, [25.0, 70.0]);
  assert.ok(sum(r.perAar[2023]) > (nord.perAar[2023] ? sum(nord.perAar[2023]) : 0));
});

test("tellMet teller hvert varsel-id én gang", () => {
  const f = MET.features.filter(x => x.properties.event === "rain");
  const a = V.tellMet(f, OSLO), b = V.tellMet([...f, ...f], OSLO);
  assert.deepEqual(a.perAar, b.perAar);
});

test("tellJordskred: døgn per nivå og år", () => {
  const r = V.tellJordskred(JORD);
  const n2 = JORD.filter(x => x.ActivityLevel === "2").length;
  assert.equal(r.perAar[2020][2], n2);
  assert.ok(n2 > 0);
  assert.equal(r.perAar[2020][3], 0);
  assert.equal(r.perAar[2020][4], 0);
});

test("tellSnoskred: faregrad 4–5 med naturlig utløst (22)", () => {
  const enkel = d => d.filter(x => ["4", "5"].includes(x.DangerLevel) && x.AvalancheProblems.some(p => p.AvalTriggerSimpleId === 22)).length;
  assert.equal(V.tellSnoskred(SNO).totalt, enkel(SNO));
  // 1.1.2023 har trigger 22: med faregrad 4 skal den telles, uten 22 skal den ikke
  const med = SNO.map(x => x.ValidFrom.startsWith("2023-01-01") ? { ...x, DangerLevel: "4" } : x);
  const r = V.tellSnoskred(med);
  assert.equal(r.totalt, enkel(med));
  assert.ok(r.totalt >= 1);
  assert.equal(r.perVinter[2023], r.totalt);
  const uten = SNO.map(x => x.ValidFrom.startsWith("2023-01-02") ? { ...x, DangerLevel: "5" } : x);
  assert.equal(V.tellSnoskred(uten).totalt, enkel(uten));
  assert.equal(enkel(uten), 0);
  // vinter regnes 1.9.–31.8.
  const sep = [{ DangerLevel: "4", ValidFrom: "2022-09-01T00:00:00", AvalancheProblems: [{ AvalTriggerSimpleId: 22 }] }, { DangerLevel: "4", ValidFrom: "2022-08-31T00:00:00", AvalancheProblems: [{ AvalTriggerSimpleId: 22 }] }];
  assert.deepEqual(V.tellSnoskred(sep).perVinter, { 2022: 1, 2023: 1 });
});

test("regionerForKommune: Lofoten-kommune har regioner, Oslo ingen", () => {
  assert.ok(V.regionerForKommune("1865").length > 0);
  assert.deepEqual(V.regionerForKommune("0301"), []);
});

test("finnKommunenr finner Oslo fra UTM33 med versjon 1 sine kommunegrenser", () => {
  const komm = JSON.parse(require("node:zlib").gunzipSync(fs.readFileSync(path.join(__dirname, "..", "data", "kommuner.json.gz"))).toString("utf8"));
  assert.equal(V.finnKommunenr(6649800, 262500, komm), "0301");
});

// ---- hentVarsler med stubbet nett
const NA = new Date(2023, 8, 15);   // gir MET-perioder 2019-01 … 2023-08
function stub({ avvis = () => false, kall = [] } = {}) {
  return async url => {
    kall.push(url);
    if (avvis(url)) throw new TypeError("Failed to fetch");
    const svar = d => ({ ok: true, status: 200, json: async () => d });
    if (url.includes("api.met.no")) return svar(MET);
    if (url.includes("/landslide/")) return svar(JORD);
    if (url.includes("/avalanche/")) return svar(SNO);
    throw new Error("uventet url " + url);
  };
}

test("Review 2: punkt utenfor A-regioner gir 'Ingen snøskredvarsling' uten feil og uten kall", async () => {
  const kall = [];
  const r = await V.hentVarsler({ kommunenr: "0301", lonlat: OSLO, skredtyper: ["sno"], hent: stub({ kall }), na: NA });
  assert.deepEqual(r.sno, { perVinter: {}, totalt: 0, utenforRegion: true });
  assert.deepEqual(r.feil, {});
  assert.equal(kall.length, 0);
});

test("Review 3: feil mot api.met.no gir feil.met, men jord er fylt", async () => {
  const r = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: stub({ avvis: u => u.includes("api.met.no") }), na: NA, vent: 0 });
  assert.ok(r.feil.met);
  assert.ok(r.jord && r.jord.perAar[2020]);
  assert.equal(r.met, undefined);
});

test("hentVarsler henter riktige URL-er og fyller alle kilder", async () => {
  const kall = [], fr = [];
  const r = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord", "sno"], hent: stub({ kall }), na: NA, fremdrift: x => fr.push(x) });
  assert.deepEqual(r.feil, {});
  assert.ok(r.met.perAar[2023] && r.jord.perAar[2020] && r.sno.utenforRegion === false);
  assert.ok(kall.includes("https://api01.nve.no/hydrology/forecast/landslide/v1.0.8/api/Warning/Municipality/1865/1/2020-01-01/2020-12-31"));
  assert.ok(kall.some(u => /avalanche\/v6\.3\.0\/api\/AvalancheWarningByRegion\/Detail\/3014\/1\/2022-09-01\/2023-08-31$/.test(u)));
  assert.ok(kall.includes("https://api.met.no/weatherapi/metalerts/2.0/archive.json?period=2019-01"));
  assert.ok(kall.includes("https://api.met.no/weatherapi/metalerts/2.0/archive.json?period=2023-08"));
  assert.ok(!kall.includes("https://api.met.no/weatherapi/metalerts/2.0/archive.json?period=2023-09"));
  assert.equal(fr.length, 56);
});

test("hentVarsler: skredtyper styrer hvilke kilder som hentes", async () => {
  const kall = [];
  await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["stein"], hent: stub({ kall }), na: NA });
  assert.equal(kall.length, 0);
});

test("hentVarsler: NVE 500 for en sesong gir manglende sesong, ikke feil; annen feil gir feil.sno", async () => {
  const hent500 = async url => url.includes("/2012-09-01/") ? { ok: false, status: 500, json: async () => ({ Message: "x" }) } : { ok: true, status: 200, json: async () => SNO };
  const a = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["sno"], hent: hent500, na: NA, vent: 0 });
  assert.deepEqual(a.feil, {});
  assert.ok(a.sno.manglende.length > 0 && a.sno.manglende.every(s => s.includes("2012/13")));
  const b = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["sno"], hent: stub({ avvis: u => u.includes("/avalanche/") }), na: NA, vent: 0 });
  assert.ok(b.feil.sno);
  assert.equal(b.sno, undefined);
});

test("hentVarsler: NVE 500 for ett døgn gir bare det døgnet som manglende (halvering)", async () => {
  const kall = [];
  const hent = async url => {
    kall.push(url);
    const m = /Municipality\/\d+\/1\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(url);
    if (m && m[1] <= "2020-03-15" && "2020-03-15" <= m[2]) return { ok: false, status: 500, json: async () => ({ Message: "x" }) };
    return { ok: true, status: 200, json: async () => (url.includes("/landslide/") ? JORD : MET) };
  };
  const r = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent, na: NA, vent: 0 });
  assert.deepEqual(r.feil, {});
  assert.deepEqual(r.jord.manglende, ["2020-03-15"]);
  assert.ok(r.jord.perAar[2020]);
});

test("hentVarsler: MET 400 for måneder som ikke er lagt ut gir manglende måneder, ikke feil; alle 400 gir feil", async () => {
  const hent400 = fra => async url => {
    if (url.includes("api.met.no")) { const p = url.split("period=")[1]; if (p >= fra) return { ok: false, status: 400, json: async () => ({}) }; return { ok: true, status: 200, json: async () => MET }; }
    return { ok: true, status: 200, json: async () => JORD };
  };
  const a = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: hent400("2023-07"), na: NA, vent: 0 });
  assert.deepEqual(a.feil, {});
  assert.deepEqual(a.met.manglende, ["2023-07", "2023-08"]);
  const b = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: hent400("2019-01"), na: NA, vent: 0 });
  assert.ok(b.feil.met);
});

test("hentVarsler: nettleserens TypeError (400 uten CORS) for måneder etter 2026-04 gir dekket.til og ingen feil.met", async () => {
  const hent = async url => {
    if (url.includes("api.met.no")) { const p = url.split("period=")[1]; if (p > "2026-04") throw new TypeError("Failed to fetch"); return { ok: true, status: 200, json: async () => MET }; }
    return { ok: true, status: 200, json: async () => JORD };
  };
  const r = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent, na: new Date("2026-12-15T12:00:00"), vent: 0 });
  assert.equal(r.feil.met, undefined);
  assert.equal(r.met.dekket.til, "2026-04");
  assert.equal(r.met.dekket.fra, "2019-01");
  assert.ok(r.met.manglende.includes("2026-05") && !r.met.manglende.includes("2026-04"));
});

test("hentVarsler: feil i en måned midt i perioden gir feil.met og lagres ikke; feil bare i halen gir ingen feil", async () => {
  const lag = bad => async url => {
    if (url.includes("api.met.no")) { const p = url.split("period=")[1]; if (bad(p)) throw new TypeError("Failed to fetch"); return { ok: true, status: 200, json: async () => MET }; }
    return { ok: true, status: 200, json: async () => JORD };
  };
  const na = new Date("2026-12-15T12:00:00");
  const a = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: lag(p => p === "2022-05" || p > "2026-04"), na, vent: 0 });
  assert.ok(a.feil.met);
  const b = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: lag(p => p > "2026-04"), na, vent: 0 });
  assert.equal(b.feil.met, undefined);
  assert.equal(b.met.dekket.til, "2026-04");
});

test("Review 3: vedvarende NVE 500 gir feil.jord og feil.sno med få kall, ikke tomme data", async () => {
  const kall = [];
  const hent = async url => { kall.push(url); return { ok: false, status: 500, json: async () => ({ Message: "x" }) }; };
  const a = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: async (u, o) => u.includes("api.met.no") ? stub()(u, o) : hent(u), na: NA, vent: 0 });
  assert.ok(a.feil.jord);
  assert.equal(a.jord, undefined);
  assert.ok(kall.length <= 100, `kall ${kall.length}`);
  kall.length = 0;
  const b = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["sno"], hent, na: NA, vent: 0 });
  assert.ok(b.feil.sno);
  assert.equal(b.sno, undefined);
  assert.ok(kall.length <= 100, `kall ${kall.length}`);
});

test("Review 3: ett dårlig døgn 5. januar gir manglende døgn, ikke feil.jord", async () => {
  const hent = async url => {
    const m = /Municipality\/\d+\/1\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(url);
    if (m && m[1] <= `${m[1].slice(0, 4)}-01-05` && `${m[1].slice(0, 4)}-01-05` <= m[2]) return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => (url.includes("/landslide/") ? JORD : MET) };
  };
  const r = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent, na: NA, vent: 0 });
  assert.deepEqual(r.feil, {});
  assert.ok(r.jord.manglende.includes("2020-01-05") && r.jord.manglende.length === 11);   // 2013–2023
  assert.ok(r.jord.perAar[2020]);
});

test("hentVarsler mellomlagrer resultat uten feil i 30 døgn (ruling 12b)", async () => {
  const m = new Map(), lager = { hent: async k => m.get(k) || null, lagre: async (k, post) => { m.set(k, post); } };
  const kall = [];
  const a = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["sno", "jord"], hent: stub({ kall }), na: NA, lager });
  assert.equal(m.size, 1);
  const [nokkel] = m.keys();
  assert.equal(nokkel, `v1|1865|${OSLO[0].toFixed(2)}|${OSLO[1].toFixed(2)}|jord,met,sno`);
  const n = kall.length;
  assert.ok(n > 0);
  // samme kommune, punkt innenfor 0,01° og skredtyper i annen rekkefølge: ingen nye kall
  const b = await V.hentVarsler({ kommunenr: "1865", lonlat: [OSLO[0] + 0.001, OSLO[1] - 0.001], skredtyper: ["jord", "sno"], hent: stub({ kall }), na: new Date(NA.getTime() + 29 * 864e5), lager });
  assert.equal(kall.length, n);
  assert.deepEqual(b, a);
  // skredtyper normaliseres til kildene som hentes: sørpe gir samme kilder som jord + snø, og stein henter ingenting ekstra
  const k1 = kall.length;
  const e = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["sorpe", "stein"], hent: stub({ kall }), na: NA, lager });
  assert.equal(kall.length, k1, "sørpe deler resultat med jord + snø");
  assert.deepEqual(e, a);
  await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: stub({ kall }), na: NA, lager });
  const k2 = kall.length;
  await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord", "stein"], hent: stub({ kall }), na: NA, lager });
  assert.equal(kall.length, k2, "[jord] og [jord, stein] deler resultat");
  // eldre enn 30 døgn: hentes på nytt
  await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["sno", "jord"], hent: stub({ kall }), na: new Date(NA.getTime() + 31 * 864e5), lager });
  assert.ok(kall.length > n);
  // resultat med feil lagres ikke
  const m0 = m.size;
  const c = await V.hentVarsler({ kommunenr: "1866", lonlat: OSLO, skredtyper: ["jord"], hent: stub({ avvis: u => u.includes("api.met.no") }), na: NA, vent: 0, lager });
  assert.ok(c.feil.met);
  assert.equal(m.size, m0);
  // lager som feiler stopper ikke hentingen
  const odelagt = { hent: async () => { throw new Error("x"); }, lagre: async () => { throw new Error("x"); } };
  const d = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: stub(), na: NA, lager: odelagt });
  assert.deepEqual(d.feil, {});
});

test("Review 3: hentVarsler med kilder henter bare den kilden, uten mellomlager; lagreVarsler lagrer samlet resultat", async () => {
  const m = new Map(), lager = { hent: async k => m.get(k) || null, lagre: async (k, post) => { m.set(k, post); } };
  // første henting: MET feiler, jord er fylt, ingenting lagres
  const a = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: stub({ avvis: u => u.includes("api.met.no") }), na: NA, vent: 0, lager });
  assert.ok(a.feil.met && a.jord);
  assert.equal(m.size, 0);
  // nytt forsøk for MET alene: ingen kall mot NVE, og lageret verken leses eller skrives
  const kall = [];
  const lest = [];
  const sporLager = { hent: async k => { lest.push(k); return null; }, lagre: lager.lagre };
  const b = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], kilder: ["met"], hent: stub({ kall }), na: NA, lager: sporLager });
  assert.ok(kall.length > 0 && kall.every(u => u.includes("api.met.no")), "bare api.met.no skal kalles");
  assert.deepEqual(Object.keys(b).sort(), ["feil", "met"]);
  assert.deepEqual(b.feil, {});
  assert.equal(lest.length, 0);
  assert.equal(m.size, 0);
  // samlet resultat uten feil lagres, og neste henting kommer fra lageret
  const samlet = { ...a, met: b.met, feil: {} };
  await V.lagreVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], na: NA, lager }, samlet);
  assert.equal(m.size, 1);
  const kall2 = [];
  const c = await V.hentVarsler({ kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], hent: stub({ kall: kall2 }), na: NA, lager });
  assert.equal(kall2.length, 0);
  assert.deepEqual(c, samlet);
  // resultat med feil lagres ikke
  await V.lagreVarsler({ kommunenr: "1866", lonlat: OSLO, skredtyper: ["jord"], na: NA, lager }, a);
  assert.equal(m.size, 1);
});

test("kilderFor og hentFraLager (henting kilde for kilde i appen)", async () => {
  assert.deepEqual(V.kilderFor(["jord"]), ["jord", "met"]);
  assert.deepEqual(V.kilderFor(["sno", "stein"]), ["sno"]);
  assert.deepEqual(V.kilderFor(["sorpe"]), ["jord", "met", "sno"]);
  const m = new Map(), lager = { hent: async k => m.get(k) || null, lagre: async (k, post) => { m.set(k, post); } };
  const opt = { kommunenr: "1865", lonlat: OSLO, skredtyper: ["jord"], na: NA, lager };
  assert.equal(await V.hentFraLager(opt), null);
  const ut = { feil: {}, jord: { perAar: {} }, met: { perAar: {}, terskler: [] } };
  await V.lagreVarsler(opt, ut);
  assert.deepEqual(await V.hentFraLager(opt), ut);
  assert.equal(await V.hentFraLager({ ...opt, na: new Date(NA.getTime() + 31 * 864e5) }), null);
});
