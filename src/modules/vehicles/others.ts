// Buses, two-wheelers with riders, goods carriers, bicycles and hand carts. All built in code and drawn as instanced
// crowds. Every builder takes a detail level `d` (2 = close to the camera, 1 = middle distance, 0 = far away, see
// cars.ts): the silhouette and the colour of each zone are the same at every level.
import * as THREE from 'three';
import { Geo, type Mat } from './geo';
import { M, cabGlass, paint, plate, wheel } from './cars';

const shirt = (c = 0xffffff): Mat => ({ c, p: 2, r: 0.85 });
const PANTS: Mat = { c: 0x2a2e36, r: 0.85 };
const SHOE: Mat = { c: 0x1c1a18, r: 0.8 };
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();

// ====================================================================== people

interface FigureOpts {
  /** hip centre */
  hip: [number, number, number];
  /** torso lean forward, radians */
  lean: number;
  /** hand targets for left (+x) and right (-x) */
  handL: [number, number, number];
  handR: [number, number, number];
  footL: [number, number, number];
  footR: [number, number, number];
  helmet?: boolean;
  shirt: Mat;
  pants?: Mat;
  /** scale of the whole figure */
  torso?: number;
  headwear?: Mat;
}

/** A seated or standing person made of tubes and ellipsoids: about 620 / 260 / 90 triangles at detail 2 / 1 / 0. */
function figure(g: Geo, o: FigureOpts, d: number): void {
  const [hx, hy, hz] = o.hip;
  const T = o.torso ?? 0.5;
  const sx = hx, sy = hy + Math.cos(o.lean) * T, sz = hz + Math.sin(o.lean) * T;
  const pants = o.pants ?? PANTS;
  const sT = d === 2 ? 10 : d === 1 ? 7 : 5, sA = d === 2 ? 7 : d === 1 ? 5 : 3, sL = d === 2 ? 8 : d === 1 ? 6 : 4;
  // torso: a flattened tube from hips to shoulders
  _m.makeTranslation(hx, hy, hz); _m2.makeRotationX(o.lean); _m.multiply(_m2); _m2.makeScale(1.28, 1, 0.8); _m.multiply(_m2);
  g.xf(_m, () => {
    if (d === 2) {
      g.cyl(0, -0.06, 0, 0, T * 0.3, 0, 0.128, 0.122, sT, o.shirt, true);
      g.cyl(0, T * 0.3, 0, 0, T * 0.72, 0, 0.122, 0.146, sT, o.shirt);
      g.cyl(0, T * 0.72, 0, 0, T * 0.96, 0, 0.146, 0.118, sT, o.shirt);
      g.cyl(0, T * 0.96, 0, 0, T * 1.04, 0, 0.118, 0.05, sT, o.shirt);
    } else if (d === 1) {
      g.cyl(0, -0.06, 0, 0, T * 0.55, 0, 0.125, 0.14, sT, o.shirt, true);
      g.cyl(0, T * 0.55, 0, 0, T, 0, 0.14, 0.1, sT, o.shirt, false, true);
    } else g.cyl(0, -0.06, 0, 0, T, 0, 0.13, 0.125, sT, o.shirt, true, true);
  });
  // neck + head
  const nx = sx, ny = sy + 0.05, nz = sz + Math.sin(o.lean) * 0.03;
  if (d > 0) g.cyl(sx, sy - 0.02, sz, nx, ny + 0.03, nz, 0.045, 0.042, d === 2 ? 7 : 5, M.skin);
  const headY = ny + 0.12, headZ = nz + 0.015;
  const hu = d === 2 ? 12 : d === 1 ? 8 : 6, hv = d === 2 ? 7 : d === 1 ? 5 : 3;
  if (o.helmet) {
    g.ell(nx, headY + 0.01, headZ, 0.118, 0.125, 0.13, hu, hv, { c: 0x16181b, r: 0.25, m: 0.1 });
    if (d > 0) g.quad([nx - 0.075, headY - 0.03, headZ + 0.122], [nx + 0.075, headY - 0.03, headZ + 0.122], [nx + 0.07, headY + 0.045, headZ + 0.116], [nx - 0.07, headY + 0.045, headZ + 0.116], { c: 0x30363c, r: 0.05, m: 0.6 }, 0, 0, 1);
    if (d === 2) {
      // visor wrapping the sides, chin bar
      g.mirror(() => g.quad([0.075, headY - 0.03, headZ + 0.122], [0.112, headY - 0.025, headZ + 0.06], [0.108, headY + 0.045, headZ + 0.058], [0.07, headY + 0.045, headZ + 0.116], { c: 0x30363c, r: 0.05, m: 0.6 }, 1, 0, 0.6));
      g.ell(nx, headY - 0.075, headZ + 0.05, 0.085, 0.045, 0.085, 8, 3, { c: 0x16181b, r: 0.25, m: 0.1 });
    }
  } else {
    g.ell(nx, headY, headZ, 0.088, 0.105, 0.098, hu, hv, M.skin);
    g.ell(nx, headY + 0.03, headZ - 0.014, 0.093, 0.088, 0.1, hu, d === 2 ? 5 : d === 1 ? 4 : 3, o.headwear ?? M.hair);
    if (d === 2) {
      g.ell(nx, headY - 0.012, headZ + 0.094, 0.014, 0.022, 0.014, 5, 3, M.skin); // nose
      g.mirror(() => g.ell(0.088, headY, headZ, 0.012, 0.026, 0.018, 5, 3, M.skin));
    }
  }
  // arms
  for (const [side, hand] of [[1, o.handL], [-1, o.handR]] as [number, [number, number, number]][]) {
    const ax = sx + side * 0.19, ay = sy - 0.04, az = sz;
    if (d === 0) { g.cyl(ax, ay, az, hand[0], hand[1], hand[2], 0.05, 0.036, sA, o.shirt, false, true); continue; }
    // elbow hangs below the shoulder-hand line
    const ex = (ax + hand[0]) / 2 + side * 0.03, ey = (ay + hand[1]) / 2 - 0.09, ez = (az + hand[2]) / 2 - 0.02;
    if (d === 2) g.ell(ax, ay, az, 0.062, 0.062, 0.062, 7, 4, o.shirt);
    g.cyl(ax, ay, az, ex, ey, ez, 0.05, 0.042, sA, o.shirt);
    g.cyl(ex, ey, ez, hand[0], hand[1], hand[2], 0.04, 0.034, sA, M.skin, false, d === 1);
    if (d === 2) g.ell(hand[0], hand[1], hand[2], 0.04, 0.036, 0.05, 6, 4, M.skin);
  }
  // legs
  for (const [side, foot] of [[1, o.footL], [-1, o.footR]] as [number, [number, number, number]][]) {
    const lx = hx + side * 0.09, ly = hy - 0.02, lz = hz;
    // knee: forward of the hip-foot line
    const dx = foot[0] - lx, dy = foot[1] - ly, dz = foot[2] - lz;
    const dd = Math.hypot(dx, dy, dz);
    const bend = Math.sqrt(Math.max(0.0004, 0.46 * 0.46 - (dd / 2) * (dd / 2)));
    // push the knee perpendicular to the leg line, towards +z / up
    let py = -dz, pz = dy;
    const pl = Math.hypot(py, pz) || 1;
    py /= pl; pz /= pl;
    if (pz < 0) { py = -py; pz = -pz; }
    const kx = lx + dx / 2 + side * 0.03, ky = ly + dy / 2 + py * bend, kz = lz + dz / 2 + pz * bend;
    g.cyl(lx, ly, lz, kx, ky, kz, 0.075, 0.058, sL, pants);
    g.cyl(kx, ky, kz, foot[0], foot[1] + 0.04, foot[2], 0.055, 0.042, sL, pants);
    if (d === 2) { g.ell(kx, ky, kz, 0.058, 0.058, 0.058, 6, 4, pants); g.rbox(foot[0], foot[1] + 0.025, foot[2] + 0.05, 0.09, 0.07, 0.24, SHOE, 3, 8, 0.2); }
    else if (d === 1) g.box(foot[0], foot[1] + 0.02, foot[2] + 0.05, 0.085, 0.06, 0.22, SHOE);
  }
}

// ====================================================================== two-wheelers

const SPOKE: Mat = { c: 0x3a3c40, r: 0.5, m: 0.5 };
const ALLOY: Mat = { c: 0x1d1e21, r: 0.45, m: 0.5 };
const RIM: Mat = { c: 0xb9bcc0, r: 0.25, m: 0.8 };

