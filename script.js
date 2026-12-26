// The page reads fully without this file. It runs the four pickers.
{
  const $ = (id) => document.getElementById(id);

  /* ---------- Release check at the top ---------- */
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
      lane.querySelector('p').textContent = bad ? stop : pass;
    }
  };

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

  /* ---------- Data gate: which checks fail for each planted bug, taken from the project's own tests ---------- */
  const CAUGHT = {
    none: [], discount: ['amount'], repeat: ['amount', 'once'], drop: ['count', 'amount'], move: ['country'], cancel: ['daily'],
  };
  const bugs = [...document.querySelectorAll('[data-bug]')];
  for (const b of bugs) b.onclick = () => {
    const bad = CAUGHT[b.dataset.bug], n = bad.length;
    for (const o of bugs) o.setAttribute('aria-pressed', o === b);
    for (const li of document.querySelectorAll('[data-check]')) li.classList.toggle('no', bad.includes(li.dataset.check));
    $('gate').classList.toggle('bad', n > 0);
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
}
