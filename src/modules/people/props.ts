// Static street furniture of the people module: vendor carts and stalls, book rows, the cobbler's umbrella,
// balloons, stumps, resting cows and dogs. Everything is merged into one vertex-coloured mesh per ~260 m tile.
import * as THREE from 'three';

const TILE = 260;
interface Buf { pos: number[]; nrm: number[]; col: number[]; uv: number[]; idx: number[]; cx: number; cz: number }

const SIGNS = [
  ['VADA PAV', '#b3261e', '#fff3c4'], ['CHAI', '#f2d16b', '#5a1f10'], ['NARIYAL PANI', '#1f6b3a', '#f4f0d8'], ['BHEL PURI', '#c2410c', '#fff7d6'],
  ['GANNA RAS', '#2f7d32', '#ffe98a'], ['FRESH FRUIT', '#f4f0e0', '#a01818'], ['BOOKS', '#1f3f7a', '#f4f0e0'], ['NEWS', '#f4f0e0', '#1a1a1a'],
  ['SHOE REPAIR', '#3a2a1a', '#f2d16b'], ['PANI PURI', '#d9a21b', '#5a1010'], ['SANDWICH', '#f4f0e0', '#1f5f3a'], ['COLD DRINKS', '#1f6f9a', '#f4f4f4'],
  ['वडा पाव', '#f2d16b', '#a01818'], ['चाय', '#b3261e', '#fff3c4'], ['भेल पुरी', '#f4f0e0', '#c2410c'], ['DOSA', '#5a1f10', '#f2d16b'],
] as const;
export const SIGN = { VADA: 0, CHAI: 1, COCONUT: 2, BHEL: 3, CANE: 4, FRUIT: 5, BOOKS: 6, NEWS: 7, COBBLER: 8, PANI: 9, SANDWICH: 10, COLD: 11, VADA_HI: 12, CHAI_HI: 13, BHEL_HI: 14, DOSA: 15 } as const;

function makeAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  // 4 x 4 sign cells of 256 x 96 in the top 384 rows; the bottom strip stays white for untextured geometry
  SIGNS.forEach((s, i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 96;
    g.fillStyle = s[1];
    g.fillRect(x, y, 256, 96);
    // hand-painted board: uneven wash, a border line, slightly wobbly lettering
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},0.035)`; g.fillRect(x + ((k * 53) % 256), y, 14 + (k % 5) * 9, 96); }
    g.strokeStyle = s[2]; g.lineWidth = 3; g.globalAlpha = 0.8;
    g.strokeRect(x + 7, y + 7, 242, 82);
    g.globalAlpha = 1;
    g.fillStyle = s[2];
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 50;
    g.font = `bold ${size}px "Arial Narrow", "Noto Sans Devanagari", "Nirmala UI", Arial, sans-serif`;
    while (g.measureText(s[0]).width > 222 && size > 18) { size -= 2; g.font = `bold ${size}px "Arial Narrow", "Noto Sans Devanagari", "Nirmala UI", Arial, sans-serif`; }
    g.fillText(s[0], x + 128, y + 50);
    // grime along the bottom edge
    const gr = g.createLinearGradient(0, y + 60, 0, y + 96);
    gr.addColorStop(0, 'rgba(40,30,20,0)'); gr.addColorStop(1, 'rgba(40,30,20,0.28)');
    g.fillStyle = gr; g.fillRect(x, y + 60, 256, 36);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const WHITE_U = 0.5, WHITE_V = 0.06; // inside the white strip (v is measured from the bottom)
const _c = new THREE.Color();

/** Accumulates world-space primitives into tiles. Set a placement with `at`, then add primitives in local coords (+Z = front). */
export class PropBuilder {
  private tiles = new Map<number, Buf>();
  private cur!: Buf;
  private ox = 0; private oy = 0; private oz = 0; private cs = 1; private sn = 0;
  private jit = 1;
  private seed = 12345;
  tris = 0;

  private rnd(): number { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0; return (this.seed >>> 0) / 4294967296; }

  /** local frame: origin at (x, y, z), local +Z pointing along `heading` */
  at(x: number, y: number, z: number, heading: number): this {
    const k = (Math.floor(x / TILE) + 64) * 256 + Math.floor(z / TILE) + 64;
    let b = this.tiles.get(k);
    if (!b) this.tiles.set(k, (b = { pos: [], nrm: [], col: [], uv: [], idx: [], cx: (Math.floor(x / TILE) + 0.5) * TILE, cz: (Math.floor(z / TILE) + 0.5) * TILE }));
    this.cur = b;
    this.ox = x; this.oy = y; this.oz = z; this.cs = Math.cos(heading); this.sn = Math.sin(heading);
    return this;
  }

  private v(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, u = WHITE_U, vv = WHITE_V): number {
    const c = this.cur, cs = this.cs, sn = this.sn;
    const i = c.pos.length / 3;
    c.pos.push(this.ox + x * cs + z * sn, this.oy + y, this.oz - x * sn + z * cs);
    c.nrm.push(nx * cs + nz * sn, ny, -nx * sn + nz * cs);
    c.col.push(r, g, b); c.uv.push(u, vv);
    return i;
  }

  private color(hex: number, vary = 0.07): void {
    _c.setHex(hex);
    this.jit = 1 + (this.rnd() - 0.5) * 2 * vary;
    _c.multiplyScalar(this.jit);
  }

  /** box centred at (cx, cy, cz) with half sizes, optionally yawed by `ry` about its own centre */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, hex: number, ry = 0): this {
    this.color(hex);
    const r = _c.r, g = _c.g, b = _c.b;
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (x: number, y: number, z: number, nx: number, ny: number, nz: number) =>
      this.v(cx + x * c + z * s, cy + y, cz - x * s + z * c, nx * c + nz * s, ny, -nx * s + nz * c, r * (ny < -0.5 ? 0.6 : 1), g * (ny < -0.5 ? 0.6 : 1), b * (ny < -0.5 ? 0.6 : 1));
    const face = (nx: number, ny: number, nz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      const i0 = P((nx - ax - bx) * hx, (ny - ay - by) * hy, (nz - az - bz) * hz, nx, ny, nz);
      P((nx + ax - bx) * hx, (ny + ay - by) * hy, (nz + az - bz) * hz, nx, ny, nz);
      P((nx + ax + bx) * hx, (ny + ay + by) * hy, (nz + az + bz) * hz, nx, ny, nz);
      P((nx - ax + bx) * hx, (ny - ay + by) * hy, (nz - az + bz) * hz, nx, ny, nz);
      this.cur.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
      this.tris += 2;
    };
    face(1, 0, 0, 0, 1, 0, 0, 0, 1); face(-1, 0, 0, 0, 0, 1, 0, 1, 0); face(0, 1, 0, 0, 0, 1, 1, 0, 0);
    face(0, -1, 0, 1, 0, 0, 0, 0, 1); face(0, 0, 1, 1, 0, 0, 0, 1, 0); face(0, 0, -1, 0, 1, 0, 1, 0, 0);
    return this;
  }

  /** cylinder / cone / barrel along an axis, from `a` to `a + len` on that axis */
  cyl(cx: number, cy: number, cz: number, r0: number, r1: number, len: number, hex: number, sides = 8, axis: 'x' | 'y' | 'z' = 'y', caps = true): this {
    this.color(hex);
    const r = _c.r, g = _c.g, b = _c.b;
    const map = (a: number, u: number, w: number): [number, number, number] => axis === 'y' ? [u, a, w] : axis === 'x' ? [a, u, w] : [u, w, a];
    const base = this.cur.pos.length / 3;
    const slope = (r0 - r1) / (len || 1);
    for (let k = 0; k < 2; k++) {
      const rad = k ? r1 : r0, a = k ? len : 0;
      for (let j = 0; j < sides; j++) {
        const t = (j / sides) * Math.PI * 2, cu = Math.cos(t), sw = Math.sin(t);
        const p = map(a, cu * rad, sw * rad), n = map(slope, cu, sw);
        const nl = Math.hypot(n[0], n[1], n[2]) || 1;
        this.v(cx + p[0], cy + p[1], cz + p[2], n[0] / nl, n[1] / nl, n[2] / nl, r, g, b);
      }
    }
    // winding: for axis y, (u, w) = (x, z) runs clockwise seen from above, so flip
    const flip = axis === 'y';
    for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides, a = base + j, bq = base + j2, c = base + sides + j, d = base + sides + j2;
      if (flip) this.cur.idx.push(a, c, bq, bq, c, d); else this.cur.idx.push(a, bq, c, bq, d, c);
      this.tris += 2;
    }
    if (caps) {
      for (let k = 0; k < 2; k++) {
        const rad = k ? r1 : r0;
        if (rad < 1e-4) continue;
        const a = k ? len : 0, nn = map(k ? 1 : -1, 0, 0);
        const sh = k ? 1 : 0.7;
        const ci = this.v(cx + map(a, 0, 0)[0], cy + map(a, 0, 0)[1], cz + map(a, 0, 0)[2], nn[0], nn[1], nn[2], r * sh, g * sh, b * sh);
        const ring: number[] = [];
        for (let j = 0; j < sides; j++) {
          const t = (j / sides) * Math.PI * 2, p = map(a, Math.cos(t) * rad, Math.sin(t) * rad);
          ring.push(this.v(cx + p[0], cy + p[1], cz + p[2], nn[0], nn[1], nn[2], r * sh, g * sh, b * sh));
        }
        for (let j = 0; j < sides; j++) {
          const p = ring[j], q = ring[(j + 1) % sides];
          if ((k === 1) === flip) this.cur.idx.push(ci, q, p); else this.cur.idx.push(ci, p, q);
          this.tris++;
        }
      }
    }
    return this;
  }

  /** low-poly ellipsoid */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, hex: number, seg = 6, rings = 4, vary = 0.08): this {
    this.color(hex, vary);
    const r = _c.r, g = _c.g, b = _c.b;
    const base = this.cur.pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const ph = (i / rings) * Math.PI, sp = Math.sin(ph), cp = Math.cos(ph);
      for (let j = 0; j < seg; j++) {
        const th = (j / seg) * Math.PI * 2, nx = sp * Math.cos(th), nz = sp * Math.sin(th);
        const sh = 0.78 + 0.22 * (cp * 0.5 + 0.5);
        this.v(cx + nx * rx, cy + cp * ry, cz + nz * rz, nx, cp, nz, r * sh, g * sh, b * sh);
      }
    }
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < seg; j++) {
        const j2 = (j + 1) % seg, a = base + i * seg + j, bq = base + i * seg + j2, c = base + (i + 1) * seg + j, d = base + (i + 1) * seg + j2;
        if (i > 0) { this.cur.idx.push(a, bq, c); this.tris++; }
        if (i < rings - 1) { this.cur.idx.push(bq, d, c); this.tris++; }
      }
    return this;
  }

  /** flat quad through four local points (counter-clockwise seen from its front); `sign` maps a board from the atlas */
  quad(p: number[][], hex: number, sign = -1, twoSided = false): this {
    this.color(sign >= 0 ? 0xffffff : hex, sign >= 0 ? 0 : 0.07);
    const r = _c.r, g = _c.g, b = _c.b;
    const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2];
    let vx = p[3][0] - p[0][0], vy = p[3][1] - p[0][1], vz = p[3][2] - p[0][2];
    if (vx * vx + vy * vy + vz * vz < 1e-8) { vx = p[2][0] - p[0][0]; vy = p[2][1] - p[0][1]; vz = p[2][2] - p[0][2]; }
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    let uvs = [[WHITE_U, WHITE_V], [WHITE_U, WHITE_V], [WHITE_U, WHITE_V], [WHITE_U, WHITE_V]];
    if (sign >= 0) {
      const u0 = (sign % 4) * 0.25 + 0.004, u1 = u0 + 0.25 - 0.008, v1 = 1 - Math.floor(sign / 4) * (96 / 512) - 0.004, v0 = v1 - 96 / 512 + 0.008;
      uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    }
    const i0 = this.cur.pos.length / 3;
    for (let k = 0; k < 4; k++) this.v(p[k][0], p[k][1], p[k][2], nx, ny, nz, r, g, b, uvs[k][0], uvs[k][1]);
    this.cur.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    this.tris += 2;
    if (twoSided) {
      const j0 = this.cur.pos.length / 3;
      const back = sign >= 0 ? [[WHITE_U, WHITE_V], [WHITE_U, WHITE_V], [WHITE_U, WHITE_V], [WHITE_U, WHITE_V]] : uvs;
      const k2 = sign >= 0 ? 0.55 : 0.8;
      for (let k = 0; k < 4; k++) this.v(p[k][0], p[k][1], p[k][2], -nx, -ny, -nz, r * k2, g * k2, b * k2, back[k][0], back[k][1]);
      this.cur.idx.push(j0, j0 + 2, j0 + 1, j0, j0 + 3, j0 + 2);
      this.tris += 2;
    }
    return this;
  }

  /** a painted board standing in the local XY plane, facing +Z (and readable from behind as a blank board) */
  board(cx: number, cy: number, cz: number, w: number, h: number, sign: number): this {
    return this.quad([[cx - w / 2, cy - h / 2, cz], [cx + w / 2, cy - h / 2, cz], [cx + w / 2, cy + h / 2, cz], [cx - w / 2, cy + h / 2, cz]], 0xffffff, sign, true);
  }

  /** single flat triangle (counter-clockwise seen from its front) */
  tri(a: number[], b: number[], c: number[], hex: number, twoSided = false, under = 0.6): this {
    this.color(hex);
    const r = _c.r, g = _c.g, bl = _c.b;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const i0 = this.cur.pos.length / 3;
    for (const p of [a, b, c]) this.v(p[0], p[1], p[2], nx, ny, nz, r, g, bl);
    this.cur.idx.push(i0, i0 + 1, i0 + 2);
    this.tris++;
    if (twoSided) {
      const j0 = this.cur.pos.length / 3;
      for (const p of [a, b, c]) this.v(p[0], p[1], p[2], -nx, -ny, -nz, r * under, g * under, bl * under);
      this.cur.idx.push(j0, j0 + 2, j0 + 1);
      this.tris++;
    }
    return this;
  }

  /**
   * Free-form smooth-shaded patch: vertices as [x, y, z, nx, ny, nz, shade?], triangles as index triples.
   * `speckle` varies the colour from vertex to vertex (a heap of loose things rather than one solid).
   */
  patch(verts: number[][], idx: number[], hex: number, speckle = 0): this {
    this.color(hex);
    const r = _c.r, g = _c.g, b = _c.b, base = this.cur.pos.length / 3;
    for (const q of verts) { const k = (q[6] ?? 1) * (1 + (this.rnd() - 0.5) * 2 * speckle); this.v(q[0], q[1], q[2], q[3], q[4], q[5], r * k, g * k, b * k); }
    for (const i of idx) this.cur.idx.push(base + i);
    this.tris += idx.length / 3;
    return this;
  }

  /** Runs `fn` against an empty buffer at the origin and returns what it drew (for models that are placed many times). */
  capture(fn: (p: PropBuilder) => void): Template {
    const keep = this.cur, tris = this.tris;
    const buf: Buf = { pos: [], nrm: [], col: [], uv: [], idx: [], cx: 0, cz: 0 };
    this.cur = buf; this.ox = this.oy = this.oz = 0; this.cs = 1; this.sn = 0;
    fn(this);
    this.cur = keep; this.tris = tris;
    return { pos: new Float32Array(buf.pos), nrm: new Float32Array(buf.nrm), col: new Float32Array(buf.col), uv: new Float32Array(buf.uv), idx: new Uint32Array(buf.idx) };
  }

  build(scene: THREE.Scene): PropTiles {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: makeAtlas(), roughness: 0.82, metalness: 0.02 });
    const meshes: THREE.Mesh[] = [], centres: number[] = [];
    const group = new THREE.Group();
    group.name = 'people-props';
    for (const b of this.tiles.values()) {
      if (!b.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setIndex(b.idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
      meshes.push(m); centres.push(b.cx, b.cz);
    }
    scene.add(group);
    this.tiles.clear();
    return { group, meshes, centres, mat };
  }
}

/** a model captured in its own frame (see PropBuilder.capture) */
export interface Template { pos: Float32Array; nrm: Float32Array; col: Float32Array; uv: Float32Array; idx: Uint32Array }

export interface PropTiles { group: THREE.Group; meshes: THREE.Mesh[]; centres: number[]; mat: THREE.MeshStandardMaterial }

// ------------------------------------------------------------------------------------------------ models
// All models: local +Z is the customer side, X runs along the counter, y = 0 is the pavement.

const WOOD = 0x7a5a38, WOOD_D = 0x5a4028, STEEL = 0xb9bcc0, TYRE = 0x1c1c1e, ALU = 0xc9ccd0, CLOTH_R = 0xa8261e, CANE = 0xb9955a;

function wheel(p: PropBuilder, x: number, z: number, r = 0.3): void {
  p.cyl(x - 0.025, r, z, r, r, 0.05, TYRE, 10, 'x');
  p.cyl(x - 0.032, r, z, r * 0.72, r * 0.72, 0.064, 0x8a8d90, 8, 'x');
  p.cyl(x - 0.04, r, z, 0.045, 0.045, 0.08, 0x3a3a3c, 6, 'x');
}

/** flat four-wheeled handcart (thela): deck top at y = h */
function thela(p: PropBuilder, L: number, W: number, h = 0.82, deck = WOOD): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(p, sx * (L / 2 - 0.22), sz * (W / 2 + 0.03), 0.31);
  p.box(0, h - 0.035, 0, L / 2, 0.035, W / 2, deck);
  p.box(0, h - 0.12, 0, L / 2 - 0.05, 0.05, W / 2 - 0.06, WOOD_D);
  for (const sx of [-1, 1]) p.box(sx * (L / 2 - 0.22), 0.5, 0, 0.025, 0.2, W / 2, 0x3a3a3c);
  // push bar
  p.box(-L / 2 - 0.16, h + 0.06, 0, 0.02, 0.02, W / 2 - 0.05, 0x4a4a4c);
  for (const sz of [-1, 1]) p.box(-L / 2 - 0.08, h + 0.02, sz * (W / 2 - 0.06), 0.09, 0.018, 0.018, 0x4a4a4c);
}

function canopy(p: PropBuilder, L: number, W: number, y0: number, y1: number, c1: number, c2: number, stripes = 6): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(sx * (L / 2 - 0.04), (y0 + y1) / 2, sz * (W / 2 - 0.04), 0.018, (y1 - y0) / 2, 0.018, 0x5a5a5c);
  const w = L / stripes;
  for (let i = 0; i < stripes; i++) p.box(-L / 2 + w * (i + 0.5), y1 + 0.02, 0.06, w / 2, 0.018, W / 2 + 0.16, i % 2 ? c1 : c2);
  // front valance
  for (let i = 0; i < stripes; i++) p.box(-L / 2 + w * (i + 0.5), y1 - 0.07, W / 2 + 0.215, w / 2, 0.085, 0.008, i % 2 ? c2 : c1);
}

function glassCase(p: PropBuilder, cx: number, y: number, cz: number, hx: number, hy: number, hz: number): void {
  // no transparency: pale panes inside a dark frame read as glass at street distance
  p.box(cx, y + hy, cz, hx, hy, hz, 0xc4d4d6);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(cx + sx * hx, y + hy, cz + sz * hz, 0.012, hy + 0.008, 0.012, 0x3a3a3c);
  p.box(cx, y + hy * 2, cz, hx + 0.012, 0.01, hz + 0.012, 0x3a3a3c);
}

function heap(p: PropBuilder, cx: number, y: number, cz: number, rx: number, rz: number, n: number, r: number, hex: number[], seed: number): void {
  // items piled in shrinking rings
  let k = 0, layer = 0;
  while (k < n) {
    const ring = Math.max(1, Math.round(((rx + rz) * Math.PI * (1 - layer * 0.28)) / (r * 2.1)));
    const fr = 1 - layer * 0.3;
    if (fr <= 0.05) { p.blob(cx, y + r + layer * r * 1.45, cz, r, r, r, hex[(seed + k) % hex.length], 5, 3, 0.16); break; }
    for (let j = 0; j < ring && k < n; j++, k++) {
      const a = (j / ring) * Math.PI * 2 + layer * 0.7 + seed;
      p.blob(cx + Math.cos(a) * rx * fr * 0.8, y + r + layer * r * 1.45, cz + Math.sin(a) * rz * fr * 0.8, r, r * 0.95, r, hex[(seed + k * 7) % hex.length], 5, 3, 0.16);
    }
    if (layer === 0 && n > ring * 2) { p.blob(cx, y + r, cz, r, r, r, hex[seed % hex.length], 5, 3, 0.16); k++; }
    layer++;
  }
}

export function vadaPav(p: PropBuilder, hindi: boolean): void {
  thela(p, 1.6, 0.85, 0.84, 0x8a8f94);
  glassCase(p, 0.38, 0.84, 0.05, 0.36, 0.2, 0.3);
  heap(p, 0.38, 0.85, 0.05, 0.26, 0.2, 14, 0.055, [0xb8862e, 0xa9772a, 0xc4953a], 2);
  // stove and kadhai
  p.box(-0.42, 0.93, -0.05, 0.22, 0.09, 0.22, 0x3a3a3c);
  p.cyl(-0.42, 1.02, -0.05, 0.2, 0.3, 0.12, 0x1a1a1b, 10);
  p.cyl(-0.42, 1.125, -0.05, 0.27, 0.27, 0.012, 0x6a5020, 10);
  // pav stacks and a steel plate
  for (let i = 0; i < 3; i++) p.box(-0.02 + i * 0.01, 0.9 + i * 0.055, 0.25, 0.09, 0.026, 0.09, 0xe6d3a4);
  p.cyl(-0.05, 0.842, -0.26, 0.13, 0.13, 0.015, STEEL, 10);
  p.box(0, 2.0, 0.44, 0.8, 0.03, 0.02, 0x4a4a4c);
  p.board(0, 1.98, 0.47, 1.45, 0.42, hindi ? SIGN.VADA_HI : SIGN.VADA);
  for (const sx of [-1, 1]) p.box(sx * 0.76, 1.42, 0.41, 0.016, 0.58, 0.016, 0x4a4a4c);
}

export function chai(p: PropBuilder, hindi: boolean): void {
  // a tin-topped table with a skirt
  p.box(0, 0.42, 0, 0.55, 0.4, 0.33, 0x35506a);
  p.box(0, 0.84, 0, 0.6, 0.02, 0.37, ALU);
  p.box(-0.3, 0.93, 0, 0.16, 0.07, 0.16, 0x2a2a2c);
  // kettle
  p.cyl(-0.3, 1.0, 0, 0.13, 0.1, 0.2, ALU, 8);
  p.cyl(-0.3, 1.2, 0, 0.1, 0.02, 0.05, ALU, 8);
  p.box(-0.14, 1.1, 0, 0.06, 0.012, 0.012, ALU, 0);
  // glasses in a wire carrier, biscuit jars
  for (let i = 0; i < 6; i++) p.cyl(0.12 + (i % 3) * 0.075, 0.86, 0.14 + Math.floor(i / 3) * 0.075, 0.028, 0.034, 0.085, i % 2 ? 0x8a5a2a : 0xd8dcdc, 6);
  for (let i = 0; i < 3; i++) { p.cyl(0.12 + i * 0.16, 0.86, -0.18, 0.065, 0.065, 0.2, [0xc89a4a, 0xa8743a, 0xd8b878][i], 8); p.cyl(0.12 + i * 0.16, 1.06, -0.18, 0.068, 0.068, 0.025, 0xa02a1e, 8); }
  p.board(0, 0.45, 0.335, 0.95, 0.36, hindi ? SIGN.CHAI_HI : SIGN.CHAI);
  // a bench for customers
  p.box(1.15, 0.42, 0.1, 0.1, 0.02, 0.45, WOOD);
  for (const sz of [-1, 1]) p.box(1.15, 0.2, 0.1 + sz * 0.38, 0.08, 0.2, 0.02, WOOD_D);
}

export function coconut(p: PropBuilder): void {
  thela(p, 1.7, 0.9, 0.8);
  const greens = [0x5f8a32, 0x6f9a3a, 0x4f7a2c, 0x7a9a3a, 0x8a963a];
  heap(p, 0.1, 0.8, 0, 0.62, 0.36, 34, 0.105, greens, 1);
  // a few opened ones with straws, and the husk pile underneath
  for (let i = 0; i < 3; i++) { p.blob(-0.66, 0.9, -0.22 + i * 0.22, 0.1, 0.1, 0.1, 0x6f9a3a, 5, 3); p.cyl(-0.66, 0.98, -0.22 + i * 0.22, 0.045, 0.045, 0.02, 0xe8e2d0, 6); }
  heap(p, 0.25, 0.0, -0.75, 0.35, 0.22, 8, 0.1, [0x8a8a4a, 0x9a8a5a, 0x7a7a3a], 3);
  p.board(0, 0.47, 0.458, 1.15, 0.32, SIGN.COCONUT);
}

export function bhel(p: PropBuilder, sign: number): void {
  // cart on two big wheels with a red skirt and a striped canopy
  for (const sx of [-1, 1]) wheel(p, sx * 0.62, 0, 0.36);
  p.box(0, 0.55, 0, 0.58, 0.3, 0.36, CLOTH_R);
  p.box(0, 0.87, 0, 0.64, 0.025, 0.4, STEEL);
  glassCase(p, -0.2, 0.895, -0.02, 0.36, 0.17, 0.3);
  p.cyl(-0.2, 0.9, -0.02, 0.26, 0.02, 0.26, 0xe8dcb4, 8); // heap of puffed rice
  for (let i = 0; i < 4; i++) p.cyl(0.3 + (i % 2) * 0.17, 0.895, -0.14 + Math.floor(i / 2) * 0.2, 0.07, 0.07, 0.1, STEEL, 8);
  heap(p, 0.38, 0.9, 0.27, 0.1, 0.06, 5, 0.04, [0xb02a1e, 0xe8e4d8, 0x4a7a2a], 5);
  canopy(p, 1.28, 0.8, 0.88, 2.02, 0xb3261e, 0xe9d9a8);
  p.board(0, 0.55, 0.365, 1.0, 0.36, sign);
}

export function sugarcane(p: PropBuilder): void {
  // table with the crusher: two rollers and a big hand-wheel hung with bells
  p.box(0, 0.4, 0, 0.7, 0.4, 0.38, 0x2f6a3a);
  p.box(0, 0.82, 0, 0.75, 0.02, 0.42, 0x8a8f94);
  p.box(-0.15, 1.06, 0, 0.2, 0.22, 0.17, 0x2a7a3a);
  p.cyl(-0.33, 1.1, 0.06, 0.06, 0.06, 0.36, STEEL, 8, 'x');
  p.cyl(-0.33, 1.1, -0.06, 0.06, 0.06, 0.36, STEEL, 8, 'x');
  p.cyl(-0.42, 1.1, 0, 0.42, 0.42, 0.035, 0xb3261e, 14, 'x', false);
  p.cyl(-0.425, 1.1, 0, 0.36, 0.36, 0.045, 0xe0c23a, 12, 'x');
  p.cyl(-0.43, 1.1, 0, 0.07, 0.07, 0.055, 0x3a3a3c, 6, 'x');
  // cane bundle leaning at the end, cut lengths on the table
  for (let i = 0; i < 9; i++) p.box(0.62 + (i % 3) * 0.045, 1.0, -0.28 + Math.floor(i / 3) * 0.05, 0.016, 1.0, 0.016, [0xa9a04a, 0x8f963a, 0xb8a85a][i % 3], 0.02 * i);
  for (let i = 0; i < 5; i++) p.cyl(0.18, 0.86 + (i % 2) * 0.03, -0.2 + i * 0.06, 0.018, 0.018, 0.5, 0xa9a04a, 5, 'x');
  for (let i = 0; i < 5; i++) p.cyl(0.25 + (i % 3) * 0.09, 0.84, 0.18 + Math.floor(i / 3) * 0.09, 0.034, 0.04, 0.12, 0xd8dcd0, 6);
  p.cyl(0.02, 0.84, 0.22, 0.1, 0.12, 0.2, ALU, 8);
  canopy(p, 1.5, 0.84, 0.84, 2.1, 0x2f7d32, 0xe8d98a);
  p.board(0, 0.42, 0.385, 1.2, 0.38, SIGN.CANE);
}

export function fruit(p: PropBuilder): void {
  thela(p, 1.9, 1.0, 0.8);
  p.box(0, 0.81, 0, 0.93, 0.008, 0.48, 0x3a6a8a); // plastic sheet
  heap(p, -0.62, 0.82, 0.18, 0.24, 0.2, 16, 0.048, [0xe08a1e, 0xd97a16, 0xe8981e], 1); // oranges
  heap(p, -0.1, 0.82, 0.2, 0.22, 0.2, 14, 0.05, [0xa8281e, 0xb8382a, 0x9a2018], 2); // apples
  heap(p, 0.42, 0.82, 0.2, 0.22, 0.2, 14, 0.05, [0x9aa83a, 0xa8b04a, 0x8a9a32], 4); // sweet lime
  for (let i = 0; i < 6; i++) p.blob(-0.6 + i * 0.26, 0.87, -0.22, 0.12, 0.05, 0.075, i % 3 ? 0xe0c22e : 0xd4b428, 5, 3); // banana hands
  heap(p, 0.78, 0.82, -0.18, 0.12, 0.2, 7, 0.06, [0x8a2a3a, 0x9a3242], 6); // pomegranates
  // scale
  p.box(0.74, 0.95, 0.26, 0.012, 0.13, 0.012, 0x3a3a3c);
  p.box(0.74, 1.08, 0.26, 0.16, 0.008, 0.008, 0x3a3a3c);
  for (const sx of [-1, 1]) p.cyl(0.74 + sx * 0.15, 0.92, 0.26, 0.07, 0.07, 0.012, 0x9a8a3a, 8);
}

export function flowers(p: PropBuilder): void {
  // sits on the pavement with cane baskets of marigold and strings of garlands on a frame
  const mar = [0xe08a12, 0xe8a21a, 0xd97a0e, 0xf0b428];
  for (let i = 0; i < 3; i++) {
    const x = -0.65 + i * 0.62;
    p.cyl(x, 0, 0.32, 0.24, 0.29, 0.13, CANE, 10);
    p.blob(x, 0.15, 0.32, 0.25, 0.1, 0.25, mar[i], 7, 3, 0.1);
  }
  p.cyl(0.95, 0, -0.05, 0.16, 0.19, 0.1, CANE, 8);
  p.blob(0.95, 0.12, -0.05, 0.16, 0.07, 0.16, 0xe8e0d0, 6, 3); // jasmine
  for (const sx of [-1, 1]) p.box(sx * 0.8, 0.7, -0.32, 0.015, 0.7, 0.015, WOOD_D);
  p.box(0, 1.38, -0.32, 0.82, 0.015, 0.015, WOOD_D);
  for (let i = 0; i < 9; i++) p.cyl(-0.7 + i * 0.175, 0.72 + (i % 3) * 0.06, -0.32, 0.028, 0.028, 0.66 - (i % 3) * 0.06, mar[i % 4], 5);
  p.quad([[-1.0, 0.008, -0.45], [1.25, 0.008, -0.45], [1.25, 0.008, 0.7], [-1.0, 0.008, 0.7]].reverse(), 0x4a5a7a);
}

const BOOK = [0x8a2a22, 0x22508a, 0x2a6a3a, 0xc9a23a, 0xe6e0d0, 0x5a2a6a, 0x1a1a1c, 0xc4622a, 0x2a7a8a, 0xd8d0c0, 0xa03a5a];

export function books(p: PropBuilder, seed: number, sign = true): void {
  // rows of second-hand books laid out on a sheet, higher stacks at the back
  p.quad([[-1.5, 0.008, -0.55], [1.5, 0.008, -0.55], [1.5, 0.008, 0.6], [-1.5, 0.008, 0.6]].reverse(), 0x3a4f7a);
  let k = seed;
  for (let r = 0; r < 4; r++)
    for (let i = 0; i < 11; i++) {
      k = (k * 31 + 7) % 997;
      const n = r === 0 ? 2 + (k % 6) : 1 + (k % (4 - r + 1));
      const x = -1.36 + i * 0.27, z = -0.4 + r * 0.29;
      for (let s = 0; s < n; s++) p.box(x + ((k + s) % 3) * 0.008, 0.02 + s * 0.034 + 0.017, z, 0.1, 0.017, 0.125, BOOK[(k + s * 5) % BOOK.length], ((k + s) % 5 - 2) * 0.04);
    }
  // a rack of paperbacks leaning against the wall behind
  p.box(0, 0.62, -0.68, 1.3, 0.62, 0.05, WOOD_D);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 13; i++) { k = (k * 31 + 7) % 997; p.box(-1.2 + i * 0.2, 0.18 + r * 0.3, -0.61, 0.085, 0.12, 0.012, BOOK[k % BOOK.length]); }
  if (sign) p.board(0, 1.42, -0.62, 1.2, 0.32, SIGN.BOOKS);
}

export function newsstand(p: PropBuilder, seed: number): void {
  p.box(0, 0.3, 0, 0.8, 0.02, 0.4, WOOD);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box(sx * 0.72, 0.14, sz * 0.32, 0.02, 0.14, 0.02, WOOD_D);
  let k = seed;
  for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) {
    k = (k * 31 + 7) % 997;
    p.box(-0.62 + i * 0.31, 0.33 + (k % 5) * 0.012, -0.18 + r * 0.36, 0.13, 0.012 + (k % 5) * 0.012, 0.16, i % 3 ? 0xd8d4c8 : 0xc8c4b8, ((k % 5) - 2) * 0.03);
  }
  // magazines pegged on a line behind
  for (const sx of [-1, 1]) p.box(sx * 0.82, 0.8, -0.42, 0.015, 0.8, 0.015, 0x4a4a4c);
  for (let i = 0; i < 7; i++) { k = (k * 31 + 7) % 997; p.box(-0.69 + i * 0.23, 1.3, -0.42, 0.095, 0.13, 0.004, BOOK[k % BOOK.length]); }
  for (let i = 0; i < 7; i++) { k = (k * 31 + 7) % 997; p.box(-0.69 + i * 0.23, 0.98, -0.42, 0.095, 0.13, 0.004, BOOK[k % BOOK.length]); }
  p.board(0, 1.58, -0.41, 0.9, 0.2, SIGN.NEWS);
}

export function cobbler(p: PropBuilder): void {
  // big black umbrella lashed to a pole, a tool box, a row of mended shoes
  p.cyl(-0.5, 0, -0.35, 0.02, 0.02, 2.0, 0x3a3a3c, 5);
  const ax = -0.3, ay = 2.02, az = -0.1, R = 0.95;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    const q = [[ax, ay, az], [ax + Math.cos(a1) * R, ay - 0.28, az + Math.sin(a1) * R], [ax + Math.cos(a0) * R, ay - 0.28, az + Math.sin(a0) * R], [ax, ay, az]];
    p.quad(q, i % 2 ? 0x1c1c20 : 0x24242a, -1, true);
  }
  p.box(0.25, 0.14, -0.2, 0.22, 0.14, 0.16, WOOD_D);
  p.box(0.25, 0.3, -0.2, 0.2, 0.02, 0.14, 0x2a2a2c);
  for (let i = 0; i < 7; i++) p.box(-0.55 + i * 0.16, 0.04, 0.42, 0.045, 0.04, 0.12, [0x2a1a10, 0x141414, 0x4a3020, 0x1a1a1a][i % 4], 0.1 * (i % 3));
  for (let i = 0; i < 3; i++) p.cyl(0.62, 0, 0.1 + i * 0.1, 0.035, 0.035, 0.03, [0x1a1a1a, 0x5a2a12, 0x8a8a8a][i], 6);
  p.quad([[-0.8, 0.008, -0.45], [0.8, 0.008, -0.45], [0.8, 0.008, 0.6], [-0.8, 0.008, 0.6]].reverse(), 0x5a5040);
  p.board(0.25, 0.14, -0.035, 0.42, 0.24, SIGN.COBBLER);
}

export function balloons(p: PropBuilder, seed: number): void {
  // the seller's pole with a bunch of balloons tied round the top
  p.cyl(0, 0, 0, 0.014, 0.014, 2.3, WOOD, 4);
  const cols = [0xd0261e, 0xe8b21a, 0x1f6fbf, 0x2f9a3a, 0xd8408a, 0xf0f0f0, 0xe8701a, 0x7a3ab0];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4 + seed, r = 0.18 + (i % 4) * 0.1, y = 1.75 + ((i * 7) % 9) * 0.1;
    p.blob(Math.cos(a) * r, y, Math.sin(a) * r, 0.13, 0.16, 0.13, cols[(i + seed) % cols.length], 6, 4, 0.05);
  }
}

export function bicycle(p: PropBuilder, loaded: boolean, seed: number): void {
  // parked on its stand, handlebars hung with tiffin bags; X is the bike's length
  for (const sx of [-1, 1]) { p.cyl(sx * 0.52, 0.33, -0.018, 0.33, 0.33, 0.036, TYRE, 12, 'z', false); p.cyl(sx * 0.52, 0.33, -0.02, 0.29, 0.29, 0.04, 0x9a9da0, 10, 'z'); }
  const tube = 0x2a2a2e;
  p.box(0, 0.6, 0, 0.3, 0.018, 0.018, tube); p.box(-0.1, 0.48, 0, 0.26, 0.018, 0.018, tube, 0);
  p.box(-0.28, 0.62, 0, 0.018, 0.3, 0.018, tube); p.box(0.4, 0.68, 0, 0.018, 0.36, 0.018, tube);
  p.box(-0.28, 0.94, 0, 0.11, 0.03, 0.07, 0x1a1a1a); // saddle
  p.box(0.4, 1.04, 0, 0.02, 0.02, 0.27, 0x8a8d90); // handlebar
  p.box(-0.6, 0.72, 0, 0.18, 0.012, 0.12, 0x5a5a5c); // carrier
  if (loaded) {
    const bag = [0xe6e0d0, 0x2a508a, 0xa8281e, 0x2f7a3a, 0xc9a23a, 0xb9bcc0];
    for (let i = 0; i < 8; i++) {
      const sz = i % 2 ? 1 : -1, k = (seed + i * 5) % bag.length;
      p.cyl(0.36 - Math.floor(i / 2) * 0.06, 0.58 - (i % 3) * 0.05, sz * (0.16 + (i % 3) * 0.05), 0.07, 0.07, 0.3, bag[k], 6);
    }
    for (let i = 0; i < 4; i++) p.cyl(-0.72 + (i % 2) * 0.16, 0.735, -0.06 + Math.floor(i / 2) * 0.13, 0.065, 0.065, 0.26, bag[(seed + i) % bag.length], 6);
  }
}

export function tiffinCrate(p: PropBuilder, seed: number): void {
  p.box(0, 0.06, 0, 0.9, 0.02, 0.26, WOOD);
  for (const sz of [-1, 1]) p.box(0, 0.12, sz * 0.25, 0.9, 0.06, 0.012, WOOD_D);
  for (const sx of [-1, 1]) p.box(sx * 0.89, 0.12, 0, 0.012, 0.06, 0.26, WOOD_D);
  const tin = [0xb9bcc0, 0xc9ccd0, 0xa8281e, 0x2a508a, 0xd8d2c0, 0x2f7a3a];
  for (let r = 0; r < 2; r++) for (let i = 0; i < 7; i++) p.cyl(-0.75 + i * 0.25, 0.08, (r - 0.5) * 0.24, 0.075, 0.075, 0.22 + ((seed + i + r) % 3) * 0.02, tin[(seed + i * 3 + r) % tin.length], 6);
}

export function stumps(p: PropBuilder): void {
  for (let i = -1; i <= 1; i++) p.cyl(i * 0.11, 0, 0, 0.018, 0.018, 0.71, 0xd8c8a0, 5);
  p.box(0, 0.715, 0, 0.12, 0.008, 0.01, 0xc8b890);
}

export function kitBag(p: PropBuilder, hex: number): void {
  p.box(0, 0.14, 0, 0.42, 0.14, 0.16, hex);
  p.box(0, 0.29, 0, 0.12, 0.015, 0.02, 0x1a1a1a);
}

export function cow(p: PropBuilder, hide: number, lying: boolean): void {
  // Z is the animal's length, head at +Z
  const dark = hide === 0xd9d0bc ? 0xa89e8c : 0x2a2420;
  const by = lying ? 0.33 : 0.98;
  p.blob(0, by, 0, 0.34, 0.33, 0.8, hide, 10, 6, 0.04);
  p.blob(0, by + 0.22, 0.42, 0.14, 0.16, 0.22, hide, 6, 4, 0.04); // hump
  if (hide === 0xd8cfc0) for (const sx of [-1, 1]) { p.blob(sx * 0.27, by + 0.06, 0.1 * sx, 0.1, 0.2, 0.26, 0x5a4030, 10, 4, 0.03); p.blob(sx * 0.24, by + 0.1, -0.55 + 0.1 * sx, 0.1, 0.17, 0.2, 0x5a4030, 10, 4, 0.03); }
  p.blob(0, by + 0.05, -0.55, 0.3, 0.3, 0.32, hide, 7, 4, 0.04); // haunch
  p.blob(0, by + 0.12, 0.78, 0.15, 0.2, 0.3, hide, 6, 4, 0.04); // neck
  p.blob(0, by + 0.2, 1.08, 0.12, 0.13, 0.24, hide, 8, 5, 0.04); // head
  p.blob(0, by + 0.14, 1.28, 0.085, 0.08, 0.09, dark, 5, 3); // muzzle
  for (const sx of [-1, 1]) {
    p.cyl(sx * 0.08, by + 0.3, 1.0, 0.024, 0.006, 0.2, 0xd8d0b8, 4);
    p.blob(sx * 0.17, by + 0.25, 0.98, 0.09, 0.03, 0.05, hide, 4, 3);
  }
  if (lying) {
    for (const sx of [-1, 1]) {
      p.blob(sx * 0.27, 0.08, 0.5, 0.075, 0.08, 0.3, hide, 5, 3, 0.04); // folded forelegs
      p.blob(sx * 0.27, 0.06, 0.82, 0.05, 0.05, 0.09, dark, 4, 3);
      p.blob(sx * 0.33, 0.1, -0.4, 0.1, 0.1, 0.34, hide, 5, 3, 0.04); // hind legs tucked alongside
    }
    p.cyl(0.3, 0.05, -0.8, 0.02, 0.02, 0.5, dark, 4, 'x');
  } else {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const lz = sz * 0.54 - 0.02;
      p.blob(sx * 0.2, 0.68, lz, 0.105, 0.3, sz > 0 ? 0.13 : 0.17, hide, 6, 4, 0.04); // shoulder / thigh
      p.blob(sx * 0.2, 0.3, lz + (sz > 0 ? 0 : -0.03), 0.06, 0.28, 0.07, hide, 5, 4, 0.04); // cannon
      p.blob(sx * 0.2, 0.05, lz + 0.02, 0.065, 0.055, 0.08, 0x2a2420, 5, 3); // hoof
    }
    p.blob(0, by - 0.22, 0.62, 0.07, 0.2, 0.2, hide, 5, 3, 0.04); // dewlap
    p.cyl(0, 0.42, -0.88, 0.016, 0.024, 0.72, hide, 4); // tail
    p.blob(0, 0.4, -0.88, 0.035, 0.09, 0.035, 0x2a2420, 4, 3);
  }
}

export function dogLying(p: PropBuilder, hide: number): void {
  // curled up asleep, head on paws; Z is the length
  p.blob(0, 0.13, 0, 0.17, 0.13, 0.34, hide, 6, 4, 0.06);
  p.blob(0.06, 0.12, -0.26, 0.15, 0.12, 0.17, hide, 6, 3, 0.06);
  p.blob(0.1, 0.1, 0.36, 0.085, 0.075, 0.13, hide, 5, 3, 0.06);
  p.blob(0.13, 0.085, 0.5, 0.045, 0.04, 0.06, 0x2a2420, 4, 3);
  for (const sx of [-1, 1]) p.blob(0.1 + sx * 0.07, 0.16, 0.31, 0.03, 0.045, 0.035, hide, 4, 3);
  p.box(0.16, 0.035, 0.2, 0.035, 0.035, 0.15, hide);
  p.cyl(0.14, 0.05, -0.42, 0.025, 0.012, 0.28, hide, 4, 'x');
}

/** plain parapet stand-in, used only when no other module draws the sea wall */
export function parapet(p: PropBuilder, len: number): void {
  p.box(0, 0.275, 0, 0.24, 0.275, len / 2 + 0.02, 0x9a968c);
}
