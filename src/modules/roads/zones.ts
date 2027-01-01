// What the open ground is made of. Everything that is not a carriageway, footpath, park or building is drawn by the
// land mesh; zonecalc.ts rasterises the city at 2 m per texel and works out, for every texel of free ground, how far
// it is from the nearest wall / kerb and what kind of place it is. The ground shader turns that into paving aprons,
// kerbed lawn panels, planted traffic islands, worn dockyard concrete and the stone square at the Gateway of India.
//
// Texture channels: R = lawn field (metres inside the lawn edge, (v * 255 - 128) / 8), G = formal stone plaza,
// B = worn / industrial ground, A = openness (distance to the nearest obstacle / 20 m).
//
// The raster has two million texels, so it is computed in a worker while the rest of the module builds its geometry
// (and on the main thread when there are no workers).
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import type { Net } from './net';
import { computeZones } from './zonecalc';
import type { ZoneInput, ZoneOutput } from './zonecalc';

export interface ZoneMap {
  texture: THREE.DataTexture;
  /** x0, z0, 1 / width in metres, 1 / height in metres */
  rect: THREE.Vector4;
  /** the Gateway of India square: centre of the monument and the direction its paving runs in */
  plaza: { found: boolean; x: number; z: number; cos: number; sin: number };
  /** direction of the slab joints of ordinary paving */
  grid: { cos: number; sin: number };
  /** distance in metres from (x, z) to the nearest road, footpath, building, park or shore (0 = not open ground; capped at 20) */
  open(x: number, z: number): number;
  /** true on the Gateway square */
  inPlaza(x: number, z: number): boolean;
  /** true on a lawn panel */
  onLawn(x: number, z: number): boolean;
  /** where it was computed and how long each stage took */
  info: string;
}

function gather(ctx: GameContext, net: Net): ZoneInput {
  const { city } = ctx;
  const prom: number[] = [];
  const md = (e: { name: string }) => e.name === 'Marine Drive';
  for (let i = 0; i < city.seaWall.length; i += 1) {
    const p = city.seaWall[i];
    const h = city.nearestEdge(p[0], p[1], 90, md);
    if (h) prom.push(p[0], p[1], h.x, h.z);
  }
  return {
    halfX: city.halfX, halfZ: city.halfZ,
    land: city.data.land,
    areas: city.areas.map((a) => a.pts),
    rails: city.data.rails.map((r) => r.pts),
    prom,
    roads: net.geos.map((g) => ({ w: 2 * (g.half + g.sw) + 0.4, x: g.x, z: g.z })),
    buildings: city.buildings.map((b) => ({ pts: b.pts, zone: b.zone, landmark: b.landmark })),
  };
}

function finish(o: ZoneOutput, where: string): ZoneMap {
  const { data, W, H, x0, z0, res } = o;
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  const at = (x: number, z: number) => {
    const i = Math.floor((x - x0) / res), j = Math.floor((z - z0) / res);
    return i < 0 || j < 0 || i >= W || j >= H ? -1 : (j * W + i) * 4;
  };
  return {
    texture,
    rect: new THREE.Vector4(x0, z0, 1 / (W * res), 1 / (H * res)),
    plaza: o.plaza, grid: o.grid,
    open: (x, z) => { const k = at(x, z); return k < 0 ? 0 : (data[k + 3] / 255) * 20; },
    inPlaza: (x, z) => { const k = at(x, z); return k >= 0 && data[k + 1] > 127 && data[k + 3] > 0; },
    onLawn: (x, z) => { const k = at(x, z); return k >= 0 && data[k] > 128; },
    info: `${where}: ${o.timing}`,
  };
}

export function buildZoneMap(ctx: GameContext, net: Net): Promise<ZoneMap> {
  const input = gather(ctx, net);
  const local = () => finish(computeZones(input), 'main thread');
  if (typeof Worker === 'undefined' || ctx.params.get('zoneworker') === '0') return Promise.resolve(local());
  return new Promise<ZoneMap>((resolve) => {
    let done = false;
    let worker: Worker | null = null;
    const fallback = (why: unknown) => {
      if (done) return;
      done = true;
      worker?.terminate();
      console.info('[module roads] zone worker unavailable, computing on the main thread', why);
      resolve(local());
    };
    try {
      worker = new Worker(new URL('./zoneWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<ZoneOutput | { error: string }>) => {
        if (done) return;
        if ('error' in e.data) { fallback(e.data.error); return; }
        done = true;
        worker?.terminate();
        resolve(finish(e.data, 'worker'));
      };
      worker.onerror = (e) => { e.preventDefault?.(); fallback(e.message); };
      worker.postMessage(input);
    } catch (err) {
      fallback(err);
    }
  });
}
