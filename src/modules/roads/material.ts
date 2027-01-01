// The single opaque material used by every static mesh of the roads module, the decal material for markings and
// stains, and the glow-sprite material for lamps. Shared uniforms react to ctx.env every frame (wetness, night).
import * as THREE from 'three';

/** Surface types, stored per vertex in `la.x`. */
export const S = { ASPHALT: 0, PAVER: 1, PROM: 2, GROUND: 3, GRAVEL: 4, CONCRETE: 5, ATLAS: 6, TRACK: 7, LAMP: 8, METAL: 9 } as const;

export interface SharedUniforms {
  uAlb: { value: THREE.Texture | null };
  uNor: { value: THREE.Texture | null };
  uMacro: { value: THREE.Texture | null };
  uLampMap: { value: THREE.Texture | null };
  uLampRect: { value: THREE.Vector4 };
  uLampColor: { value: THREE.Color };
  /** ground classification (zones.ts) and the world rectangle it covers */
  uZone: { value: THREE.Texture | null };
  uZoneRect: { value: THREE.Vector4 };
  /** Gateway square: centre x, z and the cos / sin of the direction its paving runs in */
  uPlaza: { value: THREE.Vector4 };
  /** cos / sin of the direction ordinary slab paving is laid in */
  uGrid: { value: THREE.Vector2 };
  uWet: { value: number };
  uNight: { value: number };
  uSky: { value: THREE.Color };
  uFakeRefl: { value: number };
}

export function makeUniforms(): SharedUniforms {
  return {
    uAlb: { value: null }, uNor: { value: null }, uMacro: { value: null }, uLampMap: { value: null },
    uLampRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uLampColor: { value: new THREE.Color(1.0, 0.62, 0.28) },
    uZone: { value: null }, uZoneRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uPlaza: { value: new THREE.Vector4(0, 0, 1, 0) }, uGrid: { value: new THREE.Vector2(1, 0) },
    uWet: { value: 0 }, uNight: { value: 0 },
    uSky: { value: new THREE.Color(0.6, 0.7, 0.8) }, uFakeRefl: { value: 1 },
  };
}

const COMMON_PARS = /* glsl */ `
uniform sampler2D uMacro;
uniform sampler2D uLampMap;
uniform vec4 uLampRect;
uniform vec3 uLampColor;
uniform float uWet;
uniform float uNight;
uniform vec3 uSky;
uniform float uFakeRefl;
varying vec3 vWPos;
`;

