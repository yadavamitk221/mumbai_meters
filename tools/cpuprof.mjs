// CPU profile of the running game: top functions by self time over --secs seconds.
//   node tools/cpuprof.mjs --q "q=high" [--hold KeyW --advance 6] [--secs 4] [--top 40] [--drive KeyW] [--load 1 = profile the loading instead]
import puppeteer from 'puppeteer-core';
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const base = args.base || 'http://127.0.0.1:5173';
const secs = parseFloat(args.secs || '4');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1280,720', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  const cdp = await page.createCDPSession();
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  if (args.load) await cdp.send('Profiler.start');
  await page.goto(`${base}/?${args.q || ''}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.ready', { timeout: 120000 });
  let frames0 = 0;
  if (!args.load) {
    if (args.hold) for (const key of args.hold.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, true), key);
    if (args.advance) await page.evaluate((s) => window.__game.advance(s), parseFloat(args.advance));
    if (args.hold) for (const key of args.hold.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, false), key);
    if (args.drive) for (const key of args.drive.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, true), key);
    await new Promise((r) => setTimeout(r, parseInt(args.wait || '2500', 10)));
    await page.evaluate(() => { window.__n = 0; const f = () => { window.__n++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
    if (args.alloc) {
      // --alloc 1: sampled allocations per frame instead of CPU time (who creates garbage in the frame loop)
      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      await new Promise((r) => setTimeout(r, secs * 1000));
      const { profile } = await cdp.send('HeapProfiler.stopSampling');
      const frames = await page.evaluate(() => window.__n);
      const agg = new Map();
      const walk = (n, path) => { const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-3).join('/').split('?')[0]}:${n.callFrame.lineNumber}`; if (n.selfSize) agg.set(k, (agg.get(k) || 0) + n.selfSize); for (const c of n.children || []) walk(c); };
      walk(profile.head);
      let total = 0; for (const v of agg.values()) total += v;
      console.log(`--- allocations: ${(total / frames / 1024).toFixed(1)} KB per frame over ${frames} frames`);
      for (const [k, v] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, parseInt(args.top || '40', 10))) console.log((v / frames).toFixed(0).padStart(8) + ' B/frame', k);
      await browser.close(); process.exit(0);
    }
    await cdp.send('Profiler.start');
    await new Promise((r) => setTimeout(r, secs * 1000));
  }
  const { profile } = await cdp.send('Profiler.stop');
  const frames = args.load ? 1 : await page.evaluate(() => window.__n);
  const self = new Map(), byId = new Map();
  for (const n of profile.nodes) byId.set(n.id, n);
  const dts = profile.timeDeltas, samples = profile.samples;
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const incl = new Map();
  for (let i = 0; i < samples.length; i++) {
    const n = byId.get(samples[i]), dt = dts[i] / 1000;
    const key = (x) => `${x.callFrame.functionName || '(anon)'} ${x.callFrame.url.split('/').slice(-3).join('/').split('?')[0]}:${x.callFrame.lineNumber}`;
    self.set(key(n), (self.get(key(n)) || 0) + dt);
    const seen = new Set();
    for (let id = samples[i]; id; id = parent.get(id)) { const k = key(byId.get(id)); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) || 0) + dt); } }
  }
  const top = parseInt(args.top || '40', 10);
  const show = (m, title) => { console.log(`--- ${title} (ms ${args.load ? 'total' : 'per frame'}; ${frames} frames)`); for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log((v / frames).toFixed(args.load ? 0 : 3).padStart(8), k); };
  show(self, 'self'); show(incl, 'inclusive');
} finally { await browser.close(); }
