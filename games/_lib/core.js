// Shared harness for the channel's prototypes: RNG, particles, shake, floating text,
// sound (WebAudio live / event list when recording) and the window.REC contract (see OPS.md).
(function (G) {
  'use strict';
  const W = 1080, H = 1920;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeRng(seed) {
    const r = mulberry32(seed >>> 0);
    r.range = (a, b) => a + (b - a) * r();
    r.int = (a, b) => Math.floor(a + (b - a + 1) * r());
    r.pick = (arr) => arr[Math.floor(r() * arr.length)];
    r.sign = () => (r() < 0.5 ? -1 : 1);
    return r;
  }

  class Particles {
    constructor() { this.list = []; }
    add(p) {
      this.list.push(Object.assign({ vx: 0, vy: 0, life: 0.6, size: 6, color: '#fff', drag: 0.9, g: 0, add: true, shrink: true }, p, { max: p.life || 0.6 }));
    }
    burst(rng, x, y, n, opt) {
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2, s = rng.range(opt.speed * 0.3, opt.speed);
        this.add({
          x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
          life: rng.range((opt.life || 0.6) * 0.5, opt.life || 0.6),
          size: rng.range((opt.size || 6) * 0.5, opt.size || 6),
          color: Array.isArray(opt.color) ? rng.pick(opt.color) : opt.color,
          drag: opt.drag ?? 0.9, g: opt.g || 0, add: opt.add ?? true,
        });
      }
    }
    update(dt) {
      const L = this.list;
      for (let i = L.length - 1; i >= 0; i--) {
        const p = L[i];
        p.life -= dt;
        if (p.life <= 0) { L[i] = L[L.length - 1]; L.pop(); continue; }
        const d = Math.pow(p.drag, dt * 60);
        p.vx *= d; p.vy = p.vy * d + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
    }
    draw(ctx) {
      for (const pass of [false, true]) {
        ctx.globalCompositeOperation = pass ? 'lighter' : 'source-over';
        for (const p of this.list) {
          if (p.add !== pass) continue;
          const k = p.life / p.max;
          ctx.globalAlpha = Math.min(1, k * 1.5);
          ctx.fillStyle = p.color;
          const s = p.shrink ? p.size * (0.3 + 0.7 * k) : p.size;
          ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }

  class Texts {
    constructor() { this.list = []; }
    add(text, x, y, opt = {}) {
      this.list.push({ big: (opt.size || 64) >= 80, text, x, y, size: opt.size || 64, color: opt.color || '#fff', life: opt.life || 1.0, max: opt.life || 1.0, vy: opt.vy ?? -80 });
    }
    update(dt) {
      for (let i = this.list.length - 1; i >= 0; i--) {
        const t = this.list[i]; t.life -= dt; t.y += t.vy * dt;
        if (t.life <= 0) this.list.splice(i, 1);
      }
    }
    draw(ctx) {
      for (const t of this.list) {
        const age = t.max - t.life;
        const pop = age < 0.12 ? 0.4 + (age / 0.12) * 0.8 : age < 0.22 ? 1.2 - ((age - 0.12) / 0.1) * 0.2 : 1;
        ctx.save();
        ctx.globalAlpha = Math.min(1, t.life / 0.25);
        ctx.translate(t.x, t.y); ctx.scale(pop, pop);
        drawText(ctx, t.text, 0, 0, t.size, t.color);
        ctx.restore();
      }
    }
  }

  function drawText(ctx, text, x, y, size, color, stroke = '#000', align = 'center') {
    ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, size * 0.16);
    ctx.strokeStyle = stroke; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  class Shake {
    constructor() { this.trauma = 0; this.t = 0; }
    add(a) { this.trauma = Math.min(40, this.trauma + a); }
    update(dt) { this.t += dt; this.trauma *= Math.pow(0.0025, dt); if (this.trauma < 0.1) this.trauma = 0; }
    offset() {
      const k = this.trauma;
      return [Math.sin(this.t * 91.7) * k + Math.sin(this.t * 37.1) * k * 0.5, Math.cos(this.t * 83.3) * k + Math.sin(this.t * 29.9) * k * 0.5];
    }
  }

  // ---- sound ----
  const params = new URLSearchParams(location.search);
  const REC_MODE = params.get('rec') === '1';
  let actx = null, master = null; const bufCache = new Map(); const lastPlay = new Map();
  let frame = 0; let events = []; let frameSfx = new Map();
  function sfx(name, v = 0, vol = 1) {
    v = Math.round(v);
    if (REC_MODE) {
      const key = name + '|' + v;
      const prev = frameSfx.get(key);
      if (prev) { prev.vol = Math.max(prev.vol, vol); return; }
      const ev = { frame, sfx: name, v, vol };
      frameSfx.set(key, ev); events.push(ev);
      return;
    }
    if (!actx || !G.GSFX) return;
    const now = actx.currentTime, key = name + '|' + v;
    if ((lastPlay.get(name) || 0) > now - 0.03) return;
    lastPlay.set(name, now);
    let buf = bufCache.get(key);
    if (!buf) {
      const data = G.GSFX.synth(name, actx.sampleRate, v);
      buf = actx.createBuffer(1, data.length, actx.sampleRate); buf.copyToChannel(data, 0);
      bufCache.set(key, buf);
    }
    const src = actx.createBufferSource(); src.buffer = buf;
    const g = actx.createGain(); g.gain.value = vol;
    src.connect(g).connect(master); src.start();
  }
  function unlockAudio(musicStyle) {
    if (actx || REC_MODE) return;
    actx = new (G.AudioContext || G.webkitAudioContext)();
    master = actx.createGain(); master.gain.value = 0.7; master.connect(actx.destination);
    if (musicStyle && G.GSFX) {
      const data = G.GSFX.music(musicStyle, 32, actx.sampleRate);
      const buf = actx.createBuffer(1, data.length, actx.sampleRate); buf.copyToChannel(data, 0);
      const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = actx.createGain(); g.gain.value = 0.25; src.connect(g).connect(master); src.start();
    }
  }

  // ---- harness ----
  function runGame(game) {
    const canvas = document.getElementById('game');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    let seed = parseInt(params.get('seed') || '0', 10) || (Date.now() % 100000);
    game.bot = params.get('bot') === '1';
    function reset(s) { seed = s; frame = 0; events = []; frameSfx = new Map(); game.init(seed); }
    function tick() { frameSfx = new Map(); game.update(1 / 60); frame++; }
    function draw() {
      game.render(ctx);
      if (game.cursor && game.cursor.visible) drawCursor(ctx, game.cursor);
    }
    reset(seed);

    function toGame(e) {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height];
    }
    let down = false;
    canvas.addEventListener('pointerdown', (e) => { unlockAudio(game.music); down = true; canvas.setPointerCapture(e.pointerId); const [x, y] = toGame(e); game.bot = false; game.pointer('down', x, y); });
    canvas.addEventListener('pointermove', (e) => { const [x, y] = toGame(e); game.pointer(down ? 'move' : 'hover', x, y); });
    canvas.addEventListener('pointerup', (e) => { down = false; const [x, y] = toGame(e); game.pointer('up', x, y); });
    G.addEventListener('keydown', (e) => {
      unlockAudio(game.music);
      if (e.key === 'r') reset((seed + 1) % 100000);
      if (e.key === 'b') game.bot = !game.bot;
      if (game.key) game.key(e.key);
    });

    if (REC_MODE) {
      G.REC = {
        seed(n) { reset(n); game.bot = true; draw(); },
        step(n = 1) { for (let i = 0; i < n; i++) tick(); draw(); },
        fast(n) { for (let i = 0; i < n; i++) tick(); },
        input(ev) { game.pointer(ev.type, ev.x, ev.y); },
        events() { const e = events; events = []; return e; },
        state() { return Object.assign({ frame }, game.state ? game.state() : {}); },
        moments() { return game.moments || []; },
        setBot(b) { game.bot = b; },
        canvas,
      };
    } else {
      let acc = 0, last = performance.now();
      const loop = (now) => {
        acc += Math.min(0.1, (now - last) / 1000); last = now;
        while (acc >= 1 / 60) { tick(); acc -= 1 / 60; }
        draw(); requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  function drawCursor(ctx, c) {
    ctx.save();
    ctx.translate(c.x, c.y);
    const press = c.down ? 0.85 : 1;
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(0, 0, 44 * press, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.stroke();
    if (c.down) { ctx.beginPath(); ctx.arc(0, 0, 64, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.stroke(); }
    ctx.restore();
  }

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  G.Juice = { W, H, makeRng, Particles, Texts, Shake, drawText, sfx, runGame, clamp, lerp, REC_MODE };
})(globalThis);
