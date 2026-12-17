// Make → Design: posters and postcards after a market's label sheets.
// A poster is a sheet of labels packed on a dark ground, one of them dominant; a postcard is one label.
// Each label carries one hero word that fills it edge to edge (by scale and turn only), a few small
// words in its corners (about a tenth of the hero), and a frame: striped bands, a striped side, a
// striped frame or an inset field. Each word is set from the letters of one sign, so a label reads as
// one typeface; a letter that sign lacks comes from the next closest sign. The letters stay exactly as
// cut: never stretched, never boxed one by one. A character the archive lacks is left out (a gap).
import { state, LABEL_COLOURS, COLOURS } from './store.js';
import { seeded } from './ui.js';
import { WEAK } from './weak.js';

const TRACK = 0.06;
const fold = (c) => c.normalize('NFD').replace(/[̀-ͯ]/g, '');

// Colour schemes: a coloured ground (never cream), fields as [fill, text] pairs, and stripes. Every pair
// reads at 4.5:1 or more; legible() below checks each letter against what is under it anyway.
// Label colours only; see CLAUDE.md rule 4.
export const SCHEMES = [
  { ground: 'ink', f: [['olive', 'ink'], ['lilac', 'ink'], ['sky', 'ink'], ['cream', 'ink'], ['wine', 'lemon'], ['orange', 'ink'], ['lemon', 'ink']],
    st: ['wine,sky,cream,lemon', 'lemon,sky,olive,cream', 'orange,sky', 'olive,sky,cream'] },
  { ground: 'wine', f: [['orange', 'ink'], ['sky', 'ink'], ['lemon', 'wine'], ['cream', 'ink'], ['ink', 'lemon'], ['olive', 'ink'], ['lilac', 'ink']],
    st: ['lemon,cream,orange', 'sky,cream', 'lilac,lemon', 'orange,cream,sky'] },
  { ground: 'ink', f: [['sky', 'ink'], ['orange', 'ink'], ['lemon', 'ink'], ['lilac', 'ink'], ['olive', 'ink'], ['wine', 'cream'], ['cream', 'wine']],
    st: ['orange,cream,sky', 'lilac,lemon', 'wine,sky', 'lemon,orange,cream'] },
  { ground: 'blue', f: [['wine', 'lemon'], ['olive', 'ink'], ['orange', 'ink'], ['sky', 'wine'], ['lilac', 'ink'], ['ink', 'lemon'], ['lemon', 'ink']],
    st: ['wine,lemon,sky', 'olive,cream', 'orange,sky', 'wine,cream,lilac'] },
];

// ---------- letters: one sign per word ----------
function letterIndex() {
  const ok = (l) => !l.lc && !WEAK.has(l.id) && l.h >= 40;
  const bySrc = new Map();   // source → ch → letters
  const any = new Map();     // ch → letters (good ones first)
  for (const l of state.archive.letters) {
    if (!any.has(l.ch)) any.set(l.ch, []);
    if (ok(l)) any.get(l.ch).unshift(l); else any.get(l.ch).push(l);
    if (!ok(l)) continue;
    if (!bySrc.has(l.src)) bySrc.set(l.src, new Map());
    const m = bySrc.get(l.src);
    if (!m.has(l.ch)) m.set(l.ch, []);
    m.get(l.ch).push(l);
  }
  return { bySrc, any };
}

// The archive's own words: sign names cut into words the archive can set whole.
function archiveWords(any) {
  const out = new Set();
  for (const s of state.archive.sources) {
    for (const w of (s.title || '').toUpperCase().split(/[^\p{L}\p{N}]+/u)) {
      if (w.length >= 3 && w.length <= 11 && [...w].every((c) => any.has(c) || any.has(fold(c)))) out.add(w);
    }
  }
  return [...out];
}

