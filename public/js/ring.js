// The Archive's opening: a ring of letters turning on a blue stage.
// No filter: A–Z, one strong capital each, from different neighbourhoods where possible.
// ?ch=X: up to 32 versions of X (one per photo), walking the city by neighbourhood.
// Drag, sideways wheel or arrow keys turn it; a side letter comes to the front;
// the front letter flips to the photo it was cut from; a second press goes deeper.
import { state, ALPHABET } from './store.js';
import { h, photoUrl, letterUrl, seeded } from './ui.js';
import { reduced } from './motion.js';
import { WEAK } from './weak.js';

const DEFAULT_CROP = [0.08, 0.08, 0.92, 0.92];
const thumbKey = (s) => `thumbs/${s.id}-${(s.crop || DEFAULT_CROP).map((v) => Math.round(v * 1000)).join('-')}.jpg`;

function pick(ch, srcOf, phone) {
  const good = state.archive.letters.filter((l) => !WEAK.has(l.id) && l.h >= 60);
  if (!ch) {
    const usedPlace = new Map(), rand = seeded('abc-ring'), out = [];
    for (const c of ALPHABET) {
      const vs = good.filter((l) => l.ch === c && !l.lc).sort((a, b) => b.h - a.h).slice(0, 12);
      if (!vs.length) continue;
      const order = new Map(vs.map((l) => [l, rand()]));
      vs.sort((a, b) => (usedPlace.get(srcOf(a)?.place) || 0) - (usedPlace.get(srcOf(b)?.place) || 0) || order.get(a) - order.get(b));
      const p = srcOf(vs[0])?.place; usedPlace.set(p, (usedPlace.get(p) || 0) + 1); out.push(vs[0]);
    }
    return out;
  }
  const best = new Map();
  for (const l of good) if (l.ch === ch && (!best.has(l.src) || l.h * (l.lc ? .8 : 1) > best.get(l.src).h * (best.get(l.src).lc ? .8 : 1))) best.set(l.src, l);
  return [...best.values()]
    .sort((a, b) => (srcOf(a)?.place || '').localeCompare(srcOf(b)?.place || '') || b.h - a.h)
    .slice(0, phone ? 18 : 32);
}

