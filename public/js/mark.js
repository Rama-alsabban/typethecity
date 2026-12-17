// The mark, top left: TYPE THE CITY set in letters cut from the archive. The name stays put; each
// letter, on its own slow clock, turns into another version of itself (another sign's T, another E).
// Every letter sits in a slot of the same width on one baseline, so the name never shifts.
// Reduced motion: the letters hold still.
import { state } from './store.js';
import { h, letterUrl } from './ui.js';
import { reduced } from './motion.js';
import { WEAK } from './weak.js';

const NAME = 'TYPE THE CITY';

// clear capitals only: no weak cuts, big enough to read small, not too narrow or too wide
function versions(ch) {
  return state.archive.letters.filter((l) => l.ch === ch && !l.lc && !WEAK.has(l.id) && l.h >= 40 && l.w / l.h > 0.32 && l.w / l.h < 1.25);
}

export function mountMark() {
  const a = document.querySelector('.bar .mark');
  if (!a || a.dataset.live) return;
  const slots = [];
  const word = h('span', { class: 'mark-word', 'aria-hidden': 'true' });
  for (const ch of NAME) {
    if (ch === ' ') { word.append(h('span', { class: 'mark-sp' })); continue; }
    const pool = versions(ch);
    if (!pool.length) { word.append(h('span', { class: 'mark-txt' }, ch)); continue; }   // never invented: the plain letter
    const g = h('span', { class: 'mark-g' });
    const slot = h('span', { class: 'mark-slot' }, g);
    word.append(slot);
    slots.push({ g, pool, at: Math.floor(Math.random() * pool.length) });
  }
  if (!slots.length) return;
  a.dataset.live = '1';
  a.replaceChildren(word, h('span', { class: 'sr-only' }, 'Type the City'));
  const show = (s) => s.g.style.setProperty('--m', `url("${letterUrl(s.pool[s.at].id, s.pool[s.at].v)}")`);
  slots.forEach(show);
  if (reduced()) return;

  // each letter waits its own while, a few seconds, then fades to its next version and back up
  const next = (s) => {
    if (s.pool.length < 2) return;
    const wait = 2600 + Math.random() * 4200;
    s.t = setTimeout(() => {
      if (document.hidden || !a.isConnected) { next(s); return; }
      let j = Math.floor(Math.random() * (s.pool.length - 1));
      if (j >= s.at) j++;
      const l = s.pool[j];
      const img = new Image();   // load it first, so the slot never stands empty
      img.onload = img.onerror = () => {
        s.g.classList.add('out');
        setTimeout(() => { s.at = j; show(s); s.g.classList.remove('out'); next(s); }, 180);
      };
      img.src = letterUrl(l.id, l.v);
    }, wait);
  };
  slots.forEach((s, i) => setTimeout(() => next(s), i * 380 + Math.random() * 900));
}
