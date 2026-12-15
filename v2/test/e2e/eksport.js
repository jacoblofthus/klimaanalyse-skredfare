// Word-eksport (Task 11). Testpunktet (N 6870000 Ø 262000) med snø- og jordskred, stubbet nettverk.
// Laster ned .docx for ett tema og for hele kapittelet, pakker ut word/document.xml og sjekker statuslisten,
// gul [IKKE VURDERT], brukerens tekst uendret, kildelenker, figurer, filnavn og faktaregelen.
// Review 5: et skjult tema med vurdering kommer ikke med (tilvalg fjernet, og skredtype valgt bort).
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { svarForUrl } = require('../hjelp/dapstub');

const SIDE = 'file://' + path.resolve(__dirname, '../../index.html');
const FIK = path.resolve(__dirname, '../fikstur');
const UT = fs.mkdtempSync(path.join(os.tmpdir(), 'avk2-eksport-'));
const BEHOLD = process.env.EKSPORT_MAPPE;   // valgfri mappe der .docx-filene kopieres (for gjennomsyn i Word eller PDF)

const tilf = (...a) => { const s = Math.sin(a.reduce((x, v, i) => x + v * [12.9898, 78.233, 37.719, 4.581][i % 4], 0)) * 43758.5453; return s - Math.floor(s); };
function verdi(k, aar, t, y, x) {
  const vinter = t < 110 || t > 300;
  if (k === 'elevation') return 500 + 20 * (x % 30);
  if (k === 'rr') { const u = tilf(aar, t, y, x); return u < 0.35 ? 0 : (20 + (aar % 7) * 5 + x % 5) * u; }
  if (k === 'tg') return 4 - 10 * Math.cos(2 * Math.PI * (t - 15) / 365) + 3 * (tilf(t, aar, x) - 0.5);
  if (k === 'sd') return vinter ? 40 + 20 * tilf(aar, t) : 0;
  if (k === 'fsw') return vinter ? (5 + aar % 9) * tilf(t, aar, y, x) : 0;
  if (k === 'sdfsw') return vinter ? (8 + aar % 11) * tilf(t, aar, y, x) : 0;
  if (k === 'qtt') return 15 * tilf(aar, x, t);
  return 1;
}

async function stubNett(page) {
  await page.route(/^https?:/, r => r.abort());
  const json = fil => r => r.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FIK, fil)) });
  await page.route(/api01\.nve\.no\/.*landslide/, json('nve_jord_1865_2020.json'));
  await page.route(/api01\.nve\.no\/.*avalanche/, json('nve_sno_3015_2023-01.json'));
  await page.route(/api\.met\.no\/weatherapi\/metalerts/, json('met_2023-08.json'));
  await page.route(/thredds\.met\.no/, route => {
    const url = route.request().url(), m = /_(\d{4})\.nc/.exec(url), aar = m ? +m[1] : 0;
    return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(svarForUrl(url, (k, t, y, x) => verdi(k, aar, t, y, x))) });
  });
}

async function klikkCelle(page, di, dj) {
  const pt = await page.evaluate(([di, dj]) => {
    const p = AVKApp.prosjekt(), ci = Math.ceil(p.ost / 1000) - 1, cj = Math.ceil(p.nord / 1000) - 1;
    const c = AVKApp.kart3().latLngToContainerPoint([(cj + dj) * 1000 + 500, (ci + di) * 1000 + 500]);
    return { x: c.x, y: c.y };
  }, [di, dj]);
  const b = await page.locator('#kart-3').boundingBox();
  await page.mouse.click(b.x + pt.x, b.y + pt.y);
}

