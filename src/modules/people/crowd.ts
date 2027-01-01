// The walking crowd round the player, and the taxi passengers (who are crowd members with a script).
// Struct-of-arrays, no allocation per frame. People follow footpath lanes (nav.ts), turn corners and cross at
// junctions when the signal and the traffic allow, jaywalk now and then, and get out of the way of vehicles.
import type { GameContext } from '../../core/types';
import type { DynEntity } from '../../core/dynamics';
import { angleDiff } from '../../core/geom';
import { K_PATH, K_SIDEWALK, Nav, STEP, Z_BAZAAR, Z_MIXED, Z_OFFICE, Z_PROM, Z_QUIET, Z_STATION, type Lane, type LanePos } from './nav';
import type { FigureRenderer } from './render';
import { curve, type View } from './view';
import { BRIGHT_BAGS, makeLook, newLook, pickKind, type Kind } from './looks';
import { A, bit, STRIDE } from './figure';

const MAXC = 300, MAXPASS = 24, CAP = MAXC + MAXPASS;
const ST_WALK = 0, ST_LINK = 1, ST_WAIT = 2, ST_CROSS = 3, ST_FREE = 5, ST_HOLD = 6, ST_HIDDEN = 7, ST_JAY = 8;
const F_PASS = 1, F_UMB = 2, F_JAY = 4;
const TAXI_HW = 0.92, TAXI_HL = 2.15;

export type PassengerState = 'waiting' | 'hailing' | 'walking' | 'boarding' | 'riding' | 'alighting' | 'gone';
export interface Passenger {
  readonly id: number;
  readonly position: { x: number; z: number };
  state: PassengerState;
  setState(s: PassengerState): void;
  walkTo(x: number, z: number, onArrive?: () => void): void;
  lookAt(x: number, z: number): void;
  remove(): void;
}

const D_OFFICE = [0, 0.08, 5, 0.08, 7, 0.35, 9, 1, 11, 0.9, 13, 0.8, 15, 0.7, 17.5, 1, 20, 0.85, 22, 0.4, 24, 0.1];
const D_BAZAAR = [0, 0.07, 6, 0.1, 9, 0.7, 11, 1, 14, 0.85, 18, 1, 21, 0.8, 23, 0.3, 24, 0.08];
const D_PROM = [0, 0.16, 4, 0.05, 6, 0.5, 8, 0.45, 11, 0.2, 15, 0.25, 17, 0.7, 18.5, 1, 21, 1, 23, 0.5, 24, 0.18];
const D_GEN = [0, 0.07, 5, 0.05, 8, 0.5, 10, 0.6, 13, 0.55, 17, 0.65, 20, 0.6, 22, 0.3, 24, 0.09];

/** how busy a kind of place is at an hour, 0..1 */
export function zoneDensity(zone: number, hour: number): number {
  switch (zone) {
    case Z_QUIET: return 0.28 * curve(D_GEN, hour);
    case Z_MIXED: return 0.6 * curve(D_GEN, hour);
    case Z_OFFICE: return 0.88 * curve(D_OFFICE, hour);
    case Z_BAZAAR: return curve(D_BAZAAR, hour);
    case Z_STATION: return curve(D_OFFICE, hour);
    case Z_PROM: return 0.95 * curve(D_PROM, hour);
  }
  return 0.3;
}
const MIX_OF = [0, 0, 1, 2, 4, 3];

export class Crowd {
  readonly nav: Nav;
  private ctx: GameContext;
  private view: View;
  private rng: () => number;
  private N: number;
  density = 1;
  private densEma = 0.5;
  /** how much of the pavement around the camera is market street, 0..1: the crowd draws in closer there */
  private bazEma = 0;
  private packK: number;
  private live = 0;
  private frame = 0;
  private fillT = 3;

  alive = new Uint8Array(CAP);
  private st = new Uint8Array(CAP);
  private flags = new Uint8Array(CAP);
  private lane = new Int32Array(CAP);
  private d = new Float32Array(CAP);
  private dir = new Int8Array(CAP);
  private lat = new Float32Array(CAP);
  private latT = new Float32Array(CAP);
  private seg = new Int16Array(CAP);
  private port = new Int32Array(CAP);
  private from = new Int32Array(CAP);
  private hops = new Uint8Array(CAP);
  private jl = new Int32Array(CAP);
  private jd = new Float32Array(CAP);
  private nx = new Float32Array(CAP);
  private nz = new Float32Array(CAP);
  x = new Float32Array(CAP);
  z = new Float32Array(CAP);
  private y = new Float32Array(CAP);
  private hd = new Float32Array(CAP);
  private tx = new Float32Array(CAP);
  private tz = new Float32Array(CAP);
  private trav = new Float32Array(CAP);
  private wait = new Float32Array(CAP);
  private waitMax = new Float32Array(CAP);
  private spd = new Float32Array(CAP);
  private hurry = new Float32Array(CAP);
  private dispX = new Float32Array(CAP);
  private dispZ = new Float32Array(CAP);
  private dodge = new Float32Array(CAP);
  private dvx = new Float32Array(CAP);
  private dvz = new Float32Array(CAP);
  private stand = new Float32Array(CAP);
  private faceX = new Float32Array(CAP);
  private faceZ = new Float32Array(CAP);
  private arm = new Float32Array(CAP);
  private armT = new Float32Array(CAP);
  private armHold = new Float32Array(CAP);
  private gait = new Float32Array(CAP);
  private phase = new Float32Array(CAP);
  private react = new Float32Array(CAP);
  private jayT = new Float32Array(CAP);
  private grp = new Uint8Array(CAP);
  private sx = new Float32Array(CAP);
  private sy = new Float32Array(CAP);
  private sz = new Float32Array(CAP);
  private skin = new Float32Array(CAP);
  private hair = new Float32Array(CAP);
  private top = new Float32Array(CAP);
  private bottom = new Float32Array(CAP);
  private shoe = new Float32Array(CAP);
  private accent = new Float32Array(CAP);
  private bits = new Float32Array(CAP);
  private bag = new Float32Array(CAP);
  private strideK = new Float32Array(CAP);
  private dyn: (DynEntity | null)[] = new Array(CAP).fill(null);
  private pass: (PassengerImpl | null)[] = new Array(CAP).fill(null);

