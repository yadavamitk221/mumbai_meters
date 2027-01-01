// AI traffic: a pool of vehicles that live only near the player. Each follows lane paths along the road graph
// (keeping LEFT), arcs through junctions, keeps its distance from whatever is ahead (other traffic, the player,
// pedestrians), obeys the lights, gives way at unsignalled junctions with a patience timer, changes lane now and then,
// and leans on the horn when held up. Two-wheelers filter along the lane edge.
import type { GameContext, RoadEdge } from '../../core/types';
import { LAYERS } from '../../core/types';
import type { DynEntity } from '../../core/dynamics';
import { angleDiff, clamp } from '../../core/geom';
import { Lanes, pathAt, type LanePath, type PathPoint } from './lanes';
import { TYPES, T, type VehType } from './catalogue';
import type { Fleet, ShadowBlobs } from './fleet';
import type { LampGlows } from './material';
import type { Shovable } from './player';
import * as THREE from 'three';

const NC = 10; // points in a junction connector

export class Veh implements Shovable {
  id = 0;
  active = false;
  type = 0;
  t: VehType = TYPES[0];
  ent!: DynEntity;
  mass = 1000;
  lp!: LanePath;
  s = 0;
  seg = 0;
  /** 0 = on a lane path, 1 = on a junction connector */
  mode = 0;
  conn = new Float32Array(NC * 2);
  connCum = new Float32Array(NC);
  connLen = 0;
  connNode = -1;
  nextEdge: RoadEdge | null = null;
  nextFwd = true;
  nextLp: LanePath | null = null;
  turnSpeed = 99;
  turnDir = 0;
  speed = 0;
  pace = 1;
  x = 0; z = 0; heading = 0; lean = 0;
  /** lateral offset from the lane centre, + = left (towards the kerb) */
  off = 0;
  offBias = 0;
  dodge = 0;
  r = 1; g = 1; b = 1;
  brake = 0;
  stuckT = 0;
  ghostT = 0;
  /** the present spell of creeping through ignores even vehicles it touches (last resort against a locked knot) */
  ghostHard = false;
  honkT = 0;
  laneT = 0;
  slowT = 0;
  stun = 0;
  yieldT = 0;
  yieldCheck = 0;
  yielding = false;
  forceT = 0;
  enterT = 0;
  waitSignal = false;
  /** legitimately waiting: at a light, giving way, behind the player, or queued behind someone who is */
  held = false;
  heldK = 0;
  /** waiting at the mouth of a junction because there is no room to leave it on the far side */
  exitFull = false;
  exitBlocker: Veh | null = null;
  exitCheck = 0;
  /** seconds spent stationary for no good reason (not at a light); long jams out of sight are dissolved */
  jamT = 0;
  /** what stopped it last frame: 0 nothing, 1 vehicle, 2 player, 3 pedestrian (diagnostics) */
  blk = 0;
  pushX = 0; pushZ = 0; pushVX = 0; pushVZ = 0; spin = 0; spinV = 0;
  halfLen = 2; halfWid = 0.8;
  dist2 = 0;
  honkSeed = 0;
  /** metres travelled since entering a signalled junction (so the car clears the box instead of stopping in it) */
  boxD = 99;
  /** level of detail it was drawn at last frame (-1 = not drawn) */
  lod = -1;
  /** seconds held up by the taxi standing in the lane; once patience runs out the vehicle pulls out round it */
  passT = 0;
  passCheck = 0;
  passing = false;
  /** lane offset held while overtaking the standing taxi */
  passOff = 0;

  shove(ix: number, iz: number, impact: number): void {
    this.pushVX += ix; this.pushVZ += iz;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    // along-track part changes speed, sideways part swings the body
    this.speed = Math.max(0, this.speed + (ix * fx + iz * fz) * 0.6);
    this.spinV += clamp((ix * fz - iz * fx) * 0.25, -1.5, 1.5) * (this.t.cls === 'bus' ? 0.2 : 1);
    this.stun = Math.max(this.stun, 0.6 + Math.min(1.6, impact * 0.15));
    this.honkT = Math.min(this.honkT, 0.25 + (this.id % 5) * 0.12);
  }
}

const KIND_ACCEPT: Record<string, number> = { trunk: 1, primary: 1, secondary: 0.95, tertiary: 0.8, residential: 0.5, unclassified: 0.45, living_street: 0.18, service: 0.1 };
const KIND_WEIGHT: Record<string, number> = { trunk: 5, primary: 5, secondary: 4.2, tertiary: 3.2, residential: 1.5, unclassified: 1.3, living_street: 0.4, service: 0.22 };

/** Lanes shorter than this are links inside a compound junction (dual-carriageway crossings). */
const LINK_LEN = 12;

/** Roads that end within this distance of the map boundary are ways off the map, not dead ends. */
const EDGE_MARGIN = 120;

