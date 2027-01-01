// Turns one footprint into walls (split into bays), parapet and roof. Detail geometry lives in details.ts.
import * as THREE from 'three';
import type { City } from '../../core/city';
import type { Building, Vec2 } from '../../core/types';
import { hash01 } from '../../core/rng';
import type { FacadeBuf, TrimBuf, SignBuf } from './buffers';
import { T, TG } from './tiles';
import { linear, scale, styleFor, type Style } from './styles';
import type { SignAtlas } from './signs';
import { addDetails } from './details';
import { pointInPoly } from '../../core/geom';
import { MAT } from './buffers';
import { infillHints } from './infill';

const ROOF_FELT = [0x5f5d5a, 0x6b6762, 0x56585a, 0x777068, 0x8f9193];
const ROOF_MOSAIC = [0xb9b6ac, 0xc4bfb0, 0xaeb0ac, 0xbdb3a2];
const ROOF_COBA = [0x8f6a58, 0x9a7460, 0x84655a, 0x93705c];

/** column kinds */
export const K = { plain: 0, win: 1, balc: 2, stair: 3, shop: 4, door: 5, core: 6, arcade: 7 } as const;
export interface Col { g: number; m: number; n: number; k: number; gk: number }
/** wall classes */
export const CLS = { street: 0, open: 1, party: 2 } as const;
export interface Wall {
  i: number;
  ax: number; az: number; bx: number; bz: number;
  len: number; dx: number; dz: number; nx: number; nz: number;
  /** metres along the perimeter at the start */
  u0: number;
  cls: number;
  /** distance to the kerb for street walls */
  road: number;
  /** height of the building this wall leans against (party walls) */
  nbH: number;
  cols: Col[];
  /** bay width */
  bw: number;
  /** convex corner at the start / end vertex */
  cvxA: boolean; cvxB: boolean;
}
export interface BInfo { b: Building; st: Style; ring: Vec2[]; walls: Wall[]; main: number; rnd: (k: number) => number }
export interface Bufs { F: FacadeBuf; D: TrimBuf; S: SignBuf }

function cleanRing(pts: Vec2[]): Vec2[] {
  let r = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.2; });
  for (let pass = 0; pass < 2 && r.length > 3; pass++) {
    const out: Vec2[] = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[(i + r.length - 1) % r.length], p = r[i], b = r[(i + 1) % r.length];
      const d1x = p[0] - a[0], d1z = p[1] - a[1], d2x = b[0] - p[0], d2z = b[1] - p[1];
      const ang = Math.atan2(Math.abs(d1x * d2z - d1z * d2x), d1x * d2x + d1z * d2z);
      if (ang > 0.05) out.push(p);
    }
    if (out.length >= 3) r = out;
  }
  return r;
}

/** gable roof description: height at any point */
interface Gable { ax: number; az: number; c0: number; hs: number; eaves: number; rise: number }
const gableY = (g: Gable, x: number, z: number) => g.eaves + g.rise * Math.max(0, 1 - Math.abs(-x * g.az + z * g.ax - g.c0) / g.hs);

function makeGable(ring: Vec2[], eaves: number): Gable {
  let best = 0, ax = 1, az = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best) { best = l; ax = (b[0] - a[0]) / l; az = (b[1] - a[1]) / l; }
  }
  let lo = Infinity, hi = -Infinity;
  for (const p of ring) { const c = -p[0] * az + p[1] * ax; lo = Math.min(lo, c); hi = Math.max(hi, c); }
  const hs = Math.max(1, (hi - lo) / 2);
  return { ax, az, c0: (lo + hi) / 2, hs, eaves, rise: Math.min(5, hs * 0.38) };
}

/** inserts a vertex wherever the ring crosses the ridge line, so gable walls get their peak */
function splitAtRidge(ring: Vec2[], g: Gable): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    out.push(a);
    const ca = -a[0] * g.az + a[1] * g.ax - g.c0, cb = -b[0] * g.az + b[1] * g.ax - g.c0;
    if (ca * cb < -0.01) { const t = ca / (ca - cb); if (t > 0.05 && t < 0.95) out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

function clipHalf(ring: Vec2[], g: Gable, sign: number): Vec2[] {
  const out: Vec2[] = [];
  const f = (p: Vec2) => (-p[0] * g.az + p[1] * g.ax - g.c0) * sign;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa > 0 && fb < 0) || (fa < 0 && fb > 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

const v2 = new THREE.Vector2();
function triangulate(ring: Vec2[]): number[][] {
  if (ring.length < 3) return [];
  return THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), []);
}
void v2;

