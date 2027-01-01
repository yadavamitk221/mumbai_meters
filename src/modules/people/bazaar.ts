// The market clutter of the bazaar streets: handcarts of produce, cloth stalls, pavement spreads, sack piles,
// garment racks, parasols and tarpaulins. There are far too many of these to keep in the ordinary prop tiles (which are
// drawn out to 500 m), so every placed model is baked once into one shared vertex buffer and only the ones near the
// camera and inside its field of view are put in the (small, rewritten) index buffer: one draw call, a bounded number
// of triangles however dense the market is.
import * as THREE from 'three';
import { PropBuilder, type Template } from './props';
import type { View } from './view';

export interface KitItem {
  t: Template;
  /** length along the kerb, depth across the footpath */
  w: number; d: number;
  /** tall / bright enough to be worth drawing at a distance */
  far: boolean;
  /** the seller squats among the goods instead of standing at the end of the counter */
  squat: boolean;
  /** has a seller at all */
  vendor: boolean;
}
export interface Kit { cart: KitItem[]; cloth: KitItem[]; ground: KitItem[]; sacks: KitItem[]; ware: KitItem[]; crates: KitItem[]; rack: KitItem[]; flowers: KitItem[]; roadCart: KitItem[] }

const WOOD = 0x7a5a38, WOOD_D = 0x4f3a26, TYRE = 0x1c1c1e, POLE = 0x6a5a40, CANE = 0xb9955a, JUTE = 0xa8925f, CARTON = 0xb08a5a, STEEL = 0xb4b8bc;
/** sun-faded, dusty version of a colour: nothing in a street market is factory-bright */
function mute(hex: number, sat: number, val: number): number {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255, l = 0.3 * r + 0.59 * g + 0.11 * b;
  const f = (c: number) => Math.max(0, Math.min(255, Math.round((l + (c - l) * sat) * val)));
  return (f(r) << 16) | (f(g) << 8) | f(b);
}
const TARP = [0x2f5fae, 0x2a6a9a, 0xcdb73a, 0xdcd6c2, 0x3f7a4a, 0xb8541f, 0x8a8f94, 0x2f5fae, 0xdcd6c2].map((c) => mute(c, 0.62, 0.86));
const PARASOL: [number, number][] = ([[0xb8281f, 0xe4dcc8], [0x1f64a4, 0xe4dcc8], [0x2f7432, 0xe2d288], [0xd08a1a, 0x8a2a1a], [0x6f3aa4, 0xddd4bc], [0xe4dcc8, 0x2a648a], [0x1f8a84, 0xe0c23a]] as [number, number][]).map((c) => [mute(c[0], 0.68, 0.86), mute(c[1], 0.68, 0.86)]);
const PRODUCE = [0xa83420, 0x8f4a66, 0xa88a5c, 0x4a7430, 0xc8b43c, 0xd08428, 0xccae34, 0x4a2c56, 0xcfcbb0, 0x44843a, 0xc8642a, 0x5a8e3e, 0x762c24, 0xc0b878].map((c) => mute(c, 0.88, 0.92));
const FABRIC = [0xb62a66, 0x22408a, 0xcf9a14, 0x1f7549, 0xa8203a, 0x14606c, 0xe3d5b4, 0x5a2b80, 0xd57389, 0xc2571f, 0x2c8580, 0xd8b23a, 0xe8e4da, 0x3a7a2a, 0x1c1c22, 0xd0d8e0].map((c) => mute(c, 0.74, 0.88));
const PLASTIC = [0xc0281f, 0x1f6fbf, 0x2f9a4a, 0xe0b21a, 0xd8408a, 0xe8701a, 0x3ab0b0, 0x7a3ab0].map((c) => mute(c, 0.78, 0.86));
const MARIGOLD = [0xe08a12, 0xe8a21a, 0xd97a0e, 0xf0b428, 0xe8e0d0, 0xb8283a].map((c) => mute(c, 0.9, 0.9));

