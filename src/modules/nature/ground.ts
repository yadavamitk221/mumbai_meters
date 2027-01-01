// Green and open ground: parks, maidans, cricket grounds, courts and playgrounds, drawn as one merged mesh with a
// procedural shader (no textures to download), plus the iron railings and hedges that fence them.
import * as THREE from 'three';
import type { Area, GameContext, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { flatGeometry } from '../../core/geom3';
import { pointInPoly } from '../../core/geom';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELLS, type Atlas } from './atlas';
import type { Rng } from './common';

const KIND = { park: 0, maidan: 1, cricket: 2, stadium: 3, earth: 4, sand: 5, court: 6, field: 7, paved: 8 } as const;

function kindOf(a: Area, inStadium: boolean): number {
  switch (a.kind) {
    case 'park': case 'grass': case 'wood': return KIND.park;
    case 'maidan': return KIND.maidan;
    case 'playground': return KIND.earth;
    case 'beach': return KIND.sand;
    case 'stadium': return KIND.paved;
    case 'pitch':
      if (a.sport === 'cricket') return inStadium && a.area > 12000 ? KIND.stadium : KIND.cricket;
      if (a.sport === 'tennis' || a.sport === 'basketball' || a.sport === 'badminton' || a.sport === 'volleyball') return KIND.court;
      if (a.sport === 'soccer' || a.sport === 'field_hockey' || a.sport === 'futsal') return KIND.field;
      return a.area > 2500 ? KIND.cricket : KIND.earth;
    default: return -1;
  }
}

/** Long axis of a polygon (PCA of its vertices): returns unit axis and half extents along / across it. */
function frame(a: Area): { ux: number; uz: number; hu: number; hv: number; cx: number; cz: number } {
  let cx = 0, cz = 0;
  for (const p of a.pts) { cx += p[0]; cz += p[1]; }
  cx /= a.pts.length; cz /= a.pts.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of a.pts) { const x = p[0] - cx, z = p[1] - cz; sxx += x * x; szz += z * z; sxz += x * z; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(th), uz = Math.sin(th);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of a.pts) {
    const x = p[0] - cx, z = p[1] - cz, u = x * ux + z * uz, v = -x * uz + z * ux;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  // re-centre on the bounding box in the rotated frame
  const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
  return { ux, uz, hu: (u1 - u0) / 2, hv: (v1 - v0) / 2, cx: cx + mu * ux - mv * uz, cz: cz + mu * uz + mv * ux };
}

/**
 * Cuts a ring off at the edge of the playable box. A few mapped grounds run on past it, and out there the land belongs
 * to the backdrop's filler blocks and continued roads: turf must not carry on underneath them.
 */
