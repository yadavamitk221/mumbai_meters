# Mumbai Meter

A 3D taxi game that runs in the browser. You drive a kaali-peeli taxi around South Mumbai, pick up passengers at
the kerb and get them to their destination before the timer runs out.

## Run it

Needs Node 18 or newer.

```
npm install
npm run dev        # http://127.0.0.1:5173
```

## Controls

| Key | Action |
|---|---|
| W A S D or arrow keys | Drive (S / ↓ brakes, then reverses) |
| Space | Handbrake |
| H | Horn |
| C | Change camera |
| R | Put the taxi back on the road |
| N | Skip ahead three hours |
| M | Monsoon rain on / off |
| P or Esc | Pause (time-of-day and weather buttons are in the pause menu) |

On a phone or tablet the game shows on-screen buttons.

## Build and publish

```
npm run build      # writes the static site to dist/
npm run preview    # serve dist/ locally to check it
```

`dist/` is a plain static site: upload it to any static host (Vercel, Netlify, GitHub Pages, Cloudflare Pages).

## Useful URL options

`?q=low|medium|high` picks the graphics quality (phones start on low). `?time=18.5` sets the hour and freezes the
clock. `?rain=0.8` starts in rain. `?stats=1` shows frame rate and draw calls. `?dr=0` turns off the automatic
resolution scaling.

## How it is put together

- `tools/build-city.mjs` turns an OpenStreetMap export (`tools/raw/osm.json`) into `public/data/city.json`.
  Rebuild with `npm run city`.
- `src/core/` is the shared foundation: game loop, camera, input, collision, traffic signals, city queries.
- `src/modules/<name>/` holds one module each: environment, roads, buildings, landmarks, backdrop, nature, vehicles,
  people and game (fares, HUD, minimap).
- `docs/ARCHITECTURE.md` is the contract the modules follow.
- `node tools/shot.mjs --q "<url options>" --out shots/x.png` takes a screenshot in headless Chrome and prints
  frame rate, draw calls and console errors.

## Credits

Map data © OpenStreetMap contributors, available under the Open Database License. Textures from Poly Haven (CC0);
see the `CREDITS.md` file in each module folder. Everything else is generated in code.
