// Real geometry on top of the textured walls: balconies, ledges, cornices, fins, awnings, rooftop clutter, signs.
import type { City } from '../../core/city';
import { pointInPoly } from '../../core/geom';
import { hash01 } from '../../core/rng';
import { MAT, type TrimBuf } from './buffers';
import { T, TG, DECO } from './tiles';
import { scale } from './styles';
import type { SignAtlas } from './signs';
import { CLS, K, type BInfo, type Bufs, type Wall } from './builder';

const uvTmp = [0, 0, 0, 0];
const CLOTH = [0xc9c4b6, 0x9d3f35, 0x3f6c9a, 0xd6b13c, 0x5f8f5a, 0xd98aa0, 0xe8e4da, 0x6a4f8a, 0xd9772f, 0x2f8a8a];
const AWNING = [0x2f66b8, 0x9a3a30, 0x3f7a55, 0xb9b3a4, 0x8a6a52, 0x3a62a0, 0xc9a23a, 0x77797a, 0xb5622e, 0x6d8a9a, 0xa8a08a, 0x7a3f52];
const GOODS = [0xd9862b, 0xc23b2a, 0x7fa83a, 0xe0c23a, 0xb9a984, 0x8a5a3a, 0xd8d2c0, 0x6a8f3f, 0xc9566a, 0x4f7f9a, 0xb06a8a, 0xe2a13a];

/** box stuck on a wall: from t0 to t1 along it, y0..y1, sticking out `depth` (no back face) */
function onWall(D: TrimBuf, w: Wall, t0: number, t1: number, y0: number, y1: number, depth: number, inset = 0, faces = 59) {
  D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, t0, t1, inset, inset + depth, y0, y1, faces);
}

/** horizontal band along a whole wall, wrapped a little round convex corners so neighbouring bands meet */
function band(D: TrimBuf, w: Wall, y: number, th: number, depth: number, t0 = 0, t1 = w.len) {
  const wrapA = t0 <= 0 && w.cvxA, wrapB = t1 >= w.len && w.cvxB;
  onWall(D, w, t0 - (wrapA ? depth : 0), t1 + (wrapB ? depth : 0), y, y + th, depth, 0, 56 | (wrapA ? 0 : 1) | (wrapB ? 0 : 2));
}

/** sloped sheet (awning, tin chhajja) */
function slope(D: TrimBuf, w: Wall, t0: number, t1: number, yWall: number, yOut: number, depth: number) {
  const ax = w.ax + w.dx * t0, az = w.az + w.dz * t0, bx = w.ax + w.dx * t1, bz = w.az + w.dz * t1;
  D.sheet(ax, yWall, az, bx, yWall, bz, bx + w.nx * depth, yOut, bz + w.nz * depth, ax + w.nx * depth, yOut, az + w.nz * depth);
}

/** plan outline of a balcony with rounded outer corners, in world xz; `inner` gets the matching points on the wall line */
function balconyPath(w: Wall, a0: number, a1: number, depth: number, rad: number, out: number[], inner: number[] | null) {
  out.length = 0; if (inner) inner.length = 0;
  const push = (a: number, o: number) => {
    out.push(w.ax + w.dx * a + w.nx * o, w.az + w.dz * a + w.nz * o);
    if (inner) inner.push(w.ax + w.dx * a, w.az + w.dz * a);
  };
  const r = Math.min(rad, depth - 0.02, (a1 - a0) / 2 - 0.02);
  push(a0, 0); push(a0, depth - r);
  if (FINE) push(a0 + r * 0.29, depth - r * 0.29);
  push(a0 + r, depth);
  push(a1 - r, depth);
  if (FINE) push(a1 - r * 0.29, depth - r * 0.29);
  push(a1, depth - r); push(a1, 0);
}

/** true while building the hero (seafront) zone: rounder balconies, upstand tops */
let FINE = true;
/** 0 = street fronts only and no rooftop clutter (low quality), 1 = everything */
let LEVEL = 1;
export function setDetailLevel(l: number) { LEVEL = l; }

const pA: number[] = [], pB: number[] = [], pC: number[] = [];

/**
 * Balcony "tray" swept along a path: wall = points on the wall line, out = outer outline, inn = outline inset by the
 * upstand thickness. Slab underside, floor, and an upstand with outer face, inner face and top.
 */
function tray(D: TrimBuf, wall: number[], out: number[], inn: number[], y: number, upH: number, slabCol: number, upCol: number) {
  const n = out.length / 2, yb = y - 0.14, yt = y + upH;
  for (let i = 0; i < n - 1; i++) {
    const j = i * 2;
    const wx0 = wall[j], wz0 = wall[j + 1], wx1 = wall[j + 2], wz1 = wall[j + 3];
    const ox0 = out[j], oz0 = out[j + 1], ox1 = out[j + 2], oz1 = out[j + 3];
    const ix0 = inn[j], iz0 = inn[j + 1], ix1 = inn[j + 2], iz1 = inn[j + 3];
    const hx = ox0 + ox1 - ix0 - ix1, hz = oz0 + oz1 - iz0 - iz1;
    D.col(slabCol, MAT.plaster);
    D.quad(wx0, yb, wz0, wx1, yb, wz1, ox1, yb, oz1, ox0, yb, oz0, 0, -1, 0);
    D.quad(wx0, y, wz0, wx1, y, wz1, ix1, y, iz1, ix0, y, iz0, 0, 1, 0);
    D.col(upCol, MAT.plaster);
    D.quad(ox0, yb, oz0, ox1, yb, oz1, ox1, yt, oz1, ox0, yt, oz0, hx, 0, hz);
    D.quad(ix0, y, iz0, ix1, y, iz1, ix1, yt, iz1, ix0, yt, iz0, -hx, 0, -hz);
    if (FINE) D.quad(ix0, yt, iz0, ix1, yt, iz1, ox1, yt, oz1, ox0, yt, oz0, 0, 1, 0);
  }
}

/** solid balcony with rounded corners: slab and a rendered upstand */
function solidBalcony(D: TrimBuf, w: Wall, a0: number, a1: number, y: number, depth: number, rad: number, slabCol: number, upCol: number, upH = 0.95) {
  balconyPath(w, a0, a1, depth, rad, pA, pC);
  balconyPath(w, a0 + 0.1, a1 - 0.1, depth - 0.1, Math.max(0.05, rad - 0.1), pB, null);
  tray(D, pC, pA, pB, y, upH, slabCol, upCol);
}

