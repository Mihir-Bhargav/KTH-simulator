import * as THREE from 'three';
import * as TT from './title.js';
import { inject as injectAnalytics, track } from '@vercel/analytics';
injectAnalytics();   // privacy-friendly page-view stats on Vercel (no cookies); does nothing in local dev
import { createPost } from './post.js';
import { createSky, updateSky } from './sky.js';
import { proj, pointInPoly } from './config.js';
import { loadTerrain, heightAt, buildTerrain, noiseCanvas, AREA, updateGroundCulling, waterUniforms, commitGround, buildGrassField } from './terrain.js';
import { buildBuildings } from './buildings.js';
import { windowMaterials, RU } from './textures.js';
import { loadModels } from './models.js';
import { setupMap } from './map.js';
import { buildCars } from './cars.js';
import { buildLandmarks } from './landmarks.js';
import { setupReport } from './report.js';
import { separateCoplanar } from './zfix.js';
import * as W from './winter.js';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.4;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 6000);
scene.fog = new THREE.FogExp2(0xbcd6e8, 0.00032);

// ---------------- sky + lighting ----------------
const skyNoise = new THREE.CanvasTexture(noiseCanvas(256, 5, 5)); skyNoise.wrapS = skyNoise.wrapT = THREE.RepeatWrapping; skyNoise.colorSpace = THREE.NoColorSpace;
const sky = createSky(skyNoise); scene.add(sky.mesh);
const envScene = new THREE.Scene(); envScene.add(sky.envMesh);
const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null, lastEnvHour = -99;

const sun = new THREE.DirectionalLight(0xfff1d8, 3); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.06; sun.shadow.radius = 2.5;   // PCF Vogel-disk radius in texels: ~11 cm penumbra
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 900 });
let shadowR = 90;
scene.add(sun, sun.target);
const moon = new THREE.DirectionalLight(0x6f86c8, 0); scene.add(moon);
const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x7a6a50, 0.15); scene.add(hemi);
const far = new THREE.Object3D(); // distant landscape lives in far.js (the old -14 m ground plane is gone)

// stars
const starGeo = new THREE.BufferGeometry(); { const p = []; for (let i = 0; i < 1800; i++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u); if (u < 0.05) { i--; continue; } p.push(Math.cos(a) * r * 4000, u * 4000, Math.sin(a) * r * 4000); } starGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); }
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false })); scene.add(stars);

