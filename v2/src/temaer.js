/* Temaregister og fakta. Ren logikk uten DOM: byggTema gir faktatekst, tabeller, Plotly-figurer (data og layout)
   og kilder for ett tema. Verktøyets tekst er bare fakta (spec kap. 3); sjekkFakta finner brudd på regelen. */
(function (root) {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const motor = node ? require("./motor.js") : root.AVKlima;
  const A = node ? require("./analyse.js") : root.AVKAnalyse;

  const DAG = 864e5;
  const MND = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];
  const MND_LANG = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
  const SDMIN = 5;              // snø på bakken: sd ≥ 5 cm
  const AVSTAND = 5;            // uavhengige hendelser: minst 5 døgn mellom
  const REGIONALE_AAR = [1979, 1981, 2010];

  // ---------------------------------------------------------------- formatering (som fmt i versjon 1)
  const tall = v => typeof v === "number" && isFinite(v);
  const fmt = (v, d = 0) => !tall(v) ? "–" : Number(v).toLocaleString("nb-NO", { minimumFractionDigits: d, maximumFractionDigits: d });
  const iso = (t0, i) => new Date(t0 + i * DAG).toISOString().slice(0, 10);
  const datoTekst = s => { const [y, m, d] = s.split("-").map(Number); return `${d}. ${MND_LANG[m - 1]} ${y}`; };
  const dagMnd = s => { const [, m, d] = s.split("-").map(Number); return `${d}. ${MND_LANG[m - 1]}`; };
  const vinterNavn = y => `${y - 1}/${String(y).slice(2)}`;
  const pr10 = t => `${t.stigning >= 0 ? "+" : ""}${fmt(t.stigning * 10, Math.abs(t.stigning * 10) < 1 ? 2 : 1)}`;
  const pTekst = p => p < 0.01 ? "p < 0,01" : `p = ${fmt(p, 2)}`;
  const fmtLite = v => fmt(v, Math.abs(v) < 1 ? 2 : 1);

  // ---------------------------------------------------------------- faktaregelen (spec kap. 3)
  const FORBUDT = /(?<!\p{L})(representativ|tilstrekkelig|anbefal|viktig|betydelig)\p{L}*|(?<!\p{L})bør(?!\p{L})/iu;
  const VILKAAR = /(?<!\p{L})(dominer|kritisk)\p{L}*/iu;
  /** sjekkFakta(setninger: string[]) -> brudd: {setning: string, grunn: string}[] (tom liste = ingen brudd).
      Brudd: forbudt ord, eller «dominer…»/«kritisk…» uten tall eller parentes med kilde i samme setning. */
  function sjekkFakta(setninger) {
    const brudd = [];
    for (const s of setninger || []) {
      const t = String(s);
      const f = FORBUDT.exec(t);
      if (f) { brudd.push({ setning: t, grunn: `Forbudt ord: «${f[0]}»` }); continue; }
      const v = VILKAAR.exec(t);
      if (v && !/\d/.test(t) && !/\([^)]*\p{L}[^)]*\)/u.test(t)) brudd.push({ setning: t, grunn: `«${v[0]}» uten tall eller kilde i samme setning` });
    }
    return brudd;
  }

  // ---------------------------------------------------------------- kilder (alle med direkte https-lenke)
  const KILDE = {
    kartverket: { tekst: "Kartverket. Topografisk norgeskart (WMS-tjenesten topo, wms.geonorge.no), brukt som bakgrunnskart i verktøyet. Lisens CC BY 4.0.", url: "https://www.kartverket.no/" },
    senorge: { tekst: "MET Norge. seNorge_2018 (nedbør og temperatur) og seNorge_snow (snø, vanntilførsel og snøsmelting), thredds.met.no. Lisens CC BY 4.0.", url: "https://thredds.met.no/thredds/catalog/senorge/catalog.html" },
    lussana: { tekst: "Lussana, C., Tveito, O. E., Dobler, A. og Tunheim, K. (2019). seNorge_2018, daily precipitation and temperature datasets over Norway. Earth System Science Data, 11, 1531–1551.", url: "https://doi.org/10.5194/essd-11-1531-2019" },
    veileder: { tekst: "NVE. Utredning av sikkerhet mot skred i bratt terreng. Digital veileder, veiledere.nve.no.", url: "https://veiledere.nve.no/utredning-av-sikkerhet-mot-skred-i-bratt-terreng/" },
    nve22: { tekst: "NVE (2014). Hvordan beregne ekstremverdier for gitte gjentaksintervaller. NVE rapport 22/2014.", url: "https://publikasjoner.nve.no/rapport/2014/rapport2014_22.pdf" },
    nve11: { tekst: "NVE (2021). Jord- og flomskred, klimaanalyse. NVE ekstern rapport 11/2021.", url: "https://publikasjoner.nve.no/eksternrapport/2021/eksternrapport2021_11.pdf" },
    jaedicke: { tekst: "Jaedicke, C., Kalsnes, B. og Solheim, A. (2022). Sørpeskred. Egenskaper, historikk og sikringsløsninger. Klima 2050 rapport 38.", url: "https://sintef.brage.unit.no/sintef-xmlui/bitstream/handle/11250/3043827/klima2050_Report%2038.pdf" },
    sandersen: { tekst: "Sandersen, F., Bakkehøi, S., Hestnes, E. og Lied, K. (1996). The influence of meteorological factors on the initiation of debris flows, rockfalls, rockslides and rockmass stability. NGI.", url: "https://www.ngi.no/" },
    n200: { tekst: "Statens vegvesen (2024). N200 Vegbygging (N200:2024), krav 1.7-1, krav 1.7-2 og tabell 1.7-1.", url: "https://viewers.vegnorm.vegvesen.no/" },
    tek17: { tekst: "Direktoratet for byggkvalitet. Byggteknisk forskrift (TEK17) § 7-3 Sikkerhet mot skred.", url: "https://dibk.no/regelverk/byggteknisk-forskrift-tek17/7/7-3" },
    kssProfil: { tekst: "Norsk klimaservicesenter. Klimaprofiler for kommuner og fylker.", url: "https://klimaservicesenter.no/kss/klimaprofiler" },
    kssIvf: { tekst: "Norsk klimaservicesenter. IVF-kurver (intensitet, varighet og frekvens) for korttidsnedbør.", url: "https://klimaservicesenter.no/kss/vrf" },
    nveVind: { tekst: "NVE. Modellerte vinddata (GridTimeSeries, 10 m), gts.nve.no.", url: "https://gts.nve.no/" },
    frost: { tekst: "MET Norge. Observasjoner fra værstasjoner, Frost API (frost.met.no). Lisens CC BY 4.0.", url: "https://frost.met.no/" },
    nveJord: { tekst: "NVE. Jordskredvarsling, varsel-API (api01.nve.no).", url: "https://api01.nve.no/hydrology/forecast/landslide/v1.0.8/api" },
    nveSno: { tekst: "NVE. Snøskredvarsling, varsel-API (api01.nve.no).", url: "https://api01.nve.no/hydrology/forecast/avalanche/v6.3.0/api" },
    metVarsel: { tekst: "Meteorologisk institutt. Farevarsler (MetAlerts 2.0), arkiv, api.met.no.", url: "https://api.met.no/weatherapi/metalerts/2.0/documentation" },
    regobs: { tekst: "NVE og samarbeidspartnere. Registrerte skredhendelser, regobs.no.", url: "https://www.regobs.no/" },
  };

  // ---------------------------------------------------------------- Plotly-oppsett (lyst tema, som versjon 1 i Word-eksport)
  const P = { ink: "#222222", BLA: "#3d6fa3", LYSBLA: "#9cc3dd", ROD: "#c0392b", GRONN: "#2e8b57", GUL: "#b59a00", ORANSJE: "#e07b39",
    GRID: "#e6e9eb", HNW: "#d62728", boks: "rgba(255,255,255,0.85)" };
  P.BASIS = { separators: ", ", font: { family: "Segoe UI, system-ui, Arial, sans-serif", size: 12, color: P.ink },
    margin: { l: 60, r: 60, t: 46, b: 96 }, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
    legend: { orientation: "h", y: -0.2, yanchor: "top", x: 0, font: { size: 11 } }, hovermode: "x unified",
    hoverlabel: { bgcolor: "#ffffff", bordercolor: "#9aa4aa", font: { family: "Segoe UI, system-ui, Arial, sans-serif", size: 13, color: P.ink }, align: "left", namelength: -1 } };
  const akse = (t, x = {}) => Object.assign({ title: { text: t, standoff: 6 }, gridcolor: P.GRID, zeroline: false, linecolor: "#9aa4aa", ticks: "outside" }, x);
  const lay = (t, x = {}) => Object.assign({}, P.BASIS, { title: { text: t, font: { size: 14 }, x: 0, xref: "paper", xanchor: "left", y: 1, yref: "container", yanchor: "top", pad: { t: 12 } } }, x);
  const VIR = ["#440154", "#414487", "#2a788e", "#22a884", "#7ad151", "#fde725"];

  function returFigur(id, tittel, enhet, G, Pt, nAar) {
    const tr = [];
    const kurve = (M, navn, [r, g, b], sym) => {
      if (!M) return;
      tr.push({ x: M.T, y: M.hoy, mode: "lines", line: { color: `rgb(${r},${g},${b})`, dash: "dot", width: 1 }, name: navn + " øvre 95 %", showlegend: false, hoverinfo: "skip" });
      tr.push({ x: M.T, y: M.lav, mode: "lines", line: { color: `rgb(${r},${g},${b})`, dash: "dot", width: 1 }, name: navn + " 95 % KI", fill: "tonexty", fillcolor: `rgba(${r},${g},${b},0.13)`, hoverinfo: "skip" });
      tr.push({ x: M.T, y: M.x, mode: "lines", line: { color: `rgb(${r},${g},${b})`, width: 2 }, name: navn, hovertemplate: `<b>${navn}</b><br>Returperiode %{x:.0f} år: %{y:.1f} ${enhet}<extra></extra>` });
      tr.push({ x: M.emp_T, y: M.emp_x, mode: "markers", marker: { color: `rgb(${r},${g},${b})`, size: 5, symbol: sym }, name: navn + " – data", hovertemplate: `<b>${navn} – data</b><br>Returperiode %{x:.1f} år: %{y:.1f} ${enhet}<extra></extra>` });
    };
    kurve(G, "Gumbel (årsmaks)", [61, 111, 163], "circle");
    kurve(Pt, "POT/GPD", [214, 100, 30], "diamond-open");
    const g = 3 * nAar;
    return { id, data: tr.map(t => Object.assign({ type: "scatter" }, t)), layout: lay(tittel, {
      xaxis: akse("Returperiode (år)", { type: "log", dtick: 1 }), yaxis: akse(enhet), hovermode: "closest",
      legend: Object.assign({}, P.BASIS.legend, { y: -0.24 }),
      shapes: [{ type: "line", xref: "x", yref: "paper", x0: g, x1: g, y0: 0, y1: 1, line: { color: "#999", dash: "dash", width: 1 } }],
      annotations: [{ x: Math.log10(g), xref: "x", yref: "paper", y: 1, yanchor: "bottom", text: `3 × ${nAar} år`, showarrow: false, font: { size: 10, color: "#999" } }] }) };
  }

  function soyleFigur(id, tittel, yTittel, x, serier, ekstra = {}) {
    return { id, data: serier.map(s => Object.assign({ type: "bar", x, hovertemplate: `%{x}: %{y}<extra>${s.name}</extra>` }, s)),
      layout: lay(tittel, Object.assign({ xaxis: akse(""), yaxis: akse(yTittel, { rangemode: "tozero" }), hovermode: "closest" }, ekstra)) };
  }
  const trendSpor = (t, navn) => t ? { type: "scatter", mode: "lines", x: t.x, y: t.y, name: navn, line: { color: "#6b6bea", dash: "dashdot", width: 1.5 } } : null;

  // ---------------------------------------------------------------- data fra MET for valgte celler
  // prosjekt.losne.celler: {i, j} er cellens indekser (som ci, cj i data_met.js); {di, dj} godtas også.
  function valgteSerier(met, prosjekt) {
    if (!met || !met.punkt) return null;
    const valgt = ((prosjekt && prosjekt.losne && prosjekt.losne.celler) || []).map(c => {
      const di = tall(c.di) ? c.di : c.i - met.ci, dj = tall(c.dj) ? c.dj : c.j - met.cj;
      return (met.celler || []).find(x => x.di === di && x.dj === dj);
    }).filter(Boolean);
    const ut = { t0: met.t0, n: met.dager };
    if (valgt.length <= 1) {
      const c = valgt[0] || met.punkt;
      return Object.assign(ut, { serier: c.serier, alt: c.alt, antall: 1, valgt: valgt.length === 1 });
    }
    const serier = {};
    for (const k of Object.keys(valgt[0].serier)) {
      const a = new Float32Array(met.dager);
      for (let t = 0; t < met.dager; t++) {
        let s = 0, n = 0;
        for (const c of valgt) { const v = c.serier[k] ? c.serier[k][t] : NaN; if (!isNaN(v)) { s += v; n++; } }
        a[t] = n ? s / n : NaN;
      }
      serier[k] = a;
    }
    const h = valgt.map(c => c.alt).filter(tall);
    return Object.assign(ut, { serier, alt: h.length ? h.reduce((a, b) => a + b, 0) / h.length : NaN, antall: valgt.length, valgt: true,
      hMin: h.length ? Math.min(...h) : NaN, hMaks: h.length ? Math.max(...h) : NaN });
  }
  function cellefakta(S) {
    if (S.antall > 1) return `Seriene er døgnsnitt av de ${S.antall} valgte cellene (1 × 1 km, ${fmt(S.hMin)}–${fmt(S.hMaks)} moh.).`;
    return `Seriene gjelder ${S.valgt ? "den valgte cellen" : "punktets celle"} (1 × 1 km${tall(S.alt) ? `, ${fmt(S.alt)} moh.` : ""}).`;
  }
  const harSerie = (S, k) => S && S.serier[k] && S.serier[k].some(v => !isNaN(v));

  const aarsmaks = A.aarsmaks;   // felles med starttrinn 3 (analyse.js)
  function aarssum(v, t0) {
    const g = new Map();
    for (let i = 0; i < v.length; i++) {
      const y = new Date(t0 + i * DAG).getUTCFullYear();
      let o = g.get(y); if (!o) g.set(y, o = { n: 0, nan: 0, s: 0 });
      o.n++; if (isNaN(v[i])) o.nan++; else o.s += v[i];
    }
    return [...g].filter(([, o]) => o.n >= 360 && o.nan <= 0.02 * o.n).map(([aar, o]) => ({ aar, verdi: o.s, snitt: o.s / (o.n - o.nan) })).sort((a, b) => a.aar - b.aar);
  }
  function rullSum(v, d) {
    const o = new Float64Array(v.length).fill(NaN);
    for (let i = d - 1; i < v.length; i++) { let s = 0, ok = true; for (let k = i - d + 1; k <= i; k++) { if (isNaN(v[k])) { ok = false; break; } s += v[k]; } if (ok) o[i] = s; }
    return o;
  }
  const periodeTekst = ser => ser.length ? `${ser[0].aar}–${ser[ser.length - 1].aar}` : "–";
  const returFor = (G, T) => G && G.retur.find(r => r.T === T);
  // Gumbel-tilpasning direkte for en T som ikke er i motor.RETUR
  function gumbelNiva(G, T) {
    const r = returFor(G, T); if (r) return r;
    const i = G.T.findIndex(t => t >= T); if (i < 0) return null;
    return { T, x: G.x[i], lav: G.lav[i], hoy: G.hoy[i] };
  }

  const kravInfo = p => (p && p.krav && tall(p.krav.T)) ? p.krav : null;
  function scenarier(p) {
    const k = kravInfo(p);
    return [...new Set([k ? k.T : null, 100, 1000, 5000].filter(tall))].sort((a, b) => a - b);
  }
  const kravTekst = k => `T = ${fmt(k.T)} år (${k.kilde} ${k.klasse})`;
  const kravKilder = k => !k ? [KILDE.n200, KILDE.tek17] : k.kilde === "TEK17" ? [KILDE.tek17] : [KILDE.n200];

  const tomt = (tekst, kilder) => ({ fakta: [tekst], tabeller: [], figurer: [], kilder });
  const MANGLER_MET = "Klimadata fra MET er ikke hentet for temaet ennå.";
  const nyttUt = () => ({ fakta: [], tabeller: [], figurer: [], kilder: [] });

  // ---------------------------------------------------------------- værstasjoner (MET Frost, forhåndsberegnet)
  // ctx.stasjoner = { vind: [...], nedbor: [...], sno: [...] }: nærmeste stasjoner med avstand (km), fra data/frost/stasjoner.json.
  const stNavn = s => `${s.navn} (${s.id}, ${fmt(s.avstand, 1)} km, ${fmt(s.moh)} moh.)`;
  const snitt = o => { const v = Object.values(o || {}); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const datoKort = d => d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "–";
  const vinterSpenn = o => { const k = Object.keys(o || {}).map(Number).sort((a, b) => a - b); return k.length ? `${k[0] - 1}/${String(k[0]).slice(2)}–${k[k.length - 1] - 1}/${String(k[k.length - 1]).slice(2)}` : "–"; };
  function stasjonerVind(ut, liste) {
    const st = (liste || []).filter(s => s.vind && s.vind.vinter);
    if (!st.length) return;
    ut.fakta.push(`Nærmeste værstasjoner med vindmåling (timesverdier, MET Frost): ${st.map(stNavn).join("; ")}.`);
    ut.fakta.push("Stasjonsrosene viser målt vind ved stasjonen i vinterhalvåret (oktober–april), ikke ved punktet.");
    const sektor = R => RETN8.map((_, j) => R.reduce((a, rad) => a + rad[j], 0));
    ut.tabeller.push({ tittel: "Målt vind ved nærmeste værstasjoner, vinterhalvåret (oktober–april)",
      kolonner: ["Stasjon", "Avstand (km)", "Høyde (moh.)", "Periode", "Timer", "Snittvind hele året (m/s)", "Største retningsandel (%)"],
      rader: st.map(s => { const a = sektor(s.vind.vinter), i = a.indexOf(Math.max(...a));
        return [`${s.navn} (${s.id})`, fmt(s.avstand, 1), fmt(s.moh), `${s.vind.fra.slice(0, 4)}–${s.vind.til.slice(0, 4)}`, fmt(s.vind.timer_vinter), fmt(s.vind.snitt, 1), `${RETN8[i]} (${fmt(a[i], 1)})`]; }) });
    st.forEach((s, n) => {
      const g = s.vind.grenser;
      ut.figurer.push({ id: `vind-stasjon-${n + 1}`, data: s.vind.vinter.map((rad, i) => ({ type: "barpolar", r: rad, theta: RETN8,
          name: g[i + 1] == null ? `≥ ${fmt(g[i])}` : `${fmt(g[i])}–${fmt(g[i + 1])}`,
          marker: { color: VIR[i % 6], line: { color: "#fff", width: 0.5 } }, hovertemplate: `<b>Fra %{theta}</b><br>Vindstyrke %{fullData.name} m/s: %{r:.1f} % av timer<extra></extra>` })),
        layout: Object.assign({}, P.BASIS, { title: { text: `Målt vind, ${s.navn} (${s.id}), oktober–april<br><span style="font-size:11px">${fmt(s.vind.timer_vinter)} timer, ${s.vind.fra.slice(0, 4)}–${s.vind.til.slice(0, 4)}, ${fmt(s.avstand, 1)} km fra punktet</span>`, font: { size: 13 }, x: 0, xref: "paper", xanchor: "left", y: 1, yref: "container", yanchor: "top", pad: { t: 34 } },
          polar: { bgcolor: "rgba(0,0,0,0)", barmode: "stack", bargap: 0.08, angularaxis: { direction: "clockwise", rotation: 90, gridcolor: P.GRID }, radialaxis: { ticksuffix: " %", angle: 90, tickangle: 90, gridcolor: P.GRID } },
          legend: { title: { text: "Vindstyrke (m/s)", side: "top" }, orientation: "h", y: -0.06, font: { size: 10 } }, margin: { l: 30, r: 30, t: 96, b: 70 }, hovermode: "closest" }) });
    });
  }
  function stasjonerNedbor(ut, liste) {
    const st = (liste || []).filter(s => s.nedbor);
    if (!st.length) return;
    ut.fakta.push(`Nærmeste værstasjoner med målt døgnnedbør (MET Frost): ${st.map(stNavn).join("; ")}. Årsmaksimum er per vinterår (september–august), bare vinterår med minst 330 døgn med data.`);
    ut.tabeller.push({ tittel: "Målt nedbør ved nærmeste værstasjoner",
      kolonner: ["Stasjon", "Avstand (km)", "Høyde (moh.)", "Vinterår", "Snitt årsmaks 1 døgn (mm)", "Største 1 døgn (mm)", "Største 3 døgn (mm)"],
      rader: st.map(s => { const N = s.nedbor;
        return [`${s.navn} (${s.id})`, fmt(s.avstand, 1), fmt(s.moh), `${vinterSpenn(N.aarsmaks1)} (${Object.keys(N.aarsmaks1).length})`, fmt(snitt(N.aarsmaks1), 1),
          `${fmt(N.maks1[0], 1)} (${datoKort(N.maks1[1])})`, N.maks3 && N.maks3[0] != null ? `${fmt(N.maks3[0], 1)} (${datoKort(N.maks3[1])})` : "–"]; }) });
  }
  function stasjonerSno(ut, liste) {
    const st = (liste || []).filter(s => s.sno);
    if (!st.length) return;
    ut.fakta.push(`Nærmeste værstasjoner med målt snødybde (MET Frost): ${st.map(stNavn).join("; ")}. Vintermaksimum er per vinterår (september–august), bare vinterår med minst 150 døgn med data.`);
    ut.tabeller.push({ tittel: "Målt snødybde ved nærmeste værstasjoner",
      kolonner: ["Stasjon", "Avstand (km)", "Høyde (moh.)", "Vinterår", "Snitt vintermaks (cm)", "Største snødybde (cm)"],
      rader: st.map(s => [`${s.navn} (${s.id})`, fmt(s.avstand, 1), fmt(s.moh), `${vinterSpenn(s.sno.vintermaks)} (${Object.keys(s.sno.vintermaks).length})`,
        fmt(snitt(s.sno.vintermaks)), `${fmt(s.sno.maks[0])} (${datoKort(s.sno.maks[1])})`]) });
  }
  // Legger stasjonsdata til et tema. Et tomt tema (bare en melding) får stasjonsdataene i tillegg.
  const medStasjoner = (bygg, type) => ctx => {
    const ut = bygg(ctx), liste = ctx.stasjoner && ctx.stasjoner[type];
    if (!liste || !liste.length) return ut;
    const foer = ut.fakta.length + ut.tabeller.length + ut.figurer.length;
    ({ vind: stasjonerVind, nedbor: stasjonerNedbor, sno: stasjonerSno })[type](ut, liste);
    if (ut.fakta.length + ut.tabeller.length + ut.figurer.length > foer && !ut.kilder.includes(KILDE.frost)) ut.kilder = [...ut.kilder, KILDE.frost];
    return ut;
  };

  // ================================================================ temaene
  // --- 3-døgns nysnø
  // motorRes er beregnet fra seriene for de valgte cellene (app: samme regel som valgteSerier); met gir teksten om cellene.
  function byggNysno3({ motorRes: R, prosjekt, met }) {
    const kilder = [KILDE.veileder, KILDE.nve22, KILDE.senorge, KILDE.lussana, ...kravKilder(kravInfo(prosjekt))];
    if (!R || !R.gumbel) return tomt("Returverdier for 3-døgns nysnø kan ikke beregnes: snødata (sd, fsw, sdfsw) er ikke hentet.", kilder);
    const M = R.meta, G = R.gumbel, Pt = R.pot_3d, N = R.antall_aar, e = M.tre_enhet, k = kravInfo(prosjekt);
    const ut = nyttUt(); ut.kilder = kilder;
    const Ts = scenarier(prosjekt), Sv = valgteSerier(met, prosjekt);
    if (Sv) ut.fakta.push(cellefakta(Sv));
    ut.fakta.push(`Returverdiene er beregnet fra ${N} årsmaksima av ${M.tre_navn.charAt(0).toLowerCase() + M.tre_navn.slice(1)} (${M.aarstekst}, ${M.periode[0].slice(0, 4)}–${M.periode[1].slice(0, 4)})${Sv && Sv.antall > 1 ? "" : ` i cellen på ${fmt(M.hoyde)} moh`}.`);
    ut.fakta.push(`Gumbel er tilpasset med maximum likelihood (μ = ${fmt(G.mu, 2)} ${e}, β = ${fmt(G.beta, 2)} ${e}), og 95 % konfidensintervall er beregnet med deltametoden (NVE rapport 22/2014).`);
    if (Pt) ut.fakta.push(`POT/GPD bruker ${Pt.n} uavhengige topper med minst 5 døgn mellom, terskel u = ${fmt(Pt.u, 1)} ${e} og λ = ${fmt(Pt.lambda, 2)} per år.`);
    const Tn = k ? k.T : 100, rT = gumbelNiva(G, Tn);
    if (k) ut.fakta.push(`Sikkerhetskravet gir ${kravTekst(k)}.`);
    else ut.fakta.push("Sikkerhetskrav er ikke valgt. Tabellen viser 100, 1000 og 5000 år.");
    if (rT) ut.fakta.push(`${fmt(Tn)}-årsverdien er ${fmt(rT.x, 1)} ${e} med Gumbel (95 % KI ${fmt(rT.lav, 1)}–${fmt(rT.hoy, 1)} ${e}).`);
    if (R.maks_3d && R.maks_3d.maks) ut.fakta.push(`Høyeste verdi i serien er ${fmt(R.maks_3d.maks.verdi, 1)} ${e} (${datoTekst(R.maks_3d.maks.dato)}, sluttdato for 3-døgnsperioden).`);
    ut.fakta.push(`Ekstrapolasjon er gradert etter seriens lengde N = ${N} år: T ≤ ${N} år ligger innenfor dataserien, T ≤ ${3 * N} år (3N) er moderat ekstrapolasjon, og lengre T er sterk ekstrapolasjon (NVE-veilederen).`);
    const l = prosjekt && prosjekt.losne;
    if (e === "cm" && rT && l && tall(l.hFra) && tall(l.hTil) && tall(M.hoyde)) {
      const just = h => rT.x + 0.05 * (h - M.hoyde);
      ut.fakta.push(`Med høydekorreksjonen i NVE-veilederen (±5 cm nysnø per 100 høydemeter) fra ${Sv && Sv.antall > 1 ? `snitthøyden for de valgte cellene (${fmt(M.hoyde)} moh.)` : `cellens ${fmt(M.hoyde)} moh.`} gir ${fmt(Tn)}-årsverdien ${fmt(just(l.hFra), 1)} cm i ${fmt(l.hFra)} moh. og ${fmt(just(l.hTil), 1)} cm i ${fmt(l.hTil)} moh.`);
    }
    ut.tabeller.push({ tittel: `Returverdier for 3-døgns nysnø (${e}) med 95 % konfidensintervall`,
      kolonner: ["Returperiode", `Gumbel (${e})`, "Gumbel 95 % KI", `POT/GPD (${e})`, "POT/GPD 95 % KI", "Ekstrapolasjon"],
      rader: Ts.map(t => { const g = gumbelNiva(G, t), p = Pt && returFor(Pt, t);
        return [`${fmt(t)} år`, g ? fmt(g.x, 1) : "–", g ? `${fmt(g.lav, 1)}–${fmt(g.hoy, 1)}` : "–", p ? fmt(p.x, 1) : "–", p ? `${fmt(p.lav, 1)}–${fmt(p.hoy, 1)}` : "–", motor.EKSTRAP[motor.ekstrap(t, N)]]; }) });
    ut.figurer.push(returFigur("nysno3-retur", "Ekstremverdier 3-døgns nysnø", `3-døgns nysnø (${e})`, G, Pt, N));
    if (rT) ut.nokkel = { verdi: rT.x, enhet: e, navn: `${fmt(Tn)}-årsverdi (Gumbel)` };
    return ut;
  }

  // --- snødybde og snøsesong
  function byggSnodybde({ met, prosjekt }) {
    const kilder = [KILDE.senorge, KILDE.lussana];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "sd")) return tomt("Snødybde (sd) er ikke hentet for temaet ennå.", kilder);
    const sd = S.serier.sd, tg = S.serier.tg, t0 = S.t0;
    const sd7 = rullSum(sd, 7), tg7 = tg ? rullSum(tg, 7) : null;
    const per = new Map();
    for (let i = 0; i < sd.length; i++) {
      const d = new Date(t0 + i * DAG), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dd = d.getUTCDate();
      if (y < 1991 || y > 2020 || (m === 2 && dd === 29) || isNaN(sd7[i])) continue;
      const k = m * 100 + dd; let o = per.get(k); if (!o) per.set(k, o = { s: [], t: [] });
      o.s.push(sd7[i] / 7); if (tg7 && !isNaN(tg7[i])) o.t.push(tg7[i] / 7);
    }
    const snitt = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
    // rekkefølge september–august, slik at en snøsesong over nyttår blir sammenhengende
    const keys = [...per.keys()].sort((a, b) => ((a >= 901 ? a - 1300 : a) - (b >= 901 ? b - 1300 : b)));
    const p2 = v => String(v).padStart(2, "0");
    const dag = keys.map(k => `${k >= 901 ? 2000 : 2001}-${p2(Math.floor(k / 100))}-${p2(k % 100)}`);
    const sSnitt = keys.map(k => snitt(per.get(k).s)), sMaks = keys.map(k => Math.max(...per.get(k).s)), sMin = keys.map(k => Math.min(...per.get(k).s));
    const tSnitt = keys.map(k => snitt(per.get(k).t));
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    ut.fakta.push("Figuren viser 7-døgns glidende snitt av snødybden (sd) per kalenderdag for 1991–2020: snitt, høyeste og laveste år.");
    const inn = sSnitt.map((v, i) => v >= SDMIN ? i : -1).filter(i => i >= 0);
    if (inn.length) {
      ut.fakta.push(`Snittet er ${SDMIN} cm eller mer fra ${dagMnd(dag[inn[0]])} til ${dagMnd(dag[inn[inn.length - 1]])} (${inn.length} av ${keys.length} kalenderdager). Snø på bakken er i dette verktøyet definert som snødybde på minst ${SDMIN} cm.`);
      ut.nokkel = { tekst: `${dagMnd(dag[inn[0]])}–${dagMnd(dag[inn[inn.length - 1]])}` };
    } else ut.fakta.push(`Snittet er under ${SDMIN} cm hele året. Snø på bakken er i dette verktøyet definert som snødybde på minst ${SDMIN} cm.`);
    const am = aarsmaks(sd, t0, { vinter: true });
    const n9120 = am.filter(x => x.aar >= 1991 && x.aar <= 2020);
    if (n9120.length) ut.fakta.push(`Snitt årlig maks snødybde (vinterår september–august, 1991–2020) er ${fmt(snitt(n9120.map(x => x.verdi)))} cm.`);
    if (am.length) { const mx = am.reduce((a, b) => b.verdi > a.verdi ? b : a); ut.fakta.push(`Høyeste snødybde i serien (vinterår ${vinterNavn(am[0].aar)}–${vinterNavn(am[am.length - 1].aar)}) er ${fmt(mx.verdi)} cm (${datoTekst(mx.dato)}).`); }
    const mndSnitt = m => snitt(keys.filter(k => Math.floor(k / 100) === m).map(k => snitt(per.get(k).s)));
    const mndT = m => snitt(keys.filter(k => Math.floor(k / 100) === m).map(k => snitt(per.get(k).t)));
    const ord = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8];
    ut.tabeller.push({ tittel: "Månedssnitt av snødybde og temperatur, 1991–2020", kolonner: ["Måned", "Snødybde (cm)", "Temperatur (°C)"],
      rader: ord.map(m => [MND_LANG[m - 1], fmt(mndSnitt(m)), tg ? fmt(mndT(m), 1) : "–"]) });
    const spor = [
      { x: dag, y: sMaks, name: "Høyeste", line: { color: P.ORANSJE, width: 1.5 } },
      { x: dag, y: sSnitt, name: "Snitt", line: { color: P.BLA, width: 2 } },
      { x: dag, y: sMin, name: "Laveste", line: { color: P.GRONN, width: 1.5 } },
      { x: [dag[0], dag[dag.length - 1]], y: [SDMIN, SDMIN], name: `${SDMIN} cm`, line: { color: "#999", dash: "dot", width: 1 } }];
    if (tg) spor.push({ x: dag, y: tSnitt, name: "Snittemperatur", yaxis: "y2", line: { color: P.ROD, width: 1.5, dash: "dash" } });
    const mndAkse = ord.map(m => `${m >= 9 ? 2000 : 2001}-${p2(m)}-01`);
    ut.figurer.push({ id: "snodybde-sesong", data: spor.map(s => Object.assign({ type: "scatter", mode: "lines" }, s)),
      layout: lay("Snødybde gjennom året (1991–2020, 7-døgns glidende snitt)", { hovermode: "x unified",
        xaxis: akse("", { tickvals: mndAkse, ticktext: ord.map(m => MND[m - 1]), hoverformat: "%d.%m" }),
        yaxis: akse("Snødybde (cm)", { rangemode: "tozero" }),
        yaxis2: akse("Temperatur (°C)", { overlaying: "y", side: "right", dtick: 5, zeroline: true, zerolinecolor: "#999", showgrid: false }) }) });
    return ut;
  }

  // --- vind (NVE, lagt inn manuelt)
  const RETN8 = ["N", "NØ", "Ø", "SØ", "S", "SV", "V", "NV"];
  const RETN16 = ["N", "NNØ", "NØ", "ØNØ", "Ø", "ØSØ", "SØ", "SSØ", "S", "SSV", "SV", "VSV", "V", "VNV", "NV", "NNV"];
  function byggVind({ motorRes: R, prosjekt, met }) {
    const kilder = [KILDE.nveVind, KILDE.veileder];
    const V = R && R.vind;
    if (!V) return tomt("Vinddata er ikke lagt inn.", kilder);
    const ut = nyttUt(); ut.kilder = kilder;
    const Sv = valgteSerier(met, prosjekt);
    if (Sv) ut.fakta.push(`Nysnø, temperatur og nedbør som deler inn døgnene, er fra seNorge (MET). ${cellefakta(Sv)}`);
    const nsek = V.alle.sektorer ? V.alle.sektorer.length : 8, retn = nsek === 16 ? RETN16 : RETN8;
    const sum = a => a.reduce((s, v) => s + v, 0), dager = Rr => Rr && Rr.n ? Rr.sektorer.map((_, j) => sum(Rr.prosent.map(r => r[j]))) : null;
    const aar = `${V.periode[0].slice(0, 4)}–${V.periode[1].slice(0, 4)}`;
    ut.fakta.push(`Vinddata er modellerte døgnverdier for 10 m høyde fra NVE (windDirection10m24h06, windSpeed10m24h06), ${datoTekst(V.periode[0])} til ${datoTekst(V.periode[1])}.`);
    ut.fakta.push("Døgn med nysnø er døgn med fsw ≥ 0,2 mm. Kalde, tørre døgn er døgn med temperatur under 0 °C og nedbør under 0,05 mm.");
    const stoerst = (a, hva, n) => { if (!a) return; const i = a.indexOf(Math.max(...a)); return `${retn[i]} (${fmt(a[i])} % av ${hva}, ${fmt(n)} døgn, ${aar})`; };
    if (V.sno && V.sno.n) {
      ut.fakta.push(`Retningen med størst andel av nysnømengden er ${stoerst(V.sno.andel_mengde, "nysnømengden", V.sno.n)}, med ${nsek} sektorer.`);
      const i = V.sno.andel_mengde.indexOf(Math.max(...V.sno.andel_mengde));
      ut.nokkel = { tekst: retn[i], verdi: V.sno.andel_mengde[i] };
    } else ut.fakta.push("Det er ingen døgn med nysnø i vindperioden.");
    if (V.kald_torr && V.kald_torr.n) ut.fakta.push(`Retningen med flest kalde, tørre døgn er ${stoerst(dager(V.kald_torr), "de kalde, tørre døgnene", V.kald_torr.n)}, med ${nsek} sektorer.`);
    ut.fakta.push("Vindrosene viser retningen vinden blåser fra.");
    const kol = [["Alle døgn (%)", dager(V.alle)], ["Nysnø, døgn (%)", dager(V.sno)], ["Nysnø, mengde (%)", V.sno && V.sno.n ? V.sno.andel_mengde : null], ["Kalde, tørre døgn (%)", dager(V.kald_torr)]];
    ut.tabeller.push({ tittel: `Fordeling på vindretning, ${aar}`, kolonner: ["Retning", ...kol.map(k => k[0])],
      rader: retn.map((r, j) => [r, ...kol.map(k => k[1] ? fmt(k[1][j], 1) : "–")]) });
    const rose = (id, Rr, tittel, enhet) => {
      if (!Rr || !Rr.n) return;
      const g = Rr.grenser;
      ut.figurer.push({ id, data: Rr.prosent.map((p, i) => ({ type: "barpolar", r: p, theta: retn, name: g[i + 1] == null ? `≥ ${fmt(g[i], 1)}` : `${fmt(g[i], 1)}–${fmt(g[i + 1], 1)}`,
        marker: { color: VIR[i % 6], line: { color: "#fff", width: 0.5 } }, hovertemplate: `<b>Fra %{theta}</b><br>${enhet} %{fullData.name}: %{r:.1f} % av døgn<extra></extra>` })),
        layout: Object.assign({}, P.BASIS, { title: { text: `${tittel}<br><span style="font-size:11px">${fmt(Rr.n)} døgn</span>`, font: { size: 13 }, x: 0, xref: "paper", xanchor: "left", y: 1, yref: "container", yanchor: "top", pad: { t: 34 } },
          polar: { bgcolor: "rgba(0,0,0,0)", barmode: "stack", bargap: 0.08, angularaxis: { direction: "clockwise", rotation: 90, gridcolor: P.GRID }, radialaxis: { ticksuffix: " %", angle: 90, tickangle: 90, gridcolor: P.GRID } },
          legend: { title: { text: enhet, side: "top" }, orientation: "h", y: -0.06, font: { size: 10 } }, margin: { l: 30, r: 30, t: 96, b: 70 }, hovermode: "closest" }) });
    };
    rose("vind-sno", V.sno, "Døgn med nysnø", "Nysnø fsw (mm v.e.)");
    rose("vind-kald", V.kald_torr, "Kalde, tørre døgn", "Vindstyrke (m/s)");
    rose("vind-alle", V.alle, "Alle døgn", "Vindstyrke (m/s)");
    return ut;
  }

  // --- døgnnedbør og vanntilførsel
  function byggDoegnnedbor({ met, prosjekt }) {
    const kilder = [KILDE.nve22, KILDE.veileder, KILDE.senorge, KILDE.lussana, ...kravKilder(kravInfo(prosjekt))];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "rr")) return tomt(MANGLER_MET, kilder);
    const rr = S.serier.rr, t0 = S.t0, k = kravInfo(prosjekt), Ts = scenarier(prosjekt), Tn = k ? k.T : 100;
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    const an = A.aarsnormal(rr, t0);
    const pst = v => tall(an) && an > 0 && tall(v) ? fmt(100 * v / an, 1) + " %" : "–";
    if (tall(an)) ut.fakta.push(`Årsnormal nedbør (1991–2020) er ${fmt(an)} mm.`);
    else ut.fakta.push("Årsnormal nedbør (1991–2020) kan ikke beregnes fordi serien mangler hele år i perioden. Andel av årsnormal kan derfor ikke beregnes.");
    const amRr = aarsmaks(rr, t0), G = motor._gumbel(amRr.map(x => x.verdi)), Pt = motor._pot(Array.from(rr), 2, 3);
    if (!G) { ut.fakta.push("Returverdier kan ikke beregnes: serien har for få hele år."); return ut; }
    const N = G.n;
    ut.fakta.push(`Returverdiene for døgnnedbør (rr) er beregnet fra ${N} årsmaksima (kalenderår ${periodeTekst(amRr)}) med Gumbel og fra uavhengige topper med POT/GPD (2 topper per år, minst 3 døgn mellom), med 95 % konfidensintervall (NVE rapport 22/2014).`);
    if (k) ut.fakta.push(`Sikkerhetskravet gir ${kravTekst(k)}.`);
    const rT = gumbelNiva(G, Tn);
    if (rT) ut.fakta.push(`${fmt(Tn)}-årsverdien for døgnnedbør er ${fmt(rT.x, 1)} mm med Gumbel (95 % KI ${fmt(rT.lav, 1)}–${fmt(rT.hoy, 1)} mm)${tall(an) ? `, ${pst(rT.x)} av årsnormal` : ""}.`);
    const mx = amRr.reduce((a, b) => b.verdi > a.verdi ? b : a);
    ut.fakta.push(`Høyeste døgnnedbør i serien er ${fmt(mx.verdi, 1)} mm (${datoTekst(mx.dato)})${tall(an) ? `, ${pst(mx.verdi)} av årsnormal` : ""}.`);
    let Gq = null, amQ = [];
    if (harSerie(S, "qtt")) {
      amQ = aarsmaks(S.serier.qtt, t0); Gq = motor._gumbel(amQ.map(x => x.verdi));
      const q = Gq && gumbelNiva(Gq, Tn);
      ut.fakta.push("Vanntilførsel (QTT, runoff_amount i seNorge_snow) er regn og snøsmelting som når bakken per døgn.");
      if (q) ut.fakta.push(`${fmt(Tn)}-årsverdien for vanntilførsel per døgn er ${fmt(q.x, 1)} mm med Gumbel (95 % KI ${fmt(q.lav, 1)}–${fmt(q.hoy, 1)} mm, ${Gq.n} årsmaksima)${tall(an) ? `, ${pst(q.x)} av årsnormal nedbør` : ""}.`);
    }
    ut.tabeller.push({ tittel: "Returverdier for døgnnedbør og vanntilførsel per døgn (Gumbel, 95 % KI)",
      kolonner: ["Returperiode", "Nedbør rr (mm)", "95 % KI", "POT/GPD (mm)", "Andel av årsnormal", ...(Gq ? ["Vanntilførsel QTT (mm)", "95 % KI"] : []), "Ekstrapolasjon"],
      rader: Ts.map(t => { const g = gumbelNiva(G, t), p = Pt && returFor(Pt, t), q = Gq && gumbelNiva(Gq, t);
        return [`${fmt(t)} år`, g ? fmt(g.x, 1) : "–", g ? `${fmt(g.lav, 1)}–${fmt(g.hoy, 1)}` : "–", p ? fmt(p.x, 1) : "–", g ? pst(g.x) : "–",
          ...(Gq ? [q ? fmt(q.x, 1) : "–", q ? `${fmt(q.lav, 1)}–${fmt(q.hoy, 1)}` : "–"] : []), motor.EKSTRAP[motor.ekstrap(t, N)]]; }) });
    const topp = A.storeHendelser(rr, t0, { n: 10, avstand: AVSTAND, sum: 1 });
    ut.tabeller.push({ tittel: "De 10 største døgnnedbørene (uavhengige, minst 5 døgn mellom)", kolonner: ["Dato", "Nedbør (mm)", "Andel av årsnormal"],
      rader: topp.map(h => [datoTekst(h.dato), fmt(h.verdi, 1), pst(h.verdi)]) });
    ut.figurer.push(returFigur("doegnnedbor-retur", "Ekstremverdier døgnnedbør (rr)", "Døgnnedbør (mm)", G, Pt, N));
    if (Gq) ut.figurer.push(returFigur("doegnnedbor-qtt", "Ekstremverdier vanntilførsel per døgn (QTT)", "Vanntilførsel (mm)", Gq, null, Gq.n));
    if (rT) ut.nokkel = { verdi: rT.x, enhet: "mm", navn: `${fmt(Tn)}-årsverdi døgnnedbør (Gumbel)` };
    return ut;
  }

  // --- døgn over terskel
  const metTerskler = v => v && v.met ? v.met.terskler.filter(t => t.event === "rain" && t.nivaa === "gul" && t.timer === 24) : [];
  const sisteAar = na => (na || new Date()).getFullYear();   // varslene er hentet fram til i dag
  function byggTerskel({ met, prosjekt, varsler, na }) {
    const kilder = [KILDE.metVarsel, KILDE.sandersen, KILDE.nve11, KILDE.senorge, KILDE.lussana];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "rr")) return tomt(MANGLER_MET, kilder);
    const rr = S.serier.rr, t0 = S.t0;
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    const terskler = [];
    if (!varsler || (varsler.feil && varsler.feil.met)) ut.fakta.push("Varsler fra MET kunne ikke hentes.");
    else if (varsler.met) {
      const mt = metTerskler(varsler), til = sisteAar(na), D = varsler.met.dekket && varsler.met.dekket.til ? varsler.met.dekket : null;
      if (!mt.length) ut.fakta.push(`Ingen MET-farevarsler på gult nivå for regn per 24 t dekker punktet ${D ? `i perioden ${D.fra} til ${D.til}` : `fra januar 2019 til ${til}`}.`);
      for (const t of mt) terskler.push({ mm: t.mm, navn: `${fmt(t.mm)} mm/24 t (MET gult nivå)`,
        tekst: `Terskel ${fmt(t.mm)} mm/24 t (METs gule nivå for regn i området, ${fmt(t.n)} varsler ${D ? `${D.fra} til ${D.til}` : `2019–${til}`}).` });
    } else ut.fakta.push("Varsler fra MET er ikke hentet.");
    const an = A.aarsnormal(rr, t0);
    if (tall(an)) {
      const s = A.sandersenTerskel(an);
      terskler.push({ mm: s, navn: `${fmt(s)} mm (8 % av årsnormal)`, tekst: `Kritisk døgnnedbør etter Sandersen mfl. (1996), 8 % av årsnormal (${fmt(an)} mm for 1991–2020), er ${fmt(s)} mm.` });
    } else ut.fakta.push("Årsnormal (1991–2020) kan ikke beregnes, så terskelen etter Sandersen mfl. (1996) kan ikke beregnes.");
    const res = terskler.map(t => Object.assign(t, A.doegnOverTerskel(rr, t0, t.mm)));
    for (const r of res) {
      ut.fakta.push(r.tekst);
      const aar = Object.keys(r.perAar).map(Number);
      if (!aar.length) continue;
      ut.fakta.push(`Døgn med nedbør ≥ ${fmt(r.mm)} mm: snitt ${fmtLite(r.snitt)} per år (${Math.min(...aar)}–${Math.max(...aar)}), flest i ${r.maks.aar} (${r.maks.n} døgn)` +
        (r.trend.stigning != null ? `, lineær trend ${pr10(r.trend)} døgn per 10 år (${pTekst(r.trend.p)}).` : "."));
    }
    if (res.length) {
      const aar = Object.keys(res[0].perAar).map(Number).sort((a, b) => a - b);
      ut.tabeller.push({ tittel: "Antall døgn per år med døgnnedbør over terskel", kolonner: ["År", ...res.map(r => r.navn)],
        rader: aar.map(y => [String(y), ...res.map(r => fmt(r.perAar[y]))]) });
      ut.figurer.push(soyleFigur("terskel-aar", "Døgn per år med døgnnedbør over terskel", "Døgn per år", aar,
        res.map((r, i) => ({ name: r.navn, y: aar.map(y => r.perAar[y]), marker: { color: [P.BLA, P.ORANSJE, P.GRONN, P.ROD][i % 4] } })), { barmode: "group" }));
      ut.nokkel = { verdi: res[0].snitt, enhet: "døgn per år", navn: `snitt døgn per år over ${res[0].navn}` };
    }
    return ut;
  }

  // --- korttidsnedbør (IVF-verdi lagt inn av brukeren)
  function byggKorttid({ prosjekt }) {
    const kilder = [KILDE.kssIvf, KILDE.nve11];
    const ut = nyttUt(); ut.kilder = kilder;
    const f = (prosjekt && prosjekt.temaer && prosjekt.temaer.korttid && prosjekt.temaer.korttid.felt) || {};
    ut.fakta.push("Døgndata fra seNorge gir ikke nedbør for varigheter på 1–6 timer. Verdien under er hentet av brukeren fra IVF-kurvene til Norsk klimaservicesenter.");
    if (tall(f.ivfMm) && tall(f.varighetTimer) && tall(f.T)) {
      ut.fakta.push(`IVF-verdi: ${fmt(f.ivfMm, 1)} mm på ${fmt(f.varighetTimer)} t for returperiode ${fmt(f.T)} år${f.stasjon ? `, stasjon ${f.stasjon}` : ""} (Norsk klimaservicesenter).`);
      if (f.varighetTimer > 0) ut.fakta.push(`Det tilsvarer en snittintensitet på ${fmt(f.ivfMm / f.varighetTimer, 1)} mm/t.`);
      ut.tabeller.push({ tittel: "Korttidsnedbør fra IVF-kurve", kolonner: ["Stasjon", "Varighet (t)", "Returperiode (år)", "Nedbør (mm)", "Intensitet (mm/t)"],
        rader: [[f.stasjon || "–", fmt(f.varighetTimer), fmt(f.T), fmt(f.ivfMm, 1), f.varighetTimer > 0 ? fmt(f.ivfMm / f.varighetTimer, 1) : "–"]] });
    } else ut.fakta.push("IVF-verdi er ikke lagt inn.");
    return ut;
  }

  // --- vann på snø
  function byggVannPaaSno({ met, prosjekt }) {
    const kilder = [KILDE.jaedicke, KILDE.senorge, KILDE.nve22];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "qtt") || !harSerie(S, "sd")) return tomt("Vanntilførsel (qtt), snøsmelting (qsw) og snødybde (sd) er ikke hentet for temaet ennå.", kilder);
    const k = kravInfo(prosjekt), Tn = k ? k.T : 100;
    const V = A.vannPaaSno({ qtt: S.serier.qtt, qsw: S.serier.qsw || new Float32Array(S.n).fill(NaN), sd: S.serier.sd, t0: S.t0 }, { sdMin: SDMIN, varigheter: [1, 3, 5] });
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    ut.fakta.push(`Vanntilførsel (QTT: regn og snøsmelting som når bakken) er summert over 1, 3 og 5 døgn når snødybden første døgn i perioden er minst ${SDMIN} cm (snø på bakken). Summen er datert til sluttdatoen for perioden.`);
    const n3 = V[3].aarsmaksPerAar;
    const null3 = n3.filter(x => x.verdi === 0).length;
    ut.fakta.push(`Årsmaks er tatt per vinterår (september–august, ${n3.length ? `${vinterNavn(n3[0].aar)}–${vinterNavn(n3[n3.length - 1].aar)}` : "–"}). I ${null3} av ${n3.length} vinterår er årsmaks for 3 døgn 0 mm, det vil si ingen døgn med sd ≥ ${SDMIN} cm og vanntilførsel. Disse årene er med i Gumbel-tilpasningen.`);
    ut.fakta.push("Andel smelting er snøsmelting (QSW) delt på vanntilførsel (QTT) i de 10 største uavhengige hendelsene (minst 5 døgn mellom) for hver varighet, som snitt.");
    for (const d of [1, 3, 5]) {
      const v = V[d], r = v.gumbel && gumbelNiva(v.gumbel, Tn);
      const mx = v.aarsmaksPerAar.length ? v.aarsmaksPerAar.reduce((a, b) => b.verdi > a.verdi ? b : a) : null;
      ut.fakta.push(`${d} døgn: ${r ? `${fmt(Tn)}-årsverdi ${fmt(r.x, 1)} mm (Gumbel, 95 % KI ${fmt(r.lav, 1)}–${fmt(r.hoy, 1)} mm)` : `${fmt(Tn)}-årsverdien kan ikke beregnes`}` +
        `${mx ? `, høyeste årsmaks ${fmt(mx.verdi, 1)} mm (vinteråret ${vinterNavn(mx.aar)})` : ""}` +
        `${tall(v.andelSmelting) ? `, andel smelting ${fmt(100 * v.andelSmelting)} %` : ""}.`);
    }
    if (tall(V[3].andelSmelting)) ut.nokkel = { verdi: 100 * V[3].andelSmelting, enhet: "%", navn: "andel smelting, 3 døgn" };
    ut.tabeller.push({ tittel: `Vanntilførsel med snø på bakken (sd ≥ ${SDMIN} cm)`,
      kolonner: ["Varighet", `${fmt(Tn)} år (mm)`, "95 % KI", ...(Tn !== 100 ? ["100 år (mm)"] : []), "Høyeste årsmaks (mm)", "Andel smelting", "Vinterår med 0 mm"],
      rader: [1, 3, 5].map(d => { const v = V[d], r = v.gumbel && gumbelNiva(v.gumbel, Tn), r100 = v.gumbel && gumbelNiva(v.gumbel, 100);
        const mx = v.aarsmaksPerAar.length ? Math.max(...v.aarsmaks) : NaN;
        return [`${d} døgn`, r ? fmt(r.x, 1) : "–", r ? `${fmt(r.lav, 1)}–${fmt(r.hoy, 1)}` : "–", ...(Tn !== 100 ? [r100 ? fmt(r100.x, 1) : "–"] : []), fmt(mx, 1),
          tall(v.andelSmelting) ? `${fmt(100 * v.andelSmelting)} %` : "–", `${v.aarsmaksPerAar.filter(x => x.verdi === 0).length} av ${v.aarsmaksPerAar.length}`]; }) });
    ut.figurer.push(soyleFigur("vannpaasno-aar", "Årsmaks 3-døgns vanntilførsel med snø på bakken, per vinterår", "Vanntilførsel 3 døgn (mm)",
      n3.map(x => x.aar), [{ name: "3 døgn QTT", y: n3.map(x => x.verdi), marker: { color: P.BLA } }], { xaxis: akse("Vinterår (sluttår)") }));
    return ut;
  }

  // --- nysnø fulgt av regn
  function byggNysnoRegn({ met, prosjekt }) {
    const kilder = [KILDE.jaedicke, KILDE.senorge, KILDE.lussana];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "fsw") || !harSerie(S, "tg")) return tomt("Nysnø (fsw), nedbør (rr) og temperatur (tg) er ikke hentet for temaet ennå.", kilder);
    const vinterAv = dato => { const [y, m] = dato.split("-").map(Number); return m >= 9 ? y + 1 : y; };
    const aar0 = new Date(S.t0).getUTCFullYear(), aar1 = new Date(S.t0 + (S.n - 1) * DAG).getUTCFullYear();
    const v0 = aar0 + 1, v1 = aar1, nV = v1 - v0 + 1;   // hele vinterår (september–august) i serien
    const H = A.nysnoFulgtAvRegn({ fsw: S.serier.fsw, rr: S.serier.rr, tg: S.serier.tg, t0: S.t0 }).filter(h => vinterAv(h.dato) >= v0 && vinterAv(h.dato) <= v1);
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    ut.fakta.push("En hendelse er minst 20 mm nysnø (fsw, vannekvivalent) summert over 3 døgn, fulgt av minst 10 mm regn innen de neste 3 døgnene. Regn er døgnnedbør minus nysnø (rr − fsw) for døgn med døgntemperatur tg > 0 °C.");
    ut.fakta.push("Datoen er første døgn som oppfyller kriteriet, det vil si siste døgn i 3-døgnsvinduet for nysnø. En ny hendelse telles tidligst 3 døgn etter forrige.");
    ut.fakta.push(`Det er ${H.length} hendelser i vinterårene ${vinterNavn(v0)}–${vinterNavn(v1)} (1. september ${v0 - 1} til 31. august ${v1}, ${nV} vinterår), i snitt ${fmtLite(H.length / nV)} per vinterår. Tabellen og figuren gjelder samme periode.`);
    if (H.length) {
      const mx = H.reduce((a, b) => b.regn3 > a.regn3 ? b : a);
      ut.fakta.push(`Mest regn etter nysnø var ${fmt(mx.regn3, 1)} mm etter ${fmt(mx.fsw3, 1)} mm nysnø (${datoTekst(mx.dato)}).`);
      const perV = {}; H.forEach(h => { const v = vinterAv(h.dato); perV[v] = (perV[v] || 0) + 1; });
      const vintre = []; for (let y = v0; y <= v1; y++) vintre.push(y);
      ut.figurer.push(soyleFigur("nysnoregn-aar", "Hendelser med nysnø fulgt av regn per vinterår", "Antall hendelser", vintre,
        [{ name: "Hendelser", y: vintre.map(v => perV[v] || 0), marker: { color: P.BLA } }], { xaxis: akse("Vinterår (sluttår)") }));
      const topp = [...H].sort((a, b) => b.regn3 - a.regn3).slice(0, 20);
      ut.tabeller.push({ tittel: "Hendelser med mest regn etter nysnø (inntil 20)", kolonner: ["Dato", "Nysnø 3 døgn (mm)", "Regn neste 3 døgn (mm)"],
        rader: topp.map(h => [datoTekst(h.dato), fmt(h.fsw3, 1), fmt(h.regn3, 1)]) });
    }
    return ut;
  }

  // --- årstid for de største hendelsene
  function byggAarstid({ met, prosjekt }) {
    const kilder = [KILDE.senorge, KILDE.lussana, KILDE.nve11];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "rr")) return tomt(MANGLER_MET, kilder);
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    const N = 20, serier = [["3-døgns nedbør (rr)", S.serier.rr, P.BLA]];
    if (harSerie(S, "qtt")) serier.push(["3-døgns vanntilførsel (QTT)", S.serier.qtt, P.ORANSJE]);
    ut.fakta.push(`Hendelsene er de ${N} største uavhengige 3-døgnssummene (minst 5 døgn mellom). Datoen er sluttdato for 3-døgnsperioden, og måneden regnes fra sluttdatoen.`);
    const spor = [];
    for (const [navn, v, farge] of serier) {
      const h = A.storeHendelser(v, S.t0, { n: N, avstand: AVSTAND, sum: 3 }), m = A.maanedsfordeling(h);
      const mx = Math.max(...m), flest = m.map((n, i) => n === mx ? MND_LANG[i] : null).filter(Boolean);
      ut.fakta.push(`${navn}: ${m.map((n, i) => n ? `${MND_LANG[i]} ${n}` : null).filter(Boolean).join(", ")}. Flest hendelser i ${flest.join(" og ")} (${mx} av ${h.length}).`);
      if (!ut.nokkel) ut.nokkel = { tekst: flest.join(" og "), maaneder: flest };
      spor.push({ name: navn, y: m, marker: { color: farge } });
      ut.tabeller.push({ tittel: `De 10 største hendelsene, ${navn}`, kolonner: ["Sluttdato", "Sum 3 døgn (mm)"], rader: h.slice(0, 10).map(x => [datoTekst(x.dato), fmt(x.verdi, 1)]) });
    }
    ut.figurer.push(soyleFigur("aarstid-mnd", `Måned for de ${N} største 3-døgnshendelsene`, "Antall hendelser", MND, spor, { barmode: "group" }));
    return ut;
  }

  // --- kjente regionale sørpeskredhendelser
  function byggRegionale({ met, prosjekt }) {
    const kilder = [KILDE.jaedicke, KILDE.senorge];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "qtt") || !harSerie(S, "sd")) return tomt("Vanntilførsel (qtt) og snødybde (sd) er ikke hentet for temaet ennå.", kilder);
    const V = A.vannPaaSno({ qtt: S.serier.qtt, qsw: S.serier.qsw || new Float32Array(S.n).fill(NaN), sd: S.serier.sd, t0: S.t0 }, { sdMin: SDMIN, varigheter: [3] })[3];
    const per = V.aarsmaksPerAar, rang = A.rangering(per, REGIONALE_AAR);
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    ut.fakta.push(`Rangeringen bruker årsmaks av 3-døgns vanntilførsel (QTT) med snø på bakken (sd ≥ ${SDMIN} cm) per vinterår (september–august, merket med sluttår), ${per.length} vinterår. Nr. 1 er vinteråret med høyest verdi.`);
    ut.fakta.push("Regionale sørpeskredhendelser er registrert i 1979 på Vestlandet, i 1981 i Nord-Norge og i 2010 i Nord-Norge (Jaedicke mfl. 2022, kap. 3.1).");
    ut.fakta.push("Rangeringen bruker vinteråret som slutter i hendelsesåret (1978/79, 1980/81, 2009/10).");
    const mangler = REGIONALE_AAR.filter(y => !rang.some(r => r.aar === y));
    for (const r of rang) {
      const v = per.find(x => x.aar === r.aar).verdi;
      ut.fakta.push(`Vinteråret ${vinterNavn(r.aar)} er nr. ${r.rang} av ${r.av} (${fmt(v, 1)} mm).`);
    }
    if (mangler.length) ut.fakta.push(`Vinteråret ${mangler.map(vinterNavn).join(" og ")} finnes ikke i serien.`);
    if (rang.length) ut.tabeller.push({ tittel: "Rangering av vinterår med kjente regionale sørpeskredhendelser", kolonner: ["Vinterår", "Årsmaks 3-døgns QTT (mm)", "Rang"],
      rader: rang.map(r => [vinterNavn(r.aar), fmt(per.find(x => x.aar === r.aar).verdi, 1), `${r.rang} av ${r.av}`]) });
    ut.figurer.push(soyleFigur("regionale-aar", "Årsmaks 3-døgns vanntilførsel med snø på bakken, kjente hendelsesår markert", "Vanntilførsel 3 døgn (mm)",
      per.map(x => x.aar), [{ name: "Vinterår", y: per.map(x => x.verdi), marker: { color: per.map(x => REGIONALE_AAR.includes(x.aar) ? P.ROD : P.LYSBLA) } }], { xaxis: akse("Vinterår (sluttår)"), showlegend: false }));
    return ut;
  }

  // --- varselhistorikk
  const KILDENAVN = { jord: "NVE (jordskred)", met: "MET (regn og styrtregn)", sno: "NVE (snøskred)" };
  function byggVarsler({ varsler, prosjekt, kommunenr, na }) {
    const st = (prosjekt && prosjekt.skredtyper) || [];
    const har = t => st.includes(t);
    const kilder = [], ut = nyttUt();
    ut.fakta.push("Varsler gjelder en region, en kommune eller et område, ikke det enkelte skredløpet.");
    const V = varsler || { feil: {} }, feil = V.feil || {};
    const vis = kilde => {
      if (feil[kilde]) { ut.fakta.push(`Varsler fra ${KILDENAVN[kilde]} kunne ikke hentes.`); return null; }
      if (!V[kilde]) { ut.fakta.push(`Varsler fra ${KILDENAVN[kilde]} er ikke hentet.`); return null; }
      return V[kilde];
    };
    if (har("jord") || har("sorpe")) {
      kilder.push(KILDE.nveJord, KILDE.nve11);
      const J = vis("jord");
      if (J) {
        const aar = Object.keys(J.perAar).map(Number).sort((a, b) => a - b), sum = n => aar.reduce((s, y) => s + (J.perAar[y][n] || 0), 0);
        const til = (na || new Date()).getFullYear();
        ut.fakta.push(`NVEs jordskredvarsling for kommunen${kommunenr ? ` (kommunenummer ${kommunenr})` : ""}, 2013–${til}: ${sum(2)} døgn med gult nivå, ${sum(3)} døgn med oransje nivå og ${sum(4)} døgn med rødt nivå. Hvert døgn telles med det høyeste nivået det døgnet.`);
        if (J.manglende && J.manglende.length) ut.fakta.push(`NVE svarte ikke for disse årene eller døgnene, som derfor ikke er med: ${J.manglende.join(", ")}.`);
        ut.fakta.push("NVE sender ikke egne jordskredvarsler når styrtregn er hovedårsaken (NVE ekstern rapport 11/2021, kap. 2).");
        if (aar.length) {
          ut.tabeller.push({ tittel: "Døgn med jordskredvarsel per år (NVE, kommunen)", kolonner: ["År", "Gult", "Oransje", "Rødt"], rader: aar.map(y => [String(y), ...[2, 3, 4].map(n => fmt(J.perAar[y][n] || 0))]) });
          ut.figurer.push(soyleFigur("varsler-jord", "Døgn med jordskredvarsel per år (NVE)", "Døgn", aar,
            [[2, "Gult", "#e0c64a"], [3, "Oransje", P.ORANSJE], [4, "Rødt", P.ROD]].map(([n, navn, c]) => ({ name: navn, y: aar.map(y => J.perAar[y][n] || 0), marker: { color: c } })), { barmode: "stack" }));
        }
      }
      kilder.push(KILDE.metVarsel);
      const M = vis("met");
      if (M) {
        const aar = Object.keys(M.perAar).map(Number).sort((a, b) => a - b), til = sisteAar(na);
        const sum = (ev, niv) => aar.reduce((s, y) => s + ((M.perAar[y][ev] || {})[niv] || 0), 0);
        ut.fakta.push(`MET-farevarsler med varselområde som dekker punktet, ${M.dekket && M.dekket.til ? `${M.dekket.fra} til ${M.dekket.til}` : `januar 2019–${til}`}: regn ${sum("rain", "gul")} gule, ${sum("rain", "oransje")} oransje og ${sum("rain", "rod")} røde. Styrtregn ${sum("rainFlood", "gul")} gule, ${sum("rainFlood", "oransje")} oransje og ${sum("rainFlood", "rod")} røde. Grønt nivå er ikke med.`);
        for (const t of M.terskler || []) ut.fakta.push(`Terskel i varslene: ${t.event === "rain" ? "regn" : "styrtregn"}, ${t.nivaa === "rod" ? "rødt" : t.nivaa === "gul" ? "gult" : "oransje"} nivå, ${fmt(t.mm)} mm/${t.timer} t (${t.n} varsler).`);
        if (M.manglende && M.manglende.length) ut.fakta.push(`MET-arkivet hadde ikke data for disse månedene da varslene ble hentet: ${M.manglende.join(", ")}.`);
        if (aar.length) {
          ut.tabeller.push({ tittel: "MET-farevarsler for regn og styrtregn per år", kolonner: ["År", "Regn gult", "Regn oransje", "Regn rødt", "Styrtregn gult", "Styrtregn oransje", "Styrtregn rødt"],
            rader: aar.map(y => [String(y), ...["rain", "rainFlood"].flatMap(ev => ["gul", "oransje", "rod"].map(n => fmt((M.perAar[y][ev] || {})[n] || 0)))]) });
          ut.figurer.push(soyleFigur("varsler-met", "MET-farevarsler for regn og styrtregn per år", "Antall varsler", aar,
            [["rain", "Regn"], ["rainFlood", "Styrtregn"]].map(([ev, navn], i) => ({ name: navn, y: aar.map(y => ["gul", "oransje", "rod"].reduce((s, n) => s + ((M.perAar[y][ev] || {})[n] || 0), 0)), marker: { color: [P.BLA, P.ORANSJE][i] } })), { barmode: "stack" }));
        }
      }
    }
    if (har("sno") || har("sorpe")) {
      kilder.push(KILDE.nveSno);
      const N = vis("sno");
      if (N) ut.fakta.push("Snøskredregion er funnet via kommunen punktet ligger i; en kommune kan ligge delvis i regionen.");
      if (N && N.utenforRegion) ut.fakta.push("Ingen snøskredvarsling for området. Antall døgn med faregrad 4 eller 5 er 0.");
      else if (N) {
        const naa = na || new Date(), siste = naa.getMonth() >= 8 ? naa.getFullYear() + 1 : naa.getFullYear();
        // manglende: "regionId:ÅÅÅÅ/ÅÅ" (sesong uten svar fra NVE for den regionen)
        const mangl = (N.manglende || []).map(s => { const [reg, ses] = String(s).split(":"); return { reg, v: +("20" + ses.split("/")[1]) }; });
        const manglerV = new Set(mangl.map(m => m.v));
        const med = []; for (let v = 2013; v <= siste; v++) if (!manglerV.has(v)) med.push(v);
        ut.fakta.push("Snøskredvarsler telles som døgn per vinter (1.9.–31.8.) med faregrad 4 eller 5 og minst ett skredproblem med naturlig utløste skred, fra og med vinteren 2012/13. Et døgn telles én gang selv om flere varslingsregioner har slikt varsel samme døgn.");
        if (manglerV.size) ut.fakta.push(`NVE svarte ikke for disse vintrene og varslingsregionene: ${[...manglerV].sort((a, b) => a - b).map(v => `${vinterNavn(v)} (region ${mangl.filter(m => m.v === v).map(m => m.reg).join(", ")})`).join(", ")}.`);
        ut.fakta.push(`I alt ${fmt(N.totalt)} døgn. ${med.length ? `Vintre der alle varslingsregionene har data: ${med.map(vinterNavn).join(", ")}.` : "Ingen vintre har data for alle varslingsregionene."}`);
        if (med.length) {
          ut.tabeller.push({ tittel: "Døgn med faregrad 4–5 og naturlig utløste skred per vinter (NVE)", kolonner: ["Vinter", "Døgn"], rader: med.map(v => [vinterNavn(v), fmt(N.perVinter[v] || 0)]) });
          ut.figurer.push(soyleFigur("varsler-sno", "Døgn med faregrad 4–5 og naturlig utløste skred per vinter", "Døgn", med.map(vinterNavn),
            [{ name: "Døgn", y: med.map(v => N.perVinter[v] || 0), marker: { color: P.BLA } }], { showlegend: false }));
        }
      }
    }
    if (!kilder.length) ut.fakta.push("Ingen av de valgte skredtypene har varselhistorikk i verktøyet.");
    ut.kilder = kilder.length ? kilder : [KILDE.nveJord, KILDE.nveSno, KILDE.metVarsel];
    return ut;
  }

  // --- fryse-tine
  function byggFrysetine({ met, prosjekt }) {
    const kilder = [KILDE.senorge, KILDE.lussana];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "tg")) return tomt("Døgntemperatur (tg) er ikke hentet for temaet ennå.", kilder);
    const R = A.nullgradspasseringer(S.serier.tg, S.t0);
    const aar = Object.keys(R.perAar).map(Number).sort((a, b) => a - b);
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    ut.fakta.push("En nullgradspassering er et døgn der døgnmiddeltemperaturen (tg) går fra 0 °C eller lavere til over 0 °C, eller omvendt, sammenlignet med døgnet før. Passeringer innen samme døgn kommer ikke med.");
    if (!aar.length) return ut;
    const n9120 = aar.filter(y => y >= 1991 && y <= 2020);
    ut.fakta.push(`Snitt ${fmt(R.snitt, 1)} nullgradspasseringer per år (${aar[0]}–${aar[aar.length - 1]})${n9120.length ? `, ${fmt(n9120.reduce((s, y) => s + R.perAar[y], 0) / n9120.length, 1)} per år i 1991–2020` : ""}.`);
    if (R.trend.stigning != null) ut.fakta.push(`Lineær trend: ${pr10(R.trend)} passeringer per 10 år (${pTekst(R.trend.p)}).`);
    ut.nokkel = { verdi: R.snitt, enhet: "per år", navn: "snitt nullgradspasseringer per år" };
    ut.tabeller.push({ tittel: "Nullgradspasseringer per tiår (snitt per år)", kolonner: ["Tiår", "Snitt per år"],
      rader: [...new Set(aar.map(y => Math.floor(y / 10) * 10))].map(d => { const ys = aar.filter(y => Math.floor(y / 10) * 10 === d); return [`${d}–${d + 9}`, fmt(ys.reduce((s, y) => s + R.perAar[y], 0) / ys.length, 1)]; }) });
    const t = motor._trend(aar, aar.map(y => R.perAar[y]));
    const f = soyleFigur("frysetine-aar", "Nullgradspasseringer per år (døgnmiddeltemperatur)", "Antall per år", aar, [{ name: "Per år", y: aar.map(y => R.perAar[y]), marker: { color: P.BLA } }]);
    const ts = trendSpor(t, "Lineær trend"); if (ts) f.data.push(ts);
    ut.figurer.push(f);
    return ut;
  }

  // --- vær ved kjente skredhendelser
  function byggHendelser({ met, prosjekt }) {
    const kilder = [KILDE.regobs, KILDE.senorge, KILDE.lussana];
    const S = valgteSerier(met, prosjekt);
    if (!harSerie(S, "rr")) return tomt(MANGLER_MET, kilder);
    const liste = ((prosjekt && prosjekt.temaer && prosjekt.temaer.hendelser && prosjekt.temaer.hendelser.liste) || []).filter(h => h && /^\d{4}-\d{2}-\d{2}$/.test(h.dato));
    const ut = nyttUt(); ut.kilder = kilder;
    ut.fakta.push(cellefakta(S));
    if (!liste.length) { ut.fakta.push("Ingen skredhendelser er lagt inn."); return ut; }
    const t0 = S.t0, s = S.serier, rr = s.rr;
    const sumer = { 1: rr, 3: rullSum(rr, 3), 5: rullSum(rr, 5) };
    const G = {}; for (const d of [1, 3, 5]) G[d] = motor._gumbel(aarsmaks(sumer[d], t0).map(x => x.verdi));
    const q3 = harSerie(S, "qtt") ? rullSum(s.qtt, 3) : null;
    ut.fakta.push("Tabellen viser for hver hendelse største 1-, 3- og 5-døgns nedbør (rr) i de 7 døgnene fram til og med hendelsesdatoen, med returperiode fra Gumbel-tilpasning av årsmaksima for samme varighet. Flerdøgnssummer er datert til sluttdatoen.");
    const T = (d, v) => { const g = G[d]; if (!g || !(v > 0)) return ""; const p = g.periode(v); return ` (${p < 1.05 ? "<1" : fmt(p, p < 10 ? 1 : 0)} år)`; };
    const rader = [];
    for (const h of liste) {
      const i0 = Math.round((Date.parse(h.dato + "T00:00:00Z") - t0) / DAG);
      if (!(i0 >= 6 && i0 < S.n)) { ut.fakta.push(`Hendelsen ${datoTekst(h.dato)} ligger utenfor dataserien.`); continue; }
      const maks = d => { let m = -Infinity, mi = -1; for (let i = i0 - 6; i <= i0; i++) if (sumer[d][i] > m) { m = sumer[d][i]; mi = i; } return { v: m, i: mi }; };
      const m1 = maks(1), m3 = maks(3), m5 = maks(5);
      const tgV = s.tg ? [i0 - 2, i0 - 1, i0].map(i => s.tg[i]).filter(v => !isNaN(v)) : [];
      rader.push([`${datoTekst(h.dato)}${h.merk ? ` (${h.merk})` : ""}`, fmt(m1.v, 1) + T(1, m1.v), fmt(m3.v, 1) + T(3, m3.v), fmt(m5.v, 1) + T(5, m5.v),
        q3 ? fmt(Math.max(...[0, 1, 2, 3, 4, 5, 6].map(k => q3[i0 - k]).filter(v => !isNaN(v))), 1) : "–",
        s.sd ? fmt(s.sd[i0]) : "–", tgV.length ? `${fmt(Math.min(...tgV), 1)} / ${fmt(Math.max(...tgV), 1)}` : "–"]);
      if (ut.figurer.length < 3) {
        const x = [], idx = []; for (let i = i0 - 7; i <= Math.min(i0 + 2, S.n - 1); i++) { x.push(iso(t0, i)); idx.push(i); }
        const spor = [{ type: "bar", x, y: idx.map(i => rr[i]), name: "Nedbør rr (mm)", marker: { color: P.BLA } }];
        if (s.fsw) spor.push({ type: "bar", x, y: idx.map(i => s.fsw[i]), name: "Nysnø fsw (mm)", marker: { color: P.HNW } });
        if (s.tg) spor.push({ type: "scatter", mode: "lines+markers", x, y: idx.map(i => s.tg[i]), name: "Temperatur (°C)", yaxis: "y2", line: { color: P.ROD } });
        ut.figurer.push({ id: `hendelse-${h.dato}`, data: spor, layout: lay(`Døgnverdier rundt ${datoTekst(h.dato)}`, { barmode: "group", xaxis: akse("", { type: "date", tickformat: "%d.%m.", hoverformat: "%d.%m.%Y" }), yaxis: akse("mm", { rangemode: "tozero" }),
          yaxis2: akse("Temperatur (°C)", { overlaying: "y", side: "right", showgrid: false, zeroline: true, zerolinecolor: "#999" }),
          shapes: [{ type: "line", xref: "x", yref: "paper", x0: h.dato, x1: h.dato, y0: 0, y1: 1, line: { color: "#999", dash: "dash", width: 1 } }] }) });
      }
    }
    if (rader.length) ut.tabeller.push({ tittel: "Vær ved registrerte skredhendelser. Returperiode i parentes.",
      kolonner: ["Dato", "RR 1 d (mm)", "RR 3 d (mm)", "RR 5 d (mm)", "QTT 3 d (mm)", "Snødybde (cm)", "TG min/maks siste 3 d (°C)"], rader });
    return ut;
  }

  // --- framtidig klima
  const FYLKE = { MoreRomsdal: "Møre og Romsdal", OsloAkershus: "Oslo og Akershus", Ostfold: "Østfold", Trondelag: "Trøndelag" };
  /** klimaprofilFor(kss, kommunenr) -> {kommune, fylke} | null (kss: innholdet i kss.json fra versjon 1). */
  function klimaprofilFor(kss, kommunenr) {
    if (!kss || !kommunenr) return null;
    const K = kss.kommune[String(kommunenr).padStart(4, "0")];
    if (!K) return null;
    return { kommune: K, fylke: kss.fylke[FYLKE[K.fprof] || K.fprof] || null, hentet: (String(kss.kilde || "").match(/\d{4}-\d{2}-\d{2}/) || [""])[0] };
  }
  // Referat av Jaedicke mfl. (2022), tabell 2-1 (Tele-raden er utelatt etter ønske fra brukeren).
  const JAEDICKE_TAB21 = [
    "Terreng: økende tendens, skred på nye steder (Jaedicke mfl. 2022, tabell 2-1).",
    "Vegetasjon: reduserende tendens, mer vegetasjon og høyere tregrense (Jaedicke mfl. 2022, tabell 2-1).",
    "Vær: reduserende tendens, mer regn på snø, men totalt mye mindre snødekket areal og kortere periode med snødekke (Jaedicke mfl. 2022, tabell 2-1).",
    "Snødekke: reduserende tendens, mindre areal som er dekket av snø og kortere varighet av snødekket (Jaedicke mfl. 2022, tabell 2-1).",
  ];
  /** hoydebaand(note) -> "600–900" | null: høydebåndet klimaprofilen oppgir for en indeks. */
  const hoydebaand = note => { const m = String(note || "").match(/arealet\s+som\s+ligger\s+(\d+\s*[–-]\s*\d+)\s+meter\s+over\s+havet/); return m ? m[1].replace(/\s*[–-]\s*/, "–") : null; };
  const rensMd = s => String(s).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*?([^*]+)\*\*?/g, "$1").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  function byggFramtid({ met, prosjekt, klimaprofil }) {
    const kilder = [KILDE.kssProfil, KILDE.senorge, KILDE.lussana];
    const ut = nyttUt();
    const st = (prosjekt && prosjekt.skredtyper) || [];
    const kp = klimaprofil && klimaprofil.kommune ? klimaprofil : null;
    if (kp) {
      const K = kp.kommune, F = kp.fylke, key = K.key || {};
      ut.fakta.push(`Klimaprofilen for ${K.navn} kommune (Norsk klimaservicesenter, oppdatert ${K.oppdatert || "uten dato"}) viser endring fra 1991–2020 til 2071–2100 for et høyt utslippsscenario.`);
      if (key.temperature) ut.fakta.push(`Årsmiddeltemperaturen endres med ${rensMd(key.temperature[1])} (klimaprofilen).`);
      if (key.precipitation) ut.fakta.push(`Årsnedbøren endres med ${rensMd(key.precipitation[1])} (klimaprofilen).`);
      if (key.snow && key.snow[1]) ut.fakta.push(`${rensMd(key.snow[0])} ${rensMd(key.snow[1])} (klimaprofilen: ${rensMd(key.snow[2] || "").toLowerCase()}).`);
      const ider = ["tas0lt", "dzc", "pr20mm", "pr997", "swe120ge"].filter(id => { const t = K.tall && K.tall[id]; return t && Array.isArray(t.v) && t.v.length === 3; });
      const baand = ider.map(id => hoydebaand(K.tall[id].note));
      const felles = baand.length && baand.every(b => b && b === baand[0]) ? baand[0] : null;
      const rader = ider.map((id, i) => { const t = K.tall[id], d = rensMd(t.def || "");
        return [`${rensMd(t.tittel).replace("nebør", "nedbør")}${d ? ` (${d})` : ""}${!felles && baand[i] ? `, arealet ${baand[i]} moh.` : ""}, ${rensMd(t.enhet)}`, ...t.v.map(rensMd)]; });
      if (felles) ut.fakta.push(`Klimaindeksene i tabellen gjelder arealet ${felles} moh. i kommunen (klimaprofilen).`);
      if (rader.length) ut.tabeller.push({ tittel: `Klimaindekser for ${K.navn} kommune${felles ? ` (${felles} moh.)` : ""}, høyt utslippsscenario. Framtidsverdier er spenn mellom 10- og 90-persentil (Norsk klimaservicesenter).`,
        kolonner: ["Indeks", "1991–2020", "2041–2070", "2071–2100"], rader });
      if (key.skred && key.skred.length) ut.tabeller.push({ tittel: `Forventet utvikling for skredtyper i ${K.navn} kommune, sitert fra klimaprofilen (Norsk klimaservicesenter)`,
        kolonner: ["Skredtype", "Klimaprofilens tekst"], rader: key.skred.map(([t, h]) => [rensMd(t), rensMd(h)]) });
      if (F) ut.fakta.push(`Klimaprofilen for ${F.navn} (oppdatert ${F.oppdatert || "uten dato"}) har egne avsnitt om snø, jord-, flom- og sørpeskred, snøskred og steinsprang (lenke under).`);
    } else ut.fakta.push("Klimaprofil for kommunen er ikke funnet. Klimaprofilene finnes på klimaservicesenter.no (lenke under).");
    if (st.includes("sorpe")) {
      kilder.push(KILDE.jaedicke);
      ut.fakta.push("Utdrag av tabell 2-1 i Jaedicke mfl. (2022), som viser faktorer som tilsier økning eller reduksjon av antall sørpeskredhendelser i et framtidig klima:");
      for (const s of JAEDICKE_TAB21) ut.fakta.push(s);
    }
    const S = valgteSerier(met, prosjekt);
    if (harSerie(S, "rr")) {
      ut.fakta.push(cellefakta(S));
      const trender = [];
      const legg = (navn, ser, enhet, d) => { if (ser.length < 3) return; const t = motor._trend(ser.map(x => x.aar), ser.map(x => x.verdi)); if (!t) return;
        trender.push([navn, `${ser[0].aar}–${ser[ser.length - 1].aar}`, `${pr10(t)} ${enhet}`, t.p < 0.01 ? "< 0,01" : fmt(t.p, 2)]);
        return t; };
      const sumR = aarssum(S.serier.rr, S.t0);
      const tR = legg("Årsnedbør", sumR, "mm", 0);
      legg("Årsmaks døgnnedbør", aarsmaks(S.serier.rr, S.t0), "mm", 1);
      if (harSerie(S, "tg")) legg("Årsmiddeltemperatur", aarssum(S.serier.tg, S.t0).map(x => ({ aar: x.aar, verdi: x.snitt })), "°C", 2);
      if (harSerie(S, "sd")) legg("Årsmaks snødybde (vinterår)", aarsmaks(S.serier.sd, S.t0, { vinter: true }), "cm", 0);
      if (harSerie(S, "qtt")) legg("Årsmaks vanntilførsel per døgn", aarsmaks(S.serier.qtt, S.t0), "mm", 1);
      if (trender.length) {
        ut.fakta.push("Tabellen viser lineære trender i dataene for cellen per 10 år, med p-verdi for stigningen.");
        ut.tabeller.push({ tittel: "Lineære trender i seNorge-dataene", kolonner: ["Størrelse", "Periode", "Endring per 10 år", "p-verdi"], rader: trender });
      }
      if (sumR.length) {
        const f = soyleFigur("framtid-aarsnedbor", "Årsnedbør i cellen med lineær trend", "Nedbør (mm)", sumR.map(x => x.aar), [{ name: "Årsnedbør", y: sumR.map(x => x.verdi), marker: { color: P.BLA } }]);
        const ts = trendSpor(tR, "Lineær trend"); if (ts) f.data.push(ts);
        ut.figurer.push(f);
      }
    }
    ut.kilder = kilder;
    return ut;
  }

  // ================================================================ register
  const REGISTER = [
    { id: "nysno3", tittel: "3-døgns nysnø: returverdier", skredtyper: { sno: "std", sorpe: "valg" }, krever: ["sd", "fsw", "sdfsw"],
      forventning: { type: "tall", sporsmaal: "Hvor mange cm 3-døgns nysnø venter du for T år?", enhet: "cm" }, bygg: byggNysno3 },
    { id: "snodybde", tittel: "Snødybde og snøsesong", skredtyper: { sno: "std", sorpe: "std", jord: "valg" }, krever: ["sd", "tg"],
      forventning: { type: "tekst", sporsmaal: "Når starter og slutter snøsesongen her?" }, bygg: medStasjoner(byggSnodybde, "sno") },
    { id: "vind", tittel: "Vind", skredtyper: { sno: "std" }, krever: ["sd", "fsw", "sdfsw"],
      forventning: { type: "valg", sporsmaal: "Fra hvilken retning tror du snøfallet kommer?", valg: RETN8.slice() }, bygg: medStasjoner(byggVind, "vind") },
    { id: "doegnnedbor", tittel: "Døgnnedbør og vanntilførsel", skredtyper: { sno: "valg", sorpe: "valg", jord: "std", stein: "valg" }, krever: ["rr", "qtt"],
      forventning: { type: "tall", sporsmaal: "Hvor mange mm på ett døgn venter du for T år?", enhet: "mm" }, bygg: medStasjoner(byggDoegnnedbor, "nedbor") },
    { id: "terskel", tittel: "Døgn over terskel", skredtyper: { jord: "std" }, krever: ["rr", "varsler"],
      forventning: { type: "tall", sporsmaal: "Hvor mange døgn per år tror du overstiger terskelen?", enhet: "døgn per år" }, bygg: byggTerskel },
    { id: "korttid", tittel: "Korttidsnedbør 1–6 t", skredtyper: { jord: "std" }, krever: [], forventning: null, bygg: byggKorttid,
      felt: [{ id: "ivfMm", type: "tall", etikett: "IVF-verdi", enhet: "mm" }, { id: "varighetTimer", type: "tall", etikett: "Varighet", enhet: "t" },
        { id: "T", type: "tall", etikett: "Returperiode", enhet: "år" }, { id: "stasjon", type: "tekst", etikett: "Stasjon" }] },
    { id: "vannpaasno", tittel: "Vann på snø", skredtyper: { sorpe: "std" }, krever: ["qtt", "qsw", "sd"],
      forventning: { type: "valg", sporsmaal: "Kommer de største hendelsene med regn eller med smelting?", valg: ["Regn", "Smelting", "Begge"] }, bygg: byggVannPaaSno },
    { id: "nysnoregn", tittel: "Nysnø fulgt av regn", skredtyper: { sno: "valg", sorpe: "std" }, krever: ["fsw", "rr", "tg"], forventning: null, bygg: byggNysnoRegn },
    { id: "aarstid", tittel: "Årstid for de største hendelsene", skredtyper: { sorpe: "std", jord: "std" }, krever: ["rr"],
      forventning: { type: "valg", sporsmaal: "I hvilke måneder venter du de største hendelsene?", valg: MND_LANG.slice() }, bygg: byggAarstid },
    { id: "regionale", tittel: "Kjente regionale sørpeskredhendelser", skredtyper: { sorpe: "std" }, krever: ["qtt", "sd"],
      forventning: { type: "valg", sporsmaal: "Fanger cellen opp hendelsene?", valg: ["Ja", "Delvis", "Nei"] }, bygg: byggRegionale },
    { id: "varsler", tittel: "Varselhistorikk", skredtyper: { sno: "std", sorpe: "std", jord: "std" }, krever: ["varsler"],
      forventning: { type: "tekst", sporsmaal: "Hvor ofte tror du det har vært varslet her?" }, bygg: byggVarsler },
    { id: "frysetine", tittel: "Fryse-tine", skredtyper: { stein: "std" }, krever: ["tg"],
      forventning: { type: "tall", sporsmaal: "Hvor mange nullgradspasseringer venter du per år?", enhet: "per år" }, bygg: byggFrysetine },
    { id: "hendelser", tittel: "Vær ved kjente skredhendelser", skredtyper: { sno: "valg", sorpe: "valg", jord: "valg", stein: "valg" }, krever: ["rr", "tg"], forventning: null, bygg: byggHendelser },
    { id: "framtid", tittel: "Framtidig klima", skredtyper: { sno: "std", sorpe: "std", jord: "std", stein: "std" }, krever: ["rr", "tg"],
      forventning: { type: "tekst", sporsmaal: "Hvilken endring tror du betyr mest for denne skredtypen her?" }, bygg: byggFramtid },
  ];

  // sammenlign(forventning, resultat): fakta om forventningen sammen med det figuren viser
  const visForv = f => typeof f === "number" ? fmt(f, Number.isInteger(f) ? 0 : 1) : `«${f}»`;
  for (const t of REGISTER) {
    if (!t.forventning) continue;
    t.sammenlign = (f, r) => {
      const n = r && r.nokkel;
      const forv = `Forventning før analysen: ${f === null || f === undefined || f === "" ? "ikke gitt" : visForv(f)}${t.forventning.enhet && typeof f === "number" ? " " + t.forventning.enhet : ""}.`;
      if (!n) return forv;
      if (tall(n.verdi) && n.enhet) return `${forv} Resultat: ${n.navn} ${fmt(n.verdi, 1)} ${n.enhet}.`;
      return `${forv} Resultat: ${n.tekst}${tall(n.verdi) ? ` (${fmt(n.verdi)} %)` : ""}.`;
    };
  }

  function temaFor(id) {
    const t = REGISTER.find(x => x.id === id);
    if (!t) throw new Error("Ukjent tema: " + id);
    return t;
  }

  /** byggTema(id, {met, varsler, prosjekt, motorRes, klimaprofil?, kommunenr?, na?}) -> {fakta, tabeller, figurer, kilder, nokkel?} */
  function byggTema(id, ctx = {}) {
    const ut = temaFor(id).bygg(ctx || {});
    const sett = new Set();
    ut.kilder = ut.kilder.filter(k => !sett.has(k.url + k.tekst) && sett.add(k.url + k.tekst));
    return ut;
  }

  const api = { REGISTER, temaFor, byggTema, sjekkFakta, klimaprofilFor, KILDE, fmt, _valgteSerier: valgteSerier };
  if (node) module.exports = api; else root.AVKTemaer = api;
})(typeof self !== "undefined" ? self : this);
