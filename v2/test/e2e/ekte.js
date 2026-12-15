// Helhetstest mot ekte nettverk (Task 12). Ingen stubber: thredds.met.no, api01.nve.no, api.met.no og wms.geonorge.no brukes.
// To punkter: testpunktet med snøskred, og Nordkapp (N 7914820 Ø 892930) med jord- og sørpeskred.
// For hvert punkt: alle starttrinn, to temaer med forventning, figur og vurdering, eksport av hele kapittelet,
// og en gjennomgang av alle de andre aktive kortene for avvik. Logger tid for henting og antall forespørsler per vert.
// Kjøring: node v2/test/e2e/ekte.js   (tar 10–25 minutter; valgfri env: EKTE_PUNKT=1|2, EKTE_MAPPE=<mappe for .docx>)
// Bak en proxy: HTTPS_PROXY leses, og EKTE_IGNORER_TLS=1 aksepterer proxyens sertifikat.
const { chromium } = require('playwright');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SIDE = 'file://' + path.resolve(__dirname, '../../index.html');
const UT = fs.mkdtempSync(path.join(os.tmpdir(), 'avk2-ekte-'));
const BEHOLD = process.env.EKTE_MAPPE;
const VERTER = ['thredds.met.no', 'api01.nve.no', 'api.met.no', 'wms.geonorge.no'];
const MIN = 60000;

const PUNKTER = [
  { id: 1, navn: 'Ekte test testpunkt', nord: 6870000, ost: 262000, typer: ['sno'], temaer: ['nysno3', 'snodybde'],
    hfra: 700, htil: 900, celler: [[0, 0], [1, 0]] },
  { id: 2, navn: 'Ekte test Nordkapp', nord: 7914820, ost: 892930, typer: ['jord', 'sorpe'], temaer: ['doegnnedbor', 'vannpaasno'],
    hfra: 100, htil: 300, celler: [[0, 0]], jord: { areal: '0,4', helning: '30', varighet: '6-24t' } },
];

