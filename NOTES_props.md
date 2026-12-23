# Props / vegetation / vehicles — notes (owner: props agent)

All models are original, generated procedurally in Blender (headless) — no downloaded assets so far.

## Scripts
- `blender/veg.py` — paints `public/models/leaves.png` (leaf atlas: broadleaf clump, birch twigs, conifer spray, 3 flower cells, grass clump, solid patch) and builds card-canopy trees `t_linden, t_maple, t_oak, t_birch, t_maple_autumn, t_linden_gold, t_spruce, t_pine`, shrubs `shrub0-2`, `hedge` (1 m module), `flowers`.
  Run: `Blender -b --python blender/veg.py -- atlas trees shrubs`
- `blender/props.py` — `lamp_lantern, lamp_street, bench, bin, bollard, bike, rack, signpost, flagpole, fountain, rocks`, cars `car_sedan/hatch/estate/suv/van/taxi`, `bus`.
  Run: `Blender -b --python blender/props.py -- furniture cars` (or `-- only:fountain`)
- `blender/lineup.py` — Eevee lineup render of several GLBs for quick review.

## Contracts
- Foliage material `Foliage` gets the atlas + alpha-to-coverage + wind + non-flipped baked spherical normals (props.js `foliageMat`). Vertex colours are linear.
- `LampGlow` (lamps), `Paint` (cars/bikes, per-instance tint), `HeadLight`/`TailLight`, `Flag` (JS canvas texture), `Water`/`Spray` (fountain, JS materials).

## Milestones
- 2026-12-22 20:15 — trees replaced (8 species incl. autumn mixes), grass clumps as atlas cards + wildflower tufts, Blender lamps (street + lantern), benches, bins, bollards, racks + city bikes, rocks, building-base shrubs / hedges / flower beds, OSM hedges as leafy modules, 6 car bodies + SL-red bus in traffic, Borggården fountain, flag poles at the Entré.

## Milestone 2026-12-22 (perf + campus fill)
- `instancedGLB` (src/models.js) merges each model's parts per material and splits instances into spatial chunks
  (default 80 m) with bounding spheres, so frustum culling works in camera AND shadow passes. `updateCulling(camPos)`
  hides chunks beyond per-call `maxDist` (grass 110, flowers 140, rocks 160, small props 200-250, shrubs 260,
  hedges 320, cars 380, trees 900 m); props.js calls it every 0.25 s. Items with non-finite x/y/z/yaw are dropped.
- `world.benches` = [{x,y,z,yaw}] (same yaw as the bench instances; seat faces local +Z) for people.js.
- NaN check (2026-12-22): 168 meshes have NaN positions, ALL named `bld:*` (buildings.js). None from props/cars/landmarks.
- props.js no longer draws box doors (buildings.js draws real doors).
- New: avenue trees along primary/secondary/tertiary/residential streets (~13 m pitch, both sides); plaza trees in
  cast-iron grates + concrete planters (veg.py `planter()` -> planter.glb); fallen leaves under autumn trees; mossy
  granite boulders (rocks.glb); signposts fixed; grey flagpole; toned-down headlight lens.
