// Tier 2, modern: Churchgate station, the Stock Exchange tower, the two Nariman Point hotels, Express Towers,
// Vidhan Bhavan and Mantralaya. Styled extrusions standing on the real footprints: podium + tower massing, procedural
// window grids (kit `grid` paint), a real ground floor, roof clutter, and one or two signature features each.
import type { Vec2 } from '../../core/types';
import type { Lm } from './common';
import { one, radiusOf, ROOF, IRON, collideCircle, collideRect } from './common';
import { Builder, frameOf, stone, glass, grid, glow, metal, insetRing, ringArea, rectRing } from './kit';
import type { Paint, FacadeSpec } from './kit';

// ------------------------------------------------------------------------------------------------ helpers

const up = (ring: Vec2[]): Vec2[] => (ringArea(ring) > 0 ? ring : ring.slice().reverse());

const RED_LAMP = glow(0xff2a18, 2.2, 0.35);
const ROOF_DARK = stone(0x4f4d49, { weather: 0.9, rough: 0.95 });
const ROOF_LIGHT = stone(0x9a968c, { weather: 1, rough: 0.95 });
const TANK = stone(0x2b2b2c, { weather: 0.4, rough: 0.7 });

/** Ground-floor glazing: less mirror-like than the kit default so it does not go pitch black without an environment map. */
const lobbyGlass = (hex: number, lit: number, mx: number): Paint => ({ ...glass(hex, { lit, mx, my: 0, rough: 0.2 }), metal: 0.3 });

/** Solid parapet round a roof: outer face, top and inner face. */
function parapet(b: Builder, ring: Vec2[], y: number, h: number, p: Paint, t = 0.3): void {
  const r = up(ring), inner = insetRing(r, t);
  b.prism(r, y, h, p, null);
  for (let i = 0; i < r.length; i++) {
    const j = (i + 1) % r.length;
    const a = r[i], c = r[j], a2 = inner[i], c2 = inner[j];
    b.quad([c[0], y + h, c[1]], [a[0], y + h, a[1]], [a2[0], y + h, a2[1]], [c2[0], y + h, c2[1]], p);
    b.quad([a2[0], y, a2[1]], [c2[0], y, c2[1]], [c2[0], y + h, c2[1]], [a2[0], y + h, a2[1]], p);
  }
}

/** Walls of a ring from y0 to y0 + h in `wall`, a flat roof and a parapet. */
function slab(b: Builder, ring: Vec2[], y0: number, h: number, wall: Paint, parPaint: Paint, roof: Paint = ROOF, par = 1.0): void {
  b.prism(ring, y0, h, wall, null);
  b.poly(up(ring), y0 + h, roof);
  if (par > 0) parapet(b, ring, y0 + h, par, parPaint);
}

/** Down-facing polygon (underside of an overhang), so nothing is see-through from the street. */
function soffit(b: Builder, ring: Vec2[], y: number, p: Paint): void {
  b.push().scale(1, -1, 1);
  b.poly(up(ring), -y, p);
  b.pop();
}

/** A projecting ledge round a ring: sides, top and underside. */
function ledge(b: Builder, ring: Vec2[], y: number, h: number, out: number, p: Paint, top = true): void {
  const r = insetRing(up(ring), -out);
  b.prism(r, y, h, p, top ? p : null);
  soffit(b, r, y, p);
}

/** Thin projecting slabs (sun shades / floor edges) round a ring at n levels. */
function bands(b: Builder, ring: Vec2[], y0: number, dy: number, n: number, out: number, h: number, p: Paint): void {
  for (let i = 0; i < n; i++) ledge(b, ring, y0 + i * dy, h, out, p);
}

/** Vertical fins standing proud of every long side of a ring. */
function fins(b: Builder, ring: Vec2[], y0: number, h: number, spacing: number, w: number, out: number, p: Paint, minLen = 6, skip?: (i: number) => boolean): void {
  const r = up(ring);
  for (let i = 0; i < r.length; i++) {
    if (skip && skip(i)) continue;
    const a = r[i], c = r[(i + 1) % r.length];
    b.wall(a, c, y0, (len) => {
      if (len < minLen) return;
      const n = Math.max(1, Math.round(len / spacing));
      for (let k = 0; k <= n; k++) b.box((k * len) / n, 0, out / 2 - 0.02, w, h, out + 0.04, p);
    });
  }
}

/** A glazed ground floor with real openings on every side of the ring. Returns its height. */
function groundFloor(b: Builder, ring: Vec2[], h: number, bay: number, wall: Paint, trim: Paint, fill: Paint, depth = 0.6): number {
  const spec: FacadeSpec = {
    floors: [{ h, o: { w: bay - 1.1, sill: 0.12, spring: h - 0.95, arch: 'flat' }, depth, fill }],
    wall, trim, glass: fill, bay, plinth: 0.35, plinthOut: 0.12, plinthPaint: trim,
  };
  b.facadeRing(ring, 0, spec, { minLen: bay * 0.7 });
  return h;
}