// ---------------------------------------------------------------- les .docx
const dekod = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const tekstAv = xml => [...xml.replace(/<w:br\/>/g, '<w:t>\n</w:t>').matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m => dekod(m[1])).join('');
function lesDocx(fil) {
  const unzip = (...a) => execFileSync('unzip', a, { maxBuffer: 128e6 }).toString('utf8');
  const xml = unzip('-p', fil, 'word/document.xml');
  const filer = unzip('-Z1', fil).split('\n').filter(Boolean);
  const avsnitt = [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(m => ({ tekst: tekstAv(m[0]), stil: (/<w:pStyle w:val="([^"]+)"/.exec(m[0]) || [])[1] || '' }));
  const rader = [...xml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(m => [...m[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(c => tekstAv(c[0])));
  return { xml, filer, avsnitt, rader, tekst: avsnitt.map(a => a.tekst).join('\n') };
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

// Forventningsfeltet er tall (tekstfelt), valg (select) eller tekst (textarea); temaer uten forventning har ingen .forv.
async function svarForventning(p, k) {
  const f = p.locator(`${k} .forventning .forv`);
  if (!await f.count()) return;
  const tag = await f.first().evaluate(e => e.tagName);
  if (tag === 'SELECT') await f.first().selectOption({ index: 1 });
  else await f.first().fill(tag === 'TEXTAREA' ? 'Oktober til mai.' : '10');
}

async function kjorPunkt(browser, pk, logg) {
  const ctxOpts = { viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true, ignoreHTTPSErrors: !!process.env.EKTE_IGNORER_TLS };
  const ctx = await browser.newContext(ctxOpts);
  const p = await ctx.newPage();
  p.setDefaultTimeout(60000);
  const feil = [], avvik = [], forespørsler = Object.fromEntries(VERTER.map(v => [v, 0])), andre = {};
  const nettstoy = [];   // feil fra eksterne API-er (HTTP 4xx/5xx, CORS ved 400 fra MET-arkivet): logges, men er ikke sidefeil
  p.on('pageerror', e => feil.push('pageerror: ' + e));
  p.on('console', m => {
    if (m.type() !== 'error') return;
    const t = `konsoll: ${m.text()} ${m.location().url || ''}`;
    (/Failed to load resource|blocked by CORS policy/.test(m.text()) ? nettstoy : feil).push(t);
  });
  p.on('request', q => {
    let h; try { h = new URL(q.url()).host; } catch (_) { return; }
    if (!/^https?:/.test(q.url())) return;
    if (h in forespørsler) forespørsler[h]++; else andre[h] = (andre[h] || 0) + 1;
  });
  const t0 = Date.now(), sek = () => Math.round((Date.now() - t0) / 1000);
  logg(`[${pk.id}] ${pk.navn}: start`);
  await p.goto(SIDE);

  // ---------- starttrinn 1–3
  await p.fill('#prosjektnavn', pk.navn);
  await p.fill('#nord', String(pk.nord));
  await p.fill('#ost', String(pk.ost));
  await p.press('#ost', 'Tab');
  for (const t of pk.typer) await p.check(`input[name=skredtype][value=${t}]`);
  await p.click('#ferdig-1');
  await p.waitForSelector('#trinn-2', { state: 'visible', timeout: 30000 });
  await p.selectOption('#krav', 'N200|ÅDT 500–3999');
  await p.click('#ferdig-2');
  await p.waitForSelector('#trinn-3', { state: 'visible', timeout: 10000 });
  await p.check('input[name=spenn][value=midt]');
  await p.click('#vis-spenn');
  await p.waitForSelector('#spenn-tabell', { state: 'visible', timeout: 30000 });
  for (const [di, dj] of pk.celler) await klikkCelle(p, di, dj);
  assert.strictEqual(await p.evaluate(() => AVKApp.prosjekt().losne.celler.length), pk.celler.length, 'valgte celler');
  await p.fill('#h-fra', String(pk.hfra));
  await p.fill('#h-til', String(pk.htil));
  await p.fill('#celle-begrunnelse', 'Cellene dekker løsneområdet.');
  if (pk.jord) {
    await p.fill('#felt-areal', pk.jord.areal);
    await p.fill('#felt-helning', pk.jord.helning);
    await p.check(`input[name=varighet][value="${pk.jord.varighet}"]`);
  }
  await p.click('#ferdig-3');
  await p.waitForSelector('#temaer', { state: 'visible', timeout: 10000 });
  logg(`[${pk.id}] starttrinn ferdig etter ${sek()} s; henter data`);

  // ---------- henting: MET og varsler hver for seg
  const tidMet = p.waitForFunction(() => AVKApp.henting() && AVKApp.henting().metFerdig, null, { timeout: 25 * MIN, polling: 1000 }).then(() => sek());
  const tidVarsler = p.waitForFunction(() => AVKApp.henting() && AVKApp.henting().varslerFerdig, null, { timeout: 25 * MIN, polling: 1000 }).then(() => sek());
  const [sMet, sVarsler] = await Promise.all([tidMet, tidVarsler]);
  const h = await p.evaluate(() => { const H = AVKApp.henting(); return { metFeil: H.metFeil || null, varslerFeil: (H.varsler && H.varsler.feil) || {} }; });
  logg(`[${pk.id}] henting: MET ferdig ${sMet} s, varsler ferdig ${sVarsler} s; metFeil=${JSON.stringify(h.metFeil)} varslerFeil=${JSON.stringify(h.varslerFeil)}`);
  if (h.metFeil) avvik.push('MET-henting feilet: ' + JSON.stringify(h.metFeil));
  for (const [k, v] of Object.entries(h.varslerFeil)) avvik.push(`Varsel-henting ${k} feilet: ${JSON.stringify(v)}`);
  const hentingTekst = (await p.innerText('#henting')).replace(/\s+/g, ' ');
  logg(`[${pk.id}] hentingstekst: ${hentingTekst}`);

  // ---------- to temaer: forventning, figur og fakta, vurdering
  const kort = id => `section.kort[data-tema="${id}"]`;
  for (const id of pk.temaer) {
    const k = kort(id);
    await p.waitForSelector(k, { state: 'visible', timeout: 10000 });
    await svarForventning(p, k);
    await p.click(`${k} button.vis`);
    await p.waitForSelector(`${k} .resultat`, { state: 'visible', timeout: 60000 });
    await p.waitForFunction(s => !!document.querySelector(s + ' .resultat .js-plotly-plot, ' + s + ' .resultat ul.fakta'), k, { timeout: 60000 });
    await p.fill(`${k} textarea.vurdering`, `Min vurdering for ${id}.`);
  }

  // ---------- alle andre aktive kort: vis resultatet og se etter avvik
  const aktive = await p.evaluate(() => AVKTilstand.aktiveTemaer(AVKApp.prosjekt(), AVKTemaer.REGISTER));
  for (const id of aktive) {
    if (pk.temaer.includes(id)) continue;
    const k = kort(id);
    try {
      if (!await p.locator(`${k} button.vis`).count()) { avvik.push(`${id}: ingen vis-knapp`); continue; }
      await svarForventning(p, k);
      await p.click(`${k} button.vis`);
      await p.waitForSelector(`${k} .resultat`, { state: 'visible', timeout: 60000 });
    } catch (e) { avvik.push(`${id}: kunne ikke vise resultatet (${String(e.message).split('\n')[0]})`); }
  }
  await p.waitForTimeout(2000);
  const kortTekst = await p.$$eval('section.kort', ks => ks.map(k => ({ id: k.dataset.tema, tekst: k.innerText.replace(/\s+/g, ' ').trim(), figurer: k.querySelectorAll('.js-plotly-plot').length })));
  for (const k of kortTekst) {
    if (/undefined|NaN|\[object|\bnull\b/.test(k.tekst)) avvik.push(`${k.id}: tekst med undefined/NaN/null: ${(/.{0,60}(undefined|NaN|\[object|\bnull\b).{0,60}/.exec(k.tekst) || [''])[0]}`);
    if (/mangler data|Kunne ikke hente/i.test(k.tekst)) avvik.push(`${k.id}: «${(/.{0,60}(mangler data|Kunne ikke hente).{0,80}/i.exec(k.tekst) || [''])[0]}»`);
  }
  const fakta = await p.evaluate(() => {
    const ut = []; document.querySelectorAll('section.kort .resultat').forEach(r => r.innerText.replace(/\bmfl\./g, 'mfl').split(/\n|(?<=\.)\s+/).map(s => s.trim()).filter(Boolean).forEach(s => ut.push(s)));
    return AVKTemaer.sjekkFakta(ut);
  });
  if (fakta.length) avvik.push('Faktaregelen brutt: ' + JSON.stringify(fakta));
  logg(`[${pk.id}] kort: ` + kortTekst.map(k => `${k.id}(${k.figurer} fig)`).join(', '));

  // ---------- eksport av hele kapittelet
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5 * MIN }), p.click('#eksporter-alt')]);
  const fil = path.join(UT, `punkt${pk.id}_` + dl.suggestedFilename().replace(/[^\w.-]/g, '_'));
  await dl.saveAs(fil);
  if (BEHOLD) { fs.mkdirSync(BEHOLD, { recursive: true }); fs.copyFileSync(fil, path.join(BEHOLD, `punkt${pk.id}.docx`)); }
  const d = lesDocx(fil);
  const storrelse = fs.statSync(fil).size;
  logg(`[${pk.id}] eksport ${dl.suggestedFilename()} (${storrelse} byte, ${d.filer.filter(f => /^word\/media\//.test(f)).length} figurer, ${d.avsnitt.length} avsnitt)`);
  assert.ok(storrelse > 10000, 'Word-filen har innhold');
  assert.ok(d.avsnitt.length > 20, 'Word-filen har avsnitt');
  assert.deepStrictEqual(d.rader[0], ['Tema', 'Status']);
  for (const id of pk.temaer) {
    const tittel = await p.evaluate(i => AVKTemaer.temaFor(i).tittel, id);
    assert.ok(d.avsnitt.some(a => a.stil === 'Heading3' && a.tekst === tittel), `Word: overskrift for ${tittel}`);
    assert.ok(d.tekst.includes(`Min vurdering for ${id}.`), `Word: vurdering for ${id}`);
  }
  if (/undefined|NaN/.test(d.tekst)) avvik.push('Word-teksten har undefined/NaN: ' + (/.{0,60}(undefined|NaN).{0,60}/.exec(d.tekst) || [''])[0]);
  if (/Figuren kunne ikke lages|Klimadata var ikke ferdig|Spenntabellen kunne ikke lages/.test(d.tekst)) avvik.push('Word har merknader om manglende figur/data');
  const status = Object.fromEntries(d.rader.slice(1, 1 + aktive.length));
  logg(`[${pk.id}] status i Word: ${JSON.stringify(status)}`);

  const sammendrag = { punkt: pk.id, navn: pk.navn, sekMet: sMet, sekVarsler: sVarsler, sekTotalt: sek(), forespørsler, andreVerter: andre, avvik, sidefeil: feil, varslerFeil: h.varslerFeil, nettverksfeil: { antall: nettstoy.length, eksempler: [...new Set(nettstoy.map(t => t.replace(/\d{4}-\d{2}(-\d{2})?/g, 'D').replace(/\/\d+\/1\//, '/ID/1/').slice(0, 220)))].slice(0, 6) } };
  await ctx.close();
  return sammendrag;
}

(async () => {
  const logg = s => console.log(new Date().toISOString().slice(11, 19) + ' ' + s);
  const opts = { env: Object.assign({}, process.env, { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }) };
  const px = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (px) opts.proxy = { server: px };
  const b = await chromium.launch(opts);
  const valgt = process.env.EKTE_PUNKT ? PUNKTER.filter(x => String(x.id) === process.env.EKTE_PUNKT) : PUNKTER;
  const alle = [];
  for (const pk of valgt) alle.push(await kjorPunkt(b, pk, logg));
  await b.close();
  console.log('\nSAMMENDRAG\n' + JSON.stringify(alle, null, 2));
  for (const s of alle) {
    assert.deepStrictEqual(s.sidefeil, [], `punkt ${s.punkt}: ingen sidefeil`);
    assert.deepStrictEqual(s.andreVerter, {}, `punkt ${s.punkt}: bare de fire vertene brukes`);
    assert.deepStrictEqual(s.varslerFeil, {}, `punkt ${s.punkt}: ingen varselfeil`);
  }
  console.log('OK', UT);
})().catch(e => { console.error(e); process.exit(1); });
