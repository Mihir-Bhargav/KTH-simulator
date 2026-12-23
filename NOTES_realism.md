# Realism / material pass

Owner files: src/main.js, src/post.js, src/terrain.js, src/props.js, src/models.js, src/textures.js, src/sky.js, src/far.js,
index.html. Technique list: the 12-step shader guide (noise, normal, roughness, AO, soft shadows, SSS, reflection,
caustics, Fresnel rim, fog, bloom, tone mapping). Screenshots: `/private/tmp/claude-501/s/760852484897/scratchpad/real/`
(`views.py <tag> [views] [js]` shoots plaza / gate / avenue / park / aerial / dusk / night / close / forest / back in one load,
`SEASON=winter` for the winter look, `cmp.py` makes side-by-side crops into `cmp/`).

## Shared hook for other files: `RU` + helpers in textures.js
- `RU` (uniform objects): `tRN` 256^2 tileable value noise (R 4 cells, G 8, B 16, A 32), `tRH` ground height (half float,
  linear; set by terrain.js loadTerrain), `uRH` (x0, z0, step), `uSunDir`, `uSunCol` (sun colour x intensity), sky colours
  `uZen uHor uHaze uCloud`, `uRTime`, `uReal` (x weathering + ground relief, y glass reflection, z translucency, w wet ground).
  main.js applySky fills the sun / sky values every frame. Debug: `__kth.RU.uReal.value.set(0,0,0,0)` = everything off.
- `REAL_PARS` GLSL: `rGround(xz)` ground height, `rSky(dir)` analytic sky (same keys as sky.js) incl. a reflected neighbour
  roofline band and sun glint, for mirror reflections.
- `realVertex(sh)`: adds `vRw` / `vRn` world position / normal varyings (instancing aware) + RU uniforms.
- `weatherMaterial(mat, kind)`: world-space weathering on any MeshStandardMaterial (kind 0 plaster, 1 brick, 2 dressed stone,
  3 tile roof, 4 metal roof, 5 flat roof, 6 trim). Already applied inside wallMat / roofMat / trimMat.
- `translucentMaterial(mat, strength)`: back-lit glow (fake SSS) when looking towards the sun through it.
  **For landmarks.js (not edited here):** the Swedish flags and ivy can use it: `translucentMaterial(flagMat, 0.5)`.

## Milestones
1. Materials (01-03)
   - Walls / roofs / trims (textures.js `weatherMaterial`): world-space macro tone (11 m, 6 m, 1.4 m noise) + warm/cool hue
     drift break the 2-5 m texture tiling; rain-wash streaks under ledges; rising-damp / splash zone 0.9-1.8 m above the
     DEM; lichen on tile roofs; roughness per pixel (mortar rougher than brick faces, polished granite plinths 0.42-0.7,
     standing-seam roofs 0.32-0.9 so some panels glint). Painted stucco gets 60 % of the weathering.
   - Windows (glassMat): dark room behind the glass (lighter ceiling, darker floor and reveals) + an analytic sky reflection
     with Schlick Fresnel; each pane tilts a hair differently so reflections break up pane by pane like real glazing.
   - Ground (terrain.js): bump from a height function (recessed slab / sett joints, asphalt aggregate, gravel), wet dark
     patches on asphalt + damp gutters along road edges + wet sett joints (rough 0.38, mirror sky with Fresnel).
2. Light (04-06)
   - **Bug fixed (main.js applySky):** the shadow-texel snapping reused the light-direction vector (`L` aliased `_ly`), so
     the sun light came from a direction 90 deg off the sky's sun (shadows pointed towards the sun at noon). Lighting
     now matches the sun in the sky (south at noon, backlit scenes in the evening).
   - Soft shadows: PCF Vogel radius 2.5 texels (~11 cm penumbra with the 4k map), bias unchanged (no peter-panning seen).
   - AO (post.js): radius 1.2 -> 1.35 m (1.6 tested, trimmed for perf), power 2.4 -> 3.6, angle bias 0.12 -> 0.25 (new `opts.aoBias`): stronger contact
     creases (feet, cars, planters, window reveals) and the flat-ground banding at larger radius is gone.
   - Fake SSS: tree / shrub / hedge foliage (props.js foliageMat) and the lawn grass field glow yellow-green when back-lit.
3. Water / edges (07-09)
   - Water (terrain.js waterMaterial, used by far.js lake/sea and campus ponds): analytic sky reflection with Schlick
     Fresnel (incl. reflected far-shore band and sun glitter through the ripple normals), a third fine ripple octave close
     to the camera (fades out by 90 m). Far water gets a lighter shallow band and animated foam along the shore, found from
     the land-cover map (`opts.land` / `landR`, water colour distance at two mip levels). No Reflector: the only small
     local water is the Borggården fountain (landmarks.js, not mine) and a Reflector there would cost a second scene pass.
   - Caustics: skipped (no visible pond beds in my files; the fountain basin is landmarks.js).
   - Fresnel rim: far buildings (far.js) get a thin cool sky-coloured rim at grazing angles (0.035 x haze).
   - Kerbs: granite weathering (kind 2): glossier worn tops, darker damp faces.
4. Camera (10-12)
   - Height fog in the final post pass (post.js): analytic exponential density (falloff 30 m, thicker towards the water /
     low ground), density from main.js (more with low sun and at night), sun in-scatter: the air glows sun-coloured when
     looking towards the sun. Applied on top of the existing FogExp2; sky pixels get 35 %.
   - Bloom: still emissive-only by day (threshold 1.8); at night threshold 1.25 / strength 0.34 so lamps and lit windows
     get soft halos.
   - Tone mapping: A/B tested ACES filmic (x0.8 exposure) vs Neutral at plaza noon, avenue, back-lit 17:00, dusk, night,
     gate: ACES is flatter, darker in the mid-tones and desaturates brick / foliage; night goes muddy. **Kept Neutral.**
     The switch stays in post.js for tests: `__kth.post.uniforms.uTone.value = 1; uToneK.value = 0.8`.

## Performance
- Machine is shared (user Chrome + other agents' headless runs): absolute numbers drift +-30 %. Use interleaved A/B:
  `real/ab.py "<js A>" "<js B>"` (same page, same views, alternating, scale locked 1).
- Costs measured that way (1440x900): weathering 1.07 ms -> 0.24 ms after the far cut-off (beyond 110 m only the macro tone,
  one fetch); AO radius 1.6 -> 1.35 m (0.4 ms at 1.6); height fog 0.5 ms; glass / translucency / wet / water ~0.
  Glass + puddle reflections are branch-skipped when their weight is ~0.
- bench (auto, dpr 2, 5 views): summer 53.3 fps / p95 22.2 / sync 21.3 ms, winter 53.7 / 24.1 / 21.8 (before the pass:
  53.9 / 23.5 / 20.4 with fewer draws: 697 vs ~740-790 now because other agents added content).
- Shader bug fixed: `rA` was out of scope in the metal-roof roughness branch (console error) -> declared before the branch.

## Still weak
- Window reflections are an analytic sky, not the real surroundings (no SSR); on very grazing views panes can read bright.
- Wet asphalt patches are random noise blobs (no real puddle geometry); in winter they sit under the snow blend.
- Fountain / pond caustics and a true planar reflection were not done (landmarks.js owns the fountain).
- AO multiplies the lit colour (not only ambient), so sunlit creases darken slightly too.
