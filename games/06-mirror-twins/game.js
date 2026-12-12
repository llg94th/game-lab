// Mirrorlings — original prototype. The portrait screen is split by a mirror.
// One finger moves two mirrored twins at once; each half throws different walls at its twin.
// Find the one spot that is safe on BOTH sides, grab gems, and make the twins high-five at the end of a level.
(function () {
  'use strict';
  const { W, H, makeRng, Particles, Texts, Shake, drawText, sfx } = Juice;
  const CX = W / 2, TY = 1450, TR = 40;            // mirror x, twins' y, twin radius
  const LANES = 4, LW = 125, LD = (i) => 82.5 + LW * i; // lane i = distance from the mirror
  const BW = 113, BH = 64, GR = 30;                 // block size, gem radius
  const TSPD = 2800, MAXLV = 10;
  const COLL = '#FF5C8A', COLR = '#3DD9FF', GOLD = '#FFD23F', GEM = '#7CFF9B';
  let R, S, bg;

  const speedOf = (lv) => 560 + 75 * (lv - 1);
  const spacingOf = (lv) => Math.max(360, 540 - 22 * (lv - 1));
  const xOf = (side, d) => (side === 'L' ? CX - d : CX + d);

  // ---------- level generator (keeps a guaranteed-safe lane path) ----------
  function genLevel(lv) {
    const speed = speedOf(lv), sp = spacingOf(lv), n = 4 + 2 * lv;
    const pBlock = Math.min(0.5 + 0.04 * lv, 0.8);
    const ev = [];
    let y = -speed * 1.6, s = 1, lastY = null;
    for (let k = 0; k < n; k++) {
      const half = lv >= 3 && R() < 0.5 ? R.pick(['L', 'R']) : 'B';
      const gap = half === 'B' ? sp : sp * 0.68;
      if (lastY !== null) y -= gap;
      const gapT = lastY === null ? 9 : (gap - BH - 2 * TR) / speed;
      const reach = Math.max(0, Math.floor(Math.max(0, gapT - 0.17) * TSPD / LW));
      const opts = [];
      for (let i = 0; i < LANES; i++) if (Math.abs(i - s) <= reach) opts.push(i);
      let ns = R.pick(opts);
      if (ns === s && opts.length > 1 && R() < 0.6) ns = R.pick(opts.filter((i) => i !== s));
      s = ns;
      const sides = half === 'B' ? ['L', 'R'] : [half];
      const blocked = { L: [], R: [] };
      for (const sd of sides) {
        let b = [];
        for (let i = 0; i < LANES; i++) if (i !== s && R() < pBlock) b.push(i);
        while (b.length < 2) { const c = R.int(0, LANES - 1); if (c !== s && !b.includes(c)) b.push(c); }
        blocked[sd] = b.sort();
      }
      if (half === 'B' && blocked.L.join() === blocked.R.join()) {
        // make the halves differ: open one blocked lane on a random side (a decoy only safe on one side)
        const sd = R.pick(['L', 'R']); blocked[sd].splice(R.int(0, blocked[sd].length - 1), 1);
        if (blocked[sd].length < 1) blocked[sd].push((s + 2) % LANES);
      }
      const e = { y, half, blocked, safe: s, gem: null, passed: false, near: false };
      // gems: on the safe path, sometimes on both sides, sometimes as bait (free on one side only)
      const gr = R();
      if (half === 'B') {
        const decoy = [];
        for (let i = 0; i < LANES; i++) {
          const fl = !blocked.L.includes(i), fr = !blocked.R.includes(i);
          if (fl !== fr) decoy.push({ lane: i, side: fl ? 'L' : 'R' });
        }
        if (gr < 0.22) e.gem = { lane: s, sides: ['L', 'R'], bait: false };
        else if (gr < 0.42 && decoy.length) { const d = R.pick(decoy); e.gem = { lane: d.lane, sides: [d.side], bait: true }; }
        else if (gr < 0.62) e.gem = { lane: s, sides: [R.pick(['L', 'R'])], bait: false };
      } else if (gr < 0.45) e.gem = { lane: s, sides: [half], bait: false };
      if (e.gem) e.gem.got = {};
      ev.push(e); lastY = y;
    }
    return { lv, speed, events: ev, endY: y - 200 };
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ---------- background ----------
  function makeBg() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    let g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#12061f'); g.addColorStop(1, '#2b0b36');
    x.fillStyle = g; x.fillRect(0, 0, CX, H);
    g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#03121c'); g.addColorStop(1, '#073241');
    x.fillStyle = g; x.fillRect(CX, 0, CX, H);
    const r = makeRng(99);
    for (let i = 0; i < 160; i++) {
      x.globalAlpha = r.range(0.05, 0.25); x.fillStyle = '#fff';
      x.beginPath(); x.arc(r.range(0, W), r.range(0, H), r.range(1, 3), 0, Math.PI * 2); x.fill();
    }
    x.globalAlpha = 1;
    const v = x.createRadialGradient(CX, 1000, 380, CX, 1000, 1250);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
    x.fillStyle = v; x.fillRect(0, 0, W, H);
    return c;
  }

  // ---------- game ----------
  const game = {
    music: 'arcade', moments: [],
    init(seed) {
      R = makeRng(seed); bg = bg || makeBg(); game.moments = [];
      S = {
        f: 0, t: 0, lv: 1, L: null, L0: null, scroll: 0, phase: 'intro', phaseT: 0,
        score: 0, lvScore: 0, streak: 0, best: 0, fails: 0, gems: 0,
        twin: { d: LD(1), target: LD(1), vx: 0, hist: [] }, crashed: null, five: false,
        parts: new Particles(), texts: new Texts(), shake: new Shake(), rings: [],
        flash: 0, slow: 0, hitstop: 0, bot: null, retry: false,
      };
      game.cursor = { x: CX + LD(1), y: 1640, visible: false, down: false };
      startLevel(1, false);
    },
    pointer(type, x) {
      if (type === 'hover' || type === 'up') return;
      if (type === 'down') {
        if (S.phase === 'fail') { if (S.phaseT > 0.8) startLevel(S.lv, true); return; }
        if (S.phase === 'done') { if (S.phaseT > 1) { S.score = 0; startLevel(1, false); } return; }
      }
      if (S.phase === 'play' || S.phase === 'intro') S.twin.target = Math.max(TR, Math.min(500, Math.abs(x - CX)));
    },
    key(k) {
      const i = Math.round((S.twin.target - 82.5) / LW);
      if (k === 'ArrowLeft') game.pointer('move', CX + LD(Math.max(0, i - 1)));
      if (k === 'ArrowRight') game.pointer('move', CX + LD(Math.min(LANES - 1, i + 1)));
    },
    state() {
      return { level: S.lv, phase: S.phase, score: S.score, streak: S.streak, best: S.best, fails: S.fails, gems: S.gems };
    },
    update(dt) {
      S.f++;
      if (S.hitstop > 0) { S.hitstop--; S.shake.update(dt); return; }
      if (S.slow > 0) { S.slow -= dt; dt *= 0.33; }
      S.t += dt; S.phaseT += dt;
      S.parts.update(dt); S.texts.update(dt); S.shake.update(dt);
      S.flash = Math.max(0, S.flash - dt * 2.5);
      for (const r of S.rings) r.age += dt;
      S.rings = S.rings.filter((r) => r.age < r.life);
      if (game.bot) bot(dt);
      const tw = S.twin;
      if (S.phase !== 'fail') {
        const diff = tw.target - tw.d, mv = Math.sign(diff) * Math.min(Math.abs(diff), TSPD * dt);
        tw.d += mv; tw.vx = mv / dt;
      } else tw.vx = 0;
      tw.hist.unshift(tw.d); if (tw.hist.length > 6) tw.hist.pop();

      if (S.phase === 'intro' || S.phase === 'play') {
        S.scroll += S.L.speed * dt;
        if (S.phase === 'intro' && S.phaseT > 1.0) { S.phase = 'play'; S.phaseT = 0; }
        checkWorld();
        if (S.phase === 'play' && S.L.endY + S.scroll > TY + 120) clearLevel();
      } else if (S.phase === 'clear') {
        tw.target = TR + 2;
        if (!S.five && (tw.d <= TR + 4 || S.phaseT > 0.5)) highFive();
        if (S.phaseT > 2.2) {
          if (S.lv >= MAXLV) { S.phase = 'done'; S.phaseT = 0; sfx('win'); game.moments.push({ frame: S.f, kind: 'done', level: S.lv }); }
          else startLevel(S.lv + 1, false);
        }
      } else if (S.phase === 'fail' && game.bot && S.phaseT > 2.6) startLevel(S.lv, true);
      else if (S.phase === 'done' && game.bot && S.phaseT > 4) { S.score = 0; startLevel(1, false); }
      // ambient sparkle off the twins while moving
      if (Math.abs(tw.vx) > 600 && S.f % 2 === 0) for (const sd of ['L', 'R']) S.parts.add({ x: xOf(sd, tw.d), y: TY + R.range(-20, 20), vx: R.range(-60, 60), vy: R.range(60, 160), life: 0.35, size: 6, color: sd === 'L' ? '#FFB3C8' : '#B5F1FF' });
    },
    render(ctx) {
      const [sx, sy] = S.shake.offset();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.save(); ctx.translate(sx, sy);
      drawLanes(ctx);
      drawEvents(ctx);
      drawMirror(ctx);
      drawTwins(ctx);
      drawFx(ctx);
      S.parts.draw(ctx);
      S.texts.draw(ctx);
      ctx.restore();
      if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.5})`; ctx.fillRect(0, 0, W, H); }
      drawHud(ctx);
      if (S.phase === 'fail' && S.phaseT > 0.6) drawFail(ctx);
      if (S.phase === 'done') drawDone(ctx);
    },
  };

  function startLevel(lv, retry) {
    if (retry) { S.L = clone(S.L0); S.score = S.lvScore; }
    else { S.lv = lv; S.L0 = genLevel(lv); S.L = clone(S.L0); S.lvScore = S.score; }
    S.retry = retry; S.phase = 'intro'; S.phaseT = 0; S.scroll = 0; S.crashed = null; S.five = false;
    S.twin.target = LD(1);
    S.texts.add(retry ? 'TRY AGAIN' : `LEVEL ${lv}`, CX, 960, { size: 110, color: retry ? GOLD : '#fff', life: 1.0, vy: -20 });
    if (lv === 1 && !retry) S.texts.add('ONE FINGER · TWO TWINS', CX, 1300, { size: 52, color: GOLD, life: 1.6, vy: 0 });
    sfx('whoosh', 0, 0.7);
    botStart();
  }

  function blockRect(e, sd, lane) {
    const d = LD(lane), x = xOf(sd, d);
    return { x0: x - BW / 2, x1: x + BW / 2, y0: e.y + S.scroll - BH / 2, y1: e.y + S.scroll + BH / 2 };
  }
  function checkWorld() {
    const tw = S.twin;
    for (const e of S.L.events) {
      const ey = e.y + S.scroll;
      if (e.passed || ey < TY - 200) continue;
      if (ey - BH / 2 > TY + TR) {
        e.passed = true; S.score += 1;
        if (e.gem && !e.gem.bait) for (const sd of e.gem.sides) if (!e.gem.got[sd]) { if (S.streak >= 3) S.texts.add('streak lost', xOf(sd, LD(e.gem.lane)), TY - 110, { size: 40, color: '#aaa', life: 0.8 }); S.streak = 0; }
        continue;
      }
      // gems
      if (e.gem) for (const sd of e.gem.sides) {
        if (e.gem.got[sd]) continue;
        const gx = xOf(sd, LD(e.gem.lane)), tx = xOf(sd, tw.d);
        if (Math.hypot(gx - tx, ey - TY) < GR + TR) { e.gem.got[sd] = true; gotGem(e, sd, gx, ey); }
      }
      // walls
      const sides = e.half === 'B' ? ['L', 'R'] : [e.half];
      let minGap = 999;
      for (const sd of sides) for (const lane of e.blocked[sd]) {
        const r = blockRect(e, sd, lane), tx = xOf(sd, tw.d);
        const cx = Math.max(r.x0, Math.min(tx, r.x1)), cy = Math.max(r.y0, Math.min(TY, r.y1));
        if (Math.hypot(tx - cx, TY - cy) < TR - 2) { crash(sd, e); return; }
        if (TY + TR > r.y0 && TY - TR < r.y1) minGap = Math.min(minGap, Math.max(r.x0 - tx, tx - r.x1) - TR);
        // still standing in this wall's lane when it is about to arrive = a last-second dodge if we survive
        if (r.y1 > TY - TR - 110 && r.y1 < TY - TR && tx > r.x0 - TR * 0.6 && tx < r.x1 + TR * 0.6) e.danger = true;
      }
      if (!e.near && (minGap < 16 || e.danger) && minGap > -2 && minGap < 999) {
        e.near = true; S.slow = 0.45;
        sfx('snap', 0, 0.8);
        S.texts.add('CLOSE!', CX, TY - 170, { size: 84, color: '#fff', life: 0.9 });
        game.moments.push({ frame: S.f, kind: 'near', level: S.lv, gap: +minGap.toFixed(1) });
      }
    }
  }
  function gotGem(e, sd, x, y) {
    S.streak++; S.gems++; S.score += 5; if (S.streak > S.best) S.best = S.streak;
    const both = e.gem.sides.length === 2 && e.gem.got.L && e.gem.got.R;
    sfx('pop', Math.min(S.streak, 20), 0.6);
    S.parts.burst(R, x, y, 18, { speed: 520, color: [GEM, '#fff', '#C8FFD6'], life: 0.5, size: 8 });
    S.rings.push({ x, y, age: 0, life: 0.4, c: GEM, r: 120 });
    S.texts.add('+5', x, y - 70, { size: 54, color: GEM, life: 0.7 });
    if (both) {
      sfx('chime', 9, 0.8);
      S.texts.add('DOUBLE!', CX, TY - 200, { size: 88, color: GEM, life: 0.9 });
      game.moments.push({ frame: S.f, kind: 'double', level: S.lv, combo: S.streak });
    }
    if (S.streak % 10 === 0) {
      sfx('combo', S.streak / 10 + 4, 0.9); S.shake.add(14); S.flash = 0.5;
      S.texts.add(`STREAK ${S.streak}!`, CX, 960, { size: 110, color: GOLD, life: 1.2, vy: -40 });
      for (const s2 of ['L', 'R']) S.parts.burst(R, xOf(s2, S.twin.d), TY, 40, { speed: 900, color: [GOLD, '#fff', GEM], life: 0.8, size: 10 });
      game.moments.push({ frame: S.f, kind: 'streak', level: S.lv, combo: S.streak });
    }
  }
  function crash(sd, e) {
    S.phase = 'fail'; S.phaseT = 0; S.crashed = sd; S.fails++;
    const x = xOf(sd, S.twin.d), greedy = !!(S.bot && S.bot.greedy === e);
    S.streak = 0; S.slow = 0.6; S.hitstop = 5; S.shake.add(30); S.flash = 0.7;
    sfx('hit', 0, 1); sfx('boom', 0, 0.7); sfx('lose', 0, 0.6);
    S.parts.burst(R, x, TY, 60, { speed: 1100, color: [GOLD, '#fff', sd === 'L' ? COLL : COLR], life: 1.0, size: 12, g: 900 });
    S.rings.push({ x, y: TY, age: 0, life: 0.5, c: '#fff', r: 260 });
    S.texts.add(greedy ? 'TOO GREEDY!' : 'OOF!', x, TY - 150, { size: 80, color: '#fff', life: 1.2, vy: -30 });
    S.texts.add('!?', xOf(sd === 'L' ? 'R' : 'L', S.twin.d), TY - 110, { size: 90, color: GOLD, life: 1.4, vy: -20 });
    game.moments.push({ frame: S.f, kind: 'fail', level: S.lv, side: sd, greedy });
  }
  function clearLevel() {
    S.phase = 'clear'; S.phaseT = 0; S.five = false;
    if (game.cursor) { game.cursor.visible = false; game.cursor.down = false; }
  }
  function highFive() {
    S.five = true; S.score += 20 + S.lv * 5;
    S.shake.add(20); S.flash = 0.45; S.slow = 0.35; S.hitstop = 3;
    sfx('win', 0, 0.9); sfx('boom', 2, 0.4);
    S.parts.burst(R, CX, TY, 90, { speed: 1400, color: [GOLD, '#fff', COLL, COLR, GEM], life: 1.1, size: 13, g: 300 });
    S.rings.push({ x: CX, y: TY, age: 0, life: 0.7, c: GOLD, r: 520 });
    S.rings.push({ x: CX, y: TY, age: -0.1, life: 0.7, c: '#fff', r: 340 });
    S.texts.add(S.lv >= MAXLV ? 'ALL CLEAR!' : 'HIGH FIVE!', CX, 960, { size: 120, color: GOLD, life: 1.6, vy: -30 });
    game.moments.push({ frame: S.f, kind: 'clear', level: S.lv, score: S.score, streak: S.streak });
  }

  // ---------- drawing ----------
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawLanes(ctx) {
    ctx.save();
    for (const sd of ['L', 'R']) {
      ctx.strokeStyle = sd === 'L' ? 'rgba(255,92,138,0.14)' : 'rgba(61,217,255,0.14)';
      ctx.lineWidth = 4; ctx.setLineDash([50, 70]); ctx.lineDashOffset = -(S.scroll % 120);
      for (let i = 1; i < LANES; i++) {
        const x = xOf(sd, 20 + LW * i);
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
    }
    ctx.restore();
  }
  function drawEvents(ctx) {
    for (const e of S.L.events) {
      const ey = e.y + S.scroll;
      if (ey < -100 || ey > H + 100) continue;
      const sides = e.half === 'B' ? ['L', 'R'] : [e.half];
      for (const sd of sides) for (const lane of e.blocked[sd]) {
        const r = blockRect(e, sd, lane), col = sd === 'L' ? COLL : COLR;
        ctx.save();
        ctx.shadowColor = col; ctx.shadowBlur = 30;
        ctx.fillStyle = col; rr(ctx, r.x0, r.y0, BW, BH, 18); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.45)'; rr(ctx, r.x0 + 12, r.y0 + 10, BW - 24, 12, 6); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        // little teeth so the walls read as "danger"
        for (let k = 0; k < 3; k++) { const tx = r.x0 + 22 + k * 34; ctx.beginPath(); ctx.moveTo(tx, r.y1 - 8); ctx.lineTo(tx + 12, r.y1 - 26); ctx.lineTo(tx + 24, r.y1 - 8); ctx.fill(); }
        ctx.restore();
      }
      if (e.gem) for (const sd of e.gem.sides) {
        if (e.gem.got[sd]) continue;
        const gx = xOf(sd, LD(e.gem.lane)), pulse = 1 + Math.sin(S.t * 10 + e.y) * 0.08;
        ctx.save(); ctx.translate(gx, ey); ctx.rotate(Math.PI / 4); ctx.scale(pulse, pulse);
        ctx.shadowColor = GEM; ctx.shadowBlur = 30; ctx.fillStyle = GEM; ctx.fillRect(-GR * 0.75, -GR * 0.75, GR * 1.5, GR * 1.5);
        ctx.shadowBlur = 0; ctx.fillStyle = '#fff'; ctx.fillRect(-GR * 0.45, -GR * 0.45, GR * 0.5, GR * 0.5);
        ctx.restore();
      }
    }
  }
  function drawMirror(ctx) {
    ctx.save();
    const g = ctx.createLinearGradient(CX - 18, 0, CX + 18, 0);
    g.addColorStop(0, 'rgba(255,92,138,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(61,217,255,0)');
    ctx.fillStyle = g; ctx.fillRect(CX - 18, 0, 36, H);
    ctx.fillStyle = '#fff'; ctx.fillRect(CX - 2, 0, 4, H);
    // travelling glints
    for (let k = 0; k < 4; k++) {
      const y = ((S.scroll * 0.6 + k * 520) % (H + 200)) - 100;
      ctx.globalAlpha = 0.6; ctx.fillStyle = '#fff'; rr(ctx, CX - 6, y, 12, 90, 6); ctx.fill();
    }
    ctx.restore();
  }
  function drawTwin(ctx, sd, d, dead) {
    const tw = S.twin, x = xOf(sd, d), dir = sd === 'L' ? -1 : 1;
    const vx = tw.vx * dir; // screen velocity of this twin
    const sq = Math.min(0.25, Math.abs(vx) / 9000);
    ctx.save(); ctx.translate(x, TY);
    if (S.phase === 'clear') ctx.translate(0, -Math.abs(Math.sin(Math.min(S.phaseT, 2) * 6)) * 30 * (S.five ? 1 : 0));
    ctx.scale(1 + sq, 1 - sq * 0.7);
    ctx.shadowColor = GOLD; ctx.shadowBlur = 40;
    const g = ctx.createRadialGradient(-12, -14, 6, 0, 0, TR);
    g.addColorStop(0, '#FFF6C9'); g.addColorStop(0.5, GOLD); g.addColorStop(1, '#E39B12');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, TR, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    // little ear-tufts pointing away from the mirror
    ctx.fillStyle = '#E39B12'; ctx.beginPath(); ctx.moveTo(dir * 14, -34); ctx.lineTo(dir * 30, -56); ctx.lineTo(dir * 32, -26); ctx.fill();
    const look = Math.max(-1, Math.min(1, vx / 1500));
    for (const ex of [-14, 14]) {
      if (dead) {
        ctx.strokeStyle = '#2a1400'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(ex - 7, -12); ctx.lineTo(ex + 7, 2); ctx.moveTo(ex + 7, -12); ctx.lineTo(ex - 7, 2); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, -5, 10, 13, 0, 0, Math.PI * 2); ctx.fill();
        const shock = S.phase === 'fail' ? 0.5 : 1;
        ctx.fillStyle = '#2a1400'; ctx.beginPath(); ctx.arc(ex + look * 4, -3, 6 * shock, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.strokeStyle = '#7a3d00'; ctx.lineWidth = 4; ctx.beginPath();
    if (S.phase === 'fail') ctx.arc(0, 22, 7, 0, Math.PI * 2); else ctx.arc(0, 12, 10, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.restore();
  }
  function drawTwins(ctx) {
    const tw = S.twin;
    // tether through the mirror
    ctx.save(); ctx.strokeStyle = 'rgba(255,210,63,0.35)'; ctx.lineWidth = 4; ctx.setLineDash([10, 14]);
    ctx.beginPath(); ctx.moveTo(xOf('L', tw.d), TY); ctx.quadraticCurveTo(CX, TY + 70, xOf('R', tw.d), TY); ctx.stroke(); ctx.restore();
    for (let i = tw.hist.length - 1; i >= 1; i--) {
      ctx.globalAlpha = 0.12 * (1 - i / tw.hist.length);
      ctx.fillStyle = GOLD;
      for (const sd of ["L", "R"]) { if (S.crashed === sd) continue; ctx.beginPath(); ctx.arc(xOf(sd, tw.hist[i]), TY, TR, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    for (const sd of ['L', 'R']) {
      if (S.crashed === sd && S.phaseT > 0.05) continue; // shattered
      drawTwin(ctx, sd, tw.d, false);
    }
  }
  function drawFx(ctx) {
    for (const r of S.rings) {
      if (r.age < 0) continue;
      const k = r.age / r.life;
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.c; ctx.lineWidth = 14 * (1 - k) + 2;
      ctx.beginPath(); ctx.arc(r.x, r.y, 30 + r.r * Math.sqrt(k), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function drawHud(ctx) {
    drawText(ctx, `LEVEL ${S.lv}`, 270, 235, 58, '#fff');
    drawText(ctx, `${S.score}`, 810, 235, 64, GOLD);
    if (S.streak >= 2) drawText(ctx, `STREAK x${S.streak}`, 810, 300, 36, GEM);
    const ev = S.L.events, done = ev.filter((e) => e.passed).length;
    const k = S.phase === 'clear' || S.phase === 'done' ? 1 : done / ev.length;
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; rr(ctx, 150, 290, 240, 16, 8); ctx.fill();
    ctx.fillStyle = '#fff'; if (k > 0) { rr(ctx, 150, 290, Math.max(16, 240 * k), 16, 8); ctx.fill(); }
  }
  function drawFail(ctx) {
    const a = Math.min(1, (S.phaseT - 0.6) * 3);
    ctx.fillStyle = `rgba(6,3,14,${0.55 * a})`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a;
    drawText(ctx, 'SPLIT UP!', CX, 820, 130, '#fff');
    drawText(ctx, `LEVEL ${S.lv}  ·  ${S.score} PTS`, CX, 960, 58, GOLD);
    drawText(ctx, game.bot ? 'RETRYING...' : 'TAP TO RETRY', CX, 1080, 50, '#cfd6ff');
    ctx.globalAlpha = 1;
  }
  function drawDone(ctx) {
    const a = Math.min(1, S.phaseT * 2);
    ctx.fillStyle = `rgba(6,3,14,${0.5 * a})`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a;
    drawText(ctx, 'YOU BEAT', CX, 760, 110, '#fff');
    drawText(ctx, 'THE MIRROR!', CX, 890, 110, GOLD);
    drawText(ctx, `${S.score} PTS  ·  BEST STREAK ${S.best}`, CX, 1030, 50, '#fff');
    ctx.globalAlpha = 1;
  }

  // ---------- bot: good reflexes, a little late sometimes, sometimes greedy ----------
  function botStart() { S.bot = { idx: -1, lane: 1, pending: null, greedy: null, press: 0 }; }
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (!b) return;
    if (S.phase !== 'play' && S.phase !== 'intro') { c.visible = false; c.down = false; return; }
    c.visible = true; c.down = true;
    // next event not yet passed
    const ev = S.L.events;
    let ni = ev.findIndex((e) => !e.passed);
    if (ni >= 0 && ni !== b.idx) {
      b.idx = ni; const e = ev[ni];
      let lane = e.safe, delay = R.range(0.05, 0.12);
      const pErr = Math.min(0.03 + 0.022 * S.lv, 0.24);
      if (R() < pErr) {
        if (e.gem && e.gem.bait && R() < 0.7) { lane = e.gem.lane; b.greedy = e; }
        else delay += R.range(0.1, 0.3);
      }
      b.pending = { lane, t: delay };
    }
    if (b.pending) { b.pending.t -= dt; if (b.pending.t <= 0) { b.lane = b.pending.lane; b.pending = null; } }
    const tx = CX + LD(b.lane);
    c.x += (tx - c.x) * Math.min(1, dt * 30); c.y = 1640;
    game.pointer('move', c.x, c.y);
  }

  Juice.runGame(game);
})();
