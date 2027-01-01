import type { Area, Building, CityData, RoadEdge, RoadNode, Vec2 } from './types';
import { closestOnSegment, pointInPoly } from './geom';

export interface EdgePoint { x: number; z: number; dx: number; dz: number }

export interface RoadHit {
  edge: RoadEdge;
  /** distance along the edge from node a, metres */
  d: number;
  /** lateral distance from the centre line, metres (>= 0) */
  dist: number;
  /** +1 when the query point is LEFT of the a->b direction, -1 when right */
  side: 1 | -1;
  /** closest point on the centre line and the a->b unit tangent there */
  x: number; z: number; dx: number; dz: number;
}

export interface Hop { edge: RoadEdge; /** true = travelling a->b */ forward: boolean }
export interface Route { nodes: number[]; hops: Hop[]; length: number }

const CELL = 50;
/** height of the z bands the land ring is sorted into for isLandExact() */
const LAND_BAND = 12;
const key = (cx: number, cz: number) => (cx + 512) * 4096 + (cz + 512);

/** Read-only view of the city with spatial queries. Build once, share through ctx.city. */
export class City {
  readonly data: CityData;
  readonly nodes: RoadNode[];
  readonly edges: RoadEdge[];
  readonly buildings: Building[];
  readonly areas: Area[];
  readonly halfX: number;
  readonly halfZ: number;

  /**
   * The Marine Drive sea wall: the stretch of the west coastline that runs beside Marine Drive, ordered north -> south,
   * resampled every ~4 m. The sea is on the RIGHT of this line's direction of travel... i.e. to the west.
   * The promenade is the strip of land between this line and the nearest Marine Drive kerb.
   */
  readonly seaWall: Vec2[] = [];

  private cum: Float32Array[] = [];
  private segGrid = new Map<number, number[]>(); // packed edgeId * 1024 + segIndex
  private bldGrid = new Map<number, number[]>();
  private areaGrid = new Map<number, number[]>();
  private landGrid: Uint8Array;
  /** scratch results of the last nearestEdge() search (see onRoad) */
  private lastD2 = 0;
  private lastEdge = -1;
  private noHit = false;
  private landBands: Float64Array[] = [];
  private bandZ0 = 0;
  private landRes = 10;
  private landW: number;
  private landH: number;
  private landX0: number;
  private landZ0: number;
  private tmp = { t: 0, x: 0, z: 0, d2: 0 };

