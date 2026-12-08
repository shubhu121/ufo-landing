(function () {
'use strict';
const __raf = function () {};
const __now = function () { return 0; };
// ============================================================================
//  ARRIVAL — a UFO landing sequence in a daytime forest clearing
//  Three.js r187 · one file · no textures, no assets, no post-processing
//  Everything you see is geometry, lights, materials and GLSL.
// ============================================================================

// ---------------------------------------------------------------------------
//  Core — parameters, deterministic random, renderer, camera, controls
// ---------------------------------------------------------------------------
const T_BOOT = __now();
const Q = new URLSearchParams(location.search);
const SHOT = true;                                      // headless capture: render on demand
const FIXED_T = Q.has('t') ? parseFloat(Q.get('t')) : null;      // freeze the film at t seconds
const SHADOW_SIZE = Q.has('shadow') ? parseInt(Q.get('shadow'), 10) : 1024;
const CAM_OVERRIDE = Q.get('cam');                               // "x,y,z,tx,ty,tz" inspection camera

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
let rnd = mulberry32(0x5eed1e55);
const rr = (a, b) => a + (b - a) * rnd();

// value noise used on the JS side for terrain and placement
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash2(ix, iz), hash2(ix + 1, iz), ux), lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), ux), uz);
}
function fbm2(x, z, oct = 3) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise2(x * f, z * f); f *= 2.03; a *= 0.5; }
  return s;
}

// --- scene axes on the ground plane (x,z) -----------------------------------
const CAM_XZ = new THREE.Vector2(7, 9);
const CAM_DIST = CAM_XZ.length();                       // 11.4
const AX_N = CAM_XZ.clone().normalize();                // origin -> camera
const AX_F = AX_N.clone().negate();                     // the way the camera looks
const AX_R = new THREE.Vector2(-AX_F.y, AX_F.x);        // screen right
const PHI_SUN = -28 * Math.PI / 180;                    // sun azimuth, measured from AX_F towards screen left
const SUN_H = AX_F.clone().multiplyScalar(Math.cos(PHI_SUN)).addScaledVector(AX_R, Math.sin(PHI_SUN)).normalize();
const SUN_ELEV = 44 * Math.PI / 180;
const SUN_DIR = new THREE.Vector3(SUN_H.x * Math.cos(SUN_ELEV), Math.sin(SUN_ELEV), SUN_H.y * Math.cos(SUN_ELEV));
const ringAngle = (x, z) => Math.atan2(x * AX_R.x + z * AX_R.y, x * AX_F.x + z * AX_F.y);   // 0 = far side, + = screen right

// --- renderer ---------------------------------------------------------------
const canvas = document.getElementById('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: /[?&]aa=1/.test(location.search), powerPreference: 'high-performance', preserveDrawingBuffer: SHOT });
} catch (err) {
  document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;inset:0;margin:auto;height:2em;text-align:center;font:16px system-ui;color:#334">This scene needs a browser with WebGL 2.</p>');
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;                 // refreshed on demand from the sequence (see update)

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfe0ee);
scene.fog = new THREE.FogExp2(0xcfe0ee, 0.0135);

const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 3000);
camera.position.set(7, 5, 9);
const controls = new THREE.OrbitControls(camera, canvas);
controls.target.set(0, 1.4, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.minDistance = 5;
controls.maxDistance = 38;
controls.minPolarAngle = 0.25;
controls.maxPolarAngle = Math.PI * 0.5 - 0.04;
controls.update();
if (CAM_OVERRIDE) {
  const v = CAM_OVERRIDE.split(',').map(Number);
  camera.position.set(v[0], v[1], v[2]);
  controls.target.set(v[3], v[4], v[5]);
  controls.update();
}

// uniforms shared by every animated shader
const U = {
  uTime: { value: 0 },
  uSunDir: { value: SUN_DIR.clone() },
  uSunColor: { value: new THREE.Color(0xfff0d6) },
  uPhase: { value: 0 },       // shader clock: full speed in descent, calmer once landed
  uProx: { value: 0 },        // 0 = craft high above, 1 = on the ground
  uPush: { value: 0 },        // downwash on the grass
  uGlow: { value: 1 },        // brightness of the craft's cyan accents
  uBeam: { value: 1 },        // beam strength
};

// ---------------------------------------------------------------------------
//  Sky, image-based light, sun, fill and the cyan practical
// ---------------------------------------------------------------------------
const GLSL_NOISE = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 2; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
`;

const SKY = {
  zenith: new THREE.Color(0x2f73c8),
  mid: new THREE.Color(0x78b2e8),
  horizon: new THREE.Color(0xdcebf5),
};

// visible sky: gradient, sun halo, a few high cirrus wisps
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(1800, 48, 24),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uZenith: { value: SKY.zenith }, uMid: { value: SKY.mid }, uHorizon: { value: SKY.horizon },
      uSunDir: U.uSunDir, uSunColor: U.uSunColor, uTime: U.uTime,
    },
    vertexShader: `
      varying vec3 vDir;
      void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uZenith, uMid, uHorizon, uSunDir, uSunColor;
      uniform float uTime;
      varying vec3 vDir;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.17, h));
        col = mix(col, uZenith, smoothstep(0.10, 0.8, h));
        float s = max(dot(d, uSunDir), 0.0);
        col += uSunColor * (pow(s, 6.0) * 0.14 + pow(s, 48.0) * 0.28 + pow(s, 1400.0) * 9.0);
        // thin cirrus, stretched along the wind
        vec2 cp = d.xz / (d.y + 0.25) * 1.5;
        float c = fbm(cp * vec2(0.9, 2.8) + vec2(uTime * 0.003, 0.0));
        float wisps = smoothstep(0.50, 0.82, c) * smoothstep(0.015, 0.16, d.y) * 0.55;
        col = mix(col, vec3(1.0), wisps);
        col = mix(col, uHorizon * 0.97, smoothstep(0.0, -0.06, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
sky.renderOrder = -10;
sky.frustumCulled = false;
scene.add(sky);

// Environment for reflections and ambient: the same sky over a forest-coloured ground,
// baked once into a prefiltered cube (PMREM). This is what makes the metal read as metal.
{
  const envScene = new THREE.Scene();
  const envMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: SKY.zenith }, uMid: { value: SKY.mid }, uHorizon: { value: SKY.horizon },
      uSunDir: U.uSunDir, uSunColor: U.uSunColor,
    },
    vertexShader: `
      varying vec3 vDir;
      void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uZenith, uMid, uHorizon, uSunDir, uSunColor;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 skyc = mix(uHorizon, uMid, smoothstep(0.0, 0.17, h));
        skyc = mix(skyc, uZenith, smoothstep(0.10, 0.8, h));
        float s = max(dot(d, uSunDir), 0.0);
        skyc += uSunColor * (pow(s, 8.0) * 0.35 + pow(s, 90.0) * 2.2 + pow(s, 700.0) * 26.0);
        vec3 forest = vec3(0.030, 0.060, 0.024);
        vec3 ground = vec3(0.085, 0.080, 0.040);
        vec3 below = mix(forest, ground, smoothstep(-0.10, -0.45, h));
        vec3 col = mix(below, skyc, smoothstep(-0.02, 0.05, h));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), envMat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.035).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();
  envMat.dispose();
}

// --- lights -----------------------------------------------------------------
const sun = new THREE.DirectionalLight(0xfff0d6, 3.3);          // the key: strong daylight
sun.position.copy(SUN_DIR).multiplyScalar(70);
sun.target.position.set(0, 2, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
sun.shadow.camera.left = -27; sun.shadow.camera.right = 27;
sun.shadow.camera.top = 27; sun.shadow.camera.bottom = -27;
sun.shadow.camera.near = 12; sun.shadow.camera.far = 135;
sun.shadow.bias = -0.00035;
sun.shadow.normalBias = 0.035;
sun.shadow.radius = 2.2;
scene.add(sun, sun.target);

const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x54452f, 1.25);   // sky / ground bounce fill
scene.add(hemi);

const cyanLight = new THREE.PointLight(0x4fe3ff, 0, 16, 1.6);        // energy practical under the craft
scene.add(cyanLight);

// ---------------------------------------------------------------------------
//  Terrain — a very large ground plane with a flat clearing at its centre
// ---------------------------------------------------------------------------
function groundH(x, z) {
  const r = Math.hypot(x, z);
  const phi = ringAngle(x, z);
  const n1 = fbm2(x * 0.11 + 31.7, z * 0.11 - 12.3, 3);
  const n2 = fbm2(x * 0.45 + 7.1, z * 0.45 + 3.3, 2);
  const edgeR = 5.9 + (n2 - 0.5) * 1.3;                       // irregular clearing edge
  const e = smoothstep(edgeR, edgeR + 5.5, r);                // 0 in the clearing -> 1 under the trees
  let h = e * (0.75 + (n1 - 0.5) * 1.7) + smoothstep(edgeR, edgeR + 1.2, r) * 0.12;
  // the land falls away into a wooded valley on the sun side
  const valley = smoothstep(0.40, 0.80, Math.cos(phi - PHI_SUN)) * smoothstep(11.0, 30.0, r);
  h -= valley * 6.5;
  // distant hills close the horizon
  const hill = smoothstep(55, 150, r) * (0.55 + 0.9 * fbm2(x * 0.013 + 3.1, z * 0.013 + 8.7, 3));
  h += hill * lerp(9.0, 3.6, smoothstep(0.2, 0.8, Math.cos(phi - PHI_SUN)));
  // shallow dish where the craft will settle
  h -= 0.04 * (1 - smoothstep(2.4, 3.6, r));
  return h;
}

const GLSL_COLOR = (hex) => { const c = new THREE.Color(hex); return 'vec3(' + c.r.toFixed(4) + ',' + c.g.toFixed(4) + ',' + c.b.toFixed(4) + ')'; };

const groundMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
groundMat.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vWNrm = normalize(mat3(modelMatrix) * objectNormal);`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vWPos;
      varying vec3 vWNrm;
      uniform vec2 uAxN, uAxR;
      float gRough;
      ${GLSL_NOISE}
      // concentric grooves pressed into the landing zone
      float grooves(vec2 p, float r, float aa) {
        float g = 1.0 - smoothstep(0.022, 0.022 + aa, abs(r - 1.05));
        g = max(g, 1.0 - smoothstep(0.018, 0.018 + aa, abs(r - 2.0)));
        g = max(g, 1.0 - smoothstep(0.022, 0.022 + aa, abs(r - 2.95)));
        g = max(g, 1.0 - smoothstep(0.018, 0.018 + aa, abs(r - 3.9)));
        float s = fract(atan(p.y, p.x) / 6.2831853 * 3.0 + r * 0.115);
        float sp = min(s, 1.0 - s) * 2.0944 * r;
        g = max(g, (1.0 - smoothstep(0.014, 0.014 + aa, sp)) * smoothstep(1.1, 1.5, r) * (1.0 - smoothstep(4.2, 4.9, r)) * 0.85);
        return g;
      }
      float microH(vec2 p) { return vnoise(p * 6.0) * 0.020; }
      vec3 groundAlbedo(vec3 P, out float rough) {
        vec2 p = P.xz;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float nA = fbm(p * 0.33);
        float nB = fbm(p * 1.6 + 5.2);
        float nC = vnoise(p * 8.0);
        float nD = vnoise(p * 33.0);
        float edgeR = 5.9 + (nB - 0.5) * 1.3;
        float clear = 1.0 - smoothstep(edgeR - 0.5, edgeR + 1.1, r);
        float wob = (nB - 0.5) * 0.45;
        float core = 1.0 - smoothstep(2.25 + wob * 1.6, 3.05 + wob * 1.6, r);   // packed earth
        // a worn trail leads in from the camera side
        float along = dot(p, uAxN), side = dot(p, uAxR);
        float trail = (1.0 - smoothstep(0.30, 1.25, abs(side + sin(along * 0.45) * 0.35 - 0.2)))
                    * smoothstep(5.0, 7.2, along) * (1.0 - smoothstep(15.0, 24.0, along));
        // forest floor: soil, leaf litter, moss
        vec3 soil = mix(${GLSL_COLOR(0x4a3826)}, ${GLSL_COLOR(0x6e563a)}, nB);
        vec3 litter = mix(${GLSL_COLOR(0x7a5526)}, ${GLSL_COLOR(0x96763a)}, nC);
        vec3 moss = mix(${GLSL_COLOR(0x35591f)}, ${GLSL_COLOR(0x5a8230)}, nB);
        vec3 forest = mix(soil, litter, smoothstep(0.35, 0.75, vnoise(p * 4.5)) * 0.6);
        forest = mix(forest, moss, smoothstep(0.44, 0.62, nA) * 0.8);
        // clearing turf, paler where the grass lies pressed in a spiral
        vec3 turf = mix(${GLSL_COLOR(0x2c5219)}, ${GLSL_COLOR(0x4a7a28)}, nB * 0.65 + nC * 0.35);
        float sw = 0.5 + 0.5 * sin(ang * 3.0 + r * 2.3);
        float pressed = smoothstep(2.9, 3.4, r) * (1.0 - smoothstep(4.5, 5.3, r));
        turf = mix(turf, ${GLSL_COLOR(0x93a85a)}, pressed * (0.30 + 0.35 * sw));
        // landing mark: pale packed earth with dark damp grooves
        vec3 earth = mix(${GLSL_COLOR(0x5a4a35)}, ${GLSL_COLOR(0x7d6a4d)}, nB * 0.6 + nC * 0.4);
        earth = mix(earth, turf * 0.9, smoothstep(0.50, 0.66, nA) * 0.6);          // moss and grass creeping back in
        float g = grooves(p, r, fwidth(r) * 1.2);
        earth = mix(earth, ${GLSL_COLOR(0x33291d)}, g * 0.8);
        turf = mix(turf, turf * 0.55, g * 0.6);
        vec3 col = mix(forest, turf, clear);
        col = mix(col, earth, core);
        col = mix(col, mix(soil, earth, 0.45) * 1.08, trail * 0.85 * (1.0 - core));
        col *= 0.84 + 0.30 * nD;
        col = mix(col, vec3(0.030, 0.058, 0.024) * (0.7 + 0.6 * nB), smoothstep(17.0, 38.0, r) * 0.88);   // distant forest floor
        rough = mix(0.97, 0.84, core);
        return col;
      }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = groundAlbedo(vWPos, gRough);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>');
  shader.uniforms.uAxN = { value: AX_N };
  shader.uniforms.uAxR = { value: AX_R };
};
groundMat.customProgramCacheKey = () => 'ground';

