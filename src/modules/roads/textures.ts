// Procedural textures (drawn on canvases) and the texture arrays used by the single surface material.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';

type Rng = () => number;
export type Rect = readonly [number, number, number, number];

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

/** Tileable fBm value noise, three independent channels. Used for large-scale variation, wear and puddles. */
export function makeMacroNoise(rng: Rng, size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const acc = new Float32Array(size * size);
  for (let ch = 0; ch < 3; ch++) {
    acc.fill(0);
    let amp = 1, tot = 0;
    for (const cells of [4, 8, 16, 32, 64]) {
      const lat = new Float32Array(cells * cells);
      for (let i = 0; i < lat.length; i++) lat[i] = rng();
      const s = cells / size;
      for (let y = 0; y < size; y++) {
        const fy = y * s, y0 = Math.floor(fy), ty = fy - y0, wy = ty * ty * (3 - 2 * ty);
        const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const fx = x * s, x0 = Math.floor(fx), tx = fx - x0, wx = tx * tx * (3 - 2 * tx);
          const c0 = x0 % cells, c1 = (x0 + 1) % cells;
          const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * wx;
          const b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * wx;
          acc[y * size + x] += (a + (b - a) * wy) * amp;
        }
      }
      tot += amp; amp *= 0.55;
    }
    // stretch to use the full range
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < acc.length; i++) { const v = acc[i] / tot; if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < acc.length; i++) data[i * 4 + ch] = Math.round(((acc[i] / tot - lo) / (hi - lo)) * 255);
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function speckle(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, w: number, h: number, n: number, colors: string[], maxR = 2, alpha = 0.25) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha * (0.3 + rng() * 0.7);
    g.fillStyle = colors[(rng() * colors.length) | 0];
    const r = 0.4 + rng() * maxR;
    g.fillRect(x + rng() * w, y + rng() * h, r, r * (0.5 + rng()));
  }
  g.globalAlpha = 1;
}

function streaks(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, w: number, h: number, n: number, color: string, alpha = 0.2, vertical = true) {
  g.fillStyle = color;
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha * rng();
    if (vertical) g.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 2, h * (0.1 + rng() * 0.5));
    else g.fillRect(x + rng() * w, y + rng() * h, w * (0.1 + rng() * 0.5), 1 + rng() * 2);
  }
  g.globalAlpha = 1;
}

/** Rectangles (u0, v0, u1, v1) of the props atlas layer. Columns repeat vertically. */
const AS = 1024;
const col = (x0: number, x1: number): Rect => [(x0 + 3) / AS, 0, (x1 - 3) / AS, 1];
const blk = (x0: number, y0: number, x1: number, y1: number): Rect => [(x0 + 2) / AS, (y0 + 2) / AS, (x1 - 2) / AS, (y1 - 2) / AS];
export const ATLAS = {
  kerbPaint: col(0, 64),
  kerbPlain: col(64, 128),
  speed: col(128, 192),
  rail: col(192, 224),
  steel: col(224, 256),
  darkPole: col(256, 288),
  yellow: col(288, 320),
  railing: col(320, 352),
  concrete: col(352, 416),
  lampLens: col(416, 448),
  black: col(448, 480),
  bin: col(480, 512),
  barricade: blk(512, 0, 1024, 256),
  shelterBack: blk(512, 256, 1024, 512),
  shelterRoof: blk(512, 512, 768, 640),
  bench: blk(768, 512, 1024, 640),
  busSign: blk(512, 640, 640, 768),
  backplate: blk(640, 640, 768, 768),
  binFront: blk(768, 640, 896, 768),
  bollard: blk(896, 640, 1024, 1024),
  wood: blk(512, 768, 640, 1024),
  mast: blk(640, 768, 768, 1024),
  blue: blk(768, 768, 896, 1024),
} as const;

