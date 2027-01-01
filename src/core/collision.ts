import type { Vec2 } from './types';
import { closestOnSegment } from './geom';

export type ColliderTag = 'building' | 'coast' | 'bounds' | 'prop' | 'wall';

export interface CircleHit {
  /** corrected position */
  x: number; z: number;
  hit: boolean;
  /** unit normal pointing away from the obstacle that pushed hardest */
  nx: number; nz: number;
  /** deepest penetration that was resolved, metres */
  depth: number;
  tag: ColliderTag | '';
}

const CELL = 25;
const key = (cx: number, cz: number) => (cx + 1024) * 4096 + (cz + 1024);

/**
 * Static 2D collision world on the ground plane. Core registers building footprints, the coastline and the world
 * boundary; modules add their own solid props (tree trunks, poles, walls, parked things).
 * Moving things (cars, people) are NOT here: see Dynamics.
 */
export class Collision {
  private segs: number[] = []; // ax, az, bx, bz
  private segTag: ColliderTag[] = [];
  private segGrid = new Map<number, number[]>();
  private circles: number[] = []; // x, z, r
  private circleTag: ColliderTag[] = [];
  private circleGrid = new Map<number, number[]>();
  private tmp = { t: 0, x: 0, z: 0, d2: 0 };
  private raySeen = new Set<number>();

  addSegment(ax: number, az: number, bx: number, bz: number, tag: ColliderTag = 'prop'): void {
    const id = this.segTag.length;
    this.segs.push(ax, az, bx, bz); this.segTag.push(tag);
    const cx0 = Math.floor(Math.min(ax, bx) / CELL), cx1 = Math.floor(Math.max(ax, bx) / CELL);
    const cz0 = Math.floor(Math.min(az, bz) / CELL), cz1 = Math.floor(Math.max(az, bz) / CELL);
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) this.push(this.segGrid, key(i, j), id);
  }

  /** Adds every side of a closed ring as a wall. */
  addPolygon(pts: Vec2[], tag: ColliderTag = 'prop'): void {
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; this.addSegment(a[0], a[1], b[0], b[1], tag); }
  }

  /** Adds an open chain of walls. */
  addPolyline(pts: Vec2[], tag: ColliderTag = 'wall'): void {
    for (let i = 1; i < pts.length; i++) this.addSegment(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], tag);
  }

  /** Adds a solid round obstacle (tree trunk, pole, bollard). */
  addCircle(x: number, z: number, r: number, tag: ColliderTag = 'prop'): void {
    const id = this.circleTag.length;
    this.circles.push(x, z, r); this.circleTag.push(tag);
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) this.push(this.circleGrid, key(i, j), id);
  }

  private push(grid: Map<number, number[]>, k: number, v: number) {
    let arr = grid.get(k);
    if (!arr) grid.set(k, (arr = []));
    arr.push(v);
  }

  /** Pushes a circle out of every static obstacle it overlaps. Run it for each of a vehicle's collision circles. */
  resolveCircle(x: number, z: number, r: number, out: CircleHit = { x: 0, z: 0, hit: false, nx: 0, nz: 0, depth: 0, tag: '' }): CircleHit {
    out.hit = false; out.depth = 0; out.nx = 0; out.nz = 0; out.tag = '';
    const tmp = this.tmp;
    for (let iter = 0; iter < 2; iter++) {
      let moved = false;
      const cx0 = Math.floor((x - r) / CELL), cx1 = Math.floor((x + r) / CELL), cz0 = Math.floor((z - r) / CELL), cz1 = Math.floor((z + r) / CELL);
      for (let i = cx0; i <= cx1; i++)
        for (let j = cz0; j <= cz1; j++) {
          const k = key(i, j);
          const sarr = this.segGrid.get(k);
          if (sarr) for (const id of sarr) {
            const o = id * 4;
            closestOnSegment(x, z, this.segs[o], this.segs[o + 1], this.segs[o + 2], this.segs[o + 3], tmp);
            if (tmp.d2 < r * r) {
              const d = Math.sqrt(tmp.d2);
              let nx: number, nz: number;
              if (d > 1e-4) { nx = (x - tmp.x) / d; nz = (z - tmp.z) / d; }
              else { const sx = this.segs[o + 2] - this.segs[o], sz = this.segs[o + 3] - this.segs[o + 1]; const l = Math.hypot(sx, sz) || 1; nx = sz / l; nz = -sx / l; }
              const pen = r - d;
              x += nx * pen; z += nz * pen; moved = true;
              if (pen > out.depth) { out.depth = pen; out.nx = nx; out.nz = nz; out.tag = this.segTag[id]; }
              out.hit = true;
            }
          }
          const carr = this.circleGrid.get(k);
          if (carr) for (const id of carr) {
            const o = id * 3;
            const dx = x - this.circles[o], dz = z - this.circles[o + 1], rr = r + this.circles[o + 2];
            const d2 = dx * dx + dz * dz;
            if (d2 < rr * rr) {
              const d = Math.sqrt(d2) || 1e-4;
              const pen = rr - d;
              x += (dx / d) * pen; z += (dz / d) * pen; moved = true;
              if (pen > out.depth) { out.depth = pen; out.nx = dx / d; out.nz = dz / d; out.tag = this.circleTag[id]; }
              out.hit = true;
            }
          }
        }
      if (!moved) break;
    }
    out.x = x; out.z = z;
    return out;
  }

  /** True when a circle at (x, z) overlaps any static obstacle. */
  blocked(x: number, z: number, r: number): boolean {
    const tmp = this.tmp;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const k = key(i, j);
        const sarr = this.segGrid.get(k);
        if (sarr) for (const id of sarr) {
          const o = id * 4;
          if (closestOnSegment(x, z, this.segs[o], this.segs[o + 1], this.segs[o + 2], this.segs[o + 3], tmp).d2 < r * r) return true;
        }
        const carr = this.circleGrid.get(k);
        if (carr) for (const id of carr) {
          const o = id * 3, rr = r + this.circles[o + 2];
          if ((x - this.circles[o]) ** 2 + (z - this.circles[o + 1]) ** 2 < rr * rr) return true;
        }
      }
    return false;
  }

  /** Distance along a ray (unit dx, dz) to the first wall segment, or Infinity if nothing within maxDist. Ignores circles. */
  raycast(x: number, z: number, dx: number, dz: number, maxDist: number): number {
    let best = Infinity;
    const steps = Math.ceil(maxDist / CELL) + 1;
    const seen = this.raySeen;
    seen.clear();
    for (let s = 0; s <= steps; s++) {
      const px = x + dx * Math.min(maxDist, s * CELL), pz = z + dz * Math.min(maxDist, s * CELL);
      const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL);
      for (let i = ci - 1; i <= ci + 1; i++)
        for (let j = cj - 1; j <= cj + 1; j++) {
          const k = key(i, j);
          if (seen.has(k)) continue;
          seen.add(k);
          const arr = this.segGrid.get(k);
          if (!arr) continue;
          for (const id of arr) {
            const o = id * 4;
            const ax = this.segs[o], az = this.segs[o + 1], ex = this.segs[o + 2] - ax, ez = this.segs[o + 3] - az;
            const den = dx * ez - dz * ex;
            if (Math.abs(den) < 1e-9) continue;
            const t = ((ax - x) * ez - (az - z) * ex) / den;
            const u = ((ax - x) * dz - (az - z) * dx) / den;
            if (t >= 0 && t <= maxDist && u >= 0 && u <= 1 && t < best) best = t;
          }
        }
      if (best < s * CELL) break;
    }
    return best;
  }
}
