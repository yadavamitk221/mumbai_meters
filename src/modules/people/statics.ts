// People who stay put, placed once and deterministically all over the city: the crowd sitting on the Marine Drive
// sea wall, vendors and their customers, book sellers, cricket on the maidans, tourists at the Gateway, constables.
// Only those near the view are drawn each frame; the standing ones step out of the taxi's way.
import type { GameContext, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { pointInPoly } from '../../core/geom';
import { hash01 } from '../../core/rng';
import { K_SIDEWALK, Nav, STEP, Z_BAZAAR, Z_MIXED, Z_OFFICE, Z_QUIET, Z_STATION, type Lane, type LanePos } from './nav';
import type { FigureRenderer } from './render';
import { curve, type View } from './view';
import { makeLook, newLook, type Kind, type Look } from './looks';
import { A, bit, POSE } from './figure';
import * as M from './props';
import { PropBuilder, SIGN } from './props';
import type { Clutter, Kit, KitItem } from './bazaar';

const CAP = 7000;
const CELL = 64;
export const CAT = { ALWAYS: 0, SEAWALL: 1, VENDOR: 2, CRICKET: 3, TOURIST: 4, POLICE: 5, DABBA: 6, LOITER: 7, BAZAAR: 8 } as const;
const F_DODGE = 1, F_NOUMB = 2, F_BLOB = 4;

const G_SEA = [0, 0.1, 5, 0.04, 6.5, 0.3, 8, 0.3, 11, 0.12, 15, 0.16, 17, 0.5, 18.5, 1, 21.5, 1, 23, 0.5, 24, 0.1];
const G_VENDOR = [0, 0.1, 5, 0.05, 7, 0.7, 9, 1, 21, 1, 23, 0.5, 24, 0.1];
const G_CRICKET = [0, 0, 6, 0, 7.5, 0.8, 10, 1, 13, 0.55, 16, 1, 18.4, 0.9, 19, 0, 24, 0];
const G_TOURIST = [0, 0.05, 6, 0.1, 9, 0.7, 12, 0.8, 17, 1, 21, 0.9, 23, 0.3, 24, 0.05];
const G_POLICE = [0, 0.15, 6, 0.2, 8, 1, 21, 1, 23, 0.3, 24, 0.15];
const G_DABBA = [0, 0, 9.5, 0, 10.5, 1, 14.5, 1, 15.5, 0, 24, 0];
const G_LOITER = [0, 0.08, 6, 0.1, 9, 0.8, 12, 0.9, 18, 1, 21, 0.8, 23, 0.3, 24, 0.08];

export class Statics {
  n = 0;
  private x = new Float32Array(CAP); private y = new Float32Array(CAP); private z = new Float32Array(CAP);
  private hd = new Float32Array(CAP); private pose = new Uint8Array(CAP); private ph = new Float32Array(CAP);
  private grp = new Uint8Array(CAP); private sx = new Float32Array(CAP); private sy = new Float32Array(CAP); private sz = new Float32Array(CAP);
  private skin = new Float32Array(CAP); private hair = new Float32Array(CAP); private top = new Float32Array(CAP); private bottom = new Float32Array(CAP);
  private shoe = new Float32Array(CAP); private accent = new Float32Array(CAP); private bits = new Float32Array(CAP); private bag = new Float32Array(CAP);
  private cat = new Uint8Array(CAP); private thr = new Float32Array(CAP); private flags = new Uint8Array(CAP);
  private offX = new Float32Array(CAP); private offZ = new Float32Array(CAP);
  private dvx = new Float32Array(CAP); private dvz = new Float32Array(CAP);
  private dodge = new Float32Array(CAP); private startle = new Float32Array(CAP); private walkPh = new Float32Array(CAP);
  private cellStart!: Int32Array; private cellItems!: Int32Array;
  private gx0 = 0; private gz0 = 0; private gw = 0; private gh = 0;
  private active = new Int32Array(1600); private nActive = 0;
  private gate = new Float32Array(10);
  /** how far from the focus each category is kept alive (the dense market crowd only close by) */
  private reach = new Float32Array(10).fill(200);
  private lastX = 1e9; private lastZ = 1e9; private lastHour = -1; private lastRain = -1; private timer = 0;
  shouts = 0; shoutX = 0; shoutZ = 0;
  nearCount = 0;

  constructor(private ctx: GameContext, private view: View) {
    this.reach[CAT.CRICKET] = 300;
    this.reach[CAT.BAZAAR] = ctx.quality === 'high' ? 46 : ctx.quality === 'medium' ? 40 : 32;
  }

  add(x: number, y: number, z: number, heading: number, L: Look, pose: number, ph: number, cat: number, thr: number, flags: number): number {
    if (this.n >= CAP) return -1;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.hd[i] = heading; this.pose[i] = pose; this.ph[i] = ph;
    this.grp[i] = L.grp; this.sx[i] = L.sx; this.sy[i] = L.sy; this.sz[i] = L.sz;
    this.skin[i] = L.skin; this.hair[i] = L.hair; this.top[i] = L.top; this.bottom[i] = L.bottom; this.shoe[i] = L.shoe;
    this.accent[i] = L.accent; this.bits[i] = L.bits; this.bag[i] = L.bag;
    this.cat[i] = cat; this.thr[i] = thr; this.flags[i] = flags;
    return i;
  }

  finalize(): void {
    const city = this.ctx.city;
    this.gx0 = -city.halfX - 64; this.gz0 = -city.halfZ - 64;
    this.gw = Math.ceil((2 * city.halfX + 128) / CELL); this.gh = Math.ceil((2 * city.halfZ + 128) / CELL);
    const cells = this.gw * this.gh;
    const count = new Int32Array(cells + 1);
    const cellOf = (i: number) => Math.min(this.gw - 1, Math.max(0, Math.floor((this.x[i] - this.gx0) / CELL))) + this.gw * Math.min(this.gh - 1, Math.max(0, Math.floor((this.z[i] - this.gz0) / CELL)));
    for (let i = 0; i < this.n; i++) count[cellOf(i) + 1]++;
    for (let c = 0; c < cells; c++) count[c + 1] += count[c];
    this.cellStart = count;
    this.cellItems = new Int32Array(this.n);
    const fill = new Int32Array(cells);
    for (let i = 0; i < this.n; i++) { const c = cellOf(i); this.cellItems[count[c] + fill[c]++] = i; }
  }

  private refresh(): void {
    const v = this.view, rain = this.ctx.env.rain;
    const h = v.hour, wet = 1 - 0.8 * Math.min(1, rain * 1.4);
    const g = this.gate;
    g[CAT.ALWAYS] = 2; g[CAT.SEAWALL] = curve(G_SEA, h) * wet; g[CAT.VENDOR] = curve(G_VENDOR, h) * (0.6 + 0.4 * wet);
    g[CAT.CRICKET] = curve(G_CRICKET, h) * (rain > 0.3 ? 0 : 1); g[CAT.TOURIST] = curve(G_TOURIST, h) * wet; g[CAT.POLICE] = curve(G_POLICE, h);
    g[CAT.DABBA] = curve(G_DABBA, h); g[CAT.LOITER] = curve(G_LOITER, h) * wet; g[CAT.BAZAAR] = g[CAT.VENDOR];
    const fx = v.focusX, fz = v.focusZ;
    const R = 300;
    const c0x = Math.max(0, Math.floor((fx - R - this.gx0) / CELL)), c1x = Math.min(this.gw - 1, Math.floor((fx + R - this.gx0) / CELL));
    const c0z = Math.max(0, Math.floor((fz - R - this.gz0) / CELL)), c1z = Math.min(this.gh - 1, Math.floor((fz + R - this.gz0) / CELL));
    let n = 0;
    const act = this.active;
    for (let cz = c0z; cz <= c1z; cz++)
      for (let cx = c0x; cx <= c1x; cx++) {
        const c = cx + cz * this.gw;
        for (let k = this.cellStart[c]; k < this.cellStart[c + 1]; k++) {
          const i = this.cellItems[k];
          if (this.thr[i] >= g[this.cat[i]]) continue;
          const dx = this.x[i] - fx, dz = this.z[i] - fz, d2 = dx * dx + dz * dz;
          const lim = this.reach[this.cat[i]];
          if (d2 > lim * lim) continue;
          if (n < act.length) act[n++] = i;
        }
      }
    this.nActive = n;
    this.lastX = fx; this.lastZ = fz; this.lastHour = h; this.lastRain = rain;
  }

  update(dt: number): void {
    const v = this.view, ctx = this.ctx;
    this.timer -= dt;
    if (this.timer <= 0 || Math.abs(v.focusX - this.lastX) + Math.abs(v.focusZ - this.lastZ) > 14 || Math.abs(v.hour - this.lastHour) > 0.05 || Math.abs(ctx.env.rain - this.lastRain) > 0.05) {
      this.timer = 0.6;
      this.refresh();
    }
    // the standing ones get out of the taxi's way
    this.shouts = 0;
    const pl = ctx.player, plx = pl.position.x, plz = pl.position.z;
    const sp = Math.abs(pl.speed), sg = pl.speed >= 0 ? 1 : -1;
    const hx = Math.sin(pl.heading), hz = Math.cos(pl.heading);
    const fx = hx * sg, fz = hz * sg;
    const HW = 0.92, HL = 2.15;
    const city = ctx.city;
    let near = 0;
    for (let k = 0; k < this.nActive; k++) {
      const i = this.active[k];
      const cx = this.x[i] - v.cx, cz = this.z[i] - v.cz;
      if (cx * cx + cz * cz < 22 * 22) near++;
      if (!(this.flags[i] & F_DODGE)) continue;
      const x = this.x[i] + this.offX[i], z = this.z[i] + this.offZ[i];
      const rx = x - plx, rz = z - plz, d2 = rx * rx + rz * rz;
      if (this.startle[i] > 0) this.startle[i] -= dt;
      if (d2 > 40 * 40) {
        // wander back to their spot once the taxi has gone
        const ol = Math.hypot(this.offX[i], this.offZ[i]);
        if (ol > 0.001) { const s = Math.max(0, ol - 0.9 * dt) / ol; this.offX[i] *= s; this.offZ[i] *= s; this.walkPh[i] += dt * 7; }
        continue;
      }
      if (this.dodge[i] > 0) {
        this.dodge[i] -= dt;
        const nx = this.offX[i] + this.dvx[i] * dt, nz = this.offZ[i] + this.dvz[i] * dt;
        if (!city.buildingAt(this.x[i] + nx, this.z[i] + nz) && city.isLandExact(this.x[i] + nx * 1.25, this.z[i] + nz * 1.25)) { this.offX[i] = nx; this.offZ[i] = nz; }
        this.walkPh[i] += dt * 14;
      } else if (sp > 0.9) {
        const along = rx * fx + rz * fz, lat = rx * fz - rz * fx;
        if (along > -HL && lat < HW + 0.5 && lat > -HW - 0.5 && (along - HL) / sp < 0.55 + 0.35 * hash01(i, 5)) {
          const side = lat >= 0 ? 1 : -1;
          const need = HW + 0.95 - lat * side;
          this.dvx[i] = fz * side * 4.8; this.dvz[i] = -fx * side * 4.8;
          this.dodge[i] = need / 4.8; this.startle[i] = this.dodge[i] + 1.6;
          this.shouts++; this.shoutX = x; this.shoutZ = z;
          ctx.events.emit('people:dodge', { x, z });
        }
      }
      if (d2 < 36) {
        const lz = rx * hx + rz * hz, lx = rx * hz - rz * hx;
        const hw = HW + 0.34, hl = HL + 0.34;
        if (lx > -hw && lx < hw && lz > -hl && lz < hl) {
          const push = (lx >= 0 ? hw : -hw) - lx;
          this.offX[i] += hz * push; this.offZ[i] -= hx * push;
        }
      }
    }
    this.nearCount = near;
  }

  draw(fr: FigureRenderer): void {
    const v = this.view;
    const umb = this.ctx.env.rain > 0.3 ? bit(A.UMBRELLA) : 0;
    const plx = this.ctx.player.position.x, plz = this.ctx.player.position.z;
    for (let k = 0; k < this.nActive; k++) {
      const i = this.active[k];
      const x = this.x[i] + this.offX[i], z = this.z[i] + this.offZ[i];
      let lod = v.lod(x, z);
      if (lod < 0) continue;
      // the market crowd is dense and half hidden behind its stalls: full detail only right beside the camera
      if (lod < 2 && this.cat[i] === CAT.BAZAAR) { const d2 = (x - v.cx) * (x - v.cx) + (z - v.cz) * (z - v.cz) + v.cy * v.cy; if (d2 > 18 * 18) lod = 2; else if (d2 > 7 * 7) lod = 1; }
      let pose = this.pose[i], gait = 0, arm = 0, ph = this.ph[i], hd = this.hd[i];
      const fl = this.flags[i];
      if (fl & F_DODGE) {
        const moving = this.dodge[i] > 0;
        if (moving || this.startle[i] > 0) {
          pose = 0; gait = moving ? 0.55 : 0; arm = 1 + Math.min(1, this.startle[i] * 2); ph = this.walkPh[i];
          hd = Math.atan2(plx - x, plz - z);
        } else if ((this.offX[i] !== 0 || this.offZ[i] !== 0) && Math.hypot(this.offX[i], this.offZ[i]) > 0.02 && Math.hypot(x - plx, z - plz) > 40) {
          pose = 0; gait = 0.45; ph = this.walkPh[i]; hd = Math.atan2(-this.offX[i], -this.offZ[i]);
        }
      }
      const bits = this.bits[i] + (umb && !(fl & F_NOUMB) && hash01(i, 3) < 0.7 ? umb : 0);
      fr.add(this.grp[i], lod, x, this.y[i], z, hd, this.sx[i], this.sy[i], this.sz[i], ph, pose, gait, arm,
        this.skin[i], this.hair[i], this.top[i], this.bottom[i], this.shoe[i], this.accent[i], bits, this.bag[i]);
      if ((fl & F_BLOB) && lod < 2) fr.addBlob(x, this.y[i] + 0.015, z, 0.78 * this.sx[i]);
    }
  }

  activeCount(): number { return this.nActive; }
  /** test hook: every placed person, wherever they are: x, z, category, pose */
  debugAll(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.n; i++) out.push(Math.round(this.x[i] * 100) / 100, Math.round(this.z[i] * 100) / 100, this.cat[i], this.pose[i]);
    return out;
  }
  /** test hook: positions of the active standing statics */
  debugActive(): { x: number; z: number; cat: number; pose: number }[] {
    const out = [];
    for (let k = 0; k < this.nActive; k++) { const i = this.active[k]; out.push({ x: this.x[i] + this.offX[i], z: this.z[i] + this.offZ[i], cat: this.cat[i], pose: this.pose[i] }); }
    return out;
  }
}

