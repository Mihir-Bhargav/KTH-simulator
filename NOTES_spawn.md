# Spawn-area quality pass (KTH Entré plaza, about 60 m around the spawn at (221, 56))

## What looked outdated (before)
- The player spawned on an asphalt living-street junction, with blob-shaped asphalt, white snow kerb banks and zebra crossings across the shared space. In OSM, and on Google satellite in Dec 2026, the whole plaza is one granite-paved field.
- 1980s boxy sedans with flat hubcaps were parked at the spawn (one on the living street right beside the player).
- Black post bollards, grey bowl planters, a flat white square tree grate and old lantern lamps.
- The Christmas tree was a stack of cones.
- Entré had brown timber doors.

## What changed
- **terrain.js**
  - Paved living streets (surface paving/sett/stone, or no tag) are painted as granite setts instead of asphalt. The colour is a light grey taken from the reference.
  - No zebra crossings on living streets. No kerb banks there, because kerbs already skip living_street.
- **cars.js + blender/spawnkit.py**
  - Four modern EV bodies: hatch, crossover, estate and fastback, each about 7k tris. They have DRL/tail light bars, flush handles, dished 5-twin-spoke rims and wheel wells.
  - Each has a LOD of about 1.1k tris. Near cars are drawn within 55 m, the LOD from 54.5 to 260 m (models.js instancedGLB gained `minDist`).
  - No parking on living_street or service roads. Traffic is slowed to 2.8 m/s in the shared space.
  - `world.evChargers` holds up to 6 charger spots beside parked cars near the spawn.
- **props.js**
  - Inside a 48 m zone around (222, 52), lanterns, bollards, generic benches/bins, bowl planters and tree grates are no longer drawn with the old models.
  - Their positions are handed over in `world.spawnRepl`. Lamp point lights and world.benches are kept.
- **spawn.js (new, called from landmarks.js buildLandmarks; skip it with `?nospawn`)**
  - Modern furniture from spawnkit.py at the handed-over spots:
    - LED columns with night glow
    - stainless LED bollards
    - oak/anthracite benches
    - 3-way sorting bins
    - corten planters with seat edges, small spruces and shrubs
    - slotted grates with uplights
  - Curated additions:
    - 3 benches with bins facing the tree
    - 3 extra planters
    - a bike-share dock with 5 bikes at the main-building corner
    - EV chargers on Lindstedtsvägen
    - a glass bike shelter with a sedum roof and bikes south of the spawn
  - Colliders for all solid pieces. Bench and planter seats go to `world.poiSeats` and a waiter to `world.poiWaiters`.
  - Paving detail:
    - a translucent speckle of darker setts (summer only; snow hides it in winter)
    - tactile pads at the Entré doors
    - manhole covers
  - Christmas tree:
    - the `xmastree` geometry is swapped at runtime for a branchy spruce: 2 interleaved layers of drooping V-section fronds with normals tilted outward, so the snow shader only dusts it and green reads
    - baubles and an oak ring base
    - the bulbs are re-strung on the frond tips, the star is moved up, and the tree has a collider
  - `window.__spawn.groups` holds the per-model meshes, for A/B profiling.
- **buildings.js / bstyle.js**: `S.glassDoor` draws doors with the shopfront glazing. KTH Entré now has glazed anthracite doors.

## Google Maps reference (satellite, Dec 2026; Street View does not render headless)
- The plaza from Entré to the Lindstedtsvägen junction, and down Drottning Kristinas väg, is one light-grey granite field with scattered darker stones and no bands or kerbs.
  - This matches the new living-street paving. The speckle replaced the invented granite bands and slot drains I had added first.
- A tall slender object stands on a triangular plinth in the middle of the plaza at about (204, 46), casting a roughly 10 m shadow. It is not modelled. My curated bench at (205.8, 46.6) is close to it.
- Long bike rows run along Osquars backe by the main building and along Drottning Kristinas väg by 7-Eleven. Only the dock at the corner was added.
- Round clipped trees stand on Lindstedtsvägen east of the junction. They are not added.

## Perf (headless M2; lockScale 0.87; spawn view; the machine was shared with a render job, so numbers are noisy)
- `?nospawn`: about 51.9 fps. With spawn.js: about 49.6 fps. That is about +0.9 ms (about 4.5 %) and about 45 extra draw calls.
- Hiding all spawn.js meshes brings it back to parity. The remainder is the extra sitters near the spawn.
- Small pieces skip the shadow pass. Each model is drawn with a single instancedGLB call.

## Still weak
- The ivy reads as brown stains in winter (winter.js, not in my scope).
- KTH: A has sparse windows.
- The plaza pylon and the long bike rows along Osquars backe are not built.
- The sett-pattern fan at the junction (angle pattern) is visible from above in summer.