const pick = <T,>(a: T[], k: number): T => a[((k % a.length) + a.length) % a.length];

/** cart wheel, axle along z: a tyre with one visible face (`out` = +1 / -1, the way that face looks) */
function wheel(p: PropBuilder, x: number, z: number, r: number, out: number, n = 8): void {
  const disc: number[][] = [[x, r, z + out * 0.028, 0, 0, out, 14]], rim: number[][] = [], di: number[] = [], ri: number[] = [];
  for (let j = 0; j < n; j++) {
    const a = (j / n) * Math.PI * 2 + 0.39, c = Math.cos(a), s = Math.sin(a), j2 = (j + 1) % n;
    disc.push([x + c * r, r + s * r, z + out * 0.028, 0, 0, out, 1]);
    rim.push([x + c * r, r + s * r, z - 0.028, c, s, 0, 1], [x + c * r, r + s * r, z + 0.028, c, s, 0, 1]);
    if (out > 0) di.push(0, 1 + j, 1 + j2); else di.push(0, 1 + j2, 1 + j);
    ri.push(j * 2, j2 * 2, j * 2 + 1, j2 * 2, j2 * 2 + 1, j * 2 + 1);
  }
  p.patch(disc, di, TYRE).patch(rim, ri, TYRE);
}

/** thin bamboo pole (three sides, no caps) */
function pole(p: PropBuilder, x: number, z: number, h: number, y0 = 0, hex = POLE): void {
  p.cyl(x, y0, z, 0.022, 0.018, h - y0, hex, 3, 'y', false);
}

/** market umbrella on a pole; the canopy is seen from above and below */
function parasol(p: PropBuilder, cx: number, cz: number, h: number, R: number, c: [number, number], tilt = 0): void {
  pole(p, cx, cz, h, 0, 0x4a4a4c);
  const ax = cx + tilt * 0.25, az = cz, n = 6;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 + 0.3, a1 = ((i + 1) / n) * Math.PI * 2 + 0.3;
    const y0 = h - 0.3 - Math.cos(a0) * tilt * R * 0.3, y1 = h - 0.3 - Math.cos(a1) * tilt * R * 0.3;
    p.tri([ax, h + 0.04, az], [cx + Math.cos(a1) * R, y1, cz + Math.sin(a1) * R], [cx + Math.cos(a0) * R, y0, cz + Math.sin(a0) * R], c[i % 2], true, 0.55);
  }
}

/** tarpaulin stretched between a back edge and a front edge (z0 / y0 = back) */
function tarp(p: PropBuilder, x0: number, x1: number, z0: number, y0: number, z1: number, y1: number, hex: number, sag = 0.06): void {
  p.quad([[x0, y1, z1], [x1, y1 - sag, z1], [x1, y0, z0], [x0, y0 - sag, z0]], hex, -1, true);
}

/** heap of loose produce: a low dome, mottled */
function mound(p: PropBuilder, x: number, y: number, z: number, rx: number, h: number, rz: number, hex: number, n = 6): void {
  const v: number[][] = [[x, y + h, z, 0, 1, 0]], idx: number[] = [];
  for (let j = 0; j < n; j++) { const a = (j / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); v.push([x + c * rx * 0.62, y + h * 0.74, z + s * rz * 0.62, c * 0.45, 0.89, s * 0.45]); }
  for (let j = 0; j < n; j++) { const a = (j / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); v.push([x + c * rx, y, z + s * rz, c * 0.85, 0.52, s * 0.85, 0.82]); }
  for (let j = 0; j < n; j++) {
    const j2 = (j + 1) % n;
    idx.push(0, 1 + j2, 1 + j, 1 + j, 1 + j2, 1 + n + j, 1 + j2, 1 + n + j2, 1 + n + j);
  }
  p.patch(v, idx, hex, 0.2);
}