// polar grid: dense in the clearing, coarse out to the horizon
const groundMesh = (() => {
  const radii = [];
  for (let r = 0; r <= 6.6; r += 0.15) radii.push(r);
  while (radii[radii.length - 1] < 1400) radii.push(radii[radii.length - 1] * 1.045);
  const SEG = 224;
  const pos = new Float32Array(radii.length * SEG * 3), nor = new Float32Array(radii.length * SEG * 3);
  let k = 0;
  for (let i = 0; i < radii.length; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = j / SEG * TAU, x = Math.cos(a) * radii[i], z = Math.sin(a) * radii[i];
      const e = 0.08;
      const nx = groundH(x - e, z) - groundH(x + e, z), nz = groundH(x, z - e) - groundH(x, z + e);
      const l = Math.hypot(nx, 2 * e, nz);
      pos[k] = x; pos[k + 1] = groundH(x, z); pos[k + 2] = z;
      nor[k] = nx / l; nor[k + 1] = 2 * e / l; nor[k + 2] = nz / l;
      k += 3;
    }
  }
  const idx = [];
  for (let i = 0; i < radii.length - 1; i++) for (let j = 0; j < SEG; j++) {
    const a = i * SEG + j, b = i * SEG + (j + 1) % SEG, c = a + SEG, d = b + SEG;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, groundMat);
  m.receiveShadow = true;
  m.frustumCulled = false;
  scene.add(m);
  return m;
})();

