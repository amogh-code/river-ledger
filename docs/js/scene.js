// The model of the basin: real terrain, rivers as ribbons whose width is their flow.
import * as THREE from '../vendor/three.module.min.js';

export const EX = 6; // heights are drawn six times taller than life
const MPX = 74.7;    // metres per map pixel on the ground
export const INK = { ground: '#BCC7CB', shadow: '#A7B4B9', plaster: '#F6F6F2', deep: '#8D9AA3', water: '#1D2FA8', dry: '#9FB0C6', loss: '#D11F2F', gain: '#E8A200', paddy: '#3C8D45', stubble: '#D8CDB0' };
const C = (h) => new THREE.Color(h).convertLinearToSRGB(); // colours are written to the screen as they are named

const loadImage = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not load ' + src)); i.src = src; });
async function pixels(src) {
  const i = await loadImage(src), c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height);
}
async function heightTexture(src) {
  const p = await pixels(src), n = p.width * p.height, z = new Float32Array(n), a = new Uint16Array(n * 2), h = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < n; i++) { z[i] = (p.data[4 * i] * 256 + p.data[4 * i + 1]) / 2; a[2 * i] = h(z[i]); a[2 * i + 1] = h(p.data[4 * i + 2] / 255); }
  const t = new THREE.DataTexture(a, p.width, p.height, THREE.RGFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return { t, z, w: p.width, h: p.height };
}
const picture = (img) => { const t = new THREE.Texture(img); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t; };