/** cheap square balcony for tall towers (16 triangles) */
function boxBalcony(D: TrimBuf, w: Wall, a0: number, a1: number, y: number, depth: number, slabCol: number, upCol: number, upH = 1.0) {
  const X = (a: number, o: number) => w.ax + w.dx * a + w.nx * o, Z = (a: number, o: number) => w.az + w.dz * a + w.nz * o;
  const yb = y - 0.14, yt = y + upH, t = 0.1;
  D.col(slabCol, MAT.plaster);
  D.quad(X(a0, 0), yb, Z(a0, 0), X(a1, 0), yb, Z(a1, 0), X(a1, depth), yb, Z(a1, depth), X(a0, depth), yb, Z(a0, depth), 0, -1, 0);
  D.quad(X(a0, 0), y, Z(a0, 0), X(a1, 0), y, Z(a1, 0), X(a1, depth), y, Z(a1, depth), X(a0, depth), y, Z(a0, depth), 0, 1, 0);
  D.col(upCol, MAT.plaster);
  D.quad(X(a0, depth), yb, Z(a0, depth), X(a1, depth), yb, Z(a1, depth), X(a1, depth), yt, Z(a1, depth), X(a0, depth), yt, Z(a0, depth), w.nx, 0, w.nz);
  D.quad(X(a0, 0), yb, Z(a0, 0), X(a0, depth), yb, Z(a0, depth), X(a0, depth), yt, Z(a0, depth), X(a0, 0), yt, Z(a0, 0), -w.dx, 0, -w.dz);
  D.quad(X(a1, 0), yb, Z(a1, 0), X(a1, depth), yb, Z(a1, depth), X(a1, depth), yt, Z(a1, depth), X(a1, 0), yt, Z(a1, 0), w.dx, 0, w.dz);
  D.quad(X(a0 + t, depth - t), y, Z(a0 + t, depth - t), X(a1 - t, depth - t), y, Z(a1 - t, depth - t), X(a1 - t, depth - t), yt, Z(a1 - t, depth - t), X(a0 + t, depth - t), yt, Z(a0 + t, depth - t), -w.nx, 0, -w.nz);
  D.quad(X(a0 + t, 0), y, Z(a0 + t, 0), X(a0 + t, depth), y, Z(a0 + t, depth), X(a0 + t, depth), yt, Z(a0 + t, depth), X(a0 + t, 0), yt, Z(a0 + t, 0), w.dx, 0, w.dz);
  D.quad(X(a1 - t, 0), y, Z(a1 - t, 0), X(a1 - t, depth), y, Z(a1 - t, depth), X(a1 - t, depth), yt, Z(a1 - t, depth), X(a1 - t, 0), yt, Z(a1 - t, 0), -w.dx, 0, -w.dz);
}

/** quarter-round balcony wrapping a convex corner between wall A (ending there) and wall B (starting there) */
function cornerPath(A: Wall, B: Wall, la: number, lb: number, depth: number, end: number, out: number[], inner: number[] | null) {
  out.length = 0; if (inner) inner.length = 0;
  const cx = A.bx, cz = A.bz;
  const push = (x: number, z: number, ix: number, iz: number) => { out.push(x, z); if (inner) inner.push(ix, iz); };
  const sx = cx - A.dx * (la - end), sz = cz - A.dz * (la - end);
  push(sx, sz, sx, sz);
  push(sx + A.nx * depth, sz + A.nz * depth, sx, sz);
  const a0 = Math.atan2(A.nz, A.nx);
  let da = Math.atan2(B.nz, B.nx) - a0;
  while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
  const seg = FINE ? 5 : 3;
  for (let k = 0; k <= seg; k++) { const an = a0 + (da * k) / seg; push(cx + Math.cos(an) * depth, cz + Math.sin(an) * depth, cx, cz); }
  const ex = cx + B.dx * (lb - end), ez = cz + B.dz * (lb - end);
  push(ex + B.nx * depth, ez + B.nz * depth, ex, ez);
  push(ex, ez, ex, ez);
}

function cornerBalcony(D: TrimBuf, A: Wall, B: Wall, la: number, lb: number, y: number, depth: number, slabCol: number, upCol: number) {
  cornerPath(A, B, la, lb, depth, 0, pA, pC);
  cornerPath(A, B, la, lb, depth - 0.1, 0.1, pB, null);
  tray(D, pC, pA, pB, y, 0.95, slabCol, upCol);
}

/** light iron balcony: slab on brackets, a rail and flat balusters */
function ironBalcony(D: TrimBuf, w: Wall, a0: number, a1: number, y: number, depth: number, slabCol: number, railCol: number) {
  const X = (a: number, o: number) => w.ax + w.dx * a + w.nx * o, Z = (a: number, o: number) => w.az + w.dz * a + w.nz * o;
  D.col(slabCol, MAT.plaster);
  onWall(D, w, a0, a1, y - 0.1, y, depth);
  for (const a of [a0 + 0.2, a1 - 0.2]) D.sheet(X(a, 0), y - 0.5, Z(a, 0), X(a, 0), y - 0.1, Z(a, 0), X(a, depth * 0.8), y - 0.1, Z(a, depth * 0.8), X(a, depth * 0.3), y - 0.22, Z(a, depth * 0.3));
  D.col(railCol, MAT.paint);
  const d = depth - 0.04;
  onWall(D, w, a0, a1, y + 0.92, y + 0.98, 0.05, d - 0.03, 56);
  D.quad(X(a0, d), y + 0.08, Z(a0, d), X(a1, d), y + 0.08, Z(a1, d), X(a1, d), y + 0.13, Z(a1, d), X(a0, d), y + 0.13, Z(a0, d), w.nx, 0, w.nz);
  for (const a of [a0 + 0.02, a1 - 0.02]) {
    D.sheet(X(a, 0), y + 0.92, Z(a, 0), X(a, d), y + 0.92, Z(a, d), X(a, d), y + 0.98, Z(a, d), X(a, 0), y + 0.98, Z(a, 0));
    D.quad(X(a, d * 0.5 - 0.02), y, Z(a, d * 0.5 - 0.02), X(a, d * 0.5 + 0.02), y, Z(a, d * 0.5 + 0.02), X(a, d * 0.5 + 0.02), y + 0.93, Z(a, d * 0.5 + 0.02), X(a, d * 0.5 - 0.02), y + 0.93, Z(a, d * 0.5 - 0.02), a < (a0 + a1) / 2 ? -w.dx : w.dx, 0, a < (a0 + a1) / 2 ? -w.dz : w.dz);
  }
  const n = Math.max(2, Math.round((a1 - a0) / 0.3));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0 - 0.035) * i) / n;
    D.quad(X(a, d), y + 0.1, Z(a, d), X(a + 0.035, d), y + 0.1, Z(a + 0.035, d), X(a + 0.035, d), y + 0.93, Z(a + 0.035, d), X(a, d), y + 0.93, Z(a, d), w.nx, 0, w.nz);
  }
}

// ------------------------------------------------------------------------------------------------ families

