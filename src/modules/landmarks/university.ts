// University of Mumbai, Fort campus: the buildings the Rajabai tower belongs to, all in the same buff Kurla stone.
//   library     the long two-storey Gothic range the tower stands against: open pointed arcade below, stained-glass
//               lancets above, stair turrets on the front corners, steep slate roof
//   hall        the Convocation Hall to the south: tall lancets between buttresses, rose window in the north gable,
//               apse at the south end
//   quadrangle  the three-storey U-shaped range behind, arcaded along Mahatma Gandhi Road, tiled hip roofs
// These footprints carry no landmark key; claims.ts tells the buildings module to leave them to us. One merged mesh.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { PAL, DARK } from './common';
import { universityGroup } from './claims';
import { frameOf, stone, glass, grid, rectRing } from './kit';
import type { Builder, FacadeSpec, Frame, Opening, Paint } from './kit';

const W = stone(PAL.buff, { weather: 0.9, course: 0.42, flood: 0.75 });
const T = stone(PAL.buffLight, { weather: 0.7, flood: 0.85 });
const D = stone(PAL.buffDark, { weather: 0.9, flood: 0.6 });
const BAND = stone(0x9c6e52, { weather: 0.8, flood: 0.7 });
const SP = stone(0xa6946f, { weather: 1, course: 0.5, flood: 0.6 });
const JALI = stone(PAL.buffLight, { weather: 0.6, jali: 0.3, flood: 0.8 });
const SLATE = stone(0x54575c, { weather: 0.85, rough: 0.82, ribs: 0.42 });
const TILEQ = stone(0x875846, { weather: 0.9, rough: 0.9, ribs: 0.3 });
const STAIN = glass(0x232a35, { lit: 0.7, mx: 0.45, my: 0.7 });
const VOID = DARK;

const pt = (w: number, sill: number, spring: number, segs = 6): Opening => ({ w, sill, spring, arch: 'pointed', k: 0.95, segs });

/** octagonal stair turret with an open lantern and a stone spirelet */
function turret(b: Builder, x: number, z: number, r: number, h: number, bands: number[]): void {
  b.ngon(x, 0, z, r, r, h, W, 8, false);
  for (const y of bands) b.ngon(x, y - 0.2, z, r + 0.18, r + 0.18, 0.4, BAND, 8);
  b.ngon(x, h, z, r + 0.3, r + 0.3, 0.35, T, 8);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.cyl(x + Math.sin(a) * (r - 0.22), h + 0.35, z + Math.cos(a) * (r - 0.22), 0.16, 0.14, 2.3, T, 5, false); }
  b.ngon(x, h + 2.65, z, r + 0.22, r + 0.22, 0.3, T, 8);
  b.spire(x, h + 2.95, z, r, r * 2.7, SP, 8, Math.PI / 8);
  b.spire(x, h + 2.9 + r * 2.7, z, 0.16, 1.0, T, 4);
}

function pinnacle(b: Builder, x: number, y: number, z: number, w: number, h: number): void {
  b.box(x, y, z, w, h * 0.45, w, W);
  b.box(x, y + h * 0.45, z, w * 1.25, w * 0.18, w * 1.25, T);
  b.spire(x, y + h * 0.45 + w * 0.18, z, w * 0.72, h * 0.55, T, 4, Math.PI / 4);
}

/** a roof triangle given in any order (turned so it faces up) */
function roofTri(b: Builder, p0: number[], p1: number[], p2: number[], p: Paint): void {
  const ny = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
  if (ny >= 0) b.tri(p0, p1, p2, p); else b.tri(p0, p2, p1, p);
}

// ------------------------------------------------------------------------------------------------ library

