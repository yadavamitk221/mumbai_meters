// Taj Mahal Palace hotel: the 1903 Indo-Saracenic palace (U-shaped, sea front facing the harbour, big red ribbed
// central dome, red-domed corner turrets, tiers of balconies) and the 1973 tower wing to its north.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { one, radiusOf, PAL, ROOF, TILE } from './common';
import { Builder, frameOf, stone, glass, grid, rectRing, circleRing, insetRing, ringArea } from './kit';
import type { FacadeSpec, FloorSpec, Opening } from './kit';

export function buildTaj(lm: Lm): void {
  const bd = one(lm, 'taj');
  if (!bd || bd.pts.length < 16) return;
  const f = frameOf(bd.pts, [0.91, 0.4]); // front = east, the sea
  const r = f.ring;
  const b = lm.builder('taj');

  // key lines of the plan, read off the footprint (local: +Z = sea, +X = north)
  const xS0 = r[0][0], xS1 = r[1][0], zBack = r[0][1], zIn = r[2][1], xN0 = r[3][0], zN = r[4][1], xN1 = r[13][0], zF = r[15][1];
  const xm = (xS0 + xN1) / 2, zm = (zIn + zF) / 2;

  const WALL = stone(0x9a9283, { weather: 0.85, course: 0.5, flood: 0.85 });
  const WALL2 = stone(0x968f80, { weather: 0.85, course: 0.5, flood: 0.5 });
  const TRIM = stone(0xd9cfb6, { weather: 0.6, flood: 1 });
  const RAIL = stone(0xd9cfb6, { weather: 0.5, flood: 1, jali: 0.22 });
  const G = glass(0x18222a, { lit: 0.6, mx: 0.55, my: 0.8 });
  const SHADE = stone(0x2b2620, { weather: 0.3, flood: 0.5 });
  const DOME = stone(0xa9482c, { weather: 0.75, rough: 0.7, flood: 0.9 });
  const DOMEDARK = stone(0x7d3a27, { weather: 0.8, rough: 0.8, flood: 0.6 });
  const GOLD = stone(0xb89a4a, { weather: 0.3, rough: 0.4, metal: 0.8, flood: 0.8 });

  const pointed = (w: number, sill: number, spring: number, segs = 4): Opening => ({ w, sill, spring, arch: 'pointed', k: 0.85, segs });
  const flat = (w: number, sill: number, top: number): Opening => ({ w, sill, spring: top, arch: 'flat' });
  const floorsFront: FloorSpec[] = [
    { h: 5.2, o: pointed(2.6, 0.0, 2.7, 6), depth: 0.9, fill: SHADE, band: 0.3, bandOut: 0.3 },
    { h: 4.0, o: flat(1.9, 0.12, 3.0), band: 0.2, bandOut: 0.12 },
    { h: 4.0, o: pointed(2.1, 0.12, 2.1), band: 0.2, bandOut: 0.12 },
    { h: 3.9, o: flat(1.9, 0.12, 2.9), band: 0.2, bandOut: 0.12 },
    { h: 3.9, o: pointed(2.1, 0.12, 2.0), band: 0.2, bandOut: 0.12 },
    { h: 3.6, o: flat(2.5, 0.9, 2.7), sub: 2, band: 0.3, bandOut: 0.3 },
  ];
  const H = floorsFront.reduce((s, q) => s + q.h, 0);
  const front: FacadeSpec = { floors: floorsFront, wall: WALL, trim: TRIM, glass: G, bay: 3.7, depth: 0.4, plinth: 0.7, plinthOut: 0.2, pier: 0.55, pierOut: 0.16, pierPaint: WALL2, cornice: 0.5, corniceOut: 0.8, parapet: 1.1 };
  const court: FacadeSpec = {
    floors: [5.2, 4.0, 4.0, 3.9, 3.9, 3.6].map((h, i) => ({ h, o: flat(1.8, i === 0 ? 0.2 : 0.9, i === 0 ? 3.6 : 2.7), band: 0.2, bandOut: 0.12 })),
    wall: WALL2, trim: TRIM, glass: G, bay: 4.2, depth: 0.25, cornice: 0.5, corniceOut: 0.5, parapet: 1.1,
  };

  // ---------------------------------------------------------------- palace walls
  const U: Vec2[] = [[xS0, zBack], [xS1, zBack], [xS1, zIn], [xN0, zIn], [xN0, zN], [xN1, zN], [xN1, zF], [xS0, zF]];
  const balconyLevels = [floorsFront[0].h, floorsFront[0].h + floorsFront[1].h + floorsFront[2].h, floorsFront[0].h + floorsFront[1].h + floorsFront[2].h + floorsFront[3].h + floorsFront[4].h - floorsFront[4].h];
  for (let i = 0; i < U.length; i++) {
    const a = U[i], c = U[(i + 1) % U.length];
    const courtSide = i === 1 || i === 2 || i === 3 || i === 5;
    b.wall(a, c, 0, (len) => {
      b.bays(0, 0, len, courtSide ? court : front, { ends: 0.3 });
      if (!courtSide) {
        // continuous balconies with pierced railings on the first and third floors, lighter ones on the second / fourth
        for (const y of [balconyLevels[0], balconyLevels[1]]) {
          b.box(len / 2, y - 0.16, 0.6, len + 1.2, 0.16, 1.2, TRIM, true);
          b.box(len / 2, y, 1.16, len + 1.2, 0.95, 0.08, RAIL);
          const n = Math.max(1, Math.round(len / 3.7));
          for (let k = 0; k <= n; k++) b.box((k * len) / n, y - 0.55, 0.45, 0.3, 0.4, 0.9, TRIM);
        }
        for (const y of [floorsFront[0].h + floorsFront[1].h, H - floorsFront[5].h - floorsFront[4].h]) {
          b.box(len / 2, y - 0.1, 0.3, len + 0.6, 0.1, 0.6, TRIM, true);
          b.box(len / 2, y, 0.56, len + 0.6, 0.85, 0.06, RAIL);
        }
        // sloping tiled eave over the top floor
        b.eave(-0.8, len + 0.8, H + 0.1, 1.15, 0.45, 0.12, TILE, 3.7, TRIM);
      }
    });
  }
  // tiled roofs behind the parapet
  b.mansard(insetRing(U, 0.5), H + 0.5, 6.5, 4.6, TILE, ROOF);

  // ---------------------------------------------------------------- corner turrets with red onion domes
  const tur = new Builder(b.rand);
  {
    const R = 3.3, TH = H + 2.4, Y0 = floorsFront[0].h;
    // the footprint stands on the kerb line, so the turrets are corbelled out above the street
    tur.lathe(0, Y0 - 1.9, 0, [[0.5, 0], [1.2, 0.35], [2.3, 1.0], [R + 0.16, 1.75], [R + 0.16, 2.05]], TRIM, 16);
    tur.cyl(0, Y0, 0, R, R, TH - Y0, grid(0x9a9283, (2 * Math.PI * R) / 8, 4.02, 0.5, 0.56, 0), 16, false);
    let y = 0;
    for (const fl of floorsFront) { y += fl.h; if (y > Y0 + 1) tur.cyl(0, y - 0.15, 0, R + 0.16, R + 0.16, 0.3, TRIM, 16); }
    tur.cyl(0, TH, 0, R + 0.55, R + 0.55, 0.45, TRIM, 16);
    tur.cyl(0, TH + 0.45, 0, R - 0.3, R - 0.3, 1.5, WALL, 16, false);
    tur.cyl(0, TH + 1.95, 0, R + 0.1, R + 0.1, 0.3, TRIM, 16);
    const dh = tur.dome(0, TH + 2.25, 0, R - 0.1, DOME, { shape: 'onion', seg: 20, rows: 9, ribs: 10, ribAmp: 0.03, h: 5.4 });
    tur.finial(0, TH + 2.25 + dh - 0.1, 0, 0.32, 2.2, GOLD);
  }
  const ti = 1.5;
  const turrets: Vec2[] = [[xS0 + ti, zF - ti], [xN1 - ti, zF - ti], [xS0 + ti, zBack + ti], [xS1 - ti, zBack + ti], [xN0 + ti, zN + ti], [xN1 - ti, zN + ti]];
  for (const t of turrets) b.at(t[0], 0, t[1], 0, () => b.stamp(tur));

  // ---------------------------------------------------------------- centre pavilion on the sea front
  const pw = 23, pz = 1.5, PH = H + 4.4, PY = floorsFront[0].h;
  {
    // the ground floor stays flush with the kerb-line wall; from the first floor up the pavilion oriels out on brackets
    const x0 = xm - pw / 2, x1 = xm + pw / 2;
    const pav: FacadeSpec = {
      ...front, bay: pw / 5, plinth: 0,
      floors: [
        { h: 8.0, o: pointed(2.6, 0.12, 5.6, 6), depth: 0.6, band: 0.25, bandOut: 0.2 },
        { h: 7.8, o: pointed(2.6, 0.12, 5.4, 6), depth: 0.6, band: 0.25, bandOut: 0.2 },
        { h: PH - 21, o: pointed(2.2, 0.8, 3.0, 6), depth: 0.5, sub: 2, band: 0.35, bandOut: 0.35 },
      ],
      cornice: 0.6, corniceOut: 0.9, parapet: 0,
    };
    b.facade([x1, zF + pz], [x0, zF + pz], PY, pav);
    const pavSide: FacadeSpec = { ...pav, pier: 0, floors: pav.floors.map((q) => ({ h: q.h, band: q.band, bandOut: q.bandOut })) };
    b.facade([x1, zF - 0.1], [x1, zF + pz], PY, pavSide, { n: 1 });
    b.facade([x0, zF + pz], [x0, zF - 0.1], PY, pavSide, { n: 1 });
    b.wall([x1, zF + pz], [x0, zF + pz], 0, (len) => {
      // soffit slab and brackets under the oriel
      b.box(len / 2, PY - 0.35, -pz / 2, len + 0.3, 0.35, pz + 0.3, TRIM, true);
      for (let k = 0; k <= 5; k++) { b.box((k * len) / 5, PY - 1.25, -pz * 0.55, 0.5, 0.9, pz * 0.9, TRIM, true); b.box((k * len) / 5, PY - 1.9, -pz * 0.8, 0.5, 0.65, pz * 0.4, TRIM, true); }
      for (const y of [13.2, 21.0]) {
        b.box(len / 2, y - 0.16, 0.55, len + 0.4, 0.16, 1.1, TRIM, true);
        b.box(len / 2, y, 1.06, len + 0.4, 0.95, 0.08, RAIL);
      }
      b.box(len / 2, PY, 0.5, len + 0.4, 0.95, 0.08, RAIL);
      b.box(len / 2, PY - 0.16, 0.28, len + 0.4, 0.16, 0.56, TRIM, true);
    });
    // twin gables and the pavilion roof
    b.box(xm, PH + 0.3, zF - 3 + pz / 2, pw, 0.3, 6 + pz, ROOF);
    for (const s of [-1, 1]) {
      b.gable(xm + s * pw * 0.27, PH + 0.3, zF + pz - 4.5, pw * 0.42, 9, 4.2, TILE, false, WALL);
      // slim octagonal turrets flanking the pavilion, corbelled like the corner ones
      const tx = xm + s * (pw / 2 + 0.2), tz = zF + pz - 0.5;
      b.lathe(tx, PY - 1.6, tz, [[0.3, 0], [0.8, 0.5], [1.55, 1.3], [1.55, 1.6]], TRIM, 8, undefined, Math.PI / 8);
      b.ngon(tx, PY, tz, 1.5, 1.45, PH + 3.2 - PY, WALL, 8, false);
      for (const y of [13.2, 21.0, PH]) b.ngon(tx, y - 0.15, tz, 1.68, 1.68, 0.32, TRIM, 8);
      b.ngon(tx, PH + 3.2, tz, 1.85, 1.85, 0.35, TRIM, 8);
      const dh = b.dome(tx, PH + 3.55, tz, 1.55, DOME, { shape: 'onion', seg: 12, rows: 7, h: 2.9 });
      b.finial(tx, PH + 3.5 + dh, tz, 0.2, 1.3, GOLD);
    }
  }

  // ---------------------------------------------------------------- the great dome
  {
    const y0 = H + 0.5, DR = 8.8, drumH = 13.5;
    b.ngon(xm, y0, zm, DR + 1.6, DR + 1.2, 3.2, WALL, 8);
    const drum: FacadeSpec = {
      floors: [{ h: drumH, o: pointed(3.0, 1.6, 5.6, 8), depth: 0.5, band: 0.5, bandOut: 0.5 }],
      wall: WALL, trim: TRIM, glass: G, bay: 8, pier: 0.8, pierOut: 0.3, pierPaint: TRIM,
    };
    b.facadeRing(circleRing(xm, zm, DR, 8, Math.PI / 8, Math.PI / 8 + Math.PI * 2), y0 + 3.2, drum);
    const yd = y0 + 3.2 + drumH;
    b.ngon(xm, yd, zm, DR + 0.9, DR + 0.9, 0.5, TRIM, 8);
    b.cyl(xm, yd + 0.5, zm, DR - 0.5, DR - 0.7, 1.3, DOMEDARK, 32, false);
    const dh = b.dome(xm, yd + 1.8, zm, DR - 0.55, DOME, { shape: 'onion', seg: 32, rows: 14, ribs: 16, ribAmp: 0.03, h: 14.5 });
    const yt = yd + 1.8 + dh;
    b.cyl(xm, yt - 1.5, zm, 1.5, 1.2, 2.2, TRIM, 10);
    b.dome(xm, yt + 0.7, zm, 1.35, DOME, { shape: 'onion', seg: 10, rows: 6, h: 2.1 });
    b.finial(xm, yt + 2.6, zm, 0.3, 3.2, GOLD);
    // eight little domed pinnacles round the drum
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = xm + Math.cos(a) * (DR + 0.6), pz2 = zm + Math.sin(a) * (DR + 0.6);
      b.ngon(px, y0 + 3.2, pz2, 0.7, 0.65, drumH + 1.4, TRIM, 6, false);
      b.dome(px, y0 + 4.6 + drumH, pz2, 0.8, DOME, { shape: 'onion', seg: 8, rows: 5, h: 1.6 });
    }
  }

  // ---------------------------------------------------------------- the tower wing (north)
  // The 1973 tower: a stone-coloured slab on an arcaded podium. Every bay between full-height piers is a balconied
  // room with a Mughal pointed-arch window; the crown is a tall arcade under a tiled chajja with red-domed chhatris
  // on the corners, answering the palace roofline.
  {
    const BODY = 0xb7ae9a;
    const TW = stone(BODY, { weather: 0.6, flood: 0.3 });
    const TWD = stone(0x9f9784, { weather: 0.7, flood: 0.25 });
    const TRAIL = stone(0xd4cab2, { weather: 0.5, jali: 0.22, flood: 0.35 });
    const LOBBY = glass(0x1a2228, { lit: 0.8, mx: 0.8, my: 1.2 });
    const zT0 = r[5][1], zT1 = r[10][1], xT0 = r[12][0], xT1 = r[10][0], xE = r[7][0], zE0 = r[6][1], zE1 = r[8][1];
    const link: Vec2[] = [[xN1, zN], [xT0, zN], [xT0, r[12][1]], [xN1, r[12][1]]];
    const pos = (q: Vec2[]): Vec2[] => (ringArea(q) > 0 ? q : q.slice().reverse());
    const slab: Vec2[] = pos(rectRing(xT0, zT0, xT1, zT1));
    const side: Vec2[] = pos(rectRing(xT1 - 0.6, zE0, xE, zE1));
    const BAY = 3.55, fh = 3.4, PH2 = fh * 3, NF = 19, YS = PH2 + NF * fh, CH = 6.2, NS = 8;
    const arcade: FacadeSpec = {
      floors: [{ h: PH2, o: pointed(2.5, 0.0, 5.0, 6), depth: 0.8, fill: LOBBY, band: 0.5, bandOut: 0.55 }],
      wall: TW, trim: TWD, glass: G, bay: BAY, pier: 0.62, pierOut: 0.3, pierPaint: TW, plinth: 0.6, plinthOut: 0.2, plinthPaint: TWD,
    };
    b.facadeRing(link, 0, { ...arcade, floors: [{ ...arcade.floors[0] }, { h: 5.4, o: pointed(1.9, 0.9, 2.4), band: 0.4, bandOut: 0.4 }] });
    b.poly(link, PH2 + 5.4, ROOF);
    b.facadeRing(slab, 0, arcade);
    b.facadeRing(side, 0, arcade);

    /** floors of balconied bays between piers on every side of a ring; the windows are drawn by the shader */
    const shaft = (ring: Vec2[], floors: number, balcony: boolean) => {
      const y0 = PH2, y1 = PH2 + floors * fh;
      for (let i = 0; i < ring.length; i++) {
        b.wall(ring[i], ring[(i + 1) % ring.length], 0, (len) => {
          const n = Math.max(1, Math.round(len / BAY)), bw = len / n;
          b.quad([0, y0, 0], [len, y0, 0], [len, y1, 0], [0, y1, 0], grid(BODY, bw, fh, 0.5, 0.66, 2, 0.85, true), [0, y0, len, y0, len, y1, 0, y1]);
          for (let k = 0; k <= n; k++) b.box(k * bw, y0, 0.3, 0.62, y1 - y0, 0.6, TW);
          // a sloping tiled chajja on brackets over the podium, like the palace eaves
          b.eave(-0.7, len + 0.7, y0 + 0.5, 1.5, 0.5, 0.12, TILE, balcony ? bw * 2 : 0, TWD);
          for (let k = 1; k < floors; k++) {
            const y = y0 + k * fh;
            if (balcony) b.box(len / 2, y - 0.14, 0.4, len, 1.04, 0.1, TRAIL, true);   // shallow balconies with pierced fronts
            else b.box(len / 2, y - 0.12, 0.2, len, 0.12, 0.4, TWD, true);
          }
        });
      }
    };
    shaft(slab, NF, true);
    shaft(side, NS, false);
    const sw = Math.abs(xT1 - xT0), sd = Math.abs(zT1 - zT0), sx = (xT0 + xT1) / 2, sz = (zT0 + zT1) / 2;
    for (const x of [xT0, xT1]) for (const z of [zT0, zT1]) b.box(x, PH2, z, 2.0, YS - PH2, 2.0, TW);
    // lower block: parapet and roof
    const yS = PH2 + NS * fh;
    b.facadeRing(side, yS, { floors: [{ h: 1.1, band: 0.3, bandOut: 0.45 }], wall: TW, trim: TWD, glass: null, bay: BAY }, { minLen: 0 });
    b.poly(side, yS + 0.3, ROOF);
    // crown: a tall arcade of real arches, tiled chajja, parapet
    const crown: FacadeSpec = {
      floors: [{ h: CH, o: pointed(2.3, 1.0, 3.1, 6), depth: 0.8, band: 0.4, bandOut: 0.5 }],
      wall: TW, trim: TWD, glass: glass(0x1a2228, { lit: 0.9, mx: 0, my: 0 }), bay: BAY, pier: 0.62, pierOut: 0.45, pierPaint: TW, parapet: 1.3, parapetPaint: TW,
    };
    b.box(sx, YS - 0.3, sz, sw + 1.7, 0.5, sd + 1.7, TWD, true);
    b.facadeRing(slab, YS, crown);
    for (let i = 0; i < 4; i++) {
      b.wall(slab[i], slab[(i + 1) % 4], 0, (len) => {
        b.box(len / 2, YS + 0.2, 0.62, len + 1.2, 0.9, 0.08, TRAIL);
        b.eave(-1.3, len + 1.3, YS + CH + 0.55, 1.7, 0.6, 0.14, TILE, 0, TWD);
      });
    }
    const TH = YS + CH + 1.3;
    b.poly(slab, TH - 0.5, ROOF);
    // red-domed chhatris on the corners, a tiled plant house between them
    for (const x of [Math.min(xT0, xT1) + 1.6, Math.max(xT0, xT1) - 1.6]) for (const z of [Math.min(zT0, zT1) + 1.6, Math.max(zT0, zT1) - 1.6]) {
      // square four-column chhatri
      b.box(x, TH - 0.5, z, 4.6, 1.1, 4.6, TW);
      for (const ax of [-1, 1]) for (const az of [-1, 1]) b.cyl(x + ax * 1.55, TH + 0.6, z + az * 1.55, 0.2, 0.17, 2.7, TRIM, 5, false);
      b.box(x, TH + 3.3, z, 4.5, 0.3, 4.5, TRIM, true);
      const dh = b.dome(x, TH + 3.6, z, 1.75, DOME, { shape: 'onion', seg: 10, rows: 5, h: 2.9 });
      b.spire(x, TH + 3.5 + dh, z, 0.14, 1.2, GOLD, 4);
    }
    b.box(sx, TH - 0.5, sz, sw * 0.5, 3.6, sd * 0.45, TWD);
    b.hip(sx, TH + 3.1, sz, sw * 0.5, sd * 0.45, 2.6, TILE, 0.5);
    b.cyl(sx + 2, TH + 5.2, sz - 6, 0.12, 0.08, 8, stone(0x8a8a8a, { metal: 0.6, rough: 0.5 }), 5);
  }

  lm.emit('taj', b, f);
  lm.claim([bd.id]);
  const c = f.toWorld(xm, zm);
  lm.entry({ key: 'taj', name: 'Taj Mahal Palace', x: c[0], z: c[1], height: 62, radius: radiusOf(bd.pts, c[0], c[1]) });
  void PAL;
}
