// Tier 2, heritage: Regal Cinema, Reserve Bank, St Thomas Cathedral, Jehangir Art Gallery, Cafe Leopold, Police HQ.
// Styled builds on the real footprint rings (walls via facadeRing so every model sits exactly on its footprint) with
// one or two signature features each. One merged mesh per landmark.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { one, radiusOf, collideRect, collideCircle, PAL, ROOF, TILE, DARK, IRON } from './common';
import { frameOf, stone, glass, glow, clockFace, rectRing, circleRing, insetRing, facadeHeight, centroid } from './kit';
import type { Builder, FacadeSpec, Frame, Opening, Paint } from './kit';

/** Flat polygon facing DOWN at height y (soffits of canopies). */
function soffit(b: Builder, ring: Vec2[], y: number, p: Paint): void {
  b.push().move(0, y, 0).scale(1, -1, 1);
  b.poly(ring, 0, p);
  b.pop();
}

/** Black plastic roof water tanks and a stair head: the clutter every Mumbai roof has. */
function roofClutter(b: Builder, x: number, y: number, z: number, n = 2): void {
  const tank = stone(0x1d1f22, { weather: 0.5, rough: 0.7 });
  for (let i = 0; i < n; i++) {
    b.cyl(x + i * 1.9, y, z, 0.75, 0.75, 1.5, tank, 10);
    b.cyl(x + i * 1.9, y + 1.5, z, 0.75, 0.3, 0.25, tank, 10);
  }
}

// ================================================================================================ Cafe Leopold

function buildLeopold(lm: Lm): void {
  const bd = one(lm, 'leopold');
  if (!bd) return;
  // front = the Causeway side (west); the long north side is on the side street
  const f = frameOf(bd.pts, [-0.96, -0.3]);
  const b = lm.builder('leopold');
  const W = stone(0xcbbd98, { weather: 1, flood: 0.3, rough: 0.95 });
  const WG = stone(0xbfb294, { weather: 1, flood: 0.3, rough: 0.95 });
  const T = stone(0xe1dccb, { weather: 0.85, flood: 0.35 });
  const SH = glass(0x26362f, { lit: 0.3, mx: 0.5, my: 0 });
  const CAFE = glass(0x3b2a1d, { lit: 1, mx: 1.45, my: 0, rough: 0.35 });
  const RED = stone(0x9a2a22, { weather: 0.55, rough: 0.8, ribs: 0.42 });
  const upper: Opening = { w: 1.35, sill: 0.35, spring: 2.75, arch: 'seg', k: 0.1, segs: 3 };
  const street: FacadeSpec = {
    wall: W, trim: T, glass: SH, bay: 3.3, depth: 0.22,
    floors: [
      { h: 4.6, o: { w: 2.75, sill: 0, spring: 3.35, arch: 'flat' }, fill: CAFE, depth: 0.45, band: 0.4, bandOut: 0.22, wall: WG },
      { h: 4.0, o: upper, hood: 0.22, balcony: 0.75, band: 0.25, bandOut: 0.14 },
      { h: 4.0, o: upper, hood: 0.22, sillOut: 0.2 },
    ],
    pier: 0.42, pierOut: 0.1, cornice: 0.5, corniceOut: 0.55, parapet: 1.0,
  };
  const back: FacadeSpec = {
    ...street,
    floors: [
      { h: 4.6, o: { w: 1.2, sill: 1.1, spring: 3.0, arch: 'flat' }, band: 0.4, bandOut: 0.22, wall: WG },
      { h: 4.0, o: { ...upper, sill: 0.9 }, band: 0.25, bandOut: 0.14 },
      { h: 4.0, o: { ...upper, sill: 0.9 } },
    ],
  };
  const ring = f.ring;
  const shop = (i: number) => i === 0 || i === 3; // 0 = side street (north), 3 = Causeway front
  b.facadeRing(ring, 0, street, { spec: (i) => (shop(i) ? street : back) });
  const H = facadeHeight(street);
  b.poly(ring, H + 0.5, ROOF);
  roofClutter(b, -2, H + 0.5, -6, 3);
  b.box(3, H + 0.5, -9, 4, 2.6, 3.4, W);
  // red awnings over every shop bay
  for (const i of [0, 3]) {
    const a = ring[i], c = ring[(i + 1) % ring.length];
    b.wall(a, c, 0, (len) => {
      const n = Math.max(1, Math.round(len / street.bay)), bw = len / n;
      for (let k = 0; k < n; k++) {
        // short projection: the Causeway kerb is barely a metre from the wall
        b.eave(k * bw + 0.22, (k + 1) * bw - 0.22, 3.62, 1.1, 0.5, 0.05, RED);
        b.box((k + 0.5) * bw, 2.9, 1.1, bw - 0.44, 0.22, 0.04, RED, true);
      }
      // fascia board behind the lettering
      b.box(len / 2, 3.74, 0.1, len * 0.86, 0.84, 0.12, stone(0x5a1512, { weather: 0.5 }));
    });
  }
  // fascia lettering (fictional): front and the side-street face
  const fa = ring[3], fb = ring[0];
  const fx = (fa[0] + fb[0]) / 2, fz = (fa[1] + fb[1]) / 2;
  const slant = Math.atan2(fb[1] - fa[1], fa[0] - fb[0]); // outward normal = (sin slant, cos slant)
  const style = { bg: '#5a1512', fg: '#f0e2b8', font: 'bold serif', glow: 0.55, spacing: 0.05 };
  lm.sign(f, fx + Math.sin(slant) * 0.18, 4.16, fz + Math.cos(slant) * 0.18, slant, 13.2, 0.76, 'CAFE  ·  SINCE 1871', style);
  lm.sign(f, ring[0][0] - 0.18, 4.16, 0, -Math.PI / 2, 22.5, 0.76, 'CAFE  ·  BAR  ·  RESTAURANT  ·  SINCE 1871', style);

  lm.emit('leopold', b, f);
  lm.claim([bd.id]);
  lm.entry({ key: 'leopold', name: 'Leopold Cafe', x: f.ox, z: f.oz, height: H + 1.5, radius: radiusOf(bd.pts, f.ox, f.oz) });
}

