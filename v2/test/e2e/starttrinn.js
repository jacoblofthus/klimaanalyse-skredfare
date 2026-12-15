// Starttrinn 1 og 2: skredtyper styrer hentingen, fremdrift, lagring, prosjektfil og sjøpunkt.
// Nettverket er stubbet: thredds.met.no med syntetiske DAP-svar, NVE og api.met.no med fiksturer.
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { stubMet } = require('../hjelp/dapstub');

const SIDE = 'file://' + path.resolve(__dirname, '../../index.html');
const FIK = path.resolve(__dirname, '../fikstur');
const FEIL_FIL = 'Filen er ikke en prosjektfil fra Klimaanalyse skredfare versjon 2.';
const UTENFOR = 'Punktet ligger utenfor seNorge-dataene (sjø eller utenfor Norge). Velg et punkt på land.';
const LAGREFEIL = 'Kunne ikke lagre prosjektet i nettleseren. Lagre det som fil.';

async function stubNett(page, metUrler) {
  await page.route(/^https?:/, r => r.abort());           // ingen ekte trafikk
  const json = fil => r => r.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FIK, fil)) });
  await page.route(/api01\.nve\.no\/.*landslide/, json('nve_jord_1865_2020.json'));
  await page.route(/api01\.nve\.no\/.*avalanche/, json('nve_sno_3015_2023-01.json'));
  // MET-varslene svarer litt tregt, så varsellinja rekker å vises mens hentingen pågår
  await page.route(/api\.met\.no\/weatherapi\/metalerts/, r => setTimeout(() => json('met_2023-08.json')(r), 100));
  await stubMet(page, (k, t, y, x) => k === 'elevation' ? 500 : 1);
  page.on('request', q => { if (/thredds\.met\.no/.test(q.url())) metUrler.push(q.url()); });
}

const tekst = (page, sel) => page.textContent(sel);
const vent = (page, sel, re, timeout = 60000) =>
  page.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s).textContent), [sel, re.source], { timeout });