function produceCart(p: PropBuilder, v: number): void {
  const L = 1.8, W = 0.86, h = 0.86;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(p, sx * (L / 2 - 0.3), sz * (W / 2 + 0.035), 0.28, sz);
  p.box(0, 0.58, 0, L / 2 - 0.3, 0.02, W / 2, 0x3a3a3c); // axles / under-frame
  p.box(0, h - 0.05, 0, L / 2, 0.05, W / 2, v % 3 ? WOOD : 0x4a6276);
  // neat piles, two rows deep
  const n = 3 + (v % 2);
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (L / n) * (i + 0.5), rx = L / n / 2 - 0.03;
    mound(p, x, h, -0.2, rx, 0.13 + ((i * 7 + v) % 3) * 0.03, 0.2, pick(PRODUCE, v * 3 + i * 5));
    mound(p, x + 0.04, h, 0.22, rx, 0.1 + ((i * 5 + v) % 3) * 0.03, 0.19, pick(PRODUCE, v * 3 + i * 5 + 7), 5);
  }
  if (v % 2 === 0) parasol(p, -L / 2 + 0.1, -W / 2 + 0.06, 2.3, 1.15, pick(PARASOL, v), 0.4);
}

function clothStall(p: PropBuilder, v: number): void {
  const L = 2.2;
  p.box(0, 0.39, 0.05, L / 2, 0.39, 0.38, pick([0x5a4a6a, 0x3a5a6a, 0x6a4a3a, 0x4a5a3a], v));
  for (let i = 0; i < 5; i++) {
    const hgt = 0.05 + ((i * 5 + v * 3) % 4) * 0.035;
    p.box(-0.86 + i * 0.43, 0.78 + hgt, 0.08 + ((i + v) % 2) * 0.05, 0.18, hgt, 0.27, pick(FABRIC, v * 5 + i * 3), ((i % 3) - 1) * 0.05);
  }
  // rail of hanging lengths behind the table, under a tarpaulin
  for (const sx of [-1, 1]) { pole(p, sx * (L / 2), -0.42, 2.15); pole(p, sx * (L / 2), 0.5, 1.95); }
  for (let i = 0; i < 6; i++) {
    const x = -0.92 + i * 0.37, drop = 0.75 + ((i * 3 + v) % 3) * 0.16;
    p.quad([[x - 0.15, 1.98 - drop, -0.4], [x + 0.15, 1.98 - drop, -0.4], [x + 0.15, 1.98, -0.4], [x - 0.15, 1.98, -0.4]], pick(FABRIC, v * 7 + i * 5 + 2), -1, true);
  }
  tarp(p, -L / 2 - 0.1, L / 2 + 0.1, -0.5, 2.16, 0.58, 1.96, pick(TARP, v));
}

function groundSpread(p: PropBuilder, v: number, slim: boolean): void {
  const L = 1.7, D = slim ? 0.56 : 0.8;
  p.quad([[-L / 2, 0.012, D / 2], [L / 2, 0.012, D / 2], [L / 2, 0.012, -D / 2], [-L / 2, 0.012, -D / 2]], pick([0x3a4f7a, 0x5a5040, 0x2f5f4a, 0x6a6a6e], v));
  const n = 4;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + 0.24 + i * ((L - 0.48) / (n - 1)), z = slim ? 0 : ((i + v) % 2 ? 0.14 : -0.12), r = slim ? 0.19 : 0.21;
    p.cyl(x, 0, z, r * 0.8, r, 0.13, CANE, 6, 'y', false);
    mound(p, x, 0.13, z, r * 0.96, 0.11, r * 0.96, pick(PRODUCE, v * 5 + i * 3 + 1));
  }
  if (!slim && v % 3 !== 1) parasol(p, -L / 2 + 0.05, -D / 2 + 0.1, 1.95, 1.0, pick(PARASOL, v + 2), 0.5);
}