/** A two-wheeler's wheel in the y-z plane at (0, R, z). `wire` = spoked rim (motorcycles), otherwise a cast wheel. */
function bikeWheel(g: Geo, R: number, W: number, z: number, face: Mat, d: number, wire = false): void {
  const seg = d === 2 ? 18 : d === 1 ? 10 : 7;
  const prof: [number, number][] = d === 2
    ? [[R - W * 0.95, -W * 0.4], [R - W * 0.55, -W * 0.5], [R - W * 0.12, -W * 0.36], [R, 0], [R - W * 0.12, W * 0.36], [R - W * 0.55, W * 0.5], [R - W * 0.95, W * 0.4]]
    : d === 1 ? [[R - W * 0.95, -W * 0.42], [R - W * 0.25, -W * 0.5], [R, 0], [R - W * 0.25, W * 0.5], [R - W * 0.95, W * 0.42]]
    : [[R - W * 0.9, -W * 0.45], [R, 0], [R - W * 0.9, W * 0.45]];
  const rings: number[][] = [];
  for (const q of prof) {
    const ring: number[] = [];
    for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(q[1], R + Math.cos(a) * q[0], z + Math.sin(a) * q[0]); }
    rings.push(ring);
  }
  g.loft(rings, true, () => M.rubber);
  const ri = R - W * 0.9;
  if (d === 2 && wire) {
    // bright rim, hub and a fan of wire spokes
    const rr: number[][] = [];
    for (const q of [[ri + 0.004, -W * 0.36], [ri - 0.022, -W * 0.2], [ri - 0.022, W * 0.2], [ri + 0.004, W * 0.36]]) {
      const ring: number[] = [];
      for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(q[1], R + Math.cos(a) * q[0], z + Math.sin(a) * q[0]); }
      rr.push(ring);
    }
    g.loft(rr, true, () => RIM);
    g.cyl(-W * 0.62, R, z, W * 0.62, R, z, 0.045, 0.045, 8, M.steel, true, true);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + (k % 2) * 0.16, x = k % 2 ? W * 0.3 : -W * 0.3;
      g.cyl(x, R + Math.cos(a + 0.5) * 0.04, z + Math.sin(a + 0.5) * 0.04, 0, R + Math.cos(a) * (ri - 0.02), z + Math.sin(a) * (ri - 0.02), 0.0035, 0.0035, 3, RIM);
    }
    return;
  }
  // rim and spokes read as a disc from any distance
  g.disc(0.012, R, z, ri, seg, face, 1, 0, 0);
  g.disc(-0.012, R, z, ri, seg, face, -1, 0, 0);
  if (d === 2) {
    for (const sx of [1, -1]) {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + 0.2, c = Math.cos(a), sn = Math.sin(a), w = 0.022;
        g.quad([sx * 0.016, R + c * 0.04 + sn * w, z + sn * 0.04 - c * w], [sx * 0.016, R + c * ri * 0.96 + sn * w * 0.6, z + sn * ri * 0.96 - c * w * 0.6], [sx * 0.016, R + c * ri * 0.96 - sn * w * 0.6, z + sn * ri * 0.96 + c * w * 0.6], [sx * 0.016, R + c * 0.04 - sn * w, z + sn * 0.04 + c * w], { c: 0x6a6c70, r: 0.4, m: 0.6 }, sx, 0, 0);
      }
    }
    g.cyl(-W * 0.6, R, z, W * 0.6, R, z, 0.04, 0.04, 8, M.steel, true, true);
  } else if (d === 1) g.cyl(-W * 0.6, R, z, W * 0.6, R, z, 0.035, 0.035, 5, M.steel, true, true);
}

/** Small plate for two-wheelers (white, black characters). */
function bikePlate(g: Geo, y: number, z: number, d: number): void {
  if (d === 2) plate(g, 0, y, z, -1, false, 0.17, 0.1, true);
  else g.box(0, y, z, 0.16, 0.1, 0.008, M.plateW, d === 0 ? '+z+x-x+y-y' : '');
}

function scooterBody(g: Geo, body: Mat, d: number): void {
  const hi = d === 2, lo = d === 0;
  bikeWheel(g, 0.215, 0.1, 0.62, ALLOY, d);
  bikeWheel(g, 0.215, 0.11, -0.62, ALLOY, d);
  const eu = hi ? 12 : lo ? 6 : 8, ev = hi ? 7 : lo ? 3 : 5;
  const seatM: Mat = { c: 0x19191b, r: 0.7 };
  // rear body shell, seat, floorboard
  g.ell(0, 0.52, -0.5, 0.185, 0.2, 0.46, eu, ev, body);
  if (lo) g.box(0, 0.77, -0.36, 0.26, 0.09, 0.64, seatM, '-y');
  else g.rbox(0, 0.77, -0.36, 0.28, 0.09, 0.66, seatM, 4, hi ? 10 : 8, 0.12);
  g.box(0, 0.33, 0.1, 0.3, 0.05, 0.5, M.trim, lo ? '-y' : '');
  // front apron (leans back towards the handlebar) and cowl
  _m.makeTranslation(0, 0.62, 0.4); _m2.makeRotationX(-0.3); _m.multiply(_m2);
  g.xf(_m, () => { if (lo) g.box(0, 0, 0, 0.34, 0.09, 0.6, body); else g.rbox(0, 0, 0, 0.36, 0.1, 0.62, body, 3, hi ? 10 : 8, 0.12); });
  g.ell(0, 0.98, 0.42, 0.14, 0.08, 0.11, hi ? 10 : lo ? 5 : 8, hi ? 5 : lo ? 3 : 4, body);
  if (hi) { g.cyl(0, 0.93, 0.47, 0, 0.93, 0.512, 0.07, 0.066, 10, M.chrome); g.disc(0, 0.93, 0.513, 0.058, 10, M.head, 0, 0, 1); }
  else g.ell(0, 0.93, 0.505, 0.075, 0.055, 0.03, lo ? 5 : 6, 3, M.head);
  // front fender, fork, handlebar with mirrors
  g.ell(0, 0.33, 0.62, 0.075, 0.14, 0.27, hi ? 10 : lo ? 5 : 8, hi ? 5 : lo ? 3 : 4, body);
  g.mirror(() => {
    if (!lo) g.cyl(0.07, 0.215, 0.62, 0.05, 0.62, 0.5, 0.018, 0.018, hi ? 6 : 4, M.steel);
    g.cyl(0, 1.0, 0.4, 0.3, 1.02, 0.36, 0.016, 0.016, hi ? 6 : lo ? 3 : 4, M.trim);
    if (!lo) {
      g.cyl(0.22, 1.02, 0.38, 0.27, 1.2, 0.36, 0.006, 0.006, 3, M.trim);
      g.ell(0.27, 1.22, 0.36, 0.045, 0.03, 0.008, hi ? 8 : 6, 3, M.trim);
    }
    if (hi) {
      g.cyl(0.3, 1.02, 0.36, 0.37, 1.025, 0.352, 0.02, 0.02, 6, M.rubber, false, true); // grip
      g.cyl(0.25, 1.03, 0.39, 0.36, 1.03, 0.41, 0.005, 0.004, 3, M.steel); // lever
      g.ell(0.13, 0.78, 0.5, 0.022, 0.018, 0.012, 5, 3, M.amber); // indicators
      g.ell(0.12, 0.62, -0.93, 0.022, 0.018, 0.012, 5, 3, M.amber);
      g.cyl(0.17, 0.72, -0.08, 0.18, 0.74, -0.72, 0.009, 0.009, 4, M.steel); // grab rail
      g.box(0.16, 0.31, 0.1, 0.02, 0.02, 0.46, M.steel, '-x'); // floor trim
    }
  });
  if (hi) {
    g.cyl(-0.18, 0.74, -0.72, 0.18, 0.74, -0.72, 0.009, 0.009, 4, M.steel);
    g.rbox(0, 0.6, -0.955, 0.11, 0.065, 0.03, M.tail, 3, 6);
    g.rbox(0, 1.0, 0.33, 0.13, 0.05, 0.07, { c: 0x202124, r: 0.5 }, 3, 6); // instrument pod
    g.cyl(-0.13, 0.27, -0.32, -0.145, 0.3, -0.8, 0.042, 0.048, 8, M.steel, false, true);
    g.cyl(-0.145, 0.3, -0.8, -0.145, 0.3, -0.86, 0.02, 0.02, 5, M.dark, false, true);
    g.box(-0.185, 0.3, -0.56, 0.012, 0.07, 0.3, { c: 0x2a2b2e, r: 0.5, m: 0.4 }, '+x'); // heat shield
  } else {
    g.box(0, 0.6, -0.965, 0.1, 0.06, 0.02, M.tail, lo ? '+z' : '');
    if (!lo) g.cyl(-0.12, 0.26, -0.3, -0.13, 0.3, -0.78, 0.04, 0.045, 5, M.steel, false, true);
  }
  bikePlate(g, 0.48, -0.975, d);
}

