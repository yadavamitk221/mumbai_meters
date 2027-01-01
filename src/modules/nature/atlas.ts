// One procedural texture atlas for everything leafy: leaf clumps for each tree species, palm fronds, bark,
// hedge foliage, iron railings and banyan aerial roots. Drawn on a canvas at start-up (no downloads).
import * as THREE from 'three';
import { makeCanvas, rr, type Rng } from './common';

/** uv rectangle: u0, v0 (bottom-left), u1, v1 (top-right) */
export type UVRect = [number, number, number, number];

const G = 4; // atlas is GxG cells
// the atlas is uploaded as a DataTexture (flipY off): canvas row 0 is v = 0, so a cell's "bottom" v is the larger one
const cell = (cx: number, cy: number, w = 1, h = 1, inset = 0.004): UVRect => [cx / G + inset, (cy + h) / G - inset, (cx + w) / G - inset, cy / G + inset];

export const CELLS = {
  banyan: cell(0, 0), peepal: cell(1, 0), gulmohar: cell(2, 0), gulmoharBloom: cell(3, 0),
  raintree: cell(0, 1), ashoka: cell(1, 1), copperpod: cell(2, 1), copperpodBloom: cell(3, 1),
  frondA: cell(0, 2, 2, 0.5), frondB: cell(0, 2.5, 2, 0.5), bark: cell(2, 2, 1, 1, 0.012), palmBark: cell(3, 2, 1, 1, 0.012),
  hedge: cell(0, 3, 1, 1, 0.02), railing: cell(1, 3, 1, 1, 0.0), roots: cell(2, 3), white: cell(3, 3, 1, 1, 0.06),
};
/** u distance from a green cell to its blossom twin */
export const BLOOM_SHIFT = 1 / G;

type Ctx = CanvasRenderingContext2D;
const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
function shade(base: [number, number, number], k: number, rng: Rng, jitter = 14): string {
  const j = (rng() - 0.5) * jitter;
  return rgb(Math.min(255, base[0] * k + j), Math.min(255, base[1] * k + j * 1.2), Math.min(255, base[2] * k + j * 0.6));
}

function leaf(g: Ctx, x: number, y: number, ang: number, len: number, wid: number, fill: string, rib: string, shape: 'oval' | 'heart' | 'lance') {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.beginPath();
  if (shape === 'heart') {
    g.moveTo(0, 0);
    g.bezierCurveTo(-len * 0.12, -wid * 1.25, len * 0.55, -wid * 1.0, len * 0.72, -wid * 0.1);
    g.lineTo(len * 1.12, 0); g.lineTo(len * 0.72, wid * 0.1);
    g.bezierCurveTo(len * 0.55, wid * 1.0, -len * 0.12, wid * 1.25, 0, 0);
  } else if (shape === 'lance') {
    g.moveTo(0, 0);
    g.bezierCurveTo(len * 0.2, -wid, len * 0.45, -wid * 0.5, len * 0.6, -wid * 0.75);
    g.quadraticCurveTo(len * 0.85, -wid * 0.45, len, 0);
    g.quadraticCurveTo(len * 0.85, wid * 0.45, len * 0.6, wid * 0.75);
    g.bezierCurveTo(len * 0.45, wid * 0.5, len * 0.2, wid, 0, 0);
  } else {
    g.moveTo(0, 0);
    g.bezierCurveTo(len * 0.25, -wid, len * 0.8, -wid * 0.8, len, 0);
    g.bezierCurveTo(len * 0.8, wid * 0.8, len * 0.25, wid, 0, 0);
  }
  g.fillStyle = fill; g.fill();
  g.strokeStyle = rib; g.lineWidth = Math.max(0.8, wid * 0.09);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.92, 0); g.stroke();
  g.restore();
}

