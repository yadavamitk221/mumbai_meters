import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { City } from './core/city';
import { Collision } from './core/collision';
import { Signals } from './core/signals';
import { Dynamics } from './core/dynamics';
import { Input } from './core/input';
import { CameraRig } from './core/camera';
import { createDebugWorld } from './core/debugWorld';
import { hashString, mulberry32 } from './core/rng';
import type { EventBus, GameContext, GameModule, Quality } from './core/types';
import { LAYERS } from './core/types';
import { MODULE_LOADERS, MODULE_ORDER } from './modules/registry';

/** Named camera positions for ?view=... : [targetX, targetZ, distance, height, bearingDeg, targetHeight] */
const VIEWS: Record<string, [number, number, number, number, number, number]> = {
  aerial: [0, 100, 2300, 1500, 200, 0],
  marine: [-470, -700, 60, 9, 170, 6],
  marinestreet: [-452, -640, 30, 1.8, 175, 3],
  nariman: [-700, 330, 320, 90, 300, 40],
  gateway: [691, 944, 95, 14, 255, 10],
  taj: [545, 931, 150, 30, 110, 14],
  csmt: [894, -1046, 170, 40, 235, 18],
  bmc: [667, -1118, 110, 25, 100, 18],
  fountain: [379, -188, 80, 18, 200, 6],
  churchgate: [-51, -328, 110, 25, 250, 10],
  oval: [115, 113, 330, 110, 270, 10],
  colaba: [420, 1000, 70, 12, 20, 6],
  fort: [620, -150, 90, 16, 240, 8],
  cuffe: [-500, 1250, 260, 80, 320, 30],
  bazaar: [150, -1350, 80, 14, 200, 6],
};

