/* Temakort: forventning → figur og fakta → vurdering for hvert aktivt tema, «Flere temaer», statuslinjen og
   den samlede kildelisten. Kortene bygges én gang per tema og oppdateres på stedet, så fokus og skriving i
   tekstfeltene ikke forstyrres. Verktøyets tekst er bare fakta; vurderingen skriver brukeren.
   app.js kobler til med AVKKort.init({prosjekt, henting, metKlar, utdatert, hentNyeValg, endre, provIgjen, synlig, kommuner}) og kaller vis(). */
(function (root) {
  "use strict";
  const T = root.AVKTilstand, Tem = root.AVKTemaer, V = root.AVKVarsler, K = root.AVKlima;
  const fmt = (v, d = 0) => v == null || isNaN(v) ? "–" : Number(v).toLocaleString("nb-NO", { minimumFractionDigits: d, maximumFractionDigits: d });
  const tall = v => typeof v === "number" && isFinite(v);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lesDesimal = v => { const t = String(v).trim().replace(/\s/g, "").replace(",", "."); if (!t) return null; const x = Number(t); return isFinite(x) ? x : null; };
  const $ = id => document.getElementById(id);

  const STATUS = { ikke_startet: "Ikke startet", forventning: "Forventning gitt", vist: "Figur og fakta vist, ikke vurdert", vurdert: "Vurdert" };
  const PLASSHOLDER = "Hva betyr dette for skredfarevurderingen? Skriv din egen vurdering.";
  const SKREDNAVN = { sno: "snøskred", sorpe: "sørpeskred", jord: "jord- og flomskred", stein: "steinsprang" };
  const KILDENAVN = { jord: "varsler fra NVE (jordskred)", sno: "varsler fra NVE (snøskred)", met: "farevarsler fra MET", alle: "varsler", klima: "klimadata fra MET" };
  const MET_VAR = new Set(["rr", "tg", "sd", "fsw", "sdfsw", "qtt", "qsw"]);
  // vind: samme NVE-lenker og filer som «Datakilde» i versjon 1 (døgnverdier 2013–2025)
  const VIND = (K && K.VIND) || ["windDirection10m24h06", "windSpeed10m24h06", "rrl"];
  const VIND_NAVN = { windDirection10m24h06: "Vindretning døgn", windSpeed10m24h06: "Vindhastighet døgn", rrl: "Regn" };
  const VSTART = "2013-01-01", VSLUTT = "2025-12-31";
  const gtsUrl = (p, t) => `https://gts.nve.no/api/GridTimeSeries/${p.ost}/${p.nord}/${VSTART}/${VSLUTT}/${t}.json`;
  const PLOTLY = { displaylogo: false, responsive: true,
    modeBarButtonsToRemove: ["lasso2d", "select2d", "pan2d", "zoomIn2d", "zoomOut2d", "autoScale2d", "hoverClosestCartesian", "hoverCompareCartesian", "toggleSpikelines"] };
  const MND = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
  const datoTekst = s => { const [y, m, d] = s.split("-").map(Number); return `${d}. ${MND[m - 1]} ${y}`; };

  let A = null;                                    // grensesnittet fra app.js
  const S = { kort: new Map(), pid: null, kss: null, komm: null, motor: new WeakMap(), sigKilder: "", sigFlere: "",
    frost: null, naermest: { nokkel: null, verdi: null }, nve: new Map() };

  // ---- data som GitHub Actions legger i repoet (data/nve-punkter, data/frost). Bare når siden lastes over http(s),
  // ikke fra en lokal fil: da finnes ikke mappene ved siden av.
  const DATAROT = (() => { try { return /^https?:$/.test(root.location.protocol) ? new URL("../data/", root.location.href).href : null; } catch (e) { return null; } })();
  // Lenke til arbeidsflyten som henter NVE-vind for et punkt (repoet utledes fra github.io-adressen).
  const BESTILL_URL = (() => {
    let eier = "jacoblofthus", repo = "klimaanalyse-skredfare";
    try { const h = root.location.hostname.match(/^([^.]+)\.github\.io$/), del = root.location.pathname.split("/").filter(Boolean);
      if (h && del.length) { eier = h[1]; repo = del[0]; } } catch (e) { /* standard */ }
    return `https://github.com/${eier}/${repo}/actions/workflows/hent-nve-punkt.yml`;
  })();
  // seNorge-cellen et punkt ligger i, som NVE regner den: et punkt på en cellegrense hører til cellen under/til venstre.
  const nveCelle = p => `N${Math.ceil(p.nord / 1000)}_E${Math.ceil(p.ost / 1000)}`;
  const avstandKm = (a, b) => { const R = 6371, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lon - a.lon) * r;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  // De tre nærmeste stasjonene med vind, nedbør og snødybde (innen 60 km).
  function naermesteStasjoner(p) {
    if (!S.frost || p.nord == null || !V.utm33TilLonLat) return null;
    const nokkel = `${p.nord}|${p.ost}`;
    if (S.naermest.nokkel === nokkel) return S.naermest.verdi;
    const [lon, lat] = V.utm33TilLonLat(p.ost, p.nord), pkt = { lon, lat };
    const alle = S.frost.stasjoner.map(st => Object.assign({}, st, { avstand: avstandKm(pkt, st) })).filter(st => st.avstand <= 60).sort((a, b) => a.avstand - b.avstand);
    const verdi = { vind: alle.filter(st => st.vind).slice(0, 3), nedbor: alle.filter(st => st.nedbor).slice(0, 3), sno: alle.filter(st => st.sno).slice(0, 3) };
    S.naermest = { nokkel, verdi };
    return verdi;
  }

  // ---------------------------------------------------------------- data for byggTema
  const temaData = (p, id) => (p.temaer && p.temaer[id]) || {};
  // vindfilene som gjelder prosjektets punkt (filer for et tidligere punkt brukes ikke)
  const vindFiler = p => {
    const f = temaData(p, "vind").filer || {}, ut = {};
    for (const t of VIND) if (f[t] && f[t].X === p.ost && f[t].Y === p.nord) ut[t] = f[t];
    return ut;
  };

  // motor.analyser på seriene for de valgte cellene (én celle: cellens serier, flere: døgnsnitt; ingen: punktets celle),
  // i samme format som NVEs GridTimeSeries, pluss vindfilene. Gir null uten snødata.
  function motorRes(met, p) {
    if (!met || !K || !K.analyser) return null;
    const filer = vindFiler(p);
    const nokkel = JSON.stringify([p.nord, p.ost, p.navn, p.losne.celler, VIND.map(t => filer[t] ? `${filer[t].StartDate}:${(filer[t].Data || []).length}` : "")]);
    let m = S.motor.get(met);
    if (!m) S.motor.set(met, m = new Map());
    if (m.has(nokkel)) return m.get(nokkel);
    let r = null;
    const Sv = Tem._valgteSerier(met, p), s = Sv && Sv.serier;
    if (s && s.rr && s.tg && s.sd && s.fsw && s.sdfsw) {
      const d0 = new Date(Sv.t0), pad = n => String(n).padStart(2, "0");
      const start = `${pad(d0.getUTCDate())}.${pad(d0.getUTCMonth() + 1)}.${d0.getUTCFullYear()} 06:00:00`;
      const lag = (Theme, a) => ({ Theme, StartDate: start, NoDataValue: -9999, X: p.ost, Y: p.nord, Altitude: tall(Sv.alt) ? Math.round(Sv.alt) : null,
        Data: Array.from(a, v => isNaN(v) ? -9999 : v) });
      const sdf = s.sdfsw, s3 = Array.from(sdf, (v, i) => i < 2 ? NaN : v + sdf[i - 1] + sdf[i - 2]);
      const temaer = { rr: lag("rr", s.rr), tm: lag("tm", s.tg), sd: lag("sd", s.sd), fsw: lag("fsw", s.fsw), sdfsw3d: lag("sdfsw3d", s3) };
      for (const t of VIND) if (filer[t]) temaer[t] = filer[t];
      try { r = K.analyser(temaer, { vinteraar: true, navn: p.navn || undefined }); } catch (e) { r = null; }
    }
    m.set(nokkel, r);
    return r;
  }

  function ctxFor(p, id) {
    const H = A.henting(), met = A.metKlar();
    const kommunenr = S.komm && p.nord != null ? V.finnKommunenr(p.nord, p.ost, S.komm) : null;
    return { met, varsler: H && H.varsler ? H.varsler : null, prosjekt: p, kommunenr, na: new Date(),
      motorRes: id === "nysno3" || id === "vind" ? motorRes(met, p) : null,
      klimaprofil: S.kss && kommunenr ? Tem.klimaprofilFor(S.kss, kommunenr) : null,
      stasjoner: naermesteStasjoner(p) };
  }

  // Varselkildene temaet bygger på: terskel bare MET, varselhistorikken alle kildene for skredtypene.
  const varselKilder = (t, p) => !(t.krever || []).includes("varsler") ? [] : t.id === "terskel" ? ["met"] : V.kilderFor(p.skredtyper);
  // Tekst når temaet bygger på hentede data, men hentingen gjelder et annet punkt eller andre skredtyper enn p, ellers null.
  function utdatert(t, p) {
    const H = A.henting();
    if (!H || !A.utdatert || !A.utdatert(p)) return null;
    if (!(t.krever || []).some(k => MET_VAR.has(k)) && !varselKilder(t, p).length) return null;
    return H.nord !== p.nord || H.ost !== p.ost ? "Klimadata er hentet for et annet punkt. Hent data for de nye valgene."
      : "Klimadata er hentet for andre skredtyper. Hent data for de nye valgene.";
  }
  // Tekst når kortet venter på data som hentes (eller må hentes på nytt), ellers null.
  function venter(t, p) {
    const u = utdatert(t, p);
    if (u) return u;
    const H = A.henting(), krever = t.krever || [];
    if (krever.some(k => MET_VAR.has(k))) {
      if (!H || !H.metFerdig) return `Venter på klimadata (${H ? H.pst || 0 : 0} %)`;
      if (H.metFeil) return "Klimadata fra MET mangler.";
    }
    const kilder = varselKilder(t, p);
    if (kilder.length && H && H.trengerVarsler && !H.varslerFerdig && kilder.some(k => !(H.kilderFerdig && H.kilderFerdig.has(k))))
      return kilder.length === 1 && kilder[0] === "met" ? "Venter på farevarsler fra MET" : "Venter på varsler fra NVE og MET (kan ta flere minutter)";
    return null;
  }
  // Kildene som har feilet og som kortet bygger på: [{kilde, henter}]
  function feilFor(t, p) {
    const H = A.henting();
    if (!H) return [];
    const ut = [], krever = t.krever || [];
    if (krever.some(k => MET_VAR.has(k)) && H.metFerdig && H.metFeil && !(root.AVKDataMet && H.metFeil instanceof root.AVKDataMet.UtenforData)) ut.push("klima");
    if (krever.includes("varsler") && H.varsler) {
      const feil = H.varsler.feil || {}, kilder = varselKilder(t, p);
      if (feil.alle) ut.push("alle");
      for (const k of kilder) if (feil[k] || (H.henter && H.henter.has(k))) ut.push(k);
    }
    return ut.map(k => ({ kilde: k, henter: !!(H.henter && H.henter.has(k)) }));
  }

  // ---------------------------------------------------------------- bygging av ett kort
  function forventningHtml(t, id) {
    const F = t.forventning;
    if (!F) return `<p class="liten">Temaet har ikke eget forventningsspørsmål. Figur og fakta kan vises direkte.</p>`;
    const lid = `kf-${id}`, lab = `<label for="${lid}" class="spm"></label>`;
    if (F.type === "tall") return `${lab}<div class="tallfelt"><input id="${lid}" class="forv" type="text" inputmode="decimal" autocomplete="off">${F.enhet ? `<span>${esc(F.enhet)}</span>` : ""}</div><p class="liten feil forv-melding" role="alert"></p>`;
    if (F.type === "valg") return `${lab}<select id="${lid}" class="forv"><option value="">Velg …</option>${F.valg.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("")}</select>`;
    return `${lab}<textarea id="${lid}" class="forv" rows="2"></textarea>`;
  }

  function dataHtml(t, id) {
    if (id === "vind") return `<div class="datakilde">
        <h4>Vinddata fra NVE</h4>
        <p class="liten nve-auto" role="status"></p>
        <div class="bestill" hidden>
          <p class="liten">NVE-vind er ikke hentet for denne cellen ennå. Slik henter du den (ca. 2–4 min):</p>
          <ol class="liten">
            <li>Åpne <a class="bestill-lenke" href="${esc(BESTILL_URL)}" target="_blank" rel="noopener">«Hent NVE-vind for punkt» på GitHub</a> (krever skrivetilgang til repoet).</li>
            <li>Trykk «Run workflow», skriv inn nord <b class="bestill-n"></b> og øst <b class="bestill-e"></b>, og trykk «Run workflow».</li>
            <li>Når kjøringen er grønn, vent 1–2 minutter og trykk «Sjekk på nytt».</li>
          </ol>
          <button type="button" class="sjekk-nve">Sjekk på nytt</button>
        </div>
        <p class="liten">Eller hent filene selv: åpne lenkene, lagre hver fil (Ctrl+S) og legg filene inn her. Lenkene gjelder punktet, døgnverdier 2013–2025.</p>
        <ul class="lenker"></ul>
        <div class="slipp" tabindex="0" role="button">Slipp lagrede filer her, eller klikk for å velge<input type="file" accept=".json,application/json" multiple hidden></div>
        <label for="lim-vind">… eller lim inn innholdet fra én lenke</label>
        <textarea id="lim-vind" class="lim" rows="2" placeholder='{"Theme":"windDirection10m24h06", …}'></textarea>
        <p class="liten vind-status" role="status"></p>
        <button type="button" class="fjern-vind">Fjern vinddata</button>
      </div>`;
    if (id === "hendelser") return `<div class="datakilde">
        <h4>Kjente skredhendelser</h4>
        <div class="hendelsesfelt">
          <div><label for="h-dato-k">Dato for skred</label><input id="h-dato-k" class="h-dato" type="date"></div>
          <div class="bred"><label for="h-merk-k">Sted / merknad</label><input id="h-merk-k" class="h-merk" type="text" placeholder="F.eks. Snøskred over Fv. 331" autocomplete="off"></div>
          <button type="button" class="h-legg">Legg til hendelse</button>
        </div>
        <p class="liten feil h-melding" role="alert"></p>
        <ul class="hendelsesliste"></ul>
      </div>`;
    if (t.felt) {
      const k = Tem.KILDE && Tem.KILDE.kssIvf;
      return `<div class="datakilde">
        <h4>Verdi fra IVF-kurve</h4>
        <p class="liten">Les av verdien i IVF-kurven for nærmeste stasjon${k ? ` (<a href="${esc(k.url)}" target="_blank" rel="noopener">Norsk klimaservicesenter</a>)` : ""}.</p>
        <div class="feltrad">${t.felt.map(f => `<div><label for="kfelt-${f.id}">${esc(f.etikett)}${f.enhet ? ` (${esc(f.enhet)})` : ""}</label>
          <input id="kfelt-${f.id}" data-felt="${f.id}" type="text" ${f.type === "tall" ? 'inputmode="decimal"' : ""} autocomplete="off"></div>`).join("")}</div>
        <p class="liten feil felt-melding" role="alert"></p>
      </div>`;
    }
    return "";
  }

  function lagKort(id, p) {
    const t = Tem.temaFor(id), el = document.createElement("section");
    el.className = "kort"; el.dataset.tema = id;
    el.setAttribute("aria-labelledby", `kt-${id}`);
    const typer = Object.entries(t.skredtyper).filter(([st]) => p.skredtyper.includes(st)).map(([st]) => SKREDNAVN[st]);
    el.innerHTML = `<header class="korthode">
        <div><h3 id="kt-${id}">${esc(t.tittel)}</h3><span class="liten skredtyper">${esc(typer.join(", "))}</span></div>
        <span class="status" role="status"></span>
        <div class="hodeknapper"><button type="button" class="fjern" hidden>Fjern temaet</button><button type="button" class="eksporter-tema">Eksporter tema (Word)</button></div>
      </header>
      <div class="forventning">${forventningHtml(t, id)}</div>
      ${dataHtml(t, id)}
      <div class="knapper"><button type="button" class="prim vis">Vis figur og fakta</button>${t.forventning ? '<button type="button" class="hopp">Hopp over forventning</button>' : ""}<span class="liten hjelp"></span></div>
      <div class="feilboks"></div>
      <div class="resultat" hidden></div>
      <div class="vurderingboks" hidden><label for="kv-${id}">Din vurdering</label><textarea id="kv-${id}" class="vurdering" rows="4" placeholder="${esc(PLASSHOLDER)}"></textarea></div>`;
    const q = s => el.querySelector(s);
    const k = { id, t, el, status: q(".status"), forv: q(".forv"), vis: q("button.vis"), hopp: q("button.hopp"), hjelp: q(".hjelp"),
      feilboks: q(".feilboks"), resultat: q(".resultat"), vboks: q(".vurderingboks"), vurdering: q("textarea.vurdering"), fjern: q("button.fjern"),
      sig: "", sigFeil: "", sigData: "", plott: [], tegnet: Promise.resolve() };
    const st = temaData(p, id);
    // fyll inn lagret tilstand (bare her og ved bytte av prosjekt, så skriving ikke forstyrres)
    if (k.forv) {
      const f = st.forventning;
      k.forv.value = f == null ? "" : t.forventning.type === "tall" ? String(f).replace(".", ",") : String(f);
      if (t.forventning.type === "tall") k.forv.addEventListener("input", () => {
        const x = lesDesimal(k.forv.value);
        q(".forv-melding").textContent = k.forv.value.trim() && x === null ? "Skriv svaret som et tall." : "";
        A.endre({ [`temaer.${id}.forventning`]: x }, true);
      });
      else k.forv.addEventListener(t.forventning.type === "valg" ? "change" : "input", () => A.endre({ [`temaer.${id}.forventning`]: k.forv.value.trim() ? k.forv.value : null }, t.forventning.type !== "valg"));
    }
    k.vurdering.value = st.vurdering || "";
    k.vurdering.addEventListener("input", () => A.endre({ [`temaer.${id}.vurdering`]: k.vurdering.value }, true));
    k.vis.addEventListener("click", () => {
      const p = A.prosjekt(), s = temaData(p, id);
      if (t.forventning && (s.forventning == null || s.forventning === "")) return;
      A.endre({ [`temaer.${id}.vist`]: true, [`temaer.${id}.hoppetOver`]: false });
    });
    if (k.hopp) k.hopp.addEventListener("click", () => {
      k.forv.value = "";
      const m = q(".forv-melding"); if (m) m.textContent = "";
      A.endre({ [`temaer.${id}.forventning`]: null, [`temaer.${id}.hoppetOver`]: true, [`temaer.${id}.vist`]: true });
    });
    el.querySelector("button.eksporter-tema").addEventListener("click", () => document.dispatchEvent(new CustomEvent("avk2-eksporter", { detail: { temaer: [id] } })));
    k.fjern.addEventListener("click", () => { const p = A.prosjekt(); A.endre({ tilvalg: (p.tilvalg || []).filter(x => x !== id) }); });
    k.feilboks.addEventListener("click", e => {
      const b = e.target.closest("button.prov-igjen"); if (b) A.provIgjen(b.dataset.kilde);
      if (e.target.closest("button.hent-nye") && A.hentNyeValg) A.hentNyeValg();
    });
    if (id === "vind") kobleVind(k, p);
    if (id === "hendelser") kobleHendelser(k);
    if (t.felt) kobleFelt(k, p);
    return k;
  }

  // ---- vind: slipp eller lim inn filene fra NVE (som «Datakilde» i versjon 1)
  function kobleVind(k, p) {
    const el = k.el, slipp = el.querySelector(".slipp"), fil = slipp.querySelector("input"), lim = el.querySelector("textarea.lim");
    const melding = (t, feil) => { const m = el.querySelector(".vind-status"); m.dataset.melding = t || ""; m.classList.toggle("feil", !!feil); visVind(k, A.prosjekt()); };
    function taImot(tekst, kilde) {
      const p = A.prosjekt();
      let d; try { d = JSON.parse(tekst); } catch (e) { return `${kilde}: ikke gyldig JSON.`; }
      if (!d || !d.Theme || !Array.isArray(d.Data)) return `${kilde}: mangler Theme/Data – er dette et svar fra gts.nve.no?`;
      if (!VIND.includes(d.Theme)) return `${kilde}: ${d.Theme} er ikke en av vindfilene (${VIND.join(", ")}).`;
      if (d.X !== p.ost || d.Y !== p.nord) return `${kilde}: filen gjelder N ${fmt(d.Y)} Ø ${fmt(d.X)}, ikke punktet N ${fmt(p.nord)} Ø ${fmt(p.ost)}.`;
      if (typeof d.StartDate !== "string" || !/^\d{2}\.\d{2}\.\d{4}/.test(d.StartDate)) return `${kilde}: mangler gyldig StartDate – er dette et svar fra gts.nve.no?`;
      // Lagrede filer (fra eldre prosjektfiler) kan mangle StartDate eller Data; da sammenlignes de som tomme.
      const start = f => String(f.StartDate || "").slice(0, 10), lengde = f => (Array.isArray(f.Data) ? f.Data.length : 0);
      const ulik = Object.values(vindFiler(p)).find(f => f && f.Theme !== d.Theme && (start(f) !== start(d) || lengde(f) !== lengde(d)));
      if (ulik) return `${kilde}: perioden (fra ${start(d)}, ${fmt(lengde(d))} døgn) er ikke den samme som i filen ${VIND_NAVN[ulik.Theme] || ulik.Theme} (${start(ulik) ? `fra ${start(ulik)}` : "startdato mangler"}, ${fmt(lengde(ulik))} døgn). Lagre alle vindfilene fra lenkene på nytt.`;
      const ny = Object.assign({}, vindFiler(p), { [d.Theme]: { Theme: d.Theme, StartDate: d.StartDate, NoDataValue: d.NoDataValue, X: d.X, Y: d.Y, Altitude: d.Altitude, Data: d.Data } });
      A.endre({ "temaer.vind.filer": ny });
      return null;
    }
    async function lesFiler(filer) {
      const feil = [];
      for (const f of filer) { const m = taImot(await f.text(), f.name); if (m) feil.push(m); }
      melding(feil.join(" "), feil.length > 0);
    }
    slipp.addEventListener("click", e => { if (e.target !== fil) fil.click(); });
    slipp.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fil.click(); } });
    fil.addEventListener("change", e => { const f = [...e.target.files]; e.target.value = ""; lesFiler(f); });
    ["dragenter", "dragover"].forEach(ev => slipp.addEventListener(ev, e => { e.preventDefault(); slipp.classList.add("over-dra"); }));
    ["dragleave", "drop"].forEach(ev => slipp.addEventListener(ev, e => { e.preventDefault(); slipp.classList.remove("over-dra"); }));
    slipp.addEventListener("drop", e => lesFiler([...e.dataTransfer.files]));
    lim.addEventListener("input", () => {
      const t = lim.value.trim();
      if (!t.endsWith("}")) return;
      const m = taImot(t, "Innlimt tekst");
      if (!m) lim.value = "";
      melding(m, !!m);
    });
    el.querySelector("button.fjern-vind").addEventListener("click", () => {
      const q = A.prosjekt(); if (q.nord != null) S.nve.set(nveCelle(q), "fjernet");
      A.endre({ "temaer.vind.filer": {} }); melding("");
    });
    el.querySelector("button.sjekk-nve").addEventListener("click", () => { const q = A.prosjekt(); if (q.nord != null) S.nve.delete(nveCelle(q)); visVind(k, A.prosjekt()); });
  }

  // Henter bestilt NVE-vind for punktets celle fra data/nve-punkter (lagt der av GitHub Actions) og legger den inn
  // som om filene var lagt inn manuelt. Status per celle: henter | mangler | lagt-inn | fjernet | feil.
  function hentBestiltVind(p) {
    const c = nveCelle(p);
    if (!DATAROT || S.nve.has(c)) return;
    S.nve.set(c, "henter");
    fetch(`${DATAROT}nve-punkter/${c}.json`, { cache: "no-store" })
      .then(r => r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error(`HTTP ${r.status}`)))
      .then(d => {
        const q = A.prosjekt();
        if (!d || !d.filer) { S.nve.set(c, "mangler"); return; }
        if (q.nord == null || nveCelle(q) !== c) { S.nve.delete(c); return; }
        const ny = {};
        for (const t of VIND) { const f = d.filer[t]; if (!f || !Array.isArray(f.Data)) { S.nve.set(c, "feil"); return; }
          ny[t] = { Theme: f.Theme, StartDate: f.StartDate, NoDataValue: f.NoDataValue, X: q.ost, Y: q.nord, Altitude: f.Altitude, Data: f.Data }; }
        S.nve.set(c, { hentet: d.hentet, celle: d.celle });
        A.endre({ "temaer.vind.filer": ny });
      })
      .catch(() => S.nve.set(c, "feil"))
      .then(() => vis());
  }
  function visBestilling(el, p, mangler) {
    const auto = el.querySelector(".nve-auto"), best = el.querySelector(".bestill");
    if (!auto || !best) return;
    if (!DATAROT || p.nord == null) { auto.textContent = DATAROT ? "" : "Bestilt NVE-vind kan bare lastes når verktøyet er åpnet fra nettadressen, ikke fra en lokal fil."; best.hidden = true; return; }
    const c = nveCelle(p);
    if (mangler && !S.nve.has(c)) hentBestiltVind(p);
    const st = S.nve.get(c);
    el.querySelector(".bestill-n").textContent = String(p.nord);
    el.querySelector(".bestill-e").textContent = String(p.ost);
    best.hidden = !(mangler && (st === "mangler" || st === "feil"));
    auto.textContent = st === "henter" ? "Ser etter bestilt NVE-vind for punktet …"
      : st === "feil" ? "Kunne ikke lese bestilt NVE-vind. Prøv «Sjekk på nytt» eller legg inn filene selv."
      : st && typeof st === "object" && !mangler ? `NVE-vind for cellen er lastet automatisk (hentet fra NVE ${String(st.hentet || "").slice(0, 10)}, seNorge-celle ${c}).`
      : st === "fjernet" ? "Bestilt NVE-vind er fjernet for punktet. Trykk «Sjekk på nytt» for å laste den igjen."
      : "";
    if (st === "fjernet" && mangler) best.hidden = false;
  }

  function visVind(k, p) {
    const el = k.el, filer = vindFiler(p), mangler = VIND.filter(t => !filer[t]), m = el.querySelector(".vind-status");
    visBestilling(el, p, mangler.length > 0);
    const sig = JSON.stringify([p.nord, p.ost, VIND.map(t => !!filer[t]), m.dataset.melding || ""]);
    if (sig === k.sigData) return;
    k.sigData = sig;
    el.querySelector(".lenker").innerHTML = VIND.map(t => `<li class="${filer[t] ? "ok" : "nei"}"><a href="${esc(gtsUrl(p, t))}" target="_blank" rel="noopener">${VIND_NAVN[t]}</a> <span class="liten">${t}${filer[t] ? " – lagt inn" : ""}</span></li>`).join("");
    const status = mangler.length === VIND.length ? "Vinddata er ikke lagt inn."
      : mangler.length ? `Vinddata er ikke lagt inn: mangler ${mangler.map(t => VIND_NAVN[t]).join(", ")}.`
      : `Vinddata er lagt inn for N ${fmt(p.nord)} Ø ${fmt(p.ost)} (${VIND.length} filer).`;
    m.textContent = [m.dataset.melding, status].filter(Boolean).join(" ");
    el.querySelector("button.fjern-vind").hidden = mangler.length === VIND.length;
  }

  // ---- skredhendelser: dato og merknad (som skredhendelser i versjon 1)
  function kobleHendelser(k) {
    const el = k.el;
    el.querySelector("button.h-legg").addEventListener("click", () => {
      const d = el.querySelector(".h-dato").value, merk = el.querySelector(".h-merk").value.trim();
      el.querySelector(".h-melding").textContent = /^\d{4}-\d{2}-\d{2}$/.test(d) ? "" : "Velg en dato.";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      const liste = (temaData(A.prosjekt(), "hendelser").liste || []).filter(h => h.dato !== d).concat([{ dato: d, merk }]).sort((a, b) => a.dato < b.dato ? -1 : 1);
      el.querySelector(".h-merk").value = "";
      A.endre({ "temaer.hendelser.liste": liste });
    });
    el.querySelector(".hendelsesliste").addEventListener("click", e => {
      const b = e.target.closest("button.h-slett");
      if (b) A.endre({ "temaer.hendelser.liste": (temaData(A.prosjekt(), "hendelser").liste || []).filter(h => h.dato !== b.dataset.dato) });
    });
  }
  function visHendelser(k, p) {
    const liste = temaData(p, "hendelser").liste || [], sig = JSON.stringify(liste);
    if (sig === k.sigData) return;
    k.sigData = sig;
    k.el.querySelector(".hendelsesliste").innerHTML = liste.length
      ? liste.map(h => `<li><span>${esc(datoTekst(h.dato))}${h.merk ? ` – ${esc(h.merk)}` : ""}</span> <button type="button" class="h-slett" data-dato="${esc(h.dato)}">Slett</button></li>`).join("")
      : `<li class="liten">Ingen hendelser lagt inn.</li>`;
  }

  // ---- korttid: felt fra registeret
  function kobleFelt(k, p) {
    const f = temaData(p, k.id).felt || {};
    k.el.querySelectorAll("input[data-felt]").forEach(inp => {
      const def = k.t.felt.find(x => x.id === inp.dataset.felt), v = f[def.id];
      inp.value = v == null ? "" : def.type === "tall" ? String(v).replace(".", ",") : String(v);
      inp.addEventListener("input", () => {
        const ny = Object.assign({}, temaData(A.prosjekt(), k.id).felt || {}), feil = [];
        for (const d of k.t.felt) {
          const e = k.el.querySelector(`input[data-felt="${d.id}"]`), s = e.value.trim();
          if (d.type === "tall") { const x = lesDesimal(s); ny[d.id] = x; if (s && x === null) feil.push(`Skriv ${d.etikett.toLowerCase()} som tall.`); }
          else ny[d.id] = s;
        }
        k.el.querySelector(".felt-melding").textContent = feil.join(" ");
        A.endre({ [`temaer.${k.id}.felt`]: ny }, true);
      });
    });
  }

  // ---------------------------------------------------------------- resultat: figur, fakta, tabeller og kilder
  const tabellHtml = tab => `<div class="tabbox"><table><caption>${esc(tab.tittel)}</caption><thead><tr>${tab.kolonner.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead>
    <tbody>${tab.rader.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const kildeHtml = k => `<li><a href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.tekst)}</a></li>`;

  // Plotly tegner ferdig asynkront; figurene ryddes først når tegningen er ferdig (ellers feiler Plotly internt).
  function rensPlott(k) {
    const gamle = k.plott;
    k.plott = [];
    if (root.Plotly && gamle.length) k.tegnet.then(() => gamle.forEach(el => { try { root.Plotly.purge(el); } catch (e) {} }));
  }
  // Et fast nummer per objekt, så signaturen endres bare når dataene temaet bygger på, er byttet ut.
  const IDER = new WeakMap();
  let nesteId = 1;
  const idAv = o => { if (!o) return 0; if (!IDER.has(o)) IDER.set(o, nesteId++); return IDER.get(o); };
  function visResultat(k, p, st) {
    const t = k.t, behov = venter(t, p);
    const H = A.henting(), krever = t.krever || [], vk = varselKilder(t, p), brukerKommune = krever.includes("varsler") || k.id === "framtid";
    const sig = behov ? "venter|" + behov.replace(/\d+ %/, "") : JSON.stringify([
      krever.some(x => MET_VAR.has(x)) || k.id === "framtid" ? idAv(A.metKlar()) : 0,
      vk.length && H && H.varsler ? [vk.map(x => idAv(H.varsler[x])), vk.map(x => (H.varsler.feil || {})[x] || ""), (H.varsler.feil || {}).alle || ""] : 0,
      brukerKommune ? [!!S.komm, !!S.kss] : 0,
      p.nord, p.ost, p.navn, p.skredtyper, p.krav, p.losne.hFra, p.losne.hTil, p.losne.celler, st.forventning, st.hoppetOver,
      st.felt || null, st.liste || null, k.id === "vind" ? VIND.map(x => vindFiler(p)[x] ? vindFiler(p)[x].Data.length : 0) : null,
      ["vind", "doegnnedbor", "snodybde"].includes(k.id) && S.frost ? S.frost.hentet : 0]);
    if (behov) {
      const v = k.resultat.querySelector(".venter");
      if (v && k.sig === sig) v.textContent = behov;           // bare prosenten er endret
      else { rensPlott(k); k.resultat.innerHTML = `<p class="venter">${esc(behov)}</p>`; }
      k.sig = sig;
      return;
    }
    if (sig === k.sig) return;
    k.sig = sig;
    let r;
    try { r = Tem.byggTema(k.id, ctxFor(p, k.id)); }
    catch (e) { rensPlott(k); k.resultat.innerHTML = `<p class="feil">Figur og fakta kunne ikke lages for temaet: ${esc(e.message || e)}</p>`; return; }
    const forv = forventningTekst(t, st, r);
    rensPlott(k);
    k.resultat.innerHTML = (r.figurer.length ? `<div class="figurer n${Math.min(r.figurer.length, 3)}">${r.figurer.map((f, i) => `<div class="plot" data-fig="${i}"></div>`).join("")}</div>` : "")
      + (forv ? `<p class="sammenlign">${esc(forv)}</p>` : "")
      + `<h4>Fakta</h4><ul class="fakta">${r.fakta.map(s => `<li>${esc(s)}</li>`).join("")}</ul>`
      + r.tabeller.map(tabellHtml).join("")
      + `<h4>Kilder</h4><ul class="kilder">${r.kilder.map(kildeHtml).join("")}</ul>`;
    if (root.Plotly) {
      const tegning = [];
      k.resultat.querySelectorAll(".plot").forEach(el => {
        const f = r.figurer[+el.dataset.fig];
        tegning.push(Promise.resolve(root.Plotly.newPlot(el, f.data, f.layout, PLOTLY)).catch(() => {}));
        k.plott.push(el);
      });
      k.tegnet = Promise.all(tegning);
    }
  }

  // Forventningen sammen med det figuren viser (r = null: bare forventningen). Tom tekst når temaet ikke har noe å vise.
  function forventningTekst(t, st, r) {
    if (t.sammenlign) {
      const s = t.sammenlign(st.hoppetOver ? null : st.forventning, r);
      return st.hoppetOver ? s.replace(/^Forventning før analysen: ikke gitt\./, "Forventningen ble hoppet over.") : s;
    }
    return st.hoppetOver ? "Forventningen ble hoppet over." : "";
  }

  function oppdaterKort(k, p, aktivViaTilvalg) {
    const t = k.t, st = temaData(p, k.id), status = T.temaStatus(p, k.id), vist = !!st.vist;
    k.status.textContent = STATUS[status] + (st.hoppetOver ? " · forventning hoppet over" : "");
    k.status.dataset.status = status;
    k.el.dataset.status = status;
    if (k.forv) {
      k.forv.disabled = vist;                                 // låst når resultatet er vist, men kan leses
      if (st.hoppetOver && k.forv.value) k.forv.value = "";   // hoppet over: ingen forventning vises
    }
    if (t.forventning) k.el.querySelector(".spm").textContent = t.forventning.sporsmaal.replace(/\bT år\b/, `T = ${fmt(p.krav && tall(p.krav.T) ? p.krav.T : 100)} år`)
      + (p.krav ? "" : " (sikkerhetskrav er ikke valgt, T = 100 år)");
    const behov = venter(t, p), harForv = !t.forventning || (st.forventning != null && st.forventning !== "");
    k.vis.hidden = vist;
    if (k.hopp) { k.hopp.hidden = vist; k.hopp.disabled = !!behov; }
    k.vis.disabled = !harForv || !!behov;
    const ny = utdatert(t, p);                              // meldingen står i feilboksen med knapp, ikke også her
    k.hjelp.textContent = vist || ny ? "" : behov || (!harForv ? "Svar på spørsmålet før figur og fakta vises, eller hopp over forventningen." : "");
    k.fjern.hidden = !aktivViaTilvalg;
    // feil per kilde (Review 3)
    // data hentet for et annet punkt eller andre skredtyper: melding og knapp for ny henting i stedet for feil fra den hentingen
    const feil = ny ? [] : feilFor(t, p), sigFeil = JSON.stringify([ny, feil]);
    if (sigFeil !== k.sigFeil) {
      k.sigFeil = sigFeil;
      k.feilboks.innerHTML = ny ? `<p class="utdatert">${esc(ny)} <button type="button" class="hent-nye">Hent data for de nye valgene</button></p>` : feil.map(f => f.henter
        ? `<p class="hentet-igjen">Henter ${esc(KILDENAVN[f.kilde])} på nytt …</p>`
        : `<p class="feil">Kunne ikke hente ${esc(KILDENAVN[f.kilde])}. Prøv igjen. <button type="button" class="prov-igjen" data-kilde="${f.kilde}">Hent på nytt</button></p>`).join("");
    }
    if (k.id === "vind") visVind(k, p);
    if (k.id === "hendelser") visHendelser(k, p);
    k.resultat.hidden = !vist;
    k.vboks.hidden = !vist;
    if (vist) visResultat(k, p, st);
  }

  // ---------------------------------------------------------------- statuslinje, flere temaer og kilder
  function visStatuslinje(p, aktive) {
    const tell = { vurdert: 0, paabegynt: 0, ikke: 0 };
    for (const id of aktive) {
      const s = T.temaStatus(p, id);
      if (s === "vurdert") tell.vurdert++; else if (s === "ikke_startet") tell.ikke++; else tell.paabegynt++;
    }
    $("statustekst").textContent = `${tell.vurdert} av ${aktive.length} temaer vurdert · ${tell.paabegynt} påbegynt · ${tell.ikke} ikke startet`;
  }
  function visFlere(p, aktive) {
    const valg = Tem.REGISTER.filter(t => !aktive.includes(t.id) && p.skredtyper.some(st => t.skredtyper[st] === "valg"));
    const sig = valg.map(t => t.id).join() + "|" + p.skredtyper.join();
    if (sig === S.sigFlere) return;
    S.sigFlere = sig;
    $("flere-temaer").hidden = !valg.length;
    $("flere-liste").innerHTML = valg.map(t => {
      const typer = p.skredtyper.filter(st => t.skredtyper[st] === "valg").map(st => SKREDNAVN[st]);
      return `<li><span>${esc(t.tittel)} <span class="liten">(kan velges til for ${esc(typer.join(", "))})</span></span> <button type="button" class="legg-til" data-tema="${t.id}">Legg til</button></li>`;
    }).join("");
  }
  function visKilder(p, aktive) {
    const sig = JSON.stringify([aktive, p.skredtyper, p.krav]);
    if (sig === S.sigKilder) return;
    S.sigKilder = sig;
    const sett = new Set(), liste = [];
    for (const id of aktive) {
      let k = [];
      try { k = Tem.byggTema(id, { prosjekt: p, na: new Date() }).kilder; } catch (e) {}
      for (const x of k) if (!sett.has(x.url + x.tekst)) { sett.add(x.url + x.tekst); liste.push(x); }
    }
    liste.push(Tem.KILDE.kartverket);                        // kartet brukes alltid (punkt og cellevalg)
    $("kildeliste").innerHTML = liste.map(kildeHtml).join("");
  }

  // ---------------------------------------------------------------- hovedvisning
  function vis() {
    if (!A) return;
    const p = A.prosjekt(), synlig = A.synlig();
    for (const id of ["temaer", "statuslinje", "kilder"]) $(id).hidden = !synlig;
    if (p.id !== S.pid) {                                    // nytt prosjekt: bygg kortene på nytt fra lagret tilstand
      for (const k of S.kort.values()) { rensPlott(k); k.el.remove(); }
      S.kort.clear(); S.pid = p.id; S.sigKilder = ""; S.sigFlere = "";
    }
    if (!synlig) return;
    const aktive = T.aktiveTemaer(p, Tem.REGISTER), std = new Set(T.aktiveTemaer(Object.assign({}, p, { tilvalg: [] }), Tem.REGISTER));
    for (const [id, k] of S.kort) if (!aktive.includes(id)) { rensPlott(k); k.el.remove(); S.kort.delete(id); }
    const liste = $("kortliste");
    aktive.forEach((id, i) => {
      let k = S.kort.get(id);
      if (!k) { k = lagKort(id, p); S.kort.set(id, k); }
      if (liste.children[i] !== k.el) liste.insertBefore(k.el, liste.children[i] || null);
      oppdaterKort(k, p, !std.has(id));
    });
    visFlere(p, aktive);
    visStatuslinje(p, aktive);
    visKilder(p, aktive);
  }

  function init(app) {
    A = app;
    $("flere-liste").addEventListener("click", e => {
      const b = e.target.closest("button.legg-til");
      if (!b) return;
      const p = A.prosjekt();
      if (!(p.tilvalg || []).includes(b.dataset.tema)) A.endre({ tilvalg: [...(p.tilvalg || []), b.dataset.tema] });
    });
    $("eksporter-alt").addEventListener("click", () => document.dispatchEvent(new CustomEvent("avk2-eksporter", { detail: { temaer: "alle" } })));
    document.addEventListener("avk2-data", () => vis());
    // kommunegrenser og klimaprofiler (innebygd fra versjon 1) for varsler og framtidig klima
    Promise.resolve(A.kommuner()).then(k => { S.komm = k; vis(); }).catch(() => {});
    if (root.AVK2_KSS_GZ) V.lastKommuner(root.AVK2_KSS_GZ).then(k => { S.kss = k; vis(); }).catch(() => {});
    // værstasjoner fra MET Frost (oppdateres månedlig av GitHub Actions)
    if (DATAROT) fetch(`${DATAROT}frost/stasjoner.json`, { cache: "no-cache" }).then(r => r.ok ? r.json() : null)
      .then(d => { if (d && Array.isArray(d.stasjoner)) { S.frost = d; S.naermest = { nokkel: null, verdi: null }; vis(); } }).catch(() => {});
  }

  // Kalles når et prosjekt åpnes (også en fil med samme id): kortene bygges på nytt fra prosjektets tilstand.
  function nullstill() { S.pid = null; }

  // ctxFor, forventningTekst, venter og utdatert brukes også av Word-eksporten, så dokumentet viser de samme tallene som kortene.
  const api = { init, vis, nullstill, ctxFor, forventningTekst, venter, utdatert };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKKort = api;
})(typeof self !== "undefined" ? self : this);