function sackPile(p: PropBuilder, v: number): void {
  const sack = (x: number, y: number, z: number) => p.blob(x, y, z, 0.36, 0.15, 0.23, v % 3 === 2 ? 0xc9c4b2 : JUTE, 6, 3, 0.1);
  sack(-0.38, 0.15, 0); sack(0.36, 0.15, 0.02); sack(0, 0.43, 0);
  if (v % 2) sack(-0.02, 0.7, 0.01);
  p.box(0.86, 0.19, -0.02, 0.22, 0.19, 0.2, CARTON, 0.15);
  if (v % 3 !== 0) p.box(0.84, 0.55, 0, 0.2, 0.17, 0.19, CARTON, -0.1);
}

function wareStall(p: PropBuilder, v: number): void {
  const L = 1.8;
  p.box(0, 0.36, 0, L / 2, 0.36, 0.36, pick([0x3a4a5a, 0x5a3a2a, 0x2f4a3a], v));
  // nested buckets and basins in loud plastic, a few steel pots
  for (let i = 0; i < 3; i++) p.cyl(-0.62 + i * 0.42, 0.72, -0.08, 0.13, 0.17, 0.34 + ((i + v) % 3) * 0.1, pick(PLASTIC, v * 3 + i * 2), 6);
  for (let i = 0; i < 2; i++) p.cyl(-0.4 + i * 0.5, 0.72, 0.2, 0.14, 0.2, 0.11, pick(PLASTIC, v + i * 3 + 4), 6);
  for (let i = 0; i < 2; i++) mound(p, 0.62, 0.8 + i * 0.1, -0.05 + i * 0.02, 0.17 - i * 0.03, 0.12, 0.17 - i * 0.03, STEEL);
  for (const sx of [-1, 1]) pole(p, sx * (L / 2), 0.42, 1.95);
  for (const sx of [-1, 1]) pole(p, sx * (L / 2), -0.38, 2.1);
  tarp(p, -L / 2 - 0.1, L / 2 + 0.1, -0.46, 2.12, 0.5, 1.96, pick(TARP, v + 3));
}

function crateStack(p: PropBuilder, v: number): void {
  // fruit boxes on the pavement, the front ones tipped up to show what is in them
  const crate = (x: number, y: number, z: number, hex: number) => {
    p.box(x, y, z, 0.27, 0.11, 0.2, 0xb89a68);
    p.box(x, y + 0.115, z, 0.24, 0.02, 0.17, hex);
  };
  crate(-0.45, 0.11, 0, pick(PRODUCE, v * 3)); crate(0.14, 0.11, 0, pick(PRODUCE, v * 3 + 5)); crate(-0.16, 0.34, -0.02, pick(PRODUCE, v * 3 + 9));
  if (v % 2) crate(0.72, 0.11, 0.02, pick(PRODUCE, v * 3 + 2));
  if (v % 3 === 0) parasol(p, -0.75, -0.18, 2.0, 0.95, pick(PARASOL, v + 4), 0.4);
}

function garmentRack(p: PropBuilder, v: number): void {
  const L = 2.0;
  for (const sx of [-1, 1]) pole(p, sx * (L / 2), 0, 1.9);
  p.box(0, 1.88, 0, L / 2 + 0.05, 0.014, 0.014, POLE);
  for (let i = 0; i < 8; i++) {
    const x = -0.88 + i * 0.25, drop = 0.62 + ((i * 5 + v) % 4) * 0.13, z = ((i % 2) - 0.5) * 0.04;
    p.quad([[x - 0.12, 1.86 - drop, z], [x + 0.12, 1.86 - drop, z], [x + 0.1, 1.86, z], [x - 0.1, 1.86, z]], pick(FABRIC, v * 3 + i * 7), -1, true);
  }
}

