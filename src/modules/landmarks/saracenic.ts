// Shared Indo-Saracenic pieces (museum, GPO): domed octagonal turrets and a great dome on an arcaded drum.
import { circleRing } from './kit';
import type { Builder, FacadeSpec, Opening, Paint } from './kit';

export interface SaraPaints { wall: Paint; trim: Paint; dome: Paint; shade: Paint; gold: Paint; glass: Paint }

/** Octagonal corner turret: banded shaft, open kiosk of eight piers, bracketed eave, dome and finial. Returns top height. */
export function domedTurret(b: Builder, x: number, z: number, rad: number, h: number, P: SaraPaints, bands: number[] = [], shape: 'hemi' | 'onion' = 'hemi'): number {
  b.ngon(x, 0, z, rad * 1.1, rad * 1.1, 0.9, P.trim, 8);
  b.ngon(x, 0.9, z, rad, rad * 0.97, h - 0.9, P.wall, 8, false);
  for (const y of bands) b.ngon(x, y - 0.15, z, rad * 1.1, rad * 1.1, 0.32, P.trim, 8);
  b.ngon(x, h, z, rad * 1.22, rad * 1.22, 0.4, P.trim, 8);
  const kh = rad * 1.1;
  b.ngon(x, h + 0.4, z, rad * 0.8, rad * 0.8, kh, P.shade, 8, false);
  for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2 + Math.PI / 8; b.box(x + Math.sin(a) * rad * 0.9, h + 0.4, z + Math.cos(a) * rad * 0.9, rad * 0.16, kh, rad * 0.16, P.trim); }
  // sloping eave as a flattened cone, then the dome
  b.ngon(x, h + 0.4 + kh, z, rad * 1.55, rad * 1.0, rad * 0.28, P.trim, 8);
  b.ngon(x, h + 0.4 + kh + rad * 0.28, z, rad * 0.98, rad * 0.98, rad * 0.25, P.trim, 8);
  const y = h + 0.4 + kh + rad * 0.53;
  const dh = b.dome(x, y, z, rad * 0.92, P.dome, { shape, seg: 14, rows: 7 });
  b.finial(x, y + dh - 0.05, z, rad * 0.1, rad * 0.7, P.gold);
  return y + dh + rad * 0.7;
}

/**
 * Great dome: octagonal arcaded drum of circumradius r and height drumH starting at y, ring of petals, dome, finial.
 * Returns the height of the top of the finial.
 */
export function greatDome(b: Builder, x: number, y: number, z: number, r: number, drumH: number, P: SaraPaints, o: { shape?: 'hemi' | 'onion' | 'pointed'; domeH?: number; opening?: Opening; ribs?: number; fill?: Paint | null; sides?: number } = {}): number {
  const sides = o.sides ?? 8;
  const spec: FacadeSpec = {
    floors: [{ h: drumH, o: o.opening ?? { w: r * 0.36, sill: drumH * 0.16, spring: drumH * 0.52, arch: 'pointed', k: 0.85, segs: 6 }, depth: 0.5, fill: o.fill === undefined ? P.glass : o.fill, band: 0.45, bandOut: 0.45 }],
    wall: P.wall, trim: P.trim, glass: P.glass, bay: 2 * r * Math.sin(Math.PI / sides), pier: 0.7, pierOut: 0.3, pierPaint: P.trim,
  };
  b.facadeRing(circleRing(x, z, r, sides, Math.PI / sides, Math.PI / sides + Math.PI * 2), y, spec, { minLen: 0.5 });
  const y1 = y + drumH;
  // bracketed eave round the drum
  b.ngon(x, y1 - 0.1, z, r * 1.16, r * 1.02, 0.5, P.trim, sides);
  b.ngon(x, y1 + 0.4, z, r * 1.0, r * 1.0, 0.8, P.wall, sides, false);
  // lotus-petal collar
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    b.push().move(x + Math.sin(a) * r * 0.9, y1 + 1.2, z + Math.cos(a) * r * 0.9).turn(a);
    b.tri([-r * 0.12, 0, 0], [r * 0.12, 0, 0], [0, r * 0.2, -r * 0.03], P.dome);
    b.pop();
  }
  const dh = b.dome(x, y1 + 1.2, z, r * 0.88, P.dome, { shape: o.shape ?? 'hemi', h: o.domeH, seg: 36, rows: 12, ribs: o.ribs, ribAmp: 0.02 });
  const yt = y1 + 1.2 + dh;
  b.cyl(x, yt - r * 0.08, z, r * 0.1, r * 0.07, r * 0.16, P.trim, 8);
  b.finial(x, yt + r * 0.06, z, r * 0.06, r * 0.45, P.gold);
  return yt + r * 0.5;
}