const state = { x: 0, z: 0, y: 0, yaw: Math.PI, camYaw: 0, camPitch: 0.17, vy: 0, biking: false, hour: 13.5, auto: true, moving: false, speed: 0 };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const _dir = new THREE.Vector3(), _fog = new THREE.Color(), GOLD = new THREE.Color(0xe9a878), BLUE = new THREE.Color(0x7fb4ea);
const _lx = new THREE.Vector3(), _ly = new THREE.Vector3(), _lz = new THREE.Vector3(), _c = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
let envBusy = false;
const WCTX = { sky, sun, hemi, stars, renderer, scene };   // winter.js winterSky context
const LT = { sun: 1, hemi: 1, env: 1, exp: 1, fog: 1 }; // live tuning multipliers (window.__kth.LT)
function applySky(h) {
  const wsun = W.sunAngles(h);   // winter.js: real December sun at 59.35 N (null in summer)
  const el = wsun ? wsun.el : Math.sin((h - 6) / 12 * Math.PI) * 52, elr = THREE.MathUtils.degToRad(el), az = wsun ? wsun.az : (h - 6) / 12 * Math.PI + Math.PI / 2;
  const dir = _dir.set(Math.cos(elr) * Math.sin(az), Math.sin(elr), -Math.cos(elr) * Math.cos(az));
  const haze = updateSky(sky, dir, el, tAnim);
  const day = smooth(-4, 10, el);
  // shadow frustum: centred ahead of the player (more texels where the camera looks), snapped to whole shadow texels so
  // walking does not make shadow edges crawl.
  const fwd = shadowR * 0.4;
  _c.set(state.x - Math.sin(state.camYaw) * fwd, state.y, state.z - Math.cos(state.camYaw) * fwd);
  const L = _lz.set(dir.x, Math.max(30 / 350, dir.y), dir.z).normalize();   // (was aliased with ly below: the light came from the wrong direction)
  _lx.crossVectors(UP, L).normalize(); const ly = _ly.crossVectors(L, _lx); const texel = 2 * shadowR / sun.shadow.mapSize.x;
  const a = _c.dot(_lx), b = _c.dot(ly), da = Math.round(a / texel) * texel - a, db = Math.round(b / texel) * texel - b;
  _c.addScaledVector(_lx, da).addScaledVector(ly, db);
  sun.position.copy(_c).addScaledVector(L, 350); sun.target.position.copy(_c);
  // warm, saturated sun; light bluish-cyan shade (sky env + hemisphere) so shadows read airy rather than navy
  const lowSun = 1 - smooth(4, 30, el);
  sun.intensity = 3.0 * LT.sun * smooth(-1, 10, el); sun.color.setRGB(1.0, 0.9 - 0.2 * lowSun, 0.76 - 0.36 * lowSun);
  moon.position.set(state.x - dir.x * 300, state.y + 200, state.z - dir.z * 300); moon.target.position.set(state.x, state.y, state.z); moon.intensity = 0.75 * (1 - smooth(-6, 2, el)); moon.color.setRGB(0.62, 0.72, 1.0);
  hemi.intensity = (0.55 + 1.5 * day) * LT.hemi; hemi.color.setRGB(0.9 + 0.08 * lowSun - 0.35 * (1 - day), 0.95 - 0.2 * (1 - day), 1.0); hemi.groundColor.setRGB(0.72, 0.64, 0.5);
  renderer.toneMappingExposure = (0.42 * day + 0.85 * (1 - day)) * LT.exp;
  scene.fog.color.copy(haze); scene.fog.density = 0.00026 + 0.00012 * (1 - day);
  stars.material.opacity = 1 - smooth(-10, 0, el);
  const night = 1 - smooth(-3, 6, el); for (const m of windowMaterials) m.emissiveIntensity = night * 1.15;
  post.opts.threshold = 1.8 - 0.55 * night; post.opts.bloomStrength = 0.16 + 0.18 * night;   // lamp / window halos at night, emissive-only by day
  scene.environmentIntensity = (0.5 + 0.16 * day) * LT.env;
  if (W.winterSky(WCTX, h, el)) lastEnvHour = -99;   // winter.js: overcast sky, soft light, haze (forces env refresh on season change)
  // shared realism uniforms (glass reflections, translucency, wet ground ...)
  RU.uSunDir.value.copy(dir); RU.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity); RU.uRTime.value = tAnim;
  { const F = post.uniforms; F.uFogCol.value.copy(scene.fog.color); F.uSunDir.value.copy(dir); F.uSunCol.value.copy(RU.uSunCol.value);
    F.uFog.value.x = (0.00022 + 0.0005 * lowSun * day + 0.00025 * (1 - day)) * LT.fog; }   // height fog: thicker in low sun / at night
  RU.uZen.value.copy(sky.U.uZen.value); RU.uHor.value.copy(sky.U.uHor.value); RU.uHaze.value.copy(sky.U.uHaze.value); RU.uCloud.value.copy(sky.U.uCloudLit.value);
  // environment light: re-filter the sky only when it changed visibly (often around sunrise/sunset, rarely at midday);
  // same-size PMREM swaps do not recompile shaders.
  const envStep = Math.abs(el) < 14 ? 0.12 : 0.6;
  if (Math.abs(h - lastEnvHour) > envStep) { lastEnvHour = h; const t0 = performance.now(), old = envRT; envRT = pmrem.fromScene(envScene); scene.environment = envRT.texture; if (old) old.dispose(); perf.env = performance.now() - t0; }
}

