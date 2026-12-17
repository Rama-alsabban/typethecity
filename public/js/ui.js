// DOM helpers, glyph rendering, toast, API client, image preparation.
import { EASE, DUR } from './motion.js';
import { state, token } from './store.js';

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Case-aware size of a letter set at cap height s: lowercase sits on the x-height unless it rises
// (ascender) or falls (descender, dy below the baseline). Shared by Archive spreads and Objects.
const ASC = new Set('BDFHKLT'), DESC = new Set('GPQY');
export function metrics(l, s) {
  if (!l.lc || ASC.has(l.ch)) return { hh: s, dy: 0 };
  if (l.ch === 'I') return { hh: s * 0.96, dy: 0 };
  if (l.ch === 'J') return { hh: s * 1.2, dy: s * 0.28 };
  if (DESC.has(l.ch)) return { hh: s * 0.96, dy: s * 0.28 };
  return { hh: s * 0.68, dy: 0 };
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// `v` is the shape version: it changes when a letter is cleaned, so the cached file is not reused.
export const letterUrl = (id, v) => `/img/letters/${encodeURIComponent(id)}.svg${v ? `?v=${v}` : ''}`;
export const photoUrl = (key) => `/img/${key.split('/').map(encodeURIComponent).join('/')}`;

export function describe(l) {
  const s = state.sourceById.get(l.src);
  if (l.ch === '✿') return `Barcelona flower${s ? `, from ${s.title}` : ''}`;
  return `Letter ${l.ch}, ${l.lc ? 'lowercase' : 'uppercase'}${s ? `, from ${s.title}` : ''}`;
}

// Each letter has its own hover gesture, picked from its id so it is always the same one.
export const FX = ['jump', 'wobble', 'stretch', 'squash', 'lean', 'shake', 'pop'];
export function fxFor(id) {
  let x = 0;
  for (let i = 0; i < id.length; i++) x = (x * 31 + id.charCodeAt(i)) >>> 0;
  return FX[x % FX.length];
}

// The SVG mask is only attached when the letter comes near the viewport:
// the archive holds thousands of letters and each one is its own file.
const lazy = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.style.setProperty('--m', e.target.dataset.m);
    delete e.target.dataset.m;   // the letter is now masked; until then it stays invisible, never a solid block
    lazy.unobserve(e.target);
  }
}, { rootMargin: '800px 400px' }) : null;

// A letter is a mask over a flat colour, so it can be ink, blue or paper.
export function glyph(l, { height, tint, eager = false } = {}) {
  const el = h('span', { class: `glyph${tint ? ` tint-${tint}` : ''}`, 'aria-hidden': 'true', dataset: { fx: fxFor(l.id), id: l.id } });
  const m = `url("${letterUrl(l.id, l.v)}")`;
  if (eager || !lazy) el.style.setProperty('--m', m);
  else { el.dataset.m = m; lazy.observe(el); }
  el.style.aspectRatio = `${l.w} / ${l.h}`;
  if (height != null) el.style.height = typeof height === 'number' ? `${height}px` : height;
  return el;
}

export function letterButton(l, opts = {}, onClick) {
  return h('button', { class: 'letter-btn', type: 'button', 'aria-label': describe(l), dataset: { id: l.id }, onclick: onClick },
    glyph(l, opts));
}

// Small deterministic random, so layouts stay stable between visits.
export function seeded(str) {
  let x = 2166136261;
  for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 16777619);
  return () => {
    x = Math.imul(x ^ (x >>> 15), 2246822507);
    x = Math.imul(x ^ (x >>> 13), 3266489909);
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  };
}

// ---------- toast ----------

let toastTimer = 0;
export function toast(text, { alert = false, ms = 2600 } = {}) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.toggle('alert', alert);
  try { if (!t.matches(':popover-open')) t.showPopover(); } catch { t.hidden = false; }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { try { t.hidePopover(); } catch { t.hidden = true; } }, ms);
}

// ---------- API ----------