  private pos: LanePos = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  private pos2: LanePos = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  private outD = { d: 0 };
  private look = newLook();
  private q: DynEntity[] = [];
  private passId = 1;
  /** people dodging the taxi this frame (for sound) */
  shouts = 0;
  shoutX = 0; shoutZ = 0;
  /** people within earshot of the camera (for the murmur) */
  nearCount = 0;
  private hornT = 0; private hornX = 0; private hornZ = 0; private hornPlayer = false;

  constructor(ctx: GameContext, nav: Nav, view: View) {
    this.ctx = ctx; this.nav = nav; this.view = view;
    this.rng = ctx.rng('people-crowd');
    this.N = ctx.quality === 'high' ? 260 : ctx.quality === 'medium' ? 160 : 70;
    this.packK = ctx.params.get('ppl') === 'nomarket' ? 0 : ctx.quality === 'high' ? 1 : ctx.quality === 'medium' ? 0.8 : 0.4;
    ctx.events.on('horn', (e) => { this.hornT = 0.001; this.hornX = e.x; this.hornZ = e.z; this.hornPlayer = e.source === 'player'; });
  }

  count(): number { return this.live; }
  target(): number { return Math.round(this.N * this.density * Math.min(1, Math.max(0.16, this.densEma * 1.55))); }

  // ------------------------------------------------------------------ spawning

  private freeSlot(): number {
    for (let i = 0; i < MAXC; i++) if (!this.alive[i]) return i;
    return -1;
  }

  private applyLook(i: number, kind: Kind): void {
    const L = makeLook(this.look, kind, this.rng);
    this.grp[i] = L.grp; this.sx[i] = L.sx; this.sy[i] = L.sy; this.sz[i] = L.sz;
    this.skin[i] = L.skin; this.hair[i] = L.hair; this.top[i] = L.top; this.bottom[i] = L.bottom; this.shoe[i] = L.shoe;
    this.accent[i] = L.accent; this.bits[i] = L.bits; this.bag[i] = L.bag; this.strideK[i] = L.strideK; this.spd[i] = L.speed;
  }

  private reset(i: number): void {
    this.alive[i] = 1; this.flags[i] = 0; this.hops[i] = 0;
    this.dispX[i] = this.dispZ[i] = 0; this.dodge[i] = 0; this.stand[i] = 0; this.hurry[i] = 0;
    this.arm[i] = this.armT[i] = 0; this.armHold[i] = 0; this.gait[i] = 0; this.phase[i] = this.rng() * 6.28;
    this.react[i] = 0.5 + this.rng() * 0.4; this.jayT[i] = 4 + this.rng() * 70; this.seg[i] = 0; this.trav[i] = 0; this.wait[i] = 0;
    this.pass[i] = null;
  }

  private spawnOn(lane: Lane, d: number): number {
    const i = this.freeSlot();
    if (i < 0) return -1;
    const r = this.rng;
    this.reset(i);
    this.applyLook(i, pickKind(MIX_OF[lane.zone], r, this.view.hour));
    if (r() < 0.62) this.flags[i] |= F_UMB;
    if (r() < 0.3) this.flags[i] |= F_JAY;
    this.st[i] = ST_WALK; this.lane[i] = lane.id; this.d[i] = d; this.dir[i] = r() < 0.5 ? 1 : -1;
    // keep left on the footpath, loosely
    this.lat[i] = this.latT[i] = (r() * 2 - 1) * lane.half;
    if (lane.squeeze || lane.lo) {
      const k = Math.round(d / STEP);
      const hi = lane.squeeze ? lane.squeeze[k] : 9, lo = lane.lo ? lane.lo[k] : -9;
      if (hi < this.lat[i]) this.lat[i] = Math.max(hi, -lane.half - 0.25); else if (lo > this.lat[i] && lo < hi) this.lat[i] = Math.min(lo, lane.half + 0.25);
    }
    const p = this.nav.at(lane, d, this.lat[i], this.pos);
    this.seg[i] = p.seg;
    this.nx[i] = this.x[i] = p.x; this.nz[i] = this.z[i] = p.z; this.y[i] = lane.y;
    this.hd[i] = Math.atan2(p.dx * this.dir[i], p.dz * this.dir[i]);
    this.gait[i] = 0.45 + 0.42 * this.spd[i] / this.sz[i];
    this.live++;
    return i;
  }

  private trySpawn(initial: boolean): void {
    const r = this.rng, v = this.view;
    const ang = r() * Math.PI * 2;
    // in the bazaar the same number of people keep closer to the camera: a packed street rather than a wide thin one
    const pack = this.bazEma * this.packK;
    const rad = initial ? 5 + Math.sqrt(r()) * (135 - 50 * pack) : 42 + Math.sqrt(r()) * (100 - 40 * pack);
    const px = v.focusX + Math.sin(ang) * rad, pz = v.focusZ + Math.cos(ang) * rad;
    if (!initial && rad < 96 && v.inView(px, pz)) return;
    let lane: Lane | null = null;
    if (r() < 0.3) lane = this.nav.randomExtra(px, pz, r(), this.outD);
    if (!lane) lane = this.nav.nearestSidewalk(px, pz, 38, this.outD, r() < 0.5 ? 1 : -1);
    if (!lane) { this.densEma += (0.05 - this.densEma) * 0.01; return; }
    const dens = zoneDensity(lane.zone, v.hour);
    this.densEma += (dens - this.densEma) * 0.03;
    this.bazEma += ((lane.zone === Z_BAZAAR ? 1 : 0) - this.bazEma) * 0.03;
    if (r() > dens * 1.15) return;
    const p = this.nav.at(lane, this.outD.d, 0, this.pos);
    const fd = Math.hypot(p.x - v.focusX, p.z - v.focusZ);
    if (fd > 150 - 45 * pack || (!initial && fd < 40)) return;
    if (!initial && fd < 96 && v.inView(p.x, p.z)) return;
    this.spawnOn(lane, this.outD.d);
  }

  private kill(i: number): void {
    if (!this.alive[i]) return;
    this.alive[i] = 0;
    if (this.dyn[i]) { this.ctx.dynamics.remove(this.dyn[i]!); this.dyn[i] = null; }
    const p = this.pass[i];
    if (p) { p.slot = -1; p.state = 'gone'; this.pass[i] = null; }
    if (i < MAXC) this.live--;
  }

