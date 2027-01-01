// roads: the ground the game is played on — land, carriageways, junctions, markings, kerbs, footpaths, the Marine
// Drive promenade and sea wall, railway tracks and all street furniture. See README.md in this folder.
import * as THREE from 'three';
import type { GameContext, GameModule } from '../../core/types';
import { LAYERS } from '../../core/types';
import { DecalBatch, SurfBatch } from './batch';
import { buildFurniture } from './furniture';
import type { FurnitureResult } from './furniture';
import { buildMarkings } from './markings';
import { makeDecalMaterial, makeSurfaceMaterial, makeUniforms } from './material';
import { Net } from './net';
import { buildCarriageways, buildCorners, buildFootpaths, buildHarbourWall, buildJoins, buildLand, buildMedians, buildPromenade, buildRailway } from './surfaces';
import { drawDecalAtlas, loadSurfaceTextures, makeMacroNoise } from './textures';
import { buildZoneMap } from './zones';

const TILE = 300;
/** ground tiles are larger: they are always drawn, so fewer of them means fewer draw calls */
const GROUND_TILE = 450;

export interface RoadsApi {
  /** bus shelters on main-road footpaths. heading = the way the shelter (and anyone waiting in it) faces: towards the road */
  busStops: { x: number; z: number; heading: number }[];
  /** base of every street-lamp pole */
  lamps: { x: number; z: number }[];
  /** the Marine Drive parapet: centred on city.seaWall, `width` wide, its top surface at y = topY (sit people there) */
  seaWall: { topY: number; width: number; height: number };
  /** distance from the node at which traffic arriving along the edge should stop (the painted stop line when there is one) */
  stopDistance(nodeId: number, edgeId: number): number;
  /** signed distance to the nearest kerb: negative on a carriageway, positive off it (capped at about 3.7 m) */
  kerbDistance(x: number, z: number): number;
}

