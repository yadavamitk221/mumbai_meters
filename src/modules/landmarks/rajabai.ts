// Rajabai Clock Tower (University of Mumbai, Fort campus): 85 m Venetian-Gothic tower in buff Kurla stone.
// Square porch stage to the first gallery (21 m), tall octagonal shaft with lancets and a second gallery, square clock
// stage with four dials (hands follow game time, dials glow at night), open octagonal lantern, stone spire and finial.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { one, PAL, DARK } from './common';
import { frameOf, stone, glass, clockFace, rectRing, circleRing } from './kit';
import type { FacadeSpec, Builder, Paint } from './kit';
import { buildUniversity } from './university';

function oct(r: number): Vec2[] { return circleRing(0, 0, r, 8, Math.PI / 8, Math.PI / 8 + Math.PI * 2); }

/** Gothic pinnacle: square shaft, gablets and a crocketed spirelet. */
function pinnacle(b: Builder, x: number, y: number, z: number, w: number, h: number, shaft: Paint, cap: Paint): void {
  const sh = h * 0.45;
  b.box(x, y, z, w, sh, w, shaft);
  b.box(x, y + sh, z, w * 1.25, w * 0.18, w * 1.25, cap);
  b.spire(x, y + sh + w * 0.18, z, w * 0.72, h - sh - w * 0.18, cap, 4, Math.PI / 4);
  b.box(x, y + h - 0.05, z, w * 0.16, w * 0.5, w * 0.16, cap);
}

