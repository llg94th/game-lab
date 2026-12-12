// Loamhold ambience: procedural colony rustle (hundreds of tiny legs), rain and a warm underground drone.
// Deterministic, no samples. Used live in the browser by game.js (WebAudio loops) and by mix.mjs for the Reel.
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
  function loopify(out, sr, fade = 0.5) {
    const F = Math.floor(fade * sr), n = out.length - F, res = new Float32Array(n);
    for (let i = 0; i < n; i++) res[i] = out[i];
    for (let i = 0; i < F; i++) { const k = i / F; res[i] = out[i] * k + out[n + i] * (1 - k); }
    return res;
  }

  // many tiny scratchy footsteps: short filtered noise ticks scattered in time
  function rustle(sr, dur = 6, seed = 4) {
    const n = ng(seed), N = Math.floor(dur * sr), out = new Float32Array(N);
    const r = () => (n() + 1) / 2;
    const count = Math.floor(dur * 320);
    for (let k = 0; k < count; k++) {
      const off = Math.floor(r() * N), L = Math.floor((0.002 + r() * 0.007) * sr), amp = 0.04 + r() * r() * 0.3;
      let lp = 0; const kf = 0.25 + r() * 0.5;
      for (let i = 0; i < L && off + i < N; i++) { const t = i / L; lp += (n() - lp) * kf; out[off + i] += lp * (1 - t) * (1 - t) * amp; }
    }
    // soften: gentle low-pass, then remove rumble
    let a = 0, b = 0;
    for (let i = 0; i < N; i++) { a += (out[i] - a) * 0.55; b += (a - b) * 0.01; out[i] = a - b; }
    return normalize(loopify(out, sr, 0.3), 0.55);
  }

  // rain: pinkish hiss with wandering intensity + scattered drip pings
  function rain(sr, dur = 8, seed = 8) {
    const n = ng(seed), N = Math.floor(dur * sr), out = new Float32Array(N);
    let b0 = 0, b1 = 0, b2 = 0, hp = 0;
    for (let i = 0; i < N; i++) {
      const w = n(); b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      const p = (b0 + b1 + b2 + w * 0.1848) * 0.2; hp += (p - hp) * 0.02;
      const t = i / sr; out[i] = (p - hp) * (0.75 + 0.25 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 1));
    }
    const r = () => (n() + 1) / 2, drops = Math.floor(dur * 26);
    for (let k = 0; k < drops; k++) {
      const off = Math.floor(r() * N), f = 1200 + r() * 2600, L = Math.floor(0.03 * sr), amp = 0.05 + r() * 0.18; let ph = 0;
      for (let i = 0; i < L && off + i < N; i++) { const t = i / L; ph += TAU * f * (1 - 0.3 * t) / sr; out[off + i] += Math.sin(ph) * Math.exp(-t * 6) * amp; }
    }
    return normalize(loopify(out, sr, 0.6), 0.6);
  }

  // warm earth drone: low hum with slow beating plus soft filtered rumble
  function drone(sr, dur = 8, seed = 2) {
    const n = ng(seed), N = Math.floor(dur * sr), out = new Float32Array(N);
    let lp = 0, lp2 = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      lp += (n() - lp) * 0.004; lp2 += (lp - lp2) * 0.01;
      const hum = Math.sin(TAU * 55 * t) * 0.5 + Math.sin(TAU * 82.5 * t + 1) * 0.3 * (0.6 + 0.4 * Math.sin(t * 0.8)) + Math.sin(TAU * 110.4 * t) * 0.15;
      out[i] = hum * (0.7 + 0.3 * Math.sin(t * 0.37)) + lp2 * 18;
    }
    return normalize(loopify(out, sr, 1.0), 0.5);
  }

  G.COLSND = { rustle, rain, drone };
})(globalThis);