function library(b: Builder, f: Frame): void {
  // local frame: +Z = west (the Oval Maidan front, where the tower stands), X along the range
  const mids = f.ring.map((p) => p[1]).filter((z) => z > f.minZ + 2 && z < f.maxZ - 2);
  const zb = mids.length ? mids.reduce((s, z) => s + z, 0) / mids.length : f.minZ; // back wall of the main range
  const x0 = f.minX, x1 = f.maxX, zf = f.maxZ;
  const H0 = 6.0, H1 = 6.8, HW = H0 + H1;
  const spec: FacadeSpec = {
    wall: W, trim: T, glass: STAIN, bay: 3.9, depth: 0.5,
    pier: 0.6, pierOut: 0.35, pierPaint: W,
    floors: [
      { h: H0, o: pt(2.5, 0, 3.0, 4), depth: 1.3, fill: VOID, band: 0.35, bandOut: 0.45, bandPaint: BAND },
      { h: H1, o: pt(2.0, 1.1, 3.7), band: 0.45, bandOut: 0.55 },
    ],
    cornice: 0.4, corniceOut: 0.6, parapet: 0.9, parapetPaint: JALI,
  };
  b.facadeRing(rectRing(x0, zb, x1, zf), 0, spec, { ends: 0.3 });
  // steep slate roof behind the pierced parapet, gable walls in stone
  const yr = HW + 0.2, cx = (x0 + x1) / 2, cz = (zb + zf) / 2, dep = zf - zb;
  b.gable(cx, yr, cz, x1 - x0 + 0.12, dep - 0.7, 6.4, SLATE, true, W, 0.25);
  b.box(cx, yr + 6.38, cz, x1 - x0 + 0.5, 0.22, 0.3, D);                       // ridge cresting
  for (const x of [x0, x1]) {
    // a lancet and a cross finial in each gable
    b.box(x, yr + 6.4, cz, 0.3, 1.5, 0.3, T); b.box(x, yr + 7.2, cz, 0.3, 0.3, 1.0, T);
    b.box(x + (x === x0 ? -0.08 : 0.08), yr + 0.9, cz, 0.1, 3.1, 1.5, VOID);
    b.box(x + (x === x0 ? -0.1 : 0.1), yr + 0.6, cz, 0.12, 0.3, 2.1, T);
  }
  // stair turrets on the front corners, pinnacles at the back
  for (const x of [x0, x1]) {
    turret(b, x + (x === x0 ? 0.5 : -0.5), zf - 0.5, 2.0, HW + 2.2, [H0, HW]);
    pinnacle(b, x + (x === x0 ? 0.5 : -0.5), HW + 0.2, zb + 0.5, 1.3, 4.6);
  }
  // the lower wing behind (east)
  if (zb - f.minZ > 3) {
    const stub = f.ring.filter((p) => p[1] < zb - 2);
    let sx0 = Infinity, sx1 = -Infinity;
    for (const p of stub) { sx0 = Math.min(sx0, p[0]); sx1 = Math.max(sx1, p[0]); }
    if (sx1 - sx0 > 3) {
      const wing: FacadeSpec = {
        wall: W, trim: T, glass: STAIN, bay: 3.3, depth: 0.4, plinth: 0.8, plinthOut: 0.2, plinthPaint: D,
        floors: [
          { h: 5.0, o: pt(1.6, 1.0, 2.8, 4), band: 0.3, bandOut: 0.3, bandPaint: BAND },
          { h: 4.8, o: pt(1.6, 0.9, 2.6, 4), band: 0.35, bandOut: 0.4 },
        ],
      };
      b.facadeRing(rectRing(sx0, f.minZ, sx1, zb), 0, wing, { ends: 0.2, skip: (i) => i === 2 });
      b.gable((sx0 + sx1) / 2, 9.8, (f.minZ + zb) / 2, sx1 - sx0 + 0.1, zb - f.minZ + 0.1, 3.6, SLATE, false, W, 0.3);
    }
  }
}

// ------------------------------------------------------------------------------------------------ convocation hall

