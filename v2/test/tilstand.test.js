const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../src/tilstand.js");

const lager = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), key: i => [...m.keys()][i], get length() { return m.size; } }; };
const REG = [
  { id: "vind", skredtyper: { sno: "std", sorpe: "std", jord: "-", stein: "-" } },
  { id: "regn", skredtyper: { sno: "-", sorpe: "-", jord: "std", stein: "-" } },
  { id: "frost", skredtyper: { sno: "-", sorpe: "-", jord: "-", stein: "valg" } },
];
const GYLDIG = { nord: 6900000, ost: 300000 };

test("nyttProsjekt gir versjon 2 og tom start", () => {
  const p = T.nyttProsjekt(GYLDIG);
  assert.equal(p.versjon, 2);
  assert.deepEqual(p.skredtyper, []);
  assert.deepEqual(p.tilvalg, []);
  assert.equal(p.krav, null);
  assert.equal(T.starttrinnFerdig(p, 1), false);
});

test("starttrinn 1: skredtype og gyldig koordinat", () => {
  let p = T.nyttProsjekt(GYLDIG);
  p = T.oppdater(p, "skredtyper", ["sno"]);
  assert.equal(T.starttrinnFerdig(p, 1), true);
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "nord", NaN), 1), false);
});

test("starttrinn 2 krever krav", () => {
  let p = T.nyttProsjekt(GYLDIG);
  assert.equal(T.starttrinnFerdig(p, 2), false);
  p = T.oppdater(p, "krav", { kilde: "TEK17", klasse: "S2", T: 1000 });
  assert.equal(T.starttrinnFerdig(p, 2), true);
});

test("starttrinn 3 krever felt for jord", () => {
  let p = T.nyttProsjekt(GYLDIG);
  p = T.oppdater(p, "skredtyper", ["jord"]);
  p = T.oppdater(p, "losne.hFra", 400);
  p = T.oppdater(p, "losne.hTil", 600);
  p = T.oppdater(p, "losne.celler", [{ i: 1, j: 2 }]);
  assert.equal(T.starttrinnFerdig(p, 3), false);
  p = T.oppdater(p, "losne.felt", { arealKm2: 0.1, helningGrader: 30, varighet: "1-3t", begrunnelse: "x" });
  assert.equal(T.starttrinnFerdig(p, 3), true);
  const q = T.oppdater(T.oppdater(p, "skredtyper", ["sno"]), "losne.felt", null);
  assert.equal(T.starttrinnFerdig(q, 3), true);
  assert.equal(T.starttrinnFerdig(T.oppdater(q, "losne.celler", []), 3), false);
});

test("temaStatus", () => {
  let p = T.nyttProsjekt(GYLDIG);
  assert.equal(T.temaStatus(p, "vind"), "ikke_startet");
  p = T.oppdater(p, "temaer.vind.forventning", "hoy");
  assert.equal(T.temaStatus(p, "vind"), "forventning");
  p = T.oppdater(p, "temaer.vind.vist", true);
  assert.equal(T.temaStatus(p, "vind"), "vist");
  p = T.oppdater(p, "temaer.vind.vurdering", "   ");
  assert.equal(T.temaStatus(p, "vind"), "vist");
  p = T.oppdater(p, "temaer.vind.vurdering", " Vurdert ");
  assert.equal(T.temaStatus(p, "vind"), "vurdert");
});

test("oppdater er immutabel og setter endret", () => {
  const p = T.nyttProsjekt(GYLDIG);
  const q = T.oppdater(p, "temaer.vind.vurdering", "a");
  assert.equal(p.temaer.vind, undefined);
  assert.equal(q.temaer.vind.vurdering, "a");
  assert.notEqual(q, p);
  assert.ok(!isNaN(Date.parse(q.endret)));
});

test("skjulte temaer beholder vurdering og kommer tilbake (review 5)", () => {
  let p = T.nyttProsjekt(GYLDIG);
  p = T.oppdater(p, "skredtyper", ["sno"]);
  p = T.oppdater(p, "temaer.vind.vurdering", "Vurdert vind");
  assert.deepEqual(T.aktiveTemaer(p, REG), ["vind"]);
  p = T.oppdater(p, "skredtyper", ["jord"]);
  assert.deepEqual(T.aktiveTemaer(p, REG), ["regn"]);
  assert.equal(p.temaer.vind.vurdering, "Vurdert vind");
  p = T.oppdater(p, "skredtyper", ["jord", "sno"]);
  assert.deepEqual(T.aktiveTemaer(p, REG), ["vind", "regn"]);
});

test("tilvalg gir ekstra aktive temaer; register kan være objekt", () => {
  let p = T.nyttProsjekt(GYLDIG);
  p = T.oppdater(p, "skredtyper", ["stein"]);
  assert.deepEqual(T.aktiveTemaer(p, REG), []);
  p = T.oppdater(p, "tilvalg", ["frost"]);
  assert.deepEqual(T.aktiveTemaer(p, REG), ["frost"]);
  const obj = Object.fromEntries(REG.map(t => [t.id, t]));
  assert.deepEqual(T.aktiveTemaer(p, obj), ["frost"]);
});