// ------------------------------------------------------------------------------------------------ placement

export interface Placed {
  /** attended stalls, for the vendor calls: x, z pairs */
  vendors: number[];
  /** where pigeons gather: x, z, ground y */
  pigeonSpots: number[];
  /** lying dogs (x, z) so the walking pack keeps clear */
  counts: Record<string, number>;
  /** test hook: a few places of each kind: x, z, heading of the front */
  spots: Record<string, number[]>;
  /** test hook: every stall, cart and display: x, z, heading, width, depth, 1 if it stands on the carriageway on purpose */
  items: number[];
  /** time the market pass took, ms */
  marketMs: number;
}

type StallKind = 'vada' | 'chai' | 'coconut' | 'bhel' | 'pani' | 'cane' | 'fruit' | 'flowers' | 'books' | 'news' | 'cobbler' | 'sandwich';
const STALL: Record<StallKind, { w: number; d: number; squat: boolean; r: number }> = {
  vada: { w: 1.7, d: 0.95, squat: false, r: 0.85 }, chai: { w: 1.3, d: 0.8, squat: false, r: 0.7 }, coconut: { w: 1.8, d: 1.0, squat: false, r: 0.9 },
  bhel: { w: 1.4, d: 0.9, squat: false, r: 0.75 }, pani: { w: 1.4, d: 0.9, squat: false, r: 0.75 }, sandwich: { w: 1.4, d: 0.9, squat: false, r: 0.75 },
  cane: { w: 1.6, d: 0.95, squat: false, r: 0.85 }, fruit: { w: 2.0, d: 1.1, squat: false, r: 1.0 }, flowers: { w: 2.0, d: 1.1, squat: true, r: 0.8 },
  books: { w: 3.0, d: 1.35, squat: true, r: 1.0 }, news: { w: 1.7, d: 0.95, squat: false, r: 0.6 }, cobbler: { w: 1.6, d: 1.1, squat: true, r: 0.75 },
};