function classify(city: City, b: Building, w: Wall): void {
  let inside = 0, nb: Building | null = null;
  for (const t of [0.25, 0.5, 0.75]) {
    const px = w.ax + (w.bx - w.ax) * t + w.nx * 0.7, pz = w.az + (w.bz - w.az) * t + w.nz * 0.7;
    const o = city.buildingAt(px, pz);
    if (o && o.id !== b.id) { inside++; nb = o; w.nbH = Math.max(w.nbH, o.kind === 'roof' ? 0 : o.height); }
  }
  if (inside >= 2 && nb) { w.cls = CLS.party; return; }
  w.cls = CLS.open;
  const mx = (w.ax + w.bx) / 2, mz = (w.az + w.bz) / 2;
  const hit = city.nearestEdge(mx + w.nx * 2, mz + w.nz * 2, 36);
  if (!hit || hit.edge.kind === 'service') return;
  const vx = hit.x - mx, vz = hit.z - mz;
  const d = vx * w.nx + vz * w.nz;
  const kerb = d - hit.edge.width / 2;
  if (d < 0.5 || d < 0.55 * Math.hypot(vx, vz) || kerb > 20) return;
  for (let t = 2.5; t < kerb; t += 3.5) { const o = city.buildingAt(mx + w.nx * t, mz + w.nz * t); if (o && o.id !== b.id) return; }
  w.cls = CLS.street; w.road = Math.max(0, kerb);
}

// ------------------------------------------------------------------------------------------------ column layouts

const col = (g: number, m: number, n: number, k: number, gk: number = K.plain): Col => ({ g, m, n, k, gk });
const SHOPS = () => [TG.gndShopOpen0, TG.gndShopOpen1, TG.gndShopOpen2, TG.gndShut0, TG.gndShut1, TG.gndShut2];
const SHOP_ZONE: Record<string, number> = { bazaar: 0.95, fort: 0.8, colaba: 0.7, civic: 0.3, seafront: 0.12, nariman: 0.15, cuffe: 0.2, docks: 0.1 };

function shopTile(r: number, night = false): number {
  const s = SHOPS();
  void night;
  return r < 0.62 ? s[Math.floor((r / 0.62) * 3)] : s[3 + Math.floor(((r - 0.62) / 0.38) * 3)];
}

