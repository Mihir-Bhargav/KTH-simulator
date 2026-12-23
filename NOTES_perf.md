# Performance / rendering workstream notes

Measured with headless Chromium (Playwright, ANGLE Metal on the Apple M2), viewport 1440x900 at devicePixelRatio 2
(= a retina MacBook window), 5 fixed views (plaza, plaza reverse, street at 10:00, park at 16:00, dusk at 19:30).
"sync" = one frame rendered with a GPU readback (true GPU+CPU cost, not capped by vsync).
Bench scripts: `/private/tmp/claude-501/s/760852484897/scratchpad/perf/{bench.py, exp2.py, inv.py, shot.py}`.

## Numbers
| | avg fps | p95 frame | sync | draw calls | triangles |
|---|---|---|---|---|---|
| before (DPR 2, composer + UnrealBloom + MSAA4 half-float) | 14.7 | 78.8 ms | 71.8 ms | 2025 | 6.0 M |
| after, same full retina res (scale locked 2.0, MSAA4, 4k shadows, AO) | 27.7 | 37.5 ms | 36.4 ms | 771 | 3.8 M |
| after, scale locked 1.0 (all high features) | 54.0 | 20.1 ms | 21.0 ms | 759 | 3.8 M |
| after, default `auto` (dynamic resolution ~0.85-1.1 + pressure ladder) | 57.0 | 22.0 ms | 19.9 ms | 673 | 3.2 M |

## Where the time went (profiled by toggling, before -> after)
- Fill rate at DPR 2: MSAA4 half-float scene target (~10 ms), UnrealBloom at full res blending into the MSAA target (~6 ms),
  separate grade pass + OutputPass (~7 ms). -> new lean pipeline `src/post.js`.
- Geometry / draw calls: leaf cards (5 M tris total, 1405 tiny instanced meshes), parked cars (9 draws per car chunk),
  bark (1.1k tris per tree, drawn to 900 m), building trims to 630 m, bikes, people to 230 m. Shadow pass ~5 ms.
- Minimap re-stroked every OSM way every frame (CPU); PMREM env regenerated every 0.15 h (21 ms hitch).

## What changed
- `src/post.js` (new): scene -> MSAA half-float RT with resolved 32F depth; half-res SAO-style AO (8 taps, angle-biased,
  depth-aware 5x5 blur, fades out 70-140 m); bloom at 1/4..1/16 res (soft threshold, tent upsample); ONE final pass does
  AO, bloom, exposure, Neutral tonemap, sRGB, grade + vignette straight to the canvas. Replaces EffectComposer chain.
  Debug: `__kth.post.opts.debugAO = true` shows the AO buffer.
- `src/main.js`:
  - Dynamic resolution (render scale within the preset's range, 1 s windows, cautious upscaling).
  - Quality presets `auto` (default) / `high` / `medium` / `low`, key **G** or click the HUD label, saved in localStorage.
    `auto` = high + a pressure ladder when even the lowest scale cannot hold ~55 fps: shadow map every 2nd frame ->
    MSAA 2x -> 2k shadow map / lower scale range; it climbs back when there is headroom.
  - **F** toggles an fps / draws / triangles / scale overlay.
  - Shadows: frustum centred 40 % ahead of the player in the view direction, snapped to whole shadow texels (no edge
    crawl when walking); manual shadow-map updates (`shadowEvery` per preset).
  - applySky allocation-free; PMREM env regenerated only when the sky visibly changes (0.12 h near sunrise/sunset,
    0.6 h otherwise).
  - Minimap painted once to an offscreen canvas, blitted rotated (and only when the player moved/turned).
  - `renderer.compileAsync` before PLAY is enabled (no shader-compile stall on the first frames).
  - Unfocused window renders at half rate (second copy / other tabs stay responsive).
  - HUD text only written when it changes; Sky `turbidity` deprecation removed (same look: mie 0.002).
  - Removed dead placeholder leg animation; chase distance 4.4 / lookAt y+1.45 kept.
- `src/models.js` (instancedGLB, used by props/cars):
  - Per-instance dynamic LOD for `Foliage` (full < 60 m, 40 % cards < 170 m, 15 % < 280 m, 7 % beyond; kept cards are
    enlarged so canopies keep coverage) and `Bark` (full < 90 m, trunk + main limbs < 170 m, 5-sided post beyond).
    Instances are re-partitioned when the camera moves 4 m; bounding spheres fitted per level.
  - Sparse lists get bigger chunks (fewer draws); tiny parts (lights, plates, handles) stop casting shadows and hide
    beyond 90 m (glow/light materials exempt); untextured plain parts of a model are merged into one vertex-coloured
    `Misc` material by default (keeps Paint/tinted/Glass/Glow/Light/Flag separate; skipped when mapMat is given).
  - `collapsedParts / collapsedModel` exports.
- `src/cars.js`: parked cars use collapsed parts (Paint, Glass, Misc; parked cars no longer light up at night) and
  maxDist 260 (was 380); moving cars built from collapsed parts (Paint, Glass, HeadLight, TailLight, Misc).
- `src/props.js`: bikes maxDist 140, racks/bins 160 (were 200).
- `src/buildings.js`: instanced trim detail chunks hidden beyond 230 m (was 520).
- `src/people.js`: walkers hidden beyond 170 m (was 230), statics 170 m (was 200).

## Remaining / ideas
- Geometry floor is ~15 ms at render scale 0.5 (vertex + draw bound): next big wins would be impostors for far trees,
  a real LOD for parked cars, sharing one bone texture for all people (155 skinned meshes upload bone textures every
  frame), and splitting building trims into near/far by size.
- Shadow pass ~4-5 ms with 4096 map: a static-shadow cache (re-render only when the snapped frustum moves) plus a
  small dynamic map for people/cars would halve it.
- AO shows faint horizontal banding on flat ground inside shadowed areas at very close range (hidden in practice).
- Shadowed areas read very dark navy (env intensity 0.16 / hemi): the Stanford reference has lighter, warmer shade;
  consider hemi ~0.6 by day or a slightly brighter environment.
