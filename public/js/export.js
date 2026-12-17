// PNG export: paper background, item layout preserved, caption and source ledger in IBM Plex Mono.
// Each letter's SVG is re-rasterised at its final pixel size (sharp at print size),
// then tinted with source-in on its own canvas.
import { state, FORMATS, COLOURS, LABEL_COLOURS } from './store.js';
import { creditColour } from './designs.js';
import { letterUrl } from './ui.js';
import { getFace, drawFace, drawShape, shapeAspect } from './shapes.js';
import { bend, hasDrawnBends, PAD } from './bends.js';

const svgText = new Map();

async function getSvg(id, v) {
  if (!svgText.has(id)) {
    svgText.set(id, fetch(letterUrl(id, v)).then((r) => {
      if (!r.ok) throw new Error(`Letter ${id} is missing`);
      return r.text();
    }));
  }
  try { return await svgText.get(id); } catch (e) { svgText.delete(id); throw e; }
}

// colour: a palette name (COLOURS or LABEL_COLOURS) or a hex value
export async function tintedLetter(id, w, h, colour, v) {
  const src = await getSvg(id, v);
  // Only the opening <svg> tag is rewritten: set the target size so it is rasterised sharp.
  const sized = src.replace(/<svg\b[^>]*>/, (tag) => tag
    .replace(/\s(width|height|preserveAspectRatio)="[^"]*"/g, '')
    .replace('<svg', `<svg width="${w}" height="${h}" preserveAspectRatio="none"`));
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = COLOURS[colour] || LABEL_COLOURS[colour] || (/^#[0-9a-f]{6}$/i.test(colour) ? colour : COLOURS.ink);
    ctx.fillRect(0, 0, w, h);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// The source ledger: every letter on the poster, in reading order, with the N° of the
// photo it was cut from. The poster cites the street it is made of.
export function ledger(comp) {
  const items = comp.items.filter((it) => state.byId.has(it.letter));
  const lineOf = (it) => Math.round(it.y / 0.06);
  const ordered = [...items].sort((a, b) => lineOf(a) - lineOf(b) || a.x - b.x);
  const entries = ordered.map((it) => {
    const l = state.byId.get(it.letter);
    const src = state.sourceById.get(l.src);
    return `${l.lc ? l.ch.toLowerCase() : l.ch} N°${src?.n || '?'}`;
  });
  const sources = new Set(items.map((it) => state.byId.get(it.letter).src)).size;
  const count = `${items.length} ${items.length === 1 ? 'LETTER' : 'LETTERS'} · ${sources} ${sources === 1 ? 'SOURCE' : 'SOURCES'}`;
  return { text: entries.join('  '), count };
}

// The Ticket's receipt: one line per letter, in reading order, with the photo it came from.
export function receipt(comp) {
  const items = comp.items.filter((it) => state.byId.has(it.letter));
  const lineOf = (it) => Math.round(it.y / 0.06);
  const lines = [...items].sort((a, b) => lineOf(a) - lineOf(b) || a.x - b.x).map((it) => {
    const l = state.byId.get(it.letter);
    const src = state.sourceById.get(l.src);
    return { ch: l.lc ? l.ch.toLowerCase() : l.ch, n: `N° ${src?.n || '?'}`, place: src?.place && src.place !== 'Barcelona' ? src.place : (src?.title || '') };
  });
  return { lines, count: `${items.length} ${items.length === 1 ? 'LETTER' : 'LETTERS'}` };
}
export const RECEIPT_TYPE = 0.024;   // of the page height: about 7 pt on a printed A6

function wrap(ctx, text, maxW, maxLines) {
  const words = text.split('  ');
  const lines = [''];
  for (const w of words) {
    const t = lines[lines.length - 1] ? `${lines[lines.length - 1]}  ${w}` : w;
    if (ctx.measureText(t).width <= maxW) lines[lines.length - 1] = t;
    else if (lines.length < maxLines) lines.push(w);
    else { lines[lines.length - 1] += ' …'; break; }
  }
  return lines;
}

export async function exportPng(comp, { caption = '', scale = 1, onProgress } = {}) {
  const [baseW, baseH] = FORMATS[comp.format].px;
  const W = Math.round(baseW * scale);
  const H = Math.round(baseH * scale);
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = COLOURS.paper;
  ctx.fillRect(0, 0, W, H);

  const items = comp.items.filter((it) => (it.kind ? it.kind !== 'face' || getFace(it.face) : state.byId.has(it.letter)));
  let done = 0;
  for (const it of items) {
    if (it.kind) {
      const hh = it.s * H, ww = hh * shapeAspect(it);
      ctx.save();
      ctx.translate(it.x * W, it.y * H);
      ctx.rotate((it.r * Math.PI) / 180);
      ctx.transform(1, 0, Math.tan((it.k * Math.PI) / 180), 1, 0, 0);
      if (it.kind === 'face') {
        // printed again at the final size, from the copy held in this tab
        const pw = Math.max(1, Math.min(8000, Math.round(ww))), ph = Math.max(1, Math.min(8000, Math.round(hh)));
        const tile = new OffscreenCanvas(pw, ph);
        drawFace(tile.getContext('2d'), getFace(it.face), pw, ph, COLOURS[it.c] || COLOURS.ink);
        ctx.drawImage(tile, -ww / 2, -hh / 2, ww, hh);
      } else drawShape(ctx, it, ww, hh, COLOURS[it.c] || COLOURS.ink, H);
      ctx.restore();
      onProgress?.(++done / items.length);
      continue;
    }
    const l = state.byId.get(it.letter);
    const hh = it.s * H;
    const ww = hh * (l.w / l.h) * (it.w || 1);
    const pw = Math.max(1, Math.min(8000, Math.round(ww)));
    const ph = Math.max(1, Math.min(8000, Math.round(hh)));
    const tile = await tintedLetter(l.id, pw, ph, it.c, l.v);
    ctx.save();
    ctx.translate(it.x * W, it.y * H);
    ctx.rotate((it.r * Math.PI) / 180);
    ctx.transform(1, 0, Math.tan((it.k * Math.PI) / 180), 1, 0, 0);
    if (hasDrawnBends(it)) {
      const out = bend(tile, it.fx, it.uid), p = PAD * hh;
      ctx.drawImage(out, -ww / 2 - p, -hh / 2 - p, ww + 2 * p, hh + 2 * p);
    } else ctx.drawImage(tile, -ww / 2, -hh / 2, ww, hh);
    ctx.restore();
    onProgress?.(++done / items.length);
  }

  if (FORMATS[comp.format].receipt) {
    await drawReceipt(ctx, comp, caption, W, H);
    return canvas.convertToBlob({ type: 'image/png' });
  }

  // Colophon: a hairline, the caption with the count flush right, then the ledger.
  const { text, count } = ledger(comp);
  if (caption || text) {
    // Set in real points so the colophon prints legibly at any format: caption 8 pt, ledger 7 pt.
    const pt = (H / FORMATS[comp.format].mm[1]) * 0.3528;
    const size = Math.round(8 * pt);
    const small = Math.round(7 * pt);
    await document.fonts.load(`400 ${size}px "IBM Plex Mono"`).catch(() => {});
    const x = W * 0.04;
    const right = W * 0.96;
    const lead = small * 1.5;
    ctx.font = `400 ${small}px "IBM Plex Mono", ui-monospace, monospace`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(small * 0.06)}px`;
    const rows = text ? wrap(ctx, text, right - x, 4) : [];
    const bottom = H * 0.97;
    const capY = bottom - rows.length * lead - (rows.length ? small * 0.8 : 0);
    ctx.fillStyle = creditColour(comp);
    ctx.fillRect(x, capY - size * 1.7, right - x, Math.max(1, Math.round(H / 1600)));
    ctx.textBaseline = 'alphabetic';
    ctx.font = `400 ${size}px "IBM Plex Mono", ui-monospace, monospace`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(size * 0.08)}px`;
    if (caption) ctx.fillText(caption.toUpperCase(), x, capY);
    ctx.textAlign = 'right';
    ctx.fillText(count, right, capY);
    ctx.textAlign = 'left';
    ctx.font = `400 ${small}px "IBM Plex Mono", ui-monospace, monospace`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(small * 0.06)}px`;
    rows.forEach((r, i) => ctx.fillText(r, x, capY + small * 0.8 + lead * (i + 1)));
  }
  return canvas.convertToBlob({ type: 'image/png' });
}

// The receipt column: a hairline down its left edge, then header, caption, one line per letter, total.
async function drawReceipt(ctx, comp, caption, W, H) {
  const size = Math.round(H * RECEIPT_TYPE);
  const font = (wgt = 400) => `${wgt} ${size}px "IBM Plex Mono", ui-monospace, monospace`;
  await document.fonts.load(font()).catch(() => {});
  await document.fonts.load(font(500)).catch(() => {});
  const x0 = W * (1 - FORMATS[comp.format].receipt), x = x0 + W * 0.035, right = W * 0.965;
  const hair = Math.max(1, Math.round(H / 900));
  const lead = size * 1.45;
  ctx.fillStyle = COLOURS.ink;
  ctx.fillRect(x0, H * 0.04, hair, H * 0.92);
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(size * 0.04)}px`;
  let y = H * 0.04 + size;
  const rule = () => { ctx.fillRect(x, y - size * 0.35, right - x, hair); y += lead * 0.7; };
  const row = (l, r, wgt = 400) => {
    ctx.font = font(wgt);
    ctx.textAlign = 'left'; ctx.fillText(l, x, y);
    if (r) { ctx.textAlign = 'right'; ctx.fillText(r, right, y); }
    ctx.textAlign = 'left'; y += lead;
  };
  const fitText = (t) => { ctx.font = font(); let s = t; while (s.length > 1 && ctx.measureText(s).width > right - x) s = s.slice(0, -2) + '…'; return s; };
  row('TYPE THE CITY', '', 500);
  row('TICKET', new Date().toISOString().slice(0, 10));
  if (caption) row(fitText(caption.toUpperCase()));
  rule();
  const { lines, count } = receipt(comp);
  const room = Math.max(1, Math.floor((H * 0.96 - y - lead * 2.6) / lead));
  const shown = lines.length > room ? lines.slice(0, room - 1) : lines;
  for (const ln of shown) {
    ctx.font = font();
    ctx.textAlign = 'left'; ctx.fillText(ln.ch, x, y);
    ctx.fillText(ln.n, x + size * 2.2, y);
    const placeW = right - (x + size * 2.2 + ctx.measureText(ln.n).width + size);
    let p = ln.place.toUpperCase();
    while (p && ctx.measureText(p).width > placeW) p = p.slice(0, -2) + '…';
    ctx.textAlign = 'right'; ctx.fillText(p, right, y);
    y += lead;
  }
  if (lines.length > shown.length) row(`+ ${lines.length - shown.length} more`);
  rule();
  row('TOTAL', count, 500);
}
