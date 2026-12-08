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
