// Street dogs trotting along the footpaths and the pigeon flocks that lift off when the taxi comes close.
// (Sleeping dogs and cows are static props, see props.ts / statics.ts.)
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import type { DynEntity } from '../../core/dynamics';
import { angleDiff } from '../../core/geom';
import { K_SIDEWALK, type LanePos, type Nav } from './nav';
import type { View } from './view';

// ------------------------------------------------------------------------------------------------ dogs

function dogGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], leg: number[] = [], idx: number[] = [], col: number[] = [];
  const blob = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, l: number, pz: number, shade = 1, seg = 7, rings = 5) => {
    const base = pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const ph = (i / rings) * Math.PI, sp = Math.sin(ph), cp = Math.cos(ph);
      for (let j = 0; j < seg; j++) {
        const th = (j / seg) * Math.PI * 2, nx = sp * Math.cos(th), nz = sp * Math.sin(th);
        pos.push(cx + nx * rx, cy + cp * ry, cz + nz * rz); nrm.push(nx, cp, nz); leg.push(l, pz); col.push(shade, shade, shade);
      }
    }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      const j2 = (j + 1) % seg, a = base + i * seg + j, b = base + i * seg + j2, c = base + (i + 1) * seg + j, d = base + (i + 1) * seg + j2;
      if (i > 0) idx.push(a, b, c);
      if (i < rings - 1) idx.push(b, d, c);
    }
  };
  blob(0, 0.43, 0, 0.1, 0.105, 0.3, 0, 0); // body
  blob(0, 0.45, 0.2, 0.105, 0.115, 0.14, 0, 0); // chest
  blob(0, 0.55, 0.34, 0.06, 0.075, 0.12, 0, 0); // neck
  blob(0, 0.62, 0.43, 0.062, 0.058, 0.085, 5, 0); // head
  blob(0, 0.595, 0.53, 0.034, 0.03, 0.06, 5, 0, 0.75); // muzzle
  for (const s of [-1, 1]) blob(s * 0.048, 0.675, 0.4, 0.018, 0.04, 0.025, 5, 0, 0.8, 4, 3); // ears
  // tail: curls up over the back
  blob(0, 0.52, -0.3, 0.02, 0.02, 0.09, 6, 0, 0.9, 4, 3);
  blob(0, 0.6, -0.36, 0.018, 0.07, 0.025, 6, 0, 0.9, 4, 3);
  // legs 1..4: FL, FR, BL, BR; pivot at the shoulder / hip
  const legs: [number, number][] = [[1, 0.21], [-1, 0.21], [1, -0.22], [-1, -0.22]];
  legs.forEach(([s, z], i) => {
    blob(s * 0.062, 0.3, z, 0.03, 0.14, 0.038, i + 1, z, 0.95, 5, 4);
    blob(s * 0.062, 0.1, z + 0.01, 0.022, 0.1, 0.026, i + 1, z, 0.9, 5, 3);
    blob(s * 0.062, 0.02, z + 0.025, 0.024, 0.02, 0.04, i + 1, z, 0.85, 4, 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aLeg', new THREE.Float32BufferAttribute(leg, 2));
  g.setIndex(idx);
  return g;
}

const DOG_GLSL = /* glsl */ `
vec3 pPos = position;
vec3 pNrm = normal;
{
  float ph = iDog.x, g = iDog.y;
  int l = int(aLeg.x + 0.5);
  if (l >= 1 && l <= 4) {
    // trot: diagonal pairs together
    float off = (l == 1 || l == 4) ? 0.0 : 3.14159;
    float a = 0.55 * g * sin(ph + off);
    float c = cos(a), s = sin(a);
    vec2 q = vec2(pPos.y - 0.42, pPos.z - aLeg.y);
    pPos.y = 0.42 + q.x * c - q.y * s; pPos.z = aLeg.y + q.x * s + q.y * c;
    pNrm.yz = vec2(pNrm.y * c - pNrm.z * s, pNrm.y * s + pNrm.z * c);
  } else if (l == 5) {
    pPos.y += 0.012 * g * sin(ph * 2.0) - 0.06 * iDog.z;   // head bobs; drops when sniffing
    pPos.z += 0.03 * iDog.z;
  } else if (l == 6) {
    pPos.x += 0.05 * sin(uTime * 9.0 + ph) * (pPos.y - 0.5) * 4.0 * iDog.w;
  }
  pPos.y += 0.012 * g * abs(sin(ph));
}
`;

const DOGS = 8;
const COATS = [0xb08a5a, 0x6a4a2e, 0x2e2a28, 0xd8c8a8, 0x9a7448, 0x8a6a4a];

export class Dogs {
  private mesh: THREE.InstancedMesh;
  private anim: Float32Array;
  private uniforms = { uTime: { value: 0 } };
  private n = 0;
  private alive = new Uint8Array(DOGS);
  private lane = new Int32Array(DOGS); private d = new Float32Array(DOGS); private dir = new Int8Array(DOGS); private lat = new Float32Array(DOGS); private seg = new Int16Array(DOGS);
  private x = new Float32Array(DOGS); private z = new Float32Array(DOGS); private y = new Float32Array(DOGS); private hd = new Float32Array(DOGS);
  private nx = new Float32Array(DOGS); private nz = new Float32Array(DOGS);
  private spd = new Float32Array(DOGS); private pause = new Float32Array(DOGS); private next = new Float32Array(DOGS);
  private phase = new Float32Array(DOGS); private gait = new Float32Array(DOGS); private sniff = new Float32Array(DOGS);
  private offX = new Float32Array(DOGS); private offZ = new Float32Array(DOGS); private dash = new Float32Array(DOGS); private dvx = new Float32Array(DOGS); private dvz = new Float32Array(DOGS);
  private linkT = new Float32Array(DOGS); private tx = new Float32Array(DOGS); private tz = new Float32Array(DOGS); private toPort = new Int32Array(DOGS).fill(-1);
  private size = new Float32Array(DOGS);
  private dyn: (DynEntity | null)[] = new Array(DOGS).fill(null);
  private pos: LanePos = { x: 0, z: 0, dx: 0, dz: 1, seg: 0 };
  private outD = { d: 0 };
  private rng: () => number;
  private m4 = new THREE.Matrix4();
  private col = new THREE.Color();

  constructor(private ctx: GameContext, private nav: Nav, private view: View) {
    this.rng = ctx.rng('people-dogs');
    const geo = dogGeometry();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const inject = (shader: { uniforms: Record<string, unknown>; vertexShader: string }, withNormal: boolean) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLeg;\nattribute vec4 iDog;\nuniform float uTime;');
      if (withNormal) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', DOG_GLSL + '\nvec3 objectNormal = pNrm;').replace('#include <begin_vertex>', 'vec3 transformed = pPos;');
      else shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', DOG_GLSL + '\nvec3 transformed = pPos;');
    };
    mat.onBeforeCompile = (s) => inject(s, true);
    mat.customProgramCacheKey = () => 'people-dog';
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => inject(s, false);
    depth.customProgramCacheKey = () => 'people-dog-depth';
    this.mesh = new THREE.InstancedMesh(geo, mat, DOGS);
    this.mesh.customDepthMaterial = depth;
    const a = new THREE.InstancedBufferAttribute(new Float32Array(DOGS * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iDog', a);
    this.anim = a.array as Float32Array;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < DOGS; i++) this.mesh.setColorAt(i, this.col.setHex(COATS[i % COATS.length]));
    this.mesh.castShadow = ctx.quality !== 'low';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = 'people-dogs';
    ctx.scene.add(this.mesh);
  }

  private spawn(i: number, initial: boolean): void {
    const r = this.rng, v = this.view;
    const ang = r() * Math.PI * 2, rad = initial ? 15 + r() * 110 : 60 + r() * 75;
    const px = v.focusX + Math.sin(ang) * rad, pz = v.focusZ + Math.cos(ang) * rad;
    if (!initial && v.inView(px, pz) && rad < 100) return;
    const lane = this.nav.nearestSidewalk(px, pz, 40, this.outD, r() < 0.5 ? 1 : -1);
    if (!lane) return;
    this.alive[i] = 1; this.lane[i] = lane.id; this.d[i] = this.outD.d; this.dir[i] = r() < 0.5 ? 1 : -1; this.seg[i] = 0;
    this.lat[i] = lane.half * (0.3 + r() * 0.7) * (r() < 0.7 ? 1 : -1);
    this.spd[i] = 1.5 + r() * 0.9; this.pause[i] = 0; this.next[i] = 4 + r() * 10; this.size[i] = 0.85 + r() * 0.3;
    this.offX[i] = this.offZ[i] = 0; this.dash[i] = 0; this.toPort[i] = -1;
    const p = this.nav.at(lane, this.d[i], this.lat[i], this.pos);
    this.x[i] = this.nx[i] = p.x; this.z[i] = this.nz[i] = p.z; this.y[i] = lane.y; this.hd[i] = Math.atan2(p.dx * this.dir[i], p.dz * this.dir[i]);
  }

  private kill(i: number): void {
    this.alive[i] = 0;
    if (this.dyn[i]) { this.ctx.dynamics.remove(this.dyn[i]!); this.dyn[i] = null; }
  }

  update(dt: number, time: number): void {
    const ctx = this.ctx, nav = this.nav, v = this.view, r = this.rng;
    const want = ctx.quality === 'low' ? 4 : DOGS;
    const pl = ctx.player, plx = pl.position.x, plz = pl.position.z;
    const sp = Math.abs(pl.speed), sg = pl.speed >= 0 ? 1 : -1, fx = Math.sin(pl.heading) * sg, fz = Math.cos(pl.heading) * sg;
    this.uniforms.uTime.value = time;
    let n = 0;
    for (let i = 0; i < want; i++) {
      if (!this.alive[i]) { if (r() < 0.05) this.spawn(i, time < 3); if (!this.alive[i]) continue; }
      const fdx = this.x[i] - v.focusX, fdz = this.z[i] - v.focusZ;
      if (fdx * fdx + fdz * fdz > 170 * 170) { this.kill(i); continue; }
      const ox = this.x[i], oz = this.z[i];
      // the taxi: bolt out of its path
      const rx = this.x[i] - plx, rz = this.z[i] - plz;
      if (this.dash[i] <= 0 && sp > 1) {
        const along = rx * fx + rz * fz, lat = rx * fz - rz * fx;
        if (along > -2 && lat < 1.4 && lat > -1.4 && (along - 2.1) / sp < 0.9) {
          const side = lat >= 0 ? 1 : -1;
          this.dvx[i] = fz * side * 6.5; this.dvz[i] = -fx * side * 6.5; this.dash[i] = (1.9 - lat * side) / 6.5; this.pause[i] = 0;
        }
      }
      if (this.dash[i] > 0) {
        this.dash[i] -= dt;
        const ax = this.offX[i] + this.dvx[i] * dt, az = this.offZ[i] + this.dvz[i] * dt;
        if (!ctx.city.buildingAt(this.nx[i] + ax, this.nz[i] + az)) { this.offX[i] = ax; this.offZ[i] = az; }
      } else if (this.pause[i] > 0) {
        this.pause[i] -= dt;
      } else {
        const lane = nav.lane(this.lane[i]);
        if (!lane) { this.kill(i); continue; }
        if (this.toPort[i] >= 0) {
          // cutting a corner to the next footpath
          const dx = this.tx[i] - this.nx[i], dz = this.tz[i] - this.nz[i], l = Math.hypot(dx, dz), st = this.spd[i] * dt;
          if (l <= st) {
            const nl = nav.portLane(this.toPort[i]);
            if (!nl) { this.kill(i); continue; }
            const end = this.toPort[i] & 1;
            this.lane[i] = nl.id; this.d[i] = end ? nl.d1 : nl.d0; this.dir[i] = end ? -1 : 1; this.seg[i] = 0; this.toPort[i] = -1;
            this.lat[i] = Math.max(-nl.half, Math.min(nl.half, this.lat[i]));
          } else { this.nx[i] += (dx / l) * st; this.nz[i] += (dz / l) * st; }
        } else {
          let d = this.d[i] + this.dir[i] * this.spd[i] * dt;
          if (d >= lane.d1 || d <= lane.d0 || nav.okAt(lane, d + this.dir[i] * 3) === 0) {
            const end = this.dir[i] > 0 ? 1 : 0;
            const port = lane.kind === K_SIDEWALK && (d >= lane.d1 || d <= lane.d0) ? nav.partner(lane.id * 2 + end) : -1;
            const pp = port >= 0 ? nav.portPos(port, this.pos) : null;
            if (pp && r() < 0.8) { this.toPort[i] = port; this.tx[i] = pp.x; this.tz[i] = pp.z; }
            else this.dir[i] = -this.dir[i] as 1 | -1;
            d = Math.min(lane.d1, Math.max(lane.d0, d));
          }
          this.d[i] = d;
          const p = nav.at(lane, d, this.lat[i], this.pos, this.seg[i]);
          this.seg[i] = p.seg; this.nx[i] = p.x; this.nz[i] = p.z; this.y[i] = lane.y;
          this.next[i] -= dt;
          if (this.next[i] <= 0) { this.next[i] = 5 + r() * 14; this.pause[i] = 1.5 + r() * 4; }
        }
        const ol = Math.hypot(this.offX[i], this.offZ[i]);
        if (ol > 0.001) { const k = Math.max(0, ol - 1.5 * dt) / ol; this.offX[i] *= k; this.offZ[i] *= k; }
      }
      const x = this.nx[i] + this.offX[i], z = this.nz[i] + this.offZ[i];
      this.x[i] = x; this.z[i] = z;
      const mx = x - ox, mz = z - oz, moved = Math.hypot(mx, mz), speed = moved / dt;
      const g = Math.min(1.6, speed / 1.8);
      this.gait[i] += (g - this.gait[i]) * Math.min(1, dt * 8);
      this.phase[i] = (this.phase[i] + moved * 11 / this.size[i]) % 6283.18;
      if (speed > 0.2) this.hd[i] += angleDiff(Math.atan2(mx, mz), this.hd[i]) * Math.min(1, dt * 9);
      const sn = this.pause[i] > 0 ? 1 : 0;
      this.sniff[i] += (sn - this.sniff[i]) * Math.min(1, dt * 4);

      const pd2 = rx * rx + rz * rz;
      if (pd2 < 45 * 45) {
        let e = this.dyn[i];
        if (!e) e = this.dyn[i] = ctx.dynamics.add('animal', 0.25, 0);
        e.x = x; e.z = z; e.heading = this.hd[i]; e.speed = speed;
      } else if (this.dyn[i] && pd2 > 52 * 52) { ctx.dynamics.remove(this.dyn[i]!); this.dyn[i] = null; }

      if (v.lod(x, z) < 0) continue;
      const s = this.size[i], c = Math.cos(this.hd[i]), si = Math.sin(this.hd[i]);
      const m = this.mesh.instanceMatrix.array as Float32Array, o = n * 16;
      m[o] = c * s; m[o + 1] = 0; m[o + 2] = -si * s; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = si * s; m[o + 9] = 0; m[o + 10] = c * s; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = this.y[i]; m[o + 14] = z; m[o + 15] = 1;
      this.anim[n * 4] = this.phase[i]; this.anim[n * 4 + 1] = this.gait[i]; this.anim[n * 4 + 2] = this.sniff[i]; this.anim[n * 4 + 3] = 1 - this.sniff[i] * 0.5;
      this.mesh.setColorAt(n, this.col.setHex(COATS[i % COATS.length]));
      n++;
    }
    this.n = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      (this.mesh.geometry.getAttribute('iDog') as THREE.InstancedBufferAttribute).needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  count(): number { let c = 0; for (let i = 0; i < DOGS; i++) c += this.alive[i]; return c; }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}

// ------------------------------------------------------------------------------------------------ pigeons

function pigeonGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], wing: number[] = [], idx: number[] = [];
  const blob = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, c: [number, number, number]) => {
    const base = pos.length / 3, seg = 5, rings = 3;
    for (let i = 0; i <= rings; i++) {
      const ph = (i / rings) * Math.PI, sp = Math.sin(ph), cp = Math.cos(ph);
      for (let j = 0; j < seg; j++) {
        const th = (j / seg) * Math.PI * 2, nx = sp * Math.cos(th), nz = sp * Math.sin(th);
        pos.push(cx + nx * rx, cy + cp * ry, cz + nz * rz); nrm.push(nx, cp, nz); col.push(c[0], c[1], c[2]); wing.push(0);
      }
    }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      const j2 = (j + 1) % seg, a = base + i * seg + j, b = base + i * seg + j2, c2 = base + (i + 1) * seg + j, d = base + (i + 1) * seg + j2;
      if (i > 0) idx.push(a, b, c2);
      if (i < rings - 1) idx.push(b, d, c2);
    }
  };
  const grey: [number, number, number] = [0.32, 0.34, 0.38], dark: [number, number, number] = [0.14, 0.15, 0.18], neck: [number, number, number] = [0.2, 0.3, 0.28];
  blob(0, 0.09, 0, 0.05, 0.05, 0.09, grey);
  blob(0, 0.15, 0.08, 0.028, 0.035, 0.03, neck);
  blob(0, 0.185, 0.1, 0.024, 0.022, 0.028, dark);
  blob(0, 0.08, -0.11, 0.03, 0.012, 0.06, dark);
  // wings: two flat triangles each, hinged along the body
  for (const s of [-1, 1]) {
    const b0 = pos.length / 3;
    const pts = [[s * 0.04, 0.11, 0.06], [s * 0.04, 0.11, -0.07], [s * 0.26, 0.11, -0.01], [s * 0.15, 0.11, -0.1]];
    for (let k = 0; k < 2; k++) for (const p of pts) { pos.push(p[0], p[1], p[2]); nrm.push(0, k ? -1 : 1, 0); col.push(k ? 0.42 : 0.27, k ? 0.43 : 0.29, k ? 0.46 : 0.33); wing.push(s * Math.min(1, Math.abs(p[0]) > 0.05 ? 1 : 0.0001)); }
    if (s > 0) { idx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3, b0 + 4, b0 + 5, b0 + 6, b0 + 5, b0 + 7, b0 + 6); }
    else { idx.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2, b0 + 4, b0 + 6, b0 + 5, b0 + 5, b0 + 6, b0 + 7); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setIndex(idx);
  return g;
}