// ---------------- post + quality ----------------
const post = createPost(renderer, scene, camera);
// Quality presets: render-scale range for dynamic resolution, MSAA samples, shadow map size / extent / update interval,
// AO, bloom. 'auto' (default) starts at high and, when even the lowest render scale cannot hold ~42 fps, steps down a
// pressure ladder (MSAA 2x -> 2k shadow map) and back up when there is headroom.
const QUALITY = {
  low: { pr: [0.6, 1], samples: 0, shadow: 2048, shadowR: 55, shadowEvery: 2, ao: false, bloom: false },
  medium: { pr: [0.75, 1.5], samples: 2, shadow: 2048, shadowR: 70, shadowEvery: 2, ao: true, bloom: true },
  high: { pr: [0.85, 2], samples: 4, shadow: 4096, shadowR: 90, shadowEvery: 1, ao: true, bloom: true },
  auto: { pr: [0.85, 1.25], samples: 4, shadow: 4096, shadowR: 90, shadowEvery: 1, ao: true, bloom: true },
};
const PRESSURE = [{}, { samples: 2 }, { samples: 2, shadow: 2048, shadowR: 75 }];   // shadows stay every frame: skipping frames makes them stutter
const QORDER = ['auto', 'high', 'medium', 'low'];
let qName = localStorage.getItem('kth-quality'); if (!QUALITY[qName]) qName = 'auto';
let Q = QUALITY[qName], pressure = 0, renderScale = Math.min(devicePixelRatio, Q.pr[1]);
function setupQuality() {
  Q = { ...QUALITY[qName], ...(qName === 'auto' ? PRESSURE[pressure] : {}) };
  post.setSamples(Q.samples); post.opts.ao = Q.ao; post.opts.bloom = Q.bloom;
  if (sun.shadow.mapSize.x !== Q.shadow) { sun.shadow.mapSize.set(Q.shadow, Q.shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  shadowR = Q.shadowR; Object.assign(sun.shadow.camera, { left: -shadowR, right: shadowR, top: shadowR, bottom: -shadowR }); sun.shadow.camera.updateProjectionMatrix();
  renderScale = Math.min(Math.max(renderScale, Q.pr[0]), Q.pr[1], devicePixelRatio); resize();
  const el = document.getElementById('quality'); if (el) el.textContent = 'quality: ' + qName + (qName === 'auto' && pressure ? ' -' + pressure : '') + '  (G)';
}
function applyQuality(name) {
  qName = name; pressure = 0; localStorage.setItem('kth-quality', name);
  renderScale = Math.min(devicePixelRatio, QUALITY[name].pr[1]); setupQuality();
}
const cycleQuality = () => applyQuality(QORDER[(QORDER.indexOf(qName) + 1) % QORDER.length]);
// ---------------- world ----------------
const world = { colliders: [], named: [], walls: [] };
// camY: pass the camera height to test for the camera (it looks over low walls and roofs, and ignores `low` colliders)
function blocked(x, z, r = 0, camY) {
  const camera = camY !== undefined;
  for (const c of world.colliders) {
    if (camera && (c.low || (c.top !== undefined && camY > c.top + 2))) continue;
    if (x < c.minx - r || x > c.maxx + r || z < c.minz - r || z > c.maxz + r) continue;
    if (pointInPoly(x, z, c.poly)) return true;
    if (camera && (pointInPoly(x + r, z, c.poly) || pointInPoly(x - r, z, c.poly) || pointInPoly(x, z + r, c.poly) || pointInPoly(x, z - r, c.poly))) return true;
  }
  if (camera) return false;
  const cb = world.carBoxes; // parked cars: oriented boxes (x, z, cos, sin)
  if (cb) for (let i = 0; i < cb.length; i += 4) {
    const dx = x - cb[i], dz = z - cb[i + 1]; if (dx * dx + dz * dz > 25) continue;
    const lx = cb[i + 2] * dx - cb[i + 3] * dz, lz = cb[i + 3] * dx + cb[i + 2] * dz;
    if (Math.abs(lx) < 0.95 + r && Math.abs(lz) < 2.3 + r) return true;
  }
  return false;
}
const loadingEl = document.getElementById('loading');
let sayN = 0; const SAY_TOTAL = 12;
const say = (m) => { TT.setProgress(Math.min(.97, ++sayN / SAY_TOTAL), m); return new Promise(r => setTimeout(r, 0)); };

// ---------------- player (placeholder until people.js) ----------------
const player = new THREE.Group();
const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });
const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 0.35), mat(0x2a4a8a)); body.position.y = 1.15;
const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), mat(0xf0c8a0)); head.position.y = 1.85;
const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.25), mat(0x30343c)); legL.position.set(-0.15, 0.35, 0); const legR = legL.clone(); legR.position.x = 0.15;
[body, head, legL, legR].forEach(m => { m.castShadow = true; player.add(m); }); scene.add(player);

setupReport(state);

