// Loamhold: original idle/incremental prototype. A side-view ant farm: ants dig their own tunnels, haul food
// from the grass down to the queen, and the colony grows from one ant to a city of a thousand.
// You tap to place chambers (nursery, pantry, fungus garden, drill to crystals / water) and buy upgrades.
// Everything is drawn procedurally (offscreen canvases built at load); no external assets.
(function () {
  'use strict';
  const { W, H, makeRng, sfx, REC_MODE } = Juice;
  const TAU = Math.PI * 2, PI = Math.PI;
  const GY = 404, SY0 = 372, SY1 = 1600, SHH = SY1 - SY0;
  const ENTX = 540;
  const MAXA = 1500, MAXN = 4000, MAXPJ = 40, MAXPT = 1600, MAXNUM = 40, MAXEGG = 320, NITEM = 15, NRAIN = 260;
  const TR = 13, SEG = 24, FLOODMAX = 250, PANEL_Y = 1588;
  const CT = [
    { id: 'nursery', name: 'NURSERY', icon: 'egg', col: '#ff9fb8', dark: '#6e2440', rx: 72, ry: 40, house: 80, base: 25, grow: 1.55, work: 10 },
    { id: 'pantry', name: 'PANTRY', icon: 'pantry', col: '#ffc75a', dark: '#6e4410', rx: 68, ry: 38, house: 45, base: 40, grow: 1.6, work: 11 },
    { id: 'fungus', name: 'FUNGUS', icon: 'fungus', col: '#74f5c8', dark: '#145545', rx: 76, ry: 42, house: 30, base: 70, grow: 1.7, work: 14 },
    { id: 'drill', name: 'DRILL', icon: 'drill', col: '#c0a2ff', dark: '#3a2678', rx: 0, ry: 0, house: 0, base: 90, grow: 1.9, work: 0 },
  ];
  const UPG = [
    { id: 'speed', name: 'SPEED', icon: 'speed', col: '#8fe3ff', base: 30, grow: 2.1, max: 10 },
    { id: 'load', name: 'LOAD', icon: 'load', col: '#ffd36b', base: 45, grow: 2.25, max: 10 },
    { id: 'brood', name: 'BROOD', icon: 'brood', col: '#ff9fb8', base: 160, grow: 3.1, max: 4 },
  ];
  const ROCKS = [[205, 770, 44], [858, 930, 56], [392, 1175, 40], [735, 1395, 50], [118, 1295, 42], [610, 820, 30]];
  // pockets: kind 0 = crystal geode, 1 = water pocket
  const POCKETS = [[892, 1222, 50, 0], [176, 990, 44, 1], [302, 1448, 48, 0], [660, 1120, 44, 1], [532, 1352, 42, 0], [948, 640, 36, 1]];
  const MILES = [10, 25, 50, 100, 250, 500, 1000];
  const BB = (i) => [34 + i * 256, 1606, 244, 156];
  const UB = (i) => [34 + i * 340, 1780, 328, 110];
  const PAL = ['#5f3c24', '#d2a468', '#bb8350', '#a1603c', '#7a5f4c', '#ffd06a', '#ff4d5e', '#7fd35a', '#7cc8ff', '#ffffff', '#7dffd2', '#c9a6ff', '#fff3e0', '#ffb25a', '#3b2416'];

  // ---- node graph (tree rooted at the entrance) ----
  const NX = new Float32Array(MAXN), NY = new Float32Array(MAXN), ND = new Float32Array(MAXN);
  const NP = new Int16Array(MAXN), NC = new Int16Array(MAXN);
  // ---- ants (structure of arrays, pooled) ----
  const AX = new Float32Array(MAXA), AY = new Float32Array(MAXA), ARX = new Float32Array(MAXA), ARY = new Float32Array(MAXA);
  const AANG = new Float32Array(MAXA), AEA = new Float32Array(MAXA), ADX = new Float32Array(MAXA), ADY = new Float32Array(MAXA);
  const AU = new Float32Array(MAXA), AL = new Float32Array(MAXA), AGX = new Float32Array(MAXA), AGY = new Float32Array(MAXA);
  const ATM = new Float32Array(MAXA), ASP = new Float32Array(MAXA), ALN = new Float32Array(MAXA), APH = new Float32Array(MAXA);
  const AA = new Int16Array(MAXA), AB = new Int16Array(MAXA), ATG = new Int16Array(MAXA), AREF = new Int16Array(MAXA);
  const AMODE = new Uint8Array(MAXA), AJOB = new Uint8Array(MAXA), AST = new Uint8Array(MAXA), ACAR = new Uint8Array(MAXA), ASK = new Uint8Array(MAXA), AHUNT = new Uint8Array(MAXA);
  // ---- particles ----
  const PX = new Float32Array(MAXPT), PY = new Float32Array(MAXPT), PVX = new Float32Array(MAXPT), PVY = new Float32Array(MAXPT);
  const PL = new Float32Array(MAXPT), PM = new Float32Array(MAXPT), PS = new Float32Array(MAXPT), PG = new Float32Array(MAXPT);
  const PC = new Uint8Array(MAXPT), PADD = new Uint8Array(MAXPT);
  // ---- floating numbers ----
  const NUX = new Float32Array(MAXNUM), NUY = new Float32Array(MAXNUM), NUL = new Float32Array(MAXNUM), NUS = new Float32Array(MAXNUM);
  const NUT = new Array(MAXNUM).fill(''), NUC = new Array(MAXNUM).fill('#fff');
  // ---- eggs ----
  const EX = new Float32Array(MAXEGG), EY = new Float32Array(MAXEGG), ET = new Float32Array(MAXEGG), EC = new Int16Array(MAXEGG);
  // ---- rain ----
  const RNX = new Float32Array(NRAIN), RNY = new Float32Array(NRAIN), RNS = new Float32Array(NRAIN);

  // modes / states
  const M_EDGE = 0, M_FREE = 1, M_SURF = 2, M_WAIT = 3;
  const ST_ASSIGN = 0, F_UP = 1, F_OUT = 2, F_PICK = 3, F_BACK = 4, F_DOWN = 5, F_IN = 6, F_DROP = 7, F_RET = 8;
  const D_TO = 10, D_AT = 11, D_STROKE = 12, D_UP = 13, D_DUMP = 14, D_DUMPED = 15, D_BACK = 16;
  const S_PAT = 20, S_IDLE = 21, S_HUNT = 22, S_FIGHT = 23, S_STRIKE = 24, W_GO = 30, W_WAIT = 31;

  let R, RR, S, A = null, BND = null;

  // =====================================================================================
  // assets
  // =====================================================================================
  function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
  function baseGround(x) { return GY + 3.5 * Math.sin(x * 0.013 + 0.5) + 2.5 * Math.sin(x * 0.037 + 2); }
  function glowSprite(hex, size, k = 1) {
    const c = cv(size, size), x = c.getContext('2d'), h = size / 2;
    const g = x.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, rgba(hex, 0.9 * k)); g.addColorStop(0.3, rgba(hex, 0.45 * k)); g.addColorStop(0.65, rgba(hex, 0.12 * k)); g.addColorStop(1, rgba(hex, 0));
    x.fillStyle = g; x.fillRect(0, 0, size, size); return c;
  }

  function buildAssets() {
    const rn = makeRng(4242);
    // strata boundaries per column (world y), 4 boundaries between 5 layers
    BND = [0, 1, 2, 3].map((l) => {
      const a = new Float32Array(W), base = [474, 712, 990, 1262][l], p1 = rn() * 6, p2 = rn() * 6;
      for (let x = 0; x < W; x++) a[x] = base + 13 * Math.sin(x * 0.009 + p1) + 7 * Math.sin(x * 0.027 + p2) + 3 * Math.sin(x * 0.081 + p1 * 2);
      return a;
    });
    const GWD = 24, gw = Math.ceil(W / GWD) + 3, gh = Math.ceil(SHH / GWD) + 3, vn = new Float32Array(gw * gh);
    for (let i = 0; i < vn.length; i++) vn[i] = rn();
    const vno = (px, py) => {
      const gx = px / GWD, gy = py / GWD, fx = gx - (gx | 0), fy = gy - (gy | 0), ix = (gx | 0) % (gw - 2), iy = (gy | 0) % (gh - 2);
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), o = iy * gw + ix;
      const a = vn[o] + (vn[o + 1] - vn[o]) * sx, b = vn[o + gw] + (vn[o + gw + 1] - vn[o + gw]) * sx;
      return a + (b - a) * sy;
    };
    const LC = [[104, 68, 42], [214, 168, 108], [190, 134, 84], [160, 96, 62], [116, 92, 76]];
    const TC0 = [78, 48, 30], TC1 = [36, 22, 15];
    const soil = cv(W, SHH), sx = soil.getContext('2d'), sid = sx.createImageData(W, SHH), sd = sid.data;
    const tun = cv(W, SHH), tx = tun.getContext('2d'), tid = tx.createImageData(W, SHH), td = tid.data;
    for (let py = 0; py < SHH; py++) {
      const wy = SY0 + py, dep = (wy - GY) / (SY1 - GY);
      for (let px = 0; px < W; px++) {
        const o = (py * W + px) * 4;
        const n1 = vno(px, py), n2 = vno(px * 2.7 + 300, py * 2.7), sp = rn();
        // tunnel interior
        {
          let k = Math.min(1, Math.max(0, dep));
          const sh = 0.82 + n1 * 0.22 + (sp - 0.5) * 0.1;
          let band = 1;
          for (let l = 0; l < 4; l++) if (Math.abs(wy - BND[l][px]) < 2.5) band = 0.82;
          td[o] = (TC0[0] + (TC1[0] - TC0[0]) * k) * sh * band; td[o + 1] = (TC0[1] + (TC1[1] - TC0[1]) * k) * sh * band; td[o + 2] = (TC0[2] + (TC1[2] - TC0[2]) * k) * sh * band; td[o + 3] = 255;
        }
        const g = baseGround(px);
        if (wy < g - 1) { sd[o + 3] = 0; continue; }
        let l = 0; while (l < 4 && wy > BND[l][px]) l++;
        let r = LC[l][0], gg = LC[l][1], b = LC[l][2];
        if (l > 0) { const d = wy - BND[l - 1][px]; if (d < 7) { const k = 0.5 + d / 14; r = LC[l - 1][0] * (1 - k) + r * k; gg = LC[l - 1][1] * (1 - k) + gg * k; b = LC[l - 1][2] * (1 - k) + b * k; } }
        if (l < 4) { const d = BND[l][px] - wy; if (d < 7) { const k = 0.5 + d / 14; const q = LC[l + 1]; r = q[0] * (1 - k) + r * k; gg = q[1] * (1 - k) + gg * k; b = q[2] * (1 - k) + b * k; } }
        let sh = (0.84 + n1 * 0.2 + n2 * 0.1 + (sp - 0.5) * 0.09) * (1 - dep * 0.26);
        if (sp > 0.986) sh *= 1.22; else if (sp < 0.012) sh *= 0.7;
        // layered streaks inside each stratum
        sh *= 1 + 0.035 * Math.sin(wy * 0.21 + n1 * 6);
        const top = wy - g; if (top < 10) sh *= 0.72 + top * 0.028;
        sd[o] = Math.min(255, r * sh); sd[o + 1] = Math.min(255, gg * sh); sd[o + 2] = Math.min(255, b * sh); sd[o + 3] = 255;
      }
    }
    sx.putImageData(sid, 0, 0); tx.putImageData(tid, 0, 0);
    // pebbles
    for (let i = 0; i < 360; i++) {
      const px = rn() * W, wy = GY + 50 + rn() * (SY1 - GY - 60), r = 2 + rn() * rn() * 9;
      const c = rn() < 0.5 ? [150, 138, 124] : [92, 76, 62];
      sx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.85)`; sx.beginPath(); sx.ellipse(px, wy - SY0, r * 1.3, r, rn() * PI, 0, TAU); sx.fill();
      sx.fillStyle = 'rgba(255,240,220,0.25)'; sx.beginPath(); sx.ellipse(px - r * 0.3, wy - SY0 - r * 0.35, r * 0.6, r * 0.35, 0, 0, TAU); sx.fill();
    }
    // roots in the topsoil
    sx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      let px = 30 + rn() * (W - 60); if (Math.abs(px - ENTX) < 60) px += 120;
      let py = baseGround(px) - SY0, a = PI / 2 + (rn() - 0.5) * 0.6, w = 3.2;
      sx.strokeStyle = 'rgba(58,36,20,0.85)';
      for (let s = 0; s < 14 + rn() * 14; s++) {
        const nx = px + Math.cos(a) * 6, ny = py + Math.sin(a) * 6;
        sx.lineWidth = w; sx.beginPath(); sx.moveTo(px, py); sx.lineTo(nx, ny); sx.stroke();
        px = nx; py = ny; a += (rn() - 0.5) * 0.5; w = Math.max(0.8, w * 0.93);
        if (rn() < 0.12) { sx.lineWidth = w * 0.6; sx.beginPath(); sx.moveTo(px, py); sx.lineTo(px + (rn() - 0.5) * 30, py + 8 + rn() * 14); sx.stroke(); }
      }
    }
    // fossils
    for (const [fx, fy] of [[470, 1490], [985, 1100], [92, 1555]]) {
      sx.save(); sx.translate(fx, fy - SY0); sx.strokeStyle = 'rgba(235,220,190,0.55)'; sx.lineWidth = 2.2; sx.beginPath();
      for (let k = 0; k < 60; k++) { const t = k / 60 * 4 * PI, r = 2 + t * 2.1; const X = Math.cos(t) * r, Y = Math.sin(t) * r; k ? sx.lineTo(X, Y) : sx.moveTo(X, Y); }
      sx.stroke(); sx.restore();
    }
    // rocks
    for (const [rx, ry, rr] of ROCKS) {
      sx.save(); sx.translate(rx, ry - SY0);
      const g = sx.createRadialGradient(-rr * 0.35, -rr * 0.4, rr * 0.1, 0, 0, rr * 1.1);
      g.addColorStop(0, '#b9b1a6'); g.addColorStop(0.55, '#7f776e'); g.addColorStop(1, '#3f3a35');
      sx.fillStyle = 'rgba(30,20,12,0.35)'; sx.beginPath(); sx.ellipse(4, 6, rr * 1.12, rr * 0.92, 0.2, 0, TAU); sx.fill();
      sx.fillStyle = g; sx.beginPath();
      for (let k = 0; k <= 12; k++) { const t = k / 12 * TAU, r = rr * (0.88 + 0.12 * Math.sin(k * 2.7 + rx)); const X = Math.cos(t) * r * 1.12, Y = Math.sin(t) * r * 0.86; k ? sx.lineTo(X, Y) : sx.moveTo(X, Y); }
      sx.closePath(); sx.fill(); sx.strokeStyle = 'rgba(40,32,26,0.7)'; sx.lineWidth = 2; sx.stroke();
      sx.strokeStyle = 'rgba(40,32,26,0.5)'; sx.lineWidth = 1.5; sx.beginPath(); sx.moveTo(-rr * 0.2, -rr * 0.5); sx.lineTo(rr * 0.05, -rr * 0.1); sx.lineTo(-rr * 0.1, rr * 0.3); sx.stroke();
      sx.restore();
    }
    // pockets (embedded, visible through the soil as a teaser)
    for (const [px, py, pr, kind] of POCKETS) drawPocket(sx, px, py - SY0, pr, kind, rn, false);
    // sky
    const sky = cv(W, GY + 40), kx = sky.getContext('2d');
    let g = kx.createLinearGradient(0, 0, 0, GY);
    g.addColorStop(0, '#5fb4ef'); g.addColorStop(0.6, '#a8dcf6'); g.addColorStop(1, '#e8f6e8');
    kx.fillStyle = g; kx.fillRect(0, 0, W, GY + 40);
    g = kx.createRadialGradient(905, 115, 10, 905, 115, 260); g.addColorStop(0, 'rgba(255,248,214,1)'); g.addColorStop(0.12, 'rgba(255,240,190,0.9)'); g.addColorStop(0.4, 'rgba(255,230,170,0.25)'); g.addColorStop(1, 'rgba(255,230,170,0)');
    kx.fillStyle = g; kx.fillRect(0, 0, W, GY);
    // distant hills
    for (const [col, base, amp, f] of [['#9ccf9a', 360, 26, 0.006], ['#7fbf7c', 382, 18, 0.011]]) {
      kx.fillStyle = col; kx.beginPath(); kx.moveTo(0, GY + 10);
      for (let x = 0; x <= W; x += 8) kx.lineTo(x, base - amp * (0.6 + 0.4 * Math.sin(x * f * 2.3 + 1)) * Math.sin(x * f + 0.7) - amp * 0.4);
      kx.lineTo(W, GY + 10); kx.closePath(); kx.fill();
    }
    // grass strip
    const grass = cv(W, 70), gx = grass.getContext('2d'), GO = GY - 44;
    gx.lineCap = 'round';
    for (let i = 0; i < 900; i++) {
      const x = rn() * W, y0 = baseGround(x) - GO + 3, h = 8 + rn() * rn() * 26, lean = (rn() - 0.5) * 10;
      const c = [[86, 160, 62], [112, 186, 70], [64, 130, 52], [140, 200, 84]][(rn() * 4) | 0];
      gx.strokeStyle = `rgb(${c[0]},${c[1]},${c[2]})`; gx.lineWidth = 2 + rn() * 2;
      gx.beginPath(); gx.moveTo(x, y0); gx.quadraticCurveTo(x + lean * 0.3, y0 - h * 0.6, x + lean, y0 - h); gx.stroke();
    }
    for (let i = 0; i < 26; i++) {
      const x = rn() * W, y = baseGround(x) - GO - 10 - rn() * 12;
      gx.fillStyle = rn() < 0.5 ? '#fff6d6' : '#ffe066'; for (let k = 0; k < 5; k++) { gx.beginPath(); gx.arc(x + Math.cos(k * 1.256) * 3.5, y + Math.sin(k * 1.256) * 3.5, 2.6, 0, TAU); gx.fill(); }
      gx.fillStyle = '#ff9f43'; gx.beginPath(); gx.arc(x, y, 2.2, 0, TAU); gx.fill();
    }
    // dirt pattern for the mound
    const dp = cv(96, 96), dx = dp.getContext('2d'); dx.fillStyle = '#b98a58'; dx.fillRect(0, 0, 96, 96);
    for (let i = 0; i < 420; i++) { const c = rn(); dx.fillStyle = c < 0.4 ? '#9c6d42' : c < 0.75 ? '#cf9f69' : '#7d5634'; dx.beginPath(); dx.arc(rn() * 96, rn() * 96, 1 + rn() * 2.4, 0, TAU); dx.fill(); }
    // clouds
    const clouds = [0, 1, 2].map((k) => {
      const c = cv(300, 120), x = c.getContext('2d');
      for (let i = 0; i < 9; i++) {
        const px = 60 + rn() * 180, py = 70 - rn() * 30, r = 22 + rn() * 26;
        const gg = x.createRadialGradient(px, py - r * 0.3, 2, px, py, r);
        gg.addColorStop(0, 'rgba(255,255,255,0.95)'); gg.addColorStop(0.7, 'rgba(250,252,255,0.85)'); gg.addColorStop(1, 'rgba(235,242,250,0)');
        x.fillStyle = gg; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
      }
      return c;
    });
    // ants: 4 walk frames x (worker, soldier)
    const AFW = 46, AFH = 36, ants = cv(AFW * 4, AFH * 2), ax = ants.getContext('2d');
    for (let row = 0; row < 2; row++) for (let f = 0; f < 4; f++) { ax.save(); ax.translate(f * AFW + AFW / 2 + 2, row * AFH + AFH / 2); drawAnt(ax, f / 4 * TAU, row === 1); ax.restore(); }
    const queen = [0, 1].map((f) => { const c = cv(170, 110), x = c.getContext('2d'); x.translate(85, 58); drawQueen(x, f); return c; });
    const beetle = [0, 1, 2, 3].map((f) => { const c = cv(150, 110), x = c.getContext('2d'); x.translate(75, 60); drawBeetle(x, f / 4 * TAU); return c; });
    const beetleHot = beetle.map((b) => { const c = cv(150, 110), x = c.getContext('2d'); x.drawImage(b, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillRect(0, 0, 150, 110); return c; });
    // carried things & surface food
    const carry = [];
    carry[1] = itemSprite(0, 14); carry[2] = itemSprite(1, 14); carry[3] = itemSprite(2, 14); carry[4] = dirtSprite(13); carry[5] = itemSprite(4, 14);
    const items = [0, 1, 2, 3].map((k) => itemSprite(k, k === 3 ? 80 : 40));
    const egg = cv(24, 30), ex = egg.getContext('2d');
    g = ex.createRadialGradient(9, 10, 1, 12, 15, 13); g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#fff1df'); g.addColorStop(1, '#d9bfa3');
    ex.fillStyle = g; ex.beginPath(); ex.ellipse(12, 15, 8, 11, 0, 0, TAU); ex.fill(); ex.strokeStyle = 'rgba(120,80,50,0.5)'; ex.lineWidth = 1; ex.stroke();
    const larva = cv(34, 30), lx = larva.getContext('2d');
    lx.strokeStyle = '#fff4e4'; lx.lineCap = 'round'; lx.lineWidth = 10; lx.beginPath(); lx.arc(17, 16, 8, 0.6, TAU - 0.4); lx.stroke();
    lx.strokeStyle = 'rgba(190,150,110,0.6)'; lx.lineWidth = 1.2; for (let k = 0; k < 5; k++) { const a = 0.9 + k * 1.0; lx.beginPath(); lx.moveTo(17 + Math.cos(a) * 3, 16 + Math.sin(a) * 3); lx.lineTo(17 + Math.cos(a) * 13, 16 + Math.sin(a) * 13); lx.stroke(); }
    const mush = cv(60, 70), mx = mush.getContext('2d');
    mx.fillStyle = '#f4ecd8'; mx.beginPath(); mx.moveTo(24, 68); mx.quadraticCurveTo(26, 40, 27, 30); mx.lineTo(33, 30); mx.quadraticCurveTo(34, 40, 36, 68); mx.closePath(); mx.fill();
    g = mx.createRadialGradient(26, 20, 2, 30, 28, 28); g.addColorStop(0, '#e9fff7'); g.addColorStop(0.4, '#74f5c8'); g.addColorStop(1, '#1f8e74');
    mx.fillStyle = g; mx.beginPath(); mx.ellipse(30, 30, 26, 18, 0, PI, TAU); mx.quadraticCurveTo(30, 36, 4, 30); mx.fill();
    mx.fillStyle = 'rgba(255,255,255,0.8)'; for (const [a, b, r] of [[20, 20, 3], [34, 16, 2.4], [42, 24, 2]]) { mx.beginPath(); mx.arc(a, b, r, 0, TAU); mx.fill(); }
    const pile = cv(150, 60), px2 = pile.getContext('2d');
    for (let i = 0; i < 160; i++) {
      const t = rn(), a = (rn() - 0.5) * 2, X = 75 + a * 66 * Math.sqrt(t), Y = 56 - (1 - Math.abs(a)) * 44 * (0.3 + 0.7 * rn());
      px2.fillStyle = ['#ffd06a', '#e8a94c', '#ff6b6b', '#8fdc6a', '#f3e1b0'][(rn() * 5) | 0];
      px2.beginPath(); px2.ellipse(X, Y, 4.2, 3, rn() * PI, 0, TAU); px2.fill();
    }
    const glow = { warm: glowSprite('#ffb25a', 256), cyan: glowSprite('#74f5c8', 256), violet: glowSprite('#c9a6ff', 256), blue: glowSprite('#7cc8ff', 256), white: glowSprite('#ffffff', 64), red: glowSprite('#ff5a4a', 256) };
    const icons = {};
    for (const k of ['ant', 'food', 'egg', 'pantry', 'fungus', 'drill', 'speed', 'load', 'brood']) { const c = cv(120, 120), x = c.getContext('2d'); x.translate(60, 60); drawIcon(x, k, ants); icons[k] = c; }
    const soilLayer = cv(W, SHH); soilLayer.getContext('2d').drawImage(soil, 0, 0);
    return { soil, tun, sky, grass, GO, dirt: dp, clouds, ants, AFW, AFH, queen, beetle, beetleHot, carry, items, egg, larva, mush, pile, glow, icons, soilLayer, soil0: cv(W, SHH), tunLit: cv(W, SHH), world: cv(W, SHH) };
  }

  function drawPocket(x, px, py, pr, kind, rn, open) {
    x.save(); x.translate(px, py);
    if (kind === 0) {
      const g = x.createRadialGradient(0, 0, 2, 0, 0, pr);
      g.addColorStop(0, open ? '#3a2266' : '#2a1a40'); g.addColorStop(1, open ? '#1a0f30' : '#3b2a3a');
      x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, pr * 1.15, pr * 0.85, 0, 0, TAU); x.fill();
      x.strokeStyle = 'rgba(30,18,30,0.6)'; x.lineWidth = 3; x.stroke();
      for (let k = 0; k < 9; k++) {
        const a = -PI / 2 + (k - 4) * 0.33 + (rn() - 0.5) * 0.2, len = pr * (0.5 + rn() * 0.55), w = 6 + rn() * 7;
        const bx = Math.cos(a + PI) * pr * 0.55, by = Math.sin(a + PI) * pr * 0.45;
        const c1 = k % 3 === 0 ? '#9ff3ff' : k % 3 === 1 ? '#c9a6ff' : '#f2b8ff';
        x.save(); x.translate(bx, by); x.rotate(a + PI / 2);
        x.fillStyle = c1; x.beginPath(); x.moveTo(-w / 2, 0); x.lineTo(-w / 2, -len * 0.8); x.lineTo(0, -len); x.lineTo(w / 2, -len * 0.8); x.lineTo(w / 2, 0); x.closePath(); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.55)'; x.beginPath(); x.moveTo(-w / 2, 0); x.lineTo(-w / 2, -len * 0.8); x.lineTo(0, -len); x.lineTo(0, 0); x.closePath(); x.fill();
        x.restore();
      }
    } else {
      const g = x.createLinearGradient(0, -pr, 0, pr);
      g.addColorStop(0, open ? '#8fe0ff' : '#3a6f8f'); g.addColorStop(0.5, open ? '#3ba3e8' : '#1f4f70'); g.addColorStop(1, open ? '#1b5c9c' : '#16324a');
      x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, pr * 1.25, pr * 0.75, 0, 0, TAU); x.fill();
      x.strokeStyle = 'rgba(20,30,40,0.6)'; x.lineWidth = 3; x.stroke();
      x.strokeStyle = 'rgba(220,245,255,0.7)'; x.lineWidth = 2.5;
      for (let k = 0; k < 3; k++) { x.beginPath(); x.ellipse(-pr * 0.2 + k * 8, -pr * 0.2 + k * 12, pr * (0.7 - k * 0.15), pr * 0.12, 0, PI * 1.1, PI * 1.8); x.stroke(); }
    }
    x.restore();
  }

  function drawAnt(x, ph, sol) {
    const body = sol ? '#8e2412' : '#a24a1a', hi = sol ? '#ff8a5e' : '#ffbb70', dk = '#2a0f05';
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (let far = 1; far >= 0; far--) {
      x.strokeStyle = far ? '#5a2a12' : dk; x.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const sw = Math.sin(ph + k * 2.1 + far * PI), ax = 0 + k * 3, ay = 1.5;
        const kx = ax + (k - 1) * 6 + sw * 3.5, ky = ay + 5 - Math.max(0, Math.cos(ph + k * 2.1 + far * PI)) * 2;
        const fx = ax + (k - 1) * 10 + sw * 6, fy = ay + 10.5 - Math.max(0, Math.cos(ph + k * 2.1 + far * PI)) * 2.5;
        x.beginPath(); x.moveTo(ax, ay); x.lineTo(kx, ky - 3); x.lineTo(fx, fy); x.stroke();
      }
    }
    const part = (cx, cy, rx, ry, rot) => {
      const g = x.createRadialGradient(cx - rx * 0.3, cy - ry * 0.55, 0.5, cx, cy, Math.max(rx, ry) * 1.1);
      g.addColorStop(0, hi); g.addColorStop(0.5, body); g.addColorStop(1, dk);
      x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, TAU); x.fill();
      x.strokeStyle = 'rgba(30,10,4,0.9)'; x.lineWidth = 1.1; x.stroke();
    };
    part(-11, 0.5, 9.5, 6.8, -0.18);
    part(-2.5, 0.8, 2.4, 1.9, 0);
    part(2.8, -0.6, 5.4, 3.5, -0.25);
    part(10.5, -1.8, sol ? 6.2 : 4.6, sol ? 5.4 : 4.1, 0);
    x.strokeStyle = dk; x.lineWidth = sol ? 2.4 : 1.6;
    x.beginPath(); x.moveTo(14 + (sol ? 1.5 : 0), 0); x.quadraticCurveTo(18 + (sol ? 2 : 0), 1, 17 + (sol ? 3 : 0), 4); x.stroke();
    x.lineWidth = 1.3; x.beginPath(); x.moveTo(11.5, -5.5); x.lineTo(15, -12); x.lineTo(21, -9); x.stroke();
    x.fillStyle = '#fff'; x.beginPath(); x.arc(12.2, -3, 1.1, 0, TAU); x.fill();
  }

  function drawQueen(x, f) {
    x.save(); x.scale(2.2, 2.2);
    // wings
    x.fillStyle = 'rgba(220,240,255,0.35)'; x.strokeStyle = 'rgba(255,255,255,0.6)'; x.lineWidth = 0.6;
    x.beginPath(); x.ellipse(-12, -10 - f, 16, 5, -0.25, 0, TAU); x.fill(); x.stroke();
    x.beginPath(); x.ellipse(-8, -8 - f, 12, 4, -0.1, 0, TAU); x.fill(); x.stroke();
    x.restore();
    x.save(); x.scale(2, 2);
    drawAnt(x, f * 1.3, false);
    x.restore();
    // big striped abdomen
    x.save(); x.translate(-34, 2); x.rotate(-0.12);
    const g = x.createRadialGradient(-8, -10, 2, 0, 0, 30);
    g.addColorStop(0, '#ffcf8a'); g.addColorStop(0.45, '#b2561e'); g.addColorStop(1, '#3a1606');
    x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, 30, 19, 0, 0, TAU); x.fill();
    x.strokeStyle = 'rgba(60,20,6,0.55)'; x.lineWidth = 2.2;
    for (let k = -2; k <= 2; k++) { x.beginPath(); x.ellipse(k * 9, 0, 3, 18 - Math.abs(k) * 3, 0, -PI / 2, PI / 2); x.stroke(); }
    x.strokeStyle = 'rgba(30,10,4,0.9)'; x.lineWidth = 1.5; x.beginPath(); x.ellipse(0, 0, 30, 19, 0, 0, TAU); x.stroke();
    x.restore();
    // crown sparkle
    x.fillStyle = '#ffe066'; x.beginPath(); x.moveTo(14, -18); x.lineTo(18, -26); x.lineTo(21, -19); x.lineTo(25, -27); x.lineTo(28, -18); x.closePath(); x.fill();
    x.strokeStyle = '#8a5a00'; x.lineWidth = 1.2; x.stroke();
  }

  function drawBeetle(x, ph) {
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (let far = 1; far >= 0; far--) {
      x.strokeStyle = far ? '#16302c' : '#071312'; x.lineWidth = 3.2;
      for (let k = 0; k < 3; k++) {
        const sw = Math.sin(ph + k * 2.1 + far * PI), ax = -14 + k * 14, ay = 8;
        x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax + (k - 1) * 9 + sw * 5, ay + 10); x.lineTo(ax + (k - 1) * 16 + sw * 9, ay + 22 - Math.max(0, Math.cos(ph + k * 2.1 + far * PI)) * 4); x.stroke();
      }
    }
    // head + horn
    x.fillStyle = '#0d2624'; x.beginPath(); x.ellipse(30, 2, 12, 10, 0, 0, TAU); x.fill();
    x.strokeStyle = '#0d2624'; x.lineWidth = 6; x.beginPath(); x.moveTo(36, -2); x.quadraticCurveTo(48, -6, 50, -20); x.stroke();
    x.strokeStyle = '#071312'; x.lineWidth = 2; x.beginPath(); x.moveTo(38, -6); x.lineTo(47, -16); x.stroke();
    x.fillStyle = '#ff5a4a'; x.beginPath(); x.arc(34, -1, 2.6, 0, TAU); x.fill();
    // shell
    const g = x.createRadialGradient(-6, -18, 3, 0, 0, 44);
    g.addColorStop(0, '#b6fff0'); g.addColorStop(0.25, '#3fd1b0'); g.addColorStop(0.6, '#1a6f66'); g.addColorStop(1, '#0a2422');
    x.fillStyle = g; x.beginPath(); x.ellipse(-2, 4, 38, 26, 0, PI, TAU); x.quadraticCurveTo(-2, 14, -40, 4); x.fill();
    x.strokeStyle = 'rgba(180,120,255,0.5)'; x.lineWidth = 2; x.beginPath(); x.ellipse(-2, 4, 33, 21, 0, PI * 1.1, PI * 1.6); x.stroke();
    x.strokeStyle = '#061615'; x.lineWidth = 2; x.beginPath(); x.ellipse(-2, 4, 38, 26, 0, PI, TAU); x.stroke();
    x.beginPath(); x.moveTo(-2, -22); x.lineTo(-2, 6); x.stroke();
  }

  function itemSprite(kind, s) {
    const c = cv(s, s), x = c.getContext('2d'), h = s / 2;
    if (kind === 0) { // seed
      const g = x.createRadialGradient(h - s * 0.12, h - s * 0.15, 1, h, h, s * 0.45); g.addColorStop(0, '#fff3c0'); g.addColorStop(0.5, '#f2b544'); g.addColorStop(1, '#8a5a14');
      x.fillStyle = g; x.beginPath(); x.ellipse(h, h, s * 0.36, s * 0.26, -0.5, 0, TAU); x.fill();
      x.strokeStyle = 'rgba(90,50,10,0.6)'; x.lineWidth = Math.max(1, s * 0.04); x.beginPath(); x.moveTo(h - s * 0.2, h + s * 0.1); x.lineTo(h + s * 0.2, h - s * 0.1); x.stroke();
    } else if (kind === 1) { // berry
      const g = x.createRadialGradient(h - s * 0.12, h - s * 0.1, 1, h, h + s * 0.05, s * 0.4); g.addColorStop(0, '#ffd0d6'); g.addColorStop(0.35, '#ff4d5e'); g.addColorStop(1, '#7a0f1f');
      x.fillStyle = g; x.beginPath(); x.arc(h, h + s * 0.06, s * 0.34, 0, TAU); x.fill();
      x.fillStyle = '#4caf50'; x.beginPath(); x.ellipse(h + s * 0.08, h - s * 0.27, s * 0.14, s * 0.06, -0.5, 0, TAU); x.fill();
    } else if (kind === 2) { // leaf bit
      x.fillStyle = '#6fcf4f'; x.beginPath(); x.moveTo(h - s * 0.4, h + s * 0.1); x.quadraticCurveTo(h - s * 0.05, h - s * 0.45, h + s * 0.4, h - s * 0.1); x.quadraticCurveTo(h, h + s * 0.35, h - s * 0.4, h + s * 0.1); x.fill();
      x.strokeStyle = '#2f7a2a'; x.lineWidth = Math.max(1, s * 0.04); x.beginPath(); x.moveTo(h - s * 0.4, h + s * 0.1); x.lineTo(h + s * 0.3, h - s * 0.08); x.stroke();
    } else if (kind === 3) { // apple slice (big)
      const g = x.createRadialGradient(h, h + s * 0.1, 2, h, h + s * 0.1, s * 0.45); g.addColorStop(0, '#fff8e0'); g.addColorStop(0.75, '#f7e2a8'); g.addColorStop(0.82, '#e73a3a'); g.addColorStop(1, '#8e1414');
      x.fillStyle = g; x.beginPath(); x.arc(h, h + s * 0.12, s * 0.42, PI, TAU); x.closePath(); x.fill();
      x.fillStyle = '#5a3218'; for (const d of [-0.12, 0.12]) { x.beginPath(); x.ellipse(h + d * s, h, s * 0.03, s * 0.06, d * 4, 0, TAU); x.fill(); }
    } else { // fungus crumb
      x.fillStyle = '#9dfde0'; x.beginPath(); x.arc(h, h, s * 0.3, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(h - s * 0.08, h - s * 0.08, s * 0.1, 0, TAU); x.fill();
    }
    return c;
  }
  function dirtSprite(s) {
    const c = cv(s, s), x = c.getContext('2d'), h = s / 2;
    const g = x.createRadialGradient(h - 2, h - 2, 1, h, h, h); g.addColorStop(0, '#d9a874'); g.addColorStop(1, '#6b4426');
    x.fillStyle = g; x.beginPath(); x.arc(h, h, h * 0.8, 0, TAU); x.fill(); return c;
  }

  function drawIcon(x, k, ants) {
    x.lineCap = 'round'; x.lineJoin = 'round';
    const seed = (cx, cy, s, rot) => {
      const g = x.createRadialGradient(cx - s * 0.3, cy - s * 0.35, 1, cx, cy, s);
      g.addColorStop(0, '#fff6cf'); g.addColorStop(0.5, '#ffc443'); g.addColorStop(1, '#a8650c');
      x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, s, s * 0.7, rot, 0, TAU); x.fill(); x.strokeStyle = '#5c3606'; x.lineWidth = 3; x.stroke();
    };
    const egg = (cx, cy, s) => {
      const g = x.createRadialGradient(cx - s * 0.3, cy - s * 0.4, 1, cx, cy, s * 1.2);
      g.addColorStop(0, '#fff'); g.addColorStop(0.6, '#ffe9ef'); g.addColorStop(1, '#e8a2b6');
      x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, s * 0.75, s, 0, 0, TAU); x.fill(); x.strokeStyle = '#7a2f45'; x.lineWidth = 3; x.stroke();
    };
    if (k === 'ant') { x.save(); x.scale(2.5, 2.5); x.translate(2, 0); drawAnt(x, 0.6, false); x.restore(); }
    else if (k === 'food') seed(0, 0, 36, -0.5);
    else if (k === 'egg') { egg(-14, 8, 28); egg(18, -2, 32); }
    else if (k === 'pantry') { seed(-20, 18, 20, 0.3); seed(18, 20, 20, -0.4); seed(0, -6, 22, -0.6); seed(-4, 26, 16, 0.1); }
    else if (k === 'fungus') {
      x.fillStyle = '#f4ecd8'; x.beginPath(); x.moveTo(-10, 44); x.quadraticCurveTo(-8, 10, -6, 0); x.lineTo(6, 0); x.quadraticCurveTo(8, 10, 10, 44); x.closePath(); x.fill(); x.strokeStyle = '#5a4a30'; x.lineWidth = 3; x.stroke();
      const g = x.createRadialGradient(-10, -20, 2, 0, -6, 46); g.addColorStop(0, '#eafff8'); g.addColorStop(0.45, '#74f5c8'); g.addColorStop(1, '#16705a');
      x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, 44, 34, 0, PI, TAU); x.quadraticCurveTo(0, 10, -44, 0); x.fill(); x.strokeStyle = '#0d4a3b'; x.stroke();
      x.fillStyle = '#fff'; for (const [a, b, r] of [[-18, -16, 6], [8, -24, 5], [24, -8, 4]]) { x.beginPath(); x.arc(a, b, r, 0, TAU); x.fill(); }
    } else if (k === 'drill') {
      const g = x.createLinearGradient(-30, -40, 30, 40); g.addColorStop(0, '#f3e8ff'); g.addColorStop(0.5, '#b18cff'); g.addColorStop(1, '#5a33b8');
      x.fillStyle = g; x.beginPath(); x.moveTo(0, -44); x.lineTo(32, -12); x.lineTo(0, 44); x.lineTo(-32, -12); x.closePath(); x.fill(); x.strokeStyle = '#2c1766'; x.lineWidth = 4; x.stroke();
      x.strokeStyle = 'rgba(255,255,255,0.8)'; x.lineWidth = 3; x.beginPath(); x.moveTo(-32, -12); x.lineTo(32, -12); x.moveTo(-12, -12); x.lineTo(0, 44); x.moveTo(12, -12); x.lineTo(0, 44); x.stroke();
      x.fillStyle = '#fff'; x.beginPath(); x.moveTo(30, -44); x.lineTo(34, -34); x.lineTo(44, -30); x.lineTo(34, -26); x.lineTo(30, -16); x.lineTo(26, -26); x.lineTo(16, -30); x.lineTo(26, -34); x.closePath(); x.fill();
    } else if (k === 'speed') {
      x.fillStyle = '#ffe14d'; x.strokeStyle = '#7a5200'; x.lineWidth = 4;
      x.beginPath(); x.moveTo(8, -46); x.lineTo(-24, 6); x.lineTo(-2, 6); x.lineTo(-10, 46); x.lineTo(26, -10); x.lineTo(4, -10); x.closePath(); x.fill(); x.stroke();
    } else if (k === 'load') {
      seed(-6, 10, 30, -0.4);
      x.fillStyle = '#7dff8a'; x.strokeStyle = '#1e6b28'; x.lineWidth = 4;
      x.beginPath(); x.moveTo(28, -44); x.lineTo(46, -20); x.lineTo(36, -20); x.lineTo(36, 0); x.lineTo(20, 0); x.lineTo(20, -20); x.lineTo(10, -20); x.closePath(); x.fill(); x.stroke();
    } else if (k === 'brood') {
      egg(-18, 10, 26); egg(16, 4, 30);
      x.fillStyle = '#fff'; x.strokeStyle = '#7a2f45'; x.lineWidth = 3;
      x.font = '900 34px "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.strokeText('+', 30, -32); x.fillText('+', 30, -32);
    }
  }

  // =====================================================================================
  // world helpers
  // =====================================================================================
  function groundY(x) { const d = x - ENTX; return baseGround(x) - S.mound * Math.exp(-(d * d) / S.mw2); }
  function wrapA(a) { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; }
  function layerAt(x, y) { const xi = Math.max(0, Math.min(W - 1, x | 0)); let l = 0; while (l < 4 && y > BND[l][xi]) l++; return l; }
  function addNode(x, y, p) {
    if (S.nN >= MAXN) return p;
    const i = S.nN++; NX[i] = x; NY[i] = y; NP[i] = p; NC[i] = -1;
    ND[i] = p < 0 ? 0 : ND[p] + Math.hypot(x - NX[p], y - NY[p]); return i;
  }
  function nextHop(u, t) {
    if (u === t) return t;
    if (ND[t] <= ND[u]) return NP[u] < 0 ? u : NP[u];
    let v = t; while (v >= 0) { const p = NP[v]; if (p === u) return v; v = p; }
    return NP[u] < 0 ? u : NP[u];
  }
  function carve(x, y, r) {
    const c = S.sx, yy = y - SY0;
    c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(28,14,6,0.07)'; c.beginPath(); c.arc(x, yy, r + 5, 0, TAU); c.fill();
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.beginPath(); c.arc(x, yy, r, 0, TAU); c.fill();
    c.globalCompositeOperation = 'source-over';
    const w = S.wx; w.fillStyle = 'rgba(28,14,6,0.07)'; w.beginPath(); w.arc(x, yy, r + 5, 0, TAU); w.fill();
    w.save(); w.beginPath(); w.arc(x, yy, r, 0, TAU); w.clip(); w.drawImage(A.tunLit, x - r - 1, yy - r - 1, 2 * r + 2, 2 * r + 2, x - r - 1, yy - r - 1, 2 * r + 2, 2 * r + 2); w.restore();
  }
  function carveEllipse(x, y, rx, ry) {
    const c = S.sx, yy = y - SY0;
    c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(28,14,6,0.05)'; c.beginPath(); c.ellipse(x, yy, rx + 7, ry + 6, 0, 0, TAU); c.fill();
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.beginPath(); c.ellipse(x, yy, rx, ry, 0, 0, TAU); c.fill();
    c.globalCompositeOperation = 'source-over';
    const w = S.wx; w.fillStyle = 'rgba(28,14,6,0.05)'; w.beginPath(); w.ellipse(x, yy, rx + 7, ry + 6, 0, 0, TAU); w.fill();
    w.save(); w.beginPath(); w.ellipse(x, yy, rx, ry, 0, 0, TAU); w.clip(); w.drawImage(A.tunLit, x - rx - 1, yy - ry - 1, 2 * rx + 2, 2 * ry + 2, x - rx - 1, yy - ry - 1, 2 * rx + 2, 2 * ry + 2); w.restore();
  }
  function nearestNode(x, y, maxD) {
    let best = -1, bd = maxD || 1e9;
    for (let i = 0; i < S.nN; i++) { const d = Math.abs(NX[i] - x) + Math.abs(NY[i] - y); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  function nodeDist(x, y) { let bd = 1e9; for (let i = 0; i < S.nN; i++) { const dx = NX[i] - x, dy = NY[i] - y, d = dx * dx + dy * dy; if (d < bd) bd = d; } return Math.sqrt(bd); }
  function blocked(x, y, p) {
    for (const r of ROCKS) { const dx = x - r[0], dy = y - r[1]; if (dx * dx + dy * dy < (r[2] + 16) * (r[2] + 16)) return true; }
    for (let k = 0; k < POCKETS.length; k++) { if (p.kind === 2 && p.ref === k) continue; const q = POCKETS[k]; const dx = x - q[0], dy = y - q[1]; if (dx * dx + dy * dy < (q[2] + 20) * (q[2] + 20)) return true; }
    for (let k = 0; k < S.ch.length; k++) {
      const c = S.ch[k]; if (p.kind === 1 && p.ref === k) continue; if (c.type === 3) continue;
      const dx = (x - c.x) / (c.rx + 16), dy = (y - c.y) / (c.ry + 16); if (dx * dx + dy * dy < 1) return true;
    }
    return false;
  }
  function fmt(n) {
    n = Math.floor(n);
    if (n < 10000) return n < 1000 ? '' + n : Math.floor(n / 1000) + ',' + ('' + (n % 1000)).padStart(3, '0');
    if (n < 1e6) return (n / 1000).toFixed(n < 1e5 ? 1 : 0) + 'K';
    return (n / 1e6).toFixed(2) + 'M';
  }
  function cost(type) { const t = CT[type]; return Math.round(t.base * Math.pow(t.grow, S.cnt[type])); }
  function ucost(u) { const t = UPG[u]; return Math.round(t.base * Math.pow(t.grow, S.lv[u])); }
  function load() { return 3 * (1 + S.lv[1]); }
  function foodMult() { return 1 + 0.25 * S.built[1] + 0.2 * S.crystals; }

  // =====================================================================================
  // particles & numbers
  // =====================================================================================
  function part(x, y, vx, vy, life, size, col, g, add) {
    let i = S.nP; if (i >= MAXPT) { i = (S.f * 7 + S.nP) % MAXPT; } else S.nP++;
    PX[i] = x; PY[i] = y; PVX[i] = vx; PVY[i] = vy; PL[i] = life; PM[i] = life; PS[i] = size; PC[i] = col; PG[i] = g; PADD[i] = add ? 1 : 0;
  }
  function burst(x, y, n, sp, col, size, life, g, add) {
    for (let k = 0; k < n; k++) { const a = RR() * TAU, s = sp * (0.3 + 0.7 * RR()); part(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + 0.5 * RR()), size * (0.5 + 0.5 * RR()), col, g, add); }
  }
  function updParts(dt) {
    for (let i = S.nP - 1; i >= 0; i--) {
      PL[i] -= dt;
      if (PL[i] <= 0) { const j = --S.nP; PX[i] = PX[j]; PY[i] = PY[j]; PVX[i] = PVX[j]; PVY[i] = PVY[j]; PL[i] = PL[j]; PM[i] = PM[j]; PS[i] = PS[j]; PC[i] = PC[j]; PG[i] = PG[j]; PADD[i] = PADD[j]; continue; }
      const d = Math.pow(0.9, dt * 60); PVX[i] *= d; PVY[i] = PVY[i] * d + PG[i] * dt; PX[i] += PVX[i] * dt; PY[i] += PVY[i] * dt;
    }
  }
  function num(text, x, y, col, size) {
    let i = -1; for (let k = 0; k < MAXNUM; k++) if (NUL[k] <= 0) { i = k; break; }
    if (i < 0) { let m = 9; for (let k = 0; k < MAXNUM; k++) if (NUL[k] < m) { m = NUL[k]; i = k; } }
    NUX[i] = x; NUY[i] = y; NUL[i] = 1.1; NUS[i] = size || 40; NUT[i] = text; NUC[i] = col || '#ffe48a';
  }
  function banner(text, sub, col) { S.ban = text; S.banSub = sub || ''; S.banT = 0; S.banCol = col || '#ffd36b'; }

  // =====================================================================================
  // game
  // =====================================================================================
  const game = {
    music: 'chill', moments: [],
    init(seed) {
      if (!A) A = buildAssets();
      const hook = seed >= 10000 ? Math.floor(seed / 10000) * 10 : -1, base = seed % 10000;
      R = makeRng(base * 31 + 7); RR = makeRng(base * 17 + 3); game.moments = [];
      // fresh soil
      const sl = A.soilLayer.getContext('2d'); sl.globalCompositeOperation = 'copy'; sl.drawImage(A.soil, 0, 0); sl.globalCompositeOperation = 'source-over';
      S = {
        seed, hookT: hook, f: 0, t: 0, food: 40, foodTot: 0, rate: 0, rateAcc: 0, rateT: 1, fungusRate: 0,
        nA: 0, cap: 20, nN: 0, nP: 0, nDig: 0, nSol: 0, eggs: 0, eggT: 0.6, nextEggC: 0,
        cnt: [0, 0, 0, 0], built: [0, 0, 0, 0], lv: [0, 0, 0], crystals: 0, water: 0, claimed: new Uint8Array(POCKETS.length), opened: new Uint8Array(POCKETS.length),
        ch: [], pj: [], items: [], mound: 6, mw2: 2 * 120 * 120, dirt: 0,
        sel: -1, hx: 540, hy: 900, hover: false, shake: 0, flash: 0, flashCol: '#fff',
        ban: '', banSub: '', banT: 9, banCol: '#fff', hint: 0, warn: 0, warnText: '',
        mile: 0, digSfx: 0, popSfx: 0, popStreak: 0, popGap: 0, hatchSfx: 0, ambT: 0,
        rain: { on: false, t: 0, k: 0, flood: 0, next: 52, dur: 7, n: 0 },
        bt: { on: false, st: 0, x: 0, y: 0, a: 0, b: 0, u: 0, L: 1, dx: 0, dy: 0, hp: 0, max: 1, hurt: 0, next: 64, ph: 0, dir: 1, tn: 0, help: 0, want: 0, hitT: 0, eatT: 0, n: 0, dead: 0, dx0: 0, dy0: 0 },
        hud: { ants: 1, antsPop: 0, food: 24, foodPop: 0, lastA: 1, lastF: 0 },
        firstTunnel: false, lightDirty: true, lightAt: -99, ui: { press: -1, pressT: 0 },
        bot: { q: [], qi: 0, think: 1.2, at: 0, sx: 0, sy: 0 },
      };
      S.sx = sl; S.wx = A.world.getContext('2d');
      { const t = A.tunLit.getContext('2d'); t.globalCompositeOperation = 'copy'; t.drawImage(A.tun, 0, 0); t.globalCompositeOperation = 'source-over'; }
      S.wx.globalCompositeOperation = 'copy'; S.wx.drawImage(A.soil, 0, 0); S.wx.globalCompositeOperation = 'source-over';
      for (let k = 0; k < MAXNUM; k++) NUL[k] = 0;
      // starter: entrance shaft + queen chamber
      const n0 = addNode(ENTX, 408, -1), n1 = addNode(ENTX - 4, 450, n0), n2 = addNode(ENTX + 2, 492, n1), nq = addNode(ENTX, 538, n2);
      for (let y = 396; y <= 538; y += 4) carve(ENTX + Math.sin(y * 0.05) * 3, y, TR);
      S.ch.push({ type: -1, x: ENTX, y: 548, rx: 86, ry: 44, node: nq, built: true, prog: 1, t: 0, store: 0, popAcc: 0, popT: 0, acc: 0, eggs: 0 });
      NC[nq] = 0;
      carveEllipse(ENTX, 548, 86, 44);
      const s0 = A.soil0.getContext('2d'); s0.globalCompositeOperation = 'copy'; s0.drawImage(A.soilLayer, 0, 0); s0.globalCompositeOperation = 'source-over';
      for (let k = 0; k < NITEM; k++) S.items.push({ x: 0, kind: 0, amt: 0, max: 1, res: 0, alive: false, t: k < 5 ? 0 : 2 + k * 1.5 });
      for (let k = 0; k < 4; k++) spawnItem(S.items[k], true);
      S.nA = 0; spawnAnt(nq, ENTX - 30, 560, 0);
      for (let i = 0; i < NRAIN; i++) { RNX[i] = RR() * (W + 200) - 100; RNY[i] = RR() * GY; RNS[i] = 0.7 + RR() * 0.6; }
      game.cursor = { x: 540, y: 1200, visible: false, down: false };
    },
    pointer(type, x, y) {
      S.hx = x; S.hy = y; S.hover = true;
      if (type !== 'down') return;
      ensureLiveAudio();
      // build buttons
      for (let i = 0; i < 4; i++) {
        const [bx, by, bw, bh] = BB(i);
        if (x > bx && x < bx + bw && y > by && y < by + bh) {
          S.ui.press = i; S.ui.pressT = 0;
          if (S.sel === i) { S.sel = -1; sfx('click', 0, 0.5); return; }
          if (S.food < cost(i)) { warn('NEED ' + fmt(cost(i)) + ' FOOD'); return; }
          if (i === 3 && !POCKETS.some((p, k) => !S.claimed[k])) { warn('ALL POCKETS FOUND'); return; }
          S.sel = i; S.hint = 0; sfx('click', 0, 0.6); sfx('pop', 9, 0.3); return;
        }
      }
      for (let i = 0; i < 3; i++) {
        const [bx, by, bw, bh] = UB(i);
        if (x > bx && x < bx + bw && y > by && y < by + bh) { S.ui.press = 10 + i; S.ui.pressT = 0; buyUpgrade(i); return; }
      }
      if (y > PANEL_Y - 10) return;
      if (S.sel >= 0) { tryPlace(S.sel, x, y); return; }
      // free tap on soil: order a small tunnel toward that spot
      if (y > GY + 60 && y < SY1 - 90) {
        if (S.pj.some((p) => p.on && p.kind === 0 && p.player)) { warn('DIGGING...'); return; }
        const n = nearestNode(x, y); if (n < 0) return;
        const p = newProject(n, x, y, 0, -1, 1.4); if (p) { p.player = true; sfx('snap', 0, 0.4); ring(x, y, '#ffe48a'); }
      }
    },
    key(k) { if (k >= '1' && k <= '4') game.pointer('down', BB(+k - 1)[0] + 10, BB(+k - 1)[1] + 10); if (k === 'Escape') S.sel = -1; },
    state() {
      return { t: +S.t.toFixed(1), ants: S.nA, cap: S.cap, food: Math.floor(S.food), rate: Math.round(S.rate), nodes: S.nN, ch: S.ch.length - 1,
        built: S.built.join(','), lv: S.lv.join(','), dig: S.nDig, sol: S.nSol, rain: S.rain.on ? 1 : 0, beetle: S.bt.on ? 1 : 0, crystals: S.crystals, water: S.water, mound: Math.round(S.mound) };
    },
    update(dt) {
      S.f++; S.t += dt;
      S.shake *= Math.pow(0.003, dt); if (S.shake < 0.2) S.shake = 0;
      S.flash = Math.max(0, S.flash - dt * 2.5);
      S.banT += dt; S.hint += dt; S.warn = Math.max(0, S.warn - dt); S.ui.pressT += dt;
      if (game.bot) bot(dt);
      game.cursor.visible = !!game.bot && !(S.hookT >= 0 && S.t >= S.hookT && S.t < S.hookT + 2.2);
      updItems(dt);
      updEggs(dt);
      updProjects(dt);
      updAnts(dt);
      updChambers(dt);
      updRain(dt);
      updBeetle(dt);
      updParts(dt);
      for (let k = 0; k < MAXNUM; k++) if (NUL[k] > 0) { NUL[k] -= dt; NUY[k] -= 60 * dt; }
      // stats
      S.rateT -= dt; if (S.rateT <= 0) { S.rateT = 1; S.rate = S.rate * 0.4 + (S.rateAcc + S.fungusRate) * 0.6; S.rateAcc = 0; }
      S.mound += ((8 + 74 * (1 - Math.exp(-S.dirt / 700))) - S.mound) * Math.min(1, dt * 2);
      S.mw2 = 2 * Math.pow(110 + S.mound * 0.9, 2);
      // hud counters
      const h = S.hud; h.ants += (S.nA - h.ants) * Math.min(1, dt * 10); h.food += (S.food - h.food) * Math.min(1, dt * 8);
      h.antsPop = Math.max(0, h.antsPop - dt * 3); h.foodPop = Math.max(0, h.foodPop - dt * 3);
      if (S.nA !== h.lastA) { if (S.nA > h.lastA) h.antsPop = Math.min(1, h.antsPop + 0.5); h.lastA = S.nA; }
      if (Math.floor(S.food / 10) > h.lastF) { h.foodPop = Math.min(1, h.foodPop + 0.3); } h.lastF = Math.floor(S.food / 10);
      // milestones
      if (S.mile < MILES.length && S.nA >= MILES[S.mile]) {
        const m = MILES[S.mile++];
        if (m >= 50) { banner(fmt(m) + ' ANTS!', m >= 500 ? 'THE COLONY IS A CITY' : 'THE COLONY GROWS', '#ffd36b'); sfx('win', 0, 0.55); sfx('combo', 8, 0.4); S.flash = 0.25; S.flashCol = '#fff2c0'; }
        game.moments.push({ frame: S.f, kind: 'milestone', ants: m, t: +S.t.toFixed(1), score: m / 50 });
      }
      if (REC_MODE) { S.ambT -= dt; if (S.ambT <= 0) { S.ambT = 0.5; sfx('amb', Math.min(100, Math.round(Math.log10(S.nA + 1) / 3.1 * 100)), 0.001); sfx('rainc', Math.round(S.rain.k * 100), 0.001); } }
    },
    render(ctx) { render(ctx); },
  };

  // ---- items on the grass ----
  function spawnItem(it, first) {
    let x; let tries = 0;
    do { x = 40 + R() * (W - 80); tries++; } while ((Math.abs(x - ENTX) < 110 || S.items.some((o) => o !== it && o.alive && Math.abs(o.x - x) < 46)) && tries < 20);
    it.x = x; it.alive = true; it.res = 0;
    const r = R();
    if (!first && S.t > 40 && r < 0.1) { it.kind = 3; it.max = 120 + S.t * 3; }
    else { it.kind = r < 0.5 ? 0 : r < 0.8 ? 1 : 2; it.max = (24 + R() * 30) * (1 + S.t / 30); }
    it.amt = it.max;
  }
  function updItems(dt) {
    for (const it of S.items) {
      if (it.alive) continue;
      it.t -= dt; if (it.t <= 0) spawnItem(it, false);
    }
  }
  function chooseItem(x) {
    let best = -1, bs = 1e9;
    for (let k = 0; k < S.items.length; k++) {
      const it = S.items[k]; if (!it.alive || it.amt <= 0) continue;
      const s = Math.abs(it.x - x) + it.res * 18 - (it.kind === 3 ? 200 : 0);
      if (s < bs) { bs = s; best = k; }
    }
    return best;
  }

  // ---- eggs / hatching ----
  function pendingAnts() { return S.eggs * (1 + S.lv[2]); }
  function updEggs(dt) {
    const rate = 1.1 + 1.1 * S.built[0];
    S.eggT -= dt;
    if (S.eggT <= 0) {
      S.eggT = 1 / rate;
      const ec = 2;
      if (S.food >= ec && S.nA + pendingAnts() < S.cap && S.nA + pendingAnts() < MAXA - 4 && S.eggs < MAXEGG) {
        // pick a nursery (round robin) or the queen chamber
        let c = 0; const nur = [];
        for (let k = 1; k < S.ch.length; k++) if (S.ch[k].type === 0 && S.ch[k].built) nur.push(k);
        if (nur.length && R() < 0.85) c = nur[(S.nextEggC++) % nur.length];
        const ch = S.ch[c], i = S.eggs++;
        EC[i] = c; ET[i] = 2.2 + R() * 0.8;
        EX[i] = ch.x + (R() - 0.5) * ch.rx * 1.2; EY[i] = ch.y + ch.ry * 0.55 - R() * 6;
        S.food -= ec;
      }
    }
    for (let i = S.eggs - 1; i >= 0; i--) {
      ET[i] -= dt;
      if (ET[i] <= 0) {
        const ch = S.ch[EC[i]], n = 1 + S.lv[2];
        for (let k = 0; k < n; k++) {
          const job = S.nA > 40 && S.nSol < S.nA * 0.08 ? 2 : 0;
          spawnAnt(ch.node, EX[i] + (k - n / 2) * 8, EY[i] - 6, job);
        }
        burst(EX[i], EY[i], 5, 70, 12, 4, 0.5, 0, true);
        S.hatchSfx -= 1; if (S.hatchSfx <= 0) { S.hatchSfx = 4; sfx('chime', 3 + (S.nA % 7), 0.12); }
        const j = --S.eggs; EX[i] = EX[j]; EY[i] = EY[j]; ET[i] = ET[j]; EC[i] = EC[j];
      }
    }
  }
  function spawnAnt(node, x, y, job) {
    if (S.nA >= MAXA) return;
    const i = S.nA++;
    AX[i] = x; AY[i] = y; ARX[i] = x; ARY[i] = y; AANG[i] = R() * TAU; AEA[i] = AANG[i];
    ASP[i] = 0.88 + R() * 0.24; ALN[i] = (R() * 2 - 1); APH[i] = R() * 4; ACAR[i] = 0; ASK[i] = 0; AHUNT[i] = 0;
    AJOB[i] = job; if (job === 2) S.nSol++;
    AA[i] = node; AB[i] = node; AMODE[i] = M_FREE; AGX[i] = NX[node]; AGY[i] = NY[node]; AST[i] = ST_ASSIGN; AEA[i] = Math.atan2(NY[node] - y, NX[node] - x);
  }

  // ---- ant movement primitives ----
  function setEdge(i, a, b) {
    AA[i] = a; AB[i] = b;
    const dx = NX[b] - NX[a], dy = NY[b] - NY[a], L = Math.hypot(dx, dy) || 0.001;
    ADX[i] = dx / L; ADY[i] = dy / L; AL[i] = L; AEA[i] = Math.atan2(dy, dx);
  }
  function travel(i, from, tgt, st) {
    AST[i] = st; ATG[i] = tgt; AA[i] = from;
    if (from === tgt) { AX[i] = NX[from]; AY[i] = NY[from]; step(i); return; }
    AMODE[i] = M_EDGE; AU[i] = 0; setEdge(i, from, nextHop(from, tgt));
  }
  function freeTo(i, x, y, st) { AMODE[i] = M_FREE; AGX[i] = x; AGY[i] = y; AST[i] = st; AEA[i] = Math.atan2(y - AY[i], x - AX[i]); }
  function surfTo(i, x, st) { AMODE[i] = M_SURF; AGX[i] = x; AST[i] = st; if (AY[i] > GY + 2) { AY[i] = groundY(AX[i]) - 8; } }
  function waitFor(i, t, st) { AMODE[i] = M_WAIT; ATM[i] = t; AST[i] = st; }

  function updAnts(dt) {
    const base = 135 * (1 + 0.2 * S.lv[0]), fy = GY + S.rain.flood * FLOODMAX, wet = S.rain.k;
    for (let i = 0; i < S.nA; i++) {
      let sp = base * ASP[i];
      if (AY[i] < fy && AY[i] > GY - 4) sp *= 0.4;
      const m = AMODE[i];
      if (m === M_EDGE) {
        AU[i] += sp * dt;
        while (AU[i] >= AL[i]) {
          const b = AB[i], left = AU[i] - AL[i];
          if (b === ATG[i]) { AX[i] = NX[b]; AY[i] = NY[b]; AA[i] = b; AMODE[i] = M_WAIT; ATM[i] = 99; step(i); break; }
          setEdge(i, b, nextHop(b, ATG[i])); AU[i] = left;
        }
        if (AMODE[i] === M_EDGE) { AX[i] = NX[AA[i]] + ADX[i] * AU[i]; AY[i] = NY[AA[i]] + ADY[i] * AU[i]; }
        APH[i] += sp * dt * 0.09;
      } else if (m === M_FREE) {
        const dx = AGX[i] - AX[i], dy = AGY[i] - AY[i], d = Math.hypot(dx, dy), s = sp * 0.75 * dt;
        if (d <= s) { AX[i] = AGX[i]; AY[i] = AGY[i]; step(i); } else { AX[i] += dx / d * s; AY[i] += dy / d * s; }
        APH[i] += s * 0.09;
      } else if (m === M_SURF) {
        const dx = AGX[i] - AX[i], s = sp * (wet > 0.3 ? 0.7 : 1) * dt;
        if (Math.abs(dx) <= s) { AX[i] = AGX[i]; AY[i] = groundY(AX[i]) - 8 + ALN[i] * 2; step(i); }
        else {
          const dir = dx > 0 ? 1 : -1; AX[i] += dir * s;
          const g = groundY(AX[i]), sl = Math.atan2(groundY(AX[i] + 4) - groundY(AX[i] - 4), 8);
          AY[i] = g - 8 + ALN[i] * 2; AEA[i] = dir > 0 ? sl : PI + sl;
        }
        APH[i] += s * 0.09;
      } else {
        ATM[i] -= dt; if (ATM[i] <= 0) step(i);
      }
      // smoothed render position with lane offset
      const mm = AMODE[i];
      const tx = mm === M_EDGE ? AX[i] - ADY[i] * ALN[i] * 5 : AX[i], ty = mm === M_EDGE ? AY[i] + ADX[i] * ALN[i] * 5 : AY[i];
      ARX[i] += (tx - ARX[i]) * 0.3; ARY[i] += (ty - ARY[i]) * 0.3;
      if (mm !== M_WAIT) AANG[i] += wrapA(AEA[i] - AANG[i]) * 0.22;
    }
  }

  // ---- ant brain ----
  function digWant() {
    let act = 0; for (const p of S.pj) if (p.on) act++;
    if (!act) return 0;
    return Math.max(1, Math.min(Math.floor(S.nA * 0.45), 2 + act * 7));
  }
  function pickProject() {
    let best = -1, bs = 1e9;
    for (let k = 0; k < S.pj.length; k++) { const p = S.pj[k]; if (!p.on) continue; const s = p.diggers / (p.kind === 0 && !p.player ? 1 : 2.5); if (s < bs) { bs = s; best = k; } }
    return best;
  }
  function assign(i) {
    const at = AA[i];
    if (AHUNT[i]) { AHUNT[i] = 0; S.bt.help = Math.max(0, S.bt.help - 1); }
    if (S.bt.on && S.bt.dead <= 0 && (AJOB[i] === 2 || (S.bt.help < S.bt.want && R() < 0.6))) {
      if (AJOB[i] === 1) { AJOB[i] = 0; S.nDig--; }
      if (AJOB[i] !== 2) { AHUNT[i] = 1; S.bt.help++; }
      travel(i, at, S.bt.tn, S_HUNT); return;
    }
    if (AJOB[i] === 2) {
      // patrol between the queen and the nearest chambers
      const c = S.ch[R() < 0.3 ? 0 : (R() * S.ch.length) | 0];
      const tgt = R() < 0.5 ? 1 + ((R() * (S.nN - 1)) | 0) : c.node >= 0 ? c.node : 0;
      travel(i, at, tgt, S_PAT); return;
    }
    const want = digWant();
    if (AJOB[i] === 1 && S.nDig > want) { AJOB[i] = 0; S.nDig--; }
    if (AJOB[i] === 0 && S.nDig < want) { AJOB[i] = 1; S.nDig++; }
    if (AJOB[i] === 1) {
      const p = pickProject();
      if (p < 0) { AJOB[i] = 0; S.nDig--; }
      else { const P = S.pj[p]; P.diggers++; AREF[i] = p; ASK[i] = 0; travel(i, at, P.phase === 1 ? S.ch[P.ref].node : P.tip, D_TO); return; }
    }
    // some workers tend the far tunnels (keeps the whole network alive)
    if (S.nN > 24 && R() < 0.22) { travel(i, at, 4 + ((R() * (S.nN - 4)) | 0), W_GO); return; }
    travel(i, at, 0, F_UP);
  }
  function leaveProject(i) { const p = S.pj[AREF[i]]; if (p) p.diggers = Math.max(0, p.diggers - 1); }

  function step(i) {
    switch (AST[i]) {
      case ST_ASSIGN: assign(i); break;
      // ---------------- forager ----------------
      case F_UP: {
        const k = chooseItem(ENTX);
        if (k < 0) { waitFor(i, 0.4, F_UP); AX[i] = NX[0]; AY[i] = NY[0]; break; }
        AREF[i] = k; S.items[k].res++;
        AX[i] = ENTX; AY[i] = groundY(ENTX) - 8;
        surfTo(i, S.items[k].x + (R() - 0.5) * 18, F_OUT); break;
      }
      case F_OUT: {
        const it = S.items[AREF[i]];
        if (it.alive && it.amt > 0) waitFor(i, 0.3, F_PICK);
        else { it.res = Math.max(0, it.res - 1); const k = chooseItem(AX[i]); if (k < 0) surfTo(i, ENTX, F_BACK); else { AREF[i] = k; S.items[k].res++; surfTo(i, S.items[k].x + (R() - 0.5) * 18, F_OUT); } }
        break;
      }
      case F_PICK: {
        const it = S.items[AREF[i]]; it.res = Math.max(0, it.res - 1);
        if (it.alive && it.amt > 0) {
          it.amt -= load(); ACAR[i] = it.kind === 3 ? 2 : it.kind + 1;
          if (it.amt <= 0) { it.alive = false; it.t = 1.2 + R() * 2; burst(it.x, groundY(it.x) - 10, 8, 120, 5 + (it.kind === 1 ? 1 : it.kind === 2 ? 2 : 0), 5, 0.6, 300, false); }
          if (RR() < 0.25) part(AX[i], AY[i] - 4, (RR() - 0.5) * 60, -60 - RR() * 60, 0.5, 3, it.kind === 1 ? 6 : it.kind === 2 ? 7 : 5, 400, false);
          S.popSfx -= 1; if (S.popSfx <= 0) { S.popSfx = 6 + (S.nA >> 5); sfx('pop', 4 + (S.popStreak % 10), 0.12); }
        }
        surfTo(i, ENTX, F_BACK); break;
      }
      case F_BACK: {
        AX[i] = NX[0]; AY[i] = NY[0];
        if (!ACAR[i]) { assign(i); break; }
        // drop at a pantry (most of the time) or at the queen
        let c = 0; let np = 0;
        for (let k = 1; k < S.ch.length; k++) if (S.ch[k].type === 1 && S.ch[k].built) np++;
        if (np && R() < 0.75) { let pick = (R() * np) | 0; for (let k = 1; k < S.ch.length; k++) if (S.ch[k].type === 1 && S.ch[k].built) { if (pick-- === 0) { c = k; break; } } }
        AREF[i] = c; travel(i, 0, S.ch[c].node, F_DOWN); break;
      }
      case F_DOWN: { const c = S.ch[AREF[i]]; freeTo(i, c.x + (R() - 0.5) * c.rx * 1.3, c.y + c.ry * (0.15 + R() * 0.4), F_IN); break; }
      case F_IN: waitFor(i, 0.2, F_DROP); break;
      case F_DROP: {
        const c = S.ch[AREF[i]];
        if (ACAR[i]) deliver(c, AX[i], AY[i], ACAR[i]);
        ACAR[i] = 0; freeTo(i, NX[c.node], NY[c.node], F_RET); break;
      }
      case F_RET: AA[i] = S.ch[AREF[i]].node; assign(i); break;
      // ---------------- digger ----------------
      case D_TO: {
        const p = S.pj[AREF[i]];
        if (!p || !p.on) { leaveProject(i); assign(i); break; }
        if (p.phase === 1 && AA[i] !== S.ch[p.ref].node) travel(i, AA[i], S.ch[p.ref].node, D_TO);
        else if (p.phase === 0 && AA[i] !== p.tip && Math.hypot(p.x - AX[i], p.y - AY[i]) > 40) travel(i, AA[i], p.tip, D_TO);
        else if (p.phase === 1) { const c = S.ch[p.ref], k = c.prog; freeTo(i, c.x + (R() - 0.5) * c.rx * 1.4 * Math.max(0.3, k), c.y + (R() - 0.3) * c.ry * Math.max(0.3, k), D_AT); }
        else freeTo(i, p.x - Math.cos(p.h) * 9 + (R() - 0.5) * 8, p.y - Math.sin(p.h) * 9 + (R() - 0.5) * 8, D_AT);
        break;
      }
      case D_AT: { const p = S.pj[AREF[i]]; if (p && p.on && p.phase === 0) AEA[i] = p.h; AANG[i] += wrapA(AEA[i] - AANG[i]) * 0.5; waitFor(i, 0.2 + R() * 0.08, D_STROKE); break; }
      case D_STROKE: {
        const p = S.pj[AREF[i]];
        if (p && p.on) digStroke(p, i);
        ASK[i]++;
        if (ASK[i] >= 10 || !p || !p.on) {
          leaveProject(i); ACAR[i] = 4;
          const from = p ? (p.phase === 1 && p.on ? S.ch[p.ref].node : p.tip) : 0;
          AX[i] = NX[from]; AY[i] = NY[from];
          travel(i, from, 0, D_UP);
        } else if (p.phase === 1) { const c = S.ch[p.ref], k = c.prog; freeTo(i, c.x + (R() - 0.5) * c.rx * 1.5 * Math.max(0.35, k), c.y + (R() - 0.4) * c.ry * Math.max(0.35, k), D_AT); }
        else freeTo(i, p.x - Math.cos(p.h) * 9 + (R() - 0.5) * 8, p.y - Math.sin(p.h) * 9 + (R() - 0.5) * 8, D_AT);
        break;
      }
      case D_UP: AX[i] = ENTX; AY[i] = groundY(ENTX) - 8; surfTo(i, ENTX + (R() < 0.5 ? -1 : 1) * (40 + R() * (60 + S.mound)), D_DUMP); break;
      case D_DUMP: waitFor(i, 0.15, D_DUMPED); break;
      case D_DUMPED: {
        ACAR[i] = 0; S.dirt++;
        if (RR() < 0.5) part(AX[i], AY[i], (RR() - 0.5) * 50, -40, 0.5, 3, 2, 300, false);
        surfTo(i, ENTX, D_BACK); break;
      }
      case D_BACK: AX[i] = NX[0]; AY[i] = NY[0]; AA[i] = 0; assign(i); break;
      // ---------------- soldier / hunter ----------------
      case S_PAT: waitFor(i, 0.8 + R() * 1.6, S_IDLE); break;
      case S_IDLE: assign(i); break;
      case S_HUNT: {
        const b = S.bt;
        if (!b.on || b.dead > 0) { assign(i); break; }
        const d = Math.hypot(b.x - AX[i], b.y - AY[i]);
        if (d < 90 && b.st > 0) freeTo(i, b.x + (R() - 0.5) * 70, b.y + (R() - 0.5) * 30, S_FIGHT);
        else if (AA[i] === b.tn) waitFor(i, 0.25, S_HUNT);
        else travel(i, AA[i], b.tn, S_HUNT);
        break;
      }
      case S_FIGHT: waitFor(i, 0.3, S_STRIKE); break;
      case S_STRIKE: {
        const b = S.bt;
        if (b.on && b.dead <= 0 && Math.hypot(b.x - AX[i], b.y - AY[i]) < 95) {
          b.hp -= AJOB[i] === 2 ? 1.3 : 0.5; if (S.f - b.hitT > 8) b.hurt = 0.12;
          part(AX[i] + (b.x - AX[i]) * 0.5, AY[i] + (b.y - AY[i]) * 0.5, (RR() - 0.5) * 200, (RR() - 0.5) * 200, 0.25, 4, 9, 0, true);
          if (S.f - b.hitT > 5) { b.hitT = S.f; sfx('hit', 0, 0.22); }
          AEA[i] = Math.atan2(b.y - AY[i], b.x - AX[i]); AANG[i] = AEA[i];
          freeTo(i, b.x + (R() - 0.5) * 80, b.y + (R() - 0.5) * 34, S_FIGHT);
        } else if (b.on && b.dead <= 0) { const n = nearestNode(AX[i], AY[i], 200); AA[i] = n < 0 ? b.tn : n; AX[i] = NX[AA[i]]; AY[i] = NY[AA[i]]; travel(i, AA[i], b.tn, S_HUNT); }
        else { const n = nearestNode(AX[i], AY[i]); AA[i] = n; assign(i); }
        break;
      }
      case W_GO: waitFor(i, 0.3 + R() * 0.8, W_WAIT); break;
      case W_WAIT: assign(i); break;
      default: assign(i);
    }
  }

  function deliver(c, x, y, kind) {
    const amt = load() * foodMult();
    S.food += amt; S.foodTot += amt; S.rateAcc += amt; c.store += amt; c.popAcc += amt;
    if (RR() < 0.35) part(x, y, (RR() - 0.5) * 50, -30 - RR() * 30, 0.4, 3, kind === 2 ? 6 : kind === 3 ? 7 : 5, 200, false);
  }

  // ---- tunnels / projects ----
  function newProject(fromNode, tx, ty, kind, ref, spd) {
    if (S.nN >= MAXN - 40) return null;
    let p = S.pj.find((q) => !q.on);
    if (!p) { if (S.pj.length >= MAXPJ) return null; p = {}; S.pj.push(p); }
    const h = Math.atan2(ty - NY[fromNode], tx - NX[fromNode]);
    Object.assign(p, { on: true, kind, ref, tip: fromNode, x: NX[fromNode], y: NY[fromNode], h, tx, ty, spd, phase: 0, diggers: 0, len: 0, maxLen: Math.hypot(tx - NX[fromNode], ty - NY[fromNode]) * 1.8 + 60, side: R() < 0.5 ? -1 : 1, player: false });
    return p;
  }
  function digStroke(p, i) {
    if (p.phase === 0) {
      advanceTip(p, 8 * p.spd);
      const l = layerAt(p.x, p.y);
      for (let k = 0; k < 2; k++) part(p.x + (RR() - 0.5) * 10, p.y + (RR() - 0.5) * 10, (RR() - 0.5) * 140 - Math.cos(p.h) * 60, -60 - RR() * 80, 0.45, 2.5 + RR() * 2.5, l, 520, false);
    } else {
      const c = S.ch[p.ref];
      const p0 = c.prog; c.prog = Math.min(1, c.prog + 1 / CT[c.type].work); if ((p0 < 0.1) !== (c.prog < 0.1) || (p0 < 0.55) !== (c.prog < 0.55)) S.lightDirty = true;
      carveEllipse(c.x, c.y, c.rx * (0.25 + 0.75 * c.prog), c.ry * (0.3 + 0.7 * c.prog));
      const l = layerAt(c.x, c.y);
      part(AX[i] + (RR() - 0.5) * 8, AY[i], (RR() - 0.5) * 160, -50 - RR() * 90, 0.45, 2.5 + RR() * 2.5, l, 520, false);
      if (c.prog >= 1) completeChamber(S.ch.indexOf(c), p);
    }
    S.digSfx -= 1; if (S.digSfx <= 0) { S.digSfx = 2 + (S.nDig >> 3); sfx('grain', RR() * 6 | 0, 0.2); }
  }
  function advanceTip(p, dist) {
    let d = dist;
    while (d > 0 && p.on && p.phase === 0) {
      const st = Math.min(d, 4); d -= st; p.len += st;
      const want = Math.atan2(p.ty - p.y, p.tx - p.x), late = p.len > p.maxLen;
      p.h += wrapA(want - p.h) * (late ? 1 : 0.16) + (late ? 0 : (R() - 0.5) * 0.3);
      if (!late) {
        const lx = p.x + Math.cos(p.h) * 30, ly = p.y + Math.sin(p.h) * 30;
        if (blocked(lx, ly, p)) p.h += p.side * 0.45;
      }
      p.x += Math.cos(p.h) * st; p.y += Math.sin(p.h) * st;
      if (p.x < 26) p.x = 26; if (p.x > W - 26) p.x = W - 26; if (p.y < GY + 24) p.y = GY + 24; if (p.y > SY1 - 50) p.y = SY1 - 50;
      carve(p.x, p.y, TR);
      if (Math.hypot(p.x - NX[p.tip], p.y - NY[p.tip]) >= SEG) p.tip = addNode(p.x, p.y, p.tip);
      if (Math.hypot(p.tx - p.x, p.ty - p.y) < 12) finishTunnel(p);
    }
  }
  function finishTunnel(p) {
    if (Math.hypot(p.tx - NX[p.tip], p.ty - NY[p.tip]) > 4) p.tip = addNode(p.tx, p.ty, p.tip);
    if (!S.firstTunnel && p.kind !== 0) { S.firstTunnel = true; game.moments.push({ frame: S.f, kind: 'first-tunnel', t: +S.t.toFixed(1), score: 3 }); }
    if (p.kind === 1) {
      const c = S.ch[p.ref]; c.node = p.tip; NC[p.tip] = p.ref; p.phase = 1;
    } else if (p.kind === 2) {
      p.on = false; crackPocket(p.ref);
      const c = S.ch.find((q) => q.type === 3 && q.ref === p.ref); if (c) { c.built = true; c.node = p.tip; } S.lightDirty = true;
    } else {
      p.on = false; carve(p.tx, p.ty, TR + 4);
    }
  }
  function updProjects(dt) {
    // autonomous branching: the colony keeps extending its own network as it grows
    let auto = 0; for (const p of S.pj) if (p.on && p.kind === 0 && !p.player) auto++;
    const maxAuto = S.nA < 15 ? 0 : 1 + Math.floor(S.nA / 160);
    S.autoT = (S.autoT || 0) - dt;
    if (auto < maxAuto && S.autoT <= 0 && S.nN < 30 + S.nA * 0.9) {
      S.autoT = 0.8;
      for (let tries = 0; tries < 8; tries++) {
        const n = 1 + ((R() * (S.nN - 1)) | 0);
        const a = (R() < 0.5 ? 0 : PI) + (R() - 0.5) * 1.3 + (R() < 0.35 ? PI / 2 * (R() < 0.8 ? 1 : -1) : 0);
        const len = 130 + R() * 150, tx = NX[n] + Math.cos(a) * len, ty = NY[n] + Math.sin(a) * len;
        if (tx < 50 || tx > W - 50 || ty < GY + 90 || ty > SY1 - 80) continue;
        if (nodeDist(tx, ty) < 75) continue;
        const probe = { kind: 0, ref: -1 }; if (blocked(tx, ty, probe)) continue;
        newProject(n, tx, ty, 0, -1, 1); break;
      }
    }
  }

  // ---- chambers ----
  function validSpot(type, x, y) {
    if (type === 3) return pocketAt(x, y) >= 0;
    const t = CT[type];
    if (x < 30 + t.rx || x > W - 30 - t.rx || y < GY + 110 || y > 1512) return false;
    for (const r of ROCKS) { const dx = (x - r[0]) / (t.rx + r[2] + 12), dy = (y - r[1]) / (t.ry + r[2] + 12); if (dx * dx + dy * dy < 1) return false; }
    for (const q of POCKETS) { const dx = (x - q[0]) / (t.rx + q[2] + 24), dy = (y - q[1]) / (t.ry + q[2] + 20); if (dx * dx + dy * dy < 1) return false; }
    for (const c of S.ch) { if (c.type === 3) continue; if (Math.abs(x - c.x) < t.rx + c.rx + 26 && Math.abs(y - c.y) < t.ry + c.ry + 26) return false; }
    if (Math.abs(x - ENTX) < t.rx + 20 && y < 640) return false;
    return true;
  }
  function pocketAt(x, y) {
    let best = -1, bd = 1e9;
    for (let k = 0; k < POCKETS.length; k++) { if (S.claimed[k]) continue; const q = POCKETS[k], d = Math.hypot(x - q[0], y - q[1]); if (d < q[2] + 110 && d < bd) { bd = d; best = k; } }
    return best;
  }
  function warn(t) { S.warn = 1.2; S.warnText = t; sfx('bounce', 0, 0.3); }
  function ring(x, y, col) { for (let k = 0; k < 18; k++) { const a = k / 18 * TAU; part(x + Math.cos(a) * 20, y + Math.sin(a) * 12, Math.cos(a) * 160, Math.sin(a) * 100, 0.45, 5, col === '#c9a6ff' ? 11 : 5, 0, true); } }
  function tryPlace(type, x, y) {
    const c$ = cost(type);
    if (S.food < c$) { warn('NEED ' + fmt(c$) + ' FOOD'); S.sel = -1; return false; }
    if (!validSpot(type, x, y)) { warn(type === 3 ? 'TAP A CRYSTAL OR WATER POCKET' : 'NO ROOM THERE'); return false; }
    S.food -= c$; S.cnt[type]++;
    if (type === 3) {
      const k = pocketAt(x, y), q = POCKETS[k]; S.claimed[k] = 1;
      const n = nearestNode(q[0], q[1]);
      const ci = S.ch.length; S.ch.push({ type: 3, ref: k, x: q[0], y: q[1], rx: q[2], ry: q[2] * 0.8, node: -1, built: false, prog: 0, t: 0, store: 0, popAcc: 0, popT: 0, acc: 0 });
      const p = newProject(n, q[0], q[1], 2, k, 2.6); if (p) p.chi = ci;
      ring(q[0], q[1], '#c9a6ff');
    } else {
      const t = CT[type], n = nearestNode(x, y);
      const ci = S.ch.length;
      S.ch.push({ type, x, y, rx: t.rx, ry: t.ry, node: -1, built: false, prog: 0, t: 0, store: 0, popAcc: 0, popT: 0, acc: 0 });
      newProject(n, x, y, 1, ci, 1.15);
      ring(x, y, CT[type].col);
    }
    sfx('snap', 0, 0.5); sfx('click', 0, 0.5); S.sel = -1;
    game.moments.push({ frame: S.f, kind: 'place', type: CT[type].id, t: +S.t.toFixed(1), score: 1 });
    return true;
  }
  function completeChamber(ci, p) {
    const c = S.ch[ci]; c.built = true; c.prog = 1; c.t = 0; p.on = false; S.lightDirty = true;
    spill(c.x, c.y, c.rx, c.ry, c.type === 2 ? A.glow.cyan : A.glow.warm, 0.22);
    S.built[c.type]++;
    recomputeCap();
    burst(c.x, c.y, 30, 260, c.type === 0 ? 12 : c.type === 1 ? 5 : 10, 6, 0.8, 0, true);
    num(CT[c.type].name + ' READY', c.x, c.y - c.ry - 30, CT[c.type].col, 40);
    sfx('lantern', c.type, 0.45); sfx('chime', 8, 0.3);
    game.moments.push({ frame: S.f, kind: 'chamber', type: CT[c.type].id, t: +S.t.toFixed(1), score: 2 });
  }
  function recomputeCap() { let c = 20; for (const ch of S.ch) if (ch.built && ch.type >= 0) c += CT[ch.type].house; S.cap = c; }
  function crackPocket(k) {
    const q = POCKETS[k]; S.opened[k] = 1;
    const rn = makeRng(k * 13 + 5);
    S.sx.save(); S.sx.globalCompositeOperation = 'source-over'; drawPocket(S.sx, q[0], q[1] - SY0, q[2], q[3], rn, true); S.sx.restore();
    carve(q[0], q[1] - q[2] * 0.2, TR + 4); S.lightDirty = true;
    spill(q[0], q[1], q[2] * 1.2, q[2], q[3] === 0 ? A.glow.violet : A.glow.blue, 0.3);
    if (q[3] === 0) {
      S.crystals++; const bonus = Math.round(150 + S.rate * 14 + S.foodTot * 0.08);
      S.food += bonus; S.foodTot += bonus;
      banner('CRYSTALS!', '+' + fmt(bonus) + ' FOOD  ·  +20% HAUL', '#d8c2ff');
      burst(q[0], q[1], 60, 420, 11, 7, 1.1, 0, true); burst(q[0], q[1], 30, 300, 9, 5, 0.8, 0, true);
      num('+' + fmt(bonus), q[0], q[1] - 40, '#e9dcff', 58);
      sfx('jar', 4, 0.6); sfx('win', 0, 0.5); sfx('lantern', 4, 0.4);
    } else {
      S.water++;
      banner('WATER POCKET!', 'FUNGUS GROWS +60%', '#9fdcff');
      burst(q[0], q[1], 50, 360, 8, 7, 1.0, 200, false);
      sfx('whoosh', 0, 0.5); sfx('jar', 1, 0.5); sfx('chime', 10, 0.4);
    }
    S.shake += 8; S.flash = 0.3; S.flashCol = q[3] === 0 ? '#e9dcff' : '#d6f2ff';
    game.moments.push({ frame: S.f, kind: q[3] === 0 ? 'crystal' : 'water', t: +S.t.toFixed(1), score: 5 });
  }
  function buyUpgrade(u) {
    const c$ = ucost(u);
    if (S.lv[u] >= UPG[u].max) { warn('MAXED'); return; }
    if (S.food < c$) { warn('NEED ' + fmt(c$) + ' FOOD'); return; }
    S.food -= c$; S.lv[u]++;
    const [bx, by, bw, bh] = UB(u);
    burst(bx + bw / 2, by + bh / 2, 26, 380, u === 0 ? 8 : u === 1 ? 5 : 12, 6, 0.7, 0, true);
    num(UPG[u].name + ' ' + S.lv[u] + '!', bx + bw / 2, PANEL_Y - 70, UPG[u].col, 50);
    sfx('win', 0, 0.5); sfx('combo', 4 + S.lv[u], 0.35); S.flash = 0.12; S.flashCol = '#fff';
    game.moments.push({ frame: S.f, kind: 'upgrade', up: UPG[u].id, lv: S.lv[u], t: +S.t.toFixed(1), score: 2 });
  }
  function updChambers(dt) {
    let fr = 0;
    for (const c of S.ch) {
      c.t += dt;
      if (!c.built) continue;
      if (c.type === 2) {
        const r = (3 + S.nA * 0.012) * (1 + 0.6 * S.water) * (1 + 0.15 * S.lv[0]); fr += r;
        c.acc += r * dt; S.food += r * dt; S.foodTot += r * dt; c.popAcc += r * dt;
        if (RR() < dt * 3) part(c.x + (RR() - 0.5) * c.rx * 1.4, c.y + c.ry * 0.3, (RR() - 0.5) * 20, -30 - RR() * 30, 1.2, 4, 10, -10, true);
      }
      c.popT -= dt;
      if (c.popT <= 0 && c.popAcc >= 1) {
        c.popT = (c.type === 2 ? 1.8 : 1.1) + Math.min(1.4, S.ch.length * 0.05);
        num('+' + fmt(c.popAcc), c.x + (RR() - 0.5) * 40, c.y - c.ry - 8, c.type === 2 ? '#a8ffe2' : '#ffe48a', Math.min(46, 30 + Math.log10(c.popAcc + 1) * 5));
        c.popAcc = 0;
        S.popGap = 0; S.popStreak++;
        if (S.f - (S.lastPopSfx || -99) > 10) { S.lastPopSfx = S.f; sfx('pop', S.popStreak % 14, 0.2); }
      }
    }
    S.fungusRate = fr;
  }

  // ---- events: rain ----
  function updRain(dt) {
    const r = S.rain;
    if (!r.on && S.t >= r.next && S.nA >= 20) {
      r.on = true; r.t = 0; r.n++; r.dur = 7;
      banner('RAINSTORM!', 'THE TUNNELS ARE FLOODING', '#9fdcff'); sfx('whoosh', 0, 0.6); sfx('boom', 5, 0.5); S.flash = 0.5; S.flashCol = '#e6f4ff';
      game.moments.push({ frame: S.f, kind: 'rain', t: +S.t.toFixed(1), score: 5 });
    }
    if (r.on) {
      r.t += dt; r.k = Math.min(1, r.k + dt * 0.8);
      r.flood = Math.min(1, r.flood + dt * 0.22);
      if (r.t > 3.2 && r.t - dt <= 3.2) { sfx('boom', 6, 0.35); S.flash = 0.3; }
      if (RR() < dt * 30) part(ENTX + (RR() - 0.5) * 20, GY - 4, (RR() - 0.5) * 30, 120 + RR() * 120, 0.6, 3, 8, 500, false);
      if (r.t > r.dur) { r.on = false; r.next = S.t + 78 + R() * 30; banner('THE WATER DRAINS', '', '#9fdcff'); }
    } else {
      r.k = Math.max(0, r.k - dt * 0.5);
      r.flood = Math.max(0, r.flood - dt * 0.14);
    }
    if (r.k > 0.01) for (let i = 0; i < NRAIN; i++) {
      RNY[i] += (900 + 300 * RNS[i]) * dt; RNX[i] -= 160 * dt;
      if (RNY[i] > groundY(Math.max(0, Math.min(W - 1, RNX[i])))) {
        if (RR() < 0.25 * r.k) part(RNX[i], RNY[i] - 2, (RR() - 0.5) * 80, -60 - RR() * 60, 0.25, 2, 8, 500, false);
        RNY[i] = -20 - RR() * 200; RNX[i] = RR() * (W + 300) - 50;
      }
    }
  }

  // ---- events: beetle ----
  function updBeetle(dt) {
    const b = S.bt;
    if (!b.on && S.t >= b.next && S.nA >= 50 && S.nN > 30) {
      // tunnel in from the side toward a node far from the queen
      let best = -1, bs = -1;
      for (let i = 4; i < S.nN; i++) { if (NY[i] < GY + 200 || NY[i] > 1350 || NX[i] < 190 || NX[i] > W - 190) continue; const s = Math.abs(NX[i] - ENTX) + NY[i] * 0.3; if (s > bs) { bs = s; best = i; } }
      if (best < 0) { b.next = S.t + 10; return; }
      b.on = true; b.st = 0; b.dead = 0; b.n++; b.tn = best; b.dir = NX[best] < ENTX ? 1 : -1;
      b.x = b.dir > 0 ? -60 : W + 60; b.y = NY[best]; b.max = b.hp = 90 + S.nA * 0.9; b.help = 0; b.want = 14 + Math.floor(S.nA * 0.12); b.eatT = 0;
      b.dx0 = NX[best] - b.x; b.dy0 = NY[best] - b.y; const L = Math.hypot(b.dx0, b.dy0); b.dx0 /= L; b.dy0 /= L;
      banner('BEETLE ATTACK!', 'SOLDIERS, TO ARMS!', '#ff8a6b'); sfx('boom', 3, 0.6); sfx('lose', 0, 0.25); S.shake += 10;
      game.moments.push({ frame: S.f, kind: 'beetle', t: +S.t.toFixed(1), score: 6 });
    }
    if (!b.on) return;
    b.ph += dt * 7; b.hurt = Math.max(0, b.hurt - dt);
    if (b.dead > 0) { b.dead += dt; if (b.dead > 1.2) { b.on = false; b.next = S.t + 95 + R() * 30; } return; }
    if (b.hp <= 0) {
      b.dead = 0.001; const bonus = Math.round(80 + S.rate * 10);
      S.food += bonus; S.foodTot += bonus;
      burst(b.x, b.y, 50, 420, 10, 7, 0.9, 0, true); burst(b.x, b.y, 30, 260, 3, 5, 0.8, 400, false);
      banner('BEETLE DEFEATED!', '+' + fmt(bonus) + ' FOOD', '#ffd36b'); num('+' + fmt(bonus), b.x, b.y - 60, '#ffe48a', 60);
      sfx('boom', 2, 0.7); sfx('win', 0, 0.55); S.shake += 14;
      game.moments.push({ frame: S.f, kind: 'beetle-win', t: +S.t.toFixed(1), score: 6 });
      return;
    }
    const sp = 52;
    if (b.st === 0) {
      b.x += b.dx0 * sp * dt; b.y += b.dy0 * sp * dt;
      if (S.f % 3 === 0) { if (b.x > 0 && b.x < W) carve(b.x, b.y, 22); }
      if (RR() < dt * 20 && b.x > 0 && b.x < W) part(b.x + b.dx0 * 30, b.y, (RR() - 0.5) * 160, -60 - RR() * 80, 0.5, 4, layerAt(b.x, b.y), 520, false);
      if (Math.hypot(NX[b.tn] - b.x, NY[b.tn] - b.y) < 6) { b.st = 1; b.a = b.tn; b.b = nextHop(b.tn, S.ch[0].node); b.u = 0; }
    } else if (b.st === 1) {
      const fighting = S.nA && countNear(b.x, b.y) > 2;
      if (!fighting) {
        const dx = NX[b.b] - NX[b.a], dy = NY[b.b] - NY[b.a], L = Math.hypot(dx, dy) || 1;
        b.u += sp * 0.7 * dt;
        if (b.u >= L) { b.a = b.b; b.u = 0; b.tn = b.a; if (b.a === S.ch[0].node) b.st = 2; else b.b = nextHop(b.a, S.ch[0].node); }
        const dx2 = NX[b.b] - NX[b.a], dy2 = NY[b.b] - NY[b.a], L2 = Math.hypot(dx2, dy2) || 1;
        b.x = NX[b.a] + dx2 / L2 * b.u; b.y = NY[b.a] + dy2 / L2 * b.u; if (Math.abs(dx2) > 1) b.dir = dx2 > 0 ? 1 : -1;
      }
      if (fighting && S.f % 40 === 0) { sfx('snap', 0, 0.25); S.shake += 2; burst(b.x + b.dir * 34, b.y, 6, 200, 9, 3, 0.3, 0, true); }
    } else {
      b.eatT -= dt; if (b.eatT <= 0) { b.eatT = 0.6; const s = Math.min(S.food, Math.max(2, S.food * 0.04)); S.food -= s; num('-' + fmt(s), b.x, b.y - 50, '#ff8a6b', 40); }
    }
  }
  function countNear(x, y) {
    let n = 0; for (let i = 0; i < S.nA; i++) { if ((AST[i] === S_FIGHT || AST[i] === S_STRIKE) && Math.abs(AX[i] - x) < 90 && Math.abs(AY[i] - y) < 60) { n++; if (n > 2) break; } }
    return n;
  }

  // =====================================================================================
  // bot
  // =====================================================================================
  function bestSpot(type) {
    const t = CT[type]; let best = null, bs = -1e9;
    for (let k = 0; k < 90; k++) {
      const x = 40 + t.rx + R() * (W - 80 - 2 * t.rx), y = GY + 130 + R() * (1500 - GY - 130);
      if (!validSpot(type, x, y)) continue;
      let md = 400; for (const c of S.ch) { const d = Math.hypot(x - c.x, (y - c.y) * 1.4); if (d < md) md = d; }
      const nd = nodeDist(x, y);
      // spread over the screen, close to the network, gradually deeper
      const s = Math.min(md, 330) * 1.0 - nd * 0.45 - Math.abs(y - (600 + S.ch.length * 38)) * 0.25 + R() * 40;
      if (s > bs) { bs = s; best = [x, y]; }
    }
    return best;
  }
  function botPush(...acts) { S.bot.q.push(...acts); }
  function bot(dt) {
    const b = S.bot, c = game.cursor;
    if (b.qi < b.q.length) {
      const a = b.q[b.qi]; b.at += dt;
      if (a.k === 'move') {
        if (b.at === dt) { b.sx = c.x; b.sy = c.y; }
        const k = Math.min(1, b.at / a.d), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        c.x = b.sx + (a.x - b.sx) * e; c.y = b.sy + (a.y - b.sy) * e; S.hx = c.x; S.hy = c.y; S.hover = true;
        if (k >= 1) { b.qi++; b.at = 0; }
      } else if (a.k === 'tap') {
        if (b.at === dt) { c.down = true; game.pointer('down', c.x, c.y); }
        if (b.at > 0.12) { c.down = false; b.qi++; b.at = 0; }
      } else if (a.k === 'wait') { if (b.at >= a.d) { b.qi++; b.at = 0; } }
      if (b.qi >= b.q.length) { b.q.length = 0; b.qi = 0; }
      return;
    }
    b.think -= dt; if (b.think > 0) return; b.think = 0.45;
    const pend = S.nA + pendingAnts(), nearCap = pend >= S.cap * 0.8;
    let act = 0; for (const p of S.pj) if (p.on && p.kind !== 0) act++;
    const busy = act >= (S.nA < 40 ? 1 : 2 + Math.floor(S.nA / 180));
    const build = (type) => {
      if (type === 3) {
        let pk = -1, pd = 1e9; for (let k = 0; k < POCKETS.length; k++) { if (S.claimed[k]) continue; const d = nodeDist(POCKETS[k][0], POCKETS[k][1]); if (d < pd) { pd = d; pk = k; } }
        if (pk < 0) return false;
        const [bx, by, bw, bh] = BB(3);
        botPush({ k: 'move', x: bx + bw / 2, y: by + bh / 2, d: 0.35 }, { k: 'tap' }, { k: 'move', x: POCKETS[pk][0] + 10, y: POCKETS[pk][1] + 6, d: 0.45 }, { k: 'wait', d: 0.12 }, { k: 'tap' }, { k: 'wait', d: 0.2 });
        return true;
      }
      const sp = bestSpot(type); if (!sp) return false;
      const [bx, by, bw, bh] = BB(type);
      botPush({ k: 'move', x: bx + bw / 2, y: by + bh / 2, d: 0.35 }, { k: 'tap' }, { k: 'move', x: sp[0], y: sp[1], d: 0.45 }, { k: 'wait', d: 0.12 }, { k: 'tap' }, { k: 'wait', d: 0.2 });
      return true;
    };
    const upg = (u) => { const [bx, by, bw, bh] = UB(u); botPush({ k: 'move', x: bx + bw / 2, y: by + bh / 2, d: 0.35 }, { k: 'tap' }, { k: 'wait', d: 0.25 }); };
    // 1. drill a pocket once the colony has some spare food
    if (!busy && S.t > 70 && S.food >= cost(3) && !S.pj.some((p) => p.on && p.kind === 2) && S.food > cost(3) * 1.1 && build(3)) return;
    // 2. housing when crowded
    if (nearCap && !busy) {
      const t = S.cnt[0] <= S.cnt[1] + 1 ? 0 : 1;
      if (S.food >= cost(t) && build(t)) return;
      if (S.food >= cost(1 - t) && cost(1 - t) < cost(t) * 0.8 && build(1 - t)) return;
    }
    if (!busy && S.t > 40 && S.cnt[2] < 1 + S.cnt[0] / 2 && S.food >= cost(2) && build(2)) return;
    // 3. upgrades (cheapest first) when they are not starving construction
    let bu = -1, bc = 1e18; for (let u = 0; u < 3; u++) { if (S.lv[u] >= UPG[u].max) continue; const c$ = ucost(u); if (c$ < bc) { bc = c$; bu = u; } }
    const housing = Math.min(cost(0), cost(1));
    if (bu >= 0 && S.food >= bc && (!nearCap || bc < housing * 0.6 || busy || S.food > bc * 3) && S.t > 8) { upg(bu); return; }
    // 4. a fungus garden every couple of nurseries
    if (!busy && S.cnt[2] < 1 + S.cnt[0] / 2 && S.food >= cost(2) && S.t > 25 && build(2)) return;
    // 5. spare food: more housing
    if (!busy && S.food >= housing * 1.4) { if (build(S.cnt[0] <= S.cnt[1] ? 0 : 1)) return; }
  }

  // =====================================================================================
  // render
  // =====================================================================================
  function render(ctx) {
    const sh = S.shake, ox = sh ? Math.sin(S.t * 93) * sh * 0.6 : 0, oy = sh ? Math.cos(S.t * 81) * sh * 0.6 : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.translate(ox, oy);
    drawSky(ctx, S.rain.k);
    drawWorld(ctx, false);
    ctx.restore();
    // hook: before/after split (rec seed >= 10000)
    const hk = S.hookT >= 0 && S.t >= S.hookT ? S.t - S.hookT : -1;
    let div = -100;
    if (hk >= 0 && hk < 2.2) {
      const k = Math.max(0, Math.min(1, (hk - 1.0) / 0.9)); div = 540 - (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2) * 580;
      if (div > -10) drawHookLeft(ctx, div, hk);
    }
    drawUI(ctx, hk >= 0 && hk < 2.2 ? Math.max(0, Math.min(1, (hk - 1.7) / 0.5)) : 1);
    if (div > -10) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fillRect(div - 3, 0, 6, PANEL_Y);
      ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(A.glow.white, div - 30, PANEL_Y / 2 - 30, 60, 60); ctx.globalCompositeOperation = 'source-over';
      tag(ctx, '1 ANT', Math.min(div / 2, 270), 300, 1, hk);
      tag(ctx, fmt(S.nA) + ' ANTS', div + (W - div) / 2, 300, 0, hk);
    }
    if (S.flash > 0) { ctx.globalAlpha = Math.min(0.6, S.flash); ctx.fillStyle = S.flashCol; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  }
  function tag(ctx, s, x, y, left, hk) {
    const a = Math.min(1, hk * 5);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y); const pop = hk < 0.15 ? 0.6 + hk / 0.15 * 0.5 : hk < 0.25 ? 1.1 - (hk - 0.15) : 1; ctx.scale(pop, pop);
    ctx.font = '900 70px "Segoe UI", "Arial Black", sans-serif'; const w = ctx.measureText(s).width + 60;
    ctx.fillStyle = left ? 'rgba(30,20,12,0.85)' : 'rgba(255,200,80,0.95)'; rr(ctx, -w / 2, -52, w, 104, 52); ctx.fill();
    txt(ctx, s, 0, 2, 70, left ? '#fff' : '#2a1606', 'center');
    ctx.restore();
  }
  function drawHookLeft(ctx, div, hk) {
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, div, PANEL_Y); ctx.clip();
    drawSky(ctx, 0);
    ctx.drawImage(A.tun, 0, SY0);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8; ctx.drawImage(A.glow.warm, ENTX - 150, 548 - 110, 300, 220); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(A.soil0, 0, SY0);
    ctx.drawImage(A.grass, 0, A.GO);
    ctx.fillStyle = '#1b0e07'; ctx.beginPath(); ctx.ellipse(ENTX, baseGround(ENTX) + 3, 16, 6, 0, 0, TAU); ctx.fill();
    ctx.drawImage(A.queen[(S.f >> 4) & 1], ENTX - 85 - 6, 548 - 58 + 4);
    // the lone worker walks up the shaft and out onto the grass
    const u = (hk * 0.55) % 1;
    let x, y, ang;
    if (u < 0.45) { const k = u / 0.45; x = ENTX + Math.sin((530 - k * 120) * 0.05) * 3; y = 530 - k * 125; ang = -PI / 2; }
    else { const k = (u - 0.45) / 0.55; x = ENTX + k * 170; y = baseGround(x) - 8; ang = 0; }
    const c = Math.cos(ang), s = Math.sin(ang), fr = ((hk * 12) | 0) & 3;
    ctx.setTransform(c * 1.3, s * 1.3, -s * 1.3, c * 1.3, x, y); ctx.drawImage(A.ants, fr * A.AFW, 0, A.AFW, A.AFH, -A.AFW / 2, -A.AFH / 2, A.AFW, A.AFH);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.restore();
  }
  function drawSky(ctx, k) {
    ctx.drawImage(A.sky, 0, 0);
    for (let i = 0; i < 3; i++) { const x = ((i * 410 + S.t * (8 + i * 4)) % (W + 360)) - 300; ctx.globalAlpha = 0.9; ctx.drawImage(A.clouds[i], x, 30 + i * 70); }
    ctx.globalAlpha = 1;
    if (k > 0.01) {
      ctx.fillStyle = `rgba(48,62,86,${0.62 * k})`; ctx.fillRect(0, 0, W, GY + 10);
      for (let i = 0; i < 3; i++) { const x = ((i * 360 + S.t * 30) % (W + 300)) - 250; ctx.globalAlpha = 0.6 * k; ctx.filter = 'none'; ctx.drawImage(A.clouds[(i + 1) % 3], x, -10 + i * 40, 420, 170); }
      ctx.globalAlpha = 1;
    }
  }
  function drawWorld(ctx) {
    // tunnel interiors + warm chamber light (only visible where the soil has been dug)
    if (S.lightDirty && S.f - S.lightAt >= 20) bakeLight();
    const flood = S.rain.flood > 0.005;
    ctx.drawImage(flood ? A.tunLit : A.world, 0, SY0);
    ctx.globalCompositeOperation = 'lighter';
    if (S.bt.on && S.bt.dead <= 0) { ctx.globalAlpha = 0.5; ctx.drawImage(A.glow.red, S.bt.x - 120, S.bt.y - 90, 240, 180); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // flood water
    if (flood) {
      const fy = GY + S.rain.flood * FLOODMAX;
      const g = ctx.createLinearGradient(0, GY, 0, fy);
      g.addColorStop(0, 'rgba(110,190,255,0.55)'); g.addColorStop(1, 'rgba(40,110,200,0.8)');
      ctx.fillStyle = g; ctx.fillRect(0, GY - 10, W, fy - GY + 10);
      ctx.strokeStyle = 'rgba(220,245,255,0.9)'; ctx.lineWidth = 3; ctx.beginPath();
      for (let x = 0; x <= W; x += 20) { const y = fy + Math.sin(x * 0.04 + S.t * 4) * 3; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.stroke();
    }
    if (flood) ctx.drawImage(A.soilLayer, 0, SY0);
    // pocket twinkles
    for (let k = 0; k < POCKETS.length; k++) {
      const q = POCKETS[k]; if (S.opened[k]) continue;
      const tw = 0.5 + 0.5 * Math.sin(S.t * 3 + k * 2.1);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.25 + 0.35 * tw + (S.sel === 3 ? 0.3 : 0);
      ctx.drawImage(q[3] === 0 ? A.glow.violet : A.glow.blue, q[0] - q[2] * 1.8, q[1] - q[2] * 1.6, q[2] * 3.6, q[2] * 3.2);
      ctx.globalAlpha = tw; ctx.drawImage(A.glow.white, q[0] - 16 + Math.sin(k * 7) * q[2] * 0.5, q[1] - 16 - q[2] * 0.3, 32, 32);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (S.sel === 3 && !S.claimed[k]) { ctx.strokeStyle = `rgba(230,210,255,${0.5 + 0.5 * tw})`; ctx.lineWidth = 5; ctx.setLineDash([14, 10]); ctx.beginPath(); ctx.ellipse(q[0], q[1], q[2] * 1.5 + tw * 6, q[2] * 1.2 + tw * 5, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]); }
    }
    drawChambers(ctx);
    // surface: grass, mound, entrance, food
    ctx.drawImage(A.grass, 0, A.GO);
    drawMound(ctx);
    for (const it of S.items) {
      if (!it.alive) continue;
      const sc = 0.45 + 0.55 * Math.sqrt(Math.max(0, it.amt) / it.max), img = A.items[it.kind], s = img.width * sc;
      ctx.drawImage(img, it.x - s / 2, groundY(it.x) - s * 0.8 + 4, s, s);
    }
    drawAnts(ctx);
    drawBeetleR(ctx);
    drawParts(ctx);
    if (S.rain.k > 0.01) {
      ctx.strokeStyle = `rgba(210,230,255,${0.55 * S.rain.k})`; ctx.lineWidth = 2; ctx.beginPath();
      for (let i = 0; i < NRAIN; i++) { if (RNY[i] < 0) continue; ctx.moveTo(RNX[i], RNY[i]); ctx.lineTo(RNX[i] + 7, RNY[i] - 34 * RNS[i]); }
      ctx.stroke();
    }
    // floating numbers
    for (let k = 0; k < MAXNUM; k++) {
      if (NUL[k] <= 0) continue;
      const age = 1.1 - NUL[k], pop = age < 0.1 ? 0.5 + age * 6 : age < 0.2 ? 1.1 - (age - 0.1) : 1;
      ctx.save(); ctx.globalAlpha = Math.min(1, NUL[k] / 0.3); ctx.translate(NUX[k], NUY[k]); ctx.scale(pop, pop);
      txt(ctx, NUT[k], 0, 0, NUS[k], NUC[k], 'center', true); ctx.restore();
    }
    // ghost placement
    if (S.sel >= 0 && S.hover && S.hy < PANEL_Y - 10 && S.hy > GY) {
      const ok = validSpot(S.sel, S.hx, S.hy), t = CT[S.sel];
      if (S.sel === 3) {
        const k = pocketAt(S.hx, S.hy);
        if (k >= 0) { const q = POCKETS[k]; ctx.strokeStyle = '#e9dcff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(q[0], q[1], q[2] * 1.6, q[2] * 1.3, 0, 0, TAU); ctx.stroke(); }
      } else {
        ctx.fillStyle = ok ? rgba(t.col, 0.28) : 'rgba(255,70,70,0.3)'; ctx.strokeStyle = ok ? t.col : '#ff5a5a'; ctx.lineWidth = 5; ctx.setLineDash([16, 10]);
        ctx.beginPath(); ctx.ellipse(S.hx, S.hy, t.rx, t.ry, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
        ctx.drawImage(A.icons[t.icon], S.hx - 30, S.hy - 30, 60, 60);
      }
    }
  }
  // chamber light is baked into a copy of the tunnel interior (rebuilt only when chambers change)
  function bakeLight() {
    S.lightDirty = false; S.lightAt = S.f;
    const x = A.tunLit.getContext('2d');
    x.globalCompositeOperation = 'copy'; x.globalAlpha = 1; x.drawImage(A.tun, 0, 0);
    x.globalCompositeOperation = 'lighter';
    for (const c of S.ch) {
      if (c.type === 3) { if (c.built) { x.globalAlpha = 0.9; const g = POCKETS[c.ref][3] === 0 ? A.glow.violet : A.glow.blue; x.drawImage(g, c.x - 170, c.y - 140 - SY0, 340, 280); } continue; }
      if (c.prog <= 0 && !c.built) continue;
      const k = c.built ? 1 : c.prog * 0.6, g = c.type === 2 ? A.glow.cyan : A.glow.warm;
      x.globalAlpha = 0.85 * k; x.drawImage(g, c.x - c.rx * 2.2, c.y - c.ry * 2.6 - SY0, c.rx * 4.4, c.ry * 5.2);
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    const w = S.wx; w.globalCompositeOperation = 'copy'; w.drawImage(A.tunLit, 0, 0); w.globalCompositeOperation = 'source-over'; w.drawImage(A.soilLayer, 0, 0);
  }
  // warm light spill painted onto the soil around a finished room
  function spill(x0, y0, rx, ry, glow, a) {
    const c = S.sx; c.save(); c.globalCompositeOperation = 'source-atop'; c.globalAlpha = a;
    c.drawImage(glow, x0 - rx * 2.6, y0 - ry * 3.4 - SY0, rx * 5.2, ry * 6.8); c.restore(); S.lightDirty = true;
  }
  function drawMound(ctx) {
    const m = S.mound, w = Math.sqrt(S.mw2 / 2) * 2.4;
    ctx.save();
    ctx.beginPath(); ctx.moveTo(ENTX - w, baseGround(ENTX - w) + 4);
    for (let x = ENTX - w; x <= ENTX + w; x += 8) ctx.lineTo(x, groundY(x) + (Math.sin(x * 0.7) + Math.sin(x * 1.3)) * 1.2);
    ctx.lineTo(ENTX + w, baseGround(ENTX + w) + 4); ctx.closePath();
    if (!S.dirtPat) S.dirtPat = ctx.createPattern(A.dirt, 'repeat');
    ctx.fillStyle = S.dirtPat; ctx.fill();
    const g = ctx.createLinearGradient(0, GY - m, 0, GY + 6); g.addColorStop(0, 'rgba(255,230,190,0.18)'); g.addColorStop(1, 'rgba(60,30,10,0.35)');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(80,48,24,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    const ey = groundY(ENTX) + 4;
    ctx.fillStyle = '#1b0e07'; ctx.beginPath(); ctx.ellipse(ENTX, ey, 18, 7, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(230,190,140,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(ENTX, ey + 1, 19, 8, 0, 0.1, PI - 0.1); ctx.stroke();
  }
  function drawChambers(ctx) {
    for (let ci = 0; ci < S.ch.length; ci++) {
      const c = S.ch[ci];
      if (c.type === -1) {
        ctx.drawImage(A.queen[(S.f >> 4) & 1], c.x - 91, c.y - 54 + Math.sin(S.t * 2) * 1.5);
        continue;
      }
      if (c.type === 3) {
        if (!c.built) continue;
        const q = POCKETS[c.ref], tw = 0.5 + 0.5 * Math.sin(S.t * 4 + ci);
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.5 + 0.3 * tw;
        ctx.drawImage(q[3] === 0 ? A.glow.violet : A.glow.blue, q[0] - q[2] * 1.4, q[1] - q[2] * 1.2, q[2] * 2.8, q[2] * 2.4);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        continue;
      }
      const t = CT[c.type];
      if (!c.built) {
        // blueprint: dashed outline + icon + progress ring
        const a = 0.55 + 0.25 * Math.sin(S.t * 5);
        ctx.strokeStyle = rgba(t.col, a); ctx.lineWidth = 4; ctx.setLineDash([14, 10]); ctx.lineDashOffset = -S.t * 30;
        ctx.beginPath(); ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
        ctx.globalAlpha = 0.9; ctx.drawImage(A.icons[t.icon], c.x - 26, c.y - 26, 52, 52); ctx.globalAlpha = 1;
        if (c.prog > 0) { ctx.strokeStyle = t.col; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(c.x, c.y, 34, -PI / 2, -PI / 2 + TAU * c.prog); ctx.stroke(); }
        continue;
      }
      const grow = Math.min(1, c.t / 0.5), fy = c.y + c.ry * 0.62;
      if (c.type === 0) {
        const n = 6;
        for (let k = 0; k < n; k++) { const x = c.x - c.rx * 0.6 + k * (c.rx * 1.2 / (n - 1)), y = fy - 8 - (k % 2) * 6; ctx.drawImage(k % 3 === 1 ? A.larva : A.egg, x - 12, y - 14 + Math.sin(S.t * 3 + k) * (k % 3 === 1 ? 1.5 : 0)); }
      } else if (c.type === 1) {
        const k = Math.min(1, 0.25 + Math.log10(c.store + 1) / 4) * grow;
        ctx.drawImage(A.pile, c.x - 75 * k, fy - 54 * k, 150 * k, 60 * k);
      } else if (c.type === 2) {
        for (let k = 0; k < 5; k++) {
          const g = Math.min(1, Math.max(0, (c.t - k * 0.4) / 1.5)) * (0.7 + 0.3 * ((k * 7) % 3) / 2); if (g <= 0) continue;
          const x = c.x - c.rx * 0.65 + k * c.rx * 0.32, s = 0.55 + g * 0.5;
          ctx.drawImage(A.mush, x - 30 * s, fy - 66 * s, 60 * s, 70 * s);
        }
      }
      if (c.t < 0.6) { ctx.globalAlpha = 1 - c.t / 0.6; ctx.strokeStyle = t.col; ctx.lineWidth = 8; ctx.beginPath(); ctx.ellipse(c.x, c.y, c.rx * (1 + c.t), c.ry * (1 + c.t), 0, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; }
    }
    // eggs waiting to hatch
    for (let i = 0; i < S.eggs; i++) { const wob = ET[i] < 0.5 ? Math.sin(S.t * 40) * 1.5 : 0; ctx.drawImage(A.egg, EX[i] - 12 + wob, EY[i] - 15, 24, 30); }
  }
  function drawAnts(ctx) {
    const img = A.ants, fw = A.AFW, fh = A.AFH, hw = fw / 2, hh = fh / 2;
    for (let i = 0; i < S.nA; i++) {
      const a = AANG[i], c = Math.cos(a), s = Math.sin(a), x = ARX[i], y = ARY[i];
      if (c >= 0) ctx.setTransform(c, s, -s, c, x, y); else ctx.setTransform(c, s, s, -c, x, y);
      const fr = (APH[i] | 0) & 3;
      ctx.drawImage(img, fr * fw, AJOB[i] === 2 ? fh : 0, fw, fh, -hw, -hh, fw, fh);
      const k = ACAR[i]; if (k) ctx.drawImage(A.carry[k], 13, -10);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  function drawBeetleR(ctx) {
    const b = S.bt; if (!b.on) return;
    const fr = ((b.ph | 0) & 3), img = A.beetle[fr];
    const a = b.dead > 0 ? 1 - b.dead / 1.2 : 1; if (a <= 0) return;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(b.x, b.y - 6 + (b.dead > 0 ? -b.dead * 30 : 0)); if (b.dir < 0) ctx.scale(-1, 1);
    if (b.dead > 0) ctx.rotate(b.dead * 3);
    ctx.scale(1.55, 1.55); ctx.drawImage(img, -75, -60);
    if (b.hurt > 0 && b.dead <= 0) { ctx.globalAlpha = Math.min(0.5, b.hurt * 4); ctx.drawImage(A.beetleHot[fr], -75, -60); }
    ctx.restore(); ctx.globalAlpha = 1;
    if (b.dead <= 0 && b.st > 0) {
      const w = 120, k = Math.max(0, b.hp / b.max);
      ctx.fillStyle = 'rgba(20,10,8,0.75)'; rr(ctx, b.x - w / 2 - 4, b.y - 96, w + 8, 20, 10); ctx.fill();
      ctx.fillStyle = '#ff6b5a'; rr(ctx, b.x - w / 2, b.y - 92, Math.max(10, w * k), 12, 6); ctx.fill();
    }
  }
  function drawParts(ctx) {
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalCompositeOperation = pass ? 'lighter' : 'source-over';
      for (let i = 0; i < S.nP; i++) {
        if (PADD[i] !== pass) continue;
        const k = PL[i] / PM[i]; ctx.globalAlpha = Math.min(1, k * 1.6); ctx.fillStyle = PAL[PC[i]];
        const s = PS[i] * (0.35 + 0.65 * k);
        if (s < 3) ctx.fillRect(PX[i] - s, PY[i] - s, s * 2, s * 2); else { ctx.beginPath(); ctx.arc(PX[i], PY[i], s, 0, TAU); ctx.fill(); }
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  // ---- UI ----
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function txt(ctx, s, x, y, size, col, align, stroke) {
    ctx.font = `900 ${size}px "Segoe UI", "Arial Black", sans-serif`; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    if (stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(4, size * 0.18); ctx.strokeStyle = 'rgba(25,12,4,0.95)'; ctx.strokeText(s, x, y); }
    ctx.fillStyle = col; ctx.fillText(s, x, y);
  }
  function drawUI(ctx, hudA) {
    // top counters
    if (hudA > 0) {
      ctx.globalAlpha = hudA;
      const h = S.hud;
      pill(ctx, 36, 196, 470, 124, 'ant', 'ANTS', fmt(Math.round(h.ants)), 'HOME ' + fmt(S.cap), h.antsPop, '#ffd9a0');
      pill(ctx, 528, 196, 400, 124, 'food', 'FOOD', fmt(h.food), '+' + fmt(S.rate) + '/s', h.foodPop, '#9dff9a');
      ctx.globalAlpha = 1;
    }
    // banner
    if (S.ban && S.banT < 2.4) {
      const t = S.banT, pop = t < 0.12 ? 0.4 + t / 0.12 * 0.8 : t < 0.24 ? 1.2 - (t - 0.12) / 0.12 * 0.2 : 1, a = Math.min(1, (2.4 - t) / 0.35);
      ctx.save(); ctx.globalAlpha = a; ctx.translate(540, 780); ctx.scale(pop, pop);
      txt(ctx, S.ban, 0, 0, 104, S.banCol, 'center', true);
      if (S.banSub) txt(ctx, S.banSub, 0, 86, 44, '#fff', 'center', true);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    // panel
    ctx.fillStyle = 'rgba(24,14,8,0.94)'; rr(ctx, 14, PANEL_Y, W - 28, H - PANEL_Y + 40, 44); ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,150,0.25)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(58, PANEL_Y + 1.5); ctx.lineTo(W - 58, PANEL_Y + 1.5); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const [x, y, w, h] = BB(i), t = CT[i], c$ = cost(i), can = S.food >= c$, sel = S.sel === i;
      const pr = S.ui.press === i && S.ui.pressT < 0.15 ? 0.93 : 1, lift = sel ? -10 : 0;
      ctx.save(); ctx.translate(x + w / 2, y + h / 2 + lift); ctx.scale(pr, pr);
      ctx.globalAlpha = can || sel ? 1 : 0.5;
      const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, rgba(t.col, 0.95)); g.addColorStop(1, t.dark);
      ctx.fillStyle = g; rr(ctx, -w / 2, -h / 2, w, h, 30); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(ctx, -w / 2 + 8, -h / 2 + 6, w - 16, h * 0.34, 22); ctx.fill();
      if (sel || (can && Math.sin(S.t * 5 + i) > 0.6 && i !== 3)) { ctx.strokeStyle = sel ? '#fff' : 'rgba(255,255,255,0.5)'; ctx.lineWidth = sel ? 7 : 3; rr(ctx, -w / 2, -h / 2, w, h, 30); ctx.stroke(); }
      ctx.drawImage(A.icons[t.icon], -w / 2 + 8, -h / 2 + 4, 84, 84);
      txt(ctx, t.name, w / 2 - 16, -h / 2 + 46, t.name.length > 6 ? 30 : 34, '#fff', 'right', true);
      ctx.drawImage(A.icons.food, -w / 2 + 22, h / 2 - 56, 40, 40);
      txt(ctx, fmt(c$), -w / 2 + 70, h / 2 - 36, 40, can ? '#fff6d0' : '#ffb0a0', 'left', true);
      ctx.restore();
    }
    for (let i = 0; i < 3; i++) {
      const [x, y, w, h] = UB(i), t = UPG[i], c$ = ucost(i), max = S.lv[i] >= t.max, can = !max && S.food >= c$;
      const pr = S.ui.press === 10 + i && S.ui.pressT < 0.15 ? 0.93 : 1;
      ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.scale(pr, pr); ctx.globalAlpha = can ? 1 : 0.55;
      ctx.fillStyle = can ? '#3a2616' : '#2a1b10'; rr(ctx, -w / 2, -h / 2, w, h, 28); ctx.fill();
      ctx.strokeStyle = can ? rgba(t.col, 0.6 + 0.4 * Math.sin(S.t * 6 + i)) : 'rgba(255,255,255,0.12)'; ctx.lineWidth = can ? 4 : 2; rr(ctx, -w / 2, -h / 2, w, h, 28); ctx.stroke();
      ctx.drawImage(A.icons[t.icon], -w / 2 + 6, -h / 2 + 10, 90, 90);
      txt(ctx, t.name, -w / 2 + 100, -18, 34, t.col, 'left', true);
      txt(ctx, 'LV ' + S.lv[i], w / 2 - 16, -22, 28, '#fff', 'right', true);
      if (max) txt(ctx, 'MAX', w / 2 - 18, 4, 36, '#fff', 'right', true);
      else { txt(ctx, fmt(c$), w / 2 - 16, 26, 36, can ? '#fff6d0' : '#ffb0a0', 'right', true); const tw = ctx.measureText(fmt(c$)).width; ctx.drawImage(A.icons.food, w / 2 - 16 - tw - 40, 8, 36, 36); }
      ctx.restore();
    }
    // hints
    if (S.sel >= 0) bubble(ctx, S.sel === 3 ? 'TAP A GLOWING POCKET' : 'TAP THE SOIL TO BUILD', 1540, CT[S.sel].col);
    else if (S.warn > 0) bubble(ctx, S.warnText, 1540, '#ff8a6b');
    else if (!game.bot && S.t < 14) bubble(ctx, 'PICK A ROOM, THEN TAP THE SOIL', 1540, '#ffd36b');
  }
  function bubble(ctx, s, y, col) {
    ctx.font = '900 38px "Segoe UI", sans-serif'; const w = ctx.measureText(s).width + 60;
    ctx.fillStyle = 'rgba(24,14,8,0.85)'; rr(ctx, 540 - w / 2, y - 32, w, 64, 32); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.stroke();
    txt(ctx, s, 540, y + 1, 38, col, 'center');
  }
  function pill(ctx, x, y, w, h, icon, label, val, sub, pop, labCol) {
    ctx.fillStyle = 'rgba(26,15,8,0.82)'; rr(ctx, x, y, w, h, h / 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,170,0.3)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = 'rgba(255,214,140,0.16)'; ctx.beginPath(); ctx.arc(x + h / 2, y + h / 2, h / 2 - 10, 0, TAU); ctx.fill();
    ctx.drawImage(A.icons[icon], x + 10, y + 10, h - 20, h - 20);
    txt(ctx, label, x + h + 6, y + 30, 26, labCol, 'left');
    ctx.save(); ctx.translate(x + h + 4, y + 82); const s = 1 + pop * 0.18; ctx.scale(s, s);
    txt(ctx, val, 0, 0, 64, '#fff', 'left', true); ctx.restore();
    txt(ctx, sub, x + w - 26, y + 30, 28, labCol, 'right');
  }

  // ---- live ambience (not used when recording) ----
  let liveAudio = null;
  function ensureLiveAudio() {
    if (liveAudio || REC_MODE || !globalThis.COLSND) return;
    try {
      const ac = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      const sr = ac.sampleRate, out = ac.createGain(); out.gain.value = 0.7; out.connect(ac.destination);
      const loop = (data, vol) => { const b = ac.createBuffer(1, data.length, sr); b.copyToChannel(data, 0); const s = ac.createBufferSource(); s.buffer = b; s.loop = true; const g = ac.createGain(); g.gain.value = vol; s.connect(g).connect(out); s.start(); return g; };
      const rus = loop(COLSND.rustle(sr, 6), 0.05), rain = loop(COLSND.rain(sr, 8), 0), dr = loop(COLSND.drone(sr, 8), 0.07);
      liveAudio = { rus, rain, dr };
      setInterval(() => {
        if (!S) return; const now = ac.currentTime;
        rus.gain.setTargetAtTime(0.03 + 0.3 * Math.min(1, Math.log10(S.nA + 1) / 3.1), now, 0.5);
        rain.gain.setTargetAtTime(0.45 * S.rain.k, now, 0.4);
      }, 250);
    } catch (e) { liveAudio = null; }
  }

  Juice.runGame(game);
})();
