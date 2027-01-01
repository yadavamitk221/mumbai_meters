// General Post Office (1913, John Begg): Indo-Saracenic after the Gol Gumbaz of Bijapur. Dark basalt with buff Kurla
// and white Dhrangadhra dressings, long arcaded fronts, domed corner towers and the huge dome over the central hall.
import type { Lm } from './common';
import { one, radiusOf, collideRect, ROOF } from './common';
import { frameOf, stone, glass, rectRing } from './kit';
import type { FacadeSpec, Opening } from './kit';
import { domedTurret, greatDome } from './saracenic';
import type { SaraPaints } from './saracenic';

export function buildGpo(lm: Lm): void {
  const bd = one(lm, 'gpo');
  if (!bd || bd.pts.length < 14) return;
  const f = frameOf(bd.pts, [-0.28, 0.96]); // the long front faces Walchand Hirachand Marg (south)
  const r = f.ring;
  const b = lm.builder('gpo');

  const WALL = stone(0x85837c, { weather: 0.9, course: 0.4, flood: 0.95 });
  const WALL2 = stone(0x7b7973, { weather: 0.9, course: 0.4, flood: 0.45 });
  const TRIM = stone(0xc2ad84, { weather: 0.7, flood: 1 });
  const WHITE = stone(0xd9d3c2, { weather: 0.7, flood: 1 });
  const JALI = stone(0xc2ad84, { weather: 0.7, flood: 0.9, jali: 0.26 });
  const SHADE = stone(0x242220, { weather: 0.3, flood: 0.5 });
  const DOME = stone(0xbdb6a4, { weather: 1, rough: 0.8, flood: 1 });
  const GOLD = stone(0xb89a4a, { weather: 0.3, rough: 0.4, metal: 0.8, flood: 0.8 });
  const G = glass(0x182026, { lit: 0.6, mx: 0.6, my: 0.9 });
  const P: SaraPaints = { wall: WALL, trim: TRIM, dome: DOME, shade: SHADE, gold: GOLD, glass: G };

  const pt = (w: number, sill: number, spring: number, segs = 6): Opening => ({ w, sill, spring, arch: 'pointed', k: 0.8, segs });
  const FL = [6.8, 6.0, 5.2];
  const H = FL[0] + FL[1] + FL[2];
  const main: FacadeSpec = {
    floors: [
      { h: FL[0], o: pt(3.0, 0, 3.4, 8), depth: 1.5, fill: SHADE, band: 0.32, bandOut: 0.28, bandPaint: WHITE },
      { h: FL[1], o: pt(3.0, 1.0, 3.0), depth: 1.1, fill: SHADE, sub: 2, band: 0.28, bandOut: 0.2 },
      { h: FL[2], o: pt(2.6, 0.9, 2.5, 4), depth: 0.5, sub: 2, band: 0.3, bandOut: 0.3, bandPaint: WHITE },
    ],
    wall: WALL, trim: TRIM, glass: G, bay: 4.75, depth: 0.5, plinth: 1.0, plinthOut: 0.3, pier: 0.75, pierOut: 0.28, pierPaint: TRIM, parapet: 1.3, parapetPaint: JALI,
  };
  const back: FacadeSpec = {
    floors: FL.map((h, i) => ({ h, o: pt(2.0, i ? 1.0 : 0.6, i === 2 ? 2.5 : 3.2, 4), band: 0.28, bandOut: 0.2 })),
    wall: WALL2, trim: TRIM, glass: G, bay: 5.0, depth: 0.3, plinth: 1.0, plinthOut: 0.3, parapet: 1.2,
  };
  const zF = r[8][1], xL = r[8][0], xR = r[7][0], zIn = r[9][1];
  const xNR = r[2][0], zN = r[2][1], xNL = r[1][0];

  // rich arcades on the south front, its two ends and the north (Saint George Road) front; plainer inside the courts
  b.facadeRing(r, 0, main, { spec: (i) => (i === 7 || i === 8 || i === 6 || i === 1 || i === 2 ? main : back), ends: 0.3 });
  b.poly(r, H + 0.1, ROOF);
  const eaveRun = (a: [number, number], c: [number, number]) => b.wall(a, c, 0, (len) => b.eave(-0.9, len + 0.9, H - 0.05, 1.4, 0.5, 0.14, TRIM, 2.4, WALL2));
  eaveRun([xR, zF], [xL, zF]); eaveRun([xL, zF], [xL, zIn]); eaveRun([xR, r[6][1]], [xR, zF]);
  eaveRun([xNL, zN], [xNR, zN]); eaveRun([xNR, zN], [xNR, r[3][1]]);

  // domed towers on the outer corners
  const bands = [FL[0], FL[0] + FL[1], H];
  const corners: [number, number][] = [[xL, zF], [xR, zF], [xL, zIn], [xR, r[6][1]], [xNR, zN], [xNL, zN], [xNR, r[3][1]]];
  for (const c of corners) domedTurret(b, c[0], c[1], 3.0, H + 2.2, P, bands);

  // centre: a projecting three-arched porch, the hall block rising above the roofs, the great dome
  const xc = (xL + xR) / 2, hallW = 25, zc = zF - 13.5;
  const CH = H + 5.5;
  b.wall([xc + hallW / 2, zF + 3.2], [xc - hallW / 2, zF + 3.2], 0, (len) => {
    const bw = len / 3;
    for (let i = 0; i < 3; i++) {
      b.panel(i * bw, 0, bw, FL[0] + FL[1], pt(i === 1 ? 5.4 : 4.2, 0, i === 1 ? 6.6 : 6.0, 12), 2.6, WALL, SHADE);
      b.panel(i * bw, FL[0] + FL[1], bw, CH - FL[0] - FL[1], pt(3.6, 1.0, 4.6, 6), 0.6, WALL, JALI);
    }
    b.box(len / 2, 0, 0.16, len, 1.0, 0.32, TRIM);
    b.box(len / 2, FL[0] + FL[1] - 0.2, 0.16, len, 0.4, 0.32, WHITE);
    for (let i = 0; i <= 3; i++) b.box(i * bw, 0, 0.2, 1.0, CH, 0.4, TRIM);
    b.eave(-1.0, len + 1.0, CH, 1.5, 0.5, 0.15, TRIM, 2.1, WALL2);
    b.box(len / 2, CH, -0.3, len, 1.4, 0.6, JALI);
  });
  const side: FacadeSpec = { floors: [{ h: FL[0] + FL[1], band: 0.4, bandOut: 0.3, bandPaint: WHITE }, { h: CH - FL[0] - FL[1] }], wall: WALL, trim: TRIM, glass: G, bay: 5, parapet: 1.4, parapetPaint: JALI };
  b.facade([xc + hallW / 2, zF - 0.1], [xc + hallW / 2, zF + 3.2], 0, side);
  b.facade([xc - hallW / 2, zF + 3.2], [xc - hallW / 2, zF - 0.1], 0, side);
  const hall = rectRing(xc - hallW / 2, zc - hallW / 2, xc + hallW / 2, zF + 3.2);
  b.facadeRing(hall, H, { floors: [{ h: CH - H, o: pt(2.4, 0.9, 2.6), fill: JALI, depth: 0.5 }], wall: WALL, trim: TRIM, glass: G, bay: 5, parapet: 1.4, parapetPaint: JALI }, { skip: (i) => i === 2 });
  b.poly(hall, CH + 0.1, ROOF);
  for (const sx of [-1, 1]) {
    domedTurret(b, xc + sx * hallW / 2, zF + 3.2, 2.2, CH + 2.4, P, [FL[0] + FL[1], H, CH]);
    domedTurret(b, xc + sx * hallW / 2, zc - hallW / 2 + 0.5, 2.2, CH + 2.4, P, [H, CH]);
  }
  b.ngon(xc, CH, zc + 1.5, 12.4, 12.1, 1.8, WALL, 16);
  greatDome(b, xc, CH + 1.8, zc + 1.5, 11.0, 5.6, P, { shape: 'hemi', domeH: 10.8, sides: 16, fill: SHADE, opening: pt(2.0, 1.0, 2.8, 6) });
  collideRect(lm, f, xc - hallW / 2 - 2.4, zF - 0.5, xc + hallW / 2 + 2.4, zF + 4.4);

  lm.emit('gpo', b, f);
  lm.claim([bd.id]);
  const c = f.toWorld(xc, zc);
  lm.entry({ key: 'gpo', name: 'General Post Office', x: c[0], z: c[1], height: 40, radius: radiusOf(bd.pts, c[0], c[1]) });
}
