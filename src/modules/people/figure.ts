// The human figure: one merged body mesh per (build, level of detail), animated entirely in the vertex shader.
// Every vertex carries a limb id and joint weights; every instance carries a gait phase, a pose id and colours.
// Clothing shells and carried things are part of the same mesh and collapse to nothing unless the instance's
// accessory bit for them is set, so one draw call covers every outfit.
import * as THREE from 'three';

/** colour slot a vertex takes its tint from */
export const P = { Skin: 0, Hair: 1, Top: 2, Bottom: 3, Shoe: 4, Accent: 5, Fixed: 6, Sleeve: 7, LowerLeg: 8, Bag: 9 } as const;

/** accessory ids (vertex attribute); the instance bit is 1 << (id - 1) */
export const A = {
  HEM: 1, // kurta / kameez / tunic skirt down to the knee
  SARI: 2, CAP: 2, // women: sari skirt | men: white Gandhi cap
  PALLU: 3, TRAY: 3, // women: sari end over the shoulder | men: dabbawala's tiffin tray on the head
  DUPATTA: 4, PCAP: 4, // women: dupatta | men: peaked uniform cap
  HANDBAG: 5,
  BACKPACK: 6,
  UMBRELLA: 7,
  LUGGAGE: 8,
  LONGSLEEVE: 9, // flag: forearms take the top colour
  SHORTS: 10, // flag: lower legs are bare
  BUN: 11, MOUSTACHE: 11,
  PLAIT: 12, BAT: 12,
  CHILD: 13, // flag: bigger head
  SCARF: 14, // flag: hair shell takes the top colour (head scarf)
} as const;
export const bit = (id: number) => 1 << (id - 1);

/** pose ids (instance attribute iAnim.y) */
export const POSE = { Walk: 0, Sit: 1, Squat: 2, Bowl: 3, Bat: 4, Field: 5, Photo: 6, Work: 7, Eat: 8, Police: 9, Talk: 10 } as const;

/** distance covered by one full walk cycle (two steps) for a 1.70 m figure at gait 1 */
export const STRIDE = 1.3;

type V3 = [number, number, number];

class Builder {
  pos: number[] = []; nrm: number[] = []; col: number[] = []; rig: number[] = []; part: number[] = []; idx: number[] = [];
  constructor(public lod: number) {}

  private vert(p: V3, c: V3, limb: number, w: V3, part: number, acc: number): number {
    const i = this.pos.length / 3;
    this.pos.push(p[0], p[1], p[2]); this.nrm.push(0, 0, 0); this.col.push(c[0], c[1], c[2]);
    this.rig.push(limb, w[0], w[1], w[2]); this.part.push(part, acc);
    return i;
  }

  private tri(a: number, b: number, c: number) {
    const P = this.pos, N = this.nrm;
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
    const vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-14) return;
    for (const i of [a, b, c]) { N[i * 3] += nx; N[i * 3 + 1] += ny; N[i * 3 + 2] += nz; }
    this.idx.push(a, b, c);
  }

  /**
   * A tube through a list of cross-sections.
   * ring = { c: centre, r: [half-width along u, half-depth towards +v, half-depth towards -v], w: joint weights,
   *          k: highest lod that keeps the ring (default 2), u/v: frame override }
   */
  loft(rings: Ring[], o: LoftOpts): void {
    const lod = this.lod;
    const rs = rings.filter((r, i) => i === 0 || i === rings.length - 1 || (r.k ?? 2) >= lod);
    if (o.minLod !== undefined && lod > o.minLod) return;
    const sides = o.sides[lod];
    if (!sides) return;
    const col = o.col ?? [1, 1, 1], exp = 2 / (o.exp ?? 2);
    const acc = o.acc ?? 0;
    const base: number[] = [];
    const U0: V3 = o.u ?? [1, 0, 0], V0: V3 = o.v ?? [0, 0, 1];
    for (const r of rs) {
      const u = r.u ?? U0, v = r.v ?? V0;
      base.push(this.pos.length / 3);
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2 + (o.phase ?? 0);
        const ca = Math.cos(a), sa = Math.sin(a);
        const su = Math.sign(ca) * Math.pow(Math.abs(ca), exp) * r.r[0];
        const sv = Math.sign(sa) * Math.pow(Math.abs(sa), exp) * (sa >= 0 ? r.r[1] : r.r[2] ?? r.r[1]);
        const p: V3 = [r.c[0] + u[0] * su + v[0] * sv, r.c[1] + u[1] * su + v[1] * sv, r.c[2] + u[2] * su + v[2] * sv];
        const w: V3 = [r.w[0], r.w[1], r.w[2]];
        if (o.vw) o.vw(p, w);
        this.vert(p, r.col ?? col, o.limb, w, r.part ?? o.part, acc);
      }
    }
    const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const orient = (i: number): boolean => {
      const a = rs[Math.min(i, rs.length - 2)], b = rs[Math.min(i, rs.length - 2) + 1];
      const n = cross(a.u ?? U0, a.v ?? V0);
      return n[0] * (b.c[0] - a.c[0]) + n[1] * (b.c[1] - a.c[1]) + n[2] * (b.c[2] - a.c[2]) >= 0;
    };
    for (let i = 0; i < rs.length - 1; i++) {
      const fwd = orient(i);
      for (let j = 0; j < sides; j++) {
        const j2 = (j + 1) % sides;
        const a = base[i] + j, b = base[i] + j2, c = base[i + 1] + j, d = base[i + 1] + j2;
        if (fwd) { this.tri(a, b, c); this.tri(b, d, c); } else { this.tri(a, c, b); this.tri(b, c, d); }
      }
    }
    const cap = (i: number, bulge: number, start: boolean) => {
      const r = rs[i], other = rs[start ? 1 : rs.length - 2];
      let ax = r.c[0] - other.c[0], ay = r.c[1] - other.c[1], az = r.c[2] - other.c[2];
      const l = Math.hypot(ax, ay, az) || 1;
      ax /= l; ay /= l; az /= l;
      const w: V3 = [r.w[0], r.w[1], r.w[2]];
      const p: V3 = [r.c[0] + ax * bulge, r.c[1] + ay * bulge, r.c[2] + az * bulge];
      if (o.vw) o.vw(p, w);
      const cv = this.vert(p, r.col ?? col, o.limb, w, r.part ?? o.part, acc);
      const fwd = orient(start ? 0 : rs.length - 2);
      for (let j = 0; j < sides; j++) {
        const a = base[i] + j, b = base[i] + ((j + 1) % sides);
        if (fwd === start) this.tri(a, cv, b); else this.tri(a, b, cv);
      }
    };
    if (o.capA !== false) cap(0, o.bulgeA ?? 0, true);
    if (o.capB !== false) cap(rs.length - 1, o.bulgeB ?? 0, false);
  }

  /** flat strip of cloth following a path over the body: pts = { c, n: outward normal, hw: half width } */
  ribbon(pts: { c: V3; n: V3; hw: number; w: V3; k?: number }[], o: Omit<LoftOpts, 'sides'> & { thick?: number }): void {
    const th = o.thick ?? 0.006;
    const rings: Ring[] = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)].c, b = pts[Math.min(pts.length - 1, i + 1)].c;
      let s: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const sl = Math.hypot(s[0], s[1], s[2]) || 1;
      s = [s[0] / sl, s[1] / sl, s[2] / sl];
      const nl = Math.hypot(p.n[0], p.n[1], p.n[2]) || 1;
      const n: V3 = [p.n[0] / nl, p.n[1] / nl, p.n[2] / nl];
      let u: V3 = [n[1] * s[2] - n[2] * s[1], n[2] * s[0] - n[0] * s[2], n[0] * s[1] - n[1] * s[0]];
      const ul = Math.hypot(u[0], u[1], u[2]) || 1;
      u = [u[0] / ul, u[1] / ul, u[2] / ul];
      return { c: p.c, r: [p.hw, th, th], w: p.w, u, v: n, k: p.k };
    });
    this.loft(rings, { ...o, sides: [4, 4, 4] });
  }

  box(c: V3, h: V3, o: { limb: number; w: V3; part: number; col?: V3; acc?: number; minLod?: number }): void {
    if (o.minLod !== undefined && this.lod > o.minLod) return;
    const col = o.col ?? [1, 1, 1], acc = o.acc ?? 0;
    const f: [V3, V3, V3][] = [
      [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
    ];
    for (const [n, a, b] of f) {
      const v: number[] = [];
      for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        v.push(this.vert([
          c[0] + (n[0] + a[0] * sa + b[0] * sb) * h[0], c[1] + (n[1] + a[1] * sa + b[1] * sb) * h[1], c[2] + (n[2] + a[2] * sa + b[2] * sb) * h[2],
        ], col, o.limb, o.w, o.part, acc));
      }
      this.tri(v[0], v[1], v[2]); this.tri(v[0], v[2], v[3]);
    }
  }

  /** single flat polygon (fan), its own vertices so the normal is flat */
  poly(pts: V3[], o: { limb: number; w: V3; part: number; col?: V3; acc?: number; minLod?: number; twoSided?: boolean }): void {
    if (o.minLod !== undefined && this.lod > o.minLod) return;
    const mk = (list: V3[]) => {
      const v = list.map((p) => this.vert(p, o.col ?? [1, 1, 1], o.limb, o.w, o.part, o.acc ?? 0));
      for (let i = 1; i < v.length - 1; i++) this.tri(v[0], v[i], v[i + 1]);
    };
    mk(pts);
    if (o.twoSided) mk(pts.slice().reverse());
  }

  geometry(): THREE.BufferGeometry {
    const n = this.nrm;
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aRig', new THREE.Float32BufferAttribute(this.rig, 4));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 2));
    g.setIndex(this.idx);
    return g;
  }
}

