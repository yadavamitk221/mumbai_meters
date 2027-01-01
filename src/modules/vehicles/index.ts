// vehicles module: the player's kaali-peeli taxi (model, driving physics, sound) and all other traffic.
//
// Public API (ctx.api.vehicles):
//   teleport(x, z, headingRad)   move the taxi and repopulate traffic around it
//   getSpeedKmh()                unsigned speed
//   setTrafficDensity(0..1)      scale the number of AI vehicles
//   setPlayerVisible(bool)
//   playerDims                   { length, width }
//   recover()                    put the taxi back on the nearest road (also bound to the R key)
//   getGear() / getRpm()         -1 | 1..4, 0..1 (for a HUD)
//   setMuted(bool)               silence every vehicle sound
//   trafficCount()               live AI vehicles
// Events emitted on ctx.events: 'horn' { x, z, source: 'player' | 'traffic' }, 'crash' { x, z, impact (m/s), with }.
import * as THREE from 'three';
import type { GameContext, GameModule } from '../../core/types';
import { LAYERS } from '../../core/types';
import { clamp } from '../../core/geom';
import { TYPES } from './catalogue';
import { TAXI_DIMS } from './cars';
import { Fleet, ShadowBlobs, type FleetType } from './fleet';
import { LampGlows, makeUniforms } from './material';
import { buildPlayerModel, type PlayerModel } from './playerModel';
import { PlayerCar } from './player';
import { VehicleAudio } from './audio';
import { Lanes } from './lanes';
import { Parked } from './parked';
import { Traffic } from './traffic';

const LAMP_X = [0.55, -0.55], TAIL_X = [0.6, -0.6];
/** room for detailed (near) instances per type, and the distances at which the medium and the distant models take over */
const NEAR_CAP: Record<string, number> = { taxi: 30, hatch: 26, sedan: 22, suv: 22, bus: 6, ddbus: 5, scooter: 14, moto: 14, moto2: 10, delivery: 10, tempo: 12, truck: 8, bicycle: 8, handcart: 6, 'scooter-parked': 36, 'moto-parked': 36 };
const LOD: Record<string, [number, number]> = { car: [31, 76], bus: [46, 118], truck: [36, 88], bike: [24, 58], cycle: [22, 54], cart: [27, 66] };

/**
 * The headlights are out of the scene by day, so every lit material needs a second shader variant (two more lights)
 * at dusk. Build those now, behind the loading screen, like the boot pre-compile in main.ts does for the daytime set:
 * left to the first night frame they cost a freeze of more than half a second.
 */
function warmLampShaders(ctx: GameContext, lamps: THREE.SpotLight[]): void {
  if (!lamps.length) return;
  const r = ctx.renderer, prev = r.getRenderTarget();
  // (programs are keyed by the kind of target they draw into: match the post chain's)
  const target = ctx.env.managed ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }) : null;
  for (const l of lamps) l.visible = true;
  try {
    r.setRenderTarget(target);
    r.compile(ctx.scene, ctx.camera);
  } catch (err) {
    console.warn('[vehicles] headlight shader warm-up failed; they will compile at dusk', err);
  }
  for (const l of lamps) l.visible = false;
  r.setRenderTarget(prev);
  target?.dispose();
}

