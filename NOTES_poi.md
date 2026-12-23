# POI / student-life core (poi.js), 2026-12-23

Entry point: `buildPOI(scene, world, models, hooks, osm)` in src/poi.js, called from landmarks.js `buildLandmarks` (try/catch).
Add `?nopoi` to the URL to skip it (A/B perf).

## Entré sign fix
- Cause: the props.js door signs sat 0.04 m off the wall line, inside the 2.2 m-deep steel canopy (BESPOKE.entre) and between the 0.24 m brick piers.
- poi.js removes the two 1.9 m props "KTH ENTRÉ" planes near (207,32) at runtime (scene traverse: PlaneGeometry with a 512x256 canvas map).
  Every other small props KTH door sign is pushed 0.43 m out onto a dark standoff plate.
  **props.js owner:** you can drop the big Entré signs at the source, or move every sign out of the wall relief. The runtime patch is then a no-op.
- New items:
  - "KTH | Entré" backlit board standing on the canopy edge over the doors, centred about (209.5,32.9).
  - "KTH ENTRÉ" two-sided blade sign on the east corner pier.
  - Lit wayfinding pylon on the plaza (services, hours, arrows to Borggården, Biblioteket and T Tekniska högskolan).
  - Door plaques with the hours (Mån–Fre 8.00–16.30) and the street-number band "Drottning Kristinas väg 4".

## Cafés / restaurants (OSM amenity nodes)
| name | facade point | notes |
|---|---|---|
| Café Entré | west half of the Entré plaza front, about (201,29.5) | canopy lettering, hanging cup disc, 2-row terrace with wind screens, string lights, A-board |
| La Campus | (173.7,39.6) | pizza/burgare/thai, striped awning, 4 tables, string lights |
| Östra Bageriet | (169.9,136.9) | next to the metro pavilion |
| THS Café (Nymble) | (116.4,-47.0) | |
| Restaurang Nymble | (124.3,16.8) | |
| KTH Stories | (253.2,-64.9) | |

- Seats go to `world.poiSeats`, and people.js seats up to 26 sitters (cups, phones, books, chatting).
- buildings.js `poiClear()` stops the procedural fascia and awning near the three main storefronts.

## Tekniska högskolan metro (the user said "T-centralen")
- OSM building 27735106 is skipped (`POI_SKIP` in buildings.js). It is replaced by a green steel and glass pavilion:
  - north entrance hall, about 4.7 m tall, with open doors at about (176.0,137.8)
  - lower escalator hall
  - fascia "Tekniska högskolan" with a T disc on three faces
  - painted escalator well with balustrades
  - ceiling light strips, ticket machines and a staff annex
  - T disc on a 5.4 m pole at the NW corner, plus a second T pole
  - three green vent drums, two bike-rack rows full of bikes (instancedGLB)
- Colliders: the vestibule behind the doors is walkable; the rest is solid.
- Bus-island entrance kiosks replace 176751902 and 265948019 (green glass, stairs going down, T poles).
- Six bus shelters with lit ad panels, benches and stop signs (name and lines) at the OSM bus_stop nodes. Sitters and waiters come from `world.poiSeats` / `world.poiWaiters`.
- Commuters (people.js): 12 walkers rise out of the escalator well, go through the doors and walk by A* over the footway graph to Entré, the main gate, the library and others, then return and sink back down.

## Map
- map.js draws POI markers (T, cup, fork, KTH) with labels that avoid overlaps.
- A "Student life" legend sits top-right; clicking a marker or a legend row teleports to the POI spot and faces it.
- POI entries in `world.named` carry `poi`, so the building-label pass skips them; the HUD place name still uses them.

## Perf
- POI adds about 30 draw calls and about 60k tris. Each site is merged into one mesh per material; one 2048x4096 atlas plus a glow atlas, guillotine-packed. No point lights.
- Bench on 2026-12-23, same machine state:
  - MEAN 40.1 fps with POI
  - 35.3 fps with `?nopoi`
  - The difference is noise, so the drop from the old 54 is not from POI. Other agents' changes landed at the same time (tris about 3.6 M in both runs).
