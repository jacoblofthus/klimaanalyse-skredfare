// Starttrinn 3: løsneområde. Testpunktet (N 6870000 Ø 262000), stubbet nettverk.
// Forventning om spennet før spenntabellen vises, cellevalg i kartet, felt og varighet for jord,
// døgnnedbør T år når klimadata er hentet, og mellomlagrede varsler ved omlasting (ruling 12b).
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { svarForUrl } = require('../hjelp/dapstub');

const SIDE = 'file://' + path.resolve(__dirname, '../../index.html');
const FIK = path.resolve(__dirname, '../fikstur');
const NVE11 = 'https://publikasjoner.nve.no/eksternrapport/2021/eksternrapport2021_11.pdf';
const SKJERM = process.env.SKJERMBILDE;   // valgfri sti for skjermbilde av trinn 3

// Syntetisk døgnnedbør som varierer fra år til år og celle til celle, så Gumbel kan tilpasses i hver celle.
const rr = (aar, t, y, x) => { const s = Math.sin(aar * 7.13 + t * 12.9898 + x * 78.233 + y * 3.7) * 43758.5453; return (20 + (aar % 7) * 5 + x % 5) * (s - Math.floor(s)); };
// Som stubMet i dapstub.js, men verdien kan avhenge av året i filnavnet.
async function stubMetAar(page, verdi) {
  await page.route(/thredds\.met\.no/, route => {
    const url = route.request().url(), m = /_(\d{4})\.nc/.exec(url), aar = m ? +m[1] : 0;
    return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(svarForUrl(url, (k, t, y, x) => verdi(k, aar, t, y, x))) });
  });
}

async function stubNett(page, nveUrler, slipp) {
  await page.route(/^https?:/, r => r.abort());
  const json = fil => r => r.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FIK, fil)) });
  await page.route(/api01\.nve\.no\/.*landslide/, json('nve_jord_1865_2020.json'));
  await page.route(/api01\.nve\.no\/.*avalanche/, json('nve_sno_3015_2023-01.json'));
  await page.route(/api\.met\.no\/weatherapi\/metalerts/, json('met_2023-08.json'));
  await stubMetAar(page, (k, aar, t, y, x) => k === 'elevation' ? 500 + 10 * x : k === 'rr' ? rr(aar, t, y, x) : 1);
  if (slipp) await page.route(/thredds\.met\.no/, async r => { await slipp; r.fallback(); });   // holder MET-svarene tilbake
  page.on('request', q => { if (/api01\.nve\.no/.test(q.url())) nveUrler.push(q.url()); });
}

// Klikker midt i cellen (ci + di, cj + dj) i kartet i trinn 3.
async function klikkCelle(page, di, dj) {
  const pt = await page.evaluate(([di, dj]) => {
    const p = AVKApp.prosjekt(), ci = Math.ceil(p.ost / 1000) - 1, cj = Math.ceil(p.nord / 1000) - 1;
    const c = AVKApp.kart3().latLngToContainerPoint([(cj + dj) * 1000 + 500, (ci + di) * 1000 + 500]);
    return { x: c.x, y: c.y };
  }, [di, dj]);
  const b = await page.locator('#kart-3').boundingBox();
  await page.mouse.click(b.x + pt.x, b.y + pt.y);
}

const setninger = t => t.split(/\n|(?<=\.)\s+/).map(s => s.trim()).filter(Boolean);

