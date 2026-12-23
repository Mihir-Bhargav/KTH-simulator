// Student-life points of interest around the KTH Entré plaza: readable KTH Entré signage, the Tekniska högskolan
// metro (red line) entrance pavilions + the Valhallavägen bus terminal, and the cafés / restaurants every KTH student
// knows (Café Entré, La Campus, Östra Bageriet, THS Café, Restaurang Nymble, KTH Stories).
// Called from landmarks.js buildLandmarks (after props, before people). All lettering is canvas-drawn plain text; the
// transit "T" is an original drawing of a T in a ring. Everything is merged per site into a handful of meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, ground as GROUND } from './terrain.js';
import { instancedGLB } from './models.js';
import { proj } from './config.js';

// OSM footprints replaced by bespoke station pavilions (buildings.js skips them)
export const POI_SKIP = new Set([27735106, 176751902, 265948019]);
// generic shopfront fascias / awnings are left out near the POI storefronts (buildings.js asks poiClear)
const CLEAR = [[172.0, 41.3, 9], [168.0, 136.0, 7], [200.5, 29.4, 6]];
export const poiClear = (x, z) => CLEAR.some(([cx, cz, r]) => (x - cx) ** 2 + (z - cz) ** 2 < r * r);

const nightOf = (st) => 1 - Math.min(1, Math.max(0, (Math.sin((st.hour - 6) / 12 * Math.PI) * 52 + 3) / 9));
const LC = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const FONT = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';
const SL_BLUE = '#0a7cc1', KTH_BLUE = '#1954a6';

// ------------------------------------------------------------------ sign atlas (albedo + glow mask)
class Atlas {
  constructor(W = 2048, H = 4096) {
    this.W = W; this.H = H; this.x = 2; this.y = 2; this.rowH = 0; this.cache = new Map();
    this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H; this.ctx = this.c.getContext('2d');
    this.g = document.createElement('canvas'); this.g.width = W; this.g.height = H; this.gtx = this.g.getContext('2d');
    this.ctx.fillStyle = '#808080'; this.ctx.fillRect(0, 0, W, H); this.gtx.fillStyle = '#000'; this.gtx.fillRect(0, 0, W, H);
    this.white = this.slot(16, 16, (c, g, w, h) => { c.fillStyle = '#fff4dc'; c.fillRect(0, 0, w, h); g.fillStyle = '#ffe2a8'; g.fillRect(0, 0, w, h); });
    this.cool = this.slot(16, 16, (c, g, w, h) => { c.fillStyle = '#f2f6ff'; c.fillRect(0, 0, w, h); g.fillStyle = '#dfe9ff'; g.fillRect(0, 0, w, h); });
  }
  // guillotine packer (best short-side fit) so tall and wide slots share the sheet without wasted shelves
  place(w, h) {
    const W = w + 6, H = h + 6; let bi = -1, bs = 1e9;
    this.free ||= [{ x: 2, y: 2, w: this.W - 4, h: this.H - 4 }];
    this.free.forEach((r, i) => { if (r.w >= W && r.h >= H) { const s = Math.min(r.w - W, r.h - H); if (s < bs) { bs = s; bi = i; } } });
    if (bi < 0) return null;
    const r = this.free.splice(bi, 1)[0];
    // split along the shorter leftover axis
    if (r.w - W > r.h - H) { this.free.push({ x: r.x + W, y: r.y, w: r.w - W, h: r.h }, { x: r.x, y: r.y + H, w: W, h: r.h - H }); }
    else { this.free.push({ x: r.x, y: r.y + H, w: r.w, h: r.h - H }, { x: r.x + W, y: r.y, w: r.w - W, h: H }); }
    return [r.x, r.y];
  }
  slot(w, h, draw, key) {
    if (key && this.cache.has(key)) return this.cache.get(key);
    w = Math.ceil(w); h = Math.ceil(h);
    const pl = this.place(w, h);
    if (!pl) { console.warn('poi atlas full', w, h); return { u0: 0, u1: 0.001, v0: 0, v1: 0.001, aspect: w / h }; }
    const [x, y] = pl;
    for (const k of [this.ctx, this.gtx]) { k.save(); k.translate(x, y); k.beginPath(); k.rect(0, 0, w, h); k.clip(); }
    draw(this.ctx, this.gtx, w, h);
    this.ctx.restore(); this.gtx.restore();
    // half-texel inset against bleeding
    const r = { u0: (x + 0.5) / this.W, u1: (x + w - 0.5) / this.W, v0: 1 - (y + h - 0.5) / this.H, v1: 1 - (y + 0.5) / this.H, aspect: w / h };
    if (key) this.cache.set(key, r); return r;
  }
  textures() {
    const t = new THREE.CanvasTexture(this.c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const g = new THREE.CanvasTexture(this.g); g.colorSpace = THREE.SRGBColorSpace; g.anisotropy = 8;
    return [t, g];
  }
}
// fit text into a width (shrinks the font), returns the font string used
function fitText(c, text, x, y, maxW, px, weight = 700, family = FONT) {
  let s = px; c.font = `${weight} ${s}px ${family}`;
  while (c.measureText(text).width > maxW && s > 8) { s -= 2; c.font = `${weight} ${s}px ${family}`; }
  c.fillText(text, x, y); return c.font;
}
const both = (c, g, fn) => { fn(c, false); fn(g, true); };
// the transit "T" (original drawing: bold T inside a ring on a white disc)
function drawT(c, g, cx, cy, r, glow = true) {
  both(c, g, (k, isG) => {
    k.save();
    k.fillStyle = isG ? (glow ? '#e8f2ff' : '#000') : '#ffffff'; k.beginPath(); k.arc(cx, cy, r, 0, 7); k.fill();
    k.strokeStyle = isG ? (glow ? '#2a7fd0' : '#000') : SL_BLUE; k.lineWidth = r * 0.13; k.beginPath(); k.arc(cx, cy, r * 0.86, 0, 7); k.stroke();
    k.fillStyle = isG ? (glow ? '#2a7fd0' : '#000') : SL_BLUE;
    const bw = r * 1.06, bh = r * 0.27, sw = r * 0.3, top = cy - r * 0.5;
    k.fillRect(cx - bw / 2, top, bw, bh); k.fillRect(cx - sw / 2, top, sw, r * 1.12);
    k.restore();
  });
}
// coffee cup / fork+knife / croissant / bus icons (original, simple)
function drawIcon(k, kind, cx, cy, s, col) {
  k.save(); k.fillStyle = col; k.strokeStyle = col; k.lineCap = 'round'; k.lineJoin = 'round';
  if (kind === 'cafe') {
    k.lineWidth = s * 0.09;
    k.beginPath(); k.moveTo(cx - s * 0.36, cy - s * 0.12); k.lineTo(cx + s * 0.26, cy - s * 0.12); k.lineTo(cx + s * 0.2, cy + s * 0.3); k.quadraticCurveTo(cx - s * 0.05, cy + s * 0.4, cx - s * 0.3, cy + s * 0.3); k.closePath(); k.fill();
    k.beginPath(); k.arc(cx + s * 0.3, cy + s * 0.04, s * 0.11, -1.4, 1.6); k.stroke();
    k.beginPath(); k.moveTo(cx - s * 0.46, cy + s * 0.42); k.lineTo(cx + s * 0.36, cy + s * 0.42); k.stroke();
    k.lineWidth = s * 0.055;
    for (const dx of [-0.16, 0, 0.16]) { k.beginPath(); k.moveTo(cx + dx * s, cy - s * 0.2); k.bezierCurveTo(cx + (dx - 0.08) * s, cy - s * 0.3, cx + (dx + 0.08) * s, cy - s * 0.38, cx + dx * s, cy - s * 0.5); k.stroke(); }
  } else if (kind === 'restaurant') {
    k.lineWidth = s * 0.07;
    k.beginPath(); k.moveTo(cx - s * 0.2, cy - s * 0.45); k.lineTo(cx - s * 0.2, cy + s * 0.45); k.stroke();
    for (const dx of [-0.3, -0.2, -0.1]) { k.beginPath(); k.moveTo(cx + dx * s, cy - s * 0.45); k.lineTo(cx + dx * s, cy - s * 0.15); k.stroke(); }
    k.beginPath(); k.moveTo(cx - s * 0.3, cy - s * 0.15); k.quadraticCurveTo(cx - s * 0.2, cy - s * 0.02, cx - s * 0.1, cy - s * 0.15); k.stroke();
    k.beginPath(); k.moveTo(cx + s * 0.22, cy + s * 0.45); k.lineTo(cx + s * 0.22, cy - s * 0.45); k.quadraticCurveTo(cx + s * 0.4, cy - s * 0.25, cx + s * 0.34, cy + s * 0.02); k.lineTo(cx + s * 0.22, cy + s * 0.02); k.stroke();
  } else if (kind === 'bakery') {
    k.beginPath(); k.ellipse(cx, cy + s * 0.05, s * 0.42, s * 0.2, 0, 0, 7); k.fill();
    k.strokeStyle = 'rgba(0,0,0,.35)'; k.lineWidth = s * 0.04;
    for (const dx of [-0.2, 0, 0.2]) { k.beginPath(); k.moveTo(cx + dx * s - s * 0.06, cy - s * 0.1); k.lineTo(cx + dx * s + s * 0.06, cy + s * 0.2); k.stroke(); }
  } else if (kind === 'bus') {
    k.beginPath(); k.roundRect(cx - s * 0.36, cy - s * 0.42, s * 0.72, s * 0.74, s * 0.1); k.fill();
    k.fillStyle = '#ffffff'; k.fillRect(cx - s * 0.28, cy - s * 0.3, s * 0.56, s * 0.28); k.fillRect(cx - s * 0.28, cy + s * 0.1, s * 0.12, s * 0.08); k.fillRect(cx + s * 0.16, cy + s * 0.1, s * 0.12, s * 0.08);
    k.fillStyle = col; k.fillRect(cx - s * 0.3, cy + s * 0.3, s * 0.14, s * 0.14); k.fillRect(cx + s * 0.16, cy + s * 0.3, s * 0.14, s * 0.14);
  }
  k.restore();
}

// ------------------------------------------------------------------ geometry kit (merged per site)
const _m4 = new THREE.Matrix4();
class Kit {
  constructor() { this.parts = { solid: [], metal: [], fabric: [], sign: [], glass: [], glow: [] }; }
  add(mat, g, col = [1, 1, 1]) {
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts[mat].push(g); return this;
  }
  // centre-bottom at (x,y,z), w along local x rotated by yaw
  box(mat, x, y, z, w, h, d, yaw, col) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); g.rotateY(yaw || 0); g.translate(x, y, z); return this.add(mat, g, col); }
  // box between two 3D points (a thin bar), cross-section s x s
  bar(mat, A, B, s, col) {
    const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], L = Math.hypot(dx, dy, dz); if (L < 1e-4) return this;
    const g = new THREE.BoxGeometry(s, L, s); g.translate(0, L / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L));
    g.applyQuaternion(q); g.translate(A[0], A[1], A[2]); return this.add(mat, g, col);
  }
  cyl(mat, x, y, z, r, h, col, seg = 10, r2 = r, open = false) { const g = new THREE.CylinderGeometry(r2, r, h, seg, 1, open); g.translate(x, y + h / 2, z); return this.add(mat, g, col); }
  lathe(mat, x, y, z, prof, col, seg = 12) { const g = new THREE.LatheGeometry(prof.map(([r, yy]) => new THREE.Vector2(r, yy)), seg); g.translate(x, y, z); return this.add(mat, g, col); }
  geo(mat, g, col) { return this.add(mat, g, col); }
  // textured quad: centre C, unit right R and up U (3D), size w x h, atlas uv rect
  quad(mat, C, R, U, w, h, uv, col = [1, 1, 1]) {
    const p = (sx, sy) => [C[0] + R[0] * sx * w / 2 + U[0] * sy * h / 2, C[1] + R[1] * sx * w / 2 + U[1] * sy * h / 2, C[2] + R[2] * sx * w / 2 + U[2] * sy * h / 2];
    const a = p(-1, -1), b = p(1, -1), c = p(1, 1), d = p(-1, 1);
    const N = [R[1] * U[2] - R[2] * U[1], R[2] * U[0] - R[0] * U[2], R[0] * U[1] - R[1] * U[0]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([...N, ...N, ...N, ...N, ...N, ...N]), 3));
    const u = uv || { u0: 0, u1: 1, v0: 0, v1: 1 };
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u.u0, u.v0, u.u1, u.v0, u.u1, u.v1, u.u0, u.v0, u.u1, u.v1, u.u0, u.v1]), 2));
    return this.add(mat, g, col);
  }
  // vertical (or any) quad facing direction Nf (3D, horizontal), text reads left-to-right for a viewer in front
  face(mat, C, Nf, w, h, uv, col) { const l = Math.hypot(Nf[0], Nf[2]) || 1; return this.quad(mat, C, [Nf[2] / l, 0, -Nf[0] / l], UP, w, h, uv, col); }
  // uv-mapped glow geometry (bulbs, light strips): any geometry with all uvs at one atlas texel
  lit(g, uv, col = [1, 1, 1]) {
    if (g.index) g = g.toNonIndexed();
    const n = g.attributes.position.count, a = new Float32Array(n * 2), u = (uv.u0 + uv.u1) / 2, v = (uv.v0 + uv.v1) / 2;
    for (let i = 0; i < n; i++) { a[i * 2] = u; a[i * 2 + 1] = v; } g.setAttribute('uv', new THREE.BufferAttribute(a, 2));
    return this.add('sign', g, col);
  }
  build(scene, M, name, cull) {
    const out = [];
    for (const [k, list] of Object.entries(this.parts)) {
      if (!list.length) continue;
      const g = mergeGeometries(list); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, M[k]); m.name = 'poi:' + name + ':' + k;
      m.castShadow = k !== 'glass' && k !== 'glow'; m.receiveShadow = k !== 'glass';
      scene.add(m); out.push(m);
      if (cull) cull.push({ m, x: g.boundingSphere.center.x, z: g.boundingSphere.center.z, r: g.boundingSphere.radius });
    }
    return out;
  }
}

