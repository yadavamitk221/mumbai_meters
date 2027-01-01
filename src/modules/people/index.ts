// people — the crowd on the footpaths, the static street life (sea-wall sitters, vendors, cricket, tourists,
// constables, dogs, cows, pigeons) and the taxi passengers. See README.md in this folder for the public API.
import * as THREE from 'three';
import type { GameContext, GameModule } from '../../core/types';
import { FigureRenderer } from './render';
import { View } from './view';
import { Nav, STEP } from './nav';
import { Crowd, type Passenger } from './crowd';
import { Statics, placeStatics, type Placed } from './statics';
import { PropBuilder, type PropTiles } from './props';
import { buildKit, Clutter, type KitItem } from './bazaar';
import { Dogs, Pigeons } from './animals';
import { PeopleAudio } from './audio';
import { makeLook, newLook, type Kind, type Look } from './looks';
import { A, bit, POSE, STRIDE } from './figure';

export type { Passenger, PassengerState } from './crowd';

export default function create(): GameModule {
  let fr: FigureRenderer | null = null;
  let view: View, nav: Nav, crowd: Crowd, statics: Statics, dogs: Dogs | null = null, pigeons: Pigeons | null = null, audio: PeopleAudio;
  let tiles: PropTiles | null = null;
  let clutter: Clutter | null = null;
  let placed: Placed = { vendors: [], pigeonSpots: [], counts: {}, spots: {}, items: [], marketMs: 0 };
  let lineup: { L: Look; pose: number; arm: number; gait: number }[] | null = null;
  const api: Record<string, any> = {};

  return {
    name: 'people',
    api,
    init(ctx: GameContext) {
      const t0 = performance.now();
      view = new View();
      view.update(ctx);
      fr = new FigureRenderer(ctx);
      nav = new Nav(ctx);
      const t1 = performance.now();
      crowd = new Crowd(ctx, nav, view);
      statics = new Statics(ctx, view);
      const pb = new PropBuilder();
      // market clutter: drawn out to 135 m (the bright, tall things) / 85 m, never more than a set number of triangles
      const q = ctx.quality;
      clutter = q === 'high' ? new Clutter(135, 85, 7000) : q === 'medium' ? new Clutter(115, 75, 6500) : new Clutter(90, 60, 4000);
      const kit = buildKit(pb);
      placed = placeStatics(ctx, nav, statics, pb, kit, clutter);
      // art check: ?ppl=kit&lineup=x,z stands one of every market model in rows at that spot
      if (ctx.params.get('ppl') === 'kit') {
        const p = (ctx.params.get('lineup') || '115,113').split(',').map(Number);
        (Object.values(kit) as KitItem[][]).forEach((set, row) => set.forEach((it, i) => clutter!.add(it.t, p[0] + (i - (set.length - 1) / 2) * 3.4, 0.03, p[1] - row * 3.2, 0, true)));
      }
      statics.finalize();
      const t2 = performance.now();
      tiles = pb.build(ctx.scene);
      clutter.build(tiles.group, tiles.mat, q !== 'low');
      clutter.update(1e3, view);
      dogs = new Dogs(ctx, nav, view);
      pigeons = new Pigeons(ctx, view, placed.pigeonSpots);
      audio = new PeopleAudio(ctx);
      console.info(`[module people] figures+nav ${Math.round(t1 - t0)} ms, placement ${Math.round(t2 - t1)} ms (market ${Math.round(placed.marketMs)} ms), props ${Math.round(performance.now() - t2)} ms (${pb.tris} tris + ${clutter.count} market stalls, ${clutter.tris} tris, drawn by distance); ${statics.n} static people ${JSON.stringify(placed.counts)}`);

      // ---- public API
      api.spawnPassenger = (x: number, z: number, opts?: { seed?: number }): Passenger => crowd.spawnPassenger(x, z, opts?.seed);
      api.findKerbSpot = (x: number, z: number, maxDist = 40) => nav.findKerbSpot(x, z, maxDist);
      api.setDensity = (v: number) => { crowd.density = Math.min(1, Math.max(0, +v || 0)); };
      api.count = () => crowd.count();
      // ---- test hooks
      api.debug = {
        audit: () => crowd.audit(),
        /** the footpath lane beside a point: walkable flags and lateral limits each side of it */
        lane: (x: number, z: number, span = 8) => {
          const o = { d: 0 }, l = nav.nearestSidewalk(x, z, 20, o);
          if (!l) return null;
          const k0 = Math.round(o.d / STEP), rows: number[][] = [];
          for (let k = Math.max(0, k0 - span); k <= Math.min(l.ok.length - 1, k0 + span); k++) rows.push([k * STEP, l.ok[k], l.squeeze ? +l.squeeze[k].toFixed(2) : 9, l.lo ? +l.lo[k].toFixed(2) : -9]);
          return { id: l.id, d: o.d, d0: l.d0, d1: l.d1, half: l.half, side: l.side, rows };
        },
        positions: () => crowd.positions(),
        target: () => crowd.target(),
        statics: () => ({ total: statics.n, active: statics.activeCount(), counts: placed.counts, list: statics.debugActive() }),
        /** every placed person (x, z, category, pose) and every stall / cart (x, z, heading, width, depth, on-road flag) */
        all: () => ({ people: statics.debugAll(), items: placed.items }),
        clutter: () => ({ placed: clutter?.count ?? 0, tris: clutter?.tris ?? 0, shown: clutter?.shown ?? 0, shownItems: clutter?.shownItems ?? 0 }),
        spots: () => placed.spots,
        pigeons: () => ({ airborne: pigeons?.airborne() ?? 0, flocks: pigeons?.flocks() ?? [] }),
        dogs: () => dogs?.count() ?? 0,
        draw: () => ({ figures: fr!.counts(), tris: fr!.tris }),
        audio: () => audio.state(),
        view: () => ({ x: view.focusX, z: view.focusZ }),
      };

      // screenshots: ?pplcam=kind:index:dist:height[:angleDeg] puts a fixed camera in front of one of the placed scenes
      const pc = ctx.params.get('pplcam');
      if (pc) {
        const [kind, idx = '0', dist = '7', h = '2.2', ang = '30'] = pc.split(':');
        const a = placed.spots[kind], k = Math.min(Math.floor((a?.length ?? 0) / 3) - 1, +idx) * 3;
        if (a && k >= 0) {
          const b = a[k + 2] + (+ang * Math.PI) / 180;
          ctx.cameraRig.setFixed(new THREE.Vector3(a[k] + Math.sin(b) * +dist, +h, a[k + 1] + Math.cos(b) * +dist), new THREE.Vector3(a[k], 1, a[k + 1]));
          view.update(ctx);
        } else console.warn('[people] pplcam: no such spot', pc);
      }

      // close-up parade of every outfit and pose, for screenshots: ?ppl=lineup&lineup=x,z
      if (ctx.params.get('ppl') === 'lineup') {
        lineup = [];
        const rng = ctx.rng('people-lineup');
        const kinds: Kind[] = ['office_m', 'casual_m', 'kurta_m', 'dabbawala', 'police', 'school_m', 'sari', 'salwar', 'burqa', 'office_f', 'school_f', 'jogger_m', 'cricket', 'elder_m', 'sari', 'salwar'];
        const poses = [POSE.Sit, POSE.Squat, POSE.Bowl, POSE.Bat, POSE.Field, POSE.Photo, POSE.Work, POSE.Eat, POSE.Police, POSE.Talk, 0, 0, 0, 0, POSE.Sit, POSE.Sit];
        const arms = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.99, -1, 2, 0, 0, 0];
        for (let row = 0; row < 3; row++)
          kinds.forEach((k, col) => {
            const L = makeLook(newLook(), k, rng);
            if (row === 1 && col % 4 === 0) L.bits |= bit(A.UMBRELLA);
            if (row === 1 && col % 4 === 1) L.bits |= bit(A.LUGGAGE);
            if (row === 2 && col === 3) L.bits = (L.bits & ~bit(A.TRAY)) | bit(A.BAT);
            lineup!.push({ L, pose: row === 2 ? poses[col] : 0, arm: row === 2 ? arms[col] : 0, gait: row === 0 ? 1 : row === 2 && col === 13 ? 1.6 : 0 });
          });
      }
    },

    update(dt: number, ctx: GameContext) {
      if (!fr) return;
      view.update(ctx);
      crowd.update(dt);
      crowd._sync();
      statics.update(dt);
      dogs?.update(dt, ctx.time);
      pigeons?.update(dt, ctx.time);

      const night = ctx.env.night, rain = ctx.env.rain;
      fr.begin(ctx.time, (0.16 + 0.26 * (1 - night)) * (1 - 0.35 * Math.min(1, rain)));
      crowd.draw(fr, rain);
      statics.draw(fr);
      if (lineup) {
        const p = (ctx.params.get('lineup') || '115,113').split(',').map(Number);
        const lod = parseInt(ctx.params.get('lod') || '0', 10), hd = parseFloat(ctx.params.get('hd') || '0');
        lineup.forEach((e, i) => {
          const row = Math.floor(i / 16), col = i % 16, L = e.L;
          const x = p[0] + (col - 7.5) * 0.95, z = p[1] - row * 8, y = e.pose === POSE.Sit ? 0.58 : 0.03;
          const ph = e.gait > 0 ? ((ctx.time * (e.gait > 1.2 ? 3 : 1.3)) / (STRIDE * e.gait * L.strideK * L.sz)) * Math.PI * 2 + i : i * 1.3;
          fr!.add(L.grp, lod, x, y, z, hd, L.sx, L.sy, L.sz, ph, e.pose, e.gait * L.strideK, e.arm, L.skin, L.hair, L.top, L.bottom, L.shoe, L.accent, L.bits, L.bag);
          if (e.pose !== POSE.Sit) fr!.addBlob(x, 0.045, z, 0.8);
        });
      }
      fr.end();

      clutter?.update(dt, view);
      // distant prop tiles are not worth their triangles
      if (tiles) {
        const c = tiles.centres;
        for (let i = 0; i < tiles.meshes.length; i++) {
          const dx = c[i * 2] - view.cx, dz = c[i * 2 + 1] - view.cz;
          tiles.meshes[i].visible = dx * dx + dz * dz < 520 * 520 || view.cy > 150;
        }
      }

      // sound
      if (crowd.shouts > 0) audio.shout(crowd.shoutX, crowd.shoutZ);
      else if (statics.shouts > 0) audio.shout(statics.shoutX, statics.shoutZ);
      if (pigeons?.burst) audio.flutter(pigeons.burstX, pigeons.burstZ);
      audio.update(dt, crowd.nearCount + statics.nearCount, placed.vendors, ctx.env.timeOfDay);
    },

    dispose() {
      fr?.dispose();
      dogs?.dispose();
      pigeons?.dispose();
      clutter?.dispose();
      if (tiles) { tiles.group.removeFromParent(); for (const m of tiles.meshes) m.geometry.dispose(); tiles.mat.map?.dispose(); tiles.mat.dispose(); }
    },
  };
}
