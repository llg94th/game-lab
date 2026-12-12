// One-Line Defense — original prototype. One line per wave. Monsters that bounce off it
// become live bombs and set off chain reactions in the horde.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx, clamp } = Juice;
  const BASE_Y = 1640, MAX_LEN = 720, BLAST = 150;
  const MCOL = ['#7CF29A', '#B48CFF', '#62D6FF', '#FF8FD1'];
  let R, S, bg;

  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(42);
    const gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#120b2e'); gr.addColorStop(0.6, '#0b1230'); gr.addColorStop(1, '#1a0a22');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(120,140,255,0.07)'; x.lineWidth = 2;
    for (let i = 0; i <= W; i += 90) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    for (let j = 0; j <= H; j += 90) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
    for (let i = 0; i < 140; i++) { x.fillStyle = `rgba(255,255,255,${r.range(0.1, 0.6)})`; x.fillRect(r() * W, r() * H * 0.8, 2, 2); }
    return c;
  }

  const game = {
    music: 'arcade', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); game.moments = [];
      S = {
        t: 0, f: 0, wave: 0, hp: 5, mons: [], line: null, lineAvail: true, drag: null, combo: 0, comboT: 0, best: 0, score: 0, kills: 0,
        parts: new Particles(), texts: new Texts(), shake: new Shake(), flash: 0, red: 0, hitstop: 0, slow: 0,
        over: false, overT: 0, waveT: 0, toSpawn: [], clearT: -1, bot: { phase: 0 }, lineFlash: 0,
      };
      game.cursor = { x: 540, y: 1500, visible: false, down: false };
      startWave();
    },
    pointer(type, x, y) {
      if (S.over) { if (type === 'down' && S.overT > 1) game.init((R() * 1e9) | 0); return; }
      if (type === 'down' && S.lineAvail) { S.drag = { x0: x, y0: y, x1: x, y1: y }; sfx('click'); }
      else if (type === 'move' && S.drag) {
        let dx = x - S.drag.x0, dy = y - S.drag.y0; const L = Math.hypot(dx, dy);
        if (L > MAX_LEN) { dx *= MAX_LEN / L; dy *= MAX_LEN / L; }
        S.drag.x1 = S.drag.x0 + dx; S.drag.y1 = S.drag.y0 + dy;
      } else if (type === 'up' && S.drag) {
        const d = S.drag; S.drag = null;
        if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) > 80) {
          S.line = { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1, age: 0 }; S.lineAvail = false; S.lineFlash = 1;
          sfx('draw'); S.shake.add(4);
          const n = 24; for (let i = 0; i <= n; i++) { const k = i / n; S.parts.burst(R, d.x0 + (d.x1 - d.x0) * k, d.y0 + (d.y1 - d.y0) * k, 2, { speed: 220, color: ['#9ff', '#fff'], life: 0.4, size: 5 }); }
        }
      }
    },
    state() { return { wave: S.wave, hp: S.hp, combo: S.combo, best: S.best, score: S.score, mons: S.mons.length, over: S.over }; },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.35; }
      S.t += dt; S.waveT += dt;
      if (game.bot) bot(dt);
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 3); S.red = Math.max(0, S.red - dt * 2); S.lineFlash = Math.max(0, S.lineFlash - dt * 2);
      if (S.over) { S.overT += dt; if (game.bot && S.overT > 3) game.init((R() * 1e9) | 0); return; }
      // spawning
      while (S.toSpawn.length && S.toSpawn[0].at <= S.waveT) spawnGroup(S.toSpawn.shift());
      if (S.line) S.line.age += dt;
      S.comboT -= dt;
      if (S.comboT <= 0 && S.combo > 0) {
        if (S.combo >= 6) S.texts.add(`${S.combo}x CHAIN`, 540, 760, { size: 70, color: '#FFD23F', life: 1.1 });
        S.combo = 0;
      }
      const M = S.mons;
      for (const m of M) {
        m.age += dt;
        if (!m.live) {
          m.wob += dt * 3;
          const tvx = Math.sin(m.wob) * 40, tvy = m.speed;
          m.vx += (tvx - m.vx) * Math.min(1, dt * 3); m.vy += (tvy - m.vy) * Math.min(1, dt * 2);
        } else {
          m.fuse -= dt;
          if (R() < 0.6) S.parts.add({ x: m.x, y: m.y, vx: -m.vx * 0.1, vy: -m.vy * 0.1, life: 0.3, size: m.r * 0.5, color: '#ff9a3c' });
        }
        m.x += m.vx * dt; m.y += m.vy * dt;
        if (m.x < m.r) { m.x = m.r; m.vx = Math.abs(m.vx); if (m.live) sfx('bounce', 2, 0.5); }
        if (m.x > W - m.r) { m.x = W - m.r; m.vx = -Math.abs(m.vx); if (m.live) sfx('bounce', 2, 0.5); }
        if (m.live && m.y < m.r + 150) { m.y = m.r + 150; m.vy = Math.abs(m.vy); }
        if (S.line) collideLine(m, S.line);
        m.squash += (1 - m.squash) * Math.min(1, dt * 10);
      }
      // separation for marching monsters
      for (let i = 0; i < M.length; i++) for (let j = i + 1; j < M.length; j++) {
        const a = M[i], b = M[j]; if (a.dead || b.dead) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 === 0) continue;
        if (a.live !== b.live && a.age > 0.15 && b.age > 0.15) { explode(a.live ? a : b); continue; }
        if (!a.live && !b.live) { const d = Math.sqrt(d2), p = (rr - d) / d * 0.5; a.x -= dx * p; a.y -= dy * p; b.x += dx * p; b.y += dy * p; }
      }
      for (const m of M) if (!m.dead && m.live && m.fuse <= 0) explode(m);
      for (const m of M) {
        if (m.dead) continue;
        if (m.y > BASE_Y - m.r * 0.5) {
          m.dead = true; S.hp--; S.shake.add(18); S.red = 1; sfx('hit');
          S.parts.burst(R, m.x, BASE_Y, 30, { speed: 600, color: ['#ff3b5c', '#ffb0b0', '#fff'], life: 0.7, size: 9, g: 600 });
          S.texts.add('-1', m.x, BASE_Y - 80, { size: 60, color: '#ff3b5c' });
          if (S.hp <= 0) {
            S.over = true; S.overT = 0; sfx('lose'); S.shake.add(30);
            game.moments.push({ frame: S.f, kind: 'over', wave: S.wave });
          }
        }
      }
      S.mons = M.filter((m) => !m.dead);
      if (!S.toSpawn.length && !S.mons.length && S.clearT < 0 && !S.over) {
        S.clearT = 1.6; sfx('win'); S.texts.add(`WAVE ${S.wave} CLEAR`, 540, 900, { size: 84, color: '#7CF29A', life: 1.5, vy: -30 });
        game.moments.push({ frame: S.f, kind: 'clear', wave: S.wave });
      }
      if (S.clearT >= 0) { S.clearT -= dt; if (S.clearT < 0) startWave(); }
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.save(); ctx.translate(sx, sy);
      drawBase(ctx);
      if (S.line) drawLine(ctx, S.line, 1);
      if (S.drag) drawLine(ctx, S.drag, 0.55, true);
      for (const m of S.mons) drawMon(ctx, m);
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      // HUD
      drawText(ctx, `WAVE ${S.wave}`, 70, 250, 52, '#fff', '#000', 'left');
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i < S.hp ? '#ff3b5c' : 'rgba(255,255,255,0.15)';
        ctx.beginPath(); ctx.arc(80 + i * 56, 318, 20, 0, Math.PI * 2); ctx.fill();
      }
      const lineTxt = S.lineAvail ? 'DRAW YOUR LINE' : 'LINE USED';
      drawText(ctx, lineTxt, 900, 250, 36, S.lineAvail ? '#9ff' : 'rgba(255,255,255,0.45)', '#000', 'right');
      if (S.combo >= 2) {
        const s = 70 + Math.min(S.combo, 30) * 3;
        drawText(ctx, `x${S.combo}`, 540, 430, s, S.combo >= 10 ? '#FFD23F' : '#fff');
      }
      if (S.flash > 0) { ctx.fillStyle = `rgba(255,240,200,${S.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
      if (S.red > 0) { const g = ctx.createRadialGradient(540, 960, 500, 540, 960, 1200); g.addColorStop(0, 'rgba(255,0,40,0)'); g.addColorStop(1, `rgba(255,0,40,${S.red * 0.5})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
      if (S.over) {
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.6, S.overT)})`; ctx.fillRect(0, 0, W, H);
        drawText(ctx, 'BASE LOST', 540, 860, 110, '#ff3b5c');
        drawText(ctx, `WAVE ${S.wave}  ·  BEST CHAIN ${S.best}`, 540, 980, 44, '#fff');
      }
    },
  };

  function startWave() {
    S.wave++; S.waveT = 0; S.lineAvail = true; S.clearT = -1;
    if (S.line) S.line.fade = true;
    S.line = null;
    const groups = 4 + S.wave * 2, per = 5 + S.wave;
    S.toSpawn = [];
    for (let g = 0; g < groups; g++) S.toSpawn.push({ at: 0.4 + g * Math.max(0.55, 1.3 - S.wave * 0.15), n: per + R.int(0, 3), x: g % 3 === 2 ? R.pick([150, W - 150]) : R.range(200, W - 200) });
    S.texts.add(`WAVE ${S.wave}`, 540, 760, { size: 110, color: '#fff', life: 1.2, vy: -20 });
    S.bot.phase = 0;
  }
  function spawnGroup(g) {
    for (let i = 0; i < g.n; i++) {
      const a = (i / g.n) * Math.PI * 2, rad = 30 + 22 * Math.sqrt(i);
      S.mons.push({
        x: clamp(g.x + Math.cos(a) * rad, 40, W - 40), y: 60 + Math.sin(a) * rad * 0.6 - 120, vx: 0, vy: 0,
        r: R.range(30, 38), speed: 210 + S.wave * 22 + R.range(-15, 15), wob: R() * 6, live: false, fuse: 0, age: 0, squash: 1,
        col: R.pick(MCOL), dead: false,
      });
    }
  }
  function collideLine(m, L) {
    const ex = L.x1 - L.x0, ey = L.y1 - L.y0, len2 = ex * ex + ey * ey;
    let k = ((m.x - L.x0) * ex + (m.y - L.y0) * ey) / len2; k = clamp(k, 0, 1);
    const px = L.x0 + ex * k, py = L.y0 + ey * k; let dx = m.x - px, dy = m.y - py; const d = Math.hypot(dx, dy);
    if (d >= m.r + 8 || d === 0) return;
    dx /= d; dy /= d;
    const vn = m.vx * dx + m.vy * dy; if (vn > 0) return;
    m.x = px + dx * (m.r + 8); m.y = py + dy * (m.r + 8);
    m.vx -= 2 * vn * dx; m.vy -= 2 * vn * dy;
    const sp = Math.hypot(m.vx, m.vy) || 1, target = m.live ? sp : 950;
    m.vx *= target / sp; m.vy *= target / sp; m.squash = 0.55;
    S.lineFlash = Math.max(S.lineFlash, 0.5);
    if (!m.live) { m.live = true; m.fuse = 1.1; m.age = 0; }
    sfx('bounce', 0, 0.7);
    S.parts.burst(R, px, py, 8, { speed: 400, color: ['#9ff', '#fff'], life: 0.3, size: 5 });
  }
  function explode(m) {
    if (m.dead) return; m.dead = true;
    S.combo++; S.comboT = 0.9; S.kills++; S.score += 10 * S.combo;
    if (S.combo > S.best) S.best = S.combo;
    const c = S.combo;
    sfx('boom', Math.min(c, 12), 0.9); sfx('pop', c, 0.6);
    S.shake.add(Math.min(14, 5 + c * 0.6)); S.flash = Math.min(0.5, S.flash + 0.06);
    S.parts.burst(R, m.x, m.y, 26, { speed: 700, color: ['#ffd23f', '#ff9a3c', '#fff', m.col], life: 0.7, size: 11 });
    S.parts.burst(R, m.x, m.y, 10, { speed: 250, color: m.col, life: 1.0, size: 14, add: false, g: 500 });
    S.parts.add({ x: m.x, y: m.y, life: 0.25, size: BLAST * 0.8, color: 'rgba(255,200,120,0.16)', shrink: false });
    if (c >= 3 && c % 5 === 0) S.texts.add(`${c}`, m.x, m.y - 40, { size: 50 + Math.min(c, 30) * 2, color: c >= 10 ? '#FFD23F' : '#fff', life: 0.7 });
    if (c === 10 || c === 20 || c === 30) { sfx('combo', c / 2); S.texts.list = S.texts.list.filter((t) => !t.big); S.texts.add(c >= 20 ? 'MEGA CHAIN!' : 'CHAIN REACTION!', 540, 640, { size: 80, color: '#FFD23F', life: 1.3, vy: -40 }); S.hitstop = 4; S.slow = 0.6; }
    if (c >= 5) game.moments.push({ frame: S.f, kind: 'chain', combo: c, wave: S.wave });
    for (const o of S.mons) {
      if (o.dead || o === m) continue;
      const dx = o.x - m.x, dy = o.y - m.y, d = Math.hypot(dx, dy);
      if (d > BLAST) continue;
      const k = 1 / (d || 1), sp = R.range(650, 1000);
      o.vx = dx * k * sp; o.vy = dy * k * sp; o.squash = 0.6;
      if (!o.live) { o.live = true; o.fuse = R.range(0.22, 0.5); o.age = 0; }
    }
  }
  function drawBase(ctx) {
    const pulse = 0.5 + 0.5 * Math.sin(S.t * 3);
    const g = ctx.createLinearGradient(0, BASE_Y - 60, 0, H);
    g.addColorStop(0, `rgba(80,220,255,${0.12 + pulse * 0.08})`); g.addColorStop(0.2, 'rgba(40,60,140,0.6)'); g.addColorStop(1, '#0a0820');
    ctx.fillStyle = g; ctx.fillRect(0, BASE_Y - 60, W, H - BASE_Y + 60);
    ctx.strokeStyle = S.red > 0 ? '#ff3b5c' : '#5ee7ff'; ctx.lineWidth = 6; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 25;
    ctx.beginPath(); ctx.moveTo(0, BASE_Y); ctx.lineTo(W, BASE_Y); ctx.stroke(); ctx.shadowBlur = 0;
    for (let i = 0; i < 7; i++) {
      const x = 90 + i * 150, h = 70 + ((i * 37) % 40);
      ctx.fillStyle = `rgba(94,231,255,${0.25 + 0.2 * Math.sin(S.t * 2 + i)})`;
      ctx.beginPath(); ctx.moveTo(x, BASE_Y + 30); ctx.lineTo(x + 26, BASE_Y + 30 + h * 0.5); ctx.lineTo(x, BASE_Y + 30 + h); ctx.lineTo(x - 26, BASE_Y + 30 + h * 0.5); ctx.fill();
    }
  }
  function drawLine(ctx, L, a, preview) {
    ctx.save(); ctx.globalAlpha = a; ctx.lineCap = 'round';
    ctx.strokeStyle = '#7ff'; ctx.shadowColor = '#3ef'; ctx.shadowBlur = 30 + S.lineFlash * 40;
    ctx.lineWidth = 16 + S.lineFlash * 8;
    if (preview) ctx.setLineDash([30, 20]);
    ctx.beginPath(); ctx.moveTo(L.x0, L.y0); ctx.lineTo(L.x1, L.y1); ctx.stroke();
    ctx.shadowBlur = 0; ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.restore();
  }
  function drawMon(ctx, m) {
    const sp = Math.hypot(m.vx, m.vy) || 1, ang = Math.atan2(m.vy, m.vx);
    const stretch = m.live ? 1 + Math.min(0.35, sp / 3000) : 1;
    ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(ang);
    ctx.scale(stretch * (2 - m.squash) * 0.5 + 0.5 * stretch, m.squash / stretch * 0.5 + 0.5 / stretch);
    const blink = m.live && m.fuse < 0.4 && Math.floor(m.fuse * 20) % 2 === 0;
    const col = m.live ? (blink ? '#fff' : '#ff7a2f') : m.col;
    if (m.live) { ctx.shadowColor = '#ff9a3c'; ctx.shadowBlur = 30; }
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, m.r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.stroke();
    ctx.restore();
    // face (not rotated)
    ctx.save(); ctx.translate(m.x, m.y);
    const look = m.live ? [m.vx / sp * 3, m.vy / sp * 3] : [0, 4];
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s * m.r * 0.36, -m.r * 0.15, m.r * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(s * m.r * 0.36 + look[0], -m.r * 0.15 + look[1], m.r * 0.15, 0, Math.PI * 2); ctx.fill();
      if (m.live) { ctx.strokeStyle = '#111'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(s * m.r * 0.12, -m.r * 0.45); ctx.lineTo(s * m.r * 0.62, -m.r * 0.6); ctx.stroke(); }
    }
    ctx.restore();
  }

  // ---- bot: waits for the first groups, then draws one angled line across the busiest lane ----
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (S.over || !S.lineAvail) { if (b.phase === 2) { c.visible = c.down = false; b.phase = 3; } return; }
    const vis = S.mons.filter((m) => m.y > 100 && !m.live);
    const front = vis.reduce((a, m) => Math.max(a, m.y), 0);
    if (b.phase === 0 && front > 520 && vis.length >= 8) {
      let mx = 0, fy = 0; for (const m of vis) { mx += m.x; fy = Math.max(fy, m.y); } mx /= vis.length;
      const cy = clamp(fy + 420, 950, 1400), tilt = (mx < 540 ? 1 : -1) * R.range(0.12, 0.3), half = MAX_LEN / 2 - 10;
      const cx = clamp(mx, half * 0.8, W - half * 0.8);
      b.x0 = cx - Math.cos(tilt) * half; b.y0 = cy - Math.sin(tilt) * half; b.x1 = cx + Math.cos(tilt) * half; b.y1 = cy + Math.sin(tilt) * half;
      b.phase = 1; b.k = -0.25; c.visible = true; c.down = false; c.x = b.x0 + 60; c.y = b.y0 + 160;
    } else if (b.phase === 1) {
      b.k += dt * 2.6;
      if (b.k < 0) { c.x += (b.x0 - c.x) * 0.25; c.y += (b.y0 - c.y) * 0.25; return; }
      if (!c.down) { c.down = true; c.x = b.x0; c.y = b.y0; game.pointer('down', b.x0, b.y0); }
      const k = Math.min(1, b.k), e = 1 - Math.pow(1 - k, 2);
      c.x = b.x0 + (b.x1 - b.x0) * e; c.y = b.y0 + (b.y1 - b.y0) * e; game.pointer('move', c.x, c.y);
      if (k >= 1) { game.pointer('up', c.x, c.y); b.phase = 2; b.hold = 0.4; }
    }
  }

  Juice.runGame(game);
})();
