// The player's taxi: a dynamic bicycle model with saturating tyres (so it under-steers at speed and slides on the
// handbrake), a four-speed engine curve, collision against the static world and against other moving things.
import type { GameContext } from '../../core/types';
import { LAYERS } from '../../core/types';
import type { CircleHit } from '../../core/collision';
import type { DynEntity } from '../../core/dynamics';
import { angleDiff, clamp, damp } from '../../core/geom';
import type { PlayerModel } from './playerModel';
import { TAXI, TAXI_DIMS } from './cars';
import type { VehicleAudio } from './audio';

/** Implemented by traffic vehicles so the player can shove them. */
export interface Shovable { mass: number; shove(ix: number, iz: number, impact: number): void }

const MASS = 1050, IZ = 1500, CG_F = 1.14, CG_R = 1.2, WHEELBASE = CG_F + CG_R, G = 9.81;
const GEAR_TOP = [9.6, 15.6, 21.6, 27.3]; // m/s at the red line in each gear
const GEAR_ACC = [4.7, 3.2, 2.15, 1.4]; // peak acceleration in each gear, m/s²
const CIRCLE_R = 0.78;
const CIRCLE_OFF = [1.22, 0, -1.22];

/** Normalised lateral tyre force against slip angle (rad): rises to 1 near 9°, then sags to ~0.86 when sliding. */
function tyre(alpha: number): number {
  return Math.sin(1.42 * Math.atan(7.2 * alpha));
}

export class PlayerCar {
  x = 0; z = 0; y: number = LAYERS.road;
  heading = 0;
  /** forward and leftward speed in the car's frame, m/s */
  vx = 0; vy = 0;
  yawRate = 0;
  /** front wheel angle, radians, positive = left */
  steer = 0;
  gear = 1;
  rpm = 0.1;
  load = 0;
  slip = 0;
  braking = false;
  reversing = false;
  onRoad = true;
  visible = true;
  readonly ent: DynEntity;

  private shiftT = 0;
  private stopT = 0;
  private roll = 0; private rollV = 0;
  private pitch = 0; private pitchV = 0;
  private heave = 0; private heaveV = 0;
  private lastAx = 0;
  private roadT = 0;
  private crashT = 0;
  private badT = 0;
  private bobPhase = 0;
  private hit: CircleHit = { x: 0, z: 0, hit: false, nx: 0, nz: 0, depth: 0, tag: '' };
  private neigh: DynEntity[] = [];
  private hornWas = false;
  private groundY: number = LAYERS.road;
  private sideY = 0;
  private offroadK = 0;

  constructor(private ctx: GameContext, private model: PlayerModel, private audio: VehicleAudio) {
    const p = ctx.player;
    this.x = p.position.x; this.z = p.position.z; this.heading = p.heading;
    this.ent = ctx.dynamics.add('player', TAXI_DIMS.width / 2, TAXI_DIMS.length);
    this.ent.data = { mass: MASS };
    p.object = model.root;
    this.sync(0);
  }

  get speedKmh(): number { return Math.hypot(this.vx, this.vy) * 3.6; }

  /** counts every jump (teleport, recovery), so the rest of the module can make room at the landing spot */
  jumps = 0;

  teleport(x: number, z: number, heading: number): void {
    this.jumps++;
    this.x = x; this.z = z; this.heading = heading;
    this.vx = this.vy = this.yawRate = 0; this.steer = 0; this.gear = 1;
    this.roll = this.pitch = this.heave = 0; this.rollV = this.pitchV = this.heaveV = 0;
    this.badT = 0;
    this.sync(0);
  }

  /** Put the car back on the nearest road, facing along it. */
  recover(): void {
    const { city } = this.ctx;
    const hit = city.nearestEdge(this.x, this.z, 600) ?? city.nearestEdge(0, 0, 3000);
    if (!hit) return;
    const e = hit.edge;
    const d0 = clamp(hit.d, Math.min(8, e.len / 2), Math.max(e.len - 8, e.len / 2));
    // try the kerb lane first, then lanes nearer the centre, sliding along the edge until the spot is actually free
    const lanes = city.laneCount(e);
    for (let step = 0; step < 14; step++) {
      const d = clamp(d0 + (step % 2 ? -1 : 1) * Math.ceil(step / 2) * 6, 2, Math.max(2, e.len - 2));
      const pt = city.edgePoint(e, d);
      for (let lane = lanes - 1; lane >= 0; lane--) {
        const off = city.laneOffset(e, lane, true);
        const x = pt.x + pt.dz * off, z = pt.z - pt.dx * off;
        const b = city.buildingAt(x, z);
        // (free over the whole length of the car, with a margin: never nose-to-tail with something parked)
        if ((b && b.kind !== 'roof' && !b.intrudes) || this.ctx.collision.blocked(x, z, 1.1) || this.ctx.collision.blocked(x + pt.dx * 2.6, z + pt.dz * 2.6, 1.0) || this.ctx.collision.blocked(x - pt.dx * 2.6, z - pt.dz * 2.6, 1.0) || !city.isLandExact(x, z)) continue;
        this.teleport(x, z, Math.atan2(pt.dx, pt.dz));
        return;
      }
    }
    const pt = city.edgePoint(e, d0);
    this.teleport(pt.x, pt.z, Math.atan2(pt.dx, pt.dz));
  }

