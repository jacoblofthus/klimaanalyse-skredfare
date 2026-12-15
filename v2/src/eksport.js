/* Word-eksport av klimakapittelet, helt eller ett tema. Myk sperre: eksport er alltid mulig, og det som ikke er
   vurdert, står som gul «[IKKE VURDERT]» og i statuslisten øverst. Faktatekst, tabeller og figurer kommer bare fra
   byggTema med samme kontekst som kortene (AVKKort.ctxFor). Tekst brukeren har skrevet, settes inn uendret.
   Hjelperne for avsnitt, gul markering, bildetekst, tabell og figur-PNG er kopiert fra rapport.js i versjon 1.
   Stiler: Overskrift 2/3 (Heading2/3) og Bildetekst (Caption), som i versjon 1. */
(function (root) {
  "use strict";
  const T = root.AVKTilstand, Tem = root.AVKTemaer;
  const tall = v => typeof v === "number" && isFinite(v);
  const fmt = (v, d = 0) => !tall(v) ? "–" : Number(v).toLocaleString("nb-NO", { minimumFractionDigits: d, maximumFractionDigits: d });

  const IKKE = "[IKKE VURDERT]";
  const IKKE_VIST = "Figur og fakta er ikke vist i verktøyet.";
  const FIGURFEIL = "Figuren kunne ikke lages.";
  const SPENNFEIL = "Spenntabellen kunne ikke lages.";
  const VENTER = "Klimadata var ikke ferdig hentet da filen ble laget.";
  const UTDATERT = "Klimadata var ikke hentet for valgte skredtyper da filen ble laget.";
  const UTDATERT_PUNKT = "Klimadata var ikke hentet for valgt punkt da filen ble laget.";
  const MAKS_FILNAVN = 120;
  const SKREDNAVN = { sno: "snøskred", sorpe: "sørpeskred", jord: "jord- og flomskred", stein: "steinsprang" };
  const VARIGHET = { "1-3t": "1–3 timer", "6-24t": "6–24 timer", "1-3d": "1–3 døgn" };

  // Tegn som ikke er tillatt i Windows-filnavn (og kontrolltegn) erstattes med _.
  const rensFilnavn = s => String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
  const punktNavn = p => `N${tall(p.nord) ? p.nord : ""}_Ø${tall(p.ost) ? p.ost : ""}`;
  function filnavn(p, temaer) {
    const liste = temaer === "alle" ? [] : Array.isArray(temaer) ? temaer : temaer ? [temaer] : [];
    const del = liste.length === 1 ? Tem.temaFor(liste[0]).tittel : "kapittel";
    const navn = rensFilnavn(`Klimaanalyse_${(p.navn || "").trim() || punktNavn(p)}_${del}`);
    return Array.from(navn).slice(0, MAKS_FILNAVN - ".docx".length).join("").trim() + ".docx";   // høyst 120 tegn
  }

  // Statusen i statuslisten: «Vurdert» eller «Ikke vurdert», og om forventningen ble hoppet over.
  function statusTekst(p, id) {
    const st = (p.temaer && p.temaer[id]) || {}, vurdert = T.temaStatus(p, id) === "vurdert";
    return (vurdert ? "Vurdert" : "Ikke vurdert") + (st.hoppetOver ? " – forventning hoppet over" : "");
  }

  // ---------------------------------------------------------------- hjelpere for Word (fra rapport.js i versjon 1)
  function wordHjelpere(X) {
    const BREDDE = 605;                                   // px ved 96 dpi = 16 cm
    let nFig = 0, nTab = 0;
    const run = (text, o = {}) => new X.TextRun(Object.assign({ text }, o));
    const gulRun = (text, o = {}) => run(text, Object.assign({ highlight: "yellow" }, o));
    // brukerens tekst: uendret, linjeskift som linjeskift i samme avsnitt
    const brukerRuns = tekst => String(tekst).split(/\r?\n/).map((l, i) => new X.TextRun(i ? { text: l, break: 1 } : { text: l }));
    const avsnitt = (children, o = {}) => new X.Paragraph(Object.assign({ children: Array.isArray(children) ? children : [run(children)], spacing: { after: 120 } }, o));
    const ledetekst = (lede, children) => avsnitt([run(lede + " ", { bold: true }), ...(typeof children === "string" ? [run(children)] : children)]);
    const H2 = t => new X.Paragraph({ heading: X.HeadingLevel.HEADING_2, children: [run(t)] });
    const H3 = t => new X.Paragraph({ heading: X.HeadingLevel.HEADING_3, keepNext: true, children: [run(t)] });
    const bildetekst = (type, tekst) => { const k = type === "Figur" ? ++nFig : ++nTab;
      return new X.Paragraph({ style: "Caption", keepNext: type === "Tabell", children: [run(type + " "), new X.SimpleField(`SEQ ${type} \\* ARABIC`, String(k)), run(". " + tekst)] }); };
    const figur = (b, tekst) => {
      const w = Math.min(BREDDE, Math.round(BREDDE * b.w / 720));
      return [new X.Paragraph({ keepNext: true, children: [new X.ImageRun({ type: "png", data: b.data, transformation: { width: w, height: Math.round(w * b.h / b.w) } })] }), bildetekst("Figur", tekst)];
    };
    const KANT = { style: X.BorderStyle.SINGLE, size: 4, color: "9AA4AA" };
    const tekstI = c => typeof c === "object" && c ? c.tekst : String(c);
    const celle = (c, o) => {
      const gulCelle = typeof c === "object" && c && c.gul;
      return new X.TableCell({ children: [new X.Paragraph({ alignment: o.v ? X.AlignmentType.LEFT : X.AlignmentType.RIGHT,
        children: [run(tekstI(c), Object.assign({ size: o.size, bold: !!o.b || !!gulCelle }, gulCelle ? { highlight: "yellow" } : {}))] })],
        shading: o.hode ? { type: X.ShadingType.CLEAR, fill: "E3E9ED", color: "auto" } : undefined, margins: { top: 30, bottom: 30, left: 70, right: 70 } });
    };
    // rader: lister av tekst eller {tekst, gul}. Første kolonne og kolonner med ord er venstrejustert, tallkolonner høyrejustert
    // (overskriften følger kolonnen). Brede tabeller får mindre skrift.
    const tabell = (hode, rader) => {
      const v = hode.map((_, i) => i === 0 || rader.some(r => /[A-Za-zæøåÆØÅ]{4,}/.test(tekstI(r[i] == null ? "" : r[i])))), size = hode.length > 6 ? 16 : 18;
      return new X.Table({ width: { size: 100, type: X.WidthType.PERCENTAGE },
        borders: { top: KANT, bottom: KANT, left: KANT, right: KANT, insideHorizontal: KANT, insideVertical: KANT },
        rows: [new X.TableRow({ tableHeader: true, children: hode.map((h, i) => celle(h, { hode: true, b: true, v: v[i], size })) }),
          ...rader.map(r => new X.TableRow({ cantSplit: true, children: r.map((c, i) => celle(c, { v: v[i], size })) }))] });
    };
    const luft = () => new X.Paragraph({ children: [], spacing: { after: 60 } });
    const lenke = k => new X.Paragraph({ bullet: { level: 0 }, spacing: { after: 60 },
      children: [new X.ExternalHyperlink({ link: k.url, children: [run(k.tekst, { style: "Hyperlink" })] })] });
    return { run, gulRun, brukerRuns, avsnitt, ledetekst, H2, H3, bildetekst, figur, tabell, luft, lenke };
  }

  // ---------------------------------------------------------------- figurer fra Plotly i lyst tema (som plotBilde i versjon 1)
  const b64u8 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function plotBilde(f) {
    if (!root.Plotly || !f || !f.data || !f.data.length) return null;
    const polar = f.data.some(d => /polar/.test(d.type || "")), w = polar ? 560 : 720, h = polar ? 480 : 400;
    const l = JSON.parse(JSON.stringify(f.layout || {}));
    l.title = { text: "" };
    if (l.margin) l.margin = Object.assign({}, l.margin, { t: Math.max(28, (l.margin.t || 46) - 30) });
    l.paper_bgcolor = "#ffffff"; l.plot_bgcolor = "#ffffff"; l.font = Object.assign({}, l.font, { size: 13, color: "#222" });
    delete l.width; delete l.height;
    const url = await root.Plotly.toImage({ data: f.data, layout: l }, { format: "png", width: w, height: h, scale: 2 });
    return { data: b64u8(url.split(",")[1]), w, h };
  }
  const rensHtml = s => String(s || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const figurTittel = (f, tema) => rensHtml(f.layout && f.layout.title && (f.layout.title.text != null ? f.layout.title.text : f.layout.title)) || tema;

  // ---------------------------------------------------------------- starttrinnene som fakta
  function starttrinn(p, W, G) {
    const ut = [], l = p.losne || {}, f = l.felt || {};
    const mangler = () => [W.gulRun(IKKE, { bold: true })];
    const bruker = t => typeof t === "string" && t.trim() ? W.brukerRuns(t) : mangler();
    ut.push(W.H3("Grunnlag for analysen"));
    const L = (lede, ok, tekst) => W.ledetekst(lede, ok ? tekst : mangler());
    ut.push(L("Punkt (UTM33, EUREF89):", tall(p.nord) && tall(p.ost), `N ${fmt(p.nord)}, Ø ${fmt(p.ost)}.`));
    ut.push(L("Skredtyper:", p.skredtyper.length > 0, `${p.skredtyper.map(s => SKREDNAVN[s] || s).join(", ")}.`));
    ut.push(L("Sikkerhetskrav:", !!p.krav, p.krav ? `${p.krav.kilde} ${p.krav.klasse}, T = ${fmt(p.krav.T)} år.` : ""));
    ut.push(W.avsnitt("T er returperioden for klimaverdien og er ikke årlig skredsannsynlighet."));
    ut.push(L("Høyde på løsneområdet:", tall(l.hFra) && tall(l.hTil), `${fmt(l.hFra)}–${fmt(l.hTil)} moh.`));
    const n = (l.celler || []).length, hc = G && G.cellehoyder;
    ut.push(L("Celler for løsneområdet:", n > 0, `${n} ${n === 1 ? "celle" : "celler"} (1 × 1 km)${hc ? `, ${fmt(hc[0])}–${fmt(hc[1])} moh` : ""}.`));
    if (G && G.forventningSpenn) ut.push(W.ledetekst("Forventning før analysen:", `${G.forventningSpenn}.`));
    if (!(G && G.spenn && G.spenn.length)) ut.push(W.avsnitt([W.gulRun(SPENNFEIL)]));
    for (const s of (G && G.spenn) || []) {
      ut.push(W.bildetekst("Tabell", s.tittel), W.tabell(s.kolonner, s.rader), W.luft());
      for (const t of s.fakta) ut.push(W.avsnitt(t));
    }
    ut.push(W.ledetekst("Begrunnelse for cellevalget:", bruker(l.begrunnelse)));
    if (p.skredtyper.includes("jord")) {
      ut.push(L("Nedbørfelt:", tall(f.arealKm2), `areal ${fmt(f.arealKm2, f.arealKm2 < 10 ? 1 : 0)} km²${tall(f.helningGrader) ? `, helning ${fmt(f.helningGrader)} grader` : ""}.`));
      ut.push(L("Nedbørvarighet:", !!VARIGHET[f.varighet], `${VARIGHET[f.varighet]}.`));
      ut.push(W.ledetekst("Begrunnelse for varigheten:", bruker(f.begrunnelse)));
    }
    return ut;
  }
  function starttrinnKilder(p, G) {
    const K = Tem.KILDE, ut = [];
    if (p.krav) ut.push(p.krav.kilde === "TEK17" ? K.tek17 : K.n200);
    if (G && G.spenn && G.spenn.length) ut.push(K.senorge);
    if (p.skredtyper.includes("jord")) ut.push(K.nve11);
    ut.push(K.kartverket);                                   // kartet brukes alltid (punkt og cellevalg)
    return ut;
  }

  // ---------------------------------------------------------------- ett tema
  async function temaDel(p, id, o, W, kilder) {
    const t = Tem.temaFor(id), st = (p.temaer && p.temaer[id]) || {}, vurdert = T.temaStatus(p, id) === "vurdert";
    const ut = [W.H3(t.tittel)];
    if (st.vist) {
      // bare temaer som er vist, bygges (og gir kilder)
      let r = null, feil = null;
      try { r = o.bygg(id); } catch (e) { feil = e; }
      if (r) kilder.push(...r.kilder);
      const ny = o.utdatert && o.utdatert(id);
      if (ny) ut.push(W.avsnitt([W.gulRun(ny === "punkt" ? UTDATERT_PUNKT : UTDATERT)]));
      else if (o.venter && o.venter(id)) ut.push(W.avsnitt([W.gulRun(VENTER)]));
      if (feil) ut.push(W.avsnitt(`Figur og fakta kunne ikke lages for temaet: ${feil.message || feil}`));
      else {
        const forv = o.forventning(t, st, r);
        if (forv) ut.push(W.avsnitt(forv, { keepNext: true }));
        // én figur som feiler (eller Plotly som mangler), stopper ikke eksporten
        for (const f of r.figurer) {
          let b = null;
          try { b = await o.bilde(f); } catch (e) { b = null; }
          ut.push(...(b ? W.figur(b, figurTittel(f, t.tittel)) : [W.avsnitt([W.gulRun(FIGURFEIL)])]));
        }
        for (const tab of r.tabeller) ut.push(W.bildetekst("Tabell", tab.tittel), W.tabell(tab.kolonner, tab.rader), W.luft());
        for (const s of r.fakta) ut.push(W.avsnitt(s));
      }
    } else {
      // figur og fakta er ikke vist: bare forventningen brukeren har gitt, og en gul merknad
      const harForv = st.forventning !== null && st.forventning !== undefined && st.forventning !== "";
      if (harForv || st.hoppetOver) { const forv = o.forventning(t, st, null); if (forv) ut.push(W.avsnitt(forv)); }
      ut.push(W.avsnitt([W.gulRun(IKKE_VIST)]));
    }
    ut.push(vurdert ? W.ledetekst("Vurdering:", W.brukerRuns(st.vurdering)) : W.ledetekst("Vurdering:", [W.gulRun(IKKE, { bold: true })]));
    return ut;
  }

  /** lagDocx(p, {temaer: string[] | "alle", bygg: id -> byggTema-resultat, forventning?, grunnlag?, bilde?}) -> Promise<Blob>
      bygg er byggTema bundet til samme kontekst som kortene (se opsjoner). Bare aktive temaer kommer med (Review 5). */
  async function lagDocx(p, o) {
    const X = root.docx;
    if (!X) throw new Error("Word-biblioteket er ikke lastet.");
    o = Object.assign({ forventning: () => "", bilde: plotBilde, grunnlag: null }, o);
    const aktive = T.aktiveTemaer(p, Tem.REGISTER);
    const valgt = o.temaer === "alle" ? null : Array.isArray(o.temaer) ? o.temaer : o.temaer ? [o.temaer] : [];
    const ider = valgt ? aktive.filter(id => valgt.includes(id)) : aktive;
    const W = wordHjelpere(X), s = [], kilder = [];
    s.push(W.H2(`Klimaanalyse – ${(p.navn || "").trim() || `N ${fmt(p.nord)}, Ø ${fmt(p.ost)}`}`));
    // statusliste øverst
    s.push(W.bildetekst("Tabell", "Status for temaene i klimaanalysen"));
    s.push(W.tabell(["Tema", "Status"], ider.map(id => {
      const txt = statusTekst(p, id);
      return [Tem.temaFor(id).tittel, { tekst: txt, gul: txt.startsWith("Ikke vurdert") }];
    })), W.luft());
    s.push(...starttrinn(p, W, o.grunnlag));
    kilder.push(...starttrinnKilder(p, o.grunnlag));
    for (const id of ider) s.push(...await temaDel(p, id, o, W, kilder));
    // kildeliste med lenker, hver kilde én gang
    s.push(W.H3("Kilder"));
    const sett = new Set();
    for (const k of kilder) if (k && k.url && !sett.has(k.url + k.tekst)) { sett.add(k.url + k.tekst); s.push(W.lenke(k)); }
    const doc = new X.Document({
      creator: "Klimaanalyse skredfare v2", title: `Klimaanalyse ${p.navn || punktNavn(p)}`, description: "Klimakapittel fra Klimaanalyse skredfare versjon 2",
      styles: { paragraphStyles: [{ id: "Caption", name: "caption", basedOn: "Normal", next: "Normal", quickFormat: true, run: { italics: true, size: 18 }, paragraph: { spacing: { before: 60, after: 200 } } }] },
      sections: [{ properties: { page: { margin: { top: 1418, bottom: 1418, left: 1418, right: 1418 } } }, children: s }] });
    return X.Packer.toBlob(doc);
  }

  // Samme kontekst og forventningstekst som kortene, og starttrinn 3 fra grensesnittet.
  function opsjoner(p) {
    const Kort = root.AVKKort, App = root.AVKApp;
    return { bygg: id => Tem.byggTema(id, Kort.ctxFor(p, id)), forventning: Kort.forventningTekst,
      grunnlag: App && App.grunnlag ? App.grunnlag(p) : null, bilde: plotBilde,
      venter: id => !!(Kort.venter && Kort.venter(Tem.temaFor(id), p)),
      // "punkt" når hentingen gjelder et annet punkt, "skredtyper" når den gjelder andre skredtyper, ellers null
      utdatert: id => { const u = Kort.utdatert && Kort.utdatert(Tem.temaFor(id), p); return u ? (/punkt/.test(u) ? "punkt" : "skredtyper") : null; } };
  }

  // ---------------------------------------------------------------- knappene (hendelsen avk2-eksporter fra kort.js)
  let opptatt = false;
  async function eksporter(temaer) {
    const st = document.getElementById("eksport-status");
    const melding = (t, feil) => { if (st) { st.textContent = t; st.className = "liten" + (feil ? " feil" : ""); } };
    if (opptatt) return;
    opptatt = true;
    try {
      const p = root.AVKApp.prosjekt(), navn = filnavn(p, temaer);
      melding("Lager Word-filen …");
      const blob = await lagDocx(p, Object.assign({ temaer }, opsjoner(p)));
      const a = document.createElement("a"), url = URL.createObjectURL(blob);
      a.href = url; a.download = navn;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      melding(`Lagret ${navn}. Gul markering viser det som ikke er vurdert.`);
    } catch (e) {
      console.error(e);
      melding("Kunne ikke lage Word-filen: " + (e.message || e), true);
    } finally { opptatt = false; }
  }
  if (typeof document !== "undefined") document.addEventListener("avk2-eksporter", e => eksporter(e.detail && e.detail.temaer));

  const api = { lagDocx, opsjoner, filnavn, statusTekst, eksporter };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKEksport = api;
})(typeof self !== "undefined" ? self : this);
