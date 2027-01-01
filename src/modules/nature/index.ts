// Nature module: the sea and shoreline, trees, parks and maidans, birds, and their sounds.
//
// api: { trees: {x, z, r}[] }  — trunks standing near roads / footpaths (already registered with ctx.collision)
//      { boats: {x, z, h, len}[] } — moored boats (positions drift by < 1 m)
//      { seaDist(x, z), landDist(x, z) } — metres to the nearest land / nearest sea (capped at ~127)
import * as THREE from 'three';
import type { GameContext, GameModule } from '../../core/types';
import { makeNoiseTexture, SkyProbe } from './common';
import { buildCoastWall, buildShoreField, Sea } from './sea';
import { buildAtlas } from './atlas';
import { buildForest, type Forest } from './forest';
import { buildGround, type Ground } from './ground';
import { buildShore, type Shore } from './shore';
import { Birds } from './birds';
import { LightStreaks } from './streaks';
import { NatureAudio } from './audio';

export default function create(): GameModule {
  const probe = new SkyProbe();
  let sea: Sea | null = null;
  let forest: Forest | null = null;
  let ground: Ground | null = null;
  let shoreStuff: Shore | null = null;
  let birds: Birds | null = null;
  let streaks: LightStreaks | null = null;
  let audio: NatureAudio | null = null;
  const v3 = new THREE.Vector3();
  const api: Record<string, any> = { trees: [] as { x: number; z: number; r: number }[], boats: [] };
  return {
    name: 'nature',
    api,
    async init(ctx: GameContext) {
      const t0 = performance.now();
      // hand the main thread back between the parts so the loading screen keeps painting (and no part blocks for long)
      const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
      const log = !!ctx.params.get('naturelog');
      const lap = (what: string) => { if (log) console.info(`[module nature] ${what} ${Math.round(performance.now() - t0)} ms`); };
      const low = ctx.quality === 'low';
      const part = <T>(name: string, fn: () => T): T | null => {
        try { const r = fn(); lap(name); return r; } catch (err) { console.error(`[module nature] ${name} failed`, err); return null; }
      };
      const noise = makeNoiseTexture(256, ctx.rng('nature-noise'));
      const shore = buildShoreField(ctx.city.data.land);
      api.seaDist = shore.seaDist; api.landDist = shore.landDist;
      lap('noise + shore field');
      await breathe();
      sea = part('sea', () => new Sea(ctx, shore, ctx.rng('nature-sea'), noise));
      part('coast wall', () => buildCoastWall(ctx, ctx.rng('nature-wall')));
      await breathe();
      const atlas = buildAtlas(ctx.rng('nature-atlas'), low);
      lap('atlas');
      await breathe();
      ground = part('ground', () => buildGround(ctx, noise, atlas, ctx.rng('nature-ground')));
      await breathe();
      forest = part('forest', () => buildForest(ctx, atlas, shore, lap));
      if (forest) api.trees = forest.trees;
      await breathe();
      shoreStuff = part('shore', () => buildShore(ctx, shore, ctx.rng('nature-shore')));
      if (shoreStuff?.boats) api.boats = shoreStuff.boats.list;
      await breathe();
      birds = part('birds', () => new Birds(ctx, ctx.rng('nature-birds')));
      if (sea) streaks = part('light streaks', () => new LightStreaks(ctx, shore, sea!.normals, ctx.rng('nature-streaks')));
      audio = new NatureAudio(shore, birds ? birds.crowSpots : []);
      probe.update(10, ctx);
    },
    update(dt: number, ctx: GameContext) {
      const env = ctx.env;
      probe.update(dt, ctx);
      sea?.update(ctx, probe);
      if (forest) {
        const u = forest.uniforms;
        u.uWind.value.set(env.windX, env.windZ, Math.min(1.6, env.wind * (1 + env.rain * 1.5) + env.rain * 0.25), ctx.time);
        u.uSunView.value.copy(v3.copy(env.sunDir).transformDirection(ctx.camera.matrixWorldInverse));
        u.uBack.value.copy(probe.sun).multiplyScalar(1 - env.night * 0.6);
        forest.blobMaterial.opacity = 0.42 * (1 - env.night * 0.75) * (1 - env.rain * 0.5);
        forest.cloud.update(dt, ctx.camera);
        forest.far.geometry.setDrawRange(0, ctx.camera.position.y > 28 ? 18 : 12);
      }
      if (ground) ground.wet.value = env.wetness;
      if (shoreStuff) {
        shoreStuff.cloud.update(dt, ctx.camera);
        shoreStuff.boats?.update(ctx.time, 1 + env.wind * 1.2 + env.rain * 2.2, ctx.camera);
      }
      birds?.update(ctx, probe);
      streaks?.update(ctx);
      audio?.update(dt, ctx);
    },
  };
}
