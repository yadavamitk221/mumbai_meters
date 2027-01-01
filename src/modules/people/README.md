# people

The crowd on the footpaths, the people who stay put (sea-wall sitters, vendors, cricket, tourists, constables),
a few animals, and the taxi passengers.

## Files

- `figure.ts` — the human mesh (male / female build x 3 levels of detail) and its vertex-shader rig: every vertex has
  a limb id and joint weights, every instance a gait phase, pose id, colours and accessory bits. Clothing shells
  (kurta hem, sari + pallu, dupatta, caps, tiffin tray, bags, umbrella) collapse unless their bit is set.
- `render.ts` — six instanced meshes + blob shadows, refilled every frame. `view.ts` — focus point, culling, lod.
- `looks.ts` — palettes and outfits. `nav.ts` — footpath lanes, junction corners ("ports"), paths, promenade.
- `crowd.ts` — the walking crowd and the passengers. `statics.ts` — placed people. `props.ts` — stalls and carts.
- `bazaar.ts` — the market clutter of the northern bazaar streets: light models of handcarts, cloth and ware stalls,
  ground spreads, sack / crate piles, garment racks, road-edge barrows (`buildKit`), and `Clutter`, which keeps every
  placed one as a record and bakes only those near the camera into one small dynamic mesh (`people-bazaar`: one draw
  call, plus one in the shadow pass for the nearest; capped triangle count, lower on `medium` / `low`).
- `animals.ts` — trotting dogs, pigeon flocks. `audio.ts` — murmur, vendor calls, shouts.

## Public API (`ctx.api.people`)

```ts
spawnPassenger(x, z, opts?: { seed?: number }): Passenger
findKerbSpot(x, z, maxDist = 40): { x, z, heading } | null   // footpath point by the kerb + heading of passing traffic
setDensity(v: 0..1): void                                       // scales the walking crowd
count(): number                                                 // walking people alive now

interface Passenger {
  id: number; position: { x, z };                               // position is live
  state: 'waiting' | 'hailing' | 'walking' | 'boarding' | 'riding' | 'alighting' | 'gone';
  setState(s): void; walkTo(x, z, onArrive?): void; lookAt(x, z): void; remove(): void;
}
```

- `waiting` stands, `hailing` raises an arm and turns to the taxi, `boarding` walks to the taxi's rear left door
  (tracking it if it moves; the rear right door if they are standing on the taxi's right, as on a one-way street)
  and then switches itself to `riding` (hidden), `alighting` steps out on the kerb side (left unless the only
  footpath close by is on the right), walks to the footpath, then becomes an ordinary pedestrian and the handle
  reads `gone`. `findKerbSpot().heading` is the direction traffic passes that kerb.
- Passengers carry a bright travel bag or backpack so they can be spotted.

## Events (`ctx.events`)

- listens: `horn` — people nearby look round and edge away; anyone on the carriageway hurries off it.
- emits: `people:dodge { x, z }` (someone jumped clear of the taxi), `people:boarded { id }`,
  `people:alighted { id }`.

## Shared registries

- `ctx.dynamics`: everyone within ~45 m of the player is registered as kind `'ped'` (radius 0.3), trotting dogs as
  `'animal'`. People look for `'car' | 'bus' | 'bike' | 'other'` entities and for `ctx.player` and get out of the way.
- `ctx.collision`: circles for carts, stalls and cows.

## Test hooks

- `?ppl=lineup&lineup=x,z[&lod=0..2][&hd=radians]` parades every outfit and pose.
- `?pplcam=kind:index:dist:height[:angleDeg]` puts a fixed camera in front of a placed scene; kinds: `books`, `vada`,
  `chai`, `coconut`, `bhel`, `pani`, `cane`, `fruit`, `flowers`, `news`, `cobbler`, `sandwich`, `dabba`, `police`,
  `cow`, `dog`, `cricket`, `loiter`.
- `ctx.api.people.debug`: `audit()` (counts of people in buildings / on carriageways / in the sea / inside the taxi's
  footprint, with offenders listed), `positions()`, `statics()`, `spots()`, `pigeons()`, `draw()`, `all()` (every
  placed person as x, z, category, pose and every stall / cart as x, z, heading, width, depth, on-road flag),
  `clutter()` (market stalls placed / drawn now), `lane(x, z)` (the footpath lane beside a point and its limits).
- `?ppl=kit&lineup=x,z` stands one of every market model in rows; `?ppl=nomarket` leaves the market out (A/B and
  timing).

## Placement notes

- Footpath walkers use `city.sidewalkWidth(edge)`; they skirt `ctx.api.roads.lamps` and `ctx.api.nature.trees`, and
  stalls are never placed on a tree, a lamp post or a bus shelter (`ctx.api.roads.busStops`).
- Sea-wall sitters sit at `ctx.api.roads.seaWall.topY` on `city.seaWall`.
- Bazaar streets (nearest building's `zone === 'bazaar'`): market stalls stand on the footpath against the kerb, goods
  facing the road, in groups of up to four with a clear stretch of kerb after each group (`findKerbSpot` skips kerb a
  stall has taken, `nav.occupy`). Their back edge is at most 1.12 m from the kerb and never within 1.1 m of a wall: the
  strip by the shopfronts belongs to the buildings module and to the walkers (`lane.lo` steers them past on the
  inside). Sellers / shoppers there are `CAT.BAZAAR`: kept alive only close to the camera. Loaded barrows stand in the
  carriageway by the kerb only on two-lane primary / secondary streets with lanes of 3.55 m or more, away from
  junctions and bus stops. Everything registers `ctx.collision` circles. The walking crowd keeps closer to the camera
  there (same head count, packed street) and drops figure detail sooner (`view.lodK`).
- With a fixed camera (`view=`, `look=`, `cam=`) the crowd gathers where the camera looks rather than round the player.
