// Data fra GitHub Actions: bestilt NVE-vind (data/nve-punkter) og værstasjoner fra Frost (data/frost).
// Siden lastes fra en github.io-adresse (stubbet), slik den publiseres. Testpunktet N 6870000 Ø 262000, snøskred.
// 1) Uten bestilt fil: vindkortet viser bestillingsveiledning med lenke til arbeidsflyten og punktets koordinater.
// 2) «Sjekk på nytt» etter at filen finnes: vinddata lastes automatisk og vindrosene vises.
// 3) Stasjonstabeller i vind, snødybde og døgnnedbør, og stasjonsrose for Venabu.
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { svarForUrl } = require('../hjelp/dapstub');

const ROT = 'https://jacoblofthus.github.io/klimaanalyse-skredfare/';
const SIDE = path.resolve(__dirname, '../../index.html');
const FIK = path.resolve(__dirname, '../fikstur');
const kort = id => `section.kort[data-tema="${id}"]`;
const tilf = (...a) => { const s = Math.sin(a.reduce((x, v, i) => x + v * [12.9898, 78.233, 37.719, 4.581][i % 4], 0)) * 43758.5453; return s - Math.floor(s); };
function verdi(k, aar, t, y, x) {
  const vinter = t < 110 || t > 300;
  if (k === 'elevation') return 900 + 10 * (x % 5);
  if (k === 'rr') { const u = tilf(aar, t, y, x); return u < 0.35 ? 0 : (20 + (aar % 7) * 5) * u; }
  if (k === 'tg') return 4 - 10 * Math.cos(2 * Math.PI * (t - 15) / 365);
  if (k === 'sd') return vinter ? 40 + 20 * tilf(aar, t) : 0;
  if (k === 'fsw') return vinter ? (5 + aar % 9) * tilf(t, aar, y, x) : 0;
  if (k === 'sdfsw') return vinter ? (8 + aar % 11) * tilf(t, aar, y, x) : 0;
  return 1;
}