// ---------------- input ----------------
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'KeyT') state.hour = (state.hour + 3) % 24;
  if (e.code === 'KeyB') state.biking = !state.biking;
  if (e.code === 'Space' && !e.repeat && (state.vy === 0 && state.y <= heightAt(state.x, state.z) + 0.05 || state.coyote > 0)) { state.vy = 6.6; state.coyote = 0; state.grounded = false; }
});
addEventListener('keyup', e => keys[e.code] = false);
let dragging = false;
canvas.addEventListener('pointerdown', () => dragging = true); addEventListener('pointerup', () => dragging = false);
addEventListener('pointermove', e => { if (!dragging) return; state.camYaw -= e.movementX * 0.005; state.camPitch = Math.min(1.25, Math.max(-1.0, state.camPitch + e.movementY * 0.004)); });

// ---------------- minimap ----------------
const mini = document.getElementById('mini'), mctx = mini.getContext('2d'); let miniDraw = null;
function buildMinimap(osm) {
  // The whole map is painted once into an offscreen canvas; each frame only blits it rotated (was: re-stroking every
  // OSM way every frame, several ms of CPU).
  const S = 1.5, items = osm.elements.filter(e => e.geometry && e.tags).map(e => ({ t: e.tags, pts: e.geometry.map(p => proj(p.lat, p.lon)) }));
  const x0 = AREA.x0 - 200, z0 = AREA.z0 - 200, x1 = AREA.x1 + 200, z1 = AREA.z1 + 200; // the walkable area + margin (~2.6k x 1.9k px)
  const R = 1;
  const off = document.createElement('canvas'); off.width = Math.ceil((x1 - x0) * S * R); off.height = Math.ceil((z1 - z0) * S * R);
  const o = off.getContext('2d'); o.fillStyle = '#8f8c82'; o.fillRect(0, 0, off.width, off.height);
  o.scale(S * R, S * R); o.translate(-x0, -z0);
  for (const { t, pts } of items) {
    o.beginPath(); pts.forEach(([x, z], i) => i ? o.lineTo(x, z) : o.moveTo(x, z));
    if (t.building) { o.closePath(); o.fillStyle = (t.name || '').startsWith('KTH') ? '#b5523a' : '#d7c8a6'; o.fill(); }
    else if (t.highway) { const p = /footway|path|steps|pedestrian|cycleway/.test(t.highway); o.strokeStyle = p ? '#efe6d0' : '#ffffff'; o.lineWidth = p ? 1 : 4; o.stroke(); }
    else if (t.natural === 'water') { o.closePath(); o.fillStyle = '#4d7f9c'; o.fill(); }
    else if (t.leisure || t.landuse === 'grass' || t.natural === 'wood') { o.closePath(); o.fillStyle = '#678f4c'; o.fill(); }
  }
  let lx = 1e9, lz = 1e9, lyaw = 1e9;
  miniDraw = (px, pz, yaw) => {
    if (Math.abs(px - lx) < 0.15 && Math.abs(pz - lz) < 0.15 && Math.abs(yaw - lyaw) < 0.003) return;
    lx = px; lz = pz; lyaw = yaw;
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.clearRect(0, 0, 300, 300); mctx.save(); mctx.beginPath(); mctx.arc(150, 150, 150, 0, 7); mctx.clip();
    mctx.fillStyle = '#8f8c82'; mctx.fillRect(0, 0, 300, 300);
    mctx.translate(150, 150); mctx.rotate(yaw); mctx.scale(1 / R, 1 / R); mctx.translate(-(px - x0) * S * R, -(pz - z0) * S * R);
    mctx.drawImage(off, 0, 0);
    mctx.restore(); mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.arc(150, 150, 5, 0, 7); mctx.fill();
  };
}

// ---------------- loop ----------------
const placeEl = document.getElementById('place'), clockEl = document.getElementById('clock');
let last = performance.now(), started = false, ready = false, tAnim = 0;
const hooks = []; // modules register per-frame updates here
window.__hooks = hooks;

