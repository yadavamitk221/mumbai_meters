// Procedural four-wheeled cars: a lofted lower body (superellipse cross-sections, carved wheel arches), a separate
// greenhouse with real pillars and glass, wheels, lamps, bumpers and trim. One generator, several specs.
//
// Every builder takes a detail level `d`: 3 = the player's own car, 2 = traffic close to the camera, 1 = middle
// distance, 0 = far away. The silhouette and the colour of every zone stay the same from level to level, so the
// switch between them does not show.
import { Geo, sampleRows, type Mat } from './geo';

export const M = {
  glass: { c: 0x1a2228, r: 0.06, m: 0.4 } as Mat,
  chrome: { c: 0xd4d8dc, r: 0.18, m: 0.8 } as Mat,
  steel: { c: 0x8d9094, r: 0.45, m: 0.6 } as Mat,
  rubber: { c: 0x151515, r: 0.93 } as Mat,
  dark: { c: 0x0b0b0c, r: 0.95 } as Mat,
  trim: { c: 0x1b1b1d, r: 0.62 } as Mat,
  head: { c: 0xe9e9e0, r: 0.12, m: 0.2, e: 1 } as Mat,
  tail: { c: 0x8c100c, r: 0.22, e: 2 } as Mat,
  amber: { c: 0xd88a1c, r: 0.3, e: 5 } as Mat,
  reverse: { c: 0xdcdcd6, r: 0.25, e: 4 } as Mat,
  plateW: { c: 0xe6e6e0, r: 0.5 } as Mat,
  plateY: { c: 0xe0b412, r: 0.5 } as Mat,
  ink: { c: 0x101010, r: 0.6 } as Mat,
  skin: { c: 0x8d5a3c, r: 0.75 } as Mat,
  hair: { c: 0x15100d, r: 0.85 } as Mat,
  seat: { c: 0x4d3527, r: 0.7 } as Mat,
};
/** instance-tinted body paint */
export const paint = (c = 0xffffff, r = 0.3, m = 0.12): Mat => ({ c, p: 1, r, m });

export interface CarSpec {
  /** lower body control rows, rear to front: [z, halfWidth, yTop, yMid, yBot] */
  body: number[][];
  nTop: number;
  nBot: number;
  crown: number;
  wheelR: number;
  wheelW: number;
  /** half track (wheel centre x) */
  track: number;
  axF: number;
  axR: number;
  /** greenhouse rows, front to rear: [z, halfWidthBase, halfWidthRoof, yBase, yRoof, cornerFraction] */
  gh: number[][];
  /** one of 'ws' | 'win' | 'pil' | 'rw' per greenhouse interval */
  ghKinds: string[];
  bodyMat: Mat;
  roofMat: Mat;
  /** B-pillar colour when it differs from the roof (blacked out on modern cars) */
  pillarMat?: Mat;
  hub: 'cap' | 'steel' | 'alloy';
}

export interface CarParts { paint: Geo; rest: Geo; glass: Geo }

/** Window glass for a cabin: the shader paints seats, door cards and a driver behind it (see material.ts). */
export function cabGlass(z0: number, pitch: number, belt: number, halfW: number, lit = false): Mat {
  return { c: 0x1a2228, r: 0.06, m: 0, e: lit ? 6 : 0, cab: [z0, pitch, belt, halfW] };
}
/** The glass of a car spec: front seat backs just behind the B-pillar, the back seat ahead of the C-pillar. */
export function carGlass(s: CarSpec): Mat {
  const z0 = s.gh[3][0] - 0.02, rear = s.gh[4][0] - 0.08;
  return cabGlass(z0, z0 - rear, s.gh[2][3], s.gh[2][1] - 0.05);
}

const row: number[] = [];

/** Half-width of the lower body surface at (z, y). */
export function sectionX(s: CarSpec, z: number, y: number): number {
  sampleRows(s.body, z, row);
  const w = row[1], yTop = row[2], yMid = row[3], yBot = row[4];
  if (y >= yMid) {
    const t = Math.min(1, (y - yMid) / Math.max(1e-3, yTop - yMid));
    const sy = Math.pow(t, s.nTop / 2);
    return w * Math.pow(Math.max(0, 1 - sy * sy), 1 / s.nTop);
  }
  const t = Math.min(1, (yMid - y) / Math.max(1e-3, yMid - yBot));
  const sy = Math.pow(t, s.nBot / 2);
  return w * Math.pow(Math.max(0, 1 - sy * sy), 1 / s.nBot);
}

/** Top of the lower body (bonnet / boot surface) on the centre line at z. */
export function topY(s: CarSpec, z: number): number {
  sampleRows(s.body, z, row);
  return row[2] + s.crown;
}

const HALF_LO = [-90, -66, -38, -12, 10, 32, 55, 75, 90];
const HALF_FAR = [-90, -55, -12, 24, 62, 90];
const HALF_MID = [-90, -72, -54, -38, -18, 2, 18, 33, 47, 60, 72, 82, 90];
const HALF_HI = [-90, -80, -66, -50, -34, -18, -6, 6, 16, 28, 40, 52, 63, 73, 82, 90];
const ARCH = [
  [-1, -0.55, 0.55, 1],
  [-1, -0.9, -0.6, 0, 0.6, 0.9, 1],
  [-1, -0.93, -0.74, -0.42, 0, 0.42, 0.74, 0.93, 1],
  [-1, -0.97, -0.88, -0.72, -0.5, -0.25, 0, 0.25, 0.5, 0.72, 0.88, 0.97, 1],
];

