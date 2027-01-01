// The three materials of the buildings module:
//   facade  MeshStandardMaterial patched to read bay/storey tiles from texture arrays, add weathering and night windows
//   trim    vertex-coloured MeshStandardMaterial for real 3-D detail, with world-space dirt
//   signs   atlas-mapped boards that glow at night
import * as THREE from 'three';
import type { TileSet } from './tiles';

export interface Shared { uNight: { value: number }; uWet: { value: number }; uNoise: { value: THREE.Texture } }

/** tileable fbm noise, four independent channels (two blotchy, one for streaks, one fine grain) */
export function makeNoise(rnd: () => number, size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const chan = (c: number, base: number, oct: number) => {
    const acc = new Float32Array(size * size);
    let amp = 1, freq = base, total = 0;
    for (let o = 0; o < oct; o++) {
      const lat = new Float32Array(freq * freq);
      for (let i = 0; i < lat.length; i++) lat[i] = rnd();
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * freq, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * freq, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
          const a = lat[(y0 % freq) * freq + (x0 % freq)], b = lat[(y0 % freq) * freq + ((x0 + 1) % freq)];
          const c2 = lat[((y0 + 1) % freq) * freq + (x0 % freq)], d = lat[((y0 + 1) % freq) * freq + ((x0 + 1) % freq)];
          acc[y * size + x] += amp * (a + (b - a) * sx + (c2 - a) * sy + (a - b - c2 + d) * sx * sy);
        }
      }
      total += amp; amp *= 0.5; freq *= 2;
    }
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < acc.length; i++) { lo = Math.min(lo, acc[i]); hi = Math.max(hi, acc[i]); }
    for (let i = 0; i < acc.length; i++) data[i * 4 + c] = Math.round(((acc[i] - lo) / (hi - lo)) * 255);
    void total;
  };
  chan(0, 4, 5); chan(1, 4, 5); chan(2, 8, 4); chan(3, 32, 3);
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const FACADE_VERT_PARS = /* glsl */ `
attribute vec4 aGeo; attribute vec4 aLay; attribute vec3 aTint; attribute vec4 aSeed;
varying vec2 vFuv; varying vec4 vGeo;
flat varying vec4 vLay; flat varying vec3 vTint; flat varying vec4 vSeed;
`;
const FACADE_VERT = /* glsl */ `
vFuv = uv; vGeo = aGeo; vLay = aLay; vTint = aTint; vSeed = aSeed;
`;

