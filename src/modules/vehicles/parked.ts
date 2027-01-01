// Kerbside parking: lines of parked cars, taxis and two-wheelers along residential and tertiary streets.
// Slots are generated once for the whole city (with colliders); only those near the player are drawn, as static
// instances in the same InstancedMeshes as moving traffic.
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import { LAYERS } from '../../core/types';
import type { Lanes } from './lanes';
import { TYPES, T } from './catalogue';
import type { Fleet, ShadowBlobs } from './fleet';

const CELL = 80;
const CAR_STRIP = 2.0, BIKE_STRIP = 1.25;

export class Parked {
  /** per slot: x, z, heading, type, r, g, b */
  readonly data: number[] = [];
  private grid = new Map<number, number[]>();
  private lastX = Infinity;
  private lastZ = Infinity;
  private radius: number;
  readonly maxDraw: number;
  count = 0;
  /** slots currently drawn, and the level of detail each had last frame */
  readonly cand: number[] = [];
  private lod: Int8Array;
  /** squared distance of each slot at the last selection (sort key) */
  private key: Float32Array = new Float32Array(0);

  constructor(private ctx: GameContext, lanes: Lanes) {
    this.radius = ctx.quality === 'high' ? 175 : ctx.quality === 'medium' ? 140 : 100;
    // (no more than 59 slots lie within 67 m of any point of any road on `low`, 89 on the others: see generate())
    this.maxDraw = ctx.quality === 'high' ? 150 : ctx.quality === 'medium' ? 100 : 66;
    this.lod = new Int8Array(this.maxDraw).fill(-1);
    this.generate(lanes);
    this.key = new Float32Array(this.count);
  }

