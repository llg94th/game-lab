// Rillbloom ambience: procedural wind, babbling water and bird phrases (deterministic, no samples).
// Used live in the browser (WebAudio) by game.js and by mix.mjs to render the Reel's ambient bed.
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
  // make a buffer loop seamlessly by cross-fading its tail into its head
  function loopify(out, sr, fade = 0.6) {
    const F = Math.floor(fade * sr), n = out.length - F, res = new Float32Array(n);
    for (let i = 0; i < n; i++) res[i] = out[i];
    for (let i = 0; i < F; i++) { const k = i / F; res[i] = out[i] * k + out[n + i] * (1 - k); }
    return res;
  }

  // a short bird phrase: 2-5 chirps, swept sine with a little vibrato
  function chirp(sr, v) {
    const n = ng(101 + v * 7919); const r = () => (n() + 1) / 2;
    const notes = 2 + Math.floor(r() * 4);
    const out = new Float32Array(Math.floor(sr * (0.16 * notes + 0.2)));
    const base = 2300 + r() * 1900, kind = v % 3;
    let t0 = 0;
    for (let k = 0; k < notes; k++) {
      const d = kind === 2 ? 0.03 + r() * 0.03 : 0.05 + r() * 0.08;
      const f0 = base * (0.85 + r() * 0.35), f1 = kind === 1 ? f0 * (1.2 + r() * 0.4) : f0 * (0.6 + r() * 0.5);
      const N = Math.floor(d * sr), off = Math.floor(t0 * sr); let ph = 0;
      for (let i = 0; i < N && off + i < out.length; i++) {
        const t = i / N; const f = f0 + (f1 - f0) * t + Math.sin(i / sr * TAU * 38) * 90;
        ph += TAU * f / sr;
        out[off + i] += (Math.sin(ph) + 0.12 * Math.sin(ph * 2)) * Math.pow(Math.sin(Math.PI * t), 1.4) * 0.25;
      }
      t0 += d + 0.025 + r() * 0.07;
    }
    return out;
  }

  // dusty wind: low-passed noise with a wandering cutoff and slow gusts
  function wind(sr, dur, seed = 3) {
    const n = ng(seed), N = Math.floor(dur * sr), out = new Float32Array(N);
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      const gust = 0.45 + 0.35 * Math.sin(t * 0.53 + 1) * Math.sin(t * 0.21) + 0.2 * Math.sin(t * 1.3 + 2);
      const k = 0.006 + 0.03 * (0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.17 + 2));
      a += (n() - a) * k; b += (a - b) * k * 2; c += (n() - c) * 0.2;
      out[i] = b * gust * 6 + (c - b) * 0.04 * gust;
    }
    return normalize(loopify(out, sr), 0.6);
  }

  // babbling brook: soft hiss + many tiny rising "bloop" bubbles
  function water(sr, dur, seed = 5) {
    const n = ng(seed), N = Math.floor(dur * sr), out = new Float32Array(N);
    let lp = 0, lp2 = 0;
    for (let i = 0; i < N; i++) { const x = n(); lp += (x - lp) * 0.25; lp2 += (lp - lp2) * 0.05; out[i] = (lp - lp2) * 0.35; }
    const r = () => (n() + 1) / 2;
    const count = Math.floor(dur * 34);
    for (let k = 0; k < count; k++) {
      const off = Math.floor(r() * N), d = 0.012 + r() * 0.035, L = Math.floor(d * sr);
      const f0 = 350 + r() * 900, rise = 1.4 + r() * 1.4, amp = 0.15 + r() * 0.35; let ph = 0;
      for (let i = 0; i < L && off + i < N; i++) {
        const t = i / L; ph += TAU * f0 * (1 + (rise - 1) * t) / sr;
        out[off + i] += Math.sin(ph) * Math.sin(Math.PI * t) * Math.exp(-t * 2) * amp;
      }
    }
    return normalize(loopify(out, sr), 0.6);
  }

  G.RWSND = { chirp, wind, water };
})(globalThis);
