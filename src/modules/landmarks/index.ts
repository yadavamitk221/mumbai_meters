// Landmarks: the buildings that make South Mumbai recognisable. Every building with a `landmark` key and every
// `kind === 'stadium'` footprint is drawn here (the generic buildings module skips them), plus Flora Fountain.
// Each landmark is built procedurally (kit.ts) into one merged mesh that uses the single shared material (material.ts).
import * as THREE from 'three';
import type { GameContext, GameModule } from '../../core/types';
import { landmarkMaterial, lmUniforms } from './material';
import type { LandmarkEntry, Lm } from './common';
import { Builder } from './kit';
import type { Frame } from './kit';
import { buildGateway } from './gateway';
import { buildTaj } from './taj';
import { buildCsmt } from './csmt';
import { buildBmc } from './bmc';
import { buildRajabai } from './rajabai';
import { buildTownHall } from './townhall';
import { buildMuseum } from './museum';
import { buildGpo } from './gpo';
import { buildFountain } from './fountain';
import { buildStadiums } from './stadium';
import { buildTier2a } from './tier2a';
import { buildTier2b } from './tier2b';
import { buildFallback } from './fallback';
import { Signs } from './signs';

export type { LandmarkEntry } from './common';

export default function create(): GameModule {
  const entries: LandmarkEntry[] = [];
  const meshes: THREE.Mesh[] = [];
  let group: THREE.Group | null = null;
  const signs = new Signs();

  return {
    name: 'landmarks',
    init(ctx: GameContext) {
      const material = landmarkMaterial();
      group = new THREE.Group();
      group.name = 'landmarks';
      ctx.scene.add(group);
      const done = new Set<number>();
      const timings: string[] = [];
      const only = ctx.params.get('lm');

      const lm: Lm = {
        ctx, city: ctx.city,
        builder: (label: string) => new Builder(ctx.rng('landmarks/' + label)),
        emit(key: string, b: Builder, f: Frame | null) {
          if (b.triangles === 0) return null;
          const mesh = new THREE.Mesh(b.geometry(), material);
          mesh.name = 'landmark:' + key;
          if (f) { mesh.position.set(f.ox, 0, f.oz); mesh.rotation.y = f.h; }
          mesh.castShadow = true; mesh.receiveShadow = true;
          mesh.updateMatrixWorld(true);
          mesh.matrixAutoUpdate = false;
          group!.add(mesh);
          meshes.push(mesh);
          return mesh;
        },
        entry(e: LandmarkEntry) { entries.push(e); },
        sign: (f, x, y, z, ry, w, h, text, style) => signs.add(f, x, y, z, ry, w, h, text, style),
        claim(ids: number[]) { for (const id of ids) done.add(id); },
        claimed: (id: number) => done.has(id),
      };

      const steps: [string, (l: Lm) => void][] = [
        ['gateway', buildGateway], ['taj', buildTaj], ['csmt', buildCsmt], ['bmc', buildBmc], ['rajabai', buildRajabai],
        ['townhall', buildTownHall], ['museum', buildMuseum], ['gpo', buildGpo], ['fountain', buildFountain],
        ['stadiums', buildStadiums], ['tier2a', buildTier2a], ['tier2b', buildTier2b],
      ];
      for (const [name, fn] of steps) {
        if (only && !only.split(',').includes(name)) continue; // ?lm=gateway,taj builds only those steps (testing)
        const t0 = performance.now();
        try { fn(lm); } catch (err) { console.error(`[landmarks] ${name} failed`, err); }
        timings.push(`${name} ${Math.round(performance.now() - t0)}`);
      }
      // anything with a landmark key that nobody drew gets a plain styled block so the city has no holes
      if (!only) buildFallback(lm);
      signs.build(group);

      let tris = 0;
      for (const m of meshes) tris += (m.geometry.index?.count ?? 0) / 3;
      console.info(`[landmarks] ${meshes.length} meshes, ${Math.round(tris)} triangles; ms: ${timings.join(', ')}`);
    },
    update(_dt: number, ctx: GameContext) {
      const env = ctx.env;
      let night = env.night;
      if (!env.managed) {
        // no environment module (grey-box testing): derive a plausible night factor from the clock so night shots work
        const t = env.timeOfDay;
        const dusk = THREE.MathUtils.smoothstep(t, 18.2, 19.6), dawn = 1 - THREE.MathUtils.smoothstep(t, 5.2, 6.6);
        night = Math.max(dusk, dawn);
      }
      lmUniforms.uLmNight.value = night;
      signs.setNight(night);
      lmUniforms.uLmClock.value = env.timeOfDay % 12;
    },
    api: {
      /** One entry per landmark: { key, name, x, z, height, radius } (x, z = a point at its centre). */
      list: (): LandmarkEntry[] => entries.map((e) => ({ ...e })),
      get: (key: string): LandmarkEntry | null => { const e = entries.find((q) => q.key === key); return e ? { ...e } : null; },
    },
    dispose() {
      if (group) group.removeFromParent();
      signs.dispose();
      for (const m of meshes) m.geometry.dispose();
      meshes.length = 0; entries.length = 0;
    },
  };
}