function motoBody(g: Geo, body: Mat, d: number): void {
  const hi = d === 2, lo = d === 0;
  bikeWheel(g, 0.3, 0.085, 0.66, SPOKE, d, true);
  bikeWheel(g, 0.3, 0.095, -0.64, SPOKE, d, true);
  const seatM: Mat = { c: 0x19191b, r: 0.7 };
  const engine: Mat = { c: 0x4c4e52, r: 0.45, m: 0.6 };
  g.ell(0, 0.82, 0.2, 0.14, 0.12, 0.27, hi ? 12 : lo ? 6 : 8, hi ? 7 : lo ? 3 : 5, body); // tank
  if (lo) {
    g.box(0, 0.82, -0.36, 0.23, 0.09, 0.68, seatM, '-y');
    g.box(0, 0.5, -0.05, 0.22, 0.44, 0.62, engine, '-y');
  } else {
    g.rbox(0, 0.82, -0.36, 0.25, 0.09, 0.7, seatM, 4, hi ? 10 : 8, 0.12);
    g.rbox(0, 0.63, -0.3, 0.22, 0.2, 0.4, body, 4, 8, 0.15); // side panels
    g.rbox(0, 0.43, 0.08, 0.26, 0.3, 0.36, engine, 4, 8, 0.15); // engine
    g.cyl(0, 0.62, 0.42, 0, 0.5, 0.22, 0.03, 0.03, hi ? 6 : 4, M.steel);
  }
  if (hi) {
    // cylinder with cooling fins, crankcase cover, chain guard, foot pegs
    for (let k = 0; k < 4; k++) g.box(0, 0.5 + k * 0.045, 0.16, 0.2, 0.016, 0.2, { c: 0x6a6c70, r: 0.4, m: 0.7 }, '-y');
    g.mirror(() => g.cyl(0.13, 0.4, 0.02, 0.15, 0.4, 0.02, 0.1, 0.085, 10, { c: 0x8d9094, r: 0.35, m: 0.7 }, false, true));
    g.box(0.1, 0.36, -0.34, 0.02, 0.07, 0.56, { c: 0x202124, r: 0.5 }, '-x');
    g.cyl(-0.24, 0.3, -0.02, 0.24, 0.3, -0.02, 0.014, 0.014, 4, M.steel, true, true);
    g.cyl(-0.15, 0.3, 0.02, -0.17, 0.35, -0.5, 0.03, 0.034, 6, M.chrome);
    g.cyl(-0.17, 0.35, -0.5, -0.175, 0.37, -0.95, 0.045, 0.05, 8, M.chrome, true, true);
  } else if (!lo) g.cyl(-0.15, 0.3, 0.0, -0.17, 0.36, -0.9, 0.035, 0.045, 5, M.chrome, false, true); // exhaust
  g.ell(0, 0.72, -0.8, 0.09, 0.05, 0.2, hi ? 8 : lo ? 5 : 6, 3, body); // tail
  if (!lo) g.ell(0, 0.42, 0.66, 0.06, 0.1, 0.32, hi ? 8 : 6, hi ? 4 : 3, body); // front fender
  g.mirror(() => {
    g.cyl(0.075, 0.3, 0.66, 0.075, 0.98, 0.4, 0.02, 0.022, hi ? 6 : lo ? 3 : 4, M.steel); // fork
    g.cyl(0, 1.04, 0.38, 0.33, 1.06, 0.32, 0.015, 0.015, hi ? 6 : lo ? 3 : 4, M.trim); // bar
    if (!lo) {
      g.cyl(0.24, 1.05, 0.34, 0.3, 1.22, 0.32, 0.006, 0.006, 3, M.trim);
      g.ell(0.3, 1.24, 0.32, 0.045, 0.03, 0.008, hi ? 8 : 6, 3, M.trim);
      g.cyl(0.1, 0.72, -0.62, 0.09, 0.32, -0.64, 0.014, 0.014, 4, M.steel); // rear shock
    }
    if (hi) {
      g.cyl(0.33, 1.06, 0.32, 0.4, 1.065, 0.31, 0.02, 0.02, 6, M.rubber, false, true);
      g.cyl(0.27, 1.07, 0.35, 0.39, 1.07, 0.37, 0.005, 0.004, 3, M.steel);
      g.cyl(0.1, 0.72, -0.62, 0.095, 0.52, -0.63, 0.024, 0.024, 6, M.chrome);
      g.ell(0.14, 0.9, 0.46, 0.022, 0.018, 0.014, 5, 3, M.amber);
      g.ell(0.13, 0.7, -0.93, 0.022, 0.018, 0.014, 5, 3, M.amber);
      g.cyl(0.11, 0.8, -0.5, 0.12, 0.84, -0.96, 0.008, 0.008, 4, M.steel); // grab rail
    }
  });
  g.cyl(0, 0.93, 0.44, 0, 0.93, 0.53, 0.085, 0.075, hi ? 12 : lo ? 5 : 8, M.chrome);
  g.disc(0, 0.93, 0.532, 0.07, hi ? 12 : lo ? 5 : 8, M.head, 0, 0, 1);
  if (hi) {
    g.cyl(0, 1.0, 0.4, 0, 1.03, 0.44, 0.05, 0.05, 8, { c: 0x202124, r: 0.4 }, false, true); // clocks
    g.cyl(-0.12, 0.84, -0.96, 0.12, 0.84, -0.96, 0.008, 0.008, 4, M.steel);
    g.rbox(0, 0.7, -0.99, 0.1, 0.055, 0.03, M.tail, 3, 6);
  } else g.box(0, 0.7, -1.0, 0.09, 0.05, 0.02, M.tail, lo ? '+z' : '');
  bikePlate(g, 0.58, -1.02, d);
  if (!lo) g.ell(0, 0.55, -0.72, 0.055, 0.1, 0.3, hi ? 8 : 6, 3, { c: 0x202123, r: 0.6 }); // rear fender
}

export function buildScooter(withRider: boolean, d: number): Geo {
  const g = new Geo();
  scooterBody(g, paint(0xffffff, 0.35, 0.15), d);
  if (withRider) figure(g, { hip: [0, 0.86, -0.28], lean: 0.1, handL: [0.28, 1.02, 0.36], handR: [-0.28, 1.02, 0.36], footL: [0.09, 0.36, 0.14], footR: [-0.09, 0.36, 0.14], helmet: true, shirt: shirt() }, d);
  else if (d > 0) g.cyl(0.02, 0.33, -0.1, 0.16, 0.02, -0.14, 0.012, 0.012, 4, M.steel); // side stand
  return g;
}

export function buildMoto(riders: 0 | 1 | 2, d: number): Geo {
  const g = new Geo();
  motoBody(g, paint(0xffffff, 0.32, 0.2), d);
  if (riders >= 1) figure(g, { hip: [0, 0.92, -0.2], lean: 0.24, handL: [0.31, 1.06, 0.32], handR: [-0.31, 1.06, 0.32], footL: [0.16, 0.3, 0.02], footR: [-0.16, 0.3, 0.02], helmet: true, shirt: shirt() }, d);
  if (riders === 2) figure(g, { hip: [0, 0.93, -0.58], lean: 0.06, handL: [0.16, 1.02, -0.36], handR: [-0.16, 1.02, -0.36], footL: [0.18, 0.36, -0.36], footR: [-0.18, 0.36, -0.36], helmet: false, shirt: { c: 0x9c4a52, r: 0.85 }, pants: { c: 0x7a3a44, r: 0.85 }, torso: 0.46 }, d);
  if (riders === 0 && d > 0) g.cyl(0.02, 0.3, -0.05, 0.2, 0.02, -0.1, 0.012, 0.012, 4, M.steel);
  return g;
}

/** Food-delivery rider: scooter, branded-colour shirt and a big insulated box on the back. */
export function buildDelivery(d: number): Geo {
  const g = new Geo();
  scooterBody(g, { c: 0x2a2c30, r: 0.4, m: 0.2 }, d);
  const tint: Mat = { c: 0xffffff, p: 1, r: 0.75 };
  figure(g, { hip: [0, 0.86, -0.2], lean: 0.12, handL: [0.28, 1.02, 0.36], handR: [-0.28, 1.02, 0.36], footL: [0.09, 0.36, 0.14], footR: [-0.09, 0.36, 0.14], helmet: true, shirt: tint }, d);
  if (d === 0) g.box(0, 1.1, -0.66, 0.45, 0.45, 0.43, tint, '-y');
  else g.rbox(0, 1.1, -0.66, 0.46, 0.46, 0.44, tint, 8, 8, 0.06);
  if (d > 0) g.box(0, 1.1, -0.884, 0.3, 0.2, 0.004, { c: 0xe8e8e2, r: 0.7 });
  if (d === 2) {
    // lid seam, carrying straps
    g.box(0, 1.27, -0.66, 0.468, 0.012, 0.448, { c: 0x1c1c1e, r: 0.7 }, '-y+y');
    g.mirror(() => g.box(0.12, 1.1, -0.436, 0.05, 0.4, 0.008, { c: 0x1c1c1e, r: 0.8 }, '-z'));
  }
  return g;
}

export function buildBicycle(d: number): Geo {
  const g = new Geo();
  const frame: Mat = { c: 0x17181a, r: 0.45, m: 0.3 };
  const hi = d === 2, lo = d === 0;
  const R = 0.34;
  for (const z of [0.54, -0.52]) {
    const seg = hi ? 20 : lo ? 7 : 10, rings: number[][] = [];
    const prof = hi ? [[R - 0.032, -0.012], [R - 0.01, -0.017], [R, 0], [R - 0.01, 0.017], [R - 0.032, 0.012]] : [[R - 0.03, -0.014], [R, 0], [R - 0.03, 0.014]];
    for (const q of prof) {
      const ring: number[] = [];
      for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(q[1], R + Math.cos(a) * q[0], z + Math.sin(a) * q[0]); }
      rings.push(ring);
    }
    g.loft(rings, true, () => M.rubber);
    if (hi) {
      // steel rim inside the tyre, hub, wire spokes
      const rr: number[][] = [];
      for (const q of [[R - 0.03, -0.011], [R - 0.044, 0], [R - 0.03, 0.011]]) {
        const ring: number[] = [];
        for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(q[1], R + Math.cos(a) * q[0], z + Math.sin(a) * q[0]); }
        rr.push(ring);
      }
      g.loft(rr, true, () => RIM);
      g.cyl(-0.04, R, z, 0.04, R, z, 0.016, 0.016, 5, M.steel, true, true);
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2, x = k % 2 ? 0.03 : -0.03;
        g.cyl(x, R + Math.cos(a + 0.6) * 0.014, z + Math.sin(a + 0.6) * 0.014, 0, R + Math.cos(a) * (R - 0.04), z + Math.sin(a) * (R - 0.04), 0.0025, 0.0025, 3, RIM);
      }
      // mudguard hugging the top and back of the wheel (angles from straight up, towards the rear)
      for (let k = 0; k < 5; k++) {
        const a0 = 0.35 - (k / 5) * 1.9, a1 = 0.35 - ((k + 1) / 5) * 1.9, r = R + 0.025;
        g.quad([-0.026, R + Math.cos(a0) * r, z + Math.sin(a0) * r], [0.026, R + Math.cos(a0) * r, z + Math.sin(a0) * r], [0.026, R + Math.cos(a1) * r, z + Math.sin(a1) * r], [-0.026, R + Math.cos(a1) * r, z + Math.sin(a1) * r], frame, 0, Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2));
      }
    } else {
      // spokes as a faint plane of crossed bars
      if (!lo) for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI; g.cyl(0, R + Math.cos(a) * (R - 0.03), z + Math.sin(a) * (R - 0.03), 0, R - Math.cos(a) * (R - 0.03), z - Math.sin(a) * (R - 0.03), 0.004, 0.004, 3, M.steel); }
      // mudguard
      g.quad([-0.025, R * 2 + 0.01, z - 0.12], [0.025, R * 2 + 0.01, z - 0.12], [0.025, R * 1.72, z - 0.3], [-0.025, R * 1.72, z - 0.3], frame, 0, 1, -0.5);
    }
  }
  const ts = hi ? 6 : lo ? 3 : 4;
  const t = (a: number[], b: number[], r = 0.014) => g.cyl(a[0], a[1], a[2], b[0], b[1], b[2], r, r, ts, frame);
  const bb = [0, 0.3, -0.06], seat = [0, 0.88, -0.22], head = [0, 0.9, 0.34], headLo = [0, 0.7, 0.38], rear = [0, R, -0.52], front = [0, R, 0.54];
  t(bb, seat); t(seat, head); t(bb, headLo); t(head, headLo, 0.017); t(headLo, front, 0.012); t(bb, rear, 0.01); t(seat, rear, 0.01);
  t(seat, [0, 0.98, -0.25]); t(head, [0, 1.04, 0.3]);
  if (hi) {
    t([0, 0.8, -0.2], [0, 0.82, 0.355], 0.012); // second top tube of a roadster frame
    g.rbox(0, 1.0, -0.26, 0.15, 0.055, 0.27, { c: 0x2a1c14, r: 0.7 }, 3, 8, 0.2);
    g.cyl(-0.25, 1.04, 0.26, 0.25, 1.04, 0.26, 0.012, 0.012, 6, M.steel);
    g.mirror(() => { g.cyl(0.25, 1.04, 0.26, 0.27, 1.03, 0.14, 0.012, 0.012, 5, M.steel); g.cyl(0.27, 1.03, 0.15, 0.27, 1.03, 0.04, 0.017, 0.017, 6, M.rubber, false, true); });
    g.cyl(0.03, 0.3, -0.06, 0.045, 0.3, -0.06, 0.095, 0.095, 12, M.steel, true, true); // chain wheel
    g.box(0.05, 0.33, -0.28, 0.012, 0.09, 0.5, { c: 0x202124, r: 0.5 }, '-x'); // chain case
    g.cyl(0.08, 0.18, -0.02, -0.08, 0.42, -0.1, 0.01, 0.01, 4, M.steel);
    g.mirror((sd) => g.box(0.12, sd > 0 ? 0.17 : 0.43, sd > 0 ? -0.01 : -0.11, 0.09, 0.02, 0.07, M.rubber));
    g.ell(0.12, 1.07, 0.25, 0.025, 0.02, 0.025, 6, 3, M.chrome); // bell
    // carrier with a parcel strapped on
    g.box(0, 0.72, -0.58, 0.16, 0.015, 0.38, M.steel);
    g.mirror(() => t([0.07, 0.72, -0.74], [0.03, R, -0.52], 0.006));
    g.rbox(0, 0.82, -0.58, 0.2, 0.17, 0.3, { c: 0x8a7a5a, r: 0.9 }, 4, 8, 0.15);
    g.box(0, 0.82, -0.58, 0.206, 0.176, 0.02, { c: 0x3a2f22, r: 0.8 }, '-y');
  } else {
    g.rbox(0, 1.0, -0.26, 0.14, 0.05, 0.25, { c: 0x2a1c14, r: 0.7 }, 3, 6, 0.15);
    g.cyl(-0.25, 1.04, 0.26, 0.25, 1.04, 0.26, 0.012, 0.012, ts, M.steel);
    // carrier rack
    g.box(0, 0.72, -0.58, 0.14, 0.015, 0.36, M.steel, lo ? '-y' : '');
    if (!lo) { t([0, 0.72, -0.74], rear, 0.006); g.cyl(0.08, 0.18, -0.02, -0.08, 0.42, -0.1, 0.01, 0.01, 3, M.steel); }
  }
  figure(g, { hip: [0, 1.04, -0.26], lean: 0.2, handL: [0.23, 1.05, 0.26], handR: [-0.23, 1.05, 0.26], footL: [0.1, 0.14, -0.04], footR: [-0.1, 0.38, -0.02], helmet: false, shirt: shirt(), pants: { c: 0x4a4436, r: 0.85 }, torso: 0.48 }, d);
  return g;
}