function layout(info: BInfo, w: Wall, n: number, isMain: boolean): Col[] {
  const { st, b } = info;
  const r = (k: number) => hash01(b.id * 31 + w.i * 7 + 3, k);
  const street = w.cls === CLS.street;
  const v = st.variant;
  const shops = street && hash01(b.id, 77) < (SHOP_ZONE[b.zone] ?? 0.3);
  const cols: Col[] = [];
  const mid = Math.floor(n / 2);
  switch (st.fam) {
    case 'deco': {
      const gw = [TG.decoGndWin, TG.decoGndWinB, TG.decoGndWinC];
      for (let i = 0; i < n; i++) cols.push(col(gw[Math.floor(r(i + 60) * (v % 2 ? 3 : 1.6))], T.decoWinA, 4, K.win));
      const balcEvery = v % 3 === 0 ? 3 : 0;
      if (w.len >= 9 && n >= 3) {
        cols[0] = col(TG.decoGndWin, T.decoBalc, 1, K.balc); cols[n - 1] = col(TG.decoGndWin, T.decoBalc, 1, K.balc);
        if (n >= 7) { cols[1] = col(TG.decoGndWin, T.decoBalc, 1, K.balc); cols[n - 2] = col(TG.decoGndWin, T.decoBalc, 1, K.balc); }
        if (balcEvery) for (let i = balcEvery; i < n - 1; i += balcEvery) cols[i] = col(TG.decoGndWin, T.decoBalc, 1, K.balc);
      }
      if (isMain && n >= 3) {
        cols[mid] = col(TG.decoGndDoor, T.decoStair, 1, K.stair, K.door);
        if (n >= 7 && v % 2 === 0) { cols[mid - 1] = col(TG.decoGndWin, T.decoPort, 1, K.plain); cols[mid + 1] = col(TG.decoGndWin, T.decoPort, 1, K.plain); }
      } else if (n >= 5 && n % 2 === 1 && v % 4 === 1) cols[mid] = col(TG.decoGndWin, T.decoPort, 1, K.plain);
      for (let i = 0; i < n; i++) {
        if (cols[i].gk === K.door) continue;
        if (shops && r(i) < 0.8) { cols[i].g = shopTile(r(i + 40)); cols[i].gk = K.shop; }
        else if (!street && r(i) < 0.2) cols[i].g = TG.decoGndGarage;
      }
      break;
    }
    case 'vic': {
      const wt = v % 4;
      const wm = wt === 3 ? T.vicPointed : wt === 2 ? T.vicRect : T.vicArchA, wn = wt <= 1 ? 3 : 1;
      const arcade = v % 3 !== 0;
      for (let i = 0; i < n; i++) {
        let g = TG.vicGndWin, gk: number = K.plain;
        if (street) {
          if (shops || arcade) { if (arcade) { g = r(i) < 0.6 ? TG.vicGndArcade : TG.vicGndArcadeB; gk = K.arcade; } else { g = TG.vicGndShop + Math.floor(r(i + 45) * 3); gk = K.shop; } }
        }
        cols.push(col(g, wm, wn, K.win, gk));
      }
      if (n >= 6 && v % 2 === 0) { cols[0].m = cols[n - 1].m = T.vicPlain; cols[0].n = cols[n - 1].n = 1; cols[0].k = cols[n - 1].k = K.plain; }
      if (w.cls !== CLS.party && n >= 3) {
        const every = 3 + (v % 3);
        for (let i = mid % every; i < n; i += every) if (cols[i].k === K.win && (v % 5 < 3 || i === mid)) { cols[i].m = T.vicBalc; cols[i].n = 1; cols[i].k = K.balc; }
      }
      if (isMain && n >= 3) { cols[mid].g = TG.vicGndDoor; cols[mid].gk = K.door; }
      break;
    }
    case 'baz': {
      const type = v % 5; // 0,1 gallery   2 enclosed verandah   3,4 plain
      let doorAt = n >= 3 && street ? Math.floor(r(90) * n) : -1;
      for (let i = 0; i < n; i++) {
        let c: Col;
        if (street && type === 2) c = col(0, T.bazEnclosed, 1, K.win);
        else if (type <= 1 && w.cls !== CLS.party) c = i % 2 === 0 ? col(0, T.bazDoor, 1, K.door) : col(0, T.bazShutter, 2, K.win);
        else c = r(i) < 0.8 ? col(0, T.bazShutter, 2, K.win) : col(0, T.bazAC, 2, K.win);
        if (street && (shops || b.zone === 'bazaar')) { if (i === doorAt) { c.g = TG.gndDoor; c.gk = K.door; } else { c.g = shopTile(r(i + 40)); c.gk = K.shop; } }
        else { const q = r(i + 20); c.g = q < 0.16 ? TG.gndDoor : q < 0.48 ? TG.gndWall : q < 0.8 ? TG.gndWallB : TG.plain; doorAt = -1; }
        cols.push(c);
      }
      break;
    }
    case 'res': {
      const every = 2 + (v % 2);
      for (let i = 0; i < n; i++) {
        const c = (i + (v % every)) % every === 0 && n >= 2 ? col(TG.resGnd, T.resBalc, 3, K.balc) : col(TG.resGnd, T.resWin, 2, K.win);
        if (shops && r(i) < 0.85) { c.g = shopTile(r(i + 40)); c.gk = K.shop; }
        cols.push(c);
      }
      if (isMain && n >= 3) { cols[mid].g = TG.decoGndDoor; cols[mid].gk = K.door; }
      break;
    }
    case 'office': {
      const type = v % 3;
      const m = type === 0 ? T.offRibbon : type === 1 ? T.offGrid : T.offFin, mn = type === 1 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const c = col(v % 2 ? TG.gndCompound : TG.gndPilotis, m, mn, K.win);
        if (street) { c.g = shops && r(i) < 0.7 ? shopTile(r(i + 40)) : TG.gndLobby; c.gk = c.g === TG.gndLobby ? K.plain : K.shop; }
        cols.push(c);
      }
      if (!isMain && n >= 6) { cols[n - 1].m = T.towerCore; cols[n - 1].n = 1; cols[n - 1].k = K.core; }
      break;
    }
    case 'glass': {
      for (let i = 0; i < n; i++) cols.push(col(street ? TG.gndLobby : TG.gndCompound, T.offCurtainA, 2, K.win));
      break;
    }
    case 'tower': {
      for (let i = 0; i < n; i++) {
        const c = (i + v) % 3 === 1 && n >= 2 ? col(TG.gndPilotis, T.towerBalc, 1, K.balc) : col(TG.gndPilotis, T.towerWin, 2, K.win);
        if (v % 4 === 0) c.g = TG.gndCompound;
        cols.push(c);
      }
      if (!isMain && n >= 5) { cols[mid].m = T.towerCore; cols[mid].n = 1; cols[mid].k = K.core; }
      if (isMain && n >= 3) { cols[mid].g = TG.gndLobby; if (n >= 5) cols[mid + 1].g = TG.gndLobby; }
      break;
    }
    case 'shed': {
      const stone = v % 3 === 0;
      for (let i = 0; i < n; i++) cols.push(col(stone ? TG.shedStone : r(i) < 0.3 ? TG.shedCorrWin : TG.shedCorr, stone ? T.shedStone : T.shedCorr, 1, K.plain));
      if ((isMain || (street && r(50) < 0.5)) && n >= 1) { cols[mid].g = TG.shedDoor; cols[mid].gk = K.door; }
      break;
    }
    case 'hut': {
      for (let i = 0; i < n; i++) {
        const q = r(i);
        cols.push(col(q < 0.4 ? TG.hutWall : q < 0.7 ? TG.hutDoor : TG.hutTin, q < 0.6 ? T.hutWall : T.hutTin, 1, K.plain));
      }
      break;
    }
    case 'row': {
      // lock-up shops under one tin roof: every street bay is a shop, the other walls are bare
      for (let i = 0; i < n; i++) {
        if (street) cols.push(col(shopTile(r(i + 40) * 0.82), T.plain, 1, K.plain, K.shop)); // more open than shut
        else cols.push(col(r(i) < 0.5 ? TG.plain : TG.hutTin, T.plain, 1, K.plain));
      }
      break;
    }
    case 'yard': {
      for (let i = 0; i < n; i++) cols.push(col(TG.plain, T.plain, 1, K.plain));
      if (isMain && n >= 2) cols[Math.min(n - 1, Math.floor(r(90) * n))].gk = K.door;
      break;
    }
    default:
      for (let i = 0; i < n; i++) cols.push(col(TG.conFrame, T.conFrame, 1, K.plain));
  }
  return cols;
}

