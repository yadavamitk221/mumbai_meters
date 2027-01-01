// The facade tile library. Each tile is one bay wide and one storey tall and is painted on a canvas at start-up.
// Tiles are stacked into two texture arrays (albedo+tint mask, and glass/glow/height/roughness).
import * as THREE from 'three';
import { Painter, type Mat } from './painter';

type Ctx = CanvasRenderingContext2D;
type Draw = (P: Painter) => void;

interface Def { name: string; w: number; h: number; draw: Draw }
const upper: Def[] = [], ground: Def[] = [];
/** layer index by tile name in the upper-storey set (also used for blank walls and parapets) */
export const T: Record<string, number> = {};
/** layer index by tile name in the ground-floor set (painted at twice the resolution on high quality) */
export const TG: Record<string, number> = {};
/** where: 'u' upper storeys, 'g' ground floor, 'b' both */
function def(name: string, w: number, h: number, draw: Draw, where: 'u' | 'g' | 'b' = 'u') {
  if (where !== 'g') { T[name] = upper.length; upper.push({ name, w, h, draw }); }
  if (where !== 'u') { TG[name] = ground.length; ground.push({ name, w, h, draw }); }
}

const G = (v: number) => `rgb(${v},${v},${v})`;
const GA = (v: number, a: number) => `rgba(${v},${v},${v},${a})`;
void GA;
// tintable wall surfaces are drawn in light grey and multiplied by the building colour in the shader
const WALL: Mat = { c: G(200), t: 1, h: 0.5, r: 0.93 };
const TRIM: Mat = { c: G(222), t: 1, h: 0.72, r: 0.9 };
const TRIMLO: Mat = { c: G(212), t: 1, h: 0.62, r: 0.9 };
const GROOVE: Mat = { c: G(150), t: 1, h: 0.36, r: 0.95 };
const DARKWALL: Mat = { c: G(170), t: 1, h: 0.5, r: 0.95 };
const VOID: Mat = { c: '#141516', h: 0.12, r: 0.95 };
const GLASS: Mat = { c: '#26313a', g: 1, h: 0.26, r: 0.06 };
const CONC: Mat = { c: '#9b978e', h: 0.55, r: 0.95 };
const STEEL: Mat = { c: '#6f7378', h: 0.5, r: 0.5 };

const rectPath = (x: number, y: number, w: number, h: number) => (c: Ctx) => c.rect(x, y, w, h);
/** opening with an arched head. arch: 0 flat, 1 semicircle, 0.35 segmental, 2 pointed */
const archPath = (x: number, y: number, w: number, h: number, arch: number) => (c: Ctx) => {
  if (!arch) { c.rect(x, y, w, h); return; }
  const r = w / 2;
  if (arch === 2) {
    const rise = Math.min(h * 0.45, w * 0.8), sy = y + h - rise;
    c.moveTo(x, y); c.lineTo(x, sy);
    c.quadraticCurveTo(x + w * 0.08, y + h - rise * 0.25, x + r, y + h);
    c.quadraticCurveTo(x + w * 0.92, y + h - rise * 0.25, x + w, sy);
    c.lineTo(x + w, y); c.closePath();
  } else {
    const rise = r * arch, sy = y + h - rise;
    c.moveTo(x, y); c.lineTo(x, sy);
    c.ellipse(x + r, sy, r, rise, 0, Math.PI, 0, true);
    c.lineTo(x + w, y); c.closePath();
  }
};

// ------------------------------------------------------------------------------------------ wall surfaces

function plaster(P: Painter, m: Mat = WALL, rough = 1) {
  P.rect(0, 0, P.W, P.H, m);
  P.speckle(0, 0, P.W, P.H, 260 * rough, 0.045, 0.04);
  for (let i = 0; i < 7; i++) P.blotch(P.rnd() * P.W, P.rnd() * P.H, 0.3 + P.rnd() * 0.7, P.rnd() < 0.6 ? '0,0,0' : '255,255,255', 0.05 * rough);
}

function stone(P: Painter, course = 0.42, blockW = 0.8, rough = 1) {
  P.rect(0, 0, P.W, P.H, WALL);
  const rows = Math.round(P.H / course), ch = P.H / rows, nb = Math.max(2, Math.round(P.W / blockW)), bw = P.W / nb;
  const jm: Mat = { c: G(138), t: 1, h: 0.38, r: 0.95 };
  for (let r = 0; r < rows; r++) {
    const y = r * ch, off = P.rnd() * bw;
    const cuts: number[] = [];
    for (let b = 0; b < nb; b++) cuts.push(off + b * bw + (P.rnd() - 0.5) * bw * 0.45);
    for (let b = 0; b < nb; b++) {
      const x0 = cuts[b], x1 = b + 1 < nb ? cuts[b + 1] : cuts[0] + P.W;
      const v = P.rnd(), warm = P.rnd();
      for (const sh of [0, -P.W]) {
        const x = x0 + sh, w = x1 - x0;
        if (x + w < 0 || x > P.W) continue;
        P.tone(x, y, w, ch, v < 0.5 ? `rgba(0,0,0,${(v * 0.26 * rough).toFixed(3)})` : `rgba(255,255,255,${((v - 0.5) * 0.24 * rough).toFixed(3)})`);
        if (warm < 0.3) P.tone(x, y, w, ch, `rgba(130,95,45,${(0.04 + warm * 0.25).toFixed(3)})`);
        else if (warm > 0.85) P.tone(x, y, w, ch, 'rgba(70,80,90,0.08)');
        // pillowed face: light on the upper edge, shade along the lower one
        P.gradV(x, y + ch - 0.07, w, 0.07, 'rgba(255,255,255,0)', 'rgba(255,255,255,0.10)');
        P.gradV(x, y, w, 0.08, 'rgba(0,0,0,0.16)', 'rgba(0,0,0,0)');
        P.rect(x - 0.008, y, 0.016, ch, jm);
      }
    }
    P.rect(0, y - 0.008, P.W, 0.016, jm);
  }
  P.rect(0, P.H - 0.008, P.W, 0.008, jm);
  P.speckle(0, 0, P.W, P.H, 520 * rough, 0.055, 0.03);
  for (let i = 0; i < 5; i++) P.blotch(P.rnd() * P.W, P.rnd() * P.H, 0.3 + P.rnd() * 0.5, '0,0,0', 0.07);
}

function concrete(P: Painter, m: Mat = WALL) {
  P.rect(0, 0, P.W, P.H, m);
  for (let y = 0.6; y < P.H; y += 0.6) P.tone(0, y, P.W, 0.012, 'rgba(0,0,0,0.12)');
  P.speckle(0, 0, P.W, P.H, 380, 0.05, 0.035);
  for (let i = 0; i < 6; i++) P.blotch(P.rnd() * P.W, P.rnd() * P.H, 0.4 + P.rnd() * 0.6, '0,0,0', 0.06);
}

function corrugated(P: Painter, m: Mat = WALL, pitch = 0.125) {
  P.rect(0, 0, P.W, P.H, m);
  const n = Math.round(P.W / pitch), p = P.W / n;
  for (let i = 0; i < n; i++) {
    P.gradH(i * p, 0, p * 0.5, P.H, 'rgba(0,0,0,0.22)', 'rgba(255,255,255,0.10)');
    P.gradH(i * p + p * 0.5, 0, p * 0.5, P.H, 'rgba(255,255,255,0.10)', 'rgba(0,0,0,0.22)');
  }
  for (let y = P.H / 2; y < P.H; y += P.H / 2) { P.tone(0, y - 0.02, P.W, 0.02, 'rgba(0,0,0,0.3)'); P.drips(0, P.W, y - 0.02, 0.8, 14, 0.25, '96,50,22'); }
  for (let i = 0; i < 6; i++) P.blotch(P.rnd() * P.W, P.rnd() * P.H, 0.2 + P.rnd() * 0.5, '110,58,26', 0.22);
  P.speckle(0, 0, P.W, P.H, 200, 0.06, 0.03);
}

function brickPatch(P: Painter, x: number, y: number, w: number, h: number) {
  const pts: [number, number][] = [];
  for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2, r = 0.32 + P.rnd() * 0.2; pts.push([x + w / 2 + Math.cos(a) * w * r, y + h / 2 + Math.sin(a) * h * r]); }
  const shape = (c: Ctx) => { c.moveTo(pts[0][0], pts[0][1]); for (const q of pts) c.lineTo(q[0], q[1]); c.closePath(); };
  P.clip(shape, () => {
    P.rect(x, y, w, h, { c: '#7d5646', h: 0.4, r: 0.95 });
    for (let r = 0, yy = y; yy < y + h; yy += 0.075, r++) {
      P.tone(x, yy, w, 0.014, 'rgba(176,168,150,0.6)');
      for (let xx = x + (r % 2) * 0.11; xx < x + w; xx += 0.22) { P.tone(xx, yy, 0.014, 0.075, 'rgba(176,168,150,0.55)'); if (P.rnd() < 0.3) P.tone(xx, yy, 0.22, 0.075, 'rgba(0,0,0,0.12)'); }
    }
    P.gradV(x, y + h * 0.6, w, h * 0.4, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.3)');
  });
  P.stroke(shape, 0.02, { c: G(150), t: 1, h: 0.45, r: 0.95 });
}

// ------------------------------------------------------------------------------------------ parts

interface WinOpt {
  frame?: string; fw?: number; nx?: number; ny?: number; transom?: number; arch?: number; glass?: string;
  /** 0 none, 1 left, 2 both sides, 3 drawn, 4 blind half down */
  curtain?: number; curtainC?: string;
  /** 0 none, 1 vertical bars, 2 lattice, 3 horizontal rails */
  grille?: number; open?: boolean;
}