let idleTick = 0; const camState = { t: 1 };
function frame() {
  // a background (unfocused) window renders at half rate so a second copy / other tabs stay responsive
  if (ready && !document.hasFocus() && (++idleTick & 1)) { requestAnimationFrame(frame); return; }
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (ready) {
    tAnim += dt;
    if (started) {
      const run = keys.ShiftLeft || keys.ShiftRight, speed = state.biking ? 8.5 : run ? 6.2 : 3.0;
      const fx = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0), sx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
      state.moving = !!(fx || sx);
      if (state.moving) {
        const l = Math.hypot(fx, sx), a = fx / l, b = sx / l, fwdX = -Math.sin(state.camYaw), fwdZ = -Math.cos(state.camYaw), rtX = -fwdZ, rtZ = fwdX;
        const mx = (fwdX * a + rtX * b) * speed * dt, mz = (fwdZ * a + rtZ * b) * speed * dt, stuck = blocked(state.x, state.z, 0);
        const sub = Math.max(1, Math.ceil(Math.hypot(mx, mz) / 0.25)); // sub-step so thin fences/walls can't be tunnelled at bike speed
        if (!stuck && sub > 1) { for (let i = 0; i < sub; i++) { if (!blocked(state.x + mx / sub, state.z, 0.4)) state.x += mx / sub; if (!blocked(state.x, state.z + mz / sub, 0.4)) state.z += mz / sub; } } else {
        if (stuck || !blocked(state.x + mx, state.z, 0.4)) state.x += mx;
        if (stuck || !blocked(state.x, state.z + mz, 0.4)) state.z += mz; }
        const ty = Math.atan2(mx, mz); let d = ty - state.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); state.yaw += d * Math.min(1, dt * 12);
      }
      state.speed = state.moving ? speed : 0;
      // vertical: ground-snapping while walking over slopes/steps (no hovering downhill), snappier gravity, coyote time for jumps
      const g = heightAt(state.x, state.z);
      if (state.grounded && state.vy <= 0 && state.y - g < 0.45 && state.y - g > -1.2) { state.y += (g - state.y) * Math.min(1, dt * (g > state.y ? 16 : 40)); if (Math.abs(g - state.y) < 0.002) state.y = g; state.vy = 0; state.coyote = 0.12; }
      else {
        state.vy -= (state.vy < 0 ? 26 : 20) * dt; state.y += state.vy * dt; state.coyote = Math.max(0, (state.coyote || 0) - dt);
        if (state.y <= g) { state.y = g; if (state.vy < -9) state.vy = 0; state.vy = 0; state.grounded = true; } else state.grounded = false;
      }
      if (state.auto) state.hour = (state.hour + dt * 0.012) % 24;
    }
    player.position.set(state.x, state.y, state.z); player.rotation.y = state.yaw;
    // pitch >= 0 orbits the camera above the player; pitch < 0 keeps the camera behind the player and tilts the view UP (to see tall facades, crests, towers)
    const d = 4.4, cp = Math.max(0, state.camPitch), up = Math.max(0, -state.camPitch);
    camera.position.set(state.x + Math.sin(state.camYaw) * d * Math.cos(cp), state.y + 1.55 + Math.sin(cp) * d, state.z + Math.cos(state.camYaw) * d * Math.cos(cp));
    // keep the camera out of walls: walk the whole line from the player outwards (checking only the far end let it pass
    // through buildings), pull in at once, ease back out slowly
    { const px = state.x, pz = state.z, head = state.y + 1.55, dx = camera.position.x - px, dz = camera.position.z - pz, dy = camera.position.y - head;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.15)); let tt = 1;
      for (let i = 1; i <= n; i++) { const t = i / n; if (blocked(px + dx * t, pz + dz * t, 0.4, head + dy * t)) { tt = (i - 1) / n; break; } }
      camState.t = tt < camState.t ? tt : camState.t + (tt - camState.t) * Math.min(1, dt * 4);
      const t = camState.t, len = Math.hypot(dx, dz) * t, near = 1 - smooth(0.4, 2.2, len);
      camera.position.set(px + dx * t, head + dy * t + near * 0.25, pz + dz * t);
      camState.near = near;   // squeezed against a wall: look ahead over the player, never straight down
      player.visible = len > 0.7; }
    const ahead = (camState.near || 0) * 4;
    camera.lookAt(state.x - Math.sin(state.camYaw) * ahead, state.y + 1.45 + d * Math.tan(up * 1.2), state.z - Math.cos(state.camYaw) * ahead);
    if (window.__kth && window.__kth.camOv) { const o = window.__kth.camOv; camera.position.set(o[0], o[1], o[2]); camera.lookAt(o[3], o[4], o[5]); }   // debug/screenshot camera
    sky.mesh.position.copy(camera.position); stars.position.copy(camera.position); far.position.x = camera.position.x; far.position.z = camera.position.z;
    applySky(state.hour);
    for (const h of hooks) h(dt, tAnim, state);
    let best = null, bd = 60; for (const n of world.named) { const dd = Math.hypot(n.x - state.x, n.z - state.z); if (dd < bd) { bd = dd; best = n; } }
    const pt = best ? best.name : 'KTH Campus'; if (placeEl.textContent !== pt) placeEl.textContent = pt;
    const ct = `${String(Math.floor(state.hour)).padStart(2, '0')}:${String(Math.floor((state.hour % 1) * 60)).padStart(2, '0')}`; if (clockEl.textContent !== ct) clockEl.textContent = ct;
    if (miniDraw) miniDraw(state.x, state.z, state.camYaw + Math.PI);
    renderFrame();
    adaptResolution(now);
    if (fpsOn) { fpsAcc += now - (fpsT || now); fpsT = now; if (++fpsN >= 20) { fpsEl.textContent = `${(1000 * fpsN / fpsAcc).toFixed(0)} fps · ${perf.calls} draws · ${(perf.tris / 1e6).toFixed(1)}M tris · scale ${renderScale.toFixed(2)}`; fpsAcc = 0; fpsN = 0; } }
  }
  requestAnimationFrame(frame);
}
const perf = { cpu: 0, calls: 0, tris: 0, scale: 1 }; renderer.info.autoReset = false; renderer.shadowMap.autoUpdate = false;
let frameNo = 0, forceShadow = true;
function renderFrame() {
  // shadow map: static geometry stays exact when an update is skipped (map and its matrix are from the same frame), only
  // moving things' shadows refresh at the lower rate.
  renderer.shadowMap.needsUpdate = (++frameNo % Q.shadowEvery) === 0 || forceShadow; forceShadow = false;
  renderer.info.reset(); const t0 = performance.now(); post.render(); perf.cpu = performance.now() - t0;
  perf.calls = renderer.info.render.calls; perf.tris = renderer.info.render.triangles; perf.scale = renderScale;
}
// dynamic resolution: keep the frame rate between ~42 and ~55 fps without constant resizing by moving the render scale
// within the quality preset's range. Decisions are made over ~1 s windows; going up is cautious (needs sustained headroom).
let scaleLocked = false; const lockScale = (s) => { scaleLocked = s != null; if (s != null) { renderScale = s; resize(); } };
let drT0 = 0, drN = 0, drSum = 0, drLast = 0, drUpBlock = 0, drHead = 0, drPressBlock = 0;
function adaptResolution(now) {
  if (!started || document.hidden || scaleLocked || !document.hasFocus()) { drLast = now; return; }
  const dt = now - drLast; drLast = now; if (dt <= 0 || dt > 250) return;
  drSum += dt; drN++;
  if (now - drT0 < 1000) return;
  const avg = drSum / drN; drT0 = now; drSum = 0; drN = 0;
  const [lo, hi] = [Q.pr[0], Math.min(Q.pr[1], devicePixelRatio)];
  let ns = renderScale;
  if (avg > 24) {
    if (renderScale <= lo + 0.01 && qName === 'auto' && pressure < PRESSURE.length - 1 && now > drPressBlock) { pressure++; drPressBlock = now + 2500; drUpBlock = now + 6000; drHead = 0; setupQuality(); return; }
    ns = Math.max(lo, renderScale * Math.sqrt(Math.max(0.55, 22 / avg)));
  } else if (avg < 18.5 && now > drUpBlock) {
    if (renderScale >= hi - 0.01 && qName === 'auto' && pressure > 0) { if (++drHead >= 6) { pressure--; drHead = 0; drUpBlock = now + 8000; setupQuality(); } return; }
    ns = Math.min(hi, renderScale + 0.1); drUpBlock = now + 2500;
  }
  if (Math.abs(ns - renderScale) > 0.04) { if (ns < renderScale) drUpBlock = now + 6000; renderScale = ns; resize(); }
}
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(renderScale); renderer.setSize(w, h, false);
  const b = renderer.getDrawingBufferSize(new THREE.Vector2()); post.setSize(b.x, b.y); stars.material.size = Math.max(1.5, 2.4 * renderScale); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); setupQuality();
const fpsEl = document.getElementById('fps'); let fpsOn = false, fpsAcc = 0, fpsN = 0, fpsT = 0;
document.getElementById('quality').addEventListener('click', cycleQuality);
addEventListener('keydown', e => { if (e.code === 'KeyF') { fpsOn = !fpsOn; fpsEl.style.display = fpsOn ? 'block' : 'none'; } });
addEventListener('keydown', e => { if (e.code === 'KeyG') cycleQuality(); });

// ---------------- boot ----------------
(async () => {
  await say('loading terrain…'); await loadTerrain();
  const osm = await (await fetch('/osm.json')).json(); const osm2 = await (await fetch('/osm2.json')).json();
  const detail = new THREE.CanvasTexture(noiseCanvas(256, 11)); detail.wrapS = detail.wrapT = THREE.RepeatWrapping; detail.colorSpace = THREE.NoColorSpace;
  await say('the city around…'); try { await (await import('./far.js')).buildFar(scene, detail, hooks); } catch (e) { console.warn('far', e); }
  await say('raising buildings…'); Object.assign(world, await buildBuildings(scene, osm));
  await say('painting ground…'); buildTerrain(scene, osm, detail, world);
  { let gT = 0; hooks.push((dt, t) => { waterUniforms.uTime.value = t; if ((gT -= dt) <= 0) { gT = 0.25; updateGroundCulling(camera.position); } }); }
  window.__kth = { LT, RU, sky, ground: (await import('./terrain.js')).ground, state, world, scene, camera, renderer, osm, osm2, heightAt, blocked, hooks, perf, post, renderFrame, applyQuality, lockScale, quality: () => ({ qName, pressure, renderScale, Q }) };
  await say('loading models…'); const models = await loadModels();
  try { const props = await import('./props.js'); await say('planting trees…'); await props.buildProps(scene, osm, osm2, world, hooks, models); } catch (e) { console.warn('props', e); }
  try { buildCars(scene, osm, world, models, hooks); buildLandmarks(scene, world, models, hooks); } catch (e) { console.warn('cars/landmarks', e); }
  try { const ppl = await import('./people.js'); await say('adding people…'); await ppl.buildPeople(scene, osm, world, state, player, hooks); } catch (e) { console.warn('people', e); }
  commitGround(); try { buildGrassField(scene, hooks, (await import('./props.js')).windU); } catch (e) { console.warn('grass', e); }
  buildMinimap(osm); setupMap(osm, world, state, blocked, AREA);
  // spawn on the plaza in front of KTH Entré and the copper KTH A, looking north
  const start = { x: 221, z: 56 }; let found = !blocked(start.x, start.z, 1.5);
  if (found) { state.x = start.x; state.z = start.z; }
  for (let r = 3; r < 60 && !found; r += 3) for (let k = 0; k < 24 && !found; k++) { const x = start.x + Math.cos(k / 24 * 6.2832) * r, z = start.z + Math.sin(k / 24 * 6.2832) * r; if (!blocked(x, z, 1.5)) { state.x = x; state.z = z; found = true; } }
  // spawn right outside the Tekniska högskolan (T) station doors, facing the station (falls back to the Entré plaza)
  { const t = (world.pois || []).find(p => p.kind === 'metro' && !p.hidden && p.spot);
    if (t && !blocked(t.spot[0], t.spot[1], 0.5)) { state.x = t.spot[0]; state.z = t.spot[1]; state.yaw = t.face; state.camYaw = t.face + Math.PI; state.y = heightAt(state.x, state.z); }
    else { state.y = heightAt(state.x, state.z); state.camYaw = 0; state.yaw = Math.PI; } }
  try { await W.applyWinter({ scene, camera, renderer, hooks, state, heightAt, blocked, models, world, ground: (await import('./terrain.js')).ground, windowMaterials }); } catch (e) { console.warn('winter', e); }
  lastEnvHour = -99; applySky(state.hour);
  // compile every material up front (parallel where the driver supports it) instead of stalling the first frames
  await say('compiling shaders…'); try { await renderer.compileAsync(scene, camera); } catch (e) { console.warn('compileAsync', e); }
  separateCoplanar(scene);
  ready = true; await say(`${world.named.length} named buildings`);
  TT.setReady();
})();
document.getElementById('play').onclick = () => { started = true; TT.hideTitle(); try { track('play'); } catch (e) {} };
requestAnimationFrame(frame);