function deco(info: BInfo, D: TrimBuf) {
  const { st, walls } = info;
  FINE = info.b.zone === 'seafront';
  const trim = st.trim, slabC = scale(st.tint, 0.92);
  const depth = 1.15;
  const N = walls.length;
  const k = st.fH / 3.2;
  const upC = st.variant % 3 === 0 ? trim : scale(st.tint, st.variant % 3 === 1 ? 1.06 : 0.94);
  // runs of neighbouring balcony bays become one long balcony; two runs meeting at a convex corner wrap round it
  const runs: [number, number][][] = walls.map((w) => {
    const out: [number, number][] = [];
    let s = -1;
    for (let i = 0; i <= w.cols.length; i++) {
      const bal = i < w.cols.length && w.cols[i].k === K.balc && w.cls !== CLS.party;
      if (bal && s < 0) s = i;
      if (!bal && s >= 0) { out.push([s, i]); s = -1; }
    }
    return out;
  });
  const used = new Set<string>();
  for (let i = 0; i < N; i++) {
    const A = walls[i], B = walls[(i + 1) % N];
    const ra = runs[i], rb = runs[(i + 1) % N];
    if (!A.cvxB || !ra.length || !rb.length || A === B) continue;
    const la = ra[ra.length - 1], lb = rb[0];
    if (la[1] !== A.cols.length || lb[0] !== 0) continue;
    if (used.has(A.i + ':' + (ra.length - 1)) || used.has(B.i + ':0')) continue;
    used.add(A.i + ':' + (ra.length - 1)); used.add(B.i + ':0');
    for (let f = 0; f < st.floors; f++) cornerBalcony(D, A, B, (la[1] - la[0]) * A.bw - 0.15, (lb[1] - lb[0]) * B.bw - 0.15, st.gH + f * st.fH + 0.02, depth, slabC, upC);
  }
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    const n = w.cols.length;
    if (!n) { D.col(trim, MAT.plaster); band(D, w, st.H - 0.16, 0.16, 0.07); continue; }
    if (LEVEL === 0 && w.cls !== CLS.street) continue;
    // eyebrows, broken by the stair tower
    D.col(trim, MAT.plaster);
    let run = -1;
    for (let i = 0; i <= n; i++) {
      const solid = i < n && w.cols[i].k !== K.stair;
      if (solid && run < 0) run = i;
      if (!solid && run >= 0) {
        for (let f = 0; f < st.floors; f++) band(D, w, st.gH + f * st.fH + DECO.head * k, 0.1, 0.42, run * w.bw, i * w.bw);
        run = -1;
      }
    }
    band(D, w, st.H - 0.16, 0.16, 0.07);
    band(D, w, st.gH - 0.12, 0.12, 0.2);
    runs[w.i].forEach((rn, ri) => {
      if (used.has(w.i + ':' + ri)) return;
      for (let f = 0; f < st.floors; f++) solidBalcony(D, w, rn[0] * w.bw + 0.15, rn[1] * w.bw - 0.15, st.gH + f * st.fH + 0.02, depth, 0.55, slabC, upC);
    });
    for (let i = 0; i < n; i++) {
      const c = w.cols[i], t0 = i * w.bw, t1 = t0 + w.bw;
      if (c.k === K.stair) {
        // the stair tower climbs past the parapet and carries vertical fins
        const top = st.H + 2.3;
        D.col(st.tint, MAT.plaster);
        D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, t0 + 0.05, t1 - 0.05, -3.4, 0.16, st.topY, top, 47);
        D.col(trim, MAT.plaster);
        D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, t0 - 0.1, t1 + 0.1, -3.55, 0.4, top, top + 0.16);
        for (const a of [t0 + w.bw * 0.16, t0 + w.bw * 0.79]) onWall(D, w, a, a + w.bw * 0.05, st.gH, top + 0.55, 0.32);
        onWall(D, w, t0 + w.bw * 0.47, t0 + w.bw * 0.53, st.topY - 0.3, top + 1.1, 0.36);
        // entrance canopy
        D.col(trim, MAT.plaster);
        solidBalcony(D, w, t0 - 0.3, t1 + 0.3, st.gH * 0.9, Math.min(1.5, Math.max(0.5, w.road)), 0.45, trim, trim, 0.12);
        D.col(0x8a8a86, MAT.metal);
        D.box(w.ax + w.dx * (t0 + w.bw / 2) - w.nx * 0.5, w.az + w.dz * (t0 + w.bw / 2) - w.nz * 0.5, 0.06, 0.06, top, top + 4.2, 0, 15);
      }
    }
  }
}

function vic(info: BInfo, D: TrimBuf) {
  const { st, walls } = info;
  const trim = st.trim;
  const hip = st.roof === 'hip';
  // Indo-Saracenic corner turret on some of the grander blocks
  if (!hip && st.variant % 6 === 2 && st.H > 15 && info.b.area > 350 && LEVEL > 0) {
    for (const w of walls) {
      const nx = walls[(w.i + 1) % walls.length];
      if (!w.cvxB || w.cls !== CLS.street || nx.cls === CLS.party || w.len < 8 || nx.len < 8) continue;
      const cx = w.bx - (w.nx + nx.nx) * 0.9, cz = w.bz - (w.nz + nx.nz) * 0.9;
      D.col(st.tint, MAT.plaster); D.cyl(cx, cz, 2.0, 2.0, st.topY - 0.4, st.H + 2.2, 10, 0);
      D.col(trim, MAT.plaster); D.cyl(cx, cz, 2.3, 2.3, st.H + 2.2, st.H + 2.5, 10, 1);
      D.col(0x6f6a5c, MAT.plaster); D.cyl(cx, cz, 2.0, 1.45, st.H + 2.5, st.H + 3.5, 10, 0); D.cyl(cx, cz, 1.45, 0.5, st.H + 3.5, st.H + 4.5, 10, 0); D.cyl(cx, cz, 0.5, 0.05, st.H + 4.5, st.H + 5.6, 6, 0);
      break;
    }
  }
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    if (LEVEL === 0 && w.cls !== CLS.street) continue;
    D.col(trim, MAT.plaster);
    // cornice
    const cy = hip ? st.topY - 0.25 : st.topY - 0.05;
    band(D, w, cy, 0.28, 0.5); band(D, w, cy - 0.24, 0.24, 0.26);
    if (!hip) band(D, w, st.H - 0.18, 0.18, 0.1);
    if (!w.cols.length) continue;
    band(D, w, st.gH - 0.26, 0.26, 0.3);
    for (let f = 1; f < st.floors; f++) band(D, w, st.gH + f * st.fH - 0.02, 0.22, 0.14);
    const railC = hash01(info.b.id, 5) < 0.5 ? 0x2c3a30 : 0x2a2a2c;
    for (let i = 0; i < w.cols.length; i++) {
      const c = w.cols[i];
      if (c.k !== K.balc) continue;
      const t0 = i * w.bw;
      const all = st.variant % 6 === 0;
      for (let f = 0; f < st.floors; f++) if (all || f === 0) ironBalcony(D, w, t0 + w.bw * 0.12, t0 + w.bw * 0.88, st.gH + f * st.fH + 0.24, 0.75, trim, railC);
    }
  }
}

