const test = require("node:test");
const assert = require("node:assert");
const A = require("../src/analyse.js");

const DAG = 864e5;
const serie = (t0, dager, f) => Float32Array.from({ length: dager }, (_, i) => f(i, new Date(t0 + i * DAG)));

test("aarsnormal: vanlig år og skuddår gir 365,5", () => {
  const t0 = Date.UTC(2003, 0, 1);
  const n = 365 + 366;
  const rr = serie(t0, n, () => 1);
  assert.strictEqual(A.aarsnormal(rr, t0, 2003, 2004), 365.5);
});

test("aarsnormal: år med mer enn 2 % NaN hoppes over", () => {
  const t0 = Date.UTC(2003, 0, 1);
  const rr = serie(t0, 365 + 366, (i, d) => (d.getUTCFullYear() === 2003 && i < 20) ? NaN : 1);
  assert.strictEqual(A.aarsnormal(rr, t0, 2003, 2004), 366);
});

test("sandersenTerskel", () => {
  assert.strictEqual(A.sandersenTerskel(1200), 96);
});

test("doegnOverTerskel teller per år og finner maks", () => {
  const t0 = Date.UTC(2001, 0, 1);
  const rr = serie(t0, 365 * 2, () => 0);
  [10, 20, 30].forEach(i => { rr[i] = 60; });
  rr[365 + 5] = 55;
  const r = A.doegnOverTerskel(rr, t0, 50);
  assert.deepStrictEqual(r.perAar, { 2001: 3, 2002: 1 });
  assert.deepStrictEqual(r.maks, { aar: 2001, n: 3 });
  assert.strictEqual(r.snitt, 2);
});

test("doegnOverTerskel tar med år med 0 døgn og gir trend", () => {
  const t0 = Date.UTC(2001, 0, 1);
  const rr = serie(t0, 365 * 4 + 1, () => 0);
  rr[10] = 60; rr[365 + 10] = 60; rr[365 + 11] = 60;
  const r = A.doegnOverTerskel(rr, t0, 50);
  assert.deepStrictEqual(r.perAar, { 2001: 1, 2002: 2, 2003: 0, 2004: 0 });
  assert.ok(Number.isFinite(r.trend.stigning));
});

test("storeHendelser: avstand forkaster nabotopp", () => {
  const t0 = Date.UTC(2001, 0, 1);
  const v = serie(t0, 60, () => 0);
  v[10] = 40; v[12] = 50; v[30] = 20;
  const h = A.storeHendelser(v, t0, { n: 10, avstand: 5 });
  assert.deepStrictEqual(h.map(x => x.dato), ["2001-01-13", "2001-01-31"]);
  assert.deepStrictEqual(h.map(x => x.verdi), [50, 20]);
});

test("storeHendelser: rullerende sum og månedsfilter", () => {
  const t0 = Date.UTC(2001, 0, 1);
  const v = serie(t0, 120, () => 0);
  v[10] = 10; v[11] = 10; v[70] = 30;
  const h = A.storeHendelser(v, t0, { sum: 2, maaneder: [1] });
  assert.deepStrictEqual(h, [{ dato: "2001-01-12", verdi: 20 }]);
});

test("maanedsfordeling", () => {
  const m = A.maanedsfordeling([{ dato: "2001-01-05", verdi: 1 }, { dato: "2005-01-20", verdi: 2 }]);
  assert.deepStrictEqual(m, [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test("nullgradspasseringer teller fortegnsskifte", () => {
  const t0 = Date.UTC(2001, 0, 1);
  const r = A.nullgradspasseringer(Float32Array.from([-1, 1, -1, 1]), t0);
  assert.strictEqual(r.perAar[2001], 3);
});

test("nullgradspasseringer: NaN bryter kjeden", () => {
  const t0 = Date.UTC(2001, 0, 1);
  const tg = serie(t0, 365, () => 1);
  tg[100] = -1; tg[101] = NaN; tg[102] = 1;
  const r = A.nullgradspasseringer(tg, t0);
  assert.strictEqual(r.perAar[2001], 1);
});