export function lowerBody(p: CarParts, s: CarSpec, d: number): void {
  const hi = d === 3, far = d === 0;
  const half = hi ? HALF_HI : d === 2 ? HALF_MID : far ? HALF_FAR : HALF_LO;
  const z0 = s.body[0][0], z1 = s.body[s.body.length - 1][0];
  const Ra = s.wheelR + 0.075;
  let zs: number[] = [];
  for (const r of s.body) zs.push(r[0]);
  if (hi) for (let z = z0; z < z1; z += 0.1) zs.push(z);
  else if (d === 2) for (let z = z0 + 0.12; z < z1 - 0.1; z += 0.24) { if (!zs.some((q) => Math.abs(q - z) < 0.1)) zs.push(z); }
  else if (!far) for (let i = 1; i < s.body.length; i++) if (s.body[i][0] - s.body[i - 1][0] > 0.7) zs.push((s.body[i][0] + s.body[i - 1][0]) / 2);
  if (far) zs = zs.filter((_z, i) => i === 0 || i === zs.length - 1 || i % 2 === 1);
  const arch = ARCH[d];
  const archZ: number[] = [];
  for (const zw of [s.axR, s.axF]) for (const a of arch) archZ.push(zw + a * Ra);
  // drop plain samples that crowd the arch samples, then merge
  const crowd = hi ? 0.035 : d === 2 ? 0.06 : 0.09;
  zs = zs.filter((z) => !archZ.some((a) => Math.abs(a - z) < crowd) && ![s.axR, s.axF].some((zw) => !hi && Math.abs(z - zw) < Ra));
  zs.push(...archZ);
  zs.sort((a, b) => a - b);
  zs = zs.filter((z, i) => (i === 0 || z - zs[i - 1] > 1e-4) && z >= z0 - 1e-6 && z <= z1 + 1e-6);

  const rings: number[][] = [];
  for (const z of zs) {
    sampleRows(s.body, z, row);
    const w = row[1], yTop = row[2];
    let yMid = row[3], yBot = row[4];
    for (const zw of [s.axR, s.axF]) {
      const dz = z - zw;
      if (Math.abs(dz) <= Ra + 1e-6) yBot = Math.max(yBot, s.wheelR + Math.sqrt(Math.max(0, Ra * Ra - dz * dz)));
    }
    yMid = Math.max(yMid, yBot + 0.03);
    const pts: number[][] = [];
    for (const deg of half) {
      const th = (deg * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
      if (deg >= 0) {
        const x = w * Math.pow(c, 2 / s.nTop);
        pts.push([x, yMid + (yTop - yMid) * Math.pow(sn, 2 / s.nTop) + s.crown * Math.pow(sn, 6)]);
      } else {
        pts.push([w * Math.pow(c, 2 / s.nBot), yMid - (yMid - yBot) * Math.pow(-sn, 2 / s.nBot)]);
      }
    }
    const ring: number[] = [];
    for (let k = 0; k < pts.length; k++) ring.push(pts[k][0], pts[k][1], z);
    for (let k = pts.length - 2; k >= 1; k--) ring.push(-pts[k][0], pts[k][1], z);
    rings.push(ring);
  }
  const H = half.length, n = 2 * H - 2;
  const under = (j: number) => { const k = j < H - 1 ? j : n - 1 - j; return half[k + 1] <= -36; };
  p.paint.loft(rings, true, (_i, j) => (under(j) ? M.dark : s.bodyMat), s.bodyMat, s.bodyMat);
  if (far) return;
  // dark chassis block so you cannot see daylight through the wheel tunnels
  const cw = s.track * 2 - s.wheelW - 0.06;
  p.rest.box(0, s.wheelR + 0.05, (s.axF + s.axR) / 2, cw, 0.24, s.axF - s.axR + s.wheelR * 2 + 0.1, M.dark, d === 3 ? '' : '+y');
}

/** Height of the body's upper surface at (x, z): where to lay a seam or a strip on the bonnet or the boot lid. */
export function surfY(s: CarSpec, z: number, x: number): number {
  sampleRows(s.body, z, row);
  const w = row[1], yTop = row[2], yMid = row[3];
  const c = Math.pow(Math.min(1, Math.abs(x) / w), s.nTop / 2);
  const sn = Math.sqrt(Math.max(0, 1 - c * c));
  return yMid + (yTop - yMid) * Math.pow(sn, 2 / s.nTop) + s.crown * Math.pow(sn, 6);
}

/** Cabin above the belt line: pillars, roof and glass. */
export function greenhouse(p: CarParts, s: CarSpec, d: number, crown = 0.022): void {
  const hi = d >= 2;
  const rings: number[][] = [];
  // half profile as (t, u): x = lerp(wb, wr, t) * xs, y = y0 + h * u (+ crown)
  const prof = hi
    ? [[0, 0, 1, 0], [0.5, 0.42, 1, 0], [0.86, 0.8, 1, 0], [0.97, 0.9, 1, 0], [1, 0.965, 0.97, 0], [1, 1, -1, 0.1], [1, 1, -0.75, 0.45], [1, 1, -0.45, 0.8], [1, 1, 0, 1]]
    : [[0, 0, 1, 0], [0.86, 0.8, 1, 0], [1, 0.95, 1, 0], [1, 1, -1, 0.1], [1, 1, -0.5, 0.75], [1, 1, 0, 1]];
  // cell classes along the half profile
  const cls = hi ? ['side', 'side', 'corner', 'corner', 'corner', 'roof', 'roof', 'roof'] : ['side', 'corner', 'corner', 'roof', 'roof'];
  for (const st of s.gh) {
    const [z, wb, wr, y0, y1, cf] = st;
    const h = y1 - y0;
    const cr = h > 0.12 ? crown : 0;
    const pts: number[][] = [];
    for (const q of prof) {
      // q[2] < 0 marks roof points measured as a fraction of the corner x
      const x = q[2] < 0 ? wr * cf * -q[2] : (wb + (wr - wb) * q[0]) * q[2];
      pts.push([x, y0 + h * q[1] + cr * q[3]]);
    }
    const ring: number[] = [];
    for (let k = 0; k < pts.length; k++) ring.push(pts[k][0], pts[k][1], z);
    for (let k = pts.length - 2; k >= 0; k--) ring.push(-pts[k][0], pts[k][1], z);
    rings.push(ring);
  }
  const C = cls.length;
  const classOf = (j: number) => cls[j < C ? j : 2 * C - 1 - j];
  const isGlass = (i: number, j: number) => {
    const kind = s.ghKinds[i], c = classOf(j);
    if (kind === 'ws') return c !== 'corner';
    if (kind === 'rw') return c === 'roof';
    if (kind === 'win') return c === 'side';
    return false;
  };
  // the player's car has real see-through glass; traffic gets the shader's painted cabin
  const glass = d === 3 ? M.glass : carGlass(s);
  const pillar = s.pillarMat ?? s.roofMat;
  p.paint.loft(rings, false, (i, j) => (isGlass(i, j) ? glass : s.ghKinds[i] === 'pil' && classOf(j) !== 'roof' ? pillar : s.roofMat), null, null, (i, j) => (isGlass(i, j) ? p.glass : p.paint));
}

const ALLOY: Mat = { c: 0xb4b7ba, r: 0.32, m: 0.75 };
const ALLOY_IN: Mat = { c: 0x1c1d20, r: 0.6, m: 0.3 };
const STEEL_WHEEL: Mat = { c: 0x2a2a2c, r: 0.55, m: 0.4 };

/** A wheel centred on the origin with its axle along X; the outer face looks towards +x. */
export function wheel(g: Geo, R: number, W: number, d: number, hub: 'cap' | 'steel' | 'alloy' = 'cap'): void {
  const rim = R * 0.62;
  const lathe = (prof: [number, number, Mat][], seg: number) => {
    const rings: number[][] = [];
    for (const q of prof) {
      const ring: number[] = [];
      for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(q[1], Math.cos(a) * Math.max(q[0], 1e-4), Math.sin(a) * Math.max(q[0], 1e-4)); }
      rings.push(ring);
    }
    g.loft(rings, true, (i) => prof[i + 1][2]);
  };
  if (d === 0) {
    // capped inside: the far-side wheels show under the car
    lathe([[0, -W / 2, M.rubber], [R, -W / 2, M.rubber], [R, W / 2, M.rubber], [rim, W / 2 + 0.01, M.rubber], [0, W / 2 + 0.012, hub === 'alloy' ? { c: 0x77797c, r: 0.4, m: 0.6 } : hub === 'cap' ? { c: 0x6e7072, r: 0.4, m: 0.5 } : STEEL_WHEEL]], 6);
    return;
  }
  if (d === 1) {
    const face: [number, number, Mat][] = hub === 'cap'
      ? [[rim * 0.93, W / 2 - 0.025, STEEL_WHEEL], [rim * 0.55, W / 2 - 0.01, STEEL_WHEEL], [0, W / 2 + 0.024, M.chrome]]
      : hub === 'alloy' ? [[rim * 0.93, W / 2 - 0.02, ALLOY], [rim * 0.3, W / 2 - 0.03, { c: 0x5d5f62, r: 0.45, m: 0.5 }], [0, W / 2 - 0.005, ALLOY]]
      : [[rim * 0.9, W / 2 - 0.04, STEEL_WHEEL], [rim * 0.45, W / 2 - 0.03, STEEL_WHEEL], [0, W / 2 + 0.02, { c: 0x4a4b4e, r: 0.5, m: 0.5 }]];
    lathe([[0, -W / 2, M.dark], [R * 0.97, -W * 0.46, M.rubber], [R, W * 0.3, M.rubber], [rim, W / 2, M.rubber], ...face], 10);
    return;
  }
  if (d === 3) {
    const hubMat: Mat = hub === 'cap' ? M.chrome : hub === 'alloy' ? ALLOY : STEEL_WHEEL;
    lathe([[0, -W / 2, M.dark], [rim, -W / 2, M.dark], [R * 0.95, -W / 2, M.rubber], [R, -W * 0.32, M.rubber], [R, W * 0.32, M.rubber], [R * 0.95, W / 2, M.rubber],
      [rim + 0.012, W / 2 + 0.004, M.rubber], [rim, W / 2 - 0.006, hubMat], [rim * 0.93, W / 2 - 0.03, hubMat], [rim * 0.72, W / 2 - 0.022, hubMat], [rim * 0.45, W / 2 + 0.012, hubMat], [0, W / 2 + 0.024, hubMat]], 28);
    // slots in the steel rim and a valve stem so the spin is visible
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      g.at(W / 2 - 0.024, Math.cos(a) * rim * 0.83, Math.sin(a) * rim * 0.83, () => g.disc(0, 0, 0, 0.016, 8, M.dark, 1, 0, 0, 0.026), 0);
    }
    g.cyl(W / 2 - 0.02, rim * 0.97, 0, W / 2 + 0.012, rim * 0.93, 0, 0.006, 0.005, 6, M.rubber, false, true);
    return;
  }
  // d === 2: a round tyre with a shoulder, a rim with a lip, and a proper wheel centre
  const seg = R > 0.36 ? 16 : 14;
  const tyre: [number, number, Mat][] = [[0, -W / 2, M.dark], [R * 0.93, -W / 2, M.rubber], [R, -W * 0.3, M.rubber], [R, W * 0.3, M.rubber], [R * 0.94, W / 2, M.rubber], [rim + 0.014, W / 2 + 0.003, M.rubber]];
  if (hub === 'cap') {
    // black steel wheel, chrome dome cap
    lathe([...tyre, [rim, W / 2 - 0.008, M.chrome], [rim * 0.9, W / 2 - 0.034, STEEL_WHEEL], [rim * 0.6, W / 2 - 0.02, STEEL_WHEEL], [rim * 0.56, W / 2 + 0.004, M.chrome], [rim * 0.34, W / 2 + 0.02, M.chrome], [0, W / 2 + 0.027, M.chrome]], seg);
    for (let k = 0; k < 6; k++) {
      const a = ((k + 0.5) / 6) * Math.PI * 2;
      g.at(W / 2 - 0.026, Math.cos(a) * rim * 0.76, Math.sin(a) * rim * 0.76, () => g.disc(0, 0, 0, 0.015, 5, M.dark, 1, 0, 0, 0.024), 0);
    }
  } else if (hub === 'alloy') {
    lathe([...tyre, [rim, W / 2 - 0.006, ALLOY], [rim * 0.93, W / 2 - 0.02, ALLOY], [rim * 0.9, W / 2 - 0.05, ALLOY_IN], [0, W / 2 - 0.05, ALLOY_IN]], seg);
    // five spokes and a centre cap standing proud of the dark well
    const xf = W / 2 - 0.014, r0 = rim * 0.16, r1 = rim * 0.94;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3, c = Math.cos(a), sn = Math.sin(a);
      const w0 = rim * 0.13, w1 = rim * 0.085;
      g.quad([xf, c * r0 + sn * w0, sn * r0 - c * w0], [xf - 0.006, c * r1 + sn * w1, sn * r1 - c * w1], [xf - 0.006, c * r1 - sn * w1, sn * r1 + c * w1], [xf, c * r0 - sn * w0, sn * r0 + c * w0], ALLOY, 1, 0, 0);
    }
    g.disc(xf + 0.004, 0, 0, rim * 0.25, 8, ALLOY, 1, 0, 0);
  } else {
    // dished steel truck wheel with a hub and wheel nuts
    const hubC: Mat = { c: 0x4a4b4e, r: 0.5, m: 0.5 };
    lathe([...tyre, [rim, W / 2 - 0.01, STEEL_WHEEL], [rim * 0.84, W / 2 - 0.07, STEEL_WHEEL], [rim * 0.5, W / 2 - 0.055, STEEL_WHEEL], [rim * 0.44, W / 2 + 0.015, hubC], [rim * 0.3, W / 2 + 0.03, hubC], [0, W / 2 + 0.034, hubC]], seg);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.at(W / 2 - 0.058, Math.cos(a) * rim * 0.66, Math.sin(a) * rim * 0.66, () => g.disc(0, 0, 0, rim * 0.055, 4, M.steel, 1, 0, 0), 0);
    }
  }
}

