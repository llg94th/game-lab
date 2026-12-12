// Firefly Shepherd — original prototype. You are a wisp of light; a swarm of fireflies follows you.
// Lead them past webs, spiders and wind to the moon gate. The fireflies you keep are your health.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx, clamp } = Juice;
  const PATH = [[540, 6600], [720, 6000], [360, 5400], [540, 4900], [760, 4300], [400, 3700], [300, 3100], [640, 2500], [760, 1900], [480, 1300], [540, 760], [540, 480]];
  const WIND = { y0: 3050, y1: 3750, fx: 420 };
  const GATE = [540, 420];
  const CAM_Y = 1150;
  let R, S, glow, glowRed, bgGrad;

  function sprite(r, g, b) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(255,255,240,1)`); gr.addColorStop(0.15, `rgba(${r},${g},${b},0.9)`); gr.addColorStop(0.45, `rgba(${r},${g},${b},0.25)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return c;
  }
  function segPoint(i, k) { const a = PATH[i], b = PATH[i + 1]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; }
  function perp(i) { const a = PATH[i], b = PATH[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); return [-dy / L, dx / L]; }

  // night 1 = the original level; nights 2-3 (seed >= 1000) add webs and spiders, stronger wind, a faster pace
  function buildWorld(night) {
    const webs = [], spiders = [], strays = [], lanterns = [], hard = night - 1;
    [1, 3, 5, 7, 9].forEach((i, n) => {
      const [mx, my] = segPoint(i, 0.5), [px, py] = perp(i), s = n % 2 ? 1 : -1, d = 245 - hard * 15;
      webs.push({ x: clamp(mx + px * d * s, 140, 940), y: my + py * d * s, r: 150 + (n % 3) * 15 + hard * 15, rot: n });
    });
    if (hard) [2, 6, 8].concat(hard > 1 ? [4] : []).forEach((i, n) => {
      const [mx, my] = segPoint(i, 0.3), [px, py] = perp(i), s = n % 2 ? -1 : 1, d = 250;
      webs.push({ x: clamp(mx + px * d * s, 140, 940), y: my + py * d * s, r: 150 + hard * 10, rot: n + 3 });
    });
    [2, 4, 6, 8].concat(hard ? [1, 5, 9] : [], hard > 1 ? [3, 7] : []).forEach((i, n) => {
      const [mx, my] = segPoint(i, 0.55), [px, py] = perp(i), s = n % 2 ? -1 : 1, d = 200 - hard * 20;
      spiders.push({ x: clamp(mx + px * d * s, 120, 960), y0: my + py * d * s, y: my, ph: n * 1.7, amp: 170 + hard * 40 });
    });
    [1, 2, 4, 5, 7, 8, 9].forEach((i) => { const [x, y] = PATH[i]; strays.push({ x: x + 40, y: y - 60, n: 16 }); });
    [3, 6, 9].forEach((i) => { const [x, y] = PATH[i]; lanterns.push({ x: x + (x < 540 ? -150 : 150), y: y - 40, lit: 0, on: false }); });
    return { webs, spiders, strays, lanterns };
  }

  const game = {
    music: 'ambient', moments: [],
    init(seed) {
      R = makeRng(seed); game.moments = [];
      glow = glow || sprite(200, 255, 120); glowRed = glowRed || sprite(255, 90, 90);
      const night = seed >= 1000 ? Math.min(3, Math.floor(seed / 1000)) : 1;
      const world = buildWorld(night);
      S = Object.assign(world, {
        night, spSpeed: 1.3 + (night - 1) * 0.45, windK: 1 + (night - 1) * 0.6, botV: 270 + (night - 1) * 35,
        f: 0, t: 0, wisp: { x: PATH[0][0], y: PATH[0][1], tx: PATH[0][0], ty: PATH[0][1] }, flies: [], camY: PATH[0][1] - CAM_Y,
        parts: new Particles(), texts: new Texts(), shake: new Shake(), lost: 0, best: 0, over: false, win: false, endT: 0, pathD: 0, hold: false, darkPulse: 0,
      });
      for (let i = 0; i < 30; i++) addFly(S.wisp.x + R.range(-80, 80), S.wisp.y + R.range(-80, 80), 'follow');
      for (const s of S.strays) for (let i = 0; i < s.n; i++) addFly(s.x + R.range(-90, 90), s.y + R.range(-70, 70), 'wild');
      game.cursor = null;
    },
    pointer(type, x, y) {
      if (S.over || S.win) { if (type === 'down' && S.endT > 1) game.init(S.night > 1 ? S.night * 1000 + ((R() * 999) | 0) : (R() * 1e9) | 0); return; }
      if (type === 'down' || type === 'move') { S.hold = true; S.wisp.tx = x; S.wisp.ty = y + S.camY; }
      if (type === 'up') S.hold = false;
    },
    state() { return { count: count(), lost: S.lost, y: Math.round(S.wisp.y), win: S.win, over: S.over }; },
    update(dt) {
      S.f++; S.t += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      if (S.over || S.win) {
        S.endT += dt;
        if (S.win) for (const f of S.flies) if (f.st === 'follow') { f.a += dt * 2; const tx = GATE[0] + Math.cos(f.a) * f.r * 1.4, ty = GATE[1] + Math.sin(f.a) * f.r * 1.4 - S.endT * 40; f.vx += (tx - f.x) * dt * 3; f.vy += (ty - f.y) * dt * 3; f.vx *= 0.95; f.vy *= 0.95; f.x += f.vx * dt; f.y += f.vy * dt; }
        if (game.bot && S.endT > 7) game.init(S.night > 1 ? S.night * 1000 + ((R() * 999) | 0) : (R() * 1e9) | 0);
        return;
      }
      if (game.bot) bot(dt);
      const w = S.wisp;
      const k = Math.min(1, dt * 6);
      w.x += (w.tx - w.x) * k; w.y += (w.ty - w.y) * k;
      w.x = clamp(w.x, 40, W - 40);
      S.camY += ((w.y - CAM_Y) - S.camY) * Math.min(1, dt * 3);
      // spiders
      for (const sp of S.spiders) { sp.y = sp.y0 + Math.sin(S.t * S.spSpeed + sp.ph) * sp.amp; }
      // lanterns
      for (const L of S.lanterns) {
        if (!L.on && Math.hypot(w.x - L.x, w.y - L.y) < 230) {
          L.on = true; sfx('lantern', S.lanterns.indexOf(L)); S.shake.add(6);
          S.parts.burst(R, L.x, L.y, 60, { speed: 500, color: ['#ffe08a', '#fff', '#c8ff78'], life: 1.4, size: 8, drag: 0.93 });
          S.texts.add('LANTERN LIT', L.x < 540 ? 380 : 700, L.y - 200, { size: 56, color: '#ffe08a', life: 1.4, vy: -40 });
          game.moments.push({ frame: S.f, kind: 'lantern', score: count() });
        }
        if (L.on) L.lit = Math.min(1, L.lit + dt * 2);
      }
      // fireflies
      let c = 0;
      for (const f of S.flies) {
        f.blink += dt * f.bs;
        if (f.st === 'dead') continue;
        if (f.st === 'wild') {
          f.a += dt * f.w; const tx = f.hx + Math.cos(f.a) * 40, ty = f.hy + Math.sin(f.a * 1.3) * 30;
          f.x += (tx - f.x) * dt * 2; f.y += (ty - f.y) * dt * 2;
          if (Math.hypot(f.x - w.x, f.y - w.y) < 210) {
            f.st = 'follow'; S.joinN = (S.joinN || 0) + 1;
            if (S.f - (S.lastJoin || -99) > 4) { sfx('chime', S.joinN % 12, 0.7); S.lastJoin = S.f; }
            S.parts.burst(R, f.x, f.y, 4, { speed: 160, color: '#e6ff9a', life: 0.5, size: 5 });
            if (S.f - (S.lastJoinTxt || -99) > 20) { S.texts.add('+', f.x, f.y - 30, { size: 60, color: '#e6ff9a', life: 0.6 }); S.lastJoinTxt = S.f; }
          }
          continue;
        }
        if (f.st === 'caught') {
          f.ct -= dt; f.x += Math.sin(S.t * 30 + f.a) * 0.6;
          if (f.ct <= 0) { f.st = 'dead'; S.parts.burst(R, f.x, f.y, 6, { speed: 120, color: '#ff7a7a', life: 0.5, size: 5 }); }
          continue;
        }
        // follow
        f.a += dt * f.w;
        const tx = w.x + Math.cos(f.a) * f.r, ty = w.y + Math.sin(f.a) * f.r * 0.8;
        let ax = (tx - f.x) * 5 - f.vx * 2.2 + Math.sin(S.t * 2 + f.ph) * 60, ay = (ty - f.y) * 5 - f.vy * 2.2 + Math.cos(S.t * 1.7 + f.ph) * 60;
        if (f.y > WIND.y0 && f.y < WIND.y1) ax += WIND.fx * S.windK * (0.7 + 0.6 * Math.sin(S.t * 2 + f.ph)) * f.light;
        f.vx += ax * dt; f.vy += ay * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.x < 10 || f.x > W - 10) { f.vx *= -0.5; f.x = clamp(f.x, 10, W - 10); }
        let gone = false;
        for (const web of S.webs) if (Math.hypot(f.x - web.x, f.y - web.y) < web.r * 0.92) { f.st = 'caught'; f.ct = 1.4; web.shake = 1; gone = 'web'; break; }
        if (!gone) for (const sp of S.spiders) if (Math.hypot(f.x - sp.x, f.y - sp.y) < 70) { f.st = 'dead'; sp.eat = 1; gone = 'spider'; break; }
        if (!gone && Math.hypot(f.x - w.x, f.y - w.y) > 650) { f.st = 'dead'; gone = 'drift'; S.parts.burst(R, f.x, f.y, 5, { speed: 100, color: '#cfe8ff', life: 0.6, size: 4 }); }
        if (gone) {
          S.lost++;
          if (S.f - (S.lastLoss || -99) > 5) { sfx(gone === 'spider' ? 'snap' : 'pop', 0, 0.6); S.lastLoss = S.f; S.texts.add('-1', f.x, f.y - 20, { size: 48, color: '#ff7a7a', life: 0.7 }); }
          if (gone === 'spider') { S.shake.add(8); S.parts.burst(R, f.x, f.y, 14, { speed: 300, color: ['#ff7a7a', '#fff'], life: 0.5, size: 6 }); }
          game.moments.push({ frame: S.f, kind: 'loss', why: gone });
          continue;
        }
        c++;
      }
      for (const web of S.webs) web.shake = Math.max(0, (web.shake || 0) - dt * 2);
      for (const sp of S.spiders) sp.eat = Math.max(0, (sp.eat || 0) - dt * 2);
      S.best = Math.max(S.best, c);
      if (Math.hypot(w.x - GATE[0], w.y - GATE[1]) < 120 && !S.win) {
        S.win = true; S.endT = 0; sfx('win'); sfx('lantern', 4); S.shake.add(12);
        S.parts.burst(R, GATE[0], GATE[1], 120, { speed: 800, color: ['#fff', '#e6ff9a', '#ffe08a'], life: 1.8, size: 9, drag: 0.94 });
        S.texts.add(`HOME!  ${c} SAVED`, 540, GATE[1] - S.camY + S.camY + 380, { size: 84, color: '#ffe08a', life: 3.5, vy: -10 });
        game.moments.push({ frame: S.f, kind: 'win', score: c });
      }
      if (c === 0 && !S.win) { S.over = true; S.endT = 0; sfx('lose'); game.moments.push({ frame: S.f, kind: 'over' }); }
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!bgGrad) { bgGrad = ctx.createLinearGradient(0, 0, 0, H); bgGrad.addColorStop(0, '#0b1d33'); bgGrad.addColorStop(0.6, '#06101e'); bgGrad.addColorStop(1, '#03060c'); }
      ctx.fillStyle = bgGrad; ctx.fillRect(0, 0, W, H);
      // moon (screen space, slow parallax)
      const moonY = 520 + (S.camY - (PATH[0][1] - CAM_Y)) * -0.02;
      const mg = ctx.createRadialGradient(820, moonY, 40, 820, moonY, 420); mg.addColorStop(0, 'rgba(220,235,255,0.35)'); mg.addColorStop(1, 'rgba(220,235,255,0)');
      ctx.fillStyle = mg; ctx.fillRect(400, moonY - 420, 840, 840);
      ctx.fillStyle = '#e8f0ff'; ctx.beginPath(); ctx.arc(820, moonY, 80, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b1d33'; ctx.beginPath(); ctx.arc(850, moonY - 18, 72, 0, Math.PI * 2); ctx.fill();
      trees(ctx, 0.45, 'rgba(14,34,40,0.9)', 7);
      ctx.save(); ctx.translate(sx, sy - S.camY);
      drawWorld(ctx);
      ctx.globalCompositeOperation = 'lighter';
      for (const f of S.flies) {
        if (f.st === 'dead') continue;
        if (f.y < S.camY - 100 || f.y > S.camY + H + 100) continue;
        const b = 0.55 + 0.45 * Math.sin(f.blink), s = (f.st === 'wild' ? 60 : 80) * (0.7 + 0.5 * b);
        ctx.globalAlpha = f.st === 'caught' ? 0.5 + 0.5 * Math.sin(S.t * 25) : 0.6 + 0.4 * b;
        ctx.drawImage(f.st === 'caught' ? glowRed : glow, f.x - s / 2, f.y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      // wisp
      const w = S.wisp, pul = 1 + Math.sin(S.t * 5) * 0.08;
      ctx.drawImage(glow, w.x - 160 * pul, w.y - 160 * pul, 320 * pul, 320 * pul);
      ctx.drawImage(glow, w.x - 50, w.y - 50, 100, 100);
      ctx.globalCompositeOperation = 'source-over';
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      trees(ctx, 1.25, 'rgba(2,6,10,0.97)', 3);
      // vignette
      const vg = ctx.createRadialGradient(540, 1000, 400, 540, 1000, 1250); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.65)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
      // HUD
      const n = count();
      ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(glow, 50, 210, 80, 80); ctx.globalCompositeOperation = 'source-over';
      drawText(ctx, `${n}`, 140, 252, 64, '#e6ff9a', '#000', 'left');
      if (S.night > 1) drawText(ctx, `NIGHT ${S.night}`, 540, 252, 52, S.night > 2 ? '#ff9a9a' : '#cfd6ff');
      drawText(ctx, `LOST ${S.lost}`, 900, 252, 40, S.lost ? '#ff9a9a' : 'rgba(255,255,255,0.5)', '#000', 'right');
      if (S.over) { ctx.fillStyle = `rgba(0,0,0,${Math.min(0.6, S.endT)})`; ctx.fillRect(0, 0, W, H); drawText(ctx, 'THE DARK WON', 540, 900, 100, '#ff9a9a'); }
    },
  };

  function count() { let c = 0; for (const f of S.flies) if (f.st === 'follow') c++; return c; }
  function addFly(x, y, st) {
    S.flies.push({ x, y, hx: x, hy: y, vx: 0, vy: 0, st, a: R() * 6.28, w: R.range(0.8, 2.2) * R.sign(), r: R.range(50, 200), ph: R() * 6.28, blink: R() * 6.28, bs: R.range(2, 5), ct: 0, light: R.range(0.6, 1.3) });
  }
  function trees(ctx, par, col, seed) {
    const off = -S.camY * par, tile = 700;
    const i0 = Math.floor((-off) / tile) - 1, i1 = i0 + Math.ceil(H / tile) + 2;
    ctx.fillStyle = col; ctx.strokeStyle = col;
    for (let i = i0; i <= i1; i++) {
      const r = makeRng(i * 977 + seed), y = i * tile + off;
      for (const side of [0, 1]) {
        if (r() < 0.25) continue;
        const bx = side ? W - r.range(0, 60) : r.range(0, 60), wdt = r.range(40, 90) * (par > 1 ? 1.5 : 1);
        ctx.fillRect(bx - wdt / 2, y, wdt, tile + 2);
        ctx.lineWidth = wdt * 0.35; ctx.lineCap = 'round';
        for (let b = 0; b < 2; b++) {
          const by = y + r.range(100, tile - 100), len = r.range(120, 300) * (par > 1 ? 1.2 : 1), dir = side ? -1 : 1;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + dir * len * 0.6, by - 20, bx + dir * len, by - r.range(40, 140)); ctx.stroke();
        }
      }
    }
  }
  function drawWorld(ctx) {
    const top = S.camY - 200, bot = S.camY + H + 200;
    // wind
    if (WIND.y1 > top && WIND.y0 < bot) {
      ctx.strokeStyle = 'rgba(160,200,255,0.18)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (let i = 0; i < 26; i++) {
        const y = WIND.y0 + ((i * 137) % (WIND.y1 - WIND.y0)), x = ((S.t * 700 + i * 211) % (W + 400)) - 200;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 90, y - 12, x + 200, y); ctx.stroke();
      }
      drawText(ctx, '>>>  WIND  >>>', 540, WIND.y1 - 40, 40, 'rgba(180,210,255,0.6)', 'rgba(0,0,0,0.4)');
    }
    for (const web of S.webs) {
      if (web.y < top - 200 || web.y > bot + 200) continue;
      ctx.save(); ctx.translate(web.x + Math.sin(S.t * 40) * web.shake * 6, web.y); ctx.rotate(web.rot);
      ctx.strokeStyle = 'rgba(210,225,240,0.55)'; ctx.lineWidth = 2.5;
      const sp = 9;
      for (let i = 0; i < sp; i++) { const a = (i / sp) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * web.r, Math.sin(a) * web.r); ctx.stroke(); }
      for (let k = 1; k <= 5; k++) {
        const rr = (web.r * k) / 5; ctx.beginPath();
        for (let i = 0; i <= sp; i++) { const a = (i / sp) * Math.PI * 2, sag = 0.9; const px = Math.cos(a) * rr, py = Math.sin(a) * rr; if (i === 0) ctx.moveTo(px, py); else { const am = ((i - 0.5) / sp) * Math.PI * 2; ctx.quadraticCurveTo(Math.cos(am) * rr * sag, Math.sin(am) * rr * sag, px, py); } }
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const sp of S.spiders) {
      if (sp.y < top - 300 || sp.y > bot + 100) continue;
      ctx.strokeStyle = 'rgba(200,210,230,0.5)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sp.x, sp.y - 900); ctx.lineTo(sp.x, sp.y); ctx.stroke();
      ctx.save(); ctx.translate(sp.x, sp.y); const s = 1 + sp.eat * 0.3; ctx.scale(s, s);
      ctx.strokeStyle = '#05070b'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      for (const sd of [-1, 1]) for (let l = 0; l < 4; l++) { const a = -0.9 + l * 0.6, wig = Math.sin(S.t * 8 + l) * 0.12; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(sd * 45, -30 + l * 18, sd * 70 * Math.cos(a + wig), 40 * Math.sin(a + wig) + 20); ctx.stroke(); }
      ctx.fillStyle = '#0a0d14'; ctx.beginPath(); ctx.ellipse(0, 0, 32, 38, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,80,80,0.25)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#ff4040'; for (const e of [-10, 10]) { ctx.beginPath(); ctx.arc(e, 14, 6, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    for (const L of S.lanterns) {
      if (L.y < top - 400 || L.y > bot + 400) continue;
      ctx.fillStyle = '#10161f'; ctx.fillRect(L.x - 8, L.y, 16, 600);
      if (L.lit > 0) { ctx.globalCompositeOperation = 'lighter'; const s = 520 * L.lit * (1 + Math.sin(S.t * 3) * 0.05); ctx.globalAlpha = 0.8; ctx.drawImage(glow, L.x - s / 2, L.y - s / 2, s, s); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
      ctx.fillStyle = L.on ? '#ffe08a' : '#2a3442'; ctx.strokeStyle = '#10161f'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.roundRect(L.x - 34, L.y - 50, 68, 90, 12); ctx.fill(); ctx.stroke();
    }
    // gate
    if (GATE[1] > top - 400) {
      const gp = 1 + Math.sin(S.t * 2) * 0.05;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7; ctx.drawImage(glow, GATE[0] - 300 * gp, GATE[1] - 300 * gp, 600 * gp, 600 * gp); ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#e6ff9a'; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(GATE[0], GATE[1], 130 * gp, 0, Math.PI * 2); ctx.stroke();
      drawText(ctx, 'MOON GATE', GATE[0], GATE[1] - 200, 44, '#e6ff9a');
    }
    // start ground
    ctx.fillStyle = '#04080d'; ctx.beginPath(); ctx.moveTo(0, 6800); for (let i = 0; i <= 12; i++) ctx.lineTo(i * 90, 6760 + Math.sin(i * 1.7) * 30); ctx.lineTo(W, 7400); ctx.lineTo(0, 7400); ctx.fill();
  }

  // ---- bot: follows the path at a steady pace ----
  function bot(dt) {
    S.pathD += dt * S.botV;
    let d = S.pathD;
    for (let i = 0; i < PATH.length - 1; i++) {
      const a = PATH[i], b = PATH[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d <= L) { const k = d / L; const s = k * k * (3 - 2 * k); S.wisp.tx = a[0] + (b[0] - a[0]) * (0.5 * k + 0.5 * s); S.wisp.ty = a[1] + (b[1] - a[1]) * (0.5 * k + 0.5 * s); return; }
      d -= L;
    }
    S.wisp.tx = GATE[0]; S.wisp.ty = GATE[1];
  }

  Juice.runGame(game);
})();
