// Røyktest: åpner den bygde filen uten nettverk og sjekker skallet.
const { chromium } = require('playwright');
const assert = require('node:assert');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const feil = [];
  p.on('pageerror', e => feil.push(String(e)));
  await p.route(/^https?:/, r => r.abort());
  await p.goto('file:///home/user/klimaanalyse-skredfare/v2/index.html');
  await p.waitForTimeout(1500);
  assert.match(await p.textContent('h1'), /Klimaanalyse skredfare – versjon 2/);
  assert.ok(await p.isVisible('#trinn-1'), '#trinn-1 skal være synlig');
  const g = await p.evaluate(() => ['AVK2_RAST', 'AVK2_KSS_GZ', 'AVK2_KOMM_GZ', 'AVK2_TESTPUNKT'].filter(k => !window[k]));
  assert.deepStrictEqual(g, [], 'mangler globaler');
  assert.deepStrictEqual(feil, []);
  await b.close();
  console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