function kit(words, { rs, A = 1, seed, scheme, uid, minS = 0 }) {
  const rand = seeded(`design-${seed}`);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const { bySrc, any } = letterIndex();
  const typed = [...new Set(words.map((w) => w.toUpperCase().trim()).filter(Boolean))];
  const pool = shuffle(archiveWords(any).filter((w) => !typed.includes(w)));
  // heroes and small words come from separate halves of the pool, so a label never repeats itself
  const heroes = [...typed, ...pool.filter((w, j) => j % 2 === 0 && w.length >= 4)];
  const smalls = pool.filter((w, j) => j % 2 === 1 && w.length <= 8);
  let hi = 0, si = 0;
  const S = SCHEMES[((scheme % SCHEMES.length) + SCHEMES.length) % SCHEMES.length];
  const items = [];

  // the signs that can set a word, best first: the one that spells most of it, then the rest
  const signs = new Map();
  function signsFor(text) {
    if (signs.has(text)) return signs.get(text);
    const chars = [...new Set([...text].filter((c) => c !== ' '))];
    const ranked = [];
    for (const [src, m] of bySrc) {
      let hit = 0;
      for (const c of chars) if (m.has(c) || m.has(fold(c))) hit++;
      if (hit) ranked.push([hit / chars.length + rand() * 0.12, src]);
    }
    const order = ranked.sort((a, b) => b[0] - a[0]).map((r) => r[1]);
    signs.set(text, order);
    return order;
  }
  const oneOf = (vs) => vs[Math.floor(rand() * vs.length)];
  // a word is picked once per design, so what is measured is what is set
  const set = new Map();
  function glyphs(text) {
    if (!set.has(text)) set.set(text, pickGlyphs(text));
    return set.get(text);
  }
  function pickGlyphs(text) {
    const order = signsFor(text);
    return [...text].map((ch) => {
      if (ch === ' ') return ' ';
      for (const src of order) { const m = bySrc.get(src); const vs = m.get(ch) || m.get(fold(ch)); if (vs) return oneOf(vs); }
      const vs = any.get(ch) || any.get(fold(ch));
      return vs ? vs[0] : null;
    });
  }
  const runW = (ls) => ls.reduce((t, l) => t + (l === ' ' ? 0.4 : l ? l.w / l.h + TRACK : 0.5), 0) - TRACK;   // in cap heights
  const letter = (l, u, v, s, r, c) => items.push({ uid: uid(), letter: l.id, x: u * A, y: v, s, r, k: 0, c });

  const k = {
    rand, S, items, rs,
    width: (text) => runW(glyphs(text)),
    hero: () => heroes[hi++ % heroes.length] || 'BCN',
    small: () => smalls[si++ % Math.max(1, smalls.length)] || 'BCN',
    fill: (i) => S.f[i % S.f.length][0],
    text: (i) => S.f[i % S.f.length][1],
    stripes: (i) => S.st[i % S.st.length],
    panel(u0, v0, u1, v1, c, st) {
      items.push({ uid: uid(), kind: 'panel', x: ((u0 + u1) / 2) * A, y: (v0 + v1) / 2, s: v1 - v0, a: ((u1 - u0) * rs) / (v1 - v0), r: 0, k: 0, c, ...(st ? { st } : {}) });
    },
    // one line in the box, as large as fits (at most `cap` of its height), turned `r` degrees about
    // the centre; unturned lines can sit left or right
    // the size a line would take in a box at a turn, without setting it
    fits(text, u0, v0, u1, v1, r) {
      const len = runW(glyphs(text)), rad = (r * Math.PI) / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
      return Math.min(v1 - v0, ((u1 - u0) * rs) / (len * cos + sin), (v1 - v0) / (len * sin + cos));
    },
    // A small word (`small`) that would print below the smallest legible size is left out.
    line(text, u0, v0, u1, v1, c, { r = 0, cap = 1, align = 'c', size = Infinity, small = false } = {}) {
      const ls = glyphs(text);
      const rad = (r * Math.PI) / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
      const bw = (u1 - u0) * rs, bh = v1 - v0, len = runW(ls);
      const s = Math.min(size, cap * bh, bw / (len * cos + sin), bh / (len * sin + cos));
      if (small && s < minS) return 0;
      const cx = ((u0 + u1) / 2) * rs, cy = (v0 + v1) / 2;
      let t = (-len * s) / 2;
      if (!r && align === 'l') t = -bw / 2;
      if (!r && align === 'r') t = bw / 2 - len * s;
      for (const l of ls) {
        const w = l === ' ' ? 0.4 * s : l ? (l.w / l.h) * s : 0.5 * s;
        if (l && l !== ' ') { const mid = t + w / 2; letter(l, (cx + mid * Math.cos(rad)) / rs, cy + mid * Math.sin(rad), s, r, c); }
        t += w + TRACK * s;
      }
      return s;
    },
    // lines stacked, each scaled to the full width of the box (so short words grow taller), the
    // whole stack shrunk together if it is too tall; `small` lines stay small between them
    stack(lines, u0, v0, u1, v1, c, { gap = 0.14 } = {}) {
      const bw = (u1 - u0) * rs, bh = v1 - v0;
      const sz = lines.map((t) => (typeof t === 'string' ? bw / runW(glyphs(t)) : null));
      const big = sz.filter(Boolean);
      const sm = Math.min(...big) * 0.32;
      const hs = sz.map((x) => x || sm);
      const total = hs.reduce((a, b) => a + b, 0) + gap * sm * (hs.length - 1);
      const f = Math.min(1, bh / total);
      let y = v0 + (bh - total * f) / 2;
      lines.forEach((t, i) => {
        const h = hs[i] * f;
        k.line(typeof t === 'string' ? t : t.small, u0, y, u1, y + h, c, { small: typeof t !== 'string' });
        y += h + gap * sm * f;
      });
    },
    // one upright letter per row, down the box
    column(text, u0, v0, u1, v1, c) {
      const ls = glyphs(text.replace(/ /g, ''));
      const bh = (v1 - v0) / ls.length;
      const s = Math.min(bh * 0.86, ((u1 - u0) * rs) / Math.max(...ls.map((l) => (l ? l.w / l.h : 0.6))));
      ls.forEach((l, i) => { if (l) letter(l, (u0 + u1) / 2, v0 + bh * (i + 0.5), s, 0, c); });
    },
    // letters stepping down from top left to bottom right
    steps(text, u0, v0, u1, v1, c) {
      const ls = glyphs(text.replace(/ /g, ''));
      const n = ls.length;
      const bw = (u1 - u0) * rs, bh = v1 - v0;
      const s = Math.min(bh / (1 + (n - 1) * 0.42), bw / (n * 0.92));
      ls.forEach((l, i) => {
        if (!l) return;
        const t = n > 1 ? i / (n - 1) : 0.5;
        letter(l, u0 + (s * 0.5 + t * (bw - s)) / rs, v0 + s / 2 + t * (bh - s), s, 0, c);
      });
    },
  };
  return k;
}

