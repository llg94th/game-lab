// Domino Town — original prototype. A little block town is one giant chain reaction waiting to happen,
// but the streets have gaps. You get exactly 3 dominoes: place them, aim them, push, and watch how much
// of the town goes down (dominoes, columns, houses, towers, rolling balls).
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx } = Juice;
  const TAU = Math.PI * 2, DEG = Math.PI / 180, P = 0.62; // P: oblique projection (screenY = y - z*P)
  const SP = 54; // domino spacing along a street
  const BX0 = 50, BX1 = 1030, BY0 = 450, BY1 = 1470; // town board
  const BTN = { x: 540, y: 1600, w: 380, h: 116 };
  const KIND = {
    dom: { hf: 7, hs: 24, h: 86, K: 27, hz: 86 },
    col: { hf: 20, hs: 20, h: 210, K: 12, hz: 210 },
    house: { hf: 42, hs: 54, h: 96, K: 15, hz: 96 },
    tower: { hf: 34, hs: 34, h: 270, K: 8.5, hz: 270 },
    ball: { r: 26, hz: 52 },
  };
  const LIGHT = norm3([-0.45, 0.35, 0.82]);
  let R, S, sky;

  function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }
  const rgb = (c, m = 1, a = 1) => `rgba(${Math.min(255, c[0] * m) | 0},${Math.min(255, c[1] * m) | 0},${Math.min(255, c[2] * m) | 0},${a})`;

  // ---------- town builder (turtle walks the streets, dropping dominoes) ----------
  function builder() {
    const B = { objs: [], roads: [], slots: [], decor: [], domI: 0 };
    B.add = (kind, x, y, yaw, extra) => {
      const k = KIND[kind];
      const o = Object.assign({ kind, x, y, yaw, st: 'stand', th: 0, w: 0, d: null, e: 0, id: B.objs.length, mine: false, spin: 0, vx: 0, vy: 0 }, k, extra || {});
      if (kind === 'dom') o.col = hsl(B.domI++ * 8 + 330, 78, 60);
      else if (kind === 'col') o.col = [238, 232, 218];
      else if (kind === 'house') { o.col = [[255, 228, 176], [196, 228, 255], [255, 204, 204], [214, 244, 200]][o.id % 4]; o.roof = [[214, 72, 62], [64, 112, 206], [96, 92, 120], [232, 132, 52]][o.id % 4]; }
      else if (kind === 'tower') o.col = [[132, 160, 204], [176, 146, 208]][o.id % 2];
      else if (kind === 'ball') o.col = [[255, 92, 92], [255, 190, 60], [90, 200, 255]][o.id % 3];
      B.objs.push(o); return o;
    };
    B.turtle = (x, y, hdeg, road = true) => {
      const t = { x, y, h: hdeg * DEG, road: [[x, y]] };
      if (road) B.roads.push(t.road);
      t.adv = (d) => { t.x += Math.cos(t.h) * d; t.y += Math.sin(t.h) * d; t.road.push([t.x, t.y]); };
      t.place = () => B.add('dom', t.x, t.y, t.h);
      t.go = (n) => { for (let i = 0; i < n; i++) { t.adv(SP); t.place(); } return t; };
      t.gap = (k) => { const m = (SP * (k + 1)) / 2; B.slots.push({ x: t.x + Math.cos(t.h) * m, y: t.y + Math.sin(t.h) * m, yaw: t.h }); t.adv(SP * k); return t; };
      t.arc = (r, deg) => {
        const tot = deg * DEG, n = Math.max(1, Math.round((Math.abs(tot) * r) / SP)), st = tot / n, ch = 2 * r * Math.sin(Math.abs(st) / 2);
        for (let i = 0; i < n; i++) { t.h += st / 2; t.adv(ch); t.h += st / 2; t.place(); }
        return t;
      };
      t.item = (kind, pre, post = 0) => { t.adv(pre); B.add(kind, t.x, t.y, t.h); if (post) t.adv(post); return t; };
      t.split = (lat) => {
        t.adv(SP);
        const px = -Math.sin(t.h), py = Math.cos(t.h), out = [];
        for (const s of [1, -1]) {
          const c = B.turtle(t.x + px * lat * s, t.y + py * lat * s, t.h / DEG);
          c.road.unshift([t.x - Math.cos(t.h) * SP, t.y - Math.sin(t.h) * SP]);
          c.place(); out.push(c);
        }
        return out;
      };
      return t;
    };
    return B;
  }

  const LEVELS = [
    {
      name: 'MAIN STREET', fail: 1,
      build(B) {
        const t = B.turtle(150, 640, 0); t.place();
        t.go(4).gap(2).go(5).arc(170, 180).go(1).item('col', 67, 146).go(2).gap(2).go(1)
          .arc(100, -90).go(2).arc(100, -90).go(2).gap(2).go(2).item('ball', 73);
        B.add('house', 770, t.y, 0); B.add('house', 890, t.y, 0);
        B.roads.push([[t.x, t.y], [1000, t.y]]);
      },
    },
    {
      name: 'THE PARK', fail: -1,
      build(B) {
        const t = B.turtle(540, 500, 90); t.place();
        t.go(2).gap(2).go(1);
        const [a, b] = t.split(30);
        a.arc(140, 90).go(2).arc(120, -90).go(1).gap(2).go(1).arc(110, -90).go(1).item('ball', 73);
        b.arc(140, -90).go(2).arc(120, 90).go(1).gap(2).go(1).arc(110, 90).go(1).item('ball', 73);
        B.add('house', 492, a.y, 0); B.add('house', 588, a.y, 0);
        B.roads.push([[a.x, a.y], [b.x, b.y]]);
        B.decor.push({ k: 'fountain', x: 540, y: 1090 });
      },
    },
    {
      name: 'DOWNTOWN', fail: -1,
      build(B) {
        const t = B.turtle(150, 1395, 0); t.place();
        t.go(2).item('house', 89, 76).go(2).gap(2).go(2).arc(110, -180)
          .go(1).item('tower', 81, 216).go(2).arc(110, 180)
          .go(1).gap(2).go(2).item('col', 67, 146).go(2).arc(110, -180)
          .go(1).item('house', 89, 76).go(1).gap(2).go(2).arc(110, 180)
          .go(1).item('tower', 81);
        B.add('house', 690, t.y, 0); B.add('house', 822, t.y, 0);
        B.roads.push([[t.x, t.y], [1000, t.y]]);
      },
    },
  ];

  // ---------- geometry ----------
  const LOCAL = [];
  for (let i = 0; i < 8; i++) LOCAL.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : 0]);
  // side faces: q0 bottom, q1 top above it, q2 top, q3 bottom (so bilinear(a along bottom, b up) works)
  const FACES = [[0, 4, 6, 2, -1, 0, 0], [1, 5, 7, 3, 1, 0, 0], [0, 4, 5, 1, 0, -1, 0], [2, 6, 7, 3, 0, 1, 0], [4, 5, 7, 6, 0, 0, 1]];
  function tilt(o, rx, ry, z, isDir) {
    // rotate a point (relative xy to the object centre, z) about the pivot line by o.th
    if (!o.th) return [o.x * (isDir ? 0 : 1) + rx, o.y * (isDir ? 0 : 1) + ry, z];
    const d = o.d, px = -d[1], py = d[0], c = Math.cos(o.th), s = Math.sin(o.th);
    const u = rx * d[0] + ry * d[1] - (isDir ? 0 : o.e), w = rx * px + ry * py;
    const u2 = u * c + z * s, v2 = -u * s + z * c, base = isDir ? 0 : o.e;
    return [(isDir ? 0 : o.x) + d[0] * (base + u2) + px * w, (isDir ? 0 : o.y) + d[1] * (base + u2) + py * w, v2];
  }
  function computePts(o) {
    if (o.kind === 'ball') return;
    const fx = Math.cos(o.yaw), fy = Math.sin(o.yaw), sx = -fy, sy = fx;
    const sq = o.sq ?? 1;
    o.pts = LOCAL.map(([a, b, c]) => { const p = tilt(o, fx * a * o.hf + sx * b * o.hs, fy * a * o.hf + sy * b * o.hs, c * o.h, false); p[2] *= sq; return p; });
    o.nrm = FACES.map((f) => tilt(o, fx * f[4] + sx * f[5], fy * f[4] + sy * f[5], f[6], true));
    let ay = 0; for (const p of o.pts) ay += p[1]; o.key = ay / 8;
  }
  // segment (2D) vs target footprint, expanded by m
  function segHits(ax, ay, bx, by, T, m) {
    if (T.kind === 'ball') {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      let t = L ? ((T.x - ax) * dx + (T.y - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      return Math.hypot(ax + dx * t - T.x, ay + dy * t - T.y) <= T.r + m;
    }
    const fx = Math.cos(T.yaw), fy = Math.sin(T.yaw);
    const lu = (x, y) => (x - T.x) * fx + (y - T.y) * fy, ls = (x, y) => -(x - T.x) * fy + (y - T.y) * fx;
    const u0 = lu(ax, ay), s0 = ls(ax, ay), u1 = lu(bx, by), s1 = ls(bx, by);
    let t0 = 0, t1 = 1;
    const clip = (p, q) => { if (Math.abs(p) < 1e-9) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
    const hu = T.hf + m, hs = T.hs + m, du = u1 - u0, ds = s1 - s0;
    return clip(-du, u0 + hu) && clip(du, hu - u0) && clip(-ds, s0 + hs) && clip(ds, hs - s0);
  }
  function fallerHits(F, T) {
    const pts = F.pts, hz = T.hz;
    // sample "vertical" lines through the body on a grid across its footprint (so wide bodies hit narrow targets)
    const mix = (i, j, k, l, a, b) => {
      const p = pts[i], q = pts[j], r = pts[k], s = pts[l], out = [0, 0, 0];
      for (let c = 0; c < 3; c++) { const u = p[c] + (q[c] - p[c]) * b, v = r[c] + (s[c] - r[c]) * b; out[c] = u + (v - u) * a; }
      return out;
    };
    const edges = [];
    for (const a of [0, 0.25, 0.5, 0.75, 1]) for (const b of [0, 0.5, 1]) edges.push([mix(0, 1, 2, 3, a, b), mix(4, 5, 6, 7, a, b)]);
    for (const [a0, b0] of edges) {
      let a = a0, b = b0;
      if (a[2] > hz && b[2] > hz) continue;
      if (b[2] > hz) { const t = (hz - a[2]) / (b[2] - a[2]); b = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, hz]; }
      else if (a[2] > hz) { const t = (hz - b[2]) / (a[2] - b[2]); a = [b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t, hz]; }
      if (segHits(a[0], a[1], b[0], b[1], T, 1)) return true;
    }
    // top edges (a falling body's top face sweeping low)
    for (const [i, j] of [[4, 5], [6, 7], [4, 6], [5, 7]]) {
      const a = pts[i], b = pts[j];
      if (a[2] > hz || b[2] > hz) continue;
      if (segHits(a[0], a[1], b[0], b[1], T, 1)) return true;
    }
    return false;
  }

  // ---------- backgrounds ----------
  function makeSky() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#16324f'); g.addColorStop(0.5, '#1d4a5e'); g.addColorStop(1, '#0f2233');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    const r = makeRng(5);
    for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(255,255,255,${r.range(0.03, 0.12)})`; x.beginPath(); x.arc(r() * W, r() * H, r.range(2, 6), 0, TAU); x.fill(); }
    return c;
  }
  function makeBoard(L) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'), r = makeRng(31 + L.n);
    x.fillStyle = '#2d5a32'; x.beginPath(); x.roundRect(BX0, BY0 + 26, BX1 - BX0, BY1 - BY0, 46); x.fill();
    x.fillStyle = '#5f4630'; x.beginPath(); x.roundRect(BX0, BY0 + 14, BX1 - BX0, BY1 - BY0, 46); x.fill();
    const g = x.createLinearGradient(0, BY0, 0, BY1);
    g.addColorStop(0, '#8fd16f'); g.addColorStop(1, '#6db456');
    x.fillStyle = g; x.beginPath(); x.roundRect(BX0, BY0, BX1 - BX0, BY1 - BY0, 46); x.fill();
    x.save(); x.beginPath(); x.roundRect(BX0, BY0, BX1 - BX0, BY1 - BY0, 46); x.clip();
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '40,90,30' : '200,240,150'},${r.range(0.08, 0.2)})`; x.fillRect(BX0 + r() * (BX1 - BX0), BY0 + r() * (BY1 - BY0), 3, 7); }
    const stroke = (w, col, dash) => {
      x.lineWidth = w; x.strokeStyle = col; x.lineCap = 'round'; x.lineJoin = 'round'; x.setLineDash(dash || []);
      for (const rd of L.roads) { x.beginPath(); rd.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.stroke(); }
      x.setLineDash([]);
    };
    stroke(128, '#d8d0bd'); stroke(104, '#5d6573'); stroke(5, 'rgba(255,214,90,0.7)', [22, 26]);
    for (const d of L.decor) {
      if (d.k === 'fountain') {
        x.fillStyle = '#c9c2b0'; x.beginPath(); x.ellipse(d.x, d.y, 120, 80, 0, 0, TAU); x.fill();
        x.fillStyle = '#4fb6e8'; x.beginPath(); x.ellipse(d.x, d.y, 100, 64, 0, 0, TAU); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.5)'; x.beginPath(); x.ellipse(d.x - 20, d.y - 14, 40, 14, 0, 0, TAU); x.fill();
      }
    }
    // bushes away from everything
    const clear = (px, py) => L.objs.every((o) => Math.hypot(o.x - px, o.y - py) > 90) && L.roads.every((rd) => rd.every(([qx, qy]) => Math.hypot(qx - px, qy - py) > 85)) && L.decor.every((d) => Math.hypot(d.x - px, d.y - py) > 140);
    for (let i = 0, n = 0; i < 400 && n < 26; i++) {
      const px = r.range(BX0 + 40, BX1 - 40), py = r.range(BY0 + 40, BY1 - 40);
      if (!clear(px, py)) continue; n++;
      const s = r.range(18, 30);
      x.fillStyle = 'rgba(20,60,20,0.35)'; x.beginPath(); x.ellipse(px + 8, py + 6, s * 1.1, s * 0.6, 0, 0, TAU); x.fill();
      x.fillStyle = r() < 0.5 ? '#3f9a48' : '#4daa4f'; x.beginPath(); x.arc(px, py - s * 0.4, s, 0, TAU); x.fill();
      x.fillStyle = 'rgba(255,255,255,0.18)'; x.beginPath(); x.arc(px - s * 0.3, py - s * 0.75, s * 0.4, 0, TAU); x.fill();
    }
    x.restore();
    return c;
  }

  // ---------- game ----------
  const game = {
    music: 'chill', moments: [],
    init(seed) {
      R = makeRng(seed); sky = sky || makeSky(); game.moments = [];
      S = { f: 0, t: 0, level: 1, attempt: 0, L: null, phase: 'intro', phaseT: 0, parts: new Particles(), texts: new Texts(), shake: new Shake(),
        flash: 0, slow: 0, hitstop: 0, idle: 0, chain: 0, pct: 0, shownPct: 0, ghost: null, won: false, full: false, keep: null, bot: null };
      game.cursor = { x: 540, y: 1650, visible: false, down: false };
      startLevel(1);
    },
    pointer(type, x, y) {
      if (S.phase === 'result') {
        if (type === 'down' && S.phaseT > 0.8) { if (S.won) nextLevel(); else retry(); }
        return;
      }
      if (S.phase !== 'plan') return;
      const mines = S.L.objs.filter((o) => o.mine);
      if (type === 'down') {
        if (Math.abs(x - BTN.x) < BTN.w / 2 && Math.abs(y - BTN.y) < BTN.h / 2) { if (mines.length === 3) push(); return; }
        const near = mines.find((o) => Math.hypot(o.x - x, o.y - y) < 46);
        if (near) { S.L.objs.splice(S.L.objs.indexOf(near), 1); sfx('draw', 0, 0.5); return; }
        if (mines.length >= 3) return;
        S.ghost = { x, y, yaw: autoYaw(x, y), sx: x, sy: y, aimed: false };
        S.ghost.ok = validSpot(x, y);
      } else if (type === 'move' && S.ghost) {
        const dx = x - S.ghost.sx, dy = y - S.ghost.sy;
        if (Math.hypot(dx, dy) > 24) { S.ghost.yaw = Math.atan2(dy, dx); S.ghost.aimed = true; }
      } else if (type === 'up' && S.ghost) {
        const g = S.ghost; S.ghost = null;
        if (!g.ok) { sfx('lose', 0, 0.2); return; }
        const o = addMine(g.x, g.y, g.yaw);
        sfx('snap', 0, 0.6); sfx('pop', 4 + mines.length * 3, 0.5);
        S.parts.burst(R, o.x, o.y - 30, 12, { speed: 300, color: ['#FFD23F', '#fff'], life: 0.4, size: 6 });
      }
    },
    key(k) { if (k === ' ' || k === 'Enter') { if (S.phase === 'plan' && S.L.objs.filter((o) => o.mine).length === 3) push(); } },
    state() {
      return { level: S.level, attempt: S.attempt, phase: S.phase, pct: S.pct, chain: S.chain, placed: S.L.objs.filter((o) => o.mine).length, won: S.won };
    },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.4; }
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2.2);
      if (game.bot) bot(dt);
      if (S.phase === 'intro' && S.phaseT > 1.1) { S.phase = 'plan'; S.phaseT = 0; }
      if (S.phase === 'run') runPhysics(dt);
      if (S.phase === 'result' && game.bot && S.phaseT > 2.8) { if (S.won) nextLevel(); else retry(); }
      const target = S.pct;
      S.shownPct += (target - S.shownPct) * Math.min(1, dt * 10);
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(sky, 0, 0);
      ctx.save(); ctx.translate(sx, sy);
      ctx.drawImage(S.L.bg, 0, 0);
      drawWorld(ctx);
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      drawHud(ctx);
    },
  };

  function startLevel(n) {
    const spec = LEVELS[(n - 1) % LEVELS.length];
    const B = builder(); spec.build(B);
    B.n = n; B.name = spec.name; B.spec = spec;
    for (const o of B.objs) { computePts(o); o.rise = 0.05 + ((o.y - BY0) / (BY1 - BY0)) * 0.55 + R() * 0.08; }
    B.starter = B.objs[0];
    B.total = B.objs.length;
    B.bg = makeBoard(B);
    S.L = B; S.level = n; S.phase = 'intro'; S.phaseT = 0; S.chain = 0; S.pct = 0; S.idle = 0; S.won = false; S.full = false; S.ghost = null;
    if (S.keep) { for (const m of S.keep) addMine(m.x, m.y, m.yaw); S.keep = null; }
    sfx('lantern', n, 0.6);
    S.texts.add(S.attempt ? 'TRY AGAIN' : `LEVEL ${n}`, 540, 960, { size: 110, color: S.attempt ? '#FFD23F' : '#fff', life: 1.1, vy: -20 });
    S.bot = { stage: 'wait', t: S.attempt ? 1.0 : 1.7, i: 0, plan: botPlan() };
    game.cursor.visible = false;
  }
  function nextLevel() { S.attempt = 0; S.keep = null; startLevel(S.level + 1); }
  function retry() {
    S.attempt++;
    S.keep = game.bot ? null : S.L.objs.filter((o) => o.mine).map((o) => ({ x: o.x, y: o.y, yaw: o.yaw }));
    startLevel(S.level);
  }
  function addMine(x, y, yaw) {
    const o = S.L.objs.length;
    const m = Object.assign({ kind: 'dom', x, y, yaw, st: 'stand', th: 0, w: 0, d: null, e: 0, id: o, mine: true, col: [255, 206, 60], rise: 0, born: S.t }, KIND.dom);
    computePts(m); S.L.objs.push(m); return m;
  }
  function autoYaw(x, y) {
    let best = null, bd = 1e9;
    for (const o of S.L.objs) { if (o.kind !== 'dom' || o.mine) continue; const d = Math.hypot(o.x - x, o.y - y); if (d < bd) { bd = d; best = o; } }
    if (!best) return 0;
    const fx = Math.cos(best.yaw), fy = Math.sin(best.yaw);
    return (x - best.x) * fx + (y - best.y) * fy >= 0 ? best.yaw : best.yaw + Math.PI;
  }
  function validSpot(x, y) {
    if (x < BX0 + 30 || x > BX1 - 30 || y < BY0 + 30 || y > BY1 - 30) return false;
    return S.L.objs.every((o) => (o.kind === 'ball' ? Math.hypot(o.x - x, o.y - y) > o.r + 22 : !segHits(x, y, x, y, o, 22)));
  }

  // ---------- chain reaction ----------
  function push() {
    const o = S.L.starter;
    S.phase = 'run'; S.phaseT = 0; S.idle = 0; game.cursor.visible = false;
    startFall(o, [Math.cos(o.yaw), Math.sin(o.yaw)], 2.4);
    sfx('whoosh', 0, 0.5); sfx('snap', 0, 0.6);
    S.texts.add('PUSH!', o.x, o.y - 120, { size: 70, color: '#FFD23F', life: 0.8, vy: -90 });
  }
  function startFall(o, dir, w0) {
    o.st = 'fall'; o.d = dir; o.th = 0.0001; o.w = w0;
    const fx = Math.cos(o.yaw), fy = Math.sin(o.yaw);
    o.e = Math.abs(dir[0] * fx + dir[1] * fy) * o.hf + Math.abs(-dir[0] * fy + dir[1] * fx) * o.hs;
    if (!o.mine) S.chain++;
    updatePct();
  }
  function updatePct() {
    let n = 0, t = 0;
    for (const o of S.L.objs) { if (o.mine) continue; t++; if (o.st !== 'stand') n++; }
    S.pct = Math.round((n / t) * 100);
    if (n === t && !S.full) {
      S.full = true; S.slow = 0.9; S.flash = 0.5;
      game.moments.push({ frame: S.f, kind: 'last', level: S.level, score: 50 });
    }
  }
  // returns false if the target blocks instead of toppling (domino hit side-on)
  function hitTarget(T, d, speed) {
    if (T.kind === 'ball') {
      T.st = 'roll'; T.vx = d[0] * speed; T.vy = d[1] * speed; sfx('bounce', 3, 0.6);
      if (!T.mine) S.chain++; updatePct(); return true;
    }
    let dir = d;
    if (T.kind === 'dom') {
      const nx = Math.cos(T.yaw), ny = Math.sin(T.yaw), dd = d[0] * nx + d[1] * ny;
      if (Math.abs(dd) < 0.34) return false;
      dir = dd > 0 ? [nx, ny] : [-nx, -ny];
    }
    startFall(T, dir, T.kind === 'dom' ? 2.2 : 1.2);
    return true;
  }
  const SPEED = { dom: 560, col: 700, house: 640, tower: 860 };
  function runPhysics(dt) {
    const objs = S.L.objs;
    let moving = 0;
    for (const o of objs) {
      if (o.st === 'down' && o.sq > 0.45) { o.sq = Math.max(0.45, o.sq - dt * 3); computePts(o); }
      if (o.st === 'fall') {
        moving++;
        o.w += o.K * (Math.sin(o.th) + 0.12) * dt; o.th += o.w * dt;
        const landed = o.th >= Math.PI / 2;
        if (landed) o.th = Math.PI / 2;
        computePts(o);
        const reach = o.h + o.hf + o.hs + 90;
        for (const T of objs) {
          if (T === o || T.st !== 'stand' || Math.abs(T.x - o.x) > reach || Math.abs(T.y - o.y) > reach) continue;
          if (!fallerHits(o, T)) continue;
          if (!hitTarget(T, o.d, SPEED[o.kind])) {
            o.st = 'lean'; o.w = 0; computePts(o); sfx('click', 0, 0.6); S.shake.add(2);
            S.texts.add('STUCK!', T.x, T.y - 130, { size: 56, color: '#FF7A6A', life: 1.0, vy: -60 });
            game.moments.push({ frame: S.f, kind: 'stuck', level: S.level, pct: S.pct });
            break;
          }
          spark(T.x, T.y - 30);
        }
        if (landed && o.st === 'fall') land(o);
      } else if (o.st === 'roll') {
        moving++;
        const sp = Math.hypot(o.vx, o.vy), ns = Math.max(0, sp - 330 * dt);
        if (ns < 30) { o.st = 'down'; continue; }
        o.vx *= ns / sp; o.vy *= ns / sp;
        o.x += o.vx * dt; o.y += o.vy * dt; o.spin += (ns * dt) / o.r;
        if (S.f % 4 === 0) S.parts.add({ x: o.x - o.vx * 0.03, y: o.y + 6, vx: 0, vy: -20, life: 0.5, size: 9, color: '#e8dcc0', add: false, drag: 0.9 });
        if (o.x < BX0 + o.r || o.x > BX1 - o.r || o.y < BY0 + o.r || o.y > BY1 - o.r) { o.vx = 0; o.vy = 0; o.st = 'down'; sfx('hit', 0, 0.4); continue; }
        for (const T of objs) {
          if (T === o || T.st !== 'stand' || Math.abs(T.x - o.x) > 140 || Math.abs(T.y - o.y) > 140) continue;
          if (!segHits(o.x, o.y, o.x, o.y, T, o.r)) continue;
          const d = [o.vx / ns, o.vy / ns];
          if (hitTarget(T, d, ns * 0.9)) {
            const k = T.kind === 'dom' ? 0.86 : T.kind === 'col' ? 0.7 : 0.45;
            o.vx *= k; o.vy *= k; sfx('snap', 0, 0.5); spark(T.x, T.y - 30); S.shake.add(3);
          } else { o.vx = 0; o.vy = 0; o.st = 'down'; }
        }
      }
    }
    if (moving === 0) { S.idle += dt; if (S.idle > 1.0 || S.phaseT > 45) result(); } else S.idle = 0;
  }
  function spark(x, y) { S.parts.burst(R, x, y, 5, { speed: 260, color: ['#FFF3B0', '#FFD23F'], life: 0.3, size: 5 }); }
  function land(o) {
    o.st = 'down';
    let tx = 0, ty = 0; for (let i = 4; i < 8; i++) { tx += o.pts[i][0]; ty += o.pts[i][1]; } tx /= 4; ty /= 4;
    const dust = (n, spd, sz, life) => {
      for (let i = 0; i < n; i++) {
        const a = R() * TAU, s = R.range(spd * 0.3, spd), u = R.range(0, 1);
        S.parts.add({ x: o.x + (tx - o.x) * u + Math.cos(a) * 10, y: o.y + (ty - o.y) * u, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.5 - R.range(10, 60), life: R.range(life * 0.5, life), size: R.range(sz * 0.5, sz), color: R.pick(['#efe4c8', '#d9cba8', '#c4b490', '#f6efe0']), add: false, drag: 0.9, g: -30 });
      }
    };
    if (o.kind === 'dom') {
      dust(o.mine ? 8 : 4, 160, 11, 0.6); S.shake.add(o.mine ? 3 : 0.7);
      sfx('click', 0, 0.45); if (S.chain % 3 === 0) sfx('pop', Math.min(22, (S.chain / 3) | 0), 0.3);
    } else if (o.kind === 'col') {
      dust(18, 260, 16, 0.9); S.shake.add(7); sfx('hit', 0, 0.7); sfx('grain', 3, 0.6);
    } else if (o.kind === 'house') {
      o.sq = 1; dust(46, 380, 22, 1.2); S.shake.add(13); sfx('boom', 2, 0.8); sfx('grain', 6, 0.8);
      S.parts.burst(R, tx, ty, 14, { speed: 420, color: [rgb(o.roof), rgb(o.col)], life: 0.7, size: 10, g: 900, add: false, drag: 0.95 });
      S.texts.add('CRASH!', tx, ty - 120, { size: 64, color: '#FFB547', life: 0.9, vy: -80 });
      game.moments.push({ frame: S.f, kind: 'house', level: S.level });
    } else if (o.kind === 'tower') {
      o.sq = 1; dust(80, 520, 26, 1.4); S.shake.add(24); S.hitstop = 3; sfx('boom', 5, 1); sfx('hit', 0, 0.8);
      S.parts.burst(R, tx, ty, 22, { speed: 520, color: [rgb(o.col), '#ffffff'], life: 0.8, size: 11, g: 900, add: false, drag: 0.95 });
      S.texts.add('TIMBER!', tx, ty - 140, { size: 76, color: '#7CF2FF', life: 1.0, vy: -80 });
      game.moments.push({ frame: S.f, kind: 'tower', level: S.level, score: 20 });
    }
  }
  function result() {
    S.phase = 'result'; S.phaseT = 0; S.won = S.pct >= 100;
    if (S.won) {
      sfx('win', 0, 0.9); sfx('combo', 10, 0.8); S.flash = 0.6; S.shake.add(10);
      for (let i = 0; i < 4; i++) S.parts.burst(R, R.range(200, 880), R.range(600, 1200), 26, { speed: 700, color: ['#FFD23F', '#FF5D73', '#4CC9F0', '#7AE582', '#fff'], life: 1.2, size: 10, g: 600 });
      game.moments.push({ frame: S.f, kind: 'clear', level: S.level, pct: 100, score: 100 + S.level });
    } else {
      sfx('lose', 0, 0.7);
      game.moments.push({ frame: S.f, kind: 'broke', level: S.level, pct: S.pct, score: S.pct / 10 });
    }
  }

  // ---------- drawing ----------
  function proj(p, lift) { return [p[0], p[1] - p[2] * P - lift]; }
  function shadowOf(o, lift) {
    if (lift > 0) return;
    const pts = o.kind === 'ball' ? null : o.pts.map((p) => [p[0] + p[2] * 0.42, p[1] + p[2] * 0.16]);
    if (!pts) return;
    const h = hull(pts);
    ctx2.fillStyle = 'rgba(16,50,20,0.26)'; ctx2.beginPath(); h.forEach(([x, y], i) => (i ? ctx2.lineTo(x, y) : ctx2.moveTo(x, y))); ctx2.closePath(); ctx2.fill();
  }
  let ctx2;
  function hull(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    up.pop(); lo.pop(); return lo.concat(up);
  }
  function bil(q, a, b) {
    const x0 = q[0][0] + (q[3][0] - q[0][0]) * a, y0 = q[0][1] + (q[3][1] - q[0][1]) * a;
    const x1 = q[1][0] + (q[2][0] - q[1][0]) * a, y1 = q[1][1] + (q[2][1] - q[1][1]) * a;
    return [x0 + (x1 - x0) * b, y0 + (y1 - y0) * b];
  }
  function quad(ctx, q, a0, a1, b0, b1) {
    const p = [bil(q, a0, b0), bil(q, a0, b1), bil(q, a1, b1), bil(q, a1, b0)];
    ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
  }
  function drawBox(ctx, o, lift, alpha) {
    const sp = o.pts.map((p) => proj(p, lift));
    ctx.globalAlpha = alpha;
    const fallen = o.st === 'down' || o.st === 'lean';
    for (let fi = 0; fi < 5; fi++) {
      const n = o.nrm[fi];
      if (n[1] * P + n[2] <= 0.002) continue;
      const f = FACES[fi], q = [sp[f[0]], sp[f[1]], sp[f[2]], sp[f[3]]];
      const lit = 0.55 + 0.5 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      const isTop = fi === 4;
      let col = o.col;
      if (o.kind === 'house' && isTop) col = o.roof;
      if (o.kind === 'col' && isTop) col = [255, 214, 90];
      const m = lit * (fallen && !o.mine ? 0.86 : 1);
      ctx.fillStyle = rgb(col, m);
      ctx.beginPath(); q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(30,20,40,0.45)'; ctx.stroke();
      // details
      if (o.kind === 'dom' && (fi === 0 || fi === 1)) {
        ctx.fillStyle = o.mine ? 'rgba(90,50,0,0.85)' : 'rgba(255,255,255,0.9)';
        for (const b of [0.3, 0.72]) { const [x, y] = bil(q, 0.5, b); ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.fill(); }
        ctx.strokeStyle = o.mine ? 'rgba(90,50,0,0.6)' : 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
        const [ax, ay] = bil(q, 0.15, 0.51), [bx, by] = bil(q, 0.85, 0.51); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      } else if ((o.kind === 'house' || o.kind === 'tower') && !isTop) {
        ctx.fillStyle = 'rgba(40,60,90,0.75)';
        if (o.kind === 'house') {
          for (const a of [0.22, 0.62]) { quad(ctx, q, a, a + 0.16, 0.35, 0.65); ctx.fill(); }
        } else {
          for (let r = 0; r < 7; r++) for (const a of [0.2, 0.6]) { quad(ctx, q, a, a + 0.2, 0.1 + r * 0.125, 0.17 + r * 0.125); ctx.fill(); }
        }
      } else if (o.kind === 'col' && !isTop) {
        ctx.strokeStyle = 'rgba(120,110,90,0.5)'; ctx.lineWidth = 2;
        for (const a of [0.33, 0.66]) { const [ax, ay] = bil(q, a, 0.05), [bx, by] = bil(q, a, 0.95); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
      } else if (o.kind === 'house' && isTop) {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
        const [ax, ay] = bil(q, 0.5, 0.08), [bx, by] = bil(q, 0.5, 0.92); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawBall(ctx, o, lift, alpha) {
    ctx.globalAlpha = alpha;
    if (lift <= 0) { ctx.fillStyle = 'rgba(16,50,20,0.3)'; ctx.beginPath(); ctx.ellipse(o.x + 10, o.y + 4, o.r * 1.1, o.r * 0.5, 0, 0, TAU); ctx.fill(); }
    const x = o.x, y = o.y - o.r * P - lift - o.r * 0.4;
    const g = ctx.createRadialGradient(x - o.r * 0.35, y - o.r * 0.35, 2, x, y, o.r);
    g.addColorStop(0, rgb(o.col, 1.35)); g.addColorStop(1, rgb(o.col, 0.7));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, o.r, 0, TAU); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, o.r, 0, TAU); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 7;
    const sx = Math.sin(o.spin) * o.r;
    ctx.beginPath(); ctx.ellipse(x + sx * 0.6, y, Math.abs(Math.cos(o.spin)) * o.r * 0.5 + 2, o.r, 0, 0, TAU); ctx.stroke();
    ctx.restore();
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(30,20,40,0.45)'; ctx.beginPath(); ctx.arc(x, y, o.r, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function liftOf(o) {
    if (S.phase !== 'intro') return [0, 1];
    const a = (S.phaseT - o.rise) / 0.3;
    if (a <= 0) return [-1, 0];
    if (a >= 1) return [0, 1];
    return [(1 - a) * (1 - a) * 260, Math.min(1, a * 2)];
  }
  function drawWorld(ctx) {
    ctx2 = ctx;
    const L = S.L, list = L.objs.slice();
    for (const o of list) { const [lift] = liftOf(o); if (lift >= 0 && o.kind !== 'ball') shadowOf(o, lift); }
    // ground marks: starter + placed dominoes' aim arrows
    if (S.phase === 'plan' || S.phase === 'intro') {
      const s = L.starter, pulse = 0.5 + 0.5 * Math.sin(S.t * 6);
      ctx.strokeStyle = `rgba(255,255,255,${0.5 + 0.4 * pulse})`; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, 46 + pulse * 8, 26 + pulse * 5, 0, 0, TAU); ctx.stroke();
      arrow(ctx, s.x - Math.cos(s.yaw) * 95, s.y - Math.sin(s.yaw) * 95, s.yaw, 60, '#ffffff');
      for (const o of L.objs) if (o.mine) { arrow(ctx, o.x + Math.cos(o.yaw) * 30, o.y + Math.sin(o.yaw) * 30, o.yaw, 52, '#FFD23F'); }
      if (S.ghost) {
        const g = S.ghost; arrow(ctx, g.x + Math.cos(g.yaw) * 30, g.y + Math.sin(g.yaw) * 30, g.yaw, 52, g.ok ? '#FFD23F' : '#FF5A5A');
      }
    }
    list.sort((a, b) => (a.kind === 'ball' ? a.y : a.key) - (b.kind === 'ball' ? b.y : b.key));
    for (const o of list) {
      const [lift, al] = liftOf(o); if (lift < 0) continue;
      if (o.kind === 'ball') drawBall(ctx, o, lift, al); else drawBox(ctx, o, lift, al);
      if (o.mine && S.phase === 'plan') {
        const age = S.t - (o.born || 0);
        if (age < 0.3) { ctx.strokeStyle = `rgba(255,230,120,${1 - age / 0.3})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(o.x, o.y - 30, 30 + age * 160, 0, TAU); ctx.stroke(); }
      }
    }
    if (S.ghost) {
      const g = S.ghost, o = Object.assign({ kind: 'dom', x: g.x, y: g.y, yaw: g.yaw, th: 0, st: 'stand', mine: true, col: g.ok ? [255, 214, 90] : [255, 90, 90] }, KIND.dom);
      computePts(o); drawBox(ctx, o, 0, 0.6);
    }
  }
  function arrow(ctx, x, y, a, len, col) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(len - 20, -7); ctx.lineTo(len - 20, -17); ctx.lineTo(len, 0); ctx.lineTo(len - 20, 17); ctx.lineTo(len - 20, 7); ctx.lineTo(0, 7); ctx.closePath();
    ctx.globalAlpha = 0.85; ctx.fill(); ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1;
  }
  function drawHud(ctx) {
    drawText(ctx, `LEVEL ${S.level}`, 70, 250, 62, '#fff', '#000', 'left');
    drawText(ctx, S.L.name, 72, 318, 38, '#FFD23F', '#000', 'left');
    // domino tray
    const used = S.L.objs.filter((o) => o.mine).length;
    for (let i = 0; i < 3; i++) {
      const x = 760 + i * 58, y = 232, on = i >= used;
      ctx.fillStyle = on ? '#FFD23F' : 'rgba(255,255,255,0.18)'; ctx.strokeStyle = '#000'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.roundRect(x, y, 40, 76, 8); ctx.fill(); ctx.stroke();
      if (on) { ctx.fillStyle = '#5a3200'; ctx.beginPath(); ctx.arc(x + 20, y + 22, 5, 0, TAU); ctx.arc(x + 20, y + 54, 5, 0, TAU); ctx.fill(); ctx.fillRect(x + 8, y + 37, 24, 3); }
    }
    if (S.phase === 'run' || S.phase === 'result') {
      const v = Math.round(S.shownPct);
      drawText(ctx, `${v}%`, 540, 395, 88, v >= 100 ? '#7AE582' : '#fff');
    }
    if (S.phase === 'plan' || S.phase === 'intro') {
      if (used < 3) drawText(ctx, used === 0 ? 'PLACE 3 DOMINOES' : `${3 - used} LEFT · DRAG TO AIM`, 540, 1530, 44, '#fff');
      const ready = used === 3, p = ready ? 1 + Math.sin(S.t * 8) * 0.04 : 1;
      ctx.save(); ctx.translate(BTN.x, BTN.y); ctx.scale(p, p);
      ctx.globalAlpha = ready ? 1 : 0.35;
      ctx.fillStyle = '#8a1f2c'; ctx.beginPath(); ctx.roundRect(-BTN.w / 2, -BTN.h / 2 + 10, BTN.w, BTN.h, 30); ctx.fill();
      ctx.fillStyle = ready ? '#FF5D73' : '#777'; ctx.beginPath(); ctx.roundRect(-BTN.w / 2, -BTN.h / 2, BTN.w, BTN.h, 30); ctx.fill();
      ctx.lineWidth = 6; ctx.strokeStyle = '#000'; ctx.stroke();
      drawText(ctx, 'PUSH!', 0, 0, 68, '#fff');
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.4})`; ctx.fillRect(0, 0, W, H); }
    if (S.phase === 'result') {
      const a = Math.min(1, S.phaseT * 2.5);
      ctx.fillStyle = `rgba(6,12,24,${0.5 * a})`; ctx.fillRect(0, 0, W, H);
      if (S.phaseT > 0.15) {
        const k = Math.min(1, (S.phaseT - 0.15) / 0.15), sc = k < 1 ? 0.5 + k * 0.6 : 1.1 - Math.min(0.1, (S.phaseT - 0.3) * 0.5);
        ctx.save(); ctx.translate(540, 900); ctx.scale(sc, sc);
        drawText(ctx, `${S.pct}%`, 0, 0, 190, S.won ? '#7AE582' : '#FFD23F');
        drawText(ctx, S.won ? 'TOWN DOWN!' : 'CHAIN BROKE!', 0, 165, 92, S.won ? '#fff' : '#FF7A6A');
        ctx.restore();
        if (S.phaseT > 0.8) drawText(ctx, S.won ? 'TAP FOR NEXT TOWN' : 'TAP TO MOVE YOUR DOMINOES', 540, 1200, 40, '#cfe3ff');
      }
    }
  }

  // ---------- bot: knows where the gaps are, but its first try on a level can go wrong ----------
  function botPlan() {
    const L = S.L, plan = L.slots.map((s) => ({ x: s.x, y: s.y, yaw: s.yaw }));
    const f = L.spec.fail;
    if (f >= 0 && S.attempt === 0 && S.level <= LEVELS.length && plan[f]) plan[f].yaw += 84 * DEG; // placed side-on: the chain gets stuck there
    return plan;
  }
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (!b) return;
    if (S.phase !== 'plan') { if (S.phase !== 'intro') { c.visible = false; c.down = false; } return; }
    c.visible = true;
    const tgt = b.i < b.plan.length ? b.plan[b.i] : { x: BTN.x, y: BTN.y + 30, yaw: 0 };
    if (b.stage === 'wait') {
      b.t -= dt;
      c.x += (720 - c.x) * dt * 0.5; c.y += (1380 - c.y) * dt * 0.5;
      if (b.t <= 0) { b.stage = 'move'; b.t = 0.55; }
    } else if (b.stage === 'move') {
      b.t -= dt;
      const k = Math.min(1, dt * 9); c.x += (tgt.x - c.x) * k; c.y += (tgt.y - c.y) * k;
      if (b.t <= 0) {
        c.x = tgt.x; c.y = tgt.y; c.down = true;
        game.pointer('down', tgt.x, tgt.y);
        if (b.i >= b.plan.length) { c.down = false; b.stage = 'done'; return; }
        b.stage = 'drag'; b.t = 0.28;
      }
    } else if (b.stage === 'drag') {
      b.t -= dt;
      const k = 1 - Math.max(0, b.t) / 0.28;
      c.x = tgt.x + Math.cos(tgt.yaw) * 70 * k; c.y = tgt.y + Math.sin(tgt.yaw) * 70 * k;
      game.pointer('move', c.x, c.y);
      if (b.t <= 0) { game.pointer('up', c.x, c.y); c.down = false; b.i++; b.stage = 'pause'; b.t = 0.3; }
    } else if (b.stage === 'pause') {
      b.t -= dt; if (b.t <= 0) { b.stage = 'move'; b.t = b.i >= b.plan.length ? 0.6 : 0.5; }
    }
  }

  Juice.runGame(game);
})();
