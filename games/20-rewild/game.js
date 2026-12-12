// Rillbloom — original prototype. A dead, cracked valley on a height map. Tap to place up to 3 springs,
// drag to dig short channels. Water flows downhill (height-field flow), pools into lakes and wets the
// soil; wet ground turns to grass, flowers, then trees; birds, deer and butterflies return as life grows.
// Fill the LIFE meter to 100% before the dry season arrives.
(function () {
  'use strict';
  const { W, makeRng, sfx, REC_MODE } = Juice;
  const HH = Juice.H;
  const TAU = Math.PI * 2;
  const GW = 96, GH = 120, N = GW * GH, CS = 10, BW = GW * CS, BH = GH * CS, TW = GW * 2, TH = GH * 2;
  const PT = 450, PB = 1330, WT = 850, WB = 1010, SLAB = 78; // board on screen (trapezoid, tilted diorama)
  const CX = 540, CY = 900;
  const SEASON = 90, MAXSPR = 3, DIGMAX = 46, LIFE_NORM = 0.8, CORNER_W = 3;
  const K_FLOW = 0.2, EVAP = 0.000022, SPRING_Q = 0.0095, SUB = 4;
  const sm = (a, b, x) => { x = (x - a) / (b - a); x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeBack = (a, d = 0.38) => { if (a <= 0) return 0; if (a >= d) return 1; const t = a / d - 1; return 1 + 2.70158 * t * t * t + 1.70158 * t * t; };

  // ---------- noise ----------
  function hash(ix, iy, s) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 982451653)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
  }
  function vnoise(x, y, s) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm(x, y, s) { let v = 0, a = 0.5, f = 1; for (let o = 0; o < 4; o++) { v += a * vnoise(x * f, y * f, s + o * 17); f *= 2; a *= 0.5; } return v / 0.9375; }

  // ---------- projection (board px -> screen px, before camera) ----------
  let PX = 0, PY = 0, PS = 1;
  function projY(by) { const t = by / BH; return PT + (PB - PT) * t * (0.88 + 0.12 * t); }
  function proj(bx, by) { const t = by / BH; PY = PT + (PB - PT) * t * (0.88 + 0.12 * t); const w = WT + (WB - WT) * t; PX = CX + (bx / BW - 0.5) * w; PS = w / BW; }
  function unproj(sx, sy) {
    const c = S.cam; sx = (sx - ((1 - c.z) * CX + c.x)) / c.z; sy = (sy - ((1 - c.z) * CY + c.y)) / c.z;
    const q = (sy - PT) / (PB - PT); const t = (-0.88 + Math.sqrt(0.7744 + 0.48 * q)) / 0.24;
    const w = WT + (WB - WT) * t; return [((sx - CX) / w + 0.5) * BW, t * BH];
  }
  function toScreen(bx, by) { proj(bx, by); const c = S.cam; return [PX * c.z + (1 - c.z) * CX + c.x, PY * c.z + (1 - c.z) * CY + c.y]; }

  // ---------- static textures (built once) ----------
  let TX = null;
  function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function buildTextures() {
    const r = makeRng(4242);
    // cracks
    const crack = mk(BW, BH), cx = crack.getContext('2d');
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    const walk = (x, y, a, n, wd, depth) => {
      const pts = [[x, y]];
      for (let i = 0; i < n; i++) { a += r.range(-0.6, 0.6); x += Math.cos(a) * r.range(8, 20); y += Math.sin(a) * r.range(8, 20); pts.push([x, y]); if (depth < 2 && r() < 0.18) walk(x, y, a + r.sign() * r.range(0.8, 1.4), r.int(2, 5), wd * 0.6, depth + 1); }
      for (const [col, ox, w] of [['rgba(255,236,210,0.22)', 1.4, wd + 0.6], ['rgba(46,30,18,0.9)', 0, wd]]) {
        cx.strokeStyle = col; cx.lineWidth = w; cx.beginPath(); cx.moveTo(pts[0][0] + ox, pts[0][1] + ox);
        for (const p of pts) cx.lineTo(p[0] + ox, p[1] + ox); cx.stroke();
      }
    };
    for (let i = 0; i < 520; i++) walk(r() * BW, r() * BH, r() * TAU, r.int(4, 11), r.range(1.2, 2.8), 0);
    for (let i = 0; i < 2600; i++) { cx.fillStyle = `rgba(${r() < 0.5 ? '60,44,30' : '230,214,190'},${r.range(0.15, 0.35)})`; const s = r.range(1, 3.2); cx.fillRect(r() * BW, r() * BH, s, s); }
    // grass blades + tiny clover dots
    const grass = mk(BW, BH), gx = grass.getContext('2d');
    gx.lineCap = 'round';
    const greens = ['#3f8f3a', '#4fa244', '#6cbf4f', '#86d05c', '#2f7a36', '#9ad866'];
    for (let i = 0; i < 26000; i++) {
      const x = r() * BW, y = r() * BH, l = r.range(4, 10), lean = r.range(-2.5, 2.5);
      gx.strokeStyle = greens[(r() * greens.length) | 0]; gx.globalAlpha = r.range(0.55, 0.95); gx.lineWidth = r.range(1.2, 2.4);
      gx.beginPath(); gx.moveTo(x, y); gx.quadraticCurveTo(x + lean * 0.3, y - l * 0.6, x + lean, y - l); gx.stroke();
    }
    gx.globalAlpha = 1;
    for (let i = 0; i < 2200; i++) { gx.fillStyle = r() < 0.5 ? 'rgba(190,240,140,0.55)' : 'rgba(30,80,40,0.45)'; gx.beginPath(); gx.arc(r() * BW, r() * BH, r.range(1, 2.6), 0, TAU); gx.fill(); }
    // ripple tile for water shimmer
    const rip = mk(256, 256), rx = rip.getContext('2d');
    rx.strokeStyle = 'rgba(255,255,255,0.55)'; rx.lineCap = 'round';
    for (let k = 0; k < 22; k++) {
      const y0 = r() * 256, amp = r.range(2, 6), fr = r.int(1, 3) * TAU / 256, ph = r() * TAU, x0 = r() * 256, len = r.range(30, 90);
      rx.lineWidth = r.range(1.2, 3);
      for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
        rx.beginPath(); for (let x = 0; x <= len; x += 4) { const X = x0 + x + dx, Y = y0 + Math.sin(X * fr + ph) * amp + dy; x === 0 ? rx.moveTo(X, Y) : rx.lineTo(X, Y); } rx.stroke();
      }
    }
    // sprites
    const trees = [], saplings = [], sprouts = [], flowers = [], bushes = [];
    const leafCols = [['#9be071', '#4c9e3f', '#2c6b35'], ['#b5e37a', '#5aa645', '#336f33'], ['#8fd88a', '#3f9a52', '#235f3a'], ['#c7e86e', '#7fb33d', '#4a7a2c']];
    for (let v = 0; v < 8; v++) {
      const c = mk(140, 170), x = c.getContext('2d'), ax = 70, ay = 150;
      const pal = leafCols[v % 4], conifer = v >= 6;
      x.filter = 'blur(4px)'; x.fillStyle = 'rgba(20,32,12,0.42)'; x.beginPath(); x.ellipse(ax + 16, ay + 2, 40, 13, 0, 0, TAU); x.fill(); x.filter = 'none';
      x.fillStyle = '#6b4a2e'; x.beginPath(); x.moveTo(ax - 6, ay); x.lineTo(ax - 3, ay - 52); x.lineTo(ax + 3, ay - 52); x.lineTo(ax + 6, ay); x.closePath(); x.fill();
      x.fillStyle = '#4a321e'; x.fillRect(ax + 1, ay - 50, 3, 50);
      if (conifer) {
        for (let k = 0; k < 4; k++) {
          const y0 = ay - 30 - k * 24, w = 40 - k * 8;
          const g = x.createLinearGradient(ax - w, 0, ax + w, 0); g.addColorStop(0, '#5fae5a'); g.addColorStop(0.5, '#2f7a44'); g.addColorStop(1, '#1d5233');
          x.fillStyle = g; x.beginPath(); x.moveTo(ax - w, y0); x.quadraticCurveTo(ax, y0 + 8, ax + w, y0); x.lineTo(ax, y0 - 42); x.closePath(); x.fill();
        }
      } else {
        const blobs = [];
        for (let k = 0; k < 7; k++) blobs.push([ax + r.range(-26, 26), ay - 78 + r.range(-26, 20), r.range(20, 30)]);
        blobs.sort((a, b) => a[1] - b[1]);
        x.fillStyle = pal[2]; for (const [bx, by, br] of blobs) { x.beginPath(); x.arc(bx + 3, by + 5, br, 0, TAU); x.fill(); }
        for (const [bx, by, br] of blobs) {
          const g = x.createRadialGradient(bx - br * 0.4, by - br * 0.5, br * 0.1, bx, by, br * 1.05);
          g.addColorStop(0, pal[0]); g.addColorStop(0.55, pal[1]); g.addColorStop(1, pal[2]);
          x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, TAU); x.fill();
        }
        for (let k = 0; k < 26; k++) { x.fillStyle = `rgba(230,255,190,${r.range(0.2, 0.5)})`; x.beginPath(); x.arc(ax + r.range(-30, 20), ay - 80 + r.range(-40, 0), r.range(1.5, 3.5), 0, TAU); x.fill(); }
        if (v === 3 || v === 5) for (let k = 0; k < 8; k++) { x.fillStyle = v === 3 ? '#ff9fb8' : '#fff2b0'; x.beginPath(); x.arc(ax + r.range(-32, 32), ay - 78 + r.range(-30, 22), 3.2, 0, TAU); x.fill(); }
      }
      trees.push({ c, ax, ay });
    }
    for (let v = 0; v < 3; v++) {
      const c = mk(60, 70), x = c.getContext('2d'), ax = 30, ay = 62;
      x.filter = 'blur(2px)'; x.fillStyle = 'rgba(20,32,12,0.35)'; x.beginPath(); x.ellipse(ax + 7, ay + 1, 16, 6, 0, 0, TAU); x.fill(); x.filter = 'none';
      x.strokeStyle = '#5b7a33'; x.lineWidth = 3; x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax, ay - 28); x.stroke();
      for (let k = 0; k < 5; k++) { x.fillStyle = k % 2 ? '#7ccf55' : '#4fa244'; x.beginPath(); x.ellipse(ax + r.range(-10, 10), ay - 30 + r.range(-12, 8), 10, 7, r.range(-1, 1), 0, TAU); x.fill(); }
      saplings.push({ c, ax, ay });
    }
    {
      const c = mk(30, 30), x = c.getContext('2d'), ax = 15, ay = 26;
      x.strokeStyle = '#6aa83c'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax, ay - 10); x.stroke();
      x.fillStyle = '#8be05a'; x.beginPath(); x.ellipse(ax - 5, ay - 12, 6, 3.5, -0.5, 0, TAU); x.fill(); x.beginPath(); x.ellipse(ax + 5, ay - 12, 6, 3.5, 0.5, 0, TAU); x.fill();
      sprouts.push({ c, ax, ay });
    }
    const fcols = [['#ff7aa8', '#ffe066'], ['#ffd23f', '#ff9c3a'], ['#ffffff', '#ffd23f'], ['#b88cff', '#fff2a8'], ['#ff5d5d', '#ffe6a0'], ['#7fd8ff', '#ffffff']];
    for (const [p, ctr] of fcols) {
      const c = mk(26, 26), x = c.getContext('2d');
      for (let k = 0; k < 5; k++) { const a = k * TAU / 5; x.fillStyle = p; x.beginPath(); x.arc(13 + Math.cos(a) * 5, 12 + Math.sin(a) * 5, 4.2, 0, TAU); x.fill(); }
      x.fillStyle = ctr; x.beginPath(); x.arc(13, 12, 3, 0, TAU); x.fill();
      flowers.push({ c, ax: 13, ay: 16 });
    }
    for (let v = 0; v < 3; v++) {
      const c = mk(60, 44), x = c.getContext('2d'), ax = 30, ay = 38;
      x.filter = 'blur(2px)'; x.fillStyle = 'rgba(20,32,12,0.35)'; x.beginPath(); x.ellipse(ax + 6, ay + 1, 22, 7, 0, 0, TAU); x.fill(); x.filter = 'none';
      for (let k = 0; k < 4; k++) { const bx = ax + r.range(-12, 12), by = ay - 12 + r.range(-6, 4), br = r.range(9, 13); const g = x.createRadialGradient(bx - 4, by - 5, 1, bx, by, br); g.addColorStop(0, '#9ad866'); g.addColorStop(1, '#2f7a36'); x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, TAU); x.fill(); }
      if (v === 1) for (let k = 0; k < 6; k++) { x.fillStyle = '#ff5d7a'; x.beginPath(); x.arc(ax + r.range(-14, 14), ay - 14 + r.range(-8, 6), 2.4, 0, TAU); x.fill(); }
      bushes.push({ c, ax, ay });
    }
    const glow = mk(32, 32), gx2 = glow.getContext('2d'), gg = gx2.createRadialGradient(16, 16, 0, 16, 16, 16); gg.addColorStop(0, 'rgba(255,246,170,1)'); gg.addColorStop(0.35, 'rgba(255,240,150,0.6)'); gg.addColorStop(1, 'rgba(255,240,150,0)'); gx2.fillStyle = gg; gx2.fillRect(0, 0, 32, 32);
    const foam = mk(24, 16), fx = foam.getContext('2d'), fg = fx.createRadialGradient(12, 8, 0, 12, 8, 8); fg.addColorStop(0, 'rgba(240,252,255,1)'); fg.addColorStop(1, 'rgba(240,252,255,0)'); fx.setTransform(1.5, 0, 0, 1, -6, 0); fx.fillStyle = fg; fx.fillRect(0, 0, 32, 16);
    TX = { crack, grass, rip, trees, saplings, sprouts, flowers, bushes, glow, foam };
    // working canvases
    TX.board = mk(BW, BH); TX.bctx = TX.board.getContext('2d');
    TX.crackL = mk(BW, BH); TX.grassL = mk(BW, BH); TX.waterL = mk(BW, BH);
    TX.baseCv = mk(TW, TH); TX.baseImg = TX.baseCv.getContext('2d').createImageData(TW, TH);
    for (const k of ['crackM', 'grassM', 'waterM']) { TX[k] = mk(TW, TH); TX[k + 'I'] = TX[k].getContext('2d').createImageData(TW, TH); }
    TX.ripPat = TX.waterL.getContext('2d').createPattern(rip, 'repeat');
    TX.tnoise = new Float32Array(TW * TH);
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) TX.tnoise[y * TW + x] = (vnoise(x * 0.35, y * 0.35, 9) - 0.5) * 0.6 + (hash(x, y, 3) - 0.5) * 0.5;
    TX.split = [mk(W, HH), mk(W, HH)];
  }

  // ---------- state ----------
  let S = null, hook = null;
  function makeState(seed) {
    const R = makeRng(seed * 7 + 13), C = makeRng(seed * 31 + 5);
    const s = {
      seed, R, C, t: 0, f: 0, phase: 'play', timer: SEASON, endT: 0,
      H: new Float32Array(N), H0: new Float32Array(N), W: new Float32Array(N), M: new Float32Array(N), M2: new Float32Array(N), G: new Float32Array(N),
      VX: new Float32Array(N), VY: new Float32Array(N), SHD: new Float32Array(N), NZ: new Float32Array(N), TH: new Float32Array(N),
      fR: new Float32Array(N), fL: new Float32Array(N), fD: new Float32Array(N), fU: new Float32Array(N),
      LR: new Float32Array(N), LG: new Float32Array(N), LB: new Float32Array(N),
      occ: new Uint8Array(N), fert: [], springs: [], digLeft: DIGMAX, dig: null, ptr: null,
      objs: [], nTrees: 0, nFlowers: 0, birds: [], deer: [], flies: [], parts: [], foam: [],
      life: 0, lifeRaw: 0, lifeShow: 0, grade: 0, wetCells: 0, lakeCells: 0, waterList: [], flowList: [],
      miles: {}, banner: null, cam: { z: 1, x: 0, y: 0 }, shadeDirty: true, maskF: -99, chimeT: 0, popT: 0, hint: 1,
      lastChime: 0, birdT: 2, foamAcc: 0, bot: null, wonAt: 0,
    };
    const ox = C() * 50, oy = C() * 50;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x, u = (x + 0.5) / GW, v = (y + 0.5) / GH, du = Math.abs(u - 0.5);
      let h = 0.86 - 0.56 * v;
      const wn = (fbm(u * 5 + 7, v * 5, seed + 5) - 0.5) * 0.08;
      h += 0.44 * sm(0.3, 0.5, du + wn) + 0.3 * sm(0.9, 1.0, v + wn * 0.5);
      h += (fbm(u * 3 + ox, v * 3 + oy, seed) - 0.5) * 0.16 + (fbm(u * 10 + oy, v * 10 + ox, seed + 3) - 0.5) * 0.05;
      h -= 0.2 * Math.exp(-(((u - 0.42) / 0.17) ** 2 + ((v - 0.7) / 0.13) ** 2));
      h -= 0.22 * Math.exp(-(((u - 0.81) / 0.09) ** 2 + ((v - 0.85) / 0.08) ** 2));
      // ridge around the south-east corner basin (west + north sides)
      const dr = Math.min(segDist(u, v, 0.645, 1.0, 0.665, 0.72), segDist(u, v, 0.665, 0.72, 1.0, 0.67));
      h += 0.13 * Math.exp(-(((dr + (fbm(u * 8, v * 8, seed + 7) - 0.5) * 0.03) / 0.034) ** 2));
      s.H[i] = s.H0[i] = h;
      s.NZ[i] = (fbm(u * 14, v * 14, seed + 9) - 0.5) * 2;
      s.TH[i] = 0.14 + 0.2 * fbm(u * 7 + 3, v * 7, seed + 11);
    }
    s.zone = new Uint8Array(N); s.nCorner = 0;
    for (let i = 0; i < N; i++) if (s.H0[i] < 0.62) {
      s.fert.push(i);
      const u = (i % GW + 0.5) / GW, v = (((i / GW) | 0) + 0.5) / GH;
      if (u > lerp(0.645, 0.665, (1 - v) / 0.28) + 0.02 && v > lerp(0.72, 0.67, (u - 0.665) / 0.335) + 0.02) { s.zone[i] = 1; s.nCorner++; }
    }
    computeShade(s);
    return s;
  }
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  }
  function computeShade(s) {
    const H = s.H;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      const xl = x > 0 ? i - 1 : i, xr = x < GW - 1 ? i + 1 : i, yu = y > 0 ? i - GW : i, yd = y < GH - 1 ? i + GW : i;
      const dx = H[xr] - H[xl], dy = H[yd] - H[yu];
      let sh = 1 + (dx * 0.7 + dy * 0.4) * 6;
      let avg = 0, n = 0;
      for (let oy = -3; oy <= 3; oy += 2) for (let ox = -3; ox <= 3; ox += 2) { const xx = clamp(x + ox, 0, GW - 1), yy = clamp(y + oy, 0, GH - 1); avg += H[yy * GW + xx]; n++; }
      avg /= n;
      sh *= 1 - clamp((avg - H[i]) * 3, 0, 0.18) + clamp((H[i] - avg) * 2, 0, 0.06);
      const band = (H[i] * 16) % 1; sh *= 0.95 + 0.08 * band;
      sh *= 0.92 + 0.14 * H[i];
      s.SHD[i] = clamp(sh, 0.62, 1.3);
    }
    s.shadeDirty = false;
  }

  // ---------- simulation ----------
  function waterStep() {
    const { H, W: Wt, fR, fL, fD, fU, VX, VY } = S;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x, w = Wt[i];
      if (w <= 1e-7) { fR[i] = fL[i] = fD[i] = fU[i] = 0; continue; }
      const s = H[i] + w;
      let r = x < GW - 1 ? s - H[i + 1] - Wt[i + 1] : 0, l = x > 0 ? s - H[i - 1] - Wt[i - 1] : 0;
      let d = y < GH - 1 ? s - H[i + GW] - Wt[i + GW] : 0, u = y > 0 ? s - H[i - GW] - Wt[i - GW] : 0;
      r = r > 0 ? r * K_FLOW : 0; l = l > 0 ? l * K_FLOW : 0; d = d > 0 ? d * K_FLOW : 0; u = u > 0 ? u * K_FLOW : 0;
      const tot = r + l + d + u;
      if (tot > w) { const k = w / tot; r *= k; l *= k; d *= k; u *= k; }
      fR[i] = r; fL[i] = l; fD[i] = d; fU[i] = u;
    }
    let wet = 0;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      const out = fR[i] + fL[i] + fD[i] + fU[i];
      let inn = 0;
      if (x > 0) inn += fR[i - 1]; if (x < GW - 1) inn += fL[i + 1]; if (y > 0) inn += fD[i - GW]; if (y < GH - 1) inn += fU[i + GW];
      let w = Wt[i] - out + inn;
      if (w > 0.002) w -= EVAP / SUB; else if (w > 0) w *= 0.996;
      Wt[i] = w;
      if (w > 0.0015) { wet++; if (S.M[i] < 1) S.M[i] = Math.min(1, S.M[i] + 0.02); }
      const vx = fR[i] - fL[i], vy = fD[i] - fU[i];
      VX[i] += (vx - VX[i]) * 0.1; VY[i] += (vy - VY[i]) * 0.1;
      // gentle erosion where water runs fast
      if (out > 0.0012 && H[i] > S.H0[i] - 0.035) { H[i] -= 0.000006; }
    }
    S.wetCells = wet;
  }
  function moistureStep() {
    const { H, M, M2 } = S;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x, h = H[i];
      let best = M[i] * 0.997;
      if (x > 0) { const v = M[i - 1] * 0.955 - Math.max(0, h - H[i - 1]) * 1.3; if (v > best) best = v; }
      if (x < GW - 1) { const v = M[i + 1] * 0.955 - Math.max(0, h - H[i + 1]) * 1.3; if (v > best) best = v; }
      if (y > 0) { const v = M[i - GW] * 0.955 - Math.max(0, h - H[i - GW]) * 1.3; if (v > best) best = v; }
      if (y < GH - 1) { const v = M[i + GW] * 0.955 - Math.max(0, h - H[i + GW]) * 1.3; if (v > best) best = v; }
      if (x > 0 && y > 0) { const v = M[i - GW - 1] * 0.937 - Math.max(0, h - H[i - GW - 1]) * 1.3; if (v > best) best = v; }
      if (x < GW - 1 && y > 0) { const v = M[i - GW + 1] * 0.937 - Math.max(0, h - H[i - GW + 1]) * 1.3; if (v > best) best = v; }
      if (x > 0 && y < GH - 1) { const v = M[i + GW - 1] * 0.937 - Math.max(0, h - H[i + GW - 1]) * 1.3; if (v > best) best = v; }
      if (x < GW - 1 && y < GH - 1) { const v = M[i + GW + 1] * 0.937 - Math.max(0, h - H[i + GW + 1]) * 1.3; if (v > best) best = v; }
      M2[i] = best;
      // rooting: grass creeps from lush neighbours into marginal (barely moist) ground
      if (best > 0.05 && S.TH[i] > -0.2 && S.G[i] < 0.9) {
        const G = S.G; if ((x > 0 && G[i - 1] > 0.6) || (x < GW - 1 && G[i + 1] > 0.6) || (y > 0 && G[i - GW] > 0.6) || (y < GH - 1 && G[i + GW] > 0.6)) S.TH[i] -= 0.006;
      }
    }
    S.M.set(M2);
  }
  function greenStep(dt) {
    const { G, M, TH, W: Wt } = S;
    for (let i = 0; i < N; i++) {
      const th = TH[i];
      let target = sm(th, th + 0.28, M[i]);
      if (Wt[i] > 0.025) target = 0;
      const g = G[i];
      G[i] = g + (target - g) * dt * (target > g ? 0.17 : 0.08);
    }
  }
  function computeLife() {
    let sum = 0, lake = 0;
    const { G, W: Wt } = S;
    const zone = S.zone, WC = CORNER_W;
    for (const i of S.fert) { const k = zone[i] ? WC : 1; if (Wt[i] > 0.008) { sum += k; lake++; } else sum += G[i] * k; }
    S.lifeRaw = sum / (S.fert.length + S.nCorner * (WC - 1)); S.lakeCells = lake;
    S.life = Math.min(1, S.lifeRaw / LIFE_NORM);
    if (S.life > 0.999) S.life = 1;
    // lists for cosmetics
    S.waterList.length = 0; S.flowList.length = 0;
    for (let i = 0; i < N; i += 1) {
      const w = Wt[i]; if (w < 0.004) continue;
      if ((i * 7) % 3 === 0) S.waterList.push(i);
      const sp = Math.abs(S.VX[i]) + Math.abs(S.VY[i]);
      if (sp > 0.0012) S.flowList.push(i);
    }
  }

  function placeSpring(cx, cy) {
    if (S.springs.length >= MAXSPR || S.phase !== 'play') return false;
    cx = clamp(cx | 0, 1, GW - 2); cy = clamp(cy | 0, 1, GH - 2);
    if (S.W[cy * GW + cx] > 0.05) return false;
    for (const sp of S.springs) if (Math.hypot(sp.x - cx, sp.y - cy) < 4) return false;
    S.springs.push({ x: cx, y: cy, t: 0 });
    S.occ[cy * GW + cx] = 3;
    S.objs.push({ k: 'spring', x: (cx + 0.5) * CS, y: (cy + 0.5) * CS, t: 0, v: 0 });
    sortObjs();
    sfx('snap', 0, 0.6); sfx('whoosh', 0, 0.5); sfx('pop', 4 + S.springs.length * 3, 0.6);
    burst((cx + 0.5) * CS, (cy + 0.5) * CS, 26, 'drop');
    S.cam.punch = 0.012;
    game.moments.push({ frame: S.f, kind: 'spring', n: S.springs.length, score: 3 });
    return true;
  }
  function digTo(bx, by) {
    const d = S.dig; if (!d) return;
    const tx = bx / CS - 0.5, ty = by / CS - 0.5;
    let dx = tx - d.x, dy = ty - d.y, L = Math.hypot(dx, dy);
    if (L < 0.3) return;
    const steps = Math.ceil(L / 0.5);
    for (let k = 1; k <= steps; k++) {
      if (S.digLeft <= 0) { S.dig.empty = true; break; }
      const px = d.x + dx * k / steps, py = d.y + dy * k / steps;
      d.dist += L / steps; S.digLeft = Math.max(0, S.digLeft - L / steps);
      const bed = d.base - 0.02 - 0.0045 * d.dist;
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
        const cx = Math.round(px) + ox, cy = Math.round(py) + oy; if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) continue;
        const rr = Math.hypot(cx - px, cy - py); if (rr > 1.8) continue;
        const i = cy * GW + cx, tgt = Math.max(S.H0[i] - 0.42, bed + (rr / 1.8) ** 2 * 0.03);
        if (S.H[i] > tgt) { S.H[i] = tgt; if (S.M[i] < 0.35) S.M[i] = 0.35; }
      }
      d.cells++;
      if (d.cells % 3 === 0) { sfx('grain', d.cells % 7, 0.55); burst((px + 0.5) * CS, (py + 0.5) * CS, 3, 'dirt'); }
    }
    d.x = tx; d.y = ty;
    d.path.push([bx, by]);
    S.shadeDirty = true;
  }

  // ---------- life: plants & animals ----------
  function sortObjs() { S.objs.sort((a, b) => a.y - b.y); }
  function growStep(dt) {
    const { R, G, M, W: Wt, occ } = S;
    for (let k = 0; k < 26; k++) {
      const i = S.fert[(R() * S.fert.length) | 0];
      if (occ[i] || Wt[i] > 0.004) continue;
      const g = G[i];
      if (g < 0.82) continue;
      const x = i % GW, y = (i / GW) | 0;
      const roll = R();
      if (g > 0.95 && M[i] > 0.62 && S.nTrees < 120 && roll < 0.07 && farFrom(x, y, 4, 2) && !nearWater(x, y, 2)) {
        occ[i] = 2; S.nTrees++;
        S.objs.push({ k: 'tree', x: (x + 0.3 + R() * 0.4) * CS, y: (y + 0.3 + R() * 0.4) * CS, t: 0, st: 0, stT: 0, v: (R() * 8) | 0, sz: 0.75 + R() * 0.35, next: 1.2 + R() * 1.6 });
        sortObjs();
      } else if (roll < 0.18 && S.nFlowers < 900) {
        occ[i] = 1; S.nFlowers++;
        const bush = R() < 0.12;
        S.objs.push({ k: bush ? 'bush' : 'flower', x: (x + R()) * CS, y: (y + R()) * CS, t: 0, v: (R() * (bush ? 3 : 6)) | 0, sz: 0.8 + R() * 0.5 });
        sortObjs();
        if (S.t - S.popT > 0.16) { S.popT = S.t; sfx('pop', 8 + Math.floor(S.life * 12), 0.22); }
      }
    }
    for (const o of S.objs) {
      o.t += dt;
      if (o.k === 'tree') {
        o.stT += dt;
        if (o.st < 2 && o.stT > o.next) {
          o.st++; o.stT = 0; o.next = 1.6 + S.R() * 2.2;
          if (o.st === 2) {
            burst(o.x, o.y, 10, 'leafpop');
            if (S.t - S.lastChime > 0.14) { S.lastChime = S.t; sfx('chime', Math.min(11, Math.floor(S.life * 12)), 0.4); }
          }
        }
      }
    }
  }
  function farFrom(x, y, rad, kind) {
    for (let oy = -rad; oy <= rad; oy++) for (let ox = -rad; ox <= rad; ox++) {
      const xx = x + ox, yy = y + oy; if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue;
      if (S.occ[yy * GW + xx] >= kind) return false;
    }
    return true;
  }
  function nearWater(x, y, rad) {
    for (let oy = -rad; oy <= rad; oy++) for (let ox = -rad; ox <= rad; ox++) {
      const xx = clamp(x + ox, 0, GW - 1), yy = clamp(y + oy, 0, GH - 1); if (S.W[yy * GW + xx] > 0.006) return true;
    }
    return false;
  }
  function addBirds(n) {
    for (let k = 0; k < n; k++) {
      const side = S.C() < 0.5 ? -1 : 1;
      S.birds.push({ x: side < 0 ? -80 - k * 40 : BW + 80 + k * 40, y: BH * (0.25 + S.C() * 0.5), z: 220 + S.C() * 80, vx: 0, vy: 0, ph: S.C() * TAU, st: 'fly', tx: BW * (0.3 + S.C() * 0.4), ty: BH * (0.4 + S.C() * 0.4), tT: 0, perch: null });
    }
  }
  function addDeer(n, fawn) {
    for (let k = 0; k < n; k++) {
      S.deer.push({ x: -30 - k * 60, y: BH * (0.62 + S.C() * 0.2), tx: 0, ty: 0, st: 'walk', tT: 0, ph: S.C() * TAU, dir: 1, sz: fawn && k === n - 1 ? 0.65 : 0.95 + S.C() * 0.15, buck: !fawn && k === 0, wait: 0 });
      pickDeerTarget(S.deer[S.deer.length - 1], true);
    }
  }
  function pickDeerTarget(d, entering) {
    for (let tries = 0; tries < 30; tries++) {
      const i = S.fert[(S.C() * S.fert.length) | 0];
      if (S.G[i] > 0.7 && S.W[i] < 0.003) {
        const x = (i % GW + 0.5) * CS, y = (((i / GW) | 0) + 0.5) * CS;
        if (entering && x > BW * 0.6) continue;
        d.tx = x; d.ty = y; return;
      }
    }
    d.tx = BW * 0.4; d.ty = BH * 0.8;
  }
  function addFlies(n) { for (let k = 0; k < n; k++) S.flies.push({ x: BW * (0.2 + S.C() * 0.6), y: BH * (0.4 + S.C() * 0.5), z: 20, ph: S.C() * TAU, a: S.C() * TAU, col: ['#ffb347', '#ffffff', '#ffd23f', '#9fd8ff'][k % 4] }); }

  function animalsStep(dt) {
    const C = S.C;
    for (const b of S.birds) {
      b.ph += dt * (b.st === 'perch' ? 2 : 13);
      if (b.st === 'perch') {
        b.tT -= dt; if (b.tT <= 0) { b.st = 'fly'; b.perch = null; b.tx = BW * (0.15 + C() * 0.7); b.ty = BH * (0.3 + C() * 0.6); if (S.C() < 0.5) chirp(); }
        continue;
      }
      const dx = b.tx - b.x, dy = b.ty - b.y, dist = Math.hypot(dx, dy) || 1;
      const sp = 170;
      b.vx += ((dx / dist) * sp - b.vx) * dt * 1.6; b.vy += ((dy / dist) * sp - b.vy) * dt * 1.6;
      b.x += b.vx * dt; b.y += b.vy * dt;
      const tz = b.perch ? b.perch.z : 140 + Math.sin(b.ph * 0.05) * 50;
      b.z += (tz - b.z) * dt * (b.perch ? 3 : 0.8);
      if (dist < 30) {
        if (b.perch) { b.st = 'perch'; b.tT = 2 + C() * 4; b.x = b.tx; b.y = b.ty; b.z = b.perch.z; if (C() < 0.6) chirp(); }
        else if (C() < 0.45) {
          const trees = S.objs.filter((o) => o.k === 'tree' && o.st === 2);
          if (trees.length) { const t = trees[(C() * trees.length) | 0]; b.tx = t.x + (C() - 0.5) * 30; b.ty = t.y + 2; b.perch = { z: 70 * t.sz }; }
          else { b.tx = BW * (0.15 + C() * 0.7); b.ty = BH * (0.3 + C() * 0.6); }
        } else { b.tx = BW * (0.15 + C() * 0.7); b.ty = BH * (0.3 + C() * 0.6); }
      }
    }
    for (const d of S.deer) {
      d.ph += dt;
      if (d.st === 'graze') { d.wait -= dt; if (d.wait <= 0) { d.st = 'walk'; pickDeerTarget(d); } continue; }
      const dx = d.tx - d.x, dy = d.ty - d.y, dist = Math.hypot(dx, dy) || 1, sp = 46 * (d.sz < 0.8 ? 1.15 : 1);
      if (dist < 6) { d.st = 'graze'; d.wait = 2 + C() * 3; continue; }
      const nx = d.x + (dx / dist) * sp * dt, ny = d.y + (dy / dist) * sp * dt;
      const ci = clamp((ny / CS) | 0, 0, GH - 1) * GW + clamp((nx / CS) | 0, 0, GW - 1);
      if (nx > 0 && nx < BW && S.W[ci] > 0.01) { pickDeerTarget(d); continue; }
      d.x = nx; d.y = ny; if (Math.abs(dx) > 2) d.dir = dx > 0 ? 1 : -1;
    }
    for (const f of S.flies) {
      f.ph += dt * 20; f.a += (C() - 0.5) * dt * 6;
      f.x = clamp(f.x + Math.cos(f.a) * 40 * dt, 40, BW - 40); f.y = clamp(f.y + Math.sin(f.a) * 40 * dt, BH * 0.3, BH - 40);
      f.z = 18 + Math.sin(f.ph * 0.1) * 8;
    }
    // ambient bird song when birds are around
    if (S.birds.length) {
      S.birdT -= dt * (0.4 + S.life * 0.9);
      if (S.birdT <= 0) { S.birdT = 0.9 + C() * 1.8; chirp(); }
    }
  }
  let liveAudio = null;
  function chirp() {
    const v = (S.C() * 24) | 0, vol = 0.35 + S.C() * 0.3;
    sfx('bird', v, vol);
    if (liveAudio) liveAudio.bird(v, vol);
  }

  // ---------- particles (board coords + height z) ----------
  function burst(x, y, n, kind) {
    const C = S.C;
    for (let k = 0; k < n; k++) {
      const a = C() * TAU, s = C();
      const p = { k: kind, x, y, z: 2, vx: Math.cos(a) * 40 * s, vy: Math.sin(a) * 30 * s, vz: 0, life: 1, max: 1, rot: C() * TAU, vr: (C() - 0.5) * 8, col: '#fff', size: 4 };
      if (kind === 'drop') { p.vz = 160 + C() * 220; p.vx *= 1.5; p.vy *= 1.5; p.life = p.max = 0.7 + C() * 0.6; p.col = C() < 0.5 ? '#bff3ff' : '#6fd6f0'; p.size = 3 + C() * 3; }
      else if (kind === 'dirt') { p.vz = 80 + C() * 120; p.life = p.max = 0.5 + C() * 0.4; p.col = C() < 0.5 ? '#7a5a3a' : '#5a3e26'; p.size = 3 + C() * 3; }
      else if (kind === 'leafpop') { p.z = 50; p.vz = 40 + C() * 60; p.vx *= 1.4; p.life = p.max = 0.9 + C() * 0.6; p.col = ['#9be071', '#5aa645', '#c7e86e', '#fff2b0'][(C() * 4) | 0]; p.size = 3 + C() * 2.5; p.k = 'leaf'; }
      else if (kind === 'petal') { p.z = 160 + C() * 200; p.vz = -20; p.vx = 30 + C() * 60; p.life = p.max = 3 + C() * 2; p.col = ['#ff9fb8', '#fff2b0', '#ffffff', '#ffd23f'][(C() * 4) | 0]; p.size = 3.5 + C() * 2; p.k = 'leaf'; }
      S.parts.push(p);
    }
  }
  function partsStep(dt) {
    const C = S.C, P = S.parts;
    // emitters
    for (const sp of S.springs) {
      sp.t += dt;
      if (C() < dt * 26) { const p = { k: 'drop', x: (sp.x + 0.5) * CS + (C() - 0.5) * 6, y: (sp.y + 0.5) * CS + (C() - 0.5) * 4, z: 4, vx: (C() - 0.5) * 50, vy: (C() - 0.5) * 30, vz: 120 + C() * 90, life: 0.8, max: 0.8, col: C() < 0.5 ? '#dff8ff' : '#7fdcf2', size: 2.5 + C() * 2.5, rot: 0, vr: 0 }; P.push(p); }
    }
    if (S.life < 0.35 && C() < dt * 10 * (1 - S.life * 2.5)) P.push({ k: 'dust', x: C() * BW, y: C() * BH, z: 10 + C() * 60, vx: 30 + C() * 30, vy: (C() - 0.5) * 8, vz: 4, life: 2.5, max: 2.5, col: '#e8dccb', size: 2 + C() * 3, rot: 0, vr: 0 });
    if (S.life > 0.3 && S.nFlowers > 10 && C() < dt * 12 * S.life) {
      const fl = S.objs[(C() * S.objs.length) | 0];
      if (fl && fl.k !== 'spring') P.push({ k: 'pollen', x: fl.x, y: fl.y, z: 8, vx: 14 + C() * 18, vy: (C() - 0.5) * 10, vz: 10 + C() * 14, life: 3, max: 3, col: '#fff3a0', size: 2 + C() * 2.2, rot: C() * TAU, vr: 0 });
    }
    if (S.life > 0.45 && C() < dt * 3 * S.life) {
      const t = S.objs[(C() * S.objs.length) | 0];
      if (t && t.k === 'tree' && t.st === 2) P.push({ k: 'leaf', x: t.x + (C() - 0.5) * 40, y: t.y, z: 80 * t.sz, vx: 18 + C() * 20, vy: 4, vz: -18, life: 4, max: 4, col: C() < 0.5 ? '#c7e86e' : '#e8b84a', size: 3.5 + C() * 2, rot: C() * TAU, vr: (C() - 0.5) * 5 });
    }
    // foam riding the flow
    if (S.flowList.length) {
      S.foamAcc += dt * Math.min(70, 8 + S.flowList.length * 0.25);
      while (S.foamAcc > 1) {
        S.foamAcc -= 1;
        const i = S.flowList[(C() * S.flowList.length) | 0];
        S.foam.push({ x: (i % GW + C()) * CS, y: (((i / GW) | 0) + C()) * CS, life: 1.2 + C() * 0.8, max: 2, s: 1.2 + C() * 1.6 });
      }
    }
    for (let k = S.foam.length - 1; k >= 0; k--) {
      const f = S.foam[k]; f.life -= dt;
      const cx = clamp((f.x / CS) | 0, 0, GW - 1), cy = clamp((f.y / CS) | 0, 0, GH - 1), i = cy * GW + cx;
      if (f.life <= 0 || S.W[i] < 0.002) { S.foam[k] = S.foam[S.foam.length - 1]; S.foam.pop(); continue; }
      const vx = S.VX[i], vy = S.VY[i], m = Math.hypot(vx, vy) + 1e-6, sp = Math.min(90, m * 9000);
      f.x += (vx / m) * sp * dt; f.y += (vy / m) * sp * dt;
    }
    if (S.foam.length > 400) S.foam.splice(0, S.foam.length - 400);
    for (let k = P.length - 1; k >= 0; k--) {
      const p = P[k]; p.life -= dt;
      if (p.life <= 0) { P[k] = P[P.length - 1]; P.pop(); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.k === 'drop' || p.k === 'dirt') { p.vz -= 520 * dt; p.z += p.vz * dt; if (p.z < 0) { p.z = 0; p.vz = 0; p.vx *= 0.5; p.vy *= 0.5; } }
      else if (p.k === 'leaf') { p.z = Math.max(0, p.z + p.vz * dt); p.vx += Math.sin(p.life * 3 + p.rot) * 20 * dt; }
      else if (p.k === 'pollen') { p.z += p.vz * dt; p.vx += Math.sin(p.life * 2 + p.rot) * 6 * dt; }
      else p.z += p.vz * dt;
    }
    if (P.length > 700) P.splice(0, P.length - 700);
  }

  // ---------- bot ----------
  function botPlan() {
    const sp = [];
    for (const u of [0.5, 0.33, 0.67]) {
      const cy = Math.round((0.14 + S.R() * 0.05) * GH); let bx = Math.round(u * GW), best = -1;
      for (let ox = -3; ox <= 3; ox++) { const x = Math.round(u * GW) + ox, h = S.H[cy * GW + x]; if (h > best) { best = h; bx = x; } }
      sp.push([bx, cy]);
    }
    const Q = [{ k: 'wait', d: 0.5 }, { k: 'show' }];
    sp.forEach((p, j) => { Q.push({ k: 'goto', cell: () => p, d: j ? 0.5 : 0.6 }, { k: 'tap' }, { k: 'wait', d: 0.3 }); });
    Q.push({ k: 'hide' }, { k: 'until', fn: () => S.lakeCells > 260 || S.t > 17 });
    if (S.seed % 1000 >= 500) { Q.push({ k: 'idle' }); return { Q, i: 0, t: 0, from: null, to: null }; } // variant: never digs
    const target = [0.81 * GW, 0.85 * GH];
    let start = null;
    Q.push({ k: 'show' }, {
      k: 'goto', d: 0.7, cell: () => {
        let best = 1e9; start = [0.57 * GW, 0.75 * GH];
        for (let y = (0.55 * GH) | 0; y < GH; y++) for (let x = (0.45 * GW) | 0; x < GW * 0.7; x++) {
          const i = y * GW + x; if (S.W[i] < 0.012) continue;
          const dd = Math.hypot(x - target[0], y - target[1]); if (dd < best) { best = dd; start = [x - 1.5, y - 0.5]; }
        }
        return start;
      },
    }, { k: 'press' }, { k: 'drag', d: 1.7, path: () => [start, [lerp(start[0], target[0], 0.5), lerp(start[1], target[1], 0.5) - 1.5], target] }, { k: 'release' }, { k: 'wait', d: 0.4 }, { k: 'hide' }, { k: 'idle' });
    return { Q, i: 0, t: 0, from: null, to: null };
  }
  function cellScreen(c) { return toScreen((c[0] + 0.5) * CS, (c[1] + 0.5) * CS); }
  function botStep(dt) {
    const b = S.bot; if (!b) return;
    const c = game.cursor; const st = b.Q[b.i]; if (!st) return;
    b.t += dt;
    const next = () => { b.i++; b.t = 0; b.from = null; };
    switch (st.k) {
      case 'wait': if (b.t >= st.d) next(); break;
      case 'show': c.visible = true; c.down = false; if (c.x == null) { c.x = 760; c.y = 1500; } next(); break;
      case 'hide': if (b.t > 0.25) { c.visible = false; next(); } break;
      case 'until': if (st.fn()) next(); break;
      case 'goto': {
        if (!b.from) { b.from = [c.x, c.y]; b.cell = st.cell(); }
        const [tx, ty] = cellScreen(b.cell), k = Math.min(1, b.t / st.d), e = k * k * (3 - 2 * k);
        c.x = lerp(b.from[0], tx, e); c.y = lerp(b.from[1], ty, e);
        if (k >= 1) next(); break;
      }
      case 'tap': if (!b.from) { b.from = 1; c.down = true; game.pointer('down', c.x, c.y); game.pointer('up', c.x, c.y); } if (b.t > 0.14) { c.down = false; next(); } break;
      case 'press': c.down = true; game.pointer('down', c.x, c.y); next(); break;
      case 'drag': {
        if (!b.from) { b.from = st.path(); }
        const k = Math.min(1, b.t / st.d), P = b.from, seg = k * (P.length - 1), j = Math.min(P.length - 2, Math.floor(seg)), u = seg - j;
        const [x, y] = cellScreen([lerp(P[j][0], P[j + 1][0], u), lerp(P[j][1], P[j + 1][1], u)]);
        c.x = x; c.y = y; game.pointer('move', x, y);
        if (k >= 1) next(); break;
      }
      case 'release': c.down = false; game.pointer('up', c.x, c.y); next(); break;
      default: break;
    }
  }

  // ---------- game object ----------
  const game = {
    music: 'ambient', moments: [], cursor: { x: null, y: null, visible: false, down: false },
    init(seed) {
      if (!TX) buildTextures();
      game.moments = []; game.cursor.visible = false; game.cursor.x = null; hook = null;
      if (seed >= 1000) {
        const base = seed % 1000;
        const A = makeState(base), B = makeState(base);
        S = B; S.bot = botPlan(); presim = true;
        for (let k = 0; k < 150 * 60 && !(S.phase === 'win' && S.t - S.wonAt > 3.5); k++) tick(1 / 60, true);
        presim = false; game.cursor.visible = false;
        hook = { A, B, t: 0 };
        S = A; S.cam.z = 1; return;
      }
      hook = null;
      S = makeState(seed);
      S.bot = botPlan();
    },
    pointer(type, x, y) {
      if (hook) return;
      if (type === 'down' && !REC_MODE) ensureLiveAudio();
      if (S.phase !== 'play') {
        if (type === 'down' && S.t - S.endT > 1.0 && !game.bot) { game.init(S.seed + 1); }
        return;
      }
      const [bx, by] = unproj(x, y);
      const inside = bx >= 0 && by >= 0 && bx < BW && by < BH;
      if (type === 'down') {
        S.ptr = { sx: x, sy: y, bx, by, mode: inside ? 'pending' : 'none' };
      } else if (type === 'move' && S.ptr) {
        const p = S.ptr;
        if (p.mode === 'pending' && Math.hypot(x - p.sx, y - p.sy) > 26) {
          if (S.digLeft > 0.5) {
            p.mode = 'dig';
            const cx = clamp((p.bx / CS) | 0, 0, GW - 1), cy = clamp((p.by / CS) | 0, 0, GH - 1), i = cy * GW + cx;
            S.dig = { x: p.bx / CS - 0.5, y: p.by / CS - 0.5, base: Math.min(S.H[i], S.H[i] + S.W[i] - 0.01), dist: 0, cells: 0, path: [[p.bx, p.by]] };
            sfx('draw', 0, 0.5); S.hint = Math.min(S.hint, 0.99);
          } else p.mode = 'none';
        }
        if (p.mode === 'dig' && inside) digTo(bx, by);
      } else if (type === 'up' && S.ptr) {
        const p = S.ptr; S.ptr = null;
        if (p.mode === 'pending' && inside) { if (placeSpring(bx / CS - 0.5 + 0.5, by / CS - 0.5 + 0.5)) S.hint = Math.min(S.hint, 0.99); }
        if (p.mode === 'dig') { const d = S.dig; S.dig = null; if (d && d.cells > 2) { sfx('whoosh', 0, 0.4); game.moments.push({ frame: S.f, kind: 'dig', cells: d.cells, score: 4 }); } }
      }
    },
    key(k) { if (k === 'h') S.hint = 1; },
    update(dt) {
      if (hook) {
        hook.t += dt;
        S = hook.B; tick(dt, false, true); S = hook.A; tick(dt, false, true);
        if ((S.f % 30) === 0) { sfx('amb', 100, 1); sfx('ambw', 60, 1); }
        return;
      }
      tick(dt);
    },
    render(ctx) {
      if (hook) return renderHook(ctx);
      renderAll(ctx, false);
    },
    state() {
      let cw = 0, cg = 0, cn = 0, hmin = 9, lakeS = 0, ls = 0;
      for (let y = (0.74 * GH) | 0; y < 0.95 * GH; y++) for (let x = (0.7 * GW) | 0; x < 0.92 * GW; x++) { const i = y * GW + x; cn++; if (S.W[i] > 0.004) cw++; cg += S.G[i]; hmin = Math.min(hmin, S.H[i]); }
      for (let i = 0; i < N; i++) if (S.W[i] > 0.02 && i % GW < GW * 0.55) { lakeS += S.H[i] + S.W[i]; ls++; }
      return { cornerWet: cw, cornerG: +(cg / cn).toFixed(2), cornerHmin: +hmin.toFixed(3), lakeSurf: +(lakeS / (ls || 1)).toFixed(3), t: +S.t.toFixed(1), life: +(S.life * 100).toFixed(1), raw: +(S.lifeRaw * 100).toFixed(1), wet: S.wetCells, lake: S.lakeCells, trees: S.nTrees, flowers: S.nFlowers, birds: S.birds.length, deer: S.deer.length, phase: S.phase, springs: S.springs.length, dig: +S.digLeft.toFixed(1), timer: +S.timer.toFixed(1) };
    },
  };
  let presim = false;

  function tick(dt, silent, hookMode) {
    S.t += dt; S.f++;
    if (silent) { game.bot = true; }
    if (game.bot && !hookMode) botStep(dt);
    // springs
    for (let k = 0; k < SUB; k++) {
      for (const sp of S.springs) {
        const i = sp.y * GW + sp.x;
        S.W[i] += SPRING_Q * 0.36 / SUB;
        for (const o of [-1, 1, -GW, GW]) S.W[i + o] += SPRING_Q * 0.16 / SUB;
      }
      waterStep();
    }
    if (S.f % 17 === 0) moistureStep();
    greenStep(dt);
    if (S.shadeDirty || S.f % 45 === 0) computeShade(S);
    if (S.f % 15 === 1) computeLife();
    growStep(dt);
    animalsStep(dt);
    partsStep(dt);
    S.lifeShow += (S.life - S.lifeShow) * Math.min(1, dt * 3);
    S.grade += (S.life - S.grade) * Math.min(1, dt * 1.2);
    if (S.hint < 1) S.hint = Math.max(0, S.hint - dt * 0.6);
    // camera drift
    const c = S.cam; c.punch = (c.punch || 0) * Math.pow(0.02, dt);
    const zt = S.phase === 'win' ? 0.985 + 0.01 * Math.sin(S.t * 0.4) : 1.02 + 0.014 * Math.sin(S.t * 0.21);
    c.z += (zt + c.punch - c.z) * Math.min(1, dt * 1.5);
    c.x = 7 * Math.sin(S.t * 0.13); c.y = 6 * Math.sin(S.t * 0.17 + 1);
    // milestones
    const ms = [[0.25, 'birds', 'Birds are back!'], [0.45, 'deer', 'Deer arrived!'], [0.65, 'flies', 'Butterflies!'], [0.85, 'herd', 'The herd grows!']];
    for (const [th, key, label] of ms) {
      if (S.life >= th && !S.miles[key]) {
        S.miles[key] = S.t; S.banner = { text: label, t: 0 };
        if (key === 'birds') addBirds(3); else if (key === 'deer') addDeer(2); else if (key === 'flies') { addFlies(8); addBirds(3); } else { addDeer(2, true); addBirds(4); }
        sfx('lantern', Math.floor(th * 10), 0.55); chirp();
        game.moments.push({ frame: S.f, kind: key, life: S.life, score: 6 });
      }
    }
    if (S.banner) { S.banner.t += dt; if (S.banner.t > 2.6) S.banner = null; }
    // season & end
    if (S.phase === 'play') {
      if (S.springs.length) S.timer = Math.max(0, S.timer - dt);
      if (S.life >= 1) {
        S.phase = 'win'; S.endT = S.t; S.wonAt = S.t; sfx('win', 0, 0.8); sfx('lantern', 12, 0.6);
        for (let k = 0; k < 60; k++) burst(S.C() * BW, S.C() * BH, 1, 'petal');
        addBirds(5); chirp();
        game.moments.push({ frame: S.f, kind: 'win', at: +S.t.toFixed(1), score: 20 });
      } else if (S.timer <= 0) {
        S.phase = 'lose'; S.endT = S.t; sfx('lose', 0, 0.6);
        game.moments.push({ frame: S.f, kind: 'lose', life: S.life, score: 2 });
      }
    } else if (S.phase === 'win' && S.t - S.endT > 3) {
      if (S.C() < dt * 1.2) for (let k = 0; k < 3; k++) burst(S.C() * BW, S.C() * BH * 0.6, 1, 'petal');
    }
    if (game.bot && !presim && !hookMode && S.phase !== 'play' && S.t - S.endT > 14) { const sd = S.seed; game.init(sd); return; }
    if (!hookMode && S.f % 30 === 0) { sfx('amb', Math.round(S.life * 100), 1); sfx('ambw', Math.round(Math.min(1, S.wetCells / 900) * 100), 1); }
  }

  // ---------- rendering ----------
  function renderBoard() {
    const { H, SHD, NZ, LR, LG, LB } = S;
    const M = blurM(S.M);
    const gr = S.grade;
    const Wt = blurW(S.W), G = greenVis();
    for (let i = 0; i < N; i++) {
      const h = H[i], m = M[i], g = G[i], n = NZ[i];
      const hn = sm(0.25, 0.85, h);
      let r = lerp(178, 150, hn) + n * 9, gg = lerp(146, 146, hn) + n * 8, b = lerp(104, 140, hn) + n * 7;
      const mm = sm(0.12, 0.8, m) * (1 - g * 0.6);
      r = lerp(r, 120, mm * 0.75); gg = lerp(gg, 98, mm * 0.75); b = lerp(b, 74, mm * 0.75);
      const gs = sm(0.08, 0.75, g), lush = sm(0.75, 1, g);
      const GR = 128 - 52 * lush + n * 12, GG = 180 - 22 * lush + n * 14, GB = 76 - 8 * lush + n * 4;
      r = lerp(r, GR, gs); gg = lerp(gg, GG, gs); b = lerp(b, GB, gs);
      const rock = sm(0.66, 0.84, S.H0[i]);
      const moss = g * 0.7;
      const RR = lerp(132 + n * 10, 104, moss), RG = lerp(124 + n * 10, 138, moss), RB = lerp(118 + n * 9, 92, moss);
      const rk = rock * (1 - 0.8 * gs);
      r = lerp(r, RR, rk); gg = lerp(gg, RG, rk); b = lerp(b, RB, rk);
      const sh = SHD[i];
      LR[i] = r * sh; LG[i] = gg * sh; LB[i] = b * sh;
    }
    const img = TX.baseImg.data, cm = TX.crackMI.data, gm = TX.grassMI.data, wm = TX.waterMI.data, tn = TX.tnoise;
    const t = S.t;
    for (let ty = 0; ty < TH; ty++) {
      const odd = ty & 1; let y0 = odd ? (ty - 1) >> 1 : (ty >> 1) - 1; const ay = odd ? 0.25 : 0.75;
      let y1 = y0 + 1; if (y0 < 0) y0 = 0; if (y1 > GH - 1) y1 = GH - 1;
      for (let tx = 0; tx < TW; tx++) {
        const oddx = tx & 1; let x0 = oddx ? (tx - 1) >> 1 : (tx >> 1) - 1; const ax = oddx ? 0.25 : 0.75;
        let x1 = x0 + 1; if (x0 < 0) x0 = 0; if (x1 > GW - 1) x1 = GW - 1;
        const a = y0 * GW + x0, b2 = y0 * GW + x1, c = y1 * GW + x0, d = y1 * GW + x1;
        const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
        const nz = tn[ty * TW + tx];
        let r = LR[a] * w00 + LR[b2] * w10 + LR[c] * w01 + LR[d] * w11;
        let g = LG[a] * w00 + LG[b2] * w10 + LG[c] * w01 + LG[d] * w11;
        let bb = LB[a] * w00 + LB[b2] * w10 + LB[c] * w01 + LB[d] * w11;
        const w = Wt[a] * w00 + Wt[b2] * w10 + Wt[c] * w01 + Wt[d] * w11;
        const gv = G[a] * w00 + G[b2] * w10 + G[c] * w01 + G[d] * w11;
        const mv = M[a] * w00 + M[b2] * w10 + M[c] * w01 + M[d] * w11;
        const sh = SHD[a] * w00 + SHD[b2] * w10 + SHD[c] * w01 + SHD[d] * w11;
        const k = 1 + nz * 0.12; r *= k; g *= k; bb *= k;
        // wet shoreline darkening
        const wa = sm(0.00035, 0.0032, w), deep = sm(0.006, 0.11, w);
        if (wa > 0) {
          const ripple = 0.94 + 0.06 * Math.sin(tx * 0.21 + ty * 0.13 + t * 2.2) * Math.sin(ty * 0.17 - t * 1.7);
          const wl = (0.82 + 0.22 * sh) * ripple;
          const WR = lerp(104, 22, deep) * wl, WG = lerp(206, 104, deep) * wl, WB = lerp(206, 168, deep) * wl;
          const al = wa * 0.95;
          r = lerp(r, WR, al); g = lerp(g, WG, al); bb = lerp(bb, WB, al);
        }
        const o = (ty * TW + tx) * 4;
        img[o] = r; img[o + 1] = g; img[o + 2] = bb; img[o + 3] = 255;
        const gs = sm(0.25, 0.85, gv) * (1 - wa);
        gm[o + 3] = gs * 235;
        cm[o + 3] = (1 - sm(0.1, 0.55, mv)) * (1 - sm(0.05, 0.4, gv)) * (1 - wa) * (1 - sm(0.6, 0.8, H[a])) * 255;
        wm[o + 3] = wa * 255;
      }
    }
    TX.baseCv.getContext('2d').putImageData(TX.baseImg, 0, 0);
    TX.waterM.getContext('2d').putImageData(TX.waterMI, 0, 0);
    const b = TX.bctx;
    b.imageSmoothingEnabled = true; b.imageSmoothingQuality = 'high';
    b.globalCompositeOperation = 'copy'; b.drawImage(TX.baseCv, 0, 0, BW, BH); b.globalCompositeOperation = 'source-over';
    if (S.f - S.maskF >= 4 || TX.maskOwner !== S) {
      S.maskF = S.f; TX.maskOwner = S;
      TX.crackM.getContext('2d').putImageData(TX.crackMI, 0, 0);
      TX.grassM.getContext('2d').putImageData(TX.grassMI, 0, 0);
      maskLayer(TX.crackL, TX.crack, TX.crackM);
      maskLayer(TX.grassL, TX.grass, TX.grassM);
    }
    b.globalAlpha = 0.42; b.drawImage(TX.crackL, 0, 0); b.globalAlpha = 1;
    b.drawImage(TX.grassL, 0, 0);
    // water shimmer: two drifting ripple layers masked by water
    const wl = TX.waterL.getContext('2d');
    wl.globalCompositeOperation = 'copy';
    TX.ripPat.setTransform(new DOMMatrix().translate((t * 14) % 256, (t * 22) % 256));
    wl.fillStyle = TX.ripPat; wl.fillRect(0, 0, BW, BH);
    wl.globalCompositeOperation = 'lighter';
    TX.ripPat.setTransform(new DOMMatrix().scale(1.6, 1.3).rotate(28).translate((-t * 11) % 256, (t * 9) % 256));
    wl.globalAlpha = 0.6; wl.fillStyle = TX.ripPat; wl.fillRect(0, 0, BW, BH); wl.globalAlpha = 1;
    wl.globalCompositeOperation = 'destination-in'; wl.imageSmoothingEnabled = true; wl.drawImage(TX.waterM, 0, 0, BW, BH);
    wl.globalCompositeOperation = 'source-over';
    b.globalCompositeOperation = 'screen'; b.globalAlpha = 0.28 + 0.3 * gr; b.drawImage(TX.waterL, 0, 0);
    b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
  }
  let WB_ = null, WB2 = null, GV = null, MB = null, MB2 = null;
  function blurM(src) {
    if (!MB) { MB = new Float32Array(N); MB2 = new Float32Array(N); }
    for (let p = 0; p < 2; p++) {
      const a = p ? MB : src, o = p ? MB2 : MB;
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; o[i] = a[i] * 0.4 + ((x > 0 ? a[i - 1] : a[i]) + (x < GW - 1 ? a[i + 1] : a[i]) + (y > 0 ? a[i - GW] : a[i]) + (y < GH - 1 ? a[i + GW] : a[i])) * 0.15; }
    }
    return MB2;
  }
  function blurW(src) {
    if (!WB_) { WB_ = new Float32Array(N); WB2 = new Float32Array(N); }
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; const l = x > 0 ? src[i - 1] : src[i], r = x < GW - 1 ? src[i + 1] : src[i]; WB2[i] = src[i] * 0.5 + (l + r) * 0.25; }
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; const u = y > 0 ? WB2[i - GW] : WB2[i], d = y < GH - 1 ? WB2[i + GW] : WB2[i]; WB_[i] = Math.max(src[i] * 0.6, WB2[i] * 0.5 + (u + d) * 0.25); }
    return WB_;
  }
  // as the valley comes alive, even the slopes outside the fertile floor turn to meadow (visual only)
  function greenVis() {
    if (!GV) GV = new Float32Array(N);
    const k = sm(0.55, 1.0, S.grade) * 0.8;
    for (let i = 0; i < N; i++) { const g = S.G[i]; GV[i] = k > 0 ? Math.max(g, k * (0.8 + 0.25 * S.NZ[i]) * (1 - sm(0.85, 1.0, S.H0[i]) * 0.4)) : g; }
    return GV;
  }
  function maskLayer(dst, tex, mask) {
    const x = dst.getContext('2d');
    x.globalCompositeOperation = 'copy'; x.drawImage(tex, 0, 0);
    x.globalCompositeOperation = 'destination-in'; x.imageSmoothingEnabled = true; x.drawImage(mask, 0, 0, BW, BH);
    x.globalCompositeOperation = 'source-over';
  }

  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const r = lerp(pa >> 16, pb >> 16, t), g = lerp((pa >> 8) & 255, (pb >> 8) & 255, t), bl = lerp(pa & 255, pb & 255, t);
    return `rgb(${r | 0},${g | 0},${bl | 0})`;
  }

  function renderBackdrop(ctx) {
    const g = S.grade;
    const sky = ctx.createLinearGradient(0, 0, 0, 470);
    sky.addColorStop(0, mixHex('#7d7872', '#4aa6e0', g)); sky.addColorStop(1, mixHex('#c2b7a6', '#ffe6b8', g));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 470);
    const sun = ctx.createRadialGradient(830, 430, 10, 830, 430, 420);
    sun.addColorStop(0, `rgba(255,${(236 + 16 * g) | 0},${(200 - 30 * g) | 0},${0.25 + 0.6 * g})`); sun.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, W, 700);
    ctx.fillStyle = `rgba(255,255,255,${0.14 + 0.32 * g})`;
    for (let k = 0; k < 4; k++) {
      const x = ((k * 330 + S.t * (5 + k * 2)) % (W + 400)) - 200, y = 380 + k * 14;
      ctx.beginPath(); ctx.ellipse(x, y, 120, 14, 0, 0, TAU); ctx.ellipse(x + 40, y - 9, 70, 12, 0, 0, TAU); ctx.fill();
    }
    const hill = (base, amp, col, s, f) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, HH);
      for (let x = 0; x <= W; x += 24) ctx.lineTo(x, base + Math.sin(x * f + s) * amp + Math.sin(x * f * 2.7 + s * 3) * amp * 0.35);
      ctx.lineTo(W, HH); ctx.closePath(); ctx.fill();
    };
    hill(420, 26, mixHex('#9c9286', '#8fbfcf', g), 1, 0.006);
    hill(455, 20, mixHex('#867c70', '#79ad86', g), 4, 0.009);
    const fl = ctx.createLinearGradient(0, 470, 0, HH);
    fl.addColorStop(0, mixHex('#7c7266', '#6c9c5c', g)); fl.addColorStop(1, mixHex('#3c352e', '#2f4f30', g));
    ctx.fillStyle = fl; ctx.fillRect(0, 485, W, HH - 485);
  }

  function renderWorld(ctx) {
    renderBoard();
    const c = S.cam;
    renderBackdrop(ctx);
    ctx.save();
    ctx.setTransform(c.z, 0, 0, c.z, (1 - c.z) * CX + c.x, (1 - c.z) * CY + c.y);
    // board shadow
    if (!TX.shadow) { const c = mk(1300, 260), x = c.getContext('2d'); x.filter = 'blur(22px)'; x.fillStyle = 'rgba(20,16,10,0.5)'; x.beginPath(); x.ellipse(650, 130, WB * 0.56, 60, 0, 0, TAU); x.fill(); TX.shadow = c; }
    ctx.drawImage(TX.shadow, CX + 20 - 650, PB + SLAB + 40 - 130);
    // board strips (perspective)
    for (let r = 0; r < GH; r++) {
      const by0 = r * CS, y0 = projY(by0), y1 = projY(by0 + CS), w = WT + (WB - WT) * ((r + 0.5) / GH);
      ctx.drawImage(TX.board, 0, by0, BW, CS, CX - w / 2, y0, w, y1 - y0 + 0.6);
    }
    // back edge highlight + front slab
    renderSlab(ctx);
    // foam on water
    ctx.globalCompositeOperation = 'lighter';
    for (const f of S.foam) {
      proj(f.x, f.y); ctx.globalAlpha = Math.min(1, f.life * 1.5) * 0.55; const fw = f.s * 4 * PS;
      ctx.drawImage(TX.foam, PX - fw, PY - fw * 0.6, fw * 2, fw * 1.2);
    }
    // sparkles on water
    const nl = S.waterList.length;
    if (nl) {
      const cnt = Math.min(70, 10 + nl / 6), fr = Math.floor(S.t * 8);
      for (let k = 0; k < cnt; k++) {
        const hsh = hash(k, fr, 7), i = S.waterList[(hsh * nl) | 0];
        const ph = (S.t * 8) % 1, a = Math.sin(Math.PI * ph) * (0.3 + 0.6 * S.grade) * (0.5 + hash(k, fr, 9) * 0.5);
        proj((i % GW + hash(k, fr, 3)) * CS, (((i / GW) | 0) + hash(k, fr, 5)) * CS);
        const s = (3 + 5 * hash(k, fr, 11)) * PS;
        ctx.fillStyle = `rgba(255,255,240,${a})`;
        ctx.beginPath(); ctx.moveTo(PX - s * 1.6, PY); ctx.lineTo(PX, PY - s * 0.35); ctx.lineTo(PX + s * 1.6, PY); ctx.lineTo(PX, PY + s * 0.35); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(PX, PY - s * 0.8); ctx.lineTo(PX + s * 0.25, PY); ctx.lineTo(PX, PY + s * 0.8); ctx.lineTo(PX - s * 0.25, PY); ctx.closePath(); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    // dig preview path
    if (S.dig && S.dig.path.length > 1) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 4; ctx.setLineDash([10, 10]); ctx.lineDashOffset = -S.t * 40;
      ctx.beginPath(); S.dig.path.forEach(([x, y], j) => { proj(x, y); j ? ctx.lineTo(PX, PY) : ctx.moveTo(PX, PY); }); ctx.stroke(); ctx.setLineDash([]);
    }
    // ground shadows of flying birds
    for (const b of S.birds) { proj(b.x + b.z * 0.25, b.y + b.z * 0.18); ctx.fillStyle = `rgba(20,30,20,${0.18 - Math.min(0.12, b.z / 2500)})`; ctx.beginPath(); ctx.ellipse(PX, PY, 9 * PS, 4 * PS, 0, 0, TAU); ctx.fill(); }
    // objects + deer sorted by depth
    const dl = S.deer.slice().sort((a, b) => a.y - b.y); let di = 0;
    for (const o of S.objs) { while (di < dl.length && dl[di].y < o.y) { const d = dl[di++]; proj(d.x, d.y); drawDeer(ctx, d, PX, PY, PS); } drawObj(ctx, o); }
    while (di < dl.length) { const d = dl[di++]; proj(d.x, d.y); drawDeer(ctx, d, PX, PY, PS); }
    // butterflies, perched/flying birds
    for (const f of S.flies) drawFly(ctx, f);
    for (const b of S.birds) drawBird(ctx, b);
    // particles
    for (const p of S.parts) drawPart(ctx, p);
    ctx.restore();
  }

  function renderSlab(ctx) {
    const g = S.grade, x0 = CX - WB / 2, x1 = CX + WB / 2;
    // average greenness along the front rows
    let gsum = 0; for (let x = 0; x < GW; x++) gsum += S.G[(GH - 2) * GW + x]; gsum /= GW;
    const top = ctx.createLinearGradient(0, PB, 0, PB + SLAB);
    top.addColorStop(0, '#6b4e34'); top.addColorStop(0.45, '#57402c'); top.addColorStop(1, '#2e2219');
    ctx.fillStyle = top; ctx.beginPath(); ctx.moveTo(x0, PB); ctx.lineTo(x1, PB); ctx.lineTo(x1 - 8, PB + SLAB); ctx.quadraticCurveTo(CX, PB + SLAB + 26, x0 + 8, PB + SLAB); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 3;
    for (let k = 0; k < 3; k++) { ctx.beginPath(); for (let x = x0 + 4; x <= x1 - 4; x += 20) { const y = PB + 22 + k * 17 + Math.sin(x * 0.03 + k * 2) * 4; x === x0 + 4 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); }
    ctx.fillStyle = 'rgba(30,22,14,0.35)';
    for (let k = 0; k < 26; k++) { const x = x0 + 20 + hash(k, 1, 2) * (WB - 40), y = PB + 18 + hash(k, 2, 2) * (SLAB - 26); ctx.beginPath(); ctx.ellipse(x, y, 5 + hash(k, 3, 2) * 8, 3 + hash(k, 4, 2) * 4, 0, 0, TAU); ctx.fill(); }
    ctx.fillStyle = mixHex('#9a8466', '#4d9a3e', clamp(gsum * 1.4, 0, 1)); ctx.fillRect(x0, PB - 1, WB, 9);
    ctx.fillStyle = `rgba(255,255,255,${0.12 + 0.1 * g})`; ctx.fillRect(x0, PB - 1, WB, 2);
    // roots dangling once alive
    if (gsum > 0.3) { ctx.strokeStyle = 'rgba(70,110,50,0.6)'; ctx.lineWidth = 2; for (let k = 0; k < 14; k++) { const x = x0 + 30 + hash(k, 9, 1) * (WB - 60), l = 10 + hash(k, 8, 1) * 24 * gsum; ctx.beginPath(); ctx.moveTo(x, PB + 6); ctx.quadraticCurveTo(x + 5, PB + 6 + l * 0.6, x - 2, PB + 6 + l); ctx.stroke(); } }
  }

  function spr(ctx, s, x, y, k) { ctx.drawImage(s.c, x - s.ax * k, y - s.ay * k, s.c.width * k, s.c.height * k); }
  function drawObj(ctx, o) {
    proj(o.x, o.y);
    const x = PX, y = PY, ps = PS;
    if (o.k === 'flower') { const k = easeBack(o.t, 0.3) * o.sz * ps; if (k > 0) spr(ctx, TX.flowers[o.v], x, y, k); return; }
    if (o.k === 'bush') { const k = easeBack(o.t, 0.35) * o.sz * ps * 0.9; if (k > 0) spr(ctx, TX.bushes[o.v], x, y, k); return; }
    if (o.k === 'spring') {
      const a = easeBack(o.t, 0.4);
      ctx.save(); ctx.translate(x, y); ctx.scale(a * ps, a * ps * 0.8);
      ctx.fillStyle = 'rgba(30,24,18,0.35)'; ctx.beginPath(); ctx.ellipse(4, 6, 26, 18, 0, 0, TAU); ctx.fill();
      for (let k = 0; k < 7; k++) { const an = k * TAU / 7; ctx.fillStyle = k % 2 ? '#a89f94' : '#8d847a'; ctx.beginPath(); ctx.ellipse(Math.cos(an) * 18, Math.sin(an) * 14, 8, 6, an, 0, TAU); ctx.fill(); }
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 6);
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 15); g.addColorStop(0, '#e6fbff'); g.addColorStop(0.5, '#6fd6f0'); g.addColorStop(1, '#2a8fc0');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 14, 11, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.6 - pulse * 0.4})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 0, 8 + pulse * 10, 6 + pulse * 8, 0, 0, TAU); ctx.stroke();
      ctx.restore(); return;
    }
    if (o.k === 'tree') {
      const pop = easeBack(o.stT, 0.42);
      const sway = Math.sin(S.t * 1.3 + o.x * 0.02) * 0.035;
      ctx.save(); ctx.translate(x, y); ctx.rotate(sway);
      if (o.st === 0) { const k = pop * ps * 1.3; spr(ctx, TX.sprouts[0], 0, 0, k); }
      else if (o.st === 1) { const k = pop * ps * 0.95 * o.sz; spr(ctx, TX.saplings[o.v % 3], 0, 0, k); }
      else { const k = (0.55 + 0.45 * pop) * ps * 0.78 * o.sz; spr(ctx, TX.trees[o.v], 0, 0, k); }
      ctx.restore(); return;
    }
    if (o.k === 'deer') drawDeer(ctx, o.d, x, y, ps);
  }
  function drawDeer(ctx, d, x, y, ps) {
    const k = ps * 1.75 * d.sz, walking = d.st === 'walk', ph = d.ph * 9;
    ctx.save(); ctx.translate(x, y); ctx.scale(k * d.dir, k);
    ctx.fillStyle = 'rgba(20,28,14,0.32)'; ctx.beginPath(); ctx.ellipse(4, 1, 24, 6, 0, 0, TAU); ctx.fill();
    const legs = [[-12, 0], [-8, 1.6], [9, 0.8], [13, 2.4]];
    ctx.strokeStyle = '#5a3a22'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const [lx, o] of legs) { const sw = walking ? Math.sin(ph + o * 2) * 5 : 0; ctx.beginPath(); ctx.moveTo(lx, -20); ctx.lineTo(lx + sw, 0); ctx.stroke(); }
    const bob = walking ? Math.abs(Math.sin(ph)) * 1.2 : 0;
    const body = ctx.createLinearGradient(0, -32, 0, -16); body.addColorStop(0, '#b07a4a'); body.addColorStop(1, '#7e5232');
    ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, -24 - bob, 18, 8, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f3e6d2'; ctx.beginPath(); ctx.ellipse(-17, -26 - bob, 3.5, 3, 0, 0, TAU); ctx.fill();
    const graze = d.st === 'graze' ? Math.min(1, (3 - d.wait) * 2) * (0.7 + 0.3 * Math.sin(d.ph * 3)) : 0;
    const hx = 22, hy = lerp(-42, -12, graze) - bob;
    ctx.strokeStyle = '#9a6a40'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(13, -27 - bob); ctx.lineTo(hx - 3, hy + 4); ctx.stroke();
    ctx.fillStyle = '#a5714a'; ctx.beginPath(); ctx.ellipse(hx, hy, 6.5, 4.2, graze * 0.8 + 0.2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#7e5232'; ctx.beginPath(); ctx.ellipse(hx - 4, hy - 5, 2.4, 4, -0.5, 0, TAU); ctx.fill();
    if (d.buck) { ctx.strokeStyle = '#e4d2b0'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(hx - 2, hy - 4); ctx.lineTo(hx - 6, hy - 16); ctx.moveTo(hx - 4, hy - 10); ctx.lineTo(hx - 10, hy - 14); ctx.moveTo(hx + 1, hy - 4); ctx.lineTo(hx + 3, hy - 15); ctx.moveTo(hx + 2, hy - 10); ctx.lineTo(hx + 8, hy - 13); ctx.stroke(); }
    ctx.restore();
  }
  function drawBird(ctx, b) {
    proj(b.x, b.y);
    const x = PX, y = PY - b.z * PS, s = PS * 2.1;
    ctx.save(); ctx.translate(x, y);
    if (b.st === 'perch') {
      ctx.fillStyle = '#3a3f4a'; ctx.beginPath(); ctx.ellipse(0, 0, 5 * s, 4 * s, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(3.5 * s, -3.5 * s, 2.6 * s, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f2a03d'; ctx.beginPath(); ctx.moveTo(5.8 * s, -3.6 * s); ctx.lineTo(8.5 * s, -3 * s); ctx.lineTo(5.8 * s, -2.4 * s); ctx.fill();
    } else {
      const fl = Math.sin(b.ph) * 7 * s, dir = b.vx >= 0 ? 1 : -1;
      ctx.strokeStyle = '#2f3440'; ctx.lineWidth = 2.6 * s; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-11 * s, fl); ctx.quadraticCurveTo(-5 * s, -4 * s + fl * 0.3, 0, 0); ctx.quadraticCurveTo(5 * s, -4 * s + fl * 0.3, 11 * s, fl); ctx.stroke();
      ctx.fillStyle = '#2f3440'; ctx.beginPath(); ctx.ellipse(dir * 1.5 * s, 0.5 * s, 3.2 * s, 2 * s, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function drawFly(ctx, f) {
    proj(f.x, f.y);
    const x = PX, y = PY - f.z * PS, s = PS * 1.8, o = Math.abs(Math.sin(f.ph)) * 0.8 + 0.2;
    ctx.fillStyle = f.col;
    ctx.beginPath(); ctx.ellipse(x - 3.5 * s * o, y, 4 * s * o, 3 * s, -0.4, 0, TAU); ctx.ellipse(x + 3.5 * s * o, y, 4 * s * o, 3 * s, 0.4, 0, TAU); ctx.fill();
  }
  function drawPart(ctx, p) {
    proj(p.x, p.y);
    const x = PX, y = PY - p.z * PS, a = Math.min(1, p.life / p.max * 2.2);
    if (p.k === 'pollen') {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * 0.75; const r = p.size * 2.4;
      ctx.drawImage(TX.glow, x - r, y - r, r * 2, r * 2);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; return;
    }
    ctx.globalAlpha = p.k === 'dust' ? a * 0.35 : a;
    ctx.fillStyle = p.col;
    if (p.k === 'leaf') { ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot); ctx.beginPath(); ctx.ellipse(0, 0, p.size * PS, p.size * 0.45 * PS, 0, 0, TAU); ctx.fill(); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(x, y, p.size * PS, 0, TAU); ctx.fill(); }
    ctx.globalAlpha = 1;
  }

  // ---------- color grading ----------
  function grade(ctx) {
    const g = S.grade;
    ctx.save();
    if (g < 0.97) { ctx.globalCompositeOperation = 'saturation'; ctx.fillStyle = `rgba(128,128,128,${(1 - g) * 0.78})`; ctx.fillRect(0, 0, W, HH); }
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = g < 0.5 ? `rgba(110,122,138,${0.45 * (1 - g * 2)})` : `rgba(255,205,120,${0.55 * (g - 0.5) * 2})`;
    ctx.fillRect(0, 0, W, HH);
    if (g > 0.4) {
      ctx.globalCompositeOperation = 'screen';
      const a = (g - 0.4) / 0.6;
      const sun = ctx.createRadialGradient(900, 380, 20, 900, 380, 900); sun.addColorStop(0, `rgba(255,226,160,${0.35 * a})`); sun.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = sun; ctx.fillRect(0, 0, W, HH);
      // god rays
      ctx.globalAlpha = 0.07 * a;
      for (let k = 0; k < 5; k++) {
        const x0 = 980 - k * 170 + Math.sin(S.t * 0.3 + k) * 20;
        const rg = ctx.createLinearGradient(0, 300, 0, 1250); rg.addColorStop(0, '#fff2c8'); rg.addColorStop(1, 'rgba(255,242,200,0)'); ctx.fillStyle = rg; ctx.beginPath(); ctx.moveTo(x0, 300); ctx.lineTo(x0 + 70, 300); ctx.lineTo(x0 - 360, 1250); ctx.lineTo(x0 - 520, 1250); ctx.closePath(); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
    const v = ctx.createRadialGradient(CX, 960, 520, CX, 960, 1250); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(12,10,8,${0.5 - 0.2 * g})`);
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, HH);
    ctx.restore();
  }

  // ---------- UI ----------
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function txt(ctx, s, x, y, size, col, weight = 800, align = 'left') {
    ctx.font = `${weight} ${size}px "Segoe UI", "Trebuchet MS", system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = col; ctx.fillText(s, x, y);
  }
  function leafIcon(ctx, x, y, s, col) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.6); ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.55, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(s * 0.8, 0); ctx.stroke(); ctx.restore();
  }
  function dropIcon(ctx, x, y, s, full) {
    ctx.save(); ctx.translate(x, y);
    ctx.beginPath(); ctx.moveTo(0, -s * 1.25); ctx.bezierCurveTo(s * 0.9, -s * 0.2, s, s * 0.35, 0, s); ctx.bezierCurveTo(-s, s * 0.35, -s * 0.9, -s * 0.2, 0, -s * 1.25); ctx.closePath();
    if (full) { const g = ctx.createLinearGradient(0, -s, 0, s); g.addColorStop(0, '#9ff0ff'); g.addColorStop(1, '#2aa6d8'); ctx.fillStyle = g; ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(-s * 0.3, s * 0.1, s * 0.16, s * 0.3, 0.3, 0, TAU); ctx.fill(); }
    else { ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.restore();
  }
  function renderUI(ctx) {
    const life = S.phase === 'win' ? 1 : S.lifeShow, g = S.grade;
    // top panel
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6;
    ctx.fillStyle = 'rgba(28,30,26,0.55)'; rr(ctx, 60, 205, 960, 132, 40); ctx.fill();
    ctx.restore();
    leafIcon(ctx, 112, 250, 20, mixHex('#b8aa8a', '#7be36a', life));
    txt(ctx, 'LIFE', 142, 251, 30, 'rgba(255,255,255,0.75)', 800);
    txt(ctx, `${Math.floor(life * 100)}%`, 222, 249, 58, '#ffffff', 900);
    const bx = 100, by = 296, bw = 640, bh = 20;
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(ctx, bx, by, bw, bh, 10); ctx.fill();
    if (life > 0.005) {
      const gr = ctx.createLinearGradient(bx, 0, bx + bw, 0); gr.addColorStop(0, '#d9c27e'); gr.addColorStop(0.45, '#8fe060'); gr.addColorStop(1, '#46d0e8');
      ctx.fillStyle = gr; rr(ctx, bx, by, Math.max(bh, bw * life), bh, 10); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; rr(ctx, bx + 4, by + 3, Math.max(8, bw * life - 8), 5, 3); ctx.fill();
    }
    for (const [th, key] of [[0.25, 'birds'], [0.45, 'deer'], [0.65, 'flies'], [0.85, 'herd']]) {
      const x = bx + bw * th; ctx.fillStyle = S.miles[key] ? '#ffffff' : 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(x, by + bh / 2, 5, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(790, 228, 2, 86);
    // season timer
    const tl = S.timer, urgent = tl < 15 && S.phase === 'play';
    const sx = 834, sy = 271;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(sx, sy, 30, 0, TAU); ctx.stroke();
    ctx.strokeStyle = urgent ? '#ff8a5c' : '#ffd36b'; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(sx, sy, 30, -Math.PI / 2, -Math.PI / 2 + TAU * (tl / SEASON)); ctx.stroke(); ctx.lineCap = 'butt';
    ctx.fillStyle = urgent ? '#ff8a5c' : '#ffd36b'; ctx.beginPath(); ctx.arc(sx, sy, 9, 0, TAU); ctx.fill();
    for (let k = 0; k < 8; k++) { const a = k * TAU / 8; ctx.fillRect(sx + Math.cos(a) * 15 - 2, sy + Math.sin(a) * 15 - 2, 4, 4); }
    txt(ctx, 'DRY SEASON', 992, 247, 20, 'rgba(255,255,255,0.7)', 800, 'right');
    const mm = Math.floor(Math.ceil(tl) / 60), ss = Math.ceil(tl) % 60;
    txt(ctx, `${mm}:${String(ss).padStart(2, '0')}`, 992, 290, 44, urgent ? '#ffb08f' : '#ffffff', 900, 'right');
    // bottom: springs + dig
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 5;
    ctx.fillStyle = 'rgba(28,30,26,0.55)'; rr(ctx, 150, 1690, 780, 104, 52); ctx.fill(); ctx.restore();
    txt(ctx, 'SPRINGS', 200, 1742, 26, 'rgba(255,255,255,0.75)', 800);
    for (let k = 0; k < MAXSPR; k++) dropIcon(ctx, 350 + k * 52, 1744, 17, k >= S.springs.length);
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(520, 1712, 2, 60);
    txt(ctx, 'DIG', 552, 1742, 26, 'rgba(255,255,255,0.75)', 800);
    const dw = 260, dx = 622, dy = 1734;
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(ctx, dx, dy, dw, 18, 9); ctx.fill();
    const dk = S.digLeft / DIGMAX;
    if (dk > 0.01) { ctx.fillStyle = '#e0b072'; rr(ctx, dx, dy, Math.max(18, dw * dk), 18, 9); ctx.fill(); }
    // hint
    if (S.hint > 0 && S.phase === 'play') {
      ctx.globalAlpha = Math.min(1, S.hint * 1.5);
      ctx.fillStyle = 'rgba(28,30,26,0.5)'; rr(ctx, 180, 1608, 720, 58, 29); ctx.fill();
      txt(ctx, 'TAP  place a spring     DRAG  dig a channel', CX, 1638, 27, '#fff', 700, 'center');
      ctx.globalAlpha = 1;
    }
    // milestone banner
    if (S.banner) {
      const bt = S.banner.t, k = easeBack(bt, 0.35), a = Math.min(1, (2.6 - bt) / 0.3);
      ctx.save(); ctx.globalAlpha = a; ctx.translate(CX, 392); ctx.scale(k, k);
      ctx.font = '800 38px "Segoe UI", system-ui, sans-serif'; const w = ctx.measureText(S.banner.text).width + 80;
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; rr(ctx, -w / 2, -32, w, 64, 32); ctx.fill();
      leafIcon(ctx, -w / 2 + 34, 0, 13, '#4fbf55');
      txt(ctx, S.banner.text, 14, 1, 38, '#244a2a', 800, 'center');
      ctx.restore();
    }
    // end states
    if (S.phase !== 'play') {
      const et = S.t - S.endT, k = easeBack(et - 0.3, 0.45);
      if (k > 0) {
        ctx.save(); ctx.translate(CX, 1500); ctx.scale(k, k);
        const win = S.phase === 'win';
        ctx.fillStyle = win ? 'rgba(255,255,255,0.9)' : 'rgba(40,32,26,0.8)'; rr(ctx, -380, -90, 760, 180, 48); ctx.fill();
        txt(ctx, win ? 'VALLEY IN BLOOM' : 'THE DRY SEASON CAME', 0, -24, win ? 60 : 50, win ? '#2c6b35' : '#ffd9b0', 900, 'center');
        const sub = win ? `Rewilded with ${Math.ceil(S.timer)}s to spare` : `Life reached ${Math.floor(S.life * 100)}%  ·  tap to try again`;
        txt(ctx, sub, 0, 40, 30, win ? '#4c7a50' : '#f0e0cc', 700, 'center');
        ctx.restore();
      }
    }
  }

  function renderAll(ctx, noUI) {
    renderWorld(ctx);
    grade(ctx);
    if (!noUI) renderUI(ctx);
  }

  function renderHook(ctx) {
    const t = hook.t;
    const [ca, cb] = TX.split, xa = ca.getContext('2d'), xb = cb.getContext('2d');
    S = hook.A; renderAll(xa, true);
    S = hook.B; renderAll(xb, true);
    S = hook.A;
    // divider: holds near the middle, then sweeps left so the lush valley takes over
    let dx;
    if (t < 0.15) dx = lerp(W + 40, 560, easeOut(t / 0.15));
    else if (t < 1.05) dx = 560 + Math.sin(t * 3) * 14;
    else dx = lerp(560, -60, easeIn(Math.min(1, (t - 1.05) / 0.6)));
    ctx.drawImage(cb, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(dx + 110, 0); ctx.lineTo(dx - 110, HH); ctx.lineTo(0, HH); ctx.closePath(); ctx.clip();
    ctx.drawImage(ca, 0, 0); ctx.restore();
    // divider line + knob
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 7; ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.moveTo(dx + 110, 0); ctx.lineTo(dx - 110, HH); ctx.stroke();
    const ky = 900, kx = dx + 110 - 220 * (ky / HH);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(kx, ky, 38, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#2d5a33'; ctx.beginPath(); ctx.moveTo(kx - 24, ky); ctx.lineTo(kx - 8, ky - 13); ctx.lineTo(kx - 8, ky + 13); ctx.fill();
    ctx.beginPath(); ctx.moveTo(kx + 24, ky); ctx.lineTo(kx + 8, ky - 13); ctx.lineTo(kx + 8, ky + 13); ctx.fill();
    ctx.restore();
    // labels
    const la = Math.min(1, t / 0.2);
    ctx.globalAlpha = la;
    if (dx > 300) pill(ctx, 'BEFORE', Math.min(dx - 170, 260), 470, 'rgba(40,36,30,0.75)', '#e8dccb');
    pill(ctx, 'AFTER', Math.max(dx + 190, 820), 470, 'rgba(255,255,255,0.92)', '#2c6b35');
    ctx.globalAlpha = 1;
  }
  const easeOut = (k) => 1 - (1 - k) * (1 - k), easeIn = (k) => k * k;
  function pill(ctx, s, x, y, bg, fg) {
    ctx.font = '900 40px "Segoe UI", system-ui, sans-serif'; const w = ctx.measureText(s).width + 56;
    ctx.fillStyle = bg; rr(ctx, x - w / 2, y - 32, w, 64, 32); ctx.fill(); txt(ctx, s, x, y + 1, 40, fg, 900, 'center');
  }

  // ---------- live ambience (not used when recording) ----------
  function ensureLiveAudio() {
    if (liveAudio || REC_MODE || !globalThis.RWSND) return;
    try {
      const ac = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      const sr = ac.sampleRate, out = ac.createGain(); out.gain.value = 0.8; out.connect(ac.destination);
      const loop = (data, vol) => { const b = ac.createBuffer(1, data.length, sr); b.copyToChannel(data, 0); const s = ac.createBufferSource(); s.buffer = b; s.loop = true; const g = ac.createGain(); g.gain.value = vol; s.connect(g).connect(out); s.start(); return g; };
      const wind = loop(RWSND.wind(sr, 12), 0.3), water = loop(RWSND.water(sr, 9), 0);
      const cache = new Map();
      liveAudio = {
        bird(v, vol) { let b = cache.get(v); if (!b) { const d = RWSND.chirp(sr, v); b = ac.createBuffer(1, d.length, sr); b.copyToChannel(d, 0); cache.set(v, b); } const s = ac.createBufferSource(); s.buffer = b; const g = ac.createGain(); g.gain.value = vol * 0.6; s.connect(g).connect(out); s.start(); },
      };
      setInterval(() => {
        if (!S) return; const now = ac.currentTime;
        wind.gain.setTargetAtTime(0.06 + 0.32 * (1 - S.life), now, 0.5);
        water.gain.setTargetAtTime(Math.min(1, S.wetCells / 900) * 0.4, now, 0.5);
      }, 250);
    } catch (e) { liveAudio = null; }
  }

  Juice.runGame(game);
})();
