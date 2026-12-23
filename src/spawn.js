// Spawn plaza quality pass (KTH Entré / KTH: A / main-building corner, ~60 m around the spawn at (221, 56)).
// Everything here is the first thing a player sees, so it is curated by hand on top of the procedural campus:
//   - modern street furniture (blender/spawnkit.py): LED columns, stainless LED bollards, oak benches, sorting bins,
//     corten planters with seat edges and small spruces, slotted tree grates with uplights, a bike-share dock with
//     bikes, EV chargers beside the parked cars, a glass bike shelter with a sedum roof
//   - props.js hands over its generic furniture inside the zone (world.spawnRepl) so the modern pieces take the same spots
//   - plaza paving detail as one decal mesh: the speckle of darker granite setts seen on the real plaza, tactile pads at
//     the Entré doors, manhole covers
//   - the winter Christmas tree (winter.js) gets a new branchy spruce geometry, baubles and a re-strung light spiral
// Entry: buildSpawn(scene, world, models, hooks) from landmarks.js buildLandmarks. `?nospawn` skips it (A/B perf).
import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { EXTRA, instancedGLB } from './models.js';
import { pointInPoly, proj, rng } from './config.js';
import { lampNight, WU } from './winter.js';
import { foliageMat } from './props.js';

EXTRA.push('bench_mod', 'bin_sort', 'lamp_led', 'bollard_led', 'planter_mod', 'grate_mod', 'bikeshare', 'ev_charger', 'shelter');

export const SPAWN = { x: 221, z: 56 };
const nightOf = (h) => lampNight(h) ?? 1 - Math.min(1, Math.max(0, (Math.sin((h - 6) / 12 * Math.PI) * 52 + 3) / 9));
// Entré facade direction (200,29) -> (214,35): the plaza grid follows it
const UX = 0.919, UZ = 0.394, VX = -0.394, VZ = 0.919, FACADE_YAW = Math.atan2(-UZ, UX);   // yaw that turns local +X along the facade

