// Everything painted on or worn into the asphalt, as alpha-blended decals: lane lines, stop lines, zebra crossings,
// arrows, gutter dust, repair patches, cracks, oil, manhole covers, potholes.
import type { GameContext } from '../../core/types';
import { hash01 } from '../../core/rng';
import type { DecalBatch } from './batch';
import type { Geo, Net, Sample } from './net';
import { DECAL } from './textures';
import type { Rect } from './textures';

const s1: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };
const s2: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };
const s3: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };

const WHITE: [number, number, number] = [0.93, 0.92, 0.87];
const YELLOW: [number, number, number] = [0.88, 0.68, 0.13];

/** distance from the node at which the stop line of an approach sits (beyond the mouth and the zebra crossing) */
export const STOP_AFTER_MOUTH = 3.9;

function isMinor(g: Geo): boolean { const k = g.edge.kind; return k === 'residential' || k === 'living_street' || k === 'unclassified' || k === 'service'; }

/** A painted line (or dust band) following an edge at a lateral offset, from d0 to d1. */
function ribbon(net: Net, dec: DecalBatch, g: Geo, lat: number, wid: number, d0: number, d1: number, rect: Rect, col: readonly number[], alpha: number, wear: number, step: number, vLen: number, seed: number, flipU = false): void {
  if (d1 - d0 < 0.5) return;
  const ds: number[] = [d0];
  for (let i = 0; i < g.n; i++) if (g.cum[i] > d0 + 0.3 && g.cum[i] < d1 - 0.3) ds.push(g.cum[i]);
  ds.push(d1);
  const u0 = flipU ? rect[2] : rect[0], u1 = flipU ? rect[0] : rect[2];
  const vr = rect[3] - rect[1];
  let k = 0;
  for (let i = 1; i < ds.length; i++) {
    const a = ds[i - 1], b = ds[i], m = Math.max(1, Math.ceil((b - a) / step));
    for (let j = 0; j < m; j++) {
      const da = a + ((b - a) * j) / m, db = a + ((b - a) * (j + 1)) / m;
      net.sample(g, da, lat + wid / 2, s1); const ax = s1.x, az = s1.z;
      net.sample(g, da, lat - wid / 2, s1); const bx = s1.x, bz = s1.z;
      net.sample(g, db, lat - wid / 2, s1); const cx = s1.x, cz = s1.z;
      net.sample(g, db, lat + wid / 2, s1);
      const dv = Math.min(1, (db - da) / vLen) * vr;
      const v0 = rect[1] + hash01(seed, k++) * (vr - dv), v1 = v0 + dv;
      dec.at((ax + cx) / 2, (az + cz) / 2);
      const p0 = dec.v(ax, az, u0, v1, col[0], col[1], col[2], alpha, wear);
      const p1 = dec.v(bx, bz, u1, v1, col[0], col[1], col[2], alpha, wear);
      const p2 = dec.v(cx, cz, u1, v0, col[0], col[1], col[2], alpha, wear);
      const p3 = dec.v(s1.x, s1.z, u0, v0, col[0], col[1], col[2], alpha, wear);
      dec.quad(p0, p1, p2, p3);
    }
  }
}

function dashes(net: Net, dec: DecalBatch, g: Geo, lat: number, d0: number, d1: number, dash: number, gap: number, col: readonly number[], alpha: number, wear: number): void {
  const period = dash + gap;
  const count = Math.floor((d1 - d0 + gap) / period);
  if (count < 1) return;
  const start = d0 + (d1 - d0 - (count * period - gap)) / 2;
  for (let k = 0; k < count; k++) {
    net.sample(g, start + k * period + dash / 2, lat, s1);
    dec.stamp(s1.x, s1.z, s1.dx, s1.dz, dash, 0.16, DECAL.dash, col[0], col[1], col[2], alpha, wear);
  }
}

export interface MarkingInfo {
  /** `${nodeId}:${edgeId}` -> distance of the stop line from the node */
  stop: Map<string, number>;
}