  private generate(lanes: Lanes): void {
    const { city, collision } = this.ctx;
    const rng = this.ctx.rng('vehicles-parked');
    const col = new THREE.Color();
    const carTypes = [T.taxi, T.taxi, T.hatch, T.hatch, T.hatch, T.sedan, T.sedan, T.suv, T.suv, T.taxi, T.hatch, T.tempo];
    const pt = { x: 0, z: 0, dx: 0, dz: 1 };
    // Every slot is solid, so every slot near the taxi has to be drawn: `low` can afford fewer, and gets every second
    // two-wheeler of each row (the random sequence is consumed all the same, so cars stand where they do on `high`).
    const thin = this.ctx.quality === 'low';
    // nothing within a few metres of where the taxi starts
    const sx = this.ctx.player.position.x, sz = this.ctx.player.position.z;
    const add = (x: number, z: number, h: number, type: number, skip = false) => {
      const t = TYPES[type];
      col.setHex(t.colors[Math.floor(rng() * t.colors.length)]);
      const f = 0.86 + rng() * 0.18;
      if (skip) return;
      const id = this.data.length / 7;
      this.data.push(x, z, h, type, col.r * f, col.g * f, col.b * f);
      const k = (Math.floor(x / CELL) + 64) * 256 + Math.floor(z / CELL) + 64;
      let arr = this.grid.get(k);
      if (!arr) this.grid.set(k, (arr = []));
      arr.push(id);
      this.count++;
    };
    const free = (x: number, z: number, edgeId: number) => {
      if (!city.inBounds(x, z, 14) || !city.isLand(x, z) || city.buildingAt(x, z)) return false;
      if ((x - sx) * (x - sx) + (z - sz) * (z - sz) < 9 * 9) return false;
      const other = city.nearestEdge(x, z, 13, (e) => e.id !== edgeId);
      return !other || other.dist > other.edge.width / 2 + 1.3;
    };

    for (const e of city.edges) {
      if (e.bridge || e.link || e.roundabout || e.len < 38) continue;
      const res = e.kind === 'residential' || e.kind === 'unclassified' || e.kind === 'living_street';
      if (!res && e.kind !== 'tertiary') continue;
      if (rng() > (res ? 0.78 : 0.6)) continue;
      // how much kerb can be given up and still leave workable lanes
      const lc = city.laneCount(e) * (e.oneway ? 1 : 2);
      const spare = e.width - 0.8 - lc * 2.0;
      let left = 0, right = 0;
      if (spare >= CAR_STRIP * 2) { left = CAR_STRIP; right = CAR_STRIP; }
      else if (spare >= CAR_STRIP) { if (rng() < 0.7) left = CAR_STRIP; else right = CAR_STRIP; if (spare >= CAR_STRIP + BIKE_STRIP && rng() < 0.5) { if (left) right = BIKE_STRIP; else left = BIKE_STRIP; } }
      else if (e.width - 0.8 - lc * 1.9 >= BIKE_STRIP) { if (rng() < 0.6) { if (rng() < 0.6) left = BIKE_STRIP; else right = BIKE_STRIP; } }
      if (!left && !right) continue;
      lanes.parkL[e.id] = left; lanes.parkR[e.id] = right;
      const s0 = lanes.trimAt(e.a, e) + 7, s1 = e.len - lanes.trimAt(e.b, e) - 7;
      for (const side of [1, -1]) {
        const strip = side > 0 ? left : right;
        if (!strip) continue;
        const kerb = e.width / 2 - 0.22;
        // vehicles face the way traffic flows on their side of the road
        const flip = !e.oneway && side < 0;
        let s = s0 + rng() * 6;
        while (s < s1) {
          const roll = rng();
          if (roll < 0.3) { s += 5 + rng() * 18; continue; } // empty kerb
          if (strip === BIKE_STRIP || roll < 0.52) {
            // a row of two-wheelers: angled nose-in where there is room, tucked along the wall where there is not
            const nose = strip !== BIKE_STRIP;
            const n = 3 + Math.floor(rng() * (nose ? 9 : 5));
            const step = nose ? 0.78 : 2.05;
            const lat = kerb - (nose ? 0.95 : 0.42);
            let first: number[] | null = null, last: number[] | null = null;
            for (let i = 0; i < n && s < s1; i++, s += step + rng() * 0.12) {
              city.edgePoint(e, s, pt);
              const x = pt.x + pt.dz * lat * side, z = pt.z - pt.dx * lat * side;
              if (!free(x, z, e.id)) continue;
              const along = Math.atan2(pt.dx, pt.dz) + (flip ? Math.PI : 0);
              // nose-in: turn towards the kerb (left of travel for the left side)
              const turn = nose ? (1.05 + rng() * 0.25) * (flip ? -side : side) * 1 : (rng() - 0.5) * 0.3;
              const skip = thin && i % 2 === 1;
              add(x, z, along + turn, rng() < 0.55 ? T['scooter-parked'] : T['moto-parked'], skip);
              if (skip) continue;
              if (!first) first = [x, z];
              last = [x, z];
            }
            if (first && last) {
              const w = nose ? 0.55 : 0.2;
              const ux = last[0] - first[0], uz = last[1] - first[1], ul = Math.hypot(ux, uz) || 1;
              const nx = (uz / ul) * w, nz = (-ux / ul) * w;
              collision.addSegment(first[0] + nx, first[1] + nz, last[0] + nx, last[1] + nz, 'prop');
              collision.addSegment(first[0] - nx, first[1] - nz, last[0] - nx, last[1] - nz, 'prop');
              collision.addCircle(first[0], first[1], w + 0.25, 'prop');
              collision.addCircle(last[0], last[1], w + 0.25, 'prop');
            }
            s += 1.2 + rng() * 3;
          } else {
            const n = 2 + Math.floor(rng() * 7);
            for (let i = 0; i < n && s < s1; i++) {
              const type = carTypes[Math.floor(rng() * carTypes.length)];
              const t = TYPES[type];
              s += t.len / 2;
              if (s >= s1) break;
              city.edgePoint(e, s, pt);
              const lat = kerb - t.wid / 2 - rng() * 0.12;
              const x = pt.x + pt.dz * lat * side, z = pt.z - pt.dx * lat * side;
              const h = Math.atan2(pt.dx, pt.dz) + (flip ? Math.PI : 0) + (rng() - 0.5) * 0.05;
              if (free(x, z, e.id)) {
                add(x, z, h, type);
                const r = t.wid / 2 + 0.04, o = t.len / 2 - t.wid / 2;
                const fx = Math.sin(h), fz = Math.cos(h);
                collision.addCircle(x + fx * o, z + fz * o, r, 'prop');
                collision.addCircle(x - fx * o, z - fz * o, r, 'prop');
                collision.addCircle(x, z, r, 'prop');
              }
              s += t.len / 2 + 0.7 + rng() * 1.3;
            }
            s += rng() * 4;
          }
        }
      }
    }
  }

