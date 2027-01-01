// Chhatrapati Shivaji Maharaj Terminus: F. W. Stevens' Victorian Gothic station (1888). Symmetrical arcaded wings round
// a forecourt that opens west, gabled end pavilions with turrets, a centre pavilion with the clock gable and, over it,
// the octagonal ribbed stone dome carrying the statue of Progress. Buff Malad stone with limestone bands, slate roofs.
// The OSM footprint also covers the concourse and sheds behind: those become the lower shed-roofed ranges.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { one, radiusOf, collideRect, collideCircle, ROOF } from './common';
import { Builder, frameOf, stone, glass, metal, clockFace, circleRing, rectRing } from './kit';
import type { FacadeSpec, Opening, Paint } from './kit';

export function buildCsmt(lm: Lm): void {
  const bd = one(lm, 'csmt');
  if (!bd || bd.pts.length < 14) return;
  const f = frameOf(bd.pts, [-1, 0]); // the forecourt opens west
  const r = f.ring;
  const b = lm.builder('csmt');

  // plan lines from the footprint (local: +Z = west / front, +X = south)
  const xN0 = r[7][0], xN1 = r[6][0], xS0 = r[13][0], zC = r[5][1], zWN = r[7][1], zWS = r[13][1], xE = r[11][0], zR = r[11][1], zR2 = r[8][1], xR2 = r[9][0];
  const wingW = xN1 - xN0;
  const xS1 = xS0 + wingW, zB = zC - 27.5;
  const xa = (xN1 + xS0) / 2; // axis of the forecourt

  const WALL = stone(0xbfa87a, { weather: 0.9, course: 0.42, flood: 1 });
  const WALL2 = stone(0xae986c, { weather: 0.9, course: 0.42, flood: 0.5 });
  const TRIM = stone(0xd9d0b8, { weather: 0.7, flood: 1 });
  const RED = stone(0x9a6450, { weather: 0.8, flood: 0.9 });
  const GREY = stone(0x77746c, { weather: 0.8, flood: 0.8 });
  const RAIL = stone(0xd2c7aa, { weather: 0.6, flood: 1, jali: 0.3 });
  const SHADE = stone(0x2c2a26, { weather: 0.3, flood: 0.55 });
  const SLATE = stone(0x575a5e, { weather: 0.9, rough: 0.85, ribs: 0.5 });
  const DOMEP = stone(0x9b9280, { weather: 1, rough: 0.9, flood: 0.85 });
  const G = glass(0x1a2329, { lit: 0.55, mx: 0.7, my: 1.0 });
  const TRACERY = glass(0x20262c, { lit: 1, mx: 1.17, my: 1.5, flood: 0.0 });
  const SHED = metal(0x7d8184, 0.55, 0.5);

  const pt = (w: number, sill: number, spring: number, segs = 6, k = 0.95): Opening => ({ w, sill, spring, arch: 'pointed', k, segs });
  const FG = 7.0, F1 = 6.5, F2 = 5.5, E = FG + F1 + F2;
  const goth: FacadeSpec = {
    floors: [
      { h: FG, o: pt(3.1, 0, 3.5), depth: 1.5, fill: SHADE, band: 0.32, bandOut: 0.28 },
      { h: F1, o: pt(3.5, 1.05, 3.4, 4), sub: 2, depth: 1.1, fill: SHADE, band: 0.3, bandOut: 0.22, bandPaint: RED },
      { h: F2, o: pt(3.2, 1.0, 2.6, 4), sub: 2, depth: 0.5, band: 0.3, bandOut: 0.3 },
    ],
    wall: WALL, trim: TRIM, glass: G, bay: 4.6, depth: 0.5,
    plinth: 0.9, plinthOut: 0.3, plinthPaint: GREY,
    pier: 0.75, pierOut: 0.32, pierPaint: WALL2,
    cornice: 0.6, corniceOut: 0.6, parapet: 1.2, parapetPaint: RAIL,
  };
  const plain: FacadeSpec = {
    floors: [
      { h: FG, o: pt(2.4, 0.8, 3.4, 4), band: 0.3, bandOut: 0.2 },
      { h: F1, o: pt(2.2, 1.0, 3.2, 4), band: 0.3, bandOut: 0.2 },
      { h: F2, o: pt(2.2, 1.0, 2.6, 4), band: 0.3, bandOut: 0.25 },
    ],
    wall: WALL2, trim: TRIM, glass: G, bay: 5.2, depth: 0.3, cornice: 0.5, corniceOut: 0.4, parapet: 1.1,
  };

  /** Octagonal Gothic turret with bands, a belfry stage and a stone spirelet. */
  const turret = (t: Builder, x: number, z: number, rad: number, h: number, spire: number, wall: Paint = WALL) => {
    t.ngon(x, 0, z, rad * 1.12, rad * 1.12, 1.0, GREY, 8);
    t.ngon(x, 1.0, z, rad, rad * 0.96, h - 1.0, wall, 8, false);
    for (let y = FG; y < h - 1; y += 6.2) t.ngon(x, y - 0.15, z, rad * 1.1, rad * 1.1, 0.32, TRIM, 8);
    t.ngon(x, h, z, rad * 1.22, rad * 1.22, 0.4, TRIM, 8);
    t.ngon(x, h + 0.4, z, rad * 0.9, rad * 0.9, 1.6, SHADE, 8, false);
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2 + Math.PI / 8; t.box(x + Math.sin(a) * rad * 0.95, h + 0.4, z + Math.cos(a) * rad * 0.95, 0.28, 1.6, 0.28, TRIM); }
    t.ngon(x, h + 2.0, z, rad * 1.18, rad * 1.18, 0.35, TRIM, 8);
    t.spire(x, h + 2.35, z, rad * 1.02, spire, DOMEP, 8);
    t.finial(x, h + 2.2 + spire, z, 0.18, 1.1, TRIM);
  };

  // ---------------------------------------------------------------- long arcaded walls
  b.facade([xN0, zWN], [xN0, zB], 0, goth, { ends: 0.3 });          // north wing, street side
  b.facade([xN1, zC], [xN1, zWN], 0, goth, { ends: 0.3 });          // north wing, court side
  b.facade([xS0, zWS], [xS0, zC], 0, goth, { ends: 0.3 });          // south wing, court side
  b.facade([xS0, zC], [xN1, zC], 0, goth, { ends: 0.3 });           // back of the court (behind the centre pavilion)
  b.facade([xS1, zB], [xS1, zWS], 0, plain);                         // south wing, above the sheds
  b.facade([xN0, zB], [xS1, zB], 0, plain);                          // rear of the main range

  // ---------------------------------------------------------------- gabled wing ends
  const wingEnd = (a: Vec2, c: Vec2) => {
    b.wall(a, c, 0, (len) => {
      const sw = 8.2, cw = len - 2 * sw, cx = len / 2, rise = 8.6;
      b.bays(0, 0, sw, goth, { n: 2, ends: 0 });
      b.bays(len - sw, 0, sw, goth, { n: 2, ends: 0 });
      // centre: three portal arches, the great traceried window
      for (let i = 0; i < 3; i++) b.panel(sw + (i * cw) / 3, 0, cw / 3, FG, pt(3.0, 0, 3.6, 8), 1.3, WALL, SHADE);
      b.panel(sw, FG, cw, E - FG, pt(7.0, 1.6, 6.0, 12, 0.9), 0.8, WALL, TRACERY);
      b.box(cx, FG - 0.16, 0.14, cw, 0.32, 0.3, TRIM);
      b.box(cx, E - 0.16, 0.16, cw, 0.34, 0.34, TRIM);
      b.box(cx, 0, 0.14, cw, 0.9, 0.3, GREY);
      // hood mould blocks and a red band through the window head
      b.box(cx - 4.6, FG + 1.0, 0.1, 1.6, 0.3, 0.22, RED);
      b.box(cx + 4.6, FG + 1.0, 0.1, 1.6, 0.3, 0.22, RED);
      // the gable with its rose window
      b.tri([0, E + 0.3, 0], [len, E + 0.3, 0], [cx, E + 0.3 + rise, 0], WALL);
      b.push().move(cx, E + 3.4, 0).tilt(Math.PI / 2);
      b.cyl(0, 0, 0, 1.75, 1.75, 0.22, TRIM, 16);
      b.cyl(0, 0.2, 0, 1.35, 1.35, 0.06, TRACERY, 16);
      b.pop();
      // raking copings
      const sl = Math.hypot(len / 2, rise), ang = Math.atan2(rise, len / 2);
      for (const s of [-1, 1]) {
        b.push().move(cx + (s * len) / 4, E + 0.3 + rise / 2, 0.12).roll(s * -ang);
        b.box(0, -0.05, 0, sl + 0.6, 0.45, 0.5, TRIM, true);
        b.pop();
      }
      b.box(cx, E + 0.3 + rise - 0.2, 0.1, 1.1, 1.5, 0.7, TRIM);
      b.spire(cx, E + 1.6 + rise, 0.1, 0.55, 2.2, TRIM, 4);
      // turrets: two flanking the centre, two at the corners
      turret(b, sw - 0.2, 0.3, 1.55, E + 6.5, 6.5);
      turret(b, len - sw + 0.2, 0.3, 1.55, E + 6.5, 6.5);
      turret(b, 0.2, -0.2, 1.7, E + 2.2, 5.2);
      turret(b, len - 0.2, -0.2, 1.7, E + 2.2, 5.2);
    });
  };
  wingEnd([xN1, zWN], [xN0, zWN]);
  wingEnd([xS1, zWS], [xS0, zWS]);

  // ---------------------------------------------------------------- roofs
  const ER = E + 0.3;
  b.gable((xN0 + xN1) / 2, ER, (zB + zWN) / 2 - 0.1, wingW - 1.2, zWN - zB - 0.2, 8.6, SLATE, false, WALL2, 0);
  b.gable((xS0 + xS1) / 2, ER, (zB + zWS) / 2 - 0.1, wingW - 1.2, zWS - zB - 0.2, 8.6, SLATE, false, WALL2, 0);
  b.gable((xN0 + xS1) / 2, ER, (zB + zC) / 2, xS1 - xN0 - 1, zC - zB - 1.2, 8.0, SLATE, true, WALL2, 0);
  // ridge cresting and dormer ventilators
  for (const xr of [(xN0 + xN1) / 2, (xS0 + xS1) / 2]) {
    b.box(xr, ER + 8.5, (zC + zWN) / 2, 0.25, 0.5, zWN - zC - 6, TRIM);
    for (let z = zC + 8; z < zWN - 8; z += 11) b.at(xr, ER + 8.0, z, 0, () => { b.box(0, 0, 0, 1.6, 1.8, 1.6, WALL2); b.spire(0, 1.8, 0, 1.4, 2.4, SLATE, 4); });
  }

  // ---------------------------------------------------------------- centre pavilion with the clock gable
  const PW = 21, PD = 2.0, PH = 20.5, zP = zC + PD; // a driveway loops round the forecourt: stay off it
  {
    const x0 = xa - PW / 2, x1 = xa + PW / 2;
    b.wall([x1, zP], [x0, zP], 0, (len) => {
      const bw = len / 3;
      for (let i = 0; i < 3; i++) {
        b.panel(i * bw, 0, bw, 7.5, pt(4.3, 0, 3.8, 10), 1.8, WALL, SHADE);
        b.bays(i * bw, 7.5, bw, { ...goth, plinth: 0, cornice: 0, parapet: 0, pier: 0, bay: bw, floors: [
          { h: 7.0, o: pt(4.6, 1.1, 3.6, 6), sub: 2, depth: 1.0, fill: SHADE, band: 0.3, bandOut: 0.25, bandPaint: RED },
          { h: 6.0, o: pt(4.4, 1.0, 2.9, 6), sub: 3, depth: 0.6, band: 0.4, bandOut: 0.4 },
        ] }, { n: 1 });
      }
      b.box(len / 2, 7.5 - 0.2, 0.2, len, 0.4, 0.42, TRIM);
      b.box(len / 2, 0, 0.16, len, 1.0, 0.34, GREY);
      for (let i = 0; i <= 3; i++) b.box(i * bw, 0, 0.25, 1.0, PH, 0.5, WALL2);
      // porch columns of polished granite in front of the portals
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) b.column(i * bw + bw / 2 + s * 2.4, 0, -0.45, 0.28, 3.9, GREY, 8, TRIM);
      // clock gable
      const rise = 10.5;
      b.tri([0, PH, 0], [len, PH, 0], [len / 2, PH + rise, 0], WALL);
      b.box(len / 2, PH + 1.1, 0.12, 5.4, 5.4, 0.26, TRIM);
      b.face(len / 2, PH + 3.8, 4.4, 4.4, 0.28, clockFace());
      const sl = Math.hypot(len / 2, rise), ang = Math.atan2(rise, len / 2);
      for (const s of [-1, 1]) {
        b.push().move(len / 2 + (s * len) / 4, PH + rise / 2, 0.12).roll(s * -ang);
        b.box(0, -0.05, 0, sl + 0.6, 0.5, 0.55, TRIM, true);
        b.pop();
      }
      // figure on the gable apex
      b.box(len / 2, PH + rise - 0.3, 0.1, 1.3, 1.6, 0.9, TRIM);
      statue(b, len / 2, PH + rise + 1.3, 0.1, 2.6, TRIM);
    });
    // returns
    const side: FacadeSpec = { ...goth, pier: 0, cornice: 0, parapet: 0, floors: [{ h: 7.5, band: 0.4, bandOut: 0.4 }, { h: 7.0, band: 0.3, bandOut: 0.25, bandPaint: RED }, { h: 6.0, band: 0.4, bandOut: 0.4 }] };
    b.facade([x1, zC], [x1, zP], 0, side);
    b.facade([x0, zP], [x0, zC], 0, side);
    b.gable(xa, PH, zP - 10.05, PW - 0.6, 20, 10.5, SLATE, false, WALL2, 0);
    turret(b, x0 - 0.2, zP - 1.1, 1.6, PH + 8, 7.5);
    turret(b, x1 + 0.2, zP - 1.1, 1.6, PH + 8, 7.5);
    collideRect(lm, f, x0 - 1.8, zC - 0.5, x1 + 1.8, zP + 0.4);
  }

  // ---------------------------------------------------------------- the dome
  {
    const zd = zC - 12.5, base = 19, y0 = E + 2.5;
    // square tower stage
    const sq = rectRing(xa - base / 2, zd - base / 2, xa + base / 2, zd + base / 2);
    b.facadeRing(sq, y0, {
      floors: [{ h: 12, o: pt(2.4, 4.2, 6.2, 6), sub: 2, depth: 0.5, band: 0.5, bandOut: 0.5 }],
      wall: WALL, trim: TRIM, glass: G, bay: 6.3, pier: 0.8, pierOut: 0.3, pierPaint: WALL2, parapet: 1.3, parapetPaint: RAIL,
    });
    const y1 = y0 + 12;
    b.poly(sq, y1, ROOF);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const tb = new Builder(b.rand);
      turret(tb, 0, 0, 1.6, 19, 5.5);
      b.at(xa + (sx * base) / 2, y0 - 4.5, zd + (sz * base) / 2, 0, () => b.stamp(tb));
    }
    // octagonal drum with tall lancets
    const DR = 8.7, drumH = 11.5;
    b.facadeRing(circleRing(xa, zd, DR, 8, Math.PI / 8, Math.PI / 8 + Math.PI * 2), y1, {
      floors: [{ h: drumH, o: pt(1.7, 1.4, 6.6, 6), sub: 2, depth: 0.5, band: 0.5, bandOut: 0.5 }],
      wall: WALL, trim: TRIM, glass: TRACERY, bay: 7, pier: 0.8, pierOut: 0.4, pierPaint: TRIM,
    });
    const y2 = y1 + drumH;
    b.ngon(xa, y2, zd, DR + 0.8, DR + 0.8, 0.55, TRIM, 8);
    b.ngon(xa, y2 + 0.55, zd, DR + 0.25, DR + 0.25, 0.9, RAIL, 8, false);
    // ribbed pointed dome (eight ribs on the drum's corners)
    const dh = b.dome(xa, y2 + 0.55, zd, DR - 0.35, DOMEP, { shape: 'pointed', h: 12.5, seg: 32, rows: 12, ribs: 8, ribAmp: 0.06, phase: Math.PI / 8 });
    const y3 = y2 + 0.55 + dh;
    b.cyl(xa, y3 - 1.0, zd, 1.7, 1.45, 1.6, TRIM, 10);
    b.cyl(xa, y3 + 0.6, zd, 1.9, 1.9, 0.3, TRIM, 10);
    b.cyl(xa, y3 + 0.9, zd, 1.0, 0.8, 1.3, TRIM, 8);
    // the statue of Progress: a draped figure holding a torch aloft
    statue(b, xa, y3 + 2.2, zd, 4.3, TRIM, true);
  }

  // ---------------------------------------------------------------- concourse sheds and rear ranges (lower, plainer)
  {
    const shedRing: Vec2[] = [[xS1, zB], [xE, zB], [xE, r[12][1]], [xS1, zWS]];
    const SHH = 11.5;
    const shed: FacadeSpec = {
      floors: [{ h: SHH, o: pt(3.4, 0.9, 5.4, 6), depth: 0.5, fill: glass(0x1c2328, { lit: 0.7, mx: 0.85, my: 1.1 }), band: 0.45, bandOut: 0.35 }],
      wall: WALL2, trim: TRIM, glass: G, bay: 5.6, plinth: 0.8, plinthOut: 0.25, plinthPaint: GREY, pier: 0.7, pierOut: 0.3, parapet: 0.9,
    };
    b.facadeRing(shedRing, 0, shed, { skip: (i) => i === 3 });
    const n = 3, sw = (xE - xS1) / n, len = r[12][1] - zB - 0.6;
    for (let i = 0; i < n; i++) b.gable(xS1 + (i + 0.5) * sw, SHH + 0.5, (zB + r[12][1]) / 2, sw, len, 2.6, SHED, false, WALL2, 0);
    const rear: Vec2[] = [[xN0 + 1.1, zB], [r[8][0], zR2], [xR2, zR2], [xR2, zR], [xE, zR], [xE, zB]];
    const RH = 13.5;
    b.facadeRing(rear, 0, {
      floors: [{ h: 7, o: pt(2.6, 0.9, 3.6, 4), band: 0.3, bandOut: 0.2 }, { h: RH - 7, o: pt(2.2, 1.0, 3.0, 4), band: 0.4, bandOut: 0.3 }],
      wall: WALL2, trim: TRIM, glass: G, bay: 5.4, parapet: 1.0,
    }, { skip: (i) => i === 5 });
    b.poly(rear, RH, ROOF);
  }

  lm.emit('csmt', b, f);
  lm.claim([bd.id]);
  // the model fills the small side court that the footprint leaves open: close its mouth
  const m0 = f.toWorld(xS0, r[0][1]), m1 = f.toWorld(xS0, zC);
  lm.ctx.collision.addSegment(m0[0], m0[1], m1[0], m1[1], 'prop');
  collideCircle(lm, f, xN1 - 0.2, zWN - 0.2, 1.7); collideCircle(lm, f, xS0 + 0.2, zWS - 0.2, 1.7);
  const c = f.toWorld(xa, zC - 12.5);
  lm.entry({ key: 'csmt', name: 'Chhatrapati Shivaji Maharaj Terminus', x: c[0], z: c[1], height: 60, radius: radiusOf(bd.pts, c[0], c[1]) });
}