  update(dt: number): void {
    const ctx = this.ctx, inp = ctx.input, env = ctx.env, city = ctx.city;
    const on = ctx.player.controlsEnabled;
    const throttleIn = on ? inp.throttle : 0, brakeIn = on ? inp.brake : 0, steerIn = on ? inp.steer : 0;
    const handbrake = on ? inp.handbrake : this.vx * this.vx < 0.01;

    // ---- surface (10 Hz)
    this.roadT -= dt;
    if (this.roadT <= 0) {
      this.roadT = 0.1;
      const hit = city.nearestEdge(this.x, this.z, 22);
      if (hit) {
        this.onRoad = hit.dist <= hit.edge.width / 2 + 0.3;
        const onWalk = !this.onRoad && hit.dist <= hit.edge.width / 2 + city.sidewalkWidth(hit.edge) + 0.3;
        this.groundY = this.onRoad ? LAYERS.road : onWalk && ctx.active.has('roads') ? LAYERS.sidewalk : LAYERS.road;
        // which side the kerb is on, for a little body lean while straddling it
        this.sideY = 0;
        ctx.player.roadName = hit.dist <= hit.edge.width / 2 + 6 ? hit.edge.name : '';
      } else { this.onRoad = false; this.groundY = LAYERS.road; ctx.player.roadName = ''; }
    }
    this.offroadK += ((this.onRoad ? 0 : 1) - this.offroadK) * damp(5, dt);

    // ---- grip
    const wet = clamp(env.wetness, 0, 1);
    const mu = (1.02 - 0.36 * wet) * (1 - 0.22 * this.offroadK);

    // ---- pedals -> drive / brake
    const speed = Math.abs(this.vx);
    let drive = 0, brake = 0;
    if (this.vx > 0.6) { drive = throttleIn; brake = brakeIn; this.stopT = 0; this.reversing = false; }
    else if (this.vx < -0.6) { drive = -brakeIn; brake = throttleIn; this.stopT = 0; this.reversing = true; }
    else {
      // nearly stopped: throttle pulls away, brake held for a moment selects reverse
      if (throttleIn > 0.05) { drive = throttleIn; this.reversing = false; this.stopT = 0; }
      else if (brakeIn > 0.05) {
        this.stopT += dt;
        if (this.stopT > 0.22 || this.reversing) { drive = -brakeIn; this.reversing = true; } else brake = brakeIn;
      } else { this.stopT = 0; if (speed < 0.3) brake = 0.3; }
    }
    if (!on) { drive = 0; brake = 1; } // nobody at the wheel (pause, boarding, alighting): brake to a stop
    this.braking = brake > 0.05 || (handbrake && speed > 0.5);

    // ---- gearbox
    if (this.reversing) this.gear = -1;
    else {
      if (this.gear < 1) this.gear = 1;
      const r = this.vx / GEAR_TOP[this.gear - 1];
      if (this.shiftT <= 0) {
        if (r > 0.9 && this.gear < 4 && drive > 0.2) { this.gear++; this.shiftT = 0.26; }
        else if (this.gear > 1 && this.vx < GEAR_TOP[this.gear - 2] * (drive > 0.8 ? 0.72 : 0.55)) { this.gear--; this.shiftT = 0.18; }
      }
    }
    this.shiftT -= dt;
    const shifting = this.shiftT > 0;
    let ax = 0;
    let rpmT: number;
    if (this.gear === -1) {
      const r = clamp(-this.vx / 7.2, 0, 1.1);
      if (drive < 0) ax = drive * 3.1 * (1 - r * r);
      rpmT = 0.12 + r * 0.6;
    } else {
      const r = clamp(this.vx / GEAR_TOP[this.gear - 1], 0, 1.1);
      const torque = 0.6 + 1.15 * r - 0.95 * r * r;
      const limiter = 1 - clamp((r - 0.965) / 0.06, 0, 1);
      if (drive > 0 && !shifting) ax = drive * GEAR_ACC[this.gear - 1] * torque * limiter;
      rpmT = Math.max(0.1, r * 0.92 + (this.gear === 1 && drive > 0 ? (1 - r) * 0.22 * drive : 0));
    }
    // traction limit (rear-wheel drive), worse in the wet
    ax = clamp(ax, -mu * G * 0.45, mu * G * 0.5);
    this.rpm += (rpmT - this.rpm) * damp(shifting ? 5 : 9, dt);
    this.load += ((shifting ? 0 : Math.abs(drive)) - this.load) * damp(8, dt);
    // resistances
    const sgn = this.vx > 0 ? 1 : this.vx < 0 ? -1 : 0;
    const dragAcc = 0.16 + 0.00088 * this.vx * this.vx + (drive === 0 ? 0.85 + 0.5 * this.rpm : 0) + this.offroadK * (0.7 + 0.12 * speed);
    const brakeAcc = brake * Math.min(9.6, mu * G * 0.98) + (handbrake ? 4.2 * mu : 0);

    // ---- steering: less lock the faster you go, a little self-centring towards the direction of slide
    const ayMax = mu * G * 0.96;
    const lockMax = Math.min(0.6, Math.atan((WHEELBASE * ayMax) / Math.max(1, this.vx * this.vx)) * 1.22 + 0.012);
    let steerT = -steerIn * lockMax;
    if (this.vx > 4) steerT += clamp(Math.atan2(this.vy, this.vx) * 0.55, -0.22, 0.22) * (steerIn === 0 ? 1 : 0.5);
    const rate = (Math.abs(steerT) < Math.abs(this.steer) ? 3.4 : 2.1 + 1.2 * clamp(1 - speed / 20, 0, 1)) * dt;
    this.steer += clamp(steerT - this.steer, -rate, rate);

    // ---- integrate
    const nSub = clamp(Math.ceil(dt / 0.006), 1, 10);
    const h = dt / nSub;
    const Nf = (MASS * G * CG_R) / WHEELBASE, Nr = (MASS * G * CG_F) / WHEELBASE;
    const muF = mu * 0.97, muR = mu * 1.06 * (handbrake ? 0.34 : 1) * (1 - 0.12 * clamp(Math.abs(ax) / 4, 0, 1));
    let slipSum = 0;
    const vx0 = this.vx;
    for (let i = 0; i < nSub; i++) {
      // longitudinal
      let vx = this.vx + ax * h;
      const res = (dragAcc + brakeAcc) * h;
      if (Math.abs(vx) <= res && drive === 0) vx = 0; else vx -= Math.sign(vx) * res;
      void sgn;
      // lateral: dynamic model above walking pace, kinematic below (and always in reverse)
      const delta = this.steer;
      const rk = (vx * Math.tan(delta)) / WHEELBASE, vyk = rk * CG_R;
      const k = clamp((vx - 2.5) / 3, 0, 1);
      let vy = this.vy, r = this.yawRate;
      if (k > 0) {
        const af = delta - Math.atan2(vy + CG_F * r, vx), ar = -Math.atan2(vy - CG_R * r, vx);
        const Ff = muF * Nf * tyre(af), Fr = muR * Nr * tyre(ar);
        const cd = Math.cos(delta);
        const dvy = (Ff * cd + Fr) / MASS - vx * r;
        const dr = (CG_F * Ff * cd - CG_R * Fr) / IZ;
        vx += (vy * r - (Ff * Math.sin(delta)) / MASS) * h * k;
        vy += dvy * h; r += dr * h;
        r -= r * 0.35 * h;
        slipSum += Math.max(0, Math.abs(ar) - 0.1) * 3 + Math.max(0, Math.abs(af) - 0.13) * 2.2;
        vy = vyk + (vy - vyk) * k; r = rk + (r - rk) * k;
      } else { vy = vyk; r = rk; }
      this.vx = vx; this.vy = vy; this.yawRate = r;
      this.heading += r * h;
      const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
      // world velocity = forward * vx + left * vy ; left = (cos h, -sin h)
      this.x += (sh * vx + ch * vy) * h;
      this.z += (ch * vx - sh * vy) * h;
      this.collideStatic();
    }
    this.slip = clamp(slipSum / nSub + (handbrake && speed > 3 ? 0.5 : 0) + (brake > 0.9 && speed > 6 ? 0.25 : 0), 0, 1) * (1 - this.offroadK * 0.7);
    this.collideDynamic();
    this.collideStatic();
    this.crashT -= dt;

    // ---- stuck somewhere impossible? go back to the road
    if (!city.inBounds(this.x, this.z, 1) || !city.isLandExact(this.x, this.z) || this.insideBuilding()) {
      this.badT += dt;
      if (this.badT > 0.8) this.recover();
    } else this.badT = 0;
    if (on && inp.justPressed('KeyR')) this.recover();

    // ---- body motion
    const axReal = (this.vx - vx0) / Math.max(dt, 1e-4);
    this.lastAx += (clamp(axReal, -12, 8) - this.lastAx) * damp(12, dt);
    const ayReal = clamp(this.vx * this.yawRate, -11, 11);
    const spring = (pos: number, vel: number, target: number, kS: number, kD: number): number => vel + ((target - pos) * kS - vel * kD) * dt;
    this.rollV = spring(this.roll, this.rollV, ayReal * 0.0085, 70, 9); this.roll += this.rollV * dt;
    this.pitchV = spring(this.pitch, this.pitchV, -this.lastAx * 0.0075, 60, 8); this.pitch += this.pitchV * dt;
    this.bobPhase += dt * (6 + speed * 1.7);
    const rough = 0.0035 + this.offroadK * 0.014;
    const bob = (Math.sin(this.bobPhase) + Math.sin(this.bobPhase * 2.31 + 1.3) * 0.6) * rough * clamp(speed / 6, 0, 1) + (this.rpm < 0.16 ? Math.sin(ctx.time * 38) * 0.0012 : 0);
    this.heaveV = spring(this.heave, this.heaveV, 0, 90, 10); this.heave += this.heaveV * dt;
    const yPrev = this.y;
    this.y += (this.groundY - this.y) * damp(14, dt);
    this.heaveV -= (this.y - yPrev) * 18; // mounting a kerb kicks the body

    // ---- horn
    const horn = on && inp.horn;
    if (horn && !this.hornWas) ctx.events.emit('horn', { x: this.x, z: this.z, source: 'player' });
    this.hornWas = horn;

    // ---- wheels
    const spin = (this.vx / TAXI.wheelR) * dt;
    for (const w of this.model.wheels) {
      if (w.front) { w.steer.rotation.y = this.steer; w.spin.rotation.x += spin; }
      else if (!(handbrake && speed > 0.3)) w.spin.rotation.x += spin;
    }
    const b = this.model.body;
    b.rotation.z = this.roll; b.rotation.x = this.pitch;
    b.position.y = this.heave + bob;
    this.sync(dt);
  }