// ====================================================================== buses

interface BusSpec { len: number; w: number; decks: 1 | 2; axF: number; axR: number }

function buildBus(s: BusSpec, d: number): Geo {
  const g = new Geo();
  const { len: L, w } = s;
  const hi = d === 2, lo = d === 0;
  const R = 0.5, Ra = 0.6, yb = 0.38;
  const red = paint(0xffffff, 0.42, 0.05);
  const roof: Mat = { c: 0xb9b6ae, r: 0.7 };
  const frameM: Mat = { c: 0x1b1c1e, r: 0.5 };
  const alu: Mat = { c: 0x8d9094, r: 0.4, m: 0.6 };
  const ySill = 1.32, yWin = 2.2, yTop1 = s.decks === 2 ? 2.62 : 2.78;
  // the cabin behind the glass: the driver's seat back is row 0, rows of seats all the way down the saloon
  const winMat = cabGlass(L / 2 - 1.55, -0.78, ySill, w - 0.06, true);
  const winUp = cabGlass(L / 2 - 1.0, -0.78, 2.98, -(w - 0.06), true);
  // half profile: [x, y, class]
  const prof: [number, number, string][] = hi
    ? [[0, yb, 'under'], [w - 0.09, yb, 'under'], [w - 0.02, yb + 0.05, 'panel'], [w, yb + 0.16, 'panel'], [w, ySill, 'panel'], [w - 0.008, yWin, 'win']]
    : [[0, yb, 'under'], [w - 0.07, yb, 'under'], [w, yb + 0.09, 'panel'], [w, ySill, 'panel'], [w - 0.008, yWin, 'win']];
  let yRoof: number;
  if (s.decks === 2) {
    prof.push([w - 0.008, 2.98, 'panel2'], [w - 0.02, 3.78, 'win2'], [w - 0.03, 4.1, 'panel']);
    yRoof = 4.32;
  } else {
    prof.push([w - 0.02, yTop1, 'panel']);
    yRoof = 3.05;
  }
  if (hi) prof.push([w - 0.07, yRoof - 0.11, 'roof'], [w - 0.2, yRoof - 0.035, 'roof'], [w * 0.5, yRoof, 'roof'], [0, yRoof + 0.02, 'roof']);
  else prof.push([w - 0.16, yRoof - 0.05, 'roof'], [w * 0.5, yRoof, 'roof'], [0, yRoof + 0.02, 'roof']);
  const P = prof.length, under = hi ? 3 : 2, roofN = hi ? 4 : 3;
  // window layout along z
  const zA = -L / 2 + 0.45, zB = L / 2 - 0.5;
  const nWin = Math.round((zB - zA) / 1.35);
  const pitch = (zB - zA) / nWin;
  const zs: number[] = hi ? [-L / 2, -L / 2 + 0.05, -L / 2 + 0.16, L / 2 - 0.16, L / 2 - 0.05, L / 2] : [-L / 2, -L / 2 + 0.1, L / 2 - 0.1, L / 2];
  if (lo) zs.push(zA + 0.05, zB - 0.05);
  else for (let k = 0; k <= nWin; k++) { zs.push(zA + k * pitch - 0.05, zA + k * pitch + 0.05); }
  const arch: number[] = [];
  for (const zw of [s.axR, s.axF]) for (const a of hi ? [-1.02, -1, -0.9, -0.66, -0.34, 0, 0.34, 0.66, 0.9, 1, 1.02] : lo ? [-1.02, -1, -0.6, 0.6, 1, 1.02] : [-1.02, -1, -0.72, 0, 0.72, 1, 1.02]) arch.push(zw + a * Ra);
  let all = zs.filter((z) => !arch.some((a) => Math.abs(a - z) < 0.07)).concat(arch).sort((a, b) => a - b);
  all = all.filter((z, i) => i === 0 || z - all[i - 1] > 1e-4);
  const rings: number[][] = [];
  for (const z of all) {
    let bot = yb;
    for (const zw of [s.axR, s.axF]) { const dz = z - zw; if (Math.abs(dz) <= Ra + 1e-6) bot = Math.max(bot, R + Math.sqrt(Math.max(0, Ra * Ra - dz * dz))); }
    const e = L / 2 - Math.abs(z);
    const end = e < 0.045;
    const xs = hi ? (e < 0.01 ? 0.9 : e < 0.06 ? 0.972 : 1) : end ? 0.93 : 1;
    const ring: number[] = [];
    const pt = (k: number, sgn: number) => {
      let y = prof[k][1];
      if (k <= under) y = k === under ? Math.max(y, bot + 0.02) : k === under - 1 && hi ? Math.max(y, bot + 0.008) : bot;
      if (end && k >= P - roofN) y -= 0.05;
      ring.push(prof[k][0] * xs * sgn, y, z);
    };
    for (let k = 0; k < P; k++) pt(k, 1);
    for (let k = P - 2; k >= 1; k--) pt(k, -1);
    rings.push(ring);
  }
  const n = 2 * P - 2;
  const inWindow = (z: number) => { if (z < zA || z > zB) return false; if (lo) return true; const t = (z - zA) / pitch; return Math.abs(t - Math.round(t)) * pitch > 0.05; };
  // doors on the kerb side (left = +x): rear entry, front exit
  const doorR: [number, number] = [s.axR + 0.95, s.axR + 2.05], doorF: [number, number] = [s.axF + 0.75, s.axF + 1.55];
  const doorM: Mat = { c: 0x161718, r: 0.6 };
  g.loft(rings, true, (i, j) => {
    const left = j < P - 1, k = left ? j : n - 1 - j;
    const c = prof[k + 1][2], zm = (all[i] + all[i + 1]) / 2;
    if (c === 'under') return M.dark;
    const inDoor = !lo && left && ((zm > doorR[0] && zm < doorR[1]) || (zm > doorF[0] && zm < doorF[1]));
    if (inDoor && c === 'panel' && prof[k + 1][1] <= ySill + 0.01) return doorM;
    if (inDoor && c === 'win') return winMat;
    if (c === 'win') return inWindow(zm) ? winMat : frameM;
    if (c === 'win2') return inWindow(zm) ? winUp : red;
    if (c === 'roof') return roof;
    return red;
  }, red, red);
  // wheels
  for (const z of [s.axF, s.axR]) g.mirror(() => g.at(w - 0.19, R, z, () => wheel(g, R, z === s.axR && hi ? 0.34 : 0.3, d, 'steel')));
  g.box(0, 0.55, (s.axF + s.axR) / 2, (w - 0.36) * 2, 0.4, s.axF - s.axR + 1.2, M.dark, '+y');
  // front: windscreen, destination board, lamps, bumper
  const fz = L / 2 + 0.004, fw = hi ? w * 0.84 : w * 0.86;
  g.quad([-fw, 1.28, fz], [fw, 1.28, fz], [fw, 2.28, fz], [-fw, 2.28, fz], winMat, 0, 0, 1);
  if (!lo) g.box(0, 1.78, fz, 0.04, 1.0, 0.006, frameM);
  const boardY = s.decks === 2 ? 2.62 : 2.56;
  const boardM: Mat = { c: 0x0d0d0e, r: 0.4 };
  const lit: Mat = { c: 0xd9952a, r: 0.5, e: 3 };
  g.quad([-w * 0.7, boardY - 0.16, fz], [w * 0.7, boardY - 0.16, fz], [w * 0.7, boardY + 0.16, fz], [-w * 0.7, boardY + 0.16, fz], boardM, 0, 0, 1);
  if (lo) g.quad([-w * 0.58, boardY - 0.07, fz + 0.002], [w * 0.58, boardY - 0.07, fz + 0.002], [w * 0.58, boardY + 0.07, fz + 0.002], [-w * 0.58, boardY + 0.07, fz + 0.002], { c: 0x7a5418, r: 0.5, e: 3 }, 0, 0, 1);
  else for (let k = 0; k < 7; k++) {
    const x0 = -w * 0.6 + k * w * 0.175 + (k % 3) * 0.02, ww = w * (0.09 + ((k * 7) % 4) * 0.018);
    g.quad([x0, boardY - 0.08, fz + 0.002], [x0 + ww, boardY - 0.08, fz + 0.002], [x0 + ww, boardY + 0.08, fz + 0.002], [x0, boardY + 0.08, fz + 0.002], lit, 0, 0, 1);
  }
  if (s.decks === 2) {
    g.quad([-fw, 3.05, fz], [fw, 3.05, fz], [fw, 3.8, fz], [-fw, 3.8, fz], winUp, 0, 0, 1);
    if (hi) g.box(0, 3.42, fz, 0.05, 0.76, 0.008, red, '-z');
  }
  const bump: Mat = { c: 0x1a1a1c, r: 0.6 };
  const grille: Mat = { c: 0x141415, r: 0.7 };
  g.mirror(() => {
    const ls = hi ? 12 : lo ? 6 : 8;
    if (!lo) g.cyl(w * 0.68, 0.86, L / 2 - 0.02, w * 0.68, 0.86, fz + 0.012, 0.11, 0.105, ls, M.chrome, false, false);
    g.disc(w * 0.68, 0.86, fz + 0.013, 0.095, ls, M.head, 0, 0, 1);
    g.disc(w * 0.68, 0.64, fz + 0.002, 0.055, lo ? 5 : 6, M.amber, 0, 0, 1);
    if (hi) {
      // second lamp, wiper, marker lamps at the roof corners
      g.cyl(w * 0.47, 0.86, L / 2 - 0.02, w * 0.47, 0.86, fz + 0.01, 0.085, 0.08, 10, M.chrome);
      g.disc(w * 0.47, 0.86, fz + 0.011, 0.07, 10, M.head, 0, 0, 1);
      g.cyl(w * 0.42, 1.3, fz + 0.012, w * 0.12, 1.86, fz + 0.012, 0.012, 0.008, 3, M.dark);
      g.box(w * 0.74, yRoof - 0.2, fz, 0.1, 0.045, 0.012, M.amber, '-z');
    }
    // mirrors on stalks
    if (!lo) {
      g.cyl(w * 0.93, 2.1, L / 2 - 0.05, w + 0.22, 2.0, L / 2 + 0.1, 0.012, 0.012, hi ? 4 : 3, M.trim);
      if (hi) { g.rbox(w + 0.24, 1.86, L / 2 + 0.1, 0.04, 0.32, 0.17, M.trim, 3, 6, 0.1); g.quad([w + 0.14, 1.73, L / 2 + 0.01], [w + 0.34, 1.73, L / 2 + 0.01], [w + 0.34, 1.99, L / 2 + 0.01], [w + 0.14, 1.99, L / 2 + 0.01], { c: 0x6f7c86, r: 0.05, m: 0.9 }, 0, 0, -1); }
      else g.box(w + 0.24, 1.86, L / 2 + 0.1, 0.03, 0.3, 0.16, M.trim);
    }
    // rear lamps
    g.box(w * 0.78, 1.0, -L / 2 - 0.004, 0.12, 0.26, 0.012, M.tail, '+z');
    g.box(w * 0.78, 0.76, -L / 2 - 0.004, 0.12, 0.12, 0.012, M.amber, '+z');
    if (hi) {
      g.box(w * 0.78, 1.21, -L / 2 - 0.004, 0.12, 0.1, 0.012, M.reverse, '+z');
      g.box(w * 0.78, 0.98, -L / 2 - 0.002, 0.16, 0.66, 0.008, frameM, '+z');
      g.box(w * 0.5, 0.5, -L / 2 - 0.086, 0.22, 0.05, 0.004, { c: 0x8c100c, r: 0.3 }, '+z');
    }
  });
  if (hi) { g.rbox(0, 0.52, L / 2 + 0.03, w * 1.94, 0.2, 0.11, bump, 3, 8, 0.06); g.rbox(0, 0.5, -L / 2 - 0.03, w * 1.94, 0.18, 0.11, bump, 3, 8, 0.06); }
  else { g.box(0, 0.52, L / 2 + 0.03, w * 1.96, 0.2, 0.1, bump, '-z'); g.box(0, 0.5, -L / 2 - 0.03, w * 1.96, 0.18, 0.1, bump, '+z'); }
  g.quad([-w * 0.45, 0.68, fz], [w * 0.45, 0.68, fz], [w * 0.45, 1.12, fz], [-w * 0.45, 1.12, fz], grille, 0, 0, 1);
  if (hi) for (let k = 0; k < 5; k++) { const y = 0.73 + k * 0.085; g.quad([-w * 0.42, y, fz + 0.003], [w * 0.42, y, fz + 0.003], [w * 0.42, y + 0.028, fz + 0.003], [-w * 0.42, y + 0.028, fz + 0.003], { c: 0x3a3b3e, r: 0.5, m: 0.4 }, 0, 0, 1); }
  if (lo) g.quad([-0.23, 0.46, L / 2 + 0.084], [0.23, 0.46, L / 2 + 0.084], [0.23, 0.58, L / 2 + 0.084], [-0.23, 0.58, L / 2 + 0.084], M.plateY, 0, 0, 1);
  else plate(g, 0, 0.52, L / 2 + (hi ? 0.09 : 0.084), 1, true, 0.46, 0.115, hi);
  // rear: window, engine cover, bumper
  const rz = -L / 2 - 0.004;
  g.quad([-w * 0.78, 1.45, rz], [w * 0.78, 1.45, rz], [w * 0.78, 2.18, rz], [-w * 0.78, 2.18, rz], winMat, 0, 0, -1);
  if (s.decks === 2) g.quad([-w * 0.78, 3.1, rz], [w * 0.78, 3.1, rz], [w * 0.78, 3.75, rz], [-w * 0.78, 3.75, rz], winUp, 0, 0, -1);
  g.quad([-w * 0.5, 0.62, rz], [w * 0.5, 0.62, rz], [w * 0.5, 1.2, rz], [-w * 0.5, 1.2, rz], grille, 0, 0, -1);
  if (hi) {
    for (let k = 0; k < 5; k++) { const y = 0.68 + k * 0.1; g.quad([-w * 0.46, y, rz - 0.003], [w * 0.46, y, rz - 0.003], [w * 0.46, y + 0.03, rz - 0.003], [-w * 0.46, y + 0.03, rz - 0.003], { c: 0x3a3b3e, r: 0.5, m: 0.4 }, 0, 0, -1); }
    // route number box under the back window, exhaust
    g.quad([w * 0.3, 2.3, rz], [w * 0.74, 2.3, rz], [w * 0.74, 2.52, rz], [w * 0.3, 2.52, rz], boardM, 0, 0, -1);
    for (let k = 0; k < 3; k++) g.quad([w * 0.36 + k * 0.13, 2.35, rz - 0.002], [w * 0.36 + k * 0.13 + 0.09, 2.35, rz - 0.002], [w * 0.36 + k * 0.13 + 0.09, 2.47, rz - 0.002], [w * 0.36 + k * 0.13, 2.47, rz - 0.002], lit, 0, 0, -1);
    g.cyl(-w * 0.6, 0.42, -L / 2 + 0.3, -w * 0.6, 0.4, -L / 2 - 0.1, 0.04, 0.042, 6, M.steel, false, true);
  }
  if (lo) g.quad([-0.23, 1.24, rz - 0.004], [0.23, 1.24, rz - 0.004], [0.23, 1.36, rz - 0.004], [-0.23, 1.36, rz - 0.004], M.plateY, 0, 0, -1);
  else plate(g, 0, 1.3, -L / 2 - 0.01, -1, true, 0.46, 0.115, hi);
  // cream waist band
  const cream: Mat = { c: 0xd8c98a, r: 0.6 };
  g.mirror(() => g.quad([w + 0.004, ySill - 0.16, -L / 2 + 0.12], [w + 0.004, ySill - 0.16, L / 2 - 0.12], [w + 0.004, ySill - 0.04, L / 2 - 0.12], [w + 0.004, ySill - 0.04, -L / 2 + 0.12], cream, 1, 0, 0));
  if (hi) {
    g.mirror((sd) => {
      // aluminium window frames with the sliding-pane bar, rain gutter, panel seams, side marker lamps
      const x = w - 0.002, z0 = zA, z1 = zB;
      for (const y of [ySill + 0.012, yWin - 0.012]) g.box(x, y, (z0 + z1) / 2, 0.012, 0.03, z1 - z0, alu, '-x');
      g.box(x, (ySill + yWin) / 2 + 0.06, (z0 + z1) / 2, 0.01, 0.022, z1 - z0, alu, '-x');
      if (s.decks === 2) {
        for (const y of [2.995, 3.765]) g.box(x - 0.014, y, (z0 + z1) / 2, 0.012, 0.03, z1 - z0, alu, '-x');
        g.box(x - 0.014, 3.42, (z0 + z1) / 2, 0.01, 0.022, z1 - z0, alu, '-x');
        // advertisement panel between the decks: plain colour blocks, no lettering
        const px = w - 0.002, pz0 = -L * 0.26, pz1 = L * 0.24;
        g.quad([px, 2.3, pz0], [px, 2.3, pz1], [px, 2.88, pz1], [px, 2.88, pz0], { c: 0xe6e0cc, r: 0.6 }, 1, 0, 0);
        g.quad([px + 0.002, 2.36, pz0 + 0.12], [px + 0.002, 2.36, pz0 + 1.2], [px + 0.002, 2.82, pz0 + 1.2], [px + 0.002, 2.82, pz0 + 0.12], { c: 0x2a6a8c, r: 0.6 }, 1, 0, 0);
        for (let k = 0; k < 3; k++) g.quad([px + 0.002, 2.74 - k * 0.15, pz0 + 1.45], [px + 0.002, 2.74 - k * 0.15, pz1 - 0.25 - k * 0.5], [px + 0.002, 2.82 - k * 0.15, pz1 - 0.25 - k * 0.5], [px + 0.002, 2.82 - k * 0.15, pz0 + 1.45], { c: k === 0 ? 0xb8361e : 0x3b3c3e, r: 0.6 }, 1, 0, 0);
      }
      g.box(w - 0.09, yRoof - 0.1, 0, 0.03, 0.025, L - 0.5, alu, '-x-y');
      for (let k = 1; k < nWin; k++) {
        const z = zA + k * pitch;
        if (sd > 0 && ((z > doorR[0] - 0.1 && z < doorR[1] + 0.1) || (z > doorF[0] - 0.1 && z < doorF[1] + 0.1))) continue;
        g.quad([w + 0.003, yb + 0.2, z - 0.006], [w + 0.003, yb + 0.2, z + 0.006], [w + 0.003, ySill - 0.18, z + 0.006], [w + 0.003, ySill - 0.18, z - 0.006], { c: 0x3a0d0b, r: 0.6 }, 1, 0, 0);
      }
      g.box(w + 0.006, 0.95, s.axF + 0.72, 0.012, 0.05, 0.09, M.amber, '-x');
      g.box(w + 0.006, 0.8, -L / 2 + 0.5, 0.012, 0.05, 0.12, { c: 0x8c100c, r: 0.3 }, '-x');
    });
    // folding door leaves and the step on the kerb side
    for (const dr of [doorR, doorF]) {
      const zc = (dr[0] + dr[1]) / 2;
      g.box(w + 0.002, (yb + 0.12 + yWin) / 2, zc, 0.012, yWin - yb - 0.12, 0.03, alu, '-x');
      for (const z of [dr[0] + 0.02, dr[1] - 0.02]) g.box(w + 0.002, (yb + 0.12 + yWin) / 2, z, 0.012, yWin - yb - 0.12, 0.04, alu, '-x');
      g.box(w + 0.002, yWin - 0.01, zc, 0.012, 0.04, dr[1] - dr[0], alu, '-x');
      g.box(w + 0.002, ySill + 0.02, zc, 0.012, 0.04, dr[1] - dr[0], alu, '-x');
      g.box(w - 0.02, yb + 0.1, zc, 0.06, 0.05, dr[1] - dr[0] - 0.06, { c: 0x6a6c70, r: 0.5, m: 0.5 }, '-x');
    }
    // roof ventilators (single-decker)
    if (s.decks === 1) for (const z of [L * 0.22, -L * 0.2]) g.rbox(0, yRoof + 0.05, z, 0.7, 0.09, 0.8, { c: 0xa5a29a, r: 0.7 }, 4, 8, 0.2);
  }
  return g;
}