const BIRD_GLSL = /* glsl */ `
vec3 pPos = position;
if (aWing != 0.0) {
  float sgn = sign(aWing);
  float tip = step(0.5, abs(aWing));
  float hx = sgn * 0.04;
  // in the air: beat about the shoulder line
  float a = 0.95 * sin(uTime * 26.0 + iBird.y) * sgn;
  vec2 q = vec2(pPos.x - hx, pPos.y - 0.11);
  float c = cos(a), s = sin(a);
  vec3 fly = vec3(hx + (q.x * c - q.y * s) * tip + q.x * (1.0 - tip), 0.11 + (q.x * s + q.y * c) * tip, pPos.z);
  // on the ground: folded flat along the flank, tips crossing over the tail
  vec3 fold = vec3(sgn * (0.046 - 0.03 * tip * smoothstep(-0.02, -0.1, pPos.z)), 0.105 - 0.035 * tip, pPos.z * 1.25 - 0.03 * tip);
  pPos = mix(fold, fly, iBird.x);
}
`;

const PER_FLOCK = 44;
const B_GROUND = 0, B_FLEE = 1, B_CIRCLE = 2, B_LAND = 3;

export class Pigeons {
  private mesh: THREE.InstancedMesh;
  private anim: Float32Array;
  private uniforms = { uTime: { value: 0 } };
  private nF: number;
  private N: number;
  private fx: Float32Array; private fz: Float32Array; private fy: Float32Array; private fState: Uint8Array; private fTimer: Float32Array;
  private x: Float32Array; private y: Float32Array; private z: Float32Array; private hd: Float32Array; private pitch: Float32Array;
  private tx: Float32Array; private tz: Float32Array; private mode: Uint8Array; private t: Float32Array; private ang: Float32Array; private rad: Float32Array; private alt: Float32Array; private flap: Float32Array;
  private vx: Float32Array; private vy: Float32Array; private vz: Float32Array;
  private rng: () => number;
  /** set to a flock centre for one frame when it takes off (for the wing-clatter sound) */
  burst = false; burstX = 0; burstZ = 0;