export function addWheels(g: Geo, s: CarSpec, d: number): void {
  for (const z of [s.axF, s.axR])
    g.mirror(() => g.at(s.track, s.wheelR, z, () => wheel(g, s.wheelR, s.wheelW, d, s.hub)));
}

/** Number plate with stand-in glyph blocks (the player's taxi gets a real texture instead). */
export function plate(g: Geo, x: number, y: number, z: number, facing: number, yellow: boolean, w = 0.46, h = 0.115, fine = false): void {
  const zf = z + 0.005 * facing;
  g.box(x, y, z, w, h, 0.008, yellow ? M.plateY : M.plateW, facing > 0 ? '-z' : '+z');
  if (fine) {
    // "MH 01 AB 1234": ten characters in four groups
    const cw = (w - 0.06) / 12.2, ch = h * 0.5;
    let cx = x - w / 2 + 0.03;
    for (const n of [2, 2, 2, 4]) {
      for (let k = 0; k < n; k++) {
        const x0 = cx + cw * 0.14, x1 = cx + cw * 0.86, tall = (k + n) % 3 === 0 ? 0.8 : 1;
        g.quad([x0, y - ch / 2, zf], [x1, y - ch / 2, zf], [x1, y - ch / 2 + ch * tall, zf], [x0, y - ch / 2 + ch * tall, zf], M.ink, 0, 0, facing);
        cx += cw;
      }
      cx += cw * 0.73;
    }
    return;
  }
  const ks = (w - 0.07) / 0.364;
  const widths = [0.062, 0.05, 0.062, 0.118];
  let cx = x - w / 2 + 0.035;
  for (let i = 0; i < widths.length; i++) {
    const gw = widths[i] * ks;
    g.quad([cx, y - h * 0.28, zf], [cx + gw, y - h * 0.28, zf], [cx + gw, y + h * 0.28, zf], [cx, y + h * 0.28, zf], M.ink, 0, 0, facing);
    cx += gw + 0.024 * ks;
  }
}

/** Thin dark shut line following the body side at a fixed z, from y0 to y1 (both sides). */
export function doorLine(g: Geo, s: CarSpec, z: number, y0: number, y1: number, n = 4): void {
  g.mirror(() => {
    for (let i = 0; i < n; i++) {
      const ya = y0 + ((y1 - y0) * i) / n, yb = y0 + ((y1 - y0) * (i + 1)) / n;
      const xa = sectionX(s, z, ya) + 0.003, xb = sectionX(s, z, yb) + 0.003;
      g.quad([xa, ya, z - 0.006], [xa, ya, z + 0.006], [xb, yb, z + 0.006], [xb, yb, z - 0.006], M.dark, 1, 0, 0);
    }
  });
}

/** Strip running along the flank at height y between two z positions (chrome rubbing strip, black cladding ...). */
export function sideStrip(g: Geo, s: CarSpec, za: number, zb: number, y: number, hgt: number, m: Mat, n = 6, proud = 0.008): void {
  g.mirror(() => {
    for (let i = 0; i < n; i++) {
      const z0 = za + ((zb - za) * i) / n, z1 = za + ((zb - za) * (i + 1)) / n;
      const q = (z: number, yy: number) => [sectionX(s, z, yy) + proud, yy, z];
      g.quad(q(z0, y - hgt / 2), q(z1, y - hgt / 2), q(z1, y + hgt / 2), q(z0, y + hgt / 2), m, 1, 0, 0);
      if (i === 0) g.quad(q(z0, y - hgt / 2), q(z0, y + hgt / 2), [q(z0, y + hgt / 2)[0] - 0.02, y + hgt / 2, z0], [q(z0, y - hgt / 2)[0] - 0.02, y - hgt / 2, z0], m, 0, 0, za < zb ? -1 : 1);
    }
  });
}

/** Chrome bumper bar wrapping a car end. `zf` is the face position, sign = +1 front, -1 rear. */
export function bumper(g: Geo, halfW: number, y: number, zf: number, sign: number, m: Mat, d: number, hgt = 0.085, depth = 0.05): void {
  const path: number[][] = [];
  const pts = d === 3 ? [-1, -0.97, -0.9, -0.7, -0.35, 0, 0.35, 0.7, 0.9, 0.97, 1] : d === 2 ? [-1, -0.97, -0.9, -0.55, 0, 0.55, 0.9, 0.97, 1] : [-1, -0.93, -0.6, 0, 0.6, 0.93, 1];
  for (const t of pts) {
    const a = Math.abs(t);
    // gentle bow across the front, tight wrap round the corners
    const back = a > 0.9 ? (a - 0.9) * 10 * 0.28 + 0.035 : a * a * 0.043;
    path.push([t * halfW, y, zf - sign * back]);
  }
  const hw = depth / 2, hh = hgt / 2;
  const prof = d === 3
    ? [[-hw, -hh * 0.6], [-hw * 0.4, -hh], [hw * 0.5, -hh], [hw, -hh * 0.5], [hw, hh * 0.5], [hw * 0.5, hh], [-hw * 0.4, hh], [-hw, hh * 0.6]]
    : d === 2 ? [[-hw, -hh * 0.7], [hw * 0.4, -hh], [hw, -hh * 0.45], [hw, hh * 0.45], [hw * 0.4, hh], [-hw, hh * 0.7]]
    : [[-hw, -hh], [hw, -hh * 0.6], [hw, hh * 0.6], [-hw, hh]];
  g.sweep(path, prof, m, true);
}

/** Thin strip laid on the upper body surface along z at a fixed x (bonnet seams, chrome spears). */
export function topStrip(g: Geo, s: CarSpec, x: number, za: number, zb: number, wid: number, m: Mat, n = 5, proud = 0.004): void {
  for (let i = 0; i < n; i++) {
    const z0 = za + ((zb - za) * i) / n, z1 = za + ((zb - za) * (i + 1)) / n;
    const q = (xx: number, z: number) => [xx, surfY(s, z, xx) + proud, z];
    g.quad(q(x - wid / 2, z0), q(x + wid / 2, z0), q(x + wid / 2, z1), q(x - wid / 2, z1), m, 0, 1, 0);
  }
}

