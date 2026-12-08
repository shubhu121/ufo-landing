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
  renderer.shadowMap.needsUpdate = (SHOT || t < 9.5) && shadowBudget();   // sun and forest are static: redraw only while the craft or pebbles move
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

let filmStart = null, lastNow = performance.now(), frames = 0;      // the clock starts with the first animated frame, not with the build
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
  requestAnimationFrame(frame);
  perfWatch((now - lastNow) / 1000); lastNow = now;
  if (filmStart === null) filmStart = now;
  update(FIXED_T !== null ? FIXED_T : (now - filmStart) / 1000);
  controls.update();
  renderer.render(scene, camera);
  frames++;
}
window.addEventListener('keydown', (e) => { if (e.key === 'r' || e.key === 'R') filmStart = performance.now(); });   // replay the landing
window.addEventListener('pointerdown', () => { if (filmStart === null) filmStart = performance.now(); });

const buildMs = performance.now() - T_BOOT;         // scene construction, before the first render compiles shaders
update(0);
renderer.render(scene, camera);
if (!SHOT && FIXED_T === null) requestAnimationFrame(frame);

// hooks for automated capture
window.__ufo = {
  ready: true,
  setTime(t) { const s = performance.now(); update(t); renderer.render(scene, camera); return performance.now() - s; },
  state(t) { const P = pose(t); return { t, x: 0, z: 0, y: P.y, yaw: P.yaw, tiltX: P.tiltX, tiltZ: P.tiltZ, leg: P.leg, beam: P.beam }; },
  info() { return { buildMs: Math.round(buildMs), frames, y: +rig.position.y.toFixed(3), pixelRatio: renderer.getPixelRatio(), shadow: sun.shadow.mapSize.x, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs.length }; },
};
