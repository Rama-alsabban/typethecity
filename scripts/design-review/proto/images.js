// PROTOTYPE A: the Archive as a wall. Every photo at its own proportions (the crop of its sign),
// in a dense masonry that bleeds off every edge and keeps going as you scroll.
// Duotone ink→paper by default; full colour on hover; on hover a blue plate rises with the sign's
// own letters in paper. A blue letter rail at the bottom answers "where is every A?".
import { state, loadArchive, lettersOf, ALPHABET } from '/js/store.js';
import { h, glyph, photoUrl, seeded, metrics } from '/js/ui.js';
import { WEAK } from '/js/weak.js';

const main = document.getElementById('main');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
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
    img.src = photoUrl(thumbKey(s));
  });
}

// The sign's first words, from its reading order (seq), as letters; at most `max`.
function firstLetters(s, max = 9) {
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
    class: 'w-tile', href: `/#/archive/${encodeURIComponent(s.id)}`,
    'aria-label': `N° ${s.n} ${s.title}${place ? `, ${place}` : ''}, ${n} letters`,
    dataset: { src: s.id }, style: { aspectRatio: `${m.w} / ${m.h}`, '--i': i % 24 },
  },
  h('img', { class: 'w-full', src: m.src, alt: '', decoding: 'async', draggable: 'false' }),
  h('img', { class: 'w-duo', src: m.src, alt: '', decoding: 'async', draggable: 'false' }),
  h('span', { class: 'w-plate', 'aria-hidden': 'true' }, word,
    h('span', { class: 'w-cap label' }, h('b', {}, `N° ${s.n}`), h('span', {}, place || s.title), h('span', {}, `${n}`))));
  return a;
}

async function start() {
  main.append(h('p', { class: 'label w-loading' }, 'Loading the wall…'));
  await loadArchive();
  const sources = state.archive.sources.filter((s) => s.photo);
  const measured = (await Promise.all(sources.map(measure))).filter(Boolean);
  main.replaceChildren();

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
  main.append(field, bar);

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
  choose(null);

  // ---------- masonry: bleeding columns, filled shortest-first, endless ----------
  let cols = [], colH = [], colW = 0, pass = 0, n = 0;
  const G = () => (innerWidth < 720 ? 4 : 6);
  function build() {
    const vw = innerWidth;
    colW = vw < 720 ? 140 : vw < 1200 ? 190 : 214;
    const m = Math.ceil(vw / (colW + G())) + 1;
    const W = m * (colW + G()) - G();
    wall.style.width = `${W}px`;
    wall.style.left = `${(vw - W) / 2}px`;
    wall.style.gap = `${G()}px`;
    const rand = seeded('wall');
    cols = []; colH = [];
    wall.replaceChildren();
    for (let i = 0; i < m; i++) {
      const c = h('div', { class: 'w-col', style: { gap: `${G()}px`, width: `${colW}px` } });
      const lift = Math.round(rand() * colW * 0.7);   // ragged top: the wall starts above the screen
      c.style.marginTop = `-${lift}px`;
      cols.push(c); colH.push(-lift); wall.append(c);
    }
    pass = 0; n = 0;
    addPass(); addPass();
  }
  function addPass() {
    const rand = seeded(`pass${pass}`);
    const order = measured.map((m) => [rand(), m]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (const m of order) {
      let k = 0;
      for (let i = 1; i < cols.length; i++) if (colH[i] < colH[k]) k = i;
      const t = tile(m, n++);
      if (pass > 0) { t.tabIndex = -1; t.setAttribute('aria-hidden', 'true'); }   // repeats: one tab stop per photo
      if (chosen) t.classList.toggle('hit', holders.get(chosen).has(m.s.id));
      cols[k].append(t);
      colH[k] += colW * (m.h / m.w) + G();
    }
    pass++;
  }
  build();
  new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && pass < 12) addPass(); }, { rootMargin: '1200px 0px' }).observe(sentinel);
  let rw = innerWidth;
  addEventListener('resize', () => { if (Math.abs(innerWidth - rw) > 40) { rw = innerWidth; build(); } });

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
  void reduce;
}

start().catch((err) => { main.replaceChildren(h('p', { class: 'label pad' }, String(err.message || err))); });
