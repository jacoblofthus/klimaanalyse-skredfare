// Temakort og statuslinje. Testpunktet (N 6870000 Ø 262000) med snø- og jordskred, stubbet nettverk.
// Forventning før figur, hopp over, vurdering og statuslinje, venting på klimadata, feil mot api.met.no
// med nytt forsøk bare for den kilden (Review 3), vindfiler fra NVE, skredhendelser, «Flere temaer» og kildeliste.
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { svarForUrl } = require('../hjelp/dapstub');

const SIDE = 'file://' + path.resolve(__dirname, '../../index.html');
const FIK = path.resolve(__dirname, '../fikstur');
const SKJERM = process.env.SKJERMBILDE;   // valgfri sti for skjermbilde av temakortene

// Syntetiske døgnverdier som varierer med år, døgn og celle, så Gumbel og POT kan tilpasses.
const tilf = (...a) => { const s = Math.sin(a.reduce((x, v, i) => x + v * [12.9898, 78.233, 37.719, 4.581][i % 4], 0)) * 43758.5453; return s - Math.floor(s); };
function verdi(k, aar, t, y, x) {
  const vinter = t < 110 || t > 300;
  if (k === 'elevation') return 500 + 20 * (x % 30);
  if (k === 'rr') { const u = tilf(aar, t, y, x); return u < 0.35 ? 0 : (20 + (aar % 7) * 5 + x % 5) * u; }   // tørre døgn gir kalde, tørre døgn i vind
  if (k === 'tg') return 4 - 10 * Math.cos(2 * Math.PI * (t - 15) / 365) + 3 * (tilf(t, aar, x) - 0.5);
  if (k === 'sd') return vinter ? 40 + 20 * tilf(aar, t) : 0;
  if (k === 'fsw') return vinter ? (5 + aar % 9) * tilf(t, aar, y, x) : 0;
  if (k === 'sdfsw') return vinter ? (8 + aar % 11) * tilf(t, aar, y, x) : 0;
  if (k === 'qtt') return 15 * tilf(aar, x, t);
  return 1;
}

async function stubNett(page, kall, metSlipp, jordSlipp) {
  await page.route(/^https?:/, r => r.abort());
  const json = fil => r => r.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FIK, fil)) });
  await page.route(/api01\.nve\.no\/.*landslide/, async r => { await jordSlipp; return json('nve_jord_1865_2020.json')(r); });
  await page.route(/api01\.nve\.no\/.*avalanche/, json('nve_sno_3015_2023-01.json'));
  await page.route(/api\.met\.no\/weatherapi\/metalerts/, r => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'feil' }));
  await page.route(/thredds\.met\.no/, async route => {
    await metSlipp;
    const url = route.request().url(), m = /_(\d{4})\.nc/.exec(url), aar = m ? +m[1] : 0;
    return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(svarForUrl(url, (k, t, y, x) => verdi(k, aar, t, y, x))) });
  });
  page.on('request', q => { if (/api01\.nve\.no|api\.met\.no/.test(q.url())) kall.push(q.url()); });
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

