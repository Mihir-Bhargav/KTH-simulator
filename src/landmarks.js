import * as THREE from 'three';
import { lampNight } from './winter.js';
import { FLOOR, proj, LAT0, LON0, MX, MY, hash, rng } from './config.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EXTRA, instancedGLB } from './models.js';
import { ground as GROUND } from './terrain.js';
EXTRA.push('flagpole_tall', 't_poplar', 'cerberus');
import { heightAt } from './terrain.js';
import { buildPOI } from './poi.js';
import { buildSpawn } from './spawn.js';

const nightOf = (st) => lampNight(st.hour) ?? 1 - Math.min(1, Math.max(0, (Math.sin((st.hour - 6) / 12 * Math.PI) * 52 + 3) / 9));   // winter.js schedule in December

// Landmarks: gold crest on KTH E, Borggården fountain, the Borggården gate (flags, fence, poplars, vault), ivy.
export function buildLandmarks(scene, world, models, hooks, target = { x: 221, z: 56 }, osm = window.__kth?.osm) {
  try { crest(scene, world, models, hooks); } catch (e) { console.warn('crest', e); }
  try { libraryEntrance(scene, world, hooks); } catch (e) { console.warn('library', e); }
  try { fountain(scene, world, models, hooks, osm); } catch (e) { console.warn('fountain', e); }
  try { gateDressing(scene, world, models, hooks); } catch (e) { console.warn('gate', e); }
  try { ivy(scene, world); } catch (e) { console.warn('ivy', e); }
  if (!/nopoi/.test(location.search)) try { buildPOI(scene, world, models, hooks, osm); } catch (e) { console.warn('poi', e); }   // Entré signage, metro, cafés (poi.js)
  if (!/nospawn/.test(location.search)) try { buildSpawn(scene, world, models, hooks); } catch (e) { console.warn('spawn', e); }   // spawn-plaza furniture, paving, tree (spawn.js)
}

// ================================================================ KTH main building footprint surgery
// OSM (2026) maps the 1917 main building as two footprints: KTH: E (west wing + the plaza pavilion + west half of the
// gate range) and KTH: D (a multipolygon relation: east wing + east half of the gate range) which the campus extract lacks.
// The Borggården arch sits on their shared edge. Here: KTH: D is added, the gate range is cut out of both as its own
// footprint (bespoke facade + passage, see gateFacade / BESPOKE.gate) and the plaza pavilion is split off KTH: E
// (taller, steeper roof, clock lantern), so the wing along Osquars backe can carry the crest.
export const CORE = { gate: null, crest: null, blank: null, ops: [], vault: null, poplars: [], skipBarrier: new Set([185092537, 185092539]) };
const unproj = (x, z) => ({ lat: LAT0 - z / MY, lon: LON0 + x / MX });
// KTH: D outer ring (OSM way 8107990, projected), the three passage vertices removed
const D_RING = [[369.0, -14.7], [381.0, -49.1], [387.9, -46.7], [392.7, -47.8], [394.1, -52.4], [391.1, -55.9], [332.4, -79.3], [330.9, -74.8], [327.4, -64.1], [348.1, -56.5],
  [346.6, -52.3], [332.9, -15.6], [319.2, 21.2], [303.3, 14.7], [296.9, 30.8], [289.3, 42.2], [285.6, 50.9], [281.3, 61.2], [279.8, 65.1], [279.5, 66.2], [299.2, 74.3],
  [302.2, 68.1], [308.9, 70.8], [329.9, 28.4], [340.9, -4.0], [349.4, -1.2], [354.0, -15.3], [355.2, -19.1]];
const near2 = (p, q, tol = 0.6) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol;
export function patchFootprints(osm) {
  if (!osm || osm.__core) return; osm.__core = true;
  const els = osm.elements;
  const K = els.find(e => e.id === 33036337 && e.geometry);
  if (K) {
    let r = K.geometry.map(g => proj(g.lat, g.lon)); if (near2(r[0], r[r.length - 1], 0.01)) r.pop();
    const i = r.findIndex(p => near2(p, [156, -262], 1.2)), j = r.findIndex(p => near2(p, [158, -249], 1.2));
    if (i >= 0 && j > i) {
      const geo = (q) => [...q, q[0]].map(([x, z]) => unproj(x, z));
      K.geometry = geo([...r.slice(0, i + 1), ...r.slice(j)]);
      els.push({ type: 'way', id: 9100000003, tags: { building: 'university', 'building:levels': '3', 'roof:shape': 'flat', 'kth:part': 'innovation' }, geometry: geo(r.slice(i, j + 1)) });
    } else console.warn('patchFootprints: KTH Innovation footprint changed in OSM');
  }
  const E = els.find(e => e.id === 8107989 && e.geometry); if (!E) return;
  let ring = E.geometry.map(g => proj(g.lat, g.lon)); if (near2(ring[0], ring[ring.length - 1], 0.01)) ring.pop();
  const archF = ring.find(p => near2(p, [275.2, 36.5])), backF = ring.find(p => near2(p, [280.3, 23.9]));
  if (!archF || !backF) { console.warn('patchFootprints: KTH: E changed in OSM'); return; }
  const pass = [[280.3, 23.9], [277.7, 30.2], [275.2, 36.5]];
  ring = ring.filter(p => !pass.some(q => near2(p, q)));
  const ix = (q) => ring.findIndex(p => near2(p, q));
  let i0 = ix([230.6, 47.0]); if (i0 < 0) return; ring = [...ring.slice(i0), ...ring.slice(0, i0)];
  const i1 = ix([232.9, 41.0]), iB = ix([263.8, 17.4]), iC = ix([260.7, 30.9]), iW = ix([226.4, 38.4]), iW2 = ix([234.0, 15.7]);
  if ([i1, iB, iC, iW, iW2].some(i => i < 0)) { console.warn('patchFootprints: unexpected KTH: E ring'); return; }
  // pavilion = plaza block: 24.7 m deep along the wing direction
  const p0 = ring[0], p1 = ring[i1], dl = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), wd = [(p1[0] - p0[0]) / dl, (p1[1] - p0[1]) / dl];
  const Q1 = [p0[0] + wd[0] * 24.7, p0[1] + wd[1] * 24.7];
  const pav = [ring[0], ring[i1], Q1, ...ring.slice(iC)];
  const wing = [...ring.slice(i1, iB + 1), ring[iC], Q1];
  const gate = [ring[iC], [289.3, 42.2], [296.9, 30.8], ring[iB]];
  const geo = (r) => [...r, r[0]].map(([x, z]) => unproj(x, z));
  const tags0 = E.tags;
  E.geometry = geo(wing); E.tags = { ...tags0, 'building:levels': '4', 'kth:part': 'wing' };
  els.push({ type: 'way', id: 9100000001, tags: { ...tags0, 'kth:part': 'pavilion', 'building:levels': '5' }, geometry: geo(pav) });
  els.push({ type: 'way', id: 9100000002, tags: { building: 'university', 'building:levels': '3', 'building:material': 'brick', 'building:colour': 'firebrick', 'roof:colour': 'firebrick', 'roof:shape': 'hipped', 'kth:part': 'gate' }, geometry: geo(gate) });
  if (!els.some(e => e.id === 4238189 || e.tags?.name === 'KTH: D'))
    els.push({ type: 'way', id: 4238189, tags: { building: 'university', 'building:colour': 'firebrick', 'building:levels': '5', 'building:material': 'brick', 'building:use': 'education', name: 'KTH: D', ref: '43:3', 'roof:colour': 'firebrick', 'roof:shape': 'hipped' }, geometry: geo(D_RING) });
  // gate frame: F = arch axis on the front facade line, T along the facade (west -> east), N out to the forecourt / Valhallavägen
  const A = ring[iC], B = [289.3, 42.2], L = Math.hypot(B[0] - A[0], B[1] - A[1]), T = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], N = [-T[1], T[0]];
  const F = [archF[0], archF[1]], at = (t, n) => [F[0] + T[0] * t + N[0] * n, F[1] + T[1] * t + N[1] * n];
  const tn = (p) => [(p[0] - F[0]) * T[0] + (p[1] - F[1]) * T[1], (p[0] - F[0]) * N[0] + (p[1] - F[1]) * N[1]];
  const depth = -tn(backF)[1];
  CORE.gate = { F, T, N, at, tn, depth, rI: 3.6, spring: 3.3, fenceN: 24.9, tL: tn([250.9, 53.6])[0], tR: tn([279.8, 65.1])[0] };
  // poplars in the forecourt (OSM trees 7762358360/61) and the crest spot on the wing's Osquars backe face
  CORE.poplars = [[261.2, 46.9], [277.8, 53.3]];
  // crest: on the wing's short south end beside the pavilion (photo 5: left of the big corner block, high under the eaves)
  const W0 = ring[iW], W1 = ring[i1], wl = Math.hypot(W1[0] - W0[0], W1[1] - W0[1]), wdir = [(W1[0] - W0[0]) / wl, (W1[1] - W0[1]) / wl];
  let wn = [wdir[1], -wdir[0]]; if (wn[1] < 0) wn = [-wn[0], -wn[1]];   // outward = south, towards the plaza
  const cp = [W0[0] + wdir[0] * wl * 0.45, W0[1] + wdir[1] * wl * 0.45];
  CORE.crest = { x: cp[0], z: cp[1], nx: wn[0], nz: wn[1], h: 12.9 };
  CORE.blank = [{ x: cp[0], z: cp[1], r: 3.0, y0: 9.6, y1: 17.5 }];
  CORE.inForecourt = (x, z, m = 0) => { const [t, n] = tn([x, z]); return t > CORE.gate.tL - m && t < CORE.gate.tR + m && n > -m && n < CORE.gate.fenceN + m; };
}

