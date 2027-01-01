// Lane geometry for AI traffic: one polyline per (edge, direction, lane), offset from the OSM centre line to the lane
// centre (India drives on the LEFT), squeezed away from kerbside parking, and trimmed back from junction areas so a
// vehicle leaving one lane path can arc smoothly onto the next.
import type { City, Hop } from '../../core/city';
import type { RoadEdge, Vec2 } from '../../core/types';
import { offsetPolyline } from '../../core/geom';

export interface LanePath {
  /** x, z pairs */
  pts: Float32Array;
  cum: Float32Array;
  n: number;
  len: number;
  edge: RoadEdge;
  fwd: boolean;
  lane: number;
  lanes: number;
  startNode: number;
  endNode: number;
  /** lane width, metres */
  lw: number;
  /** unit tangents at the start and the end */
  sdx: number; sdz: number; edx: number; edz: number;
  /** how far the path start lies beyond the edge's own start, in edge distance (used to map edge distance to path distance) */
  trim0: number;
  /** base cruising speed for this road, m/s */
  speed: number;
  /** importance of the road (higher = major), for give-way decisions */
  rank: number;
}

export interface PathPoint { x: number; z: number; dx: number; dz: number; seg: number }

const KIND_SPEED: Record<string, number> = { trunk: 13, primary: 12.5, secondary: 11.2, tertiary: 9.8, residential: 7.6, unclassified: 7.2, living_street: 5, service: 5.2 };
const KIND_RANK: Record<string, number> = { trunk: 6, primary: 6, secondary: 5, tertiary: 4, residential: 2, unclassified: 2, living_street: 1, service: 0 };

/** Position and unit tangent at distance `s` along a polyline of (x, z) pairs. `hint` = last segment index. */
export function pathAt(pts: Float32Array, cum: Float32Array, n: number, s: number, hint: number, out: PathPoint): PathPoint {
  let i = hint < 0 ? 0 : hint > n - 2 ? n - 2 : hint;
  while (i > 0 && cum[i] > s) i--;
  while (i < n - 2 && cum[i + 1] < s) i++;
  const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
  const sl = cum[i + 1] - cum[i] || 1e-6;
  let t = (s - cum[i]) / sl;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  out.x = ax + (bx - ax) * t; out.z = az + (bz - az) * t;
  out.dx = (bx - ax) / sl; out.dz = (bz - az) / sl;
  out.seg = i;
  return out;
}

export class Lanes {
  /** width of the parking strip on the left / right of each edge's a->b direction (0 = none) */
  readonly parkL: Float32Array;
  readonly parkR: Float32Array;
  /** outgoing hops per node (precomputed: city.outgoing allocates) */
  readonly out: Hop[][];
  /** unit direction of each edge leaving node a, and arriving at node b */
  readonly dirA: Float32Array;
  readonly dirB: Float32Array;
  private cache = new Map<number, LanePath>();
  /** per (edge, direction): lowest and highest lane index traffic may use (see usable()) */
  private range = new Map<number, [number, number]>();

  constructor(private city: City) {
    const E = city.edges.length;
    this.parkL = new Float32Array(E);
    this.parkR = new Float32Array(E);
    this.out = city.nodes.map((n) => city.outgoing(n.id));
    this.dirA = new Float32Array(E * 2);
    this.dirB = new Float32Array(E * 2);
    for (const e of city.edges) {
      const p = e.pts, m = p.length;
      let dx = p[1][0] - p[0][0], dz = p[1][1] - p[0][1], l = Math.hypot(dx, dz) || 1;
      this.dirA[e.id * 2] = dx / l; this.dirA[e.id * 2 + 1] = dz / l;
      dx = p[m - 1][0] - p[m - 2][0]; dz = p[m - 1][1] - p[m - 2][1]; l = Math.hypot(dx, dz) || 1;
      this.dirB[e.id * 2] = dx / l; this.dirB[e.id * 2 + 1] = dz / l;
    }
  }

  laneCount(e: RoadEdge): number { return this.city.laneCount(e); }

  /** Lane width once kerbside parking has taken its share of the carriageway. */
  laneWidth(e: RoadEdge): number {
    const usable = e.width - 0.8 - this.parkL[e.id] - this.parkR[e.id];
    return e.oneway ? usable / e.lanes : usable / (2 * this.laneCount(e));
  }

