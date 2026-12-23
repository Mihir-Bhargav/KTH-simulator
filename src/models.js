import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Every GLB under /models that the props/cars/landmarks modules use. Missing files resolve to null (never block boot).
const NAMES = ['car', 'crest', 'lamp', 'tree0', 'tree1', 'tree2', 'tree3', 'spruce',
  't_linden', 't_maple', 't_oak', 't_birch', 't_maple_autumn', 't_linden_gold', 't_spruce', 't_pine',
  'shrub0', 'shrub1', 'shrub2', 'flowers', 'hedge', 'planter',
  'lamp_lantern', 'lamp_street', 'bench', 'bin', 'bollard', 'bike', 'rack', 'signpost', 'flagpole', 'fountain', 'rocks',
  'car_sedan', 'car_hatch', 'car_estate', 'car_suv', 'car_van', 'car_taxi', 'bus'];
export const EXTRA = [];   // other modules may push names before loadModels() runs

export async function loadModels() {
  const l = new GLTFLoader(), names = [...new Set([...NAMES, ...EXTRA])];
  const all = await Promise.all(names.map(n => l.loadAsync(`/models/${n}.glb`).then(g => g.scene).catch(() => null)));
  const o = {}; names.forEach((n, i) => o[n] = all[i]);
  o.leafAtlas = await new THREE.TextureLoader().loadAsync('/models/leaves.png').then(t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }).catch(() => null);
  return o;
}

// Merge a model's parts by material name -> [{ geo, mat, name }] (one draw per material instead of per part).
const mergedCache = new WeakMap();
function mergedParts(root) {
  if (mergedCache.has(root)) return mergedCache.get(root);
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    let g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    if (!g.index) { const n = g.attributes.position.count, idx = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
    const k = o.material.name || o.material.uuid; if (!groups.has(k)) groups.set(k, { mat: o.material, geos: [], name: o.name }); groups.get(k).geos.push(g);
  });
  const out = [];
  for (const { mat, geos, name } of groups.values()) {
    const keys = Object.keys(geos[0].attributes).filter(a => geos.every(g => g.attributes[a] && g.attributes[a].itemSize === geos[0].attributes[a].itemSize));
    for (const g of geos) {
      for (const a of Object.keys(g.attributes)) if (!keys.includes(a)) g.deleteAttribute(a);
      for (const a of keys) { const at = g.attributes[a]; if (at.normalized || !(at.array instanceof Float32Array)) { const f = new Float32Array(at.count * at.itemSize); for (let i = 0; i < at.count; i++) for (let c = 0; c < at.itemSize; c++) f[i * at.itemSize + c] = at.getComponent(i, c); g.setAttribute(a, new THREE.BufferAttribute(f, at.itemSize)); } }
      g.morphAttributes = {};
    }
    const geo = geos.length > 1 ? mergeGeometries(geos) : geos[0];
    if (geo) { geo.computeBoundingSphere(); out.push({ geo, mat, name }); }
  }
  mergedCache.set(root, out); return out;
}

// Distance culling registry: chunked instanced meshes are visible while minDist <= (distance to chunk edge) < maxDist.
const CULL = [];
const DYN = [];
export function updateCulling(cam) {
  for (const c of CULL) { const d = Math.hypot(c.x - cam.x, c.z - cam.z) - c.r; c.mesh.visible = d >= c.minDist && d < c.maxDist; }
  for (const D of DYN) dynUpdate(D, cam);
}

