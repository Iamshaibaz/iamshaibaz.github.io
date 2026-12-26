// The 3D pipeline behind the first screens. Code (back lane) and data (front lane) travel from left to right
// through tests, cleaning and one quality gate. The camera follows the page as it scrolls.
import * as THREE from './vendor/three.module.min.js';

const journey = document.getElementById('journey'), canvas = document.getElementById('scene');
const BG = 0x070b14, BLUE = new THREE.Color(0x0880e8), PALE = new THREE.Color(0x4b5669), RED = new THREE.Color(0xff3b2b), WHITE = new THREE.Color(0xa9b8d0);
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
  scene.fog = new THREE.Fog(BG, 15, 50);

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
  sun.position.set(-6, 12, 10);
  scene.add(sun);
  for (const [x, y, z, c, k] of [[0, 4, 3, 0x4d94ff, 40], [10, 4, 2, 0x4d94ff, 50], [21, 4, 4, 0x4d94ff, 50], [GATE, 5, 3, 0x9cc6ff, 70], [42, 5, 3, 0x4d94ff, 60]]) {
    const lamp = new THREE.PointLight(c, k, 16, 1.8);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  }

  const mesh = (geometry, material, x = 0, y = 0, z = 0, parent = scene) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const metal = new THREE.MeshStandardMaterial({ color: 0x33476b, metalness: 0.8, roughness: 0.34 });
  const glow = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
  const bar = (w, h, d, material, x, y, z, parent) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);

  /* ---------- Floor and belts ---------- */
  const floor = mesh(new THREE.PlaneGeometry(140, 80), new THREE.MeshStandardMaterial({ color: 0x0a1222, metalness: 0.35, roughness: 0.78, envMapIntensity: 0.4 }), 14, -0.55, 0);
  floor.rotation.x = -Math.PI / 2;
  const grid = new THREE.GridHelper(120, 80, 0x1c2c49, 0x121d31);
  grid.position.set(14, -0.54, 0);
  scene.add(grid);
  const edge = glow(0x4d9bff, 1.3);
  for (const z of Object.values(LANE)) {
    bar(LENGTH + 6, 0.18, 1.5, metal, 15, 0, z);
    for (const s of [-0.79, 0.79]) bar(LENGTH + 6, 0.05, 0.05, edge, 15, 0.1, z + s);
    for (let x = -14; x < 46; x += 6) bar(0.16, 0.5, 1.2, metal, x, -0.3, z);
  }
  const chevrons = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.1, 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2f5fae, transparent: true, opacity: 0.55 }), 124);
  scene.add(chevrons);

  /* ---------- Rounded boxes that travel, with their own colour and glow ---------- */
  const rounded = (w, h, d, r) => {
    const a = w / 2 - r, b = h / 2 - r, shape = new THREE.Shape();
    shape.absarc(a, b, r, 0, Math.PI / 2);
    shape.absarc(-a, b, r, Math.PI / 2, Math.PI);
    shape.absarc(-a, -b, r, Math.PI, Math.PI * 1.5);
    shape.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
    return new THREE.ExtrudeGeometry(shape, { depth: d - r * 2, bevelEnabled: true, bevelThickness: r, bevelSize: 0.001, bevelSegments: 3, curveSegments: 5 }).translate(0, 0, -(d / 2 - r));
  };
  const lit = () => {
    const m = new THREE.MeshStandardMaterial({ metalness: 0.3, roughness: 0.24, envMapIntensity: 0.75 });
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance += vColor.rgb * vColor.rgb * 0.5;\n#endif');
    };
    return m;
  };
  const flock = (geometry, n) => {
    const m = new THREE.InstancedMesh(geometry, lit(), n);
    m.frustumCulled = false;
    m.setColorAt(0, WHITE);
    scene.add(m);
    return m;
  };
  const cubes = flock(rounded(0.74, 0.74, 0.74, 0.12), COUNT);
  const slabs = flock(rounded(1.0, 0.17, 0.78, 0.06), COUNT * 3);
  const shards = flock(rounded(0.2, 0.2, 0.2, 0.04), 120);
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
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
  const halos = points(COUNT * 2, 2.5, 0.5);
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
  flare(12, 1, -20, 46, 0x1d4fa8, 0.55);
  flare(40, 3, -18, 40, 0x1d4fa8, 0.6);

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
    c.width = w;
    c.height = h;
    const g = c.getContext('2d'), map = new THREE.CanvasTexture(c);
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
    loader.load(src, (map) => { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; m.material.map = map; m.material.color.set(0xffffff); m.material.needsUpdate = true; draw(); });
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
  const arch = (x, z, w, h, thick, text) => {
    const paint = sheet.clone(), rim = glow(0x74b3ff, 1.4);
    for (const s of [-1, 1]) {
      bar(thick, h, thick, metal, x, h / 2 - 0.1, z + s * w / 2);
      bar(thick * 1.08, h * 0.94, thick * 0.18, rim, x, h / 2 - 0.1, z + s * (w / 2 - thick * 0.45));
    }
    bar(thick, thick, w + thick, metal, x, h - 0.1, z);
    bar(thick * 1.08, thick * 0.18, w - thick, rim, x, h - 0.1 - thick * 0.45, z);
    const plane = mesh(new THREE.PlaneGeometry(w - thick, h - thick), paint, x, h / 2 - 0.1, z);
    plane.rotation.y = Math.PI / 2;
    if (text) label(text, x, h + 0.3, z);
    arches.push({ x, z, paint, rim, hit: 0 });
  };
  arch(8, LANE.code, 2, 1.9, 0.14, 'UI tests');
  arch(12, LANE.code, 2, 1.9, 0.14, 'API tests');
  arch(16, LANE.code, 2, 1.9, 0.14, 'Load tests');
  arch(18.5, LANE.data, 2, 1.7, 0.14, 'Clean');
  arch(22, LANE.data, 2, 1.7, 0.14, 'Remove duplicates');
  arch(25.5, LANE.data, 2, 1.7, 0.14, 'Match totals');
  arch(GATE, 0, 6.6, 4.3, 0.34, null);
  label('Quality gate', GATE, 4.72, 0, 0.5);
  const boom = [flare(GATE + 0.3, 0.8, LANE.code, 7, 0xff3b2b, 0), flare(GATE + 0.3, 0.8, LANE.data, 7, 0xff3b2b, 0)];

  // Source: a server rack for code, disks for data.
  for (let i = 0; i < 4; i++) {
    const disk = mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.42, 40), metal, -4.6, 0.02 + i * 0.52, LANE.data + 2.3);
    mesh(new THREE.CylinderGeometry(0.965, 0.965, 0.05, 40), edge, 0, 0.12, 0, disk);
  }
  // Release: bars that rise as good work arrives.
  const bars = [];
  for (let i = 0; i < 13; i++) bars.push(bar(0.34, 1, 0.34, new THREE.MeshStandardMaterial({ color: 0x1f8df0, emissive: 0x0c4f9c, roughness: 0.25, metalness: 0.3 }), 37.2 + i * 0.72, 0, 0));

  /* ---------- One moment of the pipeline ---------- */
  const packets = (t) => {
    const place = halos.geometry.attributes.position, colour = halos.geometry.attributes.color;
    const hits = arches.map(() => 0), blast = [0, 0];
    let shard = 0;
    const burst = (x, z, side, since, id) => {
      blast[side] = Math.max(blast[side], Math.exp(-since * 5));
      hits[hits.length - 1] = Math.max(hits[hits.length - 1], Math.exp(-since * 4));
      for (let k = 0; k < 22 && shard < 120; k++, shard++) {
        const a = hash(id * 31 + k) * 6.283, up = 2.2 + hash(id * 17 + k) * 4, out = 1 + hash(id * 13 + k) * 3.4;
        const y = 0.55 + up * since - 5.2 * since * since;
        put(shards, shard, x - Math.abs(Math.cos(a)) * out * since * 0.8, Math.max(y, -0.44), z + Math.sin(a) * out * since, since * 7 + k, since * 5, k, (1 - smooth(0.9, 1.7, since)) * (0.6 + hash(k) * 0.9), RED);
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
          tint.copy(PALE).lerp(BLUE, bad ? done * 0.4 * (1 - smooth(11.6, 12.2, x)) : done).lerp(RED, bad ? smooth(11.6, 12.4, x) : 0);
          put(cubes, i, x, 0.5, z, 0, 0, 0, h, tint);
        } else {
          // Data arrives crooked and leaves in neat stacks.
          const mess = 1 - smooth(18, 22.4, x), twin = hash(id + 77) < 0.3 && !bad, lift = twin ? smooth(21.6, 23.4, x) : 0;
          for (let k = 0; k < 3; k++) {
            const r = hash(id * 7 + k), q = hash(id * 5 + k * 3), extra = k === 2 && twin;
            tint.copy(PALE).lerp(WHITE, r * 0.4 * mess).lerp(BLUE, 1 - mess).lerp(RED, bad ? smooth(24.8, 25.8, x) : extra ? 0.85 * smooth(21, 21.8, x) : 0);
            put(slabs, i * 3 + k, x + (r - 0.5) * 0.7 * mess, 0.2 + k * 0.215 + mess * (0.05 + k * 0.06) + (extra ? lift * 2.4 : 0), z + (q - 0.5) * 0.6 * mess, (q - 0.5) * 0.5 * mess, (r - 0.5) * 1.9 * mess + lift * 3, (r - 0.5) * 0.4 * mess, h * (extra ? 1 - lift : 1), tint);
          }
          tint.copy(PALE).lerp(BLUE, 1 - mess).lerp(RED, bad ? smooth(24.8, 25.8, x) : 0);
        }
        const n = i * 2 + side;
        place.setXYZ(n, x, 0.45, z);
        colour.setXYZ(n, tint.r * h, tint.g * h, tint.b * h);
      }
    }
    for (let i = shard; i < 120; i++) put(shards, i, 0, -9, 0, 0, 0, 0, 0, RED);
    for (const m of [cubes, slabs, shards]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    place.needsUpdate = colour.needsUpdate = true;
    arches.forEach((a, n) => {
      const big = n === arches.length - 1, alarm = big ? Math.max(...blast) : 0;
      a.paint.uniforms.t.value = t + n;
      a.paint.uniforms.k.value = 0.75 + hits[n] * 1.1 + alarm;
      a.paint.uniforms.c.value.set(0x4d9bff).lerp(RED, alarm);
      a.rim.color.set(0x74b3ff).lerp(RED, alarm).multiplyScalar(1.1 + hits[n] * 0.9);
    });
    boom.forEach((b, n) => { b.material.opacity = blast[n] * 0.95; b.scale.setScalar(4 + (1 - blast[n]) * 5); });
    bars.forEach((b, i) => { const s = 0.5 + i * 0.13 + 0.32 * Math.sin(t * 1.3 + i * 0.8); b.scale.y = s; b.position.y = s / 2 - 0.5; });
    for (let i = 0; i < 124; i++) {
      dummy.position.set(START + ((i % 62) + (t * SPEED) % 1), 0.1, i < 62 ? LANE.code : LANE.data);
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
  let time = 24, spot = -1, mx = 0, my = 0, tx = 0, ty = 0, tall = false;
  const stops = [...journey.querySelectorAll('[data-stop]')], links = [...journey.querySelectorAll('.rail a')];
  const still = () => document.documentElement.classList.contains('still');
  // Where the reader is, from 0 (first screen) to 5 (last stop).
  const wanted = () => {
    const middle = innerHeight / 2, mids = stops.map((s) => { const b = s.getBoundingClientRect(); return b.top + b.height / 2 - middle; });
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
    camera.setViewOffset(w, h, tall ? 0 : -w * 0.19, h * (tall ? 0.2 - first * 0.47 : -0.17 * first), w, h);
    journey.style.setProperty('--first', first.toFixed(3));
    packets(time);
    for (const s of screens) {
      if (s.paint) { s.m.material.opacity = 1 - first * 0.94; s.m.visible = first < 0.97; }
      s.m.position.y = s.y + Math.sin(time * 0.9 + s.m.position.x) * 0.06;
      if (s.paint && s.m.visible && (s.last < 0 || (time - s.last > 0.05 && Math.abs(look.x - s.m.position.x) < 11))) { s.last = time; s.paint(time); }
    }
    // Labels fade out before they reach the words on the left.
    for (const l of labels) l.material.opacity = (1 - first) * (tall ? 1 : smooth(-0.14, 0.06, spare.copy(l.position).project(camera).x));
    const now = Math.round(spot);
    links.forEach((a, i) => { if (i + 1 === now) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); });
    renderer.render(scene, camera);
  };

  let dpr = Math.min(devicePixelRatio || 1, 1.75);
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    tall = w <= 1000;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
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
    if (gap > 0.026 && gap < 0.5) slow++;
    if (frames === 50) { if (slow > 28 && dpr > 0.7) { dpr = Math.max(0.7, dpr * 0.78); size(); } frames = slow = 0; }
    frame = seen && !still() ? requestAnimationFrame(loop) : 0;
  };
  const wake = () => { if (!frame && seen && !still()) { last = performance.now(); frame = requestAnimationFrame(loop); } };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(journey);
  new MutationObserver(wake).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  addEventListener('scroll', () => { if (seen && still()) draw(); }, { passive: true });
  canvas.addEventListener('webglcontextlost', () => journey.classList.add('flat'));
  journey.classList.add('ready');
  // Lets the checks and the share picture pose the scene.
  window.pipeline = { draw, at: () => spot };
};

document.fonts.ready.then(() => {
  try { build(); } catch (error) { console.warn('3D scene is off:', error.message); journey.classList.add('flat'); }
});
