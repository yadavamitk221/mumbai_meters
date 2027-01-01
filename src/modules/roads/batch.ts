// Growable per-tile geometry builders. Everything static in the roads module is merged into one mesh per ~300 m tile
// (per material), so a street view costs a few dozen draw calls no matter how many kerbs, poles and signs it shows.
import * as THREE from 'three';

class Grow {
  a: Float32Array;
  n = 0;
  constructor(cap: number) { this.a = new Float32Array(cap); }
  need(k: number) {
    if (this.n + k <= this.a.length) return;
    const b = new Float32Array(Math.max(this.a.length * 2, this.n + k));
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }
}

class GrowU32 {
  a: Uint32Array;
  n = 0;
  constructor(cap: number) { this.a = new Uint32Array(cap); }
  need(k: number) {
    if (this.n + k <= this.a.length) return;
    const b = new Uint32Array(Math.max(this.a.length * 2, this.n + k));
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }
}

export interface Tile {
  key: number; cx: number; cz: number;
  /** interleaved: x y z  nx ny nz  u v  layer aux0 aux1 */
  v: Grow;
  i: GrowU32;
  count: number;
  minY: number; maxY: number;
}

export const SURF_STRIDE = 11;

/** Opaque surface / prop geometry: position, normal, uv, and `la` = (surface type, aux0, aux1). */
export class SurfBatch {
  readonly tiles = new Map<number, Tile>();
  private cur!: Tile;
  constructor(readonly size: number) {}