// ================================================================================================ Reserve Bank of India

function buildRbi(lm: Lm): void {
  const bd = one(lm, 'rbi');
  if (!bd) return;
  // the long south-west side looks over open ground towards the road: that is the columned front
  const f = frameOf(bd.pts, [-0.63, 0.77]);
  const b = lm.builder('rbi');
  const W = stone(0xb7ab92, { weather: 0.9, course: 0.5, flood: 0.85 });
  const WR = stone(0xa59a82, { weather: 1, course: 0.75, flood: 0.85 });
  const T = stone(0xcdc4ad, { weather: 0.8, flood: 0.9 });
  const GL = glass(0x1b262d, { lit: 0.35, mx: 0.55, my: 0.8 });
  const win: Opening = { w: 1.7, sill: 1.1, spring: 3.8, arch: 'flat' };
  const spec: FacadeSpec = {
    wall: W, trim: T, glass: GL, bay: 4.4, depth: 0.35,
    floors: [
      { h: 6.5, o: { w: 1.9, sill: 1.5, spring: 4.0, arch: 'round', segs: 4 }, wall: WR, band: 0.5, bandOut: 0.35 },
      { h: 5.0, o: win, hood: 0.25 },
      { h: 5.0, o: win },
      { h: 5.0, o: { ...win, spring: 3.5 }, band: 1.3, bandOut: 0.4 },
      { h: 4.2, o: { w: 1.5, sill: 1.0, spring: 3.1, arch: 'flat' } },
    ],
    pier: 0.85, pierOut: 0.2, cornice: 0.7, corniceOut: 0.7, parapet: 1.3, plinth: 1.0, plinthOut: 0.3, plinthPaint: WR,
  };
  b.facadeRing(f.ring, 0, spec);
  const H = facadeHeight(spec);
  b.poly(f.ring, H + 0.5, ROOF);
  b.box(0, H + 0.5, -2, 14, 3.2, 9, W);
  b.box(0, H + 3.7, -2, 14.8, 0.4, 9.8, T, true);

  // giant-order portico on a rusticated podium across the middle of the front
  const zf = Math.max(f.ring[0][1], f.ring[1][1]) - 0.05, pw = 30.8, pd = 2.7, base = 6.5, colH = 15;
  const podium: FacadeSpec = {
    wall: WR, trim: T, glass: GL, bay: 4.4, depth: 0.5,
    floors: [{ h: base, o: { w: 2.2, sill: 0.9, spring: 3.9, arch: 'round', segs: 6 }, fill: glass(0x241a12, { lit: 0.6, mx: 1.1, my: 0 }) }],
    plinth: 0.9, plinthOut: 0.25, plinthPaint: WR,
  };
  b.wall([pw / 2, zf + pd], [-pw / 2, zf + pd], 0, (len) => { b.bays(0, 0, len, podium, { n: 7 }); });
  b.wall([pw / 2, zf], [pw / 2, zf + pd], 0, (len) => { b.panel(0, 0, len, base, undefined, 0, WR, null); });
  b.wall([-pw / 2, zf + pd], [-pw / 2, zf], 0, (len) => { b.panel(0, 0, len, base, undefined, 0, WR, null); });
  b.poly(rectRing(-pw / 2, zf, pw / 2, zf + pd), base, T);
  b.box(0, base - 0.35, zf + pd / 2 + 0.1, pw + 0.5, 0.35, pd + 0.5, T, true);
  for (let i = 0; i < 8; i++) b.column(-pw / 2 + 1.5 + (i * (pw - 3)) / 7, base, zf + pd - 1.25, 0.82, colH, T, 12);
  b.box(0, base + colH, zf + pd / 2 - 0.1, pw, 1.7, pd + 0.2, T, true);
  b.box(0, base + colH + 1.7, zf + pd / 2, pw + 0.8, 0.45, pd + 1.0, T, true);
  b.box(0, base + colH + 2.15, zf + pd / 2 - 0.4, pw - 1, 1.6, pd - 0.6, W);
  // central steps to the door
  b.steps(0, 0, zf + pd + 2.1, 6.5, 6, 0.35, 0.15, T);
  // flag staff
  b.cyl(0, H + 3.9, -2, 0.08, 0.05, 7, IRON, 6);

  lm.emit('rbi', b, f);
  lm.claim([bd.id]);
  collideRect(lm, f, -pw / 2, zf, pw / 2, zf + pd + 0.2);
  lm.entry({ key: 'rbi', name: 'Reserve Bank of India', x: f.ox, z: f.oz, height: H + 4, radius: radiusOf(bd.pts, f.ox, f.oz) });
}

