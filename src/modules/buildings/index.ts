// Buildings module: ~2,360 OpenStreetMap footprints turned into a South Mumbai streetscape.
// See README.md in this folder for how it is put together.
import * as THREE from 'three';
import type { GameContext, GameModule } from '../../core/types';
import { FacadeBuf, SignBuf, TrimBuf } from './buffers';
import { buildTiles } from './tiles';
import { buildSignAtlas } from './signs';
import { facadeMaterial, makeNoise, signMaterial, trimMaterial, type Shared } from './materials';
import { addBuilding } from './builder';
import { setDetailLevel } from './details';
import { extraClaims } from '../landmarks/claims';
import { bazaarEdges, bazaarInfill, streetDressing } from './infill';

/** walls and roofs: the whole city is only ~175k triangles of them, so tiles are large to keep draw calls down in wide views */
const TILE = 450;
/** detail and sign cells: small, so distance culling is tight */
const DTILE = 150;

interface Lod { x0: number; z0: number; x1: number; z1: number; detail: THREE.Mesh | null; signs: THREE.Mesh | null }

export default function create(): GameModule {
  const shared: Shared = { uNight: { value: 0 }, uWet: { value: 0 }, uNoise: { value: null as unknown as THREE.Texture } };
  const lods: Lod[] = [];
  const disposables: { dispose(): void }[] = [];
  let group: THREE.Group | null = null;
  // (balcony rails and ledges are under two pixels wide at these distances; the painted facade tiles carry the rest)
  let detailDist = 390, signDist = 250;
  let frame = 0;
  let detailShadows = false;

  /** distance culling of the detail and sign cells (half of them per frame is plenty) */
  const setLod = (cam: THREE.Vector3, all: boolean) => {
    frame++;
    const up = Math.max(0, cam.y - 150) * 1.5;
    for (let i = all ? 0 : frame % 2; i < lods.length; i += all ? 1 : 2) {
      const t = lods[i];
      const dx = Math.max(t.x0 - cam.x, 0, cam.x - t.x1), dz = Math.max(t.z0 - cam.z, 0, cam.z - t.z1);
      const d = Math.hypot(dx, dz) + up;
      if (t.detail) { t.detail.visible = d < detailDist; if (detailShadows) t.detail.castShadow = d < 130; }
      if (t.signs) t.signs.visible = d < signDist;
    }
  };

  return {
    name: 'buildings',
    async init(ctx: GameContext) {
      const { city, scene, quality } = ctx;
      const t0 = performance.now();
      const aniso = Math.min(quality === 'low' ? 2 : 8, ctx.renderer.capabilities.getMaxAnisotropy());
      // hand the main thread back between the stages so the loading screen keeps painting (and no stage blocks for long)
      // (a message channel rather than setTimeout: nested timers are clamped to 4 ms each, which adds up over the build loop)
      const chan = new MessageChannel();
      const breathe = () => new Promise<void>((r) => { chan.port1.onmessage = () => r(); chan.port2.postMessage(0); });
      shared.uNoise.value = makeNoise(ctx.rng('buildings-noise'));
      const tileSet = buildTiles(quality === 'low' ? 128 : 256, quality === 'high' ? 512 : quality === 'low' ? 128 : 256, ctx.rng('buildings-tiles'), aniso, ctx.params.has('bdebug'));
      await breathe();
      const atlas = buildSignAtlas(city.buildings, ctx.rng('buildings-signs'), aniso);
      await breathe();
      const matFacade = facadeMaterial(tileSet, shared, quality !== 'low');
      const matTrim = trimMaterial(shared);
      const matSign = signMaterial(atlas.texture, shared);
      disposables.push(shared.uNoise.value, tileSet.a, tileSet.b, tileSet.ga, tileSet.gb, atlas.texture, matFacade, matTrim, matSign);
      detailShadows = quality === 'high';
      if (quality === 'low') { detailDist = 220; signDist = 150; } else if (quality === 'medium') { detailDist = 300; signDist = 200; }
      // ?bdebug=upper|ground[&bpage=n][&bchan=0|1|2] overlays a page of eight facade tiles (4 x 2) for art checks
      if (tileSet.debug) {
        const which = ctx.params.get('bdebug') === 'ground' ? tileSet.debug.ground : tileSet.debug.upper;
        const src = which[parseInt(ctx.params.get('bchan') || '0', 10)] || which[0];
        const page = parseInt(ctx.params.get('bpage') || '0', 10);
        const per = 8, cell = src.width / per; // the painter lays layers out eight to a row
        const cv = document.createElement('canvas');
        cv.width = 1280; cv.height = 640;
        cv.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#333';
        const g = cv.getContext('2d')!;
        for (let i = 0; i < 8; i++) {
          const l = page * 8 + i;
          g.drawImage(src, (l % per) * cell, Math.floor(l / per) * cell, cell, cell, (i % 4) * 320, Math.floor(i / 4) * 320, 318, 318);
        }
        document.body.appendChild(cv);
      }
      setDetailLevel(quality === 'low' ? 0 : 1);
      const t1 = performance.now();

      // sort footprints into ground tiles: 450 m for walls and roofs, 150 m for detail and signs (tighter culling)
      const fcells = new Map<string, FacadeBuf>();
      const dcells = new Map<string, { D: TrimBuf; S: SignBuf }>();
      let count = 0, last = performance.now();
      // low shops, houses and walled yards on the bare lots of the bazaar (appended to city.buildings)
      const t2 = performance.now();
      const bzEdges = bazaarEdges(city);
      const infill = ctx.params.get('infill') === '0' ? 0 : bazaarInfill(ctx, bzEdges);
      const tInfill = performance.now() - t2;
      // footprints the landmarks module draws although they carry no landmark key (university library wings ...)
      const claimed = ctx.active.has('landmarks') ? extraClaims(city) : new Set<number>();
      for (const b of city.buildings) {
        if (b.landmark || b.kind === 'stadium' || claimed.has(b.id)) continue;
        // kiosks that still stand partly on a carriageway (the core clips their colliders): nothing may visibly block a road
        if (b.intrudes && b.area < 40) continue;
        const fk = Math.floor(b.c[0] / TILE) + ',' + Math.floor(b.c[1] / TILE);
        const dk = Math.floor(b.c[0] / DTILE) + ',' + Math.floor(b.c[1] / DTILE);
        let F = fcells.get(fk);
        if (!F) fcells.set(fk, (F = new FacadeBuf()));
        let dc = dcells.get(dk);
        if (!dc) dcells.set(dk, (dc = { D: new TrimBuf(), S: new SignBuf() }));
        addBuilding(b, city, { F, D: dc.D, S: dc.S }, atlas);
        count++;
        if (performance.now() - last > 30) { await breathe(); last = performance.now(); }
      }

      // bunting, banners and cables across the narrow bazaar streets
      if (quality !== 'low') streetDressing(ctx, bzEdges, (x, z) => {
        const dk = Math.floor(x / DTILE) + ',' + Math.floor(z / DTILE);
        let dc = dcells.get(dk);
        if (!dc) dcells.set(dk, (dc = { D: new TrimBuf(), S: new SignBuf() }));
        return dc.D;
      });

      await breathe();
      group = new THREE.Group();
      group.name = 'buildings';
      let tris = 0, dtris = 0;
      for (const F of fcells.values()) {
        const g = F.geometry();
        disposables.push(g);
        const mesh = new THREE.Mesh(g, matFacade);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        tris += F.ni / 3;
      }
      for (const cell of dcells.values()) {
        const lod: Lod = { x0: 0, z0: 0, x1: 0, z1: 0, detail: null, signs: null };
        let box: THREE.Box3 | null = null;
        if (cell.D.n) {
          const dg = cell.D.geometry();
          disposables.push(dg);
          const dm = new THREE.Mesh(dg, matTrim);
          dm.castShadow = false; dm.receiveShadow = true; dm.matrixAutoUpdate = false; // nearby cells get castShadow in setLod
          group.add(dm); lod.detail = dm; dtris += cell.D.ni / 3;
          box = dg.boundingBox;
        }
        if (cell.S.n) {
          const sg = cell.S.geometry();
          disposables.push(sg);
          const sm = new THREE.Mesh(sg, matSign);
          sm.receiveShadow = true; sm.matrixAutoUpdate = false;
          group.add(sm); lod.signs = sm;
          if (!box) { sg.computeBoundingBox(); box = sg.boundingBox; }
        }
        if (!box) continue;
        lod.x0 = box.min.x; lod.z0 = box.min.z; lod.x1 = box.max.x; lod.z1 = box.max.z;
        lods.push(lod);
      }
      scene.add(group);
      chan.port1.close(); chan.port2.close();
      console.info(`[module buildings] ${count} buildings, ${fcells.size} tiles, ${Math.round(tris / 1000)}k wall+roof tris, ${Math.round(dtris / 1000)}k detail tris in ${lods.length} cells; textures ${Math.round(t1 - t0)} ms, infill ${infill} plots ${Math.round(tInfill)} ms, geometry ${Math.round(performance.now() - t1)} ms`);
      setLod(ctx.camera.position, true);
    },

    update(_dt, ctx) {
      shared.uNight.value = ctx.env.night;
      shared.uWet.value = ctx.env.wetness;
      setLod(ctx.camera.position, false);
    },

    dispose() {
      if (group) group.parent?.remove(group);
      for (const d of disposables) d.dispose();
    },
  };
}
