// Growable vertex writers for the three kinds of building geometry:
//   FacadeBuf  walls + roofs, drawn with the facade shader (texture-array tiles, windows, weathering)
//   TrimBuf    real 3-D detail (balconies, ledges, cornices, tanks, AC units ...), compact vertex format
//   SignBuf    shop signs and building name plates (atlas quads)
import * as THREE from 'three';

const FS = 23; // floats per facade vertex

export class FacadeBuf {
  f = new Float32Array(FS * 4096);
  n = 0;
  idx = new Uint32Array(8192);
  ni = 0;
  // current per-building / per-column state
  gH = 3.2; fH = 3.2; topY = 10;
  lg = 0; lm = 0; ln = 1; mode = 0;
  tr = 1; tg = 1; tb = 1;
  bs = 0; cs = 0; lit = 0.4; weather = 0.5;

  private grow() {
    if ((this.n + 8) * FS > this.f.length) { const nf = new Float32Array(this.f.length * 2); nf.set(this.f); this.f = nf; }
    if (this.ni + 12 > this.idx.length) { const ni = new Uint32Array(this.idx.length * 2); ni.set(this.idx); this.idx = ni; }
  }

  /** u, v = tile s coordinate and height (walls) or metres (roofs); um = running metres for weathering noise */
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, um: number): number {
    this.grow();
    const f = this.f; let o = this.n * FS;
    f[o++] = x; f[o++] = y; f[o++] = z; f[o++] = nx; f[o++] = ny; f[o++] = nz; f[o++] = u; f[o++] = v;
    f[o++] = um; f[o++] = this.gH; f[o++] = this.fH; f[o++] = this.topY;
    f[o++] = this.lg; f[o++] = this.lm; f[o++] = this.ln; f[o++] = this.mode;
    f[o++] = this.tr; f[o++] = this.tg; f[o++] = this.tb;
    f[o++] = this.bs; f[o++] = this.cs; f[o++] = this.lit; f[o++] = this.weather;
    return this.n++;
  }

  /** a, b, c wound so that the face normal agrees with the vertex normal of a */
  tri(a: number, b: number, c: number) {
    this.grow();
    const f = this.f, A = a * FS, B = b * FS, C = c * FS;
    const ux = f[B] - f[A], uy = f[B + 1] - f[A + 1], uz = f[B + 2] - f[A + 2];
    const vx = f[C] - f[A], vy = f[C + 1] - f[A + 1], vz = f[C + 2] - f[A + 2];
    const d = (uy * vz - uz * vy) * f[A + 3] + (uz * vx - ux * vz) * f[A + 4] + (ux * vy - uy * vx) * f[A + 5];
    if (d >= 0) { this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c; }
    else { this.idx[this.ni++] = a; this.idx[this.ni++] = c; this.idx[this.ni++] = b; }
  }

  quad(a: number, b: number, c: number, d: number) { this.tri(a, b, c); this.tri(a, c, d); }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const ib = new THREE.InterleavedBuffer(this.f.slice(0, this.n * FS), FS);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3));
    g.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 6));
    g.setAttribute('aGeo', new THREE.InterleavedBufferAttribute(ib, 4, 8));
    g.setAttribute('aLay', new THREE.InterleavedBufferAttribute(ib, 4, 12));
    g.setAttribute('aTint', new THREE.InterleavedBufferAttribute(ib, 3, 16));
    g.setAttribute('aSeed', new THREE.InterleavedBufferAttribute(ib, 4, 19));
    g.setIndex(new THREE.BufferAttribute(this.idx.slice(0, this.ni), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** trim surface kinds, stored in the colour alpha byte */
export const MAT = { plaster: 0, paint: 1, metal: 2, glow: 3, plastic: 4, cloth: 5, glass: 6, goods: 7 } as const;

/**
 * Flat-shaded detail geometry: position + colour only (normals come from screen-space derivatives in the shader),
 * so box corners are shared between faces. 16 bytes per vertex.
 */
export class TrimBuf {
  p = new Float32Array(3 * 8192);
  c = new Uint8Array(4 * 8192);
  n = 0;
  idx = new Uint32Array(16384);
  ni = 0;
  // current colour
  r = 200; g = 200; b = 200; m = 0;

  col(hex: number, mat: number = 0, shade = 1) {
    this.r = Math.min(255, ((hex >> 16) & 255) * shade); this.g = Math.min(255, ((hex >> 8) & 255) * shade); this.b = Math.min(255, (hex & 255) * shade); this.m = mat;
    return this;
  }

  private grow(nv: number, nidx: number) {
    if (this.n + nv > this.p.length / 3) {
      const cap = Math.max((this.p.length / 3) * 2, this.n + nv + 1024);
      const np = new Float32Array(cap * 3); np.set(this.p); this.p = np;
      const nc = new Uint8Array(cap * 4); nc.set(this.c); this.c = nc;
    }
    if (this.ni + nidx > this.idx.length) { const ni = new Uint32Array(Math.max(this.idx.length * 2, this.ni + nidx + 1024)); ni.set(this.idx); this.idx = ni; }
  }

  vert(x: number, y: number, z: number): number {
    this.grow(1, 0);
    const i = this.n;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.c[i * 4] = this.r; this.c[i * 4 + 1] = this.g; this.c[i * 4 + 2] = this.b; this.c[i * 4 + 3] = this.m;
    return this.n++;
  }

  /** two triangles over four existing vertices, wound so the face looks along (hx, hy, hz) */
  face(a: number, b: number, c: number, d: number, hx: number, hy: number, hz: number) {
    this.grow(0, 6);
    const p = this.p, A = a * 3, B = b * 3, Dd = d * 3;
    const ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], vx = p[Dd] - p[A], vy = p[Dd + 1] - p[A + 1], vz = p[Dd + 2] - p[A + 2];
    const dot = (uy * vz - uz * vy) * hx + (uz * vx - ux * vz) * hy + (ux * vy - uy * vx) * hz;
    const I = this.idx;
    if (dot < 0) { I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = b; I[this.ni++] = a; I[this.ni++] = d; I[this.ni++] = c; }
    else { I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = d; }
  }

  /** flat quad from four corners (in order round the quad); it faces along (hx, hy, hz) */
  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, hx: number, hy: number, hz: number) {
    this.grow(4, 6);
    const a = this.vert(ax, ay, az), b = this.vert(bx, by, bz), c = this.vert(cx, cy, cz), d = this.vert(dx, dy, dz);
    this.face(a, b, c, d, hx, hy, hz);
  }

  /** thin sheet visible from both sides */
  sheet(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number) {
    this.grow(4, 12);
    const a = this.vert(ax, ay, az), b = this.vert(bx, by, bz), c = this.vert(cx, cy, cz), d = this.vert(dx, dy, dz);
    const I = this.idx;
    I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = d;
    I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = b; I[this.ni++] = a; I[this.ni++] = d; I[this.ni++] = c;
  }

  /** triangle visible from both sides (pennants) */
  tri2(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
    this.grow(3, 6);
    const a = this.vert(ax, ay, az), b = this.vert(bx, by, bz), c = this.vert(cx, cy, cz);
    const I = this.idx;
    I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = b;
  }

  /**
   * Box given by an origin, two horizontal unit axes (ux,uz) "along" and (vx,vz) "out", and extents.
   * faces: bit 1 = -along end, 2 = +along end, 4 = back (at out = o0), 8 = front (out = o1), 16 = bottom, 32 = top
   */
  obox(ox: number, oz: number, ux: number, uz: number, vx: number, vz: number, a0: number, a1: number, o0: number, o1: number, y0: number, y1: number, faces = 63) {
    this.grow(8, 36);
    const X = (a: number, o: number) => ox + ux * a + vx * o, Z = (a: number, o: number) => oz + uz * a + vz * o;
    const x00 = X(a0, o0), z00 = Z(a0, o0), x10 = X(a1, o0), z10 = Z(a1, o0), x11 = X(a1, o1), z11 = Z(a1, o1), x01 = X(a0, o1), z01 = Z(a0, o1);
    // bottom ring then top ring: 00, 10, 11, 01
    const k = this.vert(x00, y0, z00); this.vert(x10, y0, z10); this.vert(x11, y0, z11); this.vert(x01, y0, z01);
    this.vert(x00, y1, z00); this.vert(x10, y1, z10); this.vert(x11, y1, z11); this.vert(x01, y1, z01);
    if (faces & 8) this.face(k + 3, k + 2, k + 6, k + 7, vx, 0, vz);
    if (faces & 4) this.face(k, k + 1, k + 5, k + 4, -vx, 0, -vz);
    if (faces & 1) this.face(k, k + 3, k + 7, k + 4, -ux, 0, -uz);
    if (faces & 2) this.face(k + 1, k + 2, k + 6, k + 5, ux, 0, uz);
    if (faces & 32) this.face(k + 4, k + 5, k + 6, k + 7, 0, 1, 0);
    if (faces & 16) this.face(k, k + 1, k + 2, k + 3, 0, -1, 0);
  }

  /** box centred at (cx, cz), rotated by yaw, from y0 to y1 */
  box(cx: number, cz: number, sx: number, sz: number, y0: number, y1: number, yaw = 0, faces = 63) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.obox(cx, cz, c, -s, s, c, -sx / 2, sx / 2, -sz / 2, sz / 2, y0, y1, faces);
  }

  /** vertical cylinder / frustum. cap: 0 none, 1 flat top, 2 domed top */
  cyl(cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, seg = 8, cap = 1) {
    this.grow(seg * 2 + 1, seg * 9);
    const base = this.n;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      this.vert(cx + ca * r0, y0, cz + sa * r0);
      this.vert(cx + ca * r1, y1, cz + sa * r1);
    }
    const I = this.idx;
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2, b = a + 1, c = base + ((i + 1) % seg) * 2, d = c + 1;
      I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; I[this.ni++] = c; I[this.ni++] = b; I[this.ni++] = d;
    }
    if (cap) {
      const c0 = this.vert(cx, cap === 2 ? y1 + r1 * 0.3 : y1, cz);
      for (let i = 0; i < seg; i++) { I[this.ni++] = c0; I[this.ni++] = base + ((i + 1) % seg) * 2 + 1; I[this.ni++] = base + i * 2 + 1; }
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, this.n * 3), 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.c.slice(0, this.n * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(this.idx.slice(0, this.ni), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

export class SignBuf {
  p: number[] = [];
  nr: number[] = [];
  uv: number[] = [];
  glow: number[] = [];
  idx: number[] = [];
  n = 0;

  /** quad on a wall: bottom-left corner (x, y, z), along unit dir (dx, dz), width w, height h, facing (nx, nz); atlas rect u0 v0 u1 v1 */
  quad(x: number, y: number, z: number, dx: number, dz: number, w: number, h: number, nx: number, nz: number, u0: number, v0: number, u1: number, v1: number, glow: number) {
    const b = this.n;
    this.p.push(x, y, z, x + dx * w, y, z + dz * w, x + dx * w, y + h, z + dz * w, x, y + h, z);
    for (let i = 0; i < 4; i++) { this.nr.push(nx, 0, nz); this.glow.push(glow); }
    // seen from outside, "along" may run right-to-left: flip u so text reads correctly
    const cross = dx * nz - dz * nx; // > 0: along runs to the viewer's right
    if (cross > 0) this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1); else this.uv.push(u1, v0, u0, v0, u0, v1, u1, v1);
    if (cross > 0) this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); else this.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    this.n += 4;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