interface Ring { c: V3; r: [number, number, number?]; w: V3; k?: number; u?: V3; v?: V3; col?: V3; part?: number }
interface LoftOpts {
  sides: [number, number, number]; limb: number; part: number; col?: V3; acc?: number; exp?: number; u?: V3; v?: V3;
  capA?: boolean; capB?: boolean; bulgeA?: number; bulgeB?: number; phase?: number; minLod?: number;
  vw?: (p: V3, w: V3) => void;
}

/** rig dimensions shared with the shader */
export interface RigDims { shX: number; hipX: number; armX: number }
export const RIG_M: RigDims = { shX: 0.185, hipX: 0.088, armX: 0.222 };
export const RIG_F: RigDims = { shX: 0.163, hipX: 0.09, armX: 0.198 };

const L_TORSO = 0, L_ARM_L = 1, L_ARM_R = 2, L_LEG_L = 3, L_LEG_R = 4, L_SKIRT = 5;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Builds the figure mesh. Rest pose: standing, arms hanging, facing +Z, feet on y = 0, 1.70 m tall. */
export function buildFigure(female: boolean, lod: 0 | 1 | 2): THREE.BufferGeometry {
  const b = new Builder(lod);
  const D = female ? RIG_F : RIG_M;
  const f = female;
  const chest = f ? 0.152 : 0.18, waist = f ? 0.124 : 0.148, hip = f ? 0.176 : 0.166;
  const spineW = (y: number) => ss(0.96, 1.2, y);
  const T = (y: number, rx: number, rf: number, rb: number, k?: number): Ring => ({ c: [0, y, 0], r: [rx, rf, rb], w: [spineW(y), 0, 0], k });

  // ---- pelvis / seat (bottom colour)
  b.loft([
    T(0.835, 0.05, 0.05, 0.06), T(0.875, hip - 0.02, 0.09, 0.106, 1), T(0.93, hip, 0.1, f ? 0.122 : 0.114), T(1.0, hip - 0.012, 0.1, 0.105, 1), T(1.05, waist + 0.008, 0.097, 0.094),
  ], { sides: [12, 7, 4], limb: L_TORSO, part: P.Bottom, exp: 2.4, bulgeA: 0.008, capB: false });

  // ---- shirt / blouse / kurta body (top colour)
  const hemY = f ? 0.99 : 0.93;
  b.loft([
    T(hemY, (f ? waist + 0.04 : hip + 0.012), 0.112, f ? 0.118 : 0.126), T(1.03, waist + 0.024, 0.108, 0.108, 1), T(1.1, waist + 0.012, 0.104, 0.097, 0),
    T(1.2, (waist + chest) / 2 + 0.006, f ? 0.112 : 0.107, 0.1, 1), T(1.29, chest, f ? 0.134 : 0.118, 0.106), T(1.36, chest + 0.006, f ? 0.112 : 0.108, 0.1, 0),
    T(1.415, f ? 0.125 : 0.145, 0.078, 0.088, 1), T(1.452, 0.064, 0.056, 0.064),
  ], { sides: [12, 7, 4], limb: L_TORSO, part: P.Top, exp: 2.5, capA: false });
  // open collar: a small V of skin below the throat
  if (!f) b.poly([[-0.03, 1.448, 0.058], [0, 1.385, 0.113], [0.03, 1.448, 0.058]], { limb: L_TORSO, w: [1, 0, 0], part: P.Skin, col: [0.93, 0.93, 0.93], minLod: 0 });

  // ---- neck and head (skin)
  b.loft([
    { c: [0, 1.425, -0.002], r: [0.05, 0.05, 0.054], w: [1, 0, 0] }, { c: [0, 1.5, 0.004], r: [0.047, 0.048, 0.052], w: [1, 0.55, 0] },
  ], { sides: [8, 5, 0], limb: L_TORSO, part: P.Skin, capA: false, capB: false });
  const H = (y: number, rx: number, rf: number, rb: number, k?: number, part?: number): Ring => ({ c: [0, y, 0], r: [rx, rf, rb], w: [1, 1, 0], k, part });
  const hairTop = lod === 2 ? P.Hair : undefined;
  b.loft([
    H(1.478, 0.034, 0.066, 0.012), H(1.51, 0.058, 0.08, 0.05, 1), H(1.555, 0.07, 0.088, 0.082), H(1.6, 0.074, 0.088, 0.096, 1),
    H(1.645, 0.073, 0.085, 0.098, 2, hairTop), H(1.682, 0.054, 0.06, 0.076, 1, hairTop),
  ], { sides: [10, 6, 4], limb: L_TORSO, part: P.Skin, exp: 2.2, bulgeA: 0.004, bulgeB: 0.02 });
  // hair shell, sitting back so the face shows
  {
    const R = (y: number, cz: number, rx: number, rf: number, rb: number, k?: number): Ring => ({ c: [0, y, cz], r: [rx, rf, rb], w: [1, 1, 0], k });
    const rings: Ring[] = [];
    if (f) rings.push(R(1.5, -0.05, 0.058, 0.018, 0.05, 0), R(1.54, -0.042, 0.075, 0.03, 0.068, 1));
    rings.push(R(1.575, -0.036, 0.0785, 0.03, 0.07), R(1.615, -0.02, 0.081, 0.058, 0.087, 1), R(1.655, -0.006, 0.079, 0.086, 0.099), R(1.69, -0.006, 0.059, 0.066, 0.081, 1));
    b.loft(rings, { sides: [10, 6, 0], limb: L_TORSO, part: P.Hair, exp: 2.2, bulgeA: 0, bulgeB: 0.022 });
  }
  // face: nose, eyes, brows, mouth, ears (close range only)
  {
    const o = { limb: L_TORSO, w: [1, 1, 0] as V3, minLod: 0 };
    const nb: V3 = [0, 1.612, 0.084], nt: V3 = [0, 1.566, 0.109], nl: V3 = [-0.015, 1.558, 0.084], nr: V3 = [0.015, 1.558, 0.084];
    b.poly([nb, nl, nt], { ...o, part: P.Skin, col: [0.9, 0.88, 0.88] });
    b.poly([nb, nt, nr], { ...o, part: P.Skin, col: [0.9, 0.88, 0.88] });
    b.poly([nl, nr, nt], { ...o, part: P.Skin, col: [0.62, 0.58, 0.58] });
    for (const s of [-1, 1]) {
      const q = (cx: number, cy: number, z: number, hw: number, hh: number, zo: number): V3[] =>
        [[cx - hw, cy - hh, z - (s < 0 ? zo : 0)], [cx + hw, cy - hh, z - (s > 0 ? zo : 0)], [cx + hw, cy + hh, z - (s > 0 ? zo : 0)], [cx - hw, cy + hh, z - (s < 0 ? zo : 0)]];
      b.poly(q(s * 0.031, 1.606, 0.0855, 0.0125, 0.0055, 0.006), { ...o, part: P.Fixed, col: [0.035, 0.03, 0.03] });
      b.poly(q(s * 0.031, 1.6235, 0.0855, 0.0155, 0.0035, 0.007), { ...o, part: P.Hair });
      b.box([s * 0.0755, 1.588, -0.006], [0.007, 0.021, 0.012], { ...o, part: P.Skin, col: [0.9, 0.86, 0.86] });
    }
    b.poly([[-0.019, 1.528, 0.0835], [0.019, 1.528, 0.0835], [0.019, 1.536, 0.0845], [-0.019, 1.536, 0.0845]], { ...o, part: P.Skin, col: [0.55, 0.38, 0.38] });
    if (!f) b.poly([[-0.024, 1.541, 0.0855], [0.024, 1.541, 0.0855], [0.019, 1.553, 0.0875], [-0.019, 1.553, 0.0875]], { ...o, part: P.Hair, acc: A.MOUSTACHE });
  }

  // ---- arms
  for (const s of [1, -1]) {
    const limb = s > 0 ? L_ARM_L : L_ARM_R;
    const ax = (y: number) => s * (y >= 1.1 ? D.shX + 0.004 + (D.armX - D.shX - 0.004) * ((1.39 - y) / 0.29) : D.armX + (1.1 - y) * 0.02);
    const elb = (y: number) => 1 - ss(1.07, 1.135, y);
    const R = (y: number, r: number, rz?: number, k?: number): Ring => ({ c: [ax(Math.min(y, 1.39)), y, 0], r: [r, rz ?? r * 1.06, rz ?? r * 1.06], w: [1, elb(y), 0], k });
    const slv = f ? 0.004 : 0.008;
    // sleeve (top colour) from the shoulder ball to above the elbow
    b.loft([
      { c: [s * (D.shX - 0.02), 1.425, 0], r: [0.03, 0.036, 0.036], w: [1, 0, 0] },
      { c: [s * (D.shX - 0.004), 1.39, 0], r: [0.043 + slv, 0.05 + slv, 0.05 + slv], w: [1, 0, 0] }, R(1.33, 0.044 + slv, 0.05 + slv, 1), R(1.26, 0.042 + slv, 0.047 + slv, 0), R(1.215, 0.043 + slv, 0.047 + slv),
    ], { sides: [8, 5, 3], limb, part: P.Top, bulgeA: 0.004, capB: lod < 2 });
    // bare arm or long sleeve
    b.loft([
      R(1.225, 0.04, 0.043), R(1.15, 0.038, 0.041, 0), R(1.1, 0.036, 0.04, 1), R(1.05, 0.038, 0.041, 0), R(0.98, 0.036, 0.038, 1), R(0.87, 0.026, 0.029),
    ], { sides: [8, 5, 3], limb, part: P.Sleeve, capA: false, capB: lod === 2 });
    // hand: flat, palm towards the thigh
    b.loft([
      { c: [ax(0.868), 0.868, 0], r: [0.022, 0.027, 0.027], w: [1, 1, 1] }, { c: [ax(0.8), 0.8, 0.006], r: [0.019, 0.043, 0.04], w: [1, 1, 1], k: 0 },
      { c: [ax(0.74) - s * 0.004, 0.74, 0.01], r: [0.016, 0.04, 0.036], w: [1, 1, 1] }, { c: [ax(0.68) - s * 0.01, 0.675, 0.014], r: [0.01, 0.024, 0.022], w: [1, 1, 1] },
    ], { sides: [6, 4, 0], limb, part: P.Skin, bulgeB: 0.012, capA: false });
  }

  // ---- legs
  const loose = f ? 0.016 : 0.011;
  for (const s of [1, -1]) {
    const limb = s > 0 ? L_LEG_L : L_LEG_R;
    const lx = (y: number) => s * (D.hipX - (0.9 - Math.min(0.9, y)) * 0.022);
    const kn = (y: number) => 1 - ss(0.44, 0.53, y);
    const an = (y: number) => 1 - ss(0.06, 0.12, y);
    const R = (y: number, rx: number, rf: number, rb: number, k?: number): Ring => ({ c: [lx(y), y, 0], r: [rx + loose, rf + loose, rb + loose], w: [1, kn(y), an(y)], k });
    b.loft([
      { c: [lx(0.95), 0.955, 0], r: [0.05, 0.05, 0.05], w: [1, 0, 0] },
      R(0.9, 0.076, 0.082, 0.086), R(0.8, 0.074, 0.08, 0.082, 1), R(0.66, 0.064, 0.07, 0.07, 0), R(0.54, 0.053, 0.058, 0.056, 1), R(0.5, 0.05, 0.055, 0.052),
    ], { sides: [8, 6, 4], limb, part: P.Bottom, capB: false });
    b.loft([
      R(0.5, 0.05, 0.055, 0.052), R(0.47, 0.048, 0.053, 0.05, 0), R(0.43, 0.045, 0.048, 0.05, 1), R(0.34, 0.043, 0.04, 0.056, 0), R(0.2, 0.033, 0.034, 0.04, 1), R(0.1, 0.03, 0.034, 0.036),
    ], { sides: [8, 6, 4], limb, part: P.LowerLeg, capA: false, bulgeB: 0.0 });
    // foot / shoe, lofted heel to toe
    const fx = lx(0.08);
    const F = (z: number, cy: number, rx: number, up: number, dn: number, k?: number): Ring => ({ c: [fx + s * Math.max(0, z) * 0.12, cy, z], r: [rx, up, dn], w: [1, 1, 1], k });
    b.loft([
      F(-0.072, 0.036, 0.02, 0.026, 0.03), F(-0.045, 0.046, 0.036, 0.046, 0.043, 0), F(0.0, 0.05, 0.041, 0.052, 0.047), F(0.07, 0.04, 0.045, 0.036, 0.037, 1),
      F(0.14, 0.03, 0.046, 0.026, 0.027), F(0.185, 0.022, 0.03, 0.015, 0.019, 0),
    ], { sides: [6, 5, 3], limb, part: P.Shoe, u: [1, 0, 0], v: [0, 1, 0], bulgeA: 0.012, bulgeB: 0.014, phase: Math.PI / 2 });
  }

  // ---- clothing shells ------------------------------------------------------------------------------------------
  const side = (p: V3, w: V3) => { w[1] = ss(-0.04, 0.04, p[0]); };
  const S = (y: number, rx: number, rf: number, rb: number, wh: number, wk: number, k?: number, part?: number, col?: V3): Ring =>
    ({ c: [0, y, 0], r: [rx, rf, rb], w: [wh, 0, wk], k, part, col });
  // knee-length hem of a kurta / kameez / tunic
  b.loft([
    S(1.0, hip + 0.014, 0.116, f ? 0.128 : 0.126, 0, 0), S(0.93, hip + 0.024, 0.124, 0.136, 0.3, 0, 1), S(0.8, hip + 0.03, 0.13, 0.134, 0.78, 0),
    S(0.66, hip + 0.032, 0.132, 0.13, 0.97, 0, 1), S(0.56, hip + 0.036, 0.134, 0.13, 1, 0),
  ], { sides: [12, 7, 4], limb: L_SKIRT, part: P.Top, acc: A.HEM, exp: 2.3, capA: false, vw: side });

  if (f) {
    // sari: long wrapped skirt with a border, pleats carried forward at the hem
    b.loft([
      S(1.04, waist + 0.02, 0.105, 0.104, 0, 0), S(0.95, hip + 0.016, 0.125, 0.134, 0.15, 0, 1), S(0.85, hip + 0.024, 0.132, 0.138, 0.45, 0), S(0.7, hip + 0.028, 0.136, 0.136, 0.8, 0, 1),
      S(0.5, hip + 0.03, 0.142, 0.134, 0.97, 0.3), S(0.3, hip + 0.034, 0.152, 0.134, 1, 0.66, 1), S(0.13, hip + 0.04, 0.162, 0.138, 1, 0.8),
    ], { sides: [12, 7, 4], limb: L_SKIRT, part: P.Bottom, acc: A.SARI, exp: 2.3, capA: false, capB: false, vw: side });
    b.loft([
      S(0.13, hip + 0.04, 0.162, 0.138, 1, 0.8), S(0.035, hip + 0.046, 0.168, 0.142, 1, 0.84),
    ], { sides: [12, 7, 4], limb: L_SKIRT, part: P.Accent, acc: A.SARI, exp: 2.3, capA: false, vw: side });
    // pallu: from the right hip across the chest, over the left shoulder, hanging down the back
    const sw = (y: number): V3 => [spineW(y), 0, 0];
    b.ribbon([
      { c: [-0.105, 1.0, 0.108], n: [-0.3, 0, 1], hw: 0.085, w: sw(1.0) }, { c: [-0.03, 1.16, 0.122], n: [0, 0.1, 1], hw: 0.09, w: sw(1.16), k: 1 },
      { c: [0.05, 1.29, 0.142], n: [0.1, 0.25, 1], hw: 0.085, w: sw(1.29) }, { c: [0.115, 1.395, 0.105], n: [0.2, 0.7, 0.7], hw: 0.07, w: [1, 0, 0], k: 1 },
      { c: [0.135, 1.452, 0.0], n: [0.15, 1, 0], hw: 0.06, w: [1, 0, 0] }, { c: [0.13, 1.39, -0.1], n: [0.1, 0.5, -1], hw: 0.07, w: [1, 0, 0], k: 1 },
      { c: [0.125, 1.2, -0.122], n: [0, 0, -1], hw: 0.085, w: [1, 0, 0] }, { c: [0.12, 0.95, -0.14], n: [0, 0, -1], hw: 0.095, w: [0.8, 0, 0], k: 1 },
      { c: [0.118, 0.72, -0.15], n: [0, 0, -1], hw: 0.1, w: [0.7, 0, 0] },
    ], { limb: L_TORSO, part: P.Bottom, acc: A.PALLU, thick: 0.007 });
    b.ribbon([
      { c: [0.118, 0.72, -0.151], n: [0, 0, -1], hw: 0.1, w: [0.7, 0, 0] }, { c: [0.117, 0.66, -0.153], n: [0, 0, -1], hw: 0.1, w: [0.7, 0, 0] },
    ], { limb: L_TORSO, part: P.Accent, acc: A.PALLU, thick: 0.007, minLod: 1 });
    // dupatta: both ends hanging in front, looped behind the neck
    b.ribbon([
      { c: [-0.1, 0.82, 0.118], n: [-0.1, 0, 1], hw: 0.055, w: [0.1, 0, 0] }, { c: [-0.1, 1.1, 0.112], n: [-0.1, 0, 1], hw: 0.052, w: sw(1.1), k: 1 },
      { c: [-0.098, 1.3, 0.132], n: [-0.15, 0.2, 1], hw: 0.05, w: [1, 0, 0] }, { c: [-0.1, 1.41, 0.075], n: [-0.2, 0.8, 0.6], hw: 0.045, w: [1, 0, 0], k: 1 },
      { c: [-0.085, 1.45, -0.02], n: [-0.3, 1, -0.2], hw: 0.04, w: [1, 0, 0] }, { c: [0, 1.435, -0.082], n: [0, 0.6, -1], hw: 0.04, w: [1, 0, 0] },
      { c: [0.085, 1.45, -0.02], n: [0.3, 1, -0.2], hw: 0.04, w: [1, 0, 0] }, { c: [0.1, 1.41, 0.075], n: [0.2, 0.8, 0.6], hw: 0.045, w: [1, 0, 0], k: 1 },
      { c: [0.098, 1.3, 0.132], n: [0.15, 0.2, 1], hw: 0.05, w: [1, 0, 0] }, { c: [0.1, 1.1, 0.112], n: [0.1, 0, 1], hw: 0.052, w: sw(1.1), k: 1 },
      { c: [0.1, 0.78, 0.118], n: [0.1, 0, 1], hw: 0.055, w: [0.1, 0, 0] },
    ], { limb: L_TORSO, part: P.Accent, acc: A.DUPATTA, thick: 0.007, minLod: 1 }); // (too thin to see on a far figure)
    // hair: bun, or a plait down the back
    b.loft([
      { c: [0, 1.545, -0.105], r: [0.03, 0.03, 0.03], w: [1, 1, 0] }, { c: [0, 1.575, -0.118], r: [0.046, 0.04, 0.04], w: [1, 1, 0] }, { c: [0, 1.61, -0.112], r: [0.03, 0.028, 0.028], w: [1, 1, 0] },
    ], { sides: [6, 4, 3], limb: L_TORSO, part: P.Hair, acc: A.BUN, bulgeA: 0.012, bulgeB: 0.012, minLod: 1 });
    b.loft([
      { c: [0, 1.53, -0.082], r: [0.03, 0.022, 0.022], w: [1, 0.6, 0] }, { c: [0, 1.4, -0.1], r: [0.026, 0.02, 0.02], w: [1, 0, 0], k: 1 }, { c: [0, 1.2, -0.112], r: [0.022, 0.018, 0.018], w: [1, 0, 0] },
      { c: [0, 1.07, -0.11], r: [0.014, 0.012, 0.012], w: [0.6, 0, 0] },
    ], { sides: [5, 3, 3], limb: L_TORSO, part: P.Hair, acc: A.PLAIT, bulgeB: 0.02, minLod: 1 });
    // shoulder bag on the left hip with a strap
    b.box([0.215, 0.93, 0.0], [0.045, 0.1, 0.13], { limb: L_TORSO, w: [0.25, 0, 0], part: P.Bag, acc: A.HANDBAG });
    b.ribbon([
      { c: [0.215, 1.02, 0.02], n: [1, 0, 0.2], hw: 0.012, w: [0.5, 0, 0] }, { c: [0.19, 1.3, 0.03], n: [1, 0.3, 0.2], hw: 0.012, w: [1, 0, 0] }, { c: [0.15, 1.45, 0.0], n: [0.3, 1, 0], hw: 0.012, w: [1, 0, 0] },
      { c: [0.17, 1.3, -0.06], n: [1, 0.2, -0.5], hw: 0.012, w: [1, 0, 0] }, { c: [0.215, 1.02, -0.03], n: [1, 0, -0.3], hw: 0.012, w: [0.5, 0, 0] },
    ], { limb: L_TORSO, part: P.Bag, acc: A.HANDBAG, minLod: 0, col: [0.7, 0.7, 0.7] });
  } else {
    // Gandhi cap: white, boat-shaped, pinched along the top
    b.loft([
      { c: [0, 1.652, -0.004], r: [0.079, 0.098, 0.104], w: [1, 1, 0] }, { c: [0, 1.7, -0.004], r: [0.072, 0.108, 0.11], w: [1, 1, 0], k: 1 }, { c: [0, 1.748, -0.004], r: [0.014, 0.104, 0.102], w: [1, 1, 0] },
    ], { sides: [8, 6, 4], limb: L_TORSO, part: P.Fixed, col: [0.93, 0.92, 0.88], acc: A.CAP, exp: 2.4, capA: false });
    // peaked uniform cap
    b.loft([
      { c: [0, 1.655, -0.004], r: [0.081, 0.097, 0.103], w: [1, 1, 0] }, { c: [0, 1.695, -0.004], r: [0.083, 0.1, 0.105], w: [1, 1, 0], k: 0 }, { c: [0, 1.728, -0.006], r: [0.095, 0.116, 0.112], w: [1, 1, 0] },
      { c: [0, 1.742, -0.006], r: [0.08, 0.1, 0.096], w: [1, 1, 0], k: 0 },
    ], { sides: [8, 6, 4], limb: L_TORSO, part: P.Fixed, col: [0.3, 0.26, 0.17], acc: A.PCAP, capA: false, bulgeB: 0.004 });
    b.box([0, 1.662, 0.118], [0.062, 0.005, 0.036], { limb: L_TORSO, w: [1, 1, 0], part: P.Fixed, col: [0.04, 0.04, 0.04], acc: A.PCAP, minLod: 1 });
    // dabbawala's tray: a long wooden crate of tiffin carriers balanced on the head
    const tw: V3 = [1, 0, 0];
    b.box([0, 1.772, 0.02], [0.235, 0.022, 0.86], { limb: L_TORSO, w: tw, part: P.Fixed, col: [0.5, 0.36, 0.2], acc: A.TRAY });
    if (lod < 2) {
      for (const sx of [-1, 1]) b.box([sx * 0.228, 1.81, 0.02], [0.012, 0.04, 0.86], { limb: L_TORSO, w: tw, part: P.Fixed, col: [0.44, 0.31, 0.17], acc: A.TRAY });
      for (const sz of [-1, 1]) b.box([0, 1.81, 0.02 + sz * 0.85], [0.235, 0.04, 0.012], { limb: L_TORSO, w: tw, part: P.Fixed, col: [0.44, 0.31, 0.17], acc: A.TRAY });
    }
    const tins: V3[] = [[0.74, 0.74, 0.72], [0.8, 0.8, 0.78], [0.62, 0.16, 0.12], [0.16, 0.3, 0.52], [0.82, 0.78, 0.66], [0.2, 0.42, 0.26], [0.7, 0.7, 0.7], [0.78, 0.6, 0.2]];
    if (lod === 0) {
      for (let r = 0; r < 2; r++) for (let i = 0; i < 7; i++) {
        const cx = (r - 0.5) * 0.21, cz = 0.02 + (i - 3) * 0.235 + (r ? 0.03 : -0.03), hgt = 0.2 + ((i * 7 + r * 3) % 4) * 0.022;
        const c = tins[(i * 3 + r * 5) % tins.length];
        b.loft([
          { c: [cx, 1.794, cz], r: [0.074, 0.074, 0.074], w: tw }, { c: [cx, 1.794 + hgt, cz], r: [0.074, 0.074, 0.074], w: tw }, { c: [cx, 1.794 + hgt + 0.03, cz], r: [0.03, 0.03, 0.03], w: tw },
        ], { sides: [6, 0, 0], limb: L_TORSO, part: P.Fixed, col: c, acc: A.TRAY, capA: false });
      }
    } else {
      for (let i = 0; i < (lod === 1 ? 4 : 1); i++) {
        const n = lod === 1 ? 4 : 1;
        b.box([0, 1.9, 0.02 + (i - (n - 1) / 2) * (1.64 / n)], [0.19, 0.105, 0.78 / n], { limb: L_TORSO, w: tw, part: P.Fixed, col: tins[(i * 3) % tins.length], acc: A.TRAY });
      }
    }
    // briefcase / carry bag in the right hand
    b.box([-D.armX - 0.012, 0.52, 0.01], [0.045, 0.13, 0.19], { limb: L_ARM_R, w: [1, 1, 1], part: P.Bag, acc: A.HANDBAG });
    b.box([-D.armX - 0.012, 0.665, 0.01], [0.008, 0.022, 0.06], { limb: L_ARM_R, w: [1, 1, 1], part: P.Bag, col: [0.5, 0.5, 0.5], acc: A.HANDBAG, minLod: 0 });
    // cricket bat held in the right hand
    b.box([-D.armX + 0.02, 0.42, 0.06], [0.055, 0.25, 0.018], { limb: L_ARM_R, w: [1, 1, 1], part: P.Fixed, col: [0.78, 0.66, 0.44], acc: A.BAT });
    b.box([-D.armX + 0.02, 0.73, 0.06], [0.017, 0.08, 0.017], { limb: L_ARM_R, w: [1, 1, 1], part: P.Fixed, col: [0.12, 0.12, 0.14], acc: A.BAT, minLod: 1 });
  }

  // ---- things carried by either build
  // backpack
  b.box([0, 1.22, -0.165], [0.135, 0.19, 0.07], { limb: L_TORSO, w: [1, 0, 0], part: P.Bag, acc: A.BACKPACK });
  b.box([0, 1.16, -0.242], [0.1, 0.09, 0.016], { limb: L_TORSO, w: [1, 0, 0], part: P.Bag, col: [0.72, 0.72, 0.72], acc: A.BACKPACK, minLod: 0 });
  for (const s of [-1, 1]) b.ribbon([
    { c: [s * 0.1, 1.1, -0.1], n: [s * 0.3, 0, -1], hw: 0.018, w: [1, 0, 0] }, { c: [s * 0.125, 1.2, 0.09], n: [s * 0.4, 0, 1], hw: 0.018, w: [1, 0, 0] },
    { c: [s * 0.115, 1.36, 0.1], n: [s * 0.2, 0.4, 1], hw: 0.018, w: [1, 0, 0] }, { c: [s * 0.11, 1.44, 0.0], n: [0, 1, 0], hw: 0.018, w: [1, 0, 0] }, { c: [s * 0.1, 1.38, -0.1], n: [0, 0.3, -1], hw: 0.018, w: [1, 0, 0] },
  ], { limb: L_TORSO, part: P.Bag, col: [0.6, 0.6, 0.6], acc: A.BACKPACK, minLod: 0 });
  // travel bag / suitcase carried in the right hand: marks out taxi passengers
  {
    const x = -D.armX - 0.03;
    b.box([x, 0.42, 0.0], [0.09, 0.2, 0.26], { limb: L_ARM_R, w: [1, 1, 1], part: P.Bag, acc: A.LUGGAGE });
    if (lod < 2) {
      b.box([x, 0.42, 0.0], [0.094, 0.012, 0.264], { limb: L_ARM_R, w: [1, 1, 1], part: P.Bag, col: [0.45, 0.45, 0.45], acc: A.LUGGAGE });
      b.box([x, 0.648, 0.0], [0.01, 0.03, 0.07], { limb: L_ARM_R, w: [1, 1, 1], part: P.Fixed, col: [0.08, 0.08, 0.08], acc: A.LUGGAGE });
    }
  }
  // umbrella in the left hand (monsoon)
  {
    const apex: V3 = [0.09, 2.03, 0.06], w: V3 = [1, 0, 0];
    const n = lod === 0 ? 8 : lod === 1 ? 6 : 4, rad = 0.54, drop = 0.16;
    const rim: V3[] = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; rim.push([apex[0] + Math.cos(a) * rad, apex[1] - drop, apex[2] + Math.sin(a) * rad]); }
    for (let i = 0; i < n; i++) {
      const p = rim[i], q = rim[(i + 1) % n];
      b.poly([apex, q, p], { limb: L_TORSO, w, part: P.Bag, col: i % 2 ? [0.9, 0.9, 0.9] : [1, 1, 1], acc: A.UMBRELLA });
      b.poly([apex, p, q], { limb: L_TORSO, w, part: P.Bag, col: [0.5, 0.5, 0.5], acc: A.UMBRELLA });
    }
    if (lod < 2) b.loft([
      { c: [D.armX - 0.03, 1.2, 0.235], r: [0.009, 0.009, 0.009], w }, { c: [apex[0], apex[1] + 0.03, apex[2]], r: [0.006, 0.006, 0.006], w },
    ], { sides: [3, 3, 0], limb: L_TORSO, part: P.Fixed, col: [0.25, 0.25, 0.26], acc: A.UMBRELLA });
  }
  return b.geometry();
}

