// ---------------------------------------------------------------------------
//  Sky, image-based light, sun, fill and the cyan practical
// ---------------------------------------------------------------------------
const GLSL_NOISE = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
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

const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x54452f, 0.95);   // sky / ground bounce fill
scene.add(hemi);

const cyanLight = new THREE.PointLight(0x4fe3ff, 0, 16, 1.6);        // energy practical under the craft
scene.add(cyanLight);