  /** Same meaning as city.laneOffset (metres to the LEFT of a->b) but keeps clear of parking strips. */
  laneOffset(e: RoadEdge, lane: number, fwd: boolean): number {
    const lw = this.laneWidth(e);
    const c = (this.parkR[e.id] - this.parkL[e.id]) / 2;
    if (e.oneway) return c + (lane - (e.lanes - 1) / 2) * lw;
    const off = (lane + 0.5) * lw;
    return c + (fwd ? off : -off);
  }

  /** How far lane paths stop short of a node. */
  trimAt(nodeId: number, e: RoadEdge): number {
    const deg = this.city.nodes[nodeId].edges.length;
    const r = deg >= 3 ? this.city.junctionRadius(nodeId) : deg === 2 ? 1.6 : 0.5;
    return Math.min(r, e.len * 0.38);
  }

  /**
   * Some footprints in the map data overhang the carriageway. Where a lane would run through one, bend the lane
   * towards the centre line until a car's kerb-side flank clears it. `offT` is the lane's offset to the left of travel.
   */
  private clearBuildings(pts: Vec2[], offT: number): void {
    if (Math.abs(offT) < 0.3) return;
    const city = this.city, sgn = offT > 0 ? 1 : -1, maxPull = Math.abs(offT) + 0.4;
    // sample every ~6 m
    const dense: Vec2[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
      for (let j = 1; j <= k; j++) dense.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
    }
    const m = dense.length, pull = new Float32Array(m), nx = new Float32Array(m), nz = new Float32Array(m);
    let any = false;
    for (let i = 0; i < m; i++) {
      const a = dense[Math.max(0, i - 1)], b = dense[Math.min(m - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      nx[i] = ((b[1] - a[1]) / l) * sgn; nz[i] = (-(b[0] - a[0]) / l) * sgn; // towards the kerb
      let p = 0;
      while (p < maxPull && (city.buildingAt(dense[i][0] + nx[i] * (1.0 - p), dense[i][1] + nz[i] * (1.0 - p)) || city.buildingAt(dense[i][0] - nx[i] * p, dense[i][1] - nz[i] * p))) p += 0.3;
      if (p > 0) { pull[i] = Math.min(maxPull, p + 0.15); any = true; }
    }
    if (!any) return;
    // ease in and out of each bend
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < m; i++) pull[i] = Math.max(pull[i], pull[i - 1] * 0.55);
      for (let i = m - 2; i >= 0; i--) pull[i] = Math.max(pull[i], pull[i + 1] * 0.55);
    }
    pts.length = 0;
    for (let i = 0; i < m; i++) pts.push([dense[i][0] - nx[i] * pull[i], dense[i][1] - nz[i] * pull[i]]);
  }

  /** The strip of an edge, as offsets to the left of a->b, that its lanes occupy. */
  private band(e: RoadEdge): [number, number] {
    const lw = this.laneWidth(e), c = (this.parkR[e.id] - this.parkL[e.id]) / 2;
    const half = e.oneway ? (e.lanes * lw) / 2 : this.laneCount(e) * lw;
    return [c - half, c + half];
  }

  /**
   * Some pairs of carriageways in the map data lie so close together that the lanes of one (usually a very wide
   * one-way road) run on top of the other, head-on. The road with lanes to spare gives up the ones that overlap:
   * this returns the range of lane indices traffic may use in one direction of an edge.
   */
  usable(e: RoadEdge, fwd: boolean): [number, number] {
    const key = e.id * 2 + (fwd ? 1 : 0);
    let r = this.range.get(key);
    if (r) return r;
    const city = this.city, n = this.laneCount(e);
    r = [0, n - 1];
    this.range.set(key, r);
    const total = e.oneway ? e.lanes : 2 * n;
    if (total < 2 || e.len < 36) return r;
    const margin = Math.min(14, e.len * 0.25);
    const pt = { x: 0, z: 0, dx: 0, dz: 1 };
    const other = (o: RoadEdge) => o.id !== e.id && !!o.bridge === !!e.bridge && o.a !== e.a && o.a !== e.b && o.b !== e.a && o.b !== e.b;
    const bad = new Float32Array(n);
    let samples = 0;
    for (let d = margin; d <= e.len - margin; d += 9) {
      city.edgePoint(e, d, pt);
      const px = pt.x, pz = pt.z, nx = pt.dz, nz = -pt.dx; // left of a->b
      samples++;
      for (let k = 0; k < n; k++) {
        const off = this.laneOffset(e, k, fwd);
        const x = px + nx * off, z = pz + nz * off;
        const hit = city.nearestEdge(x, z, 14, other);
        if (!hit) continue;
        const o = hit.edge, oTotal = o.oneway ? o.lanes : 2 * this.laneCount(o);
        // the road with fewer lanes keeps them all (ties: the lower id)
        if (oTotal > total || (oTotal === total && o.id > e.id)) continue;
        const b = this.band(o), l = hit.dist * hit.side;
        if (l > b[0] - 0.5 && l < b[1] + 0.5) bad[k]++;
      }
    }
    if (!samples) return r;
    // keep the longest run of clear lanes (at least one: the one that overlaps least)
    let best = -1, bestLen = 0, start = -1;
    for (let k = 0; k <= n; k++) {
      const ok = k < n && bad[k] / samples <= 0.3;
      if (ok && start < 0) start = k;
      if (!ok && start >= 0) { if (k - start > bestLen) { bestLen = k - start; best = start; } start = -1; }
    }
    if (best < 0) { let m = 0; for (let k = 1; k < n; k++) if (bad[k] < bad[m]) m = k; r[0] = r[1] = m; }
    else { r[0] = best; r[1] = best + bestLen - 1; }
    return r;
  }

