// Pixel-difference check: every 'color' difference must actually change
// pixels between the two panels (a painter that ignores item colour —
// cloud/moon/wave once did — makes the difference invisible and the
// scene unfair). Renders real scenes in headless Chromium, samples an
// 80x80 box around each colour-diff centre on both panels, and counts
// pixels whose channels differ by >24. Every colour diff must clear
// MIN_PIXELS, and cloud/moon/wave must each appear and pass.
//
// Usage: CHROME_PATH=/path/to/chrome node tools/pixel-check.mjs
// (playwright-core must be resolvable; report via tee as with validate.)
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 8096;
const MIN_PIXELS = 30;
const SEEDS_PER_LEVEL = 60;

function serve() {
  const child = spawn('node', [`${ROOT}serve.ts`, '--port', String(PORT)], { stdio: 'pipe' });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    child.stdout.on('data', () => { clearTimeout(timer); resolve(child); });
    child.stderr.on('data', d => process.stderr.write(d));
  });
}

async function main() {
  const server = await serve();
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForTimeout(500);

  const stats = await page.evaluate(async (seedsPerLevel) => {
    const cv = document.getElementById('cv');
    const ctx = cv.getContext('2d');
    const nextFrames = () => new Promise(r =>
      requestAnimationFrame(() => requestAnimationFrame(r)));
    const perType = {};
    let checked = 0, worst = null;
    for (let lv = 0; lv < 6; lv++) {
      for (let seed = 1; seed <= seedsPerLevel; seed++) {
        window.__twin.startLevel(lv, seed * 131 + lv);
        await nextFrames();
        const scene = window.__twin.scene();
        for (const d of scene.diffs) {
          if (d.kind !== 'color') continue;
          const item = scene.items[d.itemId];
          const half = 40;
          const x0 = Math.max(0, Math.round(d.x - half));
          const y0 = Math.max(0, Math.round(d.y - half));
          const w = Math.min(half * 2, 560 - x0), h = Math.min(half * 2, 460 - y0);
          const left = ctx.getImageData(40 + x0, 170 + y0, w, h).data;
          const right = ctx.getImageData(680 + x0, 170 + y0, w, h).data;
          let diffPx = 0;
          for (let i = 0; i < left.length; i += 4) {
            if (Math.abs(left[i] - right[i]) > 24 ||
                Math.abs(left[i + 1] - right[i + 1]) > 24 ||
                Math.abs(left[i + 2] - right[i + 2]) > 24) diffPx++;
          }
          checked++;
          const t = perType[item.type] || (perType[item.type] = { n: 0, min: Infinity });
          t.n++; t.min = Math.min(t.min, diffPx);
          if (!worst || diffPx < worst.diffPx) worst = { lv, seed, type: item.type, diffPx };
        }
      }
    }
    return { perType, checked, worst };
  }, SEEDS_PER_LEVEL);

  let failures = 0;
  console.log(`colour diffs pixel-checked: ${stats.checked} (${SEEDS_PER_LEVEL} seeds/level)`);
  for (const [type, t] of Object.entries(stats.perType).sort()) {
    console.log(`  ${type}: n=${t.n} min differing pixels=${t.min}`);
    if (t.min <= MIN_PIXELS) { failures++; console.log(`  FAIL ${type}: min ${t.min} <= ${MIN_PIXELS}`); }
  }
  for (const must of ['cloud', 'moon', 'wave']) {
    if (!stats.perType[must]) { failures++; console.log(`FAIL ${must}: never sampled`); }
  }
  console.log(`worst colour diff: ${JSON.stringify(stats.worst)}`);
  if (errors.length) { failures++; console.log(`page errors: ${errors.join('; ')}`); }
  console.log(failures === 0 ? 'PIXEL CHECK PASS' : `PIXEL CHECK FAIL (${failures})`);
  await browser.close();
  server.kill();
  process.exit(failures === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
