const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const Tm = require("../src/temaer.js");
const T = require("../src/tilstand.js");
const motor = require("../src/motor.js");
const V = require("../src/varsler.js");

const IDER = ["nysno3", "snodybde", "vind", "doegnnedbor", "terskel", "korttid", "vannpaasno", "nysnoregn", "aarstid", "regionale", "varsler", "frysetine", "hendelser", "framtid"];

// ---- testdata: MET-punktserie for testcellen (qtt/qsw) og testpunktet fra versjon 1 (NVE, med vind)
function lastMet() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, "fikstur", "met_testcelle.json"), "utf8"));
  const serier = {};
  for (const [k, a] of Object.entries(d.serier)) serier[k] = Float32Array.from(a, v => (v === null ? NaN : v));
  const celle = { di: 0, dj: 0, alt: d.alt, serier };
  return { t0: Date.UTC(1958, 0, 1), dager: d.dager, ci: d.ci, cj: d.cj, radius: 0, celler: [celle], punkt: celle };
}
const MET = lastMet();
const AVK2_TESTPUNKT = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "testpunkt.json"), "utf8"));
const MOTOR = motor.analyser(AVK2_TESTPUNKT.themes);
const KSS = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "..", "data", "kss.json.gz"))).toString("utf8"));
const KOMM = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "..", "data", "kommuner.json.gz"))).toString("utf8"));
const KOMMUNENR = V.finnKommunenr(6870000, 262000, KOMM);

const VARSLER = {
  feil: {},
  jord: { perAar: { 2019: { 2: 4, 3: 1, 4: 0 }, 2020: { 2: 6, 3: 0, 4: 0 } }, manglende: ["2015", "2016-03-02"] },
  met: { perAar: { 2020: { rain: { gul: 2, oransje: 1, rod: 0 }, rainFlood: { gul: 1, oransje: 0, rod: 0 } } },
    terskler: [{ event: "rain", nivaa: "gul", mm: 60, timer: 24, n: 14 }, { event: "rain", nivaa: "oransje", mm: 90, timer: 24, n: 1 }], fra: "2019-01", manglende: [] },
  sno: { perVinter: { 2020: 3, 2023: 1 }, totalt: 4, manglende: ["3015:2012/13", "3015:2013/14"], utenforRegion: false },
};
const NA = new Date(2026, 11, 15);

function prosjekt(skredtyper = ["sno", "sorpe", "jord", "stein"]) {
  let p = T.nyttProsjekt({ navn: "Test", nord: 6870000, ost: 262000 });
  p = T.oppdater(p, "skredtyper", skredtyper);
  p = T.oppdater(p, "krav", { kilde: "TEK17", klasse: "S2", T: 1000 });
  p = T.oppdater(p, "losne.hFra", 800);
  p = T.oppdater(p, "losne.hTil", 1100);
  p = T.oppdater(p, "losne.celler", [{ i: MET.ci, j: MET.cj }]);
  p = T.oppdater(p, "temaer.korttid", { felt: { ivfMm: 25.4, varighetTimer: 3, T: 200, stasjon: "Testby" } });
  p = T.oppdater(p, "temaer.hendelser", { liste: [{ dato: "2020-02-10", merk: "Testskred" }, { dato: "1958-01-02" }] });
  return p;
}
const ctx = (over = {}) => Object.assign({ met: MET, varsler: VARSLER, prosjekt: prosjekt(), motorRes: MOTOR,
  klimaprofil: Tm.klimaprofilFor(KSS, KOMMUNENR), kommunenr: KOMMUNENR, na: NA }, over);