  /**
   * Re-selects which parked vehicles are drawn: the nearest `maxDraw` within the draw radius, strictly by distance, so
   * nothing solid near the taxi is ever left out. Cheap: runs only when the player has moved a few metres.
   */
  update(px: number, pz: number, force = false): void {
    if (!force && Math.abs(px - this.lastX) + Math.abs(pz - this.lastZ) < 7) return;
    this.lastX = px; this.lastZ = pz;
    const R = this.radius, d = this.data, cand = this.cand, key = this.key;
    let n = 0;
    const c0x = Math.floor(px / CELL), c0z = Math.floor(pz / CELL), rc = Math.ceil(R / CELL);
    for (let i = -rc; i <= rc; i++)
      for (let j = -rc; j <= rc; j++) {
        const arr = this.grid.get((c0x + i + 64) * 256 + c0z + j + 64);
        if (!arr) continue;
        for (const id of arr) {
          const o = id * 7;
          const dx = d[o] - px, dz = d[o + 1] - pz, d2 = dx * dx + dz * dz;
          // (two-wheelers are small: a shorter range will do, but never inside the 60 m + one reselection step)
          const r = TYPES[d[o + 3]].cls === 'bike' ? Math.max(R * 0.62, 70) : R;
          if (d2 > r * r) continue;
          key[id] = d2;
          cand[n++] = id;
        }
      }
    cand.length = n;
    if (n > this.maxDraw) { cand.sort((a, b) => key[a] - key[b]); cand.length = this.maxDraw; }
    this.lod.fill(-1);
  }

  /**
   * A teleport target that is not on top of (or nose-to-tail with) anything parked: the point itself if it is clear,
   * otherwise the nearest lane centre beside it that is.
   */
  clearSpot(x: number, z: number, heading: number): { x: number; z: number } {
    const city = this.ctx.city, d = this.data;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    // the taxi as a 3 m long axis, each parked vehicle as a disc: clear when a couple of metres separate them
    const clear = (px: number, pz: number) => {
      const c0x = Math.floor(px / CELL), c0z = Math.floor(pz / CELL);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const arr = this.grid.get((c0x + i + 64) * 256 + c0z + j + 64);
          if (!arr) continue;
          for (const id of arr) {
            const o = id * 7, rx = d[o] - px, rz = d[o + 1] - pz;
            const t = Math.max(-1.5, Math.min(1.5, rx * fx + rz * fz));
            const ex = rx - fx * t, ez = rz - fz * t, r = TYPES[d[o + 3]].len / 2 + 2.2;
            if (ex * ex + ez * ez < r * r) return false;
          }
        }
      return true;
    };
    if (clear(x, z)) return { x, z };
    const hit = city.nearestEdge(x, z, 14);
    if (hit) {
      const e = hit.edge, n = city.laneCount(e);
      let best: { x: number; z: number } | null = null, bd = Infinity;
      for (let lane = 0; lane < n; lane++)
        for (const fwd of e.oneway ? [true] : [true, false]) {
          const off = city.laneOffset(e, lane, fwd);
          const cx = hit.x + hit.dz * off, cz = hit.z - hit.dx * off, d = Math.hypot(cx - x, cz - z);
          if (d < bd && clear(cx, cz)) { bd = d; best = { x: cx, z: cz }; }
        }
      if (best) return best;
    }
    return { x, z };
  }

  /** Draw the current selection (level of detail and view culling are the fleet's business). */
  draw(fleet: Fleet, blobs: ShadowBlobs, px: number, pz: number): void {
    const d = this.data, cand = this.cand, lod = this.lod;
    for (let i = 0; i < cand.length; i++) {
      const o = cand[i] * 7, type = d[o + 3], t = TYPES[type];
      const two = t.cls === 'bike';
      lod[i] = fleet.push(type, d[o], LAYERS.road, d[o + 1], d[o + 2], two ? -0.16 : 0, d[o + 4], d[o + 5], d[o + 6], -1, lod[i]);
      if (!two && lod[i] >= 0) {
        const dx = d[o] - px, dz = d[o + 1] - pz;
        if (dx * dx + dz * dz < 110 * 110) blobs.add(d[o], LAYERS.road + 0.03, d[o + 1], d[o + 2], t.wid * 1.28, t.len * 1.12);
      }
    }
  }
}
