// Felles beregninger for starttrinn 3 og temakortene (analyse.js): aarsmaks, celleT, doegnnedborT.
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../src/analyse.js");
const motor = require("../src/motor.js");

const T0 = Date.UTC(2001, 0, 1);
const dagerI = y => (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365;
// Døgnserie 2001–2020 der årsmaks varierer: verdi = (år % 7) * 3 + 10 på 1. juli, ellers 1.
function serie(fra = 2001, til = 2020, maks = y => (y % 7) * 3 + 10) {
  const v = [];
  for (let y = fra; y <= til; y++) for (let d = 0; d < dagerI(y); d++) v.push(d === 181 ? maks(y) : 1);
  return Float32Array.from(v);
}

test("aarsmaks: kalenderår med minst 360 døgn og høyst 2 % manglende", () => {
  const v = serie();
  const am = A.aarsmaks(v, T0);
  assert.equal(am.length, 20);
  assert.deepEqual(am[0], { aar: 2001, verdi: (2001 % 7) * 3 + 10, dato: "2001-07-01" });
  // ufullstendig siste år med 362 døgn regnes med (samme regel som temaet doegnnedbor)
  const kort = v.slice(0, v.length - 4);
  assert.equal(A.aarsmaks(kort, T0).length, 20);
  // år med mer enn 2 % manglende utelates
  const hull = Float32Array.from(v); for (let i = 0; i < 10; i++) hull[i] = NaN;
  assert.equal(A.aarsmaks(hull, T0)[0].aar, 2002);
});

test("celleT: eksakt Gumbel mellom og utenfor 100 og 1000 år", () => {
  const G = motor._gumbel(A.aarsmaks(serie(), T0).map(a => a.verdi));
  const s = { T100: A.gumbelVerdi(G, 100), T1000: A.gumbelVerdi(G, 1000) };
  for (const T of [20, 50, 100, 300, 1000, 5000]) assert.ok(Math.abs(A.celleT(s, T) - A.gumbelVerdi(G, T)) < 1e-9, "T = " + T);
  assert.equal(A.celleT({ T100: 40, T1000: 40 }, 50), 40, "uten stigning brukes 100-årsverdien");
  assert.ok(Number.isNaN(A.celleT(null, 50)));
});

test("gumbelVerdi er lik motorens returverdi", () => {
  const G = motor._gumbel(A.aarsmaks(serie(), T0).map(a => a.verdi));
  for (const r of G.retur) assert.ok(Math.abs(A.gumbelVerdi(G, r.T) - r.x) < 1e-9);
});

test("doegnnedborT: Gumbel per celle, nøkkel di,dj og periode; celle uten variasjon utelates", () => {
  const met = { t0: T0, celler: [
    { di: 0, dj: 0, serier: { rr: serie() } },
    { di: -1, dj: 2, serier: { rr: serie(2001, 2020, y => 20 + (y % 5)) } },
    { di: 1, dj: 0, serier: { rr: serie(2001, 2020, () => 5) } },
  ] };
  const r = A.doegnnedborT(met, 50);
  assert.deepEqual(r.periode, [2001, 2020]);
  assert.deepEqual([...r.verdier.keys()].sort(), ["-1,2", "0,0"]);
  const G = motor._gumbel(A.aarsmaks(met.celler[0].serier.rr, T0).map(a => a.verdi));
  assert.ok(Math.abs(r.verdier.get("0,0") - G.retur.find(x => x.T === 50).x) < 1e-9);
});
