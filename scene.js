// The 3D pipeline behind the first screens. Code (back lane) and data (front lane) travel from left to right
// through tests, cleaning and one quality gate. The camera follows the page as it scrolls.
import * as THREE from './vendor/three.module.min.js';

const journey = document.getElementById('journey'), canvas = document.getElementById('scene');
const BG = 0x070b14, BLUE = new THREE.Color(0x0a8ae6), PALE = new THREE.Color(0x4b5669), RED = new THREE.Color(0xff3b2b), WHITE = new THREE.Color(0xa9b8d0);
const GATE = 31, START = -16, END = 45, GAP = 2.45, SPEED = 2.3, LENGTH = END - START;
const COUNT = Math.floor(LENGTH / GAP), LOOP = COUNT * GAP;
const LANE = { code: -1.7, data: 1.7 };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

const build = () => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 17, 58);
  // 2: everything. 1: no mirror floor (phones start here). 0: no shadows either. Slow devices step down by themselves.
  let level = matchMedia('(pointer: coarse)').matches || innerWidth <= 1000 ? 1 : 2;
  // Phones and tablets: fewer lights, simpler shapes and smaller pictures, so the motion stays smooth.
  const lite = level < 2;
  const FLOOR = -0.55;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = lite ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  // Soft boxes of light, only used for reflections.
  {
    const room = new THREE.Scene(), box = new THREE.BoxGeometry();
    room.background = new THREE.Color(0x05080f);
    for (const [x, y, z, w, h, d, c, k] of [[0, 9, 0, 9, 0.3, 5, 0xbfd9ff, 9], [-9, 2, 3, 0.3, 5, 5, 0x2f6fff, 7], [9, 3, -2, 0.3, 4, 6, 0xffffff, 4], [0, 2, 10, 8, 2, 0.3, 0x86b4ff, 3]]) {
      const lamp = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }));
      lamp.position.set(x, y, z);
      lamp.scale.set(w, h, d);
      room.add(lamp);
    }
    const maker = new THREE.PMREMGenerator(renderer);
    scene.environment = maker.fromScene(room, 0.03).texture;
    maker.dispose();
  }
  const sun = new THREE.DirectionalLight(0xcfe2ff, 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(level > 1 ? 2048 : 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 11, bottom: -11, near: 1, far: 40 });
  scene.add(sun, sun.target);
  const alarmLight = new THREE.PointLight(0xff4a30, 0, 14, 1.6);
  alarmLight.position.set(GATE + 0.6, 1.4, 0);
  scene.add(alarmLight);
  const guide = lite ? new THREE.PointLight(0x3fb0ff, 60, 18, 1.7) : null;
  if (guide) scene.add(guide);
  else for (const [x, y, z, c, k] of [[0, 4, 3, 0x4d94ff, 40], [10, 4, 2, 0x4d94ff, 50], [21, 4, 4, 0x4d94ff, 50], [GATE, 5, 3, 0x9cc6ff, 70], [42, 5, 3, 0x4d94ff, 60]]) {
    const lamp = new THREE.PointLight(c, k, 16, 1.8);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  }

  const mesh = (geometry, material, x = 0, y = 0, z = 0, parent = scene) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = !!material.isMeshStandardMaterial;
    parent.add(m);
    return m;
  };
  const metal = new THREE.MeshStandardMaterial({ color: 0x33476b, metalness: 0.85, roughness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141f35, metalness: 0.7, roughness: 0.45 });
  const glow = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
  const bar = (w, h, d, material, x, y, z, parent) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);

  /* ---------- Floor and belts ---------- */
  // Polished tiles that mirror the scene. `mirror` is a second, upside-down view drawn before the real one.
  const mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const shine = { mirror: { value: mirror.texture }, place: { value: new THREE.Matrix4() }, power: { value: 0 } };
  const tiles = new THREE.MeshStandardMaterial({ color: 0x0b1426, metalness: 0.4, roughness: 0.6, envMapIntensity: 0.35 });
  tiles.onBeforeCompile = (p) => {
    Object.assign(p.uniforms, shine);
    p.vertexShader = p.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFloor;').replace('#include <project_vertex>', '#include <project_vertex>\nvFloor = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    p.fragmentShader = p.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vFloor; uniform sampler2D mirror; uniform mat4 place; uniform float power;
      float dice(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec2 cell = vFloor.xz / 2.0, tile = floor(cell), at = abs(fract(cell) - 0.5), wide = fwidth(cell);
      float seam = max(smoothstep(0.5 - 0.012 - wide.x, 0.5 - 0.012, at.x), smoothstep(0.5 - 0.012 - wide.y, 0.5 - 0.012, at.y));
      seam *= 1.0 - smoothstep(0.12, 0.5, max(wide.x, wide.y));
      float polish = 0.72 + 0.28 * dice(tile);
      diffuseColor.rgb *= (0.8 + 0.35 * dice(tile + 7.0)) * (1.0 - seam * 0.6);
      totalEmissiveRadiance += vec3(0.012, 0.035, 0.085) * seam;
      if (power > 0.0) {
        vec4 q = place * vec4(vFloor, 1.0);
        vec2 u = q.xy / q.w;
        vec3 seen = vec3(0.0);
        for (int i = 0; i < 7; i++) { float a = float(i) * 2.4; seen += min(textureLod(mirror, u + vec2(cos(a), sin(a) * 1.8) * 0.0011 * float(i), 1.0 + float(i) * 0.28).rgb, vec3(3.0)); }
        float edge = 1.0 - max(normalize(cameraPosition - vFloor).y, 0.0);
        totalEmissiveRadiance += seen / 7.0 * power * polish * (1.0 - seam * 0.7) * (0.1 + 0.62 * edge * edge * edge);
      }`);
  };
  const floor = mesh(new THREE.PlaneGeometry(170, 90), tiles, 14, FLOOR, -8);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  // The same part many times over, drawn in one go.
  const rows = (geometry, material, list) => {
    const m = new THREE.InstancedMesh(geometry, material, list.length), at = new THREE.Matrix4();
    list.forEach(([x, y, z], i) => m.setMatrixAt(i, at.makeTranslation(x, y, z)));
    m.castShadow = m.receiveShadow = !!material.isMeshStandardMaterial;
    m.frustumCulled = false;
    scene.add(m);
    return m;
  };
  const steps = (from, to, by, make) => { const out = []; for (let x = from; x <= to; x += by) out.push(...make(x)); return out; };
  const both = Object.values(LANE);
  const edge = glow(0x2a9cff, 1.8), lamp = glow(0x5cc0ff, 2.3);
  for (const z of both) {
    bar(LENGTH + 6, 0.1, 1.42, dark, 15, -0.03, z);
    for (const side of [-0.8, 0.8]) {
      bar(LENGTH + 6, 0.24, 0.12, metal, 15, 0, z + side);
      bar(LENGTH + 6, 0.028, 0.05, edge, 15, 0.135, z + side);
    }
  }
  rows(new THREE.CylinderGeometry(0.062, 0.062, 1.46, lite ? 6 : 10, 1, lite).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4a5f86, metalness: 0.9, roughness: 0.26 }), steps(-18, 48, 0.36, (x) => both.map((z) => [x, 0.05, z])));
  rows(new THREE.BoxGeometry(0.18, 0.52, 0.18), metal, steps(-14, 46, 5, (x) => both.flatMap((z) => [[x, -0.3, z - 0.72], [x, -0.3, z + 0.72]])));
  rows(new THREE.BoxGeometry(0.4, 0.05, 0.4), dark, steps(-14, 46, 5, (x) => both.flatMap((z) => [[x, -0.525, z - 0.72], [x, -0.525, z + 0.72]])));
  rows(new THREE.BoxGeometry(0.12, 0.045, 0.02), lamp, steps(-16, 46, 1.25, (x) => both.map((z) => [x, -0.01, z + 0.872])));
  // A hall behind the line gives the picture depth.
  rows(new THREE.BoxGeometry(0.9, 15, 0.9), dark, steps(-26, 66, 5.2, (x) => [[x, 7, -14]]));
  rows(new THREE.BoxGeometry(0.07, 11, 0.05), glow(0x1f86e0, 1.0), steps(-26, 66, 5.2, (x) => [[x, 6, -13.5]]));
  rows(new THREE.BoxGeometry(5.2, 0.5, 0.6), dark, steps(-23.4, 66, 5.2, (x) => [[x, 11.6, -14], [x, 1.1, -14]]));
  const chevrons = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.1, 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2f5fae, transparent: true, opacity: 0.4, depthWrite: false }), 124);
  chevrons.frustumCulled = false;
  scene.add(chevrons);

  /* ---------- Rounded boxes that travel, with their own colour and glow ---------- */
  const rounded = (w, h, d, r) => {
    const a = w / 2 - r, b = h / 2 - r, shape = new THREE.Shape();
    shape.absarc(a, b, r, 0, Math.PI / 2);
    shape.absarc(-a, b, r, Math.PI / 2, Math.PI);
    shape.absarc(-a, -b, r, Math.PI, Math.PI * 1.5);
    shape.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
    return new THREE.ExtrudeGeometry(shape, { depth: d - r * 2, bevelEnabled: true, bevelThickness: r, bevelSize: 0.001, bevelSegments: lite ? 1 : 3, curveSegments: lite ? 2 : 5 }).translate(0, 0, -(d / 2 - r));
  };
  // Panels, grooves and light seams are drawn by the material, so detail costs no extra shapes.
  const PATTERN = {
    cube: `vec3 p = abs(vLocal) / 0.37; float top = max(p.x, max(p.y, p.z)), low = min(p.x, min(p.y, p.z)), mid = p.x + p.y + p.z - top - low;
      float groove = 1.0 - smoothstep(0.015, 0.04, abs(mid - 0.72)), core = 1.0 - smoothstep(0.02, 0.05, abs(vLocal.y));
      float mark = (1.0 - smoothstep(0.1, 0.13, mid)) * 0.55;
      diffuseColor.rgb *= 1.0 - groove * 0.55; vec3 light = vColor.rgb * (core * 2.6 + mark * 1.5 + 0.12) + vColor.rgb * vColor.rgb * 0.3;`,
    slab: `float side = step(abs(vLocal.y), 0.035) * step(0.2, fract(vLocal.x * 7.0)), line = smoothstep(0.42, 0.47, abs(fract(vLocal.z * 6.0) - 0.5)) * step(0.06, vLocal.y);
      diffuseColor.rgb *= 1.0 - line * 0.35; vec3 light = vColor.rgb * (side * 1.7 + 0.06) + vColor.rgb * vColor.rgb * 0.22;`,
    shard: 'vec3 light = vColor.rgb * 0.9;',
  };
  const lit = (kind) => {
    const m = new THREE.MeshStandardMaterial({ metalness: 0.45, roughness: 0.22, envMapIntensity: 1.1 });
    m.onBeforeCompile = (p) => {
      p.vertexShader = p.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
      p.fragmentShader = p.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal; vec3 cool(vec3 c) { return c + vec3(0.0, 0.28, 0.0) * max(c.b - c.r * 1.5, 0.0); }').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${PATTERN[kind]}\ntotalEmissiveRadiance += cool(light);`);
    };
    m.customProgramCacheKey = () => kind;
    return m;
  };
  const flock = (geometry, n, kind) => {
    const m = new THREE.InstancedMesh(geometry, lit(kind), n);
    m.frustumCulled = false;
    m.castShadow = true;
    // Phones redraw shadows every second picture, so moving boxes don't catch any themselves.
    m.receiveShadow = !lite;
    m.setColorAt(0, WHITE);
    scene.add(m);
    return m;
  };
  const cubes = flock(rounded(0.74, 0.74, 0.74, 0.07), COUNT, 'cube');
  const slabs = flock(rounded(1.0, 0.17, 0.78, 0.04), COUNT * 3, 'slab');
  const shards = flock(rounded(0.2, 0.2, 0.2, 0.03), 160, 'shard');
  const dummy = new THREE.Object3D(), tint = new THREE.Color(), ember = new THREE.Color();
  const put = (flockMesh, i, x, y, z, rx, ry, rz, s, colour) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.setScalar(Math.max(s, 0.0001));
    dummy.updateMatrix();
    flockMesh.setMatrixAt(i, dummy.matrix);
    flockMesh.setColorAt(i, colour);
  };

  /* ---------- Halos stand in for a costly blur effect ---------- */
  const halo = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,.75)');
    r.addColorStop(0.25, 'rgba(255,255,255,.26)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const points = (n, size, opacity) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const p = new THREE.Points(geometry, new THREE.PointsMaterial({ size, map: halo, vertexColors: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    p.frustumCulled = false;
    scene.add(p);
    return p;
  };
  const halos = points(COUNT * 2, 2.2, 0.2);
  const sparks = points(240, 0.2, 1);
  const dust = points(420, 0.13, 0.7);
  for (let i = 0; i < 420; i++) {
    dust.geometry.attributes.position.setXYZ(i, -16 + hash(i) * 66, hash(i + 500) * 9, -12 + hash(i + 900) * 22);
    dust.geometry.attributes.color.setXYZ(i, 0.35, 0.55, 0.95);
  }
  const flare = (x, y, z, size, c, opacity) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: c, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    scene.add(s);
    return s;
  };
  flare(12, 1, -20, 46, 0x1d4fa8, 0.34);
  flare(40, 3, -18, 40, 0x1d4fa8, 0.38);

  /* ---------- Screens drawn with 2D canvas ---------- */
  const DISPLAY = '"Schibsted Grotesk", system-ui, sans-serif', CODE = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const screens = [];
  const card = (g, w, h, title) => {
    g.clearRect(0, 0, w, h);
    g.beginPath();
    g.roundRect(3, 3, w - 6, h - 6, 26);
    g.fillStyle = '#0c1424';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#3c6fc0';
    g.stroke();
    g.fillStyle = '#9db6dc';
    g.font = `600 25px ${DISPLAY}`;
    g.fillText(title, 34, 49);
    g.fillStyle = '#22334f';
    g.fillRect(3, 70, w - 6, 2);
  };
  const screen = (x, y, z, width, turn, w, h, draw) => {
    const c = document.createElement('canvas');
    const fine = lite ? 0.6 : 1;
    c.width = w * fine;
    c.height = h * fine;
    const g = c.getContext('2d', { alpha: true });
    g.scale(fine, fine);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    const m = mesh(new THREE.PlaneGeometry(width, width * h / w), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, side: THREE.DoubleSide }), x, y, z);
    m.rotation.y = turn;
    screens.push({ y, m, paint: (t) => { draw(g, w, h, t); map.needsUpdate = true; }, last: -1 });
    return m;
  };
  const tick = (g, x, y, good = true) => {
    g.beginPath();
    g.arc(x, y, 15, 0, 7);
    g.fillStyle = good ? '#74b3ff' : '#ff5a49';
    g.fill();
    g.strokeStyle = '#04162e';
    g.lineWidth = 4;
    g.beginPath();
    if (good) { g.moveTo(x - 7, y); g.lineTo(x - 2, y + 6); g.lineTo(x + 7, y - 5); } else { g.moveTo(x - 5, y - 5); g.lineTo(x + 5, y + 5); g.moveTo(x + 5, y - 5); g.lineTo(x - 5, y + 5); }
    g.stroke();
  };

  const TEST = [
    ['test', "('checkout works', async ({ page }) => {"], ['  await ', "page.goto('/shop')"], ['  await ', "page.getByText('Add to cart').click()"],
    ['  await ', "page.getByRole('button', { name: 'Pay' }).click()"], ['  await ', "expect(page.getByText('Order placed'))"], ['', '    .toBeVisible()'], ['', '})'],
  ];
  screen(-1.6, 3.1, -4.2, 5.6, 0.22, 820, 430, (g, w, h, t) => {
    card(g, w, h, 'checkout.spec.ts');
    g.font = `500 23.5px ${CODE}`;
    let left = Math.floor((t * 26) % 330);
    TEST.forEach(([key, rest], i) => {
      const a = key.slice(0, left), b = rest.slice(0, Math.max(0, left - key.length));
      if (left > 0) {
        g.fillStyle = '#74b3ff';
        g.fillText(a, 34, 118 + i * 44);
        g.fillStyle = '#dfe9f8';
        g.fillText(b, 34 + g.measureText(a).width, 118 + i * 44);
        if (left <= key.length + rest.length) { g.fillStyle = '#fff'; g.fillRect(36 + g.measureText(a + b).width, 96 + i * 44, 13, 28); }
      }
      left -= key.length + rest.length;
    });
  });
  const ROWS = [['1042', '2026-01-05', '89.90'], ['1043', '05/13/26', '24.00', 1], ['1044', '2026-01-05', '-8.00', 2], ['1042', '2026-01-05', '89.90', 0, 1], ['1045', '2026-01-05', '61.50']];
  const table = (g, y, rows, fixed) => rows.forEach((r, i) => {
    const wrong = !fixed && (r[3] !== undefined);
    if (wrong) { g.fillStyle = '#3a1a1c'; g.fillRect(20, y + i * 54 - 34, 600, 48); }
    g.font = `500 26px ${CODE}`;
    r.slice(0, 3).forEach((v, k) => {
      g.fillStyle = wrong && (r[4] || r[3] === k) ? '#ff8d80' : '#dfe9f8';
      g.fillText(v, [38, 178, 440][k], y + i * 54);
    });
  });
  screen(4.1, 2.75, -4.0, 4.2, -0.12, 640, 430, (g, w, h) => { card(g, w, h, 'orders.csv, as it arrives'); table(g, 128, ROWS, false); });

  // A browser that tests itself.
  screen(8.2, 3.95, -4.0, 4.4, 0.14, 720, 500, (g, w, h, t) => {
    const s = (t % 7) / 7, email = 'test@shop.example'.slice(0, Math.floor(clamp((s - 0.12) / 0.2) * 17)), pass = '•'.repeat(Math.floor(clamp((s - 0.38) / 0.12) * 9));
    card(g, w, h, 'UI test, running in a real browser');
    const field = (y, text, on) => {
      g.beginPath(); g.roundRect(150, y, 420, 62, 12);
      g.fillStyle = '#142038'; g.fill(); g.lineWidth = 3; g.strokeStyle = on ? '#74b3ff' : '#2b3d5e'; g.stroke();
      g.fillStyle = '#dfe9f8'; g.font = `500 27px ${DISPLAY}`; g.fillText(text, 172, y + 41);
    };
    field(118, email, s > 0.1 && s < 0.34);
    field(202, pass, s >= 0.34 && s < 0.54);
    g.beginPath(); g.roundRect(150, 292, 420, 66, 12); g.fillStyle = s > 0.62 ? '#a9d0ff' : '#74b3ff'; g.fill();
    g.fillStyle = '#04162e'; g.font = `700 28px ${DISPLAY}`; g.textAlign = 'center'; g.fillText('Sign in', 360, 335); g.textAlign = 'left';
    if (s > 0.7) { tick(g, 172, 428); g.fillStyle = '#dfe9f8'; g.font = `600 28px ${DISPLAY}`; g.fillText('Signed in, basket shown', 202, 438); }
    const at = s < 0.34 ? [430, 160] : s < 0.54 ? [430, 244] : [400, 334], from = s < 0.34 ? [600, 440] : s < 0.54 ? [430, 160] : [430, 244], k = smooth(0, 0.1, s < 0.34 ? s : s < 0.54 ? s - 0.34 : s - 0.54);
    const x = from[0] + (at[0] - from[0]) * k, y = from[1] + (at[1] - from[1]) * k;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 34); g.lineTo(x + 9, y + 26); g.lineTo(x + 23, y + 25); g.closePath();
    g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#04162e'; g.stroke();
  });
  screen(12.9, 3.95, -4.0, 4.0, -0.04, 640, 500, (g, w, h, t) => {
    const s = t % 5;
    card(g, w, h, 'API test');
    g.font = `600 30px ${CODE}`; g.fillStyle = '#74b3ff'; g.fillText('POST', 34, 124); g.fillStyle = '#dfe9f8'; g.fillText('/orders', 126, 124);
    if (s > 0.7) { g.beginPath(); g.roundRect(34, 152, 250, 58, 12); g.fillStyle = '#17345f'; g.fill(); g.fillStyle = '#a9d0ff'; g.fillText('201 Created', 56, 191); }
    ['Order has an id', 'Total is correct', 'Answer matches the schema', 'Reply under 300 ms'].forEach((line, i) => { if (s > 1.2 + i * 0.6) { tick(g, 52, 256 + i * 56); g.fillStyle = '#dfe9f8'; g.font = `500 28px ${DISPLAY}`; g.fillText(line, 84, 266 + i * 56); } });
  });
  screen(17.2, 3.95, -4.0, 4.0, -0.2, 640, 500, (g, w, h, t) => {
    const s = clamp((t % 7) / 5);
    card(g, w, h, 'Load test');
    g.strokeStyle = '#1d2c47'; g.lineWidth = 2;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(34, 200 + i * 78); g.lineTo(w - 34, 200 + i * 78); g.stroke(); }
    g.beginPath(); g.moveTo(34, 434);
    let x = 34, y = 434;
    for (let i = 0; i <= 80 * s; i++) { x = 34 + i / 80 * (w - 68); y = 434 - smooth(0, 60, i) * 214 - Math.sin(i * 0.9) * 5; g.lineTo(x, y); }
    g.lineWidth = 6; g.strokeStyle = '#74b3ff'; g.stroke();
    g.lineTo(x, 434); g.closePath(); g.fillStyle = '#74b3ff26'; g.fill();
    g.fillStyle = '#fff'; g.font = `700 58px ${DISPLAY}`; g.fillText(Math.round(smooth(0, 0.76, s) * 2000).toLocaleString('en'), 34, 146);
    g.fillStyle = '#9db6dc'; g.font = `500 27px ${DISPLAY}`; g.fillText('users at once', 236, 144);
  });
  screen(22, 3.75, -4.0, 4.3, 0.1, 640, 430, (g, w, h, t) => {
    const s = (t % 6) / 6, clean = s > 0.5;
    card(g, w, h, clean ? 'orders, cleaned' : 'orders, before cleaning');
    table(g, 128, clean ? [ROWS[0], ROWS[4]] : ROWS, clean);
    if (clean) ['Bad date, rejected', 'Bad price, rejected', 'Duplicate, removed'].forEach((line, i) => { g.fillStyle = '#ff8d80'; g.font = `500 26px ${DISPLAY}`; if (s > 0.55 + i * 0.08) g.fillText(line, 38, 256 + i * 52); });
    else { g.fillStyle = '#74b3ff30'; g.fillRect(3, 72 + s * 2 * 330, w - 6, 26); }
  });
  screen(26.8, 3.75, -4.0, 4.0, -0.14, 640, 430, (g, w, h, t) => {
    const s = (t % 6) / 4;
    card(g, w, h, 'Does everything add up?');
    g.fillStyle = '#fff'; g.font = `700 74px ${DISPLAY}`; g.fillText('312', 34, 160);
    g.fillStyle = '#9db6dc'; g.font = `500 27px ${DISPLAY}`; g.fillText('orders received', 180, 156);
    [['288 loaded', '#74b3ff', 288], ['11 replaced', '#8d9db8', 11], ['13 rejected', '#ff5a49', 13]].forEach(([line, c, n], i) => {
      const k = smooth(i * 0.22, i * 0.22 + 0.4, s);
      g.fillStyle = c; g.beginPath(); g.roundRect(34, 200 + i * 66, Math.max(12, n / 288 * 330) * k, 38, 8); g.fill();
      if (k > 0.6) { g.fillStyle = '#dfe9f8'; g.fillText(line, Math.max(12, n / 288 * 330) + 52, 229 + i * 66); }
    });
  });

  // Real screenshots at the end of the line.
  const loader = new THREE.TextureLoader();
  const shot = (src, x, y, z, width, turn) => {
    const m = mesh(new THREE.PlaneGeometry(width, width * 0.65), new THREE.MeshBasicMaterial({ color: 0x0c1424, toneMapped: false }), x, y, z);
    m.rotation.y = turn;
    const back = bar(width + 0.16, width * 0.65 + 0.16, 0.08, glow(0x3c79dd), 0, 0, -0.06, m);
    back.renderOrder = -1;
    loader.load(src, (map) => { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; m.material.map = map; m.material.color.setScalar(0.86); m.material.needsUpdate = true; draw(); });
    screens.push({ m, y, paint: null });
  };
  shot('assets/qahub-dashboard.webp', 41.2, 3.7, -4.2, 5.6, 0.2);
  shot('assets/etl-report.webp', 47.2, 3.7, -3.6, 5.6, -0.2);

  /* ---------- Arches: every check the lanes pass through ---------- */
  const labels = [];
  const label = (text, x, y, z, height = 0.34) => {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = `600 56px ${DISPLAY}`;
    const w = Math.ceil(g.measureText(text).width) + 20;
    c.width = w; c.height = 80;
    g.font = `600 56px ${DISPLAY}`;
    g.fillStyle = '#e6f0ff';
    g.fillText(text, 10, 58);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, toneMapped: false, depthWrite: false }));
    s.position.set(x, y, z);
    s.scale.set(height * w / 80, height, 1);
    scene.add(s);
    labels.push(s);
  };
  const sheet = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { t: { value: 0 }, c: { value: new THREE.Color(0x4d9bff) }, k: { value: 1 } },
    vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 v; uniform float t, k; uniform vec3 c;
      void main() {
        float line = exp(-abs(v.y - (0.5 + 0.48 * sin(t * 1.7))) * 34.0);
        float bars = 0.5 + 0.5 * sin(v.y * 190.0 - t * 5.0);
        float side = pow(abs(v.x - 0.5) * 2.0, 5.0) + pow(abs(v.y - 0.5) * 2.0, 5.0);
        gl_FragColor = vec4(c * k * (0.09 + bars * 0.05 + line * 0.95 + side * 0.28), 1.0);
      }`,
  });
  const arches = [];
  const beam = (() => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const g = c.getContext('2d'), across = g.createLinearGradient(0, 0, 64, 0), down = g.createLinearGradient(0, 0, 0, 128);
    across.addColorStop(0, '#000'); across.addColorStop(0.5, '#fff'); across.addColorStop(1, '#000');
    down.addColorStop(0, '#fff'); down.addColorStop(1, '#000');
    g.fillStyle = across; g.fillRect(0, 0, 64, 128);
    g.globalCompositeOperation = 'multiply'; g.fillStyle = down; g.fillRect(0, 0, 64, 128);
    return new THREE.CanvasTexture(c);
  })();
  const arch = (x, z, w, h, thick, text) => {
    const paint = sheet.clone(), rim = glow(0x4fb4ff, 1.4);
    for (const s of [-1, 1]) {
      bar(thick, h, thick, metal, x, h / 2 - 0.1, z + s * w / 2);
      bar(thick * 1.08, h * 0.94, thick * 0.18, rim, x, h / 2 - 0.1, z + s * (w / 2 - thick * 0.45));
    }
    bar(thick, thick, w + thick, metal, x, h - 0.1, z);
    bar(thick * 1.08, thick * 0.18, w - thick, rim, x, h - 0.1 - thick * 0.45, z);
    const plane = mesh(new THREE.PlaneGeometry(w - thick, h - thick), paint, x, h / 2 - 0.1, z);
    plane.rotation.y = Math.PI / 2;
    for (const s of [-1, 1]) {
      bar(thick * 2.6, 0.12, thick * 2.6, dark, x, FLOOR + 0.06, z + s * w / 2);
      bar(thick * 1.7, h * 0.3, thick * 1.5, dark, x, h * 0.2, z + s * (w / 2 + thick * 0.2));
      bar(thick * 1.74, thick * 0.12, thick * 0.9, rim, x, h * 0.32, z + s * (w / 2 + thick * 0.2));
      const foot = bar(thick * 0.9, 0.6, thick * 0.9, metal, x, -0.28, z + s * w / 2);
      foot.castShadow = false;
    }
    bar(thick * 1.7, thick * 0.7, w + thick * 2.2, dark, x, h - 0.1 + thick * 0.72, z);
    bar(thick * 1.74, thick * 0.1, w * 0.72, rim, x, h - 0.1 + thick * 0.72, z);
    // A soft shaft of light falls from the top bar.
    const shaft = mesh(new THREE.PlaneGeometry(thick * 9, h), new THREE.MeshBasicMaterial({ map: beam, color: 0x2a6fe0, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }), x, h / 2 - 0.15, z);
    if (text) label(text, x, h + 0.42, z);
    arches.push({ x, z, paint, rim, shaft, hit: 0 });
  };
  arch(8, LANE.code, 2, 1.9, 0.14, 'UI tests');
  arch(12, LANE.code, 2, 1.9, 0.14, 'API tests');
  arch(16, LANE.code, 2, 1.9, 0.14, 'Load tests');
  arch(18.5, LANE.data, 2, 1.7, 0.14, 'Clean');
  arch(22, LANE.data, 2, 1.7, 0.14, 'Remove duplicates');
  arch(25.5, LANE.data, 2, 1.7, 0.14, 'Match totals');
  arch(GATE, 0, 6.6, 4.3, 0.34, null);
  label('Quality gate', GATE, 5.05, 0, 0.5);
  const boom = [flare(GATE + 0.3, 0.8, LANE.code, 7, 0xff3b2b, 0), flare(GATE + 0.3, 0.8, LANE.data, 7, 0xff3b2b, 0)];
  // A ring that races outward when something breaks at the gate.
  const waves = both.map((z) => {
    const m = mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 } },
      vertexShader: 'varying vec2 v; void main() { v = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 v; uniform float k; void main() { float r = length(v), ring = exp(-pow((r - 0.86) * 13.0, 2.0)) + 0.16 * smoothstep(0.0, 0.86, r) * step(r, 0.86); gl_FragColor = vec4(vec3(2.6, 0.55, 0.3) * ring * k, 1.0); }',
    }), GATE - 0.05, 0.55, z);
    m.rotation.y = Math.PI / 2;
    return m;
  });

  // Source: a server rack for code, disks for data.
  for (let i = 0; i < 4; i++) {
    const disk = mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.42, 40), metal, -4.6, 0.02 + i * 0.52, LANE.data + 2.3);
    mesh(new THREE.CylinderGeometry(0.965, 0.965, 0.05, 40), edge, 0, 0.12, 0, disk);
  }
  // Release: bars that rise as good work arrives.
  const bars = [];
  for (let i = 0; i < 13; i++) bars.push(bar(0.34, 1, 0.34, new THREE.MeshStandardMaterial({ color: lite ? 0x0686cc : 0x1aa0f5, emissive: lite ? 0x04507f : 0x06559c, roughness: lite ? 0.55 : 0.3, metalness: 0.25 }), 37.2 + i * 0.72, 0, 0));

  // On phones, fixed parts of the same material become one shape, so each picture takes far fewer steps.
  if (lite) {
    scene.updateMatrixWorld(true);
    for (const material of [dark, metal, edge]) {
      const parts = [];
      scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.material === material) parts.push(o); });
      const all = parts.map((o) => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); return g.applyMatrix4(o.matrixWorld); }), joined = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3]]) {
        const data = new Float32Array(all.reduce((n, g) => n + g.attributes[name].array.length, 0));
        let at = 0;
        for (const g of all) { data.set(g.attributes[name].array, at); at += g.attributes[name].array.length; }
        joined.setAttribute(name, new THREE.BufferAttribute(data, size));
      }
      mesh(joined, material);
      for (const o of parts) { while (o.children.length) scene.attach(o.children[0]); o.removeFromParent(); }
    }
  }

  /* ---------- One moment of the pipeline ---------- */
  const packets = (t) => {
    const place = halos.geometry.attributes.position, colour = halos.geometry.attributes.color;
    const hits = arches.map(() => 0), blast = [0, 0], ring = [9, 9], sp = sparks.geometry.attributes.position, sc = sparks.geometry.attributes.color;
    let shard = 0, spark = 0;
    const burst = (x, z, side, since, id) => {
      blast[side] = Math.max(blast[side], Math.exp(-since * 5));
      hits[hits.length - 1] = Math.max(hits[hits.length - 1], Math.exp(-since * 4));
      ring[side] = Math.min(ring[side], since);
      const hot = Math.exp(-since * 3.2);
      ember.setRGB(1 + hot * 2.4, 0.045 + hot * 0.7, 0.025 + hot * 0.16);
      for (let k = 0; k < 60 && spark < 240; k++, spark++) {
        const a = hash(id * 41 + k) * 6.283, out = 2.5 + hash(id * 23 + k) * 6.5, up = 1.5 + hash(id * 19 + k) * 6, slow = (1 - Math.exp(-since * 2.4)) / 2.4, f = Math.max(0, 1 - since / (0.5 + hash(k + id) * 0.9));
        sp.setXYZ(spark, x - Math.abs(Math.cos(a)) * out * slow, Math.max(0.5 + up * slow - 2.6 * since * since, FLOOR + 0.03), z + Math.sin(a) * out * slow);
        sc.setXYZ(spark, 3.2 * f, 1.25 * f * f, 0.5 * f * f * f);
      }
      for (let k = 0; k < 30 && shard < 160; k++, shard++) {
        const a = hash(id * 31 + k) * 6.283, up = 2.2 + hash(id * 17 + k) * 4, out = 1 + hash(id * 13 + k) * 3.4;
        const y = 0.55 + up * since - 5.2 * since * since;
        put(shards, shard, x - Math.abs(Math.cos(a)) * out * since * 0.8, Math.max(y, -0.44), z + Math.sin(a) * out * since, since * 7 + k, since * 5, k, (1 - smooth(0.9, 1.7, since)) * (0.5 + hash(k) * 1.1), ember);
      }
    };
    for (let i = 0; i < COUNT; i++) {
      for (const [side, z] of [LANE.code, LANE.data].entries()) {
        const way = i * GAP + side * 1.2 + t * SPEED, x = START + way % LOOP, id = i + COUNT * Math.floor(way / LOOP) + side * 1000;
        const bad = hash(id) < 0.2, past = (x - GATE) / SPEED, gone = bad && past > 0, ends = smooth(START, START + 3, x) * (1 - smooth(END - 3, END - 0.6, x));
        if (gone && past < 1.7) burst(GATE, z, side, past, id);
        for (const [n, a] of arches.entries()) if (!gone && (a.z === z || !a.z)) hits[n] = Math.max(hits[n], Math.exp(-Math.abs(x - a.x) * 2.6) * 0.7);
        const h = gone ? 0 : ends;
        if (!side) {
          // Code turns blue test by test. A bad build turns red at the API tests.
          const done = (smooth(7.6, 8.4, x) + smooth(11.6, 12.4, x) + smooth(15.6, 16.4, x)) / 3;
          tint.copy(PALE).lerp(BLUE, bad ? done * 0.4 * (1 - smooth(11.95, 12.05, x)) : done).lerp(RED, bad ? smooth(11.95, 12.05, x) : 0);
          put(cubes, i, x, 0.5, z, 0, 0, 0, h, tint);
        } else {
          // Data arrives crooked and leaves in neat stacks.
          const mess = 1 - smooth(18, 22.4, x), twin = hash(id + 77) < 0.3 && !bad, lift = twin ? smooth(21.6, 23.4, x) : 0;
          for (let k = 0; k < 3; k++) {
            const r = hash(id * 7 + k), q = hash(id * 5 + k * 3), extra = k === 2 && twin;
            tint.copy(PALE).lerp(WHITE, r * 0.4 * mess).lerp(BLUE, 1 - mess).lerp(RED, bad ? smooth(25.25, 25.35, x) : extra ? 0.85 * smooth(21, 21.8, x) : 0);
            put(slabs, i * 3 + k, x + (r - 0.5) * 0.7 * mess, 0.2 + k * 0.215 + mess * (0.05 + k * 0.06) + (extra ? lift * 2.4 : 0), z + (q - 0.5) * 0.6 * mess, (q - 0.5) * 0.5 * mess, (r - 0.5) * 1.9 * mess + lift * 3, (r - 0.5) * 0.4 * mess, h * (extra ? 1 - lift : 1), tint);
          }
          tint.copy(PALE).lerp(BLUE, 1 - mess).lerp(RED, bad ? smooth(25.25, 25.35, x) : 0);
        }
        const n = i * 2 + side;
        place.setXYZ(n, x, 0.45, z);
        colour.setXYZ(n, tint.r * h, tint.g * h, tint.b * h);
      }
    }
    for (let i = shard; i < 160; i++) put(shards, i, 0, -9, 0, 0, 0, 0, 0, RED);
    for (const m of [cubes, slabs, shards]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    for (; spark < 240; spark++) sc.setXYZ(spark, 0, 0, 0);
    place.needsUpdate = colour.needsUpdate = sp.needsUpdate = sc.needsUpdate = true;
    waves.forEach((w, n) => { const since = ring[n]; w.visible = since < 0.7; w.scale.setScalar(0.4 + since * 9); w.material.uniforms.k.value = Math.max(0, 1 - since / 0.7) ** 2; });
    alarmLight.intensity = Math.max(...blast) * 130;
    arches.forEach((a, n) => {
      const big = n === arches.length - 1, alarm = big ? Math.max(...blast) : 0;
      a.paint.uniforms.t.value = t + n;
      a.paint.uniforms.k.value = 0.75 + hits[n] * 1.1 + alarm;
      a.paint.uniforms.c.value.set(0x2f9dff).lerp(RED, alarm);
      a.rim.color.set(0x4fb4ff).lerp(RED, alarm).multiplyScalar(1.7 + hits[n] * 1.6);
      a.shaft.material.color.set(0x2a6fe0).lerp(RED, alarm);
      a.shaft.material.opacity = 0.24 + hits[n] * 0.3 + alarm * 0.4;
    });
    boom.forEach((b, n) => { b.material.opacity = blast[n] * 0.95; b.scale.setScalar(4 + (1 - blast[n]) * 5); });
    bars.forEach((b, i) => { const s = 0.5 + i * 0.13 + 0.32 * Math.sin(t * 1.3 + i * 0.8); b.scale.y = s; b.position.y = s / 2 - 0.5; });
    for (let i = 0; i < 124; i++) {
      dummy.position.set(START + ((i % 62) + (t * SPEED) % 1), 0.122, i < 62 ? LANE.code : LANE.data);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      chevrons.setMatrixAt(i, dummy.matrix);
    }
    chevrons.instanceMatrix.needsUpdate = true;
    dust.position.x = Math.sin(t * 0.08) * 1.5;
    dust.position.y = Math.sin(t * 0.13) * 0.4;
  };

  /* ---------- Camera: one place per stop on the page ---------- */
  const PATH = [
    [[-7.5, 6.2, 12.5], [9.5, 0.4, -1]],
    [[-1.4, 3.0, 9.4], [1.2, 1.5, -1.6]],
    [[10.8, 3.7, 11.4], [12.8, 2.1, -2.2]],
    [[20.8, 4.1, 11], [22.8, 1.9, -1]],
    [[24.6, 4.0, 11.6], [30.6, 2.0, 0]],
    [[41.2, 4.2, 12.8], [43.2, 2.2, -1.8]],
  ].map(([from, to]) => [new THREE.Vector3(...from), new THREE.Vector3(...to)]);
  const track = [0, 1].map((n) => new THREE.CatmullRomCurve3(PATH.map((p) => p[n]), false, 'centripetal'));
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), spare = new THREE.Vector3();
  let turn = false, shade = '', step = -1;
  let time = 24, spot = -1, mx = 0, my = 0, tx = 0, ty = 0, tall = false;
  const stops = [...journey.querySelectorAll('[data-stop]')], links = [...journey.querySelectorAll('.rail a')];
  const still = () => document.documentElement.classList.contains('still');
  // Where the reader is, from 0 (first screen) to 5 (last stop).
  let places = null;
  new ResizeObserver(() => { places = null; }).observe(journey);
  document.fonts.addEventListener('loadingdone', () => { places = null; });
  const wanted = () => {
    if (!places) { const top = journey.getBoundingClientRect().top; places = stops.map((s) => { const b = s.getBoundingClientRect(); return b.top + b.height / 2 - top; }); }
    const middle = innerHeight / 2 - journey.getBoundingClientRect().top, mids = places.map((y) => y - middle);
    if (mids[0] >= 0) return 0;
    for (let i = 1; i < mids.length; i++) if (mids[i] > 0) return i - 1 + mids[i - 1] / (mids[i - 1] - mids[i]);
    return mids.length - 1;
  };
  // Hold at each stop, travel in between.
  const settle = (v) => { const i = Math.floor(v), f = v - i; return i + smooth(0.14, 0.86, f); };
  const draw = (dt = 0) => {
    time += dt;
    const goal = still() ? Math.round(wanted()) : settle(wanted());
    spot = spot < 0 || !dt ? goal : spot + (goal - spot) * (1 - Math.exp(-dt * 5.5));
    const u = clamp(spot / (PATH.length - 1));
    track[0].getPoint(u, eye);
    track[1].getPoint(u, look);
    if (tall) eye.sub(look).multiplyScalar(spot < 0.5 ? 1.25 : 1.3).add(look);
    if (dt) { mx += (tx - mx) * Math.min(1, dt * 4); my += (ty - my) * Math.min(1, dt * 4); }
    eye.x += mx * 0.9 + (dt ? Math.sin(time * 0.3) * 0.12 : 0);
    eye.y = Math.max(0.8, eye.y + my * 0.5);
    camera.position.copy(eye);
    camera.lookAt(look);
    // Keep the action clear of the words: right of them on wide screens, above them on phones.
    // On the first screen it sits lower, under the headline.
    const first = 1 - smooth(0, 0.8, spot), w = canvas.clientWidth, h = canvas.clientHeight;
    camera.setViewOffset(w, h, tall ? 0 : -w * (w >= 1500 ? 0.13 : 0.19), h * (tall ? 0.2 - first * 0.47 : -0.17 * first), w, h);
    if (shade !== first.toFixed(3)) journey.style.setProperty('--first', shade = first.toFixed(3));
    packets(time);
    let painted = false;
    for (const s of screens) {
      if (s.paint) { s.m.material.opacity = 1 - first * 0.94; s.m.visible = first < 0.97; }
      s.m.position.y = s.y + Math.sin(time * 0.9 + s.m.position.x) * 0.06;
      if (s.paint && s.m.visible && (s.last < 0 || (time - s.last > (lite ? 0.1 : 0.05) && !(lite && painted) && Math.abs(look.x - s.m.position.x) < (lite ? 7 : 11)))) { s.last = time; painted = true; s.paint(time); }
    }
    // Labels fade out before they reach the words on the left.
    for (const l of labels) l.material.opacity = (1 - first) * (tall ? 1 : smooth(-0.14, 0.06, spare.copy(l.position).project(camera).x));
    const now = Math.round(spot);
    if (step !== now) links.forEach((a, i) => { if (i + 1 === now) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); });
    step = now;
    for (const a of arches) a.shaft.rotation.y = Math.atan2(eye.x - a.x, eye.z - a.z);
    const mid = Math.round(look.x * 4) / 4;
    sun.position.set(mid - 7, 13, 9);
    sun.target.position.set(mid, 0, -1);
    if (guide) guide.position.set(look.x + 1, 4.4, 3.6);
    renderer.shadowMap.needsUpdate = level > 0 && (!lite || !dt || (turn = !turn));
    if (level > 1) reflect();
    if (film) film.show(); else renderer.render(scene, camera);
  };

  /* ---------- The mirrored view for the floor ---------- */
  const twin = new THREE.PerspectiveCamera(), aim = new THREE.Vector3(), BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  twin.matrixAutoUpdate = true;
  const reflect = () => {
    camera.updateMatrixWorld();
    camera.getWorldDirection(aim);
    twin.position.set(camera.position.x, 2 * FLOOR - camera.position.y, camera.position.z);
    twin.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    twin.up.y *= -1;
    aim.y *= -1;
    twin.lookAt(aim.add(twin.position));
    twin.projectionMatrix.copy(camera.projectionMatrix);
    twin.projectionMatrix.elements[8] *= -1;
    twin.projectionMatrixInverse.copy(twin.projectionMatrix).invert();
    twin.updateMatrixWorld();
    shine.place.value.copy(BIAS).multiply(twin.projectionMatrix).multiply(twin.matrixWorldInverse);
    const hide = [floor, dust, ...labels];
    for (const o of hide) o.visible = false;
    renderer.setRenderTarget(mirror);
    renderer.render(scene, twin);
    renderer.setRenderTarget(null);
    for (const o of hide) o.visible = true;
  };

  /* ---------- Glow: bright parts are blurred at several sizes and added back ---------- */
  const film = (() => {
    if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) return null;
    const make = (samples = 0) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: samples > 0 });
    const whole = make(level > 1 ? 4 : 2), blurs = Array.from({ length: lite ? 4 : 6 }, () => make()), skip = lite ? 2 : 1;
    const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
    sheet.frustumCulled = false;
    stage.add(sheet);
    const shader = (fragmentShader, uniforms, extra) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms, fragmentShader: `varying vec2 v; ${fragmentShader}`, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', ...extra });
    const down = shader(`uniform sampler2D map; uniform vec2 px; uniform float first;
      vec3 take(vec2 o) { vec3 c = texture2D(map, v + o * px).rgb; if (first > 0.5) { float m = max(c.r, max(c.g, c.b)); c = min(c, vec3(8.0)) * smoothstep(0.95, 1.7, m); c /= 1.0 + max(c.r, max(c.g, c.b)) * 0.25; } return c; }
      void main() { gl_FragColor = vec4(take(vec2(0.0)) * 0.25 + (take(vec2(1.0, 1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, -1.0))) * 0.125 + (take(vec2(2.0, 0.0)) + take(vec2(-2.0, 0.0)) + take(vec2(0.0, 2.0)) + take(vec2(0.0, -2.0))) * 0.0625, 1.0); }`,
      { map: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
    const up = shader(`uniform sampler2D map; uniform vec2 px; uniform float k;
      void main() { vec3 c = texture2D(map, v).rgb * 4.0; for (int i = 0; i < 4; i++) { float a = float(i) * 1.5708; vec2 d = vec2(cos(a), sin(a)); c += texture2D(map, v + d * px).rgb * 2.0 + texture2D(map, v + (d + vec2(-d.y, d.x)) * px).rgb; } gl_FragColor = vec4(c / 16.0 * k, 1.0); }`,
      { map: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    const last = shader(`uniform sampler2D map, bloom; uniform float t;
      void main() {
        vec3 c = texture2D(map, v).rgb + texture2D(bloom, v).rgb * vec3(0.6, 0.66, 0.62);
        vec2 e = v - 0.5;
        gl_FragColor = vec4(c * (1.0 - dot(e, e) * 0.5), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + t, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
      }`, { map: { value: whole.texture }, bloom: { value: blurs[0].texture }, t: { value: 0 } });
    const pass = (material, target) => { sheet.material = material; renderer.setRenderTarget(target); renderer.render(stage, flat); };
    return {
      size(w, h) { whole.setSize(w, h); blurs.forEach((b, i) => b.setSize(Math.max(2, w >> (i + skip)), Math.max(2, h >> (i + skip)))); },
      show() {
        renderer.setRenderTarget(whole);
        renderer.render(scene, camera);
        const updates = renderer.shadowMap.needsUpdate;
        renderer.shadowMap.needsUpdate = false;
        let from = whole;
        blurs.forEach((b, i) => { down.uniforms.map.value = from.texture; down.uniforms.px.value.set(1 / from.width, 1 / from.height); down.uniforms.first.value = i ? 0 : 1; pass(down, b); from = b; });
        renderer.autoClear = false;
        for (let i = blurs.length - 1; i > 0; i--) { up.uniforms.map.value = blurs[i].texture; up.uniforms.px.value.set(1 / blurs[i].width, 1 / blurs[i].height); up.uniforms.k.value = 0.85; pass(up, blurs[i - 1]); }
        renderer.autoClear = true;
        last.uniforms.t.value = time % 7;
        pass(last, null);
        renderer.shadowMap.needsUpdate = updates;
      },
    };
  })();

  const set = (to) => { level = to; shine.power.value = to > 1 ? 1 : 0; sun.castShadow = to > 0; };
  set(level);
  let dpr = Math.min(devicePixelRatio || 1, lite ? 1.5 : 1.75);
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    tall = w <= 1000 && !(h <= 500 && w > h); // a phone on its side is framed like a computer
    // Never more than about four million points, however large the screen.
    const ratio = Math.min(dpr, Math.sqrt((lite ? 8.5e5 : 4e6) / (w * h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    film?.size(Math.floor(w * ratio), Math.floor(h * ratio));
    if (!lite) mirror.setSize(Math.max(4, Math.floor(w * ratio / 2)), Math.max(4, Math.floor(h * ratio / 2)));
    camera.aspect = w / h;
    // Keep the action clear of the words: to the right on wide screens, above them on phones.
    draw();
  };
  new ResizeObserver(size).observe(canvas);
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { tx = e.clientX / innerWidth - 0.5; ty = 0.5 - e.clientY / innerHeight; } });

  /* ---------- Run only while visible, and draw fewer pixels on slower devices ---------- */
  let seen = false, frame = 0, last = 0, slow = 0, frames = 0;
  const loop = (now) => {
    // Fast screens (120 a second and up) get every second picture, which still looks smooth.
    if (now - last < 9) { frame = seen && !still() ? requestAnimationFrame(loop) : 0; return; }
    const gap = (now - last) / 1000;
    last = now;
    draw(Math.min(gap, 0.05));
    frames++;
    if (gap > (lite ? 0.02 : 0.026) && gap < 0.5) slow++;
    if (frames === 50) { if (slow > (lite ? 9 : 28)) { if (level === 2) set(1); else if (dpr > 1) { dpr = Math.max(1, dpr * 0.78); size(); } else if (level) set(0); else if (dpr > 0.7) { dpr = Math.max(0.7, dpr * 0.78); size(); } } frames = slow = 0; }
    frame = seen && !still() ? requestAnimationFrame(loop) : 0;
  };
  const wake = () => { if (!frame && seen && !still()) { last = performance.now(); frame = requestAnimationFrame(loop); } };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(journey);
  new MutationObserver(wake).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  addEventListener('scroll', () => { if (seen && still()) draw(); }, { passive: true });
  canvas.addEventListener('webglcontextlost', () => journey.classList.add('flat'));
  // Phones prepare every part once now, so nothing has to be made ready in the middle of a scroll.
  if (lite && film) {
    const kept = [];
    scene.traverse((o) => { kept.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    for (const s of screens) if (s.paint) s.paint(time);
    film.show();
    for (const [o, visible, culled] of kept) { o.visible = visible; o.frustumCulled = culled; }
    draw();
  }
  journey.classList.add('ready');
  // Lets the checks and the share picture pose the scene.
  window.pipeline = { draw, at: () => spot, level: (to) => (to === undefined ? level : set(to)), time: (to) => { time = to; } };
};

document.fonts.ready.then(() => {
  try { build(); } catch (error) { console.warn('3D scene is off:', error.message); journey.classList.add('flat'); }
});
