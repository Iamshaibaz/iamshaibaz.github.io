// The opening scene: points arrive scattered, pass a checkpoint and leave in even rows. Bad ones drop.
// Every position is worked out on the graphics card from the time alone, so it stays light on the computer.
const startStream = (canvas) => {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;

  const VERTEX = `
    attribute vec4 a_home;  // place in the grid (0 to 1), kind: 0 point, 1 gate frame, 2 scan line
    attribute vec4 a_rand;
    uniform float u_time, u_ratio, u_px, u_zoom;
    uniform vec2 u_mouse, u_shift;
    varying vec4 v_colour;
    const float GATE = 0.7;
    void main() {
      vec3 p, colour; float alpha, size;
      if (a_home.w < 0.5) {
        float x = mix(-7.5, 5.5, fract(a_home.x + u_time * 0.022));
        p = vec3(x, (a_home.y - 0.5) * 2.7, (a_home.z - 0.5) * 2.7);
        float mess = smoothstep(GATE, GATE - 4.2, x);
        vec3 drift = vec3(sin(u_time * 0.5 + a_rand.x * 40.0), sin(u_time * 0.42 + a_rand.y * 40.0), cos(u_time * 0.36 + a_rand.z * 40.0));
        p += mess * ((a_rand.xyz - 0.5) * vec3(2.4, 4.6, 4.2) + drift * 0.34);
        float past = max(x - GATE, 0.0), bad = step(a_rand.w, 0.085), after = smoothstep(0.0, 0.25, past);
        // A bad point stops at the gate and falls.
        p.x -= bad * past * 0.86;
        p.y -= bad * past * past * 2.1;
        p.z += bad * past * (a_rand.x - 0.5) * 1.5;
        colour = mix(mix(vec3(0.52, 0.60, 0.72), vec3(0.36, 0.66, 1.0), after), vec3(1.0, 0.33, 0.27), bad * smoothstep(GATE - 2.2, GATE, x));
        alpha = mix(0.55, 0.95, after) * smoothstep(-7.5, -5.5, x) * (1.0 - smoothstep(3.6, 5.4, x)) * (1.0 - bad * smoothstep(0.5, 1.5, past));
        size = mix(0.030, 0.040, after) * (1.0 + bad * 0.55 * smoothstep(GATE - 2.0, GATE, x));
        float flash = exp(-abs(x - GATE) * 9.0);
        colour += flash * 0.5; size *= 1.0 + flash * 0.9;
      } else {
        float scan = a_home.w - 1.0;
        p = vec3(GATE, mix((a_home.y - 0.5) * 3.3, sin(u_time * 0.9) * 1.6, scan), (a_home.z - 0.5) * 3.7);
        colour = mix(vec3(0.72, 0.88, 1.0), vec3(0.36, 0.66, 1.0), scan);
        alpha = mix(0.75, 0.5, scan); size = 0.030;
      }
      // Camera: the clean rows come towards the viewer.
      float turn = 0.62 + u_mouse.x * 0.09, tilt = 0.20 + u_mouse.y * 0.06;
      p.xz = vec2(p.x * cos(turn) + p.z * sin(turn), -p.x * sin(turn) + p.z * cos(turn));
      p.z = -p.z;
      p.yz = vec2(p.y * cos(tilt) - p.z * sin(tilt), p.y * sin(tilt) + p.z * cos(tilt));
      float depth = 7.2 - p.z;
      vec2 at = p.xy * u_zoom / depth;
      at.x /= u_ratio;
      at += u_shift;
      // Points move aside for the cursor.
      vec2 away = (at - u_mouse) * vec2(u_ratio, 1.0);
      at += normalize(away + 0.0001) * exp(-dot(away, away) * 26.0) * 0.075 / vec2(u_ratio, 1.0) * step(a_home.w, 0.5);
      gl_Position = vec4(at, 0.0, 1.0);
      if (depth < 0.6) gl_Position = vec4(3.0);
      gl_PointSize = clamp(size * u_zoom / depth * u_px, 1.2, 26.0);
      v_colour = vec4(colour, alpha * clamp(1.5 - depth * 0.085, 0.16, 1.0));
    }`;
  const FRAGMENT = `
    precision mediump float;
    varying vec4 v_colour;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      float a = v_colour.a * (1.0 - smoothstep(0.55, 1.0, d));
      gl_FragColor = vec4(v_colour.rgb * a, a);
    }`;
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(shader)); return null; }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const small = innerWidth < 700;
  const LONG = small ? 60 : 84, HIGH = small ? 10 : 12, DEEP = small ? 8 : 10;
  const home = [], rand = [];
  const add = (...h) => { home.push(...h); rand.push(Math.random(), Math.random(), Math.random(), Math.random()); };
  for (let i = 0; i < LONG; i++) for (let j = 0; j < HIGH; j++) for (let k = 0; k < DEEP; k++) add(i / LONG, j / (HIGH - 1), k / (DEEP - 1), 0);
  for (let i = 0; i < 260; i++) { const t = i / 260; add(0, 0, t, 1); add(0, 1, t, 1); add(0, t, 0, 1); add(0, t, 1, 1); add(0, 0, t, 2); }
  [['a_home', home], ['a_rand', rand]].forEach(([name, list]) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW);
    const place = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 4, gl.FLOAT, false, 0, 0);
  });
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0.031, 0.047, 0.078, 1);

  const at = Object.fromEntries(['time', 'ratio', 'px', 'zoom', 'mouse', 'shift'].map((n) => [n, gl.getUniformLocation(program, `u_${n}`)]));
  const mouse = [0, 0], aim = [0, 0];
  let time = 20;
  const draw = (dt) => {
    time += dt;
    for (const i of [0, 1]) mouse[i] += (aim[i] - mouse[i]) * Math.min(1, dt * 5);
    gl.uniform1f(at.time, time);
    gl.uniform2fv(at.mouse, mouse);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, home.length / 4);
  };
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, 1.75), tall = w < 760;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(at.ratio, w / h);
    gl.uniform1f(at.px, canvas.height / 2);
    gl.uniform1f(at.zoom, tall ? 1.15 : 2.25);
    gl.uniform2f(at.shift, tall ? 0.05 : 0.26, tall ? -0.6 : -0.36);
    draw(0);
  };
  new ResizeObserver(size).observe(canvas);
  size();
  canvas.parentElement.addEventListener('pointermove', (e) => {
    const box = canvas.getBoundingClientRect();
    aim[0] = (e.clientX - box.left) / box.width * 2 - 1;
    aim[1] = 1 - (e.clientY - box.top) / box.height * 2;
  });
  return draw;
};