function baz(info: BInfo, D: TrimBuf) {
  const { st, walls, b } = info;
  const type = st.variant % 5;
  const wood = st.accent, tin = 0x77726a;
  for (const w of walls) {
    if (w.cls === CLS.party || !w.cols.length) continue;
    if (LEVEL === 0 && w.cls !== CLS.street) continue;
    const n = w.cols.length;
    const r = (k: number) => hash01(b.id * 53 + w.i * 11 + 7, k);
    if (type <= 1 && w.len > 4.5) {
      // timber galleries on every upper floor
      const depth = 1.05;
      const X = (a: number, o: number) => w.ax + w.dx * a + w.nx * o, Z = (a: number, o: number) => w.az + w.dz * a + w.nz * o;
      for (let f = 0; f < st.floors; f++) {
        const y = st.gH + f * st.fH + 0.03;
        D.col(scale(wood, 0.8), MAT.paint);
        onWall(D, w, 0, w.len, y - 0.12, y, depth, 0, 59);
        const top = f === st.floors - 1 ? y + st.fH - 0.5 : y + st.fH - 0.12;
        for (let i = 0; i <= n; i++) { const a = Math.min(w.len - 0.1, i * w.bw); D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, a, a + 0.1, depth - 0.1, depth, y, top, 11); }
        D.col(wood, MAT.paint);
        onWall(D, w, 0, w.len, y + 0.9, y + 0.97, 0.07, depth - 0.085, 40);
        const d = depth - 0.05;
        for (let i = 0; i < n; i++) {
          const a0 = i * w.bw + 0.1, a1 = (i + 1) * w.bw;
          const q = r(f * 40 + i);
          if (q < 0.55) { D.col(scale(wood, 0.9 + q * 0.3), MAT.paint); D.quad(X(a0, d), y + 0.06, Z(a0, d), X(a1, d), y + 0.06, Z(a1, d), X(a1, d), y + 0.9, Z(a1, d), X(a0, d), y + 0.9, Z(a0, d), w.nx, 0, w.nz); } // boarded panel
          else { D.col(wood, MAT.paint); for (const yy of [0.12, 0.5]) D.quad(X(a0, d), y + yy, Z(a0, d), X(a1, d), y + yy, Z(a1, d), X(a1, d), y + yy + 0.05, Z(a1, d), X(a0, d), y + yy + 0.05, Z(a0, d), w.nx, 0, w.nz); }
          if (q > 0.35 && q < 0.75) { // washing over the rail
            const cw = 0.5 + r(f * 40 + i + 500) * 0.9, ca = a0 + r(f * 40 + i + 900) * Math.max(0, w.bw - cw - 0.15), cy = y + 0.3 + r(i + f) * 0.3;
            D.col(CLOTH[Math.floor(r(f * 40 + i + 300) * CLOTH.length)], MAT.cloth);
            D.quad(X(ca, depth + 0.01), cy, Z(ca, depth + 0.01), X(ca + cw, depth + 0.01), cy, Z(ca + cw, depth + 0.01), X(ca + cw, depth + 0.01), y + 0.99, Z(ca + cw, depth + 0.01), X(ca, depth + 0.01), y + 0.99, Z(ca, depth + 0.01), w.nx, 0, w.nz);
          }
        }
      }
      // tin roof over the top gallery
      D.col(tin, MAT.metal);
      slope(D, w, -0.1, w.len + 0.1, st.topY - 0.05, st.topY - 0.55, depth + 0.3);
    } else if (type === 2 && w.cls === CLS.street) {
      D.col(tin, MAT.metal);
      for (let f = 0; f < st.floors; f++) slope(D, w, 0, w.len, st.gH + (f + 0.93) * st.fH, st.gH + (f + 0.86) * st.fH, 0.6);
      D.col(scale(wood, 0.8), MAT.paint);
      for (let f = 0; f < st.floors; f++) band(D, w, st.gH + f * st.fH, 0.14, 0.18);
    } else {
      D.col(tin, MAT.metal);
      for (let f = 0; f < st.floors; f++)
        for (let i = 0; i < n; i++) if (w.cols[i].m === T.bazShutter) slope(D, w, (i + 0.2) * w.bw, (i + 0.8) * w.bw, st.gH + (f + 0.88) * st.fH, st.gH + (f + 0.815) * st.fH, 0.5);
    }
    D.col(scale(st.tint, 0.8), MAT.plaster);
    band(D, w, st.H - 0.14, 0.14, 0.08);
  }
}

function res(info: BInfo, D: TrimBuf) {
  const { st, walls, b } = info;
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    if (LEVEL === 0 && w.cls !== CLS.street) continue;
    D.col(st.trim, MAT.plaster);
    band(D, w, st.H - 0.14, 0.14, 0.08);
    const n = w.cols.length;
    for (let f = 0; f < st.floors; f++) {
      const y = st.gH + f * st.fH;
      for (let i = 0; i < n; i++) {
        const c = w.cols[i];
        if (c.k === K.win) { D.col(st.trim, MAT.plaster); onWall(D, w, (i + 0.15) * w.bw, (i + 0.85) * w.bw, y + 0.775 * st.fH, y + 0.81 * st.fH, 0.45, 0, 56); }
        else if (c.k === K.balc) { D.col(st.trim, MAT.plaster); onWall(D, w, (i + 0.06) * w.bw, (i + 0.94) * w.bw, y + 0.82 * st.fH, y + 0.85 * st.fH, 0.35, 0, 56); onWall(D, w, (i + 0.06) * w.bw, (i + 0.94) * w.bw, y - 0.02, y + 0.06, 0.25, 0, 56); }
        if (c.k === K.win && hash01(b.id * 19 + w.i, f * 64 + i) < 0.22) acBox(D, w, (i + 0.55) * w.bw, y + 0.13 * st.fH);
      }
    }
  }
}

function acBox(D: TrimBuf, w: Wall, a: number, y: number) {
  D.col(0xcfccc2, MAT.paint);
  onWall(D, w, a, a + 0.78, y, y + 0.5, 0.42);
}

function office(info: BInfo, D: TrimBuf) {
  const { st, walls } = info;
  const type = st.variant % 3;
  const c1 = st.trim, c2 = scale(st.tint, 0.88);
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    D.col(c1, MAT.plaster);
    band(D, w, st.H - 0.2, 0.2, 0.12);
    const n = w.cols.length;
    if (!n) continue;
    if (type === 0) {
      for (let f = 0; f < st.floors; f++) band(D, w, st.gH + (f + 0.776) * st.fH, 0.12, 0.55);
    } else if (type === 1) {
      for (let f = 0; f <= st.floors; f++) band(D, w, st.gH + f * st.fH - 0.02, 0.36, 0.4);
      D.col(c2, MAT.plaster);
      for (let i = 0; i <= n; i++) { const a = Math.max(0, Math.min(w.len - 0.28, i * w.bw - 0.14)); onWall(D, w, a, a + 0.28, st.gH, st.topY, 0.38); }
    } else {
      D.col(c2, MAT.plaster);
      // shallow fins: deep ones hide every window when the wall is seen along the street
      for (let i = 0; i <= n * 2; i++) { const a = Math.max(0, Math.min(w.len - 0.16, (i * w.bw) / 2 - 0.08)); onWall(D, w, a, a + 0.16, st.gH, st.topY + 0.4, i % 2 ? 0.16 : 0.24); }
      D.col(c1, MAT.plaster);
      band(D, w, st.gH - 0.3, 0.3, 0.6);
    }
    // canopy over lobby bays
    D.col(c1, MAT.plaster);
    let run = -1;
    for (let i = 0; i <= n; i++) {
      const lob = i < n && w.cols[i].g === TG.gndLobby && w.cls === CLS.street;
      if (lob && run < 0) run = i;
      if (!lob && run >= 0) { onWall(D, w, run * w.bw, i * w.bw, st.gH * 0.815, st.gH * 0.88, Math.min(2.2, Math.max(0.6, w.road - 0.5))); run = -1; }
    }
  }
}

function glass(info: BInfo, D: TrimBuf) {
  const { st, walls } = info;
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    D.col(0x5a5f64, MAT.metal);
    band(D, w, st.H - 0.25, 0.25, 0.1);
    band(D, w, st.gH - 0.2, 0.3, 0.25);
    const n = w.cols.length;
    for (let i = 0; i <= n; i++) { const a = Math.max(0, Math.min(w.len - 0.1, i * w.bw - 0.05)); onWall(D, w, a, a + 0.1, st.gH, st.topY + 0.8, 0.16); }
  }
}

