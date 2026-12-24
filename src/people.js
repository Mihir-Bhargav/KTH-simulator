// People of KTH Walk: the player character and a living campus crowd.
import { lampNight, winterHero } from './winter.js';
// Characters are procedural skinned meshes from ./peopleRig.js (original design, no external assets).
import * as THREE from 'three';
import { proj, rng as lcg, hash, pointInPoly } from './config.js';
import { heightAt } from './terrain.js';
import { makeRig, poseRig, randomLook, HERO_LOOK, makeBike, makeScooter, makeDog, BI, setLights, setFar } from './peopleRig.js';

const TAU = Math.PI * 2;
// LCG streams from nearby seeds are correlated; scramble the seed first
const rng = (seed) => { let x = (seed * 2654435761) >>> 0; x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16; return lcg((x >>> 0) || 1); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const expK = (dt, rate) => 1 - Math.exp(-dt * rate);
const strideLen = (v) => v < 2.4 ? 1.0 + 0.36 * v : 1.86 + 0.36 * (v - 2.4); // full gait cycle length (m)

// legacy helpers kept for other modules that may import them
export function makePerson(seed, opts = {}) { const rig = makeRig({ ...randomLook(seed), ...opts }); return { group: rig.group, parts: {}, scale: rig.scale, rig }; }
export function makeHero() { const rig = makeRig(HERO_LOOK); return { group: rig.group, parts: {}, scale: 1, rig }; }

export async function buildPeople(scene, osm, world, state, player, hooks) {
  // ================================================================== the player
  player.clear();
  const hero = makeRig(winterHero(HERO_LOOK));   // winter.js: beanie / gloves / boots in December
  player.add(hero.group);
  const myBike = makeBike({ seed: 11, color: 0x22324f, step: false }); myBike.group.visible = false; player.add(myBike.group);
  // bike headlight (always in the scene so toggling the bike never changes the light count / recompiles shaders)
  const headlight = new THREE.SpotLight(0xfff0d0, 0, 26, 0.55, 0.65, 1.4); headlight.position.set(0, 0.95, 0.55); headlight.target.position.set(0, 0, 6);
  player.add(headlight, headlight.target);
  const H = { phase: 0, pedal: 0, wheel: 0, vs: 0, move: 0, run: 0, air: 0, land: 0, lean: 0, look: 0, lastX: null, lastZ: null, lastYaw: 0, wasAir: false, bikeW: 0 };
  const HP = { t: 0, mode: 'loco' };
  hooks.push((dt, t) => {
    if (dt <= 0) return;
    // measured ground speed (handles collisions and teleports)
    let v = 0; if (H.lastX !== null) { v = Math.hypot(state.x - H.lastX, state.z - H.lastZ) / dt; if (v > 25) v = 0; }
    H.lastX = state.x; H.lastZ = state.z;
    H.vs += (v - H.vs) * expK(dt, 10);
    const g = heightAt(state.x, state.z), air = state.y > g + 0.06 || state.vy > 0.01;
    if (H.wasAir && !air && !state.biking) H.land = 1;
    H.wasAir = air;
    H.land = Math.max(0, H.land - dt / 0.32);
    H.air += ((air && !state.biking ? 1 : 0) - H.air) * expK(dt, 14);
    const yawRate = wrap(state.yaw - H.lastYaw) / dt; H.lastYaw = state.yaw;
    // head follows the camera's view direction a little
    const camFacing = state.camYaw + Math.PI, rel = wrap(camFacing - state.yaw), want = Math.abs(rel) < 2.1 ? clamp(rel, -0.85, 0.85) * 0.85 : 0;
    H.look += (want - H.look) * expK(dt, 4);
    myBike.group.visible = state.biking;
    const night = lampNight(state.hour) ?? 1 - clamp((Math.sin((state.hour - 6) / 12 * Math.PI) * 52 + 3) / 9, 0, 1); headlight.intensity = state.biking ? night * 40 : 0;
    if (state.biking) {
      H.pedal += dt * (H.vs / (2.14 * 2.2)) * TAU; H.wheel += dt * H.vs / 0.34;
      H.lean += (clamp(-yawRate * H.vs * 0.035, -0.3, 0.3) - H.lean) * expK(dt, 5);
      myBike.update(H.pedal, H.wheel);
      H.stop = (H.stop || 0) + ((H.vs < 0.4 ? 1 : 0) - (H.stop || 0)) * expK(dt, 5);
      Object.assign(HP, { t, mode: 'bike', pedal: H.pedal, stop: H.stop, lookYaw: H.look * 0.6, lookPitch: 0, lean: 0, move: 0, run: 0, air: 0, land: 0, phone: 0 });
      hero.group.rotation.z = myBike.group.rotation.z = H.lean + 0.1 * H.stop;
    } else {
      H.move += (smooth(0.15, 0.9, H.vs) - H.move) * expK(dt, 8);
      H.run += (smooth(3.6, 5.6, H.vs) - H.run) * expK(dt, 5);
      H.phase += dt * H.vs / strideLen(H.vs) * TAU;
      H.lean += (clamp(-yawRate * H.vs * 0.012, -0.12, 0.12) - H.lean) * expK(dt, 6);
      Object.assign(HP, { t, mode: 'loco', phase: H.phase, move: H.move, run: H.run, stride: clamp(0.75 + H.vs * 0.1, 0.8, 1.15), air: H.air, vy: state.vy, land: H.land, lean: H.lean, lookYaw: H.look * (1 - H.run * 0.6), pedal: 0 });
      hero.group.rotation.z = 0; myBike.group.rotation.z = 0;
    }
    poseRig(hero, HP);
  });

  // ================================================================== walkable graph
  const key = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
  const nodes = new Map();
  const node = (x, z) => { const k = key(x, z); if (!nodes.has(k)) nodes.set(k, { x, z, adj: [], ty: [], k }); return nodes.get(k); };
  const link = (a, b, ty) => { if (a === b) return; if (!a.adj.includes(b)) { a.adj.push(b); a.ty.push(ty); } if (!b.adj.includes(a)) { b.adj.push(a); b.ty.push(ty); } };
  const segs = [];
  for (const e of osm.elements) {
    const t = e.tags; if (!t || !t.highway || !e.geometry) continue;
    const pts = e.geometry.map(p => proj(p.lat, p.lon));
    const path = /footway|path|steps|pedestrian|cycleway|track/.test(t.highway), hw = path ? 1.2 : ({ service: 2.5, residential: 3.5, living_street: 3 }[t.highway] || 5.5);
    for (let i = 0; i < pts.length - 1; i++) segs.push({ a: pts[i], b: pts[i + 1], path, hw });
    if (!/footway|path|pedestrian|cycleway|service|living_street|residential|track/.test(t.highway) || t.highway === 'steps' || t.indoor === 'yes' || t.access === 'private') continue;
    const ty = t.highway; let prev = null;
    for (let i = 0; i < pts.length; i++) {
      if (prev) { const [px, pz] = prev, L = Math.hypot(pts[i][0] - px, pts[i][1] - pz), k = Math.max(1, Math.round(L / 6)); let last = node(px, pz); for (let j = 1; j <= k; j++) { const n = node(px + (pts[i][0] - px) * j / k, pz + (pts[i][1] - pz) * j / k); link(last, n, ty); last = n; } }
      prev = pts[i];
    }
  }
  const all = [...nodes.values()].filter(n => n.adj.length);
  const C0 = { x: 221, z: 56 };
  const near = all.filter(n => Math.hypot(n.x - C0.x, n.z - C0.z) < 260 && n.ty.some(t => /footway|path|pedestrian|cycleway/.test(t))), pool = near.length > 40 ? near : all;
  // coarse grid of graph nodes so far-away agents can be recycled near the player
  const GC = 40, grid = new Map(); for (const n of all) { const k = Math.floor(n.x / GC) + ',' + Math.floor(n.z / GC); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
  const blocked = (x, z, r = 0) => { for (const c of world.colliders || []) { if (x < c.minx - r || x > c.maxx + r || z < c.minz - r || z > c.maxz + r) continue; if (pointInPoly(x, z, c.poly)) return true; } return false; };
  // nobody stands or walks in the fountain (world.keepOut circles, landmarks.js)
  const keptOut = (x, z) => (world.keepOut || []).some(k => Math.hypot(x - k.x, z - k.z) < k.r);
  const pushOut = (o) => { for (const k of world.keepOut || []) { const dx = o.x - k.x, dz = o.z - k.z, d = Math.hypot(dx, dz); if (d < k.r) { o.x = k.x + (d > 1e-3 ? dx / d : 1) * k.r; o.z = k.z + (d > 1e-3 ? dz / d : 0) * k.r; } } return o; };
  const halfW = { footway: 1.0, path: 1.0, pedestrian: 3.5, cycleway: 1.2, track: 1.5, service: 2.6, residential: 3.6, living_street: 3.2 };
  const pedW = { footway: 1, path: 1, pedestrian: 1.3, cycleway: 0.35, track: 0.8, service: 0.3, residential: 0.25, living_street: 0.6 };
  const bikeW = { footway: 0.2, path: 0.8, pedestrian: 0.4, cycleway: 2, track: 0.7, service: 0.9, residential: 1.1, living_street: 1 };

  // ================================================================== agents (one cursor on the graph, shared by a group)
  function newAgent(R, kind, speed) {
    const start = pool[Math.floor(R() * pool.length)], i = Math.floor(R() * start.adj.length);
    return { from: start, to: start.adj[i] || start, ty: start.ty[i] || 'footway', t: R(), speed, base: speed, kind, R, pause: 0, side: 0.25 + R() * 0.55 };
  }
  function advance(a, dt) {
    if (a.pause > 0) { a.pause -= dt; return; }
    const L = Math.hypot(a.to.x - a.from.x, a.to.z - a.from.z) || 0.001;
    a.t += a.speed * dt / L;
    while (a.t >= 1) {
      a.t -= 1; const prev = a.from; a.from = a.to;
      const dx = a.from.x - prev.x, dz = a.from.z - prev.z, dl = Math.hypot(dx, dz) || 1, W = a.kind === 'bike' ? bikeW : pedW;
      let tot = 0; const ws = a.from.adj.map((n, i) => { if (n === prev && a.from.adj.length > 1) return 0; const ex = n.x - a.from.x, ez = n.z - a.from.z, el = Math.hypot(ex, ez) || 1, straight = (ex * dx + ez * dz) / (el * dl); const w = (W[a.from.ty[i]] ?? 0.5) * (0.35 + Math.max(0, straight) ** 2 * 1.6); tot += w; return w; });
      let r = a.R() * tot, idx = 0; for (; idx < ws.length - 1; idx++) { r -= ws[idx]; if (r <= 0) break; }
      a.to = a.from.adj[idx] || prev; a.ty = a.from.ty[idx] || a.ty;
      if (a.kind === 'ped' && a.R() < 0.025) a.pause = 2 + a.R() * 6;
      const L2 = Math.hypot(a.to.x - a.from.x, a.to.z - a.from.z) || 0.001; a.t *= L / L2;
    }
  }
  // world point on the path for a member with lateral offset `off` (keep right) and longitudinal `fwd`
  const _o = { x: 0, z: 0, dx: 0, dz: 1 };
  function pathPoint(a, off, fwd) {
    const dx = a.to.x - a.from.x, dz = a.to.z - a.from.z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
    const hw = halfW[a.ty] ?? 1.2, lat = a.kind === 'bike' ? Math.min(hw - 0.5, 0.9 + a.side * 0.6) : Math.min(hw - 0.25, a.side * hw * 0.9 + (hw > 2 ? hw * 0.35 : 0));
    const o = lat + off; // right of travel = (-uz, ux) rotated: facing (ux,uz) -> right = (-uz, ux)?  facing +Z right is -X
    _o.x = a.from.x + dx * a.t - uz * o + ux * fwd; _o.z = a.from.z + dz * a.t + ux * o + uz * fwd; _o.dx = ux; _o.dz = uz; return pushOut(_o);
  }

  // ================================================================== crowd
  const npcs = [];   // every visible person { rig, ... }
  const movers = []; // { agent, members: [...] }
  let seedN = 0;
  const addRig = (look) => { const rig = makeRig(look, { lod: true }); scene.add(rig.group); return rig; };
  function member(look, extra = {}) { const rig = addRig(look); const m = { rig, x: 0, z: 0, yaw: 0, vs: 0, phase: Math.random() * TAU, move: 0, run: 0, P: { t: 0, mode: 'loco' }, off: 0, fwd: 0, lookYaw: 0, ...extra }; npcs.push(m); return m; }

  const R0 = rng(90210);
  // solo walkers (some on phones / carrying coffee)
  for (let i = 0; i < 52; i++) {
    const R = rng(1000 + i * 31), look = randomLook(++seedN * 17 + 3), act = R();
    if (act < 0.14) look.phone = true; else if (act < 0.24) look.cup = R() < 0.5 ? 0xf2efe8 : 0x8a5a3a;
    const m = member(look, { phoneW: look.phone ? 1 : 0, cupW: look.cup ? 1 : 0 });
    movers.push({ agent: newAgent(R, 'ped', (look.phone ? 1.0 : 1.2) + R() * 0.45 - (look.slouch > 0.1 ? 0.25 : 0)), members: [m] });
  }
  // pairs and trios chatting while walking
  for (let i = 0; i < 14; i++) {
    const R = rng(3000 + i * 57), n = R() < 0.72 ? 2 : 3, ms = [];
    for (let k = 0; k < n; k++) { const look = randomLook(++seedN * 17 + 3); const m = member(look, { off: (k - (n - 1) / 2) * 0.62, fwd: n === 3 && k === 1 ? -0.25 : (R() - 0.5) * 0.15, talker: true }); ms.push(m); }
    movers.push({ agent: newAgent(R, 'ped', 1.05 + R() * 0.25), members: ms, group: true });
  }
  // joggers
  for (let i = 0; i < 4; i++) {
    const R = rng(4000 + i * 13), look = randomLook(++seedN * 17 + 3, { topType: 'jacket', bag: null });
    Object.assign(look, { topType: 'shirt', hem: 0.98, hood: false, scarf: null, hat: R() < 0.3 ? 'beanie' : null, hatCol: 0x1b1b1e, top: [0xe5483a, 0x2a7de1, 0x1b1b1d, 0x3fbf8a, 0xf0c419][i % 5], legs: 0x18181b, legW: 0.86, skirt: null, legFlare: 0, shoeType: 'sneaker', shoe: [0xf2f2f2, 0x2a7de1, 0xe5483a, 0x1b1b1d][i % 4], sole: 0xf0f0ee, armAbd: 0, glasses: null, coat: null, turtle: false });
    const m = member(look, { jogger: true });
    movers.push({ agent: newAgent(R, 'ped', 2.9 + R() * 0.6), members: [m], jog: true });
  }
  // dog walkers
  for (let i = 0; i < 4; i++) {
    const R = rng(5000 + i * 7), look = randomLook(++seedN * 17 + 3, { bag: null }); look.bag = null;
    const m = member(look, { dog: makeDog(70 + i), leash: null });
    scene.add(m.dog.group); m.dogX = 0; m.dogZ = 0; m.dogYaw = 0; m.dogPhase = 0;
    const lg = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 10 }, () => new THREE.Vector3()));
    m.leash = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0x1a1a1a })); m.leash.frustumCulled = false; scene.add(m.leash);
    movers.push({ agent: newAgent(R, 'ped', 1.0 + R() * 0.2), members: [m], dogWalker: true });
  }
  // cyclists (city bikes) and e-scooters
  for (let i = 0; i < 15; i++) {
    const R = rng(6000 + i * 19), look = randomLook(++seedN * 17 + 3);
    if (look.topType === 'coat' && look.hem < 0.8) look.hem = 0.84;
    if (look.skirt) { look.skirt = null; look.legs = 0x1e1f23; }
    if (R() < 0.4) { look.hat = 'helmet'; look.helmetCol = [0xf2f2f2, 0x1b1b1d, 0x2a5ac2, 0xe5483a, 0x3a7a4a][Math.floor(R() * 5)]; }
    const m = member(look, { bike: makeBike({ seed: 200 + i }), pedal: R() * TAU, wheel: 0, lean: 0 });
    m.rig.group.add(m.bike.group);
    movers.push({ agent: newAgent(R, 'bike', 4.0 + R() * 2.2), members: [m], ride: 'bike' });
  }
  for (let i = 0; i < 5; i++) {
    const R = rng(7000 + i * 23), look = randomLook(++seedN * 17 + 3); if (look.topType === 'coat') look.hem = 0.84; look.skirt = null; look.legs = 0x23262c;
    const m = member(look, { scooter: makeScooter(i), wheel: 0, lean: 0 }); m.rig.group.add(m.scooter.group);
    movers.push({ agent: newAgent(R, 'bike', 4.6 + R() * 1.2), members: [m], ride: 'scooter' });
  }
  // initial placement
  for (const mv of movers) for (const m of mv.members) { const p = pathPoint(mv.agent, m.off, m.fwd); m.x = p.x; m.z = p.z; m.yaw = Math.atan2(p.dx, p.dz); if (m.dog) { m.dogX = m.x; m.dogZ = m.z; } }

  // ------------------------------------------------------------------ people who stay put: bench sitters, chatting groups, waiting
  const statics = [];
  let osm2 = window.__kth?.osm2; if (!osm2) { try { osm2 = await (await fetch('/osm2.json')).json(); } catch (e) { osm2 = { elements: [] }; } }
  // bench orientation: faces the nearest path point (same rule as props.js facePath); world.benches wins when props exposes it
  const facePath = (x, z) => {
    let best = null, bd = 1e9;
    for (const pass of [true, false]) { for (const s of segs) { if (pass && !s.path) continue; const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, t = clamp(((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2, 0, 1), px = s.a[0] + dx * t, pz = s.a[1] + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = Math.atan2(px - x, pz - z); } } if (best !== null) break; }
    return best ?? 0;
  };
  const benches = (world.benches && world.benches.length ? world.benches : (osm2.elements || []).filter(e => e.type === 'node' && e.tags && e.tags.amenity === 'bench').map(e => { const p = proj(e.lat, e.lon); return { x: p[0], z: p[1], yaw: facePath(p[0], p[1]) }; }))
    .filter(b => Math.hypot(b.x - C0.x, b.z - C0.z) < 380).sort((a, b) => Math.hypot(a.x - C0.x, a.z - C0.z) - Math.hypot(b.x - C0.x, b.z - C0.z));
  const RS = rng(777);
  let sitters = 0;
  for (const bch of benches) {
    if (sitters >= 16) break; if (RS() > 0.55 || keptOut(bch.x, bch.z)) continue;
    const n = RS() < 0.35 ? 2 : 1, slots = n === 2 ? [-0.42, 0.42] : [(RS() - 0.5) * 0.8], pairTalk = n === 2 && RS() < 0.7;
    slots.forEach((sx, k) => {
      const look = randomLook(++seedN * 17 + 3), act = pairTalk ? 'talk' : RS() < 0.4 ? 'phone' : RS() < 0.5 ? 'book' : RS() < 0.5 ? 'cup' : 'idle';
      if (act === 'phone') look.phone = true; if (act === 'book') look.book = [0x8a2a2a, 0x2a4a7a, 0xd8c8a0, 0x2a5a3a][k % 4]; if (act === 'cup') look.cup = 0xf2efe8;
      if (look.bag === 'tote') look.bag = null;
      const m = member(look, { static: true, act });
      const c = Math.cos(bch.yaw), s = Math.sin(bch.yaw);
      m.x = bch.x + c * sx + s * 0.02; m.z = bch.z - s * sx + c * 0.02; m.yaw = bch.yaw; m.sit = true; m.cross = RS() < 0.3 ? 1 : 0;
      m.partner = pairTalk ? (k === 0 ? 1 : -1) : 0; m.y = bch.y ?? heightAt(bch.x, bch.z);
      statics.push(m); sitters++;
    });
  }
  // chatting clusters on plazas / wide paths near the centre
  const nearRoad = (x, z, m) => segs.some(s => { if (s.path) return false; const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, t = clamp(((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2, 0, 1); return Math.hypot(x - s.a[0] - dx * t, z - s.a[1] - dz * t) < s.hw + m; });
  const plazaNodes = all.filter(n => Math.hypot(n.x - C0.x, n.z - C0.z) < 230 && n.ty.some(t => t === 'pedestrian' || t === 'footway'));
  const RC = rng(4242);
  for (let gI = 0, tries = 0; gI < 7 && tries < 200; tries++) {
    const nd = plazaNodes[Math.floor(RC() * plazaNodes.length)]; if (!nd) break;
    const ang = RC() * TAU, cx = nd.x + Math.cos(ang) * 2.6, cz = nd.z + Math.sin(ang) * 2.6;
    if (blocked(cx, cz, 1.4) || (world.keepOut || []).some(k => Math.hypot(cx - k.x, cz - k.z) < k.r + 1.4) || nearRoad(cx, cz, 1.2) || statics.some(s => Math.hypot(s.x - cx, s.z - cz) < 6)) continue;
    const n = 2 + Math.floor(RC() * 3), r = 0.55 + n * 0.1, a0 = RC() * TAU;
    for (let k = 0; k < n; k++) {
      const a = a0 + k / n * TAU + (RC() - 0.5) * 0.4, look = randomLook(++seedN * 17 + 3); if (RC() < 0.2) look.cup = 0xf2efe8;
      const m = member(look, { static: true, act: 'chat', group: gI });
      m.x = cx + Math.cos(a) * r; m.z = cz + Math.sin(a) * r; m.yaw = Math.atan2(cx - m.x, cz - m.z) + (RC() - 0.5) * 0.3; m.y = heightAt(m.x, m.z);
      m.cx = cx; m.cz = cz; statics.push(m);
    }
    gI++;
  }
  // a few people waiting / scrolling on their phone at the roadside
  for (let k = 0, tries = 0; k < 6 && tries < 80; tries++) {
    const nd = plazaNodes[Math.floor(RC() * plazaNodes.length)]; if (!nd) break;
    const x = nd.x + (RC() - 0.5) * 3, z = nd.z + (RC() - 0.5) * 3; if (blocked(x, z, 0.8) || keptOut(x, z) || nearRoad(x, z, 0.6)) continue;
    const look = randomLook(++seedN * 17 + 3); look.phone = RC() < 0.75;
    const m = member(look, { static: true, act: look.phone ? 'phone' : 'wait' }); m.x = x; m.z = z; m.yaw = RC() * TAU; m.y = heightAt(x, z); statics.push(m); k++;
  }
  // café terraces and bus-stop benches (poi.js world.poiSeats), people waiting at the bus stops (world.poiWaiters)
  {
    const RP = rng(2468), seatsP = (world.poiSeats || []).slice().sort((a, b) => Math.hypot(a.x - C0.x, a.z - C0.z) - Math.hypot(b.x - C0.x, b.z - C0.z));
    let nP = 0; const tables = new Map();
    for (const se of seatsP) {
      if (nP >= 26) break; if (RP() > (se.bus ? 0.3 : 0.5)) continue;
      const look = randomLook(++seedN * 17 + 3), r = RP();
      const act = se.bus ? (r < 0.6 ? 'phone' : 'idle') : r < 0.35 ? 'cup' : r < 0.5 ? 'phone' : r < 0.6 ? 'book' : 'across';
      if (act === 'phone') look.phone = true; if (act === 'book') look.book = 0x2a4a7a; if (act === 'cup' || act === 'across' && RP() < 0.5) look.cup = RP() < 0.6 ? 0xf2efe8 : 0x8a5a3a;
      if (look.bag === 'tote') look.bag = null;
      const m = member(look, { static: true, act }); m.x = se.x; m.z = se.z; m.y = se.y; m.yaw = se.yaw; m.sit = true; m.cross = RP() < 0.3 ? 1 : 0; m.partner = 0;
      const tk = Math.round(se.x) + ',' + Math.round(se.z); m.seatK = (tables.get(tk) || 0); tables.set(tk, m.seatK + 1);
      statics.push(m); nP++;
    }
    for (const w of (world.poiWaiters || []).slice(0, 8)) {
      if (RP() < 0.35) continue;
      const look = randomLook(++seedN * 17 + 3); look.phone = RP() < 0.6;
      const m = member(look, { static: true, act: look.phone ? 'phone' : 'wait' }); m.x = w.x; m.z = w.z; m.y = w.y; m.yaw = w.yaw; statics.push(m);
    }
  }
  for (const m of statics) { m.rig.group.position.set(m.x, m.y, m.z); m.rig.group.rotation.y = m.yaw; }

  // ================================================================== per-frame update
  const hand = new THREE.Vector3(), col = new THREE.Vector3();
  let frameN = 0;
  function poseWalker(m, dt, t, mv) {
    const P = m.P; P.t = t + m.rig.seed;
    if (m.bike) {
      m.pedal += dt * (m.vs / (2.14 * 2.2)) * TAU * (Math.sin(t * 0.21 + m.rig.seed) > 0.55 ? 0 : 1); // sometimes coasting m.wheel += dt * m.vs / 0.34;
      m.bike.update(m.pedal, m.wheel);
      P.mode = 'bike'; P.pedal = m.pedal; P.lookYaw = m.lookYaw; P.move = 0;
    } else if (m.scooter) {
      m.wheel += dt * m.vs / 0.1; m.scooter.update(m.wheel); P.mode = 'scooter'; P.lookYaw = m.lookYaw;
    } else {
      m.phase += dt * m.vs / strideLen(m.vs) * TAU;
      m.move += (smooth(0.12, 0.7, m.vs) - m.move) * expK(dt, 6);
      m.run += (smooth(2.4, 3.2, m.vs) - m.run) * expK(dt, 4);
      Object.assign(P, { mode: 'loco', phase: m.phase, move: m.move, run: m.run, stride: clamp(0.7 + m.vs * 0.18, 0.75, 1.1), lookYaw: m.lookYaw, phone: m.phoneW || 0, cup: m.cupW ? 1 : 0, leash: m.dog ? 1 : 0, talk: m.talkW || 0, lean: 0 });
    }
    poseRig(m.rig, P);
  }
  // recycle agents that drifted far from the player to a path node 90-190 m away (out of sight, keeps the campus lively)
  const RR = rng(31337); let recycleT = 0;
  function recycle(mv, st) {
    for (let tries = 0; tries < 12; tries++) {
      const ang = RR() * TAU, dist = 90 + RR() * 100, cx = st.x + Math.cos(ang) * dist, cz = st.z + Math.sin(ang) * dist;
      const cell = grid.get(Math.floor(cx / GC) + ',' + Math.floor(cz / GC)); if (!cell) continue;
      const n = cell[Math.floor(RR() * cell.length)], i = Math.floor(RR() * n.adj.length), ty = n.ty[i];
      if (mv.ride ? !(bikeW[ty] > 0.5) : !(pedW[ty] > 0.5)) continue;
      const a = mv.agent; a.from = n; a.to = n.adj[i]; a.ty = ty; a.t = RR(); a.pause = 0;
      for (const m of mv.members) { const p = pathPoint(a, m.off, m.fwd); m.x = p.x; m.z = p.z; m.yaw = Math.atan2(p.dx, p.dz); if (m.dog) { m.dogX = m.x; m.dogZ = m.z; } }
      return;
    }
  }
  hooks.push((dt, t, st) => {
    if (dt <= 0) return; frameN++;
    if (frameN % 30 === 1) setLights(lampNight(st.hour) ?? 1 - clamp((Math.sin((st.hour - 6) / 12 * Math.PI) * 52 + 3) / 9, 0, 1));
    recycleT += dt; if (recycleT > 0.5) { recycleT = 0; for (const mv of movers) { const m = mv.members[0]; if ((m.x - st.x) ** 2 + (m.z - st.z) ** 2 > 250 * 250) recycle(mv, st); } }
    // ---- moving people
    for (const mv of movers) {
      const a = mv.agent, lead = mv.members[0], d2 = (lead.x - st.x) ** 2 + (lead.z - st.z) ** 2, far = d2 > 170 * 170; // perf: was 230 m
      // slow down near the player so nobody bulldozes through you
      const pd = Math.sqrt(d2); a.speed = a.base * (pd < 2.2 && !mv.ride ? 0.55 : 1);
      advance(a, dt);
      for (const m of mv.members) {
        m.rig.group.visible = !far; if (m.dog) { m.dog.group.visible = m.leash.visible = !far; }
        const p = pathPoint(a, m.off, m.fwd);
        if (far) { m.x = p.x; m.z = p.z; m.vs = a.pause > 0 ? 0 : a.speed; continue; }
        const k = expK(dt, mv.ride ? 3 : 4), nx = m.x + (p.x - m.x) * k, nz = m.z + (p.z - m.z) * k;
        let vx = (nx - m.x) / dt, vz = (nz - m.z) / dt; m.x = nx; m.z = nz;
        // personal space around the player
        const ox = m.x - st.x, oz = m.z - st.z, od = Math.hypot(ox, oz); if (od < 0.75 && od > 1e-3 && !st.biking) { m.x += ox / od * (0.75 - od); m.z += oz / od * (0.75 - od); }
        pushOut(m);
        const v = Math.hypot(vx, vz); m.vs += (v - m.vs) * expK(dt, 6);
        if (v > 0.15) { const ty = Math.atan2(vx, vz), d = wrap(ty - m.yaw), rate = d / Math.max(dt, 1e-3); m.yaw += d * expK(dt, mv.ride ? 4 : 7); if (mv.ride) { m.lean += (clamp(-rate * expK(dt, 4) * m.vs * 0.25, -0.35, 0.35) - m.lean) * expK(dt, 4); } }
        // glance at companions / the player
        let look = 0;
        if (m.talker && mv.members.length > 1) { const other = mv.members[(mv.members.indexOf(m) + 1) % mv.members.length]; const rel = wrap(Math.atan2(other.x - m.x, other.z - m.z) - m.yaw); look = clamp(rel, -1, 1) * (0.5 + 0.5 * Math.sin(t * 0.6 + m.rig.seed)) ; }
        if (pd < 6 && !mv.ride) { const rel = wrap(Math.atan2(st.x - m.x, st.z - m.z) - m.yaw); if (Math.abs(rel) < 1.6) look = clamp(rel, -1, 1) * 0.8; }
        m.lookYaw += (look - m.lookYaw) * expK(dt, 3);
        const y = heightAt(m.x, m.z);
        m.rig.group.position.set(m.x, y, m.z); m.rig.group.rotation.set(0, m.yaw, m.lean || 0); m.rig.mesh.castShadow = d2 < 50 * 50; setFar(m.rig, d2 > 60 * 60);
        // pose LOD: far people update less often
        if (m.dog) updateDog(m, dt, t, a, y);
        m.acc = (m.acc || 0) + dt;
        const every = d2 > 90 * 90 ? 3 : d2 > 40 * 40 ? 2 : 1; if ((frameN + m.rig.seed) % every) continue;
        const pdt = m.acc; m.acc = 0;
        if (m.talker) m.talkW = (m.talkW || 0) + ((Math.sin(t * 0.37 + m.rig.seed * 2.1) > 0.35 ? 0.7 : 0) - (m.talkW || 0)) * expK(pdt, 3);
        poseWalker(m, pdt, t, mv);
      }
    }
    // ---- light separation between nearby pedestrians of different groups (no walking through each other)
    const act = []; for (const mv of movers) { if (mv.ride) continue; for (const m of mv.members) if (m.rig.group.visible && (m.x - st.x) ** 2 + (m.z - st.z) ** 2 < 70 * 70) { m._mv = mv; act.push(m); } }
    for (const m of statics) if (m.rig.group.visible && !m.sit && (m.x - st.x) ** 2 + (m.z - st.z) ** 2 < 70 * 70) act.push(m);
    for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
      const A = act[i], Bm = act[j]; if (A._mv && A._mv === Bm._mv) continue;
      const dx = Bm.x - A.x, dz = Bm.z - A.z, d2 = dx * dx + dz * dz; if (d2 > 0.42 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = (0.65 - d) * 0.5, nx = dx / d, nz = dz / d;
      const wa = A.static ? 0 : Bm.static ? 1 : 0.5, wb = 1 - wa;
      if (!A.static) { A.x -= nx * push * wa * 2; A.z -= nz * push * wa * 2; pushOut(A); A.rig.group.position.x = A.x; A.rig.group.position.z = A.z; }
      if (!Bm.static) { Bm.x += nx * push * wb * 2; Bm.z += nz * push * wb * 2; pushOut(Bm); Bm.rig.group.position.x = Bm.x; Bm.rig.group.position.z = Bm.z; }
    }
    // ---- people who stay put
    for (const m of statics) {
      const d2 = (m.x - st.x) ** 2 + (m.z - st.z) ** 2; m.rig.group.visible = d2 < 170 * 170; // perf: was 200 m
      m.rig.mesh.castShadow = d2 < 50 * 50; setFar(m.rig, d2 > 60 * 60);
      if (!m.rig.group.visible || (d2 > 70 * 70 && (frameN + m.rig.seed) % 4)) continue;
      const P = m.P, tt = t + m.rig.seed * 3.1;
      P.t = tt; P.mode = m.sit ? 'sit' : 'loco'; P.move = 0; P.run = 0; P.phase = 0; P.cross = m.cross || 0;
      P.phone = m.act === 'phone' ? 1 : 0; P.phone2 = m.act === 'phone' && m.sit; P.book = m.act === 'book' ? 1 : 0; P.cup = m.rig.d.cup ? 1 : 0;
      let look = 0, talk = 0;
      if (m.act === 'talk') { look = m.partner * 0.7 + 0.15 * Math.sin(tt * 0.5); talk = Math.sin(tt * 0.45 + (m.partner > 0 ? 0 : Math.PI)) > 0.2 ? 1 : 0; }
      if (m.act === 'chat') { const speaker = Math.floor((t * 0.2 + m.group * 1.7) % 4); const mates = statics.filter(o => o.group === m.group); const sp = mates[speaker % mates.length]; if (sp === m) talk = 1; else { look = clamp(wrap(Math.atan2(sp.x - m.x, sp.z - m.z) - m.yaw), -1.1, 1.1); } }
      if (m.act === 'wait' || m.act === 'idle') look = 0.6 * Math.sin(tt * 0.23) * Math.sin(tt * 0.11);
      if (m.act === 'across') { talk = Math.sin(tt * 0.45 + m.rig.seed) > 0.25 ? 1 : 0; look = 0.25 * Math.sin(tt * 0.17); }
      const pd = Math.sqrt(d2); if (pd < 5 && m.act !== 'phone' && m.act !== 'book') { const rel = wrap(Math.atan2(st.x - m.x, st.z - m.z) - m.yaw); if (Math.abs(rel) < 1.7) look = clamp(rel, -1.1, 1.1); }
      m.lookYaw += (look - m.lookYaw) * expK(dt, 3);
      m.talkW = (m.talkW || 0) + (talk - (m.talkW || 0)) * expK(dt, 3);
      P.lookYaw = m.lookYaw; P.talk = m.talkW;
      poseRig(m.rig, P);
    }
  });

  function updateDog(m, dt, t, a, y) {
    const c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    // dog trots ahead on the owner's left, sniffing around
    const wob = Math.sin(t * 0.5 + m.rig.seed) * 0.5;
    const tx = m.x + s * (1.1 + wob * 0.4) + c * (0.75 + wob * 0.3), tz = m.z + c * (1.1 + wob * 0.4) - s * (0.75 + wob * 0.3);
    const k = expK(dt, 3), nx = m.dogX + (tx - m.dogX) * k, nz = m.dogZ + (tz - m.dogZ) * k, v = Math.hypot(nx - m.dogX, nz - m.dogZ) / dt;
    if (v > 0.1) m.dogYaw += wrap(Math.atan2(nx - m.dogX, nz - m.dogZ) - m.dogYaw) * expK(dt, 6);
    const q = pushOut({ x: nx, z: nz }); m.dogX = q.x; m.dogZ = q.z; m.dogPhase += dt * v * 5.5;
    m.dog.group.position.set(q.x, heightAt(q.x, q.z), q.z); m.dog.group.rotation.y = m.dogYaw; m.dog.update(m.dogPhase, smooth(0.1, 0.6, v), t);
    // leash: hand -> collar with a little sag
    m.rig.mesh.updateMatrixWorld(true); m.rig.bones[BI.handL].getWorldPosition(hand); hand.y -= 0.06;
    m.dog.group.updateMatrixWorld(true); col.copy(m.dog.collar); m.dog.group.localToWorld(col);
    const pos = m.leash.geometry.attributes.position, dist = hand.distanceTo(col), sag = Math.max(0, 1.9 - dist) * 0.35;
    for (let i = 0; i < pos.count; i++) { const u = i / (pos.count - 1); pos.setXYZ(i, hand.x + (col.x - hand.x) * u, hand.y + (col.y - hand.y) * u - Math.sin(u * Math.PI) * sag, hand.z + (col.z - hand.z) * u); }
    pos.needsUpdate = true;
  }

  // ================================================================== metro commuters (poi.js world.poiRoutes): up the escalator
  // well of the Tekniska högskolan pavilion, out of the doors and along the footways to campus, and back down again
  const commuters = [];
  try {
    const ok = (n) => n.ty.some(t => /footway|path|pedestrian/.test(t));
    const nearestNode = (x, z) => { let b = null, bd = 1e9; for (const n of all) { if (!ok(n)) continue; const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = n; } } return b; };
    const astar = (A, B) => {
      const g = new Map([[A, 0]]), from = new Map(), open = [[Math.hypot(A.x - B.x, A.z - B.z), A]], done = new Set();
      while (open.length) {
        let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
        const [, n] = open.splice(bi, 1)[0]; if (n === B) break; if (done.has(n)) continue; done.add(n); if (done.size > 6000) return null;
        n.adj.forEach((q, i) => { const w = pedW[n.ty[i]] ?? 0.3, c = g.get(n) + Math.hypot(q.x - n.x, q.z - n.z) / Math.max(0.15, w); if (c < (g.get(q) ?? 1e9)) { g.set(q, c); from.set(q, n); open.push([c + Math.hypot(q.x - B.x, q.z - B.z), q]); } });
      }
      if (!from.has(B)) return null; const out = [B]; let n = B; while (from.has(n)) { n = from.get(n); out.push(n); } return out.reverse();
    };
    const RCm = rng(5150);
    for (const R of world.poiRoutes || []) {
      const st = R.station, d0 = nearestNode(...st.door); if (!d0) continue;
      const paths = R.targets.map(tg => { const nB = nearestNode(...tg); const p = nB && astar(d0, nB); return p ? p.map(n => [n.x, n.z, 0]) : null; }).filter(Boolean);
      for (let i = 0; i < 12 && paths.length; i++) {
        const lane = st.lanes[i % st.lanes.length], gp = paths[i % paths.length];
        const lp = st.lanePts && st.lanePts[i % st.lanes.length];
        const pts = [...(lp || [[lane[1][0], lane[1][1], -st.depth - 0.6], [lane[0][0], lane[0][1], 0]]), [st.inside[0], st.inside[1], st.dyI || 0], [st.door[0], st.door[1], st.dyD || 0], ...gp];
        const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
        const look = randomLook(++seedN * 17 + 3), r = RCm(); if (r < 0.25) look.phone = true; else if (r < 0.35) look.cup = 0xf2efe8;
        const m = member(look, { phoneW: look.phone ? 1 : 0, cupW: look.cup ? 1 : 0 });
        commuters.push({ m, pts, cum, L: cum[cum.length - 1], s: RCm() * cum[cum.length - 1], dir: RCm() < 0.6 ? 1 : -1, speed: 1.2 + RCm() * 0.35, wait: 0, side: (RCm() - 0.5) * 1.2 });
      }
    }
    const pos = (c, s) => { const { pts, cum } = c; let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const a = pts[k - 1], b = pts[k], f = Math.min(1, Math.max(0, (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1))); const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, off = k > 4 ? c.side : 0; return [a[0] + dx * f - dz / l * off, a[1] + dz * f + dx / l * off, a[2] + (b[2] - a[2]) * f, Math.atan2(dx * c.dir, dz * c.dir)]; };
    hooks.push((dt, t, st) => {
      if (dt <= 0) return;
      for (const c of commuters) {
        const m = c.m;
        if (c.wait > 0) { c.wait -= dt; m.rig.group.visible = false; if (c.wait <= 0) { c.dir = -c.dir; } continue; }
        c.s += c.dir * c.speed * dt;
        if (c.s >= c.L || c.s <= 0) { c.s = Math.max(0, Math.min(c.L, c.s)); c.wait = 4 + Math.random() * 14; continue; }
        const [px, pz, dy, yaw] = pos(c, c.s), { x, z } = pushOut({ x: px, z: pz }), d2 = (x - st.x) ** 2 + (z - st.z) ** 2;
        const vis = d2 < 170 * 170 && dy > -7; m.rig.group.visible = vis; m.x = x; m.z = z; if (!vis) continue;
        m.yaw += wrap(yaw - m.yaw) * expK(dt, 7); m.vs = c.speed;
        m.rig.group.position.set(x, heightAt(x, z) + dy, z); m.rig.group.rotation.set(0, m.yaw, 0); m.rig.mesh.castShadow = d2 < 50 * 50 && dy > -0.5; setFar(m.rig, d2 > 60 * 60);
        m.acc = (m.acc || 0) + dt; const every = d2 > 90 * 90 ? 3 : d2 > 40 * 40 ? 2 : 1; if ((frameN + m.rig.seed) % every) continue;
        const pdt = m.acc; m.acc = 0; poseWalker(m, pdt, t, null);
      }
    });
  } catch (e) { console.warn('commuters', e); }
  window.__people = { hero, npcs, movers, statics, myBike };
  console.log('people: graph nodes', all.length, 'movers', movers.length, 'npcs', npcs.length, 'statics', statics.length, 'benches', benches.length);
}