  // ------------------------------------------------------------------ junction decisions

  private enter(i: number, port: number): void {
    const lane = this.nav.portLane(port);
    if (!lane) { this.kill(i); return; }
    const end = port & 1;
    this.lane[i] = lane.id; this.d[i] = end ? lane.d1 : lane.d0; this.dir[i] = end ? -1 : 1; this.seg[i] = end ? lane.pts.length - 2 : 0;
    this.st[i] = ST_WALK;
    const lim = lane.half;
    if (this.lat[i] > lim) this.lat[i] = lim; else if (this.lat[i] < -lim) this.lat[i] = -lim;
    this.latT[i] = (this.rng() * 2 - 1) * lim;
  }

  private portTarget(i: number, port: number): boolean {
    const lane = this.nav.portLane(port);
    if (!lane) return false;
    const lim = lane.half;
    const lat = Math.max(-lim, Math.min(lim, this.lat[i]));
    const p = this.nav.at(lane, port & 1 ? lane.d1 : lane.d0, lat, this.pos2);
    this.tx[i] = p.x; this.tz[i] = p.z;
    return true;
  }

  private goLink(i: number, port: number): void {
    if (!this.portTarget(i, port)) { this.kill(i); return; }
    this.st[i] = ST_LINK; this.port[i] = port; this.trav[i] = 0;
  }

  private goCross(i: number, fromPort: number, port: number): void {
    if (!this.portTarget(i, port)) { this.kill(i); return; }
    this.st[i] = ST_WAIT; this.port[i] = port; this.from[i] = fromPort; this.trav[i] = 0;
    this.wait[i] = this.rng() * 0.3; this.waitMax[i] = 16 + this.rng() * 22;
    this.faceX[i] = this.tx[i]; this.faceZ[i] = this.tz[i];
  }

  /** how: 0 = walked up the lane to this port, 1 = just came round the corner, 2 = just crossed a road */
  private decide(i: number, port: number, how: number): void {
    const nav = this.nav, r = this.rng();
    const partner = nav.partner(port), opp = nav.opposite(port);
    this.hops[i]++;
    if (this.ctx.city.nodes[nav.portNode(port)].edges.length < 3) {
      // a plain bend in the road, not a junction: carry on round it (crossing here is rare)
      if (how === 0 && partner >= 0 && r < 0.96) return this.goLink(i, partner);
      if (how === 0 && opp >= 0 && r < 0.985) return this.goCross(i, port, opp);
      return this.enter(i, port);
    }
    if (how === 0) {
      if (partner >= 0 && r < 0.6) return this.goLink(i, partner);
      if (opp >= 0 && r < 0.87) return this.goCross(i, port, opp);
      if (partner >= 0) return this.goLink(i, partner);
      return this.enter(i, port);
    }
    if (how === 1) {
      if (this.hops[i] < 3 && opp >= 0 && r < 0.3) return this.goCross(i, port, opp);
      return this.enter(i, port);
    }
    if (this.hops[i] < 4 && partner >= 0 && r < 0.6) { this.hops[i] = 9; return this.goLink(i, partner); }
    this.enter(i, port);
  }

  /** true when no vehicle is about to cross the line a -> b */
  private gapClear(ax: number, az: number, bx: number, bz: number): boolean {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, half = Math.hypot(bx - ax, bz - az) / 2;
    const list = this.ctx.dynamics.query(mx, mz, half + 26, this.q);
    let sawPlayer = false;
    for (let k = 0; k < list.length; k++) {
      const e = list[k];
      if (e.kind === 'ped' || e.kind === 'animal') continue;
      if (e.kind === 'player') sawPlayer = true;
      if (!this.vehClear(e.x, e.z, e.heading, e.speed, e.radius, e.length / 2, mx, mz, half)) return false;
    }
    if (!sawPlayer) {
      const p = this.ctx.player;
      if (!this.vehClear(p.position.x, p.position.z, p.heading, p.speed, TAXI_HW, TAXI_HL, mx, mz, half)) return false;
    }
    return true;
  }