// ================================================================================================ Regal Cinema

function buildRegal(lm: Lm): void {
  const bd = one(lm, 'regal');
  if (!bd) return;
  // front = the rounded end that looks onto the circle (north-west)
  const f = frameOf(bd.pts, [-0.64, -0.77]);
  const b = lm.builder('regal');
  const W = stone(0xd3c49a, { weather: 0.95, flood: 0.55, rough: 0.95 });
  const BAND = stone(0x8a5a3a, { weather: 0.8, flood: 0.5 });
  const T = stone(0xe3dac0, { weather: 0.8, flood: 0.6 });
  const SHOP = glass(0x1f1a14, { lit: 0.9, mx: 1.6, my: 0, rough: 0.3 });
  const GL = glass(0x1d2a2e, { lit: 0.3, mx: 0.65, my: 0 });
  const win: Opening = { w: 2.7, sill: 1.15, spring: 3.1, arch: 'flat' };
  const spec: FacadeSpec = {
    wall: W, trim: T, glass: GL, bay: 4.3, depth: 0.25,
    floors: [
      { h: 5.0, o: { w: 3.3, sill: 0, spring: 3.7, arch: 'flat' }, fill: SHOP, depth: 0.5, band: 0.45, bandOut: 0.5, bandPaint: BAND },
      { h: 4.3, o: win, band: 0.22, bandOut: 0.16, bandPaint: BAND },
      { h: 4.3, o: win, band: 0.22, bandOut: 0.16, bandPaint: BAND },
      { h: 4.3, o: win, band: 0.22, bandOut: 0.16, bandPaint: BAND },
    ],
    cornice: 0.45, corniceOut: 0.35, parapet: 1.5,
  };
  const ring = f.ring;
  b.facadeRing(ring, 0, spec, { minLen: 3 });
  const H = facadeHeight(spec);
  b.poly(ring, H + 0.5, ROOF);
  // auditorium volume rising behind the front
  b.box(0, H + 0.5, f.minZ + 13, f.w - 5, 3.4, 22, W);
  b.box(0, H + 3.9, f.minZ + 13, f.w - 4.4, 0.35, 22.6, T, true);
  roofClutter(b, -4, H + 4.25, f.minZ + 8, 3);

  // vertical fins on the rounded front, rising past the parapet
  const out = insetRing(ring, -0.28);
  const front: number[] = [];
  for (let i = 0; i < ring.length; i++) if (ring[i][1] > f.maxZ - 17 && Math.abs(ring[i][0]) < f.w / 2 + 0.1 && ring[i][1] > 4) front.push(i);
  for (const i of front) {
    const p = out[i];
    b.box(p[0], 5.45, p[1], 0.55, H + 2.6 - 5.45, 0.55, T);
    b.box(p[0], H + 2.6, p[1], 0.75, 0.25, 0.75, BAND, true);
  }
  // stepped Deco pylon over the entrance
  let apex: Vec2 = [0, f.maxZ];
  for (const p of ring) if (p[1] >= apex[1] - 0.001) apex = p;
  const ax = Math.abs(apex[0]) < 4 ? apex[0] * 0.3 : 0, az = f.maxZ - 0.9;
  b.box(ax, H, az, 9.5, 3.0, 2.2, W);
  b.box(ax, H + 3.0, az, 9.9, 0.25, 2.5, BAND, true);
  b.box(ax, H + 3.25, az, 6.2, 2.4, 1.9, W);
  b.box(ax, H + 5.65, az, 6.6, 0.22, 2.2, BAND, true);
  b.box(ax, H + 5.87, az, 3.0, 2.3, 1.5, W);
  b.box(ax, H + 8.17, az, 3.3, 0.22, 1.8, BAND, true);
  b.cyl(ax, H + 8.39, az, 0.09, 0.05, 4.5, IRON, 6);
  for (const s of [-1, 0, 1]) b.box(ax + s * 0.8, H + 0.3, az + 1.12, 0.28, 7.4 - Math.abs(s) * 2.2, 0.12, T);

  // marquee canopy wrapping the rounded front, lit from below at night
  const o2 = insetRing(ring, -2.7);
  const band: Vec2[] = [];
  for (const i of front) band.push(ring[i]);
  for (let k = front.length - 1; k >= 0; k--) band.push(o2[front[k]]);
  if (band.length >= 4) {
    b.prism(band, 4.55, 0.55, BAND, T);
    soffit(b, band, 4.55, glow(0xffdf9c, 0.9));
    const lip: Vec2[] = [];
    const o3 = insetRing(ring, -2.78);
    for (const i of front) lip.push(o2[i]);
    for (let k = front.length - 1; k >= 0; k--) lip.push(o3[front[k]]);
    b.prism(lip, 4.62, 0.4, glow(0xa8382a, 1.1, 0.15), null);
  }
  // marquee board standing on the canopy
  const sz = f.maxZ + 2.1;
  b.box(ax, 5.1, sz - 0.14, 8.6, 1.7, 0.22, stone(0x3a1210, { weather: 0.4 }));
  lm.sign(f, ax, 5.95, sz, 0, 8.2, 1.4, 'CINEMA', { bg: '#4a120f', fg: '#ffe7a8', font: 'bold sans-serif', glow: 1, border: '#e9c46a', spacing: 0.12 });

  lm.emit('regal', b, f);
  lm.claim([bd.id]);
  lm.entry({ key: 'regal', name: 'Regal Cinema', x: f.ox, z: f.oz, height: H + 9, radius: radiusOf(bd.pts, f.ox, f.oz) });
}

