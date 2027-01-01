// Stadiums: every building footprint with kind === 'stadium'.
//  - Wankhede (one footprint that also covers the field): a two-tier bowl swept between the cricket field and the
//    footprint, white cantilever roof ring, four lattice floodlight towers.
//  - Brabourne: the older concrete stands (C-shaped footprint) with a flat cantilever roof, and the Art Deco
//    clubhouse pavilion on the east side.
//  - the hockey stadium's single roofed stand.
// The playing fields themselves are drawn by the nature module.
import type { Building, Vec2 } from '../../core/types';
import type { Lm } from './common';
import { PAL, ROOF } from './common';
import { frameOf, stone, grid, seats, glow, metal, insetRing, ringArea } from './kit';
import type { Builder, Paint } from './kit';

interface Pt { r: number; y: number }
interface Seg { paint: Paint; mode: 'seat' | 'wall' | 'flat'; cap?: boolean }
interface Profile { pts: Pt[]; segs: Seg[] }
type ProfileFn = (rIn: number, rOut: number, i: number) => Profile | null;
interface Span { rIn: number; rOut: number }

/** Distances along the ray from (cx, cz) at angle th to every crossing of the ring, ascending. */
function rayHits(cx: number, cz: number, th: number, ring: Vec2[]): number[] {
  const dx = Math.cos(th), dz = Math.sin(th), out: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c = ring[(i + 1) % ring.length];
    const ex = c[0] - a[0], ez = c[1] - a[1];
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - cx) * ez - (a[1] - cz) * ex) / den;
    const u = ((a[0] - cx) * dz - (a[1] - cz) * dx) / den;
    if (t > 0 && u >= 0 && u < 1) out.push(t);
  }
  return out.sort((p, q) => p - q);
}

/** Sweeps a radial cross-section round (cx, cz). spans[i] = null leaves a gap at thetas[i]. */
function sweep(b: Builder, cx: number, cz: number, thetas: number[], spans: (Span | null)[], fn: ProfileFn, closed: boolean, capPaint: Paint): void {
  const n = thetas.length;
  const profs: (Profile | null)[] = spans.map((s, i) => (s ? fn(s.rIn, s.rOut, i) : null));
  const P = (i: number, k: number): number[] => { const p = profs[i]!.pts[k]; return [cx + Math.cos(thetas[i]) * p.r, p.y, cz + Math.sin(thetas[i]) * p.r]; };
  let u = 0;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    const pi = profs[i], pj = profs[j];
    const ri = spans[i] ? (spans[i]!.rIn + spans[i]!.rOut) / 2 : 0;
    let dth = thetas[j] - thetas[i];
    if (dth < 0) dth += Math.PI * 2;
    const du = ri * dth;
    if (pi && pj) {
      for (let k = 0; k < pi.segs.length; k++) {
        const s = pi.segs[k];
        const a0 = pi.pts[k], a1 = pi.pts[k + 1], b0 = pj.pts[k], b1 = pj.pts[k + 1];
        let va0: number, va1: number, vb0: number, vb1: number;
        if (s.mode === 'seat') { va0 = 0; vb0 = 0; va1 = Math.hypot(a1.r - a0.r, a1.y - a0.y); vb1 = Math.hypot(b1.r - b0.r, b1.y - b0.y); }
        else if (s.mode === 'wall') { va0 = a0.y; va1 = a1.y; vb0 = b0.y; vb1 = b1.y; }
        else { va0 = a0.r; va1 = a1.r; vb0 = b0.r; vb1 = b1.r; }
        if (Math.abs(a1.r - a0.r) + Math.abs(a1.y - a0.y) < 1e-4 && Math.abs(b1.r - b0.r) + Math.abs(b1.y - b0.y) < 1e-4) continue;
        b.quad(P(i, k), P(j, k), P(j, k + 1), P(i, k + 1), s.paint, [u, va0, u + du, vb0, u + du, vb1, u, va1]);
      }
    }
    // end caps where a run of stand starts or stops
    const prev = closed ? profs[(i + n - 1) % n] : i > 0 ? profs[i - 1] : null;
    const capAt = (idx: number) => {
      const p = profs[idx]!;
      for (let k = 0; k < p.segs.length; k++) {
        if (!p.segs[k].cap) continue;
        const a = P(idx, k), c = P(idx, k + 1);
        const a0 = [a[0], 0, a[2]], c0 = [c[0], 0, c[2]];
        b.quad(a0, c0, c, a, capPaint); b.quad(c0, a0, a, c, capPaint);
      }
    };
    if (pi && !prev) capAt(i);
    if (pi && !pj) capAt(i);
    if (!closed && i === last - 1 && pj) capAt(j);
    u += du;
  }
}

