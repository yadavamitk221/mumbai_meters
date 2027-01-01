// Geometry kit for the landmarks module.
// A Builder accumulates primitives (in the landmark's local frame: +Z = front, Y up, origin on the ground) into ONE
// merged mesh per landmark. Look is carried per vertex ("Paint": colour, roughness, metalness, kind, flood, 4 params) and
// resolved by the single shared shader in material.ts, so every landmark is one draw call.
import * as THREE from 'three';
import type { Vec2 } from '../../core/types';

// ------------------------------------------------------------------------------------------------ paint

/** kinds understood by the shader */
export const K = { STONE: 0, GLASS: 1, GRID: 2, GLOW: 3, CLOCK: 4, SEATS: 5 } as const;

export interface Paint {
  r: number; g: number; b: number;
  rough: number; metal: number;
  kind: number;
  /** heritage flood-lighting strength at night (for GRID: glass tint selector) */
  flood: number;
  w: [number, number, number, number];
}

const _c = new THREE.Color();
function base(hex: number, rough: number, metal: number, kind: number, flood: number, w: [number, number, number, number]): Paint {
  _c.setHex(hex);
  return { r: _c.r, g: _c.g, b: _c.b, rough, metal, kind, flood, w };
}

/** Weathered masonry / plaster / concrete. course = block height in metres (0 = none). jali = lattice cell size (0 = none). */
export function stone(hex: number, o: { weather?: number; course?: number; flood?: number; rough?: number; jali?: number; metal?: number; ribs?: number } = {}): Paint {
  return base(hex, o.rough ?? 0.92, o.metal ?? 0, K.STONE, o.flood ?? 0, [o.weather ?? 0.8, o.course ?? 0, o.jali ?? 0, o.ribs ?? 0]);
}
/** Glass pane. lit = share of panes lit at night; mx / my = glazing-bar spacing in metres (0 = none). */
export function glass(hex = 0x1c2a33, o: { lit?: number; mx?: number; my?: number; rough?: number; flood?: number } = {}): Paint {
  return base(hex, o.rough ?? 0.12, 0.55, K.GLASS, o.flood ?? 0, [0, o.lit ?? 0.45, o.mx ?? 0, o.my ?? 0]);
}
/** Wall with a procedural window grid (uv in metres). cw/ch = cell size, fw/fh = window share of the cell (>= 1 = continuous). tint 0 neutral, 1 blue, 2 bronze, 3 green. pointed = two-centred arch heads. */
export function grid(hex: number, cw: number, ch: number, fw: number, fh: number, tint = 0, rough = 0.85, pointed = false): Paint {
  // flood carries the glass tint (quarters) and, in the fraction, whether the windows have pointed-arch heads
  return base(hex, rough, 0, K.GRID, tint / 4 + 0.01 + (pointed ? 0.1 : 0), [cw, ch, fw, fh]);
}
/** Emissive at night (lamps, signs). always = also glows a little by day. */
export function glow(hex: number, strength = 1, always = 0): Paint {
  return base(hex, 0.6, 0, K.GLOW, 0, [strength, always, 0, 0]);
}
/** Clock dial: uv 0..1 across the face. */
export function clockFace(): Paint { return base(0xe9e2cc, 0.5, 0, K.CLOCK, 0, [0, 0, 0, 0]); }
/** Stadium seating: rows along v (uv in metres), coloured blocks. */
export function seats(hex: number, hex2: number): Paint {
  const p = base(hex, 0.8, 0, K.SEATS, 0, [0, 0, 0, 0]);
  _c.setHex(hex2); p.w = [_c.r, _c.g, _c.b, 0];
  return p;
}
export function metal(hex: number, rough = 0.45, metalness = 0.8): Paint { return base(hex, rough, metalness, K.STONE, 0, [0.15, 0, 0, 0]); }
export function withFlood(p: Paint, flood: number): Paint { return { ...p, w: [...p.w] as [number, number, number, number], flood }; }
export function tint(p: Paint, mul: number): Paint { return { ...p, w: [...p.w] as [number, number, number, number], r: p.r * mul, g: p.g * mul, b: p.b * mul }; }

// ------------------------------------------------------------------------------------------------ openings

export type ArchKind = 'flat' | 'round' | 'pointed' | 'seg' | 'cusped';
export interface Opening {
  /** clear width, metres */
  w: number;
  /** bottom of the opening above the panel base */
  sill: number;
  /** springing line above the panel base (top of the opening when flat) */
  spring: number;
  arch?: ArchKind;
  /** pointed: radius factor (1 = equilateral, 0.7 = blunt Indo-Saracenic). seg: rise / width. */
  k?: number;
  segs?: number;
}

/** Arch outline from the left springing to the right springing, x relative to the opening centre, y above the panel base. */
export function archCurve(o: Opening): Vec2[] {
  const hw = o.w / 2, sp = o.spring, out: Vec2[] = [];
  const kind = o.arch ?? 'flat';
  if (kind === 'flat') return [[-hw, sp], [hw, sp]];
  if (kind === 'round') {
    const n = o.segs ?? 8;
    for (let i = 0; i <= n; i++) { const a = Math.PI - (Math.PI * i) / n; out.push([Math.cos(a) * hw, sp + Math.sin(a) * hw]); }
    return out;
  }
  if (kind === 'seg') {
    const rise = (o.k ?? 0.2) * o.w, n = o.segs ?? 6;
    const R = (hw * hw + rise * rise) / (2 * rise), a0 = Math.asin(hw / R);
    for (let i = 0; i <= n; i++) { const a = -a0 + (2 * a0 * i) / n; out.push([Math.sin(a) * R, sp + rise - R + Math.cos(a) * R]); }
    return out;
  }
  // pointed (two-centred) and cusped variants
  const r = o.w * (o.k ?? 0.85), cx = r - hw, n = Math.max(2, Math.floor((o.segs ?? 8) / 2));
  const aTop = Math.acos(-cx / r);
  const left: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = Math.PI - ((Math.PI - aTop) * i) / n;
    let rr = r;
    if (kind === 'cusped') rr = r * (1 - 0.06 * Math.abs(Math.sin((i / n) * Math.PI * 3)));
    left.push([cx + Math.cos(a) * rr, sp + Math.sin(a) * rr]);
  }
  for (const p of left) out.push(p);
  for (let i = left.length - 2; i >= 0; i--) out.push([-left[i][0], left[i][1]]);
  return out;
}
export function archRise(o: Opening): number {
  const kind = o.arch ?? 'flat';
  if (kind === 'flat') return 0;
  if (kind === 'round') return o.w / 2;
  if (kind === 'seg') return (o.k ?? 0.2) * o.w;
  const r = o.w * (o.k ?? 0.85), cx = r - o.w / 2;
  return Math.sqrt(Math.max(0, r * r - cx * cx));
}

