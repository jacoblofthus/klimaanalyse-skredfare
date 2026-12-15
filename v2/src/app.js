/* Grensesnittet: prosjektmeny, starttrinn 1 (prosjekt, punkt, skredtyper), 2 (sikkerhetskrav) og 3 (løsneområde),
   og datahenting i bakgrunnen med fremdrift. Kart, landsraster og spennlinje som i versjon 1. */
(function (root) {
  "use strict";
  const T = root.AVKTilstand, Met = root.AVKDataMet, V = root.AVKVarsler, K = root.AVKlima, Tem = root.AVKTemaer, A = root.AVKAnalyse, Kort = root.AVKKort;
  const SKREDTYPER = ["sno", "sorpe", "jord", "stein"];
  const AKTIV = "avk2-aktiv";
  const MELD_LAGRE = "Kunne ikke lagre prosjektet i nettleseren. Lagre det som fil.";
  const MELD_UTENFOR = "Punktet ligger utenfor seNorge-dataene (sjø eller utenfor Norge). Velg et punkt på land.";
  const KILDENAVN = { jord: "varsler fra NVE (jordskred)", sno: "varsler fra NVE (snøskred)", met: "farevarsler fra MET", alle: "varsler" };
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
  const S = { p: null, aapnet: 1, henting: null, lagretOk: true, starter: false, iListe: null, kart: null, merke: null, celle: null,
    R: null, kart3: null, lag3: null, sig3: "", sigTab: "", rpar: "", spennVist: false };
  const nokkel = p => `${p.nord}|${p.ost}|${SKREDTYPER.filter(t => p.skredtyper.includes(t)).join(",")}`;

  function melding(tekst, feil = false) {
    const m = $("melding");
    m.textContent = tekst || ""; m.hidden = !tekst; m.className = feil ? "feil" : "";
  }

  // Tastetrykk lagres samlet etter 500 ms (endre med utsett); lagreNa og flushLagring skriver det som venter.
  let lagreTimer = null;
  const flushLagring = () => { if (lagreTimer) lagreNa(); };
  function lagreNa() {
    if (lagreTimer) { clearTimeout(lagreTimer); lagreTimer = null; }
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

  function endre(endringer, utsett = false) {
    let p = S.p;
    for (const [sti, v] of Object.entries(endringer)) p = T.oppdater(p, sti, v);
    S.p = p;
    if (utsett) { clearTimeout(lagreTimer); lagreTimer = setTimeout(lagreNa, 500); }
    else lagreNa();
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
    const l = p.losne, f = l.felt || {};
    $("h-fra").value = tall(l.hFra) ? l.hFra : "";
    $("h-til").value = tall(l.hTil) ? l.hTil : "";
    document.querySelectorAll("input[name=spenn]").forEach(e => { e.checked = e.value === l.forventningSpenn; });
    $("celle-begrunnelse").value = l.begrunnelse || "";
    $("felt-areal").value = tall(f.arealKm2) ? String(f.arealKm2).replace(".", ",") : "";
    $("felt-helning").value = tall(f.helningGrader) ? String(f.helningGrader).replace(".", ",") : "";
    document.querySelectorAll("input[name=varighet]").forEach(e => { e.checked = e.value === f.varighet; });
    $("felt-begrunnelse").value = f.begrunnelse || "";
    $("felt-melding").textContent = "";
  }

  function vis() {
    const p = S.p, f1 = T.starttrinnFerdig(p, 1), f2 = T.starttrinnFerdig(p, 2);
    const punkt = gyldigPunkt(p.nord, p.ost), endret = utdatert(p);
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
    if (!$("trinn-3").hidden && !S.kart3) lagKart3();
    $("krav-t").textContent = p.krav ? `Scenarioets returperiode: T = ${fmt(p.krav.T)} år (${p.krav.kilde} ${p.krav.klasse}).` : "Velg krav for å se returperioden T.";
    $("ferdig-2").disabled = !f2;
    document.querySelectorAll("#trinnliste li").forEach(li => {
      const n = +li.dataset.trinn;
      li.classList.toggle("ferdig", S.aapnet > n && T.starttrinnFerdig(p, n));
      li.classList.toggle("aktiv", S.aapnet === n);
    });
    $("prosjekttittel").textContent = p.navn ? `Prosjekt: ${p.navn}` : "Klimagrunnlag for skredfarevurdering";
    const nk = $("norgeskart");
    if (punkt) { nk.href = `https://norgeskart.no/#!?project=norgeskart&layers=1002&zoom=12&lat=${p.nord}&lon=${p.ost}&markerLat=${p.nord}&markerLon=${p.ost}`; nk.textContent = "Vis punktet i Norgeskart"; }
    else { nk.href = "https://norgeskart.no/"; nk.textContent = "Finn koordinater i Norgeskart"; }
    visTrinn3();
    if (Kort) Kort.vis();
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
  function lagLeaflet(id) {
    const L = root.L;
    const crs = L.extend({}, L.CRS.Simple, {
      code: "EPSG:25833",
      transformation: new L.Transformation(1 / KART.r0, -KART.x0 / KART.r0, -1 / KART.r0, KART.yt / KART.r0) });
    const grense = L.latLngBounds([KART.yt - KART.h, KART.x0], [KART.yt, KART.x0 + KART.w]);
    const kart = L.map(id, { crs, minZoom: 0, maxZoom: 12, maxBounds: grense.pad(0.05), zoomSnap: 1 });
    L.tileLayer.wms("https://wms.geonorge.no/skwms1/wms.topo", { layers: "topo", format: "image/png", version: "1.3.0", tileSize: 512, maxZoom: 12,
      bounds: grense, attribution: "© Kartverket" }).addTo(kart);
    kart.attributionControl.setPrefix(false);
    L.control.scale({ metric: true, imperial: false }).addTo(kart);
    kart.fitBounds(grense);
    return kart;
  }
  function lagKart() {
    if (!root.L) return;
    const kart = S.kart = lagLeaflet("kart");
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
    const p = S.p, nyCelle = !tall(p.nord) || !tall(p.ost) || celleAv(p.nord, p.ost).join() !== celleAv(n, o).join();
    const e = { nord: n, ost: o };
    if (nyCelle && (p.losne.celler.length || p.losne.forventningSpenn)) {
      // cellevalg og forventning om spennet gjelder cellene rundt det forrige punktet
      Object.assign(e, { "losne.celler": [], "losne.forventningSpenn": null });
      S.spennVist = false;
      document.querySelectorAll("input[name=spenn]").forEach(x => { x.checked = false; });
    }
    endre(e);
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

  // Varsler fra mellomlageret, ellers kilde for kilde: hver kilde flettes inn og meldes når den er hentet,
  // så et tema som bare trenger én kilde (terskel: MET), ikke venter på de andre. Samlet resultat lagres uten feil.
  async function hentAlleVarsler(H) {
    H.varslerFerdig = false;
    H.kilderFerdig = new Set();
    if (!H.trengerVarsler) { H.varsler = { feil: {} }; H.varslerFerdig = true; return; }
    try {
      H.kommunenr = V.finnKommunenr(H.nord, H.ost, await kommuner());
      const opt = { kommunenr: H.kommunenr, lonlat: V.utm33TilLonLat(H.ost, H.nord), skredtyper: H.skredtyper }, kilder = V.kilderFor(H.skredtyper);
      const lagret = await V.hentFraLager(opt);
      if (lagret) { H.varsler = lagret; kilder.forEach(k => H.kilderFerdig.add(k)); }
      else {
        H.varsler = { feil: {} };
        await Promise.all(kilder.map(async k => {
          let r;
          try { r = await V.hentVarsler(Object.assign({ kilder: [k] }, opt)); } catch (e) { r = { feil: { [k]: (e && e.message) || String(e) } }; }
          H.varsler = Object.assign({}, H.varsler, r, { feil: Object.assign({}, H.varsler.feil, r.feil) });
          H.kilderFerdig.add(k);
          if (H === S.henting) { visHenting(); meldData(H); }
        }));
        V.lagreVarsler(opt, H.varsler);
      }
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

    const v = $("henting-varsler"), henter = H.henter ? [...H.henter] : [];
    const feil = H.varslerFerdig ? Object.keys((H.varsler && H.varsler.feil) || {}).filter(k => !henter.includes(k)) : [];
    const kilder = H.skredtyper.some(t => t === "jord" || t === "sorpe") ? "NVE og MET" : "NVE";
    v.hidden = !H.trengerVarsler;
    v.className = feil.length ? "feil" : "";
    v.textContent = !H.varslerFerdig ? `Henter varsler fra ${kilder} … (kan ta flere minutter)`
      : [...henter.map(k => `Henter ${KILDENAVN[k] || "varsler"} på nytt …`), ...feil.map(k => `Kunne ikke hente ${KILDENAVN[k] || "varsler"}. Prøv igjen.`)].join(" ")
        || `Varsler fra ${kilder} er hentet.`;

    const ferdig = metOk && H.varslerFerdig && !feil.length && !henter.length;
    $("henting-ferdig").hidden = !ferdig;
    $("henting-igjen").hidden = !(H.metFerdig && H.varslerFerdig) || utenfor || ferdig || henter.length > 0;
    boks.classList.toggle("ferdig", ferdig);
    boks.classList.toggle("feil", !!H.metFeil || feil.length > 0);
    if (Kort) Kort.vis();
  }

  function provIgjen() {
    const H = S.henting;
    if (!H) return;
    if (H.metFeil && !(H.metFeil instanceof Met.UtenforData)) hentKlima(H);
    const feil = Object.keys((H.varsler && H.varsler.feil) || {});
    if (feil.includes("alle") || (feil.length && !H.kommunenr)) hentAlleVarsler(H);
    else feil.forEach(k => hentVarselKilde(H, k));
    visHenting();
  }

  // Nytt forsøk for én varselkilde (jord, met eller sno), uten å hente de andre på nytt (Review 3).
  // Resultatet flettes inn i det som er hentet, og det samlede resultatet mellomlagres når ingen kilde har feil.
  async function hentVarselKilde(H, kilde) {
    if (!H.henter) H.henter = new Set();
    if (H.henter.has(kilde)) return;
    H.henter.add(kilde);
    if (H === S.henting) { visHenting(); meldData(H); }
    let r;
    const lonlat = V.utm33TilLonLat(H.ost, H.nord);
    try { r = await V.hentVarsler({ kommunenr: H.kommunenr, lonlat, skredtyper: H.skredtyper, kilder: [kilde] }); }
    catch (e) { r = { feil: { [kilde]: (e && e.message) || String(e) } }; }
    const feil = Object.assign({}, H.varsler.feil);
    delete feil[kilde];
    H.varsler = Object.assign({}, H.varsler, r, { feil: Object.assign(feil, r.feil) });
    H.henter.delete(kilde);
    if (!Object.keys(H.varsler.feil).length) V.lagreVarsler({ kommunenr: H.kommunenr, lonlat, skredtyper: H.skredtyper }, H.varsler);
    if (H !== S.henting) return;
    visHenting(); meldData(H);
  }
  // Knappen «Prøv igjen» i et temakort: kilde er klima (MET-data), alle (hele varselhentingen) eller én varselkilde.
  function provIgjenKilde(kilde) {
    const H = S.henting;
    if (!H) return;
    if (kilde === "klima") { if (H.metFeil && !(H.metFeil instanceof Met.UtenforData)) hentKlima(H); }
    else if (kilde === "alle" || !H.kommunenr) hentAlleVarsler(H);
    else if (H.varsler && H.varsler.feil && H.varsler.feil[kilde]) hentVarselKilde(H, kilde);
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

  // Knappen «Hent data for de nye valgene» i temakortene: ny henting for punktet og skredtypene som er valgt nå.
  async function hentNyeValg() {
    if (!T.starttrinnFerdig(S.p, 1) || S.starter || !utdatert()) return;
    $("punkt-melding").textContent = "";
    S.starter = true; vis();
    try { await startHentingHvisLand(); } finally { S.starter = false; }
    vis();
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

  // ---------- starttrinn 3: løsneområde
  // Forventning om spennet først, så spenntabell og raster, så cellevalg i kartet. Celler lagres som {i, j} = (ci, cj).
  const VINDU = 3;                                                  // 7 × 7 km rundt punktets celle, som MET-hentingen
  // Ruling 16: cellevalget er begrenset til vinduet som MET-hentingen dekker.
  const CELLEGRENSE = `Celler kan velges innenfor ${VINDU} km fra punktet (${2 * VINDU + 1} × ${2 * VINDU + 1} celler). Flytt punktet hvis løsneområdet ligger lenger unna.`;
  const celleAv = (nord, ost) => [Math.ceil(ost / 1000) - 1, Math.ceil(nord / 1000) - 1];
  const SKALA = ["#f7fbff", "#deebf7", "#c6dbef", "#9ecae1", "#6baed6", "#4292c6", "#2171b5", "#08519c", "#08306b"];
  const fargeAv = t => { const k = Math.max(0, Math.min(1, t)) * (SKALA.length - 1), i = Math.floor(k), f = k - i;
    if (i >= SKALA.length - 1) return SKALA[SKALA.length - 1];
    const a = SKALA[i], b = SKALA[i + 1], h = (c, o) => parseInt(c.slice(o, o + 2), 16);
    return "#" + [1, 3, 5].map(o => Math.round(h(a, o) + f * (h(b, o) - h(a, o))).toString(16).padStart(2, "0")).join(""); };
  const VALGT_FARGE = "#e69500";
  const FORV_TEKST = { hoyt: "høyt i spennet", midt: "midt i spennet", lavt: "lavt i spennet" };
  const RPAR = {
    hn3: { navn: "3-døgns nysnø (nysnødybde)", enhet: "cm", d: 1 },
    rr3: { navn: "3-døgns nedbør", enhet: "mm", d: 1 },
    doegnnedbor: { navn: "Døgnnedbør", enhet: "mm", d: 1 },
    alt: { navn: "Terrenghøyde", enhet: "moh.", d: 0 },
  };
  // NVE ekstern rapport 11/2021, kap. 7, tabell 4 (rapportside 39): «Typiske varigheter av kritiske nedbørhendelser og
  // tidspunkt for skredhendelsene». Ordlyd som i kilden; bare bindestrek i tallområder er satt som tankestrek.
  const NVE11_TABELL4 = [
    ["Agderkysten", "6–24 timer", "Alle"], ["Indre Agder", "6–24 timer", "Sommer-høst"],
    ["Kyst og sentralområder Østlandet", "1–6 timer", "Vår-sommer"], ["Indre Østlandet", "3–24 timer", "Vår"],
    ["Jotunheimen", "Få hendelser", "Vår-sommer"], ["Vestlandet", "6–24 timer", "Sommer-høst-vinter"],
    ["Trøndelagskysten", "6–24 timer", "Alle"], ["Indre Trøndelag", "6–24 timer", "Alle"],
    ["Nordland, Ofoten, Lofoten", "6–24 timer", "Vinter-vår-sommer"], ["Troms", "3–24 timer", "Vår-sommer"],
    ["Vest-Finnmark", "6–24 timer", "Vår-sommer"], ["Finnmarksvidda og Øst-Finnmark", "NA", "Vår"],
  ];
  const lesDesimal = v => { const t = String(v).trim().replace(/\s/g, "").replace(",", "."); if (!t) return null; const x = Number(t); return isFinite(x) ? x : null; };
  const tegnFortegn = n => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0";
  const posTekst = (di, dj) => `Ø ${tegnFortegn(di)} km, N ${tegnFortegn(dj)} km`;
  const kravT = p => p.krav && tall(p.krav.T) ? p.krav.T : 100;

  // Døgnnedbør for returperiode T i hver hentet MET-celle (analyse.js, samme beregning som temaet). Mellomlagres per MET-resultat og T.
  const DOEGN = new WeakMap();
  function doegnnedborT(met, T) {
    let m = DOEGN.get(met);
    if (!m) DOEGN.set(met, m = new Map());
    if (!m.has(T)) m.set(T, A.doegnnedborT(met, T));
    return m.get(T);
  }
  // Hentingen gjelder et annet punkt eller andre skredtyper enn prosjektet (p) har nå.
  const utdatert = (p = S.p) => !!S.henting && S.henting.nokkel !== nokkel(p);
  // MET-data bare når de er hentet for punktet og skredtypene prosjektet har nå (ellers stille hull i temaene).
  function metKlar() {
    const H = S.henting;
    return H && H.metFerdig && !H.metFeil && H.met && !utdatert() ? H.met : null;
  }
  // Rastervalg ut fra skredtyper: nysnø for snøskred, nedbør for sørpe, jord og stein, døgnnedbør når temaet er aktivt.
  function rasterValg(p) {
    const har = t => p.skredtyper.includes(t), v = [];
    if (har("sno")) v.push("hn3");
    if (har("sorpe") || har("jord") || har("stein") || !v.length) v.push("rr3");
    if (Tem && T.aktiveTemaer(p, Tem.REGISTER).includes("doegnnedbor")) v.push("doegnnedbor");
    v.push("alt");
    return v;
  }

  // Cellene i vinduet med verdi for valgt parameter og T: [{di, dj, i, j, alt, v}]
  function vinduCeller(par, Tn, p = S.p) {
    const R = S.R;
    if (!R || !gyldigPunkt(p.nord, p.ost)) return [];
    const [ci, cj] = celleAv(p.nord, p.ost), met = par === "doegnnedbor" ? metKlar() : null;
    const dn = met ? doegnnedborT(met, Tn) : null, ut = [];
    for (let dj = VINDU; dj >= -VINDU; dj--) for (let di = -VINDU; di <= VINDU; di++) {
      const c = rasterCelle(R, ci + di, cj + dj);
      if (!c) continue;
      const v = par === "alt" ? c.alt : par === "doegnnedbor" ? (dn && dn.verdier.has(`${di},${dj}`) ? dn.verdier.get(`${di},${dj}`) : NaN) : A.celleT(c[par], Tn);
      ut.push({ di, dj, i: ci + di, j: cj + dj, alt: c.alt, v });
    }
    return ut;
  }
  const valgteIVindu = (celler, p = S.p) => {
    const sett = new Set(p.losne.celler.map(c => `${c.i},${c.j}`));
    return celler.filter(c => sett.has(`${c.i},${c.j}`));
  };

  function lagKart3() {
    if (!root.L) return;
    const kart = S.kart3 = lagLeaflet("kart-3");
    kart.on("click", e => klikkCelle(e.latlng));
    kart.on("mousemove", e => visMusCelle(e.latlng));
    kart.on("mouseout", () => { $("musepos-3").textContent = ""; });
  }
  function cellePaa(latlng) {
    const p = S.p;
    if (!gyldigPunkt(p.nord, p.ost)) return null;
    const [ci, cj] = celleAv(p.nord, p.ost), i = Math.ceil(latlng.lng / 1000) - 1, j = Math.ceil(latlng.lat / 1000) - 1;
    return { i, j, di: i - ci, dj: j - cj };
  }
  function kart3Melding(t) { $("kart3-melding").textContent = t || ""; $("kart3-melding").hidden = !t; }
  function klikkCelle(latlng) {
    const c = cellePaa(latlng);
    if (!c) return;
    if (!S.spennVist) { kart3Melding("Svar på spørsmålet om spennet og trykk «Vis spennet» før du velger celler."); return; }
    if (Math.abs(c.di) > VINDU || Math.abs(c.dj) > VINDU) { kart3Melding(CELLEGRENSE); return; }
    if (!S.R || !rasterCelle(S.R, c.i, c.j)) { kart3Melding("Cellen har ikke data (sjø eller utenfor Norge)."); return; }
    kart3Melding("");
    const liste = S.p.losne.celler, k = liste.findIndex(x => x.i === c.i && x.j === c.j);
    endre({ "losne.celler": k >= 0 ? liste.filter((_, n) => n !== k) : [...liste, { i: c.i, j: c.j }] });
  }
  function visMusCelle(latlng) {
    const c = cellePaa(latlng);
    if (!c || Math.abs(c.di) > VINDU || Math.abs(c.dj) > VINDU) { $("musepos-3").textContent = ""; return; }
    const par = S.rpar, Tn = kravT(S.p), x = vinduCeller(par, Tn).find(z => z.di === c.di && z.dj === c.dj), P = RPAR[par];
    if (!x) { $("musepos-3").textContent = `Celle ${posTekst(c.di, c.dj)}: ingen data`; return; }
    const verdi = S.spennVist && par !== "alt" && tall(x.v) ? `: ${fmt(x.v, P.d)} ${P.enhet}` : "";
    $("musepos-3").textContent = `Celle ${posTekst(c.di, c.dj)}${verdi}, ${fmt(x.alt)} moh.`;
  }

  function tegnKart3(par, Tn, celler) {
    const L = root.L, kart = S.kart3, p = S.p;
    if (!kart) return;
    const vlg = valgteIVindu(celler), sig = [p.nord, p.ost, par, Tn, S.spennVist, vlg.map(c => c.i + "," + c.j).join(";"), celler.length, celler.filter(c => tall(c.v)).length].join("|");
    if (sig === S.sig3) return;
    const nyttPunkt = S.sig3.split("|").slice(0, 2).join("|") !== `${p.nord}|${p.ost}`;
    S.sig3 = sig;
    if (S.lag3) { S.lag3.remove(); S.lag3 = null; }
    if (!gyldigPunkt(p.nord, p.ost)) return;
    const [ci, cj] = celleAv(p.nord, p.ost), rute = (i, j, o) => L.rectangle([[j * 1000, i * 1000], [j * 1000 + 1000, i * 1000 + 1000]], Object.assign({ interactive: false }, o));
    const vis = S.spennVist, med = celler.filter(c => tall(c.v)), lo = Math.min(...med.map(c => c.v)), hi = Math.max(...med.map(c => c.v));
    const lag = [];
    for (const c of celler) {
      const farge = vis && tall(c.v) ? fargeAv((c.v - lo) / (hi - lo || 1)) : null;
      lag.push(rute(c.i, c.j, { color: "#5a6873", weight: 0.5, opacity: 0.6, fill: !!farge, fillColor: farge || "#fff", fillOpacity: 0.7 }));
    }
    lag.push(rute(ci, cj, { color: "#c0392b", weight: 2, fill: false }));
    for (const c of vlg) lag.push(rute(c.i, c.j, { color: VALGT_FARGE, weight: 4, fill: false }));
    S.lag3 = L.layerGroup(lag).addTo(kart);
    const P = RPAR[par], leg = $("legende-3");
    leg.hidden = !(vis && med.length);
    leg.innerHTML = leg.hidden ? "" : `<span>${fmt(lo, P.d)}</span><span class="skala" style="background:linear-gradient(90deg,${SKALA.join(",")})"></span><span>${fmt(hi, P.d)} ${P.enhet}</span>`;
    if (nyttPunkt) {
      kart.invalidateSize();
      kart.fitBounds([[(cj - VINDU) * 1000, (ci - VINDU) * 1000], [(cj + VINDU + 1) * 1000, (ci + VINDU + 1) * 1000]], { padding: [16, 16] });
    }
  }

  // Spennet for 3 × 3, 5 × 5 og 7 × 7 km rundt punktets celle: [{n, antall, snitt, min, maks, hMin, hMaks, valgte}]
  function spennUtsnitt(med, vlg) {
    return [1, 2, VINDU].map(k => {
      const inn = c => Math.abs(c.di) <= k && Math.abs(c.dj) <= k, u = med.filter(inn), xs = u.map(c => c.v), h = u.map(c => c.alt);
      return { n: 2 * k + 1, antall: u.length, snitt: xs.reduce((a, b) => a + b, 0) / xs.length, min: Math.min(...xs), maks: Math.max(...xs),
        hMin: Math.min(...h), hMaks: Math.max(...h), valgte: vlg.filter(inn) };
    });
  }
  // Faktasetninger under spenntabellen (uten brukerens svar): {punkt, valgte: [], metode}
  function spennFakta(par, Tn, med, vlg, p) {
    const P = RPAR[par], d = P.d, N = 2 * VINDU + 1, pkt = med.find(c => c.di === 0 && c.dj === 0);
    let punkt = null;
    if (pkt) {
      const lavere = med.filter(c => c !== pkt && c.v < pkt.v).length;
      punkt = `Punktets celle: ${fmt(pkt.v, d)} ${P.enhet}${par === "alt" ? "" : ` i ${fmt(pkt.alt)} moh.`} Verdien er høyere enn i ${lavere} av ${med.length - 1} andre celler i ${N} × ${N} km.`;
    }
    const valgte = vlg.map(c => `Valgt celle ${posTekst(c.di, c.dj)}: ${fmt(c.v, d)} ${P.enhet}${par === "alt" ? "" : `, ${fmt(c.alt)} moh.`}`);
    if (vlg.length > 1) valgte.push(`Snitt av de ${vlg.length} valgte cellene: ${fmt(vlg.reduce((s, c) => s + c.v, 0) / vlg.length, d)} ${P.enhet}.`);
    const I = S.R && S.R.indeks, vn = y => `${y - 1}/${String(y).slice(2)}`;
    let metode;
    if (par === "alt") metode = "Terrenghøyden er cellens høyde i landsrasteret (seNorge, 1 × 1 km).";
    else if (par === "doegnnedbor") {
      const dn = doegnnedborT(metKlar(), Tn), per = dn.periode ? `${dn.periode[0]}–${dn.periode[1]}` : "–";
      metode = `Verdiene er Gumbel-verdier for T = ${fmt(Tn)} år per celle, tilpasset årsmaksimum av døgnnedbør (rr) per kalenderår ${per} i seNorge_2018 (MET, hentet fra thredds.met.no).`;
    } else metode = `Verdiene er Gumbel-verdier for T = ${fmt(Tn)} år per celle, fra årsmaksimum per vinterår (september–august)${I && I.aar ? ` ${vn(I.aar[0])}–${vn(I.aar[1])}` : ""} i seNorge-data (landsraster forhåndsberegnet i versjon 1). T-verdien er regnet fra 100- og 1000-årsverdien i rasteret med Gumbel-fordelingen.`;
    if (!p.krav) metode += " Sikkerhetskrav er ikke valgt, og tabellen viser T = 100 år.";
    return { punkt, valgte, metode: metode + " Utsnittene er sentrert i punktets celle." };
  }
  const spennTittel = (par, Tn) => { const P = RPAR[par]; return par === "alt" ? `${P.navn} (${P.enhet})` : `${P.navn}, T = ${fmt(Tn)} år (${P.enhet})`; };

  // Spenntabell for 3 × 3, 5 × 5 og 7 × 7 km, spennlinje for 7 × 7 km og faktasetninger. Bare tall og metode.
  function spennHtml(par, Tn, celler) {
    const P = RPAR[par], d = P.d, med = celler.filter(c => tall(c.v)), p = S.p, vlg = valgteIVindu(med);
    const tittel = spennTittel(par, Tn);
    if (med.length < 2) return `<h3>${tittel}</h3><p>${par === "doegnnedbor" ? "Verdiene kommer når klimadata er hentet." : "Ingen celler med data rundt punktet."}</p>`;
    const rader = spennUtsnitt(med, vlg).map(u => `<tr data-vindu="${u.n}"><td>${u.n} × ${u.n} km</td><td>${u.antall}</td><td>${fmt(u.snitt, d)}</td><td>${fmt(u.min, d)}</td><td>${fmt(u.maks, d)}</td>`
        + (par === "alt" ? "" : `<td>${fmt(u.hMin)}–${fmt(u.hMaks)}</td>`)
        + `<td class="v">${u.valgte.length ? u.valgte.map(c => `<span class="vv">${fmt(c.v, d)}</span>`).join(", ") : "–"}</td></tr>`).join("");
    const kol = `<th>Utsnitt rundt punktets celle</th><th>Celler</th><th>Snitt</th><th>Min</th><th>Maks</th>${par === "alt" ? "" : "<th>Høyde (moh.)</th>"}<th class="v">Valgte celler</th>`;
    // spennlinje (7 × 7 km)
    const xs = med.map(c => c.v).sort((a, b) => a - b), lo = xs[0], hi = xs[xs.length - 1], pad = (hi - lo) * 0.04 || 1, a = lo - pad, b = hi + pad;
    const pc = x => `${(100 * (x - a) / (b - a)).toFixed(2)}%`, snitt = xs.reduce((s, x) => s + x, 0) / xs.length;
    const pkt = med.find(c => c.di === 0 && c.dj === 0), N = 2 * VINDU + 1;
    const linje = `<div class="spenn" role="img" aria-label="Celler i ${N} × ${N} km fra ${fmt(lo, d)} til ${fmt(hi, d)} ${P.enhet}, snitt ${fmt(snitt, d)}${pkt ? `, punktets celle ${fmt(pkt.v, d)}` : ""}">
      <div class="spor"></div><div class="mrk" style="left:${pc(snitt)}" title="Snitt ${fmt(snitt, d)}"></div>
      ${vlg.map(c => `<div class="vlg" style="left:${pc(c.v)}" title="Valgt celle ${fmt(c.v, d)}"></div>`).join("")}
      ${pkt ? `<div class="pkt" style="left:${pc(pkt.v)}" title="Punktets celle ${fmt(pkt.v, d)}"></div>` : ""}
      <span class="tk v" style="left:0">${fmt(lo, d)}</span><span class="tk" style="left:${pc(snitt)}">snitt ${fmt(snitt, d)}</span><span class="tk h" style="left:100%">${fmt(hi, d)} ${P.enhet}</span></div>
      <div class="spennforkl"><span><i style="width:12px;height:12px;border-radius:50%;background:var(--rod)"></i>punktets celle</span><span><i style="width:10px;height:14px;border:3px solid ${VALGT_FARGE};border-radius:2px"></i>valgte celler</span><span><i style="width:2px;height:12px;background:var(--ink)"></i>snitt</span><span><i style="width:16px;height:8px;border-radius:2px;background:light-dark(#cddde9,#23384a)"></i>alle celler i ${N} × ${N} km</span></div>`;
    const F = spennFakta(par, Tn, med, vlg, p), fakta = [];
    if (F.punkt) fakta.push(F.punkt);
    if (p.losne.forventningSpenn) fakta.push(`Du svarte: ${FORV_TEKST[p.losne.forventningSpenn]}.`);
    fakta.push(...F.valgte);
    return `<h3>${tittel}</h3><div class="tabbox"><table><thead><tr>${kol}</tr></thead><tbody>${rader}</tbody></table></div>${linje}
      ${fakta.map(t => `<p>${t}</p>`).join("")}<p class="liten">${F.metode}</p>`;
  }

  // Starttrinn 3 for Word-eksporten: brukerens svar om spennet, høyder for de valgte cellene og spenntabellene
  // (samme tall og setninger som under kartet) for hver rasterparameter med data, utenom terrenghøyden.
  function grunnlag(p = S.p) {
    const Tn = kravT(p), l = p.losne, ut = { forventningSpenn: l.forventningSpenn ? FORV_TEKST[l.forventningSpenn] : null, cellehoyder: null, spenn: [] };
    if (!S.R || !gyldigPunkt(p.nord, p.ost)) return ut;
    const h = l.celler.map(c => rasterCelle(S.R, c.i, c.j)).filter(c => c && tall(c.alt)).map(c => c.alt);
    if (h.length) ut.cellehoyder = [Math.min(...h), Math.max(...h)];
    for (const par of rasterValg(p).filter(v => v !== "alt")) {
      const P = RPAR[par], d = P.d, med = vinduCeller(par, Tn, p).filter(c => tall(c.v)), vlg = valgteIVindu(med, p);
      if (med.length < 2) continue;
      const F = spennFakta(par, Tn, med, vlg, p);
      ut.spenn.push({ tittel: spennTittel(par, Tn),
        kolonner: ["Utsnitt rundt punktets celle", "Celler", "Snitt", "Min", "Maks", "Høyde (moh.)", "Valgte celler"],
        rader: spennUtsnitt(med, vlg).map(u => [`${u.n} × ${u.n} km`, fmt(u.antall), fmt(u.snitt, d), fmt(u.min, d), fmt(u.maks, d),
          `${fmt(u.hMin)}–${fmt(u.hMaks)}`, u.valgte.length ? u.valgte.map(c => fmt(c.v, d)).join(", ") : "–"]),
        fakta: [F.punkt, ...F.valgte, F.metode].filter(Boolean) });
    }
    return ut;
  }

  function varighetHtml() {
    const k = Tem && Tem.KILDE && Tem.KILDE.nve11;
    return `<p>NVE ekstern rapport 11/2021 (kap. 7, tabell 4) oppgir typiske varigheter av kritiske nedbørhendelser og tidspunkt for skredhendelsene per region:</p>
      <table><thead><tr><th>Region</th><th>Typisk kritisk varighet (NVE 11/2021)</th><th>Årstid</th></tr></thead><tbody>
      ${NVE11_TABELL4.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</tbody></table>
      <p>NVE ekstern rapport 11/2021 (kap. 7) oppgir at de fleste skredhendelser er knyttet til kritiske varigheter 6 og 24 timer, og at korttidsnedbør på 3 timer i mange tilfeller også er avgjørende.</p>
      <p>NVE ekstern rapport 11/2021 (kap. 7) oppgir at størrelsen og helningsforholdene på nedbørfeltet har stor betydning for kritisk varighet av nedbøren for flomskred, og at store og slake felt har lengre responstid og krever lengre nedbørhendelser for å gi flomskred enn små og bratte felt.</p>
      <p>Kilde: <a href="${k ? k.url : "https://publikasjoner.nve.no/eksternrapport/2021/eksternrapport2021_11.pdf"}" target="_blank" rel="noopener">${k ? k.tekst : "NVE ekstern rapport 11/2021"}</a></p>`;
  }

  function visTrinn3() {
    const p = S.p, l = p.losne;
    if ($("trinn-3").hidden) return;
    const Tn = kravT(p), jord = p.skredtyper.includes("jord");
    // rastervalg
    const valg = rasterValg(p), met = !!metKlar();
    if (!valg.includes(S.rpar)) S.rpar = valg[0];
    const sel = $("raster-param"), oppsett = valg.map(v => `${v}:${v === "doegnnedbor" ? met : ""}`).join(",") + `|${Tn}`;
    if (sel.dataset.oppsett !== oppsett) {
      sel.dataset.oppsett = oppsett;
      sel.innerHTML = valg.map(v => {
        const P = RPAR[v];
        if (v === "alt") return `<option value="alt">${P.navn} (moh.)</option>`;
        if (v === "doegnnedbor") return `<option value="doegnnedbor"${met ? "" : " disabled"}>Døgnnedbør ${fmt(Tn)} år (mm)${met ? "" : " – kommer når klimadata er hentet"}</option>`;
        return `<option value="${v}">${P.navn}, ${fmt(Tn)} år (${P.enhet})</option>`;
      }).join("");
      if (S.rpar === "doegnnedbor" && !met) S.rpar = valg[0];
    }
    sel.value = S.rpar;
    sel.disabled = !S.spennVist;
    // forventning og spenn
    document.querySelectorAll("input[name=spenn]").forEach(e => { e.disabled = S.spennVist; });
    $("vis-spenn").disabled = !l.forventningSpenn || S.spennVist;
    $("vis-spenn-hjelp").textContent = S.spennVist ? "Spennet vises under kartet. Klikk på celler i kartet for å velge dem." : l.forventningSpenn ? "Trykk for å se spennet og fargene i kartet." : "Svar på spørsmålet før spennet vises.";
    $("kart3-hjelp").textContent = S.spennVist
      ? `Klikk på en celle for å velge eller fjerne den. Valgte celler har tykk oransje kant. Den røde ruten er punktets celle. ${CELLEGRENSE}`
      : `Den røde ruten er punktets celle. Rutenettet viser ${2 * VINDU + 1} × ${2 * VINDU + 1} km rundt den. Verdier og cellevalg kommer når spennet er vist.`;
    const celler = vinduCeller(S.rpar, Tn), vlg = valgteIVindu(celler);
    tegnKart3(S.rpar, Tn, celler);
    $("spenn-tabell").hidden = !S.spennVist;
    // skrives bare om når parameter, T, svar, cellevalg eller data endres (ikke for hvert tastetrykk i tekstfeltene)
    const sigTab = [S.spennVist, S.rpar, Tn, !!p.krav, l.forventningSpenn, p.nord, p.ost, l.celler.map(c => c.i + "," + c.j).join(";"),
      celler.length, celler.filter(c => tall(c.v)).length, !!S.R].join("|");
    if (S.spennVist && sigTab !== S.sigTab) $("spenn-tabell").innerHTML = spennHtml(S.rpar, Tn, celler);
    S.sigTab = S.spennVist ? sigTab : "";
    $("valgte-celler").textContent = !l.celler.length ? (S.spennVist ? "Ingen celler valgt. Klikk i kartet." : "Ingen celler valgt.")
      : `${l.celler.length} ${l.celler.length === 1 ? "celle" : "celler"} valgt` + (vlg.length ? `, ${fmt(Math.min(...vlg.map(c => c.alt)))}–${fmt(Math.max(...vlg.map(c => c.alt)))} moh.` : ".");
    // høyder
    const hFeil = tall(l.hFra) && tall(l.hTil) && l.hFra > l.hTil;
    $("h-melding").textContent = hFeil ? "Fra-høyden er høyere enn til-høyden." : "";
    // nedbørfelt (jord)
    $("felt-blokk").hidden = !jord;
    if (jord && !$("varighet-fakta").innerHTML) $("varighet-fakta").innerHTML = varighetHtml();
    // ferdig
    const ferdig = T.starttrinnFerdig(p, 3), f = l.felt || {};
    $("ferdig-3").disabled = !ferdig;
    const mangler = [];
    if (!tall(l.hFra) || !tall(l.hTil)) mangler.push("høyde fra og til");
    if (!l.celler.length) mangler.push("minst én celle");
    if (jord && !(tall(f.arealKm2) && f.arealKm2 > 0)) mangler.push("areal for nedbørfeltet");
    if (jord && !T.VARIGHETER.includes(f.varighet)) mangler.push("varighet");
    const h = $("ferdig-3-hjelp");
    h.className = "liten" + (S.aapnet > 3 && ferdig ? " ok" : "");
    h.textContent = S.aapnet > 3 && ferdig ? "Starttrinn 3 er ferdig. De valgte cellene brukes i temakortene."
      : mangler.length ? `Mangler: ${mangler.join(", ")}.` : hFeil ? "Rett høydene." : "";
  }

  function endreFelt(nokkel, verdi, utsett = false) {
    const f = Object.assign({ arealKm2: null, helningGrader: null, varighet: null, begrunnelse: "" }, S.p.losne.felt || {});
    f[nokkel] = verdi;
    endre({ "losne.felt": f }, utsett);
  }
  // Melding for tekst i areal- og helningsfeltet som ikke kan leses som tall (tomt felt er lov).
  function visFeltMelding() {
    const a = $("felt-areal").value.trim(), h = $("felt-helning").value.trim(), xa = lesDesimal(a), xh = lesDesimal(h), m = [];
    if (a && !(xa > 0)) m.push("Skriv areal som tall i km² (større enn 0), f.eks. 0,4.");
    if (h && !(xh !== null && xh >= 0 && xh <= 90)) m.push("Skriv helning som tall i grader (0–90).");
    $("felt-melding").textContent = m.join(" ");
  }
  function initTrinn3() {
    const tallInn = id => $(id).value === "" ? null : Math.round(+$(id).value);
    $("h-fra").addEventListener("input", () => endre({ "losne.hFra": tallInn("h-fra") }));
    $("h-til").addEventListener("input", () => endre({ "losne.hTil": tallInn("h-til") }));
    document.querySelectorAll("input[name=spenn]").forEach(e => e.addEventListener("change", () => endre({ "losne.forventningSpenn": e.value })));
    $("vis-spenn").addEventListener("click", () => { if (!S.p.losne.forventningSpenn) return; S.spennVist = true; kart3Melding(""); vis(); });
    $("raster-param").addEventListener("change", e => { S.rpar = e.target.value; vis(); });
    $("celle-begrunnelse").addEventListener("input", e => endre({ "losne.begrunnelse": e.target.value }, true));
    $("felt-areal").addEventListener("input", e => { const x = lesDesimal(e.target.value); visFeltMelding(); endreFelt("arealKm2", x > 0 ? x : null); });
    $("felt-helning").addEventListener("input", e => { const x = lesDesimal(e.target.value); visFeltMelding(); endreFelt("helningGrader", x !== null && x >= 0 && x <= 90 ? x : null); });
    document.querySelectorAll("input[name=varighet]").forEach(e => e.addEventListener("change", () => endreFelt("varighet", e.value)));
    $("felt-begrunnelse").addEventListener("input", e => endreFelt("begrunnelse", e.target.value, true));
    $("ferdig-3").addEventListener("click", () => {
      if (!T.starttrinnFerdig(S.p, 3)) return;
      const forste = S.aapnet < 4;
      S.aapnet = Math.max(S.aapnet, 4);
      vis();
      if (forste) $("temaer").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.addEventListener("avk2-data", () => vis());
  }

  // ---------- prosjekt: åpne, nytt, fil
  function aapne(p) {
    flushLagring();
    if (Kort) Kort.nullstill();                       // kortene bygges på nytt fra prosjektet som åpnes (også ved samme id)
    S.p = p;
    S.henting = null; visHenting();
    S.aapnet = T.starttrinnFerdig(p, 1) && T.starttrinnFerdig(p, 2) ? (T.starttrinnFerdig(p, 3) ? 4 : 3) : 1;
    S.spennVist = !!p.losne.forventningSpenn && p.losne.celler.length > 0;   // celler velges først etter at spennet er vist
    S.sig3 = ""; S.sigTab = "";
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
    flushLagring();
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
    $("prosjektnavn").addEventListener("input", e => endre({ navn: e.target.value }, true));
    document.addEventListener("focusout", flushLagring);
    root.addEventListener("pagehide", flushLagring);
    root.addEventListener("beforeunload", flushLagring);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushLagring(); });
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
    initTrinn3();
    if (Kort) Kort.init({ prosjekt: () => S.p, henting: () => S.henting, metKlar, utdatert, hentNyeValg, endre, provIgjen: provIgjenKilde,
      synlig: () => S.aapnet >= 4, kommuner });

    let p = null;
    try { const id = localStorage.getItem(AKTIV); if (id) p = T.hentProsjekt(id); } catch (e) {}
    aapne(p || T.nyttProsjekt({}));
    lastRaster().then(R => { S.R = R; vis(); });    // pakkes ut i bakgrunnen; trengs ved «Gå videre» og i trinn 3
  }

  const api = { init, lastRaster, rasterCelle, harLanddata, grunnlag,
    prosjekt: () => S.p, henting: () => S.henting, kart: () => S.kart, kart3: () => S.kart3 };
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", init);
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKApp = api;
})(typeof self !== "undefined" ? self : this);