export const BUS_DIMS = { len: 10.4, wid: 2.5, hgt: 3.1 };
export const DDBUS_DIMS = { len: 9.6, wid: 2.5, hgt: 4.35 };
export const buildSingleDecker = (d: number) => buildBus({ len: 10.4, w: 1.25, decks: 1, axF: 3.0, axR: -2.7 }, d);
export const buildDoubleDecker = (d: number) => buildBus({ len: 9.6, w: 1.25, decks: 2, axF: 2.8, axR: -2.5 }, d);

// ====================================================================== goods carriers

/** A cab shell: rings of a rounded box whose top falls away towards the nose (the windscreen rake). */
function cabShell(g: Geo, st: number[][], topAt: (z: number) => number, rTop: number, body: Mat, d: number): void {
  const rings: number[][] = [];
  for (const q of st) {
    const ring: number[] = [];
    const yT = Math.min(q[3], topAt(q[0])), yB = q[2], hw = q[1];
    const pts = d === 2
      ? [[0, yB], [hw - 0.07, yB], [hw - 0.02, yB + 0.03], [hw, yB + 0.1], [hw, yT - rTop], [hw - rTop * 0.3, yT - rTop * 0.3], [hw - rTop, yT], [hw * 0.45, yT + 0.012], [0, yT + 0.018]]
      : [[0, yB], [hw - 0.06, yB], [hw, yB + 0.08], [hw, yT - rTop], [hw - rTop, yT], [0, yT + 0.015]];
    for (let k = 0; k < pts.length; k++) ring.push(pts[k][0], pts[k][1], q[0]);
    for (let k = pts.length - 2; k >= 1; k--) ring.push(-pts[k][0], pts[k][1], q[0]);
    rings.push(ring);
  }
  const np = rings[0].length / 3;
  g.loft(rings, true, (_i, j) => (j === 0 || j === np - 1 ? M.dark : body), body, body);
}

