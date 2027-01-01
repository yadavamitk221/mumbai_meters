// environment — owns all global light: time of day, sun / moon, sky dome, haze, monsoon weather, ambience sound and
// the post-processing chain. Other modules read the result from `ctx.env`; see README.md in this folder.
import * as THREE from 'three';
import type { GameContext, GameModule } from '../../core/types';
import { clamp01, computeAtmosphere, createAtmosphere, smoothstep, type Weather } from './atmosphere';
import { createSky, type Sky } from './sky';
import { createEnvCapture, createLighting, type EnvCapture, type Lighting } from './lighting';
import { createRain, type Rain } from './rain';
import { createAmbience, type Ambience } from './audio';
import { createPost, type Post } from './post';

/** Payload of the `lightning` event (emitted at the flash; thunder follows `thunderDelay` seconds later). */
export interface LightningEvent { azimuth: number; distance: number; closeness: number; thunderDelay: number }

export interface EnvironmentState {
  timeOfDay: number; timeScale: number; night: number;
  rain: number; rainVisible: number; overcast: number; wetness: number;
  wind: number; windX: number; windZ: number;
  sunElevation: number; moonElevation: number; lightIsMoon: boolean; lightIntensity: number;
  exposure: number; fogDensity: number; visibility: number; shadowRadius: number; flash: number;
}