export function drawPropsAtlas(rng: Rng): HTMLCanvasElement {
  const [c, g] = canvas(AS, AS);
  g.fillStyle = '#777'; g.fillRect(0, 0, AS, AS);
  const fillCol = (x0: number, x1: number, color: string) => { g.fillStyle = color; g.fillRect(x0, 0, x1 - x0, AS); };

  // painted kerb: alternating yellow / black blocks, chipped and grimy (u: 0 = bottom of the face, 1 = back of the top)
  for (let b = 0; b < 4; b++) {
    const y = b * 256;
    g.fillStyle = b % 2 ? '#1b1b1c' : '#d8ab19';
    g.fillRect(0, y, 64, 256);
    // chipped paint showing concrete
    speckle(g, rng, 0, y, 64, 256, 260, ['#8d8a82', '#a09c92', '#6f6c66'], 5, 0.55);
    g.fillStyle = '#3a3936'; g.globalAlpha = 0.9; g.fillRect(0, y, 64, 3); g.globalAlpha = 1; // joint
  }
  { const gr = g.createLinearGradient(0, 0, 64, 0); gr.addColorStop(0, 'rgba(40,34,26,0.75)'); gr.addColorStop(0.35, 'rgba(40,34,26,0.18)'); gr.addColorStop(1, 'rgba(40,34,26,0.1)'); g.fillStyle = gr; g.fillRect(0, 0, 64, AS); }
  streaks(g, rng, 0, 0, 64, AS, 60, '#2a241c', 0.3, false);

  // plain concrete kerb stones
  fillCol(64, 128, '#8f8c85');
  speckle(g, rng, 64, 0, 64, AS, 1500, ['#7a776f', '#a5a29a', '#6a675f', '#b0ada4'], 3, 0.5);
  for (let b = 0; b < 4; b++) { g.fillStyle = '#4a4843'; g.fillRect(64, b * 256, 64, 3); }
  { const gr = g.createLinearGradient(64, 0, 128, 0); gr.addColorStop(0, 'rgba(40,34,26,0.7)'); gr.addColorStop(0.4, 'rgba(40,34,26,0.12)'); gr.addColorStop(1, 'rgba(40,34,26,0.05)'); g.fillStyle = gr; g.fillRect(64, 0, 64, AS); }

  // speed breaker: black / yellow diagonal bands
  fillCol(128, 192, '#222224');
  g.save(); g.beginPath(); g.rect(128, 0, 64, AS); g.clip();
  g.fillStyle = '#c9a11c';
  for (let y = -128; y < AS + 128; y += 256) { g.beginPath(); g.moveTo(128, y); g.lineTo(192, y + 64); g.lineTo(192, y + 192); g.lineTo(128, y + 128); g.closePath(); g.fill(); }
  g.restore();
  speckle(g, rng, 128, 0, 64, AS, 1200, ['#55524c', '#3b3a38', '#77746c'], 4, 0.5);

  // rail: rusty web, polished head (u: 0 = foot, 1 = running surface)
  { const gr = g.createLinearGradient(192, 0, 224, 0); gr.addColorStop(0, '#4a3326'); gr.addColorStop(0.6, '#5b3d2b'); gr.addColorStop(0.8, '#8d8f94'); gr.addColorStop(1, '#b9bcc2'); g.fillStyle = gr; g.fillRect(192, 0, 32, AS); }
  speckle(g, rng, 192, 0, 20, AS, 500, ['#3a261b', '#6d4a33'], 2, 0.5);

  // galvanised steel
  fillCol(224, 256, '#8c9095');
  streaks(g, rng, 224, 0, 32, AS, 80, '#5f6266', 0.35);
  streaks(g, rng, 224, 0, 32, AS, 40, '#b4b8bc', 0.25);
  speckle(g, rng, 224, 700, 32, 324, 200, ['#6a4a35', '#54504a'], 3, 0.35);

  // dark painted pole (deep green-black), dusty towards the bottom
  fillCol(256, 288, '#23302b');
  streaks(g, rng, 256, 0, 32, AS, 60, '#11160f', 0.4);
  speckle(g, rng, 256, 0, 32, AS, 300, ['#5a5a50', '#74654f'], 2, 0.3);

  // yellow barricade tube
  fillCol(288, 320, '#d1a319');
  speckle(g, rng, 288, 0, 32, AS, 500, ['#7c6a3a', '#6b6b6b', '#3c3a35'], 3, 0.4);

  // railing paint (pale grey-blue, rust blooms)
  fillCol(320, 352, '#9aa3a6');
  speckle(g, rng, 320, 0, 32, AS, 500, ['#7b4f35', '#6b7174', '#c1c7c9'], 3, 0.45);

  // concrete
  fillCol(352, 416, '#9a968d');
  speckle(g, rng, 352, 0, 64, AS, 2500, ['#827e76', '#aeaaa0', '#6f6c65', '#b8b4aa'], 3, 0.5);
  streaks(g, rng, 352, 0, 64, AS, 50, '#4f4a42', 0.25);

  // lamp lens
  fillCol(416, 448, '#e9e4d2');
  // black plastic / signal housing
  fillCol(448, 480, '#161718');
  speckle(g, rng, 448, 0, 32, AS, 300, ['#3a3a38', '#55524c'], 2, 0.3);
  // bin green
  fillCol(480, 512, '#2f6b43');
  streaks(g, rng, 480, 0, 32, AS, 50, '#1c3f28', 0.4);
  speckle(g, rng, 480, 0, 32, AS, 300, ['#6f6a55', '#1d2a20'], 3, 0.35);

  // police barricade panel
  g.fillStyle = '#d6a81b'; g.fillRect(512, 0, 512, 256);
  g.fillStyle = '#1d1d1f'; g.fillRect(512, 0, 512, 26); g.fillRect(512, 230, 512, 26);
  g.font = 'bold 92px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#20242c'; g.fillText('POLICE', 768, 100);
  g.font = 'bold 44px Arial, Helvetica, sans-serif'; g.fillText('TRAFFIC  CONTROL', 768, 188);
  speckle(g, rng, 512, 0, 512, 256, 1500, ['#8b7a45', '#5b5b5b', '#efe2b0'], 4, 0.35);
  streaks(g, rng, 512, 0, 512, 256, 60, '#4c4026', 0.3);

  // bus shelter back panel: cream board with a route strip
  g.fillStyle = '#d9d2bd'; g.fillRect(512, 256, 512, 256);
  g.fillStyle = '#a3231c'; g.fillRect(512, 256, 512, 54);
  g.fillStyle = '#f1ead6'; g.font = 'bold 40px Arial, Helvetica, sans-serif'; g.fillText('BUS STOP', 768, 284);
  g.strokeStyle = '#4a5560'; g.lineWidth = 3;
  for (let r = 0; r < 4; r++) {
    const y = 340 + r * 42;
    g.beginPath(); g.moveTo(540, y); g.lineTo(996, y); g.stroke();
    for (let k = 0; k < 9; k++) { g.fillStyle = k % 3 ? '#4a5560' : '#a3231c'; g.beginPath(); g.arc(550 + k * 54, y, 6, 0, 7); g.fill(); g.fillStyle = '#6b6f73'; g.fillRect(540 + k * 54, y + 10, 30 + rng() * 14, 4); }
  }
  speckle(g, rng, 512, 256, 512, 256, 1200, ['#8f8770', '#6e6958', '#f3efe3'], 4, 0.3);
  streaks(g, rng, 512, 256, 512, 256, 70, '#57503f', 0.25);

  // shelter roof (faded red sheet)
  g.fillStyle = '#9b2f27'; g.fillRect(512, 512, 256, 128);
  for (let x = 512; x < 768; x += 16) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 512, 3, 128); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + 6, 512, 3, 128); }
  speckle(g, rng, 512, 512, 256, 128, 700, ['#6a5a50', '#c9b8a8', '#55302a'], 4, 0.35);
  // bench (brushed steel slats)
  g.fillStyle = '#8f9498'; g.fillRect(768, 512, 256, 128);
  for (let y = 512; y < 640; y += 21) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(768, y, 256, 3); }
  speckle(g, rng, 768, 512, 256, 128, 500, ['#5f6468', '#b9bec2'], 3, 0.3);

  // bus stop flag
  g.fillStyle = '#e4dfd0'; g.fillRect(512, 640, 128, 128);
  g.fillStyle = '#a3231c'; g.beginPath(); g.arc(576, 692, 44, 0, 7); g.fill();
  g.fillStyle = '#f3efe3'; g.font = 'bold 34px Arial, Helvetica, sans-serif'; g.fillText('BUS', 576, 694);
  g.fillStyle = '#2b2b2b'; g.font = 'bold 18px Arial, Helvetica, sans-serif'; g.fillText('STOP', 576, 752);
  speckle(g, rng, 512, 640, 128, 128, 200, ['#8f8770', '#6e6958'], 3, 0.3);

  // signal backplate: black with a yellow border
  g.fillStyle = '#c7a21d'; g.fillRect(640, 640, 128, 128);
  g.fillStyle = '#121314'; g.fillRect(650, 650, 108, 108);
  speckle(g, rng, 640, 640, 128, 128, 200, ['#4a4a46', '#6b6453'], 3, 0.3);

  // litter bin front
  g.fillStyle = '#2f6b43'; g.fillRect(768, 640, 128, 128);
  g.fillStyle = '#e9e5d6'; g.font = 'bold 26px Arial, Helvetica, sans-serif'; g.fillText('USE ME', 832, 690);
  g.fillStyle = '#18251c'; g.fillRect(790, 652, 84, 14);
  speckle(g, rng, 768, 640, 128, 128, 300, ['#1c3f28', '#6f6a55', '#8b8b7a'], 3, 0.35);
  streaks(g, rng, 768, 640, 128, 128, 30, '#16301e', 0.4);

  // bollard: concrete with black / yellow bands near the top (v up = towards y 640)
  g.fillStyle = '#9a968d'; g.fillRect(896, 640, 128, 384);
  for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? '#1d1d1f' : '#d0a41c'; g.fillRect(896, 650 + k * 34, 128, 34); }
  speckle(g, rng, 896, 640, 128, 384, 900, ['#827e76', '#6f6c65', '#b8b4aa'], 4, 0.45);
  streaks(g, rng, 896, 800, 128, 224, 30, '#3f3a32', 0.35);

  // sleeper / weathered wood-concrete
  g.fillStyle = '#6e685f'; g.fillRect(512, 768, 128, 256);
  streaks(g, rng, 512, 768, 128, 256, 90, '#3f3a33', 0.4);
  speckle(g, rng, 512, 768, 128, 256, 500, ['#8b857b', '#4d4841'], 3, 0.4);
  // overhead-line mast (grey steel with rust)
  g.fillStyle = '#7d8388'; g.fillRect(640, 768, 128, 256);
  streaks(g, rng, 640, 768, 128, 256, 60, '#55493f', 0.35);
  speckle(g, rng, 640, 768, 128, 256, 400, ['#7a4f35', '#9ba1a6'], 3, 0.4);
  // sign-post blue
  g.fillStyle = '#1f4f96'; g.fillRect(768, 768, 128, 256);
  speckle(g, rng, 768, 768, 128, 256, 300, ['#173a6e', '#6a7f9f'], 3, 0.3);
  return c;
}