export function buildSpawn(scene, world, models, hooks) {
  const osm = window.__kth?.osm; if (!osm) return;
  const R = rng(9021);
  const ways = osm.elements.filter(e => e.geometry && e.tags).map(e => ({ t: e.tags, id: e.id, pts: e.geometry.map(g => proj(g.lat, g.lon)) }));
  const plaza = ways.find(w => w.id === 688055116)?.pts;
  const roads = ways.filter(w => /^(unclassified|residential|tertiary|secondary|primary)$/.test(w.t.highway || ''));
  const living = ways.filter(w => w.t.highway === 'living_street');
  const segD = (x, z, list) => { let best = 1e9; for (const w of list) for (let i = 0; i < w.pts.length - 1; i++) { const a = w.pts[i], b = w.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)); best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return best; };
  const inBuilding = (x, z, r = 0) => world.colliders.some(c => !(x < c.minx - r || x > c.maxx + r || z < c.minz - r || z > c.maxz + r) && pointInPoly(x, z, c.poly));
  const addBox = (x, z, hx, hz, yaw, id = 'spawn') => {   // oriented box collider (local x half hx, local z half hz)
    const c = Math.cos(yaw), s = Math.sin(yaw), P = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
    const xs = P.map(p => p[0]), zs = P.map(p => p[1]); world.colliders.push({ id, poly: P, minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs), y: 0, top: 1.2 });
  };
  const L2W = (x, z, yaw, lx, lz) => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];
  const free = (x, z, r) => !inBuilding(x, z, r) && Math.hypot(x - SPAWN.x, z - SPAWN.z) > 2.2 + r && segD(x, z, roads) > 4.0 + r;
  const glow = [];   // LampGlow-ish materials driven at night
  // put() only collects: every model is drawn by ONE instancedGLB call at the end (fewer draw calls); options of the first put win
  const B = new Map(), groups = {};
  const fm = (m) => m.name === 'Foliage' ? foliageMat(m, models.leafAtlas) : m;
  // per-model draw options: small pieces skip the shadow pass and fade early
  const OPTS = { lamp_led: { maxDist: 260 }, bollard_led: { cast: false, maxDist: 120 }, bench_mod: { maxDist: 140 }, bin_sort: { cast: false, maxDist: 110 },
    grate_mod: { cast: false, receive: false, maxDist: 100 }, planter_mod: { maxDist: 220 }, t_spruce: { mapMat: fm, maxDist: 200 }, shrub1: { mapMat: fm, cast: false, maxDist: 120 },
    bike: { maxDist: 120 }, bikeshare: { maxDist: 160 }, ev_charger: { cast: false, maxDist: 120 }, shelter: { maxDist: 220 } };
  const put = (name, list) => { if (!models[name] || !list.length) return; const b = B.get(name) || B.set(name, { list: [], opts: OPTS[name] || {} }).get(name); b.list.push(...list); };
  const flush = () => { for (const [name, b] of B) {
    const r = instancedGLB(scene, models[name], b.list, { maxDist: 160, ...b.opts }); groups[name] = r.meshes;
    for (const [k, m] of Object.entries(r.materials)) if (/Glow/.test(k)) { m.emissive?.set(0xfff1dc); glow.push(m); }
  } };
  const at = (x, z, yaw = 0, extra = {}) => ({ x, y: heightAt(x, z), z, yaw, ...extra });
  const REP = world.spawnRepl || {};

  // ------------------------------------------------ replacements of the generic props inside the zone
  put('lamp_led', (REP.lanterns || []).map(l => at(l.x, l.z, 0)));
  put('bollard_led', (REP.bollards || []).map(b => at(b.x, b.z, 0)));
  for (const b of REP.bollards || []) addBox(b.x, b.z, 0.1, 0.1, 0);
  put('bench_mod', (REP.benches || []).map(b => at(b.x, b.z, b.yaw)));
  put('bin_sort', (REP.bins || []).map(b => at(b.x, b.z, b.yaw)));
  put('grate_mod', (REP.grates || []).map(g => at(g.x, g.z, FACADE_YAW)));
  // planters: one corten planter per old bowl, squared up to the Entré facade, seat edge (+Z local = V) to the plaza
  const planters = (REP.planters || []).map(p => at(p.x, p.z, FACADE_YAW));

  // ------------------------------------------------ curated additions
  // benches + sorting bins on the open plaza, facing the spawn / the Christmas tree
  const benches = [], bins = [], seats = (world.poiSeats ||= []);
  for (const [x, z] of [[205.8, 46.6], [209.8, 51.2], [234.6, 62.6]]) {
    if (!free(x, z, 1.3)) continue;
    const yaw = Math.atan2(SPAWN.x + 4 - x, SPAWN.z - 8 - z); benches.push(at(x, z, yaw)); addBox(x, z, 1.1, 0.32, yaw);
    for (const sx of [-0.5, 0.5]) { const [sx2, sz2] = L2W(x, z, yaw, sx, -0.02); seats.unshift({ x: sx2, y: heightAt(x, z) + 0.0, z: sz2, yaw }); }
    const [bx, bz] = L2W(x, z, yaw, 1.85, 0.1); if (free(bx, bz, 0.7)) { bins.push(at(bx, bz, yaw)); addBox(bx, bz, 0.7, 0.22, yaw); }
  }
  put('bench_mod', benches); put('bin_sort', bins);
  // extra corten planters framing the plaza (with seat edges) where there is room
  for (const [x, z] of [[214.5, 52.0], [200.6, 41.0], [238.2, 54.2]]) if (free(x, z, 1.6)) planters.push(at(x, z, FACADE_YAW));
  put('planter_mod', planters);
  for (const p of planters) {
    addBox(p.x, p.z, 1.2, 0.6, p.yaw);
    { const [x, z] = L2W(p.x, p.z, p.yaw, 0.55, 0.74); seats.push({ x, y: p.y, z, yaw: p.yaw }); }   // one sitter slot per planter edge (people are the costliest thing here)
  }
  // small spruces + low shrubs in the planters (stay green, get snow in winter)
  const spr = [], shr = [];
  for (const p of planters) {
    const [x1, z1] = L2W(p.x, p.z, p.yaw, -0.55, 0); spr.push({ x: x1, y: p.y + 0.42, z: z1, yaw: R() * 6.28, s: 0.16 + R() * 0.04 });
    const [x2, z2] = L2W(p.x, p.z, p.yaw, 0.6, 0); shr.push({ x: x2, y: p.y + 0.42, z: z2, yaw: R() * 6.28, s: 0.55 + R() * 0.15 });
  }
  put('t_spruce', spr);
  put('shrub1', shr);

  // bike-share dock between Osquars backe and the main-building corner, front (+Z) to the street
  const docks = [];
  {
    const yaw = -0.833, x = 231.2, z = 51.0;
    if (!inBuilding(x, z, 1.5)) {
      docks.push(at(x, z, yaw)); addBox(...L2W(x, z, yaw, 0.35, 0), 2.75, 0.2, yaw);
      const bikes = [], cols = [0x0a6f9a, 0x0a6f9a, 0x0a6f9a, 0x0a6f9a, 0x0a6f9a];
      for (let i = 0; i < 6; i++) if (i !== 2) { const [bx, bz] = L2W(x, z, yaw, -2.0 + i * 0.75, 0.72); bikes.push({ x: bx, y: heightAt(bx, bz) + 0.01, z: bz, yaw: yaw + Math.PI, color: cols[i % 5], roll: 0 }); }
      put('bike', bikes);
      const [wx, wz] = L2W(x, z, yaw, 2.65, 0.9); (world.poiWaiters ||= []).unshift({ x: wx, y: heightAt(wx, wz), z: wz, yaw: yaw + Math.PI });
    }
  }
  put('bikeshare', docks);
  // EV chargers beside the parked cars on Lindstedtsvägen (cars.js world.evChargers)
  const ev = (world.evChargers || []).filter(c => !inBuilding(c.x, c.z, 0.3)).map(c => at(c.x, c.z, c.yaw));
  put('ev_charger', ev); for (const c of ev) addBox(c.x, c.z, 0.2, 0.15, c.yaw);
  // glass bike shelter with a sedum roof over a row of bikes, south of the spawn (Lindstedtsvägen / cycleway corner)
  {
    const x = 226.5, z = 70.5, yaw = Math.atan2(-0.263, 0.965) + Math.PI;   // parallel to Lindstedtsvägen, open side to the street
    if (free(x, z, 0.5) && models.shelter) {
      put('shelter', [at(x, z, yaw)]);
      const back = L2W(x, z, yaw, 0, -0.95); addBox(back[0], back[1], 2.5, 0.08, yaw);   // glass back wall (Blender +Y = local -Z)
      for (const sx of [-2.5, 2.5]) { const e = L2W(x, z, yaw, sx, -0.05); addBox(e[0], e[1], 0.08, 0.9, yaw); }
      const bikes = [], bc = [0x1d2a44, 0x8a1c1c, 0x2d5a3d, 0x222222, 0xd8d8d2, 0x20528a, 0x3b8f8a];
      for (let i = 0; i < 6; i++) { const [bx, bz] = L2W(x, z, yaw, -2.0 + i * 0.8, 0.15); bikes.push({ x: bx, y: heightAt(bx, bz) + 0.01, z: bz, yaw: yaw + (i % 2 ? 0 : Math.PI), color: bc[i % bc.length], roll: (R() - 0.5) * 0.05 }); }
      put('bike', bikes);
    }
  }
  flush();

  // ------------------------------------------------ paving detail (one merged decal mesh)
  let speckle = null;
  try { const [pv, sp] = pavingDetail(plaza, roads, living, inBuilding, segD, world); scene.add(pv, sp); groups.paving = [pv, sp]; speckle = sp; } catch (e) { console.warn('spawn paving', e); }
  window.__spawn = { groups, repl: REP };   // debugging / A-B profiling: toggle .visible per group

  // ------------------------------------------------ night: LED heads, uplights, bollard bands, screens
  hooks.push((dt, t, st) => {
    const n = nightOf(st.hour); for (const m of glow) m.emissiveIntensity = 0.15 + n * 3.2;
    if (speckle) speckle.visible = !(WU.uWinter.value > 0.5);   // the snow hides the stone speckle
  });

  // ------------------------------------------------ Christmas tree upgrade (winter.js builds it after the landmarks)
  let done = false;
  hooks.push(() => {
    if (done) return; const X = window.__winter?.xmas; if (!X) return; done = true;
    try { upgradeTree(X, world); } catch (e) { console.warn('spawn xmas', e); }
  });
  console.log('spawn: planters', planters.length, 'benches', benches.length + (REP.benches || []).length, 'lamps', (REP.lanterns || []).length, 'bollards', (REP.bollards || []).length, 'chargers', ev.length);
}