// Per-instance LOD for foliage: every instance of a foliage part lives in three InstancedMeshes (full / 40 % / 15 % of
// the cards); when the camera has moved a few metres the instances are re-partitioned by distance. Near level casts
// shadows, the far level does not. Bounding spheres are fitted to each level's instances so frustum culling still works.
// [geometry LOD, max distance, casts shadow]
const LOD_CHAINS = {
  Foliage: [[(g) => g, 60, true], [(g) => cardLOD(g, 0.4), 170, true], [(g) => cardLOD(g, 0.15), 280, false], [(g) => cardLOD(g, 0.07), Infinity, false]],
  Bark: [[(g) => g, 90, true], [(g) => trunkLOD(g), 170, true], [(g) => stickLOD(g), Infinity, false]],
};
function dynUpdate(D, cam) {
  if (Math.abs(cam.x - D.cx) < 4 && Math.abs(cam.z - D.cz) < 4) return;
  D.cx = cam.x; D.cz = cam.z;
  const n = D.xs.length, NL = D.levels.length, cnt = new Array(NL).fill(0), bb = D.levels.map(() => [1e9, 1e9, -1e9, -1e9]);
  for (let i = 0; i < n; i++) {
    const x = D.xs[i], z = D.zs[i], d = Math.hypot(x - cam.x, z - cam.z); if (d > D.maxDist) continue;
    let l = 0; while (l < NL - 1 && d >= D.levels[l].maxD) l++; while (l > 0 && !D.levels[l].im) l--; const L = D.levels[l];
    const j = cnt[l]++; L.im.instanceMatrix.array.set(D.mat.subarray(i * 16, i * 16 + 16), j * 16);
    if (D.col) L.im.instanceColor.array.set(D.col.subarray(i * 3, i * 3 + 3), j * 3);
    const b = bb[l]; if (x < b[0]) b[0] = x; if (z < b[1]) b[1] = z; if (x > b[2]) b[2] = x; if (z > b[3]) b[3] = z;
  }
  D.levels.forEach((L, l) => {
    if (!L.im) return; const im = L.im; im.count = cnt[l]; im.visible = cnt[l] > 0; if (!cnt[l]) return;
    im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, cnt[l] * 16); im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) { im.instanceColor.clearUpdateRanges(); im.instanceColor.addUpdateRange(0, cnt[l] * 3); im.instanceColor.needsUpdate = true; }
    const b = bb[l], bs = im.boundingSphere || (im.boundingSphere = new THREE.Sphere());
    bs.center.set((b[0] + b[2]) / 2, D.y, (b[1] + b[3]) / 2); bs.radius = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + D.r;
  });
}

// Far LOD for card foliage: keep ~1/3 of the leaf cards (connected triangle groups) and enlarge each kept card about its
// own centre so the canopy keeps its silhouette and coverage at distance with a third of the triangles.
const lodCache = new WeakMap();
function cardLOD(geo, keep = 0.36) {
  const ck = lodCache.get(geo) || {}; lodCache.set(geo, ck); if (keep in ck) return ck[keep];
  const idx = geo.index.array, n = geo.attributes.position.count, par = new Int32Array(n).map((_, i) => i);
  const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]), b = find(idx[t + 1]), c = find(idx[t + 2]); par[b] = a; par[find(c)] = a; }
  const comp = new Map(); // root -> {tris:[], verts:Set}
  for (let t = 0; t < idx.length; t += 3) { const r = find(idx[t]); let c = comp.get(r); if (!c) comp.set(r, c = { tris: [], verts: new Set() }); c.tris.push(t); c.verts.add(idx[t]); c.verts.add(idx[t + 1]); c.verts.add(idx[t + 2]); }
  const out = geo.clone(), pos = out.attributes.position, newIdx = [], s = 1 / Math.sqrt(keep) * 0.92; let k = 0;
  for (const c of comp.values()) {
    if ((k++ * 0.618034) % 1 >= keep) continue;               // low-discrepancy pick, spread over the whole canopy
    let cx = 0, cy = 0, cz = 0; for (const v of c.verts) { cx += pos.getX(v); cy += pos.getY(v); cz += pos.getZ(v); }
    cx /= c.verts.size; cy /= c.verts.size; cz /= c.verts.size;
    for (const v of c.verts) pos.setXYZ(v, cx + (pos.getX(v) - cx) * s, cy + (pos.getY(v) - cy) * s, cz + (pos.getZ(v) - cz) * s);
    for (const t of c.tris) newIdx.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  out.setIndex(newIdx); out.computeBoundingSphere();
  const res = comp.size > 24 ? out : null; ck[keep] = res; return res;
}

// Far LOD for tree wood: keep only the big connected pieces (trunk, main limbs), drop twigs and small branches.
function trunkLOD(geo) {
  const ck = lodCache.get(geo) || {}; lodCache.set(geo, ck); if ('trunk' in ck) return ck.trunk;
  const idx = geo.index.array, pos = geo.attributes.position, n = pos.count, par = new Int32Array(n).map((_, i) => i);
  const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]), b = find(idx[t + 1]); par[b] = a; par[find(idx[t + 2])] = a; }
  const comp = new Map();
  for (let t = 0; t < idx.length; t += 3) { const r = find(idx[t]); let c = comp.get(r); if (!c) comp.set(r, c = { tris: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }); c.tris.push(t);
    for (let k = 0; k < 3; k++) { const v = idx[t + k], p = [pos.getX(v), pos.getY(v), pos.getZ(v)]; for (let a = 0; a < 3; a++) { c.lo[a] = Math.min(c.lo[a], p[a]); c.hi[a] = Math.max(c.hi[a], p[a]); } } }
  const size = (c) => Math.hypot(c.hi[0] - c.lo[0], c.hi[1] - c.lo[1], c.hi[2] - c.lo[2]); let mx = 0; for (const c of comp.values()) mx = Math.max(mx, size(c));
  const keep = []; for (const c of comp.values()) if (size(c) >= mx * 0.45) for (const t of c.tris) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  let res = null; if (comp.size > 1 && keep.length < idx.length * 0.8) { res = geo.clone(); res.setIndex(keep); res.computeBoundingSphere(); }
  ck.trunk = res; return res;
}