/** Irregular clump made of sub-blobs; returns a sampler of points inside it (and the blobs themselves). */
function clumpSampler(S: number, rng: Rng, blobs: number, spread: number, blobR: number) {
  const cs: [number, number, number][] = [];
  for (let i = 0; i < blobs; i++) {
    const a = rng() * 6.283, d = Math.sqrt(rng()) * spread * S;
    cs.push([S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, blobR * S * rr(rng, 0.7, 1.15)]);
  }
  const sample = (): [number, number, number] => {
    const c = cs[Math.floor(rng() * cs.length)];
    const a = rng() * 6.283, d = Math.pow(rng(), 0.7) * c[2];
    return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d, a];
  };
  return Object.assign(sample, { blobs: cs });
}

/**
 * The shaded inside of a clump: a ragged dark mass under the leaves. It makes the middle of every clump solid, so a
 * crown reads as a leaf mass (not as lace) and keeps its shape when the texture is minified.
 */
function underMass(g: Ctx, blobs: [number, number, number][], rng: Rng, base: [number, number, number], k: number, fill: number) {
  for (const b of blobs) {
    const n = 9;
    g.fillStyle = shade(base, k * rr(rng, 0.85, 1.1), rng, 6);
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 6.283, r = b[2] * fill * (i === n ? 1 : rr(rng, 0.78, 1.12));
      const x = b[0] + Math.cos(a) * r, y = b[1] + Math.sin(a) * r;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath(); g.fill();
  }
}

function clipCell(g: Ctx, S: number, pad = 10) { g.beginPath(); g.rect(pad, pad, S - pad * 2, S - pad * 2); g.clip(); }

function broadClump(g: Ctx, S: number, rng: Rng, base: [number, number, number], shape: 'oval' | 'heart', len: number, wid: number, count: number, accent?: [number, number, number]) {
  clipCell(g, S);
  const sample = clumpSampler(S, rng, 9, 0.27, 0.2);
  underMass(g, sample.blobs, rng, base, 0.36, 0.7);
  // a few twigs
  g.strokeStyle = rgb(70, 58, 44); g.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const [x, y] = sample();
    g.lineWidth = rr(rng, 2, 4.5);
    g.beginPath(); g.moveTo(S / 2 + rr(rng, -20, 20), S / 2 + rr(rng, -20, 20)); g.quadraticCurveTo((x + S / 2) / 2 + rr(rng, -30, 30), (y + S / 2) / 2 + rr(rng, -30, 30), x, y); g.stroke();
  }
  for (let pass = 0; pass < 3; pass++) {
    const k = [0.5, 0.78, 1.05][pass], n = Math.round(count * [0.4, 0.35, 0.25][pass]);
    for (let i = 0; i < n; i++) {
      const [x, y] = sample();
      const l = len * rr(rng, 0.7, 1.2) * (S / 512), w = wid * rr(rng, 0.8, 1.15) * (S / 512);
      const c = accent && rng() < 0.06 && pass > 0 ? accent : base;
      leaf(g, x, y, rng() * 6.283, l, w, shade(c, k * rr(rng, 0.85, 1.12), rng), shade(c, k * 1.35, rng, 4), shape);
    }
  }
}

/**
 * Bipinnate (feathery) frond: a rachis with pairs of pinnae. Each pinna is one solid tapered blade: the leaflets on
 * it are far smaller than a texel at any distance the texture is seen from, and drawing them (as a comb or as
 * dashes) only gives the alpha test a regular pattern to alias against.
 */
function feather(g: Ctx, x: number, y: number, ang: number, len: number, col: string, rib: string, S: number, rng: Rng) {
  g.save(); g.translate(x, y); g.rotate(ang);
  const sc = S / 512;
  const pairs = 7;
  g.fillStyle = col;
  g.beginPath(); // all the pinnae in one path: one fill per frond
  for (let i = 1; i <= pairs; i++) {
    const t = (i + rr(rng, -0.25, 0.25)) / (pairs + 0.5), px = len * t;
    const pl = len * 0.36 * Math.sin(Math.PI * (0.18 + t * 0.74)) * rr(rng, 0.85, 1.1);
    const w = (4.6 - 1.4 * t) * sc;
    for (const s of [-1, 1]) {
      const fwd = rr(rng, 0.3, 0.6);
      const tx = px + pl * fwd, ty = s * pl;
      const l = Math.hypot(tx - px, ty) || 1, nx = -ty / l, ny = (tx - px) / l;
      const mx = (px + tx) / 2, my = ty / 2;
      g.moveTo(px, 0);
      g.quadraticCurveTo(mx + nx * w * 2, my + ny * w * 2, tx, ty);
      g.quadraticCurveTo(mx - nx * w * 2, my - ny * w * 2, px, 0);
    }
  }
  g.fill('nonzero');
  g.strokeStyle = rib; g.lineCap = 'round'; g.lineWidth = 1.5 * sc;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(len, 0); g.stroke();
  g.restore();
}

