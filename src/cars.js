import * as THREE from 'three';
import { lampNight } from './winter.js';
import { hash, rng } from './config.js';
import { heightAt } from './terrain.js';
import { instancedGLB, collapsedModel, EXTRA } from './models.js';
// modern bodies (blender/spawnkit.py): smooth EV hatch / crossover / estate / fastback with LED light bars, + far LODs
EXTRA.push('car_ev_hatch', 'car_ev_cross', 'car_ev_estate', 'car_ev_fastback', 'car_ev_hatch_lod', 'car_ev_cross_lod', 'car_ev_estate_lod', 'car_ev_fastback_lod');

// Swedish street palette: lots of white / black / silver / grey estates, some dark blue, red, green, beige.
const COLORS = [0xcfd0cc, 0xcfd0cc, 0xd8d8d3, 0x141517, 0x141517, 0x9aa1a8, 0x9aa1a8, 0x5d636a, 0x5d636a, 0x1c2d4f, 0x23385e, 0x8f1b1b, 0x274a36, 0xb8ab90, 0x6b2433, 0x3d6e8f];
const BODIES = [['car_ev_estate', 26], ['car_ev_fastback', 20], ['car_ev_hatch', 22], ['car_ev_cross', 22], ['car_van', 7]];   // 2020s Stockholm mix (old boxy sedans retired)
const pickBody = (R) => { let r = R() * 97; for (const [n, w] of BODIES) if ((r -= w) < 0) return n; return 'car_ev_hatch'; };
const colorFor = (body, R) => body === 'car_van' ? (R() < 0.6 ? 0xd8d8d3 : COLORS[Math.floor(R() * COLORS.length)]) : COLORS[Math.floor(R() * COLORS.length)];

