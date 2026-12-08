// Build the HyperFrames composition's scene script from the scene source.
//   node tools/build-video.mjs
// - concatenates src/[1-6]*.js into one IIFE (same as build.sh)
// - forces capture mode (no animation loop) and neutralises the clock / rAF calls the film lint forbids
// - adds window.__film.frame(sceneTime, view): the director seeks it once per video frame
// - applies the film-only economies below. The scene is rendered by software GL here (about 30 s
//   per 720p frame as shipped), so the film trades a little richness for a frame time that makes
//   a full render possible: matte (Lambert) foliage, grass, rocks and ground; no wind; a depth
//   pre-pass so hidden leaves are never shaded; a smaller shadow map that is only redrawn while
//   the craft is still moving; fewer blades and far trees. The UFO itself is untouched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');
const outDir = path.join(root, 'video', 'assets');
fs.mkdirSync(outDir, { recursive: true });

let code = fs.readdirSync(srcDir).filter(f => /^[1-6].*\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(srcDir, f), 'utf8')).join('\n');

const swap = (from, to) => {
  if (!code.includes(from)) throw new Error('anchor not found: ' + from);
  code = code.split(from).join(to);
};
const swapRe = (re, to) => {
  if (!re.test(code)) throw new Error('pattern not found: ' + re);
  code = code.replace(re, to);
};

swap("const SHOT = Q.has('shot');", 'const SHOT = true;');
swap('antialias: true,', 'antialias: /[?&]aa=1/.test(location.search),');   // software GL: no MSAA by default, ?aa=1 turns it on
swap("const SHADOW_SIZE = Q.has('shadow') ? parseInt(Q.get('shadow'), 10) : 4096;", "const SHADOW_SIZE = Q.has('shadow') ? parseInt(Q.get('shadow'), 10) : 1024;");
swap('requestAnimationFrame(frame)', '__raf(frame)');
swap('performance.now()', '__now()');

// --- film economies -------------------------------------------------------------------------
swap("const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });",
     "const groundMat = new THREE.MeshLambertMaterial({ color: 0xffffff });");
swap("const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });",
     "const foliageMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });");
swap("const grassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0, side: THREE.DoubleSide });",
     "const grassMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });");
swap("const mat = new THREE.MeshStandardMaterial({ color: 0x8f918c, roughness: 0.93, metalness: 0 });",
     "const mat = new THREE.MeshLambertMaterial({ color: 0x8f918c });");
swap("const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x54452f, 0.95);", "const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x54452f, 1.25);");   // stands in for the image-based fill Lambert does not get
swapRe(/#include <lights_fragment_begin>' \+ GLSL_SUNLEAF\([^\n]*\)\);/g, "#include <lights_fragment_begin>');");   // no leaf translucency
swapRe(/^.*transformed\.x \+= s1 \* aFol\.y.*\n/m, '');
swapRe(/^.*transformed\.z \+= cos\(uTime \* 0\.7 \+ ph \* 1\.3\).*\n/m, '');
swapRe(/^.*transformed \+= normal \* aFol\.x.*\n/m, '');
swap('vec2 bend = vec2(0.80, 0.60) * gust * 0.16 + vec2(cos(aBlade.z), sin(aBlade.z)) * aBlade.y;', 'vec2 bend = vec2(cos(aBlade.z), sin(aBlade.z)) * aBlade.y;');
swapRe(/^.*vec2 rel = root\.xz; float rd = length\(rel\);.*\n/m, '');
swapRe(/^.*bend \+= rel \/ max\(rd, 0\.001\).*\n/m, '');
swap('renderer.shadowMap.needsUpdate = (SHOT || t < 9.5) && shadowBudget();', 'renderer.shadowMap.needsUpdate = t < 9.2;');
swap('mesh.count = n;', 'mesh.count = Math.floor(n * 0.6);');
swap('for (let i = 0; i < 1300; i++) {', 'for (let i = 0; i < 500; i++) {');
swap('buildSpruce(91, 9.5, 2.0, 6, 0.3)', 'buildSpruce(91, 9.5, 2.0, 5, 0.26)');
// about half the leaves and bough segments on the trees (software vertex processing costs ~6 s per million triangles)
swap('const count = Math.round(190 * (b.r / 1.5) ** 2 * (o.density || 1));', 'const count = Math.round(100 * (b.r / 1.5) ** 2 * (o.density || 1));');
swap('Math.round(175 * (r / 0.8) ** 2)', 'Math.round(105 * (r / 0.8) ** 2)');
swap('Math.round(190 * R * R + 60)', 'Math.round(110 * R * R + 40)');
swap('const segs = Math.max(4, Math.round(lerp(18, 8, t) * detail)) * 2;', 'const segs = Math.max(4, Math.round(lerp(18, 8, t) * detail * 0.7)) * 2;');
// cheaper ground: fewer noise octaves, no groove bump
swap('for (int i = 0; i < 4; i++) { s += a * vnoise(p);', 'for (int i = 0; i < 2; i++) { s += a * vnoise(p);');
swapRe(/float microH\(vec2 p\) \{[^}]*\}/, 'float microH(vec2 p) { return vnoise(p * 6.0) * 0.020; }');
swapRe(/'#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n[\s\S]*?\n      \}`\);/, "'#include <normal_fragment_maps>', '#include <normal_fragment_maps>');");   // no per-pixel bump

const hooks = `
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
`;

fs.writeFileSync(path.join(outDir, 'scene.js'), `(function () {
'use strict';
const __raf = function () {};
const __now = function () { return 0; };
${code}
${hooks}
})();
`);
fs.copyFileSync(path.join(root, 'vendor', 'three.iife.min.js'), path.join(outDir, 'three.iife.min.js'));
console.log('video/assets/scene.js', fs.statSync(path.join(outDir, 'scene.js')).size, 'bytes');