function featherClump(g: Ctx, S: number, rng: Rng, base: [number, number, number], fronds: number, len: number) {
  clipCell(g, S);
  const sample = clumpSampler(S, rng, 8, 0.25, 0.17);
  underMass(g, sample.blobs, rng, base, 0.4, 0.78);
  for (let pass = 0; pass < 3; pass++) {
    const k = [0.52, 0.8, 1.08][pass], n = Math.round(fronds * [0.75, 0.5, 0.35][pass]);
    for (let i = 0; i < n; i++) {
      const [x, y] = sample();
      const dx = x - S / 2, dy = y - S / 2;
      const ang = Math.atan2(dy, dx) + rr(rng, -1.1, 1.1);
      const kk = k * rr(rng, 0.88, 1.1);
      feather(g, x - Math.cos(ang) * len * 0.3 * (S / 512), y - Math.sin(ang) * len * 0.3 * (S / 512), ang, len * rr(rng, 0.75, 1.15) * (S / 512), shade(base, kk, rng), shade(base, kk * 0.7, rng, 4), S, rng);
    }
  }
}

function blossoms(g: Ctx, S: number, rng: Rng, cols: [number, number, number][], clusters: number, perCluster: number, size: number) {
  const sample = clumpSampler(S, rng, 9, 0.27, 0.17);
  const sc = S / 512;
  for (let c = 0; c < clusters; c++) {
    const [cx, cy] = sample();
    const cr = rr(rng, 22, 46) * sc;
    for (let i = 0; i < perCluster; i++) {
      const a = rng() * 6.283, d = Math.sqrt(rng()) * cr;
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      const col = cols[Math.floor(rng() * cols.length)];
      const k = rr(rng, 0.72, 1.1), s = size * sc * rr(rng, 0.7, 1.2);
      g.fillStyle = rgb(col[0] * k, col[1] * k, col[2] * k);
      const rot = rng() * 6.283;
      for (let p = 0; p < 5; p++) {
        const pa = rot + (p / 5) * 6.283;
        g.beginPath(); g.ellipse(x + Math.cos(pa) * s * 0.55, y + Math.sin(pa) * s * 0.55, s * 0.55, s * 0.36, pa, 0, 6.283); g.fill();
      }
    }
  }
}

function ashokaClump(g: Ctx, S: number, rng: Rng) {
  clipCell(g, S, 8);
  const sc = S / 512;
  const base: [number, number, number] = [44, 84, 40];
  // hanging leaves in overlapping tiers, all pointing down
  for (let pass = 0; pass < 3; pass++) {
    const k = [0.5, 0.78, 1.05][pass];
    for (let row = 0; row < 7; row++) {
      const y = (20 + row * 60 + rr(rng, -10, 10)) * sc;
      const n = 9 + Math.floor(rng() * 4);
      for (let i = 0; i < n; i++) {
        if (rng() < 0.2) continue;
        const x = (56 + (i + rng() * 0.8) * (400 / n)) * sc + (rng() - 0.5) * 12 * sc;
        const edge = Math.abs(x / S - 0.5) * 2; // 0 centre .. 1 sides
        if (rng() < edge * edge * 0.9) continue;
        const ang = Math.PI / 2 + (x / S - 0.5) * 0.5 + rr(rng, -0.28, 0.28);
        const young = rng() < 0.08 && pass === 2;
        leaf(g, x, y, ang, rr(rng, 78, 112) * sc, rr(rng, 9, 13) * sc, shade(young ? [120, 150, 70] : base, k * rr(rng, 0.85, 1.15), rng), shade(base, k * 1.5, rng, 4), 'lance');
      }
    }
  }
}