/** window tile (first layer, variants) used on exposed side walls, or null when the family keeps them blank */
function sideWindow(st: Style): [number, number] | null {
  switch (st.fam) {
    case 'deco': return [T.decoWinA, 4];
    case 'vic': return [T.vicRect, 1];
    case 'baz': return [T.bazShutter, 2];
    case 'res': return [T.resWin, 2];
    case 'tower': return [T.towerWin, 2];
    case 'office': return [st.variant % 3 === 0 ? T.offRibbon : st.variant % 3 === 1 ? T.offGrid : T.offFin, 1];
    case 'glass': return [T.offCurtainA, 2];
    default: return null;
  }
}

function blankName(st: Style): string {
  return st.fam === 'shed' ? 'shedCorr' : st.fam === 'hut' ? 'hutTin' : st.fam === 'con' ? 'conFrame' : st.fam === 'vic' ? 'vicBlank' : 'plain';
}

// ------------------------------------------------------------------------------------------------ main entry

export function addBuilding(b: Building, city: City, bufs: Bufs, atlas: SignAtlas): void {
  const st = styleFor(b);
  let ring = cleanRing(b.pts);
  if (ring.length < 3) return;
  const { F } = bufs;
  const rnd = (k: number) => hash01(b.id * 97 + 5, k);

  let gable: Gable | null = null;
  if (st.roof === 'gable') { gable = makeGable(ring, st.topY); ring = splitAtRidge(ring, gable); }

  // building-wide shader state (for walls, mode holds minus the layer used above the top storey)
  const blank = T[blankName(st)], blankG = TG[blankName(st)];
  const [tr, tg, tb] = linear(st.tint);
  const setWall = () => { F.tr = tr; F.tg = tg; F.tb = tb; F.gH = st.gH; F.fH = st.fH; F.topY = gable ? 999 : st.topY; F.bs = st.seed; F.lit = st.lit; F.weather = st.weather; F.mode = -blank; };
  setWall();

  if (st.fam === 'canopy') { canopy(b, st, ring, bufs); return; }

  // walls
  const walls: Wall[] = [];
  let u = st.seed * 500;
  const N = ring.length;
  for (let i = 0; i < N; i++) {
    const a = ring[i], c = ring[(i + 1) % N];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const dx = (c[0] - a[0]) / len, dz = (c[1] - a[1]) / len;
    walls.push({ i, ax: a[0], az: a[1], bx: c[0], bz: c[1], len, dx, dz, nx: dz, nz: -dx, u0: u, cls: CLS.open, road: 99, nbH: 0, cols: [], bw: len, cvxA: false, cvxB: false });
    u += len;
  }
  const hint = N === 4 ? infillHints.get(b.id) : undefined;
  for (let i = 0; i < N; i++) {
    const w = walls[i], nx = walls[(i + 1) % N];
    const cross = w.dx * nx.dz - w.dz * nx.dx; // > 0: turning with the ring = convex corner
    w.cvxB = cross > 0.3; nx.cvxA = cross > 0.3;
    if (hint) {
      // bazaar infill: the planner put wall 0 on the street and knows which sides stand against another plot
      // (only the front is split into bays: the other walls are single blind quads, which keeps these plots cheap)
      if (i === 0) { w.cls = CLS.street; w.road = hint.road; }
      else { w.cls = CLS.party; w.nbH = 99; }
    } else classify(city, b, w);
  }
  let main = -1, best = 0;
  for (const w of walls) { const score = w.cls === CLS.street ? w.len * (1.5 - Math.min(1, w.road / 40)) : 0; if (score > best) { best = score; main = w.i; } }
  if (main < 0) for (const w of walls) if (w.cls === CLS.open && w.len > best) { best = w.len; main = w.i; }
  const info: BInfo = { b, st, ring, walls, main, rnd };

  for (const w of walls) {
    const flatTop = st.roof === 'hip' && ring.length === 4 ? st.topY + 0.3 : st.H;
    const hA = gable ? gableY(gable, w.ax, w.az) : flatTop, hB = gable ? gableY(gable, w.bx, w.bz) : flatTop;
    const minLen = st.fam === 'hut' ? 1.6 : 2.3;
    // a party wall that rises well above its neighbour shows side windows up there
    const sideWin = w.cls === CLS.party && st.floors > 1 && w.len >= 4 && st.topY - w.nbH > st.fH * 1.6 ? sideWindow(st) : null;
    if (sideWin) {
      const n = Math.max(1, Math.round(w.len / st.bay));
      const bw = w.len / n;
      const gH2 = Math.min(st.topY - st.fH, st.gH + Math.ceil(Math.max(0, w.nbH - st.gH) / st.fH) * st.fH);
      F.gH = gH2; F.lg = blankG;
      for (let i = 0; i < n; i++) {
        const win = (i + b.id) % 2 === 0;
        const t0 = i * bw, t1 = t0 + bw;
        const x0 = w.ax + w.dx * t0, z0 = w.az + w.dz * t0, x1 = w.ax + w.dx * t1, z1 = w.az + w.dz * t1;
        F.lm = win ? sideWin[0] : blank; F.ln = win ? sideWin[1] : 1; F.cs = hash01(b.id * 131 + w.i * 17 + 1, i);
        const v0 = F.vert(x0, 0, z0, w.nx, 0, w.nz, 1, 0, w.u0 + t0), v1 = F.vert(x1, 0, z1, w.nx, 0, w.nz, 0, 0, w.u0 + t1);
        const v2b = F.vert(x1, hB, z1, w.nx, 0, w.nz, 0, hB, w.u0 + t1), v3 = F.vert(x0, hA, z0, w.nx, 0, w.nz, 1, hA, w.u0 + t0);
        F.quad(v0, v1, v2b, v3);
      }
      F.gH = st.gH;
      continue;
    }
    if (w.cls === CLS.party || w.len < minLen) {
      // blank wall: one quad, plaster repeating every 3.2 m
      w.cols = []; w.bw = w.len;
      F.lg = blankG; F.lm = blank; F.ln = 1; F.cs = hash01(b.id, w.i);
      const s = w.len / 3.2;
      const v0 = F.vert(w.ax, 0, w.az, w.nx, 0, w.nz, s, 0, w.u0), v1 = F.vert(w.bx, 0, w.bz, w.nx, 0, w.nz, 0, 0, w.u0 + w.len);
      const v2b = F.vert(w.bx, hB, w.bz, w.nx, 0, w.nz, 0, hB, w.u0 + w.len), v3 = F.vert(w.ax, hA, w.az, w.nx, 0, w.nz, s, hA, w.u0);
      F.quad(v0, v1, v2b, v3);
      continue;
    }
    const n = Math.max(1, Math.round(w.len / st.bay));
    w.bw = w.len / n;
    w.cols = layout(info, w, n, w.i === main);
    for (let i = 0; i < n; i++) {
      const c = w.cols[i];
      const t0 = i * w.bw, t1 = t0 + w.bw;
      const x0 = w.ax + w.dx * t0, z0 = w.az + w.dz * t0, x1 = w.ax + w.dx * t1, z1 = w.az + w.dz * t1;
      const h0 = hA + ((hB - hA) * i) / n, h1 = hA + ((hB - hA) * (i + 1)) / n;
      F.lg = c.g; F.lm = c.m; F.ln = c.n; F.cs = hash01(b.id * 131 + w.i * 17 + 1, i);
      const v0 = F.vert(x0, 0, z0, w.nx, 0, w.nz, 1, 0, w.u0 + t0), v1 = F.vert(x1, 0, z1, w.nx, 0, w.nz, 0, 0, w.u0 + t1);
      const v2b = F.vert(x1, h1, z1, w.nx, 0, w.nz, 0, h1, w.u0 + t1), v3 = F.vert(x0, h0, z0, w.nx, 0, w.nz, 1, h0, w.u0 + t0);
      F.quad(v0, v1, v2b, v3);
    }
  }

  // roof
  const [rr, rg, rb] = linear(st.roofTint);
  if (gable) {
    F.tr = rr; F.tg = rg; F.tb = rb; F.mode = 2;
    const slope = Math.hypot(1, gable.rise / gable.hs);
    for (const sign of [1, -1]) {
      const half = clipHalf(ring, gable, sign);
      const tris = triangulate(half);
      const nl = Math.hypot(1, gable.rise / gable.hs);
      const nx = (-gable.az * sign * (gable.rise / gable.hs)) / nl, nz = (gable.ax * sign * (gable.rise / gable.hs)) / nl, ny = 1 / nl;
      const ids = half.map((p) => {
        const c = Math.abs(-p[0] * gable!.az + p[1] * gable!.ax - gable!.c0);
        return F.vert(p[0], gableY(gable!, p[0], p[1]) + 0.02, p[1], nx, ny, nz, p[0] * gable!.ax + p[1] * gable!.az, (gable!.hs - c) * slope, 0);
      });
      for (const t of tris) F.tri(ids[t[0]], ids[t[1]], ids[t[2]]);
    }
  } else if (st.roof === 'hip' && ring.length === 4) {
    hipRoof(ring, st, F, rr, rg, rb);
  } else {
    // flat roof slab, set down behind the parapet
    const parapet = st.H - st.topY;
    const ry = parapet > 0.3 ? st.topY + 0.12 : st.H;
    F.tr = rr; F.tg = rg; F.tb = rb; F.mode = st.roof === 'sheet' ? 2 : 1;
    F.lg = 0;
    if (st.roof !== 'sheet' && st.fam !== 'yard') {
      // terrace finish: 0 old concrete screed, 1 bitumen felt, 2 china mosaic (broken white tile), 3 brick-bat coba / clay tile
      const q = rnd(31), modern = st.fam === 'office' || st.fam === 'glass' || st.fam === 'tower';
      const kind = modern ? (q < 0.45 ? 1 : q < 0.8 ? 0 : 2) : q < 0.34 ? 0 : q < 0.56 ? 1 : q < 0.82 ? 2 : 3;
      const base = kind === 1 ? ROOF_FELT : kind === 2 ? ROOF_MOSAIC : kind === 3 ? ROOF_COBA : null;
      if (base) { const c = linear(base[Math.floor(rnd(32) * base.length)]); F.tr = c[0]; F.tg = c[1]; F.tb = c[2]; }
      F.lg = kind;
    }
    const ids = ring.map((p) => F.vert(p[0], ry, p[1], 0, 1, 0, p[0], p[1], 0));
    for (const t of triangulate(ring)) F.tri(ids[t[0]], ids[t[1]], ids[t[2]]);
    if (parapet > 0.3) {
      // inner face and coping of the parapet
      const th = 0.24;
      const inn: Vec2[] = ring.map((p, i) => {
        const w0 = walls[(i + N - 1) % N], w1 = walls[i];
        const k = Math.min(2.5, 1 / Math.max(0.25, 1 + w0.nx * w1.nx + w0.nz * w1.nz));
        return [p[0] - (w0.nx + w1.nx) * k * th, p[1] - (w0.nz + w1.nz) * k * th];
      });
      setWall(); F.lg = blankG; F.lm = blank; F.ln = 1; F.cs = 0.5; F.gH = 0; F.topY = 0;
      for (let i = 0; i < N; i++) {
        const w = walls[i], a = inn[i], c = inn[(i + 1) % N];
        const s = w.len / 3.2;
        const v0 = F.vert(a[0], ry, a[1], -w.nx, 0, -w.nz, 0, ry, w.u0), v1 = F.vert(c[0], ry, c[1], -w.nx, 0, -w.nz, s, ry, w.u0 + w.len);
        const v2b = F.vert(c[0], st.H, c[1], -w.nx, 0, -w.nz, s, st.H, w.u0 + w.len), v3 = F.vert(a[0], st.H, a[1], -w.nx, 0, -w.nz, 0, st.H, w.u0);
        F.quad(v0, v1, v2b, v3);
      }
      F.mode = 1; F.lg = 0; F.tr = tr * 0.8; F.tg = tg * 0.8; F.tb = tb * 0.78;
      for (let i = 0; i < N; i++) {
        const a = ring[i], c = ring[(i + 1) % N], ia = inn[i], ic = inn[(i + 1) % N];
        const v0 = F.vert(a[0], st.H, a[1], 0, 1, 0, a[0], a[1], 0), v1 = F.vert(c[0], st.H, c[1], 0, 1, 0, c[0], c[1], 0);
        const v2b = F.vert(ic[0], st.H, ic[1], 0, 1, 0, ic[0], ic[1], 0), v3 = F.vert(ia[0], st.H, ia[1], 0, 1, 0, ia[0], ia[1], 0);
        F.quad(v0, v1, v2b, v3);
      }
    }
  }
  setWall();
  addDetails(info, city, bufs, atlas);
}