  /** Selects the tile that the following vertices go into (by a representative point of the primitive). */
  at(x: number, z: number): this {
    const cx = Math.floor(x / this.size), cz = Math.floor(z / this.size);
    const key = (cx + 512) * 4096 + (cz + 512);
    let t = this.tiles.get(key);
    if (!t) { t = { key, cx, cz, v: new Grow(SURF_STRIDE * 2048), i: new GrowU32(4096), count: 0, minY: Infinity, maxY: -Infinity }; this.tiles.set(key, t); }
    this.cur = t;
    return this;
  }

  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, layer: number, a0 = 0, a1 = 0): number {
    const t = this.cur, g = t.v;
    g.need(SURF_STRIDE);
    const a = g.a; let o = g.n;
    a[o++] = x; a[o++] = y; a[o++] = z; a[o++] = nx; a[o++] = ny; a[o++] = nz; a[o++] = u; a[o++] = w; a[o++] = layer; a[o++] = a0; a[o++] = a1;
    g.n = o;
    if (y < t.minY) t.minY = y;
    if (y > t.maxY) t.maxY = y;
    return t.count++;
  }

  /** Adds a triangle; the winding is fixed up so that it faces the way its vertex normals point. */
  tri(a: number, b: number, c: number): void {
    const t = this.cur, p = t.v.a, S = SURF_STRIDE;
    const ax = p[a * S], ay = p[a * S + 1], az = p[a * S + 2];
    const e1x = p[b * S] - ax, e1y = p[b * S + 1] - ay, e1z = p[b * S + 2] - az;
    const e2x = p[c * S] - ax, e2y = p[c * S + 1] - ay, e2z = p[c * S + 2] - az;
    const gx = e1y * e2z - e1z * e2y, gy = e1z * e2x - e1x * e2z, gz = e1x * e2y - e1y * e2x;
    const nx = p[a * S + 3] + p[b * S + 3] + p[c * S + 3], ny = p[a * S + 4] + p[b * S + 4] + p[c * S + 4], nz = p[a * S + 5] + p[b * S + 5] + p[c * S + 5];
    t.i.need(3);
    const ia = t.i.a;
    if (gx * nx + gy * ny + gz * nz >= 0) { ia[t.i.n++] = a; ia[t.i.n++] = b; ia[t.i.n++] = c; }
    else { ia[t.i.n++] = a; ia[t.i.n++] = c; ia[t.i.n++] = b; }
  }

  quad(a: number, b: number, c: number, d: number): void { this.tri(a, b, c); this.tri(a, c, d); }

  /** Flat quad from four corners (in ring order) sharing one normal. uv per corner. */
  face(layer: number, nx: number, ny: number, nz: number,
    x0: number, y0: number, z0: number, u0: number, v0: number,
    x1: number, y1: number, z1: number, u1: number, v1: number,
    x2: number, y2: number, z2: number, u2: number, v2: number,
    x3: number, y3: number, z3: number, u3: number, v3: number, a0 = 0, a1 = 0): void {
    const a = this.v(x0, y0, z0, nx, ny, nz, u0, v0, layer, a0, a1);
    const b = this.v(x1, y1, z1, nx, ny, nz, u1, v1, layer, a0, a1);
    const c = this.v(x2, y2, z2, nx, ny, nz, u2, v2, layer, a0, a1);
    const d = this.v(x3, y3, z3, nx, ny, nz, u3, v3, layer, a0, a1);
    this.quad(a, b, c, d);
  }

  /** Horizontal, upward-facing quad with world-space uv (u = x, v = z). */
  top(layer: number, y: number, x0: number, z0: number, x1: number, z1: number, x2: number, z2: number, x3: number, z3: number, a0 = 0, a1 = 0): void {
    this.face(layer, 0, 1, 0, x0, y, z0, x0, z0, x1, y, z1, x1, z1, x2, y, z2, x2, z2, x3, y, z3, x3, z3, a0, a1);
  }

  /** Vertical wall between two ground points from y0 up to y1, facing (nx, nz). u runs along (u0..u1), v = height. */
  wall(layer: number, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, nx: number, nz: number, u0: number, u1: number, v0: number, v1: number): void {
    this.face(layer, nx, 0, nz, ax, y0, az, u0, v0, bx, y0, bz, u1, v0, bx, y1, bz, u1, v1, ax, y1, az, u0, v1);
  }

  /** Appends a template geometry (position / normal / uv, indexed) rotated by `heading` and moved to (x, y, z). */
  add(tpl: Template, x: number, y: number, z: number, heading: number, sx = 1, sy = 1, sz = 1): void {
    const c = Math.cos(heading), s = Math.sin(heading);
    const t = this.cur, base = t.count, n = tpl.count;
    t.v.need(n * SURF_STRIDE);
    const a = t.v.a; let o = t.v.n;
    const P = tpl.pos, N = tpl.nor, U = tpl.uv, L = tpl.layer;
    for (let k = 0; k < n; k++) {
      const px = P[k * 3] * sx, py = P[k * 3 + 1] * sy, pz = P[k * 3 + 2] * sz;
      const nx = N[k * 3], ny = N[k * 3 + 1], nz = N[k * 3 + 2];
      const wy = y + py;
      a[o++] = x + px * c + pz * s; a[o++] = wy; a[o++] = z - px * s + pz * c;
      a[o++] = nx * c + nz * s; a[o++] = ny; a[o++] = -nx * s + nz * c;
      a[o++] = U[k * 2]; a[o++] = U[k * 2 + 1]; a[o++] = L[k]; a[o++] = 0; a[o++] = 0;
      if (wy < t.minY) t.minY = wy;
      if (wy > t.maxY) t.maxY = wy;
    }
    t.v.n = o; t.count += n;
    const I = tpl.index;
    t.i.need(I.length);
    const ia = t.i.a; let io = t.i.n;
    for (let k = 0; k < I.length; k++) ia[io++] = base + I[k];
    t.i.n = io;
  }

  get triangles(): number { let n = 0; for (const t of this.tiles.values()) n += t.i.n / 3; return n; }

  build(material: THREE.Material, opts: { cast?: boolean; receive?: boolean; name?: string } = {}): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const t of this.tiles.values()) {
      if (!t.count) continue;
      const g = new THREE.BufferGeometry();
      const ib = new THREE.InterleavedBuffer(t.v.a.slice(0, t.v.n), SURF_STRIDE);
      g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
      g.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3));
      g.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 6));
      g.setAttribute('la', new THREE.InterleavedBufferAttribute(ib, 3, 8));
      g.setIndex(new THREE.BufferAttribute(t.count > 65535 ? t.i.a.slice(0, t.i.n) : new Uint16Array(t.i.a.subarray(0, t.i.n)), 1));
      const S = this.size, x0 = t.cx * S, z0 = t.cz * S;
      // primitives are binned by a representative point, so allow them to stick out of the tile a little
      g.boundingBox = new THREE.Box3(new THREE.Vector3(x0 - 40, t.minY - 0.5, z0 - 40), new THREE.Vector3(x0 + S + 40, t.maxY + 0.5, z0 + S + 40));
      g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, material);
      m.name = `${opts.name || 'roads'}:${t.cx},${t.cz}`;
      m.castShadow = !!opts.cast; m.receiveShadow = opts.receive !== false;
      m.matrixAutoUpdate = false;
      m.userData.cx = x0 + S / 2; m.userData.cz = z0 + S / 2;
      out.push(m);
    }
    return out;
  }
}