function hall(b: Builder, f: Frame): void {
  // local frame: +Z = north (entrance gable), the apse is at -Z
  const x0 = f.minX, x1 = f.maxX, zf = f.maxZ;
  let zr = zf;
  for (const p of f.ring) if (p[0] < x0 + 0.9 || p[0] > x1 - 0.9) zr = Math.min(zr, p[1]);
  const H0 = 5.0, H1 = 10.0, HW = H0 + H1;
  const spec: FacadeSpec = {
    wall: W, trim: T, glass: STAIN, bay: 4.5, depth: 0.5,
    pier: 0.8, pierOut: 0.6, pierPaint: W,
    floors: [
      { h: H0, o: pt(2.3, 0, 2.5, 4), depth: 1.0, fill: VOID, band: 0.35, bandOut: 0.4, bandPaint: BAND },
      { h: H1, o: pt(1.9, 1.0, 6.6, 4), band: 0.45, bandOut: 0.55 },
    ],
    cornice: 0.4, corniceOut: 0.6, parapet: 0.9, parapetPaint: JALI,
  };
  b.facadeRing(f.ring, 0, spec, { ends: 0.3, minLen: 2.2 });
  const yr = HW + 0.2, cx = (x0 + x1) / 2;
  b.gable(cx, yr, (zf + zr) / 2, x1 - x0 - 0.7, zf - zr + 0.12, 7.4, SLATE, false, W, 0.25);
  b.box(cx, yr + 7.38, (zf + zr) / 2, 0.3, 0.22, zf - zr + 0.5, D);
  // fleche on the ridge
  b.ngon(cx, yr + 7.0, (zf + zr) / 2, 0.9, 0.9, 2.2, D, 8);
  b.spire(cx, yr + 9.2, (zf + zr) / 2, 1.05, 5.5, SP, 8, Math.PI / 8);
  b.spire(cx, yr + 14.6, (zf + zr) / 2, 0.14, 0.9, T, 4);
  // rose window in the north gable
  b.wall([x1, zf], [x0, zf], 0, (len) => {
    b.push().move(len / 2, yr + 2.9, 0.1).tilt(Math.PI / 2);
    b.cyl(0, 0, 0, 2.45, 2.45, 0.1, T, 16, true);
    b.cyl(0, 0.1, 0, 1.95, 1.95, 0.03, { ...STAIN, w: [0.9, 0.7, 0.5, 0.5] }, 16, true);
    b.pop();
    b.box(len / 2, yr + 7.4, 0, 0.3, 1.5, 0.3, T); b.box(len / 2, yr + 8.2, 0, 1.0, 0.3, 0.3, T);
  });
  // half-cone over the apse
  const n = f.ring.length;
  let start = 0;
  for (let i = 0; i < n; i++) if (f.ring[i][1] >= zr - 0.5 && f.ring[(i + 1) % n][1] < zr - 0.5) { start = i; break; }
  const apse: Vec2[] = [];
  for (let k = 0; k < n; k++) { const p = f.ring[(start + k) % n]; if (k > 0 && p[1] >= zr - 0.5) { apse.push(p); break; } apse.push(p); }
  if (apse.length >= 4) {
    const ax = (apse[0][0] + apse[apse.length - 1][0]) / 2;
    const apex = [ax, yr + 5.6, zr + 0.4];
    for (let i = 0; i < apse.length - 1; i++) roofTri(b, [apse[i][0], yr, apse[i][1]], [apse[i + 1][0], yr, apse[i + 1][1]], apex, SLATE);
    b.spire(ax, yr + 5.55, zr + 0.4, 0.14, 0.9, T, 4);
  }
  // stair turrets on the entrance corners, pinnacles on the apse shoulders
  for (const x of [x0, x1]) {
    turret(b, x + (x === x0 ? 0.4 : -0.4), zf - 0.4, 1.9, HW + 2.4, [H0, HW]);
    pinnacle(b, x + (x === x0 ? 0.5 : -0.5), HW + 0.2, zr + 0.5, 1.3, 4.6);
  }
}

// ------------------------------------------------------------------------------------------------ quadrangle

