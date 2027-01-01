// Procedural tree geometry: a branching skeleton grown towards leaf clumps on a species-specific crown shape,
// meshed at two levels of detail (full and mid). Leaves are alpha-tested cards from the atlas with "puffy"
// normals so a crown shades like a volume.
import * as THREE from 'three';
import { BLOOM_SHIFT, CELLS, type UVRect } from './atlas';
import { rr, type Rng } from './common';

const V = THREE.Vector3;
type V3 = THREE.Vector3;

export type SpeciesId = 'palm' | 'raintree' | 'banyan' | 'peepal' | 'gulmohar' | 'copperpod' | 'ashoka';
export const SPECIES: SpeciesId[] = ['palm', 'raintree', 'banyan', 'peepal', 'gulmohar', 'copperpod', 'ashoka'];

export interface TreeModel {
  id: SpeciesId;
  full: THREE.BufferGeometry;
  mid: THREE.BufferGeometry;
  /** overall height and crown radius at scale 1 */
  height: number;
  radius: number;
  /** crown ellipsoid for the shadow proxy and blob shadow: centre height, horizontal radius, half height */
  crownY: number; crownR: number; crownH: number;
  /** horizontal offset of the crown centre from the trunk base (model space) */
  crownX: number; crownZ: number;
  /** height of the lowest foliage at scale 1 (street trees are scaled so traffic fits underneath) */
  clearY: number;
  trunkR: number;
  /** has a blossom variant (per-instance flag) */
  bloom: boolean;
  /** base tint range (linear multipliers) */
  tint: [number, number, number];
}

