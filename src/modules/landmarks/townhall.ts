// Asiatic Society Town Hall (1833): white neoclassical block facing Horniman Circle (west). A very wide flight of
// thirty steps climbs to a raised portico of eight fluted Doric columns under an entablature and pediment; wings with
// pilasters and tall shuttered windows over a rusticated basement.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { one, collideRect, DARK } from './common';
import { frameOf, stone, glass } from './kit';
import type { FacadeSpec } from './kit';

export function buildTownHall(lm: Lm): void {
  const bd = one(lm, 'townhall');
  if (!bd) return;
  const f = frameOf(bd.pts, [-1, 0]);
  const b = lm.builder('townhall');

  const W = stone(0xe2ded2, { weather: 0.55, flood: 1, rough: 0.88 });
  const RUST = stone(0xd3cfc2, { weather: 0.75, course: 0.62, flood: 1 });
  const T = stone(0xece9df, { weather: 0.4, flood: 1 });
  const FLUTE = stone(0xe8e5da, { weather: 0.45, flood: 1, ribs: 0.21 });
  const STEP = stone(0xbdb8a8, { weather: 0.8, flood: 0.5 });
  const SHUT = stone(0x5f6b60, { weather: 0.5, course: 0.13, rough: 0.8 });
  const GL = glass(0x1d2830, { lit: 0.5, mx: 0.55, my: 0.8 });
  const ROOF = stone(0x8d8a80, { weather: 0.9 });

  const x0 = f.minX, x1 = f.maxX, zf = f.maxZ;
  const PW = 16;                      // half width of the portico
  const RISER = 0.18, NSTEP = 28;
  const BASE = RISER * NSTEP;         // 5.04 m: the piano nobile floor
  const MAIN = 7.2, ATTIC = 3.6;
  const TOP = BASE + MAIN + ATTIC;    // 15.84 m: underside of the entablature
  const PD = 5.6;                     // depth of the portico

  // footprint with its (slightly skewed) front edge squared up to the portico plane
  const n = f.ring.length;
  const ring: Vec2[] = f.ring.map((p) => [p[0], p[1]] as Vec2);
  let fi = 0, best = -Infinity;       // the front edge = the one with the largest mean z
  for (let i = 0; i < n; i++) { const a = ring[i], c = ring[(i + 1) % n]; const l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l > 30 && (a[1] + c[1]) / 2 > best) { best = (a[1] + c[1]) / 2; fi = i; } }
  ring[fi][1] = zf; ring[(fi + 1) % n][1] = zf;

  const spec: FacadeSpec = {
    wall: W, trim: T, glass: GL, bay: 4.5, depth: 0.32,
    plinth: 0.7, plinthOut: 0.25, plinthPaint: RUST,
    pier: 0.85, pierOut: 0.28,
    cornice: 1.3, corniceOut: 0.85, parapet: 1.25,
    floors: [
      { h: BASE, wall: RUST, o: { w: 1.35, sill: 1.7, spring: 3.5, arch: 'seg', k: 0.12 }, band: 0.38, bandOut: 0.42 },
      { h: MAIN, o: { w: 1.7, sill: 0.75, spring: 5.5 }, fill: SHUT, hood: 0.38, sillOut: 0.3, band: 0.22, bandOut: 0.16 },
      { h: ATTIC, o: { w: 1.5, sill: 0.8, spring: 2.5 }, band: 0.7, bandOut: 0.34 },
    ],
  };
  // sides and back from the real footprint (the two apses at the back get plain curved walls)
  b.facadeRing(ring, 0, spec, { skip: (i) => i === fi, minLen: 5, ends: 0.3 });
  const WALLTOP = TOP + 1.3 * 0.6;
  b.poly(ring, WALLTOP + 0.2, ROOF);

  // ---- front: two wings
  b.wall([-PW, zf], [x0, zf], 0, (len) => { b.bays(0, 0, len, spec, { ends: 0.3 }); });
  b.wall([x1, zf], [PW, zf], 0, (len) => { b.bays(0, 0, len, spec, { ends: 0.3 }); });
  // end pavilions: paired engaged columns and a blocking course
  for (const s of [-1, 1]) {
    const cx = s * ((Math.abs(s > 0 ? x1 : x0) + PW) / 2 + 8.8);
    for (const dx of [-3.6, -1.6, 1.6, 3.6]) b.column(cx + dx, BASE, zf + 0.25, 0.5, TOP - BASE, FLUTE, 10, T);
    b.box(cx, BASE - 0.5, zf + 0.35, 9.4, 0.5, 1.5, T, true);
    b.box(cx, TOP + 2.1, zf - 0.2, 9.6, 1.5, 1.2, W);
    b.box(cx, TOP + 3.6, zf - 0.2, 10, 0.25, 1.5, T);
  }

  // ---- portico: recessed behind the column line
  const zb = zf - PD;
  const porch: FacadeSpec = {
    wall: W, trim: T, glass: GL, bay: 4.57, depth: 0.4,
    floors: [
      { h: MAIN, o: { w: 2.0, sill: 0.05, spring: 4.6, arch: 'round', segs: 8 }, fill: SHUT, band: 0.22, bandOut: 0.14 },
      { h: ATTIC, o: { w: 1.5, sill: 0.8, spring: 2.5 } },
    ],
  };
  b.wall([PW, zb], [-PW, zb], BASE, (len) => { b.bays(0, 0, len, porch); });
  b.wall([-PW, zb], [-PW, zf], BASE, (len) => { b.panel(0, 0, len, MAIN + ATTIC, { w: 1.8, sill: 0.05, spring: 4.4 }, 0.3, W, DARK); });
  b.wall([PW, zf], [PW, zb], BASE, (len) => { b.panel(0, 0, len, MAIN + ATTIC, { w: 1.8, sill: 0.05, spring: 4.4 }, 0.3, W, DARK); });
  // podium front (hidden behind the steps) and the portico floor
  b.box(0, 0, zf - PD / 2, PW * 2, BASE, PD, RUST);
  b.box(0, BASE - 0.02, zf - PD / 2 + 0.3, PW * 2 + 0.2, 0.06, PD + 0.6, STEP);
  // eight fluted Doric columns
  const CR = 0.82, NC = 8, span = PW * 2 - 2.6;
  for (let i = 0; i < NC; i++) {
    const x = -span / 2 + (i * span) / (NC - 1);
    b.cyl(x, BASE, zf - 1.0, CR, CR * 0.8, TOP - BASE - 0.95, FLUTE, 14, false);
    b.cyl(x, TOP - 0.95, zf - 1.0, CR * 0.82, CR * 1.18, 0.45, T, 14, false);   // echinus
    b.box(x, TOP - 0.5, zf - 1.0, CR * 2.5, 0.5, CR * 2.5, T, true);              // abacus
  }
  // antae behind the end columns
  for (const s of [-1, 1]) b.box(s * (PW - 0.55), BASE, zb + 0.5, 1.1, TOP - BASE, 1.0, W);
  // entablature: architrave, frieze with triglyphs, cornice
  const EZ = zf - PD / 2, ED = PD + 0.3;
  b.box(0, TOP, EZ, PW * 2, 1.0, ED, T, true);
  b.box(0, TOP + 1.0, EZ, PW * 2 - 0.1, 1.1, ED - 0.1, W);
  for (let i = 0; i < 27; i++) {
    const x = -PW + 0.6 + (i * (PW * 2 - 1.2)) / 26;
    b.box(x, TOP + 1.0, zf + 0.12, 0.5, 1.1, 0.16, FLUTE);
  }
  b.box(0, TOP + 2.1, EZ + 0.35, PW * 2 + 1.4, 0.45, ED + 1.5, T, true);
  // pediment
  const PY = TOP + 2.55, PR = 4.3;
  b.tri([-PW, PY, zf + 0.1], [PW, PY, zf + 0.1], [0, PY + PR, zf + 0.1], W);
  b.tri([-PW + 2.4, PY + 0.45, zf + 0.16], [PW - 2.4, PY + 0.45, zf + 0.16], [0, PY + PR - 0.55, zf + 0.16], stone(0xd6d2c6, { weather: 0.7, flood: 1 }));
  // raking cornices and the roof behind the pediment
  const zr0 = zf + 0.95, zr1 = f.minZ + 6;
  const ov = 0.9, k = PR / PW;
  b.quad([-PW - ov, PY - ov * k + 0.35, zr0], [0, PY + PR + 0.35, zr0], [0, PY + PR + 0.35, zr1], [-PW - ov, PY - ov * k + 0.35, zr1], ROOF);
  b.quad([0, PY + PR + 0.35, zr0], [PW + ov, PY - ov * k + 0.35, zr0], [PW + ov, PY - ov * k + 0.35, zr1], [0, PY + PR + 0.35, zr1], ROOF);
  b.quad([-PW - ov, PY - ov * k - 0.1, zr0], [0, PY + PR - 0.1, zr0], [0, PY + PR + 0.35, zr0], [-PW - ov, PY - ov * k + 0.35, zr0], T);
  b.quad([0, PY + PR - 0.1, zr0], [PW + ov, PY - ov * k - 0.1, zr0], [PW + ov, PY - ov * k + 0.35, zr0], [0, PY + PR + 0.35, zr0], T);
  b.quad([-PW - ov, PY - ov * k - 0.1, zf + 0.1], [0, PY + PR - 0.1, zf + 0.1], [0, PY + PR - 0.1, zr0], [-PW - ov, PY - ov * k - 0.1, zr0], T);
  b.quad([0, PY + PR - 0.1, zf + 0.1], [PW + ov, PY - ov * k - 0.1, zf + 0.1], [PW + ov, PY - ov * k - 0.1, zr0], [0, PY + PR - 0.1, zr0], T);
  // flanks of the raised central roof
  b.quad([-PW, WALLTOP, zf - 0.4], [-PW, WALLTOP, zr1], [-PW, PY, zr1], [-PW, PY, zf - 0.4], W);
  b.quad([PW, WALLTOP, zr1], [PW, WALLTOP, zf - 0.4], [PW, PY, zf - 0.4], [PW, PY, zr1], W);
  b.tri([PW, PY, zr1], [-PW, PY, zr1], [0, PY + PR, zr1], W);
  b.quad([PW, WALLTOP, zr1], [PW, PY, zr1], [-PW, PY, zr1], [-PW, WALLTOP, zr1], W);

  // ---- the steps: as wide as the portico, as deep as the forecourt allows
  let free = 0;
  for (let dz = 0.5; dz <= 24; dz += 0.5) {
    let ok = true;
    for (let lx = -PW - 2; lx <= PW + 2; lx += 2) { const p = f.toWorld(lx, zf + dz); if (lm.city.onRoad(p[0], p[1], 1.2) || lm.city.buildingAt(p[0], p[1])) { ok = false; break; } }
    if (!ok) break;
    free = dz;
  }
  const tread = Math.max(0.27, Math.min(0.37, (free - 1.0) / NSTEP));
  const run = tread * NSTEP;
  b.steps(0, 0, zf + run, PW * 2, NSTEP, tread, RISER, STEP);
  // cheek walls with pedestals and lamp standards
  const LAMP = stone(0x2b2d2c, { weather: 0.3, rough: 0.6, metal: 0.4 });
  for (const s of [-1, 1]) {
    const cx = s * (PW + 0.9);
    b.box(cx, 0, zf + run * 0.18, 1.8, BASE + 0.1, run * 0.36, RUST);
    b.box(cx, 0, zf + run * 0.36 + run * 0.16, 1.8, BASE * 0.62, run * 0.32, RUST);
    b.box(cx, 0, zf + run * 0.68 + run * 0.15, 1.8, BASE * 0.28, run * 0.3, RUST);
    b.box(cx, BASE + 0.1, zf + run * 0.18, 2.0, 0.22, run * 0.36 + 0.2, T);
    b.box(cx, BASE * 0.62, zf + run * 0.52 + 0.1, 2.0, 0.2, run * 0.32, T);
    b.box(cx, BASE * 0.28, zf + run * 0.83 + 0.1, 2.0, 0.2, run * 0.3, T);
    b.box(cx, BASE * 0.28 + 0.2, zf + run * 0.9, 1.1, 1.0, 1.1, T);
    b.cyl(cx, BASE * 0.28 + 1.2, zf + run * 0.9, 0.09, 0.06, 2.6, LAMP, 6, false);
    b.lathe(cx, BASE * 0.28 + 3.8, zf + run * 0.9, [[0.1, 0], [0.26, 0.15], [0.3, 0.45], [0.18, 0.7], [0, 0.8]], { ...LAMP, r: 0.95, g: 0.82, b: 0.55, kind: 3, metal: 0, w: [2.2, 0, 0, 0] }, 8);
  }

  lm.emit('townhall', b, f);
  lm.claim([bd.id]);
  collideRect(lm, f, -PW - 1.9, zf - 0.2, PW + 1.9, zf + run + 0.2);
  lm.entry({ key: 'townhall', name: 'Asiatic Society Town Hall', x: f.ox, z: f.oz, height: PY + PR, radius: 48 });
}
