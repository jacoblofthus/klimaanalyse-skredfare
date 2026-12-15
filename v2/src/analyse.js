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

  // Vinterår = september–august, oppkalt etter året det slutter. Returnerer {aar: {fra, til}} for vinterår
  // som finnes helt i serien (fra 1. sep til og med 31. aug).
  function heleVinteraar(len, t0, fra, til) {
    const ut = {};
    for (let y = fra; y <= til; y++) {
      const a = Math.round((Date.UTC(y - 1, 8, 1) - t0) / DAG), b = Math.round((Date.UTC(y, 8, 1) - t0) / DAG);
      if (a >= 0 && b <= len) ut[y] = { fra: a, til: b };
    }
    return ut;
  }

  // Rullerende d-døgnssum av qtt, datert til siste døgn; bare når sd >= sdMin første døgn i vinduet.
  function maskertSerie(qtt, sd, d, sdMin) {
    const ut = new Float64Array(qtt.length).fill(NaN);
    for (let i = d - 1; i < qtt.length; i++) {
      const start = i - d + 1;
      if (isNaN(sd[start])) continue;
      if (sd[start] < sdMin) { ut[i] = 0; continue; }
      let s = 0, ok = true;
      for (let k = start; k <= i; k++) { if (isNaN(qtt[k])) { ok = false; break; } s += qtt[k]; }
      if (ok) ut[i] = s;
    }
    return ut;
  }

  function vannPaaSno({ qtt, qsw, sd, t0 }, { sdMin = 5, varigheter = [1, 3, 5] } = {}) {
    const vint = heleVinteraar(qtt.length, t0, 1959, 2025);
    const ut = {};
    for (const d of varigheter) {
      const m = maskertSerie(qtt, sd, d, sdMin);
      const perAar = [];
      for (const y of Object.keys(vint)) {
        let maks = null;
        for (let i = vint[y].fra; i < vint[y].til; i++) if (!isNaN(m[i]) && (maks === null || m[i] > maks)) maks = m[i];
        if (maks !== null) perAar.push({ aar: +y, verdi: maks });
      }
      const aarsmaks = perAar.map(x => x.verdi);
      const hend = storeHendelser(m, t0, { n: 10, avstand: 5, sum: 1 });
      const andeler = hend.map(h => {
        const i = Math.round((Date.parse(h.dato) - t0) / DAG);
        let q = 0, w = 0;
        for (let k = i - d + 1; k <= i; k++) { q += qtt[k]; w += isNaN(qsw[k]) ? 0 : qsw[k]; }
        return q > 0 ? Math.min(1, Math.max(0, w / q)) : 0;
      });
      ut[d] = {
        aarsmaks, aarsmaksPerAar: perAar, gumbel: motor._gumbel(aarsmaks),
        andelSmelting: andeler.length ? andeler.reduce((a, b) => a + b, 0) / andeler.length : null,
      };
    }
    return ut;
  }

  function nysnoFulgtAvRegn({ fsw, rr, tg, t0 }, { fswMin = 20, regnMin = 10, dager = 3 } = {}) {
    const ut = [];
    let sist = -Infinity;
    for (let i = 2; i < fsw.length; i++) {
      if (i - sist < dager) continue;
      const f3 = fsw[i] + fsw[i - 1] + fsw[i - 2];
      if (isNaN(f3) || f3 < fswMin) continue;
      let regn = 0;
      for (let k = i + 1; k <= i + dager && k < fsw.length; k++) {
        if (isNaN(rr[k]) || isNaN(fsw[k]) || isNaN(tg[k]) || !(tg[k] > 0)) continue;
        regn += Math.max(rr[k] - fsw[k], 0);
      }
      if (regn >= regnMin) {
        ut.push({ dato: new Date(t0 + i * DAG).toISOString().slice(0, 10), fsw3: f3, regn3: regn });
        sist = i;
      }
    }
    return ut;
  }

  function rangering(aarsmaks, aar) {
    const sortert = [...aarsmaks].sort((a, b) => b.verdi - a.verdi);
    return aar.map(y => ({ aar: y, rang: sortert.findIndex(x => x.aar === y) + 1, av: sortert.length }))
      .filter(r => r.rang > 0);
  }


  // ---------------------------------------------------------------- årsmaksimum og Gumbel (felles for temakort og starttrinn 3)
  const iso = (t0, i) => new Date(t0 + i * DAG).toISOString().slice(0, 10);
  // Årsmaks per kalenderår eller vinterår (september–august, sluttår); år med < 360 døgn eller > 2 % manglende utelates.
  // -> [{aar, verdi, dato}] sortert etter år
  function aarsmaks(v, t0, { vinter = false } = {}) {
    const g = new Map();
    for (let i = 0; i < v.length; i++) {
      const d = new Date(t0 + i * DAG), y = vinter && d.getUTCMonth() >= 8 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
      let o = g.get(y); if (!o) g.set(y, o = { n: 0, nan: 0, maks: -Infinity, i: -1 });
      o.n++;
      if (isNaN(v[i])) o.nan++; else if (v[i] > o.maks) { o.maks = v[i]; o.i = i; }
    }
    const ut = [];
    for (const [y, o] of g) if (o.n >= 360 && o.nan <= MAKS_NAN * o.n && o.i >= 0) ut.push({ aar: y, verdi: o.maks, dato: iso(t0, o.i) });
    return ut.sort((a, b) => a.aar - b.aar);
  }
  const yT = T => -Math.log(-Math.log(1 - 1 / T));
  // Gumbel-verdi for returperiode T fra en tilpasning fra motor._gumbel (samme som motorens retur-verdier).
  const gumbelVerdi = (G, T) => G.mu + G.beta * yT(T);
  // Cellens Gumbel-verdi for vilkårlig T fra lagrede 100- og 1000-årsverdier i landsrasteret (eksakt for Gumbel), fra versjon 1.
  const celleT = (s, T) => { if (!s || !(s.T1000 > s.T100)) return s ? s.T100 : NaN; const b = (s.T1000 - s.T100) / (yT(1000) - yT(100)); return s.T100 + b * (yT(T) - yT(100)); };
  // Døgnnedbør for returperiode T i hver MET-celle: Gumbel på årsmaksimum per kalenderår av rr (samme som temaet doegnnedbor).
  // met: {t0, celler:[{di, dj, serier:{rr}}]} -> {verdier: Map("di,dj" -> mm), periode: [fra, til] | null}
  function doegnnedborT(met, T) {
    const verdier = new Map(); let periode = null;
    for (const c of met.celler) {
      if (!c.serier.rr) continue;
      const am = aarsmaks(c.serier.rr, met.t0), G = motor._gumbel(am.map(a => a.verdi));
      if (G) verdier.set(`${c.di},${c.dj}`, gumbelVerdi(G, T));
      if (am.length && !periode) periode = [am[0].aar, am[am.length - 1].aar];
    }
    return { verdier, periode };
  }

  const api = { aarsmaks, gumbelVerdi, celleT, doegnnedborT, aarsnormal, sandersenTerskel, doegnOverTerskel, storeHendelser, maanedsfordeling, nullgradspasseringer, vannPaaSno, nysnoFulgtAvRegn, rangering };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKAnalyse = api;
})(typeof self !== "undefined" ? self : this);