/** Rectangular tube between two points (lattice members). */
function beam(b: Builder, a: number[], c: number[], t: number, p: Paint): void {
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  const d = [dx / l, dy / l, dz / l];
  const ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let ux = d[1] * ref[2] - d[2] * ref[1], uy = d[2] * ref[0] - d[0] * ref[2], uz = d[0] * ref[1] - d[1] * ref[0];
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = d[1] * uz - d[2] * uy, vy = d[2] * ux - d[0] * uz, vz = d[0] * uy - d[1] * ux;
  const h = t / 2;
  const corner = (o: number[], su: number, sv: number) => [o[0] + (ux * su + vx * sv) * h, o[1] + (uy * su + vy * sv) * h, o[2] + (uz * su + vz * sv) * h];
  const sg: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let i = 0; i < 4; i++) {
    const s0 = sg[i], s1 = sg[(i + 1) % 4];
    b.quad(corner(a, s0[0], s0[1]), corner(a, s1[0], s1[1]), corner(c, s1[0], s1[1]), corner(c, s0[0], s0[1]), p);
  }
}

/** Lattice floodlight tower at the current origin, lamp bank facing local +Z. */
function floodTower(b: Builder, h: number, steel: Paint, lamp: Paint, frame: Paint): void {
  const hb = 2.6, ht = 1.0, levels = 8;
  const at = (lv: number, sx: number, sz: number): number[] => { const t = lv / levels, w = hb + (ht - hb) * t; return [sx * w, t * h, sz * w]; };
  const cs: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (const c of cs) beam(b, at(0, c[0], c[1]), at(levels, c[0], c[1]), 0.34, steel);
  for (let lv = 0; lv < levels; lv++)
    for (let i = 0; i < 4; i++) {
      const c0 = cs[i], c1 = cs[(i + 1) % 4];
      if (lv > 0) beam(b, at(lv, c0[0], c0[1]), at(lv, c1[0], c1[1]), 0.16, steel);
      if ((lv + i) % 2 === 0) beam(b, at(lv, c0[0], c0[1]), at(lv + 1, c1[0], c1[1]), 0.14, steel);
      else beam(b, at(lv, c1[0], c1[1]), at(lv + 1, c0[0], c0[1]), 0.14, steel);
    }
  // concrete footing
  b.box(0, 0, 0, hb * 2 + 1.4, 1.0, hb * 2 + 1.4, stone(PAL.concrete, { weather: 0.8 }));
  // head: service platform and the tilted lamp bank
  b.box(0, h, 0, 3.6, 0.25, 3.6, frame, true);
  b.push().move(0, h + 0.4, 1.0).tilt(0.32);
  const BW = 10, BH = 7.4;
  b.box(0, 0, -0.25, BW, BH, 0.5, frame, true);
  const cols = 8, rows = 6;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) b.pane(-BW / 2 + 0.35 + c * ((BW - 0.7) / cols) + 0.1, 0.3 + r * ((BH - 0.6) / rows) + 0.1, (BW - 0.7) / cols - 0.2, (BH - 0.6) / rows - 0.2, 0.02, lamp);
  b.pop();
  beam(b, [0, h - 4, -0.9], [0, h + 5.5, -1.6], 0.22, steel);
}

const CONC = stone(PAL.concrete, { weather: 0.85, rough: 0.92 });
const CONC_D = stone(PAL.concreteDark, { weather: 0.9 });

function centroidOf(pts: Vec2[]): Vec2 {
  // area-weighted centroid
  let a = 0, x = 0, z = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; const c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; z += (p[1] + q[1]) * c; }
  return [x / (3 * a), z / (3 * a)];
}