// The library's glazed entrance wall on Osquars backe (visitor report; Street View). The street climbs ~3 m along it, so
// the ground storey follows the pavement and everything above the transom stays level.
function libraryEntrance(scene, world, hooks) {
  const lib = world.colliders.find(c => c.name === 'KTH: Biblioteket'); if (!lib) return;
  const a = [240.3, -37], b = [263, -87], len = Math.hypot(b[0] - a[0], b[1] - a[1]), T = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], N = [-T[1], T[0]];
  const at = (u, y, d) => [a[0] + T[0] * u + N[0] * d, y, a[1] + T[1] * u + N[1] * d];
  const ground = (u, d = 0.6) => { const p = at(u, 0, d); return heightAt(p[0], p[2]); };
  const inner = 0.8, door0 = 14, door1 = 32, yT = ground(door1, 2) + 3.6, yTop = Math.min(lib.top - 1.6, yT + 6.2);
  const tex = (w, h, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  };
  // one 3 m x 3.6 m ground-floor bay: a dim, warm reading room behind slim dark mullions
  const inside = tex(256, 320, (k, w, h) => {
    const g = k.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2b221b'); g.addColorStop(0.45, '#8a6a45'); g.addColorStop(1, '#33271d'); k.fillStyle = g; k.fillRect(0, 0, w, h);
    k.fillStyle = 'rgba(255,224,170,.85)'; for (const x of [48, 176]) k.fillRect(x, 40, 34, 4);
    k.fillStyle = 'rgba(30,21,15,.55)'; k.fillRect(20, 190, 92, 100); k.fillRect(150, 214, 86, 76);
    k.fillStyle = 'rgba(255,214,150,.18)'; for (let y = 204; y < 286; y += 24) k.fillRect(24, y, 84, 3);
    k.fillStyle = '#1b1d20'; for (const x of [0, w / 2 - 2, w - 5]) k.fillRect(x, 0, 5, h); k.fillRect(0, 0, w, 7); k.fillRect(0, h - 9, w, 9); k.fillRect(0, 78, w, 3);
  });
  // one 1.5 m x 2.05 m pane of the upper curtain wall
  const grid = tex(128, 176, (k, w, h) => {
    const g = k.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#8d9fac'); g.addColorStop(0.5, '#9badb9'); g.addColorStop(1, '#8d9fac'); k.fillStyle = g; k.fillRect(0, 0, w, h);
    k.fillStyle = '#c9cdd0'; k.fillRect(0, 0, 3, h); k.fillRect(0, 0, w, 3);
  });
  const lower = new THREE.MeshStandardMaterial({ map: inside, emissive: 0xffffff, emissiveMap: inside, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.1, side: THREE.DoubleSide });
  const upper = new THREE.MeshStandardMaterial({ map: grid, roughness: 0.2, metalness: 0.55, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.55, metalness: 0.6 });
  const stone = new THREE.MeshStandardMaterial({ color: 0x8d8a83, roughness: 0.9 });
  const quad = (pts, uv, m) => {
    const g = new THREE.BufferGeometry(), i = [0, 1, 2, 0, 2, 3];
    g.setAttribute('position', new THREE.Float32BufferAttribute(i.flatMap(j => pts[j]), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(i.flatMap(j => uv[j]), 2)); g.computeVertexNormals();
    const q = new THREE.Mesh(g, m); q.receiveShadow = true; scene.add(q); return q;
  };
  { // the glass stands proud of the footprint: give it its own collider so neither player nor camera sinks into it
    const poly = [[0, 0], [len, 0], [len, 0.95], [0, 0.95]].map(([u, d]) => { const p = at(u, 0, d); return [p[0], p[2]]; });
    world.colliders.push({ poly, minx: Math.min(...poly.map(p => p[0])), maxx: Math.max(...poly.map(p => p[0])), minz: Math.min(...poly.map(p => p[1])), maxz: Math.max(...poly.map(p => p[1])), y: lib.y, top: yTop });
  }
  const n = Math.round(len / 3), bay = len / n;
  for (let i = 0; i < n; i++) {
    const u0 = i * bay, u1 = u0 + bay, g0 = ground(u0), g1 = ground(u1);
    quad([at(u0, g0 + 0.2, inner), at(u1, g1 + 0.2, inner), at(u1, yT, inner), at(u0, yT, inner)], [[0, 0], [1, 0], [1, (yT - g1) / 3.6], [0, (yT - g0) / 3.6]], lower);
    quad([at(u0, g0 - 0.6, inner + 0.05), at(u1, g1 - 0.6, inner + 0.05), at(u1, g1 + 0.2, inner + 0.05), at(u0, g0 + 0.2, inner + 0.05)], [[0, 0], [1, 0], [1, 1], [0, 1]], stone);
  }
  for (const u of [0, len]) { // close the ends of the glass box against the brick
    const g = ground(u);
    quad([at(u, g - 0.6, 0), at(u, g - 0.6, inner + 0.05), at(u, yTop + 0.2, inner + 0.05), at(u, yTop + 0.2, 0)], [[0, 0], [1, 0], [1, 1], [0, 1]], dark);
  }
  const cols = len / 1.5, rows = (yTop - yT) / 2.05;
  quad([at(0, yT, inner), at(len, yT, inner), at(len, yTop, inner), at(0, yTop, inner)], [[0, 0], [cols, 0], [cols, rows], [0, rows]], upper);
  const beam = (u, w, y, h, d0, d1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d1 - d0), dark); m.position.set(...at(u, y, (d0 + d1) / 2)); m.rotation.y = Math.atan2(-T[1], T[0]); m.castShadow = m.receiveShadow = true; scene.add(m);
  };
  beam(len / 2, len, yTop + 0.1, 0.2, 0.3, inner + 0.15);
  beam(len / 2, len, yT, 0.16, 0.3, inner + 0.1);
  beam((door0 + door1) / 2, door1 - door0, yT, 0.3, inner, 2.4);   // entrance canopy
  // the name stands on the canopy's front edge
  const word = tex(1024, 96, (k, w, h) => { k.clearRect(0, 0, w, h); k.fillStyle = '#eef0f2'; k.font = '700 74px "Helvetica Neue", Arial, sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText('B I B L I O T E K E T', w / 2, h / 2 + 4); });
  const name = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 0.8), new THREE.MeshStandardMaterial({ map: word, emissive: 0xffffff, emissiveMap: word, emissiveIntensity: 0.3, alphaTest: 0.5, side: THREE.DoubleSide }));
  name.position.set(...at((door0 + door1) / 2, yT + 0.57, 2.3)); name.rotation.y = Math.atan2(N[0], N[1]); scene.add(name);
  hooks.push((dt, t, st) => { const k = nightOf(st); lower.emissiveIntensity = 0.45 + 1.5 * k; });
}

function crest(scene, world, models, hooks) {
  const C = CORE.crest; if (!C || !models.crest) return;
  const wing = world.colliders.find(c => c.id === 8107989), base = wing ? wing.y : heightAt(C.x, C.z);
  const c = models.crest.clone(true);
  c.scale.setScalar(1.85);
  c.position.set(C.x + C.nx * 0.12, base + C.h, C.z + C.nz * 0.12);
  c.rotation.y = Math.atan2(-C.nx, -C.nz);
  c.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material?.name === 'Gold') { o.material = o.material.clone(); o.material.envMapIntensity = 1.6; } } });
  scene.add(c); C.y = c.position.y + 0.6;
  const light = new THREE.SpotLight(0xffe2b0, 0, 30, 0.42, 0.6, 1.3); light.position.set(c.position.x + C.nx * 7, c.position.y - 6, c.position.z + C.nz * 7); light.target.position.copy(c.position); scene.add(light, light.target);
  hooks.push((dt, t, st) => { light.intensity = nightOf(st) * 140; });
  console.log('crest at', c.position.x.toFixed(1), c.position.y.toFixed(1), c.position.z.toFixed(1));
}
function fountain(scene, world, models, hooks, osm) {
  if (!models.fountain || !osm) return;
  for (const e of osm.elements) {
    const t = e.tags || {}; if (t.amenity !== 'fountain' || !e.geometry) continue;
    const pts = e.geometry.map(p => proj(p.lat, p.lon)), cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const r = Math.max(...pts.map(p => Math.hypot(p[0] - cx, p[1] - cz)));
    const f = models.fountain.clone(true), s = Math.min(1.4, Math.max(0.5, r / 6.8));
    let ymin = 1e9; for (const p of pts) ymin = Math.min(ymin, heightAt(p[0], p[1]));
    f.position.set(cx, Math.min(ymin, heightAt(cx, cz)) + 0.02, cz); f.scale.set(s, 1, s);
    const waters = [], sprays = [];
    f.traverse(o => {
      if (!o.isMesh) return; o.receiveShadow = true; o.castShadow = o.material.name.startsWith('Stone');
      if (o.material.name === 'Water') { o.material = waterMat(); waters.push(o.material); o.castShadow = false; }
      if (o.material.name === 'Spray') { o.material = new THREE.MeshStandardMaterial({ color: 0xdff2ff, transparent: true, opacity: 0.4, roughness: 0.2, depthWrite: false }); sprays.push(o); o.castShadow = false; }
    });
    scene.add(f);
    const R = 7.35 * s;   // outer edge of the model's stone step
    const poly = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2; return [cx + Math.cos(a) * R, cz + Math.sin(a) * R]; });
    world.colliders.push({ id: 'fountain', low: true, poly, minx: cx - R, maxx: cx + R, minz: cz - R, maxz: cz + R, y: 0, top: 0.6 });   // low: the camera may look over it
    (world.keepOut ||= []).push({ x: cx, z: cz, r: R + 0.35 });
    hooks.push((dt, tt) => { for (const m of waters) m.userData.t.value = tt; for (const s of sprays) s.material.opacity = 0.32 + 0.1 * Math.sin(tt * 9 + s.id); });
    console.log('fountain at', cx.toFixed(0), cz.toFixed(0), 'r', r.toFixed(1));
  }
}

function waterMat() {
  const m = new THREE.MeshStandardMaterial({ color: 0x2f6f86, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.9 });
  const t = { value: 0 }; m.userData.t = t;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = t;
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uT; varying vec3 vWP;\n' + sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      { vec2 p = vWP.xz; float a = sin(p.x * 3.1 + uT * 2.2) + sin(p.y * 2.7 - uT * 1.9) + 0.6 * sin((p.x + p.y) * 5.3 + uT * 3.7);
        float b = cos(p.x * 2.3 - uT * 1.7) + cos(p.y * 3.3 + uT * 2.4);
        normal = normalize(normal + (viewMatrix * vec4(a * 0.06, 0.0, b * 0.06, 0.0)).xyz); }`);
  };
  m.customProgramCacheKey = () => 'kthwater'; return m;
}

// ================================================================ Borggården gate: dressing (flags, fence, piers, poplars ground, vault, lamps)
const SE_BLUE = '#006aa7', SE_YELLOW = '#fecc00';
function flagTexture() {
  const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d');
  x.fillStyle = SE_BLUE; x.fillRect(0, 0, 320, 200); x.fillStyle = SE_YELLOW; x.fillRect(100, 0, 40, 200); x.fillRect(0, 80, 320, 40);
  // faint weave so the cloth catches light
  const id = x.getImageData(0, 0, 320, 200), d = id.data; for (let i = 0; i < d.length; i += 4) { const k = ((i / 4) % 320 + Math.floor(i / 4 / 320)) % 2 ? 1.03 : 0.97; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } x.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; return t;
}
function flagMaterial(time, seed, len) {
  const m = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.82 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = time;
    const wave = `float fx = max(position.x - 0.06, 0.0), w = fx / ${len.toFixed(2)};
      float ph = fx * 1.7 - uT * 3.6 + ${seed.toFixed(2)}, ph2 = fx * 4.1 - uT * 6.3 + ${(seed * 1.7).toFixed(2)} + position.y * 1.3;
      float dz = (sin(ph) * 0.3 + sin(ph2) * 0.07) * w;
      float dzdx = (cos(ph) * 1.7 * 0.3 + cos(ph2) * 4.1 * 0.07) * w + (sin(ph) * 0.3 + sin(ph2) * 0.07) / ${len.toFixed(2)};`;
    sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n { ${wave} objectNormal = normalize(vec3(-dzdx, 0.0, 1.0)); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n { ${wave} transformed.z += dz; transformed.y -= w * w * 0.28 + sin(ph * 0.5) * 0.06 * w; transformed.x -= w * w * 0.12; }`);
  };
  m.customProgramCacheKey = () => 'seflag' + seed; return m;
}

