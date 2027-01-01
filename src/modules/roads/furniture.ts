// Street furniture. Static props are merged into per-tile meshes that share the surface material (zero extra
// draw calls); only the things that change at run time (signal lamps, glows) are separate instanced objects.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import { LAYERS } from '../../core/types';
import { hash01 } from '../../core/rng';
import type { Light } from '../../core/signals';
import { makeTemplate } from './batch';
import type { DecalBatch, SurfBatch, Template } from './batch';
import { S, makeGlowMaterial } from './material';
import type { SharedUniforms } from './material';
import type { Geo, Net, Sample } from './net';
import { freeWidth } from './surfaces';
import type { PlazaInfo } from './surfaces';
import { ATLAS, DECAL, makeGlowTexture } from './textures';
import type { Rect } from './textures';
import type { MarkingInfo } from './markings';
import { STOP_AFTER_MOUTH } from './markings';

const Y_WALK = LAYERS.sidewalk;
const sm: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };
const sm2: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };

type Part = { geo: THREE.BufferGeometry; layer: number; rect: [number, number, number, number]; matrix?: THREE.Matrix4 };
const R = (r: Rect, flip = false): [number, number, number, number] => (flip ? [r[0], r[3], r[2], r[1]] : [r[0], r[1], r[2], r[3]]);
const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
/** open tapered tube standing on y = 0 */
const tube = (rTop: number, rBot: number, h: number, seg: number, rect: Rect, matrix?: THREE.Matrix4, layer: number = S.ATLAS): Part => ({ geo: new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, true).translate(0, h / 2, 0), layer, rect: R(rect, true), matrix });
const capped = (rTop: number, rBot: number, h: number, seg: number, rect: Rect, matrix?: THREE.Matrix4, layer: number = S.ATLAS): Part => ({ geo: new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, false).translate(0, h / 2, 0), layer, rect: R(rect, true), matrix });
const box = (w: number, h: number, d: number, rect: Rect, matrix?: THREE.Matrix4, layer: number = S.ATLAS): Part => ({ geo: new THREE.BoxGeometry(w, h, d), layer, rect: R(rect, true), matrix });
/** single flat panel facing +z */
const panel = (w: number, h: number, rect: Rect, matrix?: THREE.Matrix4, layer: number = S.ATLAS): Part => ({ geo: new THREE.PlaneGeometry(w, h), layer, rect: R(rect, true), matrix });

interface Templates { lamp: Template; lampSmall: Template; lampPost: Template; signal: Template; signalArm: Template; signPost: Template; bollard: Template; barricade: Template; shelter: Template; bin: Template; mast: Template; railing: Template }