/** Three-wheeled goods tempo: single front wheel under a small rounded cab, open load tray behind. */
export function buildTempo(d: number): Geo {
  const g = new Geo();
  const hi = d === 2, lo = d === 0;
  const body = paint(0xffffff, 0.45, 0.05);
  const w = 0.66;
  const glass = cabGlass(0.62, 0, 1.05, 0.58);
  // cab: lower shell and upper shell with a raked front
  const st = hi
    ? [[0.42, 0.68, 0.42, 1.74], [0.7, 0.68, 0.42, 1.74], [1.0, 0.675, 0.42, 1.74], [1.2, 0.66, 0.42, 1.73], [1.34, 0.63, 0.43, 1.72], [1.46, 0.585, 0.45, 1.0], [1.54, 0.52, 0.48, 0.94], [1.58, 0.44, 0.52, 0.9]]
    : lo ? [[0.42, 0.68, 0.42, 1.74], [1.28, 0.64, 0.42, 1.72], [1.58, 0.44, 0.52, 0.9]]
    : [[0.42, 0.68, 0.42, 1.74], [0.9, 0.68, 0.42, 1.74], [1.28, 0.64, 0.42, 1.72], [1.5, 0.56, 0.46, 1.0], [1.58, 0.44, 0.52, 0.9]];
  cabShell(g, st, (z) => (z <= 1.12 ? 1.74 : 1.74 - ((z - 1.12) / 0.46) * 0.72), 0.1, body, d);
  // windscreen and side openings
  g.quad([-0.5, 1.06, 1.475], [0.5, 1.06, 1.475], [0.54, 1.62, 1.2], [-0.54, 1.62, 1.2], glass, 0, 0.3, 1);
  g.mirror(() => g.quad([w + 0.025, 1.05, 1.12], [w + 0.025, 1.05, 0.52], [w + 0.025, 1.6, 0.52], [w + 0.025, 1.6, 1.0], glass, 1, 0, 0));
  g.cyl(0, 0.78, 1.5, 0, 0.78, 1.6, 0.085, 0.08, hi ? 12 : lo ? 6 : 8, M.chrome);
  g.disc(0, 0.78, 1.602, 0.07, hi ? 12 : lo ? 6 : 8, M.head, 0, 0, 1);
  if (hi) g.rbox(0, 0.5, 1.58, 0.72, 0.1, 0.07, M.trim, 3, 8, 0.1); else g.box(0, 0.5, 1.58, 0.7, 0.1, 0.06, M.trim, lo ? '-z-y' : '');
  if (lo) g.quad([-0.17, 0.555, 1.605], [0.17, 0.555, 1.605], [0.17, 0.645, 1.605], [-0.17, 0.645, 1.605], M.plateY, 0, 0, 1);
  else plate(g, 0, 0.6, hi ? 1.618 : 1.6, 1, true, 0.34, 0.09, hi);
  if (hi) {
    // windscreen rubber, wiper, indicators, door shut lines and handles, mirrors, cab-back window
    g.quad([-0.52, 1.04, 1.48], [0.52, 1.04, 1.48], [0.52, 1.065, 1.47], [-0.52, 1.065, 1.47], M.rubber, 0, 0.3, 1);
    g.cyl(-0.3, 1.08, 1.475, 0.1, 1.4, 1.32, 0.008, 0.006, 3, M.dark);
    g.mirror(() => {
      g.ell(0.38, 0.8, 1.56, 0.04, 0.035, 0.02, 6, 3, M.amber);
      for (const z of [0.5, 1.14]) g.quad([w + 0.024, 0.5, z - 0.005], [w + 0.024, 0.5, z + 0.005], [w + 0.024, 1.04, z + 0.005], [w + 0.024, 1.04, z - 0.005], M.dark, 1, 0, 0);
      g.box(w + 0.028, 0.96, 0.62, 0.014, 0.022, 0.1, M.trim, '-x');
      g.cyl(w, 1.3, 1.18, w + 0.16, 1.36, 1.24, 0.008, 0.008, 3, M.trim);
      g.rbox(w + 0.17, 1.38, 1.24, 0.03, 0.17, 0.1, M.trim, 3, 6, 0.1);
      g.quad([w + 0.026, 1.03, 1.14], [w + 0.026, 1.03, 0.5], [w + 0.026, 1.055, 0.5], [w + 0.026, 1.055, 1.14], M.rubber, 1, 0, 0);
    });
    g.quad([-0.4, 1.15, 0.415], [0.4, 1.15, 0.415], [0.4, 1.55, 0.415], [-0.4, 1.55, 0.415], glass, 0, 0, -1);
  }
  // front wheel and fork
  g.at(0, 0.24, 1.18, () => { wheel(g, 0.24, 0.13, d, 'steel'); });
  // load tray
  const tray = paint(0xffffff, 0.55, 0.05);
  g.box(0, 0.62, -0.72, 1.44, 0.08, 2.2, { c: 0x2c2d30, r: 0.8 }, lo ? '-y' : '');
  g.mirror(() => g.box(0.7, 0.86, -0.72, 0.04, 0.42, 2.2, tray, '-y'));
  g.box(0, 0.86, -1.8, 1.44, 0.42, 0.04, tray, '-y');
  g.box(0, 1.0, 0.36, 1.44, 0.7, 0.04, tray, '-y');
  g.mirror(() => g.at(0.6, 0.26, -0.95, () => wheel(g, 0.26, 0.15, d, 'steel')));
  g.box(0, 0.4, -0.5, 1.0, 0.2, 2.4, M.dark, '+y');
  if (hi) {
    // pressed ribs and top rail on the tray sides, hinges, mud flaps
    const rib: Mat = { c: 0xffffff, p: 1, r: 0.6, m: 0.05 };
    const rail: Mat = { c: 0x2c2d30, r: 0.6, m: 0.3 };
    g.mirror(() => {
      for (let z = -1.6; z < 0.3; z += 0.44) g.box(0.722, 0.86, z, 0.012, 0.36, 0.05, rib, '-x');
      g.box(0.7, 1.08, -0.72, 0.055, 0.03, 2.22, rail);
      g.quad([0.5, 0.12, -1.26], [0.7, 0.12, -1.26], [0.7, 0.4, -1.24], [0.5, 0.4, -1.24], M.rubber, 0, 0, -1);
      g.box(0.55, 0.7, -1.826, 0.1, 0.08, 0.014, M.tail, '+z');
      g.box(0.4, 0.7, -1.826, 0.07, 0.06, 0.014, M.amber, '+z');
    });
    g.box(0, 1.08, -1.8, 1.45, 0.03, 0.055, rail);
    for (const x of [-0.45, 0.45]) g.box(x, 0.86, -1.823, 0.05, 0.12, 0.012, M.steel, '+z');
  } else g.mirror(() => g.box(0.55, 0.7, -1.825, 0.1, 0.08, 0.012, M.tail, lo ? '+z+y-y' : ''));
  // load: sacks, a crate and water jars
  const jute: Mat = { c: 0xa98d5e, r: 0.95 };
  const su = hi ? 10 : lo ? 5 : 7, sv = hi ? 6 : lo ? 3 : 4;
  g.ell(-0.3, 0.84, -1.3, 0.32, 0.2, 0.42, su, sv, jute);
  g.ell(0.32, 0.84, -1.25, 0.3, 0.2, 0.44, su, sv, jute);
  g.ell(0.02, 1.12, -1.28, 0.3, 0.18, 0.42, su, sv, { c: 0x9c8356, r: 0.95 });
  g.box(-0.3, 0.92, -0.35, 0.62, 0.52, 0.6, { c: 0x77583a, r: 0.9 }, '-y');
  if (hi) for (const y of [0.78, 1.06]) g.box(-0.3, y, -0.35, 0.63, 0.03, 0.61, { c: 0x5a4129, r: 0.9 }, '-y+y');
  const jar: Mat = { c: 0x4f86b0, r: 0.3 };
  const js = hi ? 10 : lo ? 5 : 7;
  for (const [x, z] of [[0.3, -0.2], [0.3, -0.55], [0.0, -0.75]]) {
    g.cyl(x, 0.66, z, x, 1.06, z, 0.14, 0.14, js, jar);
    g.cyl(x, 1.06, z, x, 1.16, z, 0.14, 0.04, js, jar);
    if (hi) g.cyl(x, 1.16, z, x, 1.2, z, 0.04, 0.04, 6, { c: 0x2f5a7c, r: 0.4 }, false, true);
  }
  if (lo) g.quad([-0.17, 0.455, -1.825], [0.17, 0.455, -1.825], [0.17, 0.545, -1.825], [-0.17, 0.545, -1.825], M.plateY, 0, 0, -1);
  else plate(g, 0, 0.5, -1.83, -1, true, 0.34, 0.09, hi);
  return g;
}

