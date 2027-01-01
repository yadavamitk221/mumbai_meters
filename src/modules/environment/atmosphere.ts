// Sun / moon ephemeris and the colour model of the Mumbai sky.
// Everything here is plain math (no three.js objects are created per frame): `computeAtmosphere` fills one
// reusable `Atmosphere` record from the time of day and the weather, and the rest of the module reads it.
import * as THREE from 'three';

export type RGB = [number, number, number];

const DEG = Math.PI / 180;
/** Mumbai: 18.93°N. */
const LAT = 19 * DEG;
/** Local clock time of solar noon (IST runs ~40 min ahead of Mumbai's sun). Gives sunrise 06:30, sunset 18:30. */
const SOLAR_NOON = 12.5;
/** Sun declination: an equinox sun rises due east over the harbour and sets due west over Back Bay. */
const SUN_DECL = -1.5 * DEG;
/** A full moon: it transits ~11.7 h after the sun, so it climbs out of the east as the sun goes down in the west. */
const MOON_LAG_H = 11.7;
/** A southerly track keeps it at a height where it is actually seen from the street (culminates ~55° up). */
const MOON_DECL = -16 * DEG;

/** Direction towards a body on the celestial sphere. World: +X east, +Y up, +Z south. */
function celestial(out: THREE.Vector3, hourAngle: number, decl: number): THREE.Vector3 {
  const sl = Math.sin(LAT), cl = Math.cos(LAT), sd = Math.sin(decl), cd = Math.cos(decl);
  const east = -cd * Math.sin(hourAngle);
  const north = cl * sd - sl * cd * Math.cos(hourAngle);
  const up = sl * sd + cl * cd * Math.cos(hourAngle);
  return out.set(east, up, -north).normalize();
}

export function sunDirection(out: THREE.Vector3, hours: number): THREE.Vector3 {
  return celestial(out, (hours - SOLAR_NOON) * 15 * DEG, SUN_DECL);
}