function plant(b: Builder, x: number, y: number, z: number, w: number, d: number, h: number, p: Paint, cap: Paint = ROOF_DARK): void {
  b.box(x, y, z, w, h, d, p);
  b.box(x, y + h, z, w + 0.5, 0.22, d + 0.5, cap);
}
function tank(b: Builder, x: number, y: number, z: number, r: number, h: number): void {
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(x + dx * r * 0.6, y, z + dz * r * 0.6, 0.18, 1.2, 0.18, IRON);
  b.cyl(x, y + 1.2, z, r, r, h, TANK, 10);
  b.cyl(x, y + 1.2 + h, z, r, 0.15, r * 0.25, TANK, 10, false);
}
function mast(b: Builder, x: number, y: number, z: number, h: number): void {
  b.cyl(x, y, z, 0.32, 0.1, h, IRON, 6, false);
  for (let i = 1; i <= 3; i++) b.box(x, y + (h * i) / 4, z, 1.5 - i * 0.3, 0.1, 0.1, IRON, true);
  b.box(x, y + h, z, 0.35, 0.35, 0.35, RED_LAMP, true);
}
/** A scatter of plant rooms, tanks and a mast over a rectangle of roof. */
function roofClutter(b: Builder, x0: number, z0: number, x1: number, z1: number, y: number, p: Paint, mastH = 0): void {
  const r = b.rand, w = x1 - x0, d = z1 - z0;
  plant(b, x0 + w * 0.3, y, z0 + d * 0.45, w * 0.28, d * 0.4, 3.4, p);
  plant(b, x0 + w * 0.7, y, z0 + d * 0.55, w * 0.18, d * 0.3, 2.6, p);
  tank(b, x0 + w * (0.82 + r() * 0.06), y, z0 + d * 0.22, Math.min(1.8, d * 0.1), 2.0);
  tank(b, x0 + w * (0.1 + r() * 0.05), y, z0 + d * 0.8, Math.min(1.5, d * 0.09), 1.8);
  for (let i = 0; i < 4; i++) b.box(x0 + w * (0.42 + i * 0.05), y, z0 + d * 0.85, 1.2, 1.0, 1.6, metal(0x8a8c8c, 0.55, 0.5));
  if (mastH > 0) mast(b, x0 + w * 0.3, y + 3.6, z0 + d * 0.45, mastH);
}

/** Inward-facing walls and floor of a light well cut into a roof. */
function courtyard(b: Builder, x0: number, z0: number, x1: number, z1: number, yFloor: number, yTop: number, wall: Paint, floor: Paint): void {
  const r = rectRing(x0, z0, x1, z1), h = yTop - yFloor;
  let u = 0;
  for (let i = 0; i < 4; i++) {
    const a = r[i], c = r[(i + 1) % 4], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    b.quad([a[0], yFloor, a[1]], [c[0], yFloor, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], wall, [u, yFloor, u + l, yFloor, u + l, yFloor + h, u, yFloor + h]);
    u += l;
  }
  b.poly(r, yFloor, floor);
}

/** True when a world point is clear of carriageways and other buildings (for canopy columns outside a footprint). */
function free(lm: Lm, p: Vec2): boolean { return !lm.city.onRoad(p[0], p[1], 1.2) && !lm.city.buildingAt(p[0], p[1]) && lm.city.isLand(p[0], p[1]); }

// ------------------------------------------------------------------------------------------------ Churchgate

