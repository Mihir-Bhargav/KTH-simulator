# Buildings workstream notes

## Milestone 1 (facade grammar v1)
New files: `src/bgeom.js` (compact merged/instanced builders), `src/bstyle.js` (style grammar + palettes + landmark specs).
Rewritten: `src/buildings.js`, `src/textures.js` (all textures are canvas-painted, original; no downloads yet).

- Every facade now has real relief: openings are cut into the wall (piers / spandrels), with reveals 0.2-0.7 m deep,
  stone sills, surrounds, hoods, stepped pediments, brick/stone arches with voussoirs + keystones + imposts,
  plinth (ashlar textured sweep), belt courses, floor bands, cornices (mitred profile sweeps), modillions,
  pilasters/lisenes, quoins, balconies (slab + railings), doors with steps down to the terrain, shopfronts on
  street-facing ground floors, party walls detected (blank firewalls), curved facades resampled into one chord per bay.
- Roofs: straight-skeleton hip / mansard (planar split at profile breaks), soffit + fascia overhang, ridge/hip caps,
  chimneys, dormers, gabled rectangles with rake boards, flat roofs with coping/parapet and plant.
- Glazing: one procedural shader (frames, mullion grids, arches, blinds, curtains, timber doors with panels,
  shopfronts), in `windowMaterials` so night glow still works (per-window lit flag, ~45 % lit).
- Styles: `kth` (1917-30 dark brick, granite plinth, small-paned windows, red tile / copper roofs),
  `hosp` (1899 red brick + white trims), `stucco` (3 eras of Stockholm stone-city plaster blocks, 16 palettes),
  `func`/`brickres` (1930-60s), `modern` (3 variants), `brutal`, `church`, `shed`, plus bespoke landmark specs
  (KTH: A corten with staggered deep-framed windows, KTH Entré, KTH: E, Biblioteket, Nymble, Arkitekturskolan,
  KTH: Administration, churches).
- Exports unchanged: `buildBuildings(scene, osm) -> {colliders, named, walls}`, `Bucket`, `box`.
- Detail meshes (glazing + instanced trims) are distance-culled per 160 m chunk via `window.__hooks`.

## Requests for the lead (main.js) — lighting makes facades wash out
Facades in direct sun read almost white and the distance is very hazy, which hides most of the relief.
(first guesses superseded by the update below)
- fog near 380 -> ~650 (and a less white fog colour) so 100-300 m blocks keep their colour
- consider an AO pass (three `GTAOPass` / `SAOPass`) for the soft contact shading the Stanford reference has; the
  geometry now has real recesses for it to work on.

### Update (root cause found)
The wash-out comes from the **environment map**: the PMREM of the Sky shader is very bright, so
`scene.environmentIntensity = 0.1 + 0.4*day` (0.5 at noon) floods every surface with sky light and flattens sun/shade;
exposure 0.29 then compensates. Tested at runtime (11:00):
`scene.environmentIntensity` day value **0.16** and `renderer.toneMappingExposure` day value **0.42** (sun 2.6, hemi 0.5 unchanged)
-> facades get proper sun/shade contrast, glass reads deep navy like the Stanford reference, colours stop clipping.
i.e. in applySky: `scene.environmentIntensity = 0.06 + 0.10 * day; renderer.toneMappingExposure = 0.42 * day + 0.55 * (1 - day);`

## Milestone 2
- Gabled roofs for tagged `gabled`/`half-hipped` rectangles plus some sheds/hospital pavilions (gable triangles in wall material, rake boards, fascia, soffit, ridge cap).
- Ridge + hip caps on all skeleton roofs (instanced), copper caps on KTH tile roofs; muted copper/tile colours.
- Cornice modillions/dentils on stucco + KTH Administration.
- Brick lisenes/pilasters are now textured brick blocks (not flat instanced boxes).
- Albedo taming: plaster/trim colours capped (~0.6 linear max) so sunlit facades do not clip.
- colliders[] now also carry `style` (extra field, harmless).
- Night verified at 22:00: ~45 % of windows glow warm, arches + doors included. No console errors; build ~1.3 s, 547 footprints / ~69k openings.

## Milestone 3 (NaN fix + extras)
- NaN positions (168 bld:* meshes) came 100 % from `dormer()` in buildings.js: its local `P(uu, yy, d)` helper was called as `P(e, uu, yy, d)` (shifted args -> NaN). Fixed; headless scan now: 0 meshes with NaN, 0 NaN/boundingSphere warnings. Dormers render for the first time as a result.
- bgeom.js MB.vert keeps a cheap non-finite guard that records offenders in `globalThis.__bldNaN` (id -> count, call-site -> count) for future scans.
- Shopfronts: fascia sign board + light lettering strip, and ~65 % get a sloped fabric awning with valance (instanced, palette from seed).
- KTH: A corten toned down to #80432a (dark rust).
- Bays whose outside is covered by an adjoining/overlapping footprint get no openings up to that building's height (no doors either).
- Headless tour of all 38 named buildings: no errors; visuals OK.