// ====================================================================== specs

const TAXI_BLACK = 0x131416, TAXI_YELLOW = 0xdfae0a;

/** The kaali-peeli: a compact 1960s three-box saloon, 4.0 x 1.6 x 1.45 m. */
export const TAXI: CarSpec = {
  body: [
    [-1.985, 0.655, 0.8, 0.62, 0.45],
    [-1.93, 0.73, 0.855, 0.61, 0.39],
    [-1.8, 0.765, 0.895, 0.6, 0.34],
    [-1.15, 0.79, 0.94, 0.6, 0.31],
    [-0.5, 0.8, 0.958, 0.6, 0.3],
    [0.3, 0.8, 0.962, 0.6, 0.3],
    [0.76, 0.798, 0.958, 0.6, 0.3],
    [1.22, 0.79, 0.93, 0.6, 0.31],
    [1.62, 0.78, 0.905, 0.6, 0.33],
    [1.82, 0.77, 0.885, 0.61, 0.36],
    [1.93, 0.745, 0.86, 0.62, 0.4],
    [1.985, 0.685, 0.815, 0.63, 0.45],
  ],
  nTop: 3.1, nBot: 3.6, crown: 0.022,
  wheelR: 0.3, wheelW: 0.155, track: 0.64, axF: 1.2, axR: -1.14,
  gh: [
    [0.76, 0.745, 0.745, 0.945, 0.965, 0.9],
    [0.43, 0.75, 0.625, 0.95, 1.425, 0.8],
    [-0.02, 0.752, 0.63, 0.95, 1.44, 0.8],
    [-0.08, 0.752, 0.63, 0.95, 1.44, 0.8],
    [-0.62, 0.748, 0.625, 0.948, 1.434, 0.8],
    [-0.84, 0.745, 0.62, 0.946, 1.42, 0.8],
    [-1.1, 0.735, 0.735, 0.93, 0.95, 0.88],
  ],
  ghKinds: ['ws', 'win', 'pil', 'win', 'pil', 'rw'],
  bodyMat: paint(TAXI_BLACK, 0.28, 0.1),
  roofMat: paint(TAXI_YELLOW, 0.34, 0.05),
  hub: 'cap',
};

export const TAXI_DIMS = { length: 4.06, width: 1.6, height: 1.45 };

/** Everything on the kaali-peeli that is shared by the player's car and the instanced traffic versions. */
export function taxiDetails(p: CarParts, d: number): void {
  const s = TAXI, g = p.rest;
  const hi = d === 3, near = d >= 2;
  // bumpers with over-riders
  bumper(g, 0.79, 0.43, 2.035, 1, M.chrome, d);
  bumper(g, 0.78, 0.44, -2.035, -1, M.chrome, d);
  if (near) g.mirror(() => {
    g.rbox(0.33, 0.45, 2.045, 0.05, 0.15, 0.05, M.chrome, 3, hi ? 10 : 6);
    g.rbox(0.33, 0.46, -2.045, 0.05, 0.15, 0.05, M.chrome, 3, hi ? 10 : 6);
  });
  // grille: chrome surround with dark slats
  const gz = 1.99;
  g.box(0, 0.655, gz, 0.78, 0.2, 0.012, M.chrome, hi ? '' : '-z');
  const slats = hi ? 7 : near ? 6 : 4;
  for (let i = 0; i < slats; i++) {
    const y = 0.575 + ((i + 0.5) * 0.16) / slats;
    g.quad([-0.36, y - 0.055 / slats, gz + 0.0075], [0.36, y - 0.055 / slats, gz + 0.0075], [0.36, y + 0.055 / slats, gz + 0.0075], [-0.36, y + 0.055 / slats, gz + 0.0075], M.dark, 0, 0, 1);
  }
  if (near) g.box(0, 0.655, gz + 0.009, 0.02, 0.19, 0.006, M.chrome, hi ? '' : '-z');
  // round headlamps in chrome bezels, small amber lamps below
  g.mirror(() => {
    const seg = hi ? 20 : near ? 12 : 8;
    g.cyl(0.55, 0.7, 1.9, 0.55, 0.7, 2.0, 0.108, 0.1, seg, M.chrome);
    if (near) g.at(0.55, 0.7, 1.995, () => g.ell(0, 0, 0, 0.09, 0.09, 0.03, seg, hi ? 5 : 3, M.head));
    else g.disc(0.55, 0.7, 2.002, 0.09, seg, M.head, 0, 0, 1);
    if (near) g.cyl(0.57, 0.545, 1.95, 0.57, 0.545, 1.992, 0.04, 0.036, hi ? 12 : 8, M.chrome);
    g.disc(0.57, 0.545, 1.993, 0.03, hi ? 12 : near ? 8 : 5, M.amber, 0, 0, 1);
    // tail lamps: upright red lenses on the fin ends
    if (near) {
      const sg = hi ? 10 : 6;
      g.rbox(0.6, 0.72, -1.975, 0.085, 0.2, 0.05, M.chrome, 3, sg);
      g.rbox(0.6, 0.745, -1.992, 0.06, 0.1, 0.03, M.tail, 3, sg);
      g.rbox(0.6, 0.655, -1.992, 0.06, 0.05, 0.03, M.amber, 3, sg);
    } else {
      g.box(0.6, 0.72, -1.98, 0.085, 0.2, 0.04, M.chrome, '+z-y+y');
      g.box(0.6, 0.745, -1.995, 0.06, 0.1, 0.02, M.tail, '+z');
      g.box(0.6, 0.655, -1.995, 0.06, 0.05, 0.02, M.amber, '+z');
    }
    // door handles
    if (near) {
      g.box(sectionX(s, 0.02, 0.86) + 0.012, 0.86, 0.02, 0.02, 0.02, 0.11, M.chrome, hi ? '' : '-x');
      g.box(sectionX(s, -0.72, 0.86) + 0.012, 0.86, -0.72, 0.02, 0.02, 0.11, M.chrome, hi ? '' : '-x');
    }
    // quarter-light divider
    if (d === 2) g.box(0.722, 1.18, 0.3, 0.012, 0.44, 0.018, M.chrome, '-x-y');
  });
  if (near) g.box(0.18, 0.6, -1.99, 0.06, 0.05, 0.012, M.reverse, hi ? '' : '+z');
  // chrome rubbing strip, shut lines, boot and bonnet seams
  sideStrip(g, s, -1.82, 1.8, 0.7, 0.022, M.chrome, hi ? 14 : near ? 10 : 6);
  doorLine(g, s, 0.66, 0.36, 0.95, hi ? 6 : near ? 5 : 3);
  doorLine(g, s, -0.05, 0.34, 0.95, hi ? 6 : near ? 5 : 3);
  doorLine(g, s, -0.78, 0.36, 0.95, hi ? 6 : near ? 5 : 3);
  if (d === 2) {
    // chrome spear down the bonnet, bonnet and boot shut lines, boot handle, exhaust
    topStrip(g, s, 0, 0.82, 1.93, 0.022, M.chrome, 5, 0.005);
    g.mirror(() => { topStrip(g, s, 0.6, 0.8, 1.9, 0.01, M.dark, 5, 0.002); topStrip(g, s, 0.6, -1.14, -1.93, 0.01, M.dark, 4, 0.002); });
    g.box(0, 0.83, -1.995, 0.16, 0.022, 0.02, M.chrome, '+z');
    g.cyl(-0.42, 0.27, -1.8, -0.42, 0.26, -2.03, 0.024, 0.026, 6, M.steel, false, true);
  }
  // belt-line chrome under the windows
  g.mirror(() => {
    g.quad([0.752, 0.95, 0.72], [0.752, 0.95, -1.1], [0.75, 0.972, -1.1], [0.75, 0.972, 0.72], M.chrome, 1, 0, 0);
  });
  // door mirror (driver sits on the right = -x)
  if (near) g.cyl(-0.78, 0.99, 0.6, -0.88, 1.03, 0.6, 0.008, 0.008, hi ? 5 : 4, M.chrome);
  if (near) g.at(-0.89, 1.04, 0.6, () => g.ell(0, 0, 0, 0.018, 0.045, 0.055, hi ? 10 : 8, hi ? 5 : 4, M.chrome));
  else g.box(-0.89, 1.04, 0.6, 0.03, 0.08, 0.1, M.chrome, '-y+y');
  // wipers
  if (near) for (const x of [-0.3, 0.25]) g.cyl(x, 0.975, 0.74, x + 0.26, 1.0, 0.715, 0.006, 0.004, hi ? 5 : 3, M.dark);
  // roof luggage carrier
  const cy = 1.5, cz0 = -0.62, cz1 = 0.18, cw = 0.5;
  const tube = (a: number[], b: number[], r = 0.011) => g.cyl(a[0], a[1], a[2], b[0], b[1], b[2], near ? r : r * 1.3, near ? r : r * 1.3, hi ? 8 : near ? 5 : 3, M.steel);
  g.mirror(() => {
    tube([cw, cy, cz0], [cw, cy, cz1]);
    tube([cw, cy + 0.06, cz0], [cw, cy + 0.06, cz1], 0.008);
    for (const z of near ? [cz0, (cz0 + cz1) / 2, cz1] : [cz0, cz1]) { tube([cw, 1.425, z], [cw, cy + 0.06, z], 0.008); }
  });
  for (const z of near ? [cz0, cz0 + 0.27, cz0 + 0.53, cz1] : [cz0, (cz0 + cz1) / 2, cz1]) tube([-cw, cy, z], [cw, cy, z]);
  if (near) tube([-cw, cy + 0.06, cz0], [cw, cy + 0.06, cz0], 0.008);
  if (near) tube([-cw, cy + 0.06, cz1], [cw, cy + 0.06, cz1], 0.008);
  // TAXI roof sign
  if (near) g.rbox(0, 1.505, 0.33, 0.34, 0.1, 0.09, { c: 0xe8b60c, r: 0.45, e: 3 }, 4, hi ? 12 : 8, 0.08);
  else g.box(0, 1.5, 0.33, 0.34, 0.1, 0.09, { c: 0xe8b60c, r: 0.45, e: 3 }, '-y');
  if (near) g.box(0, 1.452, 0.33, 0.2, 0.025, 0.06, M.trim, hi ? '' : '-y+y');
  if (!hi) {
    // lettering stand-in (the player's sign has the real word)
    const zs = near ? 0.3765 : 0.377;
    if (near) for (let k = 0; k < 4; k++) { const x0 = -0.105 + k * 0.056; g.quad([x0, 1.482, zs], [x0 + 0.04, 1.482, zs], [x0 + 0.04, 1.528, zs], [x0, 1.528, zs], M.ink, 0, 0, 1); g.quad([x0, 1.482, 0.2835], [x0 + 0.04, 1.482, 0.2835], [x0 + 0.04, 1.528, 0.2835], [x0, 1.528, 0.2835], M.ink, 0, 0, -1); }
    else g.quad([-0.11, 1.48, zs], [0.11, 1.48, zs], [0.11, 1.53, zs], [-0.11, 1.53, zs], M.ink, 0, 0, 1);
  }
  // fare meter with its flag, outside on the kerb-side scuttle
  if (near) {
    g.rbox(0.62, 1.03, 0.78, 0.1, 0.12, 0.09, { c: 0x3b3d40, r: 0.5, m: 0.5 }, 4, hi ? 10 : 6);
    g.cyl(0.62, 0.96, 0.78, 0.62, 0.975, 0.78, 0.02, 0.02, 6, M.steel);
    g.disc(0.62, 1.03, 0.826, 0.035, hi ? 12 : 8, { c: 0xe6e2d6, r: 0.4 }, 0, 0, 1);
  } else g.box(0.62, 1.02, 0.78, 0.1, 0.13, 0.09, { c: 0x3b3d40, r: 0.5, m: 0.5 }, '-y');
  g.box(0.685, 1.075, 0.78, 0.008, 0.075, 0.05, { c: 0xb8261c, r: 0.5 }, near ? '' : '-y+y+z-z');
  // plates (traffic copies only; the player's car has textured plates)
  if (!hi) { plate(g, 0, 0.54, 2.0, 1, true, 0.4, 0.1, near); plate(g, 0, 0.6, -1.992, -1, true, 0.4, 0.1, near); }
}