// ------------------------------------------------------------------------------------------------ Wankhede

function wankhede(lm: Lm, bd: Building): void {
  const city = lm.city;
  const pitch = city.areas.filter((a) => a.kind === 'pitch' && a.sport === 'cricket').sort((p, q) => Math.hypot(p.c[0] - bd.c[0], p.c[1] - bd.c[1]) - Math.hypot(q.c[0] - bd.c[0], q.c[1] - bd.c[1]))[0];
  const inner: Vec2[] | null = pitch && Math.hypot(pitch.c[0] - bd.c[0], pitch.c[1] - bd.c[1]) < 80 ? pitch.pts : null;
  const [cx, cz] = inner ? centroidOf(inner) : centroidOf(bd.pts);
  const b = lm.builder('wankhede');

  const SEAT = seats(0x2f5f9c, 0xc47a34);
  const SEAT_U = seats(0x2a5590, 0x8a9bb0);
  const BOARD = stone(0x26364d, { weather: 0.3, rough: 0.6 });
  const BOX = grid(0xd9d6cc, 3.2, 3.2, 0.82, 0.6, 1);
  const SHELL = grid(0xc6c2b5, 6.2, 5.2, 0.5, 0.5, 0);
  const RIM = stone(0xd8d5cb, { weather: 0.6 });
  const FABRIC = stone(0xe9e8e2, { weather: 0.35, rough: 0.65, ribs: 0 });
  const FABRIC_U = stone(0xcfcdc4, { weather: 0.3, rough: 0.8 });
  const STEEL = metal(0xb9bcbd, 0.5, 0.5);
  const FASCIA = stone(0x2b4f86, { weather: 0.4, rough: 0.7 });
  const GATES = grid(0x8f8c82, 6.2, 4.8, 0.62, 0.78, 0);

  const N = 120;
  const thetas: number[] = [], spans: (Span | null)[] = [];
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    thetas.push(th);
    const outs = rayHits(cx, cz, th, bd.pts);
    const ins = inner ? rayHits(cx, cz, th, inner) : [];
    const rIn = (ins.length ? ins[ins.length - 1] : 62) + 2.2;
    const rOut = outs.find((t) => t > rIn - 2) ?? 0;
    spans.push(rOut - rIn > 7 ? { rIn, rOut } : null);
  }
  const TOP = 22;
  const heights = (rIn: number, rOut: number) => {
    const D = rOut - rIn, a = 0.42 * D;
    const y1 = 1.5, y2 = y1 + a * 0.42;
    const up = D - 1.6 - a;
    const yTop = Math.max(TOP, y2 + 3.2 + up * 0.66);
    const y3 = yTop - up * 0.66;
    return { D, a, y1, y2, y3, yTop };
  };
  const bowl: ProfileFn = (rIn, rOut) => {
    const { a, y1, y2, y3, yTop } = heights(rIn, rOut);
    return {
      pts: [{ r: rIn, y: 0 }, { r: rIn, y: y1 }, { r: rIn + a, y: y2 }, { r: rIn + a, y: y3 }, { r: rOut - 1.6, y: yTop }, { r: rOut - 1.6, y: yTop + 1.3 }, { r: rOut, y: yTop + 1.3 }, { r: rOut, y: yTop - 0.6 }, { r: rOut, y: 5.2 }, { r: rOut + 0.5, y: 4.8 }, { r: rOut + 0.5, y: 0 }],
      segs: [{ paint: BOARD, mode: 'wall' }, { paint: SEAT, mode: 'seat', cap: true }, { paint: BOX, mode: 'wall' }, { paint: SEAT_U, mode: 'seat', cap: true }, { paint: RIM, mode: 'wall' }, { paint: RIM, mode: 'flat', cap: true }, { paint: FASCIA, mode: 'wall' }, { paint: SHELL, mode: 'wall' }, { paint: RIM, mode: 'flat' }, { paint: GATES, mode: 'wall' }],
    };
  };
  sweep(b, cx, cz, thetas, spans, bowl, true, CONC);
  // cantilever roof ring: a thin white canopy tilted up towards the field
  const roof: ProfileFn = (rIn, rOut, i) => {
    const { D, yTop } = heights(rIn, rOut);
    // folded like a tensile canopy: every other rib is a valley
    const fold = i % 2 === 0 ? 0.9 : -0.5;
    const reach = Math.min(0.62 * D, 21), y0 = yTop + 5.2 + fold * 0.6, y1 = yTop + 8.4 + fold;
    return {
      pts: [{ r: rOut - reach, y: y1 }, { r: rOut + 1.8, y: y0 }, { r: rOut + 1.8, y: y0 - 0.45 }, { r: rOut - reach, y: y1 - 0.2 }, { r: rOut - reach, y: y1 }],
      segs: [{ paint: FABRIC, mode: 'flat' }, { paint: RIM, mode: 'wall' }, { paint: FABRIC_U, mode: 'flat' }, { paint: RIM, mode: 'wall' }],
    };
  };
  sweep(b, cx, cz, thetas, spans, roof, true, CONC);
  // roof masts and raking ties every third bay
  for (let i = 0; i < N; i += 3) {
    const s = spans[i];
    if (!s) continue;
    const { D, yTop } = heights(s.rIn, s.rOut);
    const reach = Math.min(0.62 * D, 21);
    const c = Math.cos(thetas[i]), sn = Math.sin(thetas[i]);
    const at = (r: number, y: number) => [cx + c * r, y, cz + sn * r];
    beam(b, at(s.rOut - 0.8, yTop + 1.3), at(s.rOut - 0.8, yTop + 11.5), 0.45, STEEL);
    beam(b, at(s.rOut - 0.8, yTop + 11.5), at(s.rOut - reach * 0.8, yTop + 7.9), 0.16, STEEL);
    beam(b, at(s.rOut - 0.8, yTop + 11.5), at(s.rOut + 1.4, yTop + 5.2), 0.16, STEEL);
    beam(b, at(s.rOut - 0.8, yTop + 2.5), at(s.rOut - reach * 0.55, yTop + 6.6), 0.22, STEEL);
  }
  // four floodlight towers on the diagonals, just inside the outer wall
  const LAMP = glow(0xf4f6ff, 7);
  const FRAME = metal(0x3a3d40, 0.6, 0.4);
  for (let q = 0; q < 4; q++) {
    const th = Math.PI / 4 + (q * Math.PI) / 2;
    const outs = rayHits(cx, cz, th, bd.pts);
    const r = (outs.length ? outs[0] : 95) - 4.2;
    const x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r;
    b.at(x, 0, z, Math.atan2(cx - x, cz - z), () => floodTower(b, 58, STEEL, LAMP, FRAME));
  }
  lm.emit('wankhede', b, null);
  lm.claim([bd.id]);
  lm.entry({ key: 'wankhede', name: 'Wankhede Stadium', x: cx, z: cz, height: 34, radius: Math.max(...bd.pts.map((p) => Math.hypot(p[0] - cx, p[1] - cz))) });
}

