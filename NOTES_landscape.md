# Landscape / ground / atmosphere notes (round 2)

Owner files: src/terrain.js, src/sky.js, src/far.js, src/props.js (greenery), src/main.js (applySky, boot), src/post.js,
data/far/* (preprocessing), public/far/* (generated).

## Data sources
- Campus streets/landuse: OpenStreetMap (ODbL) via Overpass (public/osm.json, osm2.json; existing).
- City around the campus (data/far/): OpenStreetMap (ODbL) via Overpass — landuse/natural/leisure/water/coastline
  (q_land.txt, q_rel.txt) and buildings (q_bld.txt); fetched with data/far/fetch.sh (generic User-Agent).
- Elevation: Mapzen/AWS Terrain Tiles "terrarium" z13 (public domain / open data, s3://elevation-tiles-prod),
  5x5 tiles stitched into data/far/dem13.npy.
- Rebuild: `cd data/far && python3 build_far.py` -> public/far/dem.bin (601x601 Float32, 20 m, +-6 km, metres a.s.l.),
  land.png (4096^2 landcover paint), far.json (7.8k simplified buildings outside the campus box, 26k tree points).

## Milestones
1. Ground rewrite (terrain.js): 25 cm class mask (lawn / asphalt / loose / paved) + 50 cm colour + pattern canvases,
   thresholded in the shader for crisp AA edges; slabs/setts aligned per way, asphalt aggregate + repair patches,
   gravel speckle, lawn mowing stripes along the long side, dry/lush blotches, daisies, worn lawn edges, stone edging.
   Canvases are blurred once before upload (removes the staircase edges of huge canvas paths).
2. Kerbs with height (granite, mitred, dropped at crossings/inside carriageways), zebra + cycle crossings at every
   footway x road intersection, dashed centre lines on wide two-way roads; all merged per 120 m chunk + distance culled.
3. Mulch beds with edging along building walls that face lawns; implied slab sidewalks along non-service roads;
   water with fresnel/ripples and a shaded shore band.
4. Camera-following grass field: one draw, 36 m wrapped tile, 9 blades/tuft, placed on the DEM in the vertex shader,
   gated by the lawn mask. Blades shortened to 0.08-0.32 m; prop grass clumps cut to ~40% (tidier mown lawns).
5. Sky (sky.js): own dome — deep-blue zenith, haze band, sun glow/disc, drifting fbm clouds lit from the sun side;
   keyed by sun elevation (night/twilight/golden/day). A desaturated copy feeds PMREM so shade is airy, not navy.
   Fog = sky haze colour (gentle aerial perspective).
6. City around the campus (far.js, new): DEM terrain (20 m inner grid to 2.4 km, 80 m outer ring to 6 km) painted
   with the landcover map + detail noise, blended into the campus DEM over 200 m; sea/lakes as one water plane
   (Brunnsviken, Lilla Värtan, Saltsjön via coastline flood fill); 7.8k extruded block buildings in a Stockholm
   facade palette with a procedural window shader, merged per km cell (~60 draws); 26k camera-facing billboard trees
   (broadleaf / conifer sprites painted on a canvas) in 3 instanced draws. Campus DEM is relative to the origin, the
   far DEM absolute: offset computed at load (~34.3 m).
7. Landcover underlay: the campus OSM extract has no multipolygon relations, so Lill-Jansskogen and other big parks
   were rendered as paving. The city landcover map is now painted under the campus ground (forest / park) and
   props.js plants real 3D trees there (jittered 7.5 m grid) plus a forest floor (procedural ferns, shrubs,
   mossy fallen logs) in OSM woods and the underlay forest.
8. Ground colour-bleed fix: near a class edge the shader fetches colour ~0.8 m inside its own class (mask gradient),
   so paths no longer get a green halo.
9. Lighting: night readable (blue moonlight 0.75, hemi floor 0.55, night exposure 0.85), shade lighter and less
   navy (env copy saturation 26%, hemi 0.55+1.5*day, env 0.5+0.16*day).

10. Tree pits (dark mulch squares) under the ~710 avenue trees on paving; fallen-leaf cards smaller, fewer and kept off
    paths.

## Still weak
- Billboard far trees read as lollipops from mid-air; far buildings are flat-roofed blocks (fine at >500 m).
- Shade under dense crowns on paving is still quite dark; the forest floor gets full lawn grass (no leaf-litter class).
- The day cycle is a symmetric 6-18 h model, so 19:30 is already night (no Stockholm summer evenings).
- Underlay greens have soft ~3 m edges (city map resolution) where they meet campus paving.

## Performance (bench.py, DPR 2, 5 views, auto preset, M2)
- Before round 2 (perf agent): 57.0 fps, 673 draws, 3.2M tris.
- After far landscape: 53.2 fps / 697 draws / 3.3M tris; after underlay forest + forest floor: 54.1 fps / 693 / 3.5M; final (grass 9 blades, colour-bleed fix, pits): 53.7 fps / 695 / 3.5M.

## Debug hooks
- `window.__kth.LT = {sun, hemi, env, exp}` live light multipliers.
- `window.__kth.ground.uniforms.uDbg.value = 1` shows the class mask, 2 the mask UV grid.
- `window.__kth.camOv = [px,py,pz, tx,ty,tz]` overrides the camera (aerial screenshots); `null` to release.
