import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Lean post pipeline (replaces EffectComposer + UnrealBloom + OutputPass + grade ShaderPass):
//   scene -> MSAA half-float RT (+ resolved depth)
//   AO   : half-res depth-only SAO (8 taps) + depth-aware blur            [optional]
//   bloom: 1/4-res soft-threshold prefilter, 1/8 + 1/16 down, tent upsample  [optional]
//   final: AO * scene + bloom -> exposure -> Neutral tonemap -> sRGB -> grade/vignette, straight to the canvas.
// Everything is one fullscreen draw per step; nothing runs at full resolution except the scene and the final pass.

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const mk = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: frag, uniforms, defines, depthTest: false, depthWrite: false });
const rtOpts = (type = THREE.HalfFloatType) => ({ type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });

const AO_FRAG = `#include <packing>
uniform sampler2D tDepth; uniform vec2 res; uniform float near, far, radius, power, p00, p11, fadeNear, fadeFar, bias;
varying vec2 vUv;
float vz(vec2 uv){ return perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far); }
vec3 vpos(vec2 uv, float z){ return vec3((uv * 2.0 - 1.0) * vec2(1.0 / p00, 1.0 / p11) * -z, z); }
void main(){
  float d = texture2D(tDepth, vUv).x; if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  float z = perspectiveDepthToViewZ(d, near, far); if (-z > fadeFar) { gl_FragColor = vec4(1.0); return; }
  vec3 P = vpos(vUv, z); vec2 px = 1.0 / res;
  vec3 Pr = vpos(vUv + vec2(px.x, 0.0), vz(vUv + vec2(px.x, 0.0))), Pl = vpos(vUv - vec2(px.x, 0.0), vz(vUv - vec2(px.x, 0.0)));
  vec3 Pu = vpos(vUv + vec2(0.0, px.y), vz(vUv + vec2(0.0, px.y))), Pd = vpos(vUv - vec2(0.0, px.y), vz(vUv - vec2(0.0, px.y)));
  vec3 dx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl, dy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
  vec3 N = normalize(cross(dx, dy));
  float rs = clamp(radius * p11 * 0.5 / -z, 3.0 * px.y, 0.12);         // screen-space radius (uv units)
  float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float fi = (float(i) + 0.5) / 8.0, a = ang + fi * 13.0;            // ~2 turns spiral
    vec2 o = vec2(cos(a), sin(a) * res.x / res.y) * rs * fi;
    vec2 su = vUv + o; vec3 S = vpos(su, vz(su)); vec3 v = S - P;
    float vv = dot(v, v), vn = dot(v, N);
    occ += max(0.0, vn * inversesqrt(vv + 1e-4) - bias) * max(0.0, 1.0 - vv / (radius * radius * 4.0));   // angle-biased: robust to normal noise on flat ground
  }
  float ao = max(0.0, 1.0 - power * occ / 8.0);
  ao = mix(ao, 1.0, smoothstep(fadeNear, fadeFar, -z));
  gl_FragColor = vec4(ao, 0.0, 0.0, 1.0);
}`;

const BLUR_FRAG = `#include <packing>
uniform sampler2D tAO, tDepth; uniform vec2 res; uniform float near, far; varying vec2 vUv;
void main(){
  float z0 = perspectiveDepthToViewZ(texture2D(tDepth, vUv).x, near, far), s = 0.0, w = 0.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 uv = vUv + vec2(float(i), float(j)) / res;
    float z = perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
    float k = 1.0 / (1.0 + abs(z - z0) * 8.0 / max(1.0, -z0 * 0.05));
    s += texture2D(tAO, uv).r * k; w += k;
  }
  gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0);
}`;

const PRE_FRAG = `uniform sampler2D tIn; uniform vec2 texel; uniform float threshold; varying vec2 vUv;
void main(){
  vec3 c = (texture2D(tIn, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(tIn, vUv + texel * vec2(1.0, -1.0)).rgb
          + texture2D(tIn, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(tIn, vUv + texel * vec2(1.0, 1.0)).rgb) * 0.25;
  float l = max(c.r, max(c.g, c.b)), k = threshold * 0.5;
  float soft = clamp(l - threshold + k, 0.0, 2.0 * k); soft = soft * soft / (4.0 * k + 1e-4);
  c *= max(soft, l - threshold) / max(l, 1e-4);
  gl_FragColor = vec4(min(c, vec3(40.0)), 1.0);
}`;
const DOWN_FRAG = `uniform sampler2D tIn; uniform vec2 texel; varying vec2 vUv;
void main(){ gl_FragColor = vec4((texture2D(tIn, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(tIn, vUv + texel * vec2(1.0, -1.0)).rgb
  + texture2D(tIn, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(tIn, vUv + texel * vec2(1.0, 1.0)).rgb) * 0.25, 1.0); }`;