function tower(info: BInfo, D: TrimBuf) {
  const { st, walls, b } = info;
  const railed = st.variant % 3 === 0 && st.floors < 12;
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    if (LEVEL === 0 && w.cls !== CLS.street) continue;
    D.col(st.trim, MAT.plaster);
    band(D, w, st.H - 0.2, 0.2, 0.1);
    band(D, w, st.gH - 0.3, 0.3, 0.35);
    const n = w.cols.length;
    for (let i = 0; i < n; i++) {
      const c = w.cols[i], t0 = i * w.bw, t1 = t0 + w.bw;
      if (c.k === K.balc) {
        for (let f = 0; f < st.floors; f++) {
          const y = st.gH + f * st.fH + 0.03;
          if (railed) ironBalcony(D, w, t0 + 0.12, t1 - 0.12, y, 1.25, scale(st.tint, 0.9), 0x3a3d40);
          else boxBalcony(D, w, t0 + 0.12, t1 - 0.12, y, 1.25, scale(st.tint, 0.85), st.trim, 1.0);
        }
      } else if (c.k === K.win) {
        for (let f = 0; f < st.floors; f++) if (hash01(b.id * 23 + w.i, f * 64 + i) < 0.2) acBox(D, w, t0 + 0.62 * w.bw, st.gH + (f + 0.13) * st.fH);
      } else if (c.k === K.core) {
        D.col(scale(st.tint, 0.93), MAT.plaster);
        onWall(D, w, t0 + 0.1, t1 - 0.1, 0, st.H + 1.5, 0.5);
      }
    }
  }
}

function shed(info: BInfo, D: TrimBuf) {
  const { st, walls } = info;
  D.col(0x6a6a66, MAT.metal);
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    for (let i = 0; i < w.cols.length; i++) if (w.cols[i].gk === K.door) onWall(D, w, i * w.bw + w.bw * 0.03, (i + 1) * w.bw - w.bw * 0.03, st.gH * 0.84, st.gH * 0.88, 0.5);
  }
}

function hut(info: BInfo, D: TrimBuf) {
  const { st, walls, b } = info;
  D.col(st.roofTint, st.roofTint === 0x3d639a ? MAT.cloth : MAT.metal, 0.85);
  for (const w of walls) {
    if (w.cls === CLS.party) continue;
    slope(D, w, -0.2, w.len + 0.2, st.H + 0.01, st.H - 0.1, 0.4);
  }
  // things holding the roof down
  const c = b.c;
  for (let i = 0; i < 3; i++) {
    const x = c[0] + (hash01(b.id, 40 + i) - 0.5) * 3, z = c[1] + (hash01(b.id, 50 + i) - 0.5) * 3;
    if (!pointInPoly(x, z, info.ring)) continue;
    if (i === 0) { D.col(0x1c1c1c, MAT.plastic); D.cyl(x, z, 0.32, 0.32, st.H + 0.02, st.H + 0.2, 7, 1); }
    else { D.col(0x8e5a44, MAT.plaster); D.box(x, z, 0.24, 0.12, st.H + 0.02, st.H + 0.1, hash01(b.id, 60 + i) * 3); }
  }
}

// ------------------------------------------------------------------------------------------------ bazaar

/** goods set out on the pavement in front of an open shop; everything stays within a metre of the wall */
function goods(D: TrimBuf, w: Wall, i: number, shop: number, seed: number) {
  const r = (k: number) => hash01(seed, k);
  const X = (a: number, o: number) => w.ax + w.dx * a + w.nx * o, Z = (a: number, o: number) => w.az + w.dz * a + w.nz * o;
  const t0 = i * w.bw, left = r(1) < 0.5;
  // the display takes one side of the bay and leaves the way in clear
  const a0 = t0 + (left ? 0.2 : w.bw * 0.5), a1 = a0 + w.bw * 0.5 - 0.2;
  const kind = shop === 1 ? (r(2) < 0.7 ? 2 : 1) : shop === 2 ? (r(2) < 0.5 ? 3 : 0) : Math.floor(r(2) * 3.99);
  const y0 = 0.2; // the footpath
  const pick = (k: number) => GOODS[Math.floor(r(k) * GOODS.length)];
  if (kind === 0) {
    // sloping stand of fruit or vegetables, two colours side by side
    const d = 0.55 + r(3) * 0.35, mid = (a0 + a1) / 2;
    D.col(0x6a5a44, MAT.paint); D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, a0, a1, 0.04, d, y0, y0 + 0.5, left ? 10 : 9);
    for (let k = 0; k < 2; k++) {
      const b0 = k ? mid : a0, b1 = k ? a1 : mid;
      D.col(pick(4 + k), MAT.goods);
      D.quad(X(b0, 0.04), y0 + 0.95, Z(b0, 0.04), X(b1, 0.04), y0 + 0.95, Z(b1, 0.04), X(b1, d), y0 + 0.52, Z(b1, d), X(b0, d), y0 + 0.52, Z(b0, d), w.nx * 0.5, 1, w.nz * 0.5);
    }
  } else if (kind === 1) {
    // open sacks of grain and spice
    const nS = 2, sw = (a1 - a0) / nS;
    for (let k = 0; k < nS; k++) {
      const h = 0.45 + r(10 + k) * 0.25, b0 = a0 + k * sw + 0.03, b1 = a0 + (k + 1) * sw - 0.03, o0 = 0.1 + r(20 + k) * 0.15, o1 = o0 + 0.5;
      D.col(0xa8987a, MAT.cloth); D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, b0, b1, o0, o1, y0, y0 + h, k ? 10 : 9);
      D.col([0xd9a62b, 0xb0382a, 0xe2dccb, 0x8a6a42, 0x9aa04a, 0xc9b98a][Math.floor(r(30 + k) * 6)], MAT.goods);
      D.quad(X(b0, o0), y0 + h + 0.06, Z(b0, o0), X(b1, o0), y0 + h + 0.06, Z(b1, o0), X(b1, o1), y0 + h, Z(b1, o1), X(b0, o1), y0 + h, Z(b0, o1), 0, 1, 0);
    }
  } else if (kind === 2) {
    // cloth: bolts on a low table and a rail of garments hung under the fascia
    D.col(pick(4), MAT.goods); D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, a0 + 0.05, a1 - 0.05, 0.1, 0.65, y0 + 0.45, y0 + 0.85 + r(5) * 0.2, left ? 42 : 41);
    const nG = 2, gw = (a1 - a0) / nG;
    for (let k = 0; k < nG; k++) {
      const b0 = a0 + k * gw + 0.04, b1 = b0 + gw - 0.08, top = y0 + 2.25, bot = top - 0.75 - r(40 + k) * 0.5, o = 0.55 + r(50 + k) * 0.1;
      D.col(CLOTH[Math.floor(r(60 + k) * CLOTH.length)], MAT.cloth);
      D.quad(X(b0, o), bot, Z(b0, o), X(b1, o), bot, Z(b1, o), X(b1, o), top, Z(b1, o), X(b0, o), top, Z(b0, o), w.nx, 0, w.nz);
    }
  } else {
    // stacked buckets, drums and steel vessels
    const nB = 2;
    for (let k = 0; k < nB; k++) {
      const a = a0 + 0.3 + ((a1 - a0 - 0.6) * k) / Math.max(1, nB - 1), o = 0.35 + r(10 + k) * 0.3, rad = 0.2 + r(20 + k) * 0.08, h = 0.5 + r(30 + k) * 0.6;
      const q = r(40 + k);
      D.col(q < 0.35 ? 0xb9bcbc : q < 0.6 ? 0x3d5f86 : q < 0.8 ? 0xb5442e : 0x4f8a5a, q < 0.35 ? MAT.metal : MAT.plastic);
      D.cyl(X(a, o), Z(a, o), rad * 0.86, rad, y0, y0 + h, 5, 0);
    }
  }
}

