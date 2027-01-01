// Bazaar infill. OpenStreetMap maps only some of the footprints in the old market quarter, which leaves bare lots
// along its streets. This plans small structures on the free frontage behind the footpath: rows of lock-up shops
// under a tin roof (kind 'market_row'), narrow 2-4 storey houses (kind 'infill') and walled yards (kind 'yard').
//
// The plots are appended to `city.buildings` and to the city's footprint index, and get polygon colliders, so every
// later module (trees, people, parked vehicles, ride destinations, the minimap) treats them like mapped buildings.
// Core has no call for adding a footprint, so the index is reached through a cast: see the note in README.md.
import type { GameContext, Building, RoadEdge, Vec2 } from '../../core/types';
import type { City, EdgePoint } from '../../core/city';
import { hash01 } from '../../core/rng';
import { MAT, type TrimBuf } from './buffers';

const STEP = 3;
const PROBES = [0.5, 2.5, 4.5, 6.5, 9];
const MAX_PLOTS = 1100;

/**
 * What the planner already knows about a plot: wall 0 is the street front, `road` metres from the kerb; prev / next =
 * another plot stands against the side at the start / end of the frontage (wall 3 / wall 1, the other way round when
 * `swapped`).
 */
export const infillHints = new Map<number, { road: number; swapped: boolean; prev: boolean; next: boolean }>();

/** road edges that run through the bazaar quarter (judged by the mapped footprints around their middle) */
export function bazaarEdges(city: City): RoadEdge[] {
  return city.edges.filter((e) => {
    const m = e.pts[Math.floor(e.pts.length / 2)];
    if (m[1] > -1120 || e.bridge || e.link || e.roundabout) return false;
    let baz = 0, other = 0;
    for (const b of city.buildingsNear(m[0], m[1], 70)) { if (b.zone === 'bazaar') baz++; else other++; }
    return baz > 0 && baz >= other;
  });
}

