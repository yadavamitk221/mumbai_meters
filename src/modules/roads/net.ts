// Road network geometry shared by every builder in this module: rounded centre lines, a fine spatial index for
// "is this point on somebody's carriageway" tests, junction corner fillets and the distance at which each road
// mouth clears its junction.
import type { City } from '../../core/city';
import type { RoadEdge } from '../../core/types';

export interface Geo {
  edge: RoadEdge;
  id: number;
  /** number of vertices of the rounded centre line */
  n: number;
  x: Float32Array; z: Float32Array;
  cum: Float32Array;
  len: number;
  /** mitre vector at each vertex, pointing LEFT of a->b, length >= 1 (multiply by a lateral offset) */
  mx: Float32Array; mz: Float32Array;
  half: number;
  /** footpath width (0 = none) */
  sw: number;
  /** main road: painted kerbs, lamps, edge lines */
  main: boolean;
  /** distance from node a / node b at which the carriageway is clear of the junction (markings stop here) */
  mouth: [number, number];
  /** fillet trim distances for the footpath runs: [a-left, a-right, b-left, b-right] */
  trim: [number, number, number, number];
}

export interface Corner {
  node: number;
  /** tangent points on the kerb of edge i / edge j, and the sharp kerb intersection they round off */
  ax: number; az: number; bx: number; bz: number; cx: number; cz: number;
  /** outer footpath points at the tangent points and the outer corner */
  oax: number; oaz: number; obx: number; obz: number; ocx: number; ocz: number;
  swA: number; swB: number;
  painted: boolean;
  gi: Geo; gj: Geo;
}

export interface Sample { x: number; z: number; dx: number; dz: number; mx: number; mz: number }

const CELL = 8;
const PAD = 3.7;
const gkey = (cx: number, cz: number) => (cx + 2048) * 8192 + (cz + 2048);

export class Net {
  readonly geos: Geo[] = [];
  readonly corners: Corner[] = [];
  /** per node: edge ends sorted by bearing */
  readonly ends: { g: Geo; atA: boolean; phi: number; dx: number; dz: number }[][] = [];
  private grid = new Map<number, number[]>();
  /** id of the edge that gave the last clear() result */
  hit = -1;

