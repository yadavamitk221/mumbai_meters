// Small procedural mesh builder used by every vehicle model in this module.
// Accumulates position / normal / colour / per-vertex material attributes, with a transform stack and a handful of
// primitives (boxes, tapered tubes, ellipsoids, lofts). Triangles are wound automatically to agree with their normals,
// so mirrored transforms are safe.
import * as THREE from 'three';

/**
 * Per-vertex "material":
 *  c  colour (sRGB hex)
 *  p  paint flag: 0 = fixed colour, 1 = multiplied by the instance colour, 2 = multiplied by a colour derived from it
 *  r  roughness, m  metalness
 *  e  emissive type: 0 none, 1 headlamp, 2 tail/brake lamp, 3 lit sign, 4 reverse lamp, 5 indicator, 6 lit cabin window
 *  cab  marks window glass and describes the cabin behind it for the shader's fake interior:
 *       [z of the front seat backs, row pitch (> 0: two rows, 0: one row, < 0: rows all the way back), belt-line y, inner half width]
 */
export interface Mat { c: number; p?: number; r?: number; m?: number; e?: number; cab?: number[] }

const _col = new THREE.Color();
const colCache = new Map<number, [number, number, number]>();
function lin(hex: number): [number, number, number] {
  let v = colCache.get(hex);
  if (!v) { _col.setHex(hex); v = [_col.r, _col.g, _col.b]; colCache.set(hex, v); }
  return v;
}

const sgnpow = (v: number, p: number) => (v < 0 ? -Math.pow(-v, p) : Math.pow(v, p));

export class Geo {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  mat: number[] = [];
  cab: number[] = [];
  idx: number[] = [];
  private M = new THREE.Matrix4();
  private N = new THREE.Matrix3();
  private stack: THREE.Matrix4[] = [];
  private tmpM = new THREE.Matrix4();

  get vertexCount() { return this.pos.length / 3; }
  get triCount() { return this.idx.length / 3; }

  // ------------------------------------------------------------------ transforms
  private sync() { this.N.getNormalMatrix(this.M); }
  /** Run `fn` with an extra transform: translate, then yaw (about Y), then optional scale. */
  at(x: number, y: number, z: number, fn: () => void, ry = 0, sx = 1, sy = 1, sz = 1): this {
    this.stack.push(this.M.clone());
    this.tmpM.makeTranslation(x, y, z); this.M.multiply(this.tmpM);
    if (ry) { this.tmpM.makeRotationY(ry); this.M.multiply(this.tmpM); }
    if (sx !== 1 || sy !== 1 || sz !== 1) { this.tmpM.makeScale(sx, sy, sz); this.M.multiply(this.tmpM); }
    this.sync();
    fn();
    this.M.copy(this.stack.pop()!); this.sync();
    return this;
  }
  /** Run `fn` with an arbitrary extra matrix. */
  xf(m: THREE.Matrix4, fn: () => void): this {
    this.stack.push(this.M.clone());
    this.M.multiply(m); this.sync();
    fn();
    this.M.copy(this.stack.pop()!); this.sync();
    return this;
  }
  /** Run `fn` twice: as is, and mirrored in x. */
  mirror(fn: (side: number) => void): this {
    fn(1);
    this.stack.push(this.M.clone());
    this.tmpM.makeScale(-1, 1, 1); this.M.multiply(this.tmpM); this.sync();
    fn(-1);
    this.M.copy(this.stack.pop()!); this.sync();
    return this;
  }

