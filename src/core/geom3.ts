import * as THREE from 'three';
import type { Vec2 } from './types';

/** THREE.Shape for a ground ring given as [x, z] points. Pair with rotateX(-PI/2) (done for you by the helpers below). */
export function ringToShape(pts: Vec2[], holes: Vec2[][] = []): THREE.Shape {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], -p[1])));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], -p[1]))));
  return shape;
}

/** Flat, upward-facing polygon lying on the ground at height y. UVs are world x / z in metres (scale them in your material). */
export function flatGeometry(pts: Vec2[], y = 0, holes: Vec2[][] = []): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(ringToShape(pts, holes));
  g.rotateX(-Math.PI / 2);
  if (y) g.translate(0, y, 0);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
  return g;
}

/** Vertical prism: the ring extruded from baseY up to baseY + height, with a flat cap. */
export function extrudeRing(pts: Vec2[], height: number, baseY = 0, holes: Vec2[][] = []): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(ringToShape(pts, holes), { depth: height, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  if (baseY) g.translate(0, baseY, 0);
  return g;
}

/**
 * Flat ribbon following a centre line, `width` metres wide at height y. UV: u across (0..1), v = distance along in metres.
 * Good enough for road surfaces, footpaths and painted lines.
 */
export function ribbonGeometry(pts: Vec2[], width: number, y = 0, offset = 0): THREE.BufferGeometry {
  const n = pts.length;
  const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), nor = new Float32Array(n * 2 * 3);
  const idx: number[] = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const lx = dz, lz = -dx; // left of travel
    if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const hl = offset + width / 2, hr = offset - width / 2;
    pos.set([p[0] + lx * hl, y, p[1] + lz * hl, p[0] + lx * hr, y, p[1] + lz * hr], i * 6);
    nor.set([0, 1, 0, 0, 1, 0], i * 6);
    uv.set([0, along, 1, along], i * 4);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
