// Opening: the cutting log. The first time the site opens, every letter in the archive is laid
// down photo by photo, in reading order, into one page of type. The first photos are slow (you
// see the cutting), the rest accelerate. Then everything except the homepage's letters falls
// away and those lift into their places. One canvas; letters come from the glyph pack
// (/api/glyphs), one request for the whole archive, drawn as they arrive. Never invented: a letter
// whose path has not arrived is simply not drawn.
import { EASE, DUR } from './motion.js';
import { state, COLOURS, BLUES } from './store.js';
import { h } from './ui.js';
import { paths, loadPack } from './glyphpack.js';

const SEEN_KEY = 'tl.opening';
const SLOW = [700, 450, 320];   // the first photos, one by one (ms per photo)
const FAST = 1500;              // every other photo, accelerating
const HOLD = 600;               // the whole archive on one page
const FALL = 650;
const TRAVEL = 900;
const SKIP_SPEED = 0.4;         // a skipped opening still lands, just faster

export function firstVisit() {
  try { return localStorage.getItem(SEEN_KEY) !== '1'; } catch { return false; }
}
function markSeen() {
  try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked: it may play again */ }
}

// ---------- easing ----------

function bezier(x1, y1, x2, y2) {
  const a = (p, q) => 1 - 3 * q + 3 * p;
  const b = (p, q) => 3 * q - 6 * p;
  const at = (t, p, q) => ((a(p, q) * t + b(p, q)) * t + 3 * p) * t;
  const slope = (t, p, q) => 3 * a(p, q) * t * t + 2 * b(p, q) * t + 3 * p;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const s = slope(t, x1, x2);
      if (Math.abs(s) < 1e-6) break;
      t = Math.min(1, Math.max(0, t - (at(t, x1, x2) - x) / s));
    }
    return at(t, y1, y2);
  };
}
const LIFT = bezier(0.16, 1, 0.3, 1);       // the homepage's PEEL_IN
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------- the opening ----------

