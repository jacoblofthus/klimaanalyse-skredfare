/* Varselhistorikk fra NVE (jordskred, snøskred) og MET (regn, styrtregn).
   Rene telle-funksjoner pluss henteløkke; nettverket (hent) kan sendes inn for test. */
(function (root) {
  "use strict";
  const NVE_JORD = "https://api01.nve.no/hydrology/forecast/landslide/v1.0.8/api/Warning/Municipality";
  const NVE_SNO = "https://api01.nve.no/hydrology/forecast/avalanche/v6.3.0/api/AvalancheWarningByRegion/Detail";
  const MET_ARKIV = "https://api.met.no/weatherapi/metalerts/2.0/archive.json?period=";
  const JORD_FRA_AAR = 2013;            // NVEs jordskredvarsling
  const SNO_FRA_VINTER = 2013;          // vinter 2012/13 (1.9.–31.8.)
  const MET_FRA = "2019-01";
  const MAKS_KALL_JORD = 400;           // tak på antall jordskredkall (halvering ved enkeltdøgn med feil)
  const HENT_MED_TIDSAVBRUDD_MS = 120000;
  const NIVAA = { 2: "gul", 3: "oransje", 4: "rod" };

  const tomNivaa = () => ({ gul: 0, oransje: 0, rod: 0 });
  const dato = s => String(s).slice(0, 10);

  // ---- koordinater og geometri
  // UTM sone 33 (ETRS89/WGS84) til [lon, lat] i grader, Krüger-rekke (n^4).
  function utm33TilLonLat(ost, nord) {
    const a = 6378137, f = 1 / 298.257222101, n = f / (2 - f), k0 = 0.9996;
    const A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
    const beta = [n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96 - n ** 4 / 360, n * n / 48 + n ** 3 / 15 - 437 * n ** 4 / 1440, 17 * n ** 3 / 480 - 37 * n ** 4 / 840, 4397 * n ** 4 / 161280];
    const delta = [2 * n - 2 * n * n / 3 - 2 * n ** 3 + 116 * n ** 4 / 45, 7 * n * n / 3 - 8 * n ** 3 / 5 - 227 * n ** 4 / 45, 56 * n ** 3 / 15 - 136 * n ** 4 / 35, 4279 * n ** 4 / 630];
    const xi = nord / (k0 * A), eta = (ost - 500000) / (k0 * A);
    let xi2 = xi, eta2 = eta;
    for (let j = 1; j <= 4; j++) {
      xi2 -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta2 -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const chi = Math.asin(Math.sin(xi2) / Math.cosh(eta2));
    let lat = chi;
    for (let j = 1; j <= 4; j++) lat += delta[j - 1] * Math.sin(2 * j * chi);
    const lon = 15 * Math.PI / 180 + Math.atan2(Math.sinh(eta2), Math.cos(xi2));
    return [lon * 180 / Math.PI, lat * 180 / Math.PI];
  }

  function iRing(ring, x, y) {
    let inn = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inn = !inn;
    }
    return inn;
  }
  const iPolygon = (rings, x, y) => rings.length > 0 && iRing(rings[0], x, y) && !rings.slice(1).some(h => iRing(h, x, y));
  function punktIPolygon([lon, lat], geometry) {
    if (!geometry || !geometry.coordinates) return false;
    if (geometry.type === "Polygon") return iPolygon(geometry.coordinates, lon, lat);
    if (geometry.type === "MultiPolygon") return geometry.coordinates.some(p => iPolygon(p, lon, lat));
    return false;
  }

  // ---- kommunenummer fra kommunegrensene (AVK2_KOMM_GZ, samme format og oppslag som versjon 1)
  async function lastKommuner(b64 = root.AVK2_KOMM_GZ) {
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    return JSON.parse(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
  }
  // Kommunenummer for UTM33-punktet; for punkt i sjø brukes nærmeste kommune. null hvis ingen kommuner.
  function finnKommunenr(nord, ost, kommuner) {
    const x = ost / 10, y = nord / 10;
    const ring = r => { let inn = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inn = !inn; } return inn; };
    for (const k of kommuner) for (const pol of k.p) { let inn = false; pol.forEach(r => { if (ring(r)) inn = !inn; }); if (inn) return String(k.id).padStart(4, "0"); }
    let best = null, dmin = Infinity;
    for (const k of kommuner) for (const pol of k.p) for (const r of pol) for (let i = 0; i < r.length; i += 2) {
      const d = (r[i] - x) ** 2 + (r[i + 1] - y) ** 2; if (d < dmin) { dmin = d; best = k; } }
    return best ? String(best.id).padStart(4, "0") : null;
  }

  // ---- telling
  function parseTerskel(s) {
    const m = /^\s*(\d+(?:[.,]\d+)?)\s*mm\s*\/\s*(\d+)?\s*h\s*$/i.exec(String(s ?? ""));
    return m ? { mm: parseFloat(m[1].replace(",", ".")), timer: m[2] ? parseInt(m[2], 10) : 1 } : null;
  }

  function metAar(p) {
    let m = /(\d{4})-\d{2}-\d{2}T/.exec(p.title || "");
    if (m) return +m[1];
    m = /\.(20\d{2})\d{10}(?:\.|$)/.exec(p.id || "");          // 14 sifre: ÅÅÅÅMMDDttmmss
    if (m) return +m[1];
    m = /\.(\d{2})\d{10}\./.exec(p.id || "");                  // 12 sifre: ÅÅMMDDttmmss
    return m ? 2000 + +m[1] : null;
  }

  function tellMet(features, lonlat) {
    const sett = new Set(), perAar = {}, terskler = new Map();
    for (const f of features || []) {
      const p = f.properties || {};
      if ((p.event !== "rain" && p.event !== "rainFlood") || !p.id || sett.has(p.id)) continue;
      const niv = NIVAA[parseInt(p.awareness_level, 10)];
      if (!niv || !punktIPolygon(lonlat, f.geometry)) continue;
      const aar = metAar(p);
      if (aar == null) continue;
      sett.add(p.id);
      const o = perAar[aar] || (perAar[aar] = { rain: tomNivaa(), rainFlood: tomNivaa() });
      o[p.event][niv]++;
      const t = parseTerskel(p.triggerLevel);
      if (t) {
        const nk = `${p.event}|${niv}|${t.mm}|${t.timer}`;
        const e = terskler.get(nk) || { event: p.event, nivaa: niv, mm: t.mm, timer: t.timer, n: 0 };
        e.n++; terskler.set(nk, e);
      }
    }
    return { perAar, terskler: [...terskler.values()].sort((a, b) => a.event.localeCompare(b.event) || a.mm - b.mm || a.timer - b.timer || a.nivaa.localeCompare(b.nivaa)), fra: MET_FRA };
  }

  // Døgn med ActivityLevel 2, 3 og 4 per kalenderår (ett nivå per døgn: det høyeste).
  function tellJordskred(varsler) {
    const perDag = new Map();
    for (const v of varsler || []) {
      const niv = parseInt(v.ActivityLevel, 10), d = dato(v.ValidFrom);
      if (!(niv >= 1)) continue;
      perDag.set(d, Math.max(perDag.get(d) || 0, niv));
    }
    const perAar = {};
    for (const [d, niv] of perDag) {
      const o = perAar[+d.slice(0, 4)] || (perAar[+d.slice(0, 4)] = { 2: 0, 3: 0, 4: 0 });
      if (niv >= 2 && niv <= 4) o[niv]++;
    }
    return { perAar };
  }

  // Døgn med faregrad 4 eller 5 og minst ett problem som er naturlig utløst (AvalTriggerSimpleId 22), per vinter (slutt-år).
  function tellSnoskred(detaljer) {
    const dager = new Set(), perVinter = {};
    let totalt = 0;
    for (const d of detaljer || []) {
      if (!["4", "5"].includes(String(d.DangerLevel))) continue;
      if (!(d.AvalancheProblems || []).some(p => p.AvalTriggerSimpleId === 22)) continue;
      const dag = dato(d.ValidFrom);
      if (dager.has(dag)) continue;                           // flere regioner samme døgn teller én gang
      dager.add(dag);
      const aar = +dag.slice(0, 4), vinter = +dag.slice(5, 7) >= 9 ? aar + 1 : aar;
      perVinter[vinter] = (perVinter[vinter] || 0) + 1; totalt++;
    }
    return { perVinter, totalt };
  }

  function regionerForKommune(kommunenr) {
    const kart = (typeof module !== "undefined" && module.exports) ? require("./data/snoskredregioner.json") : (root.AVK2_SNOREG || {});
    return (kart[String(kommunenr).padStart(4, "0")] || []).slice();
  }

  // ---- nettverk
  class HttpFeil extends Error { constructor(status, url) { super(`HTTP ${status}`); this.name = "HttpFeil"; this.status = status; this.url = url; } }
  const sov = ms => new Promise(r => setTimeout(r, ms));

  async function hentJson(hent, url, { forsok = 3, vent = 400 } = {}) {
    let feil;
    for (let k = 0; k < forsok; k++) {
      if (k) await sov(vent * k);
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      const t = setTimeout(() => ac && ac.abort(), HENT_MED_TIDSAVBRUDD_MS);
      try {
        const r = await hent(url, ac ? { signal: ac.signal } : undefined);
        if (!r.ok) throw new HttpFeil(r.status, url);
        return await r.json();
      } catch (e) {
        feil = e;
        if (e instanceof HttpFeil && e.status >= 400 && e.status < 500) break;   // 4xx går ikke over ved nytt forsøk
      } finally { clearTimeout(t); }
    }
    throw feil;
  }

  async function parallelt(oppgaver, grense, fn) {
    let i = 0;
    const lop = async () => { while (i < oppgaver.length) { const o = oppgaver[i++]; await fn(o); } };
    await Promise.all(Array.from({ length: Math.min(grense, oppgaver.length) }, lop));
  }

  const pad = n => String(n).padStart(2, "0");
  const iDag = na => `${na.getFullYear()}-${pad(na.getMonth() + 1)}-${pad(na.getDate())}`;

  const leggTilDager = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const dagerMellom = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

  // NVE svarer av og til 500 for et tidsrom (enkeltdøgn med feil). Per år: prøv hele året; ved 500 prøves halvårene.
  // Feiler både året og begge halvårene, regnes året som feilet. Ellers halveres det feilende halvåret til døgnet er funnet.
  async function hentJordAar(kommunenr, fra, til, hent, valg, alle, manglende, st) {
    // true = hentet; false = HTTP 500; andre feil kastes
    const hentEn = async (f, t) => {
      if (++st.kall > MAKS_KALL_JORD) throw new Error("For mange mislykkede kall mot NVE (jordskredvarsel)");
      try {
        const d = await hentJson(hent, `${NVE_JORD}/${encodeURIComponent(+kommunenr)}/1/${f}/${t}`, valg);
        if (!Array.isArray(d)) throw new Error("Uventet svar fra NVE (jordskredvarsel)");
        alle.push(...d); return true;
      } catch (e) { if (e instanceof HttpFeil && e.status === 500) return false; throw e; }
    };
    const halver = (f, t) => { const mid = leggTilDager(f, Math.floor(dagerMellom(f, t) / 2)); return [[f, mid], [leggTilDager(mid, 1), t]]; };
    const bisekt = async (f, t) => {                     // f..t er kjent å feile
      if (f >= t) { manglende.push(f); return; }
      for (const [x, y] of halver(f, t)) if (!await hentEn(x, y)) await bisekt(x, y);
    };
    if (await hentEn(fra, til)) return true;
    const [h1, h2] = halver(fra, til), ok1 = await hentEn(...h1), ok2 = await hentEn(...h2);
    if (!ok1 && !ok2) return false;
    if (!ok1) await bisekt(...h1);
    if (!ok2) await bisekt(...h2);
    return true;
  }

  async function hentJord(kommunenr, hent, na, valg) {
    const aar = []; for (let y = JORD_FRA_AAR; y <= na.getFullYear(); y++) aar.push(y);
    const alle = [], manglende = [], feilede = [], st = { kall: 0 };
    const rask = { ...valg, forsok: Math.min(valg.forsok, 2) };
    await parallelt(aar, 3, async y => {
      const ok = await hentJordAar(kommunenr, `${y}-01-01`, y === na.getFullYear() ? iDag(na) : `${y}-12-31`, hent, rask, alle, manglende, st);
      if (!ok) feilede.push(String(y));
    });
    if (feilede.length * 2 > aar.length) throw new Error("NVE svarer med feil (HTTP 500) på jordskredvarsler");
    return { ...tellJordskred(alle), manglende: [...manglende, ...feilede].sort() };
  }

  async function hentSno(regioner, hent, na, valg) {
    const sesonger = [], sisteVinter = na.getMonth() >= 8 ? na.getFullYear() + 1 : na.getFullYear();
    for (const r of regioner) for (let v = SNO_FRA_VINTER; v <= sisteVinter; v++) sesonger.push({ r, v });
    const alle = [], manglende = [];
    await parallelt(sesonger, 3, async ({ r, v }) => {
      const til = v === sisteVinter && iDag(na) < `${v}-08-31` ? iDag(na) : `${v}-08-31`;
      try {
        const d = await hentJson(hent, `${NVE_SNO}/${r}/1/${v - 1}-09-01/${til}`, valg);
        if (!Array.isArray(d)) throw new Error("Uventet svar fra NVE (snøskredvarsel)");
        alle.push(...d);
      } catch (e) {
        // NVE svarer 500 for sesonger før regionen fantes; det er manglende data, ikke nettverksfeil.
        if (e instanceof HttpFeil && e.status === 500) manglende.push(`${r}:${v - 1}/${String(v).slice(2)}`); else throw e;
      }
    });
    if (manglende.length * 2 > sesonger.length) throw new Error("NVE svarer med feil (HTTP 500) på snøskredvarsler");
    return { ...tellSnoskred(alle), utenforRegion: false, manglende: manglende.sort() };
  }

  async function hentMet(lonlat, hent, na, valg, fremdrift) {
    const perioder = [];
    let [y, m] = MET_FRA.split("-").map(Number);
    while (y < na.getFullYear() || (y === na.getFullYear() && m < na.getMonth() + 1)) { perioder.push(`${y}-${pad(m)}`); if (++m > 12) { m = 1; y++; } }
    const treff = [], feilet = new Set(); let ferdig = 0;
    await parallelt(perioder, 4, async p => {
      try {
        const d = await hentJson(hent, MET_ARKIV + p, valg);
        for (const f of (d && d.features) || []) if (f.properties && (f.properties.event === "rain" || f.properties.event === "rainFlood") && punktIPolygon(lonlat, f.geometry)) treff.push(f);
      } catch (e) {
        // MET-arkivet svarer 400 (uten CORS-header, så nettleseren melder TypeError «Failed to fetch») for måneder det
        // ikke har lagt ut ennå. Enhver feil teller her som manglende måned; etter ett nytt forsøk godtas bare en
        // sammenhengende hale av manglende måneder etter siste vellykkede måned. Hull før den, eller at alle måneder
        // feiler, gir feil for hele MET-kilden (se under).
        feilet.add(p);
      }
      if (fremdrift) fremdrift({ kilde: "met", ferdig: ++ferdig, totalt: perioder.length });
    });
    // Én gang til for månedene som feilet (kan være tilfeldig nettverksfeil), men ikke når alle feilet.
    if (feilet.size < perioder.length) await parallelt([...feilet].sort(), 4, async p => {
      try {
        const d = await hentJson(hent, MET_ARKIV + p, valg);
        for (const f of (d && d.features) || []) if (f.properties && (f.properties.event === "rain" || f.properties.event === "rainFlood") && punktIPolygon(lonlat, f.geometry)) treff.push(f);
        feilet.delete(p);
      } catch (e) { /* forblir feilet */ }
    });
    const lykkes = perioder.filter(p => !feilet.has(p));
    if (perioder.length && !lykkes.length) throw new Error("MET svarte ikke med varselarkiv");
    const til = lykkes[lykkes.length - 1];
    // Bare en sammenhengende hale etter siste vellykkede måned regnes som «ikke lagt ut»; hull før den er feil.
    const hull = [...feilet].filter(p => p < til);
    if (hull.length) throw new Error(`MET svarte ikke for ${hull.join(", ")}`);
    return { ...tellMet(treff, lonlat), manglende: [...feilet].sort(), dekket: { fra: MET_FRA, til: til || null } };
  }

  // ---- mellomlager: resultat uten feil lagres i 30 døgn (IndexedDB i nettleseren; uten IndexedDB, som i Node, ikke lagret)
  const LAGER_DOGN = 30;
  // Kildene som faktisk hentes (som i hentVarslerFraNett): jord og sørpe gir jord + met, snø og sørpe gir sno.
  const kilderFor = skredtyper => {
    const har = t => skredtyper.includes(t), k = [];
    if (har("jord") || har("sorpe")) k.push("jord", "met");
    if (har("sno") || har("sorpe")) k.push("sno");
    return k;
  };
  const varselKilder = skredtyper => kilderFor(skredtyper).join(",");
  const LAGER_VERSJON = "v1";            // økes når formatet på resultatet endres
  const varselNokkel = (kommunenr, [lon, lat], skredtyper) =>
    `${LAGER_VERSJON}|${String(kommunenr).padStart(4, "0")}|${lon.toFixed(2)}|${lat.toFixed(2)}|${varselKilder(skredtyper)}`;
  const IDB_LAGER = typeof indexedDB === "undefined" ? null : (() => {
    let dbp = null;
    const db = () => dbp || (dbp = new Promise((res, rej) => {
      const q = indexedDB.open("avk2-varsler", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("svar");
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    }));
    const tx = (m, f) => db().then(d => new Promise((res, rej) => {
      const t = d.transaction("svar", m), r = f(t.objectStore("svar"));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    }));
    return { hent: k => tx("readonly", st => st.get(k)).then(r => r || null), lagre: (k, post) => tx("readwrite", st => st.put(post, k)) };
  })();

  // skredtyper styrer hva som hentes: jord (NVE) og met for jord og sørpe, sno (NVE) for sno og sørpe.
  // kilder (valgfritt, f.eks. ["met"]): hent bare disse kildene på nytt. Svaret har da bare de kildene, og
  // mellomlageret verken leses eller skrives; den som setter sammen resultatet, lagrer det med lagreVarsler.
  async function hentVarsler({ kommunenr, lonlat, skredtyper = [], kilder = null, hent = (u, o) => fetch(u, o), fremdrift, na = new Date(), forsok = 3, vent = 400, lager = IDB_LAGER } = {}) {
    if (kilder) return hentVarslerFraNett({ kommunenr, lonlat, skredtyper, kilder, hent, fremdrift, na, forsok, vent });
    const lagret = await hentFraLager({ kommunenr, lonlat, skredtyper, na, lager });
    if (lagret) return lagret;
    const ut = await hentVarslerFraNett({ kommunenr, lonlat, skredtyper, kilder: null, hent, fremdrift, na, forsok, vent });
    await lagreVarsler({ kommunenr, lonlat, skredtyper, na, lager }, ut);
    return ut;
  }

  // Mellomlagret resultat (yngre enn 30 døgn) for kommune, punkt og skredtyper, ellers null. Henter ingenting fra nett.
  async function hentFraLager({ kommunenr, lonlat, skredtyper = [], na = new Date(), lager = IDB_LAGER } = {}) {
    if (!lager) return null;
    let post = null;
    try { post = await lager.hent(varselNokkel(kommunenr, lonlat, skredtyper)); } catch (e) {}
    return post && na.getTime() - post.t >= 0 && na.getTime() - post.t < LAGER_DOGN * 864e5 ? post.v : null;
  }

  // Lagrer et samlet varselresultat i mellomlageret (30 døgn), men bare når ingen kilde har feil.
  async function lagreVarsler({ kommunenr, lonlat, skredtyper = [], na = new Date(), lager = IDB_LAGER } = {}, ut) {
    if (!lager || !ut || Object.keys(ut.feil || {}).length) return;
    try { await lager.lagre(varselNokkel(kommunenr, lonlat, skredtyper), { t: na.getTime(), v: ut }); } catch (e) {}
  }

  async function hentVarslerFraNett({ kommunenr, lonlat, skredtyper, kilder, hent, fremdrift, na, forsok, vent }) {
    const har = t => skredtyper.includes(t), valg = { forsok, vent };
    const ut = { feil: {} };
    const jobber = [];
    const kjor = (kilde, f) => { if (!kilder || kilder.includes(kilde)) jobber.push(f().then(r => { ut[kilde] = r; }, e => { ut.feil[kilde] = (e && e.message) || String(e); })); };
    if (har("jord") || har("sorpe")) {
      kjor("jord", () => hentJord(kommunenr, hent, na, valg));
      kjor("met", () => hentMet(lonlat, hent, na, valg, fremdrift));
    }
    if (har("sno") || har("sorpe")) {
      const regioner = regionerForKommune(kommunenr);
      if (!regioner.length) { if (!kilder || kilder.includes("sno")) ut.sno = { perVinter: {}, totalt: 0, utenforRegion: true }; }
      else kjor("sno", () => hentSno(regioner, hent, na, valg));
    }
    await Promise.all(jobber);
    return ut;
  }

  const api = { utm33TilLonLat, punktIPolygon, parseTerskel, tellMet, tellJordskred, tellSnoskred, regionerForKommune, hentVarsler, hentFraLager, lagreVarsler, kilderFor, lastKommuner, finnKommunenr };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKVarsler = api;
})(typeof self !== "undefined" ? self : this);
