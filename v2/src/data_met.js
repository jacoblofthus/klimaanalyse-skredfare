/* MET-henting (seNorge via thredds.met.no, DAP2) styrt av valgte skredtyper.
   Rene funksjoner pluss henteløkke; nettverket (hent) kan sendes inn for test. */
(function (root) {
  "use strict";
  const MET_URL = "https://thredds.met.no/thredds/dodsC/senorge";
  const MELDING_UTENFOR = "Punktet ligger utenfor seNorge-dataene (sjø eller utenfor Norge). Velg et punkt på land.";
  const FRA_AAR = 1958, TIL_AAR = 2025;
  const SNOFILER = { sd: ["sd", "snow_depth"], fsw: ["fsw", "snow_amount"], sdfsw: ["sdfsw", "snow_depth"], qtt: ["qtt", "runoff_amount"], qsw: ["qsw", "snow_melt"] };

  class UtenforData extends Error {
    constructor() { super(MELDING_UTENFOR); this.name = "UtenforData"; }
  }

  function variablerFor(skredtyper) {
    const har = t => skredtyper.includes(t);
    const v = ["rr", "tg"];
    if (har("sno") || har("sorpe")) v.push("sd", "fsw", "sdfsw");
    if (har("sorpe") || har("jord")) v.push("qtt", "qsw");
    return v;
  }

  // Leser DAP2-binærsvar (.dods) med ett eller flere Grid-/Array-felt av Float32/Float64/Int.
  function lesDap(buf) {
    const b = new Uint8Array(buf), mark = [10, 68, 97, 116, 97, 58, 10]; // "\nData:\n"
    let p = -1;
    for (let i = 0; i < Math.min(b.length, 200000); i++) {
      let ok = true;
      for (let k = 0; k < 7; k++) if (b[i + k] !== mark[k]) { ok = false; break; }
      if (ok) { p = i + 7; break; }
    }
    if (p < 0) throw new Error("Ugyldig DAP-svar");
    const dds = new TextDecoder().decode(b.subarray(0, p));
    const felt = [...dds.matchAll(/(Float32|Float64|Int16|Int32)\s+(\w+)\[[^;]*;/g)].map(m => ({ type: m[1], navn: m[2] }));
    const dv = new DataView(buf), ut = {};
    for (const f of felt) {
      const n = dv.getInt32(p); p += 8;
      const a = f.type === "Float64" ? new Float64Array(n) : new Float32Array(n);
      if (f.type === "Float32") for (let i = 0; i < n; i++, p += 4) a[i] = dv.getFloat32(p);
      else if (f.type === "Float64") for (let i = 0; i < n; i++, p += 8) a[i] = dv.getFloat64(p);
      else for (let i = 0; i < n; i++, p += 4) a[i] = dv.getInt32(p);   // Int16 sendes som 32 bit i XDR
      if (!(f.navn in ut)) ut[f.navn] = a;
    }
    return ut;
  }

  const dagerI = y => (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365;
  const sel = (a, b, c, d, e, f) => `%5B${a}:1:${b}%5D%5B${c}:1:${d}%5D%5B${e}:1:${f}%5D`;

  // ---- nettverk: kø, tidsavbrudd og nye forsøk
  let aktive = 0; const venter = [];
  function ko(f) {
    return new Promise((res, rej) => {
      const kj = () => { aktive++; f().then(res, rej).finally(() => { aktive--; if (venter.length) venter.shift()(); }); };
      aktive < 6 ? kj() : venter.push(kj);
    });
  }
  async function hentBin(hent, u) {
    let feil;
    for (let k = 0; k < 4; k++) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 90000);
      try {
        const r = await hent(u, { signal: ac.signal });
        if (r.ok) return await r.arrayBuffer();
        feil = new Error(`HTTP ${r.status}`);
        if (r.status < 500 && r.status !== 429) break;
      } catch (e) { feil = e; } finally { clearTimeout(t); }
      await new Promise(z => setTimeout(z, 2000 * (k + 1)));
    }
    throw feil;
  }

  // ---- mellomlager i nettleseren (IndexedDB, 30 døgn); uten IndexedDB (Node) hentes alt fra nett
  const MLAGER = (() => {
    let dbp = null;
    const finnes = () => typeof indexedDB !== "undefined";
    const db = () => dbp || (dbp = new Promise((res, rej) => {
      const q = indexedDB.open("avk2-met", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("svar", { keyPath: "u" }).createIndex("t", "t");
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    }));
    const tx = (m, f) => db().then(d => new Promise((res, rej) => {
      const t = d.transaction("svar", m), r = f(t.objectStore("svar"));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
    }));
    return {
      hent: u => finnes() ? tx("readonly", st => st.get(u)).then(r => r && Date.now() - r.t < 30 * 864e5 ? r.b : null).catch(() => null) : Promise.resolve(null),
      lagre: (u, b) => finnes() ? tx("readwrite", st => st.put({ u, b, t: Date.now() })).catch(() => {}) : Promise.resolve(),
      rydd: (maks = 2000) => finnes() ? tx("readwrite", st => {
        const q = st.count();
        q.onsuccess = () => {
          let k = q.result - maks; if (k <= 0) return;
          st.index("t").openCursor().onsuccess = e => { const c = e.target.result; if (c && k-- > 0) { c.delete(); c.continue(); } };
        };
      }).catch(() => {}) : Promise.resolve(),
    };
  })();
  const hentBinM = async (hent, u) => {
    const b = await MLAGER.hent(u);
    if (b) return { b, lager: true };
    const nb = await ko(() => hentBin(hent, u));
    MLAGER.lagre(u, nb);
    return { b: nb, lager: false };
  };

  const gyldig = v => v > -900 && v < 1e20;

  async function hentMet({ nord, ost, radius = 3, variabler, fremdrift = () => {}, hent }) {
    if (!hent) hent = (u, o) => fetch(u, o);
    const R = radius, B = 2 * R + 1, NC = B * B;
    const vars = [...new Set(["rr", ...variabler])];
    const ukjent = vars.filter(v => v !== "rr" && v !== "tg" && !SNOFILER[v]);
    if (ukjent.length) throw new Error("Ukjent MET-variabel: " + ukjent.join(", "));
    const ci = Math.ceil(ost / 1000) - 1, cj = Math.ceil(nord / 1000) - 1;
    const x0 = ci + 75 - R, x1 = ci + 75 + R, yN0 = 7999 - (cj + R), yN1 = 7999 - (cj - R), yS0 = cj - 6450 - R, yS1 = cj - 6450 + R;
    if (x0 < 0 || x1 > 1194 || yS0 < 0 || yS1 > 1549 || yN0 < 0 || yN1 > 7999) throw new UtenforData();

    const AAR = []; for (let y = FRA_AAR; y <= TIL_AAR; y++) AAR.push(y);
    const ND = AAR.reduce((s, y) => s + dagerI(y), 0);
    const V = {}; vars.forEach(k => V[k] = new Float32Array(ND * NC).fill(NaN));
    const off = {}; let d0 = 0; AAR.forEach(y => { off[y] = d0; d0 += dagerI(y); });
    // legg et årsblokk [t][rad][x] inn som [dag][celle], celle = radSør * B + x
    const legg = (k, a, y, nordForst) => {
      const L = dagerI(y), o0 = off[y] * NC;
      for (let t = 0; t < L; t++) for (let r = 0; r < B; r++) {
        const rs = nordForst ? B - 1 - r : r;
        for (let x = 0; x < B; x++) V[k][o0 + t * NC + rs * B + x] = a[t * NC + r * B + x];
      }
    };

    const jobber = [];
    const medTg = vars.includes("tg");
    for (const y of AAR) {   // lengste jobber (nedbør/temperatur) først
      const L = dagerI(y), s = sel(0, L - 1, yN0, yN1, x0, x1);
      jobber.push([`${MET_URL}/seNorge_2018/Archive/seNorge2018_${y}.nc.dods?rr${s}` + (medTg ? `,tg${s}` : ""),
        d => { legg("rr", d.rr, y, true); if (medTg) legg("tg", d.tg, y, true); }]);
    }
    for (const k of ["sd", "fsw", "sdfsw", "qtt", "qsw"]) {
      if (!vars.includes(k)) continue;
      const [mappe, v] = SNOFILER[k];
      for (const y of AAR) jobber.push([`${MET_URL}/seNorge_snow/${mappe}/${mappe}_${y}.nc.dods?${v}${sel(0, dagerI(y) - 1, yS0, yS1, x0, x1)}`, d => legg(k, d[v], y, false)]);
    }
    let alt = null;
    jobber.push([`${MET_URL}/geoinfo/seNorge2018_dem_UTM33.nc.dods?elevation%5B${yN0}:1:${yN1}%5D%5B${x0}:1:${x1}%5D`, d => {
      alt = new Float32Array(NC);
      for (let r = 0; r < B; r++) for (let x = 0; x < B; x++) alt[(B - 1 - r) * B + x] = d.elevation[r * B + x];
    }]);

    // fremdrift: vekt per fil etter målt hentetid (nedbør/temperatur ca. 6 ganger snøfilene)
    const t0 = Date.now(), N = jobber.length;
    const vekt = u => u.includes("/Archive/") ? 6 : 1, W = jobber.reduce((a, [u]) => a + vekt(u), 0);
    let ferdig = 0, wFerdig = 0, wNett = 0, feil = null;
    const vis = () => {
      const pst = Math.min(99, Math.floor(100 * wFerdig / W)), rest = W - wFerdig;
      const perVekt = wNett >= 30 ? (Date.now() - t0) / wNett / 1000 : 0.4;
      const igjen = rest * perVekt, brukt = Math.round((Date.now() - t0) / 1000);
      const tid = rest <= 0 ? "" : igjen < 45 ? ", under 1 min igjen" : `, ca. ${Math.ceil(igjen / 60)} min igjen`;
      fremdrift(pst, `Henter klimadata: ${pst} % ferdig (${ferdig} av ${N} filer)${tid}. Brukt ${brukt < 60 ? brukt + " s" : Math.floor(brukt / 60) + " min " + (brukt % 60) + " s"}.`);
    };
    vis();
    const tikk = typeof setInterval !== "undefined" ? setInterval(vis, 1000) : null;
    try {
      await Promise.all(jobber.map(([u, f]) => hentBinM(hent, u).then(({ b, lager }) => {
        f(lesDap(b)); ferdig++; wFerdig += vekt(u); if (!lager) wNett += vekt(u); vis();
      }).catch(e => { feil = feil || e; })));
    } finally { if (tikk) clearInterval(tikk); }
    if (feil) throw new Error(`Kunne ikke hente alle data fra MET: ${feil.message}. Prøv igjen (det som er hentet, er lagret).`);
    MLAGER.rydd();

    // rensing: fyllverdier. Uten nedbørverdi er cellen sjø eller utenfor Norge.
    for (let i = 0; i < V.rr.length; i++) {
      if (!gyldig(V.rr[i])) { for (const k of vars) V[k][i] = NaN; continue; }
      if (V.tg && !gyldig(V.tg[i])) V.tg[i] = NaN;
      if (V.sd && V.sd[i] >= 6000) V.sd[i] = 0;
      if (V.fsw && V.fsw[i] >= 250) V.fsw[i] = 0;
      if (V.sdfsw && V.sdfsw[i] >= 6000) V.sdfsw[i] = 0;
      for (const k of ["qtt", "qsw"]) if (V[k] && !gyldig(V[k][i])) V[k][i] = NaN;
    }
    const celle = (di, dj) => {
      const c = (dj + R) * B + (di + R), serier = {};
      for (const k of vars) { const a = new Float32Array(ND); for (let t = 0; t < ND; t++) a[t] = V[k][t * NC + c]; serier[k] = a; }
      const h = alt ? alt[c] : NaN;
      return { di, dj, alt: gyldig(h) ? Math.round(h) : NaN, serier };
    };
    const punkt = celle(0, 0);
    if (punkt.serier.rr.every(v => Number.isNaN(v))) throw new UtenforData();
    const celler = [];
    for (let di = -R; di <= R; di++) for (let dj = -R; dj <= R; dj++) {
      const c = di === 0 && dj === 0 ? punkt : celle(di, dj);
      if (c.serier.rr.every(v => Number.isNaN(v)) || !(c.alt > -100)) continue;
      celler.push(c);
    }
    return { t0: Date.UTC(FRA_AAR, 0, 1), dager: ND, ci, cj, radius: R, celler, punkt };
  }

  const api = { variablerFor, lesDap, hentMet, UtenforData };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKDataMet = api;
})(typeof self !== "undefined" ? self : this);