export function buildRajabai(lm: Lm): void {
  const bd = one(lm, 'rajabai');
  if (!bd) return;
  // the library range the tower rises from, the convocation hall and the quadrangle behind
  buildUniversity(lm);
  // the tower fronts the Oval Maidan (west)
  const f = frameOf(bd.pts, [-1, 0]);
  const b = lm.builder('rajabai');

  const W = stone(PAL.buff, { weather: 0.9, course: 0.42, flood: 1 });
  const T = stone(PAL.buffLight, { weather: 0.7, flood: 1 });
  const D = stone(PAL.buffDark, { weather: 0.9, flood: 0.9 });
  const BAND = stone(0x9c6e52, { weather: 0.8, flood: 0.9 });       // red-brown stone bands
  const SP = stone(0xa6946f, { weather: 1, course: 0.5, flood: 0.8 });
  const STAIN = glass(0x232a35, { lit: 0.7, mx: 0.45, my: 0.7 });
  const VOID = DARK;

  const S = Math.min(f.w, f.d) / 2;        // half side of the base (about 5 m)

  // ------------------------------------------------------------ stage 1: square porch tower, 0 - 21 m
  const H1 = 21;
  const s1: FacadeSpec = {
    wall: W, trim: T, glass: STAIN, bay: S * 2, depth: 0.45,
    floors: [
      { h: 9, o: { w: 4.3, sill: 0, spring: 4.9, arch: 'pointed', k: 0.95, segs: 12 }, depth: 1.5, fill: VOID, band: 0.4, bandOut: 0.3, bandPaint: BAND },
      { h: 5.6, bay: S, o: { w: 1.25, sill: 1.1, spring: 3.1, arch: 'pointed', k: 0.95 }, sillOut: 0.25, band: 0.3, bandOut: 0.22 },
      { h: 6.4, bay: S, sub: 2, o: { w: 2.6, sill: 1.0, spring: 3.6, arch: 'pointed', k: 1 }, band: 0.45, bandOut: 0.45, bandPaint: T },
    ],
  };
  b.facadeRing(rectRing(-S, -S, S, S), 0, s1, { ends: 0 });
  // archivolt round each porch arch
  for (let k = 0; k < 4; k++) {
    b.push().turn((k * Math.PI) / 2);
    b.box(-2.55, 0, S + 0.12, 0.5, 5.0, 0.3, T); b.box(2.55, 0, S + 0.12, 0.5, 5.0, 0.3, T);
    b.box(0, 8.1, S + 0.1, 1.0, 0.5, 0.24, T);
    b.pop();
  }
  // corner buttresses stepping in, and statue canopies at the first gallery
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * S, z = sz * S;
    b.box(x, 0, z, 2.1, 9, 2.1, W);
    b.box(x, 9, z, 2.3, 0.4, 2.3, BAND);
    b.box(x, 9.4, z, 1.8, 6, 1.8, W);
    b.box(x, 15.4, z, 2.0, 0.3, 2.0, T);
    b.box(x, 15.7, z, 1.5, H1 - 15.7, 1.5, W);
    // canopy with a figure
    const cx = sx * (S - 0.1), cz = sz * (S - 0.1);
    b.box(cx, H1 + 0.5, cz, 1.7, 0.9, 1.7, T);
    for (const ax of [-1, 1]) for (const az of [-1, 1]) b.cyl(cx + ax * 0.62, H1 + 1.4, cz + az * 0.62, 0.13, 0.11, 3.0, T, 6, false);
    b.lathe(cx, H1 + 1.4, cz, [[0.3, 0], [0.26, 0.9], [0.32, 1.5], [0.16, 1.75], [0.2, 2.0], [0, 2.25]], D, 8);
    pinnacle(b, cx, H1 + 4.4, cz, 1.7, 5.2, T, T);
  }
  // first gallery: slab on brackets and a pierced balustrade
  b.box(0, H1, 0, S * 2 + 2.4, 0.45, S * 2 + 2.4, T, true);
  for (let k = 0; k < 4; k++) {
    b.push().turn((k * Math.PI) / 2);
    for (let i = -3; i <= 3; i++) { b.box(i * 1.25, H1 - 0.9, S + 0.45, 0.28, 0.9, 0.9, D); }
    b.box(0, H1 + 0.45, S + 1.05, S * 2 - 1.2, 1.0, 0.16, stone(PAL.buffLight, { weather: 0.6, jali: 0.3, flood: 1 }));
    b.box(0, H1 + 1.45, S + 1.05, S * 2 - 1.0, 0.14, 0.26, T);
    b.pop();
  }

  // ------------------------------------------------------------ stage 2: octagonal shaft, 21.45 - 51 m
  const R2 = 4.45;
  const Y2 = H1 + 0.45, H2a = 15.5, H2b = 14;
  const s2a: FacadeSpec = {
    wall: W, trim: T, glass: STAIN, bay: 10, depth: 0.5,
    floors: [
      { h: 2.2, band: 0.3, bandOut: 0.2, bandPaint: BAND },
      { h: H2a - 2.2, o: { w: 1.5, sill: 0.8, spring: 8.6, arch: 'pointed', k: 1.05, segs: 10 }, sillOut: 0.25, band: 0.4, bandOut: 0.3, bandPaint: T },
    ],
  };
  b.facadeRing(oct(R2), Y2, s2a, { ends: 0, minLen: 1 });
  const Yg = Y2 + H2a;
  // second gallery
  b.ngon(0, Yg - 0.9, 0, R2 + 0.2, R2 + 1.1, 0.9, D, 8);
  b.ngon(0, Yg, 0, R2 + 1.15, R2 + 1.15, 0.35, T, 8);
  b.facadeRing(oct(R2 + 1.0), Yg + 0.35, { wall: stone(PAL.buffLight, { weather: 0.6, jali: 0.3, flood: 1 }), trim: T, glass: null, bay: 10, floors: [{ h: 1.0, band: 0.14, bandOut: 0.1 }] }, { ends: 0, minLen: 0.1 });
  const s2b: FacadeSpec = {
    wall: W, trim: T, glass: VOID, bay: 10, depth: 0.6,
    floors: [
      { h: H2b, o: { w: 1.45, sill: 1.6, spring: 9.2, arch: 'pointed', k: 1.05, segs: 10 }, band: 0.5, bandOut: 0.5, bandPaint: T },
    ],
  };
  const R2b = R2 - 0.25;
  b.facadeRing(oct(R2b), Yg + 0.35, s2b, { ends: 0, minLen: 1 });
  // colonnettes on the eight angles, banded
  for (const p of oct(R2 + 0.02)) {
    b.cyl(p[0], Y2, p[1], 0.32, 0.3, H2a - 0.9, T, 6, false);
    for (const yy of [Y2 + 2.2, Y2 + 7.5, Y2 + 11.5]) b.cyl(p[0], yy, p[1], 0.42, 0.42, 0.25, BAND, 6, false);
  }
  for (const p of oct(R2b + 0.02)) {
    b.cyl(p[0], Yg + 0.35, p[1], 0.3, 0.28, H2b, T, 6, false);
    for (const yy of [Yg + 4.5, Yg + 9.5]) b.cyl(p[0], yy, p[1], 0.4, 0.4, 0.25, BAND, 6, false);
  }
  const Y3 = Yg + 0.35 + H2b;   // 51.3

  // ------------------------------------------------------------ stage 3: the clock, 51.3 - 62.3 m
  const C = 3.95, H3 = 11;
  b.ngon(0, Y3 - 1.0, 0, R2b + 0.1, C * 1.44, 1.0, D, 4, false, Math.PI / 4);  // corbel out to the square
  b.box(0, Y3, 0, C * 2 + 0.5, 0.4, C * 2 + 0.5, T, true);
  b.box(0, Y3 + 0.4, 0, C * 2, H3 - 0.4, C * 2, W);
  const dial = clockFace();
  for (let k = 0; k < 4; k++) {
    b.push().turn((k * Math.PI) / 2);
    // dial in a moulded stone ring under a gabled hood
    b.face(0, Y3 + 5.1, 4.9, 4.9, C + 0.1, dial);
    b.box(0, Y3 + 2.05, C + 0.18, 5.8, 0.45, 0.4, T);
    b.box(-2.7, Y3 + 2.3, C + 0.16, 0.4, 5.9, 0.36, T); b.box(2.7, Y3 + 2.3, C + 0.16, 0.4, 5.9, 0.36, T);
    b.box(0, Y3 + 8.2, C + 0.22, 6.2, 0.4, 0.5, T);
    b.tri([-3.05, Y3 + 8.6, C + 0.2], [3.05, Y3 + 8.6, C + 0.2], [0, Y3 + 11.6, C + 0.2], W);
    b.quad([-3.25, Y3 + 8.6, C + 0.55], [0, Y3 + 11.9, C + 0.55], [0, Y3 + 11.9, C - 0.3], [-3.25, Y3 + 8.6, C - 0.3], T);
    b.quad([0, Y3 + 11.9, C + 0.55], [3.25, Y3 + 8.6, C + 0.55], [3.25, Y3 + 8.6, C - 0.3], [0, Y3 + 11.9, C - 0.3], T);
    b.tri([-3.25, Y3 + 8.45, C + 0.55], [3.25, Y3 + 8.45, C + 0.55], [0, Y3 + 11.75, C + 0.55], T);
    b.tri([-2.7, Y3 + 8.7, C + 0.58], [2.7, Y3 + 8.7, C + 0.58], [0, Y3 + 11.3, C + 0.58], W);
    b.box(0, Y3 + 11.8, C + 0.1, 0.3, 1.1, 0.3, T);
    b.pop();
  }
  // corner turrets of the clock stage
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (C - 0.05), z = sz * (C - 0.05);
    b.ngon(x, Y3 - 0.6, z, 1.0, 1.0, 0.6, D, 8);
    b.ngon(x, Y3, z, 0.82, 0.8, H3 + 1.2, W, 8, false);
    for (const yy of [Y3 + 3.6, Y3 + 7.4]) b.ngon(x, yy, z, 0.94, 0.94, 0.28, BAND, 8);
    b.ngon(x, Y3 + H3 + 1.2, z, 1.05, 1.05, 0.35, T, 8);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.cyl(x + Math.sin(a) * 0.72, Y3 + H3 + 1.55, z + Math.cos(a) * 0.72, 0.09, 0.09, 1.7, T, 5, false); }
    b.ngon(x, Y3 + H3 + 3.25, z, 1.02, 1.02, 0.25, T, 8);
    b.spire(x, Y3 + H3 + 3.5, z, 0.9, 4.6, SP, 8);
    b.finial(x, Y3 + H3 + 8.0, z, 0.16, 0.9, T);
  }
  const Y4 = Y3 + H3;           // 62.3
  b.box(0, Y4, 0, C * 2 + 0.7, 0.45, C * 2 + 0.7, T, true);

  // ------------------------------------------------------------ stage 4: open lantern, 62.75 - 70.5 m
  const R4 = 3.35, H4 = 7.6, Y4b = Y4 + 0.45;
  const s4: FacadeSpec = {
    wall: W, trim: T, glass: VOID, bay: 10, depth: 0.7,
    floors: [{ h: H4, o: { w: 1.25, sill: 1.1, spring: 4.4, arch: 'pointed', k: 1.05, segs: 8 }, band: 0.4, bandOut: 0.35, bandPaint: T }],
  };
  b.facadeRing(oct(R4), Y4b, s4, { ends: 0, minLen: 1 });
  b.facadeRing(oct(R4 + 0.25), Y4b + H4, { wall: stone(PAL.buffLight, { weather: 0.6, jali: 0.28, flood: 1 }), trim: T, glass: null, bay: 10, floors: [{ h: 1.0, band: 0.14, bandOut: 0.1 }] }, { ends: 0, minLen: 0.1 });
  for (const p of oct(R4 + 0.2)) {
    b.cyl(p[0], Y4b, p[1], 0.26, 0.24, H4, T, 6, false);
    pinnacle(b, p[0], Y4b + H4, p[1], 0.62, 3.4, T, T);
  }
  const Y5 = Y4b + H4;          // 70.35

  // ------------------------------------------------------------ spire and finial, to 85 m
  b.ngon(0, Y5, 0, R4 - 0.25, R4 - 0.25, 0.6, T, 8);
  b.ngon(0, Y5 + 0.6, 0, R4 - 0.45, 1.25, 5.6, SP, 8, false);
  b.ngon(0, Y5 + 6.2, 0, 1.55, 1.55, 0.35, T, 8);
  b.ngon(0, Y5 + 6.55, 0, 1.2, 0.0, 6.0, SP, 8, false);
  // ribs on the spire angles
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    const r0 = R4 - 0.42, r1 = 1.27;
    b.quad([s * r0 - c * 0.1, Y5 + 0.6, c * r0 + s * 0.1], [s * r0 + c * 0.1, Y5 + 0.6, c * r0 - s * 0.1], [s * r1 + c * 0.08, Y5 + 6.2, c * r1 - s * 0.08], [s * r1 - c * 0.08, Y5 + 6.2, c * r1 + s * 0.08], T);
  }
  b.finial(0, Y5 + 12.2, 0, 0.42, 2.4, T);
  b.box(0, Y5 + 14.3, 0, 0.1, 0.45, 0.1, D);

  lm.emit('rajabai', b, f);
  lm.claim([bd.id]);
  lm.entry({ key: 'rajabai', name: 'Rajabai Clock Tower', x: f.ox, z: f.oz, height: 85, radius: 9 });
}
