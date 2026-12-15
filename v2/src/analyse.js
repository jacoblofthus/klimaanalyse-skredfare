/* Nye analyser (rene funksjoner) på døgnserier. v: Float32Array/Array, t0 i ms UTC, NaN hoppes over.
   Datoer regnes i UTC. */
(function (root) {
  "use strict";
  const motor = (typeof module !== "undefined" && module.exports) ? require("./motor.js") : root.AVKlima;
  const DAG = 864e5;
  const MAKS_NAN = 0.02;

  // Grupperer indekser per kalenderår (UTC): {år: {fra, til(eksklusiv), n(dager i år i serien)}}
  function aarGrupper(len, t0) {
    const g = {};
    for (let i = 0; i < len; i++) {
      const y = new Date(t0 + i * DAG).getUTCFullYear();
      if (!g[y]) g[y] = { fra: i, til: i + 1 };
      else g[y].til = i + 1;
    }
    return g;
  }
  const antallNaN = (v, fra, til) => { let n = 0; for (let i = fra; i < til; i++) if (isNaN(v[i])) n++; return n; };
  const godkjent = (v, g) => antallNaN(v, g.fra, g.til) <= MAKS_NAN * (g.til - g.fra);
  const dagerIAar = y => (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / DAG;
  const heleAar = (g, y) => (g.til - g.fra) === dagerIAar(y);

  function aarsnormal(rr, t0, fra = 1991, til = 2020) {
    const g = aarGrupper(rr.length, t0);
    let s = 0, n = 0;
    for (let y = fra; y <= til; y++) {
      const gy = g[y];
      if (!gy || !heleAar(gy, y) || !godkjent(rr, gy)) continue;
      let sum = 0;
      for (let i = gy.fra; i < gy.til; i++) if (!isNaN(rr[i])) sum += rr[i];
      s += sum; n++;
    }
    return n ? s / n : NaN;
  }

  const sandersenTerskel = aarsnormalMm => 0.08 * aarsnormalMm;

  function sammendrag(perAar) {
    const aar = Object.keys(perAar).map(Number).sort((a, b) => a - b);
    if (!aar.length) return { snitt: NaN, maks: null, trend: { stigning: null, p: null } };
    const ys = aar.map(y => perAar[y]);
    let maks = { aar: aar[0], n: ys[0] };
    aar.forEach((y, i) => { if (ys[i] > maks.n) maks = { aar: y, n: ys[i] }; });
    const t = motor._trend(aar, ys);
    return {
      snitt: ys.reduce((a, b) => a + b, 0) / ys.length,
      maks,
      trend: t ? { stigning: t.stigning, p: t.p } : { stigning: null, p: null },
    };
  }

  function doegnOverTerskel(rr, t0, terskel) {
    const g = aarGrupper(rr.length, t0);
    const perAar = {};
    for (const y of Object.keys(g)) {
      if (!godkjent(rr, g[y])) continue;
      let n = 0;
      for (let i = g[y].fra; i < g[y].til; i++) if (rr[i] >= terskel) n++;
      perAar[y] = n;
    }
    return { perAar, ...sammendrag(perAar) };
  }

  function storeHendelser(v, t0, { n = 10, avstand = 5, sum = 1, maaneder = null } = {}) {
    const kandidater = [];
    for (let i = sum - 1; i < v.length; i++) {
      let s = 0, ok = true;
      for (let k = i - sum + 1; k <= i; k++) { if (isNaN(v[k])) { ok = false; break; } s += v[k]; }
      if (!ok || s <= 0) continue;
      if (maaneder && !maaneder.includes(new Date(t0 + i * DAG).getUTCMonth() + 1)) continue;
      kandidater.push({ i, verdi: s });
    }
    kandidater.sort((a, b) => b.verdi - a.verdi || a.i - b.i);
    const valgt = [];
    for (const k of kandidater) {
      if (valgt.length >= n) break;
      if (valgt.every(x => Math.abs(x.i - k.i) >= avstand)) valgt.push(k);
    }
    return valgt.map(k => ({ dato: new Date(t0 + k.i * DAG).toISOString().slice(0, 10), verdi: k.verdi }));
  }

  function maanedsfordeling(hendelser) {
    const m = new Array(12).fill(0);
    for (const h of hendelser) m[+h.dato.slice(5, 7) - 1]++;
    return m;
  }

  function nullgradspasseringer(tg, t0) {
    const g = aarGrupper(tg.length, t0);
    const perAar = {};
    for (const y of Object.keys(g)) {
      if (!godkjent(tg, g[y])) continue;
      let n = 0;
      for (let i = g[y].fra; i < g[y].til; i++) {
        if (i === 0 || isNaN(tg[i]) || isNaN(tg[i - 1])) continue;
        if ((tg[i - 1] <= 0) !== (tg[i] <= 0)) n++;
      }
      perAar[y] = n;
    }
    const { snitt, trend } = sammendrag(perAar);
    return { perAar, snitt, trend };
  }

  const api = { aarsnormal, sandersenTerskel, doegnOverTerskel, storeHendelser, maanedsfordeling, nullgradspasseringer };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKAnalyse = api;
})(typeof self !== "undefined" ? self : this);