  // ------------------------------------------------------------------ raw
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, m: Mat): number {
    const e = this.M.elements, n = this.N.elements;
    this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    let a = n[0] * nx + n[3] * ny + n[6] * nz, b = n[1] * nx + n[4] * ny + n[7] * nz, c = n[2] * nx + n[5] * ny + n[8] * nz;
    const l = Math.hypot(a, b, c) || 1;
    a /= l; b /= l; c /= l;
    this.nor.push(a, b, c);
    const k = lin(m.c);
    this.col.push(k[0], k[1], k[2]);
    this.mat.push(m.p ?? 0, m.r ?? 0.7, m.m ?? 0, m.e ?? 0);
    const cb = m.cab;
    if (cb) this.cab.push(cb[0], cb[1], cb[2], cb[3]); else this.cab.push(0, 0, 0, 0);
    return this.pos.length / 3 - 1;
  }

  /** Triangle, wound to agree with the vertex normals. */
  tri(a: number, b: number, c: number): void {
    const p = this.pos, n = this.nor;
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-14) return;
    const d = cx * (n[a * 3] + n[b * 3] + n[c * 3]) + cy * (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) + cz * (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]);
    if (d >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  quadI(a: number, b: number, c: number, d: number): void { this.tri(a, b, c); this.tri(a, c, d); }

  /** Flat quad through four points (in order around the quad); the normal faces `(nx, ny, nz)`'s side. */
  quad(p0: number[], p1: number[], p2: number[], p3: number[], m: Mat, nx = 0, ny = 0, nz = 0): void {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    let cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const l = Math.hypot(cx, cy, cz) || 1;
    cx /= l; cy /= l; cz /= l;
    if (cx * nx + cy * ny + cz * nz < 0) { cx = -cx; cy = -cy; cz = -cz; }
    const a = this.v(p0[0], p0[1], p0[2], cx, cy, cz, m), b = this.v(p1[0], p1[1], p1[2], cx, cy, cz, m);
    const c = this.v(p2[0], p2[1], p2[2], cx, cy, cz, m), d = this.v(p3[0], p3[1], p3[2], cx, cy, cz, m);
    this.quadI(a, b, c, d);
  }

  // ------------------------------------------------------------------ primitives
  /** Axis-aligned box centred at (cx, cy, cz). `skip` is a string of faces to leave out: any of "+x-x+y-y+z-z". */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, m: Mat, skip = ''): void {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    if (!skip.includes('+x')) this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], m, 1, 0, 0);
    if (!skip.includes('-x')) this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], m, -1, 0, 0);
    if (!skip.includes('+y')) this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], m, 0, 1, 0);
    if (!skip.includes('-y')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], m, 0, -1, 0);
    if (!skip.includes('+z')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], m, 0, 0, 1);
    if (!skip.includes('-z')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], m, 0, 0, -1);
  }

  /** Box with softened edges: a superellipse loft along z. Cheap way to avoid toy-block corners. */
  rbox(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, m: Mat, n = 5, seg = 12, endInset = 0.12): void {
    const rings: number[][] = [];
    const st = [[-0.5, 1 - endInset * 1.6], [-0.5 + endInset * 0.5, 1], [0.5 - endInset * 0.5, 1], [0.5, 1 - endInset * 1.6]];
    for (const [t, s] of st) {
      const ring: number[] = [];
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2 + Math.PI / seg;
        ring.push(cx + sgnpow(Math.cos(a), 2 / n) * sx * 0.5 * s, cy + sgnpow(Math.sin(a), 2 / n) * sy * 0.5 * s, cz + t * sz);
      }
      rings.push(ring);
    }
    this.loft(rings, true, () => m, m, m);
  }

  /** Tapered tube from a to b. */
  cyl(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number, seg: number, m: Mat, capA = false, capB = false): void {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    // basis perpendicular to the axis
    let ux: number, uy: number, uz: number;
    if (Math.abs(dy) < 0.9) { ux = dz; uy = 0; uz = -dx; } else { ux = 1; uy = 0; uz = 0; }
    const d = ux * dx + uy * dy + uz * dz;
    ux -= dx * d; uy -= dy * d; uz -= dz * d;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const ia: number[] = [], ib: number[] = [];
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s;
      ia.push(this.v(ax + nx * ra, ay + ny * ra, az + nz * ra, nx, ny, nz, m));
      ib.push(this.v(bx + nx * rb, by + ny * rb, bz + nz * rb, nx, ny, nz, m));
    }
    for (let j = 0; j < seg; j++) this.quadI(ia[j], ia[j + 1], ib[j + 1], ib[j]);
    const cap = (x: number, y: number, z: number, r: number, sgn: number) => {
      const c0 = this.v(x, y, z, dx * sgn, dy * sgn, dz * sgn, m);
      const ring: number[] = [];
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        ring.push(this.v(x + (ux * c + vx * s) * r, y + (uy * c + vy * s) * r, z + (uz * c + vz * s) * r, dx * sgn, dy * sgn, dz * sgn, m));
      }
      for (let j = 0; j < seg; j++) this.tri(c0, ring[j], ring[j + 1]);
    };
    if (capA && ra > 1e-4) cap(ax, ay, az, ra, -1);
    if (capB && rb > 1e-4) cap(bx, by, bz, rb, 1);
  }

  /** Ellipsoid. `su` segments around, `sv` rings pole to pole (poles on the Y axis). */
  ell(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, su: number, sv: number, m: Mat): void {
    const rows: number[][] = [];
    for (let i = 0; i <= sv; i++) {
      const phi = (i / sv) * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi);
      const row: number[] = [];
      for (let j = 0; j <= su; j++) {
        const th = (j / su) * Math.PI * 2;
        const x = sp * Math.cos(th), y = cp, z = sp * Math.sin(th);
        row.push(this.v(cx + x * rx, cy + y * ry, cz + z * rz, x / rx, y / ry, z / rz, m));
      }
      rows.push(row);
    }
    for (let i = 0; i < sv; i++) for (let j = 0; j < su; j++) this.quadI(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
  }

  /** Flat elliptical disc facing an axis direction (nx, ny, nz). */
  disc(cx: number, cy: number, cz: number, r: number, seg: number, m: Mat, nx: number, ny: number, nz: number, r2 = r): void {
    const c0 = this.v(cx, cy, cz, nx, ny, nz, m);
    const ring: number[] = [];
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r2;
      if (nx) ring.push(this.v(cx, cy + s, cz + c, nx, ny, nz, m));
      else if (ny) ring.push(this.v(cx + c, cy, cz + s, nx, ny, nz, m));
      else ring.push(this.v(cx + c, cy + s, cz, nx, ny, nz, m));
    }
    for (let j = 0; j < seg; j++) this.tri(c0, ring[j], ring[j + 1]);
  }

  /**
   * Skin a sequence of rings (each a flat [x, y, z, ...] list with the same point count) with smooth normals.
   * `matFn(i, j)` gives the material of the cell between ring i / i+1 and point j / j+1 (null = leave a hole).
   * Caps are fans to the ring centroid. Normals are oriented away from the centroid of all points.
   */
  loft(rings: number[][], closed: boolean, matFn: (i: number, j: number) => Mat | null, capA: Mat | null = null, capB: Mat | null = null, out?: (i: number, j: number) => Geo | null): void {
    const R = rings.length, n = rings[0].length / 3;
    const nrm = new Float32Array(R * n * 3);
    const cells = closed ? n : n - 1;
    let gx = 0, gy = 0, gz = 0;
    for (const r of rings) for (let j = 0; j < n; j++) { gx += r[j * 3]; gy += r[j * 3 + 1]; gz += r[j * 3 + 2]; }
    gx /= R * n; gy /= R * n; gz /= R * n;
    let orient = 0;
    for (let i = 0; i < R - 1; i++)
      for (let j = 0; j < cells; j++) {
        const j1 = (j + 1) % n, a = rings[i], b = rings[i + 1];
        // diagonals
        const ux = b[j1 * 3] - a[j * 3], uy = b[j1 * 3 + 1] - a[j * 3 + 1], uz = b[j1 * 3 + 2] - a[j * 3 + 2];
        const vx = b[j * 3] - a[j1 * 3], vy = b[j * 3 + 1] - a[j1 * 3 + 1], vz = b[j * 3 + 2] - a[j1 * 3 + 2];
        const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        const mx = (a[j * 3] + b[j1 * 3]) / 2 - gx, my = (a[j * 3 + 1] + b[j1 * 3 + 1]) / 2 - gy, mz = (a[j * 3 + 2] + b[j1 * 3 + 2]) / 2 - gz;
        orient += cx * mx + cy * my + cz * mz;
        for (const [ii, jj] of [[i, j], [i, j1], [i + 1, j], [i + 1, j1]]) {
          const o = (ii * n + jj) * 3;
          nrm[o] += cx; nrm[o + 1] += cy; nrm[o + 2] += cz;
        }
      }
    const sgn = orient >= 0 ? 1 : -1;
    for (let i = 0; i < R - 1; i++)
      for (let j = 0; j < cells; j++) {
        const m = matFn(i, j);
        if (!m) continue;
        const g = (out && out(i, j)) || this;
        const j1 = (j + 1) % n;
        const ids: number[] = [];
        for (const [ii, jj] of [[i, j], [i, j1], [i + 1, j1], [i + 1, j]]) {
          const r = rings[ii], o = (ii * n + jj) * 3;
          ids.push(g.v(r[jj * 3], r[jj * 3 + 1], r[jj * 3 + 2], nrm[o] * sgn, nrm[o + 1] * sgn, nrm[o + 2] * sgn, m));
        }
        g.quadI(ids[0], ids[1], ids[2], ids[3]);
      }
    const cap = (r: number[], other: number[], m: Mat) => {
      let cx = 0, cy = 0, cz = 0, ox = 0, oy = 0, oz = 0;
      for (let j = 0; j < n; j++) { cx += r[j * 3]; cy += r[j * 3 + 1]; cz += r[j * 3 + 2]; ox += other[j * 3]; oy += other[j * 3 + 1]; oz += other[j * 3 + 2]; }
      cx /= n; cy /= n; cz /= n; ox /= n; oy /= n; oz /= n;
      let nx = cx - ox, ny = cy - oy, nz = cz - oz;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const c0 = this.v(cx, cy, cz, nx, ny, nz, m);
      const ids: number[] = [];
      for (let j = 0; j < n; j++) ids.push(this.v(r[j * 3], r[j * 3 + 1], r[j * 3 + 2], nx, ny, nz, m));
      for (let j = 0; j < cells; j++) this.tri(c0, ids[j], ids[(j + 1) % n]);
    };
    if (capA) cap(rings[0], rings[1], capA);
    if (capB) cap(rings[R - 1], rings[R - 2], capB);
  }

  /** Sweep a closed 2D profile ([u, v] pairs: u = sideways, v = up) along a 3D path. */
  sweep(path: number[][], profile: number[][], m: Mat, caps = true): void {
    const rings: number[][] = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i], a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      // side = tangent x up (falls back to x axis for vertical paths)
      let sx = -tz, sy = 0, sz = tx;
      const sl = Math.hypot(sx, sz);
      if (sl < 1e-3) { sx = 1; sz = 0; } else { sx /= sl; sz /= sl; }
      const ux = sy * tz - sz * ty, uy = sz * tx - sx * tz, uz = sx * ty - sy * tx;
      const ring: number[] = [];
      for (const q of profile) ring.push(p[0] + sx * q[0] + ux * q[1], p[1] + sy * q[0] + uy * q[1], p[2] + sz * q[0] + uz * q[1]);
      rings.push(ring);
    }
    this.loft(rings, true, () => m, caps ? m : null, caps ? m : null);
  }

  /** Append another builder's contents, transformed by the current matrix. */
  add(o: Geo): void {
    const base = this.vertexCount;
    const e = this.M.elements, n = this.N.elements;
    for (let i = 0; i < o.pos.length; i += 3) {
      const x = o.pos[i], y = o.pos[i + 1], z = o.pos[i + 2];
      this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      const nx = o.nor[i], ny = o.nor[i + 1], nz = o.nor[i + 2];
      const a = n[0] * nx + n[3] * ny + n[6] * nz, b = n[1] * nx + n[4] * ny + n[7] * nz, c = n[2] * nx + n[5] * ny + n[8] * nz;
      const l = Math.hypot(a, b, c) || 1;
      this.nor.push(a / l, b / l, c / l);
    }
    for (const v of o.col) this.col.push(v);
    for (const v of o.mat) this.mat.push(v);
    for (const v of o.cab) this.cab.push(v);
    const flip = this.M.determinant() < 0;
    for (let i = 0; i < o.idx.length; i += 3) {
      if (flip) this.idx.push(base + o.idx[i], base + o.idx[i + 2], base + o.idx[i + 1]);
      else this.idx.push(base + o.idx[i], base + o.idx[i + 1], base + o.idx[i + 2]);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 4));
    g.setAttribute('aCab', new THREE.Float32BufferAttribute(this.cab, 4));
    g.setIndex(this.vertexCount > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

export { sgnpow };

/** Catmull-Rom interpolation through rows of numbers keyed by their first column (which must increase). */
export function sampleRows(rows: number[][], t: number, out: number[]): number[] {
  const n = rows.length;
  let i = 0;
  while (i < n - 2 && rows[i + 1][0] < t) i++;
  const p1 = rows[i], p2 = rows[i + 1], p0 = rows[Math.max(0, i - 1)], p3 = rows[Math.min(n - 1, i + 2)];
  const span = p2[0] - p1[0] || 1;
  const u = Math.min(1, Math.max(0, (t - p1[0]) / span));
  for (let k = 1; k < p1.length; k++) {
    // finite-difference tangents scaled for non-uniform spacing
    const m1 = i > 0 ? ((p2[k] - p0[k]) / (p2[0] - p0[0])) * span : p2[k] - p1[k];
    const m2 = i < n - 2 ? ((p3[k] - p1[k]) / (p3[0] - p1[0])) * span : p2[k] - p1[k];
    const u2 = u * u, u3 = u2 * u;
    out[k] = (2 * u3 - 3 * u2 + 1) * p1[k] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2[k] + (u3 - u2) * m2;
  }
  out[0] = t;
  return out;
}
