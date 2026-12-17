// Archive → List: every photo in a dense masonry that bleeds off both edges, a search line on top.
// Press a photo and the field closes in on it: it grows to the middle column, its name set below
// in its own letters, and the photos most like it (same barri, the same letters) gather round.
// The address keeps it (#/archive?view=list&near=<id>), so Back steps out again.
// With every photo showing, the field is endless in all directions: the trackpad, the wheel (shift
// for sideways), a drag or the arrow keys move it, and the photos come round again at the edges.
import { state, lettersOf } from './store.js';
import { h, glyph, photoUrl, metrics } from './ui.js';
import { reduced, EASE, DUR } from './motion.js';
import { firstLetters } from './wall.js';
import { railHeight } from './rail.js';

// a small colour copy of the whole photo (scripts/views.py), falling back to the photo itself
export const viewKey = (s) => `views/${s.photo.split('/').pop()}`;
const fold = (t) => (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function measure(s, full = false) {
  return new Promise((res) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => res({ src: img.src, w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => { if (!full && img.src.includes('/views/')) img.src = photoUrl(s.photo); else res(null); };
    img.src = photoUrl(full ? s.photo : viewKey(s));
  });
}

// How alike two photos are: the same barri first, then how many characters they share.
function alike(a, b, sets) {
  if (a === b) return Infinity;
  let k = 0;
  if (a.place && a.place !== 'Barcelona' && a.place === b.place) k += 3;
  const A = sets.get(a.id), B = sets.get(b.id);
  let both = 0;
  for (const c of A) if (B.has(c)) both++;
  k += (4 * both) / Math.max(1, A.size + B.size - both);
  if (a.kind && a.kind === b.kind) k += 0.4;
  if (b.featured) k += 0.2;
  return k;
}

export function buildExplore({ near: firstNear = null } = {}) {
  const sources = state.archive.sources.filter((s) => s.photo && lettersOf(s.id).length);
  const sets = new Map(sources.map((s) => [s.id, new Set(lettersOf(s.id).map((l) => l.ch))]));
  const byId = new Map(sources.map((s) => [s.id, s]));
  const size = new Map();   // id → thumb size
  const whole = new Map();  // id → full photo size (for the one held)
  const tiles = new Map();  // id → element, kept across layouts so they can travel

  const input = h('input', { type: 'search', class: 'ex-q', placeholder: 'Search a word, a barri or one letter', 'aria-label': 'Search the photos', autocomplete: 'off', spellcheck: 'false' });
  const count = h('span', { class: 'ex-count label', 'aria-live': 'polite' });
  const back = h('a', { class: 'ex-back label', href: '#/archive?view=list', hidden: true }, '← All photos');
  const bar = h('div', { class: 'ex-bar' }, h('span', { class: 'ex-mark label' }, 'Photos'), input, back, count);
  const pan = h('div', { class: 'ex-pan' });
  const field = h('div', { class: 'ex-field' }, pan);
  const root = h('section', { class: 'ex', 'aria-label': 'Every photo' }, bar, field);

  let near = firstNear && byId.has(firstNear) ? firstNear : null;
  let query = '';
  let ready = false;

  function tileFor(s) {
    let t = tiles.get(s.id);
    if (t) return t;
    const place = s.place && s.place !== 'Barcelona' ? s.place : '';
    const img = h('img', { alt: '', decoding: 'async', draggable: 'false' });
    t = h('a', { class: 'ex-tile', href: `#/archive?view=list&near=${encodeURIComponent(s.id)}`, 'aria-label': `N° ${s.n} ${s.title}${place ? `, ${place}` : ''}. Show photos like it`, dataset: { id: s.id } },
      img, h('span', { class: 'ex-tag label' }, h('b', {}, `N° ${s.n}`), ` ${s.title}`));
    t._img = img;
    tiles.set(s.id, t);
    return t;
  }

  // the held photo carries its own name, in its own letters, and a way through to its page
  function heldExtras(s, w) {
    const cap = Math.max(26, Math.min(64, w / 7));
    const name = h('div', { class: 'ex-name', 'aria-hidden': 'true' }, ...firstLetters(s, 14).map((l) => {
      if (l === 'sp') return h('span', { style: { width: `${cap * 0.4}px` } });
      if (!l) return h('span', { class: 'ex-gap', style: { width: `${cap * 0.5}px` } });
      const g = glyph(l, { eager: true });
      const { hh, dy } = metrics(l, cap);
      g.style.height = `${hh}px`; g.style.marginBottom = `${-dy}px`;
      return g;
    }));
    const place = s.place && s.place !== 'Barcelona' ? ` · ${s.place}` : '';
    return h('div', { class: 'ex-held-x' }, name,
      h('div', { class: 'ex-held-cap label' }, h('span', {}, `N° ${s.n} · ${s.title}${place} · ${lettersOf(s.id).length} letters`),
        h('a', { class: 'ex-open', href: `#/archive/${encodeURIComponent(s.id)}` }, 'Open ↗')));
  }

  function columns(held) {
    const w = field.clientWidth || innerWidth;
    if (held) return w < 560 ? 2 : w < 1000 ? 3 : 5;
    return w < 560 ? 2 : w < 800 ? 3 : w < 1100 ? 5 : w < 1500 ? 6 : 7;
  }

  function list() {
    if (near) {
      const f = byId.get(near);
      return [...sources].sort((a, b) => alike(f, b, sets) - alike(f, a, sets));
    }
    const q = fold(query.trim());
    if (!q) return sources;
    if ([...query.trim()].length === 1) {   // one character: the photos that gave it
      const ch = query.trim().toUpperCase();
      return sources.filter((s) => sets.get(s.id).has(ch));
    }
    const terms = q.split(/\s+/);
    return sources.filter((s) => {
      const hay = fold(`${s.title} ${s.place} ${s.kind} n${s.n} ${s.district || ''} ${s.address || ''} ${s.material || ''} ${s.technique || ''} ${s.about || ''}`);
      return terms.every((t) => hay.includes(t));
    });
  }

  function layout() {
    if (!ready) return [];
    const items = list();
    const held = near ? byId.get(near) : null;
    if (!held && layoutFree(items)) return items;
    setFree(false);
    const W = field.clientWidth;
    const gap = held ? 18 : 10;
    // the field is a little wider than the page each side, so the edges bleed
    const bleed = held ? 0 : Math.round(W * 0.06);
    const n = held ? columns(held) : Math.round(columns(held) * (W + 2 * bleed) / W);
    const colW = (W + 2 * bleed - gap * (n - 1)) / n;
    // columns start at different heights, so the rows never line up into a grid
    const STAGGER = [0.18, 0.62, 0, 0.44, 0.1, 0.7, 0.3];
    const colH = Array.from({ length: n }, (_, k) => (held ? 0 : Math.round(colW * STAGGER[k % STAGGER.length])));
    const keep = new Set();
    pan.querySelector('.ex-held-x')?.remove();
    const put = (t, k, span, hh) => {
      const x = -bleed + k * (colW + gap), w = span * colW + (span - 1) * gap;
      const y = Math.max(...colH.slice(k, k + span));
      Object.assign(t.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px` });
      for (let i = k; i < k + span; i++) colH[i] = y + hh + gap;
      return { x, y, w };
    };

    for (const s of items) {
      const t = tileFor(s);
      keep.add(s.id);
      t.classList.toggle('held', s === held);
      if (s === held) {
        const span = n >= 5 ? 3 : n === 3 ? 1 : 2;
        const k = Math.floor((n - span) / 2);
        const m = whole.get(s.id) || size.get(s.id);
        const w = span * colW + (span - 1) * gap;
        const hh = Math.min(w * (m.h / m.w), innerHeight * 0.78);
        t._img.src = m.src;
        t.setAttribute('href', `#/archive/${encodeURIComponent(s.id)}`);
        // the held one sits a little down, so a row of its neighbours shows above it
        colH.fill(Math.max(...colH));
        const at = put(t, k, span, hh);
        const x = heldExtras(s, w);
        Object.assign(x.style, { left: `${at.x}px`, top: `${at.y + hh + 16}px`, width: `${w}px` });
        pan.append(x);
        for (let i = k; i < k + span; i++) colH[i] += 150;
      } else {
        const m = size.get(s.id);
        if (!m) continue;
        t._img.src = m.src;
        t.setAttribute('href', `#/archive?view=list&near=${encodeURIComponent(s.id)}`);
        // shortest column first
        let k = 0;
        for (let i = 1; i < n; i++) if (colH[i] < colH[k]) k = i;
        put(t, k, 1, colW * (m.h / m.w));
      }
      t.style.transform = '';
      if (!t.isConnected) pan.append(t);
    }
    for (const [id, t] of tiles) if (!keep.has(id)) t.remove();
    field.style.height = `${Math.max(...colH)}px`;
    showCount(items, held);
    return items;
  }

  function showCount(items, held) {
    count.textContent = held ? `${items.length - 1} near N° ${held.n}` : `${items.length} photo${items.length === 1 ? '' : 's'}`;
    back.hidden = !held;
    input.hidden = !!held;
    root.classList.toggle('near', !!held);
  }

  // ---------- the endless field ----------
  // One block of masonry, a column or two wider than the page; each tile is drawn once, at its place
  // in the block moved by the offset and wrapped: sideways by the block's width, down its column by
  // the column's height. Only used when every column is taller than the page, so nothing shows twice.
  let free = null, ox = 0, oy = 0, vx = 0, vy = 0, tox = 0, toy = 0, frame = 0;
  const mod = (a, b) => ((a % b) + b) % b;
  function setFree(on) {
    root.classList.toggle('free', on);
    field.classList.toggle('free', on);
    if (!on) free = null;
  }
  function layoutFree(items) {
    const shown = items.filter((s) => size.has(s.id));
    const vis = columns(false), gap = 10;
    setFree(true);
    const top = field.getBoundingClientRect().top + scrollY;
    const H = Math.max(320, innerHeight - top - railHeight());
    field.style.height = `${H}px`;
    const W = field.clientWidth;
    const colW = (W + gap) / vis - gap, n = vis + 2, step = colW + gap;
    const STAGGER = [0.18, 0.62, 0, 0.44, 0.1, 0.7, 0.3, 0.52, 0.08];
    const colH = new Array(n).fill(0);
    // each column is turned a little against its neighbours, so the rows never line up
    const shift = Array.from({ length: n }, (_, k) => Math.round(colW * STAGGER[k % STAGGER.length]));
    const placed = [];
    for (const s of shown) {
      let k = 0;
      for (let i = 1; i < n; i++) if (colH[i] < colH[k]) k = i;
      const m = size.get(s.id), hh = colW * (m.h / m.w);
      placed.push({ s, k, y: colH[k], hh });
      colH[k] += hh + gap;
    }
    const tallest = Math.max(0, ...placed.map((p) => p.hh));
    if (!placed.length || Math.min(...colH) < H + tallest + gap) { setFree(false); return false; }
    free = { n, step, colW, colH, shift, placed, BW: n * step };
    const keep = new Set();
    for (const p of placed) {
      const t = tileFor(p.s);
      keep.add(p.s.id);
      t.classList.remove('held');
      t._img.src = size.get(p.s.id).src;
      t.setAttribute('href', `#/archive?view=list&near=${encodeURIComponent(p.s.id)}`);
      Object.assign(t.style, { left: '0px', top: '0px', width: `${colW}px`, height: `${p.hh}px` });
      p.t = t;
      if (!t.isConnected) pan.append(t);
    }
    pan.querySelector('.ex-held-x')?.remove();
    for (const [id, t] of tiles) if (!keep.has(id)) t.remove();
    pan.style.transform = '';
    place();
    showCount(items, null);
    return true;
  }
  // where a tile sits on screen for the current offset
  function spot(p) {
    const { step, BW, colH, shift } = free;
    return { x: mod(p.k * step + ox + step, BW) - step, y: mod(p.y + shift[p.k] + oy + p.hh, colH[p.k]) - p.hh };
  }
  function place() {
    if (!free) return;
    for (const p of free.placed) { const { x, y } = spot(p); p.t.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; }
  }
  // move the field toward the target offset; after a throw, keep gliding and slow down
  function run() {
    frame = 0;
    if (!free || !root.isConnected) return;
    if (dragging) return;
    if (vx || vy) {
      tox += vx; toy += vy; vx *= 0.92; vy *= 0.92;
      if (Math.hypot(vx, vy) < 0.2) vx = vy = 0;
    }
    const k = reduced() ? 1 : 0.28;
    ox += (tox - ox) * k; oy += (toy - oy) * k;
    if (Math.abs(tox - ox) < 0.3 && Math.abs(toy - oy) < 0.3) { ox = tox; oy = toy; }
    place();
    if (ox !== tox || oy !== toy || vx || vy) frame = requestAnimationFrame(run);
  }
  const go = () => { if (!frame) frame = requestAnimationFrame(run); };
  function nudge(dx, dy) { tox += dx; toy += dy; vx = vy = 0; go(); }

  field.addEventListener('wheel', (e) => {
    if (!free || e.ctrlKey) return;
    e.preventDefault();
    const u = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    let dx = e.deltaX * u, dy = e.deltaY * u;
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    nudge(-dx, -dy);
  }, { passive: false });

  // drag: a press that moves more than a few pixels pans (and is not a click); a quick let-go throws
  let dragging = false, press = null, moved = false;
  field.addEventListener('pointerdown', (e) => {
    if (!free || e.button !== 0) return;
    press = { x: e.clientX, y: e.clientY, ox: tox, oy: toy, t: performance.now(), id: e.pointerId };
    moved = false; vx = vy = 0;
  });
  field.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) { moved = true; dragging = true; field.setPointerCapture(e.pointerId); field.classList.add('grabbing'); }
    const now = performance.now(), dt = Math.max(1, now - press.t);
    const nx = press.ox + dx, ny = press.oy + dy;
    vx = ((nx - tox) / dt) * 16; vy = ((ny - toy) / dt) * 16;
    press.t = now;
    tox = ox = nx; toy = oy = ny;
    place();
  });
  const letGo = (e) => {
    if (!press || e.pointerId !== press.id) return;
    press = null;
    if (!moved) return;
    dragging = false;
    field.classList.remove('grabbing');
    if (reduced()) vx = vy = 0;
    go();
  };
  field.addEventListener('pointerup', letGo);
  field.addEventListener('pointercancel', letGo);
  // a drag is not a click on the photo under it
  field.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
  field.addEventListener('dragstart', (e) => e.preventDefault());

  root.addEventListener('keydown', (e) => {
    if (!free || e.target === input || e.altKey || e.metaKey || e.ctrlKey) return;
    const d = e.shiftKey ? 480 : 160;
    const k = { ArrowLeft: [d, 0], ArrowRight: [-d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
    if (!k) return;
    e.preventDefault();
    nudge(...k);
  });
  // a photo reached with Tab is brought into view
  field.addEventListener('focusin', (e) => {
    if (!free) return;
    const p = free.placed.find((q) => q.t === e.target);
    if (!p) return;
    const { x, y } = spot(p), W = field.clientWidth, H = field.clientHeight;
    let dx = 0, dy = 0;
    if (x < 0) dx = -x + 20; else if (x + free.colW > W) dx = W - x - free.colW - 20;
    if (y < 0) dy = -y + 20; else if (y + p.hh > H) dy = H - y - p.hh - 20;
    if (dx || dy) { field.scrollTop = field.scrollLeft = 0; nudge(dx, dy); }
  });

  // Each photo travels, on screen, from where you last saw it to where it is now.
  // The photo you pressed (or the one you let go of) is the anchor: the page scrolls so it lands
  // just under the search line, or stays where it was when you step back out.
  function travel(change) {
    if (reduced()) { change(); return; }
    const before = new Map();
    for (const [id, t] of tiles) if (t.isConnected) { const r = t.getBoundingClientRect(); if (r.bottom > -200 && r.top < innerHeight + 200) before.set(id, r); }
    const anchorId = near;
    const anchorWas = anchorId && tiles.get(anchorId)?.getBoundingClientRect();
    const items = change();
    if (free) {
      scrollTo({ top: 0, behavior: 'instant' });
      const p = anchorId && anchorWas && free.placed.find((q) => q.s.id === anchorId);
      if (p) {
        const fr = field.getBoundingClientRect();
        const want = { x: anchorWas.left - fr.left, y: anchorWas.top - fr.top };
        const at = spot(p);
        tox = ox += want.x - at.x; toy = oy += want.y - at.y;
        place();
      }
    }
    const held = near && tiles.get(near);
    const fieldTop = field.getBoundingClientRect().top + scrollY;
    const barBottom = (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight;
    if (free) { /* the field keeps its place */ } else if (held) scrollTo({ top: Math.max(0, fieldTop + parseFloat(held.style.top) - barBottom - 24), behavior: 'instant' });
    else if (anchorId && anchorWas && tiles.get(anchorId)) scrollTo({ top: Math.max(0, fieldTop + parseFloat(tiles.get(anchorId).style.top) - anchorWas.top), behavior: 'instant' });
    // the field makes way in a wave: the nearer a photo is to the one held (or let go), the sooner it moves
    const ref = (held || (anchorId && tiles.get(anchorId)))?.getBoundingClientRect();
    const cx = ref ? ref.left + ref.width / 2 : innerWidth / 2, cy = ref ? ref.top + ref.height / 2 : innerHeight / 3;
    const wave = (r) => Math.min(240, (Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy) / 100) * 12);
    for (const s of items) {
      const t = tiles.get(s.id);
      if (!t?.isConnected) continue;
      const now = t.getBoundingClientRect();
      if (now.top > innerHeight + 100 || now.bottom < -100) continue;
      const was = before.get(s.id);
      if (was) {
        t.animate([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px) scale(${was.width / now.width}, ${was.height / now.height})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }],
          { duration: DUR.land, easing: EASE.out, delay: t === held ? 0 : wave(was), fill: 'backwards' });
      } else t.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: DUR.move, easing: EASE.out, delay: 200 + wave(now), fill: 'backwards' });
    }
  }

  async function hold(id) {
    const next = id && byId.has(id) ? id : null;
    if (next === near) return;
    if (next && !whole.has(next)) { const m = await measure(byId.get(next), true); if (m) whole.set(next, m); }
    const prev = near;
    travel(() => { near = next; return layout(); });
    if (!next && prev) tiles.get(prev)?.focus({ preventScroll: true });
  }

  let tq = 0;
  input.addEventListener('input', () => { clearTimeout(tq); tq = setTimeout(() => { query = input.value; layout(); }, 90); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; query = ''; layout(); } });
  let rt = 0;
  const onResize = () => { if (!root.isConnected) { removeEventListener('resize', onResize); return; } clearTimeout(rt); rt = setTimeout(() => layout(), 120); };
  addEventListener('resize', onResize);

  Promise.all(sources.map(async (s) => { const m = await measure(s); if (m) size.set(s.id, m); })).then(async () => {
    if (near) { const m = await measure(byId.get(near), true); if (m) whole.set(near, m); }
    ready = true;
    requestAnimationFrame(() => layout());
  });

  return { el: root, near: hold };
}