// Farthest wood LOD: a 5-sided tapered post where the trunk is (~10 triangles).
function stickLOD(geo) {
  const ck = lodCache.get(geo) || {}; lodCache.set(geo, ck); if ('stick' in ck) return ck.stick;
  const pos = geo.attributes.position; let y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < pos.count; i++) { y0 = Math.min(y0, pos.getY(i)); y1 = Math.max(y1, pos.getY(i)); }
  const yc = y0 + (y1 - y0) * 0.12; let sx = 0, sz = 0, n = 0, r = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < yc) { sx += pos.getX(i); sz += pos.getZ(i); n++; }
  if (n < 3) { ck.stick = null; return null; }
  sx /= n; sz /= n; for (let i = 0; i < pos.count; i++) if (pos.getY(i) < yc) r += Math.hypot(pos.getX(i) - sx, pos.getZ(i) - sz); r = Math.max(0.06, r / n);
  const h = (y1 - y0) * 0.62, g = new THREE.CylinderGeometry(r * 0.65, r, h, 5, 1, true); g.translate(sx, y0 + h / 2, sz);
  const out = new THREE.BufferGeometry(); for (const a of Object.keys(geo.attributes)) {
    if (a === 'position' || a === 'normal') out.setAttribute(a, g.attributes[a]);
    else if (a === 'uv') out.setAttribute('uv', g.attributes.uv);
    else { const src = geo.attributes[a], arr = new Float32Array(g.attributes.position.count * src.itemSize); for (let i = 0; i < g.attributes.position.count; i++) for (let c = 0; c < src.itemSize; c++) arr[i * src.itemSize + c] = src.getComponent(0, c); out.setAttribute(a, new THREE.BufferAttribute(arr, src.itemSize)); }
  }
  out.setIndex(g.index); out.computeBoundingSphere(); ck.stick = out; return out;
}