// =============================================================================================== paving decals
function pavingDetail(plaza, roads, living, inBuilding, segD, world) {
  const bufA = { pos: [], col: [] }, bufS = { pos: [], col: [] }; let buf = bufS;   // S: translucent speckle, A: opaque details
  const Y = (x, z) => heightAt(x, z) + 0.028;
  const quad = (a, b, c, d, cl) => { for (const p of [a, b, c, a, c, d]) { buf.pos.push(p[0], Y(p[0], p[1]), p[1]); buf.col.push(...cl); } };
  const rect = (cx, cz, ux, uz, hl, hw, cl) => { const vx = -uz, vz = ux; quad([cx - ux * hl - vx * hw, cz - uz * hl - vz * hw], [cx - ux * hl + vx * hw, cz - uz * hl + vz * hw], [cx + ux * hl + vx * hw, cz + uz * hl + vz * hw], [cx + ux * hl - vx * hw, cz + uz * hl - vz * hw], cl); };
  const okPlaza = (x, z) => plaza && pointInPoly(x, z, plaza) && !inBuilding(x, z, 0.4) && segD(x, z, roads) > 4.2 && Math.hypot(x - SPAWN.x, z - SPAWN.z) < 52;
  const R = rng(77);
  // 1. the real plaza (Google satellite, Dec 2026) is one light-grey granite field scattered with darker stones, with no
  //    bands or kerbs. Here: a sparse speckle of single darker setts (0.22 m, the sett size), drawn translucent so the
  //    ground's sett texture shows through, squared to the Entré facade. Summer only: in winter the snow covers it.
  const G = 0.22, ox = 207, oz = 33;
  for (let a = -230; a < 230; a++) for (let b = 0; b < 200; b++) {
    const h = R(); if (h > 0.05) continue;
    const t = (a + 0.5) * G, off = (b + 0.5) * G, x = ox + UX * t + VX * off, z = oz + UZ * t + VZ * off;
    if (!okPlaza(x, z)) continue;
    const v = 0.05 + R() * 0.08, long = R() < 0.35;
    rect(x + (long ? UX * G / 2 : 0), z + (long ? UZ * G / 2 : 0), UX, UZ, long ? G * 0.95 : G * 0.45, G * 0.43, [v, v, v * 1.05]);
  }
  buf = bufA;
  // 3. tactile warning pads in front of the Entré doors (OSM entrances), ribs parallel to the door
  for (const [ex, ez] of [[205.6, 31.5], [209.8, 33.2]]) {
    const cx = ex + VX * 1.5, cz = ez + VZ * 1.5; if (inBuilding(cx, cz, 0)) continue;
    rect(cx, cz, UX, UZ, 0.6, 0.3, [0.58, 0.57, 0.53]);
    for (let r = -0.22; r <= 0.23; r += 0.09) rect(cx + VX * r, cz + VZ * r, UX, UZ, 0.56, 0.018, [0.7, 0.69, 0.65]);
  }
  // 4. manhole covers on the shared-space streets
  for (const [mx, mz] of [[214.2, 60.9], [227.6, 57.6], [218.9, 46.2], [204.6, 56.3]]) {
    if (inBuilding(mx, mz, 0.5)) continue;
    const n = 18, r0 = 0.34;
    for (let i = 0; i < n; i++) { const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2; quad([mx, mz], [mx + Math.cos(a0) * r0, mz + Math.sin(a0) * r0], [mx + Math.cos(a1) * r0, mz + Math.sin(a1) * r0], [mx, mz], [0.09, 0.09, 0.095]); }
    for (let k = -2; k <= 2; k++) rect(mx + k * 0.1, mz, 0, 1, 0.26 - Math.abs(k) * 0.04, 0.015, [0.2, 0.2, 0.21]);
  }
  const mk = (b, m, name) => {
    const g = new THREE.BufferGeometry(), n = b.pos.length / 3, nor = new Float32Array(n * 3); for (let k = 0; k < n; k++) nor[k * 3 + 1] = 1;
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.computeBoundingSphere(); const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.name = name; return mesh;
  };
  const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const A = mk(bufA, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15, ...off, name: 'SpawnPaving' }), 'spawn:paving');
  const S = mk(bufS, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true, opacity: 0.42, depthWrite: false, ...off, name: 'SpawnSpeckle' }), 'spawn:speckle');
  return [A, S];
}