export function makeSurfaceMaterial(u: SharedUniforms, opts: { ground?: boolean } = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  // The depth buffer cannot separate surfaces a few centimetres apart at long range, so everything that lies ON the
  // land base is pulled a few depth steps towards the camera. (Pushing the land back instead lets the sea through.)
  if (!opts.ground) { mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -4; }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 la;
varying vec3 vLa;
varying vec3 vWPos;
varying vec2 vUvR;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vLa = la;
vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
vUvR = uv;`);

    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2DArray uAlb;
uniform sampler2DArray uNor;
${COMMON_PARS}
varying vec3 vLa;
varying vec2 vUvR;
vec2 gWx, gWy, gUx, gUy;
vec3 smpW(float layer, float s) { return textureGrad(uAlb, vec3(vWPos.xz * s, layer), gWx * s, gWy * s).rgb; }
vec3 smpR(float layer, float s) { return textureGrad(uAlb, vec3(vWPos.zx * vec2(s, -s) + 0.37, layer), gWx.yx * vec2(s, -s), gWy.yx * vec2(s, -s)).rgb; }
vec3 smpU(float layer, vec2 sc) { return textureGrad(uAlb, vec3(vUvR * sc, layer), gUx * sc, gUy * sc).rgb; }
// tangent-space normal of a world-mapped flat surface, returned in world space (y up)
vec3 norW(float layer, float s, float k) { vec3 n = textureGrad(uNor, vec3(vWPos.xz * s, layer), gWx * s, gWy * s).xyz * 2.0 - 1.0; return vec3(n.x * k, n.z, -n.y * k); }
vec3 norR(float layer, float s, float k) { vec3 n = textureGrad(uNor, vec3(vWPos.zx * vec2(s, -s) + 0.37, layer), gWx.yx * vec2(s, -s), gWy.yx * vec2(s, -s)).xyz * 2.0 - 1.0; return vec3(n.y * k, n.z, n.x * k); }
uniform sampler2D uZone;
uniform vec4 uZoneRect;
uniform vec4 uPlaza;
uniform vec2 uGrid;
// slabs laid in running bond. x = how much of the pixel is joint, y = a random number per slab. px = metres per pixel:
// joints thinner than a pixel fade out instead of shimmering, and so does the slab-to-slab tint
vec2 rdSlabs(vec2 q, vec2 size, float jw, float px) {
  vec2 c = q / size;
  c.x += 0.5 * mod(floor(c.y), 2.0);
  vec2 e = (0.5 - abs(fract(c) - 0.5)) * size;
  float d = min(e.x, e.y);
  float j = (1.0 - smoothstep(jw * 0.5, jw * 0.5 + px, d)) * clamp(1.6 * jw / px, 0.0, 1.0) * (1.0 - smoothstep(jw * 8.0, jw * 20.0, px));
  float h = fract(sin(dot(floor(c), vec2(127.1, 311.7))) * 43758.5453);
  h = mix(h, 0.5, smoothstep(0.3 * size.y, 1.2 * size.y, px));
  return vec2(j, h);
}
float rdGloss = 0.0;
float rdPuddle = 0.0;
float rdLampEm = 0.0;`)
      .replace('#include <map_fragment>', /* glsl */ `
  gWx = dFdx(vWPos.xz); gWy = dFdy(vWPos.xz); gUx = dFdx(vUvR); gUy = dFdy(vUvR);
  int st = int(vLa.x + 0.5);
  vec3 mac = texture2D(uMacro, vWPos.xz * (1.0 / 113.0)).rgb;
  vec3 mac2 = texture2D(uMacro, vWPos.zx * (1.0 / 19.0) + 0.21).rgb;
  vec3 mac3 = texture2D(uMacro, vWPos.xz * (1.0 / 3.1) + 0.53).rgb;
  // district-scale variation, rotated so it never lines up with the finer octaves
  vec3 mac0 = texture2D(uMacro, vec2(vWPos.x * 0.8 + vWPos.z * 0.6, vWPos.z * 0.8 - vWPos.x * 0.6) * (1.0 / 677.0)).rgb;
  vec3 alb = vec3(0.5);
  vec3 nW = vec3(0.0, 1.0, 0.0);
  float rough = 0.9;
  float flatTop = 0.0;   // 1 for horizontal ground surfaces (they get puddles and the world-space normal)
  float porous = 1.0;    // how much the surface darkens when wet
  float pudK = 1.0;      // how readily water stands on it
  if (st == 0) {
    // ---- asphalt: fresh dark surfacing, older cracked grey surfacing, aggregate grain on top
    vec3 a = smpW(0.0, 1.0 / 4.7);
    vec3 b = smpR(1.0, 1.0 / 6.3);
    float old = smoothstep(0.40, 0.58, mac.r + (mac2.g - 0.5) * 0.18 + (mac0.g - 0.5) * 0.45);
    alb = mix(a * 1.5, b * 1.12, old);
    float grain = dot(smpW(5.0, 1.0 / 1.35), vec3(0.3333));
    alb *= clamp(0.52 + grain * 6.0, 0.55, 1.7);
    alb *= 0.78 + 0.44 * mac2.b;
    alb = mix(alb, alb * vec3(1.10, 1.03, 0.93), mac.b * 0.6);
    nW = mix(norW(0.0, 1.0 / 1.9, 0.7), norR(0.0, 1.0 / 6.3, 1.0), old * 0.7);
    rough = mix(0.80, 0.92, old);
    // tyre-polished wheel paths and the oil-drip line between them (vLa.y = lane coordinate, vLa.z = fade)
    float lane = fract(vLa.y);
    float wp = (smoothstep(0.10, 0.25, lane) - smoothstep(0.30, 0.44, lane)) + (smoothstep(0.56, 0.70, lane) - smoothstep(0.75, 0.90, lane));
    wp *= vLa.z * (0.35 + 0.9 * mac2.r) * (0.6 + 0.6 * mac3.g);
    alb *= 1.0 - 0.42 * wp;
    rough -= 0.18 * wp;
    float drip = exp(-pow((lane - 0.5) * 7.0, 2.0)) * vLa.z * smoothstep(0.35, 0.7, mac3.r);
    alb *= 1.0 - 0.22 * drip;
    flatTop = 1.0; porous = 0.85;
  } else if (st == 1) {
    // ---- footpath pavers with dusty, stained patches
    alb = smpW(2.0, 1.0 / 2.6);
    float pl = dot(alb, vec3(0.3333));
    alb *= mix(1.0, (0.17 + (pl - 0.17) * 0.3) / max(pl, 0.001), step(0.17, pl)) * 1.15; // mute the odd pale blocks: they give the repeat away
    float dirt = smoothstep(0.45, 0.75, mac2.r * 0.6 + mac.g * 0.5);
    alb = mix(alb, alb * vec3(0.62, 0.57, 0.50), dirt * 0.75);
    alb *= 0.82 + 0.34 * mac2.g;
    alb *= 0.9 + 0.2 * mac3.b;
    nW = norW(1.0, 1.0 / 2.6, 1.0);
    rough = 0.88; flatTop = 1.0;
  } else if (st == 2) {
    // ---- promenade: chequered paving, sun-bleached and salty
    alb = smpW(3.0, 1.0 / 6.4);
    alb = mix(alb, textureLod(uAlb, vec3(0.5, 0.5, 3.0), 20.0).rgb, smoothstep(70.0, 260.0, length(vViewPosition)) * 0.8); // no moire from the air
    alb = mix(alb, vec3(dot(alb, vec3(0.333))) * vec3(1.06, 1.0, 0.92), 0.45);
    alb = mix(vec3(0.082, 0.077, 0.07), alb, 0.5) * 2.5;
    alb *= 0.80 + 0.36 * mac2.g;
    alb = mix(alb, alb * vec3(0.7, 0.66, 0.6), smoothstep(0.55, 0.8, mac.g) * 0.6);
    rough = 0.82; flatTop = 1.0;
  } else if (st == 3) {
    // ---- open ground. A city has no bare earth: this is slab paving, with kerbed lawn panels in the bigger compounds
    // and on traffic islands, worn cast concrete in the dockyards and a stone square at the Gateway (see zones.ts)
    vec2 zuv = (vWPos.xz - uZoneRect.xy) * uZoneRect.zw;
    vec4 zn = textureGrad(uZone, zuv, gWx * uZoneRect.zw, gWy * uZoneRect.zw);
    zn *= step(abs(zuv.x - 0.5), 0.5) * step(abs(zuv.y - 0.5), 0.5);
    float vd = length(vViewPosition);
    float px = max(max(length(gWx), length(gWy)), 1e-4);
    float ew = clamp(px, 0.02, 1.0);
    float lawnF = (zn.r * 255.0 - 128.0) / 8.0;
    float lawn = smoothstep(-ew, ew, lawnF - 0.3);
    float edging = smoothstep(-ew, ew, lawnF) * (1.0 - lawn);
    float plaza = smoothstep(0.4, 0.6, zn.g);
    float openD = zn.a;
    // from far away (rooftops, the aerial intro) texture detail lines up into a grid: fade it to the mean colour
    float farF = smoothstep(45.0, 230.0, vd) * 0.88;
    vec3 cMean = textureLod(uAlb, vec3(0.5, 0.5, 6.0), 20.0).rgb;
    vec3 grain = mix(smpW(6.0, 1.0 / 4.1) / max(cMean, vec3(0.02)), vec3(1.0), farF);
    // ordinary paving: concrete flags
    vec2 q = vec2(vWPos.x * uGrid.x + vWPos.z * uGrid.y, vWPos.z * uGrid.x - vWPos.x * uGrid.y);
    vec2 sl = rdSlabs(q, vec2(0.9, 0.6), 0.016, px);
    vec3 pav = vec3(0.27, 0.262, 0.24) * grain * (0.9 + 0.2 * sl.y);
    pav = mix(pav, pav * vec3(1.06, 1.0, 0.9), step(0.78, sl.y) * 0.6);
    pav *= 1.0 - 0.5 * sl.x;
    // yards: big cast panels, patched and stained, gravel where nobody sweeps
    vec3 dMean = textureLod(uAlb, vec3(0.5, 0.5, 4.0), 20.0).rgb;
    vec3 d1 = mix(smpW(4.0, 1.0 / 12.7), dMean, farF);
    vec2 sp = rdSlabs(q + 0.3, vec2(4.5, 4.5), 0.03, px);
    vec3 yard = mix(d1, dMean, 0.5) * vec3(0.78, 0.80, 0.84) * (0.92 + 0.16 * sp.y) * (1.0 - 0.55 * sp.x);
    vec3 grv = smpW(5.0, 1.0 / 2.3) * vec3(1.9, 1.75, 1.55) + 0.02;
    float gk = smoothstep(0.52, 0.7, mac.b * 0.6 + mac2.b * 0.5) * smoothstep(0.3, 0.6, openD);
    yard = mix(yard, grv, gk * 0.85);
    float wornK = smoothstep(0.35, 0.75, zn.b + (mac.r - 0.5) * 0.3);
    alb = mix(pav, yard, wornK);
    // the Gateway square: pale buff kota stone in courses, framed by darker basalt bands
    vec2 pq = vec2(dot(vWPos.xz - uPlaza.xy, uPlaza.zw), dot(vWPos.xz - uPlaza.xy, vec2(-uPlaza.w, uPlaza.z)));
    vec2 ps = rdSlabs(pq, vec2(0.9, 0.6), 0.012, px);
    vec2 b2 = (0.5 - abs(fract(pq / 7.2) - 0.5)) * 7.2;
    float band = 1.0 - smoothstep(0.24 - ew, 0.24 + ew, min(b2.x, b2.y));
    band = mix(band, 0.13, smoothstep(0.6, 2.5, px));
    vec3 kota = vec3(0.37, 0.355, 0.30) * grain * (0.9 + 0.2 * ps.y);
    kota = mix(kota, kota * vec3(0.92, 0.98, 1.0), step(0.7, ps.y) * 0.7);
    kota *= 1.0 - 0.45 * ps.x;
    vec3 basalt = vec3(0.135, 0.135, 0.14) * grain * (0.88 + 0.24 * fract(ps.y * 7.3));
    alb = mix(alb, mix(kota, basalt, band), plaza);
    // weather: gentle staining, grime along walls and kerbs
    alb *= 0.86 + 0.26 * mac2.g;
    alb = mix(alb, alb * vec3(0.74, 0.71, 0.66), smoothstep(0.5, 0.8, mac.g * 0.5 + mac2.r * 0.6) * (0.35 + 0.3 * wornK) * (1.0 - 0.5 * plaza));
    alb *= (0.93 + 0.14 * mac3.r) * (0.9 + 0.2 * mac0.g);
    alb *= 0.86 + 0.14 * smoothstep(0.0, 0.12, openD);
    // lawn panels inside a kerb stone
    float blades = clamp(0.55 + (dot(smpW(5.0, 1.0 / 1.9), vec3(0.3333)) - 0.076) * 7.0, 0.5, 1.6);
    blades = mix(blades, 1.0, smoothstep(20.0, 120.0, vd));
    vec3 grass = mix(vec3(0.072, 0.145, 0.036), vec3(0.140, 0.170, 0.058), smoothstep(0.35, 0.75, mac2.b * 0.7 + mac.r * 0.4)) * blades;
    grass *= 0.85 + 0.3 * mac3.g;
    alb = mix(alb, vec3(0.30, 0.295, 0.275) * grain * (0.9 + 0.15 * mac3.b), edging);
    alb = mix(alb, grass, lawn);
    nW = norW(2.0, 1.0 / 7.3, 0.5 * (1.0 - lawn));
    rough = mix(mix(mix(0.86, 0.95, wornK), 0.74, plaza), 1.0, lawn);
    flatTop = 1.0; porous = mix(1.0, 0.55, lawn); pudK = (1.0 - lawn) * (0.5 + 0.5 * wornK);
  } else if (st == 4) {
    // ---- gravel / ballast
    alb = smpW(5.0, 1.0 / 2.3) * vec3(1.55, 1.32, 1.12) + 0.03;
    alb *= 0.75 + 0.45 * mac2.g;
    rough = 0.97; flatTop = 1.0; porous = 0.6;
  } else if (st == 5) {
    // ---- cast concrete (uv in metres)
    alb = smpU(6.0, vec2(1.0 / 2.7)) * vec3(1.45, 1.42, 1.34);
    alb *= 0.78 + 0.36 * mac2.g;
    alb = mix(alb, alb * vec3(0.55, 0.52, 0.46), smoothstep(0.5, 0.8, mac3.r * 0.5 + mac2.b * 0.6) * 0.55);
    rough = 0.9;
  } else if (st == 7) {
    alb = smpU(8.0, vec2(1.0));
    alb *= 0.8 + 0.35 * mac2.g;
    rough = 0.95; porous = 0.6;
  } else {
    // ---- atlas-mapped props (6), lamp heads (8), bare metal (9)
    alb = smpU(7.0, vec2(1.0));
    alb *= 0.86 + 0.24 * mac2.g;
    rough = st == 9 ? 0.45 : 0.72;
    porous = 0.45;
    if (st == 8) rdLampEm = 1.0;
  }
  // rain: porous surfaces go dark, a film of water makes everything glossier, and the low spots fill up. Standing
  // water is a mirror for the sky, so it is kept to patches: a street that is all puddle reads as snow
  float pudT = mix(0.76, 0.585, smoothstep(0.2, 1.0, uWet));
  float pud = flatTop * pudK * smoothstep(pudT, pudT + 0.04, mac.g * 0.45 + mac2.r * 0.40 + mac3.b * 0.15) * smoothstep(0.15, 0.4, uWet);
  alb *= mix(1.0, 0.44, uWet * porous);
  alb = mix(alb, alb * 0.6, pud);
  rough = mix(rough, 0.36, uWet * 0.88);
  rough = mix(rough, 0.06, pud);
  nW = normalize(mix(nW, vec3(0.0, 1.0, 0.0), max(pud, uWet * 0.2)));
  rdPuddle = pud; rdGloss = uWet * (0.25 + 0.75 * flatTop);
  diffuseColor.rgb *= alb;
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.03, 1.0);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
  if (flatTop > 0.5) normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
  totalEmissiveRadiance += vec3(1.0, 0.74, 0.42) * (rdLampEm * uNight * 5.0);
`)
      .replace('#include <opaque_fragment>', /* glsl */ `
  {
    // street-lamp light pools (baked light map), and a cheap sky mirror for wet ground when there is no environment map
    float lampL = texture2D(uLampMap, (vWPos.xz - uLampRect.xy) * uLampRect.zw).r * uNight;
    vec3 lampC = uLampColor * lampL;
    outgoingLight += diffuseColor.rgb * lampC * 1.15;
    vec3 vdir = normalize(vViewPosition);
    float fres = pow(1.0 - clamp(dot(normal, vdir), 0.0, 1.0), 5.0);
    outgoingLight += lampC * fres * rdGloss * 0.55;
    outgoingLight += uSky * uFakeRefl * (0.02 + 0.98 * fres) * (rdPuddle * 0.9 + rdGloss * 0.12 * flatTop);
    // standing water mirrors a sky that is much brighter than the wet ground round it: hold it back so puddles read
    // as water, not as white paint; the damp surface between them picks up a sheen of sky towards the horizon
    outgoingLight -= reflectedLight.indirectSpecular * rdPuddle * 0.45;
    outgoingLight += uSky * fres * rdGloss * flatTop * (1.0 - rdPuddle) * 0.13;
  }
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'roads-surface' + (opts.ground ? '-g' : '');
  return mat;
}

/** Alpha-blended road decals: lane paint, arrows, zebra crossings, patches, stains, manholes. */
export function makeDecalMaterial(u: SharedUniforms, map: THREE.Texture): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map, transparent: true, depthWrite: false, vertexColors: true, roughness: 0.78, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -10,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float wear;
varying float vWear;
varying vec3 vWPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWear = wear;
vWPos = (modelMatrix * vec4(position, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${COMMON_PARS}
varying float vWear;`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  {
    // paint wears off in patches (world-space noise), most under the wheels
    float n1 = texture2D(uMacro, vWPos.xz * (1.0 / 11.0)).r;
    float n2 = texture2D(uMacro, vWPos.zx * (1.0 / 1.7) + 0.4).g;
    float n3 = texture2D(uMacro, vWPos.xz * (1.0 / 47.0) + 0.7).b;
    float keep = smoothstep(0.18, 0.62, n1 * 0.55 + n2 * 0.45 + (n3 - 0.5) * 0.5);
    diffuseColor.a *= mix(1.0, 0.25 + 0.75 * keep, clamp(vWear, 0.0, 1.0));
    diffuseColor.rgb *= mix(1.0, 0.80 + 0.2 * n2, clamp(vWear, 0.0, 1.0));
    diffuseColor.rgb *= mix(1.0, 0.88, uWet);
  }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.4, uWet * 0.85);')
      .replace('#include <opaque_fragment>', /* glsl */ `
  {
    float lampL = texture2D(uLampMap, (vWPos.xz - uLampRect.xy) * uLampRect.zw).r * uNight;
    outgoingLight += diffuseColor.rgb * uLampColor * lampL * 1.15;
  }
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'roads-decal';
  return mat;
}

/**
 * Additive glow sprites (THREE.Points) for lamps. The profile is computed in the shader, in pixels: however small the
 * sprite gets it keeps a bright core a pixel or two across (so a row of lamps reads as a chain of lights from a
 * kilometre away and from the air), while close up it is only a soft halo round the lamp head and leaves the bloom alone.
 */
export function makeGlowMaterial(map: THREE.Texture, size: number, minPx: number, perVertexColor: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uSize: { value: size }, uMinPx: { value: minPx }, uScale: { value: 400 }, uOpacity: { value: 0 }, uColor: { value: new THREE.Color(1, 0.72, 0.38) } },
    vertexShader: /* glsl */ `
      uniform float uSize; uniform float uMinPx; uniform float uScale;
      ${perVertexColor ? 'attribute vec3 color; varying vec3 vCol;' : 'attribute float power;'}
      varying float vFade;
      varying float vPx;
      varying float vFar;
      varying float vCore;
      void main() {
        float pw = ${perVertexColor ? '1.0' : 'power'};
        vCore = max(1.0, sqrt(pw));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = max(0.1, -mv.z);
        float px = uSize * uScale / d * sqrt(pw);
        gl_PointSize = max(px, uMinPx * (0.8 + 0.2 * pw));
        vPx = gl_PointSize;
        // 0 close up (the sprite is a big soft halo) .. 1 once it is down to a few pixels (it is the light itself)
        vFar = 1.0 - smoothstep(uMinPx * 1.5, uMinPx * 7.0, px);
        // fade into the haze
        vFade = exp(-d / 5200.0) * min(pw, 1.3);
        ${perVertexColor ? 'vCol = color;' : ''}
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; uniform vec3 uColor;
      ${perVertexColor ? 'varying vec3 vCol;' : ''}
      varying float vFade;
      varying float vPx;
      varying float vFar;
      varying float vCore;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float rp = r * vPx * 0.5;                       // pixels from the centre
        float halo = pow(max(0.0, 1.0 - r), 2.6);
        float core = 1.0 - smoothstep(0.7 * vCore, 1.9 * vCore, rp);
        vec3 c = ${perVertexColor ? 'vCol' : 'uColor'};
        // far away the core carries the light (bright enough to bloom a little); close up only the halo is left
        float a = halo * mix(0.55, 0.9, vFar) + core * vFar * 2.4;
        gl_FragColor = vec4(c * a * uOpacity * vFade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}