// ================================================================================================ St Thomas Cathedral

function buildStThomas(lm: Lm): void {
  const bd = one(lm, 'stthomas');
  if (!bd) return;
  // tower at the west end (front), chancel / apse at the east end
  const f = frameOf(bd.pts, [-1, 0]);
  const b = lm.builder('stthomas');
  const W = stone(0xe3dece, { weather: 1, flood: 0.8, rough: 0.93 });
  const T = stone(0xd2ccb8, { weather: 0.9, flood: 0.8 });
  const GL = glass(0x2a2f45, { lit: 0.6, mx: 0.4, my: 0.55 });
  const DOOR = stone(PAL.teak, { weather: 0.5, rough: 0.8 });
  const ring = f.ring;
  const xa = f.maxX;                   // aisle wall
  const xn = 6.2;                      // nave (clerestory) wall
  const aisleH = 7.0, naveBase = 9.2, naveTop = 12.2;
  // where the nave body ends: the back wall on the -x side, and the west front
  const zFront = f.maxZ - 0.2;
  const zBack = Math.max(...ring.filter((p) => p[1] < 0 && p[0] < -xa + 1).map((p) => p[1]));
  const zTower = zFront - 8.0;

  const lancet: Opening = { w: 1.15, sill: 2.0, spring: 4.3, arch: 'pointed', k: 1.0, segs: 6 };
  const aisle: FacadeSpec = {
    wall: W, trim: T, glass: GL, bay: 4.6, depth: 0.4,
    floors: [{ h: aisleH, o: lancet, hood: 0.18 }],
    pier: 0.75, pierOut: 0.55, cornice: 0.35, corniceOut: 0.3, parapet: 0.55, plinth: 0.8, plinthOut: 0.2,
  };
  const apse: FacadeSpec = {
    ...aisle, bay: 3.3, pier: 0.5, pierOut: 0.4,
    floors: [{ h: 9.6, o: { w: 1.2, sill: 2.6, spring: 6.2, arch: 'pointed', k: 1.0, segs: 6 } }],
  };
  // apse = the part of the ring that sticks out behind the nave's back wall, near the axis
  const isApse = (i: number) => {
    const a = ring[i], c = ring[(i + 1) % ring.length];
    return Math.min(a[1], c[1]) < zBack - 0.5 && Math.abs(a[0]) < xa - 2 && Math.abs(c[0]) < xa - 2;
  };
  b.facadeRing(ring, 0, aisle, { minLen: 2.4, spec: (i) => (isApse(i) ? apse : aisle) });

  // aisle lean-to roofs
  const ye = aisleH + 0.2;
  b.quad([-xa - 0.3, ye, zBack], [-xa - 0.3, ye, zTower], [-xn, naveBase, zTower], [-xn, naveBase, zBack], TILE);
  b.quad([xa + 0.3, ye, zTower], [xa + 0.3, ye, zBack], [xn, naveBase, zBack], [xn, naveBase, zTower], TILE);
  // their end triangles
  b.tri([-xa, ye, zBack], [-xn, ye, zBack], [-xn, naveBase, zBack], W);
  b.tri([xn, ye, zBack], [xa, ye, zBack], [xn, naveBase, zBack], W);
  b.tri([-xn, ye, zTower], [-xa, ye, zTower], [-xn, naveBase, zTower], W);
  b.tri([xa, ye, zTower], [xn, ye, zTower], [xn, naveBase, zTower], W);
  // clerestory
  const cler: FacadeSpec = {
    wall: W, trim: T, glass: GL, bay: 4.6, depth: 0.25,
    floors: [{ h: naveTop - naveBase, o: { w: 0.9, sill: 0.5, spring: 1.6, arch: 'round', segs: 4 } }],
    cornice: 0.25, corniceOut: 0.25,
  };
  b.facade([-xn, zTower], [-xn, zBack], naveBase, cler);
  b.facade([xn, zBack], [xn, zTower], naveBase, cler);
  // nave end walls above the aisles, gabled nave roof
  b.wall([-xn, zBack], [xn, zBack], ye, (len) => { b.panel(0, 0, len, naveTop - ye, undefined, 0, W, null); });
  b.wall([xn, zTower], [-xn, zTower], ye, (len) => { b.panel(0, 0, len, naveTop - ye, undefined, 0, W, null); });
  b.gable(0, naveTop, (zBack + zTower) / 2, xn * 2, zTower - zBack, 4.4, TILE, false, W, 0.4);
  // a cross on the east gable
  b.box(0, naveTop + 4.4, zBack + 0.1, 0.16, 1.4, 0.16, T);
  b.box(0, naveTop + 5.2, zBack + 0.1, 0.8, 0.16, 0.16, T);
  // flat roofs beside the tower and over the vestry
  b.poly(rectRing(-xa, zTower, xa, zFront), aisleH + 0.25, ROOF);
  const zVest = Math.min(...ring.filter((p) => p[0] > xa - 1).map((p) => p[1]));
  if (zVest < zBack - 0.5) b.poly(rectRing(xn, zVest, xa, zBack), aisleH + 0.25, ROOF);
  // apse: taller walls, faceted roof
  const apsePts: Vec2[] = [];
  for (let i = 0; i < ring.length; i++) if (isApse(i)) { if (!apsePts.length) apsePts.push(ring[i]); apsePts.push(ring[(i + 1) % ring.length]); }
  if (apsePts.length >= 3) {
    const a0 = apsePts[0], a1 = apsePts[apsePts.length - 1];
    const closed: Vec2[] = [...apsePts];
    if (a1[1] < zBack - 0.3) closed.push([a1[0], zBack]);
    if (a0[1] < zBack - 0.3) closed.unshift([a0[0], zBack]);
    // wall of the apse that rises above the vestry roof
    if (a1[1] < zBack - 0.3) b.wall([a1[0], a1[1]], [a1[0], zBack], aisleH, (len) => { b.panel(0, 0, len, 9.6 - aisleH + 0.4, undefined, 0, W, null); });
    if (a0[1] < zBack - 0.3) b.wall([a0[0], zBack], [a0[0], a0[1]], aisleH, (len) => { b.panel(0, 0, len, 9.6 - aisleH + 0.4, undefined, 0, W, null); });
    b.mansard(closed, 9.95, 3.4, 3.2, TILE);
  }

  // west tower
  const th = 4.3, tz0 = zTower, tz1 = zFront + 0.55;
  const tRing = rectRing(-th, tz0, th, tz1);
  const stage = (h: number, o?: Opening, sub = 1): FacadeSpec['floors'][number] => ({ h, o, sub, band: 0.35, bandOut: 0.22 });
  const towerSide: FacadeSpec = {
    wall: W, trim: T, glass: GL, bay: 2 * th, depth: 0.45,
    floors: [
      stage(8.0, { w: 1.3, sill: 2.4, spring: 5.2, arch: 'pointed', k: 1, segs: 6 }),
      stage(7.0, { w: 1.5, sill: 1.2, spring: 4.2, arch: 'pointed', k: 1, segs: 6 }),
      stage(5.4),
      { h: 6.4, o: { w: 3.4, sill: 1.0, spring: 3.6, arch: 'pointed', k: 1, segs: 6 }, sub: 2, fill: DARK },
    ],
    cornice: 0.5, corniceOut: 0.45, parapet: 1.1, merlon: 0.55, plinth: 0.9, plinthOut: 0.22,
  };
  const towerFront: FacadeSpec = {
    ...towerSide,
    floors: [{ ...towerSide.floors[0], o: { w: 2.6, sill: 0, spring: 3.4, arch: 'pointed', k: 1, segs: 8 }, fill: DOOR, depth: 0.7 }, ...towerSide.floors.slice(1)],
  };
  b.facadeRing(tRing, 0, towerSide, { spec: (i) => (i === 2 ? towerFront : towerSide) });
  const TH = facadeHeight(towerSide);
  b.poly(tRing, TH + 0.4, ROOF);
  // clock faces (they show the game time) on the three free sides
  const cy = 15 + 2.7;
  const clock = (a: Vec2, c: Vec2) => b.wall(a, c, 0, (len) => {
    b.box(len / 2, cy - 1.85, 0.03, 3.7, 3.7, 0.1, T);
    b.face(len / 2, cy, 3.3, 3.3, 0.1, clockFace());
  });
  clock([th, tz1], [-th, tz1]);
  clock([th, tz0], [th, tz1]);
  clock([-th, tz1], [-th, tz0]);
  // angle buttresses and crocketed pinnacles
  for (const sx of [-1, 1]) for (const sz of [0, 1]) {
    const px = sx * th, pz = sz ? tz1 : tz0;
    b.box(px, 0, pz, 1.25, 15, 1.25, W);
    b.box(px, 15, pz, 1.0, TH - 15, 1.0, W);
    b.box(px, TH, pz, 0.9, 2.6, 0.9, W);
    b.box(px, TH + 2.6, pz, 1.1, 0.2, 1.1, T, true);
    b.spire(px, TH + 2.8, pz, 0.62, 3.6, T, 4);
  }
  b.cyl(0, TH + 0.4, (tz0 + tz1) / 2, 0.07, 0.04, 6, IRON, 6);
  // west door steps
  b.steps(0, 0, tz1 + 1.3, 4.2, 3, 0.4, 0.16, T);

  lm.emit('stthomas', b, f);
  lm.claim([bd.id]);
  lm.entry({ key: 'stthomas', name: 'St Thomas Cathedral', x: f.ox, z: f.oz, height: TH + 6, radius: radiusOf(bd.pts, f.ox, f.oz) });
}