// ---------- a label ----------
// box [u0, v0, u1, v1]; i picks its colours; frame: tb, b, t, l, f, inset or none. Returns the box
// its words go in (inside the bands, with a margin) and its colours.
function label(k, [u0, v0, u1, v1], i, frame) {
  const { rs } = k;
  const w = (u1 - u0) * rs, h = v1 - v0, a = w / h;
  const fill = k.fill(i), st = k.stripes(i);
  let c = k.text(i);
  k.panel(u0, v0, u1, v1, fill, frame && frame !== 'inset' ? `${frame}:${st}` : null);
  const t = Math.min(a, 1) * (frame === 'f' ? 0.09 : 0.13) * h;   // band thickness, as panelRects draws it
  let b = [u0, v0, u1, v1];
  if (frame === 'tb') b = [u0, v0 + t, u1, v1 - t];
  if (frame === 'b') b = [u0, v0, u1, v1 - t];
  if (frame === 't') b = [u0, v0 + t, u1, v1];
  if (frame === 'l') b = [u0 + (t * 1.4) / rs, v0, u1, v1];
  if (frame === 'f') b = [u0 + t / rs, v0 + t, u1 - t / rs, v1 - t];
  if (frame === 'inset') {
    const m = Math.min(w, h) * 0.07;
    b = [u0 + m / rs, v0 + m, u1 - m / rs, v1 - m];
    k.panel(...b, k.fill(i + 3));
    c = k.text(i + 3);
  }
  const p = Math.min((b[2] - b[0]) * rs, b[3] - b[1]) * 0.08;
  const inner = [b[0] + p / rs, b[1] + p, b[2] - p / rs, b[3] - p];
  const sm = Math.min(w, h) * 0.1;   // the small words' size
  return { inner, field: b, c, sm, i };
}