/** Ballast with concrete sleepers, drawn over the gravel photo. u across the bed (3.6 m), v along (2.6 m, four sleepers). */
export function drawTrack(rng: Rng, gravel: CanvasImageSource, size: number): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  g.drawImage(gravel, 0, 0, size, size);
  g.fillStyle = 'rgba(122,96,70,0.42)'; g.fillRect(0, 0, size, size); // rust-brown ballast
  g.fillStyle = 'rgba(20,16,12,0.25)'; g.fillRect(size * 0.26, 0, size * 0.48, size); // oily between the rails
  const k = size / 1024;
  for (let s = 0; s < 4; s++) {
    const y = (s * 256 + 80) * k;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(140 * k, y + 6 * k, 744 * k, 96 * k);
    g.fillStyle = '#8b877d'; g.fillRect(140 * k, y, 744 * k, 92 * k);
    speckle(g, rng, 140 * k, y, 744 * k, 92 * k, 500, ['#6d6960', '#a19d92', '#5a4a3b'], 4 * k, 0.5);
    g.fillStyle = 'rgba(60,40,25,0.55)';
    g.fillRect(282 * k, y, 56 * k, 92 * k); g.fillRect(686 * k, y, 56 * k, 92 * k); // rust under the rails
  }
  return c;
}

