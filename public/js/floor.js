// The photo floor: every photo as a plain upright panel standing on a wide oval,
// seen from above and turning slowly, grouped into arcs by neighbourhood.
// Panels are fins (their faces point along the ring), so the sides show faces and the front and back show edges.
// Colour: ink→paper duotone by default; blue→paper for photos that hold the chosen letter or barri;
// full colour while a single panel is hovered or focused.
import { state, lettersOf } from './store.js';
import { h, photoUrl, letterUrl } from './ui.js';
import { reduced } from './motion.js';
import { WEAK } from './weak.js';

const DEFAULT_CROP = [0.08, 0.08, 0.92, 0.92];
const thumbKey = (s) => `thumbs/${s.id}-${(s.crop || DEFAULT_CROP).map((v) => Math.round(v * 1000)).join('-')}.jpg`;
const TILT = 62;                 // degrees the plate leans back
const INK = [0x11, 0x11, 0x11], PAPER = [0xF1, 0xEE, 0xE6], BLUE = [0x1F, 0x3F, 0xBF];
const placeOf = (s) => (s.place && s.place !== 'Barcelona' ? s.place : 'Barcelona');

// ---------- duotones, baked once per photo ----------
const baked = new Map();   // id -> Promise<{ink, blue, full}>
function bake(s, pw, ph) {
  if (baked.has(s.id)) return baked.get(s.id);
  const p = (async () => {
    const blob = await fetch(photoUrl(thumbKey(s))).then((r) => (r.ok ? r.blob() : Promise.reject()))
      .catch(() => fetch(photoUrl(s.photo)).then((r) => r.blob()));
    const full = URL.createObjectURL(blob);
    const bmp = await createImageBitmap(blob);
    const W = pw * 2, H = ph * 2;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.filter = 'grayscale(1) contrast(1.15)';
    const k = Math.max(W / bmp.width, H / bmp.height);
    ctx.drawImage(bmp, (W - bmp.width * k) / 2, (H - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
    const src = ctx.getImageData(0, 0, W, H);
    const tone = (lo) => {
      const out = new ImageData(W, H), d = out.data, g = src.data;
      for (let i = 0; i < g.length; i += 4) {
        const L = g[i] / 255;
        d[i] = lo[0] + (PAPER[0] - lo[0]) * L; d[i + 1] = lo[1] + (PAPER[1] - lo[1]) * L; d[i + 2] = lo[2] + (PAPER[2] - lo[2]) * L; d[i + 3] = 255;
      }
      ctx.putImageData(out, 0, 0);
      return new Promise((res) => c.toBlob((b) => res(URL.createObjectURL(b)), 'image/jpeg', 0.86));
    };
    const ink = await tone(INK), blue = await tone(BLUE);
    return { ink, blue, full };
  })();
  baked.set(s.id, p);
  p.catch(() => baked.delete(s.id));
  return p;
}

// the letter a photo shows when the floor answers "where is every X?"
function letterIn(s, ch) {
  const ls = lettersOf(s.id).filter((l) => l.ch === ch && !WEAK.has(l.id));
  return ls.sort((a, b) => (a.lc - b.lc) || b.h - a.h)[0] || null;
}

export function buildFloor({ ch = null } = {}) {
  const phone = innerWidth < 720;
  const PW = phone ? 40 : 54, PH = phone ? 50 : 68;
  const all = state.archive.sources.filter((s) => s.photo);
  // group by neighbourhood, biggest first, "Barcelona" (no known barri) last
  const byPlace = new Map();
  for (const s of all) { const k = placeOf(s); if (!byPlace.has(k)) byPlace.set(k, []); byPlace.get(k).push(s); }
  let places = [...byPlace].sort((a, b) => (a[0] === 'Barcelona') - (b[0] === 'Barcelona') || b[1].length - a[1].length);
  if (phone) {   // keep about 60 panels, in proportion to each barri
    const cap = 60, k = cap / all.length;
    places = places.map(([p, ss]) => [p, ss.slice(0, Math.max(2, Math.round(ss.length * k)))]);
  }
  const holds = ch ? new Set(state.archive.letters.filter((l) => l.ch === ch).map((l) => l.src)) : null;

  const plate = h('div', { class: 'plate' });
  const labels = h('div', { class: 'floor-labels' });
  const sr = h('nav', { class: 'sr-only', 'aria-label': 'Photos by neighbourhood' });
  const stage = h('section', { class: 'floor-stage', tabindex: '0', 'aria-label': 'Photos, grouped by neighbourhood. Arrow keys turn.' }, plate, labels, sr);

  const panels = [];
  for (const [place, ss] of places) {
    const group = [];
    for (const s of ss) {
      const img = h('img', { alt: '', decoding: 'async', draggable: 'false' });
      const a = h('a', { class: 'panel', href: `#/archive/${encodeURIComponent(s.id)}`, tabindex: '-1', draggable: 'false', 'aria-label': `N° ${s.n} ${s.title}, ${place}` }, img);
      const lt = ch && holds.has(s.id) ? letterIn(s, ch) : null;
      if (lt) {
        const g = h('span', { class: 'panel-letter' });
        g.style.setProperty('--m', `url("${letterUrl(lt.id, lt.v)}")`);
        g.style.aspectRatio = `${lt.w} / ${lt.h}`;
        a.append(g);
      }
      a.addEventListener('click', (e) => { if (moved) e.preventDefault(); });
      a.addEventListener('pointerenter', () => { if (img.dataset.full) img.src = img.dataset.full; });
      a.addEventListener('pointerleave', () => { if (img.dataset.tone) img.src = img.dataset.tone; });
      plate.append(a);
      const p = { s, a, img, place, lit: false };
      panels.push(p); group.push(p);
    }
    const lab = h('button', { class: 'floor-label label', type: 'button' }, place === 'Barcelona' ? 'Barcelona, elsewhere' : place, h('sup', {}, String(ss.length)));
    lab.addEventListener('click', () => choose(chosen === place ? null : place));
    labels.append(lab);
    places.find((x) => x[0] === place).push(lab, group);
    sr.append(h('h3', {}, place), h('ul', {}, ...ss.map((s) => h('li', {}, h('a', { href: `#/archive/${encodeURIComponent(s.id)}` }, `N° ${s.n} ${s.title}`)))));
  }

  // ---------- layout: angles around the oval ----------
  const vw = Math.min(innerWidth, 1600);
  const RX = phone ? vw * 0.44 : Math.min(vw * 0.36, 540), RY = RX * (phone ? 0.95 : 0.72);
  let chosen = null;
  const slotAngle = new Map();   // panel -> angle (deg) on the oval, or null when flown out
  const midAngle = new Map();    // place -> label angle
  const shown = new Map();       // place -> how many of its panels are on the ring
  function layout() {
    const showing = places.filter(([p]) => !chosen || p === chosen);
    const GAP = chosen ? 0 : 3;
    const vis = showing.flatMap(([, , , group]) => group.filter((q) => !holds || holds.has(q.s.id)));
    const total = vis.length + GAP * showing.length;
    let i = 0; const step = 360 / Math.max(1, total);
    midAngle.clear(); slotAngle.clear(); shown.clear();
    for (const [p, , , group] of showing) {
      const g = group.filter((q) => !holds || holds.has(q.s.id));
      if (!g.length) continue;
      const start = i;
      for (const q of g) { slotAngle.set(q, i * step); i++; }
      midAngle.set(p, ((start + i - 1) / 2) * step); shown.set(p, g.length);
      i += GAP;
    }
    const big = chosen || (holds && vis.length < 50);
    panels.forEach((q, k) => {
      const ang = slotAngle.get(q);
      const out = ang == null;
      const a = out ? (k / panels.length) * 360 : ang;
      const r = out ? 1.7 : 1;
      const rad = a * Math.PI / 180;
      const x = Math.cos(rad) * RX * r, y = Math.sin(rad) * RY * r;
      const sc = big && !out ? 1.35 : 1;
      q.a.style.transform = `translate3d(${x}px, ${y}px, ${out ? 140 : 0}px) rotateZ(${a}deg) rotateX(-90deg) scale(${sc})`;
      q.a.style.opacity = out ? '0' : '1';
      q.a.style.pointerEvents = out ? 'none' : '';
      q.a.style.transitionDelay = still ? '0ms' : `${Math.round((k % 40) * 6)}ms`;
      q.a.tabIndex = out ? -1 : 0;
      q.lit = !!(holds && holds.has(q.s.id)) || !!chosen;
      tone(q);
    });
    // small barris keep their arc but not a floating name (they stay in the screen-reader list), so the ring stays calm
    for (const [p, , lab] of places) { lab.classList.toggle('on', p === chosen); lab.hidden = !midAngle.has(p) || (p !== chosen && shown.get(p) < 3); }
  }
  function tone(q) {
    const want = q.lit || q === front ? 'blue' : 'ink';
    if (q.toneName === want && q.img.dataset.tone) return;
    q.toneName = want;
    if (q.urls) { q.img.dataset.tone = q.urls[want]; if (!q.a.matches(':hover')) q.img.src = q.urls[want]; }
  }
  function choose(place) { chosen = place; layout(); }

  // ---------- turning ----------
  let theta = -90, vel = 0, raf = 0, last = 0, visible = false, front = null;
  const still = reduced();
  const tilt = still ? 0 : TILT;
  const life = new AbortController(), on = { signal: life.signal };
  const gone = () => { if (stage.isConnected) return false; life.abort(); return true; };
  const persp = phone ? 1100 : 1600, cosT = Math.cos(tilt * Math.PI / 180), sinT = Math.sin(tilt * Math.PI / 180);
  function paint() {
    plate.style.transform = `rotateX(${tilt}deg) rotateZ(${theta}deg)`;
    // labels: project each arc's midpoint (a little outside the oval) to the screen, flat and upright
    const t = theta * Math.PI / 180;
    const boxes = [];
    // the chosen barri's name is placed first and always shown, so it can be clicked to go back to all
    for (const [p, , lab] of [...places].sort((a, b) => (b[0] === chosen) - (a[0] === chosen))) {
      if (!midAngle.has(p)) continue;
      const a = midAngle.get(p) * Math.PI / 180;
      const x0 = Math.cos(a) * RX * 1.22, y0 = Math.sin(a) * RY * 1.22;
      const x = x0 * Math.cos(t) - y0 * Math.sin(t), y = x0 * Math.sin(t) + y0 * Math.cos(t);
      const z = y * sinT, k = persp / (persp - z);
      let sx = x * k, sy = y * cosT * k - 12;
      if (p === chosen) { sx = 0; sy = RY * cosT + 54; }   // the chosen name sits front and centre, under the ring
      lab.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      // hide a label that would sit on another one or run off the stage; the biggest barris claim their place first
      const w = lab._w || (lab._w = lab.offsetWidth || 120), half = stage.clientWidth / 2 - 8;
      const clash = p !== chosen && (Math.abs(sx) + w / 2 > half || boxes.some(([bx, by, bw]) => Math.abs(bx - sx) < (bw + w) / 2 + 6 && Math.abs(by - sy) < 18));
      lab.style.visibility = clash ? 'hidden' : '';
      if (!clash) boxes.push([sx, sy, w]);
    }
  }
  function tick(ts) {
    raf = 0;
    if (gone()) return;
    const dt = Math.min(48, ts - (last || ts)); last = ts;
    if (!dragging) {
      if (Math.abs(vel) > .01) { theta += vel * dt / 16; vel *= Math.pow(.94, dt / 16); }
      else if (!still && !hovering) theta += .03 * dt / 16;
    }
    paint();
    if (visible) raf = requestAnimationFrame(tick);
  }
  const run = () => { if (!raf && visible) { last = 0; raf = requestAnimationFrame(tick); } };
  // the floor only turns while at least half of it is on screen, so the two rings never both move in view
  new IntersectionObserver(([e]) => { visible = e.intersectionRatio >= 0.5 && !document.hidden; if (visible) run(); paint(); }, { threshold: [0, 0.5, 1] }).observe(stage);

  let dragging = false, moved = false, hovering = false, px = 0, lastX = 0, lastT = 0;
  const kx = phone ? .3 : .16;
  stage.addEventListener('pointerenter', () => { hovering = true; });
  stage.addEventListener('pointerleave', () => { hovering = false; });
  stage.addEventListener('pointerdown', (e) => { if (e.button) return; dragging = true; moved = false; px = lastX = e.clientX; lastT = performance.now(); vel = 0; stage.classList.add('drag'); });
  addEventListener('pointermove', (e) => {
    if (!dragging || gone()) return;
    const dx = e.clientX - lastX, now = performance.now();
    if (!moved && Math.abs(e.clientX - px) > 5) moved = true;
    if (moved) { theta -= dx * kx; vel = -dx * kx * 16 / Math.max(1, now - lastT); }
    lastX = e.clientX; lastT = now; if (!raf) paint();
  }, on);
  const end = () => { if (!dragging) return; dragging = false; stage.classList.remove('drag'); if (still) vel = 0; setTimeout(() => { moved = false; }, 0); run(); };
  addEventListener('pointerup', end, on); addEventListener('pointercancel', end, on);
  stage.addEventListener('wheel', (e) => {
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
    if (!d) return; e.preventDefault(); theta -= d * .12; paint();
  }, { passive: false });
  stage.addEventListener('keydown', (e) => {
    if (e.target !== stage) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); theta += e.key === 'ArrowLeft' ? 12 : -12; paint(); }
  });

  // the letter ring above says which letter faces the visitor: its photo comes forward in blue
  document.addEventListener('ring:front', (e) => {
    if (gone()) return;
    const q = panels.find((x) => x.s.id === e.detail?.src);
    const prev = front; front = q || null;
    if (prev) { prev.a.classList.remove('front'); tone(prev); }
    if (front) { front.a.classList.add('front'); tone(front); }
  }, on);

  // bake the duotones after the letters have painted, biggest barri first
  const queue = places.flatMap(([, , , group]) => group);
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 60));
  let n = 0;
  const next = () => {
    if (gone()) return;
    const batch = queue.slice(n, n + 6); n += 6;
    if (!batch.length) return;
    Promise.all(batch.map((q) => bake(q.s, PW, PH).then((u) => {
      q.urls = u; q.img.dataset.full = u.full; q.toneName = null; tone(q);
      q.img.addEventListener('load', () => q.a.classList.add('ready'), { once: true });
    }).catch(() => q.a.classList.add('ready')))).then(() => idle(next));
  };
  idle(next);

  stage.style.setProperty('--pw', `${PW}px`);
  stage.style.setProperty('--ph', `${PH}px`);
  stage.style.setProperty('--persp', `${persp}px`);
  layout(); paint();
  return stage;
}