// ------------------------------------------------------------------------------------------------ Brabourne

function brabourne(lm: Lm, stand: Building | undefined, pavilion: Building | undefined): void {
  const city = lm.city;
  const ref = stand ?? pavilion!;
  const pitch = city.areas.filter((a) => a.kind === 'pitch' && a.sport === 'cricket').sort((p, q) => Math.hypot(p.c[0] - ref.c[0], p.c[1] - ref.c[1]) - Math.hypot(q.c[0] - ref.c[0], q.c[1] - ref.c[1]))[0];
  const [cx, cz] = pitch ? centroidOf(pitch.pts) : ref.c;
  const b = lm.builder('brabourne');
  const CREAM = stone(0xd6cdb4, { weather: 0.8 });
  const CREAM_L = stone(0xe2dbc6, { weather: 0.6 });

  if (stand) {
    const SEAT = seats(0x47708f, 0xb9a77c);
    const BOARD = stone(0xe8e6de, { weather: 0.5 });
    const MID = grid(0xd6cdb4, 4, 2.6, 0.8, 0.55, 0);
    const SHELL = grid(0xcfc6ad, 4.6, 3.8, 0.45, 0.5, 2);
    const SLAB = stone(0xd9d3c0, { weather: 0.75 });
    const SLAB_U = stone(0xb9b3a2, { weather: 0.5 });
    const N = 144;
    const thetas: number[] = [], spans: (Span | null)[] = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      thetas.push(th);
      const hits = rayHits(cx, cz, th, stand.pts);
      spans.push(hits.length >= 2 && hits[1] - hits[0] > 8 ? { rIn: hits[0], rOut: hits[1] } : null);
    }
    const hts = (rIn: number, rOut: number) => {
      const D = rOut - rIn, a = 0.5 * D, y1 = 1.3, y2 = y1 + a * 0.36, y3 = y2 + 2.6, up = D - 1.2 - a, yTop = y3 + up * 0.55;
      return { D, a, y1, y2, y3, yTop };
    };
    const bowl: ProfileFn = (rIn, rOut) => {
      const { a, y1, y2, y3, yTop } = hts(rIn, rOut);
      return {
        pts: [{ r: rIn, y: 0 }, { r: rIn, y: y1 }, { r: rIn + a, y: y2 }, { r: rIn + a, y: y3 }, { r: rOut - 1.2, y: yTop }, { r: rOut - 1.2, y: yTop + 4.6 }, { r: rOut, y: yTop + 4.6 }, { r: rOut, y: 0 }],
        segs: [{ paint: BOARD, mode: 'wall' }, { paint: SEAT, mode: 'seat', cap: true }, { paint: MID, mode: 'wall' }, { paint: SEAT, mode: 'seat', cap: true }, { paint: CREAM, mode: 'wall' }, { paint: CREAM_L, mode: 'flat', cap: true }, { paint: SHELL, mode: 'wall' }],
      };
    };
    sweep(b, cx, cz, thetas, spans, bowl, true, CREAM);
    // flat concrete cantilever roof with a deep fascia
    const roof: ProfileFn = (rIn, rOut) => {
      const { D, yTop } = hts(rIn, rOut);
      const reach = 0.56 * D, y0 = yTop + 4.6, y1 = yTop + 5.6;
      return {
        pts: [{ r: rOut - reach, y: y1 + 0.5 }, { r: rOut + 0.8, y: y0 + 0.5 }, { r: rOut + 0.8, y: y0 - 0.1 }, { r: rOut - reach, y: y1 - 0.5 }, { r: rOut - reach, y: y1 + 0.5 }],
        segs: [{ paint: SLAB, mode: 'flat' }, { paint: CREAM_L, mode: 'wall' }, { paint: SLAB_U, mode: 'flat' }, { paint: CREAM_L, mode: 'wall' }],
      };
    };
    sweep(b, cx, cz, thetas, spans, roof, true, CREAM);
    // tapering roof ribs at the back
    for (let i = 0; i < N; i += 2) {
      const s = spans[i];
      if (!s) continue;
      const { D, yTop } = hts(s.rIn, s.rOut);
      const c = Math.cos(thetas[i]), sn = Math.sin(thetas[i]);
      const at = (r: number, y: number) => [cx + c * r, y, cz + sn * r];
      beam(b, at(s.rOut - 0.9, yTop + 0.2), at(s.rOut - 0.9, yTop + 4.6), 0.55, CREAM);
      beam(b, at(s.rOut - 1.0, yTop + 4.2), at(s.rOut - 0.53 * D, yTop + 5.0), 0.4, CREAM);
    }
    lm.claim([stand.id]);
  }

  if (pavilion) {
    // Art Deco clubhouse: banded cream block stepping back, rounded-looking fins, flagstaff tower
    const ring = ringArea(pavilion.pts) > 0 ? pavilion.pts : pavilion.pts.slice().reverse();
    const BAND = grid(0xd9d0b6, 3.6, 3.7, 1, 0.42, 0);
    const BAND2 = grid(0xe0d8c0, 3.2, 3.6, 1, 0.5, 0);
    const MAROON = stone(0x7a3b33, { weather: 0.6 });
    b.prism(ring, 0, 11.1, BAND, null);
    b.prism(insetRing(ring, -0.7), 11.1, 0.45, CREAM_L, ROOF);
    b.prism(insetRing(ring, -0.45), 3.55, 0.3, MAROON, null);
    const r2 = insetRing(ring, 4.5);
    b.prism(r2, 11.5, 3.6, BAND2, null);
    b.prism(insetRing(r2, -1.6), 15.1, 0.4, CREAM_L, ROOF);
    b.prism(insetRing(ring, 0.2), 11.55, 1.0, stone(0xd6cdb4, { weather: 0.7, jali: 0.5 }), null);
    // vertical fins and a canopy line along the long street and field fronts
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      if (Math.hypot(c[0] - a[0], c[1] - a[1]) < 24) continue;
      b.wall(a, c, 0, (len) => {
        const nf = Math.max(2, Math.round(len / 7.2));
        for (let k = 0; k <= nf; k++) b.box((k * len) / nf, 0, 0.22, 0.45, 11.5, 0.5, CREAM_L);
        b.box(len / 2, 3.25, 0.7, len, 0.22, 1.4, CREAM_L, true);
      });
    }
    // tiered members' terrace facing the field
    const SEAT = seats(0x8b8f86, 0xb9a77c);
    const fc = frameOf(pavilion.pts, [cx - pavilion.c[0], cz - pavilion.c[1]]);
    // clock / flagstaff tower in the middle of the long side
    const t = fc.toWorld(0, 0);
    b.at(t[0], 0, t[1], fc.h, () => {
      b.box(0, 15.1, 0, 9, 5.2, 9, CREAM);
      b.box(0, 20.3, 0, 9.8, 0.4, 9.8, CREAM_L, true);
      b.box(0, 20.7, 0, 5.5, 2.6, 5.5, CREAM);
      b.box(0, 23.3, 0, 6.1, 0.3, 6.1, CREAM_L, true);
      for (const sx of [-1, 1]) for (const dx of [1.1, 2.2, 3.3]) b.box(sx * dx, 15.1, 4.55, 0.28, 5.2, 0.3, MAROON);
      b.cyl(0, 23.6, 0, 0.09, 0.05, 8, metal(0xd8d8d8, 0.4, 0.6), 6);
      // terrace steps in front of the clubhouse (inside the footprint)
      const zf = fc.maxZ;
      b.quad([-fc.w * 0.32, 0.9, zf + 0.05], [fc.w * 0.32, 0.9, zf + 0.05], [fc.w * 0.32, 3.4, zf - 5.5], [-fc.w * 0.32, 3.4, zf - 5.5], SEAT, [0, 0, fc.w * 0.64, 0, fc.w * 0.64, 6, 0, 6]);
    });
    lm.claim([pavilion.id]);
  }
  lm.emit('brabourne', b, null);
  const all = [...(stand ? stand.pts : []), ...(pavilion ? pavilion.pts : [])];
  lm.entry({ key: 'brabourne', name: 'Brabourne Stadium', x: cx, z: cz, height: 24, radius: Math.max(...all.map((p) => Math.hypot(p[0] - cx, p[1] - cz))) });
}

