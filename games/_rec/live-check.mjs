// Smoke test: open each game in live (non-rec) mode with ?bot=1, run 4 s, report page errors.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const exe = path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe');
const b = await chromium.launch({ executablePath: exe });
for (const g of process.argv.slice(2)) {
  const p = await b.newPage({ viewport: { width: 540, height: 960 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(pathToFileURL(path.resolve(g, 'index.html')).href + '?bot=1&seed=3');
  await p.waitForTimeout(4000);
  await p.mouse.move(270, 600); await p.mouse.down(); await p.mouse.move(400, 700, { steps: 8 }); await p.mouse.up();
  await p.waitForTimeout(1000);
  console.log(g, errs.length ? 'ERRORS: ' + errs.join(' | ') : 'ok');
  await p.close();
}
await b.close();