// Collapse a model's small untextured parts into one vertex-coloured mesh: parts whose material name is in `keep` stay
// separate (tinted paint, glass, lights...), everything else becomes material 'Misc'. Cuts draw calls per car ~2x.
const collapseCache = new Map();
export function collapsedParts(root, keep) {
  const key = keep.join(','); let byRoot = collapseCache.get(root); if (!byRoot) collapseCache.set(root, byRoot = new Map());
  if (byRoot.has(key)) return byRoot.get(key);
  const parts = mergedParts(root), out = [], misc = []; let rough = 0, metal = 0, w = 0;
  for (const p of parts) {
    const m = p.mat;
    if (keep.includes(m.name) || m.map || m.transparent || m.alphaTest > 0 || (m.emissiveMap) || !p.geo.attributes.normal) { out.push(p); continue; }
    const g = p.geo.clone(), n = g.attributes.position.count, c = new Float32Array(n * 3), src = g.attributes.color;
    for (let i = 0; i < n; i++) { const f = src && m.vertexColors ? [src.getX(i), src.getY(i), src.getZ(i)] : [1, 1, 1]; c[i * 3] = m.color.r * f[0]; c[i * 3 + 1] = m.color.g * f[1]; c[i * 3 + 2] = m.color.b * f[2]; }
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); misc.push(g);
    rough += (m.roughness ?? 0.6) * n; metal += (m.metalness ?? 0) * n; w += n;
  }
  if (misc.length) {
    const geo = misc.length > 1 ? mergeGeometries(misc) : misc[0]; geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough / w, metalness: Math.min(0.5, metal / w), name: 'Misc' });
    out.push({ geo, mat, name: 'misc' });
  }
  byRoot.set(key, out); return out;
}
// A Group built from collapsedParts (for animated single objects such as moving cars).
export function collapsedModel(root, keep) {
  const g = new THREE.Group();
  for (const p of collapsedParts(root, keep)) { const m = new THREE.Mesh(p.geo, p.mat); m.name = p.name; m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}

// Instance a model; list items: {x,y,z,yaw,pitch,roll,s,sx,sy,sz,color,tint}. Instances are split into spatial chunks so
// frustum culling (camera + shadow camera) and distance culling work. Returns named materials for night-time control.
// Perf rules (perf pass): chunks grow for sparse lists (fewer draw calls); tiny parts (lights, plates, handles) stop
// casting shadows and hide earlier; leaf-card foliage gets a far LOD beyond lodDist.
export function instancedGLB(scene, root, list, { cast = true, paint = 'Paint', mapMat = null, receive = true, tint = [], chunk = 80, maxDist = 900, minDist = -1e9, collapse = null } = {}) {
  const out = { materials: {}, meshes: [] };
  list = list.filter(it => Number.isFinite(it.x) && Number.isFinite(it.y) && Number.isFinite(it.z) && Number.isFinite(it.yaw ?? 0));
  if (!root || !list.length) return out;
  let cells;
  for (let tries = 0; tries < 3; tries++) {
    cells = new Map();
    for (const it of list) { const k = Math.floor(it.x / chunk) + ':' + Math.floor(it.z / chunk); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(it); }
    if (list.length / cells.size >= 6 || chunk >= 120) break;
    chunk = Math.min(120, chunk * 1.5);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  if (collapse == null && !mapMat) {   // default: merge plain untextured parts; keep tinted / glowing / glass materials separate
    const names = mergedParts(root).map(p => p.mat.name);
    collapse = names.filter(n => n === paint || tint.includes(n) || /Glow|Light|Lamp|Glass|Water|Spray|Flag/i.test(n));
    if (names.length - collapse.length < 2) collapse = null;
  }
  for (const part of (collapse ? collapsedParts(root, collapse) : mergedParts(root))) {
    let m = part.mat.clone(); out.materials[m.name] = m; if (mapMat) { m = mapMat(m) || m; out.materials[m.name] = m; }
    const isPaint = m.name === paint, isTint = isPaint || tint.includes(m.name); if (isPaint) m.color.set(0xffffff);
    const pr = part.geo.boundingSphere.radius, glow = /Glow|Light|Lamp|Flag/i.test(m.name);
    const pCast = cast && pr > 0.22, pMax = glow ? maxDist : pr < 0.22 ? Math.min(maxDist, 90) : pr < 0.45 ? Math.min(maxDist, 200) : maxDist;
    const chain = LOD_CHAINS[m.name];
    if (chain && list.length >= 12 && part.geo.index) {
      // dynamic per-instance LOD (see dynUpdate)
      const n = list.length, D = { xs: new Float32Array(n), zs: new Float32Array(n), mat: new Float32Array(n * 16), col: isTint ? new Float32Array(n * 3) : null, cx: 1e9, cz: 1e9, maxDist: pMax, r: part.geo.boundingSphere.radius * 1.6 + 1, y: 0, levels: [] };
      list.forEach((it, i) => {
        e.set(it.pitch || 0, it.yaw || 0, it.roll || 0); q.setFromEuler(e); const s = it.s || 1;
        m4.compose(p.set(it.x, it.y, it.z), q, sc.set(it.sx || s, it.sy || s, it.sz || s)); m4.toArray(D.mat, i * 16);
        if (isTint) col.set(it.tint ?? 0xffffff).toArray(D.col, i * 3); D.xs[i] = it.x; D.zs[i] = it.z; D.y += it.y / n;
      });
      D.y += part.geo.boundingSphere.center.y;
      for (const [lodFn, maxD, castL] of chain) {
        const geo = lodFn(part.geo);
        const L = { maxD, im: null }; D.levels.push(L); if (!geo) continue;
        const im = new THREE.InstancedMesh(geo, m, n); im.count = 0; im.visible = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (isTint) { im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage); }
        im.boundingSphere = new THREE.Sphere(); im.frustumCulled = true; im.castShadow = cast && castL; im.receiveShadow = receive; im.name = part.name;
        scene.add(im); out.meshes.push(im); L.im = im;
      }
      // a level without a LOD geometry (too few cards) falls back to the nearest finer level (see dynUpdate)
      DYN.push(D); continue;
    }
    for (const items of cells.values()) {
      for (const [geo, minD, maxD] of [[part.geo, minDist, pMax]]) {   // minDist > 0: far LOD set (hidden near the camera)
        const im = new THREE.InstancedMesh(geo, m, items.length);
        items.forEach((it, i) => {
          e.set(it.pitch || 0, it.yaw || 0, it.roll || 0); q.setFromEuler(e); const s = it.s || 1;
          m4.compose(p.set(it.x, it.y, it.z), q, sc.set(it.sx || s, it.sy || s, it.sz || s)); im.setMatrixAt(i, m4);
          if (isTint) im.setColorAt(i, col.set(isPaint ? (it.color ?? 0xffffff) : (it.tint ?? 0xffffff)));
        });
        im.computeBoundingSphere(); im.frustumCulled = true;
        im.castShadow = pCast; im.receiveShadow = receive; im.name = part.name; scene.add(im); out.meshes.push(im);
        CULL.push({ mesh: im, x: im.boundingSphere.center.x, z: im.boundingSphere.center.z, r: im.boundingSphere.radius, minDist: minD, maxDist: maxD });
        im.visible = minD < 0;
      }
    }
  }
  return out;
}