// ---------------------------------------------------------------- les .docx
const dekod = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const tekstAv = xml => [...xml.replace(/<w:br\/>/g, '<w:t>\n</w:t>').matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m => dekod(m[1])).join('');
function lesDocx(fil) {
  const unzip = (...a) => execFileSync('unzip', a, { maxBuffer: 64e6 }).toString('utf8');
  const xml = unzip('-p', fil, 'word/document.xml');
  const rels = unzip('-p', fil, 'word/_rels/document.xml.rels');
  const filer = unzip('-Z1', fil).split('\n').filter(Boolean);
  const avsnitt = [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(m => ({ xml: m[0], tekst: tekstAv(m[0]), stil: (/<w:pStyle w:val="([^"]+)"/.exec(m[0]) || [])[1] || '' }));
  const rader = [...xml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(m => [...m[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(c => tekstAv(c[0])));
  return { xml, rels, filer, avsnitt, rader, tekst: avsnitt.map(a => a.tekst).join('\n') };
}
const overskrifter = (d, stil) => d.avsnitt.filter(a => a.stil === stil).map(a => a.tekst);
// tekst i en kjøring med gul markering
const gul = d => [...d.xml.matchAll(/<w:r>((?:(?!<\/w:r>)[\s\S])*)<\/w:r>/g)].filter(m => /<w:highlight w:val="yellow"\/>/.test(m[1])).map(m => tekstAv(m[1]));
const setninger = t => t.split(/\n|(?<=\.)\s+/).map(s => s.trim()).filter(Boolean);

async function lastNed(page, klikk) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), klikk()]);
  const fil = path.join(UT, dl.suggestedFilename());
  await dl.saveAs(fil);
  if (BEHOLD) { fs.mkdirSync(BEHOLD, { recursive: true }); fs.copyFileSync(fil, path.join(BEHOLD, dl.suggestedFilename())); }
  return { navn: dl.suggestedFilename(), fil };
}

async function felles(page, d, navn) {
  assert.doesNotMatch(d.tekst, /undefined|NaN|\[object/, `${navn}: ingen undefined eller NaN`);
  assert.doesNotMatch(d.xml, /undefined|NaN/, `${navn}: ingen undefined eller NaN i XML`);
  // faktaregelen på all tekst i dokumentet (verktøyets tekst og brukerens testtekst)
  const brudd = await page.evaluate(s => AVKTemaer.sjekkFakta(s), d.avsnitt.flatMap(a => setninger(a.tekst)));
  assert.deepStrictEqual(brudd, [], `${navn}: teksten skal være fakta`);
  // statuslisten øverst: første tabell, rett etter overskriften
  assert.strictEqual(overskrifter(d, 'Heading2').length, 1, `${navn}: én hovedoverskrift`);
  assert.deepStrictEqual(d.rader[0], ['Tema', 'Status'], `${navn}: statuslisten er første tabell`);
  const iStatus = d.avsnitt.findIndex(a => /^Tabell \d+\. Status for temaene/.test(a.tekst));
  assert.ok(iStatus > 0 && iStatus < 3, `${navn}: statuslisten står øverst`);
  assert.strictEqual(d.avsnitt[iStatus].stil, 'Caption', `${navn}: bildetekst med stilen Caption (Bildetekst)`);
  // kildeliste med lenker
  assert.ok(overskrifter(d, 'Heading3').includes('Kilder'), `${navn}: kildeliste`);
  assert.match(d.xml, /<w:hyperlink [^>]*r:id="[^"]+"/, `${navn}: kildene er lenker`);
  assert.match(d.rels, /Target="https:\/\/veiledere\.nve\.no\/[^"]*" TargetMode="External"/, `${navn}: lenke til veiledere.nve.no`);
  assert.match(d.tekst, /veiledere\.nve\.no/);
  assert.match(d.rels, /Target="https:\/\/www\.kartverket\.no\/" TargetMode="External"/, `${navn}: lenke til Kartverket (bakgrunnskartet)`);
  assert.match(d.tekst, /Kartverket\. Topografisk norgeskart/, `${navn}: Kartverket i kildelisten`);
  // starttrinnene som fakta
  for (const s of ['Punkt (UTM33, EUREF89): N 6 870 000, Ø 262 000.', 'Skredtyper: snøskred, jord- og flomskred.',
    'Sikkerhetskrav: N200 ÅDT 500–3999, T = 50 år.', 'Høyde på løsneområdet: 700–900 moh.', 'Forventning før analysen: midt i spennet.',
    'Begrunnelse for cellevalget: Cellene dekker løsneområdet.', 'Nedbørfelt: areal 0,4 km².', 'Nedbørvarighet: 6–24 timer.'])
    assert.ok(d.avsnitt.some(a => a.tekst.replace(/ /g, ' ') === s), `${navn}: mangler «${s}»`);
  assert.ok(d.avsnitt.some(a => /^Celler for løsneområdet: 2 celler \(1 × 1 km\), [\d\s ]+–[\d\s ]+ moh\.$/.test(a.tekst)), `${navn}: valgte celler`);
  assert.ok(d.avsnitt.some(a => /^Tabell \d+\. 3-døgns nysnø \(nysnødybde\), T = 50 år \(cm\)/.test(a.tekst)), `${navn}: spenntabell for nysnø`);
  assert.ok(d.avsnitt.some(a => /^Valgt celle Ø \+1 km, N 0 km: /.test(a.tekst)), `${navn}: valgte celler i spennet`);
  // begrunnelsen for varigheten mangler: gul [IKKE VURDERT]
  const iVar = d.avsnitt.findIndex(a => a.tekst.startsWith('Begrunnelse for varigheten:'));
  assert.ok(iVar > 0 && /\[IKKE VURDERT\]/.test(d.avsnitt[iVar].tekst), `${navn}: manglende begrunnelse er merket`);
}

(async () => {
  // Uten UTF-8-locale forkaster Chromium på Linux filnavn med æøå og kaller filen «download».
  const b = await chromium.launch({ env: Object.assign({}, process.env, { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }) });
  const feil = [];
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => feil.push(String(e)));
  const STUBBET = /^https:\/\/wms\.geonorge\.no\//;
  p.on('console', m => { if (m.type() === 'error' && !(/Failed to load resource/.test(m.text()) && STUBBET.test(m.location().url || ''))) feil.push('konsoll: ' + m.text() + ' ' + (m.location().url || '')); });
  await stubNett(p);
  await p.goto(SIDE);

  // ---------- starttrinn 1–3
  await p.fill('#prosjektnavn', 'Fv. 7 Test: punkt/1');
  await p.fill('#nord', '6870000');
  await p.fill('#ost', '262000');
  await p.press('#ost', 'Tab');
  await p.check('input[name=skredtype][value=sno]');
  await p.check('input[name=skredtype][value=jord]');
  await p.click('#ferdig-1');
  await p.waitForSelector('#trinn-2', { state: 'visible', timeout: 10000 });
  await p.selectOption('#krav', 'N200|ÅDT 500–3999');
  await p.click('#ferdig-2');
  await p.waitForSelector('#trinn-3', { state: 'visible', timeout: 5000 });
  await p.check('input[name=spenn][value=midt]');
  await p.click('#vis-spenn');
  await klikkCelle(p, 0, 0);
  await klikkCelle(p, 1, 0);
  await p.fill('#h-fra', '700');
  await p.fill('#h-til', '900');
  await p.fill('#celle-begrunnelse', 'Cellene dekker løsneområdet.');
  await p.fill('#felt-areal', '0,4');
  await p.check('input[name=varighet][value="6-24t"]');
  await p.click('#ferdig-3');
  await p.waitForSelector('#temaer', { state: 'visible', timeout: 5000 });
  await p.waitForFunction(() => AVKApp.henting() && AVKApp.henting().metFerdig && AVKApp.henting().varslerFerdig, null, { timeout: 120000 });

  const kort = id => `section.kort[data-tema="${id}"]`;
  // ---------- døgnnedbør: forventning, figur og fakta, vurdering (to linjer, spesialtegn)
  const dn = kort('doegnnedbor');
  await p.fill(`${dn} .forventning input`, '120');
  await p.click(`${dn} button.vis`);
  await p.waitForSelector(`${dn} .resultat .js-plotly-plot`, { timeout: 15000 });
  const VURDERING = 'Min vurdering 123\nAndre linje: Æ & <ø> «sitat»';
  await p.fill(`${dn} textarea.vurdering`, VURDERING);
  // 3-døgns nysnø: forventningen hoppes over, figuren vises, ingen vurdering
  await p.click(`${kort('nysno3')} button.hopp`);
  await p.waitForSelector(`${kort('nysno3')} .resultat .js-plotly-plot`, { timeout: 15000 });
  // terskel: bare forventning, figur og fakta er ikke vist
  await p.fill(`${kort('terskel')} .forventning input`, '5');
  // tilvalgt tema med vurdering som deretter fjernes (skjult, men tilstanden beholdes)
  await p.click('#flere-temaer button.legg-til[data-tema=hendelser]');
  await p.click(`${kort('hendelser')} button.vis`);
  await p.waitForSelector(`${kort('hendelser')} textarea.vurdering`, { state: 'visible' });
  await p.fill(`${kort('hendelser')} textarea.vurdering`, 'Skjult vurdering 456');
  await p.click(`${kort('hendelser')} button.fjern`);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.hendelser.vurdering), 'Skjult vurdering 456');

  // ---------- eksport av ett tema
  const en = await lastNed(p, () => p.click(`${dn} button.eksporter-tema`));
  assert.strictEqual(en.navn, 'Klimaanalyse_Fv. 7 Test_ punkt_1_Døgnnedbør og vanntilførsel.docx');
  await p.waitForFunction(() => /Lagret Klimaanalyse_/.test(document.querySelector('#eksport-status').textContent), null, { timeout: 10000 });
  const d1 = lesDocx(en.fil);
  await felles(p, d1, 'tema');
  assert.deepStrictEqual(d1.rader.slice(0, 2), [['Tema', 'Status'], ['Døgnnedbør og vanntilførsel', 'Vurdert']]);
  assert.deepStrictEqual(overskrifter(d1, 'Heading3'), ['Grunnlag for analysen', 'Døgnnedbør og vanntilførsel', 'Kilder']);
  assert.ok(d1.tekst.includes(VURDERING), 'brukerens vurdering skal stå uendret');
  assert.ok(d1.avsnitt.some(a => a.tekst === 'Vurdering: ' + VURDERING), 'ledeteksten «Vurdering:» foran brukerens tekst');
  assert.ok(d1.avsnitt.some(a => /^Forventning før analysen: 120 mm\. Resultat: 50-årsverdi døgnnedbør \(Gumbel\) [\d,]+ mm\.$/.test(a.tekst)), 'forventning og resultat som i kortet');
  // samme fakta og tabeller som kortet
  const skjerm = await p.innerText(`${dn} .resultat ul.fakta`);
  for (const s of skjerm.split('\n').map(x => x.trim()).filter(Boolean)) assert.ok(d1.avsnitt.some(a => a.tekst === s), `faktasetning mangler i Word: ${s}`);
  const tabTitler = await p.$$eval(`${dn} .resultat table caption`, c => c.map(x => x.textContent));
  for (const t of tabTitler) assert.ok(d1.avsnitt.some(a => a.stil === 'Caption' && a.tekst.endsWith('. ' + t)), `tabell mangler: ${t}`);
  assert.strictEqual(d1.filer.filter(f => /^word\/media\/.*\.png$/.test(f)).length, 2, 'to figurer for døgnnedbør');
  assert.strictEqual(d1.avsnitt.filter(a => a.stil === 'Caption' && /^Figur \d+\. /.test(a.tekst)).length, 2);
  assert.doesNotMatch(d1.tekst, /3-døgns nysnø: returverdier|Døgn over terskel/, 'bare temaet som eksporteres');
  assert.doesNotMatch(d1.tekst, /Skjult vurdering 456/);

  // ---------- eksport av hele kapittelet
  const alle = await lastNed(p, () => p.click('#eksporter-alt'));
  assert.strictEqual(alle.navn, 'Klimaanalyse_Fv. 7 Test_ punkt_1_kapittel.docx');
  const d2 = lesDocx(alle.fil);
  await felles(p, d2, 'kapittel');
  const aktive = await p.evaluate(() => AVKTilstand.aktiveTemaer(AVKApp.prosjekt(), AVKTemaer.REGISTER).map(id => AVKTemaer.temaFor(id).tittel));
  const status = Object.fromEntries(d2.rader.slice(1, 1 + aktive.length));
  assert.deepStrictEqual(Object.keys(status), aktive, 'statuslisten har alle aktive temaer i rekkefølge');
  assert.strictEqual(status['Døgnnedbør og vanntilførsel'], 'Vurdert');
  assert.strictEqual(status['3-døgns nysnø: returverdier'], 'Ikke vurdert – forventning hoppet over');
  assert.strictEqual(status['Døgn over terskel'], 'Ikke vurdert');
  assert.strictEqual(status['Framtidig klima'], 'Ikke vurdert');
  assert.deepStrictEqual(overskrifter(d2, 'Heading3'), ['Grunnlag for analysen', ...aktive, 'Kilder']);
  // Review 5: skjult tema med vurdering er ikke med noe sted
  assert.ok(!('Vær ved kjente skredhendelser' in status));
  assert.doesNotMatch(d2.tekst, /Vær ved kjente skredhendelser|Skjult vurdering 456/);
  assert.ok(d2.tekst.includes(VURDERING));
  // del av dokumentet for ett tema: fra overskriften til neste overskrift
  const del = (d, tittel) => { const i = d.avsnitt.findIndex(a => a.stil === 'Heading3' && a.tekst === tittel);
    const j = d.avsnitt.findIndex((a, k) => k > i && a.stil === 'Heading3'); return d.avsnitt.slice(i + 1, j); };
  const ns = del(d2, '3-døgns nysnø: returverdier');
  assert.ok(ns.some(a => /^Forventningen ble hoppet over\./.test(a.tekst)));
  assert.ok(ns.some(a => a.stil === 'Caption' && /^Figur \d+\. Ekstremverdier 3-døgns nysnø/.test(a.tekst)), 'figuren for et vist tema');
  assert.ok(ns.some(a => a.tekst === 'Vurdering: [IKKE VURDERT]'), 'vist tema uten vurdering');
  const ts = del(d2, 'Døgn over terskel');
  assert.deepStrictEqual(ts.map(a => a.tekst), ['Forventning før analysen: 5 døgn per år.', 'Figur og fakta er ikke vist i verktøyet.', 'Vurdering: [IKKE VURDERT]'],
    'tema som ikke er vist: bare forventning, merknad og [IKKE VURDERT]');
  assert.deepStrictEqual(del(d2, 'Framtidig klima').map(a => a.tekst), ['Figur og fakta er ikke vist i verktøyet.', 'Vurdering: [IKKE VURDERT]']);
  const g = gul(d2);
  assert.ok(g.includes('[IKKE VURDERT]') && g.includes('Figur og fakta er ikke vist i verktøyet.') && g.includes('Ikke vurdert'), 'gul markering: ' + g.slice(0, 5));
  assert.ok(!g.some(t => t.includes('Min vurdering')), 'brukerens tekst er ikke markert');
  // kildelisten: én gang per kilde
  const iK = d2.avsnitt.findIndex(a => a.stil === 'Heading3' && a.tekst === 'Kilder'), kilder = d2.avsnitt.slice(iK + 1).map(a => a.tekst);
  assert.strictEqual(new Set(kilder).size, kilder.length);
  assert.ok(kilder.length >= 5);
  // bare kilder for temaer som er vist (døgnnedbør og nysnø) og starttrinnene: ikke varsler (ikke vist) eller IVF (korttid, ikke vist)
  assert.ok(!kilder.some(k => /MetAlerts|IVF-kurver|varsel-API/.test(k)), 'kilder for temaer som ikke er vist: ' + kilder.filter(k => /MetAlerts|IVF|varsel-API/.test(k)));
  for (const d of [d1, d2]) {
    assert.doesNotMatch(d.tekst, /Spenntabellen kunne ikke lages|Klimadata var ikke ferdig hentet|Figuren kunne ikke lages/, 'ingen merknader når alt er på plass');
  }

  // ---------- én figur feiler i Plotly.toImage: filen lages likevel, figuren erstattes av en gul merknad
  await p.evaluate(() => { const orig = Plotly.toImage; let n = 0; window.__origToImage = orig;
    Plotly.toImage = (...a) => (++n === 2 ? Promise.reject(new Error('stubbet feil')) : orig.apply(Plotly, a)); });
  const ff = await lastNed(p, () => p.click(`${dn} button.eksporter-tema`));
  await p.evaluate(() => { Plotly.toImage = window.__origToImage; });
  const d4 = lesDocx(ff.fil);
  assert.strictEqual(d4.filer.filter(f => /^word\/media\/.*\.png$/.test(f)).length, 1, 'den andre figuren er utelatt');
  assert.ok(gul(d4).includes('Figuren kunne ikke lages.'), 'gul merknad for figuren som feilet');
  assert.ok(d4.tekst.includes(VURDERING));

  // ---------- filnavn: høyst 120 tegn, tema som tekst eller liste gir samme navn
  const fn = await p.evaluate(() => {
    const q = Object.assign({}, AVKApp.prosjekt(), { navn: 'Prosjekt ' + 'å'.repeat(200) });
    return [AVKEksport.filnavn(q, ['doegnnedbor']), AVKEksport.filnavn(q, 'doegnnedbor'), AVKEksport.filnavn(AVKApp.prosjekt(), 'doegnnedbor')];
  });
  assert.strictEqual(Array.from(fn[0]).length, 120);
  assert.ok(fn[0].endsWith('.docx'));
  assert.strictEqual(fn[0], fn[1]);
  assert.strictEqual(fn[2], 'Klimaanalyse_Fv. 7 Test_ punkt_1_Døgnnedbør og vanntilførsel.docx');

  // ---------- Review 5: skredtypen for et vurdert tema velges bort; temaet er skjult og ikke med
  const b64 = await p.evaluate(async () => {
    let q = AVKTilstand.oppdater(AVKApp.prosjekt(), 'temaer.nysno3.vurdering', 'Snøvurdering 789');
    q = AVKTilstand.oppdater(q, 'skredtyper', ['jord']);
    // samtidig: Plotly mangler, spenntabellene mangler og døgnnedbør venter på data
    const o = Object.assign({ temaer: 'alle' }, AVKEksport.opsjoner(q), { grunnlag: null, venter: id => id === 'doegnnedbor', utdatert: () => false });
    const P = window.Plotly; window.Plotly = undefined;
    let blob; try { blob = await AVKEksport.lagDocx(q, o); } finally { window.Plotly = P; }
    const u8 = new Uint8Array(await blob.arrayBuffer()); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const f3 = path.join(UT, 'jord.docx');
  fs.writeFileSync(f3, Buffer.from(b64, 'base64'));
  const d3 = lesDocx(f3);
  assert.doesNotMatch(d3.tekst, /Snøvurdering 789|3-døgns nysnø: returverdier/, 'temaet for skredtypen som er valgt bort, er ikke med');
  assert.ok(d3.tekst.includes(VURDERING));
  assert.ok(d3.avsnitt.some(a => a.tekst === 'Skredtyper: jord- og flomskred.'));
  const g3 = gul(d3);
  assert.strictEqual(g3.filter(t => t === 'Figuren kunne ikke lages.').length, 2, 'uten Plotly: merknad for begge figurene i døgnnedbør');
  assert.strictEqual(d3.filer.filter(f => /^word\/media\//.test(f)).length, 0);
  assert.ok(g3.includes('Spenntabellen kunne ikke lages.'), 'manglende spenntabell gir gul linje');
  const dn3 = d3.avsnitt.findIndex(a => a.stil === 'Heading3' && a.tekst === 'Døgnnedbør og vanntilførsel');
  assert.strictEqual(d3.avsnitt[dn3 + 1].tekst, 'Klimadata var ikke ferdig hentet da filen ble laget.');
  assert.ok(g3.includes('Klimadata var ikke ferdig hentet da filen ble laget.'));

  // ---------- skredtypene er endret etter hentingen: temaer som bygger på hentede data, får gul merknad
  const b64u = await p.evaluate(async () => {
    const q = AVKTilstand.oppdater(AVKApp.prosjekt(), 'skredtyper', ['jord']);
    const blob = await AVKEksport.lagDocx(q, Object.assign({ temaer: ['doegnnedbor'] }, AVKEksport.opsjoner(q)));
    const u8 = new Uint8Array(await blob.arrayBuffer()); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const fu = path.join(UT, 'utdatert.docx');
  fs.writeFileSync(fu, Buffer.from(b64u, 'base64'));
  const du = lesDocx(fu);
  const UTDATERT = 'Klimadata var ikke hentet for valgte skredtyper da filen ble laget.';
  assert.ok(gul(du).includes(UTDATERT), 'gul merknad for data hentet for andre skredtyper: ' + gul(du).slice(0, 5));
  assert.doesNotMatch(du.tekst, /Klimadata var ikke ferdig hentet/, 'ikke i tillegg merknaden om venting');
  const dnu = du.avsnitt.findIndex(a => a.stil === 'Heading3' && a.tekst === 'Døgnnedbør og vanntilførsel');
  assert.strictEqual(du.avsnitt[dnu + 1].tekst, UTDATERT);

  await ctx.close();
  assert.deepStrictEqual(feil, []);
  await b.close();
  console.log('OK', UT);
})().catch(e => { console.error(e); process.exit(1); });
