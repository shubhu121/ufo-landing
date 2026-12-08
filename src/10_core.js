// ============================================================================
//  ARRIVAL — a UFO landing sequence in a daytime forest clearing
//  Three.js r187 · one file · no textures, no assets, no post-processing
//  Everything you see is geometry, lights, materials and GLSL.
// ============================================================================

// ---------------------------------------------------------------------------
//  Core — parameters, deterministic random, renderer, camera, controls
// ---------------------------------------------------------------------------
const T_BOOT = performance.now();
const Q = new URLSearchParams(location.search);
const SHOT = Q.has('shot');                                      // headless capture: render on demand
const FIXED_T = Q.has('t') ? parseFloat(Q.get('t')) : null;      // freeze the film at t seconds
const SHADOW_SIZE = Q.has('shadow') ? parseInt(Q.get('shadow'), 10) : 4096;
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
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: SHOT });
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
