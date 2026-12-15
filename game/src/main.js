// TWIN TOWN — renderer, input, i18n, audio. All art is drawn with Canvas
// shapes at runtime (procedural scenes from logic.js); no image assets,
// no network requests. Storage is wrapped: in a sandboxed iframe
// localStorage access throws, so we fall back to memory and keep playing.
(function () {
  'use strict';
  var L = window.TwinLogic;
  var cv = document.getElementById('cv');
  var ctx = cv.getContext('2d');
  var W = 1280, H = 720;
  var PANEL_Y = 170, LEFT_X = 40, RIGHT_X = 680;

  // ---- storage with sandbox fallback ----
  var memStore = {};
  var store = {
    get: function (k) {
      try { return window.localStorage.getItem(k); }
      catch (e) { return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null; }
    },
    set: function (k, v) {
      memStore[k] = v;
      try { window.localStorage.setItem(k, v); } catch (e) { /* memory fallback */ }
    }
  };

  // ---- i18n: whole screen follows the selected language ----
  var STR = {
    en: {
      title: 'TWIN TOWN', sub: 'Spot the Difference',
      guide1: 'Two pictures look the same — but they are not!',
      guide2: 'Tap every difference you find, on either picture.',
      guide3: 'Beat the clock, earn stars, unlock all 6 scenes.',
      play: 'PLAY', level: 'Level', found: 'Found', hint: 'Hint',
      time: 'Time', mistakes: 'Misses', menu: 'Menu', next: 'Next',
      retry: 'Retry', copy: 'Copy result', copied: 'Copied!',
      win: 'Scene cleared!', lose: 'Time up!', stars: 'stars',
      levelNames: ['Sunny Park', 'Harbor Day', 'Market Morning', 'Green Farm', 'Lantern Festival', 'Star Port'],
      share: function (lv, st, sec) { return 'TWIN TOWN Lv' + lv + ' cleared with ' + st + ' stars in ' + sec + 's! Can you spot them faster?'; },
      locked: 'Locked', best: 'Best', tapHint: 'Tap a difference!',
      rotate: '↻ Turn your phone sideways for a bigger view', copyFail: 'Copy failed'
    },
    zh: {
      title: '雙城找不同', sub: '找不同大挑戰',
      guide1: '兩張圖看起來一樣——其實藏了不同之處！',
      guide2: '點出你找到的每一處不同，點哪邊都可以。',
      guide3: '趕在時間內完成，拿星星，解鎖全部 6 個場景。',
      play: '開始遊戲', level: '關卡', found: '已找到', hint: '提示',
      time: '時間', mistakes: '點錯', menu: '主選單', next: '下一關',
      retry: '再試一次', copy: '複製戰績', copied: '已複製！',
      win: '過關！', lose: '時間到！', stars: '星',
      levelNames: ['晴天公園', '港灣白天', '市集早晨', '綠色農場', '燈籠慶典', '星際港口'],
      share: function (lv, st, sec) { return '雙城找不同 第' + lv + '關 ' + st + '星過關，用時' + sec + '秒！你能找得更快嗎？'; },
      locked: '未解鎖', best: '最佳', tapHint: '點出不同之處！',
      rotate: '↻ 請將手機橫放，畫面更大更好找', copyFail: '複製失敗'
    },
    es: {
      title: 'CIUDAD GEMELA', sub: 'Encuentra las diferencias',
      guide1: 'Dos dibujos parecen iguales… ¡pero no lo son!',
      guide2: 'Toca cada diferencia que encuentres, en cualquier dibujo.',
      guide3: 'Gana al reloj, consigue estrellas y desbloquea 6 escenas.',
      play: 'JUGAR', level: 'Nivel', found: 'Halladas', hint: 'Pista',
      time: 'Tiempo', mistakes: 'Fallos', menu: 'Menú', next: 'Siguiente',
      retry: 'Reintentar', copy: 'Copiar resultado', copied: '¡Copiado!',
      win: '¡Escena superada!', lose: '¡Se acabó el tiempo!', stars: 'estrellas',
      levelNames: ['Parque soleado', 'Día en el puerto', 'Mercado matutino', 'Granja verde', 'Festival de faroles', 'Puerto estelar'],
      share: function (lv, st, sec) { return 'CIUDAD GEMELA nivel ' + lv + ' superado con ' + st + ' estrellas en ' + sec + 's. ¿Puedes hacerlo más rápido?'; },
      locked: 'Bloqueado', best: 'Mejor', tapHint: '¡Toca una diferencia!',
      rotate: '↻ Gira tu teléfono para verlo más grande', copyFail: 'Error al copiar'
    }
  };
  var lang = store.get('twintown-lang') || 'en';
  if (!STR[lang]) lang = 'en';
  function T() { return STR[lang]; }

  // ---- progress ----
  var progress = { unlocked: 1, stars: [0, 0, 0, 0, 0, 0] };
  try {
    var saved = JSON.parse(store.get('twintown-progress') || 'null');
    if (saved && saved.stars && saved.stars.length === 6) progress = saved;
  } catch (e) { /* fresh start */ }
  function saveProgress() { store.set('twintown-progress', JSON.stringify(progress)); }

  // ---- audio: tiny WebAudio blips, created on first user gesture ----
  var audio = null;
  function beep(freq, dur, type, vol) {
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.12, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* audio is decoration */ }
  }

  // ---- game state ----
  var state = 'title'; // title | play | win | lose
  var scene = null, levelIndex = 0, seed = 1;
  var timeLeft = 0, elapsed = 0, mistakes = 0, hints = 3;
  var hintPulse = null, shakeUntil = 0, lastTs = 0, copiedFlash = 0, copyFailFlash = 0;
  var particles = [];

  function startLevel(lv, sd) {
    levelIndex = lv;
    seed = sd || (Math.floor(Math.random() * 100000) + 1);
    scene = L.generate(lv, seed);
    timeLeft = scene.time; elapsed = 0; mistakes = 0; hints = 3;
    hintPulse = null; particles = [];
    state = 'play';
  }

  function foundCount() {
    return scene.diffs.filter(function (d) { return d.found; }).length;
  }

  function finish(winGame) {
    state = winGame ? 'win' : 'lose';
    if (winGame) {
      var st = L.starsFor(scene, Math.round(elapsed), mistakes);
      if (st > progress.stars[levelIndex]) progress.stars[levelIndex] = st;
      if (levelIndex + 2 > progress.unlocked && levelIndex + 1 < 6) progress.unlocked = levelIndex + 2;
      saveProgress();
      beep(660, 0.15); setTimeout(function () { beep(880, 0.2); }, 130);
      setTimeout(function () { beep(1180, 0.3); }, 270);
    } else {
      beep(220, 0.35, 'triangle');
    }
  }

  // ---- item painters: one small shape routine per type ----
  function circle(x, y, r, fill) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  function rect(x, y, w, h, fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
  function tri(x1, y1, x2, y2, x3, y3, fill) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
    var g = Math.min(255, Math.round(((n >> 8) & 255) * f));
    var b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  var PAINT = {
    tree: function (it, s) {
      rect(it.x - s * 0.12, it.y, s * 0.24, s * 0.9, '#8a5a33');
      circle(it.x, it.y - s * 0.45, s * 0.62, it.color);
      circle(it.x - s * 0.45, it.y - s * 0.1, s * 0.42, shade(it.color, 0.85));
      circle(it.x + s * 0.45, it.y - s * 0.1, s * 0.42, shade(it.color, 1.1));
    },
    flower: function (it, s) {
      rect(it.x - 2, it.y, 4, s * 0.8, '#3d9948');
      for (var i = 0; i < 5; i++) {
        var a = i / 5 * Math.PI * 2;
        circle(it.x + Math.cos(a) * s * 0.38, it.y - s * 0.2 + Math.sin(a) * s * 0.38, s * 0.34, it.color);
      }
      circle(it.x, it.y - s * 0.2, s * 0.3, '#ffe066');
    },
    mushroom: function (it, s) {
      rect(it.x - s * 0.22, it.y, s * 0.44, s * 0.6, '#fff3e0');
      ctx.beginPath(); ctx.arc(it.x, it.y, s * 0.72, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = it.color; ctx.fill();
      circle(it.x - s * 0.3, it.y - s * 0.35, s * 0.13, '#ffffff');
      circle(it.x + s * 0.25, it.y - s * 0.5, s * 0.11, '#ffffff');
    },
    balloon: function (it, s) {
      ctx.beginPath(); ctx.ellipse(it.x, it.y - s * 0.35, s * 0.55, s * 0.68, 0, 0, Math.PI * 2);
      ctx.fillStyle = it.color; ctx.fill();
      circle(it.x - s * 0.2, it.y - s * 0.6, s * 0.16, 'rgba(255,255,255,0.55)');
      ctx.strokeStyle = '#666'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(it.x, it.y + s * 0.35);
      ctx.quadraticCurveTo(it.x + 6 * it.flip, it.y + s * 0.7, it.x, it.y + s * 1.0); ctx.stroke();
    },
    bird: function (it, s) {
      ctx.beginPath(); ctx.ellipse(it.x, it.y, s * 0.62, s * 0.42, 0, 0, Math.PI * 2);
      ctx.fillStyle = it.color; ctx.fill();
      circle(it.x + s * 0.5 * it.flip, it.y - s * 0.3, s * 0.3, shade(it.color, 1.12));
      tri(it.x + s * 0.78 * it.flip, it.y - s * 0.32, it.x + s * 1.05 * it.flip, it.y - s * 0.2,
          it.x + s * 0.76 * it.flip, it.y - s * 0.12, '#f39c12');
      circle(it.x + s * 0.55 * it.flip, it.y - s * 0.36, s * 0.07, '#222');
      ctx.beginPath(); ctx.ellipse(it.x - s * 0.1, it.y - s * 0.05, s * 0.38, s * 0.2, -0.4 * it.flip, 0, Math.PI * 2);
      ctx.fillStyle = shade(it.color, 0.8); ctx.fill();
    },
    bench: function (it, s) {
      rect(it.x - s * 0.85, it.y - s * 0.35, s * 1.7, s * 0.18, it.color);
      rect(it.x - s * 0.85, it.y - s * 0.05, s * 1.7, s * 0.18, shade(it.color, 0.85));
      rect(it.x - s * 0.7, it.y + s * 0.15, s * 0.16, s * 0.55, '#5d4037');
      rect(it.x + s * 0.54, it.y + s * 0.15, s * 0.16, s * 0.55, '#5d4037');
    },
    sun: function (it, s) {
      ctx.strokeStyle = it.color; ctx.lineWidth = 4;
      for (var i = 0; i < 8; i++) {
        var a = i / 8 * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(it.x + Math.cos(a) * s * 0.62, it.y + Math.sin(a) * s * 0.62);
        ctx.lineTo(it.x + Math.cos(a) * s * 0.92, it.y + Math.sin(a) * s * 0.92);
        ctx.stroke();
      }
      circle(it.x, it.y, s * 0.55, it.color);
      circle(it.x - s * 0.18, it.y - s * 0.08, s * 0.07, '#7a4a00');
      circle(it.x + s * 0.18, it.y - s * 0.08, s * 0.07, '#7a4a00');
    },
    cloud: function (it, s) {
      // Tinted by the item colour (pastel version) so a 'color'
      // difference on a cloud is actually visible.
      var c = shade(it.color, 1.5);
      circle(it.x - s * 0.45, it.y + s * 0.12, s * 0.4, c);
      circle(it.x, it.y - s * 0.15, s * 0.52, c);
      circle(it.x + s * 0.48, it.y + s * 0.12, s * 0.4, c);
      rect(it.x - s * 0.8, it.y + s * 0.05, s * 1.6, s * 0.42, c);
      circle(it.x - s * 0.12, it.y - s * 0.3, s * 0.2, 'rgba(255,255,255,0.75)');
    },
    boat: function (it, s) {
      tri(it.x, it.y - s * 1.0, it.x, it.y - s * 0.1, it.x + s * 0.75 * it.flip, it.y - s * 0.1, '#ffffff');
      tri(it.x, it.y - s * 0.85, it.x, it.y - s * 0.1, it.x - s * 0.55 * it.flip, it.y - s * 0.1, shade(it.color, 1.25));
      rect(it.x - 2, it.y - s * 1.05, 4, s * 1.1, '#6d4c41');
      ctx.beginPath();
      ctx.moveTo(it.x - s * 0.95, it.y);
      ctx.lineTo(it.x + s * 0.95, it.y);
      ctx.lineTo(it.x + s * 0.6, it.y + s * 0.5);
      ctx.lineTo(it.x - s * 0.6, it.y + s * 0.5);
      ctx.closePath(); ctx.fillStyle = it.color; ctx.fill();
    },
    fish: function (it, s) {
      ctx.beginPath(); ctx.ellipse(it.x, it.y, s * 0.75, s * 0.42, 0, 0, Math.PI * 2);
      ctx.fillStyle = it.color; ctx.fill();
      tri(it.x - s * 0.65 * it.flip, it.y, it.x - s * 1.1 * it.flip, it.y - s * 0.45,
          it.x - s * 1.1 * it.flip, it.y + s * 0.45, shade(it.color, 0.8));
      circle(it.x + s * 0.4 * it.flip, it.y - s * 0.1, s * 0.09, '#ffffff');
      circle(it.x + s * 0.42 * it.flip, it.y - s * 0.1, s * 0.045, '#222');
    },
    lighthouse: function (it, s) {
      tri(it.x - s * 0.42, it.y + s * 0.9, it.x + s * 0.42, it.y + s * 0.9, it.x + s * 0.26, it.y - s * 0.7, '#ffffff');
      tri(it.x - s * 0.36, it.y + s * 0.35, it.x + s * 0.36, it.y + s * 0.35, it.x + s * 0.3, it.y - s * 0.2, it.color);
      rect(it.x - s * 0.3, it.y - s * 1.0, s * 0.6, s * 0.34, '#ffe066');
      tri(it.x - s * 0.42, it.y - s * 1.0, it.x + s * 0.42, it.y - s * 1.0, it.x, it.y - s * 1.35, shade(it.color, 0.85));
    },
    buoy: function (it, s) {
      circle(it.x, it.y, s * 0.55, it.color);
      rect(it.x - s * 0.55, it.y - s * 0.16, s * 1.1, s * 0.32, '#ffffff');
      circle(it.x, it.y - s * 0.72, s * 0.16, '#ffe066');
    },
    wave: function (it, s) {
      // Stroke uses the item colour so a 'color' difference shows.
      ctx.strokeStyle = it.color; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(it.x - s * 0.45, it.y, s * 0.42, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(it.x + s * 0.45, it.y, s * 0.42, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    },
    stall: function (it, s) {
      rect(it.x - s * 0.7, it.y - s * 0.1, s * 1.4, s * 0.85, '#a9713f');
      for (var i = 0; i < 4; i++)
        rect(it.x - s * 0.85 + i * s * 0.44, it.y - s * 0.75, s * 0.44, s * 0.5,
             i % 2 ? '#ffffff' : it.color);
      circle(it.x - s * 0.4, it.y + s * 0.15, s * 0.18, shade(it.color, 1.2));
      circle(it.x, it.y + s * 0.1, s * 0.18, '#f1c40f');
      circle(it.x + s * 0.4, it.y + s * 0.15, s * 0.18, '#2ecc71');
    },
    lantern: function (it, s) {
      ctx.strokeStyle = '#444'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(it.x, it.y - s * 0.95); ctx.lineTo(it.x, it.y - s * 0.55); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(it.x, it.y, s * 0.58, s * 0.66, 0, 0, Math.PI * 2);
      ctx.fillStyle = it.color; ctx.fill();
      ctx.strokeStyle = shade(it.color, 0.7); ctx.lineWidth = 2;
      for (var i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.ellipse(it.x, it.y, s * 0.58 * Math.cos(i * 0.6), s * 0.66, 0, 0, Math.PI * 2); ctx.stroke();
      }
      rect(it.x - s * 0.2, it.y + s * 0.62, s * 0.4, s * 0.14, '#f1c40f');
    },
    fruit: function (it, s) {
      circle(it.x - s * 0.35, it.y + s * 0.25, s * 0.42, it.color);
      circle(it.x + s * 0.38, it.y + s * 0.3, s * 0.38, shade(it.color, 1.15));
      circle(it.x, it.y - s * 0.25, s * 0.4, shade(it.color, 0.9));
      ctx.beginPath(); ctx.ellipse(it.x + s * 0.18, it.y - s * 0.72, s * 0.28, s * 0.13, -0.6, 0, Math.PI * 2);
      ctx.fillStyle = '#3d9948'; ctx.fill();
    },
    umbrella: function (it, s) {
      ctx.beginPath(); ctx.arc(it.x, it.y, s * 0.95, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = it.color; ctx.fill();
      ctx.beginPath(); ctx.arc(it.x, it.y, s * 0.55, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = shade(it.color, 1.2); ctx.fill();
      ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(it.x, it.y); ctx.lineTo(it.x, it.y + s * 0.85);
      ctx.arc(it.x + s * 0.16, it.y + s * 0.85, s * 0.16, Math.PI, 0, true); ctx.stroke();
    },
    cat: function (it, s) {
      ctx.beginPath(); ctx.ellipse(it.x, it.y + s * 0.35, s * 0.55, s * 0.45, 0, 0, Math.PI * 2);
      ctx.fillStyle = it.color; ctx.fill();
      circle(it.x, it.y - s * 0.3, s * 0.42, it.color);
      tri(it.x - s * 0.38, it.y - s * 0.55, it.x - s * 0.12, it.y - s * 0.62, it.x - s * 0.34, it.y - s * 0.95, it.color);
      tri(it.x + s * 0.38, it.y - s * 0.55, it.x + s * 0.12, it.y - s * 0.62, it.x + s * 0.34, it.y - s * 0.95, it.color);
      circle(it.x - s * 0.16, it.y - s * 0.32, s * 0.06, '#222');
      circle(it.x + s * 0.16, it.y - s * 0.32, s * 0.06, '#222');
      ctx.strokeStyle = shade(it.color, 0.85); ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(it.x + s * 0.5 * it.flip, it.y + s * 0.6);
      ctx.quadraticCurveTo(it.x + s * 0.95 * it.flip, it.y + s * 0.3, it.x + s * 0.85 * it.flip, it.y - s * 0.2); ctx.stroke();
    },
    sign: function (it, s) {
      rect(it.x - 3, it.y - s * 0.2, 6, s * 1.0, '#6d4c41');
      ctx.beginPath();
      var w = s * 1.5, h = s * 0.62;
      ctx.roundRect(it.x - w / 2, it.y - s * 0.85, w, h, 8);
      ctx.fillStyle = it.color; ctx.fill();
      circle(it.x, it.y - s * 0.54, s * 0.16, '#ffffff');
    },
    barn: function (it, s) {
      rect(it.x - s * 0.75, it.y - s * 0.25, s * 1.5, s * 1.05, it.color);
      tri(it.x - s * 0.9, it.y - s * 0.25, it.x + s * 0.9, it.y - s * 0.25, it.x, it.y - s * 0.95, shade(it.color, 0.7));
      rect(it.x - s * 0.3, it.y + s * 0.1, s * 0.6, s * 0.7, '#fff3e0');
      ctx.strokeStyle = shade(it.color, 0.7); ctx.lineWidth = 3;
      ctx.strokeRect(it.x - s * 0.3, it.y + s * 0.1, s * 0.6, s * 0.7);
      circle(it.x, it.y - s * 0.42, s * 0.16, '#ffe066');
    },
    chicken: function (it, s) {
      ctx.beginPath(); ctx.ellipse(it.x, it.y + s * 0.15, s * 0.6, s * 0.48, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill();
      circle(it.x + s * 0.45 * it.flip, it.y - s * 0.35, s * 0.3, '#ffffff');
      circle(it.x + s * 0.42 * it.flip, it.y - s * 0.68, s * 0.14, it.color);
      circle(it.x + s * 0.6 * it.flip, it.y - s * 0.6, s * 0.12, it.color);
      tri(it.x + s * 0.72 * it.flip, it.y - s * 0.38, it.x + s * 1.0 * it.flip, it.y - s * 0.28,
          it.x + s * 0.7 * it.flip, it.y - s * 0.2, '#f39c12');
      circle(it.x + s * 0.5 * it.flip, it.y - s * 0.4, s * 0.06, '#222');
    },
    fence: function (it, s) {
      for (var i = -1; i <= 1; i++) {
        rect(it.x + i * s * 0.55 - s * 0.11, it.y - s * 0.55, s * 0.22, s * 1.1, it.color);
        tri(it.x + i * s * 0.55 - s * 0.11, it.y - s * 0.55, it.x + i * s * 0.55 + s * 0.11, it.y - s * 0.55,
            it.x + i * s * 0.55, it.y - s * 0.8, it.color);
      }
      rect(it.x - s * 0.85, it.y - s * 0.25, s * 1.7, s * 0.16, shade(it.color, 0.85));
      rect(it.x - s * 0.85, it.y + s * 0.2, s * 1.7, s * 0.16, shade(it.color, 0.85));
    },
    star: function (it, s) {
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var a = -Math.PI / 2 + i * Math.PI / 5;
        var r = i % 2 ? s * 0.45 : s * 0.85;
        var px = it.x + Math.cos(a) * r, py = it.y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fillStyle = it.color; ctx.fill();
    },
    tent: function (it, s) {
      tri(it.x - s * 0.95, it.y + s * 0.7, it.x + s * 0.95, it.y + s * 0.7, it.x, it.y - s * 0.85, it.color);
      tri(it.x - s * 0.38, it.y + s * 0.7, it.x + s * 0.38, it.y + s * 0.7, it.x, it.y - s * 0.1, shade(it.color, 0.65));
      circle(it.x, it.y - s * 0.95, s * 0.12, '#ffe066');
    },
    flag: function (it, s) {
      rect(it.x - 2, it.y - s * 0.95, 4, s * 1.9, '#8d6e63');
      ctx.beginPath();
      ctx.moveTo(it.x + 2, it.y - s * 0.95);
      ctx.quadraticCurveTo(it.x + s * 0.6 * it.flip, it.y - s * 0.8, it.x + s * 1.05 * it.flip, it.y - s * 0.62);
      ctx.quadraticCurveTo(it.x + s * 0.6 * it.flip, it.y - s * 0.45, it.x + 2, it.y - s * 0.32);
      ctx.closePath(); ctx.fillStyle = it.color; ctx.fill();
    },
    moon: function (it, s) {
      ctx.beginPath();
      ctx.arc(it.x, it.y, s * 0.62, Math.PI * 0.32, Math.PI * 1.68);
      ctx.quadraticCurveTo(it.x + s * 0.55 * it.flip, it.y, it.x + s * 0.34 * it.flip, it.y - s * 0.52);
      ctx.closePath();
      // Fill uses the item colour so a 'color' difference shows.
      ctx.fillStyle = it.color; ctx.fill();
      ctx.strokeStyle = shade(it.color, 0.75); ctx.lineWidth = 2; ctx.stroke();
    },
    firework: function (it, s) {
      ctx.strokeStyle = it.color; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var i = 0; i < 10; i++) {
        var a = i / 10 * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(it.x + Math.cos(a) * s * 0.25, it.y + Math.sin(a) * s * 0.25);
        ctx.lineTo(it.x + Math.cos(a) * s * 0.85, it.y + Math.sin(a) * s * 0.85);
        ctx.stroke();
        circle(it.x + Math.cos(a) * s * 0.95, it.y + Math.sin(a) * s * 0.95, 3.5, '#ffe066');
      }
      circle(it.x, it.y, s * 0.14, '#ffffff');
    },
    rocket: function (it, s) {
      ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(0.5 * it.flip);
      ctx.beginPath(); ctx.ellipse(0, -s * 0.2, s * 0.42, s * 0.85, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ecf0f1'; ctx.fill();
      circle(0, -s * 0.35, s * 0.2, it.color);
      tri(-s * 0.4, s * 0.25, -s * 0.75, s * 0.8, -s * 0.15, s * 0.65, it.color);
      tri(s * 0.4, s * 0.25, s * 0.75, s * 0.8, s * 0.15, s * 0.65, it.color);
      tri(-s * 0.2, s * 0.62, s * 0.2, s * 0.62, 0, s * 1.1, '#f39c12');
      ctx.restore();
    },
    planet: function (it, s) {
      circle(it.x, it.y, s * 0.6, it.color);
      circle(it.x - s * 0.2, it.y - s * 0.15, s * 0.14, shade(it.color, 0.8));
      circle(it.x + s * 0.25, it.y + s * 0.2, s * 0.1, shade(it.color, 1.2));
      ctx.strokeStyle = shade(it.color, 1.35); ctx.lineWidth = 6;
      ctx.beginPath(); ctx.ellipse(it.x, it.y + s * 0.1, s * 1.0, s * 0.3, -0.25, 0, Math.PI * 2); ctx.stroke();
    },
    ufo: function (it, s) {
      ctx.beginPath(); ctx.ellipse(it.x, it.y, s * 0.95, s * 0.34, 0, 0, Math.PI * 2);
      ctx.fillStyle = it.color; ctx.fill();
      ctx.beginPath(); ctx.arc(it.x, it.y - s * 0.12, s * 0.45, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = 'rgba(174,227,255,0.9)'; ctx.fill();
      circle(it.x - s * 0.55, it.y + s * 0.08, s * 0.1, '#ffe066');
      circle(it.x, it.y + s * 0.16, s * 0.1, '#ffe066');
      circle(it.x + s * 0.55, it.y + s * 0.08, s * 0.1, '#ffe066');
    },
    satellite: function (it, s) {
      rect(it.x - s * 0.28, it.y - s * 0.28, s * 0.56, s * 0.56, '#bdc3c7');
      rect(it.x - s * 1.05, it.y - s * 0.2, s * 0.65, s * 0.4, it.color);
      rect(it.x + s * 0.4, it.y - s * 0.2, s * 0.65, s * 0.4, it.color);
      circle(it.x, it.y, s * 0.13, '#e74c3c');
    },
    comet: function (it, s) {
      var g = ctx.createLinearGradient(it.x, it.y, it.x - s * 1.4 * it.flip, it.y - s * 0.7);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = s * 0.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(it.x, it.y);
      ctx.lineTo(it.x - s * 1.4 * it.flip, it.y - s * 0.7); ctx.stroke();
      circle(it.x, it.y, s * 0.34, it.color);
    },
    alien: function (it, s) {
      ctx.beginPath(); ctx.ellipse(it.x, it.y - s * 0.15, s * 0.55, s * 0.68, 0, 0, Math.PI * 2);
      ctx.fillStyle = it.color; ctx.fill();
      ctx.beginPath(); ctx.ellipse(it.x - s * 0.24, it.y - s * 0.2, s * 0.15, s * 0.24, 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#14301c'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(it.x + s * 0.24, it.y - s * 0.2, s * 0.15, s * 0.24, -0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#14301c'; ctx.fill();
      ctx.strokeStyle = shade(it.color, 0.75); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(it.x, it.y + s * 0.28, s * 0.18, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    }
  };

  function drawBackground(theme, ox, oy) {
    var bg = L.BACKGROUNDS[theme];
    var g = ctx.createLinearGradient(0, oy, 0, oy + L.PANEL_H);
    g.addColorStop(0, bg[0]); g.addColorStop(1, bg[1]);
    ctx.fillStyle = g; ctx.fillRect(ox, oy, L.PANEL_W, L.PANEL_H);
    // distant hills / dunes
    ctx.fillStyle = shade(bg[2], 1.18);
    ctx.beginPath();
    ctx.moveTo(ox, oy + bg[3]);
    for (var i = 0; i <= 4; i++) {
      ctx.quadraticCurveTo(ox + (i + 0.5) * L.PANEL_W / 4, oy + bg[3] - 46,
                           ox + (i + 1) * L.PANEL_W / 4, oy + bg[3]);
    }
    ctx.lineTo(ox + L.PANEL_W, oy + L.PANEL_H); ctx.lineTo(ox, oy + L.PANEL_H);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = bg[2];
    ctx.fillRect(ox, oy + bg[3] + 26, L.PANEL_W, L.PANEL_H - bg[3] - 26);
    if (theme === 'festival' || theme === 'space') {
      var rand = L.rng(4242);
      for (var sIdx = 0; sIdx < 70; sIdx++) {
        circle(ox + rand() * L.PANEL_W, oy + rand() * bg[3], 1 + rand() * 1.8, 'rgba(255,255,255,0.8)');
      }
    }
  }

  function drawPanel(ox, oy, isRight) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(ox, oy, L.PANEL_W, L.PANEL_H, 18); ctx.clip();
    drawBackground(scene.theme, ox, oy);
    var sorted = scene.items.slice().sort(function (a, b) { return a.y - b.y; });
    sorted.forEach(function (item) {
      var view = isRight ? L.rightItem(scene, item) : item;
      if (!view) return;
      var paint = PAINT[view.type] || PAINT.star;
      ctx.save(); ctx.translate(ox, oy);
      paint(view, view.size);
      ctx.restore();
    });
    if (isRight) {
      scene.diffs.forEach(function (d) {
        if (d.kind === 'extra') {
          ctx.save(); ctx.translate(ox, oy);
          (PAINT[d.extraItem.type] || PAINT.star)(d.extraItem, d.extraItem.size);
          ctx.restore();
        }
      });
    }
    // found rings + hint pulse
    scene.diffs.forEach(function (d) {
      if (d.found) {
        // 'move' diffs get a ring at both the original and shifted
        // positions so both pictures show what changed.
        var ringPts = d.kind === 'move' ? [[d.x, d.y], [d.ox, d.oy]] : [[d.x, d.y]];
        ringPts.forEach(function (pt) {
          ctx.strokeStyle = '#2ecc71'; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.arc(ox + pt[0], oy + pt[1], 40, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(ox + pt[0], oy + pt[1], 45, 0, Math.PI * 2); ctx.stroke();
        });
      }
    });
    if (hintPulse && performance.now() < hintPulse.until) {
      var t = (hintPulse.until - performance.now()) / 1600;
      ctx.strokeStyle = 'rgba(241,196,15,' + Math.min(1, t + 0.3) + ')';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(ox + hintPulse.x, oy + hintPulse.y, 30 + 26 * Math.abs(Math.sin(performance.now() / 180)), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(ox, oy, L.PANEL_W, L.PANEL_H, 18); ctx.stroke();
  }

  // ---- UI helpers ----
  var buttons = [];
  function button(id, x, y, w, h, label, fill) {
    buttons.push({ id: id, x: x, y: y, w: w, h: h });
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 14);
    ctx.fillStyle = fill || '#ff6b9d'; ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px "Segoe UI",system-ui,"Microsoft JhengHei",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  }
  function text(str, x, y, size, color, align, bold) {
    ctx.fillStyle = color || '#ffffff';
    ctx.font = (bold ? 'bold ' : '') + size + 'px "Segoe UI",system-ui,"Microsoft JhengHei",sans-serif';
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }
  function langButtons() {
    var langs = [['en', 'EN'], ['zh', '中文'], ['es', 'Español']];
    langs.forEach(function (pair, i) {
      var x = W - 330 + i * 108, y = 18;
      buttons.push({ id: 'lang-' + pair[0], x: x, y: y, w: 100, h: 42 });
      ctx.beginPath(); ctx.roundRect(x, y, 100, 42, 21);
      ctx.fillStyle = lang === pair[0] ? '#f1c40f' : 'rgba(255,255,255,0.16)';
      ctx.fill();
      text(pair[1], x + 50, y + 22, 20, lang === pair[0] ? '#4a3200' : '#ffffff', 'center', true);
    });
  }
  function starRow(cx, cy, count, size, emptyColor) {
    for (var i = 0; i < 3; i++) {
      var x = cx + (i - 1) * size * 1.5;
      ctx.beginPath();
      for (var k = 0; k < 10; k++) {
        var a = -Math.PI / 2 + k * Math.PI / 5;
        var r = k % 2 ? size * 0.45 : size;
        var px = x + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = i < count ? '#f1c40f' : (emptyColor || 'rgba(255,255,255,0.22)');
      ctx.fill();
    }
  }

  function drawTitle() {
    // preview scene behind the title card
    if (!scene) { scene = L.generate(0, 20261215); }
    drawPanel(LEFT_X, PANEL_Y, false);
    drawPanel(RIGHT_X, PANEL_Y, true);
    ctx.fillStyle = 'rgba(20,14,54,0.72)';
    ctx.fillRect(0, 0, W, H);
    text(T().title, W / 2, 96, 72, '#ffffff', 'center', true);
    text(T().sub, W / 2, 150, 30, '#ffd166', 'center', true);
    text(T().guide1, W / 2, 222, 27, '#ffffff');
    text(T().guide2, W / 2, 262, 27, '#ffffff');
    text(T().guide3, W / 2, 302, 27, '#ffffff');
    button('play', W / 2 - 150, 348, 300, 68, T().play, '#ff6b9d');
    // level select
    for (var i = 0; i < 6; i++) {
      var x = W / 2 - 330 + i * 114, y = 452;
      var locked = i + 1 > progress.unlocked;
      buttons.push({ id: locked ? 'locked' : 'level-' + i, x: x, y: y, w: 100, h: 104 });
      ctx.beginPath(); ctx.roundRect(x, y, 100, 104, 16);
      ctx.fillStyle = locked ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.92)';
      ctx.fill();
      text(String(i + 1), x + 50, y + 32, 36, locked ? '#8b84b8' : '#3b2d7a', 'center', true);
      if (locked) text(T().locked, x + 50, y + 72, 17, '#8b84b8');
      else starRow(x + 50, y + 76, progress.stars[i], 13, 'rgba(59,45,122,0.18)');
    }
    text(T().levelNames.map(function (n, i) { return (i + 1) + ' ' + n; }).join('   ·   '),
         W / 2, 596, 19, 'rgba(255,255,255,0.75)');
  }

  function drawPlay() {
    text(T().level + ' ' + (levelIndex + 1) + ' — ' + T().levelNames[levelIndex],
         40, 42, 30, '#ffffff', 'left', true);
    var urgent = timeLeft <= 10 && state === 'play';
    text('⏱ ' + Math.max(0, Math.ceil(timeLeft)) + 's', W / 2, 42, 36,
         urgent ? '#ff5b5b' : '#ffd166', 'center', true);
    // progress dots
    var n = scene.diffs.length;
    for (var i = 0; i < n; i++) {
      circle(W / 2 + (i - (n - 1) / 2) * 34, 92, 11,
             scene.diffs[i].found ? '#2ecc71' : 'rgba(255,255,255,0.25)');
    }
    text(T().found + ' ' + foundCount() + '/' + n, 40, 92, 24, '#ffffff', 'left');
    text(T().mistakes + ' ' + mistakes, 40, 128, 21, 'rgba(255,255,255,0.7)', 'left');
    button('hint', W - 470, 104, 150, 48, '💡 ' + T().hint + ' ×' + hints, hints > 0 ? '#f39c12' : '#7a729e');
    button('menu', W - 300, 104, 130, 48, T().menu, 'rgba(255,255,255,0.22)');
    var shake = performance.now() < shakeUntil ? Math.sin(performance.now() / 22) * 5 : 0;
    drawPanel(LEFT_X + shake, PANEL_Y, false);
    drawPanel(RIGHT_X + shake, PANEL_Y, true);
    text(T().tapHint, W / 2, 676, 23, 'rgba(255,255,255,0.8)');
    // particles
    particles = particles.filter(function (p) { return performance.now() < p.until; });
    particles.forEach(function (p) {
      var t = (p.until - performance.now()) / 700;
      circle(p.x, p.y - (1 - t) * 46, 5 * t + 2, 'rgba(46,204,113,' + t + ')');
    });
  }

  function drawEnd() {
    drawPlay();
    ctx.fillStyle = 'rgba(20,14,54,0.78)';
    ctx.fillRect(0, 0, W, H);
    if (state === 'win') {
      var st = L.starsFor(scene, Math.round(elapsed), mistakes);
      text(T().win, W / 2, 210, 58, '#ffffff', 'center', true);
      starRow(W / 2, 292, st, 44);
      text(Math.round(elapsed) + 's · ' + T().mistakes + ' ' + mistakes, W / 2, 362, 27, '#ffd166');
      if (levelIndex < 5) button('next', W / 2 - 310, 420, 290, 64, T().next + ' ▶', '#2ecc71');
      button('copy', W / 2 + 20, 420, 290, 64,
             performance.now() < copiedFlash ? T().copied
               : performance.now() < copyFailFlash ? T().copyFail : T().copy,
             performance.now() < copyFailFlash ? '#c0392b' : '#3498db');
      button('menu', W / 2 - 145, 510, 290, 58, T().menu, 'rgba(255,255,255,0.22)');
    } else {
      text(T().lose, W / 2, 230, 58, '#ffffff', 'center', true);
      text(T().found + ' ' + foundCount() + '/' + scene.diffs.length, W / 2, 308, 30, '#ffd166');
      button('retry', W / 2 - 310, 380, 290, 64, T().retry, '#ff6b9d');
      button('menu', W / 2 + 20, 380, 290, 64, T().menu, 'rgba(255,255,255,0.22)');
    }
  }

  function frame(ts) {
    var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
    lastTs = ts;
    if (state === 'play') {
      elapsed += dt; timeLeft -= dt;
      if (timeLeft <= 0) { timeLeft = 0; finish(false); }
    }
    buttons = [];
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#241a5e'); g.addColorStop(1, '#17102a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (state === 'title') drawTitle();
    else if (state === 'play') drawPlay();
    else drawEnd();
    langButtons();
    // Portrait phones get a small letterboxed canvas: nudge to rotate.
    if (window.innerHeight > window.innerWidth) {
      ctx.beginPath(); ctx.roundRect(W / 2 - 360, H - 64, 720, 48, 24);
      ctx.fillStyle = 'rgba(241,196,15,0.92)'; ctx.fill();
      text(T().rotate, W / 2, H - 39, 25, '#4a3200', 'center', true);
    }
    requestAnimationFrame(frame);
  }

  // ---- input: unified pointer for mouse + touch ----
  function toCanvas(e) {
    var r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  }
  var viewScale = 1;
  function fitCanvas() {
    var scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    viewScale = scale;
    cv.style.width = Math.floor(W * scale) + 'px';
    cv.style.height = Math.floor(H * scale) + 'px';
  }
  window.addEventListener('resize', fitCanvas);
  fitCanvas();

  function copyResult() {
    var st = L.starsFor(scene, Math.round(elapsed), mistakes);
    var msg = T().share(levelIndex + 1, st, Math.round(elapsed));
    function done() { copiedFlash = performance.now() + 1600; }
    function failed() { copyFailFlash = performance.now() + 1600; }
    // Legacy fallback: hidden textarea + execCommand. Only claim
    // success when a path actually reports it.
    function legacy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = msg;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) done(); else failed();
      } catch (e) { failed(); }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(msg).then(done, legacy);
      } else {
        legacy();
      }
    } catch (e) { legacy(); }
  }

  cv.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    var p = toCanvas(e);
    for (var i = buttons.length - 1; i >= 0; i--) {
      var b = buttons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        handleButton(b.id);
        return;
      }
    }
    if (state !== 'play') return;
    var px = null;
    if (p.x >= LEFT_X && p.x <= LEFT_X + L.PANEL_W) px = p.x - LEFT_X;
    else if (p.x >= RIGHT_X && p.x <= RIGHT_X + L.PANEL_W) px = p.x - RIGHT_X;
    if (px === null || p.y < PANEL_Y || p.y > PANEL_Y + L.PANEL_H) return;
    var py = p.y - PANEL_Y;
    // Touch on a small screen: keep the target ~24 screen px radius
    // by scaling the panel-space radius up as the canvas shrinks.
    var radius = 30;
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      radius = Math.max(30, Math.min(84, 24 / Math.max(viewScale, 0.1)));
    }
    var hit = L.hitDiff(scene, px, py, radius);
    if (hit) {
      hit.found = true;
      beep(880, 0.12); setTimeout(function () { beep(1320, 0.16); }, 80);
      [LEFT_X, RIGHT_X].forEach(function (ox) {
        for (var k = 0; k < 8; k++)
          particles.push({ x: ox + hit.x + (Math.random() - 0.5) * 60,
                           y: PANEL_Y + hit.y + (Math.random() - 0.5) * 40,
                           until: performance.now() + 700 });
      });
      if (foundCount() === scene.diffs.length) finish(true);
    } else {
      mistakes++;
      timeLeft = Math.max(0, timeLeft - 5);
      shakeUntil = performance.now() + 320;
      beep(180, 0.18, 'sawtooth', 0.06);
      if (timeLeft <= 0) finish(false);
    }
  });

  function handleButton(id) {
    if (id.indexOf('lang-') === 0) {
      lang = id.slice(5);
      store.set('twintown-lang', lang);
      beep(520, 0.07);
      return;
    }
    if (id === 'play') {
      beep(660, 0.1);
      // After clearing every scene, PLAY restarts at level 1 instead
      // of replaying level 6 forever.
      var allCleared = progress.stars.every(function (s) { return s > 0; });
      startLevel(allCleared ? 0 : Math.min(progress.unlocked, 6) - 1);
    }
    else if (id.indexOf('level-') === 0) { beep(660, 0.1); startLevel(parseInt(id.slice(6), 10)); }
    else if (id === 'menu') { state = 'title'; scene = L.generate(0, 20261215); }
    else if (id === 'next') startLevel(levelIndex + 1);
    else if (id === 'retry') startLevel(levelIndex);
    else if (id === 'copy') copyResult();
    else if (id === 'hint' && state === 'play' && hints > 0) {
      var unfound = scene.diffs.filter(function (d) { return !d.found; });
      if (unfound.length) {
        hints--;
        var d = unfound[Math.floor(Math.random() * unfound.length)];
        hintPulse = { x: d.x, y: d.y, until: performance.now() + 1600 };
        beep(1040, 0.14);
      }
    }
  }

  // ---- screenshot / playtest hooks (?shot=title|play|win) ----
  var params = new URLSearchParams(window.location.search);
  var shot = params.get('shot');
  if (shot === 'play' || shot === 'win') {
    startLevel(2, 20261215);
    scene.diffs[0].found = true;
    if (shot === 'win') {
      scene.diffs.forEach(function (d) { d.found = true; });
      elapsed = 38; mistakes = 1;
      finish(true);
    }
  }
  // expose for headless playtests
  window.__twin = {
    state: function () { return state; },
    scene: function () { return scene; },
    startLevel: startLevel,
    found: foundCount,
    level: function () { return levelIndex; },
    copyState: function () {
      return performance.now() < copiedFlash ? 'copied'
        : performance.now() < copyFailFlash ? 'failed' : 'idle';
    }
  };

  requestAnimationFrame(frame);
})();