// ---------------------------------------------------------------------------------------------- decal atlas

const DS = 2048;
const dr = (x: number, y: number, w: number, h: number, pad = 3): Rect => [(x + pad) / DS, (y + pad) / DS, (x + w - pad) / DS, (y + h - pad) / DS];
/** Decal atlas rectangles. Images are painted as seen by a driver: top of the cell is the far end. */
export const DECAL = {
  white: dr(0, 0, 64, 64, 12),
  line: dr(64, 0, 64, 1024),
  dash: dr(128, 0, 64, 512),
  zebra: dr(192, 0, 128, 512),
  stop: dr(128, 512, 192, 512, 4),
  arrowS: dr(320, 0, 192, 768),
  arrowL: dr(512, 0, 192, 768),
  arrowR: dr(704, 0, 192, 768),
  arrowSL: dr(896, 0, 192, 768),
  arrowSR: dr(1088, 0, 192, 768),
  dust: dr(1280, 0, 128, 1024, 2),
  skid: dr(1408, 0, 128, 1024),
  tar: dr(1536, 0, 128, 1024),
  wheel: dr(1664, 0, 128, 256),
  manhole: dr(0, 1024, 256, 256),
  manholeSq: dr(256, 1024, 256, 256),
  grate: dr(512, 1024, 256, 256),
  oil1: dr(768, 1024, 256, 256),
  oil2: dr(1024, 1024, 256, 256),
  blob: dr(1280, 1024, 256, 256),
  pothole1: dr(1536, 1024, 256, 256),
  pothole2: dr(1792, 1024, 256, 256),
  patch1: dr(0, 1280, 384, 384),
  patch2: dr(384, 1280, 384, 384),
  patch3: dr(768, 1280, 384, 384),
  crack1: dr(1152, 1280, 384, 384),
  crack2: dr(1536, 1280, 384, 384),
  crack3: dr(0, 1664, 384, 384),
  busBox: dr(384, 1664, 512, 384),
  trench: dr(896, 1664, 256, 384),
  puddleMud: dr(1152, 1664, 384, 384),
  litter: dr(1536, 1664, 384, 384),
} as const;