/** Seats, dashboard, steering wheel and the driver. Only worth building where the cabin is see-through. */
export function taxiInterior(g: Geo): void {
  const vinyl: Mat = { c: 0x5b3d2b, r: 0.6 };
  const dash: Mat = { c: 0x222223, r: 0.7 };
  g.box(0, 0.93, -0.16, 1.42, 0.03, 1.8, { c: 0x18181a, r: 0.95 }); // floor / door cards at belt level
  g.rbox(0, 0.86, 0.12, 1.36, 0.16, 0.5, vinyl, 5, 12, 0.1); // front bench
  g.at(0, 1.09, -0.14, () => g.rbox(0, 0, 0, 1.36, 0.46, 0.13, vinyl, 5, 12, 0.1));
  g.rbox(0, 0.86, -0.56, 1.36, 0.16, 0.46, vinyl, 5, 12, 0.1); // rear bench
  g.rbox(0, 1.06, -0.8, 1.36, 0.4, 0.12, vinyl, 5, 12, 0.1);
  g.rbox(0, 0.975, 0.67, 1.44, 0.1, 0.2, dash, 4, 12, 0.1);
  // instrument pod and meter repeater
  g.rbox(-0.36, 1.03, 0.62, 0.26, 0.07, 0.1, dash, 4, 10, 0.1);
  // steering column and wheel (right-hand drive: driver at -x)
  const sx = -0.36, sy = 1.1, sz = 0.4;
  g.cyl(sx, 1.0, 0.62, sx, sy, sz, 0.018, 0.018, 8, M.trim);
  const rimR = 0.175, tilt = 0.45;
  let prev: number[] | null = null;
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const lx = Math.cos(a) * rimR, ly = Math.sin(a) * rimR;
    const pnt = [sx + lx, sy + ly * Math.cos(tilt), sz + ly * Math.sin(tilt)];
    if (prev) g.cyl(prev[0], prev[1], prev[2], pnt[0], pnt[1], pnt[2], 0.013, 0.013, 6, { c: 0xd8d2c0, r: 0.5 });
    prev = pnt;
  }
  for (const a of [0.2, Math.PI - 0.2, -Math.PI / 2]) {
    const lx = Math.cos(a) * rimR, ly = Math.sin(a) * rimR;
    g.cyl(sx, sy, sz, sx + lx, sy + ly * Math.cos(tilt), sz + ly * Math.sin(tilt), 0.009, 0.009, 5, M.chrome);
  }
  // driver in khaki
  const khaki: Mat = { c: 0x8f8057, r: 0.85 };
  g.at(sx, 0, 0, () => {
    g.ell(0, 1.06, -0.02, 0.2, 0.27, 0.13, 12, 8, khaki); // torso
    g.cyl(0, 1.26, -0.01, 0, 1.31, 0.0, 0.05, 0.048, 8, M.skin);
    g.ell(0, 1.36, 0.01, 0.088, 0.105, 0.1, 12, 8, M.skin); // head
    g.ell(0, 1.385, -0.012, 0.092, 0.088, 0.1, 12, 6, M.hair);
    g.ell(0, 1.325, 0.09, 0.03, 0.02, 0.02, 6, 4, M.hair); // moustache
    g.mirror((sd) => {
      g.ell(0.2, 1.2, -0.01, 0.07, 0.07, 0.07, 8, 6, khaki);
      g.cyl(0.21, 1.19, 0.0, 0.25, 1.03, 0.16, 0.048, 0.042, 8, khaki);
      g.cyl(0.25, 1.03, 0.16, 0.15 + sd * 0.0, 1.13, 0.37, 0.04, 0.034, 8, M.skin);
      g.ell(0.15, 1.135, 0.385, 0.035, 0.035, 0.04, 6, 4, M.skin);
    });
    g.cyl(-0.1, 0.9, 0.1, -0.1, 0.92, 0.45, 0.075, 0.06, 8, { c: 0x6f6444, r: 0.85 });
    g.cyl(0.1, 0.9, 0.1, 0.1, 0.92, 0.45, 0.075, 0.06, 8, { c: 0x6f6444, r: 0.85 });
  });
}

/** The kaali-peeli as it appears in traffic. */
export function buildTaxi(d: number): Geo {
  if (d === 0) return buildCarFar(TAXI, { lampY: 0.7, tailY: 0.72, round: true });
  const g = new Geo();
  const p: CarParts = { paint: g, rest: g, glass: g };
  lowerBody(p, TAXI, d);
  greenhouse(p, TAXI, d);
  addWheels(g, TAXI, d);
  taxiDetails(p, d);
  return g;
}

// ---------------------------------------------------------------------- modern cars

interface ModernOpts { lampY: number; lampW: number; tailY: number; grilleY: number; cladding?: boolean; rails?: number; hatch?: boolean }

/**
 * A lamp or trim patch that starts on the flat end face of the body at |x| = x0 and wraps round the corner onto the
 * flank, following the lofted surface. `sign` = +1 at the nose, -1 at the tail. `rise` lifts the lower edge along the
 * flank (swept-back lamps); x0 < 0 leaves out the part on the end face. Call inside `g.mirror`.
 */
function cornerPatch(g: Geo, s: CarSpec, sign: number, x0: number, yLo: number, yHi: number, depth: number, m: Mat, rise = 0, proud = 0.006): void {
  const rows = sign > 0 ? s.body.slice().reverse() : s.body;
  const zEnd = rows[0][0];
  // the end face is only so tall: keep the patch on it
  yHi = Math.min(yHi, rows[0][2] - 0.014);
  const X = (z: number, y: number) => sectionX(s, z, y) + proud;
  const zf = zEnd + sign * proud;
  if (x0 >= 0) g.quad([x0, yLo, zf], [X(zEnd, yLo) - proud, yLo, zf], [X(zEnd, yHi) - proud, yHi, zf], [x0, yHi, zf], m, 0, 0, sign);
  let za = zEnd, ya = yLo;
  for (let i = 1; i < rows.length; i++) {
    const zb = rows[i][0], t = Math.min(1, Math.abs(zb - zEnd) / depth);
    const zc = zEnd + (zb - zEnd) * (t < 1 ? 1 : depth / Math.abs(zb - zEnd));
    const yb = yLo + (yHi - yLo) * rise * t;
    g.quad([X(za, ya), ya, za + sign * proud * 0.6], [X(zc, yb), yb, zc + sign * proud * 0.6], [X(zc, yHi), yHi, zc + sign * proud * 0.6], [X(za, yHi), yHi, za + sign * proud * 0.6], m, 1, 0, sign * 0.5);
    if (t >= 1) break;
    za = zc; ya = yb;
  }
}

function modernDetails(p: CarParts, s: CarSpec, o: ModernOpts, d: number): void {
  const g = p.rest;
  const near = d >= 2;
  const noseZ = s.body[s.body.length - 1][0], tailZ = s.body[0][0];
  const wF = s.body[s.body.length - 1][1], wR = s.body[0][1];
  const fz = noseZ + 0.004, rz = tailZ - 0.004;
  const wide = Math.max(s.body[2][1], s.body[s.body.length - 3][1]);
  // painted bumpers standing a little proud of the body, black valance underneath
  const by = o.grilleY, bh = 0.2, bd = 0.1;
  bumper(g, wide + 0.012, by, noseZ + 0.03, 1, s.bodyMat, d, bh, bd);
  bumper(g, wide + 0.012, by + 0.01, tailZ - 0.03, -1, s.bodyMat, d, bh, bd);
  const bf = noseZ + 0.03 + bd / 2 + 0.002, br = tailZ - 0.03 - bd / 2 - 0.002;
  const bow = (x: number) => (x / (wide + 0.012)) ** 2 * 0.043;
  const onF = (x0: number, x1: number, y0: number, y1: number, m: Mat, lift = 0) => g.quad([x0, y0, bf - bow(x0) + lift], [x1, y0, bf - bow(x1) + lift], [x1, y1, bf - bow(x1) + lift], [x0, y1, bf - bow(x0) + lift], m, 0, 0, 1);
  const onR = (x0: number, x1: number, y0: number, y1: number, m: Mat, lift = 0) => g.quad([x0, y0, br + bow(x0) - lift], [x1, y0, br + bow(x1) - lift], [x1, y1, br + bow(x1) - lift], [x0, y1, br + bow(x0) - lift], m, 0, 0, -1);
  // air intake in the bumper, slim grille with a chrome bar between the lamps
  onF(-wF * 0.72, 0, by - 0.075, by + 0.05, M.dark); onF(0, wF * 0.72, by - 0.075, by + 0.05, M.dark);
  g.quad([-wF * 0.46, o.lampY - 0.045, fz], [wF * 0.46, o.lampY - 0.045, fz], [wF * 0.46, o.lampY + 0.04, fz], [-wF * 0.46, o.lampY + 0.04, fz], M.trim, 0, 0, 1);
  g.quad([-wF * 0.42, o.lampY - 0.006, fz + 0.002], [wF * 0.42, o.lampY - 0.006, fz + 0.002], [wF * 0.42, o.lampY + 0.008, fz + 0.002], [-wF * 0.42, o.lampY + 0.008, fz + 0.002], M.chrome, 0, 0, 1);
  if (near) {
    for (const k of [-0.045, 0.02]) for (const sg of [-1, 1]) onF(Math.min(0, sg * wF * 0.68), Math.max(0, sg * wF * 0.68), by + k - 0.005, by + k + 0.005, { c: 0x34363a, r: 0.5, m: 0.3 }, 0.002);
    g.disc(0, o.lampY + 0.001, fz + 0.004, 0.036, 8, M.chrome, 0, 0, 1, 0.027);
    onR(-wR * 0.8, 0, by - 0.08, by - 0.02, M.trim); onR(0, wR * 0.8, by - 0.08, by - 0.02, M.trim);
  } else onR(-wR * 0.8, wR * 0.8, by - 0.08, by - 0.02, M.trim);
  const lens: Mat = { c: 0xc9ced3, r: 0.1, m: 0.7, e: 1 };
  const housing: Mat = { c: 0x17181a, r: 0.35, m: 0.3 };
  g.mirror(() => {
    // headlamps that wrap the corner: dark housing, bright lens, and (close up) the reflector bowl and the indicator
    const lh = o.lampW * 0.5, x0 = wF * 0.52;
    cornerPatch(g, s, 1, x0 - 0.02, o.lampY - lh - 0.014, o.lampY + lh + 0.016, 0.3, housing, 0.25, 0.004);
    cornerPatch(g, s, 1, x0, o.lampY - lh, o.lampY + lh, 0.27, lens, 0.3, 0.007);
    if (near) {
      const xe = sectionX(s, noseZ, o.lampY);
      g.disc((x0 + xe) / 2 - 0.01, o.lampY - 0.004, fz + 0.0085, lh * 0.66, 10, { c: 0xf4f4ee, r: 0.08, m: 0.2, e: 1 }, 0, 0, 1);
      cornerPatch(g, s, 1, -1, o.lampY - lh * 0.6, o.lampY + lh * 0.25, 0.2, M.amber, 0.3, 0.009);
      // side repeater on the wing
      const zr = s.axF - s.wheelR - 0.16;
      g.box(sectionX(s, zr, o.lampY + 0.06) + 0.004, o.lampY + 0.06, zr, 0.012, 0.022, 0.055, M.amber, '-x');
    }
    // fog lamps in the bumper ends
    const fx = wF * 0.86;
    if (near) g.disc(fx, by - 0.02, bf - bow(fx) + 0.001, 0.052, 8, housing, 0, 0, 1);
    g.disc(fx, by - 0.02, bf - bow(fx) + 0.002, 0.036, near ? 8 : 6, { c: 0xd8d8d0, r: 0.2, e: 1 }, 0, 0, 1);
    // tail lamps
    const t0 = wR * (o.hatch ? 0.7 : 0.45), th = o.hatch ? 0.13 : 0.075;
    cornerPatch(g, s, -1, t0, o.tailY - th, o.tailY + th, o.hatch ? 0.16 : 0.26, M.tail, o.hatch ? 0 : 0.3, 0.006);
    if (near) {
      // indicator and reversing segments, reflector in the bumper
      const te = sectionX(s, tailZ, o.tailY - th * 0.4);
      g.quad([t0 + 0.012, o.tailY - th * 0.8, rz - 0.004], [te - 0.012, o.tailY - th * 0.8, rz - 0.004], [te - 0.012, o.tailY - th * 0.42, rz - 0.004], [t0 + 0.012, o.tailY - th * 0.42, rz - 0.004], M.amber, 0, 0, -1);
      g.quad([t0 + 0.012, o.tailY - th * 0.34, rz - 0.004], [te - 0.012, o.tailY - th * 0.34, rz - 0.004], [te - 0.012, o.tailY - th * 0.02, rz - 0.004], [t0 + 0.012, o.tailY - th * 0.02, rz - 0.004], M.reverse, 0, 0, -1);
      onR(wR * 0.62, wR * 0.92, by + 0.035, by + 0.065, { c: 0x8c100c, r: 0.3 }, 0.001);
    }
    // door mirrors
    const mz = s.gh[0][0] - 0.12, my = s.gh[0][3] + 0.06, mx = s.gh[0][1] + 0.09;
    if (near) {
      g.at(mx, my, mz, () => g.ell(0, 0, 0, 0.078, 0.052, 0.042, 8, 5, s.bodyMat));
      g.quad([mx - 0.055, my - 0.034, mz - 0.043], [mx + 0.06, my - 0.034, mz - 0.043], [mx + 0.06, my + 0.034, mz - 0.043], [mx - 0.055, my + 0.034, mz - 0.043], { c: 0x6f7c86, r: 0.05, m: 0.9 }, 0, 0, -1);
      g.box(mx - 0.07, my - 0.04, mz, 0.07, 0.022, 0.04, M.trim, '+x-x');
    } else g.at(mx, my, mz, () => g.ell(0, 0, 0, 0.075, 0.05, 0.04, 6, 4, s.bodyMat));
    // handles
    for (const z of [s.gh[1][0] - 0.75, s.gh[1][0] - 1.55]) g.box(sectionX(s, z, s.gh[0][3] - 0.09) + 0.008, s.gh[0][3] - 0.09, z, 0.016, 0.022, 0.12, near ? M.chrome : s.bodyMat, near ? '-x' : '');
    // rubber seal along the bottom of the side glass
    if (near) g.quad([s.gh[1][1] + 0.004, s.gh[1][3] - 0.012, s.gh[1][0] + 0.3], [s.gh[5][1] + 0.004, s.gh[5][3] - 0.012, s.gh[5][0]], [s.gh[5][1] + 0.002, s.gh[5][3] + 0.016, s.gh[5][0]], [s.gh[1][1] + 0.002, s.gh[1][3] + 0.016, s.gh[1][0] + 0.3], M.trim, 1, 0, 0);
  });
  // plates: in the intake at the front, on the tailgate / boot lid at the back
  plate(g, 0, by - 0.01, bf + 0.006, 1, false, 0.46, 0.115, near);
  plate(g, 0, o.tailY - (o.hatch ? 0.22 : 0.06), tailZ - 0.008, -1, false, 0.46, 0.115, near);
  // shut lines
  const belt = s.gh[1][3] - 0.01;
  doorLine(g, s, s.gh[1][0] + 0.18, 0.36, belt, near ? 5 : 3);
  doorLine(g, s, s.gh[2][0] - 0.02, 0.32, belt, near ? 5 : 3);
  doorLine(g, s, s.gh[4][0] - 0.12, 0.36, belt, near ? 5 : 3);
  if (near) {
    // bonnet seams, wipers, aerial, exhaust, high stop lamp / rear wiper, number-plate garnish
    g.mirror(() => topStrip(g, s, wF * 0.9, s.gh[0][0] + 0.02, noseZ - 0.2, 0.009, M.dark, 5, 0.002));
    const wy = s.gh[0][3] + 0.03, wz = s.gh[0][0] - 0.03;
    for (const x of [-0.42, 0.1]) g.cyl(x, wy, wz, x + 0.34, wy + 0.02, wz - 0.01, 0.007, 0.005, 3, M.dark);
    const ry = s.gh[4][4], rzz = s.gh[4][0];
    g.cyl(0, ry + 0.01, rzz, 0, ry + 0.16, rzz - 0.12, 0.006, 0.003, 3, M.dark);
    g.box(0, ry + 0.02, rzz, 0.05, 0.02, 0.09, M.dark, '-y');
    g.cyl(wR * 0.55, 0.27, tailZ + 0.2, wR * 0.55, 0.27, tailZ - 0.02, 0.024, 0.026, 6, M.steel, false, true);
    const last = s.gh[s.gh.length - 1], prev = s.gh[s.gh.length - 2];
    g.box(0, o.tailY - (o.hatch ? 0.22 : 0.06) + 0.085, tailZ - 0.006, 0.5, 0.028, 0.014, o.hatch ? M.chrome : M.trim, '+z');
    if (o.hatch) {
      const zt = prev[0] - 0.035, yt = prev[4] - 0.03;
      g.quad([-0.16, yt - 0.014, zt - 0.02], [0.16, yt - 0.014, zt - 0.02], [0.16, yt + 0.012, zt - 0.012], [-0.16, yt + 0.012, zt - 0.012], M.tail, 0, 0.3, -1);
      g.cyl(0, last[4] + 0.03, last[0] - 0.012, 0.26, last[4] + 0.16, last[0] + 0.03, 0.007, 0.005, 3, M.dark);
    } else {
      g.box(0, last[4] + 0.03, last[0] + 0.03, 0.3, 0.02, 0.03, M.tail, '-y+z');
    }
  }
  if (o.cladding) {
    sideStrip(g, s, s.axR + s.wheelR + 0.12, s.axF - s.wheelR - 0.12, 0.38, 0.13, M.trim, near ? 5 : 3, 0.012);
  }
  if (o.rails) {
    const y = o.rails;
    g.mirror(() => {
      g.cyl(s.gh[2][2] * 0.9, y + 0.05, s.gh[1][0] - 0.25, s.gh[2][2] * 0.9, y + 0.05, s.gh[5][0] + 0.1, 0.018, 0.018, near ? 6 : 5, M.steel, true, true);
      if (near) for (const z of [s.gh[1][0] - 0.3, s.gh[5][0] + 0.15]) g.box(s.gh[2][2] * 0.9, y + 0.022, z, 0.03, 0.05, 0.07, M.trim, '-y+y');
    });
  }
}