/** Squared distance from point p to segment q-w. */
function ptSeg2(px: number, pz: number, qx: number, qz: number, wx: number, wz: number): number {
  const vx = wx - qx, vz = wz - qz, l2 = vx * vx + vz * vz;
  let t = l2 > 0 ? ((px - qx) * vx + (pz - qz) * vz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - qx - vx * t, ez = pz - qz - vz * t;
  return ex * ex + ez * ez;
}

export class Traffic {
  readonly lanes: Lanes;
  readonly pool: Veh[] = [];
  readonly active: Veh[] = [];
  private maxCount: number;
  private density = 1;
  private rng: () => number;
  private pp: PathPoint = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  private pp2: PathPoint = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  private ppZone = 0;
  private ptpCap = -1;
  private neigh: DynEntity[] = [];
  private weightSum = 0;
  private fill = true;
  private frame = 0;
  private col = new THREE.Color();
  private camDir = new THREE.Vector3();
  private exitBy: Veh | null = null;
  /** why the last overtake of the standing taxi was refused (diagnostics) */
  passWhy = 0;
  /** one-way streets that lead only to an interior dead end: traffic is kept out (it could do nothing there but vanish) */
  private dead: Uint8Array;
  private lastPX = NaN;
  private lastPZ = NaN;
  /** nearby honks this frame are reported through this callback (for the audio chorus) */
  onHorn: ((v: Veh) => void) | null = null;
  /** 0..1, how busy it is around the player (drives the ambient traffic bed) */
  busy = 0;

  constructor(private ctx: GameContext, lanes: Lanes, private fleet: Fleet, private blobs: ShadowBlobs, private glows: LampGlows) {
    this.lanes = lanes;
    this.maxCount = ctx.quality === 'high' ? 110 : ctx.quality === 'medium' ? 70 : 35;
    this.rng = ctx.rng('vehicles-traffic');
    for (const t of TYPES) this.weightSum += t.weight;
    for (let i = 0; i < this.maxCount; i++) { const v = new Veh(); v.id = i; this.pool.push(v); }
    this.dead = this.findDeadEnds();
  }

  private findDeadEnds(): Uint8Array {
    const city = this.ctx.city, out = this.lanes.out;
    const dead = new Uint8Array(city.edges.length);
    for (let pass = 0, changed = true; changed && pass < 60; pass++) {
      changed = false;
      for (const e of city.edges) {
        if (!e.oneway || dead[e.id] || e.a === e.b) continue;
        const n = city.nodes[e.b];
        if (!city.inBounds(n.x, n.z, EDGE_MARGIN)) continue; // the way off the map
        let ok = false;
        for (const h of out[e.b]) if (h.edge.id !== e.id && h.edge.a !== h.edge.b && !dead[h.edge.id]) { ok = true; break; }
        if (!ok) { dead[e.id] = 1; changed = true; }
      }
    }
    return dead;
  }

  get target(): number { return Math.round(this.maxCount * this.density); }
  setDensity(d: number): void { this.density = clamp(d, 0, 1); }
  /** The taxi has been put somewhere else (game start, teleport, recovery): clear its landing spot and repopulate. */
  refill(): void { this.fill = true; }

  /** On the taxi's own stretch of road: in line with it ahead or behind, or right beside it. */
  private inPlayerWay(x: number, z: number, ahead: number, behind: number, half: number): boolean {
    const pl = this.ctx.player, p = pl.position;
    const dx = x - p.x, dz = z - p.z, hx = Math.sin(pl.heading), hz = Math.cos(pl.heading);
    const f = dx * hx + dz * hz, l = dx * hz - dz * hx;
    return Math.abs(l) < half && f > -behind && f < ahead;
  }

  // ------------------------------------------------------------------ spawning

  private pickType(e: RoadEdge, lw: number): VehType {
    for (let tries = 0; tries < 6; tries++) {
      let r = this.rng() * this.weightSum;
      let t = TYPES[0];
      for (const c of TYPES) { r -= c.weight; if (r <= 0) { t = c; break; } }
      const big = t.cls === 'bus' || t.name === 'truck';
      if (big && (lw < 2.9 || e.kind === 'residential' || e.kind === 'service' || e.kind === 'living_street' || e.kind === 'unclassified')) continue;
      if (t.cls === 'cart' && (e.kind === 'trunk' || e.kind === 'primary') && this.rng() < 0.7) continue;
      return t;
    }
    return TYPES[T.taxi];
  }

  private trySpawn(initial: boolean): boolean {
    const ctx = this.ctx, city = ctx.city, p = ctx.player.position, rng = this.rng;
    const dist = initial ? 22 + rng() * 240 : 125 + rng() * 130;
    let ang = rng() * Math.PI * 2;
    const ps = ctx.player.speed;
    if (!initial && ps > 4 && rng() < 0.65) ang = ctx.player.heading + (rng() - 0.5) * 2.2;
    const qx = p.x + Math.sin(ang) * dist, qz = p.z + Math.cos(ang) * dist;
    const hit = city.nearestEdge(qx, qz, 45);
    if (!hit) return false;
    const e = hit.edge;
    if (this.dead[e.id]) return false;
    if (rng() > (KIND_ACCEPT[e.kind] ?? 0.3) * (e.bridge ? 0.5 : 1)) return false;
    const fwd = e.oneway ? true : rng() < 0.5;
    const lc = this.lanes.laneCount(e);
    const t = this.pickType(e, this.lanes.laneWidth(e));
    const slow = t.cls === 'cart' || t.cls === 'cycle';
    const lane = slow ? lc - 1 : Math.min(lc - 1, Math.floor(rng() * lc));
    const lp = this.lanes.get(e, fwd, lane);
    if (lp.len < t.len + 3) return false;
    const s = clamp((fwd ? hit.d : e.len - hit.d) - lp.trim0, t.len / 2 + 0.5, lp.len - t.len / 2 - 0.5);
    const pt = pathAt(lp.pts, lp.cum, lp.n, s, 0, this.pp);
    const dx = pt.x - p.x, dz = pt.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 290 || d < (initial ? 26 : 115)) return false;
    if (!city.inBounds(pt.x, pt.z, 12)) return false;
    if (initial) {
      // a fresh start: nothing in line with the taxi on its own carriageway, so nobody begins on its bumper
      if (this.inPlayerWay(pt.x, pt.z, 85, 50, 7)) return false;
    } else {
      // do not pop into view: fine behind buildings or far enough away, and behind the camera unless it is the taxi's
      // own road (where a glance back, or the mirror view, would catch it)
      const cam = ctx.camera.position;
      const cx = pt.x - cam.x, cz = pt.z - cam.z, cd = Math.hypot(cx, cz) || 1;
      const facing = (cx * this.camDir.x + cz * this.camDir.z) / cd;
      if ((facing > 0.45 || this.inPlayerWay(pt.x, pt.z, 215, 215, 9)) && d < 215) {
        const free = ctx.collision.raycast(p.x, p.z, dx / d, dz / d, d);
        if (free >= d - 4) return false;
      }
    }
    // room?
    const need = t.len / 2 + 5;
    for (const o of this.active) {
      const ox = o.x - pt.x, oz = o.z - pt.z;
      const d2 = ox * ox + oz * oz;
      if (d2 < (need + o.halfLen) * (need + o.halfLen)) return false;
      if (!initial && d2 < 32 * 32 && o.speed < 1 && !o.waitSignal) return false; // never feed a jam
    }
    const v = this.pool.find((c) => !c.active);
    if (!v) return false;
    this.activate(v, t, lp, s, pt);
    return true;
  }

  private activate(v: Veh, t: VehType, lp: LanePath, s: number, pt: PathPoint): void {
    const rng = this.rng;
    v.active = true; v.t = t; v.type = TYPES.indexOf(t);
    v.mass = t.mass; v.halfLen = t.len / 2; v.halfWid = t.wid / 2;
    v.lp = lp; v.s = s; v.seg = pt.seg; v.mode = 0;
    v.pace = t.pace * (0.86 + rng() * 0.3);
    // (no faster than it can stop from by the end of the lane: there may be a red light there)
    v.speed = Math.min(Math.min(lp.speed * v.pace, 12) * 0.8, Math.sqrt(2 * 2.2 * Math.max(0, lp.len - s - t.len / 2 - 0.8)));
    v.heading = Math.atan2(pt.dx, pt.dz); v.lean = 0;
    v.x = pt.x; v.z = pt.z;
    const two = t.cls === 'bike';
    v.offBias = two ? (rng() - 0.35) * 1.1 : t.cls === 'cycle' || t.cls === 'cart' ? 1 : (rng() - 0.5) * 0.3;
    v.off = this.restOffset(v); v.dodge = 0;
    this.col.setHex(t.colors[Math.floor(rng() * t.colors.length)]);
    // sun-fade / dirt variation
    const f = 0.9 + rng() * 0.16;
    v.r = this.col.r * f; v.g = this.col.g * f; v.b = this.col.b * f;
    v.brake = 0; v.stuckT = 0; v.ghostT = 0; v.honkT = 2 + rng() * 8; v.laneT = 3 + rng() * 8; v.slowT = 0; v.stun = 0;
    v.yieldT = 0; v.yieldCheck = rng() * 0.2; v.yielding = false; v.forceT = 0; v.waitSignal = false; v.held = false; v.heldK = 0; v.exitFull = false; v.exitBlocker = null; v.exitCheck = rng() * 0.25; v.jamT = 0;
    v.pushX = v.pushZ = v.pushVX = v.pushVZ = 0; v.spin = v.spinV = 0;
    v.honkSeed = rng() * 1000; v.boxD = 99; v.lod = -1;
    v.passT = 0; v.passCheck = 0; v.passing = false; v.ghostHard = false;
    v.ent = this.ctx.dynamics.add(t.kind, t.wid / 2, t.len);
    v.ent.data = v;
    v.ent.x = v.x; v.ent.z = v.z; v.ent.heading = v.heading; v.ent.speed = v.speed;
    this.chooseNext(v);
    this.active.push(v);
  }

  private despawn(v: Veh): void {
    v.active = false;
    this.ctx.dynamics.remove(v.ent);
    const i = this.active.indexOf(v);
    if (i >= 0) { this.active[i] = this.active[this.active.length - 1]; this.active.pop(); }
  }

  // ------------------------------------------------------------------ routing

  /** Where this vehicle likes to sit in its lane when nothing is going on. */
  private restOffset(v: Veh): number {
    const lp = v.lp, cls = v.t.cls;
    const room = Math.max(0, lp.lw / 2 - v.halfWid - 0.12);
    if (cls === 'cart' || cls === 'cycle') return lp.lane === lp.lanes - 1 ? room : Math.min(room, 0.4);
    return clamp(v.offBias, -room, room);
  }

  /** Is the hop onto edge e a short link across a signalled twin junction (a median opening between two sets of lights)? */
  private signalLink(e: RoadEdge, fwd: boolean): boolean {
    return e.len < 30 && this.ctx.signals.hasSignal(fwd ? e.b : e.a) && this.lanes.get(e, fwd, 0).len < LINK_LEN;
  }

  /** Picks the road to take at the end of the current lane. With noLink, median openings are ruled out (see updateVeh). */
  private chooseNext(v: Veh, noLink = false): void {
    const lanes = this.lanes, lp = v.lp, city = this.ctx.city;
    const hops = lanes.out[lp.endNode];
    let total = 0, pick = -1;
    const big = v.t.cls === 'bus' || v.t.name === 'truck';
    // weights (no allocation: two passes over the hop list)
    for (let pass = 0; pass < 2; pass++) {
      let r = pass === 1 ? this.rng() * total : 0;
      for (let i = 0; i < hops.length; i++) {
        const h = hops[i], e = h.edge;
        if (e.id === lp.edge.id && h.forward !== lp.fwd) continue; // no U-turns unless forced
        if (e.a === e.b || this.dead[e.id]) continue;
        if (noLink && this.signalLink(e, h.forward)) continue;
        let w = KIND_WEIGHT[e.kind] ?? 1;
        const hx = h.forward ? lanes.dirA[e.id * 2] : -lanes.dirB[e.id * 2], hz = h.forward ? lanes.dirA[e.id * 2 + 1] : -lanes.dirB[e.id * 2 + 1];
        const dot = hx * lp.edx + hz * lp.edz;
        if (dot > 0.75) w *= 2.6; else if (dot < -0.5) w *= 0.15;
        // A ring of very short one-way links (a traffic island with a junction at each corner) locks solid if everyone
        // goes round it: once on it, leave by the first way out.
        if (e.len < 14 && lp.edge.len < 14) w *= 0.06;
        const far = h.forward ? e.b : e.a;
        if (lanes.out[far].length <= 1 && city.inBounds(city.nodes[far].x, city.nodes[far].z, 40)) w *= 0.04; // dead end
        if (big && (e.kind === 'residential' || e.kind === 'unclassified' || e.width < 6.5)) w *= 0.08;
        if (big && (e.kind === 'service' || e.kind === 'living_street')) w *= 0.01;
        if (pass === 0) total += w;
        else { r -= w; if (r <= 0 && pick < 0) pick = i; }
      }
      if (total <= 0) break;
    }
    if (pick < 0 && noLink) { this.chooseNext(v); return; }
    if (pick < 0) {
      // dead end: turn round if the road is two-way, otherwise leave the map
      v.nextEdge = lp.edge.oneway ? null : lp.edge;
      v.nextFwd = !lp.fwd;
    } else { v.nextEdge = hops[pick].edge; v.nextFwd = hops[pick].forward; }
    v.nextLp = null;
    v.turnSpeed = 99; v.turnDir = 0;
    if (v.nextEdge) {
      const e = v.nextEdge;
      const hx = v.nextFwd ? lanes.dirA[e.id * 2] : -lanes.dirB[e.id * 2], hz = v.nextFwd ? lanes.dirA[e.id * 2 + 1] : -lanes.dirB[e.id * 2 + 1];
      const dot = clamp(hx * lp.edx + hz * lp.edz, -1, 1);
      const ang = Math.acos(dot);
      // left of travel = (dz, -dx): positive when the exit bears left
      v.turnDir = ang < 0.3 ? 0 : hx * lp.edz - hz * lp.edx > 0 ? 1 : -1;
      if (ang > 0.22) {
        const k = clamp((ang - 0.22) / 1.35, 0, 1);
        v.turnSpeed = (9.5 - 6.3 * k) * (v.t.cls === 'bus' ? 0.72 : v.t.cls === 'bike' ? 1.12 : v.t.cls === 'truck' ? 0.85 : 1);
      }
    }
  }

  private nextLane(v: Veh): LanePath | null {
    if (!v.nextEdge) return null;
    const e = v.nextEdge, lc = this.lanes.laneCount(e), cur = v.lp;
    let lane: number;
    const slow = v.t.cls === 'cart' || v.t.cls === 'cycle';
    if (slow || v.turnDir > 0) lane = lc - 1;
    else if (v.turnDir < 0 && e !== cur.edge) lane = 0;
    else lane = clamp(lc - 1 - (cur.lanes - 1 - cur.lane), 0, lc - 1);
    return this.lanes.get(e, v.nextFwd, lane);
  }

  /** Cubic Bezier from the end of the current lane to the start of the next, sampled into the vehicle's own buffer. */
  private buildConnector(v: Veh, to: LanePath): boolean {
    const a = v.lp, n = a.n;
    const x0 = a.pts[n * 2 - 2], z0 = a.pts[n * 2 - 1], x3 = to.pts[0], z3 = to.pts[1];
    const d = Math.hypot(x3 - x0, z3 - z0);
    if (d < 0.7) return false;
    const uturn = a.edx * to.sdx + a.edz * to.sdz < -0.6;
    const k = uturn ? Math.max(3.2, d * 0.6) : clamp(d * 0.38, 0.4, 14);
    const x1 = x0 + a.edx * k, z1 = z0 + a.edz * k, x2 = x3 - to.sdx * k, z2 = z3 - to.sdz * k;
    const c = v.conn, cum = v.connCum;
    for (let i = 0; i < NC; i++) {
      const t = i / (NC - 1), u = 1 - t;
      const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
      c[i * 2] = b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3;
      c[i * 2 + 1] = b0 * z0 + b1 * z1 + b2 * z2 + b3 * z3;
      cum[i] = i === 0 ? 0 : cum[i - 1] + Math.hypot(c[i * 2] - c[i * 2 - 2], c[i * 2 + 1] - c[i * 2 - 1]);
    }
    v.connLen = cum[NC - 1];
    return true;
  }

  // ------------------------------------------------------------------ per-vehicle update

  private updateVeh(v: Veh, dt: number): boolean {
    const ctx = this.ctx, t = v.t, lp = v.lp, player = ctx.player;
    const two = t.cls === 'bike' || t.cls === 'cycle';
    v.stun -= dt; v.ghostT -= dt; v.honkT -= dt; v.laneT -= dt; v.forceT -= dt;

    // ---- speed limits: road, upcoming turn, lights
    let limit = lp.speed * v.pace;
    if (t.cls === 'cycle') limit = 4.1 * (v.pace / t.pace);
    if (t.cls === 'cart') limit = 1.25;
    let stopLine = false;
    v.waitSignal = false;
    const dEnd = v.mode === 0 ? lp.len - v.s : v.connLen - v.s;
    if (v.mode === 1) limit = Math.min(limit, v.turnSpeed);
    else {
      if (v.turnSpeed < 50) limit = Math.min(limit, Math.sqrt(v.turnSpeed * v.turnSpeed + 2 * 1.9 * dEnd));
      const dStop = dEnd - v.halfLen - 0.4;
      if (!v.nextEdge) limit = Math.min(limit, Math.sqrt(2 * 2.2 * Math.max(0, dEnd)) + 1.5);
      if (lp.len > 9 && !(lp.len < 34 && v.boxD < 50) && dStop > -1.8 && dStop < 60 && ctx.signals.hasSignal(lp.endNode)) {
        const st = ctx.signals.state(lp.endNode, lp.edge.id);
        if (st === 'red' || (st === 'amber' && dStop > (v.speed * v.speed) / (2 * 3.6))) {
          limit = Math.min(limit, Math.sqrt(2 * 2.6 * Math.max(0, dStop - 0.25)));
          stopLine = true; v.waitSignal = dStop < 30;
        } else if (dStop < 14 && v.nextEdge && this.signalLink(v.nextEdge, v.nextFwd)) {
          // Turning through the median opening of a twin junction: there is no room to wait in it, so it is one move
          // with the far set of lights. If those are not green for long enough, carry on along the road instead.
          const e = v.nextEdge, far = v.nextFwd ? e.b : e.a;
          if (ctx.signals.state(far, e.id) !== 'green' || ctx.signals.timeToChange(far, e.id) < 4) this.chooseNext(v, true);
        }
      } else if (dEnd < 16 && ctx.city.junctionRadius(lp.endNode) > 0 && !ctx.signals.hasSignal(lp.endNode)) {
        // unsignalled junction: look before entering (5 Hz), give way to whoever is already in it or bearing down on it
        v.yieldCheck -= dt;
        if (v.yieldCheck <= 0) { v.yieldCheck = 0.2; v.yielding = v.forceT <= 0 && v.ghostT <= 0 && this.mustYield(v); }
        if (v.yielding) {
          limit = Math.min(limit, Math.sqrt(2 * 2.6 * Math.max(0, dStop - 0.25)));
          stopLine = true;
          if (v.speed < 0.5) { v.yieldT += dt; if (v.yieldT > 2.5 + (v.id % 7) * 0.5) { v.forceT = 5; v.yieldT = 0; v.yielding = false; } }
        } else v.yieldT = 0;
      } else v.yielding = false;
      // keep the box clear: do not enter a junction until there is room to leave it on the far side
      if (!stopLine && v.nextEdge && dStop < 10 && dStop > -1.2 && v.ghostT <= 0 && lp.len > 6) {
        v.exitCheck -= dt;
        if (v.exitCheck <= 0) { v.exitCheck = 0.25; v.exitFull = this.exitBlocked(v); }
        if (v.exitFull) { limit = Math.min(limit, Math.sqrt(2 * 2.6 * Math.max(0, dStop - 0.25))); stopLine = true; }
      } else v.exitFull = false;
    }

    // ---- whoever is ahead
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const lx = fz, lz = -fx;
    const look = 7 + v.speed * 1.7 + v.halfLen;
    const neigh = ctx.dynamics.query(v.x + fx * look * 0.5, v.z + fz * look * 0.5, look * 0.5 + 4, this.neigh, v.ent);
    let vSafe = 99, blockKind = 0; // 1 vehicle, 2 player, 3 pedestrian
    let blockVeh: Veh | null = null;
    let wantDodge = 0, leaderSlow = false;
    let sawPlayer = false, pF = 0, pL = 0, pHL = 0, pHW = 0, pSp = 0;
    const minGap = two ? 0.7 : t.cls === 'bus' ? 1.6 : 1.1;
    const rest = this.restOffset(v);
    for (let i = 0; i < neigh.length; i++) {
      const e = neigh[i];
      const rx = e.x - v.x, rz = e.z - v.z;
      const f = rx * fx + rz * fz;
      const l = rx * lx + rz * lz;
      const isPed = e.kind === 'ped' || e.kind === 'animal';
      const isPlayer = e.kind === 'player';
      const other = isPed || isPlayer ? null : (e.data as Veh | undefined);
      let oHalfLen = e.radius, oHalfWid = e.radius, cosD = 1, lead = 0;
      if (!isPed) {
        cosD = Math.cos(e.heading - v.heading);
        const sinA = Math.sqrt(Math.max(0, 1 - cosD * cosD)), cA = Math.abs(cosD);
        oHalfLen = (e.length / 2) * cA + e.radius * sinA;
        oHalfWid = e.radius * cA + (e.length / 2) * sinA;
        lead = Math.max(0, e.speed * cosD);
      }
      // a narrow, slow thing hugging the kerb (hand cart, bicycle): squeeze past on its right, and stay out until clear
      let passing = false;
      if (other && !two && v.mode === 0 && (other.t.cls === 'cart' || other.t.cls === 'cycle') && cosD > 0.8 && f > -(v.halfLen + oHalfLen + 1.5) && l > -0.3) {
        const need = rest - (v.off + l) + oHalfWid + v.halfWid + 0.4;
        const room = lp.lw / 2 - v.halfWid + (lp.lane > 0 || lp.edge.oneway ? 0.5 : 0.15);
        if (need <= rest + room) { if (need > wantDodge) wantDodge = need; passing = true; }
      }
      if (isPlayer) {
        sawPlayer = true; pF = f; pL = l; pHL = oHalfLen; pHW = oHalfWid; pSp = e.speed;
        // overtaking the standing taxi: stay out until clear of it, or fall in behind if it drives off first
        if (v.passing && (f < -(v.halfLen + oHalfLen + 2.5) || (Math.abs(e.speed) > 2.5 && f > v.halfLen + oHalfLen + 0.3))) v.passing = false;
      }
      if (f <= 0.2) continue;
      if (isPlayer && v.passing && Math.abs(e.speed) < 3) continue; // judged along the line being driven, below
      const gap = f - v.halfLen - oHalfLen;
      const clear = Math.abs(l) - v.halfWid - oHalfWid;
      if (clear > (isPed ? 0.55 : isPlayer ? 0.35 : two ? 0.18 : 0.28)) continue;
      if (gap > look) continue;
      if (other) {
        if (v.ghostT > 0 && (gap > 0.2 || v.ghostHard)) continue;
        if (cosD < -0.25) { if (clear > -0.5 * (v.halfWid + oHalfWid) || gap > 7) continue; } // oncoming: only if truly head-on
        else if (cosD < 0.72) {
          // crossing paths: whoever got into the junction first goes, and does not dither about it
          // (the short link between twin junctions counts as inside: the pair is one junction for right of way)
          const oIn = other.mode === 1 || other.lp.len < LINK_LEN;
          if (v.mode === 1 || lp.len < LINK_LEN) {
            if (!oIn) continue; // it has not entered yet, so it waits for me
            const first = v.enterT < other.enterT || (v.enterT === other.enterT && v.id < other.id);
            if (first && (gap > 1 || other.speed < 0.5)) continue;
          } else if (!oIn && gap > 4) continue;
        }
        if (passing && gap > 2.2) continue;
        if (lead < v.speed * 0.5 + 0.5) leaderSlow = true;
      } else if (isPlayer && lead < v.speed * 0.5 + 0.5) leaderSlow = true;
      // behind the taxi at rest, leave room to pull out (and to stay out of the chase camera)
      const g = isPlayer ? gap - (v.passing ? 0.4 : minGap + 2.4 * clamp(1 - Math.abs(e.speed) / 3, 0, 1)) : gap - minGap;
      const vs = g <= 0 ? Math.min(lead, Math.max(0, gap) * 0.8) : Math.sqrt(2 * 3.4 * g + lead * lead);
      if (vs < vSafe) { vSafe = vs; blockKind = isPlayer ? 2 : isPed ? 3 : 1; blockVeh = other ?? null; }
    }
    if (v.passing && !sawPlayer) v.passing = false;
    // ---- the taxi standing on the path ahead: the box above looks straight on, and through a junction the path curves,
    // so it would be seen late and stopped for at arm's length (in the chase camera's face)
    // (while pulling round it, all that matters is that the body keeps clear of it as it moves over)
    if (v.dist2 < 20 * 20 && Math.abs(player.speed) < 3) {
      const d = this.pathToPlayer(v, v.passing ? 0.5 : 0.45);
      if (d >= 0) {
        const g = d - (v.passing ? 0.8 : 3);
        const vs = g <= 0 ? 0 : Math.sqrt(2 * 3.4 * g);
        if (vs < vSafe) {
          vSafe = vs; blockKind = 2; blockVeh = null;
          if (!sawPlayer) { const rx = player.position.x - v.x, rz = player.position.z - v.z; pF = rx * fx + rz * fz; pL = rx * lx + rz * lz; pHL = 2.03; pHW = 0.8; pSp = player.speed; }
        }
      } else if (this.ptpCap >= 0) vSafe = Math.min(vSafe, Math.sqrt(2 * 3.4 * this.ptpCap + 2.2 * 2.2));
    }
    if (v.ghostT > 0) limit = Math.min(limit, 2.6);
    if (v.passing) limit = Math.min(limit, 6.5);
    let target = Math.min(limit, vSafe);
    if (v.stun > 0) target = 0;

    // ---- accelerate / brake
    const was = v.speed;
    if (v.speed < target) v.speed = Math.min(target, v.speed + t.accel * (1 - 0.45 * clamp(v.speed / 14, 0, 1)) * dt);
    else {
      const over = v.speed - target;
      const dec = over > 3 || target < 0.5 ? 7.5 : 3.6;
      v.speed = Math.max(target, v.speed - dec * dt);
    }
    const slowing = was - v.speed > 0.9 * dt || (v.speed < 0.25 && (vSafe < 1 || stopLine));
    v.brake = slowing ? 1.6 : 0;

    // ---- being held up: honk, lose patience, creep through
    const lead: Veh | null = blockVeh;
    const sigRoot = v.waitSignal;
    const sigQueue = !sigRoot && vSafe < 1.5 && !!lead && lead.waitSignal && lead.heldK > 0.03; // queued behind someone at the light
    if (sigQueue) v.waitSignal = true;
    const blocked = v.speed < 0.6 && vSafe < 1 && !v.waitSignal;
    const exitWait = v.mode === 0 && v.exitFull && v.speed < 0.6 && !blocked;
    // `heldK` is 1 at the head of a legitimate queue (a light, a give-way, the player, someone crossing) and drops a
    // little with every vehicle back down the queue. A ring of vehicles that each wait for the next has no head, so
    // its value runs down to zero and the ring then loses patience like any other jam.
    v.heldK = sigRoot || (v.yielding && v.speed < 0.6) || (blocked && blockKind !== 1) ? 1
      : exitWait ? (v.exitBlocker ? Math.max(0, v.exitBlocker.heldK - 0.03) : 1)
      : (sigQueue || blocked) && lead ? Math.max(0, lead.heldK - 0.03) : 0;
    v.held = v.heldK > 0;
    v.blk = blockKind;
    // jams that nobody is looking at simply dissolve (the vehicle goes back to the pool and respawns elsewhere)
    if (v.speed < 0.5 && !v.waitSignal && v.stun <= 0) v.jamT += dt; else v.jamT = Math.max(0, v.jamT - dt * 3);
    if (v.jamT > 16 && (v.dist2 > 85 * 85 || (v.dist2 > 30 * 30 && (v.x - ctx.camera.position.x) * this.camDir.x + (v.z - ctx.camera.position.z) * this.camDir.z < -6))) return false;
    if (exitWait && !v.held) { v.stuckT += dt; if (v.stuckT > 9 + (v.id % 9) * 0.6) { v.ghostT = 3.5; v.stuckT = 0; v.exitFull = false; v.ghostHard = false; } }
    if (blocked && blockKind !== 3) {
      if (!v.held) v.stuckT += dt; else v.stuckT = Math.max(0, v.stuckT - dt);
      if (v.honkT <= 0) {
        v.honkT = (blockKind === 2 ? 1.4 : 3) + this.rng() * 5;
        if (v.dist2 < 110 * 110 && t.cls !== 'cart' && t.cls !== 'cycle') { ctx.events.emit('horn', { x: v.x, z: v.z, source: 'traffic' }); this.onHorn?.(v); }
      }
      // (a knot of vehicles wedged against each other for a long time is let through bodily)
      if (blockKind === 1 && v.stuckT > 5.5 + (v.id % 9) * 0.6) { v.ghostT = 3.5; v.stuckT = 0; v.ghostHard = v.jamT > 24; }
    } else {
      if (!exitWait) v.stuckT = Math.max(0, v.stuckT - dt * 2);
      // the habitual toot: approaching a junction, or just because
      if (v.honkT <= 0) {
        v.honkT = 6 + this.rng() * 16;
        if (v.dist2 < 90 * 90 && v.speed > 2 && t.cls !== 'cart' && t.cls !== 'cycle' && (dEnd < 25 || leaderSlow || this.rng() < 0.4)) { ctx.events.emit('horn', { x: v.x, z: v.z, source: 'traffic' }); this.onHorn?.(v); }
      }
    }

    // ---- the taxi standing in the lane: after a moment, pull out round it if the next lane or the other side is clear
    // (and if the line taken turns out not to clear it, as the angles change on the way round, it is worked out afresh)
    if (blockKind === 2 && !stopLine && v.speed < (v.passing ? 0.4 : 1.5) && Math.abs(pSp) < 1 && v.stun <= 0) {
      v.passT += dt;
      if (v.passT > (v.passing ? 1.2 : 2 + (v.id % 5) * 0.45)) {
        v.passCheck -= dt;
        if (v.passCheck <= 0) { v.passCheck = 0.5; this.tryPass(v, pF, pL, pHL, pHW, rest); }
      }
    } else if (blockKind !== 2) v.passT = Math.max(0, v.passT - dt * 0.5);

    // ---- lane changes (cars) and filtering (two-wheelers)
    let offT = rest;
    if (v.mode === 0) {
      v.slowT = leaderSlow && vSafe < limit * 0.6 ? v.slowT + dt : Math.max(0, v.slowT - dt);
      if (two && t.cls === 'bike') {
        // filter along the kerb-side edge of the lane past slower traffic
        // (not past the standing taxi: the squeeze is too tight to get through, so that is a proper overtake, below)
        if (v.slowT > 0.4 && lp.lw >= 2.9 && !(sawPlayer && pF > 0 && Math.abs(pSp) < 2 && Math.abs(pL) < v.halfWid + pHW + 0.8)) { offT = lp.lw / 2; v.speed = Math.min(v.speed, 5.5); }
      } else if (wantDodge > 0) v.dodge = Math.min(wantDodge, v.dodge + 1.3 * dt);
      if (lp.lanes > 1 && !v.passing && v.laneT <= 0 && v.s > 8 && dEnd > 28 && t.cls !== 'cart' && t.cls !== 'cycle') {
        if (v.slowT > 1.6 || this.rng() < 0.012) this.tryLaneChange(v, fx, fz, lx, lz);
        v.laneT = 1.5 + this.rng() * 3;
      }
    }
    if (wantDodge <= 0) v.dodge = Math.max(0, v.dodge - 0.7 * dt);
    offT -= v.dodge;
    if (v.passing) offT = v.passOff;
    const offRate = (two ? 1.5 : 1.25) * dt * (v.passing ? 1.2 * clamp(v.speed / 2, 0.3, 1) : clamp(v.speed / 3, 0.15, 1));
    const offPrev = v.off;
    let offStep = clamp(offT - v.off, -offRate, offRate);
    // (right beside the standing taxi, nobody moves over into it)
    if (offStep !== 0 && v.dist2 < 9 * 9 && Math.abs(player.speed) < 3) {
      const g1 = this.bodyGap(v, v.off + offStep);
      if (g1 < 0.4 && g1 < this.bodyGap(v, v.off)) offStep = 0;
    }
    v.off += offStep;

    // ---- advance along the path
    v.s += v.speed * dt;
    v.boxD += v.speed * dt;
    if (v.mode === 0 && v.s >= lp.len) {
      if (ctx.signals.hasSignal(lp.endNode) && v.boxD > 50) v.boxD = 0;
      const to = v.nextLp ?? this.nextLane(v);
      if (!to) {
        // nowhere to go: off the edge of the map, or (should routing ever fail) wait at the end until nobody is looking
        const nd = ctx.city.nodes[lp.endNode];
        if (!ctx.city.inBounds(nd.x, nd.z, EDGE_MARGIN) || !this.inView(v)) return false;
        v.s = lp.len; v.speed = 0;
      } else {
        const carry = v.s - lp.len;
        if (this.buildConnector(v, to)) { v.mode = 1; v.connNode = lp.endNode; v.nextLp = to; v.s = carry; v.seg = 0; if (lp.len >= LINK_LEN) v.enterT = ctx.time; }
        else { this.enterLane(v, to, carry); }
      }
    } else if (v.mode === 1 && v.s >= v.connLen) {
      this.enterLane(v, v.nextLp!, v.s - v.connLen);
    }
    const pt = v.mode === 0 ? pathAt(v.lp.pts, v.lp.cum, v.lp.n, v.s, v.seg, this.pp) : pathAt(v.conn, v.connCum, NC, v.s, v.seg, this.pp);
    v.seg = pt.seg;

    // ---- shoved by the player: the body is knocked off its path and springs back
    if (v.pushX !== 0 || v.pushZ !== 0 || v.pushVX !== 0 || v.pushVZ !== 0 || v.spin !== 0 || v.spinV !== 0) {
      const ret = v.stun > 0 ? 1.5 : 7;
      v.pushVX += (-v.pushX * ret - v.pushVX * 4.2) * dt; v.pushVZ += (-v.pushZ * ret - v.pushVZ * 4.2) * dt;
      v.pushX += v.pushVX * dt; v.pushZ += v.pushVZ * dt;
      const pl = Math.hypot(v.pushX, v.pushZ);
      if (pl > 2.6) { v.pushX *= 2.6 / pl; v.pushZ *= 2.6 / pl; }
      v.spinV += (-v.spin * (v.stun > 0 ? 3 : 14) - v.spinV * 5) * dt; v.spin += v.spinV * dt;
      v.spin = clamp(v.spin, -0.9, 0.9);
      if (pl < 0.01 && Math.abs(v.pushVX) + Math.abs(v.pushVZ) < 0.02 && Math.abs(v.spin) < 0.005 && Math.abs(v.spinV) < 0.02) { v.pushX = v.pushZ = v.pushVX = v.pushVZ = v.spin = v.spinV = 0; }
    }

    const nx = pt.dz, nz = -pt.dx; // left of travel
    v.x = pt.x + nx * v.off + v.pushX; v.z = pt.z + nz * v.off + v.pushZ;
    // heading follows the path (plus the drift of a lane change), eased so polyline corners read as curves
    const drift = v.speed > 0.5 ? Math.atan2((v.off - offPrev) / dt, Math.max(v.speed, 2)) : 0;
    const hT = Math.atan2(pt.dx, pt.dz) + drift;
    const dh = angleDiff(hT, v.heading) * (1 - Math.exp(-(two ? 10 : t.cls === 'bus' ? 5 : 7.5) * dt));
    v.heading += dh;
    if (two) {
      const leanT = clamp((-(dh / dt) * v.speed) / 9.81, -0.5, 0.5);
      v.lean += (leanT - v.lean) * (1 - Math.exp(-6 * dt));
    }
    const e = v.ent;
    e.x = v.x; e.z = v.z; e.heading = v.heading + v.spin; e.speed = v.speed;
    return true;
  }

  /**
   * A point on this vehicle's path, `sd` metres from the start of the lane or junction arc it is on: through the arc
   * and on into the lane beyond (`to`). `connLen` = length of the arc, 0 if there is none (see aheadArc()).
   * Sets `ppZone`: 0 = its present lane, 1 = in the junction, 2 = the lane beyond.
   */
  private aheadPoint(v: Veh, to: LanePath | null, connLen: number, sd: number): PathPoint {
    if (v.mode === 0) {
      const lp = v.lp;
      if (sd <= lp.len || !to) { this.ppZone = 0; return pathAt(lp.pts, lp.cum, lp.n, Math.min(sd, lp.len), 0, this.pp2); }
      sd -= lp.len;
    }
    if (to && sd > connLen) { this.ppZone = 2; return pathAt(to.pts, to.cum, to.n, Math.min(to.len, sd - connLen), 0, this.pp2); }
    this.ppZone = 1;
    return pathAt(v.conn, v.connCum, NC, Math.min(sd, connLen), 0, this.pp2);
  }

  /** The arc across the junction ahead, laid early for a vehicle still in its lane (it is laid again on entry). Returns its length. */
  private aheadArc(v: Veh, to: LanePath | null): number {
    if (v.mode === 1) return v.connLen;
    return to && this.buildConnector(v, to) ? v.connLen : 0;
  }

  /** The space between this vehicle's body, were it at sideways offset `off` where it is now, and the taxi's. */
  private bodyGap(v: Veh, off: number): number {
    const pl = this.ctx.player, px = pl.position.x, pz = pl.position.z, hx = Math.sin(pl.heading), hz = Math.cos(pl.heading);
    const to = v.mode === 1 ? v.nextLp : null, connLen = v.mode === 1 ? v.connLen : 0;
    const tail = Math.max(0, v.halfLen - v.halfWid), n = Math.max(1, Math.ceil(tail / 0.75));
    let best = 1e9;
    for (let i = -n; i <= n; i++) {
      const pt = this.aheadPoint(v, to, connLen, Math.max(0, v.s + (i / n) * tail));
      const rx = pt.x + pt.dz * off - px, rz = pt.z - pt.dx * off - pz;
      const a = clamp(rx * hx + rz * hz, -1.25, 1.25);
      const ex = rx - hx * a, ez = rz - hz * a, d2 = ex * ex + ez * ez;
      if (d2 < best) best = d2;
    }
    return Math.sqrt(best) - v.halfWid - 0.8;
  }

  /**
   * How far this vehicle's nose can go along its own path (lane, junction arc, next lane), at its present sideways
   * offset, before its body comes within `margin` of the taxi's; -1 if the path ahead is clear of it.
   */
  private pathToPlayer(v: Veh, margin: number): number {
    const pl = this.ctx.player, px = pl.position.x, pz = pl.position.z, hx = Math.sin(pl.heading), hz = Math.cos(pl.heading);
    const reach = v.halfWid + 0.8 + margin, lp = v.lp;
    const ahead = v.halfLen + 13;
    this.ptpCap = -1;
    let to: LanePath | null = null, connLen = 0;
    if (v.mode === 1) { to = v.nextLp; connLen = v.connLen; }
    else if (v.s + ahead > lp.len) { to = v.nextLp ?? (v.nextLp = this.nextLane(v)); connLen = this.aheadArc(v, to); }
    const tail = Math.max(0, v.halfLen - v.halfWid);
    for (let d = -tail; d <= ahead; d += 1) {
      const pt = this.aheadPoint(v, to, connLen, Math.max(0, v.s + d));
      const rx = pt.x + pt.dz * v.off - px, rz = pt.z - pt.dx * v.off - pz;
      const a = clamp(rx * hx + rz * hz, -1.25, 1.25);
      const ex = rx - hx * a, ez = rz - hz * a;
      if (ex * ex + ez * ez < reach * reach) return Math.max(0, d - v.halfLen);
    }
    // The way on is only known as far as the end of the next lane. Where that is a short link in a junction and the
    // taxi stands just beyond it, come up to its end slowly enough to stop for whatever the turn there reveals.
    if (to) {
      const known = (v.mode === 0 ? lp.len : 0) + connLen + to.len - v.s;
      if (known < ahead) {
        const ex = to.pts[to.n * 2 - 2] - px, ez = to.pts[to.n * 2 - 1] - pz;
        if (ex * ex + ez * ez < 10 * 10) this.ptpCap = Math.max(0, known - v.halfLen);
      }
    }
    return -1;
  }

  /** Could the player see this vehicle disappear? (in front of the camera and not far off) */
  private inView(v: Veh): boolean {
    const cam = this.ctx.camera.position, dx = v.x - cam.x, dz = v.z - cam.z, d = Math.hypot(dx, dz);
    return d < 220 && (d < 12 || (dx * this.camDir.x + dz * this.camDir.z) / d > 0.3);
  }

  /**
   * Held up by the taxi standing in the lane: look for a way round it. Overtakes on the right (the next lane, or the
   * other side of a two-way road) by preference, on the kerb side if that is where the room is. `f`, `l` = where the
   * taxi is, ahead and to the left of this vehicle.
   */
  private tryPass(v: Veh, f: number, l: number, oHalfLen: number, oHalfWid: number, rest: number): void {
    const lp = v.lp, lw = lp.lw;
    // The taxi is in the junction ahead, or this vehicle is: the lanes say nothing there, so a line round it is looked
    // for point by point along the path.
    if (v.mode === 1 || f + oHalfLen + v.halfLen + 4 > lp.len - v.s) {
      if (this.tryPassArc(v, f, l, oHalfLen)) return;
      v.passing = false;
      // no way round it on this turn: still in the lane, think of another way out of the junction that it is not standing in
      if (v.mode === 0 && this.lanes.out[lp.endNode].length > 1) {
        for (let i = 0; i < 3; i++) { this.chooseNext(v); if (this.pathToPlayer(v, 0.45) < 0) break; }
      }
      return;
    }
    const clearW = v.halfWid + oHalfWid + 0.6;
    const offP = v.off + l; // the taxi, as an offset from my lane centre
    const leftRoom = (lp.lanes - 1 - lp.lane) * lw + lw / 2 - v.halfWid - 0.1;
    let rightRoom = lp.lane * lw + lw / 2 - v.halfWid - 0.1;
    // the other side of the road may be borrowed where there is road left to get back in before the junction
    if (!lp.edge.oneway && lp.len - v.s - f > 14) rightRoom += lw;

    for (let side = -1; side <= 1; side += 2) {
      const off = side < 0 ? Math.min(rest, offP - clearW) : Math.max(rest, offP + clearW);
      if (side < 0 ? off < -rightRoom : off > leftRoom) continue;
      if (this.passClear(v, off, f, l, oHalfLen)) { v.passing = true; v.passOff = off; v.passT = 0; return; }
    }
    v.passing = false;
  }

  /**
   * Round the taxi standing in or at a junction: look for a line, offset sideways from the path being driven, on
   * which this vehicle's body misses the taxi, stays on the carriageway and meets nothing solid.
   */
  private tryPassArc(v: Veh, f: number, l: number, oHalfLen: number): boolean {
    const ctx = this.ctx, city = ctx.city, pl = ctx.player, lp = v.lp;
    const to = v.nextLp ?? (v.nextLp = this.nextLane(v));
    if (!to) return false;
    const connLen = this.aheadArc(v, to);
    const px = pl.position.x, pz = pl.position.z, hx = Math.sin(pl.heading), hz = Math.cos(pl.heading);
    const need = v.halfWid + 0.8 + 0.75;
    const room = (q: LanePath, left: boolean) => (left ? q.lanes - 1 - q.lane : q.lane) * q.lw + q.lw / 2 - v.halfWid - 0.1;
    const l0 = room(lp, true), r0 = room(lp, false), l2 = room(to, true), r2 = room(to, false);
    const tail = Math.max(0, v.halfLen - v.halfWid);
    let shut = 0; // sides (1 = right, 2 = left) on which moving over from here would itself run into the taxi
    for (let k = 1; k <= 10; k++) {
      for (let side = -1; side <= 1; side += 2) {
        const off = v.off + side * k * 0.55, bit = side < 0 ? 1 : 2;
        if (shut & bit) continue;
        if (this.bodyGap(v, off) < 0.45) { shut |= bit; continue; }
        if (Math.abs(off) > 6) continue;
        let ok = true, past = false;
        for (let d = -tail; d <= 24 && ok && !past; d += 1) {
          const pt = this.aheadPoint(v, to, connLen, Math.max(0, v.s + d)), zone = this.ppZone;
          // inside the lanes of the carriageway, before the junction and after it
          if (d > 0 && ((zone === 0 && v.mode === 0 && (off < -r0 || off > l0)) || (zone === 2 && (off < -r2 || off > l2)))) { ok = false; break; }
          const x = pt.x + pt.dz * off, z = pt.z - pt.dx * off;
          const rx = x - px, rz = z - pz;
          const a = clamp(rx * hx + rz * hz, -1.25, 1.25);
          const ex = rx - hx * a, ez = rz - hz * a, d2 = ex * ex + ez * ez;
          if (d2 < need * need) ok = false;
          else if (d > 0 && (!city.onRoad(x, z, -v.halfWid * 0.6) || ctx.collision.blocked(x, z, v.halfWid))) ok = false;
          // clear once the taxi is well behind this point of the line
          else if (d > v.halfLen && d2 > 30 && rx * pt.dx + rz * pt.dz > 0) past = true;
        }
        if (ok && past && this.passClear(v, off, f, l, oHalfLen)) { v.passing = true; v.passOff = off; v.passT = 0; return true; }
      }
    }
    return false;
  }

  /** Is the strip at lane offset `off` free for long enough to get past the taxi (which is `f` ahead, `l` to the left)? */
  private passClear(v: Veh, off: number, f: number, l: number, oHalfLen: number): boolean {
    const ctx = this.ctx, lp = v.lp;
    const shift = off - v.off;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const reach = f + oHalfLen + v.halfLen + 4; // where this vehicle is clear in front of the taxi again
    // solid things on the way: parked rows, kerb furniture, walls
    const to = v.nextLp, connLen = v.mode === 1 || v.s + reach > lp.len ? this.aheadArc(v, to) : 0;
    for (let d = 1.5; d <= reach; d += 2) {
      const pt = this.aheadPoint(v, to, connLen, v.s + d);
      if (ctx.collision.blocked(pt.x + pt.dz * off, pt.z - pt.dx * off, v.halfWid)) { this.passWhy = 1; return false; }
    }
    const neigh = ctx.dynamics.query(v.x, v.z, 95, this.neigh, v.ent);
    for (let i = 0; i < neigh.length; i++) {
      const e = neigh[i];
      if (e.kind === 'player') continue;
      const rx = e.x - v.x, rz = e.z - v.z;
      const ef = rx * fx + rz * fz, el = rx * fz - rz * fx;
      const band = Math.abs(el - shift) < v.halfWid + e.radius + 0.7;
      if (e.kind === 'ped' || e.kind === 'animal') {
        if (ef > -2 && ef < reach + 3 && (band || (el > Math.min(0, shift) && el < Math.max(0, shift)))) { this.passWhy = 2; return false; }
        continue;
      }
      const cosD = Math.cos(e.heading - v.heading);
      // the taxi is itself queueing behind someone: stay in line
      if (cosD > 0.3 && e.speed < 1.5 && Math.abs(el - l) < 1.7 && ef > f && ef < f + oHalfLen + e.length / 2 + 7) { this.passWhy = 3; return false; }
      if (cosD < -0.3) {
        // oncoming: it must not arrive before the overtake is over (about four seconds)
        if (Math.abs(el - shift) < v.halfWid + e.radius + 0.45 && ef > -6 && ef < reach + 8 + e.speed * 4.2) { this.passWhy = 4; return false; }
        continue;
      }
      if (!band) continue;
      if (cosD > 0.3) {
        // alongside, or coming up behind in that strip (whoever queues behind me in my own line does not count)
        if (ef < -(v.halfLen + e.length / 2) && Math.abs(el) < Math.abs(el - shift)) continue;
        if (ef > -(v.halfLen + e.length / 2 + 3 + e.speed * 2.5) && ef < reach + e.length / 2) { this.passWhy = 5; return false; }
      }
      else if (Math.abs(ef) < reach + 14) { this.passWhy = 6; return false; } // crossing
    }
    return true;
  }

  private enterLane(v: Veh, to: LanePath, carry: number): void {
    const left = v.off;
    v.lp = to; v.s = Math.min(carry, to.len); v.seg = 0; v.mode = 0; v.connNode = -1;
    v.off = v.passing ? left : clamp(left, -to.lw / 2, to.lw / 2);
    v.yielding = false; v.yieldT = 0;
    this.chooseNext(v);
  }

  /** Squared distance between segments a-b and c-d on the ground plane (0 when they cross). */
  private segDist2(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
    const rX = bx - ax, rZ = bz - az, sX = dx - cx, sZ = dz - cz;
    const den = rX * sZ - rZ * sX;
    if (Math.abs(den) > 1e-9) {
      const t = ((cx - ax) * sZ - (cz - az) * sX) / den, u = ((cx - ax) * rZ - (cz - az) * rX) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
    }
    const pd = ptSeg2;
    return Math.min(pd(ax, az, cx, cz, dx, dz), pd(bx, bz, cx, cz, dx, dz), pd(cx, cz, ax, az, bx, bz), pd(dx, dz, ax, az, bx, bz));
  }

  /** Is there a stopped vehicle (or the taxi) sitting where `v` would come to rest at the start of lane `to`? */
  private laneMouthFull(v: Veh, to: LanePath): boolean {
    const need = v.t.len + 1.8;
    const neigh = this.ctx.dynamics.query(to.pts[0] + to.sdx * need * 0.5, to.pts[1] + to.sdz * need * 0.5, need * 0.5 + 7, this.neigh, v.ent);
    for (let i = 0; i < neigh.length; i++) {
      const e = neigh[i];
      if (e.kind === 'ped' || e.kind === 'animal') continue;
      if (e.kind === 'player') {
        const rx = e.x - to.pts[0], rz = e.z - to.pts[1];
        const f = rx * to.sdx + rz * to.sdz, l = rx * to.sdz - rz * to.sdx;
        if (Math.abs(e.speed) < 2 && f > -2 && f < need + 2 && Math.abs(l) < to.lw / 2 + 0.6) { this.exitBy = null; return true; }
        continue;
      }
      const o = e.data as Veh | undefined;
      if (!o || !o.active || o.speed > 2.2) continue;
      // on the lane mouth, turning into it, or (a short link between twin junctions) still trying to get off it
      if (o.mode === 0 ? o.lp === to && o.s - o.halfLen < need : o.nextLp === to || (o.lp === to && to.len < need + 2)) { this.exitBy = o; return true; }
    }
    return false;
  }

  /** Box-junction rule: true when `v` should hold at the line because its exit is full (tries the other lanes first). */
  private exitBlocked(v: Veh): boolean {
    const to = v.nextLp ?? (v.nextLp = this.nextLane(v));
    v.exitBlocker = null;
    if (!to) return false;
    if (!this.laneMouthFull(v, to)) return false;
    const first = this.exitBy;
    if (to.lanes > 1 && v.t.cls !== 'cart' && v.t.cls !== 'cycle') {
      for (let k = 0; k < to.lanes; k++) {
        if (k === to.lane) continue;
        const alt = this.lanes.get(to.edge, to.fwd, k);
        if (!this.laneMouthFull(v, alt)) { v.nextLp = alt; return false; }
      }
    }
    v.exitBlocker = first;
    return true;
  }

  /** True when this vehicle should wait at the mouth of an unsignalled junction. */
  private mustYield(v: Veh): boolean {
    const ctx = this.ctx, lp = v.lp, node = ctx.city.nodes[lp.endNode];
    const R = ctx.city.junctionRadius(lp.endNode);
    const to = v.nextLp ?? (v.nextLp = this.nextLane(v));
    if (!to) return false;
    // on the short link between twin junctions we are already in the box: get out of it rather than stop across it
    const onLink = lp.len < LINK_LEN;
    // my path across the junction, as a chord
    const ax = lp.pts[lp.n * 2 - 2], az = lp.pts[lp.n * 2 - 1], bx = to.pts[0], bz = to.pts[1];
    const neigh = ctx.dynamics.query(node.x, node.z, R + 24, this.neigh, v.ent);
    const myD = lp.len - v.s;
    for (let i = 0; i < neigh.length; i++) {
      const e = neigh[i];
      if (e.kind === 'ped' || e.kind === 'animal') continue;
      const dx = node.x - e.x, dz = node.z - e.z, d = Math.hypot(dx, dz);
      if (e.kind === 'player') {
        // the taxi: give way if it is in the junction or coming at it quickly
        if (d < R + 1) return true;
        const sp = Math.abs(e.speed);
        if (sp > 3 && d < R + 4 + sp * 1.6 && (Math.sin(e.heading) * dx + Math.cos(e.heading) * dz) / d > 0.8 && lp.rank < 5.5) return true;
        continue;
      }
      const o = e.data as Veh | undefined;
      if (!o || !o.active || o.lp.edge === lp.edge) continue;
      if (o.mode === 1) {
        if (o.connNode !== lp.endNode) continue;
        // already crossing: wait if its remaining path cuts across mine
        if (this.segDist2(ax, az, bx, bz, o.x, o.z, o.conn[NC * 2 - 2], o.conn[NC * 2 - 1]) < 2.6 * 2.6) return true;
        continue;
      }
      if (o.lp.endNode !== lp.endNode) continue;
      const oD = o.lp.len - o.s;
      if (o.speed < 0.8 && oD > o.halfLen + 3) continue; // queued further back
      if (oD > 6 + o.speed * 2.4) continue;
      const oTo = o.nextLp ?? (o.nextLp = this.nextLane(o));
      if (!oTo) continue;
      const ol = o.lp;
      if (this.segDist2(ax, az, bx, bz, ol.pts[ol.n * 2 - 2], ol.pts[ol.n * 2 - 1], oTo.pts[0], oTo.pts[1]) > 2.6 * 2.6) continue;
      if (onLink !== ol.len < LINK_LEN) { if (onLink) continue; return true; }
      // the major road goes first; between equals, whoever is closer (ties broken by id)
      if (ol.rank > lp.rank + 0.5) return true;
      if (ol.rank > lp.rank - 0.5 && (oD < myD - 1 || (Math.abs(oD - myD) <= 1 && o.id < v.id))) return true;
    }
    return false;
  }

  private tryLaneChange(v: Veh, fx: number, fz: number, lx: number, lz: number): void {
    const lp = v.lp;
    let dir = this.rng() < 0.5 ? 1 : -1; // +1 = towards the kerb (left)
    if (lp.lane + dir < 0 || lp.lane + dir >= lp.lanes) dir = -dir;
    if (v.turnDir > 0) dir = 1; else if (v.turnDir < 0) dir = -1;
    const nl = lp.lane + dir;
    if (nl < 0 || nl >= lp.lanes) return;
    const shift = dir * lp.lw;
    const neigh = this.ctx.dynamics.query(v.x, v.z, 14, this.neigh, v.ent);
    for (let i = 0; i < neigh.length; i++) {
      const e = neigh[i];
      const rx = e.x - v.x, rz = e.z - v.z;
      const f = rx * fx + rz * fz, l = rx * lx + rz * lz;
      if (Math.abs(l - shift) < v.halfWid + e.radius + 0.5 && f > -(v.halfLen + e.length / 2 + 2 + Math.max(0, e.speed - v.speed) * 1.5) && f < v.halfLen + e.length / 2 + 3 + v.speed * 0.6) return;
    }
    const to = this.lanes.get(lp.edge, lp.fwd, nl);
    if (to === lp) return; // that lane is not in use
    const s2 = clamp(v.s * (to.len / lp.len), 0, to.len);
    const pt = pathAt(to.pts, to.cum, to.n, s2, 0, this.pp2);
    // keep the body where it is: express the current position as an offset from the new lane
    const ox = v.x - v.pushX - pt.x, oz = v.z - v.pushZ - pt.z;
    v.off = ox * pt.dz - oz * pt.dx;
    v.lp = to; v.s = s2; v.seg = pt.seg; v.slowT = 0;
    v.nextLp = null;
  }

  // ------------------------------------------------------------------ frame

  update(dt: number): void {
    const ctx = this.ctx, p = ctx.player.position;
    this.frame++;
    ctx.camera.getWorldDirection(this.camDir);
    const cl = Math.hypot(this.camDir.x, this.camDir.z) || 1;
    this.camDir.x /= cl; this.camDir.z /= cl;

    // population
    const target = this.target;
    const jump = Number.isNaN(this.lastPX) ? Infinity : Math.hypot(p.x - this.lastPX, p.z - this.lastPZ);
    this.lastPX = p.x; this.lastPZ = p.z;
    if (this.fill) {
      this.fill = false;
      // whatever stands where the taxi has landed goes; after a long jump so does everything left behind, and the new
      // surroundings are filled at once (the normal trickle only adds vehicles out of sight)
      const far = jump > 60;
      for (let i = this.active.length - 1; i >= 0; i--) {
        const v = this.active[i], dx = v.x - p.x, dz = v.z - p.z;
        if (far ? dx * dx + dz * dz > 300 * 300 || this.inPlayerWay(v.x, v.z, 85, 50, 7) : this.inPlayerWay(v.x, v.z, 9 + v.halfLen, 8 + v.halfLen, 1.6 + v.halfWid)) this.despawn(v);
      }
      if (far) for (let i = 0; i < 2500 && this.active.length < target; i++) this.trySpawn(true);
    } else {
      for (let i = 0; i < 5 && this.active.length < target; i++) if (this.trySpawn(false)) break;
      if (this.active.length > target && this.frame % 20 === 0) {
        let far: Veh | null = null;
        for (const v of this.active) if (!far || v.dist2 > far.dist2) far = v;
        if (far && far.dist2 > 60 * 60) this.despawn(far);
      }
    }

    const night = ctx.env.night;
    const lampsOn = night > 0.35;
    let near = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const v = this.active[i];
      const dx = v.x - p.x, dz = v.z - p.z;
      v.dist2 = dx * dx + dz * dz;
      if (v.dist2 > 325 * 325 || !this.updateVeh(v, dt)) { this.despawn(v); continue; }
      if (v.dist2 < 70 * 70) near++;
      const t = v.t;
      const h = v.heading + v.spin;
      const oz = t.zOff ?? 0;
      const sh = Math.sin(h), ch = Math.cos(h);
      const mx = v.x + sh * oz, mz = v.z + ch * oz;
      v.lod = this.fleet.push(v.type, mx, LAYERS.road, mz, h, v.lean, v.r, v.g, v.b, v.brake, v.lod);
      if (v.dist2 < 130 * 130) this.blobs.add(v.x, LAYERS.road + 0.03, v.z, h, t.wid * 1.28, t.len * 1.12);
      // lamp glows
      if (v.dist2 < 260 * 260) {
        if (lampsOn && t.lamp[1] > 0) {
          const sx = t.lamp[0], sy = t.lamp[1], sz = t.lamp[2]; // (indexed: array destructuring goes through an iterator)
          if (sx > 0) {
            this.glows.add(mx + sh * sz + ch * sx, sy + 0.06, mz + ch * sz - sh * sx, sh, ch, 0, 1);
            this.glows.add(mx + sh * sz - ch * sx, sy + 0.06, mz + ch * sz + sh * sx, sh, ch, 0, 1);
          } else this.glows.add(mx + sh * sz, sy + 0.06, mz + ch * sz, sh, ch, 0, 0.8);
        }
        if (t.tail[1] > 0 && (lampsOn || v.brake > 0)) {
          const sx = t.tail[0], sy = t.tail[1], sz = t.tail[2];
          const k = v.brake > 0 ? (lampsOn ? 1 : 0.5) : 0.42;
          if (sx > 0) {
            this.glows.add(mx - sh * sz + ch * sx, sy + 0.06, mz - ch * sz - sh * sx, -sh, -ch, 1, k);
            this.glows.add(mx - sh * sz - ch * sx, sy + 0.06, mz - ch * sz + sh * sx, -sh, -ch, 1, k);
          } else this.glows.add(mx - sh * sz, sy + 0.06, mz - ch * sz, -sh, -ch, 1, k);
        }
      }
    }
    this.busy += (clamp(near / 22, 0, 1) - this.busy) * (1 - Math.exp(-dt));
  }
}