function blob(g: CanvasRenderingContext2D, rng: Rng, cx: number, cy: number, r: number, color: string, alpha: number, lobes = 9, jitter = 0.35) {
  // irregular soft shape built from overlapping radial gradients
  for (let i = 0; i < lobes; i++) {
    const a = rng() * Math.PI * 2, d = rng() * r * jitter, rr = r * (0.45 + rng() * 0.55);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const gr = g.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = alpha;
    g.fillStyle = gr;
    g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  g.globalAlpha = 1;
}

function wearPaint(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, w: number, h: number, amount: number) {
  // chips and scuffs cut out of paint
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.globalCompositeOperation = 'destination-out';
  const n = Math.round((w * h) / 90 * amount);
  for (let i = 0; i < n; i++) {
    g.globalAlpha = 0.25 + rng() * 0.6;
    const r = 0.6 + rng() * rng() * 7;
    g.beginPath(); g.ellipse(x + rng() * w, y + rng() * h, r, r * (0.4 + rng() * 1.6), rng() * 3, 0, 7); g.fill();
  }
  // tyre scuff streaks along the direction of travel
  for (let i = 0; i < n / 14; i++) {
    g.globalAlpha = 0.12 + rng() * 0.25;
    g.fillRect(x + rng() * w, y + rng() * h, 2 + rng() * 5, h * (0.05 + rng() * 0.3));
  }
  g.restore();
}

function crackPath(g: CanvasRenderingContext2D, rng: Rng, x: number, y: number, ang: number, len: number, width: number, depth: number) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  let px = x, py = y;
  const steps = Math.ceil(len / 9);
  for (let i = 0; i < steps; i++) {
    ang += (rng() - 0.5) * 0.9;
    const nx = px + Math.cos(ang) * 9, ny = py + Math.sin(ang) * 9;
    g.lineWidth = width * (0.5 + rng() * 0.8) * (1 - i / steps * 0.6);
    g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
    if (depth > 0 && rng() < 0.16) crackPath(g, rng, nx, ny, ang + (rng() < 0.5 ? 1 : -1) * (0.5 + rng() * 0.8), len * 0.45, width * 0.7, depth - 1);
    px = nx; py = ny;
  }
}