// ---------------------------------------------------------------------------
//  Clearing energy — filaments of cyan light running in the pressed grooves
// ---------------------------------------------------------------------------
// flat polar disc with enough rings to follow the shallow dish in the middle of the clearing
function polarDisc(radii, seg) {
  const pos = [0, 0, 0], idx = [];
  for (let i = 1; i < radii.length; i++) for (let j = 0; j < seg; j++) { const a = j / seg * TAU; pos.push(Math.cos(a) * radii[i], 0, Math.sin(a) * radii[i]); }
  for (let j = 0; j < seg; j++) idx.push(0, 1 + (j + 1) % seg, 1 + j);
  for (let i = 1; i < radii.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = 1 + (i - 1) * seg + j, b = 1 + (i - 1) * seg + (j + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
const clearing = new THREE.Mesh(
  polarDisc([0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.6, 2.8, 3.0, 3.2, 3.4, 3.6, 4.0, 4.4, 4.75], 96),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uPhase: U.uPhase, uProx: U.uProx, uBeam: U.uBeam },
    vertexShader: `
      varying vec2 vP;
      void main(){
        vP = position.xz;
        vec3 p = position;                                  // the same dish as groundH(), plus 2 cm to clear the pressed grass
        p.y = -0.04 * (1.0 - smoothstep(2.4, 3.6, length(position.xz))) + 0.022;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uPhase, uProx, uBeam;
      varying vec2 vP;
      const float TAU = 6.2831853;
      float lineAA(float d, float w, float aa) { return 1.0 - smoothstep(w, w + aa, d); }
      void main(){
        float r = length(vP);
        float a = atan(vP.y, vP.x);
        float aa = fwidth(r) * 1.3 + 1e-4;
        float t = uPhase;
        float k = 1.0;                                         // the filaments sit exactly in the pressed grooves
        // rings
        float rings = lineAA(abs(r - 3.9 * k), 0.011, aa) * 0.8
                    + lineAA(abs(r - 2.95 * k), 0.014, aa) * 0.9
                    + lineAA(abs(r - 2.0 * k), 0.010, aa) * 0.40
                    + lineAA(abs(r - 1.05 * k), 0.011, aa) * 0.55;
        float halo = exp(-abs(r - 3.9 * k) * 16.0) * 0.10 + exp(-abs(r - 2.95 * k) * 14.0) * 0.14 + exp(-abs(r - 1.05 * k) * 14.0) * 0.09;
        // three spiral field lines with pulses running outward along them
        float s = fract(a / TAU * 3.0 + r * 0.115);
        float sp = min(s, 1.0 - s) * 2.0944 * r;
        float spiral = lineAA(sp, 0.009, aa) * smoothstep(1.1, 1.5, r) * (1.0 - smoothstep(4.2, 4.9, r));
        spiral *= 0.55 + 0.45 * sin(r * 5.0 - t * 2.4);
        // graduated ticks between the two outer rings
        float band = smoothstep(3.02 * k, 3.06 * k, r) * (1.0 - smoothstep(3.78 * k, 3.82 * k, r));
        float fine = lineAA(abs(fract(a / TAU * 72.0) - 0.5) * (TAU / 72.0) * r, 0.005, aa)
                   * smoothstep(3.42 * k, 3.46 * k, r) * (1.0 - smoothstep(3.74 * k, 3.78 * k, r));
        float major = lineAA(abs(fract(a / TAU * 12.0) - 0.5) * (TAU / 12.0) * r, 0.008, aa) * band;
        // a slow scanning sweep
        float sweep = pow(max(0.0, cos(a - t * 0.55)), 40.0) * smoothstep(0.3, 1.2, r) * (1.0 - smoothstep(3.7, 4.2, r)) * 0.30;
        // two wave trains crossing: a quiet interference lattice near the centre
        float w1 = sin(r * 11.0 - t * 2.6);
        float w2 = sin(length(vP - vec2(1.25, -0.7)) * 11.0 - t * 2.1);
        float inter = smoothstep(0.55, 1.0, w1 * w2) * smoothstep(0.2, 0.9, r) * (1.0 - smoothstep(2.4, 3.0, r)) * 0.12;
        // pool of light under the craft
        float pool = exp(-r * r / 2.6) * (0.25 + 0.75 * uProx) * 0.14 * uBeam;
        float edge = 1.0 - smoothstep(4.3, 4.7, r);
        float lines = (rings + spiral * 0.6 + fine * 0.28 + major * 0.55) * mix(0.38, 1.0, uProx);
        float glow = (halo + sweep + inter) * mix(0.2, 1.0, uProx) + pool;
        vec3 cyan = vec3(0.12, 0.78, 1.0);
        vec3 col = cyan * (lines * 1.15 + glow * 0.8) * edge;
        float under = clamp(rings + spiral * 0.7 + major * 0.6, 0.0, 1.0) * 0.5 * mix(0.5, 1.0, uProx) * edge;    // dark channel under the filaments
        gl_FragColor = vec4(col, under);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
clearing.renderOrder = 2;
scene.add(clearing);

// ---------------------------------------------------------------------------
//  Forest — procedural trees, shrubs, ferns and flowers (geometry only)
// ---------------------------------------------------------------------------
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const PAL = {
  barkSpruce: lin(0x4a3526), barkDark: lin(0x2c2018), barkOak: lin(0x5c4b3b), barkOakDark: lin(0x372c22),
  birch: lin(0xd9d3c5), birchMark: lin(0x2e2a26),
  spruceDark: lin(0x17331f), spruceMid: lin(0x2a5631), spruceTip: lin(0x4c8743),
  oakDark: lin(0x2c5520), oakMid: lin(0x4c872d), oakLight: lin(0x84b444),
  birchDark: lin(0x5a872b), birchLight: lin(0xa8cb55),
  shrubDark: lin(0x2f531d), shrubLight: lin(0x6c9837),
  fern: lin(0x3f7a2c), fernLight: lin(0x86b84a),
};

// Accumulates vertices with: position, normal, colour and aFol = (leafMask, swayWeight, phase)
class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; this.auto = []; this.i = []; this.count = 0; }
  vert(x, y, z, nx, ny, nz, col, leaf = 0, sway = 0, phase = 0, auto = false) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]);
    this.f.push(leaf, sway, phase); this.auto.push(auto);
    return this.count++;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  addGeo(geo, matrix, colorFn, folFn, auto = true) {
    const pos = geo.attributes.position, nor = geo.attributes.normal, index = geo.index, base = this.count;
    const v = new THREE.Vector3(), nn = new THREE.Vector3();
    const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i); if (matrix) v.applyMatrix4(matrix);
      if (nor) nn.fromBufferAttribute(nor, i); else nn.set(0, 1, 0);
      if (nm) nn.applyMatrix3(nm).normalize();
      const col = colorFn(v, nn), f = folFn ? folFn(v, nn) : [0, 0, 0];
      this.vert(v.x, v.y, v.z, nn.x, nn.y, nn.z, col, f[0], f[1], f[2], auto);
    }
    if (index) for (let i = 0; i < index.count; i++) this.i.push(base + index.getX(i));
    else for (let i = 0; i < pos.count; i++) this.i.push(base + i);
  }
  finish() {
    // area-weighted normals for everything flagged auto (boughs, blobs)
    const acc = new Float32Array(this.count * 3);
    for (let t = 0; t < this.i.length; t += 3) {
      const a = this.i[t] * 3, b = this.i[t + 1] * 3, c = this.i[t + 2] * 3;
      const ux = this.p[b] - this.p[a], uy = this.p[b + 1] - this.p[a + 1], uz = this.p[b + 2] - this.p[a + 2];
      const vx = this.p[c] - this.p[a], vy = this.p[c + 1] - this.p[a + 1], vz = this.p[c + 2] - this.p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { acc[k] += nx; acc[k + 1] += ny; acc[k + 2] += nz; }
    }
    for (let v = 0; v < this.count; v++) {
      if (!this.auto[v]) continue;
      const l = Math.hypot(acc[v * 3], acc[v * 3 + 1], acc[v * 3 + 2]) || 1;
      this.n[v * 3] = acc[v * 3] / l; this.n[v * 3 + 1] = acc[v * 3 + 1] / l; this.n[v * 3 + 2] = acc[v * 3 + 2] / l;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aFol', new THREE.Float32BufferAttribute(this.f, 3));
    g.setIndex(this.i);
    return g;
  }
}

// tube with a varying radius along a polyline (trunks, limbs, roots)
function taperedTube(pts, radii, seg = 8) {
  const pos = [], nor = [], idx = [], n = pts.length;
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), prev = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    T.copy(pts[Math.min(i + 1, n - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
    if (i === 0) { const ref = Math.abs(T.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1); N.crossVectors(T, ref).normalize(); }
    else { N.copy(prev).addScaledVector(T, -prev.dot(T)).normalize(); }
    B.crossVectors(T, N).normalize(); prev.copy(N);
    for (let j = 0; j <= seg; j++) {
      const a = j / seg * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const nx = N.x * ca + B.x * sa, ny = N.y * ca + B.y * sa, nz = N.z * ca + B.z * sa;
      pos.push(pts[i].x + nx * radii[i], pts[i].y + ny * radii[i], pts[i].z + nz * radii[i]);
      nor.push(nx, ny, nz);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// one drooping tier of a conifer: a cone whose skirt alternates between long bough tips and short gaps
function addSkirt(g, rng, cx, cz, yTop, rTop, rBot, droop, segs, colTop, colMid, colTip, sway) {
  const rr2 = (a, b) => a + (b - a) * rng();
  const ring = [];
  for (let k = 0; k < 4; k++) {
    const ids = [];
    for (let j = 0; j < segs; j++) {
      const a = j / segs * TAU, c = Math.cos(a), s = Math.sin(a);
      let rad, y, col;
      if (k === 0) { rad = rTop; y = yTop; col = colTop; }
      else if (k === 1) { rad = rBot * 0.5; y = yTop - droop * 0.26; col = colMid; }
      else if (k === 2) {
        const tip = j % 2 === 0;
        rad = rBot * (tip ? rr2(0.94, 1.10) : rr2(0.55, 0.68));
        y = yTop - droop * (tip ? rr2(0.92, 1.12) : rr2(0.50, 0.66));
        col = tip ? colTip : mix3(colMid, colTip, 0.35);
      } else { rad = rBot * 0.2; y = yTop - droop * 0.4; col = colTop; }
      ids.push(g.vert(cx + c * rad, y, cz + s * rad, 0, 1, 0, col, 1, sway + rr2(0, 0.06), rng() * TAU, true));
    }
    ring.push(ids);
  }
  for (let k = 0; k < 3; k++) for (let j = 0; j < segs; j++) {
    const a = ring[k][j], b = ring[k][(j + 1) % segs], c = ring[k + 1][j], d = ring[k + 1][(j + 1) % segs];
    g.tri(a, b, c); g.tri(b, d, c);
  }
}

// a cloud of leaf blades around a centre, plus a dark core so the crown is not see-through
function addLeafCloud(g, rng, c, rx, ry, rz, count, leafSize, colDark, colLight, o = {}) {
  const rr2 = (a, b) => a + (b - a) * rng();
  for (let i = 0; i < count; i++) {
    let dx = rng() * 2 - 1, dy = rng() * 2 - 1, dz = rng() * 2 - 1;
    let l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    if (o.up) dy = lerp(dy, Math.abs(dy), o.up);
    const sh = o.shell ? rr2(0.70, 1.04) : Math.cbrt(rng());
    const px = c.x + dx * rx * sh, py = c.y + dy * ry * sh, pz = c.z + dz * rz * sh;
    // leaf frame: n = blade normal, u/v = blade axes
    let nx = dx + rr2(-0.45, 0.45), ny = dy + rr2(-0.45, 0.45) + (o.droop ? -0.5 : 0.25), nz = dz + rr2(-0.45, 0.45);
    l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    let ux = ny * 0.2 - nz * 0.3, uy = nz * 0.9 - nx * 0.2, uz = nx * 0.3 - ny * 0.9;      // n x a fixed vector
    if (rng() < 0.5) { ux = -ux; uy = -uy; uz = -uz; }
    l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    const size = leafSize * rr2(0.75, 1.25);
    const k = clamp(0.22 + 0.55 * (dy * 0.5 + 0.5) + rr2(-0.3, 0.3), 0, 1);
    const col = mix3(colDark, colLight, k);
    // shading normal leans towards the crown's outward direction: soft, volumetric lighting
    let sx = dx * 0.8 + nx * 0.45, sy = dy * 0.8 + ny * 0.45, sz = dz * 0.8 + nz * 0.45;
    l = Math.hypot(sx, sy, sz) || 1; sx /= l; sy /= l; sz /= l;
    const sw = (o.sway || 0) + rr2(0.05, 0.18), ph = rng() * TAU;
    const A = g.vert(px - ux * size, py - uy * size, pz - uz * size, sx, sy, sz, col, 1, sw, ph);
    const B = g.vert(px + vx * size * 0.62, py + vy * size * 0.62, pz + vz * size * 0.62, sx, sy, sz, col, 1, sw, ph);
    const C = g.vert(px + ux * size, py + uy * size, pz + uz * size, sx, sy, sz, col, 1, sw, ph);
    const D = g.vert(px - vx * size * 0.5, py - vy * size * 0.5, pz - vz * size * 0.5, sx, sy, sz, col, 1, sw, ph);
    g.tri(A, C, B); g.tri(A, D, C);
  }
  if (o.core !== false) {
    const core = new THREE.IcosahedronGeometry(1, o.coreDetail || 2);
    core.deleteAttribute('uv'); core.deleteAttribute('normal');
    const merged = THREE.mergeVertices(core);
    const p = merged.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = 0.66 * (1 + 0.22 * (vnoise2(x * 2.3 + c.y, z * 2.3 + y * 1.7) - 0.5));
      p.setXYZ(i, c.x + x * rx * d, c.y + y * ry * d, c.z + z * rz * d);
    }
    g.addGeo(merged, null, () => scale3(colDark, 0.55), () => [1, (o.sway || 0) + 0.08, 0], true);
  }
}

function buildSpruce(seed, H, R, tiers, detail = 1) {
  const g = new GeoBuilder(), rng = mulberry32(seed);
  const rr2 = (a, b) => a + (b - a) * rng();
  const lx = rr2(-0.35, 0.35), lz = rr2(-0.35, 0.35);
  const pts = [], rad = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    pts.push(new THREE.Vector3(lx * t * t, H * 0.98 * t, lz * t * t));
    rad.push(lerp(H * 0.024 + 0.05, 0.02, Math.pow(t, 0.8)) * (i === 0 ? 1.6 : 1));
  }
  const barkFn = (p) => scale3(mix3(PAL.barkSpruce, PAL.barkDark, vnoise2(p.y * 2.3 + seed, p.x * 5 + p.z * 5)), 0.85 + 0.3 * vnoise2(p.y * 9, p.x * 3));
  g.addGeo(taperedTube(pts, rad, detail < 1 ? 5 : 8), null, barkFn, (p) => [0, (p.y / H) ** 2 * 0.5, 0], false);
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const yTop = H * lerp(0.25, 1.0, Math.pow(t, 0.9));
    const radB = R * lerp(1.0, 0.13, Math.pow(t, 0.82)) * rr2(0.92, 1.08);
    const droop = radB * lerp(0.60, 1.05, t) + 0.08;
    const segs = Math.max(4, Math.round(lerp(18, 8, t) * detail * 0.7)) * 2;
    const cx = lx * (yTop / H) ** 2, cz = lz * (yTop / H) ** 2;
    const tip = mix3(PAL.spruceMid, PAL.spruceTip, 0.35 + 0.65 * t);
    const sw = (yTop / H) ** 2 * 0.5 + 0.06;
    addSkirt(g, rng, cx, cz, yTop, radB * 0.10, radB, droop, segs, PAL.spruceDark, PAL.spruceMid, tip, sw);
    if (i < tiers - 2) addSkirt(g, rng, cx, cz, yTop + droop * 0.42, radB * 0.08, radB * 0.72, droop * 0.8, segs, PAL.spruceDark, mix3(PAL.spruceDark, PAL.spruceMid, 0.7), mix3(tip, PAL.spruceTip, 0.5), sw + 0.05);
  }
  const leader = new THREE.ConeGeometry(0.10, 0.7, 6); leader.translate(lx, H + 0.2, lz);
  g.addGeo(leader, null, () => mix3(PAL.spruceMid, PAL.spruceTip, 0.8), () => [1, 0.6, 0], true);
  return g.finish();
}

function buildBroadleaf(seed, H, crownR, o = {}) {
  const g = new GeoBuilder(), rng = mulberry32(seed);
  const rr2 = (a, b) => a + (b - a) * rng();
  const trunkH = H * (o.trunkFrac || 0.5), lx = rr2(-0.5, 0.5), lz = rr2(-0.5, 0.5);
  const pts = [], rad = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    pts.push(new THREE.Vector3(lx * t * t + Math.sin(t * 3.0 + seed) * 0.12, trunkH * t, lz * t * t));
    rad.push(lerp(H * 0.034, H * 0.018, t) * (i === 0 ? 1.7 : i === 1 ? 1.15 : 1));
  }
  const barkFn = (p) => scale3(mix3(PAL.barkOak, PAL.barkOakDark, vnoise2(p.y * 1.7 + seed, p.x * 4 + p.z * 4)), 0.85 + 0.3 * vnoise2(p.y * 8 + 3, p.x * 3));
  const swayFn = (p) => [0, (p.y / H) ** 2 * 0.5, 0];
  g.addGeo(taperedTube(pts, rad, 9), null, barkFn, swayFn, false);
  const top = pts[7];
  const crownC = new THREE.Vector3(top.x + lx * 0.2, trunkH + (H - trunkH) * 0.55, top.z + lz * 0.2);
  const blobs = [{ c: crownC, r: crownR * 0.62 }];
  const nB = o.branches || 6;
  for (let i = 0; i < nB; i++) {
    const az = i / nB * TAU + rr2(-0.35, 0.35), elev = rr2(0.28, 0.8), len = crownR * rr2(0.75, 1.12);
    const base = pts[Math.round(rr2(4, 7))].clone();
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    const bp = [], br = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, q = base.clone().addScaledVector(dir, len * t);
      q.y += Math.sin(t * Math.PI * 0.5) * len * 0.18;
      bp.push(q); br.push(lerp(H * 0.017, 0.03, t));
    }
    g.addGeo(taperedTube(bp, br, 6), null, barkFn, swayFn, false);
    blobs.push({ c: bp[4].clone(), r: crownR * rr2(0.40, 0.52) });
    const az2 = az + (rng() < 0.5 ? -1 : 1) * rr2(0.6, 1.1);
    const dir2 = new THREE.Vector3(Math.cos(az2) * 0.8, 0.45, Math.sin(az2) * 0.8).normalize();
    const mid = bp[2].clone();
    const sp = [mid, mid.clone().addScaledVector(dir2, len * 0.28), mid.clone().addScaledVector(dir2, len * 0.52)];
    g.addGeo(taperedTube(sp, [H * 0.009, 0.045, 0.02], 5), null, barkFn, swayFn, false);
    blobs.push({ c: sp[2].clone(), r: crownR * rr2(0.30, 0.40) });
  }
  for (const b of blobs) {
    const count = Math.round(100 * (b.r / 1.5) ** 2 * (o.density || 1));
    addLeafCloud(g, rng, b.c, b.r, b.r * 0.82, b.r, count, o.leaf || 0.38, PAL.oakDark, PAL.oakLight, { shell: true, up: 0.35, sway: (b.c.y / H) ** 2 * 0.5, coreDetail: 1 });
  }
  return g.finish();
}

function buildBirch(seed, H, crownR) {
  const g = new GeoBuilder(), rng = mulberry32(seed);
  const rr2 = (a, b) => a + (b - a) * rng();
  const lx = rr2(-0.6, 0.6), lz = rr2(-0.6, 0.6);
  const pts = [], rad = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    pts.push(new THREE.Vector3(lx * t * t + Math.sin(t * 4.0 + seed) * 0.10, H * 0.96 * t, lz * t * t));
    rad.push(lerp(0.13, 0.025, Math.pow(t, 0.9)) * (i === 0 ? 1.5 : 1));
  }
  const barkFn = (p) => {
    const band = vnoise2(p.y * 2.6 + seed * 1.3, 0.37);
    const mark = smoothstep(0.66, 0.74, band) * smoothstep(0.0, 0.4, p.y) + (1 - smoothstep(0.0, 0.7, p.y)) * 0.8;
    return scale3(mix3(PAL.birch, PAL.birchMark, clamp(mark, 0, 1)), 0.9 + 0.2 * vnoise2(p.y * 11, 0.5));
  };
  const swayFn = (p) => [0, (p.y / H) ** 2 * 0.5, 0];
  g.addGeo(taperedTube(pts, rad, 8), null, barkFn, swayFn, false);
  for (let i = 0; i < 6; i++) {
    const az = i / 6 * TAU + rr2(-0.4, 0.4), elev = rr2(0.7, 1.15), len = crownR * rr2(0.8, 1.3);
    const base = pts[Math.round(rr2(4, 8))].clone();
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    const bp = [base, base.clone().addScaledVector(dir, len * 0.5), base.clone().addScaledVector(dir, len)];
    g.addGeo(taperedTube(bp, [0.04, 0.025, 0.01], 5), null, barkFn, swayFn, false);
  }
  const c = new THREE.Vector3(lx * 0.5, H * 0.68, lz * 0.5);
  for (let i = 0; i < 7; i++) {
    const t = i / 6, base = pts[Math.round(lerp(4, 9, t))], az = i * 2.4 + rr2(-0.4, 0.4);
    const d = crownR * rr2(0.35, 0.85) * (1 - 0.55 * t), r = crownR * rr2(0.52, 0.74) * (1 - 0.3 * t);
    const cc = new THREE.Vector3(base.x + Math.cos(az) * d, base.y + rr2(0.1, 0.6), base.z + Math.sin(az) * d);
    addLeafCloud(g, rng, cc, r, r * 1.2, r, Math.round(105 * (r / 0.8) ** 2), 0.23, PAL.birchDark, PAL.birchLight, { shell: true, up: 0.25, droop: true, sway: 0.2 + 0.25 * t, core: false });
  }
  addLeafCloud(g, rng, c, crownR * 0.42, H * 0.22, crownR * 0.42, 0, 0.23, PAL.birchDark, PAL.birchLight, { sway: 0.3, coreDetail: 1 });
  return g.finish();
}

function buildShrub(seed, R) {
  const g = new GeoBuilder(), rng = mulberry32(seed);
  const c = new THREE.Vector3(0, R * 0.55, 0);
  addLeafCloud(g, rng, c, R, R * 0.7, R, Math.round(110 * R * R + 40), 0.21, PAL.shrubDark, PAL.shrubLight, { shell: true, up: 0.75, sway: 0.05 });
  for (let i = 0; i < 4; i++) {
    const a = rng() * TAU;
    g.addGeo(taperedTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * R * 0.4, R * 0.4, Math.sin(a) * R * 0.4), new THREE.Vector3(Math.cos(a) * R * 0.7, R * 0.7, Math.sin(a) * R * 0.7)], [0.03, 0.02, 0.008], 5), null, () => PAL.barkOakDark, () => [0, 0.03, 0], false);
  }
  return g.finish();
}

// a rosette of arching, serrated fronds
function buildFern(seed) {
  const g = new GeoBuilder(), rng = mulberry32(seed);
  const n = 7 + Math.floor(rng() * 2);
  for (let f = 0; f < n; f++) {
    const az = f / n * TAU + rng() * 0.5, len = 0.5 + rng() * 0.35, rise = 0.55 + rng() * 0.35;
    const ca = Math.cos(az), sa = Math.sin(az), px = -sa, pz = ca;      // frond direction and its side vector
    const spine = [], side = [];
    const S = 7;
    for (let i = 0; i <= S; i++) {
      const t = i / S;
      const out = len * (t * 0.9 + 0.1 * t * t), up = len * (rise * Math.sin(t * 1.9) * 0.9 - 0.25 * t * t);
      const w = 0.14 * Math.sin(Math.PI * Math.pow(t, 0.7) * 0.92 + 0.12) * (i % 2 === 0 ? 1 : 0.62) + 0.006;
      spine.push([ca * out, up, sa * out]); side.push(w);
    }
    let prev = null;
    for (let i = 0; i <= S; i++) {
      const s = spine[i], w = side[i], col = mix3(PAL.fern, PAL.fernLight, clamp(i / S * 0.9 + (rng() - 0.5) * 0.2, 0, 1));
      const sw = 0.03 + 0.12 * (i / S) ** 2, ph = rng() * TAU;
      const L = g.vert(s[0] + px * w, s[1] - w * 0.25, s[2] + pz * w, ca * 0.3, 1, sa * 0.3, col, 1, sw, ph);
      const C = g.vert(s[0], s[1], s[2], ca * 0.3, 1, sa * 0.3, scale3(col, 0.8), 1, sw, ph);
      const Rr = g.vert(s[0] - px * w, s[1] - w * 0.25, s[2] - pz * w, ca * 0.3, 1, sa * 0.3, col, 1, sw, ph);
      if (prev) { g.tri(prev[0], prev[1], L); g.tri(prev[1], C, L); g.tri(prev[1], prev[2], C); g.tri(prev[2], Rr, C); }
      prev = [L, C, Rr];
    }
  }
  return g.finish();
}

// small wild flower: a thin stem and a flat head of petals
function buildFlower(seed, petal, heart) {
  const g = new GeoBuilder(), rng = mulberry32(seed);
  const h = 0.2 + rng() * 0.12;
  const stem = taperedTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.01, h * 0.6, 0), new THREE.Vector3(0, h, 0)], [0.006, 0.005, 0.004], 4);
  g.addGeo(stem, null, () => PAL.fern, () => [1, 0.12, 0], false);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU, c = Math.cos(a), s = Math.sin(a), w = 0.018;
    const A = g.vert(c * 0.008, h, s * 0.008, 0, 1, 0, heart, 1, 0.12, 0);
    const B = g.vert(c * 0.035 - s * w, h + 0.006, s * 0.035 + c * w, 0, 1, 0, petal, 1, 0.12, 0);
    const C = g.vert(c * 0.062, h + 0.002, s * 0.062, 0, 1, 0, petal, 1, 0.12, 0);
    const D = g.vert(c * 0.035 + s * w, h + 0.006, s * 0.035 - c * w, 0, 1, 0, petal, 1, 0.12, 0);
    g.tri(A, B, C); g.tri(A, C, D);
  }
  return g.finish();
}

// ---------------------------------------------------------------------------
//  Foliage material, tree placement, undergrowth
// ---------------------------------------------------------------------------
// Extra sunlight term for thin leaves and blades: wrapped diffuse plus light
// coming through the leaf when the sun is behind it. The second shadow lookup
// keeps the glow out of the craft's shadow.
const GLSL_SUNLEAF = (wrap, wrapAmt, thru, trans) => `
#if NUM_DIR_LIGHTS > 0
{
  vec3 sunL = directionalLights[ 0 ].direction;
  float sunVis = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    if ( receiveShadow ) sunVis = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
  #endif
  float ndl = dot( normal, sunL );
  float wrap = clamp( ( ndl + ${wrap} ) / ( 1.0 + ${wrap} ), 0.0, 1.0 ) - clamp( ndl, 0.0, 1.0 );
  float back = pow( max( dot( -normalize( vViewPosition ), sunL ), 0.0 ), 1.5 );
  reflectedLight.directDiffuse += directionalLights[ 0 ].color * sunVis * ( wrap * ${wrapAmt} + back * ${thru} * ${trans} ) * RECIPROCAL_PI * diffuseColor.rgb;
}
#endif`;

const foliageMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
foliageMat.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = U.uTime;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aFol;\nuniform float uTime;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
        #else
          float ph = 0.0;
        #endif
        float s1 = sin(uTime * 0.8 + ph) * 0.6 + sin(uTime * 1.6 + ph * 1.7) * 0.4;
      }`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;')
    .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>');
};
foliageMat.customProgramCacheKey = () => 'foliage';

const TREE = {
  spruceA: { geo: buildSpruce(11, 11.0, 2.1, 9), H: 11.0, R: 2.1 },
  spruceB: { geo: buildSpruce(23, 8.6, 2.4, 7), H: 8.6, R: 2.4 },
  spruceYoung: { geo: buildSpruce(37, 3.4, 1.15, 5, 0.5), H: 3.4, R: 1.15 },
  oakA: { geo: buildBroadleaf(41, 10.5, 3.3, { branches: 6 }), H: 10.5, R: 3.3 },
  oakB: { geo: buildBroadleaf(53, 9.2, 2.7, { branches: 5, trunkFrac: 0.56 }), H: 9.2, R: 2.7 },
  birch: { geo: buildBirch(67, 8.0, 1.5), H: 8.0, R: 1.5 },
};

const placed = [];                       // { x, z, R } of everything with a crown, for spacing
function canPlace(x, z, R, gap) {
  for (const p of placed) if (Math.hypot(p.x - x, p.z - z) < (p.R + R) * gap) return false;
  return true;
}
// Trees on the camera's side of the clearing must stay out of the picture entirely
// (only the hand-placed framing trees are allowed to reach into it).
function inSightCone(x, z, R) {
  const dx = x - CAM_XZ.x, dz = z - CAM_XZ.y;
  const fwd = dx * AX_F.x + dz * AX_F.y, side = dx * AX_R.x + dz * AX_R.y, dist = Math.hypot(fwd, side);
  if (dist < R + 2.5) return true;                          // would swallow the camera
  if (fwd < 0.5 || x * AX_N.x + z * AX_N.y < 4.0) return false;   // behind the camera, or beyond the clearing: backdrop
  return Math.abs(Math.atan2(side, fwd)) < 51 * Math.PI / 180 + Math.atan(R / dist);
}
// Low plants may sit in the foreground, but not on the lens or across the middle of the trail.
function lowPlantBlocked(x, z, R, cone = 24, reach = 7.5) {
  const dx = x - CAM_XZ.x, dz = z - CAM_XZ.y;
  const fwd = dx * AX_F.x + dz * AX_F.y, side = dx * AX_R.x + dz * AX_R.y;
  if (Math.hypot(fwd, side) < R + 1.2) return true;
  return fwd > 0 && fwd < reach && Math.abs(Math.atan2(side, fwd)) < cone * Math.PI / 180;
}
// how tall a tree may be here: low on the far side (sky behind the craft, sun into the clearing), tall elsewhere
function heightCap(x, z) {
  const r = Math.hypot(x, z), phi = ringAngle(x, z);
  const view = 4.2 + 9.0 * smoothstep(26 * Math.PI / 180, 58 * Math.PI / 180, Math.abs(phi - 4 * Math.PI / 180));
  const sunW = smoothstep(0.25, 0.55, Math.cos(phi - PHI_SUN));
  return lerp(view, Math.min(view, 0.42 * r + 0.6), sunW);
}

const treeLists = {};
function addTree(type, x, z, s, rot = rnd() * TAU) {
  (treeLists[type] = treeLists[type] || []).push({ x, z, y: groundH(x, z) - 0.08, s, rot, tint: 0.82 + rnd() * 0.3 });
  placed.push({ x, z, R: TREE[type].R * s });
}

// hero trees that frame the picture: a broadleaf on the left edge, a spruce on the right, an oak further left
addTree('oakA', -2.94, 7.94, 1.06);
addTree('spruceA', 8.2, -1.9, 1.12);
addTree('oakB', -6.6, 5.6, 1.05);

for (let ring = 0; ring < 11; ring++) {
  const rad = 7.0 + ring * 1.6 + rr(0, 0.6);
  const n = Math.floor(TAU * rad / 2.25);
  for (let i = 0; i < n; i++) {
    const a = (i + rr(-0.4, 0.4)) / n * TAU, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const hc = heightCap(x, z), pick = rnd();
    let type, s;
    if (hc < 5.6) {
      type = pick < 0.5 ? 'spruceYoung' : 'birch';
      s = type === 'birch' ? clamp(hc / 8 * rr(0.75, 1.0), 0.35, 0.7) : clamp(hc / 3.4 * rr(0.7, 1.05), 0.55, 1.25);
    } else {
      type = pick < 0.40 ? 'spruceA' : pick < 0.64 ? 'spruceB' : pick < 0.88 ? (rnd() < 0.5 ? 'oakA' : 'oakB') : 'birch';
      s = clamp(hc / TREE[type].H * rr(0.8, 1.12), 0.5, 1.3);
    }
    const R = TREE[type].R * s;
    if (Math.hypot(x, z) - R * 0.5 < 6.4) continue;           // the clearing stays open
    if (inSightCone(x, z, R) || !canPlace(x, z, R, 0.6) || rnd() < 0.1) continue;
    addTree(type, x, z, s);
  }
}

const dummy = new THREE.Object3D(), tmpColor = new THREE.Color();
function instanced(geo, mat, list, shadows = true) {
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, i) => {
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(t.rx || 0, t.rot || 0, t.rz || 0);
    dummy.scale.set(t.sx || t.s || 1, t.sy || t.s || 1, t.sz || t.s || 1);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
    const k = t.tint || 1;
    m.setColorAt(i, tmpColor.setRGB(k * (t.tr || 1), k, k * (t.tb || 1)));
  });
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = shadows; m.receiveShadow = true;
  m.computeBoundingSphere();
  scene.add(m);
  return m;
}
for (const type of Object.keys(treeLists)) instanced(TREE[type].geo, foliageMat, treeLists[type]);

// --- undergrowth ------------------------------------------------------------
const shrubGeos = [buildShrub(101, 0.75), buildShrub(102, 0.55), buildShrub(103, 0.95)];
const shrubLists = [[], [], []];
for (let i = 0; i < 520; i++) {
  const rad = 6.0 + Math.pow(rnd(), 1.6) * 11, a = rnd() * TAU, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
  const k = Math.floor(rnd() * 3), R = 0.75 * (k === 1 ? 0.73 : k === 2 ? 1.27 : 1) * rr(0.8, 1.2);
  if (lowPlantBlocked(x, z, R, 40, 6.5) || !canPlace(x, z, R, 0.55)) continue;
  placed.push({ x, z, R });
  shrubLists[k].push({ x, z, y: groundH(x, z) - 0.04, s: rr(0.6, 1.0), rot: rnd() * TAU, tint: rr(0.8, 1.1), tr: rr(0.9, 1.15) });
}
shrubLists.forEach((l, k) => instanced(shrubGeos[k], foliageMat, l));

// Ferns live under the trees, so they only keep clear of trunks and of each other.
const fernGeo = buildFern(201), fernList = [];
const fernOk = (x, z) => {
  for (const p of placed) if (Math.hypot(p.x - x, p.z - z) < p.R * 0.45 + 0.3) return false;
  for (const f of fernList) if (Math.hypot(f.x - x, f.z - z) < 0.72) return false;
  return true;
};
for (let i = 0; i < 900; i++) {
  const rad = 6.1 + Math.pow(rnd(), 1.4) * 10, a = rnd() * TAU, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
  if (fbm2(x * 0.4 + 50, z * 0.4 + 20, 2) < 0.42) continue;         // ferns grow in drifts
  if (lowPlantBlocked(x, z, 1.4) || !fernOk(x, z)) continue;
  fernList.push({ x, z, y: groundH(x, z) - 0.02, s: rr(0.8, 1.5), rot: rnd() * TAU, tint: rr(0.8, 1.1) });
}
instanced(fernGeo, foliageMat, fernList);

// wild flowers in loose drifts at the edge of the clearing
const flowerGeos = [buildFlower(301, lin(0xf4f1e6), lin(0xe8c64a)), buildFlower(302, lin(0xf2d95c), lin(0xc98a2a)), buildFlower(303, lin(0xc9b6ee), lin(0xf0e6a0))];
const flowerLists = [[], [], []];
for (let c = 0; c < 26; c++) {
  const ca = rnd() * TAU, cr = rr(4.5, 7.4), k = Math.floor(rnd() * 3), n = 8 + Math.floor(rnd() * 14);
  for (let i = 0; i < n; i++) {
    const a = ca + rr(-0.12, 0.12), rad = cr + rr(-0.7, 0.7), x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (lowPlantBlocked(x, z, 0.2)) continue;
    flowerLists[k].push({ x, z, y: groundH(x, z), s: rr(0.8, 1.3), rot: rnd() * TAU, tint: rr(0.9, 1.05) });
  }
}
flowerLists.forEach((l, k) => instanced(flowerGeos[k], foliageMat, l, false));

// ---------------------------------------------------------------------------
//  Ground cover — grass, rocks, roots, dead wood, the far forest
// ---------------------------------------------------------------------------
const grassBlade = new THREE.BufferGeometry();
grassBlade.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.36, 0.5, 0, 0.36, 0.5, 0, 0, 1, 0], 3));
grassBlade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
grassBlade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);

const grassMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
grassMat.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = U.uTime;
  shader.uniforms.uPush = U.uPush;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aBlade;\nuniform float uTime, uPush;\nvarying float vV;\nvarying vec3 vFace;')
    .replace('#include <project_vertex>', `
      vec4 mvPosition;
      {
        // aBlade = (blade rotation, static lean, lean direction, random)
        float ca = cos(aBlade.x), sa = sin(aBlade.x);
        vec3 lp = transformed;
        lp.xz = vec2(lp.x * ca - lp.z * sa, lp.x * sa + lp.z * ca);
        mvPosition = instanceMatrix * vec4(lp, 1.0);
        vec3 root = vec3(instanceMatrix[3]);
        float sy = length(instanceMatrix[1].xyz);
        float v = position.y;
        float gust = sin(uTime * 1.25 + root.x * 0.33 + root.z * 0.27) * 0.6 + sin(uTime * 2.3 + root.x * 0.9 - root.z * 0.7 + aBlade.x) * 0.4;
        vec2 bend = vec2(cos(aBlade.z), sin(aBlade.z)) * aBlade.y;
        bend *= sy;
        mvPosition.xz += bend * v * v;
        mvPosition.y -= dot(bend, bend) / (2.0 * sy) * v * v * v;
        vV = v; vFace = vec3(cos(aBlade.z), 0.0, sin(aBlade.z));        // each blade catches the sun a little differently
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;
      }`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vV;\nvarying vec3 vFace;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.40, 1.02, vV);')
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(normalize(vec3(0.0, 1.0, 0.0) + vFace * 0.45), 0.0)).xyz); nonPerturbedNormal = normal;')
    .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>');
};
grassMat.customProgramCacheKey = () => 'grass';

{
  const MAX = 66000, mesh = new THREE.InstancedMesh(grassBlade, grassMat, MAX);
  const aBlade = new Float32Array(MAX * 4), m = new THREE.Matrix4();
  const cDark = lin(0x407526), cLight = lin(0x86b04a), cDry = lin(0xb3a85f), col = new THREE.Color();
  let n = 0;
  const trailAt = (x, z) => {
    const along = x * AX_N.x + z * AX_N.y, side = x * AX_R.x + z * AX_R.y;
    return (1 - smoothstep(0.30, 1.25, Math.abs(side + Math.sin(along * 0.45) * 0.35 - 0.2))) * smoothstep(5.0, 7.2, along) * (1 - smoothstep(15, 24, along));
  };
  const put = (x, z, h, w, lean, dir, tint) => {
    if (n >= MAX) return;
    m.makeScale(w, h, w); m.setPosition(x, groundH(x, z) - 0.012, z);
    mesh.setMatrixAt(n, m);
    aBlade[n * 4] = rnd() * TAU; aBlade[n * 4 + 1] = lean; aBlade[n * 4 + 2] = dir; aBlade[n * 4 + 3] = rnd();
    const c = mix3(cDark, cLight, clamp(tint, 0, 1));
    mesh.setColorAt(n, col.setRGB(lerp(c[0], cDry[0], tint > 1 ? tint - 1 : 0), lerp(c[1], cDry[1], tint > 1 ? tint - 1 : 0), lerp(c[2], cDry[2], tint > 1 ? tint - 1 : 0)));
    n++;
  };
  // the clearing: a short lawn, pressed flat in a spiral where the craft will settle
  for (let i = 0; i < 32000; i++) {
    const r = Math.sqrt(rnd()) * 6.0, a = rnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (r < 2.6 && rnd() > 0.14 * smoothstep(1.4, 2.6, r)) continue;
    const patch = fbm2(x * 0.7 + 3, z * 0.7 + 9, 2);
    const pressed = smoothstep(2.7, 3.1, r) * (1 - smoothstep(4.5, 5.1, r));
    if (pressed > 0.5 && rnd() > 0.62) continue;
    const h = lerp(0.09, 0.27, patch) * rr(0.7, 1.3) * (1 - 0.62 * pressed) * (r < 2.6 ? 0.6 : 1);
    put(x, z, h, rr(0.04, 0.07), lerp(rr(0.1, 0.45), rr(0.92, 1.0), pressed), lerp(rnd() * TAU, a + Math.PI / 2 + 0.45, pressed), patch * 0.8 + rnd() * 0.4 + pressed * 0.25);
  }
  // the forest edge: taller, wilder grass
  for (let i = 0; i < 26000; i++) {
    const r = Math.sqrt(lerp(5.5 * 5.5, 11.5 * 11.5, rnd())), a = rnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const patch = fbm2(x * 0.55 + 21, z * 0.55 + 4, 2);
    if (rnd() > (0.3 + 0.95 * patch) * (1 - 0.88 * trailAt(x, z))) continue;
    put(x, z, lerp(0.17, 0.52, patch) * rr(0.7, 1.3), rr(0.04, 0.07), rr(0.1, 0.5), rnd() * TAU, patch * 0.7 + rnd() * 0.5);
  }
  // under the trees: drifts of grass in the leaf litter
  for (let i = 0; i < 22000; i++) {
    const r = Math.sqrt(lerp(10.5 * 10.5, 19 * 19, rnd())), a = rnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (rnd() > smoothstep(0.40, 0.62, fbm2(x * 0.5 + 40, z * 0.5 + 70, 2)) * (1 - 0.88 * trailAt(x, z))) continue;
    put(x, z, rr(0.18, 0.44), rr(0.04, 0.065), rr(0.1, 0.5), rnd() * TAU, rnd() * 0.9);
  }
  mesh.count = Math.floor(n * 0.6);
  mesh.geometry.setAttribute('aBlade', new THREE.InstancedBufferAttribute(aBlade, 4));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

// --- rocks ------------------------------------------------------------------
function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const h = (a, b, c) => hash3(ix + a, iy + b, iz + c);
  return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), ux), lerp(h(0, 1, 0), h(1, 1, 0), ux), uy),
              lerp(lerp(h(0, 0, 1), h(1, 0, 1), ux), lerp(h(0, 1, 1), h(1, 1, 1), ux), uy), uz);
}
function buildRock(seed, detail) {
  let geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('uv'); geo.deleteAttribute('normal');
  geo = THREE.mergeVertices(geo);
  const p = geo.attributes.position, rng = mulberry32(seed), planes = [], v = new THREE.Vector3();
  for (let i = 0; i < 6; i++) planes.push([new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize(), 0.58 + rng() * 0.27]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + 0.32 * (vnoise3(v.x * 1.4 + seed, v.y * 1.4, v.z * 1.4) - 0.5) + 0.09 * (vnoise3(v.x * 4.5, v.y * 4.5 + seed, v.z * 4.5) - 0.5));
    for (const [n, off] of planes) { const k = v.dot(n) - off; if (k > 0) v.addScaledVector(n, -k); }   // chiselled facets
    v.y *= 0.74;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
function rockMaterial(moss) {
  const mat = new THREE.MeshLambertMaterial({ color: 0x8f918c });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMoss = { value: moss };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp4 = vec4(transformed, 1.0); vec3 wn3 = objectNormal;
        #ifdef USE_INSTANCING
          wp4 = instanceMatrix * wp4; wn3 = mat3(instanceMatrix) * wn3;
        #endif
        vWPos = (modelMatrix * wp4).xyz; vWNrm = normalize(mat3(modelMatrix) * wn3);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos; varying vec3 vWNrm; uniform float uMoss;
        ${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float n = fbm(vWPos.xz * 2.2 + vWPos.y * 1.3);
          float sp = vnoise(vWPos.xz * 14.0 + vWPos.y * 9.0);
          diffuseColor.rgb *= 0.70 + 0.55 * n;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.15, 1.12, 1.0), smoothstep(0.6, 0.85, sp));
          float m = smoothstep(0.2, 0.75, normalize(vWNrm).y + (n - 0.5) * 0.9) * uMoss;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.150, 0.032) * (0.7 + 0.7 * sp), m);
        }`);
  };
  mat.customProgramCacheKey = () => 'rock' + moss;
  return mat;
}
const rockGeos = [buildRock(5, 3), buildRock(9, 3), buildRock(14, 2), buildRock(21, 2)];
const polar = (phiDeg, rad) => { const p = phiDeg * Math.PI / 180; return [Math.cos(p) * AX_F.x + Math.sin(p) * AX_R.x, Math.cos(p) * AX_F.y + Math.sin(p) * AX_R.y].map(v => v * rad); };
const boulderList = [
  { p: polar(118, 6.7), s: 0.72 }, { p: polar(-75, 6.5), s: 0.9 }, { p: polar(62, 6.4), s: 0.6 },
  { p: polar(-38, 6.6), s: 0.55 }, { p: polar(15, 7.0), s: 0.7 }, { p: polar(155, 6.9), s: 0.5 },
  { p: [2.92, 6.35], s: 0.40 }, { p: [5.92, 4.52], s: 0.27 }, { p: polar(-112, 7.6), s: 0.5 },
].map((b, i) => ({ x: b.p[0], z: b.p[1], y: groundH(b.p[0], b.p[1]) - b.s * 0.22, sx: b.s * rr(0.9, 1.25), sy: b.s * rr(0.75, 1.05), sz: b.s * rr(0.9, 1.2), rot: rnd() * TAU, rx: rr(-0.15, 0.15), rz: rr(-0.15, 0.15), tint: rr(0.85, 1.1) }));
instanced(rockGeos[0], rockMaterial(0.95), boulderList.filter((_, i) => i % 2 === 0));
instanced(rockGeos[1], rockMaterial(0.95), boulderList.filter((_, i) => i % 2 === 1));