## Round 2 (2026-12-22)
Goal: Stanford-sim level richness campus-wide + landmark fidelity. Round-1 sources backed up in
`/private/tmp/claude-501/s/760852484897/scratchpad/b2/src_round1/`. Reference photos (Wikimedia) in `.../b2/ref/`.

Campus-wide (bstyle.js / buildings.js / textures.js)
- Palettes: 20 saturated stucco pairs (ochre, terracotta, oxblood, apricot...), warm STONE ashlar pairs, func pairs with HSV jitter,
  per-building brick firing tint; building:colour tags mapped through COLNAME (pigment names, not raw CSS); copper #6aa48c.
- New wall texture `stone` (random-length drafted ashlar courses). KTH brick re-tuned (purple-brown headers, 6 % pale bricks).
- Stucco: 30 % of era 0/1 blocks are stone; piano nobile floor (taller, aedicule surrounds `tri`/`seg` pediments, aprons);
  tall arched triple windows (35 %, also 1/3 of tall kth blocks); frieze panels or medallions with garlands; balustraded parapets;
  octagonal corner turrets with copper bell cupola + finial (33 buildings); seam/tile/copper roof mix.
- Gables: general straight-skeleton gables (any triangular end face, not only 4-corner footprints) with attic oculus,
  or crow-stepped gables (kth / brickres / hosp). Gable odds by style.
- Fixes: plinth lowered on kth, basement windows where the ground falls > 1 m (no tall blank plinths on slopes);
  shopfront glass/sign/awning now sit right above the shop window (no floating awnings).
- Landmark hooks: `S.groundCol` (granite ground floor), `S.arcade` (open round-arch loggia on edges facing a point),
  `S.spandrel` (coloured spandrel panel between windows), `S.ribbon` (ribbon windows), `S.staggerAmt`, `S.bespoke` ->
  `bespoke(kind, ctx)` in landmarks.js (towers / canopies / pavilions built with the same wall/opening helpers).

Landmarks (bstyle landmark() rewritten + landmarks.js BESPOKE)
- KTH: E (1917 main building): granite ground floor with arched windows, loggia arcade towards the Borggarden steps,
  clock tower at the top of the court axis (~(312,-78)): arched belfry windows, corbel table, clock faces, tile pyramid,
  copper drum, bell dome, lantern, spire + gold ball. OSM only has the west wing, the other wings are still missing.
- KTH: A (Tham & Videgard 2015): corten oval, wide staggered windows, floor bands, corten penthouse box with glazed end, glass roof rail.
- KTH Entre / Openlab / IVL: 1930-40s brick pier block (projecting piers each bay, 3x3 pane windows, tile hip roof, copper fascia);
  Entre adds orange-red spandrel panels and a continuous dark steel canopy over the glazed ground floor.
- Biblioteket: tall arched hall windows, arched top floor, tile roof, copper roof lantern, glass entrance pavilion with deep canopy.
- Nymble: white flat-roofed functionalist block with ribbon windows, entrance canopy on posts, roof terrace rail (was pitched/arched).
- KTH: Administration (old Red Cross hospital): apricot render, granite base with arched windows (granite voussoirs), lintel hoods,
  black hip roofs, stair tower with belvedere rail and copper lantern.
- Arkitekturskolan: concrete grid of small deep windows + copper-green canopy.

Perf
- Instanced trim/metal boxes are now split: small or slender pieces (jambs, balusters, corbels, rails, keystones) go to
  `trimS`/`metalS` meshes drawn only within ~95 m (+chunk slack) and cast no shadow. Instanced trim tris in a spawn view: 4.07 M -> 0.59 M + 3.48 M (short range).
- bench.py (auto, 1440x900 dpr 2): mean 53.9 fps, sync 19.8 ms, 665 calls, 3.23 M tris (baseline 57.0 / 19.9 ms / 673 / 3.2 M).
  Sync frame cost equals baseline; the fps gap is mostly the pressure ladder settling differently run to run
  (landscape agent was editing terrain/props at the same time).
- Build: 547 footprints, 71 k openings, skeleton ok 428 / failed 0, ~1.6 s.

Still weak / next
- Main building: only the OSM west wing exists; the north/east wings around Borggarden and the real tower position are approximate.
- KTH: A windows are limited by the short facets of the oval polygon (no truly continuous curved facade).
- Bespoke pieces are simple (no clock hands detail at distance, no lettering, no external stair at Arkitekturskolan).
- Free-camera tour points sometimes land inside buildings (tool issue, not geometry).