// ------------------------------------------------------------------------------------------------ facade spec

export interface FloorSpec {
  h: number;
  /** opening for each bay of this floor (omit for a blank wall) */
  o?: Opening;
  /** recess depth of the opening */
  depth?: number;
  /** what closes the back of the opening: glass, dark wall, or null for nothing (open arcade) */
  fill?: Paint | null;
  wall?: Paint;
  /** projecting string course at the top of this floor: height and projection */
  band?: number; bandOut?: number; bandPaint?: Paint;
  /** bay width override */
  bay?: number;
  /** sub-openings per bay (paired / triple lights) */
  sub?: number;
  /** projecting sill under each opening */
  sillOut?: number;
  /** projecting balcony slab with a solid balustrade in front of each opening */
  balcony?: number;
  /** hood / label mould over each opening */
  hood?: number;
}
export interface FacadeSpec {
  floors: FloorSpec[];
  wall: Paint;
  trim: Paint;
  glass: Paint | null;
  bay: number;
  /** pilaster between bays: width and projection */
  pier?: number; pierOut?: number; pierPaint?: Paint;
  cornice?: number; corniceOut?: number;
  parapet?: number; parapetPaint?: Paint;
  /** crenellated parapet: merlon width */
  merlon?: number;
  plinth?: number; plinthOut?: number; plinthPaint?: Paint;
  /** default recess depth */
  depth?: number;
}
export function facadeHeight(s: FacadeSpec): number {
  let h = 0;
  for (const f of s.floors) h += f.h;
  return h;
}

// ------------------------------------------------------------------------------------------------ builder

class Buf {
  a: Float32Array; n = 0;
  constructor(cap: number) { this.a = new Float32Array(cap); }
  need(k: number) {
    if (this.n + k <= this.a.length) return;
    let c = this.a.length * 2;
    while (c < this.n + k) c *= 2;
    const b = new Float32Array(c); b.set(this.a.subarray(0, this.n)); this.a = b;
  }
}

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _n3 = new THREE.Matrix3();
const _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _t = new THREE.Vector3(), _e = new THREE.Euler();

export class Builder {
  private pos = new Buf(3 * 4096);
  private nor = new Buf(3 * 4096);
  private uv = new Buf(2 * 4096);
  private col = new Buf(3 * 4096);
  private aux = new Buf(4 * 4096);
  private win = new Buf(4 * 4096);
  private idx: number[] = [];
  private vcount = 0;
  mat = new THREE.Matrix4();
  private stack: THREE.Matrix4[] = [];
  private e = this.mat.elements;
  private ne = _n3.elements.slice();
  private cp: Paint = stone(0xffffff);
  private flip = false;
  rand: () => number;

  constructor(rand: () => number = Math.random) { this.rand = rand; }

  get triangles(): number { return this.idx.length / 3; }
  get vertices(): number { return this.vcount; }

  // ---- transform stack
  push(): this { this.stack.push(this.mat.clone()); return this; }
  pop(): this { this.mat.copy(this.stack.pop()!); return this; }
  move(x: number, y: number, z: number): this { this.mat.multiply(_m.makeTranslation(x, y, z)); return this; }
  turn(ry: number): this { this.mat.multiply(_m.makeRotationY(ry)); return this; }
  tilt(rx: number): this { this.mat.multiply(_m.makeRotationX(rx)); return this; }
  roll(rz: number): this { this.mat.multiply(_m.makeRotationZ(rz)); return this; }
  scale(x: number, y: number, z: number): this { this.mat.multiply(_m.makeScale(x, y, z)); return this; }
  /** run fn with the origin moved to (x, y, z) and turned by ry */
  at(x: number, y: number, z: number, ry: number, fn: () => void): this {
    this.push().move(x, y, z);
    if (ry) this.turn(ry);
    fn();
    return this.pop();
  }
  /**
   * Run fn in the local frame of a wall from a to b (ground points in the current frame) as seen from OUTSIDE:
   * x runs left -> right along the wall starting at 0, y up, z out of the wall. The outside is on the LEFT of a -> b
   * seen from above (matches the winding of city rings walked forward: fn receives the wall length).
   */
  wall(a: Vec2, b: Vec2, y: number, fn: (len: number) => void): this {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1e-6;
    const ux = dx / len, uz = dz / len;
    // X axis = b -> a direction reversed so that it runs left->right seen from outside; outward normal n = (uz, -ux)
    // basis: X = (-ux, 0, -uz), Y = up, Z = n ; origin at b
    _m.set(-ux, 0, uz, b[0], 0, 1, 0, y, -uz, 0, -ux, b[1], 0, 0, 0, 1);
    this.push();
    this.mat.multiply(_m);
    fn(len);
    return this.pop();
  }

