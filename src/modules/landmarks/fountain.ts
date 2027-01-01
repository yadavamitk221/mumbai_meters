// Flora Fountain (1864, Hutatma Chowk): ornate white Portland-stone fountain. Not in the OSM data, so it is sited at
// run time on the most open spot of the junction near (379, -188), on a small raised island clear of every carriageway.
// Quatrefoil basin with water, a tiered pedestal with four corner figures and shell basins, the goddess Flora on top.
import type { Lm } from './common';
import { stone, metal, glow } from './kit';
import type { Builder, Paint } from './kit';

/** Draped standing figure, h metres tall, facing local +Z. pose 0 = arms down, 1 = one arm raised, 2 = holding a vessel. */
function figure(b: Builder, x: number, y: number, z: number, h: number, ry: number, p: Paint, pose = 0): void {
  b.push().move(x, y, z).turn(ry);
  b.push().scale(1, 1, 0.72);
  b.lathe(0, 0, 0, [
    [0.2 * h, 0], [0.21 * h, 0.04 * h], [0.17 * h, 0.25 * h], [0.135 * h, 0.47 * h], [0.15 * h, 0.56 * h], [0.115 * h, 0.66 * h],
    [0.15 * h, 0.76 * h], [0.165 * h, 0.81 * h], [0.06 * h, 0.855 * h], [0.05 * h, 0.87 * h],
  ], p, 10);
  b.pop();
  // head with hair bun
  b.lathe(0, 0.86 * h, 0, [[0.04 * h, 0], [0.07 * h, 0.04 * h], [0.075 * h, 0.085 * h], [0.05 * h, 0.125 * h], [0, 0.14 * h]], p, 8);
  b.lathe(0, 0.9 * h, -0.06 * h, [[0, 0], [0.04 * h, 0.03 * h], [0, 0.07 * h]], p, 6);
  // arms
  const arm = (s: number, lift: number, fwd: number, len = 0.32) => {
    b.push().move(s * 0.155 * h, 0.8 * h, 0).roll(s * (Math.PI - lift)).tilt(fwd);
    b.cyl(0, 0, 0, 0.038 * h, 0.03 * h, len * h, p, 6);
    b.pop();
  };
  if (pose === 1) {
    arm(-1, 0.25, 0.2);
    // raised arm goes up and outwards; the posy sits on its end
    b.push().move(0.155 * h, 0.8 * h, 0).roll(-0.64).tilt(-0.15);
    b.cyl(0, 0, 0, 0.038 * h, 0.03 * h, 0.36 * h, p, 6);
    b.pop();
    b.lathe(0.37 * h, 1.06 * h, -0.04 * h, [[0, 0], [0.05 * h, 0.03 * h], [0.07 * h, 0.09 * h], [0, 0.1 * h]], p, 6);
  } else if (pose === 2) {
    arm(-1, 0.75, 0.9, 0.26); arm(1, 0.75, 0.9, 0.26);
    b.lathe(0, 0.58 * h, 0.2 * h, [[0.03 * h, 0], [0.08 * h, 0.05 * h], [0.09 * h, 0.12 * h], [0.05 * h, 0.16 * h], [0, 0.17 * h]], p, 8);
  } else { arm(-1, 0.22, 0.15); arm(1, 0.35, -0.4); }
  // drapery swag across the hip
  b.push().move(0, 0.5 * h, 0.02 * h).roll(0.5).scale(1, 0.35, 0.8);
  b.lathe(0, 0, 0, [[0.14 * h, 0], [0.17 * h, 0.1 * h], [0.14 * h, 0.2 * h]], p, 8);
  b.pop();
  b.pop();
}

