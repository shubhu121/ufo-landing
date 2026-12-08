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

const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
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
      float microH(vec2 p) {
        float r = length(p);
        float h = vnoise(p * 6.0) * 0.020 + vnoise(p * 21.0) * 0.006;
        h -= grooves(p, r, 0.02) * 0.022;
        return h;
      }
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
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float dist = length(cameraPosition - vWPos);
        float e = max(0.012, dist * 0.0025);
        float h0 = microH(vWPos.xz);
        vec3 bump = vec3(-(microH(vWPos.xz + vec2(e, 0.0)) - h0) / e, 0.0, -(microH(vWPos.xz + vec2(0.0, e)) - h0) / e);
        bump *= 1.0 - smoothstep(20.0, 55.0, dist);
        normal = normalize((viewMatrix * vec4(normalize(vWNrm + bump), 0.0)).xyz);
      }`);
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