function clipToBox(pts: Vec2[], hx: number, hz: number): Vec2[] {
  let ring = pts;
  // one half-plane at a time: axis 0 = x, 1 = z; keep the side where sign * coordinate <= limit
  for (const [axis, sign, lim] of [[0, 1, hx], [0, -1, hx], [1, 1, hz], [1, -1, hz]] as const) {
    if (ring.every((p) => sign * p[axis] <= lim)) continue;
    const out: Vec2[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const da = sign * a[axis] - lim, db = sign * b[axis] - lim;
      if (da <= 0) out.push(a);
      if (da <= 0 !== db <= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    ring = out;
    if (ring.length < 3) return [];
  }
  return ring;
}

const GROUND_FRAG = /* glsl */`
  {
    vec2 p = vGXZ;
    float k = floor(vGKind + 0.5);
    float n1 = texture2D(uGNoise, p / 61.0).r;
    float n2 = texture2D(uGNoise, p / 13.7 + 0.31).g;
    float n3 = texture2D(uGNoise, p / 2.3).b;
    float n4 = texture2D(uGNoise, p / 0.47 + 0.5).b;
    float ridge = texture2D(uGNoise, p / 83.0 + 0.17).a;
    float ridge2 = texture2D(uGNoise, p.yx / 47.0).a;
    vec3 lush = vec3(0.100, 0.185, 0.045);
    vec3 pale = vec3(0.190, 0.225, 0.070);
    vec3 dry = vec3(0.300, 0.265, 0.120);
    vec3 earth = vec3(0.300, 0.175, 0.100);
    vec3 dust = vec3(0.400, 0.310, 0.200);
    vec3 straw = vec3(0.520, 0.450, 0.290);
    vec3 white = vec3(0.780);
    float grain = 0.78 + 0.30 * n3 + 0.16 * (n4 - 0.5);
    vec3 col;
    vec2 L = vGLocal, S = vGSize;
    if (k < 0.5) {
      // park / lawn: uneven grass, bare patches under trees, worn desire lines
      col = mix(lush, pale, n1 * 0.8 + n2 * 0.3) * grain;
      float bare = smoothstep(0.66, 0.86, n2 * 0.62 + n1 * 0.45 + n3 * 0.12);
      col = mix(col, earth * (0.8 + 0.4 * n3), bare * 0.75);
      float path = (1.0 - smoothstep(0.02, 0.11, ridge)) * smoothstep(0.25, 0.5, n1 + n2 * 0.3);
      col = mix(col, dust * (0.8 + 0.3 * n3), path * 0.8);
    } else if (k < 1.5) {
      // maidan: dry patchy grass and red earth, dotted with practice pitches
      float d = smoothstep(0.28, 0.72, n1 * 0.75 + n2 * 0.45);
      col = mix(pale * 0.92, dry, d) * grain;
      float ep = smoothstep(0.58, 0.8, n2 * 0.55 + n1 * 0.4 + n3 * 0.22);
      col = mix(col, earth * (0.75 + 0.5 * n3), ep * 0.85);
      float path = max(1.0 - smoothstep(0.015, 0.09, ridge), (1.0 - smoothstep(0.01, 0.06, ridge2)) * 0.8);
      col = mix(col, dust * (0.82 + 0.3 * n3), path * 0.85);
      // pitches on a loose grid in the maidan's own frame
      vec2 cell = vec2(66.0, 58.0);
      vec2 ci = floor(L / cell);
      float h = fract(sin(dot(ci, vec2(12.9898, 78.233))) * 43758.5453);
      float h2 = fract(h * 91.7);
      vec2 cc = (ci + 0.5 + (vec2(h, h2) - 0.5) * 0.34) * cell;
      float inside = step(abs(cc.x), S.x - 22.0) * step(abs(cc.y), S.y - 13.0) * step(0.12, h);
      vec2 q = L - cc;
      float worn = (1.0 - smoothstep(0.55, 1.15, length(q / vec2(17.0, 6.5)) + (n2 - 0.5) * 0.5)) * inside;
      col = mix(col, earth * (0.85 + 0.4 * n3) * 1.12, worn * 0.8);
      float strip = step(abs(q.x), 10.06) * step(abs(q.y), 1.52) * inside;
      vec3 sc = straw * (0.86 + 0.24 * n3);
      sc = mix(sc, earth * 1.25, smoothstep(6.8, 9.6, abs(q.x)) * 0.7 * (0.5 + n2));   // scuffed ends
      float crease = (1.0 - smoothstep(0.03, 0.09, abs(abs(q.x) - 8.84))) * step(abs(q.y), 1.32);
      sc = mix(sc, white, crease * 0.75);
      col = mix(col, sc, strip);
    } else if (k < 3.5) {
      // cricket ground: mown outfield, the square, boundary rope
      float st = k > 2.5 ? 1.0 : 0.0;
      vec2 e = L / S;
      float r = length(e);
      float band = step(0.5, fract(L.y / 11.0));
      float band2 = step(0.5, fract(L.x / 11.0));
      float mow = mix(band, abs(band - band2), st);
      vec3 turf = mix(vec3(0.085, 0.200, 0.045), vec3(0.150, 0.225, 0.060), n1 * (0.9 - 0.5 * st) + n2 * 0.2);
      col = turf * (0.9 + 0.16 * mow * (0.6 + 0.4 * st)) * (0.86 + 0.2 * n3);
      float wear = smoothstep(0.7, 0.9, n2 * 0.6 + n1 * 0.5) * (1.0 - st) * 0.5;
      col = mix(col, dry * grain, wear);
      float rm = min(S.x, S.y);
      float rope = 1.0 - smoothstep(0.1, 0.3, abs(r - 0.9) * rm);
      float outside = smoothstep(0.9, 0.93, r);
      col = mix(col, mix(dry, earth, 0.4) * grain, outside * (0.55 - 0.3 * st));
      col = mix(col, white, rope * 0.8);
      float sq = step(abs(L.x), 12.5) * step(abs(L.y), 9.0 + 4.0 * st);
      col = mix(col, mix(turf * 1.25, straw, 0.35) * (0.9 + 0.2 * n3), sq * 0.8);
      float strip = step(abs(L.x), 10.06) * step(abs(L.y), 1.52);
      vec3 sc = straw * (0.9 + 0.2 * n3);
      float crease = (1.0 - smoothstep(0.03, 0.09, abs(abs(L.x) - 8.84))) * step(abs(L.y), 1.32);
      sc = mix(sc, white, crease * 0.8);
      col = mix(col, sc, strip);
    } else if (k < 4.5) {
      col = mix(earth, dust, n1 * 0.6 + n2 * 0.4) * (0.8 + 0.35 * n3);
      col = mix(col, pale * grain, smoothstep(0.7, 0.85, n2 * 0.7 + n1 * 0.4) * 0.5);
    } else if (k < 5.5) {
      col = vec3(0.60, 0.52, 0.36) * (0.85 + 0.25 * n3) * (0.92 + 0.16 * n1);
    } else if (k < 6.5) {
      // hard court: acrylic playing area, darker surround, painted lines
      vec2 e = abs(L) / S;
      float play = step(e.x, 0.80) * step(e.y, 0.74);
      vec3 sur = mix(vec3(0.27, 0.105, 0.075), vec3(0.055, 0.165, 0.11), step(0.5, fract(vGSeed * 7.3)));
      vec3 inn = mix(vec3(0.065, 0.19, 0.12), vec3(0.06, 0.13, 0.24), step(0.6, fract(vGSeed * 3.1)));
      col = mix(sur, inn, play) * (0.9 + 0.14 * n3) * (0.92 + 0.12 * n1);
      float lw = 0.07;
      float lx = abs(L.x), ly = abs(L.y);
      float line = (1.0 - smoothstep(lw, lw + 0.05, abs(lx - S.x * 0.80))) * step(ly, S.y * 0.74 + lw);
      line = max(line, (1.0 - smoothstep(lw, lw + 0.05, abs(ly - S.y * 0.74))) * step(lx, S.x * 0.80 + lw));
      line = max(line, (1.0 - smoothstep(lw, lw + 0.05, abs(ly - S.y * 0.56))) * step(lx, S.x * 0.80));
      line = max(line, (1.0 - smoothstep(lw, lw + 0.05, abs(lx - S.x * 0.43))) * step(ly, S.y * 0.56));
      line = max(line, (1.0 - smoothstep(lw, lw + 0.05, ly)) * step(lx, S.x * 0.43));
      line = max(line, (1.0 - smoothstep(lw * 0.6, lw * 0.6 + 0.05, lx)) * step(ly, S.y * 0.78));
      col = mix(col, white * 0.95, line * 0.85);
    } else if (k < 7.5) {
      // football / hockey turf with touch lines, halfway line and centre circle
      float band = step(0.5, fract(L.x / 12.0));
      col = mix(vec3(0.075, 0.185, 0.05), vec3(0.13, 0.21, 0.06), n1) * (0.92 + 0.12 * band) * (0.86 + 0.2 * n3);
      col = mix(col, dry * grain, smoothstep(0.72, 0.9, n2 * 0.6 + n1 * 0.5) * 0.45);
      float lw = 0.09;
      float lx = abs(L.x), ly = abs(L.y);
      vec2 f = S * vec2(0.93, 0.90);
      float line = (1.0 - smoothstep(lw, lw + 0.06, abs(lx - f.x))) * step(ly, f.y + lw);
      line = max(line, (1.0 - smoothstep(lw, lw + 0.06, abs(ly - f.y))) * step(lx, f.x + lw));
      line = max(line, (1.0 - smoothstep(lw, lw + 0.06, lx)) * step(ly, f.y));
      line = max(line, 1.0 - smoothstep(lw, lw + 0.06, abs(length(L) - min(9.15, f.y * 0.4))));
      col = mix(col, white, line * 0.75);
    } else {
      // stadium surrounds: worn paving
      col = vec3(0.36, 0.345, 0.32) * (0.84 + 0.22 * n3) * (0.9 + 0.2 * n1);
      vec2 g = abs(fract(p / 2.4) - 0.5);
      col *= 1.0 - 0.12 * (1.0 - smoothstep(0.47, 0.495, max(g.x, g.y)));
    }
    col *= 1.0 - uGWet * 0.28;
    diffuseColor.rgb *= col;
  }
`;

export interface Ground { mesh: THREE.Mesh; wet: { value: number }; fences: THREE.Mesh | null }

export function buildGround(ctx: GameContext, noise: THREE.Texture, atlas: Atlas, rng: Rng): Ground {
  const city = ctx.city;
  const areas = city.areas.filter((a) => a.kind !== 'railway' && a.kind !== 'water' && a.pts.length >= 3).slice().sort((a, b) => b.area - a.area);
  const stadiums = areas.filter((a) => a.kind === 'stadium');
  const geos: THREE.BufferGeometry[] = [];
  for (const a of areas) {
    const inStadium = a.kind === 'pitch' && stadiums.some((s) => pointInPoly(a.c[0], a.c[1], s.pts));
    const k = kindOf(a, inStadium);
    if (k < 0) continue;
    let g: THREE.BufferGeometry;
    const ring = clipToBox(a.pts, city.halfX, city.halfZ);
    if (ring.length < 3) continue;
    try { g = flatGeometry(ring, LAYERS.park); } catch { continue; }
    if (!g.index || !g.attributes.position.count) continue;
    const f = frame(a);
    const n = g.attributes.position.count;
    const kind = new Float32Array(n * 2), local = new Float32Array(n * 4);
    const pos = g.attributes.position;
    const seed = (a.id * 0.6180339) % 1;
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i) - f.cx, z = pos.getZ(i) - f.cz;
      kind[i * 2] = k; kind[i * 2 + 1] = seed;
      local[i * 4] = x * f.ux + z * f.uz; local[i * 4 + 1] = -x * f.uz + z * f.ux;
      local[i * 4 + 2] = f.hu; local[i * 4 + 3] = f.hv;
    }
    g.setAttribute('aGKind', new THREE.BufferAttribute(kind, 2));
    g.setAttribute('aGLocal', new THREE.BufferAttribute(local, 4));
    geos.push(g);
  }
  const geo = mergeGeometries(geos, false)!;
  for (const g of geos) g.dispose();
  const wet = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uGNoise = { value: noise }; s.uniforms.uGWet = wet;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aGKind; attribute vec4 aGLocal; varying vec2 vGXZ; varying float vGKind; varying float vGSeed; varying vec2 vGLocal; varying vec2 vGSize;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGXZ = position.xz; vGKind = aGKind.x; vGSeed = aGKind.y; vGLocal = aGLocal.xy; vGSize = aGLocal.zw;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGNoise; uniform float uGWet; varying vec2 vGXZ; varying float vGKind; varying float vGSeed; varying vec2 vGLocal; varying vec2 vGSize;')
      .replace('#include <map_fragment>', GROUND_FRAG)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.5, uGWet * 0.7);');
  };
  mat.customProgramCacheKey = () => 'nat-ground';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1; // after the other opaque ground: it does not write depth, its triangles are ordered big to small
  mesh.name = 'nature-ground';
  ctx.scene.add(mesh);

  const fences = buildFences(ctx, areas, atlas, rng);
  return { mesh, wet, fences };
}

