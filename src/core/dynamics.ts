export type DynKind = 'player' | 'car' | 'bus' | 'bike' | 'ped' | 'animal' | 'other';

/** A moving thing other modules need to know about. Owners mutate x, z, heading, speed every frame. */
export interface DynEntity {
  kind: DynKind;
  x: number;
  z: number;
  /** collision radius on the ground plane, metres (use the half-width for vehicles; length is covered by `length`) */
  radius: number;
  /** vehicle length in metres (0 for round things like people) */
  length: number;
  /** yaw, same convention as PlayerState.heading */
  heading: number;
  /** m/s */
  speed: number;
  alive: boolean;
  /** free slot for the owner */
  data?: unknown;
}

interface Cell { items: DynEntity[]; n: number }
const CELL = 12;
const key = (cx: number, cz: number) => (cx + 2048) * 8192 + (cz + 2048);

/**
 * Registry of moving entities shared by all modules, so traffic avoids pedestrians, pedestrians avoid the taxi, etc.
 * Core rebuilds the spatial index once per frame before modules update, so queries see last frame's positions.
 */
export class Dynamics {
  readonly all: DynEntity[] = [];
  /** per cell: the entities in it are items[0 .. n-1] (the array is never shrunk, see rebuild) */
  private grid = new Map<number, Cell>();
  /** the cells that were filled by the last rebuild(): used[0 .. usedN-1] */
  private used: Cell[] = [];
  private usedN = 0;

  add(kind: DynKind, radius: number, length = 0): DynEntity {
    const e: DynEntity = { kind, x: 0, z: 0, radius, length, heading: 0, speed: 0, alive: true };
    this.all.push(e);
    return e;
  }

  remove(e: DynEntity): void {
    e.alive = false;
    const i = this.all.indexOf(e);
    if (i >= 0) { this.all[i] = this.all[this.all.length - 1]; this.all.pop(); }
  }

  /** Called by core once per frame. */
  rebuild(): void {
    // Runs every frame: empty last frame's cells in place rather than allocating fresh arrays for all of them. Cells
    // nobody stands in any more are dropped wholesale now and then so the map does not grow as the player crosses town.
    if (this.grid.size > 3000) this.grid.clear();
    else for (let i = 0; i < this.usedN; i++) this.used[i].n = 0;
    this.usedN = 0;
    const all = this.all;
    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      if (!e.alive) continue;
      const k = key(Math.floor(e.x / CELL), Math.floor(e.z / CELL));
      let cell = this.grid.get(k);
      if (!cell) this.grid.set(k, (cell = { items: [], n: 0 }));
      if (cell.n === 0) this.used[this.usedN++] = cell;
      cell.items[cell.n++] = e;
    }
  }

  /** Collects entities whose centre lies within r of (x, z) into `out` (cleared first). Pass `self` to skip it. */
  query(x: number, z: number, r: number, out: DynEntity[], self?: DynEntity): DynEntity[] {
    // fill `out` in place and cut it to size at the end: emptying it first would make the engine drop its storage and
    // allocate it again on the first push, on every one of the hundreds of queries per frame
    let n = 0;
    const r2 = r * r;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const arr = this.grid.get(key(i, j));
        if (!arr) continue;
        for (let k = 0; k < arr.n; k++) { const e = arr.items[k]; if (e !== self && e.alive && (e.x - x) * (e.x - x) + (e.z - z) * (e.z - z) <= r2) out[n++] = e; }
      }
    if (out.length !== n) out.length = n;
    return out;
  }
}
