# Winter pass (December at KTH)

Everything lives in `src/winter.js`. Other files have only small hooks (listed below), so the season can be removed by deleting those lines.

## Controls
- **K**: switch between winter and summer. The choice is saved in localStorage `kth-season`. URL `?season=summer|winter` overrides it.
- **L**: snowfall off / light / heavy. Saved in localStorage `kth-snowfall` (0/1/2, default 1).
- Default: `WINTER_DEFAULT = true` in winter.js.
- Debug handle: `window.__winter = { S, WU, setSeason(bool), setFall(0|1|2), snow, prints, xmas, counts }`.
- Switching season never recompiles shaders. Every patched shader reads the shared uniform `WU.uWinter`. The bare-tree atlas and far-tree sprites are swapped as maps, and hidden objects (grass cards, flowers, ferns, fallen leaves, the grass field) are moved to layer 7 because `updateCulling` overrides `visible`.

## Hooks in other files (each marked with a `winter.js` comment)
- `main.js`
  - `import * as W from './winter.js'`
  - `const WCTX = {sky, sun, hemi, stars, renderer, scene}`
  - In `applySky`: `W.sunAngles(h)` gives the real sun at 59.35N with declination -23.2 (sunrise about 08:45, sunset about 14:50). `W.winterSky(WCTX,h,el)` applies the overcast sky, softer sun, haze and night city glow, and returns true when the env map must be rebuilt.
  - At boot, before the first `applySky`: `await W.applyWinter({...})` inside try/catch.
- `props.js`, `landmarks.js`, `cars.js`: `nightOf` / `night` now read `lampNight(h) ?? <original formula>`. In winter, lamps and windows are on from about 14:30 to 09:00.
- `people.js`
  - The hero is built with `winterHero(HERO_LOOK)`: beanie, gloves and boots, keeping the maroon jacket.
  - The headlight and `setLights` use `lampNight`.
- `peopleRig.js`: `finishLook(d)` returns `winterLook(d)`, which gives puffers, parkas and coats, beanies, scarves, gloves and boots.

## What applyWinter patches (onBeforeCompile chained, cache key + `|wz…`)
| mode | which materials | effect |
|---|---|---|
| snow | most opaque lit materials (roofs, piers, planters, benches, bollards, lamps, fences, cars, bikes, far city) | snow on upward faces from the world normal and noise. Materials with polygonOffset (decals) use amt 0.35. |
| ground | `ground.mat` | deep lawn snow with walked trails, packed paths, thin snow on paving with stone showing at the joints, wet asphalt with slush and kerb banks |
| farground / fartree | far terrain and billboard trees | snowy far terrain, bare broadleaf and snowy spruce sprites |
| ice | `water*` and `kthwater` | frozen Brunnsviken (snow-covered ice with polished dark patches) and frozen fountains |
| foliage | leaf atlas (instanced trees, poplars) | broadleaf cards become bare twig sprays (winter atlas), with per-card thinning (0.4 default, 0.72 for the poplars). Conifers keep their needles and get snow. |
| ivy | landmarks ivy | sparse brown net |
| glass | `windowMaterials` | about 50% of lit windows get an advent star or a 7-light candlestick |

Skipped: transparent materials, flatShading (people), and materials named Glass, Glow, Light, Lamp, Flag, Water or Spray, plus anything with an emissiveMap.

Added objects:
- `snowfall`: one GPU Points draw, 22k flakes wrapped around the camera.
- `footprints`: an InstancedMesh ring of 360 prints behind the player.
- A Christmas tree with an extruded star and 260 twinkling bulbs on the Entré plaza at (230, 43).

Noise comes from a 256² DataTexture (`WU.tWzNoise`), not sin-hashes. This took the winter cost down to about parity in the A/B test.

## Perf (headless M2, scratchpad bench)
- `bench.py` auto mode: winter 38.8 fps mean against a summer baseline of about 42 in the same session. The baseline itself is below 50 now because of the realism pass. Other headless instances were running.
- Same-view A/B sync (`ab.py`, render scale 1.0, dpr 2): winter 51.9 ms against summer 50.5 ms, about 3% more.

## Known weak spots / ideas
- Tyre tracks on roads are only suggested by slush mottling, not real rut lines.
- Snow also lands on surfaces under overhangs, because there is no occlusion term.
- People's clothes switch season only on reload. The hero's clothes switch with K.
- The Christmas tree is simple: merged cones and a Points light string.
- No kick-sleds, cafe steam or snowball groups yet.
- Far-forest bare billboards still read as somewhat brown and dense from above.
