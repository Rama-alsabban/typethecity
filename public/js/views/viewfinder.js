// Map → Look: the archive photos taken at one place, laid out whole as plain rectangles (dimmed,
// ink→cream), and a binocular viewfinder that glides over them: inside its two round lenses the
// photos show in full colour, magnified, so the details of a façade or a sign can be found.
// The photos stay whole; only the lens is round (CLAUDE.md rule 3). Our own photos, no service.
import { state } from '../store.js';
import { h, photoUrl } from '../ui.js';
import { reduced } from '../motion.js';
import { viewKey } from '../explore.js';

const ZMIN = 1.5, ZMAX = 6, Z0 = 2.5;
const INK = '#111111', PAPER = '#F5E6D3';

// the photos for a place: the one asked for, the others taken at the same spot, then the nearest in
// the same barri, at most `max`
export function photosFor(s, here, max = 6) {
  const out = [s, ...(here?.sources || []).filter((x) => x !== s && x.photo)];
  if (out.length < max && s.place && s.place !== 'Barcelona' && s.at) {
    const d = (x) => Math.hypot(x.at[0] - s.at[0], x.at[1] - s.at[1]);
    const near = state.archive.sources.filter((x) => x.photo && x.at && x.place === s.place && !out.includes(x)).sort((a, b) => d(a) - d(b));
    out.push(...near.slice(0, max - out.length));
  }
  return out.slice(0, max);
}

const load = (src) => new Promise((res) => {
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => res(img);
  img.onerror = () => res(null);
  img.src = src;
});