export function placeStatics(ctx: GameContext, nav: Nav, S: Statics, pb: PropBuilder, kit: Kit | null = null, clutter: Clutter | null = null): Placed {
  const city = ctx.city;
  const rng = ctx.rng('people-statics');
  const L = newLook();
  const pos: LanePos = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  const out: Placed = { vendors: [], pigeonSpots: [], counts: {}, spots: {}, items: [], marketMs: 0 };
  const bump = (k: string, n = 1) => { out.counts[k] = (out.counts[k] || 0) + n; };
  const mark = (k: string, x: number, z: number, hd = 0) => { const a = out.spots[k] || (out.spots[k] = []); if (a.length < 24) a.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(hd * 100) / 100); };
  const swY = nav.swY;
  const person = (kinds: Kind[], x: number, y: number, z: number, hd: number, pose: number, cat: number, thr: number, flags: number, strip = 0, addBits = 0) => {
    makeLook(L, kinds[Math.floor(rng() * kinds.length)], rng);
    L.bits = (L.bits & ~strip) | addBits;
    return S.add(x, y, z, hd, L, pose, rng() * 40, cat, thr, flags);
  };
  const ADULTS: Kind[] = ['office_m', 'casual_m', 'casual_m', 'kurta_m', 'sari', 'salwar', 'salwar', 'office_f', 'elder_m', 'burqa'];
  const PROM: Kind[] = ['casual_m', 'casual_m', 'office_m', 'kurta_m', 'sari', 'salwar', 'salwar', 'office_f', 'office_f', 'elder_m', 'burqa', 'tourist_m', 'tourist_f'];
  const VENDOR: Kind[] = ['vendor_m', 'vendor_m', 'worker_m', 'kurta_m'];
  const CARRY = bit(A.HANDBAG) | bit(A.BACKPACK) | bit(A.LUGGAGE);
  const ground = (x: number, z: number) => (city.areaAt(x, z) ? LAYERS.park : ctx.active.has('roads') ? swY : 0);
  // x, z, r of things already placed, in 8 m cells
  const takenGrid = new Map<number, number[]>();
  const taken = { push(x: number, z: number, r: number) { const k = okey(x, z); let a = takenGrid.get(k); if (!a) takenGrid.set(k, (a = [])); a.push(x, z, r); } };
  // what the other modules have already stood on the footpaths: trees, lamp posts, bus shelters
  const obst = new Map<number, number[]>();
  const okey = (x: number, z: number) => (Math.floor(x / 8) + 4096) * 8192 + Math.floor(z / 8) + 4096;
  /**
   * Walkers pass a kerb-side stall on the inside. The lane keeps its lateral limits per STEP of length, so the whole
   * of every cell the stall touches has to take people at that line: false (and no stall) where a wall stands in it.
   */
  const qk: LanePos = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  const clearTo = new Map<number, number>(), wallAt = new Map<number, number>(); // per cell: widest line known clear, narrowest known walled
  const insideClear = (lane: Lane, dA: number, dB: number, lo: number): boolean => {
    const probe = Math.min(lo, lane.half + 0.25) + 0.3;
    for (let k = Math.round(dA / STEP); k <= Math.round(dB / STEP); k++) {
      const key = lane.id * 4096 + k;
      if (probe <= (clearTo.get(key) ?? -9)) continue;
      if (probe >= (wallAt.get(key) ?? 9)) return false;
      let clear = true;
      for (let t = -STEP / 2 - 0.5; t <= STEP / 2 + 0.5 && clear; t += 1) {
        const dd = k * STEP + t;
        if (dd < lane.d0 || dd > lane.d1) continue;
        nav.at(lane, dd, probe, qk);
        if (city.buildingAt(qk.x, qk.z)) clear = false;
      }
      if (clear) clearTo.set(key, probe); else { wallAt.set(key, probe); return false; }
    }
    return true;
  };
  const keepInside = (lane: Lane, dA: number, dB: number, lo: number): void => {
    if (!lane.lo) lane.lo = new Float32Array(lane.ok.length).fill(-9);
    for (let k = Math.round(dA / STEP); k <= Math.round(dB / STEP); k++) if (k >= 0 && k < lane.lo.length) lane.lo[k] = Math.max(lane.lo[k], lo);
  };
  const addObst = (x: number, z: number, r: number) => { const k = okey(x, z); let a = obst.get(k); if (!a) obst.set(k, (a = [])); a.push(x, z, r); };
  try {
    const roads = ctx.api.roads, nature = ctx.api.nature;
    for (const l of (roads?.lamps ?? []) as { x: number; z: number }[]) addObst(l.x, l.z, 0.25);
    for (const b of (roads?.busStops ?? []) as { x: number; z: number }[]) addObst(b.x, b.z, 3.2);
    for (const t of (nature?.trees ?? []) as { x: number; z: number; r: number }[]) addObst(t.x, t.z, (t.r || 0.3) + 0.15);
  } catch { /* other modules are optional */ }
  const free = (x: number, z: number, r: number) => {
    const reach = Math.ceil((r + 7) / 8); // nothing placed is wider than 7 m
    for (let gx = -reach; gx <= reach; gx++) for (let gz = -reach; gz <= reach; gz++) {
      const a = takenGrid.get(okey(x + gx * 8, z + gz * 8));
      if (a) for (let i = 0; i < a.length; i += 3) if (Math.hypot(a[i] - x, a[i + 1] - z) < r + a[i + 2]) return false;
    }
    for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
      const a = obst.get(okey(x + gx * 8, z + gz * 8));
      if (a) for (let i = 0; i < a.length; i += 3) if (Math.hypot(a[i] - x, a[i + 1] - z) < Math.min(r, 3.5) + a[i + 2]) return false;
    }
    return true;
  };
  const wallTop: number = ctx.active.has('roads') ? (ctx.api.roads?.seaWall?.topY ?? swY + 0.55) : swY + 0.55;

  /** model + attendant + customers for one stall; (x, z) is its centre, `hd` the way its front faces */
  const stall = (kind: StallKind, x: number, y: number, z: number, hd: number, seed: number, wallBehind: boolean): void => {
    const def = STALL[kind];
    pb.at(x, y, z, hd);
    switch (kind) {
      case 'vada': M.vadaPav(pb, seed % 3 === 0); break;
      case 'chai': M.chai(pb, seed % 3 === 0); break;
      case 'coconut': M.coconut(pb); break;
      case 'bhel': M.bhel(pb, seed % 3 === 0 ? SIGN.BHEL_HI : SIGN.BHEL); break;
      case 'pani': M.bhel(pb, SIGN.PANI); break;
      case 'sandwich': M.bhel(pb, seed % 2 ? SIGN.SANDWICH : SIGN.DOSA); break;
      case 'cane': M.sugarcane(pb); break;
      case 'fruit': M.fruit(pb); break;
      case 'flowers': M.flowers(pb); break;
      case 'books': M.books(pb, seed); break;
      case 'news': M.newsstand(pb, seed); break;
      case 'cobbler': M.cobbler(pb); break;
    }
    const cs = Math.cos(hd), sn = Math.sin(hd);
    const W = (lx: number, lz: number): Vec2 => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
    if (def.r > 0) {
      ctx.collision.addCircle(x, z, def.r * 0.8, 'prop');
      if (def.w > 1.5) { const a = W(def.w * 0.28, 0), b = W(-def.w * 0.28, 0); ctx.collision.addCircle(a[0], a[1], def.r * 0.6, 'prop'); ctx.collision.addCircle(b[0], b[1], def.r * 0.6, 'prop'); }
    }
    taken.push(x, z, Math.max(def.w, def.d) / 2 + 0.6);
    // the seller: behind the counter, or sitting among the goods
    const vthr = rng() * 0.75;
    let a: Vec2, ahd = hd, pose: number = POSE.Work;
    if (def.squat) { a = kind === 'books' ? W(-def.w / 2 - 0.25, 0.1) : kind === 'cobbler' ? W(-0.15, -0.05) : W(0.1, -0.15); pose = POSE.Squat; if (kind === 'books') ahd = hd - 0.9; }
    else {
      a = W(0, -def.d / 2 - 0.3);
      if (wallBehind && city.buildingAt(a[0], a[1])) { a = W(-def.w / 2 - 0.34, -0.05); ahd = hd - 1.2; }
    }
    person(VENDOR, a[0], y, a[1], ahd, pose, CAT.VENDOR, vthr, F_NOUMB | F_BLOB, CARRY);
    ctx.collision.addCircle(a[0], a[1], 0.4, 'prop'); // the seller does not move: keep the taxi off them
    out.vendors.push(x, z);
    // customers at the ends of the counter, out of the walkers' way
    const nc = rng() < 0.75 ? (rng() < 0.45 ? 2 : 1) : 0;
    for (let c = 0; c < nc; c++) {
      const sxn = c === 0 ? 1 : -1;
      const p = def.squat ? W(sxn * (def.w * 0.25), def.d / 2 + 0.25) : W(sxn * (def.w / 2 + 0.38), 0.12 + rng() * 0.2);
      if (city.buildingAt(p[0], p[1]) || city.onRoad(p[0], p[1], 0.2)) continue;
      const chd = Math.atan2(x - p[0], z - p[1]) + (rng() - 0.5) * 0.5;
      const eats = kind === 'vada' || kind === 'chai' || kind === 'bhel' || kind === 'pani' || kind === 'cane' || kind === 'coconut' || kind === 'sandwich';
      person(ADULTS, p[0], y, p[1], chd, eats ? POSE.Eat : rng() < 0.5 ? POSE.Talk : POSE.Walk, CAT.VENDOR, Math.max(vthr, 0.1 + rng() * 0.9), F_DODGE | F_BLOB);
    }
    bump('stalls'); mark(kind, x, z, hd);
    out.items.push(x, z, hd, def.w, def.d, 0);
  };

  // ---- A. Marine Drive sea wall: sitters in ones, twos and groups; vendors and balloon sellers on the promenade
  {
    const wall = city.seaWall;
    const needWall = !ctx.active.has('roads') && !ctx.active.has('nature') && !ctx.active.has('landmarks');
    let next = 3, clusterLeft = 0, facingSea = true, cthr = 0, spacing = 0.55, nextVendor = 40 + rng() * 40, vi = 0;
    const PV: StallKind[] = ['coconut', 'bhel', 'chai', 'cane', 'pani', 'coconut', 'fruit', 'chai'];
    for (let i = 1; i < wall.length; i++) {
      const a = wall[i - 1], b = wall[i];
      const sl = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (sl < 0.5) continue;
      const dx = (b[0] - a[0]) / sl, dz = (b[1] - a[1]) / sl;
      const inX = dz, inZ = -dx; // inland (left of the north -> south run)
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const okHere = city.isFreeGround(mx + inX * 3, mz + inZ * 3, 0.5);
      if (needWall) { pb.at(mx, swY, mz, Math.atan2(dx, dz)); M.parapet(pb, sl); }
      if (!okHere) { next = 2; clusterLeft = 0; continue; }
      let s = next;
      while (s < sl) {
        if (clusterLeft === 0) {
          const r = rng();
          clusterLeft = r < 0.3 ? 1 : r < 0.68 ? 2 : r < 0.82 ? 3 : r < 0.92 ? 4 : 6;
          spacing = clusterLeft === 2 ? 0.47 : 0.54 + rng() * 0.08;
          facingSea = rng() < 0.68;
          cthr = rng();
        }
        const wx = a[0] + dx * s, wz = a[1] + dz * s;
        const inset = facingSea ? 0.06 : -0.04;
        const hd = facingSea ? Math.atan2(-inX, -inZ) : Math.atan2(inX, inZ);
        person(PROM, wx + inX * inset, wallTop, wz + inZ * inset, hd + (rng() - 0.5) * 0.25, POSE.Sit, CAT.SEAWALL, cthr, 0, bit(A.LUGGAGE) | bit(A.BACKPACK));
        bump('seawall');
        clusterLeft--;
        s += clusterLeft > 0 ? spacing : 0.9 - Math.log(1 - rng() * 0.98) * 2.6;
      }
      next = s - sl;
      nextVendor -= sl;
      if (nextVendor <= 0) {
        const vx = mx + inX * 1.55, vz = mz + inZ * 1.55;
        if (city.isFreeGround(vx, vz, 1.5) && free(vx, vz, 2)) {
          const hd = Math.atan2(inX, inZ);
          if (vi % 5 === 4) {
            pb.at(vx, swY, vz, hd); M.balloons(pb, vi);
            taken.push(vx, vz, 1);
            person(VENDOR, vx - dx * 0.35, swY, vz - dz * 0.35, hd, POSE.Walk, CAT.VENDOR, rng() * 0.6, F_NOUMB | F_BLOB | F_DODGE, CARRY);
            out.vendors.push(vx, vz);
          } else stall(PV[vi % PV.length], vx, swY, vz, hd, vi, false);
          vi++;
          nextVendor = 80 + rng() * 70;
        } else nextVendor = 20;
      }
    }
  }

  // ---- street stalls and people standing about, along the busier footpaths
  const placeOnLane = (lane: Lane, d: number, kind: StallKind, seed: number): boolean => {
    const def = STALL[kind];
    const e = lane.edge!;
    const sw = city.sidewalkWidth(e);
    if (d < lane.d0 + 5 || d > lane.d1 - 5) return false;
    for (const o of [-2.5, 0, 2.5]) if (nav.okAt(lane, d + o) !== 1) return false;
    // in the bazaar the shop fronts spill onto the back of the footpath, so hawkers line the kerb instead
    nav.at(lane, d, 0, pos);
    const kerbSide = kind !== 'books' && nav.bazaarAt(pos.x, pos.z);
    let lat = kerbSide ? -(sw / 2 - def.d / 2 - 0.12) : sw / 2 - def.d / 2 - 0.04;
    let p = nav.at(lane, d, lat, pos);
    if (!kerbSide) {
      // a wall that juts onto the back of the footpath: stand a little further out, or not at all
      let shift = 0;
      const backClear = () => {
        const bx = p.dz * lane.side * (def.d / 2 + 0.02), bz = -p.dx * lane.side * (def.d / 2 + 0.02);
        for (const sgn of [-1, 0, 1]) if (city.buildingAt(p.x + p.dx * sgn * def.w / 2 + bx, p.z + p.dz * sgn * def.w / 2 + bz)) return false;
        return true;
      };
      while (!backClear()) {
        shift += 0.2;
        if (shift > 0.61 || lat - shift - def.d / 2 < -sw / 2 + 0.1) return false;
        p = nav.at(lane, d, lat - shift, pos);
      }
      lat -= shift;
    }
    if (!free(p.x, p.z, def.w / 2 + 1.5)) return false;
    // front faces the kerb
    const ox = p.dz * lane.side, oz = -p.dx * lane.side;
    const hd = Math.atan2(-ox, -oz);
    // both ends of the counter must be clear of walls
    for (const sgn of [-1, 1]) if (city.buildingAt(p.x + p.dx * sgn * def.w / 2, p.z + p.dz * sgn * def.w / 2)) return false;
    if (kerbSide) {
      const inner = -sw / 2 + 0.12 + def.d;
      for (const sgn of [-1, 0, 1]) {
        const ex = p.x + p.dx * sgn * def.w / 2, ez = p.z + p.dz * sgn * def.w / 2;
        if (city.onRoad(ex - ox * def.d / 2, ez - oz * def.d / 2, 0.02)) return false;
        if (city.buildingAt(ex + ox * (def.d / 2 + 1.1), ez + oz * (def.d / 2 + 1.1))) return false; // room for the seller and the shop's own display
        if (ctx.collision.blocked(ex, ez, 0.4)) return false; // a bollard, a sign post, a railing
      }
      if (!insideClear(lane, d - def.w / 2 - 0.9, d + def.w / 2 + 0.9, inner + 0.7)) return false;
      stall(kind, p.x, lane.y, p.z, hd, seed, true);
      nav.occupy(lane, d - def.w / 2 - 0.7, d + def.w / 2 + 0.7);
      keepInside(lane, d - def.w / 2 - 0.9, d + def.w / 2 + 0.9, inner + 0.7);
      return true;
    }
    stall(kind, p.x, lane.y, p.z, hd, seed, true);
    // walkers keep to the kerb side past the stall
    if (!lane.squeeze) lane.squeeze = new Float32Array(lane.ok.length).fill(9);
    const lim = lat - def.d / 2 - 0.42;
    for (let k = Math.floor((d - def.w / 2 - 1.5) / STEP); k <= Math.ceil((d + def.w / 2 + 1.5) / STEP); k++) if (k >= 0 && k < lane.squeeze.length) lane.squeeze[k] = Math.min(lane.squeeze[k], lim);
    return true;
  };
  const CART: StallKind[] = ['vada', 'chai', 'coconut', 'bhel', 'cane', 'fruit', 'news', 'pani', 'sandwich', 'vada', 'chai', 'fruit'];
  const SMALL: StallKind[] = ['flowers', 'cobbler', 'flowers', 'cobbler', 'news'];
  let stallSeed = 0;
  {
    const oD = { d: 0 };
    for (const e of city.edges) {
      if (!nav.hasWalk(e) || e.len < 36) continue;
      const m = e.pts[e.pts.length >> 1];
      const zone = nav.zoneAt(m[0], m[1]);
      if (zone === Z_QUIET) { rng(); continue; }
      const roll = rng();
      if (zone === Z_MIXED && roll > 0.4) continue;
      const lane = nav.lane(nav.laneId(e.id, rng() < 0.5 ? 1 : -1));
      if (!lane || lane.d1 - lane.d0 < 24) continue;
      const sw = city.sidewalkWidth(e);
      const every = zone === Z_BAZAAR ? 55 : zone === Z_STATION ? 60 : zone === Z_OFFICE ? 95 : 150;
      let d = lane.d0 + 8 + rng() * every;
      while (d < lane.d1 - 8) {
        const r = rng();
        if (r < 0.45) {
          const kind = sw >= 2.4 ? CART[Math.floor(rng() * CART.length)] : SMALL[Math.floor(rng() * SMALL.length)];
          if (sw >= 2.4 || zone !== Z_MIXED) placeOnLane(lane, d, kind, stallSeed++);
        } else {
          // two or three people standing talking at the back of the footpath
          const p = nav.at(lane, d, sw / 2 - 0.45, pos);
          if (nav.okAt(lane, d) === 1 && free(p.x, p.z, 1.2) && !city.buildingAt(p.x, p.z)) {
            const n = 2 + (rng() < 0.35 ? 1 : 0);
            const thr = rng();
            const px = p.x, pz = p.z, tx = p.dx, tz = p.dz;
            for (let k = 0; k < n; k++) {
              const ox = px + tx * (k - (n - 1) / 2) * 0.62 + (k === 1 && n === 3 ? -p.dz * lane.side * 0.5 : 0);
              const oz = pz + tz * (k - (n - 1) / 2) * 0.62 + (k === 1 && n === 3 ? p.dx * lane.side * 0.5 : 0);
              if (city.buildingAt(ox, oz)) continue;
              const hd = Math.atan2(px - ox, pz - oz) + (n === 3 && k === 1 ? 0 : (rng() - 0.5) * 0.6);
              person(ADULTS, ox, lane.y, oz, k === 1 && n === 3 ? Math.atan2(tx, tz) + Math.PI / 2 * lane.side : hd, rng() < 0.55 ? POSE.Talk : rng() < 0.3 ? POSE.Eat : POSE.Walk, CAT.LOITER, thr, F_DODGE | F_BLOB);
              bump('loiter');
            }
            mark('loiter', px, pz);
            taken.push(px, pz, 1.1);
            if (!lane.squeeze) lane.squeeze = new Float32Array(lane.ok.length).fill(9);
            const k0 = Math.round(d / STEP);
            if (k0 >= 0 && k0 < lane.squeeze.length) lane.squeeze[k0] = Math.min(lane.squeeze[k0], sw / 2 - 1.15);
          }
        }
        d += every * (0.5 + rng());
      }
    }

    // ---- named places: the Fort book sellers, the stations
    const ring = (cx: number, cz: number, kinds: StallKind[], r0: number, r1: number) => {
      let placed = 0;
      for (let k = 0; k < kinds.length * 4 && placed < kinds.length; k++) {
        const ang = (k / (kinds.length * 4)) * Math.PI * 2 * 3.1 + 0.4, rad = r0 + (r1 - r0) * ((k * 0.381966) % 1);
        const lane = nav.nearestSidewalk(cx + Math.sin(ang) * rad, cz + Math.cos(ang) * rad, 45, oD);
        if (!lane || lane.kind !== K_SIDEWALK) continue;
        const sw = city.sidewalkWidth(lane.edge!);
        let kind = kinds[placed];
        if (sw < 2.4 && kind !== 'books') kind = SMALL[placed % SMALL.length];
        if (kind === 'books' && sw < 2.9) continue;
        if (placeOnLane(lane, oD.d, kind, stallSeed++)) placed++;
      }
      return placed;
    };
    bump('bookstalls', ring(379, -188, ['books', 'books', 'books', 'books', 'books', 'news'], 22, 95));
    ring(-51, -328, ['vada', 'chai', 'news', 'sandwich', 'fruit', 'cobbler' as StallKind, 'chai'], 35, 120);
    ring(894, -1046, ['vada', 'chai', 'news', 'bhel', 'fruit', 'cane', 'vada'], 45, 140);
    ring(691, 944, ['chai', 'bhel', 'coconut', 'pani'], 50, 120);

    // ---- dabbawalas sorting the lunch run outside Churchgate: bicycles, crates, white caps
    {
      for (let k = 0; k < 24; k++) {
        const ang = k * 0.9 + 1.2, rad = 55 + (k % 5) * 14;
        const lane = nav.nearestSidewalk(-51 + Math.sin(ang) * rad, -328 + Math.cos(ang) * rad, 40, oD);
        if (!lane || lane.kind !== K_SIDEWALK || city.sidewalkWidth(lane.edge!) < 2.9) continue;
        const d = oD.d;
        if (d < lane.d0 + 9 || d > lane.d1 - 9 || nav.okAt(lane, d - 4) !== 1 || nav.okAt(lane, d + 4) !== 1 || nav.okAt(lane, d) !== 1) continue;
        const sw = city.sidewalkWidth(lane.edge!);
        const c = nav.at(lane, d, sw / 2 - 0.6, pos);
        if (!free(c.x, c.z, 5)) continue;
        const cx = c.x, cz = c.z, tx = c.dx, tz = c.dz, hd = Math.atan2(tx, tz);
        for (let b = 0; b < 3; b++) { pb.at(cx + tx * (b * 1.5 - 3.4), lane.y, cz + tz * (b * 1.5 - 3.4), hd + 0.25); M.bicycle(pb, true, b + 2); }
        for (let b = 0; b < 2; b++) { pb.at(cx + tx * (1.4 + b * 2.0), lane.y, cz + tz * (1.4 + b * 2.0), hd + Math.PI / 2); M.tiffinCrate(pb, b + 1); }
        const thr = 0;
        for (let q = 0; q < 7; q++) {
          const along = -3.6 + q * 1.15 + (rng() - 0.5) * 0.4, lt = -(0.75 + rng() * 0.35) * lane.side;
          const px = cx + tx * along + tz * lt, pz = cz + tz * along - tx * lt;
          if (city.buildingAt(px, pz) || city.onRoad(px, pz, 0.1)) continue;
          makeLook(L, 'dabbawala', rng);
          if (q % 3) L.bits &= ~bit(A.TRAY);
          S.add(px, lane.y, pz, Math.atan2(cx - px + tx * (rng() - 0.5) * 2, cz - pz + tz * (rng() - 0.5) * 2), L, q % 3 ? (q % 2 ? POSE.Talk : POSE.Work) : POSE.Walk, rng() * 40, CAT.DABBA, thr + rng() * 0.5, F_DODGE | F_BLOB | F_NOUMB);
          bump('dabbawala');
        }
        taken.push(cx, cz, 5); mark('dabba', cx, cz, Math.atan2(-tz * lane.side, tx * lane.side));
        if (!lane.squeeze) lane.squeeze = new Float32Array(lane.ok.length).fill(9);
        for (let q = Math.floor((d - 5) / STEP); q <= Math.ceil((d + 5) / STEP); q++) if (q >= 0 && q < lane.squeeze.length) lane.squeeze[q] = Math.min(lane.squeeze[q], sw / 2 - 2.0);
        break;
      }
    }

    // ---- constables on the corner at some signalled junctions
    for (const n of city.nodes) {
      if (!n.signal || n.edges.length < 3 || hash01(n.id, 91) > 0.32) continue;
      for (const id of n.edges) {
        const e = city.edges[id];
        if (!nav.hasWalk(e)) continue;
        const lane = nav.lane(nav.laneId(e.id, hash01(n.id, 7) < 0.5 ? 1 : -1));
        if (!lane) continue;
        const end = e.a === n.id ? 0 : 1;
        const d = end ? lane.d1 - 0.6 : lane.d0 + 0.6;
        if (nav.okAt(lane, d) !== 1) continue;
        const p = nav.at(lane, d, -(lane.half - 0.1), pos);
        if (!free(p.x, p.z, 1)) continue;
        person(['police'], p.x, lane.y, p.z, Math.atan2(n.x - p.x, n.z - p.z), POSE.Police, CAT.POLICE, hash01(n.id, 13) * 0.9, F_DODGE | F_BLOB | F_NOUMB);
        taken.push(p.x, p.z, 0.6); mark('police', p.x, p.z);
        bump('police');
        break;
      }
    }

    // ---- street dogs asleep on the pavement, and a cow or two holding a corner in the bazaar
    const HIDE = [0xb08a5a, 0x6a4a2e, 0x2a2624, 0xd8c8a8, 0x9a7448, 0x8a6a4a];
    for (let k = 0, made = 0; k < 400 && made < 80; k++) {
      const e = city.edges[Math.floor(rng() * city.edges.length)];
      const side = rng() < 0.5 ? 1 : -1, u = rng(), hsel = rng(), rot = rng();
      if (!nav.hasWalk(e) || e.len < 30) continue;
      const m = e.pts[e.pts.length >> 1];
      if (nav.zoneAt(m[0], m[1]) === Z_QUIET && k % 3) continue;
      const lane = nav.lane(nav.laneId(e.id, side));
      if (!lane || lane.d1 - lane.d0 < 12) continue;
      const d = lane.d0 + 4 + u * (lane.d1 - lane.d0 - 8);
      if (nav.okAt(lane, d) !== 1) continue;
      const p = nav.at(lane, d, lane.half + 0.1, pos);
      if (!free(p.x, p.z, 1.2) || city.buildingAt(p.x, p.z)) continue;
      pb.at(p.x, lane.y, p.z, Math.atan2(p.dx, p.dz) + (rot - 0.5) * 1.2 + (rot < 0.5 ? Math.PI : 0));
      M.dogLying(pb, HIDE[Math.floor(hsel * HIDE.length)]);
      taken.push(p.x, p.z, 0.5);
      made++; bump('dogs'); mark('dog', p.x, p.z);
    }
    let cows = 0;
    const cowAt: number[] = [];
    for (const n of city.nodes) {
      if (cows >= 5 || n.edges.length < 3 || hash01(n.id, 41) > 0.25) continue;
      if (nav.zoneAt(n.x, n.z) !== Z_BAZAAR) continue;
      let far = true;
      for (let i = 0; i < cowAt.length; i += 2) if (Math.hypot(cowAt[i] - n.x, cowAt[i + 1] - n.z) < 160) far = false;
      if (!far) continue;
      for (const id of n.edges) {
        const e = city.edges[id];
        if (!nav.hasWalk(e) || city.sidewalkWidth(e) < 2.4) continue;
        const lane = nav.lane(nav.laneId(e.id, hash01(n.id, 3) < 0.5 ? 1 : -1));
        if (!lane || lane.d1 - lane.d0 < 14) continue;
        const end = e.a === n.id ? 0 : 1;
        const d = end ? lane.d1 - 3.5 : lane.d0 + 3.5;
        if (nav.okAt(lane, d) !== 1) continue;
        const sw = city.sidewalkWidth(e);
        const p = nav.at(lane, d, sw / 2 - 0.55, pos);
        if (!free(p.x, p.z, 2.2) || city.buildingAt(p.x, p.z)) continue;
        const hd = Math.atan2(p.dx, p.dz) + (cows % 2 ? Math.PI : 0);
        pb.at(p.x, lane.y, p.z, hd);
        M.cow(pb, [0xd9d0bc, 0x8a6a4a, 0xd8cfc0, 0x4a3a30, 0xd8cfc0][cows % 5], cows % 3 === 2);
        for (const o of [-0.5, 0.45]) ctx.collision.addCircle(p.x + Math.sin(hd) * o, p.z + Math.cos(hd) * o, 0.5, 'prop');
        taken.push(p.x, p.z, 1.6);
        if (!lane.squeeze) lane.squeeze = new Float32Array(lane.ok.length).fill(9);
        const k0 = Math.round(d / STEP);
        for (const q of [k0 - 1, k0, k0 + 1]) if (q >= 0 && q < lane.squeeze.length) lane.squeeze[q] = Math.min(lane.squeeze[q], sw / 2 - 1.6);
        cowAt.push(n.x, n.z); cows++; bump('cows'); mark('cow', p.x, p.z, hd + 1.2);
        break;
      }
    }
  }

  // ---- Gateway of India plaza: tourists in clusters, photographers, balloon sellers
  {
    const gx = 691, gz = 944;
    const spots: Vec2[] = [];
    for (let x = gx - 84; x <= gx + 40; x += 6)
      for (let z = gz - 78; z <= gz + 78; z += 6) {
        const jx = x + (hash01(x, z) - 0.5) * 3, jz = z + (hash01(z, x) - 0.5) * 3;
        if (Math.hypot(jx - gx, jz - gz) > 88 || !city.isFreeGround(jx, jz, 2.5) || !city.isLandExact(jx, jz)) continue;
        let clear = true;
        for (const [ox, oz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (city.buildingAt(jx + ox, jz + oz) || !city.isLandExact(jx + ox * 1.5, jz + oz * 1.5)) clear = false;
        if (clear && !city.areaAt(jx, jz)) spots.push([jx, jz]);
      }
    // deterministic shuffle, then keep well-spaced ones
    for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = spots[i]; spots[i] = spots[j]; spots[j] = t; }
    const TOUR: Kind[] = ['tourist_m', 'tourist_f', 'casual_m', 'sari', 'salwar', 'office_f', 'kurta_m', 'school_m', 'school_f', 'elder_m'];
    let made = 0, sellers = 0;
    for (const sp of spots) {
      if (made >= 20) break;
      if (!free(sp[0], sp[1], 6)) continue;
      const y = ground(sp[0], sp[1]);
      if (sellers < 3 && made % 5 === 2) {
        pb.at(sp[0], y, sp[1], 0); M.balloons(pb, sellers * 3 + 1);
        person(VENDOR, sp[0] + 0.3, y, sp[1] + 0.15, Math.atan2(gx - 40 - sp[0], gz - sp[1]), POSE.Walk, CAT.TOURIST, rng() * 0.5, F_DODGE | F_BLOB | F_NOUMB, CARRY);
        out.vendors.push(sp[0], sp[1]);
        sellers++; made++;
        taken.push(sp[0], sp[1], 1.5);
        continue;
      }
      const n = 2 + Math.floor(rng() * 5);
      const thr = rng() * 0.95;
      const toward = Math.atan2(gx - sp[0], gz - sp[1]); // most look at the arch
      const posing = rng() < 0.55;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + rng(), rad = posing ? 0.35 + 0.28 * n * 0.3 : 0.5 + n * 0.12;
        const px = posing ? sp[0] + Math.cos(toward) * (k - (n - 1) / 2) * 0.55 : sp[0] + Math.sin(a) * rad;
        const pz = posing ? sp[1] - Math.sin(toward) * (k - (n - 1) / 2) * 0.55 : sp[1] + Math.cos(a) * rad;
        const hd = posing ? toward + Math.PI + (rng() - 0.5) * 0.3 : Math.atan2(sp[0] - px, sp[1] - pz) + (rng() - 0.5) * 0.5;
        person(TOUR, px, y, pz, hd, posing ? POSE.Walk : rng() < 0.5 ? POSE.Talk : POSE.Walk, CAT.TOURIST, thr, F_DODGE | F_BLOB);
        bump('tourists');
      }
      if (posing) {
        // someone backs off a few paces to take the picture, arch behind the group
        const px = sp[0] - Math.sin(toward) * 3.2, pz = sp[1] - Math.cos(toward) * 3.2;
        if (city.isFreeGround(px, pz, 0.5)) { person(TOUR, px, y, pz, toward, POSE.Photo, CAT.TOURIST, thr, F_DODGE | F_BLOB, CARRY); bump('tourists'); }
      }
      taken.push(sp[0], sp[1], 3);
      made++;
    }
    // pigeons: the biggest clear patch left near the arch, and one by the GPO
    for (const sp of spots) if (free(sp[0], sp[1], 7) && Math.hypot(sp[0] - gx, sp[1] - gz) < 70) { out.pigeonSpots.push(sp[0], sp[1], ground(sp[0], sp[1])); taken.push(sp[0], sp[1], 6); break; }
    const gp: Vec2 = [974, -939];
    search: for (let r = 18; r < 90; r += 8)
      for (let a = 0; a < 12; a++) {
        const x = gp[0] + Math.sin(a * 0.5236 + r) * r, z = gp[1] + Math.cos(a * 0.5236 + r) * r;
        if (city.isFreeGround(x, z, 3.5) && !city.buildingAt(x + 3, z) && !city.buildingAt(x - 3, z) && !city.buildingAt(x, z + 3) && !city.buildingAt(x, z - 3) && free(x, z, 6)) { out.pigeonSpots.push(x, z, ground(x, z)); break search; }
      }
  }

  // ---- cricket on the maidans
  {
    const maidans = city.areas.filter((a) => a.kind === 'maidan' && a.area > 20000);
    const inMaidan = (x: number, z: number) => maidans.some((m) => pointInPoly(x, z, m.pts));
    const pitches = city.areas.filter((a) => a.kind === 'pitch' && a.sport === 'cricket' && a.area > 2500 && a.area < 16000 && inMaidan(a.c[0], a.c[1]));
    let mi = 0;
    for (const pch of pitches) {
      const inside = (x: number, z: number) => pointInPoly(x, z, pch.pts) && !city.buildingAt(x, z) && !city.onRoad(x, z, 1);
      // the wicket is drawn (by the nature module) through the middle of the ground along its long axis
      let mx = 0, mz = 0;
      for (const q of pch.pts) { mx += q[0]; mz += q[1]; }
      mx /= pch.pts.length; mz /= pch.pts.length;
      let sxx = 0, szz = 0, sxz = 0;
      for (const q of pch.pts) { const x = q[0] - mx, z = q[1] - mz; sxx += x * x; szz += z * z; sxz += x * z; }
      const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th);
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const q of pch.pts) { const x = q[0] - mx, z = q[1] - mz, u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
      const cx = mx + mu * ux - mv * uz, cz = mz + mu * uz + mv * ux;
      if (!inside(cx, cz)) continue;
      const ang = Math.atan2(ux, uz) + (rng() < 0.5 ? 0 : Math.PI);
      const ax = Math.sin(ang), az = Math.cos(ang);
      if (!inside(cx + ax * 11, cz + az * 11) || !inside(cx - ax * 12, cz - az * 12)) continue;
      const whites = rng() < 0.5;
      const K: Kind[] = whites ? ['cricket'] : ['casual_m', 'casual_m', 'school_m', 'worker_m', 'cricket'];
      const thr = rng() * 0.9, y = LAYERS.park, sync = mi * 7.3;
      const add = (x: number, z: number, hd: number, pose: number, bits = 0) => {
        makeLook(L, K[Math.floor(rng() * K.length)], rng);
        L.bits = (L.bits & ~(CARRY | bit(A.CAP) | bit(A.HEM))) | bits;
        S.add(x, y, z, hd, L, pose, pose === POSE.Bowl || pose === POSE.Bat ? sync : rng() * 40, CAT.CRICKET, thr, F_DODGE | F_NOUMB);
        bump('cricket');
      };
      // batsman at +axis end, side-on; bowler at the other crease
      add(cx + ax * 8.9 - az * 0.4, cz + az * 8.9 + ax * 0.4, ang - Math.PI / 2, POSE.Bat, bit(A.BAT));
      add(cx - ax * 10.4 + az * 0.5, cz - az * 10.4 - ax * 0.5, ang, POSE.Bowl);
      add(cx - ax * 9.2 - az * 1.3, cz - az * 9.2 + ax * 1.3, ang, POSE.Walk, bit(A.BAT)); // non-striker
      add(cx + ax * 12.6, cz + az * 12.6, ang + Math.PI, POSE.Field); // keeper
      add(cx - ax * 12.8, cz - az * 12.8, ang, POSE.Walk); // umpire
      for (const e of [10.06, -10.06]) { pb.at(cx + ax * e, y, cz + az * e, ang + Math.PI / 2); M.stumps(pb); }
      pb.at(cx + az * 6 + ax * 14, y, cz - ax * 6 + az * 14, ang + 0.6); M.kitBag(pb, [0x1f3a6a, 0x7a1f1f, 0x2a2a2e][mi % 3]);
      for (let k = 0; k < 7; k++) {
        const fa = ang + 0.5 + (k / 7) * Math.PI * 2 + (rng() - 0.5) * 0.5, fr = 15 + rng() * 17;
        const fx = cx + ax * 9 + Math.sin(fa) * fr, fz = cz + az * 9 + Math.cos(fa) * fr;
        if (!inside(fx, fz)) continue;
        add(fx, fz, Math.atan2(cx + ax * 9 - fx, cz + az * 9 - fz), rng() < 0.7 ? POSE.Field : POSE.Walk);
      }
      mi++; bump('matches'); mark('cricket', cx, cz);
    }
  }
  // ---- the bazaar: hawkers in rows along the kerb of every market street, barrows parked at the road edge
  if (kit && clutter && ctx.params.get('ppl') !== 'nomarket') { const t = performance.now(); placeBazaar(); out.marketMs = performance.now() - t; } // ?ppl=nomarket: timing / A-B test hook

  function placeBazaar(): void {
    const K = kit!, C = clutter!;
    const rb = ctx.rng('people-bazaar');
    const low = ctx.quality === 'low';
    const SHOPPER: Kind[] = ['sari', 'sari', 'salwar', 'salwar', 'burqa', 'kurta_m', 'casual_m', 'office_m', 'elder_m', 'office_f', 'sari'];
    const SELLER: Kind[] = ['vendor_m', 'vendor_m', 'worker_m', 'kurta_m', 'elder_m'];
    const SELLER_GROUND: Kind[] = ['sari', 'sari', 'vendor_m', 'kurta_m', 'elder_m', 'sari'];
    const stops = ((ctx.api.roads?.busStops ?? []) as { x: number; z: number }[]);
    const q: LanePos = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
    const any = <T,>(a: T[]): T => a[Math.floor(rb() * a.length)];
    // weights: [produce cart, cloth, ground spread, plastic ware, crates, garment rack, flowers, sacks]
    const THEME = [[9, 1, 6, 1, 5, 0.5, 2, 2], [1.5, 8, 1, 2, 0.5, 6, 0.5, 1], [3, 2, 2, 5, 3, 2, 1, 6], [4, 3, 3, 2, 2, 2, 1.5, 2]];
    const choose = (theme: number, wide: boolean): KitItem => {
      const w = THEME[theme];
      if (!wide) {
        // a narrow footpath only takes the slim things
        const r = rb() * (w[2] + w[4] + w[5] + w[6] * 0.6 + w[7]);
        if (r < w[2]) return K.ground[6 + Math.floor(rb() * (K.ground.length - 6))];
        if (r < w[2] + w[4]) return any(K.crates);
        if (r < w[2] + w[4] + w[5]) return any(K.rack);
        if (r < w[2] + w[4] + w[5] + w[6] * 0.6) return any(K.flowers);
        return any(K.sacks);
      }
      let r = rb() * w.reduce((a, b) => a + b, 0);
      const sets = [K.cart, K.cloth, K.ground, K.ware, K.crates, K.rack, K.flowers, K.sacks];
      for (let i = 0; i < sets.length; i++) { r -= w[i]; if (r <= 0) return any(sets[i]); }
      return any(K.cart);
    };

    /** one stall standing on the footpath against the kerb at distance c along the lane; false if there is no room */
    const tryItem = (lane: Lane, c: number, it: KitItem, sw: number, lead: boolean): boolean => {
      const hw = it.w / 2;
      if (nav.okAt(lane, c - hw) !== 1 || nav.okAt(lane, c) !== 1 || nav.okAt(lane, c + hw) !== 1) return false;
      const p = nav.at(lane, c, -sw / 2 + 0.12 + it.d / 2, q);
      const px = p.x, pz = p.z, dx = p.dx, dz = p.dz;
      const ox = dz * lane.side, oz = -dx * lane.side; // away from the road
      if (!free(px, pz, hw + 0.25)) return false;
      if (ctx.collision.blocked(px, pz, Math.min(0.45, hw))) return false; // bollards, sign posts, railings, bins
      for (const sgn of [-1, 1]) {
        const ex = px + dx * sgn * hw, ez = pz + dz * sgn * hw;
        if (city.onRoad(ex - ox * it.d / 2, ez - oz * it.d / 2, 0.02)) return false;
        if (ctx.collision.blocked(ex - dx * sgn * 0.4, ez - dz * sgn * 0.4, 0.4)) return false;
      }
      // the shops keep a metre for their own displays, and walkers need it to pass: no wall within 1.1 m behind,
      // anywhere along the lane cells this stall touches
      if (city.buildingAt(px + ox * (it.d / 2 + 1.1), pz + oz * (it.d / 2 + 1.1))) return false;
      if (!insideClear(lane, c - hw - 0.7, c + hw + 0.7, -sw / 2 + 0.12 + it.d + 0.8)) return false;
      const hd = Math.atan2(-ox, -oz); // goods face the road, the seller keeps to the footpath
      const cs = Math.cos(hd), sn = Math.sin(hd);
      const W = (lx: number, lz: number): Vec2 => [px + lx * cs + lz * sn, pz - lx * sn + lz * cs];
      C.add(it.t, px, lane.y, pz, hd, it.far, 0.84 + rb() * 0.22);
      const nc = Math.max(1, Math.round(it.w / 0.85)), cr = Math.min(0.45, it.d / 2 + 0.04);
      for (let k = 0; k < nc; k++) { const a = W((k - (nc - 1) / 2) * (it.w - cr * 2) / Math.max(1, nc - 1), 0); ctx.collision.addCircle(a[0], a[1], cr, 'prop'); }
      taken.push(px, pz, hw + 0.1);
      out.items.push(px, pz, hd, it.w, it.d, 0);
      nav.occupy(lane, c - hw - 0.8, c + hw + 0.8);
      const inner = -sw / 2 + 0.12 + it.d;
      let lo = inner + 0.32;
      const thr = rb() * 0.7;
      // one seller can mind two stalls standing side by side
      if (it.vendor && (lead || rb() < 0.3)) {
        const a = it.squat ? W(-hw - 0.26, -0.02) : W(-hw - 0.33, -0.08);
        if (!city.buildingAt(a[0], a[1]) && !city.onRoad(a[0], a[1], 0.12)) {
          person(it.squat ? SELLER_GROUND : SELLER, a[0], lane.y, a[1], hd + (it.squat ? 0.9 : 1.15), it.squat ? POSE.Squat : POSE.Work, CAT.BAZAAR, thr, F_NOUMB | F_BLOB | F_DODGE, CARRY);
          bump('bazaarSellers');
          if ((out.counts.bazaarSellers & 3) === 0) out.vendors.push(px, pz);
        }
      } else if (!it.vendor && rb() < 0.4) {
        // a porter taking the weight off his feet by the load
        const a = W(hw + 0.3, -0.05);
        if (!city.buildingAt(a[0], a[1]) && !city.onRoad(a[0], a[1], 0.12)) { person(['worker_m'], a[0], lane.y, a[1], hd - 1.2, rb() < 0.6 ? POSE.Squat : POSE.Talk, CAT.BAZAAR, thr, F_NOUMB | F_BLOB | F_DODGE, CARRY); bump('bazaarSellers'); }
      }
      // shoppers: on a wide footpath they stand behind the goods, on a narrow one at the end of the row
      const room = sw >= 2.4;
      const r = rb();
      const ns = it.vendor ? (room ? (r < 0.16 ? 1 : r < 0.22 ? 2 : 0) : r < 0.1 ? 1 : 0) : 0;
      for (let k = 0; k < ns; k++) {
        const a = room ? W((rb() - 0.5) * it.w * 0.55 + (k ? 0.5 : 0), -it.d / 2 - 0.36) : W(hw + 0.36, -0.03);
        if (city.buildingAt(a[0], a[1]) || city.onRoad(a[0], a[1], 0.12)) continue;
        const bag = rb() < 0.5 ? bit(A.HANDBAG) : 0;
        person(SHOPPER, a[0], lane.y, a[1], (room ? hd : hd - Math.PI / 2) + (rb() - 0.5) * 0.7, rb() < 0.45 ? POSE.Talk : POSE.Walk, CAT.BAZAAR, Math.max(thr, 0.12 + rb() * 0.85), F_DODGE | F_BLOB, bit(A.LUGGAGE) | bit(A.BACKPACK), bag);
        bump('bazaarShoppers');
        if (room) lo = inner + 0.8;
      }
      keepInside(lane, c - hw - 0.7, c + hw + 0.7, lo);
      bump('bazaarStalls');
      return true;
    };

    for (const e of city.edges) {
      if (!nav.hasWalk(e) || e.len < 18) continue;
      const m = e.pts[e.pts.length >> 1], ea = e.pts[0], eb = e.pts[e.pts.length - 1];
      if (!nav.bazaarAt(m[0], m[1]) && !nav.bazaarAt(ea[0], ea[1]) && !nav.bazaarAt(eb[0], eb[1])) continue;
      const sw = city.sidewalkWidth(e), wide = sw >= 2.4;
      const theme = Math.floor(hash01(e.id, 311) * 4);
      for (const side of [1, -1]) {
        const lane = nav.lane(nav.laneId(e.id, side));
        if (!lane || lane.d1 - lane.d0 < 16) continue;
        // a loaded barrow left at the road edge, where the kerb lane is wide enough to pass it
        if ((e.kind === 'secondary' || e.kind === 'primary') && city.laneCount(e) >= 2 && city.laneWidth(e) >= 3.55) {
          const it0 = K.roadCart;
          let c = lane.d0 + 16 + rb() * 50;
          for (; c < lane.d1 - 16; c += (low ? 120 : 62) + rb() * 70) {
            const it = any(it0), hw = it.w / 2;
            if (nav.okAt(lane, c - hw) !== 1 || nav.okAt(lane, c) !== 1 || nav.okAt(lane, c + hw) !== 1) continue;
            const p = nav.at(lane, c, -sw / 2 - 0.12 - it.d / 2, q);
            const px = p.x, pz = p.z, dx = p.dx, dz = p.dz;
            if (!nav.bazaarAt(px, pz) || !free(px, pz, hw + 0.6)) continue;
            if (stops.some((b) => Math.hypot(b.x - px, b.z - pz) < 18)) continue;
            let clear = true;
            for (const t of [-1, -0.33, 0.33, 1]) if (ctx.collision.blocked(px + dx * t * hw, pz + dz * t * hw, 0.75) || city.buildingAt(px + dx * t * hw, pz + dz * t * hw)) clear = false;
            // nothing but this one carriageway anywhere near (no side street opening onto it)
            const other = city.nearestEdge(px, pz, 14, (o) => o !== e);
            if (!clear || (other && other.dist < other.edge.width / 2 + 2.5)) continue;
            const ox = dz * lane.side, oz = -dx * lane.side;
            const hd = Math.atan2(-ox, -oz) + (rb() < 0.5 ? Math.PI : 0);
            C.add(it.t, px, nav.roadY, pz, hd, true, 0.84 + rb() * 0.2);
            for (const lx of [-0.8, 0, 0.8]) ctx.collision.addCircle(px + lx * Math.cos(hd), pz - lx * Math.sin(hd), 0.42, 'prop');
            taken.push(px, pz, hw + 0.3);
            out.items.push(px, pz, hd, it.w, it.d, 1);
            nav.occupy(lane, c - hw - 1.2, c + hw + 1.2);
            bump('barrows');
          }
        }
        // how full this kerb is: the main streets are lined both sides, lanes have a busy side and a quiet one
        const busy = (wide ? 1 : hash01(e.id, 17 + side) < 0.55 ? 0.8 : 0.45) * (low ? 0.55 : 1);
        let d = lane.d0 + 3 + rb() * 4;
        while (d < lane.d1 - 5) {
          nav.at(lane, d, 0, q);
          if (!nav.bazaarAt(q.x, q.z)) { d += 12; continue; }
          const r = rb();
          const want = wide ? (r < 0.15 ? 2 : r < 0.6 ? 3 : 4) : r < 0.5 ? 1 : 2;
          let made = 0;
          for (let k = 0; k < want; k++) {
            const it = choose(theme, wide);
            const c = d + it.w / 2;
            if (c + it.w / 2 > lane.d1 - 3.5) break;
            if (tryItem(lane, c, it, sw, made === 0)) { d = c + it.w / 2 + 0.7; made++; } else { d += 1.6; if (made) break; }
          }
          // always a clear stretch of kerb before the next group (somewhere to hail a taxi from)
          d += (2.6 + rb() * 3.2) / busy;
        }
      }
    }
  }
  return out;
}
