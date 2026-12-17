// Things on the Make stage that are not letters: the visitor's face, a burst, a speech box.
// All are flat, one colour, no fill behind letters. Shapes are drawn from the same unit-box
// geometry on the stage (SVG) and in the export (canvas), so the PNG matches the screen.
import { seeded } from './ui.js';
import { COLOURS } from './store.js';

export const KINDS = new Set(['face', 'burst', 'box', 'panel']);
export const isLetter = (it) => !it.kind;

// ---------- faces: memory only ----------
// A face lives only in this tab: never uploaded, never written to storage, gone on reload.
// id -> { src: canvas (greyscale crop of the photo), poly: [[x, y]…] in 0–1 of src, w, h }
const faces = new Map();
let faceN = 0;
export function addFace(face) { const id = `face${++faceN}`; faces.set(id, face); return id; }
export const getFace = (id) => faces.get(id);

// The face prints as one flat tone: colour where the photo is dark, clear where it is light.
// No dots, no paper behind it. The same function draws the stage and the export.
export function drawFace(ctx, face, w, h, colour) {
  const clip = new Path2D();
  face.poly.forEach(([x, y], i) => (i ? clip.lineTo(x * w, y * h) : clip.moveTo(x * w, y * h)));
  clip.closePath();
  const tw = Math.max(1, Math.round(Math.min(w, face.src.width))), th = Math.max(1, Math.round(tw * (h / w)));
  const t = new OffscreenCanvas(tw, th);
  const tc = t.getContext('2d', { willReadFrequently: true });
  tc.drawImage(face.src, 0, 0, tw, th);
  const img = tc.getImageData(0, 0, tw, th), d = img.data;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  // stretch contrast to the face's own range, so a dim room still prints
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(24, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const dark = 1 - (d[i] - lo) / span;
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
    d[i + 3] = Math.round(255 * Math.min(1, Math.max(0, (dark - 0.06) / 0.94)) ** 1.1);
  }
  tc.putImageData(img, 0, 0);
  ctx.save();
  ctx.clip(clip);
  ctx.drawImage(t, 0, 0, w, h);
  ctx.restore();
}

// ---------- aspect (width / height) of a non-letter item ----------
export function shapeAspect(it) {
  if (it.kind === 'face') { const f = faces.get(it.face); return f ? f.w / f.h : 1; }
  return it.a || 1;
}

// ---------- burst: a spiky star, seeded so it keeps its shape ----------
export function burstPoints(it) {
  const rand = seeded(`burst:${it.seed}`);
  const n = 14 + Math.floor(rand() * 7);
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2 + (rand() - 0.5) * 0.12;
    const r = i % 2 ? 0.58 + rand() * 0.16 : 0.92 + rand() * 0.08;
    pts.push([0.5 + Math.cos(a) * r * 0.5, 0.5 + Math.sin(a) * r * 0.5]);
  }
  return pts;
}

// ---------- speech box: square corners, a tail, outline only ----------
// tail: which side of the bottom edge (it.t = 0 left … 1 right)
export function boxPoints(it) {
  const t = Number.isFinite(it.t) ? it.t : 0.25;
  const x0 = 0.08 + t * 0.6, x1 = x0 + 0.14, tip = t < 0.5 ? x0 - 0.06 : x1 + 0.06;
  return [[0, 0], [1, 0], [1, 0.82], [x1, 0.82], [tip, 1], [x0, 0.82], [0, 0.82]];
}
export const BOX_STROKE = 0.0045;   // of the stage height

// ---------- panel: a flat colour field with striped bands (label sheets) ----------
// it.c: fill. it.st: "<where>:<colour,colour,…>:<n>" where is tb (top+bottom bands), l (left band) or
// f (a frame). Returned in a × 1 space (a = width / height), square corners always.
export function panelRects(it) {
  const a = it.a || 1;
  const out = [{ x: 0, y: 0, w: a, h: 1, c: it.c }];
  if (!it.st) return out;
  const [where, list, nn] = it.st.split(':');
  const cs = (list || '').split(',').filter((c) => COLOURS[c]);
  if (!cs.length) return out;
  const t = Math.min(a, 1) * (where === 'f' ? 0.09 : 0.13);
  const across = (x0, y0, w, hh) => {   // vertical stripes along a horizontal band
    const n = Math.max(3, Math.round(w / (t * 0.55)));
    for (let i = 0; i < n; i++) out.push({ x: x0 + (w / n) * i, y: y0, w: w / n, h: hh, c: cs[i % cs.length] });
  };
  const down = (x0, y0, w, hh) => {     // horizontal stripes along a vertical band
    const n = Math.max(3, Math.round(hh / (t * 0.55)));
    for (let i = 0; i < n; i++) out.push({ x: x0, y: y0 + (hh / n) * i, w, h: hh / n, c: cs[i % cs.length] });
  };
  void nn;
  if (where === 'tb') { across(0, 0, a, t); across(0, 1 - t, a, t); }
  else if (where === 'b') across(0, 1 - t, a, t);
  else if (where === 't') across(0, 0, a, t);
  else if (where === 'l') down(0, 0, t * 1.4, 1);
  else if (where === 'f') { across(0, 0, a, t); across(0, 1 - t, a, t); down(0, t, t, 1 - 2 * t); down(a - t, t, t, 1 - 2 * t); }
  return out;
}

export function shapeSvg(it) {
  if (it.kind === 'panel') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${it.a || 1} 1`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'shape panel');
    for (const r of panelRects(it)) {
      const e = document.createElementNS(ns, 'rect');
      // a hair of overlap so stripes never show a seam
      e.setAttribute('x', r.x); e.setAttribute('y', r.y); e.setAttribute('width', r.w + 0.002); e.setAttribute('height', r.h + 0.002);
      e.setAttribute('fill', COLOURS[r.c] || COLOURS.ink);
      svg.append(e);
    }
    return svg;
  }
  const pts = (it.kind === 'burst' ? burstPoints(it) : boxPoints(it)).map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', `shape ${it.kind}`);
  const poly = document.createElementNS(ns, 'polygon');
  poly.setAttribute('points', pts);
  if (it.kind === 'box') poly.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(poly);
  return svg;
}

// Draw a burst or box into ctx, centred at 0,0 with size ww × hh. H: the page height (for stroke).
export function drawShape(ctx, it, ww, hh, colour, H) {
  if (it.kind === 'panel') {
    const k = ww / (it.a || 1);
    for (const r of panelRects(it)) { ctx.fillStyle = COLOURS[r.c] || COLOURS.ink; ctx.fillRect(-ww / 2 + r.x * k, -hh / 2 + r.y * hh, r.w * k + 0.5, r.h * hh + 0.5); }
    return;
  }
  const pts = it.kind === 'burst' ? burstPoints(it) : boxPoints(it);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, (x - 0.5) * ww, (y - 0.5) * hh));
  ctx.closePath();
  if (it.kind === 'burst') { ctx.fillStyle = colour; ctx.fill(); }
  else { ctx.strokeStyle = colour; ctx.lineWidth = Math.max(1, BOX_STROKE * H); ctx.lineJoin = 'miter'; ctx.stroke(); }
}