// ================================================================================================ Jehangir Art Gallery

function buildJehangir(lm: Lm): void {
  const bd = one(lm, 'jehangir');
  if (!bd) return;
  // the convex side faces Kala Ghoda (north-west)
  const f = frameOf(bd.pts, [-0.7, -0.7]);
  const b = lm.builder('jehangir');
  const C = stone(0xcdc4ae, { weather: 1, rough: 0.95, flood: 0.25 });
  const CF = stone(0xc4bba6, { weather: 1, rough: 0.95, ribs: 0.55, flood: 0.25 });
  const CD = stone(0x9f978a, { weather: 1, rough: 0.95 });
  const CW = stone(0xe0dacb, { weather: 0.7, rough: 0.9, flood: 0.5 });
  const GL = glass(0x1a242b, { lit: 0.75, mx: 1.25, my: 0, rough: 0.2 });
  const spec: FacadeSpec = {
    wall: C, trim: C, glass: GL, bay: 5.0, depth: 0.4,
    floors: [
      { h: 4.4, o: { w: 4.0, sill: 0.35, spring: 3.35, arch: 'flat' }, band: 0.45, bandOut: 0.9, bandPaint: CD },
      { h: 5.4, o: { w: 4.0, sill: 3.5, spring: 4.5, arch: 'flat' }, wall: CF, fill: glass(0x1a242b, { lit: 0.5, mx: 0.8, my: 0 }), depth: 0.25 },
    ],
    cornice: 0.5, corniceOut: 0.8, parapet: 0.7, plinth: 0.35, plinthOut: 0.12, plinthPaint: CD,
  };
  const ring = f.ring;
  b.facadeRing(ring, 0, spec, { minLen: 3.5 });
  const H = facadeHeight(spec);
  b.poly(ring, H + 0.4, ROOF);
  // north-light roof monitors over the galleries
  const c0 = centroid(ring);
  for (let i = -1; i <= 1; i++) b.box(c0[0] + 14 + i * 6.5, H + 0.4, c0[1] + 2 - i * 1.6, 4.6, 1.5, 6, CD);

  // the curved cantilevered entrance canopy on the corner that looks at Kala Ghoda (north-west)
  const ch = Math.cos(f.h), sh = Math.sin(f.h);
  const hx = -0.7 * ch - -0.7 * sh, hz = -0.7 * sh + -0.7 * ch;   // the hint direction in local coordinates
  const hl = Math.hypot(hx, hz), nx = hx / hl, nz = hz / hl;
  let corner = ring[0], best = -Infinity;
  for (const p of ring) { const d = p[0] * nx + p[1] * nz; if (d > best) { best = d; corner = p; } }
  const mx = corner[0] - nx * 0.8, mz = corner[1] - nz * 0.8;
  const ry = Math.atan2(nx, nz);
  const R = 6.8;
  const cols: Vec2[] = [];
  b.at(mx, 0, mz, ry, () => {
    const half = circleRing(0, 0, R, 14, 0, Math.PI);
    const rim = circleRing(0, 0, R + 0.2, 14, 0, Math.PI);
    b.push().move(0, 3.9, 0).tilt(-0.09);
    b.prism(half, 0, 0.5, CW, CW);
    soffit(b, half, 0, stone(0xdcd6c6, { weather: 0.4 }));
    b.prism(rim, -0.15, 1.0, CW, CW);
    soffit(b, rim, -0.15, CW);
    b.pop();
    for (const s of [-1, 1]) {
      const lx = s * 3.4, lz = 4.6;
      b.cyl(lx, 0, lz, 0.22, 0.18, 4.35, CD, 8, false);
      cols.push([mx + lx * Math.cos(ry) + lz * Math.sin(ry), mz - lx * Math.sin(ry) + lz * Math.cos(ry)]);
    }
    b.box(0, 0, 2.6, 8.5, 0.16, 5.2, CD);
    // backing for the lettering that stands on the canopy
    b.box(0, 5.25, R - 0.5, 8.2, 0.95, 0.12, CD);
  });
  lm.sign(f, mx + nx * (R - 0.42), 5.73, mz + nz * (R - 0.42), ry, 8.0, 0.8, 'ART GALLERY', { bg: '#9f978a', fg: '#f3efe2', font: 'bold sans-serif', spacing: 0.25, glow: 0.5 });

  lm.emit('jehangir', b, f);
  lm.claim([bd.id]);
  for (const c of cols) collideCircle(lm, f, c[0], c[1], 0.3);
  lm.entry({ key: 'jehangir', name: 'Jehangir Art Gallery', x: f.ox, z: f.oz, height: H + 2, radius: radiusOf(bd.pts, f.ox, f.oz) });
}