// ---------- what goes on a label ----------
// The hero word up the long side, a small word over it, two under it (RESTO · BOUCAN · BISTRO BAR).
function tall(k, L) {
  const [u0, v0, u1, v1] = L.inner, { sm, c } = L;
  k.line(k.small(), u0, v0, u1, v0 + sm, c, { align: 'l', small: true });
  k.line(k.small(), u0, v1 - sm, (u0 + u1) / 2, v1, c, { align: 'l', small: true });
  k.line(k.small(), (u0 + u1) / 2, v1 - sm, u1, v1, c, { align: 'r', small: true });
  k.line(k.hero(), u0, v0 + sm * 1.5, u1, v1 - sm * 1.5, c, { r: -90 });
}
// The hero across the label on a climb, small words in two corners (VÉRITABLE · BOUCAN · À LA CARTE).
// r 'auto': the steepest climb that keeps the word within a tenth of its largest size in this label.
function run(k, L, r = 'auto') {
  const [u0, v0, u1, v1] = L.inner, { sm, c } = L;
  k.line(k.small(), u0, v0, u1, v0 + sm, c, { align: 'l', small: true });
  k.line(k.small(), u0, v1 - sm, u1, v1, c, { align: 'r', small: true });
  const hero = k.hero(), b = [u0, v0 + sm * 1.4, u1, v1 - sm * 1.4];
  if (r === 'auto') {
    const turns = [-4, -8, -12, -16, -20, -24, -28, -32].map((t) => [t, k.fits(hero, ...b, t)]);
    const top = Math.max(...turns.map((x) => x[1]));
    r = turns.filter((x) => x[1] >= top * 0.9).pop()[0];
  }
  k.line(hero, ...b, c, { r });
}
// Two or three words stacked, each the full width (LE GOÛT DU LIEN), small words top and foot.
function stacked(k, L, n = 2) {
  const [u0, v0, u1, v1] = L.inner, { sm, c } = L;
  const ws = Array.from({ length: n }, () => k.hero());
  k.line(k.small(), u0, v0, u1, v0 + sm, c, { align: 'l', small: true });
  k.stack(ws, u0, v0 + sm * 1.5, u1, v1 - sm * 1.5, c);
  k.line(k.small(), u0, v1 - sm, u1, v1, c, { align: 'r', small: true });
}
// Two words with a small one between (RIPAILLE · gustative · MODERNE).
function pair(k, L) {
  const [u0, v0, u1, v1] = L.inner;
  k.stack([k.hero(), { small: k.small() }, k.hero()], u0, v0, u1, v1, L.c);
}
// The hero's letters down the label, upright, one under another (BIENVENUE / GRAILLE).
function column(k, L) {
  const [u0, v0, u1, v1] = L.inner;
  k.column(k.hero(), u0, v0, u1, v1, L.c);
}
// A spine with the hero down it, a menu of words beside it (BIENVENUE · DÉJEUNER DINER …).
function spine(k, L) {
  const [u0, v0, u1, v1] = L.field;
  const sw = (u1 - u0) * 0.26, pad = sw * k.rs * 0.14;
  k.panel(u0, v0, u0 + sw, v1, k.fill(L.i + 4));
  k.column(k.hero(), u0 + pad / k.rs, v0 + pad, u0 + sw - pad / k.rs, v1 - pad, k.text(L.i + 4));
  const [, iv0, iu1, iv1] = L.inner;
  const ws = Array.from({ length: 5 }, () => k.small());
  const step = (iv1 - iv0) / ws.length, lh = step * 0.7, mu0 = u0 + sw + (pad * 1.4) / k.rs;
  // the menu in one size: the size the longest line allows
  const size = Math.min(lh, ...ws.map((w) => ((iu1 - mu0) * k.rs) / k.width(w)));
  ws.forEach((w, j) => { const y = iv0 + j * step + (step - lh) / 2; k.line(w, mu0, y, iu1, y + lh, L.c, { size }); });
}
// The hero's letters stepping down the label, small words in the free corners (B O U C A N · BOOM).
function stepping(k, L) {
  const [u0, v0, u1, v1] = L.inner, { sm, c } = L;
  k.steps(k.hero(), u0, v0, u1, v1, c);
  k.line(k.small(), (u0 + u1) / 2, v0, u1, v0 + sm * 1.4, c, { align: 'r', small: true });
  k.line(k.small(), u0, v1 - sm * 1.4, (u0 + u1) / 2, v1, c, { align: 'l', small: true });
}