function flowerSpread(p: PropBuilder, v: number): void {
  const L = 1.6;
  p.quad([[-L / 2, 0.012, 0.28], [L / 2, 0.012, 0.28], [L / 2, 0.012, -0.28], [-L / 2, 0.012, -0.28]], 0x4a5a7a);
  for (let i = 0; i < 3; i++) {
    const x = -0.5 + i * 0.5;
    p.cyl(x, 0, 0.02, 0.19, 0.23, 0.12, CANE, 6, 'y', false);
    mound(p, x, 0.12, 0.02, 0.22, 0.1, 0.22, pick(MARIGOLD, v + i));
  }
  for (const sx of [-1, 1]) pole(p, sx * 0.78, -0.22, 1.45);
  p.box(0, 1.43, -0.22, 0.8, 0.012, 0.012, POLE);
  for (let i = 0; i < 6; i++) p.cyl(-0.65 + i * 0.26, 0.8 + (i % 3) * 0.06, -0.22, 0.03, 0.03, 0.62 - (i % 3) * 0.06, pick(MARIGOLD, v + i * 2), 3, 'y', false);
}

/** long two-wheeled hand barrow resting on its prop leg, loaded; X is its length (it stands along the kerb) */
function barrow(p: PropBuilder, v: number): void {
  for (const sz of [-1, 1]) wheel(p, 0.1, sz * 0.36, 0.42, sz, 10);
  p.box(0, 0.66, 0, 1.15, 0.035, 0.34, WOOD);
  p.box(-1.45, 0.69, 0, 0.32, 0.02, 0.34, WOOD_D); // the two shafts read as one frame at street distance
  p.box(1.0, 0.31, 0, 0.03, 0.31, 0.25, WOOD_D);
  if (v % 3 === 0) {
    for (let i = 0; i < 3; i++) p.blob(-0.5 + i * 0.5, 0.86 + (i === 1 ? 0.26 : 0), 0, 0.36, 0.15, 0.25, JUTE, 6, 3, 0.1);
  } else {
    p.box(-0.55, 0.9, 0, 0.3, 0.2, 0.27, CARTON, 0.06); p.box(0.1, 0.88, 0, 0.28, 0.18, 0.28, CARTON, -0.05); p.box(0.72, 0.86, 0, 0.26, 0.16, 0.26, pick([CARTON, 0x8a8f94, 0x3a6a8a], v));
    if (v % 2) p.box(-0.2, 1.24, 0, 0.3, 0.16, 0.26, CARTON, 0.12);
  }
}

export function buildKit(pb: PropBuilder): Kit {
  const make = (n: number, fn: (p: PropBuilder, v: number) => void, w: number, d: number, far: (v: number) => boolean, squat = false, vendor = true): KitItem[] => {
    const out: KitItem[] = [];
    for (let v = 0; v < n; v++) out.push({ t: pb.capture((p) => fn(p, v)), w, d, far: far(v), squat, vendor });
    return out;
  };
  return {
    cart: make(8, produceCart, 1.8, 0.92, (v) => v % 2 === 0),
    cloth: make(6, clothStall, 2.3, 1.0, () => true),
    ground: [...make(6, (p, v) => groundSpread(p, v, false), 1.7, 0.8, (v) => v % 3 !== 1, true), ...make(4, (p, v) => groundSpread(p, v + 6, true), 1.7, 0.56, () => false, true)],
    sacks: make(6, sackPile, 2.0, 0.56, () => false, false, false),
    ware: make(5, wareStall, 1.9, 0.92, () => true),
    crates: make(6, crateStack, 1.7, 0.5, (v) => v % 3 === 0),
    rack: make(6, garmentRack, 2.1, 0.3, () => true),
    flowers: make(4, flowerSpread, 1.7, 0.56, () => false, true),
    roadCart: make(6, barrow, 3.2, 0.78, () => true, false, false),
  };
}

// ------------------------------------------------------------------------------------------------ renderer

const CELL = 48;
/** floats per placed item: x, y, z, heading, template index, far flag, shade */
const IS = 7;