/** Light truck: cab-over with a drop-side body and a tarpaulin-covered load. */
export function buildTruck(d: number): Geo {
  const g = new Geo();
  const hi = d === 2, lo = d === 0;
  const body = paint(0xffffff, 0.45, 0.05);
  const w = 0.95, R = 0.4;
  const glass = cabGlass(1.62, 0, 1.38, 0.86);
  // cab
  const st = hi
    ? [[1.3, w, 0.62, 2.22], [1.7, w, 0.62, 2.22], [2.1, w, 0.62, 2.22], [2.26, w * 0.995, 0.62, 2.21], [2.38, w * 0.98, 0.62, 2.18], [2.47, w * 0.96, 0.64, 1.3], [2.53, w * 0.92, 0.67, 1.24], [2.56, w * 0.86, 0.72, 1.2]]
    : lo ? [[1.3, w, 0.62, 2.22], [2.2, w, 0.62, 2.22], [2.56, w * 0.88, 0.7, 1.2]]
    : [[1.3, w, 0.62, 2.22], [2.1, w, 0.62, 2.22], [2.38, w * 0.98, 0.62, 2.18], [2.52, w * 0.94, 0.66, 1.3], [2.56, w * 0.86, 0.72, 1.2]];
  cabShell(g, st, (z) => (z <= 2.2 ? 2.22 : 2.22 - ((z - 2.2) / 0.36) * 0.95), 0.14, body, d);
  g.quad([-w * 0.84, 1.36, 2.515], [w * 0.84, 1.36, 2.515], [w * 0.86, 2.02, 2.29], [-w * 0.86, 2.02, 2.29], glass, 0, 0.3, 1);
  const ls = hi ? 12 : lo ? 6 : 8;
  g.mirror(() => {
    g.quad([w + 0.012, 1.38, 2.2], [w + 0.012, 1.38, 1.5], [w + 0.012, 2.0, 1.5], [w + 0.012, 2.0, 2.05], glass, 1, 0, 0);
    g.cyl(w * 0.66, 0.98, 2.5, w * 0.66, 0.98, 2.575, 0.1, 0.095, ls, M.chrome);
    g.disc(w * 0.66, 0.98, 2.577, 0.085, ls, M.head, 0, 0, 1);
    if (!lo) {
      g.box(w + 0.16, 1.75, 2.3, 0.03, 0.26, 0.14, M.trim);
      g.cyl(w, 1.8, 2.25, w + 0.16, 1.8, 2.3, 0.01, 0.01, 3, M.trim);
    }
    if (hi) {
      // indicators, door shut lines, handle, step, window rubber, wiper, mud flap
      g.box(w * 0.66, 0.8, 2.568, 0.13, 0.06, 0.012, M.amber, '-z');
      for (const z of [1.42, 2.22]) g.quad([w + 0.013, 0.72, z - 0.006], [w + 0.013, 0.72, z + 0.006], [w + 0.013, 1.37, z + 0.006], [w + 0.013, 1.37, z - 0.006], M.dark, 1, 0, 0);
      g.box(w + 0.016, 1.26, 1.54, 0.014, 0.025, 0.12, M.trim, '-x');
      g.box(w - 0.03, 0.55, 1.85, 0.1, 0.03, 0.42, M.steel);
      g.quad([w + 0.014, 1.355, 2.2], [w + 0.014, 1.355, 1.5], [w + 0.014, 1.385, 1.5], [w + 0.014, 1.385, 2.2], M.rubber, 1, 0, 0);
      g.cyl(w * 0.5, 1.38, 2.52, w * 0.1, 1.86, 2.36, 0.009, 0.007, 3, M.dark);
      g.quad([w * 0.72, 0.16, 1.28], [w + 0.02, 0.16, 1.28], [w + 0.02, 0.5, 1.3], [w * 0.72, 0.5, 1.3], M.rubber, 0, 0, -1);
    }
  });
  g.quad([-w * 0.5, 0.86, 2.565], [w * 0.5, 0.86, 2.565], [w * 0.5, 1.14, 2.565], [-w * 0.5, 1.14, 2.565], M.dark, 0, 0, 1);
  if (hi) {
    for (let k = 0; k < 4; k++) { const y = 0.89 + k * 0.065; g.quad([-w * 0.46, y, 2.568], [w * 0.46, y, 2.568], [w * 0.46, y + 0.022, 2.568], [-w * 0.46, y + 0.022, 2.568], M.chrome, 0, 0, 1); }
    g.rbox(0, 0.66, 2.585, w * 2.04, 0.17, 0.1, M.trim, 3, 8, 0.08);
    // painted visor band over the windscreen: bright blocks, as trucks here are decorated
    const dec = [0xc8321f, 0xe0b412, 0x2f7a3c, 0xe0b412, 0xc8321f];
    for (let k = 0; k < 5; k++) g.quad([-w * 0.8 + k * w * 0.32, 2.05, 2.285], [-w * 0.8 + (k + 1) * w * 0.32, 2.05, 2.285], [-w * 0.8 + (k + 1) * w * 0.32, 2.16, 2.25], [-w * 0.8 + k * w * 0.32, 2.16, 2.25], { c: dec[k], r: 0.6 }, 0, 0.3, 1);
    g.quad([-w * 0.6, 1.42, 1.296], [w * 0.6, 1.42, 1.296], [w * 0.6, 1.9, 1.296], [-w * 0.6, 1.9, 1.296], glass, 0, 0, -1);
  } else g.box(0, 0.66, 2.58, w * 2.02, 0.16, 0.08, M.trim, lo ? '-z-y' : '');
  if (lo) g.quad([-0.23, 0.6, 2.625], [0.23, 0.6, 2.625], [0.23, 0.72, 2.625], [-0.23, 0.72, 2.625], M.plateY, 0, 0, 1);
  else plate(g, 0, 0.66, hi ? 2.64 : 2.625, 1, true, 0.46, 0.115, hi);
  // chassis, wheels
  g.box(0, 0.58, -0.2, 0.9, 0.22, 4.9, M.dark, '+y');
  for (const z of [1.75, -1.45]) g.mirror(() => g.at(w - 0.17, R, z, () => wheel(g, R, z < 0 && hi ? 0.3 : 0.26, d, 'steel')));
  // load body: timber drop sides
  const wood = paint(0xffffff, 0.8, 0);
  const iron: Mat = { c: 0x2a2b2d, r: 0.6, m: 0.4 };
  const seam: Mat = { c: 0x1c1712, r: 0.9 };
  const L0 = -2.6, L1 = 1.2;
  g.box(0, 0.78, (L0 + L1) / 2, w * 2.06, 0.1, L1 - L0, { c: 0x3a3229, r: 0.9 }, '+y');
  g.mirror(() => {
    g.box(w * 1.03, 1.16, (L0 + L1) / 2, 0.05, 0.68, L1 - L0, wood, '-y');
    if (!lo) for (let z = L0 + 0.1; z < L1; z += 0.74) g.box(w * 1.03 + 0.03, 1.16, z, 0.03, 0.7, 0.07, iron, '-x');
    g.box(w * 0.8, 1.0, L0 - 0.03, 0.14, 0.16, 0.012, M.tail, '+z');
    if (hi) {
      // plank joints, rear mud flaps, amber marker
      for (const y of [0.99, 1.16, 1.33]) g.quad([w * 1.03 + 0.027, y - 0.006, L0 + 0.05], [w * 1.03 + 0.027, y - 0.006, L1 - 0.05], [w * 1.03 + 0.027, y + 0.006, L1 - 0.05], [w * 1.03 + 0.027, y + 0.006, L0 + 0.05], seam, 1, 0, 0);
      g.quad([w * 0.62, 0.14, -1.92], [w + 0.03, 0.14, -1.92], [w + 0.03, 0.62, -1.9], [w * 0.62, 0.62, -1.9], M.rubber, 0, 0, -1);
      g.box(w * 0.52, 1.0, L0 - 0.03, 0.1, 0.12, 0.012, M.amber, '+z');
    }
  });
  if (hi) {
    g.cyl(w * 0.86, 0.52, 0.55, w * 0.86, 0.52, -0.25, 0.17, 0.17, 10, { c: 0x4a4b4e, r: 0.45, m: 0.6 }, true, true); // fuel tank
    // reflective bar under the tailboard
    for (let k = 0; k < 6; k++) g.quad([-w + (k * w) / 3, 0.66, L0 - 0.032], [-w + ((k + 1) * w) / 3, 0.66, L0 - 0.032], [-w + ((k + 1) * w) / 3, 0.74, L0 - 0.032], [-w + (k * w) / 3, 0.74, L0 - 0.032], { c: k % 2 ? 0xd8b41a : 0xa8201c, r: 0.5 }, 0, 0, -1);
    for (const y of [0.99, 1.16, 1.33]) g.quad([-w, y - 0.006, L0 - 0.027], [w, y - 0.006, L0 - 0.027], [w, y + 0.006, L0 - 0.027], [-w, y + 0.006, L0 - 0.027], seam, 0, 0, -1);
  }
  g.box(0, 1.16, L0, w * 2.06, 0.68, 0.05, wood, '-y');
  g.box(0, 1.3, L1, w * 2.06, 0.96, 0.05, wood, '-y');
  // tarpaulin over the load
  const tarp: Mat = { c: 0x2e5378, r: 0.85 };
  const rope: Mat = { c: 0xb8a882, r: 0.9 };
  if (lo) g.box(0, 1.72, (L0 + L1) / 2 - 0.05, w * 1.9, 0.66, L1 - L0 - 0.3, tarp, '-y');
  else g.rbox(0, 1.72, (L0 + L1) / 2 - 0.05, w * 1.96, 0.7, L1 - L0 - 0.2, tarp, 2.6, hi ? 14 : 10, 0.1);
  if (hi) for (const z of [L0 + 0.7, (L0 + L1) / 2, L1 - 0.8]) {
    // ropes lashed over the tarpaulin
    g.box(0, 2.078, z, w * 1.2, 0.012, 0.025, rope, '-y');
    g.mirror(() => g.quad([w * 0.6, 2.082, z - 0.012], [w * 1.0, 1.5, z - 0.012], [w * 1.0, 1.5, z + 0.012], [w * 0.6, 2.082, z + 0.012], rope, 1, 0.6, 0));
  }
  if (lo) g.quad([-0.23, 0.66, L0 - 0.034], [0.23, 0.66, L0 - 0.034], [0.23, 0.78, L0 - 0.034], [-0.23, 0.78, L0 - 0.034], M.plateY, 0, 0, -1);
  else plate(g, 0, hi ? 0.55 : 0.72, L0 - 0.03, -1, true, 0.46, 0.115, hi);
  return g;
}