function glazing(P: Painter, x: number, y: number, w: number, h: number, o: WinOpt = {}) {
  const frame: Mat = { c: o.frame ?? '#4b3c2f', h: 0.42, r: 0.6 };
  const fw = o.fw ?? 0.055, arch = o.arch ?? 0;
  P.path(archPath(x, y, w, h, arch), frame);
  const gp = archPath(x + fw, y + fw, w - fw * 2, h - fw * 2, arch);
  P.path(gp, { ...GLASS, c: o.glass ?? GLASS.c });
  P.clip(gp, () => {
    // fake sky reflection: brighter towards the top, a diagonal sheen
    P.gradV(x, y, w, h, 'rgba(0,0,0,0.28)', 'rgba(150,178,196,0.30)');
    P.cc.fillStyle = 'rgba(200,220,235,0.07)';
    P.cc.beginPath(); P.cc.moveTo(x + w * 0.15, y); P.cc.lineTo(x + w * 0.55, y); P.cc.lineTo(x + w * 0.95, y + h); P.cc.lineTo(x + w * 0.55, y + h); P.cc.fill();
    const cm: Mat = { c: o.curtainC ?? '#8d8676', g: 0.92, h: 0.26, r: 0.35 };
    const cu = o.curtain ?? 0;
    if (cu === 1 || cu === 2) P.rect(x, y, w * 0.3, h, cm);
    if (cu === 2) P.rect(x + w * 0.72, y, w * 0.28, h, cm);
    if (cu === 3) P.rect(x, y, w, h, cm);
    if (cu === 4) { P.rect(x, y + h * 0.45, w, h * 0.55, cm); for (let yy = y + h * 0.45; yy < y + h; yy += 0.06) P.tone(x, yy, w, 0.012, 'rgba(0,0,0,0.18)'); }
    if (cu >= 1 && cu <= 3) for (let xx = x; xx < x + w; xx += 0.09) P.tone(xx, y, 0.025, h, 'rgba(0,0,0,0.10)');
    if (o.open) P.rect(x + w * 0.5, y, w * 0.5, h, { c: '#0e1114', g: 0.8, h: 0.15, r: 0.5 });
    // shadow of the reveal at the head
    P.gradV(x, y + h - 0.16, w, 0.16, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.5)');
  });
  const nx = o.nx ?? 2, ny = o.ny ?? 1;
  const gy1 = o.transom ? y + h - fw - o.transom : y + h - fw - (arch ? (w / 2) * Math.min(1, arch) : 0);
  for (let i = 1; i < nx; i++) P.rect(x + fw + ((w - fw * 2) * i) / nx - fw * 0.4, y + fw, fw * 0.8, gy1 - y - fw, frame);
  for (let j = 1; j < ny; j++) P.rect(x + fw, y + fw + ((gy1 - y - fw) * j) / ny - fw * 0.35, w - fw * 2, fw * 0.7, frame);
  if (o.transom || arch) P.rect(x + fw, gy1 - fw * 0.4, w - fw * 2, fw * 0.8, frame);
  if (arch === 1) { // fanlight spokes
    const cx = x + w / 2, r = w / 2 - fw;
    P.stroke((c) => { for (const a of [Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75]) { c.moveTo(cx, gy1); c.lineTo(cx + Math.cos(a) * r, gy1 + Math.sin(a) * r); } }, fw * 0.6, frame);
  }
  const gm: Mat = { c: '#2e2d2b', g: 0.25, h: 0.5, r: 0.6 };
  if (o.grille === 1) for (let xx = x + 0.1; xx < x + w - 0.05; xx += 0.11) P.rect(xx, y + fw, 0.018, h - fw * 2, gm);
  if (o.grille === 2) P.clip(archPath(x, y, w, h, arch), () => P.stroke((c) => { for (let k = -h; k < w + h; k += 0.16) { c.moveTo(x + k, y); c.lineTo(x + k + h, y + h); c.moveTo(x + k, y + h); c.lineTo(x + k + h, y); } }, 0.016, gm));
  if (o.grille === 3) { for (let yy = y + 0.12; yy < y + h * 0.62; yy += 0.13) P.rect(x, yy, w, 0.02, gm); for (let xx = x + 0.02; xx < x + w; xx += 0.3) P.rect(xx, y, 0.02, h * 0.62, gm); }
}

function louvre(P: Painter, x: number, y: number, w: number, h: number, col: string, peel = 0.4) {
  P.rect(x, y, w, h, { c: col, h: 0.58, r: 0.62 });
  for (let yy = y + 0.05; yy < y + h - 0.04; yy += 0.055) P.tone(x + 0.035, yy, w - 0.07, 0.022, 'rgba(0,0,0,0.42)');
  P.tone(x, y + h * 0.5 - 0.025, w, 0.05, 'rgba(255,255,255,0.08)');
  P.tone(x, y, 0.03, h, 'rgba(255,255,255,0.12)'); P.tone(x + w - 0.03, y, 0.03, h, 'rgba(0,0,0,0.25)');
  P.speckle(x, y, w, h, 30 * peel, 0.25, 0.05);
}

function sill(P: Painter, x0: number, x1: number, y: number, drip = 0.5, m: Mat = TRIM) {
  P.rect(x0 - 0.09, y - 0.08, x1 - x0 + 0.18, 0.08, m);
  P.tone(x0 - 0.09, y - 0.08, x1 - x0 + 0.18, 0.025, 'rgba(0,0,0,0.25)');
  P.shadowBelow(x0 - 0.09, x1 + 0.09, y - 0.08, 0.16, 0.42);
  if (drip > 0) P.drips(x0 - 0.05, x1 + 0.05, y - 0.08, 0.9, 14, 0.42 * drip);
}

function acUnit(P: Painter, x: number, y: number, w = 0.72, h = 0.46) {
  P.shadowBelow(x - 0.02, x + w + 0.1, y, 0.3, 0.5);
  P.shadowRight(x + w, y - 0.1, y + h - 0.05, 0.14, 0.4);
  P.rect(x, y, w, h, { c: '#cfccc2', h: 0.9, r: 0.55 });
  P.rect(x + 0.04, y + 0.05, w - 0.08, h - 0.1, { c: '#a7a59c', h: 0.84, r: 0.6 });
  for (let yy = y + 0.07; yy < y + h - 0.06; yy += 0.035) P.tone(x + 0.05, yy, w - 0.1, 0.012, 'rgba(0,0,0,0.35)');
  P.tone(x, y + h - 0.03, w, 0.03, 'rgba(255,255,255,0.25)');
  P.drips(x + 0.1, x + w - 0.1, y, 1.1, 5, 0.5, '70,45,25');
  P.speckle(x, y, w, h, 12, 0.18, 0.04);
}

/** baked ledge (for the far level of detail and families without real geometry) */
function ledge(P: Painter, x0: number, x1: number, y: number, th: number, shadow: number, m: Mat = TRIM) {
  P.rect(x0, y, x1 - x0, th, m);
  P.tone(x0, y + th - 0.02, x1 - x0, 0.02, 'rgba(255,255,255,0.2)');
  P.tone(x0, y, x1 - x0, th * 0.35, 'rgba(0,0,0,0.22)');
  P.shadowBelow(x0, x1, y, shadow, 0.5);
}

function pipe(P: Painter, x: number, y0: number, y1: number, col = '#4a4744') {
  P.shadowRight(x + 0.04, y0, y1, 0.08, 0.3);
  P.rect(x - 0.045, y0, 0.09, y1 - y0, { c: col, h: 0.8, r: 0.6 });
  P.tone(x - 0.045, y0, 0.03, y1 - y0, 'rgba(255,255,255,0.15)');
  for (let y = y0 + 0.5; y < y1; y += 1.4) P.rect(x - 0.06, y, 0.12, 0.05, { c: '#33312f', h: 0.84, r: 0.6 });
}

function floorLine(P: Painter, a = 0.16) { P.tone(0, 0, P.W, 0.025, `rgba(0,0,0,${a})`); P.tone(0, P.H - 0.02, P.W, 0.02, `rgba(0,0,0,${a * 0.6})`); }

function dado(P: Painter, h: number, a = 0.22) {
  P.tone(0, 0, P.W, h, `rgba(40,34,28,${a})`);
  P.tone(0, h - 0.02, P.W, 0.025, 'rgba(0,0,0,0.25)');
  P.gradV(0, 0, P.W, Math.min(h, 0.5), 'rgba(30,24,16,0.45)', 'rgba(30,24,16,0)');
  P.speckle(0, 0, P.W, h * 0.6, 60, 0.12, 0.05);
}

/** rolling shutter */
function shutter(P: Painter, x: number, y: number, w: number, h: number, col: string) {
  P.rect(x, y, w, h, { c: col, h: 0.4, r: 0.55 });
  for (let yy = y; yy < y + h; yy += 0.075) { P.tone(x, yy, w, 0.03, 'rgba(0,0,0,0.28)'); P.tone(x, yy + 0.045, w, 0.02, 'rgba(255,255,255,0.12)'); }
  P.rect(x, y, w, 0.1, { c: '#55524d', h: 0.45, r: 0.5 });
  P.rect(x + w / 2 - 0.05, y + 0.02, 0.1, 0.1, { c: '#b9a24a', h: 0.5, r: 0.4 });
  P.tone(x, y, 0.05, h, 'rgba(0,0,0,0.3)'); P.tone(x + w - 0.05, y, 0.05, h, 'rgba(0,0,0,0.3)');
  P.gradV(x, y, w, 0.7, 'rgba(40,30,20,0.4)', 'rgba(40,30,20,0)');
  P.speckle(x, y, w, h, 40, 0.16, 0.06);
  P.shadowBelow(x, x + w, y + h, 0.25, 0.45);
}

/** fascia board above a shop; real sign quads usually sit in front of it */
function fascia(P: Painter, x: number, y: number, w: number, h: number, col: string) {
  P.rect(x, y, w, h, { c: col, e: 0.55, h: 0.7, r: 0.5 });
  P.tone(x, y, w, 0.03, 'rgba(0,0,0,0.3)'); P.tone(x, y + h - 0.03, w, 0.03, 'rgba(255,255,255,0.2)');
  P.speckle(x, y, w, h, 25, 0.12, 0.06);
  P.shadowBelow(x, x + w, y, 0.22, 0.5);
}