// ------------------------------------------------------------------ helpers: facades, roads, frames
function frame(ox, oz, tx, tz, nx, nz, y) { // u along the facade (t), n out of it
  return { ox, oz, tx, tz, nx, nz, y, at: (u, n) => [ox + tx * u + nx * n, oz + tz * u + nz * n], P: (u, yy, n) => [ox + tx * u + nx * n, yy, oz + tz * u + nz * n], yaw: Math.atan2(-tz, tx), T: [tx, 0, tz], N: [nx, 0, nz], R: [nz, 0, -nx] };
}
const UP = [0, 1, 0];
// cut an oriented rectangular hole in the ground shader (the heightfield mesh cannot be dug): used for the metro escalator well
function addGroundHole(c, A, ha, hb) {
  const m = GROUND.mat; if (!m) { console.warn('poi: ground material not ready, escalator well has no hole'); return; }
  if (!m.userData.holes) {
    const U = m.userData.holes = { uHC: { value: new THREE.Vector2() }, uHA: { value: new THREE.Vector4() } }; const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev(sh, r); sh.uniforms.uHC = U.uHC; sh.uniforms.uHA = U.uHA;
      sh.fragmentShader = 'uniform vec2 uHC; uniform vec4 uHA;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n { vec2 hd = vWp.xz - uHC; float h1 = dot(hd, uHA.xy), h2 = dot(hd, vec2(-uHA.y, uHA.x)); if (abs(h1) < uHA.z && abs(h2) < uHA.w) discard; }');
    };
    m.customProgramCacheKey = () => 'ground3h'; m.needsUpdate = true;
  }
  m.userData.holes.uHC.value.set(c[0], c[1]); m.userData.holes.uHA.value.set(A[0], A[1], ha, hb);
}
const G3 = (x, z, dy = 0) => [x, heightAt(x, z) + dy, z];

