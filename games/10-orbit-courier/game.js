// Gravity Parcel — original prototype. A tiny courier ship circles a planet; tap to let go of the orbit
// and fly straight. Cross another planet's gravity ring to get captured. Drop parcels on every marked
// planet before the fuel runs out. Gravity near the rings bends your path: skim one for a slingshot.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx } = Juice;
  const TAU = Math.PI * 2;
  const G0 = 1150, ZONE = 1.85, ORB_DRAIN = 4, FLY_DRAIN = 9, MAXLV = 12;
  const AREA = { x0: 70, x1: 1010, y0: 400, y1: 1420 };
  const BOUND = { x0: -260, x1: W + 260, y0: -120, y1: H + 200 };
  const HUES = [['#5B8CFF', '#1C2E7A'], ['#FF7A59', '#7A2412'], ['#4FE3B0', '#0F5E48'], ['#C084FF', '#4A1E7A'], ['#FF5FA2', '#701640'], ['#7FD4FF', '#1A4F6E'], ['#F5B84A', '#6E4410']];
  let R, S, bg;

  // ---------- pure world simulation (used by the game, the bot planner and the level verifier) ----------
  function ppos(p, t) {
    p.x = p.x0 + p.ax * Math.sin(p.w * t + p.ph);
    p.y = p.y0 + p.ay * Math.sin(p.w * t * 1.0 + p.ph + 1.3);
  }
  function cloneW(w) {
    return {
      t: w.t, fuel: w.fuel, left: w.left, v0: w.v0, freeze: w.freeze,
      planets: w.planets.map((p) => Object.assign({}, p)),
      ship: Object.assign({}, w.ship, { zones: w.ship.zones.map((z) => (z ? Object.assign({}, z) : null)) }),
    };
  }
  function release(w) {
    const s = w.ship;
    s.mode = 'fly';
    s.vx = -Math.sin(s.th) * s.dir * s.v; s.vy = Math.cos(s.th) * s.dir * s.v;
    s.from = s.p; s.zones = w.planets.map(() => null);
  }
  function capture(w, j, ev) {
    const s = w.ship, p = w.planets[j];
    const rx = s.x - p.x, ry = s.y - p.y, d = Math.hypot(rx, ry);
    s.dir = rx * s.vy - ry * s.vx >= 0 ? 1 : -1;
    s.mode = 'orbit'; s.p = j; s.r = d; s.th = Math.atan2(ry, rx);
    s.zones = w.planets.map(() => null);
    const del = p.target && !p.done;
    if (del) { p.done = true; w.left--; }
    if (ev) ev.push({ type: 'capture', j, deliver: del });
  }
  function stepW(w, dt, ev) {
    w.t += dt;
    for (const p of w.planets) ppos(p, w.t);
    const s = w.ship;
    if (s.mode === 'orbit') {
      const p = w.planets[s.p];
      s.r += (p.R * 0.7 - s.r) * Math.min(1, dt * 4);
      s.v += (w.v0 - s.v) * Math.min(1, dt * 1.5);
      s.th += (s.dir * s.v / s.r) * dt;
      s.x = p.x + Math.cos(s.th) * s.r; s.y = p.y + Math.sin(s.th) * s.r;
      s.vx = -Math.sin(s.th) * s.dir * s.v; s.vy = Math.cos(s.th) * s.dir * s.v;
      if (!w.freeze) w.fuel -= ORB_DRAIN * dt;
    } else {
      let ax = 0, ay = 0;
      for (let j = 0; j < w.planets.length; j++) {
        const p = w.planets[j], dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy);
        if (j === s.from) { if (d > p.R + 30) s.from = -1; else continue; }
        if (s.mode === 'fly' && d < p.R) { capture(w, j, ev); return; }
        if (d < p.R * ZONE) {
          const a = G0 * (p.R / d) * (p.R / d);
          ax += (a * dx) / d; ay += (a * dy) / d;
          const z = s.zones[j];
          if (!z) s.zones[j] = { a0: Math.atan2(s.vy, s.vx), minD: d };
          else z.minD = Math.min(z.minD, d);
        } else if (s.zones[j]) {
          const z = s.zones[j]; s.zones[j] = null;
          let bend = Math.atan2(s.vy, s.vx) - z.a0;
          bend = Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend)));
          if (s.mode === 'fly' && bend > 0.5) {
            s.v = Math.min(s.v * 1.18, w.v0 * 1.6);
            if (ev) ev.push({ type: 'sling', j, bend });
          } else if (s.mode === 'fly' && z.minD < p.R * 1.2) { if (ev) ev.push({ type: 'skim', j }); }
        }
      }
      if (s.mode === 'drift') { ax = 0; ay = 0; s.v *= Math.pow(0.4, dt); }
      const sp = s.v;
      s.vx += ax * dt; s.vy += ay * dt;
      const m = Math.hypot(s.vx, s.vy) || 1; s.vx = (s.vx / m) * sp; s.vy = (s.vy / m) * sp;
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.mode === 'fly' && !w.freeze) w.fuel -= FLY_DRAIN * dt;
      if (s.x < BOUND.x0 || s.x > BOUND.x1 || s.y < BOUND.y0 || s.y > BOUND.y1) {
        if (!s.gone) { s.gone = true; if (ev) ev.push({ type: 'lost' }); }
      }
    }
    if (w.fuel <= 0 && s.mode !== 'drift') {
      w.fuel = 0;
      if (s.mode === 'orbit') { s.vx = -Math.sin(s.th) * s.dir * s.v; s.vy = Math.cos(s.th) * s.dir * s.v; s.from = s.p; s.zones = w.planets.map(() => null); }
      s.mode = 'drift';
      if (ev) ev.push({ type: 'empty' });
    }
  }
  function simFlight(c, maxF) {
    const ev = [];
    let sling = 0;
    for (let i = 0; i < maxF; i++) {
      stepW(c, 1 / 60, ev);
      for (const e of ev) {
        if (e.type === 'sling') sling++;
        else if (e.type === 'capture') return { kind: 'cap', j: e.j, deliver: e.deliver, time: i / 60, sling, w: c };
        else if (e.type === 'lost' || e.type === 'empty') return { kind: 'fail', time: i / 60, sling };
      }
      ev.length = 0;
    }
    return { kind: 'fail', time: maxF / 60, sling };
  }
  function nearestTarget(w, j) {
    const p = w.planets[j]; let best = 3000;
    for (const q of w.planets) if (q.target && !q.done) best = Math.min(best, Math.hypot(q.x - p.x, q.y - p.y));
    return best;
  }
  // Look at every release moment over the next ~1.3 laps and score where the ship would end up.
  function plan(w) {
    const s = w.ship;
    const lap = Math.ceil((TAU / (s.v / Math.max(40, s.r))) * 60);
    const maxK = Math.min(260, Math.round(lap * 1.35) + 10), minK = 12;
    const cur = cloneW(w); cur.fuel = 1e6;
    let best = { k: maxK, score: -1e9, res: null };
    for (let k = 0; k < maxK; k++) {
      if (k >= minK) {
        const c = cloneW(cur); release(c);
        const res = simFlight(c, 300);
        let sc;
        if (res.kind !== 'cap') sc = -1000 - k;
        else if (res.j === s.p) sc = 2 - k / 60;
        else if (res.deliver) sc = 100 - (k / 60) * 8 - res.time * 6 + res.sling * 14;
        else sc = 40 - nearestTarget(res.w, res.j) / 30 - (k / 60) * 8 - res.time * 6 + res.sling * 8;
        if (sc > best.score) best = { k, score: sc, res };
      }
      stepW(cur, 1 / 60, null);
    }
    return best;
  }

  // ---------- level generator: place planets, verify with a perfect bot, size the fuel tank ----------
  function genLevel(n) {
    const nP = Math.min(4 + Math.floor((n - 1) * 0.5), 8);
    const nT = Math.min(2 + Math.floor((n - 1) / 2), nP - 1, 5);
    const nMove = n >= 3 ? Math.min(Math.floor((n - 1) / 2), 3) : 0;
    const Rb = Math.max(108, 158 - n * 4.5);
    const v0 = 640 + 14 * n;
    for (let att = 0; att < 300; att++) {
      const movers = new Set();
      while (movers.size < nMove) movers.add(R.int(1, nP - 1));
      const planets = [];
      for (let i = 0; i < nP; i++) {
        const mv = movers.has(i);
        const Rr = Rb * R.range(0.88, 1.15);
        let ok = false, x = 0, y = 0;
        for (let tr = 0; tr < 200 && !ok; tr++) {
          x = R.range(AREA.x0 + Rr * 0.7, AREA.x1 - Rr * 0.7); y = R.range(AREA.y0 + Rr * 0.6, AREA.y1 - Rr * 0.6);
          ok = planets.every((q) => Math.hypot(q.x0 - x, q.y0 - y) > Rr + q.R + 15 + (mv || q.mover ? 70 : 0));
        }
        if (!ok) break;
        const h = R.int(0, HUES.length - 1);
        planets.push({
          x0: x, y0: y, x, y, R: Rr, br: Rr * R.range(0.36, 0.44), mover: mv,
          ax: mv ? R.range(45, 85) * R.sign() : 0, ay: mv ? R.range(25, 60) : 0, w: mv ? R.range(0.6, 1.0) : 0, ph: R() * TAU,
          target: false, done: false, hue: h, spin: R.range(0.3, 0.8) * R.sign(), bands: R.int(2, 4),
        });
      }
      if (planets.length < nP) continue;
      const cand = planets.slice(1).map((p, i) => ({ i: i + 1, d: Math.hypot(p.x0 - planets[0].x0, p.y0 - planets[0].y0) + R() * 300 }));
      cand.sort((a, b) => b.d - a.d);
      for (let k = 0; k < nT; k++) planets[cand[k].i].target = true;
      const w = {
        t: 0, fuel: 1e6, left: nT, v0, freeze: false, planets,
        ship: { mode: 'orbit', p: 0, th: R() * TAU, r: planets[0].R * 0.7, dir: R.sign(), v: v0, x: 0, y: 0, vx: 0, vy: 0, from: -1, zones: planets.map(() => null), gone: false },
      };
      for (const p of planets) ppos(p, 0);
      stepW(w, 0, null);
      // verify
      const test = cloneW(w); let hops = 0, okRun = true, slings = 0;
      while (test.left > 0) {
        if (++hops > 9) { okRun = false; break; }
        const b = plan(test);
        if (b.score < -500) { okRun = false; break; }
        for (let k = 0; k < b.k; k++) stepW(test, 1 / 60, null);
        release(test);
        const res = simFlight(test, 300);
        if (res.kind !== 'cap') { okRun = false; break; }
        slings += res.sling;
      }
      if (!okRun || hops < nT) continue;
      const used = 1e6 - test.fuel;
      const factor = Math.max(1.16, 1.8 - 0.07 * (n - 1));
      w.fuel = w.fuelMax = used * factor + 4;
      w.hops = hops; w.slings = slings;
      return w;
    }
    throw new Error('level gen failed');
  }

  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); const r = makeRng(11);
    const gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#07061a'); gr.addColorStop(0.5, '#0a0b26'); gr.addColorStop(1, '#120720');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    for (const [cx, cy, rr, col] of [[200, 700, 520, 'rgba(90,60,200,0.16)'], [880, 1300, 600, 'rgba(200,60,140,0.12)'], [600, 300, 400, 'rgba(40,140,220,0.10)']]) {
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    for (let i = 0; i < 260; i++) {
      const s = r() < 0.08 ? 3 : r() < 0.4 ? 2 : 1.2;
      x.fillStyle = `rgba(255,255,255,${r.range(0.15, 0.75)})`; x.beginPath(); x.arc(r() * W, r() * H, s, 0, TAU); x.fill();
    }
    return c;
  }

  // ---------- game ----------
  const game = {
    music: 'chill', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); game.moments = [];
      S = {
        f: 0, t: 0, level: 0, w: null, w0: null, phase: 'intro', phaseT: 0, streak: 0, best: 0, total: 0, fails: 0,
        failKind: '', parts: new Particles(), texts: new Texts(), shake: new Shake(), trail: [], rings: [], boxes: [],
        flash: 0, slow: 0, hitstop: 0, zoom: 1, bot: null, bye: 0,
      };
      game.cursor = { x: 540, y: 1500, visible: false, down: false };
      startLevel(1, false);
    },
    pointer(type) {
      if (type !== 'down') return;
      if (S.phase === 'fail') { if (S.phaseT > 0.8) startLevel(S.level, true); return; }
      if (S.phase === 'done') { if (S.phaseT > 1) startLevel(1, false); return; }
      if ((S.phase === 'play' || S.phase === 'intro') && S.w.ship.mode === 'orbit') doRelease();
    },
    state() {
      return { level: S.level, phase: S.phase, fuel: +(S.w.fuel / S.w.fuelMax).toFixed(2), left: S.w.left, streak: S.streak, best: S.best, fails: S.fails, total: S.total };
    },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.3; }
      S.zoom += ((S.slow > 0 ? 1.1 : 1) - S.zoom) * Math.min(1, (1 / 60) * 5);
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2.5);
      for (const r of S.rings) r.age += dt;
      S.rings = S.rings.filter((r) => r.age < r.life);
      for (const b of S.boxes) b.age += dt;
      S.boxes = S.boxes.filter((b) => b.age < 0.5);
      if (game.bot) bot(dt);
      if (S.phase === 'intro' && S.phaseT > 0.8) { S.phase = 'play'; S.phaseT = 0; }
      const w = S.w, ev = [];
      stepW(w, dt, ev);
      for (const e of ev) onEvent(e);
      const s = w.ship;
      S.trail.push({ x: s.x, y: s.y, fly: s.mode !== 'orbit' });
      if (S.trail.length > 46) S.trail.shift();
      if (s.mode === 'fly' && S.f % 2 === 0) {
        S.parts.add({ x: s.x - s.vx * 0.02, y: s.y - s.vy * 0.02, vx: -s.vx * 0.15 + R.range(-40, 40), vy: -s.vy * 0.15 + R.range(-40, 40), life: 0.35, size: 7, color: R.pick(['#FFD23F', '#FF8A3D', '#fff']) });
      }
      if (S.phase === 'play' && w.fuel / w.fuelMax < 0.25 && s.mode !== 'drift') {
        const sec = Math.ceil(S.t * 3);
        if (sec !== S.lastBeep) { S.lastBeep = sec; sfx('click', 0, 0.5); }
      }
      if (S.phase === 'clear' && S.phaseT > 1.9) {
        if (S.level >= MAXLV) { S.phase = 'done'; S.phaseT = 0; sfx('win'); game.moments.push({ frame: S.f, kind: 'done', level: S.level }); }
        else startLevel(S.level + 1, false);
      } else if (S.phase === 'fail' && game.bot && S.phaseT > 2.4) startLevel(S.level, true);
      else if (S.phase === 'done' && game.bot && S.phaseT > 4) startLevel(1, false);
    },
    render(ctx) {
      const w = S.w, s = w.ship;
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.save();
      const k = (S.zoom - 1) * 4;
      const fx = 540 + (Math.max(0, Math.min(W, s.x)) - 540) * k, fy = 900 + (Math.max(300, Math.min(1500, s.y)) - 900) * k;
      ctx.translate(540 + sx, 900 + sy); ctx.scale(S.zoom, S.zoom); ctx.translate(-fx, -fy);
      for (const p of w.planets) drawRing(ctx, p);
      for (const p of w.planets) drawPlanet(ctx, p);
      if (s.mode === 'orbit' && (S.phase === 'play' || S.phase === 'intro')) drawAim(ctx, s);
      drawTrail(ctx);
      drawFx(ctx);
      S.parts.draw(ctx);
      drawShip(ctx, s);
      ctx.restore();
      ctx.save(); ctx.translate(sx, sy); S.texts.draw(ctx); ctx.restore();
      drawHud(ctx);
    },
  };

  function startLevel(n, retry) {
    if (!retry) { S.level = n; S.w0 = genLevel(n); }
    if (n === 1 && !retry) S.total = 0;
    S.w = cloneW(S.w0); S.w.fuelMax = S.w0.fuelMax;
    S.phase = 'intro'; S.phaseT = 0; S.streak = 0; S.trail = []; S.rings = []; S.boxes = []; S.slow = 0; S.bye = 0;
    S.texts.list = [];
    S.texts.add(retry ? 'TRY AGAIN' : `LEVEL ${n}`, 540, 900, { size: 110, color: retry ? '#FFD23F' : '#fff', life: 1.0, vy: -20 });
    sfx('whoosh', 0, 0.5);
    S.bot = { plan: null, wait: 0.35, press: 0 };
  }
  function doRelease() {
    release(S.w);
    sfx('draw', 0, 0.7); sfx('pop', 2, 0.35);
    const s = S.w.ship;
    S.parts.burst(R, s.x, s.y, 10, { speed: 280, color: ['#fff', '#FFD23F'], life: 0.3, size: 6 });
  }
  function onEvent(e) {
    const w = S.w, s = w.ship;
    if (S.phase === 'fail' || S.phase === 'done') {
      if (e.type === 'lost') S.bye = 0;
      return;
    }
    if (e.type === 'capture') {
      const p = w.planets[e.j];
      S.rings.push({ x: p.x, y: p.y, r: p.R, age: 0, life: 0.5, col: e.deliver ? '#FFD23F' : '#9FD8FF', p });
      sfx('bounce', 3, 0.5); sfx('snap', 0, 0.25);
      S.parts.burst(R, s.x, s.y, 12, { speed: 320, color: ['#fff', '#9FD8FF'], life: 0.35, size: 6 });
      const fuelK = w.fuel / w.fuelMax;
      if (e.deliver) {
        S.streak++; S.total++; if (S.streak > S.best) S.best = S.streak;
        sfx('chime', 4 + S.streak, 0.85); sfx('pop', 6 + S.streak, 0.5);
        S.shake.add(8 + S.streak * 2); S.flash = Math.min(0.5, S.flash + 0.15);
        S.boxes.push({ x: p.x, y: p.y - p.br - 46, age: 0 });
        S.parts.burst(R, p.x, p.y, 34, { speed: 700, color: ['#FFD23F', '#FFF1B0', HUES[p.hue][0], '#fff'], life: 0.8, size: 10 });
        if (w.left === 0) {
          S.phase = 'clear'; S.phaseT = 0; w.freeze = true; S.slow = 0.6; S.hitstop = 4; S.flash = 0.7;
          sfx('win', 0, 0.9); sfx('combo', 8);
          S.texts.list = S.texts.list.filter((t) => !t.big);
          S.texts.add('ALL DELIVERED!', 540, 900, { size: 100, color: '#7CF29A', life: 1.8, vy: -25 });
          const close = fuelK < 0.14;
          if (close) S.texts.add(`ON FUMES: ${Math.round(fuelK * 100)}% FUEL`, 540, 1010, { size: 62, color: '#FFD23F', life: 1.8, vy: -25 });
          game.moments.push({ frame: S.f, kind: close ? 'fumes' : 'clear', level: S.level, fuel: +fuelK.toFixed(2), combo: close ? 6 : 1 });
          if (S.streak >= 2) game.moments.push({ frame: S.f, kind: 'streak', combo: S.streak, level: S.level });
        } else if (S.streak >= 2) {
          sfx('combo', S.streak + 2); S.slow = 0.45; S.hitstop = 3;
          S.texts.list = S.texts.list.filter((t) => !t.big);
          S.texts.add(S.streak >= 3 ? `x${S.streak} DROP STREAK!` : 'DOUBLE DROP!', 540, 860, { size: 84, color: '#FFD23F', life: 1.2, vy: -40 });
          game.moments.push({ frame: S.f, kind: 'streak', combo: S.streak, level: S.level });
        } else {
          S.texts.add('DELIVERED!', tx(p.x, 180), p.y - p.R - 30, { size: 56, color: '#FFD23F', life: 0.9 });
        }
        if (fuelK < 0.1 && w.left > 0) game.moments.push({ frame: S.f, kind: 'lowfuel', level: S.level, fuel: +fuelK.toFixed(2) });
      } else {
        S.streak = 0;
      }
    } else if (e.type === 'sling') {
      sfx('whoosh', 0, 0.9); sfx('combo', 3, 0.6);
      S.slow = 0.5; S.shake.add(10);
      S.texts.add('SLINGSHOT!', tx(s.x, 230), s.y - 90, { size: 80, color: '#7CF2FF', life: 1.0, vy: -60 });
      S.parts.burst(R, s.x, s.y, 26, { speed: 600, color: ['#7CF2FF', '#fff'], life: 0.5, size: 8 });
      game.moments.push({ frame: S.f, kind: 'sling', level: S.level, combo: 4 });
    } else if (e.type === 'skim') {
      sfx('snap', 0, 0.5);
      S.texts.add('CLOSE ONE!', tx(s.x, 180), s.y - 70, { size: 54, color: '#fff', life: 0.8 });
      game.moments.push({ frame: S.f, kind: 'skim', level: S.level });
    } else if (e.type === 'lost' || e.type === 'empty') {
      S.phase = 'fail'; S.phaseT = 0; S.fails++; S.streak = 0; S.failKind = e.type;
      S.texts.list = [];
      sfx('lose'); S.shake.add(18);
      if (e.type === 'empty') S.parts.burst(R, s.x, s.y, 20, { speed: 250, color: ['#888', '#bbb', '#FF8A3D'], life: 0.8, size: 9, add: false });
      game.moments.push({ frame: S.f, kind: e.type, level: S.level });
    }
  }

  const tx = (x, m) => Math.max(m, Math.min(W - m, x));

  // ---------- drawing ----------
  function drawRing(ctx, p) {
    const tgt = p.target && !p.done;
    ctx.save();
    if (p.mover) {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 3; ctx.setLineDash([4, 14]);
      ctx.beginPath(); ctx.ellipse(p.x0, p.y0, Math.abs(p.ax), p.ay, 0, 0, TAU); ctx.stroke();
    }
    const g = ctx.createRadialGradient(p.x, p.y, p.br, p.x, p.y, p.R * ZONE);
    g.addColorStop(0, tgt ? 'rgba(255,210,63,0.14)' : 'rgba(120,170,255,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.R * ZONE, 0, TAU); ctx.fill();
    ctx.setLineDash([14, 12]); ctx.lineDashOffset = -S.t * 40 * p.spin;
    ctx.lineWidth = tgt ? 5 : 3.5;
    ctx.strokeStyle = tgt ? 'rgba(255,210,63,0.85)' : p.done ? 'rgba(124,242,154,0.6)' : 'rgba(170,200,255,0.45)';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.R, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  function drawPlanet(ctx, p) {
    const [c1, c2] = HUES[p.hue];
    ctx.save(); ctx.translate(p.x, p.y);
    const g = ctx.createRadialGradient(-p.br * 0.35, -p.br * 0.4, p.br * 0.1, 0, 0, p.br);
    g.addColorStop(0, '#fff'); g.addColorStop(0.18, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.br, 0, TAU); ctx.fill();
    ctx.save(); ctx.clip();
    ctx.globalAlpha = 0.22; ctx.fillStyle = '#000';
    for (let i = 0; i < p.bands; i++) {
      const yy = -p.br + ((i + 0.7) * 2 * p.br) / (p.bands + 0.4);
      ctx.beginPath(); ctx.ellipse(Math.sin(S.t * p.spin + i) * 10, yy, p.br * 1.3, p.br * 0.09, 0.15, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.restore();
    if (p.target) {
      const bob = Math.sin(S.t * 4 + p.x) * 8;
      const y = p.y - p.br - 46 + (p.done ? 0 : bob);
      if (!p.done) drawBox(ctx, p.x, y, 1);
      else {
        ctx.save(); ctx.translate(p.x, y);
        ctx.fillStyle = '#2ECF6A'; ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(-11, 1); ctx.lineTo(-3, 10); ctx.lineTo(12, -9); ctx.stroke();
        ctx.restore();
      }
    }
  }
  function drawBox(ctx, x, y, sc) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
    ctx.fillStyle = '#C98A3E'; ctx.strokeStyle = '#000'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(-24, -20, 48, 40, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFD23F'; ctx.fillRect(-5, -20, 10, 40); ctx.fillRect(-24, -4, 48, 8);
    ctx.restore();
  }
  function drawAim(ctx, s) {
    const hx = -Math.sin(s.th) * s.dir, hy = Math.cos(s.th) * s.dir;
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 4; ctx.setLineDash([6, 14]); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s.x + hx * 30, s.y + hy * 30); ctx.lineTo(s.x + hx * 190, s.y + hy * 190); ctx.stroke();
    ctx.restore();
  }
  function drawTrail(ctx) {
    const T = S.trail; if (T.length < 2) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (let i = 1; i < T.length; i++) {
      const k = i / T.length;
      ctx.globalAlpha = k * 0.85; ctx.strokeStyle = T[i].fly ? '#FFD23F' : '#7CF2FF'; ctx.lineWidth = 3 + k * 11;
      ctx.beginPath(); ctx.moveTo(T[i - 1].x, T[i - 1].y); ctx.lineTo(T[i].x, T[i].y); ctx.stroke();
    }
    ctx.restore();
  }
  function drawShip(ctx, s) {
    const a = Math.atan2(s.vy, s.vx) + (s.mode === 'drift' ? S.t * 4 : 0);
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(a); ctx.scale(1.4, 1.4);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 46); g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 46, 0, TAU); ctx.fill();
    if (s.mode === 'fly') {
      ctx.fillStyle = '#FF8A3D'; ctx.beginPath(); ctx.moveTo(-14, -9); ctx.lineTo(-38 - Math.sin(S.t * 60) * 8, 0); ctx.lineTo(-14, 9); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = s.mode === 'drift' ? '#8a8f9e' : '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(-16, -17); ctx.lineTo(-8, 0); ctx.lineTo(-16, 17); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFD23F'; ctx.beginPath(); ctx.arc(4, 0, 6, 0, TAU); ctx.fill();
    ctx.restore();
    if (S.phase === 'fail' && S.failKind === 'lost' && s.x > -40 && s.x < W + 40 && s.y > 0 && s.y < H) {
      drawText(ctx, 'bye...', s.x, s.y - 60, 40, '#cfd6ff');
    }
  }
  function drawFx(ctx) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const r of S.rings) {
      const k = r.age / r.life;
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.col; ctx.lineWidth = 16 * (1 - k) + 2;
      ctx.beginPath(); ctx.arc(r.p.x, r.p.y, r.r * (1 + k * 0.5), 0, TAU); ctx.stroke();
    }
    ctx.restore();
    for (const b of S.boxes) {
      const k = b.age / 0.5;
      ctx.save(); ctx.globalAlpha = 1 - k; drawBox(ctx, b.x, b.y - k * 80, 1 + k * 1.2); ctx.restore();
    }
  }
  function drawHud(ctx) {
    const w = S.w;
    drawText(ctx, `LEVEL ${S.level}`, 70, 250, 56, '#fff', '#000', 'left');
    const tot = w.planets.filter((p) => p.target).length;
    drawText(ctx, `${tot - w.left}/${tot}`, 860, 250, 56, '#fff', '#000', 'right');
    drawBox(ctx, 905, 250, 0.9);
    const k = Math.max(0, w.fuel / w.fuelMax);
    drawText(ctx, 'FUEL', 70, 318, 30, '#cfd6ff', '#000', 'left');
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.roundRect(170, 305, 750, 26, 13); ctx.fill();
    const low = k < 0.25 && S.phase === 'play';
    const blink = low && Math.floor(S.t * 8) % 2 === 0;
    ctx.fillStyle = k > 0.45 ? '#7CF2FF' : k > 0.25 ? '#FFD23F' : blink ? '#fff' : '#FF3D6E';
    if (k > 0) { ctx.beginPath(); ctx.roundRect(170, 305, Math.max(26, 750 * k), 26, 13); ctx.fill(); }
    if (low) {
      const g = ctx.createRadialGradient(540, 960, 560, 540, 960, 1250);
      g.addColorStop(0, 'rgba(255,0,60,0)'); g.addColorStop(1, `rgba(255,0,60,${0.22 + 0.12 * Math.sin(S.t * 14)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.3})`; ctx.fillRect(0, 0, W, H); }
    if (S.phase === 'fail') {
      const a = Math.min(0.6, Math.max(0, S.phaseT - 0.5) * 1.2);
      ctx.fillStyle = `rgba(8,0,10,${a})`; ctx.fillRect(0, 0, W, H);
      if (S.phaseT > 0.5) {
        drawText(ctx, S.failKind === 'lost' ? 'LOST IN SPACE' : 'OUT OF FUEL', 540, 880, 100, '#FF3D6E');
        drawText(ctx, `LEVEL ${S.level}  ·  TAP TO RETRY`, 540, 1000, 44, '#fff');
      }
    } else if (S.phase === 'done') {
      ctx.fillStyle = `rgba(4,2,14,${Math.min(0.7, S.phaseT)})`; ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'ROUTE', 540, 840, 120, '#FFD23F');
      drawText(ctx, 'COMPLETE!', 540, 970, 120, '#fff');
      drawText(ctx, `${S.total} PARCELS  ·  BEST STREAK ${S.best}`, 540, 1100, 44, '#cfd6ff');
    }
  }

  // ---------- bot: plans the release with a look-ahead, but its thumb is sometimes a few frames off ----------
  function bot(dt) {
    const b = S.bot, c = game.cursor, s = S.w.ship;
    if (!b) return;
    if (b.press > 0) { b.press -= dt; if (b.press <= 0) c.down = false; }
    const live = S.phase === 'play' || S.phase === 'intro';
    c.visible = live;
    const tx = Math.max(140, Math.min(900, s.x + 70)), ty = Math.max(420, Math.min(1400, s.y + 110));
    c.x += (tx - c.x) * Math.min(1, dt * 6); c.y += (ty - c.y) * Math.min(1, dt * 6);
    if (!live || s.mode !== 'orbit') { b.plan = null; return; }
    if (b.wait > 0) { b.wait -= dt; return; }
    if (!b.plan) {
      const p = plan(S.w);
      let k = p.k;
      const pErr = Math.min(0.42, 0.1 + 0.035 * S.level);
      if (p.score > -500 && R() < pErr) k = Math.max(0, k + R.sign() * R.int(3, 7));
      b.plan = { at: S.f + k, ok: p.score > -500 };
      if (!b.plan.ok) { b.plan = null; b.wait = 0.4; return; }
    }
    if (S.f >= b.plan.at) {
      if (b.plan.ok) { game.pointer('down'); c.down = true; b.press = 0.1; b.wait = 0.2; }
      b.plan = null;
    }
  }

  Juice.runGame(game);
})();