export default function create(): GameModule {
  const uniforms = makeUniforms();
  const api: RoadsApi = { busStops: [], lamps: [], seaWall: { topY: LAYERS.sidewalk + 0.55, width: 0.7, height: 0.55 }, stopDistance: () => 0, kerbDistance: () => 0 };
  let propTiles: THREE.Mesh[] = [];
  let decalTiles: THREE.Mesh[] = [];
  let furniture: FurnitureResult | null = null;
  const added: THREE.Object3D[] = [];
  const sky = new THREE.Color();
  const camPos = new THREE.Vector3();

  return {
    name: 'roads',
    api: api as unknown as Record<string, any>,
    async init(ctx: GameContext) {
      const t0 = performance.now();
      const { city } = ctx;
      // hand the main thread back between the stages so the loading screen keeps painting (and no stage blocks for long)
      const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
      const texP = loadSurfaceTextures(ctx, ctx.rng('roads-tex'));
      const net = new Net(city);
      const t1 = performance.now();
      await breathe();
      const zonesP = buildZoneMap(ctx, net);
      const tz = performance.now();
      await breathe();

      const ground = new SurfBatch(GROUND_TILE);
      const props = new SurfBatch(TILE);
      const decals = new DecalBatch(TILE, LAYERS.marking);
      buildCarriageways(ctx, net, ground);
      buildFootpaths(net, ground);
      buildCorners(net, ground);
      buildJoins(net, ground);
      const medians = buildMedians(ctx, net, ground);
      api.seaWall = buildPromenade(ctx, net, ground);
      buildRailway(ctx, ground);
      const plaza = buildHarbourWall(ctx, net, ground);
      const t2 = performance.now();
      await breathe();
      const marks = buildMarkings(ctx, net, decals);
      const t3 = performance.now();
      await breathe();
      furniture = buildFurniture(ctx, net, props, ground, decals, marks, uniforms, plaza);
      const t4 = performance.now();
      await breathe();

      api.busStops = furniture.busStops;
      api.lamps = furniture.lamps;
      api.stopDistance = (nodeId, edgeId) => {
        const s = marks.stop.get(`${nodeId}:${edgeId}`);
        if (s !== undefined) return s;
        const g = net.geos[edgeId];
        if (!g) return 0;
        const m = g.mouth[g.edge.a === nodeId ? 0 : 1];
        return Math.min(g.len * 0.5, Math.max(m + 0.8, city.junctionRadius(nodeId)));
      };
      api.kerbDistance = (x, z) => net.clear(x, z);

      const [tex, zones] = await Promise.all([texP, zonesP]);
      const t5 = performance.now();
      await breathe();
      uniforms.uAlb.value = tex.albedo;
      uniforms.uNor.value = tex.normal;
      uniforms.uMacro.value = makeMacroNoise(ctx.rng('roads-noise'));
      uniforms.uLampMap.value = furniture.lampMap;
      uniforms.uLampRect.value.copy(furniture.lampRect);
      uniforms.uZone.value = zones.texture;
      uniforms.uZoneRect.value.copy(zones.rect);
      uniforms.uPlaza.value.set(zones.plaza.x, zones.plaza.z, zones.plaza.cos, zones.plaza.sin);
      uniforms.uGrid.value.set(zones.grid.cos, zones.grid.sin);

      const surfMat = makeSurfaceMaterial(uniforms);
      const groundMat = makeSurfaceMaterial(uniforms, { ground: true });
      const decalTex = new THREE.CanvasTexture(drawDecalAtlas(ctx.rng('roads-decal-tex')));
      decalTex.flipY = false;
      decalTex.colorSpace = THREE.SRGBColorSpace;
      decalTex.anisotropy = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy());
      const decalMat = makeDecalMaterial(uniforms, decalTex);

      const add = (o: THREE.Object3D) => { ctx.scene.add(o); added.push(o); };
      add(buildLand(ctx, groundMat));
      for (const m of ground.build(surfMat, { name: 'roads:ground' })) add(m);
      propTiles = props.build(surfMat, { name: 'roads:props', cast: ctx.quality !== 'low' });
      for (const m of propTiles) add(m);
      decalTiles = decals.build(decalMat, 'roads:decals');
      for (const m of decalTiles) { m.renderOrder = -5; add(m); }
      for (const o of furniture.objects) add(o);

      const c = furniture.counts;
      console.info(`[module roads] detail: net ${Math.round(t1 - t0)} ms, zones ${Math.round(tz - t1)} ms, surfaces ${Math.round(t2 - tz)} ms, markings ${Math.round(t3 - t2)} ms, furniture ${Math.round(t4 - t3)} ms, waited ${Math.round(t5 - t4)} ms for textures + zones (${zones.info}), total ${Math.round(performance.now() - t0)} ms | ` +
        `ground ${Math.round(ground.triangles / 1000)}k tris, props ${Math.round(props.triangles / 1000)}k, decals ${Math.round(decals.triangles / 1000)}k | corners ${net.corners.length} medians ${medians} ` +
        Object.keys(c).map((k) => `${k} ${c[k]}`).join(' '));
    },
    update(_dt, ctx) {
      uniforms.uWet.value = ctx.env.wetness;
      const bg = ctx.scene.fog ? (ctx.scene.fog as THREE.Fog).color : ctx.scene.background;
      if (bg && (bg as THREE.Color).isColor) sky.copy(bg as THREE.Color); else sky.setRGB(0.55, 0.65, 0.75);
      uniforms.uSky.value.copy(sky);
      uniforms.uFakeRefl.value = ctx.scene.environment ? 0 : 1;
      furniture?.update(ctx);

      // props and decals are only worth drawing near the camera
      ctx.camera.getWorldPosition(camPos);
      const propR = ctx.quality === 'low' ? 380 : 620, decalR = ctx.quality === 'low' ? 260 : 430;
      const h = camPos.y;
      for (const m of propTiles) {
        const dx = m.userData.cx - camPos.x, dz = m.userData.cz - camPos.z;
        m.visible = dx * dx + dz * dz + h * h < propR * propR;
      }
      for (const m of decalTiles) {
        const dx = m.userData.cx - camPos.x, dz = m.userData.cz - camPos.z;
        m.visible = dx * dx + dz * dz + h * h * 0.25 < decalR * decalR;
      }
    },
    dispose() {
      for (const o of added) {
        o.parent?.remove(o);
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      }
      added.length = 0;
    },
  };
}
