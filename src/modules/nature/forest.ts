// The urban forest: materials (wind, puffy-normal foliage), impostor baking, shadow proxies, level-of-detail bins
// and the placement of several thousand trees along streets, promenades, maidans and parks.
import * as THREE from 'three';
import type { Area, GameContext, RoadEdge, Vec2 } from '../../core/types';
import { pointInPoly } from '../../core/geom';
import { BLOOM_SHIFT, type Atlas } from './atlas';
import { makeCanvas, rr, TileCloud, type Rng } from './common';
import type { ShoreField } from './sea';
import { buildTreeModels, SPECIES, type SpeciesId, type TreeModel } from './treegen';

export interface WindUniforms {
  uWind: { value: THREE.Vector4 }; uSunView: { value: THREE.Vector3 }; uBack: { value: THREE.Color }; uTopY?: { value: number[] };
  /** 1 while the pass being drawn is multisampled (cut-out edges then go through alpha-to-coverage), else 0 */
  uA2C: { value: number };
}

const NORMAL_NO_FLIP = THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '');

interface FoliageOpts {
  extra?: boolean; billboard?: boolean;
  /** plain colour output (for baking impostors): no lighting terms are patched */
  unlit?: boolean;
  /** leaf cards shrink away as the camera comes within a few metres of them (needs the aCard attribute) */
  nearFade?: boolean;
  /** for textures with ordinary box-filtered mips: extra alpha per mip level, and the texture size in texels */
  mipBoost?: number; texSize?: [number, number];
}

/**
 * The cut-out test for leaves. With multisampling the alpha is sharpened to a one pixel ramp round the threshold and
 * handed to alpha-to-coverage, which anti-aliases the leaf outlines; without it this is a plain alpha test. Either way
 * a fragment is in or out: nothing is stippled and nothing is left half transparent.
 */
function cutout(opts: FoliageOpts): string {
  const boost = opts.mipBoost && opts.texSize ? `{
      vec2 natT = vMapUv * vec2(${opts.texSize[0].toFixed(1)}, ${opts.texSize[1].toFixed(1)});
      vec2 natDx = dFdx(natT), natDy = dFdy(natT);
      natA *= 1.0 + max(0.0, 0.5 * log2(max(dot(natDx, natDx), dot(natDy, natDy)))) * ${opts.mipBoost.toFixed(3)};
    }` : '';
  return `
  #ifdef USE_ALPHATEST
  {
    float natA = diffuseColor.a;
    ${boost}
    if (uA2C > 0.5) {
      natA = (natA - alphaTest) / max(fwidth(natA), 0.0001) + 0.5;
      if (natA <= 0.0) discard;
      diffuseColor.a = min(natA, 1.0);
    } else {
      if (natA < alphaTest) discard;
      diffuseColor.a = 1.0;
    }
  }
  #endif`;
}

/** Adds wind sway, per-instance blossom switching, un-flipped "puffy" normals and leaf back-lighting to a built-in material. */
export function patchFoliage<T extends THREE.Material>(mat: T, u: WindUniforms, opts: FoliageOpts = {}): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = u.uWind; shader.uniforms.uSunView = u.uSunView; shader.uniforms.uBack = u.uBack; shader.uniforms.uA2C = u.uA2C;
    if (opts.billboard && u.uTopY) shader.uniforms.uTopY = u.uTopY;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aWind;
        attribute float aBloom;
        ${opts.extra ? 'attribute float aExtra;' : ''}
        ${opts.billboard ? 'attribute float aTop; uniform float uTopY[16];' : ''}
        ${opts.nearFade ? 'attribute vec3 aCard;' : ''}
        uniform vec4 uWind;
        varying float vLeaf;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_MAP
        ${opts.billboard ? `float cellI = aExtra + aTop * 16.0;
          vMapUv = (vec2(mod(cellI, 8.0), floor(cellI / 8.0)) + uv) * vec2(0.125, 0.25);`
        : opts.extra ? `if (aBloom > 0.5 && aBloom < 1.5) vMapUv.x += step(0.5, mod(aExtra, 2.0)) * ${BLOOM_SHIFT.toFixed(4)};` : ''}
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${opts.billboard ? 'if (aTop > 0.5) transformed.y = uTopY[int(aExtra + 0.5)];' : ''}
        ${opts.extra && !opts.billboard ? 'if (aBloom > 1.5 && mod(floor(aExtra * 0.5), 2.0) < 0.5) transformed = vec3(0.0); // painted trunk band only on flagged (street) trees' : ''}`)
      .replace('#include <project_vertex>', `
        ${opts.nearFade ? `{
          // a leaf card closes up about its centre as the camera comes near, so no card is ever spread across the screen
          vec4 natC = vec4(transformed + aCard, 1.0);
          #ifdef USE_INSTANCING
            natC = instanceMatrix * natC;
          #endif
          float natNear = smoothstep(2.6, 5.4, length((modelViewMatrix * natC).xyz));
          transformed += aCard * (1.0 - natNear);
        }` : ''}
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          vec3 natOrigin = instanceMatrix[3].xyz;
        #else
          vec3 natOrigin = vec3(0.0);
        #endif
        {
          float ph = natOrigin.x * 0.137 + natOrigin.z * 0.173;
          float t = uWind.w;
          float gust = 0.55 + 0.45 * sin(t * 0.7 + ph) + 0.3 * sin(t * 1.9 + ph * 2.3 + aWind.z * 3.0);
          float bend = aWind.x * uWind.z * gust;
          mvPosition.xz += uWind.xy * bend * 0.6;
          mvPosition.y -= bend * bend * 0.1;
          vec3 fl = vec3(sin(t * 4.3 + aWind.z * 37.0 + ph), sin(t * 5.1 + aWind.z * 51.0), sin(t * 3.7 + aWind.z * 23.0 + ph));
          mvPosition.xyz += fl * (aWind.y * (0.015 + uWind.z * 0.075));
        }
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;
        vLeaf = aWind.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunView; uniform vec3 uBack; uniform float uA2C; varying float vLeaf;`)
      .replace('#include <alphatest_fragment>', cutout(opts));
    if (opts.unlit) return;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', NORMAL_NO_FLIP)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // light coming through the leaves when looking towards the sun
          float through = pow(max(dot(-normalize(vViewPosition), uSunView), 0.0), 3.0);
          float away = clamp(0.55 - dot(normal, uSunView), 0.0, 1.0);
          totalEmissiveRadiance += diffuseColor.rgb * uBack * (through * 0.5 + away * 0.26) * min(vLeaf * 3.0, 1.0);
        }`)
      // (standard materials only) foliage is lit as a matt volume: see buildForest
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #ifdef STANDARD
          reflectedLight.directSpecular *= 0.0; reflectedLight.indirectSpecular *= 0.0;
        #endif`);
  };
  mat.customProgramCacheKey = () => `nat-foliage-${opts.extra ? 1 : 0}-${opts.billboard ? 1 : 0}-${opts.unlit ? 1 : 0}-${opts.nearFade ? 1 : 0}-${opts.mipBoost ?? 0}-${opts.texSize ? opts.texSize.join('x') : ''}`;
  return mat;
}