export function drawDecalAtlas(rng: Rng): HTMLCanvasElement {
  const [c, g] = canvas(DS, DS);
  g.clearRect(0, 0, DS, DS);
  const paint = '#f2f0e8';

  // solid paint
  g.fillStyle = paint; g.fillRect(0, 0, 64, 64);

  // continuous line (soft chipped edges)
  g.fillStyle = paint; g.fillRect(64 + 8, 0, 48, 1024);
  wearPaint(g, rng, 64, 0, 64, 1024, 0.55);

  // lane dash with ragged ends
  g.fillStyle = paint; g.fillRect(128 + 8, 14, 48, 484);
  wearPaint(g, rng, 128, 0, 64, 512, 0.8);

  // zebra bar
  g.fillStyle = paint; g.fillRect(192 + 6, 6, 116, 500);
  wearPaint(g, rng, 192, 0, 128, 512, 1.0);

  // stop line piece
  g.fillStyle = paint; g.fillRect(128 + 4, 512 + 4, 184, 504);
  wearPaint(g, rng, 128, 512, 192, 512, 0.7);

  // arrows (pointing up = direction of travel)
  const arrow = (x: number, kind: 'S' | 'L' | 'R' | 'SL' | 'SR') => {
    g.save(); g.translate(x + 96, 0);
    g.fillStyle = paint;
    const shaft = (x0: number, y0: number, y1: number, w = 26) => g.fillRect(x0 - w / 2, y0, w, y1 - y0);
    const head = (hx: number, hy: number, ang: number, s = 1) => {
      g.save(); g.translate(hx, hy); g.rotate(ang);
      g.beginPath(); g.moveTo(0, -120 * s); g.lineTo(52 * s, 40 * s); g.lineTo(-52 * s, 40 * s); g.closePath(); g.fill();
      g.restore();
    };
    const turn = (dir: number) => {
      // curved branch to one side
      g.lineWidth = 26; g.strokeStyle = paint; g.lineCap = 'butt';
      g.beginPath(); g.moveTo(0, 520); g.quadraticCurveTo(0, 330, dir * 44, 300); g.stroke();
      head(dir * 44, 300, dir * Math.PI / 2 * 0.86, 0.8);
    };
    if (kind === 'S' || kind === 'SL' || kind === 'SR') { shaft(0, 170, 750); head(0, 140, 0); }
    else shaft(0, 500, 750);
    if (kind === 'L' || kind === 'SL') turn(-1);
    if (kind === 'R' || kind === 'SR') turn(1);
    g.restore();
    wearPaint(g, rng, x, 0, 192, 768, 0.75);
  };
  arrow(320, 'S'); arrow(512, 'L'); arrow(704, 'R'); arrow(896, 'SL'); arrow(1088, 'SR');

  // gutter dust: sandy band, dense at the kerb (left), fading towards the lane
  {
    const x = 1280, w = 128, h = 1024;
    const gr = g.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, 'rgba(150,132,104,0.85)'); gr.addColorStop(0.35, 'rgba(140,124,99,0.45)'); gr.addColorStop(1, 'rgba(130,116,94,0)');
    g.fillStyle = gr; g.fillRect(x, 0, w, h);
    g.save(); g.beginPath(); g.rect(x, 0, w, h); g.clip();
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 260; i++) { g.globalAlpha = 0.2 + rng() * 0.5; const r = 6 + rng() * 26; g.beginPath(); g.ellipse(x + 20 + rng() * w, rng() * h, r * 0.6, r * (1 + rng() * 2), 0, 0, 7); g.fill(); }
    g.restore();
    for (let i = 0; i < 500; i++) { // leaves, bits of paper
      const t = rng();
      g.globalAlpha = 0.5 + rng() * 0.4;
      g.fillStyle = ['#6b5a3c', '#8a7a52', '#4f4a3a', '#b9b3a2', '#7d6a45'][(rng() * 5) | 0];
      g.fillRect(x + 2 + t * t * (w - 8), rng() * h, 2 + rng() * 4, 2 + rng() * 3);
    }
    g.globalAlpha = 1;
  }

  // skid marks
  for (let k = 0; k < 2; k++) {
    const x = 1408 + 26 + k * 62;
    const gr = g.createLinearGradient(0, 0, 0, 1024);
    gr.addColorStop(0, 'rgba(12,12,13,0)'); gr.addColorStop(0.25, 'rgba(12,12,13,0.75)'); gr.addColorStop(0.8, 'rgba(12,12,13,0.5)'); gr.addColorStop(1, 'rgba(12,12,13,0)');
    g.fillStyle = gr; g.fillRect(x, 0, 16, 1024);
  }
  wearPaint(g, rng, 1408, 0, 128, 1024, 0.5);

  // tar-sealed crack (black wiggly band)
  g.strokeStyle = 'rgba(14,14,15,0.92)'; g.lineWidth = 15; g.lineCap = 'round';
  g.beginPath(); g.moveTo(1600, 10);
  for (let y = 10; y <= 1014; y += 40) g.lineTo(1600 + Math.sin(y * 0.013) * 22 + (rng() - 0.5) * 14, y);
  g.stroke();

  // single wheel-track shadow (soft dark band)
  { const gr = g.createLinearGradient(1664, 0, 1792, 0); gr.addColorStop(0, 'rgba(10,10,11,0)'); gr.addColorStop(0.5, 'rgba(10,10,11,0.8)'); gr.addColorStop(1, 'rgba(10,10,11,0)'); g.fillStyle = gr; g.fillRect(1664, 0, 128, 256); }

  // round manhole cover
  {
    const cx = 128, cy = 1152;
    blob(g, rng, cx, cy, 124, 'rgba(20,18,16,0.55)', 0.5, 6, 0.1);
    g.fillStyle = '#6d6a63'; g.beginPath(); g.arc(cx, cy, 112, 0, 7); g.fill(); // concrete collar
    g.fillStyle = '#3b3630'; g.beginPath(); g.arc(cx, cy, 92, 0, 7); g.fill();
    g.fillStyle = '#4e463d'; g.beginPath(); g.arc(cx, cy, 86, 0, 7); g.fill();
    g.strokeStyle = '#2a2622'; g.lineWidth = 5;
    for (let r = 20; r < 86; r += 22) { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); }
    for (let a = 0; a < 12; a++) { g.beginPath(); g.moveTo(cx + Math.cos(a * Math.PI / 6) * 20, cy + Math.sin(a * Math.PI / 6) * 20); g.lineTo(cx + Math.cos(a * Math.PI / 6) * 84, cy + Math.sin(a * Math.PI / 6) * 84); g.stroke(); }
    speckle(g, rng, cx - 90, cy - 90, 180, 180, 500, ['#6b5a45', '#2a2622', '#7a7468'], 4, 0.4);
  }
  // square cover (concrete slab with lifting holes)
  {
    const x = 256 + 26, y = 1024 + 26, s = 204;
    g.fillStyle = 'rgba(20,18,16,0.5)'; g.fillRect(x - 10, y - 10, s + 20, s + 20);
    g.fillStyle = '#85817a'; g.fillRect(x, y, s, s);
    g.strokeStyle = '#3a3732'; g.lineWidth = 6; g.strokeRect(x + 3, y + 3, s - 6, s - 6);
    g.beginPath(); g.moveTo(x + s / 2, y); g.lineTo(x + s / 2, y + s); g.stroke();
    g.fillStyle = '#24211e';
    for (const [hx, hy] of [[0.25, 0.3], [0.25, 0.7], [0.75, 0.3], [0.75, 0.7]]) g.fillRect(x + s * hx - 12, y + s * hy - 5, 24, 10);
    speckle(g, rng, x, y, s, s, 800, ['#6b675f', '#a09c92', '#5a5045'], 4, 0.45);
  }
  // storm drain grate
  {
    const x = 512 + 30, y = 1024 + 58, w = 196, h = 140;
    g.fillStyle = '#6d6a63'; g.fillRect(x - 14, y - 14, w + 28, h + 28);
    g.fillStyle = '#121110'; g.fillRect(x, y, w, h);
    g.fillStyle = '#4a433b';
    for (let k = 0; k < 9; k++) g.fillRect(x + 6 + k * 21.5, y, 11, h);
    g.fillRect(x, y + h / 2 - 6, w, 12);
    speckle(g, rng, x - 14, y - 14, w + 28, h + 28, 500, ['#6b5a45', '#8a8474'], 4, 0.4);
  }
  // oil stains
  for (const x of [768, 1024]) {
    blob(g, rng, x + 128, 1152, 84, 'rgba(8,8,10,0.9)', 0.5, 12, 0.5);
    for (let i = 0; i < 26; i++) blob(g, rng, x + 40 + rng() * 176, 1064 + rng() * 176, 6 + rng() * 14, 'rgba(6,6,8,0.9)', 0.6, 1, 0);
  }
  // big soft dark blob (junction tyre polish)
  { const gr = g.createRadialGradient(1408, 1152, 0, 1408, 1152, 124); gr.addColorStop(0, 'rgba(12,12,13,0.85)'); gr.addColorStop(0.55, 'rgba(12,12,13,0.45)'); gr.addColorStop(1, 'rgba(12,12,13,0)'); g.fillStyle = gr; g.fillRect(1280, 1024, 256, 256); }

  // potholes: broken edge, exposed gravel base, shadowed rim on the far side
  for (const x of [1536, 1792]) {
    const cx = x + 128, cy = 1152;
    blob(g, rng, cx, cy, 112, 'rgba(25,22,19,0.9)', 0.55, 10, 0.3);
    g.save();
    g.beginPath();
    const n = 14;
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, r = 58 + rng() * 26; const px = cx + Math.cos(a) * r * 1.1, py = cy + Math.sin(a) * r * 0.8; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
    g.closePath(); g.clip();
    g.fillStyle = '#6f6455'; g.fillRect(x, 1024, 256, 256);
    speckle(g, rng, x, 1024, 256, 256, 2200, ['#8f8470', '#4d453a', '#a59a84', '#3a342c'], 6, 0.8);
    const gr = g.createLinearGradient(0, cy - 80, 0, cy + 40); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.15)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x, 1024, 256, 256);
    g.restore();
  }

  // repair patches: squarish fresh (dark) or old (pale) asphalt with a tar-sealed outline
  const patch = (x: number, y: number, dark: boolean) => {
    const s = 384, m = 36;
    g.save();
    g.beginPath();
    const pts: [number, number][] = [[m + rng() * 20, m + rng() * 20], [s - m - rng() * 20, m + rng() * 24], [s - m - rng() * 24, s - m - rng() * 20], [m + rng() * 24, s - m - rng() * 24]];
    pts.forEach((p, i) => (i ? g.lineTo(x + p[0], y + p[1]) : g.moveTo(x + p[0], y + p[1])));
    g.closePath();
    g.fillStyle = dark ? 'rgba(16,16,18,0.62)' : 'rgba(150,146,138,0.36)';
    g.fill();
    g.strokeStyle = 'rgba(10,10,11,0.85)'; g.lineWidth = 7 + rng() * 5; g.lineJoin = 'round'; g.stroke();
    g.clip();
    speckle(g, rng, x, y, s, s, 1600, dark ? ['#050505', '#2a2a2c'] : ['#b4b0a6', '#55524d'], 5, 0.3);
    g.restore();
  };
  patch(0, 1280, true); patch(384, 1280, false); patch(768, 1280, true);

  // cracks
  for (const [x, y] of [[1152, 1280], [1536, 1280], [0, 1664]] as [number, number][]) {
    g.save(); g.beginPath(); g.rect(x + 6, y + 6, 372, 372); g.clip();
    g.strokeStyle = 'rgba(8,8,9,0.9)';
    for (let k = 0; k < 3; k++) crackPath(g, rng, x + 60 + rng() * 260, y + 30 + rng() * 60, Math.PI / 2 + (rng() - 0.5) * 0.8, 300, 4.5, 2);
    g.restore();
  }

  // yellow bus-stop box with hatching
  {
    const x = 384, y = 1664, w = 512, h = 384;
    g.strokeStyle = '#d9b21f'; g.lineWidth = 16; g.strokeRect(x + 14, y + 14, w - 28, h - 28);
    g.save(); g.beginPath(); g.rect(x + 22, y + 22, w - 44, h - 44); g.clip();
    g.lineWidth = 12;
    for (let k = -h; k < w; k += 90) { g.beginPath(); g.moveTo(x + k, y + h); g.lineTo(x + k + h, y); g.stroke(); }
    g.restore();
    wearPaint(g, rng, x, y, w, h, 0.9);
  }
  // utility trench scar: a long dark strip with rough edges
  {
    const x = 896, y = 1664;
    g.fillStyle = 'rgba(18,18,20,0.6)';
    g.beginPath(); g.moveTo(x + 70, y + 6);
    for (let yy = 6; yy <= 378; yy += 20) g.lineTo(x + 180 + (rng() - 0.5) * 14, y + yy);
    for (let yy = 378; yy >= 6; yy -= 20) g.lineTo(x + 76 + (rng() - 0.5) * 14, y + yy);
    g.closePath(); g.fill();
    speckle(g, rng, x + 70, y, 116, 384, 700, ['#050505', '#3a3a3c', '#5a564f'], 5, 0.3);
  }
  // muddy / sandy spill
  blob(g, rng, 1152 + 192, 1664 + 192, 150, 'rgba(128,108,80,0.8)', 0.4, 14, 0.5);
  speckle(g, rng, 1152 + 60, 1664 + 60, 264, 264, 500, ['#8d7a58', '#6b5c43'], 5, 0.35);
  // scattered litter
  for (let i = 0; i < 90; i++) {
    g.save();
    g.translate(1536 + 30 + rng() * 324, 1664 + 30 + rng() * 324); g.rotate(rng() * 6);
    g.globalAlpha = 0.75 + rng() * 0.25;
    g.fillStyle = ['#d8d4c8', '#8a7a52', '#5f6f86', '#b8b0a0', '#6b5a3c', '#a3553f', '#3f6a4a'][(rng() * 7) | 0];
    const s = 3 + rng() * 9;
    g.fillRect(-s / 2, -s / 3, s, s * (0.4 + rng() * 0.6));
    g.restore();
  }
  return c;
}

