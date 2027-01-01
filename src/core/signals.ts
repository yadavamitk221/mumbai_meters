import type { City } from './city';
import { hash01 } from './rng';

export type Light = 'green' | 'amber' | 'red';

const GREEN = 16, AMBER = 3, ALL_RED = 1.5;
const PHASE = GREEN + AMBER + ALL_RED;

/**
 * Traffic light timing for every junction where node.signal is true.
 * Each junction alternates between two phases; an approach road belongs to the phase that best matches its bearing,
 * so roughly opposite roads get green together. Roads render the lamps, traffic and pedestrians obey them.
 */
export class Signals {
  private time = 0;
  /** nodeId -> (edgeId -> phase index 0|1) */
  private phaseOf = new Map<number, Map<number, number>>();
  private phases = new Map<number, number>();
  private offset = new Map<number, number>();

  constructor(private city: City) {
    for (const n of city.nodes) {
      if (!n.signal) continue;
      const bearings: { id: number; ang: number }[] = [];
      for (const id of n.edges) {
        const e = city.edges[id];
        const atA = e.a === n.id;
        const p = atA ? e.pts[Math.min(1, e.pts.length - 1)] : e.pts[Math.max(0, e.pts.length - 2)];
        bearings.push({ id, ang: Math.atan2(p[0] - n.x, p[1] - n.z) });
      }
      // axis of the widest road defines phase 0
      let ref = bearings[0];
      for (const b of bearings) if (city.edges[b.id].width > city.edges[ref.id].width) ref = b;
      const map = new Map<number, number>();
      let has1 = false;
      for (const b of bearings) {
        const along = Math.abs(Math.cos(b.ang - ref.ang)); // 1 = parallel to ref axis
        const ph = along > 0.7 ? 0 : 1;
        if (ph === 1) has1 = true;
        map.set(b.id, ph);
      }
      this.phaseOf.set(n.id, map);
      this.phases.set(n.id, has1 ? 2 : 1);
      this.offset.set(n.id, hash01(n.id, 7) * PHASE * 2);
    }
  }

  update(dt: number): void { this.time += dt; }

  /** Light shown to traffic arriving at `nodeId` along `edgeId`. Junctions without lights always return 'green'. */
  state(nodeId: number, edgeId: number): Light {
    const map = this.phaseOf.get(nodeId);
    if (!map) return 'green';
    const count = this.phases.get(nodeId)!;
    if (count === 1) return 'green';
    const t = (this.time + this.offset.get(nodeId)!) % (PHASE * 2);
    const active = t < PHASE ? 0 : 1;
    const local = t % PHASE;
    if ((map.get(edgeId) ?? 0) !== active) return 'red';
    return local < GREEN ? 'green' : local < GREEN + AMBER ? 'amber' : 'red';
  }

  /** Seconds until the light for this approach next changes colour. */
  timeToChange(nodeId: number, edgeId: number): number {
    const map = this.phaseOf.get(nodeId);
    if (!map || this.phases.get(nodeId) === 1) return Infinity;
    const t = (this.time + this.offset.get(nodeId)!) % (PHASE * 2);
    const active = t < PHASE ? 0 : 1;
    const local = t % PHASE;
    if ((map.get(edgeId) ?? 0) !== active) return PHASE - local;
    return local < GREEN ? GREEN - local : local < GREEN + AMBER ? GREEN + AMBER - local : PHASE - local;
  }

  /** Pedestrians may cross the mouth of `edgeId` at `nodeId` while traffic arriving on that road is held at red. */
  canWalkAcross(nodeId: number, edgeId: number): boolean {
    if (!this.phaseOf.has(nodeId)) return true;
    return this.state(nodeId, edgeId) === 'red' && this.timeToChange(nodeId, edgeId) > 4;
  }

  hasSignal(nodeId: number): boolean { return this.phaseOf.has(nodeId); }
}