let canvasMsaa: boolean | null = null;

/** Whether the pass now being drawn is multisampled (so alpha-to-coverage does something). */
export function multisampled(renderer: THREE.WebGLRenderer): boolean {
  const rt = renderer.getRenderTarget();
  if (rt) return rt.samples > 0;
  if (canvasMsaa === null) canvasMsaa = !!renderer.getContext().getContextAttributes()?.antialias;
  return canvasMsaa;
}

interface Placed { x: number; z: number; sp: SpeciesId; s: number; /** extra vertical stretch (crowns lifted clear of a road) */ vy: number; rot: number; bloom: number; tint: number; street: boolean; paint?: boolean }

export interface Forest {
  cloud: TileCloud;
  trees: { x: number; z: number; r: number }[];
  uniforms: WindUniforms;
  count: number;
  blobMaterial: THREE.MeshBasicMaterial;
  /** the far (impostor) mesh: its top-view quad is only drawn when the camera is high */
  far: THREE.InstancedMesh;
  foliage: THREE.Material[];
  atlasMaterial: THREE.Material;
}

// ---------------------------------------------------------------------------------------------- placement

/** clear height under any crown that overhangs a carriageway (metres) */
const ROAD_CLEAR = 5.6;

function placeTrees(ctx: GameContext, models: Record<SpeciesId, TreeModel>, shore: ShoreField, rng: Rng): Placed[] {
  const city = ctx.city, low = ctx.quality === 'low';
  const placed: Placed[] = [];
  const grid = new Map<number, Placed[]>();
  const GC = 10;
  const gkey = (x: number, z: number) => (Math.floor(x / GC) + 512) * 4096 + Math.floor(z / GC) + 512;
  const tooClose = (x: number, z: number, r: number) => {
    const cx = Math.floor(x / GC), cz = Math.floor(z / GC);
    for (let i = cx - 2; i <= cx + 2; i++) for (let j = cz - 2; j <= cz + 2; j++) {
      const arr = grid.get((i + 512) * 4096 + j + 512);
      if (arr) for (const p of arr) { const need = (r + models[p.sp].radius * p.s) * 0.42; if ((p.x - x) ** 2 + (p.z - z) ** 2 < need * need) return true; }
    }
    return false;
  };
  /** clearance class from nearby buildings: 0 = tight, 1 = medium, 2 = open */
  const clearance = (x: number, z: number): number => {
    let c = 2;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 6.283 + 0.3, dx = Math.cos(a), dz = Math.sin(a);
      if (city.buildingAt(x + dx * 2.6, z + dz * 2.6)) return 0;
      if (c > 1 && (city.buildingAt(x + dx * 5.5, z + dz * 5.5) || city.buildingAt(x + dx * 4, z + dz * 4))) c = 1;
    }
    return c;
  };
  const BIG: SpeciesId[] = ['raintree', 'banyan', 'peepal', 'gulmohar', 'copperpod'];
  // keep the forecourts of the landmarks open: [x, z, radius]
  const clearings: [number, number, number][] = [];
  for (const b of city.buildings) if (b.landmark) clearings.push([b.c[0], b.c[1], Math.sqrt(b.area) * 0.5 + (b.landmark === 'gateway' ? 95 : 16)]);
  const inClearing = (x: number, z: number) => { for (const c of clearings) if ((x - c[0]) ** 2 + (z - c[1]) ** 2 < c[2] * c[2]) return true; return false; };
  const add = (x: number, z: number, sp: SpeciesId, s: number, street: boolean, gapScale = 1): boolean => {
    if (!city.inBounds(x, z, 3) || !city.isLandExact(x, z) || shore.landDist(x, z) < 1.2) return false;
    if (city.buildingAt(x, z) || city.onRoad(x, z, 0.45)) return false;
    if (inClearing(x, z) && (!street || rng() < 0.6)) return false;
    const a = city.areaAt(x, z);
    if (a && (a.kind === 'railway' || a.kind === 'water')) return false;
    if (tooClose(x, z, models[sp].radius * s * gapScale)) return false;
    if (low && rng() < 0.5) return true; // half density on phones (still "succeeds" so rows keep their rhythm)
    // A crown that reaches over a carriageway is lifted until its lowest leaves are ROAD_CLEAR above the road: buses
    // pass under it and the chase camera never has to fly through leaves. The tree grows taller rather than wider
    // (a high-pruned street tree), and only when that is not enough does the whole tree scale up.
    let vy = 1;
    const m = models[sp];
    if (m.clearY < 50 && city.onRoad(x, z, m.radius * s * 0.9)) {
      const need = ROAD_CLEAR / (m.clearY * 0.94); // 0.94: the smallest per-tree height variation
      if (s < need) { vy = need / s; if (vy > 1.4) { s = need / 1.4; vy = 1.4; } }
    }
    const p: Placed = { x, z, sp, s, vy, rot: rng() * 6.283, bloom: models[sp].bloom && rng() < (sp === 'gulmohar' ? 0.42 : 0.5) ? 1 : 0, tint: rng(), street, paint: street && rng() < 0.7 };
    placed.push(p);
    const k = gkey(x, z); let arr = grid.get(k); if (!arr) grid.set(k, (arr = [])); arr.push(p);
    return true;
  };
  /** pick a species that fits the space; returns null when nothing does */
  const fit = (x: number, z: number, want: SpeciesId): [SpeciesId, number] | null => {
    return fit0(x, z, want);
  };
  const fit0 = (x: number, z: number, want: SpeciesId): [SpeciesId, number] | null => {
    const c = clearance(x, z);
    if (c === 2) return [want, rr(rng, 0.82, 1.18)];
    if (c === 1) {
      if (want === 'ashoka' || want === 'palm') return [want, rr(rng, 0.85, 1.15)];
      if (want === 'raintree' || want === 'banyan') return rng() < 0.5 ? ['copperpod', rr(rng, 0.72, 0.9)] : ['peepal', rr(rng, 0.66, 0.8)];
      return [want, rr(rng, 0.66, 0.82)];
    }
    return rng() < 0.75 ? ['ashoka', rr(rng, 0.75, 1.1)] : ['palm', rr(rng, 0.8, 1.05)];
  };

  // 1. coconut palms along the Marine Drive promenade, just inland of the sea wall
  {
    const sw = city.seaWall;
    let acc = 6, next = 8;
    for (let i = 1; i < sw.length; i++) {
      const a = sw[i - 1], b = sw[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-3) continue;
      const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
      while (acc + l >= next) {
        const t = (next - acc) / l, px = a[0] + (b[0] - a[0]) * t, pz = a[1] + (b[1] - a[1]) * t;
        let nx = dz, nz = -dx; // left of travel (north -> south) is inland
        if (!city.isLandExact(px + nx * 3, pz + nz * 3)) { nx = -nx; nz = -nz; }
        const off = rr(rng, 2.3, 3.8);
        add(px + nx * off, pz + nz * off, 'palm', rr(rng, 0.82, 1.2), true, 0.5);
        next += 14 + rr(rng, -1.5, 1.5);
      }
      acc += l;
    }
  }

  // 2. street trees on the wider footpaths
  {
    const palettes: SpeciesId[][] = [
      ['raintree', 'raintree', 'peepal'], ['gulmohar', 'copperpod', 'gulmohar'], ['copperpod', 'copperpod', 'raintree'], ['peepal', 'banyan', 'raintree'],
      ['ashoka', 'ashoka', 'gulmohar'], ['raintree', 'gulmohar', 'copperpod'], ['banyan', 'raintree', 'copperpod'], ['palm', 'copperpod', 'ashoka'],
    ];
    const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
    const ep = { x: 0, z: 0, dx: 0, dz: 1 };
    for (const e of city.edges as RoadEdge[]) {
      const sw = city.sidewalkWidth(e);
      if (sw < 2.4 || e.roundabout) continue;
      const md = e.name === 'Marine Drive';
      const pal = md ? (['palm', 'copperpod', 'raintree', 'palm'] as SpeciesId[]) : palettes[hash(e.name || 'e' + e.id) % palettes.length];
      const fill = e.kind === 'tertiary' ? 0.62 : 0.8;
      const r0 = Math.max(4, city.junctionRadius(e.a) + 6), r1 = Math.max(4, city.junctionRadius(e.b) + 6);
      for (const side of [1, -1]) {
        let d = r0 + rng() * 8;
        while (d < e.len - r1) {
          const gap = rr(rng, 12, 20);
          if (rng() < fill) {
            city.edgePoint(e, d, ep);
            const off = e.width / 2 + 1.3;
            const x = ep.x + ep.dz * off * side, z = ep.z - ep.dx * off * side;
            const want = rng() < 0.1 ? BIG[Math.floor(rng() * BIG.length)] : pal[Math.floor(rng() * pal.length)];
            const f = fit(x, z, want);
            if (f) add(x, z, f[0], f[1], true);
          }
          d += gap;
        }
      }
    }
  }

  // 3. maidans, parks and sports grounds: rows round the edge, clumps inside
  {
    const perimeter = (a: Area, inset: number, spacing: number, choose: () => SpeciesId, scale: [number, number], prob = 1) => {
      const pts = a.pts, n = pts.length;
      let carry = rng() * spacing;
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (l < 0.5) continue;
        const dx = (q[0] - p[0]) / l, dz = (q[1] - p[1]) / l;
        let nx = dz, nz = -dx;
        const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
        if (!pointInPoly(mx + nx * 0.8, mz + nz * 0.8, pts)) { nx = -nx; nz = -nz; }
        let d = carry;
        for (; d < l; d += spacing * rr(rng, 0.85, 1.15)) {
          if (rng() > prob) continue;
          const x = p[0] + dx * d + nx * inset + rr(rng, -0.6, 0.6), z = p[1] + dz * d + nz * inset + rr(rng, -0.6, 0.6);
          if (!pointInPoly(x, z, pts)) continue;
          const f = fit(x, z, choose());
          if (f) add(x, z, f[0], f[1] * rr(rng, scale[0], scale[1]), city.onRoad(x, z, 7));
        }
        carry = d - l;
      }
    };
    const scatter = (a: Area, per: number, choose: () => SpeciesId, keep: (x: number, z: number) => boolean) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const p of a.pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      const n = Math.round(a.area / per);
      for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) {
        const x = rr(rng, x0, x1), z = rr(rng, z0, z1);
        if (!pointInPoly(x, z, a.pts) || !keep(x, z)) continue;
        const f = fit(x, z, choose());
        if (f && add(x, z, f[0], f[1], false, 1.15)) i++;
      }
    };
    const pickFrom = (list: SpeciesId[]) => () => list[Math.floor(rng() * list.length)];
    for (const a of city.areas) {
      if (a.kind === 'maidan') {
        perimeter(a, 4.5, 13, pickFrom(a.area > 50000 ? ['raintree', 'raintree', 'palm', 'palm', 'peepal', 'banyan'] : ['raintree', 'gulmohar', 'palm']), [0.95, 1.2]);
        if (a.area > 50000) perimeter(a, 11, 19, pickFrom(['palm', 'palm', 'raintree']), [0.95, 1.15], 0.55);
      } else if (a.kind === 'park') {
        if (a.area > 700) perimeter(a, 2.6, 10.5, pickFrom(['gulmohar', 'copperpod', 'peepal', 'palm', 'ashoka', 'raintree', 'ashoka']), [0.8, 1.05], 0.85);
        scatter(a, 150, pickFrom(['gulmohar', 'copperpod', 'peepal', 'palm', 'banyan', 'raintree', 'palm']), (x, z) => { const k = city.areaAt(x, z)?.kind; return k === 'park' || k === 'grass'; });
      } else if (a.kind === 'grass') {
        scatter(a, 230, pickFrom(['gulmohar', 'copperpod', 'palm', 'peepal']), (x, z) => { const k = city.areaAt(x, z)?.kind; return k === 'grass' || k === 'park'; });
      } else if (a.kind === 'stadium') {
        perimeter(a, 3, 14, pickFrom(['ashoka', 'palm', 'copperpod', 'raintree']), [0.85, 1.05], 0.8);
      } else if (a.kind === 'pitch' && a.sport === 'cricket' && a.area > 2500 && city.areaAt(a.c[0], a.c[1])?.id === a.id) {
        perimeter(a, 1.5, 15, pickFrom(['palm', 'ashoka', 'ashoka', 'gulmohar']), [0.85, 1.05], 0.7);
      } else if (a.kind === 'playground') {
        perimeter(a, 2, 11, pickFrom(['gulmohar', 'copperpod', 'peepal']), [0.75, 0.95], 0.8);
      }
    }
  }

  // 4. trees mapped in OpenStreetMap: old, large specimens
  for (const t of city.data.trees as Vec2[]) {
    const sp = (['banyan', 'raintree', 'peepal', 'banyan'] as SpeciesId[])[Math.floor(rng() * 4)];
    const f = fit(t[0], t[1], sp);
    if (f) add(t[0], t[1], f[0], f[1] * 1.08, city.onRoad(t[0], t[1], 7), 0.7);
  }

  // 5. palms along other sea-facing edges
  {
    for (const chain of city.data.coast) {
      let acc = 0, next = 10;
      for (let i = 1; i < chain.length; i++) {
        const a = chain[i - 1], b = chain[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1e-3) continue;
        const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
        while (acc + l >= next) {
          const t = (next - acc) / l, px = a[0] + (b[0] - a[0]) * t, pz = a[1] + (b[1] - a[1]) * t;
          next += rr(rng, 15, 30);
          let nx = dz, nz = -dx;
          if (!city.isLandExact(px + nx * 4, pz + nz * 4)) { nx = -nx; nz = -nz; }
          const off = rr(rng, 4, 9);
          const x = px + nx * off, z = pz + nz * off;
          if (!city.isLandExact(x, z) || !city.inBounds(x, z, 6)) continue;
          const zones = city.buildingsNear(x, z, 70);
          const docks = zones.length > 0 && zones.filter((bb) => bb.zone === 'docks').length > zones.length / 2;
          if (docks && rng() < 0.85) continue;
          if (clearance(x, z) === 0) continue;
          add(x, z, rng() < 0.8 ? 'palm' : 'copperpod', rr(rng, 0.8, 1.15), city.onRoad(x, z, 7));
        }
        acc += l;
      }
    }
  }

  // 6. compound and courtyard trees scattered through the blocks
  {
    const zoneP: Record<string, number> = { civic: 0.85, colaba: 0.6, cuffe: 0.65, nariman: 0.5, seafront: 0.55, fort: 0.4, bazaar: 0.22, docks: 0.14 };
    const N = 7000;
    const mix: SpeciesId[] = ['banyan', 'peepal', 'copperpod', 'gulmohar', 'palm', 'palm', 'ashoka', 'raintree', 'copperpod'];
    for (let i = 0; i < N; i++) {
      const x = rr(rng, -city.halfX + 8, city.halfX - 8), z = rr(rng, -city.halfZ + 8, city.halfZ - 8);
      if (!city.isLand(x, z) || city.buildingAt(x, z) || city.onRoad(x, z, 3.2)) continue;
      const a = city.areaAt(x, z);
      if (a && a.kind !== 'grass') continue;
      const near = city.buildingsNear(x, z, 45);
      if (!near.length) { if (rng() > 0.1) continue; }
      else { const zn = near[Math.floor(rng() * near.length)].zone; if (rng() > (zoneP[zn] ?? 0.4)) continue; }
      const f = fit(x, z, mix[Math.floor(rng() * mix.length)]);
      if (f) add(x, z, f[0], f[1], city.onRoad(x, z, 7), 1.2);
    }
  }
  return placed;
}