export function bazaarInfill(ctx: GameContext, edges: RoadEdge[]): number {
  const city = ctx.city;

  // everything that must stay clear is stamped into one coarse mask (1.5 m cells over the north of the map): the
  // carriageways with their footpaths, junction aprons, footways and railway lines
  const GX0 = -city.halfX - 8, GZ0 = -city.halfZ - 8, GZ1 = -940, CS = 0.75;
  const GW = Math.ceil((city.halfX * 2 + 16) / CS), GH = Math.ceil((GZ1 - GZ0) / CS);
  const mask = new Uint8Array(GW * GH);
  const stamp = (x: number, z: number) => {
    const i = Math.floor((x - GX0) / CS), k = Math.floor((z - GZ0) / CS);
    if (i >= 0 && k >= 0 && i < GW && k < GH) mask[k * GW + i] = 1;
  };
  const corridor = (pts: Vec2[], hw: number) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (Math.min(a[1], b[1]) > GZ1 + 30) continue;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
      const n = Math.max(1, Math.ceil(l / 0.7)), m = Math.ceil(hw / 0.7);
      for (let k = 0; k <= n; k++) {
        const x = a[0] + ((b[0] - a[0]) * k) / n, z = a[1] + ((b[1] - a[1]) * k) / n;
        for (let q = -m; q <= m; q++) { const o = (q / m) * hw; stamp(x + uz * o, z - ux * o); }
      }
    }
  };
  // (a stamped cell reaches up to one cell further out: the plots start 0.5 m behind the footpath)
  const clearance = (e: RoadEdge) => e.width / 2 + Math.max(1.2, city.sidewalkWidth(e)) - 0.05;
  for (const e of city.edges) corridor(e.pts, clearance(e));
  for (const nd of city.nodes) {
    if (nd.z > GZ1 + 30 || nd.edges.length < 3) continue;
    let r = 0;
    for (const id of nd.edges) r = Math.max(r, clearance(city.edges[id]));
    r += 2.5;
    for (let ox = -r; ox <= r; ox += 0.7) for (let oz = -r; oz <= r; oz += 0.7) if (ox * ox + oz * oz <= r * r) stamp(nd.x + ox, nd.z + oz);
  }
  for (const p of city.data.paths) corridor(p.pts, 3);
  for (const r of city.data.rails) corridor(r.pts, 6);

  const free = (x: number, z: number): boolean => {
    const i = Math.floor((x - GX0) / CS), k = Math.floor((z - GZ0) / CS);
    if (i < 0 || k < 0 || i >= GW || k >= GH || mask[k * GW + i]) return false;
    return city.inBounds(x, z, 12) && city.isLand(x, z) && !city.buildingAt(x, z) && !city.areaAt(x, z);
  };
  // the roads module knows the real kerb lines (bell-mouths, bus bays): a last check on every plot
  const kerbDist = ctx.api.roads?.kerbDistance as ((x: number, z: number) => number) | undefined;

  const ep: EdgePoint = { x: 0, z: 0, dx: 0, dz: 1 };
  let made = 0, abutPrev = false, lastId = -1;
  infillHints.clear();

  const plot = (e: RoadEdge, side: number, d0: number, len: number, depth: number, kind: string, levels: number, seed: number): boolean => {
    const f0 = e.width / 2 + city.sidewalkWidth(e) + 0.5;
    city.edgePoint(e, d0, ep);
    const ax = ep.x + ep.dz * side * f0, az = ep.z - ep.dx * side * f0;
    city.edgePoint(e, d0 + len, ep);
    const bx = ep.x + ep.dz * side * f0, bz = ep.z - ep.dx * side * f0;
    const cl = Math.hypot(bx - ax, bz - az);
    if (cl < 4) return false;
    const ux = (bx - ax) / cl, uz = (bz - az) / cl;
    // outward normal of the chord, pointing away from the road
    let nx = uz, nz = -ux;
    city.edgePoint(e, d0 + len / 2, ep);
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (Math.hypot(mx + nx - ep.x, mz + nz - ep.z) < Math.hypot(mx - nx - ep.x, mz - nz - ep.z)) { nx = -nx; nz = -nz; }
    // on a bend the chord may cut into the footpath
    if (Math.hypot(mx - ep.x, mz - ep.z) < f0 - 0.3) return false;
    const n = Math.max(2, Math.ceil(cl / 2.2));
    for (const t of [0.5, depth * 0.5, depth - 0.1])
      for (let k = 0; k <= n; k++) {
        const s = 0.1 + ((cl - 0.2) * k) / n;
        if (!free(ax + ux * s + nx * t, az + uz * s + nz * t)) return false;
        if (kerbDist && k % 2 === 0 && kerbDist(ax + ux * s + nx * t, az + uz * s + nz * t) < 1.3) return false;
      }
    let pts: Vec2[] = [[ax, az], [bx, bz], [bx + nx * depth, bz + nz * depth], [ax + nx * depth, az + nz * depth]];
    let area = 0;
    for (let i = 0; i < 4; i++) { const p = pts[i], q = pts[(i + 1) % 4]; area += p[0] * q[1] - q[0] * p[1]; }
    const swapped = area < 0;
    if (swapped) pts = [pts[1], pts[0], pts[3], pts[2]]; // keep the street front as the first wall
    const r2 = (v: number) => Math.round(v * 100) / 100;
    pts = pts.map((p) => [r2(p[0]), r2(p[1])] as Vec2);
    const height = kind === 'market_row' ? 3.3 + hash01(seed, 5) * 0.5 : kind === 'yard' ? 2.2 + hash01(seed, 5) * 0.5 : levels * (3.0 + hash01(seed, 6) * 0.4) + 1.2;
    const b: Building = {
      id: city.buildings.length, name: '', kind, use: '', zone: 'bazaar', levels, height, area: cl * depth,
      c: [ax + ux * cl * 0.5 + nx * depth * 0.5, az + uz * cl * 0.5 + nz * depth * 0.5], landmark: '', pts,
    };
    infillHints.set(b.id, { road: f0 - e.width / 2, swapped, prev: abutPrev && lastId >= 0, next: false });
    if (abutPrev && lastId >= 0) { const h = infillHints.get(lastId); if (h) h.next = true; }
    lastId = b.id;
    city.addBuilding(b);
    ctx.collision.addPolygon(pts, 'building');
    made++;
    return true;
  };

  const depths: number[] = [];
  for (const e of edges) {
    if (made >= MAX_PLOTS) break;
    if (e.len < 24 || city.sidewalkWidth(e) <= 0) continue;
    const f0 = e.width / 2 + city.sidewalkWidth(e) + 0.5;
    const ja = Math.max(9, city.junctionRadius(e.a) + 7), jb = Math.max(9, city.junctionRadius(e.b) + 7);
    const count = Math.floor((e.len - ja - jb) / STEP);
    if (count < 3) continue;
    for (const side of [1, -1]) {
      // free depth behind the footpath at each station
      depths.length = 0;
      for (let i = 0; i <= count; i++) {
        city.edgePoint(e, ja + i * STEP, ep);
        const nx = ep.dz * side, nz = -ep.dx * side;
        let dep = 0;
        for (const t of PROBES) { if (!free(ep.x + nx * (f0 + t), ep.z + nz * (f0 + t))) break; dep = t; }
        depths.push(dep);
      }
      let i = 0, k = 0;
      while (i <= count) {
        if (depths[i] < 4.5) { i++; continue; }
        let j = i;
        while (j + 1 <= count && depths[j + 1] >= 4.5) j++;
        // stations i..j are a run of open frontage: cut it into plots
        let s = i * STEP;
        const end = j * STEP;
        while (end - s >= 5.6 && made < MAX_PLOTS) {
          const seed = e.id * 64 + (side > 0 ? 0 : 32) + k++;
          const h = hash01(seed, 1), h2 = hash01(seed, 2), h3 = hash01(seed, 3);
          const room = end - s;
          let minDep = 99;
          const want = h < 0.5 ? 8.4 + Math.floor(h2 * 5) * 2.8 : h < 0.82 ? 5.6 + h2 * 7 : 9 + h2 * 9;
          const len = Math.min(room, want);
          for (let q = Math.floor(s / STEP); q <= Math.min(count, Math.ceil((s + len) / STEP)); q++) minDep = Math.min(minDep, depths[q]);
          let ok = false;
          if (h >= 0.5 && h < 0.82 && minDep >= 6.5) ok = plot(e, side, ja + s, len, Math.min(minDep, 6.6 + h3 * 3.6), 'infill', 2 + Math.floor(h3 * 2.7), seed);
          else if (h >= 0.82 && minDep >= 6.5 && len >= 7) ok = plot(e, side, ja + s, len, Math.min(minDep, 6.4 + h3 * 4), 'yard', 1, seed);
          let used = len;
          if (!ok) { used = Math.max(5.6, Math.floor(len / 2.8) * 2.8); ok = plot(e, side, ja + s, used, Math.min(minDep, 3.7 + h3 * 1.4), 'market_row', 1, seed); }
          const gap = hash01(seed, 4) < 0.55 ? 0 : 1.4 + hash01(seed, 7) * 3.5;
          abutPrev = ok && gap === 0;
          if (!ok) lastId = -1;
          s += ok ? used + gap : STEP;
        }
        abutPrev = false; lastId = -1;
        i = j + 1;
      }
    }
  }
  return made;
}

