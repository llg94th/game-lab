// Gloamtoll sound kit: bell tolls, sword whooshes, impact thuds, monster hisses, a low drone and war drums.
// Fully procedural and deterministic (no samples). Used live in the browser (WebAudio) by game.js and by
// mix.mjs to render the Reel soundtrack from the game's sound events.
(function (G) {
  'use strict';
  const TAU = Math.PI * 2;
  function ng(seed) {
    let s = (seed | 0) || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; };
  }
  function normalize(out, peak) {
    let p = 0; for (let i = 0; i < out.length; i++) p = Math.max(p, Math.abs(out[i]));
    if (p > 0) for (let i = 0; i < out.length; i++) out[i] *= peak / p;
    return out;
  }
  function loopify(out, sr, fade = 0.8) {
    const F = Math.floor(fade * sr), n = out.length - F, res = new Float32Array(n);
    for (let i = 0; i < n; i++) res[i] = out[i];
    for (let i = 0; i < F; i++) { const k = i / F; res[i] = out[i] * k + out[n + i] * (1 - k); }
    return res;
  }
  // state-variable filter; run() returns band-pass, .lp/.hp readable after
  function SVF() {
    const s = { lp: 0, bp: 0, hp: 0 };
    s.run = (x, fc, sr, q) => {
      const f = 2 * Math.sin(Math.PI * Math.min(fc, sr / 6) / sr);
      s.lp += f * s.bp; s.hp = x - s.lp - q * s.bp; s.bp += f * s.hp; return s.bp;
    };
    return s;
  }
  function make(dur, sr, fn) { const n = Math.floor(dur * sr), out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = fn(i / sr, i); return out; }

  // ---------------------------------------------------------------- bells
  // v0 = shrine bell (bright), v1 = great bell / boss (deep), v2 = distant toll
  function toll(sr, v) {
    const f0 = [174, 69, 110][v] || 174, dur = [3.4, 5.2, 3.6][v] || 3.4;
    const P = [[0.5, 0.55, 0.32], [1, 1, 0.8], [1.19, 0.55, 1.5], [1.5, 0.42, 1.8], [2, 0.45, 2.2], [2.51, 0.22, 3.1], [2.66, 0.18, 3.5], [3.01, 0.15, 4.2], [4.16, 0.08, 6]];
    const n = ng(41 + v), lp = SVF();
    const out = make(dur, sr, (t) => {
      let s = 0;
      for (let k = 0; k < P.length; k++) {
        const [r, a, d] = P[k];
        const beat = k === 1 ? 1 + 0.28 * Math.sin(TAU * 1.3 * t) : k === 0 ? 1 + 0.2 * Math.sin(TAU * 0.6 * t) : 1;
        s += Math.sin(TAU * f0 * r * t) * a * beat * Math.exp(-t * d * (v === 1 ? 0.6 : 0.85));
      }
      const strike = n() * Math.exp(-t * 70) * 0.5 + Math.sin(TAU * f0 * 5.43 * t) * Math.exp(-t * 26) * 0.22;
      let x = (s + strike) * Math.min(1, t * 400);
      if (v === 2) x = lp.run(x, 900, sr, 0.9) * 0.0 + (lp.lp);
      return x;
    });
    return normalize(out, v === 2 ? 0.45 : 0.85);
  }

  // ---------------------------------------------------------------- sword
  function swing(sr, v) {
    const d = 0.26, n = ng(13 + v), f = SVF(), f2 = SVF(), pk = 1 + (v % 4) * 0.11;
    return normalize(make(d, sr, (t) => {
      const u = t / d, x = n();
      const fc = (450 + 2800 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.15)), 1.6)) * pk;
      const e = u < 0.38 ? Math.pow(u / 0.38, 1.5) : Math.exp(-(u - 0.38) * 6);
      return (f.run(x, fc, sr, 0.7) * 0.9 + f2.run(x, fc * 0.35, sr, 1.2) * 0.5) * e;
    }), 0.8);
  }
  // v0 = flesh-less hollow (wraith/husk), v1 = killing blow, v2 = steel on bronze (boss)
  function thud(sr, v) {
    const n = ng(31 + v); let ph = 0, lp = 0;
    const metal = [[1250, 1], [1873, 0.7], [2711, 0.5], [3907, 0.3], [5120, 0.2]];
    return normalize(make(v === 2 ? 0.9 : 0.42, sr, (t) => {
      ph += TAU * ((v === 1 ? 40 : 52) + 140 * Math.exp(-t * 26)) / sr;
      const body = Math.sin(ph) * Math.exp(-t * (v === 1 ? 9 : 14)) * (v === 1 ? 1.25 : 1);
      const x = n(); lp += (x - lp) * 0.18;
      const burst = lp * 2.2 * Math.exp(-t * 40) + (x > 0 ? 1 : -1) * Math.exp(-t * 90) * 0.22;
      let m = 0; for (const [f, a] of metal) m += Math.sin(TAU * f * (v === 2 ? 0.62 : 1) * t) * a;
      m *= Math.exp(-t * (v === 2 ? 5 : 38)) * (v === 2 ? 0.32 : 0.1);
      return Math.tanh((body + burst + m) * 1.4);
    }), 0.9);
  }

  // ---------------------------------------------------------------- monsters
  // v0 wraith shriek, v1 husk chitter, v2 golem roar, v3 dissolve wail
  function hiss(sr, v) {
    const n = ng(61 + v), f = SVF(), f2 = SVF();
    if (v === 1) {
      let ph = 0;
      return normalize(make(0.5, sr, (t) => {
        const gate = Math.sin(TAU * 26 * t) > 0.2 ? 1 : 0.15;
        ph += 88 / sr; const saw = (ph % 1) * 2 - 1;
        const e = Math.min(1, t * 30) * Math.exp(-t * 4.5);
        return (f.run(n(), 2600, sr, 0.6) * gate * 0.9 + saw * 0.22 * (0.5 + 0.5 * Math.sin(TAU * 31 * t))) * e;
      }), 0.55);
    }
    if (v === 2) {
      let a = 0, b = 0;
      return normalize(make(1.7, sr, (t) => {
        a += (52 + 8 * Math.sin(t * 3)) / sr; b += 79 / sr;
        const am = 0.6 + 0.4 * Math.sin(TAU * 23 * t);
        const growl = (((a % 1) * 2 - 1) + 0.7 * ((b % 1) * 2 - 1)) * am;
        const breath = f.run(n(), 520 + 300 * Math.sin(t * 2), sr, 0.5) * 1.6;
        const e = Math.min(1, t / 0.18) * Math.exp(-Math.max(0, t - 0.5) * 2.4);
        return Math.tanh((growl * 0.7 + breath) * 1.8) * e;
      }), 0.85);
    }
    const d = v === 3 ? 0.45 : 0.6; let ph = 0;
    return normalize(make(d, sr, (t) => {
      const u = t / d;
      const fc = (v === 3 ? 2600 - 1900 * u : 4200 - 2400 * u);
      const noise = f.run(n(), fc, sr, 0.35) + f2.run(n(), fc * 1.6, sr, 0.5) * 0.4;
      ph += TAU * ((v === 3 ? 620 - 380 * u : 980 - 520 * u) * (1 + 0.03 * Math.sin(TAU * 7 * t))) / sr;
      const e = Math.min(1, t / 0.05) * Math.exp(-u * 3.2);
      return (noise * 0.9 + Math.sin(ph) * 0.16) * e;
    }), v === 3 ? 0.45 : 0.6);
  }

  // ---------------------------------------------------------------- misc
  function roll(sr) {
    const n = ng(71), f = SVF();
    return normalize(make(0.32, sr, (t) => {
      const u = t / 0.32, x = n();
      const flap = 0.6 + 0.4 * Math.sin(TAU * 38 * t);
      return f.run(x, 260 + 1300 * Math.sin(Math.PI * u), sr, 0.9) * Math.sin(Math.PI * u) * flap;
    }), 0.5);
  }
  function ember(sr, v) {
    const n = ng(81 + v), f = SVF(); const out = new Float32Array(Math.floor(0.8 * sr));
    for (let i = 0; i < out.length; i++) { const t = i / sr; out[i] = f.run(n(), 300 + 900 * t, sr, 1) * Math.sin(Math.PI * t / 0.8) * 0.35; }
    const r = () => (n() + 1) / 2;
    for (let k = 0; k < 26; k++) {
      const off = Math.floor(Math.pow(r(), 1.6) * 0.7 * sr), a = 0.25 + r() * 0.6, L = Math.floor(0.004 * sr);
      for (let i = 0; i < L && off + i < out.length; i++) out[off + i] += n() * a * (1 - i / L);
    }
    return normalize(out, 0.5);
  }
  function hurt(sr) {
    const n = ng(91); let ph = 0;
    return normalize(make(0.55, sr, (t) => {
      ph += TAU * (60 + 90 * Math.exp(-t * 20)) / sr;
      return Math.tanh(Math.sin(ph) * Math.exp(-t * 9) * 1.4 + (Math.sin(TAU * 196 * t) + Math.sin(TAU * 207.6 * t)) * 0.25 * Math.exp(-t * 6) + n() * Math.exp(-t * 35) * 0.4);
    }), 0.8);
  }
  function glug(sr, v) {
    const out = new Float32Array(Math.floor(0.22 * sr)), base = 330 * Math.pow(2, (v % 6) / 12);
    for (let k = 0; k < 2; k++) {
      let ph = 0; const off = Math.floor(k * 0.075 * sr), L = Math.floor(0.07 * sr);
      for (let i = 0; i < L && off + i < out.length; i++) { const u = i / L; ph += TAU * base * (1 + k * 0.3) * (1 + 1.6 * u) / sr; out[off + i] += Math.sin(ph) * Math.sin(Math.PI * u) * 0.5; }
    }
    return out;
  }
  function slam(sr) {
    const n = ng(101); let ph = 0, lp = 0, lp2 = 0;
    return normalize(make(1.5, sr, (t) => {
      ph += TAU * (28 + 70 * Math.exp(-t * 9)) / sr;
      const x = n(); lp += (x - lp) * 0.04; lp2 += (lp - lp2) * 0.1;
      return Math.tanh((Math.sin(ph) * Math.exp(-t * 3.2) * 1.3 + lp2 * 9 * Math.exp(-t * 2.2) + x * Math.exp(-t * 30) * 0.7) * 1.3);
    }), 0.95);
  }
  function heart(sr) {
    const out = new Float32Array(Math.floor(0.6 * sr));
    for (const [o, a] of [[0, 1], [0.22, 0.75]]) {
      let ph = 0; const off = Math.floor(o * sr);
      for (let i = 0; off + i < out.length && i < 0.3 * sr; i++) { const t = i / sr; ph += TAU * (48 + 40 * Math.exp(-t * 30)) / sr; out[off + i] += Math.sin(ph) * Math.exp(-t * 16) * a; }
    }
    return normalize(out, 0.7);
  }
  // war drum: v0 taiko, v1 deep, v2 rim
  function drum(sr, v) {
    const n = ng(111 + v), f = SVF(); let ph = 0;
    if (v === 2) return make(0.08, sr, (t) => f.run(n(), 3200, sr, 0.4) * Math.exp(-t * 70) * 0.5);
    return normalize(make(v === 1 ? 0.9 : 0.6, sr, (t) => {
      ph += TAU * ((v === 1 ? 38 : 62) + (v === 1 ? 60 : 70) * Math.exp(-t * 22)) / sr;
      return Math.tanh(Math.sin(ph) * Math.exp(-t * (v === 1 ? 4.5 : 7)) * 1.3 + f.run(n(), 900, sr, 0.8) * Math.exp(-t * 28) * 0.6);
    }), 0.9);
  }
  // low drone bed with wind, loopable
  function drone(sr, dur, seed = 7) {
    const n = ng(seed), N = Math.floor(dur * sr), out = new Float32Array(N); let a = 0, b = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      let s = 0.34 * Math.sin(TAU * 55 * t) + 0.24 * Math.sin(TAU * 55.31 * t) + 0.18 * Math.sin(TAU * 82.4 * t + 0.6 * Math.sin(TAU * 0.11 * t));
      s += 0.11 * Math.sin(TAU * 110.4 * t) * (0.5 + 0.5 * Math.sin(TAU * 0.07 * t));
      s += 0.05 * Math.sin(TAU * 130.8 * t) * (0.5 + 0.5 * Math.sin(TAU * 0.13 * t + 1));
      const k = 0.004 + 0.02 * (0.5 + 0.5 * Math.sin(t * 0.41) * Math.sin(t * 0.19 + 2));
      a += (n() - a) * k; b += (a - b) * k * 2;
      const gust = 0.5 + 0.3 * Math.sin(t * 0.6 + 1) * Math.sin(t * 0.23) + 0.2 * Math.sin(t * 1.7);
      out[i] = s * 0.55 + b * gust * 5;
    }
    return normalize(loopify(out, sr), 0.6);
  }

  const defs = {
    hb_toll: toll, hb_swing: swing, hb_thud: thud, hb_hiss: hiss, hb_roll: roll, hb_ember: ember,
    hb_hurt: hurt, hb_glug: glug, hb_slam: slam, hb_heart: heart, hb_drum: drum,
  };
  function synth(name, sr, v = 0) { const d = defs[name]; return d ? d(sr, v | 0) : null; }
  G.HBSND = { synth, drone, has: (n) => !!defs[n] };
})(globalThis);