  private insideBuilding(): boolean {
    const b = this.ctx.city.buildingAt(this.x, this.z);
    // a few footprints overlap a carriageway (their colliders are clipped there): being on the road is never "inside"
    return !!b && b.kind !== 'roof' && !this.ctx.city.onRoad(this.x, this.z, 0.1);
  }

  /** Writes the shared player state, the dynamics entity and the model transform. */
  private sync(_dt: number): void {
    const p = this.ctx.player, sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    p.position.set(this.x, this.y, this.z);
    p.heading = this.heading;
    p.speed = this.vx;
    p.velocity.set(sh * this.vx + ch * this.vy, 0, ch * this.vx - sh * this.vy);
    const e = this.ent;
    e.x = this.x; e.z = this.z; e.heading = this.heading; e.speed = this.vx;
    const r = this.model.root;
    r.position.set(this.x, this.y, this.z);
    r.rotation.y = this.heading;
    r.visible = this.visible;
  }

  private emitCrash(impact: number, cx: number, cz: number, what: 'building' | 'vehicle' | 'person' | 'prop'): void {
    if (impact < 1.3 || this.crashT > 0) return;
    this.crashT = 0.22;
    this.ctx.events.emit('crash', { x: cx, z: cz, impact, with: what });
    this.ctx.cameraRig.shake(clamp(impact / 13, 0.06, 1));
    this.audio.crash(impact);
    this.heaveV -= clamp(impact * 0.02, 0, 0.3);
    this.pitchV += clamp(impact * 0.03, 0, 0.5) * (this.vx >= 0 ? 1 : -1);
  }

