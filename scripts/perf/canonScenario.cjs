#!/usr/bin/env node
/**
 * Frame Budget Contract — canon performance scenario (Visual Proposal #10).
 *
 * Usage (after `npm run build`, with Playwright + Chromium available):
 *   node scripts/perf/canonScenario.cjs [baseUrl] [--budget balanced|battery|high_fidelity] [--shots dir]
 *
 * Serves nothing itself: point it at `npm run preview` (default http://localhost:4173/).
 * Steps the canonical simulation to t = 0/30/75/140 in four camera modes, records draw calls
 * and triangles, and exits non-zero when any sample exceeds the selected budget.
 */
const { chromium } = require('playwright');

const BUDGETS = {
  battery: { drawCalls: 120, triangles: 150000 },
  balanced: { drawCalls: 250, triangles: 400000 },
  high_fidelity: { drawCalls: 450, triangles: 900000 },
};

(async () => {
  const args = process.argv.slice(2);
  const base = args.find((a) => /^https?:/.test(a)) || 'http://localhost:4173/';
  const budgetName = args.includes('--budget') ? args[args.indexOf('--budget') + 1] : 'balanced';
  const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
  const budget = BUDGETS[budgetName];
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base);
  await page.click('#th-btn-explore');
  await page.waitForTimeout(3000);
  const rows = [];
  for (const [t, mode] of [[0, 'system'], [30, 'track_drakken'], [75, 'overview'], [140, 'equatorial'], [140, 'inspect_arc']]) {
    await page.evaluate(([t, mode]) => {
      const d = window.__BLOOD_RING_DEBUG__;
      let rem = t - d.getState().timeElapsed;
      while (rem > 0) { const s = Math.min(0.5, rem); d.step(s); rem -= s; }
      d.setCameraMode(mode);
    }, [t, mode]);
    await page.waitForTimeout(2500);
    const m = await page.evaluate(() => window.__BLOOD_RING_DEBUG__.getMetrics());
    const ok = m.drawCalls <= budget.drawCalls && m.triangles <= budget.triangles;
    rows.push({ t, mode, drawCalls: m.drawCalls, triangles: m.triangles, ok });
    if (shots) await page.screenshot({ path: `${shots}/canon-${t}-${mode}.png` });
  }
  await browser.close();
  console.table(rows);
  if (errors.length) console.log('page errors:', errors);
  const failed = rows.filter((r) => !r.ok);
  console.log(`budget ${budgetName}: ${failed.length === 0 ? 'PASS' : `FAIL (${failed.length} samples over)`}`);
  process.exit(failed.length === 0 && errors.length === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