/** Haath-gaadi: a long two-wheeled hand cart piled with sacks, pushed from behind. */
export function buildHandcart(d: number): Geo {
  const g = new Geo();
  const hi = d === 2, lo = d === 0;
  const wood: Mat = { c: 0x6b5138, r: 0.95 };
  const woodD: Mat = { c: 0x4d3a28, r: 0.95 };
  const iron: Mat = { c: 0x2b2b2d, r: 0.6, m: 0.5 };
  const R = 0.44;
  // bed
  g.box(0, 0.74, 0.25, 1.05, 0.07, 2.3, wood);
  if (hi) for (const x of [-0.26, 0, 0.26]) g.quad([x - 0.004, 0.776, -0.88], [x + 0.004, 0.776, -0.88], [x + 0.004, 0.776, 1.38], [x - 0.004, 0.776, 1.38], { c: 0x2e2218, r: 0.95 }, 0, 1, 0);
  g.mirror(() => {
    g.box(0.5, 0.82, 0.25, 0.05, 0.1, 2.3, woodD, '-y');
    // shafts run back to the pusher
    g.cyl(0.36, 0.76, -0.9, 0.33, 0.98, -1.62, 0.028, 0.024, hi ? 7 : lo ? 3 : 5, woodD, false, true);
    // wheels: wooden rim, spokes, iron tyre
    const seg = hi ? 18 : lo ? 8 : 12, rings: number[][] = [];
    for (const q of [[R - 0.07, -0.03], [R, -0.03], [R, 0.03], [R - 0.07, 0.03]]) {
      const ring: number[] = [];
      for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(0.6 + q[1], R + Math.cos(a) * q[0], 0.25 + Math.sin(a) * q[0]); }
      rings.push(ring);
    }
    g.loft(rings, true, (i) => (i === 1 ? iron : woodD));
    const ns = hi ? 6 : lo ? 2 : 4;
    for (let k = 0; k < ns; k++) { const a = (k / ns) * Math.PI; g.cyl(0.6, R + Math.cos(a) * (R - 0.06), 0.25 + Math.sin(a) * (R - 0.06), 0.6, R - Math.cos(a) * (R - 0.06), 0.25 - Math.sin(a) * (R - 0.06), hi ? 0.016 : 0.018, hi ? 0.016 : 0.018, hi ? 5 : lo ? 3 : 4, woodD); }
    if (!lo) g.cyl(0.52, R, 0.25, 0.66, R, 0.25, 0.06, 0.05, hi ? 8 : 6, woodD, false, true);
    if (hi) { g.cyl(0.66, R, 0.25, 0.69, R, 0.25, 0.025, 0.02, 6, iron, false, true); for (const z of [-0.8, 1.3]) g.box(0.5, 0.95, z, 0.04, 0.32, 0.04, woodD, '-y'); }
  });
  g.cyl(-0.6, R, 0.25, 0.6, R, 0.25, 0.03, 0.03, 4, iron);
  g.box(0, 0.38, 1.25, 0.06, 0.7, 0.06, woodD, '+y'); // prop leg
  // load
  const su = hi ? 10 : lo ? 5 : 7, sv = hi ? 6 : lo ? 3 : 4;
  const sack = (x: number, y: number, z: number, m: Mat, ry = 0) => g.at(x, y, z, () => {
    g.ell(0, 0, 0, 0.26, 0.15, 0.4, su, sv, m);
    if (hi) for (const sz of [0.41, -0.41]) g.ell(0, 0.02, sz, 0.06, 0.05, 0.05, 5, 3, m); // tied ears
  }, ry);
  const j1: Mat = { c: 0xb09464, r: 0.95 }, j2: Mat = { c: 0x9b8154, r: 0.95 }, j3: Mat = { c: 0xc9c2b0, r: 0.9 };
  sack(-0.24, 0.92, 0.95, j1); sack(0.25, 0.92, 0.9, j2, 0.1); sack(-0.24, 0.92, 0.1, j2, -0.08); sack(0.25, 0.92, 0.05, j1);
  sack(0, 1.18, 0.9, j3, 0.05); sack(0, 1.18, 0.1, j1, -0.1); sack(-0.1, 1.42, 0.5, j2, 1.45);
  g.box(0.1, 0.96, -0.6, 0.7, 0.36, 0.5, { c: 0x7c5f3e, r: 0.9 }, '-y');
  if (hi) {
    for (const y of [0.86, 1.06]) g.box(0.1, y, -0.6, 0.71, 0.025, 0.51, { c: 0x5a4129, r: 0.9 }, '-y+y');
    // a rope over the pile
    g.mirror(() => g.quad([0, 1.575, 0.49], [0.5, 0.88, 0.49], [0.5, 0.88, 0.51], [0, 1.575, 0.51], { c: 0xcfc3a0, r: 0.9 }, 1, 0.7, 0));
  }
  // the pusher, leaning into it
  figure(g, { hip: [0, 0.92, -1.86], lean: 0.42, handL: [0.33, 0.99, -1.6], handR: [-0.33, 0.99, -1.6], footL: [0.1, 0.0, -1.78], footR: [-0.1, 0.0, -2.12], helmet: false, shirt: { c: 0xc9c4b4, r: 0.9 }, pants: { c: 0x6a6f7a, r: 0.9 }, headwear: { c: 0xb9b4a4, r: 0.9 } }, d);
  return g;
}
