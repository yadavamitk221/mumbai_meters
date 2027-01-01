// The sea: camera-centred polar grid with an analytic-reflection water shader, a shore distance field
// (murk, foam, land cut-out), and the wall face that closes the gap between the land edge and the water.
import * as THREE from 'three';
import type { GameContext, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { makeCanvas, makeWaterNormals, canvasTexture, SkyProbe, type Rng } from './common';

export interface ShoreField {
  /** metres to the nearest land (0 on land), capped at ~127 */
  seaDist(x: number, z: number): number;
  /** metres to the nearest sea (0 at sea), capped at ~127 */
  landDist(x: number, z: number): number;
  texture: THREE.DataTexture;
  rect: THREE.Vector4;
}

/** Rasterises the land polygon and builds two chamfer distance fields (into the sea, and into the land). */
export function buildShoreField(land: Vec2[]): ShoreField {
  const RES = 3;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of land) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
  x0 -= 180; z0 -= 180; x1 += 180; z1 += 180;
  const W = Math.ceil((x1 - x0) / RES), H = Math.ceil((z1 - z0) / RES);
  const [, g] = makeCanvas(W, H, true);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff';
  g.beginPath();
  land.forEach((p, i) => { const x = (p[0] - x0) / RES, y = (p[1] - z0) / RES; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath(); g.fill();
  const img = g.getImageData(0, 0, W, H).data;
  const N = W * H;
  const BIG = 60000;
  const out = new Uint16Array(N), inn = new Uint16Array(N); // distance in 1/3 cells
  for (let i = 0; i < N; i++) { const isLand = img[i * 4] > 127; out[i] = isLand ? 0 : BIG; inn[i] = isLand ? BIG : 0; }
  const chamfer = (d: Uint16Array) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let v = d[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) { v = Math.min(v, d[i - W] + 3); if (x > 0) v = Math.min(v, d[i - W - 1] + 4); if (x < W - 1) v = Math.min(v, d[i - W + 1] + 4); }
      d[i] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x; let v = d[i];
      if (v === 0) continue;
      if (x < W - 1) v = Math.min(v, d[i + 1] + 3);
      if (y < H - 1) { v = Math.min(v, d[i + W] + 3); if (x < W - 1) v = Math.min(v, d[i + W + 1] + 4); if (x > 0) v = Math.min(v, d[i + W - 1] + 4); }
      d[i] = v;
    }
  };
  chamfer(out); chamfer(inn);
  const data = new Uint8Array(N * 4);
  const k = RES / 3; // metres per chamfer unit
  for (let i = 0; i < N; i++) {
    // half a cell is subtracted so the zero crossing sits on the polygon edge rather than on cell centres
    data[i * 4] = Math.min(255, Math.max(0, (out[i] * k - RES * 0.5) * 2));
    data[i * 4 + 1] = Math.min(255, Math.max(0, (inn[i] * k - RES * 0.5) * 2));
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  const sample = (ch: number, x: number, z: number) => {
    const i = Math.min(W - 1, Math.max(0, Math.floor((x - x0) / RES))), j = Math.min(H - 1, Math.max(0, Math.floor((z - z0) / RES)));
    return data[(j * W + i) * 4 + ch] * 0.5;
  };
  return {
    seaDist: (x, z) => sample(0, x, z),
    landDist: (x, z) => sample(1, x, z),
    texture,
    rect: new THREE.Vector4(x0, z0, 1 / (W * RES), 1 / (H * RES)),
  };
}

const WAVES = /* glsl */`
// height and gradient of the long waves (metres). p = world xz
float seaWaves(vec2 p, float t, out vec2 grad) {
  float h = 0.0; grad = vec2(0.0);
  vec2 d; float k; float ph; float a;
  d = vec2(0.86, 0.51); k = 6.2832 / 31.0; a = 0.055; ph = dot(d, p) * k - t * 1.25; h += a * sin(ph); grad += d * (a * k * cos(ph));
  d = vec2(0.97, -0.24); k = 6.2832 / 17.0; a = 0.04; ph = dot(d, p) * k - t * 1.7 + 1.3; h += a * sin(ph); grad += d * (a * k * cos(ph));
  d = vec2(0.45, 0.89); k = 6.2832 / 9.5; a = 0.024; ph = dot(d, p) * k - t * 2.3 + 4.1; h += a * sin(ph); grad += d * (a * k * cos(ph));
  d = vec2(0.71, -0.70); k = 6.2832 / 5.3; a = 0.013; ph = dot(d, p) * k - t * 3.1 + 2.2; h += a * sin(ph); grad += d * (a * k * cos(ph));
  return h;
}
`;

const VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
uniform float uTime;
uniform float uChop;
varying vec3 vWorld;
varying float vRad;
${WAVES}
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vRad = length(position.xz);
  vec2 g;
  float fade = exp(-vRad / 260.0);
  wp.y += seaWaves(wp.xz, uTime, g) * uChop * fade;
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform float uChop;
uniform float uRain;
uniform float uNight;
uniform float uRadius;
uniform float uDetail;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uAmbient;
uniform vec3 uGlow;
uniform vec2 uWind;
uniform sampler2D uNormals;
uniform sampler2D uNoise;
uniform sampler2D uShore;
uniform vec4 uShoreRect;
varying vec3 vWorld;
varying float vRad;
#ifdef USE_SKY_ENV
  uniform samplerCube uEnv;
  uniform float uEnvGain;
#endif
${WAVES}
void main() {
  vec2 p = vWorld.xz;
  vec2 suv = (p - uShoreRect.xy) * uShoreRect.zw;
  vec4 shore = texture2D(uShore, suv);
  float dSea = shore.r * 127.5;   // metres from land
  float dLand = shore.g * 127.5;  // metres inside land
  if (dLand > 7.0) discard;       // hidden under the land anyway; avoids depth fighting far away

  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  // ---- normal: long waves + scrolling ripple layers
  // Every layer is faded out as the patch of water under one pixel grows towards the size of its waves (they average
  // out to a flat, slightly rougher surface): from the air and towards the horizon the sea is smooth instead of a
  // shimmering lattice of texture tiles. The tiles are also bent by a slow noise and each layer is turned a different
  // way, so what is still resolved does not line up into a grid.
  vec2 fx = dFdx(p), fy = dFdy(p);
  float foot = sqrt(abs(fx.x * fy.y - fx.y * fy.x));          // metres per pixel (geometric mean of the two axes)
  float t = uTime;
  vec2 w = uWind;
  vec4 slow = texture2D(uNoise, p / 900.0 + vec2(t * 0.0006, 0.0));
  vec2 warp = (slow.rg - 0.5) * 46.0;
  float k4 = exp(-dist / 90.0) * (1.0 - smoothstep(0.10, 0.50, foot));
  float k1 = 1.0 - smoothstep(0.35, 1.7, foot);
  float k2 = 1.0 - smoothstep(0.8, 3.6, foot);
  float k3 = 1.0 - smoothstep(2.6, 11.0, foot);
  float kLong = exp(-dist / 400.0) * (1.0 - smoothstep(0.5, 2.6, foot));
  vec2 g;
  seaWaves(p, uTime, g);
  vec2 slope = g * uChop * kLong;
  vec2 q2 = mat2(0.3624, 0.9320, -0.9320, 0.3624) * (p + warp * 0.6);   // turned 68.75 degrees
  vec2 q3 = mat2(0.8253, -0.5646, 0.5646, 0.8253) * (p + warp);         // turned -34.4 degrees
  vec4 n1 = texture2D(uNormals, (p + warp * 0.25) / 13.0 + w * t * 0.035 + vec2(t * 0.012, 0.0));
  vec4 n2 = texture2D(uNormals, q2 / 31.0 - w.yx * t * 0.018 + vec2(0.37, t * 0.008));
  vec4 n3 = texture2D(uNormals, q3 / 117.0 + w * t * 0.006);
  vec4 n4 = texture2D(uNormals, p / 3.7 - vec2(t * 0.05, t * 0.031));
  float nearK = k4;
  float rough = 0.55 + uRain * 0.8 + uChop * 0.25;
  // the layers' slopes come back out of their own (turned) frames
  vec2 r2 = (n2.xy - 0.5) * 1.3, r3 = (n3.xy - 0.5) * 0.65;
  vec2 rip = (n1.xy - 0.5) * 1.1 * k1
    + vec2(0.3624 * r2.x + 0.9320 * r2.y, -0.9320 * r2.x + 0.3624 * r2.y) * k2
    + vec2(0.8253 * r3.x - 0.5646 * r3.y, 0.5646 * r3.x + 0.8253 * r3.y) * k3
    + (n4.xy - 0.5) * (0.5 + uRain * 1.4) * nearK * uDetail;
  slope += rip * rough * 0.5;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float height = mix(0.5, n1.a, k1) * 0.5 + mix(0.5, n2.a, k2) * 0.5;
  // how much of the ripple detail has been filtered away here (0 none .. 1 all): it turns into roughness below
  float lost = 1.0 - (k1 * 0.35 + k2 * 0.4 + k3 * 0.25);

  float NdV = dot(N, V);
  if (NdV < 0.03) { N = normalize(N + V * (0.03 - NdV)); NdV = 0.03; }
  float fres = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
  // far water: sub-pixel waves hide their steep back faces, which lowers the average reflectance
  fres *= mix(1.0, 0.72, max(smoothstep(200.0, 2500.0, dist), lost * 0.8));

  // ---- reflected sky (analytic)
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  #ifdef USE_SKY_ENV
    // the environment module's own sky (a PMREM without the sun disc): blurrier far away, where ripples are unresolved
    vec3 Rs = normalize(vec3(R.x, max(R.y, 0.035), R.z));
    vec3 sky = textureLod(uEnv, Rs, 1.6 + 1.6 * max(smoothstep(100.0, 2000.0, dist), lost)).rgb * uEnvGain;
  #else
    float up = pow(clamp(R.y, 0.0, 1.0), 0.42);
    vec3 sky = mix(uHorizon, uZenith, up);
  #endif
  float RdS = max(dot(R, uSunDir), 0.0);
  sky += uSunCol * (pow(RdS, 6.0) * 0.06 + pow(RdS, 40.0) * 0.22) * (1.0 - uRain);

  // ---- what the reflected ray meets before it reaches the sky: in a dock basin or close under a sea wall the water
  // mirrors the quay and the buildings behind it. Three steps along the ray through the shore field; the skyline is
  // taken to rise from the quay edge (about 2.5 m above the water) to building height further inland.
  float occ = 0.0;
  {
    float rl = max(length(R.xz), 0.001);
    vec2 rd = R.xz / rl;
    float rise = R.y / rl;
    for (int i = 0; i < 3; i++) {
      float s = i == 0 ? 16.0 : i == 1 ? 42.0 : 105.0;
      float inside = texture2D(uShore, (p + rd * s - uShoreRect.xy) * uShoreRect.zw).g * 127.5;
      float skyline = 2.5 + min(inside, 40.0) * 0.4;
      occ = max(occ, smoothstep(0.0, 2.0, inside) * (1.0 - smoothstep(skyline * 0.65, skyline, s * rise)));
    }
  }
  float sunUp = max(uSunDir.y, 0.0);
  vec3 quay = vec3(0.21, 0.20, 0.18) * (uAmbient * 1.3 + uSunCol * (0.15 + 0.5 * sunUp) * 0.5) + uGlow * uNight * 1.6;
  sky = mix(sky, quay, occ);

  // ---- water body
  float murk = exp(-dSea / 75.0);
  float big = slow.r;
  float mid = texture2D(uNoise, p / 170.0 - vec2(0.0, t * 0.002)).g;
  vec3 deep = vec3(0.022, 0.060, 0.072);
  vec3 open = vec3(0.040, 0.084, 0.080);
  vec3 silt = vec3(0.135, 0.150, 0.092);
  vec3 body = mix(deep, open, big);
  body = mix(body, silt, clamp(murk * 0.95 + (mid - 0.5) * 0.4 * (0.35 + murk) + 0.08, 0.0, 1.0));
  body = mix(body, vec3(dot(body, vec3(0.33))) * vec3(0.95, 1.0, 0.98), uRain * 0.6);
  vec3 light = uAmbient * 1.5 + uSunCol * (0.25 + 0.75 * sunUp) * 0.7;
  // light scattered back out of wave faces that lean towards the sun
  float sss = pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 3.0) * clamp(height * 1.4 - 0.2, 0.0, 1.0);
  vec3 col = body * light * (1.0 + sss * 1.2);

  col = mix(col, sky, fres);

  // ---- sun glitter (GGX lobe that widens with distance, where the ripples are no longer resolved)
  vec3 Hh = normalize(V + uSunDir);
  float NdH = max(dot(N, Hh), 0.0);
  float alpha = mix(0.06, 0.19, max(smoothstep(30.0, 1600.0, dist), lost)) * (1.0 + uRain * 2.0);
  float a2 = alpha * alpha;
  float den = NdH * NdH * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * den * den);
  float fresH = 0.02 + 0.98 * pow(1.0 - max(dot(V, Hh), 0.0), 5.0);
  float sparkle = 0.55 + 0.9 * n4.a * nearK + 0.45 * mix(0.5, n1.a, k1);
  col += uSunCol * D * fresH * 0.5 * sparkle * (1.0 - uRain * 0.85) * step(0.0, uSunDir.y) * (1.0 - occ);

  // ---- night: faint warm glow of the city on the water near the shore
  col += uGlow * uNight * exp(-dSea / 260.0) * (0.25 + fres * 0.75) * (0.7 + 0.6 * mix(0.5, n1.a, k1));

  // ---- foam where the water meets the wall, and white caps when it blows
  float fn = texture2D(uNoise, p / 5.0 + vec2(t * 0.03, t * 0.021)).b;
  float fn2 = texture2D(uNoise, p / 19.0 - vec2(t * 0.012, 0.0)).g;
  float streak = texture2D(uNoise, p / 41.0 + vec2(0.0, t * 0.004)).a; // 0 on thin winding lines
  float lap = 0.5 + 0.5 * sin(dSea * 0.8 - t * 1.3 + fn2 * 7.0);
  float band = smoothstep(7.5, 0.5, dSea);
  float foam = band * smoothstep(0.55, 0.85, fn * 0.6 + fn2 * 0.35 + lap * 0.3 * band + band * 0.14);
  // thin drifting foam lines further out
  foam += (1.0 - smoothstep(0.0, 0.22, streak)) * smoothstep(0.45, 0.7, fn) * smoothstep(45.0, 8.0, dSea) * 0.5;
  float caps = smoothstep(0.80, 0.93, height * 0.55 + mid * 0.5 + fn * 0.12) * (uRain * 0.8 + uChop * 0.08) * exp(-dist / 700.0);
  foam = clamp(foam * (0.8 + uRain * 0.3) + caps, 0.0, 1.0) * exp(-dist / 900.0);
  vec3 foamCol = vec3(0.74, 0.76, 0.72) * (uAmbient * 1.6 + uSunCol * (0.2 + 0.8 * sunUp) * 0.7);
  col = mix(col, foamCol, foam * 0.62);

  // dissolve into the haze before the mesh ends
  float edge = 1.0 - smoothstep(uRadius * 0.62, uRadius * 0.97, vRad);
  col = mix(uHorizon, col, mix(1.0, edge, 0.6));
  gl_FragColor = vec4(col, edge);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export class Sea {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  private radius = 5600;
  normals: THREE.Texture;
  private glow = new THREE.Color(1.0, 0.62, 0.28);

  constructor(ctx: GameContext, shore: ShoreField, rng: Rng, noise: THREE.Texture) {
    const low = ctx.quality === 'low';
    // polar grid: dense near the camera, sparse at the horizon
    const SEG = low ? 48 : 72;
    const radii: number[] = [0];
    for (let r = 3; r < this.radius; r *= low ? 1.2 : 1.135) radii.push(r);
    radii.push(this.radius);
    const pos = new Float32Array((1 + (radii.length - 1) * SEG) * 3);
    const idx: number[] = [];
    let v = 1;
    for (let i = 1; i < radii.length; i++) {
      for (let s = 0; s < SEG; s++) {
        const a = ((s + (i % 2) * 0.5) / SEG) * Math.PI * 2;
        pos[v * 3] = Math.cos(a) * radii[i]; pos[v * 3 + 2] = Math.sin(a) * radii[i];
        v++;
      }
    }
    const ring = (i: number, s: number) => 1 + (i - 1) * SEG + ((s + SEG) % SEG);
    for (let s = 0; s < SEG; s++) idx.push(0, ring(1, s + 1), ring(1, s));
    for (let i = 1; i < radii.length - 1; i++) {
      const odd = i % 2;
      for (let s = 0; s < SEG; s++) {
        // ring i is offset by half a step when i is odd; stitch as a triangle strip
        if (odd) { idx.push(ring(i, s), ring(i + 1, s + 1), ring(i + 1, s)); idx.push(ring(i, s), ring(i, s + 1), ring(i + 1, s + 1)); }
        else { idx.push(ring(i, s), ring(i, s + 1), ring(i + 1, s)); idx.push(ring(i, s + 1), ring(i + 1, s + 1), ring(i + 1, s)); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);

    const normals = this.normals = makeWaterNormals(256, rng);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uChop: { value: 1 }, uRain: { value: 0 }, uNight: { value: 0 }, uRadius: { value: this.radius }, uDetail: { value: low ? 0 : 1 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() }, uAmbient: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uWind: { value: new THREE.Vector2(0.8, 0.6) },
        uNormals: { value: null }, uNoise: { value: null }, uShore: { value: null }, uShoreRect: { value: shore.rect }, uEnv: { value: null }, uEnvGain: { value: 1 },
      }]),
      fog: true, transparent: true, depthWrite: true, defines: {},
    });
    this.material.uniforms.uNormals.value = normals;
    this.material.uniforms.uNoise.value = noise;
    this.material.uniforms.uShore.value = shore.texture;
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10; // first of the transparent objects: everything else blends over it
    this.mesh.position.y = LAYERS.sea;
    this.mesh.name = 'nature-sea';
    ctx.scene.add(this.mesh);
  }

  private envHeight = 0;

  update(ctx: GameContext, probe: SkyProbe) {
    const u = this.material.uniforms, env = ctx.env;
    // reflect the environment module's sky when it provides one (a PMREM texture on scene.environment)
    const sky = ctx.scene.environment as (THREE.Texture & { isCubeTexture?: boolean; isPMREMTexture?: boolean }) | null;
    const h = sky && sky.isCubeTexture && sky.isPMREMTexture ? 1 : 0;
    if (h !== this.envHeight) {
      this.envHeight = h;
      const d = this.material.defines as Record<string, string | number>;
      if (h > 0) d.USE_SKY_ENV = ''; else delete d.USE_SKY_ENV;
      this.material.needsUpdate = true;
    }
    if (h > 0) { u.uEnv.value = sky; u.uEnvGain.value = 1; }
    u.uTime.value = ctx.time;
    u.uRain.value = env.rain;
    u.uNight.value = env.night;
    u.uChop.value = 1 + env.wind * 1.2 + env.rain * 2.2;
    u.uSunDir.value.copy(env.sunDir);
    u.uSunCol.value.copy(probe.sun);
    u.uZenith.value.copy(probe.zenith);
    u.uHorizon.value.copy(probe.horizon);
    u.uAmbient.value.copy(probe.ambient);
    u.uGlow.value.copy(this.glow).multiplyScalar(0.014);
    u.uWind.value.set(env.windX, env.windZ);
    const c = ctx.camera.position;
    this.mesh.position.set(c.x, LAYERS.sea, c.z);
    this.mesh.updateMatrixWorld();
  }
}

