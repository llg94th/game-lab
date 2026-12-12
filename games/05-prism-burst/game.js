// Prism Burst — original prototype. Rotate prisms to split white light into red, green and blue.
// A beam of the right colour shatters a crystal, and the crystal fires six beams of its own colour:
// chain reactions of neon light.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx } = Juice;
  const TAU = Math.PI * 2, Q = Math.PI / 4, SPREAD = 0.42;
  const COL = ['#FF3D6E', '#3DFF8B', '#3DA5FF'];
  const CORE = ['#FFD0DC', '#D2FFE2', '#D4ECFF'];
  const PR = 54, CR = 40, EMY = 1760, MAXLV = 12;
  const AREA = { x0: 90, x1: 990, y0: 650, y1: 1540 };
  let R, S, bg;

  const kAng = (k) => -Math.PI / 2 + k * Q;

  // ---------- light simulation (pure: also used to verify generated levels) ----------
  function trace(L, ox, oy, dx, dy, maxLen, skip) {
    let best = maxLen, obj = null;
    if (dx > 1e-6) best = Math.min(best, (W + 40 - ox) / dx); else if (dx < -1e-6) best = Math.min(best, (-40 - ox) / dx);
    if (dy > 1e-6) best = Math.min(best, (H + 40 - oy) / dy); else if (dy < -1e-6) best = Math.min(best, (-40 - oy) / dy);
    const test = (o, r) => {
      if (o === skip) return;
      const fx = ox - o.x, fy = oy - o.y, b = fx * dx + fy * dy, c = fx * fx + fy * fy - r * r;
      if (c < 0) return;
      const disc = b * b - c; if (disc < 0) return;
      const t = -b - Math.sqrt(disc);
      if (t > 0.5 && t < best) { best = t; obj = o; }
    };
    for (const p of L.prisms) test(p, PR * 0.75);
    for (const c of L.crystals) if (!c.dead) test(c, CR);
    return { t: Math.max(0, best), obj };
  }
  function addHit(out, c, rate) { const r = out.hits.get(c) || 0; if (rate > r) out.hits.set(c, rate); }
  function castColor(L, out, x, y, a, c, maxLen, rate, alpha) {
    const dx = Math.cos(a), dy = Math.sin(a); let skip = null, left = maxLen;
    for (let i = 0; i < 8 && left > 1; i++) {
      const h = trace(L, x, y, dx, dy, left, skip);
      const ex = x + dx * h.t, ey = y + dy * h.t;
      if (out.segs) out.segs.push({ x0: x, y0: y, x1: ex, y1: ey, c, a: alpha });
      left -= h.t;
      if (!h.obj) break;
      if (h.obj.kind === 'crystal') { if (h.obj.c === c) addHit(out, h.obj, rate); if (out.segs) out.ends.push({ x: ex, y: ey, c, a: alpha }); break; }
      x = ex; y = ey; skip = h.obj; // colored light passes through prisms
    }
  }
  function castWhite(L, out, x, y, a, depth, skip) {
    const dx = Math.cos(a), dy = Math.sin(a);
    const h = trace(L, x, y, dx, dy, 4000, skip);
    if (out.segs) out.segs.push({ x0: x, y0: y, x1: x + dx * h.t, y1: y + dy * h.t, c: -1, a: 1 });
    if (h.obj && h.obj.kind === 'prism' && depth < 3) {
      const p = h.obj; out.lit.add(p);
      for (let i = 0; i < 3; i++) castColor(L, out, p.x, p.y, p.disp + (i - 1) * SPREAD, i, 4000, 2.6, 1);
    }
  }
  function stepWorld(L, dt, onShatter, wantSegs) {
    for (const p of L.prisms) { p.disp += (p.ang - p.disp) * Math.min(1, dt * 18); p.kick = Math.max(0, (p.kick || 0) - dt * 5); }
    for (const b of L.bursts) b.age += dt;
    L.bursts = L.bursts.filter((b) => b.age < b.life);
    const out = { segs: wantSegs ? [] : null, ends: [], hits: new Map(), lit: new Set() };
    if (!L.dark) for (const e of L.emitters) castWhite(L, out, e.x, e.y, e.a, 0, null);
    for (const b of L.bursts) {
      const al = 1 - b.age / b.life, len = Math.min(b.age * 2600, 2200);
      for (let k = 0; k < 6; k++) castColor(L, out, b.x, b.y, b.phi + k * TAU / 6, b.c, len, 9, al);
    }
    for (const p of L.prisms) p.lit = out.lit.has(p);
    for (const c of L.crystals) {
      if (c.dead) continue;
      const r = out.hits.get(c);
      if (r) { c.charge += r * dt; c.lit = true; } else { c.charge = Math.max(0, c.charge - dt * 1.2); c.lit = false; }
      if (c.charge >= 1) {
        c.dead = true;
        L.bursts.push({ x: c.x, y: c.y, c: c.c, phi: c.phi, age: 0, life: 0.9 });
        if (onShatter) onShatter(c);
      }
    }
    return out;
  }
  const clone = (L) => JSON.parse(JSON.stringify(L));
  function simulate(L0) {
    const L = clone(L0);
    for (const p of L.prisms) p.ang = p.disp = kAng(p.sol);
    for (let i = 0; i < 360; i++) {
      stepWorld(L, 1 / 30, null, false);
      if (L.crystals.every((c) => c.dead)) return (i + 1) / 30;
    }
    return -1;
  }

  // ---------- level generator: build from a solved state, verify, then scramble ----------
  function genLevel(n) {
    const nE = n >= 7 ? 3 : n >= 3 ? 2 : 1;
    const maxDepth = n <= 1 ? 1 : n <= 3 ? 2 : n <= 6 ? 3 : 4;
    const target = Math.min(3 + Math.round(n * 1.4), 16);
    for (let att = 0; att < 400; att++) {
      const relax = att > 200 ? 0.5 : 0.75;
      const L = { emitters: [], prisms: [], crystals: [], bursts: [], dark: false };
      let bad = false;
      for (let e = 0; e < nE; e++) {
        const x = Math.max(150, Math.min(930, (e + 0.5) * W / nE + R.range(-60, 60)));
        const a = -Math.PI / 2 + (n >= 2 ? R.range(-0.13, 0.13) : 0);
        L.emitters.push({ x, y: EMY, a });
        const py = R.range(1290, 1480), t = (py - EMY) / Math.sin(a), px = x + Math.cos(a) * t;
        const sol = R.pick(n >= 4 ? [0, 1, 7, 2, 6] : [0, 1, 7]);
        for (const q of L.prisms) if (Math.hypot(q.x - px, q.y - py) < 230) bad = true;
        L.prisms.push({ kind: 'prism', x: px, y: py, sol, k: sol, ang: kAng(sol), disp: kAng(sol), kick: 0, lit: false });
      }
      if (bad) continue;
      const ok = (x, y) => {
        if (x < AREA.x0 || x > AREA.x1 || y < AREA.y0 || y > AREA.y1) return false;
        for (const p of L.prisms) if (Math.hypot(p.x - x, p.y - y) < 135) return false;
        for (const c of L.crystals) if (Math.hypot(c.x - x, c.y - y) < 118) return false;
        return true;
      };
      const crystal = (x, y, c, depth) => ({ kind: 'crystal', x, y, c, depth, phi: R.int(0, 3) * (Math.PI / 12), charge: 0, dead: false, lit: false });
      for (const p of L.prisms) {
        for (let i = 0; i < 3; i++) {
          if (R() > (n <= 2 ? 1 : 0.85)) continue;
          const a = p.disp + (i - 1) * SPREAD, h = trace(L, p.x, p.y, Math.cos(a), Math.sin(a), 3000, null);
          if (h.t < 260) continue;
          const d = R.range(190, Math.min(h.t - 70, 820));
          const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
          if (ok(x, y)) L.crystals.push(crystal(x, y, i, 1));
        }
      }
      for (let qi = 0; qi < L.crystals.length && L.crystals.length < target; qi++) {
        const c = L.crystals[qi]; if (c.depth >= maxDepth) continue;
        const kids = R.int(1, n >= 5 ? 3 : 2), used = [];
        for (let j = 0; j < kids && L.crystals.length < target; j++) {
          const k = R.int(0, 5); if (used.includes(k)) continue; used.push(k);
          const a = c.phi + k * TAU / 6, d = R.range(170, 430);
          const x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d;
          if (ok(x, y)) L.crystals.push(crystal(x, y, c.c, c.depth + 1));
        }
      }
      if (L.crystals.length < Math.min(target, 3 + n) * relax) continue;
      const st = simulate(L); if (st < 0) continue;
      const maxT = n <= 2 ? 3 : n <= 5 ? 5 : 7;
      for (const p of L.prisms) {
        p.taps0 = R.int(1, maxT); p.k = (p.sol - p.taps0 + 16) % 8; p.ang = p.disp = kAng(p.k);
      }
      L.solveT = st;
      return L;
    }
    throw new Error('level gen failed');
  }

  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(5);
    const gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#0a0620'); gr.addColorStop(0.55, '#070b1f'); gr.addColorStop(1, '#10061a');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    for (let i = 30; i < W; i += 60) for (let j = 30; j < H; j += 60) { x.fillStyle = 'rgba(140,150,255,0.09)'; x.fillRect(i - 1.5, j - 1.5, 3, 3); }
    for (let i = 0; i < 120; i++) { x.fillStyle = `rgba(255,255,255,${r.range(0.08, 0.4)})`; x.fillRect(r() * W, r() * H, 2, 2); }
    const v = x.createRadialGradient(540, 1000, 400, 540, 1000, 1250);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)');
    x.fillStyle = v; x.fillRect(0, 0, W, H);
    return c;
  }

  // ---------- game ----------
  const game = {
    music: 'arcade', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); game.moments = [];
      S = {
        f: 0, t: 0, level: 0, L: null, L0: null, phase: 'intro', phaseT: 0, time: 0, timeMax: 1, lastSec: 99,
        chain: 0, chainT: 0, best: 0, total: 0, fails: 0, retry: false,
        parts: new Particles(), texts: new Texts(), shake: new Shake(), shards: [], rings: [], segs: [], ends: [],
        flash: 0, slow: 0, hitstop: 0, bot: null,
      };
      game.cursor = { x: 540, y: 1650, visible: false, down: false };
      startLevel(1, false);
    },
    pointer(type, x, y) {
      if (type !== 'down') return;
      if (S.phase === 'fail') { if (S.phaseT > 0.8) startLevel(S.level, true); return; }
      if (S.phase === 'done') { if (S.phaseT > 1) startLevel(1, false); return; }
      if (S.phase !== 'play' && S.phase !== 'intro') return;
      let best = null, bd = PR + 45;
      for (const p of S.L.prisms) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
      if (best) tapPrism(best);
    },
    state() {
      return { level: S.level, phase: S.phase, time: +S.time.toFixed(2), left: S.L.crystals.filter((c) => !c.dead).length, chain: S.chain, best: S.best, fails: S.fails, total: S.total };
    },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.35; }
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2.5);
      for (const s of S.shards) { s.life -= dt; s.vx *= Math.pow(0.97, dt * 60); s.vy = s.vy * Math.pow(0.97, dt * 60) + 900 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt; }
      S.shards = S.shards.filter((s) => s.life > 0);
      for (const r of S.rings) r.age += dt;
      S.rings = S.rings.filter((r) => r.age < 0.5);
      if (game.bot) bot(dt);
      if (S.phase === 'intro' && S.phaseT > 0.9) { S.phase = 'play'; S.phaseT = 0; }
      const out = stepWorld(S.L, dt, onShatter, true);
      S.segs = out.segs; S.ends = out.ends;
      for (const c of S.L.crystals) if (!c.dead && c.lit && (S.f % 4 === 0)) {
        const a = R() * TAU; S.parts.add({ x: c.x + Math.cos(a) * CR, y: c.y + Math.sin(a) * CR, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, life: 0.35, size: 5, color: CORE[c.c] });
      }
      S.chainT -= dt; if (S.chainT <= 0) S.chain = 0;
      const left = S.L.crystals.filter((c) => !c.dead).length;
      if (S.phase === 'play') {
        if (left === 0) clearLevel();
        else {
          S.time -= dt;
          const sec = Math.ceil(S.time);
          if (S.time < 3 && sec !== S.lastSec) { S.lastSec = sec; sfx('bounce', 8 - sec, 0.6); }
          if (S.time <= 0) failLevel();
        }
      } else if (S.phase === 'clear' && S.phaseT > 2.0) {
        if (S.level >= MAXLV) { S.phase = 'done'; S.phaseT = 0; sfx('win'); game.moments.push({ frame: S.f, kind: 'done', level: S.level }); }
        else startLevel(S.level + 1, false);
      } else if (S.phase === 'fail' && game.bot && S.phaseT > 2.6) startLevel(S.level, true);
      else if (S.phase === 'done' && game.bot && S.phaseT > 4) startLevel(1, false);
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.save(); ctx.translate(sx, sy);
      for (const e of S.L.emitters) drawEmitter(ctx, e);
      drawBeams(ctx);
      for (const p of S.L.prisms) drawPrism(ctx, p);
      for (const c of S.L.crystals) if (!c.dead) drawCrystal(ctx, c);
      drawFx(ctx);
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      drawHud(ctx);
    },
  };

  function startLevel(n, retry) {
    if (retry) S.L = clone(S.L0);
    else { S.level = n; S.L0 = genLevel(n); S.L = clone(S.L0); }
    if (n === 1 && !retry) { S.total = 0; }
    S.retry = retry; S.phase = 'intro'; S.phaseT = 0; S.chain = 0; S.lastSec = 99;
    S.shards = []; S.rings = [];
    const L = S.L;
    let tm = 2.3 + L.solveT + 0.3 - Math.min(0.12 * n, 1.1);
    for (const p of L.prisms) tm += 0.65 + 0.27 * p.taps0;
    S.timeMax = S.time = tm;
    S.texts.add(retry ? 'TRY AGAIN' : `LEVEL ${n}`, 540, 960, { size: 110, color: retry ? '#FFD23F' : '#fff', life: 1.0, vy: -20 });
    sfx('whoosh', 0, 0.7);
    botStart(retry);
  }
  function tapPrism(p) {
    p.k = (p.k + 1) % 8; p.ang += Q; p.kick = 1;
    sfx('click', 0, 0.8); sfx('snap', 0, 0.25);
    S.parts.burst(R, p.x, p.y, 8, { speed: 300, color: ['#fff', '#cfe8ff'], life: 0.3, size: 5 });
  }
  function onShatter(c) {
    S.chain++; S.chainT = 0.9; S.total++; if (S.chain > S.best) S.best = S.chain;
    const ch = S.chain;
    sfx('chime', Math.min(ch - 1, 11), 0.8); sfx('pop', ch, 0.45);
    if (ch >= 4) sfx('boom', Math.min(ch, 10), 0.35);
    S.shake.add(Math.min(16, 4 + ch * 1.1)); S.flash = Math.min(0.45, S.flash + 0.08);
    for (let i = 0; i < 14; i++) {
      const a = R() * TAU, sp = R.range(250, 900);
      S.shards.push({ x: c.x, y: c.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 200, rot: R() * TAU, vr: R.range(-12, 12), s: R.range(8, 20), c: c.c, life: R.range(0.5, 1.0) });
    }
    S.parts.burst(R, c.x, c.y, 22, { speed: 650, color: [COL[c.c], CORE[c.c], '#fff'], life: 0.6, size: 9 });
    S.rings.push({ x: c.x, y: c.y, c: c.c, age: 0 });
    if (ch >= 3) game.moments.push({ frame: S.f, kind: 'chain', combo: ch, level: S.level });
    if (ch === 4 || ch === 7 || ch === 10 || ch === 13) {
      sfx('combo', ch); S.hitstop = 3; S.slow = 0.55;
      S.texts.list = S.texts.list.filter((t) => !t.big);
      S.texts.add(ch >= 10 ? `MEGA CHAIN x${ch}!` : `CHAIN x${ch}!`, 540, 860, { size: ch >= 7 ? 100 : 86, color: '#FFD23F', life: 1.2, vy: -40 });
    }
  }
  function clearLevel() {
    S.phase = 'clear'; S.phaseT = 0; S.flash = 0.6;
    sfx('win', 0, 0.9);
    const close = S.time < 1.2;
    S.texts.add(`LEVEL ${S.level} CLEAR!`, 540, 1000, { size: 90, color: '#7CF29A', life: 1.8, vy: -25 });
    if (close) S.texts.add(`${S.time.toFixed(1)}s LEFT!`, 540, 1110, { size: 70, color: '#FFD23F', life: 1.8, vy: -25 });
    for (const e of S.L.emitters) S.parts.burst(R, e.x, e.y - 60, 30, { speed: 700, color: ['#fff', ...COL], life: 0.8, size: 8 });
    game.moments.push({ frame: S.f, kind: close ? 'close' : 'clear', level: S.level, left: +S.time.toFixed(2) });
  }
  function failLevel() {
    S.phase = 'fail'; S.phaseT = 0; S.time = 0; S.L.dark = true; S.fails++; S.texts.list = [];
    sfx('lose'); S.shake.add(26);
    game.moments.push({ frame: S.f, kind: 'fail', level: S.level });
  }

  // ---------- drawing ----------
  function drawEmitter(ctx, e) {
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.a + Math.PI / 2);
    ctx.fillStyle = '#1a1d3a'; ctx.strokeStyle = '#7CF2FF'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(-44, -30, 88, 110, 18); ctx.fill(); ctx.stroke();
    const on = !S.L.dark;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = on ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath(); ctx.arc(0, -30, 40, 0, TAU); ctx.fill();
    ctx.fillStyle = on ? '#fff' : '#444';
    ctx.beginPath(); ctx.arc(0, -30, 18, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function drawBeams(ctx) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    const passes = [[38, 0.1], [16, 0.32], [6, 0.95]];
    for (let pi = 0; pi < 3; pi++) {
      const [w, al] = passes[pi];
      for (let i = 0; i < S.segs.length; i++) {
        const s = S.segs[i];
        const col = s.c < 0 ? (pi === 2 ? '#ffffff' : '#bfe9ff') : pi === 2 ? CORE[s.c] : COL[s.c];
        ctx.globalAlpha = al * s.a; ctx.strokeStyle = col;
        ctx.lineWidth = w * (1 + 0.08 * Math.sin(S.t * 31 + i * 1.7)) * (s.c < 0 ? 1.15 : 1);
        ctx.beginPath(); ctx.moveTo(s.x0, s.y0); ctx.lineTo(s.x1, s.y1); ctx.stroke();
      }
    }
    for (const e of S.ends) {
      ctx.globalAlpha = 0.5 * e.a; ctx.fillStyle = COL[e.c];
      ctx.beginPath(); ctx.arc(e.x, e.y, 16 + 4 * Math.sin(S.t * 40), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function drawPrism(ctx, p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.disp + Math.PI / 2);
    const sc = 1 + p.kick * 0.18; ctx.scale(sc, sc);
    if (p.lit) {
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, 0, 10, 0, 0, PR * 1.8);
      g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, PR * 1.8, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    const v = [[0, -PR * 1.05], [PR * 0.9, PR * 0.55], [-PR * 0.9, PR * 0.55]];
    const g = ctx.createLinearGradient(-PR, 0, PR, 0);
    g.addColorStop(0, 'rgba(255,61,110,0.45)'); g.addColorStop(0.5, 'rgba(61,255,139,0.35)'); g.addColorStop(1, 'rgba(61,165,255,0.45)');
    ctx.fillStyle = g; ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(...v[0]); ctx.lineTo(...v[1]); ctx.lineTo(...v[2]); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -PR * 1.05); ctx.lineTo(0, PR * 0.55); ctx.moveTo(-PR * 0.45, -PR * 0.25); ctx.lineTo(0, PR * 0.1); ctx.stroke();
    ctx.restore();
    // rotate hint ring
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 3; ctx.setLineDash([10, 12]);
    ctx.lineDashOffset = -S.t * 30;
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 26, 0, TAU); ctx.stroke(); ctx.restore();
  }
  function hexPath(ctx, r, phi) {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = phi + k * TAU / 6; const x = Math.cos(a) * r, y = Math.sin(a) * r; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.closePath();
  }
  function drawCrystal(ctx, c) {
    const ch = Math.min(1, c.charge);
    const jx = Math.sin(S.t * 70 + c.x) * ch * 5, jy = Math.cos(S.t * 63 + c.y) * ch * 5;
    const fy = Math.sin(S.t * 2 + c.x * 0.01) * 4;
    ctx.save(); ctx.translate(c.x + jx, c.y + jy + fy);
    const sc = 1 + ch * 0.18; ctx.scale(sc, sc);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, 0, 5, 0, 0, CR * 2.2);
    g.addColorStop(0, COL[c.c]); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.25 + ch * 0.6; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, CR * 2.2, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    hexPath(ctx, CR, c.phi);
    ctx.fillStyle = '#0d0b22'; ctx.fill();
    ctx.globalAlpha = 0.55 + ch * 0.45; ctx.fillStyle = COL[c.c]; ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 5; ctx.strokeStyle = CORE[c.c]; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2.5;
    hexPath(ctx, CR * 0.5, c.phi); ctx.stroke();
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = c.phi + k * TAU / 6; ctx.moveTo(Math.cos(a) * CR * 0.5, Math.sin(a) * CR * 0.5); ctx.lineTo(Math.cos(a) * CR, Math.sin(a) * CR); }
    ctx.stroke();
    if (ch > 0.05) { ctx.globalAlpha = ch * 0.8; ctx.fillStyle = '#fff'; hexPath(ctx, CR * 0.5, c.phi); ctx.fill(); ctx.globalAlpha = 1; }
    ctx.restore();
  }
  function drawFx(ctx) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const r of S.rings) {
      const k = r.age / 0.5;
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = COL[r.c]; ctx.lineWidth = 14 * (1 - k) + 2;
      ctx.beginPath(); ctx.arc(r.x, r.y, 40 + k * 200, 0, TAU); ctx.stroke();
    }
    for (const s of S.shards) {
      ctx.globalAlpha = Math.min(1, s.life * 2); ctx.fillStyle = s.life > 0.6 ? CORE[s.c] : COL[s.c];
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot);
      ctx.beginPath(); ctx.moveTo(0, -s.s); ctx.lineTo(s.s * 0.6, s.s * 0.5); ctx.lineTo(-s.s * 0.5, s.s * 0.4); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  function drawHud(ctx) {
    drawText(ctx, `LEVEL ${S.level}`, 70, 250, 56, '#fff', '#000', 'left');
    const left = S.L.crystals.filter((c) => !c.dead).length;
    drawText(ctx, `${left}`, 850, 250, 56, '#fff', '#000', 'right');
    ctx.save(); ctx.translate(895, 250); hexPath(ctx, 24, 0); ctx.fillStyle = '#B48CFF'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.restore();
    const k = Math.max(0, S.time / S.timeMax);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.roundRect(70, 300, 850, 26, 13); ctx.fill();
    const low = k < 0.3 && S.phase === 'play';
    const blink = low && Math.floor(S.t * 8) % 2 === 0;
    ctx.fillStyle = k > 0.45 ? '#7CF2FF' : k > 0.25 ? '#FFD23F' : (blink ? '#fff' : '#FF3D6E');
    if (k > 0) { ctx.beginPath(); ctx.roundRect(70, 300, Math.max(26, 850 * k), 26, 13); ctx.fill(); }
    if (low) {
      const g = ctx.createRadialGradient(540, 1000, 520, 540, 1000, 1250);
      g.addColorStop(0, 'rgba(255,0,60,0)'); g.addColorStop(1, `rgba(255,0,60,${0.25 + 0.15 * Math.sin(S.t * 14)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.3})`; ctx.fillRect(0, 0, W, H); }
    if (S.phase === 'fail') {
      ctx.fillStyle = `rgba(10,0,8,${Math.min(0.65, S.phaseT * 1.2)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'OUT OF LIGHT', 540, 900, 104, '#FF3D6E');
      drawText(ctx, `LEVEL ${S.level}  ·  TAP TO RETRY`, 540, 1020, 44, '#fff');
    } else if (S.phase === 'done') {
      ctx.fillStyle = `rgba(4,2,14,${Math.min(0.7, S.phaseT)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'SPECTRUM', 540, 840, 120, '#FFD23F');
      drawText(ctx, 'COMPLETE!', 540, 970, 120, '#fff');
      drawText(ctx, `${S.total} CRYSTALS  ·  BEST CHAIN ${S.best}`, 540, 1100, 44, '#cfd6ff');
    }
  }

  // ---------- bot: plays like a human, rotating each prism into place (sometimes overshooting) ----------
  function botStart(retry) {
    const plan = [...S.L.prisms].sort((a, b) => a.x - b.x).map((p) => ({ p, extra: !retry && S.level >= 3 && R() < 0.4 }));
    S.bot = { i: 0, phase: 'think', t: retry ? 0.2 : R.range(0.35, 0.7), plan, press: 0 };
  }
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (!b) return;
    if (b.press > 0) { b.press -= dt; if (b.press <= 0) c.down = false; }
    if (S.phase !== 'play') { if (S.phase !== 'intro') { c.visible = false; c.down = false; } return; }
    c.visible = true; b.t -= dt;
    if (b.phase === 'think') { if (b.t <= 0) { b.phase = 'move'; b.t = 0.3; } return; }
    const it = b.plan[b.i];
    if (!it) { c.y += (1650 - c.y) * Math.min(1, dt * 3); return; }
    const p = it.p, tx = p.x + 20, ty = p.y + 30;
    c.x += (tx - c.x) * Math.min(1, dt * 14); c.y += (ty - c.y) * Math.min(1, dt * 14);
    if (b.phase === 'move') { if (b.t <= 0) { b.phase = 'tap'; b.t = 0; } return; }
    if (b.t > 0) return;
    const need = (p.sol - p.k + 8) % 8;
    const tap = () => { game.pointer('down', p.x, p.y); c.down = true; b.press = 0.09; };
    if (need === 0 && it.extra) { tap(); it.extra = false; b.t = 0.55; }
    else if (need === 0) { b.i++; b.phase = 'move'; b.t = 0.3; }
    else { tap(); b.t = 0.24; }
  }

  Juice.runGame(game);
})();
