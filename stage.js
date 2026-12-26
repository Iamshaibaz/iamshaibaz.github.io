// Computers draw the pipeline live in 3D. Phones and tablets play the same scene as ready-made video,
// which looks sharper and leaves the phone almost nothing to work out.
const journey = document.getElementById('journey'), root = document.documentElement;
const touch = matchMedia('(pointer: coarse)').matches, canPlay = document.createElement('video').canPlayType('video/mp4; codecs="avc1.64002A"');

const reel = async () => {
  const view = journey.querySelector('.view'), canvas = document.getElementById('scene');
  const stops = [...journey.querySelectorAll('[data-stop]')], links = [...journey.querySelectorAll('.rail a')];
  const wide = matchMedia('(min-aspect-ratio: 1/1)'), still = () => root.classList.contains('still');
  const clamp = (v) => Math.min(1, Math.max(0, v)), smooth = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };

  // 60 pictures a second scrolls best: next to a 30 video the browser itself skips. 30 is only for phones that can't keep up.
  let rate = 60;
  try {
    const video = { contentType: 'video/mp4; codecs="avc1.64002A"', width: 1080, height: 1920, bitrate: 2.5e6, framerate: 60 };
    const able = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video });
    if (!able.smooth) rate = 30;
  } catch { /* An older browser: start with 60 and watch for missed pictures. */ }
  if (navigator.connection?.saveData) rate = 30;

  const box = document.createElement('div');
  box.className = 'reel';
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', canvas.getAttribute('aria-label'));
  const clips = stops.map((_, i) => {
    const v = document.createElement('video');
    v.muted = v.loop = v.playsInline = v.disableRemotePlayback = true;
    v.preload = 'auto';
    v.tabIndex = -1;
    v.className = `clip-${i}`;
    box.append(v);
    return { v, i, on: null, src: '', broken: false };
  });
  canvas.replaceWith(box);
  journey.classList.add('ready');

  let seen = true, spot = 0, shade = '', step = -1, frame = 0;
  const name = (i) => `assets/reel/${wide.matches ? 'wide' : 'tall'}-${i}`;
  const start = (c) => c.v.play().catch(() => {}); // refused in battery saving: the still picture stays
  // Only the clip on screen and its neighbours are kept, so the phone never holds six at once.
  const load = () => {
    const near = Math.round(spot);
    for (const c of clips) {
      const close = Math.abs(c.i - near) <= 1;
      if (close) { const poster = name(c.i) + '.webp'; if (!c.v.poster.endsWith(poster)) c.v.poster = poster; }
      const first = clips[near].v, ready = c.i === near || first.readyState > 3 || c.src;
      const src = c.broken ? '' : close && !still() ? (ready ? `${name(c.i)}-${rate}.mp4` : '') : still() ? c.src : '';
      if (src === c.src) continue;
      c.src = src;
      if (src) c.v.src = src; else { c.v.removeAttribute('src'); c.v.load(); }
    }
    play();
  };
  const play = () => { for (const c of clips) { if (c.on && c.src && seen && !still()) { if (c.v.paused) start(c); } else if (!c.v.paused) c.v.pause(); } };

  // Where the reader is, from 0 (first screen) to 5 (last stop).
  let places = null;
  const measure = () => { const top = journey.getBoundingClientRect().top; places = stops.map((s) => { const b = s.getBoundingClientRect(); return b.top + b.height / 2 - top; }); };
  const wanted = () => {
    if (!places) measure();
    const middle = innerHeight / 2 - journey.getBoundingClientRect().top, mids = places.map((y) => y - middle);
    if (mids[0] >= 0) return 0;
    for (let i = 1; i < mids.length; i++) if (mids[i] > 0) return i - 1 + mids[i - 1] / (mids[i - 1] - mids[i]);
    return mids.length - 1;
  };
  // Hold at each stop. In between, move along the line and blend into the next picture.
  const place = () => {
    frame = 0;
    const was = Math.round(spot);
    spot = wanted();
    const i = Math.min(clips.length - 1, Math.floor(spot)), go = smooth(0.2, 0.8, spot - i);
    let changed = false;
    for (const c of clips) {
      const on = c.i === i ? go < 1 : c.i === i + 1 && go > 0;
      if (on !== c.on) { c.on = on; c.v.classList.toggle('on', on); changed = true; }
      if (!on) continue;
      const d = c.i === i ? go : go - 1; // 0 when it fills the screen, 1 when left behind, -1 before it arrives
      c.v.style.transform = still() ? 'none' : `translate3d(${(-d * 9).toFixed(2)}%,0,0) scale(${(1 + Math.abs(d) * 0.2).toFixed(4)})`;
      c.v.style.opacity = c.i === i ? 1 : smooth(0.42, 0.58, go).toFixed(3);
    }
    const first = (1 - smooth(0, 0.8, i + go)).toFixed(2), now = Math.round(spot);
    if (shade !== first) journey.style.setProperty('--first', shade = first);
    if (step !== now) links.forEach((a, n) => { if (n + 1 === now) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); });
    step = now;
    if (now !== was) load(); else if (changed) play();
  };
  const ask = () => { if (!frame) frame = requestAnimationFrame(place); };
  addEventListener('scroll', () => { if (seen) ask(); }, { passive: true });
  new ResizeObserver(() => { places = null; ask(); }).observe(journey);
  wide.addEventListener('change', () => { places = null; load(); ask(); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) ask(); play(); }).observe(journey);
  new MutationObserver(() => { load(); ask(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  addEventListener('touchend', play, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) play(); });
  for (const c of clips) {
    c.v.addEventListener('canplaythrough', () => { if (c.i === Math.round(spot)) load(); });
    // A clip the phone can't play: try the lighter one, then keep the still picture.
    c.v.addEventListener('error', () => { if (!c.src || !c.v.error) return; if (c.src.endsWith('-60.mp4')) rate = 30; else c.broken = true; load(); });
  }

  // A phone that still misses pictures gets the lighter 30-a-second version.
  let shown = 0, missed = 0, seenClip = null;
  const watch = setInterval(() => {
    const v = clips[Math.round(spot)].v, q = v.getVideoPlaybackQuality?.();
    if (!q || rate === 30) return clearInterval(watch);
    if (v !== seenClip) { seenClip = v; shown = q.totalVideoFrames; missed = q.droppedVideoFrames; return; }
    const total = q.totalVideoFrames - shown, lost = q.droppedVideoFrames - missed;
    shown = q.totalVideoFrames; missed = q.droppedVideoFrames;
    if (total > 90 && lost / total > 0.15) { rate = 30; clearInterval(watch); load(); }
  }, 3000);

  place();
  load();
  window.pipeline = { at: () => spot, rate: () => rate, clips };
};

if (touch && canPlay) reel(); else import('./scene.js');