// ================================================================================================ Maharashtra Police Headquarters

function buildPoliceHq(lm: Lm): void {
  const blocks = lm.city.landmark('policehq');
  if (!blocks.length) return;
  const all: Vec2[] = [];
  for (const bd of blocks) for (const p of bd.pts) all.push(p);
  const c = centroid(all);
  const f: Frame = frameOf(all, [0, 1], { exact: true, origin: c });
  const b = lm.builder('policehq');
  const B = stone(0x5f666a, { weather: 0.9, course: 0.4, flood: 0.6 });
  const BD = stone(0x4c5256, { weather: 1, course: 0.5, flood: 0.5 });
  const BT = stone(0xc4b08a, { weather: 0.85, flood: 0.75 });
  const GL = glass(0x1a2228, { lit: 0.4, mx: 0.5, my: 0.8 });
  const VER = glass(0x15110d, { lit: 0.35, mx: 0, my: 0, rough: 0.6 });
  const spec: FacadeSpec = {
    wall: B, trim: BT, glass: GL, bay: 5.3, depth: 0.3,
    floors: [
      { h: 5.0, o: { w: 2.4, sill: 0, spring: 2.7, arch: 'pointed', k: 0.9, segs: 4 }, fill: VER, depth: 0.7, band: 0.3, bandOut: 0.2 },
      { h: 4.6, o: { w: 1.7, sill: 1.0, spring: 2.6, arch: 'pointed', k: 0.95, segs: 4 }, band: 0.3, bandOut: 0.2 },
      { h: 4.1, o: { w: 1.3, sill: 1.0, spring: 2.9, arch: 'flat' }, depth: 0.16 },
    ],
    pier: 0.5, pierOut: 0.16, pierPaint: B, cornice: 0.5, corniceOut: 0.5, plinth: 1.0, plinthOut: 0.22, plinthPaint: BD,
  };
  // plainer walls for the sides that only face the compound
  const plain: FacadeSpec = {
    ...spec, bay: 6.2, pier: 0,
    floors: [
      { h: 5.0, o: { w: 1.5, sill: 1.1, spring: 3.3, arch: 'flat' }, depth: 0.2, band: 0.3, bandOut: 0.2 },
      { h: 4.6, o: { w: 1.5, sill: 1.0, spring: 3.2, arch: 'flat' }, depth: 0.2, band: 0.3, bandOut: 0.2 },
      { h: 4.1, o: { w: 1.25, sill: 1.0, spring: 2.9, arch: 'flat' }, depth: 0.2 },
    ],
  };
  const H = facadeHeight(spec);
  const eaveY = H + 0.3;
  let maxR = 0;
  for (const bd of blocks) {
    const ring = bd.pts.map(f.toLocal);
    const rc = centroid(ring);
    // a side is "public" when open ground (not another block of the HQ) lies 9 m in front of its middle
    const open = (i: number): boolean => {
      const a = ring[i], q = ring[(i + 1) % ring.length];
      const len = Math.hypot(q[0] - a[0], q[1] - a[1]);
      const ox = (q[1] - a[1]) / len, oz = -(q[0] - a[0]) / len;
      const mxx = (a[0] + q[0]) / 2, mzz = (a[1] + q[1]) / 2;
      // sides that look back into the compound are never seen from a road
      if (ox * -mxx + oz * -mzz > 0.35 * Math.hypot(mxx, mzz)) return false;
      for (const d of [9, 20]) {
        const w = f.toWorld(mxx + ox * d, mzz + oz * d);
        if (lm.city.buildingAt(w[0], w[1])) return false;
      }
      return true;
    };
    b.facadeRing(ring, 0, spec, { minLen: 4, spec: (i, len) => (len >= 9 && open(i) ? spec : plain) });
    b.mansard(ring, eaveY, 3.1, 3.5, TILE, ROOF);
    // gabled frontispiece in the middle of each long public front, gables on the public ends
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], q = ring[(i + 1) % ring.length];
      const len = Math.hypot(q[0] - a[0], q[1] - a[1]);
      if (len < 12 || !open(i)) continue;
      const gw = len >= 40 ? 9.6 : len <= 24 ? Math.min(len - 3, 11) : 0;
      if (!gw) continue;
      b.wall(a, q, 0, (l) => {
        const x0 = l / 2 - gw / 2, x1 = l / 2 + gw / 2, out = 0.9, rise = gw * 0.55;
        b.push().move(x0, 0, out);
        b.bays(0, 0, gw, { ...spec, cornice: 0.35, corniceOut: 0.3 }, { n: 2 });
        b.pop();
        b.quad([x0, 0, 0], [x0, 0, out], [x0, H, out], [x0, H, 0], B);
        b.quad([x1, 0, out], [x1, 0, 0], [x1, H, 0], [x1, H, out], B);
        b.gable(l / 2, H + 0.2, out - 2.6, gw, 5.2, rise, TILE, false, B, 0.25);
        // buff coping on the gable, finial, rose window
        b.box(l / 2, H + 0.05, out + 0.06, gw + 0.5, 0.3, 0.2, BT, true);
        b.push().move(l / 2, H + 0.2 + rise * 0.38, out + 0.03).tilt(Math.PI / 2);
        b.cyl(0, 0, 0, 1.15, 1.15, 0.1, BT, 12);
        b.cyl(0, 0.08, 0, 0.8, 0.8, 0.06, GL, 12);
        b.pop();
        b.spire(l / 2, H + 0.2 + rise, out - 0.1, 0.32, 1.5, BT, 4);
        for (const xx of [x0 + 0.35, x1 - 0.35]) {
          b.box(xx, 0, out + 0.1, 0.8, H + 1.6, 0.8, B);
          b.spire(xx, H + 1.6, out + 0.1, 0.6, 2.2, BT, 4);
        }
      });
    }
    // chimneys / ventilators on the ridge
    b.box(rc[0], eaveY + 3.5, rc[1], 1.1, 1.6, 1.1, BD);
    maxR = Math.max(maxR, radiusOf(bd.pts, c[0], c[1]));
  }
  lm.emit('policehq', b, f);
  lm.claim(blocks.map((q) => q.id));
  lm.entry({ key: 'policehq', name: 'Maharashtra Police Headquarters', x: c[0], z: c[1], height: eaveY + 3.5, radius: maxR });
}

// ================================================================================================

export function buildTier2b(lm: Lm): void {
  const steps: [string, (l: Lm) => void][] = [
    ['regal', buildRegal], ['rbi', buildRbi], ['stthomas', buildStThomas], ['jehangir', buildJehangir], ['leopold', buildLeopold], ['policehq', buildPoliceHq],
  ];
  for (const [name, fn] of steps) {
    try { fn(lm); } catch (err) { console.error(`[landmarks] ${name} failed`, err); }
  }
}