export function buildCars(scene, osm, world, models, hooks) {
  const roads = [];
  for (const e of osm.elements) {
    const t = e.tags; if (!t || !t.highway || !e.geometry || !/^(residential|tertiary|secondary|primary|unclassified|living_street|service)$/.test(t.highway)) continue;
    const w = ({ service: 4, living_street: 5, residential: 6.5 }[t.highway] || 8), pts = e.geometry.map(p => [(p.lon - 18.0685) * 111320 * Math.cos(59.3472 * Math.PI / 180), -(p.lat - 59.3472) * 110574]);
    roads.push({ pts, w, type: t.highway, slow: t.highway === 'living_street' });
  }
  const blocked = (x, z, r) => world.colliders.some(c => !(x < c.minx - r || x > c.maxx + r || z < c.minz - r || z > c.maxz + r));
  // ---- parked cars at kerbs (clustered in runs, like real kerbside parking)
  const byBody = {}, R = rng(4242);
  for (const r of roads) {
    if (r.type === 'service' || r.type === 'living_street') continue;   // no kerbside parking in the shared-space plaza
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 12) continue;
      const nx = -dz / L, nz = dx / L, yaw = Math.atan2(dx, dz);
      for (const side of [1, -1]) {
        let run = R() < 0.45;
        for (let d = 6; d < L - 6; d += 5.6 + R() * 0.8) {
          if (R() < 0.18) run = !run; if (!run || R() < 0.12) continue;
          const off = r.w / 2 - 0.95, x = a[0] + dx * d / L + nx * off * side, z = a[1] + dz * d / L + nz * off * side;
          if (Math.abs(x) > 520 || Math.abs(z) > 420 || blocked(x, z, 0.5)) continue;
          const body = pickBody(R);
          (byBody[body] ||= []).push({ x, y: heightAt(x, z), z, yaw: yaw + (side > 0 ? 0 : Math.PI) + (R() - 0.5) * 0.04, color: colorFor(body, R), kx: nx * side, kz: nz * side });
        }
      }
    }
  }
  world.carBoxes = []; for (const list of Object.values(byBody)) for (const it of list) if (Number.isFinite(it.x + it.z + it.yaw)) world.carBoxes.push(it.x, it.z, Math.cos(it.yaw), Math.sin(it.yaw));
  const lightMats = { head: [], tail: [] }; window.__parked = byBody;
  let parkedN = 0;
  for (const [body, list] of Object.entries(byBody)) {
    const lod = models[body + '_lod'], NEAR = 55;   // full detail within ~55 m of the chunk edge, ~1k-tri LOD beyond
    const inst = instancedGLB(scene, models[body] || models.car, list, { maxDist: lod ? NEAR : 260, collapse: ['Paint', 'Glass'] }); // parked: lights off, small parts merged (perf)
    if (lod) instancedGLB(scene, lod, list, { minDist: NEAR - 0.5, maxDist: 260, collapse: ['Paint', 'Glass'] });
    parkedN += list.length;
    if (inst.materials.HeadLight) lightMats.head.push(inst.materials.HeadLight); if (inst.materials.TailLight) lightMats.tail.push(inst.materials.TailLight);
  }
  // kerbside EV charging posts beside the parked cars near the spawn plaza (drawn by spawn.js)
  world.evChargers = [];
  for (const list of Object.values(byBody)) for (const it of list) {
    if (Math.hypot(it.x - 221, it.z - 56) > 75 || world.evChargers.length >= 6) continue;
    const x = it.x + it.kx * 1.75 + Math.sin(it.yaw) * 1.4, z = it.z + it.kz * 1.75 + Math.cos(it.yaw) * 1.4;   // on the kerb, beside the car's charge port
    if (!blocked(x, z, 0.3)) world.evChargers.push({ x, z, yaw: Math.atan2(-it.kx, -it.kz) });   // display faces the car
  }

  // ---- moving traffic on a simple road graph
  const key = (x, z) => Math.round(x) + ',' + Math.round(z), nodes = new Map();
  const node = (x, z) => { const k = key(x, z); if (!nodes.has(k)) nodes.set(k, { x, z, adj: [], big: false, slow: false }); return nodes.get(k); };
  for (const r of roads) { let prev = null; const big = /primary|secondary|tertiary/.test(r.type); for (const p of r.pts) { const n = node(p[0], p[1]); n.big ||= big; if (r.slow) n.slow = true; if (prev && prev !== n) { prev.adj.push(n); n.adj.push(prev); } prev = n; } }
  const all = [...nodes.values()].filter(n => n.adj.length && Math.hypot(n.x - 221, n.z - 56) < 400), bigs = all.filter(n => n.big);
  const cars = [], collapsedProtos = new Map();
  const spawn = (proto, color, speed, startSet, isBus) => {
    if (!collapsedProtos.has(proto)) collapsedProtos.set(proto, collapsedModel(proto, ['Paint', 'Glass', 'HeadLight', 'TailLight'])); // fewer draw calls
    const g = collapsedProtos.get(proto);
    const gg = g.clone(true); return spawnG(gg, color, speed, startSet, isBus);
  };
  const spawnG = (g, color, speed, startSet, isBus) => {
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; if (o.material.name === 'Paint') { o.material = o.material.clone(); o.material.color.set(color); } if (o.material.name === 'HeadLight') lightMats.head.push(o.material); if (o.material.name === 'TailLight') lightMats.tail.push(o.material); } });
    const start = startSet[Math.floor(R() * startSet.length)]; const to = start.adj[Math.floor(R() * start.adj.length)];
    cars.push({ g, from: start, to, t: R(), speed, bus: isBus }); scene.add(g);
  };
  for (let i = 0; i < 18 && all.length; i++) { const body = pickBody(R); spawn(models[body] || models.car, colorFor(body, R), 6 + R() * 4, all, false); }
  if (models.bus && bigs.length) for (let i = 0; i < 3; i++) spawn(models.bus, 0xc4161c, 5.5, bigs, true);
  const night = (st) => lampNight(st.hour) ?? 1 - Math.min(1, Math.max(0, (Math.sin((st.hour - 6) / 12 * Math.PI) * 52 + 3) / 9));   // winter.js schedule in December
  hooks.push((dt, t, st) => {
    const n = night(st);
    for (const m of lightMats.head) { m.emissive.set(0xfff0cf); m.emissiveIntensity = n * 3; }
    for (const m of lightMats.tail) { m.emissive.set(0xff1408); m.emissiveIntensity = 0.3 + n * 2.5; }
    for (const c of cars) {
      const dx = c.to.x - c.from.x, dz = c.to.z - c.from.z, L = Math.hypot(dx, dz) || 1; c.t += (c.from.slow && c.to.slow ? Math.min(c.speed, 2.8) : c.speed) * dt / L;   // 10 km/h in the shared space
      if (c.t >= 1) {
        const prev = c.from; c.from = c.to; let o = c.from.adj.filter(a => a !== prev); if (c.bus) { const ob = o.filter(a => a.big); if (ob.length) o = ob; }
        c.to = o.length ? o[Math.floor(R() * o.length)] : prev; c.t = 0;
      }
      const lane = c.bus ? 2.0 : 1.7, nx = -dz / L, nz = dx / L, x = c.from.x + dx * c.t + nx * lane, z = c.from.z + dz * c.t + nz * lane;
      c.g.position.set(x, heightAt(x, z), z);
      let d = Math.atan2(dx, dz) - c.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); c.g.rotation.y += d * Math.min(1, dt * (c.bus ? 3 : 6));
      c.g.visible = Math.hypot(x - st.x, z - st.z) < 420;
    }
  });
  console.log('cars: parked', parkedN, Object.fromEntries(Object.entries(byBody).map(([k, v]) => [k, v.length])), 'moving', cars.length);
}