// Vindfilene fra NVE (døgn) for testpunktet (fikstur kopiert fra testpunkt.json i versjon 1), én fil per tema.
function vindfiler() {
  const tp = JSON.parse(fs.readFileSync(path.join(FIK, 'nve_vind_testpunkt.json'), 'utf8'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avk2-vind-'));
  return ['windDirection10m24h06', 'windSpeed10m24h06', 'rrl'].map(t => {
    const f = path.join(dir, `${t}.json`);
    fs.writeFileSync(f, JSON.stringify(tp[t]));
    return f;
  });
}

const setninger = t => t.split(/\n|(?<=\.)\s+/).map(s => s.trim()).filter(Boolean);
const kort = id => `section.kort[data-tema="${id}"]`;
const statuslinje = p => p.innerText('#statuslinje');

(async () => {
  const b = await chromium.launch();
  const feil = [];
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => feil.push(String(e)));
  // Bare kjente stubbede feil er forventet: kartflisene fra wms.geonorge.no avbrytes, og api.met.no svarer 500.
  const STUBBET = /^https:\/\/(wms\.geonorge\.no\/|api\.met\.no\/weatherapi\/metalerts\/)/;
  p.on('console', m => { if (m.type() === 'error' && !(/Failed to load resource/.test(m.text()) && STUBBET.test(m.location().url || ''))) feil.push('konsoll: ' + m.text() + ' ' + (m.location().url || '')); });
  const kall = [];
  let slippMet; const metSlipp = new Promise(r => { slippMet = r; });
  let slippJord; const jordSlipp = new Promise(r => { slippJord = r; });
  await stubNett(p, kall, metSlipp, jordSlipp);
  await p.goto(SIDE);

  // ---------- starttrinn 1–3 (snøskred og jord- og flomskred, to celler)
  assert.ok(await p.isHidden('#temaer'), 'temakortene skal være skjult før starttrinnene er ferdige');
  await p.fill('#nord', '6870000');
  await p.fill('#ost', '262000');
  await p.press('#ost', 'Tab');
  await p.check('input[name=skredtype][value=sno]');
  await p.check('input[name=skredtype][value=jord]');
  await p.click('#ferdig-1');
  await p.waitForSelector('#trinn-2', { state: 'visible', timeout: 10000 });
  await p.selectOption('#krav', 'N200|ÅDT 500–3999');      // T = 50 år
  await p.click('#ferdig-2');
  await p.waitForSelector('#trinn-3', { state: 'visible', timeout: 5000 });
  await p.check('input[name=spenn][value=midt]');
  await p.click('#vis-spenn');
  await klikkCelle(p, 0, 0);
  await klikkCelle(p, 1, 0);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().losne.celler.length), 2);
  await p.fill('#h-fra', '700');
  await p.fill('#h-til', '900');
  await p.fill('#felt-areal', '0,4');
  await p.check('input[name=varighet][value="6-24t"]');
  await p.click('#ferdig-3');

  // ---------- ett kort per aktivt tema, i registerrekkefølge
  await p.waitForSelector('#temaer', { state: 'visible', timeout: 5000 });
  const aktive = await p.evaluate(() => AVKTilstand.aktiveTemaer(AVKApp.prosjekt(), AVKTemaer.REGISTER));
  assert.deepStrictEqual(aktive, ['nysno3', 'snodybde', 'vind', 'doegnnedbor', 'terskel', 'korttid', 'aarstid', 'varsler', 'framtid']);
  assert.deepStrictEqual(await p.$$eval('section.kort', e => e.map(x => x.dataset.tema)), aktive);
  const n = aktive.length;
  assert.strictEqual((await statuslinje(p)).split('\n')[0].trim(), `0 av ${n} temaer vurdert · 0 påbegynt · ${n} ikke startet`);
  assert.ok(await p.isVisible('#eksporter-alt'));

  // ---------- venter på klimadata mens MET holdes tilbake
  const dn = kort('doegnnedbor');
  assert.match(await p.innerText(dn), /Venter på klimadata \(\d+ %\)/);
  assert.ok(await p.isDisabled(`${dn} button.vis`), '.vis skal være deaktivert mens klimadata hentes');
  slippMet();
  await p.waitForFunction(() => AVKApp.henting() && AVKApp.henting().metFerdig, null, { timeout: 120000 });
  // terskel venter bare på MET-varslene, ikke på jordskredvarslene fra NVE (holdes tilbake her)
  await p.waitForFunction(() => AVKApp.henting().kilderFerdig && AVKApp.henting().kilderFerdig.has('met'), null, { timeout: 60000 });
  assert.strictEqual(await p.evaluate(() => AVKApp.henting().varslerFerdig), false, 'jordskredvarslene skal fortsatt hentes');
  assert.doesNotMatch(await p.innerText(kort('terskel')), /Venter på/);
  assert.ok(await p.isEnabled(`${kort('terskel')} button.hopp`), 'terskel skal kunne vises når MET-varslene er ferdige');
  assert.match(await p.innerText(kort('varsler')), /Venter på varsler fra NVE og MET/);
  assert.ok(await p.isDisabled(`${kort('varsler')} button.vis`));
  slippJord();
  await p.waitForSelector('#henting-varsler.feil', { timeout: 60000 });

  // ---------- døgnnedbør: forventning før figur
  assert.ok(await p.isHidden(`${dn} .resultat`), '.resultat skal være skjult før forventning');
  assert.strictEqual(await p.textContent(`${dn} button.vis`), 'Vis figur og fakta');
  assert.strictEqual(await p.textContent(`${dn} button.hopp`), 'Hopp over forventning');
  assert.ok(await p.isDisabled(`${dn} button.vis`), '.vis skal være deaktivert uten forventning');
  await p.fill(`${dn} .forventning input`, '120');
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.doegnnedbor.forventning), 120);
  assert.match((await statuslinje(p)).split('\n')[0], new RegExp(`^0 av ${n} temaer vurdert · 1 påbegynt · ${n - 1} ikke startet`));
  await p.click(`${dn} button.vis`);
  await p.waitForSelector(`${dn} .resultat .js-plotly-plot`, { timeout: 10000 });
  const rDn = await p.innerText(`${dn} .resultat`);
  assert.match(rDn, /Forventning før analysen: 120 mm/);
  assert.match(rDn, /døgnsnitt av de 2 valgte cellene/);
  assert.ok(await p.locator(`${dn} .resultat .kilder a[href^="https://"]`).count() > 0, 'kortet skal ha kildelenker');
  assert.ok(await p.isDisabled(`${dn} .forventning input`), 'forventningen skal være låst når resultatet er vist');
  assert.strictEqual(await p.inputValue(`${dn} .forventning input`), '120', 'forventningen skal kunne leses');
  assert.ok(await p.isHidden(`${dn} button.vis`) && await p.isHidden(`${dn} button.hopp`));
  assert.strictEqual(await p.getAttribute(`${dn} textarea.vurdering`, 'placeholder'), 'Hva betyr dette for skredfarevurderingen? Skriv din egen vurdering.');
  await p.fill(`${dn} textarea.vurdering`, 'Min vurdering 123');
  // lagring ved tastetrykk utsettes 500 ms, og skrives straks når feltet mister fokus
  const lagret = () => p.evaluate(() => { const q = AVKTilstand.hentProsjekt(AVKApp.prosjekt().id); return q.temaer.doegnnedbor && q.temaer.doegnnedbor.vurdering; });
  assert.notStrictEqual(await lagret(), 'Min vurdering 123', 'lagringen skal vente til tastingen stopper');
  await p.evaluate(() => document.activeElement.blur());
  assert.strictEqual(await lagret(), 'Min vurdering 123', 'lagringen skal skje når feltet mister fokus');
  await p.fill(`${dn} textarea.vurdering`, 'Min vurdering 1234');
  await p.waitForTimeout(800);
  assert.strictEqual(await lagret(), 'Min vurdering 1234', 'lagringen skal skje 500 ms etter siste tastetrykk');
  await p.fill(`${dn} textarea.vurdering`, 'Min vurdering 123');
  assert.match(await statuslinje(p), new RegExp(`^1 av ${n} temaer vurdert · 0 påbegynt · ${n - 1} ikke startet`));
  assert.match(await p.innerText(`${dn} .status`), /Vurdert/);

  // ---------- 3-døgns nysnø: hopp over forventning; motorRes fra de valgte cellene
  const ns = kort('nysno3');
  assert.match(await p.innerText(`${ns} .forventning`), /T = 50 år/);
  await p.fill(`${ns} .forventning input`, '40');
  await p.click(`${ns} button.hopp`);
  assert.strictEqual(await p.inputValue(`${ns} .forventning input`), '', 'feltet skal tømmes når forventningen hoppes over');
  await p.waitForSelector(`${ns} .resultat .js-plotly-plot`, { timeout: 15000 });
  const t3 = await p.evaluate(() => AVKApp.prosjekt().temaer.nysno3);
  assert.strictEqual(t3.forventning, null);
  assert.strictEqual(t3.hoppetOver, true);
  assert.strictEqual(t3.vist, true);
  const rNs = await p.innerText(`${ns} .resultat`);
  assert.match(rNs, /Forventningen ble hoppet over/);
  assert.match(rNs, /døgnsnitt av de 2 valgte cellene/);
  assert.match(await p.innerText(`${ns} .status`), /hoppet over/);
  assert.match(await statuslinje(p), new RegExp(`^1 av ${n} temaer vurdert · 1 påbegynt · ${n - 2} ikke startet`));

  // ---------- Review 3: api.met.no svarer 500; varselkortet viser feil og nytt forsøk, andre temaer virker
  const vs = kort('varsler');
  await p.waitForSelector(`${vs} button.prov-igjen`, { timeout: 30000 });
  assert.match(await p.innerText(vs), /Kunne ikke hente farevarsler fra MET\. Prøv igjen\./);
  assert.doesNotMatch(await p.innerText(vs), /Kunne ikke hente varsler fra NVE/);
  assert.strictEqual(await p.locator(`${vs} button.prov-igjen`).count(), 1);
  assert.match(await p.innerText(kort('terskel')), /Kunne ikke hente farevarsler fra MET\. Prøv igjen\./);
  assert.strictEqual(await p.locator(`${dn} button.prov-igjen`).count(), 0, 'døgnnedbør skal ikke vise feil');
  await p.fill(`${vs} .forventning textarea`, 'Et par ganger i året');
  await p.click(`${vs} button.vis`);
  await p.waitForSelector(`${vs} .resultat .js-plotly-plot`, { timeout: 10000 });
  assert.match(await p.innerText(`${vs} .resultat`), /NVEs jordskredvarsling for kommunen/);
  assert.match(await p.innerText(`${vs} .resultat`), /Varsler fra MET \(regn og styrtregn\) kunne ikke hentes/);
  // nytt forsøk henter bare MET-varslene
  await p.unroute(/api\.met\.no\/weatherapi\/metalerts/);
  await p.route(/api\.met\.no\/weatherapi\/metalerts/, r => r.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FIK, 'met_2023-08.json')) }));
  const for0 = kall.length;
  await p.click(`${vs} button.prov-igjen`);
  await p.waitForFunction(s => !document.querySelector(s + ' button.prov-igjen') && !/på nytt/.test(document.querySelector(s).innerText), vs, { timeout: 60000 });
  const nye = kall.slice(for0);
  assert.ok(nye.length > 0 && nye.every(u => /api\.met\.no\/weatherapi\/metalerts/.test(u)), 'nytt forsøk skal bare kalle api.met.no: ' + nye.filter(u => !/api\.met\.no/.test(u)).slice(0, 3));
  await p.waitForFunction(s => /MET-farevarsler med varselområde som dekker punktet/.test(document.querySelector(s + ' .resultat').innerText), vs, { timeout: 10000 });
  assert.strictEqual(await p.locator(`${kort('terskel')} button.prov-igjen`).count(), 0);
  assert.ok(await p.isHidden('#henting-igjen'), 'hentingen skal være ferdig uten feil etter nytt forsøk');

  // ---------- vind: lenker til NVE, slipp og lim inn vindfilene
  const vd = kort('vind');
  assert.match(await p.innerText(vd), /Vinddata er ikke lagt inn/);
  const lenker = await p.$$eval(`${vd} .datakilde .lenker a`, a => a.map(x => x.href));
  assert.deepStrictEqual(lenker, ['windDirection10m24h06', 'windSpeed10m24h06', 'rrl'].map(t => `https://gts.nve.no/api/GridTimeSeries/262000/6870000/2013-01-01/2025-12-31/${t}.json`));
  const [fRetn, fFart, fRrl] = vindfiler();
  await p.setInputFiles(`${vd} .datakilde input[type=file]`, [fRetn, fFart]);
  await p.waitForFunction(s => /mangler Regn/.test(document.querySelector(s + ' .datakilde').innerText), vd, { timeout: 5000 });
  await p.fill(`${vd} .datakilde textarea.lim`, fs.readFileSync(fRrl, 'utf8'));
  await p.waitForFunction(s => /Vinddata er lagt inn/.test(document.querySelector(s + ' .datakilde').innerText), vd, { timeout: 5000 });
  assert.strictEqual(await p.inputValue(`${vd} .datakilde textarea.lim`), '');
  await p.selectOption(`${vd} .forventning select`, 'SØ');
  await p.click(`${vd} button.vis`);
  await p.waitForFunction(s => document.querySelectorAll(s + ' .resultat .js-plotly-plot').length === 3, vd, { timeout: 15000 });
  assert.match(await p.innerText(`${vd} .resultat`), /Retningen med størst andel av nysnømengden er/);
  // feil fil gir melding og endrer ikke vinddataene
  await p.fill(`${vd} .datakilde textarea.lim`, JSON.stringify({ Theme: 'rrl', X: 100000, Y: 7000000, StartDate: '01.01.2013 06:00:00', NoDataValue: -9999, Data: [1] }));
  assert.match(await p.innerText(`${vd} .datakilde`), /gjelder N 7\s000\s000 Ø 100\s000/);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.vind.filer.rrl.Data.length > 1), true);
  // fil for punktet, men med annen periode enn de andre vindfilene
  await p.fill(`${vd} .datakilde textarea.lim`, JSON.stringify({ Theme: 'rrl', X: 262000, Y: 6870000, StartDate: '01.01.2013 06:00:00', NoDataValue: -9999, Data: [1, 2, 3] }));
  assert.match(await p.innerText(`${vd} .datakilde`), /perioden \(fra 01\.01\.2013, 3 døgn\) er ikke den samme som i filen/);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.vind.filer.rrl.Data.length), 4748);

  // ---------- Flere temaer: legg til «Vær ved kjente skredhendelser»
  const flere = await p.$$eval('#flere-temaer button.legg-til', e => e.map(x => x.dataset.tema));
  assert.deepStrictEqual(flere, ['nysnoregn', 'hendelser']);
  await p.click('#flere-temaer button.legg-til[data-tema=hendelser]');
  const hd = kort('hendelser');
  await p.waitForSelector(hd);
  assert.deepStrictEqual(await p.evaluate(() => AVKApp.prosjekt().tilvalg), ['hendelser']);
  assert.match(await statuslinje(p), new RegExp(`^1 av ${n + 1} temaer vurdert`));
  await p.fill(`${hd} input.h-dato`, '2020-02-10');
  await p.fill(`${hd} input.h-merk`, 'Testskred');
  await p.click(`${hd} button.h-legg`);
  await p.fill(`${hd} input.h-dato`, '2015-03-01');
  await p.click(`${hd} button.h-legg`);
  assert.deepStrictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.hendelser.liste), [{ dato: '2015-03-01', merk: '' }, { dato: '2020-02-10', merk: 'Testskred' }]);
  await p.click(`${hd} .hendelsesliste button.h-slett[data-dato="2015-03-01"]`);
  assert.deepStrictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.hendelser.liste), [{ dato: '2020-02-10', merk: 'Testskred' }]);
  assert.ok(await p.isEnabled(`${hd} button.vis`), 'tema uten forventningsspørsmål kan vises direkte');
  await p.click(`${hd} button.vis`);
  await p.waitForSelector(`${hd} .resultat .js-plotly-plot`, { timeout: 10000 });
  assert.match(await p.innerText(`${hd} .resultat`), /10\. februar 2020 \(Testskred\)/);

  // ---------- korttid: brukeren legger inn IVF-verdien
  const kt = kort('korttid');
  await p.fill(`${kt} input[data-felt=ivfMm]`, '25,4');
  await p.fill(`${kt} input[data-felt=varighetTimer]`, '3');
  await p.fill(`${kt} input[data-felt=T]`, '200');
  await p.fill(`${kt} input[data-felt=stasjon]`, 'Testby');
  assert.deepStrictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.korttid.felt), { ivfMm: 25.4, varighetTimer: 3, T: 200, stasjon: 'Testby' });

  // ---------- #kilder: samlet kildeliste med lenker for alle aktive temaer
  const mangler = await p.evaluate(() => {
    const p = AVKApp.prosjekt(), har = new Set([...document.querySelectorAll('#kilder a')].map(a => a.href));
    return AVKTilstand.aktiveTemaer(p, AVKTemaer.REGISTER).flatMap(id => AVKTemaer.byggTema(id, { prosjekt: p }).kilder.map(k => k.url).filter(u => !har.has(u)).map(u => id + ': ' + u));
  });
  assert.deepStrictEqual(mangler, []);
  assert.ok(await p.locator('#kilder a[href*="veiledere.nve.no"]').count() === 1, 'hver kilde skal stå én gang');
  assert.strictEqual(await p.locator('#kilder a[href="https://www.kartverket.no/"]').count(), 1, 'Kartverket (bakgrunnskartet) står i kildelisten');

  // ---------- verktøyets tekst i kortene er fakta
  const brudd = await p.evaluate(s => AVKTemaer.sjekkFakta(s), setninger(await p.innerText('#temaer')));
  assert.deepStrictEqual(brudd, [], 'teksten i temakortene skal være fakta');

  // ---------- eksportknappene sender en hendelse (Word-eksporten kobles til i Task 11)
  const hendelse = await p.evaluate(() => new Promise(res => {
    document.addEventListener('avk2-eksporter', e => res(e.detail), { once: true });
    document.querySelector('section.kort[data-tema="doegnnedbor"] button.eksporter-tema').click();
  }));
  assert.deepStrictEqual(hendelse, { temaer: ['doegnnedbor'] });

  if (SKJERM) {
    await p.locator('#temaer').screenshot({ path: SKJERM });
    await p.locator(kort('vind')).screenshot({ path: SKJERM.replace(/\.png$/, '-vind.png') });
    await p.evaluate(() => window.scrollTo(0, document.querySelector('section.kort[data-tema="doegnnedbor"]').offsetTop - 20));
    await p.screenshot({ path: SKJERM.replace(/\.png$/, '-skjerm.png') });
  }

  // ---------- omlasting: tilstanden står, forventningen er fortsatt låst, figuren vises igjen
  await p.reload();
  await p.waitForSelector(`${dn} .resultat .js-plotly-plot`, { timeout: 60000 });
  assert.strictEqual(await p.inputValue(`${dn} textarea.vurdering`), 'Min vurdering 123');
  assert.ok(await p.isDisabled(`${dn} .forventning input`));
  assert.match(await statuslinje(p), new RegExp(`^1 av ${n + 1} temaer vurdert · 4 påbegynt · ${n - 4} ikke startet`));
  await p.waitForFunction(s => document.querySelectorAll(s + ' .resultat .js-plotly-plot').length === 3, vd, { timeout: 15000 });
  // prosjektfil med samme id og annen vurdering: kortene viser filens tekst, og neste tastetrykk bygger på filen
  const fra = await p.evaluate(() => { const q = AVKTilstand.oppdater(AVKApp.prosjekt(), 'temaer.doegnnedbor.vurdering', 'Vurdering fra fil');
    return AVKTilstand.tilJson(AVKTilstand.oppdater(q, 'temaer.korttid.felt', Object.assign({}, q.temaer.korttid.felt, { stasjon: 'Filby' }))); });
  p.once('dialog', d => d.accept());
  await p.setInputFiles('#pm-fil', { name: 'prosjekt.json', mimeType: 'application/json', buffer: Buffer.from(fra) });
  await p.waitForFunction(s => document.querySelector(s + ' textarea.vurdering') && document.querySelector(s + ' textarea.vurdering').value === 'Vurdering fra fil', dn, { timeout: 15000 });
  assert.strictEqual(await p.inputValue(`${kort('korttid')} input[data-felt=stasjon]`), 'Filby');
  await p.fill(`${kort('korttid')} input[data-felt=ivfMm]`, '30');
  assert.deepStrictEqual(await p.evaluate(() => [AVKApp.prosjekt().temaer.doegnnedbor.vurdering, AVKApp.prosjekt().temaer.korttid.felt.stasjon]), ['Vurdering fra fil', 'Filby']);
  await p.waitForSelector(`${hd} button.fjern`, { timeout: 15000 });
  // fjern et tilvalgt tema: vurderingen beholdes i prosjektet
  await p.click(`${hd} button.fjern`);
  assert.strictEqual(await p.locator(hd).count(), 0);
  assert.ok(await p.evaluate(() => AVKApp.prosjekt().temaer.hendelser.vist), 'tilstanden for et fjernet tema skal beholdes');
  assert.match(await statuslinje(p), new RegExp(`^1 av ${n} temaer vurdert`));

  // ---------- prosjektfil med lagret vindfil uten StartDate: ny vindfil gir norsk melding, ikke unntak
  const utenStart = await p.evaluate(() => { const q = AVKApp.prosjekt(), f = Object.assign({}, q.temaer.vind.filer);
    f.windDirection10m24h06 = Object.assign({}, f.windDirection10m24h06); delete f.windDirection10m24h06.StartDate;
    return AVKTilstand.tilJson(AVKTilstand.oppdater(q, 'temaer.vind.filer', f)); });
  p.once('dialog', d => d.accept());
  await p.setInputFiles('#pm-fil', { name: 'prosjekt.json', mimeType: 'application/json', buffer: Buffer.from(utenStart) });
  await p.waitForFunction(() => AVKApp.prosjekt().temaer.vind.filer.windDirection10m24h06.StartDate === undefined, null, { timeout: 15000 });
  await p.waitForSelector(`${vd} .datakilde textarea.lim`, { timeout: 15000 });
  await p.fill(`${vd} .datakilde textarea.lim`, JSON.stringify({ Theme: 'rrl', X: 262000, Y: 6870000, StartDate: '01.01.2013 06:00:00', NoDataValue: -9999, Data: [1, 2, 3] }));
  await p.waitForFunction(s => /startdato mangler/.test(document.querySelector(s + ' .datakilde').innerText), vd, { timeout: 5000 });
  assert.match(await p.innerText(`${vd} .datakilde`), /er ikke den samme som i filen .+ \(startdato mangler, 4\s?748 døgn\)/);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().temaer.vind.filer.rrl.Data.length), 4748);
  await ctx.close();

  // ---------- skredtype lagt til etter hentingen: kortene sier at dataene er hentet for andre skredtyper, med knapp for ny henting
  const ctx2 = await b.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', e => feil.push(String(e)));
  await stubNett(p2, [], Promise.resolve(), Promise.resolve());
  await p2.goto(SIDE);
  await p2.fill('#nord', '6870000');
  await p2.fill('#ost', '262000');
  await p2.press('#ost', 'Tab');
  await p2.check('input[name=skredtype][value=sno]');
  await p2.click('#ferdig-1');
  await p2.waitForSelector('#trinn-2', { state: 'visible', timeout: 10000 });
  await p2.selectOption('#krav', 'N200|ÅDT 500–3999');
  await p2.click('#ferdig-2');
  await p2.waitForSelector('#trinn-3', { state: 'visible', timeout: 5000 });
  await p2.check('input[name=spenn][value=midt]');
  await p2.click('#vis-spenn');
  await klikkCelle(p2, 0, 0);
  await p2.fill('#h-fra', '700');
  await p2.fill('#h-til', '900');
  await p2.click('#ferdig-3');
  await p2.waitForSelector('#temaer', { state: 'visible', timeout: 5000 });
  await p2.waitForFunction(() => AVKApp.henting() && AVKApp.henting().metFerdig, null, { timeout: 120000 });
  assert.strictEqual(await p2.locator(kort('doegnnedbor')).count(), 0, 'døgnnedbør er ikke aktivt for bare snøskred');
  await p2.check('input[name=skredtype][value=jord]');
  const dn2 = kort('doegnnedbor');
  await p2.waitForSelector(dn2, { timeout: 5000 });
  const UTDATERT = 'Klimadata er hentet for andre skredtyper. Hent data for de nye valgene.';
  assert.ok((await p2.innerText(dn2)).includes(UTDATERT), 'døgnnedbør: ' + await p2.innerText(dn2));
  assert.ok(await p2.isVisible(`${dn2} button.hent-nye`), 'knapp for ny henting');
  assert.ok(await p2.isDisabled(`${dn2} button.vis`), 'figur og fakta kan ikke vises med data for andre skredtyper');
  assert.ok((await p2.innerText(kort('nysno3'))).includes(UTDATERT), 'også kort for skredtypen som var valgt, viser meldingen');
  assert.strictEqual(await p2.evaluate(() => AVKKort.ctxFor(AVKApp.prosjekt(), 'doegnnedbor').met), null, 'metKlar gir ikke data hentet for andre skredtyper');
  await p2.click(`${dn2} button.hent-nye`);
  await p2.waitForFunction(() => AVKApp.henting().skredtyper.join(',') === 'sno,jord' || AVKApp.henting().skredtyper.join(',') === 'jord,sno', null, { timeout: 10000 });
  await p2.waitForFunction(() => AVKApp.henting().metFerdig, null, { timeout: 120000 });
  assert.ok(!(await p2.innerText(dn2)).includes(UTDATERT), 'meldingen forsvinner etter ny henting');
  assert.strictEqual(await p2.locator(`${dn2} button.hent-nye`).count(), 0);
  assert.ok(await p2.evaluate(() => !!AVKKort.ctxFor(AVKApp.prosjekt(), 'doegnnedbor').met), 'data for de nye valgene');
  await ctx2.close();

  assert.deepStrictEqual(feil, []);
  await b.close();
  console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
