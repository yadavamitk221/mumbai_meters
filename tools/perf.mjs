// Frame-time profiler for the running game (needs the dev server, like shot.mjs). Real GPU, headless Chrome.
//
//   node tools/perf.mjs --q "q=high" [--hold KeyW --advance 6] [--secs 5] [--size 1280x720] [--modules 1] [--drive KeyW]
//                       [--eval "<js>"] [--out shots/perf-x.png] [--label name]
//   UNCAP=1 lifts the 60 Hz vsync cap (shows head-room above 60 fps).
//
// Prints one JSON line: module init times, requestAnimationFrame interval mean / p95 / worst over --secs seconds,
// CPU ms per frame, draw calls, triangles, memory counters, and (with --modules 1) CPU ms per module update + render.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const base = args.base || 'http://127.0.0.1:5173';
const [w, h] = (args.size || '1280x720').split('x').map(Number);
const secs = parseFloat(args.secs || '5');

const flags = ['--no-sandbox', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${w},${h}`, '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'];
if (process.env.UNCAP) flags.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
// other agents' headless browsers distort the numbers: wait for a quiet machine, and report if one started meanwhile
import { execSync } from 'node:child_process';
const others = () => { try { return parseInt(execSync("pgrep -fc 'type=gpu-proces[s].*headles[s]' || true").toString().trim(), 10) || 0; } catch { return 0; } };
for (let i = 0; i < 240 && others() > 0; i++) await new Promise((r) => setTimeout(r, 500));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: flags, protocolTimeout: 900000 });
let code = 0;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(() => {
    window.WebSocket = class { constructor() {} addEventListener() {} removeEventListener() {} send() {} close() {} };
    // longest uninterrupted main-thread blocks while loading
    window.__long = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch {}
  });
  const errors = [], init = {};
  page.on('console', (m) => {
    const t = m.type(), s = m.text();
    const mm = /^\[module (\w+)\] ready in (\d+) ms/.exec(s);
    if (mm) init[mm[1]] = +mm[2];
    else if (/^\[boot\]/.test(s)) init._boot = s;
    else if (t === 'error' || t === 'warn') errors.push(`[${t}] ${s}`);
  });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  const tNav = Date.now();
  await page.goto(`${base}/?${args.q || ''}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.ready', { timeout: 120000 });
  const loadMs = Date.now() - tNav;
  const longLoad = await page.evaluate(() => window.__long.slice().sort((a, b) => b - a).slice(0, 6));
  if (args.hold) for (const key of args.hold.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, true), key);
  if (args.advance) await page.evaluate((s) => window.__game.advance(s), parseFloat(args.advance));
  if (args.hold) for (const key of args.hold.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, false), key);
  if (args.drive) for (const key of args.drive.split(',')) await page.evaluate((k) => window.__game.ctx.input.setKey(k, true), key);
  await new Promise((r) => setTimeout(r, parseInt(args.wait || '2500', 10)));
  const measure = () => page.evaluate(async (secs, perModule) => {
    const g = window.__game;
    const mods = {};
    if (perModule) {
      for (const m of g.modules) {
        if (!m.update) continue;
        const orig = m.update.bind(m);
        mods[m.name] = 0;
        m.update = (dt, ctx) => { const t = performance.now(); orig(dt, ctx); mods[m.name] += performance.now() - t; };
      }
    }
    const heap0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
    const mem0 = { ...g.ctx.renderer.info.memory };
    const iv = [];
    let cpu = 0, n = 0;
    await new Promise((done) => {
      let last = 0; const t0 = performance.now();
      const f = (t) => {
        if (last) iv.push(t - last);
        last = t; cpu += g.stats().frameMs; n++;
        if (performance.now() - t0 < secs * 1000) requestAnimationFrame(f); else done(null);
      };
      requestAnimationFrame(f);
    });
    // best 1-second window: what the machine does when nothing else is competing for it
    let best = 1e9;
    for (let i = 0; i + 30 <= iv.length; i += 10) { let a = 0, k = 0, t = 0; for (let j = i; j < iv.length && t < 1000; j++) { t += iv[j]; a += iv[j]; k++; } if (t >= 1000) best = Math.min(best, a / k); }
    iv.sort((a, b) => a - b);
    const mean = iv.reduce((a, b) => a + b, 0) / iv.length;
    const s = g.stats();
    const out = {
      fps: +(1000 / mean).toFixed(1), bestFps: +(1000 / best).toFixed(1), mean: +mean.toFixed(2), p95: +iv[Math.floor(iv.length * 0.95)].toFixed(1), worst: +iv[iv.length - 1].toFixed(1),
      cpuMs: +(cpu / n).toFixed(2), calls: s.calls, tris: s.triangles, geos: s.geometries, texs: s.textures,
      dGeos: g.ctx.renderer.info.memory.geometries - mem0.geometries, dTexs: g.ctx.renderer.info.memory.textures - mem0.textures,
      heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : 0,
      dHeapMB: performance.memory ? +((performance.memory.usedJSHeapSize - heap0) / 1048576).toFixed(2) : 0,
      pr: g.ctx.renderer.getPixelRatio(), failed: g.failed,
    };
    if (perModule) { out.modules = {}; for (const k in mods) out.modules[k] = +(mods[k] / iv.length).toFixed(3); }
    return out;
  }, secs, !!args.modules);
  // CPU time used by the browser's GPU process (command decoding, ANGLE, the GL driver) and by the page's renderer process
  const udd = (browser.process().spawnargs.find((a) => a.startsWith('--user-data-dir=')) || '').slice(16);
  const procCpu = (type) => {
    let total = 0;
    for (const pid of fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
      try {
        const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
        if (!cmd.includes(udd) || !cmd.includes(`--type=${type}`)) continue;
        const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); const f = st.slice(st.lastIndexOf(')') + 2).split(' ');
        total += (parseInt(f[11], 10) + parseInt(f[12], 10)) * 10;
      } catch {}
    }
    return total;
  };
  // Intel GPU load from sysfs: the GPU scales its clock with demand, so frame rate alone hides how much head-room is
  // left. busy = time out of RC6 sleep, freq = mean actual clock; load = busy x freq / max freq (1 = flat out).
  const GT = '/sys/class/drm/card1/gt/gt0/';
  const rd = (f) => { try { return parseFloat(fs.readFileSync(GT + f, 'utf8')); } catch { return NaN; } };
  const gpuMax = rd('rps_RP0_freq_mhz');
  const gpuProbe = () => {
    const t0 = Date.now(), rc0 = rd('rc6_residency_ms'); let sum = 0, n = 0;
    const iv = setInterval(() => { const f = rd('rps_act_freq_mhz'); if (f > 0) { sum += f; n++; } }, 40);
    return () => { clearInterval(iv); const dt = Date.now() - t0; const busy = 1 - (rd('rc6_residency_ms') - rc0) / dt; const freq = n ? sum / n : 0; return { busy: +busy.toFixed(2), mhz: Math.round(freq), load: +((busy * freq) / gpuMax).toFixed(2), thr: rd('throttle_reason_status') }; };
  };
  let res, gpuCpu = 0, rendCpu = 0, gpu = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    for (let i = 0; i < 240 && others() > 1; i++) await new Promise((r) => setTimeout(r, 500));
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    const g0 = procCpu('gpu-process'), r0 = procCpu('renderer'), w0 = Date.now();
    const probe = gpuProbe();
    res = await measure();
    gpu = probe();
    const frames = ((Date.now() - w0) / res.mean) || 1;
    gpuCpu = +((procCpu('gpu-process') - g0) / frames).toFixed(2); rendCpu = +((procCpu('renderer') - r0) / frames).toFixed(2);
    if (others() <= 1) break;
  }
  // --steps file.mjs: default-exports [{ name, on, off }] (js strings run in the page); each is measured for --stepSecs
  if (args.steps) {
    const steps = (await import(path.resolve(args.steps))).default;
    res.steps = {};
    const one = async (secs) => {
      const g0 = procCpu('gpu-process'), r0 = procCpu('renderer'), probe = gpuProbe();
      const m = await page.evaluate((secs) => new Promise((done) => {
        const g = window.__game; let n = 0, t0 = 0, cpu = 0, skip = 10;
        const f = (t) => { if (skip-- > 0) return requestAnimationFrame(f); if (!t0) t0 = t; else { n++; cpu += g.stats().frameMs; } if (t - t0 < secs * 1000) requestAnimationFrame(f); else done({ n, ms: (t - t0) / n, cpu: cpu / n, calls: g.stats().calls, tris: g.stats().triangles }); };
        requestAnimationFrame(f);
      }), secs);
      const n = m.n + 10, gp = probe();
      return `gpu load ${gp.load} (busy ${gp.busy} @ ${gp.mhz} MHz) | ${m.ms.toFixed(1)} ms/frame | main ${m.cpu.toFixed(1)} | gpu-proc cpu ${((procCpu('gpu-process') - g0) / n).toFixed(1)} | renderer cpu ${((procCpu('renderer') - r0) / n).toFixed(1)} | ${m.calls} calls ${Math.round(m.tris / 1000)}k tris`;
    };
    const secs = parseFloat(args.stepSecs || '3');
    for (const st of steps) {
      if (st.on) await page.evaluate(st.on);
      await new Promise((r) => setTimeout(r, 400));
      res.steps[st.name] = await one(secs);
      if (st.off) await page.evaluate(st.off);
    }
  }
  res.contended = others() > 1; res.gpuProcCpuMs = gpuCpu; res.rendererCpuMs = rendCpu; res.gpu = gpu;
  if (args.eval) res.eval = await page.evaluate(args.eval);
  if (args.out) { fs.mkdirSync(path.dirname(args.out), { recursive: true }); await page.screenshot({ path: args.out }); }
  const bootLine = init._boot; delete init._boot;
  const initTotal = Object.values(init).reduce((a, b) => a + b, 0);
  console.log(JSON.stringify({ label: args.label || args.q || '', ...res, init, initTotal, loadMs, longLoad, boot: bootLine }));
  if (errors.length) { const c = new Map(); for (const e of errors) c.set(e, (c.get(e) || 0) + 1); console.log('console:'); for (const [e, n] of [...c].slice(0, 20)) console.log('  ' + (n > 1 ? `(x${n}) ` : '') + e); }
  if (res.failed.length) code = 2;
} catch (e) {
  console.error('perf failed:', e.message);
  code = 1;
} finally {
  await browser.close();
}
process.exit(code);
