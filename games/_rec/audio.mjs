// Renders the Reel soundtrack: procedural music + game sfx events, using the same synth as the games.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ctx = { Math, Float32Array, Object };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(HERE, '../_lib/sfx.js'), 'utf8'), ctx);
const GSFX = ctx.GSFX;

export function renderAudio({ events, duration, music, musicGain = 0.3, sfxGain = 0.8, out, sr = 48000 }) {
  const n = Math.ceil(duration * sr), mix = new Float32Array(n);
  if (music) {
    const m = GSFX.music(music, duration + 1, sr);
    for (let i = 0; i < n; i++) mix[i] += m[i] * musicGain;
  }
  const cache = new Map();
  // limit density: at most 6 voices of the same sfx per 100 ms
  const budget = new Map();
  for (const e of events.sort((a, b) => a.t - b.t)) {
    const slot = `${e.sfx}|${Math.floor(e.t * 10)}`;
    const used = budget.get(slot) || 0; if (used >= 6) continue; budget.set(slot, used + 1);
    const key = `${e.sfx}|${e.v}`;
    let buf = cache.get(key); if (!buf) { buf = GSFX.synth(e.sfx, sr, e.v); cache.set(key, buf); }
    const off = Math.floor(e.t * sr), g = (e.vol ?? 1) * sfxGain;
    for (let k = 0; k < buf.length && off + k < n; k++) mix[off + k] += buf[k] * g;
  }
  const fadeIn = Math.floor(0.03 * sr), fadeOut = Math.floor(1.2 * sr);
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    let x = Math.tanh(mix[i] * 1.1);
    if (i < fadeIn) x *= i / fadeIn;
    if (i > n - fadeOut) x *= (n - i) / fadeOut;
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32000), i * 2);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8); hdr.write('fmt ', 12);
  hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22); hdr.writeUInt32LE(sr, 24);
  hdr.writeUInt32LE(sr * 2, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(out, Buffer.concat([hdr, pcm]));
}
