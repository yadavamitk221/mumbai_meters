// The one shared material for every landmark. Per-vertex "paint" (colour + lmAux + lmWin, see kit.ts) selects between
// weathered stone, glass panes, procedural window grids, glowing lamps, the clock dial and stadium seating, so a whole
// landmark is a single draw call. Night lighting (windows, warm heritage flood lights) is emissive only.
import * as THREE from 'three';

export const lmUniforms = {
  uLmNight: { value: 0 },
  /** game time in hours, for the Rajabai clock hands */
  uLmClock: { value: 10.17 },
};

const VERT_PARS = /* glsl */ `
attribute vec4 lmAux;
attribute vec4 lmWin;
varying vec3 vLmW;
varying vec3 vLmN;
varying vec2 vLmUv;
varying vec4 vLmAux;
varying vec4 vLmWin;
`;
const VERT_MAIN = /* glsl */ `
vLmW = (modelMatrix * vec4(transformed, 1.0)).xyz;
vLmN = normalize(mat3(modelMatrix) * objectNormal);
vLmUv = uv;
vLmAux = lmAux;
vLmWin = lmWin;
`;

const FRAG_PARS = /* glsl */ `
uniform float uLmNight;
uniform float uLmClock;
varying vec3 vLmW;
varying vec3 vLmN;
varying vec2 vLmUv;
varying vec4 vLmAux;
varying vec4 vLmWin;
float lmHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float lmNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lmHash(i), lmHash(i + vec2(1.0, 0.0)), f.x), mix(lmHash(i + vec2(0.0, 1.0)), lmHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 lmWeather(vec3 alb, vec2 fc, float wth, float vert, float y, float fade) {
  float big = lmNoise(fc * 0.13);
  float mid = lmNoise(fc * 0.9 + 17.0);
  float fine = lmNoise(fc * 7.0 + 5.0);
  alb *= 1.0 + wth * ((big - 0.5) * 0.26 + (mid - 0.5) * 0.16 + (fine - 0.5) * 0.12 * fade);
  float streak = lmNoise(vec2(fc.x * 1.9, fc.y * 0.07 + 3.0));
  float streak2 = lmNoise(vec2(fc.x * 0.6 + 40.0, fc.y * 0.05));
  alb *= 1.0 - wth * vert * (0.30 * smoothstep(0.55, 0.9, streak) + 0.16 * smoothstep(0.5, 0.85, streak2));
  alb *= mix(1.0 - 0.28 * wth, 1.0, smoothstep(0.0, 2.6, y));
  // horizontal surfaces collect monsoon mould
  alb *= 1.0 - (1.0 - vert) * wth * (0.22 + 0.25 * mid);
  return alb;
}
`;

