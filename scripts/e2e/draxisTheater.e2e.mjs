#!/usr/bin/env node
/**
 * Browser check for the DRAXIS Comparative Anatomy Theater and existing DRAXIS navigation.
 *
 * Requires a built `dist/` served locally and Playwright with Chromium available:
 *   npm run build && npx vite preview --port 4179 &
 *   node scripts/e2e/draxisTheater.e2e.mjs [baseUrl] [outDir]
 *
 * Not part of `npm test` (no browser in CI). Exits non-zero on any failed check.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// CommonJS resolution so a globally installed Playwright (NODE_PATH) is found too.
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.argv[2] || 'http://localhost:4179';
const OUT = process.argv[3] || path.resolve('e2e-output');
fs.mkdirSync(OUT, { recursive: true });

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failures.push(msg);
};

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

const dbg = () => page.evaluate(() => window.__DRAXIS_DEBUG__);
const theater = () => page.evaluate(() => window.__DRAXIS_DEBUG__?.theater);
const waitFor = async (fn, label, timeout = 60000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await fn()) return true;
    await page.waitForTimeout(150);
  }
  check(false, `timed out: ${label}`);
  return false;
};
const clickMode = (m) => page.click(`.mode-btn[data-mode="${m}"]`);

await page.goto(`${BASE}/draxis.html`);
await waitFor(async () => (await dbg())?.totalModels === 65, 'DRAXIS boots with 65 models');

// ---------------------------------------------------------------- existing navigation
for (const m of ['inspect', 'environment', 'compare', 'sandbox', 'inspect']) {
  await clickMode(m);
  await page.waitForTimeout(400);
  const d = await dbg();
  check(d.mode === m, `navigation: mode ${m} active`);
  check(d.theater.active === false && d.theater.renderer === false, `navigation: theater inactive in ${m}`);
}
await waitFor(async () => (await dbg()).drawCalls > 0, 'inspect primary viewport draws');
check(await page.locator('a.dx-btn[href="./index.html"]').count() === 1, 'navigation: Fallenstar Simulator link preserved');

// ---------------------------------------------------------------- theater activation
await clickMode('theater');
await waitFor(async () => (await theater())?.slots?.every((s) => s), 'theater loads both default specimens');
let t = await theater();
check(t.active && t.renderer, 'theater: active with its own renderer');
check(t.slots[0].id === '029_ringthroat' && t.slots[1].id === '044_gorevault', 'theater: defaults are the Inspect and Compare selections');
for (const s of t.slots) check(Math.abs(s.placedBox[0][1]) < 1e-6, `alignment: ${s.id} stands on the common baseline`);
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, '01_theater_default.png') });

// Canonical scale unavailable for estimated strains
await page.click('.dx-th-scale[data-scale="canonical"]');
await page.waitForTimeout(200);
let banner = await page.textContent('.dx-th-banner');
check(/Canonical scale unavailable/.test(banner) && /RINGTHROAT/.test(banner) && /NOT to scale/.test(banner), 'canonical: explicit unavailable state names the unconfirmed specimens');
t = await theater();
check(t.scaleAvailable === false, 'canonical: engine reports unavailable');

// Egg vs Egg — confirmed measurement -> canonical scale available
await page.click('.dx-th-slot[data-slot="0"]');
await page.click('.dx-item[data-id="000_the_egg"]');
await page.click('.dx-th-slot[data-slot="1"]');
await page.click('.dx-item[data-id="000_the_egg"]');
await waitFor(async () => (await theater()).slots.every((s) => s?.id === '000_the_egg'), 'egg loaded in both slots');
banner = await page.textContent('.dx-th-banner');
check(/CANONICAL SCALE/.test(banner) && /grid cell = .* m/.test(banner), 'canonical: available for Egg vs Egg with metric grid');
check(/confirmed/.test(await page.textContent('#dx-inspector')), 'card: canonical scale marked confirmed');

// Back to a mixed pair in normalized mode
await page.click('.dx-th-scale[data-scale="normalized"]');
await page.click('.dx-th-slot[data-slot="1"]');
await page.click('.dx-item[data-id="044_gorevault"]');
await waitFor(async () => (await theater()).slots[1]?.id === '044_gorevault', 'gorevault into B');

// Synchronized controls: one shared camera; orbit drag moves it for both halves
const camBefore = await page.evaluate(() => window.__DRAXIS_THEATER__.activeCamera.position.toArray());
const box = await page.locator('.dx-theater-canvas').boundingBox();
await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.45, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
const camAfter = await page.evaluate(() => window.__DRAXIS_THEATER__.activeCamera.position.toArray());
check(camBefore.some((v, i) => Math.abs(v - camAfter[i]) > 1e-3), 'sync: orbit drag on left half moves the shared camera');
await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.5);
await page.mouse.wheel(0, 400);
await page.waitForTimeout(300);
const camZoom = await page.evaluate(() => window.__DRAXIS_THEATER__.activeCamera.position.toArray());
check(camZoom.some((v, i) => Math.abs(v - camAfter[i]) > 1e-3), 'sync: zoom on right half moves the same shared camera');

// Synchronized playback
await page.selectOption('.dx-th-sem', 'action');
await page.waitForTimeout(300);
t = await theater();
check(t.slots.every((s) => s.semantic === 'action' && s.playing), 'playback: both specimens run the same behaviour');
await page.locator('.dx-th-scrub').evaluate((el) => {
  el.value = '50';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
t = await theater();
check(t.slots.every((s) => !s.playing && Math.abs(s.normalizedTime - 0.5) < 1e-3), 'playback: scrub sets both to the same normalized time');
await page.click('.dx-th-play');

// Trails + component inspection
await page.waitForTimeout(1200);
t = await theater();
check(t.slots.some((s) => s.tracked.length > 0), 'trails: tracked authored nodes present');
const firstComp = page.locator('.dx-th-comp').first();
if (await firstComp.count()) {
  await firstComp.click();
  await page.waitForTimeout(200);
  check(/inspecting/.test(await page.textContent('.dx-theater-labels')), 'components: selected component outlined and labelled');
}
await page.screenshot({ path: path.join(OUT, '02_theater_trails_component.png') });

// Ortho silhouette + section
await page.click('.dx-th-view[data-view="ortho_side"]');
await page.click('.dx-th-sil');
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, '03_theater_ortho_silhouette.png') });
await page.click('.dx-th-sil');
await page.click('.dx-th-view[data-view="perspective"]');
await page.click('.dx-th-sec');
await page.waitForTimeout(400);
check(/Section: authored surface geometry only/.test(await page.textContent('.dx-th-banner')), 'section: disclaimer shown while cutting');
await page.screenshot({ path: path.join(OUT, '04_theater_section.png') });
await page.click('.dx-th-sec');

// Plate export
const downloads = [];
page.on('download', (d) => downloads.push(d));
await page.click('.dx-th-plate');
await waitFor(async () => downloads.length >= 2, 'plate: PNG + JSON downloaded', 20000);
for (const d of downloads) await d.saveAs(path.join(OUT, d.suggestedFilename()));
const jsonFile = downloads.map((d) => d.suggestedFilename()).find((n) => n.endsWith('.json'));
if (jsonFile) {
  const plate = JSON.parse(fs.readFileSync(path.join(OUT, jsonFile), 'utf8'));
  check(plate.schema === 'draxis-research-plate/1' && plate.cards.length === 2, 'plate: JSON sidecar schema + two cards');
}

// ---------------------------------------------------------------- full archive sweep (B slot)
await page.click('.dx-th-slot[data-slot="1"]');
const ids = await page.$$eval('.dx-item', (els) => els.map((e) => e.dataset.id));
const sweep = [];
const gpuStart = (await theater()).gpu;
for (const id of ids) {
  await page.click(`.dx-item[data-id="${id}"]`);
  const ok = await waitFor(async () => (await theater()).slots[1]?.id === id, `sweep load ${id}`, 30000);
  await page.waitForTimeout(60);
  const s = (await theater()).slots[1];
  sweep.push({ id, ok, triangles: s?.triangles, components: s?.components, tracked: s?.tracked?.length, minY: s?.placedBox?.[0]?.[1] });
}
const gpuEnd = (await theater()).gpu;
check(sweep.every((r) => r.ok), `sweep: all ${ids.length} archive models load in the theater`);
check(sweep.every((r) => Math.abs(r.minY) < 1e-4), 'sweep: every model aligned to the baseline');
check(gpuEnd.geometries <= gpuStart.geometries * 3 + 200, `sweep: GPU geometries bounded (start ${gpuStart.geometries}, end ${gpuEnd.geometries})`);
check(gpuEnd.textures <= gpuStart.textures + 8, `sweep: GPU textures bounded (start ${gpuStart.textures}, end ${gpuEnd.textures})`);
const UNNAMED = ['007_quarrymind', '010_atmantid', '024_currenthalo', '031_nullthorn', '033_helionth', '043_harborhex'];
check(sweep.filter((r) => UNNAMED.includes(r.id)).every((r) => r.components === 0 && r.tracked === 0), 'sweep: models without authored names report no components or tracked points');
fs.writeFileSync(path.join(OUT, 'sweep.json'), JSON.stringify({ gpuStart, gpuEnd, sweep }, null, 2));

// ---------------------------------------------------------------- leave + re-enter
await clickMode('inspect');
await page.waitForTimeout(300);
t = await theater();
check(t.active === false && t.renderer === false, 'lifecycle: leaving theater disposes its renderer');
check((await page.locator('.dx-theater-canvas').count()) === 0, 'lifecycle: theater canvas removed');
await waitFor(async () => (await dbg()).drawCalls > 0, 'lifecycle: primary viewport renders again');
await clickMode('theater');
await waitFor(async () => (await theater())?.slots?.every((s) => s), 'lifecycle: re-entering reloads remembered specimens');
await clickMode('compare');
await page.waitForTimeout(400);
check((await dbg()).mode === 'compare', 'navigation: compare still works after theater');

const realErrors = errors.filter((e) => !/favicon|service worker|sw\.js/i.test(e));
check(realErrors.length === 0, `no page errors (${realErrors.slice(0, 3).join(' | ')})`);

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll checks passed');
process.exit(failures.length ? 1 : 0);