function churchgate(lm: Lm): void {
  const bd = one(lm, 'churchgate');
  if (!bd) return;
  // front = Veer Nariman Road (south); the long east side runs along Maharshi Karve Road
  const f = frameOf(bd.pts, [-0.25, 0.97]);
  const b = lm.builder('churchgate');
  const CREAM = stone(0xd7cfb8, { weather: 0.8, rough: 0.9 });
  const BROWN = stone(0x7b5a44, { weather: 0.7, rough: 0.85 });
  const TRIM = stone(0xbfb8a4, { weather: 0.8 });
  const SHOP = lobbyGlass(0x2b3033, 0.85, 1.4);
  const officeW = grid(0xd5cdb6, 3.1, 3.6, 1, 0.46, 0);
  const lowW = grid(0xcfc7b0, 3.6, 3.6, 0.62, 0.45, 0);

  // split the footprint: tall office block (south), lower concourse / platform block (north), entrance porch
  const zs = f.ring.map((p) => p[1]);
  const zN = Math.min(...zs);
  // the step in the west side and the porch line come from the ring itself
  const xE = f.maxX, xW = f.minX;
  const inner = f.ring.filter((p) => p[0] > xW + 2 && p[0] < xE - 2);
  const xStep = Math.min(...inner.map((p) => p[0]));                    // west face of the south block
  const zStep = Math.min(...inner.map((p) => p[1]));                    // where the footprint narrows
  const porchPts = f.ring.filter((p) => p[1] > f.maxZ - 3);
  const zPorch = Math.max(...f.ring.filter((p) => p[1] < f.maxZ - 3).map((p) => p[1])); // south face of the office block
  const pxs = inner.filter((p) => p[1] > zStep + 5).map((p) => p[0]).concat(porchPts.map((p) => p[0]));
  const px0 = Math.min(...pxs.filter((x) => x > xStep + 1)), px1 = Math.max(...porchPts.map((p) => p[0]));
  const south = rectRing(xStep, zStep, xE, zPorch);
  const north = rectRing(xW, zN, xE, zStep);
  const HS = 33.2, HN = 21.8, G = 6.4;

  // ---- south office block: open concourse floor, banded offices above
  const conc: FacadeSpec = {
    floors: [{ h: G, o: { w: 4.6, sill: 0, spring: 4.7, arch: 'flat' }, depth: 1.2, fill: SHOP, band: 0.5, bandOut: 0.25, bandPaint: BROWN }],
    wall: CREAM, trim: TRIM, glass: SHOP, bay: 6.2, pier: 0.9, pierOut: 0.18, pierPaint: TRIM,
  };
  b.facadeRing(south, 0, conc, { skip: (i) => i === 0 });
  slab(b, south, G, HS - G, officeW, CREAM, ROOF, 1.2);
  bands(b, south, 9.95, 3.6, 7, 0.55, 0.22, TRIM);
  ledge(b, south, HS - 0.7, 0.9, 0.3, BROWN, false);
  // stair / lift core expressed on the west side and the roof
  b.box(xStep - 0.0, 0, zStep + 14, 3.2, HS + 4.5, 7, CREAM);
  b.box(xStep - 0.0, HS + 4.5, zStep + 14, 3.6, 0.25, 7.4, BROWN);
  roofClutter(b, xStep + 3, zStep + 3, xE - 2, zPorch - 3, HS, CREAM, 9);

  // ---- north block: lower, with ridge roof lights over the concourse
  b.facadeRing(north, 0, { ...conc, bay: 6.1 }, {});
  slab(b, north, G, HN - G, lowW, CREAM, ROOF, 1.0);
  bands(b, north, 9.95, 3.6, 4, 0.45, 0.2, TRIM);
  ledge(b, north, HN - 0.6, 0.8, 0.25, BROWN, false);
  const sky = glass(0x27353c, { lit: 0.6, mx: 1.2, my: 0, rough: 0.2 });
  const nd = zStep - zN;
  for (let i = 0; i < 3; i++) {
    const zz = zN + nd * (0.2 + i * 0.27);
    b.box(0.5 * (xW + xE), HN, zz, (xE - xW) * 0.62, 0.7, 5.4, TRIM);
    b.gable(0.5 * (xW + xE), HN + 0.7, zz, (xE - xW) * 0.62, 5.0, 1.5, sky, true, TRIM, 0);
  }
  tank(b, xW + 5, HN, zStep - 6, 1.6, 2);
  plant(b, xE - 7, HN, zStep - 8, 7, 5, 3, CREAM);

  // ---- entrance porch on Veer Nariman Road with the name board
  const pcx = (px0 + px1) / 2, pw = px1 - px0, pd = f.maxZ - zPorch - 0.8;
  b.box(pcx, 5.1, zPorch + pd / 2, pw + 1.2, 0.7, pd + 0.6, TRIM, true);
  b.box(pcx, 5.8, zPorch + pd / 2, pw + 1.6, 0.18, pd + 1.0, BROWN);
  for (const sx of [-1, 1]) for (const zz of [zPorch + pd - 0.5]) b.box(pcx + sx * (pw / 2 - 0.4), 0, zz, 0.7, 5.1, 0.7, CREAM);
  b.box(pcx, 0, zPorch + pd - 0.5, 0.7, 5.1, 0.7, CREAM);
  // fascia carrying the board
  b.box(pcx, 5.98, zPorch + pd + 0.1, pw + 1.2, 2.5, 0.5, stone(0x2a2a2a, { weather: 0.3 }));
  lm.sign(f, pcx, 7.25, zPorch + pd + 0.37, 0, pw + 0.4, 2.1, 'CHURCHGATE', { fg: '#14110a', bg: '#e6bf1e', font: 'bold sans-serif', glow: 0.75, border: '#14110a', spacing: 0.2 });
  // second board on the Maharshi Karve Road side, over the concourse openings
  b.box(xE + 0.2, 6.6, zStep + 13, 0.5, 2.2, 17, stone(0x2a2a2a, { weather: 0.3 }));
  lm.sign(f, xE + 0.47, 7.7, zStep + 13, Math.PI / 2, 16.4, 1.8, 'CHURCHGATE', { fg: '#14110a', bg: '#e6bf1e', font: 'bold sans-serif', glow: 0.75, border: '#14110a', spacing: 0.2 });
  // canopy over the footpath along the east side
  b.box(xE + 1.5, 4.9, (zStep + zPorch) / 2 + 12, 3.0, 0.25, zPorch - zStep - 26, TRIM, true);

  lm.emit('churchgate', b, f);
  lm.claim([bd.id]);
  for (const sx of [-1, 0, 1]) collideCircle(lm, f, pcx + sx * (pw / 2 - 0.4), zPorch + pd - 0.5, 0.5);
  collideRect(lm, f, xStep - 1.6, zStep + 10.5, xStep, zStep + 17.5); // the stair core stands proud of the footprint
  lm.entry({ key: 'churchgate', name: 'Churchgate Station', x: bd.c[0], z: bd.c[1], height: HS + 5, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
}

// ------------------------------------------------------------------------------------------------ Bombay Stock Exchange

function bse(lm: Lm): void {
  const bd = one(lm, 'bse');
  if (!bd) return;
  const f = frameOf(bd.pts, [0.37, 0.93]); // front = Dalal Street
  const b = lm.builder('bse');
  const CONC = stone(0xb3ab9a, { weather: 0.9, rough: 0.92 });
  const CONC_D = stone(0x8f8879, { weather: 0.9, rough: 0.95 });
  const RIB = stone(0xbdb5a3, { weather: 0.9, ribs: 0.9 });
  const SHOP = lobbyGlass(0x2a3540, 0.7, 1.5);
  const podW = grid(0xaaa292, 3.3, 3.45, 0.62, 0.5, 1);
  const towW = grid(0xb6ae9c, 2.5, 3.45, 0.66, 0.5, 1);

  // podium over the whole footprint
  const G = groundFloor(b, f.ring, 6.9, 5.6, CONC, CONC_D, SHOP);
  const HP = 17.25;
  slab(b, f.ring, G, HP - G, podW, CONC, ROOF, 1.1);
  ledge(b, f.ring, G - 0.25, 0.5, 0.3, CONC_D);

  // the tower stands on the big eastern part of the footprint, aligned with its back wall
  const ring = up(f.ring);
  let ta = 0, tl = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c = ring[(i + 1) % ring.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (l > tl && a[1] < 0 && c[1] < 0 && (a[0] + c[0]) / 2 > 0) { tl = l; ta = Math.atan2(c[1] - a[1], c[0] - a[0]); }
  }
  if (Math.abs(ta) > Math.PI / 2) ta += Math.PI;
  const HT = HP + 3.45 * 27, W = 15, zb = -11, zs = 5.5, bulge = 5.5;
  const tower: Vec2[] = [[-W, zb], [W, zb], [W, zs]];
  const NA = 12;
  for (let i = 1; i < NA; i++) { const t = i / NA, x = W - 2 * W * t; tower.push([x, zs + bulge * Math.sin(t * Math.PI)]); }
  tower.push([-W, zs]);
  b.push().move(25, 0, -1).turn(-ta);
  {
    // recessed transfer floor, then 27 office floors
    b.prism(insetRing(tower, 1.0), HP, 3.45, stone(0x3a3936, { weather: 0.4 }), null);
    b.prism(tower, HP + 3.45, HT - HP - 3.45, towW, null);
    ledge(b, tower, HP + 3.1, 0.5, 0.35, CONC_D);
    // vertical concrete ribs up the curved front and the flanks
    fins(b, tower, HP + 3.45, HT - HP - 3.45, 2.5, 0.42, 0.7, CONC, 1.5, (i) => i === 0);
    // solid ribbed crown
    const crown = insetRing(tower, -0.6);
    b.prism(crown, HT, 6.2, RIB, null);
    soffit(b, crown, HT, CONC_D);
    b.poly(crown, HT + 6.2 - 1.0, ROOF);
    parapet(b, crown, HT + 6.2 - 1.0, 1.0, CONC, 0.45);
    ledge(b, tower, HT - 0.4, 0.5, 0.9, CONC_D);
    plant(b, -3, HT + 5.2, -3, 12, 8, 4.2, CONC);
    tank(b, 9, HT + 5.2, -5, 1.8, 2.2);
    mast(b, -3, HT + 9.6, -3, 16);
    // blank service core on the back
    b.box(0, HP, zb - 1.2, 11, HT - HP + 3, 2.6, CONC);
  }
  b.pop();

  // big ticker screen over the Dalal Street entrance
  const fx = -6, fzs = ring.filter((p) => Math.abs(p[0] - fx) < 14).map((p) => p[1]);
  const fz = Math.max(...fzs);
  b.box(fx, 6.2, fz - 1.2, 25, 4.6, 3.2, stone(0x1b1c1e, { weather: 0.3, rough: 0.6 }));
  lm.sign(f, fx, 8.5, fz + 0.43, 0, 24, 3.6, '\u25B2 412.50   \u25BC 88.25   \u25B2 1,204.10   \u25B2 36.90', { fg: '#ffb020', bg: '#0a0a0c', font: 'bold monospace', glow: 1 });
  roofClutter(b, -48, 0, -8, 24, HP, CONC, 0);

  lm.emit('bse', b, f);
  lm.claim([bd.id]);
  lm.entry({ key: 'bse', name: 'Bombay Stock Exchange', x: bd.c[0], z: bd.c[1], height: HT + 6, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
}

// ------------------------------------------------------------------------------------------------ Trident (tall white slab)

function trident(lm: Lm): void {
  const bd = one(lm, 'trident');
  if (!bd) return;
  // local +X = the long sea-facing side (west-south-west)
  const f = frameOf(bd.pts, [0.62, -0.79]);
  const b = lm.builder('trident');
  const WHITE = stone(0xdedad0, { weather: 0.6, rough: 0.85 });
  const WHITE_D = stone(0xbab6ab, { weather: 0.8 });
  const LOBBY = lobbyGlass(0x2c373d, 0.9, 1.6);
  const podW = grid(0xd6d2c6, 3.4, 3.2, 0.7, 0.52, 0);
  const towW = grid(0xe0dcd2, 1.45, 3.2, 0.46, 0.6, 0);
  const BAR = grid(0x2a2c2e, 1.45, 4.2, 1, 1, 1);

  const G = groundFloor(b, f.ring, 6.4, 6.0, WHITE, WHITE_D, LOBBY);
  const HP = 12.8;
  slab(b, f.ring, G, HP - G, podW, WHITE, ROOF_LIGHT, 1.0);
  ledge(b, f.ring, G - 0.2, 0.45, 0.4, WHITE_D);
  // pool deck on the podium behind the slab
  b.box(-10, HP, 2, 11, 0.25, 15, stone(0x4d8ea0, { weather: 0.2, rough: 0.25 }));
  b.box(-10, HP, 2, 14, 0.12, 18, stone(0xc9c1ac, { weather: 0.6 }));

  // the slab: a shallow chevron along the sea front
  const x1 = f.maxX - 1.2, wd = 21, z0 = f.minZ + 6, z1 = Math.min(f.maxZ - 12, 38), zm = (z0 + z1) / 2, bend = 3.2;
  const slabRing: Vec2[] = [[x1 - wd - bend, z0], [x1 - bend, z0], [x1, zm], [x1 - bend, z1], [x1 - wd - bend, z1], [x1 - wd, zm]];
  const HT = 109.8;
  b.prism(insetRing(slabRing, 0.8), HP, 3.2, stone(0x34332f, { weather: 0.4 }), null);
  b.prism(slabRing, HP + 3.2, HT - HP - 3.2 - 4.2, towW, null);
  soffit(b, slabRing, HP + 3.2, WHITE_D);
  b.prism(slabRing, HT - 4.2, 4.2, BAR, null);                       // glazed sky-lobby / restaurant floor
  ledge(b, slabRing, HT - 4.5, 0.4, 0.3, WHITE);
  // solid end walls with a lift-lobby slot, as on the real slab
  for (const zz of [z0, z1]) b.box(x1 - wd / 2 - bend, HP + 3.2, zz, wd * 0.55, HT - HP - 7.4, 0.5, WHITE);
  // stepped white crown
  const c1 = insetRing(slabRing, 0.0);
  b.prism(c1, HT, 2.2, WHITE, null);
  b.poly(c1, HT + 1.2, ROOF_LIGHT);
  parapet(b, c1, HT + 1.2, 1.0, WHITE, 0.4);
  const cz0 = z0 + 10, cz1 = z1 - 10;
  b.box(x1 - wd / 2 - bend * 0.5, HT + 1.2, (cz0 + cz1) / 2, wd - 6, 5.2, cz1 - cz0, WHITE);
  b.box(x1 - wd / 2 - bend * 0.5, HT + 6.4, (cz0 + cz1) / 2, wd - 5, 0.3, cz1 - cz0 + 1, WHITE_D);
  b.box(x1 - wd / 2 - bend * 0.5, HT + 6.7, zm, wd - 11, 3.6, (cz1 - cz0) * 0.45, WHITE);
  tank(b, x1 - wd / 2, HT + 6.7, cz0 + 5, 1.7, 2.2);
  tank(b, x1 - wd / 2, HT + 6.7, cz1 - 5, 1.7, 2.2);
  mast(b, x1 - wd / 2 - bend * 0.5, HT + 10.3, zm, 12);
  roofClutter(b, f.minX + 4, f.minZ + 4, x1 - wd - 8, -14, HP, WHITE, 0);
  // porte-cochere on the sea-front road
  const porch = [zm - 1, zm + 13].every((zz) => free(lm, f.toWorld(f.maxX + 5.8, zz)));
  if (porch) {
    b.box(f.maxX + 3.2, 4.6, zm + 6, 7, 0.4, 16, WHITE, true);
    for (const zz of [zm - 1, zm + 13]) b.cyl(f.maxX + 5.8, 0, zz, 0.35, 0.35, 4.6, WHITE_D, 8, false);
  }

  lm.emit('trident', b, f);
  lm.claim([bd.id]);
  if (porch) for (const zz of [zm - 1, zm + 13]) collideCircle(lm, f, f.maxX + 5.8, zz, 0.45);
  lm.entry({ key: 'trident', name: 'Trident, Nariman Point', x: bd.c[0], z: bd.c[1], height: HT + 10, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
}

// ------------------------------------------------------------------------------------------------ The Oberoi (lower dark block)

function oberoi(lm: Lm): void {
  const bd = one(lm, 'oberoi');
  if (!bd) return;
  const f = frameOf(bd.pts, [-0.77, -0.63]); // front = the sea
  const b = lm.builder('oberoi');
  const BROWN = stone(0x6a5d50, { weather: 0.7, rough: 0.85 });
  const BROWN_D = stone(0x4a4037, { weather: 0.7 });
  const BEIGE = stone(0xb9ad98, { weather: 0.8 });
  const LOBBY = lobbyGlass(0x352e27, 0.9, 1.8);
  const podW = grid(0xb3a791, 3.6, 3.3, 0.7, 0.52, 2);
  const towW = grid(0x6f6153, 3.3, 3.3, 1, 0.52, 2);

  const G = groundFloor(b, f.ring, 6.6, 6.4, BEIGE, BROWN_D, LOBBY);
  const HP = 13.2;
  slab(b, f.ring, G, HP - G, podW, BEIGE, ROOF, 1.0);
  ledge(b, f.ring, G - 0.2, 0.45, 0.4, BROWN_D);

  // main block along the sea front
  const x0 = f.minX + 4, x1 = Math.min(f.maxX - 10, 36), z1 = f.maxZ - 6.5, z0 = z1 - 30;
  const block = rectRing(x0, z0, x1, z1);
  const HT = HP + 3.3 * 16;
  b.prism(insetRing(block, 0.9), HP, 3.3, stone(0x24221f, { weather: 0.3 }), null);
  slab(b, block, HP + 3.3, HT - HP - 3.3, towW, BROWN, ROOF_DARK, 1.3);
  soffit(b, block, HP + 3.3, BROWN_D);
  bands(b, block, HP + 3.3 + 2.65, 3.3, 15, 0.45, 0.2, BROWN_D);
  // solid beige corner piers and a cornice
  for (const sx of [x0, x1]) for (const sz of [z0, z1]) b.box(sx, HP, sz, 3.0, HT - HP + 1.3, 3.0, BEIGE);
  ledge(b, block, HT - 0.3, 0.5, 0.5, BEIGE, false);
  roofClutter(b, x0 + 4, z0 + 3, x1 - 4, z1 - 3, HT, BROWN, 8);
  // glazed atrium roof on the podium behind the block
  const sky = glass(0x2a3a40, { lit: 0.7, mx: 1.5, my: 0, rough: 0.18 });
  const ax = (x0 + x1) / 2 - 6, az = (f.minZ + z0) / 2;
  b.box(ax, HP, az, 34, 1.2, 15, BEIGE);
  b.gable(ax, HP + 1.2, az, 34, 14, 4.2, sky, true, sky, 0);
  roofClutter(b, x1 - 26, f.minZ + 3, x1 + 2, f.minZ + 12, HP, BEIGE, 0);
  // entrance canopy on the sea-front road
  const cxm = (x0 + x1) / 2 + 8;
  const porch = [-7, 7].every((sx) => free(lm, f.toWorld(cxm + sx, f.maxZ + 5.4)));
  if (porch) {
    b.box(cxm, 4.8, f.maxZ + 3.0, 18, 0.4, 6.5, BROWN_D, true);
    for (const sx of [-7, 7]) b.cyl(cxm + sx, 0, f.maxZ + 5.4, 0.35, 0.35, 4.8, BEIGE, 8, false);
  }

  lm.emit('oberoi', b, f);
  lm.claim([bd.id]);
  if (porch) for (const sx of [-7, 7]) collideCircle(lm, f, cxm + sx, f.maxZ + 5.4, 0.45);
  lm.entry({ key: 'oberoi', name: 'The Oberoi', x: bd.c[0], z: bd.c[1], height: HT + 4, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
}

// ------------------------------------------------------------------------------------------------ Express Towers

function express(lm: Lm): void {
  const bd = one(lm, 'express');
  if (!bd) return;
  const f = frameOf(bd.pts, [0.28, 0.96]); // front = Ramnath Goenka Marg (south)
  const b = lm.builder('express');
  const CONC = stone(0xb4ad9b, { weather: 0.9, rough: 0.92 });
  const CONC_D = stone(0x8c8676, { weather: 0.9 });
  const RIB = stone(0xb9b2a0, { weather: 0.9, ribs: 1.8 });
  const LOBBY = lobbyGlass(0x29333a, 0.8, 1.6);
  const podW = grid(0xaca593, 3.6, 4.2, 0.7, 0.5, 0);
  const towW = grid(0xb8b19f, 1.8, 4.0, 0.58, 0.62, 0);

  const G = groundFloor(b, f.ring, 4.2, 6.0, CONC, CONC_D, LOBBY);
  const HP = 8.4;
  slab(b, f.ring, G, HP - G, podW, CONC, ROOF, 1.0);

  // square tower set on the deep part of the podium (the straight long edge is local +z after the flip)
  const tw = 36, td = 33;
  const cx = (f.minX + f.maxX) / 2 + 1.0, zFront = f.maxZ - 3.5;
  const x0 = cx - tw / 2, x1 = cx + tw / 2, z1 = zFront, z0 = zFront - td;
  const tower = rectRing(x0, z0, x1, z1);
  const HT = 100;
  // double-height recessed base on piers
  b.prism(insetRing(tower, 2.2), HP, 7.6, grid(0x2c2d2e, 2.4, 8, 1, 1, 0), null);
  for (let i = 0; i <= 6; i++) for (const zz of [z0 + 0.6, z1 - 0.6]) b.box(x0 + 0.6 + (i * (tw - 1.2)) / 6, HP, zz, 1.2, 7.6, 1.2, CONC);
  for (let i = 1; i < 6; i++) for (const xx of [x0 + 0.6, x1 - 0.6]) b.box(xx, HP, z0 + 0.6 + (i * (td - 1.2)) / 6, 1.2, 7.6, 1.2, CONC);
  ledge(b, tower, 16, 0.7, 0.3, CONC_D);
  b.prism(tower, 16, HT - 16, towW, null);
  // solid corners and the ribbed crown
  for (const sx of [x0, x1]) for (const sz of [z0, z1]) b.box(sx, 16, sz, 2.6, HT - 16, 2.6, CONC);
  const crown = insetRing(tower, -0.5);
  b.prism(crown, HT, 5.6, RIB, null);
  soffit(b, crown, HT, CONC_D);
  b.poly(crown, HT + 4.6, ROOF);
  parapet(b, crown, HT + 4.6, 1.0, CONC, 0.5);
  ledge(b, tower, HT - 0.3, 0.5, 0.8, CONC_D);
  roofClutter(b, x0 + 4, z0 + 4, x1 - 4, z1 - 4, HT + 4.6, CONC, 14);
  roofClutter(b, f.minX + 6, f.minZ + 9, x0 - 2, f.minZ + 21, HP, CONC, 0);

  lm.emit('express', b, f);
  lm.claim([bd.id]);
  lm.entry({ key: 'express', name: 'Express Towers', x: bd.c[0], z: bd.c[1], height: HT + 6, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
}

// ------------------------------------------------------------------------------------------------ Vidhan Bhavan

function vidhan(lm: Lm): void {
  const bd = one(lm, 'vidhan');
  if (!bd) return;
  const f = frameOf(bd.pts, [0, -1]); // the rounded end (north) is local +z
  const b = lm.builder('vidhan');
  const C = stone(0xd6cfba, { weather: 0.7, rough: 0.9 });
  const CD = stone(0xb0a994, { weather: 0.8 });
  const CR = stone(0xd2cbb6, { weather: 0.7, ribs: 1.3 });
  const LOBBY = lobbyGlass(0x2a343a, 0.8, 1.2);
  const podW = grid(0xd0c9b4, 2.4, 4.6, 0.34, 0.66, 0);

  const G = groundFloor(b, f.ring, 4.6, 4.8, C, CD, LOBBY, 0.5);
  const HP = 9.2;
  slab(b, f.ring, G, HP - G, podW, C, ROOF_LIGHT, 1.0);
  ledge(b, f.ring, G - 0.2, 0.4, 0.35, CD);

  // centre of the rounded end of the footprint
  const arc = f.ring.filter((p) => p[1] > f.maxZ - 12);
  const acx = arc.reduce((s, p) => s + p[0], 0) / Math.max(1, arc.length);
  const tz = f.maxZ - f.w / 2 + 3.5, tx = acx;

  // ---- the drum tower: flared foot, finned shaft, flared crown
  const R = 15, N = 36, cw = (2 * Math.PI * R) / N, y0 = HP, yS = 14, HS = yS + 13 * 3.5;
  b.lathe(tx, y0, tz, [[R + 2.6, 0], [R + 2.4, 0.6], [R + 1.0, 2.6], [R, yS - y0]], C, N);
  b.cyl(tx, yS, tz, R, R, HS - yS, grid(0xd8d1bc, cw, 3.5, 0.6, 0.6, 1), N, false, Math.PI / N);
  for (let i = 0; i < N; i++) {
    const a = Math.PI / N + (i / N) * Math.PI * 2;
    b.at(tx + Math.sin(a) * (R + 0.3), yS, tz + Math.cos(a) * (R + 0.3), a, () => b.box(0, 0, 0, 0.42, HS - yS, 0.95, C));
  }
  b.lathe(tx, HS, tz, [[R - 0.3, 0], [R + 0.7, 0], [R + 1.0, 1.6], [R + 2.1, 4.6], [R + 3.0, 7.2], [R + 3.0, 9.6], [R + 2.4, 9.6]], CR, N);
  b.cyl(tx, HS + 8.6, tz, R + 2.4, R + 2.4, 0.1, ROOF_LIGHT, N, true);
  b.cyl(tx, HS + 8.7, tz, 7.5, 7.5, 3.6, C, 20, true);
  b.cyl(tx, HS + 12.3, tz, 7.9, 7.9, 0.25, CD, 20, true);
  tank(b, tx + 10.5, HS + 8.7, tz, 1.5, 1.8);
  mast(b, tx, HS + 12.55, tz, 11);
  // flagpole with the tricolour on the crown rim
  flag(b, tx, HS + 9.6, tz + R + 2.7, 7.5);

  // ---- the lower assembly hall drum on the square end
  const hz = f.minZ + 16, HR = 13;
  b.cyl(tx, HP, hz, HR, HR, 9, grid(0xd6cfba, (2 * Math.PI * HR) / 28, 9, 0.4, 0.74, 1), 28, false, Math.PI / 28);
  b.lathe(tx, HP + 9, hz, [[HR - 0.2, 0], [HR + 0.3, 0], [HR + 1.8, 1.0], [HR + 2.4, 2.4], [HR + 2.4, 3.0], [HR + 1.4, 3.0]], CR, 28);
  b.dome(tx, HP + 12, hz, HR + 1.4, stone(0xbdb6a2, { weather: 1 }), { shape: 'low', h: 3.4, seg: 28, rows: 6 });
  for (let i = 0; i < 28; i++) {
    const a = Math.PI / 28 + (i / 28) * Math.PI * 2;
    b.at(tx + Math.sin(a) * (HR + 0.25), HP, hz + Math.cos(a) * (HR + 0.25), a, () => b.box(0, 0, 0, 0.36, 9, 0.8, C));
  }
  plant(b, f.minX + 8, HP, f.minZ + 6, 9, 6, 3, C);
  plant(b, f.maxX - 8, HP, f.minZ + 6, 9, 6, 3, C);

  lm.emit('vidhan', b, f);
  lm.claim([bd.id]);
  lm.entry({ key: 'vidhan', name: 'Vidhan Bhavan', x: bd.c[0], z: bd.c[1], height: HS + 13, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
}

/** Flagpole with a small tricolour (saffron / white / green) flying towards local +x. */
function flag(b: Builder, x: number, y: number, z: number, h: number): void {
  b.cyl(x, y, z, 0.09, 0.05, h, metal(0xb8b8b4, 0.4, 0.7), 6, false);
  const cols = [0xe07a1f, 0xe8e6dc, 0x2e7d32];
  for (let i = 0; i < 3; i++) {
    const p = stone(cols[i], { weather: 0.1, rough: 0.8 });
    const yy = y + h - 0.15 - (i + 1) * 0.55;
    b.box(x + 1.3, yy, z, 2.5, 0.55, 0.04, p, true);
  }
}

// ------------------------------------------------------------------------------------------------ Mantralaya

function mantralaya(lm: Lm): void {
  const bd = one(lm, 'mantralaya');
  if (!bd) return;
  const f = frameOf(bd.pts, [-0.49, 0.87]); // front = the lawn on Madame Cama Road
  const b = lm.builder('mantralaya');
  const CREAM = stone(0xdad3bd, { weather: 0.75, rough: 0.9 });
  const TRIM = stone(0xb9b29d, { weather: 0.85 });
  const SPAN = stone(0x8f7f6a, { weather: 0.8 });
  const LOBBY = lobbyGlass(0x2a3338, 0.6, 1.3);
  const mainW = grid(0xd8d1bb, 3.3, 3.75, 0.72, 0.48, 0);
  const tailW = grid(0xcfc8b2, 3.3, 3.6, 0.6, 0.45, 0);

  // split the footprint into the main block and the lower north-west tail at the main block's west wall
  const ring = up(f.ring);
  const front = ring.filter((p) => p[1] > f.maxZ - 1.5);
  const fx0 = Math.min(...front.map((p) => p[0])), fx1 = Math.max(...front.map((p) => p[0]));
  const xs = fx0 + 1.5;
  const isTail = (p: Vec2) => p[0] < xs - 6;
  // walk the ring: consecutive tail vertices form the tail, the rest the main block; close each with the cut at x = xs
  const n = ring.length;
  let start = 0;
  for (let i = 0; i < n; i++) if (!isTail(ring[i]) && isTail(ring[(i + 1) % n])) { start = (i + 1) % n; break; }
  const tail: Vec2[] = [], main: Vec2[] = [];
  let i = start;
  while (isTail(ring[i])) { tail.push(ring[i]); i = (i + 1) % n; }
  while (i !== start) { main.push(ring[i]); i = (i + 1) % n; }
  const H = 27.6, HTAIL = 18.6, G = 4.6;
  let zCut0 = f.minZ, zCut1 = f.minZ;
  if (tail.length >= 3) {
    // where the tail's first and last sides cross x = xs
    const last = ring[(start + n - 1) % n], first = tail[0], endT = tail[tail.length - 1], next = main[0];
    const cross = (a: Vec2, c: Vec2) => a[1] + ((xs - a[0]) / (c[0] - a[0] || 1e-6)) * (c[1] - a[1]);
    zCut0 = cross(last, first); zCut1 = cross(endT, next);
    tail.unshift([xs, zCut0]); tail.push([xs, zCut1]);
    main.unshift([xs, zCut1]);
  }

  // ---- main block with two light wells
  groundFloor(b, main, G, 6.6, CREAM, TRIM, LOBBY, 0.5);
  b.prism(main, G, H - G, mainW, null);
  const wells: [number, number, number, number][] = [];
  const mx0 = fx0 + 18, mx1 = fx0 + 78, zf = f.maxZ - 24, zb = f.minZ + 22;
  if (fx1 - fx0 > 95 && f.d > 100) wells.push([mx0, zb + 5, fx0 + 44, zf], [fx0 + 58, zb + 17, mx1, zf]);
  b.poly(main, H, ROOF, wells.map((w) => rectRing(w[0], w[1], w[2], w[3])));
  for (const w of wells) courtyard(b, w[0], w[1], w[2], w[3], 0.1, H, mainW, stone(0x77756c, { weather: 0.9 }));
  parapet(b, main, H, 1.1, CREAM, 0.35);
  bands(b, main, G - 0.3, 100, 1, 0.3, 0.45, TRIM);
  ledge(b, main, H - 0.5, 0.5, 0.35, TRIM, false);
  // vertical fins across the main front, brown spandrel strip under the cornice
  const nf = Math.round((fx1 - fx0) / 6.6);
  for (let k = 0; k <= nf; k++) b.box(fx0 + ((fx1 - fx0) * k) / nf, G, f.maxZ + 0.3, 0.55, H - G, 0.8, CREAM);
  b.box((fx0 + fx1) / 2, H - 1.6, f.maxZ + 0.12, fx1 - fx0, 1.1, 0.3, SPAN);
  // central entrance: taller frontispiece, porch on columns, flag
  const ecx = (fx0 + fx1) / 2;
  b.box(ecx, 0, f.maxZ + 0.6, 22, H + 3.2, 1.6, CREAM);
  b.box(ecx, H + 3.2, f.maxZ + 0.6, 23, 0.4, 2.2, TRIM);
  b.wall([ecx + 9.5, f.maxZ + 1.4], [ecx - 9.5, f.maxZ + 1.4], G + 1.2, (len) => {
    for (let k = 0; k < 5; k++) b.pane(0.8 + k * ((len - 1.6) / 5) + 0.35, 0, (len - 1.6) / 5 - 0.7, H - G - 1.0, 0.03, glass(0x1a2329, { lit: 0.5, mx: 0, my: 3.75 }));
  });
  const porch = [-8.5, 8.5].every((sx) => free(lm, f.toWorld(ecx + sx, f.maxZ + 8.4)));
  if (porch) {
    b.box(ecx, 4.6, f.maxZ + 5.2, 20, 0.5, 8, TRIM, true);
    for (const sx of [-8.5, -3, 3, 8.5]) b.box(ecx + sx, 0, f.maxZ + 8.4, 0.8, 4.6, 0.8, CREAM);
  }
  flag(b, ecx, H + 3.6, f.maxZ + 0.6, 9);
  roofClutter(b, fx0 + 4, f.maxZ - 20, mx0 + 6, f.maxZ - 4, H, CREAM, 0);
  roofClutter(b, fx1 - 20, f.maxZ - 40, fx1 - 3, f.maxZ - 6, H, CREAM, 10);
  plant(b, (mx0 + mx1) / 2, H, zb - 8, 14, 7, 3.4, CREAM);

  // ---- tail block
  if (tail.length >= 5) {
    groundFloor(b, tail, G, 6.0, CREAM, TRIM, LOBBY, 0.5);
    slab(b, tail, G, HTAIL - G, tailW, CREAM, ROOF, 1.0);
    ledge(b, tail, HTAIL - 0.4, 0.45, 0.3, TRIM, false);
    const tcx = tail.reduce((s, p) => s + p[0], 0) / tail.length, tcz = tail.reduce((s, p) => s + p[1], 0) / tail.length;
    tank(b, tcx, HTAIL, tcz, 1.6, 2);
  }

  lm.emit('mantralaya', b, f);
  lm.claim([bd.id]);
  if (porch) for (const sx of [-8.5, -3, 3, 8.5]) collideCircle(lm, f, ecx + sx, f.maxZ + 8.4, 0.55);
  collideRect(lm, f, ecx - 11, f.maxZ - 0.2, ecx + 11, f.maxZ + 1.4); // frontispiece
  lm.entry({ key: 'mantralaya', name: 'Mantralaya', x: bd.c[0], z: bd.c[1], height: H + 4, radius: radiusOf(bd.pts, bd.c[0], bd.c[1]) });
}

// ------------------------------------------------------------------------------------------------

/** Tier 2, modern: churchgate, bse, oberoi, trident, express, vidhan, mantralaya. */
export function buildTier2a(lm: Lm): void {
  const steps: [string, (l: Lm) => void][] = [
    ['churchgate', churchgate], ['bse', bse], ['trident', trident], ['oberoi', oberoi], ['express', express], ['vidhan', vidhan], ['mantralaya', mantralaya],
  ];
  for (const [name, fn] of steps) {
    try { fn(lm); } catch (err) { console.error(`[landmarks] ${name} failed`, err); }
  }
}