// merged static pieces: boxes (granite / iron) and lathes
class Pieces {
  constructor() { this.g = []; }
  box(cx, cy, cz, w, h, d, yaw = 0, col = [1, 1, 1]) { // centre bottom at (cx, cy, cz); yaw about Y; w along local x
    const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); g.rotateY(yaw); g.translate(cx, cy, cz); this.paint(g, col); this.g.push(g); return this;
  }
  geo(g, col) { this.paint(g, col); this.g.push(g); return this; }
  paint(g, col) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.index) { const ng = g.toNonIndexed(); g.copy(ng); } }
  mesh(mat, cast = true) { if (!this.g.length) return null; for (const g of this.g) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); const m = new THREE.Mesh(mergeGeometries(this.g), mat); m.castShadow = cast; m.receiveShadow = true; return m; }
}
const latheGeo = (prof, seg = 12) => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg);

function gateDressing(scene, world, models, hooks) {
  const G = CORE.gate; if (!G) return;
  const { at, T, N } = G, yawT = Math.atan2(-T[1], T[0]);   // rotation.y that maps local +x onto T
  const time = { value: 0 }; hooks.push((dt, t) => { time.value = t; });
  const R = rng(1917);
  const granite = new Pieces(), iron = new Pieces();
  const gcol = (k = 1) => { const v = (0.86 + R() * 0.12) * k; return [0.15 * v, 0.142 * v, 0.132 * v]; };
  const icol = [0.06, 0.065, 0.07];
  const addCollider = (pts) => { const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]); world.colliders.push({ id: 'gate-dress', poly: pts, minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs), y: 0, top: 3 }); };
  const rect = (t, n, ht, hn) => [at(t - ht, n - hn), at(t + ht, n - hn), at(t + ht, n + hn), at(t - ht, n + hn)];
  // ---- piers: gate piers (granite ashlar, cap, low pyramid) and the taller dog piers, where the solid granite walls
  // from the wings meet the iron railings, each carrying one of Carl Milles' granite guardian dogs ("dog-like figures inspired by Cerberus", Millesgarden), both facing in to the gate
  const nF = G.fenceN, gateHalf = 2.05, dogT = 7.8;   // dog piers: distance either side of the arch axis
  const dogGeo = (() => { // the Blender sculpt (blender/statues.py) as one plain geometry, +x = facing
    if (!models.cerberus) return null; const gs = []; models.cerberus.updateMatrixWorld(true);
    models.cerberus.traverse(o => { if (o.isMesh) { const g = o.geometry.clone().applyMatrix4(o.matrixWorld); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); gs.push(g.index ? g.toNonIndexed() : g); } });
    return gs.length ? mergeGeometries(gs) : null;
  })();
  const statue = (x, y, z, face) => { // face = +1: head along +T, -1: along -T
    const g = dogGeo.clone().scale(0.92, 0.92, 0.92).rotateY(yawT + (face < 0 ? Math.PI : 0)).translate(x, y, z);
    const n = g.attributes.position.count, P = g.attributes.position.array, c = new Float32Array(n * 3), base = gcol(1.1);
    for (let i = 0; i < n; i++) { const k = 0.9 + 0.2 * hash(`${Math.round(P[i * 3] * 40)},${Math.round(P[i * 3 + 1] * 40)},${Math.round(P[i * 3 + 2] * 40)}`) / 4294967296; c[i * 3] = base[0] * k; c[i * 3 + 1] = base[1] * k; c[i * 3 + 2] = base[2] * k; } // granite speckle
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); granite.g.push(g);
  };
  const pier = (t, w, h, dog) => {
    const [x, z] = at(t, nF), y = heightAt(x, z) - 0.15;
    for (let k = 0, yy = y; yy < y + h - 0.05; k++) { const hh = Math.min(0.62, y + h - yy); granite.box(x, yy, z, w + (k % 2 ? 0.0 : 0.015), hh - 0.012, w + (k % 2 ? 0.015 : 0), yawT, gcol()); yy += hh; } // ashlar courses
    granite.box(x, y + h, z, w + 0.16, 0.08, w + 0.16, yawT, gcol(0.95)).box(x, y + h + 0.08, z, w + 0.24, 0.2, w + 0.24, yawT, gcol(1.05));
    if (dog && dogGeo) statue(x, y + h + 0.28, z, t < 0 ? 1 : -1);
    else granite.box(x, y + h + 0.28, z, w + 0.1, 0.1, w + 0.1, yawT, gcol(1.0));
    addCollider(rect(t, nF, w / 2 + 0.1, w / 2 + 0.1));
  };
  pier(-gateHalf - 0.45, 0.86, 2.55, false); pier(gateHalf + 0.45, 0.86, 2.55, false);
  pier(-dogT, 1.05, 2.95, true); pier(dogT, 1.05, 2.95, true);   // photo 7: the dog piers stand about a course taller than the gate piers
  // ---- solid granite ashlar walls, dog pier -> wing, following the ground
  const wall = (t0, t1, H = 2.7) => {
    const ns = Math.max(1, Math.round((t1 - t0) / 1.1)), w = (t1 - t0) / ns;
    for (let q = 0; q < ns; q++) {
      const t = t0 + w * (q + 0.5), [x, z] = at(t, nF), y = heightAt(x, z) - 0.15;
      for (let yy = y; yy < y + H - 0.05;) { const hh = Math.min(0.54, y + H - yy); granite.box(x, yy, z, w - 0.012, hh - 0.012, 0.5, yawT, gcol()); yy += hh; }
      granite.box(x, y + H, z, w + 0.02, 0.14, 0.66, yawT, gcol(1.05));
    }
    addCollider([at(t0, nF - 0.35), at(t1, nF - 0.35), at(t1, nF + 0.35), at(t0, nF + 0.35)]);
  };
  wall(G.tL, -dogT - 0.5); wall(dogT + 0.5, G.tR);
  // ---- iron railings: dense square bars with spear heads, three rails, following the ground
  const rail = (t0, t1, n, H = 2.05) => {
    const L = t1 - t0, nb = Math.round(L / 0.125);
    for (let k = 0; k <= nb; k++) {
      const t = t0 + L * k / nb, [x, z] = at(t, n), y = heightAt(x, z) - 0.05;
      iron.box(x, y, z, 0.028, H, 0.028, yawT, icol);
      iron.geo(new THREE.ConeGeometry(0.035, 0.11, 4, 1).rotateY(Math.PI / 4 + yawT).translate(x, y + H + 0.05, z), icol);
    }
    for (const [yy, hh] of [[0.1, 0.05], [0.32, 0.04], [H - 0.16, 0.06]]) { // rails as short segments that follow the slope
      const ns = Math.max(1, Math.round(L / 1.5));
      for (let q = 0; q < ns; q++) { const ta = t0 + L * q / ns, tb = t0 + L * (q + 1) / ns, tm = (ta + tb) / 2, [x, z] = at(tm, n), y = heightAt(x, z) - 0.05; iron.box(x, y + yy, z, tb - ta + 0.02, hh, 0.05, yawT, icol); }
    }
    for (let k = 0; k < nb; k += 2) { const t = t0 + L * (k + 0.5) / nb, [x, z] = at(t, n), y = heightAt(x, z) - 0.05; iron.box(x, y + 0.14, z, 0.022, 0.18, 0.022, yawT, icol); } // dog bars
    const [a0, b0] = [at(t0, n - 0.3), at(t1, n + 0.3)]; addCollider([at(t0, n - 0.3), at(t1, n - 0.3), at(t1, n + 0.3), at(t0, n + 0.3)]);
  };
  rail(-dogT + 0.55, -gateHalf - 0.9, nF); rail(gateHalf + 0.9, dogT - 0.55, nF);
  // ---- gate leaves, swung open into the forecourt (as in the photo): bars with spears, rails, arched top rail, scroll rings
  for (const s of [-1, 1]) {
    const phi = 1.32, LW = gateHalf - 0.06, lp = (f) => at(s * gateHalf - s * Math.cos(phi) * LW * f, nF - Math.sin(phi) * LW * f);
    const pa = lp(0), pb = lp(1), mid = lp(0.5), lyaw = Math.atan2(-(pb[1] - pa[1]), pb[0] - pa[0]), yb = heightAt(mid[0], mid[1]) - 0.04;
    const nb = 15;
    for (let k = 0; k <= nb; k++) {
      const f = k / nb, [x, z] = lp(f), H = 2.02 + 0.3 * f;
      iron.box(x, yb, z, 0.03, H, 0.03, lyaw, icol);
      iron.geo(new THREE.ConeGeometry(0.035, 0.12, 4, 1).rotateY(Math.PI / 4 + lyaw).translate(x, yb + H + 0.05, z), icol);
    }
    for (const [yy, hh] of [[0.12, 0.06], [0.45, 0.05], [1.75, 0.06]]) iron.box(mid[0], yb + yy, mid[1], LW, hh, 0.05, lyaw, icol);
    for (let q = 0; q < 6; q++) { const f0 = q / 6, f1 = (q + 1) / 6, m2 = lp((f0 + f1) / 2); iron.box(m2[0], yb + 2.0 + 0.15 * (f0 + f1), m2[1], LW / 6 + 0.03, 0.06, 0.05, lyaw, icol); }
    for (let q = 0; q < 5; q++) { const m2 = lp((q + 0.5) / 5); iron.geo(new THREE.TorusGeometry(0.13, 0.014, 4, 12).rotateY(lyaw).translate(m2[0], yb + 1.48, m2[1]), icol); }
  }
  const gm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  const im = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.65 });
  // ---- flag poles: in the forecourt, either side of the arch, Swedish flags
  if (models.flagpole_tall) {
    for (const [i, s] of [[0, -1], [1, 1]]) {
      const [x, z] = at(s * 4.4, 10.5), p = models.flagpole_tall.clone(true), y = heightAt(x, z);
      p.position.set(x, y - 0.05, z); p.scale.setScalar(1.12);
      const fly = [T[0] * 0.82 + N[0] * 0.57, T[1] * 0.82 + N[1] * 0.57]; p.rotation.y = Math.atan2(-fly[1], fly[0]);
      p.traverse(o => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; if (o.material.name === 'Flag') o.material = flagMaterial(time, i * 2.3 + 0.7, 3.2); });
      scene.add(p); addCollider(rect(s * 4.4, 10.5, 0.45, 0.45));
    }
  }
  // ---- bollards, planters and granite blocks on the plaza in front of the fence (photo 7: one black bollard in front
  // of each planter; the planters are round grey-brown timber tubs with spruce sprigs and red flowers)
  const bl = [];
  for (const t of [-10.2, 10.4]) { const [x, z] = at(t, nF + 3.3); bl.push({ x, y: heightAt(x, z), z, yaw: 0 }); }
  for (const t of [-10.5, 10.5]) {
    const [x, z] = at(t, nF + 1.6), y = heightAt(x, z) - 0.04;
    const tub = latheGeo([[0, 0.02], [0.5, 0.02], [0.52, 0.06], [0.57, 0.3], [0.58, 0.52], [0.6, 0.56], [0.53, 0.58], [0.5, 0.5], [0, 0.5]], 20).translate(x, y, z);
    granite.geo(tub, [0.12, 0.1, 0.085]);
    for (const yy of [0.12, 0.44]) granite.geo(new THREE.TorusGeometry(0.565 + yy * 0.04, 0.012, 3, 24).rotateX(Math.PI / 2).translate(x, y + yy, z), [0.05, 0.05, 0.05]); // hoops
    granite.geo(new THREE.SphereGeometry(0.5, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 1).translate(x, y + 0.5, z), [0.025, 0.06, 0.035]); // spruce sprigs
    for (let k = 0; k < 9; k++) { const a = k * 2.4 + t, r = 0.12 + (k % 3) * 0.13, h = Math.sqrt(Math.max(0, 1 - (r / 0.5) ** 2)) * 0.21; granite.geo(new THREE.IcosahedronGeometry(0.06, 0).translate(x + Math.cos(a) * r, y + 0.5 + h, z + Math.sin(a) * r), [0.42, 0.03, 0.05]); } // red flowers
    addCollider(rect(t, nF + 1.6, 0.6, 0.6));
  }
  for (const t of [G.tL - 1.2, G.tR + 1.2]) { const [x, z] = at(t, nF + 2.0), y = heightAt(x, z); granite.box(x, y - 0.1, z, 1.9, 0.55, 0.62, yawT, gcol(1.05)); addCollider(rect(t, nF + 2.0, 1.0, 0.4)); }
  if (models.bollard) instancedGLB(scene, models.bollard, bl, { maxDist: 200 });
  for (const [P, mat] of [[granite, gm], [iron, im]]) { const m = P.mesh(mat); if (m) scene.add(m); }
  // ---- setts: forecourt, passage and the plaza strip in front (painted into the ground canvases before commitGround)
  if (GROUND.fill) {
    let a = Math.atan2(T[1], T[0]); a = (a % Math.PI + Math.PI) % Math.PI; const pat = `rgb(255,0,${Math.round(a / Math.PI * 255)})`;
    GROUND.fill([at(G.tL - 1.5, 0.2), at(G.tR + 1.5, 0.2), at(G.tR + 3, nF + 6.5), at(G.tL - 3, nF + 6.5)], { m: '#000', c: '#9c968c', p: pat });
    GROUND.fill([at(-G.rI - 0.3, 0.5), at(G.rI + 0.3, 0.5), at(G.rI + 0.3, -G.depth - 0.5), at(-G.rI - 0.3, -G.depth - 0.5)], { m: '#000', c: '#8f897f', p: pat });
    if (GROUND.stroke) GROUND.stroke([at(-1.2, nF + 6), at(-1.2, -G.depth)], 0.01, {});
  }
  // ---- passage vault with the blue-green mosaic, hanging lanterns
  vault(scene, hooks);
  console.log('gate dressing at', at(0, 0).map(v => v.toFixed(1)).join(','), 'fence n', nF.toFixed(1), 't', G.tL.toFixed(1), G.tR.toFixed(1));
}
// lightweight foliage material for the planter shrubs (atlas + alpha test), no wind
function foliageMatLite(m, atlas) { const n = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.5, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }); n.name = m.name; return n; }

function mosaicTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  // design: deep blue ground, rows of large turquoise wave-scallops (clouds / water), thin gold lines, dark rib bands
  const g = document.createElement('canvas'); g.width = g.height = S; const y = g.getContext('2d');
  y.fillStyle = '#091c30'; y.fillRect(0, 0, S, S);
  const R = rng(77);
  for (let row = 0; row < 4; row++) for (let k = -1; k < 4; k++) {
    const cx = (k + (row % 2) * 0.5) * S / 3, cy = row * S / 4 + S / 8, rr = S / 7;
    const grd = y.createRadialGradient(cx - rr * 0.2, cy - rr * 0.3, rr * 0.1, cx, cy, rr);
    grd.addColorStop(0, '#3fa6b0'); grd.addColorStop(0.5, '#1c7690'); grd.addColorStop(1, '#0e4562');
    y.fillStyle = grd; y.beginPath(); y.ellipse(cx, cy, rr * 1.15, rr * 0.78, 0, 0, Math.PI * 2); y.fill();
    y.strokeStyle = '#0a2236'; y.lineWidth = 5; y.stroke();
    y.strokeStyle = '#c9a54a'; y.lineWidth = 2; y.beginPath(); y.ellipse(cx, cy, rr * 0.8, rr * 0.5, 0, Math.PI * 1.1, Math.PI * 1.9); y.stroke();
    y.strokeStyle = '#69c4c4'; y.lineWidth = 3; y.beginPath(); y.arc(cx - rr * 0.2, cy + rr * 0.05, rr * 0.38, Math.PI * 1.1, Math.PI * 1.85); y.stroke();
  }
  y.fillStyle = '#0a1e30'; y.fillRect(0, 0, S, 14); y.fillRect(0, S / 2 - 7, S, 14);       // rib bands across the vault
  y.fillStyle = '#c9a54a'; y.fillRect(0, 14, S, 3); y.fillRect(0, S / 2 + 7, S, 3);
  // tesserae: sample the design per 6 px cell, jitter, dark grout
  const src = y.getImageData(0, 0, S, S).data; x.fillStyle = '#13202a'; x.fillRect(0, 0, S, S);
  const cs = 6;
  for (let j = 0; j < S; j += cs) for (let i = 0; i < S; i += cs) {
    const o = ((j + 3) * S + (i + 3)) * 4, v = 0.86 + R() * 0.26;
    x.fillStyle = `rgb(${Math.min(255, src[o] * v) | 0},${Math.min(255, src[o + 1] * v) | 0},${Math.min(255, src[o + 2] * v) | 0})`;
    x.fillRect(i + 0.6 + R() * 0.6, j + 0.6 + R() * 0.6, cs - 1.4, cs - 1.4);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

function vault(scene, hooks) {
  const V = CORE.vault; if (!V) return;
  const { Fc, Bc, T, rI, ys0 } = V, N = 24, len = Math.hypot(Bc[0] - Fc[0], Bc[1] - Fc[1]);
  const pos = [], nrm = [], uv = [], idx = [];
  for (let k = 0; k <= N; k++) {
    const a = Math.PI * k / N, c = Math.cos(a), s = Math.sin(a);
    for (const [P, v] of [[Fc, 0], [Bc, len]]) {
      pos.push(P[0] + T[0] * rI * c, ys0 + rI * s, P[1] + T[1] * rI * c); nrm.push(-c * T[0], -s, -c * T[1]); uv.push(k / N * Math.PI * rI / 4.4, v / 4.4);
    }
  }
  for (let k = 0; k < N; k++) { const i = k * 2; idx.push(i, i + 1, i + 3, i, i + 3, i + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const tex = mosaicTexture();
  const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, color: 0x8a9098, envMapIntensity: 0.3, emissiveIntensity: 0.06, roughness: 0.6, metalness: 0.0, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; scene.add(mesh);
  // two lanterns hanging from the crown
  const lamp = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffc77a, emissiveIntensity: 0, roughness: 0.3 }), frame = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5, metalness: 0.6 });
  for (const f of [0.3, 0.7]) {
    const x = Fc[0] + (Bc[0] - Fc[0]) * f, z = Fc[1] + (Bc[1] - Fc[1]) * f, yT = ys0 + rI;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.9, 5), frame); rod.position.set(x, yT - 0.45, z);
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.62, 6), lamp); cage.position.set(x, yT - 1.2, z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.25, 6), frame); cap.position.set(x, yT - 0.78, z);
    scene.add(rod, cage, cap);
  }
  hooks.push((dt, t, st) => { const n = nightOf(st); lamp.emissiveIntensity = 0.1 + n * 2.4; m.emissiveIntensity = 0.06 + n * 0.3; });
}