function hipRoof(ring: Vec2[], st: Style, F: FacadeBuf, rr: number, rg: number, rb: number) {
  const p = ring;
  const L = (i: number) => Math.hypot(p[(i + 1) % 4][0] - p[i][0], p[(i + 1) % 4][1] - p[i][1]);
  const k = L(0) + L(2) >= L(1) + L(3) ? 0 : 1; // index of the first long side
  const q = [p[k], p[(k + 1) % 4], p[(k + 2) % 4], p[(k + 3) % 4]]; // q0->q1 long, q1->q2 short, q2->q3 long, q3->q0 short
  const m1: Vec2 = [(q[1][0] + q[2][0]) / 2, (q[1][1] + q[2][1]) / 2], m3: Vec2 = [(q[3][0] + q[0][0]) / 2, (q[3][1] + q[0][1]) / 2];
  const span = Math.hypot(m1[0] - m3[0], m1[1] - m3[1]);
  const wd = (Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]) + Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1])) / 2;
  const ux = (m1[0] - m3[0]) / span, uz = (m1[1] - m3[1]) / span;
  const inset = Math.min(wd / 2, span / 2 - 0.05);
  const r1: Vec2 = [m1[0] - ux * inset, m1[1] - uz * inset], r3: Vec2 = [m3[0] + ux * inset, m3[1] + uz * inset];
  const ey = st.topY + 0.25, rise = Math.min(4.5, (wd / 2) * 0.55), ry = ey + rise;
  F.tr = rr; F.tg = rg; F.tb = rb; F.mode = st.roofTint === 0 ? 2 : 3;
  // corrugated sheet hips use mode 2
  const isTile = ((st.roofTint >> 16) & 255) > (st.roofTint & 255) * 1.5;
  F.mode = isTile ? 3 : 2;
  const face = (pts: [number, number, number][]) => {
    const a = pts[0], b = pts[1], c = pts[2];
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const ex = b[0] - a[0], ez = b[2] - a[2], el = Math.hypot(ex, ez) || 1;
    const ids = pts.map((v) => {
      const uu = ((v[0] - a[0]) * ex + (v[2] - a[2]) * ez) / el;
      const perp = Math.abs(((v[0] - a[0]) * ez - (v[2] - a[2]) * ex) / el);
      return F.vert(v[0], v[1], v[2], nx, ny, nz, uu, Math.hypot(perp, v[1] - ey), 0);
    });
    F.tri(ids[0], ids[1], ids[2]);
    if (ids.length === 4) F.tri(ids[0], ids[2], ids[3]);
  };
  // eaves overhang 0.45 m
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cz = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const e = q.map((v) => { const dx = v[0] - cx, dz = v[1] - cz, l = Math.hypot(dx, dz) || 1; return [v[0] + (dx / l) * 0.6, ey - 0.12, v[1] + (dz / l) * 0.6] as [number, number, number]; });
  const R1: [number, number, number] = [r1[0], ry, r1[1]], R3: [number, number, number] = [r3[0], ry, r3[1]];
  face([e[0], e[1], R1, R3]); face([e[2], e[3], R3, R1]); face([e[1], e[2], R1]); face([e[3], e[0], R3]);
  // soffit so the overhang is not see-through from the street
  F.mode = 1; F.lg = 0; F.tr = 0.12; F.tg = 0.1; F.tb = 0.08;
  const ids = e.map((v) => F.vert(v[0], v[1] - 0.02, v[2], 0, -1, 0, v[0], v[2], 0));
  F.quad(ids[0], ids[1], ids[2], ids[3]);
}