export function moonDirection(out: THREE.Vector3, hours: number): THREE.Vector3 {
  return celestial(out, (hours - SOLAR_NOON - MOON_LAG_H) * 15 * DEG, MOON_DECL);
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** One row of the sky palette, keyed on sun elevation in degrees. All colours are linear, scene-referred. */
interface Key {
  e: number;
  /** sky straight up */
  zenith: RGB;
  /** hazy horizon away from the sun (also the base fog colour) */
  horizon: RGB;
  /** horizon on the sun's side */
  glow: RGB;
  /** how far the glow wraps round the horizon, 0..1 */
  glowAmt: number;
  /** direct sunlight colour and intensity */
  sun: RGB;
  sunI: number;
  /** hemisphere (sky fill) intensity and image-based light intensity */
  hemiI: number;
  envI: number;
  exposure: number;
}

// Mumbai air is humid and dusty: the horizon is always a warm milky grey, the zenith a washed blue, and the sun
// turns orange well before it reaches the sea.
const KEYS: Key[] = [
  { e: -18, zenith: [0.0050, 0.0075, 0.0190], horizon: [0.016, 0.017, 0.027], glow: [0.016, 0.017, 0.027], glowAmt: 0.0, sun: [1.0, 0.45, 0.2], sunI: 0, hemiI: 0.30, envI: 1.0, exposure: 1.32 },
  { e: -12, zenith: [0.011, 0.019, 0.056], horizon: [0.032, 0.036, 0.075], glow: [0.095, 0.060, 0.078], glowAmt: 0.55, sun: [1.0, 0.45, 0.2], sunI: 0, hemiI: 0.29, envI: 1.0, exposure: 1.30 },
  { e: -6, zenith: [0.032, 0.056, 0.160], horizon: [0.110, 0.115, 0.210], glow: [0.500, 0.220, 0.140], glowAmt: 0.75, sun: [1.0, 0.45, 0.2], sunI: 0, hemiI: 0.27, envI: 1.0, exposure: 1.24 },
  { e: -2, zenith: [0.062, 0.098, 0.240], horizon: [0.260, 0.215, 0.265], glow: [0.950, 0.360, 0.130], glowAmt: 0.9, sun: [1.0, 0.42, 0.18], sunI: 0.0, hemiI: 0.34, envI: 1.0, exposure: 1.17 },
  { e: 0, zenith: [0.085, 0.132, 0.300], horizon: [0.360, 0.280, 0.290], glow: [1.250, 0.430, 0.130], glowAmt: 1.0, sun: [1.0, 0.44, 0.19], sunI: 0.75, hemiI: 0.40, envI: 1.0, exposure: 1.12 },
  { e: 3, zenith: [0.102, 0.165, 0.350], horizon: [0.430, 0.345, 0.310], glow: [1.200, 0.540, 0.180], glowAmt: 1.0, sun: [1.0, 0.58, 0.29], sunI: 1.9, hemiI: 0.46, envI: 1.0, exposure: 1.08 },
  { e: 8, zenith: [0.108, 0.185, 0.400], horizon: [0.475, 0.420, 0.365], glow: [1.150, 0.640, 0.240], glowAmt: 1.0, sun: [1.0, 0.74, 0.47], sunI: 2.7, hemiI: 0.52, envI: 1.0, exposure: 1.03 },
  { e: 16, zenith: [0.104, 0.200, 0.450], horizon: [0.500, 0.490, 0.455], glow: [1.000, 0.700, 0.360], glowAmt: 0.9, sun: [1.0, 0.86, 0.68], sunI: 3.1, hemiI: 0.56, envI: 1.0, exposure: 1.0 },
  { e: 32, zenith: [0.098, 0.212, 0.500], horizon: [0.500, 0.520, 0.530], glow: [0.660, 0.640, 0.580], glowAmt: 0.5, sun: [1.0, 0.93, 0.81], sunI: 3.3, hemiI: 0.56, envI: 1.0, exposure: 0.95 },
  { e: 72, zenith: [0.092, 0.212, 0.520], horizon: [0.500, 0.530, 0.550], glow: [0.620, 0.620, 0.600], glowAmt: 0.4, sun: [1.0, 0.955, 0.87], sunI: 3.4, hemiI: 0.56, envI: 1.0, exposure: 0.82 },
];

/** Everything the renderer side needs to know about the current light. Reused every frame. */
export interface Atmosphere {
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  /** sun elevation in degrees */
  sunElev: number;
  moonElev: number;
  /** 0 day → 1 night */
  night: number;
  /** 1 once the sky is fully dark (stars, city glow) */
  deepNight: number;
  zenith: RGB; horizon: RGB; glow: RGB; glowAmt: number;
  fog: RGB;
  /** sodium city glow added near the horizon */
  city: RGB;
  cloudLit: RGB; cloudShade: RGB;
  /** 0..1 cloud cover */
  cover: number;
  sunDisc: RGB; moonDisc: RGB;
  stars: number;
  /** main directional light: direction, colour, intensity; `isMoon` tells which body is driving it */
  lightDir: THREE.Vector3; lightColor: RGB; lightI: number; isMoon: boolean;
  /** how dark and how sharp the cast shadows are: 1 under a clear sky, down to ~0.4 and blurred under monsoon cloud */
  shadowK: number;
  hemiSky: RGB; hemiGround: RGB; hemiI: number;
  envI: number;
  exposure: number;
  fogDensity: number;
  bloomThreshold: number; bloomStrength: number;
}

export function createAtmosphere(): Atmosphere {
  const z = (): RGB => [0, 0, 0];
  return {
    sunDir: new THREE.Vector3(0, 1, 0), moonDir: new THREE.Vector3(0, -1, 0), sunElev: 45, moonElev: -45, night: 0, deepNight: 0,
    zenith: z(), horizon: z(), glow: z(), glowAmt: 0, fog: z(), city: z(), cloudLit: z(), cloudShade: z(), cover: 0.3,
    sunDisc: z(), moonDisc: z(), stars: 0, lightDir: new THREE.Vector3(0, 1, 0), lightColor: z(), lightI: 1, isMoon: false, shadowK: 1,
    hemiSky: z(), hemiGround: z(), hemiI: 1, envI: 1, exposure: 1, fogDensity: 0.0004, bloomThreshold: 1.6, bloomStrength: 0.15,
  };
}

const mix3 = (out: RGB, a: RGB, b: RGB, t: number): RGB => { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; return out; };
const set3 = (out: RGB, r: number, g: number, b: number): RGB => { out[0] = r; out[1] = g; out[2] = b; return out; };
const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const tmpA: RGB = [0, 0, 0], tmpB: RGB = [0, 0, 0];

export interface Weather {
  /** 0 clear → 1 solid monsoon overcast */
  overcast: number;
  /** visible rain intensity 0..1 */
  rain: number;
  /** fair-weather cloud cover 0..1 */
  fairCover: number;
}

/**
 * @param hours    time of day 0..24
 * @param weather  smoothed weather state
 * @param camHeight camera height in metres (the haze layer thins out seen from above)
 */
export function computeAtmosphere(a: Atmosphere, hours: number, weather: Weather, camHeight: number): Atmosphere {
  sunDirection(a.sunDir, hours);
  moonDirection(a.moonDir, hours);
  const e = Math.asin(THREE.MathUtils.clamp(a.sunDir.y, -1, 1)) / DEG;
  const me = Math.asin(THREE.MathUtils.clamp(a.moonDir.y, -1, 1)) / DEG;
  a.sunElev = e; a.moonElev = me;
  const evening = a.sunDir.x < 0 ? 1 : 0; // the sun is in the west: richer colours than the cleaner morning air

  // palette lookup
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
  const k0 = KEYS[i], k1 = KEYS[i + 1];
  const t = smoothstep(0, 1, clamp01((e - k0.e) / (k1.e - k0.e)));
  mix3(a.zenith, k0.zenith, k1.zenith, t);
  mix3(a.horizon, k0.horizon, k1.horizon, t);
  mix3(a.glow, k0.glow, k1.glow, t);
  a.glowAmt = lerp(k0.glowAmt, k1.glowAmt, t);
  const sunCol = mix3(tmpA, k0.sun, k1.sun, t);
  let sunI = lerp(k0.sunI, k1.sunI, t);
  let hemiI = lerp(k0.hemiI, k1.hemiI, t);
  a.envI = lerp(k0.envI, k1.envI, t);
  a.exposure = lerp(k0.exposure, k1.exposure, t);
  if (!evening) {
    // dawn: paler, pinker, less fiery than the evening
    const dawn = smoothstep(14, 2, e) * smoothstep(-14, -4, e);
    a.glow[0] = lerp(a.glow[0], a.glow[0] * 0.86 + 0.04, dawn);
    a.glow[1] = lerp(a.glow[1], a.glow[1] * 1.08 + 0.03, dawn);
    a.glow[2] = lerp(a.glow[2], a.glow[2] * 1.5 + 0.05, dawn);
  }

  const o = clamp01(weather.overcast);
  a.night = clamp01(smoothstep(8, -6, e) + o * 0.22 * smoothstep(-6, 10, e));
  a.deepNight = smoothstep(-5, -15, e);
  const dayLum = lum(a.horizon) / 0.525; // 1 at noon, falls through dusk: scales everything "overcast grey"

  // ---- weather: monsoon overcast turns the sky into a flat grey lid
  if (o > 0) {
    const g = 0.36 * dayLum;
    set3(tmpB, g * 0.93, g * 0.98, g * 1.04);
    mix3(a.horizon, a.horizon, tmpB, o * 0.93);
    set3(tmpB, g * 0.70, g * 0.75, g * 0.82);
    mix3(a.zenith, a.zenith, tmpB, o * 0.95);
    set3(tmpB, g * 1.05, g * 1.02, g * 1.0);
    mix3(a.glow, a.glow, tmpB, o * 0.9);
    a.glowAmt *= 1 - o * 0.7;
    // under a rain cloud nearly all the light is diffuse: a trace of directional light is left to model the forms,
    // the rest comes from the whole sky (so the fill loses much less than the sun does)
    sunI *= 1 - o * 0.955;
    hemiI *= 1 - o * 0.17;
    a.exposure *= 1 + o * 0.16; // the eye (and any camera) opens up under cloud: a wet noon is grey, not dusk
  }

  // ---- night: sodium glow of the city under the haze
  const dn = a.deepNight;
  set3(a.city, 0.074 * dn, 0.045 * dn, 0.025 * dn);
  if (o > 0) { // low cloud lights up orange from below
    a.zenith[0] += 0.030 * dn * o; a.zenith[1] += 0.019 * dn * o; a.zenith[2] += 0.012 * dn * o;
    a.horizon[0] += 0.020 * dn * o; a.horizon[1] += 0.012 * dn * o; a.horizon[2] += 0.007 * dn * o;
  }

  // ---- fog / aerial haze: horizon colour warmed a little towards the sun glow, plus the city glow at night
  const warm = (0.10 + 0.16 * smoothstep(20, 2, e) * smoothstep(-8, 0, e)) * a.glowAmt * (1 - o);
  mix3(a.fog, a.horizon, a.glow, warm);
  const cg = 0.42 * (1 - 0.35 * o);
  a.fog[0] += a.city[0] * cg; a.fog[1] += a.city[1] * cg; a.fog[2] += a.city[2] * cg;
  const altitude = smoothstep(60, 1300, camHeight);
  const base = lerp(0.00040, 0.00021, altitude);
  // evening and night air is thicker; rain closes visibility right down
  a.fogDensity = base * (1 + 0.25 * smoothstep(20, 0, e)) * (1 + o * 1.1 + weather.rain * 2.3 * lerp(1, 0.45, altitude));

  // ---- clouds
  a.cover = clamp01(lerp(weather.fairCover, 1.0, smoothstep(0.0, 0.85, o)));
  const sunUp = smoothstep(-4, 6, e);
  // lit side: sunlight on top of sky fill. shade side: the sky fill only
  // clouds take a deeper colour from a low sun than the ground does (longer path through the haze)
  const cl = sunI * 0.17;
  set3(a.cloudLit,
    a.horizon[0] * 0.45 + sunCol[0] * cl + a.glow[0] * 0.30 * a.glowAmt * (1 - sunUp * 0.6),
    a.horizon[1] * 0.45 + Math.pow(sunCol[1], 1.5) * cl + a.glow[1] * 0.30 * a.glowAmt * (1 - sunUp * 0.6),
    a.horizon[2] * 0.45 + Math.pow(sunCol[2], 1.5) * cl + a.glow[2] * 0.30 * a.glowAmt * (1 - sunUp * 0.6));
  set3(a.cloudShade,
    lerp(a.zenith[0], a.horizon[0], 0.55) * 0.62, lerp(a.zenith[1], a.horizon[1], 0.55) * 0.64, lerp(a.zenith[2], a.horizon[2], 0.55) * 0.70);
  if (o > 0) {
    const g = 0.36 * dayLum;
    set3(tmpB, g * 0.98, g * 1.0, g * 1.03); mix3(a.cloudLit, a.cloudLit, tmpB, o);
    set3(tmpB, g * 0.50, g * 0.53, g * 0.58); mix3(a.cloudShade, a.cloudShade, tmpB, o);
  }
  // clouds over the city at night are lit from below
  a.cloudLit[0] += 0.026 * dn; a.cloudLit[1] += 0.017 * dn; a.cloudLit[2] += 0.011 * dn;
  a.cloudShade[0] += 0.011 * dn; a.cloudShade[1] += 0.008 * dn; a.cloudShade[2] += 0.006 * dn;

  // ---- sun and moon discs (HDR so the bloom pass picks them up)
  const low = smoothstep(14, 0, e);
  const discI = lerp(34, 5.5, low) * (1 - o) * smoothstep(-1.6, -0.2, e);
  set3(a.sunDisc, sunCol[0] * discI, sunCol[1] * discI * lerp(1, 0.78, low), sunCol[2] * discI * lerp(1, 0.55, low));
  const moonUp = smoothstep(-2, 5, me);
  const moonVis = moonUp * smoothstep(3, -8, e) * (1 - o * 0.97);
  set3(a.moonDisc, 1.5 * moonVis, 1.45 * moonVis, 1.3 * moonVis);
  a.stars = dn * (1 - o) * 0.9;

  // ---- main light: sun by day, moon at night; the hand-over happens while both are dark
  const sunLight = sunI * smoothstep(-1.5, 2.5, e);
  const moonLight = 0.34 * moonUp * (0.45 + 0.55 * smoothstep(4, 30, me)) * smoothstep(-4.5, -11, e) * (1 - o * 0.92);
  if (sunLight > 0.0005 || moonLight <= 0) {
    a.isMoon = false;
    a.lightDir.copy(a.sunDir);
    set3(a.lightColor, sunCol[0], sunCol[1], sunCol[2]);
    a.lightI = sunLight;
  } else {
    a.isMoon = true;
    a.lightDir.copy(a.moonDir);
    set3(a.lightColor, 0.56, 0.68, 1.0);
    a.lightI = moonLight;
  }
  a.shadowK = 1 - 0.6 * o;
  // never let the light graze the ground: shadows would stretch to infinity
  if (a.lightDir.y < 0.075) { a.lightDir.y = 0.075; a.lightDir.normalize(); }

  // ---- hemisphere fill. Sky colour from the dome, ground colour from sunlit streets / sodium lamps at night
  const hz = 0.45;
  set3(a.hemiSky, lerp(a.zenith[0], a.horizon[0], hz), lerp(a.zenith[1], a.horizon[1], hz), lerp(a.zenith[2], a.horizon[2], hz));
  const hs = 1 / Math.max(0.05, Math.max(a.hemiSky[0], a.hemiSky[1], a.hemiSky[2]));
  a.hemiSky[0] *= hs; a.hemiSky[1] *= hs; a.hemiSky[2] *= hs;
  // pull the fill towards neutral so shadows are cool, not blue
  mix3(a.hemiSky, a.hemiSky, set3(tmpB, 1.0, 0.97, 0.92), 0.5);
  const bounce = clamp01(sunLight / 3.4);
  set3(a.hemiGround,
    lerp(0.30, 0.46, bounce) * lerp(1, sunCol[0], 0.6), lerp(0.29, 0.40, bounce) * lerp(1, sunCol[1], 0.6), lerp(0.30, 0.33, bounce) * lerp(1, sunCol[2], 0.6));
  if (dn > 0) {
    // night: cool sky-glow from above, warm lamp light bouncing up from the streets
    mix3(a.hemiSky, a.hemiSky, set3(tmpB, 0.62, 0.66, 0.86), dn);
    mix3(a.hemiGround, a.hemiGround, set3(tmpB, 0.66, 0.52, 0.38), dn);
  }
  a.hemiI = hemiI;

  // ---- post
  a.bloomThreshold = lerp(1.75, 1.0, smoothstep(0.25, 0.9, a.night));
  a.bloomStrength = lerp(0.16, 0.34, smoothstep(0.25, 0.9, a.night)) * (1 + weather.rain * 0.35);
  return a;
}
