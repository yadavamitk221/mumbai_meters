# buildings — credits

No downloaded assets. Every texture in this module is painted on a canvas at start-up
(`tiles.ts`, `painter.ts`, `signs.ts`, `materials.ts`) and all geometry is generated from the
OpenStreetMap footprints in `public/data/city.json` (© OpenStreetMap contributors, ODbL).

Shop names on signboards are invented (random pairs of common words). Building name plates use the
`name` tag of residential buildings from OpenStreetMap; names that look like companies, banks,
hotels, shops or institutions are filtered out (`wantsName` in `signs.ts`).
