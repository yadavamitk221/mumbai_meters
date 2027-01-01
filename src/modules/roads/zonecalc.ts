// Pure computation behind zones.ts (no three.js, no DOM) so that it can run in a worker.
import type { Vec2 } from '../../core/types';

const RES = 2;
const MARGIN = 40;
/** coarse grid used for district character (lawn allowed, worn ground) */
const COARSE = 16;

export interface ZoneInput {
  halfX: number; halfZ: number;
  land: Vec2[];
  /** parks, maidans, railway land: drawn by somebody else */
  areas: Vec2[][];
  rails: Vec2[][];
  /** fat lines x0 z0 x1 z1 that cover the Marine Drive promenade */
  prom: number[];
  /** rounded centre lines; w = carriageway plus both footpaths */
  roads: { w: number; x: Float32Array; z: Float32Array }[];
  buildings: { pts: Vec2[]; zone: string; landmark: string }[];
}

export interface ZoneOutput {
  data: Uint8Array;
  W: number; H: number; x0: number; z0: number; res: number;
  plaza: { found: boolean; x: number; z: number; cos: number; sin: number };
  grid: { cos: number; sin: number };
  timing: string;
}

const FREE = 0, ROAD = 1, BLD = 2, AREA = 3, SEA = 4;

export function computeZones(city: ZoneInput): ZoneOutput {
  const x0 = -city.halfX - MARGIN, z0 = -city.halfZ - MARGIN;
  const W = Math.ceil((city.halfX * 2 + MARGIN * 2) / RES), H = Math.ceil((city.halfZ * 2 + MARGIN * 2) / RES);
  const N = W * H;
  const TT: string[] = []; let tt = performance.now(); const lap = (n: string) => { const t = performance.now(); TT.push(`${n} ${Math.round(t - tt)}`); tt = t; };

  // ---- rasterise (cell centres; no canvas, so this runs anywhere): sea, free land, parks / railway, roads with
  // their footpaths, buildings
  const cls = new Uint8Array(N).fill(SEA);
  const xs: number[] = [];
  const fill = (pts: Vec2[], v: number, only = -1) => {
    const n = pts.length;
    if (n < 3) return;
    let zmin = Infinity, zmax = -Infinity;
    for (let i = 0; i < n; i++) { const z = pts[i][1]; if (z < zmin) zmin = z; if (z > zmax) zmax = z; }
    const j0 = Math.max(0, Math.ceil((zmin - z0) / RES - 0.5)), j1 = Math.min(H - 1, Math.floor((zmax - z0) / RES - 0.5));
    for (let j = j0; j <= j1; j++) {
      const z = z0 + (j + 0.5) * RES;
      xs.length = 0;
      for (let i = 0, k = n - 1; i < n; k = i++) {
        const az = pts[i][1], bz = pts[k][1];
        if ((az > z) !== (bz > z)) xs.push(pts[i][0] + ((z - az) / (bz - az)) * (pts[k][0] - pts[i][0]));
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p - q);
      const row = j * W;
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q] - x0) / RES - 0.5)), i1 = Math.min(W - 1, Math.floor((xs[q + 1] - x0) / RES - 0.5));
        if (only < 0) for (let i = i0; i <= i1; i++) cls[row + i] = v;
        else for (let i = i0; i <= i1; i++) if (cls[row + i] === only) cls[row + i] = v;
      }
    }
  };
  const line = (ax: number, az: number, bx: number, bz: number, hw: number, v: number) => {
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - x0) / RES)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + hw - x0) / RES));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - hw - z0) / RES)), j1 = Math.min(H - 1, Math.ceil((Math.max(az, bz) + hw - z0) / RES));
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz, h2 = hw * hw;
    for (let j = j0; j <= j1; j++) {
      const z = z0 + (j + 0.5) * RES, row = j * W;
      for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) * RES;
        let t = l2 > 0 ? ((x - ax) * vx + (z - az) * vz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = ax + vx * t - x, dz = az + vz * t - z;
        if (dx * dx + dz * dz <= h2 && cls[row + i] !== SEA) cls[row + i] = v;
      }
    }
  };
  fill(city.land, FREE);
  for (const a of city.areas) fill(a, AREA, FREE);
  for (const r of city.rails) for (let i = 1; i < r.length; i++) line(r[i - 1][0], r[i - 1][1], r[i][0], r[i][1], 2.4, AREA);
  // the Marine Drive promenade is paved by surfaces.ts
  for (let i = 0; i < city.prom.length; i += 4) line(city.prom[i], city.prom[i + 1], city.prom[i + 2], city.prom[i + 3], 3, AREA);
  for (const r of city.roads) {
    const hw = r.w / 2 + RES * 0.35;
    for (let i = 1; i < r.x.length; i++) line(r.x[i - 1], r.z[i - 1], r.x[i], r.z[i], hw, ROAD);
  }
  for (const b of city.buildings) fill(b.pts, BLD);
  lap('raster');
  // nothing of ours beyond the playable box: the land goes on, but that is the backdrop's ground
  {
    const m = Math.round(MARGIN / RES);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (i >= m && i < W - m && j >= m && j < H - m) { i = W - m - 1; continue; }
      if (cls[j * W + i] === FREE) cls[j * W + i] = AREA;
    }
  }
  // a rim of "sea" round the raster, so nothing below has to test for the border
  for (let i = 0; i < W; i++) { cls[i] = SEA; cls[N - 1 - i] = SEA; }
  for (let j = 0; j < H; j++) { cls[j * W] = SEA; cls[j * W + W - 1] = SEA; }

  // ---- distance to the nearest obstacle (two-pass chamfer), in metres
  const dist = new Float32Array(N);
  const D1 = RES, D2 = RES * Math.SQRT2, FAR = 1e6;
  for (let i = 0; i < N; i++) dist[i] = cls[i] === FREE ? FAR : 0;
  for (let j = 0; j < H; j++) {
    const row = j * W;
    for (let i = 0; i < W; i++) {
      const k = row + i;
      let d = dist[k];
      if (d === 0) continue;
      if (i > 0) d = Math.min(d, dist[k - 1] + D1);
      if (j > 0) {
        d = Math.min(d, dist[k - W] + D1);
        if (i > 0) d = Math.min(d, dist[k - W - 1] + D2);
        if (i < W - 1) d = Math.min(d, dist[k - W + 1] + D2);
      }
      dist[k] = d;
    }
  }
  for (let j = H - 1; j >= 0; j--) {
    const row = j * W;
    for (let i = W - 1; i >= 0; i--) {
      const k = row + i;
      let d = dist[k];
      if (d === 0) continue;
      if (i < W - 1) d = Math.min(d, dist[k + 1] + D1);
      if (j < H - 1) {
        d = Math.min(d, dist[k + W] + D1);
        if (i < W - 1) d = Math.min(d, dist[k + W + 1] + D2);
        if (i > 0) d = Math.min(d, dist[k + W - 1] + D2);
      }
      dist[k] = d > 64 ? 64 : d;
    }
  }

  lap('dist');
  // ---- connected pieces of free ground. A piece that touches no building and no shore is a traffic island.
  const label = new Int32Array(N);
  const stack = new Int32Array(N);
  const island: boolean[] = [false];
  let nLabel = 0;
  for (let s = 0; s < N; s++) {
    if (cls[s] !== FREE || label[s]) continue;
    const id = ++nLabel;
    let sp = 0, count = 0, bld = 0, sea = 0, maxD = 0;
    stack[sp++] = s; label[s] = id;
    while (sp > 0) {
      const k = stack[--sp];
      count++;
      if (dist[k] > maxD) maxD = dist[k];
      for (let q = 0; q < 4; q++) {
        const n = q === 0 ? k - 1 : q === 1 ? k + 1 : q === 2 ? k - W : k + W;
        const c = cls[n];
        if (c === FREE) { if (!label[n]) { label[n] = id; stack[sp++] = n; } }
        else if (c === BLD) bld++;
        else if (c === SEA) sea++;
      }
    }
    const m2 = count * RES * RES;
    island.push(bld === 0 && sea === 0 && m2 > 40 && m2 < 12000 && maxD >= 4);
  }

  lap('flood');
  // ---- district character on a coarse grid: where lawns belong, where the ground is worn yard concrete
  const cw = Math.ceil((W * RES) / COARSE) + 1, ch = Math.ceil((H * RES) / COARSE) + 1;
  let allow = new Float32Array(cw * ch), worn = new Float32Array(cw * ch);
  const wsum = new Float32Array(cw * ch);
  const ALLOW: Record<string, number> = { civic: 1, fort: 1, seafront: 1, nariman: 1, cuffe: 1, colaba: 0.7, bazaar: 0, docks: 0 };
  const WORN: Record<string, number> = { civic: 0, fort: 0.05, seafront: 0, nariman: 0, cuffe: 0.1, colaba: 0.3, bazaar: 0.55, docks: 1 };
  for (const b of city.buildings) {
    let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const p of b.pts) { bx0 = Math.min(bx0, p[0]); bz0 = Math.min(bz0, p[1]); bx1 = Math.max(bx1, p[0]); bz1 = Math.max(bz1, p[1]); }
    const i0 = Math.max(0, Math.floor((bx0 - x0) / COARSE)), i1 = Math.min(cw - 1, Math.floor((bx1 - x0) / COARSE));
    const j0 = Math.max(0, Math.floor((bz0 - z0) / COARSE)), j1 = Math.min(ch - 1, Math.floor((bz1 - z0) / COARSE));
    const al = ALLOW[b.zone] ?? 0.5, wo = WORN[b.zone] ?? 0.3;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * cw + i; allow[k] += al; worn[k] += wo; wsum[k] += 1; }
  }
  for (let k = 0; k < allow.length; k++) if (wsum[k] > 0) { allow[k] /= wsum[k]; worn[k] /= wsum[k]; wsum[k] = 1; }
  // fill the cells that have no building from their neighbours (two sweeps, like the distance transform)
  for (let pass = 0; pass < 2; pass++) {
    for (let jj = 0; jj < ch; jj++) for (let ii = 0; ii < cw; ii++) {
      const i = pass ? cw - 1 - ii : ii, j = pass ? ch - 1 - jj : jj, k = j * cw + i;
      if (wsum[k] > 0) continue;
      const kx = pass ? k + 1 : k - 1, kz = pass ? k + cw : k - cw;
      const hx = (pass ? i < cw - 1 : i > 0) && wsum[kx] > 0, hz = (pass ? j < ch - 1 : j > 0) && wsum[kz] > 0;
      if (hx && hz) { allow[k] = (allow[kx] + allow[kz]) / 2; worn[k] = (worn[kx] + worn[kz]) / 2; wsum[k] = 1; }
      else if (hx) { allow[k] = allow[kx]; worn[k] = worn[kx]; wsum[k] = 1; }
      else if (hz) { allow[k] = allow[kz]; worn[k] = worn[kz]; wsum[k] = 1; }
    }
  }
  // the grounds of the big landmarks are kept gardens, whatever the district; stations and the Gateway have paved forecourts
  const PAVED = new Set(['gateway', 'csmt', 'churchgate']), STREET = new Set(['regal', 'leopold', 'bse']);
  const stamp = (x: number, z: number, r: number, al: number, wo: number) => {
    const i0 = Math.max(0, Math.floor((x - r - x0) / COARSE)), i1 = Math.min(cw - 1, Math.ceil((x + r - x0) / COARSE));
    const j0 = Math.max(0, Math.floor((z - r - z0) / COARSE)), j1 = Math.min(ch - 1, Math.ceil((z + r - z0) / COARSE));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (Math.hypot(x0 + i * COARSE - x, z0 + j * COARSE - z) > r) continue;
      allow[j * cw + i] = al; worn[j * cw + i] = wo;
    }
  };
  for (const b of city.buildings) {
    if (!b.landmark) continue;
    let cx = 0, cz = 0;
    for (const p of b.pts) { cx += p[0]; cz += p[1]; }
    cx /= b.pts.length; cz /= b.pts.length;
    let r = 0;
    for (const p of b.pts) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cz));
    if (STREET.has(b.landmark)) continue;
    const paved = PAVED.has(b.landmark);
    stamp(cx, cz, r + 56, paved ? 0 : 1, paved ? 0.1 : 0);
  }
  const blur = (src: Float32Array) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      let s = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= cw || jj >= ch) continue;
        s += src[jj * cw + ii]; n++;
      }
      out[j * cw + i] = s / n;
    }
    return out;
  };
  allow = blur(blur(allow)); worn = blur(blur(worn));

  lap('coarse');
  // ---- the Gateway of India square: the free ground that can be walked to from the monument
  const plazaMask = new Uint8Array(N);
  const plaza = { found: false, x: 0, z: 0, cos: 1, sin: 0 };
  const gw = city.buildings.find((b) => b.landmark === 'gateway');
  if (gw) {
    let cx = 0, cz = 0;
    for (const p of gw.pts) { cx += p[0]; cz += p[1]; }
    cx /= gw.pts.length; cz /= gw.pts.length;
    // paving runs along the longest wall of the monument
    let best = 0, ang = 0;
    for (let i = 0; i < gw.pts.length; i++) {
      const p = gw.pts[i], q = gw.pts[(i + 1) % gw.pts.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l > best) { best = l; ang = Math.atan2(q[1] - p[1], q[0] - p[0]); }
    }
    plaza.found = true; plaza.x = cx; plaza.z = cz; plaza.cos = Math.cos(ang); plaza.sin = Math.sin(ang);
    // breadth-first over free cells, limited by the distance walked
    const REACH = 190;
    const walked = new Float32Array(N).fill(FAR);
    let head = 0, tail = 0;
    const ci = Math.floor((cx - x0) / RES), cj = Math.floor((cz - z0) / RES), rr = Math.ceil(34 / RES);
    for (let j = Math.max(1, cj - rr); j <= Math.min(H - 2, cj + rr); j++) for (let i = Math.max(1, ci - rr); i <= Math.min(W - 2, ci + rr); i++) {
      const k = j * W + i;
      if (cls[k] !== FREE || Math.hypot(i - ci, j - cj) > rr) continue;
      walked[k] = Math.hypot(i - ci, j - cj) * RES; stack[tail++] = k;
    }
    while (head < tail) {
      const k = stack[head++];
      const d = walked[k] + RES;
      plazaMask[k] = 1;
      if (d > REACH) continue;
      for (let q = 0; q < 4; q++) {
        const n = q === 0 ? k - 1 : q === 1 ? k + 1 : q === 2 ? k - W : k + W;
        if (cls[n] === FREE && walked[n] > d) { if (walked[n] === FAR) stack[tail++] = n; walked[n] = d; }
      }
    }
    // spread two texels under the neighbouring kerbs and walls so the filtered edge never shows ordinary paving
    for (let it = 0; it < 2; it++) {
      const add: number[] = [];
      const i0 = Math.max(1, ci - 120), i1 = Math.min(W - 2, ci + 120), j0 = Math.max(1, cj - 120), j1 = Math.min(H - 2, cj + 120);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * W + i;
        if (plazaMask[k] || cls[k] === FREE) continue;
        if (plazaMask[k - 1] || plazaMask[k + 1] || plazaMask[k - W] || plazaMask[k + W] || plazaMask[k - W - 1] || plazaMask[k - W + 1] || plazaMask[k + W - 1] || plazaMask[k + W + 1]) add.push(k);
      }
      for (const k of add) plazaMask[k] = 1;
    }
  }

  lap('plaza');
  // ---- smooth the distance: the raster is coarse, and lawn edges should be gentle curves without its steps
  const smooth = new Float32Array(N);
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i;
    if (cls[k] !== FREE) continue;
    smooth[k] = (dist[k] * 4 + (dist[k - 1] + dist[k + 1] + dist[k - W] + dist[k + W]) * 2 + dist[k - W - 1] + dist[k - W + 1] + dist[k + W - 1] + dist[k + W + 1]) / 16;
  }
  lap('smooth');
  // ---- pack
  const data = new Uint8Array(N * 4);
  const inv = RES / COARSE;
  const colI = new Int32Array(W), colT = new Float32Array(W);
  for (let i = 0; i < W; i++) { const fx = (i + 0.5) * inv; colI[i] = Math.min(cw - 2, Math.floor(fx)); colT[i] = fx - colI[i]; }
  for (let j = 1; j < H - 1; j++) {
    const fy = (j + 0.5) * inv, jy = Math.min(ch - 2, Math.floor(fy)), ty = fy - jy;
    for (let i = 1; i < W - 1; i++) {
      const k = j * W + i, o = k * 4;
      const c = cls[k];
      if (c === SEA) continue;
      const tx = colT[i], c0 = jy * cw + colI[i], c1 = c0 + cw;
      data[o + 1] = plazaMask[k] ? 255 : 0;
      data[o + 2] = ((worn[c0] * (1 - tx) + worn[c0 + 1] * tx) * (1 - ty) + (worn[c1] * (1 - tx) + worn[c1 + 1] * tx) * ty) * 255;
      if (c !== FREE) continue;
      const d = (smooth[k] * 4 + (smooth[k - 1] + smooth[k + 1] + smooth[k - W] + smooth[k + W]) * 2 + smooth[k - W - 1] + smooth[k - W + 1] + smooth[k + W - 1] + smooth[k + W + 1]) / 16;
      let f: number;
      if (plazaMask[k]) f = -16;
      else if (island[label[k]]) f = d - 2.6;
      else if (d < 6.5) f = d - 6.5;
      else {
        const al = (allow[c0] * (1 - tx) + allow[c0 + 1] * tx) * (1 - ty) + (allow[c1] * (1 - tx) + allow[c1 + 1] * tx) * ty;
        f = d - 6.5 - 40 * (1 - Math.min(1, al * 1.25));
      }
      const fv = 128 + f * 8;
      data[o] = fv < 0 ? 0 : fv > 255 ? 255 : fv;
      data[o + 3] = d >= 20 ? 255 : d * 12.75;
    }
  }

  lap('pack');
  // ordinary paving is laid square to the commonest wall direction of the city
  const hist = new Float32Array(90);
  for (const b of city.buildings) for (let i = 0; i < b.pts.length; i++) {
    const p = b.pts[i], q = b.pts[(i + 1) % b.pts.length];
    const a = ((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI % 90 + 90) % 90;
    hist[Math.floor(a) % 90] += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  let bi = 0, bv = -1;
  for (let i = 0; i < 90; i++) { const v = hist[i] + 0.6 * (hist[(i + 1) % 90] + hist[(i + 89) % 90]); if (v > bv) { bv = v; bi = i; } }
  const ga = ((bi + 0.5) * Math.PI) / 180;

  return { data, W, H, x0, z0, res: RES, plaza, grid: { cos: Math.cos(ga), sin: Math.sin(ga) }, timing: TT.join(', ') };
}
