// Rope Bridge Rush — original prototype. Drag planks from the crate onto a rope bridge before the
// little travellers walk onto the gap. A crooked plank makes the bridge sway; a really crooked one
// flips, and an empty slot means SPLASH into the river.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx } = Juice;
  const TAU = Math.PI * 2;
  const XL = 150, XR = 930, GAP = XR - XL, BY = 900, RIVER = 1300, BANK = 1480;
  const TRAY = { x: 540, y: 1610 };
  const SNAP = 74, FLIP = 0.3, WOBBLE = 0.62, SPACING = 80, TB = 0.72, MAXLV = 10;
  const COLORS = ['#FF6F91', '#FFC75F', '#4FC3F7', '#9CFF8A', '#C39BFF', '#FF9671', '#5EF2D6', '#F9F871'];
  let R, S, bg, cliffs;

  function params(n) {
    const slots = [5, 5, 6, 6, 7, 7, 8, 8, 9, 9][n - 1];
    const sw = GAP / slots;
    const k = 1.2 - 0.045 * (n - 1);              // < 1: travellers outpace a calm builder
    const v = sw / (TB * k);
    const lead = TB + Math.max(0, (slots - 1) * TB * (1 - k)) + 0.3 - 0.01 * n;
    return { slots, sw, v, D: v * lead, walkers: Math.min(8, 3 + Math.floor(n / 2)), sag: 26 + slots * 2,
      pMiss: 0.02 + 0.006 * n, pSloppy: 0.12 + 0.02 * n };
  }

  // ---------- geometry ----------
  function deckY(x) {
    if (x <= XL) return BY;
    if (x >= XR) return BY;
    const u = (x - XL) / GAP, P = S.L.P;
    return BY + P.sag * Math.sin(Math.PI * u) + S.swY * Math.sin(Math.PI * u);
  }
  const slotX = (i) => XL + (i + 0.5) * S.L.P.sw;

  // ---------- backgrounds ----------
  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(5);
    const gr = x.createLinearGradient(0, 0, 0, 1300);
    gr.addColorStop(0, '#24154a'); gr.addColorStop(0.45, '#7a3d78'); gr.addColorStop(0.8, '#ff8f5e'); gr.addColorStop(1, '#ffc27a');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,255,255,${r.range(0.15, 0.6)})`; const s = r.range(1, 3); x.fillRect(r() * W, r() * 520, s, s); }
    const sun = x.createRadialGradient(760, 760, 20, 760, 760, 260);
    sun.addColorStop(0, 'rgba(255,240,190,1)'); sun.addColorStop(0.25, 'rgba(255,220,150,0.9)'); sun.addColorStop(1, 'rgba(255,170,90,0)');
    x.fillStyle = sun; x.beginPath(); x.arc(760, 760, 260, 0, TAU); x.fill();
    const ridge = (base, amp, col, seed) => {
      const q = makeRng(seed); x.fillStyle = col; x.beginPath(); x.moveTo(0, 1400);
      let y = base; for (let px = 0; px <= W + 40; px += 40) { y = base + Math.sin(px * 0.006 + seed) * amp + q.range(-amp, amp) * 0.4; x.lineTo(px, y); }
      x.lineTo(W, 1400); x.closePath(); x.fill();
    };
    ridge(860, 70, '#8a4f86', 2); ridge(940, 60, '#5e3466', 4); ridge(1010, 40, '#3d2350', 7);
    // canyon back wall
    const cw = x.createLinearGradient(0, 960, 0, RIVER);
    cw.addColorStop(0, '#3a2440'); cw.addColorStop(1, '#1e1426');
    x.fillStyle = cw; x.fillRect(0, 990, W, RIVER - 990 + 20);
    x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 3;
    for (let i = 0; i < 30; i++) { const px = r.range(XL, XR), py = r.range(1010, RIVER); x.beginPath(); x.moveTo(px, py); x.lineTo(px + r.range(-30, 30), py + r.range(20, 60)); x.stroke(); }
    return c;
  }
  function makeCliffs() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(9);
    const rock = (pts, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (const p of pts) x.lineTo(p[0], p[1]); x.closePath(); x.fill(); };
    const left = [[0, BY + 8], [XL + 12, BY + 8], [XL + 4, BY + 90], [XL - 18, BY + 200], [XL - 8, BY + 300], [XL - 36, RIVER + 40], [XL - 30, BANK], [0, BANK]];
    const right = left.map(([px, py]) => [W - px, py]);
    for (const pts of [left, right]) {
      const g = x.createLinearGradient(0, BY, 0, BANK); g.addColorStop(0, '#8a5a3c'); g.addColorStop(1, '#3e2418');
      rock(pts, g);
      x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 4;
      for (let i = 0; i < 14; i++) {
        const side = pts === left ? 1 : -1, px = side > 0 ? r.range(10, XL - 40) : W - r.range(10, XL - 40), py = r.range(BY + 40, BANK - 40);
        x.beginPath(); x.moveTo(px, py); x.lineTo(px + r.range(-40, 40), py + r.range(10, 40)); x.stroke();
      }
      // grass lip
      const gx0 = pts === left ? 0 : W - XL - 14, gx1 = gx0 + XL + 14;
      x.fillStyle = '#4f9a3c'; x.beginPath(); x.roundRect(gx0, BY - 2, gx1 - gx0, 22, 8); x.fill();
      x.fillStyle = '#6cc24a'; x.fillRect(gx0, BY - 2, gx1 - gx0, 8);
      // pine trees
      for (let i = 0; i < 3; i++) {
        const tx = pts === left ? 20 + i * 36 : W - 20 - i * 36, th = 120 + i * 25 + r.range(-10, 10);
        x.fillStyle = '#5a3a22'; x.fillRect(tx - 5, BY - 20, 10, 22);
        for (let k = 0; k < 3; k++) { x.fillStyle = k % 2 ? '#2f6b3a' : '#28593a'; x.beginPath(); const w = 40 - k * 9, y0 = BY - 10 - k * th * 0.28; x.moveTo(tx - w, y0); x.lineTo(tx + w, y0); x.lineTo(tx, y0 - th * 0.5); x.closePath(); x.fill(); }
      }
    }
    // foreground bank
    const fg = x.createLinearGradient(0, BANK, 0, H); fg.addColorStop(0, '#3f6b2f'); fg.addColorStop(0.08, '#2c4d22'); fg.addColorStop(1, '#142410');
    x.fillStyle = fg; x.beginPath(); x.moveTo(0, BANK - 10);
    for (let px = 0; px <= W; px += 30) x.lineTo(px, BANK - 10 + Math.sin(px * 0.03) * 8 + r.range(-4, 4));
    x.lineTo(W, H); x.lineTo(0, H); x.closePath(); x.fill();
    for (let i = 0; i < 60; i++) { x.strokeStyle = `rgba(120,200,90,${r.range(0.2, 0.6)})`; x.lineWidth = 3; const px = r() * W, py = BANK + r.range(0, 60); x.beginPath(); x.moveTo(px, py); x.lineTo(px + r.range(-8, 8), py - r.range(10, 26)); x.stroke(); }
    return c;
  }

  // ---------- game ----------
  const game = {
    music: 'chill', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); cliffs = cliffs || makeCliffs(); game.moments = [];
      S = {
        f: 0, t: 0, level: 1, L: null, phase: 'intro', phaseT: 0, fails: 0, savedTotal: 0,
        parts: new Particles(), texts: new Texts(), shake: new Shake(), ripples: [], loose: [],
        swY: 0, swV: 0, slow: 0, hitstop: 0, flash: 0, hold: null, bot: null,
      };
      game.cursor = { x: 540, y: 1500, visible: false, down: false };
      startLevel(1, false);
    },
    pointer(type, x, y) {
      if (type === 'down') {
        if (S.phase === 'fail') { if (S.phaseT > 0.8) startLevel(S.level, true); return; }
        if (S.phase === 'done') { if (S.phaseT > 1) { S.savedTotal = 0; S.fails = 0; startLevel(1, false); } return; }
        if (S.phase !== 'play' && S.phase !== 'intro') return;
        if (Math.abs(x - TRAY.x) < 260 && y > 1440) { S.hold = { x, y, vx: 0 }; sfx('click', 0, 0.5); }
      } else if (type === 'move' && S.hold) {
        S.hold.vx = x - S.hold.x; S.hold.x = x; S.hold.y = y;
      } else if (type === 'up' && S.hold) {
        S.hold.x = x; S.hold.y = y; drop(); S.hold = null;
      }
    },
    state() {
      const L = S.L;
      return { level: S.level, phase: S.phase, placed: L.slots.filter((s) => s.st === 'ok').length, slots: L.P.slots,
        saved: L.walkers.filter((w) => w.st === 'done').length, walkers: L.walkers.length, fails: S.fails, total: S.savedTotal };
    },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.3; }
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2.5);
      // bridge sway spring
      S.swV += (-48 * S.swY - 1.5 * S.swV) * dt; S.swY += S.swV * dt;
      for (const rp of S.ripples) rp.t += dt;
      S.ripples = S.ripples.filter((rp) => rp.t < 1.6);
      updLoose(dt);
      if (game.bot) bot(dt);
      const L = S.L;
      for (const s of L.slots) {
        s.age += dt;
        if (s.st === 'flip') { s.flipT += dt; if (s.flipT > 0.3) { S.loose.push({ x: slotX(s.i) + s.dx, y: deckY(slotX(s.i)), vx: s.dir * 120, vy: -60, a: s.ang + s.dir * 1.3, va: s.dir * 7 }); s.st = 'empty'; } }
      }
      if (S.phase === 'intro' && S.phaseT > 1.0) { S.phase = 'play'; S.phaseT = 0; }
      if (S.phase === 'play' || S.phase === 'splash' || S.phase === 'clear') updWalkers(dt);
      if (S.phase === 'play') {
        if (L.walkers.every((w) => w.st === 'done')) clearLevel();
      } else if (S.phase === 'splash') {
        if (S.phaseT > 1.9) { S.phase = 'fail'; S.phaseT = 0; sfx('lose'); }
      } else if (S.phase === 'clear') {
        if (S.f % 6 === 0) S.parts.burst(R, R.range(860, 1060), BY - 60, 4, { speed: 500, color: COLORS, life: 1.0, size: 9, g: 900, drag: 0.97, add: false });
        if (S.phaseT > 2.8) {
          if (S.level >= MAXLV) { S.phase = 'done'; S.phaseT = 0; sfx('win'); game.moments.push({ frame: S.f, kind: 'done', level: S.level }); }
          else startLevel(S.level + 1, false);
        }
      } else if (S.phase === 'fail' && game.bot && S.phaseT > 2.0) startLevel(S.level, true);
      else if (S.phase === 'done' && game.bot && S.phaseT > 4) { S.savedTotal = 0; S.fails = 0; startLevel(1, false); }
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.drawImage(cliffs, 0, 0); // underlay so screen shake never reveals the sky at the edges
      ctx.save(); ctx.translate(sx, sy);
      drawRiver(ctx);
      ctx.drawImage(cliffs, 0, 0);
      drawBridge(ctx);
      drawWalkers(ctx);
      drawLoose(ctx);
      drawTray(ctx);
      S.parts.draw(ctx);
      if (S.hold) drawPlank(ctx, S.hold.x, S.hold.y, S.L.P.sw - 12, Math.max(-0.3, Math.min(0.3, S.hold.vx * 0.01)), 1, false);
      S.texts.draw(ctx);
      ctx.restore();
      drawHud(ctx);
    },
  };

  function startLevel(n, retry) {
    S.level = n; const P = params(n);
    const slots = []; for (let i = 0; i < P.slots; i++) slots.push({ i, st: 'empty', q: 1, ang: 0, dx: 0, age: 0, flipT: 0, dir: 1 });
    const walkers = [];
    const x0 = XL + 0.3 * P.sw - P.D;
    for (let j = 0; j < P.walkers; j++) walkers.push({ x: x0 - j * SPACING, st: 'walk', next: 0, col: COLORS[(j + n) % COLORS.length], hat: (j + n) % 3, ph: R() * TAU, whoa: 0, y: 0, vx: 0, vy: 0, rot: 0 });
    S.L = { P, slots, walkers };
    S.phase = 'intro'; S.phaseT = 0; S.hold = null; S.swY = 0; S.swV = 0; S.loose = [];
    S.texts.list = [];
    S.texts.add(retry ? 'TRY AGAIN' : `LEVEL ${n}`, 540, 1150, { size: 110, color: retry ? '#FFD23F' : '#fff', life: 1.1, vy: -20 });
    S.texts.add(`${P.slots} PLANKS · ${P.walkers} TRAVELERS`, 540, 1255, { size: 48, color: '#FFD9A0', life: 1.1, vy: -20 });
    sfx('lantern', n, 0.6);
    S.bot = { st: 'idle', wait: R.range(0.1, 0.25), from: null, to: null, t: 0, dur: 0, target: -1, err: null };
    game.cursor.visible = false;
  }

  function leaderTime(i) {
    // seconds until the front-most walking traveller reaches slot i (Infinity if nobody is behind it)
    const P = S.L.P, sx = XL + (i + 0.3) * P.sw;
    let best = Infinity;
    for (const w of S.L.walkers) if (w.st === 'walk' && w.x < sx) best = Math.min(best, (sx - w.x) / P.v);
    return best;
  }

  function drop() {
    const L = S.L, P = L.P, h = S.hold;
    let best = null, bd = 1e9;
    for (const s of L.slots) {
      if (s.st !== 'empty') continue;
      const d = Math.hypot(h.x - slotX(s.i), h.y - deckY(slotX(s.i)));
      if (d < bd) { bd = d; best = s; }
    }
    if (!best || bd > SNAP) {
      S.loose.push({ x: h.x, y: h.y, vx: h.vx * 4, vy: 0, a: 0, va: R.range(-5, 5) });
      sfx('whoosh', 0, 0.5);
      if (h.y < BANK - 20) S.texts.add('MISSED!', h.x, h.y - 70, { size: 60, color: '#FF8A8A', life: 0.8, vy: -90 });
      game.moments.push({ frame: S.f, kind: 'miss', level: S.level });
      return;
    }
    const dx = h.x - slotX(best.i), dy = h.y - deckY(slotX(best.i));
    best.q = Math.max(0, 1 - bd / SNAP);
    best.dir = (dx || dy) >= 0 ? 1 : -1;
    best.ang = best.dir * (1 - best.q) * 0.62;
    best.dx = Math.max(-P.sw * 0.3, Math.min(P.sw * 0.3, dx * 0.4));
    best.st = 'ok'; best.age = 0;
    S.swV += 40 + 160 * (1 - best.q);
    S.shake.add(3 + 6 * (1 - best.q));
    sfx('snap', 0, 0.55); sfx('hit', 0, 0.25);
    const x = slotX(best.i), y = deckY(x);
    S.parts.burst(R, x, y, 12, { speed: 320, color: ['#d9a066', '#8a5a2e', '#fff1c8'], life: 0.45, size: 6, g: 900, add: false });
    const slack = leaderTime(best.i);
    if (slack < 0.25) {
      S.hitstop = 4; S.flash = 0.4; sfx('combo', 6 + S.level, 0.8);
      S.texts.add('JUST IN TIME!', 540, 1150, { size: 82, color: '#7CF29A', life: 1.0, vy: -40 });
      game.moments.push({ frame: S.f, kind: 'clutch', level: S.level, slack: +slack.toFixed(2), score: 8 + S.level });
    } else if (best.q < WOBBLE) {
      S.texts.add('CROOKED...', x, y - 110, { size: 52, color: '#FFB040', life: 0.8, vy: -70 });
    }
  }

  function updWalkers(dt) {
    const L = S.L, P = L.P;
    for (const w of L.walkers) {
      w.ph += dt * 9; w.whoa = Math.max(0, w.whoa - dt);
      if (w.st === 'walk' || w.st === 'done') {
        if (S.phase === 'splash' && w.st === 'walk') { w.y = deckY(w.x); continue; }
        const slowd = w.whoa > 0 ? 0.35 : 1;
        w.x += P.v * slowd * dt;
        w.y = deckY(w.x);
        if (w.st === 'walk' && w.next < P.slots && w.x >= XL + (w.next + 0.3) * P.sw) stepOn(w, L.slots[w.next]);
        if (w.st === 'walk' && w.x > XR + 30) {
          w.st = 'done'; S.savedTotal++;
          const k = L.walkers.filter((q) => q.st === 'done').length;
          sfx('chime', k + 2, 0.6);
          S.parts.burst(R, w.x, w.y - 40, 10, { speed: 300, color: [w.col, '#fff'], life: 0.5, size: 7 });
        }
      } else if (w.st === 'fall') {
        w.vy += 1900 * dt; w.x += w.vx * dt; w.y += w.vy * dt; w.rot += dt * 8 * Math.sign(w.vx || 1);
        if (w.y > RIVER + 20) splash(w);
      }
    }
  }
  function stepOn(w, s) {
    w.next++;
    if (s.st !== 'ok' || s.q < FLIP) {
      if (s.st === 'ok') { s.st = 'flip'; s.flipT = 0; sfx('snap', 0, 0.8); }
      w.st = 'fall'; w.vx = S.L.P.v * 0.35; w.vy = -380; w.rot = 0;
      S.phase = 'splash'; S.phaseT = 0; S.fails++; S.hold = null;
      S.hitstop = 5; S.shake.add(10); sfx('whoosh', 0, 0.9);
      S.texts.list = [];
      S.texts.add('NOOO!', w.x, w.y - 120, { size: 80, color: '#FF5A5A', life: 0.9, vy: -60 });
      game.moments.push({ frame: S.f, kind: 'fall', level: S.level, slot: s.i, flip: s.st === 'flip', score: 4 });
      return;
    }
    sfx('grain', s.i, 0.45);
    S.swV += 18 + 120 * (1 - s.q);
    if (s.q < WOBBLE && !s.wob) {
      s.wob = true; w.whoa = 0.55; S.swV += 260; S.shake.add(8); sfx('bounce', 4, 0.7);
      S.texts.add(R.pick(['WHOA!', 'WOBBLE!', 'EEK!']), w.x, w.y - 130, { size: 66, color: '#FFD23F', life: 0.8, vy: -100 });
      game.moments.push({ frame: S.f, kind: 'whoa', level: S.level, q: +s.q.toFixed(2), score: 5 });
    }
  }
  function splash(w) {
    w.st = 'sunk';
    S.slow = 0.6; S.shake.add(26); S.flash = 0.5;
    sfx('boom', 2, 0.9); sfx('whoosh', 0, 0.5);
    S.ripples.push({ x: w.x, t: 0, big: true });
    S.parts.burst(R, w.x, RIVER + 10, 70, { speed: 1100, color: ['#bff4ff', '#ffffff', '#5fd0f2', '#2aa7d8'], life: 1.1, size: 13, g: 2600, drag: 0.96, add: false });
    S.parts.burst(R, w.x, RIVER, 20, { speed: 380, color: ['#ffffff'], life: 0.6, size: 8 });
    S.texts.add('SPLASH!', 540, 1150, { size: 120, color: '#7FE3FF', life: 1.6, vy: -30 });
    game.moments.push({ frame: S.f, kind: 'splash', level: S.level, score: 6 });
  }
  function updLoose(dt) {
    for (const p of S.loose) {
      p.vy += 1800 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt;
      if (!p.wet && p.y > RIVER + 10 && p.x > XL - 30 && p.x < XR + 30) {
        p.wet = true; sfx('grain', 3, 0.7); sfx('pop', -6, 0.4);
        S.ripples.push({ x: p.x, t: 0, big: false });
        S.parts.burst(R, p.x, RIVER + 10, 18, { speed: 500, color: ['#bff4ff', '#ffffff', '#5fd0f2'], life: 0.7, size: 8, g: 2200, add: false });
      }
    }
    S.loose = S.loose.filter((p) => p.y < (p.wet ? RIVER + 160 : H + 100));
  }

  function clearLevel() {
    S.phase = 'clear'; S.phaseT = 0; S.flash = 0.6; S.hitstop = 4;
    sfx('win', 0, 0.8); sfx('combo', 10, 0.7);
    S.texts.list = [];
    S.texts.add('EVERYONE MADE IT!', 540, 1150, { size: 78, color: '#7CF29A', life: 2.2, vy: -20 });
    S.parts.burst(R, 980, BY - 80, 60, { speed: 900, color: COLORS, life: 1.1, size: 10, g: 800, drag: 0.95, add: false });
    const crooked = S.L.slots.filter((s) => s.q < WOBBLE).length;
    game.moments.push({ frame: S.f, kind: 'clear', level: S.level, crooked, score: 10 + S.level });
  }

  // ---------- drawing ----------
  function drawRiver(ctx) {
    const g = ctx.createLinearGradient(0, RIVER - 20, 0, BANK);
    g.addColorStop(0, '#3fb6d8'); g.addColorStop(1, '#0f4d72');
    ctx.fillStyle = g; ctx.fillRect(0, RIVER - 10, W, BANK - RIVER + 30);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (let row = 0; row < 6; row++) {
      const y = RIVER + 10 + row * 30, off = (S.t * (90 + row * 25)) % 160;
      for (let x = -160 + off; x < W; x += 160) { ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 25, y - 8, x + 50 + row * 4, y); ctx.stroke(); }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(0, RIVER - 10, W, 8);
    for (const rp of S.ripples) {
      const k = rp.t / 1.6, rr = (rp.big ? 220 : 110) * Math.sqrt(k);
      ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`; ctx.lineWidth = rp.big ? 8 : 5;
      ctx.beginPath(); ctx.ellipse(rp.x, RIVER + 18, rr, rr * 0.22, 0, 0, TAU); ctx.stroke();
      if (rp.big) { ctx.beginPath(); ctx.ellipse(rp.x, RIVER + 18, rr * 0.55, rr * 0.12, 0, 0, TAU); ctx.stroke(); }
    }
  }
  function ropeY(x, top) {
    const u = (x - XL) / GAP;
    const base = top ? BY - 120 : BY;
    if (u <= 0 || u >= 1) return base;
    return base + (top ? S.L.P.sag * 0.55 : 0) * Math.sin(Math.PI * u) + (top ? 0.6 : 0) * S.swY * Math.sin(Math.PI * u);
  }
  function drawPlank(ctx, x, y, w, ang, alpha, ghost) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.globalAlpha = alpha;
    const h = 30;
    ctx.fillStyle = '#5a3416'; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2 + 6, w, h, 7); ctx.fill();
    ctx.fillStyle = '#c4874a'; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 7); ctx.fill();
    ctx.strokeStyle = '#5a3416'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = 'rgba(90,52,22,0.55)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-w / 2 + 10, -4); ctx.lineTo(w / 2 - 14, -6); ctx.moveTo(-w / 2 + 18, 6); ctx.lineTo(w / 2 - 8, 5); ctx.stroke();
    ctx.fillStyle = '#3a2410'; ctx.beginPath(); ctx.arc(-w / 2 + 9, 0, 3.5, 0, TAU); ctx.arc(w / 2 - 9, 0, 3.5, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function drawBridge(ctx) {
    const L = S.L, P = L.P;
    // posts
    for (const px of [XL - 14, XR + 14]) {
      ctx.fillStyle = '#5a3416'; ctx.fillRect(px - 10, BY - 140, 20, 150);
      ctx.fillStyle = '#7a4a22'; ctx.fillRect(px - 10, BY - 140, 8, 150);
      ctx.fillStyle = '#3a2410'; ctx.beginPath(); ctx.arc(px, BY - 140, 13, 0, TAU); ctx.fill();
    }
    // deck rope
    ctx.strokeStyle = '#3d2a18'; ctx.lineWidth = 7;
    ctx.beginPath(); for (let x = XL - 14; x <= XR + 14; x += 12) { const y = deckY(Math.max(XL, Math.min(XR, x))) + 8; x === XL - 14 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke();
    // suspenders
    ctx.strokeStyle = 'rgba(80,55,30,0.9)'; ctx.lineWidth = 3;
    for (let i = 0; i <= P.slots; i++) { const x = XL + i * P.sw; ctx.beginPath(); ctx.moveTo(x, ropeY(x, true)); ctx.lineTo(x, deckY(x)); ctx.stroke(); }
    // slots
    let target = -1; for (const s of L.slots) if (s.st === 'empty') { target = s.i; break; }
    for (const s of L.slots) {
      const x = slotX(s.i), y = deckY(x), slope = (deckY(x + 4) - deckY(x - 4)) / 8;
      if (s.st === 'empty') {
        const pulse = 0.5 + 0.5 * Math.sin(S.t * 8);
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan(slope));
        ctx.setLineDash([12, 10]); ctx.lineWidth = s.i === target ? 5 : 3;
        ctx.strokeStyle = s.i === target ? `rgba(255,220,90,${0.55 + 0.45 * pulse})` : 'rgba(255,255,255,0.45)';
        ctx.beginPath(); ctx.roundRect(-(P.sw - 12) / 2, -15, P.sw - 12, 30, 7); ctx.stroke(); ctx.setLineDash([]);
        ctx.restore();
        continue;
      }
      let ang = Math.atan(slope) + s.ang, sx = x + s.dx, sy = y;
      const pop = s.age < 0.15 ? 1.25 - s.age / 0.15 * 0.25 : 1;
      if (s.st === 'flip') { ang += s.dir * Math.min(1.3, s.flipT * 6); sy += s.flipT * 40; }
      if (s.q < WOBBLE && s.st === 'ok') ang += Math.sin(S.t * 14 + s.i) * 0.05 * (1 - s.q);
      ctx.save(); ctx.translate(sx, sy); ctx.scale(pop, pop); drawPlank(ctx, 0, 0, P.sw - 10, ang, 1); ctx.restore();
    }
    // hand rope
    ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 6;
    ctx.beginPath(); for (let x = XL - 14; x <= XR + 14; x += 12) { const y = ropeY(Math.max(XL, Math.min(XR, x)), true) - (x < XL || x > XR ? 20 : 0); x === XL - 14 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke();
  }
  function drawWalker(ctx, w) {
    let x = w.x, y = w.y - 56, rot = w.rot;
    const walking = w.st === 'walk' || w.st === 'done';
    const moving = walking && !(S.phase === 'splash' && w.st === 'walk');
    const bob = moving ? Math.abs(Math.sin(w.ph)) * 6 : 0;
    ctx.save(); ctx.translate(x, y - bob); ctx.rotate(rot); ctx.scale(1.28, 1.28);
    if (w.whoa > 0) ctx.rotate(Math.sin(S.t * 30) * 0.25);
    // legs
    ctx.strokeStyle = '#2b1b2e'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    const lg = moving ? Math.sin(w.ph) * 10 : 0;
    ctx.beginPath(); ctx.moveTo(-8, 22); ctx.lineTo(-8 + lg, 40 + bob); ctx.moveTo(8, 22); ctx.lineTo(8 - lg, 40 + bob); ctx.stroke();
    // arms (up when scared / falling / stopped in shock)
    const scared = w.whoa > 0 || w.st === 'fall' || (S.phase === 'splash' && w.st === 'walk');
    ctx.lineWidth = 6;
    ctx.beginPath();
    if (scared) { ctx.moveTo(-22, 0); ctx.lineTo(-36, -30 + Math.sin(S.t * 40) * 6); ctx.moveTo(22, 0); ctx.lineTo(36, -30 - Math.sin(S.t * 40) * 6); }
    else { ctx.moveTo(-22, 4); ctx.lineTo(-30 - lg * 0.5, 22); ctx.moveTo(22, 4); ctx.lineTo(30 + lg * 0.5, 22); }
    ctx.stroke();
    // body
    ctx.fillStyle = w.col; ctx.strokeStyle = '#2b1b2e'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(0, 0, 27, 30, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.ellipse(-9, -13, 8, 5, -0.5, 0, TAU); ctx.fill();
    // eyes
    const er = scared ? 8 : 6;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(6, -4, er, 0, TAU); ctx.arc(19, -4, er * 0.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1a0a1a'; ctx.beginPath(); ctx.arc(8, -4, 3, 0, TAU); ctx.arc(20, -4, 3, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#1a0a1a'; ctx.lineWidth = 3;
    if (scared) { ctx.beginPath(); ctx.ellipse(13, 12, 5, 6, 0, 0, TAU); ctx.stroke(); }
    else { ctx.beginPath(); ctx.arc(13, 8, 6, 0.2, Math.PI - 0.2); ctx.stroke(); }
    // hat
    if (w.hat === 0) { ctx.fillStyle = '#2b1b2e'; ctx.fillRect(-20, -34, 40, 7); ctx.fillRect(-12, -50, 24, 18); }
    else if (w.hat === 1) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, -26, 16, Math.PI, 0); ctx.fill(); ctx.fillStyle = '#FF5A5A'; ctx.beginPath(); ctx.arc(0, -42, 6, 0, TAU); ctx.fill(); }
    else { ctx.fillStyle = '#8a5a2e'; ctx.beginPath(); ctx.ellipse(0, -28, 30, 7, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(0, -34, 16, 10, 0, Math.PI, 0); ctx.fill(); }
    ctx.restore();
    if (S.phase === 'splash' && w.st === 'walk') drawText(ctx, '!', x, y - 100 + Math.sin(S.t * 20) * 4, 56, '#FFD23F');
  }
  function drawWalkers(ctx) {
    for (const w of S.L.walkers) { if (w.st === 'sunk' || w.x < -80 || w.x > W + 80) continue; drawWalker(ctx, w); }
  }
  function drawLoose(ctx) {
    for (const p of S.loose) {
      ctx.save();
      if (p.wet) { ctx.beginPath(); ctx.rect(0, 0, W, RIVER + 12); ctx.clip(); }
      drawPlank(ctx, p.x, p.y, S.L.P.sw - 10, p.a, 1); ctx.restore();
    }
  }
  function drawTray(ctx) {
    const P = S.L.P, w = P.sw - 10;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(TRAY.x, TRAY.y + 70, 190, 24, 0, 0, TAU); ctx.fill();
    for (let k = 0; k < 4; k++) drawPlank(ctx, TRAY.x + (k % 2 ? 6 : -6), TRAY.y + 40 - k * 26, w, (k % 2 ? 0.03 : -0.03), 1);
    // crate front
    ctx.fillStyle = '#6b4220'; ctx.beginPath(); ctx.roundRect(TRAY.x - 150, TRAY.y + 20, 300, 64, 10); ctx.fill();
    ctx.strokeStyle = '#3a2410'; ctx.lineWidth = 5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(TRAY.x - 150, TRAY.y + 52); ctx.lineTo(TRAY.x + 150, TRAY.y + 52); ctx.stroke();
    if (S.level === 1 && S.phase !== 'fail') {
      const a = 0.6 + 0.4 * Math.sin(S.t * 5);
      ctx.globalAlpha = a; drawText(ctx, 'DRAG ▲', TRAY.x, TRAY.y - 100, 44, '#FFE9B0'); ctx.globalAlpha = 1;
    }
  }
  function walkerIcon(ctx, x, y, col) {
    ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(x, y, 17, 19, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + 4, y - 3, 4, 0, TAU); ctx.arc(x + 12, y - 3, 3.5, 0, TAU); ctx.fill();
  }
  function drawHud(ctx) {
    const L = S.L;
    drawText(ctx, `LEVEL ${S.level}`, 70, 250, 60, '#fff', '#000', 'left');
    const saved = L.walkers.filter((w) => w.st === 'done').length;
    drawText(ctx, `${saved}/${L.walkers.length}`, 840, 250, 60, '#FFD23F', '#000', 'right');
    walkerIcon(ctx, 885, 250, '#FFD23F');
    drawText(ctx, `${L.P.slots} PLANKS · DON'T LET THEM FALL`, 70, 325, 32, '#FFD9A0', '#000', 'left');
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
    if (S.phase === 'fail') {
      ctx.fillStyle = `rgba(4,10,24,${Math.min(0.62, S.phaseT * 1.2)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'SPLASH!', 540, 1100, 130, '#7FE3FF');
      drawText(ctx, `${saved}/${L.walkers.length} SAVED · TAP TO RETRY`, 540, 1230, 44, '#fff');
    } else if (S.phase === 'done') {
      ctx.fillStyle = `rgba(4,2,14,${Math.min(0.7, S.phaseT)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'BRIDGE', 540, 1040, 130, '#FFD23F');
      drawText(ctx, 'MASTER!', 540, 1180, 130, '#fff');
      drawText(ctx, `${S.savedTotal} SAVED · ${S.fails} SPLASHES`, 540, 1310, 46, '#cfd6ff');
    }
  }

  // ---------- bot: quick hands, sometimes sloppy when rushed, rarely misses ----------
  function bot(dt) {
    const b = S.bot, c = game.cursor, L = S.L, P = L.P;
    if (!b) return;
    if (S.phase !== 'play' && S.phase !== 'intro') { c.visible = false; c.down = false; if (S.hold) S.hold = null; b.st = 'idle'; b.wait = 0.2; return; }
    if (S.phase === 'intro' && S.phaseT < 0.45) return;
    c.visible = true;
    const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
    const moveTo = () => { b.t += dt; const k = Math.min(1, b.t / b.dur), e = ease(k); c.x = b.from.x + (b.to.x - b.from.x) * e; c.y = b.from.y + (b.to.y - b.from.y) * e - Math.sin(Math.PI * k) * (b.arc || 0); return k >= 1; };
    if (b.st === 'idle') {
      b.wait -= dt; if (b.wait > 0) return;
      const tgt = L.slots.find((s) => s.st === 'empty');
      if (!tgt) { c.down = false; return; }
      b.target = tgt.i;
      b.st = 'toTray'; b.t = 0; b.from = { x: c.x, y: c.y }; b.to = { x: TRAY.x + R.range(-40, 40), y: TRAY.y + R.range(-10, 20) }; b.dur = R.range(0.16, 0.24); b.arc = 0;
    } else if (b.st === 'toTray') {
      if (moveTo()) {
        game.pointer('down', c.x, c.y); c.down = true;
        const tgt = L.slots[b.target];
        if (tgt.st !== 'empty') { const n = L.slots.find((s) => s.st === 'empty'); if (!n) { game.pointer('up', c.x, c.y); c.down = false; b.st = 'idle'; return; } b.target = n.i; }
        const slack = leaderTime(b.target);
        const rushed = slack < 1.0;
        const roll = R();
        let d;
        if (roll < P.pMiss) d = R.range(80, 108);
        else if (roll < P.pMiss + P.pSloppy + (rushed ? 0.22 : 0)) d = R.range(28, 54);
        else d = R.range(0, 15);
        const a = R() * TAU;
        const tx = slotX(b.target), ty = deckY(tx);
        b.st = 'drag'; b.t = 0; b.from = { x: c.x, y: c.y }; b.err = { x: Math.cos(a) * d, y: Math.sin(a) * d };
        b.to = { x: tx + b.err.x, y: ty + b.err.y }; b.dur = (rushed ? 0.3 : 0.4) + R.range(0, 0.08); b.arc = 60;
      }
    } else if (b.st === 'drag') {
      const done = moveTo();
      // the bridge sways: keep aiming at the moving slot
      const tx = slotX(b.target); b.to.y = deckY(tx) + b.err.y;
      game.pointer('move', c.x, c.y);
      if (done) { game.pointer('up', c.x, c.y); c.down = false; b.st = 'idle'; b.wait = R.range(0.03, 0.09); }
    }
  }

  Juice.runGame(game);
})();
