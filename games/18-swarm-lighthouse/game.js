// Swarm Lighthouse — original prototype. You are a lighthouse on a rock in a stormy night sea.
// The beam spins on its own; drag to steer it. Glowing sea creatures swarm in from every edge and
// burn while they sit in the light. Their light motes fly home as XP; each level = pick 1 of 3 powers.
// All art is drawn procedurally at load time (sprite sheets in offscreen canvases); no external assets.
(function () {
  'use strict';
  const { W, H, makeRng, drawText, sfx } = Juice;
  const TAU = Math.PI * 2, PI = Math.PI;
  const CX = 540, CY = 1095;        // rock centre (what the swarm goes for)
  const LX = 540, LY = 892;         // lantern = beam origin
  const RX = 150, RY = 92;          // rock hit ellipse
  const MAXE = 1500, MAXP = 1500, MAXM = 900, MAXN = 40, MAXB = 40, NRAIN = 260, SEC = 24;
  const T_JELLY = 0, T_EEL = 1, T_CRAB = 2, T_BROOD = 3;
  const TYPE = [
    { hp: 26, spd: 58, r: 26, sc: 1, dmg: 7, xp: 1, col: 0, armor: 1, anim: 1.1, parts: 9 },
    { hp: 13, spd: 128, r: 20, sc: 1, dmg: 5, xp: 1, col: 1, armor: 1, anim: 1.6, parts: 7 },
    { hp: 60, spd: 76, r: 28, sc: 1, dmg: 11, xp: 2, col: 2, armor: 0.7, anim: 2.2, parts: 11 },
    { hp: 420, spd: 36, r: 54, sc: 1.9, dmg: 30, xp: 10, col: 3, armor: 1, anim: 0.7, parts: 34 },
  ];
  // particle colours: cyan, magenta, violet, pink, amber, white, red, foam
  const PCOL = ['#59f3ff', '#ff4fd8', '#a678ff', '#ff7ae0', '#ffc36b', '#ffffff', '#ff5a6a', '#bfeaff'];
  const BEAMCOL = [[255, 178, 84], [255, 79, 168], [255, 224, 122], [69, 232, 255]];
  const UP = [
    { id: 'twin', name: 'TWIN BEAM', desc: ['A second beam', 'fires behind you'], max: 1, col: '#ffc36b' },
    { id: 'wide', name: 'WIDER CONE', desc: ['+35% beam', 'width'], max: 4, col: '#ffd98a' },
    { id: 'prism', name: 'PRISM SPLIT', desc: ['Beam splits into', '3 colors'], max: 2, col: '#ff6bd5' },
    { id: 'nova', name: 'PULSE NOVA', desc: ['Ring blast every', 'few seconds'], max: 3, col: '#59f3ff' },
    { id: 'spin', name: 'FASTER SPIN', desc: ['+30% beam', 'rotation speed'], max: 3, col: '#9effd8' },
    { id: 'chain', name: 'CHAIN LIGHTNING', desc: ['Burning foes', 'arc to neighbors'], max: 3, col: '#8fb8ff' },
    { id: 'hot', name: 'HOTTER LENS', desc: ['+30% beam', 'damage'], max: 5, col: '#ff9f5a' },
    { id: 'reach', name: 'LONG REACH', desc: ['+18% beam', 'range'], max: 2, col: '#ffe9b0' },
    { id: 'mend', name: 'STONE MEND', desc: ['Heal 50% and', '+20 max HP'], max: 9, col: '#7dffa0' },
  ];
  const UPI = {}; UP.forEach((u, i) => { UPI[u.id] = i; });
  const CARD_W = 300, CARD_H = 500, CARD_Y = 770, CARD_X = [40, 390, 740];

  let R, RR, S, ASSETS = null;

  // ======================================================================================
  // assets (built once)
  // ======================================================================================
  function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

  function glowSprite(hex, size, core) {
    const c = cv(size, size), x = c.getContext('2d'), h = size / 2;
    const g = x.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, core ? '#ffffff' : rgba(hex, 1)); g.addColorStop(0.18, rgba(hex, 0.95));
    g.addColorStop(0.45, rgba(hex, 0.35)); g.addColorStop(1, rgba(hex, 0));
    x.fillStyle = g; x.fillRect(0, 0, size, size); return c;
  }

  function makeBeams() {
    const SW = 512, SH = 512, half = 256, N = SW * SH;
    const I = new Float32Array(N), C = new Float32Array(N);
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
      const xx = x + 0.5, yy = y + 0.5 - half, idx = y * SW + x;
      const r = Math.sqrt(xx * xx + yy * yy) / SW; if (r >= 1) continue;
      const u = Math.abs(yy) / (xx * 0.5);
      const ang = Math.exp(-u * u * 2.3) + 0.5 * Math.exp(-u * u * 26);
      const rad = Math.pow(1 - r, 1.1) * Math.min(1, r * 16);
      const streak = 0.86 + 0.14 * Math.sin(u * 15.0 + 0.7) * Math.sin(u * 4.3 + r * 9 + 2.1);
      I[idx] = Math.min(1, ang * rad * streak * 0.66);
      C[idx] = Math.exp(-u * u * 30) * Math.pow(1 - r, 2);
    }
    return BEAMCOL.map((col) => {
      const c = cv(SW, SH), x = c.getContext('2d'), id = x.createImageData(SW, SH), d = id.data;
      for (let i = 0; i < N; i++) {
        const k = Math.min(0.75, C[i] * 0.9);
        d[i * 4] = col[0] * (1 - k) + 255 * k; d[i * 4 + 1] = col[1] * (1 - k) + 255 * k; d[i * 4 + 2] = col[2] * (1 - k) + 255 * k;
        d[i * 4 + 3] = I[i] * 255;
      }
      x.putImageData(id, 0, 0); return c;
    });
  }

  // creature sheets: 8 frames side by side, creature faces +x
  function sheet(fw, fh, drawFrame) {
    const c = cv(fw * 8, fh), x = c.getContext('2d');
    const hot = cv(fw * 8, fh), hx = hot.getContext('2d');
    for (let k = 0; k < 8; k++) {
      x.save(); x.translate(k * fw + fw / 2, fh / 2); drawFrame(x, (k / 8) * TAU, false); x.restore();
      hx.save(); hx.translate(k * fw + fw / 2, fh / 2); drawFrame(hx, (k / 8) * TAU, true); hx.restore();
    } hx.globalCompositeOperation = 'source-atop';
    hx.globalAlpha = 0.9; hx.fillStyle = '#ffb35c'; hx.fillRect(0, 0, hot.width, hot.height);
    return { img: c, hot, fw, fh };
  }
  function halo(x, r, hex, a) {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, rgba(hex, a)); g.addColorStop(0.5, rgba(hex, a * 0.4)); g.addColorStop(1, rgba(hex, 0));
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill();
  }
  function jellyFrame(hex, inner) {
    return (x, p, bare) => {
      if (!bare) halo(x, 58, hex, 0.32);
      const s = Math.sin(p), bx = 10;
      // tentacles trailing behind (-x)
      x.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const oy = -17 + i * 6.8; x.beginPath(); x.moveTo(bx - 6, oy);
        for (let j = 1; j <= 6; j++) x.lineTo(bx - 6 - j * 7.5, oy * (1 - j * 0.06) + Math.sin(p * 1 + j * 0.9 + i) * (2 + j * 1.3));
        x.strokeStyle = rgba(hex, 0.55); x.lineWidth = 3 - i % 2; x.stroke();
      }
      const rx = 21 * (1 + 0.13 * s), ry = 29 * (1 - 0.09 * s);
      const g = x.createRadialGradient(bx + 4, 0, 2, bx, 0, ry);
      g.addColorStop(0, rgba(inner, 0.95)); g.addColorStop(0.35, rgba(hex, 0.8)); g.addColorStop(0.8, rgba(hex, 0.45)); g.addColorStop(1, rgba(hex, 0.15));
      x.fillStyle = g; x.beginPath(); x.ellipse(bx, 0, rx, ry, 0, -PI / 2, PI / 2);
      x.quadraticCurveTo(bx - 9, 0, bx, -ry); x.fill();
      x.strokeStyle = rgba('#ffffff', 0.7); x.lineWidth = 2; x.beginPath(); x.ellipse(bx, 0, rx, ry, 0, -PI / 2, PI / 2); x.stroke();
      x.fillStyle = '#ffffff';
      for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(bx + 6, -10 + i * 10, 2.4, 0, TAU); x.fill(); }
    };
  }
  function eelFrame(x, p, bare) {
    const hex = '#ff4fd8', n = 15, pts = [];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), px = -62 + u * 124;
      const amp = 2 + 11 * (1 - u);
      pts.push([px, Math.sin(p + u * 7.5) * amp]);
    }
    x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    if (!bare) { x.strokeStyle = rgba(hex, 0.18); x.lineWidth = 30; x.stroke(); x.strokeStyle = rgba(hex, 0.3); x.lineWidth = 18; x.stroke(); }
    // body polygon
    const top = [], bot = [];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), [a, b] = pts[i], [a2, b2] = pts[Math.min(n - 1, i + 1)], [a0, b0] = pts[Math.max(0, i - 1)];
      let tx = a2 - a0, ty = b2 - b0; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const w = 1.5 + 7.5 * Math.pow(Math.sin(PI * Math.min(0.92, u * 0.9 + 0.08)), 0.6);
      top.push([a - ty * w, b + tx * w]); bot.push([a + ty * w, b - tx * w]);
    }
    const g = x.createLinearGradient(0, -10, 0, 10);
    g.addColorStop(0, '#ffb3f0'); g.addColorStop(0.5, '#ff4fd8'); g.addColorStop(1, '#8a1c8f');
    x.fillStyle = g; x.beginPath(); top.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    for (let i = n - 1; i >= 0; i--) x.lineTo(bot[i][0], bot[i][1]); x.closePath(); x.fill();
    x.fillStyle = '#fff4c9';
    for (let i = 2; i < n - 1; i += 2) { x.beginPath(); x.arc(pts[i][0], pts[i][1], 2.2, 0, TAU); x.fill(); }
    const [hx, hy] = pts[n - 1];
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(hx - 4, hy - 4, 2.6, 0, TAU); x.arc(hx - 4, hy + 4, 2.6, 0, TAU); x.fill();
  }
  function crabFrame(x, p, bare) {
    const hex = '#a678ff';
    if (!bare) halo(x, 56, hex, 0.3);
    x.lineCap = 'round'; x.strokeStyle = '#7f5ad6'; x.lineWidth = 4;
    for (let side = -1; side <= 1; side += 2) for (let i = 0; i < 3; i++) {
      const sw = Math.sin(p + i * 2.1 + (side > 0 ? PI : 0)) * 6;
      const bx = -12 + i * 11, by = side * 20;
      x.beginPath(); x.moveTo(bx, by); x.lineTo(bx - 6 + sw, by + side * 14); x.lineTo(bx - 12 + sw, by + side * 26); x.stroke();
    }
    // claws
    for (let side = -1; side <= 1; side += 2) {
      const op = 0.35 + 0.25 * Math.sin(p * 2 + (side > 0 ? 1 : 0));
      x.strokeStyle = '#c9a8ff'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(14, side * 16); x.lineTo(30, side * 24); x.stroke();
      x.fillStyle = '#d8c2ff';
      x.beginPath(); x.moveTo(30, side * 24); x.arc(30, side * 24, 11, -op + (side > 0 ? 0.3 : -0.3), op + (side > 0 ? 0.3 : -0.3)); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(30, side * 24); x.arc(30, side * 24, 11, side * 0.9 - op * 0.6, side * 0.9 + op * 0.6); x.closePath(); x.fill();
    }
    const g = x.createRadialGradient(4, -6, 3, 0, 0, 30);
    g.addColorStop(0, '#e6d8ff'); g.addColorStop(0.45, '#8f63f0'); g.addColorStop(1, '#3a1d7a');
    x.fillStyle = g; x.beginPath();
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * TAU, sp = i % 2 ? 1 : 1.13;
      const px = Math.cos(a) * 24 * sp, py = Math.sin(a) * 28 * sp; i ? x.lineTo(px, py) : x.moveTo(px, py);
    }
    x.closePath(); x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 2; x.beginPath(); x.arc(0, 0, 14, -1.2, 1.2); x.stroke();
    x.fillStyle = '#7ffcff';
    x.beginPath(); x.arc(20, -8, 4, 0, TAU); x.arc(20, 8, 4, 0, TAU); x.fill();
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(21, -8, 1.6, 0, TAU); x.arc(21, 8, 1.6, 0, TAU); x.fill();
  }

  function makeBg() {
    const c = cv(W, H), x = c.getContext('2d'), r = makeRng(5);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#030816'); g.addColorStop(0.35, '#05182c'); g.addColorStop(0.62, '#072638'); g.addColorStop(1, '#030c1a');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    const rg = x.createRadialGradient(CX, CY, 60, CX, CY, 760);
    rg.addColorStop(0, 'rgba(30,110,120,0.35)'); rg.addColorStop(0.5, 'rgba(14,70,90,0.18)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = rg; x.fillRect(0, 0, W, H);
    // swell texture
    for (let i = 0; i < 900; i++) {
      const px = r() * W, py = r() * H, l = r.range(20, 70);
      x.strokeStyle = `rgba(${r() < 0.5 ? '90,200,210' : '20,40,70'},${r.range(0.03, 0.09)})`; x.lineWidth = r.range(1, 3);
      x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + l / 2, py - r.range(2, 7), px + l, py); x.stroke();
    }
    return c;
  }
  function makeVignette(hex, a0, a1) {
    const c = cv(W, H), x = c.getContext('2d');
    const g = x.createRadialGradient(W / 2, H * 0.55, H * 0.25, W / 2, H * 0.55, H * 0.72);
    g.addColorStop(0, rgba(hex, a0)); g.addColorStop(1, rgba(hex, a1));
    x.fillStyle = g; x.fillRect(0, 0, W, H); return c;
  }
  function makeRock() {
    const c = cv(400, 240), x = c.getContext('2d'), r = makeRng(17), cx = 200, cy = 128;
    const pts = [];
    for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU; const k = r.range(0.86, 1.08); pts.push([cx + Math.cos(a) * 170 * k, cy + Math.sin(a) * 92 * k]); }
    const g = x.createLinearGradient(0, 30, 0, 230);
    g.addColorStop(0, '#3a4652'); g.addColorStop(0.45, '#1c2731'); g.addColorStop(1, '#0a1118');
    x.fillStyle = g; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill();
    x.save(); x.clip();
    for (let i = 0; i < 14; i++) {
      const px = r.range(50, 350), py = r.range(50, 210);
      const gg = x.createRadialGradient(px, py - 8, 2, px, py, r.range(26, 52));
      gg.addColorStop(0, 'rgba(120,140,150,0.35)'); gg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gg; x.fillRect(0, 0, 400, 240);
    }
    x.strokeStyle = 'rgba(0,0,0,0.45)'; x.lineWidth = 3;
    for (let i = 0; i < 16; i++) { const px = r.range(40, 360), py = r.range(60, 220); x.beginPath(); x.moveTo(px, py); x.lineTo(px + r.range(-30, 30), py + r.range(10, 30)); x.stroke(); }
    x.fillStyle = 'rgba(60,200,170,0.22)';
    for (let i = 0; i < 22; i++) { x.beginPath(); x.arc(r.range(40, 360), r.range(150, 225), r.range(3, 9), 0, TAU); x.fill(); }
    // warm rim light from the lantern
    const lg = x.createRadialGradient(cx, -20, 20, cx, -20, 220);
    lg.addColorStop(0, 'rgba(255,190,110,0.45)'); lg.addColorStop(1, 'rgba(255,190,110,0)');
    x.fillStyle = lg; x.fillRect(0, 0, 400, 240);
    x.restore();
    x.strokeStyle = 'rgba(255,210,150,0.35)'; x.lineWidth = 3; x.beginPath();
    pts.slice(13).concat([pts[0]]).forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    x.stroke();
    return c;
  }
  function makeTower() {
    const c = cv(200, 300), x = c.getContext('2d');
    const base = 282, top = 112;
    const body = () => { x.beginPath(); x.moveTo(52, base); x.lineTo(68, top); x.lineTo(132, top); x.lineTo(148, base); x.closePath(); };
    const g = x.createLinearGradient(52, 0, 148, 0);
    g.addColorStop(0, '#fff3dc'); g.addColorStop(0.45, '#d9cdb6'); g.addColorStop(1, '#6d6658');
    x.fillStyle = g; body(); x.fill();
    x.save(); body(); x.clip();
    const rg = x.createLinearGradient(52, 0, 148, 0);
    rg.addColorStop(0, '#e0525a'); rg.addColorStop(0.5, '#a3252f'); rg.addColorStop(1, '#4a1016');
    x.fillStyle = rg; x.fillRect(0, 150, 200, 30); x.fillRect(0, 220, 200, 30);
    x.fillStyle = 'rgba(40,30,20,0.7)'; x.fillRect(94, 190, 12, 20); x.fillRect(96, 128, 9, 14);
    x.restore();
    // gallery
    x.fillStyle = '#1b2430'; x.fillRect(56, 104, 88, 10);
    x.strokeStyle = '#2b3644'; x.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { x.beginPath(); x.moveTo(60 + i * 10, 104); x.lineTo(60 + i * 10, 90); x.stroke(); }
    x.beginPath(); x.moveTo(56, 90); x.lineTo(144, 90); x.stroke();
    // lantern room
    x.fillStyle = '#ffd99a'; x.fillRect(74, 62, 52, 42);
    x.strokeStyle = '#1b2430'; x.lineWidth = 4; x.strokeRect(74, 62, 52, 42);
    x.beginPath(); x.moveTo(91, 62); x.lineTo(91, 104); x.moveTo(109, 62); x.lineTo(109, 104); x.stroke();
    // dome
    x.fillStyle = '#8c1f28'; x.beginPath(); x.moveTo(68, 64); x.quadraticCurveTo(100, 18, 132, 64); x.closePath(); x.fill();
    x.fillStyle = '#1b2430'; x.fillRect(98, 22, 4, 14); x.beginPath(); x.arc(100, 22, 5, 0, TAU); x.fill();
    return c;
  }

  function buildAssets() {
    const A = {};
    A.beams = makeBeams();
    A.spr = [
      sheet(132, 132, jellyFrame('#59f3ff', '#b8fbff')),
      sheet(176, 84, eelFrame),
      sheet(128, 128, crabFrame),
      sheet(132, 132, jellyFrame('#ff6bd5', '#7ffcff')),
    ];
    A.glow = PCOL.map((c) => glowSprite(c, 48, true));
    A.mote = glowSprite('#ffc36b', 40, true);
    A.lantern = glowSprite('#ffb354', 360, false);
    A.flare = glowSprite('#fff0c8', 120, true);
    A.bg = makeBg(); A.vig = makeVignette('#000008', 0, 0.82); A.red = makeVignette('#ff1030', 0, 0.6);
    A.rock = makeRock(); A.tower = makeTower();
    return A;
  }

  // ======================================================================================
  // pools
  // ======================================================================================
  function mkEnemy() { return { type: 0, x: 0, y: 0, kx: 0, ky: 0, fx: 1, fy: 0, hp: 1, mhp: 1, spd: 1, r: 1, sc: 1, ph: 0, orb: 0, heat: 0, a: 0, d: 0, novaId: -1, chainId: -1, flash: 0 }; }
  function mkPart() { return { x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, c: 0, drag: 0.9 }; }
  function mkMote() { return { x: 0, y: 0, vx: 0, vy: 0, t: 0, val: 1 }; }
  function mkNum() { return { x: 0, y: 0, life: 0, txt: '', col: '#fff', size: 36 }; }
  function mkBolt() { return { life: 0, n: 0, p: new Float32Array(96) }; }

  // ======================================================================================
  // game
  // ======================================================================================
  const BA = new Float32Array(12), BH = new Float32Array(12), BD = new Float32Array(12), BC = new Uint8Array(12);
  const TH = new Float32Array(SEC);
  const RAINX = new Float32Array(NRAIN), RAINY = new Float32Array(NRAIN), RAINS = new Float32Array(NRAIN);
  const BOLT = new Float32Array(24);

  const game = {
    music: 'arcade', moments: [],
    init(seed) {
      if (!ASSETS) ASSETS = buildAssets();
      R = makeRng(seed); RR = makeRng(seed * 7 + 3); game.moments = [];
      S = {
        seed, f: 0, t: 0, phase: 'play', hitstop: 0, shake: 0, flash: 0, rockFlash: 0,
        hp: 100, maxHp: 100, xp: 0, need: needFor(1), level: 1, kills: 0,
        lv: new Uint8Array(UP.length), ang: -PI / 2, spinK: 1,
        drag: false, px: 0, py: 0,
        E: [], nE: 0, P: [], nP: 0, M: [], nM: 0, N: [], nN: 0, B: [], nB: 0, nBeam: 1,
        spawnAcc: 0, surge: 0, nextSurge: 30,
        nova: { timer: 4, r: 0, on: false, id: 0, emCd: 0, em: false, max: 600 }, chainT: 1, chainId: 0, chainIdx: 0,
        offers: [0, 1, 2], nOffers: 3, cardT: 0, picked: -1, pickT: 0, overT: 0,
        banner: '', bannerT: 0, bannerCol: '#fff',
        sfxZap: 0, sfxPop: 0, sfxChime: 0, chimeStreak: 0, chimeGap: 0, sfxHit: 0, numCd: 0, alarm: 0,
        thunderT: 6, lightning: 0, lastEm: -99, burnLevel: 0, lowHpMoment: 0,
        bot: { think: 0, mode: 'idle', hold: 0, rest: 0.4, aim: 0, cardT: 0, choice: 0, tapped: false },
      };
      for (let i = 0; i < MAXE; i++) S.E.push(mkEnemy());
      for (let i = 0; i < MAXP; i++) S.P.push(mkPart());
      for (let i = 0; i < MAXM; i++) S.M.push(mkMote());
      for (let i = 0; i < MAXN; i++) S.N.push(mkNum());
      for (let i = 0; i < MAXB; i++) S.B.push(mkBolt());
      for (let i = 0; i < NRAIN; i++) { RAINX[i] = RR() * (W + 300); RAINY[i] = RR() * H; RAINS[i] = RR.range(0.7, 1.3); }
      recompute();
      game.cursor = { x: 540, y: 1300, visible: false, down: false };
    },
    pointer(type, x, y) {
      if (S.phase === 'cards') {
        if (type !== 'down' || S.picked >= 0 || S.cardT < 0.4) return;
        for (let i = 0; i < S.nOffers; i++) {
          if (x > CARD_X[i] && x < CARD_X[i] + CARD_W && y > CARD_Y && y < CARD_Y + CARD_H) { pick(i); return; }
        }
        return;
      }
      if (S.phase === 'over') { if (type === 'down' && S.overT > 1.2) game.init(S.seed + 1); return; }
      if (type === 'down') { S.drag = true; S.px = x; S.py = y; startHum(); }
      else if (type === 'move' && S.drag) { S.px = x; S.py = y; }
      else if (type === 'up') { S.drag = false; }
    },
    key(k) { if (S.phase === 'cards' && k >= '1' && k <= '3') pick(+k - 1); },
    state() {
      return { t: +S.t.toFixed(1), ang: +S.ang.toFixed(2), level: S.level, hp: Math.round(S.hp), maxHp: S.maxHp, enemies: S.nE, kills: S.kills, phase: S.phase,
        ups: UP.map((u, i) => (S.lv[i] ? u.id + S.lv[i] : '')).filter(Boolean).join(' ') };
    },
    update(dt) {
      S.f++;
      updRain(dt);
      S.shake *= Math.pow(0.004, dt); if (S.shake < 0.2) S.shake = 0;
      S.flash = Math.max(0, S.flash - dt * 2.2);
      S.lightning = Math.max(0, S.lightning - dt * 2.5);
      S.bannerT = Math.max(0, S.bannerT - dt);
      if (game.bot) bot(dt);
      updHum();
      if (S.phase === 'cards') {
        S.cardT += dt;
        if (S.picked >= 0) { S.pickT += dt; if (S.pickT > 0.42) finishPick(); }
        return;
      }
      if (S.phase === 'over') {
        S.overT += dt; updParts(dt); updNums(dt);
        if (game.bot && S.overT > 3.5) game.init(S.seed + 1);
        return;
      }
      if (S.hitstop > 0) { S.hitstop -= dt; return; }
      S.t += dt;
      S.rockFlash = Math.max(0, S.rockFlash - dt * 3);
      storm(dt);
      spawn(dt);
      aimBeam(dt);
      buildBeams();
      updEnemies(dt);
      updChain(dt);
      updNova(dt);
      updMotes(dt);
      updParts(dt);
      updNums(dt);
      for (let i = 0; i < S.nB; i++) { S.B[i].life -= dt; if (S.B[i].life <= 0) { const b = S.B[i]; S.B[i] = S.B[S.nB - 1]; S.B[S.nB - 1] = b; S.nB--; i--; } }
      S.hp = Math.min(S.maxHp, S.hp + dt * 0.7);
      if (S.hp < S.maxHp * 0.3) {
        S.alarm -= dt; if (S.alarm <= 0) { S.alarm = 0.8; sfx('bounce', 0, 0.35); }
        if (S.f - S.lowHpMoment > 120) { S.lowHpMoment = S.f; game.moments.push({ frame: S.f, kind: 'lowhp', hp: Math.round(S.hp), t: +S.t.toFixed(1), score: 9 }); }
      }
      if (S.xp >= S.need && S.phase === 'play' && S.t - S.lastEm > 2.6) levelUp();
    },
    render(ctx) { render(ctx); },
  };

  function needFor(lv) { return Math.round(6 + lv * 5 + lv * lv * 0.9); }
  function recompute() {
    const L = S.lv;
    S.cone = 0.13 * (1 + 0.35 * L[UPI.wide]);
    S.range = 760 * (1 + 0.18 * L[UPI.reach]);
    S.dps = 70 * (1 + 0.3 * L[UPI.hot]);
    S.spin = 1.45 * (1 + 0.3 * L[UPI.spin]);
    const nv = L[UPI.nova];
    S.novaInt = [0, 6.5, 5.5, 4.5][nv]; S.novaDmg = [0, 45, 65, 90][nv]; S.novaMax = [0, 560, 680, 800][nv];
    const ch = L[UPI.chain];
    S.chainCd = [0, 0.7, 0.5, 0.34][ch]; S.chainJumps = [0, 3, 5, 7][ch]; S.chainDmg = [0, 22, 30, 40][ch];
  }
  const hpMul = () => 1 + S.t / 32 + (S.t / 75) * (S.t / 75);

  // ---------- spawning ----------
  function spawnAt(type, ang, extra) {
    if (S.nE >= MAXE) return;
    const e = S.E[S.nE++], T = TYPE[type];
    const c = Math.cos(ang), s = Math.sin(ang);
    const tx = c > 0 ? (W + 70 - CX) / c : c < 0 ? (-70 - CX) / c : 1e9;
    const ty = s > 0 ? (H + 70 - CY) / s : s < 0 ? (-70 - CY) / s : 1e9;
    const k = Math.min(tx, ty) + (extra || 0);
    e.type = type; e.x = CX + c * k; e.y = CY + s * k; e.kx = 0; e.ky = 0; e.fx = -c; e.fy = -s;
    e.mhp = e.hp = T.hp * hpMul(); e.spd = T.spd * R.range(0.88, 1.12); e.r = T.r; e.sc = T.sc;
    e.ph = R(); e.orb = R.range(-0.35, 0.35); e.heat = 0; e.novaId = -1; e.chainId = -1; e.flash = 0; e.d = k; e.a = 0;
  }
  function pickType() {
    const t = S.t, r = R();
    if (t > 40 && r < 0.012 + t * 0.00012) return T_BROOD;
    if (t > 16 && r < 0.3) return T_CRAB;
    if (t > 7 && r < 0.58) return T_EEL;
    return T_JELLY;
  }
  function spawn(dt) {
    const t = S.t;
    const late = t > 60 ? t - 60 : 0;
    const rate = 2.4 + t * 0.17 + (t * t) / 300 + (late * late) / 90;
    S.spawnAcc += rate * dt;
    while (S.spawnAcc >= 1) { S.spawnAcc -= 1; spawnAt(pickType(), R() * TAU, R() * 60); }
    if (t >= S.nextSurge) {
      S.surge++; S.nextSurge += 30;
      const n = 26 + S.surge * 34, a0 = R() * TAU;
      for (let i = 0; i < n; i++) {
        const r = R();
        spawnAt(r < 0.45 ? T_EEL : r < 0.75 ? T_JELLY : T_CRAB, a0 + (i / n) * TAU, R() * 90);
      }
      for (let i = 0; i < S.surge; i++) spawnAt(T_BROOD, a0 + (i / S.surge) * TAU + 0.5, 20);
      banner('THE SWARM SURGES!', '#ff6bd5', 2.2);
      sfx('whoosh', 0, 0.8); sfx('boom', 1, 0.5); S.shake += 8;
      game.moments.push({ frame: S.f, kind: 'surge', n, t: +t.toFixed(1), score: 5 });
    }
  }
  function banner(txt, col, dur) { S.banner = txt; S.bannerCol = col; S.bannerT = dur; }

  // ---------- beam ----------
  function wrap(a) { return a - TAU * Math.round(a / TAU); }
  function aimBeam(dt) {
    if (S.drag) {
      const target = Math.atan2(S.py - LY, S.px - LX);
      const d = wrap(target - S.ang), mx = 10 * dt;
      S.ang += d > mx ? mx : d < -mx ? -mx : d; S.spinK = 0;
    } else {
      S.spinK = Math.min(1, S.spinK + dt * 2.5);
      S.ang += S.spin * S.spinK * dt;
    }
    S.ang = wrap(S.ang);
  }
  function buildBeams() {
    const twin = S.lv[UPI.twin] > 0, pr = S.lv[UPI.prism];
    let n = 0;
    const nb = twin ? 2 : 1;
    for (let b = 0; b < nb; b++) {
      const base = S.ang + b * PI;
      if (pr) {
        const sp = pr > 1 ? 0.5 : 0.4;
        for (let k = -1; k <= 1; k++) { BA[n] = wrap(base + k * sp); BH[n] = S.cone * (pr > 1 ? 0.9 : 0.78); BD[n] = S.dps * (pr > 1 ? 0.95 : 0.8); BC[n] = k + 2; n++; }
      } else { BA[n] = base; BH[n] = S.cone; BD[n] = S.dps; BC[n] = 0; n++; }
    }
    S.nBeam = n;
  }

  // ---------- enemies ----------
  function updEnemies(dt) {
    const range = S.range, nb = S.nBeam, kd = Math.pow(0.02, dt);
    let burning = 0;
    for (let i = 0; i < S.nE; i++) {
      const e = S.E[i], T = TYPE[e.type];
      const dx = CX - e.x, dy = CY - e.y, d = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / d, uy = dy / d;
      e.ph += dt * T.anim; if (e.ph > 1) e.ph -= 1;
      let sp = e.spd;
      if (e.type === T_JELLY || e.type === T_BROOD) sp *= 0.5 + 0.9 * Math.max(0, Math.sin(e.ph * TAU));
      const side = e.orb * Math.min(1, d / 500) + (e.type === T_EEL ? Math.sin(e.ph * TAU) * 0.45 : 0);
      const vx = ux * sp - uy * sp * side, vy = uy * sp + ux * sp * side;
      e.x += (vx + e.kx) * dt; e.y += (vy + e.ky) * dt; e.kx *= kd; e.ky *= kd;
      const vl = Math.sqrt(vx * vx + vy * vy) || 1; e.fx = vx / vl; e.fy = vy / vl; e.d = d;
      e.flash = Math.max(0, e.flash - dt * 6);
      const rx = (e.x - CX) / RX, ry = (e.y - CY) / RY;
      if (rx * rx + ry * ry < 1) { hitRock(e); kill(i, false); i--; continue; }
      const lx = e.x - LX, ly = e.y - LY, dl = Math.sqrt(lx * lx + ly * ly);
      const a = Math.atan2(ly, lx); e.a = a;
      let burn = 0;
      if (dl < range + e.r) {
        const far = dl > range * 0.55 ? 1 - 0.5 * (dl - range * 0.55) / (range * 0.45) : 1;
        const ang = e.r / (dl > 40 ? dl : 40);
        for (let b = 0; b < nb; b++) {
          let df = a - BA[b]; df -= TAU * Math.round(df / TAU); if (df < 0) df = -df;
          const tol = BH[b] + ang;
          if (df < tol) burn += BD[b] * (1 - 0.45 * df / tol) * far;
        }
      }
      if (burn > 0) {
        e.hp -= burn * dt * T.armor; e.heat = Math.min(1, e.heat + dt * 7); burning++;
        if (e.hp <= 0) { kill(i, true); i--; continue; }
      } else e.heat = Math.max(0, e.heat - dt * 2.5);
    }
    S.burnLevel = burning;
    if (burning > 0) {
      S.sfxZap -= dt;
      if (S.sfxZap <= 0) { S.sfxZap = 0.09; sfx('grain', R.int(0, 6), Math.min(0.55, 0.18 + burning * 0.02)); }
    }
  }
  function hitRock(e) {
    const T = TYPE[e.type];
    S.hp -= T.dmg; S.rockFlash = 1; S.shake += 3 + T.dmg * 0.5;
    burst(e.x, e.y, 10, 520, 7, 0.5, 6);
    burst(e.x, e.y, 6, 300, 10, 0.6, T.col);
    S.sfxHit -= 1; if (S.sfxHit < -2 || S.f % 4 === 0) { sfx('hit', 0, 0.55); S.sfxHit = 0; }
    if (e.type === T_BROOD) S.hitstop = 0.06;
    if (S.hp <= 0) gameOver();
  }
  function kill(i, reward) {
    const e = S.E[i], T = TYPE[e.type];
    if (reward) {
      S.kills++;
      const many = S.nP > MAXP * 0.6;
      burst(e.x, e.y, many ? (T.parts >> 2) + 1 : T.parts, 420 * e.sc, 9 * e.sc, 0.7, T.col);
      burst(e.x, e.y, many ? 1 : 4, 260, 7, 0.5, 4);
      for (let k = 0; k < T.xp; k++) addMote(e.x, e.y);
      S.sfxPop -= 1;
      if (S.sfxPop <= 0) { S.sfxPop = 3; sfx('pop', e.type === T_EEL ? 7 : e.type === T_CRAB ? 2 : 4 + R.int(0, 3), 0.42); }
      if (e.type === T_BROOD) {
        S.hitstop = Math.max(S.hitstop, 0.05); S.shake += 10; S.flash = Math.max(S.flash, 0.25);
        burst(e.x, e.y, 30, 700, 12, 1.0, 5); sfx('boom', 2, 0.6);
        addNum(e.x, e.y - 40, 'x' + T.xp, '#ffd36b', 54);
      } else if (e.type === T_CRAB && S.nE < 160) addNum(e.x, e.y - 20, '' + Math.round(e.mhp), '#ffd9a0', 32);
    }
    S.E[i] = S.E[S.nE - 1]; S.E[S.nE - 1] = e; S.nE--;
  }

  // ---------- chain lightning ----------
  function updChain(dt) {
    if (!S.lv[UPI.chain] || S.nE < 2) return;
    S.chainT -= dt; if (S.chainT > 0) return;
    S.chainT = S.chainCd;
    let src = -1;
    for (let k = 0; k < S.nE; k++) { const j = (S.chainIdx + k) % S.nE; if (S.E[j].heat > 0.6) { src = j; break; } }
    if (src < 0) return;
    S.chainIdx = src + 1;
    const id = ++S.chainId;
    let x = S.E[src].x, y = S.E[src].y; S.E[src].chainId = id;
    let n = 0; BOLT[n++] = x; BOLT[n++] = y;
    const dmg = S.chainDmg * (1 + S.t / 80);
    for (let j = 0; j < S.chainJumps; j++) {
      let best = -1, bd = 260 * 260;
      for (let k = 0; k < S.nE; k++) {
        const e = S.E[k]; if (e.chainId === id) continue;
        const dx = e.x - x, dy = e.y - y, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = k; }
      }
      if (best < 0) break;
      const e = S.E[best]; e.chainId = id; e.flash = 1;
      x = e.x; y = e.y; BOLT[n++] = x; BOLT[n++] = y;
      e.hp -= dmg;
      if (S.numCd <= 0 && j < 3) addNum(x, y - 24, '' + Math.round(dmg), '#bfe0ff', 34);
      if (e.hp <= 0) kill(best, true);
    }
    if (n < 4 || S.nB >= MAXB) return;
    const b = S.B[S.nB++]; b.life = 0.18; let m = 0;
    for (let s = 0; s + 2 < n; s += 2) {
      const x0 = BOLT[s], y0 = BOLT[s + 1], x1 = BOLT[s + 2], y1 = BOLT[s + 3];
      const px = -(y1 - y0), py = x1 - x0, l = Math.sqrt(px * px + py * py) || 1;
      b.p[m++] = x0; b.p[m++] = y0;
      for (let q = 1; q < 4; q++) { const o = RR.range(-0.22, 0.22) * l; b.p[m++] = x0 + (x1 - x0) * q / 4 + px / l * o; b.p[m++] = y0 + (y1 - y0) * q / 4 + py / l * o; }
      if (m > 88) break;
    }
    b.p[m++] = BOLT[n - 2]; b.p[m++] = BOLT[n - 1]; b.n = m;
    sfx('snap', 0, 0.38);
  }

  // ---------- pulse nova ----------
  function fireNova(emergency) {
    const N = S.nova;
    N.id++; N.r = 0; N.on = true; N.timer = S.novaInt; N.em = !!emergency; N.max = emergency ? 1300 : S.novaMax;
    S.shake += emergency ? 22 : 12; S.hitstop = emergency ? 0.12 : 0.05; S.flash = Math.max(S.flash, emergency ? 0.9 : 0.45);
    sfx('boom', 0, 0.9); sfx('whoosh', 0, 0.7); if (emergency) sfx('lantern', 3, 0.8);
    burst(LX, LY, 26, 900, 10, 0.7, 0); burst(LX, LY, 14, 600, 12, 0.6, 5);
    if (emergency) banner('PULSE NOVA!', '#59f3ff', 1.6);
    game.moments.push({ frame: S.f, kind: emergency ? 'last-light' : 'nova', t: +S.t.toFixed(1), hp: Math.round(S.hp), enemies: S.nE, score: emergency ? 12 : 3 });
  }
  function updNova(dt) {
    const N = S.nova;
    N.emCd -= dt;
    if (S.lv[UPI.nova]) {
      N.timer -= dt;
      if (N.timer <= 0) fireNova(false);
      else if (S.hp < S.maxHp * 0.2 && N.emCd <= 0) { N.emCd = 9; S.lastEm = S.t; fireNova(true); }
    }
    if (!N.on) return;
    N.r += 1500 * dt;
    const r0 = N.r - 150, dmg = S.novaDmg * (N.em ? 3 : 1) * (1 + S.t / 45);
    let shown = 0;
    for (let i = 0; i < S.nE; i++) {
      const e = S.E[i];
      if (e.novaId === N.id) continue;
      const dx = e.x - CX, dy = e.y - CY, d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (d < N.r && d > r0) {
        e.novaId = N.id; e.hp -= dmg; e.flash = 0.7;
        const kb = (N.em ? 900 : 420) * (1 - d / 1400); e.kx += dx / d * kb; e.ky += dy / d * kb;
        if (shown < 2 && S.numCd <= 0) { addNum(e.x, e.y - 20, '' + Math.round(dmg), '#9ff8ff', 36); shown++; }
        if (e.hp <= 0) { kill(i, true); i--; }
      }
    }
    if (N.r > N.max) N.on = false;
  }

  // ---------- motes / xp ----------
  function addMote(x, y) {
    if (S.nM >= MAXM) { S.M[S.kills % S.nM].val++; return; }
    const m = S.M[S.nM++], a = R() * TAU, s = R.range(120, 360);
    m.x = x; m.y = y; m.vx = Math.cos(a) * s; m.vy = Math.sin(a) * s; m.t = 0; m.val = 1;
  }
  function updMotes(dt) {
    S.chimeGap += dt; S.sfxChime -= dt;
    const damp = Math.pow(0.08, dt);
    for (let i = 0; i < S.nM; i++) {
      const m = S.M[i]; m.t += dt;
      if (m.t > 0.28) {
        const dx = LX - m.x, dy = LY - m.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        if (d < 40) {
          S.xp += m.val;
          if (S.sfxChime <= 0) { S.sfxChime = 0.07; if (S.chimeGap > 0.6) S.chimeStreak = 0; S.chimeStreak++; sfx('chime', S.chimeStreak % 12, 0.3); }
          S.chimeGap = 0;
          S.M[i] = S.M[S.nM - 1]; S.M[S.nM - 1] = m; S.nM--; i--; continue;
        }
        const acc = 2400 + m.t * 3000;
        m.vx = m.vx * damp + dx / d * acc * dt; m.vy = m.vy * damp + dy / d * acc * dt;
      } else { m.vx *= Math.pow(0.02, dt); m.vy *= Math.pow(0.02, dt); }
      m.x += m.vx * dt; m.y += m.vy * dt;
    }
  }
  function levelUp() {
    S.xp -= S.need; S.level++; S.need = needFor(S.level);
    // offer three distinct upgrades
    const cand = [];
    for (let i = 0; i < UP.length; i++) if (S.lv[i] < UP[i].max && (UP[i].id !== 'prism' || S.level >= 7)) cand.push(i);
    const W8 = cand.map((i) => {
      const id = UP[i].id;
      if (id === 'mend') return S.hp < S.maxHp * 0.55 ? 1.6 : 0.45;
      if ((id === 'nova' || id === 'prism' || id === 'twin') && !S.lv[i]) return 1.5;
      return 1;
    });
    S.nOffers = 0;
    while (S.nOffers < 3 && cand.length) {
      let tot = 0; for (const w of W8) tot += w;
      let r = R() * tot, k = 0; while (k < W8.length - 1 && r > W8[k]) { r -= W8[k]; k++; }
      S.offers[S.nOffers++] = cand[k]; cand.splice(k, 1); W8.splice(k, 1);
    }
    if (!S.nOffers) return;
    S.phase = 'cards'; S.cardT = 0; S.picked = -1; S.pickT = 0; S.drag = false;
    S.flash = 0.22;
    sfx('win', 0, 0.75); sfx('lantern', 1, 0.5);
    S.bot.cardT = 0; S.bot.tapped = false; S.bot.choice = botChoice();
    game.moments.push({ frame: S.f, kind: 'levelup', level: S.level, t: +S.t.toFixed(1), score: 4 });
  }
  function pick(i) {
    if (i >= S.nOffers || S.picked >= 0) return;
    S.picked = i; S.pickT = 0; sfx('combo', 6, 0.6); sfx('click', 0, 0.6);
  }
  function finishPick() {
    const u = S.offers[S.picked], id = UP[u].id;
    S.lv[u]++;
    if (id === 'mend') { S.maxHp += 20; S.hp = Math.min(S.maxHp, S.hp + S.maxHp * 0.5); }
    if (id === 'nova' && S.lv[u] === 1) S.nova.timer = 0.8;
    recompute();
    S.phase = 'play'; S.hitstop = 0;
    banner(UP[u].name + (S.lv[u] > 1 ? ' ' + S.lv[u] : '') + '!', UP[u].col, 1.3);
    game.moments.push({ frame: S.f, kind: 'pick', up: id, lv: S.lv[u], t: +S.t.toFixed(1) });
  }
  function gameOver() {
    S.hp = 0; S.phase = 'over'; S.overT = 0; S.shake += 30; S.flash = 1;
    burst(LX, LY, 60, 900, 14, 1.2, 4);
    sfx('lose', 0, 0.9); sfx('boom', 4, 0.8);
    game.moments.push({ frame: S.f, kind: 'dead', t: +S.t.toFixed(1), kills: S.kills });
  }

  // ---------- particles / numbers ----------
  function burst(x, y, n, speed, size, life, c) {
    for (let i = 0; i < n && S.nP < MAXP; i++) {
      const p = S.P[S.nP++], a = RR() * TAU, s = RR.range(speed * 0.25, speed);
      p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s;
      p.max = p.life = RR.range(life * 0.5, life); p.size = RR.range(size * 0.5, size); p.c = c; p.drag = 0.9;
    }
  }
  function updParts(dt) {
    const L = S.P;
    for (let i = 0; i < S.nP; i++) {
      const p = L[i]; p.life -= dt;
      if (p.life <= 0) { L[i] = L[S.nP - 1]; L[S.nP - 1] = p; S.nP--; i--; continue; }
      const d = Math.pow(p.drag, dt * 60); p.vx *= d; p.vy *= d; p.x += p.vx * dt; p.y += p.vy * dt;
    }
  }
  function addNum(x, y, txt, col, size) {
    if (S.nN >= MAXN || S.numCd > 0) return;
    S.numCd = 0.12;
    const n = S.N[S.nN++]; n.x = x; n.y = y; n.txt = txt; n.col = col; n.size = size; n.life = 0.75;
  }
  function updNums(dt) {
    S.numCd -= dt;
    for (let i = 0; i < S.nN; i++) {
      const n = S.N[i]; n.life -= dt; n.y -= 70 * dt;
      if (n.life <= 0) { S.N[i] = S.N[S.nN - 1]; S.N[S.nN - 1] = n; S.nN--; i--; }
    }
  }
  function updRain(dt) {
    for (let i = 0; i < NRAIN; i++) {
      RAINY[i] += 1700 * RAINS[i] * dt; RAINX[i] -= 330 * RAINS[i] * dt;
      if (RAINY[i] > H + 40) { RAINY[i] = -40 - RR() * 200; RAINX[i] = RR() * (W + 300); }
    }
  }
  function storm(dt) {
    S.thunderT -= dt;
    if (S.thunderT <= 0) {
      S.thunderT = R.range(8, 14); S.lightning = 1; sfx('boom', 5, 0.32);
      S.boltX = R.range(120, 960); S.boltSeed = R.int(1, 99999);
    }
  }

  // ---------- live-mode beam hum (WebAudio, live only; Reel audio uses sfx events) ----------
  let hum = null;
  function startHum() {
    if (hum || Juice.REC_MODE || !(window.AudioContext || window.webkitAudioContext)) return;
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const g = ac.createGain(); g.gain.value = 0;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
      for (const f of [55, 82.6, 110.4]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); }
      lp.connect(g).connect(ac.destination); hum = { ac, g, lp };
    } catch (e) { hum = null; }
  }
  function updHum() {
    if (!hum) return;
    const k = S.phase === 'play' ? Math.min(1, 0.25 + S.burnLevel * 0.03) : 0.05;
    hum.g.gain.setTargetAtTime(0.035 * k, hum.ac.currentTime, 0.1);
    hum.lp.frequency.setTargetAtTime(260 + 700 * k, hum.ac.currentTime, 0.1);
  }

  // ======================================================================================
  // bot: steers toward the thickest threat, then lets the beam spin; picks cards by priority
  // ======================================================================================
  const PRIO = { prism: 10, twin: 9.2, nova: 8.6, wide: 7, chain: 6.6, hot: 6.2, spin: 5, reach: 4.2, mend: 2 };
  function botChoice() {
    let best = 0, bs = -1;
    for (let i = 0; i < S.nOffers; i++) {
      const id = UP[S.offers[i]].id;
      let s = PRIO[id] - S.lv[S.offers[i]] * (id === 'nova' ? 3 : 0.8);
      if (id === 'mend' && S.hp < S.maxHp * 0.5) s = 9.5;
      if (s > bs) { bs = s; best = i; }
    }
    return best;
  }
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (S.phase === 'cards') {
      b.cardT += dt; c.visible = true;
      const tx = CARD_X[b.choice] + CARD_W / 2 + 40, ty = CARD_Y + CARD_H * 0.3;
      const k = Math.min(1, dt * 7); c.x += (tx - c.x) * k; c.y += (ty - c.y) * k;
      if (b.cardT > 0.95 && !b.tapped) { c.down = true; }
      if (b.cardT > 1.05 && !b.tapped) { b.tapped = true; game.pointer('down', tx, ty); game.pointer('up', tx, ty); c.down = false; }
      return;
    }
    if (S.phase !== 'play') { c.visible = false; c.down = false; b.mode = 'idle'; return; }
    b.think -= dt;
    if (b.think <= 0) {
      b.think = 0.32;
      TH.fill(0);
      for (let i = 0; i < S.nE; i++) {
        const e = S.E[i]; if (e.d > 760) continue;
        let w = 1 - e.d / 800; w *= w; if (e.type === T_BROOD) w *= 4; else if (e.type === T_CRAB) w *= 1.5;
        let s = Math.floor(((e.a + TAU) % TAU) / TAU * SEC); if (s >= SEC) s = SEC - 1; TH[s] += w;
      }
      const twin = S.lv[UPI.twin] > 0;
      let best = 0, bs = -1;
      for (let s = 0; s < SEC; s++) {
        let sc = TH[s] + 0.5 * (TH[(s + 1) % SEC] + TH[(s + SEC - 1) % SEC]);
        if (twin) { const o = (s + SEC / 2) % SEC; sc += TH[o] + 0.5 * (TH[(o + 1) % SEC] + TH[(o + SEC - 1) % SEC]); }
        if (sc > bs) { bs = sc; best = s; }
      }
      b.score = bs; b.aim = ((best + 0.5) / SEC) * TAU + R.range(-0.08, 0.08);
    }
    if (b.mode === 'drag') {
      b.hold -= dt;
      const cur = Math.atan2(c.y - LY, c.x - LX), na = cur + wrap(b.aim - cur) * Math.min(1, dt * 6);
      c.x = LX + Math.cos(na) * 330; c.y = LY + Math.sin(na) * 330;
      game.pointer('move', c.x, c.y);
      if (b.hold <= 0) { game.pointer('up', c.x, c.y); c.down = false; c.visible = false; b.mode = 'idle'; b.rest = R.range(0.35, 0.9); }
    } else {
      b.rest -= dt;
      if (b.rest <= 0 && b.score > 0.7) {
        b.mode = 'drag'; b.hold = R.range(0.9, 1.7);
        c.x = LX + Math.cos(S.ang) * 330; c.y = LY + Math.sin(S.ang) * 330; c.visible = true; c.down = true;
        game.pointer('down', c.x, c.y);
      }
    }
  }

  // ======================================================================================
  // render
  // ======================================================================================
  function fmtTime(t) { const s = Math.floor(t); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function fitText(ctx, text, x, y, size, maxW, color) {
    ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
    const w = ctx.measureText(text).width; if (w > maxW) size = Math.floor(size * maxW / w);
    drawText(ctx, text, x, y, size, color);
  }

  function render(ctx) {
    const A = ASSETS, rt = S.f / 60;
    const sk = Math.min(40, S.shake);
    const ox = sk ? Math.sin(rt * 91.7) * sk + Math.sin(rt * 37.1) * sk * 0.5 : 0;
    const oy = sk ? Math.cos(rt * 83.3) * sk + Math.sin(rt * 29.9) * sk * 0.5 : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(A.bg, 0, 0);
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    drawWaves(ctx, rt);
    drawRock(ctx, rt);
    drawEnemies(ctx, ox, oy);
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    drawMotes(ctx);
    ctx.drawImage(A.tower, LX - 100, CY - 5 - 282);
    drawBeams(ctx, ox, oy, rt);
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    drawFx(ctx, rt);
    drawRain(ctx);
    drawNums(ctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (S.lightning > 0) drawLightning(ctx);
    ctx.drawImage(A.vig, 0, 0);
    const low = S.hp < S.maxHp * 0.35 && S.phase !== 'cards';
    if (low || S.rockFlash > 0) {
      ctx.globalAlpha = Math.min(0.8, (low ? 0.3 + 0.2 * Math.sin(rt * 7) : 0) + S.rockFlash * 0.3);
      ctx.drawImage(A.red, 0, 0); ctx.globalAlpha = 1;
    }
    if (S.flash > 0) {
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = `rgba(255,220,170,${Math.min(0.5, S.flash * 0.45)})`;
      ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
    }
    drawHud(ctx, rt);
    if (S.phase === 'play' && S.bannerT > 0) {
      const age = (S.banner.length ? 1 : 0) * S.bannerT;
      const s = age > 1.0 ? 1 : 1;
      ctx.globalAlpha = Math.min(1, S.bannerT / 0.3);
      fitText(ctx, S.banner, 540, 640, 76 * s, 940, S.bannerCol); ctx.globalAlpha = 1;
    }
    if (S.phase === 'play' && S.t < 4.5 && S.level === 1) {
      ctx.globalAlpha = Math.min(1, (4.5 - S.t) / 0.6) * (0.75 + 0.25 * Math.sin(rt * 5));
      drawText(ctx, 'DRAG TO AIM THE BEAM', 540, 1440, 54, '#ffe3b0'); ctx.globalAlpha = 1;
    }
    if (S.phase === 'cards') drawCards(ctx, rt);
    if (S.phase === 'over') drawOver(ctx);
  }

  function drawWaves(ctx, rt) {
    ctx.lineWidth = 3;
    for (let row = 0; row < 19; row++) {
      const y0 = row * 108 + ((rt * 16) % 108) - 40;
      ctx.strokeStyle = row % 3 ? 'rgba(110,220,230,0.06)' : 'rgba(150,235,245,0.1)';
      ctx.beginPath();
      for (let x = -20; x <= W + 20; x += 45) {
        const y = y0 + Math.sin(x * 0.011 + rt * 1.3 + row * 1.7) * 13 + Math.sin(x * 0.031 - rt * 2.1 + row) * 4;
        x === -20 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  function drawRock(ctx, rt) {
    // foam rings
    for (let k = 0; k < 3; k++) {
      const ph = (rt * 0.35 + k / 3) % 1;
      ctx.strokeStyle = `rgba(190,240,255,${0.22 * (1 - ph)})`; ctx.lineWidth = 7 - ph * 5;
      ctx.beginPath(); ctx.ellipse(CX, CY + 8, 168 + ph * 70, 100 + ph * 42, 0, 0, TAU); ctx.stroke();
    }
    ctx.drawImage(ASSETS.rock, CX - 200, CY - 120);
    if (S.rockFlash > 0) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = S.rockFlash * 0.6;
      ctx.fillStyle = '#ff3040'; ctx.beginPath(); ctx.ellipse(CX, CY + 8, 160, 90, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }
  function drawEnemies(ctx, ox, oy) {
    const SP = ASSETS.spr, E = S.E, n = S.nE;
    for (let i = 0; i < n; i++) {
      const e = E[i], sh = SP[e.type], f = ((e.ph * 8) | 0) & 7, s = e.sc;
      ctx.setTransform(e.fx * s, e.fy * s, -e.fy * s, e.fx * s, e.x + ox, e.y + oy);
      ctx.drawImage(sh.img, f * sh.fw, 0, sh.fw, sh.fh, -sh.fw / 2, -sh.fh / 2, sh.fw, sh.fh);
    }
    for (let i = 0; i < n; i++) {
      const e = E[i], h = e.heat > e.flash ? e.heat : e.flash; if (h < 0.05) continue;
      const sh = SP[e.type], f = ((e.ph * 8) | 0) & 7, s = e.sc * (1 + h * 0.08);
      ctx.globalAlpha = h * 0.62;
      ctx.setTransform(e.fx * s, e.fy * s, -e.fy * s, e.fx * s, e.x + ox, e.y + oy);
      ctx.drawImage(sh.hot, f * sh.fw, 0, sh.fw, sh.fh, -sh.fw / 2, -sh.fh / 2, sh.fw, sh.fh);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function drawMotes(ctx) {
    ctx.globalCompositeOperation = 'lighter';
    const img = ASSETS.mote;
    for (let i = 0; i < S.nM; i++) {
      const m = S.M[i], s = 15 + (m.val > 1 ? 6 : 0);
      ctx.drawImage(img, m.x - s, m.y - s, s * 2, s * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawBeams(ctx, ox, oy, rt) {
    const A = ASSETS, n = S.phase === 'over' ? 0 : S.nBeam, rg = S.range * 1.08, sx = rg / 512;
    ctx.globalCompositeOperation = 'lighter';
    const flick = 0.92 + 0.08 * Math.sin(rt * 23) * Math.sin(rt * 7.3);
    for (let b = 0; b < n; b++) {
      const a = BA[b], c = Math.cos(a), s = Math.sin(a), img = A.beams[BC[b]];
      const sy = (rg * Math.tan(BH[b]) / 256) * 1.15;
      // wide haze
      ctx.globalAlpha = 0.26 * flick;
      ctx.setTransform(c * sx, s * sx, -s * sy * 2.4, c * sy * 2.4, LX + ox, LY + oy);
      ctx.drawImage(img, 0, -256);
      // main cone
      ctx.globalAlpha = 0.95 * flick;
      ctx.setTransform(c * sx, s * sx, -s * sy, c * sy, LX + ox, LY + oy);
      ctx.drawImage(img, 0, -256);
      // hot core
      ctx.globalAlpha = 0.55;
      ctx.setTransform(c * sx * 0.75, s * sx * 0.75, -s * sy * 0.35, c * sy * 0.35, LX + ox, LY + oy);
      ctx.drawImage(img, 0, -256);
    }
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    const pulse = 0.85 + 0.15 * Math.sin(rt * 9);
    ctx.globalAlpha = 0.75 * pulse; ctx.drawImage(A.lantern, LX - 180, LY - 180);
    ctx.globalAlpha = 1; ctx.drawImage(A.flare, LX - 60, LY - 60);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function drawFx(ctx, rt) {
    const G = ASSETS.glow;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < S.nP; i++) {
      const p = S.P[i], k = p.life / p.max, s = p.size * (0.35 + 0.65 * k);
      ctx.globalAlpha = k * 1.6 > 1 ? 1 : k * 1.6;
      ctx.drawImage(G[p.c], p.x - s * 1.6, p.y - s * 1.6, s * 3.2, s * 3.2);
    }
    ctx.globalAlpha = 1;
    // chain bolts
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (let i = 0; i < S.nB; i++) {
      const b = S.B[i], k = b.life / 0.18;
      ctx.beginPath(); ctx.moveTo(b.p[0], b.p[1]);
      for (let j = 2; j < b.n; j += 2) ctx.lineTo(b.p[j], b.p[j + 1]);
      ctx.strokeStyle = `rgba(120,170,255,${0.35 * k})`; ctx.lineWidth = 16; ctx.stroke();
      ctx.strokeStyle = `rgba(230,245,255,${k})`; ctx.lineWidth = 4; ctx.stroke();
    }
    // nova ring
    const N = S.nova;
    if (N.on) {
      const k = 1 - N.r / N.max;
      ctx.strokeStyle = `rgba(89,243,255,${0.16 * k})`; ctx.lineWidth = 120; ctx.beginPath(); ctx.arc(CX, CY, Math.max(1, N.r - 60), 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(160,250,255,${0.5 * k})`; ctx.lineWidth = 34; ctx.beginPath(); ctx.arc(CX, CY, N.r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${0.95 * k})`; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(CX, CY, N.r + 10, 0, TAU); ctx.stroke();
      if (N.r < 400) { ctx.fillStyle = `rgba(200,250,255,${0.25 * (1 - N.r / 400)})`; ctx.beginPath(); ctx.arc(CX, CY, N.r, 0, TAU); ctx.fill(); }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawRain(ctx) {
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(170,200,230,0.16)';
    ctx.beginPath();
    for (let i = 0; i < NRAIN; i++) { const x = RAINX[i], y = RAINY[i], l = 30 * RAINS[i]; ctx.moveTo(x, y); ctx.lineTo(x + l * 0.19, y - l); }
    ctx.stroke();
    // drops caught in the beam glitter warm
    if (S.phase === 'over') return;
    ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,215,150,0.55)';
    ctx.beginPath();
    const rg = S.range;
    for (let i = 0; i < NRAIN; i++) {
      const lx = RAINX[i] - LX, ly = RAINY[i] - LY, d2 = lx * lx + ly * ly; if (d2 > rg * rg || d2 < 900) continue;
      const a = Math.atan2(ly, lx);
      for (let b = 0; b < S.nBeam; b++) {
        let df = a - BA[b]; df -= TAU * Math.round(df / TAU);
        if (df < BH[b] * 1.2 && df > -BH[b] * 1.2) { const l = 34 * RAINS[i]; ctx.moveTo(RAINX[i], RAINY[i]); ctx.lineTo(RAINX[i] + l * 0.19, RAINY[i] - l); break; }
      }
    }
    ctx.stroke(); ctx.globalCompositeOperation = 'source-over';
  }
  function drawNums(ctx) {
    for (let i = 0; i < S.nN; i++) {
      const n = S.N[i], age = 0.75 - n.life, pop = age < 0.1 ? 0.6 + age * 4 : 1;
      ctx.globalAlpha = Math.min(1, n.life / 0.3);
      drawText(ctx, n.txt, n.x, n.y, n.size * pop, n.col, 'rgba(0,0,0,0.8)');
    }
    ctx.globalAlpha = 1;
  }
  function drawLightning(ctx) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(150,190,255,${0.22 * S.lightning})`; ctx.fillRect(0, 0, W, H);
    if (S.lightning > 0.55) {
      const r = makeRng(S.boltSeed); let x = S.boltX, y = 0;
      ctx.strokeStyle = `rgba(220,235,255,${S.lightning})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y);
      while (y < 520) { x += r.range(-50, 50); y += r.range(30, 70); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawHud(ctx, rt) {
    // top: level pill, timer, swarm count; xp bar
    ctx.fillStyle = 'rgba(4,12,26,0.72)'; rr(ctx, 40, 212, 210, 78, 39); ctx.fill();
    ctx.strokeStyle = 'rgba(255,195,107,0.8)'; ctx.lineWidth = 3; ctx.stroke();
    drawText(ctx, 'LV ' + S.level, 145, 252, 48, '#ffc36b');
    drawText(ctx, fmtTime(S.t), 540, 250, 72, '#ffffff');
    ctx.fillStyle = 'rgba(4,12,26,0.72)'; rr(ctx, 790, 212, 250, 78, 39); ctx.fill();
    ctx.strokeStyle = 'rgba(255,107,213,0.8)'; ctx.stroke();
    ctx.font = '800 24px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ff9fe6';
    ctx.fillText('SWARM', 818, 251);
    drawText(ctx, '' + S.nE, 978, 252, 46, '#ffffff', '#000', 'center');
    // xp bar
    const bx = 40, by = 312, bw = 1000, bh = 26, k = Math.min(1, S.xp / S.need);
    ctx.fillStyle = 'rgba(4,12,26,0.8)'; rr(ctx, bx, by, bw, bh, 13); ctx.fill();
    if (k > 0) {
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0); g.addColorStop(0, '#ff8a3d'); g.addColorStop(1, '#ffe08a');
      ctx.fillStyle = g; rr(ctx, bx + 3, by + 3, Math.max(20, (bw - 6) * k), bh - 6, 10); ctx.fill();
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.5 + 0.3 * Math.sin(rt * 6);
      ctx.drawImage(ASSETS.flare, bx + (bw - 6) * k - 40, by + bh / 2 - 40, 80, 80);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    ctx.strokeStyle = 'rgba(255,220,160,0.5)'; ctx.lineWidth = 2; rr(ctx, bx, by, bw, bh, 13); ctx.stroke();
    // owned upgrades row
    let ix = 72;
    for (let i = 0; i < UP.length; i++) {
      if (!S.lv[i] || UP[i].id === 'mend') continue;
      ctx.fillStyle = 'rgba(4,12,26,0.75)'; ctx.beginPath(); ctx.arc(ix, 388, 30, 0, TAU); ctx.fill();
      ctx.strokeStyle = UP[i].col; ctx.lineWidth = 2.5; ctx.stroke();
      drawIcon(ctx, UP[i].id, ix, 388, 0.32);
      for (let p = 0; p < S.lv[i]; p++) { ctx.fillStyle = UP[i].col; ctx.beginPath(); ctx.arc(ix - (S.lv[i] - 1) * 6 + p * 12, 428, 4, 0, TAU); ctx.fill(); }
      ix += 74;
    }
    // rock hp bar (bottom, clear of the right-side Reel buttons)
    const hx = 110, hy = 1596, hw = 740, hh = 34, hk = Math.max(0, S.hp / S.maxHp);
    ctx.fillStyle = 'rgba(4,12,26,0.8)'; rr(ctx, hx, hy, hw, hh, 17); ctx.fill();
    const low = hk < 0.35;
    const g2 = ctx.createLinearGradient(hx, 0, hx + hw, 0);
    if (low) { g2.addColorStop(0, '#ff2a4a'); g2.addColorStop(1, '#ff8a5a'); } else { g2.addColorStop(0, '#2fd8b0'); g2.addColorStop(1, '#9dffd8'); }
    ctx.fillStyle = g2; if (hk > 0) { rr(ctx, hx + 4, hy + 4, Math.max(26, (hw - 8) * hk), hh - 8, 13); ctx.fill(); }
    ctx.strokeStyle = low ? `rgba(255,90,106,${0.6 + 0.4 * Math.sin(rt * 9)})` : 'rgba(160,255,220,0.55)'; ctx.lineWidth = 3; rr(ctx, hx, hy, hw, hh, 17); ctx.stroke();
    drawText(ctx, 'ROCK', hx + 4, hy - 34, 36, low ? '#ff8a96' : '#bfffe8', '#000', 'left');
    drawText(ctx, Math.ceil(S.hp) + ' / ' + S.maxHp, hx + hw - 4, hy - 34, 32, '#ffffff', '#000', 'right');
  }

  // ---------- icons (all canvas paths) ----------
  function cone(ctx, a, h, len, col, alpha) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, len);
    g.addColorStop(0, rgba('#ffffff', alpha)); g.addColorStop(0.3, rgba(col, alpha * 0.9)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, len, a - h, a + h); ctx.closePath(); ctx.fill();
  }
  function dot(ctx, r, col) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); }
  function drawIcon(ctx, id, x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    switch (id) {
      case 'twin': cone(ctx, -0.7, 0.32, 92, '#ffc36b', 1); cone(ctx, PI - 0.7, 0.32, 92, '#ffc36b', 1); dot(ctx, 14, '#fff3d6'); break;
      case 'wide': cone(ctx, -PI / 2, 0.75, 96, '#ffd98a', 1); dot(ctx, 14, '#fff3d6'); break;
      case 'prism': {
        const cols = ['#ff4fa8', '#ffe07a', '#45e8ff'];
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(-90, 10); ctx.lineTo(-24, 10); ctx.stroke();
        cols.forEach((c, i) => { ctx.strokeStyle = c; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(18, 8); ctx.lineTo(92, -36 + i * 40); ctx.stroke(); });
        ctx.fillStyle = 'rgba(200,240,255,0.35)'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(0, -46); ctx.lineTo(42, 34); ctx.lineTo(-42, 34); ctx.closePath(); ctx.fill(); ctx.stroke();
        break;
      }
      case 'nova':
        for (let k = 3; k >= 1; k--) { ctx.strokeStyle = rgba('#59f3ff', 0.3 + 0.25 * (3 - k)); ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(0, 0, k * 28, 0, TAU); ctx.stroke(); }
        dot(ctx, 14, '#ffffff'); break;
      case 'spin':
        cone(ctx, -0.4, 0.3, 80, '#9effd8', 0.9);
        ctx.strokeStyle = '#9effd8'; ctx.lineWidth = 11; ctx.beginPath(); ctx.arc(0, 0, 70, 0.4, PI * 1.7); ctx.stroke();
        ctx.fillStyle = '#9effd8'; ctx.save(); ctx.rotate(PI * 1.7); ctx.beginPath(); ctx.moveTo(52, -6); ctx.lineTo(90, -6); ctx.lineTo(70, 24); ctx.closePath(); ctx.fill(); ctx.restore();
        dot(ctx, 13, '#ffffff'); break;
      case 'chain':
        ctx.strokeStyle = 'rgba(120,170,255,0.5)'; ctx.lineWidth = 26;
        ctx.beginPath(); ctx.moveTo(-80, -50); ctx.lineTo(-20, -10); ctx.lineTo(-30, 18); ctx.lineTo(30, 10); ctx.lineTo(20, 40); ctx.lineTo(80, 60); ctx.stroke();
        ctx.strokeStyle = '#eaf4ff'; ctx.lineWidth = 9; ctx.stroke();
        for (const [px, py] of [[-80, -50], [80, 60]]) { ctx.fillStyle = '#8fb8ff'; ctx.beginPath(); ctx.arc(px, py, 15, 0, TAU); ctx.fill(); }
        break;
      case 'hot':
        ctx.strokeStyle = '#ff9f5a'; ctx.lineWidth = 10;
        for (let k = 0; k < 8; k++) { const a = k * PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 50, Math.sin(a) * 50); ctx.lineTo(Math.cos(a) * 84, Math.sin(a) * 84); ctx.stroke(); }
        { const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 40); g.addColorStop(0, '#fff'); g.addColorStop(0.5, '#ffd08a'); g.addColorStop(1, '#ff7a3d'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 40, 0, TAU); ctx.fill(); }
        break;
      case 'reach':
        cone(ctx, -PI / 4, 0.14, 130, '#ffe9b0', 1);
        ctx.save(); ctx.rotate(-PI / 4); ctx.fillStyle = '#ffe9b0'; ctx.beginPath(); ctx.moveTo(100, -22); ctx.lineTo(134, 0); ctx.lineTo(100, 22); ctx.closePath(); ctx.fill(); ctx.restore();
        ctx.translate(-36, 36); dot(ctx, 14, '#fff3d6'); break;
      case 'mend':
        ctx.fillStyle = '#41505e'; ctx.beginPath(); ctx.ellipse(0, 30, 80, 40, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#7dffa0'; ctx.fillRect(-14, -78, 28, 88); ctx.fillRect(-44, -48, 88, 28);
        break;
    }
    ctx.restore();
  }

  function drawCards(ctx, rt) {
    const t = S.cardT;
    ctx.fillStyle = `rgba(2,6,16,${Math.min(0.74, t * 3)})`; ctx.fillRect(0, 0, W, H);
    const ts = t < 0.15 ? 0.5 + t / 0.15 * 0.6 : t < 0.25 ? 1.1 - (t - 0.15) : 1;
    ctx.save(); ctx.translate(540, 640); ctx.scale(ts, ts);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6; ctx.drawImage(ASSETS.lantern, -260, -170, 520, 340);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    drawText(ctx, 'LEVEL UP!', 0, 0, 104, '#ffd36b');
    ctx.restore();
    ctx.font = '800 32px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(220,235,255,0.9)'; ctx.fillText('CHOOSE ONE POWER', 540, 718);
    for (let i = 0; i < S.nOffers; i++) {
      const u = UP[S.offers[i]], lvl = S.lv[S.offers[i]];
      const at = t - 0.08 - i * 0.07; if (at <= 0) continue;
      const e = Math.min(1, at / 0.3), ease = 1 - Math.pow(1 - e, 3);
      const chosen = S.picked === i, other = S.picked >= 0 && !chosen;
      let sc = 0.85 + 0.15 * ease; if (chosen) sc *= 1 + 0.08 * Math.min(1, S.pickT * 8);
      const x = CARD_X[i] + CARD_W / 2, y = CARD_Y + CARD_H / 2 + (1 - ease) * 160;
      ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
      ctx.globalAlpha = ease * (other ? Math.max(0.25, 1 - S.pickT * 3) : 1);
      // outer glow
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgba(u.col, chosen ? 0.35 : 0.12 + 0.06 * Math.sin(rt * 4 + i));
      rr(ctx, -CARD_W / 2 - 12, -CARD_H / 2 - 12, CARD_W + 24, CARD_H + 24, 38); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      const g = ctx.createLinearGradient(0, -CARD_H / 2, 0, CARD_H / 2);
      g.addColorStop(0, '#173452'); g.addColorStop(0.55, '#0d1d33'); g.addColorStop(1, '#081222');
      ctx.fillStyle = g; rr(ctx, -CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 30); ctx.fill();
      ctx.strokeStyle = u.col; ctx.lineWidth = chosen ? 7 : 4; ctx.stroke();
      // icon medallion
      const iy = -CARD_H / 2 + 125;
      const mg = ctx.createRadialGradient(0, iy, 10, 0, iy, 92);
      mg.addColorStop(0, rgba(u.col, 0.4)); mg.addColorStop(1, rgba(u.col, 0.04));
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(0, iy, 92, 0, TAU); ctx.fill();
      ctx.strokeStyle = rgba(u.col, 0.6); ctx.lineWidth = 3; ctx.stroke();
      drawIcon(ctx, u.id, 0, iy, 0.78);
      fitText(ctx, u.name, 0, -CARD_H / 2 + 272, 40, CARD_W - 36, '#ffffff');
      ctx.font = '700 29px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#c9dcf2';
      ctx.fillText(u.desc[0], 0, -CARD_H / 2 + 334); ctx.fillText(u.desc[1], 0, -CARD_H / 2 + 372);
      // level pips
      const py = CARD_H / 2 - 52, pm = Math.min(u.max, 5);
      if (u.id !== 'mend') {
        for (let p = 0; p < pm; p++) {
          const px = (p - (pm - 1) / 2) * 34;
          ctx.fillStyle = p < lvl ? u.col : p === lvl ? '#ffffff' : 'rgba(255,255,255,0.15)';
          ctx.beginPath(); ctx.arc(px, py, p === lvl ? 11 : 9, 0, TAU); ctx.fill();
        }
        if (lvl === 0) { ctx.font = '900 24px "Arial Black", Impact, sans-serif'; ctx.fillStyle = u.col; ctx.fillText('NEW', 0, py - 40); }
      } else { ctx.font = '900 24px "Arial Black", Impact, sans-serif'; ctx.fillStyle = u.col; ctx.fillText('+' + 20 + ' MAX HP', 0, py); }
      if (chosen) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.max(0, 0.6 - S.pickT * 1.4);
        ctx.fillStyle = '#ffffff'; rr(ctx, -CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 30); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function drawOver(ctx) {
    const k = Math.min(1, S.overT * 1.5);
    ctx.fillStyle = `rgba(2,4,10,${0.7 * k})`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = k;
    drawText(ctx, 'THE LIGHT', 540, 760, 110, '#ffffff');
    drawText(ctx, 'WENT OUT', 540, 880, 110, '#ff6b7a');
    drawText(ctx, 'SURVIVED ' + fmtTime(S.t) + '  ·  ' + S.kills + ' BURNED', 540, 1010, 44, '#ffd36b');
    if (S.overT > 1.2) drawText(ctx, 'TAP TO RELIGHT', 540, 1180, 56, '#bfefff');
    ctx.globalAlpha = 1;
  }

  window.__swarm = game;
  Juice.runGame(game);
})();
