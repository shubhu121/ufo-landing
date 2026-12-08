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
    const segs = Math.max(4, Math.round(lerp(18, 8, t) * detail)) * 2;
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
    const count = Math.round(190 * (b.r / 1.5) ** 2 * (o.density || 1));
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
    addLeafCloud(g, rng, cc, r, r * 1.2, r, Math.round(175 * (r / 0.8) ** 2), 0.23, PAL.birchDark, PAL.birchLight, { shell: true, up: 0.25, droop: true, sway: 0.2 + 0.25 * t, core: false });
  }
  addLeafCloud(g, rng, c, crownR * 0.42, H * 0.22, crownR * 0.42, 0, 0.23, PAL.birchDark, PAL.birchLight, { sway: 0.3, coreDetail: 1 });
  return g.finish();
}

function buildShrub(seed, R) {
  const g = new GeoBuilder(), rng = mulberry32(seed);
  const c = new THREE.Vector3(0, R * 0.55, 0);
  addLeafCloud(g, rng, c, R, R * 0.7, R, Math.round(190 * R * R + 60), 0.21, PAL.shrubDark, PAL.shrubLight, { shell: true, up: 0.75, sway: 0.05 });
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