/** open shop: dark interior, lit shelves full of goods */
function shopInterior(P: Painter, x: number, y: number, w: number, h: number, kind: number) {
  P.rect(x, y, w, h, { c: '#1b1a18', g: 1, h: 0.1, r: 0.6 });
  const pal = ['#b89a4a', '#a3503f', '#4f7f9a', '#6a9058', '#cfcabb', '#c07a40', '#7f5a8a', '#d0bd72', '#b0606e', '#8a8f94', '#6f5a48'];
  const m = (c: string): Mat => ({ c, g: 1, h: 0.12, r: 0.6 });
  if (kind === 0) { // provision store: shelves of packets and jars
    for (let sy = y + 0.95; sy < y + h - 0.25; sy += 0.36) {
      P.rect(x, sy, w, 0.03, m('#5a4632'));
      for (let xx = x + 0.04; xx < x + w - 0.1; xx += 0.1 + P.rnd() * 0.1) P.rect(xx, sy + 0.03, 0.08 + P.rnd() * 0.06, 0.14 + P.rnd() * 0.16, m(pal[(P.rnd() * pal.length) | 0]));
    }
    P.rect(x, y, w, 0.85, m('#6a5138')); P.rect(x + 0.05, y + 0.5, w - 0.1, 0.3, m('#9fb0b3'));
    for (let xx = x + 0.15; xx < x + w - 0.1; xx += 0.22) P.rect(xx, y + h - 0.75, 0.1, 0.6, m(pal[(P.rnd() * pal.length) | 0])); // hanging packet strips
  } else if (kind === 1) { // cloth / garments
    for (let xx = x + 0.04; xx < x + w - 0.05; xx += 0.17) P.rect(xx, y + 1.0, 0.14, h - 1.25, m(pal[(P.rnd() * pal.length) | 0]));
    P.rect(x, y + 0.95, w, 0.04, m('#3a3027'));
    P.rect(x, y, w, 0.8, m('#7a6a55'));
    for (let xx = x + 0.1; xx < x + w - 0.3; xx += 0.42) P.rect(xx, y + 0.8, 0.34, 0.12, m(pal[(P.rnd() * pal.length) | 0]));
  } else { // eatery: counter, steel vessels, menu board
    P.rect(x, y, w, 0.95, m('#7d7f80')); P.rect(x, y + 0.9, w, 0.06, m('#b9bcbc'));
    for (let xx = x + 0.15; xx < x + w - 0.25; xx += 0.36) P.path((c) => c.ellipse(xx + 0.12, y + 1.1, 0.13, 0.15, 0, 0, Math.PI * 2), m('#c9cccc'));
    P.rect(x + w * 0.1, y + h - 0.85, w * 0.45, 0.5, m('#243a2c'));
    for (let i = 0; i < 4; i++) P.rect(x + w * 0.14, y + h - 0.45 - i * 0.1, w * 0.3 * (0.5 + P.rnd() * 0.5), 0.03, m('#d8d4c0'));
    P.rect(x + w * 0.65, y + 1.3, w * 0.28, 0.5, m('#c76f2e'));
  }
  // daylight never reaches far inside: everything sits in shade, deeper towards the top and the sides
  P.tone(x, y, w, h, 'rgba(10,10,14,0.5)');
  P.gradV(x, y + h * 0.35, w, h * 0.65, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.7)');
  P.gradH(x, y, 0.35, h, 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
  P.gradH(x + w - 0.3, y, 0.3, h, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.4)');
  // rolled-up shutter box
  P.rect(x - 0.03, y + h - 0.2, w + 0.06, 0.22, { c: '#6c6b66', h: 0.66, r: 0.5 });
  for (let yy = y + h - 0.18; yy < y + h; yy += 0.045) P.tone(x, yy, w, 0.015, 'rgba(0,0,0,0.3)');
}

function step(P: Painter, x0: number, x1: number, h = 0.16) {
  P.rect(x0, 0, x1 - x0, h, { c: '#8a867c', h: 0.8, r: 0.9 });
  P.tone(x0, h - 0.025, x1 - x0, 0.025, 'rgba(255,255,255,0.18)');
  P.tone(x0, 0, x1 - x0, 0.03, 'rgba(0,0,0,0.3)');
}

function door(P: Painter, x: number, y: number, w: number, h: number, col: string, leaves = 2, glassTop = false) {
  P.rect(x - 0.06, y, w + 0.12, h + 0.06, { c: '#3a2e24', h: 0.45, r: 0.7 });
  P.rect(x, y, w, h, { c: col, h: 0.36, r: 0.6 });
  const lw = w / leaves;
  for (let i = 0; i < leaves; i++) {
    const lx = x + i * lw;
    P.tone(lx, y, 0.015, h, 'rgba(0,0,0,0.5)');
    for (const [py, ph] of [[0.12, h * 0.4], [0.2 + h * 0.4, h * 0.45]] as const) {
      if (glassTop && py > 0.15) glazing(P, lx + 0.09, y + py, lw - 0.18, ph - 0.1, { nx: 1, ny: 2, frame: col, grille: 2 });
      else { P.tone(lx + 0.08, y + py, lw - 0.16, ph - 0.08, 'rgba(0,0,0,0.22)'); P.tone(lx + 0.11, y + py + 0.03, lw - 0.22, ph - 0.14, 'rgba(255,255,255,0.07)'); }
    }
  }
  P.gradV(x, y + h - 0.2, w, 0.2, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.45)');
  P.gradV(x, y, w, 0.5, 'rgba(30,20,10,0.35)', 'rgba(0,0,0,0)');
}

function posters(P: Painter, x0: number, x1: number, y0: number, y1: number, n: number) {
  const cols = ['#d8cfb4', '#c9b13c', '#b9503a', '#4a7fa5', '#e3ddd0', '#cf7a39', '#7c9a5a'];
  for (let i = 0; i < n; i++) {
    const w = 0.28 + P.rnd() * 0.3, h = 0.36 + P.rnd() * 0.3, x = x0 + P.rnd() * (x1 - x0 - w), y = y0 + P.rnd() * (y1 - y0 - h);
    P.rect(x, y, w, h, { c: cols[(P.rnd() * cols.length) | 0], h: 0.52, r: 0.8 });
    for (let k = 0; k < 3; k++) P.tone(x + 0.04, y + h - 0.1 - k * 0.09, (w - 0.08) * (0.5 + P.rnd() * 0.5), 0.035, 'rgba(20,20,20,0.55)');
    P.speckle(x, y, w, h, 8, 0.3, 0.07);
  }
}

// ------------------------------------------------------------------------------------------ tiles

// 0: plain plaster
def('plain', 3.2, 3.2, (P) => { plaster(P); }, 'b');

// ---- Art Deco (Marine Drive) ------------------------------------------------------- bay 3.4 x floor 3.2
// window head 2.5, sill 1.0; the continuous "eyebrow" sits at 2.56 .. 2.68 (real geometry repeats it up close)
const DECO_HEAD = 2.5, DECO_SILL = 1.0;
function decoBase(P: Painter, lines = true) {
  plaster(P, WALL, 0.8);
  floorLine(P, 0.1);
  if (lines) for (let i = 0; i < 3; i++) P.rect(0, 0.34 + i * 0.13, P.W, 0.035, GROOVE); // speed lines in the spandrel
}
function decoEyebrow(P: Painter, x0 = 0, x1 = 3.4) {
  ledge(P, x0, x1, DECO_HEAD + 0.06, 0.12, 0.55, TRIM);
  P.drips(x0, x1, DECO_HEAD + 0.06, 0.5, 10, 0.18);
}
function decoWindow(P: Painter, o: WinOpt, ac = false, shutters = '') {
  decoBase(P);
  const x = 0.62, w = 2.16;
  P.rect(x - 0.1, DECO_SILL - 0.02, w + 0.2, DECO_HEAD - DECO_SILL + 0.08, { c: G(168), t: 1, h: 0.4, r: 0.95 }); // reveal
  glazing(P, x, DECO_SILL, w, DECO_HEAD - DECO_SILL, { nx: 4, ny: 1, transom: 0.36, frame: '#54463a', ...o });
  if (shutters) { louvre(P, x + 0.02, DECO_SILL + 0.02, w * 0.25 - 0.03, DECO_HEAD - DECO_SILL - 0.42, shutters); }
  sill(P, x, x + w, DECO_SILL, 0.8);
  decoEyebrow(P);
  if (ac) acUnit(P, x + w - 0.8, DECO_SILL - 0.1);
}
def('decoWinA', 3.4, 3.2, (P) => decoWindow(P, { curtain: 2, curtainC: '#9a917e' }));
def('decoWinB', 3.4, 3.2, (P) => decoWindow(P, { curtain: 1, curtainC: '#7d8b8a', grille: 3 }, true));
def('decoWinC', 3.4, 3.2, (P) => decoWindow(P, { curtain: 4, curtainC: '#a39a86', frame: '#6a6f68', open: true }, false, '#5d6b5c'));
def('decoWinD', 3.4, 3.2, (P) => decoWindow(P, { curtain: 3, curtainC: '#8f7f6a', frame: '#3f3a36', grille: 1 }));
def('decoBalc', 3.4, 3.2, (P) => { // french door + window behind a balcony
  decoBase(P, false);
  P.rect(0.45, 0.08, 2.5, DECO_HEAD - 0.02, { c: G(165), t: 1, h: 0.4, r: 0.95 });
  glazing(P, 0.55, 0.1, 1.05, DECO_HEAD - 0.1, { nx: 2, ny: 3, transom: 0.36, frame: '#54463a', curtain: 1 });
  glazing(P, 1.75, 0.95, 1.1, DECO_HEAD - 0.95, { nx: 2, ny: 1, transom: 0.36, frame: '#54463a', curtain: 3, curtainC: '#9c8f78' });
  sill(P, 1.75, 2.85, 0.95, 0.3);
  decoEyebrow(P);
  P.gradV(0, 0, P.W, 1.1, 'rgba(0,0,0,0.22)', 'rgba(0,0,0,0)'); // shade inside the balcony
});
def('decoStair', 3.4, 3.2, (P) => { // stair tower: tall glazed slot with concrete fins, runs through every floor
  plaster(P, WALL, 0.8);
  P.rect(0.55, 0, 0.16, P.H, TRIM); P.rect(2.69, 0, 0.16, P.H, TRIM);
  P.shadowRight(0.71, 0, P.H, 0.12, 0.3); P.shadowRight(2.85, 0, P.H, 0.14, 0.35);
  for (const gx of [0.2, 0.32, 3.08, 3.2]) P.rect(gx - 0.02, 0, 0.04, P.H, GROOVE);
  const x = 1.25, w = 0.9;
  P.rect(x - 0.1, 0, w + 0.2, P.H, { c: G(160), t: 1, h: 0.38, r: 0.95 });
  P.rect(x, 0, w, P.H, { ...GLASS, c: '#3a4a4c', r: 0.25 });
  P.gradH(x, 0, w, P.H, 'rgba(0,0,0,0.35)', 'rgba(170,190,190,0.12)');
  for (let yy = 0; yy < P.H; yy += 0.2) P.tone(x, yy, w, 0.018, 'rgba(0,0,0,0.35)');
  for (let xx = x + 0.225; xx < x + w; xx += 0.225) P.tone(xx - 0.01, 0, 0.02, P.H, 'rgba(0,0,0,0.35)');
  for (const yy of [0.0, 1.07, 2.13]) { P.rect(x - 0.16, yy, w + 0.32, 0.1, TRIM); P.shadowBelow(x - 0.16, x + w + 0.16, yy, 0.16, 0.45); }
});
def('decoPort', 3.4, 3.2, (P) => { // porthole bay
  decoBase(P);
  for (const [cx, cy] of [[1.7, 1.75]] as const) {
    P.path((c) => c.arc(cx, cy, 0.52, 0, Math.PI * 2), TRIM);
    P.path((c) => c.arc(cx, cy, 0.42, 0, Math.PI * 2), { c: '#4e4238', h: 0.4, r: 0.6 });
    P.path((c) => c.arc(cx, cy, 0.36, 0, Math.PI * 2), GLASS);
    P.clip((c) => c.arc(cx, cy, 0.36, 0, Math.PI * 2), () => { P.gradV(cx - 0.4, cy - 0.4, 0.8, 0.8, 'rgba(0,0,0,0.3)', 'rgba(150,178,196,0.3)'); P.gradV(cx - 0.4, cy + 0.2, 0.8, 0.2, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.5)'); });
    P.rect(cx - 0.02, cy - 0.36, 0.04, 0.72, { c: '#4e4238', h: 0.42, r: 0.6 }); P.rect(cx - 0.36, cy - 0.02, 0.72, 0.04, { c: '#4e4238', h: 0.42, r: 0.6 });
    P.drips(cx - 0.45, cx + 0.45, cy - 0.45, 0.9, 12, 0.4);
  }
  decoEyebrow(P);
});
// (decoPlain, a blank eyebrow bay, was never used by the layouts and is no longer painted)
// ground floor
def('decoGndDoor', 3.4, 3.4, (P) => {
  plaster(P, WALL, 0.8);
  // stepped surround
  P.rect(0.45, 0, 2.5, 3.05, TRIMLO); P.rect(0.62, 0, 2.16, 2.9, TRIM); P.rect(0.8, 0, 1.8, 2.72, { c: G(150), t: 1, h: 0.36, r: 0.95 });
  P.shadowRight(2.95, 0, 3.05, 0.1, 0.25);
  door(P, 0.95, 0.16, 1.5, 2.15, '#5b3f2b', 2, true);
  glazing(P, 0.95, 2.36, 1.5, 0.32, { nx: 5, ny: 1, frame: '#5b3f2b', grille: 2 });
  for (let i = 0; i < 3; i++) P.rect(0, 3.12 + i * 0.09, P.W, 0.03, GROOVE);
  ledge(P, 0.3, 3.1, 2.98, 0.1, 0.3);
  step(P, 0.5, 2.9, 0.16);
  dado(P, 0.0);
}, 'g');
function decoGround(P: Painter, o: WinOpt) {
  plaster(P, WALL, 0.8);
  P.rect(0.6, 1.02, 2.2, 1.56, { c: G(168), t: 1, h: 0.4, r: 0.95 });
  glazing(P, 0.7, 1.1, 2.0, 1.4, { nx: 4, ny: 1, transom: 0.34, frame: '#54463a', ...o });
  sill(P, 0.7, 2.7, 1.1, 0.9);
  ledge(P, 0, P.W, 2.78, 0.1, 0.4);
  dado(P, 0.85, 0.2);
  for (let i = 0; i < 3; i++) P.rect(0, 3.12 + i * 0.09, P.W, 0.03, GROOVE);
}
def('decoGndWin', 3.4, 3.4, (P) => decoGround(P, { grille: 2, curtain: 3, curtainC: '#857b69' }), 'g');
def('decoGndWinB', 3.4, 3.4, (P) => decoGround(P, { grille: 1, curtain: 2, curtainC: '#8f8a7c', frame: '#6a6f68' }), 'g');
def('decoGndWinC', 3.4, 3.4, (P) => decoGround(P, { grille: 3, curtain: 4, curtainC: '#9a927f', open: true }), 'g');
def('decoGndGarage', 3.4, 3.4, (P) => {
  plaster(P, WALL, 0.8);
  P.rect(0.4, 0, 2.6, 2.62, { c: G(160), t: 1, h: 0.38, r: 0.95 });
  door(P, 0.5, 0.03, 2.4, 2.45, '#5a5346', 4, false);
  ledge(P, 0, P.W, 2.78, 0.1, 0.4);
  for (let i = 0; i < 3; i++) P.rect(0, 3.12 + i * 0.09, P.W, 0.03, GROOVE);
  P.gradV(0, 0, P.W, 0.4, 'rgba(30,24,16,0.4)', 'rgba(30,24,16,0)');
}, 'g');

// ---- Victorian / colonial (Fort) ---------------------------------------------------- bay 3.2 x floor 3.8
function vicBase(P: Painter) {
  stone(P);
  // string course at the floor line, its shadow falls on the top of the storey below
  ledge(P, 0, P.W, 0, 0.2, 0.0, TRIM);
  P.rect(0, 0.2, P.W, 0.05, TRIMLO);
  P.gradV(0, P.H - 0.3, P.W, 0.3, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.45)');
  P.drips(0, P.W, P.H, 1.0, 16, 0.3);
}
function vicSurround(P: Painter, x: number, y: number, w: number, h: number, arch: number, t = 0.16) {
  P.path(archPath(x - t, y, w + t * 2, h + t, arch), TRIM);
  P.shadowRight(x + w + t, y, y + h * 0.7, 0.1, 0.25);
  P.path(archPath(x - 0.02, y, w + 0.04, h + 0.02, arch), { c: G(140), t: 1, h: 0.36, r: 0.95 });
  if (arch) { // keystone
    P.path((c) => { c.moveTo(x + w / 2 - 0.09, y + h - 0.02); c.lineTo(x + w / 2 + 0.09, y + h - 0.02); c.lineTo(x + w / 2 + 0.13, y + h + t + 0.1); c.lineTo(x + w / 2 - 0.13, y + h + t + 0.1); }, { c: G(230), t: 1, h: 0.8, r: 0.9 });
  }
}
def('vicArchA', 3.2, 3.8, (P) => { // tall arched window, louvred shutters folded back
  vicBase(P);
  vicSurround(P, 0.98, 0.95, 1.24, 2.25, 1);
  glazing(P, 1.0, 0.95, 1.2, 2.25, { arch: 1, nx: 2, ny: 3, frame: '#3d4a3f', curtain: 1, curtainC: '#958b76' });
  louvre(P, 0.58, 0.98, 0.36, 1.58, '#44594a'); louvre(P, 2.26, 0.98, 0.36, 1.58, '#44594a');
  sill(P, 0.9, 2.3, 0.95, 0.9, TRIM);
});
def('vicArchB', 3.2, 3.8, (P) => { // shutters closed
  vicBase(P);
  vicSurround(P, 0.98, 0.95, 1.24, 2.25, 1);
  glazing(P, 1.0, 0.95, 1.2, 2.25, { arch: 1, nx: 2, ny: 1, frame: '#4a3a2c' });
  louvre(P, 1.06, 1.0, 0.53, 1.55, '#5b4836'); louvre(P, 1.61, 1.0, 0.53, 1.55, '#5b4836');
  sill(P, 0.9, 2.3, 0.95, 0.9, TRIM);
});
def('vicArchC', 3.2, 3.8, (P) => { // window AC bodged into the fanlight, one shutter
  vicBase(P);
  vicSurround(P, 0.98, 0.95, 1.24, 2.25, 0.4);
  glazing(P, 1.0, 0.95, 1.2, 2.25, { arch: 0.4, nx: 2, ny: 3, frame: '#d8d3c6', curtain: 4, curtainC: '#b3aa96' });
  louvre(P, 1.06, 1.0, 0.53, 1.2, '#3f5f6a');
  sill(P, 0.9, 2.3, 0.95, 0.9, TRIM);
  acUnit(P, 1.24, 2.25, 0.72, 0.44);
});
def('vicPointed', 3.2, 3.8, (P) => { // Venetian-gothic pair of lancets under a roundel
  vicBase(P);
  P.path(archPath(0.62, 0.9, 1.96, 2.62, 2), TRIM);
  P.path(archPath(0.74, 0.9, 1.72, 2.46, 2), { c: G(175), t: 1, h: 0.44, r: 0.95 });
  for (const x of [0.8, 1.68]) { glazing(P, x, 0.95, 0.72, 1.75, { arch: 2, nx: 1, ny: 3, frame: '#3b3029', fw: 0.045, curtain: x < 1 ? 3 : 0, curtainC: '#8a7f6c' }); }
  P.rect(1.535, 0.9, 0.13, 1.45, { c: G(228), t: 1, h: 0.8, r: 0.9 }); // colonette
  P.path((c) => c.arc(1.6, 2.86, 0.23, 0, Math.PI * 2), { c: '#3b3029', h: 0.4, r: 0.6 });
  P.path((c) => c.arc(1.6, 2.86, 0.18, 0, Math.PI * 2), GLASS);
  sill(P, 0.7, 2.5, 0.92, 0.9, TRIM);
});
def('vicRect', 3.2, 3.8, (P) => { // plain sash window under a bracketed hood
  vicBase(P);
  vicSurround(P, 1.0, 0.95, 1.2, 1.95, 0, 0.14);
  glazing(P, 1.0, 0.95, 1.2, 1.95, { nx: 2, ny: 2, transom: 0.4, frame: '#d5d0c2', curtain: 2, curtainC: '#9a907c' });
  ledge(P, 0.72, 2.48, 3.08, 0.12, 0.35);
  sill(P, 0.9, 2.3, 0.95, 0.9, TRIM);
});
def('vicBalc', 3.2, 3.8, (P) => { // french window opening on a cast-iron balcony
  vicBase(P);
  vicSurround(P, 0.93, 0.25, 1.34, 2.95, 1);
  glazing(P, 0.95, 0.25, 1.3, 2.95, { arch: 1, nx: 2, ny: 4, frame: '#4a3a2c', curtain: 2, curtainC: '#9c927d' });
  louvre(P, 0.5, 0.3, 0.38, 2.2, '#4f3f30'); louvre(P, 2.32, 0.3, 0.38, 2.2, '#4f3f30');
});
def('vicPlain', 3.2, 3.8, (P) => { // pilaster bay
  vicBase(P);
  P.rect(1.25, 0.25, 0.7, P.H - 0.25, TRIMLO);
  P.shadowRight(1.95, 0.25, P.H, 0.1, 0.3);
  P.rect(1.18, P.H - 0.5, 0.84, 0.2, TRIM); P.shadowBelow(1.18, 2.02, P.H - 0.5, 0.15, 0.4);
});
def('vicBlank', 3.2, 3.8, (P) => { stone(P); P.drips(0, P.W, P.H, 1.6, 10, 0.22); }, 'b');
// ground floor, 4.4 m
function vicPiers(P: Painter) {
  stone(P, 0.55, 1.07);
  for (let y = 0.55; y < P.H - 0.3; y += 0.55) { // channelled joints
    P.rect(0, y - 0.022, P.W, 0.044, { c: G(112), t: 1, h: 0.28, r: 0.95 });
    P.gradV(0, y - 0.1, P.W, 0.08, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.22)');
    P.tone(0, y + 0.022, P.W, 0.02, 'rgba(255,255,255,0.12)');
  }
  ledge(P, 0, P.W, P.H - 0.24, 0.24, 0.0, TRIM);
  P.gradV(0, 0, P.W, 0.8, 'rgba(25,20,14,0.5)', 'rgba(25,20,14,0)');
  P.drips(0, P.W, P.H - 0.24, 1.2, 14, 0.25);
}
def('vicGndArcade', 3.2, 4.4, (P) => { // arcade arch with a shop glimpsed in the shade behind
  vicPiers(P);
  P.path(archPath(0.32, 0, 2.56, 3.78, 1), TRIM);
  P.path(archPath(0.46, 0, 2.28, 3.62, 1), { c: '#17171a', h: 0.08, r: 0.9 });
  P.clip(archPath(0.46, 0, 2.28, 3.62, 1), () => {
    shopInterior(P, 0.75, 0.25, 1.7, 2.1, (P.rnd() * 3) | 0);
    fascia(P, 0.7, 2.42, 1.8, 0.42, '#7a2f26');
    P.gradV(0.46, 2.0, 2.28, 1.7, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.75)');
    P.gradH(0.46, 0, 0.5, 3.7, 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0)');
    P.rect(0.46, 0, 2.28, 0.12, { c: '#5d5a54', h: 0.3, r: 0.9 });
  });
  P.rect(0.26, 2.42, 0.3, 0.12, TRIM); P.rect(2.64, 2.42, 0.3, 0.12, TRIM); // imposts
}, 'g');
def('vicGndArcadeB', 3.2, 4.4, (P) => { // arcade arch, dark passage
  vicPiers(P);
  P.path(archPath(0.32, 0, 2.56, 3.78, 1), TRIM);
  P.path(archPath(0.46, 0, 2.28, 3.62, 1), { c: '#17171a', h: 0.08, r: 0.9 });
  P.clip(archPath(0.46, 0, 2.28, 3.62, 1), () => {
    shutter(P, 0.8, 0.12, 1.6, 2.3, '#5c6a72');
    P.gradV(0.46, 1.6, 2.28, 2.1, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.8)');
    P.gradH(0.46, 0, 0.6, 3.7, 'rgba(0,0,0,0.65)', 'rgba(0,0,0,0)');
    P.rect(0.46, 0, 2.28, 0.12, { c: '#5d5a54', h: 0.3, r: 0.9 });
  });
  P.rect(0.26, 2.42, 0.3, 0.12, TRIM); P.rect(2.64, 2.42, 0.3, 0.12, TRIM);
}, 'g');
// timber shopfront between stone piers; k picks what stands in the window
const VICSHOP = ['#3b2c20', '#2f3a33', '#4a2f27'];
function vicShop(P: Painter, k: number) {
  const wood = VICSHOP[k];
  vicPiers(P);
  P.rect(0.4, 0, 2.4, 3.55, { c: '#2a2521', h: 0.3, r: 0.8 });
  fascia(P, 0.4, 2.75, 2.4, 0.7, ['#233a4a', '#3a2a22', '#2c3a2c'][k]);
  glazing(P, 0.5, 0.55, 1.2, 2.1, { nx: 2, ny: 1, transom: 0.4, frame: wood, curtain: 0 });
  P.clip(rectPath(0.56, 0.6, 1.08, 1.6), () => {
    if (k === 0) { // shelves of boxes and jars
      for (let sh = 0; sh < 4; sh++) {
        const y = 0.62 + sh * 0.38;
        P.rect(0.56, y, 1.08, 0.03, { c: '#5a4a38', g: 1, h: 0.2, r: 0.5 });
        for (let x = 0.6; x < 1.58; x += 0.1 + P.rnd() * 0.08) if (P.rnd() < 0.8) { const w = 0.07 + P.rnd() * 0.05, h = 0.12 + P.rnd() * 0.18; P.rect(x, y + 0.03, w, h, { c: ['#b89a4a', '#a3503f', '#cfcabb', '#4f7f9a', '#6a9058', '#7f5a8a'][(P.rnd() * 6) | 0], g: 1, h: 0.2, r: 0.4 }); }
      }
    } else if (k === 1) { // bolts of cloth standing on end
      for (let x = 0.6; x < 1.6; x += 0.11) { const h = 0.9 + P.rnd() * 0.6; P.rect(x, 0.62, 0.09, h, { c: ['#9a3f3a', '#c9a23a', '#3f6c8a', '#d7d2c2', '#5f8a5a', '#8a4f7a', '#c07a40'][(P.rnd() * 7) | 0], g: 1, h: 0.2, r: 0.6 }); P.tone(x + 0.06, 0.62, 0.03, h, 'rgba(0,0,0,0.3)'); }
    } else { // a counter, a wall clock and framed pictures
      P.rect(0.56, 0.6, 1.08, 0.55, { c: '#5a4632', g: 1, h: 0.2, r: 0.5 });
      P.tone(0.56, 1.1, 1.08, 0.05, 'rgba(255,255,255,0.2)');
      for (let i = 0; i < 4; i++) { const x = 0.64 + i * 0.25, y = 1.5 + P.rnd() * 0.25; P.rect(x, y, 0.17, 0.22, { c: '#3a2c1e', g: 1, h: 0.2, r: 0.5 }); P.rect(x + 0.025, y + 0.025, 0.12, 0.17, { c: ['#cfc6a8', '#9fb0b8', '#c9a98a'][(P.rnd() * 3) | 0], g: 1, h: 0.2, r: 0.4 }); }
    }
    P.tone(0.56, 0.6, 1.08, 1.6, 'rgba(8,10,14,0.45)');
    P.gradV(0.56, 1.4, 1.08, 0.8, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.55)');
  });
  P.rect(0.5, 0.1, 1.2, 0.45, { c: wood, h: 0.45, r: 0.6 });
  door(P, 1.85, 0.12, 0.8, 2.5, wood, 1, true);
  step(P, 0.4, 2.8, 0.12);
}
for (let k = 0; k < 3; k++) def(k ? 'vicGndShop' + k : 'vicGndShop', 3.2, 4.4, (P) => vicShop(P, k), 'g');
def('vicGndDoor', 3.2, 4.4, (P) => { // grand arched doorway
  vicPiers(P);
  P.path(archPath(0.5, 0, 2.2, 3.7, 1), TRIM);
  P.path(archPath(0.68, 0, 1.84, 3.5, 1), { c: G(130), t: 1, h: 0.34, r: 0.95 });
  glazing(P, 0.8, 2.4, 1.6, 1.0, { arch: 1, nx: 1, frame: '#3a2a1e', grille: 2 });
  door(P, 0.8, 0.2, 1.6, 2.2, '#4a3220', 2, false);
  step(P, 0.4, 2.8, 0.2);
}, 'g');
def('vicGndWin', 3.2, 4.4, (P) => { // rusticated base with a barred window
  vicPiers(P);
  vicSurround(P, 0.98, 1.35, 1.24, 1.9, 0.4);
  glazing(P, 1.0, 1.35, 1.2, 1.9, { arch: 0.4, nx: 2, ny: 2, frame: '#3d3229', grille: 1 });
  sill(P, 0.9, 2.3, 1.35, 1.0, TRIM);
}, 'g');

// ---- bazaar / old town ---------------------------------------------------------------- bay 2.8 x floor 3.2
function bazBase(P: Painter, patches = 3) {
  plaster(P, WALL, 1.5);
  floorLine(P, 0.2);
  for (let i = 0; i < patches; i++) { // repaired plaster in a slightly different tone
    const w = 0.4 + P.rnd() * 0.9, h = 0.3 + P.rnd() * 0.8, x = P.rnd() * (P.W - w), y = P.rnd() * (P.H - h), v = P.rnd();
    P.tone(x, y, w, h, v < 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(60,50,40,0.13)');
  }
  P.stroke((c) => { let x = P.rnd() * P.W, y = P.H; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (P.rnd() - 0.5) * 0.3; y -= 0.15 + P.rnd() * 0.25; c.lineTo(x, y); } }, 0.012, { c: G(120), t: 1, h: 0.4, r: 0.95 });
}
function tinChhajja(P: Painter, x0: number, x1: number, y: number) {
  P.rect(x0, y, x1 - x0, 0.16, { c: '#6b6660', h: 0.85, r: 0.6 });
  for (let x = x0; x < x1; x += 0.07) P.tone(x, y, 0.03, 0.16, 'rgba(0,0,0,0.25)');
  P.tone(x0, y, x1 - x0, 0.03, 'rgba(0,0,0,0.4)');
  P.shadowBelow(x0, x1, y, 0.4, 0.55);
  P.drips(x0, x1, y, 0.5, 6, 0.3, '96,50,22');
}
def('bazShutter', 2.8, 3.2, (P) => { // tall window, timber louvred shutters, one leaf ajar
  bazBase(P);
  const c = ['#3f6f6a', '#5a4a3a', '#3d5f86', '#7a3f35'][(P.rnd() * 4) | 0];
  P.rect(0.78, 0.72, 1.24, 1.86, { c: '#3a2f26', h: 0.42, r: 0.7 });
  glazing(P, 0.84, 0.78, 1.12, 1.74, { nx: 2, ny: 1, transom: 0.38, frame: c });
  louvre(P, 0.86, 0.8, 0.53, 1.3, c, 1);
  P.rect(1.42, 0.8, 0.52, 1.3, { c: '#111315', g: 0.7, h: 0.15, r: 0.6 });
  louvre(P, 1.84, 0.8, 0.14, 1.3, c, 1);
  sill(P, 0.78, 2.02, 0.72, 1.0, TRIMLO);
  tinChhajja(P, 0.6, 2.2, 2.62);
});
def('bazGrille', 2.8, 3.2, (P) => { // window in a box grille, washing hung out to dry
  bazBase(P);
  glazing(P, 0.7, 0.9, 1.4, 1.5, { nx: 3, ny: 1, transom: 0.32, frame: '#6b5a48', curtain: 1, curtainC: '#9a8874' });
  P.shadowBelow(0.6, 2.25, 0.82, 0.3, 0.45);
  P.rect(0.6, 0.78, 1.6, 0.06, { c: '#3a3836', h: 0.85, r: 0.6 });
  for (let x = 0.6; x <= 2.2; x += 0.1) P.rect(x, 0.8, 0.018, 1.0, { c: '#3a3836', g: 0.2, h: 0.8, r: 0.6 });
  P.rect(0.6, 1.78, 1.6, 0.03, { c: '#3a3836', h: 0.85, r: 0.6 });
  const cl = ['#b9b4a6', '#8d5048', '#52708c', '#b8a25a', '#6c8767', '#b98a96'];
  for (let x = 0.68 + P.rnd() * 0.3; x < 2.0; x += 0.3 + P.rnd() * 0.4) if (P.rnd() < 0.7) P.rect(x, 0.95 + P.rnd() * 0.15, 0.2 + P.rnd() * 0.08, 0.45 + P.rnd() * 0.3, { c: cl[(P.rnd() * cl.length) | 0], h: 0.88, r: 0.9 });
  sill(P, 0.7, 2.1, 0.9, 0.7, TRIMLO);
  tinChhajja(P, 0.55, 2.25, 2.5);
});
def('bazDoor', 2.8, 3.2, (P) => { // balcony door with a coloured fanlight
  bazBase(P, 2);
  const c = ['#3f6f6a', '#5a4a3a', '#3d5f86'][(P.rnd() * 3) | 0];
  P.rect(0.82, 0.05, 1.16, 2.58, { c: '#3a2f26', h: 0.42, r: 0.7 });
  P.rect(0.9, 0.08, 1.0, 2.0, { c: '#0f1113', g: 0.7, h: 0.14, r: 0.6 });
  louvre(P, 0.9, 0.08, 0.5, 2.0, c, 1);
  louvre(P, 1.78, 0.08, 0.12, 2.0, c, 1);
  glazing(P, 0.9, 2.14, 1.0, 0.42, { nx: 4, ny: 1, frame: c, glass: '#3a4a3a' });
  for (let i = 0; i < 4; i++) P.tone(0.95 + i * 0.24, 2.2, 0.2, 0.3, ['rgba(190,60,40,0.35)', 'rgba(60,120,170,0.35)', 'rgba(210,170,40,0.35)', 'rgba(60,140,80,0.35)'][i]);
  P.gradV(0, 0, P.W, 1.0, 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0)');
});
def('bazEnclosed', 2.8, 3.2, (P) => { // enclosed timber verandah: a band of small-paned casements over a boarded dado
  bazBase(P, 1);
  const c = ['#5a4a3a', '#3f6f6a', '#6f5a3f'][(P.rnd() * 3) | 0];
  P.rect(0, 0.12, P.W, 2.6, { c, h: 0.6, r: 0.65 });
  for (let x = 0; x < P.W; x += 0.14) P.tone(x, 0.12, 0.015, 0.85, 'rgba(0,0,0,0.3)');
  P.tone(0, 0.12, P.W, 0.05, 'rgba(0,0,0,0.3)'); P.tone(0, 0.92, P.W, 0.05, 'rgba(255,255,255,0.1)');
  for (let i = 0; i < 4; i++) {
    const x = 0.06 + i * 0.7;
    const v = P.rnd();
    if (v < 0.3) louvre(P, x, 1.02, 0.58, 1.12, c, 1);
    else glazing(P, x, 1.02, 0.58, 1.12, { nx: 2, ny: 3, frame: c, fw: 0.04, curtain: v < 0.6 ? 3 : 0, curtainC: '#9c8f7a', open: v > 0.85 });
    glazing(P, x, 2.2, 0.58, 0.42, { nx: 2, ny: 1, frame: c, fw: 0.04 });
  }
  P.speckle(0, 0.12, P.W, 2.6, 80, 0.14, 0.06);
  tinChhajja(P, 0, P.W, 2.74);
  P.shadowBelow(0, P.W, 0.12, 0.3, 0.5);
});
def('bazAC', 2.8, 3.2, (P) => { // later aluminium window, AC and a drain pipe
  bazBase(P);
  glazing(P, 0.6, 0.95, 1.5, 1.35, { nx: 2, ny: 1, frame: '#b9b7ae', fw: 0.045, curtain: 2, curtainC: '#7f8c96', grille: 3 });
  sill(P, 0.6, 2.1, 0.95, 1.0, TRIMLO);
  ledge(P, 0.45, 2.25, 2.42, 0.1, 0.4, TRIMLO);
  acUnit(P, 1.42, 0.42, 0.7, 0.44);
  pipe(P, 2.52, 0, P.H);
  P.drips(2.45, 2.6, P.H, 2.5, 5, 0.3);
});
def('bazPlain', 2.8, 3.2, (P) => { // patched wall, bare brick showing, small vent
  bazBase(P, 5);
  brickPatch(P, 0.3 + P.rnd() * 1.2, 0.3 + P.rnd() * 1.5, 0.8, 0.6);
  glazing(P, 1.7, 1.9, 0.5, 0.5, { nx: 1, ny: 1, frame: '#5a4a3a', grille: 1 });
  sill(P, 1.7, 2.2, 1.9, 1.0, TRIMLO);
  pipe(P, 0.35, 0, P.H, '#5a4d44');
});
// ground floor shops (3.4 m): opening 0.15 .. 2.5, fascia 2.58 .. 3.28
const SHOPC = ['#7c2b23', '#1f4e79', '#c9a227', '#2e6b4a', '#d9d4c5', '#27323a', '#b5541f'];
function shopFrame(P: Painter) {
  plaster(P, WALL, 1.4);
  P.rect(0, 0, 0.16, 3.4, DARKWALL); P.rect(2.64, 0, 0.16, 3.4, DARKWALL);
  P.gradV(0, 0, P.W, 0.5, 'rgba(25,18,10,0.55)', 'rgba(25,18,10,0)');
  fascia(P, 0.1, 2.6, 2.6, 0.66, SHOPC[(P.rnd() * SHOPC.length) | 0]);
}
for (let k = 0; k < 3; k++) def('gndShopOpen' + k, 2.8, 3.4, (P) => { shopFrame(P); shopInterior(P, 0.18, 0.14, 2.44, 2.4, k); step(P, 0.1, 2.7, 0.14); }, 'g');
def('gndShut0', 2.8, 3.4, (P) => { shopFrame(P); shutter(P, 0.18, 0.1, 2.44, 2.44, '#6f7f86'); P.text('१२', 1.4, 1.2, 0.5, '$px sans-serif', 'rgba(20,20,30,0.5)'); }, 'g');
def('gndShut1', 2.8, 3.4, (P) => { shopFrame(P); shutter(P, 0.18, 0.1, 2.44, 2.44, '#5b7a5e'); P.text('NO PARKING', 1.4, 0.75, 0.17, 'bold $px sans-serif', 'rgba(230,225,205,0.45)'); P.blotch(0.9, 1.5, 0.5, '90,50,25', 0.22); }, 'g');
def('gndShut2', 2.8, 3.4, (P) => { shopFrame(P); shutter(P, 0.18, 0.1, 2.44, 2.44, '#8a6a4c'); P.text('TO LET', 1.4, 1.3, 0.26, 'bold $px sans-serif', 'rgba(235,230,215,0.6)'); }, 'g');
def('gndDoor', 2.8, 3.4, (P) => { // stair entrance squeezed between shops
  plaster(P, WALL, 1.5);
  P.rect(0.78, 0, 1.24, 2.75, { c: '#2a231d', h: 0.4, r: 0.8 });
  P.rect(0.86, 0.15, 1.08, 2.5, { c: '#0e0f11', h: 0.1, r: 0.9 });
  P.clip(rectPath(0.86, 0.15, 1.08, 2.5), () => { for (let i = 0; i < 7; i++) P.rect(0.86, 0.15 + i * 0.2, 1.08, 0.1, { c: G(40 + i * 9), h: 0.12, r: 0.9 }); });
  louvre(P, 0.86, 0.15, 0.3, 2.1, '#54463a', 1);
  glazing(P, 0.86, 2.3, 1.08, 0.36, { nx: 3, ny: 1, frame: '#54463a', grille: 2 });
  P.rect(2.15, 1.5, 0.42, 0.55, { c: '#6a6c6a', h: 0.8, r: 0.5 }); P.tone(2.19, 1.55, 0.34, 0.2, 'rgba(0,0,0,0.4)');
  P.stroke((c) => { c.moveTo(2.36, 2.05); c.bezierCurveTo(2.4, 2.6, 2.1, 2.9, 2.75, 3.3); c.moveTo(2.3, 2.05); c.bezierCurveTo(2.2, 2.7, 1.6, 3.0, 0, 3.1); }, 0.022, { c: '#1c1c1c', h: 0.7, r: 0.6 });
  posters(P, 0.05, 0.75, 0.9, 2.3, 2);
  dado(P, 1.0, 0.25); step(P, 0.7, 2.1, 0.15);
  P.blotch(0.5, 0.3, 0.4, '120,40,20', 0.25);
  ledge(P, 0, P.W, 3.1, 0.1, 0.3, TRIMLO);
}, 'g');
def('gndWall', 2.8, 3.4, (P) => { // blank ground-floor wall with posters and a barred window
  plaster(P, WALL, 1.5);
  glazing(P, 0.9, 1.5, 1.0, 1.0, { nx: 2, ny: 1, frame: '#5a4a3a', grille: 1 });
  sill(P, 0.9, 1.9, 1.5, 1.0, TRIMLO);
  dado(P, 1.0, 0.28);
  P.drips(0.9, 1.9, 1.5, 0.9, 8, 0.3);
  ledge(P, 0, P.W, 3.1, 0.1, 0.3, TRIMLO);
}, 'g');
def('gndWallB', 2.8, 3.4, (P) => { // blind bay: meter box, conduit, a painted-out patch
  plaster(P, WALL, 1.5);
  P.rect(0.5, 1.0, 1.3, 1.1, { c: G(214), t: 1, h: 0.5, r: 0.9 });
  P.rect(1.95, 1.45, 0.5, 0.62, { c: '#6a6c6a', h: 0.8, r: 0.5 }); P.tone(2.0, 1.5, 0.4, 0.22, 'rgba(0,0,0,0.4)');
  pipe(P, 2.2, 2.07, P.H, '#3a3836');
  dado(P, 1.0, 0.3);
  P.blotch(0.9, 0.4, 0.5, '60,70,40', 0.22);
  ledge(P, 0, P.W, 3.1, 0.1, 0.3, TRIMLO);
}, 'g');

// ---- later apartment blocks (Colaba and everywhere) ------------------------------------ bay 3.2 x floor 3.2
def('resWin', 3.2, 3.2, (P) => {
  plaster(P, WALL, 1.1); floorLine(P, 0.14);
  P.rect(0.68, 0.9, 1.84, 1.5, { c: G(165), t: 1, h: 0.4, r: 0.95 });
  glazing(P, 0.75, 0.95, 1.7, 1.38, { nx: 3, ny: 1, frame: '#aeaba2', fw: 0.045, curtain: 2, curtainC: '#8e8474', grille: 3 });
  sill(P, 0.75, 2.45, 0.95, 1.0);
  ledge(P, 0.5, 2.7, 2.48, 0.11, 0.5);
});
def('resWinAC', 3.2, 3.2, (P) => {
  plaster(P, WALL, 1.1); floorLine(P, 0.14);
  P.rect(0.68, 0.9, 1.84, 1.5, { c: G(165), t: 1, h: 0.4, r: 0.95 });
  glazing(P, 0.75, 0.95, 1.7, 1.38, { nx: 3, ny: 1, frame: '#4c4038', fw: 0.05, curtain: 3, curtainC: '#a59a84', grille: 1 });
  sill(P, 0.75, 2.45, 0.95, 1.0);
  ledge(P, 0.5, 2.7, 2.48, 0.11, 0.5);
  acUnit(P, 1.7, 0.4);
  pipe(P, 2.95, 0, P.H, '#6a655e');
});
function resBalcony(P: Painter, k: number) { // recessed balcony boxed in with a grille
  plaster(P, WALL, 1.1); floorLine(P, 0.14);
  P.rect(0.3, 0.12, 2.6, 2.5, { c: '#1b1c1e', h: 0.14, r: 0.9 });
  P.clip(rectPath(0.3, 0.12, 2.6, 2.5), () => {
    glazing(P, k === 1 ? 0.45 : 1.5, 0.15, 1.2, 2.1, { nx: 2, ny: 1, frame: '#3a322b', curtain: k === 2 ? 1 : 3, curtainC: ['#6f6a5e', '#7a6f62', '#5f6a6a'][k] });
    P.gradV(0.3, 1.4, 2.6, 1.3, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.75)');
    P.rect(0.3, 0.12, 2.6, 1.0, { c: G(185), t: 1, h: 0.55, r: 0.93 });
    P.tone(0.3, 1.06, 2.6, 0.06, 'rgba(255,255,255,0.2)');
    const cl = ['#b9b4a6', '#8d5048', '#52708c', '#b8a25a', '#6c8767', '#b98a96', '#cfcbc0', '#77716a'];
    if (k !== 2) for (let x = 0.4 + P.rnd() * 0.5; x < 2.6; x += 0.32 + P.rnd() * 0.5) if (P.rnd() < 0.6) { const w = 0.22 + P.rnd() * 0.12, h = 0.4 + P.rnd() * 0.35; P.rect(x, 2.25 - h, w, h, { c: cl[(P.rnd() * cl.length) | 0], h: 0.5, r: 0.9 }); P.tone(x, 2.25 - h, w, h, 'rgba(0,0,0,0.25)'); }
    if (k === 2) { P.rect(0.45, 1.12, 0.3, 0.3, { c: '#8a5a3c', h: 0.5, r: 0.9 }); P.path((c) => c.ellipse(0.6, 1.62, 0.22, 0.26, 0, 0, Math.PI * 2), { c: '#3f6a3a', h: 0.5, r: 0.9 }); }
    for (let x = 0.3; x <= 2.9; x += 0.12) P.rect(x, 1.12, 0.016, 1.5, { c: '#34332f', g: 0.1, h: 0.6, r: 0.6 });
    for (let y = 1.5; y < 2.6; y += 0.5) P.rect(0.3, y, 2.6, 0.02, { c: '#34332f', h: 0.6, r: 0.6 });
  });
  P.drips(0.3, 2.9, 0.12, 0.6, 14, 0.4);
  ledge(P, 0.2, 3.0, 2.62, 0.1, 0.0);
}
for (let k = 0; k < 3; k++) def(k ? 'resBalc' + k : 'resBalc', 3.2, 3.2, (P) => resBalcony(P, k));
def('resGnd', 3.2, 3.4, (P) => { // compound-side ground floor
  plaster(P, WALL, 1.2);
  glazing(P, 0.8, 1.2, 1.6, 1.25, { nx: 3, ny: 1, frame: '#4c4038', grille: 2, curtain: 3, curtainC: '#7b7364' });
  sill(P, 0.8, 2.4, 1.2, 1.0);
  ledge(P, 0.55, 2.65, 2.6, 0.11, 0.45);
  dado(P, 0.9, 0.25);
}, 'g');

// ---- modern offices and towers ---------------------------------------------------------- bay 3.2 x floor 3.4
def('offRibbon', 3.2, 3.4, (P) => { // ribbon window over a stained concrete spandrel
  concrete(P);
  P.rect(0, 1.02, P.W, 1.62, { c: '#3d4347', h: 0.36, r: 0.5 });
  glazing(P, 0.0, 1.05, 1.6, 1.56, { nx: 1, frame: '#5c6166', fw: 0.04, curtain: P.rnd() < 0.5 ? 4 : 0, curtainC: '#a9a695', glass: '#1f2d36' });
  glazing(P, 1.6, 1.05, 1.6, 1.56, { nx: 1, frame: '#5c6166', fw: 0.04, curtain: 0, glass: '#1f2d36' });
  ledge(P, 0, P.W, 2.64, 0.1, 0.0, TRIMLO);
  P.shadowBelow(0, P.W, 1.02, 0.12, 0.4);
  P.drips(0, P.W, 1.02, 1.0, 26, 0.45);
  floorLine(P, 0.1);
});
def('offGrid', 3.2, 3.4, (P) => { // window set deep in a concrete egg-crate
  concrete(P);
  P.rect(0.3, 0.42, 2.6, 2.72, { c: '#23272a', h: 0.12, r: 0.9 });
  P.rect(0.36, 0.45, 2.48, 0.85, { c: G(178), t: 1, h: 0.2, r: 0.9 });
  glazing(P, 0.36, 1.3, 2.48, 1.72, { nx: 2, ny: 1, transom: 0.5, frame: '#4d5358', fw: 0.045, glass: '#1f2d36', curtain: P.rnd() < 0.5 ? 4 : 1, curtainC: '#b1ad9d' });
  P.gradV(0.3, 2.5, 2.6, 0.64, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.7)');
  P.gradH(0.3, 0.42, 0.45, 2.72, 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
  P.drips(0.3, 2.9, 0.42, 0.42, 14, 0.4);
  P.tone(0, 0.0, P.W, 0.03, 'rgba(0,0,0,0.25)');
});
def('offGridAC', 3.2, 3.4, (P) => {
  concrete(P);
  P.rect(0.3, 0.42, 2.6, 2.72, { c: '#23272a', h: 0.12, r: 0.9 });
  P.rect(0.36, 0.45, 2.48, 0.85, { c: G(178), t: 1, h: 0.2, r: 0.9 });
  glazing(P, 0.36, 1.3, 2.48, 1.72, { nx: 3, ny: 1, frame: '#4d5358', fw: 0.045, glass: '#1f2d36', curtain: 3, curtainC: '#9a9788' });
  P.gradV(0.3, 2.5, 2.6, 0.64, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.7)');
  P.gradH(0.3, 0.42, 0.45, 2.72, 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
  acUnit(P, 1.9, 0.62, 0.75, 0.5);
  P.drips(0.3, 2.9, 0.42, 0.42, 14, 0.4);
  P.tone(0, 0.0, P.W, 0.03, 'rgba(0,0,0,0.25)');
});
function curtainWall(P: Painter, blinds: number) {
  const gm: Mat = { c: G(150), t: 1, g: 1, h: 0.4, r: 0.05 };
  P.rect(0, 0, P.W, P.H, gm);
  P.rect(0, 0, P.W, 0.95, { c: G(105), t: 1, g: 0.55, h: 0.42, r: 0.12 }); // opaque spandrel glass
  P.gradV(0, 0.95, P.W, P.H - 0.95, 'rgba(0,0,0,0.30)', 'rgba(255,255,255,0.16)');
  for (let i = 0; i < 2; i++) if (P.rnd() < blinds) { const x = i * 1.6 + 0.04, hh = 0.6 + P.rnd() * 1.4; P.rect(x, P.H - hh, 1.52, hh, { c: '#b5b2a6', g: 0.9, h: 0.4, r: 0.15 }); for (let y = P.H - hh; y < P.H; y += 0.07) P.tone(x, y, 1.52, 0.015, 'rgba(0,0,0,0.2)'); }
  const mm: Mat = { c: '#50555a', h: 0.55, r: 0.4 };
  P.rect(-0.03, 0, 0.06, P.H, mm); P.rect(1.57, 0, 0.06, P.H, mm); P.rect(P.W - 0.03, 0, 0.06, P.H, mm);
  P.rect(0, 0.92, P.W, 0.05, mm); P.rect(0, -0.025, P.W, 0.05, mm); P.rect(0, P.H - 0.025, P.W, 0.05, mm);
}
def('offCurtainA', 3.2, 3.4, (P) => curtainWall(P, 0.3));
def('offCurtainB', 3.2, 3.4, (P) => curtainWall(P, 0.9));
def('offFin', 3.2, 3.4, (P) => { // slit windows between concrete fins
  concrete(P);
  for (const x of [0.3, 1.9]) {
    P.rect(x - 0.06, 0.3, 1.12, 2.85, { c: '#23272a', h: 0.14, r: 0.9 });
    glazing(P, x, 0.36, 1.0, 2.7, { nx: 2, ny: 2, frame: '#4d5358', fw: 0.04, glass: '#1f2d36', curtain: P.rnd() < 0.5 ? 4 : 0, curtainC: '#aaa697' });
    P.drips(x, x + 1.0, 0.3, 0.3, 6, 0.4);
  }
  P.tone(0, 0.0, P.W, 0.03, 'rgba(0,0,0,0.25)');
});
def('towerWin', 3.2, 3.2, (P) => { // tower flat: sliding window, AC ledge
  plaster(P, WALL, 0.9); floorLine(P, 0.12);
  P.rect(0.55, 0.92, 2.1, 1.5, { c: G(165), t: 1, h: 0.4, r: 0.95 });
  glazing(P, 0.62, 0.98, 1.96, 1.38, { nx: 3, ny: 1, frame: '#b4b1a8', fw: 0.045, curtain: 2, curtainC: '#958c7b' });
  sill(P, 0.62, 2.58, 0.98, 1.0);
  ledge(P, 0.4, 2.8, 2.48, 0.12, 0.45);
  ledge(P, 1.9, 2.9, 0.34, 0.08, 0.25);
  acUnit(P, 2.0, 0.42, 0.75, 0.48);
});
def('towerWinB', 3.2, 3.2, (P) => { // bathroom vents and the drainage stack
  plaster(P, WALL, 0.9); floorLine(P, 0.12);
  glazing(P, 0.5, 0.98, 1.3, 1.38, { nx: 2, ny: 1, frame: '#b4b1a8', fw: 0.045, curtain: 3, curtainC: '#86806f' });
  sill(P, 0.5, 1.8, 0.98, 1.0);
  ledge(P, 0.3, 2.0, 2.48, 0.12, 0.45);
  glazing(P, 2.25, 1.75, 0.5, 0.6, { nx: 1, ny: 3, frame: '#8f8d85', fw: 0.03, glass: '#53605f' });
  sill(P, 2.25, 2.75, 1.75, 1.0);
  pipe(P, 2.05, 0, P.H, '#77716a'); pipe(P, 2.95, 0, P.H, '#5f5a55');
});
def('towerBalc', 3.2, 3.2, (P) => { // sliding doors to a balcony
  plaster(P, WALL, 0.9); floorLine(P, 0.12);
  P.rect(0.3, 0.08, 2.6, 2.4, { c: G(160), t: 1, h: 0.38, r: 0.95 });
  glazing(P, 0.4, 0.1, 2.4, 2.3, { nx: 3, ny: 1, frame: '#8e8b84', fw: 0.05, curtain: 2, curtainC: '#9b927f' });
  ledge(P, 0, P.W, 2.6, 0.12, 0.5);
  P.gradV(0, 0, P.W, 1.1, 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0)');
});
def('towerCore', 3.2, 3.2, (P) => { // blank lift-core panel with a ladder of vents
  concrete(P); floorLine(P, 0.12);
  P.rect(1.3, 0, 0.6, P.H, { c: G(170), t: 1, h: 0.4, r: 0.95 });
  for (let y = 0.25; y < P.H; y += 0.8) { P.rect(1.38, y, 0.44, 0.4, { c: '#20252a', g: 0.8, h: 0.2, r: 0.3 }); for (let yy = y + 0.05; yy < y + 0.4; yy += 0.07) P.tone(1.38, yy, 0.44, 0.025, 'rgba(120,120,110,0.5)'); }
  P.drips(0, P.W, P.H, 2.4, 10, 0.25);
});
def('gndLobby', 3.2, 4.0, (P) => { // glazed office lobby under a canopy
  concrete(P);
  P.rect(0.15, 0, 2.9, 3.1, { c: '#2b2f33', h: 0.3, r: 0.6 });
  glazing(P, 0.2, 0.12, 2.8, 2.9, { nx: 2, ny: 1, transom: 0.7, frame: '#6a7076', fw: 0.06, glass: '#22303a' });
  P.clip(rectPath(0.3, 0.2, 2.6, 2.0), () => { P.rect(0.5, 0.2, 0.9, 0.9, { c: '#5a4632', g: 1, h: 0.26, r: 0.2 }); P.rect(1.9, 0.2, 0.25, 1.5, { c: '#3e6b3f', g: 1, h: 0.26, r: 0.2 }); });
  ledge(P, 0, P.W, 3.25, 0.28, 0.6, { c: G(215), t: 1, h: 0.85, r: 0.9 });
  step(P, 0, P.W, 0.12);
}, 'g');
def('gndPilotis', 3.2, 4.0, (P) => { // open stilt parking
  concrete(P);
  P.rect(0.32, 0, 2.56, 3.2, { c: '#101113', h: 0.05, r: 0.95 });
  P.clip(rectPath(0.32, 0, 2.56, 3.2), () => {
    P.gradV(0.32, 0, 2.56, 1.6, 'rgba(90,86,78,0.55)', 'rgba(0,0,0,0)');
    P.rect(1.0, 0.25, 1.5, 0.75, { c: '#3d4146', h: 0.06, r: 0.4 }); P.rect(1.2, 0.95, 1.0, 0.45, { c: '#2a2e33', h: 0.06, r: 0.3 });
    P.gradV(0.32, 2.2, 2.56, 1.0, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.8)');
  });
  ledge(P, 0, P.W, 3.2, 0.3, 0.0, TRIMLO);
  P.gradV(0, 0, 0.32, 0.5, 'rgba(25,18,10,0.5)', 'rgba(25,18,10,0)');
}, 'g');
def('gndCompound', 3.2, 4.0, (P) => { // solid podium with louvres
  concrete(P);
  P.rect(0.4, 1.7, 2.4, 1.1, { c: '#3a3d40', h: 0.3, r: 0.6 });
  for (let y = 1.74; y < 2.78; y += 0.1) { P.rect(0.44, y, 2.32, 0.05, { c: '#7d8084', h: 0.45, r: 0.5 }); }
  ledge(P, 0, P.W, 3.3, 0.2, 0.4, TRIMLO);
  dado(P, 1.0, 0.22); P.drips(0.4, 2.8, 1.7, 0.8, 8, 0.3);
}, 'g');

// ---- sheds and godowns ------------------------------------------------------------------ bay 4 x 4.2
def('shedCorr', 4, 4.2, (P) => { corrugated(P); }, 'b');
def('shedCorrWin', 4, 4.2, (P) => {
  corrugated(P);
  P.rect(0.4, 2.7, 3.2, 0.9, { c: '#2d3133', h: 0.3, r: 0.7 });
  for (let x = 0.45; x < 3.55; x += 0.8) glazing(P, x, 2.75, 0.74, 0.8, { nx: 2, ny: 2, frame: '#4a4d4c', fw: 0.035, glass: '#4a5856' });
  P.drips(0.4, 3.6, 2.7, 1.2, 20, 0.4, '96,50,22');
}, 'g');
def('shedStone', 4, 4.2, (P) => {
  stone(P, 0.35, 0.57);
  P.tone(0, 0, P.W, P.H, 'rgba(0,0,0,0.12)');
  vicSurround(P, 1.5, 2.1, 1.0, 1.3, 0.5, 0.14);
  glazing(P, 1.5, 2.1, 1.0, 1.3, { arch: 0.5, nx: 2, ny: 2, frame: '#3a3330', grille: 1, glass: '#1d2224' });
  sill(P, 1.45, 2.55, 2.1, 1.0, TRIMLO);
  P.gradV(0, 0, P.W, 0.8, 'rgba(25,20,14,0.5)', 'rgba(25,20,14,0)');
  P.drips(0, P.W, P.H, 1.6, 20, 0.3);
}, 'b');
def('shedDoor', 4, 4.2, (P) => { // big sliding steel door
  corrugated(P);
  P.rect(0.3, 0, 3.4, 3.55, { c: '#3a3c3b', h: 0.4, r: 0.6 });
  for (let i = 0; i < 2; i++) {
    const x = 0.36 + i * 1.66;
    P.rect(x, 0.04, 1.62, 3.42, { c: i ? '#5b6a70' : '#566368', h: 0.34, r: 0.55 });
    for (let xx = x + 0.1; xx < x + 1.6; xx += 0.19) P.tone(xx, 0.04, 0.03, 3.42, 'rgba(0,0,0,0.22)');
    P.rect(x, 1.7, 1.62, 0.08, { c: '#3d4649', h: 0.42, r: 0.5 });
    for (let k = 0; k < 4; k++) P.blotch(x + P.rnd() * 1.6, P.rnd() * 3.4, 0.25 + P.rnd() * 0.4, '110,58,26', 0.3);
  }
  P.rect(0.2, 3.5, 3.6, 0.12, STEEL);
  P.shadowBelow(0.3, 3.7, 3.5, 0.3, 0.5);
  P.gradV(0.3, 0, 3.4, 0.6, 'rgba(30,22,14,0.5)', 'rgba(0,0,0,0)');
}, 'g');

// ---- huts and small structures ---------------------------------------------------------- bay 2.6 x 2.7
def('hutWall', 2.6, 2.7, (P) => {
  plaster(P, WALL, 1.6);
  glazing(P, 0.8, 1.0, 0.9, 0.9, { nx: 2, ny: 1, frame: '#4f6a86', curtain: 3, curtainC: ['#a44a3a', '#c9b045', '#5d8a9a'][(P.rnd() * 3) | 0], grille: 1 });
  sill(P, 0.8, 1.7, 1.0, 1.0, TRIMLO);
  brickPatch(P, P.rnd() * 1.6, 0.05, 1.0, 0.5);
  dado(P, 0.55, 0.3);
  tinChhajja(P, 0.6, 1.9, 2.0);
}, 'b');
def('hutDoor', 2.6, 2.7, (P) => {
  plaster(P, WALL, 1.6);
  P.rect(0.75, 0, 1.0, 2.05, { c: '#2e2620', h: 0.4, r: 0.8 });
  P.rect(0.82, 0.1, 0.86, 1.9, { c: '#0f1012', g: 0.6, h: 0.1, r: 0.8 });
  P.rect(0.82, 0.1, 0.5, 1.9, { c: ['#3f7f9a', '#4a6a4a', '#7f5a3a'][(P.rnd() * 3) | 0], h: 0.4, r: 0.7 });
  P.tone(0.82, 0.1, 0.5, 1.9, 'rgba(0,0,0,0.15)'); P.speckle(0.82, 0.1, 0.5, 1.9, 20, 0.2, 0.06);
  P.path((c) => c.ellipse(2.15, 0.45, 0.25, 0.45, 0, 0, Math.PI * 2), { c: '#2f62a0', h: 0.9, r: 0.45 }); // water drum
  P.tone(2.0, 0.2, 0.08, 0.5, 'rgba(255,255,255,0.2)');
  step(P, 0.6, 1.9, 0.1); dado(P, 0.5, 0.3);
  tinChhajja(P, 0.5, 2.0, 2.15);
}, 'g');
def('hutTin', 2.6, 2.7, (P) => { // patchwork of sheets
  corrugated(P, { c: G(190), t: 1, h: 0.5, r: 0.6 }, 0.1);
  for (const x of [0.87, 1.74]) { P.tone(x, 0, 0.02, P.H, 'rgba(0,0,0,0.35)'); P.tone(x + 0.02, 0, 0.87, P.H, `rgba(${P.rnd() < 0.5 ? '0,0,0' : '255,255,255'},${(0.04 + P.rnd() * 0.08).toFixed(3)})`); }
  P.gradV(0, 0, P.W, 0.5, 'rgba(40,28,16,0.5)', 'rgba(40,28,16,0)');
}, 'b');

// ---- under construction ------------------------------------------------------------------ 3.2 x 3.2
def('conFrame', 3.2, 3.2, (P) => {
  P.rect(0, 0, P.W, P.H, { c: '#121314', h: 0.08, r: 0.95 });
  P.gradV(0, 0, P.W, P.H, 'rgba(120,112,100,0.3)', 'rgba(0,0,0,0)');
  P.rect(0, 0, P.W, 0.32, CONC); P.rect(0, 0, 0.3, P.H, CONC); P.rect(P.W - 0.3, 0, 0.3, P.H, CONC);
  P.rect(0.6, 0.32, 0.12, P.H, { c: '#6a665c', h: 0.3, r: 0.9 }); P.rect(2.1, 0.32, 0.12, P.H, { c: '#6a665c', h: 0.3, r: 0.9 });
  P.speckle(0, 0, P.W, 0.32, 40, 0.12, 0.05); P.drips(0, P.W, 0, 0.001, 1, 0);
  const bam: Mat = { c: '#a08a55', h: 0.9, r: 0.8 };
  for (const x of [0.9, 2.5]) P.rect(x, 0, 0.06, P.H, bam);
  for (const y of [0.9, 2.3]) P.rect(0, y, P.W, 0.05, bam);
  P.stroke((c) => { c.moveTo(0.9, 0.9); c.lineTo(2.5, 2.3); }, 0.045, bam);
  if (P.rnd() < 0.99) { P.rect(1.0, 0.0, 1.45, P.H, { c: '#3d7a55', h: 0.88, r: 0.9 }); P.speckle(1.0, 0, 1.45, P.H, 80, 0.12, 0.08); for (let y = 0; y < P.H; y += 0.5) P.tone(1.0, y, 1.45, 0.03, 'rgba(0,0,0,0.2)'); }
}, 'b');

// ------------------------------------------------------------------------------------------ build

export interface TileSet { a: THREE.DataArrayTexture; b: THREE.DataArrayTexture; ga: THREE.DataArrayTexture; gb: THREE.DataArrayTexture; debug?: { upper: HTMLCanvasElement[]; ground: HTMLCanvasElement[] } }

/** box-filter a stack of square RGBA layers down to half size */
function halve(src: Uint8Array, size: number, count: number): Uint8Array {
  const h = size / 2, out = new Uint8Array(count * h * h * 4);
  if (new Uint8Array(new Uint32Array([1]).buffer)[0] === 1 && src.byteOffset % 4 === 0) {
    // two channels at a time inside 32-bit words; same rounding as the byte loop below
    const s32 = new Uint32Array(src.buffer, src.byteOffset, src.length >> 2), o32 = new Uint32Array(out.buffer);
    const M = 0x00ff00ff, R = 0x00020002;
    for (let l = 0; l < count; l++) {
      const so = l * size * size, dof = l * h * h;
      for (let y = 0; y < h; y++) {
        let a = so + y * 2 * size, o = dof + y * h;
        for (let x = 0; x < h; x++, a += 2, o++) {
          const p = s32[a], q = s32[a + 1], r = s32[a + size], t = s32[a + size + 1];
          const lo = (((p & M) + (q & M) + (r & M) + (t & M) + R) >>> 2) & M;
          const hi = ((((p >>> 8) & M) + ((q >>> 8) & M) + ((r >>> 8) & M) + ((t >>> 8) & M) + R) >>> 2) & M;
          o32[o] = lo | (hi << 8);
        }
      }
    }
    return out;
  }
  for (let l = 0; l < count; l++) {
    const so = l * size * size * 4, dof = l * h * h * 4;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < h; x++) {
        const a = so + ((y * 2) * size + x * 2) * 4, b = a + 4, c = a + size * 4, d = c + 4, o = dof + (y * h + x) * 4;
        for (let k = 0; k < 4; k++) out[o + k] = (src[a + k] + src[b + k] + src[c + k] + src[d + k] + 2) >> 2;
      }
  }
  return out;
}

/** sizeU: pixels per upper-storey tile; sizeG: pixels per ground-floor tile (albedo; its data layers are half that when > sizeU) */
export function buildTiles(sizeU: number, sizeG: number, rnd: () => number, anisotropy: number, keep = false): TileSet {
  const mk = (data: Uint8Array, size: number, count: number, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(data, size, size, count);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    // v is wrapped by the shader; clamping it stops the top row of a storey filtering in the bottom row (door glass, plinth dirt)
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  };
  const paint = (defs: Def[], size: number) => {
    const P = new Painter(size, defs.length, rnd);
    defs.forEach((d, i) => { P.begin(i, d.w, d.h); d.draw(P); P.end(); });
    return { ...P.extract(defs.length), canvases: [P.cc.canvas, P.cd.canvas, P.ce.canvas] };
  };
  const u = paint(upper, sizeU), g = paint(ground, sizeG);
  const gbData = sizeG > sizeU ? halve(g.b, sizeG, ground.length) : g.b;
  return {
    a: mk(u.a, sizeU, upper.length, true), b: mk(u.b, sizeU, upper.length, false),
    ga: mk(g.a, sizeG, ground.length, true), gb: mk(gbData, sizeG > sizeU ? sizeG / 2 : sizeG, ground.length, false),
    debug: keep ? { upper: u.canvases, ground: g.canvases } : undefined,
  };
}

/** geometry placement constants shared with the mesh builder (metres within a storey) */
export const DECO = { head: DECO_HEAD + 0.06, sill: DECO_SILL };