  private vehClear(vx: number, vz: number, vh: number, vs: number, hw: number, hl: number, mx: number, mz: number, half: number): boolean {
    const sp = Math.abs(vs), sg = vs >= 0 ? 1 : -1;
    const fx = Math.sin(vh) * sg, fz = Math.cos(vh) * sg;
    const rx = mx - vx, rz = mz - vz;
    const along = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx);
    if (lat > half + hw + 0.8) return true;
    if (sp < 0.8) return Math.abs(along) > hl + 0.8; // parked on the crossing
    return along < -(hl + 1) || along > sp * 3.4 + hl + 4;
  }

  // ------------------------------------------------------------------ per-person step

  private stepWalk(i: number, dt: number): void {
    const nav = this.nav, lane = nav.lane(this.lane[i]);
    if (!lane) { this.kill(i); return; }
    const v = this.spd[i] * (this.hurry[i] > 0 ? 1.7 : 1);
    const dir = this.dir[i];
    let d = this.d[i] + dir * v * dt;
    let lt = this.latT[i];
    if (lane.squeeze || lane.lo) {
      const k = Math.round((this.d[i] + dir * 1.2) / STEP);
      const hi = lane.squeeze ? lane.squeeze[k] : 9, lo = lane.lo ? lane.lo[k] : -9;
      if (hi < lt) lt = Math.max(hi, -lane.half - 0.25);
      else if (lo > lt) lt = lo < hi ? Math.min(lo, lane.half + 0.25) : lt;
    }
    this.lat[i] += (lt - this.lat[i]) * Math.min(1, dt * 1.6);
    // blocked footpath ahead (a building on the pavement line, another carriageway): turn back
    const ahead = d + dir * 2.5;
    if (ahead > lane.d0 && ahead < lane.d1 && lane.ok[Math.round(ahead / STEP)] === 0 && lane.ok[Math.round(d / STEP)] !== 0) {
      this.dir[i] = -dir as 1 | -1; d = this.d[i];
    }
    if (d >= lane.d1 || d <= lane.d0) {
      this.d[i] = d >= lane.d1 ? lane.d1 : lane.d0;
      const p = nav.at(lane, this.d[i], this.lat[i], this.pos, this.seg[i]);
      this.nx[i] = p.x; this.nz[i] = p.z;
      if (lane.kind !== K_SIDEWALK) { this.dir[i] = -dir as 1 | -1; return; }
      this.hops[i] = 0;
      this.decide(i, lane.id * 2 + (d >= lane.d1 ? 1 : 0), 0);
      return;
    }
    this.d[i] = d;
    const p = nav.at(lane, d, this.lat[i], this.pos, this.seg[i]);
    this.seg[i] = p.seg;
    this.nx[i] = p.x; this.nz[i] = p.z; this.y[i] = lane.y;
    if (lane.kind !== K_SIDEWALK && lane.ok[Math.round(d / STEP)] === 2) this.y[i] = nav.roadY;

    // a few cross mid-block when there is a gap, hand held out at the traffic
    if ((this.flags[i] & F_JAY) && lane.kind === K_SIDEWALK) {
      this.jayT[i] -= dt;
      if (this.jayT[i] <= 0) {
        this.jayT[i] = 6 + this.rng() * 14;
        const e = lane.edge!;
        const pl = this.ctx.player.position;
        const pd = Math.hypot(p.x - pl.x, p.z - pl.z);
        if (e.width <= 15 && pd > 14 && pd < 75 && d > lane.d0 + 6 && d < lane.d1 - 6) {
          const opp = nav.lane(lane.id ^ 1);
          if (opp && opp.d1 - opp.d0 > 2) {
            const od = Math.min(opp.d1, Math.max(opp.d0, (d / lane.len) * opp.len));
            if (nav.okAt(opp, od) === 1) {
              const q = nav.at(opp, od, (this.rng() * 2 - 1) * opp.half, this.pos2);
              if (Math.hypot(q.x - p.x, q.z - p.z) < e.width + 9 && this.gapClear(p.x, p.z, q.x, q.z)) {
                this.st[i] = ST_JAY; this.tx[i] = q.x; this.tz[i] = q.z; this.jl[i] = opp.id; this.jd[i] = od; this.trav[i] = 0;
                this.armT[i] = -1; this.armHold[i] = 1.6 + e.width * 0.12; this.jayT[i] = 40 + this.rng() * 80;
              }
            }
          }
        }
      }
    }
  }

  private stepTo(i: number, dt: number): void {
    const st = this.st[i];
    let v = this.spd[i] * (st === ST_CROSS || st === ST_JAY ? 1.22 : 1) * (this.hurry[i] > 0 ? 1.6 : 1);
    const pa = this.pass[i];
    if (pa && pa.state === 'boarding') {
      // aim for the rear door of the taxi (the left one unless they are standing on its right), wherever it is now
      const pl = this.ctx.player, h = pl.heading, ds = 1.28 * pa.door;
      this.tx[i] = pl.position.x + Math.cos(h) * ds - Math.sin(h) * 0.55;
      this.tz[i] = pl.position.z - Math.sin(h) * ds - Math.cos(h) * 0.55;
      v = Math.max(v, 1.7);
    }
    const dx = this.tx[i] - this.nx[i], dz = this.tz[i] - this.nz[i];
    const l = Math.hypot(dx, dz), stp = v * dt;
    if (st === ST_CROSS || st === ST_JAY || st === ST_FREE) {
      const nav = this.nav;
      if (st === ST_FREE) {
        if ((this.frame + i) % 6 === 0) this.y[i] = this.ctx.city.onRoad(this.nx[i], this.nz[i]) ? nav.roadY : nav.swY;
      } else {
        const k = Math.min(1, Math.min(l, this.trav[i]) / 0.45);
        this.y[i] = nav.swY + (nav.roadY - nav.swY) * k;
      }
    }
    if (l <= stp + 0.04) {
      this.nx[i] = this.tx[i]; this.nz[i] = this.tz[i];
      if (st === ST_LINK) this.decide(i, this.port[i], 1);
      else if (st === ST_CROSS) { this.y[i] = this.nav.swY; this.decide(i, this.port[i], 2); }
      else if (st === ST_JAY) {
        const lane = this.nav.lane(this.jl[i]);
        if (!lane) { this.kill(i); return; }
        this.lane[i] = lane.id; this.d[i] = this.jd[i]; this.seg[i] = 0; this.st[i] = ST_WALK; this.y[i] = lane.y;
        this.lat[i] = this.latT[i] = 0; this.armT[i] = 0;
        if (this.rng() < 0.5) this.dir[i] = -this.dir[i] as 1 | -1;
      } else if (pa) pa.arrived();
      return;
    }
    this.nx[i] += (dx / l) * stp; this.nz[i] += (dz / l) * stp; this.trav[i] += stp;
  }

  private stepWait(i: number, dt: number): void {
    this.wait[i] += dt;
    if ((this.frame + i) % 12 !== 0 || this.wait[i] < 0.5) return;
    const nav = this.nav, from = this.from[i];
    const node = nav.portNode(from), edge = nav.portEdge(from);
    if (this.ctx.signals.canWalkAcross(node, edge.id) && this.gapClear(this.nx[i], this.nz[i], this.tx[i], this.tz[i])) {
      this.st[i] = ST_CROSS; this.trav[i] = 0;
      return;
    }
    if (this.wait[i] > this.waitMax[i]) {
      // tired of waiting: go round the corner instead, or back the way they came
      const partner = nav.partner(from);
      this.hops[i] = 9;
      if (partner >= 0 && this.rng() < 0.6) this.goLink(i, partner); else this.enter(i, from);
    }
  }

  /** starts a dodge away from a vehicle if it is about to hit person i; returns true when one started */
  private threat(i: number, vx: number, vz: number, vh: number, vs: number, hw: number, hl: number, isPlayer: boolean, margin = 0.5): boolean {
    const sp = Math.abs(vs);
    if (sp < 0.9) return false;
    const sg = vs >= 0 ? 1 : -1;
    const fx = Math.sin(vh) * sg, fz = Math.cos(vh) * sg;
    const rx = this.x[i] - vx, rz = this.z[i] - vz;
    const along = rx * fx + rz * fz;
    if (along < -hl) return false;
    const lat = rx * fz - rz * fx; // > 0: person is left of the vehicle's path
    const reach = hw + margin;
    if (lat > reach || lat < -reach) return false;
    if ((along - hl) / sp > this.react[i]) return false;
    const city = this.ctx.city;
    let side = lat >= 0 ? 1 : -1;
    if (lat > -0.3 && lat < 0.3) {
      // dead ahead: jump towards whichever side their own footpath is
      const nl = (this.nx[i] - this.dispX[i] - vx) * fz - (this.nz[i] - this.dispZ[i] - vz) * fx;
      side = nl >= 0 ? 1 : -1;
    }
    let need = hw + 0.95 - lat * side;
    const SPEED = 4.8;
    let ex = this.x[i] + fz * side * need, ez = this.z[i] - fx * side * need;
    if (city.buildingAt(ex, ez) || !city.isLandExact(ex + fz * side * 0.4, ez - fx * side * 0.4)) {
      side = -side; need = hw + 0.95 - lat * side;
      ex = this.x[i] + fz * side * need; ez = this.z[i] - fx * side * need;
      if (city.buildingAt(ex, ez) || !city.isLandExact(ex + fz * side * 0.4, ez - fx * side * 0.4)) { side = -side; need = Math.max(0.2, hw + 0.45 - lat * side); }
    }
    this.dvx[i] = fz * side * SPEED; this.dvz[i] = -fx * side * SPEED;
    this.dodge[i] = need / SPEED;
    this.stand[i] = 0.9 + this.rng() * 0.9;
    this.faceX[i] = vx; this.faceZ[i] = vz;
    this.armT[i] = isPlayer ? 2 : 1.6; this.armHold[i] = this.dodge[i] + this.stand[i];
    if (isPlayer) {
      this.shouts++; this.shoutX = this.x[i]; this.shoutZ = this.z[i];
      this.ctx.events.emit('people:dodge', { x: this.x[i], z: this.z[i] });
    }
    return true;
  }

  update(dt: number): void {
    const ctx = this.ctx, v = this.view, nav = this.nav, city = ctx.city;
    this.frame++;
    this.shouts = 0;
    const pl = ctx.player, plx = pl.position.x, plz = pl.position.z, plh = pl.heading, pls = pl.speed;
    const pfx = Math.sin(plh), pfz = Math.cos(plh);

    // ---- population
    const target = this.target();
    if (this.fillT > 0) {
      this.fillT -= dt;
      for (let k = 0; k < 400 && this.live < target; k++) this.trySpawn(true);
    } else {
      for (let k = 0; k < 10 && this.live < target; k++) this.trySpawn(false);
    }
    // a fixed camera that jumps, or a teleported player, starts over
    let nearest = Infinity;

    // ---- horn: look round, and get off the road
    const horn = this.hornT > 0;
    if (horn) this.hornT = 0;

    let near = 0;
    const frame = this.frame;
    const far = 172 - 50 * this.bazEma * this.packK, far2 = far * far;
    v.lodK = 1 - 0.42 * this.bazEma * this.packK; // a packed street: more people, each a little plainer sooner
    for (let i = 0; i < CAP; i++) {
      if (!this.alive[i]) continue;
      const st = this.st[i];
      const fdx = this.x[i] - v.focusX, fdz = this.z[i] - v.focusZ;
      const fd2 = fdx * fdx + fdz * fdz;
      if (fd2 < nearest) nearest = fd2;
      const isPass = (this.flags[i] & F_PASS) !== 0;
      if (!isPass && (fd2 > far2 || (this.live > target + 6 && fd2 > 60 * 60 && (frame + i) % 90 === 0 && !v.inView(this.x[i], this.z[i])))) { this.kill(i); continue; }
      if (st === ST_HIDDEN) { this.x[i] = this.nx[i] = plx; this.z[i] = this.nz[i] = plz; continue; }
      const cdx = this.x[i] - v.cx, cdz = this.z[i] - v.cz;
      if (cdx * cdx + cdz * cdz < 22 * 22) near++;

      // far people tick at a quarter rate
      let sdt = dt;
      if (fd2 > 70 * 70 && !isPass) { if ((frame + i) & 3) continue; sdt = dt * 4; }

      const pdx = this.x[i] - plx, pdz = this.z[i] - plz;
      const pd2 = pdx * pdx + pdz * pdz;
      const boarding = isPass && this.pass[i]!.state === 'boarding';

      // ---- vehicles: the taxi first, then whatever traffic is registered nearby
      if (this.dodge[i] <= 0 && !boarding) {
        // someone hailing the taxi stands their ground unless it is really coming at them
        if (pd2 < 45 * 45) this.threat(i, plx, plz, plh, pls, TAXI_HW, TAXI_HL, true, isPass && st === ST_HOLD ? 0.1 : 0.5);
        if (this.dodge[i] <= 0 && pd2 < 50 * 50 && (st === ST_CROSS || st === ST_JAY || ((frame + i) & 7) === 0)) {
          const list = ctx.dynamics.query(this.x[i], this.z[i], 14, this.q, this.dyn[i] ?? undefined);
          for (let k = 0; k < list.length; k++) {
            const e = list[k];
            if (e.kind === 'ped' || e.kind === 'animal' || e.kind === 'player') continue;
            if (this.threat(i, e.x, e.z, e.heading, e.speed, e.radius, e.length / 2, false)) break;
          }
        }
      }
      if (horn) {
        const hx = this.x[i] - this.hornX, hz = this.z[i] - this.hornZ, h2 = hx * hx + hz * hz;
        if (h2 < 24 * 24 && this.dodge[i] <= 0) {
          const ahead = this.hornPlayer ? hx * pfx + hz * pfz : 1;
          if (st === ST_CROSS || st === ST_JAY) this.hurry[i] = 3;
          else if (ahead > -2 && h2 < 16 * 16 && this.stand[i] <= 0 && (st === ST_WALK || st === ST_WAIT)) {
            // glance at the horn and edge away from it
            const l = Math.sqrt(h2) || 1;
            const side = this.hornPlayer ? Math.sign(hx * pfz - hz * pfx) || 1 : 0;
            const ax = this.hornPlayer ? pfz * side : hx / l, az = this.hornPlayer ? -pfx * side : hz / l;
            if (!city.buildingAt(this.x[i] + ax * 0.9, this.z[i] + az * 0.9)) { this.dvx[i] = ax * 2.2; this.dvz[i] = az * 2.2; this.dodge[i] = l < 8 ? 0.3 : 0.12; }
            this.stand[i] = 0.7 + this.rng() * 0.8; this.faceX[i] = this.hornX; this.faceZ[i] = this.hornZ;
          }
        }
      }

      // ---- movement
      const ox = this.x[i], oz = this.z[i];
      if (this.hurry[i] > 0) this.hurry[i] -= sdt;
      if (this.dodge[i] > 0) {
        this.dodge[i] -= sdt;
        const nxp = this.dispX[i] + this.dvx[i] * sdt, nzp = this.dispZ[i] + this.dvz[i] * sdt;
        if (!city.buildingAt(this.nx[i] + nxp, this.nz[i] + nzp) && city.isLandExact(this.nx[i] + nxp * 1.25, this.nz[i] + nzp * 1.25)) { this.dispX[i] = nxp; this.dispZ[i] = nzp; } else this.dodge[i] = 0;
      } else if (this.stand[i] > 0) {
        this.stand[i] -= sdt;
      } else {
        switch (st) {
          case ST_WALK: this.stepWalk(i, sdt); break;
          case ST_LINK: case ST_CROSS: case ST_JAY: case ST_FREE: this.stepTo(i, sdt); break;
          case ST_WAIT: this.stepWait(i, sdt); break;
        }
        if (!this.alive[i]) continue;
        // drift back onto the line after a dodge
        const dl = Math.hypot(this.dispX[i], this.dispZ[i]);
        if (dl > 0.001) {
          const k = Math.max(0, dl - 1.1 * sdt) / dl;
          this.dispX[i] *= k; this.dispZ[i] *= k;
        }
      }
      let x = this.nx[i] + this.dispX[i], z = this.nz[i] + this.dispZ[i];

      // ---- the taxi is solid: nobody is ever inside it
      if (pd2 < 36 && !boarding && this.st[i] !== ST_HIDDEN) {
        const rx = x - plx, rz = z - plz;
        const lz = rx * pfx + rz * pfz, lx = rx * pfz - rz * pfx;
        const hw = TAXI_HW + 0.34, hl = TAXI_HL + 0.34;
        if (lx > -hw && lx < hw && lz > -hl && lz < hl) {
          const push = (lx >= 0 ? hw : -hw) - lx;
          this.dispX[i] += pfz * push; this.dispZ[i] -= pfx * push;
          x = this.nx[i] + this.dispX[i]; z = this.nz[i] + this.dispZ[i];
        }
      }
      this.x[i] = x; this.z[i] = z;

      // ---- animation from what actually happened: phase advances with distance covered, so feet do not slide
      const mx = x - ox, mz = z - oz;
      const moved = Math.hypot(mx, mz);
      const speed = moved / sdt;
      const s = this.sz[i];
      let g = 0;
      if (speed > 0.12) {
        g = Math.min(1.9, (0.45 + 0.42 * speed / s) * this.strideK[i]);
        this.phase[i] = (this.phase[i] + (moved / (STRIDE * g * s)) * 6.2831853) % 6283.1853;
      }
      this.gait[i] += (g - this.gait[i]) * Math.min(1, sdt * (g > this.gait[i] ? 7 : 5));
      let want = this.hd[i];
      if (this.dodge[i] > 0) want = Math.atan2(this.faceX[i] - x, this.faceZ[i] - z); // backing away, eyes on the car
      else if (speed > 0.25) want = Math.atan2(mx, mz);
      else if (this.stand[i] > 0 || this.st[i] === ST_WAIT) want = Math.atan2(this.faceX[i] - x, this.faceZ[i] - z);
      else if (isPass && this.pass[i]) want = this.pass[i]!.facing(x, z, want); // the passenger may have been released earlier this frame
      this.hd[i] += angleDiff(want, this.hd[i]) * Math.min(1, sdt * 7);
      if (this.dodge[i] > 0 && this.gait[i] > 0.6) this.gait[i] = 0.6; // quick shuffle, not a stride

      // arm: raised while startled / hailing / held out, easing back down
      if (this.armHold[i] > 0) { this.armHold[i] -= sdt; if (this.armHold[i] <= 0 && !isPass) this.armT[i] = 0; }
      const at = this.armT[i], ac = this.arm[i];
      if (at !== ac) {
        // go through zero when changing between the held-out and raised poses
        const goal = (at < 0 && ac > 0) || (at > 0 && ac < 0) ? 0 : at;
        const stepA = sdt * 5;
        this.arm[i] = Math.abs(goal - ac) <= stepA ? goal : ac + Math.sign(goal - ac) * stepA;
      }

      // ---- shared registry, so traffic brakes for people near the player
      if (this.st[i] === ST_HIDDEN) {
        // hidden this frame (e.g. a passenger who just boarded): must not leave a phantom pedestrian behind
        if (this.dyn[i]) { ctx.dynamics.remove(this.dyn[i]!); this.dyn[i] = null; }
      } else if (pd2 < 45 * 45) {
        let e = this.dyn[i];
        if (!e) { e = this.dyn[i] = ctx.dynamics.add('ped', 0.3, 0); e.data = i; }
        e.x = x; e.z = z; e.heading = this.hd[i]; e.speed = speed;
      } else if (this.dyn[i] && pd2 > 52 * 52) { ctx.dynamics.remove(this.dyn[i]!); this.dyn[i] = null; }
    }
    this.nearCount = near;
    // nobody anywhere near (teleport, or a fixed camera somewhere new): fill the area at once
    if (this.live < target * 0.5 && nearest > 150 * 150) this.fillT = 0.5;
  }

  draw(fr: FigureRenderer, rain: number): void {
    const v = this.view;
    const umb = rain > 0.3 ? bit(A.UMBRELLA) : 0;
    for (let i = 0; i < CAP; i++) {
      if (!this.alive[i] || this.st[i] === ST_HIDDEN) continue;
      const x = this.x[i], z = this.z[i];
      const lod = v.lod(x, z);
      if (lod < 0) continue;
      const bits = this.bits[i] + ((this.flags[i] & F_UMB) && !(this.bits[i] & bit(A.TRAY)) ? umb : 0);
      fr.add(this.grp[i], lod, x, this.y[i], z, this.hd[i], this.sx[i], this.sy[i], this.sz[i], this.phase[i], 0, this.gait[i], this.arm[i],
        this.skin[i], this.hair[i], this.top[i], this.bottom[i], this.shoe[i], this.accent[i], bits, this.bag[i]);
      fr.addBlob(x, this.y[i] + 0.015, z, 0.78 * this.sx[i]);
    }
  }

  /** test hook: where everyone is and whether anyone is somewhere they should not be */
  audit(): Record<string, any> {
    const city = this.ctx.city, pl = this.ctx.player.position;
    const o = { total: 0, inBuilding: 0, onRoad: 0, crossing: 0, waiting: 0, inSea: 0, near45: 0, registered: 0, inTaxi: 0, passengers: 0, dodging: 0, bad: [] as number[][] };
    const h = this.ctx.player.heading, hx = Math.sin(h), hz = Math.cos(h);
    for (let i = 0; i < CAP; i++) {
      if (!this.alive[i] || this.st[i] === ST_HIDDEN) continue;
      o.total++;
      if (i >= MAXC) o.passengers++;
      const x = this.x[i], z = this.z[i], st = this.st[i];
      const ln = this.nav.lane(this.lane[i]);
      const pathX = !!ln && ln.kind === K_PATH && st === ST_WALK && this.nav.okAt(ln, this.d[i]) === 2;
      if (city.buildingAt(x, z)) { o.inBuilding++; if (o.bad.length < 12) o.bad.push([1, st, ln ? ln.kind : -1, Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(this.lat[i] * 10) / 10]); }
      if (!city.isLandExact(x, z)) o.inSea++;
      if (st === ST_CROSS || st === ST_JAY || pathX) o.crossing++;
      else if (st === ST_WAIT) o.waiting++;
      else if (this.dodge[i] <= 0 && Math.hypot(this.dispX[i], this.dispZ[i]) < 0.05 && city.onRoad(x, z, -0.25)) { o.onRoad++; if (o.bad.length < 12) o.bad.push([2, st, ln ? ln.kind : -1, Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(this.lat[i] * 10) / 10, ln && ln.edge ? ln.edge.id : -1]); }
      if (this.dodge[i] > 0) o.dodging++;
      const rx = x - pl.x, rz = z - pl.z;
      if (rx * rx + rz * rz < 45 * 45) o.near45++;
      if (this.dyn[i]) o.registered++;
      const lz = rx * hx + rz * hz, lx = rx * hz - rz * hx;
      if (Math.abs(lx) < TAXI_HW && Math.abs(lz) < TAXI_HL) o.inTaxi++;
    }
    return o;
  }
  positions(): number[] {
    const out: number[] = [];
    for (let i = 0; i < MAXC; i++) if (this.alive[i]) out.push(i, Math.round(this.x[i] * 100) / 100, Math.round(this.z[i] * 100) / 100, this.st[i]);
    return out;
  }

  // ------------------------------------------------------------------ passengers

  spawnPassenger(x: number, z: number, seed?: number): Passenger {
    let i = -1;
    for (let k = MAXC; k < CAP; k++) if (!this.alive[k]) { i = k; break; }
    if (i < 0) {
      // out of slots: recycle the oldest passenger that has finished
      for (let k = MAXC; k < CAP; k++) if (this.pass[k] === null || this.pass[k]!.state === 'gone') { this.kill(k); i = k; break; }
      if (i < 0) { i = MAXC; this.kill(i); }
    }
    this.reset(i);
    this.flags[i] = F_PASS;
    // a private random stream so the same seed gives the same person
    let sd = (seed ?? Math.floor(this.rng() * 1e9)) | 0;
    const r = () => { sd = (sd + 0x6d2b79f5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const kinds: Kind[] = ['office_m', 'office_f', 'sari', 'salwar', 'casual_m', 'kurta_m', 'tourist_m', 'tourist_f', 'elder_m'];
    const L = makeLook(this.look, kinds[Math.floor(r() * kinds.length)], r);
    // something to spot them by: a bright travel bag or suitcase
    L.bits &= ~(bit(A.HANDBAG) | bit(A.BACKPACK));
    L.bits |= r() < 0.7 ? bit(A.LUGGAGE) : bit(A.BACKPACK);
    L.bag = BRIGHT_BAGS[Math.floor(r() * BRIGHT_BAGS.length)];
    this.grp[i] = L.grp; this.sx[i] = L.sx; this.sy[i] = L.sy; this.sz[i] = L.sz;
    this.skin[i] = L.skin; this.hair[i] = L.hair; this.top[i] = L.top; this.bottom[i] = L.bottom; this.shoe[i] = L.shoe;
    this.accent[i] = L.accent; this.bits[i] = L.bits; this.bag[i] = L.bag; this.strideK[i] = L.strideK; this.spd[i] = Math.max(1.25, L.speed);
    this.st[i] = ST_HOLD;
    this.nx[i] = this.x[i] = x; this.nz[i] = this.z[i] = z;
    this.y[i] = this.ctx.city.onRoad(x, z) ? this.nav.roadY : this.nav.swY;
    // face the road
    const hit = this.ctx.city.nearestEdge(x, z, 30);
    this.hd[i] = hit ? Math.atan2(hit.x - x, hit.z - z) : 0;
    const p = new PassengerImpl(this, i, this.passId++, this.hd[i]);
    p.position.x = x; p.position.z = z;
    this.pass[i] = p;
    return p;
  }

  /** @internal passenger scripting hooks */
  _setHold(i: number): void { this.st[i] = ST_HOLD; }
  _setHidden(i: number, hidden: boolean): void {
    this.st[i] = hidden ? ST_HIDDEN : ST_HOLD;
    if (hidden && this.dyn[i]) { this.ctx.dynamics.remove(this.dyn[i]!); this.dyn[i] = null; }
  }
  _walk(i: number, x: number, z: number): void { this.st[i] = ST_FREE; this.tx[i] = x; this.tz[i] = z; this.trav[i] = 0; this.stand[i] = 0; }
  _place(i: number, x: number, z: number, heading: number): void {
    this.nx[i] = this.x[i] = x; this.nz[i] = this.z[i] = z; this.dispX[i] = this.dispZ[i] = 0; this.hd[i] = heading;
    this.y[i] = this.ctx.city.onRoad(x, z) ? this.nav.roadY : this.nav.swY;
  }
  _arm(i: number, v: number): void { this.armT[i] = v; this.armHold[i] = 0; }
  _remove(i: number): void { this.kill(i); }
  /** hand a finished passenger over to the crowd: they join the nearest footpath as an ordinary walker */
  _release(i: number): void {
    const lane = this.nav.nearestSidewalk(this.x[i], this.z[i], 30, this.outD);
    this.pass[i] = null;
    if (!lane) { this.kill(i); return; }
    const p = this.nav.at(lane, this.outD.d, 0, this.pos);
    if (Math.hypot(p.x - this.x[i], p.z - this.z[i]) > 6) { this.kill(i); return; }
    this.flags[i] = 0;
    this.st[i] = ST_WALK; this.lane[i] = lane.id; this.d[i] = this.outD.d; this.dir[i] = this.rng() < 0.5 ? 1 : -1; this.seg[i] = 0;
    this.lat[i] = this.latT[i] = 0;
    // their slot is in the passenger range, so they are not counted or culled as crowd until they walk out of range
    this.flags[i] = 0;
    this.armT[i] = 0;
  }
  _sync(): void {
    for (let k = MAXC; k < CAP; k++) {
      const p = this.pass[k];
      if (!p || !this.alive[k]) continue;
      p.position.x = this.x[k]; p.position.z = this.z[k];
      p.tick();
    }
    // released passengers living in the passenger range are recycled by distance like anyone else
  }
  playerPose(): { x: number; z: number; h: number; speed: number } {
    const pl = this.ctx.player;
    this._pp.x = pl.position.x; this._pp.z = pl.position.z; this._pp.h = pl.heading; this._pp.speed = pl.speed;
    return this._pp;
  }
  private _pp = { x: 0, z: 0, h: 0, speed: 0 };
  kerb(x: number, z: number, maxDist: number) { return this.nav.findKerbSpot(x, z, maxDist); }
  emit(name: string, payload: unknown): void { this.ctx.events.emit(name, payload); }
}

class PassengerImpl implements Passenger {
  readonly position = { x: 0, z: 0 };
  state: PassengerState = 'waiting';
  private onArrive: (() => void) | null = null;
  private lookX = NaN; private lookZ = NaN;
  /** @internal which rear door they are using: 1 left, -1 right */
  door = 1;

  constructor(private crowd: Crowd, public slot: number, readonly id: number, private homeHeading: number) {}

  setState(s: PassengerState): void {
    const c = this.crowd, i = this.slot;
    if (i < 0 || s === this.state) return;
    const prev = this.state;
    this.state = s;
    this.onArrive = null;
    switch (s) {
      case 'waiting': c._setHold(i); c._arm(i, 0); break;
      case 'hailing': c._setHold(i); c._arm(i, 1); break;
      case 'walking': c._arm(i, 0); break;
      case 'boarding': {
        c._arm(i, 0);
        const p = c.playerPose();
        const lat = (this.position.x - p.x) * Math.cos(p.h) - (this.position.z - p.z) * Math.sin(p.h);
        this.door = lat < -0.7 ? -1 : 1;
        c._walk(i, p.x, p.z);
        break;
      }
      case 'riding': c._arm(i, 0); c._setHidden(i, true); if (prev !== 'riding') c.emit('people:boarded', { id: this.id }); break;
      case 'alighting': {
        // step out of the rear left door and make for the nearest footpath
        const p = c.playerPose();
        let lx = Math.cos(p.h), lz = -Math.sin(p.h);
        const fx = Math.sin(p.h), fz = Math.cos(p.h);
        // the kerb side: left, unless the only footpath close by is on the right (one-way streets)
        let k = c.kerb(p.x + lx * 3.4 - fx * 0.5, p.z + lz * 3.4 - fz * 0.5, 28);
        const dl = k ? Math.hypot(k.x - (p.x + lx * 1.35), k.z - (p.z + lz * 1.35)) : 1e9;
        if (dl > 5) {
          const kr = c.kerb(p.x - lx * 3.4 - fx * 0.5, p.z - lz * 3.4 - fz * 0.5, 28);
          if (kr && Math.hypot(kr.x - (p.x - lx * 1.35), kr.z - (p.z - lz * 1.35)) < dl - 3) { k = kr; lx = -lx; lz = -lz; }
        }
        const ox = p.x + lx * 1.35 - fx * 0.5, oz = p.z + lz * 1.35 - fz * 0.5;
        c._setHidden(i, false);
        c._place(i, ox, oz, Math.atan2(lx, lz));
        c._arm(i, 0);
        if (k) c._walk(i, k.x, k.z); else c._walk(i, ox + lx * 3.5, oz + lz * 3.5);
        break;
      }
      case 'gone': c._remove(i); break;
    }
  }

  walkTo(x: number, z: number, onArrive?: () => void): void {
    if (this.slot < 0) return;
    if (this.state === 'riding') this.crowd._setHidden(this.slot, false);
    this.state = 'walking';
    this.crowd._arm(this.slot, 0);
    this.onArrive = onArrive ?? null;
    this.crowd._walk(this.slot, x, z);
  }

  lookAt(x: number, z: number): void { this.lookX = x; this.lookZ = z; }

  remove(): void { if (this.slot >= 0) this.crowd._remove(this.slot); this.state = 'gone'; }

  /** @internal heading a standing passenger wants */
  facing(x: number, z: number, cur: number): number {
    if (this.state === 'hailing') { const p = this.crowd.playerPose(); return Math.atan2(p.x - x, p.z - z); }
    if (this.lookX === this.lookX) return Math.atan2(this.lookX - x, this.lookZ - z);
    return this.state === 'waiting' ? this.homeHeading : cur;
  }

  /** @internal reached the end of a walk */
  arrived(): void {
    const c = this.crowd, i = this.slot;
    if (this.state === 'boarding') { this.setState('riding'); return; }
    if (this.state === 'alighting') {
      this.state = 'gone';
      const id = this.id;
      this.slot = -1;
      c._release(i);
      c.emit('people:alighted', { id });
      return;
    }
    const cb = this.onArrive;
    this.onArrive = null;
    this.state = 'waiting';
    c._setHold(i);
    if (cb) { try { cb(); } catch (err) { console.error('[people] passenger onArrive failed', err); } }
  }

  /** @internal */
  tick(): void { /* position is synced by the crowd */ }
}