const FRAG_MAIN = /* glsl */ `
float lmRough = vLmAux.x;
float lmMetal = vLmAux.y;
vec3 lmEmis = vec3(0.0);
{
  float kind = floor(vLmAux.z + 0.5);
  float flood = vLmAux.w;
  vec3 alb = diffuseColor.rgb;
  vec3 an = abs(normalize(vLmN));
  float vert = 1.0 - smoothstep(0.55, 0.9, an.y);
  vec2 fc = an.y > 0.75 ? vLmW.xz : vec2(an.x > an.z ? vLmW.z : vLmW.x, vLmW.y);
  float dist = length(vViewPosition);
  float fade = clamp(1.0 - dist / 220.0, 0.0, 1.0);
  float nightW = smoothstep(0.35, 0.7, uLmNight);
  if (kind < 0.5) {
    // ---- stone / plaster / concrete / metal
    float wth = vLmWin.x;
    alb = lmWeather(alb, fc, wth, vert, vLmW.y, fade);
    float ch = vLmWin.y;
    if (ch > 0.0 && an.y < 0.75) {
      float row = fc.y / ch;
      float fr = fract(row);
      float ln = smoothstep(0.0, 0.07, fr) * smoothstep(1.0, 0.93, fr);
      float col = fc.x / (ch * 2.3) + mod(floor(row), 2.0) * 0.5;
      float fq = fract(col);
      ln *= smoothstep(0.0, 0.035, fq) * smoothstep(1.0, 0.965, fq);
      float blockTint = lmHash(vec2(floor(col), floor(row)));
      alb *= mix(1.0, mix(0.74, 1.0, ln) * (0.9 + 0.2 * blockTint), fade * 0.9 + 0.1);
    }
    float jali = vLmWin.z;
    if (jali > 0.0) {
      vec2 g = abs(fract(vLmUv / jali) - 0.5);
      float hole = smoothstep(0.33, 0.25, g.x + g.y);
      float bar = smoothstep(0.03, 0.06, min(g.x, g.y));
      alb *= mix(1.0, mix(0.16, 0.5, 1.0 - fade), hole * bar);
      lmRough = 1.0;
    }
    float ribs = vLmWin.w;
    if (ribs > 0.0) {
      // vertical fins / flutes as shading
      float f = abs(fract(fc.x / ribs) - 0.5) * 2.0;
      alb *= mix(1.0, 0.72 + 0.28 * smoothstep(0.1, 0.7, f), fade * 0.8 + 0.2);
    }
  } else if (kind < 1.5) {
    // ---- glass pane with glazing bars
    float rnd = vLmWin.x;
    vec2 mu = vLmWin.zw;
    float frm = 0.0;
    if (mu.x > 0.0) { float d = (0.5 - abs(fract(vLmUv.x / mu.x) - 0.5)) * mu.x; frm = max(frm, 1.0 - smoothstep(0.03, 0.055, d)); }
    if (mu.y > 0.0) { float d = (0.5 - abs(fract(vLmUv.y / mu.y) - 0.5)) * mu.y; frm = max(frm, 1.0 - smoothstep(0.03, 0.055, d)); }
    frm *= fade;
    float lit = step(1.0 - vLmWin.y, rnd) * nightW;
    vec3 warm = mix(vec3(1.0, 0.72, 0.38), vec3(0.95, 0.9, 0.75), fract(rnd * 7.3));
    float inner = 0.65 + 0.35 * lmNoise(vLmUv * 1.7 + rnd * 40.0);
    lmEmis += warm * lit * inner * (1.0 - frm) * 0.8;
    alb = mix(alb * (0.8 + 0.4 * fract(rnd * 3.7)), vec3(0.16, 0.13, 0.10), frm);
    lmRough = mix(lmRough, 0.7, frm);
    lmMetal = mix(lmMetal, 0.0, frm);
  } else if (kind < 2.5) {
    // ---- wall with a procedural window grid
    vec2 cs = vLmWin.xy;
    vec2 cell = vLmUv / cs;
    vec2 id = floor(cell);
    vec2 f = fract(cell);
    vec2 dd = abs(f - 0.5);
    vec2 aa = fwidth(cell) * 0.75 + 0.002;
    float inX = 1.0 - smoothstep(vLmWin.z * 0.5 - aa.x, vLmWin.z * 0.5 + aa.x, dd.x);
    float inY = 1.0 - smoothstep(vLmWin.w * 0.5 - aa.y, vLmWin.w * 0.5 + aa.y, dd.y);
    if (vLmWin.z >= 0.999) inX = 1.0;
    if (vLmWin.w >= 0.999) inY = 1.0;
    if (fract(flood * 4.0 + 0.1) > 0.35) {
      // pointed (two-centred) window heads: the top of the rectangle is clipped by two arcs
      float hw = vLmWin.z * cs.x * 0.5;
      vec2 q = vec2(dd.x * cs.x + 0.7 * hw, (f.y - 0.5) * cs.y - (vLmWin.w * cs.y * 0.5 - 1.55 * hw));
      float am = aa.x * cs.x;
      if (q.y > 0.0) inX *= 1.0 - smoothstep(1.7 * hw - am, 1.7 * hw + am, length(q));
    }
    float inW = inX * inY * vert;
    // mullions inside continuous glazing
    float mull = 0.0;
    if (vLmWin.z >= 0.999) mull = max(mull, 1.0 - smoothstep(0.03, 0.06, (0.5 - dd.x) * cs.x));
    if (vLmWin.w >= 0.999) mull = max(mull, 1.0 - smoothstep(0.04, 0.08, (0.5 - dd.y) * cs.y));
    mull *= fade;
    float tintSel = floor(flood * 4.0 + 0.1);
    vec3 gcol = tintSel < 0.5 ? vec3(0.055, 0.07, 0.08) : tintSel < 1.5 ? vec3(0.05, 0.10, 0.16) : tintSel < 2.5 ? vec3(0.13, 0.09, 0.055) : vec3(0.05, 0.11, 0.10);
    // quantised: interpolated vertex colour jitters in the last bits and the hash amplifies that into per-pixel speckle
    float seed = floor(dot(diffuseColor.rgb, vec3(12.9, 78.2, 37.7)) * 64.0 + 0.5) / 64.0;
    float rnd = lmHash(id + seed);
    float rnd2 = lmHash(id * 1.7 + seed + 3.1);
    vec3 wall = lmWeather(alb, fc, 0.7, vert, vLmW.y, fade);
    vec3 gl = gcol * (0.75 + 0.5 * rnd2);
    gl = mix(gl, wall * 0.45, mull);
    alb = mix(wall, gl, inW);
    lmRough = mix(lmRough, mix(0.1, 0.6, mull), inW);
    lmMetal = mix(0.0, mix(0.6, 0.0, mull), inW);
    float lit = step(0.62, rnd) * nightW * inW * (1.0 - mull);
    vec3 warm = mix(vec3(1.0, 0.74, 0.42), vec3(0.8, 0.9, 1.0), step(0.7, rnd2));
    lmEmis += warm * lit * (0.55 + 0.6 * rnd2);
    flood = 0.0;
  } else if (kind < 3.5) {
    // ---- lamp / sign
    lmEmis += alb * vLmWin.x * max(nightW, vLmWin.y);
  } else if (kind < 4.5) {
    // ---- clock dial
    vec2 p = (vLmUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.x, p.y);
    vec3 dial = vec3(0.86, 0.82, 0.68);
    float ink = 0.0;
    ink = max(ink, smoothstep(0.90, 0.93, r));
    float tk = abs(fract(ang / 6.2831853 * 12.0 + 0.5) - 0.5);
    ink = max(ink, (1.0 - smoothstep(0.05, 0.08, tk)) * step(0.68, r) * step(r, 0.86));
    float tk2 = abs(fract(ang / 6.2831853 * 60.0 + 0.5) - 0.5);
    ink = max(ink, (1.0 - smoothstep(0.12, 0.2, tk2)) * step(0.80, r) * step(r, 0.86));
    float ha = uLmClock / 12.0 * 6.2831853;
    float ma = fract(uLmClock) * 6.2831853;
    vec2 qh = vec2(p.x * cos(ha) - p.y * sin(ha), p.x * sin(ha) + p.y * cos(ha));
    vec2 qm = vec2(p.x * cos(ma) - p.y * sin(ma), p.x * sin(ma) + p.y * cos(ma));
    ink = max(ink, step(abs(qh.x), 0.055) * step(-0.1, qh.y) * step(qh.y, 0.48));
    ink = max(ink, step(abs(qm.x), 0.035) * step(-0.12, qm.y) * step(qm.y, 0.74));
    ink = max(ink, 1.0 - smoothstep(0.06, 0.08, r));
    alb = mix(dial, vec3(0.03, 0.03, 0.035), ink);
    if (r > 1.0) alb = vec3(0.28, 0.24, 0.18);
    lmEmis += vec3(1.0, 0.9, 0.66) * (1.0 - ink) * step(r, 1.0) * nightW * 1.5;
    lmRough = 0.4;
  } else {
    // ---- stadium seating: rows along v, blocks along u
    vec2 uvs = vLmUv;
    float row = fract(uvs.y / 0.8);
    float block = lmHash(vec2(floor(uvs.x / 14.0), floor(uvs.y / 6.4)));
    vec3 c2 = vLmWin.xyz;
    vec3 sc = mix(alb, c2, step(0.55, block));
    float seat = smoothstep(0.1, 0.2, row) * (0.75 + 0.25 * step(0.5, fract(uvs.x / 0.55)) * fade);
    float aisle = step(abs(fract(uvs.x / 14.0) - 0.5), 0.46);
    alb = mix(vec3(0.42, 0.41, 0.39), sc * seat, aisle * (0.55 + 0.45 * fade) ) ;
    alb = lmWeather(alb, fc, 0.4, 1.0, 10.0, fade);
  }
  if (flood > 0.0) {
    float pool = 0.72 + 0.28 * sin(fc.x * 0.55 + fc.y * 0.13);
    float up = 0.45 + 0.55 * exp(-max(vLmW.y, 0.0) / 26.0);
    lmEmis += alb * vec3(1.0, 0.70, 0.40) * flood * uLmNight * pool * up * (0.3 + 0.7 * vert) * 1.05;
  }
  diffuseColor.rgb = alb;
}
`;

let shared: THREE.MeshStandardMaterial | null = null;

export function landmarkMaterial(): THREE.MeshStandardMaterial {
  if (shared) return shared;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true });
  m.name = 'landmarks';
  m.envMapIntensity = 1;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLmNight = lmUniforms.uLmNight;
    shader.uniforms.uLmClock = lmUniforms.uLmClock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_MAIN)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = lmRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = lmMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lmEmis;');
  };
  m.customProgramCacheKey = () => 'landmarks-v2';
  shared = m;
  return m;
}