const PUT = {
  tall: (k, b, i) => tall(k, label(k, b, i, 'tb')),
  run: (k, b, i) => run(k, label(k, b, i, null)),
  runb: (k, b, i) => run(k, label(k, b, i, 'b'), 0),
  stack: (k, b, i) => stacked(k, label(k, b, i, 'f'), 2),
  stack3: (k, b, i) => stacked(k, label(k, b, i, null), 3),
  pair: (k, b, i) => pair(k, label(k, b, i, 'inset')),
  column: (k, b, i) => column(k, label(k, b, i, 'l')),
  spine: (k, b, i) => spine(k, label(k, b, i, 'b')),
  steps: (k, b, i) => stepping(k, label(k, b, i, 'b')),
  steep: (k, b, i) => run(k, label(k, b, i, 'tb')),   // the same climb in a banded label
};

// A sheet: labels on the ground, the biggest first so it takes the first word you typed.
// `foot` scales the sheet's height, leaving the bottom of a poster to the credit line.
function sheetOf(boxes, foot = 1) {
  return (k) => {
    k.panel(0, 0, 1, 1, k.S.ground);
    const area = ([, b]) => (b[2] - b[0]) * (b[3] - b[1]);
    const order = boxes.map((x, j) => [x, j]).sort((a, b) => area(b[0]) - area(a[0]));
    for (const [[kind, b], j] of order) PUT[kind](k, [b[0], b[1] * foot, b[2], b[3] * foot], j);
  };
}

// Each format has its own sheets, drawn for its proportions. Boxes are [u0, v0, u1, v1]: u across
// the design's width, v down the page; gutters 0.03–0.04 of the short side.

// ---------- poster, A3 portrait (0.71): sheets of labels; the foot is the credit's ----------
const FOOT = 0.92;
const POSTER = [
  // a tall label on the left, a cluster of small ones round it (the reference sheet)
  ['market', 'Market', sheetOf([
    ['tall', [0.06, 0.05, 0.46, 0.6]],
    ['stack3', [0.5, 0.05, 0.65, 0.24]],
    ['steps', [0.69, 0.05, 0.94, 0.24]],
    ['column', [0.5, 0.28, 0.65, 0.64]],
    ['spine', [0.69, 0.28, 0.94, 0.64]],
    ['run', [0.06, 0.64, 0.46, 0.95]],
    ['stack', [0.5, 0.68, 0.7, 0.95]],
    ['pair', [0.74, 0.68, 0.94, 0.95]],
  ], FOOT)],
  // a wide label across the top, a tall one down the left, small ones filling the corner
  ['awning', 'Awning', sheetOf([
    ['runb', [0.06, 0.05, 0.94, 0.27]],
    ['tall', [0.06, 0.31, 0.4, 0.95]],
    ['steps', [0.44, 0.31, 0.94, 0.55]],
    ['column', [0.44, 0.59, 0.6, 0.95]],
    ['pair', [0.64, 0.59, 0.94, 0.79]],
    ['stack', [0.64, 0.83, 0.94, 0.95]],
  ], FOOT)],
  // one tall label in the middle, two columns of small ones either side
  ['shelf', 'Shelf', sheetOf([
    ['tall', [0.31, 0.05, 0.69, 0.95]],
    ['stack3', [0.06, 0.05, 0.27, 0.27]],
    ['column', [0.06, 0.31, 0.27, 0.69]],
    ['pair', [0.06, 0.73, 0.27, 0.95]],
    ['spine', [0.73, 0.05, 0.94, 0.42]],
    ['stack', [0.73, 0.46, 0.94, 0.68]],
    ['steps', [0.73, 0.72, 0.94, 0.95]],
  ], FOOT)],
];

