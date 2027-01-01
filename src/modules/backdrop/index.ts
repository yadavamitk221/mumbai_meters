// Low-detail filler city on the land just outside the playable box, so the map edge reads as "the city carries on"
// instead of bare ground. One merged mesh, one material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext, GameModule, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { ribbonGeometry } from '../../core/geom3';
import { closestOnSegment } from '../../core/geom';

const FLOOR = 3.3, BAY = 3.6, CELLS = 8;

function facadeTextures(rng: () => number) {
  const size = 256, cell = size / CELLS;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const col = mk(), emi = mk();
  const a = col.getContext('2d')!, e = emi.getContext('2d')!;
  a.fillStyle = '#ece7dc'; a.fillRect(0, 0, size, size);
  e.fillStyle = '#000'; e.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) { a.fillStyle = `rgba(60,55,48,${0.03 + rng() * 0.05})`; a.fillRect(rng() * size, rng() * size, 2 + rng() * 6, 6 + rng() * 40); }
  for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) {
    const wx = x * cell + cell * 0.3, wy = y * cell + cell * 0.26, ww = cell * 0.4, wh = cell * 0.44;
    a.fillStyle = rng() < 0.5 ? '#55636b' : '#66737a'; a.fillRect(wx, wy, ww, wh);
    a.fillStyle = 'rgba(40,36,30,0.35)'; a.fillRect(wx - 1, wy + wh, ww + 2, 3);
    if (rng() < 0.4) { e.fillStyle = rng() < 0.7 ? '#ffd9a0' : '#dfeaff'; e.fillRect(wx, wy, ww, wh); }
  }
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: tex(col, true), emissiveMap: tex(emi, true) };
}

