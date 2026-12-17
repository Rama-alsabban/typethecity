// The Archive sheet: every source as a greyscale photo cut-out with one of its letters in front,
// grouped by neighbourhood between large Plex Mono brackets.
// Photos are documentation: greyscale prints (no dots, by Rama's call), cut
// with scissors along a rough edge, never shown as a rectangle. Letters stay the hero.
import { state, lettersOf } from './store.js';
import { h, glyph, photoUrl, plural } from './ui.js';
import { WEAK } from './weak.js';

const INK = '#111111';
const BLUE = '#1F3FBF';

// ---------- prints ----------
const DEFAULT_CROP = [0.15, 0.15, 0.85, 0.85];
// A small greyscale print of the crop (scripts/thumbs.py); its name follows the crop, so a new crop is a new file.
const thumbKey = (s) => `thumbs/${s.id}-${(s.crop || DEFAULT_CROP).map((v) => Math.round(v * 1000)).join('-')}.jpg`;
const load = (key) => fetch(photoUrl(key)).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
  .then((b) => createImageBitmap(b, { imageOrientation: 'from-image' }));
const images = new Map();   // source id -> Promise<{ bmp, crop }>: the crop's region within bmp
function bitmap(s) {
  if (!images.has(s.id)) {
    images.set(s.id, load(thumbKey(s)).then((bmp) => ({ bmp, crop: [0, 0, 1, 1] }))
      .catch(() => load(s.photo).then((bmp) => ({ bmp, crop: s.crop || DEFAULT_CROP }))));
  }
  return images.get(s.id);
}

