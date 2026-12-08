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