// targets(): the homepage's letters, [{ l, x, y, w, h, rot, tint, sat }] in viewport px.
// info: the homepage's count line, where the counter comes to rest.
export function play({ targets, info, reduce = false }) {
  markSeen();
  const letters = state.archive.letters;
  const W = innerWidth;
  const H = innerHeight;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const gut = Math.max(12, Math.min(28, W * 0.022));
  const small = W < 700;

  const canvas = h('canvas', { 'aria-hidden': 'true', width: Math.round(W * dpr), height: Math.round(H * dpr) });
  const count = h('p', { class: 'opening-count label', 'aria-hidden': 'true' }, '0000');
  const status = h('p', { class: 'sr-only', role: 'status' });
  const skipBtn = h('button', { type: 'button', class: 'opening-skip link', onclick: () => skip() }, 'Skip');
  const overlay = h('div', { class: 'opening' }, canvas, count, skipBtn, status);
  document.body.prepend(overlay);
  const ctx = canvas.getContext('2d');
  // The laid page is drawn once into its own canvas; frames copy from it.
  const field = document.createElement('canvas');
  field.width = canvas.width; field.height = canvas.height;
  const fctx = field.getContext('2d');
  fctx.scale(dpr, dpr);
  fctx.fillStyle = COLOURS.ink;

  // Photo by photo, in the order they were catalogued.
  const groups = [];
  const bySrc = new Map();
  for (const s of state.archive.sources) {
    const g = { s, items: [] };
    groups.push(g); bySrc.set(s.id, g);
  }
  for (const l of letters) {
    let g = bySrc.get(l.src);
    if (!g) { g = { s: { id: l.src, n: '', title: l.src }, items: [] }; groups.push(g); bySrc.set(l.src, g); }
    g.items.push({ l });
  }
  const used = groups.filter((g) => g.items.length);

  // One page of type: rows of equal height, a wider space between photos. The row height is the
  // largest that fits every letter between the counter and the bottom edge.
  const fx0 = gut; const fx1 = W - gut;
  const fy0 = small ? 52 : 60; const fy1 = H - gut;
  const sumRatio = letters.reduce((s, l) => s + l.w / l.h, 0);
  const flow = (rh) => {
    const gap = rh * 0.14; const srcGap = rh * 0.8; const lineH = rh * 1.25;
    let x = fx0; let y = fy0;
    for (const g of used) {
      for (const it of g.items) {
        const w = (it.l.w / it.l.h) * rh;
        if (x + w > fx1 && x > fx0) { x = fx0; y += lineH; }
        Object.assign(it, { x, y, w, h: rh });
        x += w + gap;
      }
      x += srcGap - gap;
    }
    return y + rh;
  };
  let rh = Math.sqrt(((fx1 - fx0) * (fy1 - fy0)) / ((sumRatio + letters.length * 0.14 + used.length * 0.8) * 1.25));
  for (let i = 0; i < 40 && flow(rh) > fy1; i++) rh *= 0.97;

  // Timetable: each letter gets the moment it is laid.
  const fastN = Math.max(0, used.length - SLOW.length);
  const r = fastN > 1 ? (8 / 300) ** (1 / (fastN - 1)) : 1;
  const raw = Array.from({ length: fastN }, (_, k) => 300 * r ** k);
  const rawSum = raw.reduce((s, d) => s + d, 0) || 1;
  let t = reduce ? 0 : 200;
  used.forEach((g, gi) => {
    const slot = gi < SLOW.length ? SLOW[gi] : (raw[gi - SLOW.length] / rawSum) * FAST;
    const span = gi < SLOW.length ? Math.min(slot - 60, g.items.length * 45) : slot;
    g.start = t; g.slow = gi < SLOW.length;
    g.items.forEach((it, k) => { it.at = t + (span * k) / g.items.length; it.g = g; });
    t += reduce ? 0 : slot;
  });
  const laidAt = t;
  const order = used.flatMap((g) => g.items);

  const finalText = () => info?.textContent || `${letters.length} letters · ${used.length} sources`;
  const pad = (n) => String(n).padStart(4, '0');
  const label = (g, n) => {
    const max = small ? 16 : 30;
    const title = String(g.s.title || '').toUpperCase();
    return `N°${String(g.s.n).padStart(3, '0')} ${title.length > max ? `${title.slice(0, max - 1)}…` : title} · ${pad(n)}`;
  };

  let next = 0;           // next letter in the timetable
  const late = [];        // scheduled, but the path has not arrived yet
  let laid = 0;
  let hand = reduce ? Infinity : laidAt + HOLD;  // when the hand-off starts
  let k = 1;              // hand-off speed (skip makes it faster)
  let handoff = null;
  let ended = false;
  let raf = 0;
  let t0 = performance.now();
  let packReady = false;

  function draw(it) {
    const p = paths.get(it.l.id);
    if (!p) return false;
    fctx.save();
    fctx.translate(it.x, it.y);
    fctx.scale(it.w / it.l.w, it.h / it.l.h);
    fctx.fill(p, 'evenodd');
    fctx.restore();
    it.on = true; laid++;
    return true;
  }
  function layUntil(now) {
    for (let i = late.length - 1; i >= 0; i--) if (draw(late[i])) late.splice(i, 1);
    while (next < order.length && order[next].at <= now) {
      const it = order[next++];
      if (!draw(it)) late.push(it);
    }
  }

  function frame() {
    raf = 0;
    if (ended) return;
    const now = performance.now() - t0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    if (now < hand) {
      layUntil(now);
      ctx.drawImage(field, 0, 0, W, H);
      // a one-beat blue cut under each letter of the slow photos
      ctx.fillStyle = COLOURS.blue;
      for (let i = next - 1; i >= 0 && order[i].at > now - 90; i--) {
        const it = order[i];
        if (it.on && it.g.slow) ctx.fillRect(it.x, it.y + it.h + rh * 0.12, it.w, 1);
      }
      if (now < laidAt) {
        const g = order[Math.max(0, next - 1)]?.g || used[0];
        if (g) count.textContent = label(g, laid);
      } else if (!count.classList.contains('final')) {
        count.textContent = finalText();
        count.classList.add('final');
        status.textContent = finalText();
      }
      if (reduce && packReady && now > 900) finish();
    } else {
      if (!handoff) startHandoff(now);
      drawHandoff(now);
      if (now >= handoff.end) finish();
    }
    if (!ended) raf = requestAnimationFrame(frame);
  }

  function startHandoff(now) {
    hand = Math.min(hand, now);
    layUntil(Infinity);
    count.textContent = finalText();
    count.classList.add('final');
    status.textContent = finalText();
    const tgs = targets();
    const byId = new Map(tgs.map((g) => [g.l.id, g]));
    const items = new Map(order.map((it) => [it.l.id, it]));
    // the counter settles into the homepage's count line
    if (info) {
      const a = count.getBoundingClientRect();
      const b = info.getBoundingClientRect();
      if (b.width) {
        count.animate([{ transform: 'none' }, { transform: `translate(${b.left - a.left + 5}px, ${b.top - a.top + 3}px)` }],
          { duration: (DUR.slow + DUR.base) * k, easing: EASE.out, fill: 'forwards' });
      }
    }
    // everything else falls, column by column, left to right
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const fallers = order.filter((it) => it.on && !byId.has(it.l.id)).map((it) => ({
      it, delay: (it.x / W) * 300 * k, rot: (rnd() - 0.5) * 50, drift: (rnd() - 0.5) * rh * 3, dy: H - it.y + rh * 3,
    }));
    // the homepage's letters lift where they lie and travel to their places
    const word = tgs.filter((g) => !g.sat).sort((p, q) => p.x - q.x);
    const sats = tgs.filter((g) => g.sat);
    const movers = [...word, ...sats].map((g, i) => {
      const it = items.get(g.l.id);
      const from = it?.on ? { x: it.x, y: it.y, w: it.w, h: it.h, rot: 0 } : { x: g.x, y: g.y, w: g.w, h: g.h, rot: g.rot };
      const delay = (100 + (g.sat ? 120 + (i % 12) * 25 : i * 50)) * k;
      return { g, from, delay, path: paths.get(g.l.id) };
    });
    const lastMove = movers.reduce((m, v) => Math.max(m, v.delay), 0);
    handoff = { fallers, movers, end: hand + Math.max(lastMove + TRAVEL * k, 300 * k + FALL * k) + 150 * k };
  }

  function drawHandoff(now) {
    const local = now - hand;
    for (const f of handoff.fallers) {
      const p = clamp01((local - f.delay) / (FALL * k));
      const { it } = f;
      const e = p * p;
      const y = it.y + e * f.dy;
      if (y > H) continue;
      ctx.save();
      ctx.translate(it.x + it.w / 2 + e * f.drift, y + it.h / 2);
      if (e) ctx.rotate((f.rot * e * Math.PI) / 180);
      ctx.drawImage(field, (it.x - 1) * dpr, (it.y - 1) * dpr, (it.w + 2) * dpr, (it.h + 2) * dpr, -it.w / 2 - 1, -it.h / 2 - 1, it.w + 2, it.h + 2);
      ctx.restore();
    }
    for (const m of handoff.movers) {
      if (!m.path) continue;
      const { g, from } = m;
      const p = LIFT(clamp01((local - m.delay) / (TRAVEL * k)));
      const w = from.w + (g.w - from.w) * p;
      const hh = from.h + (g.h - from.h) * p;
      const cx = from.x + from.w / 2 + (g.x + g.w / 2 - (from.x + from.w / 2)) * p;
      const cy = from.y + from.h / 2 + (g.y + g.h / 2 - (from.y + from.h / 2)) * p;
      const rot = from.rot + (g.rot - from.rot) * p;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(w / g.l.w, hh / g.l.h);
      ctx.translate(-g.l.w / 2, -g.l.h / 2);
      ctx.fillStyle = BLUES[g.tint] || (g.tint === 'blue' ? COLOURS.blue : COLOURS.ink);
      ctx.fill(m.path, 'evenodd');
      ctx.restore();
      // the word's letters land with the homepage's blue cut line
      const since = local - m.delay - TRAVEL * k;
      if (!g.sat && since > -120 * k && since < 260) {
        ctx.save();
        ctx.translate(g.x + g.w / 2, g.y + g.h / 2);
        ctx.rotate((g.rot * Math.PI) / 180);
        ctx.fillStyle = COLOURS.blue;
        ctx.fillRect(-g.w / 2, g.h / 2 + 4, g.w, 1);
        ctx.restore();
      }
    }
  }

  let skippedAt = -Infinity;
  function skip() {
    if (ended) return;
    const now = performance.now() - t0;
    // one gesture fires pointerdown and click (or keydown and click): count it once
    if (now - skippedAt < 400) return;
    skippedAt = now;
    if (reduce || now >= hand) { finish(); return; }
    k = SKIP_SPEED;
    hand = now;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function finish() {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    unbind();
    overlay.style.pointerEvents = 'none';
    const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.base, easing: EASE.out, fill: 'forwards' });
    fade.finished.then(() => overlay.remove(), () => overlay.remove());
  }

  function cancel() {
    ended = true;
    cancelAnimationFrame(raf);
    unbind();
    overlay.remove();
  }

  // Any input skips. A resize ends it at once: the page it laid out no longer fits.
  const onInput = (e) => {
    if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    skip();
  };
  const onResize = () => { if (!ended) finish(); };
  const opts = { capture: true, passive: true };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(type, onInput, opts);
  addEventListener('resize', onResize);
  function unbind() {
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) removeEventListener(type, onInput, opts);
    removeEventListener('resize', onResize);
  }

  loadPack().then(() => { packReady = true; }, (err) => { console.error(err); finish(); });
  if (reduce) {
    count.textContent = finalText(); count.classList.add('final'); status.textContent = finalText();
    // no motion: the finished page, held, then the homepage
    setTimeout(() => { if (!ended && !packReady) finish(); }, 2500);
  }
  t0 = performance.now();
  raf = requestAnimationFrame(frame);
  return { skip, cancel, get running() { return !ended; } };
}