/** Pick the spot with the most clear ground around it near (tx, tz). Returns [x, z, clearance]. */
function siteNear(lm: Lm, tx: number, tz: number, search: number, maxR: number): [number, number, number] {
  const city = lm.city;
  const clear = (x: number, z: number): number => {
    let r = 0;
    for (let rr = 2; rr <= maxR; rr += 1) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        if (!city.isFreeGround(px, pz, 1.5)) return r;
      }
      r = rr;
    }
    return r;
  };
  let best: [number, number, number] = [tx, tz, -1], bs = -Infinity;
  for (let dz = -search; dz <= search; dz += 2)
    for (let dx = -search; dx <= search; dx += 2) {
      const x = tx + dx, z = tz + dz;
      if (!city.isFreeGround(x, z, 1.5)) continue;
      const c = clear(x, z);
      const score = c - Math.hypot(dx, dz) * 0.12;
      if (score > bs) { bs = score; best = [x, z, c]; }
    }
  return best;
}

export function buildFountain(lm: Lm): void {
  const [fx, fz, clr] = siteNear(lm, 379, -188, 26, 13);
  if (clr < 4) { console.warn('[landmarks] no room for Flora Fountain'); return; }
  const R = Math.min(8.6, clr - 0.8);        // island radius
  const k = R / 8.6;                          // shrink everything together if the junction is tight
  const b = lm.builder('fountain');
  b.move(fx, 0, fz);
  // the fountain faces south down Mahatma Gandhi Road
  b.scale(1, 1, 1);

  const S = stone(0xe9e5d9, { weather: 0.45, flood: 1, rough: 0.8 });
  const SD = stone(0xcfcabb, { weather: 0.85, flood: 1 });
  const SL = stone(0xecebe3, { weather: 0.35, flood: 1, rough: 0.7 });
  const PAVE = stone(0x9b968a, { weather: 0.8, course: 0.6 });
  const KERB = stone(0x6f6d68, { weather: 0.7 });
  const WATER: Paint = { ...metal(0x3f6f74, 0.06, 0.25), w: [0.05, 0, 0, 0] };
  const IRON = metal(0x202322, 0.55, 0.6);
  const FOAM = stone(0xdfe9ea, { weather: 0, rough: 0.25, flood: 0.8 });

  // ---- island, kerb, railing
  b.cyl(0, 0, 0, R, R, 0.2, KERB, 32, false);
  b.cyl(0, 0.2, 0, R - 0.25, R - 0.25, 0.06, PAVE, 32);
  const rr = R - 0.9;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    b.cyl(Math.sin(a) * rr, 0.26, Math.cos(a) * rr, 0.045, 0.045, 0.95, IRON, 5, false);
    if (i % 4 === 0) b.lathe(Math.sin(a) * rr, 1.21, Math.cos(a) * rr, [[0.045, 0], [0.09, 0.06], [0, 0.18]], IRON, 5);
  }
  b.lathe(0, 0, 0, [[rr - 0.03, 1.08], [rr + 0.03, 1.08], [rr + 0.03, 1.14], [rr - 0.03, 1.14], [rr - 0.03, 1.08]], IRON, 32);
  b.lathe(0, 0, 0, [[rr - 0.02, 0.5], [rr + 0.02, 0.5], [rr + 0.02, 0.54], [rr - 0.02, 0.54], [rr - 0.02, 0.5]], IRON, 32);

  // ---- lobed basin with water
  const BR = 6.0 * k;
  const lobes = { n: 16, amp: 0.05, sharp: 1.6 };
  b.lathe(0, 0.26, 0, [[BR + 0.35, 0], [BR + 0.35, 0.2], [BR + 0.12, 0.32], [BR + 0.05, 0.8], [BR + 0.3, 0.98], [BR + 0.3, 1.16], [BR - 0.25, 1.16], [BR - 0.3, 0.7]], S, 48, lobes);
  b.cyl(0, 0, 0, BR - 0.1, BR - 0.1, 1.02, WATER, 32);
  // lamps on the basin rim
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    b.lathe(Math.sin(a) * (BR + 0.02), 1.42, Math.cos(a) * (BR + 0.02), [[0.06, 0], [0.12, 0.06], [0.12, 0.16], [0, 0.22]], glow(0xffd9a0, 2.5), 8);
  }

  // ---- tier 1: cruciform pedestal rising out of the water
  const h = (v: number) => v * k;
  b.ngon(0, 0.9, 0, h(2.7), h(2.55), 0.9, SD, 8);
  b.ngon(0, 1.8, 0, h(2.75), h(2.75), 0.22, SL, 8);
  b.ngon(0, 2.02, 0, h(2.2), h(2.1), 2.6, S, 8);
  b.ngon(0, 4.62, 0, h(2.45), h(2.45), 0.28, SL, 8);
  for (let q = 0; q < 4; q++) {
    // diagonal projecting plinths carrying the four figures
    const a = Math.PI / 4 + (q * Math.PI) / 2, s = Math.sin(a), c = Math.cos(a);
    b.push().move(s * h(2.55), 0, c * h(2.55)).turn(a);
    b.box(0, 0.9, 0, h(1.25), 1.1, h(1.25), SD);
    b.box(0, 2.0, 0, h(1.4), 0.18, h(1.4), SL);
    b.pop();
    figure(b, s * h(2.55), 2.18, c * h(2.55), 2.15 * k + 0.2, a, SL, q % 2 === 0 ? 2 : 0);
    // cardinal faces: shell basin with a dolphin spout and falling water
    const a2 = (q * Math.PI) / 2, s2 = Math.sin(a2), c2 = Math.cos(a2);
    b.push().move(s2 * h(2.5), 0, c2 * h(2.5)).turn(a2);
    b.lathe(0, 2.2, 0, [[0.12, 0], [0.5, 0.12], [h(1.05), 0.42], [h(1.12), 0.55], [h(0.95), 0.52], [0, 0.3]], SL, 12, { n: 12, amp: 0.07, sharp: 2 });
    b.cyl(0, 1.0, 0, 0.18, 0.28, 1.25, S, 8, false);
    b.lathe(0, 2.75, -h(0.55), [[0.1, 0], [0.24, 0.25], [0.2, 0.55], [0.08, 0.8], [0, 0.85]], S, 8);
    b.box(0, 1.0, h(1.05), 0.5, 1.55, 0.05, FOAM);
    // pilasters and a round-headed niche on the pedestal face
    b.push().move(0, 0, -h(0.5) + 0.04);
    b.panel(-h(0.8), 2.02, h(1.6), 2.6, { w: h(0.95), sill: 0.75, spring: 1.45, arch: 'round', segs: 8 }, 0.12, S, SD);
    b.pop();
    b.pop();
  }

  // ---- tier 2: upper bowl on a clustered column
  b.cyl(0, 4.9, 0, h(1.2), h(0.85), 0.5, S, 12, false);
  b.cyl(0, 5.4, 0, h(0.8), h(0.7), 1.5, stone(0xe3dfd2, { weather: 0.6, flood: 1, ribs: 0.16 }), 12, false);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    b.cyl(Math.sin(a) * h(0.85), 4.9, Math.cos(a) * h(0.85), 0.16, 0.13, 2.0, SL, 6, false);
  }
  b.lathe(0, 6.9, 0, [[h(0.75), 0], [h(1.3), 0.14], [h(2.25), 0.5], [h(2.35), 0.66], [h(2.1), 0.62], [0, 0.42]], SL, 24, { n: 8, amp: 0.05, sharp: 2 });
  b.cyl(0, 7.38, 0, h(2.05), h(2.05), 0.08, WATER, 16);
  // ---- tier 3: capital and Flora
  b.cyl(0, 7.3, 0, h(0.62), h(0.5), 1.0, S, 10, false);
  b.ngon(0, 8.3, 0, h(0.85), h(0.85), 0.22, SL, 8);
  b.cyl(0, 8.52, 0, h(0.55), h(0.45), 0.35, S, 10);
  figure(b, 0, 8.87, 0, 2.6 * k + 0.15, 0, SL, 1);

  lm.emit('fountain', b, null);
  lm.ctx.collision.addCircle(fx, fz, R - 0.7, 'prop');   // the railing line
  lm.entry({ key: 'fountain', name: 'Flora Fountain', x: fx, z: fz, height: 11.6, radius: R });
  console.info(`[landmarks] Flora Fountain at (${fx.toFixed(1)}, ${fz.toFixed(1)}), island radius ${R.toFixed(1)} m`);
}