export default function create(): GameModule {
  let mat: THREE.MeshStandardMaterial | null = null;
  return {
    name: 'backdrop',
    init(ctx: GameContext) {
      const { city } = ctx;
      const rng = ctx.rng('backdrop');
      const hx = city.halfX, hz = city.halfZ, reach = 520, reachNorth = 1500, step = 46;

      // Roads cut off by the edge of the map carry on into the backdrop as plain asphalt behind a police barricade.
      const stubs: { x: number; z: number; dx: number; dz: number; w: number }[] = [];
      for (const n of city.nodes) {
        if (n.edges.length !== 1 || city.inBounds(n.x, n.z, 70)) continue;
        const e = city.edges[n.edges[0]];
        const atA = e.a === n.id;
        const p = atA ? e.pts[0] : e.pts[e.pts.length - 1], q = atA ? e.pts[1] : e.pts[e.pts.length - 2];
        let dx = p[0] - q[0], dz = p[1] - q[1];
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        // only stubs that actually head out of the box
        const ox = Math.abs(n.x) > hx - 70 ? Math.sign(n.x) : 0, oz = Math.abs(n.z) > hz - 70 ? Math.sign(n.z) : 0;
        if (dx * ox + dz * oz < 0.3) continue;
        stubs.push({ x: n.x, z: n.z, dx, dz, w: e.width });
      }
      const STUB_LEN = 420;
      const tmp = { t: 0, x: 0, z: 0, d2: 0 };
      const nearStub = (x: number, z: number, pad: number) => stubs.some((s) => closestOnSegment(x, z, s.x, s.z, s.x + s.dx * STUB_LEN, s.z + s.dz * STUB_LEN, tmp).d2 < (s.w / 2 + pad) * (s.w / 2 + pad));
      if (stubs.length) {
        const road = stubs.map((s) => ribbonGeometry([[s.x - s.dx * 2, s.z - s.dz * 2], [s.x + s.dx * STUB_LEN, s.z + s.dz * STUB_LEN]] as Vec2[], s.w, LAYERS.road - 0.01));
        const roadMesh = new THREE.Mesh(mergeGeometries(road)!, new THREE.MeshStandardMaterial({ color: 0x35363a, roughness: 0.93, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
        roadMesh.receiveShadow = true; roadMesh.matrixAutoUpdate = false; roadMesh.name = 'backdrop-roads';
        ctx.scene.add(roadMesh);
        // barricades: yellow boards with black chevrons on two legs, set across the road at the map edge
        const c = document.createElement('canvas'); c.width = 128; c.height = 32;
        const g2 = c.getContext('2d')!;
        g2.fillStyle = '#e8b818'; g2.fillRect(0, 0, 128, 32);
        g2.fillStyle = '#1a1a1a';
        for (let i = -1; i < 9; i++) { g2.beginPath(); g2.moveTo(i * 16, 32); g2.lineTo(i * 16 + 8, 32); g2.lineTo(i * 16 + 24, 0); g2.lineTo(i * 16 + 16, 0); g2.closePath(); g2.fill(); }
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
        const boards: THREE.BufferGeometry[] = [];
        for (const s of stubs) {
          const n = Math.max(1, Math.round(s.w / 2.6));
          for (let k = 0; k < n; k++) {
            const off = ((k + 0.5) / n - 0.5) * s.w;
            const bx = s.x + s.dx * 1.5 + s.dz * off, bz = s.z + s.dz * 1.5 - s.dx * off;
            const board = new THREE.BoxGeometry(2.2, 0.45, 0.06).translate(0, 0.95, 0);
            const legs = [-0.95, 0.95].map((lx) => { const gl = new THREE.BoxGeometry(0.06, 1.15, 0.5).translate(lx, 0.575, 0); const uv = gl.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02, 0.5); return gl; });
            const one = mergeGeometries([board, ...legs])!;
            one.rotateY(Math.atan2(s.dx, s.dz));
            one.translate(bx, LAYERS.road, bz);
            boards.push(one);
          }
        }
        const bm = new THREE.Mesh(mergeGeometries(boards)!, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
        bm.castShadow = true; bm.matrixAutoUpdate = false; bm.name = 'backdrop-barricades';
        ctx.scene.add(bm);
      }

      const geos: THREE.BufferGeometry[] = [];
      const color = new THREE.Color();
      const tints = [0xd8cdb8, 0xc9c0ae, 0xbdb6aa, 0xd6c6a4, 0xb9b0a0, 0xcbb7a0, 0xa9b0b4, 0xd9d2c6];
      for (let x = -hx - reach; x <= hx + reach; x += step)
        for (let z = -hz - reachNorth; z <= hz + reach; z += step) {
          const outX = Math.abs(x) - hx, outZ = Math.abs(z) - hz;
          const out = Math.max(outX, outZ);
          if (out < 14) continue; // inside (or hugging) the playable box
          const px = x + (rng() - 0.5) * 16, pz = z + (rng() - 0.5) * 16;
          const r = rng(), r2 = rng(), r3 = rng(), r4 = rng();
          if (r4 < 0.14 || !city.isLandExact(px, pz) || nearStub(px, pz, 26)) continue;
          const w = 18 + r * 20, d = 16 + r2 * 22;
          // keep every corner on land so nothing hangs over the water
          if (!city.isLandExact(px + w * 0.6, pz + d * 0.6) || !city.isLandExact(px - w * 0.6, pz - d * 0.6) || !city.isLandExact(px + w * 0.6, pz - d * 0.6) || !city.isLandExact(px - w * 0.6, pz + d * 0.6)) continue;
          const east = x > hx && outX > outZ, south = z > hz && outZ >= outX;
          let floors = east ? 1 + Math.floor(r3 * 4) : south ? 4 + Math.floor(r3 * r3 * 16) : 4 + Math.floor(r3 * 6);
          if (!east && rng() < 0.05) floors += 10 + Math.floor(rng() * 12);
          const h = floors * FLOOR + 1.2;
          const g = new THREE.BoxGeometry(w, h, d);
          const uv = g.attributes.uv as THREE.BufferAttribute;
          const uo = Math.floor(rng() * CELLS) / CELLS, vo = Math.floor(rng() * CELLS) / CELLS;
          for (let f = 0; f < 6; f++) {
            const side = f === 0 || f === 1 ? d : w;
            for (let k = 0; k < 4; k++) {
              const i = f * 4 + k;
              if (f === 2 || f === 3) uv.setXY(i, 0.002, 0.002); // roof and underside: plain plaster texel
              else uv.setXY(i, uo + (uv.getX(i) * Math.max(1, Math.round(side / BAY))) / CELLS, vo + (uv.getY(i) * floors) / CELLS);
            }
          }
          g.rotateY((rng() - 0.5) * 0.5);
          g.translate(px, h / 2, pz);
          color.setHex(tints[Math.floor(rng() * tints.length)]).multiplyScalar(0.9 + rng() * 0.2);
          const c = new Float32Array(24 * 3);
          for (let i = 0; i < 24; i++) { const roof = i >= 8 && i < 12 ? 0.55 : 1; c[i * 3] = color.r * roof; c[i * 3 + 1] = color.g * roof; c[i * 3 + 2] = color.b * roof; }
          g.setAttribute('color', new THREE.BufferAttribute(c, 3));
          geos.push(g);
        }
      if (!geos.length) return;
      const tex = facadeTextures(rng);
      mat = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 0.9, metalness: 0 });
      const mesh = new THREE.Mesh(mergeGeometries(geos)!, mat);
      mesh.name = 'backdrop-city';
      mesh.castShadow = false; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      ctx.scene.add(mesh);
      for (const g of geos) g.dispose();
    },
    update(_dt, ctx) {
      if (mat) mat.emissiveIntensity = Math.max(0, ctx.env.night - 0.25) * 1.5;
    },
  };
}