// ---------- postcard, A6 landscape: a wide band (about 1.85 : 1) above the credit and ledger ----------
const PC = [0.05, 0.07, 0.95, 0.76];
const POSTCARD = [
  ['pc-climb', 'Climb', sheetOf([['run', PC]])],
  // one big label and two beside it
  ['pc-duo', 'Duo', sheetOf([
    ['stack', [0.05, 0.07, 0.6, 0.76]],
    ['steps', [0.63, 0.07, 0.95, 0.4]],
    ['runb', [0.63, 0.43, 0.95, 0.76]],
  ])],
  ['pc-menu', 'Menu', sheetOf([['spine', PC]])],
  // three labels side by side, as on a shelf edge
  ['pc-row', 'Row', sheetOf([
    ['tall', [0.05, 0.07, 0.31, 0.76]],
    ['stack3', [0.34, 0.07, 0.66, 0.4]],
    ['pair', [0.34, 0.43, 0.66, 0.76]],
    ['spine', [0.69, 0.07, 0.95, 0.76]],
  ])],
  ['pc-pair', 'Pair', sheetOf([['pair', PC]])],
];

// ---------- ticket, A6 with the receipt beside it: a square (about 1 : 1), full height ----------
const TK = [0.06, 0.06, 0.94, 0.94];
const TICKET = [
  ['tk-climb', 'Climb', sheetOf([['steep', TK]])],
  ['tk-stack', 'Stack', sheetOf([['stack', TK]])],
  ['tk-menu', 'Menu', sheetOf([['spine', TK]])],
  // a wide label on top, a column and a pair under it
  ['tk-split', 'Split', sheetOf([
    ['runb', [0.06, 0.06, 0.94, 0.42]],
    ['column', [0.06, 0.46, 0.3, 0.94]],
    ['pair', [0.34, 0.46, 0.94, 0.94]],
  ])],
  ['tk-steps', 'Steps', sheetOf([['steps', TK]])],
];

export const DESIGNS = { poster: POSTER, postcard: POSTCARD, ticket: TICKET };
export const designsFor = (format) => DESIGNS[format] || POSTCARD;
const ALL = [...POSTER, ...POSTCARD, ...TICKET];

// ---------- the check: nothing overlaps, nothing leaves its label or the page ----------
const corners = (cx, cy, w, h, r) => {
  const a = (r * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
};
function meets(A, B) {   // two convex quads overlap (separating axes)
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % 4], nx = y2 - y1, ny = x1 - x2;
    const pa = A.map(([x, y]) => x * nx + y * ny), pb = B.map(([x, y]) => x * nx + y * ny);
    if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
  }
  return true;
}
const core = (P, f) => { const cx = (P[0][0] + P[2][0]) / 2, cy = (P[0][1] + P[2][1]) / 2; return P.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f]); };
// The number of faults in a design laid out on `format` (in page pixels at print size).
export function faults(items, format) {
  const [W, H] = format.px, A = 1 - (format.receipt || 0);
  const panels = items.filter((i) => i.kind === 'panel' && i.s < 0.99).map((p) => ({ w: p.s * H * p.a, h: p.s * H, cx: p.x * W, cy: p.y * H }));
  const ls = [];
  for (const i of items) {
    if (i.kind) continue;
    const l = state.byId.get(i.letter);
    if (!l) continue;
    const h = i.s * H;
    ls.push({ cx: i.x * W, cy: i.y * H, P: corners(i.x * W, i.y * H, (h * l.w) / l.h, h, i.r) });
  }
  let n = 0;
  for (let a = 0; a < ls.length; a++) for (let b = a + 1; b < ls.length; b++) if (meets(core(ls[a].P, 0.88), core(ls[b].P, 0.88))) n++;
  for (const L of ls) {
    if (L.P.some(([x, y]) => x < 0 || y < 0 || x > W * A || y > H)) { n++; continue; }
    const hold = panels.filter((q) => Math.abs(L.cx - q.cx) <= q.w / 2 && Math.abs(L.cy - q.cy) <= q.h / 2).sort((p, q) => p.w * p.h - q.w * q.h)[0];
    if (hold && L.P.some(([x, y]) => Math.abs(x - hold.cx) > hold.w / 2 + 1 || Math.abs(y - hold.cy) > hold.h / 2 + 1)) n++;
  }
  return n;
}

