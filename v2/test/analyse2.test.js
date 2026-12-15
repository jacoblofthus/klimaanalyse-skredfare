const test = require("node:test");
const assert = require("node:assert");
const A = require("../src/analyse.js");

const DAG = 864e5;
const fyll = (n, f) => Float32Array.from({ length: n }, (_, i) => f(i));

test("vannPaaSno: qtt uten snø telles ikke, med snø telles", () => {
  const t0 = Date.UTC(2000, 8, 1), n = 365;
  const qtt = fyll(n, i => (i === 100 ? 30 : 0));
  const qsw = fyll(n, i => (i === 100 ? 15 : 0));
  const uten = A.vannPaaSno({ qtt, qsw, sd: fyll(n, () => 0), t0 }, { varigheter: [1] });
  assert.strictEqual(Math.max(...uten[1].aarsmaks), 0);
  assert.strictEqual(uten[1].andelSmelting, null); // ingen hendelser
  const med = A.vannPaaSno({ qtt, qsw, sd: fyll(n, () => 10), t0 }, { varigheter: [1] });
  assert.deepStrictEqual(med[1].aarsmaks, [30]);
  assert.strictEqual(med[1].andelSmelting, 0.5);
  assert.strictEqual(med[1].gumbel, null);
});

test("vannPaaSno: vinduet teller bare hvis sd >= sdMin første døgn", () => {
  const t0 = Date.UTC(2000, 8, 1), n = 365;
  const qtt = fyll(n, i => (i === 100 || i === 101 ? 10 : 0));
  const sd = fyll(n, i => (i >= 101 ? 10 : 0));
  const r = A.vannPaaSno({ qtt, qsw: fyll(n, () => 0), sd, t0 }, { varigheter: [2] });
  assert.deepStrictEqual(r[2].aarsmaks, [10]); // vindu 100–101 (20 mm) starter uten snø og telles ikke; 101–102 gir 10
});

test("nysnoFulgtAvRegn: regn på nysnø ved tg > 0 gir hendelse, ved tg < 0 ingen", () => {
  const t0 = Date.UTC(2020, 0, 1), n = 10;
  const fsw = fyll(n, i => (i < 3 ? 25 / 3 : 0));
  const rr = fyll(n, i => (i === 3 ? 15 : 0));
  const varm = A.nysnoFulgtAvRegn({ fsw, rr, tg: fyll(n, () => 2), t0 });
  assert.strictEqual(varm.length, 1);
  assert.strictEqual(varm[0].regn3, 15);
  assert.strictEqual(varm[0].dato, "2020-01-03");
  assert.ok(Math.abs(varm[0].fsw3 - 25) < 1e-4);
  assert.strictEqual(A.nysnoFulgtAvRegn({ fsw, rr, tg: fyll(n, () => -2), t0 }).length, 0);
});

test("rangering: rang 1 er størst", () => {
  const r = A.rangering([{ aar: 1979, verdi: 90 }, { aar: 1980, verdi: 50 }, { aar: 2010, verdi: 70 }], [1979, 2010]);
  assert.deepStrictEqual(r, [{ aar: 1979, rang: 1, av: 3 }, { aar: 2010, rang: 2, av: 3 }]);
});
