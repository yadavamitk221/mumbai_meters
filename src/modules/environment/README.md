# environment

Owns every global light in the game: time of day, sun and moon, the sky dome, haze, monsoon weather, ambience sound
and the post-processing chain. No other module should add ambient / hemisphere / directional lights, set `scene.fog`,
`scene.background`, `scene.environment`, `renderer.toneMappingExposure`, or call `ctx.setRender`.

## What other modules read (`ctx.env`)

| field | meaning |
| --- | --- |
| `timeOfDay` | hours 0..24. Sunrise 06:30 (east, over the harbour), solar noon 12:30, sunset 18:30 (west, over Back Bay). |
| `sunDir` | unit vector towards the main light: the sun by day, the moon at night. Never below ~4° elevation. Same `Vector3` object for the whole session (mutated in place). |
| `night` | 0 day → 1 night. Starts rising ~35 min before sunset, 0.5 at about sunset, 1 by ~18:55. Heavy overcast adds up to 0.22 in daytime (lamps and windows may come on dimly in a storm). Drive emissive lamps / windows from this. |
| `rain` | **target** rain intensity 0..1 (anyone may set it; `api.setRain` is the polite way). |
| `wetness` | how wet surfaces are, 0..1. Rises in a few seconds once rain falls, dries over a minute or two. Use it for road gloss / puddles. |
| `windX`, `windZ`, `wind` | unit direction the wind blows **towards**, and strength 0..1. Gusty; stronger in rain. |

`scene.environment` is a PMREM of the current sky (no sun disc; the ground half is a dull street colour), refreshed
only when the light has changed noticeably, so `MeshStandardMaterial` picks up reflections and sky fill for free.

## API (`ctx.api.environment`)

```ts
setTime(hours: number): void            // jump to a time of day
setTimeScale(v: number): void           // game hours per real second, 0 = frozen
setRain(v: number, immediate?: boolean) // target intensity 0..1; immediate = skip the build-up
lightning(distanceKm?: number): void    // force a lightning stroke + thunder (0.5 = overhead .. 4.3 = far)
getState(): EnvironmentState            // timeOfDay, night, rain, rainVisible, overcast, wetness, wind, sunElevation,
                                        // moonElevation, lightIsMoon, lightIntensity, exposure, fogDensity,
                                        // visibility (m), shadowRadius (m), flash
```

With `?debug=1`: **T** = +1 hour, **Y** = toggle rain (0 ↔ 0.9). `?envdebug=ao` shows the AO buffer.

## Events

- `lightning` — `{ azimuth, distance, closeness, thunderDelay }` at the flash (heavy rain only). `azimuth` is a heading
  (radians, same convention as vehicle headings), `distance` in metres, `closeness` 0..1, thunder is heard
  `thunderDelay` seconds later.

## Notes for material authors

- Daylight is calibrated so a sunlit horizontal surface shows at roughly its albedo colour (same as core's fallback
  lights). Night ambient is about 1/10 of that: emissive lamps, windows and headlights are what the eye goes to.
- Bloom only picks up pixels brighter than ~1.75 (day) / ~1.0 (night) after exposure. Give lamp heads and headlight
  lenses an emissive intensity of 2 or more if they should glow; keep lit windows below ~1 so they do not.
- Under monsoon cloud (`overcast` → 1) the sun keeps under 5 % of its strength, the sky fill most of its own, exposure
  opens up by ~16 %, and cast shadows fade to 40 % strength with a wide blur: rain light is diffuse.
- Shadows come from one map that follows the view (about 215 m radius at street level, whole city from the air) and
  fade out at its edge. Set `castShadow` on building / tree / vehicle meshes and `receiveShadow` on ground and walls.
- The sky dome and the rain are drawn with `renderOrder` 1000 and 2000; transparent meshes that must draw over rain
  need a higher value.

## Files

`atmosphere.ts` sun / moon track and the colour model · `sky.ts` dome shader · `lighting.ts` lights, shadow fitting,
IBL capture · `rain.ts` rain streaks · `audio.ts` synthesised rain, city hum, thunder · `post.ts` AO, bloom, grade.
