// Validator: drives the shipped generator (game/src/logic.js) over many
// seeds per level and checks every scene is fair and findable:
//  - exactly the level's difference count
//  - difference centres pairwise >= 90px apart (rings never overlap)
//  - every centre inside the panel with margin, hit-testable at centre
//  - a perfect player clicking each centre finishes; wrong-click model
//    (random clicks) rarely claims a difference by luck (<12% per click)
// Run: node tools/validate.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../game/src/logic.js');

let failures = 0;
for (let lv = 0; lv < L.LEVELS.length; lv++) {
  const def = L.LEVELS[lv];
  let minSep = Infinity, lucky = 0, clicks = 0;
  const kinds = {};
  for (let seed = 1; seed <= 2000; seed++) {
    const scene = L.generate(lv, seed);
    if (scene.diffs.length !== def.diffs) { failures++; console.log(`L${lv + 1} seed ${seed}: ${scene.diffs.length} diffs != ${def.diffs}`); continue; }
    for (const d of scene.diffs) {
      kinds[d.kind] = (kinds[d.kind] || 0) + 1;
      if (d.x < 20 || d.x > L.PANEL_W - 20 || d.y < 20 || d.y > L.PANEL_H - 20) {
        failures++; console.log(`L${lv + 1} seed ${seed}: diff out of bounds ${d.x},${d.y}`);
      }
      if (!L.hitDiff(scene, d.x, d.y)) { failures++; console.log(`L${lv + 1} seed ${seed}: centre not hit-testable`); }
    }
    for (let i = 0; i < scene.diffs.length; i++)
      for (let j = i + 1; j < scene.diffs.length; j++) {
        const dx = scene.diffs[i].x - scene.diffs[j].x, dy = scene.diffs[i].y - scene.diffs[j].y;
        minSep = Math.min(minSep, Math.hypot(dx, dy));
      }
    // perfect player
    const s2 = L.generate(lv, seed);
    for (const d of s2.diffs) { const hit = L.hitDiff(s2, d.x, d.y); if (hit) hit.found = true; }
    if (!s2.diffs.every(d => d.found)) { failures++; console.log(`L${lv + 1} seed ${seed}: perfect player stuck`); }
    // lucky-click rate
    const rand = L.rng(seed * 31 + lv);
    for (let c = 0; c < 20; c++) {
      clicks++;
      if (L.hitDiff(scene, rand() * L.PANEL_W, rand() * L.PANEL_H)) lucky++;
    }
  }
  console.log(`L${lv + 1} ${def.theme}: 2000 seeds, min diff separation ${minSep.toFixed(0)}px, ` +
    `lucky-click ${(100 * lucky / clicks).toFixed(1)}%, kinds ${JSON.stringify(kinds)}`);
  if (minSep < 90) { failures++; console.log(`L${lv + 1}: separation too small`); }
  if (lucky / clicks > 0.12) { failures++; console.log(`L${lv + 1}: lucky-click rate too high`); }
}
console.log(failures === 0 ? 'VALIDATE PASS' : `VALIDATE FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
