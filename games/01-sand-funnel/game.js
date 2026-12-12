// Sand Funnel — original prototype. Coloured sand pours non-stop; draw ramps to guide each
// colour into its own jar before too much spills.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx, clamp } = Juice;
  const CS = 6, GW = W / CS, GH = H / CS; // 180 x 320 cells
  const EMPTY = 0, INK = 1, ROCK = 2, GLASS = 3, SAND = 10;
  const COLORS = [
    { name: 'GOLD', rgb: [255, 196, 64], css: '#FFC440' },
    { name: 'PINK', rgb: [255, 98, 160], css: '#FF62A0' },
    { name: 'CYAN', rgb: [64, 216, 255], css: '#40D8FF' },
    { name: 'LIME', rgb: [140, 240, 90], css: '#8CF05A' },
  ];
  const EMIT_Y = 76, SPILL_MAX = 4000, JAR_H = 58;
  const LEVELS = [
    {
      emit: [{ x: 50, c: 0 }], jars: [{ x0: 108, x1: 150, c: 0 }],
      rocks: [[20, 165, 70, 173], [95, 220, 105, 230], [60, 238, 70, 248]],
      bot: [[{ t: 1.6, s: [[40, 120], [122, 190]] }]],
    },
    {
      emit: [{ x: 74, c: 1 }, { x: 106, c: 2 }], jars: [{ x0: 8, x1: 50, c: 1 }, { x0: 130, x1: 172, c: 2 }],
      rocks: [[86, 210, 94, 255]],
      bot: [[{ t: 2.0, s: [[88, 135], [34, 200]] }, { t: 3.2, s: [[92, 135], [146, 200]] }]],
    },
    {
      emit: [{ x: 26, c: 2 }, { x: 90, c: 0 }, { x: 154, c: 1 }], jars: [{ x0: 4, x1: 44, c: 2 }, { x0: 70, x1: 110, c: 0 }, { x0: 136, x1: 176, c: 1 }],
      rocks: [[72, 150, 108, 158]],
      bot: [[{ t: 2.2, s: [[56, 180], [84, 210]] }, { t: 3.0, s: [[124, 180], [96, 210]] }]],
    },
    {
      // level 4: four colours, a rock shelf under the two middle streams
      emit: [{ x: 22, c: 0 }, { x: 72, c: 3 }, { x: 108, c: 1 }, { x: 158, c: 2 }],
      jars: [{ x0: 2, x1: 42, c: 0 }, { x0: 46, x1: 86, c: 3 }, { x0: 94, x1: 134, c: 1 }, { x0: 138, x1: 178, c: 2 }],
      rocks: [[62, 160, 118, 168]],
      // plan 0 = good; plan 1 = a bad first attempt (ramps point the wrong way)
      bot: [
        [{ t: 1.4, s: [[80, 118], [54, 146]] }, { t: 2.2, s: [[100, 118], [126, 146]] }],
        [{ t: 1.4, s: [[84, 112], [45, 140]] }, { t: 2.4, s: [[96, 112], [135, 140]] }],
      ],
    },
  ];
  let R, S, bg, img, off, offc;

  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(5);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2a1840'); g.addColorStop(0.45, '#5a2a4a'); g.addColorStop(0.8, '#a2554a'); g.addColorStop(1, '#3a1d2a');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    for (const [y, col] of [[1350, 'rgba(60,24,48,0.55)'], [1500, 'rgba(40,16,34,0.75)']]) { x.fillStyle = col; x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= 12; i++) x.lineTo(i * 90, y + Math.sin(i * 0.9 + y) * 60); x.lineTo(W, H); x.fill(); }
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,240,220,${r.range(0.1, 0.5)})`; x.fillRect(r() * W, r() * 700, 2, 2); }
    return c;
  }

  const game = {
    music: 'chill', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); game.moments = [];
      if (!off) { off = document.createElement('canvas'); off.width = GW; off.height = GH; offc = off.getContext('2d'); img = offc.createImageData(GW, GH); }
      // seed >= 1000: start at level floor(seed/1000) and retry it after a spill; seed % 1000 >= 500: bad first attempt
      const start = seed >= 1000 ? Math.min(LEVELS.length, Math.floor(seed / 1000)) - 1 : 0;
      S = { f: 0, lvl: -1, parts: new Particles(), texts: new Texts(), shake: new Shake(), over: false, overT: 0, total: 0, attempt: seed >= 1000 && seed % 1000 >= 500 ? 1 : 0, keep: seed >= 1000 };
      game.cursor = { x: 540, y: 1200, visible: false, down: false };
      loadLevel(start);
    },
    pointer(type, x, y) {
      if (S.over) { if (type === 'down' && S.overT > 1) game.init((R() * 1e9) | 0); return; }
      const cx = x / CS, cy = y / CS;
      if (type === 'down') { S.pen = [cx, cy]; S.inkT = 0; }
      else if (type === 'move' && S.pen) { stroke(S.pen[0], S.pen[1], cx, cy); S.pen = [cx, cy]; }
      else if (type === 'up') S.pen = null;
    },
    state() { return { lvl: S.lvl + 1, spill: S.spill, fills: S.jars.map((j) => Math.round(j.pct * 100)), done: S.done, over: S.over }; },
    update(dt) {
      S.f++; S.t += dt;
      if (game.bot) bot(dt);
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      if (S.over) {
        S.overT += dt;
        if (game.bot && S.overT > 3) {
          if (S.keep) { S.over = false; S.attempt = 0; S.texts.add('TRY AGAIN', 540, 760, { size: 96, color: '#fff', life: 1.4, vy: -20 }); loadLevel(S.lvl, true); }
          else game.init((R() * 1e9) | 0);
        }
        return;
      }
      if (S.inkFx > 0) S.inkFx -= dt;
      // emit
      if (S.t > 0.6 && !S.done) for (const e of S.emit) {
        if (e.off) continue;
        for (let k = 0; k < 9; k++) {
          const x = e.x + R.int(-3, 3), i = EMIT_Y * GW + x;
          if (S.g[i] === EMPTY && R() < 0.85) { S.g[i] = SAND + e.c; S.sh[i] = R.int(0, 255); }
        }
      }
      stepSand(); stepSand();
      // jars
      let allDone = true;
      for (const j of S.jars) {
        if (S.f % 4 === 0) {
          let right = 0, wrong = 0;
          for (let y = j.y0; y < j.y1; y++) for (let x = j.x0 + 2; x < j.x1 - 2; x++) { const v = S.g[y * GW + x]; if (v >= SAND) (v - SAND === j.c ? right++ : wrong++); }
          j.right = right; j.wrong = wrong; j.pct = Math.min(1, right / j.target);
          if (!j.full && j.pct >= 1) completeJar(j);
        }
        // sparkle + tick when grains pass the mouth
        let n = 0; const my = j.y0 + 1;
        for (let x = j.x0 + 2; x < j.x1 - 2; x++) if (S.g[my * GW + x] >= SAND) n++;
        if (n && !j.full) {
          j.glow = Math.min(1, j.glow + 0.1);
          if (S.f % 3 === 0) sfx('grain', R.int(0, 9), 0.35);
          if (R() < 0.3) S.parts.add({ x: (j.x0 + 2 + R() * (j.x1 - j.x0 - 4)) * CS, y: my * CS, vx: R.range(-60, 60), vy: R.range(-160, -60), life: 0.5, size: 4, color: COLORS[j.c].css });
        }
        j.glow = Math.max(0, j.glow - dt * 1.5); j.pop = Math.max(0, j.pop - dt * 2);
        if (!j.full) allDone = false;
      }
      if (S.spillFx > 0) S.spillFx -= dt;
      if (!S.done && allDone) {
        S.done = true; S.doneT = 0; sfx('win'); S.shake.add(10);
        S.texts.add(`LEVEL ${S.lvl + 1} CLEAR!`, 540, 760, { size: 92, color: '#fff', life: 1.8, vy: -30 });
        for (let i = 0; i < 6; i++) S.parts.burst(R, R.range(100, 980), R.range(500, 1100), 30, { speed: 700, color: COLORS.map((c) => c.css).concat('#fff'), life: 1.4, size: 10, g: 700, add: false, drag: 0.94 });
        game.moments.push({ frame: S.f, kind: 'clear', lvl: S.lvl + 1, score: 50 });
      }
      if (S.done) { S.doneT += dt; if (S.doneT > 2.4) loadLevel((S.lvl + 1) % LEVELS.length); }
      if (!S.done && S.spill > SPILL_MAX) {
        S.over = true; S.overT = 0; sfx('lose'); S.shake.add(20);
        game.moments.push({ frame: S.f, kind: 'over', lvl: S.lvl + 1 });
      }
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.save(); ctx.translate(sx, sy);
      // jar back glow
      for (const j of S.jars) {
        const cx = (j.x0 + j.x1) / 2 * CS, cy = (j.y0 + j.y1) / 2 * CS;
        const gl = ctx.createRadialGradient(cx, cy, 20, cx, cy, 340);
        gl.addColorStop(0, hexA(COLORS[j.c].css, 0.18 + j.glow * 0.25 + (j.full ? 0.25 : 0))); gl.addColorStop(1, hexA(COLORS[j.c].css, 0));
        ctx.fillStyle = gl; ctx.fillRect(cx - 340, cy - 340, 680, 680);
      }
      // grid
      const d = img.data, g = S.g, sh = S.sh;
      for (let i = 0; i < g.length; i++) {
        const v = g[i], o = i * 4;
        if (v === EMPTY) { d[o + 3] = 0; continue; }
        if (v >= SAND) {
          const c = COLORS[v - SAND].rgb, k = 0.82 + (sh[i] / 255) * 0.3;
          d[o] = Math.min(255, c[0] * k); d[o + 1] = Math.min(255, c[1] * k); d[o + 2] = Math.min(255, c[2] * k); d[o + 3] = 255;
        } else if (v === INK) { const k = sh[i] & 1 ? 1 : 0.85; d[o] = 250 * k; d[o + 1] = 244 * k; d[o + 2] = 230 * k; d[o + 3] = 255; }
        else if (v === ROCK) { const k = 0.8 + (sh[i] / 255) * 0.25; d[o] = 70 * k; d[o + 1] = 48 * k; d[o + 2] = 72 * k; d[o + 3] = 255; }
        else { d[o] = 220; d[o + 1] = 235; d[o + 2] = 255; d[o + 3] = 200; }
      }
      offc.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, W, H);
      ctx.imageSmoothingEnabled = true;
      if (S.inkFx > 0) { ctx.globalAlpha = S.inkFx * 2; ctx.drawImage(off, 0, 0, W, H); ctx.globalAlpha = 1; }
      // nozzles
      for (const e of S.emit) {
        const x = e.x * CS, y = EMIT_Y * CS, col = COLORS[e.c].css;
        ctx.fillStyle = '#1d1226'; ctx.beginPath(); ctx.moveTo(x - 70, y - 120); ctx.lineTo(x + 70, y - 120); ctx.lineTo(x + 22, y - 6); ctx.lineTo(x - 22, y - 6); ctx.closePath(); ctx.fill();
        ctx.lineWidth = 6; ctx.strokeStyle = e.off ? 'rgba(255,255,255,0.3)' : col; ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y - 80, 16, 0, Math.PI * 2); ctx.fill();
      }
      // jar labels
      for (const j of S.jars) {
        const cx = (j.x0 + j.x1) / 2 * CS, top = j.y0 * CS;
        const s = 1 + j.pop * 0.4;
        ctx.save(); ctx.translate(cx, top - 70); ctx.scale(s, s);
        drawText(ctx, j.full ? 'FULL!' : `${Math.floor(j.pct * 100)}%`, 0, 0, 58, j.full ? '#fff' : COLORS[j.c].css);
        ctx.restore();
        if (j.full) { ctx.fillStyle = COLORS[j.c].css; ctx.fillRect(j.x0 * CS - 6, top - 14, (j.x1 - j.x0) * CS + 12, 18); }
      }
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      // HUD
      drawText(ctx, `LEVEL ${S.lvl + 1}`, 70, 250, 52, '#fff', '#000', 'left');
      const sp = clamp(S.spill / SPILL_MAX, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(600, 228, 300, 40);
      ctx.fillStyle = sp > 0.7 ? '#ff4d6d' : '#ffb347'; ctx.fillRect(604, 232, 292 * sp, 32);
      drawText(ctx, 'SPILL', 590, 250, 34, sp > 0.7 && S.f % 20 < 10 ? '#ff4d6d' : '#fff', '#000', 'right');
      if (S.over) {
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.6, S.overT)})`; ctx.fillRect(0, 0, W, H);
        drawText(ctx, 'TOO MUCH SPILL', 540, 900, 96, '#ff4d6d');
      }
    },
  };

  function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

  function loadLevel(n, retry) {
    const L = LEVELS[n];
    S.lvl = n; S.t = 0; S.done = false; S.spill = 0; S.spillFx = 0; S.inkFx = 0; S.pen = null;
    S.g = new Uint8Array(GW * GH); S.sh = new Uint8Array(GW * GH); S.mv = new Uint8Array(GW * GH);
    for (let i = 0; i < S.sh.length; i++) S.sh[i] = R.int(0, 255);
    S.emit = L.emit.map((e) => Object.assign({ off: false }, e));
    S.jars = L.jars.map((j) => {
      const y1 = GH - 50, y0 = y1 - JAR_H;
      for (let y = y0; y <= y1 + 1; y++) for (const x of [j.x0, j.x0 + 1, j.x1 - 2, j.x1 - 1]) S.g[y * GW + x] = GLASS;
      for (let x = j.x0; x < j.x1; x++) { S.g[y1 * GW + x] = GLASS; S.g[(y1 + 1) * GW + x] = GLASS; }
      const target = Math.floor((j.x1 - j.x0 - 4) * (y1 - y0) * 0.72);
      return Object.assign({ y0, y1, target, right: 0, wrong: 0, pct: 0, full: false, glow: 0, pop: 0 }, j);
    });
    for (const [x0, y0, x1, y1] of L.rocks) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) S.g[y * GW + x] = ROCK;
    S.botPlan = L.bot[Math.min(S.attempt || 0, L.bot.length - 1)].map((s) => Object.assign({ done: false }, s)); S.botCur = null;
    if (!retry) S.texts.add(`LEVEL ${n + 1}`, 540, 760, { size: 110, color: '#fff', life: 1.2, vy: -20 });
  }

  function stroke(x0, y0, x1, y1) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2) + 1;
    let added = 0;
    for (let k = 0; k <= n; k++) {
      const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const cx = Math.round(x + dx), cy = Math.round(y + dy);
        if (cx < 0 || cx >= GW || cy < EMIT_Y + 4 || cy >= GH - 1) continue;
        const i = cy * GW + cx; if (S.g[i] === EMPTY || S.g[i] >= SAND) { S.g[i] = INK; added++; }
      }
    }
    if (added) { S.inkFx = 0.25; if (S.f % 4 === 0) sfx('draw', 0, 0.6); if (R() < 0.5) S.parts.add({ x: x1 * CS, y: y1 * CS, vx: R.range(-80, 80), vy: R.range(-80, 80), life: 0.4, size: 5, color: '#fff' }); }
  }

  function stepSand() {
    const g = S.g, mv = S.mv, sh = S.sh; mv.fill(0);
    const dirL = (S.f & 1) === 0;
    let spilled = 0;
    for (let y = GH - 1; y >= 0; y--) {
      for (let k = 0; k < GW; k++) {
        const x = dirL ? k : GW - 1 - k, i = y * GW + x, v = g[i];
        if (v < SAND || mv[i]) continue;
        if (y === GH - 1) { g[i] = EMPTY; spilled++; continue; }
        const b = i + GW;
        let to = -1;
        if (g[b] === EMPTY) to = b;
        else {
          const first = R() < 0.5 ? -1 : 1;
          for (const s of [first, -first]) { const nx = x + s; if (nx >= 0 && nx < GW && g[b + s] === EMPTY) { to = b + s; break; } }
          if (to < 0 && R() < 0.55) {
            const s = (sh[i] & 1) ? 1 : -1, nx = x + s;
            if (nx >= 0 && nx < GW && g[i + s] === EMPTY) to = i + s; else sh[i] ^= 1;
          }
        }
        if (to >= 0) { g[to] = v; g[i] = EMPTY; const t = sh[to]; sh[to] = sh[i]; sh[i] = t; mv[to] = 1; }
      }
    }
    if (spilled) {
      S.spill += spilled;
      if (S.f % 6 === 0) { sfx('grain', 2, 0.15); }
      if (spilled > 3) S.spillFx = 0.3;
    }
  }

  function completeJar(j) {
    j.full = true; j.pop = 1; S.total++;
    for (const e of S.emit) if (e.c === j.c) e.off = true;
    sfx('jar', S.total * 2); sfx('combo', 6 + S.total); S.shake.add(12);
    const cx = (j.x0 + j.x1) / 2 * CS, cy = j.y0 * CS;
    S.parts.burst(R, cx, cy, 70, { speed: 900, color: [COLORS[j.c].css, '#fff'], life: 1.2, size: 10, g: 900, drag: 0.95 });
    S.parts.add({ x: cx, y: cy + 120, life: 0.35, size: 320, color: 'rgba(255,255,255,0.25)', shrink: false });
    game.moments.push({ frame: S.f, kind: 'jar', lvl: S.lvl + 1, score: 10 });
  }

  // ---- bot: plays the level's planned strokes with a visible finger ----
  function bot(dt) {
    const c = game.cursor;
    if (S.over || S.done) { c.visible = false; return; }
    if (!S.botCur) {
      const nx = S.botPlan.find((p) => !p.done && S.t >= p.t);
      if (nx) { S.botCur = nx; nx.k = -0.3; c.visible = true; c.down = false; }
      else { c.visible = c.visible && S.t - (S.botHide || 0) < 0.6; return; }
    }
    const p = S.botCur, [a, b] = p.s, ax = a[0] * CS, ay = a[1] * CS, bx = b[0] * CS, by = b[1] * CS;
    p.k += dt * 1.8;
    if (p.k < 0) { c.x += (ax - c.x) * 0.3; c.y += (ay - c.y) * 0.3; return; }
    if (!c.down) { c.down = true; c.x = ax; c.y = ay; game.pointer('down', ax, ay); }
    const k = Math.min(1, p.k), e = 1 - Math.pow(1 - k, 2);
    c.x = ax + (bx - ax) * e; c.y = ay + (by - ay) * e; game.pointer('move', c.x, c.y);
    if (k >= 1) { game.pointer('up', c.x, c.y); c.down = false; p.done = true; S.botCur = null; S.botHide = S.t; }
  }

  Juice.runGame(game);
})();