export async function createScene(canvas, { map, net, base = 'data/', small = false }) {
  const { W, H } = map, X = (px) => (px - W / 2) / 100, Z = (py) => (py - H / 2) / 100, Y = (m) => (m * EX) / (MPX * 100);
  const [hgt, shadeImg, lakePx] = await Promise.all([heightTexture(base + 'height.png'), loadImage(base + 'shade.webp'), pixels(base + 'lakes.png')]);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.setClearColor(new THREE.Color(INK.ground).convertLinearToSRGB(), 1);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.05, 400);
  const elev = (px, py) => { // metres above the sea
    const x = Math.min(hgt.w - 1.001, Math.max(0, px / 4 - 0.5)), y = Math.min(hgt.h - 1.001, Math.max(0, py / 4 - 0.5)), i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * hgt.w + i;
    return (hgt.z[k] * (1 - u) + hgt.z[k + 1] * u) * (1 - v) + (hgt.z[k + hgt.w] * (1 - u) + hgt.z[k + hgt.w + 1] * u) * v;
  };

  // ---- terrain in 16 pieces, each swapped for a finer one when the camera comes close
  const shade = picture(shadeImg), lakeTex = new THREE.DataTexture(new Uint8Array(lakePx.data), lakePx.width, lakePx.height, THREE.RGBAFormat); lakeTex.minFilter = lakeTex.magFilter = THREE.LinearFilter; lakeTex.needsUpdate = true;
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
  const shared = { uLake: { value: lakeTex }, uFull: { value: new Float32Array(6).fill(0.8) }, uL: { value: [blank, blank, blank] }, uLB: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uLv: { value: new Float32Array(3) }, uLm: { value: new Float32Array(3) }, uWater: { value: C(INK.water) }, uWhite: { value: C(INK.plaster) }, uDeep: { value: C(INK.deep) }, uSize: { value: new THREE.Vector2(W, H) }, uDim: { value: 0 } };
  const vert = `uniform vec4 uRect,uHR; uniform sampler2D uH; uniform vec2 uSize; varying vec2 vP; varying vec2 vHuv;
    void main(){ vP=uRect.xy+uv*uRect.zw; vHuv=(vP-uHR.xy)/uHR.zw; float h=textureLod(uH,vHuv,0.).r; gl_Position=projectionMatrix*viewMatrix*vec4((vP.x-uSize.x*.5)/100.,h*${(EX / (MPX * 100)).toFixed(8)},(vP.y-uSize.y*.5)/100.,1.);}`;
  const frag = `precision highp float; uniform sampler2D uH,uS,uLake; uniform sampler2D uL[3]; uniform vec4 uLB[3]; uniform float uLv[3],uLm[3],uFull[6]; uniform vec4 uSR; uniform vec3 uWater,uWhite,uDeep; uniform vec2 uSize; uniform float uDim; varying vec2 vP,vHuv;
    float lk(int i){ return 0.; }
    void main(){ if(texture2D(uH,vHuv).g<.5) discard; float s=texture2D(uS,(vP-uSR.xy)/uSR.zw).r; vec3 c=mix(uDeep,uWhite,smoothstep(.30,.84,s));
      vec4 k=texture2D(uLake,vP/uSize); float id=floor(texture2D(uLake,(floor(vP/4.)+.5)*4./uSize).g*255.+.5);
      if(id>.5){ float f=0.; for(int i=0;i<6;i++) if(abs(id-float(i+1))<.5) f=uFull[i]; float d=f*220./255.-k.r; float a=clamp(d/fwidth(k.r)+.5,0.,1.); if(k.r<.95) c=mix(mix(c,vec3(.80,.76,.66),step(k.r,.88)*.85),uWater,a); }
      #define USER(i) { vec2 q=(vP-uLB[i].xy)/uLB[i].zw; if(uLm[i]>0. && q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.){ float v=texture2D(uL[i],q).r*255./1.6; float fw=max(fwidth(v),.5); c=mix(c,mix(c,vec3(.80,.76,.66),.8),clamp((uLm[i]-v)/fw+.5,0.,1.)); c=mix(c,uWater,clamp((uLv[i]-v)/fw+.5,0.,1.)*step(.001,uLv[i])); } }
      USER(0) USER(1) USER(2)
      gl_FragColor=vec4(mix(c,uWhite,uDim),1.);}`;
  const div = small ? 2 : 1, gLow = new THREE.PlaneGeometry(1, 1, 212 / div, 168 / div), gHigh = new THREE.PlaneGeometry(1, 1, 424 / div, 336 / div);
  for (const g of [gLow, gHigh]) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setY(i, 1 - u.getY(i)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); const q = g.index.array; for (let i = 0; i < q.length; i += 3) { const t = q[i]; q[i] = q[i + 1]; q[i + 1] = t; } }
  const world = new THREE.Vector4(0, 0, W, H), TW = W / 4, TH = H / 4, chunks = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    let any = false; for (let a = 0; a < 20 && !any; a++) for (let b = 0; b < 20; b++) { const k = (((j + b / 20) * TH) / 4 | 0) * hgt.w + (((i + a / 20) * TW) / 4 | 0); if (hgt.z[k] >= 0 && THREE.DataUtils.fromHalfFloat(hgt.t.image.data[2 * k + 1]) > 0.5) { any = true; break; } }
    if (!any) continue;
    const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide, uniforms: { ...shared, uH: { value: hgt.t }, uHR: { value: world }, uS: { value: shade }, uSR: { value: world }, uRect: { value: new THREE.Vector4(i * TW, j * TH, TW, TH) } } });
    const m = new THREE.Mesh(gLow, mat); m.frustumCulled = false; scene.add(m); chunks.push({ i, j, m, state: 0 });
  }
  async function refine(c) {
    c.state = 1;
    try {
      const [h, s] = await Promise.all([heightTexture(`${base}tiles/h${c.i}${c.j}.png`), loadImage(`${base}tiles/s${c.i}${c.j}.webp`)]);
      const u = c.m.material.uniforms, r = new THREE.Vector4(c.i * TW, c.j * TH, TW, TH); u.uS.value = picture(s); u.uSR.value = r; u.uH.value = h.t; u.uHR.value = new THREE.Vector4(c.i * TW, c.j * TH, TW + 2, TH + 2); c.m.geometry = gHigh; c.state = 2; dirty = true;
    } catch { c.state = 3; }
  }

  // ---- the cut edge of the model, and its shadow on the table
  const ring = map.outline, BASE = -0.9;
  { const p = [], col = [], a = C('#E2E3DE'), b = C('#AEB7BA'), v = new THREE.Color();
    for (let k = 0; k + 1 < ring.length; k++) { const [x0, y0] = ring[k], [x1, y1] = ring[k + 1], A = [X(x0), Y(elev(x0, y0)) + 0.004, Z(y0)], B = [X(x1), Y(elev(x1, y1)) + 0.004, Z(y1)];
      p.push(...A, A[0], BASE, A[2], ...B, ...B, A[0], BASE, A[2], B[0], BASE, B[2]); const l = Math.hypot(x1 - x0, y1 - y0) || 1, f = 0.5 + 0.5 * ((x1 - x0) * 0.8 + (y1 - y0) * -0.6) / l; v.copy(b).lerp(a, f); for (let q = 0; q < 6; q++) col.push(v.r, v.g, v.b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    const sh = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(X(x), -Z(y)))), sg = new THREE.ShapeGeometry(sh); sg.rotateX(-Math.PI / 2); const sm = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: C(INK.shadow) })); sm.position.set(1.1, BASE - 0.01, 0.9); scene.add(sm); }

  // ---- ribbons
  const R = net.reaches, n = R.length, ribbons = []; // {xy, a, b, thin}
  R.forEach((r, i) => ribbons.push({ xy: r.xy, a: i, b: r.down >= 0 && r.area > 0.55 * R[r.down].area ? r.down : i, k: 1 }));
  const extra = []; // delta branches and canals, driven by who gets water
  const eastward = (xy) => (xy[0][0] <= xy[xy.length - 1][0] ? xy : [...xy].reverse());
  const total = {}; map.delta.forEach((d) => { total[d.name] = d.xy.reduce((s, q) => s + q.length, 0); });
  const SHARE = { Kaveri: 0.2, Kollidam: 1, 'Vennar River': 0.3, Vennar: 0.3, 'Vettar River': 0.16, Vettar: 0.16, Kudamuruti: 0.12, 'Arasalar River': 0.1, 'Vanjiyar River': 0.08, 'Pamani River': 0.1, 'Koraiyar River': 0.1, 'Mudikondan River': 0.06, 'Veeracholan River': 0.05, 'Mulliyar River': 0.06, 'Harichandranadi River': 0.05 };
  map.delta.forEach((d) => { const s = SHARE[d.name] ?? 0.03; const id = n + extra.length; extra.push({ from: d.name === 'Kollidam' ? 'sea' : 'delta', share: s }); d.xy.forEach((q) => ribbons.push({ xy: eastward(q), a: id, b: id, k: 0.9 })); });
  for (const k in map.canals) { const id = n + extra.length; extra.push({ from: k, share: k === 'delta' ? 0.15 : 0.6 }); map.canals[k].forEach((q) => ribbons.push({ xy: q, a: id, b: id, k: 0.8 })); }
  const N = n + extra.length, flowTex = new THREE.DataTexture(new Float32Array(N * 2), N, 2, THREE.RedFormat, THREE.FloatType); flowTex.needsUpdate = true;
  const pos = [], dir = [], inf = [], idx = [];
  for (const rb of ribbons) {
    const pts = []; for (let k = 0; k < rb.xy.length; k++) { const p = rb.xy[k]; if (k) { const o = rb.xy[k - 1], L = Math.hypot(p[0] - o[0], p[1] - o[1]), m = Math.max(1, Math.round(L / 14)); for (let q = 1; q < m; q++) pts.push([o[0] + ((p[0] - o[0]) * q) / m, o[1] + ((p[1] - o[1]) * q) / m]); } pts.push(p); }
    if (pts.length < 2) continue; let len = 0; const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push((len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])));
    for (let k = 0; k < pts.length; k++) { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, v = pos.length / 3;
      for (const s of [-1, 1]) { pos.push(X(pts[k][0]), Y(elev(pts[k][0], pts[k][1])) + 0.012, Z(pts[k][1])); dir.push(-dz * s, dx * s, s); inf.push(rb.a, rb.b, cum[k] / len, cum[k] / 100); }
      if (k) idx.push(v - 2, v - 1, v, v, v - 1, v + 1); }
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3)); rg.setAttribute('aInf', new THREE.Float32BufferAttribute(inf, 4)); rg.setIndex(idx); rg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  const ru = { uF: { value: flowTex }, uN: { value: N }, uPx: { value: 0.02 }, uT: { value: 0 }, uWater: { value: C(INK.water) }, uDry: { value: C(INK.dry) }, uLoss: { value: C(INK.loss) }, uGain: { value: C(INK.gain) }, uAmt: { value: 1 } };
  const ribbon = (mode, bias) => new THREE.ShaderMaterial({ uniforms: { ...ru, uMode: { value: mode } }, side: THREE.DoubleSide, vertexShader: `attribute vec3 aDir; attribute vec4 aInf; uniform sampler2D uF; uniform float uN,uPx,uMode; varying float vS,vD,vQ,vX;
    float f(float i,float r){ return texelFetch(uF,ivec2(int(i+.5),int(r)),0).r; }
    float w(float q){ return .6+.2*sqrt(q)*(q>1.?1.:q); }
    void main(){ float m=smoothstep(.35,1.,aInf.z)*.999; float A=mix(f(aInf.x,0.),f(aInf.y,0.),m), B=mix(f(aInf.x,1.),f(aInf.y,1.),m); float lo=min(A,B),hi=max(A,B); vX=(A-B)/(hi+.5)*step(1.2,hi-lo);
      float q=uMode<.5?hi:lo; vQ=q; vS=aDir.z; vD=aInf.w; float hw=w(q); if(uMode<.5) hw=abs(vX)>.015?max(hw,w(lo)+1.7):0.; vec3 p=position+vec3(aDir.x,0.,aDir.y)*hw*uPx; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); gl_Position.z-=${bias.toFixed(5)}*gl_Position.w; }`,
    fragmentShader: `precision highp float; uniform vec3 uWater,uDry,uLoss,uGain; uniform float uMode,uT,uPx; varying float vS,vD,vQ,vX; void main(){ if(uMode<.5){ if(abs(vX)<.015) discard; gl_FragColor=vec4(vX>0.?uLoss:uGain,1.); } else { vec3 c=mix(uDry,uWater,smoothstep(.3,6.,vQ)); float d=fract(vD/(uPx*26.)-uT); float b=smoothstep(.0,.04,d)*smoothstep(.34,.30,d)*step(abs(vS),.36)*step(14.,vQ); c=mix(c,vec3(.62,.70,.96),b*.75); gl_FragColor=vec4(c,1.);} }` });
  const under = new THREE.Mesh(rg, ribbon(0, 0.0018)), over = new THREE.Mesh(rg, ribbon(1, 0.0024)); under.renderOrder = 1; over.renderOrder = 2; under.frustumCulled = over.frustumCulled = false; scene.add(under, over);
  { // state line, dashed
    const p = []; for (const l of map.state) { let on = 0; for (let k = 1; k < l.length; k++) { const a = l[k - 1], b = l[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(L / 10)); for (let q = 0; q < m; q++, on++) if (on % 3) for (const f of [q / m, (q + 1) / m]) { const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f; p.push(X(x), Y(elev(x, y)) + 0.03, Z(y)); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: C('#5B6972') }))); }

  // ---- farm squares: one is 1,000 hectares, drawn at true size
  const farms = {}, side = (map.side / 100) * 0.8, pg = new THREE.BoxGeometry(side, 0.05, side); pg.translate(0, 0.02, 0);
  { const s = pg.attributes.normal, c = []; for (let i = 0; i < s.count; i++) { const v = s.getY(i) > 0.5 ? 1 : 0.72; c.push(v, v, v); } pg.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); }
  const mtx = new THREE.Matrix4(), quat = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), v3 = new THREE.Vector3(), up3 = new THREE.Vector3(0, 1, 0), nn = new THREE.Vector3(), COL = { fed: C(INK.paddy), lost: C(INK.loss), gain: C(INK.gain), bare: C(INK.stubble) };
  const placePlots = (m, list) => { list.forEach(([x, y], i) => { const e = elev(x, y), gx = (elev(x + 16, y) - elev(x - 16, y)) / 32, gy = (elev(x, y + 16) - elev(x, y - 16)) / 32; nn.set((-gx * EX) / MPX, 1, (-gy * EX) / MPX).normalize(); quat.setFromUnitVectors(up3, nn); mtx.compose(v3.set(X(x), Y(e) + 0.012, Z(y)), quat, one); m.setMatrixAt(i, mtx); m.setColorAt(i, COL.bare); }); m.instanceMatrix.needsUpdate = true; m.count = list.length; };
  for (const k in map.plots) { const m = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ vertexColors: true }), map.plots[k].length); m.frustumCulled = false; placePlots(m, map.plots[k]); scene.add(m); farms[k] = m; }
  function setFarm(k, fed, lost, gain) { const m = farms[k]; if (!m) return; const a = Math.round(fed), b = a + Math.round(gain), c = b + Math.round(lost), sig = a * 1e6 + b * 1e3 + c; if (m.userData.sig === sig) return; m.userData.sig = sig; for (let i = 0; i < m.count; i++) m.setColorAt(i, i < a ? COL.fed : i < b ? COL.gain : i < c ? COL.lost : COL.bare); m.instanceColor.needsUpdate = true; dirty = true; }

  // ---- cities
  const solid = (col, top) => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); const s = g.attributes.normal, c = []; const a = C(col), b = C(top || col); for (let i = 0; i < s.count; i++) { const f = s.getY(i) > 0.5 ? 1 : s.getX(i) > 0.5 || s.getZ(i) > 0.5 ? 0.62 : 0.8, q = f === 1 ? b : a; c.push(q.r * f, q.g * f, q.b * f); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true })); };
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const town = (p, count, spread, tall) => { for (let i = 0; i < count; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * spread, x = p[0] + Math.cos(a) * r, y = p[1] + Math.sin(a) * r, b = solid('#5E6B78', '#8794A0'); b.position.set(X(x), Y(elev(x, y)), Z(y)); b.scale.set(0.13 + rnd() * 0.1, (0.12 + rnd() * tall) * (1 - (r / spread) * 0.6), 0.13 + rnd() * 0.1); b.rotation.y = 0.3; scene.add(b); } };
  town(map.places.bengaluru, 42, 150, 0.8); town(map.places.mysuru, 9, 50, 0.32); town(map.places.tiruchi, 7, 45, 0.26); town(map.places.thanjavur, 5, 32, 0.22); town(map.places.erode, 5, 36, 0.22);

  // ---- dams: real ones, and yours
  const wallAt = (px, py, ang, len, m, col, top) => { const b = solid(col, top); b.position.set(X(px), Y(elev(px, py)) - 0.02, Z(py)); b.rotation.y = -ang; b.scale.set(len, m, 0.05); scene.add(b); return b; };
  for (const k in map.reservoirs) { const w = map.reservoirs[k].wall, r = R[net.key[k]], a = r.xy[Math.max(0, r.xy.length - 4)]; wallAt(w[0], w[1], Math.atan2(w[1] - a[1], w[0] - a[0]) + Math.PI / 2, 0.5, 0.16, '#6E7A84', '#3A4650'); }
  const mine = [], heavy = matchMedia('(prefers-reduced-motion: reduce)').matches ? null : new Map(); // a new wall rises, overshoots and settles; taller ones are slower
  async function lakeTexture(i) { const p = await pixels(`${base}lakes/${i}.png`), t = new THREE.DataTexture(new Uint8Array(p.data), p.width, p.height, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
  const cache = new Map();
  async function setDams(list) { // [{reach, height, angle, crest}]
    mine.splice(0).forEach((m) => scene.remove(m)); for (let i = 0; i < 3; i++) shared.uLm.value[i] = 0;
    for (let i = 0; i < Math.min(3, list.length); i++) { const d = list[i], s = R[d.reach].site; if (!cache.has(d.reach)) cache.set(d.reach, await lakeTexture(d.reach).catch(() => blank));
      shared.uL.value[i] = cache.get(d.reach); shared.uLB.value[i].set(s.box[0], s.box[1], s.box[2] - s.box[0], s.box[3] - s.box[1]); shared.uLm.value[i] = d.height;
      const w = wallAt(s.x, s.y, d.angle, Math.max(0.09, (d.crest / MPX / 100) * 1.25), 0.05 + Y(d.height) * 1.25, '#C2CAD0', INK.ink || '#17222B'); w.position.y = Y(s.base) - 0.03; w.scale.z = 0.022; mine.push(w);
      if (heavy) { const h = heavy.get(d.reach) || { y: 0.01, v: 0 }; h.to = w.scale.y; h.k = 260 / (1 + d.height / 60); heavy.set(d.reach, h); w.userData.h = h; w.scale.y = Math.max(0.01, h.y); } }
    if (heavy) for (const k of heavy.keys()) if (!list.some((d) => d.reach === k)) heavy.delete(k);
    dirty = true;
  }
  const setLevels = (v) => { for (let i = 0; i < 3; i++) shared.uLv.value[i] = v[i] || 0; dirty = true; };
  const setLakes = (v) => { for (let i = 0; i < 6; i++) shared.uFull.value[i] = v[i]; dirty = true; };
  function setFlow(A, B, exA, exB) { const d = flowTex.image.data; d.set(A, 0); d.set(B, N); extra.forEach((e, k) => { d[n + k] = (exA[e.from] || 0) * e.share; d[N + n + k] = (exB[e.from] || 0) * e.share; }); flowTex.needsUpdate = true; dirty = true; }

  // your diversion: an arc from the river to where the water goes
  const arcs = []; function setArcs(list) { arcs.splice(0).forEach((m) => scene.remove(m)); for (const a of list) { const p0 = new THREE.Vector3(X(a.from[0]), Y(elev(...a.from)) + 0.05, Z(a.from[1])), p2 = new THREE.Vector3(X(a.to[0]), Y(elev(...a.to)) + 0.1, Z(a.to[1])), L = p0.distanceTo(p2), p1 = p0.clone().add(p2).multiplyScalar(0.5); p1.y += 0.3 + L * 0.35; const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p0, p1, p2), 40, 0.035 + 0.011 * Math.sqrt(a.q), 8), new THREE.MeshBasicMaterial({ color: C(INK.gain) })); scene.add(m); arcs.push(m); } dirty = true; }

  // ---- camera
  const view = { x: 1, z: 1, d: 100, az: 0, el: 0.95 }, goal = { ...view }; let fly = null, dirty = true, Wd = 1, Hd = 1, inset = { l: 0, r: 0, t: 0, b: 0 };
  function apply() {
    const y = Y(elev(view.x * 100 + W / 2, view.z * 100 + H / 2)) * Math.min(1, 40 / view.d), c = Math.cos(view.el), s = Math.sin(view.el);
    cam.position.set(view.x + Math.sin(view.az) * c * view.d, y + s * view.d, view.z + Math.cos(view.az) * c * view.d); cam.lookAt(view.x, y, view.z); cam.near = view.d * 0.05; cam.far = view.d * 4 + 60;
    const iw = Wd - inset.l - inset.r, ih = Hd - inset.t - inset.b; cam.aspect = Wd / Hd; cam.setViewOffset(Wd, Hd, -(inset.l + iw / 2 - Wd / 2), -(inset.t + ih / 2 - Hd / 2), Wd, Hd); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    ru.uPx.value = ((2 * Math.tan((cam.fov * Math.PI) / 360) * view.d) / Hd) * (Hd < 700 ? 0.85 : 1);
    if (view.d < 26) for (const k of chunks) if (!k.state) { const dx = Math.max(0, Math.abs(view.x - X((k.i + 0.5) * TW)) - TW / 200), dz = Math.max(0, Math.abs(view.z - Z((k.j + 0.5) * TH)) - TH / 200); if (Math.hypot(dx, dz) < view.d * 0.28) refine(k); }
  }
  const tall = () => Hd > Wd * 1.15;
  function fit() { const iw = Wd - inset.l - inset.r, ih = Hd - inset.t - (tall() ? Math.max(170, inset.b) : inset.b), t = Math.tan((cam.fov * Math.PI) / 360); if (tall()) return Math.max((46 / iw) * Hd, (68 / ih) * Hd) / (2 * t); return Math.max((66 / iw) * Hd, (47 / ih) * Hd) / (2 * t); }
  const home = () => tall() ? { x: 2.5, z: 1.5, d: fit(), az: 0.86, el: 1.0 } : ({ x: 1.2, z: 0.6, d: fit(), az: 0, el: 0.98 });
  function flyTo(to, ms = 1600) { const q = { ...goal, ...to }; if (typeof to.px === 'number') { q.x = X(to.px); q.z = Z(to.py); } slide = null; Object.assign(goal, q); if (ms <= 0) { Object.assign(view, { x: q.x, z: q.z, d: q.d, az: q.az, el: q.el }); fly = null; dirty = true; return; } fly = { a: { ...view }, b: { ...q }, t: 0, ms }; }
  let slide = null; const glide = (x, y) => { slide = { x, y }; };
  function step(dt) {
    if (slide) { const s = slide; pan(s.x * dt, s.y * dt); const f = Math.exp(-dt / 170); s.x *= f; s.y *= f; slide = Math.hypot(s.x, s.y) > 0.02 ? s : null; }
    for (const w of mine) { const h = w.userData.h; if (!h || (h.y === h.to && !h.v)) continue; for (let t = Math.min(dt, 200); t > 0; t -= 8) { h.v += ((h.to - h.y) * h.k - h.v * 7) * 0.008; h.y += h.v * 0.008; } if (Math.abs(h.to - h.y) < 0.001 && Math.abs(h.v) < 0.01) { h.y = h.to; h.v = 0; } w.scale.y = Math.max(0.01, h.y); dirty = true; }
    if (fly) { fly.t += dt / fly.ms; const u = Math.min(1, fly.t), e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2; for (const k of ['x', 'z', 'az', 'el']) view[k] = fly.a[k] + (fly.b[k] - fly.a[k]) * e; view.d = Math.exp(Math.log(fly.a.d) * (1 - e) + Math.log(fly.b.d) * e); if (u >= 1) fly = null; dirty = true; } }
  const clampView = () => { const f = fit() * 1.25; view.d = Math.min(f, Math.max(4, view.d)); view.x = Math.min(33, Math.max(-33, view.x)); view.z = Math.min(26, Math.max(-26, view.z)); view.el = Math.min(1.5, Math.max(0.42, view.el)); view.az = Math.min(1.2, Math.max(-1.2, view.az)); Object.assign(goal, view); fly = null; dirty = true; };
  const pan = (dx, dy) => { const k = (2 * Math.tan((cam.fov * Math.PI) / 360) * view.d) / Hd, c = Math.cos(view.az), s = Math.sin(view.az), mx = -dx * k, my = (-dy * k) / Math.sin(view.el); view.x += mx * c + my * s; view.z += -mx * s + my * c; clampView(); };
  const turn = (dx, dy) => { view.az -= dx * 0.005; view.el += dy * 0.005; clampView(); };
  const zoom = (f, sx, sy) => { const g = ground(sx, sy); const d0 = view.d; view.d *= f; const lim = fit() * 1.25; view.d = Math.min(lim, Math.max(4, view.d)); const r = view.d / d0; if (g) { view.x = g.x + (view.x - g.x) * r; view.z = g.z + (view.z - g.z) * r; } clampView(); };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function ground(sx, sy) { ndc.set((sx / Wd) * 2 - 1, 1 - (sy / Hd) * 2); cam.updateMatrixWorld(); ray.setFromCamera(ndc, cam); const o = ray.ray.origin, d = ray.ray.direction; if (d.y > -0.01) return null; let y = 0.4, x, z; for (let k = 0; k < 6; k++) { const t = (y - o.y) / d.y; x = o.x + d.x * t; z = o.z + d.z * t; y = Y(elev(x * 100 + W / 2, z * 100 + H / 2)); } return { x, z, px: x * 100 + W / 2, py: z * 100 + H / 2 }; }
  const pv = new THREE.Vector3(); function screen(px, py, lift = 0) { pv.set(X(px), Y(elev(px, py)) + lift, Z(py)).project(cam); return [((pv.x + 1) / 2) * Wd, ((1 - pv.y) / 2) * Hd, pv.z < 1]; }
  function resize(w, h, ins) { Wd = w; Hd = h; if (ins) inset = ins; renderer.setPixelRatio(Math.min(small ? 2 : 2, window.devicePixelRatio || 1)); renderer.setSize(w, h, false); dirty = true; }
  let idle = 0; function render(dt, moving, fast) { step(dt); if (!fast && !fly && !dirty && (idle += dt) < 45) return false; dt = Math.max(dt, idle); idle = 0; if (moving) { ru.uT.value += dt * 0.0011; dirty = true; } if (!dirty) return false; dirty = false; apply(); renderer.render(scene, cam); return true; }
  return { flyTo, glide, home, pan, turn, zoom, ground, screen, resize, render, setFlow, setLevels, setLakes, setDams, setArcs, setFarm, elev, view, fit, get flying() { return !!fly; }, touch: () => { dirty = true; }, n, renderer };
}