  constructor(data: CityData) {
    this.data = data;
    this.nodes = data.nodes;
    this.edges = data.edges;
    this.buildings = data.buildings;
    this.areas = data.areas;
    this.halfX = data.meta.halfX;
    this.halfZ = data.meta.halfZ;

    for (const e of this.edges) {
      const c = new Float32Array(e.pts.length);
      for (let i = 1; i < e.pts.length; i++) {
        c[i] = c[i - 1] + Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]);
        const a = e.pts[i - 1], b = e.pts[i];
        this.rasterBox(this.segGrid, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), e.id * 1024 + (i - 1));
      }
      this.cum.push(c);
    }
    const ringBox = (grid: Map<number, number[]>, pts: Vec2[], id: number) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      this.rasterBox(grid, x0, z0, x1, z1, id);
    };
    for (const b of this.buildings) ringBox(this.bldGrid, b.pts, b.id);
    for (const a of this.areas) ringBox(this.areaGrid, a.pts, a.id);

    // Marine Drive sea wall
    {
      const md = (e: RoadEdge) => e.name === 'Marine Drive';
      const west = data.coast[0] || [];
      let prev: Vec2 | null = null;
      for (let i = 1; i < west.length; i++) {
        const a = west[i - 1], b = west[i];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const k = Math.max(1, Math.round(l / 4));
        for (let j = 0; j <= k; j++) {
          const p: Vec2 = [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k];
          if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 2) continue;
          if (!this.inBounds(p[0], p[1], 6) || !this.nearestEdge(p[0], p[1], 70, md)) continue;
          this.seaWall.push(p); prev = p;
        }
      }
    }

    // coarse land mask (10 m cells) so isLand() is O(1)
    const m = 200;
    this.landX0 = -this.halfX - m; this.landZ0 = -this.halfZ - m;
    this.landW = Math.ceil((2 * (this.halfX + m)) / this.landRes);
    this.landH = Math.ceil((2 * (this.halfZ + m)) / this.landRes);
    this.landGrid = new Uint8Array(this.landW * this.landH);
    this.buildLandBands();
    for (let j = 0; j < this.landH; j++)
      for (let i = 0; i < this.landW; i++)
        this.landGrid[j * this.landW + i] = this.isLandExact(this.landX0 + (i + 0.5) * this.landRes, this.landZ0 + (j + 0.5) * this.landRes) ? 1 : 0;
  }

  /**
   * The land ring has a few hundred edges and isLandExact() is called tens of thousands of times while the city is
   * built (and every frame by the player). Sort the edges into horizontal bands of z so a test only looks at the
   * handful of edges that can cross its ray; the arithmetic per edge is the same as pointInPoly's.
   */
  private buildLandBands() {
    const pts = this.data.land;
    let z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
    this.bandZ0 = z0;
    const n = Math.max(1, Math.ceil((z1 - z0) / LAND_BAND) + 1);
    const lists: number[][] = Array.from({ length: n }, () => []);
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const zi = pts[i][1], zj = pts[j][1];
      const b0 = Math.floor((Math.min(zi, zj) - z0) / LAND_BAND), b1 = Math.floor((Math.max(zi, zj) - z0) / LAND_BAND);
      for (let b = b0; b <= b1; b++) lists[b].push(pts[i][0], zi, pts[j][0], zj);
    }
    this.landBands = lists.map((l) => new Float64Array(l));
  }

  static async load(url: string): Promise<City> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`city data ${url}: ${res.status}`);
    return new City((await res.json()) as CityData);
  }

  private rasterBox(grid: Map<number, number[]>, x0: number, z0: number, x1: number, z1: number, v: number) {
    const cx0 = Math.floor(x0 / CELL), cx1 = Math.floor(x1 / CELL), cz0 = Math.floor(z0 / CELL), cz1 = Math.floor(z1 / CELL);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = key(cx, cz);
        let arr = grid.get(k);
        if (!arr) grid.set(k, (arr = []));
        arr.push(v);
      }
  }

  // ------------------------------------------------------------------ bounds / land

  /** True when (x, z) is inside the playable rectangle, shrunk by `margin` metres. */
  inBounds(x: number, z: number, margin = 0): boolean {
    return Math.abs(x) <= this.halfX - margin && Math.abs(z) <= this.halfZ - margin;
  }

  /** True on land, false over the sea. Exact polygon test. */
  isLandExact(x: number, z: number): boolean {
    const band = this.landBands[Math.floor((z - this.bandZ0) / LAND_BAND)];
    if (!band) return false; // north or south of the whole ring (or z is not a number)
    let inside = false;
    for (let k = 0; k < band.length; k += 4) {
      const xi = band[k], zi = band[k + 1], xj = band[k + 2], zj = band[k + 3];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }

  /** Fast approximate land test (10 m cells). */
  isLand(x: number, z: number): boolean {
    const i = Math.floor((x - this.landX0) / this.landRes), j = Math.floor((z - this.landZ0) / this.landRes);
    if (i < 0 || j < 0 || i >= this.landW || j >= this.landH) return this.isLandExact(x, z);
    return this.landGrid[j * this.landW + i] === 1;
  }

  // ------------------------------------------------------------------ roads

  /** Position and unit tangent at distance `d` metres along an edge (measured from node a). */
  edgePoint(edge: RoadEdge, d: number, out: EdgePoint = { x: 0, z: 0, dx: 0, dz: 1 }): EdgePoint {
    const c = this.cum[edge.id], pts = edge.pts;
    d = d < 0 ? 0 : d > edge.len ? edge.len : d;
    let i = 1;
    while (i < pts.length - 1 && c[i] < d) i++;
    const a = pts[i - 1], b = pts[i];
    const seg = c[i] - c[i - 1] || 1;
    const t = (d - c[i - 1]) / seg;
    out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t;
    out.dx = (b[0] - a[0]) / seg; out.dz = (b[1] - a[1]) / seg;
    return out;
  }

  /** Cumulative distance of each vertex of an edge from node a. */
  edgeCumulative(edge: RoadEdge): Float32Array { return this.cum[edge.id]; }

  /** Closest road centre line to a point, or null if none within maxDist. */
  nearestEdge(x: number, z: number, maxDist = 60, filter?: (e: RoadEdge) => boolean): RoadHit | null {
    // (the cell order decides ties between segments that meet at a node: keep it as it is, placements depend on it)
    const r = Math.ceil(maxDist / CELL);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = maxDist * maxDist, bestEdge = -1, bestSeg = 0, bt = 0, bx = 0, bz = 0;
    const tmp = this.tmp;
    for (let i = cx - r; i <= cx + r; i++)
      for (let j = cz - r; j <= cz + r; j++) {
        const arr = this.segGrid.get(key(i, j));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const v = arr[k];
          const e = this.edges[(v / 1024) | 0], s = v % 1024;
          if (filter && !filter(e)) continue;
          const a = e.pts[s], b = e.pts[s + 1];
          closestOnSegment(x, z, a[0], a[1], b[0], b[1], tmp);
          if (tmp.d2 < best) { best = tmp.d2; bestEdge = e.id; bestSeg = s; bt = tmp.t; bx = tmp.x; bz = tmp.z; }
        }
      }
    this.lastD2 = best; this.lastEdge = bestEdge;
    if (bestEdge < 0 || this.noHit) return null;
    const e = this.edges[bestEdge], a = e.pts[bestSeg], b = e.pts[bestSeg + 1];
    const c = this.cum[bestEdge];
    const sl = c[bestSeg + 1] - c[bestSeg] || 1;
    const dx = (b[0] - a[0]) / sl, dz = (b[1] - a[1]) / sl;
    const cross = dx * (z - bz) - dz * (x - bx); // > 0 => point is to the right of travel in (x,z)
    return { edge: e, d: c[bestSeg] + bt * sl, dist: Math.sqrt(best), side: cross > 0 ? -1 : 1, x: bx, z: bz, dx, dz };
  }

  /** True when the point is on a carriageway (within half the road width + margin of a centre line). */
  onRoad(x: number, z: number, margin = 0): boolean {
    // same search as nearestEdge(), without building its result object: this is called for every walker, all the time
    this.noHit = true;
    this.nearestEdge(x, z, 14 + margin);
    this.noHit = false;
    return this.lastEdge >= 0 && Math.sqrt(this.lastD2) <= this.edges[this.lastEdge].width / 2 + margin;
  }

  nearestNode(x: number, z: number, filter?: (n: RoadNode) => boolean): RoadNode {
    let best = this.nodes[0], bd = Infinity;
    for (const n of this.nodes) {
      if (filter && !filter(n)) continue;
      const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  otherNode(edge: RoadEdge, nodeId: number): number { return edge.a === nodeId ? edge.b : edge.a; }

  /** Edges a vehicle may leave this node on (respects one-way streets). */
  outgoing(nodeId: number): Hop[] {
    const out: Hop[] = [];
    for (const id of this.nodes[nodeId].edges) {
      const e = this.edges[id];
      if (e.a === nodeId) out.push({ edge: e, forward: true });
      if (e.b === nodeId && !e.oneway && e.a !== e.b) out.push({ edge: e, forward: false });
    }
    return out;
  }

  /** Radius of the junction area around a node: lane markings, stop lines and kerbs should stay outside it. 0 for plain bends. */
  junctionRadius(nodeId: number): number {
    const n = this.nodes[nodeId];
    if (n.edges.length < 3) return 0;
    let w = 0;
    for (const id of n.edges) w = Math.max(w, this.edges[id].width);
    return w / 2 + 2;
  }

  /** Lanes available in one direction of travel. */
  laneCount(edge: RoadEdge): number { return edge.oneway ? edge.lanes : Math.max(1, Math.floor(edge.lanes / 2)); }

  /** Width of one lane, metres. */
  laneWidth(edge: RoadEdge): number {
    const usable = edge.width - 0.8;
    return edge.oneway ? usable / edge.lanes : usable / (2 * this.laneCount(edge));
  }

  /**
   * Sideways offset of a lane centre from the edge centre line, metres, measured to the LEFT of the a->b direction
   * (feed it straight to geom.offsetPolyline). India drives on the LEFT.
   * lane 0 is the lane nearest the road centre / median (fast lane); lane laneCount-1 is the kerb lane.
   * `forward` = travelling a->b.
   */
  laneOffset(edge: RoadEdge, lane: number, forward: boolean): number {
    const lw = this.laneWidth(edge);
    if (edge.oneway) return (lane - (edge.lanes - 1) / 2) * lw;
    const off = (lane + 0.5) * lw;
    return forward ? off : -off;
  }

  /** Width of the footpath beside a road, metres (0 = none). Its inner edge is the kerb at edge.width / 2. */
  sidewalkWidth(edge: RoadEdge): number {
    if (edge.bridge || edge.link) return 0;
    switch (edge.kind) {
      case 'trunk': case 'primary': return 3.2;
      case 'secondary': return 3;
      case 'tertiary': return 2.4;
      case 'residential': case 'unclassified': case 'living_street': return 1.8;
      default: return 0;
    }
  }

  /** Shortest drivable route between two nodes (A*, respects one-way streets). */
  findPath(from: number, to: number): Route | null {
    const N = this.nodes.length;
    const g = new Float32Array(N).fill(Infinity);
    const prevNode = new Int32Array(N).fill(-1);
    const prevEdge = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const tn = this.nodes[to];
    const h = (i: number) => Math.hypot(this.nodes[i].x - tn.x, this.nodes[i].z - tn.z);
    const open: number[] = [from];
    const f = new Float32Array(N).fill(Infinity);
    g[from] = 0; f[from] = h(from);
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi];
      open[bi] = open[open.length - 1]; open.pop();
      if (cur === to) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      for (const hop of this.outgoing(cur)) {
        const nb = hop.forward ? hop.edge.b : hop.edge.a;
        if (closed[nb]) continue;
        const speedBias = hop.edge.kind === 'service' ? 1.6 : hop.edge.kind === 'residential' ? 1.2 : 1;
        const ng = g[cur] + hop.edge.len * speedBias;
        if (ng < g[nb]) { g[nb] = ng; f[nb] = ng + h(nb); prevNode[nb] = cur; prevEdge[nb] = hop.edge.id; open.push(nb); }
      }
    }
    if (from !== to && prevNode[to] < 0) return null;
    const nodes: number[] = [to], hops: Hop[] = [];
    let length = 0;
    for (let n = to; n !== from; n = prevNode[n]) {
      const e = this.edges[prevEdge[n]];
      hops.push({ edge: e, forward: e.b === n && e.a === prevNode[n] });
      length += e.len;
      nodes.push(prevNode[n]);
    }
    nodes.reverse(); hops.reverse();
    return { nodes, hops, length };
  }

  // ------------------------------------------------------------------ buildings / areas

  /**
   * Registers a building generated at runtime (e.g. infill on vacant frontage) so buildingAt / buildingsNear see it.
   * `b.id` must equal `city.buildings.length`. The caller adds its own collider and draws it.
   */
  addBuilding(b: Building): void {
    if (b.id !== this.buildings.length) throw new Error('addBuilding: id must be the next index');
    this.buildings.push(b);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of b.pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
    this.rasterBox(this.bldGrid, x0, z0, x1, z1, b.id);
  }

  /** The building whose footprint contains the point, or null. */
  buildingAt(x: number, z: number): Building | null {
    const arr = this.bldGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!arr) return null;
    for (const id of arr) if (pointInPoly(x, z, this.buildings[id].pts)) return this.buildings[id];
    return null;
  }

  /** Buildings whose bounding boxes touch the square of half-size r around the point. */
  buildingsNear(x: number, z: number, r: number): Building[] {
    const seen = new Set<number>(), out: Building[] = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const arr = this.bldGrid.get(key(i, j));
        if (arr) for (const id of arr) if (!seen.has(id)) { seen.add(id); out.push(this.buildings[id]); }
      }
    return out;
  }

  /** Green / sports / railway area containing the point, or null (smallest match wins). */
  areaAt(x: number, z: number): Area | null {
    const arr = this.areaGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!arr) return null;
    let best: Area | null = null;
    for (const id of arr) { const a = this.areas[id]; if (pointInPoly(x, z, a.pts) && (!best || a.area < best.area)) best = a; }
    return best;
  }

  /** All footprints that make up a landmark (some landmarks are several buildings). */
  landmark(k: string): Building[] { return this.buildings.filter((b) => b.landmark === k); }

  /** True when the spot is free ground: on land, in bounds, not in a building and not on a carriageway. */
  isFreeGround(x: number, z: number, roadMargin = 0.5): boolean {
    return this.inBounds(x, z) && this.isLand(x, z) && !this.buildingAt(x, z) && !this.onRoad(x, z, roadMargin);
  }
}