/** row of lock-up shops: one tin chhajja along the front, fins between the units */
function row(info: BInfo, D: TrimBuf) {
  const { st, walls } = info;
  for (const w of walls) {
    if (w.cls !== CLS.street || !w.cols.length) continue;
    D.col(0x77726a, MAT.metal);
    slope(D, w, -0.15, w.len + 0.15, st.H - 0.02, st.H - 0.45, Math.min(1.15, Math.max(0.5, w.road - 0.2)));
    D.col(scale(st.tint, 0.82), MAT.plaster);
    for (const a of [0, w.len - 0.16]) onWall(D, w, a, a + 0.16, 0, st.H - 0.1, 0.22, 0, 11);
  }
}

/** walled yard: gate in the street wall, a lean-to against the back, stacks of crates and sacks */
function yard(info: BInfo, D: TrimBuf) {
  const { st, walls, b, ring } = info;
  const w = walls[Math.max(0, info.main)];
  const r = (k: number) => hash01(b.id * 271 + 9, k);
  const X = (a: number, o: number) => w.ax + w.dx * a + w.nx * o, Z = (a: number, o: number) => w.az + w.dz * a + w.nz * o;
  let gate = -1;
  for (let i = 0; i < w.cols.length; i++) if (w.cols[i].gk === K.door) gate = i;
  if (gate >= 0) {
    const mid = (gate + 0.5) * w.bw, gw = Math.min(1.5, w.bw * 0.46), gh = Math.min(st.H - 0.12, 2.1);
    D.col(scale(st.tint, 0.78), MAT.plaster);
    for (const a of [mid - gw - 0.38, mid + gw]) onWall(D, w, a, a + 0.38, 0, st.H + 0.3, 0.1, -0.3, 43);
    D.col([0x4a5d66, 0x5c4a3a, 0x3f5a48, 0x6a6c6e][Math.floor(r(1) * 4)], MAT.metal);
    onWall(D, w, mid - gw, mid - 0.02, 0.08, gh, 0.05, 0.01, 8); onWall(D, w, mid + 0.02, mid + gw, 0.08, gh, 0.05, 0.01, 8);
    D.col(0x2c2c2c, MAT.metal);
    for (const y of [0.5, gh - 0.4]) onWall(D, w, mid - gw, mid + gw, y, y + 0.07, 0.03, 0.06, 8);
  }
  if (LEVEL === 0) return;
  const depth = b.area / Math.max(1, w.len);
  // tin lean-to along the back wall
  const l0 = 0.4 + r(2) * (w.len * 0.3), l1 = Math.min(w.len - 0.4, l0 + 4 + r(3) * 5), ld = Math.min(3.2, depth * 0.45);
  D.col(0x7d7a72, MAT.metal);
  D.sheet(X(l0, -depth + 0.25), st.H + 0.55, Z(l0, -depth + 0.25), X(l1, -depth + 0.25), st.H + 0.55, Z(l1, -depth + 0.25), X(l1, -depth + ld), st.H + 0.05, Z(l1, -depth + ld), X(l0, -depth + ld), st.H + 0.05, Z(l0, -depth + ld));
  D.col(0x5a5046, MAT.paint);
  for (const a of [l0 + 0.1, l1 - 0.1]) D.box(X(a, -depth + ld - 0.1), Z(a, -depth + ld - 0.1), 0.1, 0.1, 0.12, st.H + 0.07, 0, 15);
  // stacks
  const n = 2 + Math.floor(r(4) * 2.5), yaw = Math.atan2(-w.dz, w.dx);
  for (let k = 0; k < n; k++) {
    const a = 1 + r(10 + k) * Math.max(0.1, w.len - 2), o = -(1 + r(20 + k) * Math.max(0.1, depth - ld - 1.6));
    const x = X(a, o), z = Z(a, o);
    if (!pointInPoly(x, z, ring)) continue;
    const q = r(30 + k), sx = 1 + r(40 + k) * 1.4, sz = 0.9 + r(50 + k) * 0.8, h = 0.7 + r(60 + k) * 1.3;
    if (q < 0.4) D.col(0x8a7250, MAT.goods); else if (q < 0.7) D.col(0xb3a483, MAT.goods); else if (q < 0.85) D.col(0x2f5fa8, MAT.cloth); else D.col(0x6f7a70, MAT.cloth);
    D.box(x, z, sx, sz, 0.12, 0.12 + h, yaw + (r(70 + k) - 0.5) * 0.5, 47);
  }
}

// ------------------------------------------------------------------------------------------------ signs

