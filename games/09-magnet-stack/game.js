// Flipstack — original prototype (idea #09, working title "Magnet Stack").
// Stack magnetic steel blocks. Tap to flip the pole (N/S) of the falling block:
// opposite poles ATTRACT (the block snaps in, but also yanks the tower toward it),
// same poles REPEL (the block hovers away and shoves the whole tower). Taller = wobblier.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx, clamp } = Juice;
  const TAU = Math.PI * 2;
  const GROUND = 1640;          // screen y of world y = 0 when the camera is at the bottom
  const BH = 84;                // block height
  const PLAT = { x: 540, w: 400 };
  const RANGE = 520;            // magnet reach (vertical gap)
  const K = 150, C = 1.0, GL = 1.5; // tower springs, damping, gravity lean
  const POLE = { N: '#FF4D5E', S: '#3D8BFF' };
  let R, S, bg;

  // ---------- background ----------
  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H * 3;
    const x = c.getContext('2d'); const r = makeRng(23);
    const gr = x.createLinearGradient(0, 0, 0, H * 3);
    gr.addColorStop(0, '#03030c'); gr.addColorStop(0.35, '#0b0a26'); gr.addColorStop(0.7, '#1c1240'); gr.addColorStop(1, '#2a1638');
    x.fillStyle = gr; x.fillRect(0, 0, W, H * 3);
    for (let i = 0; i < 520; i++) {
      const y = r() * H * 3, k = 1 - y / (H * 3);
      x.fillStyle = `rgba(${r.int(180, 255)},${r.int(190, 255)},255,${r.range(0.1, 0.8) * k})`;
      const s = r.range(1.2, 3.2); x.fillRect(r() * W, y, s, s);
    }
    const glow = x.createRadialGradient(540, H * 3 - 200, 50, 540, H * 3 - 200, 1100);
    glow.addColorStop(0, 'rgba(120,80,255,0.25)'); glow.addColorStop(1, 'rgba(120,80,255,0)');
    x.fillStyle = glow; x.fillRect(0, 0, W, H * 3);
    return c;
  }
  function makeCity() {
    const c = document.createElement('canvas'); c.width = W; c.height = 700;
    const x = c.getContext('2d'); const r = makeRng(5);
    for (let layer = 0; layer < 2; layer++) {
      x.fillStyle = layer ? '#0d0b22' : '#171338';
      let px = -20;
      while (px < W) {
        const w = r.range(60, 150), h = r.range(120, 420) * (layer ? 0.8 : 1.15);
        x.fillRect(px, 700 - h, w, h);
        if (!layer) for (let wy = 700 - h + 20; wy < 680; wy += 34) for (let wx = px + 12; wx < px + w - 14; wx += 26) if (r() < 0.25) { x.fillStyle = 'rgba(255,200,120,0.35)'; x.fillRect(wx, wy, 10, 14); x.fillStyle = '#171338'; }
        px += w + r.range(4, 30);
      }
    }
    return c;
  }
  let city;

  // ---------- helpers ----------
  const sy = (wy) => GROUND - (wy - S.cam);   // world -> screen y
  const topY = () => S.tower.length * BH;
  const below = (i) => (i === 0 ? PLAT : S.tower[i - 1]);
  const topBlock = () => (S.tower.length ? S.tower[S.tower.length - 1] : null);
  const opp = (p) => (p === 'N' ? 'S' : 'N');

  function newRound() {
    S.tower = []; S.fall = null; S.bodies = []; S.phase = 'play'; S.phaseT = 0; S.cam = 0; S.camT = 0;
    S.height = 0; S.misses = 0; S.round++; S.streak = 0;
    // the platform is a fixed "N" magnet
    S.platPole = 'N';
    if (S.bot) { S.bot.blunderAt = R.int(13, 17); S.bot.nextPush = R.int(3, 5); }
    spawn();
  }
  function spawn() {
    const n = S.tower.length;
    const w = R.range(210, 300) - Math.min(40, n * 2);
    const side = R.sign();
    const x = clamp(540 + side * R.range(120, 300), 150, 900);
    S.fall = {
      x, y: topY() + 560, vx: -side * R.range(60, 170), vy: -(330 + Math.min(260, n * 13)), w,
      pole: R() < 0.5 ? 'N' : 'S', flipT: 1, ph: R() * 10, bounced: false, age: 0,
    };
    S.botPlan = null;
  }
  function topPole() { const t = topBlock(); return t ? t.pole : S.platPole; }
  function topX() { const t = topBlock(); return t ? t.x : PLAT.x; }
  function topW() { const t = topBlock(); return t ? t.w : PLAT.w; }

  function flip() {
    const f = S.fall; if (!f || S.phase !== 'play') return;
    f.pole = opp(f.pole); f.flipT = 0;
    sfx('click', 0, 0.9);
    S.parts.burst(R, f.x, sy(f.y + BH / 2), 10, { speed: 420, color: POLE[f.pole], size: 7, life: 0.35 });
  }

  function pushTop(a) {
    // impulse spread over the top few blocks (more on the top)
    const n = S.tower.length;
    for (let k = 0; k < Math.min(4, n); k++) S.tower[n - 1 - k].v += a * (1 - k * 0.25);
  }

  // ---------- simulation ----------
  function magnet(dt) {
    const f = S.fall; S.field = null;
    if (!f) return;
    const gap = f.y - topY();
    if (gap > RANGE || gap < -BH) return;
    const dx = f.x - topX();
    const s = Math.pow(1 - clamp(gap, 0, RANGE) / RANGE, 1.6) / (1 + (dx / 360) * (dx / 360));
    const attract = f.pole !== topPole();
    S.field = { attract, s, dx };
    const n = S.tower.length;
    const sway = 1 + n * 0.05;
    if (attract) {
      f.vx += (-dx * 40 * s - f.vx * 11 * s) * dt;
      f.vy -= 260 * s * dt;
      if (n) pushTop(clamp(dx, -260, 260) * 1.4 * s * sway * dt);
    } else {
      const sg = Math.abs(dx) < 4 ? (f.ph > 5 ? 1 : -1) : Math.sign(dx);
      f.vx += sg * 1500 * s * dt;
      f.vy += 1500 * s * dt;
      if (n) pushTop(-sg * 640 * s * sway * dt);
      if (s > 0.35 && !S.pushMoment) { S.pushMoment = true; sfx('whoosh', 0, 0.8); S.shake.add(6); }
    }
  }

  function towerPhysics(dt) {
    const T = S.tower, n = T.length; if (!n) return;
    const sub = 4, h = dt / sub;
    const a = new Float64Array(n);
    for (let st = 0; st < sub; st++) {
      a.fill(0);
      for (let i = 0; i < n; i++) {
        const b = below(i), bx = b.x, bv = i === 0 ? 0 : b.v;
        const dev = T[i].x - bx - T[i].rest;
        const f = -K * dev - C * 6 * (T[i].v - bv) + GL * (n - i) * dev;
        a[i] += f; if (i > 0) a[i - 1] -= f;
      }
      for (let i = 0; i < n; i++) { T[i].v += a[i] * h; T[i].v *= 0.9995; T[i].x += T[i].v * h; }
    }
    // stability: center of mass above each level must stay over its support
    for (let i = 0; i < n; i++) {
      let com = 0; for (let j = i; j < n; j++) com += T[j].x; com /= (n - i);
      const b = below(i);
      if (Math.abs(com - b.x) > b.w / 2 + 6) { collapse(i, Math.sign(com - b.x)); return; }
    }
    S.maxLean = 0;
    for (let i = 0; i < n; i++) S.maxLean = Math.max(S.maxLean, Math.abs(T[i].x - below(i).x - T[i].rest));
  }

  function collapse(i, dir) {
    const T = S.tower, n = T.length;
    const fell = T.splice(i);
    fell.forEach((b, k) => {
      const lvl = i + k;
      S.bodies.push({ x: b.x, y: lvl * BH + BH / 2, vx: b.v * 0.6 + dir * (80 + k * 26) + R.range(-60, 60), vy: R.range(0, 120), w: b.w, pole: b.pole, ang: 0, va: dir * R.range(0.6, 2.2) * (0.5 + k * 0.08), rest: false });
    });
    if (S.fall) { S.bodies.push({ x: S.fall.x, y: S.fall.y + BH / 2, vx: S.fall.vx, vy: 0, w: S.fall.w, pole: S.fall.pole, ang: 0, va: dir * 1.5, rest: false }); S.fall = null; }
    if (S.phase === 'crash') return;
    S.phase = 'crash'; S.phaseT = 0; S.crashFrom = S.cam; S.crashH = S.height;
    S.shake.add(34); S.flash = 0.8; S.slow = 0.55;
    sfx('boom', 0, 1); sfx('lose', 0, 0.7);
    for (let k = 0; k < 40; k++) S.parts.add({ x: R.range(200, 880), y: sy(i * BH) + R.range(-200, 40), vx: R.range(-700, 700), vy: R.range(-900, -100), g: 1600, life: R.range(0.6, 1.3), size: R.range(4, 9), color: R.pick(['#FFD23F', '#ffffff', POLE.N, POLE.S]), drag: 0.97 });
    S.texts.add('TOWER DOWN!', 480, 760, { size: 96, color: '#FF4D5E', life: 2.6, vy: -20 });
    S.texts.add(`${S.crashH} BLOCKS`, 480, 880, { size: 72, color: '#fff', life: 2.6, vy: -20 });
    S.collapses++;
    game.moments.push({ frame: S.f, kind: 'collapse', height: S.crashH, fell: fell.length, score: 20 + S.crashH });
  }

  function bodies(dt) {
    for (const b of S.bodies) {
      if (b.rest) continue;
      b.vy -= 2400 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.ang += b.va * dt;
      const floor = (Math.abs(b.x - topX()) < topW() / 2 + b.w / 2 - 20) ? topY() : (Math.abs(b.x - PLAT.x) < PLAT.w / 2 + b.w / 2 ? 0 : -2000);
      if (b.y - BH / 2 < floor && b.vy < 0 && b.y - BH / 2 > floor - 160) {
        b.y = floor + BH / 2; b.vy = -b.vy * 0.28; b.vx *= 0.7; b.va *= 0.6;
        if (Math.abs(b.vy) > 150) { sfx('hit', 0, 0.6); S.shake.add(5); S.parts.burst(R, b.x, sy(floor), 8, { speed: 400, color: '#ffd9a0', size: 5, life: 0.4, g: 900 }); }
        if (Math.abs(b.vy) < 60) { b.vy = 0; b.va *= 0.5; }
      }
    }
    S.bodies = S.bodies.filter((b) => b.y > S.cam - 1400);
  }

  function land(f) {
    const n = S.tower.length, tx = topX(), dx = f.x - tx;
    const attract = f.pole !== topPole();
    if (!attract && !f.bounced) {
      // same poles slam: the block is kicked away and the tower takes the hit
      f.bounced = true; f.vy = 520; f.vx += Math.sign(dx || 1) * 380; f.y = topY() + 4;
      const kick = -Math.sign(dx || 1) * (360 + n * 16);
      pushTop(kick);
      sfx('bounce', 4, 1); sfx('whoosh', 0, 1); S.shake.add(18); S.flash = 0.35;
      S.texts.add('REPEL!', 480, sy(topY()) - 260, { size: 96, color: '#FFB03D', life: 1.0 });
      game.moments.push({ frame: S.f, kind: 'slam', height: n, score: 8 + n });
      return false;
    }
    if (!attract) return false;
    let rest = dx;
    const perfect = Math.abs(dx) < 14;
    if (perfect) rest = 0;
    S.tower.push({ x: tx + rest, v: (topBlock() ? topBlock().v : 0) + f.vx * 0.25, rest, w: f.w, pole: f.pole, born: S.t });
    pushTop(clamp(f.vx, -400, 400) * 0.15);
    S.height = S.tower.length; S.best = Math.max(S.best, S.height);
    const y = sy(topY() - BH);
    S.shake.add(4 + Math.min(8, n * 0.4));
    sfx('snap', 0, 0.9);
    for (let k = 0; k < 18; k++) S.parts.add({ x: f.x + R.range(-f.w / 2, f.w / 2), y, vx: R.range(-260, 260), vy: R.range(-420, -80), g: 1200, life: R.range(0.3, 0.7), size: R.range(3, 6), color: R.pick(['#ffffff', '#FFD23F', POLE[f.pole]]) });
    if (perfect) {
      S.streak++;
      sfx('combo', S.streak, 0.8);
      for (let k = 0; k < 28; k++) { const a = k / 28 * TAU; S.parts.add({ x: f.x + Math.cos(a) * f.w * 0.5, y: y + Math.sin(a) * 30, vx: Math.cos(a) * 520, vy: Math.sin(a) * 160, life: 0.45, size: 6, color: '#7CF2FF', drag: 0.88 }); }
    } else S.streak = 0;
    if (S.height % 5 === 0) { sfx('chime', S.height / 5, 0.8); S.texts.add(`${S.height} HIGH!`, 480, y - 300, { size: 100, color: '#FFD23F', life: 1.2 }); }
    game.moments.push({ frame: S.f, kind: "stack", height: S.height, perfect, dx: Math.round(dx), lean: +S.maxLean.toFixed(1), score: S.height });
    return true;
  }

  function fallUpdate(dt) {
    const f = S.fall; if (!f) return;
    f.age += dt; f.flipT = Math.min(1, f.flipT + dt / 0.18);
    const prevBottom = f.y;
    f.vy = Math.max(f.vy, -900);
    f.vx *= Math.pow(0.6, dt);
    f.x += f.vx * dt; f.y += f.vy * dt;
    if (f.bounced) f.vy -= 1400 * dt; else f.vy += ((-(330 + Math.min(260, S.tower.length * 13))) - f.vy) * Math.min(1, 1.4 * dt);
    if (f.x < 110) { f.x = 110; f.vx = Math.abs(f.vx) * 0.5; }
    if (f.x > 970) { f.x = 970; f.vx = -Math.abs(f.vx) * 0.5; }
    const ty = topY();
    if (prevBottom >= ty && f.y < ty && Math.abs(f.x - topX()) < (f.w + topW()) / 2 - 18 && f.vy < 0) {
      if (land(f)) { S.fall = null; S.spawnT = 0.35; return; }
    }
    if (f.y < ty - 300) {
      // missed: fell past the tower
      S.misses++; S.streak = 0;
      sfx('lose', 0, 0.35);
      S.texts.add('MISS', 480, sy(ty) - 220, { size: 90, color: '#aab4ff', life: 0.8 });
      S.fall = null; S.spawnT = 0.4;
    }
  }

  // ---------- bot ----------
  function botUpdate(dt) {
    const b = S.bot, c = game.cursor, f = S.fall;
    c.visible = true;
    b.press = Math.max(0, b.press - dt); c.down = b.press > 0;
    if (S.phase !== 'play' || !f) return;
    if (f.x !== undefined) { c.x += (clamp(f.x + 200, 260, 860) - c.x) * Math.min(1, dt * 6); c.y += (clamp(sy(f.y) + 160, 500, 1500) - c.y) * Math.min(1, dt * 6); }
    const n = S.tower.length, gap = f.y - topY();
    if (!S.botPlan) {
      let mode = 'normal';
      if (n >= b.blunderAt) { mode = 'blunder'; b.blunderAt = n + R.int(2, 3); }
      else if (n >= b.nextPush) { mode = 'push'; b.nextPush = n + R.int(3, 5); }
      S.botPlan = { mode, react: R.range(0.25, 0.55), wait: 0 };
    }
    const P = S.botPlan;
    const attract = f.pole !== topPole();
    let want = true;
    if (P.mode === 'push') want = !(gap < 360 && gap > 150);
    if (P.mode === 'blunder') want = gap > 330 ? true : false;
    if (f.bounced) want = true;
    P.wait -= dt;
    if (f.age < P.react || P.wait > 0) return;
    if (want !== attract) { game.pointer('down', c.x, c.y); P.wait = 0.12; }
  }

  // ---------- game ----------
  const game = {
    music: 'arcade', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); city = city || makeCity(); game.moments = [];
      S = {
        f: 0, t: 0, round: 0, best: 0, collapses: 0, parts: new Particles(), texts: new Texts(), shake: new Shake(),
        flash: 0, slow: 0, spawnT: 0, field: null, maxLean: 0, pushMoment: false, cam: 0,
        bot: { press: 0, blunderAt: 15, nextPush: 4 },
      };
      game.cursor = { x: 760, y: 1200, visible: false, down: false };
      newRound();
    },
    pointer(type) {
      if (type !== 'down') return;
      if (S.phase === 'crash') { if (S.phaseT > 1.6 && !game.bot) newRound(); return; }
      if (S.bot) { S.bot.press = 0.1; }
      flip();
    },
    key(k) { if (k === ' ' || k === 'f') game.pointer('down'); },
    state() {
      return { phase: S.phase, height: S.height, best: S.best, round: S.round, collapses: S.collapses, misses: S.misses, lean: +S.maxLean.toFixed(1), cam: Math.round(S.cam) };
    },
    update(dt) {
      S.f++;
      if (S.slow > 0) { S.slow -= dt; dt *= 0.4; }
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2);
      if (game.bot) botUpdate(dt); else game.cursor.visible = false;
      if (S.phase === 'play') {
        if (!S.fall) { S.spawnT -= dt; if (S.spawnT <= 0) { spawn(); S.pushMoment = false; } }
        magnet(dt);
        fallUpdate(dt);
        towerPhysics(dt);
        const target = Math.max(0, topY() - 340);
        S.cam += (target - S.cam) * Math.min(1, dt * 2.2);
      } else if (S.phase === 'crash') {
        towerPhysics(dt);
        bodies(dt);
        const k = clamp((S.phaseT - 0.6) / 1.8, 0, 1), e = k * k * (3 - 2 * k);
        S.cam = S.crashFrom * (1 - e) + Math.max(0, topY() - 340) * e;
        if (game.bot && S.phaseT > 4.2) newRound();
      }
      if (S.phase === 'play') bodies(dt);
    },
    render(ctx) {
      ctx.save();
      const [ox, oy] = S.shake.offset();
      ctx.translate(ox, oy);
      // background scrolls slowly with height
      const by = clamp(H * 2 - S.cam * 0.35, 0, H * 2);
      ctx.drawImage(bg, 0, by, W, H, -40, -40, W + 80, H + 80);
      ctx.drawImage(city, 0, sy(0) - 690 + S.cam * 0.55 - 40);
      drawRuler(ctx);
      drawGround(ctx);
      const T = S.tower;
      for (let i = 0; i < T.length; i++) {
        const b = below(i);
        const lean = clamp((T[i].x - b.x - T[i].rest) / BH * 0.9, -0.35, 0.35);
        const glow = i === T.length - 1 && S.field ? S.field.s : 0;
        drawBlock(ctx, T[i].x, sy(i * BH + BH / 2), T[i].w, T[i].pole, lean, 1, glow, S.t - T[i].born);
      }
      for (const b of S.bodies) drawBlock(ctx, b.x, sy(b.y), b.w, b.pole, b.ang, 1, 0, 9);
      if (S.field) drawField(ctx);
      if (S.fall) {
        const f = S.fall, sc = Math.abs(Math.cos(Math.PI * (1 - f.flipT)));
        drawBlock(ctx, f.x, sy(f.y + BH / 2), f.w, f.pole, f.vx * 0.0004, Math.max(0.12, f.flipT < 1 ? sc : 1), S.field ? S.field.s : 0.2, 9, true);
      }
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      drawHud(ctx);
      if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(0.6, S.flash * 0.6)})`; ctx.fillRect(0, 0, W, H); }
    },
  };

  // ---------- drawing ----------
  function drawRuler(ctx) {
    ctx.save();
    for (let lv = 0; lv <= 60; lv++) {
      const y = sy(lv * BH); if (y < -20 || y > H + 20) continue;
      const major = lv % 5 === 0;
      ctx.fillStyle = major ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.18)';
      ctx.fillRect(28, y - 2, major ? 48 : 22, 4);
      if (major && lv) { ctx.font = '900 30px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(String(lv), 84, y); }
    }
    if (S.best > 0) {
      const y = sy(S.best * BH);
      ctx.setLineDash([18, 14]); ctx.strokeStyle = 'rgba(255,210,63,0.6)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(W - 30, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = '900 28px "Arial Black", Impact, sans-serif'; ctx.fillStyle = '#FFD23F'; ctx.textAlign = 'right'; ctx.fillText('BEST', W - 40, y - 22);
    }
    ctx.restore();
  }
  function drawGround(ctx) {
    const y = sy(0); if (y > H + 50) return;
    ctx.fillStyle = '#0a0818'; ctx.fillRect(0, y + 70, W, H);
    // platform magnet
    const x0 = PLAT.x - PLAT.w / 2;
    ctx.fillStyle = '#2b2d45'; ctx.beginPath(); ctx.roundRect(x0 - 30, y + 40, PLAT.w + 60, 60, 10); ctx.fill();
    const gr = ctx.createLinearGradient(0, y, 0, y + 70);
    gr.addColorStop(0, '#d9dde8'); gr.addColorStop(1, '#5a5f78');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.roundRect(x0, y, PLAT.w, 56, 10); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y + 8, PLAT.w, 40); ctx.clip();
    for (let k = -2; k < 14; k++) { ctx.fillStyle = k % 2 ? '#FFD23F' : '#1a1a1a'; ctx.beginPath(); ctx.moveTo(x0 + k * 36, y + 48); ctx.lineTo(x0 + k * 36 + 36, y + 48); ctx.lineTo(x0 + k * 36 + 66, y + 8); ctx.lineTo(x0 + k * 36 + 30, y + 8); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = POLE[S.platPole]; ctx.fillRect(x0, y, PLAT.w, 8);
  }
  function drawBlock(ctx, x, y, w, pole, ang, sy_, glow, age, falling) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    const pop = age < 0.18 ? 1 + 0.12 * Math.sin(Math.PI * age / 0.18) : 1;
    ctx.scale(pop, sy_ * (age < 0.18 ? 2 - pop : 1));
    const h = BH - 6, col = POLE[pole];
    if (glow > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(0.8, glow * 1.4);
      ctx.shadowColor = col; ctx.shadowBlur = 50; ctx.fillStyle = col;
      ctx.beginPath(); ctx.roundRect(-w / 2 - 6, -h / 2 - 6, w + 12, h + 12, 18); ctx.fill(); ctx.restore();
    }
    // steel body
    const gr = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    gr.addColorStop(0, '#f1f3f8'); gr.addColorStop(0.45, '#a7adbf'); gr.addColorStop(1, '#4b5068');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 14); ctx.fill();
    // pole band
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(-w / 2 + 12, -h / 2 + 14, w - 24, h - 28, 9); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-w / 2 + 16, -h / 2 + 16, w - 32, 8);
    // bolts
    ctx.fillStyle = '#2a2d3e';
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(sx * (w / 2 - 22), 0, 6, 0, TAU); ctx.fill(); }
    ctx.font = '900 46px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(pole, 0, 2);
    ctx.fillStyle = '#fff'; ctx.fillText(pole, 0, 2);
    ctx.lineWidth = 3; ctx.strokeStyle = falling ? '#fff' : 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 14); ctx.stroke();
    ctx.restore();
  }
  function drawField(ctx) {
    const F = S.field, f = S.fall; if (!f) return;
    const x0 = f.x, y0 = sy(f.y) + 4, x1 = topX(), y1 = sy(topY()) - 4;
    const a = clamp(F.s * 1.6, 0, 1);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    const lines = 7;
    if (F.attract) {
      for (let k = 0; k < lines; k++) {
        const u = k / (lines - 1) - 0.5;
        const ax = x0 + u * f.w * 0.8, bx = x1 + u * topW() * 0.8;
        const bow = u * 120 * (1 - F.s * 0.5);
        const midY = (y0 + y1) / 2;
        ctx.strokeStyle = k % 2 ? 'rgba(200,170,255,1)' : 'rgba(140,220,255,1)';
        ctx.globalAlpha = a * (0.55 + 0.45 * Math.sin(S.t * 20 + k));
        ctx.lineWidth = 3 + F.s * 5;
        ctx.setLineDash([26, 18]); ctx.lineDashOffset = -S.t * 400;
        ctx.beginPath(); ctx.moveTo(ax, y0); ctx.bezierCurveTo(ax + bow, midY, bx + bow, midY, bx, y1); ctx.stroke();
      }
      ctx.setLineDash([]);
      // sparks along the gap
      if (R() < F.s * 1.5) S.parts.add({ x: R.range(Math.min(x0, x1) - 60, Math.max(x0, x1) + 60), y: R.range(y0, y1), vx: R.range(-80, 80), vy: R.range(-80, 80), life: 0.25, size: 5, color: '#cfe8ff' });
    } else {
      // repel: field lines bend away from each other, hot orange, jagged
      for (const [cx, cy, dirY] of [[x0, y0, 1], [x1, y1, -1]]) {
        for (let k = 0; k < lines; k++) {
          const u = k / (lines - 1) - 0.5;
          const sx = cx + u * 200;
          ctx.strokeStyle = k % 2 ? '#FFB03D' : '#FF5E3A';
          ctx.globalAlpha = a * (0.5 + 0.5 * Math.sin(S.t * 31 + k * 2));
          ctx.lineWidth = 3 + F.s * 6;
          ctx.beginPath(); ctx.moveTo(sx, cy);
          const len = 90 + F.s * 120;
          for (let j = 1; j <= 6; j++) {
            const t = j / 6;
            ctx.lineTo(sx + u * 520 * t * t + Math.sin(S.t * 50 + j * 3 + k) * 10, cy + dirY * len * t);
          }
          ctx.stroke();
        }
      }
      if (R() < F.s * 2) S.parts.add({ x: (x0 + x1) / 2 + R.range(-140, 140), y: (y0 + y1) / 2, vx: R.range(-500, 500), vy: R.range(-150, 150), life: 0.3, size: 6, color: '#FFB03D' });
    }
    ctx.restore();
  }
  function drawHud(ctx) {
    ctx.save();
    drawText(ctx, String(S.height), 480, 250, 120, '#fff');
    ctx.globalAlpha = 0.8; drawText(ctx, 'BLOCKS', 480, 330, 38, '#cfd6ff'); ctx.globalAlpha = 1;
    // pole hint: which pole the tower top wants
    if (S.phase === 'play' && S.fall) {
      const want = opp(topPole()), ok = S.fall.pole === want;
      const lab = ok ? 'ATTRACT' : 'REPEL';
      drawText(ctx, lab, clamp(S.fall.x, 200, 860), sy(S.fall.y + BH) - 44, 44, ok ? '#9fe8ff' : '#FFB03D');
    }
    ctx.restore();
  }

  Juice.runGame(game);
})();