async function boot() {
  const params = new URLSearchParams(location.search);
  const app = document.getElementById('app')!;
  const ui = document.getElementById('ui')!;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(innerWidth, innerHeight) < 820);
  const quality = (['low', 'medium', 'high'].includes(params.get('q') || '') ? params.get('q') : mobile ? 'low' : 'high') as Quality;

  const requested = (params.get('only') || MODULE_ORDER.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  // On medium / high the environment module renders the scene into its own multisampled HDR target and only draws one
  // full-screen triangle to the canvas, so a multisampled canvas would be resolved every frame for nothing.
  const postAA = quality !== 'low' && requested.includes('environment');
  const renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low' && !postAA && params.get('aa') !== '0', powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 6000);
  camera.position.set(0, 300, 400);
  scene.add(camera);
  const listener = new THREE.AudioListener();
  camera.add(listener);
  let audioUnlocked = false;
  const resumeAudio = () => { audioUnlocked = true; if (listener.context.state === 'suspended' && !document.hidden) listener.context.resume().catch(() => {}); };
  addEventListener('pointerdown', resumeAudio);
  addEventListener('keydown', resumeAudio);

  const city = await City.load(`${import.meta.env.BASE_URL}data/city.json`);

  // static collision: buildings, coast, world edge
  const collision = new Collision();
  for (const b of city.buildings) {
    if (b.kind === 'roof') continue;
    if (!b.intrudes) { collision.addPolygon(b.pts, 'building'); continue; }
    // this footprint pokes into a road: only the parts of its walls outside the carriageway are solid
    for (let i = 0; i < b.pts.length; i++) {
      const a = b.pts[i], c = b.pts[(i + 1) % b.pts.length];
      const n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 0.75));
      let start: [number, number] | null = null, prev: [number, number] = a;
      for (let k = 0; k <= n; k++) {
        const p: [number, number] = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
        const free = !city.onRoad(p[0], p[1], 0.1);
        if (free && !start) start = p;
        if (!free && start) { if (start !== prev) collision.addSegment(start[0], start[1], prev[0], prev[1], 'building'); start = null; }
        prev = p;
      }
      if (start && start !== prev) collision.addSegment(start[0], start[1], prev[0], prev[1], 'building');
    }
  }
  for (const chain of city.data.coast) collision.addPolyline(chain, 'coast');
  const hx = city.halfX - 4, hz = city.halfZ - 4;
  collision.addPolygon([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]], 'bounds');

  const listeners = new Map<string, Set<(e: any) => void>>();
  const events: EventBus = {
    on(type, fn) {
      const k = type as string;
      if (!listeners.has(k)) listeners.set(k, new Set());
      listeners.get(k)!.add(fn as any);
      return () => listeners.get(k)!.delete(fn as any);
    },
    emit(type, e) { listeners.get(type as string)?.forEach((fn) => fn(e)); },
  };

  const seed = parseInt(params.get('seed') || '1947', 10);
  const resizeFns: ((w: number, h: number, pr: number) => void)[] = [];
  let renderFn: ((dt: number) => void) | null = null;

  const ctx: GameContext = {
    scene, camera, renderer, listener, city, collision,
    signals: new Signals(city),
    dynamics: new Dynamics(),
    input: new Input(),
    cameraRig: new CameraRig(camera),
    env: {
      managed: false,
      timeOfDay: parseFloat(params.get('time') || '16.5'),
      timeScale: params.get('freeze') === '1' || params.has('time') ? 0 : 0.02,
      sunDir: new THREE.Vector3(-0.55, 0.62, 0.35).normalize(),
      night: 0, rain: parseFloat(params.get('rain') || '0'), wetness: parseFloat(params.get('rain') || '0'),
      windX: 0.8, windZ: 0.6, wind: 0.35,
    },
    player: { position: new THREE.Vector3(), heading: 0, speed: 0, velocity: new THREE.Vector3(), object: null, controlsEnabled: true, roadName: '' },
    events, quality, time: 0, seed,
    rng: (label) => mulberry32(seed ^ hashString(label)),
    loaders: { gltf: new GLTFLoader(), texture: new THREE.TextureLoader() },
    asset: (p) => `${import.meta.env.BASE_URL}assets/${p}`,
    ui, active: new Set(requested), api: {},
    setRender(fn) { renderFn = fn; },
    onResize(fn) { resizeFns.push(fn); fn(innerWidth, innerHeight, renderer.getPixelRatio()); },
    params,
    paused: false,
  };

  // ---- resolution. The pixel ratio is the device's (capped per tier) times a step of RES_STEPS, which the governor in
  // the frame loop lowers when frames run long and raises again when they do not. ?dr=0 switches the governor off.
  const RES_STEPS = [1, 0.85, 0.72, 0.6];
  let resStep = 0;
  const gpuName = (() => {
    try {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    } catch { return ''; }
  })();
  // a software rasteriser (test tooling) is slow whatever the resolution: leave its picture alone
  const governorOn = params.get('dr') !== '0' && !/swiftshader|llvmpipe|software/i.test(gpuName);
  const basePixelRatio = () => Math.min(devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1.25);
  if (governorOn && /intel|mali|adreno|powervr/i.test(gpuName)) {
    // integrated graphics: start at the step that keeps the picture within what such a GPU shades at 60 fps, instead of
    // opening with seconds of stutter on a large or high-density screen (the governor moves it either way afterwards)
    const budget = quality === 'high' ? 1.3e6 : quality === 'medium' ? 1.7e6 : 2.2e6;
    const want = Math.sqrt(budget / Math.max(1, innerWidth * innerHeight * basePixelRatio() ** 2));
    while (resStep < RES_STEPS.length - 1 && RES_STEPS[resStep] > want + 0.07) resStep++;
  }
  const resize = () => {
    const pr = basePixelRatio() * RES_STEPS[resStep];
    renderer.setPixelRatio(pr);
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    resizeFns.forEach((fn) => fn(innerWidth, innerHeight, pr));
  };
  addEventListener('resize', resize);
  resize();

  // player spawn: Marine Drive, northbound, unless ?spawn=x,z,headingDeg
  {
    const sp = (params.get('spawn') || '').split(',').map(Number);
    if (sp.length >= 2 && sp.every(Number.isFinite)) {
      ctx.player.position.set(sp[0], LAYERS.road, sp[1]);
      ctx.player.heading = ((sp[2] || 0) * Math.PI) / 180;
    } else {
      const hit = city.nearestEdge(-600, 150, 400, (e) => e.name === 'Marine Drive' && e.len > 150 && e.pts[e.pts.length - 1][1] < e.pts[0][1]);
      if (hit) {
        const off = city.laneOffset(hit.edge, Math.min(1, city.laneCount(hit.edge) - 1), true);
        ctx.player.position.set(hit.x + hit.dz * off, LAYERS.road, hit.z - hit.dx * off);
        ctx.player.heading = Math.atan2(hit.dx, hit.dz);
      }
    }
  }

  // modules
  const modules: GameModule[] = [];
  const failed: string[] = [];
  const names = requested.slice().sort((a, b) => {
    const ia = MODULE_ORDER.indexOf(a as any), ib = MODULE_ORDER.indexOf(b as any);
    return (ia < 0 ? -1 : ia) - (ib < 0 ? -1 : ib);
  });
  const bootEl = document.getElementById('boot');
  const LOADING: Record<string, string> = { environment: 'Checking the weather', roads: 'Laying the roads', buildings: 'Raising the buildings', landmarks: 'Polishing the Gateway', nature: 'Filling the Arabian Sea', vehicles: 'Starting the traffic', people: 'Waking up the city', game: 'Dropping the meter' };
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (bootEl) {
      bootEl.innerHTML = `<div style="text-align:center"><div style="font-size:30px;font-weight:800;letter-spacing:0.06em">MUMBAI <span style="color:#f6f1e4">METER</span></div><div style="margin-top:14px;font-size:13px;opacity:0.85">${LOADING[name] || 'Loading'}…</div><div style="margin:12px auto 0;width:220px;height:4px;background:#333;border-radius:2px"><div style="width:${Math.round(((i + 0.5) / names.length) * 100)}%;height:100%;background:#f4c20d;border-radius:2px"></div></div></div>`;
      await new Promise((r) => setTimeout(r, 0)); // let the browser paint the progress text before the next heavy init
    }
    try {
      let mod: GameModule;
      if (name === 'debug') mod = createDebugWorld();
      else if (MODULE_LOADERS[name]) mod = (await MODULE_LOADERS[name]()).default();
      else continue;
      const t0 = performance.now();
      await mod.init(ctx);
      if (mod.api) ctx.api[name] = mod.api;
      modules.push(mod);
      console.info(`[module ${name}] ready in ${Math.round(performance.now() - t0)} ms`);
    } catch (err) {
      failed.push(name);
      console.error(`[module ${name}] init failed`, err);
    }
  }

  if (!ctx.env.managed) {
    scene.background = new THREE.Color(0x9fc4e6);
    scene.fog = new THREE.Fog(0xb7cfe3, 600, 4200);
    scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b6558, 1.1));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    sun.position.copy(ctx.env.sunDir).multiplyScalar(600);
    scene.add(sun);
  }

  // camera overrides for screenshots: ?view=name | ?look=x,z,dist,height,bearingDeg,targetHeight | ?cam=x,y,z,tx,ty,tz
  {
    const look = params.get('look')?.split(',').map(Number) ?? (params.get('view') ? VIEWS[params.get('view')!] : undefined);
    const cam = params.get('cam')?.split(',').map(Number);
    if (cam && cam.length === 6) ctx.cameraRig.setFixed(new THREE.Vector3(cam[0], cam[1], cam[2]), new THREE.Vector3(cam[3], cam[4], cam[5]));
    else if (look && look.length >= 2) {
      const [tx, tz, dist = 120, h = 40, bearing = 180, th = 5] = look;
      const b = (bearing * Math.PI) / 180; // bearing the camera sits at, measured from the target: 0 = south of it, 90 = east
      ctx.cameraRig.setFixed(new THREE.Vector3(tx + Math.sin(b) * dist, h, tz + Math.cos(b) * dist), new THREE.Vector3(tx, th, tz));
    }
  }

  // stats
  let frames = 0, fpsT = 0, fps = 0, frameMs = 0;
  const statsEl = params.get('stats') === '1' ? document.createElement('div') : null;
  if (statsEl) {
    statsEl.style.cssText = 'position:fixed;left:8px;top:8px;color:#fff;font:12px/1.4 monospace;background:#0008;padding:4px 8px;border-radius:4px;white-space:pre';
    ui.appendChild(statsEl);
  }
  const debug = {
    ctx, modules, failed, ready: false, paused: false,
    stats: () => ({ fps: Math.round(fps), frameMs: +frameMs.toFixed(2), pixelRatio: +renderer.getPixelRatio().toFixed(3), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, dynamics: ctx.dynamics.all.length }),
  };
  (window as any).__game = debug;

  const updateErrors = new Map<string, number>();
  /** audio runs only while the game is visible and unpaused */
  const syncAudio = () => {
    const ac = listener.context;
    const want = audioUnlocked && !document.hidden && !ctx.paused;
    if (want && ac.state === 'suspended') ac.resume().catch(() => {});
    else if (!want && ac.state === 'running') ac.suspend().catch(() => {});
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) ctx.input.releaseAll(); syncAudio(); });
  const tick = (dt: number) => {
    ctx.input.update();
    if (!ctx.paused) {
      ctx.time += dt;
      ctx.signals.update(dt);
      ctx.dynamics.rebuild();
    }
    for (const m of modules) {
      if (!m.update || (ctx.paused && !m.runsWhilePaused)) continue;
      try { m.update(dt, ctx); } catch (err) {
        // one module failing must not freeze the frame for everyone else
        const n = (updateErrors.get(m.name) || 0) + 1;
        updateErrors.set(m.name, n);
        if (n <= 3) console.error(`[module ${m.name}] update failed`, err);
      }
    }
    if (!ctx.paused) ctx.cameraRig.update(dt, ctx);
    syncAudio();
  };
  /** Test hook: fast-forward the simulation by `seconds` at a fixed 60 Hz step without rendering. */
  (debug as any).advance = (seconds: number) => { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) tick(1 / 60); };

  // Dynamic-resolution governor. `gov.ms` is the smoothed frame interval. Above ~19.5 ms (a steady miss of the 60 Hz
  // beat) for two seconds: drop one resolution step. After a good while at full rate: try one step up; if that does
  // not hold, come back down and wait twice as long before the next try.
  const gov = { ms: 16.7, slow: 0, good: 0, settle: 3, raiseAfter: 8, sinceRaise: 1e9 };
  const govern = (interval: number) => {
    if (interval > 0.25 || document.hidden) { gov.slow = 0; gov.good = 0; gov.settle = Math.max(gov.settle, 1); return; } // hitch, tab switch
    if (gov.settle > 0) { gov.settle -= interval; gov.ms = 16.7; return; } // shaders compiling, render targets reallocating
    gov.ms += (interval * 1000 - gov.ms) * Math.min(1, interval * 4);
    gov.sinceRaise += interval;
    if (gov.ms > 19.5) { gov.slow += interval; gov.good = 0; } else { gov.slow = 0; gov.good = gov.ms < 17.6 ? gov.good + interval : 0; }
    if (gov.slow > 2 && resStep < RES_STEPS.length - 1) {
      resStep++;
      if (gov.sinceRaise < 12) gov.raiseAfter = Math.min(120, gov.raiseAfter * 2); // the last raise did not hold
    } else if (gov.good > gov.raiseAfter && resStep > 0) {
      resStep--;
      gov.sinceRaise = 0;
    } else return;
    gov.slow = 0; gov.good = 0; gov.settle = 0.75;
    resize();
  };
  (debug as any).governor = () => ({ on: governorOn, step: resStep, scale: RES_STEPS[resStep], ms: +gov.ms.toFixed(1), gpu: gpuName });

  let last = performance.now();
  let shownFrames = 0;
  renderer.info.autoReset = false;
  function frame() {
    requestAnimationFrame(frame);
    const now = performance.now();
    if (now - last < 0.5) return; // coarse or repeated timestamps: a zero-length step would divide by zero downstream
    const interval = (now - last) / 1000;
    const dt = Math.min(interval, 0.05);
    last = now;
    if (debug.paused) return;
    if (governorOn && !ctx.paused) govern(interval);
    const t0 = performance.now();
    tick(dt);
    renderer.info.reset();
    // keep the loading screen up until the first frames (shader compilation) are through
    if (shownFrames < 3 && ++shownFrames === 3) document.getElementById('boot')?.classList.add('done');
    if (renderFn) renderFn(dt); else renderer.render(scene, camera);
    frameMs += (performance.now() - t0 - frameMs) * 0.05;
    frames++; fpsT += dt;
    if (fpsT >= 0.5) {
      fps = frames / fpsT; frames = 0; fpsT = 0;
      if (statsEl) { const s = debug.stats(); statsEl.textContent = `${s.fps} fps  ${s.frameMs} ms  x${s.pixelRatio}\n${s.calls} calls  ${(s.triangles / 1000).toFixed(0)}k tris\n${ctx.player.position.x.toFixed(0)}, ${ctx.player.position.z.toFixed(0)}  ${ctx.player.roadName}`; }
    }
  }
  // Compile every material before the first frame. Where the browser has KHR_parallel_shader_compile the driver does
  // this on its own threads and the page stays responsive; the first frame would otherwise block on it for up to a
  // second. Programs are keyed by the kind of target they draw into, so compile against one like the post chain's.
  try {
    const t0 = performance.now();
    const warm = ctx.env.managed && quality !== 'low' && renderFn ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }) : null;
    renderer.setRenderTarget(warm);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    warm?.dispose();
    console.info(`[boot] ${renderer.info.programs?.length ?? 0} shader programs compiled in ${Math.round(performance.now() - t0)} ms`);
  } catch (err) {
    renderer.setRenderTarget(null);
    console.warn('[boot] shader pre-compilation failed; the first frame will compile them', err);
  }

  frame();
  debug.ready = true;
}

boot().catch((err) => {
  console.error('[boot] failed', err);
  const el = document.getElementById('boot');
  if (el) el.textContent = 'Failed to start: ' + (err?.message || err);
});