// stones around the landing zone, leaning outward as if pressed by a field
const ringStones = [];
for (let i = 0; i < 9; i++) {
  const a = (i + rr(-0.25, 0.25)) / 9 * TAU + 0.35, rad = rr(3.55, 4.1), x = Math.cos(a) * rad, z = Math.sin(a) * rad, s = rr(0.15, 0.34);
  ringStones.push({ x, z, y: groundH(x, z) - s * 0.25, s, rot: rnd() * TAU, rx: rr(-0.5, 0.5), rz: rr(-0.5, 0.5), tint: rr(0.8, 1.05) });
}
// scattered stones in the grass and under the trees
for (let i = 0; i < 70; i++) {
  const rad = 4.6 + Math.pow(rnd(), 1.3) * 13, a = rnd() * TAU, x = Math.cos(a) * rad, z = Math.sin(a) * rad, s = rr(0.07, 0.26);
  if (lowPlantBlocked(x, z, 0.4)) continue;
  ringStones.push({ x, z, y: groundH(x, z) - s * 0.3, s, rot: rnd() * TAU, rx: rr(-0.4, 0.4), rz: rr(-0.4, 0.4), tint: rr(0.8, 1.1) });
}
instanced(rockGeos[2], rockMaterial(0.55), ringStones.filter((_, i) => i % 2 === 0));
instanced(rockGeos[3], rockMaterial(0.55), ringStones.filter((_, i) => i % 2 === 1));

