# roads

The ground the game is played on: land surface, every carriageway and junction, road markings and wear, kerbs and
footpaths, the Marine Drive promenade and sea wall, railway tracks, and all street furniture.

## What it draws

| thing | height | notes |
| --- | --- | --- |
| land base | `LAYERS.ground` (0) | one mesh, no bare earth: slab paving everywhere, kerbed lawn panels in the bigger compounds, landmark grounds and traffic islands, worn cast concrete and gravel in the dockyards, a kota-stone square with basalt bands round the Gateway of India. All of it is decided per pixel from the zone map (below). Railway land is gravel. |
| Gateway square | 0 – 0.82 | low stone sea wall along the harbour edge (a collider), post-top lanterns along it and in rows across the square |
| carriageways, junction discs, corner fillets | `LAYERS.road` (0.06) | world-space asphalt, so overlaps are seamless. Flyovers are drawn flat, 2 cm higher. |
| markings, stains, patches, manholes | `LAYERS.marking` (0.075) | alpha-blended decals, only drawn within ~430 m of the camera |
| footpaths | `LAYERS.sidewalk` (0.2) | width `city.sidewalkWidth(edge)`, trimmed wherever another carriageway is in the way (a strip that would taper below ~0.95 m is cut off and given a rounded, kerbed nose), rounded at junction corners. Kerb stones (black / yellow on primary and secondary roads) are 1.2 cm proud. Where two carriageways of a dual road are close together the two inner footpaths merge into a raised median. |
| narrow medians | 0.06 – 0.42 | where the two carriageways of a dual road touch (Marine Drive and others) a 0.44 m black / yellow divider runs between them; it is a collider |
| Marine Drive promenade | 0.19 | from the Marine Drive footpath to the sea wall |
| sea wall | top at 0.75 | 0.7 m wide parapet centred on `city.seaWall`; its sea face runs down to y = −3.2 |
| railway | 0.05 – 0.21 | ballast bed with sleepers (texture), steel rails (geometry), overhead-line masts |
| street furniture | stands on the footpath | lamps, signals, name boards, bollards, barricades, bus shelters, bins, railings |

Everything static is merged into one mesh per tile and drawn with a single material (`material.ts`, a patched
`MeshStandardMaterial` that picks its texture from a texture array by a per-vertex surface id). Wetness
(`ctx.env.wetness`) darkens and glosses every surface; standing water (a mirror for the sky) is kept to patches that
cover at most about a fifth of the ground, and never forms on lawns. `ctx.env.night` switches on the lamp heads, their
glow sprites and a baked light map of lamp pools that lights all ground surfaces of this module.

**Zone map** (`zones.ts`, `zonecalc.ts`, `zoneWorker.ts`): the playable box rasterised at 2 m per texel (sea, free
land, parks / railway, roads with their footpaths, buildings), then a distance transform, a flood fill that finds
traffic islands (free ground touching no building and no shore) and a coarse district grid from the building zones.
The result is one RGBA texture: R = signed distance into a lawn panel, G = Gateway square, B = worn / industrial,
A = distance to the nearest wall or kerb. It is computed in a worker while the geometry is built (`?zoneworker=0`
forces the main thread), costs no triangles and no draw calls, and its slab joints fade out with distance so nothing
tiles from the air.

**Lamp glows** are one `THREE.Points` batch for all street lamps. The sprite profile is computed in pixels: however
small a sprite gets it keeps a bright core a pixel or two across, so lamp rows read as chains of light from a kilometre
away and from the air (Marine Drive, with taller 11 m columns that clear the palms, is the Queen's Necklace); close up
only a soft halo is left round the emissive lamp head.

## API (`ctx.api.roads`)

```ts
busStops: { x, z, heading }[]   // bus shelters on main-road footpaths (y = 0.2). heading = the way the shelter
                                // faces (towards the road); people waiting should stand around (x, z)
lamps: { x, z }[]               // base of every street-lamp pole
seaWall: { topY, width, height }// the parapet: centred on city.seaWall, top surface at y = topY (0.75)
stopDistance(nodeId, edgeId)    // metres from the node at which traffic arriving along that edge should stop:
                                // the painted stop line at signalled junctions, the mouth of the road elsewhere
kerbDistance(x, z)              // signed distance to the nearest kerb: < 0 on a carriageway (capped at ~3.7 m)
```

Solid props are registered with `ctx.collision` (lamp / signal / sign poles and bollards as circles of 0.1–0.15 m,
bus-shelter back walls, barricades, railings and narrow medians as segments). Kerbs are not colliders: vehicles may mount footpaths.

## Files

`net.ts` rounded centre lines, carriageway spatial index, junction corner fillets, road-mouth distances ·
`surfaces.ts` land, asphalt, footpaths, promenade, sea walls, railway · `zones.ts` / `zonecalc.ts` / `zoneWorker.ts` what the open ground is made of · `markings.ts` paint and wear decals ·
`furniture.ts` props, signals, lamp light map, name boards · `material.ts` shaders · `textures.ts` texture arrays and
canvas-drawn atlases · `batch.ts` per-tile geometry builders.