  /** Applies a contact at circle `i`: push out by (px, pz), bounce off normal (nx, nz) against a body moving at (ovx, ovz). Returns the impulse magnitude per unit player mass. */
  private contact(off: number, px: number, pz: number, nx: number, nz: number, ovx: number, ovz: number, massRatio: number, restitution: number, friction: number): number {
    let sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    this.x += px; this.z += pz;
    // a push on one end also swings the car round, so it slides along walls instead of sticking
    const pl = px * ch - pz * sh; // leftward component of the push
    if (off !== 0) this.heading += clamp((0.55 * off * pl) / (off * off + 0.9), -0.12, 0.12);
    const wx = sh * this.vx + ch * this.vy, wz = ch * this.vx - sh * this.vy;
    const vn = (wx - ovx) * nx + (wz - ovz) * nz;
    if (vn >= 0) return 0;
    const j = -(1 + restitution) * vn * massRatio;
    let nwx = wx + nx * j, nwz = wz + nz * j;
    // scrub some tangential speed
    const tx = -nz, tz = nx;
    const vt = (nwx - ovx) * tx + (nwz - ovz) * tz;
    const scrub = clamp(friction * -vn, 0, Math.abs(vt)) * Math.sign(vt);
    nwx -= tx * scrub; nwz -= tz * scrub;
    sh = Math.sin(this.heading); ch = Math.cos(this.heading);
    this.vx = nwx * sh + nwz * ch;
    this.vy = nwx * ch - nwz * sh;
    const nl = nx * ch - nz * sh;
    this.yawRate += clamp(0.11 * off * nl * -vn, -1.6, 1.6);
    return j;
  }

