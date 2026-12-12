// Melting Floor — original prototype. The tile under your feet heats up while you stand on it
// and melts away for good. Grab every gem while the floor turns into a maze. Fall = fail.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx } = Juice;
  const TAU = Math.PI * 2;
  const COLS = 8, ROWS = 9, TS = 116, GX = 76, GY = 700, DEPTH = 20, STEP = 0.15, MAXLV = 10;
  const UNSTABLE = 0.7, FOOT = 0.25;
  const GEMC = ['#FFD23F', '#7CF2FF', '#FF7AC8', '#7CF29A'];
  const C0 = [96, 214, 226], C1 = [255, 176, 64], C2 = [255, 56, 56];
  let R, S, bg;

  const cx = (c) => GX + c * TS + TS / 2;
  const cy = (r) => GY + r * TS + TS / 2;
  const idx = (c, r) => r * COLS + c;
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const inGrid = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS;

  function params(n) {
    return {
      T: Math.max(0.6, 1.3 - 0.075 * (n - 1)),     // seconds a tile survives under you
      gems: Math.min(3 + n, 11),
      holes: Math.min(16, (n - 1) * 2),
      auto: n >= 3 ? Math.max(1.3, 4.4 - 0.35 * n) : 0, // random tiles crumbling on their own
    };
  }
  function mix(k, m = 1) {
    k = Math.max(0, Math.min(1, k));
    let a, b, t;
    if (k < 0.5) { a = C0; b = C1; t = k / 0.5; } else { a = C1; b = C2; t = (k - 0.5) / 0.5; }
    return `rgb(${((a[0] + (b[0] - a[0]) * t) * m) | 0},${((a[1] + (b[1] - a[1]) * t) * m) | 0},${((a[2] + (b[2] - a[2]) * t) * m) | 0})`;
  }

  // ---------- level ----------
  const walk = (t) => t.state === 'solid' || t.state === 'warn';
  function flood(tiles, from) {
    const seen = new Array(COLS * ROWS).fill(false), q = [from];
    seen[idx(from.c, from.r)] = true;
    while (q.length) {
      const u = q.shift();
      for (const [dc, dr] of N4) {
        const c = u.c + dc, r = u.r + dr;
        if (!inGrid(c, r) || seen[idx(c, r)] || !walk(tiles[idx(c, r)])) continue;
        seen[idx(c, r)] = true; q.push({ c, r });
      }
    }
    return seen;
  }
  function genLevel(n) {
    const P = params(n);
    for (let att = 0; att < 300; att++) {
      const tiles = [];
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        tiles.push({ c, r, state: 'solid', heat: 0, fallT: 9, warnT: 0, leftAt: -9, dropAt: 0, seed: R() * 1000, rise: 0.025 * (r + c) + R() * 0.08 });
      }
      const start = { c: R.int(3, 4), r: 7 };
      for (let h = 0; h < P.holes; h++) {
        const c = R.int(0, COLS - 1), r = R.int(0, ROWS - 1);
        if (Math.abs(c - start.c) + Math.abs(r - start.r) <= 1) continue;
        tiles[idx(c, r)].state = 'gone';
      }
      const seen = flood(tiles, start);
      if (tiles.some((t, i) => t.state === 'solid' && !seen[i])) continue;
      const cand = tiles.filter((t) => t.state === 'solid' && Math.abs(t.c - start.c) + Math.abs(t.r - start.r) >= 2);
      const gems = [];
      while (gems.length < P.gems && cand.length) {
        const t = cand.splice(R.int(0, cand.length - 1), 1)[0];
        gems.push({ c: t.c, r: t.r, col: GEMC[gems.length % 4], taken: false, lost: false, ph: R() * TAU });
      }
      if (gems.length < P.gems) continue;
      return { tiles, start, gems, P };
    }
    throw new Error('level gen failed');
  }

  // Dijkstra over the floor. safe=true avoids hot / warned tiles and prefers cool ones.
  function findPath(from, goal, safe) {
    const L = S.L, n = COLS * ROWS, dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
    const s = idx(from.c, from.r); dist[s] = 0;
    for (;;) {
      let u = -1, bd = Infinity;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
      if (u < 0) return null;
      done[u] = true;
      if (u !== s && goal(u)) {
        const path = []; for (let v = u; v !== s; v = prev[v]) path.unshift({ c: v % COLS, r: (v / COLS) | 0 });
        return { path, cost: dist[u] };
      }
      const uc = u % COLS, ur = (u / COLS) | 0;
      for (const [dc, dr] of N4) {
        const c = uc + dc, r = ur + dr; if (!inGrid(c, r)) continue;
        const v = idx(c, r), t = L.tiles[v];
        if (!walk(t)) continue;
        const k = t.heat / L.P.T;
        if (safe && (t.state === 'warn' || k + FOOT + STEP / L.P.T >= UNSTABLE - 0.02)) continue;
        const cost = 1 + (safe ? 6 * k * k : 0);
        if (dist[u] + cost < dist[v]) { dist[v] = dist[u] + cost; prev[v] = u; }
      }
    }
  }

  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(11);
    const gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#120a24'); gr.addColorStop(0.4, '#0b0618'); gr.addColorStop(1, '#1a0610');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    const glow = x.createRadialGradient(540, 1250, 100, 540, 1250, 900);
    glow.addColorStop(0, 'rgba(255,90,40,0.20)'); glow.addColorStop(1, 'rgba(255,90,40,0)');
    x.fillStyle = glow; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(255,${r.int(120, 220)},${r.int(80, 160)},${r.range(0.05, 0.3)})`; const s = r.range(1.5, 3.5); x.fillRect(r() * W, r() * H, s, s); }
    return c;
  }

  // ---------- game ----------
  const game = {
    music: 'arcade', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); game.moments = [];
      S = {
        f: 0, t: 0, level: 1, L: null, phase: 'intro', phaseT: 0, got: 0, fails: 0, totalGems: 0,
        parts: new Particles(), texts: new Texts(), shake: new Shake(), embers: [],
        flash: 0, slow: 0, hitstop: 0, autoT: 0, stranded: false, strandT: 0, lastCrumble: -9, boomed: false,
        p: null, bot: null,
      };
      game.cursor = { x: 540, y: 1500, visible: false, down: false };
      startLevel(1, false);
    },
    pointer(type, x, y) {
      if (type !== 'down') return;
      if (S.phase === 'fail') { if (S.phaseT > 0.8) startLevel(S.level, true); return; }
      if (S.phase === 'done') { if (S.phaseT > 1) { S.totalGems = 0; startLevel(1, false); } return; }
      if (S.phase !== 'play') return;
      const c = Math.floor((x - GX) / TS), r = Math.floor((y - GY) / TS);
      if (!inGrid(c, r)) return;
      const t = S.L.tiles[idx(c, r)]; if (!walk(t)) return;
      const p = S.p, from = p.prog < 1 ? p.to : p.at;
      if (from.c === c && from.r === r) { p.path = []; return; }
      const g = (u) => u === idx(c, r);
      const res = findPath(from, g, true) || findPath(from, g, false);
      if (res) p.path = res.path;
    },
    key(k) {
      if (S.phase !== 'play') return;
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] }[k];
      if (!d) return;
      const p = S.p, from = p.prog < 1 ? p.to : p.at, c = from.c + d[0], r = from.r + d[1];
      if (inGrid(c, r)) p.path = [{ c, r }];
    },
    state() {
      return { level: S.level, phase: S.phase, got: S.got, gems: S.L.gems.length, fails: S.fails, tiles: S.L.tiles.filter(walk).length, melt: +S.L.P.T.toFixed(2), total: S.totalGems };
    },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.35; }
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2.5);
      updEmbers(dt);
      if (game.bot) bot(dt);
      const L = S.L, P = L.P, p = S.p;

      if (S.phase === 'intro' && S.phaseT > 1.0) { S.phase = 'play'; S.phaseT = 0; }
      if (S.phase === 'play') {
        movePlayer(dt);
      }
      if (S.phase === 'play') {
        const occ = occTile();
        if (S.phase === 'play') occ.heat += dt;
        // stranded: no gem reachable any more -> whole floor starts to melt
        if (S.f % 15 === 0 && !S.stranded) {
          const o = p.prog < 0.5 ? p.from : p.at;
          const seen = flood(L.tiles, o);
          if (!L.gems.some((g) => !g.taken && !g.lost && seen[idx(g.c, g.r)])) {
            S.stranded = true; S.strandT = 0; sfx('hit', 0, 0.7); S.shake.add(10);
            S.texts.add('NO WAY OUT!', 540, 1150, { size: 96, color: '#FF5A5A', life: 1.4, vy: -30 });
            game.moments.push({ frame: S.f, kind: 'stranded', level: S.level });
          }
        }
        if (S.stranded) S.strandT += dt;
        // auto-crumble
        if (P.auto) {
          S.autoT -= dt;
          if (S.autoT <= 0) {
            S.autoT = P.auto * R.range(0.7, 1.2);
            const o = p.prog < 0.5 ? p.from : p.at, o2 = p.prog < 1 ? p.to : p.at;
            const cand = L.tiles.filter((t) => t.state === 'solid' && !(t.c === o.c && t.r === o.r) && !(t.c === o2.c && t.r === o2.r) && !L.gems.some((g) => !g.taken && g.c === t.c && g.r === t.r));
            if (cand.length > 6) { const t = R.pick(cand); t.state = 'warn'; t.warnT = 1.1; sfx('draw', 0, 0.5); }
          }
        }
        for (const t of L.tiles) {
          if (!walk(t)) continue;
          if (t.state === 'warn') { t.warnT -= dt; if (t.warnT <= 0) { collapse(t); continue; } }
          if (t.heat >= P.T * UNSTABLE) t.heat += dt * 0.9;
          else if (t.heat > 0) t.heat += dt * P.T * (0.05 + 0.006 * S.level);
          if (S.stranded && S.strandT > 0.6) t.heat += dt * 0.55;
          if (t.heat >= P.T) collapse(t);
        }
      } else if (S.phase === 'clear') {
        for (const t of L.tiles) if (walk(t) && t.dropAt && S.phaseT >= t.dropAt) collapse(t, true);
        if (!S.boomed && !L.tiles.some((t) => walk(t) && t.dropAt)) { S.boomed = true; sfx('boom', 3, 0.6); S.shake.add(14); }
        if (S.phaseT > 3.0) {
          if (S.level >= MAXLV) { S.phase = 'done'; S.phaseT = 0; sfx('win'); game.moments.push({ frame: S.f, kind: 'done', level: S.level }); }
          else startLevel(S.level + 1, false);
        }
      } else if (S.phase === 'fall') {
        p.fallT += dt;
        if (S.phaseT > 1.3) { S.phase = 'fail'; S.phaseT = 0; sfx('lose'); }
      } else if (S.phase === 'fail' && game.bot && S.phaseT > 2.2) startLevel(S.level, true);
      else if (S.phase === 'done' && game.bot && S.phaseT > 4) { S.totalGems = 0; startLevel(1, false); }
      for (const t of L.tiles) if (t.state === 'gone') t.fallT += dt;
      for (const g of L.gems) if (g.lost) g.lostT = (g.lostT || 0) + dt;
      if (p.got) p.got = Math.max(0, p.got - dt * 4);
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      drawEmbers(ctx);
      ctx.save(); ctx.translate(sx, sy);
      drawFloor(ctx);
      drawGems(ctx);
      drawPlayer(ctx);
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      drawHud(ctx);
    },
  };

  function startLevel(n, retry) {
    S.level = n; S.L = genLevel(n);
    S.phase = 'intro'; S.phaseT = 0; S.got = 0; S.stranded = false; S.strandT = 0; S.boomed = false;
    S.autoT = S.L.P.auto ? S.L.P.auto + 1.5 : 0;
    const st = S.L.start;
    S.p = { at: { ...st }, from: { ...st }, to: { ...st }, prog: 1, path: [], dir: 0, fallT: 0, got: 0, face: 1 };
    S.texts.add(retry ? 'TRY AGAIN' : `LEVEL ${n}`, 540, 1150, { size: 110, color: retry ? '#FFD23F' : '#fff', life: 1.1, vy: -20 });
    if (!retry && n > 1) S.texts.add(`MELTS IN ${S.L.P.T.toFixed(1)}s`, 540, 1270, { size: 56, color: '#FFB040', life: 1.1, vy: -20 });
    sfx('lantern', n, 0.6);
    S.bot = { wait: R.range(0.15, 0.3), frozen: false, tap: null, press: 0 };
  }
  function occTile() { const p = S.p, o = p.prog < 0.5 ? p.from : p.at; return S.L.tiles[idx(o.c, o.r)]; }
  function movePlayer(dt) {
    const p = S.p, L = S.L;
    if (p.prog >= 1 && p.path.length) {
      const nx = p.path[0];
      if (!walk(L.tiles[idx(nx.c, nx.r)])) { p.path = []; }
      else {
        p.path.shift(); p.from = { ...p.at }; p.to = nx; p.prog = 0;
        if (nx.c !== p.from.c) p.face = nx.c > p.from.c ? 1 : -1;
        sfx('click', 0, 0.35);
      }
    }
    if (p.prog < 1) {
      const before = p.prog;
      p.prog = Math.min(1, p.prog + dt / STEP);
      if (before < 0.5 && p.prog >= 0.5) {
        L.tiles[idx(p.from.c, p.from.r)].leftAt = S.t;
        p.at = { ...p.to }; L.tiles[idx(p.at.c, p.at.r)].heat += L.P.T * FOOT;
        pickGem();
      }
      if (p.prog >= 1 && !p.path.length && game.bot) botArrive();
    }
  }
  function pickGem() {
    const p = S.p;
    for (const g of S.L.gems) {
      if (g.taken || g.lost || g.c !== p.at.c || g.r !== p.at.r) continue;
      g.taken = true; S.got++; S.totalGems++; p.got = 1;
      const x = cx(g.c), y = cy(g.r);
      sfx('chime', S.got, 0.8); sfx('pop', S.got, 0.5);
      S.parts.burst(R, x, y - 20, 22, { speed: 600, color: [g.col, '#fff'], life: 0.6, size: 9 });
      const left = S.L.gems.filter((q) => !q.taken && !q.lost).length;
      if (left === 0 && S.got === S.L.gems.length) clearLevel();
      else S.texts.add(`${S.got}/${S.L.gems.length}`, x, y - 80, { size: 60, color: g.col, life: 0.7, vy: -120 });
    }
  }
  function collapse(t, wave) {
    const L = S.L, p = S.p;
    t.state = 'gone'; t.fallT = 0; t.dropAt = 0;
    const x = cx(t.c), y = cy(t.r);
    const hot = Math.min(1, t.heat / L.P.T);
    S.parts.burst(R, x, y, wave ? 10 : 18, { speed: 420, color: [mix(hot), mix(hot, 0.6), '#FFE2A8'], life: 0.7, size: 10, g: 1400, drag: 0.94, add: false });
    S.parts.burst(R, x, y, 6, { speed: 200, color: ['#FF8A3D', '#FFD27A'], life: 0.5, size: 7 });
    sfx('grain', R.int(0, 9), wave ? 0.5 : 0.8);
    if (!wave) { sfx('snap', 0, 0.35); S.shake.add(4); S.lastCrumble = S.t; }
    for (const g of L.gems) if (!g.taken && !g.lost && g.c === t.c && g.r === t.r) { g.lost = true; g.lostT = 0; }
    if (S.phase !== 'play') return;
    const o = p.prog < 0.5 ? p.from : p.at;
    if (o.c === t.c && o.r === t.r) { fall(); return; }
    if (S.t - t.leftAt < 0.45) {
      const ppx = cx(p.at.c), ppy = cy(p.at.r);
      S.texts.add(R.pick(['PHEW!', 'CLOSE!', 'YIKES!']), ppx, ppy - 110, { size: 72, color: '#FFD23F', life: 0.8, vy: -110 });
      sfx('bounce', 6, 0.6);
      game.moments.push({ frame: S.f, kind: 'phew', level: S.level, margin: +(S.t - t.leftAt).toFixed(2), score: 5 });
    }
  }
  function fall() {
    const p = S.p;
    S.phase = 'fall'; S.phaseT = 0; S.fails++; p.fallT = 0; p.path = [];
    S.slow = 0.7; S.hitstop = 4; S.shake.add(22);
    sfx('whoosh', 0, 0.9); sfx('hit', 0, 0.6);
    S.texts.list = [];
    game.moments.push({ frame: S.f, kind: 'fall', level: S.level, got: S.got, gems: S.L.gems.length, score: 3 });
  }
  function clearLevel() {
    const L = S.L, p = S.p;
    S.phase = 'clear'; S.phaseT = 0; S.hitstop = 5; S.slow = 0.6; S.flash = 0.7; S.shake.add(12);
    sfx('combo', 8, 0.9); sfx('win', 0, 0.8);
    S.texts.list = [];
    S.texts.add('FLOOR CLEARED!', 540, 1150, { size: 84, color: '#7CF29A', life: 2.0, vy: -20 });
    let maxD = 0;
    for (const t of L.tiles) {
      if (!walk(t) || (t.c === p.at.c && t.r === p.at.r)) continue;
      const d = Math.hypot(t.c - p.at.c, t.r - p.at.r);
      t.dropAt = 0.6 + d * 0.07; maxD = Math.max(maxD, d);
    }
    S.parts.burst(R, cx(p.at.c), cy(p.at.r) - 30, 50, { speed: 900, color: [...GEMC, '#fff'], life: 0.9, size: 10 });
    const tiles = L.tiles.filter(walk).length;
    game.moments.push({ frame: S.f, kind: 'clear', level: S.level, tiles, clutch: S.t - S.lastCrumble < 0.6, score: 10 + S.level });
  }

  // ---------- embers ----------
  function updEmbers(dt) {
    if (S.f % 6 === 0) S.embers.push({ x: R() * W, y: H + 10, vy: -R.range(40, 120), vx: R.range(-15, 15), s: R.range(2, 5), life: R.range(6, 12) });
    for (const e of S.embers) { e.x += e.vx * dt + Math.sin(S.t * 2 + e.s * 10) * 0.3; e.y += e.vy * dt; e.life -= dt; }
    S.embers = S.embers.filter((e) => e.life > 0 && e.y > -10);
  }
  function drawEmbers(ctx) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const e of S.embers) { ctx.globalAlpha = Math.min(0.6, e.life * 0.15); ctx.fillStyle = '#FF8A3D'; ctx.beginPath(); ctx.arc(e.x, e.y, e.s, 0, TAU); ctx.fill(); }
    ctx.restore();
  }

  // ---------- drawing ----------
  function tileShape(ctx, x, y, h, rr) {
    ctx.beginPath(); ctx.roundRect(x - h, y - h, h * 2, h * 2, rr);
  }
  function drawTile(ctx, t, x, y, s, k, alpha) {
    const h = (TS / 2 - 5) * s, d = DEPTH * s;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = mix(k, 0.45); tileShape(ctx, x, y + d, h, 14 * s); ctx.fill();
    ctx.fillStyle = mix(k, 0.95); tileShape(ctx, x, y, h, 14 * s); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(x - h + 8 * s, y - h + 8 * s, h * 2 - 16 * s, h * 2 - 16 * s, 9 * s); ctx.stroke();
    if (k > 0.3) {
      const r = makeRng(t.seed | 0);
      ctx.strokeStyle = `rgba(60,10,0,${Math.min(0.85, (k - 0.3) * 1.6)})`; ctx.lineWidth = 4 * s;
      const n = 2 + Math.floor(k * 4);
      for (let i = 0; i < n; i++) {
        let px = x + r.range(-0.3, 0.3) * h, py = y + r.range(-0.3, 0.3) * h;
        ctx.beginPath(); ctx.moveTo(px, py);
        for (let j = 0; j < 3; j++) { px += r.range(-0.5, 0.5) * h; py += r.range(-0.5, 0.5) * h; px = Math.max(x - h + 6, Math.min(x + h - 6, px)); py = Math.max(y - h + 6, Math.min(y + h - 6, py)); ctx.lineTo(px, py); }
        ctx.stroke();
      }
    }
    if (k > 0.55) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * Math.min(0.7, (k - 0.55) * 1.6) * (0.75 + 0.25 * Math.sin(S.t * 30 + t.seed));
      ctx.fillStyle = '#FF5020'; tileShape(ctx, x, y, h * 1.12, 18 * s); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function drawFloor(ctx) {
    const L = S.L;
    for (const t of L.tiles) {
      if (t.state !== 'gone' || t.fallT > 0.9) continue;
      const f = t.fallT, s = Math.max(0.05, 1 - f * 0.9);
      drawTile(ctx, t, cx(t.c), cy(t.r) + f * f * 900, s, Math.min(1, t.heat / L.P.T + 0.3), Math.max(0, 1 - f / 0.9));
    }
    for (const t of L.tiles) {
      if (!walk(t)) continue;
      let s = 1, x = cx(t.c), y = cy(t.r);
      if (S.phase === 'intro') {
        const a = (S.phaseT - t.rise) / 0.3;
        if (a <= 0) continue;
        s = a < 1 ? 0.5 + 0.6 * a : 1.1 - Math.min(0.1, (a - 1) * 0.3);
        y += (1 - Math.min(1, a)) * 80;
      }
      let k = t.heat / L.P.T;
      if (t.state === 'warn') {
        k = Math.max(k, 0.5 + 0.5 * (1 - t.warnT / 1.1));
        x += Math.sin(S.t * 70 + t.seed) * 5; y += Math.cos(S.t * 61) * 3;
      } else if (k >= UNSTABLE) { x += Math.sin(S.t * 80 + t.seed) * 4; }
      if (S.phase === 'clear' && t.dropAt && t.dropAt - S.phaseT < 0.2) x += Math.sin(S.t * 90 + t.seed) * 4;
      drawTile(ctx, t, x, y, s, k, 1);
      if (t.state === 'warn' && Math.floor(S.t * 10) % 2 === 0) {
        ctx.strokeStyle = '#FF3030'; ctx.lineWidth = 6; tileShape(ctx, x, y, TS / 2 - 5, 14); ctx.stroke();
      }
    }
  }
  function gemPath(ctx, s) {
    ctx.beginPath(); ctx.moveTo(0, -30 * s); ctx.lineTo(26 * s, -8 * s); ctx.lineTo(0, 34 * s); ctx.lineTo(-26 * s, -8 * s); ctx.closePath();
  }
  function drawGems(ctx) {
    for (const g of S.L.gems) {
      if (g.taken) continue;
      if (S.phase === 'intro' && S.phaseT < 0.5) continue;
      let x = cx(g.c), y = cy(g.r) - 14 + Math.sin(S.t * 3 + g.ph) * 6, s = 1, a = 1;
      if (g.lost) { const f = g.lostT || 0; if (f > 0.9) continue; y += f * f * 900 + 14; s = 1 - f * 0.8; a = 1 - f / 0.9; }
      ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y);
      ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createRadialGradient(0, 0, 4, 0, 0, 62); gr.addColorStop(0, g.col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = a * 0.45; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 62, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a;
      gemPath(ctx, s); ctx.fillStyle = g.col; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.moveTo(0, -30 * s); ctx.lineTo(10 * s, -8 * s); ctx.lineTo(-10 * s, -8 * s); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  function drawPlayer(ctx) {
    const p = S.p, L = S.L;
    if (S.phase === 'intro' && S.phaseT < 0.35) return;
    const e = p.prog < 1 ? p.prog : 1;
    let fx = p.prog < 1 ? lerpC(p.from, p.to, e) : { x: cx(p.at.c), y: cy(p.at.r) };
    let x = fx.x, y = fx.y - 30, sc = 1, rot = 0, alpha = 1;
    y -= Math.sin(Math.PI * (p.prog < 1 ? p.prog : 0)) * 20;
    if (S.phase === 'intro') { const a = Math.min(1, (S.phaseT - 0.35) / 0.3); y -= (1 - a) * 300; }
    if (S.phase === 'fall' || S.phase === 'fail') {
      const f = S.phase === 'fail' ? 2 : p.fallT;
      y += f * f * 500; sc = Math.max(0, 1 - f * 0.75); rot = f * 6; alpha = Math.max(0, 1 - f * 0.7);
      if (sc <= 0.02) return;
    }
    const k = S.phase === 'play' ? Math.min(1, occTile().heat / L.P.T) : 0;
    ctx.save();
    if (S.phase !== 'fall' && S.phase !== 'fail') {
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(fx.x, fx.y + 14, 40, 14, 0, 0, TAU); ctx.fill();
      if (k > 0.05) {
        ctx.strokeStyle = mix(k); ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.ellipse(fx.x, fx.y + 14, 54, 22, 0, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
      }
    }
    ctx.globalAlpha = alpha;
    ctx.translate(x, y); ctx.rotate(rot);
    const squash = 1 + p.got * 0.25, jig = k > 0.5 ? Math.sin(S.t * 50) * 3 * k : 0;
    ctx.scale(sc * squash * p.face, sc / squash);
    ctx.translate(jig, 0);
    ctx.fillStyle = '#FF6FB5'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(0, 0, 40, 36, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.ellipse(-14, -16, 11, 7, -0.5, 0, TAU); ctx.fill();
    // eyes (wide when hot)
    const er = k > 0.5 ? 11 : 9;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(8, -4, er, 0, TAU); ctx.arc(26, -4, er * 0.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1a0a1a';
    ctx.beginPath(); ctx.arc(11, -3, 4.5, 0, TAU); ctx.arc(28, -3, 4, 0, TAU); ctx.fill();
    if (k > 0.45) {
      ctx.fillStyle = '#8FE3FF';
      const d = (S.t * 2) % 1;
      ctx.beginPath(); ctx.arc(-30, -22 + d * 30, 6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(34, -30 + ((d + 0.5) % 1) * 30, 5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1a0a1a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(17, 16, 7, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else {
      ctx.strokeStyle = '#1a0a1a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(17, 10, 7, 0.2, Math.PI - 0.2); ctx.stroke();
    }
    ctx.restore();
  }
  function lerpC(a, b, t) { return { x: cx(a.c) + (cx(b.c) - cx(a.c)) * t, y: cy(a.r) + (cy(b.r) - cy(a.r)) * t }; }

  function drawHud(ctx) {
    drawText(ctx, `LEVEL ${S.level}`, 70, 250, 60, '#fff', '#000', 'left');
    const g = S.L.gems.length;
    drawText(ctx, `${S.got}/${g}`, 860, 250, 60, '#FFD23F', '#000', 'right');
    ctx.save(); ctx.translate(912, 248); gemPath(ctx, 0.9); ctx.fillStyle = '#FFD23F'; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.restore();
    drawText(ctx, `FLOOR MELTS IN ${S.L.P.T.toFixed(1)}s`, 70, 325, 34, '#FFB040', '#000', 'left');
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }
    if (S.phase === 'play' && occTile().heat / S.L.P.T > 0.5) {
      const k = occTile().heat / S.L.P.T;
      const gr = ctx.createRadialGradient(540, 1100, 500, 540, 1100, 1250);
      gr.addColorStop(0, 'rgba(255,40,0,0)'); gr.addColorStop(1, `rgba(255,40,0,${(k - 0.5) * 0.6})`);
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    }
    if (S.phase === 'fail') {
      ctx.fillStyle = `rgba(10,0,8,${Math.min(0.65, S.phaseT * 1.2)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'YOU FELL!', 540, 1100, 120, '#FF5A5A');
      drawText(ctx, `${S.got}/${S.L.gems.length} GEMS  ·  TAP TO RETRY`, 540, 1230, 44, '#fff');
    } else if (S.phase === 'done') {
      ctx.fillStyle = `rgba(4,2,14,${Math.min(0.7, S.phaseT)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'FLOOR', 540, 1040, 130, '#FFD23F');
      drawText(ctx, 'MASTER!', 540, 1180, 130, '#fff');
      drawText(ctx, `${S.totalGems} GEMS  ·  ${S.fails} FALLS`, 540, 1310, 46, '#cfd6ff');
    }
  }

  // ---------- bot: good reflexes, but sometimes freezes on a tile for too long ----------
  function botArrive() {
    const b = S.bot, n = S.level;
    if (R() < 0.02 + 0.012 * n) { b.frozen = true; b.wait = R.range(0.3, 0.75); }
    else { b.frozen = false; b.wait = R.range(0.05, 0.2); }
  }
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (!b) return;
    if (b.press > 0) { b.press -= dt; if (b.press <= 0) c.down = false; }
    if (S.phase !== 'play') { if (S.phase === 'fail' || S.phase === 'done' || S.phase === 'clear') { c.visible = false; c.down = false; } return; }
    c.visible = true;
    if (b.tap) {
      c.x += (b.tap.x - c.x) * Math.min(1, dt * 18); c.y += (b.tap.y - c.y) * Math.min(1, dt * 18);
      b.tap.t -= dt;
      if (b.tap.t <= 0) { game.pointer('down', b.tap.x, b.tap.y); c.down = true; b.press = 0.08; b.tap = null; }
      return;
    }
    const p = S.p;
    if (p.prog < 1 || p.path.length) return;
    const tile = occTile(), k = tile.heat / S.L.P.T;
    b.wait -= dt;
    const panic = !b.frozen && (k > 0.36 || tile.state === 'warn');
    if (b.wait > 0 && !panic) return;
    b.frozen = false; b.wait = 0.4;
    const L = S.L, gemAt = (u) => L.gems.some((g) => !g.taken && !g.lost && idx(g.c, g.r) === u);
    let res = findPath(p.at, gemAt, true) || findPath(p.at, gemAt, false);
    let goal = res && res.path[res.path.length - 1];
    if (!goal) {
      let best = null, bk = 9;
      for (const [dc, dr] of N4) {
        const cc = p.at.c + dc, rr = p.at.r + dr; if (!inGrid(cc, rr)) continue;
        const t = L.tiles[idx(cc, rr)]; if (!walk(t)) continue;
        const kk = t.heat / L.P.T + (t.state === 'warn' ? 2 : 0) + R() * 0.1;
        if (kk < bk) { bk = kk; best = { c: cc, r: rr }; }
      }
      goal = best;
    }
    if (!goal) return;
    b.tap = { x: cx(goal.c) + R.range(-22, 22), y: cy(goal.r) + R.range(-22, 22), t: R.range(0.07, 0.14) };
  }

  Juice.runGame(game);
})();
