// Motion tokens and the carried letter.
// One set of timings for the whole site (mirrored as CSS variables in lab.css), and the
// shared-element move: the letters you click travel to the same letters on the next page.

export const EASE = {
  out: 'cubic-bezier(.16, 1, .3, 1)',    // arrive: fast start, long settle
  in: 'cubic-bezier(.5, 0, .9, .5)',     // leave: slow start, quick exit
  soft: 'cubic-bezier(.2, .7, .2, 1)',   // hover and small answers
  move: 'cubic-bezier(.7, 0, .2, 1)',    // travel: quick off the mark, hard settle
  throw: 'cubic-bezier(.55, 0, 1, .45)', // exits: accelerating
};
export const DUR = { quick: 160, base: 260, slow: 420, stagger: 30, throw: 380, move: 560, land: 720 };   // stagger: between letters in a row

const reduceQ = matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => reduceQ.matches;

// The link or button a navigation came from (pointer or keyboard), if recent.
let host = null;
let at = 0;
const remember = (e) => {
  const t = e.target.closest?.('a[href^="#/"], button');
  if (t) { host = t; at = performance.now(); }
};
document.addEventListener('pointerdown', remember, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') remember(e); }, true);

const MAX = 12;
let named = [];

// Before the old page is captured: name the clicked letters.
export function carryOut() {
  clear();
  if (!host || !host.isConnected || performance.now() - at > 1500) return [];
  const gs = [...host.querySelectorAll('.glyph[data-id]')];
  if (host.matches('.glyph[data-id]')) gs.unshift(host);
  const ids = [];
  for (const g of gs.slice(0, MAX)) {
    if (ids.includes(g.dataset.id) || !onScreen(g)) continue;
    name(g, `carry-${ids.length}`);
    ids.push(g.dataset.id);
  }
  host = null;
  return ids;
}

// After the new page is mounted and scrolled: give the same names to the same letters.
export function carryIn(root, ids) {
  ids.forEach((id, i) => {
    // An open entry sits on top, so its large letter is the one to land on.
    const all = [...document.querySelectorAll(`.glyph[data-id="${CSS.escape(id)}"]`)].filter((g) => root.contains(g) || g.closest('dialog[open]'));
    const g = all.find((x) => x.closest('dialog[open]') && onScreen(x)) || all.find(onScreen);
    if (g) name(g, `carry-${i}`);
  });
}

export function clear() {
  for (const g of named) { g.style.viewTransitionName = ''; g.style.viewTransitionClass = ''; }
  named = [];
}

function name(g, n) {
  g.style.viewTransitionName = n;
  g.style.viewTransitionClass = 'carry';
  named.push(g);
}
function onScreen(el) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
}