// ------------------------------------------------------------------------------------------------ small stands

function plainStand(lm: Lm, bd: Building, label: string): void {
  // a single raked tier under a cantilever roof, facing the nearest pitch
  const city = lm.city;
  const pitch = city.areas.filter((a) => a.kind === 'pitch').sort((p, q) => Math.hypot(p.c[0] - bd.c[0], p.c[1] - bd.c[1]) - Math.hypot(q.c[0] - bd.c[0], q.c[1] - bd.c[1]))[0];
  const dir: Vec2 = pitch ? [pitch.c[0] - bd.c[0], pitch.c[1] - bd.c[1]] : [1, 0];
  const f = frameOf(bd.pts, dir);
  const b = lm.builder(label);
  const SEAT = seats(0x2e7a5b, 0xc9c4b0);
  const SHELL = grid(PAL.concrete, 4.4, 3.4, 0.5, 0.45, 0);
  const x0 = f.minX, x1 = f.maxX, z0 = f.minZ, z1 = f.maxZ, w = x1 - x0, d = z1 - z0;
  const yF = 1.2, yB = yF + (d - 1.2) * 0.5;
  b.quad([x0, 0, z1], [x1, 0, z1], [x1, yF, z1], [x0, yF, z1], CONC, [0, 0, w, 0, w, yF, 0, yF]);
  b.quad([x0, yF, z1], [x1, yF, z1], [x1, yB, z0 + 1.2], [x0, yB, z0 + 1.2], SEAT, [0, 0, w, 0, w, Math.hypot(d - 1.2, yB - yF), 0, Math.hypot(d - 1.2, yB - yF)]);
  b.box((x0 + x1) / 2, yB, z0 + 0.6, w, 0.2, 1.2, CONC);
  // back and side walls
  const H = yB + 4.8;
  b.quad([x1, 0, z0], [x0, 0, z0], [x0, H, z0], [x1, H, z0], SHELL, [0, 0, w, 0, w, H, 0, H]);
  for (const s of [-1, 1]) {
    const x = s > 0 ? x1 : x0;
    const pts = [[x, 0, z1], [x, yF, z1], [x, yB, z0 + 1.2], [x, H, z0 + 1.2], [x, H, z0], [x, 0, z0]];
    for (let i = 1; i < pts.length - 1; i++) { b.tri(pts[0], pts[i], pts[i + 1], CONC_D); b.tri(pts[0], pts[i + 1], pts[i], CONC_D); }
  }
  // roof slab on raking frames
  b.quad([x0 - 0.5, H + 1.6, z1 - 1.5], [x1 + 0.5, H + 1.6, z1 - 1.5], [x1 + 0.5, H, z0 - 0.6], [x0 - 0.5, H, z0 - 0.6], stone(0xd2d0c8, { weather: 0.7 }));
  b.quad([x1 + 0.5, H + 1.3, z1 - 1.5], [x0 - 0.5, H + 1.3, z1 - 1.5], [x0 - 0.5, H - 0.3, z0 - 0.6], [x1 + 0.5, H - 0.3, z0 - 0.6], stone(0xaaa79d, { weather: 0.5 }));
  b.quad([x0 - 0.5, H + 1.3, z1 - 1.5], [x1 + 0.5, H + 1.3, z1 - 1.5], [x1 + 0.5, H + 1.6, z1 - 1.5], [x0 - 0.5, H + 1.6, z1 - 1.5], CONC);
  const nf = Math.max(2, Math.round(w / 9));
  for (let i = 0; i <= nf; i++) {
    const x = x0 + 0.4 + (i * (w - 0.8)) / nf;
    beam(b, [x, yB, z0 + 0.7], [x, H - 0.1, z0 + 0.7], 0.4, CONC);
    beam(b, [x, H - 0.25, z0 + 0.7], [x, H + 1.2, z1 - 2.0], 0.3, CONC);
  }
  lm.emit(label, b, f);
  lm.claim([bd.id]);
}

