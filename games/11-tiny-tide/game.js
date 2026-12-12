// Moonpull — original prototype. Drag the moon up and down to raise and lower the tide.
// A paper boat drifts on the current: it needs HIGH water to float over reefs and LOW water
// to slip under stone bridges. Reach the harbor and the lanterns light up.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx, clamp } = Juice;
  const TAU = Math.PI * 2;
  const THI = 930, TLO = 1300;            // tide surface y: high water .. low water
  const MOON_HI = 330, MOON_LO = 730, MOON_X = 905;
  const BED = 1715, BOAT_SX = 330, HALF = 56, DRAFT = 22, MAST = 118, RATE = 560, MAXLV = 8;
  let R, S, skyC;

  const tideFromMoon = (my) => THI + ((my - MOON_HI) / (MOON_LO - MOON_HI)) * (TLO - THI);
  const moonFromTide = (ty) => MOON_HI + ((ty - THI) / (TLO - THI)) * (MOON_LO - MOON_HI);

  // ---------- level generator ----------
  function genLevel(n) {
    const speed = Math.min(300 + 40 * (n - 1), 600);
    const count = Math.min(2 + n, 10);
    const A = 5 + n * 0.9;
    const obs = [];
    let x = 760, prev = [THI, TLO], prevType = '';
    for (let i = 0; i < count; i++) {
      let type;
      if (n === 1) type = i % 2 ? 'arch' : 'reef';
      else if (n >= 3 && R() < 0.2) type = 'both';
      else type = R() < 0.5 ? 'reef' : 'arch';
      let tight = false;
      if (i > 0 && n >= 2 && prevType === 'arch' && R() < 0.35 + 0.07 * n) { type = 'reef'; tight = true; }
      const w = type === 'reef' ? R.range(150, 250) : R.range(190, 300);
      let lo = -1, hi = -1;
      if (type === 'reef') {
        hi = tight ? clamp(prev[0] - R.range(130, 210), THI + 55, TLO - 120) : R.range(THI + 70, TLO - 120);
      } else if (type === 'arch') {
        lo = R.range(THI + 120, TLO - 70);
      } else {
        const c = R.range(THI + 160, TLO - 150), half = Math.max(46, 82 - n * 4) + A;
        lo = c - half; hi = c + half;
      }
      const win = [lo > 0 ? lo : THI, hi > 0 ? hi : TLO];
      const delta = Math.max(0, win[0] - prev[1], prev[0] - win[1]);
      const slack = tight ? Math.max(0.14, 0.6 - 0.06 * n) : Math.max(0.55, R.range(1.0, 1.6) - 0.06 * n);
      const gap = i === 0 ? 0 : 2 * HALF + 20 + speed * (delta / RATE * 1.3 + slack);
      const x0 = x + gap;
      obs.push({
        type, x0, x1: x0 + w, lo, hi, tight, seed: R() * 1000,
        reefTop: hi > 0 ? hi + DRAFT + A : 0, archBot: lo > 0 ? lo - MAST - A : 0,
        passed: false, near: false,
      });
      x = x0 + w; prev = win; prevType = type;
    }
    return { n, speed, A, obs, harborX: x + 750 };
  }
  const clone = (L) => JSON.parse(JSON.stringify(L));

  // ---------- background ----------
  function makeSky() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(11);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#080b2b'); g.addColorStop(0.25, '#1a1b57'); g.addColorStop(0.44, '#4a3279');
    g.addColorStop(0.56, '#b0607a'); g.addColorStop(0.66, '#f0a070'); g.addColorStop(1, '#f6c58a');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 170; i++) {
      const sy = Math.pow(r(), 1.6) * 880, a = r.range(0.25, 0.9) * (1 - sy / 1000);
      x.fillStyle = `rgba(255,255,240,${a})`; const s = r() < 0.08 ? 3.2 : r.range(1.2, 2.2);
      x.beginPath(); x.arc(r() * W, sy, s, 0, TAU); x.fill();
    }
    return c;
  }

  // ---------- game ----------
  const game = {
    music: 'chill', moments: [],
    init(seed) {
      R = makeRng(seed); skyC = skyC || makeSky(); game.moments = [];
      S = {
        f: 0, t: 0, level: 0, L: null, L0: null, phase: 'play', phaseT: 0,
        moonY: moonFromTide(1120), tide: 1120, tideV: 0, drag: false, dragOff: 0,
        bx: 0, by: 1120, tilt: 0, v: 0, wreck: null, squish: 0,
        streak: 0, nearLv: 0, nears: 0, wrecks: 0, harbors: 0,
        parts: new Particles(), texts: new Texts(), shake: new Shake(),
        rockets: [], lanterns: [], lit: 0, litT: 0, fwT: 0, fwN: 0, slow: 0, hitstop: 0, flash: 0, bot: null,
      };
      game.cursor = { x: MOON_X, y: S.moonY, visible: false, down: false };
      startLevel(1, false);
    },
    pointer(type, x, y) {
      if (type === 'down') {
        if (S.phase === 'fail') { if (S.phaseT > 0.7) startLevel(S.level, true); return; }
        if (S.phase === 'done') { if (S.phaseT > 1.2) startLevel(1, false); return; }
        S.drag = true; S.dragOff = S.moonY - y;
      } else if (type === 'move' && S.drag) {
        S.moonY = clamp(y + S.dragOff, MOON_HI, MOON_LO);
      } else if (type === 'up') S.drag = false;
    },
    key(k) {
      if (k === 'ArrowUp') S.moonY = clamp(S.moonY - 40, MOON_HI, MOON_LO);
      if (k === 'ArrowDown') S.moonY = clamp(S.moonY + 40, MOON_HI, MOON_LO);
    },
    state() {
      return { level: S.level, phase: S.phase, prog: +(S.bx / S.L.harborX).toFixed(2), tide: Math.round(S.tide), nears: S.nears, wrecks: S.wrecks, harbors: S.harbors };
    },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.3; }
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2);
      S.squish = Math.max(0, S.squish - dt * 3);
      if (game.bot) bot(dt);
      // tide follows the moon with some inertia
      const target = tideFromMoon(S.moonY);
      S.tideV = clamp((target - S.tide) * 7, -RATE, RATE);
      S.tide += S.tideV * dt;
      if (Math.abs(S.tideV) > 260 && S.f % 9 === 0) sfx('grain', 3, 0.12);
      const L = S.L;
      if (S.phase === 'play') {
        const toH = L.harborX - S.bx;
        S.v = L.speed * clamp(toH / 380, 0.3, 1);
        S.bx += S.v * dt;
        boatPose();
        collide();
        if (S.f % 3 === 0) S.parts.add({ x: S.bx - HALF - 4, y: S.by + 10, vx: -60 - R() * 80, vy: -R() * 60, life: 0.5, size: 6, color: 'rgba(230,250,255,0.8)', add: false, g: 300 });
        if (toH < 8) harbor();
      } else if (S.phase === 'wreck') {
        const w = S.wreck;
        S.bx += S.v * dt; S.v *= Math.pow(0.2, dt);
        w.t += dt; w.vy += 1400 * dt; w.dy += w.vy * dt; w.rot += w.vr * dt; w.vr *= Math.pow(0.5, dt);
        const surf = surfAt(S.bx);
        if (S.by + w.dy > surf + 10 && w.vy > 0) { if (!w.splashed) { w.splashed = true; splash(S.bx, surf, 30); sfx('pop', 0, 0.6); } w.vy = Math.min(w.vy, 60); }
        if (w.t > 1.2) { S.phase = 'fail'; S.phaseT = 0; sfx('lose', 0, 0.8); }
      } else if (S.phase === 'fail') {
        if (game.bot && S.phaseT > 1.7) startLevel(S.level, true);
      } else if (S.phase === 'clear') {
        boatPose();
        updateHarbor(dt);
        if (S.phaseT > 4.0) {
          if (S.level >= MAXLV) { S.phase = 'done'; S.phaseT = 0; sfx('win'); game.moments.push({ frame: S.f, kind: 'done', level: S.level }); }
          else startLevel(S.level + 1, false);
        }
      } else if (S.phase === 'done') {
        updateHarbor(dt);
        if (game.bot && S.phaseT > 4) startLevel(1, false);
      }
      for (const lt of S.lanterns) { lt.y += lt.vy * dt; lt.x += Math.sin(S.t * 1.3 + lt.ph) * 14 * dt; lt.age += dt; }
      S.lanterns = S.lanterns.filter((lt) => lt.y > -80);
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(skyC, -40, -40, W + 80, H + 80);
      ctx.save(); ctx.translate(sx, sy);
      const cam = S.bx - BOAT_SX;
      drawMoon(ctx);
      drawIslands(ctx, cam);
      drawSkyLanterns(ctx);
      drawDeep(ctx, cam);
      ctx.save(); ctx.translate(-cam, 0);
      drawHarborBack(ctx);
      for (const o of S.L.obs) if (o.lo > 0 && onScreen(o, cam)) drawPillars(ctx, o);
      drawSand(ctx, cam);
      for (const o of S.L.obs) if (o.hi > 0 && onScreen(o, cam)) drawReef(ctx, o);
      ctx.restore();
      drawWater(ctx, cam);
      ctx.save(); ctx.translate(-cam, 0);
      for (const o of S.L.obs) if (o.lo > 0 && onScreen(o, cam)) drawDeck(ctx, o);
      drawHarborFront(ctx);
      drawBoat(ctx);
      S.parts.draw(ctx);
      ctx.restore();
      drawRockets(ctx, cam);
      S.texts.draw(ctx);
      ctx.restore();
      drawHud(ctx);
    },
  };

  const onScreen = (o, cam) => o.x1 + 120 > cam && o.x0 - 120 < cam + W;
  function wave(wx, t) {
    const A = S.L.A;
    return A * (0.62 * Math.sin(wx * 0.0105 + t * 1.9) + 0.38 * Math.sin(wx * 0.024 - t * 2.8));
  }
  const surfAt = (wx) => S.tide + wave(wx, S.t);
  function boatPose() {
    S.by = surfAt(S.bx);
    const slope = (surfAt(S.bx + 30) - surfAt(S.bx - 30)) / 60;
    S.tilt = Math.atan(slope) * 0.8;
  }

  function startLevel(n, retry) {
    if (retry) S.L = clone(S.L0);
    else { S.level = n; S.L0 = genLevel(n); S.L = clone(S.L0); }
    S.phase = 'play'; S.phaseT = 0; S.bx = 0; S.v = 0; S.wreck = null; S.streak = 0; S.nearLv = 0;
    S.rockets = []; S.lit = 0; S.litT = 0; S.fwT = 0; S.fwN = 0;
    boatPose();
    S.texts.list = [];
    S.texts.add(retry ? 'TRY AGAIN' : `LEVEL ${n}`, 540, 800, { size: 104, color: retry ? '#FFD23F' : '#fff', life: 1.1, vy: -20 });
    sfx('whoosh', 0, 0.6);
    S.bot = { ob: undefined, delay: 0, err: 0, idle: 0 };
  }

  function collide() {
    const bottom = S.by + DRAFT, top = S.by - MAST;
    for (const o of S.L.obs) {
      if (o.passed) continue;
      if (S.bx - HALF > o.x1) {
        o.passed = true; S.streak++;
        sfx('pop', Math.min(S.streak, 12), 0.5);
        if (o.tight) {
          S.texts.add('TIGHT!', BOAT_SX + 60, S.by - 220, { size: 70, color: '#7CF2FF', life: 0.9, vy: -60 });
          game.moments.push({ frame: S.f, kind: 'tight', level: S.level, score: S.level * 3 });
        }
        continue;
      }
      if (S.bx + HALF < o.x0) continue;
      let pen = -999, how = '';
      if (o.hi > 0) { const p = bottom - o.reefTop; if (p > pen) { pen = p; how = 'reef'; } }
      if (o.lo > 0) { const p = o.archBot - top; if (p > pen) { pen = p; how = 'arch'; } }
      if (pen > 12) { wreck(how); return; }
      if (pen > -18 && !o.near) {
        o.near = true; S.nears++; S.nearLv++;
        S.slow = 0.35; S.flash = 0.25; S.shake.add(6);
        sfx('chime', 6 + S.nearLv, 0.8);
        if (how === 'reef') {
          sfx('grain', 8, 0.9); sfx('snap', 0, 0.3);
          for (let i = 0; i < 18; i++) S.parts.add({ x: S.bx + R.range(-40, 40), y: o.reefTop, vx: R.range(-260, 120), vy: R.range(-420, -120), life: 0.5, size: 5, color: R.pick(['#FFD23F', '#ffb347', '#fff']), g: 900 });
        } else { S.squish = 1; sfx('bounce', 2, 0.6); }
        S.texts.add(how === 'reef' ? 'SCRAPE!' : 'SQUEEZE!', BOAT_SX + 40, S.by - 230, { size: 76, color: '#FFD23F', life: 1.0, vy: -70 });
        game.moments.push({ frame: S.f, kind: how === 'reef' ? 'scrape' : 'squeeze', level: S.level, pen: Math.round(pen), score: S.level * 4 });
      }
    }
  }
  function wreck(how) {
    S.phase = 'wreck'; S.phaseT = 0; S.wrecks++;
    S.wreck = how === 'reef'
      ? { how, t: 0, dy: 0, vy: -720, rot: 0, vr: 9, splashed: false }
      : { how, t: 0, dy: 0, vy: 160, rot: 0, vr: -6, splashed: false };
    S.v = S.v * 0.35; S.hitstop = 5; S.slow = 0.6; S.shake.add(30); S.flash = 0.5;
    sfx('hit', 0, 0.9); sfx('snap', 0, 0.7); sfx('boom', 1, 0.4);
    for (let i = 0; i < 26; i++) S.parts.add({ x: S.bx + R.range(-50, 50), y: S.by - R.range(0, 90), vx: R.range(-380, 380), vy: R.range(-700, -150), life: R.range(0.7, 1.3), size: R.range(5, 11), color: R.pick(['#fff', '#f3efe2', '#dfe8ff']), add: false, g: 1300, drag: 0.97, shrink: false });
    splash(S.bx, S.by, 22);
    S.texts.add(how === 'reef' ? 'CRUNCH!' : 'BONK!', BOAT_SX + 30, S.by - 250, { size: 110, color: '#FF5A6E', life: 1.2, vy: -50 });
    game.moments.push({ frame: S.f, kind: 'wreck', how, level: S.level, score: 5 });
  }
  function splash(x, y, n) {
    for (let i = 0; i < n; i++) S.parts.add({ x: x + R.range(-60, 60), y, vx: R.range(-300, 300), vy: R.range(-760, -240), life: R.range(0.5, 0.9), size: R.range(6, 13), color: R.pick(['#bdf3ff', '#7fe0f0', '#ffffff']), add: false, g: 1700, drag: 0.98 });
  }

  // ---------- harbor celebration ----------
  function harbor() {
    S.phase = 'clear'; S.phaseT = 0; S.harbors++; S.flash = 0.4; S.v = 0;
    sfx('win', 0, 0.9);
    S.texts.add('HARBOR!', 540, 780, { size: 120, color: '#FFD23F', life: 2.2, vy: -20 });
    if (S.nearLv > 0) S.texts.add(`${S.nearLv} CLOSE CALL${S.nearLv > 1 ? 'S' : ''}`, 540, 900, { size: 56, color: '#fff', life: 2.0, vy: -20 });
    S.fwN = 3 + S.level;
    game.moments.push({ frame: S.f, kind: 'harbor', level: S.level, near: S.nearLv, score: S.level * 10 + S.nearLv * 3 });
  }
  const PIER0 = 70, PIER1 = 760, DECK = 860;
  function updateHarbor(dt) {
    S.litT -= dt;
    if (S.lit < 5 && S.litT <= 0) {
      S.lit++; S.litT = 0.22; sfx('lantern', S.lit, 0.55);
      const lx = S.L.harborX + PIER0 + 70 + (S.lit - 1) * 140;
      S.parts.burst(R, lx, DECK - 150, 12, { speed: 260, color: ['#FFD23F', '#ffb347'], life: 0.6, size: 6 });
    }
    if (S.phaseT > 0.5 && S.phaseT < 2.8 && S.f % 14 === 0) {
      S.lanterns.push({ x: R.range(80, 900), y: 1000 + R.range(0, 80), vy: -R.range(90, 150), ph: R() * TAU, age: 0, s: R.range(0.7, 1.2) });
    }
    S.fwT -= dt;
    if (S.fwN > 0 && S.fwT <= 0 && S.phaseT > 0.3) {
      S.fwN--; S.fwT = R.range(0.22, 0.42);
      S.rockets.push({ x: R.range(120, 880), y: 1000, vy: -R.range(1150, 1450), ty: R.range(300, 640), c: R.pick(['#FF5A6E', '#FFD23F', '#7CF2FF', '#B48CFF', '#7CF29A']) });
      sfx('whoosh', 0, 0.25);
    }
    for (const r of S.rockets) {
      if (r.done) continue;
      r.y += r.vy * dt; r.vy *= Math.pow(0.4, dt);
      if (S.f % 2 === 0) S.parts.add({ x: r.x + S.bx - BOAT_SX, y: r.y, vx: 0, vy: 60, life: 0.4, size: 4, color: '#ffd9a0' });
      if (r.y <= r.ty) {
        r.done = true; sfx('boom', 3, 0.35); sfx('pop', 8, 0.5);
        const wx = r.x + S.bx - BOAT_SX;
        S.parts.burst(R, wx, r.y, 46, { speed: 620, color: [r.c, '#fff'], life: 1.1, size: 7, drag: 0.94, g: 160 });
        S.flash = Math.max(S.flash, 0.15);
      }
    }
  }

  // ---------- bot: drags the moon like a human, good but not perfect ----------
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (!b) return;
    let tgt;
    if (S.phase === 'play') {
      const ob = S.L.obs.find((o) => !(S.bx - HALF > o.x1));
      if (ob !== b.ob) {
        b.ob = ob;
        b.delay = R.range(0.03, 0.08 + 0.03 * S.level);
        b.err = (R() * 2 - 1) * (14 + 8 * S.level);
        if (S.level >= 2 && R() < 0.05 + 0.015 * S.level) b.err += (R() < 0.5 ? -1 : 1) * 70; // a lapse
      }
      if (b.delay > 0) { b.delay -= dt; tgt = null; }
      else if (!ob) tgt = 1110;
      else if (ob.lo > 0 && ob.hi > 0) tgt = (ob.lo + ob.hi) / 2 + b.err * 0.5;
      else if (ob.hi > 0) tgt = ob.hi - 48 + b.err;
      else tgt = ob.lo + 48 + b.err;
    } else if (S.phase === 'clear' || S.phase === 'done') tgt = 1110;
    else tgt = null;
    if (tgt == null) { if (S.phase !== 'play') { c.visible = false; c.down = false; if (S.drag) game.pointer('up', c.x, c.y); } return; }
    tgt = clamp(tgt, THI + 5, TLO - 5);
    const my = moonFromTide(tgt);
    c.visible = S.phase === 'play'; c.x = MOON_X;
    if (Math.abs(my - S.moonY) > 4) {
      if (!S.drag) { c.y = S.moonY; game.pointer('down', MOON_X, S.moonY); }
      c.down = true; b.idle = 0;
      const step = clamp(my - S.moonY, -1500 * dt, 1500 * dt);
      const ny = S.moonY + step * Math.min(1, 0.35 + Math.abs(my - S.moonY) / 120);
      game.pointer('move', MOON_X, ny); c.y = S.moonY;
    } else {
      b.idle += dt; c.y = S.moonY;
      if (b.idle > 0.25 && S.drag) { game.pointer('up', MOON_X, S.moonY); c.down = false; }
    }
  }

  // ---------- drawing ----------
  function drawMoon(ctx) {
    const y = S.moonY;
    // track
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 6; ctx.setLineDash([4, 18]); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(MOON_X, MOON_HI); ctx.lineTo(MOON_X, MOON_LO); ctx.stroke(); ctx.setLineDash([]);
    drawText(ctx, 'HIGH', MOON_X, MOON_HI - 92, 28, 'rgba(255,255,255,0.55)', 'rgba(0,0,0,0.4)');
    drawText(ctx, 'LOW', MOON_X, MOON_LO + 92, 28, 'rgba(255,255,255,0.55)', 'rgba(0,0,0,0.4)');
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(MOON_X, y, 40, MOON_X, y, 260);
    g.addColorStop(0, 'rgba(255,245,200,0.45)'); g.addColorStop(1, 'rgba(255,245,200,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(MOON_X, y, 260, 0, TAU); ctx.fill();
    // pull beam to the water
    const k = Math.min(1, Math.abs(S.tideV) / 300);
    if (k > 0.05) {
      const bg = ctx.createLinearGradient(0, y, 0, S.tide);
      bg.addColorStop(0, `rgba(255,240,190,${0.22 * k})`); bg.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(MOON_X - 50, y); ctx.lineTo(MOON_X + 50, y); ctx.lineTo(MOON_X + 160, S.tide); ctx.lineTo(MOON_X - 160, S.tide); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    const press = S.drag ? 1.08 : 1;
    ctx.translate(MOON_X, y); ctx.scale(press, press);
    const mg = ctx.createRadialGradient(-18, -20, 10, 0, 0, 66);
    mg.addColorStop(0, '#fffbe8'); mg.addColorStop(0.8, '#f2e2b0'); mg.addColorStop(1, '#d8c48c');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(0, 0, 64, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(170,150,100,0.35)';
    for (const [cx, cy, r] of [[-22, 14, 14], [18, -18, 10], [22, 22, 8], [-8, -30, 6], [34, 2, 5]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill(); }
    // sleepy face
    ctx.strokeStyle = 'rgba(90,70,40,0.7)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-16, 0, 7, 0.2, Math.PI - 0.2); ctx.stroke();
    ctx.beginPath(); ctx.arc(14, 0, 7, 0.2, Math.PI - 0.2); ctx.stroke();
    ctx.beginPath(); ctx.arc(-1, 16, 8, 0.3, Math.PI - 0.3); ctx.stroke();
    // arrows
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, s * 100); ctx.lineTo(-16, s * 80); ctx.lineTo(16, s * 80); ctx.fill(); }
    ctx.restore();
  }
  function drawIslands(ctx, cam) {
    const base = S.tide + 6;
    ctx.fillStyle = '#5a3a72';
    ctx.beginPath(); ctx.moveTo(0, base + 40);
    for (let x = 0; x <= W; x += 20) {
      const wx = x + cam * 0.18;
      const h = Math.max(0, 60 * Math.sin(wx * 0.004) + 45 * Math.sin(wx * 0.011 + 1.3) + 25);
      ctx.lineTo(x, base - h);
    }
    ctx.lineTo(W, base + 40); ctx.fill();
    ctx.fillStyle = '#3c2a5c';
    ctx.beginPath(); ctx.moveTo(0, base + 40);
    for (let x = 0; x <= W; x += 20) {
      const wx = x + cam * 0.35;
      const h = Math.max(0, 50 * Math.sin(wx * 0.006 + 2) + 30 * Math.sin(wx * 0.017) - 10);
      ctx.lineTo(x, base - h);
    }
    ctx.lineTo(W, base + 40); ctx.fill();
  }
  function drawSand(ctx, cam) {
    ctx.fillStyle = '#d8b47a';
    ctx.beginPath(); ctx.moveTo(cam - 20, H);
    for (let x = -20; x <= W + 20; x += 30) { const wx = cam + x; ctx.lineTo(wx, BED + 14 * Math.sin(wx * 0.008) + 8 * Math.sin(wx * 0.031)); }
    ctx.lineTo(cam + W + 20, H); ctx.fill();
    // seaweed
    ctx.strokeStyle = '#2f8f6a'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    const s0 = Math.floor(cam / 170) * 170;
    for (let wx = s0; wx < cam + W + 170; wx += 170) {
      const hsh = Math.sin(wx * 12.9898) * 43758.5453, fr = hsh - Math.floor(hsh);
      if (fr < 0.45) continue;
      const x0 = wx + fr * 90, h = 70 + fr * 90;
      ctx.beginPath(); ctx.moveTo(x0, BED + 20);
      ctx.quadraticCurveTo(x0 + Math.sin(S.t * 2 + wx) * 30, BED - h * 0.5, x0 + Math.sin(S.t * 2.4 + wx) * 22, BED - h); ctx.stroke();
    }
  }
  function drawDeep(ctx, cam) {
    const g = ctx.createLinearGradient(0, S.tide - 30, 0, H);
    g.addColorStop(0, '#2a9fbf'); g.addColorStop(0.35, '#16648f'); g.addColorStop(1, '#0c2f5c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(-80, H + 80);
    for (let x = -80; x <= W + 80; x += 18) ctx.lineTo(x, S.tide - 12 + wave(cam + x + 400, S.t * 0.8) * 0.8);
    ctx.lineTo(W + 80, H + 80); ctx.fill();
  }
  function drawWater(ctx, cam) {
    const g = ctx.createLinearGradient(0, S.tide - 20, 0, H);
    g.addColorStop(0, 'rgba(90,215,230,0.55)'); g.addColorStop(0.25, 'rgba(40,140,190,0.28)'); g.addColorStop(1, 'rgba(10,40,90,0.3)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(-80, H + 80);
    for (let x = -80; x <= W + 80; x += 12) ctx.lineTo(x, surfAt(cam + x));
    ctx.lineTo(W + 80, H + 80); ctx.fill();
    // light rays + moon reflection
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const x = ((i * 260 - cam * 0.3) % 1300 + 1300) % 1300 - 110;
      ctx.fillStyle = 'rgba(160,230,255,0.05)';
      ctx.beginPath(); ctx.moveTo(x, S.tide + 10); ctx.lineTo(x + 70, S.tide + 10); ctx.lineTo(x - 80, BED); ctx.lineTo(x - 220, BED); ctx.fill();
    }
    for (let i = 0; i < 9; i++) {
      const yy = S.tide + 14 + i * 17, ww = (120 - i * 9) * (0.7 + 0.3 * Math.sin(S.t * 3 + i * 1.7));
      ctx.fillStyle = `rgba(255,240,190,${0.32 - i * 0.03})`;
      ctx.fillRect(MOON_X - ww / 2 + Math.sin(S.t * 2 + i) * 10, yy + wave(cam + MOON_X, S.t), ww, 5);
    }
    ctx.restore();
    // foam line
    ctx.strokeStyle = 'rgba(230,252,255,0.85)'; ctx.lineWidth = 5;
    ctx.beginPath();
    for (let x = -80; x <= W + 80; x += 12) { const y = surfAt(cam + x); x > -80 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
  }
  function drawReef(ctx, o) {
    const top = o.reefTop, x0 = o.x0, x1 = o.x1, w = x1 - x0;
    const rr = makeRng(Math.floor(o.seed));
    ctx.fillStyle = '#7a5a86';
    ctx.beginPath(); ctx.moveTo(x0 - 70, BED + 40);
    ctx.lineTo(x0 - 30, top + (BED - top) * 0.45);
    ctx.lineTo(x0 - 4, top + 26);
    const n = 5;
    for (let i = 0; i <= n; i++) ctx.lineTo(x0 + (w * i) / n, top + (i % 2 ? rr.range(4, 14) : 0));
    ctx.lineTo(x1 + 8, top + 30);
    ctx.lineTo(x1 + 36, top + (BED - top) * 0.5);
    ctx.lineTo(x1 + 70, BED + 40); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8f6c9c';
    ctx.beginPath(); ctx.moveTo(x0 + 10, top + 24); ctx.lineTo(x0 + w * 0.5, top + 14); ctx.lineTo(x0 + w * 0.35, BED); ctx.lineTo(x0 - 30, BED); ctx.fill();
    const cols = ['#ff6f91', '#ffb347', '#ff8fd0', '#ffe066'];
    for (let i = 0; i < 6; i++) {
      const cx = x0 + 10 + rr() * (w - 20), cy = top + 6 + rr() * 10;
      ctx.fillStyle = cols[i % 4];
      ctx.beginPath(); ctx.arc(cx, cy, rr.range(8, 15), 0, TAU); ctx.fill();
    }
    // danger stripe when the water is too low
    const bottom = S.tide + DRAFT + S.L.A;
    if (!o.passed && bottom > top - 30 && o.x0 > S.bx) {
      ctx.strokeStyle = `rgba(255,90,110,${0.5 + 0.4 * Math.sin(S.t * 14)})`; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x0, top - 6); ctx.lineTo(x1, top - 6); ctx.stroke();
    }
  }
  function drawPillars(ctx, o) {
    ctx.fillStyle = '#5c4f80';
    for (const px of [o.x0 - 40, o.x1 + 4]) {
      ctx.fillRect(px, o.archBot - 80, 36, BED - o.archBot + 100);
      ctx.fillStyle = '#51467a';
    }
  }
  function drawDeck(ctx, o) {
    const y = o.archBot, x0 = o.x0 - 50, x1 = o.x1 + 50;
    ctx.fillStyle = '#9b8fb4'; ctx.fillRect(x0, y - 74, x1 - x0, 74);
    ctx.fillStyle = '#b9add0'; ctx.fillRect(x0, y - 74, x1 - x0, 12);
    ctx.strokeStyle = 'rgba(60,45,90,0.45)'; ctx.lineWidth = 3;
    for (let r = 0; r < 3; r++) {
      const yy = y - 62 + r * 20; ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x1, yy); ctx.stroke();
      for (let bx = x0 + (r % 2) * 30; bx < x1; bx += 60) { ctx.beginPath(); ctx.moveTo(bx, yy); ctx.lineTo(bx, yy + 20); ctx.stroke(); }
    }
    ctx.fillStyle = '#6f628e'; ctx.fillRect(x0, y - 8, x1 - x0, 8);
    // railing + lamp
    ctx.fillStyle = '#5a4d78';
    ctx.fillRect(x0, y - 120, x1 - x0, 8);
    for (let px = x0 + 10; px < x1; px += 40) ctx.fillRect(px, y - 118, 6, 46);
    const lx = (x0 + x1) / 2;
    ctx.fillRect(lx - 4, y - 190, 8, 120);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(lx, y - 196, 4, lx, y - 196, 70);
    g.addColorStop(0, 'rgba(255,210,120,0.9)'); g.addColorStop(1, 'rgba(255,210,120,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, y - 196, 70, 0, TAU); ctx.fill(); ctx.restore();
    // moss
    ctx.strokeStyle = '#4f9a6a'; ctx.lineWidth = 5;
    for (let mx = x0 + 30; mx < x1 - 20; mx += 55) { ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(mx + Math.sin(S.t * 2 + mx) * 4, y + 14 + (mx % 3) * 6); ctx.stroke(); }
    const top = S.tide - MAST - S.L.A;
    if (!o.passed && top < y + 30 && o.x0 > S.bx) {
      ctx.strokeStyle = `rgba(255,90,110,${0.5 + 0.4 * Math.sin(S.t * 14)})`; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(o.x0, y + 6); ctx.lineTo(o.x1, y + 6); ctx.stroke();
    }
  }
  function drawHarborBack(ctx) {
    const hx = S.L.harborX;
    if (hx - S.bx > 1500) return;
    // land and houses
    ctx.fillStyle = '#3a2b4f'; ctx.fillRect(hx + PIER1, DECK - 10, 1200, H);
    const houses = [[PIER1 + 40, 170, 150, '#e07a5f'], [PIER1 + 220, 210, 130, '#81b29a'], [PIER1 + 380, 150, 170, '#f2cc8f']];
    for (const [ox, hh, ww, col] of houses) {
      const x = hx + ox, y = DECK - 10 - hh;
      ctx.fillStyle = col; ctx.fillRect(x, y, ww, hh);
      ctx.fillStyle = '#5b2a3c'; ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.lineTo(x + ww / 2, y - 70); ctx.lineTo(x + ww + 14, y); ctx.fill();
      const on = S.phase === 'clear' || S.phase === 'done';
      ctx.fillStyle = on ? '#ffe9a0' : '#2b2140';
      ctx.fillRect(x + ww * 0.2, y + 40, 32, 36); ctx.fillRect(x + ww * 0.6, y + 40, 32, 36);
    }
  }
  function drawHarborFront(ctx) {
    const hx = S.L.harborX;
    if (hx - S.bx > 1500) return;
    ctx.fillStyle = '#6b4a32';
    for (let px = hx + PIER0 + 20; px < hx + PIER1; px += 130) ctx.fillRect(px, DECK, 22, BED - DECK + 30);
    ctx.fillStyle = '#9a6b45'; ctx.fillRect(hx + PIER0, DECK - 24, PIER1 - PIER0, 30);
    ctx.fillStyle = '#b88356'; ctx.fillRect(hx + PIER0, DECK - 24, PIER1 - PIER0, 7);
    for (let i = 0; i < 5; i++) {
      const lx = hx + PIER0 + 70 + i * 140, ly = DECK - 150;
      ctx.fillStyle = '#4a3326'; ctx.fillRect(lx - 4, ly, 8, 126);
      const on = i < S.lit;
      if (on) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(lx, ly, 4, lx, ly, 110);
        g.addColorStop(0, 'rgba(255,180,80,0.9)'); g.addColorStop(1, 'rgba(255,150,60,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, 110, 0, TAU); ctx.fill(); ctx.restore();
      }
      ctx.fillStyle = on ? '#ffcf6b' : '#7a5a6a';
      ctx.beginPath(); ctx.ellipse(lx, ly, 20, 26, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4a3326'; ctx.fillRect(lx - 12, ly - 30, 24, 6); ctx.fillRect(lx - 12, ly + 24, 24, 6);
    }
    // finish flag
    const fx = hx + PIER0 + 4;
    ctx.fillStyle = '#eee'; ctx.fillRect(fx, DECK - 210, 6, 190);
    ctx.fillStyle = '#FFD23F'; ctx.beginPath(); ctx.moveTo(fx + 6, DECK - 210); ctx.lineTo(fx + 80 + Math.sin(S.t * 6) * 6, DECK - 186); ctx.lineTo(fx + 6, DECK - 160); ctx.fill();
  }
  function drawBoat(ctx) {
    let x = S.bx, y = S.by, rot = S.tilt, sy = 1 - S.squish * 0.3;
    const w = S.wreck;
    if (w) { y += w.dy; rot += w.rot; if (w.how === 'arch') sy = Math.max(0.45, 1 - w.t * 3); }
    if (S.phase === 'fail' && w) { y += S.phaseT * 30; }
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, sy);
    // shadow fold
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#fffdf6'; ctx.strokeStyle = '#2a2a40'; ctx.lineWidth = 4;
    // sail
    ctx.beginPath(); ctx.moveTo(-34, -10); ctx.lineTo(0, -MAST); ctx.lineTo(34, -10); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e6e1d4';
    ctx.beginPath(); ctx.moveTo(0, -MAST); ctx.lineTo(34, -10); ctx.lineTo(0, -10); ctx.closePath(); ctx.fill(); ctx.stroke();
    // hull
    ctx.fillStyle = '#fffdf6';
    ctx.beginPath(); ctx.moveTo(-HALF - 8, -18); ctx.lineTo(HALF + 8, -18); ctx.lineTo(HALF - 18, DRAFT); ctx.lineTo(-HALF + 18, DRAFT); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(42,42,64,0.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-HALF + 6, -6); ctx.lineTo(0, DRAFT - 4); ctx.lineTo(HALF - 6, -6); ctx.stroke();
    if (!w) { // tiny face
      ctx.fillStyle = '#2a2a40';
      ctx.beginPath(); ctx.arc(-14, 0, 3.5, 0, TAU); ctx.arc(10, 0, 3.5, 0, TAU); ctx.fill();
    } else {
      ctx.strokeStyle = '#2a2a40'; ctx.lineWidth = 3;
      for (const ex of [-14, 10]) { ctx.beginPath(); ctx.moveTo(ex - 5, -5); ctx.lineTo(ex + 5, 5); ctx.moveTo(ex + 5, -5); ctx.lineTo(ex - 5, 5); ctx.stroke(); }
    }
    ctx.restore();
  }
  function drawSkyLanterns(ctx) {
    ctx.save();
    for (const lt of S.lanterns) {
      const a = Math.min(1, lt.age * 2);
      ctx.globalAlpha = a; ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(lt.x, lt.y, 2, lt.x, lt.y, 50 * lt.s);
      g.addColorStop(0, 'rgba(255,170,80,0.7)'); g.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lt.x, lt.y, 50 * lt.s, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ffb35c'; ctx.beginPath(); ctx.roundRect(lt.x - 12 * lt.s, lt.y - 16 * lt.s, 24 * lt.s, 30 * lt.s, 6); ctx.fill();
      ctx.fillStyle = '#fff1b8'; ctx.fillRect(lt.x - 5 * lt.s, lt.y + 6 * lt.s, 10 * lt.s, 6 * lt.s);
    }
    ctx.restore();
  }
  function drawRockets(ctx, cam) {
    ctx.fillStyle = '#fff';
    for (const r of S.rockets) if (!r.done) { ctx.beginPath(); ctx.arc(r.x, r.y, 6, 0, TAU); ctx.fill(); }
  }
  function drawHud(ctx) {
    drawText(ctx, `LEVEL ${S.level}`, 70, 250, 56, '#fff', '#000', 'left');
    const k = clamp(S.bx / S.L.harborX, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.roundRect(330, 236, 420, 24, 12); ctx.fill();
    ctx.fillStyle = '#7CF2FF'; ctx.beginPath(); ctx.roundRect(330, 236, Math.max(24, 420 * k), 24, 12); ctx.fill();
    for (const o of S.L.obs) {
      const ox = 330 + 420 * clamp(o.x0 / S.L.harborX, 0, 1);
      ctx.fillStyle = o.lo > 0 && o.hi > 0 ? '#FFD23F' : o.hi > 0 ? '#ff6f91' : '#c9bfff';
      ctx.fillRect(ox - 3, 230, 6, 36);
    }
    ctx.fillStyle = '#FFD23F'; ctx.beginPath(); ctx.arc(770, 248, 14, 0, TAU); ctx.fill();
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
    if (S.phase === 'fail') {
      ctx.fillStyle = `rgba(8,6,30,${Math.min(0.6, S.phaseT * 1.2)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'SHIPWRECKED!', 540, 800, 100, '#FF5A6E');
      drawText(ctx, `LEVEL ${S.level}  ·  TAP TO RETRY`, 540, 910, 44, '#fff');
    } else if (S.phase === 'done') {
      ctx.fillStyle = `rgba(8,6,30,${Math.min(0.55, S.phaseT)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'ALL HARBORS', 540, 760, 110, '#FFD23F');
      drawText(ctx, 'REACHED!', 540, 880, 110, '#fff');
      drawText(ctx, `${S.nears} CLOSE CALLS  ·  ${S.wrecks} WRECKS`, 540, 1000, 44, '#cfd6ff');
    }
  }

  Juice.runGame(game);
})();
