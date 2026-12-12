// Gloamtoll (working title "Hollow Bell") — original prototype. A small knight carries a lantern through a
// foggy, ruined bell-tower graveyard. Monsters are only visible inside the lantern light; the oil drains and is
// refilled by the embers of slain hollows. Drag anywhere = move (virtual stick), auto-attack, tap = dodge-roll.
// Every 20 s a bell shrine wakes: ring it, pick 1 of 3 relics. The Bell-Golem comes at the end.
// All art is drawn procedurally with Canvas 2D; all sound is synthesized (sounds.js + _lib/sfx.js).
(function () {
  'use strict';
  const { W, H, makeRng, drawText, sfx: coreSfx, REC_MODE } = Juice;
  const TAU = Math.PI * 2, PI = Math.PI;
  const WW = 1500, WH = 2500;            // world size
  const TX = 750, TY = 1080;             // ruined tower centre
  const LS = 4, LW = W / LS, LH = H / LS; // low-res light/fog buffers
  let Z = 1.45, VW = W / Z, VH = H / Z;    // camera zoom, view size in world units
  function setZoom(z) { Z = z; VW = W / z; VH = H / z; }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; };

  const RELICS = [
    { id: 'burn', name: 'BURNING BLADE', desc: ['Swings set the', 'hollows ablaze'], col: '#ff7a3d' },
    { id: 'wide', name: 'WIDER LIGHT', desc: ['Lantern shines', '40% farther'], col: '#ffc76b' },
    { id: 'whirl', name: 'WHIRL EDGE', desc: ['Every 3rd swing', 'spins all around'], col: '#e9e2ff' },
    { id: 'ghost', name: 'GHOST DASH', desc: ['Rolls cut through', 'foes, recharge fast'], col: '#8fd8ff' },
    { id: 'flask', name: 'DEEP FLASK', desc: ['Oil drains 35%', 'slower, +50 oil'], col: '#ffb347' },
    { id: 'heart', name: "SAINT'S HEART", desc: ['+2 hearts and', 'a full heal'], col: '#ff8f9a' },
  ];
  const CARD_W = 300, CARD_H = 500, CARD_Y = 760, CARD_X = [40, 390, 740];
  const COLS = ['#ffb24d', '#ff6a2a', '#fff1d0', '#8fe6ff', '#a9bbd6', '#ff4d5e', '#6fe8cf', '#e0a25a'];
  const C_AMBER = 0, C_EMBER = 1, C_WHITE = 2, C_CYAN = 3, C_GREY = 4, C_RED = 5, C_TEAL = 6, C_BRONZE = 7;

  let R, S, A = null, OBS = [];

  // ===================================================================================== assets
  function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
  function glowSprite(hex, size) {
    const c = cv(size, size), x = c.getContext('2d'), h = size / 2;
    const g = x.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.15, rgba(hex, 1)); g.addColorStop(0.4, rgba(hex, 0.38)); g.addColorStop(1, rgba(hex, 0));
    x.fillStyle = g; x.fillRect(0, 0, size, size); return c;
  }
  function softSprite(hex, size) {
    const c = cv(size, size), x = c.getContext('2d'), h = size / 2;
    const g = x.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, rgba(hex, 0.8)); g.addColorStop(0.5, rgba(hex, 0.35)); g.addColorStop(1, rgba(hex, 0));
    x.fillStyle = g; x.fillRect(0, 0, size, size); return c;
  }
  // tileable value noise, alpha channel = fog density
  function fogTex(size, seed, cell, rgb) {
    const r = makeRng(seed), c = cv(size, size), x = c.getContext('2d'), id = x.createImageData(size, size), d = id.data;
    const octs = [[cell, 0.6], [cell / 2, 0.28], [cell / 4, 0.12]];
    const grids = octs.map(([cs]) => { const n = size / cs, g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = r(); return { n, g, cs }; });
    for (let y = 0; y < size; y++) for (let xx = 0; xx < size; xx++) {
      let v = 0;
      grids.forEach(({ n, g, cs }, k) => {
        const fx = xx / cs, fy = y / cs, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const a = g[(y0 % n) * n + (x0 % n)], b = g[(y0 % n) * n + ((x0 + 1) % n)], c2 = g[((y0 + 1) % n) * n + (x0 % n)], d2 = g[((y0 + 1) % n) * n + ((x0 + 1) % n)];
        v += lerp(lerp(a, b, sx), lerp(c2, d2, sx), sy) * octs[k][1];
      });
      const i = (y * size + xx) * 4, a = smooth(0.42, 0.9, v);
      d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = a * 255;
    }
    x.putImageData(id, 0, 0); return c;
  }

  function buildObstacles() {
    const r = makeRng(91), list = [];
    const pathX = (y) => 750 + 70 * Math.sin(y * 0.0042 + 0.6);
    // tower wall ring segments (gaps at bottom, left-top, right)
    const gaps = [PI / 2, PI * 1.12, PI * 1.85];
    for (let a = 0; a < TAU; a += 0.17) {
      if (gaps.some((g) => Math.abs(angDiff(a, g)) < 0.36)) continue;
      list.push({ x: TX + Math.cos(a) * 300, y: TY + Math.sin(a) * 300, r: 30, k: 'wall', a });
    }
    list.push({ x: TX + 40, y: TY - 30, r: 82, k: 'bell' });
    // gravestones in loose rows
    for (let gy = 140; gy < WH - 120; gy += 175) {
      for (let gx = 110; gx < WW - 90; gx += 165) {
        const x = gx + r.range(-40, 40), y = gy + r.range(-35, 35);
        if (Math.hypot(x - TX, y - TY) < 430) continue;
        if (Math.abs(x - pathX(y)) < 120 && y > TY) continue;
        if (Math.hypot(x - 750, y - 1760) < 260) continue;
        if (r() < 0.38) continue;
        list.push({ x, y, r: 24, k: 'grave', v: r.int(0, 3), tilt: r.range(-0.25, 0.25) });
      }
    }
    // dead trees
    for (const [x, y] of [[180, 300], [1300, 520], [240, 1250], [1320, 1500], [200, 2100], [1280, 2250], [620, 260]]) list.push({ x, y, r: 34, k: 'tree', v: r.int(0, 99) });
    return list;
  }

  function makeGround() {
    const c = cv(WW, WH), x = c.getContext('2d'), r = makeRng(5);
    const pathX = (y) => 750 + 70 * Math.sin(y * 0.0042 + 0.6);
    x.fillStyle = '#1b2029'; x.fillRect(0, 0, WW, WH);
    const blot = ['#252c36', '#141920', '#22302b', '#2a2f37', '#1a2420'];
    for (let i = 0; i < 5200; i++) {
      x.fillStyle = r.pick(blot); x.globalAlpha = r.range(0.05, 0.2);
      x.beginPath(); x.ellipse(r() * WW, r() * WH, r.range(10, 70), r.range(8, 40), r() * PI, 0, TAU); x.fill();
    }
    x.globalAlpha = 1;
    // flagstone path
    for (let y = WH + 20; y > TY + 180; y -= 34) {
      const px = pathX(y);
      for (let k = -2; k <= 2; k++) {
        if (r() < 0.18) continue;
        const sx = px + k * 38 + r.range(-6, 6), sy = y + r.range(-5, 5), w = r.range(28, 38), h = r.range(22, 30);
        x.fillStyle = r() < 0.5 ? '#343a43' : '#2c3139'; x.strokeStyle = '#11151b'; x.lineWidth = 3;
        x.beginPath(); x.roundRect(sx - w / 2, sy - h / 2, w, h, 5); x.fill(); x.stroke();
      }
    }
    // tower floor: radial tiles
    for (let ring = 0; ring < 7; ring++) {
      const r0 = 30 + ring * 38, n = 8 + ring * 6;
      for (let k = 0; k < n; k++) {
        if (r() < 0.12) continue;
        const a0 = (k / n) * TAU + ring * 0.2, a1 = a0 + TAU / n - 0.03;
        x.fillStyle = r() < 0.5 ? '#2f343c' : '#383d45';
        x.beginPath(); x.arc(TX, TY, r0 + 34, a0, a1); x.arc(TX, TY, r0, a1, a0, true); x.closePath(); x.fill();
      }
    }
    // debris
    for (let i = 0; i < 400; i++) {
      const a = r() * TAU, d = r.range(60, 420);
      x.fillStyle = r() < 0.5 ? '#3a3f47' : '#2a2e35';
      x.beginPath(); x.ellipse(TX + Math.cos(a) * d, TY + Math.sin(a) * d, r.range(3, 12), r.range(3, 9), r() * PI, 0, TAU); x.fill();
    }
    // grass tufts + dead leaves
    for (let i = 0; i < 2600; i++) {
      const gx = r() * WW, gy = r() * WH;
      if (Math.hypot(gx - TX, gy - TY) < 280) continue;
      if (r() < 0.6) {
        x.strokeStyle = r() < 0.5 ? '#3c4a3a' : '#2c3a31'; x.lineWidth = 2;
        for (let k = 0; k < 4; k++) { x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + r.range(-9, 9), gy - r.range(6, 16)); x.stroke(); }
      } else {
        x.fillStyle = r() < 0.5 ? '#4a3a2a' : '#3a2e24';
        x.beginPath(); x.ellipse(gx, gy, r.range(3, 7), r.range(2, 4), r() * PI, 0, TAU); x.fill();
      }
    }
    // obstacles
    for (const o of OBS) {
      x.save(); x.translate(o.x, o.y);
      if (o.k === 'wall') {
        x.rotate(o.a + PI / 2);
        x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(-26, -10, 56, 40);
        const g = x.createLinearGradient(0, -24, 0, 24); g.addColorStop(0, '#59606b'); g.addColorStop(1, '#2a2f37');
        x.fillStyle = g; x.beginPath(); x.roundRect(-30, -22, 60, 40, 6); x.fill();
        x.strokeStyle = '#1a1e24'; x.lineWidth = 3; x.beginPath(); x.moveTo(-30, -2); x.lineTo(30, -2); x.moveTo(0, -22); x.lineTo(0, -2); x.moveTo(-15, -2); x.lineTo(-15, 18); x.moveTo(15, -2); x.lineTo(15, 18); x.stroke();
        x.fillStyle = 'rgba(70,110,80,0.35)'; x.beginPath(); x.ellipse(r.range(-15, 15), -14, 14, 6, 0, 0, TAU); x.fill();
      } else if (o.k === 'bell') {
        // the great fallen bell, lying on its side
        x.rotate(-0.5);
        x.fillStyle = 'rgba(0,0,0,0.5)'; x.beginPath(); x.ellipse(10, 18, 110, 70, 0, 0, TAU); x.fill();
        const g = x.createLinearGradient(-100, -60, 80, 70); g.addColorStop(0, '#9a7a46'); g.addColorStop(0.5, '#5b4324'); g.addColorStop(1, '#2a1e10');
        x.fillStyle = g; x.beginPath(); x.moveTo(-80, -34); x.quadraticCurveTo(-30, -48, 40, -74); x.lineTo(60, 74); x.quadraticCurveTo(-30, 48, -80, 34); x.closePath(); x.fill();
        x.fillStyle = '#120c07'; x.beginPath(); x.ellipse(50, 0, 22, 76, 0, 0, TAU); x.fill();
        x.strokeStyle = '#b8955a'; x.lineWidth = 4; x.beginPath(); x.ellipse(50, 0, 22, 76, 0, -PI / 2, PI / 2); x.stroke();
        x.fillStyle = 'rgba(80,160,140,0.35)'; for (let i = 0; i < 9; i++) { x.beginPath(); x.ellipse(r.range(-60, 30), r.range(-40, 40), r.range(6, 16), r.range(4, 10), r() * PI, 0, TAU); x.fill(); }
        x.strokeStyle = '#1a120a'; x.lineWidth = 3; x.beginPath(); x.moveTo(-40, -30); x.lineTo(-10, -8); x.lineTo(-24, 20); x.stroke();
      } else if (o.k === 'grave') {
        x.rotate(o.tilt);
        x.fillStyle = 'rgba(0,0,0,0.5)'; x.beginPath(); x.ellipse(6, 26, 30, 12, 0, 0, TAU); x.fill();
        const g = x.createLinearGradient(-22, -36, 22, 30); g.addColorStop(0, '#6b727d'); g.addColorStop(1, '#2b3038');
        x.fillStyle = g;
        if (o.v === 0) { x.beginPath(); x.moveTo(-20, 26); x.lineTo(-20, -14); x.arc(0, -14, 20, PI, 0); x.lineTo(20, 26); x.closePath(); x.fill(); }
        else if (o.v === 1) { x.fillRect(-6, -34, 12, 60); x.fillRect(-20, -22, 40, 11); }
        else if (o.v === 2) { x.beginPath(); x.roundRect(-22, -26, 44, 52, 4); x.fill(); }
        else { x.beginPath(); x.moveTo(-20, 26); x.lineTo(-18, -8); x.lineTo(-4, -20); x.lineTo(6, -6); x.lineTo(18, -16); x.lineTo(20, 26); x.closePath(); x.fill(); }
        x.strokeStyle = 'rgba(20,24,30,0.9)'; x.lineWidth = 3;
        if (o.v !== 1) { x.beginPath(); x.moveTo(0, -12); x.lineTo(0, 8); x.moveTo(-7, -4); x.lineTo(7, -4); x.stroke(); }
        x.fillStyle = 'rgba(80,120,90,0.4)'; x.beginPath(); x.ellipse(r.range(-10, 10), 18, 14, 6, 0, 0, TAU); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.07)'; x.fillRect(-18, -10, 5, 30);
      } else if (o.k === 'tree') {
        const tr = makeRng(o.v + 3);
        x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.ellipse(8, 10, 46, 22, 0, 0, TAU); x.fill();
        x.lineCap = 'round';
        const branch = (bx, by, a, len, w, d) => {
          const ex = bx + Math.cos(a) * len, ey = by + Math.sin(a) * len;
          x.strokeStyle = d < 2 ? '#2a221c' : '#3a3029'; x.lineWidth = w; x.beginPath(); x.moveTo(bx, by); x.lineTo(ex, ey); x.stroke();
          if (d < 4) for (let k = 0; k < 2; k++) branch(ex, ey, a + tr.range(-0.8, 0.8), len * 0.68, w * 0.62, d + 1);
        };
        for (let k = 0; k < 5; k++) branch(0, 0, (k / 5) * TAU + tr.range(-0.3, 0.3), 60, 12, 0);
        x.fillStyle = '#2e2620'; x.beginPath(); x.arc(0, 0, 24, 0, TAU); x.fill();
        x.strokeStyle = '#1a1410'; x.lineWidth = 3; x.beginPath(); x.arc(0, 0, 14, 0, 5); x.stroke();
      }
      x.restore();
    }
    return c;
  }
  function makeVignette() {
    const c = cv(W, H), x = c.getContext('2d');
    const g = x.createRadialGradient(W / 2, H * 0.5, H * 0.22, W / 2, H * 0.5, H * 0.66);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,4,0.75)');
    x.fillStyle = g; x.fillRect(0, 0, W, H); return c;
  }
  function buildAssets() {
    OBS = buildObstacles();
    const glow = COLS.map((h) => glowSprite(h, 64));
    const soft = COLS.map((h) => softSprite(h, 64));
    const light = cv(LW, LH), fog = cv(LW, LH);
    return {
      glow, soft, ground: makeGround(), vig: makeVignette(), light, lx: light.getContext('2d'), fog, fx: fog.getContext('2d'),
      fog1: fogTex(256, 21, 64, [150, 168, 196]), fog2: fogTex(256, 37, 128, [120, 138, 170]), smoke: softSprite('#0c0f14', 64),
    };
  }

  // ===================================================================================== sound
  let AC = null, ACout = null, droneG = null; const bufs = new Map(), lastP = new Map();
  function liveAudio() {
    if (AC || REC_MODE || !window.HBSND || !(window.AudioContext || window.webkitAudioContext)) return;
    AC = new (window.AudioContext || window.webkitAudioContext)();
    ACout = AC.createGain(); ACout.gain.value = 0.8; ACout.connect(AC.destination);
    const d = HBSND.drone(AC.sampleRate, 14), b = AC.createBuffer(1, d.length, AC.sampleRate); b.copyToChannel(d, 0);
    const s = AC.createBufferSource(); s.buffer = b; s.loop = true; droneG = AC.createGain(); droneG.gain.value = 0.3;
    s.connect(droneG).connect(ACout); s.start();
  }
  function snd(name, v = 0, vol = 1) {
    if (REC_MODE || !name.startsWith('hb_')) { coreSfx(name, v, vol); return; }
    if (!AC) return;
    if (name === 'hb_int') { droneG.gain.setTargetAtTime(0.22 + 0.25 * v / 100, AC.currentTime, 0.5); return; }
    const key = name + '|' + v, now = AC.currentTime;
    if ((lastP.get(name) || 0) > now - 0.04) return; lastP.set(name, now);
    let b = bufs.get(key);
    if (!b) { const d = HBSND.synth(name, AC.sampleRate, v); if (!d) return; b = AC.createBuffer(1, d.length, AC.sampleRate); b.copyToChannel(d, 0); bufs.set(key, b); }
    const src = AC.createBufferSource(); src.buffer = b; const g = AC.createGain(); g.gain.value = vol * 0.8;
    src.connect(g).connect(ACout); src.start();
  }

  // ===================================================================================== particles
  const MAXP = 1400;
  const PX = new Float32Array(MAXP), PY = new Float32Array(MAXP), PVX = new Float32Array(MAXP), PVY = new Float32Array(MAXP);
  const PL = new Float32Array(MAXP), PM = new Float32Array(MAXP), PS = new Float32Array(MAXP), PD = new Float32Array(MAXP), PG = new Float32Array(MAXP);
  const PC = new Uint8Array(MAXP), PK = new Uint8Array(MAXP); // kind: 0 glow, 1 smoke, 2 spark, 3 oil mote, 4 ghost
  let NP = 0;
  function addP(x, y, vx, vy, life, size, col, kind = 0, drag = 0.92, g = 0) {
    if (NP >= MAXP) return;
    const i = NP++; PX[i] = x; PY[i] = y; PVX[i] = vx; PVY[i] = vy; PL[i] = life; PM[i] = life; PS[i] = size; PC[i] = col; PK[i] = kind; PD[i] = drag; PG[i] = g;
  }
  function burst(x, y, n, spd, life, size, col, kind = 0, drag = 0.9, g = 0) {
    for (let i = 0; i < n; i++) { const a = R() * TAU, s = R.range(spd * 0.25, spd); addP(x, y, Math.cos(a) * s, Math.sin(a) * s, R.range(life * 0.5, life), R.range(size * 0.5, size), col, kind, drag, g); }
  }
  function updParts(dt) {
    const lx = S.lantern.x, ly = S.lantern.y;
    for (let i = NP - 1; i >= 0; i--) {
      PL[i] -= dt;
      if (PK[i] === 3) {
        // oil mote: homes on the lantern
        const dx = lx - PX[i], dy = ly - PY[i], d = Math.hypot(dx, dy) || 1, age = PM[i] - PL[i];
        const pull = Math.min(1, age * 1.8) * 2600;
        PVX[i] += (dx / d) * pull * dt; PVY[i] += (dy / d) * pull * dt;
        const dr = Math.pow(0.04, dt); PVX[i] *= dr; PVY[i] *= dr;
        if (d < 26 && age > 0.15) { S.oil = Math.min(100, S.oil + PS[i]); S.oilPulse = 1; PL[i] = -1; if (S.glugCd <= 0) { S.glugCd = 0.12; snd('hb_glug', R.int(0, 5), 0.35); } }
      } else {
        const dr = Math.pow(PD[i], dt * 60); PVX[i] *= dr; PVY[i] = PVY[i] * dr + PG[i] * dt;
      }
      PX[i] += PVX[i] * dt; PY[i] += PVY[i] * dt;
      if (PL[i] <= 0) { NP--; if (i !== NP) { PX[i] = PX[NP]; PY[i] = PY[NP]; PVX[i] = PVX[NP]; PVY[i] = PVY[NP]; PL[i] = PL[NP]; PM[i] = PM[NP]; PS[i] = PS[NP]; PC[i] = PC[NP]; PK[i] = PK[NP]; PD[i] = PD[NP]; PG[i] = PG[NP]; } }
    }
  }

  // ===================================================================================== game
  function mkEnemy(type, x, y) {
    return { type, x, y, vx: 0, vy: 0, hp: type ? 4 : 2, max: type ? 4 : 2, r: type ? 30 : 26, state: 'chase', st: 0, cd: R.range(0.4, 1.4),
      lx: 0, ly: 0, flash: 0, dying: 0, burn: 0, anim: R() * 10, dir: 0, lungeF: -999, hitCd: 0, wob: R() * TAU, ghostHit: -1 };
  }
  const game = {
    music: null, moments: [],
    init(seed) {
      if (!A) A = buildAssets();
      R = makeRng(seed); game.moments = []; NP = 0;
      S = {
        seed, f: 0, t: 0, phase: 'play', hitstop: 0, shake: 0, flash: 0, flashCol: '#fff', hurtV: 0,
        p: { x: 750, y: 1780, vx: 0, vy: 0, face: -PI / 2, hp: 5, maxHp: 5, inv: 0, roll: 0, rollCd: 0, rdx: 0, rdy: -1, rollId: 0,
          swingCd: 0.3, swingT: -1, swingDir: 0, swingArc: 2.4, swingSide: 1, swingHit: false, swingN: 0, swingWhirl: false, swingR: 140, step: 0 },
        lantern: { x: 750, y: 1760 }, oil: 100, oilPulse: 0, lightR: 330, glugCd: 0, heartCd: 0,
        relic: {}, owned: [], E: [], boss: null, slashes: [], rings: [], spawnAcc: 0, shrine: null, shrinesDone: 0, nextShrine: 19.5,
        bossAt: 1e9, cards: { offers: [], cardT: 0, picked: -1, pickT: 0 }, banner: '', bannerSub: '', bannerT: 0, bannerCol: '#fff',
        overT: 0, win: false, mv: { x: 0, y: 0 }, dodgeReq: null, keys: {},
        stick: { on: false, ox: 0, oy: 0, cx: 0, cy: 0, downF: 0, moved: false, bot: false },
        cam: { x: 0, y: 0 }, intT: 0, kills: 0, thick: 0, thickSaid: false, dmgFrom: { w: 0, wl: 0, h: 0, b: 0 }, lowOilMoment: false, finishT: 0, introWraith: false,
        bot: { swayT: 0, side: 1, dodgeCd: 0, wander: 0 },
      };
      S.hook = seed >= 1000; // Reel hook variant: the knight waits, the first wraith comes out of the fog
      S.zoom = S.hook ? 1.9 : 1.45; setZoom(S.zoom);
      camSnap();
      if (!S.hook) setBanner('KEEP THE LANTERN LIT', '', '#ffd49a', 2.2);
    },
    pointer(type, x, y) {
      liveAudio();
      if (S.phase === 'cards') {
        if (type !== 'down' || S.cards.picked >= 0 || S.cards.cardT < 0.5) return;
        for (let i = 0; i < S.cards.offers.length; i++) if (x > CARD_X[i] && x < CARD_X[i] + CARD_W && y > CARD_Y && y < CARD_Y + CARD_H) { pickCard(i); return; }
        return;
      }
      if (S.phase === 'over') { if (type === 'down' && S.overT > 1.2) game.init(S.seed + 1); return; }
      const st = S.stick;
      if (type === 'down') { st.on = true; st.bot = false; st.ox = st.cx = x; st.oy = st.cy = y; st.downF = S.f; st.moved = false; }
      else if (type === 'move' && st.on) { st.cx = x; st.cy = y; if (Math.hypot(x - st.ox, y - st.oy) > 26) st.moved = true; }
      else if (type === 'up' && st.on) {
        st.on = false;
        if (!st.moved && S.f - st.downF < 16) requestDodge();
        S.mv.x = S.mv.y = 0;
      }
    },
    key(k) {
      liveAudio();
      if (S.phase === 'cards' && k >= '1' && k <= '3') pickCard(+k - 1);
      if (k === ' ' && S.phase === 'play') requestDodge();
      if (S.phase === 'over' && (k === ' ' || k === 'Enter') && S.overT > 1.2) game.init(S.seed + 1);
    },
    state() {
      return { t: +S.t.toFixed(1), phase: S.phase, hp: S.p.hp, oil: Math.round(S.oil), light: Math.round(S.lightR), kills: S.kills, enemies: S.E.length,
        boss: S.boss ? Math.round(S.boss.hp) : -1, relics: S.owned.join(' '), win: S.win, rolls: S.p.rollId, dmg: JSON.stringify(S.dmgFrom) };
    },
    update(dt) {
      S.f++;
      S.shake *= Math.pow(0.003, dt); if (S.shake < 0.2) S.shake = 0;
      S.flash = Math.max(0, S.flash - dt * 3); S.hurtV = Math.max(0, S.hurtV - dt * 1.6);
      S.bannerT = Math.max(0, S.bannerT - dt); S.oilPulse = Math.max(0, S.oilPulse - dt * 3);
      if (game.bot) bot(dt); else humanMove();
      if (S.phase === 'cards') {
        S.cards.cardT += dt;
        if (S.cards.picked >= 0) { S.cards.pickT += dt; if (S.cards.pickT > 0.5) finishPick(); }
        return;
      }
      if (S.phase === 'over') {
        S.overT += dt; updParts(dt); updFx(dt);
        for (const e of S.E) if (e.dying) e.dying += dt / 0.6;
        if (S.boss && S.boss.dying) updBoss(dt);
        if (game.bot && S.overT > (S.win ? 8 : 3.5)) game.init(S.seed + 1);
        return;
      }
      if (S.hitstop > 0) { S.hitstop -= dt; return; }
      S.t += dt;
      S.glugCd -= dt;
      updPlayer(dt);
      updOil(dt);
      director(dt);
      updEnemies(dt);
      updBoss(dt);
      updShrine(dt);
      updParts(dt);
      updFx(dt);
      updCam(dt);
      S.intT -= dt;
      if (S.intT <= 0) { S.intT = 0.5; snd('hb_int', Math.round(intensity() * 100), 0); }
    },
    render(ctx) { render(ctx); },
  };
  function intensity() {
    if (S.phase === 'over') return S.win ? 0.15 : 0.1;
    if (S.boss && !S.boss.dying) return 1;
    let n = 0; for (const e of S.E) if (!e.dying && dist(e, S.p) < 600) n++;
    return clamp(0.2 + S.t / 70 + n * 0.05 + (S.oil < 25 ? 0.2 : 0), 0, 0.85);
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function setBanner(t, sub, col, dur) { S.banner = t; S.bannerSub = sub; S.bannerCol = col; S.bannerT = dur; }
  function moment(kind, extra) { game.moments.push(Object.assign({ frame: S.f, kind, t: +S.t.toFixed(2) }, extra || {})); }
  function camSnap() { S.cam.x = clamp(S.p.x - VW / 2, 0, WW - VW); S.cam.y = clamp(S.p.y - VH * 0.56, 0, WH - VH); }
  function updCam(dt) {
    S.zoom = lerp(S.zoom, S.hook && S.t < 2.7 ? 1.9 : 1.45, 1 - Math.exp(-dt * 2.5)); setZoom(S.zoom);
    let tx = S.p.x - VW / 2, ty = S.p.y - VH * 0.56;
    if (S.boss && !S.boss.dying && S.boss.revealed) { tx = lerp(tx, S.boss.x - VW / 2, 0.3); ty = lerp(ty, S.boss.y - VH * 0.56, 0.3); }
    const k = 1 - Math.exp(-dt * 6);
    S.cam.x = lerp(S.cam.x, clamp(tx, 0, WW - VW), k); S.cam.y = lerp(S.cam.y, clamp(ty, 0, WH - VH), k);
  }
  function humanMove() {
    const st = S.stick; let mx = 0, my = 0;
    if (st.on) {
      const dx = st.cx - st.ox, dy = st.cy - st.oy, d = Math.hypot(dx, dy);
      if (d > 12) { const m = Math.min(1, d / 110); mx = (dx / d) * m; my = (dy / d) * m; }
      if (d > 140) { st.ox = st.cx - (dx / d) * 140; st.oy = st.cy - (dy / d) * 140; }
    }
    const K = S.keys;
    const kx = (K.ArrowRight || K.d || K.D ? 1 : 0) - (K.ArrowLeft || K.a || K.A ? 1 : 0), ky = (K.ArrowDown || K.s || K.S ? 1 : 0) - (K.ArrowUp || K.w || K.W ? 1 : 0);
    if (kx || ky) { const d = Math.hypot(kx, ky); mx = kx / d; my = ky / d; }
    S.mv.x = mx; S.mv.y = my;
  }
  function requestDodge(dx, dy) {
    const p = S.p;
    if (dx === undefined) { const m = Math.hypot(S.mv.x, S.mv.y); if (m > 0.1) { dx = S.mv.x / m; dy = S.mv.y / m; } else { dx = Math.cos(p.face); dy = Math.sin(p.face); } }
    S.dodgeReq = { x: dx, y: dy };
  }

  // ------------------------------------------------------------------ player
  function collide(o, r) {
    for (const b of OBS) {
      const dx = o.x - b.x, dy = o.y - b.y, d = Math.hypot(dx, dy), min = r + b.r;
      if (d < min && d > 0.01) { o.x = b.x + (dx / d) * min; o.y = b.y + (dy / d) * min; }
    }
    o.x = clamp(o.x, 40, WW - 40); o.y = clamp(o.y, 60, WH - 40);
  }
  function updPlayer(dt) {
    const p = S.p;
    p.inv -= dt; p.rollCd -= dt; p.swingCd -= dt;
    if (S.dodgeReq && p.roll <= 0 && p.rollCd <= 0) {
      p.roll = 0.32; p.rollCd = S.relic.ghost ? 0.5 : 0.95; p.rdx = S.dodgeReq.x; p.rdy = S.dodgeReq.y; p.rollId++;
      p.face = Math.atan2(p.rdy, p.rdx); snd('hb_roll', 0, 0.7);
      burst(p.x, p.y + 12, 8, 160, 0.5, 18, C_GREY, 1, 0.9, -20);
    }
    S.dodgeReq = null;
    if (p.roll > 0) {
      p.roll -= dt;
      const sp = 860 * (0.45 + 0.55 * (p.roll / 0.32));
      p.vx = p.rdx * sp; p.vy = p.rdy * sp;
      if (S.relic.ghost) {
        if (S.f % 2 === 0) addP(p.x, p.y, 0, 0, 0.35, p.face, C_CYAN, 4, 1);
        for (const e of S.E) if (!e.dying && e.ghostHit !== p.rollId && dist(e, p) < e.r + 34) { e.ghostHit = p.rollId; hitEnemy(e, 2, Math.atan2(e.y - p.y, e.x - p.x), true); }
        if (S.boss && !S.boss.dying && S.boss.ghostHit !== p.rollId && dist(S.boss, p) < S.boss.r + 30) { S.boss.ghostHit = p.rollId; hitBoss(2); }
      }
    } else {
      const sp = 340 * (p.swingT >= 0 ? 0.55 : 1);
      const k = 1 - Math.exp(-dt * 14);
      p.vx = lerp(p.vx, S.mv.x * sp, k); p.vy = lerp(p.vy, S.mv.y * sp, k);
    }
    p.x += p.vx * dt; p.y += p.vy * dt;
    collide(p, 22);
    const spd = Math.hypot(p.vx, p.vy); p.step += spd * dt * 0.05;
    // auto attack
    if (p.swingT >= 0) {
      p.swingT += dt;
      if (!p.swingHit && p.swingT >= 0.06) { p.swingHit = true; resolveSwing(); }
      if (p.swingT > 0.2) p.swingT = -1;
    } else if (p.roll <= 0) {
      const tgt = pickTarget();
      const counter = tgt && tgt.state === 'lunge' && p.swingCd < 0.22;
      if (tgt && (p.swingCd <= 0 || counter)) startSwing(tgt);
      else if (spd > 30) p.face = lerpAng(p.face, Math.atan2(p.vy, p.vx), 1 - Math.exp(-dt * 12));
      if (tgt && p.swingCd > 0) p.face = lerpAng(p.face, Math.atan2(tgt.y - p.y, tgt.x - p.x), 1 - Math.exp(-dt * 14));
    }
    // lantern position (held to the left, lagging slightly)
    const la = p.face - 1.1, lx = p.x + Math.cos(la) * 30, ly = p.y + Math.sin(la) * 30;
    const k2 = 1 - Math.exp(-dt * 16); S.lantern.x = lerp(S.lantern.x, lx, k2); S.lantern.y = lerp(S.lantern.y, ly, k2);
  }
  function lerpAng(a, b, t) { return a + angDiff(b, a) * t; }
  function reach() { return 132; }
  function visibleR() { return S.lightR * 0.98; }
  function pickTarget() {
    const p = S.p; let best = null, bs = 1e9;
    for (const e of S.E) {
      if (e.dying) continue;
      const d = dist(e, p); if (d > reach() + e.r + 10 || d > visibleR()) continue;
      const s = d - (e.state === 'lunge' || e.state === 'wind' ? 120 : 0);
      if (s < bs) { bs = s; best = e; }
    }
    const b = S.boss;
    if (b && !b.dying && b.state !== 'rise') { const d = dist(b, p); if (d < reach() + b.r - 10 && d - 40 < bs) best = b; }
    return best;
  }
  function startSwing(tgt) {
    const p = S.p;
    p.swingN++;
    p.swingWhirl = !!S.relic.whirl && p.swingN % 3 === 0;
    p.swingDir = Math.atan2(tgt.y - p.y, tgt.x - p.x); p.face = p.swingDir;
    p.swingArc = p.swingWhirl ? TAU : 2.5; p.swingR = p.swingWhirl ? 158 : 140;
    p.swingSide = -p.swingSide; p.swingT = 0; p.swingHit = false; p.swingCd = 0.44;
    snd('hb_swing', p.swingN % 4, p.swingWhirl ? 0.95 : 0.75);
    S.slashes.push({ x: p.x, y: p.y, a: p.swingDir, arc: p.swingArc, r: p.swingR, side: p.swingSide, t: 0, max: 0.22, burn: !!S.relic.burn });
  }
  function resolveSwing() {
    const p = S.p, dmg = S.relic.burn ? 3 : 2; let hits = 0, kills = 0;
    for (const e of S.E) {
      if (e.dying) continue;
      const d = dist(e, p); if (d > p.swingR + e.r) continue;
      const a = Math.atan2(e.y - p.y, e.x - p.x);
      if (p.swingArc < TAU && Math.abs(angDiff(a, p.swingDir)) > p.swingArc / 2 + 0.25) continue;
      hits++; if (hitEnemy(e, dmg, a, false)) kills++;
    }
    const b = S.boss;
    if (b && !b.dying && b.state !== 'rise') {
      const d = dist(b, p), a = Math.atan2(b.y - p.y, b.x - p.x);
      if (d < p.swingR + b.r && (p.swingArc >= TAU || Math.abs(angDiff(a, p.swingDir)) < p.swingArc / 2 + 0.3)) { hits++; hitBoss(dmg); }
    }
    if (hits) {
      S.hitstop = Math.max(S.hitstop, S.counterKill ? 0.11 : kills ? 0.085 : 0.065);
      S.shake += S.counterKill ? 20 : kills ? 13 : 8;
      if (S.counterKill) { S.flash = Math.max(S.flash, 0.45); S.flashCol = '#fff1d0'; }
    }
    S.counterKill = false;
  }
  function hitEnemy(e, dmg, a, quiet) {
    e.hp -= dmg; e.flash = 1;
    const kb = e.type ? 430 : 720;
    e.vx = Math.cos(a) * kb; e.vy = Math.sin(a) * kb;
    if (e.state === 'lunge' || e.state === 'wind') { e.state = 'recover'; e.st = 0.5; }
    else if (e.state !== 'recover') { e.state = 'recover'; e.st = 0.28; }
    if (S.relic.burn) e.burn = 2.2;
    const hx = e.x - Math.cos(a) * e.r * 0.6, hy = e.y - Math.sin(a) * e.r * 0.6;
    for (let i = 0; i < 12; i++) { const sa = a + R.range(-0.9, 0.9), s = R.range(400, 1100); addP(hx, hy, Math.cos(sa) * s, Math.sin(sa) * s, R.range(0.12, 0.3), R.range(2, 4), i % 3 ? C_WHITE : C_AMBER, 2, 0.86); }
    burst(hx, hy, 5, 200, 0.35, 26, C_AMBER, 0, 0.85);
    if (S.relic.burn) burst(hx, hy, 8, 260, 0.5, 16, C_EMBER, 0, 0.88, -200);
    snd('hb_thud', e.hp <= 0 ? 1 : 0, quiet ? 0.5 : 0.85);
    if (e.hp <= 0) { kill(e); return true; }
    return false;
  }
  function kill(e) {
    e.dying = 0.001; S.kills++;
    const p = S.p, lungeKill = S.f - e.lungeF < 40;
    if (lungeKill) { S.counterKill = true; moment('lungekill', { score: 5, d: Math.round(dist(e, p)) }); }
    const n = e.type ? 6 : 5, per = (e.type ? 10 : 7) / n;
    for (let i = 0; i < n; i++) { const a = R() * TAU, s = R.range(120, 300); addP(e.x, e.y, Math.cos(a) * s, Math.sin(a) * s - 120, 2.5, per, C_AMBER, 3); }
    for (let i = 0; i < 30; i++) addP(e.x + R.range(-e.r, e.r), e.y + R.range(-e.r, e.r), R.range(-60, 60), R.range(-260, -60), R.range(0.6, 1.4), R.range(2, 5), i % 3 ? C_EMBER : C_AMBER, 2, 0.95, -60);
    burst(e.x, e.y, 6, 120, 0.9, 40, C_GREY, 1, 0.92, -40);
    snd('hb_ember', R.int(0, 3), 0.7); snd('hb_hiss', 3, 0.45);
    S.rings.push({ x: e.x, y: e.y, r0: 10, r1: 90, t: 0, max: 0.3, col: '#ffb24d', w: 6 });
  }
  function hurtPlayer(src, dmg = 1) {
    const p = S.p;
    if (p.inv > 0 || p.roll > 0 || S.phase !== 'play') return;
    p.hp -= dmg; p.inv = 1.2; S.dmgFrom[src === S.boss ? 'b' : src.type ? 'h' : src.state === 'lunge' ? 'wl' : 'w']++; S.hurtV = 1; S.shake += 18; S.hitstop = Math.max(S.hitstop, 0.07);
    const a = Math.atan2(p.y - src.y, p.x - src.x); p.vx = Math.cos(a) * 520; p.vy = Math.sin(a) * 520;
    snd('hb_hurt', 0, 0.9);
    burst(p.x, p.y, 14, 500, 0.3, 3, C_RED, 2, 0.86);
    if (p.hp <= 0) { p.hp = 0; S.phase = 'over'; S.win = false; S.overT = 0; snd('lose', 0, 0.8); snd('hb_toll', 2, 0.8); moment('death'); }
  }

  // ------------------------------------------------------------------ oil & light
  function updOil(dt) {
    const thickT = S.t > 29 && S.t < 38.5 && !S.boss;
    S.thick = lerp(S.thick, thickT ? 1 : 0, 1 - Math.exp(-dt * 1.5));
    if (thickT && !S.thickSaid) { S.thickSaid = true; setBanner('THE GLOAM THICKENS', 'your oil burns faster', '#a9bbd6', 2.4); snd('hb_toll', 2, 0.5); moment('thick'); }
    const drain = (4.2 + (S.t > 29 ? 1.2 : 0) + S.thick * 9.5) * (S.relic.flask ? 0.65 : 1);
    S.oil = Math.max(0, S.oil - drain * dt);
    const base = 330 * (S.relic.wide ? 1.4 : 1);
    const target = base * (0.3 + 0.7 * Math.sqrt(S.oil / 100));
    S.lightR = lerp(S.lightR, target, 1 - Math.exp(-dt * 5));
    if (S.oil < 22) {
      S.heartCd -= dt;
      if (S.heartCd <= 0) { S.heartCd = 0.55 + S.oil / 40; snd('hb_heart', 0, 0.8); }
      if (!S.lowOilMoment && S.oil < 14) { S.lowOilMoment = true; moment('lowoil', { oil: Math.round(S.oil) }); }
    }
    if (S.oil > 40) S.lowOilMoment = false;
  }
  function flicker(t) {
    let f = 1 + 0.025 * Math.sin(t * 11.3) + 0.018 * Math.sin(t * 23.7 + 1) + 0.012 * Math.sin(t * 41.1 + 2);
    if (S.oil < 22) f *= 1 - (0.16 * (1 - S.oil / 22)) * Math.max(0, Math.sin(t * 7.3) * Math.sin(t * 3.1 + 1));
    return f;
  }

  // ------------------------------------------------------------------ director
  function spawnPos(minD, maxD) {
    const p = S.p;
    for (let k = 0; k < 14; k++) {
      const a = R() * TAU, d = R.range(minD, maxD), x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      if (x < 60 || x > WW - 60 || y < 80 || y > WH - 60) continue;
      if (OBS.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 34)) continue;
      return [x, y];
    }
    return [clamp(p.x + R.range(-500, 500), 60, WW - 60), clamp(p.y - 520, 80, WH - 60)];
  }
  function director(dt) {
    const t = S.t;
    if (!S.introWraith && t > (S.hook ? 0.2 : 0.5)) {
      S.introWraith = true;
      const e = S.hook ? mkEnemy(0, S.p.x + 250, S.p.y + 330) : mkEnemy(0, S.p.x + 330, S.p.y + 300); e.cd = 0; S.E.push(e);
    }
    let alive = 0; for (const e of S.E) if (!e.dying) alive++;
    if (S.boss) {
      if (!S.boss.dying && S.boss.state !== 'rise') {
        S.spawnAcc += dt * 0.32;
        if (S.spawnAcc >= 1 && alive < 5) { S.spawnAcc = 0; const [x, y] = spawnPos(S.lightR + 120, S.lightR + 300); S.E.push(mkEnemy(R() < 0.5 ? 1 : 0, x, y)); }
      }
    } else if (t > 2.5) {
      const lull = 1 - S.thick * 0.8;
      const rate = (0.75 + t * 0.03) * (S.shrine ? 0.45 : 1) * lull, cap = 6 + Math.floor(t / 6);
      S.spawnAcc += dt * rate;
      while (S.spawnAcc >= 1) {
        S.spawnAcc -= 1; if (alive >= cap) break;
        const [x, y] = spawnPos(S.lightR + 110, S.lightR + 330);
        S.E.push(mkEnemy(t > 6 && R() < 0.34 ? 1 : 0, x, y)); alive++;
      }
    }
    if (!S.shrine && S.shrinesDone < 2 && t >= S.nextShrine) spawnShrine();
    if (!S.boss && t >= S.bossAt) spawnBoss();
  }

  // ------------------------------------------------------------------ enemies
  function updEnemies(dt) {
    const p = S.p;
    for (let i = S.E.length - 1; i >= 0; i--) {
      const e = S.E[i];
      e.anim += dt; e.flash = Math.max(0, e.flash - dt * 6); e.hitCd -= dt;
      if (e.dying) {
        e.dying += dt / 0.6;
        if (e.dying < 0.8 && S.f % 2 === 0) addP(e.x + R.range(-e.r, e.r) * (1 - e.dying), e.y + R.range(-e.r, e.r) * (1 - e.dying), R.range(-40, 40), R.range(-200, -80), R.range(0.5, 1), R.range(2, 4), C_EMBER, 2, 0.95, -40);
        e.x += e.vx * dt; e.y += e.vy * dt; e.vx *= Math.pow(0.002, dt); e.vy *= Math.pow(0.002, dt);
        if (e.dying >= 1) S.E.splice(i, 1);
        continue;
      }
      if (e.burn > 0) {
        e.burn -= dt; e.hp -= 1.1 * dt;
        if (S.f % 3 === 0) addP(e.x + R.range(-12, 12), e.y + R.range(-12, 12), R.range(-30, 30), R.range(-160, -60), 0.5, R.range(8, 16), C_EMBER, 0, 0.92, -60);
        if (e.hp <= 0) { kill(e); continue; }
      }
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const kd = Math.pow(0.004, dt); e.vx *= kd; e.vy *= kd;
      let mx = 0, my = 0;
      e.st -= dt; e.cd -= dt;
      if (e.type === 0) {
        if (e.state === 'chase') {
          const w = Math.sin(e.anim * 2.2 + e.wob) * 0.5;
          mx = (ux - uy * w) * 128; my = (uy + ux * w) * 128;
          e.dir = Math.atan2(uy, ux);
          if (d < 250 && d < S.lightR + 70 && e.cd <= 0) { e.state = 'wind'; e.st = 0.42; snd('hb_hiss', 0, 0.7); }
        } else if (e.state === 'wind') {
          mx = -ux * 45; my = -uy * 45; e.dir = Math.atan2(uy, ux);
          if (e.st <= 0) {
            const lead = 0.12; const tx = p.x + p.vx * lead, ty = p.y + p.vy * lead, ld = Math.hypot(tx - e.x, ty - e.y) || 1;
            e.lx = (tx - e.x) / ld; e.ly = (ty - e.y) / ld; e.state = 'lunge'; e.st = 0.34; e.lungeF = S.f; e.dir = Math.atan2(e.ly, e.lx);
          }
        } else if (e.state === 'lunge') {
          mx = e.lx * 860; my = e.ly * 860;
          if (S.f % 2 === 0) addP(e.x, e.y, 0, 0, 0.25, e.dir, C_GREY, 4, 1);
          if (d < e.r + 16) { hurtPlayer(e); e.state = 'recover'; e.st = 0.7; }
          if (e.st <= 0) { e.state = 'recover'; e.st = 0.6; }
        } else {
          mx = ux * 30; my = uy * 30;
          if (e.st <= 0) { e.state = 'chase'; e.cd = R.range(0.9, 1.6); }
        }
        e.x += (mx + e.vx) * dt; e.y += (my + e.vy) * dt;
      } else {
        if (e.state === 'recover') { if (e.st <= 0) e.state = 'chase'; }
        else {
          const w = Math.sin(e.anim * 1.4 + e.wob) * 0.35, sp = 108 + Math.max(0, Math.sin(e.anim * 6)) * 40;
          mx = (ux - uy * w) * sp; my = (uy + ux * w) * sp;
          e.dir = lerpAng(e.dir, Math.atan2(uy, ux), 1 - Math.exp(-dt * 5));
          if (d < e.r + 26 && e.hitCd <= 0) { e.hitCd = 1; hurtPlayer(e); }
          if (e.cd <= 0 && d < 300 && d < S.lightR) { e.cd = R.range(2.5, 4); snd('hb_hiss', 1, 0.45); }
        }
        e.x += (mx + e.vx) * dt; e.y += (my + e.vy) * dt;
        collide(e, e.r * 0.8);
      }
      // separation
      for (let j = 0; j < i; j++) {
        const o = S.E[j]; if (o.dying) continue;
        const sx = e.x - o.x, sy = e.y - o.y, sd = Math.hypot(sx, sy), mn = e.r + o.r;
        if (sd < mn && sd > 0.01) { const push = (mn - sd) * 0.5; e.x += (sx / sd) * push; e.y += (sy / sd) * push; o.x -= (sx / sd) * push; o.y -= (sy / sd) * push; }
      }
      e.x = clamp(e.x, 30, WW - 30); e.y = clamp(e.y, 30, WH - 30);
    }
  }

  // ------------------------------------------------------------------ shrine & relics
  function spawnShrine() {
    const p = S.p;
    let best = null;
    for (let k = 0; k < 24; k++) {
      const toC = Math.atan2(TY + 300 - p.y, TX - p.x), a = toC + R.range(-1.2, 1.2), d = R.range(260, 340);
      const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      if (x < 120 || x > WW - 120 || y < 200 || y > WH - 160) continue;
      if (OBS.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 70)) continue;
      best = [x, y]; break;
    }
    if (!best) best = [clamp(p.x, 200, WW - 200), clamp(p.y - 280, 200, WH - 200)];
    S.shrine = { x: best[0], y: best[1], t: 0, rung: -1, swing: 0 };
    setBanner('A BELL SHRINE WAKES', 'ring it for a relic', '#a9dcff', 2.4);
    snd('hb_toll', 2, 0.6); snd('chime', 3, 0.4);
  }
  function updShrine(dt) {
    const s = S.shrine; if (!s) return;
    s.t += dt; s.swing *= Math.pow(0.3, dt);
    if (s.rung < 0) {
      if (s.t > 0.6 && dist(s, S.p) < 78) {
        s.rung = 0; s.swing = 1; if (S.p.hp < S.p.maxHp) S.p.hp++;
        snd('hb_toll', 0, 1); snd('boom', 3, 0.5);
        S.shake += 12; S.flash = 0.6; S.flashCol = '#bfe6ff';
        S.rings.push({ x: s.x, y: s.y, r0: 20, r1: 520, t: 0, max: 0.7, col: '#9fdcff', w: 26 });
        S.rings.push({ x: s.x, y: s.y, r0: 10, r1: 320, t: 0, max: 0.5, col: '#ffffff', w: 10 });
        for (const e of S.E) {
          if (e.dying) continue; const d = dist(e, s); if (d > 420) continue;
          const a = Math.atan2(e.y - s.y, e.x - s.x); hitEnemy(e, d < 300 ? 3 : 1, a, true); e.vx *= 1.6; e.vy *= 1.6;
        }
        moment('shrine', { n: S.shrinesDone + 1 });
      }
    } else {
      s.rung += dt;
      if (s.rung > 0.7 && S.phase === 'play') openCards();
    }
  }
  function openCards() {
    const pool = RELICS.map((r, i) => i).filter((i) => !S.relic[RELICS[i].id]);
    const offers = [];
    while (offers.length < 3 && pool.length) offers.push(pool.splice(R.int(0, pool.length - 1), 1)[0]);
    S.cards = { offers, cardT: 0, picked: -1, pickT: 0 }; S.phase = 'cards';
    snd('chime', 5, 0.5); snd('hb_toll', 2, 0.35);
  }
  function pickCard(i) {
    if (S.cards.picked >= 0 || i >= S.cards.offers.length) return;
    S.cards.picked = i; S.cards.pickT = 0; snd('combo', 7, 0.6); snd('click', 0, 0.6);
  }
  function finishPick() {
    const r = RELICS[S.cards.offers[S.cards.picked]];
    S.relic[r.id] = true; S.owned.push(r.id);
    if (r.id === 'heart') { S.p.maxHp += 2; S.p.hp = S.p.maxHp; }
    if (r.id === 'flask') S.oil = Math.min(100, S.oil + 50);
    S.phase = 'play'; S.shrine = null; S.shrinesDone++;
    S.nextShrine = 39.5;
    setBanner(r.name, '', r.col, 1.6); moment('relic', { id: r.id });
    S.flash = 0.5; S.flashCol = r.col;
    burst(S.p.x, S.p.y, 30, 500, 0.7, 5, C_AMBER, 2, 0.9);
    if (S.shrinesDone === 2) S.bossAt = S.t + 2.2;
  }

  // ------------------------------------------------------------------ boss
  function spawnBoss() {
    const p = S.p;
    let bx = TX + 40, by = TY - 30;
    // rise from the dark, ~470 px from the knight, preferring open ground
    for (let k = 0; k < 30; k++) {
      const a = R() * TAU, x = p.x + Math.cos(a) * 470, y = p.y + Math.sin(a) * 470;
      if (x < 180 || x > WW - 180 || y < 220 || y > WH - 200) continue;
      if (OBS.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 90)) continue;
      bx = x; by = y; break;
    }
    S.boss = { x: bx, y: by, r: 104, hp: 64, max: 64, state: 'rise', st: 1.4, cd: 1.5, flash: 0, anim: 0, dying: 0, face: Math.atan2(p.y - by, p.x - bx), revealed: false, slamR: 285, ghostHit: -1, fist: 0, tolls: 0, rise: 0 };
    snd('hb_toll', 1, 1); snd('hb_hiss', 2, 0.7); S.shake += 16;
    for (const e of S.E) if (!e.dying && dist(e, S.p) > 200) { e.dying = 0.001; }
    setBanner('THE BELL-GOLEM', 'wakes', '#ffcf7a', 2.6);
    moment('bossspawn');
  }
  function hitBoss(dmg) {
    const b = S.boss; b.hp -= dmg; b.flash = 1;
    const p = S.p, a = Math.atan2(b.y - p.y, b.x - p.x);
    const hx = b.x - Math.cos(a) * b.r * 0.85, hy = b.y - Math.sin(a) * b.r * 0.85;
    for (let i = 0; i < 16; i++) { const sa = a + PI + R.range(-1.1, 1.1), s = R.range(500, 1300); addP(hx, hy, Math.cos(sa) * s, Math.sin(sa) * s, R.range(0.15, 0.35), R.range(2, 4), i % 2 ? C_WHITE : C_BRONZE, 2, 0.86); }
    burst(hx, hy, 6, 240, 0.4, 30, C_AMBER, 0, 0.85);
    for (let i = 0; i < 2; i++) addP(hx, hy, R.range(-100, 100), R.range(-200, -80), 2.2, 1.5, C_AMBER, 3);
    snd('hb_thud', 2, 0.9);
    S.hitstop = Math.max(S.hitstop, 0.07); S.shake += 7;
    if (b.state === 'walk') { b.x += Math.cos(a) * 6; b.y += Math.sin(a) * 6; }
    if (b.hp <= 0 && !b.dying) {
      b.dying = 0.001; b.state = 'dead'; S.hitstop = 0.25; S.shake += 30; S.flash = 1; S.flashCol = '#ffe2a8';
      snd('hb_toll', 1, 1); snd('boom', 1, 0.9); snd('hb_hiss', 2, 0.6); snd('hb_ember', 1, 0.9);
      S.rings.push({ x: b.x, y: b.y, r0: 30, r1: 900, t: 0, max: 1.1, col: '#ffcf7a', w: 40 });
      for (const e of S.E) if (!e.dying) kill(e);
      moment('bosskill', { score: 9 });
      setBanner('THE BELL FALLS SILENT', '', '#ffd49a', 3);
    }
  }
  function updBoss(dt) {
    const b = S.boss; if (!b) return;
    const p = S.p;
    b.anim += dt; b.flash = Math.max(0, b.flash - dt * 5);
    if (b.dying) {
      b.dying += dt / 1.8;
      if (S.f % 1 === 0) for (let k = 0; k < 3; k++) { const a = R() * TAU, rr = R() * b.r * (1 - b.dying * 0.6); addP(b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr, R.range(-80, 80), R.range(-320, -100), R.range(0.8, 1.6), R.range(2, 5), k ? C_EMBER : C_AMBER, 2, 0.95, -80); }
      if (S.f % 6 === 0 && b.dying < 0.8) { addP(b.x + R.range(-60, 60), b.y + R.range(-60, 60), R.range(-60, 60), R.range(-120, -40), 1.2, 60, C_GREY, 1, 0.95, -30); }
      if (b.dying > 0.15 && S.phase === 'play') { S.phase = 'over'; S.win = true; S.overT = 0; S.finishT = S.t; snd('win', 0, 0.7); moment('win', { score: 8, t: S.t }); }
      if (b.dying >= 1) b.dying = 1;
      return;
    }
    const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
    b.st -= dt; b.cd -= dt;
    if (!b.revealed && d < S.lightR + b.r * 0.6) { b.revealed = true; S.shake += 22; snd('hb_hiss', 2, 0.9); snd('hb_toll', 1, 0.8); moment('bossreveal', { score: 7 }); S.flash = 0.35; S.flashCol = '#ffcf7a'; }
    if (b.state === 'rise') {
      b.rise = Math.min(1, b.rise + dt / 1.4);
      if (S.f % 2 === 0) addP(b.x + R.range(-90, 90), b.y + R.range(-60, 60), R.range(-40, 40), R.range(-80, -20), 1, R.range(30, 60), C_GREY, 1, 0.95);
      if (b.st <= 0) { b.state = 'walk'; b.cd = 1.2; }
    } else if (b.state === 'walk') {
      b.face = lerpAng(b.face, Math.atan2(dy, dx), 1 - Math.exp(-dt * 3));
      if (d > 140) { b.x += (dx / d) * 92 * dt; b.y += (dy / d) * 92 * dt; }
      if (S.f % 40 === 0) { snd('hb_drum', 1, 0.35); S.shake += 3; }
      if (b.cd <= 0) {
        let alive = 0; for (const e of S.E) if (!e.dying) alive++;
        if (d < 300 || alive >= 3 || b.tolls >= 2) { b.state = 'wind'; b.st = 0.9; snd('hb_hiss', 2, 0.6); }
        else { b.state = 'toll'; b.st = 1.0; b.tolls++; }
      }
    } else if (b.state === 'wind') {
      b.fist = Math.min(1, b.fist + dt * 2);
      if (b.st <= 0) {
        b.state = 'recover'; b.st = 0.9; b.fist = -1;
        snd('hb_slam', 0, 1); snd('boom', 0, 0.6); S.shake += 30; S.hitstop = Math.max(S.hitstop, 0.08);
        S.rings.push({ x: b.x, y: b.y, r0: 40, r1: b.slamR + 40, t: 0, max: 0.45, col: '#ffcf7a', w: 30 });
        burst(b.x, b.y, 30, 600, 0.8, 50, C_GREY, 1, 0.9);
        for (let i = 0; i < 30; i++) { const a = R() * TAU, s = R.range(300, 900); addP(b.x + Math.cos(a) * 60, b.y + Math.sin(a) * 60, Math.cos(a) * s, Math.sin(a) * s, 0.4, 3, C_AMBER, 2, 0.86); }
        if (d < b.slamR + 20) hurtPlayer(b);
        moment('slam');
      }
    } else if (b.state === 'toll') {
      if (b.st <= 0.5 && !b.tolled) {
        b.tolled = true; snd('hb_toll', 1, 0.9); S.oil = Math.max(0, S.oil - 8); S.shake += 10;
        S.rings.push({ x: b.x, y: b.y, r0: 40, r1: 800, t: 0, max: 0.9, col: '#8fe6ff', w: 24 });
        for (let k = 0; k < 3; k++) { const [x, y] = spawnPos(S.lightR + 60, S.lightR + 220); const e = mkEnemy(0, x, y); e.cd = R.range(0.2, 1); S.E.push(e); }
      }
      if (b.st <= 0) { b.state = 'walk'; b.cd = 2.2; b.tolled = false; }
    } else if (b.state === 'recover') {
      b.fist = Math.min(0, b.fist + dt * 1.5);
      if (b.st <= 0) { b.state = 'walk'; b.cd = R.range(1.8, 2.4); b.fist = 0; }
    }
    if (d < b.r + 22 && b.state !== 'rise') { hurtPlayer(b); }
    // push the knight out of the golem
    if (d < b.r + 20) { p.x = b.x + (dx / d) * (b.r + 20); p.y = b.y + (dy / d) * (b.r + 20); }
    b.x = clamp(b.x, 120, WW - 120); b.y = clamp(b.y, 140, WH - 120);
  }

  function updFx(dt) {
    for (let i = S.slashes.length - 1; i >= 0; i--) { const s = S.slashes[i]; s.t += dt; s.x = S.p.x; s.y = S.p.y; if (s.t > s.max) S.slashes.splice(i, 1); }
    for (let i = S.rings.length - 1; i >= 0; i--) { const r = S.rings[i]; r.t += dt; if (r.t > r.max) S.rings.splice(i, 1); }
  }

  // ===================================================================================== bot
  function botChoice() {
    const o = S.cards.offers.map((i) => RELICS[i].id);
    const order = S.p.hp <= 2 ? ['heart', 'burn', 'wide', 'whirl', 'ghost', 'flask'] : ['burn', 'wide', 'whirl', 'ghost', 'flask', 'heart'];
    for (const id of order) { const k = o.indexOf(id); if (k >= 0) return k; }
    return 0;
  }
  function bot(dt) {
    const b = S.bot, p = S.p;
    if (S.phase === 'cards') { if (S.cards.cardT > 1.1 && S.cards.picked < 0) pickCard(botChoice()); return; }
    if (S.phase !== 'play') { S.mv.x = S.mv.y = 0; S.stick.on = false; return; }
    b.dodgeCd -= dt; b.swayT += dt;
    if (S.hook && S.t < 2.4) { S.mv.x = S.mv.y = 0; S.stick.on = false; return; }
    let dx = 0, dy = 0;
    let near = null, nd = 1e9, cx = 0, cy = 0, crowd = 0;
    for (const e of S.E) {
      if (e.dying) continue;
      const d = dist(e, p);
      if (d < nd) { nd = d; near = e; }
      if (d < 200) { crowd++; cx += e.x; cy += e.y; }
      // dodge lunges we cannot answer with a swing
      if (e.type === 0 && (e.state === 'lunge' || (e.state === 'wind' && e.st < 0.08)) && d < 280 && p.roll <= 0 && p.rollCd <= 0 && b.dodgeCd <= 0) {
        const swingReady = p.swingCd < 0.18 && p.swingT < 0;
        let busy = 0; for (const o of S.E) if (o !== e && !o.dying && dist(o, p) < 170) busy++;
        if (!swingReady || busy >= 2 || p.hp <= 2) {
          const ax = (p.x - e.x) / d, ay = (p.y - e.y) / d; let px = -ay, py = ax;
          if ((p.x + px * 100 - WW / 2) ** 2 + (p.y + py * 100 - WH / 2) ** 2 > (p.x - px * 100 - WW / 2) ** 2 + (p.y - py * 100 - WH / 2) ** 2) { px = -px; py = -py; }
          requestDodge(px * 0.8 + ax * 0.2, py * 0.8 + ay * 0.2); b.dodgeCd = 0.6;
        }
      }
    }
    const boss = S.boss && !S.boss.dying && S.boss.state !== 'rise' ? S.boss : null;
    if (boss) {
      const bd = dist(boss, p), ax = (p.x - boss.x) / bd, ay = (p.y - boss.y) / bd;
      if (boss.state === 'wind') {
        dx = ax; dy = ay;
        if (bd < boss.slamR + 30 && boss.st < 0.32 && p.rollCd <= 0 && p.roll <= 0) requestDodge(ax, ay);
      } else {
        const want = boss.state === 'recover' ? 150 : 175;
        if (bd > want + 15) { dx = -ax; dy = -ay; } else if (bd < want - 25) { dx = ax * 0.6; dy = ay * 0.6; }
        dx += -ay * 0.45 * b.side; dy += ax * 0.45 * b.side;
        if (near && nd < 150) { dx += (p.x - near.x) / nd * 0.4; dy += (p.y - near.y) / nd * 0.4; }
        if (b.swayT > 2.5) { b.swayT = 0; b.side = -b.side; }
      }
    } else if (S.shrine && S.shrine.rung < 0) {
      const sd = dist(S.shrine, p); dx = (S.shrine.x - p.x) / sd; dy = (S.shrine.y - p.y) / sd;
      if (near && nd < 140 && sd > 120) { dx *= 0.3; dy *= 0.3; }
    } else if (near) {
      const ax = (near.x - p.x) / nd, ay = (near.y - p.y) / nd;
      const want = near.type === 0 && near.state === 'chase' ? 170 : 115;
      if (crowd >= 3 || (p.hp <= 2 && crowd >= 2)) { cx /= crowd; cy /= crowd; const cd = Math.hypot(p.x - cx, p.y - cy) || 1; dx = (p.x - cx) / cd; dy = (p.y - cy) / cd; }
      else if (nd > want + 20) { dx = ax; dy = ay; }
      else if (nd < want - 40) { dx = -ax * 0.5; dy = -ay * 0.5; }
      else { dx = -ay * 0.35 * b.side; dy = ax * 0.35 * b.side; if (b.swayT > 1.8) { b.swayT = 0; b.side = -b.side; } }
    } else {
      // drift toward open ground near the tower path
      const tx = TX + Math.sin(S.t * 0.3) * 200, ty = TY + 520, td = Math.hypot(tx - p.x, ty - p.y) || 1;
      if (td > 60) { dx = (tx - p.x) / td * 0.6; dy = (ty - p.y) / td * 0.6; }
    }
    // obstacle & wall avoidance
    for (const o of OBS) {
      const ox = p.x - o.x, oy = p.y - o.y, od = Math.hypot(ox, oy), lim = o.r + 70;
      if (od < lim && od > 0) { const k = (1 - od / lim) * 1.4; dx += (ox / od) * k; dy += (oy / od) * k; }
    }
    if (p.x < 160) dx += (160 - p.x) / 80; if (p.x > WW - 160) dx -= (p.x - WW + 160) / 80;
    if (p.y < 200) dy += (200 - p.y) / 80; if (p.y > WH - 160) dy -= (p.y - WH + 160) / 80;
    const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    const k = 1 - Math.exp(-dt * 9);
    S.mv.x = lerp(S.mv.x, dx, k); S.mv.y = lerp(S.mv.y, dy, k);
    // show the virtual stick the bot is "holding"
    const st = S.stick; st.bot = true; st.on = Math.hypot(S.mv.x, S.mv.y) > 0.12; st.ox = 190; st.oy = 1575; st.cx = 190 + S.mv.x * 80; st.cy = 1575 + S.mv.y * 80;
  }

  // ===================================================================================== render
  function render(ctx) {
    setZoom(S.zoom);
    const p = S.p, cam = S.cam;
    const [sx, sy] = shakeOff();
    const ox = -cam.x * Z + sx, oy = -cam.y * Z + sy;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#05070c'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(A.ground, cam.x - sx / Z, cam.y - sy / Z, VW, VH, 0, 0, W, H);
    ctx.save(); ctx.setTransform(Z, 0, 0, Z, ox, oy);
    // boss slam telegraph
    const b = S.boss;
    if (b && b.state === 'wind') {
      const k = 1 - b.st / 0.9;
      ctx.fillStyle = `rgba(255,120,60,${0.1 + 0.18 * k})`; ctx.beginPath(); ctx.arc(b.x, b.y, b.slamR, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(255,190,110,${0.5 + 0.4 * Math.sin(S.t * 30)})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(b.x, b.y, b.slamR * (0.3 + 0.7 * k), 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(b.x, b.y, b.slamR, 0, TAU); ctx.stroke();
    }
    if (S.shrine) drawShrineBase(ctx, S.shrine);
    drawSmoke(ctx);
    // y-sorted actors
    const list = S.E.slice(); if (b) list.push(b); list.push(p);
    list.sort((a, c) => a.y - c.y);
    for (const a of list) {
      if (a === p) drawKnight(ctx);
      else if (a === b) drawBoss(ctx, b);
      else if (a.type === 0) drawWraith(ctx, a); else drawHusk(ctx, a);
    }
    if (S.shrine) drawShrineBell(ctx, S.shrine);
    ctx.restore();

    // ---------------- light mask
    const L = A.lx, fl = flicker(S.t), lrw = S.lightR * fl, lr = lrw * Z;
    const lsx = S.lantern.x * Z + ox, lsy = S.lantern.y * Z + oy;
    L.globalCompositeOperation = 'source-over'; L.clearRect(0, 0, LW, LH);
    L.fillStyle = 'rgba(3,6,15,0.96)'; L.fillRect(0, 0, LW, LH);
    L.globalCompositeOperation = 'destination-out';
    holeAt(L, lsx, lsy, lr, 1);
    if (S.shrine) holeAt(L, S.shrine.x * Z + ox, S.shrine.y * Z + oy, (190 + 20 * Math.sin(S.t * 3)) * Z, 0.75);
    if (b && !b.dying) holeAt(L, b.x * Z + ox, b.y * Z + oy, 200 * Z * (b.state === 'rise' ? b.rise : 1), 0.45);
    if (b && b.dying) holeAt(L, b.x * Z + ox, b.y * Z + oy, 420 * Z * (1 - b.dying * 0.5), 0.8);
    if (S.flash > 0) { L.fillStyle = `rgba(0,0,0,${S.flash * 0.5})`; L.fillRect(0, 0, LW, LH); }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(A.light, 0, 0, W, H);

    // ---------------- fog (low-res, cut around the lantern)
    const F = A.fx; F.globalCompositeOperation = 'source-over'; F.clearRect(0, 0, LW, LH);
    fogLayer(F, A.fog1, 256, (cam.x * Z - sx) * 0.9 + S.t * 26, (cam.y * Z - sy) * 0.9 + S.t * 8, 0.55);
    fogLayer(F, A.fog2, 400, (cam.x * Z - sx) * 1.1 - S.t * 16, (cam.y * Z - sy) * 1.1 + S.t * 4, 0.45);
    F.globalCompositeOperation = 'destination-out';
    holeAt(F, lsx, lsy, lr * 0.95, 0.72);
    ctx.globalAlpha = 0.36 + 0.4 * S.thick; ctx.drawImage(A.fog, 0, 0, W, H); ctx.globalAlpha = 1;

    // ---------------- warm light
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    let g = ctx.createRadialGradient(lsx, lsy, 0, lsx, lsy, lr);
    g.addColorStop(0, 'rgba(255,170,80,0.55)'); g.addColorStop(0.6, 'rgba(255,140,60,0.22)'); g.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = g; ctx.fillRect(lsx - lr, lsy - lr, lr * 2, lr * 2);
    ctx.globalCompositeOperation = 'lighter';
    g = ctx.createRadialGradient(lsx, lsy, 0, lsx, lsy, lr * 0.5);
    g.addColorStop(0, `rgba(255,190,110,${0.16 * fl})`); g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g; ctx.fillRect(lsx - lr, lsy - lr, lr * 2, lr * 2);
    ctx.drawImage(A.glow[C_AMBER], lsx - 30, lsy - 30, 60, 60);
    ctx.globalAlpha = 0.5; ctx.drawImage(A.glow[C_AMBER], lsx - 70 * fl, lsy - 70 * fl, 140 * fl, 140 * fl); ctx.globalAlpha = 1;
    ctx.restore();

    // ---------------- glowing things above the dark
    ctx.save(); ctx.setTransform(Z, 0, 0, Z, ox, oy);
    ctx.globalCompositeOperation = 'lighter';
    drawEyes(ctx, lrw);
    if (S.shrine) drawShrineGlow(ctx, S.shrine);
    if (b && !b.dying) drawBossGlow(ctx, b, lr);
    drawRings(ctx);
    drawSlashes(ctx);
    drawGlowParts(ctx);
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    // ---------------- screen fx
    ctx.drawImage(A.vig, 0, 0);
    if (S.oil < 22 && S.phase === 'play') { ctx.fillStyle = `rgba(0,0,10,${0.25 * (1 - S.oil / 22)})`; ctx.fillRect(0, 0, W, H); }
    if (S.hurtV > 0) {
      const hg = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.65);
      hg.addColorStop(0, 'rgba(160,0,20,0)'); hg.addColorStop(1, `rgba(160,10,30,${0.55 * S.hurtV})`);
      ctx.fillStyle = hg; ctx.fillRect(0, 0, W, H);
    }
    if (S.flash > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = rgba(S.flashCol, S.flash * 0.22); ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
    drawHud(ctx, ox, oy);
    if (S.phase === 'cards') drawCards(ctx);
    if (S.phase === 'over') drawOver(ctx);
  }
  function shakeOff() { const k = Math.min(S.shake, 34), t = S.f / 60; return [Math.sin(t * 91.7) * k * 0.6 + Math.sin(t * 37.1) * k * 0.3, Math.cos(t * 83.3) * k * 0.6 + Math.sin(t * 29.9) * k * 0.3]; }
  function holeAt(L, x, y, r, a) {
    const X = x / LS, Y = y / LS, Rr = Math.max(1, r / LS);
    const g = L.createRadialGradient(X, Y, 0, X, Y, Rr);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.45, `rgba(0,0,0,${a * 0.96})`); g.addColorStop(0.72, `rgba(0,0,0,${a * 0.62})`);
    g.addColorStop(0.88, `rgba(0,0,0,${a * 0.22})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    L.fillStyle = g; L.fillRect(X - Rr, Y - Rr, Rr * 2, Rr * 2);
  }
  const PAT = new Map();
  function fogLayer(F, tex, ts, ofx, ofy, a) {
    let pat = PAT.get(tex); if (!pat) { pat = F.createPattern(tex, 'repeat'); PAT.set(tex, pat); }
    const k = ts / tex.width;
    pat.setTransform(new DOMMatrix([k, 0, 0, k, -ofx / LS, -ofy / LS]));
    F.globalAlpha = a; F.fillStyle = pat; F.fillRect(0, 0, LW, LH); F.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ actors
  function drawKnight(ctx) {
    const p = S.p, t = S.t;
    if (p.inv > 0 && p.roll <= 0 && Math.floor(S.f / 4) % 2 === 0) return;
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1.25, 1.25);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(0, 14, 30, 13, 0, 0, TAU); ctx.fill();
    const rolling = p.roll > 0;
    const bob = Math.sin(p.step * 2) * 2;
    ctx.rotate(p.face);
    if (rolling) { const k = 1 - p.roll / 0.32; ctx.scale(1, 0.78); ctx.rotate(k * TAU * 0.0); }
    // cape
    const fl = Math.sin(t * 9 + p.step) * 5, spd = Math.min(1, Math.hypot(p.vx, p.vy) / 340);
    ctx.fillStyle = '#1d4152';
    ctx.beginPath(); ctx.moveTo(-6, -17); ctx.quadraticCurveTo(-30 - spd * 14, -20 + fl, -42 - spd * 18, -8 + fl);
    ctx.lineTo(-40 - spd * 16, 4 - fl); ctx.lineTo(-44 - spd * 18, 14 - fl); ctx.quadraticCurveTo(-28, 22, -6, 17); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#0c1a22'; ctx.lineWidth = 2; ctx.stroke();
    // sword (right side = +y)
    let sa;
    if (p.swingT >= 0) {
      const k = Math.min(1, p.swingT / 0.14), e = 1 - Math.pow(1 - k, 3);
      const a0 = -p.swingSide * p.swingArc / 2, a1 = p.swingSide * p.swingArc / 2;
      sa = angDiff(p.swingDir, p.face) + lerp(a0, a1, e);
    } else sa = 0.95 + Math.sin(t * 2) * 0.05;
    ctx.save(); ctx.translate(4, 16); ctx.rotate(sa);
    ctx.fillStyle = '#3a2a1c'; ctx.fillRect(-10, -3, 12, 6);
    ctx.fillStyle = '#8b8f96'; ctx.fillRect(1, -9, 5, 18);
    const bg = ctx.createLinearGradient(0, -4, 0, 4); bg.addColorStop(0, '#f4f7fb'); bg.addColorStop(0.5, '#b9c2cc'); bg.addColorStop(1, '#6d7782');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(6, -4); ctx.lineTo(66, -3); ctx.lineTo(76, 0); ctx.lineTo(66, 3); ctx.lineTo(6, 4); ctx.closePath(); ctx.fill();
    if (S.relic.burn) { ctx.fillStyle = 'rgba(255,120,40,0.6)'; ctx.fillRect(10, -2, 60, 4); }
    ctx.restore();
    // pauldrons & body
    const steel = (x, y, r) => { const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r); g.addColorStop(0, '#a9b3bf'); g.addColorStop(0.55, '#5a6470'); g.addColorStop(1, '#262c34'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.strokeStyle = '#0a0c10'; ctx.lineWidth = 2.5; ctx.stroke(); };
    ctx.fillStyle = '#353c46'; ctx.beginPath(); ctx.ellipse(0, 0, 15, 19, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = '#0a0c10'; ctx.lineWidth = 2.5; ctx.stroke();
    steel(-1, -15 + bob * 0.3, 11); steel(-1, 15 - bob * 0.3, 11);
    // lantern arm (left = -y)
    ctx.strokeStyle = '#4c5561'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(2, -16); ctx.lineTo(16, -25); ctx.stroke();
    ctx.restore();
    // helmet drawn unrotated-ish for readability
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1.25, 1.25); ctx.rotate(p.face);
    const hg = ctx.createRadialGradient(0, -5, 2, 3, 0, 15); hg.addColorStop(0, '#c3ccd6'); hg.addColorStop(0.55, '#6b7581'); hg.addColorStop(1, '#2a3038');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(3, 0, 13.5, 0, TAU); ctx.fill(); ctx.strokeStyle = '#0a0c10'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#8f2a1a'; ctx.beginPath(); ctx.moveTo(10, 0); ctx.quadraticCurveTo(0, -5, -18, -2); ctx.quadraticCurveTo(-12, 0, -18, 3); ctx.quadraticCurveTo(0, 5, 10, 0); ctx.fill();
    ctx.fillStyle = '#0b0d11'; ctx.fillRect(12, -7, 3.5, 14);
    // lantern body
    const la = p.face - 1.1;
    ctx.restore();
    const lx = S.lantern.x, ly = S.lantern.y;
    ctx.fillStyle = '#1c1712'; ctx.fillRect(lx - 8, ly - 10, 16, 20);
    ctx.fillStyle = '#ffd38a'; ctx.fillRect(lx - 5, ly - 7, 10, 14);
    ctx.fillStyle = '#fff6e0'; ctx.fillRect(lx - 2, ly - 4, 4, 8);
    ctx.strokeStyle = '#2a2118'; ctx.lineWidth = 2; ctx.strokeRect(lx - 8, ly - 10, 16, 20);
    void la;
  }
  function drawWraith(ctx, e) {
    const k = e.dying ? 1 - e.dying : 1;
    if (k <= 0) return;
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.dir);
    const wind = e.state === 'wind', lunge = e.state === 'lunge';
    let jx = 0; if (wind) jx = Math.sin(e.anim * 70) * 3;
    ctx.translate(jx, 0);
    const sc = 1.35 * (lunge ? 1.15 : wind ? 1.08 : 1) * (0.7 + 0.3 * k);
    ctx.scale(sc * (lunge ? 1.25 : 1), sc * (lunge ? 0.85 : 1));
    ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(-6, 22, 28, 9, 0, 0, TAU); ctx.fill();
    // tattered cloak
    const a = e.anim;
    const g = ctx.createLinearGradient(20, 0, -58, 0);
    g.addColorStop(0, 'rgba(225,236,248,1)'); g.addColorStop(0.45, 'rgba(150,172,205,0.85)'); g.addColorStop(1, 'rgba(70,85,115,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(18, -10);
    ctx.quadraticCurveTo(4, -26, -16, -22);
    for (let i = 0; i <= 4; i++) {
      const yy = -22 + i * 11, tail = -48 - (i % 2 ? 8 : 18) + Math.sin(a * 7 + i * 1.7) * 7;
      ctx.lineTo(tail, yy + Math.sin(a * 5 + i) * 3); if (i < 4) ctx.lineTo(-26, yy + 5.5);
    }
    ctx.quadraticCurveTo(4, 26, 18, 10); ctx.closePath(); ctx.fill();
    // claws
    ctx.strokeStyle = 'rgba(220,232,245,0.9)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const reachC = lunge ? 30 : wind ? 6 : 16;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(4, s * 15); ctx.quadraticCurveTo(14, s * 20, 10 + reachC, s * 12); ctx.stroke(); }
    // hood + void face
    ctx.fillStyle = '#334055'; ctx.beginPath(); ctx.arc(9, 0, 14, 0, TAU); ctx.fill();
    ctx.fillStyle = '#06080d'; ctx.beginPath(); ctx.ellipse(14, 0, 8, 10, 0, 0, TAU); ctx.fill();
    const eg = wind || lunge ? '#ffffff' : '#bff6ff';
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(17, -4, wind ? 3.4 : 2.6, 0, TAU); ctx.arc(17, 4, wind ? 3.4 : 2.6, 0, TAU); ctx.fill();
    if (e.flash > 0) { ctx.globalAlpha = e.flash * k; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(-4, 0, 26, 22, 0, 0, TAU); ctx.fill(); }
    ctx.restore();
    if (e.burn > 0) { ctx.globalAlpha = 0.5; ctx.drawImage(A.glow[C_EMBER], e.x - 30, e.y - 30, 60, 60); ctx.globalAlpha = 1; }
  }
  function drawHusk(ctx, e) {
    const k = e.dying ? 1 - e.dying : 1;
    if (k <= 0) return;
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.dir); ctx.globalAlpha = k;
    const s = 1.2 * (0.7 + 0.3 * k); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(0, 6, 36, 26, 0, 0, TAU); ctx.fill();
    // legs
    ctx.strokeStyle = '#2a2420'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) {
      const ph = e.anim * 11 + i * 2.1 + (sd > 0 ? PI : 0), sw = Math.sin(ph) * 7;
      const bx = 10 - i * 12; ctx.beginPath(); ctx.moveTo(bx, sd * 14); ctx.lineTo(bx + 6 + sw, sd * 30); ctx.lineTo(bx - 2 + sw, sd * 42); ctx.stroke();
    }
    // shell plates
    const g = ctx.createRadialGradient(-4, -8, 3, 0, 0, 32);
    g.addColorStop(0, '#6a5d50'); g.addColorStop(0.6, '#3a322b'); g.addColorStop(1, '#1a1613');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(-4, 0, 28, 21, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#15110e'; ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(-4 - i * 9 + 18, 0, 20, PI * 0.62, PI * 1.38); ctx.stroke(); }
    ctx.fillStyle = 'rgba(150,140,120,0.25)'; ctx.beginPath(); ctx.ellipse(-8, -8, 14, 5, -0.2, 0, TAU); ctx.fill();
    // head + mandibles
    ctx.fillStyle = '#2b2420'; ctx.beginPath(); ctx.arc(22, 0, 11, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#4a3f36'; ctx.lineWidth = 3; const mo = Math.sin(e.anim * 9) * 0.3;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(28, sd * 5); ctx.quadraticCurveTo(40, sd * (10 + mo * 8), 38, sd * 2); ctx.stroke(); }
    ctx.fillStyle = '#ff8a3a';
    for (const [ex, ey] of [[27, -4], [27, 4], [24, 0]]) { ctx.beginPath(); ctx.arc(ex, ey, 2.2, 0, TAU); ctx.fill(); }
    if (e.flash > 0) { ctx.globalAlpha = e.flash * k; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(0, 0, 32, 24, 0, 0, TAU); ctx.fill(); }
    ctx.restore();
    if (e.burn > 0) { ctx.globalAlpha = 0.5; ctx.drawImage(A.glow[C_EMBER], e.x - 34, e.y - 34, 68, 68); ctx.globalAlpha = 1; }
  }
  function drawBoss(ctx, b) {
    const k = b.dying ? Math.max(0, 1 - b.dying) : 1;
    if (k <= 0) return;
    const rise = b.state === 'rise' ? b.rise : 1;
    ctx.save(); ctx.translate(b.x, b.y);
    ctx.globalAlpha = Math.min(1, rise * 1.4) * k;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.ellipse(10, 34, 156 * rise, 90 * rise, 0, 0, TAU); ctx.fill();
    const s = 1.3 * (0.6 + 0.4 * rise) * (0.75 + 0.25 * k) * (1 + (b.state === 'wind' ? 0.05 * Math.sin(b.anim * 40) : 0));
    ctx.scale(s, s); ctx.rotate(b.face);
    const walkPh = Math.sin(b.anim * 3.2);
    // fists
    const fist = b.fist;
    for (const sd of [-1, 1]) {
      const fx = 30 + (fist > 0 ? -20 * fist : fist < 0 ? 40 : walkPh * 10 * sd), fy = sd * (108 + (fist > 0 ? 12 * fist : 0));
      const fs = 38 * (1 + Math.max(0, fist) * 0.35);
      ctx.strokeStyle = '#3a3630'; ctx.lineWidth = 22; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, sd * 60); ctx.lineTo(fx, fy); ctx.stroke();
      const g = ctx.createRadialGradient(fx - 10, fy - 10, 4, fx, fy, fs);
      g.addColorStop(0, '#9a948b'); g.addColorStop(0.6, '#5c564e'); g.addColorStop(1, '#26221e');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(fx, fy, fs, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1a1714'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(fx + 10, fy - 18); ctx.lineTo(fx + 22, fy + 14); ctx.stroke();
    }
    // bell body (seen from above): lip, waist rings, crown
    const g = ctx.createRadialGradient(-20, -20, 10, 0, 0, 92);
    g.addColorStop(0, '#b28d55'); g.addColorStop(0.55, '#6e5230'); g.addColorStop(1, '#2c1f12');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 90, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#c9a56a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, 0, 86, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#3a2a16'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 64, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 44, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(70,160,140,0.45)';
    for (const [x, y, rx, ry] of [[-40, 30, 22, 12], [30, -50, 18, 9], [50, 30, 12, 8], [-20, -60, 14, 7], [-62, -10, 10, 14]]) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0.5, 0, TAU); ctx.fill(); }
    // crown loop
    ctx.fillStyle = '#4f3a20'; ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#a3814b'; ctx.lineWidth = 8; ctx.beginPath(); ctx.ellipse(0, 0, 12, 22, 0, 0, TAU); ctx.stroke();
    // cracks (dark base; glow drawn additively later)
    ctx.strokeStyle = '#140d06'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    bossCracks(ctx, b);
    if (b.flash > 0) { ctx.globalAlpha = b.flash * 0.7 * k; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 90, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  function bossCracks(ctx, b) {
    const dmg = 1 - b.hp / b.max;
    const C = [[[20, -20], [48, -34], [60, -60], [82, -66]], [[-14, 26], [-40, 44], [-48, 72]], [[26, 18], [52, 22], [70, 48]], [[-24, -18], [-46, -26], [-58, -52]], [[-30, 4], [-62, 8], [-84, 22]], [[6, 30], [10, 58], [28, 82]]];
    const n = 2 + Math.floor(dmg * 4.99);
    for (let i = 0; i < Math.min(n, C.length); i++) { const c = C[i]; ctx.beginPath(); ctx.moveTo(c[0][0], c[0][1]); for (let j = 1; j < c.length; j++) ctx.lineTo(c[j][0], c[j][1]); ctx.stroke(); }
  }
  function drawBossGlow(ctx, b, lr) {
    const rise = b.state === 'rise' ? b.rise : 1;
    ctx.save(); ctx.translate(b.x, b.y);
    const s = 1.3 * (0.6 + 0.4 * rise); ctx.scale(s, s); ctx.rotate(b.face);
    const pulse = 0.6 + 0.4 * Math.sin(b.anim * (b.state === 'wind' ? 18 : 4));
    ctx.globalAlpha = 0.85 * rise;
    ctx.strokeStyle = b.state === 'wind' ? '#ffb070' : '#ffcf7a'; ctx.lineWidth = 3 + pulse * 2; ctx.lineJoin = 'round';
    bossCracks(ctx, b);
    ctx.globalAlpha = 0.5 * pulse * rise; ctx.lineWidth = 12; bossCracks(ctx, b);
    // the eye in the crown, looking at the knight
    ctx.globalAlpha = rise;
    ctx.drawImage(A.glow[C_AMBER], -36, -36, 72, 72);
    ctx.fillStyle = '#fff4d6'; ctx.beginPath(); ctx.ellipse(6, 0, 7, 3.5 + pulse * 2, 0, 0, TAU); ctx.fill();
    ctx.restore(); ctx.globalAlpha = 1; void lr;
  }
  function drawEyes(ctx, lr) {
    const lx = S.lantern.x, ly = S.lantern.y;
    for (const e of S.E) {
      if (e.dying) continue;
      const d = Math.hypot(e.x - lx, e.y - ly), dark = smooth(lr * 0.62, lr * 1.0, d);
      const wind = e.state === 'wind' || e.state === 'lunge';
      const a = (0.5 + 0.5 * dark) * (wind ? 1 : 0.8);
      if (a < 0.05) continue;
      const fx = Math.cos(e.dir), fy = Math.sin(e.dir), px = -fy, py = fx;
      const off = e.type ? 26 : 17 * (e.state === 'lunge' ? 1.3 : 1), sp = e.type ? 4 : 4.5;
      const col = e.type ? C_EMBER : (wind ? C_WHITE : C_CYAN), sz = (wind ? 30 : 20) * (e.type ? 0.85 : 1);
      ctx.globalAlpha = a * (dark > 0.3 ? 1 : 0.5);
      for (const sd of [-1, 1]) {
        const x = e.x + fx * off + px * sp * sd, y = e.y + fy * off + py * sp * sd;
        ctx.drawImage(A.glow[col], x - sz / 2, y - sz / 2, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawShrineBase(ctx, s) {
    ctx.save(); ctx.translate(s.x, s.y);
    const pulse = 0.5 + 0.5 * Math.sin(S.t * 3);
    ctx.strokeStyle = `rgba(140,210,255,${s.rung < 0 ? 0.35 + 0.3 * pulse : 0.2})`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 78, 0, TAU); ctx.stroke();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + S.t * 0.4; ctx.beginPath(); ctx.arc(Math.cos(a) * 78, Math.sin(a) * 78, 5, 0, TAU); ctx.stroke(); }
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(6, 16, 58, 30, 0, 0, TAU); ctx.fill();
    const g = ctx.createLinearGradient(0, -40, 0, 40); g.addColorStop(0, '#6a717c'); g.addColorStop(1, '#2c3139');
    ctx.fillStyle = g; ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + PI / 8; ctx.lineTo(Math.cos(a) * 46, Math.sin(a) * 40); } ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#1b1f25'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
  }
  function drawShrineBell(ctx, s) {
    ctx.save(); ctx.translate(s.x, s.y - 30);
    // posts and beam
    ctx.fillStyle = '#2b2119'; ctx.fillRect(-40, -60, 9, 70); ctx.fillRect(31, -60, 9, 70); ctx.fillRect(-46, -66, 92, 12);
    ctx.fillStyle = '#4a3a2b'; ctx.fillRect(-46, -66, 92, 4);
    const sw = Math.sin(S.t * 14) * 0.5 * s.swing;
    ctx.translate(0, -54); ctx.rotate(sw);
    ctx.strokeStyle = '#1a140f'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 10); ctx.stroke();
    const g = ctx.createLinearGradient(-18, 0, 18, 0); g.addColorStop(0, '#6b4f2a'); g.addColorStop(0.4, '#d6b072'); g.addColorStop(1, '#4a361c');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-9, 10); ctx.quadraticCurveTo(-11, 26, -20, 40); ctx.lineTo(20, 40); ctx.quadraticCurveTo(11, 26, 9, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2a1e10'; ctx.beginPath(); ctx.ellipse(0, 40, 20, 5, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function drawShrineGlow(ctx, s) {
    const pulse = 0.5 + 0.5 * Math.sin(S.t * 3), a = s.rung < 0 ? 1 : Math.max(0, 1 - s.rung * 1.4);
    ctx.globalAlpha = 0.35 * a + 0.15 * pulse * a;
    ctx.drawImage(A.glow[C_CYAN], s.x - 90, s.y - 130, 180, 180);
    // pillar of cold light
    const g = ctx.createLinearGradient(s.x, s.y - 600, s.x, s.y);
    g.addColorStop(0, 'rgba(140,210,255,0)'); g.addColorStop(1, `rgba(140,210,255,${0.35 * a})`);
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(s.x - 22 - pulse * 6, s.y - 600, 44 + pulse * 12, 600);
    ctx.globalAlpha = 1;
  }
  function drawSmoke(ctx) {
    for (let i = 0; i < NP; i++) {
      if (PK[i] !== 1 && PK[i] !== 4) continue;
      const k = PL[i] / PM[i];
      if (PK[i] === 1) { const s = PS[i] * (1.6 - k * 0.6); ctx.globalAlpha = k * 0.55; ctx.drawImage(A.soft[C_GREY], PX[i] - s, PY[i] - s, s * 2, s * 2); }
    }
    ctx.globalAlpha = 1;
  }
  function drawGlowParts(ctx) {
    for (let i = 0; i < NP; i++) {
      const kind = PK[i], k = PL[i] / PM[i];
      if (kind === 1) continue;
      if (kind === 4) {
        // ghost afterimage (stores angle in size)
        ctx.globalAlpha = k * 0.35; ctx.drawImage(A.glow[PC[i]], PX[i] - 34, PY[i] - 34, 68, 68); continue;
      }
      if (kind === 2) {
        ctx.globalAlpha = Math.min(1, k * 1.6); ctx.strokeStyle = COLS[PC[i]]; ctx.lineWidth = PS[i];
        ctx.beginPath(); ctx.moveTo(PX[i], PY[i]); ctx.lineTo(PX[i] - PVX[i] * 0.03, PY[i] - PVY[i] * 0.03); ctx.stroke();
        continue;
      }
      if (kind === 3) { ctx.globalAlpha = 1; ctx.drawImage(A.glow[C_AMBER], PX[i] - 14, PY[i] - 14, 28, 28); continue; }
      const s = PS[i] * (0.4 + 0.6 * k); ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.drawImage(A.glow[PC[i]], PX[i] - s, PY[i] - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
  }
  function drawRings(ctx) {
    for (const r of S.rings) {
      const k = r.t / r.max, e = 1 - Math.pow(1 - k, 2.4);
      ctx.globalAlpha = (1 - k) * 0.85; ctx.strokeStyle = r.col; ctx.lineWidth = r.w * (1 - k * 0.7);
      ctx.beginPath(); ctx.arc(r.x, r.y, lerp(r.r0, r.r1, e), 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function drawSlashes(ctx) {
    for (const s of S.slashes) {
      const k = s.t / s.max, rev = Math.min(1, s.t / 0.09);
      const span = s.arc * (0.15 + 0.85 * (1 - Math.pow(1 - rev, 3)));
      const start = s.a - s.side * s.arc / 2, end = start + s.side * span;
      const a0 = Math.min(start, end), a1 = Math.max(start, end), mid = (a0 + a1) / 2;
      const al = Math.pow(1 - k, 1.3);
      const off = s.r * 0.2;
      const col = s.burn ? [255, 130, 50] : [255, 205, 140];
      // outer wide glow
      ctx.globalAlpha = al * 0.55; ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 1.04, a0, a1); ctx.arc(s.x - Math.cos(mid) * off, s.y - Math.sin(mid) * off, s.r * 0.95, a1, a0, true); ctx.closePath(); ctx.fill();
      // hot core
      ctx.globalAlpha = al; ctx.fillStyle = '#fffaf0';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, a0, a1); ctx.arc(s.x - Math.cos(mid) * off * 0.5, s.y - Math.sin(mid) * off * 0.5, s.r * 0.97, a1, a0, true); ctx.closePath(); ctx.fill();
      // leading tip
      const tipA = end; ctx.globalAlpha = al;
      ctx.drawImage(A.glow[s.burn ? C_EMBER : C_WHITE], s.x + Math.cos(tipA) * s.r - 24, s.y + Math.sin(tipA) * s.r - 24, 48, 48);
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ HUD
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function heartPath(ctx, x, y, s) {
    ctx.beginPath(); ctx.moveTo(x, y + s * 0.35);
    ctx.bezierCurveTo(x - s * 0.1, y + s * 0.1, x - s * 0.55, y + s * 0.05, x - s * 0.5, y - s * 0.25);
    ctx.bezierCurveTo(x - s * 0.45, y - s * 0.55, x - s * 0.05, y - s * 0.5, x, y - s * 0.22);
    ctx.bezierCurveTo(x + s * 0.05, y - s * 0.5, x + s * 0.45, y - s * 0.55, x + s * 0.5, y - s * 0.25);
    ctx.bezierCurveTo(x + s * 0.55, y + s * 0.05, x + s * 0.1, y + s * 0.1, x, y + s * 0.35); ctx.closePath();
  }
  function drawHud(ctx, ox, oy) {
    const p = S.p;
    // hearts
    for (let i = 0; i < p.maxHp; i++) {
      const x = 76 + i * 64, y = 236, full = i < p.hp;
      const beat = full && p.hp <= 2 ? 1 + 0.08 * Math.max(0, Math.sin(S.t * 8)) : 1;
      heartPath(ctx, x, y, 56 * beat);
      ctx.fillStyle = full ? '#e8475a' : 'rgba(20,24,32,0.7)'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = full ? '#2a0b10' : 'rgba(160,170,190,0.45)'; ctx.stroke();
      if (full) { ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.ellipse(x - 12, y - 10, 7, 4, -0.6, 0, TAU); ctx.fill(); }
    }
    // oil gauge
    const gx = 520, gy = 214, gw = 370, gh = 40, k = S.oil / 100;
    rr(ctx, gx - 6, gy - 6, gw + 12, gh + 12, 26); ctx.fillStyle = 'rgba(6,8,14,0.78)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,130,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    const low = S.oil < 22, blink = low && Math.sin(S.t * 14) > 0;
    const og = ctx.createLinearGradient(gx, 0, gx + gw, 0);
    og.addColorStop(0, low ? '#ff5a3a' : '#c4581c'); og.addColorStop(1, low ? '#ff9a5a' : '#ffc76b');
    if (k > 0.004) { rr(ctx, gx, gy, Math.max(gh, gw * k), gh, 20); ctx.fillStyle = og; ctx.globalAlpha = blink ? 0.55 : 1; ctx.fill(); ctx.globalAlpha = 1; }
    if (S.oilPulse > 0) { ctx.globalCompositeOperation = 'lighter'; rr(ctx, gx, gy, gw * k, gh, 20); ctx.fillStyle = `rgba(255,220,150,${S.oilPulse * 0.5})`; ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; rr(ctx, gx + 8, gy + 5, Math.max(0, gw * k - 16), 8, 4); ctx.fill();
    // lantern icon
    drawLanternIcon(ctx, gx - 34, gy + gh / 2, 1, low ? (blink ? 0.4 : 1) : 1);
    ctx.font = '900 24px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = low ? '#ffd0c0' : '#2a1406'; ctx.fillText(low ? 'OIL LOW' : 'OIL', gx + 16, gy + gh / 2 + 1);
    // relics
    S.owned.forEach((id, i) => {
      const r = RELICS.find((q) => q.id === id), x = 74 + i * 78, y = 324;
      ctx.fillStyle = 'rgba(6,8,14,0.78)'; ctx.beginPath(); ctx.arc(x, y, 32, 0, TAU); ctx.fill();
      ctx.strokeStyle = r.col; ctx.lineWidth = 3; ctx.stroke();
      drawRelicIcon(ctx, id, x, y, 0.34);
    });
    // timer
    const tt = S.phase === 'over' && S.win ? S.finishT : S.t;
    drawText(ctx, fmtTime(tt), 812, 318, 46, '#dfe7f2', '#05070c');
    ctx.font = '800 22px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(200,215,235,0.7)';
    ctx.fillText(S.boss ? 'BOSS' : S.shrinesDone < 2 ? `SHRINE ${S.shrinesDone + 1}/2` : '', 690, 320);
    // boss bar
    const b = S.boss;
    if (b && !b.dying && b.revealed) {
      const bx = 150, by = 392, bw = 760, bh = 26;
      drawText(ctx, 'THE BELL-GOLEM', 530, by - 26, 34, '#ffcf7a', '#05070c');
      rr(ctx, bx - 4, by - 4, bw + 8, bh + 8, 16); ctx.fillStyle = 'rgba(6,8,14,0.85)'; ctx.fill();
      const bk = Math.max(0, b.hp / b.max);
      const bg = ctx.createLinearGradient(bx, 0, bx + bw, 0); bg.addColorStop(0, '#7a3a12'); bg.addColorStop(1, '#ffb24d');
      rr(ctx, bx, by, Math.max(bh, bw * bk), bh, 13); ctx.fillStyle = bg; ctx.fill();
      if (b.flash > 0) { rr(ctx, bx, by, bw * bk, bh, 13); ctx.fillStyle = `rgba(255,255,255,${b.flash * 0.6})`; ctx.fill(); }
    }
    // shrine pointer when off screen
    const s = S.shrine;
    if (s && s.rung < 0) {
      const sx = s.x * Z + ox, sy = s.y * Z + oy;
      if (sx < 40 || sx > W - 40 || sy < 460 || sy > H - 280) {
        const px = clamp(sx, 80, W - 200), py = clamp(sy, 500, H - 320), a = Math.atan2(sy - py, sx - px);
        ctx.save(); ctx.translate(px, py); ctx.rotate(a); ctx.fillStyle = '#a9dcff';
        ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(-14, -20); ctx.lineTo(-6, 0); ctx.lineTo(-14, 20); ctx.closePath(); ctx.fill(); ctx.restore();
      }
    }
    // banner
    if (S.bannerT > 0 && S.phase === 'play') {
      const age = (S.banner.length ? 1 : 0) && (S.bannerT);
      const a = Math.min(1, S.bannerT / 0.4);
      ctx.globalAlpha = a;
      drawText(ctx, S.banner, 540, 1400, S.banner.length > 16 ? 62 : 74, S.bannerCol, '#05070c');
      if (S.bannerSub) drawText(ctx, S.bannerSub, 540, 1464, 40, '#dfe7f2', '#05070c');
      ctx.globalAlpha = 1; void age;
    }
    // virtual stick
    const st = S.stick;
    if (st.on && S.phase === 'play') {
      ctx.globalAlpha = st.bot ? 0.45 : 0.7;
      ctx.strokeStyle = '#dfe7f2'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(st.ox, st.oy, st.bot ? 80 : 110, 0, TAU); ctx.stroke();
      const dx = st.cx - st.ox, dy = st.cy - st.oy, d = Math.hypot(dx, dy), lim = st.bot ? 80 : 110, m = d > lim ? lim / d : 1;
      ctx.fillStyle = 'rgba(223,231,242,0.55)'; ctx.beginPath(); ctx.arc(st.ox + dx * m, st.oy + dy * m, st.bot ? 34 : 46, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (S.t < 3.5 && !game.bot && S.phase === 'play') {
      ctx.globalAlpha = Math.min(1, (3.5 - S.t) * 2);
      drawText(ctx, 'DRAG TO MOVE  ·  TAP TO ROLL', 540, 1500, 40, '#dfe7f2', '#05070c');
      ctx.globalAlpha = 1;
    }
  }
  function fmtTime(t) { const s = Math.floor(t); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function drawLanternIcon(ctx, x, y, s, a) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = a;
    ctx.strokeStyle = '#d9c3a0'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -22, 7, PI, 0); ctx.stroke();
    ctx.fillStyle = '#2a2118'; rr(ctx, -13, -18, 26, 36, 5); ctx.fill();
    ctx.fillStyle = '#ffc76b'; rr(ctx, -8, -13, 16, 26, 4); ctx.fill();
    ctx.fillStyle = '#fff4d6'; ctx.beginPath(); ctx.ellipse(0, 2, 3.5, 6, 0, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(A.glow[C_AMBER], -26, -26, 52, 52);
    ctx.restore();
  }
  function drawRelicIcon(ctx, id, x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const sword = (col) => {
      ctx.fillStyle = '#e8eef5'; ctx.beginPath(); ctx.moveTo(-8, 40); ctx.lineTo(-8, -60); ctx.lineTo(0, -80); ctx.lineTo(8, -60); ctx.lineTo(8, 40); ctx.closePath(); ctx.fill();
      ctx.fillStyle = col || '#9a8a6a'; ctx.fillRect(-30, 40, 60, 12); ctx.fillStyle = '#4a3420'; ctx.fillRect(-6, 52, 12, 30);
    };
    if (id === 'burn') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,110,40,0.8)';
      for (let i = 0; i < 4; i++) { const ox = (i - 1.5) * 16; ctx.beginPath(); ctx.moveTo(ox - 14, 30); ctx.quadraticCurveTo(ox - 20, -20, ox + Math.sin(i * 2) * 8, -70 + i * 8); ctx.quadraticCurveTo(ox + 18, -10, ox + 14, 30); ctx.fill(); }
      ctx.globalCompositeOperation = 'source-over'; sword('#ff7a3d');
    } else if (id === 'wide') {
      ctx.strokeStyle = '#ffc76b'; ctx.lineWidth = 8;
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 52, Math.sin(a) * 52); ctx.lineTo(Math.cos(a) * 80, Math.sin(a) * 80); ctx.stroke(); }
      ctx.restore(); drawLanternIcon(ctx, x, y + 2 * s, s * 1.5, 1); return;
    } else if (id === 'whirl') {
      ctx.strokeStyle = '#e9e2ff'; ctx.lineWidth = 10;
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; ctx.beginPath(); ctx.arc(0, 0, 66, a, a + 1.6); ctx.stroke();
        const ex = Math.cos(a + 1.6) * 66, ey = Math.sin(a + 1.6) * 66, ta = a + 1.6 + PI / 2;
        ctx.fillStyle = '#e9e2ff'; ctx.beginPath(); ctx.moveTo(ex + Math.cos(ta) * 20, ey + Math.sin(ta) * 20); ctx.lineTo(ex + Math.cos(ta + 2.3) * 16, ey + Math.sin(ta + 2.3) * 16); ctx.lineTo(ex + Math.cos(ta - 2.3) * 16, ey + Math.sin(ta - 2.3) * 16); ctx.fill(); }
      ctx.rotate(0.7); ctx.scale(0.6, 0.6); sword();
    } else if (id === 'ghost') {
      ctx.fillStyle = 'rgba(143,216,255,0.35)';
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(-40 + i * 22, 0, 30, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#cfefff'; ctx.beginPath(); ctx.arc(32, -6, 34, PI, 0); ctx.lineTo(66, 40);
      for (let i = 0; i < 4; i++) ctx.lineTo(57 - i * 17, i % 2 ? 40 : 28); ctx.lineTo(-2, 40); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#10202c'; ctx.beginPath(); ctx.arc(22, -8, 6, 0, TAU); ctx.arc(42, -8, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#8fd8ff'; ctx.lineWidth = 7; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-80, -20 + i * 22); ctx.lineTo(-30, -20 + i * 22); ctx.stroke(); }
    } else if (id === 'flask') {
      const g = ctx.createLinearGradient(0, -10, 0, 70); g.addColorStop(0, '#ffcf7a'); g.addColorStop(1, '#c4581c');
      ctx.fillStyle = 'rgba(220,235,255,0.25)'; ctx.beginPath(); ctx.arc(0, 26, 50, 0, TAU); ctx.fill();
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 26, 44, -0.2, PI + 0.2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#e8eef5'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 26, 50, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#e8eef5'; ctx.fillRect(-14, -50, 28, 30); ctx.fillStyle = '#6a4a2a'; ctx.fillRect(-18, -66, 36, 18);
    } else if (id === 'heart') {
      ctx.strokeStyle = 'rgba(255,230,180,0.8)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(0, -66, 40, 12, 0, 0, TAU); ctx.stroke();
      heartPath(ctx, 0, 6, 150); ctx.fillStyle = '#ff6b7e'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#3a0c14'; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.ellipse(-30, -16, 14, 8, -0.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function fitText(ctx, text, x, y, size, maxW, col) {
    ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`; const w = ctx.measureText(text).width;
    drawText(ctx, text, x, y, w > maxW ? Math.floor(size * maxW / w) : size, col, '#05070c');
  }
  function drawCards(ctx) {
    const c = S.cards, t = c.cardT;
    ctx.fillStyle = `rgba(2,4,10,${Math.min(0.72, t * 2)})`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = Math.min(1, t * 3);
    drawText(ctx, 'THE BELL OFFERS', 540, 600, 64, '#a9dcff', '#05070c');
    drawText(ctx, 'A RELIC', 540, 676, 64, '#ffffff', '#05070c');
    ctx.globalAlpha = 1;
    for (let i = 0; i < c.offers.length; i++) {
      const r = RELICS[c.offers[i]];
      const at = t - 0.12 - i * 0.08; if (at <= 0) continue;
      const e = Math.min(1, at / 0.32), ease = 1 - Math.pow(1 - e, 3);
      const chosen = c.picked === i, other = c.picked >= 0 && !chosen;
      let sc = 0.85 + 0.15 * ease; if (chosen) sc *= 1 + 0.08 * Math.min(1, c.pickT * 8);
      const x = CARD_X[i] + CARD_W / 2, y = CARD_Y + CARD_H / 2 + (1 - ease) * 160;
      ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
      ctx.globalAlpha = ease * (other ? Math.max(0.25, 1 - c.pickT * 3) : 1);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgba(r.col, chosen ? 0.35 : 0.1 + 0.05 * Math.sin(t * 4 + i));
      rr(ctx, -CARD_W / 2 - 12, -CARD_H / 2 - 12, CARD_W + 24, CARD_H + 24, 36); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      const g = ctx.createLinearGradient(0, -CARD_H / 2, 0, CARD_H / 2);
      g.addColorStop(0, '#1f2836'); g.addColorStop(0.55, '#131a25'); g.addColorStop(1, '#0a0e16');
      ctx.fillStyle = g; rr(ctx, -CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 28); ctx.fill();
      ctx.strokeStyle = r.col; ctx.lineWidth = chosen ? 7 : 4; ctx.stroke();
      // bell-arch frame
      ctx.strokeStyle = rgba(r.col, 0.35); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-110, -40); ctx.lineTo(-110, -150); ctx.arc(0, -150, 110, PI, 0); ctx.lineTo(110, -40); ctx.stroke();
      const iy = -CARD_H / 2 + 125;
      const mg = ctx.createRadialGradient(0, iy, 10, 0, iy, 92); mg.addColorStop(0, rgba(r.col, 0.35)); mg.addColorStop(1, rgba(r.col, 0.02));
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(0, iy, 92, 0, TAU); ctx.fill();
      drawRelicIcon(ctx, r.id, 0, iy, 0.8);
      fitText(ctx, r.name, 0, -CARD_H / 2 + 280, 40, CARD_W - 36, '#ffffff');
      ctx.font = '700 29px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#c9d6e6';
      ctx.fillText(r.desc[0], 0, -CARD_H / 2 + 342); ctx.fillText(r.desc[1], 0, -CARD_H / 2 + 380);
      ctx.font = '900 24px "Arial Black", Impact, sans-serif'; ctx.fillStyle = r.col; ctx.fillText('RELIC', 0, CARD_H / 2 - 48);
      if (chosen) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.max(0, 0.6 - c.pickT * 1.4); ctx.fillStyle = '#fff'; rr(ctx, -CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 28); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function drawOver(ctx) {
    const k = Math.min(1, S.overT * 1.2);
    if (S.win) {
      const d = Math.max(0, S.overT - 1.2), kk = Math.min(1, d * 1.5);
      if (kk <= 0) return;
      ctx.fillStyle = `rgba(2,4,10,${0.5 * kk})`; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = kk;
      drawText(ctx, 'THE BELL', 540, 700, 120, '#ffffff', '#05070c');
      drawText(ctx, 'FALLS SILENT', 540, 830, 110, '#ffcf7a', '#05070c');
      drawText(ctx, 'RUN ' + fmtTime(S.finishT) + '  ·  ' + S.kills + ' HOLLOWS', 540, 960, 46, '#dfe7f2', '#05070c');
      if (S.overT > 2.4 && !game.bot) drawText(ctx, 'TAP TO RUN AGAIN', 540, 1120, 52, '#a9dcff', '#05070c');
      ctx.globalAlpha = 1; return;
    }
    ctx.fillStyle = `rgba(2,3,8,${0.78 * k})`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = k;
    drawText(ctx, 'YOUR LANTERN', 540, 760, 104, '#ffffff', '#05070c');
    drawText(ctx, 'WENT OUT', 540, 880, 110, '#ff6b7a', '#05070c');
    drawText(ctx, 'SURVIVED ' + fmtTime(S.t) + '  ·  ' + S.kills + ' HOLLOWS', 540, 1010, 44, '#ffd36b', '#05070c');
    if (S.overT > 1.2) drawText(ctx, 'TAP TO RELIGHT', 540, 1170, 56, '#a9dcff', '#05070c');
    ctx.globalAlpha = 1;
  }

  // live keyboard movement
  if (!REC_MODE) {
    window.addEventListener('keydown', (e) => { if (S) S.keys[e.key] = true; if (e.key === ' ' || e.key.startsWith('Arrow')) e.preventDefault(); });
    window.addEventListener('keyup', (e) => { if (S) S.keys[e.key] = false; });
  }
  window.__gloam = game;
  Juice.runGame(game);
})();