function makeTemplates(): Templates {
  // street lamp: model faces +z (the arm reaches out over the road in +z)
  const lampParts = (h: number, reach: number): Part[] => [
    tube(0.1, 0.16, 0.9, 6, ATLAS.darkPole),
    tube(0.055, 0.095, h - 0.9, 6, ATLAS.steel, M(0, 0.9, 0)),
    tube(0.04, 0.05, reach + 0.1, 5, ATLAS.steel, M(0, h - 0.05, -0.05, Math.PI / 2 - 0.16, 0, 0)),
    box(0.3, 0.1, 0.78, ATLAS.steel, M(0, h + 0.16 * reach - 0.02, reach + 0.25, -0.1, 0, 0)),
    // the diffuser hangs below the housing: a lit lamp is seen from the side and from far off, not only from underneath
    box(0.24, 0.11, 0.64, ATLAS.lampLens, M(0, h + 0.16 * reach - 0.1, reach + 0.27, -0.1, 0, 0), S.LAMP),
  ];
  // signal head at the origin, facing +z
  const head = (x: number, y: number): Part[] => [
    box(0.34, 1.0, 0.22, ATLAS.black, M(x, y, 0)),
    panel(0.62, 1.28, ATLAS.backplate, M(x, y, -0.03)),
    panel(0.62, 1.28, ATLAS.black, M(x, y, -0.035, 0, Math.PI, 0)),
  ];
  const shelterParts: Part[] = [];
  for (const [x, z] of [[-2.2, 0.6], [2.2, 0.6], [-2.2, -0.65], [2.2, -0.65]]) shelterParts.push(tube(0.045, 0.045, 2.5, 5, ATLAS.steel, M(x, 0, z)));
  shelterParts.push(
    box(4.9, 0.07, 1.85, ATLAS.shelterRoof, M(0, 2.53, 0.05, 0.05, 0, 0)),
    panel(4.4, 1.5, ATLAS.shelterBack, M(0, 1.4, -0.65)),
    panel(4.4, 1.5, ATLAS.steel, M(0, 1.4, -0.66, 0, Math.PI, 0)),
    box(3.4, 0.05, 0.4, ATLAS.bench, M(0, 0.5, -0.35)),
    box(0.06, 0.5, 0.06, ATLAS.steel, M(-1.4, 0.25, -0.35)),
    box(0.06, 0.5, 0.06, ATLAS.steel, M(1.4, 0.25, -0.35)),
    // bus-stop flag
    tube(0.035, 0.035, 2.9, 5, ATLAS.steel, M(2.9, 0, 0.5)),
    panel(0.5, 0.5, ATLAS.busSign, M(2.9, 2.65, 0.54, 0, Math.PI / 2, 0)),
    panel(0.5, 0.5, ATLAS.busSign, M(2.9, 2.65, 0.54, 0, -Math.PI / 2, 0)),
  );
  const barricadeParts: Part[] = [
    panel(2.0, 0.62, ATLAS.barricade, M(0, 0.78, 0.02)),
    panel(2.0, 0.62, ATLAS.barricade, M(0, 0.78, -0.02, 0, Math.PI, 0)),
    box(0.045, 1.1, 0.045, ATLAS.yellow, M(-1.0, 0.55, 0)),
    box(0.045, 1.1, 0.045, ATLAS.yellow, M(1.0, 0.55, 0)),
    box(2.0, 0.045, 0.045, ATLAS.yellow, M(0, 1.1, 0)),
    box(2.0, 0.045, 0.045, ATLAS.yellow, M(0, 0.3, 0)),
    box(0.05, 0.05, 0.7, ATLAS.yellow, M(-0.95, 0.025, 0)),
    box(0.05, 0.05, 0.7, ATLAS.yellow, M(0.95, 0.025, 0)),
  ];
  // 2 m of steel railing along +x
  const railingParts: Part[] = [
    box(2.0, 0.05, 0.05, ATLAS.railing, M(0, 1.0, 0)),
    box(2.0, 0.04, 0.04, ATLAS.railing, M(0, 0.25, 0)),
    box(0.06, 1.05, 0.06, ATLAS.railing, M(-1.0, 0.525, 0)),
  ];
  for (let k = 0; k < 7; k++) railingParts.push(box(0.025, 0.75, 0.025, ATLAS.railing, M(-0.75 + k * 0.25, 0.625, 0)));
  return {
    lamp: makeTemplate(lampParts(8.6, 2.1)),
    lampSmall: makeTemplate(lampParts(6.4, 1.3)),
    // post-top lantern for squares and promenades
    lampPost: makeTemplate([
      tube(0.09, 0.15, 0.8, 6, ATLAS.darkPole),
      tube(0.05, 0.08, 3.5, 6, ATLAS.darkPole, M(0, 0.8, 0)),
      capped(0.2, 0.07, 0.1, 6, ATLAS.darkPole, M(0, 4.28, 0)),
      capped(0.21, 0.15, 0.44, 6, ATLAS.lampLens, M(0, 4.38, 0), S.LAMP),
      capped(0.05, 0.27, 0.16, 6, ATLAS.darkPole, M(0, 4.82, 0)),
    ]),
    signal: makeTemplate([
      tube(0.075, 0.09, 1.3, 6, ATLAS.bollard),
      tube(0.06, 0.075, 3.5, 6, ATLAS.steel, M(0, 1.3, 0)),
      ...head(0, 3.5),
    ]),
    signalArm: makeTemplate([
      tube(0.09, 0.11, 1.3, 6, ATLAS.bollard),
      tube(0.075, 0.09, 5.1, 6, ATLAS.steel, M(0, 1.3, 0)),
      ...head(0, 3.3),
      // cantilever over the carriageway (+x is the driver's right, towards the middle of the road)
      tube(0.05, 0.065, 4.6, 5, ATLAS.steel, M(0, 6.25, 0, 0, 0, -Math.PI / 2 - 0.04)),
      ...head(4.3, 5.75),
    ]),
    signPost: makeTemplate([tube(0.03, 0.03, 2.95, 5, ATLAS.blue), box(0.05, 0.42, 0.03, ATLAS.steel, M(0, 2.7, 0))]),
    bollard: makeTemplate([capped(0.1, 0.12, 0.72, 7, ATLAS.bollard)]),
    barricade: makeTemplate(barricadeParts),
    shelter: makeTemplate(shelterParts),
    bin: makeTemplate([capped(0.24, 0.2, 0.82, 8, ATLAS.bin), panel(0.3, 0.3, ATLAS.binFront, M(0, 0.5, 0.235)), tube(0.03, 0.03, 0.95, 4, ATLAS.steel, M(0.27, 0, 0))]),
    mast: makeTemplate([
      box(0.22, 7.2, 0.22, ATLAS.mast, M(0, 3.6, 0)),
      box(0.12, 0.12, 3.3, ATLAS.mast, M(0, 6.3, 1.6)),
      box(0.06, 0.06, 2.6, ATLAS.mast, M(0, 5.55, 1.25, 0.5, 0, 0)),
      box(0.5, 0.3, 0.5, ATLAS.concrete, M(0, 0.15, 0)),
    ]),
    railing: makeTemplate(railingParts),
  };
}

// ---------------------------------------------------------------------------------------------- road-name boards

function drawPseudoScript(g: CanvasRenderingContext2D, rng: () => number, x: number, y: number, w: number, h: number, words: number[]): void {
  // Devanagari-looking lettering: a head bar per word with strokes and bowls hanging from it
  const total = words.reduce((a, b) => a + b, 0) + (words.length - 1) * 0.7;
  const unit = Math.min(h * 0.62, w / total);
  let cx = x + (w - total * unit) / 2;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const letters of words) {
    const ww = letters * unit;
    g.lineWidth = Math.max(1.5, h * 0.11);
    g.beginPath(); g.moveTo(cx, y + h * 0.2); g.lineTo(cx + ww, y + h * 0.2); g.stroke();
    g.lineWidth = Math.max(1.2, h * 0.085);
    for (let k = 0; k < letters; k++) {
      const lx = cx + (k + 0.5) * unit, top = y + h * 0.2, bot = y + h * 0.92, r = unit * 0.3;
      const t = rng();
      g.beginPath();
      if (t < 0.3) { g.moveTo(lx + r, top); g.lineTo(lx + r, bot); g.moveTo(lx + r, top + (bot - top) * 0.45); g.arc(lx, top + (bot - top) * 0.45, r, 0, Math.PI * 1.4); }
      else if (t < 0.55) { g.moveTo(lx, top); g.lineTo(lx, bot); g.moveTo(lx, top + (bot - top) * 0.5); g.quadraticCurveTo(lx - r * 1.6, top + (bot - top) * 0.2, lx - r * 1.2, bot * 0.5 + top * 0.5 + r); }
      else if (t < 0.8) { g.moveTo(lx + r, top); g.lineTo(lx + r, bot); g.moveTo(lx + r, top + (bot - top) * 0.3); g.bezierCurveTo(lx - r * 1.5, top + (bot - top) * 0.2, lx - r * 1.5, bot, lx + r * 0.2, bot - r * 0.5); }
      else { g.moveTo(lx - r, top + (bot - top) * 0.3); g.arc(lx, top + (bot - top) * 0.55, r, Math.PI * 1.1, Math.PI * 2.9); g.moveTo(lx + r, top); g.lineTo(lx + r, bot); }
      g.stroke();
      if (rng() < 0.25) { g.beginPath(); g.arc(lx, top - h * 0.12, h * 0.07, Math.PI, 0); g.stroke(); } // a matra above the bar
    }
    cx += ww + unit * 0.7;
  }
}