// --- roots, a stump and a fallen log ------------------------------------------
{
  const g = new GeoBuilder();
  const bark = (p) => scale3(mix3(PAL.barkOak, PAL.barkOakDark, vnoise2(p.x * 3, p.z * 3 + p.y * 2)), 0.85 + 0.3 * vnoise2(p.x * 9, p.z * 9));
  const mossy = (p, n) => mix3(bark(p), PAL.shrubDark, smoothstep(0.3, 0.9, n.y) * 0.75);
  const sources = [[-2.94, 7.94, 0.36, 5], [8.13, 1.08, 0.3, 3]].concat(placed.filter(p => Math.hypot(p.x, p.z) < 9.2 && Math.hypot(p.x, p.z) > 6.6).slice(0, 9).map(p => [p.x, p.z, 0.26, 3]));
  for (const [tx, tz, rb, count] of sources) {
    const toC = Math.atan2(-tz, -tx);
    for (let k = 0; k < count; k++) {
      const az = toC + rr(-1.25, 1.25), L = rr(1.3, 2.9), ph = rnd() * TAU, pts = [], rad = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7, d = 0.18 + L * t, w = Math.sin(t * 5 + ph) * 0.16 * t;
        const x = tx + Math.cos(az) * d - Math.sin(az) * w, z = tz + Math.sin(az) * d + Math.cos(az) * w, r = lerp(rb * 0.6, 0.022, Math.pow(t, 0.75));
        pts.push(new THREE.Vector3(x, groundH(x, z) + r * 0.3 - (i === 0 ? 0 : 0.0), z)); rad.push(r);
      }
      g.addGeo(taperedTube(pts, rad, 6), null, bark, null, false);
    }
  }
  // stump
  const [sx, sz] = polar(104, 6.5), stump = new THREE.CylinderGeometry(0.27, 0.36, 0.62, 14, 3);
  stump.translate(0, 0.31, 0);
  const mStump = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.08, rnd() * TAU, -0.06)).setPosition(sx, groundH(sx, sz) - 0.06, sz);
  g.addGeo(stump, mStump, (p, n) => n.y > 0.7 ? scale3(lin(0xb89a6a), 0.8 + 0.3 * vnoise2(p.x * 30, p.z * 30)) : mossy(p, n), null, true);
  // fallen log
  const [lx, lz] = polar(-60, 6.9), log = new THREE.CylinderGeometry(0.23, 0.27, 3.3, 12, 4);
  const dir = Math.atan2(-lx, -lz) + Math.PI / 2 + 0.3;
  const mLog = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2 + 0.03, 0, 0)).premultiply(new THREE.Matrix4().makeRotationY(dir)).setPosition(lx, groundH(lx, lz) + 0.17, lz);
  g.addGeo(log, mLog, mossy, null, true);
  const mesh = new THREE.Mesh(g.finish(), foliageMat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
}