  constructor(readonly city: City) {
    for (const e of city.edges) this.geos.push(makeGeo(e, city));
    for (const g of this.geos) {
      const pad = g.half + PAD;
      for (let i = 0; i < g.n - 1; i++) {
        const x0 = Math.min(g.x[i], g.x[i + 1]) - pad, x1 = Math.max(g.x[i], g.x[i + 1]) + pad;
        const z0 = Math.min(g.z[i], g.z[i + 1]) - pad, z1 = Math.max(g.z[i], g.z[i + 1]) + pad;
        const v = g.id * 4096 + i;
        for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
          for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
            const k = gkey(cx, cz);
            const arr = this.grid.get(k);
            if (arr) arr.push(v); else this.grid.set(k, [v]);
          }
      }
    }
    this.buildCorners();
    this.buildMouths();
  }

  /**
   * Signed distance from (x, z) to the nearest carriageway edge (negative = on a carriageway), ignoring edges
   * ex1 / ex2. Distances larger than ~3.7 m are reported as 3.7.
   */
  clear(x: number, z: number, ex1 = -1, ex2 = -1): number {
    const arr = this.grid.get(gkey(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = PAD;
    this.hit = -1;
    if (!arr) return best;
    const geos = this.geos;
    for (let k = 0; k < arr.length; k++) {
      const v = arr[k], id = (v / 4096) | 0;
      if (id === ex1 || id === ex2) continue;
      const g = geos[id], i = v & 4095;
      const ax = g.x[i], az = g.z[i], vx = g.x[i + 1] - ax, vz = g.z[i + 1] - az;
      const l2 = vx * vx + vz * vz;
      let t = l2 > 0 ? ((x - ax) * vx + (z - az) * vz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + vx * t - x, pz = az + vz * t - z;
      const d = Math.sqrt(px * px + pz * pz) - g.half;
      if (d < best) { best = d; this.hit = id; }
    }
    return best;
  }

  /** True when the point is at least `margin` metres away from every carriageway. */
  free(x: number, z: number, margin = 0, ex = -1): boolean { return this.clear(x, z, ex) >= margin; }

  /** Point on edge `g` at distance d from node a, shifted `lat` metres to the left (uses the same mitres as the ribbons). */
  sample(g: Geo, d: number, lat: number, out: Sample): Sample {
    d = d < 0 ? 0 : d > g.len ? g.len : d;
    let i = 0;
    const c = g.cum, n = g.n;
    while (i < n - 2 && c[i + 1] < d) i++;
    const sl = c[i + 1] - c[i] || 1;
    const t = (d - c[i]) / sl;
    const mx = g.mx[i] + (g.mx[i + 1] - g.mx[i]) * t, mz = g.mz[i] + (g.mz[i + 1] - g.mz[i]) * t;
    out.x = g.x[i] + (g.x[i + 1] - g.x[i]) * t + mx * lat;
    out.z = g.z[i] + (g.z[i + 1] - g.z[i]) * t + mz * lat;
    out.dx = (g.x[i + 1] - g.x[i]) / sl; out.dz = (g.z[i + 1] - g.z[i]) / sl;
    out.mx = mx; out.mz = mz;
    return out;
  }

  private buildCorners(): void {
    const city = this.city, S: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };
    for (const node of city.nodes) {
      const ends: { g: Geo; atA: boolean; phi: number; dx: number; dz: number }[] = [];
      for (const id of new Set(node.edges)) {
        const g = this.geos[id], e = g.edge;
        for (const atA of [true, false]) {
          if ((atA ? e.a : e.b) !== node.id) continue;
          const d = Math.min(g.len, 7);
          this.sample(g, atA ? d : g.len - d, 0, S);
          let dx = S.x - node.x, dz = S.z - node.z;
          const l = Math.hypot(dx, dz) || 1;
          dx /= l; dz /= l;
          ends.push({ g, atA, phi: Math.atan2(dz, dx), dx, dz });
        }
      }
      ends.sort((p, q) => p.phi - q.phi);
      this.ends[node.id] = ends;
      if (ends.length < 3) continue;
      for (let k = 0; k < ends.length; k++) {
        const I = ends[k], J = ends[(k + 1) % ends.length];
        if (I === J || I.g === J.g) continue;
        let th = J.phi - I.phi;
        if (th <= 0) th += Math.PI * 2;
        if (th < 0.61 || th > 2.62) continue; // 35 .. 150 degrees
        const gi = I.g, gj = J.g, hi = gi.half, hj = gj.half;
        const sn = Math.sin(th), cs = Math.cos(th);
        const ai = (hj + hi * cs) / sn, aj = (hi + hj * cs) / sn;
        if (ai < 0 || aj < 0) continue;
        if (gi.sw <= 0 && gj.sw <= 0 && (gi.edge.kind === 'service' || gj.edge.kind === 'service')) {
          // no kerbs at all here; a little asphalt fillet is still nice but not needed
        }
        const rOf = (g: Geo) => (g.main ? 4.2 : g.edge.kind === 'tertiary' ? 3.4 : 2.4);
        let t = Math.min(rOf(gi), rOf(gj)) / Math.tan(th / 2);
        t = Math.min(t, 6.5, gi.len * 0.46 - ai, gj.len * 0.46 - aj);
        if (t < 0.7) continue;
        // i's right-hand kerb (seen leaving the node) and j's left-hand kerb bound the corner
        const rix = -I.dz, riz = I.dx, ljx = J.dz, ljz = -J.dx;
        const cx = node.x + I.dx * ai + rix * hi, cz = node.z + I.dz * ai + riz * hi;
        const latI = I.atA ? -1 : 1, latJ = J.atA ? 1 : -1; // geo-left sign of that kerb
        const si = ai + t, sj = aj + t;
        this.sample(gi, I.atA ? si : gi.len - si, latI * hi, S);
        const ax = S.x, az = S.z;
        this.sample(gi, I.atA ? si : gi.len - si, latI * (hi + gi.sw), S);
        const oax = S.x, oaz = S.z;
        this.sample(gj, J.atA ? sj : gj.len - sj, latJ * hj, S);
        const bx = S.x, bz = S.z;
        this.sample(gj, J.atA ? sj : gj.len - sj, latJ * (hj + gj.sw), S);
        const obx = S.x, obz = S.z;
        // the straight-line model must agree with the real (possibly curved) kerbs, or the corner would not meet them
        if (Math.hypot(ax - (cx + I.dx * t), az - (cz + I.dz * t)) > 0.8 || Math.hypot(bx - (cx + J.dx * t), bz - (cz + J.dz * t)) > 0.8) continue;
        const aiO = (hj + gj.sw + (hi + gi.sw) * cs) / sn;
        const ocx = node.x + I.dx * aiO + rix * (hi + gi.sw), ocz = node.z + I.dz * aiO + riz * (hi + gi.sw);
        // reject corners that some third road cuts through
        const mx = (ax + 2 * cx + bx) / 4, mz = (az + 2 * cz + bz) / 4;
        let bxn = rix + ljx, bzn = riz + ljz; // points into the footpath corner
        const bl = Math.hypot(bxn, bzn) || 1;
        bxn /= bl; bzn /= bl;
        if (this.clear(mx + bxn * 0.25, mz + bzn * 0.25) < 0) continue;
        if (this.clear(ax + rix * 0.2, az + riz * 0.2, gi.id) < 0 || this.clear(bx + ljx * 0.2, bz + ljz * 0.2, gj.id) < 0) continue;
        if ((gi.sw > 0 || gj.sw > 0) && this.clear(ocx, ocz) < -0.05) continue;
        this.corners.push({ node: node.id, ax, az, bx, bz, cx, cz, oax, oaz, obx, obz, ocx, ocz, swA: gi.sw, swB: gj.sw, painted: gi.main || gj.main, gi, gj });
        gi.trim[(I.atA ? 0 : 2) + (latI > 0 ? 0 : 1)] = si;
        gj.trim[(J.atA ? 0 : 2) + (latJ > 0 ? 0 : 1)] = sj;
      }
    }
  }

  private buildMouths(): void {
    const city = this.city, S: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };
    for (const g of this.geos) {
      for (let end = 0; end < 2; end++) {
        const nodeId = end === 0 ? g.edge.a : g.edge.b;
        const deg = city.nodes[nodeId].edges.length;
        if (deg <= 1) { g.mouth[end] = 0; continue; }
        const cap = Math.min(g.len * 0.5, 45);
        let m = 0;
        if (deg === 2) {
          const other = city.nodes[nodeId].edges.find((id) => id !== g.id);
          const o = other === undefined ? g.edge : city.edges[other];
          if (o.width === g.edge.width && o.lanes === g.edge.lanes && o.oneway === g.edge.oneway) { g.mouth[end] = 0; continue; }
        }
        const lat = g.half - 0.15;
        for (let d = 0; d <= cap; d += 0.75) {
          const dd = end === 0 ? d : g.len - d;
          this.sample(g, dd, lat, S);
          const c1 = this.clear(S.x, S.z, g.id);
          this.sample(g, dd, -lat, S);
          const c2 = this.clear(S.x, S.z, g.id);
          if (c1 >= 0 && c2 >= 0) break;
          m = d + 0.75;
        }
        m = Math.max(m, g.trim[end * 2], g.trim[end * 2 + 1]);
        if (deg >= 3) m = Math.max(m, city.junctionRadius(nodeId) - 1.5);
        g.mouth[end] = Math.min(m, g.len * 0.5);
      }
    }
  }
}

