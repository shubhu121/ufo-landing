// ---------------------------------------------------------------------------
//  Ground cover — grass, rocks, roots, dead wood, the far forest
// ---------------------------------------------------------------------------
const grassBlade = new THREE.BufferGeometry();
grassBlade.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.36, 0.5, 0, 0.36, 0.5, 0, 0, 1, 0], 3));
grassBlade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
grassBlade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);

const grassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0, side: THREE.DoubleSide });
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
        vec2 bend = vec2(0.80, 0.60) * gust * 0.16 + vec2(cos(aBlade.z), sin(aBlade.z)) * aBlade.y;
        vec2 rel = root.xz; float rd = length(rel);
        bend += rel / max(rd, 0.001) * uPush * smoothstep(4.8, 0.8, rd) * 0.8;      // downwash from the craft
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
    .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>' + GLSL_SUNLEAF('1.0', '0.4', '1.0', '0.7'));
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
  mesh.count = n;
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
  const mat = new THREE.MeshStandardMaterial({ color: 0x8f918c, roughness: 0.93, metalness: 0 });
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
  for (let i = 0; i < 1300; i++) {
    const rad = 21 + Math.pow(rnd(), 1.25) * 85, a = rnd() * TAU, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const phi = ringAngle(x, z);
    const open = smoothstep(0.35, 0.8, Math.cos(phi - PHI_SUN + 0.2));          // denser where the valley opens
    if (rnd() > 0.42 + 0.5 * open) continue;
    const s = rr(0.8, 1.45), t = { x, z, y: groundH(x, z) - 0.2, s, rot: rnd() * TAU, tint: rr(0.8, 1.1) };
    (rnd() < 0.82 ? farConifer : farBroad).push(t);
  }
  instanced(buildSpruce(91, 9.5, 2.0, 6, 0.3), foliageMat, farConifer, false).receiveShadow = false;
  instanced(buildFarBroadleaf(), foliageMat, farBroad, false).receiveShadow = false;
}
