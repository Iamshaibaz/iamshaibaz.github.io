// The page reads fully without this file. It runs the conveyor and the framework picker.
{
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';

  /* ---------- Conveyor ---------- */
  const BELT = 380, GATE = 900, TRAP = 1098, TRUCK = 1370;
  const SPEED = 125;      // scene units per second
  const GAP = 235;        // distance between builds
  const PATTERN = [0, 0, 1, 0, 0, 0, 1]; // 1 = has a bug

  const scene = $('scene'), layer = $('parcels'), count = $('count'), pause = $('pause');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let items = [], queue = [], step = 0, shipped = 0, blocked = 0;
  let playing = !calm.matches, onScreen = true, last = 0, frame = 0, mood = '', moodLeft = 0, trap = 0;

  // Narrow screens zoom in on the gate instead of shrinking the whole factory.
  const fit = () => {
    const w = innerWidth;
    scene.setAttribute('viewBox', w <= 640 ? '640 36 580 524' : w <= 960 ? '420 36 1020 524' : '0 0 1440 560');
  };

  const add = (x, bug) => {
    const el = document.createElementNS(NS, 'use');
    el.setAttribute('href', bug ? '#bug' : '#parcel');
    layer.append(el);
    items.push({ el, x, y: BELT, bug, turn: 0, fall: 0, seen: x > GATE });
  };

  // A falling build shrinks a little so it fits inside the bin.
  const place = (p) => p.el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.turn.toFixed(1)}) scale(${(1 - 0.45 * Math.min(1, (p.y - BELT) / 130)).toFixed(3)})`);
  const tally = () => { count.textContent = `${shipped} shipped, ${blocked} blocked`; };

  const setMood = (m) => {
    if (m === mood) return;
    mood = m;
    const bad = m === 'bad';
    const colour = bad ? '#ff4a2e' : '#ffce2b';
    $('face').setAttribute('stroke', colour);
    $('lamp').setAttribute('fill', colour);
    $('beam').setAttribute('fill', colour);
    $('eyes').setAttribute('d', bad ? 'M858 184l18 9M942 184l-18 9' : 'M868 188v10M932 188v10');
    $('mouth').setAttribute('d', bad ? 'M876 228q24-18 48 0' : m === 'good' ? 'M872 212q28 30 56 0' : 'M876 218q24 18 48 0');
  };

  const tick = (dt) => {
    const lastX = items.length ? Math.min(...items.filter((p) => !p.fall).map((p) => p.x), Infinity) : Infinity;
    // New builds join just out of view, so a pressed button shows its result quickly.
    const start = scene.viewBox.baseVal.x - 60;
    if (lastX - start >= GAP) add(start, queue.length ? queue.shift() : PATTERN[step++ % PATTERN.length]);

    let open = false;
    for (const p of items) {
      if (p.fall) {
        p.fall += 900 * dt;
        p.y += p.fall * dt;
        p.turn += 40 * dt;
      } else {
        p.x += SPEED * dt;
        if (!p.seen && p.x >= GATE) { p.seen = true; setMood(p.bug ? 'bad' : 'good'); moodLeft = 1.5; }
        if (p.bug && p.x >= TRAP) { p.x = TRAP; p.fall = 1; }
      }
      if (p.bug && p.x > TRAP - 24 && p.y < BELT + 110) open = true;
      place(p);
    }
    items = items.filter((p) => {
      const out = p.y > BELT + 165, sent = p.x > TRUCK;
      if (out) blocked++;
      if (sent) shipped++;
      if (out || sent) { p.el.remove(); tally(); }
      return !(out || sent);
    });

    if (moodLeft > 0 && (moodLeft -= dt) <= 0) setMood('');
    trap += ((open ? 80 : 0) - trap) * Math.min(1, dt * 14);
    $('flapL').setAttribute('transform', `rotate(${trap.toFixed(1)} 1036 385)`);
    $('flapR').setAttribute('transform', `rotate(${(-trap).toFixed(1)} 1160 385)`);
  };

  const loop = (now) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    tick(dt);
    frame = requestAnimationFrame(loop);
  };
  const sync = () => {
    cancelAnimationFrame(frame);
    pause.textContent = playing ? 'Pause' : 'Play';
    if (playing && onScreen) { last = performance.now(); frame = requestAnimationFrame(loop); }
  };
  const send = (bug) => {
    if (queue.length < 6) queue.push(bug);
    if (!playing) { playing = true; sync(); }
  };

  fit();
  layer.replaceChildren();
  [[1225, 0], [990, 0], [755, 1], [520, 0], [285, 0], [50, 1]].forEach(([x, b]) => { add(x, b); place(items.at(-1)); });
  tally();
  $('send-good').onclick = () => send(0);
  $('send-bug').onclick = () => send(1);
  pause.onclick = () => { playing = !playing; sync(); };
  addEventListener('resize', fit);
  calm.addEventListener('change', () => { playing = !calm.matches; sync(); });
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }).observe(scene);

  /* ---------- QA Hub screens ---------- */
  const SHOTS = {
    dashboard: ['QA Hub dashboard with test case counts, results per day, automation pass rate and code coverage',
      'Results per day, pass rate and code coverage for one project, on a dashboard each team arranges itself.'],
    'test-run': ['A test run where two steps passed and the third failed, with a Create bug button',
      'Testers mark each step and say what happened. A failed step can become a Jira bug from the same screen.'],
    'api-testing': ['An API request that places an order, with a 201 response and all 5 assertions passed',
      'Requests carry their own checks and pass values on, so a whole checkout can run as one collection.'],
    'load-test': ['A load test with 40 virtual users, all thresholds met, and four charts over time',
      'k6 load tests with live charts and pass or fail limits, so a slowdown is caught before release.'],
    release: ['A release marked Not ready because 2 of its 8 quality gates failed',
      'Quality gates check tests, stories, bugs and coverage, then say whether the release is ready and why.'],
  };
  const tabs = [...document.querySelectorAll('[data-shot]')];
  for (const b of tabs) b.onclick = () => {
    const [alt, say] = SHOTS[b.dataset.shot];
    for (const o of tabs) o.setAttribute('aria-pressed', o === b);
    $('hub-shot').src = `assets/qahub-${b.dataset.shot}.webp`;
    $('hub-shot').alt = alt;
    $('hub-say').textContent = say;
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
}