  /** The lane path for a lane of an edge (a lane that may not be used, see usable(), gives the nearest one that may). */
  get(e: RoadEdge, fwd: boolean, lane: number): LanePath {
    const u = this.usable(e, fwd);
    lane = lane < u[0] ? u[0] : lane > u[1] ? u[1] : lane;
    const key = e.id * 32 + (fwd ? 16 : 0) + lane;
    let lp = this.cache.get(key);
    if (lp) return lp;
    const base: Vec2[] = fwd ? e.pts : e.pts.slice().reverse();
    const off = this.laneOffset(e, lane, fwd);
    const o = offsetPolyline(base, fwd ? off : -off);
    const startNode = fwd ? e.a : e.b, endNode = fwd ? e.b : e.a;
    // cumulative length of the offset line
    const m = o.length;
    const c = new Float64Array(m);
    for (let i = 1; i < m; i++) c[i] = c[i - 1] + Math.hypot(o[i][0] - o[i - 1][0], o[i][1] - o[i - 1][1]);
    const total = c[m - 1];
    const scale = total / Math.max(1e-3, e.len);
    let t0 = this.trimAt(startNode, e) * scale, t1 = total - this.trimAt(endNode, e) * scale;
    if (t1 - t0 < 1) { const mid = (t0 + t1) / 2; t0 = Math.max(0, mid - 0.5); t1 = Math.min(total, mid + 0.5); }
    const at = (s: number): Vec2 => {
      let i = 1;
      while (i < m - 1 && c[i] < s) i++;
      const sl = c[i] - c[i - 1] || 1;
      const t = (s - c[i - 1]) / sl;
      return [o[i - 1][0] + (o[i][0] - o[i - 1][0]) * t, o[i - 1][1] + (o[i][1] - o[i - 1][1]) * t];
    };
    const pts: Vec2[] = [at(t0)];
    for (let i = 1; i < m - 1; i++) if (c[i] > t0 + 0.4 && c[i] < t1 - 0.4) pts.push(o[i]);
    pts.push(at(t1));
    this.clearBuildings(pts, fwd ? off : -off);
    const n = pts.length;
    const arr = new Float32Array(n * 2), cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      arr[i * 2] = pts[i][0]; arr[i * 2 + 1] = pts[i][1];
      if (i > 0) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    const len = cum[n - 1];
    const l0 = cum[1] - cum[0] || 1, l1 = cum[n - 1] - cum[n - 2] || 1;
    const lw = this.laneWidth(e);
    lp = {
      pts: arr, cum, n, len, edge: e, fwd, lane, lanes: this.laneCount(e), startNode, endNode, lw,
      sdx: (arr[2] - arr[0]) / l0, sdz: (arr[3] - arr[1]) / l0,
      edx: (arr[n * 2 - 2] - arr[n * 2 - 4]) / l1, edz: (arr[n * 2 - 1] - arr[n * 2 - 3]) / l1,
      trim0: t0 / scale,
      speed: (KIND_SPEED[e.kind] ?? 7) * (lw < 2.5 ? 0.78 : lw < 2.9 ? 0.9 : 1) * (e.link || e.roundabout ? 0.8 : 1),
      rank: (KIND_RANK[e.kind] ?? 1) + Math.min(0.9, e.width / 30),
    };
    this.cache.set(key, lp);
    return lp;
  }
}