// =============================================================================================== Christmas tree
function upgradeTree(X, world) {
  const [tree, star, bulbs] = X.group, H = 9.4, RB = 2.75;
  const R = rng(1225), pos = [], col = [], tips = [], frond = [];
  let isFrond = 0;
  const tri = (a, b, c, ca, cb, cc) => { pos.push(...a, ...b, ...c); col.push(...ca, ...cb, ...cc); frond.push(isFrond); };
  // trunk
  for (let i = 0; i < 8; i++) { const a0 = i / 8 * 6.283, a1 = (i + 1) / 8 * 6.283, r0 = 0.2, r1 = 0.07, y1 = H * 0.85, bc = [0.2, 0.13, 0.08];
    const p = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r]; tri(p(a0, r0, 0.3), p(a1, r0, 0.3), p(a1, r1, y1), bc, bc, bc); tri(p(a0, r0, 0.3), p(a1, r1, y1), p(a0, r1, y1), bc, bc, bc); }
  // tiers of drooping fronds with a raised spine (V section) so snow settles on them; two interleaved layers
  const T = 17; isFrond = 1;
  for (let layer = 0; layer < 2; layer++) for (let i = 0; i < T; i++) {
    const t = i / (T - 1), y = 1.05 + t * (H - 1.7) - layer * 0.22, r = (RB * Math.pow(1 - t, 1.05) + 0.22) * (layer ? 0.88 : 1), nb = Math.round(7 + 10 * (1 - t));
    for (let b = 0; b < nb; b++) {
      const a = (b + (layer ? 0.5 : 0) + (R() - 0.5) * 0.3) / nb * 6.283 + i * 0.41, ca = Math.cos(a), sa = Math.sin(a), px = -sa, pz = ca;
      const wid = Math.min(0.9, 6.283 * r / nb * 0.72), L = r * (0.92 + R() * 0.16), S = 4;
      const g0 = 0.85 + R() * 0.3, base = [0.026 * g0, 0.068 * g0, 0.04 * g0], tipc = [0.055 * g0, 0.115 * g0, 0.06 * g0];
      let prev = null;
      for (let k = 0; k <= S; k++) {
        const s = k / S, d = 0.12 + s * L, yy = y + s * 0.12 - Math.pow(s, 1.7) * L * 0.36;
        const hw = wid * 0.5 * (0.35 + 0.85 * s) * (1 - Math.max(0, (s - 0.72) / 0.28) * 0.85), lift = hw * 0.28;
        const c = [ca * d, yy + lift, sa * d], l = [ca * d + px * hw, yy, sa * d + pz * hw], rr = [ca * d - px * hw, yy, sa * d - pz * hw];
        const cc = base.map((v, j) => v + (tipc[j] - v) * s);
        if (prev) { tri(prev.l, l, c, prev.cc, cc, cc); tri(prev.l, c, prev.c, prev.cc, cc, prev.cc); tri(prev.c, c, rr, prev.cc, cc, cc); tri(prev.c, rr, prev.r, prev.cc, cc, prev.cc); }
        prev = { l, c, r: rr, cc };
        if (k === S - 1) tips.push([ca * d, yy - 0.05, sa * d]);
      }
    }
  }
  isFrond = 0;
  // baubles at some frond tips (red, gold, silver), low-poly octahedra
  const bcols = [[0.5, 0.02, 0.03], [0.75, 0.5, 0.12], [0.6, 0.62, 0.66], [0.5, 0.02, 0.03]];
  for (let i = 0; i < tips.length; i += 3) {
    const [x, y, z] = tips[i], r = 0.09 + R() * 0.04, c = bcols[Math.floor(R() * bcols.length)], cy = y - 0.12;
    const P = [[x + r, cy, z], [x, cy, z + r], [x - r, cy, z], [x, cy, z - r]], top = [x, cy + r, z], bot = [x, cy - r, z];
    for (let k = 0; k < 4; k++) { tri(top, P[(k + 1) % 4], P[k], c, c, c); tri(bot, P[k], P[(k + 1) % 4], c, c, c); }
  }
  // base: octagonal oak-slat planter ring with a dark felt skirt
  const ring = (r0, r1, y0, y1, c) => { for (let i = 0; i < 8; i++) { const a0 = i / 8 * 6.283 + 0.39, a1 = (i + 1) / 8 * 6.283 + 0.39; const p = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
    tri(p(a0, r0, y0), p(a0, r1, y1), p(a1, r1, y1), c, c, c); tri(p(a0, r0, y0), p(a1, r1, y1), p(a1, r0, y0), c, c, c); } };
  ring(1.45, 1.45, 0, 0.55, [0.36, 0.23, 0.13]); ring(1.45, 0.25, 0.55, 0.62, [0.12, 0.03, 0.04]);
  const geo = new THREE.BufferGeometry();
  // normals: fronds lean outward (cone-like, n.y ~0.5) so the snow shader only dusts them and the green reads; the
  // triangle winding is made to agree with that normal (DoubleSide flips back faces). Solids keep flat facet normals.
  const nrm = new Float32Array(pos.length), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), gn = new THREE.Vector3(), dn = new THREE.Vector3();
  for (let t = 0; t < frond.length; t++) {
    const o = t * 9; A.fromArray(pos, o); B.fromArray(pos, o + 3); C.fromArray(pos, o + 6);
    gn.subVectors(B, A).cross(C.clone().sub(A)).normalize();
    if (frond[t]) {
      const cx = (A.x + B.x + C.x) / 3, cz = (A.z + B.z + C.z) / 3, l = Math.hypot(cx, cz) || 1;
      dn.set(cx / l * 0.9, 0.52, cz / l * 0.9).normalize();
      if (gn.dot(dn) < 0) { gn.negate(); for (let k = 0; k < 3; k++) { const a = pos[o + 3 + k]; pos[o + 3 + k] = pos[o + 6 + k]; pos[o + 6 + k] = a; const q = col[o + 3 + k]; col[o + 3 + k] = col[o + 6 + k]; col[o + 6 + k] = q; } }
      dn.addScaledVector(gn, 0.35).normalize();
      for (let k = 0; k < 3; k++) nrm.set([dn.x, dn.y, dn.z], o + k * 3);
    } else for (let k = 0; k < 3; k++) nrm.set([gn.x, gn.y, gn.z], o + k * 3);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.computeBoundingSphere();
  tree.geometry.dispose(); tree.geometry = geo;
  star.position.y = tree.position.y + H + 0.35; star.scale.setScalar(1.15);
  // re-string the lights along the frond tips (keeps the Points draw and its shader)
  const pa = bulbs.geometry.attributes.position, n = pa.count, RT = rng(7);
  const order = tips.map((p, i) => [p, RT()]).sort((a, b) => a[1] - b[1]).map(a => a[0]);
  for (let i = 0; i < n; i++) { const p = order[i % order.length]; pa.setXYZ(i, tree.position.x + p[0] * 1.02, tree.position.y + p[1] + 0.02, tree.position.z + p[2] * 1.02); }
  pa.needsUpdate = true; bulbs.geometry.computeBoundingSphere();
  const xs = [], [tx, tz] = [tree.position.x, tree.position.z];
  for (let i = 0; i < 8; i++) xs.push([tx + Math.cos(i / 8 * 6.283 + 0.39) * 1.5, tz + Math.sin(i / 8 * 6.283 + 0.39) * 1.5]);
  world.colliders.push({ id: 'xmas', poly: xs, minx: tx - 1.5, maxx: tx + 1.5, minz: tz - 1.5, maxz: tz + 1.5, y: 0, top: 3 });
}
