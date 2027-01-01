# nature — credits

No downloaded assets. Everything in this module is generated in code at start-up:

- leaf / frond / bark / hedge / railing atlas, sea-wall stone, concrete, tetrapod-heap and rubble textures: drawn on 2D canvases (`atlas.ts`, `sea.ts`, `shore.ts`)
- water ripple normals and the ground noise texture: computed (`common.ts`)
- tree impostors: rendered from the procedural tree meshes into a render target (`forest.ts`)
- tree, tetrapod, rock, boat and bird meshes: procedural (`treegen.ts`, `shore.ts`, `birds.ts`)
- waves and crow calls: synthesised with the Web Audio API (`audio.ts`)

City layout data © OpenStreetMap contributors (ODbL), via `public/data/city.json`.