// --- the far forest: simple trees, no shadows, read through the haze -----------
function buildFarBroadleaf() {
  const g = new GeoBuilder(), rng = mulberry32(77);
  g.addGeo(new THREE.CylinderGeometry(0.1, 0.2, 3.4, 5, 1, true).translate(0, 1.7, 0), null, () => PAL.barkOakDark, () => [0, 0.05, 0], false);
  for (let i = 0; i < 5; i++) {
    const a = rng() * TAU, d = i === 0 ? 0 : rr(1.0, 1.9), r = i === 0 ? 2.0 : rr(1.1, 1.6);
    const ico = new THREE.IcosahedronGeometry(1, 1); ico.deleteAttribute('uv'); ico.deleteAttribute('normal');
    const mg = THREE.mergeVertices(ico), q = mg.attributes.position;
    for (let k = 0; k < q.count; k++) {
      const x = q.getX(k), y = q.getY(k), z = q.getZ(k);
      const n = 1 + 0.42 * (vnoise3(x * 2.2 + i * 7, y * 2.2, z * 2.2) - 0.5) + 0.22 * (vnoise3(x * 5, y * 5 + i, z * 5) - 0.5);
      q.setXYZ(k, x * n, y * n, z * n);
    }
    const m = new THREE.Matrix4().makeScale(r, r * 0.85, r).setPosition(Math.cos(a) * d, 4.4 + (i === 0 ? 1.0 : rr(-0.6, 0.9)), Math.sin(a) * d);
    g.addGeo(mg, m, (v) => mix3(PAL.oakDark, PAL.oakMid, clamp((v.y - 3.2) / 3.6, 0, 1) * 0.8), () => [1, 0.12, 0], true);
  }
  return g.finish();
}
{
  const farConifer = [], farBroad = [];
  for (let i = 0; i < 500; i++) {
    const rad = 21 + Math.pow(rnd(), 1.25) * 85, a = rnd() * TAU, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const phi = ringAngle(x, z);
    const open = smoothstep(0.35, 0.8, Math.cos(phi - PHI_SUN + 0.2));          // denser where the valley opens
    if (rnd() > 0.42 + 0.5 * open) continue;
    const s = rr(0.8, 1.45), t = { x, z, y: groundH(x, z) - 0.2, s, rot: rnd() * TAU, tint: rr(0.8, 1.1) };
    (rnd() < 0.82 ? farConifer : farBroad).push(t);
  }
  instanced(buildSpruce(91, 9.5, 2.0, 5, 0.26), foliageMat, farConifer, false).receiveShadow = false;
  instanced(buildFarBroadleaf(), foliageMat, farBroad, false).receiveShadow = false;
}

// ---------------------------------------------------------------------------
//  The craft — lathe hulls, rim, underside assembly, dome, landing legs
// ---------------------------------------------------------------------------
// Surface of revolution from a profile [[r, y, hard?], ...]. Walk the profile
// counter-clockwise (top: rim -> centre, bottom: centre -> rim) so normals face out.
// Each profile point carries its own normal, so steps stay crisp and curves stay smooth.
function latheGeo(profile, segs = 128, phiStart = 0, phiLength = TAU) {
  const n = profile.length, segN = [], lens = [0];
  for (let i = 0; i < n - 1; i++) {
    const dr = profile[i + 1][0] - profile[i][0], dy = profile[i + 1][1] - profile[i][1], l = Math.hypot(dr, dy) || 1;
    segN.push([dy / l, -dr / l]);
    lens.push(lens[i] + l);
  }
  const rows = [], pointRows = [];
  for (let i = 0; i < n; i++) {
    const hard = profile[i][2] || i === 0 || i === n - 1, ids = [];
    const add = (nrm) => { ids.push(rows.length); rows.push({ r: profile[i][0], y: profile[i][1], nr: nrm[0], ny: nrm[1], v: lens[i] / lens[n - 1] }); };
    if (i === 0) add(segN[0]);
    else if (i === n - 1) add(segN[n - 2]);
    else if (hard) { add(segN[i - 1]); add(segN[i]); }
    else { const a = segN[i - 1], b = segN[i], l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1; add([(a[0] + b[0]) / l, (a[1] + b[1]) / l]); }
    pointRows.push(ids);
  }
  const W = segs + 1, pos = [], nor = [], uv = [], tan = [], idx = [];
  for (const row of rows) for (let j = 0; j <= segs; j++) {
    const phi = phiStart + j / segs * phiLength, c = Math.cos(phi), s = Math.sin(phi);
    pos.push(row.r * c, row.y, row.r * s);
    nor.push(row.nr * c, row.ny, row.nr * s);
    uv.push(j / segs, row.v);
    tan.push(-s, 0, c, 1);                                   // around the axis: the lathe-turning direction
  }
  for (let i = 0; i < n - 1; i++) {
    const a0 = pointRows[i][pointRows[i].length - 1] * W, b0 = pointRows[i + 1][0] * W;
    for (let j = 0; j < segs; j++) {
      const A = a0 + j, B = A + 1, C = b0 + j, D = C + 1;
      idx.push(A, C, B, B, C, D);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4));
  g.setIndex(idx);
  return g;
}
const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
function mergeParts(parts) {
  return THREE.mergeGeometries(parts.map(([g, m]) => { const c = g.clone(); if (m) c.applyMatrix4(m); return c; }), false);
}

// Panel lines, per-panel tint and a brushed finish, all in polar coordinates (no texture)
function addPanels(mat, bands, key) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj;
        float gSeam, gPanel, gBrush;
        float seamAA(float d, float w) { float aa = fwidth(d) * 1.2 + 1e-5; return 1.0 - smoothstep(w, w + aa, d); }
        float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float r = length(vObj.xz), a = atan(vObj.z, vObj.x);
          gSeam = 0.0; gPanel = 0.5;
          ${bands.map((b, i) => `
          if (r > ${b.r0.toFixed(3)} && r < ${b.r1.toFixed(3)}) {
            float u = a / 6.2831853 * ${b.n.toFixed(1)} + ${(b.off || 0).toFixed(1)};
            gSeam = max(gSeam, seamAA(abs(fract(u) - 0.5) * ${(TAU / b.n).toFixed(5)} * r, 0.0055));
            gPanel = hash12(vec2(floor(u), ${i}.0));
          }
          gSeam = max(gSeam, seamAA(abs(r - ${b.r0.toFixed(3)}), 0.006));`).join('')}
          gBrush = vnoise(vec2(cos(a), sin(a)) * 30.0 + vec2(r * 1.3, 0.0));
          diffuseColor.rgb *= mix(1.0, 0.20, gSeam) * (0.93 + 0.14 * gPanel) * (0.97 + 0.06 * gBrush);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness + gSeam * 0.4 + (gBrush - 0.5) * 0.10 + (gPanel - 0.5) * 0.08, 0.05, 1.0);');
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const ufo = new THREE.Group();          // spun about y; its rig (see the sequence) carries position and tilt
scene.add(ufo);

const hullMat = addPanels(new THREE.MeshPhysicalMaterial({
  color: 0xc8d0d8, metalness: 1, roughness: 0.30, anisotropy: 0.7, anisotropyRotation: Math.PI / 2, envMapIntensity: 1.6,
}), [{ r0: 2.12, r1: 2.50, n: 24 }, { r0: 1.62, r1: 2.12, n: 16, off: 0.5 }, { r0: 1.06, r1: 1.62, n: 12 }], 'hull');
const lowerMat = addPanels(new THREE.MeshStandardMaterial({ color: 0x2c3139, metalness: 0.95, roughness: 0.40, envMapIntensity: 1.5 }),
  [{ r0: 2.05, r1: 2.50, n: 32 }, { r0: 1.52, r1: 2.05, n: 32, off: 0.5 }, { r0: 0.66, r1: 1.50, n: 16 }], 'lower');
