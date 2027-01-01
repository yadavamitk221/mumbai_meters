# landmarks module

Draws every building with a `landmark` key, every `kind === 'stadium'` footprint and Flora Fountain.

- `kit.ts` — `Builder`: primitives, arches (`panel`), bay facades (`bays` / `facade` / `facadeRing`), domes, turrets,
  roofs; `frameOf` turns a footprint into a local frame (+Z = front). One Builder = one merged mesh.
- `material.ts` — the single shared `MeshStandardMaterial` (patched): per-vertex paint selects weathered stone, glass
  panes, procedural window grids (optionally with pointed heads), lamps, the clock dial, stadium seats. Night windows and warm heritage flood lighting
  are emissive, driven by `ctx.env.night`; the Rajabai / CSMT clocks show `ctx.env.timeOfDay`.
- `signs.ts` — all lettered boards in one canvas atlas / one mesh.
- `university.ts` + `claims.ts` — the University of Mumbai group the Rajabai tower rises from (library, convocation
  hall, quadrangle). Those footprints have no landmark key: `extraClaims(city)` in `claims.ts` lists them and the
  buildings module skips them.
- one file per hero (`gateway`, `taj`, `csmt`, `bmc`, `rajabai`, `townhall`, `museum`, `gpo`, `fountain`, `stadium`),
  `tier2a.ts` (modern towers), `tier2b.ts` (heritage), `fallback.ts` (plain block for anything unclaimed).

Public API (`ctx.api.landmarks`):

```ts
list(): { key: string; name: string; x: number; z: number; height: number; radius: number }[]
get(key: string): same | null
```

Testing: `?only=debug,landmarks&lm=gateway,taj` builds only the named steps
(gateway, taj, csmt, bmc, rajabai, townhall, museum, gpo, fountain, stadiums, tier2a, tier2b).