// Draw the source's crop as a greyscale print, hgt px tall, cut along a rough scissor edge.
// The featured source prints as a blue-on-paper duotone: blacks turn blue, lights stay paper.
async function drawPrint(canvas, s, hgt, colour) {
  const { bmp, crop: c } = await bitmap(s);
  const sx = c[0] * bmp.width, sy = c[1] * bmp.height, sw = (c[2] - c[0]) * bmp.width, sh = (c[3] - c[1]) * bmp.height;
  const w = Math.round(Math.min(hgt * 2.2, hgt * (sw / sh)));
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr);
  canvas.style.width = `${w}px`; canvas.style.height = `${hgt}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.save();   // a plain rectangle: photos are documents, never cut into shapes
  ctx.filter = 'grayscale(1) contrast(1.05) brightness(1.18)';   // a pale print, so the ink letter in front reads first
  // fill the print, cropping the photo to the print's shape rather than squashing it
  const k = Math.max(w / sw, hgt / sh), dw = sw * k, dh = sh * k;
  ctx.drawImage(bmp, sx, sy, sw, sh, (w - dw) / 2, (hgt - dh) / 2, dw, dh);
  ctx.filter = 'none';
  if (colour !== INK) { ctx.globalCompositeOperation = 'lighten'; ctx.fillStyle = colour; ctx.fillRect(0, 0, w, hgt); }
  ctx.restore();
  canvas.classList.add('printed');
}

const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    io.unobserve(e.target);
    const { s, hgt, colour } = e.target._job;
    drawPrint(e.target, s, hgt, colour).catch(() => e.target.classList.add('failed'));
  }
}, { rootMargin: '600px' }) : null;

// ---------- the sheet ----------
// Featured: one source a day prints in blue, the sheet's single bold highlight.
function featuredId(sources) {
  const day = Math.floor(Date.now() / 864e5);
  const withLetters = sources.filter((s) => s.photo && lettersOf(s.id).length >= 4);
  return withLetters.length ? withLetters[day % withLetters.length].id : null;
}

function groups(sources) {
  const m = new Map();
  for (const s of sources) {
    const k = s.place && s.place !== 'Barcelona' ? s.place : 'Barcelona';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(s);
  }
  // biggest neighbourhoods first; photos with no known place close the sheet
  return [...m].sort((a, b) => (a[0] === 'Barcelona') - (b[0] === 'Barcelona') || b[1].length - a[1].length);
}

// ch: when set, the sheet answers "where is every <ch>?": matching letters print blue, the rest dims.
// Layout: one row unit. Every print is one row tall and sits on the group's shared bottom line;
// the group's richest source opens at two rows. Brackets are set at the row's size, "(" before the
// first print and ")" straight after the last, so each barri reads as one parenthesis.
export function buildSheet({ ch = null, onLetter } = {}) {
  const { sources } = state.archive;
  const feat = ch ? null : featuredId(sources);
  const narrow = innerWidth < 720;
  const row = narrow ? 112 : Math.round(Math.min(168, Math.max(120, innerWidth * 0.11)));
  const sheet = h('div', { class: `sheet${ch ? ' filtering' : ''}` });
  sheet.style.setProperty('--row', `${row}px`);
  for (const [place, ss] of groups(sources)) {
    const ranked = [...ss].sort((a, b) => lettersOf(b.id).length - lettersOf(a.id).length);
    const order = [ranked[0], ...ss.filter((s) => s !== ranked[0])];
    const items = order.map((s, i) => item(s, i === 0 && ss.length > 2 && !narrow ? row * 2 : row, s.id === feat, ch, onLetter));
    const n = ss.reduce((a, s) => a + lettersOf(s.id).length, 0);
    sheet.append(h('section', { class: 'sheet-group', 'aria-label': `${place}, ${plural(ss.length, 'source')}` },
      h('div', { class: 'group-label label' }, h('b', {}, place), h('span', {}, `${plural(ss.length, 'photo')} · ${plural(n, 'letter')}`)),
      h('div', { class: 'group-row' },
        h('span', { class: 'bracket open', 'aria-hidden': 'true' }, '('),
        ...items,
        h('span', { class: 'bracket close', 'aria-hidden': 'true' }, ')'))));
  }
  return sheet;
}

// One print, one letter: the source's best capital, set large in front of the print's lower right corner.
function item(s, hgt, featured, ch, onLetter) {
  const ls = lettersOf(s.id);
  const match = ch ? ls.filter((l) => l.ch === ch) : [];
  const best = ch ? match[0]
    : ls.find((l) => !WEAK.has(l.id) && !l.lc && l.h >= 80) || ls.find((l) => !WEAK.has(l.id) && !l.lc) || ls.find((l) => !WEAK.has(l.id)) || ls[0];
  const canvas = h('canvas', { class: 'print', 'aria-hidden': 'true' });
  canvas.style.height = `${hgt}px`;
  canvas.style.width = `${Math.round(hgt * 1.25)}px`;   // until the print is drawn at the crop's own shape
  if (s.photo) {
    canvas._job = { s, hgt, colour: featured ? BLUE : INK };
    if (io) io.observe(canvas); else drawPrint(canvas, s, hgt, canvas._job.colour);
  }
  let letter = '';
  let over = 0;
  if (best) {
    const lh = Math.round((hgt > 200 ? hgt * 0.5 : hgt * 0.66) * (best.lc ? 0.8 : 1));
    over = Math.round(lh * (best.w / best.h) * 0.55);   // half the letter stands outside the print
    letter = h('span', { class: 'sheet-letter', style: { right: `${-over}px`, bottom: `${-Math.round(lh * 0.14)}px` } },
      glyph(best, { height: lh, tint: ch ? 'blue' : undefined }));
    if (onLetter) letter.addEventListener('click', (e) => { e.preventDefault(); onLetter(best); });
  }
  const dimmed = ch && !match.length;
  return h('a', {
    class: `cut${featured ? ' featured' : ''}${dimmed ? ' dim' : ''}`,
    href: `#/archive/${encodeURIComponent(s.id)}`,
    'aria-label': `N° ${s.n}, ${s.title}, ${plural(ls.length, 'letter')}${ch ? `, ${plural(match.length, ch)}` : ''}`,
    style: { marginRight: `${over}px` },
  },
  canvas, letter,
  h('span', { class: 'cut-no label' }, `N° ${s.n}`, ch && match.length > 1 ? h('b', {}, ` · ${match.length}`) : ''));
}
