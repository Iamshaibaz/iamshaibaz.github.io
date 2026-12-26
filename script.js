// The page reads fully without this file. It adds the motion and runs the pickers.
{
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let moving = !calm.matches;

  /* ---------- One clock for everything that moves, only while it is on screen ---------- */
  const actors = [];
  const act = (el, draw) => {
    if (!draw) return;
    const actor = { draw, seen: false };
    actors.push(actor);
    new IntersectionObserver(([e]) => { actor.seen = e.isIntersecting; wake(); }).observe(el);
  };
  let last = 0, frame = 0;
  const loop = (now) => {
    const dt = Math.min((now - last) / 1000, 0.05), on = actors.filter((a) => a.seen);
    last = now;
    for (const a of on) a.draw(dt);
    frame = on.length && moving ? requestAnimationFrame(loop) : 0;
  };
  const wake = () => { if (!frame && moving) { last = performance.now(); frame = requestAnimationFrame(loop); } };
  const setMotion = (on) => {
    moving = on;
    document.documentElement.classList.toggle('still', !on);
    $('motion').textContent = on ? 'Pause motion' : 'Play motion';
    wake();
  };
  $('motion').onclick = () => setMotion(!moving);
  calm.addEventListener('change', () => setMotion(!calm.matches));

  act($('stream'), startStream($('stream')));

  /* ---------- Portrait made of dots ---------- */
  {
    const canvas = $('face'), ctx = canvas.getContext('2d'), rows = FACE.px.length / FACE.w, dots = [];
    let scale = 1, mx = -99, my = -99, met = false;
    for (let i = 0; i < FACE.px.length; i++) {
      const x = i % FACE.w, y = Math.floor(i / FACE.w);
      // Fade the walls behind, so the face stands out.
      const side = Math.abs(x / FACE.w - 0.5) * 2, fade = 1 - 0.86 * Math.min(1, Math.max(0, (side - 0.56) / 0.3)) * (1 - Math.max(0, y / rows - 0.72) * 2.4);
      const light = Math.round(FACE.px[i] * Math.min(1, fade)) / 9;
      if (light < 0.1) continue;
      dots.push({ hx: x, hy: y, x, y, vx: 0, vy: 0, r: 0.16 + light * 0.72, tone: light });
    }
    dots.sort((a, b) => a.tone - b.tone);
    const paint = () => {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, FACE.w, rows);
      let tone = -1;
      for (const d of dots) {
        if (d.tone !== tone) { tone = d.tone; ctx.fillStyle = `rgb(${52 + tone * 188} ${104 + tone * 142} ${190 + tone * 65})`; }
        ctx.fillRect(d.x + (1 - d.r) / 2, d.y + (1 - d.r) / 2, d.r, d.r);
      }
    };
    new ResizeObserver(() => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      scale = canvas.width / FACE.w;
      paint();
    }).observe(canvas);
    canvas.addEventListener('pointermove', (e) => {
      const box = canvas.getBoundingClientRect();
      mx = (e.clientX - box.left) / box.width * FACE.w;
      my = (e.clientY - box.top) / box.height * rows;
    });
    canvas.addEventListener('pointerleave', () => { mx = my = -99; });
    act(canvas, (dt) => {
      if (!met) {
        met = true;
        for (const d of dots) { d.x += (Math.random() - 0.5) * 90; d.y += (Math.random() - 0.5) * 90; }
      }
      const k = dt * 60;
      for (const d of dots) {
        const dx = d.x - mx, dy = d.y - my, near = dx * dx + dy * dy;
        if (near < 150) { const push = (1 - near / 150) * 0.9 * k / (Math.sqrt(near) + 0.4); d.vx += dx * push; d.vy += dy * push; }
        d.vx = (d.vx + (d.hx - d.x) * 0.035 * k) * 0.84 ** k;
        d.vy = (d.vy + (d.hy - d.y) * 0.035 * k) * 0.84 ** k;
        d.x += d.vx * k;
        d.y += d.vy * k;
      }
      paint();
    });
  }

  /* ---------- Things that play once, when they come into view ---------- */
  const once = (el, go) => {
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) { eye.disconnect(); if (moving) go(); } }, { threshold: 0.4 });
    eye.observe(el);
  };
  for (const el of document.querySelectorAll('[data-count]')) once(el, () => {
    const end = +el.dataset.count, text = el.textContent, start = performance.now();
    const step = (now) => {
      const t = Math.min((now - start) / 1300, 1);
      el.textContent = t < 1 ? Math.round(end * (1 - (1 - t) ** 4)).toLocaleString('en') : text;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  once(document.querySelector('.bars'), () => document.querySelector('.bars').classList.add('go'));
  for (const box of document.querySelectorAll('[data-dots]')) {
    const field = document.createElement('div');
    field.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < +box.dataset.dots; i++) {
      const dot = document.createElement('i');
      dot.style.cssText = `--x:${Math.round(Math.random() * 700 - 350)}px;--y:${Math.round(Math.random() * 260 - 130)}px;--d:${Math.round(Math.random() * 500)}ms`;
      field.append(dot);
    }
    box.append(field);
  }
  once(document.querySelector('.orders'), () => document.querySelector('.orders').classList.add('go'));

  /* ---------- App pictures lean towards the cursor ---------- */
  for (const el of document.querySelectorAll('.app .shot')) {
    el.onpointermove = (e) => {
      if (!moving || e.pointerType !== 'mouse') return;
      const box = el.getBoundingClientRect();
      el.style.setProperty('--ry', `${((e.clientX - box.left) / box.width - 0.5) * 12}deg`);
      el.style.setProperty('--rx', `${(0.5 - (e.clientY - box.top) / box.height) * 10}deg`);
    };
    el.onpointerleave = () => { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); };
  }

  /* ---------- Release lanes ---------- */
  const LANES = {
    software: { at: 2, pass: 'Every test passed, so the build is released.', stop: 'Stopped at API tests. Nothing reaches customers.' },
    data: { at: 2, pass: 'Every check passed, so the new data is published.', stop: 'Stopped at amounts. The old data stays in place.' },
  };
  const cases = [...document.querySelectorAll('[data-case]')];
  for (const b of cases) b.onclick = () => {
    for (const o of cases) o.setAttribute('aria-pressed', o === b);
    for (const lane of document.querySelectorAll('[data-lane]')) {
      const { at, pass, stop } = LANES[lane.dataset.lane], bad = lane.dataset.lane === b.dataset.case;
      lane.classList.toggle('stopped', bad);
      lane.querySelectorAll('li').forEach((li, i) => { li.className = !bad || i < at ? '' : i === at ? 'no' : 'off'; });
      const dot = lane.querySelector('.pulse');
      dot.replaceWith(dot.cloneNode());
      lane.querySelector('p').textContent = bad ? stop : pass;
    }
  };

  /* ---------- QA Hub screens ---------- */
  const SAY = {
    dashboard: 'Results per day, pass rate and code coverage for one project, on a dashboard each team arranges itself.',
    'test-run': 'Testers mark each step and say what happened. A failed step can become a Jira bug from the same screen.',
    'api-testing': 'Requests carry their own checks and pass values on, so a whole checkout can run as one collection.',
    'load-test': 'k6 load tests with live charts and pass or fail limits, so a slowdown is caught before release.',
    release: 'Quality gates check tests, stories, bugs and coverage, then say whether the release is ready and why.',
  };
  const tabs = [...document.querySelectorAll('[data-shot]')], screens = [...document.querySelectorAll('[data-screen]')];
  const show = (name) => {
    const now = screens.findIndex((s) => s.dataset.screen === name);
    for (const t of tabs) t.setAttribute('aria-pressed', t.dataset.shot === name);
    screens.forEach((s, i) => { s.dataset.pos = (i - now + 7) % 5 - 2; });
    $('hub-say').textContent = SAY[name];
  };
  for (const t of tabs) t.onclick = () => show(t.dataset.shot);
  for (const s of screens) s.onclick = () => show(s.dataset.screen);

  /* ---------- Data gate: which checks fail for each planted bug, taken from the project's own tests ---------- */
  const CAUGHT = {
    none: [], discount: ['amount'], repeat: ['amount', 'once'], drop: ['count', 'amount'], move: ['country'], cancel: ['daily'],
  };
  const bugs = [...document.querySelectorAll('[data-bug]')];
  const checks = [...document.querySelectorAll('[data-check]')];
  let run = 0;
  for (const b of bugs) b.onclick = async () => {
    const mine = ++run, bad = CAUGHT[b.dataset.bug], n = bad.length;
    for (const o of bugs) o.setAttribute('aria-pressed', o === b);
    // Run the checks one after another, then say what happened.
    if (moving) {
      $('gate').className = 'gate busy';
      $('verdict').innerHTML = '<b>Checking</b><span>Running nine checks on the new data.</span>';
      for (const li of checks) li.className = 'wait';
    }
    for (const li of checks) {
      if (moving) await new Promise((done) => setTimeout(done, 110));
      if (mine !== run) return;
      li.className = bad.includes(li.dataset.check) ? 'no' : '';
    }
    $('gate').className = n ? 'gate bad' : 'gate';
    $('verdict').innerHTML = n
      ? `<b>Blocked</b><span>${n} check${n > 1 ? 's' : ''} failed. The old data stays in place.</span>`
      : '<b>Published</b><span>Every check passed, so the new data goes out.</span>';
  };

  /* ---------- Framework picker ---------- */
  const WHY = {
    page: 'Only that screen’s page object is updated. The UI tests that use it stay as they are.',
    api: 'One method in the API client is updated. The API tests that call it stay as they are.',
    config: 'One set of config values is added. The same tests then run against the new environment.',
    driver: 'The driver manager gives each thread its own browser, so the same suite runs side by side on a laptop or in CI.',
    ci: 'The pipeline stops the build and publishes the report, so the failure is easy to find and never reaches customers.',
  };
  const asks = [...document.querySelectorAll('[data-hit]')];
  for (const b of asks) b.onclick = () => {
    for (const o of asks) o.setAttribute('aria-pressed', o === b);
    for (const p of document.querySelectorAll('.stack p')) p.classList.toggle('hit', p.dataset.part === b.dataset.hit);
    $('why').textContent = WHY[b.dataset.hit];
  };

  setMotion(moving);
}