  private collideStatic(): void {
    const col = this.ctx.collision, hit = this.hit;
    for (let i = 0; i < 3; i++) {
      const off = CIRCLE_OFF[i];
      const cx = this.x + Math.sin(this.heading) * off, cz = this.z + Math.cos(this.heading) * off;
      col.resolveCircle(cx, cz, CIRCLE_R, hit);
      if (!hit.hit) continue;
      const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
      const vn = -((sh * this.vx + ch * this.vy) * hit.nx + (ch * this.vx - sh * this.vy) * hit.nz);
      this.contact(off, hit.x - cx, hit.z - cz, hit.nx, hit.nz, 0, 0, 1, 0.16, 0.22);
      if (vn > 1.3) this.emitCrash(vn, cx, cz, hit.tag === 'prop' ? 'prop' : 'building');
    }
  }

  private collideDynamic(): void {
    const neigh = this.ctx.dynamics.query(this.x, this.z, 9, this.neigh, this.ent);
    for (let n = 0; n < neigh.length; n++) {
      const e = neigh[n];
      const ped = e.kind === 'ped' || e.kind === 'animal';
      const half = ped ? 0 : Math.max(0, e.length / 2 - e.radius);
      const ax = Math.sin(e.heading), az = Math.cos(e.heading);
      for (let i = 0; i < 3; i++) {
        const off = CIRCLE_OFF[i];
        const cx = this.x + Math.sin(this.heading) * off, cz = this.z + Math.cos(this.heading) * off;
        // closest point on the other thing's spine
        let t = (cx - e.x) * ax + (cz - e.z) * az;
        t = t < -half ? -half : t > half ? half : t;
        const qx = e.x + ax * t, qz = e.z + az * t;
        let dx = cx - qx, dz = cz - qz;
        const rr = CIRCLE_R + e.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-3;
        dx /= d; dz /= d;
        const pen = rr - d;
        if (ped) {
          // people are soft: the car is nudged away and loses speed, the people module decides what the person does
          const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
          const vn = -((sh * this.vx + ch * this.vy) * dx + (ch * this.vx - sh * this.vy) * dz);
          this.contact(off, dx * pen * 0.35, dz * pen * 0.35, dx, dz, 0, 0, 0.5, 0, 0.1);
          if (vn > 1.3) this.emitCrash(vn, qx, qz, 'person');
          continue;
        }
        const data = e.data as Partial<Shovable> | undefined;
        const mo = data && typeof data.mass === 'number' ? data.mass : 1000;
        const ratio = mo / (MASS + mo);
        const ovx = ax * e.speed, ovz = az * e.speed;
        const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
        const vn = -(((sh * this.vx + ch * this.vy) - ovx) * dx + ((ch * this.vx - sh * this.vy) - ovz) * dz);
        const j = this.contact(off, dx * pen * Math.max(0.55, ratio), dz * pen * Math.max(0.55, ratio), dx, dz, ovx, ovz, ratio, 0.22, 0.25);
        if (data && typeof data.shove === 'function') {
          // equal and opposite (scaled by the mass ratio), plus the share of the overlap we did not take
          const k = (j * MASS) / mo;
          data.shove(-dx * (k + pen * (1 - Math.max(0.55, ratio)) * 4), -dz * (k + pen * (1 - Math.max(0.55, ratio)) * 4), Math.max(0, vn));
        }
        if (vn > 1.3) this.emitCrash(vn, qx, qz, 'vehicle');
      }
    }
  }
}

export { angleDiff };