// -------------------------------------------------------------------------------------------------- shader

const GLSL_PARS = /* glsl */ `
attribute vec4 aRig;
attribute vec2 aPart;
attribute vec4 iAnim;
attribute vec4 iColA;
attribute vec4 iColB;
uniform float uTime;
uniform vec3 uRig;
const float HIP_Y = 0.90, KNEE_Y = 0.485, ANKLE_Y = 0.075, LEG1 = 0.415, LEG2 = 0.41;
const float SH_Y = 1.39, EL_Y = 1.10, SPINE_Y = 1.0, NECK_Y = 1.46, BETA = 0.6;

vec3 pplUnpack(float f) {
  float r = floor(f / 65536.0); f -= r * 65536.0;
  float g = floor(f / 256.0);
  vec3 c = vec3(r, g, f - g * 256.0) / 255.0;
  return pow(c, vec3(2.2));
}
bool pplBit(int bits, int id) { return ((bits >> (id - 1)) & 1) == 1; }
void pplRotX(inout vec3 p, inout vec3 n, float py, float pz, float a) {
  float c = cos(a), s = sin(a);
  vec2 q = vec2(p.y - py, p.z - pz);
  p.y = py + q.x * c - q.y * s; p.z = pz + q.x * s + q.y * c;
  n.yz = vec2(n.y * c - n.z * s, n.y * s + n.z * c);
}
void pplRotZ(inout vec3 p, inout vec3 n, float px, float py, float a) {
  float c = cos(a), s = sin(a);
  vec2 q = vec2(p.x - px, p.y - py);
  p.x = px + q.x * c - q.y * s; p.y = py + q.x * s + q.y * c;
  n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
}
void pplRotY(inout vec3 p, inout vec3 n, float a) {
  float c = cos(a), s = sin(a);
  p.xz = vec2(p.x * c + p.z * s, -p.x * s + p.z * c);
  n.xz = vec2(n.x * c + n.z * s, -n.x * s + n.z * c);
}
// ankle path of one leg over the walk cycle: x = forward offset, y = lift, z = foot pitch
vec3 pplFoot(float u, float S, float g) {
  float k = u / BETA;
  float s = clamp((u - BETA) / (1.0 - BETA), 0.0, 1.0);
  float e = s * s * (3.0 - 2.0 * s);
  float sn = sin(3.14159265 * s);
  vec3 stance = vec3(S * (0.5 - k), 0.0, -0.7 * S * (0.5 - k));
  vec3 swing = vec3(S * (e - 0.5), (0.045 + 0.07 * g) * min(g, 1.0) * sn, mix(0.35, -0.35, s) * S + 0.3 * S * sn * (1.0 - s));
  return u < BETA ? stance : swing;
}
// two-bone leg solve: returns (thigh swing forward, knee flex) for an ankle at (fz, ankleY) below a hip at hipY
vec2 pplLegIK(float fz, float ankleY, float hipY) {
  float dy = max(hipY - ankleY, 0.02);
  float maxD = (LEG1 + LEG2) * 0.996;
  float lim = sqrt(max(maxD * maxD - fz * fz, 0.0004));
  dy = min(dy, lim);
  float d2 = fz * fz + dy * dy;
  float d = sqrt(d2);
  float ck = clamp((LEG1 * LEG1 + LEG2 * LEG2 - d2) / (2.0 * LEG1 * LEG2), -1.0, 1.0);
  float ca = clamp((LEG1 * LEG1 + d2 - LEG2 * LEG2) / (2.0 * LEG1 * d), -1.0, 1.0);
  return vec2(atan(fz / dy) + acos(ca), 3.14159265 - acos(ck));
}
`;