// ---------------------------------------------------------------------------------------------- railings and hedges

function buildFences(ctx: GameContext, areas: Area[], atlas: Atlas, rng: Rng): THREE.Mesh | null {
  const city = ctx.city;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], cell: number[], u0: number, u1: number) => {
    // a,b bottom (left,right); c,d top
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) nor.push(n[0], n[1], n[2]);
    const cu0 = cell[0] + (cell[2] - cell[0]) * u0, cu1 = cell[0] + (cell[2] - cell[0]) * u1;
    uv.push(cu0, cell[1], cu1, cell[1], cu0, cell[3], cu1, cell[3]);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  const RAIL_H = 1.45, PANEL = 3.2, Y = 0.02;
  const free = (x: number, z: number) => city.inBounds(x, z, 0.5) && city.isLand(x, z) && !city.buildingAt(x, z) && !city.onRoad(x, z, 0.3);
  for (const a of areas) {
    const rail = (a.kind === 'maidan' && a.area > 2000) || (a.kind === 'park' && a.area > 1200) || (a.kind === 'pitch' && a.sport === 'cricket' && a.area > 6000 && city.areaAt(a.c[0], a.c[1])?.id === a.id) || (a.kind === 'playground' && a.area > 900);
    if (!rail) continue;
    const hedge = a.kind === 'park' && ctx.quality !== 'low';
    const pts = a.pts, n = pts.length;
    let sinceGate = rng() * 40;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 1) continue;
      const dx = (q[0] - p[0]) / l, dz = (q[1] - p[1]) / l;
      let nx = dz, nz = -dx; // make it point inwards
      if (!pointInPoly((p[0] + q[0]) / 2 + nx * 0.6, (p[1] + q[1]) / 2 + nz * 0.6, pts)) { nx = -nx; nz = -nz; }
      const panels = Math.max(1, Math.round(l / PANEL)), pl = l / panels;
      for (let k = 0; k < panels; k++) {
        sinceGate += pl;
        if (sinceGate > 70) { sinceGate = -pl * 1.2; continue; }  // a gap for a gate
        if (sinceGate < 0) continue;
        const d0 = k * pl, d1 = d0 + pl;
        // inset a little so the railing stands on the area, not on the kerb
        const ax = p[0] + dx * d0 + nx * 0.35, az = p[1] + dz * d0 + nz * 0.35, bx = p[0] + dx * d1 + nx * 0.35, bz = p[1] + dz * d1 + nz * 0.35;
        if (!free((ax + bx) / 2, (az + bz) / 2) || !free(ax, az)) continue;
        quad([ax, Y, az], [bx, Y, bz], [ax, Y + RAIL_H, az], [bx, Y + RAIL_H, bz], [-nx * 0.5, 0.86, -nz * 0.5], CELLS.railing, 0, Math.min(1, pl / PANEL));
        if (hedge && k % 2 === 0) {
          // one hedge piece spans two railing panels
          const ex = Math.min(2, panels - k), bx = p[0] + dx * (d0 + pl * ex) + nx * 0.35, bz = p[1] + dz * (d0 + pl * ex) + nz * 0.35;
          const h = 1.0 + ((i * 7 + k) % 3) * 0.06, w0 = 0.75, w1 = 1.55;
          const o0x = nx * w0, o0z = nz * w0, o1x = nx * w1, o1z = nz * w1;
          const u0 = (d0 / 3.6) % 1, u1 = u0 + pl / 3.6;
          const c = CELLS.hedge;
          const us = Math.min(1, u0), ue = Math.min(1, u1);
          quad([ax + o0x, Y, az + o0z], [bx + o0x, Y, bz + o0z], [ax + o0x, Y + h, az + o0z], [bx + o0x, Y + h, bz + o0z], [-nx * 0.8, 0.6, -nz * 0.8], c, us, ue);
          quad([bx + o1x, Y, bz + o1z], [ax + o1x, Y, az + o1z], [bx + o1x, Y + h, bz + o1z], [ax + o1x, Y + h, az + o1z], [nx * 0.8, 0.6, nz * 0.8], c, us, ue);
          quad([ax + o0x, Y + h, az + o0z], [bx + o0x, Y + h, bz + o0z], [ax + o1x, Y + h, az + o1z], [bx + o1x, Y + h, bz + o1z], [0, 1, 0], c, us, ue);
        }
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({ map: atlas.texture, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  // normals are authored (no flipping for back faces) so both sides of a railing take the same light
  mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')); };
  mat.customProgramCacheKey = () => 'nat-fence';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'nature-fences';
  ctx.scene.add(mesh);
  return mesh;
}

export type { Vec2 };