// ---------------------------------------------------------------------------------------------- impostors

const IMP_COLS = 8, IMP_ROWS = 4, IMP_CELL = 256;

/**
 * Renders every species (and blossom variant) from the side and from above into one atlas. What is baked is the
 * unlit leaf and bark colour (with the crown's painted-in shading), so the far billboards can be lit by the very
 * material the near trees use and come out the same colour and brightness at any hour.
 */
function bakeImpostors(ctx: GameContext, models: Record<SpeciesId, TreeModel>, material: THREE.Material, variants: { sp: SpeciesId; bloom: number }[], fill: (v: { sp: SpeciesId; bloom: number }) => THREE.Color, samples: number): THREE.Texture {
  const r = ctx.renderer;
  const cellPx = ctx.quality === 'low' ? 128 : IMP_CELL;
  const rt = new THREE.WebGLRenderTarget(IMP_COLS * cellPx, IMP_ROWS * cellPx, { samples, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  rt.texture.anisotropy = 4;
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const prevTarget = r.getRenderTarget(), prevColor = new THREE.Color(), prevAuto = r.autoClear;
  r.getClearColor(prevColor); const prevAlpha = r.getClearAlpha();
  const prevShadow = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  r.autoClear = false;
  rt.scissorTest = true;
  const meshes: THREE.InstancedMesh[] = [];
  const cellView = (col: number, row: number, clear: THREE.Color) => {
    rt.viewport.set(col * cellPx, row * cellPx, cellPx, cellPx); rt.scissor.copy(rt.viewport);
    r.setRenderTarget(rt);
    // transparent, but in the crown's own colour: texels on a leaf edge (and in the smaller mips) blend towards it
    r.setClearColor(clear, 0); r.clear();
  };
  variants.forEach((v, i) => {
    const m = models[v.sp];
    const geo = m.full.clone();
    geo.setAttribute('aExtra', new THREE.InstancedBufferAttribute(new Float32Array([v.bloom]), 1));
    const mesh = new THREE.InstancedMesh(geo, material, 1);
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.frustumCulled = false;
    meshes.push(mesh);
    scene.add(mesh);
    const E = impostorExtent(m), clear = fill(v);
    // side view
    cam.left = -E / 2; cam.right = E / 2; cam.bottom = 0; cam.top = E; cam.near = 0.1; cam.far = 200;
    cam.position.set(0, 0, 80); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.position.set(0, 0, 80); cam.rotation.set(0, 0, 0);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    const col = i % IMP_COLS, row = Math.floor(i / IMP_COLS);
    cellView(col, row, clear);
    r.render(scene, cam);
    // top view
    cam.left = -E / 2; cam.right = E / 2; cam.bottom = -E / 2; cam.top = E / 2;
    cam.position.set(0, 90, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    cellView(col, row + 2, clear);
    r.render(scene, cam);
    scene.remove(mesh);
  });
  rt.scissorTest = false;
  rt.viewport.set(0, 0, rt.width, rt.height); rt.scissor.set(0, 0, rt.width, rt.height);
  r.setRenderTarget(prevTarget);
  r.setClearColor(prevColor, prevAlpha); r.autoClear = prevAuto;
  r.shadowMap.autoUpdate = prevShadow;
  for (const m of meshes) m.geometry.dispose();
  return rt.texture;
}

const impostorExtent = (m: TreeModel) => Math.max(m.height * 1.06, m.radius * 2.25);

function billboardGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], top: number[] = [], idx: number[] = [];
  const quad = (p: number[][], n: number[][], uvs: number[][], t: number) => {
    const b = pos.length / 3;
    for (let i = 0; i < 4; i++) { pos.push(...p[i]); nor.push(...n[i]); uv.push(...uvs[i]); top.push(t); }
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };
  const uvs = [[0, 0], [1, 0], [0, 1], [1, 1]];
  const nrm = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
  quad([[-0.5, 0, 0], [0.5, 0, 0], [-0.5, 1, 0], [0.5, 1, 0]], [nrm(-1, 0.5, 0.2), nrm(1, 0.5, 0.2), nrm(-0.6, 1.4, 0.2), nrm(0.6, 1.4, 0.2)], uvs, 0);
  quad([[0, 0, 0.5], [0, 0, -0.5], [0, 1, 0.5], [0, 1, -0.5]], [nrm(0.2, 0.5, 1), nrm(0.2, 0.5, -1), nrm(0.2, 1.4, 0.6), nrm(0.2, 1.4, -0.6)], uvs, 0);
  quad([[-0.5, 0.6, 0.5], [0.5, 0.6, 0.5], [-0.5, 0.6, -0.5], [0.5, 0.6, -0.5]], [nrm(-0.3, 1, 0.3), nrm(0.3, 1, 0.3), nrm(-0.3, 1, -0.3), nrm(0.3, 1, -0.3)], uvs, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
  g.setAttribute('aWind', new THREE.Float32BufferAttribute(new Float32Array(12 * 3), 3));
  g.setAttribute('aBloom', new THREE.Float32BufferAttribute(new Float32Array(12), 1));
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------------------------------------- shadow helpers

function dappleTexture(rng: Rng): THREE.CanvasTexture {
  const S = 128;
  const [cv, g] = makeCanvas(S, S);
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 90; i++) {
    const x = rng() * S, y = 14 + rng() * (S - 14), r = rr(rng, 2.5, 8);
    for (const ox of [-S, 0, S]) { g.beginPath(); g.ellipse(x + ox, y, r * rr(rng, 0.8, 1.8), r, rng() * 3, 0, 6.283); g.fill(); }
  }
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, 10); // solid strip (v near 1) for trunks
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Invisible in the colour pass (vertices collapsed), but an ordinary shadow caster in the depth pass. */
function proxyMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, colorWrite: false, depthWrite: false });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n gl_Position = vec4(2.0, 2.0, 2.0, 1.0);'); };
  m.customProgramCacheKey = () => 'nat-proxy';
  m.fog = false;
  return m;
}