function quad(b: Builder, f: Frame): void {
  // local frame: +Z = east (Mahatma Gandhi Road), +X = north
  const r = f.ring, n = r.length;
  const FH = 4.4, HQ = FH * 3;
  const WQ = stone(PAL.buff, { weather: 0.9, course: 0.42 });
  const TQ = stone(PAL.buffLight, { weather: 0.7 });
  for (let i = 0; i < n; i++) {
    const a = r[i], c = r[(i + 1) % n];
    const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 0.3) continue;
    const nx = dz / len, nz = -dx / len;
    const mx = (a[0] + c[0]) / 2 + nx * 3, mz = (a[1] + c[1]) / 2 + nz * 3;
    const outer = mx < f.minX || mx > f.maxX || mz < f.minZ || mz > f.maxZ;
    const street = outer && len > 20 && nz > -0.5;       // the east, north and south fronts face roads
    const nb = Math.max(1, Math.round(len / 3.7)), bw = len / nb;
    const G = grid(PAL.buff, bw, FH, 0.42, 0.62, 0, 0.9, true);
    b.wall(a, c, 0, () => {
      if (street) {
        const spec: FacadeSpec = {
          wall: WQ, trim: TQ, glass: null, bay: bw, pier: nz > 0.5 ? 0.5 : 0, pierOut: 0.2, pierPaint: WQ,
          floors: [
            { h: FH, o: pt(2.5, 0, 2.2, nz > 0.5 ? 6 : 4), depth: 1.1, fill: VOID, band: 0.3, bandOut: 0.35, bandPaint: BAND },
            { h: FH, wall: G, band: 0.25, bandOut: 0.3 },
            { h: FH, wall: G },
          ],
          cornice: 0.4, corniceOut: 0.55,
        };
        b.bays(0, 0, len, spec, { n: nb, ends: 0.3 });
      } else {
        b.quad([0, 0, 0], [len, 0, 0], [len, HQ, 0], [0, HQ, 0], G, [0, 0, len, 0, len, HQ, 0, HQ]);
        if (len > 6) {
          b.box(len / 2, FH - 0.3, 0.1, len, 0.3, 0.24, BAND, true);
          b.box(len / 2, HQ - 0.25, 0.2, len + 0.4, 0.4, 0.44, TQ, true);
        }
      }
    });
  }
  // tiled hip roofs over the wings
  const box = (ids: number[]) => {
    let a0 = Infinity, a1 = -Infinity, c0 = Infinity, c1 = -Infinity;
    for (const i of ids) { const p = r[i]; a0 = Math.min(a0, p[0]); a1 = Math.max(a1, p[0]); c0 = Math.min(c0, p[1]); c1 = Math.max(c1, p[1]); }
    return { x0: a0, x1: a1, z0: c0, z1: c1 };
  };
  if (n === 14) {
    const wings = [box([3, 4, 10]), box([4, 5, 9]), box([5, 6, 7, 8]), box([0, 1, 12, 13])];
    wings[3].x1 += 6; // the short leg runs on into the north wing
    for (const q of wings) {
      const w = q.x1 - q.x0, d = q.z1 - q.z0;
      b.hip((q.x0 + q.x1) / 2, HQ + 0.15, (q.z0 + q.z1) / 2, w, d, Math.min(w, d) * 0.27, TILEQ, 0.45);
    }
    // corner pavilions and a gabled centrepiece on the Mahatma Gandhi Road front
    const e = wings[1];
    for (const x of [e.x0 + 4.2, e.x1 - 4.2]) {
      b.box(x, HQ - 0.2, e.z1 - 4.2, 8.8, 3.4, 8.8, WQ);
      b.box(x, HQ + 3.2, e.z1 - 4.2, 9.4, 0.35, 9.4, TQ, true);
      b.spire(x, HQ + 3.55, e.z1 - 4.2, 6.3, 4.6, TILEQ, 4, Math.PI / 4);
    }
    const mx = (e.x0 + e.x1) / 2, ze = (r[4][1] + r[5][1]) / 2, PH = HQ + 2.6;
    b.box(mx, 0, ze - 1.4, 11, PH, 2.3, WQ);
    for (const s of [-1, 1]) b.box(mx + s * 5.35, 0, ze + 0.12, 0.3, PH, 0.76, WQ);
    b.push().move(mx, 0, ze + 0.5);
    b.panel(-3.2, 0, 6.4, PH, pt(3.6, 0, 5.2, 8), 0.7, WQ, VOID);
    b.panel(-5.5, 0, 2.3, PH, undefined, 0, WQ, null); b.panel(3.2, 0, 2.3, PH, undefined, 0, WQ, null);
    b.pop();
    b.box(mx, PH - 0.2, ze - 0.9, 11.6, 0.4, 3.6, TQ, true);
    b.gable(mx, PH + 0.2, ze - 2.8, 11, 7, 4.0, TILEQ, false, WQ, 0.3);
  } else {
    b.poly(r, HQ, stone(PAL.roof, { weather: 0.9, rough: 0.95 }));
  }
}

export function buildUniversity(lm: Lm): void {
  const g = universityGroup(lm.city);
  if (!g.library && !g.hall && !g.quad) return;
  const b = lm.builder('university');
  const ids: number[] = [];
  const put = (pts: Vec2[], front: Vec2, fn: (f: Frame) => void) => {
    const f = frameOf(pts, front);
    b.at(f.ox, 0, f.oz, f.h, () => fn(f));
  };
  if (g.library) { put(g.library.pts, [-1, 0], (f) => library(b, f)); ids.push(g.library.id); }
  if (g.hall) { put(g.hall.pts, [0, -1], (f) => hall(b, f)); ids.push(g.hall.id); }
  if (g.quad) { put(g.quad.pts, [1, 0], (f) => quad(b, f)); ids.push(g.quad.id); }
  lm.emit('university', b, null);
  lm.claim(ids);
}
