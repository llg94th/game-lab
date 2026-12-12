// Adds Loamhold's ambience (colony rustle that grows with the ant count, rain, warm underground drone) to a Reel
// rendered by games/_rec/rec.mjs, then re-muxes and makes the upload copy. Usage (after
// `node ../_rec/rec.mjs ../21-tiny-colony reel`):  node mix.mjs [reel-01]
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
const SND = ctx.COLSND;

const wav = fs.readFileSync(path.join(out, 'audio.wav'));
const sr = wav.readUInt32LE(24), n = (wav.length - 44) / 2;
const mix = new Float32Array(n);
for (let i = 0; i < n; i++) mix[i] = wav.readInt16LE(44 + i * 2) / 32000;
const events = JSON.parse(fs.readFileSync(path.join(out, 'events.json'), 'utf8')).sort((a, b) => a.t - b.t);

// colony size / rain curves over Reel time from the game's 'amb' / 'rainc' events (hard cuts between segments)
const curve = (kind) => { const p = events.filter((e) => e.sfx === kind).map((e) => [e.t, e.v / 100]); return p.length ? p : [[0, 0]]; };
const at = (pts, t) => { if (t <= pts[0][0]) return pts[0][1]; for (let k = 1; k < pts.length; k++) if (pts[k][0] >= t) { const [t0, v0] = pts[k - 1], [t1, v1] = pts[k]; return t1 - t0 > 0.6 ? v1 : v0 + (v1 - v0) * (t - t0) / (t1 - t0); } return pts.at(-1)[1]; };
const antC = curve('amb'), rainC = curve('rainc');
const rus = SND.rustle(sr, 6), rain = SND.rain(sr, 8), drone = SND.drone(sr, 8);
let ag = 0, rg = 0, sa = 0, sr2 = 0;
for (let i = 0; i < n; i++) {
  const t = i / sr;
  if (i % 480 === 0) { ag = at(antC, t); rg = at(rainC, t); }
  sa += (ag - sa) * 0.0008; sr2 += (rg - sr2) * 0.0008;
  mix[i] += rus[i % rus.length] * (0.02 + 0.22 * sa * sa) + rain[i % rain.length] * 0.42 * sr2 + drone[i % drone.length] * 0.07;
}
const fadeOut = Math.floor(1.2 * sr), pcm = Buffer.alloc(n * 2);
for (let i = 0; i < n; i++) {
  let x = Math.tanh(mix[i] * 1.05); if (i > n - fadeOut) x *= (n - i) / fadeOut; if (i < 1440) x *= i / 1440;
  pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32000), i * 2);
}
const hdr = Buffer.from(wav.subarray(0, 44));
const mixPath = path.join(out, 'audio-mix.wav');
fs.writeFileSync(mixPath, Buffer.concat([hdr, pcm]));
const final = path.join(HERE, `${name}.mp4`), up = path.join(HERE, `${name}-upload.mp4`);
const run = (args) => { const r = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' }); if (r.status) throw new Error('ffmpeg failed'); };
run(['-i', path.join(out, 'video.mp4'), '-i', mixPath, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', final]);
run(['-i', final, '-c:v', 'libx264', '-preset', 'slow', '-b:v', '2400k', '-maxrate', '3000k', '-bufsize', '6000k', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', up]);
console.log('wrote', final, 'and', up);