const GLSL_DEFORM = /* glsl */ `
vec3 pPos = position;
vec3 pNrm = normal;
{
  int limb = int(aRig.x + 0.5);
  int acc = int(aPart.y + 0.5);
  int bits = int(iColB.z + 0.5);
  if (acc > 0 && !pplBit(bits, acc)) {
    pPos = vec3(0.0);
  } else {
    float ph = iAnim.x, pose = iAnim.y, g = iAnim.z, armW = iAnim.w;
    float t = uTime + ph * 1.7;
    float py = 0.0, abd = 0.025, pitchL = 0.0, pitchR = 0.0;
    vec2 fL = vec2(0.0), fR = vec2(0.0);
    vec3 spine = vec3(0.0);
    vec2 neck = vec2(0.0);
    vec4 aL = vec4(0.0, 0.05, 0.14, 0.0), aR = vec4(0.0, 0.05, 0.14, 0.0);

    if (pose < 0.5) {
      // ---- stand / walk / run, driven by the gait amplitude
      float gg = min(g, 2.0);
      float idle = 1.0 - min(gg * 2.5, 1.0);
      float run = clamp((gg - 1.2) * 2.5, 0.0, 1.0);
      float S = BETA * ${STRIDE.toFixed(2)} * gg;
      float uL = fract(ph / 6.2831853);
      vec3 ftL = pplFoot(uL, S, gg), ftR = pplFoot(fract(uL + 0.5), S, gg);
      fL = ftL.xy; pitchL = ftL.z; fR = ftR.xy; pitchR = ftR.z;
      py = -0.028 * gg + 0.02 * gg * cos(2.0 * ph - 3.77) - 0.03 * run;
      float sw = cos(ph - 0.35);
      float amp = 0.42 * gg + 0.2 * run;
      aL.x = amp * sw; aR.x = -amp * sw;
      aL.z = 0.14 + 0.22 * gg + 0.28 * gg * max(0.0, -sw) + 1.0 * run;
      aR.z = 0.14 + 0.22 * gg + 0.28 * gg * max(0.0, sw) + 1.0 * run;
      spine.y = 0.09 * gg * sw;
      spine.x = 0.03 * gg + 0.16 * run;
      spine.z = 0.025 * gg * sin(ph) + 0.035 * idle * sin(t * 0.55);
      neck.x = idle * 0.4 * sin(t * 0.21 + ph * 3.0) - spine.y * 0.7;
      aL.x += idle * 0.04 * sin(t * 0.7); aR.x -= idle * 0.04 * sin(t * 0.6);
    } else if (pose < 1.5) {
      // ---- sitting on a ledge, feet hanging
      py = -0.80;
      float sway = sin(t * 1.1) * step(0.5, fract(ph * 3.7));
      fL = vec2(0.40 + 0.05 * sway, HIP_Y + py - 0.405 - ANKLE_Y);
      fR = vec2(0.40 - 0.05 * sway, HIP_Y + py - 0.405 - ANKLE_Y);
      abd = 0.06;
      spine.x = 0.1 + 0.05 * sin(t * 0.3);
      spine.z = 0.03 * sin(t * 0.23);
      neck.x = 0.55 * sin(t * 0.17 + ph * 5.0);
      aL = vec4(-0.5, 0.06, 0.85, 0.12); aR = vec4(-0.5, 0.06, 0.85, 0.12);
    } else if (pose < 2.5) {
      // ---- squatting on the haunches (street vendors, cobbler)
      py = -0.56;
      fL = vec2(0.1, 0.0); fR = vec2(0.1, 0.0);
      abd = 0.22;
      spine.x = 0.5 + 0.04 * sin(t * 0.7);
      neck.y = -0.35;
      neck.x = 0.3 * sin(t * 0.2);
      aL = vec4(-1.15, 0.1, 0.55 + 0.2 * sin(t * 2.3), 0.15); aR = vec4(-1.15, 0.1, 0.55 + 0.2 * sin(t * 2.3 + 2.0), 0.15);
    } else if (pose < 3.5) {
      // ---- bowler: delivery stride with the arm coming over, every few seconds
      float c = fract(uTime * 0.2 + ph * 0.159);
      float k = smoothstep(0.5, 0.62, c) * (1.0 - smoothstep(0.86, 0.96, c));
      float swing = smoothstep(0.58, 0.8, c);
      py = -0.07 * k;
      fL = vec2(0.34 * k, 0.0); fR = vec2(-0.3 * k, 0.03 * k);
      aR = vec4(6.2831853 * swing * step(c, 0.96), 0.1, 0.1, 0.0);
      aL = vec4(-2.2 * k * (1.0 - swing), 0.1, 0.2, 0.0);
      spine.x = 0.35 * swing * k; spine.y = -0.5 * k * (1.0 - swing) + 0.4 * swing * k;
    } else if (pose < 4.5) {
      // ---- batsman: stance, then a swing through the line just after the bowler lets go
      float c = fract(uTime * 0.2 + ph * 0.159);
      float hit = smoothstep(0.8, 0.88, c) * (1.0 - smoothstep(0.93, 1.0, c));
      float lift = smoothstep(0.66, 0.8, c) * (1.0 - smoothstep(0.8, 0.86, c));
      py = -0.09; abd = 0.12;
      fL = vec2(0.1 + 0.16 * hit, 0.0); fR = vec2(-0.08, 0.0);
      spine.x = 0.32 - 0.12 * hit; spine.y = -0.55 * lift + 0.9 * hit;
      aR = vec4(-0.75 - 0.5 * hit + 0.9 * lift, 0.0, 0.75 - 0.5 * hit + 0.6 * lift, 0.45);
      aL = vec4(-0.85 - 0.5 * hit + 0.5 * lift, 0.0, 0.6, 0.6);
      neck.x = 0.5;
    } else if (pose < 5.5) {
      // ---- fielder: half crouch, hands on knees, shifting about
      float up = smoothstep(0.55, 0.65, fract(uTime * 0.2 + ph * 0.11)) * (1.0 - smoothstep(0.9, 1.0, fract(uTime * 0.2 + ph * 0.11)));
      float cr = 1.0 - 0.8 * up * step(0.4, fract(ph * 2.3));
      py = -0.1 * cr; abd = 0.16;
      spine.x = 0.42 * cr; neck.y = -0.3 * cr;
      aL = vec4(-0.62 * cr, 0.12, 0.25, 0.0); aR = vec4(-0.62 * cr, 0.12, 0.25, 0.0);
      spine.z = 0.04 * sin(t * 0.8);
    } else if (pose < 6.5) {
      // ---- photographer: both hands up at the face
      aL = vec4(-1.05, 0.0, 2.0, 0.5); aR = vec4(-1.05, 0.0, 2.0, 0.5);
      spine.x = 0.06 + 0.03 * sin(t * 0.5);
      spine.z = 0.02 * sin(t * 0.4);
    } else if (pose < 7.5) {
      // ---- working at a stall: forearms out over the counter, hands busy
      spine.x = 0.14;
      aL = vec4(-0.3 + 0.12 * sin(t * 2.6), 0.08, 1.25 + 0.22 * sin(t * 3.1), 0.2);
      aR = vec4(-0.3 + 0.12 * sin(t * 2.6 + 2.4), 0.08, 1.25 + 0.22 * sin(t * 3.1 + 1.7), 0.2);
      neck.y = -0.2; neck.x = 0.25 * sin(t * 0.33);
    } else if (pose < 8.5) {
      // ---- eating / drinking: right hand to the mouth now and then
      float e = smoothstep(-0.2, 0.5, sin(t * 0.9));
      aR = mix(vec4(-0.3, 0.05, 1.3, 0.1), vec4(-0.6, 0.0, 2.25, 0.45), e);
      aL = vec4(-0.2, 0.05, 1.1, 0.15);
      spine.z = 0.03 * sin(t * 0.5);
      neck.x = 0.2 * sin(t * 0.27);
    } else if (pose < 9.5) {
      // ---- constable: standing, waving traffic on in bursts
      float c = fract(uTime * 0.13 + ph * 0.3);
      float w = smoothstep(0.1, 0.2, c) * (1.0 - smoothstep(0.55, 0.65, c));
      aR = mix(aR, vec4(-1.35 + 0.25 * sin(uTime * 5.0), 0.35, 0.5 + 0.45 * sin(uTime * 5.0), 0.0), w);
      aL = vec4(0.25, 0.1, 0.5, 0.0);
      spine.z = 0.03 * sin(t * 0.4);
      neck.x = 0.5 * sin(t * 0.3);
    } else {
      // ---- chatting: loose gestures with the left hand
      float c = smoothstep(0.1, 0.9, sin(t * 0.7));
      aL = mix(aL, vec4(-0.5 + 0.15 * sin(t * 3.0), 0.15, 1.5 + 0.2 * sin(t * 2.2), 0.0), c);
      spine.z = 0.035 * sin(t * 0.5);
      neck.x = 0.35 * sin(t * 0.4);
    }

    // ---- overlays
    if (pplBit(bits, 7)) aL = vec4(0.1, 0.02, 2.2, 0.0);                       // umbrella held up
    if (uRig.x > 0.17 && pplBit(bits, 3)) aL = vec4(-2.2, 0.2, 1.2, 0.0);      // steadying the tray on the head
    if (pplBit(bits, 5) || pplBit(bits, 8)) { aR.x *= 0.3; aR.z = 0.07; } // weight in the right hand
    if (armW > 1.0) {                                                     // startled: both hands up
      float w = min(armW - 1.0, 1.0);
      aR = mix(aR, vec4(-1.3, 0.55, 1.1, 0.0), w); aL = mix(aL, vec4(-1.1, 0.5, 1.2, 0.0), w);
      spine.x -= 0.12 * w;
    } else if (armW > 0.0) {                                              // hailing: arm up, waving
      aR = mix(aR, vec4(-2.55 + 0.1 * sin(uTime * 7.0 + ph), 0.2 + 0.22 * sin(uTime * 7.0 + ph), 0.22, 0.0), armW);
    } else if (armW < 0.0) {                                              // hand held out at traffic
      aR = mix(aR, vec4(-0.45, 1.2, 0.12, 0.0), -armW);
    }

    if (pplBit(bits, 13) && limb == 0 && aRig.z > 0.0) pPos = vec3(0.0, NECK_Y, 0.0) + (pPos - vec3(0.0, NECK_Y, 0.0)) * (1.0 + 0.17 * aRig.z);

    if (limb == 3 || limb == 4) {
      float sg = limb == 3 ? 1.0 : -1.0;
      vec2 f = limb == 3 ? fL : fR;
      vec2 th = pplLegIK(f.x, ANKLE_Y + f.y, HIP_Y + py);
      pplRotX(pPos, pNrm, ANKLE_Y, 0.0, (th.x - th.y + (limb == 3 ? pitchL : pitchR)) * aRig.w);
      pplRotX(pPos, pNrm, KNEE_Y, 0.0, th.y * aRig.z);
      pplRotX(pPos, pNrm, HIP_Y, 0.0, -th.x * aRig.y);
      pplRotZ(pPos, pNrm, sg * uRig.y, HIP_Y, sg * abd * aRig.y);
    } else if (limb == 5) {
      vec2 ta = pplLegIK(fL.x, ANKLE_Y + fL.y, HIP_Y + py);
      vec2 tb = pplLegIK(fR.x, ANKLE_Y + fR.y, HIP_Y + py);
      vec3 pl = pPos, nl = pNrm, pr = pPos, nr = pNrm;
      pplRotX(pl, nl, KNEE_Y, 0.0, ta.y * aRig.w); pplRotX(pl, nl, HIP_Y, 0.0, -ta.x * aRig.y);
      pplRotX(pr, nr, KNEE_Y, 0.0, tb.y * aRig.w); pplRotX(pr, nr, HIP_Y, 0.0, -tb.x * aRig.y);
      pPos = mix(pr, pl, aRig.z); pNrm = normalize(mix(nr, nl, aRig.z));
    } else {
      float sw = 1.0;
      if (limb == 1 || limb == 2) {
        float sg = limb == 1 ? 1.0 : -1.0;
        vec4 a = limb == 1 ? aL : aR;
        pplRotX(pPos, pNrm, EL_Y, 0.0, -a.z * aRig.z);
        pplRotX(pPos, pNrm, SH_Y, 0.0, a.x * aRig.y);
        pPos.x -= sg * uRig.x; pplRotY(pPos, pNrm, -sg * a.w * aRig.y); pPos.x += sg * uRig.x;
        pplRotZ(pPos, pNrm, sg * uRig.x, SH_Y, sg * a.y * aRig.y);
      } else {
        sw = aRig.y;
        pplRotY(pPos, pNrm, neck.x * aRig.z);
        pplRotX(pPos, pNrm, NECK_Y, 0.0, neck.y * aRig.z);
      }
      pplRotX(pPos, pNrm, SPINE_Y, 0.0, spine.x * sw);
      pplRotY(pPos, pNrm, spine.y * sw);
      pplRotZ(pPos, pNrm, 0.0, SPINE_Y, spine.z * sw);
    }
    pPos.y += py;
  }
}
`;

