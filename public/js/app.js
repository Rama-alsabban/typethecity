// Router: hash routes, each mode loaded on demand, swapped with the View Transitions API.
import { loadArchive, state, token } from './store.js';
import { h, toast } from './ui.js';
import { carryOut, carryIn, clear, reduced } from './motion.js';
import { railFor, railPos } from './rail.js';
import { mountMark } from './mark.js';

const routes = {
  '': () => import('./views/home.js'),
  archive: () => import('./views/archive.js'),
  map: () => import('./views/map.js'),
  make: () => import('./views/compose.js'),
  workshop: () => import('./views/workshop.js'),
};

const main = document.getElementById('main');
let cleanup = null;
let current = null;
let navToken = 0;

// Create, Experiment and Generate became one page, Make: old links still land there.
const MOVED = { postcard: 'make', create: 'make', experiment: 'make', generate: 'make', discover: 'archive?view=list', objects: 'archive' };

function parse() {
  // Objects is retired (its sub-paths drop); Discover is the Archive's list view.
  const old = location.hash.match(/^#\/?(postcard|create|experiment|generate|discover|objects)\b(.*)$/);
  if (old) history.replaceState(null, '', `#/${MOVED[old[1]]}${/discover|objects/.test(old[1]) ? '' : old[2]}`);
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [path, query = ''] = raw.split('?');
  const [name = '', ...rest] = path.split('/').filter(Boolean);
  return { name: name in routes ? name : null, rest, query: new URLSearchParams(query) };
}

async function navigate() {
  const route = parse();
  const my = ++navToken;
  if (route.name === null) { location.replace('#/'); return; }

  // Same view, only a sub-path changed (e.g. archive/<source>): let the view handle it.
  if (current && current.name === route.name && current.mod.update) {
    current.mod.update(route);
    return;
  }

  let mod;
  try {
    mod = await routes[route.name]();
  } catch (err) {
    console.error(err);
    toast('This mode failed to load. Reload the page', { alert: true });
    return;
  }
  if (my !== navToken) return;

  const swap = () => {
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
    cleanup = null;
    main.replaceChildren();
    document.body.className = route.name || 'home';
    // The modes live in the tag rail at the foot; the Workshop is only listed once signed in (or when open).
    railFor(route.name);
    railPos('');
    document.querySelector('.bar-where').textContent = route.name || '';
    document.title = route.name ? `${route.name[0].toUpperCase()}${route.name.slice(1)} · Type the City` : 'Type the City';
    // first: this is the page the site was opened on (the homepage plays its opening then)
    cleanup = mod.mount(main, { ...route, first: !current }) || null;
    current = { name: route.name, mod };
  };

  const top = () => { if (current && route.name !== 'archive') scrollTo(0, 0); };
  if (document.startViewTransition && !reduced() && current) {
    // The letters you clicked are named before the old page is captured; after the new
    // page mounts (the Archive scrolls to its source while mounting) the same
    // letters take the names, so they travel instead of fading.
    // A transition the browser skips (tab hidden, another one started) still swaps the
    // page through the callback; only the animation is dropped, so that is not an error.
    // the wipe follows the nav: up when going on (Archive → Map → Make), down when going back
    const ORDER = ['', 'archive', 'map', 'make', 'workshop'];
    document.documentElement.dataset.vt = ORDER.indexOf(route.name) < ORDER.indexOf(current.name) ? 'back' : 'on';
    const ids = carryOut();
    const vt = document.startViewTransition(() => {
      clear();
      top();
      swap();
      // No waiting for a frame here: rendering is paused until this callback returns.
      if (ids.length) carryIn(main, ids);
    });
    vt.ready.catch(() => {});
    vt.finished.catch(() => {}).finally(() => { clear(); delete document.documentElement.dataset.vt; });
  } else {
    swap();
    top();
  }
}

async function start() {
  main.append(h('p', { class: 'loading label' }, 'Loading the archive…'));
  try {
    await loadArchive();
  } catch (err) {
    console.error(err);
    main.replaceChildren(h('div', { class: 'pad label' },
      h('p', {}, 'The archive could not be loaded.'),
      h('button', { type: 'button', onclick: () => location.reload() }, 'Retry')));
    return;
  }
  mountMark();
  addEventListener('hashchange', navigate);
  await navigate();
}

// Refresh the archive when the tab comes back, so new letters appear.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.loaded) loadArchive().catch(() => {});
});

start();