export const HATCH: CarSpec = {
  body: [
    [-1.8, 0.675, 0.95, 0.66, 0.42],
    [-1.74, 0.725, 1.0, 0.64, 0.34],
    [-1.6, 0.74, 1.02, 0.62, 0.3],
    [-1.2, 0.76, 1.01, 0.6, 0.27],
    [-0.4, 0.765, 0.99, 0.6, 0.26],
    [0.5, 0.765, 0.98, 0.6, 0.26],
    [0.85, 0.76, 0.965, 0.6, 0.27],
    [1.25, 0.75, 0.9, 0.6, 0.28],
    [1.58, 0.73, 0.82, 0.58, 0.3],
    [1.74, 0.715, 0.76, 0.55, 0.32],
    [1.8, 0.66, 0.71, 0.53, 0.36],
  ],
  nTop: 3.6, nBot: 4.2, crown: 0.02,
  wheelR: 0.285, wheelW: 0.17, track: 0.62, axF: 1.18, axR: -1.2,
  gh: [
    [0.92, 0.73, 0.73, 0.955, 0.975, 0.92],
    [0.3, 0.735, 0.6, 0.975, 1.5, 0.82],
    [-0.12, 0.735, 0.605, 0.98, 1.515, 0.82],
    [-0.2, 0.735, 0.605, 0.98, 1.515, 0.82],
    [-0.9, 0.725, 0.6, 0.995, 1.5, 0.82],
    [-1.3, 0.715, 0.59, 1.005, 1.47, 0.82],
    [-1.66, 0.7, 0.7, 1.0, 1.03, 0.86],
  ],
  ghKinds: ['ws', 'win', 'pil', 'win', 'win', 'rw'],
  bodyMat: paint(0xffffff, 0.3, 0.2),
  roofMat: paint(0xffffff, 0.3, 0.2),
  pillarMat: M.trim,
  hub: 'alloy',
};

export const SEDAN: CarSpec = {
  body: [
    [-2.12, 0.705, 0.9, 0.64, 0.42],
    [-2.05, 0.765, 0.95, 0.62, 0.34],
    [-1.85, 0.79, 0.975, 0.6, 0.29],
    [-1.3, 0.815, 0.975, 0.6, 0.26],
    [-0.4, 0.82, 0.955, 0.6, 0.25],
    [0.6, 0.82, 0.95, 0.6, 0.25],
    [1.0, 0.815, 0.93, 0.6, 0.26],
    [1.5, 0.8, 0.86, 0.6, 0.28],
    [1.9, 0.77, 0.78, 0.57, 0.3],
    [2.06, 0.755, 0.73, 0.54, 0.32],
    [2.12, 0.695, 0.69, 0.52, 0.36],
  ],
  nTop: 3.6, nBot: 4.2, crown: 0.02,
  wheelR: 0.3, wheelW: 0.185, track: 0.67, axF: 1.32, axR: -1.28,
  gh: [
    [1.05, 0.78, 0.78, 0.925, 0.945, 0.92],
    [0.38, 0.785, 0.63, 0.945, 1.45, 0.82],
    [-0.08, 0.785, 0.64, 0.95, 1.475, 0.82],
    [-0.16, 0.785, 0.64, 0.95, 1.475, 0.82],
    [-0.78, 0.78, 0.635, 0.955, 1.455, 0.82],
    [-0.96, 0.775, 0.625, 0.96, 1.43, 0.82],
    [-1.56, 0.76, 0.76, 0.955, 0.975, 0.86],
  ],
  ghKinds: ['ws', 'win', 'pil', 'win', 'pil', 'rw'],
  bodyMat: paint(0xffffff, 0.28, 0.25),
  roofMat: paint(0xffffff, 0.28, 0.25),
  pillarMat: M.trim,
  hub: 'alloy',
};