// ================================================================ ivy on the main building (photo: Osquars backe corner)
function ivyTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); const R = rng(4711);
  const leaf = (cx, cy, s, a, col) => { // 5-lobed ivy leaf
    x.save(); x.translate(cx, cy); x.rotate(a); x.scale(s, s); x.fillStyle = col; x.beginPath();
    x.moveTo(0, 6); x.quadraticCurveTo(-9, 4, -11, -2); x.quadraticCurveTo(-7, -3, -6, -6); x.quadraticCurveTo(-5, -12, 0, -15); x.quadraticCurveTo(5, -12, 6, -6); x.quadraticCurveTo(7, -3, 11, -2); x.quadraticCurveTo(9, 4, 0, 6); x.fill();
    x.strokeStyle = 'rgba(200,230,170,0.25)'; x.lineWidth = 0.8; x.beginPath(); x.moveTo(0, 5); x.lineTo(0, -12); x.moveTo(0, 0); x.lineTo(-8, -2); x.moveTo(0, 0); x.lineTo(8, -2); x.stroke(); x.restore();
  };
  for (let i = 0; i < 1500; i++) {
    const cx = R() * S, cy = R() * S, s = 1.1 + R() * 1.3, a = (R() - 0.5) * 1.6, v = R();
    const col = v < 0.25 ? `hsl(${100 + R() * 12},${45 + R() * 15}%,${16 + R() * 6}%)` : v < 0.75 ? `hsl(${92 + R() * 16},${45 + R() * 20}%,${24 + R() * 9}%)` : `hsl(${80 + R() * 14},${48 + R() * 18}%,${33 + R() * 9}%)`;
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) leaf(cx + ox, cy + oy, s, a, col);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
const vnoise = (x, y, seed) => { // smooth value noise in [0,1]
  const h = (i, j) => { let n = Math.imul(i * 374761393 + j * 668265263 + seed * 2246822519, 1274126177) >>> 0; n = Math.imul(n ^ (n >>> 13), 1103515245) >>> 0; return (n & 0xffff) / 65535; };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (h(i, j) * (1 - sx) + h(i + 1, j) * sx) * (1 - sy) + (h(i, j + 1) * (1 - sx) + h(i + 1, j + 1) * sx) * sy;
};
// patches: wall given by two approximate world points (a -> b direction for u), blobs [u, h, ru, rh] (metres, h above ground)
const IVY = [
  // wing south end (crest face): a mass right of and below the crest, the crest itself left clear
  { a: [226.4, 38.4], b: [232.9, 41.0], blobs: [[5.6, 9.5, 1.6, 8.5], [4.4, 2.5, 2.6, 3.4], [6.3, 15.3, 0.9, 2.0]], avoid: true },
  // wing along Osquars backe: lower two thirds, thickest near the corner
  { a: [226.4, 38.4], b: [234.0, 15.7], blobs: [[2.5, 4.5, 3.2, 6.2], [8.5, 3.0, 4.0, 4.6], [15.5, 2.6, 4.0, 3.6], [21.5, 3.6, 3.0, 4.6], [4.5, 11.0, 1.2, 2.2]] },
  // pavilion front: upper left round the third / fourth floor windows, hanging tongues; narrow strip up the right corner
  { a: [230.6, 47.0], b: [250.5, 54.5], blobs: [[4.6, 13.2, 4.6, 3.6], [9.5, 12.0, 3.4, 2.4], [2.0, 9.0, 1.6, 4.5], [7.0, 8.4, 0.8, 2.6], [12.6, 10.2, 1.0, 2.2], [20.8, 9.0, 0.75, 11]] },
  { a: [230.6, 47.0], b: [232.9, 41.0], blobs: [[3.6, 11.0, 3.2, 8.0]] },
];
function ivy(scene, world) {
  const cell = 0.3, pos = [], nrm = [], col = [], uv = [], R = rng(8080);
  const walls = world.walls.filter(w => w.id === 8107989 || w.id === 9100000001);
  const ops = CORE.ops || [];
  for (const P of IVY) {
    // pick the wall segment that matches the patch line
    let best = null, bd = 1e9;
    for (const w of walls) { const d = Math.min(Math.hypot(w.x0 - P.a[0], w.z0 - P.a[1]) + Math.hypot(w.x1 - P.b[0], w.z1 - P.b[1]), Math.hypot(w.x1 - P.a[0], w.z1 - P.a[1]) + Math.hypot(w.x0 - P.b[0], w.z0 - P.b[1])); if (d < bd) { bd = d; best = w; } }
    if (!best || bd > 3) continue;
    const L = Math.hypot(P.b[0] - P.a[0], P.b[1] - P.a[1]), dx = (P.b[0] - P.a[0]) / L, dz = (P.b[1] - P.a[1]) / L;
    // snap the origin onto the wall line
    const wx = best.x1 - best.x0, wz = best.z1 - best.z0, wl = Math.hypot(wx, wz), tq = ((P.a[0] - best.x0) * wx + (P.a[1] - best.z0) * wz) / (wl * wl), ox = best.x0 + wx * tq, oz = best.z0 + wz * tq;
    const nx = best.nx, nz = best.nz, gy = Math.min(heightAt(ox, oz), heightAt(ox + dx * L, oz + dz * L));
    const myOps = ops.filter(o => Math.abs((o.x0 - ox) * nx + (o.z0 - oz) * nz) < 0.2 && Math.abs((o.x1 - ox) * nx + (o.z1 - oz) * nz) < 0.2).map(o => { const u0 = (o.x0 - ox) * dx + (o.z0 - oz) * dz, u1 = (o.x1 - ox) * dx + (o.z1 - oz) * dz; return { u0: Math.min(u0, u1) - 0.06, u1: Math.max(u0, u1) + 0.06, y0: o.ys - 0.06, y1: o.ye + 0.04 }; });
    const seed = Math.round(P.a[0] * 7 + P.b[1] * 3);
    for (let u = 0.1; u < L - 0.1; u += cell) for (let h = 0.05; h < 22; h += cell) {
      let m = -1; for (const [bu, bh, ru, rh] of P.blobs) m = Math.max(m, 1 - Math.hypot((u - bu) / ru, (h - bh) / rh));
      const nz2 = vnoise(u * 0.8, h * 0.8, seed) * 0.55 + vnoise(u * 2.3, h * 2.3, seed + 9) * 0.3;
      if (m + nz2 * 0.55 - 0.32 < 0) continue;
      const y = gy + h; if (P.avoid && CORE.crest) { const C = CORE.crest, cx0 = ox + dx * u - C.x, cz0 = oz + dz * u - C.z, cy0 = y - (C.y || 0); if (Math.hypot(cx0, cz0, cy0) < 2.35) continue; }
      if (myOps.some(o => u > o.u0 && u < o.u1 && y > o.y0 && y < o.y1)) continue;
      const thick = Math.min(1, (m + 0.3) * 1.4), d = 0.05 + thick * 0.14 + R() * 0.06, sz = cell * (1.5 + R() * 0.9), rot = (R() - 0.5) * 0.9;
      const cx = ox + dx * u + nx * d, cz = oz + dz * u + nz * d, cy = y;
      const ca = Math.cos(rot) * sz / 2, sa = Math.sin(rot) * sz / 2;
      const corners = [[-ca + sa, -sa - ca], [ca + sa, sa - ca], [ca - sa, sa + ca], [-ca - sa, -sa + ca]];   // (along, up)
      const u0 = R() * 0.8, v0 = R() * 0.8, us = 0.13 + R() * 0.05;
      const v = (0.62 + 0.45 * Math.min(1, h / 6)) * (0.8 + R() * 0.35), tint = [v * (0.9 + R() * 0.15), v, v * (0.8 + R() * 0.2)];
      const tilt = R() < 0.25 ? (R() - 0.5) * 0.6 : 0;
      const base = pos.length / 3;
      corners.forEach(([a, b], k) => { pos.push(cx + dx * a + nx * tilt * b, cy + b, cz + dz * a + nz * tilt * b); nrm.push(nx, 0.15, nz); col.push(...tint); uv.push(u0 + (k === 1 || k === 2 ? us : 0), v0 + (k >= 2 ? us : 0)); });
      pos.length; IVYIDX.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  if (!pos.length) return;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(IVYIDX.splice(0));
  g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({ map: ivyTexture(), alphaTest: 0.45, vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; scene.add(mesh);   // no shadow: it would leave blotches on the wall in winter
  console.log('ivy cells', pos.length / 12);
}
const IVYIDX = [];

// ---------------------------------------------------------------- bespoke landmark geometry (called from buildings.js)
// ctx: { S, E, ring, mit, floors, eaveY, wallTop, baseY, bottom, mb, bx, P, wq, wallBox, opening, wallCol, R, n, cx, cz, area, disc, mulc, heightAt }
const LC = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const GLASS_EX = [['wuv', 2], ['aWin', 4], ['aWin2', 4]];

// surface of revolution (polygonal, `sides` facets) into a merged builder; profile [[radius, y], ...] bottom -> top
function lathe(m, C, sides, rot, prof, col, uvScale = 1) {
  for (let j = 0; j + 1 < prof.length; j++) {
    const [ra, ya] = prof[j], [rb, yb] = prof[j + 1];
    for (let q = 0; q < sides; q++) {
      const a0 = rot + q / sides * Math.PI * 2, a1 = rot + (q + 1) / sides * Math.PI * 2, am = (a0 + a1) / 2;
      const p = (r, y, a) => [C[0] + Math.cos(a) * r, y, C[1] + Math.sin(a) * r];
      const dr = ra - rb, dy = yb - ya, l = Math.hypot(dr, dy) || 1, nr = dy / l, ny = dr / l;
      const nrm = [Math.cos(am) * nr, ny, Math.sin(am) * nr], s0 = q * 2 * Math.PI * Math.max(ra, 0.3) / sides * uvScale;
      const uv = [[s0, ya * uvScale], [s0 + 1, ya * uvScale], [s0 + 1, yb * uvScale], [s0, yb * uvScale]];
      if (rb < 1e-3) m.tri3(p(ra, ya, a0), p(ra, ya, a1), p(0, yb, am), nrm, col, [uv[0], uv[1], uv[2]]);
      else if (ra < 1e-3) m.tri3(p(0, ya, am), p(rb, yb, a1), p(rb, yb, a0), nrm, col, [uv[0], uv[2], uv[3]]);
      else m.quad(p(ra, ya, a0), p(ra, ya, a1), p(rb, yb, a1), p(rb, yb, a0), nrm, col, uv);
    }
  }
}
// pseudo wall edge for the facade helpers (wq / opening / disc): start (ax, az), unit tangent, outward normal
const edge = (ax, az, tx, tz, nx, nz, L, s0 = 0) => ({ ax, az, tx, tz, nx, nz, L, s0 });

// square tower: brick shaft with arched windows, cornice, clock faces, roof cap
function tower(ctx, o) {
  const { S, mb, bx, wq, opening, disc, mulc } = ctx;
  const { C, half, tx, tz, y0, y1, kind } = o, nx = tz, nz = -tx;
  const faces = [];
  for (let k = 0; k < 4; k++) { // corners CCW
    const a = k * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
    const ftx = tx * ca - nx * sa, ftz = tz * ca - nz * sa, fnx = nx * ca + tx * sa, fnz = nz * ca + tz * sa; // rotate basis
    const ax = C[0] + fnx * half - ftx * half, az = C[1] + fnz * half - ftz * half;
    faces.push(edge(ax, az, ftx, ftz, fnx, fnz, 2 * half, k * 2 * half));
  }
  const lv = []; for (let y = y0; y + 0.5 < y1;) { const h = Math.min(o.storey || 4.2, y1 - y); lv.push([y, y + h]); y += h; }
  for (const f of faces) {
    if (o.skip && o.skip(f)) continue;
    for (const [ya, yb] of lv) {
      const ww = o.winW || 1.1, hh = Math.min(o.winH || 2.2, yb - ya - 1.2), uu = f.L / 2;
      if (ya > (o.winFrom ?? -1e9) && hh > 0.8) {
        const ys = ya + 0.8, r = o.arch ? ww / 2 : 0;
        wq(f, kind, 0, uu - ww / 2, ya, yb); wq(f, kind, uu + ww / 2, f.L, ya, yb); wq(f, kind, uu - ww / 2, uu + ww / 2, ya, ys);
        if (r) { // wall around the arch head
          const yh = ys + hh - r, m = mb('wall:' + kind), N = 8;
          for (let q = 0; q < N; q++) {
            const a0 = Math.PI * q / N, a1 = Math.PI * (q + 1) / N, c = ctx.wallCol(yb);
            const P = (u, y) => [f.ax + f.tx * u, y, f.az + f.tz * u];
            m.quad(P(uu + r * Math.cos(a0), yh + r * Math.sin(a0)), P(uu + r * Math.cos(a1), yh + r * Math.sin(a1)), P(uu + r * Math.cos(a1), yb), P(uu + r * Math.cos(a0), yb), [f.nx, 0, f.nz], c,
              [[f.s0 + uu + r * Math.cos(a0), yh + r * Math.sin(a0)], [f.s0 + uu + r * Math.cos(a1), yh + r * Math.sin(a1)], [f.s0 + uu + r * Math.cos(a1), yb], [f.s0 + uu + r * Math.cos(a0), yb]]);
          }
        } else wq(f, kind, uu - ww / 2, uu + ww / 2, ys + hh, yb);
        opening(f, kind, { u0: uu - ww / 2, u1: uu + ww / 2, ys, ye: ys + hh, r, D: 0.35, cols: 2, rows: 3, door: false, shop: false, sill: true, surround: 'none', archTrim: !!r });
      } else wq(f, kind, 0, f.L, ya, yb);
    }
    // corner lisenes and the corbelled top band
    const T = bx('trim'), c2 = o.bandCol || S.trimCol;
    const add = (u, y, w, h, d, c) => { const p = [f.ax + f.tx * u, y, f.az + f.tz * u]; T.add(p[0], p[1], p[2], f.tx, f.tz, f.nx, f.nz, w, h, d, c); };
    add(f.L / 2, y1 - 0.55, f.L + 0.5, 0.25, 0.25, c2); add(f.L / 2, y1 - 0.3, f.L + 0.7, 0.3, 0.35, c2);
    for (let q = 0; q < Math.floor(f.L / 0.55); q++) add(0.4 + q * 0.55, y1 - 1.0, 0.24, 0.45, 0.16, mulc(c2, 0.9)); // corbel table
    if (o.clock) { // clock face with hands
      const yc = y1 - 2.6, tm = mb('trim');
      disc(tm, f, f.L / 2, yc, 1.25, 0.08, o.clockRing || [0.5, 0.38, 0.12]); disc(tm, f, f.L / 2, yc, 1.05, 0.12, [0.82, 0.8, 0.74]);
      add(f.L / 2, yc, 0.09, 0.75, 0.15, [0.05, 0.05, 0.05]);
      const p = [f.ax + f.tx * (f.L / 2) + f.nx * 0.12, yc, f.az + f.tz * (f.L / 2) + f.nz * 0.12], a = 2.1, X = [f.tx * 0.07, 0, f.tz * 0.07], Y = [f.tx * Math.sin(a) * 0.9, Math.cos(a) * 0.9, f.tz * Math.sin(a) * 0.9], Z = [f.nx * 0.04, 0, f.nz * 0.04];
      const cr = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
      if (cr[0] * Z[0] + cr[1] * Z[1] + cr[2] * Z[2] < 0) T.addBasis([p[0] + Z[0], p[1], p[2] + Z[2]], X, Y, Z.map(v => -v), [0.05, 0.05, 0.05]); else T.addBasis(p, X, Y, Z, [0.05, 0.05, 0.05]);
    }
  }
  return faces;
}

// hipped / pyramid cap on a square, truncated at `cut` (0..1) to carry a drum
function pyramid(m, C, half, tx, tz, y0, rise, cut, col, ov = 0.5) {
  const nx = tz, nz = -tx, h = half + ov, corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [C[0] + tx * a * h + nx * b * h, C[1] + tz * a * h + nz * b * h]);
  const top = corners.map(([x, z]) => [C[0] + (x - C[0]) * (1 - cut), C[1] + (z - C[1]) * (1 - cut)]), yt = y0 + rise * cut;
  for (let k = 0; k < 4; k++) {
    const a = corners[k], b = corners[(k + 1) % 4], c = top[(k + 1) % 4], d = top[k];
    const mx = (a[0] + b[0]) / 2 - C[0], mz = (a[1] + b[1]) / 2 - C[1], ml = Math.hypot(mx, mz) || 1, sl = rise / h, nl = Math.hypot(1, sl);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), up = Math.hypot(h, rise) * cut;
    m.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], yt, c[1]], [d[0], yt, d[1]], [mx / ml * sl / nl, 1 / nl, mz / ml * sl / nl], col, [[0, 0], [L, 0], [L * (1 - cut) + L * cut / 2, up], [L * cut / 2, up]]);
  }
  if (cut < 0.999) m.quad([top[0][0], yt, top[0][1]], [top[1][0], yt, top[1][1]], [top[2][0], yt, top[2][1]], [top[3][0], yt, top[3][1]], [0, 1, 0], col);
  return yt;
}