const GLSL_COLOR = /* glsl */ `
{
  int part = int(aPart.x + 0.5);
  int cbits = int(iColB.z + 0.5);
  vec3 pc = vec3(1.0);
  if (part == 0) pc = pplUnpack(iColA.x);
  else if (part == 1) pc = pplBit(cbits, 14) ? pplUnpack(iColA.z) : pplUnpack(iColA.y);
  else if (part == 2) pc = pplUnpack(iColA.z);
  else if (part == 3) pc = pplUnpack(iColA.w);
  else if (part == 4) pc = pplUnpack(iColB.x);
  else if (part == 5) pc = pplUnpack(iColB.y);
  else if (part == 7) pc = pplBit(cbits, 9) ? pplUnpack(iColA.z) : pplUnpack(iColA.x);
  else if (part == 8) pc = pplBit(cbits, 10) ? pplUnpack(iColA.x) : pplUnpack(iColA.w);
  else if (part == 9) pc = pplUnpack(iColB.w);
  vColor.rgb *= pc;
}
`;

export interface FigureMaterials { material: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial; uniforms: { uTime: { value: number }; uRig: { value: THREE.Vector3 } } }

export function createFigureMaterials(dims: RigDims): FigureMaterials {
  const uniforms = { uTime: { value: 0 }, uRig: { value: new THREE.Vector3(dims.shX, dims.hipX, dims.armX) } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime; shader.uniforms.uRig = uniforms.uRig;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL_PARS)
      .replace('#include <beginnormal_vertex>', GLSL_DEFORM + GLSL_COLOR + '\nvec3 objectNormal = pNrm;')
      .replace('#include <begin_vertex>', 'vec3 transformed = pPos;');
  };
  material.customProgramCacheKey = () => 'people-figure';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime; shader.uniforms.uRig = uniforms.uRig;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL_PARS)
      .replace('#include <begin_vertex>', GLSL_DEFORM + '\nvec3 transformed = pPos;');
  };
  depth.customProgramCacheKey = () => 'people-figure-depth';
  return { material, depth, uniforms };
}
