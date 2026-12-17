// Stage rendering shared by Make (the composer) and the PNG export.
// Item positions are fractions of the stage, so layouts survive resizing.
import { state, FORMATS, COLOURS } from './store.js';
import { h, glyph, describe } from './ui.js';
import { shapeAspect, shapeSvg, getFace, drawFace } from './shapes.js';
import { bend, hasDrawnBends, PAD } from './bends.js';
import { tintedLetter } from './export.js';

let uidCounter = 0;
export const newUid = () => `i${Date.now().toString(36)}${(uidCounter++).toString(36)}`;

export function aspectOf(item) {
  if (item.kind) return shapeAspect(item);
  const l = state.byId.get(item.letter);
  return l ? (l.w / l.h) * (item.w || 1) : 1;
}

// Keyed reconcile: only touches what changed, so dragging stays smooth.
export function renderItems(stage, items, { selected = null, interactive = true } = {}) {
  const existing = new Map();
  for (const el of stage.querySelectorAll(':scope > .item')) existing.set(el.dataset.uid, el);
  let prev = null;
  for (const it of items) {
    const l = it.kind ? null : state.byId.get(it.letter);
    if (!it.kind && !l) continue;
    if (it.kind === 'face' && !getFace(it.face)) continue;
    if (!it.uid) it.uid = newUid();
    // stretched or bent letters are printed on a canvas: a mask keeps the SVG's own proportions
    const bent = !it.kind && (hasDrawnBends(it) || (it.w || 1) !== 1);
    const key = it.kind ? `${it.kind}:${it.face || it.seed}` : `${it.letter}${bent ? ':bent' : ''}`;
    let el = existing.get(it.uid);
    if (el && el.dataset.key !== key) { el.remove(); el = null; }
    if (!el) {
      el = h('div', { class: `item${it.kind ? ` ${it.kind}` : ''}`, dataset: { uid: it.uid, key }, role: interactive ? 'button' : 'img', 'aria-label': it.kind ? KIND_LABEL[it.kind] : describe(l) },
        it.kind === 'face' ? h('canvas', { class: 'face-print' }) : it.kind ? shapeSvg(it) : bent ? h('canvas', { class: 'bent' }) : glyph(l));
      if (interactive) el.tabIndex = -1;
    }
    existing.delete(it.uid);
    el.style.left = `${it.x * 100}%`;
    el.style.top = `${it.y * 100}%`;
    el.style.height = `${it.s * 100}cqh`;
    el.style.aspectRatio = `${aspectOf(it)}`;
    el.style.transform = `translate(-50%, -50%) rotate(${it.r}deg) skewX(${it.k}deg)`;
    if (it.kind === 'face') printFace(el.firstChild, it);
    else if (it.kind) {
      el.firstChild.setAttribute('class', `shape ${it.kind} tint-${it.c}`);
      const sk = `${it.a}:${it.t}:${it.c}:${it.st || ''}`;
      if (el.dataset.shape !== sk) { el.firstChild.replaceWith(shapeSvg(it)); el.firstChild.setAttribute('class', `shape ${it.kind} tint-${it.c}`); el.dataset.shape = sk; }
    } else if (bent) printBent(el.firstChild, it, l);
    else el.firstChild.className = `glyph tint-${it.c}`;
    el.classList.toggle('breathe', !it.kind && (it.fx || []).includes('breathe'));
    el.classList.toggle('sel', it.uid === selected);
    // Keep DOM order equal to layer order.
    const want = prev ? prev.nextElementSibling : stage.querySelector(':scope > .item');
    if (want !== el) {
      if (prev) prev.after(el);
      else stage.prepend(el);
    }
    prev = el;
  }
  for (const el of existing.values()) el.remove();
}

// A bent letter is printed once per change at a fixed height (the export prints it again at full
// size); it overflows the letter's box by PAD on every side, so the box itself stays the letter's.
const BENT_H = 420;
function printBent(canvas, it, l) {
  const key = `${it.c}:${(it.w || 1).toFixed(3)}:${(it.fx || []).join()}`;
  const a = (l.w / l.h) * (it.w || 1), px = PAD / a;
  Object.assign(canvas.style, { left: `${-px * 100}%`, top: `${-PAD * 100}%`, width: `${(1 + 2 * px) * 100}%`, height: `${(1 + 2 * PAD) * 100}%` });
  if (canvas.dataset.k === key) return;
  canvas.dataset.k = key;
  tintedLetter(l.id, Math.max(1, Math.round(BENT_H * a)), BENT_H, it.c, l.v).then((tile) => {
    if (canvas.dataset.k !== key) return;
    const out = bend(tile, it.fx, it.uid);
    canvas.width = out.width; canvas.height = out.height;
    canvas.getContext('2d').drawImage(out, 0, 0);
  }).catch(() => {});
}

const KIND_LABEL = { face: 'Your face', burst: 'Burst', box: 'Speech box', panel: 'Label panel' };

// The face is printed once per colour at a fixed size; CSS scales the canvas.
function printFace(canvas, it) {
  if (canvas.dataset.c === it.c) return;
  const face = getFace(it.face);
  const w = 560, hh = Math.round(w / (face.w / face.h));
  canvas.width = w; canvas.height = hh;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, hh);
  drawFace(ctx, face, w, hh, COLOURS[it.c]);
  canvas.dataset.c = it.c;
}

// Fit a stage of the given format inside a box, keeping the ratio.
export function fitStage(stage, box, format, extra = 0) {
  const ratio = FORMATS[format].ratio;
  const cs = getComputedStyle(box);
  const bw = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const bh = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - extra;
  let w = bw;
  let hgt = w / ratio;
  if (hgt > bh && bh > 120) { hgt = bh; w = hgt * ratio; }
  stage.style.width = `${Math.max(80, Math.floor(w))}px`;
  stage.style.height = `${Math.max(80 / ratio, Math.floor(hgt))}px`;
  stage.classList.remove(...Object.keys(FORMATS));
  stage.classList.add(format);
}

// Geometry of an item in stage pixels, for handles.
export function itemGeometry(it, W, H) {
  const hh = it.s * H;
  const ww = hh * aspectOf(it);
  const cx = it.x * W;
  const cy = it.y * H;
  const rad = (it.r * Math.PI) / 180;
  const t = Math.tan((it.k * Math.PI) / 180);
  const map = (lx, ly) => {
    const sx = lx + t * ly; // skewX
    return [cx + sx * Math.cos(rad) - ly * Math.sin(rad), cy + sx * Math.sin(rad) + ly * Math.cos(rad)];
  };
  return { cx, cy, ww, hh, map };
}
