// Shared helpers for the nature module: noise, procedural textures, sky/light probe, tile-binned instancing.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';

export type Rng = () => number;
export const rr = (rng: Rng, a: number, b: number) => a + (b - a) * rng();
export const pick = <T>(rng: Rng, arr: T[]): T => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------------------------- noise

/** Tileable 2D value noise on a `period` lattice. */
export function makeValueNoise(period: number, rng: Rng) {
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = g[y0 * period + x0], b = g[y0 * period + x1], c = g[y1 * period + x0], d = g[y1 * period + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** Tileable fbm field, values ~0..1, as a Float32Array of size*size. */
export function fbmField(size: number, baseCells: number, octaves: number, rng: Rng, gain = 0.5): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0, cells = baseCells;
  for (let o = 0; o < octaves; o++) {
    const n = makeValueNoise(cells, rng);
    const k = cells / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * size + x] += n(x * k, y * k) * amp;
    total += amp; amp *= gain; cells *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/**
 * RGBA tileable noise: R = low frequency fbm, G = medium fbm, B = fine grain, A = ridged "desire line" noise.
 * Used by the ground and sea shaders.
 */
export function makeNoiseTexture(size: number, rng: Rng): THREE.DataTexture {
  const r = fbmField(size, 4, 5, rng), g = fbmField(size, 9, 4, rng), b = fbmField(size, 48, 2, rng, 0.6), a = fbmField(size, 5, 3, rng);
  const data = new Uint8Array(size * size * 4);
  const stretch = (v: number) => Math.min(1, Math.max(0, (v - 0.5) * 1.9 + 0.5));
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = stretch(r[i]) * 255;
    data[i * 4 + 1] = stretch(g[i]) * 255;
    data[i * 4 + 2] = stretch(b[i]) * 255;
    data[i * 4 + 3] = Math.min(1, Math.abs(a[i] - 0.5) * 9) * 255; // 0 on the ridge lines
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Tileable water ripple normal map (RGB = normal, A = height). */
export function makeWaterNormals(size: number, rng: Rng): THREE.DataTexture {
  const h = new Float32Array(size * size);
  // directional sines with integer wave numbers (tileable) + a little fbm
  const waves: [number, number, number, number][] = [];
  for (let i = 0; i < 22; i++) {
    const k = 2 + Math.floor(rng() * rng() * 26);
    const ang = rr(rng, -0.9, 0.9) + (rng() < 0.25 ? Math.PI / 2 : 0);
    const kx = Math.round(Math.cos(ang) * k), ky = Math.round(Math.sin(ang) * k);
    waves.push([kx, ky, rng() * 6.283, 1 / Math.pow(Math.hypot(kx, ky) + 1, 1.15)]);
  }
  const fb = fbmField(size, 8, 4, rng);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    const u = (x / size) * 6.283185, w = (y / size) * 6.283185;
    for (const wv of waves) {
      const s = Math.sin(u * wv[0] + w * wv[1] + wv[2]);
      v += (1 - Math.abs(s)) * wv[3]; // sharpened crests
    }
    h[y * size + x] = v * 0.35 + fb[y * size + x] * 0.55;
  }
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < h.length; i++) { mn = Math.min(mn, h[i]); mx = Math.max(mx, h[i]); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * size * 0.045, dy = (at(x, y + 1) - at(x, y - 1)) * size * 0.045;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    data[i] = (-dx / l * 0.5 + 0.5) * 255; data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    data[i + 3] = ((h[y * size + x] - mn) / (mx - mn)) * 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function canvasTexture(c: HTMLCanvasElement, opts: { srgb?: boolean; repeat?: boolean; aniso?: number } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = opts.aniso ?? 4;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  return t;
}

export function makeCanvas(w: number, h: number, readback = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', readback ? { willReadFrequently: true } : undefined)!];
}

// ---------------------------------------------------------------------------------------------- sky / light probe

/**
 * Estimates sun and sky colours for the custom shaders (water, birds, light streaks). It looks at whatever lights and
 * fog the environment module (or the core fallback) put in the scene, and falls back to a simple time-of-day model.
 * All colours are linear.
 */
export class SkyProbe {
  sun = new THREE.Color(1, 0.95, 0.85);
  zenith = new THREE.Color(0.2, 0.4, 0.75);
  horizon = new THREE.Color(0.6, 0.72, 0.85);
  ambient = new THREE.Color(0.5, 0.55, 0.6);
  /** 0 noon .. 1 sun on the horizon (only during the day) */
  sunset = 0;
  private t = 1e9;
  private dir: THREE.DirectionalLight[] = [];
  private amb: (THREE.HemisphereLight | THREE.AmbientLight)[] = [];
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Color();

  update(dt: number, ctx: GameContext) {
    this.t += dt;
    if (this.t > 1.5) {
      this.t = 0; this.dir.length = 0; this.amb.length = 0;
      ctx.scene.traverse((o) => {
        const l = o as any;
        if (l.isDirectionalLight) this.dir.push(l);
        else if (l.isHemisphereLight || l.isAmbientLight) this.amb.push(l);
      });
    }
    const env = ctx.env, night = env.night, rain = env.rain;
    const elev = Math.max(0, env.sunDir.y);
    const day = 1 - night;
    const ss = this.sunset = (1 - smooth(0.03, 0.42, elev)) * day;

    // model
    const z = this.zenith.setRGB(0.16, 0.34, 0.7).lerp(this.tmp.setRGB(0.17, 0.2, 0.4), ss * 0.8);
    const h = this.horizon.setRGB(0.62, 0.74, 0.86).lerp(this.tmp.setRGB(0.95, 0.5, 0.26), ss * 0.85);
    z.multiplyScalar(0.03 + 0.97 * day); h.multiplyScalar(0.035 + 0.965 * day);
    // night: city glow on the haze
    h.add(this.tmp.setRGB(0.03, 0.022, 0.014).multiplyScalar(night));
    z.add(this.tmp.setRGB(0.004, 0.006, 0.012).multiplyScalar(night));
    const grey = this.tmp2.setRGB(0.55, 0.58, 0.6).multiplyScalar(0.05 + 0.95 * day);
    z.lerp(grey, rain * 0.85); h.lerp(grey, rain * 0.8);

    // fog colour is the best hint for what the horizon looks like on screen
    const fog = ctx.scene.fog as THREE.Fog | THREE.FogExp2 | null;
    if (fog && (fog as any).color) h.lerp(this.tmp.copy(fog.color), 0.6);
    const bg = ctx.scene.background as any;
    if (bg && bg.isColor) z.lerp(this.tmp.copy(bg).multiplyScalar(0.8), 0.5);

    // sun: brightest directional light, else model
    let best: THREE.DirectionalLight | null = null, bi = 0;
    for (const l of this.dir) { if (!l.visible) continue; const i = l.intensity * (l.color.r + l.color.g + l.color.b); if (i > bi) { bi = i; best = l; } }
    if (best) this.sun.copy(best.color).multiplyScalar(best.intensity / 3);
    else this.sun.setRGB(1, 0.94, 0.82).lerp(this.tmp.setRGB(1, 0.45, 0.15), ss).multiplyScalar((1 - rain * 0.8) * (day + 0.04));
    // environments that dim but never switch off their sun: the light still fades at night / in heavy rain
    const lum = this.sun.r * 0.3 + this.sun.g * 0.6 + this.sun.b * 0.1;
    const cap = 0.06 + 1.3 * day * (1 - rain * 0.7);
    if (lum > cap) this.sun.multiplyScalar(cap / lum);

    // ambient: sum of hemisphere / ambient lights, else from the sky model
    let ar = 0, ag = 0, ab = 0, n = 0;
    for (const l of this.amb) {
      if (!l.visible) continue;
      const k = l.intensity / Math.PI;
      ar += l.color.r * k; ag += l.color.g * k; ab += l.color.b * k; n++;
    }
    if (n) this.ambient.setRGB(ar, ag, ab);
    else this.ambient.copy(z).lerp(h, 0.5).multiplyScalar(0.9);
  }
}

// ---------------------------------------------------------------------------------------------- tile-binned instancing

/** Where instances end up: one InstancedMesh that shows the tiles whose distance from the camera is in [minDist, maxDist). */
export interface Sink {
  mesh: THREE.InstancedMesh;
  minDist: number;
  maxDist: number;
  /** extra frustum margin in metres (shadow casters need more) */
  margin: number;
  /** per-instance float attribute (optional) */
  extra: THREE.InstancedBufferAttribute | null;
  cursor: number;
  capacity: number;
}

interface Batch { sinks: Sink[]; mats: number[] | Float32Array; cols: number[] | Float32Array | null; extra: number[] | Float32Array | null; n: number }
interface Tile { x: number; z: number; y0: number; y1: number; r: number; batches: Map<number, Batch>; list: Batch[] }

const _m = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _frustum = new THREE.Frustum();
const _pm = new THREE.Matrix4();

/**
 * Static instances grouped in coarse ground tiles. Every few frames the tiles are re-binned into a handful of
 * InstancedMeshes by distance from the camera (levels of detail) and frustum visibility, so the whole forest costs
 * a fixed, small number of draw calls.
 */
export class TileCloud {
  readonly sinks: Sink[] = [];
  private tiles = new Map<number, Tile>();
  private tileList: Tile[] = [];
  private groups: Sink[][] = [];
  private flags: { colors: boolean; extra: boolean }[] = [];
  private counts: number[] = [];
  private lastPos = new THREE.Vector3(1e9, 0, 0);
  private lastDir = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private since = 1e9;
  private frozen = false;

  constructor(private tileSize: number) {}

  /** Declare a group of sinks that share the same instance transforms (e.g. the near and mid mesh of one species). Returns the group id. */
  group(defs: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; minDist: number; maxDist: number; margin?: number; extra?: boolean; colors?: boolean; castShadow?: boolean; receiveShadow?: boolean; customDepthMaterial?: THREE.Material; renderOrder?: number }[]): number {
    const sinks: Sink[] = [];
    for (const d of defs) {
      const mesh = new THREE.InstancedMesh(d.geometry, d.material as THREE.Material, 1);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = !!d.castShadow; mesh.receiveShadow = !!d.receiveShadow;
      if (d.customDepthMaterial) mesh.customDepthMaterial = d.customDepthMaterial;
      if (d.renderOrder !== undefined) mesh.renderOrder = d.renderOrder;
      mesh.userData.colors = !!d.colors; mesh.userData.extra = !!d.extra;
      const s: Sink = { mesh, minDist: d.minDist, maxDist: d.maxDist, margin: d.margin ?? 0, extra: null, cursor: 0, capacity: 0 };
      sinks.push(s); this.sinks.push(s);
    }
    this.groups.push(sinks); this.counts.push(0);
    this.flags.push({ colors: defs.some((d) => d.colors), extra: defs.some((d) => d.extra) });
    return this.groups.length - 1;
  }

  /** Add one instance to a group. `mat` is a column-major 4x4. */
  add(group: number, mat: THREE.Matrix4, color?: THREE.Color | null, extra = 0) {
    const e = mat.elements;
    const tx = Math.floor(e[12] / this.tileSize), tz = Math.floor(e[14] / this.tileSize);
    const key = (tx + 512) * 4096 + (tz + 512);
    let tile = this.tiles.get(key);
    if (!tile) {
      tile = { x: (tx + 0.5) * this.tileSize, z: (tz + 0.5) * this.tileSize, y0: 1e9, y1: -1e9, r: 0, batches: new Map(), list: [] };
      this.tiles.set(key, tile); this.tileList.push(tile);
    }
    let b = tile.batches.get(group);
    if (!b) { b = { sinks: this.groups[group], mats: [], cols: null, extra: null, n: 0 }; tile.batches.set(group, b); tile.list.push(b); }
    const mats = b.mats as number[];
    for (let i = 0; i < 16; i++) mats.push(e[i]);
    if (this.flags[group].colors) { const c = (b.cols ??= []) as number[]; if (color) c.push(color.r, color.g, color.b); else c.push(1, 1, 1); }
    if (this.flags[group].extra) ((b.extra ??= []) as number[]).push(extra);
    b.n++;
    this.counts[group]++;
    const sy = Math.hypot(e[4], e[5], e[6]) , sx = Math.hypot(e[0], e[1], e[2]);
    tile.y0 = Math.min(tile.y0, e[13] - sx); tile.y1 = Math.max(tile.y1, e[13] + sy);
    tile.r = Math.max(tile.r, Math.hypot(e[12] - tile.x, e[14] - tile.z) + sx);
  }

  count(group: number) { return this.counts[group]; }

  /** Freeze the data and allocate the instance buffers. Call once after all add() calls; returns the meshes to add to the scene. */
  build(): THREE.InstancedMesh[] {
    for (const t of this.tileList) for (const b of t.list) {
      b.mats = new Float32Array(b.mats); if (b.cols) b.cols = new Float32Array(b.cols); if (b.extra) b.extra = new Float32Array(b.extra);
    }
    // worst case a sink holds every instance of its group that can fall inside its distance ring
    this.groups.forEach((sinks, gi) => {
      for (const s of sinks) {
        let cap = this.counts[gi];
        if (s.maxDist < 1e5) {
          // upper bound: densest disc of radius maxDist + tile radius -> just count per tile neighbourhoods coarsely
          cap = Math.min(cap, this.maxInRadius(gi, s.maxDist + this.tileSize));
        }
        cap = Math.max(1, cap);
        s.capacity = cap;
        s.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
        s.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (s.mesh.userData.colors) { s.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); s.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); }
        if (s.mesh.userData.extra) {
          s.mesh.geometry = s.mesh.geometry.clone(); // instanced attributes live on the geometry, keep them per sink
          s.extra = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
          s.extra.setUsage(THREE.DynamicDrawUsage);
          s.mesh.geometry.setAttribute('aExtra', s.extra);
        }
        s.mesh.count = 0;
      }
    });
    return this.sinks.map((s) => s.mesh);
  }

  private maxInRadius(group: number, radius: number): number {
    // conservative: for every tile, sum the group's instances in tiles within radius (+ diagonal); take the max
    let best = 0;
    const lim = radius + this.tileSize * 0.75, lim2 = lim * lim * (1 + 1e-9);
    // flat arrays: this runs tiles x tiles for every sink while the game loads
    const list = this.tileList.filter((t) => t.batches.has(group));
    const n0 = list.length, xs = new Float64Array(n0), zs = new Float64Array(n0), ns = new Int32Array(n0);
    for (let i = 0; i < n0; i++) { xs[i] = list[i].x; zs[i] = list[i].z; ns[i] = list[i].batches.get(group)!.n; }
    for (let i = 0; i < n0; i++) {
      const ax = xs[i], az = zs[i];
      let n = 0;
      for (let j = 0; j < n0; j++) {
        const dx = ax - xs[j], dz = az - zs[j];
        if (dx * dx + dz * dz <= lim2) n += ns[j];
      }
      if (n > best) best = n;
    }
    return best;
  }

  /** Re-bin when the camera has moved or turned enough. Cheap enough to call every frame. */
  update(dt: number, camera: THREE.PerspectiveCamera, force = false) {
    if (this.frozen) return;
    this.since += dt;
    camera.getWorldDirection(this.dir);
    const moved = this.lastPos.distanceToSquared(camera.position) > 2.5 * 2.5, turned = this.dir.dot(this.lastDir) < 0.9994; // ~2 degrees
    if (!force && !moved && !turned && this.since < 1) return;
    if (!force && this.since < 0.05) return;
    this.since = 0;
    this.lastPos.copy(camera.position); this.lastDir.copy(this.dir);
    camera.updateMatrixWorld();
    _m.copy(camera.matrixWorld).invert();
    _frustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, _m));

    for (const s of this.sinks) s.cursor = 0;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    for (const t of this.tileList) {
      const dx = t.x - cx, dz = t.z - cz;
      const ym = (t.y0 + t.y1) / 2;
      const flat = Math.max(0, Math.hypot(dx, dz) - t.r * 0.5);
      const d = Math.hypot(flat, Math.max(0, cy - t.y1));
      const rad = Math.hypot(t.r, (t.y1 - t.y0) / 2);
      _sphere.center.set(t.x, ym, t.z);
      let visNear = -1; // lazily computed visibility per margin
      let lastMargin = -1;
      for (const b of t.list) {
        for (const s of b.sinks) {
          if (d < s.minDist || d >= s.maxDist) continue;
          const margin = 10 + 0.05 * d + s.margin;
          if (margin !== lastMargin) { _sphere.radius = rad + margin; visNear = _frustum.intersectsSphere(_sphere) ? 1 : 0; lastMargin = margin; }
          if (!visNear) continue;
          const n = Math.min(b.n, s.capacity - s.cursor);
          if (n <= 0) continue;
          const mats = b.mats as Float32Array;
          (s.mesh.instanceMatrix.array as Float32Array).set(n === b.n ? mats : mats.subarray(0, n * 16), s.cursor * 16);
          if (b.cols && s.mesh.instanceColor) (s.mesh.instanceColor.array as Float32Array).set(n === b.n ? (b.cols as Float32Array) : (b.cols as Float32Array).subarray(0, n * 3), s.cursor * 3);
          if (b.extra && s.extra) (s.extra.array as Float32Array).set(n === b.n ? (b.extra as Float32Array) : (b.extra as Float32Array).subarray(0, n), s.cursor);
          s.cursor += n;
        }
      }
    }
    for (const s of this.sinks) {
      s.mesh.count = s.cursor;
      s.mesh.visible = s.cursor > 0;
      if (!s.cursor) continue;
      const im = s.mesh.instanceMatrix;
      im.clearUpdateRanges(); im.addUpdateRange(0, s.cursor * 16); im.needsUpdate = true;
      if (s.mesh.instanceColor) { const ic = s.mesh.instanceColor; ic.clearUpdateRanges(); ic.addUpdateRange(0, s.cursor * 3); ic.needsUpdate = true; }
      if (s.extra) { s.extra.clearUpdateRanges(); s.extra.addUpdateRange(0, s.cursor); s.extra.needsUpdate = true; }
    }
  }
}