export class Clutter {
  private templates: Template[] = [];
  private tIndex = new Map<Template, number>();
  private item: number[] = [];
  private grid = new Map<number, number[]>();
  // what is drawn now: rewritten whenever the camera has moved or turned enough
  private pos!: Float32Array; private nrm!: Int8Array; private col!: Uint8Array; private uv!: Float32Array; private idx!: Uint32Array;
  private geo: THREE.BufferGeometry | null = null;
  mesh: THREE.Mesh | null = null;
  count = 0;
  /** triangles of everything placed, and of what is drawn now */
  tris = 0; shown = 0; shownItems = 0;
  private nearIdx = 0; private allIdx = 0;
  private lastX = 1e9; private lastZ = 1e9; private lastFx = 0; private lastFz = 0; private timer = 0;
  private cand = new Int32Array(1024); private candD = new Float32Array(1024); private order: number[] = [];

  /** farthest a bright / tall item and an ordinary item are drawn, and the most triangles ever drawn */
  constructor(private rFar: number, private rNear: number, private maxTris: number) {}

  add(t: Template, x: number, y: number, z: number, heading: number, far: boolean, shade = 1): void {
    let ti = this.tIndex.get(t);
    if (ti === undefined) { ti = this.templates.length; this.templates.push(t); this.tIndex.set(t, ti); }
    const id = this.count++;
    this.item.push(x, y, z, heading, ti, far ? 1 : 0, shade);
    const key = (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
    let a = this.grid.get(key);
    if (!a) this.grid.set(key, (a = []));
    a.push(id);
    this.tris += t.idx.length / 3;
  }

  build(scene: THREE.Object3D, mat: THREE.Material, shadows: boolean): void {
    if (!this.count) return;
    // boxes and two-sided sheets carry about two vertices per triangle
    const maxV = Math.ceil(this.maxTris * 2.3);
    this.pos = new Float32Array(maxV * 3); this.nrm = new Int8Array(maxV * 3); this.col = new Uint8Array(maxV * 3); this.uv = new Float32Array(maxV * 2);
    this.idx = new Uint32Array(this.maxTris * 3);
    const g = this.geo = new THREE.BufferGeometry();
    const dyn = (a: THREE.BufferAttribute) => { a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', dyn(new THREE.BufferAttribute(this.pos, 3)));
    g.setAttribute('normal', dyn(new THREE.BufferAttribute(this.nrm, 3, true)));
    g.setAttribute('color', dyn(new THREE.BufferAttribute(this.col, 3, true)));
    g.setAttribute('uv', dyn(new THREE.BufferAttribute(this.uv, 2)));
    g.setIndex(dyn(new THREE.BufferAttribute(this.idx, 1)));
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1e5);
    const m = this.mesh = new THREE.Mesh(g, mat);
    m.name = 'people-bazaar';
    m.frustumCulled = false;
    m.receiveShadow = true; m.castShadow = shadows;
    m.matrixAutoUpdate = false;
    // only the nearest stalls (first in the buffers) go into the shadow map
    m.onBeforeShadow = () => { g.setDrawRange(0, this.nearIdx); };
    m.onAfterShadow = () => { g.setDrawRange(0, this.allIdx); };
    scene.add(m);
  }

  update(dt: number, v: View): void {
    const g = this.geo;
    if (!g) return;
    this.timer -= dt;
    const high = v.cy > 60;
    const cx = high ? v.focusX : v.cx, cz = high ? v.focusZ : v.cz;
    if (this.timer > 0 && Math.abs(cx - this.lastX) + Math.abs(cz - this.lastZ) < 3 && v.fx * this.lastFx + v.fz * this.lastFz > 0.993) return;
    this.timer = 1.5; this.lastX = cx; this.lastZ = cz; this.lastFx = v.fx; this.lastFz = v.fz;
    const it = this.item, rF = this.rFar * (high ? 1.3 : 1), rN = this.rNear * (high ? 1.3 : 1);
    const all = high || v.wide;
    let n = 0;
    if (v.cy < 700) {
      const c0x = Math.floor((cx - rF) / CELL), c1x = Math.floor((cx + rF) / CELL), c0z = Math.floor((cz - rF) / CELL), c1z = Math.floor((cz + rF) / CELL);
      for (let gx = c0x; gx <= c1x; gx++) for (let gz = c0z; gz <= c1z; gz++) {
        const a = this.grid.get((gx + 512) * 1024 + gz + 512);
        if (!a) continue;
        for (const id of a) {
          const o = id * IS, dx = it[o] - cx, dz = it[o + 2] - cz, d2 = dx * dx + dz * dz;
          const lim = it[o + 5] ? rF : rN;
          if (d2 > lim * lim) continue;
          if (!all && d2 > 400) { const dot = dx * v.fx + dz * v.fz; if (dot <= 0 || dot * dot < d2 * v.cosWide * v.cosWide) continue; }
          if (n >= this.cand.length) { const c = new Int32Array(n * 2); c.set(this.cand); this.cand = c; const d = new Float32Array(n * 2); d.set(this.candD); this.candD = d; }
          this.cand[n] = id; this.candD[n] = d2; n++;
        }
      }
    }
    const ord = this.order;
    ord.length = n;
    for (let i = 0; i < n; i++) ord[i] = i;
    const D = this.candD;
    ord.sort((a, b) => D[a] - D[b]);
    // bake the chosen ones, nearest first, into the buffers
    const P = this.pos, N = this.nrm, C = this.col, U = this.uv, I = this.idx, maxV = P.length / 3;
    let nv = 0, w = 0, near = 0, shown = 0;
    for (let k = 0; k < n; k++) {
      const o = this.cand[ord[k]] * IS, t = this.templates[it[o + 4]];
      const tv = t.pos.length / 3, ti = t.idx.length;
      if (w + ti > I.length || nv + tv > maxV) break;
      const x = it[o], y = it[o + 1], z = it[o + 2], cs = Math.cos(it[o + 3]), sn = Math.sin(it[o + 3]), shade = 255 * it[o + 6];
      const tp = t.pos, tn = t.nrm, tc = t.col, tu = t.uv;
      for (let i = 0, q = nv * 3, u = nv * 2; i < tv; i++, q += 3, u += 2) {
        const s = i * 3, lx = tp[s], lz = tp[s + 2], nx = tn[s], nz = tn[s + 2];
        P[q] = x + lx * cs + lz * sn; P[q + 1] = y + tp[s + 1]; P[q + 2] = z - lx * sn + lz * cs;
        N[q] = (nx * cs + nz * sn) * 127; N[q + 1] = tn[s + 1] * 127; N[q + 2] = (-nx * sn + nz * cs) * 127;
        const r = tc[s] * shade, gg = tc[s + 1] * shade, b = tc[s + 2] * shade;
        C[q] = r > 255 ? 255 : r; C[q + 1] = gg > 255 ? 255 : gg; C[q + 2] = b > 255 ? 255 : b;
        U[u] = tu[i * 2]; U[u + 1] = tu[i * 2 + 1];
      }
      const tidx = t.idx;
      for (let i = 0; i < ti; i++) I[w + i] = tidx[i] + nv;
      nv += tv; w += ti; shown++;
      if (D[ord[k]] < 24 * 24) near = w;
    }
    this.allIdx = w; this.nearIdx = near; this.shown = w / 3; this.shownItems = shown;
    g.setDrawRange(0, w);
    if (w > 0) {
      for (const name of ['position', 'normal', 'color', 'uv']) {
        const a = g.getAttribute(name) as THREE.BufferAttribute;
        a.clearUpdateRanges(); a.addUpdateRange(0, nv * a.itemSize); a.needsUpdate = true;
      }
      const ia = g.index!;
      ia.clearUpdateRanges(); ia.addUpdateRange(0, w); ia.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.mesh) this.mesh.removeFromParent();
    this.geo?.dispose();
  }
}