function longestEdge(E, pred) { let b = null; for (const e of E) if (!e.party && (!pred || pred(e)) && (!b || e.L > b.L)) b = e; return b; }
function nearestEdge(E, x, z) { let b = null, bd = 1e9; for (const e of E) { const mx = e.ax + e.tx * e.L / 2, mz = e.az + e.tz * e.L / 2, d = Math.hypot(mx - x, mz - z); if (d < bd) { bd = d; b = e; } } return b; }


// ================================================================ Borggården gate range: custom facade (front + court side)
export function customFacade(kind, e, X) { return kind === 'gate' ? gateFacade(e, X) : false; }
const GW = { // window grammar of the gate range (photo 4): small arched ground windows, tall first floor, top row under the eaves
  0: { w: 1.0, h: 1.6, sill: 1.2, r: 0.5, cols: 2, rows: 2 }, 1: { w: 1.3, h: 1.95, sill: 1.55, cols: 2, rows: 3 }, 2: { w: 1.3, h: 1.72, sill: 1.1, cols: 2, rows: 3 } };
function band(X, e, kind, u0, u1, ya, yb, holes) {
  const { wq, opening } = X; let u = u0;
  holes.sort((a, b) => a.u0 - b.u0);
  for (const h of holes) {
    wq(e, kind, u, h.u0, ya, yb); wq(e, kind, h.u0, h.u1, ya, h.ys);
    if (h.r) archFill(X, e, kind, h.u0, h.u1, h.ye - h.r, h.r, yb); else wq(e, kind, h.u0, h.u1, h.ye, yb);
    opening(e, kind, { u0: h.u0, u1: h.u1, ys: h.ys, ye: h.ye, r: h.r || 0, D: 0.32, cols: h.cols, rows: h.rows, door: false, shop: false, sill: true, surround: 'none', archTrim: !!h.r });
    u = h.u1;
  }
  wq(e, kind, u, u1, ya, yb);
}
// wall over [ua,ub] x [yc,yT] minus the semicircle (centre (ua+ub)/2, yc, radius r)
function archFill(X, e, kind, ua, ub, yc, r, yT) {
  const { mb, P, wallCol } = X, m = mb('wall:' + kind), uc = (ua + ub) / 2;
  const aL = Math.atan2(yT - yc, ua - uc), aR = Math.atan2(yT - yc, ub - uc), N = Math.max(8, Math.round(r * 7));
  const angs = [...Array(N + 1).keys()].map(k => Math.PI * k / N).concat([aL, aR]).sort((a, b) => a - b);
  const hit = (a) => { const c = Math.cos(a), s = Math.sin(a); let t = 1e9; if (c > 1e-6) t = Math.min(t, (ub - uc) / c); if (c < -1e-6) t = Math.min(t, (ua - uc) / c); if (s > 1e-6) t = Math.min(t, (yT - yc) / s); return [uc + c * t, yc + s * t]; };
  for (let k = 0; k + 1 < angs.length; k++) {
    const a0 = angs[k], a1 = angs[k + 1]; if (a1 - a0 < 1e-5) continue;
    const i0 = [uc + r * Math.cos(a0), yc + r * Math.sin(a0)], i1 = [uc + r * Math.cos(a1), yc + r * Math.sin(a1)], o0 = hit(a0), o1 = hit(a1);
    const q = (p) => P(e, p[0], p[1], 0), uvp = (p) => [e.s0 + p[0], p[1]];
    m.quad(q(i0), q(i1), q(o1), q(o0), [e.nx, 0, e.nz], [wallCol(i0[1], 1, kind), wallCol(i1[1], 1, kind), wallCol(o1[1], 1, kind), wallCol(o0[1], 1, kind)], [uvp(i0), uvp(i1), uvp(o1), uvp(o0)]);
  }
}
function gateFacade(e, X) {
  const G = CORE.gate; if (!G || e.party || e.L < 6) return false;
  const dot = e.nx * G.N[0] + e.nz * G.N[1]; if (Math.abs(dot) < 0.8) return false;
  const { S, wq, mb, bx, P, floors, baseY, bottom, wallTop, wallCol, mulc } = X, kind = S.wallKind, front = dot > 0;
  const uc = (G.F[0] - e.ax) * e.tx + (G.F[1] - e.az) * e.tz, rI = G.rI, ys0 = baseY + G.spring, rw = 0.85, Wr = rI + rw + 0.5, yMid = floors[1].y1;
  // bays symmetric about the arch axis
  const bay = 3.25, ks = []; for (let k = -8; k <= 8; k++) { const u = uc + k * bay; if (u > 1.25 && u < e.L - 1.25) ks.push([k, u]); }
  const holesFor = (f, ua, ub) => ks.filter(([k, u]) => u > ua + 0.5 && u < ub - 0.5 && (f === 2 || Math.abs(k) >= 2)).map(([k, u]) => { const W = GW[f], fy = floors[f].y0 + W.sill; return { u0: u - W.w / 2, u1: u + W.w / 2, ys: fy, ye: fy + W.h, r: W.r || 0, cols: W.cols, rows: W.rows }; });
  // plinth zone + lower two floors: side segments with windows, centre segment with the arch
  for (const [ua, ub] of [[0, uc - Wr], [uc + Wr, e.L]]) {
    if (ub - ua < 0.05) continue;
    wq(e, kind, ua, ub, bottom, floors[0].y0);
    for (const f of [0, 1]) band(X, e, kind, ua, ub, floors[f].y0, floors[f].y1, holesFor(f, ua, ub));
  }
  wq(e, kind, uc - Wr, uc - rI, bottom, ys0); wq(e, kind, uc + rI, uc + Wr, bottom, ys0);
  archFill(X, e, kind, uc - Wr, uc + Wr, ys0, rI, yMid);
  // top floor across the whole front + frieze
  band(X, e, kind, 0, e.L, floors[2].y0, floors[2].y1, holesFor(2, 0, e.L)); wq(e, kind, 0, e.L, floors[2].y1, wallTop);
  // archivolt: projecting brick ring round the arch and down the jambs (darker headers), granite springers and kerb stones
  const m = mb('wall:' + kind), dd = 0.16, N = 28, cA = (y) => wallCol(y, 0.8, kind), Q = (u, y, d) => P(e, u, y, d), uv = (u, y) => [e.s0 + u, y];
  for (let k = 0; k < N; k++) {
    const a0 = Math.PI * k / N, a1 = Math.PI * (k + 1) / N, am = (a0 + a1) / 2;
    const I0 = [uc + rI * Math.cos(a0), ys0 + rI * Math.sin(a0)], I1 = [uc + rI * Math.cos(a1), ys0 + rI * Math.sin(a1)];
    const O0 = [uc + (rI + rw) * Math.cos(a0), ys0 + (rI + rw) * Math.sin(a0)], O1 = [uc + (rI + rw) * Math.cos(a1), ys0 + (rI + rw) * Math.sin(a1)];
    const c = mulc(cA(I0[1]), k % 2 ? 1 : 0.92);
    m.quad(Q(I0[0], I0[1], dd), Q(I1[0], I1[1], dd), Q(O1[0], O1[1], dd), Q(O0[0], O0[1], dd), [e.nx, 0, e.nz], c, [uv(I0[0], I0[1]), uv(I1[0], I1[1]), uv(O1[0], O1[1]), uv(O0[0], O0[1])]);
    m.quad(Q(O0[0], O0[1], 0), Q(O1[0], O1[1], 0), Q(O1[0], O1[1], dd), Q(O0[0], O0[1], dd), [Math.cos(am) * e.tx, Math.sin(am), Math.cos(am) * e.tz], mulc(c, 0.85), [uv(O0[0], 0), uv(O1[0], 0), uv(O1[0], dd), uv(O0[0], dd)]);
    m.quad(Q(I0[0], I0[1], 0), Q(I1[0], I1[1], 0), Q(I1[0], I1[1], dd), Q(I0[0], I0[1], dd), [-Math.cos(am) * e.tx, -Math.sin(am), -Math.cos(am) * e.tz], mulc(c, 0.7), [uv(I0[0], 0), uv(I1[0], 0), uv(I1[0], dd), uv(I0[0], dd)]);
  }
  for (const sg of [-1, 1]) { // jambs of the ring
    const ui = uc + sg * rI, uo = uc + sg * (rI + rw), lo = Math.min(ui, uo), hi = Math.max(ui, uo);
    m.quad(Q(lo, bottom, dd), Q(hi, bottom, dd), Q(hi, ys0, dd), Q(lo, ys0, dd), [e.nx, 0, e.nz], [cA(bottom), cA(bottom), cA(ys0), cA(ys0)], [uv(lo, bottom), uv(hi, bottom), uv(hi, ys0), uv(lo, ys0)]);
    m.quad(Q(uo, bottom, 0), Q(uo, bottom, dd), Q(uo, ys0, dd), Q(uo, ys0, 0), [sg * e.tx, 0, sg * e.tz], cA(ys0), [uv(0, bottom), uv(dd, bottom), uv(dd, ys0), uv(0, ys0)]);
    m.quad(Q(ui, bottom, 0), Q(ui, bottom, dd), Q(ui, ys0, dd), Q(ui, ys0, 0), [-sg * e.tx, 0, -sg * e.tz], mulc(cA(ys0), 0.75), [uv(0, bottom), uv(dd, bottom), uv(dd, ys0), uv(0, ys0)]);
    const T = bx('trim'), p = Q(uc + sg * (rI + rw / 2), ys0 - 0.32, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, rw + 0.2, 0.32, dd + 0.08, mulc(S.plinthCol, 1.1)); // impost
    const p2 = Q(uc + sg * (rI + rw / 2), bottom, 0); T.add(p2[0], p2[1], p2[2], e.tx, e.tz, e.nx, e.nz, rw + 0.16, baseY + 0.75 - bottom, dd + 0.1, S.plinthCol); // kerb stone
  }
  // corbelled ledge (console shelf) over the arch on the front
  if (front) {
    const T = bx('trim'), y = ys0 + rI + rw + 0.75, p = Q(uc, y, 0), sc = mulc(S.trimCol, 0.95);
    T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 2.6, 0.22, 0.55, sc);
    for (const sg of [-0.9, 0, 0.9]) { const q = Q(uc + sg, y - 0.42, 0); T.add(q[0], q[1], q[2], e.tx, e.tz, e.nx, e.nz, 0.22, 0.42, 0.4, mulc(sc, 0.92)); }
    const q = Q(uc, y + 0.22, 0); T.add(q[0], q[1], q[2], e.tx, e.tz, e.nx, e.nz, 1.6, 0.55, 0.12, mulc(sc, 0.9));
  }
  e.doorGaps = [[uc - rI - rw - 0.1, uc + rI + rw + 0.1]];
  (S._gate ||= {})[front ? 'front' : 'back'] = { e, uc };
  return true;
}
// Sutherland-Hodgman: keep the part of poly with dot(p - O, D) >= c
function clipHalf(poly, O, D, c) {
  const f = (p) => (p[0] - O[0]) * D[0] + (p[1] - O[1]) * D[1] - c, out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

export function bespoke(kind, ctx) {
  const f = BESPOKE[kind]; if (f) f(ctx);
}

const BESPOKE = {
  // Borggården gate range: passage side walls, vault data (mosaic mesh built in buildLandmarks), copper lantern on the ridge, split colliders
  gate(ctx) {
    const { S, mb, bx, eaveY, baseY, bottom, ring, wallCol, mulc } = ctx, G = CORE.gate, g = S._gate; if (!G || !g || !g.front) return;
    const e = g.front.e, uc = g.front.uc, rI = G.rI, ys0 = baseY + G.spring, kind = S.wallKind;
    const Fc = [e.ax + e.tx * uc, e.az + e.tz * uc], Bc = g.back ? [g.back.e.ax + g.back.e.tx * g.back.uc, g.back.e.az + g.back.e.tz * g.back.uc] : [Fc[0] - G.N[0] * G.depth, Fc[1] - G.N[1] * G.depth];
    const T = G.T, len = Math.hypot(Bc[0] - Fc[0], Bc[1] - Fc[1]);
    CORE.vault = { Fc, Bc, T, rI, ys0, baseY };
    const m = mb('wall:' + kind);
    for (const sg of [-1, 1]) {
      const A = [Fc[0] + T[0] * sg * rI, Fc[1] + T[1] * sg * rI], B = [Bc[0] + T[0] * sg * rI, Bc[1] + T[1] * sg * rI], c0 = mulc(wallCol(bottom, 1, kind), 0.8), c1 = mulc(wallCol(ys0, 1, kind), 0.8);
      m.quad([A[0], bottom, A[1]], [B[0], bottom, B[1]], [B[0], ys0, B[1]], [A[0], ys0, A[1]], [-sg * T[0], 0, -sg * T[1]], [c0, c0, c1, c1], [[0, bottom], [len, bottom], [len, ys0], [0, ys0]]);
      // granite skirting in the passage
      const Tb = bx('trim'), M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], dl = [(B[0] - A[0]) / len, (B[1] - A[1]) / len];
      Tb.add(M[0], bottom, M[1], dl[0], dl[1], -sg * T[0], -sg * T[1], len, baseY + 0.7 - bottom, 0.08, S.plinthCol);
    }
    // copper lantern (cupola) on the ridge, centred on the arch axis
    const C = [(Fc[0] + Bc[0]) / 2, (Fc[1] + Bc[1]) / 2], yR = eaveY + S.roofProfile.f(len / 2), half = 1.0, y0 = yR - 0.7, y1 = y0 + 2.3;
    const cu = mb('roof:seam'), copper = LC('#6aa48c'), dark = LC('#5b9582'), tm = mb('trim'), Tq = bx('trim'), Tm = bx('metal');
    const nx = -T[1], nz = T[0];
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2, ftx = T[0] * Math.cos(a) - nx * Math.sin(a), ftz = T[1] * Math.cos(a) - nz * Math.sin(a), fnx = nx * Math.cos(a) + T[0] * Math.sin(a), fnz = nz * Math.cos(a) + T[1] * Math.sin(a);
      const ax = C[0] + fnx * half - ftx * half, az = C[1] + fnz * half - ftz * half, f = edge(ax, az, ftx, ftz, fnx, fnz, 2 * half);
      const Pq = (u, y, d = 0) => [f.ax + f.tx * u + f.nx * d, y, f.az + f.tz * u + f.nz * d];
      cu.quad(Pq(0, y0), Pq(2 * half, y0), Pq(2 * half, y1), Pq(0, y1), [fnx, 0, fnz], copper, [[0, y0], [2, y0], [2, y1], [0, y1]]);
      // arched louvre opening: dark recess, white frame
      const wy = y0 + 0.75, wh = 0.75, ww = 0.36;
      tm.quad(Pq(half - ww, wy, 0.02), Pq(half + ww, wy, 0.02), Pq(half + ww, wy + wh, 0.02), Pq(half - ww, wy + wh, 0.02), [fnx, 0, fnz], [0.03, 0.035, 0.04]);
      ctx.disc(tm, f, half, wy + wh, ww, 0.02, [0.03, 0.035, 0.04]);
      for (const [u, y, w, h] of [[half - ww - 0.05, wy - 0.05, 0.1, wh + 0.05], [half + ww + 0.05, wy - 0.05, 0.1, wh + 0.05], [half, wy - 0.1, 2 * ww + 0.3, 0.08]]) { const p = Pq(u, y, 0); Tq.add(p[0], p[1], p[2], f.tx, f.tz, f.nx, f.nz, w, h, 0.06, [0.8, 0.79, 0.74]); }
      for (const u of [0.06, 2 * half - 0.06]) { const p = Pq(u, y0, 0); Tq.add(p[0], p[1], p[2], f.tx, f.tz, f.nx, f.nz, 0.12, y1 - y0, 0.06, dark); }   // corner pilasters
      const pc = Pq(half, y1 - 0.02, 0); Tq.add(pc[0], pc[1], pc[2], f.tx, f.tz, f.nx, f.nz, 2 * half + 0.24, 0.2, 0.14, dark);   // cornice
    }
    const yt = pyramid(cu, C, half, T[0], T[1], y1 + 0.18, 1.25, 1, copper, 0.3);
    Tm.add(C[0], y1 + 1.3, C[1], 1, 0, 0, 1, 0.06, 0.9, 0.06, [0.5, 0.42, 0.22]); Tm.add(C[0], y1 + 1.55, C[1] - 0.09, 1, 0, 0, 1, 0.18, 0.18, 0.18, [0.62, 0.5, 0.2]);
    // colliders: the two halves either side of the passage
    const poly = ring.map(([x, n]) => [x, -n]);
    S._colliders = [clipHalf(poly, Fc, T, rI), clipHalf(poly, Fc, [-T[0], -T[1]], rI)].filter(p => p.length >= 3);
  },
  // plaza pavilion: oculi mezzanine, stone relief panels between the top-floor arches, clock lantern on the truncated hip roof
  pavilion(ctx) {
    const { S, E, mb, bx, floors, eaveY, wallTop, mulc } = ctx;
    const tm = mb('trim'), T = bx('trim'), stone = mulc(S.trimCol, 1.05);
    const fm = floors[3], ym = (fm.y0 + fm.y1) / 2;
    for (const e of E) {
      if (e.party || e.L < 5) continue;
      const cm = S.cornerMargin, usable = e.L - 2 * cm, nb = Math.max(0, Math.floor(usable / S.bay + 0.35)); if (!nb) continue;
      const bw = usable / nb;
      for (let k = 0; k < nb; k++) {
        const u = cm + (k + 0.5) * bw;
        ctx.disc(tm, e, u, ym, 0.56, 0.05, mulc(stone, 0.95)); ctx.disc(tm, e, u, ym, 0.42, 0.07, [0.05, 0.06, 0.08]);
        // relief panel between top-floor windows (figure slab in a frame)
        if (k > 0) { const uu = cm + k * bw, ft = floors[4], p = ctx.P(e, uu, ft.y0 + 0.35, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 0.95, ft.y1 - ft.y0 - 0.2, 0.06, stone);
          const q = ctx.P(e, uu, ft.y0 + 0.75, 0); T.add(q[0], q[1], q[2], e.tx, e.tz, e.nx, e.nz, 0.5, ft.y1 - ft.y0 - 1.1, 0.13, mulc(stone, 0.88));
          const r2 = ctx.P(e, uu, ft.y1 - 0.65, 0); T.add(r2[0], r2[1], r2[2], e.tx, e.tz, e.nx, e.nz, 0.3, 0.3, 0.17, mulc(stone, 0.92)); }
      }
    }
    // clock lantern on the flat top of the hip roof
    const top = S.roofProfile.f(1e9), yT = eaveY + top - 0.2;
    let sx = 0, sz = 0; for (const [x, n] of ctx.ring) { sx += x; sz -= n; } const C = [sx / ctx.ring.length, sz / ctx.ring.length];
    const e0 = longestEdge(E) || E[0], half = 2.6, y1 = yT + 2.9;
    const faces = tower(ctx, { C, half, tx: e0.tx, tz: e0.tz, y0: yT - 0.5, y1, kind: S.wallKind, winFrom: 1e9, clock: true, storey: 3.5, bandCol: mulc(S.trimCol, 0.95) });
    const cu = mb('roof:seam'); pyramid(cu, C, half, e0.tx, e0.tz, y1, 2.0, 0.7, LC('#6aa48c'), 0.35);
    lathe(cu, C, 8, Math.PI / 8, [[0.75, y1 + 1.4], [0.75, y1 + 2.2], [0.9, y1 + 2.3], [0.1, y1 + 3.6], [0, y1 + 3.8]], LC('#5b9580'));
  },
  // KTH main building (Lallerstedt 1917), north-east block (KTH: D): domed clock / observatory tower with tiled pyramid roof, copper drum, dome, lantern and spire
  mainTower(ctx) {
    const { E, mb, bx, eaveY, baseY, heightAt, S } = ctx;
    const e = nearestEdge(E, 362, -68); if (!e) return;   // north facade of KTH: D, along Lindstedtsvägen
    const half = 4.6, C = [354, -67.5];
    const g = heightAt(C[0], C[1]), y1 = eaveY + 15;
    tower(ctx, { C, half, tx: e.tx, tz: e.tz, y0: Math.min(baseY, g) - 0.3, y1, kind: S.wallKind, winFrom: eaveY - 3, arch: true, winW: 1.3, winH: 2.6, clock: true, storey: 4.6 });
    const tile = mb('roof:tile'), cu = mb('roof:seam'), copper = LC('#6aa48c'), tileC = LC('#a5513a');
    const yt = pyramid(tile, C, half, e.tx, e.tz, y1, 6.5, 0.62, tileC, 0.55);
    // copper drum + bell dome + lantern + spire
    lathe(cu, C, 8, Math.PI / 8, [[2.2, yt - 0.05], [2.2, yt + 1.7], [2.45, yt + 1.75], [2.45, yt + 1.95], [2.1, yt + 2.0], [1.95, yt + 2.9], [1.5, yt + 3.7], [0.75, yt + 4.25], [0.55, yt + 4.35]], copper);
    lathe(cu, C, 8, Math.PI / 8, [[0.55, yt + 4.35], [0.55, yt + 5.5], [0.7, yt + 5.6], [0.35, yt + 6.2], [0.08, yt + 8.6], [0.0, yt + 9.0]], LC('#5b9580'));
    const T = bx('metal'); T.add(C[0], yt + 8.9, C[1] - 0.17, 1, 0, 0, 1, 0.34, 0.34, 0.34, [0.75, 0.55, 0.15]);
    // drum windows (dark slots) on alternate facets
    const tm = mb('trim');
    for (let q = 0; q < 8; q += 2) { const a = Math.PI / 8 + (q + 0.5) / 8 * Math.PI * 2, fx = Math.cos(a), fz = Math.sin(a); const ed = edge(C[0] + fx * 2.04 - fz * 0.35, C[1] + fz * 2.04 + fx * 0.35, fz, -fx, fx, fz, 0.7); ctx.disc(tm, ed, 0.35, yt + 0.9, 0.32, 0.03, [0.04, 0.05, 0.07]); }
  },
  // KTH: A School of Architecture (Tham & Videgard 2015): corten oval, framed staggered windows, corten penthouse box with a glass end
  corten(ctx) {
    const { E, mb, bx, eaveY, wallTop, S, cx, cz } = ctx;
    // penthouse: box at the end of the oval nearest the Entre plaza, glazed end facing out
    let far = null, fd = -1; for (const e of E) { const mx = e.ax + e.tx * e.L / 2, mz = e.az + e.tz * e.L / 2, d = Math.hypot(mx - cx, mz - cz); if (mz > cz && d > fd) { fd = d; far = e; } }
    if (!far) return;
    const dx = cx - (far.ax + far.tx * far.L / 2), dz = cz - (far.az + far.tz * far.L / 2), dl = Math.hypot(dx, dz), ux = dx / dl, uz = dz / dl; // inward
    const W = 7.5, Dp = 9, H = 4.8, y0 = eaveY + 0.15, F = [far.ax + far.tx * far.L / 2 + ux * 1.2, far.az + far.tz * far.L / 2 + uz * 1.2], vx = -uz, vz = ux;
    const wm = mb('wall:metal'), col = ctx.mulc(S.wallCol, 1.05), g = mb('glass', GLASS_EX);
    const pc = (a, b, y) => [F[0] + vx * a + ux * b, y, F[1] + vz * a + uz * b];
    // sides and back (corten), front (glass curtain)
    wm.quad(pc(-W / 2, 0, y0), pc(-W / 2, Dp, y0), pc(-W / 2, Dp, y0 + H), pc(-W / 2, 0, y0 + H), [-vx, 0, -vz], col, [[0, y0], [Dp, y0], [Dp, y0 + H], [0, y0 + H]]);
    wm.quad(pc(W / 2, 0, y0), pc(W / 2, Dp, y0), pc(W / 2, Dp, y0 + H), pc(W / 2, 0, y0 + H), [vx, 0, vz], col, [[0, y0], [Dp, y0], [Dp, y0 + H], [0, y0 + H]]);
    wm.quad(pc(-W / 2, Dp, y0), pc(W / 2, Dp, y0), pc(W / 2, Dp, y0 + H), pc(-W / 2, Dp, y0 + H), [ux, 0, uz], col, [[0, y0], [W, y0], [W, y0 + H], [0, y0 + H]]);
    wm.quad(pc(-W / 2 - 0.1, -0.15, y0 + H), pc(W / 2 + 0.1, -0.15, y0 + H), pc(W / 2 + 0.1, Dp, y0 + H), pc(-W / 2 - 0.1, Dp, y0 + H), [0, 1, 0], ctx.mulc(col, 0.9), [[0, 0], [W, 0], [W, Dp], [0, Dp]]);
    const ex = (a, b) => [a, b, W, H, 4, 2, 1, 0.3, 0, 2];
    const ids = [[-W / 2, y0, 0, 0], [W / 2, y0, 1, 0], [W / 2, y0 + H, 1, 1], [-W / 2, y0 + H, 0, 1]].map(([a, y, p, q]) => { const p3 = pc(a, 0.05, y); return g.vert(p3[0], p3[1], p3[2], -ux, 0, -uz, LC('#4a2a18'), 0, 0, ex(p, q)); });
    const flip = (() => { const A = pc(-W / 2, 0, y0), B = pc(W / 2, 0, y0), Cq = pc(-W / 2, 0, y0 + H); const X = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], Y = [Cq[0] - A[0], Cq[1] - A[1], Cq[2] - A[2]]; const n = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]]; return n[0] * -ux + n[2] * -uz < 0; })();
    if (flip) { g.tri(ids[0], ids[2], ids[1]); g.tri(ids[0], ids[3], ids[2]); } else { g.tri(ids[0], ids[1], ids[2]); g.tri(ids[0], ids[2], ids[3]); }
    // frame around the glass end
    const T = bx('trim'), fc = LC('#5e2f19');
    const add = (a, y, w, h, d) => { const p = pc(a, -0.2, y); T.add(p[0], p[1], p[2], vx, vz, -ux, -uz, w, h, d, fc); };
    add(0, y0, W + 0.2, 0.3, 0.3); add(0, y0 + H - 0.3, W + 0.2, 0.3, 0.3); add(-W / 2, y0, 0.25, H, 0.3); add(W / 2, y0, 0.25, H, 0.3);
    // glass roof balustrade: thin metal posts + rail around the oval
    const M = bx('metal');
    for (const e of E) { if (e.L < 0.5) continue; const p = [e.ax + e.tx * e.L / 2 - e.nx * 0.25, wallTop, e.az + e.tz * e.L / 2 - e.nz * 0.25]; M.add(p[0], p[1] + 1.0, p[2], e.tx, e.tz, e.nx, e.nz, e.L + 0.05, 0.06, 0.06, [0.25, 0.25, 0.26]); M.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 0.05, 1.0, 0.05, [0.25, 0.25, 0.26]); }
  },
  // KTH Entre (1940s brick pier block): continuous dark steel canopy over the glazed ground floor along the plaza side
  entre(ctx) {
    const { E, bx, floors } = ctx;
    const T = bx('metal'), y = floors[0].y1 - 0.35;
    for (const e of E) { if (e.party || e.L < 8 || !(e.street || e.L > 20)) continue; const p = [e.ax + e.tx * e.L / 2, y, e.az + e.tz * e.L / 2]; T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, e.L - 1.0, 0.28, 2.2, [0.12, 0.12, 0.13]); }
  },
  // library: copper roof lantern (the glass entrance wall is libraryEntrance below)
  library(ctx) {
    const { mb, eaveY, cx, cz } = ctx;
    const cu = mb('roof:seam'); lathe(cu, [cx, cz], 4, Math.PI / 4, [[5.5, eaveY + 4.2], [5.5, eaveY + 5.6], [5.9, eaveY + 5.7], [0.0, eaveY + 8.4]], LC('#6aa48c'));
  },
  // Nymble (1930 student union): flat white functionalist, entrance canopy on thin posts, roof terrace railing
  nymble(ctx) {
    const { E, bx, floors, wallTop } = ctx;
    const T = bx('trim'), M = bx('metal');
    const e = longestEdge(E, (q) => q.street) || longestEdge(E); if (!e) return;
    const u = e.L * 0.62, y = floors[0].y1 - 0.4, p = [e.ax + e.tx * u, y, e.az + e.tz * u];
    T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 9, 0.22, 2.8, [0.55, 0.55, 0.53]);
    for (const s of [-1, 1]) { const q = [e.ax + e.tx * (u + s * 4.2) + e.nx * 2.5, floors[0].y0 - 0.6, e.az + e.tz * (u + s * 4.2) + e.nz * 2.5]; M.add(q[0], q[1], q[2], e.tx, e.tz, e.nx, e.nz, 0.1, y - q[1], 0.1, [0.2, 0.2, 0.2]); }
    for (const ed of E) { if (ed.party || ed.L < 1) continue; const q = [ed.ax + ed.tx * ed.L / 2 - ed.nx * 0.15, wallTop, ed.az + ed.tz * ed.L / 2 - ed.nz * 0.15]; M.add(q[0], q[1] + 1.0, q[2], ed.tx, ed.tz, ed.nx, ed.nz, ed.L, 0.05, 0.05, [0.2, 0.22, 0.2]); }
  },
  // old School of Architecture (1969): copper-green entrance canopy over the stair
  oldArch(ctx) {
    const { E, bx, floors } = ctx;
    const e = longestEdge(E, (q) => q.street) || longestEdge(E); if (!e) return;
    const T = bx('trim'), u = e.L / 2, y = floors[0].y1 + 0.3, p = [e.ax + e.tx * u, y, e.az + e.tz * u];
    T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 11, 0.3, 3.4, LC('#5e9c84')); T.add(p[0], p[1] + 0.3, p[2], e.tx, e.tz, e.nx, e.nz, 9, 0.5, 2.6, LC('#6aa48c'));
  },
  // former Red Cross hospital: tall stair tower with a balustraded belvedere and copper lantern
  admin(ctx) {
    const { E, mb, bx, eaveY, baseY, S } = ctx;
    const e = longestEdge(E, (q) => q.street) || longestEdge(E); if (!e) return;
    const half = 3.3, C = [e.ax + e.tx * e.L * 0.62 - e.nx * 1.2, e.az + e.tz * e.L * 0.62 - e.nz * 1.2], y1 = eaveY + 7.5;
    tower(ctx, { C, half, tx: e.tx, tz: e.tz, y0: baseY, y1, kind: S.wallKind, winFrom: eaveY - 1, arch: false, winW: 1.0, winH: 1.8, storey: 3.6, bandCol: S.trimCol });
    const cu = mb('roof:seam'), copper = LC('#6aa48c'), T = bx('trim');
    pyramid(cu, C, half, e.tx, e.tz, y1, 0.02, 0.999, LC('#3a3b3e'), 0.3);
    lathe(mb('wall:' + S.wallKind), C, 8, Math.PI / 8, [[1.7, y1], [1.7, y1 + 2.4]], ctx.mulc(S.wallCol, 1));
    lathe(cu, C, 8, Math.PI / 8, [[2.0, y1 + 2.4], [2.0, y1 + 2.6], [1.6, y1 + 2.7], [1.2, y1 + 3.6], [0.4, y1 + 4.1], [0.12, y1 + 5.8], [0, y1 + 6.1]], copper);
    // belvedere railing on the tower top
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, ftx = Math.cos(a) * e.tx - Math.sin(a) * e.tz, ftz = Math.cos(a) * e.tz + Math.sin(a) * e.tx; const p = [C[0] - ftz * (half - 0.1), y1, C[1] + ftx * (half - 0.1)]; T.add(p[0], p[1], p[2], ftx, ftz, -ftz, ftx, 2 * half, 1.0, 0.12, S.trimCol); }
  },
};