interface SignAtlas { texture: THREE.CanvasTexture; rects: Map<string, Rect> }

function makeSignAtlas(names: string[], rng: () => number): SignAtlas {
  const W = 2048, H = 2048, PW = 400, PH = 100;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1b4a92'; g.fillRect(0, 0, W, H);
  const rects = new Map<string, Rect>();
  const cols = Math.floor(W / PW), rows = Math.floor(H / PH);
  names.slice(0, cols * rows).forEach((name, i) => {
    const x = (i % cols) * PW, y = Math.floor(i / cols) * PH;
    const gr = g.createLinearGradient(0, y, 0, y + PH);
    gr.addColorStop(0, '#2258a8'); gr.addColorStop(1, '#173f82');
    g.fillStyle = gr; g.fillRect(x, y, PW, PH);
    g.strokeStyle = '#e9ecf0'; g.lineWidth = 4; g.strokeRect(x + 7, y + 7, PW - 14, PH - 14);
    g.strokeStyle = '#eef1f4'; g.fillStyle = '#eef1f4';
    const label = name.replace(/\s*\(.*\)\s*/g, ' ').trim().toUpperCase();
    const words = label.split(/\s+/).map((w) => Math.max(2, Math.min(7, Math.round(w.length * 0.7))));
    drawPseudoScript(g, rng, x + 24, y + 13, PW - 48, 34, words);
    let fs = 31;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    do { g.font = `bold ${fs}px "Arial Narrow", Arial, Helvetica, sans-serif`; fs -= 2; } while (g.measureText(label).width > PW - 44 && fs > 14);
    g.fillText(label, x + PW / 2, y + 70);
    // grime
    for (let k = 0; k < 90; k++) { g.globalAlpha = 0.05 + rng() * 0.12; g.fillStyle = rng() < 0.5 ? '#0b1730' : '#9a8f78'; g.fillRect(x + rng() * PW, y + rng() * PH, 2 + rng() * 26, 1 + rng() * 3); }
    g.globalAlpha = 1;
    rects.set(name, [(x + 4) / W, (y + 4) / H, (x + PW - 4) / W, (y + PH - 4) / H]);
  });
  const texture = new THREE.CanvasTexture(c);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, rects };
}

// ---------------------------------------------------------------------------------------------- placement

export interface FurnitureResult {
  lamps: { x: number; z: number }[];
  busStops: { x: number; z: number; heading: number }[];
  objects: THREE.Object3D[];
  update(ctx: GameContext): void;
  lampMap: THREE.DataTexture;
  lampRect: THREE.Vector4;
  counts: Record<string, number>;
}

