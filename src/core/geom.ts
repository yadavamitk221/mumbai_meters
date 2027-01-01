import type { Vec2 } from './types';

export const dist2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** Signed shoelace area in (x, z). City rings are normalised to be positive. */
export function polyArea(pts: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

export function pointInPoly(x: number, z: number, pts: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Closest point on segment a-b to p. Returns t in [0,1] and squared distance. */
export function closestOnSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number, out: { t: number; x: number; z: number; d2: number }) {
  const vx = bx - ax, vz = bz - az;
  const l2 = vx * vx + vz * vz;
  let t = l2 > 0 ? ((px - ax) * vx + (pz - az) * vz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  out.t = t; out.x = ax + vx * t; out.z = az + vz * t;
  out.d2 = (px - out.x) * (px - out.x) + (pz - out.z) * (pz - out.z);
  return out;
}

export function polylineLength(pts: Vec2[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

/** Left-hand normal of a direction (dx, dz): the vector pointing to the LEFT of travel, seen from above. */
export const leftOf = (dx: number, dz: number): Vec2 => [dz, -dx];

/**
 * Offsets an open polyline sideways by `off` metres (positive = to the LEFT of the direction of travel,
 * negative = right). Uses mitre joins clamped to 3x the offset.
 */
export function offsetPolyline(pts: Vec2[], off: number): Vec2[] {
  const n = pts.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let d1x = p[0] - a[0], d1z = p[1] - a[1], d2x = b[0] - p[0], d2z = b[1] - p[1];
    let l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
    if (l1 < 1e-6) { d1x = d2x; d1z = d2z; l1 = l2; }
    if (l2 < 1e-6) { d2x = d1x; d2z = d1z; l2 = l1; }
    if (l1 < 1e-6) { out.push([p[0], p[1]]); continue; }
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    const n1x = d1z, n1z = -d1x, n2x = d2z, n2z = -d2x;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { out.push([p[0] + n1x * off, p[1] + n1z * off]); continue; }
    mx /= ml; mz /= ml;
    const k = Math.min(3, 1 / Math.max(0.05, mx * n1x + mz * n1z));
    out.push([p[0] + mx * off * k, p[1] + mz * off * k]);
  }
  return out;
}

/** Resamples a polyline so consecutive points are at most `step` metres apart (keeps original vertices). */
export function densify(pts: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.ceil(l / step));
    for (let j = 1; j <= k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  return out;
}

/** Shortest signed difference between two angles, result in (-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent smoothing factor: lerp(current, target, damp(rate, dt)). */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