const silver = new THREE.MeshStandardMaterial({ color: 0xc4ccd4, metalness: 1, roughness: 0.32, envMapIntensity: 1.6 });
const gunmetal = new THREE.MeshStandardMaterial({ color: 0x565e68, metalness: 1, roughness: 0.38, envMapIntensity: 1.5 });
const satin = new THREE.MeshStandardMaterial({ color: 0xb9c1c9, metalness: 1, roughness: 0.52, envMapIntensity: 1.7 });   // rim plates: satin, so they stay silver from below
const underMat = new THREE.MeshStandardMaterial({ color: 0x8e97a1, metalness: 1, roughness: 0.5, envMapIntensity: 1.4, emissive: 0x1f4a55, emissiveIntensity: 0.6 });   // underside rings and struts: a faint cool glow so they read in the dark
const blackMat = new THREE.MeshStandardMaterial({ color: 0x101317, metalness: 0.7, roughness: 0.62 });
const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7fefff).multiplyScalar(2.6) });
// soft additive shell around a lamp: a cheap halo without post-processing
const haloMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  uniforms: { uColor: { value: new THREE.Color(0x38d8ff) }, uStrength: { value: 0.5 } },
  vertexShader: `
    varying vec3 vN, vV;
    void main(){
      vec4 p = vec4(position, 1.0); vec3 n = normal;
      #ifdef USE_INSTANCING
        p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
      #endif
      vec4 mv = modelViewMatrix * p;
      vN = normalize(normalMatrix * n); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 uColor; uniform float uStrength;
    varying vec3 vN, vV;
    void main(){
      float f = max(dot(normalize(vN), normalize(vV)), 0.0);
      gl_FragColor = vec4(uColor * pow(f, 3.0) * uStrength, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

function addPart(geo, mat, parent = ufo, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow; m.receiveShadow = shadow;
  parent.add(m);
  return m;
}

// --- upper hull: a low lens with one raised band and a collar plate ------------
const yUp = (r) => 0.085 + 0.375 * (1 - Math.pow(1 - (2.50 - r) / 1.44, 1.75));
const upper = [];
const pushP = (r, y, hard) => { const l = upper[upper.length - 1]; if (!l || Math.abs(l[0] - r) > 1e-6 || Math.abs(l[1] - y) > 1e-6) upper.push([r, y, hard ? 1 : 0]); };
const bandUp = (r0, r1, n, lift) => { for (let i = 0; i <= n; i++) { const r = lerp(r0, r1, i / n); pushP(r, yUp(r) + lift, i === 0 || i === n); } };
bandUp(2.50, 2.12, 6, 0); pushP(2.12, yUp(2.12) + 0.014, 1); bandUp(2.12, 1.62, 8, 0.014);
pushP(1.62, yUp(1.62), 1); bandUp(1.62, 1.06, 8, 0);
pushP(1.04, 0.50, 1); pushP(0.955, 0.50, 1);
addPart(latheGeo(upper, 144), hullMat);

// --- rim: graphite band, 36 silver plates, two light strips ---------------------
addPart(latheGeo([[2.50, -0.085, 1], [2.585, -0.06, 0], [2.62, 0, 0], [2.585, 0.06, 0], [2.50, 0.085, 1]], 144), lowerMat);
{
  const plates = [];
  for (let i = 0; i < 30; i++) plates.push([latheGeo([[2.626, -0.052, 1], [2.642, 0, 0], [2.626, 0.052, 1]], 6, (i + 0.05) / 30 * TAU, TAU / 30 * 0.9)]);
  addPart(mergeParts(plates), satin);
}

// --- lower hull and emitter housing ----------------------------------------------
addPart(latheGeo([
  [0.28, -0.62, 1], [0.30, -0.68, 0], [0.34, -0.735, 1], [0.40, -0.735, 1], [0.46, -0.70, 0], [0.56, -0.62, 0], [0.62, -0.52, 1],
  [0.66, -0.48, 1], [0.80, -0.47, 0], [1.40, -0.42, 0], [1.50, -0.41, 1], [1.52, -0.37, 1], [1.60, -0.36, 0], [1.85, -0.315, 0],
  [2.15, -0.24, 0], [2.40, -0.15, 0], [2.50, -0.085, 1],
], 144), lowerMat);

// --- underside: rings, struts, nozzles, petals, bolts ---------------------------
{
  const flat = (g, y) => [g, M4(0, y, 0, Math.PI / 2)];
  const under = [                                                              // underside structure
    flat(new THREE.TorusGeometry(1.46, 0.030, 10, 96), -0.425),
    flat(new THREE.TorusGeometry(0.98, 0.024, 10, 72), -0.462),
    flat(new THREE.TorusGeometry(0.635, 0.030, 10, 64), -0.505),
    flat(new THREE.TorusGeometry(0.40, 0.022, 8, 48), -0.738),                    // nozzle lip ring
  ];
  const parts = [flat(new THREE.TorusGeometry(0.955, 0.042, 12, 96), 0.505)];    // dome collar
  for (let i = 0; i < 16; i++) {                                                  // radial struts
    const a = i / 16 * TAU;
    under.push([new THREE.BoxGeometry(0.80, 0.032, 0.05), M4(Math.cos(a) * 1.05, -0.452, Math.sin(a) * 1.05, 0, -a, 0.045)]);
  }
  for (let i = 0; i < 16; i++) {                                                  // collar bolts
    const a = (i + 0.5) / 16 * TAU;
    parts.push([new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), M4(Math.cos(a) * 1.0, 0.512, Math.sin(a) * 1.0)]);
  }
  for (let i = 0; i < 8; i++) {                                                   // emitter petals
    const a = i / 8 * TAU;
    under.push([new THREE.BoxGeometry(0.045, 0.15, 0.13), M4(Math.cos(a) * 0.50, -0.665, Math.sin(a) * 0.50, 0, -a, -0.42)]);
  }
  for (let i = 0; i < 12; i++) {                                                  // hull nodes on the upper deck
    const a = (i + 0.5) / 12 * TAU, rr = 1.40;
    parts.push([new THREE.SphereGeometry(0.07, 14, 8, 0, TAU, 0, Math.PI / 2), M4(Math.cos(a) * rr, yUp(rr) - 0.004, Math.sin(a) * rr, 0, 0, 0, 1, 0.55, 1)]);
  }
  addPart(mergeParts(parts), silver);
  addPart(mergeParts(under), underMat);
}
{
  const dark = [];
  for (let i = 0; i < 36; i++) {                                                  // vent slots near the rim
    const a = i / 36 * TAU, rr = 2.33;
    dark.push([new THREE.BoxGeometry(0.17, 0.014, 0.034), M4(Math.cos(a) * rr, yUp(rr) + 0.001, Math.sin(a) * rr, 0, -a, 0.43)]);
  }
  for (let i = 0; i < 12; i++) {                                                  // thruster nozzles under the rim
    const a = (i + 0.25) / 12 * TAU, rr = 2.02;
    dark.push([new THREE.CylinderGeometry(0.085, 0.105, 0.11, 16, 1, true), M4(Math.cos(a) * rr, -0.30, Math.sin(a) * rr, 0, -a, 0.33)]);
  }
  const floor = new THREE.CircleGeometry(0.93, 48); floor.rotateX(-Math.PI / 2); floor.translate(0, 0.502, 0);
  dark.push([floor]);
  dark.push([new THREE.CylinderGeometry(0.15, 0.27, 0.22, 24), M4(0, 0.61, 0)]);     // pedestal under the core
  addPart(mergeParts(dark), blackMat);
}

// --- small cyan lamps: a ring under the hull, a ring in the nozzles --------------
const lampSpots = [];
for (let i = 0; i < 16; i++) { const a = (i + 0.5) / 16 * TAU; lampSpots.push([Math.cos(a) * 1.22, -0.452, Math.sin(a) * 1.22, 0.036]); }
for (let i = 0; i < 12; i++) { const a = (i + 0.25) / 12 * TAU; lampSpots.push([Math.cos(a) * 2.03, -0.345, Math.sin(a) * 2.03, 0.05]); }
for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 12 * TAU, rr = 1.40; lampSpots.push([Math.cos(a) * rr, yUp(rr) + 0.03, Math.sin(a) * rr, 0.018]); }
{
  const lamps = lampSpots.map(([x, y, z, s]) => [new THREE.SphereGeometry(s, 10, 8), M4(x, y, z)]);
  addPart(mergeParts(lamps), lampMat, ufo, false);
  const halo = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), haloMat, lampSpots.length);
  lampSpots.forEach(([x, y, z, s], i) => { dummy.position.set(x, y, z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(s * 2.7); dummy.updateMatrix(); halo.setMatrixAt(i, dummy.matrix); });
  halo.renderOrder = 5;
  ufo.add(halo);
}

// --- dome interior: core and gyroscope rings, seen through the glass -------------
const core = addPart(new THREE.IcosahedronGeometry(0.12, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x8ff4ff).multiplyScalar(2.2) }), ufo, false);
core.position.set(0, 0.80, 0);
const gyro = [];
for (let i = 0; i < 3; i++) {
  const ring = addPart(new THREE.TorusGeometry(0.22 + i * 0.045, 0.007, 6, 64), silver, ufo, false);
  ring.position.set(0, 0.80, 0);
  ring.rotation.set(i * 1.1, i * 0.7, 0);
  gyro.push(ring);
}
addPart(new THREE.SphereGeometry(0.34, 24, 16), haloMat, ufo, false).position.set(0, 0.80, 0);

// --- landing legs: three struts that swing down and plant their pads --------------
const LEG = { pivotR: 1.74, pivotY: -0.37, length: 0.66, stowed: -1.75, down: 0.61 };
const legs = [];
for (let i = 0; i < 3; i++) {
  const az = i / 3 * TAU + 0.52;
  const mount = new THREE.Group(); mount.rotation.y = -az; ufo.add(mount);
  addPart(new THREE.BoxGeometry(0.22, 0.07, 0.15), gunmetal, mount).position.set(1.72, -0.365, 0);
  const hinge = new THREE.Group(); hinge.position.set(LEG.pivotR, LEG.pivotY, 0); mount.add(hinge);
  const strut = addPart(new THREE.CylinderGeometry(0.028, 0.042, LEG.length, 10), gunmetal, hinge); strut.position.y = -LEG.length / 2;
  addPart(new THREE.SphereGeometry(0.058, 12, 8), silver, hinge);
  const foot = new THREE.Group(); foot.position.y = -LEG.length; hinge.add(foot);
  addPart(new THREE.CylinderGeometry(0.115, 0.15, 0.035, 20), gunmetal, foot).position.y = -0.0175;
  legs.push({ hinge, foot });
}

// ---------------------------------------------------------------------------
//  Craft shaders — dome glass, underside emitter, beam, rim light strips
// ---------------------------------------------------------------------------
// 1. DOME — cyan-tinted glass: sky reflection, Fresnel rim glow and, refracted
//    inside, a slowly turning lattice of energy around the core.
const dome = new THREE.Mesh(
  new THREE.SphereGeometry(0.9852, 64, 32, 0, TAU, 0, 1.2343).translate(0, 0.1748, 0),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uPhase: U.uPhase, uGlow: U.uGlow, uSunDir: U.uSunDir, uSunColor: U.uSunColor, uCamLocal: { value: new THREE.Vector3() },
      uZenith: { value: SKY.zenith }, uMid: { value: SKY.mid }, uHorizon: { value: SKY.horizon },
    },
    vertexShader: `
      varying vec3 vWP, vWN, vOP, vON;
      void main(){
        vOP = position; vON = normal;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz; vWN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uPhase, uGlow;
      uniform vec3 uSunDir, uSunColor, uZenith, uMid, uHorizon, uCamLocal;
      varying vec3 vWP, vWN, vOP, vON;
      vec3 skyRefl(vec3 d) {
        float h = max(d.y, 0.0);
        vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.17, h));
        c = mix(c, uZenith, smoothstep(0.10, 0.8, h));
        vec3 below = mix(vec3(0.030, 0.060, 0.024), vec3(0.085, 0.080, 0.040), smoothstep(-0.10, -0.45, d.y));
        return mix(below, c, smoothstep(-0.02, 0.05, d.y));
      }
      void main(){
        vec3 N = normalize(vWN), V = normalize(cameraPosition - vWP);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 3.0);
        vec3 R = reflect(-V, N);
        float sd = max(dot(R, uSunDir), 0.0);
        vec3 refl = skyRefl(R) + uSunColor * (pow(sd, 260.0) * 5.0 + pow(sd, 24.0) * 0.35);
        // refracted ray into the dome: where it meets an inner sphere, read a lattice
        vec3 rd = refract(-normalize(uCamLocal - vOP), normalize(vON), 0.80);
        vec3 oc = vOP - vec3(0.0, 0.60, 0.0);
        float b = dot(oc, rd), c = dot(oc, oc) - 0.36, h = b * b - c;
        float inner = 0.0;
        if (h > 0.0) {
          vec3 q = (oc + rd * (-b - sqrt(h))) / 0.6;
          float lat = asin(clamp(q.y, -1.0, 1.0)), lon = atan(q.z, q.x);
          float bands = smoothstep(0.12, 0.0, abs(fract(lat * 2.6 + uPhase * 0.06) - 0.5) - 0.36);
          float spokes = smoothstep(0.07, 0.0, abs(fract(lon / 6.2831853 * 12.0 - uPhase * 0.035) - 0.5) - 0.40);
          inner = bands * 0.55 + spokes * 0.40 * smoothstep(-0.3, 0.5, q.y);
        }
        float pulse = 0.85 + 0.15 * sin(uPhase * 1.3);
        vec3 cyan = vec3(0.22, 0.88, 1.0);
        vec3 col = refl * (0.06 + 0.94 * fres)
                 + cyan * fres * 1.35 * uGlow
                 + cyan * inner * 0.75 * pulse * uGlow * (1.0 - fres)
                 + cyan * 0.05 * (1.0 - fres);
        float alpha = clamp(0.12 + fres * 0.86 + inner * 0.35, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);                       // premultiplied: reflection and glow add, glass tints what is behind
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
dome.renderOrder = 6;
ufo.add(dome);