// ---------------------------------------------------------------------------------------------- coast wall

function wallTexture(rng: Rng): THREE.CanvasTexture {
  // u: along the wall (tiles every 12 m), v: bottom (v=0, under water) to top (v=1, ground level)
  const W = 1024, H = 256;
  const [cv, g] = makeCanvas(W, H);
  g.fillStyle = '#8d877a'; g.fillRect(0, 0, W, H);
  // stone courses
  const rows = 6, rh = H / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rng() * 80;
    while (x < W) {
      const bw = 70 + rng() * 90;
      const l = 118 + rng() * 40, warm = rng() * 12;
      g.fillStyle = `rgb(${l + warm},${l + warm * 0.6},${l - 8})`;
      g.fillRect(x + 1.5, r * rh + 1.5, bw - 3, rh - 3);
      if (x + bw > W) g.fillRect(x - W + 1.5, r * rh + 1.5, bw - 3, rh - 3);
      x += bw;
    }
  }
  // grain
  const id = g.getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rng() - 0.5) * 26; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(id, 0, 0);
  // streaks running down from the top
  for (let i = 0; i < 90; i++) {
    const x = rng() * W, w = 3 + rng() * 14, len = H * (0.2 + rng() * 0.7);
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, `rgba(40,36,28,${0.1 + rng() * 0.25})`); gr.addColorStop(1, 'rgba(40,36,28,0)');
    g.fillStyle = gr; g.fillRect(x, 0, w, len);
  }
  // tide line: dark wet band, green-black algae below, barnacle speckle at the line
  const tide = H * 0.42;
  const gr = g.createLinearGradient(0, tide - 34, 0, H);
  gr.addColorStop(0, 'rgba(30,34,22,0)'); gr.addColorStop(0.16, 'rgba(34,40,24,0.78)'); gr.addColorStop(0.5, 'rgba(24,32,20,0.93)'); gr.addColorStop(1, 'rgba(14,20,16,0.97)');
  g.fillStyle = gr; g.fillRect(0, tide - 34, W, H - tide + 34);
  for (let i = 0; i < 1400; i++) {
    const x = rng() * W, y = tide - 30 + rng() * 34;
    g.fillStyle = `rgba(${170 + rng() * 50},${170 + rng() * 40},${150 + rng() * 40},${0.15 + rng() * 0.4})`;
    g.fillRect(x, y, 1 + rng() * 2.5, 1 + rng() * 2);
  }
  for (let i = 0; i < 260; i++) {
    const x = rng() * W, y = tide - 20 + rng() * (H - tide + 20), r = 3 + rng() * 11;
    g.fillStyle = `rgba(${40 + rng() * 30},${62 + rng() * 40},${26 + rng() * 20},${0.2 + rng() * 0.3})`;
    g.beginPath(); g.ellipse(x, y, r * 1.6, r, 0, 0, 6.283); g.fill();
  }
  const t = canvasTexture(cv, { aniso: 8 });
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Vertical (slightly battered) wall from ground level down below the water line, all around the land polygon. */
export function buildCoastWall(ctx: GameContext, rng: Rng): THREE.Mesh {
  const land = ctx.city.data.land, n = land.length;
  const TOP = 0.0, BOT = -4.2, BATTER = 0.75;
  // outward normal per segment
  const sn: Vec2[] = [];
  let flip = 0;
  for (let i = 0; i < n; i++) {
    const a = land[i], b = land[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    sn.push([(b[1] - a[1]) / l, -(b[0] - a[0]) / l]);
  }
  // check orientation on a few segments
  for (let i = 0; i < n; i += 7) {
    const a = land[i], b = land[(i + 1) % n];
    const mx = (a[0] + b[0]) / 2 + sn[i][0] * 1.5, mz = (a[1] + b[1]) / 2 + sn[i][1] * 1.5;
    flip += ctx.city.isLandExact(mx, mz) ? 1 : -1;
  }
  if (flip > 0) for (const s of sn) { s[0] = -s[0]; s[1] = -s[1]; }
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const a = land[i], b = land[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 0.01) continue;
    // skip stretches far outside the playable box (never seen up close) only if both ends are far
    const far = (p: Vec2) => !ctx.city.inBounds(p[0], p[1], -1400);
    if (far(a) && far(b)) { along += l; continue; }
    const mitre = (k: number): Vec2 => {
      const p = sn[(k - 1 + n) % n], q = sn[k];
      let mx = p[0] + q[0], mz = p[1] + q[1];
      const ml = Math.hypot(mx, mz);
      if (ml < 1e-4) return q;
      mx /= ml; mz /= ml;
      const kk = Math.min(2.5, 1 / Math.max(0.2, mx * q[0] + mz * q[1]));
      return [mx * kk, mz * kk];
    };
    const ma = mitre(i), mb = mitre((i + 1) % n);
    const nx = sn[i][0], nz = sn[i][1];
    const base = pos.length / 3;
    // top a, top b, bottom a, bottom b  (+ a small lip on the top edge so the ground does not end in a knife edge)
    pos.push(a[0], TOP, a[1], b[0], TOP, b[1], a[0] + ma[0] * BATTER, BOT, a[1] + ma[1] * BATTER, b[0] + mb[0] * BATTER, BOT, b[1] + mb[1] * BATTER);
    const ny = BATTER / Math.hypot(BATTER, TOP - BOT), nh = Math.sqrt(1 - ny * ny);
    for (let k = 0; k < 4; k++) nor.push(nx * nh, ny, nz * nh);
    const u0 = along / 12, u1 = (along + l) / 12;
    uv.push(u0, 1, u1, 1, u0, 0, u1, 0);
    // wind the face so its front looks out to sea
    const cx = (b[1] - a[1]) * 1, cz = -(b[0] - a[0]) * 1; // normal of (b - a) x down, on the ground plane
    if (cx * nx + cz * nz > 0) idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    else idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    along += l;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({ map: wallTexture(rng), roughness: 0.92, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'nature-coast-wall';
  ctx.scene.add(mesh);
  return mesh;
}
