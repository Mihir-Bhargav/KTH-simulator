# Core landmark: KTH main building, Borggården gate, crest, flags

## What was wrong
- OSM maps the 1917 main building as KTH: E (way 8107989) + KTH: D (relation 4238189). KTH: D was missing from
  public/osm.json, so the east wings and the whole gate range were absent (an empty plaza where they should be).
  The arch passage was a zero-width shared edge between the two.
- The crest sat on the pavilion front; the flags stood at the Entré, left of the crest.

## Footprint surgery (landmarks.js `patchFootprints`, called from buildBuildings before footprints are read)
- KTH: D added from its outer ring (projected coordinates hard-coded in `D_RING`, passage vertices removed).
- KTH: E split into: **wing** (keeps id 8107989, 4 levels, `kth:part=wing`), **pavilion** (id 9100000001, 5 levels,
  the plaza corner block) and **gate range** (id 9100000002, 3 levels, ring (260.7,30.9)(289.3,42.2)(296.9,30.8)(263.8,17.4)).
- `CORE.gate` = frame of the gate: F (275.2,36.5) is the arch axis on the front facade, T is along the facade, N points
  out to the forecourt. `at(t,n)` / `tn(p)` convert. rI 3.6, springing 3.3 m, fence at n = 24.9.
- bstyle.js `kthPart()` sets the style of each part. buildings.js got small hooks: `S.custom` (a facade replaced by
  `customFacade`), `S.fHs` (per-floor heights), `S.fwin` (per-floor window override), `S.blank` (no windows around the
  crest), `S.recOps` (records openings in `CORE.ops` so ivy avoids windows), `S._colliders` (split collider).

## Gate range
- `gateFacade`: brick bands, round arch (rI 3.6), projecting archivolt with granite imposts and kerb stones, small
  arched ground windows / first-floor windows only outside the arch strip / full top row, corbelled stone ledge over
  the arch. The same on the court side.
- `BESPOKE.gate`: brick passage side walls with granite skirting, copper cupola (arched louvres, pyramid cap, finial)
  on the ridge, colliders split either side of the passage so you can walk through.
- `vault()`: barrel vault with a procedural mosaic texture (dark blue, turquoise scallops, gold lines) and two hanging
  lanterns that light up at night.
- `gateDressing`: dark granite gate piers and end piers (with urns), iron railings with spear tops (fence OSM ways
  185092537 / 185092539 are skipped in props.js), two open gate leaves, two 18 m bronze flagpoles with Swedish flags
  (#006AA7 / #FECC00, vertex-shader wave with matching normals) either side of the arch at t = +-4.4, n = 10.5,
  bollards, planters, granite blocks, setts painted on the forecourt and in the passage. Everything is merged into 2 meshes.
- Poplars: the two OSM trees in the forecourt (261.2,46.9) and (277.8,53.3) use the new `t_poplar.glb` (blender/veg.py
  `poplar`). Other trees inside the forecourt are removed (props.js).

## Crest
- On the wing's short south end, beside the pavilion: (229.3,39.6), facing south-south-west, centre 12.9 m above the
  wing base, scale 1.85 (ring about 3.7 m). Windows are blanked around it. The night spotlight is kept.
- blender/core.py `crest`: an original design. Open double ring with a beaded band, 'KTH', 'VETENSKAP / OCH KONST',
  and a crown 1.5x larger. Build: `/Applications/Blender.app/Contents/MacOS/Blender -b --python blender/core.py -- crest flag`.

## Pavilion
- 5 levels with an oculus mezzanine, stone relief panels between the top-floor arches, a steep truncated hip roof
  and a clock lantern on the flat top.

## Ivy
- `ivy()`: one alpha-tested mesh of 0.3 m leaf cards from a canvas ivy-leaf texture. Patches are noisy blobs on the
  wing south end (right of and below the crest, which stays clear), along Osquars backe, on the upper left of the
  pavilion front with hanging tongues, and as a strip up its right corner. Windows recorded in `CORE.ops` stay clear.

## Perf
- bench.py core_after: MEAN 53.9 fps, p95 23.1 ms, 694 calls (the baseline was about 53 fps).

## Gate end-pier statues (Carl Milles' granite guardian dogs)
- Millesgården ("Carl Milles in Stockholm"): "The entrance to the main building is guarded by two dog-like figures
  inspired by Cerberus from Greek mythology." They stand on the tall granite end piers of the Borggården fence.
- blender/statues.py -> public/models/cerberus.glb (metaball sculpt -> voxel remesh -> chisel noise -> decimate, ~4k tris,
  faces +X, base slab). landmarks.js `gateDressing` merges it (scale 0.92) into the granite Pieces mesh on both end piers
  (no extra draw call; the winter snow shader caps it), head towards the arch on each side.
- End piers raised from 2.3 to 2.95 m (photo 7: a course taller than the gate piers). Planters in front of the fence are
  now round timber tubs with spruce sprigs and red flowers (merged); one bollard in front of each (was 4 at +-3.4/7.2).