(async () => {
  const b = await chromium.launch();
  const feil = [];

  // ---------- trinn 1 og 2, henting styrt av skredtype
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  p.on('pageerror', e => feil.push(String(e)));
  const urler = [];
  await stubNett(p, urler);
  await p.goto(SIDE);

  assert.ok(await p.isDisabled('#ferdig-1'), 'ferdig-1 skal være deaktivert uten punkt og skredtype');
  await p.fill('#prosjektnavn', 'Testvei');
  await p.fill('#nord', '6870000');
  await p.fill('#ost', '262000');
  await p.press('#ost', 'Tab');
  assert.ok(await p.isDisabled('#ferdig-1'), 'ferdig-1 skal være deaktivert uten skredtype');
  assert.ok(await p.isHidden('#trinn-2'), 'trinn 2 skal være skjult før trinn 1 er ferdig');
  await p.check('input[name=skredtype][value=jord]');
  assert.ok(await p.isEnabled('#ferdig-1'), 'ferdig-1 skal være aktiv med punkt og skredtype');
  await p.click('#ferdig-1');

  await p.waitForSelector('#henting', { state: 'visible', timeout: 10000 });
  assert.match(await p.innerText('#henting'), /\d+ %/, '#henting skal vise prosent');
  assert.ok(await p.isVisible('#trinn-2'), 'trinn 2 skal åpnes');
  assert.match(await p.innerText('#henting'), /Henter varsler fra NVE og MET … \(kan ta flere minutter\)/);
  assert.ok(await p.isDisabled('#ferdig-2'), 'ferdig-2 skal være deaktivert uten krav');
  await p.selectOption('#krav', 'N200|ÅDT 500–3999');
  await vent(p, '#trinn-2', /T = 50 år/, 5000);
  assert.match(await tekst(p, '#trinn-2'), /T er returperioden for klimaverdien og er ikke årlig skredsannsynlighet\./);
  assert.ok(await p.isEnabled('#ferdig-2'));

  await p.waitForSelector('#henting-ferdig', { state: 'visible', timeout: 120000 });
  assert.match(await p.innerText('#henting'), /100 %/);
  const bare = urler.map(u => u.split('?')[0]);
  assert.ok(bare.some(u => /seNorge2018_\d{4}\.nc/.test(u)), 'rr/tg skal hentes');
  assert.ok(urler.some(u => /\?rr%5B.*,tg%5B/.test(u)), 'tg skal hentes sammen med rr');
  assert.ok(bare.some(u => u.includes('/qtt/')), 'qtt skal hentes');
  assert.ok(bare.some(u => u.includes('/qsw/')), 'qsw skal hentes');
  const ulovlig = bare.filter(u => /\/(sd|fsw|sdfsw)\//.test(u));
  assert.deepStrictEqual(ulovlig, [], 'sd, fsw og sdfsw skal ikke hentes for jord');

  // ---------- omlasting: skredtype og krav gjenopprettes
  await p.reload();
  await p.waitForSelector('#trinn-2', { state: 'visible', timeout: 5000 });
  assert.ok(await p.isChecked('input[name=skredtype][value=jord]'), 'jord skal være valgt etter omlasting');
  for (const v of ['sno', 'sorpe', 'stein']) assert.ok(!(await p.isChecked(`input[name=skredtype][value=${v}]`)), v + ' skal ikke være valgt');
  assert.strictEqual(await p.inputValue('#krav'), 'N200|ÅDT 500–3999');
  assert.strictEqual(await p.inputValue('#nord'), '6870000');
  assert.strictEqual(await p.inputValue('#prosjektnavn'), 'Testvei');
  assert.match(await p.innerText('#pm-liste'), /Testvei/, 'prosjektet skal stå i lista over lagrede prosjekter');

  // ---------- Review 4: ugyldig prosjektfil endrer ikke det åpne prosjektet
  for (const innhold of ['{"versjon":1,"id":"x"}', 'ikke json']) {
    await p.setInputFiles('#pm-fil', { name: 'feil.json', mimeType: 'application/json', buffer: Buffer.from(innhold) });
    await vent(p, '#melding', new RegExp(FEIL_FIL.replace(/\./g, '\\.')), 5000);
    assert.strictEqual(await p.inputValue('#nord'), '6870000', '#nord skal være uendret');
    assert.strictEqual(await p.inputValue('#prosjektnavn'), 'Testvei');
  }

  // ---------- prosjektfil med samme id: spør før overskriving
  const fraFil = await p.evaluate(() => { const q = JSON.parse(AVKTilstand.tilJson(AVKApp.prosjekt())); q.navn = 'Fra fil'; q.nord = 6871000; return JSON.stringify(q); });
  let spurt = '';
  p.once('dialog', d => { spurt = d.message(); d.dismiss(); });
  await p.setInputFiles('#pm-fil', { name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(fraFil) });
  await p.waitForTimeout(300);
  assert.match(spurt, /finnes allerede/, 'skal spørre før overskriving');
  assert.strictEqual(await p.inputValue('#prosjektnavn'), 'Testvei', 'avbrutt: prosjektet skal være uendret');
  p.once('dialog', d => d.accept());
  await p.setInputFiles('#pm-fil', { name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(fraFil) });
  await p.waitForFunction(() => document.querySelector('#prosjektnavn').value === 'Fra fil', null, { timeout: 5000 });
  assert.strictEqual(await p.inputValue('#nord'), '6871000');

  // ---------- lagring som feiler: melding, arbeidet beholdes
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); }; });
  await p.fill('#prosjektnavn', 'Ikke lagret');
  await vent(p, '#melding', new RegExp(LAGREFEIL.replace(/\./g, '\\.')), 5000);
  assert.strictEqual(await p.inputValue('#prosjektnavn'), 'Ikke lagret');
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().navn), 'Ikke lagret');
  await ctx.close();

  // ---------- sjøpunkt: melding fra landsrasteret, ingen henting
  const ctx2 = await b.newContext();
  const s = await ctx2.newPage();
  s.on('pageerror', e => feil.push(String(e)));
  const urler2 = [];
  await stubNett(s, urler2);
  await s.goto(SIDE);
  await s.fill('#nord', '7000000');
  await s.fill('#ost', '50000');
  await s.press('#ost', 'Tab');
  await s.check('input[name=skredtype][value=jord]');
  await s.click('#ferdig-1');
  await vent(s, '#punkt-melding', /utenfor seNorge-dataene/, 5000);
  assert.strictEqual((await tekst(s, '#punkt-melding')).trim(), UTENFOR);
  await s.waitForTimeout(500);
  assert.deepStrictEqual(urler2, [], 'ingen henting for sjøpunkt');
  assert.ok(await s.isHidden('#trinn-2'), 'trinn 2 skal ikke åpnes for sjøpunkt');
  assert.ok(await s.isChecked('input[name=skredtype][value=jord]'), 'valget skal stå');
  await ctx2.close();

  // ---------- varsel-API feiler: norsk melding og knapp for nytt forsøk, klimadata hentes likevel
  const ctx3 = await b.newContext();
  const f = await ctx3.newPage();
  f.on('pageerror', e => feil.push(String(e)));
  await stubNett(f, []);
  await f.route(/api01\.nve\.no\/.*landslide/, r => r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, body: 'Bad Request' }));
  await f.goto(SIDE);
  await f.fill('#nord', '6870000');
  await f.fill('#ost', '262000');
  await f.press('#ost', 'Tab');
  await f.check('input[name=skredtype][value=jord]');
  await f.click('#ferdig-1');
  await f.waitForSelector('#henting-igjen', { state: 'visible', timeout: 120000 });
  assert.match(await f.innerText('#henting'), /Kunne ikke hente varsler fra NVE \(jordskred\)\. Prøv igjen\./);
  assert.match(await f.innerText('#henting'), /Klimadata fra MET \(seNorge\) er hentet\./);
  assert.ok(await f.isHidden('#henting-ferdig'));
  await ctx3.close();

  assert.deepStrictEqual(feil, []);
  await b.close();
  console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
