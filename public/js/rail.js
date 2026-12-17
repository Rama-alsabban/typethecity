// The tag rail: one bar of small square tags at the foot of every page. Three groups, one per mode
// (Archive, Map, Make); the current mode's group opens with its own tags, which the view fills in.
// The current mode's head is blue; its tags sit on the page's accent field.
import { h } from './ui.js';
import { token } from './store.js';
import { aboutTag } from './about.js';

const MODES = [['archive', 'Archive'], ['map', 'Map'], ['make', 'Make'], ['workshop', 'Workshop']];
const rail = () => document.querySelector('.rail');

// Rebuild the groups for a route; the current group's tags start empty.
export function railFor(name) {
  const el = rail();
  if (!el) return;
  const groups = MODES.filter(([m]) => m !== 'workshop' || token.get() || name === 'workshop').map(([m, label]) => {
    const on = m === name;
    return h('div', { class: `rail-grp${on ? ' on' : ''}${m === 'workshop' ? ' quiet' : ''}`, dataset: { mode: m } },
      h('a', { class: 'tag rail-head', href: `#/${m}`, 'aria-current': on ? 'page' : null }, label),
      h('span', { class: 'rail-ctx' }));
  });
  el.replaceChildren(...groups, h('span', { class: 'rail-pos label' }), aboutTag('tag rail-about'));
}

// A tag: a link, or plain text when it has no href. `on` marks the one you are at.
export const tag = (text, href, { on = false, label } = {}) => href
  ? h('a', { class: `tag${on ? ' on' : ''}`, href, 'aria-current': on ? 'page' : null, 'aria-label': label || null }, text)
  : h('span', { class: `tag${on ? ' on' : ''}` }, text);

// The current mode's own tags, and the place on the right ("11 / 123").
export function railTags(...nodes) {
  rail()?.querySelector('.rail-grp.on .rail-ctx')?.replaceChildren(...nodes.flat().filter(Boolean));
}
export function railPos(text = '') {
  const p = rail()?.querySelector('.rail-pos');
  if (p) p.textContent = text;
}

// how tall the rail is, for views that fill the page
export const railHeight = () => rail()?.offsetHeight || 0;
