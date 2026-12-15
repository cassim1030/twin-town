// Validator: drives the shipped generator (game/src/logic.js) over many
// seeds per level and checks every scene is fair and findable:
//  - exactly the level's difference count
//  - every clickable centre (a 'move' diff has two: original + shifted)
//    pairwise >= 105px apart across different diffs (rings never clash)
//  - every centre inside the panel with margin, hit-testable at centre;
//    'move' diffs hit-testable at BOTH positions, displacement >= 30px
//  - a perfect player clicking each centre finishes; wrong-click model
//    (random clicks) claims a difference by luck at most 9% per click
//    (the rate claimed in README: 4-9%)
// Run: node tools/validate.mjs   (report saved to tools/validate-report.txt
// by the caller: node tools/validate.mjs | tee tools/validate-report.txt)
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../game/src/logic.js');

const MIN_SEP = 105;      // README claim: centres >=105px apart
const MAX_LUCKY = 0.09;   // README claim: random-click luck rate under 9%
const MIN_MOVE = 30;      // shifted item must visibly move

function centres(d) {
  return d.kind === 'move' ? [[d.x, d.y], [d.ox, d.oy]] : [[d.x, d.y]];
}

let failures = 0;
for (let lv = 0; lv < L.LEVELS.length; lv++) {
  const def = L.LEVELS[lv];
  let minSep = Infinity, lucky = 0, clicks = 0, minMove = Infinity;
  const kinds = {};
  for (let seed = 1; seed <= 2000; seed++) {
    const scene = L.generate(lv, seed);
    if (scene.diffs.length !== def.diffs) { failures++; console.log(`L${lv + 1} seed ${seed}: ${scene.diffs.length} diffs != ${def.diffs}`); continue; }
    for (const d of scene.diffs) {
      kinds[d.kind] = (kinds[d.kind] || 0) + 1;
      for (const [cx, cy] of centres(d)) {
        if (cx < 20 || cx > L.PANEL_W - 20 || cy < 20 || cy > L.PANEL_H - 20) {
          failures++; console.log(`L${lv + 1} seed ${seed}: diff out of bounds ${cx},${cy}`);
        }
        const hit = L.hitDiff(scene, cx, cy);
        if (!hit || hit.id !== d.id) { failures++; console.log(`L${lv + 1} seed ${seed}: centre ${cx},${cy} (${d.kind}) not hit-testable as itself`); }
      }
      if (d.kind === 'move') {
        const disp = Math.hypot(d.dx, d.dy);
        minMove = Math.min(minMove, disp);
        if (disp < MIN_MOVE) { failures++; console.log(`L${lv + 1} seed ${seed}: move displacement ${disp.toFixed(1)}px < ${MIN_MOVE}`); }
      }
    }
    for (let i = 0; i < scene.diffs.length; i++)
      for (let j = i + 1; j < scene.diffs.length; j++)
        for (const [ax, ay] of centres(scene.diffs[i]))
          for (const [bx, by] of centres(scene.diffs[j]))
            minSep = Math.min(minSep, Math.hypot(ax - bx, ay - by));
    // perfect player (clicks shifted centres; originals checked above)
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
  console.log(`L${lv + 1} ${def.theme}: 2000 seeds, min centre separation ${minSep.toFixed(0)}px, ` +
    `min move displacement ${minMove === Infinity ? 'n/a' : minMove.toFixed(0) + 'px'}, ` +
    `lucky-click ${(100 * lucky / clicks).toFixed(1)}%, kinds ${JSON.stringify(kinds)}`);
  if (minSep < MIN_SEP) { failures++; console.log(`L${lv + 1}: separation ${minSep.toFixed(1)}px < ${MIN_SEP}px claim`); }
  if (lucky / clicks > MAX_LUCKY) { failures++; console.log(`L${lv + 1}: lucky-click ${(100 * lucky / clicks).toFixed(1)}% > ${MAX_LUCKY * 100}% claim`); }
}
console.log(failures === 0 ? 'VALIDATE PASS' : `VALIDATE FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
