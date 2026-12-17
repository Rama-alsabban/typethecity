// About: a sticker pressed onto the page when asked for (the About tag in the rail, or on the drum's
// panel). Blue, square, upright; the name set in archive capitals in paper, then a few short
// lines on what the site is. Only what is true of the site; closes on ×, Esc or a click elsewhere.
import { state, lettersOf } from './store.js';
import { h, glyph, metrics, seeded } from './ui.js';
import { WEAK } from './weak.js';
import { reduced } from './motion.js';

let open = null;

// the name in archive capitals, one version per character (a missing one stays a gap)
function nameInLetters(text, cap) {
  const rand = seeded('about');
  const pool = new Map();
  for (const l of state.archive.letters) {
    if (l.lc || WEAK.has(l.id) || l.h < 40) continue;
    const r = l.w / l.h;
    if (r < 0.32 || r > 1.25) continue;
    if (!pool.has(l.ch)) pool.set(l.ch, []);
    pool.get(l.ch).push(l);
  }
  // each word stays whole on its line
  return text.split(' ').map((w) => h('span', { class: 'ab-word' }, ...[...w].map((c) => {
    const vs = pool.get(c);
    if (!vs) return h('span', { class: 'ab-gap', style: { width: `${cap * 0.5}px`, height: `${cap}px` } });
    const g = glyph(vs[Math.floor(rand() * vs.length)], { eager: true, tint: 'paper' });
    g.style.height = `${metrics(vs[0], cap).hh}px`;
    return g;
  })));
}

export function toggleAbout(from) {
  if (open) { close(); return; }
  const { sources, letters } = state.archive;
  const photos = sources.filter((s) => lettersOf(s.id).length).length;
  const x = h('button', { type: 'button', class: 'ab-x', 'aria-label': 'Close' }, '×');
  const el = h('aside', { class: 'ab', role: 'dialog', 'aria-label': 'About Type the City', tabindex: '-1' },
    h('div', { class: 'ab-name', 'aria-hidden': 'true' }, ...nameInLetters('TYPE THE CITY', innerWidth < 420 ? 26 : 30)),
    h('p', { class: 'ab-lede' }, 'Letters cut from photographs of Barcelona’s streets.'),
    h('p', {}, 'Every letter is traced from a real sign: never drawn, never a font. A letter not yet found stays a gap.'),
    h('dl', { class: 'ab-dl' },
      h('dt', {}, 'Archive'), h('dd', {}, 'every photo and the letters cut from it'),
      h('dt', {}, 'Map'), h('dd', {}, 'where each one was found'),
      h('dt', {}, 'Make'), h('dd', {}, 'set your own words with them')),
    h('p', { class: 'ab-foot' }, `${photos} photos · ${letters.length} letters · send a find at the foot of the Archive`),
    x);
  document.body.append(el);
  open = { el, from };
  from?.setAttribute('aria-expanded', 'true');
  from?.classList.add('on');
  if (!reduced()) el.animate([
    { transform: 'translateY(24px) scale(.9)', opacity: 0 },
    { transform: 'translateY(-3px) scale(1.01)', opacity: 1, offset: 0.7 },
    { transform: 'none', opacity: 1 },
  ], { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1)' });
  el.focus({ preventScroll: true });
  x.addEventListener('click', close);
  setTimeout(() => { addEventListener('pointerdown', outside, true); addEventListener('keydown', onKey); addEventListener('hashchange', close); }, 0);
}

function outside(e) { if (open && !open.el.contains(e.target) && !open.from?.contains(e.target)) close(); }
function onKey(e) { if (e.key === 'Escape') { const f = open?.from; close(); f?.focus(); } }
function close() {
  if (!open) return;
  const { el, from } = open;
  open = null;
  removeEventListener('pointerdown', outside, true); removeEventListener('keydown', onKey); removeEventListener('hashchange', close);
  from?.setAttribute('aria-expanded', 'false');
  from?.classList.remove('on');
  if (reduced()) { el.remove(); return; }
  el.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(.95)', opacity: 0 }], { duration: 200, easing: 'ease-in' }).finished.then(() => el.remove(), () => el.remove());
}

// the tag that opens it
export const aboutTag = (cls = 'tag') => {
  const b = h('button', { type: 'button', class: cls, 'aria-expanded': 'false', 'aria-haspopup': 'dialog' }, 'About');
  b.addEventListener('click', () => toggleAbout(b));
  return b;
};