export default function create(): GameModule {
  const atm = createAtmosphere();
  const weather: Weather = { overcast: 0, rain: 0, fairCover: 0.3 };
  let sky: Sky | null = null;
  let lighting: Lighting | null = null;
  let envCapture: EnvCapture | null = null;
  let rain: Rain | null = null;
  let ambience: Ambience | null = null;
  let post: Post | null = null;
  let fog: THREE.FogExp2 | null = null;
  let background: THREE.Color | null = null;
  let ctxRef: GameContext | null = null;

  let clock = 0;               // module clock, seconds
  let viewportH = 720;
  let forceCapture = true;
  let windBase = 0;            // radians, direction the wind blows towards
  const cloudOff = new THREE.Vector2();
  // lightning
  let flash = 0, nextStrike = 6;
  const pulses: { at: number; amp: number }[] = [];
  let rngBolt: () => number = Math.random;
  const rainColor: [number, number, number] = [0.7, 0.7, 0.7];

  function stepWeather(dt: number, ctx: GameContext, snap: boolean): void {
    const env = ctx.env;
    env.rain = clamp01(Number.isFinite(env.rain) ? env.rain : 0);
    const target = env.rain;
    const overcastTarget = smoothstep(0, 0.45, target);
    if (snap) {
      weather.rain = target; weather.overcast = overcastTarget;
      env.wetness = clamp01(Math.max(Number.isFinite(env.wetness) ? env.wetness : 0, target));
    } else {
      const k = (tau: number) => 1 - Math.exp(-dt / tau);
      // cloud builds before the rain arrives and hangs around after it
      weather.overcast += (overcastTarget - weather.overcast) * k(overcastTarget > weather.overcast ? 5 : 22);
      // ...so rain only starts once most of the cloud it needs has arrived (it eases off straight away, though)
      const built = overcastTarget > 1e-3 ? clamp01(weather.overcast / overcastTarget) : 1;
      const rainTarget = target * (target < weather.rain ? 1 : smoothstep(0.45, 0.95, built));
      weather.rain += (rainTarget - weather.rain) * k(rainTarget > weather.rain ? 3 : 5);
      if (weather.rain < 0.002 && target === 0) weather.rain = 0;
      // surfaces wet quickly and dry slowly (slower still at night, with no sun on them)
      const wetTarget = Math.min(1, weather.rain * 1.25);
      env.wetness += (wetTarget - env.wetness) * k(wetTarget > env.wetness ? 6 : 70 + 50 * atm.night);
      env.wetness = clamp01(env.wetness);
    }
    // fair-weather cloud drifts between a few puffs and a broken deck
    weather.fairCover = 0.30 + 0.10 * Math.sin(clock * 0.011 + 1.3) + 0.05 * Math.sin(clock * 0.037);

    // wind: monsoon south-westerly that backs and veers a little and comes in gusts
    const dir = windBase + 0.32 * Math.sin(clock * 0.047) + 0.12 * Math.sin(clock * 0.131 + 1.1);
    env.windX = Math.cos(dir); env.windZ = Math.sin(dir);
    const gust = Math.max(0, Math.sin(clock * 0.29 + 0.6) * Math.sin(clock * 0.113)) * (0.10 + 0.22 * weather.rain);
    env.wind = clamp01(0.26 + 0.07 * Math.sin(clock * 0.071 + 2.0) + 0.42 * weather.rain + gust);
  }

  function stepLightning(dt: number, ctx: GameContext): void {
    flash *= Math.exp(-dt * 11);
    for (let i = pulses.length - 1; i >= 0; i--) {
      if (clock >= pulses[i].at) { flash = Math.max(flash, pulses[i].amp); pulses.splice(i, 1); }
    }
    if (flash < 0.002) flash = 0;
    if (weather.rain < 0.55) { nextStrike = Math.max(nextStrike, 4); return; }
    nextStrike -= dt;
    if (nextStrike > 0) return;
    nextStrike = (7 + 20 * rngBolt()) / (0.4 + weather.rain);
    strike(ctx, 0.5 + 3.8 * rngBolt());
  }

  /** One lightning stroke `distance` km away: a stutter of flashes now, thunder a little later. */
  function strike(ctx: GameContext, distance: number): void {
    const closeness = clamp01(1 - (distance - 0.5) / 3.8);
    const azimuth = rngBolt() * Math.PI * 2;
    const amp = 0.3 + 0.7 * closeness;
    let t = clock;
    const n = 2 + Math.floor(rngBolt() * 3);
    for (let i = 0; i < n; i++) { pulses.push({ at: t, amp: amp * (i === 0 ? 1 : 0.35 + 0.65 * rngBolt()) }); t += 0.05 + 0.13 * rngBolt(); }
    (sky!.uniforms.uFlashDir.value as THREE.Vector3).set(Math.sin(azimuth), 0, Math.cos(azimuth));
    const thunderDelay = 0.5 + distance * 1.7;             // compressed from the real 3 s / km
    ambience?.thunder(thunderDelay, closeness);
    const payload: LightningEvent = { azimuth, distance: distance * 1000, closeness, thunderDelay };
    ctx.events.emit('lightning', payload);
  }

  /** Push the current atmosphere into lights, sky, fog and renderer. */
  function applyAtmosphere(ctx: GameContext): void {
    const a = computeAtmosphere(atm, ctx.env.timeOfDay, weather, ctx.camera.position.y);
    ctx.env.sunDir.copy(a.lightDir);
    ctx.env.night = a.night;
    sky!.apply(a, weather.overcast, flash, clock);
    // clouds ride the wind
    (sky!.uniforms.uCloudOff.value as THREE.Vector2).copy(cloudOff);
    lighting!.apply(a, flash);
    fog!.color.setRGB(a.fog[0], a.fog[1], a.fog[2]);
    if (flash > 0) fog!.color.lerp(FLASH_FOG, Math.min(0.5, flash * 0.35));
    fog!.density = a.fogDensity;
    // hidden behind the dome; kept as a hint for modules that sample `scene.background` as "the colour of the sky"
    background!.setRGB(a.zenith[0] * 0.7 + a.horizon[0] * 0.3, a.zenith[1] * 0.7 + a.horizon[1] * 0.3, a.zenith[2] * 0.7 + a.horizon[2] * 0.3);
    ctx.renderer.toneMappingExposure = a.exposure;
    ctx.scene.environmentIntensity = a.envI * 0.48;
    // streaks pick up the sky fill by day and the street lamps at night
    const lamp = a.deepNight;
    rainColor[0] = a.fog[0] * 1.35 + a.hemiSky[0] * a.hemiI * 0.10 + 0.085 * lamp + flash * 0.6;
    rainColor[1] = a.fog[1] * 1.35 + a.hemiSky[1] * a.hemiI * 0.10 + 0.070 * lamp + flash * 0.65;
    rainColor[2] = a.fog[2] * 1.35 + a.hemiSky[2] * a.hemiI * 0.10 + 0.055 * lamp + flash * 0.75;
  }

  /** Camera-dependent work, done right before the frame is drawn (the camera rig moves after module updates). */
  function preRender(dt: number, ctx: GameContext): void {
    const cam = ctx.camera;
    cam.updateMatrixWorld();
    lighting!.fitShadow(cam);
    const windSpeed = 2 + 9 * ctx.env.wind;
    rain!.update(dt, cam, weather.rain, ctx.env.windX * windSpeed, ctx.env.windZ * windSpeed, rainColor, viewportH);
    if (envCapture!.update(ctx.renderer, ctx.scene, sky!.envScene, lightSignature(), forceCapture)) forceCapture = false;
  }

  /** what the image-based light depends on, scaled so that a change of 1 in any entry is worth a new capture (array reused) */
  const sig = [0, 0, 0, 0, 0];
  function lightSignature(): number[] {
    sig[0] = atm.sunElev / 1.2; sig[1] = weather.overcast / 0.06; sig[2] = atm.cover / 0.07; sig[3] = atm.isMoon ? 10 : 0; sig[4] = (atm.moonElev / 5) * atm.deepNight;
    return sig;
  }

  const api = {
    /** Jump to a time of day, hours 0..24. */
    setTime(hours: number): void {
      if (!ctxRef || !Number.isFinite(hours)) return;
      ctxRef.env.timeOfDay = ((hours % 24) + 24) % 24;
      forceCapture = true;
      if (sky) applyAtmosphere(ctxRef);
    },
    /** Game hours per real second; 0 freezes the clock. */
    setTimeScale(v: number): void { if (ctxRef && Number.isFinite(v)) ctxRef.env.timeScale = Math.max(0, v); },
    /** Target rain intensity 0..1. Cloud, rain and wet streets follow over a few seconds; pass `true` to jump. */
    setRain(v: number, immediate = false): void {
      if (!ctxRef || !Number.isFinite(v)) return;
      ctxRef.env.rain = clamp01(v);
      if (immediate) { stepWeather(0, ctxRef, true); forceCapture = true; if (sky) applyAtmosphere(ctxRef); }
    },
    /** Force a lightning stroke (normally they come by themselves in heavy rain). `distanceKm` 0.5 (overhead) .. 4.3. */
    lightning(distanceKm = 1.5): void { if (ctxRef && sky) strike(ctxRef, Math.max(0.5, distanceKm)); },
    getState(): EnvironmentState {
      const env = ctxRef!.env;
      return {
        timeOfDay: env.timeOfDay, timeScale: env.timeScale, night: env.night,
        rain: env.rain, rainVisible: weather.rain, overcast: weather.overcast, wetness: env.wetness,
        wind: env.wind, windX: env.windX, windZ: env.windZ,
        sunElevation: atm.sunElev, moonElevation: atm.moonElev, lightIsMoon: atm.isMoon, lightIntensity: atm.lightI,
        exposure: atm.exposure, fogDensity: atm.fogDensity,
        // distance at which the haze has swallowed ~95 % of an object
        visibility: Math.sqrt(3) / Math.max(1e-6, atm.fogDensity),
        shadowRadius: lighting ? lighting.shadowRadius() : 0, flash,
      };
    },
  };

  return {
    name: 'environment',
    api,

    init(ctx: GameContext) {
      ctxRef = ctx;
      const { scene, renderer, quality, env } = ctx;
      env.managed = true;
      env.timeOfDay = Number.isFinite(env.timeOfDay) ? ((env.timeOfDay % 24) + 24) % 24 : 16.5;
      if (!Number.isFinite(env.timeScale)) env.timeScale = 0;
      rngBolt = ctx.rng('environment-lightning');
      windBase = Math.atan2(env.windZ, env.windX);
      // the monsoon blows in from the Arabian Sea (south-west), towards the north-east
      if (!Number.isFinite(windBase)) windBase = Math.atan2(-0.55, 0.83);

      const shadowsOn = quality !== 'low' && renderer.shadowMap.enabled;
      sky = createSky(ctx.rng('environment-sky'), quality === 'low' ? 3 : 5, quality === 'low');
      scene.add(sky.mesh);
      // ?smap=<size> and ?msaa=<samples> override the tier defaults (for profiling)
      const num = (k: string) => { const v = parseInt(ctx.params.get(k) || '', 10); return Number.isFinite(v) ? v : -1; };
      lighting = createLighting(scene, quality, shadowsOn, Math.max(0, num('smap')));
      envCapture = createEnvCapture(renderer);
      rain = createRain(ctx.rng('environment-rain'), quality);
      scene.add(rain.mesh);
      fog = new THREE.FogExp2(0xb8bcc0, 0.0004);
      scene.fog = fog;
      background = new THREE.Color(0xb8bcc0);
      scene.background = background;
      ambience = createAmbience(ctx.listener, ctx.rng('environment-audio'));

      stepWeather(0, ctx, true);
      applyAtmosphere(ctx);
      // Capture the sky for image-based lighting now rather than in the first frame: core compiles every material
      // before the first frame (off the main thread where the browser can), and they must know there is an
      // environment map by then or each one would be compiled a second time.
      try { if (envCapture.update(renderer, scene, sky.envScene, lightSignature(), true)) forceCapture = false; } catch (err) { console.warn('[environment] early sky capture failed', err); }

      if (quality !== 'low') {
        try {
          post = createPost(renderer, quality === 'high', ctx.params.get('envdebug') === 'ao', num('msaa') >= 0 ? num('msaa') : 4);
        } catch (err) {
          console.warn('[environment] post-processing unavailable, falling back to a plain render', err);
          post = null;
        }
      }
      ctx.onResize((w, h, pr) => { viewportH = h * pr; post?.setSize(w, h, pr); });
      const settings = { bloomThreshold: 1.6, bloomStrength: 0.15, overcast: 0, night: 0 };
      ctx.setRender((dt) => {
        preRender(dt, ctx);
        if (post) {
          settings.bloomThreshold = atm.bloomThreshold; settings.bloomStrength = atm.bloomStrength;
          settings.overcast = weather.overcast; settings.night = atm.night;
          post.render(scene, ctx.camera, settings);
        } else {
          renderer.setRenderTarget(null);
          renderer.render(scene, ctx.camera);
        }
      });
    },

    update(dt, ctx) {
      clock += dt;
      const env = ctx.env;
      if (ctx.params.get('debug') === '1') {
        if (ctx.input.justPressed('KeyT')) api.setTime(env.timeOfDay + 1);
        if (ctx.input.justPressed('KeyY')) api.setRain(env.rain > 0.05 ? 0 : 0.9);
      }
      if (env.timeScale > 0) env.timeOfDay = (env.timeOfDay + env.timeScale * dt) % 24;
      stepWeather(dt, ctx, false);
      const drift = 0.0035 + 0.02 * env.wind;
      cloudOff.x -= env.windX * drift * dt; cloudOff.y -= env.windZ * drift * dt;
      stepLightning(dt, ctx);
      applyAtmosphere(ctx);
      ambience?.update(dt, weather.rain, atm.night);
    },

    dispose() {
      if (!ctxRef) return;
      const { scene } = ctxRef;
      ctxRef.setRender(null);
      if (sky) { scene.remove(sky.mesh); sky.dispose(); }
      if (rain) { scene.remove(rain.mesh); rain.dispose(); }
      lighting?.dispose(); envCapture?.dispose(); post?.dispose(); ambience?.dispose();
      if (scene.fog === fog) scene.fog = null;
      if (scene.background === background) scene.background = null;
      scene.environment = null;
      ctxRef.env.managed = false;
    },
  };
}

const FLASH_FOG = new THREE.Color(0.55, 0.6, 0.72);
