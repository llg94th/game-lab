// Adds Gloamtoll's custom sound kit (sounds.js) to a Reel rendered by games/_rec/rec.mjs: drone bed, war drums
// driven by the game's intensity events, bell tolls, sword whooshes, impacts and monster hisses. Then re-muxes
// and makes the upload copy. Usage (after `node ../_rec/rec.mjs ../22-hollow-bell reel`):  node mix.mjs [reel-01]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FFMPEG = path.resolve(HERE, '../../../../tools/ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe');
const name = process.argv[2] || 'reel-01';
const out = path.join(HERE, 'out');
const ctx = { Math, Float32Array }; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(HERE, 'sounds.js'), 'utf8'), ctx);
const SND = ctx.HBSND;

const wav = fs.readFileSync(path.join(out, 'audio.wav'));
const sr = wav.readUInt32LE(24), n = (wav.length - 44) / 2, dur = n / sr;
const mix = new Float32Array(n);
for (let i = 0; i < n; i++) mix[i] = wav.readInt16LE(44 + i * 2) / 32000;
const events = JSON.parse(fs.readFileSync(path.join(out, 'events.json'), 'utf8')).sort((a, b) => a.t - b.t);
const add = (buf, t, g) => { const off = Math.floor(t * sr); for (let k = 0; k < buf.length && off + k < n; k++) if (off + k >= 0) mix[off + k] += buf[k] * g; };

// intensity curve (0..1) from the game's hb_int events
const pts = events.filter((e) => e.sfx === 'hb_int').map((e) => [e.t, e.v / 100]);
if (!pts.length) pts.push([0, 0.3]);
const inten = (t) => { let v = pts[0][1]; for (const [pt, pv] of pts) { if (pt > t) break; v = pv; } return v; };

// drone bed
const drone = SND.drone(sr, 14);
let ig = 0;
for (let i = 0; i < n; i++) {
  if (i % 480 === 0) ig += (inten(i / sr) - ig) * 0.15;
  mix[i] += drone[i % drone.length] * (0.16 + 0.12 * ig);
}
// war drums: 84 bpm, density follows intensity
const beat = 60 / 84, D0 = SND.synth('hb_drum', sr, 0), D1 = SND.synth('hb_drum', sr, 1), D2 = SND.synth('hb_drum', sr, 2);
for (let k = 0; k * beat < dur - 0.3; k++) {
  const t = k * beat, v = inten(t), b4 = k % 4;
  if (v >= 0.9) { add(D0, t, 0.42); if (b4 % 2 === 0) add(D1, t, 0.5); add(D2, t + beat / 2, 0.35); }
  else if (v >= 0.6) { add(D0, t, 0.32); if (b4 === 0) add(D1, t, 0.4); }
  else if (v >= 0.4) { if (b4 % 2 === 0) add(D0, t, 0.26); }
}
// game sound kit
const GAIN = { hb_toll: 0.75, hb_swing: 0.5, hb_thud: 0.75, hb_hiss: 0.5, hb_roll: 0.4, hb_ember: 0.45, hb_hurt: 0.7, hb_glug: 0.3, hb_slam: 0.9, hb_heart: 0.7, hb_drum: 0.6 };
const cache = new Map(), budget = new Map();
for (const e of events) {
  if (!e.sfx.startsWith('hb_') || e.sfx === 'hb_int') continue;
  const slot = `${e.sfx}|${Math.floor(e.t / 0.08)}`, used = budget.get(slot) || 0;
  if (used >= (e.sfx === 'hb_toll' ? 1 : 3)) continue; budget.set(slot, used + 1);
  const key = `${e.sfx}|${e.v}`; let b = cache.get(key);
  if (!b) { b = SND.synth(e.sfx, sr, e.v); cache.set(key, b); }
  if (b) add(b, e.t, (e.vol ?? 1) * (GAIN[e.sfx] ?? 0.5));
}
const fadeOut = Math.floor(1.2 * sr), pcm = Buffer.alloc(n * 2);
for (let i = 0; i < n; i++) {
  let x = Math.tanh(mix[i] * 1.0); if (i > n - fadeOut) x *= (n - i) / fadeOut; if (i < 1440) x *= i / 1440;
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32000), i * 2);
}
const mixPath = path.join(out, 'audio-mix.wav');
fs.writeFileSync(mixPath, Buffer.concat([Buffer.from(wav.subarray(0, 44)), pcm]));
const final = path.join(HERE, `${name}.mp4`), up = path.join(HERE, `${name}-upload.mp4`);
const run = (args) => { const r = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' }); if (r.status) throw new Error('ffmpeg failed'); };
run(['-i', path.join(out, 'video.mp4'), '-i', mixPath, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', final]);
run(['-i', final, '-c:v', 'libx264', '-preset', 'slow', '-b:v', '2400k', '-maxrate', '3000k', '-bufsize', '6000k', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', up]);
console.log('wrote', final, 'and', up);
