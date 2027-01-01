// Static ground geometry: land base, carriageways, junction fills, kerbs, footpaths, promenade, sea wall, railway.
import * as THREE from 'three';
import type { GameContext, Vec2 } from '../../core/types';
import { LAYERS } from '../../core/types';
import { offsetPolyline, pointInPoly } from '../../core/geom';
import { flatGeometry } from '../../core/geom3';
import type { SurfBatch } from './batch';
import { S } from './material';
import { ATLAS } from './textures';
import type { Corner, Geo, Net, Sample } from './net';

const Y_ROAD = LAYERS.road;
const Y_WALK = LAYERS.sidewalk;
/** kerb stones sit a hair proud of the pavers, which also keeps overlapping footpath strips from z-fighting */
const Y_KERB = Y_WALK + 0.012;
const KERB_W = 0.3;
const KERB_V = 1 / 3.6;
const MIN_W = 0.35;
/** a tapering footpath is cut off where it gets narrower than this */
const NOSE_W = 0.95;

const tmp: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };
const tmp2: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };
const tmp3: Sample = { x: 0, z: 0, dx: 0, dz: 1, mx: 0, mz: 0 };

// ---------------------------------------------------------------------------------------------- land

export function buildLand(ctx: GameContext, material: THREE.Material): THREE.Mesh {
  const { city } = ctx;
  const land = city.data.land;
  const rail = city.areas.filter((a) => a.kind === 'railway');
  const holes: Vec2[][] = [], loose: Vec2[][] = [];
  for (const a of rail) {
    const inside = a.pts.every((p) => pointInPoly(p[0], p[1], land));
    const clash = holes.some((h) => h.some((p) => pointInPoly(p[0], p[1], a.pts)) || a.pts.some((p) => pointInPoly(p[0], p[1], h)));
    if (inside && !clash) holes.push(a.pts); else loose.push(a.pts);
  }
  const parts: { g: THREE.BufferGeometry; layer: number }[] = [{ g: flatGeometry(land, LAYERS.ground, holes), layer: S.GROUND }];
  for (const h of holes) parts.push({ g: flatGeometry(h, LAYERS.ground), layer: S.GRAVEL });
  for (const h of loose) parts.push({ g: flatGeometry(h, LAYERS.ground + 0.02), layer: S.GRAVEL });
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.g.attributes.position.count; ni += p.g.index!.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), la = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const p of parts) {
    const P = p.g.attributes.position, I = p.g.index!;
    for (let k = 0; k < P.count; k++) {
      const x = P.getX(k), y = P.getY(k), z = P.getZ(k);
      pos.set([x, y, z], (vo + k) * 3); nor[(vo + k) * 3 + 1] = 1; uv.set([x, z], (vo + k) * 2); la[(vo + k) * 3] = p.layer;
    }
    // flatGeometry's triangles face up already
    for (let k = 0; k < I.count; k++) idx[io++] = vo + I.getX(k);
    vo += P.count;
    p.g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('la', new THREE.BufferAttribute(la, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.Mesh(g, material);
  m.name = 'roads:land';
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

// ---------------------------------------------------------------------------------------------- carriageways

/** Sorted distances along an edge: every centre-line vertex plus the extra ones asked for. */
function stations(g: Geo, extra: number[], from = 0, to = g.len): number[] {
  const out: number[] = [];
  for (let i = 0; i < g.n; i++) if (g.cum[i] >= from - 1e-4 && g.cum[i] <= to + 1e-4) out.push(g.cum[i]);
  for (const d of extra) if (d >= from && d <= to) out.push(d);
  out.push(from, to);
  out.sort((a, b) => a - b);
  const res: number[] = [];
  for (const d of out) if (!res.length || d - res[res.length - 1] > 0.04) res.push(d);
  return res;
}

export function buildCarriageways(ctx: GameContext, net: Net, surf: SurfBatch): void {
  const { city } = ctx;
  for (const g of net.geos) {
    const e = g.edge;
    // a few mm of per-edge stagger: where two carriageways overlap sideways, one of them wins consistently
    const y = Y_ROAD + (e.id % 7) * 0.0012 + (e.bridge ? 0.02 : 0);
    const lanes = e.oneway ? e.lanes : 2 * city.laneCount(e);
    const lw = city.laneWidth(e);
    const lane0 = -0.4 / lw, lane1 = lanes + 0.4 / lw; // lane coordinate at the right / left kerb
    const wearMax = e.kind === 'service' ? 0.45 : e.kind === 'residential' || e.kind === 'living_street' || e.kind === 'unclassified' ? 0.75 : 1;
    const mA = g.mouth[0], mB = g.len - g.mouth[1];
    const fade = 7;
    const st = stations(g, [mA, mA + fade, mB - fade, mB]);
    const wearAt = (d: number) => {
      if (mB - mA < 2) return 0;
      const a = Math.min(1, Math.max(0, (d - mA) / fade)), b = Math.min(1, Math.max(0, (mB - d) / fade));
      return Math.min(a, b) * wearMax;
    };
    let lx = 0, lz = 0, rx = 0, rz = 0, w0 = 0;
    for (let k = 0; k < st.length; k++) {
      const d = st[k];
      net.sample(g, d, g.half, tmp);
      net.sample(g, d, -g.half, tmp2);
      const w1 = wearAt(d);
      if (k > 0) {
        surf.at((lx + tmp2.x) / 2, (lz + tmp2.z) / 2);
        const a = surf.v(lx, y, lz, 0, 1, 0, lx, lz, S.ASPHALT, lane1, w0);
        const b = surf.v(rx, y, rz, 0, 1, 0, rx, rz, S.ASPHALT, lane0, w0);
        const c = surf.v(tmp2.x, y, tmp2.z, 0, 1, 0, tmp2.x, tmp2.z, S.ASPHALT, lane0, w1);
        const dd = surf.v(tmp.x, y, tmp.z, 0, 1, 0, tmp.x, tmp.z, S.ASPHALT, lane1, w1);
        surf.quad(a, b, c, dd);
      }
      lx = tmp.x; lz = tmp.z; rx = tmp2.x; rz = tmp2.z; w0 = w1;
    }
  }
  // round caps / junction discs: fill the notches on the outside of every bend and junction
  for (const n of city.nodes) {
    let r = 0, bridge = true;
    for (const id of n.edges) { r = Math.max(r, city.edges[id].width / 2); if (!city.edges[id].bridge) bridge = false; }
    if (r <= 0) continue;
    const y = Y_ROAD + (bridge ? 0.02 : 0);
    const seg = 16;
    surf.at(n.x, n.z);
    const c = surf.v(n.x, y, n.z, 0, 1, 0, n.x, n.z, S.ASPHALT, 0.5, 0);
    let prev = -1, first = -1;
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const x = n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r;
      const v = surf.v(x, y, z, 0, 1, 0, x, z, S.ASPHALT, 0.5, 0);
      if (prev >= 0) surf.tri(c, prev, v); else first = v;
      prev = v;
    }
    surf.tri(c, prev, first);
  }
}

// ---------------------------------------------------------------------------------------------- footpaths

/** Free footpath width at distance d on one side of an edge (0 when the kerb itself is on another carriageway). */
export function freeWidth(net: Net, g: Geo, side: number, d: number): number {
  const h = g.half, sw = g.sw;
  net.sample(g, d, side * (h + 0.12), tmp);
  if (net.clear(tmp.x, tmp.z, g.id) < 0) return 0;
  net.sample(g, d, side * (h + sw), tmp);
  const co = net.clear(tmp.x, tmp.z, g.id);
  net.sample(g, d, side * (h + sw * 0.5), tmp);
  const cm = net.clear(tmp.x, tmp.z, g.id);
  if (co >= 0 && cm >= 0) return sw;
  let lo = 0.12, hi = cm < 0 ? sw * 0.5 : sw;
  for (let it = 0; it < 6; it++) {
    const mid = (lo + hi) / 2;
    net.sample(g, d, side * (h + mid), tmp);
    if (net.clear(tmp.x, tmp.z, g.id) >= 0) lo = mid; else hi = mid;
  }
  // where another carriageway closes in at a shallow angle the footpath would taper to a long sharp spike: it stops
  // once it is too narrow to stand on, and emitRun() rounds the nose off
  const w = Math.max(0, lo - 0.02);
  return w < Math.min(NOSE_W, sw * 0.6) ? 0 : w;
}

export interface WalkRun { g: Geo; side: number; d0: number; d1: number }

function kerbRect(painted: boolean) { return painted ? ATLAS.kerbPaint : ATLAS.kerbPlain; }

/** One cross-section of kerb + footpath between two stations. Points: kerb K, kerb-stone inner edge I, outer edge O. */
function walkSegment(surf: SurfBatch, painted: boolean,
  k0x: number, k0z: number, i0x: number, i0z: number, o0x: number, o0z: number, v0: number,
  k1x: number, k1z: number, i1x: number, i1z: number, o1x: number, o1z: number, v1: number,
  nx: number, nz: number): void {
  // nx, nz: unit vector pointing from the footpath towards the carriageway
  const r = kerbRect(painted), u0 = r[0], u1 = r[2], um = u0 + (u1 - u0) * 0.45;
  surf.at((k0x + o1x) / 2, (k0z + o1z) / 2);
  // kerb face
  surf.face(S.ATLAS, nx, 0, nz, k0x, 0, k0z, u0, v0, k1x, 0, k1z, u0, v1, k1x, Y_KERB, k1z, um, v1, k0x, Y_KERB, k0z, um, v0);
  // kerb stone top
  surf.face(S.ATLAS, 0, 1, 0, k0x, Y_KERB, k0z, um, v0, k1x, Y_KERB, k1z, um, v1, i1x, Y_KERB, i1z, u1, v1, i0x, Y_KERB, i0z, u1, v0);
  // pavers
  surf.top(S.PAVER, Y_WALK, i0x, i0z, i1x, i1z, o1x, o1z, o0x, o0z);
  // back face
  surf.face(S.CONCRETE, -nx, 0, -nz, o0x, -0.05, o0z, v0 * 3.6, 0, o1x, -0.05, o1z, v1 * 3.6, 0, o1x, Y_WALK, o1z, v1 * 3.6, 0.25, o0x, Y_WALK, o0z, v0 * 3.6, 0.25);
}

/** Rounded, kerbed nose on the end of a footpath that was cut off while tapering. (dx, dz) points out of the end. */
function noseCap(surf: SurfBatch, painted: boolean, kx: number, kz: number, ox: number, oz: number, dx: number, dz: number, v0: number): void {
  const cx = (kx + ox) / 2, cz = (kz + oz) / 2, r = Math.hypot(ox - kx, oz - kz) / 2;
  if (r < 0.1) return;
  const ux = (kx - cx) / r, uz = (kz - cz) / r;
  const kw = Math.min(KERB_W, r * 0.6), ri = r - kw;
  const rc = kerbRect(painted), u0 = rc[0], u1 = rc[2], um = u0 + (u1 - u0) * 0.45;
  const SEG = 6;
  surf.at(cx, cz);
  const c = surf.v(cx, Y_WALK, cz, 0, 1, 0, cx, cz, S.PAVER);
  let pnx = ux, pnz = uz, pv = v0;
  for (let k = 1; k <= SEG; k++) {
    const a = (k / SEG) * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
    const nx = ca * ux + sa * dx, nz = ca * uz + sa * dz;
    const v = v0 + (a * r) * KERB_V;
    const x0 = cx + pnx * r, z0 = cz + pnz * r, x1 = cx + nx * r, z1 = cz + nz * r;
    const ix0 = cx + pnx * ri, iz0 = cz + pnz * ri, ix1 = cx + nx * ri, iz1 = cz + nz * ri;
    // kerb face (smooth-shaded round the nose), kerb-stone top, pavers
    const f0 = surf.v(x0, 0, z0, pnx, 0, pnz, u0, pv, S.ATLAS), f1 = surf.v(x1, 0, z1, nx, 0, nz, u0, v, S.ATLAS);
    const f2 = surf.v(x1, Y_KERB, z1, nx, 0, nz, um, v, S.ATLAS), f3 = surf.v(x0, Y_KERB, z0, pnx, 0, pnz, um, pv, S.ATLAS);
    surf.quad(f0, f1, f2, f3);
    surf.face(S.ATLAS, 0, 1, 0, x0, Y_KERB, z0, um, pv, x1, Y_KERB, z1, um, v, ix1, Y_KERB, iz1, u1, v, ix0, Y_KERB, iz0, u1, pv);
    surf.tri(c, surf.v(ix0, Y_WALK, iz0, 0, 1, 0, ix0, iz0, S.PAVER), surf.v(ix1, Y_WALK, iz1, 0, 1, 0, ix1, iz1, S.PAVER));
    pnx = nx; pnz = nz; pv = v;
  }
}

function endCap(surf: SurfBatch, kx: number, kz: number, ox: number, oz: number, nx: number, nz: number): void {
  const w = Math.hypot(ox - kx, oz - kz);
  surf.at(kx, kz);
  surf.face(S.CONCRETE, nx, 0, nz, kx, -0.05, kz, 0, 0, ox, -0.05, oz, w, 0, ox, Y_WALK, oz, w, 0.25, kx, Y_KERB, kz, 0, 0.25);
}

export function buildFootpaths(net: Net, surf: SurfBatch): WalkRun[] {
  const runs: WalkRun[] = [];
  const ds: number[] = [], fw: number[] = [], keep: boolean[] = [];
  for (const g of net.geos) {
    if (g.sw <= 0) continue;
    for (const side of [1, -1]) {
      const tA = g.trim[side > 0 ? 0 : 1], tB = g.trim[side > 0 ? 2 : 3];
      const from = tA, to = g.len - tB;
      if (to - from < 0.4) continue;
      // stations: centre-line vertices plus fill so that nothing is more than ~2 m apart
      const base = stations(g, [], from, to);
      ds.length = 0; fw.length = 0; keep.length = 0;
      for (let k = 0; k < base.length; k++) {
        if (k > 0) {
          const gap = base[k] - base[k - 1], m = Math.ceil(gap / 2);
          for (let j = 1; j < m; j++) { ds.push(base[k - 1] + (gap * j) / m); keep.push(false); }
        }
        ds.push(base[k]); keep.push(true);
      }
      for (let k = 0; k < ds.length; k++) fw.push(freeWidth(net, g, side, ds[k]));

      // walk the stations, emitting runs of valid footpath
      let k = 0;
      const n = ds.length;
      while (k < n) {
        while (k < n && fw[k] < MIN_W) k++;
        if (k >= n) break;
        const rd: number[] = [], rw: number[] = [];
        // refine the start
        if (k > 0) {
          let lo = ds[k - 1], hi = ds[k], wv = fw[k];
          for (let it = 0; it < 5; it++) { const mid = (lo + hi) / 2, f = freeWidth(net, g, side, mid); if (f >= MIN_W) { hi = mid; wv = f; } else lo = mid; }
          if (ds[k] - hi > 0.05) { rd.push(hi); rw.push(wv); }
        }
        let j = k;
        while (j < n && fw[j] >= MIN_W) {
          const interior = j > k && j + 1 < n && fw[j + 1] >= MIN_W;
          if (!interior || keep[j] || fw[j] !== g.sw || fw[j - 1] !== g.sw || fw[j + 1] !== g.sw) { rd.push(ds[j]); rw.push(fw[j]); }
          j++;
        }
        // refine the end
        if (j < n) {
          let lo = ds[j - 1], hi = ds[j], wv = fw[j - 1];
          for (let it = 0; it < 5; it++) { const mid = (lo + hi) / 2, f = freeWidth(net, g, side, mid); if (f >= MIN_W) { lo = mid; wv = f; } else hi = mid; }
          if (lo - ds[j - 1] > 0.05) { rd.push(lo); rw.push(wv); }
        }
        k = j;
        if (rd.length < 2 || rd[rd.length - 1] - rd[0] < 0.25) continue;
        runs.push({ g, side, d0: rd[0], d1: rd[rd.length - 1] });
        emitRun(net, surf, g, side, rd, rw, rd[0] > from + 0.02 || tA === 0, rd[rd.length - 1] < to - 0.02 || tB === 0);
      }
    }
  }
  return runs;
}

function emitRun(net: Net, surf: SurfBatch, g: Geo, side: number, rd: number[], rw: number[], capStart: boolean, capEnd: boolean): void {
  const h = g.half;
  let pkx = 0, pkz = 0, pix = 0, piz = 0, pox = 0, poz = 0, pv = 0;
  for (let k = 0; k < rd.length; k++) {
    const d = rd[k], w = rw[k];
    net.sample(g, d, side * h, tmp);
    net.sample(g, d, side * (h + Math.min(KERB_W, w)), tmp2);
    net.sample(g, d, side * (h + w), tmp3);
    const v = d * KERB_V;
    // towards the carriageway = -side * left
    const nl = Math.hypot(tmp.mx, tmp.mz) || 1;
    const nx = (-side * tmp.mx) / nl, nz = (-side * tmp.mz) / nl;
    if (k > 0) walkSegment(surf, g.main, pkx, pkz, pix, piz, pox, poz, pv, tmp.x, tmp.z, tmp2.x, tmp2.z, tmp3.x, tmp3.z, v, nx, nz);
    // an end that was cut off while tapering gets a rounded nose, a full-width one a flat face
    const nose = w < g.sw - 0.08 && w < 2.2;
    if (k === 0 && capStart) { if (nose) noseCap(surf, g.main, tmp.x, tmp.z, tmp3.x, tmp3.z, -tmp.dx, -tmp.dz, v); else endCap(surf, tmp.x, tmp.z, tmp3.x, tmp3.z, -tmp.dx, -tmp.dz); }
    if (k === rd.length - 1 && capEnd) { if (nose) noseCap(surf, g.main, tmp.x, tmp.z, tmp3.x, tmp3.z, tmp.dx, tmp.dz, v); else endCap(surf, tmp.x, tmp.z, tmp3.x, tmp3.z, tmp.dx, tmp.dz); }
    pkx = tmp.x; pkz = tmp.z; pix = tmp2.x; piz = tmp2.z; pox = tmp3.x; poz = tmp3.z; pv = v;
  }
}

/** Rounded kerb corners at junctions: asphalt under the fillet, kerb along the curve, pavers behind it. */
export function buildCorners(net: Net, surf: SurfBatch): void {
  const SEG = 7;
  const bx = new Float32Array(SEG + 1), bz = new Float32Array(SEG + 1), ix = new Float32Array(SEG + 1), iz = new Float32Array(SEG + 1), nxs = new Float32Array(SEG + 1), nzs = new Float32Array(SEG + 1);
  for (const c of net.corners) {
    // quadratic Bezier A -> C -> B
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG, w0 = (1 - t) * (1 - t), w1 = 2 * t * (1 - t), w2 = t * t;
      bx[k] = c.ax * w0 + c.cx * w1 + c.bx * w2; bz[k] = c.az * w0 + c.cz * w1 + c.bz * w2;
      // tangent, and the normal pointing away from the junction (into the footpath)
      let tx = (c.cx - c.ax) * (1 - t) + (c.bx - c.cx) * t, tz = (c.cz - c.az) * (1 - t) + (c.bz - c.cz) * t;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      let nx = tz, nz = -tx;
      // orient: must point away from the sharp corner C
      const mx = (c.ax + c.bx) / 2 - c.cx, mz = (c.az + c.bz) / 2 - c.cz;
      if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
      nxs[k] = nx; nzs[k] = nz;
      ix[k] = bx[k] + nx * KERB_W; iz[k] = bz[k] + nz * KERB_W;
    }
    surf.at(c.cx, c.cz);
    // asphalt fan
    const cv = surf.v(c.cx, Y_ROAD, c.cz, 0, 1, 0, c.cx, c.cz, S.ASPHALT, 0.5, 0);
    let prev = surf.v(bx[0], Y_ROAD, bz[0], 0, 1, 0, bx[0], bz[0], S.ASPHALT, 0.5, 0);
    for (let k = 1; k <= SEG; k++) {
      const v = surf.v(bx[k], Y_ROAD, bz[k], 0, 1, 0, bx[k], bz[k], S.ASPHALT, 0.5, 0);
      surf.tri(cv, prev, v);
      prev = v;
    }
    if (c.swA <= 0 && c.swB <= 0) continue;
    // kerb along the curve
    const r = kerbRect(c.painted), u0 = r[0], u1 = r[2], um = u0 + (u1 - u0) * 0.45;
    let len = 0;
    for (let k = 1; k <= SEG; k++) {
      const l0 = len;
      len += Math.hypot(bx[k] - bx[k - 1], bz[k] - bz[k - 1]);
      const v0 = l0 * KERB_V, v1 = len * KERB_V;
      const a = surf.v(bx[k - 1], 0, bz[k - 1], -nxs[k - 1], 0, -nzs[k - 1], u0, v0, S.ATLAS);
      const b = surf.v(bx[k], 0, bz[k], -nxs[k], 0, -nzs[k], u0, v1, S.ATLAS);
      const c2 = surf.v(bx[k], Y_KERB, bz[k], -nxs[k], 0, -nzs[k], um, v1, S.ATLAS);
      const d = surf.v(bx[k - 1], Y_KERB, bz[k - 1], -nxs[k - 1], 0, -nzs[k - 1], um, v0, S.ATLAS);
      surf.quad(a, b, c2, d);
      surf.face(S.ATLAS, 0, 1, 0, bx[k - 1], Y_KERB, bz[k - 1], um, v0, bx[k], Y_KERB, bz[k], um, v1, ix[k], Y_KERB, iz[k], u1, v1, ix[k - 1], Y_KERB, iz[k - 1], u1, v0);
    }
    // pavers: the polygon [kerb-stone inner edge A..B, outer B, outer corner, outer A] is star-shaped around the outer corner
    const oc = surf.v(c.ocx, Y_WALK, c.ocz, 0, 1, 0, c.ocx, c.ocz, S.PAVER);
    let pv = surf.v(c.oax, Y_WALK, c.oaz, 0, 1, 0, c.oax, c.oaz, S.PAVER);
    for (let k = 0; k <= SEG; k++) {
      const v = surf.v(bx[k], Y_WALK, bz[k], 0, 1, 0, bx[k], bz[k], S.PAVER);
      surf.tri(oc, pv, v);
      pv = v;
    }
    surf.tri(oc, pv, surf.v(c.obx, Y_WALK, c.obz, 0, 1, 0, c.obx, c.obz, S.PAVER));
    // back faces along the two outer sides
    const back = (x0: number, z0: number, x1: number, z1: number) => {
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (l < 0.05) return;
      let nx = (z1 - z0) / l, nz = -(x1 - x0) / l;
      if (nx * (c.cx - x0) + nz * (c.cz - z0) > 0) { nx = -nx; nz = -nz; }
      surf.wall(S.CONCRETE, x0, z0, x1, z1, -0.05, Y_WALK, nx, nz, 0, l, 0, 0.25);
    };
    back(c.obx, c.obz, c.ocx, c.ocz); back(c.ocx, c.ocz, c.oax, c.oaz);
  }
}

/**
 * On the outside of bends and the far side of forks, two footpath runs end at the same node pointing in different
 * directions; fill the wedge between them with a fan.
 */
export function buildJoins(net: Net, surf: SurfBatch): void {
  const city = net.city;
  for (const node of city.nodes) {
    const ends = net.ends[node.id];
    if (!ends || ends.length < 2) continue;
    for (let k = 0; k < ends.length; k++) {
      const I = ends[k], J = ends[(k + 1) % ends.length];
      if (I === J || I.g === J.g) continue;
      const gi = I.g, gj = J.g;
      if (gi.sw <= 0 || gj.sw <= 0) continue;
      let th = J.phi - I.phi;
      if (th <= 0) th += Math.PI * 2;
      const wedge = th - Math.PI;
      if (wedge < 0.1) continue;
      // i's right-hand side (leaving the node) and j's left-hand side
      const sideI = I.atA ? -1 : 1, sideJ = J.atA ? 1 : -1;
      const wI = freeWidth(net, gi, sideI, I.atA ? 0.02 : gi.len - 0.02), wJ = freeWidth(net, gj, sideJ, J.atA ? 0.02 : gj.len - 0.02);
      if (wI < MIN_W || wJ < MIN_W) continue;
      const a0 = I.phi + Math.PI / 2; // direction of i's right-hand normal
      // use the real end normals so the fan meets the runs exactly
      net.sample(gi, I.atA ? 0 : gi.len, sideI * gi.half, tmp);
      const s0 = Math.atan2(tmp.z - node.z, tmp.x - node.x);
      net.sample(gj, J.atA ? 0 : gj.len, sideJ * gj.half, tmp);
      let s1 = Math.atan2(tmp.z - node.z, tmp.x - node.x);
      while (s1 < s0) s1 += Math.PI * 2;
      if (s1 - s0 > Math.PI * 1.2 || s1 - s0 < 0.08 || Math.abs(((a0 - s0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI) > 0.6) continue;
      const steps = Math.max(1, Math.ceil((s1 - s0) / 0.3));
      const painted = gi.main || gj.main;
      // a third road must not cut through the wedge
      const am = (s0 + s1) / 2, rm = (gi.half + gj.half) / 2 + 0.3;
      if (net.clear(node.x + Math.cos(am) * rm, node.z + Math.sin(am) * rm) < 0) continue;
      let pk = [0, 0], pi = [0, 0], po = [0, 0], pv = 0;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, a = s0 + (s1 - s0) * t;
        const r = gi.half + (gj.half - gi.half) * t, w = wI + (wJ - wI) * t;
        const cx = Math.cos(a), cz = Math.sin(a);
        const kx = node.x + cx * r, kz = node.z + cz * r;
        const ixx = node.x + cx * (r + Math.min(KERB_W, w)), izz = node.z + cz * (r + Math.min(KERB_W, w));
        const ox = node.x + cx * (r + w), oz = node.z + cz * (r + w);
        const v = a * r * KERB_V;
        if (s > 0) walkSegment(surf, painted, pk[0], pk[1], pi[0], pi[1], po[0], po[1], pv, kx, kz, ixx, izz, ox, oz, v, -cx, -cz);
        pk = [kx, kz]; pi = [ixx, izz]; po = [ox, oz]; pv = v;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------- medians

/**
 * Where the two one-way carriageways of a dual road touch or overlap there is no room for the footpath-style
 * median, so a narrow painted concrete divider goes on the line between them. Returns the number of runs built.
 */
export function buildMedians(ctx: GameContext, net: Net, surf: SurfBatch): number {
  const { city, collision } = ctx;
  const W = 0.44, H = 0.36, STEP = 3, yTop = Y_ROAD + H;
  const r = ATLAS.kerbPaint, u0 = r[0], um = r[0] + (r[2] - r[0]) * 0.45;
  let count = 0;
  const emit = (run: number[]) => {
    const n = run.length / 2;
    let len = 0;
    let plx = 0, plz = 0, prx = 0, prz = 0, pv = 0;
    for (let i = 0; i < n; i++) {
      const x = run[i * 2], z = run[i * 2 + 1];
      const ax = run[Math.max(0, i - 1) * 2], az = run[Math.max(0, i - 1) * 2 + 1], bx = run[Math.min(n - 1, i + 1) * 2], bz = run[Math.min(n - 1, i + 1) * 2 + 1];
      let dx = bx - ax, dz = bz - az;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      const nx = dz, nz = -dx; // left
      if (i > 0) len += Math.hypot(x - run[i * 2 - 2], z - run[i * 2 - 1]);
      const lx = x + nx * W / 2, lz = z + nz * W / 2, rx = x - nx * W / 2, rz = z - nz * W / 2, v = len * KERB_V;
      if (i > 0) {
        surf.at((plx + rx) / 2, (plz + rz) / 2);
        surf.face(S.CONCRETE, 0, 1, 0, plx, yTop, plz, pv * 3.6, 0, lx, yTop, lz, len, 0, rx, yTop, rz, len, W, prx, yTop, prz, pv * 3.6, W);
        surf.face(S.ATLAS, nx, 0, nz, plx, 0, plz, u0, pv, lx, 0, lz, u0, v, lx, yTop, lz, um, v, plx, yTop, plz, um, pv);
        surf.face(S.ATLAS, -nx, 0, -nz, prx, 0, prz, u0, pv, rx, 0, rz, u0, v, rx, yTop, rz, um, v, prx, yTop, prz, um, pv);
        collision.addSegment(run[i * 2 - 2], run[i * 2 - 1], x, z, 'prop');
      }
      if (i === 0 || i === n - 1) {
        const s = i === 0 ? -1 : 1;
        surf.at(x, z);
        surf.wall(S.CONCRETE, lx, lz, rx, rz, 0, yTop, dx * s, dz * s, 0, W, 0, H);
      }
      plx = lx; plz = lz; prx = rx; prz = rz; pv = v;
    }
    count++;
  };
  for (const g of net.geos) {
    const e = g.edge;
    if (!e.oneway || e.kind === 'service' || e.link || e.bridge) continue;
    const a = g.mouth[0] + 2, b = g.len - g.mouth[1] - 2;
    if (b - a < 9) continue;
    const n = Math.max(3, Math.ceil((b - a) / STEP));
    let run: number[] = [];
    const flush = () => { if (run.length >= 8) emit(run); run = []; };
    for (let k = 0; k <= n; k++) {
      const d = a + ((b - a) * k) / n;
      net.sample(g, d, -g.half, tmp);
      const nl = Math.hypot(tmp.mx, tmp.mz) || 1;
      const ox = -tmp.mx / nl, oz = -tmp.mz / nl; // outwards on the right-hand side
      const c = net.clear(tmp.x, tmp.z, g.id);
      const o = net.hit >= 0 ? net.geos[net.hit] : null;
      let ok = false;
      if (o && o.id > g.id && o.edge.oneway && o.edge.kind !== 'service' && !o.edge.link && !o.edge.bridge && c <= 0.36 && c >= -1.6) {
        const oid = o.id;
        const h = city.nearestEdge(tmp.x, tmp.z, 25, (ee) => ee.id === oid);
        if (h && h.dx * tmp.dx + h.dz * tmp.dz < -0.8 && h.d > o.mouth[0] + 2 && h.d < o.len - o.mouth[1] - 2) ok = true;
      }
      // the divider must not poke into any third carriageway
      if (ok) {
        const mx = tmp.x + (ox * c) / 2, mz = tmp.z + (oz * c) / 2;
        if (net.clear(mx, mz, g.id, o!.id) < 0.3) ok = false;
        else run.push(mx, mz);
      }
      if (!ok) flush();
    }
    flush();
  }
  return count;
}

// ---------------------------------------------------------------------------------------------- Marine Drive

export interface SeaWallInfo { topY: number; width: number; height: number }

/** Promenade between the Marine Drive footpath and the sea wall, and the wall itself. */
export function buildPromenade(ctx: GameContext, net: Net, surf: SurfBatch): SeaWallInfo {
  const { city } = ctx;
  const wall = city.seaWall;
  const WALL_W = 0.7, WALL_H = 0.55, Y_PROM = Y_WALK - 0.01, topY = Y_WALK + WALL_H;
  const info = { topY, width: WALL_W, height: WALL_H };
  const n = wall.length;
  if (n < 2) return info;
  // normals pointing inland (left of the north -> south direction of travel)
  const inx = new Float32Array(n), inz = new Float32Array(n), cum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = wall[Math.max(0, i - 2)], b = wall[Math.min(n - 1, i + 2)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    inx[i] = dz / l; inz[i] = -dx / l;
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(wall[i][0] - wall[i - 1][0], wall[i][1] - wall[i - 1][1]);
  }
  // inner edge of the promenade: march inland until a carriageway or its footpath is met
  const ex = new Float32Array(n), ez = new Float32Array(n), ok = new Uint8Array(n);
  const md = (e: { name: string }) => e.name === 'Marine Drive';
  for (let i = 0; i < n; i++) {
    const p = wall[i];
    const hit = city.nearestEdge(p[0], p[1], 90, md);
    let dx = inx[i], dz = inz[i];
    if (hit) { const l = Math.hypot(hit.x - p[0], hit.z - p[1]) || 1; const hx = (hit.x - p[0]) / l, hz = (hit.z - p[1]) / l; if (hx * dx + hz * dz > 0.5) { dx = hx; dz = hz; } }
    let d = WALL_W / 2, found = false;
    for (; d < 80; d += 0.5) {
      const c = net.clear(p[0] + dx * d, p[1] + dz * d);
      const sw = net.hit >= 0 ? net.geos[net.hit].sw : 0;
      if (c < sw - 0.03) { found = true; break; }
    }
    if (found) {
      let lo = d - 0.5, hi = d;
      for (let it = 0; it < 5; it++) { const mid = (lo + hi) / 2; const c = net.clear(p[0] + dx * mid, p[1] + dz * mid); const sw = net.hit >= 0 ? net.geos[net.hit].sw : 0; if (c < sw - 0.03) hi = mid; else lo = mid; }
      d = hi + 0.03;
    }
    ex[i] = p[0] + dx * d; ez[i] = p[1] + dz * d;
    ok[i] = found && d > 1.2 ? 1 : 0;
  }
  // smooth the inner edge a little so it does not wobble
  for (let i = 1; i < n; i++) {
    const a = wall[i - 1], b = wall[i];
    const hw = WALL_W / 2;
    const ax = a[0], az = a[1], bx = b[0], bz = b[1];
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    surf.at(mx, mz);
    if (ok[i - 1] && ok[i]) {
      surf.top(S.PROM, Y_PROM, ax + inx[i - 1] * hw, az + inz[i - 1] * hw, bx + inx[i] * hw, bz + inz[i] * hw, ex[i], ez[i], ex[i - 1], ez[i - 1]);
    }
    // the wall: top, inland face, sea face (runs down into the water / tetrapods)
    const u0 = cum[i - 1], u1 = cum[i];
    const ilx0 = ax + inx[i - 1] * hw, ilz0 = az + inz[i - 1] * hw, ilx1 = bx + inx[i] * hw, ilz1 = bz + inz[i] * hw;
    const sx0 = ax - inx[i - 1] * hw, sz0 = az - inz[i - 1] * hw, sx1 = bx - inx[i] * hw, sz1 = bz - inz[i] * hw;
    surf.face(S.CONCRETE, 0, 1, 0, ilx0, topY, ilz0, u0, 0, ilx1, topY, ilz1, u1, 0, sx1, topY, sz1, u1, WALL_W, sx0, topY, sz0, u0, WALL_W);
    surf.face(S.CONCRETE, inx[i], 0, inz[i], ilx0, Y_PROM - 0.1, ilz0, u0, 1, ilx1, Y_PROM - 0.1, ilz1, u1, 1, ilx1, topY, ilz1, u1, 1 + WALL_H, ilx0, topY, ilz0, u0, 1 + WALL_H);
    surf.face(S.CONCRETE, -inx[i], 0, -inz[i], sx0, -3.2, sz0, u0, 2, sx1, -3.2, sz1, u1, 2, sx1, topY, sz1, u1, 6, sx0, topY, sz0, u0, 6);
  }
  // end caps of the wall
  for (const i of [0, n - 1]) {
    const p = wall[i], hw = WALL_W / 2;
    const dir = i === 0 ? -1 : 1;
    surf.at(p[0], p[1]);
    surf.wall(S.CONCRETE, p[0] + inx[i] * hw, p[1] + inz[i] * hw, p[0] - inx[i] * hw, p[1] - inz[i] * hw, -3.2, topY, -inz[i] * dir, inx[i] * dir, 0, WALL_W, 0, 4);
  }
  return info;
}

// ---------------------------------------------------------------------------------------------- Gateway square

export interface PlazaInfo {
  /** centre of the Gateway of India */
  x: number; z: number;
  /** unit vector along its longest wall: the direction the paving and the lamp rows run in */
  ax: number; az: number;
  /** inner (landward) edge of the harbour wall, one polyline per run */
  walls: Vec2[][];
}

/**
 * The square round the Gateway of India is paved by the ground shader (zones.ts); this adds the low stone sea wall
 * along its harbour edge. The coastline itself is already a collider; the wall adds its landward face.
 */
export function buildHarbourWall(ctx: GameContext, net: Net, surf: SurfBatch): PlazaInfo | null {
  const { city, collision } = ctx;
  const gw = city.landmark('gateway')[0];
  const coast = city.data.coast[1];
  if (!gw || !coast || coast.length < 2) return null;
  let cx = 0, cz = 0, best = 0, ax = 1, az = 0;
  for (let i = 0; i < gw.pts.length; i++) {
    const p = gw.pts[i], q = gw.pts[(i + 1) % gw.pts.length];
    cx += p[0]; cz += p[1];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > best) { best = l; ax = (q[0] - p[0]) / l; az = (q[1] - p[1]) / l; }
  }
  cx /= gw.pts.length; cz /= gw.pts.length;
  const info: PlazaInfo = { x: cx, z: cz, ax, az, walls: [] };
  const R = 140, IN = 0.12, W = 0.5, TOP = 0.82;
  const ca = ATLAS.concrete[0], cb = ATLAS.concrete[2];
  const emit = (run: Vec2[]) => {
    // which side is land?
    const m = Math.floor((run.length - 1) / 2), a = run[m], b = run[m + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const lx = (b[1] - a[1]) / l, lz = -(b[0] - a[0]) / l;
    const sign = city.isLandExact((a[0] + b[0]) / 2 + lx * 1.5, (a[1] + b[1]) / 2 + lz * 1.5) ? 1 : -1;
    const outer = offsetPolyline(run, sign * IN), inner = offsetPolyline(run, sign * (IN + W));
    let u = 0, piece: Vec2[] = [];
    const flush = () => { if (piece.length >= 2) info.walls.push(piece); piece = []; };
    for (let i = 1; i < run.length; i++) {
      const o0 = outer[i - 1], o1 = outer[i], i0 = inner[i - 1], i1 = inner[i];
      const len = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]);
      const mx = (i0[0] + i1[0]) / 2, mz = (i0[1] + i1[1]) / 2;
      // not across a road mouth, a footpath or a building that stands on the water's edge
      if (len < 0.05 || net.clear(mx, mz) < 3.4 || city.buildingAt(mx, mz) || !city.isLandExact(mx, mz)) { flush(); u += len; continue; }
      const dx = (o1[0] - o0[0]) / len, dz = (o1[1] - o0[1]) / len;
      const nx = sign * dz, nz = -sign * dx; // towards the land
      surf.at(mx, mz);
      // pale dressed stone (the light concrete column of the props atlas; v runs along the wall)
      const v0 = u / 3.2, v1 = (u + len) / 3.2;
      surf.face(S.ATLAS, 0, 1, 0, i0[0], TOP, i0[1], ca, v0, i1[0], TOP, i1[1], ca, v1, o1[0], TOP, o1[1], cb, v1, o0[0], TOP, o0[1], cb, v0);
      surf.face(S.ATLAS, nx, 0, nz, i0[0], -0.05, i0[1], ca, v0, i1[0], -0.05, i1[1], ca, v1, i1[0], TOP, i1[1], cb, v1, i0[0], TOP, i0[1], cb, v0);
      surf.face(S.ATLAS, -nx, 0, -nz, o0[0], -2.4, o0[1], ca, v0, o1[0], -2.4, o1[1], ca, v1, o1[0], TOP, o1[1], cb, v1, o0[0], TOP, o0[1], cb, v0);
      if (!piece.length) {
        surf.wall(S.ATLAS, i0[0], i0[1], o0[0], o0[1], -0.05, TOP, -dx, -dz, ca, cb, 0, 0.25);
        piece.push(i0);
      }
      piece.push(i1);
      collision.addSegment(i0[0], i0[1], i1[0], i1[1], 'wall');
      // close the end of a piece that stops here
      const last = i === run.length - 1;
      const nmx = last ? 0 : (inner[i][0] + inner[i + 1][0]) / 2, nmz = last ? 0 : (inner[i][1] + inner[i + 1][1]) / 2;
      if (last || net.clear(nmx, nmz) < 3.4 || city.buildingAt(nmx, nmz) || !city.isLandExact(nmx, nmz)) surf.wall(S.ATLAS, i1[0], i1[1], o1[0], o1[1], -0.05, TOP, dx, dz, ca, cb, 0, 0.25);
      u += len;
    }
    flush();
  };
  let run: Vec2[] = [];
  for (const p of coast) {
    if (Math.hypot(p[0] - cx, p[1] - cz) <= R && city.inBounds(p[0], p[1], 2)) run.push(p);
    else { if (run.length >= 2) emit(run); run = []; }
  }
  if (run.length >= 2) emit(run);
  return info;
}

// ---------------------------------------------------------------------------------------------- railway

export function buildRailway(ctx: GameContext, surf: SurfBatch): void {
  const { city } = ctx;
  const BED = 3.4, GAUGE = 1.676, RAIL_W = 0.075, RAIL_H = 0.16;
  const yBed = 0.05, yRail = yBed + RAIL_H;
  const r = ATLAS.rail;
  let ri = 0;
  for (const rail of city.data.rails) {
    const pts = rail.pts, n = pts.length;
    if (n < 2) continue;
    const y0 = yBed + (ri++ % 5) * 0.004; // stagger crossing tracks a few mm so they do not fight
    const nx = new Float32Array(n), nz = new Float32Array(n), cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      nx[i] = dz / l; nz[i] = -dx / l;
      if (i > 0) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i];
      if (!city.inBounds((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -60)) continue;
      const v0 = cum[i - 1] / 2.6, v1 = cum[i] / 2.6;
      surf.at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const hb = BED / 2;
      surf.face(S.TRACK, 0, 1, 0,
        a[0] + nx[i - 1] * hb, y0, a[1] + nz[i - 1] * hb, 0.03, v0,
        a[0] - nx[i - 1] * hb, y0, a[1] - nz[i - 1] * hb, 0.97, v0,
        b[0] - nx[i] * hb, y0, b[1] - nz[i] * hb, 0.97, v1,
        b[0] + nx[i] * hb, y0, b[1] + nz[i] * hb, 0.03, v1);
      for (const s of [-1, 1]) {
        const c = (s * GAUGE) / 2, h = RAIL_W / 2;
        const ax0 = a[0] + nx[i - 1] * (c - h), az0 = a[1] + nz[i - 1] * (c - h), ax1 = a[0] + nx[i - 1] * (c + h), az1 = a[1] + nz[i - 1] * (c + h);
        const bx0 = b[0] + nx[i] * (c - h), bz0 = b[1] + nz[i] * (c - h), bx1 = b[0] + nx[i] * (c + h), bz1 = b[1] + nz[i] * (c + h);
        const um = r[0] + (r[2] - r[0]) * 0.75;
        surf.face(S.METAL, 0, 1, 0, ax0, yRail, az0, um, v0, ax1, yRail, az1, r[2], v0, bx1, yRail, bz1, r[2], v1, bx0, yRail, bz0, um, v1);
        surf.face(S.ATLAS, -nx[i], 0, -nz[i], ax0, y0, az0, r[0], v0, bx0, y0, bz0, r[0], v1, bx0, yRail, bz0, um, v1, ax0, yRail, az0, um, v0);
        surf.face(S.ATLAS, nx[i], 0, nz[i], ax1, y0, az1, r[0], v0, bx1, y0, bz1, r[0], v1, bx1, yRail, bz1, um, v1, ax1, yRail, az1, um, v0);
      }
    }
  }
}

export type { Corner };
