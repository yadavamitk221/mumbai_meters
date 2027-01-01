// Takes a screenshot of the running game in headless Chrome and prints console errors + render stats.
// Needs the dev server:  npm run dev   (http://127.0.0.1:5173)
//
//   node tools/shot.mjs --q "only=debug,roads&view=marine&time=18" --out shots/roads-marine.png
//   options: --wait <ms after ready, default 2500>  --size 1280x720  --keys "KeyW:3000,KeyA:500" (hold keys, ms)
//            --advance <seconds> fast-forwards the simulation at a fixed 60 Hz step (headless Chrome runs in slow motion,
//              so use this, not --wait, to let traffic move)   --hold "KeyW,KeyD" keys held down during --advance
//            --eval "<js run in page before the shot; its result is printed>"  --base http://127.0.0.1:5173
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const base = args.base || 'http://127.0.0.1:5173';
const q = args.q || '';
const out = args.out || 'shots/shot.png';
const [w, h] = (args.size || '1280x720').split('x').map(Number);
const wait = parseInt(args.wait || '2500', 10);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  // hardware GL by default (real frame rates); SHOT_SW=1 falls back to software rendering
  args: ['--no-sandbox', ...(process.env.SHOT_SW ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl', '--enable-gpu']), '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${w},${h}`, '--autoplay-policy=no-user-gesture-required'],
});
let code = 0;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  // files being edited make Vite hot-reload the page mid-shot: stub out the HMR socket so the page stays put
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  const errors = [];
  page.on('console', (m) => { const t = m.type(); if (t === 'error' || t === 'warn' || /^\[module/.test(m.text())) errors.push(`[${t}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => errors.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`[http ${r.status()}] ${r.url()}`); });
  await page.goto(`${base}/?${q}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.ready', { timeout: 120000 });
  const held = [];
  if (args.hold) for (const key of args.hold.split(',')) { held.push(key); await page.evaluate((k) => window.__game.ctx.input.setKey(k, true), key); }
  if (args.advance) await page.evaluate((s) => window.__game.advance(s), parseFloat(args.advance));
  for (const key of held) await page.evaluate((k) => window.__game.ctx.input.setKey(k, false), key);
  if (args.keys) {
    for (const part of args.keys.split(',')) {
      const [key, ms] = part.split(':');
      await page.evaluate((k) => window.__game.ctx.input.setKey(k, true), key);
      await new Promise((r) => setTimeout(r, parseInt(ms || '500', 10)));
      await page.evaluate((k) => window.__game.ctx.input.setKey(k, false), key);
    }
  }
  await new Promise((r) => setTimeout(r, wait));
  if (args.eval) console.log('eval:', JSON.stringify(await page.evaluate(args.eval)));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  const stats = await page.evaluate(() => ({ ...window.__game.stats(), failed: window.__game.failed, player: window.__game.ctx.player.position.toArray().map((v) => +v.toFixed(1)) }));
  console.log('saved', out);
  console.log('stats', JSON.stringify(stats), process.env.SHOT_SW ? '(software-rendered: judge draw calls and triangles, not fps)' : '(hardware GL, integrated GPU)');
  if (errors.length) {
    const count = new Map();
    for (const e of errors) count.set(e, (count.get(e) || 0) + 1);
    console.log('console:');
    for (const [e, n] of [...count].slice(0, 40)) console.log('  ' + (n > 1 ? `(x${n}) ` : '') + e);
  }
  if (stats.failed.length) code = 2;
} catch (e) {
  console.error('shot failed:', e.message);
  code = 1;
} finally {
  await browser.close();
}
process.exit(code);
