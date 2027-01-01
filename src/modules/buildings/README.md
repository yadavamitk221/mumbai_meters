# buildings

Turns every non-landmark footprint into a South Mumbai building. Landmarks and stadiums are skipped
(the landmarks module owns them, and also the footprints listed by `landmarks/claims.ts`); `kind === 'roof'` becomes an
open canopy: a flat slab on posts when small, a railway platform shed (parallel pitched bays on iron columns) when
large. Footprints flagged `intrudes` under 40 m² are not drawn.

| file | what it does |
| --- | --- |
| `styles.ts` | picks a family (deco, vic, baz, res, office, glass, tower, shed, hut, con, canopy, row, yard), colours and storey heights from zone / size / tags |
| `infill.ts` | bazaar infill (see below) and the bunting / banners / cables strung across narrow bazaar streets |
| `painter.ts`, `tiles.ts` | paints facade tiles (one bay x one storey) into two sets of texture arrays, upper storeys and ground floors; each set is albedo + tint mask, and glass / glow / height / roughness. Ground-floor albedo is painted at twice the resolution on high quality |
| `builder.ts` | walls split into bays, wall classification (street / open / party), bay layouts per family, side windows on exposed party walls, parapets, flat / gable / hip roofs |
| `details.ts` | real geometry: plinths, balconies, eyebrows, cornices, fins, galleries, awnings, goods set out in front of bazaar shops, rooftop clutter, sign quads |
| `signs.ts` | atlas of invented shop signs (Devanagari + English) and building name plates |
| `materials.ts` | facade shader (tile lookup, weathering in wall space, night windows, relief), trim shader, sign shader |
| `index.ts` | tiles the city (450 m wall tiles, 150 m detail cells), distance culling, uniforms |

Three materials in all: facade (walls and roofs), trim (flat-shaded detail geometry with a colour + material id
per vertex) and signs. Shared uniforms are driven from `ctx.env.night` and `ctx.env.wetness`; nothing else runs
per frame except the distance culling of detail and sign cells (and, on high quality, switching shadow casting
on for the detail cells closest to the camera).

Art check: `?bdebug=upper|ground&bpage=n` overlays a page of eight painted tiles (`bchan=1|2` shows the data
canvases).

## Bazaar infill

OpenStreetMap maps only part of the old market quarter, which left bare lots along its streets. `bazaarInfill()`
plans small plots on the free frontage half a metre behind the footpath of every bazaar street: rows of lock-up shops
under a tin roof (`kind: 'market_row'`), narrow 2-4 storey houses (`'infill'`) and walled yards (`'yard'`).
They never stand on a carriageway, a footpath, a junction apron, a footway, railway land, a park or a mapped building.

The plots are **appended to `city.buildings`** (ids continue after the mapped ones, `zone: 'bazaar'`, `name: ''`)
and to the city's footprint index, and get polygon colliders, so the modules that load later (trees, people, parked
vehicles, ride destinations, the minimap) treat them exactly like mapped buildings. Core has no call for adding a
footprint, so the index is reached through a cast of `ctx.city` (`bldGrid`, `rasterBox`); if core ever renames
those, the infill switches itself off. `?infill=0` turns it off for comparisons.

Flat roofs come in four finishes (old screed, bitumen felt, china mosaic, brick-bat coba) chosen per building; the
roof shader mixes three scales of noise at unrelated sizes and angles so large roofs never show a repeating stain.