export interface Template { pos: Float32Array; nor: Float32Array; uv: Float32Array; layer: Float32Array; index: Uint32Array; count: number }

/** Turns a list of positioned three.js geometries into one template. `uvRect` maps each part's 0..1 uv into an atlas rectangle. */
export function makeTemplate(parts: { geo: THREE.BufferGeometry; layer: number; rect: [number, number, number, number]; matrix?: THREE.Matrix4 }[]): Template {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.geo.attributes.position.count; ni += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), layer = new Float32Array(nv), index = new Uint32Array(ni);
  let vo = 0, io = 0;
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const p of parts) {
    const g = p.geo, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    if (p.matrix) nm.getNormalMatrix(p.matrix);
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k);
      if (p.matrix) v.applyMatrix4(p.matrix);
      pos[(vo + k) * 3] = v.x; pos[(vo + k) * 3 + 1] = v.y; pos[(vo + k) * 3 + 2] = v.z;
      v.fromBufferAttribute(N, k);
      if (p.matrix) v.applyMatrix3(nm).normalize();
      nor[(vo + k) * 3] = v.x; nor[(vo + k) * 3 + 1] = v.y; nor[(vo + k) * 3 + 2] = v.z;
      const [u0, v0, u1, v1] = p.rect;
      uv[(vo + k) * 2] = u0 + (U ? U.getX(k) : 0.5) * (u1 - u0);
      uv[(vo + k) * 2 + 1] = v0 + (U ? U.getY(k) : 0.5) * (v1 - v0);
      layer[vo + k] = p.layer;
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) index[io++] = vo + g.index.getX(k);
    else for (let k = 0; k < P.count; k++) index[io++] = vo + k;
    vo += P.count;
    g.dispose();
  }
  return { pos, nor, uv, layer, index, count: nv };
}

export const DECAL_STRIDE = 10;

/** Alpha-blended decals lying on the road: position, uv (decal atlas), rgba tint, wear amount. */
export class DecalBatch {
  readonly tiles = new Map<number, Tile>();
  private cur!: Tile;
  constructor(readonly size: number, readonly y: number) {}

  at(x: number, z: number): this {
    const cx = Math.floor(x / this.size), cz = Math.floor(z / this.size);
    const key = (cx + 512) * 4096 + (cz + 512);
    let t = this.tiles.get(key);
    if (!t) { t = { key, cx, cz, v: new Grow(DECAL_STRIDE * 2048), i: new GrowU32(4096), count: 0, minY: this.y, maxY: this.y }; this.tiles.set(key, t); }
    this.cur = t;
    return this;
  }