function blobTexture(): THREE.CanvasTexture {
  const S = 64;
  const [cv, g] = makeCanvas(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(cv);
}

// ---------------------------------------------------------------------------------------------- build

export function buildForest(ctx: GameContext, atlas: Atlas, shore: ShoreField, lap: (s: string) => void): Forest {
  const q = ctx.quality, low = q === 'low';
  const rng = ctx.rng('nature-trees');
  const models = buildTreeModels(ctx.rng('nature-treegen'), low);
  lap('tree models');
  const uniforms: WindUniforms = { uWind: { value: new THREE.Vector4(0.8, 0.6, 0.3, 0) }, uSunView: { value: new THREE.Vector3(0, 1, 0) }, uBack: { value: new THREE.Color(0.2, 0.2, 0.15) }, uA2C: { value: 0 } };
  const dbg = ctx.params.get('natdbg') || '';
  const a2c = !low && !dbg.includes('noa2c');

  // Near, mid and far trees share one kind of material (and one set of lighting patches), so the levels of detail
  // differ in geometry only, never in colour or brightness. It is a matt one on every tier: leaf cards carry the
  // crown's rounded normals, not their own, and a specular lobe on those is a sheet of glare over the whole crown
  // whenever the view is towards the sun (crowns went pale). Sun, sky light and shadows are the same as on a standard
  // material; only the gloss is gone, and with it a good part of the cost of all the overlapping leaf fragments.
  const lit = (params: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial(params);
    m.alphaToCoverage = a2c;
    return m;
  };
  const leaves = { map: atlas.texture, side: THREE.DoubleSide, vertexColors: true } as const;
  const matNear = patchFoliage(lit({ ...leaves, alphaTest: 0.42 }), uniforms, { extra: true, nearFade: true });
  const matMid = patchFoliage(lit({ ...leaves, alphaTest: 0.42 }), uniforms, { extra: true });

  // impostor atlas: one side view and one top view per species (and per blossom variant)
  const variants: { sp: SpeciesId; bloom: number }[] = SPECIES.map((sp) => ({ sp, bloom: 0 }));
  for (const sp of SPECIES) if (models[sp].bloom) variants.push({ sp, bloom: 1 });
  const bakeSamples = low || dbg.includes('nomsaa') ? 0 : 4;
  const bakeUniforms: WindUniforms = { ...uniforms, uWind: { value: new THREE.Vector4(0, 0, 0, 0) }, uA2C: { value: bakeSamples > 0 ? 1 : 0 } };
  const matBake = patchFoliage(new THREE.MeshBasicMaterial({ ...leaves, alphaTest: 0.42, alphaToCoverage: bakeSamples > 0 }), bakeUniforms, { extra: true, unlit: true });
  const cellOf: Record<SpeciesId, number> = { banyan: 0, peepal: 1, gulmohar: 2, raintree: 4, ashoka: 5, copperpod: 6, palm: 8 };
  const fill = (v: { sp: SpeciesId; bloom: number }) => {
    const c = atlas.means[cellOf[v.sp]];
    return new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace).multiplyScalar(0.8);
  };
  const impTex = bakeImpostors(ctx, models, matBake, variants, fill, bakeSamples);
  matBake.dispose();
  lap('impostors');
  // height (as a fraction of the billboard) at which each variant's top-view quad floats
  uniforms.uTopY = { value: Array.from({ length: 16 }, (_, i) => (variants[i] ? (models[variants[i].sp].crownY + models[variants[i].sp].crownH * 0.25) / impostorExtent(models[variants[i].sp]) : 0.6)) };
  const impSize: [number, number] = [(impTex.image as { width: number }).width, (impTex.image as { height: number }).height];
  const matFar = patchFoliage(lit({ map: impTex, alphaTest: 0.42, side: THREE.DoubleSide }), uniforms, { extra: true, billboard: true, mipBoost: 0.3, texSize: impSize });

  const D0 = q === 'high' ? 72 : q === 'medium' ? 56 : 60; // low has half the trees, but the near ones are still whole trees
  const D1 = q === 'high' ? 250 : q === 'medium' ? 200 : 150;
  const SHADOW = low ? 0 : q === 'high' ? 170 : 130;
  const cloud = new TileCloud(64);
  const gTree = {} as Record<SpeciesId, number>;
  for (const sp of SPECIES) {
    gTree[sp] = cloud.group([
      { geometry: models[sp].full, material: matNear, minDist: 0, maxDist: D0, colors: true, extra: true, receiveShadow: true },
      { geometry: models[sp].mid, material: matMid, minDist: D0, maxDist: D1, colors: true, extra: true, receiveShadow: true },
    ]);
  }
  const gFar = cloud.group([{ geometry: billboardGeometry(), material: matFar, minDist: D1, maxDist: 1e9, colors: true, extra: true, receiveShadow: false }]);

  // shadow proxies
  let gCrown = -1, gTrunk = -1, gPalm = -1;
  if (SHADOW > 0) {
    const dapple = dappleTexture(ctx.rng('nature-dapple'));
    const pm = proxyMaterial(dapple);
    const crown = new THREE.SphereGeometry(1, 9, 5);
    { const uv = crown.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, 0.1 + uv.getY(i) * 0.85); }
    const trunk = new THREE.CylinderGeometry(1, 1.25, 1, 5, 1, true).translate(0, 0.5, 0);
    { const uv = trunk.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.98); }
    // palm crown: a star of drooping blades
    const pp: number[] = [], pu: number[] = [], pi: number[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.283, w = 0.17;
      const c = Math.cos(a), s = Math.sin(a), b = pp.length / 3;
      pp.push(-s * w * 0.4, 0.15, c * w * 0.4, s * w * 0.4, 0.15, -c * w * 0.4, c * 0.6 - s * w, 0.3, s * 0.6 + c * w, c * 0.6 + s * w, 0.3, s * 0.6 - c * w, c, -0.5 + (i % 3) * 0.25, s);
      for (let k = 0; k < 5; k++) pu.push(0.5, 0.98);
      pi.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4);
    }
    const palmG = new THREE.BufferGeometry();
    palmG.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
    palmG.setAttribute('uv', new THREE.Float32BufferAttribute(pu, 2));
    palmG.setIndex(pi);
    gCrown = cloud.group([{ geometry: crown, material: pm, minDist: 0, maxDist: SHADOW, margin: 45, castShadow: true }]);
    gTrunk = cloud.group([{ geometry: trunk, material: pm, minDist: 0, maxDist: SHADOW, margin: 45, castShadow: true }]);
    gPalm = cloud.group([{ geometry: palmG, material: pm, minDist: 0, maxDist: SHADOW, margin: 45, castShadow: true }]);
  }
  // soft blob shadows where real shadows do not reach
  const blobMaterial = new THREE.MeshBasicMaterial({ map: blobTexture(), color: 0x05070a, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const gBlob = cloud.group([{ geometry: blobGeo, material: blobMaterial, minDist: SHADOW > 0 ? SHADOW - 25 : 0, maxDist: 1400, renderOrder: 2 }]);

  const placed = placeTrees(ctx, models, shore, rng);
  if (ctx.params.get('natdbg')?.includes('lineup')) {
    // specimen row on the Oval Maidan for judging the models: ?natdbg=lineup&look=115,113,60,7,180,7
    placed.length = 0;
    SPECIES.forEach((sp, i) => {
      placed.push({ x: 115 + (i - 3) * 19, z: 113, sp, s: 1, vy: 1, rot: 0.5, bloom: 0, tint: 0.5, street: false, paint: i % 2 === 0 });
      if (models[sp].bloom) placed.push({ x: 115 + (i - 3) * 19, z: 113 - 22, sp, s: 1, vy: 1, rot: 2.5, bloom: 1, tint: 0.5, street: false });
      placed.push({ x: 115 + (i - 3) * 19, z: 113 - 110, sp, s: 1, vy: 1, rot: 0.5, bloom: 0, tint: 0.5, street: false });
      placed.push({ x: 115 + (i - 3) * 19, z: 113 - 330, sp, s: 1, vy: 1, rot: 0.5, bloom: models[sp].bloom ? 1 : 0, tint: 0.5, street: false });
    });
  }
  lap(`placed ${placed.length} trees`);

  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const trees: { x: number; z: number; r: number }[] = [];
  const variantIndex = (sp: SpeciesId, bloom: number) => variants.findIndex((v) => v.sp === sp && v.bloom === bloom);
  for (const p of placed) {
    const m = models[p.sp];
    const y = p.street ? 0.12 : 0.02;
    quat.setFromAxisAngle(yAxis, p.rot);
    const sy = p.s * p.vy * (0.94 + p.tint * 0.14);
    m4.compose(pos.set(p.x, y, p.z), quat, scl.set(p.s, sy, p.s));
    // dusty, slightly varied greens
    const b = 0.8 + p.tint * 0.3, hue = (((p.tint * 7.13) % 1) - 0.5) * 0.14;
    col.setRGB(m.tint[0] * b * (1 + hue), m.tint[1] * b, m.tint[2] * b * (1 - hue * 0.8));
    cloud.add(gTree[p.sp], m4, col, p.bloom + (p.paint ? 2 : 0));
    const E = impostorExtent(m);
    m4.compose(pos.set(p.x, y, p.z), quat, scl.set(E * p.s, E * sy, E * p.s));
    cloud.add(gFar, m4, col, variantIndex(p.sp, p.bloom));
    // crown centre in the world (models lean a little)
    const cs = Math.cos(p.rot), sn = Math.sin(p.rot);
    const cx = p.x + (m.crownX * cs + m.crownZ * sn) * p.s, cz = p.z + (-m.crownX * sn + m.crownZ * cs) * p.s;
    if (SHADOW > 0) {
      const ch = m.crownY * sy, tr = m.trunkR * p.s;
      if (p.sp === 'palm') {
        m4.compose(pos.set(cx, y + ch, cz), quat, scl.set(m.crownR * p.s * 1.1, m.crownR * p.s, m.crownR * p.s * 1.1));
        cloud.add(gPalm, m4);
      } else {
        m4.compose(pos.set(cx, y + ch, cz), quat, scl.set(m.crownR * p.s, m.crownH * sy, m.crownR * p.s));
        cloud.add(gCrown, m4);
      }
      // unit cylinder sheared so the trunk leans from the base to the crown centre
      m4.set(tr, cx - p.x, 0, p.x, 0, ch, 0, y, 0, cz - p.z, tr, p.z, 0, 0, 0, 1);
      cloud.add(gTrunk, m4);
    }
    const br = m.crownR * p.s * (p.sp === 'palm' ? 1.5 : 2.5);
    m4.compose(pos.set(cx, 0.23, cz), quat, scl.set(br, 1, br));
    cloud.add(gBlob, m4);
    if (p.street || ctx.city.onRoad(p.x, p.z, 5)) {
      const r = Math.min(0.55, Math.max(0.25, m.trunkR * p.s * 0.85));
      ctx.collision.addCircle(p.x, p.z, r);
      trees.push({ x: p.x, z: p.z, r });
    }
  }
  // the cut-out edges go through alpha-to-coverage only in passes that are multisampled (the post-processing target
  // may or may not be); the test is repeated for every pass the trees are drawn in
  const foliage: THREE.Material[] = [matNear, matMid, matFar];
  const setA2C = (renderer: THREE.WebGLRenderer) => { uniforms.uA2C.value = a2c && multisampled(renderer) ? 1 : 0; };
  for (const mesh of cloud.build()) {
    mesh.name = 'nature-trees';
    if (a2c && foliage.includes(mesh.material as THREE.Material)) mesh.onBeforeRender = setA2C;
    ctx.scene.add(mesh);
  }
  lap('forest built');
  const far = cloud.sinks.find((k) => k.mesh.material === matFar)!.mesh;
  return { cloud, trees, uniforms, count: placed.length, blobMaterial, far, foliage, atlasMaterial: matNear };
}
