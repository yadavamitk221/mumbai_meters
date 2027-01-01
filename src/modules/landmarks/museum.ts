// CSMVS (Prince of Wales Museum): George Wittet's Indo-Saracenic museum of grey Kurla basalt and buff trachyte, a long
// range with domed corner pavilions and the big white Bijapur-style dome over the central hall, set in a garden.
import type { Lm } from './common';
import { one, radiusOf, ROOF } from './common';
import { frameOf, stone, glass, rectRing } from './kit';
import type { FacadeSpec, Opening } from './kit';
import { domedTurret, greatDome } from './saracenic';
import type { SaraPaints } from './saracenic';

export function buildMuseum(lm: Lm): void {
  const bd = one(lm, 'museum');
  if (!bd || bd.pts.length < 16) return;
  const f = frameOf(bd.pts, [-0.63, 0.78]); // the front looks south-west over the circular garden
  const r = f.ring;
  const b = lm.builder('museum');

  const WALL = stone(0x7d7f7a, { weather: 0.9, course: 0.4, flood: 0.95 });
  const WALL2 = stone(0x73756f, { weather: 0.9, course: 0.4, flood: 0.5 });
  const TRIM = stone(0xc6b188, { weather: 0.7, flood: 1 });
  const JALI = stone(0xbfa97e, { weather: 0.7, flood: 0.9, jali: 0.24 });
  const SHADE = stone(0x262421, { weather: 0.3, flood: 0.5 });
  const DOME = stone(0xdcd7ca, { weather: 0.9, rough: 0.6, flood: 1 });
  const GOLD = stone(0xb89a4a, { weather: 0.3, rough: 0.4, metal: 0.8, flood: 0.8 });
  const G = glass(0x182026, { lit: 0.5, mx: 0.6, my: 0.9 });
  const P: SaraPaints = { wall: WALL, trim: TRIM, dome: DOME, shade: SHADE, gold: GOLD, glass: G };

  const pt = (w: number, sill: number, spring: number, segs = 6): Opening => ({ w, sill, spring, arch: 'pointed', k: 0.8, segs });
  const FL = [6.0, 5.6, 4.4];
  const H = FL[0] + FL[1] + FL[2];
  const main: FacadeSpec = {
    floors: [
      { h: FL[0], o: pt(2.6, 0.9, 3.3), depth: 0.6, fill: JALI, band: 0.3, bandOut: 0.25 },
      { h: FL[1], o: pt(2.2, 0.5, 2.9), depth: 0.5, band: 0.26, bandOut: 0.2, balcony: 0.9 },
      { h: FL[2], o: pt(2.8, 0.8, 2.0, 4), sub: 2, depth: 0.7, fill: SHADE, band: 0.3, bandOut: 0.3 },
    ],
    wall: WALL, trim: TRIM, glass: G, bay: 4.5, depth: 0.5, plinth: 1.1, plinthOut: 0.3, pier: 0.7, pierOut: 0.25, pierPaint: TRIM, parapet: 1.2, parapetPaint: JALI,
  };
  const rear: FacadeSpec = {
    floors: FL.map((h, i) => ({ h, o: pt(1.9, 1.0, i === 2 ? 2.0 : 2.9, 4), band: 0.26, bandOut: 0.2 })),
    wall: WALL2, trim: TRIM, glass: G, bay: 4.8, depth: 0.3, plinth: 1.1, plinthOut: 0.3, parapet: 1.1,
  };

  const xL = r[0][0], xR = r[6][0], zBk = r[1][1], zFr = r[0][1];         // the long range
  const cx0 = r[15][0], cx1 = r[8][0], zPf = r[9][1];                       // centre block
  const px0 = r[13][0], px1 = r[10][0], zPorch = r[11][1];                  // entrance porch
  const xc = (cx0 + cx1) / 2;

  // walls round the whole footprint; the street / garden sides get the rich treatment
  b.facadeRing(r, 0, main, { spec: (i) => (i >= 1 && i <= 5 ? rear : main), skip: (i) => i >= 10 && i <= 12, ends: 0.3 });
  // bracketed chajja along the garden front and the ends
  const eaveRun = (a: [number, number], c: [number, number]) => b.wall(a, c, 0, (len) => b.eave(-0.9, len + 0.9, H - 0.05, 1.3, 0.45, 0.14, TRIM, 2.25, WALL2));
  eaveRun([cx0, zFr], [xL, zFr]); eaveRun([xR, zFr], [cx1, zFr]);
  eaveRun([xL, zFr], [xL, zBk]); eaveRun([xR, zBk], [xR, zFr]);
  eaveRun([xL, zBk], [r[2][0], zBk]); eaveRun([r[5][0], zBk], [xR, zBk]);
  b.poly(r, H + 0.1, ROOF);

  // domed pavilions at the four corners of the range
  const bands = [FL[0], FL[0] + FL[1], H];
  for (const x of [xL, xR]) for (const z of [zBk, zFr]) domedTurret(b, x, z, 2.5, H + 1.6, P, bands);

  // centre block rises a storey above the wings
  const CH = H + 5.2;
  const cen = rectRing(cx0, zBk, cx1, zPf);
  b.facadeRing(cen, H, {
    floors: [{ h: CH - H, o: pt(2.2, 0.9, 2.4), depth: 0.5, fill: JALI, band: 0.35, bandOut: 0.35 }],
    wall: WALL, trim: TRIM, glass: G, bay: 4.4, pier: 0.7, pierOut: 0.25, pierPaint: TRIM, parapet: 1.2, parapetPaint: JALI,
  });
  for (let i = 0; i < 4; i++) {
    const a = cen[i], c = cen[(i + 1) % 4];
    b.wall(a, c, 0, (len) => b.eave(-0.9, len + 0.9, CH - 0.05, 1.3, 0.45, 0.14, TRIM, 2.2, WALL2));
  }
  b.poly(cen, CH + 0.1, ROOF);
  for (const x of [cx0, cx1]) for (const z of [zBk + 0.5, zPf]) domedTurret(b, x, z, 2.1, CH + 1.2, P, [FL[0], FL[0] + FL[1], H, CH]);

  // the great white dome
  const zc = (zBk + zPf) / 2;
  b.ngon(xc, CH, zc, 9.6, 9.4, 1.6, WALL, 8);
  greatDome(b, xc, CH + 1.6, zc, 8.4, 6.4, P, { shape: 'onion', domeH: 10.8, ribs: 0, fill: SHADE });
  // small kiosks on the drum's shoulders
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const kx = xc + Math.cos(a) * 9.2, kz = zc + Math.sin(a) * 9.2;
    b.ngon(kx, CH + 1.6, kz, 0.6, 0.55, 7.4, TRIM, 6, false);
    b.dome(kx, CH + 9.0, kz, 0.75, DOME, { shape: 'onion', seg: 8, rows: 5, h: 1.4 });
  }

  // entrance porch: tall pointed arch, flanking turrets, its own little dome
  const PH = FL[0] + FL[1] + 1.0;
  b.wall([px1, zPorch], [px0, zPorch], 0, (len) => {
    b.panel(0, 0, len, PH, pt(4.6, 0, 5.2, 12), 2.6, WALL, SHADE);
    b.box(len / 2, 0, 0.15, len, 1.1, 0.3, TRIM);
    for (const s of [-1, 1]) b.box(len / 2 + s * 3.0, 0, 0.12, 0.55, PH - 0.8, 0.25, TRIM);
    b.box(len / 2, PH - 1.0, 0.14, 6.6, 0.45, 0.28, TRIM);
    b.eave(-0.9, len + 0.9, PH, 1.2, 0.42, 0.14, TRIM, 1.9, WALL2);
    b.box(len / 2, PH, -0.25, len, 1.1, 0.5, JALI);
  });
  b.facade([px1, zPf - 0.1], [px1, zPorch], 0, { floors: [{ h: PH, o: pt(2.2, 1.0, 4.0), fill: JALI }], wall: WALL, trim: TRIM, glass: G, bay: 9, parapet: 1.1, parapetPaint: JALI }, { n: 1 });
  b.facade([px0, zPorch], [px0, zPf - 0.1], 0, { floors: [{ h: PH, o: pt(2.2, 1.0, 4.0), fill: JALI }], wall: WALL, trim: TRIM, glass: G, bay: 9, parapet: 1.1, parapetPaint: JALI }, { n: 1 });
  b.poly(rectRing(px0, zPf - 0.1, px1, zPorch), PH + 0.1, ROOF);
  for (const x of [px0 + 0.9, px1 - 0.9]) domedTurret(b, x, zPorch - 0.9, 1.25, PH + 1.5, P, [FL[0], PH]);

  lm.emit('museum', b, f);
  lm.claim([bd.id]);
  const c = f.toWorld(xc, zc);
  lm.entry({ key: 'museum', name: 'CSMVS Museum', x: c[0], z: c[1], height: 40, radius: radiusOf(bd.pts, c[0], c[1]) });
}