  constructor(private ctx: GameContext, private view: View, spots: number[]) {
    this.rng = ctx.rng('people-pigeons');
    const per = ctx.quality === 'low' ? 20 : PER_FLOCK;
    this.nF = Math.floor(spots.length / 3);
    const N = this.N = this.nF * per;
    const f = (n: number) => new Float32Array(n);
    this.fx = f(this.nF); this.fz = f(this.nF); this.fy = f(this.nF); this.fState = new Uint8Array(this.nF); this.fTimer = f(this.nF);
    this.x = f(N); this.y = f(N); this.z = f(N); this.hd = f(N); this.pitch = f(N); this.tx = f(N); this.tz = f(N); this.mode = new Uint8Array(N); this.t = f(N);
    this.ang = f(N); this.rad = f(N); this.alt = f(N); this.flap = f(N); this.vx = f(N); this.vy = f(N); this.vz = f(N);
    const r = this.rng;
    for (let k = 0; k < this.nF; k++) {
      this.fx[k] = spots[k * 3]; this.fz[k] = spots[k * 3 + 1]; this.fy[k] = spots[k * 3 + 2];
      for (let j = 0; j < per; j++) {
        const i = k * per + j, a = r() * 6.283, d = Math.sqrt(r()) * 4.2;
        this.x[i] = this.tx[i] = this.fx[k] + Math.sin(a) * d; this.z[i] = this.tz[i] = this.fz[k] + Math.cos(a) * d; this.y[i] = this.fy[k];
        this.hd[i] = r() * 6.283; this.t[i] = r() * 3;
      }
    }
    const geo = pigeonGeometry();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.uniforms.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aWing;\nattribute vec2 iBird;\nuniform float uTime;')
        .replace('#include <begin_vertex>', BIRD_GLSL + '\nvec3 transformed = pPos;');
    };
    mat.customProgramCacheKey = () => 'people-pigeon';
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, N));
    const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, N) * 2), 2);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iBird', a);
    this.anim = a.array as Float32Array;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = 'people-pigeons';
    ctx.scene.add(this.mesh);
  }

  update(dt: number, time: number): void {
    this.burst = false;
    if (!this.N) return;
    const v = this.view, r = this.rng, per = this.N / this.nF;
    const pl = this.ctx.player, plx = pl.position.x, plz = pl.position.z, sp = Math.abs(pl.speed);
    this.uniforms.uTime.value = time;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    let n = 0;
    for (let k = 0; k < this.nF; k++) {
      const cx = this.fx[k], cz = this.fz[k], gy = this.fy[k];
      const dc = Math.hypot(cx - v.cx, cz - v.cz);
      if (dc > 260 && this.fState[k] === 0) continue;
      const pd = Math.hypot(cx - plx, cz - plz);
      // the taxi coming close sends the whole flock up
      if (this.fState[k] === 0 && ((pd < 13 && sp > 1.5) || pd < 6)) {
        this.fState[k] = 1; this.fTimer[k] = 9 + r() * 5;
        this.burst = true; this.burstX = cx; this.burstZ = cz;
        for (let j = 0; j < per; j++) {
          const i = k * per + j;
          if (this.mode[i] !== B_GROUND) continue;
          this.mode[i] = B_FLEE; this.t[i] = -r() * 0.35;
          let ax = this.x[i] - plx, az = this.z[i] - plz;
          const l = Math.hypot(ax, az) || 1;
          ax = ax / l + (r() - 0.5) * 0.9; az = az / l + (r() - 0.5) * 0.9;
          const s = 5 + r() * 4;
          this.vx[i] = ax * s; this.vz[i] = az * s; this.vy[i] = 3.5 + r() * 3.5;
          this.rad[i] = 10 + r() * 12; this.alt[i] = 7 + r() * 7;
        }
      } else if (this.fState[k] === 1) {
        this.fTimer[k] -= dt;
        if (this.fTimer[k] <= 0 && pd > 22) {
          this.fState[k] = 0;
          for (let j = 0; j < per; j++) {
            const i = k * per + j;
            if (this.mode[i] === B_GROUND) continue;
            this.mode[i] = B_LAND; const a = r() * 6.283, d = Math.sqrt(r()) * 4.2;
            this.tx[i] = cx + Math.sin(a) * d; this.tz[i] = cz + Math.cos(a) * d; this.t[i] = -r() * 2.5;
          }
        }
      }
      for (let j = 0; j < per; j++) {
        const i = k * per + j;
        let wantFlap = 0;
        switch (this.mode[i]) {
          case B_GROUND: {
            // peck about: short walks between pauses
            this.t[i] -= dt;
            const dx = this.tx[i] - this.x[i], dz = this.tz[i] - this.z[i], l = Math.hypot(dx, dz);
            if (l > 0.03) {
              const st = Math.min(l, 0.28 * dt);
              this.x[i] += (dx / l) * st; this.z[i] += (dz / l) * st;
              this.hd[i] += angleDiff(Math.atan2(dx, dz), this.hd[i]) * Math.min(1, dt * 6);
              this.pitch[i] = 0.12 * Math.sin(time * 14 + i);
            } else {
              this.pitch[i] = Math.max(0, Math.sin(time * 5 + i * 1.7)) * 0.5; // head down, pecking
              if (this.t[i] <= 0) {
                this.t[i] = 1 + r() * 4;
                const a = r() * 6.283, d = 0.2 + r() * 0.9;
                let nx = this.x[i] + Math.sin(a) * d, nz = this.z[i] + Math.cos(a) * d;
                if (Math.hypot(nx - cx, nz - cz) > 4.6) { nx = cx + (nx - cx) * 0.8; nz = cz + (nz - cz) * 0.8; }
                this.tx[i] = nx; this.tz[i] = nz;
              }
            }
            this.y[i] = gy;
            break;
          }
          case B_FLEE: {
            this.t[i] += dt;
            if (this.t[i] < 0) break;
            wantFlap = 1;
            this.x[i] += this.vx[i] * dt; this.z[i] += this.vz[i] * dt; this.y[i] += this.vy[i] * dt;
            this.hd[i] = Math.atan2(this.vx[i], this.vz[i]); this.pitch[i] = -0.5;
            if (this.t[i] > 1.6) { this.mode[i] = B_CIRCLE; this.ang[i] = Math.atan2(this.x[i] - cx, this.z[i] - cz); }
            break;
          }
          case B_CIRCLE: {
            wantFlap = 1;
            // wheel round the square together
            this.ang[i] += (8.5 / this.rad[i]) * dt;
            const gx = cx + Math.sin(this.ang[i]) * this.rad[i], gz = cz + Math.cos(this.ang[i]) * this.rad[i];
            const k2 = Math.min(1, dt * 1.6);
            const ox = this.x[i], oz = this.z[i];
            this.x[i] += (gx - ox) * k2; this.z[i] += (gz - oz) * k2; this.y[i] += (gy + this.alt[i] + Math.sin(time * 0.9 + i) * 1.2 - this.y[i]) * Math.min(1, dt * 0.9);
            this.hd[i] += angleDiff(Math.atan2(this.x[i] - ox, this.z[i] - oz), this.hd[i]) * Math.min(1, dt * 6);
            this.pitch[i] = -0.1;
            break;
          }
          case B_LAND: {
            this.t[i] += dt;
            if (this.t[i] < 0) {
              wantFlap = 1;
              this.ang[i] += (8.5 / this.rad[i]) * dt;
              const gx = cx + Math.sin(this.ang[i]) * this.rad[i], gz = cz + Math.cos(this.ang[i]) * this.rad[i];
              const ox = this.x[i], oz = this.z[i];
              this.x[i] += (gx - ox) * Math.min(1, dt * 1.6); this.z[i] += (gz - oz) * Math.min(1, dt * 1.6);
              this.hd[i] += angleDiff(Math.atan2(this.x[i] - ox, this.z[i] - oz), this.hd[i]) * Math.min(1, dt * 6);
              break;
            }
            const dx = this.tx[i] - this.x[i], dz = this.tz[i] - this.z[i], dy = gy - this.y[i], l = Math.hypot(dx, dz, dy);
            const st = 7 * dt;
            wantFlap = l > 1.2 ? 0.7 : 1;
            if (l <= st) { this.x[i] = this.tx[i]; this.z[i] = this.tz[i]; this.y[i] = gy; this.mode[i] = B_GROUND; this.t[i] = r() * 2; this.pitch[i] = 0; }
            else { this.x[i] += (dx / l) * st; this.z[i] += (dz / l) * st; this.y[i] += (dy / l) * st; this.hd[i] += angleDiff(Math.atan2(dx, dz), this.hd[i]) * Math.min(1, dt * 5); this.pitch[i] = 0.3; }
            break;
          }
        }
        this.flap[i] += (wantFlap - this.flap[i]) * Math.min(1, dt * 10);
        if (dc > 260 || v.lod(this.x[i], this.z[i]) < 0) continue;
        // matrix = yaw * pitch (pitch > 0 tips the head down)
        const c = Math.cos(this.hd[i]), s = Math.sin(this.hd[i]), cp = Math.cos(this.pitch[i]), spn = Math.sin(this.pitch[i]);
        const o = n * 16;
        m[o] = c; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0;
        m[o + 4] = s * spn; m[o + 5] = cp; m[o + 6] = c * spn; m[o + 7] = 0;
        m[o + 8] = s * cp; m[o + 9] = -spn; m[o + 10] = c * cp; m[o + 11] = 0;
        m[o + 12] = this.x[i]; m[o + 13] = this.y[i]; m[o + 14] = this.z[i]; m[o + 15] = 1;
        this.anim[n * 2] = this.flap[i]; this.anim[n * 2 + 1] = i * 1.37;
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) { this.mesh.instanceMatrix.needsUpdate = true; (this.mesh.geometry.getAttribute('iBird') as THREE.InstancedBufferAttribute).needsUpdate = true; }
  }

  /** test hook */
  airborne(): number { let c = 0; for (let i = 0; i < this.N; i++) if (this.mode[i] !== B_GROUND) c++; return c; }
  flocks(): { x: number; z: number }[] { const o = []; for (let k = 0; k < this.nF; k++) o.push({ x: this.fx[k], z: this.fz[k] }); return o; }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}