/** A draped standing figure, h tall, optionally holding a torch aloft. Reads as a statue from the street. */
export function statue(b: Builder, x: number, y: number, z: number, h: number, p: Paint, torch = false): void {
  const s = h / 4.3;
  b.lathe(x, y, z, [[0.62 * s, 0], [0.55 * s, 0.5 * s], [0.42 * s, 1.5 * s], [0.36 * s, 2.3 * s], [0.46 * s, 2.9 * s], [0.4 * s, 3.3 * s], [0.16 * s, 3.5 * s], [0.14 * s, 3.62 * s]], p, 8);
  b.lathe(x, y + 3.6 * s, z, [[0.1 * s, 0], [0.24 * s, 0.14 * s], [0.25 * s, 0.34 * s], [0.14 * s, 0.56 * s], [0, 0.6 * s]], p, 8);
  if (torch) {
    b.push().move(x + 0.42 * s, y + 3.1 * s, z).roll(-0.35);
    b.box(0, 0, 0, 0.18 * s, 1.5 * s, 0.18 * s, p);
    b.spire(0, 1.5 * s, 0, 0.2 * s, 0.5 * s, p, 6);
    b.pop();
    // the wheel at her side
    b.push().move(x - 0.55 * s, y + 0.1 * s, z + 0.1 * s).roll(Math.PI / 2).turn(0);
    b.cyl(0, 0, 0, 0.55 * s, 0.55 * s, 0.12 * s, p, 10);
    b.pop();
  } else {
    b.box(x + 0.4 * s, y + 2.3 * s, z, 0.16 * s, 1.0 * s, 0.16 * s, p);
  }
}