export function openFinder(host, s, { here, onClose }) {
  const list = photosFor(s, here);
  const canvas = h('canvas', { class: 'vf-lens', 'aria-hidden': 'true' });
  const field = h('div', { class: 'vf-field' });
  const stage = h('div', { class: 'vf-stage', tabindex: '0', 'aria-label': 'The photos at this place. Move the viewfinder with the pointer or the arrow keys; zoom with the wheel or + and −.' }, field, canvas);
  const zoomOut = h('span', { class: 'vf-zoom' });
  const now = h('a', { class: 'vf-now' });
  const close = h('button', { type: 'button', class: 'tag vf-close', onclick: () => onClose?.() }, '← Map');
  const bar = h('div', { class: 'vf-bar label' }, close,
    h('span', { class: 'vf-title' }, s.place && s.place !== 'Barcelona' ? s.place : 'Barcelona', h('b', {}, ` · ${list.length} photo${list.length === 1 ? '' : 's'}`)),
    zoomOut, now);
  const root = h('section', { class: 'vf', role: 'dialog', 'aria-label': `Look closer: photos at ${s.title}` }, bar, stage,
    h('ul', { class: 'sr-only' }, ...list.map((x) => h('li', {}, h('a', { href: `#/archive/${encodeURIComponent(x.id)}` }, `N° ${x.n} ${x.title}`)))));
  host.append(root);

  // the photos: a dim copy laid out on the field, the full photo drawn inside the lens
  const tiles = list.map((x) => ({ s: x, dim: h('img', { class: 'vf-photo', alt: '', draggable: 'false' }), full: null, r: null, ratio: 0.75 }));
  field.append(...tiles.map((t) => t.dim));
  let W = 0, H = 0, dpr = 1;
  let lx = 0, ly = 0, tx = 0, ty = 0, z = Z0, tz = Z0, raf = 0, placed = false;

  // rows of photos, as large as fits: try 1–3 rows and keep the tallest that fits the width
  function layout() {
    const r = stage.getBoundingClientRect();
    W = r.width; H = r.height;
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const gap = 18, pad = Math.max(24, W * 0.04);
    let best = null;
    for (let rows = 1; rows <= Math.min(3, tiles.length); rows++) {
      const per = Math.ceil(tiles.length / rows);
      const groups = Array.from({ length: rows }, (_, i) => tiles.slice(i * per, i * per + per)).filter((g) => g.length);
      const hh = Math.min((H - 2 * pad - gap * (groups.length - 1)) / groups.length,
        ...groups.map((g) => (W - 2 * pad - gap * (g.length - 1)) / g.reduce((a, t) => a + t.ratio, 0)));
      if (!best || hh > best.hh) best = { hh, groups };
    }
    const { hh, groups } = best;
    let y = (H - (hh * groups.length + gap * (groups.length - 1))) / 2;
    for (const g of groups) {
      const rowW = g.reduce((a, t) => a + t.ratio * hh, 0) + gap * (g.length - 1);
      let x = (W - rowW) / 2;
      for (const t of g) {
        t.r = { x, y, w: t.ratio * hh, h: hh };
        Object.assign(t.dim.style, { left: `${x}px`, top: `${y}px`, width: `${t.r.w}px`, height: `${hh}px` });
        x += t.r.w + gap;
      }
      y += hh + gap;
    }
    if (!placed) { const f = tiles[0].r; lx = tx = f.x + f.w / 2; ly = ty = f.y + f.h / 2; placed = true; }
    draw();
  }

  // the binocular: two round lenses side by side, overlapping
  const radius = () => Math.max(58, Math.min(W, H) * 0.17);
  function lensPath(ctx, x, y, R) {
    const o = R * 0.62;
    ctx.beginPath();
    ctx.arc(x - o, y, R, 0, Math.PI * 2);
    ctx.moveTo(x + o + R, y);
    ctx.arc(x + o, y, R, 0, Math.PI * 2);
  }
  function under(x, y) { return tiles.find((t) => t.r && x >= t.r.x && x <= t.r.x + t.r.w && y >= t.r.y && y <= t.r.y + t.r.h); }

  function draw() {
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = radius();
    ctx.save();
    lensPath(ctx, lx, ly, R);
    ctx.clip();
    ctx.fillStyle = INK;
    ctx.fillRect(lx - R * 3, ly - R * 2, R * 6, R * 4);
    // what the lens sees: the field magnified about the lens's centre
    ctx.translate(lx, ly); ctx.scale(z, z); ctx.translate(-lx, -ly);
    ctx.imageSmoothingQuality = 'high';
    for (const t of tiles) {
      if (!t.r) continue;
      const img = t.full || (t.dim.complete && t.dim.naturalWidth ? t.dim : null);
      if (img) ctx.drawImage(img, t.r.x, t.r.y, t.r.w, t.r.h);
    }
    ctx.restore();
    // the rims, and a small cross at the centre of each lens
    ctx.strokeStyle = PAPER; ctx.lineWidth = 1.5;
    lensPath(ctx, lx, ly, R); ctx.stroke();
    ctx.lineWidth = 1;
    for (const cx of [lx - R * 0.62, lx + R * 0.62]) {
      ctx.beginPath(); ctx.moveTo(cx - 6, ly); ctx.lineTo(cx + 6, ly); ctx.moveTo(cx, ly - 6); ctx.lineTo(cx, ly + 6); ctx.stroke();
    }
    zoomOut.textContent = `×${z.toFixed(1)}`;
    const t = under(lx, ly);
    if (t) {
      now.hidden = false;
      now.href = `#/archive/${encodeURIComponent(t.s.id)}`;
      now.textContent = `N° ${t.s.n} ${t.s.title} · Archive →`;
    } else now.hidden = true;
  }

  // the lens follows with a little weight; with reduced motion it goes straight there
  function run() {
    raf = 0;
    if (!root.isConnected) return;
    const k = reduced() ? 1 : 0.22;
    lx += (tx - lx) * k; ly += (ty - ly) * k; z += (tz - z) * k;
    if (Math.abs(tx - lx) < 0.2 && Math.abs(ty - ly) < 0.2 && Math.abs(tz - z) < 0.002) { lx = tx; ly = ty; z = tz; }
    draw();
    if (lx !== tx || ly !== ty || z !== tz) raf = requestAnimationFrame(run);
  }
  const go = () => { if (!raf) raf = requestAnimationFrame(run); };
  const aim = (x, y) => { tx = Math.max(0, Math.min(W, x)); ty = Math.max(0, Math.min(H, y)); go(); };
  const zoomBy = (f) => { tz = Math.max(ZMIN, Math.min(ZMAX, tz * f)); go(); };

  // mouse: the lens follows the pointer; touch and pen: drag it (from where it is, so a finger never covers it)
  let drag = null;
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    if (e.pointerType === 'mouse') aim(e.clientX - r.left, e.clientY - r.top);
    else if (drag && e.pointerId === drag.id) aim(drag.lx + (e.clientX - drag.x), drag.ly + (e.clientY - drag.y));
  });
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: tx, ly: ty };
    stage.setPointerCapture(e.pointerId);
  });
  const letGo = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  stage.addEventListener('pointerup', letGo);
  stage.addEventListener('pointercancel', letGo);
  // two fingers: pinch to zoom
  const touches = new Map();
  let pinch = 0;
  stage.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touches.set(e.pointerId, e); });
  stage.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, e);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinch) zoomBy(d / pinch);
      pinch = d; drag = null;
    }
  });
  const lift = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = 0; };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);
  // the wheel and a trackpad pinch zoom
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const u = e.deltaMode === 1 ? 16 : 1;
    zoomBy(Math.exp(-e.deltaY * u * (e.ctrlKey ? 0.01 : 0.0022)));
  }, { passive: false });
  // a press on a photo moves the lens there (and keeps the page from opening it by accident)
  stage.addEventListener('click', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const r = stage.getBoundingClientRect();
    aim(e.clientX - r.left, e.clientY - r.top);
  });
  const onKey = (e) => {
    if (!root.isConnected) { removeEventListener('keydown', onKey); return; }
    if (e.key === 'Escape') { e.preventDefault(); onClose?.(); return; }
    if (e.target !== stage) return;
    const d = e.shiftKey ? 80 : 24;
    const mv = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
    if (mv) { e.preventDefault(); aim(tx + mv[0], ty + mv[1]); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.25); }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(0.8); }
  };
  addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => layout());
  ro.observe(stage);

  // the dim copies first (small, quick), then the full photos for the lens
  tiles.forEach((t) => {
    t.dim.src = photoUrl(viewKey(t.s));
    t.dim.addEventListener('error', () => { if (t.dim.src.includes('/views/')) t.dim.src = photoUrl(t.s.photo); }, { once: true });
    t.dim.addEventListener('load', () => { t.ratio = t.dim.naturalWidth / t.dim.naturalHeight || 0.75; layout(); }, { once: true });
    load(photoUrl(t.s.photo)).then((img) => { if (img) { t.full = img; draw(); } });
  });
  requestAnimationFrame(() => { layout(); stage.focus({ preventScroll: true }); });

  return () => { ro.disconnect(); removeEventListener('keydown', onKey); cancelAnimationFrame(raf); root.remove(); };
}
