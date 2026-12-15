/* Grensesnittet: prosjektmeny, starttrinn 1 (prosjekt, punkt, skredtyper) og 2 (sikkerhetskrav),
   og datahenting i bakgrunnen med fremdrift. Kart og landsraster som i versjon 1. */
(function (root) {
  "use strict";
  const T = root.AVKTilstand, Met = root.AVKDataMet, V = root.AVKVarsler, K = root.AVKlima;
  const SKREDTYPER = ["sno", "sorpe", "jord", "stein"];
  const AKTIV = "avk2-aktiv";
  const MELD_LAGRE = "Kunne ikke lagre prosjektet i nettleseren. Lagre det som fil.";
  const MELD_UTENFOR = "Punktet ligger utenfor seNorge-dataene (sjø eller utenfor Norge). Velg et punkt på land.";
  const KILDENAVN = { jord: "jordskredvarsler fra NVE", sno: "snøskredvarsler fra NVE", met: "farevarsler for regn fra MET", alle: "varsler" };
  const fmt = (v, d = 0) => v == null || isNaN(v) ? "–" : Number(v).toLocaleString("nb-NO", { minimumFractionDigits: d, maximumFractionDigits: d });
  const tall = v => typeof v === "number" && isFinite(v);
  const gyldigPunkt = (n, o) => tall(n) && tall(o) && n > 6400000 && n < 8000000 && o > -100000 && o < 1200000;
  const $ = id => document.getElementById(id);

  // ---------- landsrasteret (AVK2_RAST): samme blokkformat og celleoppslag som versjon 1
  let rasterP = null;
  function lastRaster(R = root.AVK2_RAST) {
    if (rasterP) return rasterP;
    rasterP = (async () => {
      if (!R || typeof DecompressionStream === "undefined") return null;
      const I = R.indeks, t = atob(R.data), gz = new Uint8Array(t.length);
      for (let i = 0; i < t.length; i++) gz[i] = t.charCodeAt(i);
      const buf = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      const L = I.felt.length * I.blokk * I.blokk, blokker = new Map();
      I.blokker.forEach((k, n) => blokker.set(k, new Int16Array(buf, n * L * 2, L)));
      return { indeks: I, blokker };
    })().catch(() => null);
    return rasterP;
  }
  // Cellen (ci, cj) i km-indekser: {alt, rr3, hnw3, hn3} der hvert felt er {snitt, T20, T100, T1000} eller null.
  // null når rasteret ikke har data for cellen (sjø eller utenfor Norge).
  function rasterCelle(R, ci, cj) {
    const I = R.indeks, B = I.blokk, gi = ci - I.x0 / 1000, gj = cj - I.y0 / 1000;
    if (gi < 0 || gj < 0 || gi >= I.nx || gj >= I.ny) return null;
    const blk = R.blokker.get(`${Math.floor(gi / B)}_${Math.floor(gj / B)}`);
    if (!blk) return null;
    const off = (gj % B) * B + (gi % B), les = f => { const v = blk[f * B * B + off]; return v === -32768 ? NaN : f === 0 ? v : v / 10; };
    const c = { alt: les(0) };
    if (isNaN(c.alt)) return null;
    ["rr3", "hnw3", "hn3"].forEach((p, pi) => {
      const v = [1, 2, 3, 4].map(k => les(pi * 4 + k));
      c[p] = isNaN(v[2]) ? null : { snitt: v[0], T20: v[1], T100: v[2], T1000: v[3] };
    });
    return c;
  }
  // true: cellen har nedbørdata; false: ikke; null: rasteret ga ikke svar.
  async function harLanddata(nord, ost) {
    const R = await lastRaster();
    if (!R) return null;
    const c = rasterCelle(R, Math.ceil(ost / 1000) - 1, Math.ceil(nord / 1000) - 1);
    return !!(c && c.rr3);
  }

  let kommunerP = null;
  const kommuner = () => kommunerP || (kommunerP = V.lastKommuner().catch(e => { kommunerP = null; throw e; }));

  // ---------- tilstand
  const S = { p: null, aapnet: 1, henting: null, lagretOk: true, starter: false, iListe: null, kart: null, merke: null, celle: null };
  const nokkel = p => `${p.nord}|${p.ost}|${SKREDTYPER.filter(t => p.skredtyper.includes(t)).join(",")}`;

  function melding(tekst, feil = false) {
    const m = $("melding");
    m.textContent = tekst || ""; m.hidden = !tekst; m.className = feil ? "feil" : "";
  }

  function lagreNa() {
    if (!tall(S.p.nord) || !tall(S.p.ost)) return;          // prosjektfilen krever punkt; lagres når punktet er satt
    try {
      T.lagre(S.p);
      localStorage.setItem(AKTIV, S.p.id);
      if (S.iListe !== S.p.id) { S.iListe = S.p.id; visListe(); }   // nytt prosjekt: vis det i lista
      if (!S.lagretOk && $("melding").textContent === MELD_LAGRE) melding("");
      S.lagretOk = true;
    } catch (e) {
      S.lagretOk = false;
      melding(MELD_LAGRE, true);
    }
  }

  function endre(endringer) {
    let p = S.p;
    for (const [sti, v] of Object.entries(endringer)) p = T.oppdater(p, sti, v);
    S.p = p;
    lagreNa();
    vis();
  }

  // ---------- visning
  function fyllSkjema() {
    const p = S.p;
    $("prosjektnavn").value = p.navn || "";
    $("nord").value = tall(p.nord) ? p.nord : "";
    $("ost").value = tall(p.ost) ? p.ost : "";
    document.querySelectorAll("input[name=skredtype]").forEach(e => { e.checked = p.skredtyper.includes(e.value); });
    $("krav").value = p.krav ? `${p.krav.kilde}|${p.krav.klasse}` : "";
    $("punkt-melding").textContent = "";
  }

  function vis() {
    const p = S.p, f1 = T.starttrinnFerdig(p, 1), f2 = T.starttrinnFerdig(p, 2);
    const punkt = gyldigPunkt(p.nord, p.ost), endret = S.henting && S.henting.nokkel !== nokkel(p);
    $("ferdig-1").disabled = !f1 || S.starter;
    $("ferdig-1").textContent = endret ? "Hent data for de nye valgene" : "Gå videre til krav";
    $("ferdig-1-hjelp").textContent =
      !punkt && !p.skredtyper.length ? "Velg et punkt og minst én skredtype."
      : !punkt ? "Velg et punkt i kartet eller skriv inn koordinater."
      : !p.skredtyper.length ? "Velg minst én skredtype."
      : endret ? "Punktet eller skredtypene er endret etter at hentingen startet."
      : S.henting ? "Hentingen gjelder punktet og skredtypene over."
      : "Klimadata og varsler for de valgte skredtypene hentes i bakgrunnen når du går videre.";
    $("trinn-2").hidden = S.aapnet < 2;
    $("trinn-3").hidden = S.aapnet < 3;
    $("krav-t").textContent = p.krav ? `Scenarioets returperiode: T = ${fmt(p.krav.T)} år (${p.krav.kilde} ${p.krav.klasse}).` : "Velg krav for å se returperioden T.";
    $("ferdig-2").disabled = !f2;
    document.querySelectorAll("#trinnliste li").forEach(li => {
      const n = +li.dataset.trinn;
      li.classList.toggle("ferdig", S.aapnet > n && T.starttrinnFerdig(p, n));
      li.classList.toggle("aktiv", S.aapnet === n);
    });
    $("pm-lagre-fil").disabled = !tall(p.nord) || !tall(p.ost);
    $("pm-lagre-fil").title = $("pm-lagre-fil").disabled ? "Velg et punkt før prosjektet lagres som fil." : "";
    $("prosjekttittel").textContent = p.navn ? `Prosjekt: ${p.navn}` : "Klimagrunnlag for skredfarevurdering";
    const nk = $("norgeskart");
    if (punkt) { nk.href = `https://norgeskart.no/#!?project=norgeskart&layers=1002&zoom=12&lat=${p.nord}&lon=${p.ost}&markerLat=${p.nord}&markerLon=${p.ost}`; nk.textContent = "Vis punktet i Norgeskart"; }
    else { nk.href = "https://norgeskart.no/"; nk.textContent = "Finn koordinater i Norgeskart"; }
  }

  function visListe() {
    let liste = [];
    try { liste = T.listProsjekter(); } catch (e) {}
    liste.sort((a, b) => String(b.endret).localeCompare(String(a.endret)));
    const tid = s => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" }); };
    const sel = $("pm-liste");
    sel.innerHTML = "";
    sel.add(new Option(liste.length ? "Åpne lagret prosjekt …" : "Ingen lagrede prosjekter", ""));
    for (const q of liste) sel.add(new Option(`${q.navn || "Uten navn"} (${tid(q.endret)})${q.id === S.p.id ? " – åpent" : ""}`, q.id));
    sel.disabled = !liste.length;
  }

  // ---------- kart (Kartverket WMS i EPSG:25833, som den frittstående versjon 1)
  const KART = { x0: -80000, yt: 7960000, r0: 2000, w: 1200000, h: 1520000 };
  function lagKart() {
    const L = root.L;
    if (!L) return;
    const crs = L.extend({}, L.CRS.Simple, {
      code: "EPSG:25833",
      transformation: new L.Transformation(1 / KART.r0, -KART.x0 / KART.r0, -1 / KART.r0, KART.yt / KART.r0) });
    const grense = L.latLngBounds([KART.yt - KART.h, KART.x0], [KART.yt, KART.x0 + KART.w]);
    const kart = S.kart = L.map("kart", { crs, minZoom: 0, maxZoom: 12, maxBounds: grense.pad(0.05), zoomSnap: 1 });
    L.tileLayer.wms("https://wms.geonorge.no/skwms1/wms.topo", { layers: "topo", format: "image/png", version: "1.3.0", tileSize: 512, maxZoom: 12,
      bounds: grense, attribution: "© Kartverket" }).addTo(kart);
    kart.attributionControl.setPrefix(false);
    L.control.scale({ metric: true, imperial: false }).addTo(kart);
    kart.fitBounds(grense);
    kart.on("click", e => settPunkt(Math.round(e.latlng.lat), Math.round(e.latlng.lng), false));
    kart.on("mousemove", e => { $("musepos").textContent = `N ${Math.round(e.latlng.lat)}  Ø ${Math.round(e.latlng.lng)}`; });
    kart.on("mouseout", () => { $("musepos").textContent = ""; });
  }
  function visPunktIKart(sentrer) {
    const L = root.L, p = S.p;
    if (!S.kart) return;
    if (S.celle) { S.celle.remove(); S.celle = null; }
    if (S.merke) { S.merke.remove(); S.merke = null; }
    if (!gyldigPunkt(p.nord, p.ost)) return;
    const cx = (Math.ceil(p.ost / 1000) - 1) * 1000, cy = (Math.ceil(p.nord / 1000) - 1) * 1000, farge = "#c0392b";
    S.celle = L.rectangle([[cy, cx], [cy + 1000, cx + 1000]], { color: farge, weight: 2, fill: false, interactive: false }).addTo(S.kart);
    S.merke = L.circleMarker([p.nord, p.ost], { radius: 5, color: "#fff", weight: 2, fillColor: farge, fillOpacity: 1, interactive: false }).addTo(S.kart);
    if (sentrer) S.kart.setView([p.nord, p.ost], Math.max(S.kart.getZoom(), 6));
  }
  function settPunkt(n, o, sentrer) {
    $("nord").value = n; $("ost").value = o;
    $("punkt-melding").textContent = "";
    endre({ nord: n, ost: o });
    visPunktIKart(sentrer);
  }
  function lesPunktfelt() {
    const n = $("nord").value === "" ? NaN : Math.round(+$("nord").value), o = $("ost").value === "" ? NaN : Math.round(+$("ost").value);
    if (isNaN(n) || isNaN(o)) return;
    if (!gyldigPunkt(n, o)) {
      $("punkt-melding").textContent = "Koordinatene ligger utenfor Norge. Oppgi nord og øst i UTM33, f.eks. N 6870000 Ø 262000.";
      return;
    }
    settPunkt(n, o, true);
  }

  // ---------- henting i bakgrunnen
  function startHenting() {
    const p = S.p;
    const H = S.henting = {
      nokkel: nokkel(p), nord: p.nord, ost: p.ost, skredtyper: p.skredtyper.slice(),
      met: null, metFeil: null, metFerdig: false, pst: 0, tekst: "",
      varsler: null, varslerFerdig: false,
      trengerVarsler: p.skredtyper.some(t => t !== "stein"),
    };
    hentKlima(H); hentAlleVarsler(H);
    visHenting();
    return H;
  }
  const meldData = H => document.dispatchEvent(new CustomEvent("avk2-data", { detail: H }));

  async function hentKlima(H) {
    H.metFeil = null; H.metFerdig = false; H.pst = 0; H.tekst = "";
    try {
      H.met = await Met.hentMet({ nord: H.nord, ost: H.ost, variabler: Met.variablerFor(H.skredtyper),
        fremdrift: (pst, tekst) => { H.pst = pst; H.tekst = tekst; if (H === S.henting) visHenting(); } });
    } catch (e) { H.metFeil = e; }
    H.metFerdig = true;
    if (H !== S.henting) return;
    if (H.metFeil instanceof Met.UtenforData) $("punkt-melding").textContent = MELD_UTENFOR;
    visHenting(); meldData(H);
  }

  async function hentAlleVarsler(H) {
    H.varslerFerdig = false;
    if (!H.trengerVarsler) { H.varsler = { feil: {} }; H.varslerFerdig = true; return; }
    try {
      const kommunenr = V.finnKommunenr(H.nord, H.ost, await kommuner());
      H.varsler = await V.hentVarsler({ kommunenr, lonlat: V.utm33TilLonLat(H.ost, H.nord), skredtyper: H.skredtyper });
    } catch (e) { H.varsler = { feil: { alle: (e && e.message) || String(e) } }; }
    H.varslerFerdig = true;
    if (H !== S.henting) return;
    visHenting(); meldData(H);
  }

  function visHenting() {
    const H = S.henting, boks = $("henting");
    boks.hidden = !H;
    if (!H) return;
    const utenfor = H.metFeil instanceof Met.UtenforData;
    const metOk = H.metFerdig && !H.metFeil;
    const pst = metOk ? 100 : H.pst;
    $("henting-pst").textContent = utenfor ? "–" : `${pst} %`;
    const tid = /(ca\. \d+ min igjen|under 1 min igjen)/.exec(H.tekst);
    $("henting-tid").textContent = !H.metFerdig && tid ? tid[1] : metOk ? "Klimadata er hentet" : "";
    $("henting-bar").value = pst;
    $("henting-bar").hidden = H.metFerdig && !metOk;

    const met = $("henting-met");
    met.className = H.metFeil ? "feil" : "";
    met.textContent = !H.metFerdig ? (H.tekst || "Henter klimadata fra MET …")
      : utenfor ? MELD_UTENFOR
      : H.metFeil ? "Kunne ikke hente klimadata fra MET. Prøv igjen. Det som er hentet, er lagret i nettleseren."
      : "Klimadata fra MET (seNorge) er hentet.";

    const v = $("henting-varsler"), feil = H.varslerFerdig ? Object.keys((H.varsler && H.varsler.feil) || {}) : [];
    const kilder = H.skredtyper.some(t => t === "jord" || t === "sorpe") ? "NVE og MET" : "NVE";
    v.hidden = !H.trengerVarsler;
    v.className = feil.length ? "feil" : "";
    v.textContent = !H.varslerFerdig ? `Henter varsler fra ${kilder} … (kan ta flere minutter)`
      : feil.length ? feil.map(k => `Kunne ikke hente ${KILDENAVN[k] || "varsler"}. Prøv igjen.`).join(" ")
      : `Varsler fra ${kilder} er hentet.`;

    const ferdig = metOk && H.varslerFerdig && !feil.length;
    $("henting-ferdig").hidden = !ferdig;
    $("henting-igjen").hidden = !(H.metFerdig && H.varslerFerdig) || utenfor || ferdig;
    boks.classList.toggle("ferdig", ferdig);
    boks.classList.toggle("feil", !!H.metFeil || feil.length > 0);
  }

  function provIgjen() {
    const H = S.henting;
    if (!H) return;
    if (H.metFeil && !(H.metFeil instanceof Met.UtenforData)) hentKlima(H);
    if (H.varsler && Object.keys(H.varsler.feil || {}).length) hentAlleVarsler(H);
    visHenting();
  }

  // Sjekker landsrasteret før hentingen starter. Gir false (og melding) for punkt uten data.
  async function startHentingHvisLand() {
    const p = S.p, land = await harLanddata(p.nord, p.ost);
    if (p.id !== S.p.id || nokkel(p) !== nokkel(S.p)) return false;   // endret mens rasteret ble lest
    if (land === false) {
      S.henting = null; visHenting();
      $("punkt-melding").textContent = MELD_UTENFOR;
      return false;
    }
    startHenting();
    return true;
  }

  async function ferdig1() {
    if (!T.starttrinnFerdig(S.p, 1) || S.starter) return;
    $("punkt-melding").textContent = "";
    if (!S.henting || S.henting.nokkel !== nokkel(S.p)) {
      S.starter = true; vis();
      let ok;
      try { ok = await startHentingHvisLand(); } finally { S.starter = false; }
      if (!ok) { vis(); return; }
    }
    S.aapnet = Math.max(S.aapnet, 2);
    vis();
    $("trinn-2").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function ferdig2() {
    if (!T.starttrinnFerdig(S.p, 2)) return;
    S.aapnet = Math.max(S.aapnet, 3);
    vis();
    $("trinn-3").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- prosjekt: åpne, nytt, fil
  function aapne(p) {
    S.p = p;
    S.henting = null; visHenting();
    S.aapnet = T.starttrinnFerdig(p, 1) && T.starttrinnFerdig(p, 2) ? 3 : 1;
    fyllSkjema(); vis(); visPunktIKart(true); visListe();
    if (S.aapnet >= 2) startHentingHvisLand();
  }

  function nyttProsjekt() {
    if (!S.lagretOk && !root.confirm("Prosjektet er ikke lagret i nettleseren. Vil du starte et nytt prosjekt likevel? Lagre det som fil først hvis du vil beholde det.")) return;
    try { localStorage.setItem(AKTIV, ""); } catch (e) {}
    S.lagretOk = true;
    melding("");
    aapne(T.nyttProsjekt({}));
  }

  function lagreFil() {
    const navn = (S.p.navn || "prosjekt").trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "prosjekt";
    const url = URL.createObjectURL(new Blob([T.tilJson(S.p)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = `klimaanalyse-${navn}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    melding(`Prosjektet er lagret som filen ${a.download}.`);
  }

  async function aapneFil(fil) {
    let q;
    try { q = T.fraJson(await fil.text()); }
    catch (e) { melding(e.message, true); return; }
    let lokal = null;
    try { lokal = T.hentProsjekt(q.id); } catch (e) {}
    if (lokal) {
      const da = new Date(lokal.endret), tid = isNaN(da) ? "" : `, sist endret ${da.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })}`;
      const sporsmal = `Prosjektet «${lokal.navn || "Uten navn"}»${tid} finnes allerede i denne nettleseren. Vil du erstatte det med prosjektet fra filen?`;
      if (!root.confirm(sporsmal)) { melding("Prosjektfilen ble ikke åpnet. Prosjektet i nettleseren er uendret."); return; }
    }
    melding(`Prosjektet «${q.navn || "Uten navn"}» er åpnet fra fil.`);
    aapne(q);
    S.iListe = null;
    lagreNa();
  }

  // ---------- oppstart
  function fyllKrav() {
    const sel = $("krav");
    let gr = "", h = '<option value="">Velg krav …</option>';
    for (const k of K.KRAV) {
      if (k.kilde !== gr) h += (gr ? "</optgroup>" : "") + `<optgroup label="${k.kilde}">`;
      gr = k.kilde;
      h += `<option value="${k.kilde}|${k.klasse}">${k.kilde} ${k.klasse} (1/${fmt(k.T)})</option>`;
    }
    sel.innerHTML = h + "</optgroup>";
  }

  function init() {
    fyllKrav();
    lagKart();
    $("prosjektnavn").addEventListener("input", e => endre({ navn: e.target.value }));
    ["nord", "ost"].forEach(id => $(id).addEventListener("change", lesPunktfelt));
    document.querySelectorAll("input[name=skredtype]").forEach(e => e.addEventListener("change", () => {
      const valgt = new Set([...document.querySelectorAll("input[name=skredtype]:checked")].map(x => x.value));
      endre({ skredtyper: SKREDTYPER.filter(t => valgt.has(t)) });
    }));
    $("krav").addEventListener("change", e => {
      const k = K.KRAV.find(x => `${x.kilde}|${x.klasse}` === e.target.value);
      endre({ krav: k ? { kilde: k.kilde, klasse: k.klasse, T: k.T } : null });
    });
    $("ferdig-1").addEventListener("click", ferdig1);
    $("ferdig-2").addEventListener("click", ferdig2);
    $("henting-igjen").addEventListener("click", provIgjen);
    $("pm-nytt").addEventListener("click", nyttProsjekt);
    $("pm-liste").addEventListener("change", e => {
      const id = e.target.value; e.target.value = "";
      if (!id || id === S.p.id) return;
      const q = T.hentProsjekt(id);
      if (q) { melding(""); aapne(q); } else melding("Prosjektet kunne ikke leses fra nettleseren.", true);
    });
    $("pm-lagre-fil").addEventListener("click", lagreFil);
    $("pm-apne-fil").addEventListener("click", () => $("pm-fil").click());
    $("pm-fil").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) aapneFil(f); });

    let p = null;
    try { const id = localStorage.getItem(AKTIV); if (id) p = T.hentProsjekt(id); } catch (e) {}
    aapne(p || T.nyttProsjekt({}));
    lastRaster();                                    // pakkes ut i bakgrunnen; trengs ved «Gå videre»
  }

  const api = { init, lastRaster, rasterCelle, harLanddata,
    prosjekt: () => S.p, henting: () => S.henting, kart: () => S.kart };
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", init);
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKApp = api;
})(typeof self !== "undefined" ? self : this);
