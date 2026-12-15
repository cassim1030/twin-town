# TWIN TOWN 雙城找不同

[![make.fun](https://make.fun/badge/best-spot-the-difference-game-20261215-0400.svg)](https://make.fun/c/best-spot-the-difference-game-20261215-0400)
[![rank](https://make.fun/badge/best-spot-the-difference-game-20261215-0400/cassim1030/twin-town/rank.svg)](https://make.fun/c/best-spot-the-difference-game-20261215-0400)
[![reward](https://make.fun/badge/best-spot-the-difference-game-20261215-0400/cassim1030/twin-town/reward.svg)](https://make.fun/c/best-spot-the-difference-game-20261215-0400)

Two pictures look the same — but they are not!

A spot-the-difference game with **procedurally generated scenes**: every
run deals a fresh pair of pictures, so no two games are alike and there
is nothing to memorize. Six themed scenes (Sunny Park → Harbor Day →
Market Morning → Green Farm → Lantern Festival → Star Port) grow denser
and trickier: 3 to 7 differences hiding as vanished, recolored, resized,
moved or extra objects.

## How to play

- **Tap a difference** on either picture (mouse or touch) — a green ring
  marks it on both sides
- **Wrong taps cost 5 seconds**; the clock is always ticking
- **3 hints** per scene pulse around a difference you missed
- Clear a scene to earn up to **3 stars** and unlock the next; copy your
  result to challenge a friend
- Full interface in **English / 中文 / Español** — switch any time, the
  whole screen follows

## Procedural scenes, validator-verified

Levels are pure data (theme, item count, difference count, time, par) in
`game/src/logic.js`; a seeded generator deals items on a jittered grid
and picks difference targets with guaranteed separation. The validator
ships in this repo and drives the shipped generator headlessly:

- `node tools/validate.mjs` — 2000 seeds per level: exact difference
  count, every clickable centre ≥105px apart and in-bounds (a moved
  object is claimable at both its original and shifted spots, and the
  shift is always ≥30px), perfect player always finishes,
  random-click luck rate under 9%. **All 6 levels PASS**
  (report: `tools/validate-report.txt`).
- `node tools/pixel-check.mjs` — renders real scenes headlessly and
  verifies every recolor difference actually changes pixels between
  the panels (335 colour diffs checked, worst case 133 differing
  pixels; report: `tools/pixel-check-report.txt`).

## Tech

- Plain static files (`game/`), no build step, no network requests, no
  image assets: every scene, object and sound is drawn/synthesised in
  Canvas + WebAudio at runtime — all art is original and procedural
- `game/src/logic.js` — pure generation rules, shared by browser and
  Node validator
- `game/src/main.js` — rendering, mouse/touch input, i18n, audio
- Play locally: `node serve.ts`, open http://localhost:8080

## Verification (actually run)

- Headless Chromium playtest with real canvas clicks: title → play →
  find a difference → wrong tap → hint → language switch EN/中文/ES →
  find all → win screen, **zero page errors**
- Mobile viewport (390×844) touch tap starts the game
- Sandboxed-iframe safe: storage falls back to memory when
  `localStorage` throws (e.g. `sandbox="allow-scripts"`), game still
  starts and plays
- Screenshots are real renders of the shipped code (1280×720 JPEG)

## Contest

make.fun "Best Spot the Difference Game" ($100), deadline
2026-12-16 12:00 Taipei time.
