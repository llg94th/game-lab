// Procedural sound effects + music, fully deterministic (no samples, no external assets).
// Used live in the browser (WebAudio buffers) and by games/_rec/audio.mjs to render the Reel soundtrack.
(function (G) {
  'use strict';
  const TAU = Math.PI * 2;
  function noiseGen(seed) {
    let s = (seed | 0) || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; };
  }
  const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));
  function render(dur, sr, fn) {
    const n = Math.floor(dur * sr), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = fn(i / sr, i);
    return out;
  }
  const PENTA = [0, 2, 4, 7, 9];
  const penta = (i, base) => base * Math.pow(2, (Math.floor(i / 5) * 12 + PENTA[((i % 5) + 5) % 5]) / 12);
  function bell(sr, f, dur, amp) {
    const parts = [[1, 1], [2.01, 0.5], [3.02, 0.25], [4.17, 0.12]];
    return render(dur, sr, (t) => {
      let s = 0; for (const [m, a] of parts) s += Math.sin(TAU * f * m * t) * a * Math.exp(-t * (2.5 + m * 1.5));
      return s * amp * Math.min(1, t * 400);
    });
  }

  const defs = {
    pop(sr, v) { let ph = 0; const f0 = 420 * Math.pow(2, Math.min(v, 24) / 12); return render(0.14, sr, (t) => { const f = f0 * (1 + 1.5 * Math.exp(-t * 50)); ph += TAU * f / sr; return Math.sin(ph) * env(t, 0.002, 0.05) * 0.55; }); },
    bounce(sr, v) { let ph = 0; return render(0.13, sr, (t) => { const f = 260 + 1400 * t + v * 30; ph += f / sr; return ((ph % 1) < 0.5 ? 1 : -1) * env(t, 0.002, 0.04) * 0.22; }); },
    boom(sr, v) {
      const n = noiseGen(7 + v); let lp = 0, lp2 = 0, ph = 0;
      return render(0.75, sr, (t) => {
        lp += (n() - lp) * 0.12; lp2 += (lp - lp2) * 0.3;
        ph += TAU * (48 + 90 * Math.exp(-t * 18)) / sr;
        return (lp2 * 2.6 * env(t, 0.001, 0.13) + Math.sin(ph) * env(t, 0.002, 0.2) * 0.9) * 0.75;
      });
    },
    hit(sr) {
      const n = noiseGen(3); let ph = 0;
      return render(0.45, sr, (t) => { ph += (130 * Math.exp(-t * 4)) / sr; const saw = (ph % 1) * 2 - 1; return (saw * 0.6 + n() * 0.4 * Math.exp(-t * 20)) * env(t, 0.002, 0.15) * 0.6; });
    },
    draw(sr) {
      const n = noiseGen(11); let bp = 0, lp = 0;
      return render(0.22, sr, (t) => { const x = n(); lp += (x - lp) * (0.05 + t * 1.5); bp = x - lp; return bp * Math.sin(Math.PI * t / 0.22) * 0.25; });
    },
    combo(sr, v) { return bell(sr, penta(5 + Math.min(v, 14), 220), 0.6, 0.35); },
    win(sr) {
      const notes = [0, 4, 7, 12, 16].map((s) => 392 * Math.pow(2, s / 12));
      const out = new Float32Array(Math.floor(1.4 * sr));
      notes.forEach((f, i) => { const b = bell(sr, f, 1.0, 0.28); const off = Math.floor(i * 0.09 * sr); for (let k = 0; k < b.length && off + k < out.length; k++) out[off + k] += b[k]; });
      return out;
    },
    lose(sr) { let ph = 0; return render(0.9, sr, (t) => { ph += (330 * Math.pow(0.5, t * 1.6)) / sr; return (((ph % 1) < 0.5 ? 1 : -1) * 0.18) * env(t, 0.01, 0.4); }); },
    grain(sr, v) { const n = noiseGen(19 + v); let lp = 0; return render(0.03, sr, (t) => { lp += (n() - lp) * (0.3 + (v % 5) * 0.1); return (n() - lp) * Math.exp(-t * 200) * 0.5; }); },
    jar(sr, v) { return bell(sr, penta(8 + (v % 10), 220), 1.2, 0.4); },
    chime(sr, v) { return bell(sr, penta(7 + (v % 12), 220), 0.9, 0.22); },
    snap(sr) { const n = noiseGen(23); let ph = 0; return render(0.35, sr, (t) => { ph += TAU * (900 * Math.exp(-t * 12) + 80) / sr; return (n() * Math.exp(-t * 60) * 0.6 + Math.sin(ph) * env(t, 0.002, 0.08) * 0.5) * 0.7; }); },
    whoosh(sr) { const n = noiseGen(29); let lp = 0; return render(0.9, sr, (t) => { lp += (n() - lp) * (0.02 + 0.1 * Math.sin(Math.PI * t / 0.9)); return lp * 3 * Math.sin(Math.PI * t / 0.9) * 0.5; }); },
    lantern(sr, v) {
      const out = bell(sr, penta(10 + (v % 5), 220), 1.6, 0.35); const b2 = bell(sr, penta(12 + (v % 5), 220), 1.6, 0.25);
      for (let i = 0; i < out.length; i++) { const t = i / sr; out[i] += (b2[i] || 0) + Math.sin(TAU * 110 * t) * Math.sin(Math.PI * Math.min(1, t / 1.6)) * 0.12; }
      return out;
    },
    click(sr) { return render(0.05, sr, (t) => Math.sin(TAU * 1800 * t) * Math.exp(-t * 120) * 0.3); },
  };

  function synth(name, sr, v = 0) { const d = defs[name]; return d ? d(sr, v | 0) : new Float32Array(1); }

  // ---- music ----
  function addInto(out, src, off, gain) { for (let k = 0; k < src.length && off + k < out.length; k++) if (off + k >= 0) out[off + k] += src[k] * gain; }
  function kick(sr) { let ph = 0; return render(0.3, sr, (t) => { ph += TAU * (45 + 110 * Math.exp(-t * 30)) / sr; return Math.sin(ph) * env(t, 0.001, 0.12); }); }
  function hat(sr, seed) { const n = noiseGen(seed); let lp = 0; return render(0.05, sr, (t) => { const x = n(); lp += (x - lp) * 0.6; return (x - lp) * Math.exp(-t * 90) * 0.5; }); }
  function pluck(sr, f, dur, bright) {
    let ph = 0, lp = 0;
    return render(dur, sr, (t) => { ph += f / sr; const tri = 1 - 4 * Math.abs((ph % 1) - 0.5); const saw = (ph % 1) * 2 - 1; const x = tri * (1 - bright) + saw * bright; lp += (x - lp) * (0.08 + 0.5 * Math.exp(-t * 18)); return lp * env(t, 0.003, dur * 0.35); });
  }
  function pad(sr, freqs, dur) {
    return render(dur, sr, (t) => {
      let s = 0; for (const f of freqs) s += Math.sin(TAU * f * t) + 0.6 * Math.sin(TAU * f * 1.004 * t + 1) + 0.3 * Math.sin(TAU * f * 2.003 * t);
      const a = Math.min(1, t / (dur * 0.35)) * Math.min(1, (dur - t) / (dur * 0.4));
      return s * a * 0.08;
    });
  }
  const STYLES = {
    arcade: { bpm: 126, root: 110, prog: [[0, 'm'], [-4, 'M'], [3, 'M'], [-2, 'M']], drums: true, arp: 0.55 },
    chill: { bpm: 92, root: 130.81, prog: [[0, 'M'], [-3, 'm'], [5, 'M'], [7, 'M']], drums: 'soft', arp: 0.15 },
    ambient: { bpm: 70, root: 98, prog: [[0, 'M'], [-3, 'm'], [-7, 'M'], [-5, 'M']], drums: false, arp: 0 },
  };
  function music(style, seconds, sr) {
    const S = STYLES[style] || STYLES.arcade;
    const out = new Float32Array(Math.floor(seconds * sr));
    const step = 60 / S.bpm / 4; // 16th note
    const K = kick(sr), Hh = hat(sr, 5), Hs = hat(sr, 9);
    const rng = noiseGen(77);
    const nSteps = Math.ceil(seconds / step);
    for (let i = 0; i < nSteps; i++) {
      const bar = Math.floor(i / 16), s16 = i % 16, off = Math.floor(i * step * sr);
      const [rootOff, q] = S.prog[bar % S.prog.length];
      const root = S.root * Math.pow(2, rootOff / 12);
      const triad = [0, q === 'm' ? 3 : 4, 7, 12, q === 'm' ? 15 : 16, 19];
      if (S.drums === true) {
        if (s16 % 4 === 0) addInto(out, K, off, 0.9);
        if (s16 % 4 === 2) addInto(out, Hh, off, 0.35);
        if (s16 % 8 === 4) addInto(out, Hs, off, 0.5);
        if (s16 % 2 === 0) addInto(out, pluck(sr, root / 2, step * 1.8, 0.7), off, 0.45);
      } else if (S.drums === 'soft') {
        if (s16 === 0 || s16 === 10) addInto(out, K, off, 0.55);
        if (s16 % 4 === 2) addInto(out, Hs, off, 0.15);
        if (s16 % 8 === 0) addInto(out, pluck(sr, root / 2, step * 6, 0.2), off, 0.5);
      }
      if (S.arp && (S.drums === true || s16 % 2 === 0)) {
        const pat = [0, 2, 1, 3, 2, 4, 3, 5];
        const n = triad[pat[(S.drums === true ? s16 : s16 / 2) % pat.length]];
        addInto(out, pluck(sr, root * 2 * Math.pow(2, n / 12), step * 2.5, S.arp), off, S.drums === true ? 0.22 : 0.3);
      }
      if (!S.drums) {
        if (s16 === 0) addInto(out, pad(sr, [root, root * Math.pow(2, triad[1] / 12), root * 1.5], step * 16 * 1.1), off, 1);
        if (s16 % 4 === 0 && rng() > 0.35) {
          const deg = Math.floor((rng() * 0.5 + 0.5) * 8);
          addInto(out, bell(sr, penta(deg + 10, S.root), 2.0, 0.18), off, 1);
        }
      }
    }
    let peak = 0; for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    const g = peak > 0 ? 0.9 / peak : 1; for (let i = 0; i < out.length; i++) out[i] *= g;
    return out;
  }

  G.GSFX = { synth, music, names: Object.keys(defs) };
})(globalThis);