const UP_FRAG = `uniform sampler2D tIn, tBase; uniform vec2 texel; varying vec2 vUv;
void main(){ vec3 c = texture2D(tIn, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(tIn, vUv + texel * vec2(1.0, -1.0)).rgb
  + texture2D(tIn, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(tIn, vUv + texel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(texture2D(tBase, vUv).rgb + c * 0.25, 1.0); }`;

const FINAL_FRAG = `precision highp float;
uniform sampler2D tScene, tBloom, tAO, tDepth; uniform float bloomStrength, useBloom, useAO, sat, con, warm, vig;
uniform float uTone, uToneK; uniform mat4 uInvProj, uCamWorld; uniform vec3 uCamPos, uFogCol, uSunDir, uSunCol; uniform vec4 uFog;
varying vec2 vUv;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
void main(){
  vec4 c = texture2D(tScene, vUv);
  if (useAO > 0.5) { float ao = texture2D(tAO, vUv).r; if (useAO > 1.5) { gl_FragColor = vec4(vec3(ao), 1.0); return; } c.rgb *= ao; }
  if (uFog.w > 0.0) {
    // height fog (analytic exponential density, thicker towards the water / low ground) + sun in-scatter: the air glows
    // sun-coloured when looking towards the sun, so buildings against a low sun get a soft halo
    float d = texture2D(tDepth, vUv).x; bool sky = d >= 0.99999;
    vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); vp /= vp.w;
    vec3 rd = (uCamWorld * vec4(vp.xyz, 1.0)).xyz - uCamPos; float dist = length(rd); rd /= max(dist, 1e-4);
    if (sky) dist = 4000.0;
    float ry = rd.y * dist * uFog.y, y0 = uCamPos.y - uFog.z;
    float od = uFog.x * exp(-uFog.y * y0) * (abs(ry) > 1e-4 ? (1.0 - exp(-ry)) / ry : 1.0) * dist;
    float fa = (1.0 - exp(-od)) * (sky ? 0.35 : 1.0);
    float mu = max(dot(rd, uSunDir), 0.0);
    vec3 fc = uFogCol + uSunCol * (0.06 * pow(mu, 6.0) + 0.12 * pow(mu, 40.0));
    c.rgb = mix(c.rgb, fc, fa * uFog.w);
    if (!sky) c.rgb += uSunCol * 0.05 * pow(mu, 18.0) * (1.0 - exp(-dist * 0.004)) * uFog.w;
  }
  if (useBloom > 0.5) c.rgb += texture2D(tBloom, vUv).rgb * bloomStrength;
  c.rgb = uTone > 0.5 ? ACESFilmicToneMapping(c.rgb * uToneK) : NeutralToneMapping(c.rgb);   // ACES kept only for A/B tests (see NOTES_realism)
  c = sRGBTransferOETF(c);
  float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  c.rgb = mix(vec3(l), c.rgb, sat); c.rgb = (c.rgb - 0.5) * con + 0.5; c.r += warm * l; c.b -= warm * 0.7 * l;
  vec2 d = vUv - 0.5; c.rgb *= 1.0 - vig * smoothstep(0.35, 0.95, length(d) * 1.25);
  gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), 1.0);
}`;