function makeGeo(e: RoadEdge, city: City): Geo {
  // 1. round the bends
  const src = e.pts;
  const px: number[] = [src[0][0]], pz: number[] = [src[0][1]];
  const push = (x: number, z: number) => {
    const k = px.length - 1;
    if (Math.hypot(x - px[k], z - pz[k]) > 0.06) { px.push(x); pz.push(z); }
  };
  for (let i = 1; i < src.length - 1; i++) {
    const a = src[i - 1], p = src[i], b = src[i + 1];
    let u1x = p[0] - a[0], u1z = p[1] - a[1], u2x = b[0] - p[0], u2z = b[1] - p[1];
    const l1 = Math.hypot(u1x, u1z), l2 = Math.hypot(u2x, u2z);
    if (l1 < 1e-3 || l2 < 1e-3) { push(p[0], p[1]); continue; }
    u1x /= l1; u1z /= l1; u2x /= l2; u2z /= l2;
    const tau = Math.acos(Math.max(-1, Math.min(1, u1x * u2x + u1z * u2z)));
    if (tau < 0.035) { push(p[0], p[1]); continue; }
    const d = Math.min(8, 1.2 / Math.sin(tau / 2), l1 * 0.5, l2 * 0.5);
    const steps = Math.max(2, Math.min(8, Math.ceil(tau / 0.11)));
    const sx = p[0] - u1x * d, sz = p[1] - u1z * d, ex = p[0] + u2x * d, ez = p[1] + u2z * d;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, w0 = (1 - t) * (1 - t), w1 = 2 * t * (1 - t), w2 = t * t;
      push(sx * w0 + p[0] * w1 + ex * w2, sz * w0 + p[1] * w1 + ez * w2);
    }
  }
  const last = src[src.length - 1];
  if (px.length > 1 && Math.hypot(last[0] - px[px.length - 1], last[1] - pz[pz.length - 1]) <= 0.06) { px.pop(); pz.pop(); }
  px.push(last[0]); pz.push(last[1]);
  if (px.length < 2) { px.push(last[0] + 0.01); pz.push(last[1]); }

  const n = px.length;
  const x = Float32Array.from(px), z = Float32Array.from(pz);
  const cum = new Float32Array(n), mx = new Float32Array(n), mz = new Float32Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let d1x = x[i] - x[a], d1z = z[i] - z[a], d2x = x[b] - x[i], d2z = z[b] - z[i];
    let l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
    if (l1 < 1e-6) { d1x = d2x; d1z = d2z; l1 = l2; }
    if (l2 < 1e-6) { d2x = d1x; d2z = d1z; l2 = l1; }
    if (l1 < 1e-6) { mx[i] = 1; mz[i] = 0; continue; }
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    const n1x = d1z, n1z = -d1x, n2x = d2z, n2z = -d2x;
    let sx = n1x + n2x, sz = n1z + n2z;
    const sl = Math.hypot(sx, sz);
    if (sl < 1e-6) { mx[i] = n1x; mz[i] = n1z; continue; }
    sx /= sl; sz /= sl;
    const k = Math.min(2.2, 1 / Math.max(0.05, sx * n1x + sz * n1z));
    mx[i] = sx * k; mz[i] = sz * k;
  }
  const main = e.kind === 'trunk' || e.kind === 'primary' || e.kind === 'secondary';
  return { edge: e, id: e.id, n, x, z, cum, len: cum[n - 1], mx, mz, half: e.width / 2, sw: city.sidewalkWidth(e), main, mouth: [0, 0], trim: [0, 0, 0, 0] };
}
