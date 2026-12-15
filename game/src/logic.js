// TWIN TOWN — pure scene-generation rules, shared by the browser game and
// the Node validator (tools/validate.mjs). No DOM, no randomness outside
// the seeded RNG: same seed -> same scene, same differences, everywhere.
//
// A scene is a list of items on a 560x460 panel. The left panel draws the
// items as generated; the right panel draws them with `diffs` applied.
// A difference is one of: 'gone' (item missing), 'color' (recolored),
// 'size' (scaled), 'move' (shifted), 'extra' (an item only on the right).
// The player clicks either panel near a difference centre to claim it.
(function (global) {
  'use strict';

  // mulberry32: tiny deterministic RNG.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var PANEL_W = 560, PANEL_H = 460;

  // Level data: theme drives palette + item vocabulary in the renderer;
  // the generator only needs counts. Difficulty rises by more items
  // (denser scene), more differences, and less time per difference.
  var LEVELS = [
    { theme: 'park',    items: 16, diffs: 3, time: 90,  par: 45 },
    { theme: 'harbor',  items: 20, diffs: 4, time: 100, par: 55 },
    { theme: 'market',  items: 24, diffs: 5, time: 110, par: 65 },
    { theme: 'farm',    items: 28, diffs: 5, time: 105, par: 60 },
    { theme: 'festival',items: 32, diffs: 6, time: 110, par: 65 },
    { theme: 'space',   items: 36, diffs: 7, time: 115, par: 70 }
  ];

  var TYPES = {
    park:     ['tree', 'flower', 'mushroom', 'balloon', 'bird', 'bench', 'sun', 'cloud'],
    harbor:   ['boat', 'fish', 'lighthouse', 'cloud', 'bird', 'buoy', 'sun', 'wave'],
    market:   ['stall', 'lantern', 'fruit', 'umbrella', 'cat', 'sign', 'balloon', 'cloud'],
    farm:     ['barn', 'tree', 'flower', 'chicken', 'fence', 'sun', 'cloud', 'mushroom'],
    festival: ['lantern', 'balloon', 'star', 'tent', 'flag', 'moon', 'firework', 'cloud'],
    space:    ['rocket', 'planet', 'star', 'ufo', 'moon', 'satellite', 'comet', 'alien']
  };

  var PALETTES = [
    ['#e74c3c', '#f39c12', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6', '#e67e22', '#1abc9c'],
    ['#ff6b9d', '#ffa502', '#eccc68', '#7bed9f', '#70a1ff', '#5352ed', '#ff7f50', '#2ed573'],
    ['#c0392b', '#d35400', '#f39c12', '#27ae60', '#2980b9', '#8e44ad', '#16a085', '#e84393']
  ];

  // Sky/ground bands per theme: [skyTop, skyBottom, ground, horizonY]
  var BACKGROUNDS = {
    park:     ['#aee3ff', '#e8f9ff', '#7ec850', 330],
    harbor:   ['#8fd8ff', '#e6fbff', '#2e86c9', 300],
    market:   ['#ffd9a0', '#fff3e0', '#d9a05b', 350],
    farm:     ['#a8e6ff', '#f4ffe8', '#95c94f', 320],
    festival: ['#2b2a6b', '#6b4a9e', '#3d2c5e', 360],
    space:    ['#0b1030', '#1d2a5e', '#141c42', 400]
  };

  // Generate one scene. Items sit on a jittered grid so nothing overlaps
  // hopelessly; differences are chosen on well-separated items so every
  // difference is individually clickable (validator checks this).
  function generate(levelIndex, seed) {
    var lv = LEVELS[levelIndex];
    var rand = rng(seed * 7919 + levelIndex * 104729 + 13);
    var types = TYPES[lv.theme];
    var palette = PALETTES[Math.floor(rand() * PALETTES.length)];

    var cols = Math.ceil(Math.sqrt(lv.items * PANEL_W / PANEL_H));
    var rows = Math.ceil(lv.items / cols);
    var cellW = PANEL_W / cols, cellH = PANEL_H / rows;
    var cells = [];
    for (var r = 0; r < rows; r++)
      for (var c = 0; c < cols; c++) cells.push([c, r]);
    // shuffle cells
    for (var i = cells.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = cells[i]; cells[i] = cells[j]; cells[j] = t;
    }

    var items = [];
    for (var k = 0; k < lv.items; k++) {
      var cell = cells[k];
      var size = 26 + rand() * 22; // 26..48 px radius-ish
      items.push({
        id: k,
        type: types[Math.floor(rand() * types.length)],
        x: clamp(Math.round((cell[0] + 0.5) * cellW + (rand() - 0.5) * cellW * 0.45), 48, PANEL_W - 48),
        y: clamp(Math.round((cell[1] + 0.5) * cellH + (rand() - 0.5) * cellH * 0.45), 48, PANEL_H - 48),
        size: Math.round(size),
        color: palette[Math.floor(rand() * palette.length)],
        flip: rand() < 0.5 ? 1 : -1,
        variant: Math.floor(rand() * 3)
      });
    }

    // Pick difference targets: greedy max-separation so rings never clash.
    var order = items.map(function (it) { return it.id; });
    for (var a = order.length - 1; a > 0; a--) {
      var b = Math.floor(rand() * (a + 1));
      var tmp = order[a]; order[a] = order[b]; order[b] = tmp;
    }
    var kinds = ['gone', 'color', 'size', 'move', 'extra'];
    var diffs = [];
    var minSep = 105;
    for (var oi = 0; oi < order.length && diffs.length < lv.diffs; oi++) {
      var item = items[order[oi]];
      var kind = kinds[Math.floor(rand() * kinds.length)];
      var diff = { id: diffs.length, itemId: item.id, kind: kind, x: item.x, y: item.y, found: false };
      if (kind === 'color') {
        var others = palette.filter(function (p) { return p !== item.color; });
        diff.newColor = others[Math.floor(rand() * others.length)];
      } else if (kind === 'size') {
        diff.scale = rand() < 0.5 ? 0.55 : 1.6;
      } else if (kind === 'move') {
        // Displacement must stay >= 30px after clamping, or the shift is
        // invisible; retry directions, then fall back toward panel centre
        // (always in bounds from any clamped item position).
        diff.ox = item.x; diff.oy = item.y;
        var placed = false;
        for (var tryN = 0; tryN < 24 && !placed; tryN++) {
          var ang = rand() * Math.PI * 2, dist = 36 + rand() * 18;
          var nx = clamp(item.x + Math.round(Math.cos(ang) * dist), 48, PANEL_W - 48);
          var ny = clamp(item.y + Math.round(Math.sin(ang) * dist), 48, PANEL_H - 48);
          if (Math.hypot(nx - item.x, ny - item.y) >= 30) {
            diff.x = nx; diff.y = ny; placed = true;
          }
        }
        if (!placed) {
          diff.x = item.x + (item.x < PANEL_W / 2 ? 42 : -42);
          diff.y = item.y + (item.y < PANEL_H / 2 ? 20 : -20);
        }
        diff.dx = diff.x - item.x; diff.dy = diff.y - item.y;
      } else if (kind === 'extra') {
        // The extra item appears only on the right, near (not on) a target.
        diff.extraItem = {
          id: 1000 + diff.id,
          type: types[Math.floor(rand() * types.length)],
          x: clamp(item.x + (rand() < 0.5 ? -52 : 52), 34, PANEL_W - 34),
          y: clamp(item.y + (rand() < 0.5 ? -40 : 40), 34, PANEL_H - 34),
          size: 24 + Math.round(rand() * 16),
          color: palette[Math.floor(rand() * palette.length)],
          flip: rand() < 0.5 ? 1 : -1,
          variant: Math.floor(rand() * 3)
        };
        diff.x = diff.extraItem.x; diff.y = diff.extraItem.y;
      }
      // Separation covers every clickable centre: a 'move' diff is
      // claimable at BOTH its original and shifted positions, so both
      // must stay >= minSep from every other diff's centres.
      var pts = [[diff.x, diff.y]];
      if (kind === 'move') pts.push([diff.ox, diff.oy]);
      var ok = true;
      for (var d = 0; d < diffs.length && ok; d++) {
        var other = [[diffs[d].x, diffs[d].y]];
        if (diffs[d].kind === 'move') other.push([diffs[d].ox, diffs[d].oy]);
        for (var p = 0; p < pts.length && ok; p++)
          for (var q = 0; q < other.length; q++) {
            var ddx = other[q][0] - pts[p][0], ddy = other[q][1] - pts[p][1];
            if (ddx * ddx + ddy * ddy < minSep * minSep) { ok = false; break; }
          }
      }
      if (ok) diffs.push(diff);
    }

    return { level: levelIndex, theme: lv.theme, items: items, diffs: diffs,
             time: lv.time, par: lv.par, palette: palette };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // Right-panel view of an item after diffs are applied.
  // Returns null when the item is gone on the right.
  function rightItem(scene, item) {
    for (var i = 0; i < scene.diffs.length; i++) {
      var d = scene.diffs[i];
      if (d.itemId !== item.id || d.kind === 'extra') continue;
      if (d.kind === 'gone') return null;
      var copy = { id: item.id, type: item.type, x: item.x, y: item.y,
                   size: item.size, color: item.color, flip: item.flip,
                   variant: item.variant };
      if (d.kind === 'color') copy.color = d.newColor;
      if (d.kind === 'size') copy.size = Math.round(item.size * d.scale);
      if (d.kind === 'move') { copy.x += d.dx; copy.y += d.dy; }
      return copy;
    }
    return item;
  }

  // Hit test: nearest unfound difference within radius of (x, y) in
  // panel coordinates, or null. A 'move' difference is claimable at
  // both its original (left picture) and shifted (right picture)
  // positions. Radius defaults to 30 panel px; the renderer passes a
  // larger radius for touch input on small screens.
  function hitDiff(scene, x, y, radius) {
    var r = radius || 30;
    var best = null, bestD = r * r;
    for (var i = 0; i < scene.diffs.length; i++) {
      var d = scene.diffs[i];
      if (d.found) continue;
      var dx = d.x - x, dy = d.y - y, dist = dx * dx + dy * dy;
      if (dist < bestD) { bestD = dist; best = d; }
      if (d.kind === 'move') {
        dx = d.ox - x; dy = d.oy - y; dist = dx * dx + dy * dy;
        if (dist < bestD) { bestD = dist; best = d; }
      }
    }
    return best;
  }

  // Stars: 3 = at/under par with <=1 mistake, 2 = finished with time to
  // spare, 1 = finished at all.
  function starsFor(scene, secondsUsed, mistakes) {
    if (secondsUsed <= scene.par && mistakes <= 1) return 3;
    if (secondsUsed <= scene.time * 0.75) return 2;
    return 1;
  }

  var api = {
    PANEL_W: PANEL_W, PANEL_H: PANEL_H, LEVELS: LEVELS, TYPES: TYPES,
    BACKGROUNDS: BACKGROUNDS, generate: generate, rightItem: rightItem,
    hitDiff: hitDiff, starsFor: starsFor, rng: rng
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TwinLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