function frond(g: Ctx, W: number, H: number, rng: Rng, old: boolean) {
  const sc = H / 256;
  const y0 = H / 2, x0 = 14 * sc, x1 = W - 16 * sc, L = x1 - x0;
  // fewer, broader leaflets than a real frond: a fine regular comb turns into moire when the texture is minified
  const n = 58;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const t = (i + rng() * 0.9) / n;
      const x = x0 + L * t;
      const prof = Math.min(1, 0.35 + t * 2.6) * Math.min(1, 0.25 + (1 - t) * 1.7);
      for (const s of [-1, 1]) {
        if (rng() < (old ? 0.14 : 0.04)) continue;
        const len = 112 * sc * prof * rr(rng, 0.86, 1.08);
        const fwd = rr(rng, 0.42, 0.62) + t * 0.25;
        const tx = x + len * fwd, ty = y0 + s * len * Math.sqrt(Math.max(0.05, 1 - fwd * fwd));
        const wv = 7.6 * sc;
        const k = (pass ? 1.0 : 0.62) * rr(rng, 0.82, 1.12);
        const dry = old && rng() < 0.3;
        const c: [number, number, number] = dry ? [150, 128, 66] : old ? [98, 116, 50] : [72, 112, 44];
        const gr = g.createLinearGradient(x, y0, tx, ty);
        gr.addColorStop(0, rgb(c[0] * k, c[1] * k, c[2] * k));
        gr.addColorStop(1, old ? rgb(168 * k, 140 * k, 70 * k) : rgb(c[0] * k * 1.25, c[1] * k * 1.18, c[2] * k));
        g.fillStyle = gr;
        const px = -(ty - y0), py = tx - x, pl = Math.hypot(px, py) || 1;
        g.beginPath();
        g.moveTo(x - (px / pl) * wv, y0 - (py / pl) * wv * 0.3);
        g.lineTo(tx, ty);
        g.lineTo(x + (px / pl) * wv, y0 + (py / pl) * wv * 0.3);
        g.closePath(); g.fill();
      }
    }
  }
  // rachis
  g.strokeStyle = old ? rgb(150, 136, 80) : rgb(128, 146, 70);
  g.lineCap = 'round';
  for (let i = 0; i < 24; i++) {
    const t0 = i / 24, t1 = (i + 1) / 24;
    g.lineWidth = (8 - t0 * 6.5) * sc;
    g.beginPath(); g.moveTo(x0 + L * t0, y0); g.lineTo(x0 + L * t1, y0); g.stroke();
  }
}

function grain(g: Ctx, S: number, rng: Rng, amt: number) {
  const m = g.getTransform();
  const id = g.getImageData(m.e, m.f, S, S), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rng() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(id, m.e, m.f);
}

function bark(g: Ctx, S: number, rng: Rng) {
  g.fillStyle = rgb(112, 100, 86); g.fillRect(0, 0, S, S);
  // blotches of lighter and darker bark, lichen
  for (let i = 0; i < 160; i++) {
    const x = rng() * S, y = rng() * S, rx = rr(rng, 8, 40), ry = rx * rr(rng, 1.5, 4);
    const l = rr(rng, 70, 150);
    g.fillStyle = rgb(l, l * 0.92, l * (rng() < 0.15 ? 0.95 : 0.8), 0.22);
    for (const ox of [-S, 0, S]) { g.beginPath(); g.ellipse(x + ox, y, rx, ry, 0, 0, 6.283); g.fill(); }
  }
  // vertical fissures
  for (let i = 0; i < 230; i++) {
    let x = rng() * S, y = rng() * S;
    const len = rr(rng, 30, 180);
    g.strokeStyle = rgb(40, 34, 28, rr(rng, 0.25, 0.7)); g.lineWidth = rr(rng, 1, 3.6);
    for (const ox of [-S, 0, S]) {
      let xx = x + ox, yy = y;
      g.beginPath(); g.moveTo(xx, yy);
      for (let s = 0; s < len; s += 12) { xx += (Math.sin(s * 0.13 + i) + (i % 3) - 1) * 1.6; yy += 12; g.lineTo(xx, yy); }
      g.stroke();
    }
  }
  grain(g, S, rng, 30);
}

