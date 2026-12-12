// Renders brand/brand.html canvases to brand/avatar.png and brand/cover.png.
import { chromium } from 'playwright-core';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path'; import fs from 'node:fs';
const here = path.dirname(fileURLToPath(import.meta.url)), dir = path.resolve(here, '../../brand');
const exe = path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe');
const b = await chromium.launch({ executablePath: exe, args: ['--allow-file-access-from-files'] });
const p = await b.newPage(); p.on('pageerror', (e) => console.error(e.message));
await p.goto(pathToFileURL(path.join(dir, 'brand.html')).href); await p.waitForFunction(() => window.DONE);
for (const id of ['avatar', 'cover']) { const d = await p.evaluate((id) => document.getElementById(id).toDataURL('image/png').split(',')[1], id); fs.writeFileSync(path.join(dir, id + '.png'), Buffer.from(d, 'base64')); console.log('wrote', id); }
await b.close();
