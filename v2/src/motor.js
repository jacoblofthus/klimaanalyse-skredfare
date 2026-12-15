/* AV-Klima beregningsmotor (JS).
   Grunnmetode som AV-Klima (Asplan Viak for NVE). Utvidet med analyser som i NGI-rapporter
   (POT/GPD-returverdier for 1-/3-døgns nedbør og nysnøtilvekst, vinterår, vindroser for
   kalde tørre dager og 3-timers snøintensitet, vær ved skredhendelser).
   Inndata: rå GTS-svar per tema ({Theme, StartDate, NoDataValue, X, Y, Altitude, Data}). */
(function (root) {
  "use strict";
  const NORMAL = [1991, 2020], NORMAL_GML = [1961, 1990];
  const RETUR = [20, 50, 100, 300, 1000, 5000];
  const TERSKEL = 0.2;
  const KJERNE = ["rr", "tm", "sd", "sdfsw3d", "fsw"];
  const VIND = ["windDirection10m24h06", "windSpeed10m24h06", "rrl"];
  const VIND3T = ["windDirection10m3h", "windSpeed10m3h", "rr3h", "tm3h"];
  const SNO3T_KANTER = [0.1, 0.5, 1, 2, 5, 10, Infinity];   // mm per 3 t
  const SNO3T_TEMP = 1.0;                                     // °C, nedbør som snø når tm3h ≤ 1 °C
  const DAG = 864e5, TRE_T = 108e5;

  // "01.01.1958 06:00:00" -> ms (UTC) / dagnummer
  const tid = s => { const [d, m, y] = s.slice(0, 10).split("."); const h = +(s.slice(11, 13) || 0); return Date.UTC(+y, +m - 1, +d, h); };
  const dagnr = s => Math.floor(tid(s) / DAG);
  const iso = n => new Date(n * DAG).toISOString().slice(0, 10);
  const rens = r => r.Data.map(v => (v === r.NoDataValue || v == null) ? NaN : v);

  const nanMean = a => { let s = 0, n = 0; for (const v of a) if (!isNaN(v)) { s += v; n++; } return n ? s / n : NaN; };
  const nanSum = a => { let s = 0; for (const v of a) if (!isNaN(v)) s += v; return s; };
  const nanMax = a => { let m = -Infinity; for (const v of a) if (!isNaN(v) && v > m) m = v; return m === -Infinity ? NaN : m; };
  const nanMin = a => { let m = Infinity; for (const v of a) if (!isNaN(v) && v < m) m = v; return m === Infinity ? NaN : m; };
  const r1 = (v, d = 1) => (v == null || isNaN(v)) ? null : Math.round(v * 10 ** d) / 10 ** d;

  function rullSum(a, n) {
    const o = new Array(a.length).fill(NaN);
    for (let i = n - 1; i < a.length; i++) {
      let s = 0, bad = false;
      for (let k = i - n + 1; k <= i; k++) { if (isNaN(a[k])) { bad = true; break; } s += a[k]; }
      if (!bad) o[i] = s;
    }
    return o;
  }

  // ---------------------------------------------------------------- statistikkhjelp
  function lgamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015;
    for (const k of c) s += k / ++y;
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  function betacf(a, b, x) {
    const F = v => (Math.abs(v) < 1e-30 ? 1e-30 : v);
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 / F(1 - qab * x / qap), h = d;
    for (let m = 1; m <= 200; m++) {
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 / F(1 + aa * d); c = F(1 + aa / c); h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 / F(1 + aa * d); c = F(1 + aa / c);
      const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-12) break;
    }
    return h;
  }
  function ibeta(x, a, b) {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  function trend(xs, ys) {
    const n = xs.length; if (n < 3) return null;
    const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    const b = sxy / sxx, a = my - b * mx, r = syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0, df = n - 2;
    const t = r * Math.sqrt(df / Math.max(1e-300, 1 - r * r));
    const p = ibeta(df / (df + t * t), df / 2, 0.5);
    return { stigning: b, konstant: a, p, x: [xs[0], xs[n - 1]], y: [a + b * xs[0], a + b * xs[n - 1]] };
  }
  // numerisk Hessian (2 parametre)
  function hessian(f, p) {
    const h = p.map(v => 1e-4 * Math.max(1, Math.abs(v))), H = [[0, 0], [0, 0]];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const q = (si, sj) => { const x = p.slice(); x[i] += si * h[i]; x[j] += sj * h[j]; return f(x); };
      H[i][j] = (q(1, 1) - q(1, -1) - q(-1, 1) + q(-1, -1)) / (4 * h[i] * h[j]);
    }
    const det = H[0][0] * H[1][1] - H[0][1] * H[1][0];
    return [[H[1][1] / det, -H[0][1] / det], [-H[1][0] / det, H[0][0] / det]];   // kovarians
  }
  function nelderMead(f, x0, steg, iter = 600) {
    let S = [x0, ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? steg[j] : 0)))].map(x => ({ x, f: f(x) }));
    for (let k = 0; k < iter; k++) {
      S.sort((a, b) => a.f - b.f);
      if (Math.abs(S[S.length - 1].f - S[0].f) < 1e-10 * (1 + Math.abs(S[0].f))) break;
      const n = x0.length, c = x0.map((_, j) => S.slice(0, n).reduce((s, p) => s + p.x[j], 0) / n);
      const pt = a => c.map((v, j) => v + a * (S[n].x[j] - v)), ev = x => ({ x, f: f(x) });
      const r = ev(pt(-1));
      if (r.f < S[0].f) { const e = ev(pt(-2)); S[n] = e.f < r.f ? e : r; }
      else if (r.f < S[n - 1].f) S[n] = r;
      else { const co = ev(pt(r.f < S[n].f ? -0.5 : 0.5));
        if (co.f < Math.min(r.f, S[n].f)) S[n] = co;
        else S = S.map((p, i) => i === 0 ? p : ev(p.x.map((v, j) => S[0].x[j] + 0.5 * (v - S[0].x[j])))); }
    }
    S.sort((a, b) => a.f - b.f); return S[0].x;
  }
  const Z95 = 1.959963984540054;
  function returAkse() {
    const T = []; for (let i = 0; i < 200; i++) T.push(1.01 * Math.pow(5000 / 1.01, i / 199));
    RETUR.forEach(t => { if (!T.includes(t)) T.push(t); }); return T.sort((a, b) => a - b);
  }

  // ------------------------------------------------------------------ Gumbel (MLE)
  function gumbel(maks) {
    const x = maks.filter(v => v != null && !isNaN(v)), n = x.length;
    if (n < 5) return null;
    const mean = x.reduce((s, v) => s + v, 0) / n;
    const sd = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
    if (!(sd > 0)) return null;
    const xmin = Math.min(...x);
    const f = b => { let sw = 0, sxw = 0; for (const v of x) { const w = Math.exp(-(v - xmin) / b); sw += w; sxw += v * w; } return b - mean + sxw / sw; };
    let lo = 1e-6 * sd, hi = 10 * sd;
    while (f(hi) < 0) hi *= 2;
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; }
    const beta = (lo + hi) / 2;
    const mu = xmin - beta * Math.log(x.reduce((s, v) => s + Math.exp(-(v - xmin) / beta), 0) / n);
    const nll = p => { const [m, b] = p; if (b <= 0) return Infinity; let s = 0; for (const v of x) { const z = (v - m) / b; s += Math.log(b) + z + Math.exp(-z); } return s; };
    const C = hessian(nll, [mu, beta]);
    const niva = T => { const y = -Math.log(-Math.log(1 - 1 / T)), xT = mu + beta * y;
      const se = Math.sqrt(Math.max(0, C[0][0] + 2 * y * C[0][1] + y * y * C[1][1])); return [xT, xT - Z95 * se, xT + Z95 * se]; };
    const T = returAkse(), k = T.map(niva), sortert = [...x].sort((a, b) => b - a);
    return { metode: "gumbel", mu, beta, n, T, x: k.map(v => v[0]), lav: k.map(v => v[1]), hoy: k.map(v => v[2]),
      emp_T: sortert.map((_, i) => (n + 1) / (i + 1)), emp_x: sortert,
      retur: RETUR.map(t => { const v = niva(t); return { T: t, x: v[0], lav: v[1], hoy: v[2] }; }),
      periode: x => 1 / (1 - Math.exp(-Math.exp(-(x - mu) / beta))) };
  }

  // ------------------------------------------------ POT med generalisert Pareto (MLE)
  // Uavhengige topper: største verdi først, ingen to topper nærmere enn `avstand` døgn.
  // Terskel u = verdien til topp nr. N+1, N = λ·antall år.
  function pot(serie, lambdaMaal, avstand) {
    const gyldig = serie.filter(v => !isNaN(v)).length, aar = gyldig / 365.25;
    const N = Math.round(lambdaMaal * aar);
    const idx = []; serie.forEach((v, i) => { if (!isNaN(v) && v > 0) idx.push(i); });
    idx.sort((a, b) => serie[b] - serie[a]);
    const sperret = new Uint8Array(serie.length), topper = [];
    for (const i of idx) {
      if (sperret[i]) continue;
      topper.push(serie[i]);
      for (let k = Math.max(0, i - avstand + 1); k <= Math.min(serie.length - 1, i + avstand - 1); k++) sperret[k] = 1;
      if (topper.length > N) break;
    }
    if (topper.length < 20) return null;
    const n = Math.min(N, topper.length - 1), u = topper[n], y = topper.slice(0, n).map(v => v - u);
    const lam = n / aar;
    const nll = p => { const [s, xi] = p; if (s <= 0) return Infinity; let L = n * Math.log(s);
      if (Math.abs(xi) < 1e-7) { for (const v of y) L += v / s; return L; }
      for (const v of y) { const z = 1 + xi * v / s; if (z <= 0) return Infinity; L += (1 + 1 / xi) * Math.log(z); } return L; };
    const m = y.reduce((s, v) => s + v, 0) / n, va = y.reduce((s, v) => s + (v - m) ** 2, 0) / (n - 1);
    let xi0 = Math.max(-0.4, Math.min(0.4, 0.5 * (1 - m * m / va))), s0 = 0.5 * m * (m * m / va + 1);
    const opt = nelderMead(q => nll([Math.exp(q[0]), q[1]]), [Math.log(s0), xi0], [0.2, 0.1]);
    const sigma = Math.exp(opt[0]), xi = opt[1];
    const C = hessian(nll, [sigma, xi]);
    const niva = T => {
      const L = lam * T; if (L <= 1) return [u, u, u];
      let xT, gs, gx;
      if (Math.abs(xi) < 1e-6) { const l = Math.log(L); xT = u + sigma * l; gs = l; gx = sigma * l * l / 2; }
      else { const p = Math.pow(L, xi); xT = u + sigma / xi * (p - 1); gs = (p - 1) / xi; gx = -sigma / (xi * xi) * (p - 1) + sigma / xi * p * Math.log(L); }
      const se = Math.sqrt(Math.max(0, gs * gs * C[0][0] + 2 * gs * gx * C[0][1] + gx * gx * C[1][1]));
      return [xT, xT - Z95 * se, xT + Z95 * se];
    };
    const T = returAkse().filter(t => lam * t > 1), k = T.map(niva);
    const emp = topper.slice(0, n);
    return { metode: "pot", u, sigma, xi, lambda: lam, n, aar, T, x: k.map(v => v[0]), lav: k.map(v => v[1]), hoy: k.map(v => v[2]),
      emp_T: emp.map((_, i) => (n + 1) / ((i + 1) * lam)), emp_x: emp,
      retur: RETUR.map(t => { const v = niva(t); return { T: t, x: v[0], lav: v[1], hoy: v[2] }; }) };
  }

  // --------------------------------------------------------------- årsstatistikk
  function aarsserie(aar, verdi, fn, dager) {
    const grupper = new Map();
    aar.forEach((y, i) => { if (!grupper.has(y)) grupper.set(y, []); grupper.get(y).push(i); });
    const xs = [], ys = [];
    for (const [y, idx] of grupper) {
      if (idx.length < 360) continue;                              // ufullstendig år/vinterår
      const v = idx.map(i => verdi[i]);
      if (v.filter(isNaN).length / v.length > 0.02) continue;
      xs.push(y); ys.push(fn(v));
    }
    const snitt = p => { const v = ys.filter((_, i) => xs[i] >= p[0] && xs[i] <= p[1]); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
    const res = { aar: xs, verdi: ys.map(v => r1(v, 2)), snitt_alle: ys.length ? ys.reduce((s, x) => s + x, 0) / ys.length : null,
      snitt_normal: snitt(NORMAL), snitt_normal_gml: snitt(NORMAL_GML), trend: trend(xs, ys) };
    if (dager) {
      const ok = new Set(xs); let bi = -1;
      verdi.forEach((v, i) => { if (ok.has(aar[i]) && !isNaN(v) && (bi < 0 || v > verdi[bi])) bi = i; });
      if (bi >= 0) res.maks = { dato: iso(dager[bi]), verdi: verdi[bi] };
    }
    return res;
  }

  function normaler(dt, tm, rr, fsw) {
    const res = { mnd: [], nedbor: [], hnw: [], temp: [], temp_maks: [], temp_min: [] };
    const sel = dt.map(d => d.y >= NORMAL[0] && d.y <= NORMAL[1]);
    for (let m = 1; m <= 12; m++) {
      const tAlle = [], sum = {}, hsum = {}, tAar = {};
      dt.forEach((d, i) => {
        if (!sel[i] || d.m !== m) return;
        tAlle.push(tm[i]);
        (sum[d.y] = sum[d.y] || []).push(rr[i]); (hsum[d.y] = hsum[d.y] || []).push(fsw[i]); (tAar[d.y] = tAar[d.y] || []).push(tm[i]);
      });
      const snitt = o => { const v = Object.values(o).map(nanSum); return v.reduce((s, x) => s + x, 0) / v.length; };
      const mndT = Object.values(tAar).map(nanMean);
      res.mnd.push(m); res.temp.push(r1(nanMean(tAlle)));
      res.nedbor.push(r1(snitt(sum))); res.hnw.push(r1(snitt(hsum)));
      res.temp_maks.push(r1(Math.max(...mndT))); res.temp_min.push(r1(Math.min(...mndT)));
    }
    res.aarsnedbor = Math.round(res.nedbor.reduce((s, v) => s + v, 0));
    res.aarshnw = Math.round(res.hnw.reduce((s, v) => s + v, 0));
    res.aarstemp = r1(nanMean(tm.filter((_, i) => sel[i])));
    return res;
  }

  function snoperiode(dt, sd, tm) {
    const sd7 = rullSum(sd, 7).map(v => v / 7), tm7 = rullSum(tm, 7).map(v => v / 7);
    const rad = new Map();
    dt.forEach((d, i) => {
      if (d.y < NORMAL[0] || d.y > NORMAL[1] || (d.m === 2 && d.d === 29)) return;
      const k = d.m * 100 + d.d; if (!rad.has(k)) rad.set(k, [[], []]);
      rad.get(k)[0].push(sd7[i]); rad.get(k)[1].push(tm7[i]);
    });
    const keys = [...rad.keys()].sort((a, b) => a - b), p2 = v => String(v).padStart(2, "0");
    return { dag: keys.map(k => `2001-${p2(Math.floor(k / 100))}-${p2(k % 100)}`),
      snitt: keys.map(k => r1(nanMean(rad.get(k)[0]))), maks: keys.map(k => r1(nanMax(rad.get(k)[0]))),
      min: keys.map(k => r1(nanMin(rad.get(k)[0]))), temp: keys.map(k => r1(nanMean(rad.get(k)[1]), 2)) };
  }

  // kanter: faste klassegrenser (siste kan være Infinity); ellers 6 like store klasser min–maks
  function vindrose(retning, verdi, nSek, kanter) {
    const r = [], v = [];
    retning.forEach((x, i) => { if (!isNaN(x) && !isNaN(verdi[i])) { r.push(x); v.push(verdi[i]); } });
    const n = r.length; if (!n) return { n: 0 };
    const b = 360 / nSek;
    let g;
    if (kanter) g = kanter.slice();
    else { const vmin = Math.min(...v), vmax = Math.max(...v); g = Array.from({ length: 7 }, (_, i) => vmin + (vmax - vmin) * i / 6); }
    const nKl = g.length - 1;
    const tab = Array.from({ length: nKl }, () => new Array(nSek).fill(0)), mengde = new Array(nSek).fill(0);
    r.forEach((x, i) => {
      const s = Math.floor((((x + b / 2) % 360) + 360) % 360 / b) % nSek;
      let k = g.filter(e => e <= v[i]).length - 1; k = Math.min(Math.max(k, 0), nKl - 1);
      tab[k][s]++; mengde[s] += v[i];
    });
    const tot = mengde.reduce((s, x) => s + x, 0) || 1e-9;
    return { n, sektorer: Array.from({ length: nSek }, (_, i) => i * b), grenser: g.map(x => isFinite(x) ? r1(x) : null),
      prosent: tab.map(rw => rw.map(c => r1(c / n * 100, 2))), andel_mengde: mengde.map(x => r1(x / tot * 100)) };
  }

  // ---------------------------------------------------------------- hovedfunksjon
  /** temaer: {rr:{...}, ...}. valg: {navn, vassekvivalent, sektorer, vinteraar, lambda} */
  function analyser(temaer, valg = {}) {
    const mangler = KJERNE.filter(t => !temaer[t]);
    if (mangler.length) throw new Error("Mangler data for: " + mangler.join(", "));
    const s0 = Math.max(...KJERNE.map(t => dagnr(temaer[t].StartDate)));
    const s1 = Math.min(...KJERNE.map(t => dagnr(temaer[t].StartDate) + temaer[t].Data.length - 1));
    const n = s1 - s0 + 1;
    const kutt = t => rens(temaer[t]).slice(s0 - dagnr(temaer[t].StartDate), s0 - dagnr(temaer[t].StartDate) + n);
    const D = {}; KJERNE.forEach(t => D[t] = kutt(t));
    if (D.rr.every(isNaN)) throw new Error("Ingen data for punktet (sjø, fjord eller utenfor Norge?).");
    if (D.sd.every(isNaN) || D.fsw.every(isNaN)) throw new Error("Snømodellen har ingen data for denne cellen. Punktet ligger trolig i sjø eller fjord (nedbørdata finnes også over sjø nær kysten). Velg et punkt på land.");
    const dager = Array.from({ length: n }, (_, i) => s0 + i);
    const dt = dager.map(k => { const d = new Date(k * DAG); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; });
    const vinter = !!valg.vinteraar;
    const aar = dt.map(d => vinter && d.m >= 9 ? d.y + 1 : d.y);      // vinterår sep–aug merkes med sluttåret
    const lambda = valg.lambda || 2;
    const rr3 = rullSum(D.rr, 3), fsw3d = rullSum(D.fsw, 3);
    const ve = !!valg.vassekvivalent, tre = ve ? fsw3d : D.sdfsw3d;
    const r0 = temaer.rr;
    const res = {
      meta: { navn: valg.navn || `N${r0.Y} Ø${r0.X}`, nord: r0.Y, ost: r0.X, hoyde: r0.Altitude,
        periode: [iso(s0), iso(s1)], generert: new Date().toLocaleString("nb-NO"), stedsnavn: [],
        vassekvivalent: ve, vinteraar: vinter, lambda,
        aarstekst: vinter ? "vinterår september–august, merket med sluttår" : "kalenderår",
        tre_navn: ve ? "Nysnø 3 døgn (vannekvivalent, fsw 3 d sum)" : "Nysnødybde 3 døgn (sdfsw3d)",
        tre_enhet: ve ? "mm" : "cm", kilde: "NVE GridTimeSeries (seNorge 1×1 km), gts.nve.no" },
      normaler: normaler(dt, D.tm, D.rr, D.fsw),
      snoperiode: snoperiode(dt, D.sd, D.tm),
      aarsnedbor: aarsserie(aar, D.rr, nanSum),
      aarshnw: aarsserie(aar, D.fsw, nanSum),
      maks_sd: aarsserie(aar, D.sd, nanMax, dager),
      maks_3d: aarsserie(aar, tre, nanMax, dager),
      dogn: { start: iso(s0), kolonner: ["rr", "tm", "sd", "sdfsw3d", "fsw", "fsw3d"],
        verdier: [D.rr, D.tm, D.sd, D.sdfsw3d, D.fsw, fsw3d].map(a => a.map(v => r1(v, 2))) },
    };
    res.gumbel = gumbel(res.maks_3d.verdi);
    res.pot_3d = pot(tre, lambda, 5);
    res.antall_aar = res.maks_3d.aar.length;
    // Maksimal observert verdi i vinterhalvåret (oktober–mars), jf. NVE-veilederens krav til klimaanalyse
    const maksVH = serie => { let b = -Infinity, bi = -1;
      for (let i = 0; i < serie.length; i++) { const m = dt[i].m; if ((m >= 10 || m <= 3) && !isNaN(serie[i]) && serie[i] > b) { b = serie[i]; bi = i; } }
      return bi < 0 ? null : { verdi: r1(b), dato: iso(dager[bi]) }; };
    // De største uavhengige 3-døgns nedbørhendelsene i vinterhalvåret (minst 5 døgn mellom), med snøandel og temperatur.
    // NVE-veilederen: vurder om de største nedbørmengdene kommer med milde temperaturer og regn høyt opp.
    res.store_rr3 = (() => {
      const kand = [];
      for (let i = 2; i < rr3.length; i++) { const m = dt[i].m; if ((m >= 10 || m <= 3) && !isNaN(rr3[i])) kand.push(i); }
      kand.sort((a, b) => rr3[b] - rr3[a]);
      const valgt = [];
      for (const i of kand) { if (valgt.every(j => Math.abs(j - i) >= 5)) valgt.push(i); if (valgt.length >= 5) break; }
      return valgt.map(i => { const t = [D.tm[i], D.tm[i - 1], D.tm[i - 2]].filter(v => !isNaN(v));
        return { dato: iso(dager[i]), rr3: r1(rr3[i]), hnw3: r1(fsw3d[i]), andel_sno: rr3[i] > 0 && !isNaN(fsw3d[i]) ? r1(100 * fsw3d[i] / rr3[i], 0) : null,
          tm: t.length === 3 ? r1((t[0] + t[1] + t[2]) / 3) : null, tmaks: t.length === 3 ? r1(Math.max(...t)) : null }; });
    })();
    res.vinterhalvaar = { rr1: maksVH(D.rr), rr3: maksVH(rr3), hnw1: maksVH(D.fsw), hnw3: maksVH(fsw3d), hn3: maksVH(D.sdfsw3d) };

    // Ekstremverdier som i NGI tabell 3-2: RR og HNW med POT/GPD (Gumbel som referanse), HS med Gumbel
    const PAR = [
      { id: "rr1", navn: "Nedbør 1 døgn (RR)", enhet: "mm", serie: D.rr, avstand: 3, pot: true },
      { id: "rr3", navn: "Nedbør 3 døgn (RR)", enhet: "mm", serie: rr3, avstand: 5, pot: true },
      { id: "hnw1", navn: "Nysnøtilvekst 1 døgn (HNW, fsw)", enhet: "mm", serie: D.fsw, avstand: 3, pot: true },
      { id: "hnw3", navn: "Nysnøtilvekst 3 døgn (HNW, fsw)", enhet: "mm", serie: fsw3d, avstand: 5, pot: true },
      { id: "hn3", navn: "Nysnødybde 3 døgn (sdfsw3d)", enhet: "cm", serie: D.sdfsw3d, avstand: 5, pot: true },
      { id: "hs", navn: "Årlig maks snødybde (HS, sd)", enhet: "cm", serie: D.sd, avstand: 0, pot: false },
    ];
    res.ekstrem = PAR.map(p => {
      const am = aarsserie(aar, p.serie, nanMax);
      return { id: p.id, navn: p.navn, enhet: p.enhet, hoved: p.pot ? "pot" : "gumbel",
        gumbel: gumbel(am.verdi), pot: p.pot ? pot(p.serie, lambda, p.avstand) : null };
    });

    // grunnlag for vær ved skredhendelser
    const g5 = { rr1: D.rr, rr3, rr5: rullSum(D.rr, 5), hnw1: D.fsw, hnw3: fsw3d, hnw5: rullSum(D.fsw, 5) };
    res._d = { s0, n, rr: D.rr, tm: D.tm, sd: D.sd, fsw: D.fsw, g5,
      gfit: Object.fromEntries(Object.entries(g5).map(([k, s]) => [k, gumbel(aarsserie(aar, s, nanMax).verdi)])) };

    const ns = valg.sektorer || 8;
    if (VIND.every(t => temaer[t])) {
      const v0 = dagnr(temaer.windDirection10m24h06.StartDate), vn = temaer.windDirection10m24h06.Data.length;
      const paa = (arr, start) => Array.from({ length: vn }, (_, i) => { const j = v0 - start + i; return j >= 0 && j < arr.length ? arr[j] : NaN; });
      const paaTema = t => paa(rens(temaer[t]), dagnr(temaer[t].StartDate));
      const retn = paaTema("windDirection10m24h06"), fart = paaTema("windSpeed10m24h06");
      const regn = paaTema("rrl").map(v => v >= TERSKEL ? v : NaN);
      const fswV = paa(D.fsw, s0), tmV = paa(D.tm, s0), rrV = paa(D.rr, s0);
      const sno = fswV.map(v => v >= TERSKEL ? v : NaN);
      const kaldTorr = fart.map((v, i) => (tmV[i] < 0 && rrV[i] < 0.05) ? v : NaN);   // NGI: TA < 0, RR = 0
      const gyldig = retn.map((v, i) => isNaN(v) ? null : v0 + i).filter(v => v != null);
      res.vind = { periode: [iso(gyldig[0]), iso(gyldig[gyldig.length - 1])],
        alle: vindrose(retn, fart, ns), regn: vindrose(retn, regn, ns), sno: vindrose(retn, sno, ns),
        kald_torr: vindrose(retn, kaldTorr, ns) };
      res._d.vind = { v0, retn, fart };
    }
    if (VIND3T.every(t => temaer[t])) {
      const ref = temaer.windDirection10m3h, t0 = tid(ref.StartDate), m = ref.Data.length;
      const paa = t => { const a = rens(temaer[t]), o = Math.round((tid(temaer[t].StartDate) - t0) / TRE_T);
        return Array.from({ length: m }, (_, i) => { const j = i - o; return j >= 0 && j < a.length ? a[j] : NaN; }); };
      const retn = paa("windDirection10m3h"), rr3h = paa("rr3h"), tm3h = paa("tm3h");
      const snoInt = rr3h.map((v, i) => (tm3h[i] <= SNO3T_TEMP && v >= SNO3T_KANTER[0]) ? v : NaN);
      const gyldig = retn.map((v, i) => isNaN(v) ? null : i).filter(v => v != null);
      const ts = i => new Date(t0 + i * TRE_T).toISOString().slice(0, 10);
      res.vind3t = { periode: [ts(gyldig[0]), ts(gyldig[gyldig.length - 1])], temp: SNO3T_TEMP,
        sno: vindrose(retn, snoInt, ns, SNO3T_KANTER) };
    }
    return res;
  }

  /** Vær ved skredhendelse: døgnverdier rundt datoen og maks 1-/3-/5-døgns summer siste 7 døgn med returperiode (Gumbel). */
  function hendelse(res, datoIso) {
    const d = res._d, i0 = Math.floor(Date.parse(datoIso + "T00:00:00Z") / DAG) - d.s0;
    if (!(i0 >= 6 && i0 < d.n)) return null;
    const rader = [];
    for (let i = i0 - 7; i <= Math.min(i0 + 2, d.n - 1); i++) {
      const rad = { dato: iso(d.s0 + i), rel: i - i0, rr: r1(d.rr[i]), fsw: r1(d.fsw[i]), tm: r1(d.tm[i]), sd: r1(d.sd[i]) };
      if (d.vind) { const j = d.s0 + i - d.vind.v0; if (j >= 0 && j < d.vind.retn.length) { rad.retn = d.vind.retn[j]; rad.fart = r1(d.vind.fart[j]); } }
      rader.push(rad);
    }
    const sum = {};
    for (const k of Object.keys(d.g5)) {
      let mx = -Infinity, mi = -1;
      for (let i = i0 - 6; i <= i0; i++) if (d.g5[k][i] > mx) { mx = d.g5[k][i]; mi = i; }
      const g = d.gfit[k];
      sum[k] = { verdi: r1(mx), dato: mi >= 0 ? iso(d.s0 + mi) : null, T: g && mx > 0 ? g.periode(mx) : null };
    }
    const tmV = d.tm.slice(i0 - 2, i0 + 1);
    let vind = null;
    if (d.vind) {
      const js = [0, 1, 2].map(k => d.s0 + i0 - k - d.vind.v0).filter(j => j >= 0 && j < d.vind.retn.length && !isNaN(d.vind.retn[j]));
      if (js.length) {
        let sx = 0, sy = 0, f = 0, fm = 0;
        js.forEach(j => { const a = d.vind.retn[j] * Math.PI / 180, s = d.vind.fart[j]; sx += s * Math.sin(a); sy += s * Math.cos(a); f += s; fm = Math.max(fm, s); });
        vind = { retning: (Math.atan2(sx, sy) * 180 / Math.PI + 360) % 360, snitt: f / js.length, maks: fm };
      }
    }
    return { dato: datoIso, rader, sum, sd: r1(d.sd[i0]), dsd5: r1(d.sd[i0] - d.sd[i0 - 5]),
      tmin: r1(nanMin(tmV)), tmaks: r1(nanMax(tmV)), vind };
  }

  // Returperioder for klimatiske scenarier, valgt lik sikkerhetskravene i N200:2024 krav 1.7-2 / tabell 1.7-1 og TEK17 § 7-3.
  // T er returperioden for klimaverdien, ikke årlig skredsannsynlighet.
  const KRAV = [
    { kilde: "N200", klasse: "ÅDT < 500", T: 20 },
    { kilde: "N200", klasse: "ÅDT 500–3999", T: 50 },
    { kilde: "N200", klasse: "ÅDT 4000–5999", T: 100 },
    { kilde: "N200", klasse: "ÅDT 6000–11999", T: 300 },
    { kilde: "N200", klasse: "ÅDT ≥ 12000", T: 1000 },
    { kilde: "TEK17", klasse: "S1", T: 100 },
    { kilde: "TEK17", klasse: "S2", T: 1000 },
    { kilde: "TEK17", klasse: "S3", T: 5000 },
  ];
  // Gradert ekstrapolasjon (N = antall år i serien): 0 = T ≤ N, 1 = N < T ≤ 3N, 2 = T > 3N
  const ekstrap = (T, N) => T <= N ? 0 : T <= 3 * N ? 1 : 2;
  const EKSTRAP = ["innenfor dataserien", "moderat ekstrapolasjon", "sterk ekstrapolasjon, kun veiledende"];
  const api = { analyser, hendelse, KJERNE, VIND, VIND3T, KRAV, RETUR, ekstrap, EKSTRAP, _gumbel: gumbel, _pot: pot, _trend: trend };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKlima = api;
})(typeof self !== "undefined" ? self : this);
