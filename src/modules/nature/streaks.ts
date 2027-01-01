// Night-time reflections of the city's lights on the water (the "Queen's Necklace" along Marine Drive and the
// harbour lights). Each light gets one additive quad laid on the sea at its mirror point and stretched towards the
// viewer, broken up by the ripple texture. Far cheaper than a planar reflection pass.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import { LAYERS } from '../../core/types';
import { rr, type Rng } from './common';
import type { ShoreField } from './sea';

const VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute vec3 aLight;   // world position of the lamp
attribute vec4 aColor;   // rgb, intensity
uniform float uSea;
uniform float uRough;
varying vec2 vQ;
varying vec4 vColor;
varying vec3 vWorld;
varying float vDist;
void main() {
  float hc = max(cameraPosition.y - uSea, 0.5);
  float hl = aLight.y - uSea;
  vec2 d = aLight.xz - cameraPosition.xz;
  float dl = length(d);
  vec2 dir = d / max(dl, 0.001);
  float t = hc / (hc + hl);
  float dist = dl * t;
  vec2 P = cameraPosition.xz + dir * dist;
  // rough water smears the image along the line of sight, much more than across it
  float gl = (dl - dist);                      // metres from the mirror point to the foot of the lamp
  float len = min(gl * 0.8 + 2.0, (dist * 0.33 + 3.0) * uRough);
  float wid = 0.3 + dist * 0.0075 * uRough;
  vec2 q = position.xy;
  vec2 wp = P + dir * q.y * len + vec2(-dir.y, dir.x) * q.x * wid;
  vWorld = vec3(wp.x, uSea + 0.06, wp.y);
  vQ = q;
  vDist = dist;
  vColor = aColor;
  vec4 mvPosition = viewMatrix * vec4(vWorld, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uNormals;
uniform float uTime;
uniform float uGain;
varying vec2 vQ;
varying vec4 vColor;
varying vec3 vWorld;
varying float vDist;
void main() {
  float across = exp(-vQ.x * vQ.x * 3.5);
  float along = exp(-vQ.y * vQ.y * 2.6);
  vec2 p = vWorld.xz;
  float r1 = texture2D(uNormals, p / 4.5 + vec2(uTime * 0.05, uTime * 0.03)).a;
  float r2 = texture2D(uNormals, p / 1.7 - vec2(uTime * 0.07, 0.0)).a;
  float breakup = smoothstep(0.32, 0.75, r1 * 0.65 + r2 * 0.45);
  float a = across * along * (0.25 + 1.1 * breakup) * vColor.a * uGain;
  a *= 1.0 / (1.0 + vDist * 0.004);
  vec3 col = vColor.rgb * a;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    col *= 1.0 - fogFactor;
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class LightStreaks {
  mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(ctx: GameContext, shore: ShoreField, normals: THREE.Texture, rng: Rng) {
    const city = ctx.city, low = ctx.quality === 'low';
    const light: number[] = [], color: number[] = [];
    const add = (x: number, y: number, z: number, r: number, g: number, b: number, i: number) => { light.push(x, y, z); color.push(r, g, b, i); };
    // the necklace: street lamps all along Marine Drive
    const sw = city.seaWall;
    let acc = 0;
    for (let i = 1; i < sw.length; i++) {
      acc += Math.hypot(sw[i][0] - sw[i - 1][0], sw[i][1] - sw[i - 1][1]);
      if (acc < (low ? 44 : 27)) continue;
      acc = 0;
      const a = sw[i - 1], b = sw[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l;
      if (!city.isLandExact(b[0] + nx * 4, b[1] + nz * 4)) { nx = -nx; nz = -nz; }
      add(b[0] + nx * 16, 9.5, b[1] + nz * 16, 1.0, 0.66, 0.3, 1.0);
    }
    // lit windows and signs of the buildings that face the water
    const want = low ? 120 : 300;
    const cands = city.buildings.filter((b) => b.height > 9 && shore.landDist(b.c[0], b.c[1]) < 150 && city.inBounds(b.c[0], b.c[1]));
    for (let i = 0; i < want && cands.length; i++) {
      const b = cands[Math.floor(rng() * cands.length)];
      const p = b.pts[Math.floor(rng() * b.pts.length)];
      const warm = rng();
      const col = warm < 0.55 ? [1.0, 0.74, 0.42] : warm < 0.85 ? [0.85, 0.9, 1.0] : [1.0, 0.35, 0.2];
      add(p[0], rr(rng, 5, Math.max(6, b.height * 0.9)), p[1], col[0], col[1], col[2], rr(rng, 0.25, 0.6));
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 1, 3, 2]);
    geo.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(light), 3));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(color), 4));
    geo.instanceCount = light.length / 3;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSea: { value: LAYERS.sea }, uRough: { value: 1 }, uTime: { value: 0 }, uGain: { value: 0 }, uNormals: { value: null } }]),
    });
    this.mat.uniforms.uNormals.value = normals;
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5; // after the sea, before other transparent things
    this.mesh.visible = false;
    this.mesh.name = 'nature-light-streaks';
    ctx.scene.add(this.mesh);
  }

  update(ctx: GameContext) {
    const env = ctx.env, u = this.mat.uniforms;
    const g = Math.max(0, (env.night - 0.35) / 0.5);
    this.mesh.visible = g > 0.01;
    if (!this.mesh.visible) return;
    u.uGain.value = Math.min(1, g) * 0.9;
    u.uTime.value = ctx.time;
    u.uRough.value = 1 + env.wind * 0.5 + env.rain * 1.2;
  }
}
