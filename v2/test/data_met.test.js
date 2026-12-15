const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../src/data_met.js");
const { lagDapSvar, svarForUrl } = require("./hjelp/dapstub.js");

const MELDING = "Punktet ligger utenfor seNorge-dataene (sjø eller utenfor Norge). Velg et punkt på land.";
const svar = buf => ({ ok: true, status: 200, arrayBuffer: async () => buf });
// punkt N 6 700 500, Ø 300 500 -> ci 300, cj 6700
const PUNKT = { nord: 6700500, ost: 300500 };
const N_DAGER = 68 * 365 + 17;   // 1958–2025, 17 skuddår

test("variablerFor styrt av skredtyper", () => {
  const v = t => [...M.variablerFor(t)].sort();
  assert.deepEqual(v(["jord"]), ["qsw", "qtt", "rr", "tg"]);
  assert.deepEqual(v(["sno"]), ["fsw", "rr", "sd", "sdfsw", "tg"]);
  assert.deepEqual(v(["stein"]), ["rr", "tg"]);
  assert.deepEqual(v(["sorpe"]), ["fsw", "qsw", "qtt", "rr", "sd", "sdfsw", "tg"]);
  assert.deepEqual(v([]), ["rr", "tg"]);
});

test("lesDap leser innspilt utsnitt", () => {
  const fil = fs.readFileSync(path.join(__dirname, "fikstur", "dap_qtt_2020.dods"));
  const buf = fil.buffer.slice(fil.byteOffset, fil.byteOffset + fil.byteLength);
  const d = M.lesDap(buf);
  assert.equal(d.runoff_amount.length, 3 * 2 * 2);
  for (const v of d.runoff_amount) assert.ok(Number.isFinite(v) || Number.isNaN(v));
});

test("lesDap og lagDapSvar henger sammen", () => {
  const d = M.lesDap(lagDapSvar({ varNavn: "rr", dims: [2, 3, 4], verdi: (t, y, x) => t * 100 + y * 10 + x }));
  assert.equal(d.rr.length, 24);
  assert.equal(d.rr[0], 0);
  assert.equal(d.rr[1 * 12 + 2 * 4 + 3], 123);
});

// Review 1: fyllverdier og NaN gir UtenforData
for (const [navn, fyll] of [["NaN", NaN], ["netCDF-fyllverdi", 9.96921e36], ["-9999", -9999]]) {
  test(`hentMet avviser punkt med bare fyllverdier (${navn}) med UtenforData`, async () => {
    const hent = async url => svar(svarForUrl(url, () => fyll));
    await assert.rejects(
      M.hentMet({ ...PUNKT, variabler: M.variablerFor(["stein"]), hent }),
      e => e instanceof M.UtenforData && e instanceof Error && e.message === MELDING);
  });
}

test("hentMet gir celler, punkt og serier, og henter bare variabler for valgte skredtyper", async () => {
  const urler = [];
  const verdi = (k, t, y, x) => k === "elevation" ? 500 + x : k === "rr" ? 1 + (t % 3) : k === "tg" ? -2 : k === "sd" ? 40 : 0.5;
  const hent = async url => { urler.push(url); return svar(svarForUrl(url, verdi)); };
  const prosent = [];
  const met = await M.hentMet({ ...PUNKT, variabler: M.variablerFor(["sno"]), hent, fremdrift: p => prosent.push(p) });
  assert.equal(met.t0, Date.UTC(1958, 0, 1));
  assert.equal(met.dager, N_DAGER);
  assert.equal(met.radius, 3);
  assert.equal(met.ci, 300);
  assert.equal(met.cj, 6700);
  assert.equal(met.celler.length, 49);
  assert.deepEqual(Object.keys(met.punkt.serier).sort(), ["fsw", "rr", "sd", "sdfsw", "tg"]);
  assert.equal(met.punkt.serier.rr.length, N_DAGER);
  assert.equal(met.punkt.serier.rr[0], 1);
  assert.equal(met.punkt.serier.rr[1], 2);
  assert.equal(met.punkt.serier.sd[N_DAGER - 1], 40);
  assert.equal(met.punkt.serier.tg[5], -2);
  // x-indeks = ci + 75 = 375 i punktets celle; høyde i punktet følger DEM-utsnittet
  assert.equal(met.punkt.alt, 875);
  assert.ok(met.celler.some(c => c.di === 0 && c.dj === 0));
  assert.deepEqual(met.celler.map(c => c.alt).sort((a, b) => a - b).filter((a, i, l) => l.indexOf(a) === i), [872, 873, 874, 875, 876, 877, 878]);
  assert.ok(urler.every(u => !/runoff_amount|snow_melt/.test(u)));
  assert.ok(urler.some(u => /seNorge_2018\/Archive\/seNorge2018_1958\.nc\.dods\?rr.*,tg/.test(u)));
  assert.ok(urler.some(u => /seNorge_snow\/sdfsw\/sdfsw_2025\.nc\.dods\?snow_depth/.test(u)));
  assert.ok(prosent.length > 0 && prosent.at(-1) <= 100 && prosent.every((p, i) => i === 0 || p >= prosent[i - 1]));
});

test("hentMet henter qtt og qsw for jordskred, og sjøceller utelates", async () => {
  const urler = [];
  // alle celler øst for punktets celle er sjø
  const verdi = (k, t, y, x) => x > 375 ? NaN : k === "elevation" ? 100 : 3;
  const hent = async url => { urler.push(url); return svar(svarForUrl(url, verdi)); };
  const met = await M.hentMet({ ...PUNKT, radius: 2, variabler: M.variablerFor(["jord"]), hent });
  assert.equal(met.radius, 2);
  assert.equal(met.celler.length, 5 * 3);
  assert.deepEqual(Object.keys(met.punkt.serier).sort(), ["qsw", "qtt", "rr", "tg"]);
  assert.ok(urler.some(u => /seNorge_snow\/qtt\/qtt_2020\.nc\.dods\?runoff_amount/.test(u)));
  assert.ok(urler.some(u => /seNorge_snow\/qsw\/qsw_2020\.nc\.dods\?snow_melt/.test(u)));
  assert.ok(urler.every(u => !/snow_depth|snow_amount/.test(u)));
});
