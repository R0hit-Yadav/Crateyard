/* 3D scenes: the harbour on the home page and the yard in the Crane Operator game. Needs THREE. */
window.Harbor = (() => {
'use strict';
const LEVEL = ['#f4b41a', '#e2512f', '#1f6fb5', '#b52a74'];
const INK = '#0d2a30';
const still = matchMedia('(prefers-reduced-motion: reduce)');
const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const mat = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: .82, metalness: .05, ...o });
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
const L = 6, H = 2.5, W = 2.4;

function sideTex(color, code, title, done) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 160; const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 384, 160);
  for (let x = 0; x < 384; x += 12) { g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(x, 0, 4, 160); g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x + 6, 0, 3, 160); }
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, 384, 7); g.fillRect(0, 153, 384, 7); g.fillRect(0, 0, 7, 160); g.fillRect(377, 0, 7, 160);
  const lum = color === LEVEL[0] ? INK : '#fff'; g.fillStyle = lum;
  g.font = '800 58px "Big Shoulders Display", Impact, sans-serif'; g.textBaseline = 'middle'; g.fillText(code, 24, 54);
  if (title) { g.font = '700 32px "Big Shoulders Display", Impact, sans-serif'; let t = title; while (g.measureText(t).width > 336) t = t.slice(0, -2); g.fillText(t === title ? t : t.trim() + '…', 24, 114); }
  if (done) { g.fillStyle = '#fff'; g.beginPath(); g.arc(336, 48, 30, 0, 7); g.fill(); g.strokeStyle = INK; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(322, 49); g.lineTo(333, 60); g.lineTo(352, 36); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function crate(color, code, title, done) {
  const s = new THREE.MeshStandardMaterial({ map: sideTex(color, code, title, done), roughness: .75 });
  const dk = new THREE.Color(color).multiplyScalar(.78), top = mat(new THREE.Color(color).multiplyScalar(1.05)), end = mat(dk);
  const m = box(L, H, W, [end, end, top, end, s, s]); m.castShadow = m.receiveShadow = true; return m;
}
function plate(text, color, bg, w, h, size) {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w); const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); } g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${size || c.height * .8}px "Big Shoulders Display", Impact, sans-serif`; g.fillText(text, 256, c.height * .54);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: !bg }));
}
function ship(level, name) {
  const g = new THREE.Group(), col = LEVEL[level], half = 16;
  const sh = new THREE.Shape(); sh.moveTo(-half, -3.3); sh.lineTo(-half, 3.3); sh.lineTo(half - 6, 3.3); sh.quadraticCurveTo(half + 1, 2.6, half + 4, 0); sh.quadraticCurveTo(half + 1, -2.6, half - 6, -3.3); sh.lineTo(-half, -3.3);
  const ex = (d, m, y) => { const e = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }), m); e.rotation.x = -Math.PI / 2; e.position.y = y; e.castShadow = e.receiveShadow = true; g.add(e); };
  ex(1, mat('#8f2f22'), -1); ex(2.3, mat('#12363d'), 0); ex(.35, mat(col), 2.3); ex(.12, mat('#6d8488'), 2.62);
  const wall = mat('#f4f6f3'), glass = mat('#173f47', { emissive: '#ffd27a', emissiveIntensity: 0 });
  g.add(at(box(4.4, 6.4, 5.6, wall), -13, 5.9, 0), at(box(3.4, 1.7, 7, wall), -13, 9.9, 0), at(box(3.5, .8, 6.4, glass), -12.98, 10, 0));
  for (let i = 0; i < 3; i++) g.add(at(box(4.5, .45, 4.6, glass), -12.98, 4.3 + i * 1.5, 0));
  g.add(at(box(1.6, 2.6, 1.8, mat(col)), -14.2, 11.9, 0), at(box(.25, 4, .25, wall), 14, 4.4, 0));
  const n = plate(name, '#ffffff', null, 11, 1.7, 74); n.position.set(level > 1 ? 8 : 3, 1.25, 3.33); g.add(n);
  g.traverse(o => { if (o.isMesh && o !== n) o.castShadow = true; }); g.userData.glass = glass; return g;
}
function gantry(span, height, color) {
  const g = new THREE.Group(), m = mat(color || '#f1f4f1'), r = mat('#e2512f');
  for (const x of [-4, 4]) { g.add(at(box(.9, height, .9, m), x, height / 2, 0), at(box(.9, height, .9, m), x, height / 2, 9)); g.add(at(box(.7, .7, 9, m), x, height * .45, 4.5)); }
  g.add(at(box(9, .9, .9, m), 0, height, 0), at(box(9, .9, .9, m), 0, height, 9));
  g.add(at(box(.8, 1.1, span, r), -2, height + 1, span / 2 - 6), at(box(.8, 1.1, span, r), 2, height + 1, span / 2 - 6));
  g.add(at(box(3.4, 2, 3, r), 0, height + 2.4, 1)); for (const x of [-2, 2]) { const s = box(.18, 13.4, .18, m); s.position.set(x, height + 5, 13); s.rotation.x = 1.15; g.add(s); } g.add(at(box(.6, 7, .6, m), 0, height + 4.5, 7));
  const tr = new THREE.Group(); tr.add(box(4.6, .7, 2, mat('#12363d'))); const cable = box(1, 1, 1, mat('#12363d')); const sp = box(L, .35, W, mat('#f4b41a')); tr.add(cable, sp); tr.position.y = height + .5; g.add(tr);
  g.userData = { trolley: tr, reach(z, y) { tr.position.z = z; const d = tr.position.y - y; cable.scale.set(.14, Math.max(.1, d), .14); cable.position.y = -d / 2; sp.position.y = -d; } };
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}
function stage(canvas, fov) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' }); r.setPixelRatio(Math.min(devicePixelRatio, 1.75)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(fov, 1, 1, 400);
  const hemi = new THREE.HemisphereLight('#fff', '#0b6670', 1.5), sun = new THREE.DirectionalLight('#fff3dc', 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05; sc.add(hemi, sun, sun.target);
  return { r, sc, cam, hemi, sun };
}
function shadowBox(sun, s) { const c = sun.shadow.camera; c.left = -s; c.right = s; c.top = s; c.bottom = -s; c.near = 1; c.far = 200; c.updateProjectionMatrix(); }

function lighthouse() {
  const g = new THREE.Group(), white = mat('#f4f6f3'), red = mat('#e2512f'), cyl = (a, b, h, m, y) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(a, b, h, 16), m); c.position.y = y; c.castShadow = true; g.add(c); return c; };
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(5, 0), mat('#8fa09b', { flatShading: true })); rock.scale.set(1.25, .5, 1); rock.position.y = .2; rock.castShadow = rock.receiveShadow = true; g.add(rock);
  for (let i = 0; i < 4; i++) cyl(1.75 - i * .22, 1.97 - i * .22, 2.7, i % 2 ? white : red, 3.6 + i * 2.7); cyl(1.7, 1.7, .4, mat('#12363d'), 13.2); const lamp = cyl(.85, .85, 1.5, new THREE.MeshStandardMaterial({ color: '#ffe7a6', emissive: '#ffd27a', emissiveIntensity: 1 }), 14.1); lamp.castShadow = false; const cap = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.3, 16), red); cap.position.y = 15.5; g.add(cap);
  const beam = new THREE.Group(); beam.position.y = 14.1; const c = document.createElement('canvas'); c.width = 4; c.height = 128; const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000'); x.fillStyle = gr; x.fillRect(0, 0, 4, 128); const map = new THREE.CanvasTexture(c);
  const bm = new THREE.MeshBasicMaterial({ color: '#ffe2a0', alphaMap: map, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }); for (const s of [-1, 1]) { const cone = new THREE.Mesh(new THREE.CylinderGeometry(.3, 4.2, 36, 20, 1, true), bm); cone.rotation.z = s * Math.PI / 2; cone.position.x = s * 18.6; beam.add(cone); } g.add(beam); g.userData = { beam, lamp }; return g;
}
function tug() {
  const g = new THREE.Group(), sh = new THREE.Shape(); sh.moveTo(-3, -1.3); sh.lineTo(-3, 1.3); sh.lineTo(1.4, 1.3); sh.quadraticCurveTo(3.4, 1, 3.8, 0); sh.quadraticCurveTo(3.4, -1, 1.4, -1.3); const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 1.5, bevelEnabled: false }), mat('#e2512f')); hull.rotation.x = -Math.PI / 2; hull.position.y = -.3; g.add(hull, at(box(2.3, 1.6, 1.8, mat('#f4f6f3')), -.3, 2, 0), at(box(1.5, .9, 1.4, mat('#173f47')), -.1, 3.1, 0), at(box(.6, 1.6, .6, mat('#f4b41a')), -1.9, 2.4, 0)); g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  const foam = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .45, depthWrite: false }); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(2.6 - i * .3, .3), foam); w.rotation.set(-Math.PI / 2, 0, s * .32); w.position.set(-4 - i * 2.4, .32, s * (1 + i * .75)); g.add(w); }
  const puffs = [0, 1, 2].map(() => { const p = new THREE.Mesh(new THREE.IcosahedronGeometry(.5, 0), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true })); g.add(p); return p; }); g.userData.puffs = puffs; return g;
}

/* ---------- home harbour ---------- */
function home(canvas, lessons, isDone, onOpen, onHover) {
  const { r, sc, cam, hemi, sun } = stage(canvas, 26); sun.position.set(-30, 52, 34); shadowBox(sun, 62);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(300, 220, 60, 44), new THREE.MeshStandardMaterial({ color: '#0f7f88', flatShading: true, roughness: .5, metalness: .1 })); sea.rotation.x = -Math.PI / 2; sea.position.y = -.4; sea.receiveShadow = true; sc.add(sea);
  const P = sea.geometry.attributes.position, base = P.array.slice();
  const wave = t => { for (let i = 0; i < P.count; i++) { const x = base[i * 3], y = base[i * 3 + 1]; P.array[i * 3 + 2] = Math.sin(x * .16 + t) * .28 + Math.sin(y * .23 - t * .8) * .24; } P.needsUpdate = true; };
  const names = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'PRO'], ships = [], picks = [], glasses = [];
  names.forEach((n, l) => {
    const s = ship(l, n); s.position.set([2, -3, 8, 3][l], 0, [22, 4, -14, -34][l]); sc.add(s); ships.push(s); glasses.push(s.userData.glass);
    lessons.filter(x => x.level === l + 1).forEach((x, i) => { const bottom = i < 8, k = bottom ? i : i - 8; const bay = Math.floor(k / 2), row = k % 2; const m = crate(LEVEL[l], 'R' + String(l * 14 + i + 1).padStart(2, '0'), x.title, isDone(x.slug)); m.position.set(bottom ? -7 + bay * 6.15 : -.85 + bay * 6.15, 2.75 + H / 2 + (bottom ? 0 : H + .06), row ? -1.25 : 1.25); m.userData = { lesson: x, y: m.position.y, done: isDone(x.slug) ? 1 : 0 }; s.add(m); picks.push(m); });
  });
  const quay = box(110, 5, 26, mat('#c9cfca')); quay.position.set(37, -.6, -64); quay.receiveShadow = true; sc.add(quay); const edge = box(110, .5, 1.2, mat('#f4b41a')); edge.position.set(37, 2.1, -51.4); sc.add(edge);
  const cr = gantry(34, 17); cr.position.set(22, 1.9, -63); sc.add(cr); const cr2 = gantry(34, 17); cr2.position.set(-6, 1.9, -63); cr2.userData.reach(4, 13); sc.add(cr2);
  const cargo = crate('#f4b41a', 'RUST', '', false); sc.add(cargo);
  for (let i = 0; i < 26; i++) { const c = box(L, H, W, mat([...LEVEL, '#dfe5e1', '#12363d'][i * 7 % 6])); c.position.set(-12 + (i % 13) * 7.4, 1.9 + H / 2 + (i > 12 ? H : 0), -70 - (i * 5 % 2) * 2.6); c.castShadow = true; sc.add(c); }
  const light = lighthouse(); light.position.set(28.5, 0, -.5); sc.add(light); const boat = tug(); sc.add(boat);
  const gulls = []; for (let i = 0; i < 5; i++) { const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: '#fff', side: 2 }); for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.1, .3), m); w.position.x = s * .5; w.userData.s = s; g.add(w); } sc.add(g); gulls.push(g); }
  const theme = () => { const d = dark(), sky = d ? '#0a2b34' : '#a9dbe2'; sc.background = new THREE.Color(sky); sc.fog = new THREE.Fog(sky, 115, 250); hemi.intensity = d ? 1.05 : 1.7; hemi.color.set(d ? '#dcebf0' : '#ffffff'); sun.intensity = d ? 1.5 : 2.7; sun.color.set(d ? '#ffe3b8' : '#fff0d2'); sea.material.color.set(d ? '#0a4650' : '#0f8088'); glasses.forEach(g => g.emissiveIntensity = d ? 1.3 : 0); light.userData.beam.visible = d; light.userData.lamp.material.emissiveIntensity = d ? 1.6 : .25; };
  let w = 0, h = 0, px = 0, py = 0, tx = 0, ty = 0, hot = null, live = true, raf = 0, wide = true;
  const size = () => { const b = canvas.getBoundingClientRect(); if (!b.width) return; w = b.width; h = b.height; r.setSize(w, h, false); cam.aspect = w / h; wide = w / h > 1.25; cam.fov = wide ? 26 : 30; cam.updateProjectionMatrix(); };
  let intro = still.matches ? 0 : 1, t0 = 0;
  const look = () => { const sx = wide ? -13 : 1, k = intro * intro * intro; cam.position.set(sx + 30 + px * 7 + k * 46, 56 - py * 4 - k * 30, (wide ? 98 : 124) - k * 22); cam.lookAt(sx + (wide ? 1 : 1), wide ? 4 : 0, wide ? -7 : -8); };
  const crane = t => { const k = (Math.sin(t * .35) + 1) / 2, z = 2 + k * 21, y = 6 + Math.abs(Math.cos(t * .35)) * 7; cr.userData.reach(z, y); cargo.position.set(22, 1.9 + y - H / 2 - .1, -63 + z); };
  const draw = ms => { const t = ms / 1000; px += (tx - px) * .05; py += (ty - py) * .05; look(); wave(t); crane(t); light.userData.beam.rotation.y = -t * .5; boat.position.set((t * 2.6 + 58) % 150 - 70, Math.sin(t * 1.7) * .12, 13.2); boat.rotation.z = Math.sin(t * 1.3) * .03; boat.userData.puffs.forEach((p, i) => { const k = (t * .4 + i / 3) % 1; p.position.set(-1.9 - k * 2.6, 3.5 + k * 2.4, 0); p.scale.setScalar(.5 + k * 1.3); p.material.opacity = .55 * (1 - k); }); ships.forEach((s, i) => { s.position.y = Math.sin(t * .8 + i) * .16; s.rotation.x = Math.sin(t * .6 + i * 2) * .008; }); picks.forEach(m => { const y = m.userData.y + (m === hot ? .8 : 0); m.position.y += (y - m.position.y) * (m.position.y - y > 1.5 ? .05 : .2); }); gulls.forEach((g, i) => { const a = t * .12 + i * 1.3; g.position.set(20 + Math.cos(a) * (14 + i * 4), 22 + i * 1.6, Math.sin(a) * 22 - 14); g.rotation.y = -a; g.children.forEach(x => x.rotation.y = x.userData.s * Math.sin(t * 6 + i) * .5); }); r.render(sc, cam); };
  let slow = 0, last = 0, lite = false; const loop = ms => { raf = 0; if (!live || !canvas.isConnected) return; if (!lite) { const g = ms - last; slow = g > 34 && g < 500 ? slow + 1 : Math.max(0, slow - 1); if (slow > 50) { lite = true; r.setPixelRatio(1); r.shadowMap.autoUpdate = false; size(); } } last = ms; if (intro) { t0 = t0 || ms; intro = Math.max(0, 1 - (ms - t0) / 2600); } draw(ms); if (!still.matches) raf = requestAnimationFrame(loop); };
  const kick = () => { if (!raf && live) raf = requestAnimationFrame(loop); };
  const ray = new THREE.Raycaster(), v = new THREE.Vector2(); const pick = e => { const b = canvas.getBoundingClientRect(); v.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(v, cam); const x = ray.intersectObjects(picks)[0]; return x ? x.object : null; };
  canvas.addEventListener('pointermove', e => { const b = canvas.getBoundingClientRect(); tx = (e.clientX - b.left) / b.width * 2 - 1; ty = (e.clientY - b.top) / b.height * 2 - 1; const o = e.pointerType === 'touch' ? null : pick(e); if (o !== hot) { hot = o; canvas.style.cursor = o ? 'pointer' : ''; } onHover(o && o.userData.lesson, e.clientX - b.left, e.clientY - b.top); if (still.matches) kick(); });
  canvas.addEventListener('pointerleave', () => { hot = null; tx = ty = 0; onHover(null); });
  canvas.addEventListener('click', e => { const o = pick(e); if (o) onOpen(o.userData.lesson); });
  const seen = new IntersectionObserver(([e]) => { live = e.isIntersecting; kick(); }); seen.observe(canvas);
  canvas.addEventListener('webglcontextrestored', () => { r.shadowMap.needsUpdate = true; kick(); });
  const ro = new ResizeObserver(() => { size(); if (w) { draw(performance.now()); kick(); } }); ro.observe(canvas);
  const mo = new MutationObserver(() => { theme(); kick(); }); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { theme(); kick(); });
  theme(); size(); if (w) draw(2000); kick();
  return { frame: t => { intro = 0; draw(t); }, refresh() { picks.forEach(m => { const x = m.userData.lesson; if (isDone(x.slug) && !m.userData.done) { if (!still.matches) m.position.y = m.userData.y + 13; m.userData.done = 1; const i = lessons.filter(y => y.level === x.level).indexOf(x); m.material[4].map = m.material[5].map = sideTex(LEVEL[x.level - 1], 'R' + String((x.level - 1) * 14 + i + 1).padStart(2, '0'), x.title, true); m.material[4].needsUpdate = m.material[5].needsUpdate = true; } }); kick(); } };
}

/* ---------- the yard: ownership made of steel ---------- */
function yard(canvas) {
  const { r, sc, cam, hemi, sun } = stage(canvas, 30); sun.position.set(-14, 34, 22); shadowBox(sun, 26); let live = true, raf = 0, objs = {}, pads = {}, links = [], anims = [], w = 0, n = 0;
  const ground = box(80, 1, 26, mat('#b9c3be')); ground.position.y = -.5; ground.receiveShadow = true; sc.add(ground); const line = box(80, .06, .5, mat('#f4b41a')); line.position.set(0, .03, 7); sc.add(line);
  const water = box(160, 1, 60, mat('#0f8088')); water.position.set(0, -2, 40); sc.add(water);
  const root = new THREE.Group(); sc.add(root); const G = new THREE.Group(), red = mat('#e2512f'); sc.add(G); G.add(at(box(60, 1, 1, red), 0, 15, 1.6), at(box(60, 1, 1, red), 0, 15, -1.6)); for (const x of [-19, 19]) for (const z of [-5, 5]) G.add(at(box(1, 15, 1, mat('#f1f4f1')), x, 7.5, z)); for (const x of [-19, 19]) G.add(at(box(1.2, 1, 11, mat('#f1f4f1')), x, 14.6, 0));
  const tr = new THREE.Group(), cable = box(.14, 1, .14, mat('#12363d')), sp = box(L, .35, W, mat('#f4b41a')); tr.add(box(3, .8, 5, mat('#12363d')), cable, sp); tr.position.set(0, 15.2, 0); sc.add(tr); let hook = 11; const setHook = y => { hook = y; const d = 15.2 - y; cable.scale.y = d; cable.position.y = -d / 2; sp.position.y = -d; }; setHook(11); G.traverse(o => { if (o.isMesh) o.castShadow = true; }); sp.castShadow = true;
  const theme = () => { const d = dark(); sc.background = new THREE.Color(d ? '#0a2b34' : '#a9dbe2'); hemi.intensity = d ? .7 : 1.7; sun.intensity = d ? 1.2 : 2.6; };
  const size = () => { const b = canvas.getBoundingClientRect(); if (!b.width) return; w = b.width; r.setSize(b.width, b.height, false); cam.aspect = b.width / b.height; cam.position.set(9, 21, Math.max(43, 62 / cam.aspect)); cam.lookAt(0, 5.2, 0); cam.updateProjectionMatrix(); };
  const tick = ms => { raf = 0; if (!live || !canvas.isConnected) return; anims = anims.filter(a => { if (!a.t0) a.t0 = ms; const k = Math.min(1, (ms - a.t0) / a.d); a.f(k < .5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2); if (k === 1) a.done(); return k < 1; }); links.forEach(l => l.m.material.dashOffset -= .02); r.render(sc, cam); if (anims.length) raf = requestAnimationFrame(tick); };
  const kick = () => { if (!raf) raf = requestAnimationFrame(tick); }; const go = (d, f) => new Promise(done => { if (still.matches) { f(1); kick(); return done(); } anims.push({ d, f, done }); kick(); });
  const lerp = (a, b, k) => a + (b - a) * k; const trolley = x => { const a = tr.position.x; return go(Math.max(250, Math.abs(x - a) * 45), k => tr.position.x = lerp(a, x, k)); }; const lift = (y, o) => { const a = hook; return go(420, k => { setHook(lerp(a, y, k)); if (o) o.position.set(tr.position.x, hook - H / 2 - .2, 0); }); };
  const carry = async (o, x) => { const a = tr.position.x; await go(Math.max(350, Math.abs(x - a) * 55), k => { tr.position.x = lerp(a, x, k); o.position.x = tr.position.x; }); }; const top = H + .2;
  const cols = [...LEVEL];
  const api = {
    reset(names) { root.clear(); objs = {}; links = []; n = 0; const gap = Math.min(11, 27 / Math.max(1, names.length - 1)); names.forEach((nm, i) => { const x = names.length === 1 ? 0 : (i - (names.length - 1) / 2) * gap; pads[nm] = x; const p = box(L + 1, .12, W + 1.4, mat('#8fa09b')); p.position.set(x, .06, 0); p.receiveShadow = true; root.add(p); const t = plate(nm, '#ffffff', '#12363d', 3.4, 2, 210); t.position.set(x, .14, 4); t.rotation.x = -1.05; t.position.y = 1; root.add(t); }); setHook(11); tr.position.x = -13; kick(); },
    async make(nm, label) { const o = crate(cols[n++ % 4], label || nm, '', false); objs[nm] = o; tr.position.x = -13; setHook(11); o.position.set(-13, 11 - H / 2 - .2, 0); root.add(o); await carry(o, pads[nm]); await lift(top, o); o.position.y = H / 2 + .12; await lift(9); },
    async move(a, b) { const o = objs[a]; await trolley(pads[a]); await lift(top); await lift(9, o); await carry(o, pads[b]); await lift(top, o); o.position.y = H / 2 + .12; objs[b] = o; delete objs[a]; const g = box(L, .1, W, mat('#e2512f', { transparent: true, opacity: .35 })); g.position.set(pads[a], .2, 0); root.add(g); await lift(9); },
    async copy(a, b) { const s = objs[a]; await trolley(pads[a]); const o = new THREE.Mesh(s.geometry, s.material); o.castShadow = true; o.position.copy(s.position); root.add(o); await go(420, k => { o.position.y = s.position.y + k * (H + 1.5); }); const y0 = o.position.y; await lift(y0 + H / 2 + .2); await carry(o, pads[b]); await lift(top, o); o.position.y = H / 2 + .12; objs[b] = o; await lift(9); },
    async borrow(a, b, m) { const s = objs[a] || root, x0 = pads[b], x1 = pads[a]; const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x0, .6, 2.6), new THREE.Vector3((x0 + x1) / 2, 8, 3.4), new THREE.Vector3(x1, H * .7, 1.3)); const col = m ? '#e2512f' : '#1f6fb5'; const tube = new THREE.Mesh(new THREE.TubeGeometry(c, 40, m ? .2 : .13, 8), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .45 })); tube.geometry.setDrawRange(0, 0); const N = tube.geometry.index.count; root.add(tube); const post = box(.7, 1.1, .7, mat(col)); post.position.set(x0, .6, 2.6); root.add(post); const tip = new THREE.Mesh(new THREE.SphereGeometry(.42, 16, 12), mat(col)); tip.position.copy(c.getPoint(1)); links.push({ m: tube, a, parts: [tube, post, tip] }); await go(700, k => tube.geometry.setDrawRange(0, Math.floor(N * k))); root.add(tip); kick(); },
    async drop(a) { const o = objs[a]; links.filter(l => l.a === a).forEach(l => l.parts.forEach(p => root.remove(p))); links = links.filter(l => l.a !== a); await trolley(pads[a]); await lift(top); await lift(9, o); const z0 = 0; await go(500, k => { o.position.z = lerp(z0, 15, k); o.position.y = 7.6 + Math.sin(k * 3.14) * 1.5; }); await go(520, k => { o.position.y = lerp(7.6, -5, k * k); o.rotation.z = k * .3; }); root.remove(o); delete objs[a]; },
    async reject() { const p = tr.position.x; await go(520, k => { tr.position.x = p + Math.sin(k * 25) * .7 * (1 - k); }); }, show() { size(); theme(); kick(); }
  };
  const ro = new ResizeObserver(() => api.show()); ro.observe(canvas); theme(); size(); return api;
}
return { home, yard, LEVEL };
})();
