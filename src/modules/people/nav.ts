// Where people can walk: a lane down the middle of every footpath (built lazily, only round where it is needed),
// the mapped footways, and the Marine Drive promenade. Lanes end in "ports" at junction corners; a port knows the
// port round the corner (no road to cross) and the one across its own road.
import type { City } from '../../core/city';
import type { GameContext, RoadEdge, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { offsetPolyline } from '../../core/geom';

export const STEP = 4;
export const K_SIDEWALK = 0, K_PATH = 1, K_PROM = 2;
/** density classes */
export const Z_QUIET = 0, Z_MIXED = 1, Z_OFFICE = 2, Z_BAZAAR = 3, Z_STATION = 4, Z_PROM = 5;

export interface Lane {
  id: number;
  kind: number;
  edge: RoadEdge | null;
  /** +1 = left of the edge's a->b direction */
  side: number;
  pts: Vec2[];
  cum: Float32Array;
  len: number;
  /** usable stretch (between the junction corners) */
  d0: number; d1: number;
  /** people may stray this far either side of the lane line */
  half: number;
  /** per STEP metres: 1 = free footpath, 0 = blocked, 2 = walkable but not a place to appear (path crossing a road) */
  ok: Uint8Array;
  zone: number;
  y: number;
  /** per STEP metres: the furthest sideways (away from the road) walkers may go where a stall narrows the footpath */
  squeeze?: Float32Array;
  /** per STEP metres: the nearest to the road they may go (a tree or lamp post stands on the kerb side) */
  lo?: Float32Array;
  /** stretches of kerb taken up by a stall or a parked barrow (d0, d1 pairs): nobody waits for a taxi there */
  occ?: number[];
}

export interface LanePos { x: number; z: number; dx: number; dz: number; seg: number }

const STATIONS: Vec2[] = [[-51, -328], [894, -1046]];

export class Nav {
  readonly city: City;
  readonly swY: number;
  readonly roadY = LAYERS.road;
  /** sidewalk lanes: index edgeId * 2 + (side > 0 ? 0 : 1); undefined = not built yet, null = none */
  private lanes: (Lane | null | undefined)[];
  readonly extra: Lane[] = []; // paths + promenade, ids from 2 * E upward
  private trim: Float32Array; // per port
  private partnerOf: Int32Array; // per port; -2 not computed, -1 none
  private nodeDone: Uint8Array;
  private edgeZone: Int8Array;
  /** spawn samples for paths / promenade: cell -> packed (laneIndexInExtra * 4096 + sampleIndex) */
  private extraGrid = new Map<number, number[]>();
  private tmpPos: LanePos = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  private E: number;

  constructor(ctx: GameContext) {
    const city = this.city = ctx.city;
    this.swY = ctx.active.has('roads') ? LAYERS.sidewalk : 0;
    const E = this.E = city.edges.length;
    this.lanes = new Array(E * 2);
    this.trim = new Float32Array(E * 4);
    this.partnerOf = new Int32Array(E * 4).fill(-2);
    this.nodeDone = new Uint8Array(city.nodes.length);
    try {
      for (const l of (ctx.api.roads?.lamps ?? []) as { x: number; z: number }[]) this.addObstacle(l.x, l.z, 0.12);
      for (const t of (ctx.api.nature?.trees ?? []) as { x: number; z: number; r: number }[]) this.addObstacle(t.x, t.z, Math.min(0.8, t.r || 0.3));
    } catch { /* optional */ }
    this.edgeZone = new Int8Array(E).fill(-1);
    this.buildExtras();
  }

  hasWalk(e: RoadEdge): boolean { return e.a !== e.b && this.city.sidewalkWidth(e) > 0 && e.len > 3; }

  // ------------------------------------------------------------------ junction corners

  private ensureNode(nodeId: number): void {
    if (this.nodeDone[nodeId]) return;
    this.nodeDone[nodeId] = 1;
    const city = this.city, n = city.nodes[nodeId];
    const ends: { e: RoadEdge; atA: boolean; ang: number; o: number }[] = [];
    for (const id of n.edges) {
      const e = city.edges[id];
      if (!this.hasWalk(e)) continue;
      for (const atA of [true, false]) {
        if ((atA ? e.a : e.b) !== nodeId) continue;
        const p = atA ? e.pts[1] : e.pts[e.pts.length - 2];
        ends.push({ e, atA, ang: Math.atan2(p[0] - n.x, p[1] - n.z), o: e.width / 2 + city.sidewalkWidth(e) / 2 });
      }
    }
    ends.sort((a, b) => a.ang - b.ang);
    const port = (en: { e: RoadEdge; atA: boolean }, leftOfOutward: boolean) => {
      // at node a the outward direction is a->b, so its left is side +1 (index 0); at node b it is the other way round
      const sideIdx = leftOfOutward === en.atA ? 0 : 1;
      return (en.e.id * 2 + sideIdx) * 2 + (en.atA ? 0 : 1);
    };
    if (ends.length === 1) {
      for (const l of [true, false]) { const p = port(ends[0], l); this.trim[p] = 0; this.partnerOf[p] = -1; }
      return;
    }
    for (let i = 0; i < ends.length; i++) {
      const E1 = ends[i], E2 = ends[(i + 1) % ends.length];
      let th = E2.ang - E1.ang;
      if (th <= 0) th += Math.PI * 2;
      const p1 = port(E1, true), p2 = port(E2, false);
      let d1 = 0, d2 = 0;
      if (th < Math.PI * 0.9) {
        const s = Math.sin(th), c = Math.cos(th);
        d1 = (E2.o + E1.o * c) / s; d2 = (E1.o + E2.o * c) / s;
      }
      this.trim[p1] = Math.min(Math.max(0, d1), 18, E1.e.len * 0.45);
      this.trim[p2] = Math.min(Math.max(0, d2), 18, E2.e.len * 0.45);
      this.partnerOf[p1] = p2; this.partnerOf[p2] = p1;
    }
  }

  // ------------------------------------------------------------------ lanes

  lane(id: number): Lane | null {
    if (id >= this.E * 2) return this.extra[id - this.E * 2] ?? null;
    const have = this.lanes[id];
    if (have !== undefined) return have;
    const lane = this.buildLane(id);
    this.lanes[id] = lane;
    return lane;
  }

  laneId(edgeId: number, side: number): number { return edgeId * 2 + (side > 0 ? 0 : 1); }

  private buildLane(id: number): Lane | null {
    const city = this.city, e = city.edges[id >> 1], side = id & 1 ? -1 : 1;
    if (!this.hasWalk(e)) return null;
    this.ensureNode(e.a); this.ensureNode(e.b);
    const sw = city.sidewalkWidth(e);
    const off = e.width / 2 + sw / 2;
    const pts = offsetPolyline(e.pts, side * off);
    const cum = new Float32Array(pts.length);
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const len = cum[pts.length - 1];
    if (len < 2) return null;
    let d0 = this.trim[id * 2], d1 = len - this.trim[id * 2 + 1];
    if (d0 > d1 - 0.5) { d0 = d1 = Math.min(len, Math.max(0, (d0 + d1) / 2)); }
    const lane: Lane = { id, kind: K_SIDEWALK, edge: e, side, pts, cum, len, d0, d1, half: Math.max(0.25, sw / 2 - 0.42), ok: new Uint8Array(Math.floor(len / STEP) + 2), zone: this.zoneOf(e), y: this.swY };
    // validity: on land, out of buildings, clear of every other carriageway, and not a median between two carriageways
    const pos = this.tmpPos;
    const notMe = (o: RoadEdge) => o !== e;
    const twin = (o: RoadEdge) => o !== e && o.oneway && (o.name === e.name || o.kind === e.kind);
    let good = 0, total = 0;
    for (let i = 0; i < lane.ok.length; i++) {
      const d = Math.min(len, i * STEP);
      this.at(lane, d, 0, pos);
      let ok = city.inBounds(pos.x, pos.z, 4) && city.isLand(pos.x, pos.z) && !city.buildingAt(pos.x, pos.z);
      if (ok) {
        const hit = city.nearestEdge(pos.x, pos.z, 13, notMe);
        if (hit && hit.dist < hit.edge.width / 2 + 0.3 + lane.half * 0.6) ok = false;
      }
      if (ok && e.oneway) {
        // probe outward from the footpath: a parallel one-way carriageway just beyond means this strip is the median
        const nx = pos.dz * side, nz = -pos.dx * side;
        for (const reach of [sw / 2 + 3, sw / 2 + 8]) {
          const qx = pos.x + nx * reach, qz = pos.z + nz * reach;
          const h2 = city.nearestEdge(qx, qz, 11, twin);
          if (h2 && h2.dist < h2.edge.width / 2 && Math.abs(h2.dx * pos.dx + h2.dz * pos.dz) > 0.8) { ok = false; break; }
        }
      }
      lane.ok[i] = ok ? 1 : 0;
      if (d >= d0 && d <= d1) { total++; if (ok) good++; }
      if (ok) {
        // a building that juts onto the back of the footpath, here or a couple of metres on: keep walkers to the kerb side
        const ox = pos.dz * side, oz = -pos.dx * side, h = lane.half;
        for (const al of [0, 2]) {
          const bx = pos.x + pos.dx * al, bz = pos.z + pos.dz * al;
          let lim = 9;
          if (al && city.buildingAt(bx, bz)) lim = -h;
          else if (city.buildingAt(bx + ox * h * 0.45, bz + oz * h * 0.45)) lim = -h * 0.5;
          else if (city.buildingAt(bx + ox * (h + 0.3), bz + oz * (h + 0.3))) lim = h * 0.45 - 0.35;
          if (lim < 9) {
            if (!lane.squeeze) lane.squeeze = new Float32Array(lane.ok.length).fill(9);
            lane.squeeze[i] = Math.min(lane.squeeze[i], lim);
            if (al && i + 1 < lane.squeeze.length) lane.squeeze[i + 1] = Math.min(lane.squeeze[i + 1], lim);
            if (i > 0 && !al) lane.squeeze[i - 1] = Math.min(lane.squeeze[i - 1], Math.max(lim, 0));
          }
        }
      }
    }
    if (total > 0 && good / total < 0.4) return null;
    // a single walkable cell between two blocked ones is a trap, not a footpath: anyone set down there paces into the walls
    for (let i = 0; i < lane.ok.length; i++) if (lane.ok[i] === 1 && !(i > 0 && lane.ok[i - 1] !== 0) && !(i + 1 < lane.ok.length && lane.ok[i + 1] !== 0)) lane.ok[i] = 0;
    this.applyObstacles(lane);
    return lane;
  }

  /** trees and lamp posts standing on a footpath: walkers pass them on the side with more room */
  private applyObstacles(lane: Lane): void {
    if (!this.obst.size) return;
    const pos = this.tmpPos, sgn = lane.kind === K_SIDEWALK ? lane.side : 1;
    const reach = lane.half + 0.8;
    let seg = 0;
    for (let k = 0; k < lane.ok.length; k++) {
      const d = Math.min(lane.len, k * STEP);
      this.at(lane, d, 0, pos, seg);
      seg = pos.seg;
      const px = pos.x, pz = pos.z, dx = pos.dx, dz = pos.dz;
      const cx = Math.floor(px / 8), cz = Math.floor(pz / 8);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const a = this.obst.get((gx + 4096) * 8192 + gz + 4096);
        if (!a) continue;
        for (let i = 0; i < a.length; i += 3) {
          const rx = a[i] - px, rz = a[i + 1] - pz;
          const along = rx * dx + rz * dz;
          if (along > 3.7 || along < -3.7) continue;
          const lat = (rx * dz - rz * dx) * sgn, r = a[i + 2] + 0.34;
          if (lat > reach || lat < -reach) continue;
          if (lat <= 0.05) {
            if (!lane.lo) lane.lo = new Float32Array(lane.ok.length).fill(-9);
            lane.lo[k] = Math.max(lane.lo[k], lat + r);
          } else {
            if (!lane.squeeze) lane.squeeze = new Float32Array(lane.ok.length).fill(9);
            lane.squeeze[k] = Math.min(lane.squeeze[k], lat - r);
          }
        }
      }
    }
  }

  /** other modules' solid things on the footpaths (call before any lane is built) */
  private readonly obst = new Map<number, number[]>();
  private addObstacle(x: number, z: number, r: number): void {
    const k = (Math.floor(x / 8) + 4096) * 8192 + Math.floor(z / 8) + 4096;
    let a = this.obst.get(k);
    if (!a) this.obst.set(k, (a = []));
    a.push(x, z, r);
  }

  private zoneOf(e: RoadEdge): number {
    let z = this.edgeZone[e.id];
    if (z >= 0) return z;
    const m = e.pts[e.pts.length >> 1];
    z = this.zoneAt(m[0], m[1]);
    this.edgeZone[e.id] = z;
    return z;
  }

  /** density class of a spot, from the stations and the nearest buildings */
  zoneAt(x: number, z: number): number {
    for (const s of STATIONS) if (Math.hypot(x - s[0], z - s[1]) < 240) return Z_STATION;
    let best = Infinity, zone = '';
    for (const b of this.city.buildingsNear(x, z, 45)) {
      const d = (b.c[0] - x) * (b.c[0] - x) + (b.c[1] - z) * (b.c[1] - z);
      if (d < best) { best = d; zone = b.zone; }
    }
    switch (zone) {
      case 'bazaar': return Z_BAZAAR;
      case 'fort': return Z_OFFICE;
      case 'nariman': return Z_OFFICE;
      case 'docks': case 'cuffe': case '': return Z_QUIET;
      default: return Z_MIXED;
    }
  }

  /** true in the old market streets of the north (by the nearest building; the stations do not override it) */
  bazaarAt(x: number, z: number): boolean {
    // answered per 10 m cell: it is asked thousands of times while the market is laid out
    const gx = Math.floor(x / 10), gz = Math.floor(z / 10), key = (gx + 2048) * 4096 + gz + 2048;
    let v = this.bazCache.get(key);
    if (v === undefined) {
      const cx = gx * 10 + 5, cz = gz * 10 + 5;
      let best = Infinity, zone = '';
      for (const b of this.city.buildingsNear(cx, cz, 45)) {
        const d = (b.c[0] - cx) * (b.c[0] - cx) + (b.c[1] - cz) * (b.c[1] - cz);
        if (d < best) { best = d; zone = b.zone; }
      }
      this.bazCache.set(key, (v = zone === 'bazaar'));
    }
    return v;
  }
  private bazCache = new Map<number, boolean>();

  /** marks a stretch of a lane's kerb as taken (see Lane.occ) */
  occupy(lane: Lane, d0: number, d1: number): void { (lane.occ || (lane.occ = [])).push(d0, d1); }
  kerbTaken(lane: Lane, d: number): boolean {
    const o = lane.occ;
    if (o) for (let i = 0; i < o.length; i += 2) if (d > o[i] && d < o[i + 1]) return true;
    return false;
  }

  /** Position and direction at distance d along a lane, `lat` metres to the side (positive = away from the road). */
  at(lane: Lane, d: number, lat: number, out: LanePos, hint = 0): LanePos {
    const pts = lane.pts, cum = lane.cum, n = pts.length;
    d = d < 0 ? 0 : d > lane.len ? lane.len : d;
    let i = hint < 0 ? 0 : hint > n - 2 ? n - 2 : hint;
    while (i > 0 && cum[i] > d) i--;
    while (i < n - 2 && cum[i + 1] < d) i++;
    const a = pts[i], b = pts[i + 1];
    const sl = cum[i + 1] - cum[i] || 1;
    const t = (d - cum[i]) / sl;
    let dx = (b[0] - a[0]) / sl, dz = (b[1] - a[1]) / sl;
    out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t;
    // ease the direction through bends so the sideways offset does not snap at a vertex
    const R = 2;
    const de = cum[i + 1] - d, ds = d - cum[i];
    if (de < R && i < n - 2) {
      const c = pts[i + 2], l2 = cum[i + 2] - cum[i + 1] || 1, k = 0.5 * (1 - de / R);
      dx += ((c[0] - b[0]) / l2 - dx) * k; dz += ((c[1] - b[1]) / l2 - dz) * k;
    } else if (ds < R && i > 0) {
      const c = pts[i - 1], l2 = cum[i] - cum[i - 1] || 1, k = 0.5 * (1 - ds / R);
      dx += ((a[0] - c[0]) / l2 - dx) * k; dz += ((a[1] - c[1]) / l2 - dz) * k;
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const o = lat * (lane.kind === K_SIDEWALK ? lane.side : 1);
    out.x += dz * o; out.z -= dx * o;
    out.dx = dx; out.dz = dz; out.seg = i;
    return out;
  }

  okAt(lane: Lane, d: number): number { return lane.ok[Math.min(lane.ok.length - 1, Math.max(0, Math.round(d / STEP)))]; }

  // ------------------------------------------------------------------ ports

  /** port at the start (end = 0) or end (end = 1) of a sidewalk lane */
  portOf(lane: Lane, end: number): number { return lane.kind === K_SIDEWALK ? lane.id * 2 + end : -1; }
  portLane(port: number): Lane | null { return this.lane(port >> 1); }
  portNode(port: number): number { const e = this.city.edges[port >> 2]; return port & 1 ? e.b : e.a; }
  portEdge(port: number): RoadEdge { return this.city.edges[port >> 2]; }
  /** the port round the same corner on the neighbouring road (no carriageway in between), or -1 */
  partner(port: number): number {
    const p = this.partnerOf[port];
    if (p < 0) return -1;
    const l = this.lane(p >> 1);
    return l && this.portUsable(l, p & 1) ? p : -1;
  }
  /** the port straight across the same road, or -1 */
  opposite(port: number): number {
    const p = port ^ 2;
    const l = this.lane(p >> 1);
    return l && this.portUsable(l, p & 1) ? p : -1;
  }
  private portUsable(l: Lane, end: number): boolean { return this.okAt(l, end ? l.d1 : l.d0) === 1; }
  portPos(port: number, out: LanePos): LanePos | null {
    const l = this.lane(port >> 1);
    if (!l) return null;
    return this.at(l, port & 1 ? l.d1 : l.d0, 0, out);
  }

  // ------------------------------------------------------------------ paths and the promenade

  private addExtra(kind: number, pts: Vec2[], half: number, zone: number, y: number): void {
    if (pts.length < 2) return;
    const city = this.city;
    const cum = new Float32Array(pts.length);
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const len = cum[pts.length - 1];
    if (len < 14) return;
    const idx = this.extra.length;
    const lane: Lane = { id: this.E * 2 + idx, kind, edge: null, side: 1, pts, cum, len, d0: 0.5, d1: len - 0.5, half, ok: new Uint8Array(Math.floor(len / STEP) + 2), zone, y };
    const pos = this.tmpPos;
    let good = 0;
    for (let i = 0; i < lane.ok.length; i++) {
      this.at(lane, Math.min(len, i * STEP), 0, pos);
      let v = city.inBounds(pos.x, pos.z, 4) && city.isLand(pos.x, pos.z) && !city.buildingAt(pos.x, pos.z) ? 1 : 0;
      if (v && city.onRoad(pos.x, pos.z, kind === K_PATH ? half + 0.3 : 0.4)) v = kind === K_PATH ? 2 : 0;
      lane.ok[i] = v;
      if (v === 1) {
        good++;
        const k = (Math.floor(pos.x / 80) + 64) * 256 + Math.floor(pos.z / 80) + 64;
        let arr = this.extraGrid.get(k);
        if (!arr) this.extraGrid.set(k, (arr = []));
        arr.push(idx * 4096 + i);
      }
    }
    if (good < 3) lane.d1 = lane.d0; // unusable, but keep the slot so ids stay dense
    else this.applyObstacles(lane);
    this.extra.push(lane);
  }

  private buildExtras(): void {
    const city = this.city;
    const parkY = LAYERS.park;
    for (const p of city.data.paths) {
      if (p.pts.length < 2) continue;
      const m = p.pts[p.pts.length >> 1];
      const zone = city.areaAt(m[0], m[1]) ? Z_MIXED : this.zoneAt(m[0], m[1]);
      this.addExtra(K_PATH, p.pts, p.kind === 'pedestrian' ? 2.2 : 0.8, zone, city.areaAt(m[0], m[1]) ? parkY : this.swY);
    }
    // promenade: three walking lines inland of the sea wall, cut wherever the ground is not free
    const wall = city.seaWall;
    if (wall.length > 4) {
      for (const off of [3.3, 6.0, 8.8]) {
        const line = offsetPolyline(wall, off);
        let run: Vec2[] = [];
        const flush = () => { if (run.length > 4) this.addExtra(K_PROM, run, off < 4 ? 1.0 : 1.2, Z_PROM, this.swY); run = []; };
        for (const p of line) {
          if (city.isFreeGround(p[0], p[1], 1.2) && city.isLand(p[0] - 1.5, p[1])) run.push(p); else flush();
          if (run.length > 900) flush();
        }
        flush();
      }
    }
  }

  /** a random usable spot on a path or promenade lane within ~80 m of (x, z); returns the lane or null and sets out.d */
  randomExtra(x: number, z: number, rnd: number, out: { d: number }, promOnly = false): Lane | null {
    const k = (Math.floor(x / 80) + 64) * 256 + Math.floor(z / 80) + 64;
    const arr = this.extraGrid.get(k);
    if (!arr || !arr.length) return null;
    const v = arr[Math.min(arr.length - 1, Math.floor(rnd * arr.length))];
    const lane = this.extra[Math.floor(v / 4096)];
    if (promOnly && lane.kind !== K_PROM) return null;
    out.d = Math.min(lane.d1, Math.max(lane.d0, (v % 4096) * STEP));
    return lane;
  }

  /** the footpath nearest to (x, z): returns the lane or null and sets out.d (distance along it) */
  nearestSidewalk(x: number, z: number, maxDist: number, out: { d: number }, preferSide = 0): Lane | null {
    const hit = this.city.nearestEdge(x, z, maxDist, this.walkFilter);
    if (!hit) return null;
    const first = preferSide || hit.side;
    for (const side of [first, -first]) {
      const lane = this.lane(this.laneId(hit.edge.id, side));
      if (!lane || lane.d1 - lane.d0 < 1) continue;
      const d = Math.min(lane.d1, Math.max(lane.d0, (hit.d / hit.edge.len) * lane.len));
      if (this.okAt(lane, d) !== 1) continue;
      out.d = d;
      return lane;
    }
    return null;
  }
  private walkFilter = (e: RoadEdge) => this.hasWalk(e);

  /**
   * Nearest place on a footpath beside a drivable road where a taxi can pull up: a point just inside the kerb and the
   * heading of the traffic that passes it.
   */
  findKerbSpot(x: number, z: number, maxDist = 40): { x: number; z: number; heading: number } | null {
    const city = this.city;
    let best: { x: number; z: number; heading: number } | null = null, bd = maxDist;
    const tried: RoadEdge[] = [];
    const pos = this.tmpPos;
    for (let n = 0; n < 4; n++) {
      const hit = city.nearestEdge(x, z, maxDist + 14, (e) => this.hasWalk(e) && !tried.includes(e));
      if (!hit) break;
      tried.push(hit.edge);
      for (const side of [hit.side, -hit.side]) {
        const lane = this.lane(this.laneId(hit.edge.id, side));
        if (!lane || lane.d1 - lane.d0 < 2) continue;
        const dc = Math.min(lane.d1, Math.max(lane.d0, (hit.d / hit.edge.len) * lane.len));
        // walk outwards from the closest point to the first free sample
        // (in 2 m steps, so a free gap between two stalls is found)
        for (let s = 0; s * 2 <= maxDist; s++) {
          let found = false;
          for (const sg of s ? [1, -1] : [1]) {
            const d = dc + sg * s * 2;
            if (d < lane.d0 || d > lane.d1 || this.okAt(lane, d) !== 1 || this.kerbTaken(lane, d)) continue;
            this.at(lane, d, -(lane.half - 0.25), pos);
            const dist = Math.hypot(pos.x - x, pos.z - z);
            if (dist < bd) {
              bd = dist;
              // India keeps left: the a->b stream runs beside the left footpath; on a one-way road both kerbs see a->b
              const fwd = side > 0 || hit.edge.oneway;
              best = { x: pos.x, z: pos.z, heading: Math.atan2(fwd ? pos.dx : -pos.dx, fwd ? pos.dz : -pos.dz) };
            }
            found = true;
          }
          if (found) break;
        }
      }
      if (best && bd < 6) break;
    }
    return best;
  }
}