(async () => {
  const b = await chromium.launch();
  const feil = [];
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', e => feil.push(String(e)));
  const nve = [];
  let slippMet; const slipp = new Promise(r => { slippMet = r; });
  await stubNett(p, nve, slipp);
  await p.goto(SIDE);

  // ---------- trinn 1 og 2
  await p.fill('#nord', '6870000');
  await p.fill('#ost', '262000');
  await p.press('#ost', 'Tab');
  await p.check('input[name=skredtype][value=jord]');
  await p.click('#ferdig-1');
  await p.waitForSelector('#trinn-2', { state: 'visible', timeout: 10000 });
  await p.selectOption('#krav', 'N200|ÅDT 500–3999');      // T = 50 år
  await p.click('#ferdig-2');
  await p.waitForSelector('#trinn-3', { state: 'visible', timeout: 5000 });

  // ---------- døgnnedbør T år er grå til klimadata er hentet
  const opt = await p.evaluate(() => [...document.querySelectorAll('#raster-param option')].map(o => ({ v: o.value, t: o.textContent, d: o.disabled })));
  const dn = opt.find(o => o.v === 'doegnnedbor');
  assert.ok(dn, 'døgnnedbør skal være et valg med jord: ' + JSON.stringify(opt));
  assert.ok(dn.d, 'døgnnedbør skal være deaktivert før klimadata er hentet');
  assert.match(dn.t, /Døgnnedbør 50 år.*kommer når klimadata er hentet/);
  assert.ok(opt.some(o => o.v === 'rr3' && !o.d), '3-døgns nedbør fra landsrasteret skal kunne velges');

  // ---------- forventning før spennet
  assert.ok(await p.isHidden('#spenn-tabell'), 'spenntabellen skal være skjult før forventning');
  assert.ok(await p.isDisabled('#vis-spenn'), '#vis-spenn skal være deaktivert før forventning');
  await klikkCelle(p, 1, 0);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().losne.celler.length), 0, 'celler kan ikke velges før spennet er vist');
  await p.check('input[name=spenn][value=midt]');
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().losne.forventningSpenn), 'midt');
  assert.ok(await p.isHidden('#spenn-tabell'), 'spenntabellen skal være skjult til #vis-spenn er klikket');
  assert.ok(await p.isEnabled('#vis-spenn'));
  await p.click('#vis-spenn');
  await p.waitForSelector('#spenn-tabell', { state: 'visible', timeout: 5000 });
  const tab0 = await p.innerText('#spenn-tabell');
  for (const v of ['3 × 3 km', '5 × 5 km', '7 × 7 km', 'Snitt', 'Min', 'Maks', 'Punktets celle', '50 år']) assert.ok(tab0.includes(v), `tabellen skal vise «${v}»: ${tab0}`);
  assert.match(tab0, /Du svarte: midt i spennet/);

  // ---------- velg to celler; klikk igjen fjerner
  await klikkCelle(p, 1, 0);
  await klikkCelle(p, -1, 2);
  await klikkCelle(p, 2, 2);
  await klikkCelle(p, 2, 2);
  // Ruling 16: cellevalget er begrenset til 7 × 7 celler; grensen står i hjelpeteksten og i meldingen ved klikk utenfor
  const GRENSE = 'Celler kan velges innenfor 3 km fra punktet (7 × 7 celler). Flytt punktet hvis løsneområdet ligger lenger unna.';
  assert.ok((await p.innerText('#kart3-hjelp')).includes(GRENSE), 'hjelpeteksten nevner grensen');
  await klikkCelle(p, 4, 0);
  assert.strictEqual(await p.innerText('#kart3-melding'), GRENSE, 'melding ved klikk utenfor 7 × 7 celler');
  const celler = await p.evaluate(() => AVKApp.prosjekt().losne.celler);
  assert.strictEqual(celler.length, 2, 'to celler skal være valgt: ' + JSON.stringify(celler));
  assert.deepStrictEqual(celler, [{ i: 262, j: 6869 }, { i: 260, j: 6871 }]);
  assert.strictEqual(await p.locator('#spenn-tabell tr[data-vindu="7"] .vv').count(), 2, 'tabellen skal vise to verdier for de valgte cellene');
  assert.strictEqual(await p.locator('#kart-3 path[stroke-width="4"]').count(), 2, 'valgte celler skal ha tykk kant');
  const brudd = await p.evaluate(s => AVKTemaer.sjekkFakta(s), setninger(await p.innerText('#spenn-tabell')));
  assert.deepStrictEqual(brudd, [], 'teksten i spenntabellen skal være fakta');
  await p.evaluate(() => { document.querySelector('#spenn-tabell table').dataset.merke = '1'; });
  await p.fill('#celle-begrunnelse', 'Cellene dekker løsneområdet i 700–900 moh.');
  assert.ok(await p.evaluate(() => document.querySelector('#spenn-tabell table').dataset.merke === '1'), 'spenntabellen skal ikke skrives om ved tasting i begrunnelsen');
  assert.match(await p.evaluate(() => AVKApp.prosjekt().losne.begrunnelse), /700–900/);

  // ---------- jord: felt og varighet kreves
  for (const id of ['#felt-areal', '#felt-helning', '#felt-begrunnelse']) assert.ok(await p.isVisible(id), id + ' skal vises med jord');
  assert.strictEqual(await p.locator('input[name=varighet]').count(), 3);
  assert.ok(await p.isDisabled('#ferdig-3'));
  await p.fill('#h-fra', '700');
  await p.fill('#h-til', '900');
  assert.ok(await p.isDisabled('#ferdig-3'), '#ferdig-3 skal være deaktivert uten areal og varighet');
  await p.fill('#felt-areal', 'ca 2');
  assert.match(await p.innerText('#felt-melding'), /Skriv areal som tall i km²/);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().losne.felt.arealKm2), null);
  await p.fill('#felt-helning', 'bratt');
  assert.match(await p.innerText('#felt-melding'), /Skriv helning som tall i grader/);
  await p.fill('#felt-helning', '');
  await p.fill('#felt-areal', '0,4');
  assert.strictEqual((await p.innerText('#felt-melding')).trim(), '', 'meldingen skal forsvinne med gyldig tall');
  assert.ok(await p.isDisabled('#ferdig-3'), '#ferdig-3 skal være deaktivert uten varighet');
  await p.fill('#felt-helning', '30');
  await p.check('input[name=varighet][value="6-24t"]');
  assert.ok(await p.isEnabled('#ferdig-3'), '#ferdig-3 skal være aktiv med høyder, celler, areal og varighet');
  assert.deepStrictEqual(await p.evaluate(() => { const f = AVKApp.prosjekt().losne.felt; return [f.arealKm2, f.helningGrader, f.varighet]; }), [0.4, 30, '6-24t']);
  const vt = await p.innerText('#varighet-fakta');
  assert.match(vt, /tabell 4/);
  assert.match(vt, /Vestlandet\s+6–24 timer/);
  assert.match(vt, /responstid/);
  assert.strictEqual(await p.getAttribute('#varighet-fakta a', 'href'), NVE11);
  assert.deepStrictEqual(await p.evaluate(s => AVKTemaer.sjekkFakta(s), setninger(vt)), [], 'varighetsteksten skal være fakta');
  await p.click('#ferdig-3');
  assert.ok(await p.evaluate(() => document.querySelector('#trinnliste li[data-trinn="3"]').classList.contains('ferdig')));

  // ---------- døgnnedbør når klimadata er hentet
  slippMet();
  await p.waitForSelector('#henting-ferdig', { state: 'visible', timeout: 120000 });
  await p.waitForFunction(() => !document.querySelector('#raster-param option[value=doegnnedbor]').disabled, null, { timeout: 10000 });
  assert.doesNotMatch(await p.textContent('#raster-param option[value=doegnnedbor]'), /kommer når/);
  await p.selectOption('#raster-param', 'doegnnedbor');
  const tab1 = await p.innerText('#spenn-tabell');
  assert.match(tab1, /Døgnnedbør/);
  assert.strictEqual(await p.locator('#spenn-tabell tr[data-vindu="7"] .vv').count(), 2);
  assert.deepStrictEqual(await p.evaluate(s => AVKTemaer.sjekkFakta(s), setninger(tab1)), []);
  if (SKJERM) await p.locator('#trinn-3').screenshot({ path: SKJERM });

  // ---------- omlasting: løsneområdet står, og varslene kommer fra mellomlageret (ingen kall til api01.nve.no)
  const forRelast = nve.length;
  assert.ok(forRelast > 0, 'første lasting skal hente varsler fra NVE');
  await p.reload();
  await p.waitForSelector('#henting-ferdig', { state: 'visible', timeout: 120000 });
  assert.strictEqual(nve.length, forRelast, 'andre lasting skal ikke gjøre forespørsler mot api01.nve.no');
  assert.ok(await p.isVisible('#trinn-3'));
  assert.strictEqual(await p.inputValue('#h-fra'), '700');
  assert.strictEqual(await p.inputValue('#felt-areal'), '0,4');
  assert.ok(await p.isChecked('input[name=spenn][value=midt]'));
  assert.ok(await p.isChecked('input[name=varighet][value="6-24t"]'));
  assert.match(await p.inputValue('#celle-begrunnelse'), /700–900/);
  await p.waitForSelector('#spenn-tabell', { state: 'visible', timeout: 5000 });
  assert.strictEqual(await p.locator('#spenn-tabell tr[data-vindu="7"] .vv').count(), 2);

  // ---------- uten jord: ingen felt eller varighet, nysnø kan velges med snøskred
  await p.uncheck('input[name=skredtype][value=jord]');
  await p.check('input[name=skredtype][value=sno]');
  for (const id of ['#felt-areal', '#felt-helning', '#felt-begrunnelse', '#varighet-fakta']) assert.ok(await p.isHidden(id), id + ' skal være skjult uten jord');
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('#raster-param option')].some(o => o.value === 'hn3')));
  assert.ok(await p.isEnabled('#ferdig-3'), 'uten jord trengs ikke feltet');
  await ctx.close();

  assert.deepStrictEqual(feil, []);
  await b.close();
  console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