  // ---- low level
  private begin(p: Paint) {
    this.cp = p;
    this.e = this.mat.elements;
    _n3.getNormalMatrix(this.mat);
    const s = _n3.elements;
    for (let i = 0; i < 9; i++) this.ne[i] = s[i];
    this.flip = this.mat.determinant() < 0;
  }
  private v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, vv: number): number {
    const e = this.e, n = this.ne, p = this.cp;
    const P = this.pos, N = this.nor, U = this.uv, C = this.col, A = this.aux, W = this.win;
    P.need(3); N.need(3); U.need(2); C.need(3); A.need(4); W.need(4);
    P.a[P.n++] = e[0] * x + e[4] * y + e[8] * z + e[12];
    P.a[P.n++] = e[1] * x + e[5] * y + e[9] * z + e[13];
    P.a[P.n++] = e[2] * x + e[6] * y + e[10] * z + e[14];
    let a = n[0] * nx + n[3] * ny + n[6] * nz, b = n[1] * nx + n[4] * ny + n[7] * nz, c = n[2] * nx + n[5] * ny + n[8] * nz;
    const l = Math.hypot(a, b, c) || 1;
    a /= l; b /= l; c /= l;
    N.a[N.n++] = a; N.a[N.n++] = b; N.a[N.n++] = c;
    U.a[U.n++] = u; U.a[U.n++] = vv;
    C.a[C.n++] = p.r; C.a[C.n++] = p.g; C.a[C.n++] = p.b;
    A.a[A.n++] = p.rough; A.a[A.n++] = p.metal; A.a[A.n++] = p.kind; A.a[A.n++] = p.flood;
    W.a[W.n++] = p.w[0]; W.a[W.n++] = p.w[1]; W.a[W.n++] = p.w[2]; W.a[W.n++] = p.w[3];
    return this.vcount++;
  }
  private t(a: number, b: number, c: number) { if (this.flip) this.idx.push(a, c, b); else this.idx.push(a, b, c); }
  private q4(a: number, b: number, c: number, d: number) { this.t(a, b, c); this.t(a, c, d); }

  /** One quad, corners counter-clockwise seen from the front. uv optional (metres along the first edge / the second edge). */
  quad(p0: number[], p1: number[], p2: number[], p3: number[], p: Paint, uv?: number[]): this {
    this.begin(p);
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const lu = Math.hypot(ax, ay, az), lv = Math.hypot(bx, by, bz);
    const u = uv ?? [0, 0, lu, 0, lu, lv, 0, lv];
    const i0 = this.v(p0[0], p0[1], p0[2], nx, ny, nz, u[0], u[1]);
    const i1 = this.v(p1[0], p1[1], p1[2], nx, ny, nz, u[2], u[3]);
    const i2 = this.v(p2[0], p2[1], p2[2], nx, ny, nz, u[4], u[5]);
    const i3 = this.v(p3[0], p3[1], p3[2], nx, ny, nz, u[6], u[7]);
    this.q4(i0, i1, i2, i3);
    return this;
  }
  tri(p0: number[], p1: number[], p2: number[], p: Paint): this {
    this.begin(p);
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i0 = this.v(p0[0], p0[1], p0[2], nx, ny, nz, 0, 0);
    const i1 = this.v(p1[0], p1[1], p1[2], nx, ny, nz, 1, 0);
    const i2 = this.v(p2[0], p2[1], p2[2], nx, ny, nz, 0.5, 1);
    this.t(i0, i1, i2);
    return this;
  }

  /** Any three.js geometry (position, normal, optional uv / index), optionally pre-transformed by m. */
  geo(g: THREE.BufferGeometry, p: Paint, m?: THREE.Matrix4): this {
    if (m) { this.push(); this.mat.multiply(m); }
    this.begin(p);
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    const first = this.vcount;
    for (let i = 0; i < P.count; i++) this.v(P.getX(i), P.getY(i), P.getZ(i), N ? N.getX(i) : 0, N ? N.getY(i) : 1, N ? N.getZ(i) : 0, U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    const I = g.index;
    if (I) for (let i = 0; i < I.count; i += 3) this.t(first + I.getX(i), first + I.getX(i + 1), first + I.getX(i + 2));
    else for (let i = 0; i < P.count; i += 3) this.t(first + i, first + i + 1, first + i + 2);
    if (m) this.pop();
    return this;
  }

  /** Append everything another builder holds, transformed by the current matrix. Glass panes get fresh random ids. */
  stamp(o: Builder): this {
    this.begin(this.cp);
    const e = this.e, n = this.ne, first = this.vcount;
    const P = this.pos, N = this.nor, U = this.uv, C = this.col, A = this.aux, W = this.win;
    const k = o.vcount;
    P.need(3 * k); N.need(3 * k); U.need(2 * k); C.need(3 * k); A.need(4 * k); W.need(4 * k);
    const op = o.pos.a, on = o.nor.a;
    const jitter = this.rand();
    for (let i = 0; i < k; i++) {
      const x = op[i * 3], y = op[i * 3 + 1], z = op[i * 3 + 2];
      P.a[P.n++] = e[0] * x + e[4] * y + e[8] * z + e[12];
      P.a[P.n++] = e[1] * x + e[5] * y + e[9] * z + e[13];
      P.a[P.n++] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = on[i * 3], ny = on[i * 3 + 1], nz = on[i * 3 + 2];
      let a = n[0] * nx + n[3] * ny + n[6] * nz, b = n[1] * nx + n[4] * ny + n[7] * nz, c = n[2] * nx + n[5] * ny + n[8] * nz;
      const l = Math.hypot(a, b, c) || 1;
      N.a[N.n++] = a / l; N.a[N.n++] = b / l; N.a[N.n++] = c / l;
    }
    U.a.set(o.uv.a.subarray(0, 2 * k), U.n); U.n += 2 * k;
    C.a.set(o.col.a.subarray(0, 3 * k), C.n); C.n += 3 * k;
    A.a.set(o.aux.a.subarray(0, 4 * k), A.n);
    W.a.set(o.win.a.subarray(0, 4 * k), W.n);
    for (let i = 0; i < k; i++) if (A.a[A.n + i * 4 + 2] === K.GLASS) W.a[W.n + i * 4] = (W.a[W.n + i * 4] + jitter) % 1;
    A.n += 4 * k; W.n += 4 * k;
    this.vcount += k;
    const oi = o.idx;
    if (this.flip) for (let i = 0; i < oi.length; i += 3) this.idx.push(first + oi[i], first + oi[i + 2], first + oi[i + 1]);
    else for (let i = 0; i < oi.length; i++) this.idx.push(first + oi[i]);
    return this;
  }

  // ---- primitives (all in the current frame)

  /** Box centred on (x, z) with its base at y. No bottom face. uv in metres. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, p: Paint, bottom = false): this {
    this.begin(p);
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    const f = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, nx: number, ny: number, nz: number, uw: number, uh: number, u0: number, v0: number) => {
      const i0 = this.v(ax, ay, az, nx, ny, nz, u0, v0), i1 = this.v(bx, by, bz, nx, ny, nz, u0 + uw, v0);
      const i2 = this.v(cx, cy, cz, nx, ny, nz, u0 + uw, v0 + uh), i3 = this.v(dx, dy, dz, nx, ny, nz, u0, v0 + uh);
      this.q4(i0, i1, i2, i3);
    };
    f(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, w, h, 0, y0); // front
    f(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, d, h, w, y0); // right
    f(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, w, h, w + d, y0); // back
    f(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, d, h, 2 * w + d, y0); // left
    f(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, w, d, 0, 0); // top
    if (bottom) f(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, w, d, 0, 0);
    return this;
  }

  /** Vertical cylinder / cone frustum, base at y. seg sides. uv in metres (u around, v up). */
  cyl(x: number, y: number, z: number, rBot: number, rTop: number, h: number, p: Paint, seg = 12, cap = true, phase = 0): this {
    this.begin(p);
    const slope = (rBot - rTop) / (h || 1), nl = Math.hypot(1, slope);
    const rm = Math.max(rBot, rTop);
    const ring0: number[] = [], ring1: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = phase + (i / seg) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      ring0.push(this.v(x + s * rBot, y, z + c * rBot, s / nl, slope / nl, c / nl, (i / seg) * 2 * Math.PI * rm, y));
      ring1.push(this.v(x + s * rTop, y + h, z + c * rTop, s / nl, slope / nl, c / nl, (i / seg) * 2 * Math.PI * rm, y + h));
    }
    for (let i = 0; i < seg; i++) {
      if (rTop > 1e-4) this.q4(ring0[i], ring0[i + 1], ring1[i + 1], ring1[i]);
      else this.t(ring0[i], ring0[i + 1], ring1[i]);
    }
    if (cap && rTop > 1e-4) {
      const c0 = this.v(x, y + h, z, 0, 1, 0, 0, 0);
      const r: number[] = [];
      for (let i = 0; i <= seg; i++) { const a = phase + (i / seg) * Math.PI * 2; r.push(this.v(x + Math.sin(a) * rTop, y + h, z + Math.cos(a) * rTop, 0, 1, 0, Math.sin(a) * rTop, Math.cos(a) * rTop)); }
      for (let i = 0; i < seg; i++) this.t(c0, r[i], r[i + 1]);
    }
    return this;
  }

  /** Prism with flat (faceted) sides: n-gon of circumradius rBot/rTop. Good for octagonal turrets and drums. */
  ngon(x: number, y: number, z: number, rBot: number, rTop: number, h: number, p: Paint, n = 8, cap = true, phase?: number): this {
    const ph = phase ?? Math.PI / n;
    const pt = (i: number, r: number, yy: number) => { const a = ph + (i / n) * Math.PI * 2; return [x + Math.sin(a) * r, yy, z + Math.cos(a) * r]; };
    for (let i = 0; i < n; i++) {
      if (rTop > 1e-4) this.quad(pt(i, rBot, y), pt(i + 1, rBot, y), pt(i + 1, rTop, y + h), pt(i, rTop, y + h), p, undefined);
      else this.tri(pt(i, rBot, y), pt(i + 1, rBot, y), [x, y + h, z], p);
    }
    if (cap && rTop > 1e-4) {
      this.begin(p);
      const c0 = this.v(x, y + h, z, 0, 1, 0, 0, 0);
      const r: number[] = [];
      for (let i = 0; i <= n; i++) { const q = pt(i, rTop, y + h); r.push(this.v(q[0], q[1], q[2], 0, 1, 0, q[0], q[2])); }
      for (let i = 0; i < n; i++) this.t(c0, r[i], r[i + 1]);
    }
    return this;
  }

  /**
   * Surface of revolution about the vertical axis through (x, z). profile = [radius, height] pairs from bottom to top.
   * ribs: n lobes of relative amplitude amp (ribbed domes). smooth normals.
   */
  lathe(x: number, y: number, z: number, profile: Vec2[], p: Paint, seg = 20, ribs?: { n: number; amp: number; sharp?: number }, phase = 0): this {
    this.begin(p);
    const rows = profile.length, cols = seg + 1;
    const px: number[] = [], py: number[] = [], pz: number[] = [];
    const ribF = (a: number) => {
      if (!ribs) return 1;
      const c = Math.abs(Math.cos((a * ribs.n) / 2));
      return 1 + ribs.amp * Math.pow(c, ribs.sharp ?? 6);
    };
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = phase + (i / seg) * Math.PI * 2, r = profile[j][0] * ribF(a - phase);
        px.push(Math.sin(a) * r); py.push(profile[j][1]); pz.push(Math.cos(a) * r);
      }
    const id = (j: number, i: number) => j * cols + i;
    const first = this.vcount;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        // normal from finite differences
        const j0 = Math.max(0, j - 1), j1 = Math.min(rows - 1, j + 1);
        const i0 = i === 0 ? seg - 1 : i - 1, i1 = i === seg ? 1 : i + 1;
        const tx = px[id(j1, i)] - px[id(j0, i)], ty = py[id(j1, i)] - py[id(j0, i)], tz = pz[id(j1, i)] - pz[id(j0, i)];
        let sx = px[id(j, i1)] - px[id(j, i0)], sy = 0, sz = pz[id(j, i1)] - pz[id(j, i0)];
        if (Math.abs(sx) + Math.abs(sz) < 1e-6) { const a = phase + (i / seg) * Math.PI * 2; sx = Math.cos(a); sz = -Math.sin(a); }
        let nx = sy * tz - sz * ty, ny = sz * tx - sx * tz, nz = sx * ty - sy * tx;
        const l = Math.hypot(nx, ny, nz);
        if (l < 1e-8) { nx = 0; ny = 1; nz = 0; } else { nx /= l; ny /= l; nz /= l; }
        this.v(x + px[id(j, i)], y + py[id(j, i)], z + pz[id(j, i)], nx, ny, nz, i / seg, profile[j][1]);
      }
    for (let j = 0; j < rows - 1; j++)
      for (let i = 0; i < seg; i++) {
        const a = first + id(j, i), b = first + id(j, i + 1), c = first + id(j + 1, i + 1), d = first + id(j + 1, i);
        if (profile[j + 1][0] < 1e-4) this.t(a, b, d);
        else if (profile[j][0] < 1e-4) this.t(a, c, d);
        else this.q4(a, b, c, d);
      }
    return this;
  }

  /** Flat polygon facing up at height y (ring in the current frame's x/z). */
  poly(ring: Vec2[], y: number, p: Paint, holes: Vec2[][] = []): this {
    this.begin(p);
    const contour = ring.map((q) => new THREE.Vector2(q[0], -q[1]));
    const hs = holes.map((h) => h.map((q) => new THREE.Vector2(q[0], -q[1])));
    const tris = THREE.ShapeUtils.triangulateShape(contour, hs);
    const all: Vec2[] = ring.concat(...holes);
    const first = this.vcount;
    for (const q of all) this.v(q[0], y, q[1], 0, 1, 0, q[0], q[1]);
    // triangulateShape may reverse the contour internally but returns indices into the arrays as passed
    for (const t of tris) {
      const a = all[t[0]], b = all[t[1]], c = all[t[2]];
      // up-facing when (b-a) x (c-a) has +y : cross.y = (bz-az)*(cx-ax) - (bx-ax)*(cz-az)
      const cy = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      if (cy >= 0) this.t(first + t[0], first + t[1], first + t[2]); else this.t(first + t[0], first + t[2], first + t[1]);
    }
    return this;
  }

  /** Walls of a ring from y to y + h (outward facing whatever the winding), optional flat cap. uv: u = distance round the ring, v = height. */
  prism(ring: Vec2[], y: number, h: number, p: Paint, cap: Paint | null | true = true, u0 = 0): this {
    const r = ringArea(ring) > 0 ? ring : ring.slice().reverse();
    let u = u0;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // outside is on the left of a->b (seen from above) for positive-area rings: vertices counter-clockwise seen from outside = b, a, a', b'
      this.quad([b[0], y, b[1]], [a[0], y, a[1]], [a[0], y + h, a[1]], [b[0], y + h, b[1]], p, [u + l, y, u, y, u, y + h, u + l, y + h]);
      u += l;
    }
    if (cap) this.poly(r, y + h, cap === true ? p : cap);
    return this;
  }

  /** Sloping roof from a ring at y up to the ring inset by `inset`, raised by `rise`, with a flat top. */
  mansard(ring: Vec2[], y: number, inset: number, rise: number, p: Paint, top: Paint | null = null): this {
    const r = ringArea(ring) > 0 ? ring : ring.slice().reverse();
    const inner = insetRing(r, inset);
    for (let i = 0; i < r.length; i++) {
      const j = (i + 1) % r.length;
      const a = r[i], b = r[j], a2 = inner[i], b2 = inner[j];
      this.quad([b[0], y, b[1]], [a[0], y, a[1]], [a2[0], y + rise, a2[1]], [b2[0], y + rise, b2[1]], p);
    }
    this.poly(inner, y + rise, top ?? p);
    return this;
  }

  /** Gabled roof over a rectangle centred at (x, z): ridge along local X when alongX. Includes the two gable triangles. */
  gable(x: number, y: number, z: number, w: number, d: number, rise: number, p: Paint, alongX = true, wallPaint?: Paint, over = 0.3): this {
    this.push().move(x, y, z);
    if (!alongX) { this.turn(Math.PI / 2); const t = w; w = d; d = t; }
    const hw = w / 2, hd = d / 2 + over;
    const k = rise / (d / 2);
    const yo = -over * k;
    this.quad([-hw - over, yo, hd], [hw + over, yo, hd], [hw + over, rise, 0], [-hw - over, rise, 0], p);
    this.quad([hw + over, yo, -hd], [-hw - over, yo, -hd], [-hw - over, rise, 0], [hw + over, rise, 0], p);
    const wp = wallPaint ?? p;
    this.tri([hw, 0, d / 2], [hw, 0, -d / 2], [hw, rise, 0], wp);
    this.tri([-hw, 0, -d / 2], [-hw, 0, d / 2], [-hw, rise, 0], wp);
    return this.pop();
  }

  /** Hipped roof over a rectangle centred at (x, z), ridge along the longer side. */
  hip(x: number, y: number, z: number, w: number, d: number, rise: number, p: Paint, over = 0.4): this {
    this.push().move(x, y, z);
    if (d > w) { this.turn(Math.PI / 2); const t = w; w = d; d = t; }
    const hw = w / 2 + over, hd = d / 2 + over, rl = Math.max(0, w / 2 - d / 2);
    this.quad([-hw, 0, hd], [hw, 0, hd], [rl, rise, 0], [-rl, rise, 0], p);
    this.quad([hw, 0, -hd], [-hw, 0, -hd], [-rl, rise, 0], [rl, rise, 0], p);
    this.tri([hw, 0, hd], [hw, 0, -hd], [rl, rise, 0], p);
    this.tri([-hw, 0, -hd], [-hw, 0, hd], [-rl, rise, 0], p);
    return this.pop();
  }

  /** Pyramid / spire with an n-sided base of circumradius r. */
  spire(x: number, y: number, z: number, r: number, h: number, p: Paint, n = 4, phase?: number): this { return this.ngon(x, y, z, r, 0, h, p, n, false, phase); }

  /**
   * One wall panel in the current frame (x right, y up, z out): a w x h rectangle at (x0..x0+w, y0..y0+h, z = 0) with an
   * opening cut into it, recessed by depth, closed at the back by `fill` (glass or a dark wall) unless fill is null.
   */
  panel(x0: number, y0: number, w: number, h: number, o: Opening | undefined, depth: number, wallP: Paint, fill: Paint | null, reveal?: Paint): this {
    if (!o || o.w <= 0 || o.w >= w - 0.02) {
      this.begin(wallP);
      if (!o || o.w <= 0) {
        const i0 = this.v(x0, y0, 0, 0, 0, 1, x0, y0), i1 = this.v(x0 + w, y0, 0, 0, 0, 1, x0 + w, y0), i2 = this.v(x0 + w, y0 + h, 0, 0, 0, 1, x0 + w, y0 + h), i3 = this.v(x0, y0 + h, 0, 0, 0, 1, x0, y0 + h);
        this.q4(i0, i1, i2, i3);
        return this;
      }
      o = { ...o, w: w - 0.04 };
    }
    const cx = x0 + w / 2, hw = o.w / 2;
    const curve = archCurve(o);
    const top = o.spring + archRise(o);
    const sill = Math.max(0, o.sill);
    this.begin(wallP);
    const vv = (x: number, y: number) => this.v(x, y0 + y, 0, 0, 0, 1, x, y0 + y);
    // left and right strips
    this.q4(vv(x0, 0), vv(cx - hw, 0), vv(cx - hw, h), vv(x0, h));
    this.q4(vv(cx + hw, 0), vv(x0 + w, 0), vv(x0 + w, h), vv(cx + hw, h));
    if (sill > 0.001) this.q4(vv(cx - hw, 0), vv(cx + hw, 0), vv(cx + hw, sill), vv(cx - hw, sill));
    if (h - top > 0.001 || curve.length > 2) {
      for (let i = 0; i < curve.length - 1; i++) {
        const a = curve[i], b = curve[i + 1];
        this.q4(vv(cx + a[0], a[1]), vv(cx + b[0], b[1]), vv(cx + b[0], h), vv(cx + a[0], h));
      }
    }
    // reveal
    if (depth > 0.001) {
      this.begin(reveal ?? wallP);
      const outline: Vec2[] = [[-hw, sill], ...curve, [hw, sill]];
      if (sill > 0.001) outline.push([-hw, sill]);
      for (let i = 0; i < outline.length - 1; i++) {
        const a = outline[i], b = outline[i + 1];
        const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey);
        if (l < 1e-5) continue;
        // walking left-springing -> over the arch -> right -> back along the sill is clockwise seen from the front; the inward normal is to the right of travel
        const nx = ey / l, ny = -ex / l;
        const i0 = this.v(cx + a[0], y0 + a[1], 0, nx, ny, 0, 0, y0 + a[1]), i1 = this.v(cx + b[0], y0 + b[1], 0, nx, ny, 0, 0, y0 + b[1]);
        const i2 = this.v(cx + b[0], y0 + b[1], -depth, nx, ny, 0, depth, y0 + b[1]), i3 = this.v(cx + a[0], y0 + a[1], -depth, nx, ny, 0, depth, y0 + a[1]);
        this.q4(i0, i3, i2, i1);
      }
    }
    if (fill) {
      const fp: Paint = fill.kind === K.GLASS ? { ...fill, w: [this.rand(), fill.w[1], fill.w[2], fill.w[3]] } : fill;
      this.begin(fp);
      const pts: Vec2[] = [[-hw, sill], [hw, sill]];
      for (let i = curve.length - 1; i >= 0; i--) pts.push(curve[i]);
      const ids = pts.map((q) => this.v(cx + q[0], y0 + q[1], -depth, 0, 0, 1, q[0] + hw, q[1] - sill));
      for (let i = 1; i < ids.length - 1; i++) this.t(ids[0], ids[i], ids[i + 1]);
    }
    return this;
  }

  /**
   * Sloping eave (chajja) in the current wall frame: from the wall at height y out to `out`, dropping by `drop`,
   * `thick` deep at the lip. Optional brackets every `bracket` metres.
   */
  eave(x0: number, x1: number, y: number, out: number, drop: number, thick: number, p: Paint, bracket = 0, bp?: Paint): this {
    this.quad([x0, y - drop, out], [x1, y - drop, out], [x1, y, 0], [x0, y, 0], p);
    this.quad([x0, y - drop - thick, out], [x1, y - drop - thick, out], [x1, y - drop, out], [x0, y - drop, out], p);
    this.quad([x0, y - thick * 1.6, 0], [x1, y - thick * 1.6, 0], [x1, y - drop - thick, out], [x0, y - drop - thick, out], p);
    this.quad([x0, y - thick * 1.6, 0], [x0, y - drop - thick, out], [x0, y - drop, out], [x0, y, 0], p);
    this.quad([x1, y - drop - thick, out], [x1, y - thick * 1.6, 0], [x1, y, 0], [x1, y - drop, out], p);
    if (bracket > 0) {
      const n = Math.max(1, Math.round((x1 - x0) / bracket));
      const bw = (x1 - x0) / n;
      for (let i = 0; i <= n; i++) {
        const x = Math.min(x1 - 0.12, Math.max(x0 + 0.12, x0 + i * bw));
        this.box(x, y - drop - thick - 0.45, out * 0.3, 0.22, 0.5, out * 0.6, bp ?? p);
        this.box(x, y - drop - thick - 0.8, out * 0.15, 0.22, 0.4, out * 0.3, bp ?? p);
      }
    }
    return this;
  }

  /** A single glass pane (or any flat rectangle) standing in the current wall frame at depth z. */
  pane(x0: number, y0: number, w: number, h: number, z: number, p: Paint): this {
    const fp: Paint = p.kind === K.GLASS ? { ...p, w: [this.rand(), p.w[1], p.w[2], p.w[3]] } : p;
    this.begin(fp);
    const i0 = this.v(x0, y0, z, 0, 0, 1, 0, 0), i1 = this.v(x0 + w, y0, z, 0, 0, 1, w, 0), i2 = this.v(x0 + w, y0 + h, z, 0, 0, 1, w, h), i3 = this.v(x0, y0 + h, z, 0, 0, 1, 0, h);
    this.q4(i0, i1, i2, i3);
    return this;
  }
  /** Flat rectangle with uv 0..1 (clock faces, signs) in the current wall frame. */
  face(cx: number, cy: number, w: number, h: number, z: number, p: Paint): this {
    this.begin(p);
    const i0 = this.v(cx - w / 2, cy - h / 2, z, 0, 0, 1, 0, 0), i1 = this.v(cx + w / 2, cy - h / 2, z, 0, 0, 1, 1, 0), i2 = this.v(cx + w / 2, cy + h / 2, z, 0, 0, 1, 1, 1), i3 = this.v(cx - w / 2, cy + h / 2, z, 0, 0, 1, 0, 1);
    this.q4(i0, i1, i2, i3);
    return this;
  }

  /**
   * A run of bays in the current wall frame from x0 to x0 + len starting at height y0: all floors of the spec, string
   * courses, pilasters, cornice and parapet. Returns the height of the top of the wall (before the parapet).
   */
  bays(x0: number, y0: number, len: number, s: FacadeSpec, o: { n?: number; ends?: number } = {}): number {
    const ends = o.ends ?? 0; // extend horizontal mouldings past the ends to close corners
    let y = y0;
    const depth0 = s.depth ?? 0.3;
    if (s.plinth) {
      this.box(x0 + len / 2, y, (s.plinthOut ?? 0.25) / 2 - 0.01, len + 2 * ends, s.plinth, (s.plinthOut ?? 0.25) + 0.02, s.plinthPaint ?? s.trim);
    }
    for (const f of s.floors) {
      const bay = f.bay ?? s.bay;
      const n = o.n ?? Math.max(1, Math.round(len / bay));
      const bw = len / n;
      const wp = f.wall ?? s.wall;
      if (!f.o) {
        this.panel(x0, y, len, f.h, undefined, 0, wp, null);
      } else {
        const sub = f.sub ?? 1;
        const fill = f.fill === undefined ? s.glass : f.fill;
        const depth = f.depth ?? depth0;
        for (let i = 0; i < n; i++) {
          const bx = x0 + i * bw;
          const ow = Math.min(f.o.w, bw - 0.3);
          if (sub <= 1) this.panel(bx, y, bw, f.h, { ...f.o, w: ow }, depth, wp, fill);
          else {
            const gap = 0.3, sw = (ow - gap * (sub - 1)) / sub, margin = (bw - ow - gap) / 2;
            if (margin > 0.005) {
              this.panel(bx, y, margin, f.h, undefined, 0, wp, null);
              this.panel(bx + bw - margin, y, margin, f.h, undefined, 0, wp, null);
            }
            for (let k = 0; k < sub; k++) this.panel(bx + Math.max(0, margin) + k * (sw + gap), y, sw + gap, f.h, { ...f.o, w: sw }, depth, wp, fill);
          }
          const cxb = bx + bw / 2;
          if (f.sillOut) this.box(cxb, y + f.o.sill - 0.12, f.sillOut / 2, ow + 0.3, 0.12, f.sillOut, s.trim);
          if (f.hood) {
            const topY = y + f.o.spring + archRise(f.o);
            this.box(cxb, topY + 0.08, f.hood / 2, ow + 0.5, 0.16, f.hood, s.trim);
          }
          if (f.balcony) {
            const bo = f.balcony;
            this.box(cxb, y + f.o.sill - 0.15, bo / 2, ow + 0.7, 0.15, bo, s.trim, true);
            this.box(cxb, y + f.o.sill, bo - 0.05, ow + 0.7, 0.95, 0.1, s.trim);
            this.box(cxb - ow / 2 - 0.3, y + f.o.sill, bo / 2, 0.1, 0.95, bo, s.trim);
            this.box(cxb + ow / 2 + 0.3, y + f.o.sill, bo / 2, 0.1, 0.95, bo, s.trim);
          }
        }
      }
      y += f.h;
      if (f.band) {
        const bo = f.bandOut ?? 0.15;
        this.box(x0 + len / 2, y - f.band / 2, bo / 2 - 0.01, len + 2 * ends, f.band, bo + 0.02, f.bandPaint ?? s.trim, true);
      }
    }
    if (s.pier) {
      const n = o.n ?? Math.max(1, Math.round(len / s.bay));
      const bw = len / n, po = s.pierOut ?? 0.2;
      for (let i = 0; i <= n; i++) this.box(x0 + i * bw, y0, po / 2 - 0.01, s.pier, y - y0, po + 0.02, s.pierPaint ?? s.trim);
    }
    let yt = y;
    if (s.cornice) {
      const co = s.corniceOut ?? 0.4;
      this.box(x0 + len / 2, yt - s.cornice * 0.4, co / 2 - 0.01, len + 2 * ends + 0.0, s.cornice, co + 0.02, s.trim, true);
      yt += s.cornice * 0.6;
    }
    if (s.parapet) {
      const pp = s.parapetPaint ?? s.wall;
      this.box(x0 + len / 2, yt, -0.16, len + 2 * ends * 0, s.parapet, 0.32, pp);
      if (s.merlon) {
        const n = Math.max(1, Math.round(len / (s.merlon * 2)));
        const mw = len / n;
        for (let i = 0; i < n; i++) this.box(x0 + (i + 0.5) * mw, yt + s.parapet, -0.16, mw * 0.5, s.merlon * 0.7, 0.32, pp);
      }
    }
    return y;
  }

  /** The spec applied to one wall between two ground points (outside on the left of a -> b). Returns the wall-top height. */
  facade(a: Vec2, b: Vec2, y0: number, s: FacadeSpec, o: { n?: number; ends?: number } = {}): number {
    let top = y0;
    this.wall(a, b, y0, (len) => { top = y0 + this.bays(0, 0, len, s, o); });
    return top;
  }

  /** The spec applied to every side of a ring. skip(i, len) -> true leaves that side out; short sides get a blank wall. */
  facadeRing(ring: Vec2[], y0: number, s: FacadeSpec, o: { skip?: (i: number, len: number) => boolean; minLen?: number; ends?: number; spec?: (i: number, len: number) => FacadeSpec | null } = {}): number {
    const r = ringArea(ring) > 0 ? ring : ring.slice().reverse();
    const minLen = o.minLen ?? s.bay * 0.8;
    let top = y0;
    const blank: FacadeSpec = { ...s, floors: s.floors.map((f) => ({ h: f.h, band: f.band, bandOut: f.bandOut, bandPaint: f.bandPaint, wall: f.wall })), pier: 0 };
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) continue;
      if (o.skip && o.skip(i, len)) continue;
      const sp = o.spec ? o.spec(i, len) ?? s : s;
      top = this.facade(a, b, y0, len < minLen ? blank : sp, { ends: o.ends ?? Math.min(0.3, s.corniceOut ?? 0) });
    }
    return top;
  }

  // ---- compound pieces

  /** Classical / stubby column: plinth block, tapered shaft, capital slab. */
  column(x: number, y: number, z: number, r: number, h: number, p: Paint, seg = 10, cap: Paint | null = null): this {
    const c = cap ?? p;
    this.box(x, y, z, r * 2.7, r * 0.7, r * 2.7, c);
    this.cyl(x, y + r * 0.7, z, r * 1.25, r * 1.1, r * 0.35, c, seg, false);
    this.cyl(x, y + r * 1.05, z, r, r * 0.84, h - r * 2.2, p, seg, false);
    this.cyl(x, y + h - r * 1.15, z, r * 0.86, r * 1.3, r * 0.5, c, seg, false);
    this.box(x, y + h - r * 0.65, z, r * 2.8, r * 0.65, r * 2.8, c, true);
    return this;
  }

  /**
   * Dome on the vertical axis through (x, z), springing at y. shape: 'hemi' | 'onion' | 'pointed' | 'low'.
   * Returns the height of its top above y.
   */
  dome(x: number, y: number, z: number, r: number, p: Paint, o: { shape?: 'hemi' | 'onion' | 'pointed' | 'low'; h?: number; seg?: number; ribs?: number; ribAmp?: number; rows?: number; phase?: number } = {}): number {
    const shape = o.shape ?? 'hemi', rows = o.rows ?? 10;
    const prof: Vec2[] = [];
    let h = o.h ?? r;
    if (shape === 'hemi' || shape === 'low') {
      if (shape === 'low' && !o.h) h = r * 0.55;
      for (let j = 0; j <= rows; j++) { const a = (j / rows) * Math.PI / 2; prof.push([Math.cos(a) * r, Math.sin(a) * h]); }
    } else if (shape === 'pointed') {
      if (!o.h) h = r * 1.25;
      // ogival: circular arc of larger radius meeting at a point
      for (let j = 0; j <= rows; j++) { const t = j / rows; prof.push([r * Math.cos((t * Math.PI) / 2) ** 0.82, h * Math.sin((t * Math.PI) / 2) ** 0.92]); }
      prof[rows] = [0, h];
    } else {
      // onion / bulbous: swells above the springing then sweeps to a point
      if (!o.h) h = r * 1.55;
      for (let j = 0; j <= rows; j++) {
        const t = j / rows;
        const bulge = 1 + 0.16 * Math.sin(Math.min(1, t / 0.45) * Math.PI);
        const body = Math.cos(Math.pow(t, 1.25) * Math.PI / 2);
        prof.push([r * bulge * Math.pow(body, 0.75), h * t]);
      }
      prof[rows] = [0, h];
    }
    this.lathe(x, y, z, prof, p, o.seg ?? 24, o.ribs ? { n: o.ribs, amp: o.ribAmp ?? 0.035 } : undefined, o.phase ?? 0);
    return h;
  }

  /** Finial: stacked balls and a spike. */
  finial(x: number, y: number, z: number, r: number, h: number, p: Paint): this {
    const prof: Vec2[] = [[r * 0.5, 0], [r, h * 0.12], [r * 0.45, h * 0.24], [r * 0.7, h * 0.36], [r * 0.25, h * 0.48], [r * 0.12, h * 0.6], [0, h]];
    return this.lathe(x, y, z, prof, p, 8);
  }

  /** Small domed kiosk on columns (chhatri). r = roof radius; returns total height. */
  chhatri(x: number, y: number, z: number, r: number, p: Paint, domeP: Paint, o: { n?: number; colH?: number; shape?: 'hemi' | 'onion' | 'pointed' | 'low' } = {}): number {
    const n = o.n ?? 8, colH = o.colH ?? r * 1.6;
    this.ngon(x, y, z, r * 1.08, r * 1.08, r * 0.12, p, n);
    for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI * 2; this.cyl(x + Math.sin(a) * r * 0.86, y + r * 0.12, z + Math.cos(a) * r * 0.86, r * 0.09, r * 0.08, colH, p, 6, false); }
    this.ngon(x, y + r * 0.12 + colH, z, r * 1.3, r * 1.3, r * 0.1, p, n);
    this.ngon(x, y + r * 0.22 + colH, z, r * 0.98, r * 0.98, r * 0.16, p, n);
    const dh = this.dome(x, y + r * 0.38 + colH, z, r * 0.9, domeP, { shape: o.shape ?? 'onion', seg: 12, rows: 7 });
    this.finial(x, y + r * 0.38 + colH + dh - 0.05, z, r * 0.12, r * 0.6, domeP);
    return r * 0.38 + colH + dh + r * 0.55;
  }

  /** Flight of steps rising towards -z: first tread at z0 (front), n steps. Centred on x. */
  steps(x: number, y: number, zFront: number, w: number, n: number, tread: number, riser: number, p: Paint): this {
    for (let i = 0; i < n; i++) {
      const d = tread * (n - i);
      this.box(x, y + i * riser, zFront - tread * n + d / 2, w, riser, d, p);
    }
    return this;
  }

  // ---- output

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.a.slice(0, this.pos.n), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.a.slice(0, this.nor.n), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.a.slice(0, this.uv.n), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.a.slice(0, this.col.n), 3));
    g.setAttribute('lmAux', new THREE.BufferAttribute(this.aux.a.slice(0, this.aux.n), 4));
    g.setAttribute('lmWin', new THREE.BufferAttribute(this.win.a.slice(0, this.win.n), 4));
    g.setIndex(this.vcount > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// keep the unused temporaries referenced (they are handy when extending the kit)
void _m2; void _q; void _s; void _t; void _e;

// ------------------------------------------------------------------------------------------------ rings and frames

export function ringArea(pts: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

/** Ring moved inwards by d (positive-area rings; mitre joins, clamped). */
export function insetRing(ring: Vec2[], d: number): Vec2[] {
  const n = ring.length, out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p = ring[i], a = ring[(i + n - 1) % n], b = ring[(i + 1) % n];
    let d1x = p[0] - a[0], d1z = p[1] - a[1], d2x = b[0] - p[0], d2z = b[1] - p[1];
    const l1 = Math.hypot(d1x, d1z) || 1, l2 = Math.hypot(d2x, d2z) || 1;
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    // inward normal = right of travel = (-dz, dx)
    const n1x = -d1z, n1z = d1x, n2x = -d2z, n2z = d2x;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { out.push([p[0] + n1x * d, p[1] + n1z * d]); continue; }
    mx /= ml; mz /= ml;
    const k = Math.min(2.5, 1 / Math.max(0.2, mx * n1x + mz * n1z));
    out.push([p[0] + mx * d * k, p[1] + mz * d * k]);
  }
  return out;
}

export interface Frame {
  /** world origin of the local frame and heading (rotation.y) */
  ox: number; oz: number; h: number;
  /** footprint in local coordinates (+Z = front) */
  ring: Vec2[];
  minX: number; maxX: number; minZ: number; maxZ: number;
  w: number; d: number;
  toLocal(p: Vec2): Vec2;
  toWorld(x: number, z: number): Vec2;
}

/** Minimum-area bounding rectangle angle (radians, direction of one side) of a ring. */
export function obbAngle(pts: Vec2[]): number {
  let best = Infinity, ang = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) continue;
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of pts) { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const ar = (u1 - u0) * (v1 - v0);
    if (ar < best) { best = ar; ang = t; }
  }
  return ang;
}