export function buildRing({ ch = null } = {}) {
  const srcs = new Map(state.archive.sources.map((s) => [s.id, s]));
  const srcOf = (l) => srcs.get(l.src);
  const phone = innerWidth < 720;
  const list = pick(ch, srcOf, phone);
  const total = ch ? state.archive.letters.filter((l) => l.ch === ch).length : 0;

  const ring = h('div', { class: 'ring' });
  const label = h('p', { class: 'ring-label label', 'aria-live': 'polite' });
  const stage = h('section', { class: 'ring-stage', tabindex: '0', 'aria-label': ch ? `Versions of ${ch}. Arrow keys turn, Enter flips.` : 'The alphabet. Arrow keys turn, Enter flips.' },
    ch ? h('div', { class: 'ring-count', 'aria-hidden': 'true' }, String(total)) : null,
    ring,
    label,
    h('p', { class: 'ring-hint label' }, 'Drag to turn · click to flip'));   // the filter line below carries the links
  if (!list.length) return stage;

  const H = phone ? 92 : 150, W = phone ? 76 : 128;
  const N = list.length, step = 360 / N;
  const R = Math.max(phone ? 160 : 340, (W / 2) / Math.tan(Math.PI / N) * 1.25);
  stage.style.setProperty('--hh', `${H}px`);
  stage.style.setProperty('--w', `${W}px`);
  const items = list.map((l, k) => {
    const el = h('button', { class: 'ring-item', type: 'button', tabindex: '-1', 'aria-label': `${l.lc ? l.ch.toLowerCase() : l.ch} from ${srcOf(l)?.title || ''}` },
      h('span', { class: 'g' }), h('span', { class: 'card' }, h('canvas'), h('i'), h('em')));
    el.style.setProperty('--m', `url("${letterUrl(l.id, l.v)}")`);
    el.style.transform = `rotateY(${k * step}deg) translateZ(${R}px)`;
    el.addEventListener('click', (e) => { if (moved) return; e.stopPropagation(); press(k); });
    ring.append(el);
    return { el, l };
  });

  // page-wide listeners live as long as the stage does
  const life = new AbortController(), on = { signal: life.signal };
  const gone = () => { if (stage.isConnected) return false; life.abort(); return true; };
  let theta = 0, vel = 0, target = null, flipped = null, lastFront = -1;
  const still = reduced();
  const front = () => ((Math.round(-theta / step) % N) + N) % N;
  const snap = () => Math.round(theta / step) * step;

  function paint() {
    ring.style.transform = `translateZ(${-R}px) rotateX(-9deg) rotateY(${theta}deg)`;
    const f = front();
    items.forEach(({ el }, k) => {
      el.classList.toggle('far', Math.cos((k * step + theta) * Math.PI / 180) < -0.05);
      el.classList.toggle('front', k === f);
    });
    if (f !== lastFront) {
      lastFront = f;
      const { l } = items[f], s = srcOf(l);
      document.dispatchEvent(new CustomEvent('ring:front', { detail: { src: l.src, id: l.id } }));   // the photo floor below lights this photo
      label.replaceChildren(h('b', {}, l.lc ? l.ch.toLowerCase() : l.ch), ` · N° ${s?.n ?? ''} · ${s?.title ?? ''} · ${s?.place ?? ''}`);
    }
  }

  // one animation loop, running only while the stage is on screen
  let raf = 0, last = 0, visible = true;
  function tick(t) {
    raf = 0;
    if (gone()) return;
    const dt = Math.min(48, t - (last || t)); last = t;
    if (!dragging) {
      if (target != null) {
        theta += (target - theta) * (still ? 1 : Math.min(1, dt / 140));
        if (Math.abs(target - theta) < .02) { theta = target; target = null; }
      } else if (Math.abs(vel) > .01) {
        theta += vel * dt / 16; vel *= Math.pow(.94, dt / 16);
        if (Math.abs(vel) < .08) { vel = 0; target = snap(); }
      } else if (!still && flipped == null) theta -= .025 * dt / 16;   // slow drift, about one turn in four minutes
    }
    paint();
    if (visible) raf = requestAnimationFrame(tick);
  }
  const run = () => { if (!raf && visible) { last = 0; raf = requestAnimationFrame(tick); } };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting && !document.hidden; run(); }).observe(stage);
  document.addEventListener('visibilitychange', () => { if (gone()) return; visible = !document.hidden; run(); }, on);

  // drag with inertia; vertical swipes still scroll the page
  let dragging = false, moved = false, px = 0, lastX = 0, lastT = 0;
  const k = phone ? .35 : .22;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    dragging = true; moved = false; px = lastX = e.clientX; lastT = performance.now(); vel = 0; target = null;
    stage.classList.add('drag');
  });
  addEventListener('pointermove', (e) => {
    if (!dragging || gone()) return;
    const dx = e.clientX - lastX, now = performance.now();
    if (!moved && Math.abs(e.clientX - px) > 5) { moved = true; unflip(); }
    if (moved) { theta += dx * k; vel = dx * k * 16 / Math.max(1, now - lastT); }
    lastX = e.clientX; lastT = now; run();
  }, on);
  const end = () => {
    if (!dragging) return;
    dragging = false; stage.classList.remove('drag');
    if (Math.abs(vel) < .08 || still) { vel = 0; target = snap(); }
    setTimeout(() => { moved = false; }, 0); run();
  };
  addEventListener('pointerup', end, on); addEventListener('pointercancel', end, on);
  stage.addEventListener('wheel', (e) => {
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
    if (!d) return;
    e.preventDefault(); unflip(); vel = 0;
    target = (target ?? snap()) - Math.sign(d) * step; run();
  }, { passive: false });
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); unflip(); target = (target ?? snap()) + (e.key === 'ArrowLeft' ? step : -step); run(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(front()); }
    else if (e.key === 'Escape') { if (flipped != null) unflip(); else if (ch) location.hash = '#/archive'; }
  });

  // a side letter turns to the front; the front one flips to its photo; pressed again, it goes deeper
  const faceTo = (i) => { let d = (-(i * step) - theta) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; target = theta + d; vel = 0; run(); };
  function press(i) {
    const f = front();
    if (i !== f) { unflip(); faceTo(i); return; }
    if (flipped === i) { const { l } = items[i]; location.hash = ch ? `#/archive/${encodeURIComponent(l.src)}` : `#/archive?ch=${encodeURIComponent(l.ch)}`; return; }
    flip(i);
  }
  function flip(i) {
    unflip(); flipped = i; faceTo(i);   // square to the visitor, so the photo isn't seen at an angle
    const { el, l } = items[i], s = srcOf(l);
    el.querySelector('i').textContent = `N° ${s?.n ?? ''}`;
    el.querySelector('em').textContent = ch ? 'Open the photo →' : `Every ${l.ch} →`;
    drawPrint(el.querySelector('canvas'), s);
    const base = el.style.transform, half = still ? 0 : 200;
    el.animate([{ transform: base }, { transform: `${base} translateZ(60px) rotateY(90deg)` }], { duration: half, easing: 'cubic-bezier(.5,0,.9,.5)' })
      .finished.then(() => {
        if (flipped !== i) return;
        el.classList.add('flipped');
        el.animate([{ transform: `${base} translateZ(60px) rotateY(-90deg)` }, { transform: `${base} translateZ(60px)` }], { duration: half * 1.5, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
      });
  }
  function unflip() {
    if (flipped == null) return;
    const { el } = items[flipped]; flipped = null;
    el.getAnimations().forEach((a) => a.cancel());
    el.classList.remove('flipped');
  }
  async function drawPrint(c, s) {
    if (!s) return;
    const dpr = devicePixelRatio || 1, w = H * 1.15, hh = H * 1.3;
    c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr);
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    try {
      const blob = await fetch(photoUrl(thumbKey(s))).then((r) => (r.ok ? r.blob() : Promise.reject()))
        .catch(() => fetch(photoUrl(s.photo)).then((r) => r.blob()));
      const img = await createImageBitmap(blob);
      ctx.save();   // a plain rectangle in full colour: the moment you see the real sign
      const sc = Math.max(w / img.width, hh / img.height);
      ctx.drawImage(img, (w - img.width * sc) / 2, (hh - img.height * sc) / 2, img.width * sc, img.height * sc);
      ctx.restore();
    } catch { /* no photo: the tag and caption still say where it came from */ }
  }

  run();
  return stage;
}
