// Municipal Corporation headquarters (BMC): F. W. Stevens, 1893. Gothic planning with Indo-Saracenic detail on a
// V-shaped corner plot facing CSMT: arcaded wings along the two streets, domed corner turrets and, at the apex, the
// 77 m tower with its bulbous stone dome above the gabled entrance front.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { one, radiusOf, ROOF, TILE } from './common';
import { Builder, frameOf, stone, glass, rectRing, circleRing, insetRing } from './kit';
import type { FacadeSpec, Opening, Paint } from './kit';
import { statue } from './csmt';

export function buildBmc(lm: Lm): void {
  const bd = one(lm, 'bmc');
  if (!bd || bd.pts.length < 18) return;
  const p = bd.pts;
  // the axis of the V: bisector of the two street fronts, pointing out of the apex
  const nrm = (v: Vec2): Vec2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const dW = nrm([p[17][0] - p[16][0], p[17][1] - p[16][1]]), dE = nrm([p[8][0] - p[9][0], p[8][1] - p[9][1]]);
  const front = nrm([-(dW[0] + dE[0]), -(dW[1] + dE[1])]);
  let ax = 0, az = 0;
  for (let i = 10; i <= 15; i++) { ax += p[i][0] / 6; az += p[i][1] / 6; }
  const f = frameOf(p, front, { exact: true, origin: [ax - front[0] * 6.5, az - front[1] * 6.5] });
  const r = f.ring;
  const b = lm.builder('bmc');

  const WALL = stone(0xc2a670, { weather: 0.9, course: 0.42, flood: 1 });
  const WALL2 = stone(0xb0966a, { weather: 0.9, course: 0.42, flood: 0.5 });
  const TRIM = stone(0xddd5c0, { weather: 0.65, flood: 1 });
  const GREY = stone(0x77746c, { weather: 0.8, flood: 0.7 });
  const RAIL = stone(0xd6cdb4, { weather: 0.6, flood: 1, jali: 0.3 });
  const SHADE = stone(0x2c2a26, { weather: 0.3, flood: 0.5 });
  const DOMEP = stone(0xcfc8b4, { weather: 1, rough: 0.85, flood: 0.95 });
  const GOLD = stone(0xb89a4a, { weather: 0.3, rough: 0.4, metal: 0.8, flood: 0.8 });
  const G = glass(0x1a2329, { lit: 0.55, mx: 0.7, my: 1.0 });

  const pt = (w: number, sill: number, spring: number, segs = 6, arch: Opening['arch'] = 'pointed'): Opening => ({ w, sill, spring, arch, k: 0.85, segs });
  const FL = [6.2, 5.6, 5.0, 4.4];
  const H = FL.reduce((s, q) => s + q, 0);
  const street: FacadeSpec = {
    floors: [
      { h: FL[0], o: pt(2.9, 0, 3.2, 8, 'cusped'), depth: 1.4, fill: SHADE, band: 0.3, bandOut: 0.28 },
      { h: FL[1], o: pt(3.3, 1.0, 3.0, 4), sub: 2, depth: 1.0, fill: SHADE, band: 0.28, bandOut: 0.2 },
      { h: FL[2], o: pt(3.1, 1.0, 2.6, 4), sub: 2, depth: 0.5, band: 0.28, bandOut: 0.2 },
      { h: FL[3], o: pt(2.8, 0.9, 2.2, 4), sub: 2, depth: 0.4, band: 0.3, bandOut: 0.3 },
    ],
    wall: WALL, trim: TRIM, glass: G, bay: 4.4, depth: 0.5,
    plinth: 0.9, plinthOut: 0.3, plinthPaint: GREY, pier: 0.7, pierOut: 0.3, pierPaint: WALL2,
    cornice: 0.6, corniceOut: 0.6, parapet: 1.2, parapetPaint: RAIL,
  };
  const yard: FacadeSpec = {
    floors: FL.map((h, i) => ({ h, o: pt(1.9, i ? 1.0 : 0.4, i ? 2.6 : 3.4, 4), band: 0.28, bandOut: 0.18 })),
    wall: WALL2, trim: TRIM, glass: G, bay: 4.8, depth: 0.3, cornice: 0.5, corniceOut: 0.4, parapet: 1.1,
  };

  // ---------------------------------------------------------------- wings on the real footprint
  b.facadeRing(r, 0, street, { spec: (i) => (i === 16 || i === 17 || i === 7 || i === 8 || i === 9 || i === 15 ? street : yard), ends: 0.3 });
  b.mansard(insetRing(r, 0.5), H + 0.4, 4.2, 4.2, TILE, ROOF);

  /** Round corner turret with a bulbous dome. */
  const turret = (x: number, z: number, rad: number, h: number) => {
    b.ngon(x, 0, z, rad * 1.1, rad * 1.1, 1.0, GREY, 8);
    b.ngon(x, 1.0, z, rad, rad * 0.97, h - 1, WALL, 8, false);
    let y = 0;
    for (const q of FL) { y += q; b.ngon(x, y - 0.15, z, rad * 1.1, rad * 1.1, 0.32, TRIM, 8); }
    b.ngon(x, h, z, rad * 1.25, rad * 1.25, 0.45, TRIM, 8);
    b.ngon(x, h + 0.45, z, rad * 0.88, rad * 0.88, 2.2, SHADE, 8, false);
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2 + Math.PI / 8; b.box(x + Math.sin(a) * rad * 0.93, h + 0.45, z + Math.cos(a) * rad * 0.93, 0.3, 2.2, 0.3, TRIM); }
    b.ngon(x, h + 2.65, z, rad * 1.2, rad * 1.2, 0.4, TRIM, 8);
    const dh = b.dome(x, h + 3.05, z, rad * 0.98, DOMEP, { shape: 'onion', seg: 16, rows: 8, ribs: 8, ribAmp: 0.03 });
    b.finial(x, h + 3.0 + dh, z, 0.22, 1.6, GOLD);
  };
  // inset so that only ~0.6 m shows proud of the walls: Corporation Street's kerb is 2.5 m from the footprint
  const inner = insetRing(r, 2.0);
  for (const i of [17, 0, 7, 8]) turret(inner[i][0], inner[i][1], 2.6, H + 2.5);
  for (const i of [16, 9]) turret(inner[i][0], inner[i][1], 2.3, H + 5);

  // ---------------------------------------------------------------- the tower at the apex
  const TW = 12.4, hw = TW / 2;
  const sq = rectRing(-hw, -hw, hw, hw);
  const stage = (y: number, h: number, o: Opening, sub: number, fill: Paint | null = G): number => {
    b.facadeRing(sq, y, {
      floors: [{ h, o, sub, depth: 0.6, fill, band: 0.45, bandOut: 0.4 }],
      wall: WALL, trim: TRIM, glass: G, bay: TW / 2, pier: 0.7, pierOut: 0.3, pierPaint: WALL2,
    });
    return y + h;
  };
  // shaft up to the wing roofs (its front is the entrance gable below)
  b.prism(sq, 0, H + 2, WALL, null);
  let y = H + 2;
  y = stage(y, 9.5, pt(3.4, 1.6, 5.0, 6), 2);
  y = stage(y, 8.5, pt(3.4, 1.4, 4.4, 6), 2);
  y = stage(y, 10.5, pt(3.6, 1.2, 6.0, 6), 2, SHADE);
  // machicolated cornice and parapet
  b.box(0, y, 0, TW + 1.6, 0.7, TW + 1.6, TRIM, true);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {
    b.box(-hw + (i / 8) * TW, y - 0.8, s * (hw + 0.35), 0.45, 0.8, 0.7, TRIM);
    b.box(s * (hw + 0.35), y - 0.8, -hw + (i / 8) * TW, 0.7, 0.8, 0.45, TRIM);
  }
  b.facadeRing(rectRing(-hw - 0.5, -hw - 0.5, hw + 0.5, hw + 0.5), y + 0.7, { floors: [{ h: 1.3 }], wall: RAIL, trim: TRIM, glass: null, bay: 3 });
  const yTop = y + 0.7;
  // corner turrets of the tower
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const tx = sx * hw, tz = sz * hw;
    b.ngon(tx, H - 2, tz, 1.75, 1.65, yTop - H + 4.5, WALL, 8, false);
    for (let yy = H + 2; yy < yTop; yy += 9.4) b.ngon(tx, yy - 0.2, tz, 1.95, 1.95, 0.4, TRIM, 8);
    b.ngon(tx, yTop + 2.5, tz, 2.1, 2.1, 0.4, TRIM, 8);
    b.ngon(tx, yTop + 2.9, tz, 1.5, 1.5, 2.0, SHADE, 8, false);
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2 + Math.PI / 8; b.box(tx + Math.sin(a) * 1.6, yTop + 2.9, tz + Math.cos(a) * 1.6, 0.26, 2.0, 0.26, TRIM); }
    b.ngon(tx, yTop + 4.9, tz, 2.0, 2.0, 0.35, TRIM, 8);
    const dh = b.dome(tx, yTop + 5.25, tz, 1.7, DOMEP, { shape: 'onion', seg: 12, rows: 7 });
    b.finial(tx, yTop + 5.2 + dh, tz, 0.16, 1.2, GOLD);
  }
  // octagonal lantern and the great dome
  b.poly(sq, yTop, ROOF);
  const DR = 5.6;
  b.facadeRing(circleRing(0, 0, DR, 8, Math.PI / 8, Math.PI / 8 + Math.PI * 2), yTop, {
    floors: [{ h: 7.2, o: pt(1.9, 1.0, 3.8, 6), depth: 0.45, fill: SHADE, band: 0.5, bandOut: 0.5 }],
    wall: WALL, trim: TRIM, glass: G, bay: 6, pier: 0.6, pierOut: 0.3, pierPaint: TRIM,
  });
  const yd = yTop + 7.2;
  b.ngon(0, yd, 0, DR + 0.75, DR + 0.75, 0.5, TRIM, 8);
  b.cyl(0, yd + 0.5, 0, DR - 0.5, DR - 0.6, 1.0, DOMEP, 24, false);
  const dh = b.dome(0, yd + 1.5, 0, DR - 0.45, DOMEP, { shape: 'onion', seg: 28, rows: 12, ribs: 16, ribAmp: 0.025, h: 9.6 });
  b.cyl(0, yd + 1.5 + dh - 0.9, 0, 0.9, 0.7, 1.5, TRIM, 8);
  b.finial(0, yd + 2.0 + dh, 0, 0.45, 4.2, GOLD);

  // ---------------------------------------------------------------- entrance front under the tower
  {
    const EW = 15, ez = hw + 1.8, EH = H + 3;
    b.wall([EW / 2, ez], [-EW / 2, ez], 0, (len) => {
      b.panel(0, 0, len, 12.2, pt(5.6, 0, 6.4, 12, 'cusped'), 2.4, WALL, SHADE);
      b.bays(0, 12.2, len, { floors: [{ h: EH - 12.2, o: pt(2.4, 1.2, 5.0, 6), depth: 0.6, band: 0.45, bandOut: 0.4 }], wall: WALL, trim: TRIM, glass: G, bay: len / 3 }, { n: 3 });
      b.box(len / 2, 12.0, 0.7, 8.5, 0.3, 1.4, TRIM, true);
      b.box(len / 2, 12.3, 1.36, 8.5, 1.0, 0.08, RAIL);
      b.box(len / 2, 0, 0.16, len, 1.0, 0.34, GREY);
      for (const s of [-1, 1]) {
        b.box(len / 2 + s * 3.5, 0, 0.14, 0.7, 11.8, 0.3, TRIM);
        b.column(len / 2 + s * 2.1, 0, 0.8, 0.32, 6.0, GREY, 8, TRIM);
      }
      const rise = 8.5;
      b.tri([0, EH, 0], [len, EH, 0], [len / 2, EH + rise, 0], WALL);
      const sl = Math.hypot(len / 2, rise), ang = Math.atan2(rise, len / 2);
      for (const s of [-1, 1]) {
        b.push().move(len / 2 + (s * len) / 4, EH + rise / 2, 0.12).roll(s * -ang);
        b.box(0, -0.05, 0, sl + 0.5, 0.45, 0.5, TRIM, true);
        b.pop();
      }
      // circular emblem and the winged figure on the gable
      b.push().move(len / 2, EH + 2.6, 0).tilt(Math.PI / 2);
      b.cyl(0, 0, 0, 1.5, 1.5, 0.22, TRIM, 14);
      b.cyl(0, 0.2, 0, 1.1, 1.1, 0.06, WALL2, 14);
      b.pop();
      b.box(len / 2, EH + rise - 0.3, 0.1, 1.3, 1.4, 0.9, TRIM);
      statue(b, len / 2, EH + rise + 1.1, 0.1, 3.4, TRIM);
      for (const s of [-1, 1]) b.tri([len / 2, EH + rise + 3.4, 0.05], [len / 2 + s * 1.9, EH + rise + 4.3, -0.1], [len / 2 + s * 0.4, EH + rise + 2.2, 0.05], TRIM);
      for (const s of [-1, 1]) b.tri([len / 2 + s * 0.4, EH + rise + 2.2, 0.04], [len / 2 + s * 1.9, EH + rise + 4.3, -0.11], [len / 2, EH + rise + 3.4, 0.04], TRIM);
    });
    b.prism(rectRing(-EW / 2, hw - 0.2, EW / 2, ez), 0, EH, WALL, ROOF);
    b.gable(0, EH, (hw + ez) / 2 - 2, EW - 0.5, ez - hw + 4, 8.5, ROOF, false, WALL2, 0);
    for (const s of [-1, 1]) {
      const tx = s * (EW / 2 + 0.2), tz = ez - 0.2;
      b.ngon(tx, 0, tz, 1.5, 1.4, EH + 4.5, WALL, 8, false);
      for (const yy of [FL[0], 12.2, EH]) b.ngon(tx, yy - 0.15, tz, 1.68, 1.68, 0.32, TRIM, 8);
      b.ngon(tx, EH + 4.5, tz, 1.8, 1.8, 0.35, TRIM, 8);
      const d2 = b.dome(tx, EH + 4.85, tz, 1.5, DOMEP, { shape: 'onion', seg: 12, rows: 7 });
      b.finial(tx, EH + 4.8 + d2, tz, 0.15, 1.1, GOLD);
    }
  }

  lm.emit('bmc', b, f);
  lm.claim([bd.id]);
  lm.ctx.collision.addCircle(f.ox + front[0] * 4, f.oz + front[1] * 4, 8.5, 'prop');
  lm.entry({ key: 'bmc', name: 'BMC Headquarters', x: f.ox, z: f.oz, height: 77, radius: radiusOf(bd.pts, f.ox, f.oz) });
  void Builder;
}
