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

const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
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
        transformed.x += s1 * aFol.y * 0.22;                                       // slow sway of the whole crown
        transformed.z += cos(uTime * 0.7 + ph * 1.3) * aFol.y * 0.16;
        transformed += normal * aFol.x * sin(uTime * 2.6 + aFol.z * 3.0 + ph) * 0.012;   // leaf flutter
      }`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;')
    .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>' + GLSL_SUNLEAF('0.5', '0.8', 'clamp( 0.5 - 0.6 * ndl, 0.0, 1.0 )', '1.1'));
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