export function createPost(renderer, scene, camera) {
  const opts = { samples: 4, bloom: true, ao: true, bloomStrength: 0.16, threshold: 1.8, aoRadius: 1.35, aoPower: 3.6, aoBias: 0.25 };
  const depthTex = new THREE.DepthTexture(4, 4); depthTex.type = THREE.FloatType; // 32F: 24-bit depth bands on flat ground at near 0.3 / far 6000
  const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: opts.samples, depthTexture: depthTex });
  const aoRT = new THREE.WebGLRenderTarget(4, 4, rtOpts(THREE.UnsignedByteType)), aoBlurRT = new THREE.WebGLRenderTarget(4, 4, rtOpts(THREE.UnsignedByteType));
  const bl = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(4, 4, rtOpts())), up = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, rtOpts()));

  const aoMat = mk(AO_FRAG, { tDepth: { value: depthTex }, res: { value: new THREE.Vector2() }, near: { value: 0 }, far: { value: 0 }, radius: { value: opts.aoRadius }, power: { value: opts.aoPower }, p00: { value: 1 }, p11: { value: 1 }, fadeNear: { value: 70 }, fadeFar: { value: 140 }, bias: { value: 0.12 } });
  const blurMat = mk(BLUR_FRAG, { tAO: { value: aoRT.texture }, tDepth: { value: depthTex }, res: { value: new THREE.Vector2() }, near: { value: 0 }, far: { value: 0 } });
  const preMat = mk(PRE_FRAG, { tIn: { value: sceneRT.texture }, texel: { value: new THREE.Vector2() }, threshold: { value: opts.threshold } });
  const downMat = mk(DOWN_FRAG, { tIn: { value: null }, texel: { value: new THREE.Vector2() } });
  const upMat = mk(UP_FRAG, { tIn: { value: null }, tBase: { value: null }, texel: { value: new THREE.Vector2() } });
  const finalMat = new THREE.RawShaderMaterial({
    vertexShader: 'precision highp float; attribute vec3 position; attribute vec2 uv; varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: FINAL_FRAG, defines: { NEUTRAL_TONE_MAPPING: '', SRGB_TRANSFER: '' }, depthTest: false, depthWrite: false,
    uniforms: { tScene: { value: sceneRT.texture }, tBloom: { value: up[1].texture }, tAO: { value: aoBlurRT.texture }, toneMappingExposure: { value: 1 }, bloomStrength: { value: opts.bloomStrength },
      useBloom: { value: 1 }, useAO: { value: 1 }, sat: { value: 1.16 }, con: { value: 1.07 }, warm: { value: 0.03 }, vig: { value: 0.28 },
      uTone: { value: 0 }, uToneK: { value: 1 }, tDepth: { value: depthTex }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
      uFogCol: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
      uFog: { value: new THREE.Vector4(0.00025, 1 / 30, -12, 1) } } });   // x density at height z, y 1/falloff (1/m), w on
  const quad = new FullScreenQuad(null);
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); quad.render(renderer); };
  let W = 4, H = 4;

  function setSize(w, h) {
    W = Math.max(4, Math.round(w)); H = Math.max(4, Math.round(h));
    sceneRT.setSize(W, H);
    const hw = Math.max(2, W >> 1), hh = Math.max(2, H >> 1);
    aoRT.setSize(hw, hh); aoBlurRT.setSize(hw, hh);
    aoMat.uniforms.res.value.set(hw, hh); blurMat.uniforms.res.value.set(hw, hh);
    bl[0].setSize(Math.max(2, W >> 2), Math.max(2, H >> 2)); bl[1].setSize(Math.max(2, W >> 3), Math.max(2, H >> 3)); bl[2].setSize(Math.max(2, W >> 4), Math.max(2, H >> 4));
    up[0].setSize(Math.max(2, W >> 3), Math.max(2, H >> 3)); up[1].setSize(Math.max(2, W >> 2), Math.max(2, H >> 2));
  }
  function setSamples(n) { if (sceneRT.samples !== n) { sceneRT.samples = n; sceneRT.dispose(); } opts.samples = n; }

  function render() {
    renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
    const ao = opts.ao, bloom = opts.bloom;
    if (ao) {
      const u = aoMat.uniforms, pm = camera.projectionMatrix.elements;
      u.near.value = blurMat.uniforms.near.value = camera.near; u.far.value = blurMat.uniforms.far.value = camera.far;
      u.p00.value = pm[0]; u.p11.value = pm[5]; u.radius.value = opts.aoRadius; u.power.value = opts.aoPower; u.bias.value = opts.aoBias;
      pass(aoMat, aoRT); pass(blurMat, aoBlurRT);
    }
    if (bloom) {
      preMat.uniforms.texel.value.set(1 / W, 1 / H); preMat.uniforms.threshold.value = opts.threshold; pass(preMat, bl[0]);
      downMat.uniforms.tIn.value = bl[0].texture; downMat.uniforms.texel.value.set(1 / bl[0].width, 1 / bl[0].height); pass(downMat, bl[1]);
      downMat.uniforms.tIn.value = bl[1].texture; downMat.uniforms.texel.value.set(1 / bl[1].width, 1 / bl[1].height); pass(downMat, bl[2]);
      upMat.uniforms.tIn.value = bl[2].texture; upMat.uniforms.tBase.value = bl[1].texture; upMat.uniforms.texel.value.set(0.5 / bl[2].width, 0.5 / bl[2].height); pass(upMat, up[0]);
      upMat.uniforms.tIn.value = up[0].texture; upMat.uniforms.tBase.value = bl[0].texture; upMat.uniforms.texel.value.set(0.5 / up[0].width, 0.5 / up[0].height); pass(upMat, up[1]);
    }
    const f = finalMat.uniforms; f.toneMappingExposure.value = renderer.toneMappingExposure;
    f.uInvProj.value.copy(camera.projectionMatrixInverse); f.uCamWorld.value.copy(camera.matrixWorld); f.uCamPos.value.setFromMatrixPosition(camera.matrixWorld); f.useAO.value = ao ? (opts.debugAO ? 2 : 1) : 0; f.useBloom.value = bloom ? 1 : 0; f.bloomStrength.value = opts.bloomStrength * 0.6;
    pass(finalMat, null);
  }
  return { render, setSize, setSamples, opts, uniforms: finalMat.uniforms, sceneRT };
}