// ---------- legibility: every letter reads against what is printed under it ----------
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrast = (a, b) => { const x = lum(COLOURS[a] || a), y = lum(COLOURS[b] || b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const MIN_CONTRAST = 4.5;
const TEXT_CHOICES = ['ink', 'cream', 'lemon', 'wine', 'blue'];
// the best letter colour on a ground: the one asked for if it reads, else the one that reads best
export const readable = (want, ground) => (contrast(want, ground) >= MIN_CONTRAST ? want
  : TEXT_CHOICES.reduce((b, c) => (contrast(c, ground) > contrast(b, ground) ? c : b), 'ink'));
// What lies under a letter's centre: the last field painted there (fields come in drawing order),
// else the page. Positions as in faults(): x across the page's width, y and sizes in its height.
export function legible(items, format) {
  const [W, H] = format.px;
  const panels = items.filter((i) => i.kind === 'panel').map((p) => ({ c: p.c, w: p.s * H * p.a, h: p.s * H, cx: p.x * W, cy: p.y * H }));
  let changed = 0;
  for (const it of items) {
    if (it.kind) continue;
    const x = it.x * W, y = it.y * H;
    let under = 'cream';
    for (const q of panels) if (Math.abs(x - q.cx) <= q.w / 2 && Math.abs(y - q.cy) <= q.h / 2) under = q.c;
    const c = readable(it.c, under);
    if (c !== it.c) { it.c = c; changed++; }
  }
  return changed;
}

// format: a FORMATS entry. Returns the items of a whole composition: the first of a few draws
// (other letters each time) with no faults, or else the one with fewest.
export function design(id, words, { format, seed = Date.now(), scheme = 0, uid }) {
  const d = ALL.find((x) => x[0] === id) || designsFor(Object.keys(DESIGNS).find((f) => DESIGNS[f].some((x) => x[0] === id)) || 'postcard')[0];
  const A = 1 - (format.receipt || 0);
  const minS = (6 * 0.3528) / format.mm[1];   // 6 pt capitals, as a part of the page height
  let best = null;
  for (let t = 0; t < 6; t++) {
    let n = 0;
    const draft = () => `d${n++}`;
    const k = kit(words, { rs: format.ratio * A, A, seed: `${seed}${t ? `-${t}` : ''}`, scheme, uid: draft, minS });
    d[2](k);
    const f = faults(k.items, format);
    if (!best || f < best.f) best = { f, items: k.items };
    if (!f) break;
  }
  for (const it of best.items) it.uid = uid();
  legible(best.items, format);
  return best.items;
}
export const hasDesign = (comp) => comp.items.some((i) => i.kind === 'panel');
// The credit line's colour: cream or ink, whichever reads better on the design's ground.
export function creditColour(comp) {
  const g = comp.items[0];
  const ground = g?.kind === 'panel' && g.s >= 0.99 ? g.c : 'cream';
  return contrast('cream', ground) > contrast('ink', ground) ? LABEL_COLOURS.cream : COLOURS.ink;
}
