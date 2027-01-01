// Chrome trace of the running game, aggregated: which trace events use the time, per process / thread.
//   node tools/gputrace.mjs --q "q=high" [--hold KeyW --advance 6] [--secs 2] [--pre "<js>"] [--top 25]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const base = args.base || 'http://127.0.0.1:5173';
const secs = parseFloat(args.secs || '2');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, protocolTimeout: 600000, args: ['--no-sandbox', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1280,720', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`${base}/?${args.q || ''}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.ready', { timeout: 120000 });
  if (args.hold) for (const key of args.hold.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, true), key);
  if (args.advance) await page.evaluate((s) => window.__game.advance(s), parseFloat(args.advance));
  if (args.hold) for (const key of args.hold.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, false), key);
  if (args.pre) await page.evaluate(args.pre);
  await new Promise((r) => setTimeout(r, 2500));
  const file = args.file || 'trace.json';
  await page.evaluate(() => { window.__n = 0; const f = () => { window.__n++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await page.tracing.start({ path: file, categories: args.full ? ['gpu', 'viz', 'cc', 'toplevel', 'disabled-by-default-gpu.service', 'disabled-by-default-gpu.debug', 'disabled-by-default-gpu.decoder', 'disabled-by-default-skia.gpu', 'blink', 'angle'] : ['gpu', 'viz'] });
  const n0 = await page.evaluate(() => window.__n);
  await new Promise((r) => setTimeout(r, secs * 1000));
  const frames = (await page.evaluate(() => window.__n)) - n0;
  await page.tracing.stop();
  const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ev = tr.traceEvents || tr;
  const pname = new Map(), tname = new Map();
  for (const e of ev) { if (e.ph === 'M' && e.name === 'process_name') pname.set(e.pid, e.args.name); if (e.ph === 'M' && e.name === 'thread_name') tname.set(e.pid + ':' + e.tid, e.args.name); }
  // self time per (process, thread, event name) from complete events, using a per-thread stack
  const byThread = new Map();
  for (const e of ev) { if (e.ph !== 'X' || !e.dur) continue; const k = e.pid + ':' + e.tid; if (!byThread.has(k)) byThread.set(k, []); byThread.get(k).push(e); }
  const self = new Map(), total = new Map(), thr = new Map();
  for (const [k, list] of byThread) {
    list.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const stack = [];
    const label = `${pname.get(+k.split(':')[0]) || '?'} / ${tname.get(k) || '?'}`;
    for (const e of list) {
      while (stack.length && stack[stack.length - 1].ts + stack[stack.length - 1].dur <= e.ts) stack.pop();
      const key = label + ' :: ' + e.name;
      total.set(key, (total.get(key) || 0) + e.dur);
      self.set(key, (self.get(key) || 0) + e.dur);
      if (stack.length) { const p = stack[stack.length - 1]; const pk = label + ' :: ' + p.name; self.set(pk, self.get(pk) - e.dur); }
      else thr.set(label, (thr.get(label) || 0) + e.dur);
      stack.push(e);
    }
  }
  const inc = (n) => { let v = 0; for (const [k, t] of total) if (k.endsWith(':: ' + n)) v += t; return (v / 1000 / frames).toFixed(2); };
  console.log(`SUMMARY ${args.label || ''}: fps ${(frames / secs).toFixed(1)} | webgl commands ${inc('CommandBufferService:PutChanged')} ms | swap (GPU wait) ${inc('SkiaOutputSurfaceImplOnGpu::SwapBuffers')} ms | draw+swap ${inc('DisplayScheduler::DrawAndSwap')} ms`);
  if (!args.full) { await browser.close(); process.exit(0); }
  const top = parseInt(args.top || '25', 10);
  console.log(`frames ${frames} in ${secs}s`);
  console.log('--- busy ms per frame by thread'); for (const [k, v] of [...thr].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log((v / 1000 / frames).toFixed(2).padStart(8), k);
  console.log('--- self ms per frame'); for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log((v / 1000 / frames).toFixed(3).padStart(8), k);
  console.log('--- inclusive ms per frame'); for (const [k, v] of [...total].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log((v / 1000 / frames).toFixed(3).padStart(8), k);
} finally { }
await browser.close();