export function buildStadiums(lm: Lm): void {
  const all = lm.city.buildings.filter((b) => b.kind === 'stadium' && !lm.claimed(b.id));
  if (!all.length) return;
  const stadiumAreas = lm.city.areas.filter((a) => a.kind === 'stadium');
  const groundOf = (b: Building): string => {
    let best = '', bd = Infinity;
    for (const a of stadiumAreas) { const d = Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]); if (d < bd) { bd = d; best = a.name; } }
    return best;
  };
  const wank = all.filter((b) => /wankhede/i.test(groundOf(b))).sort((p, q) => q.area - p.area);
  const brab = all.filter((b) => /brabourne/i.test(groundOf(b))).sort((p, q) => q.area - p.area);
  const rest = all.filter((b) => !wank.includes(b) && !brab.includes(b));
  if (wank.length) { wankhede(lm, wank[0]); for (const b of wank.slice(1)) plainStand(lm, b, 'stand-' + b.id); }
  if (brab.length) {
    // the C-shaped band is the public stands, the long block is the clubhouse
    const stand = brab.find((b) => b.pts.length > 12) ?? brab[0];
    const pav = brab.find((b) => b !== stand);
    brabourne(lm, stand, pav);
    for (const b of brab) if (b !== stand && b !== pav) plainStand(lm, b, 'stand-' + b.id);
  }
  for (const b of rest) plainStand(lm, b, 'stand-' + b.id);
}