/**
 * Local frame for a footprint: axes aligned with its bounding rectangle, +Z pointing along whichever rectangle axis is
 * closest to `front` (a world direction [dx, dz]), origin at the rectangle centre (or at `origin` when given).
 */
export function frameOf(pts: Vec2[], front: Vec2, o: { angle?: number; origin?: Vec2; exact?: boolean } = {}): Frame {
  let h: number;
  if (o.exact) h = Math.atan2(front[0], front[1]);
  else {
    const t = o.angle ?? obbAngle(pts);
    const cands: Vec2[] = [[Math.cos(t), Math.sin(t)], [-Math.cos(t), -Math.sin(t)], [-Math.sin(t), Math.cos(t)], [Math.sin(t), -Math.cos(t)]];
    let bd = -Infinity, f = cands[0];
    for (const c of cands) { const d = c[0] * front[0] + c[1] * front[1]; if (d > bd) { bd = d; f = c; } }
    h = Math.atan2(f[0], f[1]);
  }
  const c = Math.cos(h), s = Math.sin(h);
  const rot = (p: Vec2): Vec2 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of pts) { const q = rot(p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
  let ox: number, oz: number;
  if (o.origin) { ox = o.origin[0]; oz = o.origin[1]; }
  else {
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    // back to world: inverse rotation
    ox = mx * c + mz * s; oz = -mx * s + mz * c;
  }
  const toLocal = (p: Vec2): Vec2 => rot([p[0] - ox, p[1] - oz]);
  const toWorld = (x: number, z: number): Vec2 => [ox + x * c + z * s, oz - x * s + z * c];
  const ring = pts.map(toLocal);
  x0 = Infinity; x1 = -Infinity; z0 = Infinity; z1 = -Infinity;
  for (const q of ring) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
  return { ox, oz, h, ring, minX: x0, maxX: x1, minZ: z0, maxZ: z1, w: x1 - x0, d: z1 - z0, toLocal, toWorld };
}

export function rectRing(x0: number, z0: number, x1: number, z1: number): Vec2[] {
  // positive shoelace area in (x, z)
  return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
}
export function circleRing(cx: number, cz: number, r: number, n = 24, a0 = 0, a1 = Math.PI * 2): Vec2[] {
  const out: Vec2[] = [];
  const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
  const k = full ? n : n + 1;
  for (let i = 0; i < k; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}
export function ringLocal(pts: Vec2[], f: Frame): Vec2[] { return pts.map(f.toLocal); }
export function centroid(pts: Vec2[]): Vec2 {
  let x = 0, z = 0;
  for (const p of pts) { x += p[0]; z += p[1]; }
  return [x / pts.length, z / pts.length];
}