function palmBark(g: Ctx, S: number, rng: Rng) {
  g.fillStyle = rgb(136, 128, 114); g.fillRect(0, 0, S, S);
  for (let i = 0; i < 700; i++) {
    const x = rng() * S, y = rng() * S;
    g.strokeStyle = rgb(70, 62, 52, rr(rng, 0.1, 0.35)); g.lineWidth = rr(rng, 0.8, 2);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + rr(rng, -3, 3), y + rr(rng, 10, 40)); g.stroke();
  }
  const rings = 9;
  for (let r = 0; r < rings; r++) {
    const y = ((r + 0.5) / rings) * S;
    g.strokeStyle = rgb(60, 54, 46, 0.75); g.lineWidth = rr(rng, 3, 6);
    g.beginPath();
    const ph = rng() * 6.283, amp = rr(rng, 1, 5);
    for (let x = 0; x <= S; x += 16) { const yy = y + Math.sin((x / S) * 6.283 * 2 + ph) * amp; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); }
    g.stroke();
    g.strokeStyle = rgb(172, 164, 148, 0.5); g.lineWidth = 2;
    g.beginPath();
    for (let x = 0; x <= S; x += 16) { const yy = y + 5 + Math.sin((x / S) * 6.283 * 2 + ph) * amp; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); }
    g.stroke();
  }
  grain(g, S, rng, 24);
}

function hedge(g: Ctx, S: number, rng: Rng) {
  g.fillStyle = rgb(30, 48, 24); g.fillRect(0, 0, S, S);
  for (let pass = 0; pass < 3; pass++) {
    const k = [0.55, 0.8, 1.05][pass];
    for (let i = 0; i < 700; i++) {
      const x = rng() * S, y = rng() * S;
      for (const ox of [-S, 0, S]) leaf(g, x + ox, y, rng() * 6.283, rr(rng, 14, 24) * (S / 512), rr(rng, 5, 8) * (S / 512), shade([58, 96, 42], k * rr(rng, 0.8, 1.15), rng), shade([58, 96, 42], k * 1.3, rng, 4), 'oval');
    }
  }
}

function railing(g: Ctx, S: number) {
  // iron railing panel: tiles along u; bottom of the cell = ground
  const bars = 8, sp = S / bars;
  g.fillStyle = rgb(26, 30, 28);
  const top = S * 0.1, bot = S * 0.97;
  for (let i = 0; i < bars; i++) {
    const x = (i + 0.5) * sp;
    g.fillRect(x - S * 0.011, top + S * 0.05, S * 0.022, bot - top - S * 0.05);
    g.beginPath(); g.moveTo(x - S * 0.026, top + S * 0.07); g.lineTo(x, top - S * 0.06); g.lineTo(x + S * 0.026, top + S * 0.07); g.closePath(); g.fill();
  }
  g.fillRect(0, S * 0.22, S, S * 0.03);
  g.fillRect(0, S * 0.86, S, S * 0.035);
  // low stone plinth
  g.fillStyle = rgb(122, 116, 104); g.fillRect(0, S * 0.93, S, S * 0.07);
  g.fillStyle = rgb(90, 86, 78); g.fillRect(0, S * 0.93, S, S * 0.008);
}

function roots(g: Ctx, S: number, rng: Rng) {
  clipCell(g, S, 6);
  for (let i = 0; i < 26; i++) {
    let x = rr(rng, 0.12, 0.88) * S;
    const len = rr(rng, 0.45, 0.98) * S;
    g.strokeStyle = rgb(rr(rng, 84, 120), rr(rng, 70, 96), rr(rng, 52, 72));
    g.lineWidth = rr(rng, 1.4, 4.2) * (S / 512);
    g.beginPath(); g.moveTo(x, 6);
    for (let y = 6; y < len; y += 18) { x += (rng() - 0.5) * 6; g.lineTo(x, y); }
    g.stroke();
  }
}

