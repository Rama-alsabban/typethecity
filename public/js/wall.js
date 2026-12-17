// The Archive's photo wall: every photo at its own proportions (the crop of its sign), in a dense
// masonry that bleeds off every edge and keeps going for a few rounds as you scroll. Ink→paper duotone; full colour
// on hover, with a blue plate carrying the sign's own letters in paper. A blue letter rail at the
// bottom answers "where is every A?": those photos go blue→paper, the rest fall back.
import { state, lettersOf, ALPHABET } from './store.js';
import { h, glyph, photoUrl, seeded, metrics } from './ui.js';
import { WEAK } from './weak.js';

const DEFAULT_CROP = [0.08, 0.08, 0.92, 0.92];
const thumbKey = (s) => `thumbs/${s.id}-${(s.crop || DEFAULT_CROP).map((v) => Math.round(v * 1000)).join('-')}.jpg`;

// Natural size of each photo's thumbnail (the cropped sign), falling back to the full photo.
function measure(s) {
  return new Promise((res) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => res({ s, src: img.src, w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => {
      if (img.src.includes('/thumbs/')) img.src = photoUrl(s.photo);
      else res(null);
    };
    // a featured photo is shown whole: the photograph itself is the point
    img.src = photoUrl(s.featured ? s.photo : thumbKey(s));
  });
}

// The sign's first words, from its reading order (seq), as letters; at most `max`.
export function firstLetters(s, max = 9) {
  const ls = lettersOf(s.id);
  const byTok = new Map(ls.map((l) => [l.id.split('_')[0] + l.id.slice(l.id.lastIndexOf('_') + 1), l]));
  const out = [];
  if (s.seq) {
    for (const line of s.seq.split('/')) {
      for (const w of line.split(' ')) {
        const word = w.split('.').map((t) => (t === '_' ? null : byTok.get(t) || null));
        if (out.length && out.length + word.length > max) return out;
        if (out.length) out.push('sp');
        out.push(...word);
      }
      if (out.length >= 4) return out;
    }
    if (out.some((x) => x && x !== 'sp')) return out;
  }
  return ls.filter((l) => !WEAK.has(l.id)).sort((a, b) => a.lc - b.lc || b.h - a.h).slice(0, max);
}

function tile(m, i) {
  const { s } = m;
  const place = s.place && s.place !== 'Barcelona' ? s.place : '';
  const n = lettersOf(s.id).length;
  const word = h('span', { class: 'w-word' }, ...firstLetters(s).map((l) => {
    if (l === 'sp') return h('span', { class: 'w-sp' });
    if (!l) return h('span', { class: 'w-gap' });
    const g = glyph(l, { tint: 'paper' });
    g.style.height = `calc(var(--cap) * ${metrics(l, 1).hh})`;
    g.style.marginBottom = `calc(var(--cap) * -${metrics(l, 1).dy})`;
    return g;
  }));
  const a = h('a', {
    class: 'w-tile', href: `#/archive/${encodeURIComponent(s.id)}`,
    'aria-label': `N° ${s.n} ${s.title}${place ? `, ${place}` : ''}, ${n} letters`,
    dataset: { src: s.id, n: `N° ${s.n}` }, style: { aspectRatio: `${m.w} / ${m.h}`, '--i': i % 24 },
  },
  h('img', { class: 'w-full', src: m.src, alt: '', decoding: 'async', draggable: 'false' }),
  h('img', { class: 'w-duo', src: m.src, alt: '', decoding: 'async', draggable: 'false' }),
  h('span', { class: 'w-plate', 'aria-hidden': 'true' }, word,
    h('span', { class: 'w-cap label' }, h('b', {}, `N° ${s.n}`), h('span', {}, place || s.title), h('span', {}, `${n}`))));
  return a;
}

export function buildWall({ ch = null } = {}) {
  const root = h('div', { class: 'wall-root' });
  const sources = state.archive.sources.filter((s) => s.photo);
  Promise.all(sources.map(measure)).then((ms) => mountWall(root, ms.filter(Boolean), ch));
  return root;
}

function mountWall(root, measured, ch) {
  const wall = h('div', { class: 'w-wall' });
  const field = h('section', { class: 'w-field', 'aria-label': 'Every photo in the archive' }, wall);
  const sentinel = h('div', { class: 'w-sentinel', 'aria-hidden': 'true' });
  field.append(sentinel);

  // ---------- letter rail ----------
  const chars = ALPHABET.filter((c) => state.archive.letters.some((l) => l.ch === c));
  const count = h('span', { class: 'label w-count' });
  let chosen = null;
  const rail = h('div', { class: 'w-letters', role: 'group', 'aria-label': 'Show photos holding a letter' },
    ...chars.map((c) => {
      const best = state.archive.letters.filter((l) => l.ch === c && !l.lc && !WEAK.has(l.id)).sort((a, b) => b.h - a.h)[0]
        || state.archive.letters.find((l) => l.ch === c);
      return h('button', { type: 'button', class: 'w-ch', 'aria-pressed': 'false', 'aria-label': `Photos with ${c}`, dataset: { ch: c }, onclick: () => choose(chosen === c ? null : c) },
        glyph(best, { eager: true }));
    }));
  const bar = h('nav', { class: 'w-bar', 'aria-label': 'Letter filter' },
    h('button', { type: 'button', class: 'w-all label', onclick: () => choose(null) }, 'All'), rail, count);
  root.append(field, bar);
  new IntersectionObserver(([e]) => bar.classList.toggle('away', !e.isIntersecting), { rootMargin: '0px 0px -30% 0px' }).observe(field);

  const holders = new Map();   // ch -> Set(src)
  for (const l of state.archive.letters) { if (!holders.has(l.ch)) holders.set(l.ch, new Set()); holders.get(l.ch).add(l.src); }

  function choose(c) {
    chosen = c;
    for (const b of rail.children) b.setAttribute('aria-pressed', String(b.dataset.ch === c));
    const set = c ? holders.get(c) : null;
    field.classList.toggle('filtering', !!c);
    for (const t of wall.querySelectorAll('.w-tile')) t.classList.toggle('hit', !!set && set.has(t.dataset.src));
    count.textContent = c ? `${c} · ${set.size} photos` : `${measured.length} photos`;
  }
  choose(ch && holders.has(ch) ? ch : null);

  // ---------- masonry: bleeding columns, filled shortest-first, endless ----------
  // Tiles are placed absolutely so a featured photo can take two columns side by side.
  let colH = [], colW = 0, pass = 0, n = 0, m = 0;
  const G = () => (innerWidth < 720 ? 4 : 6);
  function build() {
    const vw = innerWidth;
    colW = vw < 720 ? 140 : vw < 1200 ? 190 : 214;
    m = Math.ceil(vw / (colW + G())) + 1;
    const W = m * (colW + G()) - G();
    wall.style.width = `${W}px`;
    wall.style.left = `${(vw - W) / 2}px`;
    const rand = seeded('wall');
    colH = Array.from({ length: m }, () => -Math.round(rand() * colW * 0.7));   // ragged top: the wall starts above the screen
    wall.replaceChildren();
    pass = 0; n = 0;
    addPass(); addPass();
  }
  function put(t, k, span, hh) {
    const top = Math.max(...colH.slice(k, k + span));
    t.style.left = `${k * (colW + G())}px`;
    t.style.top = `${top}px`;
    t.style.width = `${span * colW + (span - 1) * G()}px`;
    for (let i = k; i < k + span; i++) colH[i] = top + hh + G();
    wall.style.height = `${Math.max(...colH)}px`;
  }
  function addPass() {
    const rand = seeded(`pass${pass}`);
    const order = measured.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (const mm of order) {
      const t = tile(mm, n++);
      if (pass > 0) { t.tabIndex = -1; t.setAttribute('aria-hidden', 'true'); }   // repeats: one tab stop per photo
      if (chosen) t.classList.toggle('hit', holders.get(chosen).has(mm.s.id));
      const span = mm.s.featured && m >= 3 ? 2 : 1;
      if (span === 2) t.classList.add('featured');
      let k = 0, best = Infinity;
      for (let i = 0; i + span <= m; i++) { const top = Math.max(...colH.slice(i, i + span)); if (top < best) { best = top; k = i; } }
      const w = span * colW + (span - 1) * G();
      put(t, k, span, w * (mm.h / mm.w));
      wall.append(t);
    }
    pass++;
    // the last round ends on one straight line: the taller columns are cut there, like the bleed at the sides
    if (pass >= 3) { wall.style.height = `${Math.min(...colH) - G()}px`; wall.style.overflow = 'hidden'; }
  }
  build();
  // three rounds, then it ends: the form to send a find is below
  new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && pass < 3) addPass(); }, { rootMargin: '1200px 0px' }).observe(sentinel);
  let rw = innerWidth;
  const onResize = () => { if (!root.isConnected) { removeEventListener('resize', onResize); return; } if (Math.abs(innerWidth - rw) > 40) { rw = innerWidth; build(); } };
  addEventListener('resize', onResize);

  // Touch: the first tap shows the plate (the sign's letters), the second opens the source.
  let pt = 'mouse';
  field.addEventListener('pointerdown', (e) => { pt = e.pointerType; });
  field.addEventListener('click', (e) => {
    const t = e.target.closest('.w-tile');
    if (!t || pt === 'mouse') return;
    if (!t.classList.contains('open')) {
      e.preventDefault();
      field.querySelector('.w-tile.open')?.classList.remove('open');
      t.classList.add('open');
    }
  });
}