export const SUV: CarSpec = {
  body: [
    [-2.15, 0.775, 1.08, 0.74, 0.5],
    [-2.09, 0.83, 1.13, 0.72, 0.42],
    [-1.9, 0.855, 1.15, 0.7, 0.36],
    [-1.3, 0.875, 1.14, 0.7, 0.33],
    [-0.4, 0.88, 1.11, 0.7, 0.32],
    [0.6, 0.88, 1.1, 0.7, 0.32],
    [1.0, 0.875, 1.09, 0.7, 0.33],
    [1.5, 0.865, 1.05, 0.7, 0.35],
    [1.9, 0.84, 0.99, 0.67, 0.38],
    [2.08, 0.82, 0.94, 0.64, 0.42],
    [2.15, 0.765, 0.89, 0.62, 0.48],
  ],
  nTop: 4.2, nBot: 4.6, crown: 0.02,
  wheelR: 0.35, wheelW: 0.22, track: 0.725, axF: 1.36, axR: -1.32,
  gh: [
    [1.02, 0.84, 0.84, 1.08, 1.1, 0.92],
    [0.42, 0.845, 0.7, 1.1, 1.66, 0.84],
    [-0.1, 0.845, 0.71, 1.11, 1.69, 0.84],
    [-0.18, 0.845, 0.71, 1.11, 1.69, 0.84],
    [-0.95, 0.84, 0.705, 1.125, 1.685, 0.84],
    [-1.62, 0.83, 0.7, 1.135, 1.665, 0.84],
    [-2.02, 0.81, 0.8, 1.13, 1.17, 0.88],
  ],
  ghKinds: ['ws', 'win', 'pil', 'win', 'win', 'rw'],
  bodyMat: paint(0xffffff, 0.3, 0.25),
  roofMat: paint(0xffffff, 0.3, 0.25),
  pillarMat: M.trim,
  hub: 'alloy',
};

const HATCH_O: ModernOpts = { lampY: 0.62, lampW: 0.14, tailY: 0.86, grilleY: 0.43, hatch: true };
const SEDAN_O: ModernOpts = { lampY: 0.61, lampW: 0.13, tailY: 0.82, grilleY: 0.43 };
const SUV_O: ModernOpts = { lampY: 0.79, lampW: 0.15, tailY: 0.98, grilleY: 0.6, cladding: true, rails: 1.69, hatch: true };

function buildModern(s: CarSpec, o: ModernOpts, d: number): Geo {
  if (d === 0) return buildCarFar(s, o);
  const g = new Geo();
  const p: CarParts = { paint: g, rest: g, glass: g };
  lowerBody(p, s, d);
  greenhouse(p, s, d);
  addWheels(g, s, d);
  modernDetails(p, s, o, d);
  return g;
}

export const buildHatch = (d: number) => buildModern(HATCH, HATCH_O, d);
export const buildSedan = (d: number) => buildModern(SEDAN, SEDAN_O, d);
export const buildSuv = (d: number) => buildModern(SUV, SUV_O, d);

/** Distant stand-in for a car: same silhouette and the same colour in every zone, a fraction of the triangles. */
export function buildCarFar(s: CarSpec, o: { lampY: number; tailY: number; round?: boolean; grilleY?: number; hatch?: boolean; cladding?: boolean }): Geo {
  const g = new Geo();
  const p: CarParts = { paint: g, rest: g, glass: g };
  lowerBody(p, s, 0);
  greenhouse(p, s, 0);
  addWheels(g, s, 0);
  const zf = s.body[s.body.length - 1][0] + 0.006, zr = s.body[0][0] - 0.006;
  const wF = s.body[s.body.length - 1][1], wR = s.body[0][1];
  if (o.round) {
    g.mirror(() => {
      g.disc(0.55, 0.7, zf + 0.012, 0.1, 6, M.head, 0, 0, 1);
      g.quad([0.555, 0.62, zr], [0.645, 0.62, zr], [0.645, 0.82, zr], [0.555, 0.82, zr], M.tail, 0, 0, -1);
      // chrome rubbing strip and belt line read as one bright line along the flank
      g.quad([sectionX(s, -1.7, 0.7) + 0.006, 0.688, -1.7], [sectionX(s, 1.7, 0.7) + 0.006, 0.688, 1.7], [sectionX(s, 1.7, 0.7) + 0.006, 0.712, 1.7], [sectionX(s, -1.7, 0.7) + 0.006, 0.712, -1.7], M.chrome, 1, 0, 0);
    });
    g.box(0, 0.43, zf + 0.04, 1.56, 0.08, 0.05, M.chrome, '-z-y');
    g.box(0, 0.44, zr - 0.04, 1.54, 0.08, 0.05, M.chrome, '+z-y');
    g.quad([-0.36, 0.57, zf], [0.36, 0.57, zf], [0.36, 0.74, zf], [-0.36, 0.74, zf], { c: 0x4b4d50, r: 0.4, m: 0.5 }, 0, 0, 1);
    g.box(0, 1.5, 0.33, 0.34, 0.1, 0.09, { c: 0xe8b60c, r: 0.45, e: 3 }, '-y');
    g.box(0, 1.5, -0.22, 1.0, 0.03, 0.8, M.steel, '-y');
    g.quad([-0.2, 0.55, -1.998], [0.2, 0.55, -1.998], [0.2, 0.65, -1.998], [-0.2, 0.65, -1.998], M.plateY, 0, 0, -1);
  } else {
    const gy = o.grilleY ?? 0.42, th = o.hatch ? 0.13 : 0.075;
    g.mirror(() => {
      g.quad([wF * 0.5, o.lampY - 0.06, zf], [wF * 0.97, o.lampY - 0.05, zf - 0.06], [wF * 0.97, o.lampY + 0.08, zf - 0.06], [wF * 0.5, o.lampY + 0.07, zf], { c: 0xb4bac0, r: 0.08, m: 0.8, e: 1 }, 0.3, 0, 1);
      g.quad([wR * (o.hatch ? 0.66 : 0.42), o.tailY - th, zr], [wR * 0.98, o.tailY - th, zr + 0.04], [wR * 0.98, o.tailY + th, zr + 0.04], [wR * (o.hatch ? 0.66 : 0.42), o.tailY + th * 0.8, zr], M.tail, 0.2, 0, -1);
    });
    g.quad([-wF * 0.62, gy - 0.09, zf], [wF * 0.62, gy - 0.09, zf], [wF * 0.56, gy + 0.05, zf], [-wF * 0.56, gy + 0.05, zf], M.dark, 0, 0, 1);
    g.quad([-wF * 0.4, o.lampY - 0.04, zf], [wF * 0.4, o.lampY - 0.04, zf], [wF * 0.4, o.lampY + 0.035, zf], [-wF * 0.4, o.lampY + 0.035, zf], M.trim, 0, 0, 1);
    g.quad([-0.23, gy - 0.065, zf + 0.004], [0.23, gy - 0.065, zf + 0.004], [0.23, gy + 0.045, zf + 0.004], [-0.23, gy + 0.045, zf + 0.004], M.plateW, 0, 0, 1);
    const py = o.tailY - (o.hatch ? 0.22 : 0.06);
    g.quad([-0.23, py - 0.055, zr - 0.004], [0.23, py - 0.055, zr - 0.004], [0.23, py + 0.055, zr - 0.004], [-0.23, py + 0.055, zr - 0.004], M.plateW, 0, 0, -1);
    g.quad([-wR * 0.7, 0.3, zr], [wR * 0.7, 0.3, zr], [wR * 0.7, 0.4, zr], [-wR * 0.7, 0.4, zr], M.trim, 0, 0, -1);
    if (o.cladding) sideStrip(g, s, s.axR + s.wheelR + 0.12, s.axF - s.wheelR - 0.12, 0.38, 0.13, M.trim, 1, 0.012);
  }
  return g;
}