// 2. UNDERSIDE ENERGY — the emitter throat: spiral arms feeding a white-hot core
const emitter = new THREE.Mesh(
  new THREE.CircleGeometry(0.285, 48),
  new THREE.ShaderMaterial({
    fog: false,
    uniforms: { uPhase: U.uPhase, uBeam: U.uBeam },
    vertexShader: `
      varying vec2 vP;
      void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uPhase, uBeam;
      varying vec2 vP;
      void main(){
        float r = length(vP) / 0.285, a = atan(vP.y, vP.x);
        float core = exp(-r * r * 7.0);
        float arms = pow(0.5 + 0.5 * cos(a * 8.0 + r * 5.0 - uPhase * 2.2), 3.0);
        float rings = smoothstep(0.10, 0.0, abs(fract(r * 3.0 - uPhase * 0.9) - 0.5) - 0.30);
        vec3 deep = vec3(0.05, 0.45, 0.75), hot = vec3(0.75, 1.0, 1.0);
        vec3 col = mix(deep, hot, clamp(core * 1.3 + arms * 0.35 * r + rings * 0.25, 0.0, 1.0))
                 * (0.55 + 1.6 * core + 0.7 * arms * r) * (0.45 + 0.75 * uBeam);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
emitter.rotation.x = Math.PI / 2;
emitter.position.y = -0.62;
ufo.add(emitter);

// the beam: a soft cone from the throat to the ground, with streaks running down it
const beam = new THREE.Mesh(
  new THREE.CylinderGeometry(1, 1, 1, 64, 24, true).translate(0, -0.5, 0),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uPhase: U.uPhase, uBeam: U.uBeam, uLen: { value: 5 }, uR0: { value: 0.26 }, uR1: { value: 1.2 } },
    vertexShader: `
      uniform float uLen, uR0, uR1;
      varying float vT, vA;
      varying vec3 vN, vV;
      void main(){
        float t = -position.y;
        vec3 dir = normalize(vec3(position.x, 0.0, position.z));
        float rad = mix(uR0, uR1, pow(t, 0.8));
        vec3 p = vec3(dir.x * rad, -t * uLen, dir.z * rad);
        vT = t; vA = atan(dir.z, dir.x);
        vec3 n = normalize(vec3(dir.x, (uR1 - uR0) / max(uLen, 0.001), dir.z));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * n); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uPhase, uBeam;
      varying float vT, vA;
      varying vec3 vN, vV;
      ${GLSL_NOISE}
      void main(){
        float f = abs(dot(normalize(vN), normalize(vV)));
        float edge = pow(f, 1.7);                                              // fades at the silhouette: reads as a volume
        float streak = 0.55 + 0.45 * vnoise(vec2(cos(vA), sin(vA)) * 2.5 + vec2(0.0, vT * 3.5 - uPhase * 1.6));
        float pulse = 0.82 + 0.18 * sin(vT * 16.0 - uPhase * 7.0);
        float along = smoothstep(0.0, 0.07, vT) * mix(0.85, 0.30, smoothstep(0.0, 0.85, vT)) + 0.10 * smoothstep(0.80, 1.0, vT);
        vec3 col = mix(vec3(0.10, 0.62, 1.0), vec3(0.60, 0.97, 1.0), edge * 0.6);
        gl_FragColor = vec4(col * edge * streak * pulse * along * uBeam * 0.42, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
beam.renderOrder = 4;
beam.frustumCulled = false;
scene.add(beam);

// rim light strips: a slow pulse chasing around the edge of the disc
const stripMat = new THREE.ShaderMaterial({
  fog: false,
  uniforms: { uPhase: U.uPhase, uGlow: U.uGlow },
  vertexShader: `
    varying vec3 vO;
    void main(){ vO = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform float uPhase, uGlow;
    varying vec3 vO;
    void main(){
      float a = atan(vO.z, vO.x);
      float w = pow(0.5 + 0.5 * cos(a * 2.0 - uPhase * 1.5), 8.0) + 0.6 * pow(0.5 + 0.5 * cos(a * 6.0 + uPhase * 0.9), 16.0);
      gl_FragColor = vec4(vec3(0.20, 0.86, 1.0) * (0.55 + 2.4 * w) * uGlow, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
addPart(mergeParts([
  [new THREE.TorusGeometry(2.582, 0.011, 6, 200), M4(0, 0.068, 0, Math.PI / 2)],
  [new THREE.TorusGeometry(2.582, 0.011, 6, 200), M4(0, -0.068, 0, Math.PI / 2)],
]), stripMat, ufo, false);
// two hair-thin light rings on the underside: they draw the concentric structure in the dark
addPart(mergeParts([
  [new THREE.TorusGeometry(1.46, 0.007, 6, 120), M4(0, -0.458, 0, Math.PI / 2)],
  [new THREE.TorusGeometry(0.98, 0.006, 6, 96), M4(0, -0.489, 0, Math.PI / 2)],
]), stripMat, ufo, false);

// ---------------------------------------------------------------------------
//  The sequence — descent, hover, touchdown, and everything that reacts to it
// ---------------------------------------------------------------------------
// The craft is carried by a rig (position + tilt) so the yaw never disturbs the tilt.
const rig = new THREE.Group();
scene.add(rig);
rig.add(ufo);

const FILM = { y0: 6.0, y1: 0.9, dur: 6.0 };

// yaw: steady spin that eases to a stop exactly at touchdown (integrated once)
const YAW = (() => {
  const n = 960, tab = new Float32Array(n + 1);
  for (let i = 0, a = 0; i < n; i++) { a += 0.45 * (1 - smoothstep(4.0, 6.0, i / n * 8)) * (8 / n); tab[i + 1] = a; }
  return (t) => { const x = clamp(t, 0, 8) / 8 * n, i = Math.min(n - 1, Math.floor(x)); return lerp(tab[i], tab[i + 1], x - i); };
})();
// shader clock: runs at full speed during the descent, slows to a calm idle once landed
const phaseAt = (t) => t <= 6 ? t
  : t <= 8 ? 6 + 2 * ((t - 6) / 2 - 0.55 * (Math.pow((t - 6) / 2, 3) - Math.pow((t - 6) / 2, 4) / 2))
  : 7.45 + 0.45 * (t - 8);

// pebbles that lift off the ground as the craft comes down
const pebbles = (() => {
  const list = [];
  for (let i = 0; i < 30; i++) {
    const a = rnd() * TAU, rad = rr(2.9, 4.4);
    list.push({ x: Math.cos(a) * rad, z: Math.sin(a) * rad, s: rr(0.028, 0.07), ph: rnd() * TAU, lift: rr(0.05, 0.30), spin: rr(0.3, 1.1), ax: rnd() * TAU });
  }
  const mesh = new THREE.InstancedMesh(buildRock(77, 1), rockMaterial(0.0), list.length);
  mesh.castShadow = true; mesh.frustumCulled = false;
  scene.add(mesh);
  return { mesh, list };
})();

// drifting pollen in the sunlight, and motes rising through the beam
const moteScale = { value: 1 };
{
  const N = 340, pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = rnd() * TAU, rad = Math.sqrt(rnd()) * 9.5;
    pos[i * 3] = Math.cos(a) * rad; pos[i * 3 + 1] = rr(0.3, 5.5); pos[i * 3 + 2] = Math.sin(a) * rad;
    seed[i * 3] = rnd(); seed[i * 3 + 1] = rnd(); seed[i * 3 + 2] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.uTime, uScale: moteScale },
    vertexShader: `
      uniform float uTime, uScale;
      attribute vec3 aSeed;
      varying float vA;
      void main(){
        vec3 p = position;
        p.x += sin(uTime * 0.21 + aSeed.x * 40.0) * 0.35;
        p.y += sin(uTime * 0.17 + aSeed.y * 40.0) * 0.25;
        p.z += cos(uTime * 0.19 + aSeed.z * 40.0) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uScale * (0.012 + 0.016 * aSeed.x) / -mv.z;
        vA = 0.30 + 0.70 * abs(sin(uTime * 0.6 + aSeed.y * 30.0));
        vA *= (1.0 - smoothstep(2.6, 4.2, p.y)) * smoothstep(1.5, 3.0, -mv.z);      // keep them out of the sky and off the lens
      }`,
    fragmentShader: `
      varying float vA;
      void main(){
        float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.80) * a * a * vA * 0.34, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false;
  scene.add(m);
}
const beamMotes = (() => {
  const N = 80, pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { seed[i * 3] = rnd(); seed[i * 3 + 1] = rnd(); seed[i * 3 + 2] = rnd(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { uPhase: U.uPhase, uBeam: U.uBeam, uScale: moteScale, uLen: beam.material.uniforms.uLen, uR0: beam.material.uniforms.uR0, uR1: beam.material.uniforms.uR1 },
    vertexShader: `
      uniform float uPhase, uBeam, uScale, uLen, uR0, uR1;
      attribute vec3 aSeed;
      varying float vA;
      void main(){
        float t = fract(aSeed.x + uPhase * 0.20 * (0.6 + 0.8 * aSeed.y));          // rising
        float ang = aSeed.z * 6.2831853 + uPhase * (0.7 + aSeed.x);                // spiralling
        float rad = mix(uR1, uR0, t) * (0.2 + 0.8 * aSeed.y) * 0.92;
        vec4 mv = modelViewMatrix * vec4(cos(ang) * rad, mix(0.04, uLen, t), sin(ang) * rad, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uScale * (0.016 + 0.02 * aSeed.z) / -mv.z;
        vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.78, 1.0, t)) * uBeam;
      }`,
    fragmentShader: `
      varying float vA;
      void main(){
        float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vec3(0.45, 0.95, 1.0) * a * a * vA * 0.9, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false;
  scene.add(m);
  return m;
})();

const qTmp = new THREE.Quaternion(), axTmp = new THREE.Vector3(), pTmp = new THREE.Vector3(), sTmp = new THREE.Vector3(), mTmp = new THREE.Matrix4();
const coreColor = new THREE.Color(0x8ff4ff).multiplyScalar(2.2);

// The craft's pose at time t (seconds): everything here is a pure function of t.
function pose(t) {
  // descent: smoothstep from 6.0 to 0.9 over 6 s, with a hover flutter that dies out before touchdown
  const p = clamp(t / FILM.dur, 0, 1), e = p * p * (3 - 2 * p);
  const baseY = lerp(FILM.y0, FILM.y1, e);
  const hover = 0.055 * smoothstep(0, 0.7, t) * (1 - smoothstep(4.4, FILM.dur, t))
              * (0.6 * Math.sin(TAU * 0.55 * t) + 0.4 * Math.sin(TAU * 0.93 * t + 1.3));
  const calm = 1 - smoothstep(0.0, 3.8, t);                                // tilt correction during the approach
  const k = smoothstep(3.4, 5.6, t);                                       // landing legs swing down in the last third
  return {
    baseY, y: baseY + hover,
    tiltX: 0.045 * calm * Math.sin(1.1 * t + 0.6), tiltZ: 0.035 * calm * Math.cos(0.8 * t + 0.2),
    yaw: YAW(t),
    leg: lerp(LEG.stowed, LEG.down, k * k * (3 - 2 * k)),
    beam: lerp(1.0, 0.34, smoothstep(5.2, 6.8, t)),                        // eases to a calm idle after touchdown
  };
}

function update(t) {
  renderer.shadowMap.needsUpdate = t < 9.2;   // sun and forest are static: redraw only while the craft or pebbles move
  U.uTime.value = t;
  U.uPhase.value = phaseAt(t);
  const P = pose(t), y = P.y;
  const prox = clamp((FILM.y0 - P.baseY) / (FILM.y0 - FILM.y1), 0, 1);     // 0 high above -> 1 on the ground
  const settle = smoothstep(FILM.dur, FILM.dur + 2.2, t);                  // 0 -> 1 after touchdown

  rig.position.set(0, y, 0);                                               // stays centred over the clearing
  rig.rotation.set(P.tiltX, 0, P.tiltZ);
  ufo.rotation.y = P.yaw;
  for (const l of legs) { l.hinge.rotation.z = P.leg; l.foot.rotation.z = -P.leg; }

  // beam and lights
  const throatY = y - 0.62;
  beam.position.set(0, throatY, 0);
  beam.material.uniforms.uLen.value = Math.max(throatY - 0.03, 0.03);
  beam.material.uniforms.uR1.value = lerp(1.25, 0.85, prox);
  U.uBeam.value = P.beam;
  U.uProx.value = prox;
  U.uPush.value = prox * prox * 0.9;
  U.uGlow.value = lerp(1.0, 0.82, settle);
  cyanLight.position.set(0, Math.max(0.45, y - 1.0), 0);
  cyanLight.intensity = lerp(9, 20, prox) * lerp(1.0, 0.6, settle) * (0.92 + 0.08 * Math.sin(U.uPhase.value * 2.0));

  // dome interior
  rig.updateMatrixWorld(true);
  dome.worldToLocal(dome.material.uniforms.uCamLocal.value.copy(camera.position));
  core.material.color.copy(coreColor).multiplyScalar(0.8 + 0.2 * Math.sin(U.uPhase.value * 1.7));
  gyro.forEach((ring, i) => ring.rotation.set(i * 1.1 + U.uPhase.value * (i % 2 ? 0.5 : -0.4), i * 0.7 + U.uPhase.value * 0.3, U.uPhase.value * 0.2));

  // pebbles
  const rise = smoothstep(0.35, 1.0, prox) * (1 - smoothstep(6.3, 9.0, t));      // they lift as it comes down and settle once it is down
  pebbles.list.forEach((pb, i) => {
    const bob = 0.75 + 0.25 * Math.sin(U.uPhase.value * 1.3 + pb.ph);
    pTmp.set(pb.x, groundH(pb.x, pb.z) + pb.s * 0.35 + rise * pb.lift * bob, pb.z);
    axTmp.set(Math.cos(pb.ax), 0.4, Math.sin(pb.ax)).normalize();
    qTmp.setFromAxisAngle(axTmp, pb.ph + U.uPhase.value * pb.spin * rise);
    sTmp.setScalar(pb.s);
    pebbles.mesh.setMatrixAt(i, mTmp.compose(pTmp, qTmp, sTmp));
  });
  pebbles.mesh.instanceMatrix.needsUpdate = true;
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight, aspect = w / h;
  renderer.setSize(w, h);
  camera.aspect = aspect;
  // keep the whole clearing in view on narrow windows
  camera.fov = aspect >= 1.5 ? 64 : 2 * Math.atan(Math.tan(32 * Math.PI / 180) * 1.5 / aspect) * 180 / Math.PI;
  camera.updateProjectionMatrix();
  moteScale.value = renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan(camera.fov * Math.PI / 360));
}
window.addEventListener('resize', resize);
resize();

let filmStart = null, lastNow = __now(), frames = 0;      // the clock starts with the first animated frame, not with the build
// If the first seconds run slowly (integrated GPU, very high resolution), trade resolution for frame rate.
let perfT = 0, perfN = 0, perfStage = 0, perfDone = false;
function perfWatch(dt) {
  if (perfDone || dt > 0.5) return;                       // ignore hitches: tab switches, shader compiles
  perfT += dt; perfN++;
  if (perfN < 45) return;
  const avg = perfT / perfN;
  perfT = 0; perfN = 0;
  if (avg < 0.021) { perfDone = true; return; }           // comfortably fast: stop watching
  if (avg > 0.034) {
    if (perfStage === 0) { renderer.setPixelRatio(1); resize(); perfStage = 1; }
    else if (perfStage === 1) {
      sun.shadow.mapSize.set(2048, 2048);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      perfStage = 2;
    } else { perfStage = 3; perfDone = true; }            // last resort: shadow map every other frame (see shadowBudget)
  }
}
let shadowSkip = false;
function shadowBudget() {
  if (perfStage < 3) return true;
  shadowSkip = !shadowSkip;
  return !shadowSkip;
}
function frame(now) {
  __raf(frame);
  perfWatch((now - lastNow) / 1000); lastNow = now;
  if (filmStart === null) filmStart = now;
  update(FIXED_T !== null ? FIXED_T : (now - filmStart) / 1000);
  controls.update();
  renderer.render(scene, camera);
  frames++;
}
window.addEventListener('keydown', (e) => { if (e.key === 'r' || e.key === 'R') filmStart = __now(); });   // replay the landing
window.addEventListener('pointerdown', () => { if (filmStart === null) filmStart = __now(); });

const buildMs = __now() - T_BOOT;         // scene construction, before the first render compiles shaders
update(0);
renderer.render(scene, camera);
if (!SHOT && FIXED_T === null) __raf(frame);

// hooks for automated capture
window.__ufo = {
  ready: true,
  setTime(t) { const s = __now(); update(t); renderer.render(scene, camera); return __now() - s; },
  state(t) { const P = pose(t); return { t, x: 0, z: 0, y: P.y, yaw: P.yaw, tiltX: P.tiltX, tiltZ: P.tiltZ, leg: P.leg, beam: P.beam }; },
  info() { return { buildMs: Math.round(buildMs), frames, y: +rig.position.y.toFixed(3), pixelRatio: renderer.getPixelRatio(), shadow: sun.shadow.mapSize.x, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs.length }; },
};


// ---------------------------------------------------------------------------
//  Film hooks (added by tools/build-video.mjs): one rendered frame of the scene
//  at scene time t (seconds) seen from an explicit camera. Everything is static
//  in this build, so a depth pre-pass lets the colour pass shade each pixel once.
// ---------------------------------------------------------------------------
const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
let frameNo = 0;
const deferred = [];
scene.traverse((o) => {
  if (!o.isMesh || !o.material) return;
  if (o.material.transparent || o.material.depthWrite === false) deferred.push(o);                 // glass, beams, sky: colour pass only
  else if (o.isInstancedMesh && o.geometry.attributes.aFol && o.count > 20) deferred.push(o);        // trees and shrubs: one pass is cheaper than two
});
window.__film = {
  frame(t, v) {
    camera.position.set(v.p[0], v.p[1], v.p[2]);
    camera.lookAt(v.t[0], v.t[1], v.t[2]);
    if (camera.fov !== v.fov) { camera.fov = v.fov; camera.updateProjectionMatrix(); }
    update(t);
    if (v.cheap && (frameNo++ & 1)) renderer.shadowMap.needsUpdate = false;   // shots that barely show the shadow: redraw it every other frame
    for (const o of deferred) o.visible = false;
    scene.overrideMaterial = depthOnly;
    renderer.render(scene, camera);                 // depth only; also redraws the shadow map when update() asked for it
    scene.overrideMaterial = null;
    for (const o of deferred) o.visible = true;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
  },
};

})();