function signs(info: BInfo, bufs: Bufs, atlas: SignAtlas) {
  const { st, walls, b } = info;
  const { S, D } = bufs;
  const bazaar = b.zone === 'bazaar';
  const cheap = b.kind === 'market_row' || b.kind === 'infill';
  for (const w of walls) {
    if (w.cls !== CLS.street) continue;
    const n = w.cols.length;
    for (let i = 0; i < n; i++) {
      const c = w.cols[i];
      if (c.gk !== K.shop) continue;
      // the bazaar trades on the pavement: goods set out in front of every open shop
      if (bazaar && LEVEL > 0 && w.road > 1.5 && c.g >= TG.gndShopOpen0 && c.g <= TG.gndShopOpen2 && hash01(b.id * 17 + w.i, i + 900) < 0.55) goods(D, w, i, c.g - TG.gndShopOpen0, b.id * 613 + w.i * 29 + i);
      const h = hash01(b.id * 211 + w.i * 13, i);
      const vicShop = c.g >= TG.vicGndShop && c.g <= TG.vicGndShop2;
      const x0 = vicShop ? 0.125 : 0.04, x1 = vicShop ? 0.875 : 0.96, y0 = vicShop ? 0.625 : 0.765, y1 = vicShop ? 0.784 : 0.955;
      const t0 = (i + x0) * w.bw, wd = (x1 - x0) * w.bw;
      atlas.shopUV(Math.floor(h * atlas.shops), uvTmp);
      const out = 0.09;
      S.quad(w.ax + w.dx * t0 + w.nx * out, st.gH * y0, w.az + w.dz * t0 + w.nz * out, w.dx, w.dz, wd, st.gH * (y1 - y0), w.nx, w.nz, uvTmp[0], uvTmp[1], uvTmp[2], uvTmp[3], hash01(b.id, i + 7) < 0.45 ? 1 : 0.2);
      // board edge (the cheap infill plots do without)
      if (!cheap) { D.col(0x3a3a3a, MAT.paint); onWall(D, w, t0 - 0.03, t0 + wd + 0.03, st.gH * y0 - 0.03, st.gH * y1 + 0.03, out - 0.01, 0, 51); }
      // hanging board at right angles to the street
      if (hash01(b.id * 3 + w.i, i + 700) < (bazaar ? 0.5 : 0.22) && w.road > 1.2 && st.floors > 0) {
        atlas.shopUV(Math.floor(hash01(b.id, i + 701) * atlas.shops), uvTmp);
        const a = (i + 0.02) * w.bw, bx = w.ax + w.dx * a, bz = w.az + w.dz * a, yy = st.gH + 0.35, len = 1.5;
        S.quad(bx + w.nx * 0.15, yy, bz + w.nz * 0.15, w.nx, w.nz, len, len / 4, w.dx, w.dz, uvTmp[0], uvTmp[1], uvTmp[2], uvTmp[3], 0.8);
        S.quad(bx + w.nx * 0.15 - w.dx * 0.04, yy, bz + w.nz * 0.15 - w.dz * 0.04, w.nx, w.nz, len, len / 4, -w.dx, -w.dz, uvTmp[0], uvTmp[1], uvTmp[2], uvTmp[3], 0.8);
        D.col(0x2c2c2c, MAT.metal);
        D.obox(w.ax, w.az, w.dx, w.dz, w.nx, w.nz, a - 0.05, a + 0.01, 0, len + 0.2, yy + len / 4, yy + len / 4 + 0.04, cheap ? 19 : 63);
      }
      // awning over the shop front
      const aw = hash01(b.id * 7 + w.i, i + 300) * (bazaar ? 0.62 : 1);
      if (aw < 0.5 && w.road > 0.6 && !vicShop && st.fam !== 'row') {
        const depth = Math.min(Math.max(0.6, w.road - 0.15), bazaar ? 1.0 + aw : 1.1 + aw * 1.6); // stays over the footpath
        D.col(AWNING[Math.floor(hash01(b.id, i + 31) * AWNING.length)], MAT.cloth, 0.9);
        slope(D, w, i * w.bw + 0.05, (i + 1) * w.bw - 0.05, st.gH * 0.755, st.gH * 0.755 - 0.25 - depth * 0.18, depth);
      }
    }
  }
  // name plate over the entrance
  if (info.main >= 0 && atlas.nameUV(b.id, uvTmp)) {
    const w = walls[info.main];
    if (w.cols.length) {
      const wd = Math.min(4.2, w.len * 0.8), hh = wd / atlas.nameAspect;
      const t0 = w.len / 2 - wd / 2;
      const y = st.fam === 'deco' && st.floors > 0 ? st.gH + 0.28 * st.fH - hh / 2 : st.gH + 0.2;
      const out = st.fam === 'deco' ? 0.2 : 0.34;
      S.quad(w.ax + w.dx * t0 + w.nx * out, y, w.az + w.dz * t0 + w.nz * out, w.dx, w.dz, wd, hh, w.nx, w.nz, uvTmp[0], uvTmp[1], uvTmp[2], uvTmp[3], 0.05);
      D.col(0x4a4038, MAT.paint);
      onWall(D, w, t0 - 0.04, t0 + wd + 0.04, y - 0.04, y + hh + 0.04, out - 0.01, 0, 51);
    }
  }
}

// ------------------------------------------------------------------------------------------------ rooftops

