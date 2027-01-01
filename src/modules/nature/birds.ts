// Cheap wildlife: black kites soaring high over the city, house crows along the promenade and in the maidans,
// and the pigeon flocks that wheel around the Gateway of India. One instanced mesh; every bird's flight path and
// wing beat is computed in the vertex shader.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import { rr, SkyProbe, type Rng } from './common';

const VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute float aFlap;
attribute vec4 aOrbit;   // centre x, centre z, radius, height
attribute vec4 aMotion;  // angular speed, phase, size, kind (0 kite, 1 crow, 2 pigeon)
uniform float uTime;
uniform float uAwake;
varying vec3 vCol;
varying vec3 vN;
void main() {
  float kind = aMotion.w;
  float ang = aMotion.y + uTime * aMotion.x;
  float wob = 1.0 + 0.22 * sin(ang * 2.3 + aMotion.y * 7.0) + 0.1 * sin(ang * 5.1 + aMotion.y * 3.0);
  float rad = aOrbit.z * wob;
  float drad = aOrbit.z * (0.22 * 2.3 * cos(ang * 2.3 + aMotion.y * 7.0) + 0.1 * 5.1 * cos(ang * 5.1 + aMotion.y * 3.0));
  vec3 c = vec3(aOrbit.x + cos(ang) * rad, aOrbit.w + sin(ang * 1.7 + aMotion.y * 4.0) * aOrbit.z * 0.1, aOrbit.y + sin(ang) * rad);
  vec2 tang = vec2(-sin(ang) * rad + cos(ang) * drad, cos(ang) * rad + sin(ang) * drad) * sign(aMotion.x);
  vec2 f2 = normalize(tang);
  vec3 F = vec3(f2.x, 0.0, f2.y);
  vec3 R = vec3(F.z, 0.0, -F.x);
  // bank into the turn
  float bank = (kind < 0.5 ? 0.28 : 0.45) * sign(aMotion.x);
  vec3 Rb = normalize(R * cos(bank) + vec3(0.0, 1.0, 0.0) * sin(bank));
  vec3 Ub = normalize(cross(F, Rb));
  // wing beat: kites glide and only flap now and then
  float freq = kind < 0.5 ? 5.0 : kind < 1.5 ? 9.0 : 14.0;
  float beat = sin(uTime * freq + aMotion.y * 31.0);
  float glide = kind < 0.5 ? smoothstep(0.86, 1.0, sin(uTime * 0.23 + aMotion.y * 9.0)) * 0.8 + 0.04 : 1.0;
  float dihedral = kind < 0.5 ? 0.16 : 0.0;
  vec3 p = position;
  p.y += aFlap * (beat * 0.55 * glide + dihedral);
  p.x *= 1.0 - aFlap * 0.12 * (beat * glide + 1.0) * 0.5;
  p *= aMotion.z * uAwake;
  vec3 wp = c + Rb * p.x + Ub * p.y + F * p.z;
  vN = normalize(Rb * normal.x + Ub * normal.y + F * normal.z);
  vCol = kind < 0.5 ? vec3(0.17, 0.105, 0.06) : kind < 1.5 ? vec3(0.022, 0.022, 0.026) : vec3(0.2, 0.215, 0.25);
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmbient;
varying vec3 vCol; varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  float nl = abs(dot(n, uSunDir)) * 0.7 + 0.3 * max(n.y, 0.0);
  vec3 col = vCol * (uAmbient * 1.4 + uSunCol * nl);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

function birdGeometry(): THREE.BufferGeometry {
  // +z forward, wings along x. unit wing span = 1
  const pos: number[] = [], flap: number[] = [], idx: number[] = [];
  const v = (x: number, y: number, z: number, f = 0) => { pos.push(x, y, z); flap.push(f); return pos.length / 3 - 1; };
  // body: stretched diamond
  const nose = v(0, 0, 0.2), tail = v(0, 0, -0.17), top = v(0, 0.04, 0.02), bot = v(0, -0.035, 0.02), l = v(-0.04, 0, 0.02), r = v(0.04, 0, 0.02);
  idx.push(nose, top, r, nose, r, bot, nose, bot, l, nose, l, top, tail, r, top, tail, bot, r, tail, l, bot, tail, top, l);
  // wings: root, mid (wrist), tip
  for (const s of [-1, 1]) {
    const a = v(s * 0.03, 0.01, 0.1), b = v(s * 0.03, 0.01, -0.07);
    const c = v(s * 0.27, 0.01, 0.13, 0.45), d = v(s * 0.25, 0.01, -0.06, 0.45);
    const e = v(s * 0.5, 0.01, 0.02, 1), f = v(s * 0.46, 0.01, -0.07, 1);
    idx.push(a, c, b, b, c, d, c, e, d, d, e, f);
  }
  // tail fan
  const t0 = v(0, 0.005, -0.12), t1 = v(-0.07, 0.005, -0.27), t2 = v(0.07, 0.005, -0.27);
  idx.push(t0, t1, t2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlap', new THREE.Float32BufferAttribute(flap, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class Birds {
  mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  /** positions where crows hang about, for the caw sounds */
  crowSpots: [number, number][] = [];

  constructor(ctx: GameContext, rng: Rng) {
    const city = ctx.city, low = ctx.quality === 'low';
    const orbit: number[] = [], motion: number[] = [];
    const add = (x: number, z: number, radius: number, height: number, speed: number, phase: number, size: number, kind: number) => {
      orbit.push(x, z, radius, height); motion.push(speed, phase, size, kind);
    };
    // black kites: loose groups circling on thermals
    const groups = low ? 7 : 13;
    for (let g = 0, tries = 0; g < groups && tries < 200; tries++) {
      const x = rr(rng, -city.halfX * 0.9, city.halfX * 0.9), z = rr(rng, -city.halfZ * 0.92, city.halfZ * 0.92);
      if (!city.isLand(x, z)) continue;
      g++;
      const n = 2 + Math.floor(rng() * 4), dir = rng() < 0.5 ? 1 : -1, base = rr(rng, 70, 150);
      for (let i = 0; i < n; i++) add(x + rr(rng, -30, 30), z + rr(rng, -30, 30), rr(rng, 35, 100), base + rr(rng, -20, 45), dir * rr(rng, 0.09, 0.16), rng() * 6.283, rr(rng, 1.35, 1.6), 0);
    }
    // a pair of kites low over the bay near the promenade
    add(-520, -700, 60, 38, 0.17, 1.0, 1.5, 0); add(-560, -400, 80, 55, -0.13, 3.0, 1.45, 0);
    // pigeons: two tight flocks wheeling around the Gateway plaza
    const gate = city.landmark('gateway')[0];
    const gx = gate ? gate.c[0] : 691, gz = gate ? gate.c[1] : 944;
    for (const [ox, oz, n, r0, h0, sp] of [[-28, 4, low ? 16 : 34, 26, 15, 0.62], [-60, -30, low ? 10 : 22, 34, 22, -0.5]] as number[][]) {
      const ph0 = rng() * 6.283;
      for (let i = 0; i < n; i++) add(gx + ox + rr(rng, -4, 4), gz + oz + rr(rng, -4, 4), r0 + rr(rng, -7, 7), h0 + rr(rng, -5, 6), sp * rr(rng, 0.95, 1.05), ph0 + rr(rng, -0.55, 0.55), rr(rng, 0.6, 0.7), 2);
    }
    this.crowSpots.push([gx - 40, gz]);
    // crows: small parties along the promenade...
    const sw = city.seaWall;
    for (let i = 20; i < sw.length; i += low ? 110 : 62) {
      const p = sw[i];
      const n = 2 + Math.floor(rng() * 4), ph = rng() * 6.283, dir = rng() < 0.5 ? 1 : -1;
      for (let k = 0; k < n; k++) add(p[0] + rr(rng, -4, 14), p[1] + rr(rng, -10, 10), rr(rng, 9, 24), rr(rng, 5, 15), dir * rr(rng, 0.42, 0.7), ph + rr(rng, -1.2, 1.2), rr(rng, 0.85, 1.0), 1);
      this.crowSpots.push([p[0], p[1]]);
    }
    // ...and over the maidans and parks
    for (const a of city.areas) {
      if ((a.kind !== 'maidan' && a.kind !== 'park') || a.area < 6000) continue;
      const n = Math.min(9, 2 + Math.floor(a.area / 15000)), ph = rng() * 6.283;
      for (let k = 0; k < n; k++) add(a.c[0] + rr(rng, -25, 25), a.c[1] + rr(rng, -40, 40), rr(rng, 12, 38), rr(rng, 7, 20), (rng() < 0.5 ? 1 : -1) * rr(rng, 0.3, 0.55), ph + rr(rng, -2, 2), rr(rng, 0.85, 1.0), 1);
      this.crowSpots.push([a.c[0], a.c[1]]);
    }
    const geo = new THREE.InstancedBufferGeometry();
    const base = birdGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('normal', base.attributes.normal);
    geo.setAttribute('aFlap', base.attributes.aFlap);
    geo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(new Float32Array(orbit), 4));
    geo.setAttribute('aMotion', new THREE.InstancedBufferAttribute(new Float32Array(motion), 4));
    geo.instanceCount = orbit.length / 4;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uAwake: { value: 1 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uAmbient: { value: new THREE.Color() } }]),
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'nature-birds';
    ctx.scene.add(this.mesh);
  }

  update(ctx: GameContext, probe: SkyProbe) {
    const u = this.mat.uniforms, env = ctx.env;
    // birds roost at night and sit out heavy rain
    const awake = Math.max(0, 1 - Math.max(0, env.night - 0.55) * 4) * (1 - Math.max(0, env.rain - 0.75) * 2);
    this.mesh.visible = awake > 0.02;
    u.uAwake.value = awake;
    u.uTime.value = ctx.time;
    u.uSunDir.value.copy(env.sunDir);
    u.uSunCol.value.copy(probe.sun);
    u.uAmbient.value.copy(probe.ambient);
  }
}