export interface Atlas { texture: THREE.DataTexture; size: number; /** mean opaque colour of each of the GxG cells (row by row), sRGB 0..255 */ means: [number, number, number][] }

export function buildAtlas(rng: Rng, low: boolean): Atlas {
  const size = low ? 1024 : 2048, S = size / G;
  const [, g] = makeCanvas(size, size, true);
  const at = (cx: number, cy: number, fn: () => void) => { g.save(); g.translate(cx * S, cy * S); fn(); g.restore(); };
  at(0, 0, () => broadClump(g, S, rng, [52, 86, 40], 'oval', 44, 15, 330));
  at(1, 0, () => broadClump(g, S, rng, [82, 122, 52], 'heart', 34, 13, 380, [150, 120, 70]));
  at(2, 0, () => featherClump(g, S, rng, [88, 130, 52], 46, 150));
  at(3, 0, () => { featherClump(g, S, rng, [88, 130, 52], 26, 150); blossoms(g, S, rng, [[214, 48, 22], [232, 78, 26], [196, 34, 20], [240, 104, 36]], 26, 46, 9); });
  at(0, 1, () => featherClump(g, S, rng, [62, 102, 44], 58, 128));
  at(1, 1, () => ashokaClump(g, S, rng));
  at(2, 1, () => featherClump(g, S, rng, [52, 92, 42], 54, 136));
  at(3, 1, () => { featherClump(g, S, rng, [52, 92, 42], 40, 136); blossoms(g, S, rng, [[232, 186, 40], [244, 206, 60], [214, 160, 30], [150, 76, 40]], 22, 38, 6.5); });
  at(0, 2, () => { g.beginPath(); g.rect(0, 2, S * 2, S / 2 - 4); g.clip(); frond(g, S * 2, S / 2, rng, false); });
  at(0, 2.5, () => { g.beginPath(); g.rect(0, 2, S * 2, S / 2 - 4); g.clip(); frond(g, S * 2, S / 2, rng, true); });
  at(2, 2, () => { g.beginPath(); g.rect(0, 0, S, S); g.clip(); bark(g, S, rng); });
  at(3, 2, () => { g.beginPath(); g.rect(0, 0, S, S); g.clip(); palmBark(g, S, rng); });
  at(0, 3, () => { g.beginPath(); g.rect(0, 0, S, S); g.clip(); hedge(g, S, rng); });
  at(1, 3, () => { g.beginPath(); g.rect(0, 0, S, S); g.clip(); railing(g, S); });
  at(2, 3, () => roots(g, S, rng));
  at(3, 3, () => { g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); });

  // Canvas pixels with zero alpha are black, which darkens leaf edges and far-away (mip-mapped) foliage. Give them
  // the mean foliage colour of their cell.
  const d = g.getImageData(0, 0, size, size).data;
  const means: [number, number, number][] = [];
  for (let cy = 0; cy < G; cy++) for (let cx = 0; cx < G; cx++) {
    let r = 0, gg = 0, b = 0, n = 0;
    for (let y = cy * S; y < (cy + 1) * S; y += 2) for (let x = cx * S; x < (cx + 1) * S; x += 2) {
      const i = (y * size + x) * 4;
      if (d[i + 3] > 200) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    }
    means.push(n ? [r / n, gg / n, b / n] : [60, 90, 45]);
    if (!n) continue;
    r /= n; gg /= n; b /= n;
    for (let y = cy * S; y < (cy + 1) * S; y++) for (let x = cx * S; x < (cx + 1) * S; x++) {
      const i = (y * size + x) * 4, a = d[i + 3];
      if (a < 250) { const k = a / 255; d[i] = d[i] * k + r * (1 - k); d[i + 1] = d[i + 1] * k + gg * (1 - k); d[i + 2] = d[i + 2] * k + b * (1 - k); }
    }
  }
  // Mip chain built by hand. A box-filtered alpha channel loses coverage under an alpha test (thin leaves fall below
  // the threshold and crowns dissolve with distance), so every level's alpha is rescaled, cut-out region by cut-out
  // region, until the same fraction of it passes the test as in the full-size image: crowns neither thin out nor
  // thicken as they recede.
  const CUT = 0.42 * 255;
  // cut-out regions in cells: x, y, w, h
  const regions: [number, number, number, number][] = [
    [0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [3, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [2, 1, 1, 1], [3, 1, 1, 1],
    [0, 2, 2, 0.5], [0, 2.5, 2, 0.5], [1, 3, 1, 1], [2, 3, 1, 1],
  ];
  const cover0 = regions.map(([rx, ry, rw, rh]) => {
    let n = 0, c = 0;
    for (let y = ry * S; y < (ry + rh) * S; y += 2) for (let x = rx * S; x < (rx + rw) * S; x += 2) { n++; if (d[(y * size + x) * 4 + 3] >= CUT) c++; }
    return c / n;
  });
  const scaleOf = regions.map(() => 1);
  const hist = new Uint32Array(256);
  const mips: { data: Uint8Array; width: number; height: number }[] = [{ data: new Uint8Array(d.buffer), width: size, height: size }];
  let prev = mips[0].data, w = size, exact = new Float32Array(0);
  for (let level = 1; w > 1; level++) {
    const nw = w >> 1, next = new Uint8Array(nw * nw * 4), nextA = new Float32Array(nw * nw);
    for (let y = 0; y < nw; y++) for (let x = 0; x < nw; x++) {
      const o = (y * nw + x) * 4, i0 = (y * 2 * w + x * 2) * 4, i1 = i0 + 4, i2 = i0 + w * 4, i3 = i2 + 4;
      next[o] = (prev[i0] + prev[i1] + prev[i2] + prev[i3]) >> 2;
      next[o + 1] = (prev[i0 + 1] + prev[i1 + 1] + prev[i2 + 1] + prev[i3 + 1]) >> 2;
      next[o + 2] = (prev[i0 + 2] + prev[i1 + 2] + prev[i2 + 2] + prev[i3 + 2]) >> 2;
      // the un-scaled alpha is what the next level is filtered from, so the scaling does not compound
      const a = exact.length ? (exact[y * 2 * w + x * 2] + exact[y * 2 * w + x * 2 + 1] + exact[(y * 2 + 1) * w + x * 2] + exact[(y * 2 + 1) * w + x * 2 + 1]) / 4
        : (prev[i0 + 3] + prev[i1 + 3] + prev[i2 + 3] + prev[i3 + 3]) / 4;
      nextA[y * nw + x] = a;
      next[o + 3] = a + 0.5;
    }
    const cs = nw / G; // cell size in texels at this level
    regions.forEach(([rx, ry, rw, rh], ri) => {
      const x0 = Math.round(rx * cs), y0 = Math.round(ry * cs), x1 = Math.round((rx + rw) * cs), y1 = Math.round((ry + rh) * cs);
      const n = (x1 - x0) * (y1 - y0);
      if (n >= 64) {
        // the alpha value that the wanted fraction of this region's texels exceed becomes the new threshold
        hist.fill(0);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[Math.min(255, nextA[y * nw + x] | 0)]++;
        let acc = 0, t = 255;
        const want = cover0[ri] * n;
        for (; t > 1; t--) { acc += hist[t]; if (acc >= want) break; }
        scaleOf[ri] = Math.min(6, Math.max(1, CUT / (t + 0.5)));
      }
      const k = scaleOf[ri];
      if (k === 1) return;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) next[(y * nw + x) * 4 + 3] = Math.min(255, nextA[y * nw + x] * k + 0.5);
    });
    mips.push({ data: next, width: nw, height: nw });
    prev = next; exact = nextA; w = nw;
  }
  const texture = new THREE.DataTexture(mips[0].data, size, size, THREE.RGBAFormat);
  texture.mipmaps = mips as any;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = low ? 2 : 4;
  texture.needsUpdate = true;
  texture.name = 'nature-atlas';
  return { texture, size, means };
}
