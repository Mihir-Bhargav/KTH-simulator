# People workstream notes (characters / crowd)

Owner files: `src/people.js`, `src/peopleRig.js` (new: procedural skinned characters, vehicles, dog, animation), `people-lab.html` (dev-only character lab page, not linked from the game).

## Requests to other owners
- **props.js (benches)**: please expose the final bench list so people can sit on the real benches:
  `world.benches = benches;` right after `instancedGLB(scene, models.bench, benches);`
  (items `{x, y, z, yaw}`; bench front = local +Z, seat top ~0.48 m, which is what people.js assumes).
  Until then people.js recomputes OSM benches with the same facePath rule (the generated park benches are missed).
- **main.js**: nothing required. The old placeholder legs in main.js (legL/legR) are removed by `player.clear()`; the
  `legL.rotation.x = sw` lines in frame() are now dead code and can be deleted at leisure.

## Milestones
- **M1 (rig + crowd rewrite)**: `src/peopleRig.js` builds every person as ONE flat-shaded, vertex-coloured SkinnedMesh
  (~3.4k tris, 20 bones) from lofted rings: torso/sleeves/legs with garment layers, hem bands, front zip, quilted puffers,
  long coats with skirts skinned to the thighs, hood bunched behind the neck, scarves, beanies (pompom), caps, helmets,
  9 hair styles (messy tufts, long curtain, bob, ponytail with its own swinging bone, bun, curly, buzz, bald), beards,
  glasses, faces (nose/ears/eyes/brows/mouth), Kanken / backpack / tote (own swinging bone) / sling bags, phone/cup/book props.
  Baked AO (darker low + down-facing facets) and cloth wrinkle jitter.
  Procedural animation: idle (breathing, weight shift, glances), speed-matched walk -> run blend, jump (rise/fall), landing
  crouch (leg IK), turning lean, head following the camera; bike riding with 2-bone IK onto rotating pedals + handlebars;
  e-scooter stance; sitting; phone / cup / book / talking gestures / dog leash overlays.
  Vehicles: city bikes (step-through or diamond, fenders, rack, basket, lamp, spoked wheels, crank + pedals), rental
  e-scooters, dogs (trotting legs, wagging tail) with a sagging leash line.
- Crowd: ~70 solo walkers / pairs / trios (talking, glancing at each other), 4 joggers, 4 dog walkers, 15 cyclists,
  5 e-scooters, ~16 bench sitters (real OSM benches, reading/phone/coffee/chatting pairs), 7 chatting clusters,
  6 people waiting on phones. Keep-right lateral offsets, smooth steering, path-type preferences (peds avoid roads,
  cyclists prefer cycleways/roads), personal space around the player, agents >250 m away are recycled 90-190 m from
  the player so wherever you go there are people. Pose LOD beyond 90 m. Cost ~1 ms/frame CPU for ~130 people.
- Suggestion for main.js (lead): the Stanford reference frames the character larger; a chase distance of ~4.3 m with
  lookAt at y+1.45 (instead of 6.2 / 1.55) would show the character detail much better.

## M2 (people agent)
- Hero: larger hood bunched behind the neck (bigHood), shorter hem, Kanken removed to match the reference
  (plain maroon hooded jacket, jeans, white sneakers). Fringe of chunky locks, better mouth/ears.
- Beanies: rebuilt profile with a proper cuff; hair under hats is a short band only (no poke-through).
- Bike: stopped riders put the left foot down; front/rear lights (emissive, brighten at dusk) and a
  player headlight SpotLight (always in scene, intensity 0 by day, so toggling B never recompiles shaders).
- Crowd: chat clusters/waiters no longer spawn on roads; light pairwise separation so pedestrians
  do not walk through each other; cyclists sometimes coast.
- Perf: pose updates every frame <40 m, every 2nd 40-90 m, every 3rd beyond; shadows off beyond 50 m;
  low-poly LOD geometry (~2.0k vs ~3.3k tris) swapped in beyond 60 m. Crowd hook ~1.0 ms/frame for 154 people.
- Lab: people-lab.html?scene=lineup&lod=1 shows the LOD meshes; &lookX= offsets the hero camera.