export function makeGlowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.22)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------------------------- texture arrays

export const TEX = { asphaltNew: 0, asphaltOld: 1, paver: 2, checker: 3, ground: 4, gravel: 5, concrete: 6, atlas: 7, track: 8 } as const;
export const NOR = { asphalt: 0, paver: 1, ground: 2 } as const;

export interface SurfaceTextures { albedo: THREE.DataArrayTexture; normal: THREE.DataArrayTexture; atlasCanvas: HTMLCanvasElement }

export async function loadSurfaceTextures(ctx: GameContext, rng: Rng): Promise<SurfaceTextures> {
  const size = ctx.quality === 'low' ? 512 : 1024;
  const files = ['clean_asphalt_diff', 'asphalt_02_diff', 'brick_pavement_03_diff', 'checkered_pavement_tiles_diff', 'dirty_concrete_diff', 'gravel_stones_diff', 'concrete_floor_worn_001_diff',
    'asphalt_02_nor_gl', 'brick_pavement_03_nor_gl', 'dirty_concrete_nor_gl'];
  const load = (f: string) => new Promise<HTMLImageElement | null>((res) => {
    const im = new Image();
    // decode() does the JPEG decoding off the main thread; drawing an undecoded image would do it here, synchronously
    im.onload = () => { if (im.decode) im.decode().then(() => res(im), () => res(im)); else res(im); };
    im.onerror = () => { console.warn(`[roads] texture ${f} failed to load`); res(null); };
    im.src = ctx.asset(`roads/${f}.jpg`);
  });
  const imgs = await Promise.all(files.map(load));
  const [cv, g] = canvas(size, size);
  const fallback = ['#3b3b3d', '#55554f', '#7d766c', '#6a5f52', '#a09a8e', '#3a3a3a', '#6a6a68'];
  const pixels = (img: CanvasImageSource | null, fill: string): Uint8ClampedArray => {
    if (img) g.drawImage(img, 0, 0, size, size);
    else { g.fillStyle = fill; g.fillRect(0, 0, size, size); }
    return g.getImageData(0, 0, size, size).data;
  };
  const nA = 9, nN = 3;
  const alb = new Uint8Array(size * size * 4 * nA);
  for (let i = 0; i < 7; i++) alb.set(pixels(imgs[i], fallback[i]), i * size * size * 4);
  const atlasCanvas = drawPropsAtlas(rng);
  alb.set(pixels(atlasCanvas, '#777'), TEX.atlas * size * size * 4);
  const gravelCv = canvas(size, size);
  if (imgs[5]) gravelCv[1].drawImage(imgs[5], 0, 0, size, size); else { gravelCv[1].fillStyle = '#3a3a3a'; gravelCv[1].fillRect(0, 0, size, size); }
  alb.set(pixels(drawTrack(rng, gravelCv[0], size), '#555'), TEX.track * size * size * 4);
  const nor = new Uint8Array(size * size * 4 * nN);
  for (let i = 0; i < nN; i++) nor.set(pixels(imgs[7 + i], '#8080ff'), i * size * size * 4);

  const aniso = Math.min(ctx.quality === 'low' ? 2 : 8, ctx.renderer.capabilities.getMaxAnisotropy());
  const mk = (data: Uint8Array, depth: number, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(data, size, size, depth);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    return t;
  };
  return { albedo: mk(alb, nA, true), normal: mk(nor, nN, false), atlasCanvas };
}