const tekstAv = r => JSON.stringify({ fakta: r.fakta, tabeller: r.tabeller });
function sjekkResultat(id, r) {
  assert.ok(Array.isArray(r.fakta) && r.fakta.length > 0, `${id}: fakta`);
  assert.deepStrictEqual(Tm.sjekkFakta(r.fakta), [], `${id}: faktaregelen`);
  assert.ok(r.kilder.some(k => /^https:\/\//.test(k.url)), `${id}: kilde med https`);
  assert.ok(r.kilder.every(k => /^https:\/\//.test(k.url) && k.tekst), `${id}: alle kilder har https-lenke og tekst`);
  const s = tekstAv(r);
  const feil = /undefined|NaN|[[,:]null[,\]}]/;
  assert.ok(!feil.test(s), `${id}: ingen undefined/NaN/null i tekst eller tabeller: ${s.match(/.{0,60}(undefined|NaN|[[,:]null[,\]}]).{0,20}/)}`);
  for (const t of r.tabeller) {
    assert.ok(t.tittel && Array.isArray(t.kolonner) && Array.isArray(t.rader), `${id}: tabellform`);
    for (const rad of t.rader) assert.strictEqual(rad.length, t.kolonner.length, `${id}: radlengde i «${t.tittel}»`);
  }
  for (const f of r.figurer) assert.ok(f.id && Array.isArray(f.data) && f.layout, `${id}: figurform`);
  assert.ok(!/undefined|NaN/.test(JSON.stringify(r.figurer.map(f => f.layout))), `${id}: ingen undefined/NaN i figurtekst`);
}

test("REGISTER har 14 temaer med id-ene i spec-rekkefølge", () => {
  assert.deepStrictEqual(Tm.REGISTER.map(t => t.id), IDER);
  for (const t of Tm.REGISTER) {
    assert.ok(t.tittel && t.skredtyper && Array.isArray(t.krever), t.id);
    for (const v of Object.values(t.skredtyper)) assert.ok(v === "std" || v === "valg", t.id);
    if (t.forventning) assert.ok(["valg", "tall", "tekst"].includes(t.forventning.type) && t.forventning.sporsmaal, t.id);
  }
  assert.strictEqual(Tm.temaFor("terskel").id, "terskel");
  assert.throws(() => Tm.temaFor("finnes-ikke"));
});

test("forventningsspørsmål som i spec kap. 6", () => {
  const q = id => Tm.temaFor(id).forventning && Tm.temaFor(id).forventning.sporsmaal;
  assert.strictEqual(q("nysno3"), "Hvor mange cm 3-døgns nysnø venter du for T år?");
  assert.strictEqual(q("snodybde"), "Når starter og slutter snøsesongen her?");
  assert.strictEqual(q("vind"), "Fra hvilken retning tror du snøfallet kommer?");
  assert.strictEqual(q("doegnnedbor"), "Hvor mange mm på ett døgn venter du for T år?");
  assert.strictEqual(q("terskel"), "Hvor mange døgn per år tror du overstiger terskelen?");
  assert.strictEqual(q("vannpaasno"), "Kommer de største hendelsene med regn eller med smelting?");
  assert.strictEqual(q("aarstid"), "I hvilke måneder venter du de største hendelsene?");
  assert.strictEqual(q("regionale"), "Fanger cellen opp hendelsene?");
  assert.strictEqual(q("varsler"), "Hvor ofte tror du det har vært varslet her?");
  assert.strictEqual(q("frysetine"), "Hvor mange nullgradspasseringer venter du per år?");
  assert.strictEqual(q("framtid"), "Hvilken endring tror du betyr mest for denne skredtypen her?");
  for (const id of ["korttid", "nysnoregn", "hendelser"]) assert.strictEqual(Tm.temaFor(id).forventning, null);
});

test("aktiveTemaer med jord gir de seks standardtemaene", () => {
  const p = T.oppdater(T.nyttProsjekt({ nord: 1, ost: 1 }), "skredtyper", ["jord"]);
  assert.deepStrictEqual(T.aktiveTemaer(p, Tm.REGISTER), ["doegnnedbor", "terskel", "korttid", "aarstid", "varsler", "framtid"]);
  const s = T.oppdater(p, "skredtyper", ["sno"]);
  assert.deepStrictEqual(T.aktiveTemaer(s, Tm.REGISTER), ["nysno3", "snodybde", "vind", "varsler", "framtid"]);
  const st = T.oppdater(p, "skredtyper", ["stein"]);
  assert.deepStrictEqual(T.aktiveTemaer(st, Tm.REGISTER), ["frysetine", "framtid"]);
});

test("sjekkFakta: forbudte ord og dominerende/kritisk uten tall eller kilde", () => {
  assert.strictEqual(Tm.sjekkFakta(["Dominerende vindretning er SØ."]).length, 1);
  assert.strictEqual(Tm.sjekkFakta(["Dominerende vindretning ved snøfall er SØ (31 % av døgn med nysnø)."]).length, 0);
  assert.strictEqual(Tm.sjekkFakta(["Cellen er representativ."]).length, 1);
  assert.strictEqual(Tm.sjekkFakta(["Kritisk døgnnedbør er høy."]).length, 1);
  assert.strictEqual(Tm.sjekkFakta(["Kritisk døgnnedbør etter Sandersen mfl. (1996) er 96 mm."]).length, 0);
  for (const s of ["Verdien er tilstrekkelig.", "Vi anbefaler dette.", "Dette bør vurderes.", "Det viktigste er snø.", "En betydelig økning."])
    assert.strictEqual(Tm.sjekkFakta([s]).length, 1, s);
  assert.strictEqual(Tm.sjekkFakta(["Børsen er stengt.", "Snødybden er 50 cm."]).length, 0);
});

for (const id of IDER) {
  test(`byggTema(${id}) på testdata: fakta, kilder, ingen NaN`, () => {
    const r = Tm.byggTema(id, ctx());
    sjekkResultat(id, r);
    const t = Tm.temaFor(id);
    if (t.sammenlign) {
      const s = t.sammenlign(t.forventning.type === "tall" ? 42 : t.forventning.type === "valg" ? t.forventning.valg[0] : "Tidlig", r);
      assert.ok(/^Forventning før analysen: /.test(s) && !/undefined|NaN/.test(s), `${id}: sammenlign «${s}»`);
      assert.deepStrictEqual(Tm.sjekkFakta([s]), []);
    }
  });
}

test("figurer finnes for temaene med beregnede data", () => {
  for (const id of IDER.filter(x => x !== "korttid")) assert.ok(Tm.byggTema(id, ctx()).figurer.length > 0, id);
});

test("terskel oppgir kilde og verdi for METs gule nivå og Sandersen", () => {
  const r = Tm.byggTema("terskel", ctx());
  assert.ok(r.fakta.includes("Terskel 60 mm/24 t (METs gule nivå for regn i området, 14 varsler 2019–2026)."), r.fakta.join("\n"));
  assert.ok(r.fakta.some(f => /^Kritisk døgnnedbør etter Sandersen mfl\. \(1996\), 8 % av årsnormal .* er \d+ mm\.$/.test(f)));
  assert.ok(!r.fakta.some(f => /90 mm/.test(f) && /^Terskel/.test(f)), "oransje terskel brukes ikke som gul");
});

test("terskel: perioden for MET-varslene er den dekkede perioden fra arkivet", () => {
  const met = Object.assign({}, VARSLER.met, { dekket: { fra: "2019-01", til: "2026-04" } });
  const r = Tm.byggTema("terskel", ctx({ varsler: Object.assign({}, VARSLER, { met }) }));
  assert.ok(r.fakta.includes("Terskel 60 mm/24 t (METs gule nivå for regn i området, 14 varsler 2019-01 til 2026-04)."), r.fakta.join("\n"));
  const ingen = Tm.byggTema("terskel", ctx({ varsler: Object.assign({}, VARSLER, { met: Object.assign({}, met, { terskler: [] }) }) }));
  assert.ok(ingen.fakta.includes("Ingen MET-farevarsler på gult nivå for regn per 24 t dekker punktet i perioden 2019-01 til 2026-04."), ingen.fakta.join("\n"));
});

test("datoakser har norsk format (ikke engelske månedsnavn)", () => {
  for (const id of IDER) for (const f of Tm.byggTema(id, ctx()).figurer) {
    const xa = f.layout.xaxis || {};
    const datoer = f.data.some(d => Array.isArray(d.x) && d.x.some(x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)));
    if (datoer && !xa.ticktext) assert.strictEqual(xa.tickformat, "%d.%m.", `${f.id}: tickformat`);
  }
  const h = Tm.byggTema("hendelser", ctx()).figurer.find(f => f.id === "hendelse-2020-02-10");
  assert.ok(h, "hendelsesfigur");
  assert.strictEqual(h.layout.xaxis.tickformat, "%d.%m.");
});

test("varselkilde med feil: byggTema kaster ikke og sier at varslene ikke kunne hentes", () => {
  const v = { feil: { met: "HTTP 500", jord: "nett" }, sno: VARSLER.sno };
  const r = Tm.byggTema("varsler", ctx({ varsler: v }));
  sjekkResultat("varsler", r);
  assert.ok(r.fakta.includes("Varsler fra MET (regn og styrtregn) kunne ikke hentes."));
  assert.ok(r.fakta.includes("Varsler fra NVE (jordskred) kunne ikke hentes."));
  const t = Tm.byggTema("terskel", ctx({ varsler: v }));
  sjekkResultat("terskel", t);
  assert.ok(t.fakta.includes("Varsler fra MET kunne ikke hentes."));
});

test("varsler: utenfor snøskredregion, sammenslåing av regioner og vintre med data", () => {
  const p = prosjekt(["sno"]);
  const u = Tm.byggTema("varsler", ctx({ prosjekt: p, varsler: { feil: {}, sno: { perVinter: {}, totalt: 0, utenforRegion: true } } }));
  assert.ok(u.fakta.some(f => /^Ingen snøskredvarsling for området\./.test(f)));
  const r = Tm.byggTema("varsler", ctx({ prosjekt: p }));
  assert.ok(r.fakta.some(f => /telles én gang selv om flere varslingsregioner/.test(f)));
  assert.ok(r.fakta.includes("NVE svarte ikke for disse vintrene og varslingsregionene: 2012/13 (region 3015), 2013/14 (region 3015)."), r.fakta.join("\n"));
  assert.ok(r.fakta.some(f => /^I alt 4 døgn\. Vintre der alle varslingsregionene har data: 2014\/15, .*2026\/27\.$/.test(f)), r.fakta.join("\n"));
  assert.ok(!r.fakta.some(f => /jordskred/.test(f)), "bare snøskred når bare sno er valgt");
  const via = "Snøskredregion er funnet via kommunen punktet ligger i; en kommune kan ligge delvis i regionen.";
  assert.ok(r.fakta.includes(via), "koblingen via kommune står som fakta");
  assert.ok(u.fakta.includes(via), "også når punktet er utenfor snøskredregion");
  assert.deepStrictEqual(Tm.sjekkFakta(r.fakta), []);
});

test("nysnø fulgt av regn og vann på snø oppgir parametrene", () => {
  const n = Tm.byggTema("nysnoregn", ctx()).fakta.join(" ");
  for (const s of ["20 mm", "10 mm", "3 døgn", "tg > 0 °C", "første døgn som oppfyller kriteriet"]) assert.ok(n.includes(s), s);
  const v = Tm.byggTema("vannpaasno", ctx()).fakta.join(" ");
  assert.ok(/I \d+ av \d+ vinterår er årsmaks for 3 døgn 0 mm, det vil si ingen døgn med sd ≥ 5 cm/.test(v), v);
  assert.ok(v.includes("sluttdatoen"));
  const a = Tm.byggTema("aarstid", ctx()).fakta.join(" ");
  assert.ok(a.includes("sluttdato for 3-døgnsperioden"));
});

test("aarsnormal som ikke kan beregnes gir tekst, ikke NaN", () => {
  // serie som slutter 1990: ingen år i normalperioden
  const kort = Object.assign({}, MET, { dager: 33 * 365 + 8 });
  const s = {}; for (const [k, a] of Object.entries(MET.punkt.serier)) s[k] = a.slice(0, kort.dager);
  const c = { di: 0, dj: 0, alt: MET.punkt.alt, serier: s };
  Object.assign(kort, { punkt: c, celler: [c] });
  for (const id of ["terskel", "doegnnedbor"]) {
    const r = Tm.byggTema(id, ctx({ met: kort }));
    sjekkResultat(id, r);
    assert.ok(r.fakta.some(f => /kan ikke beregnes/.test(f)), id);
  }
});

test("regionale viser bare 1979, 1981 og 2010 og bare når de finnes", () => {
  const r = Tm.byggTema("regionale", ctx());
  const tab = r.tabeller[0];
  assert.deepStrictEqual(tab.rader.map(x => x[0]), ["1978/79", "1980/81", "2009/10"]);
  assert.ok(r.fakta.includes("Regionale sørpeskredhendelser er registrert i 1979 på Vestlandet, i 1981 i Nord-Norge og i 2010 i Nord-Norge (Jaedicke mfl. 2022, kap. 3.1)."));
  assert.ok(r.fakta.includes("Rangeringen bruker vinteråret som slutter i hendelsesåret (1978/79, 1980/81, 2009/10)."));
  const kort = Object.assign({}, MET, { dager: 24 * 365 + 6 });   // 1958–1981
  const s = {}; for (const [k, a] of Object.entries(MET.punkt.serier)) s[k] = a.slice(0, kort.dager);
  const c = { di: 0, dj: 0, alt: MET.punkt.alt, serier: s };
  Object.assign(kort, { punkt: c, celler: [c] });
  const k = Tm.byggTema("regionale", ctx({ met: kort }));
  sjekkResultat("regionale", k);
  assert.deepStrictEqual(k.tabeller[0].rader.map(x => x[0]), ["1978/79", "1980/81"]);
  assert.ok(k.fakta.some(f => /2009\/10 finnes ikke i serien/.test(f)));
});

test("korttid gjentar verdiene og lenker til IVF-kurvene", () => {
  const r = Tm.byggTema("korttid", ctx());
  assert.ok(r.fakta.some(f => f.includes("25,4 mm på 3 t for returperiode 200 år, stasjon Testby")));
  assert.ok(r.kilder.some(k => k.url === "https://klimaservicesenter.no/kss/vrf"));
  const tom = Tm.byggTema("korttid", ctx({ prosjekt: T.nyttProsjekt({ nord: 1, ost: 1 }) }));
  assert.ok(tom.fakta.includes("IVF-verdi er ikke lagt inn."));
});

test("framtid: klimaprofil, og Jaedicke mfl. (2022) bare med sorpe", () => {
  const med = Tm.byggTema("framtid", ctx());
  assert.ok(med.kilder.some(k => /Jaedicke/.test(k.tekst)));
  assert.ok(med.fakta.some(f => /^Utdrag av tabell 2-1 i Jaedicke mfl\. \(2022\)/.test(f)));
  for (const rad of ["Terreng: økende", "Vegetasjon: reduserende", "Vær: reduserende", "Snødekke: reduserende"])
    assert.ok(med.fakta.some(f => f.startsWith(rad) && f.endsWith("(Jaedicke mfl. 2022, tabell 2-1).")), rad);
  assert.ok(!/tele/i.test(med.fakta.join(" ")), "ingen tekst om tele");
  assert.ok(!med.fakta.some(f => /lenke under\)\.$/.test(f) && /tabell 2-1/.test(f)), "ingen ren henvisning");
  assert.ok(med.fakta.some(f => /^Klimaprofilen for .+ kommune/.test(f)));
  const uten = Tm.byggTema("framtid", ctx({ prosjekt: prosjekt(["jord"]) }));
  assert.ok(!uten.kilder.some(k => /Jaedicke/.test(k.tekst)));
  assert.ok(!uten.fakta.some(f => /tabell 2-1/.test(f)));
  const ingen = Tm.byggTema("framtid", ctx({ klimaprofil: null }));
  sjekkResultat("framtid", ingen);
});

test("framtid: høydebåndet leses fra klimaprofilen, ikke fastkodet (Hemsedal 3326, Haugesund 1106)", () => {
  const hem = Tm.byggTema("framtid", ctx({ klimaprofil: Tm.klimaprofilFor(KSS, "3326"), kommunenr: "3326" }));
  sjekkResultat("framtid", hem);
  const tH = tekstAv(hem);
  assert.ok(!/0–300 moh/.test(tH), "ikke 0–300 moh. for Hemsedal");
  assert.ok(!/SSP/.test(tH), "ingen SSP-betegnelse");
  assert.ok(/600–900 moh\./.test(tH), "600–900 moh. fra klimaprofilen");
  assert.ok(hem.fakta[0].includes("høyt utslippsscenario"));
  const tab = hem.tabeller.find(t => /^Klimaindekser/.test(t.tittel));
  assert.ok(tab, "indekstabell");
  const topp = tab.rader.find(r => /topptur/i.test(r[0]));
  if (topp) assert.ok(/900–1200 moh\./.test(topp[0]), "eget høydebånd for topptursesongen: " + topp[0]);
  const hau = Tm.byggTema("framtid", ctx({ klimaprofil: Tm.klimaprofilFor(KSS, "1106"), kommunenr: "1106" }));
  sjekkResultat("framtid", hau);
  const tHa = tekstAv(hau);
  assert.ok(!/arealet [\d–]+ moh\.|\d+–\d+ moh\./.test(tHa), "ingen høydeangivelse når profilen ikke har den");
  assert.ok(!/SSP/.test(tHa));
});

test("temaer uten data kaster ikke", () => {
  for (const id of IDER) {
    const r = Tm.byggTema(id, { prosjekt: prosjekt() });
    assert.ok(r.fakta.length > 0, id);
    assert.deepStrictEqual(Tm.sjekkFakta(r.fakta), [], id);
    assert.ok(r.kilder.some(k => /^https:\/\//.test(k.url)), id);
  }
});

test("flere valgte celler gir døgnsnitt og oppgir det", () => {
  const c2 = { di: 1, dj: 0, alt: 1000, serier: MET.punkt.serier };
  const met = Object.assign({}, MET, { celler: [MET.punkt, c2] });
  const p = T.oppdater(prosjekt(), "losne.celler", [{ i: MET.ci, j: MET.cj }, { i: MET.ci + 1, j: MET.cj }]);
  const r = Tm.byggTema("frysetine", ctx({ met, prosjekt: p }));
  assert.ok(r.fakta[0].startsWith("Seriene er døgnsnitt av de 2 valgte cellene"), r.fakta[0]);
});

test("vind skriver kriteriet for retningen med størst andel", () => {
  const r = Tm.byggTema("vind", ctx());
  assert.ok(r.fakta.some(f => /^Retningen med størst andel av nysnømengden er [A-ZØ]+ \(\d+ % av nysnømengden, .*\), med 8 sektorer\.$/.test(f)), r.fakta.join("\n"));
});

test("vannpaasno: ingen dupliserte kolonneoverskrifter, heller ikke med T = 100", () => {
  for (const T100 of [true, false]) {
    const p = T100 ? T.oppdater(prosjekt(), "krav", { kilde: "TEK17", klasse: "S1", T: 100 }) : prosjekt();
    for (const t of Tm.byggTema("vannpaasno", ctx({ prosjekt: p })).tabeller) assert.strictEqual(new Set(t.kolonner).size, t.kolonner.length, t.kolonner.join(" / "));
  }
});

test("nysnoregn: tekst, tabell og figur dekker samme vinterår", () => {
  const r = Tm.byggTema("nysnoregn", ctx());
  const m = r.fakta.map(f => /^Det er (\d+) hendelser i vinterårene 1958\/59–2024\/25 \(1\. september 1958 til 31\. august 2025, 67 vinterår\)/.exec(f)).find(Boolean);
  assert.ok(m, r.fakta.join("\n"));
  const fig = r.figurer.find(f => f.id === "nysnoregn-aar");
  assert.strictEqual(fig.data[0].x[0], 1959);
  assert.strictEqual(fig.data[0].x[fig.data[0].x.length - 1], 2025);
  assert.strictEqual(fig.data[0].y.reduce((a, b) => a + b, 0), +m[1]);
  assert.ok(r.tabeller[0].rader.length <= +m[1]);
});

test("nysno3 og vind sier hvilke celler motorRes er beregnet fra (punktets celle, én celle eller døgnsnitt)", () => {
  const nabo = Object.assign({}, MET.punkt, { di: 1, dj: 0, alt: MET.punkt.alt + 20 });
  const met2 = Object.assign({}, MET, { celler: [MET.punkt, nabo] });
  const to = T.oppdater(prosjekt(), "losne.celler", [{ i: MET.ci, j: MET.cj }, { i: MET.ci + 1, j: MET.cj }]);
  const r2 = Tm.byggTema("nysno3", ctx({ met: met2, prosjekt: to }));
  assert.match(r2.fakta[0], /døgnsnitt av de 2 valgte cellene/);
  assert.ok(r2.fakta.some(f => /fra snitthøyden for de valgte cellene \(/.test(f)), "høydekorreksjonen skal gjelde snitthøyden");
  assert.ok(!r2.fakta.some(f => /i cellen på/.test(f)));
  const ingen = T.oppdater(prosjekt(), "losne.celler", []);
  assert.match(Tm.byggTema("nysno3", ctx({ prosjekt: ingen })).fakta[0], /punktets celle/);
  assert.match(Tm.byggTema("vind", ctx({ prosjekt: ingen })).fakta[0], /punktets celle/);
  assert.match(Tm.byggTema("vind", ctx({ met: met2, prosjekt: to })).fakta[0], /døgnsnitt av de 2 valgte cellene/);
  for (const r of [r2, Tm.byggTema("vind", ctx({ met: met2, prosjekt: to }))]) assert.deepStrictEqual(Tm.sjekkFakta(r.fakta), []);
});

test("Kartverket (bakgrunnskartet) finnes som kilde med https-lenke", () => {
  assert.match(Tm.KILDE.kartverket.url, /^https:\/\//);
  assert.match(Tm.KILDE.kartverket.tekst, /^Kartverket\./);
});

test('værstasjoner fra Frost legges til vind, snødybde og døgnnedbør, bare som fakta', () => {
  const T = require('../src/temaer.js');
  const st = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, 'fikstur', 'frost_stasjoner.json'), 'utf8')).stasjoner
    .map((s, i) => Object.assign({}, s, { avstand: 10 + i }));
  const ctx = { prosjekt: { nord: 6870000, ost: 262000, skredtyper: ['sno'], krav: null, losne: { celler: [] }, temaer: {} },
    stasjoner: { vind: st.filter(s => s.vind), nedbor: st.filter(s => s.nedbor), sno: st.filter(s => s.sno) } };
  const vind = T.byggTema('vind', ctx);
  assert.match(vind.fakta[0], /Vinddata er ikke lagt inn/);
  assert.ok(vind.fakta.some(f => /Nærmeste værstasjoner med vindmåling .*Venabu \(SN13420, 10,0 km, 930 moh\.\)/.test(f)));
  assert.strictEqual(vind.figurer.length, 1);
  assert.strictEqual(vind.figurer[0].id, 'vind-stasjon-1');
  assert.ok(vind.kilder.some(k => /Frost/.test(k.tekst)));
  const sno = T.byggTema('snodybde', ctx);
  const tab = sno.tabeller.find(t => /Målt snødybde/.test(t.tittel));
  assert.ok(tab && tab.rader.length === 2);
  const ned = T.byggTema('doegnnedbor', ctx);
  assert.ok(ned.tabeller.some(t => /Målt nedbør/.test(t.tittel)));
  for (const u of [vind, sno, ned]) assert.deepStrictEqual(T.sjekkFakta(u.fakta.join(' ')), []);
  // uten stasjoner er temaet uendret
  const uten = T.byggTema('vind', Object.assign({}, ctx, { stasjoner: null }));
  assert.deepStrictEqual(uten.fakta, ['Vinddata er ikke lagt inn.']);
});