export function buildPOI(scene, world, models, hooks, osm) {
  const t0 = performance.now();
  const atlas = new Atlas();
  const cull = [];
  const seats = (world.poiSeats ||= []), waiters = (world.poiWaiters ||= []), routes = (world.poiRoutes ||= []), pois = (world.pois ||= []);
  const blockedW = (x, z, r = 0) => { for (const c of world.colliders) { if (x < c.minx - r || x > c.maxx + r || z < c.minz - r || z > c.maxz + r) continue; if (pip(x, z, c.poly)) return true; } return false; };
  const addCollider = (poly, id = 'poi') => { const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]); world.colliders.push({ id, poly, minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs), y: 0, top: 3 }); };
  const circleCol = (x, z, r) => addCollider(Array.from({ length: 8 }, (_, k) => [x + Math.cos(k / 8 * 6.283) * r, z + Math.sin(k / 8 * 6.283) * r]));
  // roads (carriageways) for keeping terraces / racks off them
  const roads = [];
  for (const e of osm.elements) { const t = e.tags; if (!t || !t.highway || !e.geometry || !/primary|secondary|tertiary|residential|unclassified|service|living_street|busway/.test(t.highway)) continue; const pts = e.geometry.map(p => proj(p.lat, p.lon)); const hw = ({ service: 2.6, residential: 3.6, living_street: 3, unclassified: 3.6 }[t.highway] || 5.5); for (let i = 0; i + 1 < pts.length; i++) roads.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], hw]); }
  const roadClear = (x, z, m) => !roads.some(s => segD(x, z, s[0], s[1], s[2], s[3]) < s[4] + m);
  const free = (x, z, r, m = 1.0) => !blockedW(x, z, r) && roadClear(x, z, m);

  // ---- materials
  const M = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.55 }),
    fabric: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }),
    sign: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.05, emissive: 0xffffff, emissiveIntensity: 0.1, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fc3c0, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 }),
  };
  M.glow = M.sign;

  const sites = [];
  const site = (name) => { const k = new Kit(); sites.push([name, k]); return k; };

  // ============================================================== props.js door signs: Entré ones are replaced below,
  // the small building-letter signs are pulled out of the wall relief onto a standoff plate
  const old = [];
  scene.traverse(o => { if (o.isMesh && o.geometry?.type === 'PlaneGeometry' && o.material?.map?.image?.width === 512 && o.material.map.image.height === 256) old.push(o); });
  const fixK = site('doorsigns');
  for (const o of old) {
    const w = o.geometry.parameters.width;
    if (w > 1.5 && Math.hypot(o.position.x - 207, o.position.z - 32) < 25) { o.removeFromParent(); o.geometry.dispose(); continue; }
    const nx = Math.sin(o.rotation.y), nz = Math.cos(o.rotation.y);
    o.position.x += nx * 0.42; o.position.z += nz * 0.42;
    fixK.box('metal', o.position.x - nx * 0.21, o.position.y - o.geometry.parameters.height / 2 - 0.04, o.position.z - nz * 0.21, w + 0.08, o.geometry.parameters.height + 0.08, 0.4, o.rotation.y, LC('#2a2d31'));
    o.position.x += nx * 0.01; o.position.z += nz * 0.01;
  }

  // ============================================================== KTH Entré
  try { entre(); } catch (e) { console.warn('poi entre', e); }
  function entre() {
    const col = world.colliders.find(c => c.name === 'KTH Entré'); if (!col) return;
    const id = col.id, baseY = col.y;
    const ws = world.walls.filter(w => w.id === id && w.nz > 0.8);   // the two plaza-facing (south) edges
    const wA = ws.find(w => Math.hypot((w.x0 + w.x1) / 2 - 201, (w.z0 + w.z1) / 2 - 29.4) < 3), wB = ws.find(w => Math.hypot((w.x0 + w.x1) / 2 - 209.6, (w.z0 + w.z1) / 2 - 32.9) < 3);
    if (!wB) { console.warn('poi: Entré walls not found'); return; }
    const K = site('entre');
    const mk = (w) => { const L = Math.hypot(w.x1 - w.x0, w.z1 - w.z0); return Object.assign(frame(w.x0, w.z0, (w.x1 - w.x0) / L, (w.z1 - w.z0) / L, w.nx, w.nz, baseY), { L }); };
    const B = mk(wB), A = wA ? mk(wA) : null;
    const yC0 = baseY + 0.3 + 4.4 - 0.35, yC1 = yC0 + 0.28, nC = 1.1;   // the dark steel canopy (landmarks.js BESPOKE.entre)
    const steel = LC('#202226');
    // --- main lettering on the canopy edge: "KTH Entré" (backlit white letters on KTH blue), over the doors
    const main = atlas.slot(1024, 170, (c, g, w, h) => {
      c.fillStyle = KTH_BLUE; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 4; c.strokeRect(7, 7, w - 14, h - 14);
      g.fillStyle = 'rgba(25,60,150,.45)'; g.fillRect(0, 0, w, h);
      c.font = `800 112px ${FONT}`; const w1 = c.measureText('KTH').width; c.font = `500 112px ${FONT}`; const w2 = c.measureText('Entré').width;
      const gap = 56, x0 = (w - w1 - gap - w2) / 2, yb = h / 2 + 4;
      both(c, g, (k) => { k.fillStyle = '#ffffff'; k.textBaseline = 'middle'; k.textAlign = 'left'; k.font = `800 112px ${FONT}`; k.fillText('KTH', x0, yb); k.font = `500 112px ${FONT}`; k.fillText('Entré', x0 + w1 + gap, yb); k.fillRect(x0 + w1 + gap / 2 - 3, 34, 6, h - 68); });
    });
    const uM = Math.min(B.L - 3.3, Math.max(3.3, 4.2)), SW = 5.4, SH = SW / main.aspect;
    {
      const c = B.P(uM, yC1 + SH / 2 + 0.06, nC + 0.06);
      K.box('metal', ...B.P(uM, yC1, nC - 0.02).slice(0, 1), yC1, B.P(uM, 0, nC - 0.02)[2], SW + 0.12, SH + 0.12, 0.1, B.yaw, steel);
      K.face('sign', c, B.N, SW, SH, main);
      // two slim supports from the board back to the facade (standoffs over the canopy)
      for (const s of [-1, 1]) K.bar('metal', B.P(uM + s * (SW / 2 - 0.5), yC1 + SH * 0.7, nC - 0.07), B.P(uM + s * (SW / 2 - 0.5), yC1 + SH * 0.9, 0.25), 0.05, steel);
    }
    // --- the canopy fascia itself carries a thin white band with the street number
    const band = atlas.slot(512, 40, (c, g, w, h) => { c.fillStyle = '#1b1c1f'; c.fillRect(0, 0, w, h); c.fillStyle = '#d8dade'; c.font = `600 26px ${FONT}`; c.textBaseline = 'middle'; c.fillText('Drottning Kristinas väg 4', 16, h / 2 + 1); g.fillStyle = '#6b6f78'; g.font = `600 26px ${FONT}`; g.textBaseline = 'middle'; g.fillText('Drottning Kristinas väg 4', 16, h / 2 + 1); });
    K.face('sign', B.P(B.L - 2.4, (yC0 + yC1) / 2, nC + 0.015), B.N, 3.6, 0.26, band);
    // --- projecting blade sign on the corner pier (two-sided), floors 1-2: KTH / Entré stacked, lit at night
    const blade = atlas.slot(200, 760, (c, g, w, h) => {
      c.fillStyle = KTH_BLUE; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = 'rgba(40,80,170,.4)'; g.fillRect(0, 0, w, h);
      both(c, g, (k) => { k.fillStyle = '#fff'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = `800 92px ${FONT}`; k.fillText('KTH', w / 2, 110); k.fillRect(40, 182, w - 80, 6); k.font = `600 96px ${FONT}`; 'ENTRÉ'.split('').forEach((ch, i) => k.fillText(ch, w / 2, 280 + i * 104)); });
    });
    {
      const u = B.L - 0.55, bw = 0.95, bh = bw * 760 / 200, yb = yC1 + 1.1, n0 = 0.35, nm = n0 + bw / 2 + 0.12;
      for (const s of [1, -1]) K.face('sign', B.P(u + s * 0.045, yb + bh / 2, nm), mul(B.T, s), bw, bh, blade);   // faces along the facade both ways
      K.box('metal', B.P(u, 0, nm)[0], yb - 0.06, B.P(u, 0, nm)[2], 0.07, bh + 0.12, bw + 0.12, B.yaw, steel);
      for (const yy of [yb + 0.25, yb + bh - 0.25]) K.bar('metal', B.P(u, yy, 0.1), B.P(u, yy, n0 + 0.1), 0.07, steel);
    }
    // --- free-standing wayfinding pylon on the plaza (readable from the spawn): KTH Entré + what is inside, arrows
    const pyl = atlas.slot(300, 900, (c, g, w, h) => {
      c.fillStyle = KTH_BLUE; c.fillRect(0, 0, w, h); g.fillStyle = 'rgba(30,60,140,.35)'; g.fillRect(0, 0, w, h);
      both(c, g, (k) => {
        k.fillStyle = '#fff'; k.textAlign = 'left'; k.textBaseline = 'alphabetic';
        k.font = `800 86px ${FONT}`; k.fillText('KTH', 28, 112); k.font = `500 70px ${FONT}`; k.fillText('Entré', 28, 190); k.fillRect(28, 222, w - 56, 5);
        k.font = `500 30px ${FONT}`; ['Service & information', 'Passerkort · KTH-konto', 'IT-support', 'KTH Shop', 'Café Entré'].forEach((s, i) => k.fillText(s, 28, 284 + i * 50));
        k.fillRect(28, 540, w - 56, 3);
        k.font = `600 28px ${FONT}`; k.fillText('Mån–Fre 8.00–16.30', 28, 594);
        k.font = `500 28px ${FONT}`; k.fillText('→ Borggården', 28, 680); k.fillText('→ Biblioteket', 28, 730); k.fillText('↓ T Tekniska högskolan', 28, 780);
      });
    });
    {
      // on the plaza in front of the doors, angled towards the spawn / Drottning Kristinas väg
      const [px, pz] = B.at(uM + 3.2, 5.2), y = heightAt(px, pz), yaw = B.yaw - 0.55, w = 0.85, h = w * 900 / 300;
      const fx = Math.sin(yaw), fz = Math.cos(yaw), Rr = [fz, 0, -fx];
      K.box('metal', px, y - 0.1, pz, w + 0.1, h + 0.35, 0.2, yaw, LC('#24272c'));
      K.face('sign', [px + fx * 0.105, y + 0.25 + h / 2, pz + fz * 0.105], [fx, 0, fz], w, h, pyl);
      K.face('sign', [px - fx * 0.105, y + 0.25 + h / 2, pz - fz * 0.105], [-fx, 0, -fz], w, h, pyl);
      K.box('solid', px, y - 0.05, pz, w + 0.4, 0.12, 0.55, yaw, LC('#77746d'));
      circleCol(px, pz, 0.5);
      // a pin for the map
      pois.push({ name: 'KTH Entré', kind: 'kth', x: B.at(uM, 3)[0], z: B.at(uM, 3)[1], spot: B.at(uM, 4.5), face: Math.atan2(-B.nx, -B.nz) });
    }
    // --- door plaques (between the doors, on the pier faces) + glass door decals
    const plaque = atlas.slot(256, 340, (c, g, w, h) => {
      c.fillStyle = '#f4f4f2'; c.fillRect(0, 0, w, h); c.fillStyle = KTH_BLUE; c.fillRect(0, 0, w, 96);
      c.fillStyle = '#fff'; c.font = `800 50px ${FONT}`; c.textBaseline = 'middle'; c.fillText('KTH', 22, 50); c.font = `500 40px ${FONT}`; c.fillText('Entré', 128, 52);
      c.fillStyle = '#1d2230'; c.font = `600 24px ${FONT}`; ['Öppet / Open', 'Mån–Fre 8.00–16.30', '', 'Passerkort, KTH-konto,', 'intyg, hittegods,', 'KTH Shop'].forEach((s, i) => { c.font = `${i < 2 ? 700 : 500} 23px ${FONT}`; c.fillText(s, 22, 130 + i * 32); });
    });
    for (const du of [uM - 2.1, uM + 2.1]) { if (du < 0.6 || du > B.L - 0.6) continue; K.box('metal', ...[B.P(du, 0, 0.27)[0]], baseY + 1.15, B.P(du, 0, 0.27)[2], 0.58, 0.76, 0.03, B.yaw, LC('#b8bbbf')); K.face('sign', B.P(du, baseY + 1.53, 0.305), B.N, 0.52, 0.69, plaque); }
    // --- Café Entré on the west half of the plaza front (canopy lettering, hanging cup sign, terrace with screens)
    if (A) {
      const cafe = atlas.slot(640, 150, (c, g, w, h) => {
        c.fillStyle = '#2a1f1a'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#c9a466'; c.lineWidth = 3; c.strokeRect(8, 8, w - 16, h - 16);
        drawIcon(c, 'cafe', 80, h / 2 + 4, 100, '#e9c88a'); drawIcon(g, 'cafe', 80, h / 2 + 4, 100, '#ffcf8a');
        both(c, g, (k, isG) => { k.fillStyle = isG ? '#ffd9a0' : '#f3e6cc'; k.textBaseline = 'middle'; k.textAlign = 'left'; k.font = `italic 600 82px Georgia, "Times New Roman", serif`; k.fillText('Café Entré', 150, h / 2 + 2); });
      });
      const uc = A.L * 0.5, cw = 4.2, ch = cw / cafe.aspect;
      K.box('metal', A.P(uc, 0, nC - 0.02)[0], yC1, A.P(uc, 0, nC - 0.02)[2], cw + 0.1, ch + 0.1, 0.1, A.yaw, steel);
      K.face('sign', A.P(uc, yC1 + ch / 2 + 0.05, nC + 0.06), A.N, cw, ch, cafe);
      for (const s of [-1, 1]) K.bar('metal', A.P(uc + s * (cw / 2 - 0.4), yC1 + ch * 0.7, nC - 0.07), A.P(uc + s * (cw / 2 - 0.4), yC1 + ch * 0.9, 0.25), 0.05, steel);
      hangingDisc(K, A, uc - cw / 2 - 0.4, yC0 - 0.05, nC - 0.25, 'cafe', '#2a1f1a', '#e9c88a');
      terrace(K, A, { u0: 0.8, u1: A.L - 0.6, n0: 2.4, rows: 2, name: 'Café Entré', fabric: ['#3b2a22', '#efe5d0'], chairCol: '#1d1e20', seatCol: '#6b4a2e', screens: true, menu: ['Café Entré', '', 'Kaffe ...... 25:-', 'Latte ...... 39:-', 'Te ............ 25:-', 'Kanelbulle 30:-', '', 'Dagens soppa', 'Sallad · Wraps'], kind: 'cafe', lightsFrom: yC0 - 0.05, lightsN: nC - 0.1 });
      pois.push({ name: 'Café Entré', kind: 'cafe', x: A.at(uc, 3)[0], z: A.at(uc, 3)[1], spot: A.at(uc, 8.6), face: Math.atan2(-A.nx, -A.nz) });
    }
    console.log('poi: KTH Entré signage at', B.at(uM, 0).map(v => v.toFixed(1)).join(','), 'baseY', baseY.toFixed(2));
  }

  // hanging disc sign (two-sided icon disc on a bracket under a canopy / off a wall)
  function hangingDisc(K, f, u, yTop, n, icon, bg, fg) {
    const s = atlas.slot(220, 220, (c, g, w, h) => { c.fillStyle = bg; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, 7); c.fill(); c.strokeStyle = fg; c.lineWidth = 6; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 14, 0, 7); c.stroke(); drawIcon(c, icon, w / 2, h / 2 + 6, 120, fg); g.globalAlpha = 0.9; drawIcon(g, icon, w / 2, h / 2 + 6, 120, '#ffc880'); g.globalAlpha = 0.25; g.strokeStyle = '#ffc880'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 14, 0, 7); g.stroke(); });
    const d = 0.62, yc = yTop - 0.18 - d / 2, C = f.P(u, yc, n);
    const g = new THREE.CylinderGeometry(d / 2 + 0.02, d / 2 + 0.02, 0.05, 20); g.rotateZ(Math.PI / 2); g.rotateY(f.yaw); g.translate(C[0], C[1], C[2]);
    K.geo('metal', g, LC('#26221e'));
    for (const s2 of [1, -1]) K.face('sign', [C[0] + f.tx * 0.03 * s2, C[1], C[2] + f.tz * 0.03 * s2], mul(f.T, s2), d, d, s);
    K.bar('metal', f.P(u, yTop, n), f.P(u, yc + d / 2, n), 0.025, LC('#26221e'));
  }

  // ---------------------------------------------------------- outdoor seating (uteservering)
  function terrace(K, f, o) {
    const fab = o.fabric.map(LC), chairC = LC(o.chairCol), seatC = LC(o.seatCol), wood = LC('#6b4a30');
    const cols = Math.max(1, Math.floor((o.u1 - o.u0) / 2.3)), du = (o.u1 - o.u0) / cols, placed = [];
    let nMax = o.n0;
    for (let r = 0; r < o.rows; r++) for (let c = 0; c < cols; c++) {
      const u = o.u0 + du * (c + 0.5) + (r % 2 ? du * 0.25 : 0), n = o.n0 + 0.9 + r * 2.15, [x, z] = f.at(u, n);
      if (!free(x, z, 1.1, 1.6)) continue;
      const y = heightAt(x, z), sq = (c + r) % 3 === 1;   // some square tables for 4, mostly round bistro tables for 2
      placed.push({ x, z, y, u, n }); nMax = Math.max(nMax, n + 1.1);
      if (sq) { K.box('solid', x, y + 0.71, z, 0.72, 0.035, 0.72, f.yaw, wood); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.box('metal', x + (f.tx * a + f.nx * b) * 0.31, y, z + (f.tz * a + f.nz * b) * 0.31, 0.035, 0.71, 0.035, f.yaw, chairC); }
      else { K.cyl('solid', x, y + 0.715, z, 0.34, 0.03, LC('#d9d4c8'), 18); K.cyl('metal', x, y, z, 0.03, 0.72, chairC, 6); K.cyl('metal', x, y, z, 0.22, 0.03, chairC, 12); }
      // chairs
      const seatsAt = sq ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] : [Math.PI / 2, -Math.PI / 2];
      for (const a0 of seatsAt) {
        const a = a0 + f.yaw + 0.12 * Math.sin(x * 7 + a0), cx = x + Math.cos(a) * 0.62, cz = z - Math.sin(a) * 0.62, cy = heightAt(cx, cz);
        const face = Math.atan2(x - cx, z - cz); // chair faces the table
        chair(K, cx, cy, cz, face, chairC, seatC);
        seats.push({ x: cx, y: cy, z: cz, yaw: face, poi: o.name });
      }
      // parasol over every other table
      if ((c + r) % 2 === 0) parasol(K, x, y, z, fab, o.name);
      circleCol(x, z, sq ? 1.05 : 0.85);
    }
    if (!placed.length) return placed;
    // wind screens along the outer edge with the name printed, planter boxes at the ends
    const sc = atlas.slot(512, 96, (c, g, w, h) => { c.fillStyle = o.fabric[0]; c.fillRect(0, 0, w, h); c.fillStyle = o.fabric[1]; c.font = `700 50px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(o.name.toUpperCase(), w / 2, h / 2 + 2); });
    const ne = nMax + 0.35, us = placed.map(p => p.u), ua = Math.min(...us) - 1.2, ub = Math.max(...us) + 1.2;
    if (o.screens) for (let u = ua; u < ub - 0.4; u += 1.6) {
      const uu = Math.min(u + 1.6, ub), [x, z] = f.at((u + uu) / 2, ne); if (!roadClear(x, z, 0.4)) continue; const y = heightAt(x, z);
      K.box('metal', ...[f.at(u, ne)[0]], heightAt(...f.at(u, ne)), f.at(u, ne)[1], 0.04, 1.2, 0.04, f.yaw, LC('#2a2b2e'));
      K.face('sign', [x - f.nx * 0.006, y + 0.6, z - f.nz * 0.006], mul(f.N, -1), uu - u - 0.06, 0.9, sc);
      K.face('sign', [x + f.nx * 0.006, y + 0.6, z + f.nz * 0.006], f.N, uu - u - 0.06, 0.9, sc);
      K.box('metal', x, y + 1.18, z, uu - u, 0.04, 0.05, f.yaw, LC('#2a2b2e'));
      addCollider([f.at(u, ne - 0.1), f.at(uu, ne - 0.1), f.at(uu, ne + 0.1), f.at(u, ne + 0.1)]);
    }
    for (const u of [ua - 0.6, ub + 0.6]) { const [x, z] = f.at(u, ne - 0.6); if (!free(x, z, 0.5, 0.5)) continue; planter(K, x, heightAt(x, z), z, f.yaw + Math.PI / 2); circleCol(x, z, 0.6); }
    // A-board menu by the entrance
    { const [x, z] = f.at(ub + 0.2, o.n0 - 0.4); if (free(x, z, 0.4, 0.5)) { aboard(K, x, heightAt(x, z), z, f.yaw + 0.5, o.menu, o.kind); circleCol(x, z, 0.4); } }
    // string lights: from the facade / canopy out to thin posts at the outer corners
    if (o.lightsFrom) {
      const posts = [[ua - 0.2, ne + 0.05], [ub + 0.2, ne + 0.05], [(ua + ub) / 2, ne + 0.05]];
      for (const [u, n] of posts) { const [x, z] = f.at(u, n), y = heightAt(x, z); K.cyl('metal', x, y, z, 0.035, 2.75, LC('#202124'), 6); }
      const yA = o.lightsFrom, nA = o.lightsN;
      for (const [ua2, ub2] of [[ua - 0.2, (ua + ub) / 2], [(ua + ub) / 2, ub + 0.2]]) lightString(K, f.P(ua2, yA, nA), G3(...f.at(ub2, ne + 0.05), 2.7));
      for (const [u, n] of posts) lightString(K, f.P(u, yA, nA), G3(...f.at(u, n), 2.7));
    }
    return placed;
  }
  function chair(K, x, y, z, face, frame2, seat) {
    const fx = Math.sin(face), fz = Math.cos(face), rx = fz, rz = -fx, s = 0.2;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.box('metal', x + rx * a * s + fx * b * s, y, z + rz * a * s + fz * b * s, 0.022, 0.45, 0.022, face, frame2);
    K.box('solid', x, y + 0.44, z, 0.43, 0.035, 0.42, face, seat);
    for (const a of [-1, 1]) K.bar('metal', [x + rx * a * s - fx * s, y + 0.45, z + rz * a * s - fz * s], [x + rx * a * s - fx * (s + 0.05), y + 0.86, z + rz * a * s - fz * (s + 0.05)], 0.022, frame2);
    K.box('solid', x - fx * (s + 0.035), y + 0.62, z - fz * (s + 0.035), 0.42, 0.22, 0.025, face, seat);
  }
  function parasol(K, x, y, z, fab, name) {
    K.cyl('metal', x, y, z, 0.022, 2.55, LC('#d6d2c8'), 6);
    K.box('solid', x, y, z, 0.42, 0.12, 0.42, 0, LC('#3a3a3c'));
    const cone = new THREE.ConeGeometry(1.35, 0.42, 8, 1, true); cone.translate(x, y + 2.42, z); K.geo('fabric', cone, fab[1]);
    const val = new THREE.CylinderGeometry(1.35, 1.35, 0.16, 8, 1, true); val.translate(x, y + 2.13, z); K.geo('fabric', val, fab[0]);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + Math.PI / 8; K.bar('metal', [x, y + 2.62, z], [x + Math.cos(a) * 1.3, y + 2.2, z + Math.sin(a) * 1.3], 0.015, LC('#d6d2c8')); }
  }
  function planter(K, x, y, z, yaw) {
    K.box('solid', x, y, z, 1.1, 0.5, 0.5, yaw, LC('#3b3631'));
    const g = new THREE.IcosahedronGeometry(0.42, 1); g.scale(1.25, 0.7, 0.65); g.rotateY(yaw); g.translate(x, y + 0.62, z); K.geo('solid', g, LC('#3f6a2c'));
    for (let k = 0; k < 5; k++) { const g2 = new THREE.IcosahedronGeometry(0.07, 0); const a = k * 2.4 + x; g2.translate(x + Math.cos(yaw) * (k - 2) * 0.2 + Math.sin(a) * 0.05, y + 0.84 + 0.05 * Math.cos(a * 3), z - Math.sin(yaw) * (k - 2) * 0.2 + Math.cos(a) * 0.06); K.geo('solid', g2, LC(['#c2453c', '#e8c547', '#d8d2e8'][k % 3])); }
  }
  function aboard(K, x, y, z, yaw, lines, kind) {
    const s = atlas.slot(240, 360, (c, g, w, h) => {
      c.fillStyle = '#1f2421'; c.fillRect(0, 0, w, h); c.strokeStyle = '#6b4a30'; c.lineWidth = 12; c.strokeRect(0, 0, w, h);
      c.fillStyle = '#eef0ea'; c.textAlign = 'center';
      lines.forEach((l, i) => { c.font = i === 0 ? `700 34px "Comic Sans MS", "Chalkboard SE", ${FONT}` : `500 22px "Chalkboard SE", "Comic Sans MS", ${FONT}`; c.fillStyle = i === 0 ? '#f3d98a' : '#eef0ea'; c.fillText(l, w / 2, 50 + i * 32); });
      drawIcon(c, kind === 'restaurant' ? 'restaurant' : kind === 'bakery' ? 'bakery' : 'cafe', w / 2, h - 42, 56, '#e7e2d4');
    });
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx, H = 1.0, tilt = 0.24;
    for (const sg of [1, -1]) {
      const ct = [x + fx * sg * (Math.sin(tilt) * H / 2 + 0.02), y + Math.cos(tilt) * H / 2, z + fz * sg * (Math.sin(tilt) * H / 2 + 0.02)];
      const U = [-fx * sg * Math.sin(tilt), Math.cos(tilt), -fz * sg * Math.sin(tilt)], R = [rx * sg, 0, rz * sg];
      K.quad('sign', [ct[0] + fx * sg * 0.012, ct[1], ct[2] + fz * sg * 0.012], R, U, 0.56, 0.84, s);
      K.bar('solid', [x + rx * 0.3 + fx * sg * 0.02, y + Math.cos(tilt) * H, z + rz * 0.3 + fz * sg * 0.02], [x + rx * 0.3 + fx * sg * Math.sin(tilt) * H, y, z + rz * 0.3 + fz * sg * Math.sin(tilt) * H], 0.04, LC('#6b4a30'));
      K.bar('solid', [x - rx * 0.3 + fx * sg * 0.02, y + Math.cos(tilt) * H, z - rz * 0.3 + fz * sg * 0.02], [x - rx * 0.3 + fx * sg * Math.sin(tilt) * H, y, z - rz * 0.3 + fz * sg * Math.sin(tilt) * H], 0.04, LC('#6b4a30'));
    }
  }
  function lightString(K, A, B) {
    const n = Math.max(4, Math.round(Math.hypot(B[0] - A[0], B[2] - A[2]) / 0.55)), sag = 0.35, pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n; pts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t - Math.sin(t * Math.PI) * sag, A[2] + (B[2] - A[2]) * t]); }
    for (let i = 0; i < n; i++) K.bar('metal', pts[i], pts[i + 1], 0.012, LC('#151515'));
    for (let i = 1; i < n; i++) { const p = pts[i], g = new THREE.SphereGeometry(0.045, 6, 4); g.translate(p[0], p[1] - 0.06, p[2]); K.lit(g, atlas.white); }
  }

  // ---------------------------------------------------------- generic storefront on the nearest real facade
  function facadeNear(x, z, prefer) {
    let best = null, bd = 1e9;
    for (const w of world.walls) {
      const dx = w.x1 - w.x0, dz = w.z1 - w.z0, L = Math.hypot(dx, dz); if (L < 4.5) continue;
      const t = Math.max(0, Math.min(1, ((x - w.x0) * dx + (z - w.z0) * dz) / (L * L))), px = w.x0 + dx * t, pz = w.z0 + dz * t;
      let d = Math.hypot(x - px, z - pz); if (d > 22) continue;
      const ox = px + w.nx * 1.6, oz = pz + w.nz * 1.6; if (blockedW(ox, oz, 0)) continue;   // party wall / courtyard side
      if (prefer) d -= 4 * (w.nx * prefer[0] + w.nz * prefer[1]);
      if (d < bd) { bd = d; best = { w, t, L, u: t * L }; }
    }
    if (!best) return null;
    const { w, L } = best, f = frame(w.x0, w.z0, (w.x1 - w.x0) / L, (w.z1 - w.z0) / L, w.nx, w.nz, w.y);
    return Object.assign(f, { L, u: Math.min(L - 2.2, Math.max(2.2, best.u)), id: w.id });
  }
  function storefront(name, x, z, o) {
    const f = facadeNear(x, z, o.prefer); if (!f) { console.warn('poi: no facade for', name); return; }
    const K = site(name), u = o.u ?? f.u, gy = heightAt(...f.at(u, 0.6)), W = o.W || 4.6, yS = gy + (o.signY || 3.05), H = o.signH || 0.62;
    // fascia: framed board on standoffs, backlit letters
    const s = atlas.slot(768, Math.round(768 * H / W), (c, g, w, h) => {
      c.fillStyle = o.bg; c.fillRect(0, 0, w, h); c.strokeStyle = o.accent; c.lineWidth = 4; c.strokeRect(7, 7, w - 14, h - 14);
      const ic = Math.min(h * 0.78, 90);
      if (o.icon) { drawIcon(c, o.icon, 18 + ic / 2, h / 2 + 2, ic, o.accent); drawIcon(g, o.icon, 18 + ic / 2, h / 2 + 2, ic, '#ffcf8a'); }
      const x0 = o.icon ? 30 + ic : 24, tw = w - x0 - 24;
      both(c, g, (k, isG) => { k.fillStyle = isG ? '#ffe7c0' : o.fg; k.textBaseline = 'middle'; k.textAlign = 'center'; const big = o.sub ? h * 0.5 : h * 0.62; fitText(k, o.sign || name, x0 + tw / 2, o.sub ? h * 0.4 : h / 2 + 2, tw, Math.round(big), o.weight || 800, o.family || FONT); if (o.sub) { k.globalAlpha = isG ? 0.55 : 0.92; fitText(k, o.sub, x0 + tw / 2, h * 0.78, tw, Math.round(h * 0.2), 500); k.globalAlpha = 1; } });
    });
    K.box('metal', ...f.P(u, 0, 0.42).slice(0, 1), yS - 0.04, f.P(u, 0, 0.42)[2], W + 0.1, H + 0.08, 0.08, f.yaw, LC(o.frame || '#1e1f22'));
    K.face('sign', f.P(u, yS + H / 2, 0.465), f.N, W, H, s);
    for (const sg of [-1, 1]) for (const yy of [yS + 0.12, yS + H - 0.12]) K.bar('metal', f.P(u + sg * (W / 2 - 0.35), yy, 0.0), f.P(u + sg * (W / 2 - 0.35), yy, 0.42), 0.035, LC('#2a2b2e'));
    // gooseneck lamps over the board
    for (const sg of [-0.33, 0.33]) { const a = f.P(u + sg * W, yS + H + 0.25, 0.05), b = f.P(u + sg * W, yS + H + 0.38, 0.55), c = f.P(u + sg * W, yS + H + 0.3, 0.72); K.bar('metal', a, b, 0.03, LC('#1e1f22')); K.bar('metal', b, c, 0.03, LC('#1e1f22')); const sh = new THREE.ConeGeometry(0.1, 0.12, 10, 1, true); sh.translate(c[0], c[1] - 0.04, c[2]); K.geo('metal', sh, LC('#1e1f22')); const bl = new THREE.SphereGeometry(0.045, 6, 4); bl.translate(c[0], c[1] - 0.1, c[2]); K.lit(bl, atlas.white); }
    // awning below the board
    if (o.awning) {
      const aw = atlas.slot(256, 128, (c, g, w, h) => { const n = 8; for (let i = 0; i < n; i++) { c.fillStyle = i % 2 ? o.awning[1] : o.awning[0]; c.fillRect(i * w / n, 0, w / n + 1, h); } c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(0, 0, w, h * 0.15); });
      const val = atlas.slot(512, 64, (c, g, w, h) => { c.fillStyle = o.awning[0]; c.fillRect(0, 0, w, h); c.fillStyle = o.awning[1]; c.font = `700 36px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; fitText(c, (o.valance || name).toUpperCase(), w / 2, h / 2 + 2, w - 30, 36); for (let i = 0; i < 26; i++) { c.fillStyle = o.awning[0]; c.beginPath(); c.arc((i + 0.5) * w / 26, h, w / 52, 0, 7); c.fill(); } });
      const yA = yS - 0.12, out = 1.7, drop = 0.55, Wa = W - 0.2;
      const A0 = f.P(u, yA, 0.15), A1 = f.P(u, yA - drop, out), mid = [(A0[0] + A1[0]) / 2, (A0[1] + A1[1]) / 2, (A0[2] + A1[2]) / 2];
      const dl = Math.hypot(out - 0.15, drop), Uv = [f.nx * (out - 0.15) / dl, -drop / dl, f.nz * (out - 0.15) / dl];
      K.quad('sign', mid, mul(f.T, 1), Uv, Wa, dl, aw);
      K.face('sign', f.P(u, yA - drop - 0.13, out + 0.005), f.N, Wa, 0.26, val);
      for (const sg of [-1, 1]) K.bar('metal', f.P(u + sg * Wa / 2, yA, 0.1), f.P(u + sg * Wa / 2, yA - drop, out), 0.03, LC('#2a2b2e'));
    }
    // projecting blade with the icon
    if (o.icon) hangingFromWall(K, f, u + W / 2 + 0.75, yS + 0.2, o.icon, o.bg, o.accent);
    const placed = terrace(K, f, { u0: u - (o.tW || W) / 2, u1: u + (o.tW || W) / 2, n0: o.n0 || 1.9, rows: o.rows || 1, name: o.label || name, fabric: o.fabric || [o.bg, '#efe6d2'], chairCol: o.chairCol || '#202124', seatCol: o.seatCol || '#5a4632', screens: o.screens !== false, menu: o.menu, kind: o.icon === 'restaurant' ? 'restaurant' : o.icon, lightsFrom: o.lights ? yS - 0.2 : null, lightsN: 0.3 });
    pois.push({ name: o.label || name, kind: o.kind || 'cafe', x: f.at(u, 2)[0], z: f.at(u, 2)[1], spot: f.at(u, Math.max(5.5, (o.n0 || 1.9) + 2.2 * (o.rows || 1) + 1.6)), face: Math.atan2(-f.nx, -f.nz) });
    console.log('poi:', name, 'facade at', f.at(u, 0).map(v => v.toFixed(1)).join(','), 'tables', placed ? placed.length : 0);
    return f;
  }
  function hangingFromWall(K, f, u, y, icon, bg, fg) {
    hangingDisc(K, f, u, y + 0.4, 0.75, icon, bg, fg);
    K.bar('metal', f.P(u, y + 0.4, 0), f.P(u, y + 0.4, 1.15), 0.04, LC('#26221e'));
    K.bar('metal', f.P(u, y + 0.1, 0), f.P(u, y + 0.4, 0.8), 0.03, LC('#26221e'));
  }

  // ============================================================== cafés & restaurants (OSM amenity nodes, 2026)
  const shops = [
    // La Campus (OSM node 372700836: restaurant, pizza / burger / thai), next to the Entré plaza
    ['La Campus', 172.0, 41.3, { sign: 'LA CAMPUS', sub: 'Pizza · Burgare · Thai', bg: '#8e1f1f', fg: '#fff3e0', accent: '#f2c14e', icon: 'restaurant', kind: 'restaurant', awning: ['#8e1f1f', '#f3ead8'], valance: 'La Campus · Pizza · Burgers · Thai', fabric: ['#8e1f1f', '#f3ead8'], W: 5.0, rows: 2, lights: true, seatCol: '#a8362a',
      menu: ['La Campus', '', 'Pizza ..... 105:-', 'Burgare .. 119:-', 'Pad thai .. 115:-', 'Studentpris!', '', 'Mån–Fre 10.30–21', 'Lör–Sön 11–20'] }],
    // Östra Bageriet (OSM node 304567450: café / bakery by Östra station and the metro entrance)
    ['Östra Bageriet', 168.0, 136.0, { bg: '#f1e6d0', fg: '#5a3a1e', accent: '#a8743a', icon: 'bakery', kind: 'cafe', family: 'Georgia, "Times New Roman", serif', weight: 700, awning: ['#5a3a1e', '#f1e6d0'], fabric: ['#5a3a1e', '#f1e6d0'], W: 4.2, rows: 1, prefer: [0.3, -0.95],
      menu: ['Östra Bageriet', '', 'Surdegsbröd', 'Kanelbullar', 'Kardemumma', 'Kaffe to go', '', 'Mån–Fre 6–18'] }],
    // THS Café in Nymble (student union), Restaurang Nymble, KTH Stories (Osquars backe 31)
    ['THS Café', 115.0, -45.0, { sign: 'THS Café', sub: 'Nymble · studentkåren', bg: '#13294b', fg: '#ffffff', accent: '#f6a01a', icon: 'cafe', kind: 'cafe', fabric: ['#13294b', '#f6f2e8'], W: 3.8, rows: 1, screens: false,
      menu: ['THS Café', '', 'Kaffe ..... 15:-', 'Te ........... 15:-', 'Macka ..... 45:-', 'Bulle ...... 20:-', '', 'Mån–Fre 7.45–17.30'] }],
    ['Restaurang Nymble', 116.0, 8.0, { sign: 'Restaurang Nymble', bg: '#ebe6da', fg: '#1d1d1b', accent: '#9a2f2a', icon: 'restaurant', kind: 'restaurant', fabric: ['#9a2f2a', '#f3eee2'], W: 4.6, rows: 1, screens: false,
      menu: ['Nymble', '', 'Dagens lunch', 'Kött · Fisk · Veg', 'Salladsbuffé', '', 'Mån–Tor 11.30–17.30', 'Fre 11.30–15.30'] }],
    ['KTH Stories', 244.0, -69.0, { sign: 'KTH Stories', sub: 'Restaurang & café', bg: '#2b2b2b', fg: '#f4efe6', accent: '#d9b26a', icon: 'restaurant', kind: 'restaurant', fabric: ['#2b2b2b', '#efe8da'], W: 3.6, rows: 1, screens: false,
      menu: ['KTH Stories', '', 'Frukost', 'Lunch', 'Fika', '', 'Mån–Tor 8–17', 'Fre 8–16.30'] }],
  ];
  for (const [name, x, z, o] of shops) { try { storefront(name, x, z, o); } catch (e) { console.warn('poi storefront', name, e); } }

  // ============================================================== Tekniska högskolan metro station
  try { station(); } catch (e) { console.warn('poi station', e); }
  function station() {
    const K = site('station');
    const green = LC('#1f4a3b'), greenD = LC('#173a2e'), steelG = LC('#9aa3a6'), floorC = LC('#8b8f90');
    // main pavilion (OSM way 27735106, building=transportation, glass): rectangle frame from the footprint
    const NW = [173.7, 137.2], NE = [180.4, 139.5], SE = [177.0, 149.5], SW = [170.3, 147.2];
    const C = [(NW[0] + NE[0] + SE[0] + SW[0]) / 4, (NW[1] + NE[1] + SE[1] + SW[1]) / 4];
    const bx = [(NE[0] - NW[0] + SE[0] - SW[0]) / 2, (NE[1] - NW[1] + SE[1] - SW[1]) / 2], Wd = Math.hypot(...bx), B = [bx[0] / Wd, bx[1] / Wd];   // across (east)
    const ax = [(SW[0] - NW[0] + SE[0] - NE[0]) / 2, (SW[1] - NW[1] + SE[1] - NE[1]) / 2], Ln = Math.hypot(...ax), A = [ax[0] / Ln, ax[1] / Ln]; // along (south)
    const at = (a, b) => [C[0] + A[0] * a + B[0] * b, C[1] + A[1] * a + B[1] * b];
    const hA = Ln / 2, hB = Wd / 2, door = at(-hA, 0);
    const yF = Math.max(...[NW, NE, SE, SW, door].map(p => heightAt(p[0], p[1]))) + 0.04, yLow = Math.min(...[NW, NE, SE, SW].map(p => heightAt(p[0], p[1]))) - 0.4;
    const yawB = Math.atan2(-B[1], B[0]); // local x -> B
    const P3 = (a, b, y) => { const p = at(a, b); return [p[0], y, p[1]]; };
    const aV = -hA + 3.2;     // vestibule depth (walkable) at the north end
    const H1 = 4.7, H2 = 3.7; // entrance hall / escalator hall heights
    const hOf = (a) => a < aV + 0.6 ? H1 : H2;
    // plinth + floor slab
    const pa0 = aV - 0.2, pa1 = hA - 0.4, pb = 1.8;   // escalator well: a along (south), b across
    { const plinth = (a0, a1, b0, b1) => { const m = at((a0 + a1) / 2, (b0 + b1) / 2); K.box('solid', m[0], yLow, m[1], b1 - b0, yF - yLow, a1 - a0, yawB, LC('#6e6c67')); };
      plinth(-hA - 0.15, pa0, -hB - 0.15, hB + 0.15); plinth(pa1, hA + 0.15, -hB - 0.15, hB + 0.15); plinth(pa0, pa1, -hB - 0.15, -pb); plinth(pa0, pa1, pb, hB + 0.15); }
    // glass walls on a green steel grid: columns, transoms, kick plates
    const faces = [
      { a0: -hA, b0: -hB, a1: -hA, b1: hB, n: [-A[0], -A[1]] },   // north (door)
      { a0: -hA, b0: hB, a1: hA, b1: hB, n: B },                  // east
      { a0: hA, b0: hB, a1: hA, b1: -hB, n: [A[0], A[1]] },        // south
      { a0: hA, b0: -hB, a1: -hA, b1: -hB, n: [-B[0], -B[1]] },   // west
    ];
    const DOORW = 2.6, DOORH = 2.6;
    for (const fc of faces) {
      const L = Math.hypot((fc.a1 - fc.a0) * 1, (fc.b1 - fc.b0) * 1), nb = Math.max(2, Math.round(L / 1.35));
      for (let k = 0; k < nb; k++) {
        const f0 = k / nb, f1 = (k + 1) / nb, a0 = fc.a0 + (fc.a1 - fc.a0) * f0, b0 = fc.b0 + (fc.b1 - fc.b0) * f0, a1 = fc.a0 + (fc.a1 - fc.a0) * f1, b1 = fc.b0 + (fc.b1 - fc.b0) * f1;
        const am = (a0 + a1) / 2, bm = (b0 + b1) / 2, H = hOf(am), p0 = at(a0, b0), p1 = at(a1, b1), mid = at(am, bm), w = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const isDoor = fc === faces[0] && Math.abs(bm) < DOORW / 2;
        const R = [(p1[0] - p0[0]) / w, 0, (p1[1] - p0[1]) / w];
        if (isDoor) { // open doorway: transom glass above, sliding leaves parked aside
          K.quad('glass', [mid[0], yF + DOORH + (H - DOORH) / 2, mid[1]], R, UP, w, H - DOORH);
        } else {
          K.quad('glass', [mid[0], yF + 0.25 + (H - 0.25) / 2, mid[1]], R, UP, w, H - 0.25);
          K.box('solid', mid[0], yF, mid[1], w, 0.25, 0.08, Math.atan2(-R[2], R[0]), greenD);
        }
        // mullion at the start of the bay, transom
        K.box('metal', p0[0], yF, p0[1], 0.1, H, 0.12, Math.atan2(-R[2], R[0]), green);
        if (!isDoor) K.box('metal', mid[0], yF + 2.6, mid[1], w, 0.08, 0.1, Math.atan2(-R[2], R[0]), green);
      }
    }
    // door: frame + two sliding leaves parked in front of the side panels
    {
      const yawN = yawB, [dx, dz] = door;
      K.box('metal', dx, yF + DOORH, dz, DOORW + 0.2, 0.18, 0.16, yawN, green);
      for (const s of [-1, 1]) {
        const [lx, lz] = at(-hA - 0.12, s * (DOORW / 2 + 0.55));
        for (const e of [-0.57, 0.57]) { const q = at(-hA - 0.12, s * (DOORW / 2 + 0.55) + e); K.box('metal', q[0], yF, q[1], 0.07, DOORH, 0.06, yawN, green); }   // leaf stiles
        K.box('metal', lx, yF, lz, 1.2, 0.12, 0.06, yawN, green); K.box('metal', lx, yF + DOORH - 0.08, lz, 1.2, 0.08, 0.06, yawN, green);
        { const q = at(-hA - 0.15, s * (DOORW / 2 + 0.55)); K.box('metal', q[0], yF + 1.0, q[1], 0.5, 0.035, 0.04, yawN, LC('#c9cdd0')); }   // push bar
        K.quad('glass', [lx - A[0] * 0.04, yF + DOORH / 2, lz - A[1] * 0.04], [B[0], 0, B[1]], UP, 1.08, DOORH - 0.12);
      }
      // little entrance canopy
      const [cx, cz] = at(-hA - 0.9, 0); K.box('metal', cx, yF + DOORH + 0.55, cz, DOORW + 1.6, 0.16, 1.9, yawN, greenD);
      const dl = new THREE.BoxGeometry(DOORW + 1.0, 0.03, 1.2); dl.rotateY(yawN); dl.translate(cx, yF + DOORH + 0.54, cz); K.lit(dl, atlas.cool);
    }
    // roofs + fascia bands (green), name band + T discs on the fascia
    const nameS = atlas.slot(1024, 120, (c, g, w, h) => {
      c.fillStyle = '#1c2a33'; c.fillRect(0, 0, w, h); g.fillStyle = 'rgba(20,40,60,.5)'; g.fillRect(0, 0, w, h);
      drawT(c, g, 66, h / 2, 48);
      both(c, g, (k) => { k.fillStyle = '#ffffff'; k.textBaseline = 'middle'; k.textAlign = 'left'; k.font = `600 70px ${FONT}`; k.fillText('Tekniska högskolan', 140, h / 2 + 3); });
    });
    const roofSeg = (a0, a1, H) => {
      const [cx, cz] = at((a0 + a1) / 2, 0), L = a1 - a0;
      K.box('metal', cx, yF + H, cz, Wd + 0.5, 0.55, L + (a0 === -hA ? 0.5 : 0) + (a1 === hA ? 0.5 : 0), yawB, green);
      K.box('solid', cx, yF + H - 0.06, cz, Wd - 0.1, 0.06, L - 0.1, yawB, LC('#d9dad6'));   // ceiling
      // light strips in the ceiling
      for (let b = -hB + 1.2; b < hB - 0.6; b += 1.7) { const g = new THREE.BoxGeometry(0.16, 0.02, L - 0.8); g.rotateY(yawB); const p = at((a0 + a1) / 2, b); g.translate(p[0], yF + H - 0.075, p[1]); K.lit(g, atlas.cool); }
    };
    roofSeg(-hA, aV + 0.6, H1); roofSeg(aV + 0.6, hA, H2);
    // fascia name: north face (over the door), east face of the tall block
    K.face('sign', P3(-hA - 0.26, 0, yF + H1 + 0.275), [-A[0], 0, -A[1]], 4.6, 4.6 / nameS.aspect, nameS);
    K.face('sign', P3((-hA + aV + 0.6) / 2, hB + 0.26, yF + H1 + 0.275), [B[0], 0, B[1]], 3.6, 3.6 / nameS.aspect, nameS);
    K.face('sign', P3(hA * 0.15, -hB - 0.26, yF + H2 + 0.275), [-B[0], 0, -B[1]], 3.6, 3.6 / nameS.aspect, nameS);
    // west annex (lift shaft / staff room): opaque green box
    { const pts = [[171.4, 144.1], [169.6, 143.4], [168.9, 145.3], [170.7, 145.9]], cx = pts.reduce((s, p) => s + p[0], 0) / 4, cz = pts.reduce((s, p) => s + p[1], 0) / 4;
      K.box('solid', cx, yLow, cz, 2.0, yF - yLow + 3.0, 2.0, yawB, LC('#2c4a3f')); K.box('metal', cx, yF + 3.0, cz, 2.3, 0.3, 2.3, yawB, green); addCollider(pts, 'station-annex'); }
    // interior: terrazzo floor around the escalator well (the well itself is real geometry, below)
    // floor around the well
    const floorQ = (a0, a1, b0, b1) => K.quad('solid', P3((a0 + a1) / 2, (b0 + b1) / 2, yF + 0.012), [B[0], 0, B[1]], [-A[0], 0, -A[1]], b1 - b0, a1 - a0, null, floorC);
    floorQ(-hA + 0.05, pa0, -hB + 0.05, hB - 0.05); floorQ(pa0, hA - 0.05, -hB + 0.05, -pb); floorQ(pa0, hA - 0.05, pb, hB - 0.05); floorQ(pa1, hA - 0.05, -pb, pb);
    // ---- the escalator well: the ground is cut away (shader hole) and three stepped escalators descend 3.2 m at 30 degrees
    const D = 3.2, T30 = Math.tan(Math.PI / 6), S30 = 0.5, C30 = Math.cos(Math.PI / 6), run = D / T30;
    const fl = Math.max(0.3, Math.min(0.9, pa1 - 0.35 - run - pa0 - 0.4)), ta = pa0 + 0.4 + fl, ba = ta + run, yB = yF - D;
    const surf = (a) => yF - Math.max(0, Math.min(D, (a - ta) * T30));
    const conc = LC('#3d4144'), concL = LC('#5a5f62'), tread = LC('#b3b8bb'), groove = LC('#26292b'), yel = LC('#e6bd1c'), skirt = LC('#6f777b'), handrail = LC('#121314');
    const wbox = (a0, a1, b0, b1, y0, y1, col, mat = 'solid') => { const m = at((a0 + a1) / 2, (b0 + b1) / 2); K.box(mat, m[0], y0, m[1], b1 - b0, y1 - y0, a1 - a0, yawB, col); };
    addGroundHole(at((pa0 + pa1) / 2, 0), [-B[1], B[0]], (pa1 - pa0) / 2, pb);
    // shaft: lower landing floor and four concrete walls, a steel coping around the rim
    wbox(pa0, pa1, -pb, pb, yB - 0.3, yB, conc);
    wbox(pa0, pa1, -pb, -pb + 0.14, yB - 0.3, yF, concL); wbox(pa0, pa1, pb - 0.14, pb, yB - 0.3, yF, concL);
    wbox(pa1 - 0.14, pa1, -pb, pb, yB - 0.3, yF, concL); wbox(pa0, pa0 + 0.14, -pb, pb, yB - 0.3, yF, concL);
    wbox(pa0 - 0.04, pa1 + 0.04, -pb - 0.05, -pb + 0.05, yF, yF + 0.022, steelG, 'metal'); wbox(pa0 - 0.04, pa1 + 0.04, pb - 0.05, pb + 0.05, yF, yF + 0.022, steelG, 'metal');
    wbox(pa0 - 0.05, pa0 + 0.05, -pb, pb, yF, yF + 0.022, steelG, 'metal'); wbox(pa1 - 0.05, pa1 + 0.05, -pb, pb, yF, yF + 0.022, steelG, 'metal');
    const R = pb - 0.15, rails = [-R, -R / 3, R / 3, R], sp = 2 * R / 3, wl = sp - 0.3, laneC = [-R + sp / 2, 0, R - sp / 2], N = 16, dr = run / N, rise = D / N;
    for (const bc of laneC) {
      const b0 = bc - wl / 2, b1 = bc + wl / 2;
      wbox(pa0 + 0.14, ta, b0, b1, yF - 0.2, yF + 0.012, tread, 'metal');                                  // comb plate + the flat first steps
      for (let a = pa0 + 0.14 + 0.45; a < ta; a += 0.3) wbox(a, a + 0.03, b0, b1, yF - 0.02, yF + 0.014, groove);
      wbox(pa0 + 0.14, pa0 + 0.2, b0, b1, yF - 0.02, yF + 0.014, groove);
      for (let i = 0; i < N; i++) {                                                                       // the descending steps
        const a0 = ta + i * dr, a1 = a0 + dr, top = yF - (i + 0.5) * rise;
        wbox(a0, a1, b0, b1, top - rise - 0.04, top, tread, 'metal');
        wbox(a1 - 0.035, a1, b0, b1, top - 0.02, top + 0.004, groove);
        wbox(a0, a1, b0, b0 + 0.04, top - 0.01, top + 0.004, yel); wbox(a0, a1, b1 - 0.04, b1, top - 0.01, top + 0.004, yel);
      }
      wbox(ba, pa1 - 0.14, b0, b1, yB - 0.2, yB + 0.012, tread, 'metal');                                 // lower flat steps + comb plate
      for (let a = ba + 0.3; a < pa1 - 0.3; a += 0.3) wbox(a, a + 0.03, b0, b1, yB - 0.02, yB + 0.014, groove);
    }
    // balustrades: steel skirt, black rubber handrail, glass panel and a light strip, following the profile (flat / 30 degrees / flat)
    const slopeD = [A[0] * C30, -S30, A[1] * C30], slopeN = [A[0] * S30, C30, A[1] * S30], slopeL = D / S30;
    const cube = (a, b, dy) => { const q = P3(a, b, yF + dy); K.box('metal', q[0], q[1] - 0.14, q[2], 0.28, 0.28, 0.28, yawB, skirt); };
    const litBar = (P, Q, w, d) => { const dx = Q[0] - P[0], dy = Q[1] - P[1], dz = Q[2] - P[2], L = Math.hypot(dx, dy, dz), g = new THREE.BoxGeometry(w, L, d); g.translate(0, L / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L))); g.translate(P[0], P[1], P[2]); K.lit(g, atlas.cool); };
    rails.forEach((b, k) => {
      const p = (a, dy) => P3(a, b, yF + dy);
      K.bar('solid', p(pa0 + 0.14, 1.0), p(ta, 1.0), 0.07, handrail); K.bar('solid', p(ta, 1.0), p(ba, 1.0 - D), 0.07, handrail); K.bar('solid', p(ba, 1.0 - D), p(pa1 - 0.14, 1.0 - D), 0.07, handrail);
      K.bar('metal', p(pa0 + 0.14, 0.3), p(ta, 0.3), 0.28, skirt); K.bar('metal', p(ta, 0.3), p(ba, 0.3 - D), 0.28, skirt); K.bar('metal', p(ba, 0.3 - D), p(pa1 - 0.14, 0.3 - D), 0.28, skirt);
      cube(ta, b, 0.44); cube(ba, b, 0.44 - D);
      K.quad('glass', P3((pa0 + 0.14 + ta) / 2, b, yF + 0.82), [A[0], 0, A[1]], UP, ta - pa0 - 0.14, 0.7);
      K.quad('glass', P3((ta + ba) / 2, b, surf((ta + ba) / 2) + 0.78), slopeD, slopeN, slopeL, 0.7);
      K.quad('glass', P3((ba + pa1 - 0.14) / 2, b, yB + 0.82), [A[0], 0, A[1]], UP, pa1 - 0.14 - ba, 0.7);
      for (const sd of (k === 0 ? [1] : k === 3 ? [-1] : [-1, 1])) { const q = (a, dy) => P3(a, b + sd * 0.145, yF + dy); litBar(q(ta, 0.3), q(ba, 0.3 - D), 0.012, 0.03); }
    });
    (world.shelters = world.shelters || []).push({ c: C, A: [-B[1], B[0]], ha: hA, hb: hB, y0: yB - 0.6, y1: yF + 3.4 });   // roofed: no snow settles on the floor, steps or skirts
    // light panel on the far wall of the shaft
    { const g = new THREE.BoxGeometry(2 * pb - 0.7, 0.45, 0.02); g.rotateY(yawB); const q = at(pa1 - 0.16, 0); g.translate(q[0], yB + 2.1, q[1]); K.lit(g, atlas.cool); }
    // ticket gates are downstairs; up here: two card / ticket machines and a map board by the door
    for (const s of [-1, 1]) { const [x, z] = at(-hA + 1.1, s * (hB - 0.6)); K.box('metal', x, yF, z, 0.55, 1.6, 0.4, yawB, LC('#3a3f44')); const scr = new THREE.BoxGeometry(0.4, 0.3, 0.02); scr.rotateY(yawB); const q = at(-hA + 0.89, s * (hB - 0.6)); scr.translate(q[0], yF + 1.25, q[1]); K.lit(scr, atlas.cool); }
    // free-standing T sign on a tall pole at the north-west corner (both faces), plus a smaller one on the east side
    const tS = atlas.slot(256, 256, (c, g, w, h) => { c.clearRect(0, 0, w, h); drawT(c, g, w / 2, h / 2, w / 2 - 6); }, 'T');
    const tPole = (x, z, H, r, yawF) => {
      const y = heightAt(x, z); K.cyl('metal', x, y, z, 0.08, H, green, 10); K.cyl('metal', x, y, z, 0.16, 0.35, greenD, 10);
      const f = [Math.sin(yawF), 0, Math.cos(yawF)], R = [f[2], 0, -f[0]];
      const dg = new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.1, 28); dg.rotateX(Math.PI / 2); dg.rotateY(yawF); dg.translate(x, y + H + r, z); K.geo('metal', dg, green);
      K.face('sign', [x + f[0] * 0.056, y + H + r, z + f[2] * 0.056], f, 2 * r, 2 * r, tS); K.face('sign', [x - f[0] * 0.056, y + H + r, z - f[2] * 0.056], mul(f, -1), 2 * r, 2 * r, tS);
      circleCol(x, z, 0.25);
    };
    { const [x, z] = at(-hA - 0.9, -hB - 0.9); tPole(x, z, 5.4, 0.62, Math.atan2(-A[0], -A[1]) + 0.35); }
    { const [x, z] = at(hA - 1.0, hB + 1.1); tPole(x, z, 4.2, 0.48, Math.atan2(B[0], B[1])); }
    // T disc on the fascia corner of the tall block (seen from Drottning Kristinas väg)
    // three green ventilation drums along the south-east (as in the street photo)
    for (const [a, b] of [[hA + 1.3, hB - 1.0], [hA + 1.3, hB + 0.6], [hA + 2.7, hB - 0.2]]) { const [x, z] = at(a, b); if (!free(x, z, 0.4, 0.4)) continue; const y = heightAt(x, z); K.cyl('metal', x, y - 0.1, z, 0.38, 4.0, green, 16); K.cyl('metal', x, y + 3.9, z, 0.44, 0.18, greenD, 16); const gr = new THREE.CylinderGeometry(0.3, 0.3, 0.6, 16, 1, true); gr.translate(x, y + 3.2, z); K.geo('solid', gr, LC('#0c1310')); circleCol(x, z, 0.45); }
    // colliders: walkable vestibule behind the open doors, solid escalator hall beyond
    const rectAB = (a0, a1, b0, b1) => [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)];
    addCollider(rectAB(aV, hA + 0.1, -hB - 0.1, hB + 0.1), 'station');
    addCollider(rectAB(-hA - 0.1, aV, -hB - 0.1, -hB + 0.25), 'station'); addCollider(rectAB(-hA - 0.1, aV, hB - 0.25, hB + 0.1), 'station');
    addCollider(rectAB(-hA - 0.15, -hA + 0.15, -hB, -DOORW / 2), 'station'); addCollider(rectAB(-hA - 0.15, -hA + 0.15, DOORW / 2, hB), 'station');
    // bike racks full of bikes beside the pavilion (west side along the footway), as at the real entrance
    const racks = [], bikes = [], bcols = [0x1d2a44, 0x8a1c1c, 0x2d5a3d, 0x222222, 0xd8d8d2, 0x20528a, 0xc9a227, 0x6d2f5e, 0x3b8f8a, 0xe46a2b, 0x111111, 0x7a7f86];
    let bk = 0;
    const rackRow = (a0, b, n, yaw) => { for (let i = 0; i < n; i++) { const [x, z] = at(a0 + i * 3.2, b); if (!free(x, z, 0.9, 0.6)) continue; const y = heightAt(x, z); racks.push({ x, y, z, yaw }); for (let j = -2; j <= 2; j++) { if (((bk++ * 7919) % 10) < 2) continue; const ox = Math.cos(yaw) * j * 0.7, oz = -Math.sin(yaw) * j * 0.7; bikes.push({ x: x + ox, y: y + 0.01, z: z + oz, yaw: yaw + (j % 2 ? Math.PI : 0) + ((bk * 37) % 10 - 5) * 0.015, roll: ((bk * 13) % 10 - 5) * 0.008, color: bcols[(bk * 5) % bcols.length] }); } addCollider([[x - 2, z - 1], [x + 2, z - 1], [x + 2, z + 1], [x - 2, z + 1]].map(([px, pz]) => { const dx = px - x, dz = pz - z; return [x + dx * Math.cos(yaw) + dz * Math.sin(yaw), z - dx * Math.sin(yaw) + dz * Math.cos(yaw)]; }), 'racks'); } };
    rackRow(-hA + 1.0, -hB - 2.3, 3, yawB + Math.PI / 2);
    rackRow(hA + 2.0, -hB + 1.0, 2, yawB);
    if (models.rack) instancedGLB(scene, models.rack, racks, { maxDist: 160 });
    if (models.bike) instancedGLB(scene, models.bike, bikes, { maxDist: 140 });
    // ground: granite slabs around the pavilion
    if (GROUND.fill) { let ang = Math.atan2(B[1], B[0]); ang = (ang % Math.PI + Math.PI) % Math.PI; GROUND.fill([at(-hA - 3.5, -hB - 3.6), at(-hA - 3.5, hB + 2.2), at(hA + 1.2, hB + 2.2), at(hA + 1.2, -hB - 3.6)], { m: '#000', c: '#9a978f', p: `rgb(255,0,${Math.round(ang / Math.PI * 255)})` }); }
    pois.push({ name: 'Tekniska högskolan (T)', kind: 'metro', x: door[0], z: door[1], spot: at(-hA - 3.2, 0), face: Math.atan2(A[0], A[1]), sub: 'Red line 14 · Mörby centrum / Fruängen' });
    // commuters: walk out of / into the escalator well and on to the campus
    const dyAt = (p, y) => y - heightAt(p[0], p[1]);
    const lanePts = laneC.map(bc => [[...at(ba + 0.45, bc), 0], [...at(ba, bc), 0], [...at(ta, bc), 0], [...at(pa0 + 0.3, bc), 0]].map(([x, z], i) => [x, z, dyAt([x, z], [yB, yB, yF, yF][i])]));
    const well = { top: at(ta, 0), bottom: at(ba, 0), lanes: laneC.map(bc => [at(ta, bc), at(ba, bc)]), lanePts, depth: D, door: at(-hA - 1.6, 0), inside: at(-hA + 0.8, 0), dyI: dyAt(at(-hA + 0.8, 0), yF), dyD: dyAt(at(-hA - 1.6, 0), yF) };
    routes.push({ station: well, targets: [[208.5, 38.0], [226.0, 47.5], [266.0, 52.0], [229.0, 62.0], [205.0, 98.0], [190.0, 22.0]] });
    // ---- bus terminal entrances on the Valhallavägen island (OSM service buildings 176751902, 265948019)
    kiosk(K, [[151.1, 155.7], [162.6, 161.1], [160.2, 166.2], [148.7, 160.8]], 'Bussterminal', true);
    kiosk(K, [[176.8, 167.6], [184.7, 171.0], [182.5, 176.1], [174.6, 172.6]], 'Valhallavägen', false);
    // ---- bus stop shelters (OSM bus_stop nodes) with timetable lightboxes
    const stops = [[143.0, 138.0, 'Östra station', '4 6 72 94'], [152.0, 176.0, 'Tekniska högskolan', '676 676X 696'], [142.0, 180.0, 'Tekniska högskolan', '519 639'], [219.0, 200.0, 'Tekniska högskolan', '670 680 699'], [244.0, 212.0, 'Tekniska högskolan', '670 680 699'], [141.0, 201.0, 'Östra station', '4 6 67 72 94']];
    for (const [x, z, nm, lines] of stops) { try { shelter(K, x, z, nm, lines); } catch (e) { console.warn('poi shelter', e); } }
  }
  // small glass entrance kiosk (stairs / escalator down) on the bus island
  function kiosk(K, pts, label, esc) {
    const C = [pts.reduce((s, p) => s + p[0], 0) / 4, pts.reduce((s, p) => s + p[1], 0) / 4];
    const ux = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]], L = Math.hypot(...ux), U = [ux[0] / L, ux[1] / L], vx = [pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]], W = Math.hypot(...vx), V = [vx[0] / W, vx[1] / W];
    const at = (u, v) => [C[0] + U[0] * u + V[0] * v, C[1] + U[1] * u + V[1] * v], yaw = Math.atan2(-U[1], U[0]);
    const ys = pts.map(p => heightAt(p[0], p[1])), yF = Math.max(...ys) + 0.04, H = 3.3, green = LC('#1f4a3b');
    K.box('solid', C[0], Math.min(...ys) - 0.4, C[1], L + 0.2, yF - Math.min(...ys) + 0.4, W + 0.2, yaw, LC('#6e6c67'));
    // glass on three sides, the end at u = +L/2 open (stairs go down from the open end)
    const side = (u0, v0, u1, v1) => { const a = at(u0, v0), b = at(u1, v1), w = Math.hypot(b[0] - a[0], b[1] - a[1]), R = [(b[0] - a[0]) / w, 0, (b[1] - a[1]) / w], n = Math.max(2, Math.round(w / 1.4)); for (let k = 0; k < n; k++) { const p = [a[0] + (b[0] - a[0]) * (k + 0.5) / n, a[1] + (b[1] - a[1]) * (k + 0.5) / n], q = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]; K.quad('glass', [p[0], yF + 0.2 + (H - 0.2) / 2, p[1]], R, UP, w / n, H - 0.2); K.box('metal', q[0], yF, q[1], 0.09, H, 0.1, Math.atan2(-R[2], R[0]), green); } };
    side(-L / 2, -W / 2, L / 2, -W / 2); side(-L / 2, W / 2, L / 2, W / 2); side(-L / 2, -W / 2, -L / 2, W / 2);
    K.box('metal', C[0], yF + H, C[1], L + 0.6, 0.45, W + 0.6, yaw, green);
    const nm = atlas.slot(700, 110, (c, g, w, h) => { c.fillStyle = '#1c2a33'; c.fillRect(0, 0, w, h); g.fillStyle = 'rgba(20,40,60,.5)'; g.fillRect(0, 0, w, h); drawT(c, g, 58, h / 2, 44); both(c, g, (k) => { k.fillStyle = '#fff'; k.textBaseline = 'middle'; k.font = `600 54px ${FONT}`; fitText(k, 'Tekniska högskolan', 120 + (w - 140) / 2, h / 2 + 2, w - 140, 54); }); }, 'kname');
    for (const s of [-1, 1]) { const p = at(0, s * (W / 2 + 0.31)); K.face('sign', [p[0], yF + H + 0.225, p[1]], [V[0] * s, 0, V[1] * s], Math.min(L - 0.4, 4.4), Math.min(L - 0.4, 4.4) / nm.aspect, nm); }
    // pit / stairs going down at the open end + handrails
    const pit = atlas.slot(128, 256, (c, g, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#6a6d70'); gr.addColorStop(1, '#0a0b0c'); c.fillStyle = gr; c.fillRect(0, 0, w, h); for (let y = 0, s = 20; y < h; y += s, s = Math.max(4, s * 0.92)) { c.fillStyle = `rgba(15,16,18,${0.4 + 0.6 * y / h})`; c.fillRect(0, y, w, s * 0.3); } }, 'kpit');
    { const p = at(L / 2 - 2.4, 0); K.quad('sign', [p[0], yF + 0.015, p[1]], [V[0], 0, V[1]], [U[0], 0, U[1]].map(v => -v), W - 0.5, 4.2, pit); }
    for (const v of [-W / 2 + 0.3, W / 2 - 0.3]) { const a = at(L / 2 - 4.5, v), b = at(L / 2 + 0.5, v); K.bar('metal', [a[0], yF + 1.0, a[1]], [b[0], yF - 1.6, b[1]], 0.06, LC('#a0a6aa')); }
    { const [x, z] = at(-L / 2 - 0.8, 0), yy = heightAt(x, z); K.cyl('metal', x, yy, z, 0.07, 3.6, green, 10); const tS = atlas.slot(256, 256, (c, g, w, h) => { c.clearRect(0, 0, w, h); drawT(c, g, w / 2, h / 2, w / 2 - 6); }, 'T'); const f = [-U[0], 0, -U[1]]; K.face('sign', [x + f[0] * 0.05, yy + 3.6 + 0.42, z + f[2] * 0.05], f, 0.84, 0.84, tS); K.face('sign', [x - f[0] * 0.05, yy + 3.6 + 0.42, z - f[2] * 0.05], mul(f, -1), 0.84, 0.84, tS); circleCol(x, z, 0.2); }
    addCollider(pts.map(p => [p[0], p[1]]), 'station-kiosk');
    pois.push({ name: 'T ' + label, kind: 'metro', x: C[0], z: C[1], spot: at(-L / 2 - 2.5, 0), face: Math.atan2(U[0], U[1]), hidden: true });
  }
  // glass bus shelter: steel posts, back + side glass, flat roof with a light strip, ad lightbox, bench, stop sign
  function shelter(K, x0, z0, name, lines) {
    // orient along the nearest road, put it on the footway side (back to the buildings)
    let best = null, bd = 1e9; for (const s of roads) { const d = segD(x0, z0, s[0], s[1], s[2], s[3]); if (d < bd) { bd = d; best = s; } }
    if (!best) return;
    const dx = best[2] - best[0], dz = best[3] - best[1], L = Math.hypot(dx, dz), tx = dx / L, tz = dz / L;
    const t = Math.max(0, Math.min(1, ((x0 - best[0]) * dx + (z0 - best[1]) * dz) / (L * L))), px = best[0] + dx * t, pz = best[1] + dz * t;
    let nx = x0 - px, nz = z0 - pz; const nl = Math.hypot(nx, nz); if (nl < 0.5) { nx = -tz; nz = tx; } else { nx /= nl; nz /= nl; }
    let x = px + nx * (best[4] + 2.4), z = pz + nz * (best[4] + 2.4);
    if (blockedW(x, z, 1.2)) { x = px + nx * (best[4] + 1.6); z = pz + nz * (best[4] + 1.6); if (blockedW(x, z, 1.0)) return; }
    const f = frame(x, z, tx, tz, -nx, -nz, 0), y = heightAt(x, z), Ws = 3.6, Ds = 1.4, Hs = 2.45, steel = LC('#3a3d40');
    // frame (open side faces the road: f.N points to the road)
    for (const [u, n] of [[-Ws / 2, -Ds / 2], [Ws / 2, -Ds / 2], [-Ws / 2, Ds / 2 - 0.1], [Ws / 2, Ds / 2 - 0.1]]) { const p = f.at(u, n); K.box('metal', p[0], y, p[1], 0.08, Hs, 0.08, f.yaw, steel); }
    const rc = f.at(0, 0); K.box('metal', rc[0], y + Hs, rc[1], Ws + 0.3, 0.14, Ds + 0.35, f.yaw, steel);
    { const g = new THREE.BoxGeometry(Ws - 0.2, 0.02, 0.18); g.rotateY(f.yaw); const p = f.at(0, 0.3); g.translate(p[0], y + Hs - 0.01, p[1]); K.lit(g, atlas.cool); }
    K.quad('glass', f.P(0, y + 0.15 + (Hs - 0.25) / 2, -Ds / 2), f.T, UP, Ws, Hs - 0.25);
    for (const s of [-1, 1]) K.quad('glass', f.P(s * Ws / 2, y + 0.15 + (Hs - 0.25) / 2, -0.05), f.N, UP, Ds - 0.2, Hs - 0.25);
    // bench
    K.box('solid', ...[f.at(0, -Ds / 2 + 0.3)[0]], y + 0.42, f.at(0, -Ds / 2 + 0.3)[1], Ws - 0.8, 0.05, 0.38, f.yaw, LC('#6b4a30'));
    for (const s of [-1, 1]) { const p = f.at(s * (Ws / 2 - 0.6), -Ds / 2 + 0.3); K.box('metal', p[0], y, p[1], 0.05, 0.42, 0.3, f.yaw, steel); }
    // ad lightbox on the side wall (original generic poster: city at dusk + headline)
    const ad = atlas.slot(180, 300, (c, g, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h); const pal = [['#ff9a5a', '#5a2a6a'], ['#7ad1c4', '#1d3b6a'], ['#f4d35e', '#ee964b']][Math.floor(Math.abs(x0 * 13) % 3)];
      gr.addColorStop(0, pal[0]); gr.addColorStop(1, pal[1]); c.fillStyle = gr; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(0,0,0,.35)'; for (let i = 0; i < 9; i++) c.fillRect(i * 20, h * 0.55 + ((i * 37) % 40), 16, h);
      c.fillStyle = '#fff'; c.font = `800 26px ${FONT}`; c.fillText('STHLM', 16, 46); c.font = `500 17px ${FONT}`; c.fillText('Konsert ikväll', 16, 72);
      g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, w, h);
    }, 'ad' + Math.floor(Math.abs(x0 * 13) % 3));
    { K.face('sign', f.P(Ws / 2 + 0.02, y + 0.35 + 0.9, -0.05), f.T, 1.0, 1.66, ad); K.face('sign', f.P(Ws / 2 - 0.02, y + 0.35 + 0.9, -0.05), mul(f.T, -1), 1.0, 1.66, ad); }
    // stop sign on a pole at the kerb end: bus pictogram, stop name, lines
    const ss = atlas.slot(240, 300, (c, g, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.fillStyle = SL_BLUE; c.fillRect(0, 0, w, 120); drawIcon(c, 'bus', w / 2, 62, 96, '#ffffff');
      c.fillStyle = '#10243a'; c.textAlign = 'center'; c.textBaseline = 'middle'; fitText(c, name, w / 2, 150, w - 20, 26, 700); c.font = `700 30px ${FONT}`; fitText(c, lines, w / 2, 200, w - 20, 30, 800);
      c.fillStyle = '#10243a'; c.font = `500 18px ${FONT}`; c.fillText('Läge ' + String.fromCharCode(65 + Math.floor(Math.abs(z0) % 4)), w / 2, 250);
      g.fillStyle = 'rgba(60,60,60,1)'; g.fillRect(0, 0, w, h);
    }, 'stop' + name + lines + Math.floor(Math.abs(z0) % 4));
    { const [sx, sz] = f.at(-Ws / 2 - 0.9, Ds / 2 + 0.2), sy = heightAt(sx, sz); K.cyl('metal', sx, sy, sz, 0.045, 2.9, LC('#5c6166'), 8); K.face('sign', [sx + f.tx * 0.05, sy + 2.35, sz + f.tz * 0.05], f.T, 0.48, 0.6, ss); K.face('sign', [sx - f.tx * 0.05, sy + 2.35, sz - f.tz * 0.05], mul(f.T, -1), 0.48, 0.6, ss); circleCol(sx, sz, 0.15); }
    addCollider([f.at(-Ws / 2 - 0.1, -Ds / 2 - 0.1), f.at(Ws / 2 + 0.1, -Ds / 2 - 0.1), f.at(Ws / 2 + 0.1, -Ds / 2 + 0.12), f.at(-Ws / 2 - 0.1, -Ds / 2 + 0.12)], 'shelter');
    for (const s of [-1, 1]) addCollider([f.at(s * Ws / 2 - 0.1, -Ds / 2), f.at(s * Ws / 2 + 0.1, -Ds / 2), f.at(s * Ws / 2 + 0.1, Ds / 2 - 0.1), f.at(s * Ws / 2 - 0.1, Ds / 2 - 0.1)], 'shelter');
    for (const u of [-1.0, 0, 1.0]) { const p = f.at(u, -Ds / 2 + 0.3); seats.push({ x: p[0], y, z: p[1], yaw: Math.atan2(f.nx, f.nz), poi: name, bus: true }); }
    for (const u of [-0.8, 1.4]) { const p = f.at(u + Ws / 2 + 0.6, Ds / 2 + 0.3); waiters.push({ x: p[0], y: heightAt(p[0], p[1]), z: p[1], yaw: Math.atan2(f.nx, f.nz) + (u > 0 ? -0.6 : 0.4) }); }
  }

  // ---- meshes
  const [tA, tG] = atlas.textures(); M.sign.map = tA; M.sign.emissiveMap = tG; M.sign.needsUpdate = true;
  for (const [name, K] of sites) K.build(scene, M, name, cull);
  for (const p of pois) world.named.push({ name: p.name, x: p.x, z: p.z, y: heightAt(p.x, p.z), poi: p.kind, hidden: p.hidden });
  world.pois = pois;
  let ct = 0;
  hooks.push((dt, t, st) => {
    const n = nightOf(st); M.sign.emissiveIntensity = 0.08 + n * 2.3;
    if ((ct -= dt) > 0) return; ct = 0.3;
    const cam = window.__kth?.camera?.position || { x: st.x, z: st.z };
    for (const c of cull) c.m.visible = Math.hypot(c.x - cam.x, c.z - cam.z) - c.r < 330;
  });
  console.log('poi: built', sites.length, 'sites,', pois.length, 'pois,', seats.length, 'seats in', (performance.now() - t0).toFixed(0), 'ms');
}

function pip(x, z, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
function segD(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }
