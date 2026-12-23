import * as THREE from 'three';

// Stylised sky dome: art-directed gradient (deep blue zenith -> pale haze at the horizon), sun glow + disc, and soft
// drifting clouds from a tiling noise texture (projected on a plane overhead, lit from the sun side). One draw.
// The same material renders into the PMREM environment (clouds included), so ambient light follows the sky colours.
const VS = `varying vec3 vDir; void main(){ vDir = (modelMatrix * vec4(position, 0.0)).xyz; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const FS = `uniform vec3 uSun, uZen, uHor, uHaze, uGround, uSunCol, uCloudLit, uCloudShade; uniform float uTime, uCover, uCloudAmt, uDisc;
uniform sampler2D tNoise; varying vec3 vDir;
float n2(vec2 p){ return texture2D(tNoise, p).r; }
float fbm(vec2 p){ return n2(p) * 0.5 + n2(p * 2.03 + 0.31) * 0.27 + n2(p * 4.11 + 0.73) * 0.15 + n2(p * 8.3 + 0.17) * 0.08; }
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  float t = clamp(h, 0.0, 1.0);
  vec3 col = mix(uHor, uZen, pow(smoothstep(0.0, 1.0, t), 0.62));
  col = mix(col, uHaze, exp(-max(h, 0.0) * 14.0) * 0.85);
  if (h < 0.0) col = mix(uHaze, uGround, smoothstep(0.0, -0.12, h));
  float mu = max(dot(d, uSun), 0.0);
  col += uSunCol * (pow(mu, 5.0) * 0.22 + pow(mu, 48.0) * 0.5 + pow(mu, 900.0) * 2.0);
  col += uSunCol * uDisc * smoothstep(0.99955, 0.99975, mu) * 18.0;
  if (h > 0.0 && uCloudAmt > 0.0) {
    vec2 uv = d.xz / (h + 0.1) * 0.13 + vec2(uTime * 0.0016, uTime * 0.0006);
    float n = fbm(uv);
    float c = smoothstep(uCover, uCover + 0.22, n);
    float nb = fbm(uv + uSun.xz * 0.025);
    float lit = clamp(0.62 + (n - nb) * 5.0, 0.0, 1.0);
    vec3 cc = mix(uCloudShade, uCloudLit, lit) + uSunCol * pow(mu, 8.0) * 0.35 * (1.0 - c);
    c *= smoothstep(0.015, 0.2, h) * uCloudAmt;
    col = mix(col, cc, c * 0.92);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky(noiseTex) {
  const U = {
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() },
    uTime: { value: 0 }, uCover: { value: 0.56 }, uCloudAmt: { value: 1 }, uDisc: { value: 1 }, tNoise: { value: noiseTex },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: U, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const geo = new THREE.SphereGeometry(1, 48, 24);
  const mesh = new THREE.Mesh(geo, mat); mesh.scale.setScalar(5000); mesh.frustumCulled = false; mesh.renderOrder = -10;
  // environment copy: same sky, desaturated, so diffuse ambient (and therefore shade) is airy grey-cyan, not navy
  const EU = { ...U }; for (const k of ['uZen', 'uHor', 'uHaze', 'uGround', 'uSunCol', 'uCloudLit', 'uCloudShade']) EU[k] = { value: new THREE.Color() };
  EU.uCloudAmt = { value: 0.6 }; EU.uDisc = { value: 0 };
  const envMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: EU, side: THREE.BackSide, depthWrite: false, fog: false });
  const envMesh = new THREE.Mesh(geo, envMat); envMesh.scale.setScalar(100);
  return { mesh, envMesh, U, EU, mat };
}

// colour keys by sun elevation (degrees). Values are linear, pre-exposure (scene exposure ~0.42 by day).
const K = [
  // el,   zenith,              horizon,             haze,                sun colour,          cloud lit,          cloud shade
  [-14, [0.004, 0.006, 0.018], [0.012, 0.016, 0.035], [0.016, 0.02, 0.04], [0.0, 0.0, 0.0], [0.02, 0.025, 0.04], [0.01, 0.012, 0.022]],
  [-6, [0.02, 0.03, 0.09], [0.12, 0.09, 0.16], [0.25, 0.14, 0.14], [0.4, 0.12, 0.05], [0.3, 0.16, 0.16], [0.07, 0.06, 0.1]],
  [-1, [0.05, 0.1, 0.3], [0.5, 0.32, 0.3], [1.1, 0.55, 0.3], [1.4, 0.5, 0.18], [1.3, 0.6, 0.4], [0.25, 0.2, 0.3]],
  [4, [0.06, 0.2, 0.62], [0.55, 0.6, 0.75], [1.4, 0.95, 0.65], [1.6, 0.85, 0.45], [1.9, 1.3, 0.95], [0.5, 0.48, 0.6]],
  [14, [0.035, 0.27, 1.05], [0.5, 0.86, 1.4], [0.95, 1.2, 1.5], [1.4, 1.15, 0.85], [2.3, 2.2, 2.15], [0.95, 1.05, 1.25]],
  [40, [0.03, 0.3, 1.25], [0.45, 0.9, 1.6], [0.9, 1.25, 1.65], [1.3, 1.2, 1.0], [2.5, 2.45, 2.4], [1.05, 1.15, 1.35]],
];
const _a = new THREE.Color(), _b = new THREE.Color();
function lerpKey(el, idx, out) {
  if (el <= K[0][0]) return out.setRGB(...K[0][idx]);
  for (let i = 0; i < K.length - 1; i++) {
    const [e0] = K[i], [e1] = K[i + 1];
    if (el <= e1) { const t = (el - e0) / (e1 - e0), s = t * t * (3 - 2 * t); _a.setRGB(...K[i][idx]); _b.setRGB(...K[i + 1][idx]); return out.copy(_a).lerp(_b, s); }
  }
  return out.setRGB(...K[K.length - 1][idx]);
}
export function updateSky(sky, dir, el, time) {
  const U = sky.U;
  U.uSun.value.copy(dir); U.uTime.value = time;
  lerpKey(el, 1, U.uZen.value); lerpKey(el, 2, U.uHor.value); lerpKey(el, 3, U.uHaze.value); lerpKey(el, 4, U.uSunCol.value);
  lerpKey(el, 5, U.uCloudLit.value); lerpKey(el, 6, U.uCloudShade.value);
  U.uGround.value.copy(U.uHaze.value).multiply(_a.setRGB(0.55, 0.55, 0.5));
  U.uDisc.value = el > -2 ? 1 : 0;
  const E = sky.EU;
  for (const k of ['uZen', 'uHor', 'uHaze', 'uGround', 'uSunCol', 'uCloudLit', 'uCloudShade']) { const c = U[k].value, l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15; E[k].value.setRGB(l + (c.r - l) * 0.26, l + (c.g - l) * 0.26, l + (c.b - l) * 0.26); }
  E.uGround.value.setRGB(E.uHaze.value.g * 0.5, E.uHaze.value.g * 0.46, E.uHaze.value.g * 0.36);
  return U.uHaze.value;
}