export default function create(): GameModule {
  let player: PlayerCar | null = null;
  let model: PlayerModel | null = null;
  let traffic: Traffic | null = null;
  let parked: Parked | null = null;
  let fleet: Fleet | null = null;
  let blobs: ShadowBlobs | null = null;
  let glows: LampGlows | null = null;
  let audio: VehicleAudio | null = null;
  const uniforms = makeUniforms();
  let showroom = false;
  /** ?vehshow=1 auto level of detail, =near | mid | far pins it */
  let showLod = -1;
  let lampK = 0;
  let jumps = 0;
  let warmed = false;
  const showCol = new THREE.Color();
  const camFwd = new THREE.Vector3();

  const api = {
    teleport(x: number, z: number, heading: number) {
      // (update() sees the jump and clears / repopulates traffic and parking around the new spot)
      if (parked) { const c = parked.clearSpot(x, z, heading); x = c.x; z = c.z; }
      player?.teleport(x, z, heading);
    },
    getSpeedKmh: () => (player ? player.speedKmh : 0),
    setTrafficDensity(d: number) { traffic?.setDensity(d); },
    setPlayerVisible(v: boolean) { if (player) player.visible = v; },
    playerDims: { length: TAXI_DIMS.length, width: TAXI_DIMS.width },
    recover() { player?.recover(); },
    getGear: () => (player ? player.gear : 1),
    getRpm: () => (player ? player.rpm : 0),
    setMuted(m: boolean) { if (audio) audio.muted = m; },
    trafficCount: () => (traffic ? traffic.active.length : 0),
    /** internals for tests and tuning; not a stable interface */
    debug: () => ({ traffic, parked, fleet, player }),
  };

  return {
    name: 'vehicles',
    api,

    init(ctx: GameContext) {
      const shadows = ctx.quality !== 'low';
      showroom = ctx.params.has('vehshow');
      showLod = ['near', 'mid', 'far'].indexOf(ctx.params.get('vehshow') || '');
      model = buildPlayerModel(uniforms, shadows, ctx.quality === 'low');
      ctx.scene.add(model.root);
      audio = new VehicleAudio(ctx.listener);
      player = new PlayerCar(ctx, model, audio);

      const lanes = new Lanes(ctx.city);
      parked = new Parked(ctx, lanes);

      const maxCount = ctx.quality === 'high' ? 110 : ctx.quality === 'medium' ? 70 : 35;
      const lodK = ctx.quality === 'low' ? 0.8 : 1;
      const types: FleetType[] = TYPES.map((t) => ({
        name: t.name, geo: [t.build(2), t.build(1), t.build(0)], len: t.len, wid: t.wid, hgt: t.hgt,
        capNear: NEAR_CAP[t.name] ?? 8,
        castShadow: t.shadow && ctx.quality === 'high',
        lod: (LOD[t.cls] ?? LOD.car).map((d) => d * lodK) as [number, number],
      }));
      fleet = new Fleet(types, uniforms, shadows, {
        coat: ctx.quality !== 'low',
        // one multi-draw call for everything beyond the near ring (falls back to instancing per type without it)
        batch: ctx.params.get('vehbatch') !== '0' && ctx.renderer.extensions.has('WEBGL_multi_draw'),
        maxFar: maxCount + parked.maxDraw + (showroom ? TYPES.length : 0) + 6,
      });
      ctx.scene.add(fleet.group);
      blobs = new ShadowBlobs(420);
      ctx.scene.add(blobs.mesh);
      glows = new LampGlows(760);
      ctx.scene.add(glows.points);
      ctx.onResize((_w, h, pr) => glows!.setViewport(h * pr, ctx.camera.fov));

      traffic = new Traffic(ctx, lanes, fleet, blobs, glows);
      const d = parseFloat(ctx.params.get('traffic') || '');
      if (Number.isFinite(d)) traffic.setDensity(d);
      traffic.onHorn = (v) => {
        const cam = ctx.camera.position;
        const dx = v.x - cam.x, dz = v.z - cam.z, dist = Math.hypot(dx, dz);
        // pan: how far to the camera's right the honker is
        const fwd = ctx.camera.getWorldDirection(camFwd);
        const pan = dist > 0.1 ? (dx * -fwd.z + dz * fwd.x) / dist : 0;
        audio!.trafficHorn(dist, pan * 0.8, v.t.cls === 'bus' || v.t.cls === 'truck' ? 1 : v.t.cls === 'bike' ? 2 : 0, v.honkSeed + ctx.time);
      };
      parked.update(ctx.player.position.x, ctx.player.position.z, true);
    },

    update(dt: number, ctx: GameContext) {
      if (!player || !model || !fleet || !blobs || !glows || !traffic || !parked || !audio) return;
      player.update(dt);
      const p = ctx.player.position;
      if (!warmed) { warmed = true; warmLampShaders(ctx, model.lamps); }
      if (player.jumps !== jumps) { jumps = player.jumps; traffic.refill(); parked.update(p.x, p.z, true); }

      // lamps follow the time of day
      const night = clamp((ctx.env.night - 0.3) / 0.2, 0, 1);
      lampK += (night - lampK) * (1 - Math.exp(-dt * 3));
      // (without bloom on `low`, a hot lens clips to a flat orange disc: keep it red and let the glow sprite do the rest)
      uniforms.uLights.value.set(lampK * 2.4, lampK * 0.55, player.braking ? (ctx.quality === 'low' ? 1.0 : 2.4) : 0, lampK);
      uniforms.uLights2.value.set(player.reversing && player.vx < 0.3 ? 1.8 : 0, lampK * 0.3, ctx.env.wetness, 0.5);
      // the two real headlights exist only after dark (and never on `low`): by day the renderer does not count them
      for (const l of model.lamps) { l.visible = lampK > 0.015; l.intensity = lampK * 140; }
      model.glass.opacity = model.glassOpacity + lampK * 0.12;
      blobs.opacity = (ctx.quality === 'high' ? 0.42 : 0.6) * (1 - 0.55 * lampK);

      parked.update(p.x, p.z);
      fleet.begin(ctx.camera); blobs.begin(); glows.begin();
      traffic.update(dt);
      parked.draw(fleet, blobs, p.x, p.z);

      if (showroom) {
        // debug line-up of every type beside the taxi: ?vehshow=1
        const h = ctx.player.heading, lx = Math.cos(h), lz = -Math.sin(h);
        TYPES.forEach((t, i) => {
          showCol.setHex(t.colors[(i * 3 + 2) % t.colors.length]);
          const x = p.x + lx * 3.4 * (i + 1), z = p.z + lz * 3.4 * (i + 1);
          fleet!.push(i, x, LAYERS.road, z, h, 0, showCol.r, showCol.g, showCol.b, t.weight > 0 ? 0 : -1, -1, showLod);
          blobs!.add(x, LAYERS.road + 0.03, z, h, t.wid * 1.28, t.len * 1.12);
        });
      }

      // the taxi's own contact shadow and lamp glows
      if (player.visible) {
        const h = player.heading, sh = Math.sin(h), ch = Math.cos(h);
        blobs.add(p.x, p.y + 0.03, p.z, h, 1.6 * 1.3, 4.06 * 1.12);
        if (lampK > 0.05) {
          for (const sx of LAMP_X) glows.add(p.x + sh * 2.0 + ch * sx, p.y + 0.7, p.z + ch * 2.0 - sh * sx, sh, ch, 0, lampK * 1.15);
        }
        const tk = player.braking ? (lampK > 0.05 ? 1.1 : 0.55) : lampK * 0.45;
        if (tk > 0.02) for (const sx of TAIL_X) glows.add(p.x - sh * 2.0 + ch * sx, p.y + 0.74, p.z - ch * 2.0 - sh * sx, -sh, -ch, 1, tk);
      }
      fleet.end(); blobs.end(); glows.end();

      audio.update(dt, { rpm: player.rpm, load: player.load, slip: player.slip, speed: player.vx, horn: ctx.player.controlsEnabled && ctx.input.horn, traffic: traffic.busy, offroad: !player.onRoad });
    },
  };
}
