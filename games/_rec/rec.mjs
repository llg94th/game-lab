// Deterministic recorder for the channel's prototypes (contract: window.REC, see OPS.md).
//   node rec.mjs <game-dir> scan [--seed 7] [--seconds 90]   -> out/moments.json (+ state every second)
//   node rec.mjs <game-dir> shot --seed 7 --at 12.5 [--name x] -> out/shot-x.png (single frame, for checking)
//   node rec.mjs <game-dir> reel [--config reel.json]          -> out/video.mp4 + out/events.json, then audio + mux -> out/reel-01.mp4
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { renderAudio } from './audio.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const FF = path.join(REPO, 'tools/ffmpeg-9.0.2-essentials_build/bin');
const FFMPEG = path.join(FF, 'ffmpeg.exe');
const PW = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');

const argv = process.argv.slice(2);
const gameDir = path.resolve(argv[0]);
const mode = argv[1] || 'scan';
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const outDir = path.join(gameDir, 'out'); fs.mkdirSync(outDir, { recursive: true });

function findExe() {
  const cands = [
    path.join(PW, 'chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe'),
    path.join(PW, 'chromium-1248/chrome-win64/chrome.exe'),
  ];
  return cands.find((p) => fs.existsSync(p));
}

const browser = await chromium.launch({ executablePath: findExe(), args: ['--disable-gpu-vsync', '--font-render-hinting=none'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.error('[page]', m.text()); });
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
await page.goto(pathToFileURL(path.join(gameDir, 'index.html')).href + '?rec=1');
await page.waitForFunction(() => window.REC);

try {
  if (mode === 'scan') {
    const seed = +opt('seed', 7), secs = +opt('seconds', 90);
    const states = await page.evaluate(({ seed, secs }) => {
      REC.seed(seed); const st = [];
      for (let s = 0; s < secs; s++) { REC.fast(60); st.push(REC.state()); }
      return { states: st, moments: REC.moments() };
    }, { seed, secs });
    fs.writeFileSync(path.join(outDir, `moments-${seed}.json`), JSON.stringify(states, null, 1));
    const top = [...states.moments].sort((a, b) => (b.combo || b.score || 0) - (a.combo || a.score || 0)).slice(0, 8);
    console.log('seed', seed, 'final', JSON.stringify(states.states.at(-1)));
    console.log('top moments', top.map((m) => `${(m.frame / 60).toFixed(1)}s ${m.kind} ${JSON.stringify(m)}`).join('\n'));
  } else if (mode === 'shot') {
    const seed = +opt('seed', 7), at = +opt('at', 5), name = opt('name', `${seed}-${at}`);
    const b64 = await page.evaluate(({ seed, at }) => { REC.seed(seed); REC.fast(Math.max(0, Math.round(at * 60) - 1)); REC.step(1); return REC.canvas.toDataURL('image/png').split(',')[1]; }, { seed, at });
    fs.writeFileSync(path.join(outDir, `shot-${name}.png`), Buffer.from(b64, 'base64'));
    console.log('wrote', path.join(outDir, `shot-${name}.png`));
  } else if (mode === 'reel') {
    const cfgPath = path.join(gameDir, opt('config', 'reel.json'));
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const fps = cfg.fps || 30, name = cfg.name || 'reel-01';
    await page.addScriptTag({ path: path.join(HERE, 'overlay.js') });
    await page.evaluate((cfg) => window.OVERLAY.setup(cfg), cfg);
    const videoPath = path.join(outDir, 'video.mp4');
    const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps), videoPath], { stdio: ['pipe', 'inherit', 'inherit'] });
    const allEvents = []; let outFrame = 0;
    for (let si = 0; si < cfg.segments.length; si++) {
      const seg = cfg.segments[si];
      const seed = seg.seed ?? cfg.seed;
      const simPerFrame = Math.max(1, Math.round((60 / fps) * (seg.speed ?? 1)));
      const nOut = Math.round(((seg.to - seg.from) * 60) / simPerFrame);
      await page.evaluate(({ seed, from }) => { REC.seed(seed); REC.fast(Math.round(from * 60)); REC.events(); }, { seed, from: seg.from });
      for (let i = 0; i < nOut; i++) {
        const t = outFrame / fps;
        const r = await page.evaluate(({ n, t, si, i, nOut }) => {
          REC.step(n);
          const ev = REC.events();
          return { img: window.OVERLAY.frame(t, si, i / nOut), ev };
        }, { n: simPerFrame, t, si, i, nOut });
        for (const e of r.ev) allEvents.push({ t: t + (e.frame % simPerFrame) / 60, sfx: e.sfx, v: e.v, vol: e.vol * (seg.sfxVol ?? 1) });
        if (!ff.stdin.write(Buffer.from(r.img, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
        outFrame++;
      }
      process.stdout.write(`segment ${si + 1}/${cfg.segments.length} done (${(outFrame / fps).toFixed(1)}s)\n`);
    }
    for (const e of cfg.extraSfx || []) allEvents.push(e);
    ff.stdin.end();
    await new Promise((res) => ff.on('close', res));
    const dur = outFrame / fps;
    fs.writeFileSync(path.join(outDir, 'events.json'), JSON.stringify(allEvents));
    const wav = path.join(outDir, 'audio.wav');
    renderAudio({ events: allEvents, duration: dur, music: cfg.music, musicGain: cfg.musicGain ?? 0.3, sfxGain: cfg.sfxGain ?? 0.8, out: wav });
    const final = path.join(gameDir, `${name}.mp4`);
    const r = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-i', videoPath, '-i', wav, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', final], { stdio: 'inherit' });
    console.log(r.status === 0 ? `wrote ${final} (${dur.toFixed(2)}s)` : 'mux failed');
  }
} finally {
  await browser.close();
}