export function buildMarkings(ctx: GameContext, net: Net, dec: DecalBatch): MarkingInfo {
  const { city } = ctx;
  const info: MarkingInfo = { stop: new Map() };
  const low = ctx.quality === 'low';

  // ---- pass 1: gutter dust and junction polish (underneath everything)
  for (const g of net.geos) {
    if (g.edge.bridge) continue;
    // each gutter band ends where its own kerb turns away into the junction corner (or at the mouth if there is none)
    const t = g.trim, cap = g.len / 2;
    const aL = Math.min(cap, t[0] > 0 ? t[0] : g.mouth[0]), aR = Math.min(cap, t[1] > 0 ? t[1] : g.mouth[0]);
    const bL = g.len - Math.min(cap, t[2] > 0 ? t[2] : g.mouth[1]), bR = g.len - Math.min(cap, t[3] > 0 ? t[3] : g.mouth[1]);
    const w = g.edge.kind === 'service' ? 0.7 : 1.0;
    if (!low) {
      const al = 0.55 + hash01(g.id, 31) * 0.4;
      if (bL - aL > 3) ribbon(net, dec, g, g.half - w / 2 - 0.02, w, aL, bL, DECAL.dust, [1, 1, 1], al, 0.75, 9, 9, g.id * 7 + 1, false);
      if (bR - aR > 3) ribbon(net, dec, g, -(g.half - w / 2 - 0.02), w, aR, bR, DECAL.dust, [1, 1, 1], al, 0.75, 9, 9, g.id * 7 + 2, true);
    }
  }
  for (const n of city.nodes) {
    if (n.edges.length < 3) continue;
    const r = city.junctionRadius(n.id);
    const a = hash01(n.id, 5) * 6.28;
    dec.stamp(n.x, n.z, Math.sin(a), Math.cos(a), r * 2.3, r * 2.3, DECAL.blob, 1, 1, 1, 0.12 + hash01(n.id, 6) * 0.14, 0);
  }

  // ---- pass 2: paint
  for (const g of net.geos) {
    const e = g.edge;
    if (e.kind === 'service') continue;
    const mA = g.mouth[0], mB = g.len - g.mouth[1];
    const nA = city.nodes[e.a], nB = city.nodes[e.b];
    const sigA = nA.signal && nA.edges.length >= 3, sigB = nB.signal && nB.edges.length >= 3;
    const room = mB - mA;
    const minor = isMinor(g);
    const wear = Math.min(1, (minor ? 0.75 : 0.45) + hash01(g.id, 11) * 0.45);
    const alpha = 0.92 - hash01(g.id, 12) * (minor ? 0.35 : 0.18);
    const lanes = city.laneCount(e), lw = city.laneWidth(e);

    // crossings and stop lines at signals
    let lineA = mA + 0.6, lineB = mB - 0.6;
    const crossing = (end: 0 | 1) => {
      const m = end === 0 ? mA : mB, dir = end === 0 ? 1 : -1;
      const approach = end === 1 || !e.oneway; // traffic arrives at this node along this edge
      const zc = m + dir * 1.65;
      // zebra: bars across the whole carriageway
      net.sample(g, zc, 0, s2);
      const span = g.half - 0.35;
      const bars = Math.max(2, Math.floor((span * 2) / 1.0));
      const step = (span * 2) / bars;
      for (let k = 0; k < bars; k++) {
        const lat = -span + (k + 0.5) * step;
        net.sample(g, zc, lat, s1);
        dec.stamp(s1.x, s1.z, s2.dx, s2.dz, 2.5, step * 0.52, DECAL.zebra, WHITE[0], WHITE[1], WHITE[2], alpha, wear * 0.9);
      }
      const sd = Math.abs(m - (end === 0 ? 0 : g.len)) + STOP_AFTER_MOUTH;
      if (approach) {
        const sl = m + dir * STOP_AFTER_MOUTH;
        let l0 = -span, l1 = span;
        if (!e.oneway) { if (end === 0) l1 = -0.1; else l0 = 0.1; }
        net.sample(g, sl, (l0 + l1) / 2, s1);
        dec.stamp(s1.x, s1.z, s1.dx, s1.dz, 0.32, l1 - l0, DECAL.stop, WHITE[0], WHITE[1], WHITE[2], alpha, wear * 0.7);
        info.stop.set(`${end === 0 ? e.a : e.b}:${e.id}`, sd);
      }
      if (end === 0) lineA = m + STOP_AFTER_MOUTH + 0.5; else lineB = m - STOP_AFTER_MOUTH - 0.5;
    };
    if (room > 16) {
      if (sigA) crossing(0);
      if (sigB) crossing(1);
    }
    if (lineB - lineA < 3) continue;

    // lane structure
    const edgeLines = !minor;
    if (edgeLines) {
      const lat = g.half - 0.32;
      ribbon(net, dec, g, lat, 0.15, lineA, lineB, DECAL.line, WHITE, alpha, wear, 8, 8, g.id * 7 + 3);
      ribbon(net, dec, g, -lat, 0.15, lineA, lineB, DECAL.line, WHITE, alpha, wear, 8, 8, g.id * 7 + 4);
    }
    if (e.oneway) {
      for (let k = 1; k < e.lanes; k++) dashes(net, dec, g, (k - e.lanes / 2) * lw, lineA + 0.5, lineB - 0.5, 3, 6, WHITE, alpha, wear);
    } else {
      if (lanes >= 2) {
        ribbon(net, dec, g, 0.13, 0.13, lineA, lineB, DECAL.line, YELLOW, alpha, wear * 0.8, 8, 8, g.id * 7 + 5);
        ribbon(net, dec, g, -0.13, 0.13, lineA, lineB, DECAL.line, YELLOW, alpha, wear * 0.8, 8, 8, g.id * 7 + 6);
        for (let k = 1; k < lanes; k++) { dashes(net, dec, g, k * lw, lineA + 0.5, lineB - 0.5, 3, 6, WHITE, alpha, wear); dashes(net, dec, g, -k * lw, lineA + 0.5, lineB - 0.5, 3, 6, WHITE, alpha, wear); }
      } else if (e.width >= 6.5 && (!minor || hash01(g.id, 13) < 0.6)) {
        dashes(net, dec, g, 0, lineA + 0.5, lineB - 0.5, 3, 4.5, WHITE, alpha * 0.9, wear);
      }
    }

    // turn arrows on multi-lane approaches
    if (lanes >= 2 && lineB - lineA > 34) {
      const arrowsAt = (end: 0 | 1) => {
        const forward = end === 1;
        const d = end === 1 ? lineB - 7 : lineA + 7;
        for (let l = 0; l < lanes; l++) {
          const lat = city.laneOffset(e, l, forward);
          net.sample(g, d, lat, s1);
          const dx = forward ? s1.dx : -s1.dx, dz = forward ? s1.dz : -s1.dz;
          const rect = l === lanes - 1 ? DECAL.arrowSL : l === 0 ? (lanes >= 3 ? DECAL.arrowR : DECAL.arrowSR) : DECAL.arrowS;
          dec.stamp(s1.x, s1.z, dx, dz, 4.2, 1.05, rect, WHITE[0], WHITE[1], WHITE[2], alpha, wear * 0.85);
        }
      };
      if (nB.edges.length >= 3 && (sigB || g.main)) arrowsAt(1);
      if (!e.oneway && nA.edges.length >= 3 && (sigA || g.main)) arrowsAt(0);
    }
  }

  // ---- pass 3: damage, repairs, ironwork
  if (!low) {
    const rng = ctx.rng('roads-decals');
    for (const g of net.geos) {
      const e = g.edge;
      const a = g.mouth[0] + 1, b = g.len - g.mouth[1] - 1;
      if (b - a < 6) continue;
      const minor = isMinor(g);
      const span = g.half - 0.9;
      const spacing = minor ? 11 : 14;
      const count = Math.floor((b - a) / spacing);
      for (let k = 0; k < count; k++) {
        const d = a + (k + rng()) * spacing;
        if (d > b) break;
        const lat = (rng() * 2 - 1) * span;
        net.sample(g, d, lat, s1);
        const r = rng();
        const ang = (rng() - 0.5) * 0.5;
        const c = Math.cos(ang), sn = Math.sin(ang);
        const dx = s1.dx * c - s1.dz * sn, dz = s1.dx * sn + s1.dz * c;
        const shade = 0.75 + rng() * 0.25;
        if (r < 0.22) {
          const rect = [DECAL.patch1, DECAL.patch2, DECAL.patch3][(rng() * 3) | 0];
          const l = 2 + rng() * 4, w = Math.min(span * 1.6, 1.4 + rng() * 2.2);
          dec.stamp(s1.x, s1.z, dx, dz, l, w, rect, shade, shade, shade, 0.75 + rng() * 0.25, 0);
        } else if (r < 0.46) {
          const rect = [DECAL.crack1, DECAL.crack2, DECAL.crack3][(rng() * 3) | 0];
          const l = 2.5 + rng() * 3;
          dec.stamp(s1.x, s1.z, rng() < 0.5 ? dx : -dx, rng() < 0.5 ? dz : -dz, l, l * (0.7 + rng() * 0.5), rect, 1, 1, 1, 0.55 + rng() * 0.4, 0);
        } else if (r < 0.62) {
          const l = 0.9 + rng() * 1.4;
          dec.stamp(s1.x, s1.z, dx, dz, l, l * (0.7 + rng() * 0.5), rng() < 0.5 ? DECAL.oil1 : DECAL.oil2, 1, 1, 1, 0.45 + rng() * 0.4, 0);
        } else if (r < 0.74) {
          const sq = rng();
          const size = sq < 0.5 ? 0.78 : 0.85;
          dec.stamp(s1.x, s1.z, s1.dx, s1.dz, size, size, sq < 0.5 ? DECAL.manhole : DECAL.manholeSq, shade, shade, shade, 1, 0);
        } else if (r < 0.80) {
          const l = 0.9 + rng() * 0.9;
          dec.stamp(s1.x, s1.z, dx, dz, l * 0.8, l, rng() < 0.5 ? DECAL.pothole1 : DECAL.pothole2, 1, 1, 1, 0.95, 0);
        } else if (r < 0.87) {
          dec.stamp(s1.x, s1.z, dx, dz, 5 + rng() * 5, 0.5 + rng() * 0.3, DECAL.tar, 1, 1, 1, 0.8, 0);
        } else if (r < 0.91) {
          // utility trench cut across the road
          net.sample(g, d, 0, s1);
          dec.stamp(s1.x, s1.z, s1.dz, -s1.dx, g.half * 2 - 0.3, 1.2 + rng() * 0.8, DECAL.trench, 1, 1, 1, 0.8, 0);
        } else if (r < 0.95) {
          const l = 1.5 + rng() * 2;
          dec.stamp(s1.x, s1.z, dx, dz, l, l, DECAL.puddleMud, 1, 1, 1, 0.5 + rng() * 0.3, 0.3);
        } else {
          // litter against the kerb
          const side = rng() < 0.5 ? 1 : -1;
          net.sample(g, d, side * (g.half - 0.8), s1);
          dec.stamp(s1.x, s1.z, dx, dz, 1.6, 1.6, DECAL.litter, 1, 1, 1, 0.9, 0);
        }
      }
      // storm-drain grates along the kerb
      if (g.sw > 0 && !e.bridge) {
        const gc = Math.floor((b - a) / 38);
        for (let k = 0; k < gc; k++) {
          const d = a + (k + 0.3 + rng() * 0.4) * 38;
          const side = e.oneway ? 1 : rng() < 0.5 ? 1 : -1;
          net.sample(g, d, side * (g.half - 0.33), s1);
          dec.stamp(s1.x, s1.z, s1.dz * side, -s1.dx * side, 0.5, 0.62, DECAL.grate, 0.9, 0.9, 0.9, 1, 0);
        }
      }
      // skid marks into signalled stop lines
      const nB = city.nodes[e.b];
      if (nB.signal && b - a > 30 && rng() < 0.5) {
        const lane = (rng() * city.laneCount(e)) | 0;
        net.sample(g, b - 6 - rng() * 6, city.laneOffset(e, lane, true), s3);
        dec.stamp(s3.x, s3.z, s3.dx, s3.dz, 7 + rng() * 6, 1.7, DECAL.skid, 1, 1, 1, 0.45 + rng() * 0.3, 0.3);
      }
    }
  }
  return info;
}