  v(x: number, z: number, u: number, w: number, r: number, g: number, b: number, a: number, wear: number, y = this.y): number {
    const t = this.cur, gr = t.v;
    gr.need(DECAL_STRIDE);
    const arr = gr.a; let o = gr.n;
    arr[o++] = x; arr[o++] = y; arr[o++] = z; arr[o++] = u; arr[o++] = w; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a; arr[o++] = wear;
    gr.n = o;
    if (y > t.maxY) t.maxY = y;
    return t.count++;
  }

  tri(a: number, b: number, c: number): void {
    const t = this.cur, p = t.v.a, S = DECAL_STRIDE;
    const ax = p[a * S], az = p[a * S + 2];
    // upward-facing: (b - a) x (c - a) must have +y
    const gy = (p[b * S + 2] - az) * (p[c * S] - ax) - (p[b * S] - ax) * (p[c * S + 2] - az);
    t.i.need(3);
    const ia = t.i.a;
    if (gy >= 0) { ia[t.i.n++] = a; ia[t.i.n++] = b; ia[t.i.n++] = c; }
    else { ia[t.i.n++] = a; ia[t.i.n++] = c; ia[t.i.n++] = b; }
  }

  quad(a: number, b: number, c: number, d: number): void { this.tri(a, b, c); this.tri(a, c, d); }

  /**
   * Oriented rectangle centred on (x, z): `len` metres along the direction (dx, dz), `wid` metres across.
   * rect = atlas [u0, v0, u1, v1]; the image is laid as a driver travelling along (dx, dz) sees it: top far, left on the left.
   */
  stamp(x: number, z: number, dx: number, dz: number, len: number, wid: number, rect: readonly number[], r: number, g: number, b: number, a: number, wear = 0): void {
    const hx = dx * len / 2, hz = dz * len / 2;
    const lx = dz * wid / 2, lz = -dx * wid / 2; // left
    this.at(x, z);
    const p0 = this.v(x - hx + lx, z - hz + lz, rect[0], rect[3], r, g, b, a, wear);
    const p1 = this.v(x - hx - lx, z - hz - lz, rect[2], rect[3], r, g, b, a, wear);
    const p2 = this.v(x + hx - lx, z + hz - lz, rect[2], rect[1], r, g, b, a, wear);
    const p3 = this.v(x + hx + lx, z + hz + lz, rect[0], rect[1], r, g, b, a, wear);
    this.quad(p0, p1, p2, p3);
  }

  get triangles(): number { let n = 0; for (const t of this.tiles.values()) n += t.i.n / 3; return n; }

  build(material: THREE.Material, name = 'decals'): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const t of this.tiles.values()) {
      if (!t.count) continue;
      const g = new THREE.BufferGeometry();
      const ib = new THREE.InterleavedBuffer(t.v.a.slice(0, t.v.n), DECAL_STRIDE);
      g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
      g.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 3));
      g.setAttribute('color', new THREE.InterleavedBufferAttribute(ib, 4, 5));
      g.setAttribute('wear', new THREE.InterleavedBufferAttribute(ib, 1, 9));
      const nor = new Float32Array(t.count * 3);
      for (let k = 1; k < nor.length; k += 3) nor[k] = 1;
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setIndex(new THREE.BufferAttribute(t.count > 65535 ? t.i.a.slice(0, t.i.n) : new Uint16Array(t.i.a.subarray(0, t.i.n)), 1));
      const S = this.size, x0 = t.cx * S, z0 = t.cz * S;
      g.boundingBox = new THREE.Box3(new THREE.Vector3(x0 - 30, this.y - 0.2, z0 - 30), new THREE.Vector3(x0 + S + 30, t.maxY + 0.2, z0 + S + 30));
      g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, material);
      m.name = `${name}:${t.cx},${t.cz}`;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.userData.cx = x0 + S / 2; m.userData.cz = z0 + S / 2;
      out.push(m);
    }
    return out;
  }
}