class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; wind: number[] = []; bloom: number[] = []; idx: number[] = [];
  /** per vertex: offset to the centre of its leaf card (zero for wood), so a card can shrink about its centre */
  card: number[] = [];
  get count() { return this.pos.length / 3; }
  vert(p: V3, n: V3, u: number, v: number, c: number | [number, number, number], flex: number, flutter: number, phase: number, bloom = 0): number {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v);
    if (typeof c === 'number') this.col.push(c, c, c); else this.col.push(c[0], c[1], c[2]);
    this.wind.push(flex, flutter, phase); this.bloom.push(bloom); this.card.push(0, 0, 0);
    return this.count - 1;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.wind, 3));
    g.setAttribute('aBloom', new THREE.Float32BufferAttribute(this.bloom, 1));
    g.setAttribute('aCard', new THREE.Float32BufferAttribute(this.card, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const _t = new V(), _a = new V(), _b = new V(), _n = new V(), _p = new V();

/** Generalised cylinder along a polyline. `flex(p)` gives the wind weight at a point. */
function tube(g: Geo, pts: V3[], radii: number[], sides: number, cell: UVRect, flex: (p: V3) => number, shade: number | [number, number, number] = 1) {
  const n = pts.length;
  const ref = new V(0.31, 0.12, 0.94).normalize();
  const base = g.count;
  for (let i = 0; i < n; i++) {
    _t.copy(pts[Math.min(n - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    _a.crossVectors(_t, ref);
    if (_a.lengthSq() < 0.01) _a.crossVectors(_t, new V(1, 0, 0));
    _a.normalize(); _b.crossVectors(_t, _a).normalize();
    const f = flex(pts[i]);
    const v = i % 2 ? cell[3] : cell[1];
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      _n.copy(_a).multiplyScalar(c).addScaledVector(_b, s);
      _p.copy(pts[i]).addScaledVector(_n, radii[i]);
      g.vert(_p, _n, cell[0] + (cell[2] - cell[0]) * (j / sides), v, shade, f, 0, 0);
    }
  }
  const row = sides + 1;
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) {
    const a = base + i * row + j, b = a + 1, c = a + row, d = c + 1;
    g.idx.push(a, c, b, b, c, d);
  }
}

/** Leaf card: centre c, half-axes ax (u direction) and ay (v direction, "up" in the texture). */
function card(g: Geo, c: V3, ax: V3, ay: V3, cell: UVRect, normal: (p: V3, out: V3) => V3, shade: (p: V3) => number, flex: (p: V3) => number, flutter: number, phase: number, bloom = 0) {
  const base = g.count;
  const corners: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [sx, sy] of corners) {
    _p.copy(c).addScaledVector(ax, sx).addScaledVector(ay, sy);
    normal(_p, _n);
    const i = g.vert(_p, _n, sx < 0 ? cell[0] : cell[2], sy < 0 ? cell[1] : cell[3], shade(_p), flex(_p), flutter, phase, bloom);
    g.card[i * 3] = c.x - _p.x; g.card[i * 3 + 1] = c.y - _p.y; g.card[i * 3 + 2] = c.z - _p.z;
  }
  g.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

/** White and red-ochre lime-wash bands round the foot of a trunk (shown only on instances flagged as street trees). */
function paintBand(g: Geo, r: (y: number) => number, sides: number, x = 0, z = 0) {
  const uc = (CELLS.white[0] + CELLS.white[2]) / 2, vc = (CELLS.white[1] + CELLS.white[3]) / 2;
  const cell: UVRect = [uc, vc, uc, vc];
  const from = g.count;
  tube(g, [new V(x, 0.08, z), new V(x, 0.5, z)], [r(0.08) * 1.035, r(0.5) * 1.035], sides, cell, () => 0, [0.5, 0.17, 0.1]);
  tube(g, [new V(x, 0.5, z), new V(x, 1.15, z)], [r(0.5) * 1.035, r(1.15) * 1.035], sides, cell, () => 0, [0.8, 0.79, 0.74]);
  for (let i = from; i < g.count; i++) g.bloom[i] = 2;
}

function bezier(a: V3, c: V3, b: V3, n: number, wiggle: number, rng: Rng): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const p = new V().copy(a).multiplyScalar(u * u).addScaledVector(c, 2 * u * t).addScaledVector(b, t * t);
    if (i > 0 && i < n && wiggle) p.add(new V(rr(rng, -1, 1), rr(rng, -0.5, 0.5), rr(rng, -1, 1)).multiplyScalar(wiggle));
    out.push(p);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ broad-leaved trees

interface BroadSpec {
  id: SpeciesId;
  H: number; R: number;
  trunkH: number; trunkR: number;
  /** height of the lowest foliage at the crown edge */
  crownBase: number;
  /** >2 = flat umbrella top, 2 = round */
  dome: number;
  /** crown thickness as a fraction of (H - crownBase) at the centre: 1 = full ball, 0.4 = thin umbrella layer */
  thick: number;
  clusters: number; clusterR: number;
  limbs: number;
  cell: UVRect;
  bloom: boolean;
  /** how vertical the limbs start (0 = straight to target, 1 = up first then out) */
  rise: number;
  banyan?: boolean;
  tint: [number, number, number];
  flutter: number;
}

interface Cluster { p: V3; r: number; limb: number; sub: number }

function buildBroad(spec: BroadSpec, rng: Rng): TreeModel {
  const { H, R, trunkH, trunkR, crownBase } = spec;
  // ---- crown shape with a few lobes so no two sides look alike
  const ph1 = rng() * 6.283, ph2 = rng() * 6.283, ph3 = rng() * 6.283;
  const Rm = (a: number) => R * (1 + 0.16 * Math.sin(2 * a + ph1) + 0.11 * Math.sin(3 * a + ph2) + 0.07 * Math.sin(5 * a + ph3));
  const lean = new V(rr(rng, -0.5, 0.5), 0, rr(rng, -0.5, 0.5));
  const top = (rn: number) => crownBase + (H - crownBase) * (1 - Math.pow(rn, spec.dome));
  const under = (rn: number) => { const t = top(rn); return t - (t - crownBase) * spec.thick * (0.55 + 0.45 * (1 - rn)) - 0.2; };

  // ---- leaf clumps
  const clusters: Cluster[] = [];
  const golden = 2.39996;
  for (let i = 0; i < spec.clusters; i++) {
    const a = i * golden + rr(rng, -0.25, 0.25);
    const rn = Math.min(0.97, Math.sqrt((i + 0.6) / spec.clusters) * rr(rng, 0.9, 1.06));
    const r = rn * Rm(a);
    const t = 1 - Math.pow(rng(), 1.6) * 0.95;
    const y = under(rn) + (top(rn) - under(rn)) * t + rr(rng, -0.3, 0.3);
    clusters.push({ p: new V(lean.x + Math.cos(a) * r, y, lean.z + Math.sin(a) * r), r: spec.clusterR * rr(rng, 0.82, 1.2), limb: 0, sub: 0 });
  }
  // a skirt of lower clumps around the rim so the crown has an underside and a side
  const rim = Math.round(spec.clusters * 0.22);
  for (let i = 0; i < rim; i++) {
    const a = (i / rim) * 6.283 + rr(rng, -0.2, 0.2), rn = rr(rng, 0.78, 1.0);
    const r = rn * Rm(a);
    clusters.push({ p: new V(lean.x + Math.cos(a) * r, under(rn) - rr(rng, 0.1, 1.0), lean.z + Math.sin(a) * r), r: spec.clusterR * rr(rng, 0.8, 1.1), limb: 0, sub: 0 });
  }

  // ---- skeleton
  const fork = new V(lean.x * 0.5, trunkH, lean.z * 0.5);
  const crownC = new V(lean.x, crownBase + (H - crownBase) * 0.3, lean.z);
  const K = spec.limbs, off = rng() * 6.283;
  const limbOf = (p: V3) => { const a = Math.atan2(p.z - lean.z, p.x - lean.x) - off; return ((Math.floor((a / 6.283) * K) % K) + K) % K; };
  for (const c of clusters) c.limb = limbOf(c.p);
  const flexAt = (p: V3) => { const h = Math.max(0, p.y) / H, rad = Math.min(1.3, Math.hypot(p.x, p.z) / R); return 0.3 * h * h + 0.7 * rad * h; };

  interface Branch { pts: V3[]; radii: number[]; level: number }
  const branches: Branch[] = [];
  const radii = (r0: number, r1: number, n: number) => Array.from({ length: n + 1 }, (_, i) => r0 + (r1 - r0) * Math.pow(i / n, 0.8));
  // trunk with root flare
  const tp = [new V(0, -0.3, 0), new V(0, 0.45, 0), new V(0, 1.25, 0), new V(fork.x * 0.4 + rr(rng, -0.12, 0.12), Math.max(1.8, trunkH * 0.6), fork.z * 0.4 + rr(rng, -0.12, 0.12)), fork.clone()];
  branches.push({ pts: tp, radii: [trunkR * 1.75, trunkR * 1.12, trunkR * 1.04, trunkR, trunkR * 0.92], level: 0 });
  if (spec.banyan) {
    // fused stems around the trunk and prop roots dropping from the limbs
    for (let i = 0; i < 5; i++) {
      const a = rng() * 6.283, d = trunkR * rr(rng, 0.7, 1.05);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      branches.push({ pts: [new V(x * 1.5, -0.3, z * 1.5), new V(x, trunkH * 0.4, z), new V(fork.x + x * 0.6, trunkH * rr(rng, 0.9, 1.2), fork.z + z * 0.6)], radii: [trunkR * 0.55, trunkR * 0.4, trunkR * 0.3], level: 0 });
    }
  }
  const subEnds: { p: V3; r: number; limb: number; sub: number }[] = [];
  const hangPoints: V3[] = [];
  for (let k = 0; k < K; k++) {
    const mine = clusters.filter((c) => c.limb === k);
    if (!mine.length) continue;
    const cen = new V(); for (const c of mine) cen.add(c.p); cen.multiplyScalar(1 / mine.length);
    const end = new V().copy(fork).lerp(cen, 0.58); end.y = Math.min(end.y, cen.y - 0.4);
    const ctl = new V().copy(fork).lerp(end, 0.45); ctl.y = fork.y + (end.y - fork.y) * (0.45 + 0.5 * spec.rise);
    ctl.x = fork.x + (end.x - fork.x) * (0.45 - 0.25 * spec.rise); ctl.z = fork.z + (end.z - fork.z) * (0.45 - 0.25 * spec.rise);
    const lp = bezier(fork, ctl, end, 4, 0.18, rng);
    const lr0 = trunkR * rr(rng, 0.5, 0.66), lr1 = lr0 * 0.5;
    branches.push({ pts: lp, radii: radii(lr0, lr1, 4), level: 1 });
    hangPoints.push(lp[2].clone(), lp[3].clone(), lp[4].clone());
    // split the limb's clumps into inner / outer and left / right groups
    const ang = (c: Cluster) => Math.atan2(c.p.z - fork.z, c.p.x - fork.x);
    const a0 = Math.atan2(cen.z - fork.z, cen.x - fork.x);
    const d0 = Math.hypot(cen.x - fork.x, cen.z - fork.z);
    for (const c of mine) {
      let da = ang(c) - a0; while (da > Math.PI) da -= 6.283; while (da < -Math.PI) da += 6.283;
      const outer = Math.hypot(c.p.x - fork.x, c.p.z - fork.z) > d0 ? 1 : 0;
      c.sub = outer * 2 + (da > 0 ? 1 : 0);
    }
    for (let s = 0; s < 4; s++) {
      const grp = mine.filter((c) => c.sub === s);
      if (!grp.length) continue;
      const gc = new V(); for (const c of grp) gc.add(c.p); gc.multiplyScalar(1 / grp.length);
      const start = s >= 2 ? lp[4] : lp[2 + Math.floor(rng() * 2)];
      const e2 = new V().copy(start).lerp(gc, 0.8); e2.y = Math.min(e2.y, gc.y - 0.25);
      const c2 = new V().copy(start).lerp(e2, 0.5); c2.y += rr(rng, 0.1, 0.6) * spec.rise + 0.2;
      const sp = bezier(start, c2, e2, 3, 0.14, rng);
      const sr0 = lr1 * rr(rng, 0.62, 0.8);
      branches.push({ pts: sp, radii: radii(sr0, Math.max(0.035, sr0 * 0.35), 3), level: 2 });
      subEnds.push({ p: e2, r: Math.max(0.03, sr0 * 0.3), limb: k, sub: s });
      hangPoints.push(sp[1].clone(), sp[2].clone());
    }
  }

  const normalOf = (p: V3, out: V3) => out.set(p.x - crownC.x, (p.y - crownC.y) * 1.25 + R * 0.3, p.z - crownC.z).normalize();
  const shadeOf = (p: V3) => {
    const d = Math.min(1, Math.hypot(p.x - crownC.x, p.z - crownC.z) / (R * 1.05));
    const hy = Math.min(1, Math.max(0, (p.y - crownBase + 1) / (H - crownBase + 1)));
    const s = 0.5 + 0.5 * Math.max(d * d, hy * hy * 0.95);
    return Math.min(1, s * (0.86 + 0.14 * hy));
  };
  const barkShade = 0.92;
  const leafFloor = crownBase - 0.6;
  const leafFlex = (p: V3) => flexAt(p) + 0.12;

  const mesh = (detail: 0 | 1): THREE.BufferGeometry => {
    const g = new Geo();
    const r2 = rng;
    for (const b of branches) {
      if (detail === 1 && b.level === 2) continue;
      const sides = detail === 0 ? [7, 5, 4][b.level] : [5, 3, 3][b.level];
      let pts = b.pts, rad = b.radii;
      if (detail === 1 && b.level === 1) { pts = [b.pts[0], b.pts[2], b.pts[4]]; rad = [b.radii[0], b.radii[2], b.radii[4]]; }
      tube(g, pts, rad, sides, CELLS.bark, flexAt, barkShade);
    }
    if (!spec.banyan) {
      const rAt = (y: number) => trunkR * (y < 0.45 ? 1.75 - 0.63 * ((y + 0.3) / 0.75) : 1.12 - 0.08 * ((y - 0.45) / 0.8));
      paintBand(g, rAt, detail === 0 ? 8 : 5);
    }
    if (detail === 0) {
      // twigs from the ends of the secondary branches to their clumps
      clusters.forEach((c, ci) => {
        const e = subEnds.find((s) => s.limb === c.limb && s.sub === c.sub);
        if (!e || ci % 2 === 1) return;
        if (e.p.distanceTo(c.p) < 1.2) return;
        const mid = new V().copy(e.p).lerp(c.p, 0.5); mid.y -= 0.15;
        tube(g, [e.p, mid, c.p], [e.r * 0.8, e.r * 0.55, 0.018], 3, CELLS.bark, flexAt, barkShade * 0.9);
      });
    }
    // leaf cards
    const ax = new V(), ay = new V(), nrm = new V(), cc = new V();
    clusters.forEach((c, ci) => {
      const perCluster = detail === 0 ? 3 : 1;
      if (detail === 1 && ci % 5 === 4) return;
      for (let k = 0; k < perCluster; k++) {
        const size = c.r * (detail === 0 ? rr(r2, 1.0, 1.25) : 1.5);
        const outward = new V(c.p.x - crownC.x, 0, c.p.z - crownC.z).normalize();
        const flatCard = detail === 0 ? k === 0 : ci % 2 === 0;
        if (flatCard) {
          // roughly horizontal, tilted to follow the dome
          nrm.set(outward.x * 0.35 + rr(r2, -0.25, 0.25), 1, outward.z * 0.35 + rr(r2, -0.25, 0.25)).normalize();
        } else {
          const a = r2() * 6.283;
          nrm.set(Math.cos(a), rr(r2, -0.15, 0.45), Math.sin(a)).normalize();
        }
        ax.crossVectors(nrm, Math.abs(nrm.y) > 0.9 ? new V(Math.cos(ci), 0, Math.sin(ci)) : new V(0, 1, 0)).normalize();
        ay.crossVectors(ax, nrm).normalize();
        const roll = flatCard ? r2() * 6.283 : rr(r2, -0.5, 0.5);
        const cx = new V().copy(ax).multiplyScalar(Math.cos(roll)).addScaledVector(ay, Math.sin(roll));
        const cy = new V().copy(ay).multiplyScalar(Math.cos(roll)).addScaledVector(ax, -Math.sin(roll));
        cc.copy(c.p).add(new V(rr(r2, -1, 1), rr(r2, -0.6, 0.6), rr(r2, -1, 1)).multiplyScalar(k === 0 ? 0.1 : c.r * 0.35));
        cx.multiplyScalar(size); cy.multiplyScalar(size);
        // no card hangs below the crown base: that height is what street trees are scaled by to clear the traffic
        const lowest = cc.y - Math.abs(cx.y) - Math.abs(cy.y);
        if (lowest < leafFloor) cc.y += leafFloor - lowest;
        card(g, cc, cx, cy, spec.cell, normalOf, shadeOf, leafFlex, spec.flutter, r2(), spec.bloom && (ci + k) % 5 !== 0 ? 1 : 0);
      }
    });
    if (spec.banyan) {
      // curtains of aerial roots
      const n = detail === 0 ? 12 : 5;
      for (let i = 0; i < n && i < hangPoints.length; i++) {
        const hp = hangPoints[(i * 5) % hangPoints.length];
        if (hp.y < 3) continue;
        // curtains reach for the ground only beside the trunk; further out they stay up in the crown, clear of the road
        const floor = Math.hypot(hp.x, hp.z) < 1.8 ? 0.4 : leafFloor;
        const len = Math.min(hp.y - floor, rr(r2, 2.2, 5.5)), w = rr(r2, 0.7, 1.2);
        if (len < 0.9) continue;
        const a = r2() * 6.283;
        const reps = detail === 0 ? 2 : 1;
        for (let q = 0; q < reps; q++) {
          const aa = a + q * 1.57;
          ax.set(Math.cos(aa) * w, 0, Math.sin(aa) * w); ay.set(0, len / 2, 0);
          cc.set(hp.x, hp.y - len / 2, hp.z);
          card(g, cc, ax, ay, CELLS.roots, (p, out) => out.set(p.x - crownC.x, R * 0.4, p.z - crownC.z).normalize(), () => 0.8, (p) => flexAt(hp) + (hp.y - p.y) * 0.03, 0.25, r2());
        }
      }
      if (detail === 0) {
        for (let i = 0; i < 4; i++) {
          const hp = hangPoints[(i * 7 + 3) % hangPoints.length];
          const d = Math.hypot(hp.x, hp.z);
          if (d > R * 0.55 || d < trunkR * 2) continue;
          tube(g, [new V(hp.x, hp.y, hp.z), new V(hp.x + rr(r2, -0.1, 0.1), hp.y * 0.5, hp.z + rr(r2, -0.1, 0.1)), new V(hp.x, -0.2, hp.z)], [0.07, 0.08, 0.12], 4, CELLS.bark, flexAt, barkShade);
        }
      }
    }
    return g.build();
  };

  const full = mesh(0), mid = mesh(1);
  return {
    id: spec.id, full, mid, height: H, radius: R * 1.15,
    crownY: crownBase + (H - crownBase) * 0.45, crownR: R * 0.95, crownH: (H - crownBase) * 0.55 * Math.max(0.6, spec.thick), crownX: lean.x, crownZ: lean.z, clearY: leafFloor,
    trunkR, bloom: spec.bloom, tint: spec.tint,
  };
}

// ------------------------------------------------------------------------------------------------ coconut palm

function buildPalm(rng: Rng): TreeModel {
  const H = 12.5, trunkR = 0.19;
  const lean = new V(rr(rng, 0.6, 1.2), 0, rr(rng, -0.4, 0.4));
  const topP = new V(lean.x, H, lean.z);
  const flexTrunk = (p: V3) => 0.55 * Math.pow(Math.max(0, p.y) / H, 2);
  const trunkPts: V3[] = [], trunkRad: number[] = [];
  const TS = 7;
  for (let i = 0; i <= TS; i++) {
    const t = i / TS;
    // leans out of the base then straightens: a gentle S
    const k = t * t * (3 - 2 * t);
    trunkPts.push(new V(lean.x * k, -0.3 + (H + 0.3) * t, lean.z * k));
    trunkRad.push(trunkR * (i === 0 ? 1.7 : i === 1 ? 1.2 : 1.05 - 0.28 * t));
  }
  interface Frond { az: number; el: number; len: number; droop: number; old: boolean; twist: number }
  const fronds: Frond[] = [];
  const NF = 26;
  for (let i = 0; i < NF; i++) {
    const t = i / (NF - 1); // 0 = youngest (upright), 1 = oldest (hanging)
    fronds.push({ az: i * 2.39996 + rr(rng, -0.2, 0.2), el: 1.25 - t * 1.75 + rr(rng, -0.1, 0.1), len: rr(rng, 4.2, 5.3) * (0.8 + 0.2 * Math.sin(t * 3.14)), droop: rr(rng, 0.85, 1.25) * (0.75 + t * 0.5), old: t > 0.78, twist: rr(rng, -0.3, 0.3) });
  }
  const mesh = (detail: 0 | 1): THREE.BufferGeometry => {
    const g = new Geo();
    if (detail === 0) tube(g, trunkPts, trunkRad, 7, CELLS.palmBark, flexTrunk, 0.95);
    else tube(g, [trunkPts[0], trunkPts[2], trunkPts[5], trunkPts[7]], [trunkRad[0], trunkRad[2], trunkRad[5], trunkRad[7]], 4, CELLS.palmBark, flexTrunk, 0.95);
    paintBand(g, (y) => trunkR * (y < 0.25 ? 1.45 : 1.18), detail === 0 ? 7 : 4, 0, 0);
    const dir = new V(), side = new V(), up = new V(), p = new V(), nn = new V();
    fronds.forEach((f, fi) => {
      if (detail === 1 && fi % 2 === 1) return;
      const SEG = detail === 0 ? 5 : 3;
      const cell = f.old ? CELLS.frondB : CELLS.frondA;
      const halfW = detail === 0 ? 0.74 : 0.86;
      const rows: { c: V3; l: V3; r: V3; n: V3; t: number }[] = [];
      p.copy(topP); p.y -= 0.15;
      let el = f.el;
      const step = f.len / SEG;
      for (let s = 0; s <= SEG; s++) {
        const t = s / SEG;
        dir.set(Math.cos(f.az) * Math.cos(el), Math.sin(el), Math.sin(f.az) * Math.cos(el));
        side.set(-Math.sin(f.az), 0, Math.cos(f.az));
        up.crossVectors(side, dir).normalize();
        if (up.y < 0 && el > -1.2) up.negate();
        // leaflets hang from the rachis: the two halves fold down like a shallow tent
        const fold = 0.32 + 0.3 * t + f.twist * 0.2;
        const w = halfW * (0.55 + 0.75 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.82));
        const l = new V().copy(p).addScaledVector(side, -w * Math.cos(fold)).addScaledVector(up, -w * Math.sin(fold));
        const r = new V().copy(p).addScaledVector(side, w * Math.cos(fold)).addScaledVector(up, -w * Math.sin(fold));
        nn.copy(up).multiplyScalar(0.8); nn.y += 0.45; nn.normalize();
        rows.push({ c: p.clone(), l, r, n: nn.clone(), t });
        p.addScaledVector(dir, step);
        el -= (f.droop * (0.25 + t * 0.9)) / SEG * 1.9;
      }
      const flex = (t: number) => 0.55 + 0.9 * t * t;
      const shade = f.old ? 0.8 : 1;
      const ph = rng();
      if (detail === 0) {
        // two strips (left and right half), sharing the rachis
        for (const half of [0, 1]) {
          const base = g.count;
          for (const row of rows) {
            const u = cell[0] + (cell[2] - cell[0]) * row.t;
            const vm = (cell[1] + cell[3]) / 2, ve = half ? cell[3] : cell[1];
            g.vert(row.c, row.n, u, vm, shade, flex(row.t), 0.7, ph);
            g.vert(half ? row.r : row.l, row.n, u, ve, shade * 0.92, flex(row.t) + 0.08, 1, ph);
          }
          for (let s = 0; s < SEG; s++) { const a = base + s * 2; g.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        }
      } else {
        const base = g.count;
        for (const row of rows) {
          const u = cell[0] + (cell[2] - cell[0]) * row.t;
          g.vert(row.l, row.n, u, cell[1], shade, flex(row.t), 1, ph);
          g.vert(row.r, row.n, u, cell[3], shade, flex(row.t), 1, ph);
        }
        for (let s = 0; s < SEG; s++) { const a = base + s * 2; g.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    });
    if (detail === 0) {
      // coconuts tucked under the crown
      const nutCol: [number, number, number] = [0.42, 0.5, 0.2];
      for (let i = 0; i < 6; i++) {
        const a = i * 1.1 + rng(), c = new V(topP.x + Math.cos(a) * 0.3, topP.y - 0.55 - (i % 2) * 0.2, topP.z + Math.sin(a) * 0.3), r = 0.16;
        const o = [new V(r, 0, 0), new V(-r, 0, 0), new V(0, r * 1.2, 0), new V(0, -r * 1.2, 0), new V(0, 0, r), new V(0, 0, -r)];
        const uvc: [number, number] = [(CELLS.white[0] + CELLS.white[2]) / 2, (CELLS.white[1] + CELLS.white[3]) / 2];
        const base = g.count;
        for (const q of o) g.vert(new V().copy(c).add(q), new V().copy(q).normalize(), uvc[0], uvc[1], i % 3 === 0 ? [0.5, 0.4, 0.22] : nutCol, 0.55, 0, 0);
        for (const [x, y, z] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]]) g.idx.push(base + x, base + y, base + z);
      }
    }
    return g.build();
  };
  const full = mesh(0), mid = mesh(1);
  return { id: 'palm', full, mid, height: H + 3.2, radius: 5.2, crownY: H - 0.2, crownR: 4.0, crownH: 1.6, crownX: lean.x, crownZ: lean.z, clearY: 9, trunkR, bloom: false, tint: [1, 1, 1] };
}

// ------------------------------------------------------------------------------------------------ ashoka (tall narrow column)

function buildAshoka(rng: Rng): TreeModel {
  const H = 10.5, R = 1.15, trunkR = 0.13, base = 1.5;
  const flexAt = (p: V3) => 0.5 * Math.pow(Math.max(0, p.y) / H, 2);
  const prof = (t: number) => R * Math.pow(Math.max(0, 1 - t), 0.55) * (0.72 + 0.28 * Math.sin(Math.min(1, t * 3.2) * 1.57));
  const mesh = (detail: 0 | 1): THREE.BufferGeometry => {
    const g = new Geo();
    tube(g, [new V(0, -0.3, 0), new V(0, 0.4, 0), new V(0.05, H * 0.5, 0.03), new V(0, H - 0.6, 0)], [trunkR * 1.6, trunkR, trunkR * 0.75, 0.03], detail === 0 ? 6 : 4, CELLS.bark, flexAt, 0.9);
    const tiers = detail === 0 ? 12 : 6, per = detail === 0 ? 5 : 3;
    const ax = new V(), ay = new V(), c = new V();
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers;
      const yTop = base + (H - base) * (1 - t) + 0.2;
      const hh = ((H - base) / tiers) * (detail === 0 ? 1.55 : 1.9);
      const rT = prof(1 - t + 0.5 / tiers) * 0.35, rB = prof(Math.max(0, 1 - t - 1.2 / tiers)) * 1.0;
      for (let k = 0; k < per; k++) {
        const a = (k / per) * 6.283 + i * 1.3 + rr(rng, -0.2, 0.2);
        const ox = Math.cos(a), oz = Math.sin(a);
        // card hangs from near the trunk at the top and swings outward at the bottom (a drooping branch)
        const topP = new V(ox * rT, yTop, oz * rT), botP = new V(ox * rB, yTop - hh, oz * rB);
        c.copy(topP).add(botP).multiplyScalar(0.5);
        ay.copy(topP).sub(botP).multiplyScalar(0.5);
        const w = Math.max(0.45, rB * 1.15) * (detail === 0 ? 1 : 1.25);
        ax.set(-oz * w, 0, ox * w);
        card(g, c, ax, ay, CELLS.ashoka, (p, out) => out.set(p.x * 1.2 + ox * 0.6, 0.35, p.z * 1.2 + oz * 0.6).normalize(), (p) => 0.62 + 0.38 * Math.min(1, Math.hypot(p.x, p.z) / (R * 0.8)), (p) => flexAt(p) + 0.1, 0.8, rng());
      }
    }
    return g.build();
  };
  const full = mesh(0), mid = mesh(1);
  return { id: 'ashoka', full, mid, height: H, radius: R * 1.15, crownY: base + (H - base) * 0.45, crownR: R * 0.85, crownH: (H - base) * 0.5, crownX: 0, crownZ: 0, clearY: 99, trunkR, bloom: false, tint: [0.9, 1, 0.9] };
}

// ------------------------------------------------------------------------------------------------ species table

export function buildTreeModels(rng: Rng, low: boolean): Record<SpeciesId, TreeModel> {
  const k = low ? 0.85 : 1;
  const broad = (s: Omit<BroadSpec, 'clusters'> & { clusters: number }) => buildBroad({ ...s, clusters: Math.round(s.clusters * k) }, rng);
  return {
    palm: buildPalm(rng),
    raintree: broad({ id: 'raintree', H: 15, R: 9, trunkH: 4.6, trunkR: 0.5, crownBase: 7.2, dome: 2.8, thick: 0.5, clusters: 64, clusterR: 1.65, limbs: 5, cell: CELLS.raintree, bloom: false, rise: 0.75, tint: [1, 1, 1], flutter: 0.6 }),
    banyan: broad({ id: 'banyan', H: 14, R: 8.2, trunkH: 4.4, trunkR: 0.72, crownBase: 6.2, dome: 2.2, thick: 0.85, clusters: 66, clusterR: 1.6, limbs: 5, cell: CELLS.banyan, bloom: false, rise: 0.4, banyan: true, tint: [0.92, 0.98, 0.9], flutter: 0.35 }),
    peepal: broad({ id: 'peepal', H: 14.6, R: 6.4, trunkH: 4.6, trunkR: 0.42, crownBase: 6.2, dome: 2.0, thick: 0.8, clusters: 56, clusterR: 1.45, limbs: 4, cell: CELLS.peepal, bloom: false, rise: 0.6, tint: [1, 1, 0.95], flutter: 1.0 }),
    gulmohar: broad({ id: 'gulmohar', H: 10.4, R: 6.6, trunkH: 3.8, trunkR: 0.3, crownBase: 5.8, dome: 3.2, thick: 0.45, clusters: 52, clusterR: 1.45, limbs: 4, cell: CELLS.gulmohar, bloom: true, rise: 0.55, tint: [1, 1, 1], flutter: 0.7 }),
    copperpod: broad({ id: 'copperpod', H: 13.2, R: 5.3, trunkH: 4.6, trunkR: 0.32, crownBase: 6.2, dome: 2.1, thick: 0.8, clusters: 50, clusterR: 1.4, limbs: 4, cell: CELLS.copperpod, bloom: true, rise: 0.6, tint: [0.95, 1, 0.95], flutter: 0.6 }),
    ashoka: buildAshoka(rng),
  };
}

export { BLOOM_SHIFT };