export function buildFurniture(ctx: GameContext, net: Net, props: SurfBatch, ground: SurfBatch, dec: DecalBatch, marks: MarkingInfo, uniforms: SharedUniforms, plaza: PlazaInfo | null = null): FurnitureResult {
  const { city, collision } = ctx;
  const T = makeTemplates();
  const low = ctx.quality === 'low';
  const lamps: { x: number; z: number }[] = [];
  const lampHeads: number[] = [];
  const busStops: { x: number; z: number; heading: number }[] = [];
  const counts: Record<string, number> = { lamps: 0, signals: 0, signs: 0, bollards: 0, barricades: 0, shelters: 0, bins: 0, masts: 0, humps: 0, railings: 0 };

  // occupancy so that props do not stand inside each other
  const occ = new Map<number, number[]>();
  const okey = (x: number, z: number) => (Math.floor(x / 4) + 2048) * 8192 + (Math.floor(z / 4) + 2048);
  const occupied = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const arr = occ.get(okey(x + i * 4, z + j * 4));
      if (arr) for (let k = 0; k < arr.length; k += 3) if (Math.hypot(arr[k] - x, arr[k + 1] - z) < r + arr[k + 2]) return true;
    }
    return false;
  };
  const occupy = (x: number, z: number, r: number) => { const k = okey(x, z); const arr = occ.get(k); if (arr) arr.push(x, z, r); else occ.set(k, [x, z, r]); };
  const groundOk = (x: number, z: number, roadMargin: number) => city.inBounds(x, z, 6) && city.isLandExact(x, z) && !city.buildingAt(x, z) && net.clear(x, z) >= roadMargin;

  /** Base height for something standing `off` metres behind the kerb of edge g: on the footpath when there is one there. */
  const baseY = (g: Geo, side = 0, d = 0, off = 0) => (g.sw > 0 && (side === 0 || freeWidth(net, g, side, d) >= off + 0.1) ? Y_WALK : 0);

  // ---- bus shelters (first: they need the most room)
  for (const g of net.geos) {
    const e = g.edge;
    if (!g.main || g.sw < 2.6 || !e.name || e.link || e.bridge) continue;
    const a = g.mouth[0] + 22, b = g.len - g.mouth[1] - 10;
    if (b - a < 8) continue;
    if (hash01(e.id, 41) > 0.55) continue;
    const side = 1; // India drives on the left: stops are on the left of travel (for two-way roads, the a->b side)
    const d = a + (b - a) * (0.2 + hash01(e.id, 42) * 0.5);
    let fits = true;
    for (const dd of [d - 2.6, d, d + 2.6]) if (freeWidth(net, g, side, dd) < g.sw) fits = false;
    if (!fits) continue;
    net.sample(g, d, side * (g.half + 1.45), sm);
    const nl = Math.hypot(sm.mx, sm.mz) || 1;
    const tx = (-side * sm.mx) / nl, tz = (-side * sm.mz) / nl; // towards the road
    if (busStops.some((s) => Math.hypot(s.x - sm.x, s.z - sm.z) < 240)) continue;
    let clear = true;
    for (const k of [-2.5, 0, 2.5]) for (const back of [0, -1.2]) if (city.buildingAt(sm.x + sm.dx * k + tx * back, sm.z + sm.dz * k + tz * back)) clear = false;
    if (!clear || !city.inBounds(sm.x, sm.z, 10)) continue;
    const heading = Math.atan2(tx, tz);
    props.at(sm.x, sm.z).add(T.shelter, sm.x, Y_WALK, sm.z, heading);
    // solid back wall and the two kerb-side posts
    const bx = sm.x - tx * 0.65, bz = sm.z - tz * 0.65;
    collision.addSegment(bx - sm.dx * 2.2, bz - sm.dz * 2.2, bx + sm.dx * 2.2, bz + sm.dz * 2.2, 'prop');
    collision.addCircle(sm.x - sm.dx * 2.2 + tx * 0.6, sm.z - sm.dz * 2.2 + tz * 0.6, 0.1);
    collision.addCircle(sm.x + sm.dx * 2.2 + tx * 0.6, sm.z + sm.dz * 2.2 + tz * 0.6, 0.1);
    for (const k of [-2.4, -1.2, 0, 1.2, 2.4, 3.0]) occupy(sm.x + sm.dx * k, sm.z + sm.dz * k, 1.3);
    busStops.push({ x: sm.x, z: sm.z, heading });
    counts.shelters++;
    // yellow bus box in the kerb lane
    const lane = city.laneOffset(e, city.laneCount(e) - 1, true);
    net.sample(g, d, lane, sm2);
    dec.stamp(sm2.x, sm2.z, sm2.dx, sm2.dz, 13, Math.min(2.7, city.laneWidth(e) - 0.3), DECAL.busBox, 1, 1, 1, 0.8, 0.8);
  }

  // ---- traffic signals
  interface Approach { node: number; edge: number; first: number; heads: number; state: Light | '' }
  const approaches: Approach[] = [];
  const lampPos: number[] = []; // x y z heading per lamp
  for (const node of city.nodes) {
    if (!node.signal || node.edges.length < 3) continue;
    for (const end of net.ends[node.id] || []) {
      const g = end.g, e = g.edge;
      if (e.oneway && end.atA) continue; // traffic leaves the junction along this edge
      if (e.kind === 'service') continue;
      const stop = marks.stop.get(`${node.id}:${e.id}`) ?? Math.min(g.len * 0.5, g.mouth[end.atA ? 0 : 1] + 1.2);
      const d = end.atA ? stop + 0.5 : g.len - stop - 0.5;
      // the driver's left: geo-left when travelling a->b (arriving at b), geo-right otherwise
      const side = end.atA ? -1 : 1;
      let placed = false;
      for (const off of [0.55, 0.9]) {
        net.sample(g, d, side * (g.half + off), sm);
        if (!groundOk(sm.x, sm.z, 0.25) || occupied(sm.x, sm.z, 0.3)) continue;
        // face the oncoming traffic: model +z points against the direction of travel
        const tdx = end.atA ? -sm.dx : sm.dx, tdz = end.atA ? -sm.dz : sm.dz;
        const heading = Math.atan2(-tdx, -tdz);
        const arm = city.laneCount(e) >= 2 && !low;
        const y = baseY(g, side, d, off);
        net.sample(g, d, side * (g.half + off), sm);
        props.at(sm.x, sm.z).add(arm ? T.signalArm : T.signal, sm.x, y, sm.z, heading);
        collision.addCircle(sm.x, sm.z, 0.15);
        occupy(sm.x, sm.z, 0.5);
        const first = lampPos.length / 4;
        const c = Math.cos(heading), s = Math.sin(heading);
        const heads: [number, number][] = arm ? [[0, 3.3], [4.3, 5.75]] : [[0, 3.5]];
        for (const [hx, hy] of heads) for (let k = 0; k < 3; k++) lampPos.push(sm.x + hx * c + 0.125 * s, y + hy + 0.31 - k * 0.31, sm.z - hx * s + 0.125 * c, heading);
        approaches.push({ node: node.id, edge: e.id, first, heads: heads.length, state: '' });
        counts.signals++;
        placed = true;
        break;
      }
      void placed;
    }
  }

  // ---- street lamps
  for (const g of net.geos) {
    const e = g.edge;
    if (e.kind === 'service') continue;
    const minor = e.kind === 'residential' || e.kind === 'living_street' || e.kind === 'unclassified';
    const spacing = g.main ? 31 : e.kind === 'tertiary' ? 36 : 44;
    const a = g.mouth[0] + 3, b = g.len - g.mouth[1] - 3;
    if (b - a < 6) continue;
    const n = Math.max(1, Math.round((b - a) / spacing));
    const phase = hash01(e.id, 21);
    for (let k = 0; k < n; k++) {
      const d = a + ((k + 0.5) * (b - a)) / n;
      // one-way carriageways carry their lamps on the left (outer) side; two-way roads alternate sides
      const side = e.oneway ? 1 : (k + (phase < 0.5 ? 0 : 1)) % 2 ? 1 : -1;
      if (minor && e.oneway && (k + (phase < 0.5 ? 0 : 1)) % 2) continue; // narrow lanes: every other position
      const off = g.sw > 0 ? 0.5 : 0.7;
      if (g.sw > 0 && freeWidth(net, g, side, d) < 0.85) continue;
      net.sample(g, d, side * (g.half + off), sm);
      if (!groundOk(sm.x, sm.z, g.sw > 0 ? 0.3 : 0.5) || occupied(sm.x, sm.z, 0.6)) continue;
      const nl = Math.hypot(sm.mx, sm.mz) || 1;
      const tx = (-side * sm.mx) / nl, tz = (-side * sm.mz) / nl;
      const heading = Math.atan2(tx, tz);
      const small = minor;
      const y = baseY(g);
      // the sea-front boulevard has taller columns: their heads clear the palms, which is what makes the Queen's Necklace
      const tall = e.name === 'Marine Drive' ? 1.3 : 1;
      props.at(sm.x, sm.z).add(small ? T.lampSmall : T.lamp, sm.x, y, sm.z, heading, tall, tall, tall);
      collision.addCircle(sm.x, sm.z, 0.15);
      occupy(sm.x, sm.z, 0.4);
      const reach = (small ? 1.55 : 2.35) * tall, hh = (small ? 6.5 : 8.8) * tall;
      lamps.push({ x: sm.x, z: sm.z });
      lampHeads.push(sm.x + tx * reach, y + hh, sm.z + tz * reach, small ? 0.7 : e.name === 'Marine Drive' ? 1.5 : 1);
      counts.lamps++;
    }
  }

  // ---- the Gateway square: lanterns along the harbour wall and in rows across the paving
  if (plaza) {
    const put = (x: number, z: number) => {
      if (!city.inBounds(x, z, 6) || !city.isLandExact(x, z) || city.buildingAt(x, z) || city.areaAt(x, z) || occupied(x, z, 9)) return;
      // clear of carriageways and their footpaths, and of the walls of the monument
      if (net.clear(x, z) < 3.6 || city.nearestEdge(x, z, 9)) return;
      if (city.buildingsNear(x, z, 5).length) return;
      props.at(x, z).add(T.lampPost, x, 0, z, hash01(Math.round(x), Math.round(z)) * 6);
      collision.addCircle(x, z, 0.16);
      occupy(x, z, 0.4);
      lamps.push({ x, z });
      lampHeads.push(x, 4.6, z, 0.85);
      counts.lamps++;
    };
    for (const wall of plaza.walls) {
      let acc = 9;
      for (let i = 1; i < wall.length; i++) {
        const a = wall[i - 1], b = wall[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1e-3) continue;
        const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
        while (acc < l) {
          const x = a[0] + dx * acc, z = a[1] + dz * acc;
          acc += 21;
          // 1.5 m in from the wall, on whichever side the land is
          for (const s of [1, -1]) {
            const px = x + dz * 1.5 * s, pz = z - dx * 1.5 * s;
            if (city.isLandExact(x + dz * 3 * s, z - dx * 3 * s) && city.isLandExact(px, pz)) { put(px, pz); break; }
          }
        }
        acc -= l;
      }
    }
    const STEP = 25, N = 6;
    for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
      const u = (i + 0.5) * STEP, v = (j + 0.5) * STEP;
      if (Math.hypot(u, v) > 150) continue;
      // the rows must be able to see the monument: stay on the square, not behind the buildings across the road
      const x = plaza.x + plaza.ax * u - plaza.az * v, z = plaza.z + plaza.az * u + plaza.ax * v;
      let cut = false;
      for (let t = 0.1; t < 1 && !cut; t += 0.1) cut = net.clear(plaza.x + (x - plaza.x) * t, plaza.z + (z - plaza.z) * t) < 0;
      if (!cut) put(x, z);
    }
  }

  // ---- lanterns along the Marine Drive sea wall. The road lamps stand behind the palms; these stand at the water's
  // edge with nothing in front of them, and are what draws the Queen's Necklace round the bay at night
  {
    const wall = city.seaWall;
    let acc = 14;
    for (let i = 1; i < wall.length; i++) {
      const a = wall[i - 1], b = wall[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-3) continue;
      if (l > 12) { acc = 14; continue; } // a gap in the wall
      acc += l;
      if (acc < 27) continue;
      // inland = left of the wall's north -> south direction
      const nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l;
      const x = b[0] + nx * 1.5, z = b[1] + nz * 1.5;
      if (!city.inBounds(x, z, 8) || !city.isLandExact(x, z) || city.buildingAt(x, z) || net.clear(x, z) < 2.5 || occupied(x, z, 1.2)) continue;
      acc = 0;
      props.at(x, z).add(T.lampPost, x, Y_WALK - 0.01, z, hash01(i, 131) * 6, 1.2, 1.2, 1.2);
      collision.addCircle(x, z, 0.18);
      occupy(x, z, 0.4);
      lamps.push({ x, z });
      lampHeads.push(x, Y_WALK + 5.5, z, 1.3);
      counts.lamps++;
    }
  }

  // ---- bollards on junction corners, police barricades near some signals
  for (const c of net.corners) {
    const node = city.nodes[c.node];
    if (c.swA <= 0 || c.swB <= 0) continue;
    if (!(node.signal || (c.painted && hash01(c.node, 51) < 0.3))) continue;
    for (const t of [0.22, 0.5, 0.78]) {
      const w0 = (1 - t) * (1 - t), w1 = 2 * t * (1 - t), w2 = t * t;
      const bx = c.ax * w0 + c.cx * w1 + c.bx * w2, bz = c.az * w0 + c.cz * w1 + c.bz * w2;
      let nx = (c.ax + c.bx) / 2 - c.cx, nz = (c.az + c.bz) / 2 - c.cz;
      const l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      const x = bx + nx * 0.6, z = bz + nz * 0.6;
      if (!groundOk(x, z, 0.3) || occupied(x, z, 0.25)) continue;
      props.at(x, z).add(T.bollard, x, Y_WALK, z, hash01(c.node, t * 100) * 6);
      collision.addCircle(x, z, 0.14);
      occupy(x, z, 0.2);
      counts.bollards++;
    }
  }
  for (const node of city.nodes) {
    if (!node.signal || node.edges.length < 3 || hash01(node.id, 61) > 0.42) continue;
    const ends = net.ends[node.id] || [];
    const pick = ends[Math.floor(hash01(node.id, 62) * ends.length)];
    if (!pick || pick.g.sw < 2.4) continue;
    const g = pick.g;
    const side = pick.atA ? -1 : 1;
    const m = g.mouth[pick.atA ? 0 : 1] + STOP_AFTER_MOUTH + 5;
    for (let k = 0; k < 3; k++) {
      const dist = m + k * 2.25;
      if (dist > g.len * 0.5) break;
      const d = pick.atA ? dist : g.len - dist;
      if (freeWidth(net, g, side, d) < g.sw) continue;
      net.sample(g, d, side * (g.half + 1.25), sm);
      if (!groundOk(sm.x, sm.z, 0.8) || occupied(sm.x, sm.z, 1.0)) continue;
      const heading = Math.atan2(sm.dx, sm.dz) + Math.PI / 2 + (hash01(node.id, 70 + k) - 0.5) * 0.25;
      props.at(sm.x, sm.z).add(T.barricade, sm.x, Y_WALK, sm.z, heading);
      const ax = Math.cos(heading), az = -Math.sin(heading); // model +x in the world
      collision.addSegment(sm.x - ax, sm.z - az, sm.x + ax, sm.z + az, 'prop');
      occupy(sm.x - ax * 0.6, sm.z - az * 0.6, 0.55); occupy(sm.x + ax * 0.6, sm.z + az * 0.6, 0.55);
      counts.barricades++;
    }
  }

  // ---- litter bins
  if (!low) for (const g of net.geos) {
    if (g.sw < 2.4) continue;
    const a = g.mouth[0] + 8, b = g.len - g.mouth[1] - 8;
    if (b - a < 10 || hash01(g.id, 81) > 0.45) continue;
    const side = hash01(g.id, 82) < 0.5 || g.edge.oneway ? 1 : -1;
    const d = a + (b - a) * hash01(g.id, 83);
    if (freeWidth(net, g, side, d) < g.sw) continue;
    net.sample(g, d, side * (g.half + 0.75), sm);
    if (!groundOk(sm.x, sm.z, 0.5) || occupied(sm.x, sm.z, 0.5)) continue;
    const nl = Math.hypot(sm.mx, sm.mz) || 1;
    props.at(sm.x, sm.z).add(T.bin, sm.x, Y_WALK, sm.z, Math.atan2((-side * sm.mx) / nl, (-side * sm.mz) / nl));
    collision.addCircle(sm.x, sm.z, 0.27);
    occupy(sm.x, sm.z, 0.35);
    counts.bins++;
  }

  // ---- road-name boards
  const signNames: string[] = [];
  const signSpots: { x: number; z: number; y: number; heading: number; name: string }[] = [];
  {
    const freq = new Map<string, number>();
    for (const node of city.nodes) {
      if (node.edges.length < 3) continue;
      if (!node.signal && hash01(node.id, 91) > 0.55) continue;
      const seen = new Set<string>();
      for (const end of net.ends[node.id] || []) {
        const g = end.g, e = g.edge;
        if (!e.name || seen.has(e.name) || e.kind === 'service' || e.link) continue;
        const m = g.mouth[end.atA ? 0 : 1] + 1.6;
        if (m > g.len * 0.5) continue;
        const d = end.atA ? m : g.len - m;
        for (const side of [end.atA ? -1 : 1, end.atA ? 1 : -1]) {
          net.sample(g, d, side * (g.half + (g.sw > 0 ? 0.75 : 0.9)), sm);
          if (!groundOk(sm.x, sm.z, 0.4) || occupied(sm.x, sm.z, 0.5)) continue;
          seen.add(e.name);
          freq.set(e.name, (freq.get(e.name) || 0) + 1);
          const sy = baseY(g, side, d, 0.75);
          net.sample(g, d, side * (g.half + (g.sw > 0 ? 0.75 : 0.9)), sm);
          signSpots.push({ x: sm.x, z: sm.z, y: sy, heading: Math.atan2(sm.dx, sm.dz) + Math.PI / 2, name: e.name });
          occupy(sm.x, sm.z, 0.4);
          break;
        }
      }
    }
    signNames.push(...[...freq.entries()].sort((p, q) => q[1] - p[1]).map((p) => p[0]));
  }
  const objects: THREE.Object3D[] = [];
  let signMat: THREE.MeshStandardMaterial | null = null;
  if (signSpots.length) {
    const atlas = makeSignAtlas(signNames, ctx.rng('roads-signs'));
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    const PW = 1.36, PH = 0.34, PY = 2.72;
    for (const s of signSpots) {
      const rect = atlas.rects.get(s.name);
      if (!rect) continue;
      props.at(s.x, s.z).add(T.signPost, s.x, s.y, s.z, s.heading);
      collision.addCircle(s.x, s.z, 0.1);
      const c = Math.cos(s.heading), sn = Math.sin(s.heading);
      // plate in the model's x-y plane, two faces
      for (const f of [1, -1]) {
        const base = pos.length / 3;
        const zo = 0.022 * f;
        for (const [lx, ly, u, v] of [[-PW / 2, -PH / 2, 0, 1], [PW / 2, -PH / 2, 1, 1], [PW / 2, PH / 2, 1, 0], [-PW / 2, PH / 2, 0, 0]] as number[][]) {
          const mx = lx * f; // mirror so the text reads correctly from both sides
          pos.push(s.x + mx * c + zo * sn, s.y + PY + ly, s.z - mx * sn + zo * c);
          nor.push(sn * f, 0, c * f);
          uv.push(rect[0] + (rect[2] - rect[0]) * u, rect[1] + (rect[3] - rect[1]) * v);
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      counts.signs++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    signMat = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.55, metalness: 0.1, emissiveMap: atlas.texture, emissive: 0xffffff, emissiveIntensity: 0 });
    const mesh = new THREE.Mesh(geo, signMat);
    mesh.name = 'roads:signs';
    mesh.matrixAutoUpdate = false;
    objects.push(mesh);
  }

  // ---- speed breakers on residential streets
  for (const g of net.geos) {
    const e = g.edge;
    if (!(e.kind === 'residential' || e.kind === 'unclassified' || e.kind === 'living_street')) continue;
    const a = g.mouth[0] + 8, b = g.len - g.mouth[1] - 8;
    if (b - a < 25 || hash01(e.id, 101) > 0.4) continue;
    const d = a + (b - a) * (0.25 + hash01(e.id, 102) * 0.5);
    net.sample(g, d, 0, sm);
    const L = 1.7, Hh = 0.085, W = g.half - 0.12, SEG = 6;
    const r = ATLAS.speed;
    ground.at(sm.x, sm.z);
    const lx = sm.dz, lz = -sm.dx; // left
    let prev: [number, number] | null = null;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG, along = (t - 0.5) * L, y = LAYERS.road + Math.sin(t * Math.PI) * Hh;
      const slope = Math.cos(t * Math.PI) * Hh * Math.PI / L;
      const nl = Math.hypot(1, slope);
      const nx = (-slope * sm.dx) / nl, ny = 1 / nl, nz = (-slope * sm.dz) / nl;
      const cx = sm.x + sm.dx * along, cz = sm.z + sm.dz * along;
      const u = r[0] + (r[2] - r[0]) * t;
      const v0 = ground.v(cx + lx * W, y, cz + lz * W, nx, ny, nz, u, 0, S.ATLAS);
      const v1 = ground.v(cx - lx * W, y, cz - lz * W, nx, ny, nz, u, (2 * W) / 2.2, S.ATLAS);
      if (prev) ground.quad(prev[0], prev[1], v1, v0);
      prev = [v0, v1];
    }
    counts.humps++;
  }

  // ---- railings along the kerb where main roads meet signalled junctions
  if (!low) for (const node of city.nodes) {
    if (!node.signal || node.edges.length < 3) continue;
    for (const end of net.ends[node.id] || []) {
      const g = end.g;
      if (!g.main || g.sw < 2.4) continue;
      if (hash01(node.id * 31 + g.id, 111) > 0.5) continue;
      const side = end.atA ? -1 : 1;
      const m0 = g.mouth[end.atA ? 0 : 1] + STOP_AFTER_MOUTH + 1.5;
      for (let k = 0; k < 5; k++) {
        const dist = m0 + 1 + k * 2;
        if (dist + 1 > g.len * 0.5) break;
        const d = end.atA ? dist : g.len - dist;
        if (freeWidth(net, g, side, d) < 1.2) break;
        net.sample(g, d, side * (g.half + 0.42), sm);
        if (!groundOk(sm.x, sm.z, 0.2) || occupied(sm.x, sm.z, 0.35)) continue;
        const heading = Math.atan2(sm.dx, sm.dz) - Math.PI / 2;
        props.at(sm.x, sm.z).add(T.railing, sm.x, Y_WALK, sm.z, heading);
        collision.addSegment(sm.x - sm.dx, sm.z - sm.dz, sm.x + sm.dx, sm.z + sm.dz, 'prop');
        occupy(sm.x, sm.z, 0.3);
        counts.railings++;
      }
    }
  }

  // ---- overhead-line masts beside the running lines
  {
    const rails = city.data.rails;
    const rgrid = new Map<number, number[]>();
    const rk = (x: number, z: number) => (Math.floor(x / 16) + 1024) * 4096 + (Math.floor(z / 16) + 1024);
    rails.forEach((r, ri) => {
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(l / 8));
        for (let j = 0; j <= m; j++) { const x = a[0] + ((b[0] - a[0]) * j) / m, z = a[1] + ((b[1] - a[1]) * j) / m; const k = rk(x, z); const arr = rgrid.get(k); if (arr) arr.push(x, z, ri); else rgrid.set(k, [x, z, ri]); }
      }
    });
    const nearRail = (x: number, z: number, r: number, self: number) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const arr = rgrid.get(rk(x + i * 16, z + j * 16));
        if (arr) for (let k = 0; k < arr.length; k += 3) if (arr[k + 2] !== self && Math.hypot(arr[k] - x, arr[k + 1] - z) < r) return true;
      }
      return false;
    };
    rails.forEach((r, ri) => {
      if (r.service !== '' || low) return;
      let acc = 20 + hash01(ri, 121) * 30;
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1e-3) continue;
        const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
        while (acc < l) {
          const x = a[0] + dx * acc, z = a[1] + dz * acc;
          acc += 55;
          for (const side of [1, -1]) {
            const px = x + dz * 2.5 * side, pz = z - dx * 2.5 * side;
            if (nearRail(px, pz, 4.6, ri) || !city.inBounds(px, pz, 4) || !city.isLandExact(px, pz) || city.buildingAt(px, pz) || net.clear(px, pz) < 1 || occupied(px, pz, 6)) continue;
            props.at(px, pz).add(T.mast, px, 0.05, pz, Math.atan2(-dz * side, dx * side));
            occupy(px, pz, 0.3);
            counts.masts++;
            break;
          }
        }
        acc -= l;
      }
    });
  }

  // ---- lamp light map (2 m texels over the whole playable box) and glow sprites
  const LM = 2;
  const lw = Math.ceil((city.halfX * 2 + 40) / LM), lh = Math.ceil((city.halfZ * 2 + 40) / LM);
  const lx0 = -city.halfX - 20, lz0 = -city.halfZ - 20;
  const acc = new Float32Array(lw * lh);
  for (let i = 0; i < lampHeads.length; i += 4) {
    const x = lampHeads[i], z = lampHeads[i + 2], pw = lampHeads[i + 3];
    const R0 = pw < 1 ? 9 : 12.5, sig = R0 / 2.1;
    const amp = Math.min(pw, 1.15);
    const cx = (x - lx0) / LM, cz = (z - lz0) / LM, rr = Math.ceil(R0 / LM);
    for (let j = Math.max(0, Math.floor(cz - rr)); j <= Math.min(lh - 1, Math.ceil(cz + rr)); j++)
      for (let k = Math.max(0, Math.floor(cx - rr)); k <= Math.min(lw - 1, Math.ceil(cx + rr)); k++) {
        const ddx = (k + 0.5 - cx) * LM, ddz = (j + 0.5 - cz) * LM;
        acc[j * lw + k] += amp * Math.exp(-(ddx * ddx + ddz * ddz) / (2 * sig * sig));
      }
  }
  const lmData = new Uint8Array(lw * lh);
  for (let i = 0; i < acc.length; i++) lmData[i] = Math.min(255, Math.round(acc[i] * 150));
  const lampMap = new THREE.DataTexture(lmData, lw, lh, THREE.RedFormat, THREE.UnsignedByteType);
  lampMap.magFilter = THREE.LinearFilter; lampMap.minFilter = THREE.LinearFilter;
  lampMap.wrapS = lampMap.wrapT = THREE.ClampToEdgeWrapping;
  lampMap.unpackAlignment = 1;
  lampMap.needsUpdate = true;
  const lampRect = new THREE.Vector4(lx0, lz0, 1 / (lw * LM), 1 / (lh * LM));

  const glowTex = makeGlowTexture();
  const lampGlowMat = makeGlowMaterial(glowTex, 3.2, 5.0, false);
  {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array((lampHeads.length / 4) * 3), pw = new Float32Array(lampHeads.length / 4);
    for (let i = 0, o = 0; i < lampHeads.length; i += 4) { p[o++] = lampHeads[i]; p[o++] = lampHeads[i + 1] - 0.12; p[o++] = lampHeads[i + 2]; pw[i / 4] = lampHeads[i + 3]; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('power', new THREE.BufferAttribute(pw, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2400);
    const pts = new THREE.Points(g, lampGlowMat);
    pts.name = 'roads:lamp-glow';
    pts.renderOrder = 5;
    pts.visible = false;
    objects.push(pts);
  }

  // ---- signal lamps: one instanced disc per lamp, colours rewritten when a light changes
  const nLamps = lampPos.length / 4;
  const lampMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.105, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), Math.max(1, nLamps));
  lampMesh.name = 'roads:signal-lamps';
  lampMesh.count = nLamps;
  const sigGlowGeo = new THREE.BufferGeometry();
  const sigGlowPos = new Float32Array(nLamps * 3), sigGlowCol = new Float32Array(nLamps * 3);
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    for (let i = 0; i < nLamps; i++) {
      const h = lampPos[i * 4 + 3];
      p.set(lampPos[i * 4], lampPos[i * 4 + 1], lampPos[i * 4 + 2]);
      q.setFromAxisAngle(up, h);
      lampMesh.setMatrixAt(i, m4.compose(p, q, one));
      lampMesh.setColorAt(i, new THREE.Color(0x111111));
      sigGlowPos[i * 3] = p.x + Math.sin(h) * 0.12; sigGlowPos[i * 3 + 1] = p.y; sigGlowPos[i * 3 + 2] = p.z + Math.cos(h) * 0.12;
    }
  }
  lampMesh.instanceMatrix.needsUpdate = true;
  lampMesh.computeBoundingSphere();
  sigGlowGeo.setAttribute('position', new THREE.BufferAttribute(sigGlowPos, 3));
  sigGlowGeo.setAttribute('color', new THREE.BufferAttribute(sigGlowCol, 3));
  sigGlowGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2400);
  const sigGlowMat = makeGlowMaterial(glowTex, 1.1, 1.6, true);
  sigGlowMat.uniforms.uOpacity.value = 1;
  const sigGlow = new THREE.Points(sigGlowGeo, sigGlowMat);
  sigGlow.name = 'roads:signal-glow';
  sigGlow.renderOrder = 5;
  if (nLamps) objects.push(lampMesh, sigGlow);

  const ON: Record<Light, THREE.Color> = { red: new THREE.Color(2.4, 0.12, 0.08), amber: new THREE.Color(2.4, 1.25, 0.1), green: new THREE.Color(0.12, 2.2, 0.75) };
  const OFF = [new THREE.Color(0.1, 0.012, 0.01), new THREE.Color(0.09, 0.06, 0.01), new THREE.Color(0.01, 0.07, 0.03)];
  const ORDER: Light[] = ['red', 'amber', 'green'];
  const size = new THREE.Vector2();

  const update = (c: GameContext) => {
    const night = c.env.night;
    // signals
    let dirty = false;
    for (const ap of approaches) {
      const st = c.signals.state(ap.node, ap.edge);
      if (st === ap.state) continue;
      ap.state = st; dirty = true;
      for (let h = 0; h < ap.heads; h++) for (let k = 0; k < 3; k++) {
        const i = ap.first + h * 3 + k, on = ORDER[k] === st;
        lampMesh.setColorAt(i, on ? ON[st] : OFF[k]);
        const col = on ? ON[st] : null;
        sigGlowCol[i * 3] = col ? col.r * 0.45 : 0; sigGlowCol[i * 3 + 1] = col ? col.g * 0.45 : 0; sigGlowCol[i * 3 + 2] = col ? col.b * 0.45 : 0;
      }
    }
    if (dirty) { lampMesh.instanceColor!.needsUpdate = true; sigGlowGeo.attributes.color.needsUpdate = true; }
    sigGlowMat.uniforms.uOpacity.value = 0.1 + 0.9 * night;
    // lamps
    const on = THREE.MathUtils.smoothstep(night, 0.3, 0.6);
    lampGlowMat.uniforms.uOpacity.value = on * 0.95;
    objects.forEach((o) => { if (o.name === 'roads:lamp-glow') o.visible = on > 0.01; });
    uniforms.uNight.value = on;
    if (signMat) signMat.emissiveIntensity = 0.28 * on;
    c.renderer.getDrawingBufferSize(size);
    const scale = size.y / (2 * Math.tan((c.camera.fov * Math.PI) / 360));
    lampGlowMat.uniforms.uScale.value = scale; sigGlowMat.uniforms.uScale.value = scale;
  };

  return { lamps, busStops, objects, update, lampMap, lampRect, counts };
}