const FACADE_FRAG_PARS = /* glsl */ `
uniform mediump sampler2DArray uTexA; uniform mediump sampler2DArray uTexB; uniform mediump sampler2DArray uTexGA; uniform mediump sampler2DArray uTexGB; uniform sampler2D uNoise;
uniform float uNight; uniform float uWet; uniform float uRelief; uniform float uGlow;
varying vec2 vFuv; varying vec4 vGeo;
flat varying vec4 vLay; flat varying vec3 vTint; flat varying vec4 vSeed;
float bH21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

const FACADE_FRAG = /* glsl */ `
vec3 fAlb = vec3(0.5); float fRough = 0.9; float fMetal = 0.0; vec3 fEmis = vec3(0.0); vec2 fDH = vec2(0.0);
{
  float mode = vLay.w, bs = vSeed.x, cs = vSeed.y, wth = vSeed.w;
  vec3 tint = vTint;
  vec2 so = vec2(bs * 37.0, bs * 91.0);
  if (mode < 0.5) {
    float s = vFuv.x, y = vFuv.y;
    float gH = vGeo.y, fH = vGeo.z, topY = vGeo.w;
    float layer, fl = -1.0, zh = gH; vec2 cuv;
    // the clamps keep the last pixel row of a storey from rounding into the next one
    if (y < gH) { layer = vLay.x; cuv = vec2(s, min(y / gH, 0.9985)); }
    else if (y < topY) {
      zh = fH;
      float f = min((y - gH) / fH, floor((topY - gH) / fH + 0.5) - 0.0015); fl = floor(f); cuv = vec2(s, f);
      layer = vLay.y + floor(bH21(vec2(fl * 7.13 + cs * 91.7, bs * 57.3 + cs * 13.1)) * vLay.z * 0.999);
    } else { layer = -mode; fl = 99.0; zh = 3.2; cuv = vec2(s, (y - topY) / 3.2); }
    vec2 tuv = vec2(cuv.x, 1.0 - fract(cuv.y));
    // gradients from the continuous wall coordinates: cuv jumps between ground floor, storeys and parapet, and its
    // screen derivatives there would pick the smallest mip (a dashed line along every such seam)
    vec2 ddx = vec2(dFdx(s), -dFdx(y) / zh), ddy = vec2(dFdy(s), -dFdy(y) / zh);
    vec4 ta, tb; float h1 = 0.5, h2 = 0.5;
    if (y < gH) {
      ta = textureGrad(uTexGA, vec3(tuv, layer), ddx, ddy);
      tb = textureGrad(uTexGB, vec3(tuv, layer), ddx, ddy);
      #ifdef B_RELIEF
        h1 = textureGrad(uTexGB, vec3(tuv + ddx, layer), ddx, ddy).b;
        h2 = textureGrad(uTexGB, vec3(tuv + ddy, layer), ddx, ddy).b;
      #endif
    } else {
      ta = textureGrad(uTexA, vec3(tuv, layer), ddx, ddy);
      tb = textureGrad(uTexB, vec3(tuv, layer), ddx, ddy);
      #ifdef B_RELIEF
        h1 = textureGrad(uTexB, vec3(tuv + ddx, layer), ddx, ddy).b;
        h2 = textureGrad(uTexB, vec3(tuv + ddy, layer), ddx, ddy).b;
      #endif
    }
    float tintM = ta.a, glass = tb.r, glow = tb.g;
    fRough = tb.a;
    vec3 alb = ta.rgb * mix(vec3(1.0), tint * 1.73, tintM);
    #ifdef B_RELIEF
      fDH = vec2(h1 - tb.b, h2 - tb.b) * uRelief;
    #endif

    // ---- weathering in wall space (metres along the wall, height), so it never repeats with the tiles
    vec2 wuv = vec2(vGeo.x, y);
    float nL = texture2D(uNoise, wuv * 0.013 + so).r;
    float nM = texture2D(uNoise, wuv * 0.07 + so.yx).g;
    float nS = texture2D(uNoise, vec2(wuv.x * 0.37, wuv.y * 0.022) + so).b;
    float nF = texture2D(uNoise, wuv * 0.83).a;
    float wall = 1.0 - glass;
    float painted = tintM * wall;
    alb *= mix(1.0, 0.80 + 0.40 * nL, 0.85 * painted);
    vec2 pc = floor(wuv / vec2(2.9, 2.1) + so);
    float ph = bH21(pc);
    alb *= 1.0 + step(0.9, ph) * painted * wth * (bH21(pc + 3.1) - 0.45) * 0.32;
    float dTop = max(0.0, topY + 1.0 - y);
    float topW = exp(-dTop * 0.17);
    float streak = smoothstep(0.38, 0.70, nS) * (0.28 + 0.72 * topW) * wth;
    float damp = smoothstep(0.50, 0.78, nM * 0.55 + nL * 0.5) * wth * (0.35 + 0.65 * topW);
    float base = smoothstep(2.6, 0.0, y) * (0.35 + 0.65 * nM) * (0.5 + 0.5 * wth);
    float salt = smoothstep(0.62, 0.9, texture2D(uNoise, wuv * 0.19 + so).r) * wth * painted;
    alb = mix(alb, alb * 1.12 + vec3(0.035), salt * 0.45);
    alb *= 1.0 - 0.08 * topW * wth * wall;
    alb = mix(alb, alb * 0.38 + vec3(0.02, 0.018, 0.014), streak * 0.85 * wall);
    alb = mix(alb, alb * vec3(0.52, 0.58, 0.44), damp * 0.72 * wall);
    alb = mix(alb, alb * 0.48 + vec3(0.02, 0.017, 0.012), base * 0.7 * wall);
    alb *= 0.9 + 0.2 * nF;
    fRough = mix(fRough, min(1.0, fRough + 0.1), streak * wall);

    // ---- windows at night
    float wh = bH21(vec2(fl * 3.7 + cs * 173.3, bs * 311.7 + fl * 1.3));
    float litP = fl < 0.0 ? 0.72 : vSeed.z;
    float on = step(wh, litP) * smoothstep(wh * 0.3 + 0.28, wh * 0.3 + 0.42, uNight);
    float ch = fract(wh * 17.13 + cs * 5.0);
    vec3 lc = ch < 0.5 ? vec3(1.0, 0.70, 0.38) : (ch < 0.78 ? vec3(1.0, 0.85, 0.62) : (ch < 0.95 ? vec3(0.80, 0.97, 0.86) : vec3(0.55, 0.72, 1.0)));
    float lum = dot(ta.rgb, vec3(0.3, 0.6, 0.1));
    // soft-knee so curtains and shop interiors keep their detail instead of clipping to white; half the surface colour comes through
    float gain = fl < 0.0 ? 0.25 + 6.0 * lum / (1.0 + 3.6 * lum) : 0.2 + 2.3 * lum / (1.0 + 1.2 * lum);
    vec3 chroma = mix(vec3(1.0), ta.rgb / max(lum, 0.06), 0.5);
    fEmis = lc * chroma * glass * on * gain * (0.6 + 0.8 * fract(wh * 7.7)) * uGlow;
    fEmis += ta.rgb * glow * step(fl, -0.5) * smoothstep(0.3, 0.55, uNight) * 1.1;
    fMetal = glass * 0.45;
    fRough = mix(fRough, fRough * 0.5, uWet * wall);
    alb *= 1.0 - 0.18 * uWet * wall;
    fAlb = alb;
  } else {
    vec2 ruv = vFuv;
    // three scales of noise at unrelated sizes and angles: nothing lines up again within a few hundred metres
    vec2 rA = vec2(ruv.x * 0.8 - ruv.y * 0.6, ruv.x * 0.6 + ruv.y * 0.8), rB = vec2(ruv.x * 0.28 + ruv.y * 0.96, ruv.y * 0.28 - ruv.x * 0.96);
    float nL = texture2D(uNoise, ruv * 0.0137 + so).r;
    float nM = texture2D(uNoise, rA * 0.041 + so.yx).g;
    float nB = texture2D(uNoise, rB * 0.0061 + so * 0.37).b;
    float nF = texture2D(uNoise, ruv * 0.9).a;
    float blot = nM * 0.5 + nL * 0.34 + nB * 0.3;
    vec3 alb = tint;
    if (mode < 1.5) {
      float kind = vLay.x;
      float px = max(fwidth(ruv.x), fwidth(ruv.y));
      alb *= 0.78 + 0.26 * nL + 0.16 * nB;
      if (kind < 0.5) {
        // old concrete screed in 3 m panels
        vec2 sl = abs(fract(ruv / 3.0) - 0.5);
        alb *= 1.0 - 0.16 * smoothstep(0.485, 0.5, max(sl.x, sl.y)) * clamp(1.0 - px / 0.5, 0.0, 1.0);
        alb *= 0.95 + 0.1 * bH21(floor(ruv / 3.0) + so);
        fRough = 0.96;
      } else if (kind < 1.5) {
        // bitumen felt laid in 1 m rolls, lighter grit worn through, the odd silver-painted repair
        vec2 fr = bs > 0.5 ? ruv : ruv.yx;
        float lap = smoothstep(0.44, 0.5, abs(fract(fr.x) - 0.5)) * clamp(1.0 - px / 0.25, 0.0, 1.0);
        alb *= 1.0 - 0.22 * lap;
        alb *= 0.9 + 0.2 * bH21(vec2(floor(fr.x), floor(fr.y / 7.0 + bH21(vec2(floor(fr.x), bs)))) + so);
        alb = mix(alb, vec3(0.42, 0.43, 0.44), step(0.93, bH21(floor(ruv / vec2(4.3, 3.1)) + so.yx)) * 0.55);
        fRough = 0.88;
      } else if (kind < 2.5) {
        // china mosaic: broken white tile, every chip a slightly different white
        float chip = bH21(floor(ruv / 0.16) + so);
        alb *= mix(1.0, 0.78 + 0.36 * chip, clamp(1.0 - px / 0.12, 0.0, 1.0));
        alb = mix(alb, alb * vec3(0.78, 0.74, 0.66), smoothstep(0.35, 0.8, nL) * 0.5);
        fRough = 0.7;
      } else {
        // brick-bat coba / clay terrace tiles
        vec2 tl = abs(fract(ruv / 0.3) - 0.5);
        float aa = clamp(1.0 - px / 0.2, 0.0, 1.0);
        alb *= 1.0 - 0.2 * aa * smoothstep(0.44, 0.5, max(tl.x, tl.y));
        alb *= mix(1.0, 0.84 + 0.3 * bH21(floor(ruv / 0.3) + so), aa);
        alb = mix(alb, alb * 0.8 + vec3(0.05, 0.05, 0.045), smoothstep(0.45, 0.8, nB) * 0.4);
        fRough = 0.92;
      }
      // damp and dirt collect in irregular patches, and along the parapets
      alb = mix(alb, alb * vec3(0.5, 0.52, 0.45), smoothstep(0.55, 0.78, blot) * 0.62);
      alb = mix(alb, alb * vec3(0.62, 0.6, 0.5) + vec3(0.02), smoothstep(0.6, 0.9, nL * 0.6 + nM * 0.6) * 0.35);
      alb *= 0.86 + 0.28 * nF;
    } else if (mode < 2.5) {
      // corrugated sheets, ribs run up the slope (v)
      float aa = clamp(1.0 - fwidth(ruv.x) / 0.14, 0.0, 1.0);
      alb *= 1.0 - 0.3 * aa * (0.5 + 0.5 * sin(ruv.x * 25.13));
      float sheet = bH21(floor(ruv / vec2(1.0, 2.4)) + so);
      alb *= 0.9 + 0.16 * sheet;
      alb *= 0.86 + 0.18 * nL + 0.12 * nB;
      alb *= 1.0 - 0.3 * smoothstep(0.47, 0.5, abs(fract(ruv.y / 2.4) - 0.5)) * clamp(1.0 - fwidth(ruv.y) / 0.6, 0.0, 1.0);
      // rust creeps from the laps and gathers in patches; a few sheets have been replaced or painted over
      float rust = smoothstep(0.5, 0.8, blot + 0.12 * sheet) * wth;
      alb = mix(alb, vec3(0.2, 0.125, 0.085) * (0.75 + 0.5 * nF), rust * 0.62);
      alb = mix(alb, alb * 1.18 + vec3(0.03), step(0.94, sheet) * 0.6);
      fRough = mix(0.55, 0.9, rust); fMetal = 0.3 * (1.0 - rust);
    } else {
      // clay Mangalore tiles
      vec2 tc = ruv / vec2(0.24, 0.36);
      tc.x += 0.5 * floor(tc.y);
      vec2 tf = fract(tc);
      float aa = clamp(1.0 - fwidth(ruv.y) / 0.25, 0.0, 1.0);
      alb *= mix(1.0, 0.75 + 0.4 * bH21(floor(tc) + so), aa);
      alb *= 1.0 - aa * (0.35 * smoothstep(0.7, 1.0, tf.y) + 0.25 * abs(tf.x - 0.5));
      alb *= 0.88 + 0.24 * nL;
      alb = mix(alb, alb * vec3(0.4, 0.45, 0.35), smoothstep(0.52, 0.8, blot) * 0.7);
      fRough = 0.9;
    }
    fRough = mix(fRough, fRough * 0.45, uWet);
    fAlb = alb * (1.0 - 0.2 * uWet);
  }
}
diffuseColor.rgb = fAlb;
`;

const FACADE_NORMAL = /* glsl */ `
#ifdef B_RELIEF
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (fDH.x * r1 + fDH.y * r2);
  normal = normalize(abs(det) * normal - grad);
}
#endif
`;

export function facadeMaterial(tiles: TileSet, shared: Shared, relief: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  if (relief) m.defines = { ...(m.defines || {}), B_RELIEF: '' };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTexA = { value: tiles.a }; sh.uniforms.uTexB = { value: tiles.b }; sh.uniforms.uTexGA = { value: tiles.ga }; sh.uniforms.uTexGB = { value: tiles.gb };
    sh.uniforms.uNoise = shared.uNoise; sh.uniforms.uNight = shared.uNight; sh.uniforms.uWet = shared.uWet;
    sh.uniforms.uRelief = { value: 0.22 }; sh.uniforms.uGlow = { value: 0.7 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FACADE_VERT_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + FACADE_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FACADE_FRAG_PARS)
      .replace('#include <map_fragment>', FACADE_FRAG)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(fRough, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fMetal;')
      .replace('#include <normal_fragment_maps>', FACADE_NORMAL)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fEmis;');
  };
  m.customProgramCacheKey = () => 'mm-facade' + (relief ? '-r' : '');
  return m;
}

export function trimMaterial(shared: Shared): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = shared.uNoise; sh.uniforms.uNight = shared.uNight; sh.uniforms.uWet = shared.uWet;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec3 vCol; flat varying float vMat; varying vec3 vOP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCol = aCol.rgb; vMat = floor(aCol.a * 255.0 + 0.5); vOP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; uniform float uNight; uniform float uWet; varying vec3 vCol; flat varying float vMat; varying vec3 vOP;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 tc = pow(vCol, vec3(2.2));
        float tR = 0.92, tM = 0.0; vec3 tE = vec3(0.0);
        {
          float across = vOP.x * 0.8 + vOP.z * 0.6;
          float n = texture2D(uNoise, vec2(across, vOP.y + vOP.z * 0.3) * 0.11).g;
          float ns = texture2D(uNoise, vec2(across * 0.4, vOP.y * 0.03)).b;
          float up = max(normalize(cross(dFdx(vOP), dFdy(vOP))).y, 0.0);
          if (vMat < 0.5) { tc *= 0.8 + 0.34 * n; tc *= 1.0 - 0.34 * smoothstep(0.45, 0.8, ns) * (1.0 - up); tc *= 1.0 - 0.3 * up; tc = mix(tc, tc * vec3(0.66, 0.68, 0.54), smoothstep(0.62, 0.88, n) * 0.45); }
          else if (vMat < 1.5) { tc *= 0.84 + 0.28 * n; tR = 0.62; tc *= 1.0 - 0.2 * up; }
          else if (vMat < 2.5) { tc *= 0.8 + 0.35 * n; tR = 0.42; tM = 0.75; }
          else if (vMat < 3.5) { tE = tc * smoothstep(0.3, 0.55, uNight) * 2.2; tR = 0.5; }
          else if (vMat < 4.5) { tc *= 0.85 + 0.25 * n; tR = 0.42; }
          else if (vMat < 5.5) { tc *= 0.8 + 0.35 * n; tR = 1.0; }
          else if (vMat < 6.5) { tR = 0.08; tM = 0.5; }
          else {
            // heaps of goods (fruit, sacks, folded cloth): every fist-sized cell its own shade, a few of another hue
            vec3 cell = floor(vOP * vec3(8.0, 11.0, 8.0));
            float gh = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            float fade = clamp(1.0 - length(fwidth(vOP)) * 5.0, 0.0, 1.0);
            tc *= mix(0.92, 0.6 + 0.64 * gh, fade);
            tc = mix(tc, tc.gbr * 0.9, step(0.84, fract(gh * 57.31)) * 0.55 * fade);
            tR = 0.8;
          }
          tR = mix(tR, tR * 0.5, uWet);
        }
        diffuseColor.rgb = tc;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = tM;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += tE;');
  };
  m.customProgramCacheKey = () => 'mm-trim';
  return m;
}

export function signMaterial(atlas: THREE.Texture, shared: Shared): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.78, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = shared.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight; varying float vGlow;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vGlow * smoothstep(0.3, 0.55, uNight) * 1.6;');
  };
  m.customProgramCacheKey = () => 'mm-sign';
  return m;
}