/** clips a ring to the strip lo <= c <= hi of the cross coordinate c = -x * az + z * ax */
function clipStrip(ring: Vec2[], ax: number, az: number, lo: number, hi: number): Vec2[] {
  let cur = ring;
  for (const [lim, sign] of [[lo, 1], [hi, -1]] as const) {
    const out: Vec2[] = [];
    const f = (p: Vec2) => (-p[0] * az + p[1] * ax - lim) * sign;
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i], b = cur[(i + 1) % cur.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa > 0 && fb < 0) || (fa < 0 && fb > 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    cur = out;
    if (cur.length < 3) return [];
  }
  return cur;
}

/**
 * Open-sided roofs. Small ones are a flat slab on posts; the big ones over the railway platforms and the dock yards
 * become platform sheds: parallel pitched bays of corrugated sheeting along the longest side, valance boards at the
 * open ends, and rows of iron columns with tie beams under the valleys.
 */
function canopy(b: Building, st: Style, ring: Vec2[], bufs: Bufs) {
  const { F, D } = bufs;
  const [rr, rg, rb] = linear(st.roofTint);
  const N = ring.length;
  if (b.area >= 500) {
    const g = makeGable(ring, 0);
    const { ax, az } = g;
    const lo = g.c0 - g.hs, span = g.hs * 2;
    const bays = Math.max(1, Math.round(span / 15)), bw = span / bays, hw = bw / 2;
    const rise = Math.min(3.0, hw * 0.42);
    const eaves = Math.max(4.6, st.H - rise * 0.6);
    const slope = Math.hypot(1, rise / hw), k = rise / hw;
    const yAt = (x: number, z: number) => { const c = (-x * az + z * ax - lo) / bw; return eaves + rise * (1 - Math.abs(c - Math.floor(c) - 0.5) * 2); };
    F.weather = 0.55;
    // the outline is triangulated once and every triangle cut by the bays: cutting the (concave, many-fingered)
    // station outlines directly leaves bridges along the cuts that triangulate into stray slivers
    const base = triangulate(ring).map((t) => [ring[t[0]], ring[t[1]], ring[t[2]]] as Vec2[]);
    const cOf = (p: Vec2) => -p[0] * az + p[1] * ax;
    for (let i = 0; i < bays * 2; i++) {
      const c0 = lo + i * hw, up = i % 2 === 0; // up: the half that climbs towards the ridge as c grows
      const sg = up ? -1 : 1, nl = Math.hypot(1, k);
      const nx = (-az * sg * k) / nl, nz = (ax * sg * k) / nl, ny = 1 / nl;
      const hOf = (p: Vec2) => { const t = (cOf(p) - c0) / hw; return eaves + rise * Math.max(0, Math.min(1, up ? t : 1 - t)); };
      for (const tri of base) {
        const ca = cOf(tri[0]), cb = cOf(tri[1]), cc = cOf(tri[2]);
        if (Math.max(ca, cb, cc) <= c0 + 0.02 || Math.min(ca, cb, cc) >= c0 + hw - 0.02) continue;
        const poly = clipStrip(tri, ax, az, c0, c0 + hw);
        if (poly.length < 3) continue;
        F.mode = 2; F.tr = rr; F.tg = rg; F.tb = rb;
        let ids = poly.map((p) => F.vert(p[0], hOf(p) + 0.02, p[1], nx, ny, nz, p[0] * ax + p[1] * az, (hOf(p) - eaves) / rise * hw * slope, 0));
        for (let q = 1; q + 1 < ids.length; q++) F.tri(ids[0], ids[q], ids[q + 1]);
        // underside: dark sheeting seen from the platform
        F.mode = 1; F.lg = 0; F.tr = 0.2; F.tg = 0.195; F.tb = 0.185;
        ids = poly.map((p) => F.vert(p[0], hOf(p) - 0.04, p[1], -nx, -ny, -nz, p[0], p[1], 0));
        for (let q = 1; q + 1 < ids.length; q++) F.tri(ids[0], ids[q], ids[q + 1]);
      }
    }
    // valance boards round the edge, following the roof profile (cut at every ridge and valley)
    const val = st.variant % 2 ? 0xb9b39c : 0x7d8c84;
    D.col(val, MAT.paint);
    for (let i = 0; i < N; i++) {
      const a = ring[i], c = ring[(i + 1) % N];
      const ca = (-a[0] * az + a[1] * ax - lo) / hw, cb = (-c[0] * az + c[1] * ax - lo) / hw;
      const cuts = [0, 1];
      for (let q = Math.ceil(Math.min(ca, cb) + 1e-4); q < Math.max(ca, cb) - 1e-4; q++) cuts.push((q - ca) / (cb - ca));
      cuts.sort((p, q) => p - q);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, ox = (c[1] - a[1]) / len, oz = -(c[0] - a[0]) / len;
      for (let q = 0; q + 1 < cuts.length; q++) {
        const x0 = a[0] + (c[0] - a[0]) * cuts[q], z0 = a[1] + (c[1] - a[1]) * cuts[q], x1 = a[0] + (c[0] - a[0]) * cuts[q + 1], z1 = a[1] + (c[1] - a[1]) * cuts[q + 1];
        const y0 = yAt(x0 + (x1 - x0) * 1e-3, z0 + (z1 - z0) * 1e-3), y1 = yAt(x1 - (x1 - x0) * 1e-3, z1 - (z1 - z0) * 1e-3);
        D.sheet(x0 + ox * 0.03, y0 - 0.6, z0 + oz * 0.03, x1 + ox * 0.03, y1 - 0.6, z1 + oz * 0.03, x1 + ox * 0.03, y1 + 0.03, z1 + oz * 0.03, x0 + ox * 0.03, y0 + 0.03, z0 + oz * 0.03);
      }
    }
    // columns under the valleys (and the two outer eaves), tie beams across the bays
    let a0 = Infinity, a1 = -Infinity;
    for (const p of ring) { const a = p[0] * ax + p[1] * az; a0 = Math.min(a0, a); a1 = Math.max(a1, a); }
    const gap = 11, na = Math.max(1, Math.floor((a1 - a0 - 3) / gap)), pad = (a1 - a0 - na * gap) / 2;
    const yaw = Math.atan2(-az, ax);
    const at = (a: number, c: number): Vec2 => [a * ax - c * az, a * az + c * ax];
    for (let j = 0; j <= na; j++) {
      const a = a0 + pad + j * gap;
      let prev = false;
      for (let v = 0; v <= bays; v++) {
        const c = lo + v * bw + (v === 0 ? 0.5 : v === bays ? -0.5 : 0);
        const p = at(a, c);
        const inside = pointInPoly(p[0], p[1], ring);
        if (inside) {
          D.col(0x5f6a66, MAT.paint); D.box(p[0], p[1], 0.26, 0.26, 0, eaves, yaw, 15);
          D.col(0x4c5552, MAT.paint); D.box(p[0], p[1], 0.5, 0.5, 0, 0.45, yaw, 47);
          if (prev && (j + v) % 2 === 0) { const m = at(a, c - bw / 2); D.col(0x555d5a, MAT.paint); D.box(m[0], m[1], 0.14, bw, eaves - 0.25, eaves - 0.03, yaw, 28); }
        }
        prev = inside;
      }
    }
    return;
  }
  const top = Math.max(4.5, st.H), th = 0.35;
  F.mode = 2; F.tr = rr; F.tg = rg; F.tb = rb; F.weather = 0.7;
  let ids = ring.map((p) => F.vert(p[0], top, p[1], 0, 1, 0, p[0], p[1], 0));
  const tris = triangulate(ring);
  for (const t of tris) F.tri(ids[t[0]], ids[t[1]], ids[t[2]]);
  F.mode = 1; F.lg = 0; F.tr = 0.2; F.tg = 0.2; F.tb = 0.2;
  ids = ring.map((p) => F.vert(p[0], top - th, p[1], 0, -1, 0, p[0], p[1], 0));
  for (const t of tris) F.tri(ids[t[0]], ids[t[1]], ids[t[2]]);
  D.col(scale(st.roofTint, 0.8), 2);
  for (let i = 0; i < N; i++) {
    const a = ring[i], c = ring[(i + 1) % N];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]), dx = (c[0] - a[0]) / len, dz = (c[1] - a[1]) / len;
    D.col(scale(st.roofTint, 0.75), 2);
    D.quad(a[0], top - th, a[1], c[0], top - th, c[1], c[0], top, c[1], a[0], top, a[1], dz, 0, -dx);
    D.col(0x8a8a86, 0);
    const k = Math.max(1, Math.round(len / 9));
    for (let j = 0; j < k; j++) {
      const t = (j / k) * len, x = a[0] + dx * t - dz * 0.5, z = a[1] + dz * t + dx * 0.5;
      D.box(x, z, 0.4, 0.4, 0, top - th, Math.atan2(dx, dz), 15);
    }
  }
  void b;
}
