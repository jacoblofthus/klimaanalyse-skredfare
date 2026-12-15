/* Testhjelp: gyldige DAP2-binærsvar (.dods) og Playwright-stub for thredds.met.no.
   Brukes av node-tester (lagDapSvar) og e2e-skript (stubMet). */
"use strict";

const enc = new TextEncoder();
const DIMNAVN = ["time", "y", "x"];

// Ett Grid-felt: DDS-tekst og binærdeler (antall to ganger, så verdiene, i XDR big endian).
function gridDel({ varNavn, dims, verdi }) {
  const navn = DIMNAVN.slice(3 - dims.length);
  const form = dims.map((n, i) => `[${navn[i]} = ${n}]`).join("");
  const dds = `    Grid {\n     ARRAY:\n        Float32 ${varNavn}${form};\n     MAPS:\n`
    + dims.map((n, i) => `        Float64 ${navn[i]}[${navn[i]} = ${n}];\n`).join("")
    + `    } ${varNavn};\n`;
  const total = dims.reduce((a, b) => a * b, 1);
  const deler = [];
  const antall = n => { const b = new ArrayBuffer(8); const v = new DataView(b); v.setInt32(0, n); v.setInt32(4, n); return b; };
  const arr = new ArrayBuffer(total * 4), dv = new DataView(arr);
  let k = 0;
  const [nt, ny, nx] = dims.length === 3 ? dims : [1, ...dims];
  for (let t = 0; t < nt; t++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, k++)
    dv.setFloat32(k * 4, dims.length === 3 ? verdi(t, y, x) : verdi(y, x));
  deler.push(antall(total), arr);
  dims.forEach(n => {   // kartene (koordinatene) er indekser; innholdet brukes ikke
    const m = new ArrayBuffer(n * 8), mv = new DataView(m);
    for (let i = 0; i < n; i++) mv.setFloat64(i * 8, i);
    deler.push(antall(n), m);
  });
  return { dds, deler };
}

function sammen(biter) {
  const total = biter.reduce((a, b) => a + b.byteLength, 0), ut = new Uint8Array(total);
  let p = 0;
  for (const b of biter) { ut.set(new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer, b.byteOffset || 0, b.byteLength), p); p += b.byteLength; }
  return ut.buffer;
}

function lagDapFlere(felt) {
  const deler = felt.map(gridDel);
  const dds = enc.encode("Dataset {\n" + deler.map(d => d.dds).join("") + "} stub.nc;\nData:\n");
  return sammen([dds, ...deler.flatMap(d => d.deler)]);
}

/** lagDapSvar({varNavn, dims:[t,y,x], verdi:(t,y,x)=>number}) -> ArrayBuffer (DAP2, ett Grid). */
function lagDapSvar({ varNavn, dims, verdi }) { return lagDapFlere([{ varNavn, dims, verdi }]); }

// "rr[0:1:364][419:1:422][336:1:339],tg[...]" -> [{navn, start:[..], dims:[..]}]
function lesSporring(url) {
  const q = decodeURIComponent(url.split("?")[1] || "");
  return [...q.matchAll(/(\w+)((?:\[\d+:1:\d+\])+)/g)].map(m => {
    const iv = [...m[2].matchAll(/\[(\d+):1:(\d+)\]/g)].map(x => [+x[1], +x[2]]);
    return { navn: m[1], start: iv.map(i => i[0]), dims: iv.map(i => i[1] - i[0] + 1) };
  });
}

// Kortnavn brukt av verdi(): rr, tg (Archive), sd/fsw/sdfsw/qtt/qsw (seNorge_snow) og elevation (geoinfo).
function kortnavn(url, varNavn) {
  const m = url.match(/seNorge_snow\/(\w+)\//);
  return m ? m[1] : varNavn;
}

/** svarForUrl(url, verdi) -> ArrayBuffer. verdi(kortnavn, t, y, x) får absolutte indekser fra spørringen
    (t utelates ikke: for elevation er t = 0). Ikke-tall gir NaN. */
function svarForUrl(url, verdi) {
  const felt = lesSporring(url).map(s => {
    const kn = kortnavn(url, s.navn);
    return {
      varNavn: s.navn, dims: s.dims,
      verdi: s.dims.length === 3
        ? (t, y, x) => verdi(kn, s.start[0] + t, s.start[1] + y, s.start[2] + x)
        : (y, x) => verdi(kn, 0, s.start[0] + y, s.start[1] + x),
    };
  });
  if (!felt.length) throw new Error("Ingen variabler i DAP-spørringen: " + url);
  return felt.length === 1 && felt[0].dims.length === 3 ? lagDapSvar(felt[0]) : lagDapFlere(felt);
}

/** Svarer på alle thredds.met.no-forespørsler i en Playwright-side ut fra variabler og utsnitt i URL-en. */
async function stubMet(page, verdi = () => 1) {
  await page.route(/thredds\.met\.no/, route => {
    const url = route.request().url();
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
    return route.fulfill({
      status: 200, contentType: "application/octet-stream",
      headers: { "access-control-allow-origin": "*" },
      body: Buffer.from(svarForUrl(url, verdi)),
    });
  });
}

module.exports = { lagDapSvar, svarForUrl, lesSporring, stubMet };