test("tilvalgt tema er ikke aktivt når skredtypen det er tilvalg for er valgt bort; tilvalg beholdes", () => {
  const Tm = require("../src/temaer.js");
  let p = T.nyttProsjekt(GYLDIG);
  p = T.oppdater(p, "skredtyper", ["jord"]);
  p = T.oppdater(p, "tilvalg", ["nysnoregn", "nysno3"]);
  const aktive = T.aktiveTemaer(p, Tm.REGISTER);
  assert.ok(!aktive.includes("nysnoregn") && !aktive.includes("nysno3"), aktive.join(","));
  assert.deepEqual(p.tilvalg, ["nysnoregn", "nysno3"]);
  const q = T.oppdater(p, "skredtyper", ["jord", "sno"]);
  assert.ok(T.aktiveTemaer(q, Tm.REGISTER).includes("nysnoregn"), "kommer tilbake når skredtypen velges igjen");
  // tilvalg for en skredtype der temaet er «-» i registeret teller heller ikke
  const r = T.oppdater(T.oppdater(T.nyttProsjekt(GYLDIG), "skredtyper", ["jord"]), "tilvalg", ["frost"]);
  assert.deepEqual(T.aktiveTemaer(r, REG), ["regn"]);
});

test("starttrinn 3 krever hFra <= hTil", () => {
  let p = T.nyttProsjekt(GYLDIG);
  p = T.oppdater(p, "skredtyper", ["sno"]);
  p = T.oppdater(p, "losne.celler", [{ i: 1, j: 2 }]);
  p = T.oppdater(p, "losne.hFra", 900);
  p = T.oppdater(p, "losne.hTil", 600);
  assert.equal(T.starttrinnFerdig(p, 3), false);
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "losne.hTil", 900), 3), true);
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "losne.hTil", 1200), 3), true);
});

test("fraJson avviser ugyldig fil (review 4) og rundtur er lik", () => {
  const msg = "Filen er ikke en prosjektfil fra Klimaanalyse skredfare versjon 2.";
  assert.throws(() => T.fraJson("{"), { message: msg });
  assert.throws(() => T.fraJson('{"versjon":1}'), { message: msg });
  assert.throws(() => T.fraJson('{"versjon":2}'), { message: msg });
  assert.throws(() => T.fraJson("null"), { message: msg });
  const p = T.oppdater(T.nyttProsjekt({ navn: "A", ...GYLDIG }), "skredtyper", ["sno"]);
  assert.deepEqual(T.fraJson(T.tilJson(p)), p);
});

test("lagre, hentProsjekt og listProsjekter", () => {
  const l = lager();
  const a = T.nyttProsjekt({ navn: "A", ...GYLDIG });
  const b = { ...T.nyttProsjekt({ navn: "B", ...GYLDIG }), id: a.id + "x" };
  T.lagre(a, l); T.lagre(b, l);
  l.setItem("annet", "1");
  assert.deepEqual(T.hentProsjekt(a.id, l), a);
  assert.equal(T.hentProsjekt("finnesikke", l), null);
  l.setItem("avk2-prosjekt-ødelagt", "{");
  assert.equal(T.hentProsjekt("ødelagt", l), null);
  const liste = T.listProsjekter(l);
  assert.deepEqual(liste.map(x => x.navn).sort(), ["A", "B"]);
  assert.deepEqual(Object.keys(liste[0]).sort(), ["endret", "id", "navn"]);
});

test("prosjekt uten punkt kan lagres og gjenopprettes (ruling 12a)", () => {
  const l = lager();
  let p = T.nyttProsjekt({ navn: "Uten punkt" });
  assert.equal(p.nord, null);
  assert.equal(p.ost, null);
  p = T.oppdater(p, "skredtyper", ["jord"]);
  assert.equal(T.starttrinnFerdig(p, 1), false, "trinn 1 er ikke ferdig uten punkt");
  const q = T.fraJson(T.tilJson(p));
  assert.deepEqual(q, p);
  T.lagre(p, l);
  assert.deepEqual(T.hentProsjekt(p.id, l), p);
  assert.equal(T.starttrinnFerdig(T.hentProsjekt(p.id, l), 1), false);
  const r = JSON.parse(T.tilJson(p)); delete r.nord; delete r.ost;
  const s = T.fraJson(JSON.stringify(r));
  assert.equal(s.nord, null, "manglende nord leses som null");
  assert.equal(s.ost, null);
  const u = JSON.parse(T.tilJson(p)); u.nord = "6870000";
  assert.throws(() => T.fraJson(JSON.stringify(u)), { message: "Filen er ikke en prosjektfil fra Klimaanalyse skredfare versjon 2." });
});

test("starttrinn 3 for jord krever areal og varighet i feltet", () => {
  let p = T.nyttProsjekt(GYLDIG);
  p = T.oppdater(p, "skredtyper", ["jord"]);
  p = T.oppdater(p, "losne.hFra", 400);
  p = T.oppdater(p, "losne.hTil", 600);
  p = T.oppdater(p, "losne.celler", [{ i: 1, j: 2 }]);
  const felt = { arealKm2: null, helningGrader: null, varighet: null, begrunnelse: "" };
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "losne.felt", felt), 3), false, "tomt felt");
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "losne.felt", { ...felt, arealKm2: 0.4 }), 3), false, "uten varighet");
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "losne.felt", { ...felt, varighet: "6-24t" }), 3), false, "uten areal");
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "losne.felt", { ...felt, arealKm2: 0.4, varighet: "uke" }), 3), false, "ukjent varighet");
  assert.equal(T.starttrinnFerdig(T.oppdater(p, "losne.felt", { ...felt, arealKm2: 0.4, varighet: "1-3d" }), 3), true);
});