function clutter(info: BInfo, bufs: Bufs, atlas: SignAtlas) {
  const { st, walls, b, ring } = info;
  const { D, S } = bufs;
  const parapet = st.H - st.topY;
  if (st.roof !== 'flat' || parapet < 0.3 || b.area < 60 || LEVEL === 0) return;
  const ry = st.topY + 0.12;
  let seq = 0;
  const r = () => hash01(b.id * 389 + 17, seq++);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of ring) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
  const edgeDist = (x: number, z: number) => {
    let d = Infinity;
    for (const w of walls) {
      const t = Math.max(0, Math.min(w.len, (x - w.ax) * w.dx + (z - w.az) * w.dz));
      d = Math.min(d, Math.hypot(x - w.ax - w.dx * t, z - w.az - w.dz * t));
    }
    return d;
  };
  const spot = (margin: number): [number, number] | null => {
    for (let k = 0; k < 7; k++) {
      const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
      if (pointInPoly(x, z, ring) && edgeDist(x, z) > margin) return [x, z];
    }
    return null;
  };
  const mw = walls[Math.max(0, info.main)];
  const yaw = Math.atan2(mw.dz, mw.dx) * -1;
  const tank = (x: number, z: number, y: number, big: number) => {
    const rad = 0.55 + big * 0.35, h = 1.1 + big * 0.7;
    D.col(0x6f6c66, MAT.plaster);
    D.box(x, z, rad * 1.7, rad * 1.7, y, y + 0.25, yaw, 47);
    D.col(0x17181a, MAT.plastic);
    D.cyl(x, z, rad, rad * 0.94, y + 0.25, y + 0.25 + h, 9, 2);
  };
  const old = st.fam === 'deco' || st.fam === 'vic' || st.fam === 'baz' || st.fam === 'res';
  const modern = st.fam === 'office' || st.fam === 'glass' || st.fam === 'tower';

  // stair / lift head
  if (b.area > 110 && st.fam !== 'con') {
    const p = spot(3.2);
    if (p) {
      const sx = modern ? 5 + r() * 3 : 3 + r() * 1.2, sz = modern ? 4 + r() * 2 : 3.4 + r() * 1.2, h = modern ? 3.4 + r() : 2.5 + r() * 0.4;
      D.col(st.fam === 'glass' ? 0xa9a79f : st.tint, MAT.plaster);
      D.box(p[0], p[1], sx, sz, ry, ry + h, yaw, 47);
      D.col(scale(st.tint, 0.7), MAT.plaster);
      D.box(p[0], p[1], sx + 0.3, sz + 0.3, ry + h, ry + h + 0.12, yaw);
      D.col(0x4a3f35, MAT.paint);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      D.box(p[0] + s * (sz / 2 + 0.02), p[1] + c * (sz / 2 + 0.02), 0.9, 0.04, ry, ry + 2, yaw);
      const nt = 1 + Math.floor(r() * (modern ? 2 : 3));
      for (let i = 0; i < nt; i++) tank(p[0] + c * ((i - (nt - 1) / 2) * 1.5), p[1] - s * ((i - (nt - 1) / 2) * 1.5), ry + h + 0.12, r());
      if (r() < 0.5) { D.col(0x6a6c6e, MAT.metal); const mh = 3 + r() * 5; D.box(p[0] + c * sx * 0.4, p[1] - s * sx * 0.4, 0.06, 0.06, ry + h, ry + h + mh); D.box(p[0] + c * sx * 0.4, p[1] - s * sx * 0.4, 1.2, 0.04, ry + h + mh * 0.8, ry + h + mh * 0.8 + 0.04, yaw); D.box(p[0] + c * sx * 0.4, p[1] - s * sx * 0.4, 0.8, 0.04, ry + h + mh * 0.92, ry + h + mh * 0.92 + 0.04, yaw); }
    }
  }
  // loose water tanks
  const nTanks = Math.min(4, Math.floor(b.area / 260 + r() * 1.7));
  for (let i = 0; i < nTanks; i++) {
    const p = spot(1.5);
    if (!p) continue;
    if (old && r() < 0.3 && b.area > 250) {
      // concrete tank on stilts
      D.col(0x8f8a80, MAT.plaster);
      const sx = 2.4 + r() * 1.2, sz = 1.8 + r() * 0.8;
      for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) D.box(p[0] + ox * (sx / 2 - 0.15), p[1] + oz * (sz / 2 - 0.15), 0.22, 0.22, ry, ry + 1.5, 0, 15);
      D.box(p[0], p[1], sx, sz, ry + 1.5, ry + 2.9);
    } else tank(p[0], p[1], ry, r());
  }
  // air-conditioning condensers in rows
  if (modern || (st.fam === 'res' && r() < 0.5)) {
    const rows = Math.min(5, 1 + Math.floor(b.area / 500));
    for (let k = 0; k < rows; k++) {
      const p = spot(1.8);
      if (!p) continue;
      const c = Math.cos(yaw), s = Math.sin(yaw), cnt = 2 + Math.floor(r() * 5);
      for (let i = 0; i < cnt; i++) {
        const x = p[0] + c * i * 1.15, z = p[1] - s * i * 1.15;
        if (!pointInPoly(x, z, ring) || edgeDist(x, z) < 0.8) break;
        D.col(0xc9c7be, MAT.paint); D.box(x, z, 0.95, 0.4, ry + 0.12, ry + 0.85, yaw, 47);
      }
    }
    if (modern && b.area > 600 && r() < 0.6) { const p = spot(3); if (p) { D.col(0x9a9c98, MAT.metal); D.cyl(p[0], p[1], 1.3, 1.5, ry, ry + 2.2, 12, 1); D.col(0x2a2c2e, MAT.metal); D.cyl(p[0], p[1], 1.0, 1.0, ry + 2.2, ry + 2.4, 10, 1); } }
  }
  // dishes, masts
  if (old || st.fam === 'tower') {
    const nd = Math.floor(r() * 3.5);
    for (let i = 0; i < nd; i++) {
      const p = spot(0.8);
      if (!p) continue;
      D.col(0x77797a, MAT.metal); D.box(p[0], p[1], 0.05, 0.05, ry, ry + 0.9, 0, 15);
      D.col(0xb9b9b4, MAT.paint); D.cyl(p[0], p[1], 0.06, 0.42, ry + 0.9, ry + 1.08, 8, 0);
    }
  }
  if (r() < (modern ? 0.35 : 0.15) && st.H > 18) {
    const p = spot(2);
    if (p) { // lattice mast
      const mh = 8 + r() * 10;
      D.col(0xb8b0a8, MAT.paint); D.box(p[0], p[1], 0.35, 0.35, ry, ry + mh * 0.5, 0.3, 15);
      D.col(0xa83a30, MAT.paint); D.box(p[0], p[1], 0.26, 0.26, ry + mh * 0.5, ry + mh * 0.8, 0.3, 15);
      D.col(0xd0d0cc, MAT.paint); D.box(p[0], p[1], 0.12, 0.12, ry + mh * 0.8, ry + mh, 0.3, 47);
    }
  }
  // tarpaulins
  if ((st.fam === 'baz' || st.fam === 'res' || (st.fam === 'vic' && r() < 0.4)) && r() < 0.6) {
    const nt = 1 + Math.floor(r() * 2.5);
    for (let i = 0; i < nt; i++) {
      const p = spot(2.4);
      if (!p) continue;
      const a = yaw + (r() - 0.5) * 0.5, c = Math.cos(a), s = Math.sin(a), hx = 1.2 + r() * 1.4, hz = 1 + r() * 1.2;
      const q = r();
      D.col(q < 0.65 ? 0x2a60b4 : q < 0.8 ? 0x8f9294 : 0x2a2a2c, MAT.cloth);
      const yy = ry + 0.06, lift = r() < 0.4 ? 1.4 + r() * 0.8 : 0.05;
      const X = (u: number, v: number) => p[0] + c * u * hx + s * v * hz, Z = (u: number, v: number) => p[1] - s * u * hx + c * v * hz;
      D.sheet(X(-1, -1), yy + lift, Z(-1, -1), X(1, -1), yy + lift, Z(1, -1), X(1, 1), yy + lift * 0.75, Z(1, 1), X(-1, 1), yy + lift * 0.75, Z(-1, 1));
      if (lift > 1) { D.col(0x6a5a44, MAT.paint); for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) D.box(X(u * 0.95, v * 0.95), Z(u * 0.95, v * 0.95), 0.06, 0.06, ry, yy + lift, 0, 15); }
    }
  }
  // the odd hoarding above a street front
  if ((b.zone === 'fort' || b.zone === 'bazaar' || b.zone === 'colaba' || b.zone === 'civic') && info.main >= 0 && mw.cls === CLS.street && mw.len > 12 && st.H < 30 && hash01(b.id, 991) < 0.07) {
    const wd = Math.min(9, mw.len * 0.6), hh = wd / 4, t0 = (mw.len - wd) / 2, yb = st.H + 1.3;
    atlas.shopUV(Math.floor(hash01(b.id, 992) * atlas.shops), uvTmp);
    S.quad(mw.ax + mw.dx * t0 - mw.nx * 0.25, yb, mw.az + mw.dz * t0 - mw.nz * 0.25, mw.dx, mw.dz, wd, hh, mw.nx, mw.nz, uvTmp[0], uvTmp[1], uvTmp[2], uvTmp[3], 0.7);
    D.col(0x3a3c3e, MAT.metal);
    D.obox(mw.ax, mw.az, mw.dx, mw.dz, mw.nx, mw.nz, t0 - 0.05, t0 + wd + 0.05, -0.36, -0.27, yb - 0.05, yb + hh + 0.05);
    for (let i = 0; i <= 3; i++) { const a = t0 + (wd * i) / 3; D.obox(mw.ax, mw.az, mw.dx, mw.dz, mw.nx, mw.nz, a - 0.05, a + 0.05, -0.5, -0.36, st.topY, yb + hh, 15); }
  }
}

/** low stone plinth under plain ground-floor bays: gives the wall a foot and a shadow line where it meets the pavement */
function plinth(info: BInfo, D: TrimBuf) {
  const { st, walls } = info;
  D.col(st.fam === 'vic' ? scale(st.tint, 0.8) : 0x8f8a80, MAT.plaster);
  for (const w of walls) {
    if (w.cls === CLS.party || (LEVEL === 0 && w.cls !== CLS.street)) continue;
    const n = w.cols.length;
    if (!n) { band(D, w, 0, 0.34, 0.06); continue; }
    let run = -1;
    for (let i = 0; i <= n; i++) {
      const ok = i < n && w.cols[i].gk === K.plain && w.cols[i].g !== TG.gndLobby && w.cols[i].g !== TG.gndPilotis && w.cols[i].g !== TG.decoGndGarage;
      if (ok && run < 0) run = i;
      if (!ok && run >= 0) { band(D, w, 0, 0.34, 0.06, run * w.bw, i * w.bw); run = -1; }
    }
  }
}

export function addDetails(info: BInfo, _city: City, bufs: Bufs, atlas: SignAtlas): void {
  const D = bufs.D;
  const f = info.st.fam;
  if (f === 'deco' || f === 'vic' || f === 'res' || f === 'office' || f === 'tower' || f === 'glass') plinth(info, D);
  switch (info.st.fam) {
    case 'deco': deco(info, D); break;
    case 'vic': vic(info, D); break;
    case 'baz': baz(info, D); break;
    case 'res': res(info, D); break;
    case 'office': office(info, D); break;
    case 'glass': glass(info, D); break;
    case 'tower': tower(info, D); break;
    case 'shed': shed(info, D); break;
    case 'hut': hut(info, D); break;
    case 'row': row(info, D); break;
    case 'yard': yard(info, D); return;
  }
  signs(info, bufs, atlas);
  clutter(info, bufs, atlas);
}