const FLAGS = [0xe08a2a, 0xe8e4da, 0x3f8a4a, 0xb83a30, 0x3f6c9a, 0xd6b13c];
const BANNER = [0xd9772f, 0xe8e0c8, 0xb8322c, 0x2f6c8a, 0xd6b13c, 0x6a4f8a, 0x3f7a55];

/**
 * Things strung across the narrow bazaar streets between facing buildings: bunting, cloth banners and sagging
 * bundles of cable. `cell` returns the detail buffer of the 150 m cell a point falls in.
 */
export function streetDressing(ctx: GameContext, edges: RoadEdge[], cell: (x: number, z: number) => TrimBuf): number {
  const city = ctx.city;
  const ep: EdgePoint = { x: 0, z: 0, dx: 0, dz: 1 };
  let made = 0;
  for (const e of edges) {
    if (e.width > 9 || e.len < 30) continue;
    const ja = Math.max(10, city.junctionRadius(e.a) + 8), jb = Math.max(10, city.junctionRadius(e.b) + 8);
    let k = 0;
    for (let d = ja + hash01(e.id, 3) * 12; d < e.len - jb; d += 17 + hash01(e.id, 40 + k) * 16, k++) {
      city.edgePoint(e, d, ep);
      const nx = ep.dz, nz = -ep.dx;
      // the facades on either side
      const hit = [0, 0], top = [0, 0];
      for (let s = 0; s < 2; s++) {
        const sg = s ? -1 : 1;
        for (let t = e.width / 2 + 0.9; t < e.width / 2 + 7.5; t += 0.6) {
          const b = city.buildingAt(ep.x + nx * sg * t, ep.z + nz * sg * t);
          if (b) { if (b.kind !== 'roof' && b.kind !== 'yard' && !b.landmark) { hit[s] = t - 0.3; top[s] = b.height; } break; }
        }
      }
      if (!hit[0] || !hit[1]) continue;
      const seed = e.id * 97 + k;
      const y = Math.min(top[0], top[1], 7.2 + hash01(seed, 1) * 2) - 0.7;
      if (y < 5.6) continue; // double-decker buses pass underneath
      const D = cell(ep.x, ep.z);
      const x0 = ep.x + nx * hit[0], z0 = ep.z + nz * hit[0], x1 = ep.x - nx * hit[1], z1 = ep.z - nz * hit[1];
      const span = hit[0] + hit[1];
      const P = (t: number, sag: number): [number, number, number] => [x0 + (x1 - x0) * t, y - sag * 4 * t * (1 - t), z0 + (z1 - z0) * t];
      const wire = (sag: number, dy: number, th = 0.03) => {
        for (let i = 0; i < 4; i++) {
          const a = P(i / 4, sag), b = P((i + 1) / 4, sag);
          D.sheet(a[0], a[1] + dy, a[2], b[0], b[1] + dy, b[2], b[0], b[1] + dy + th, b[2], a[0], a[1] + dy + th, a[2]);
        }
      };
      const q = hash01(seed, 2);
      if (q < 0.42) {
        // bunting
        const sag = 0.35 + hash01(seed, 3) * 0.4, n = Math.max(6, Math.round(span / 0.75)), c0 = Math.floor(hash01(seed, 4) * FLAGS.length), two = hash01(seed, 5) < 0.5;
        D.col(0x3a3a38, MAT.paint); wire(sag, 0, 0.02);
        for (let i = 0; i < n; i++) {
          const a = P((i + 0.12) / n, sag), b = P((i + 0.88) / n, sag), m = P((i + 0.5) / n, sag);
          D.col(FLAGS[(c0 + (two ? (i % 2) * 2 : i)) % FLAGS.length], MAT.cloth);
          D.tri2(a[0], a[1], a[2], b[0], b[1], b[2], m[0], m[1] - 0.42, m[2]);
        }
      } else if (q < 0.7) {
        // cloth banner with a border
        const sag = 0.15, t0 = 0.5 - (0.2 + hash01(seed, 3) * 0.12), t1 = 1 - t0, h = 0.75 + hash01(seed, 6) * 0.35;
        D.col(0x3a3a38, MAT.paint); wire(sag, 0, 0.02);
        const a = P(t0, sag), b = P(t1, sag), ci = Math.floor(hash01(seed, 4) * BANNER.length);
        D.col(BANNER[ci], MAT.cloth);
        D.sheet(a[0], a[1] - h, a[2], b[0], b[1] - h, b[2], b[0], b[1], b[2], a[0], a[1], a[2]);
        D.col(BANNER[(ci + 2) % BANNER.length], MAT.cloth);
        for (const side of [0.012, -0.012]) D.quad(a[0] + ep.dx * side, a[1] - h * 0.26, a[2] + ep.dz * side, b[0] + ep.dx * side, b[1] - h * 0.26, b[2] + ep.dz * side, b[0] + ep.dx * side, b[1] - h * 0.1, b[2] + ep.dz * side, a[0] + ep.dx * side, a[1] - h * 0.1, a[2] + ep.dz * side, ep.dx * side, 0, ep.dz * side);
      } else {
        // a sagging bundle of cables
        D.col(0x1e1e1e, MAT.plastic);
        const n = 2 + Math.floor(hash01(seed, 3) * 2.5);
        for (let i = 0; i < n; i++) wire(0.3 + hash01(seed, 10 + i) * 0.7, -hash01(seed, 20 + i) * 0.5, 0.035);
      }
      made++;
    }
  }
  return made;
}