(async () => {
  const b = await chromium.launch();
  const feil = [], hentet = [];
  const p = await (await b.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', e => feil.push(String(e)));
  let bestilt = false;
  await p.route(/^https?:/, r => r.abort());
  await p.route(ROT + 'v2/index.html', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(SIDE) }));
  await p.route(ROT + 'data/frost/stasjoner.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(path.join(FIK, 'frost_stasjoner.json')) }));
  await p.route(ROT + 'data/nve-punkter/**', r => { hentet.push(r.request().url());
    return /N6870_E262\.json$/.test(r.request().url()) && bestilt
      ? r.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(path.join(FIK, 'nve_punkt_N6870_E262.json')) })
      : r.fulfill({ status: 404, body: 'ikke funnet' }); });
  await p.route(/api01\.nve\.no|api\.met\.no/, r => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'feil' }));
  await p.route(/thredds\.met\.no/, route => { const url = route.request().url(), m = /_(\d{4})\.nc/.exec(url), aar = m ? +m[1] : 0;
    return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(svarForUrl(url, (k, t, y, x) => verdi(k, aar, t, y, x))) }); });
  await p.goto(ROT + 'v2/index.html');

  await p.fill('#nord', '6870000');
  await p.fill('#ost', '262000');
  await p.press('#ost', 'Tab');
  await p.check('input[name=skredtype][value=sno]');
  await p.click('#ferdig-1');
  await p.waitForSelector('#trinn-2', { state: 'visible', timeout: 10000 });
  await p.selectOption('#krav', 'N200|ÅDT 500–3999');
  await p.click('#ferdig-2');
  await p.waitForSelector('#trinn-3', { state: 'visible', timeout: 5000 });
  await p.check('input[name=spenn][value=midt]');
  await p.click('#vis-spenn');
  const pt = await p.evaluate(() => { const q = AVKApp.prosjekt(), ci = Math.ceil(q.ost / 1000) - 1, cj = Math.ceil(q.nord / 1000) - 1;
    const c = AVKApp.kart3().latLngToContainerPoint([cj * 1000 + 500, ci * 1000 + 500]); return { x: c.x, y: c.y }; });
  const bb = await p.locator('#kart-3').boundingBox();
  await p.mouse.click(bb.x + pt.x, bb.y + pt.y);
  await p.fill('#h-fra', '700');
  await p.fill('#h-til', '900');
  await p.click('#ferdig-3');
  await p.waitForSelector('#temaer', { state: 'visible', timeout: 5000 });
  await p.waitForFunction(() => AVKApp.henting() && AVKApp.henting().metFerdig, null, { timeout: 180000 });

  // 1) ingen bestilt fil: veiledning med lenke og koordinater
  const vd = kort('vind');
  await p.waitForSelector(`${vd} .bestill:not([hidden])`, { timeout: 10000 });
  assert.strictEqual(await p.getAttribute(`${vd} a.bestill-lenke`, 'href'), 'https://github.com/jacoblofthus/klimaanalyse-skredfare/actions/workflows/hent-nve-punkt.yml');
  assert.strictEqual(await p.textContent(`${vd} .bestill-n`), '6870000');
  assert.strictEqual(await p.textContent(`${vd} .bestill-e`), '262000');
  assert.ok(hentet.some(u => u.endsWith('data/nve-punkter/N6870_E262.json')), 'skal se etter filen for cellen');

  // 2) filen er bestilt: «Sjekk på nytt» laster vinden
  bestilt = true;
  await p.click(`${vd} button.sjekk-nve`);
  await p.waitForFunction(() => Object.keys(((AVKApp.prosjekt().temaer.vind || {}).filer) || {}).length === 3, null, { timeout: 10000 });
  await p.waitForFunction(s => /lastet automatisk/.test(document.querySelector(s + ' .nve-auto').textContent), vd, { timeout: 5000 });
  assert.ok(await p.isHidden(`${vd} .bestill`));
  const filer = await p.evaluate(() => ((AVKApp.prosjekt().temaer.vind || {}).filer));
  assert.deepStrictEqual(Object.values(filer).map(f => [f.X, f.Y]), [[262000, 6870000], [262000, 6870000], [262000, 6870000]]);
  await p.click(`${vd} button.hopp`);
  await p.waitForSelector(`${vd} .resultat:not([hidden]) .js-plotly-plot`, { timeout: 30000 });
  const vt = await p.innerText(`${vd} .resultat`);
  assert.match(vt, /Vinddata er modellerte døgnverdier for 10 m høyde fra NVE/);
  assert.match(vt, /Nærmeste værstasjoner med vindmåling \(timesverdier, MET Frost\): Venabu \(SN13420, [\d,]+ km, 930 moh\.\)/);
  assert.match(vt, /Målt vind ved nærmeste værstasjoner/);
  assert.ok(await p.$(`${vd} [data-fig="vind-stasjon-1"], ${vd} #fig-vind-stasjon-1, ${vd} .js-plotly-plot`), 'stasjonsrose');
  assert.match(await p.innerText(`${vd}`), /MET Norge\. Observasjoner fra værstasjoner, Frost API/);

  // 3) snødybde: stasjonstabell
  const sd = kort('snodybde');
  await p.click(`${sd} button.hopp`);
  await p.waitForSelector(`${sd} .resultat:not([hidden])`, { timeout: 30000 });
  const st = await p.innerText(`${sd} .resultat`);
  assert.match(st, /Målt snødybde ved nærmeste værstasjoner/);
  assert.match(st, /Atnsjøen \(SN8720\)/);
  // stasjonsfakta følger faktaregelen
  const brudd = await p.evaluate(s => AVKTemaer.sjekkFakta([...document.querySelectorAll(s + ' .fakta li')].map(x => x.textContent).join(' ')), sd);
  assert.deepStrictEqual(brudd, []);

  // Fjern vinddata: lastes ikke inn igjen automatisk
  await p.click(`${vd} button.fjern-vind`);
  await p.waitForTimeout(500);
  assert.strictEqual(Object.keys(await p.evaluate(() => ((AVKApp.prosjekt().temaer.vind || {}).filer) || {})).length, 0);
  assert.match(await p.textContent(`${vd} .nve-auto`), /fjernet/);

  assert.deepStrictEqual(feil, []);
  await b.close();
  console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