export async function api(path, { method = 'GET', body, admin = false, raw = false } = {}) {
  const headers = {};
  if (admin) headers.authorization = `Bearer ${token.get()}`;
  let payload = body;
  if (body && !(body instanceof FormData)) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers, body: payload });
  } catch {
    throw new Error('Network error, check your connection');
  }
  if (raw && res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- photos ----------

// Downscale and re-encode in the browser, so uploads are small and orientation is applied.
// Keeps transparency (WebP or PNG) for cut-out photos.
export async function preparePhoto(file, maxSide = 2400) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Choose an image file');
  if (file.size > 40 * 1024 * 1024) throw new Error('Image too large (max 40 MB before compression)');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This image format cannot be read here. Use JPEG, PNG or WebP');
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const hgt = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, hgt);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, hgt);
  bitmap.close?.();
  let blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
  if (blob.type !== 'image/webp') {
    const alpha = hasAlpha(ctx, w, hgt);
    blob = await canvas.convertToBlob(alpha ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.9 });
  }
  if (blob.size > 10 * 1024 * 1024) blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  return { blob, canvas, width: w, height: hgt };
}

function hasAlpha(ctx, w, hgt) {
  const d = ctx.getImageData(0, 0, w, hgt).data;
  for (let i = 3; i < d.length; i += 4 * 97) if (d[i] < 250) return true;
  return false;
}

export function fileName(blob, base = 'photo') {
  const ext = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' }[blob.type] || 'jpg';
  return `${base}.${ext}`;
}

// ---------- hover gestures ----------
// Each letter's gesture plays once, start to end, on pointer enter (and on touch down).
// Easing is baked per segment: quick out, settled return. Leaving never cuts it short.
const OUT = EASE.soft;
const BACK = EASE.in;
const KF = {
  jump: [{ transform: 'none', easing: OUT }, { transform: 'translateY(-16%) scaleY(1.04)', easing: BACK, offset: 0.4 }, { transform: 'scaleY(.95) scaleX(1.03)', easing: OUT, offset: 0.75 }, { transform: 'none' }],
  wobble: [{ transform: 'none', easing: OUT }, { transform: 'rotate(-8deg)', easing: 'ease-in-out', offset: 0.25 }, { transform: 'rotate(5deg)', easing: 'ease-in-out', offset: 0.55 }, { transform: 'rotate(-2deg)', easing: OUT, offset: 0.8 }, { transform: 'none' }],
  stretch: [{ transform: 'none', easing: OUT }, { transform: 'scaleY(1.2) scaleX(.93)', easing: BACK, offset: 0.4 }, { transform: 'none' }],
  squash: [{ transform: 'none', easing: OUT }, { transform: 'scaleY(.8) scaleX(1.15)', easing: BACK, offset: 0.4 }, { transform: 'none' }],
  lean: [{ transform: 'none', easing: OUT }, { transform: 'skewX(-13deg)', easing: 'ease-in-out', offset: 0.4 }, { transform: 'skewX(4deg)', easing: OUT, offset: 0.72 }, { transform: 'none' }],
  shake: [{ transform: 'none' }, { transform: 'translateX(-6%)', offset: 0.2 }, { transform: 'translateX(5%)', offset: 0.4 }, { transform: 'translateX(-3%)', offset: 0.6 }, { transform: 'translateX(2%)', offset: 0.8 }, { transform: 'none' }],
  pop: [{ transform: 'none', easing: OUT }, { transform: 'scale(1.16)', easing: BACK, offset: 0.4 }, { transform: 'none' }],
};
const HOSTS = '.letter-btn, .disc-row, .tray .t, .entry-letter, .spec-cell, .stage .item';
const playing = new WeakMap();
function gesture(g) {
  const fx = g.dataset.fx;
  if (!KF[fx] || playing.get(g)?.playState === 'running') return;
  const a = g.animate(KF[fx], { duration: fx === 'shake' ? DUR.base + DUR.quick : DUR.slow + DUR.quick, easing: 'linear', composite: 'add' });
  playing.set(g, a);
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
function onEnter(e) {
  if (reduceMotion.matches) return;
  const host = e.target.closest?.(HOSTS);
  if (!host || (e.relatedTarget && host.contains(e.relatedTarget))) return;
  const gs = host.classList.contains('disc-row') ? host.querySelectorAll('.glyph[data-fx]') : [host.querySelector('.glyph[data-fx]')];
  gs.forEach((g, i) => { if (g) setTimeout(() => gesture(g), i * 50); });
}
document.addEventListener('pointerover', onEnter);
document.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') onEnter(e); });
document.addEventListener('focusin', (e) => { if (e.target.matches?.('.letter-btn:focus-visible')) onEnter(e); });
