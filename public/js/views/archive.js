// Archive: an index of every character, a specimen per character,
// and one editorial spread per source with its letters beside the photo.
import { state, lettersOf, missingLetters, addToBench, subscribe, loadArchive, token, ALPHABET } from '../store.js';
import { h, glyph, letterButton, describe, photoUrl, seeded, toast, api, plural, metrics } from '../ui.js';
import { reduced, carryOut, carryIn, clear } from '../motion.js';
import { buildDrum } from '../drum.js';
import { buildWall } from '../wall.js';
import { buildExplore } from '../explore.js';
import { WEAK } from '../weak.js';
import { tag, railTags, railPos } from '../rail.js';

const EXTRA = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Ñ', 'Ç', 'À', 'Á', 'È', 'É', 'Í', 'Ï', 'Ò', 'Ó', 'Ú', 'Ü', '✿'];
let view = null; // the mounted view, so update() can reach it

export function mount(main, route) {
  const root = h('div', { class: 'archive' });
  const dialog = buildDialog();
  main.append(root, dialog.el);
  let currentCh = null;
  let currentView = null;
  let currentSrc = null;   // a photo's own page: #/archive/<source>
  let currentSpec = null;  // every version of one character: #/archive?spec=A
  let listCtl = null;      // the list view's photo field, which holds one photo at a time
  let ringTok = 0;         // the latest ring change, so quick clicks don't stack

  function counts() {
    const c = new Map();
    for (const l of state.archive.letters) c.set(l.ch, (c.get(l.ch) || 0) + 1);
    return c;
  }

  // Sticky character index: the archive's table of contents.
  function index(c) {
    const chars = [...ALPHABET, ...EXTRA.filter((x) => c.has(x))];
    return h('nav', { class: 'char-index', 'aria-label': 'Characters' },
      h('a', { href: '#/archive', class: `ci-all${currentCh ? '' : ' on'}`, 'aria-current': currentCh ? null : 'page' }, 'All'),
      ...chars.map((ch) => (c.has(ch)
        ? h('a', { href: `#/archive?ch=${encodeURIComponent(ch)}`, class: ch === currentCh ? 'on' : '', 'aria-current': ch === currentCh ? 'page' : null, title: plural(c.get(ch), 'version') }, ch)
        : h('span', { class: 'gap', title: `No ${ch} in the archive yet`, 'aria-label': `No ${ch} yet` }, ch))));
  }

  function render(r = route) {
    currentCh = r.query.get('ch');
    currentView = r.query.get('view') === 'list' ? 'list' : 'sheet';
    currentSrc = r.rest[0] || null;
    currentSpec = r.query.get('spec');
    const { letters, sources, uncut } = state.archive;
    const c = counts();
    const missing = missingLetters();
    const head = h('header', { class: 'arch-head' },
      h('div', { class: 'count label' }, `Archive · ${plural(letters.length, 'letter')} · ${plural(sources.length, 'source')}`),
      h('div', { class: 'missing label' }, missing.length ? ['Not yet collected ', h('b', {}, missing.join(' '))] : 'Every letter A–Z collected'));
    // the Archive's own tags, in the rail at the foot
    document.body.classList.remove('src-page');
    railTags(tag('Drum', '#/archive', { on: currentView === 'sheet' && !currentCh && !currentSrc && !currentSpec }),
      tag('List', '#/archive?view=list', { on: currentView === 'list' }));
    railPos(`${letters.length} letters · ${sources.length} photos`);

    // List: the neighbourhood sheet (every photo with one of its letters), then the form to send a find
    if (currentView === 'list') {
      const box = h('div', { class: 'arch-list disc' });
      listCtl = sources.length ? buildExplore({ near: r.query.get('near') }) : null;
      root.replaceChildren(head, ...(listCtl ? [listCtl.el] : []), uncutStrip(uncut), box);
      import('./discover.js').then((m) => { if (box.isConnected) box.append(m.findForm()); });
      return;
    }

    if (currentSpec && c.has(currentSpec)) {
      root.replaceChildren(head, index(c), specimen(currentSpec));
      scrollTo(0, 0);
      return;
    }
    // A photo's own page: its spread, with the neighbours either side.
    const at = currentSrc ? sources.findIndex((x) => x.id === currentSrc) : -1;
    if (at >= 0) {
      root.replaceChildren(sourcePage(sources[at], at, sources));
      return;
    }
    const filtering = currentCh && c.has(currentCh);
    // at the foot, after the wall: the form to send a find (the same one as on the List)
    const sendBox = h('div', { class: 'arch-list disc arch-send' });
    root.replaceChildren(...[
      // the drum carries its own navigation; the head's counts stay in the rail and the letter index
      index(c),
      sources.length ? buildDrum({ ch: filtering ? currentCh : null }) : null,
      sources.length ? buildWall({ ch: filtering ? currentCh : null }) : null,
      filtering ? h('div', { class: 'filter-note label' },
        h('b', {}, `${currentCh} · ${plural(c.get(currentCh), 'version')}`), ' in blue · ',
        h('a', { href: `#/archive?spec=${encodeURIComponent(currentCh)}` }, `Every ${currentCh}, large →`), ' · ',
        h('a', { href: '#/archive' }, 'Clear')) : null,
      sources.length ? null : h('div', { class: 'pad label' }, h('p', {}, 'The archive is empty.'), token.get() ? h('a', { class: 'btn', href: '#/workshop' }, 'Cut the first letters') : null),
      sendBox,
    ].filter(Boolean));
    import('./discover.js').then((m) => { if (sendBox.isConnected) sendBox.append(m.findForm()); });
  }

  function uncutStrip(uncut) {
    return uncut.length ? h('section', { class: 'strip', 'aria-label': 'Photographed, not yet cut' },
      h('div', { class: 'label' }, `Photographed, not yet cut · ${uncut.length}`),
      h('div', { class: 'items' }, ...uncut.map((u) => h('figure', {},
        h('img', { src: photoUrl(u.photo), alt: u.title, loading: 'lazy', decoding: 'async' }),
        h('figcaption', {}, u.title,
          token.get() ? h('a', { href: `#/workshop?uncut=${encodeURIComponent(u.id)}`, class: 'blue' }, ' · Cut') : null))))) : '';
  }

  // Every version of one character, large, in archive order.
  function specimen(ch) {
    const ls = state.archive.letters.filter((l) => l.ch === ch);
    const up = ls.filter((l) => !l.lc);
    const low = ls.filter((l) => l.lc);
    const srcCount = new Set(ls.map((l) => l.src)).size;
    const row = (list, label) => list.length ? h('section', { class: 'spec-group' },
      h('div', { class: 'label muted' }, `${label} · ${list.length}`),
      h('div', { class: 'spec' }, ...list.map((l) => h('div', { class: 'spec-cell' },
        letterButton(l, {}, () => dialog.open(l)))))) : null;
    return h('div', { class: 'spec-view' },
      h('div', { class: 'spec-title' },
        h('span', { class: 'spec-big', 'aria-hidden': 'true' }, ...ls.slice(0, 5).map((l) => glyph(l, { eager: true }))),
        h('div', { class: 'label' }, `${ch} · ${plural(ls.length, 'version')} · from ${plural(srcCount, 'source')}`)),
      row(up, 'Uppercase'), row(low, 'Lowercase'));
  }

  function focus(r, first = false) {
    const [srcId] = r.rest;
    const letterId = r.query.get('letter');
    if (currentView === 'list' && listCtl && !first) { listCtl.near(r.query.get('near')); return; }
    if (srcId || r.query.get('spec') || (r.query.get('view') && !r.query.get('near'))) scrollTo(0, 0);
    void first;
    if (letterId && state.byId.has(letterId)) dialog.open(state.byId.get(letterId)); // the clicked letter lands in the entry
  }

  render(route);
  focus(route, true); // now, not next frame: a page transition captures the page as mount leaves it
  const unsub = subscribe((what) => { if (what === 'archive') render(route); });
  view = {
    update(r) {
      const changed = (r.query.get('ch') || null) !== currentCh
        || (r.query.get('view') === 'list' ? 'list' : 'sheet') !== currentView
        || (r.rest[0] || null) !== currentSrc
        || (r.query.get('spec') || null) !== currentSpec;
      const ringBefore = currentView === 'sheet' && !currentSrc && !currentSpec;
      route = r;
      if (!changed) { focus(r); return; }
      const go = () => { render(r); focus(r); };
      // the opening view to itself with another letter (the drum has no scatter: a view transition carries it)
      const ringAfter = r.query.get('view') !== 'list' && !r.rest[0] && !r.query.get('spec');
      const oldRing = root.querySelector('.cr');
      if (ringBefore && ringAfter && oldRing?.scatter && !reduced()) {
        const mine = ++ringTok;
        oldRing.scatter().then(() => {
          if (mine !== ringTok || !root.isConnected) return;
          const y = scrollY;
          go();
          scrollTo(0, y);
          root.querySelector('.cr')?.assemble?.();
        });
        return;
      }
      // Same page, new address: the letters you clicked travel, as they do between pages.
      if (document.startViewTransition && !reduced()) {
        const ids = carryOut();
        document.documentElement.dataset.vt = 'same';
        const vt = document.startViewTransition(() => { clear(); go(); if (ids.length) carryIn(root, ids); });
        vt.ready.catch(() => {}); vt.finished.catch(() => {}).finally(() => { clear(); delete document.documentElement.dataset.vt; });
      } else go();
    },
  };
  return () => { unsub(); dialog.el.close?.(); view = null; };
}

const TRACK = 0.06, SPACE = 0.42, GAP = 0.5;   // in caps

const tokOf = (l) => l.id.split('_')[0] + l.id.slice(l.id.lastIndexOf('_') + 1);

function spReadOrder(s, ls) {
  if (!s.seq) return null;
  const byTok = new Map(ls.map((l) => [tokOf(l), l]));
  const used = new Set();
  const lines = s.seq.split('/').map((line) => line.split(' ').map((w) => w.split('.').map((t) => {
    const l = t === '_' ? null : byTok.get(t) || null;
    if (l) used.add(l);
    return l;
  })));
  return used.size ? { lines, rest: ls.filter((l) => !used.has(l)) } : null;
}

// width of one line, in caps
const lineUnits = (ws) => ws.reduce((t, w, i) => t + (i ? SPACE : 0)
  + w.reduce((a, l) => a + (l ? metrics(l, 1).hh * (l.w / l.h) + TRACK : GAP + TRACK), 0), 0);

const go = (s, l) => () => { location.hash = `#/archive/${encodeURIComponent(s.id)}?letter=${encodeURIComponent(l.id)}`; };

// Lines of the sign, at a cap height in cqw (percent of the column's width).
function setLines(s, lines, cap) {
  return lines.map((ws) => h('div', { class: 'sp-line' }, ...ws.map((w) => h('span', { class: 'sp-word' }, ...w.map((l) => {
    if (!l) return h('span', { class: 'sp-gap', title: 'A letter of the sign not cut', style: { width: `${GAP * cap}cqw` } });
    const { hh, dy } = metrics(l, 1);
    const b = letterButton(l, { eager: true }, go(s, l));
    b.style.height = `${hh * cap}cqw`;
    b.style.marginBottom = `${-dy * cap}cqw`;
    b.style.marginRight = `${TRACK * cap}cqw`;
    return b;
  })))));
}

// The sign set in its own letters, line by line. At first only its opening lines show (about
// `limit` letters, at most two lines), all at one cap height that fits the width and `total` (in cqw).
function reading(s, ls, { max = 18, limit = 16, total = 30 } = {}) {
  const read = spReadOrder(s, ls);
  const box = h('div', { class: 'sp-lines', 'aria-label': `Letters from ${s.title}, as the sign reads` });
  const lines = read ? read.lines : [[ls.filter((l) => !WEAK.has(l.id)).slice(0, 12)]];
  let shown = lines;
  if (read) {
    shown = []; let n = 0;
    for (const ln of lines) { if (shown.length && (n >= limit || shown.length >= 2)) break; shown.push(ln); n += ln.flat().filter(Boolean).length; }
  }
  const fit = (set) => Math.min(max, total / set.length, 98 / Math.max(...set.map(lineUnits)));
  box.append(...setLines(s, shown, fit(shown)));
  if (shown.length < lines.length) {
    const more = h('button', { type: 'button', class: 'sp-more label', onclick: () => {
      box.replaceChildren(...setLines(s, lines, fit(lines)));
    } }, `+ ${lines.length - shown.length} more lines`);
    box.append(more);
  }
  return box;
}

// The sign's first word, small, set in its own letters: how a neighbour is named.
function nameplate(s, px) {
  const ls = lettersOf(s.id);
  const read = spReadOrder(s, ls);
  let word = read ? read.lines.flat().find((w) => w.filter(Boolean).length >= 2) || read.lines[0][0] : ls.slice(0, 5);
  word = word.slice(0, 9);
  return h('span', { class: 'sp-plate', 'aria-hidden': 'true' }, ...word.map((l) => {
    if (!l) return h('span', { class: 'sp-gap', style: { width: `${px * GAP}px` } });
    const g = glyph(l, { eager: true });
    const { hh, dy } = metrics(l, px);
    g.style.height = `${hh}px`; g.style.marginBottom = `${-dy}px`;
    return g;
  }));
}

// The sign as the sign reads, as plain text: letters, _ for a letter never cut, / between lines.
function readText(s, ls) {
  const read = spReadOrder(s, ls);
  if (!read) return null;
  return read.lines.map((ws) => ws.map((w) => w.map((l) => (l ? (l.lc ? l.ch.toLowerCase() : l.ch) : '_')).join('')).join(' ')).join(' / ');
}

const dot = (...kids) => h('li', {}, ...kids);
const day = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };

// A photo's own page, an exhibition entry on ink: the sign set large in its own letters across the
// top, then three columns between hairlines (the ledger and the set; the photo; captions and the way
// on). On a phone the columns become tabs. The rail at the foot steps between photos.
function sourcePage(s, at, sources) {
  const prev = sources[(at - 1 + sources.length) % sources.length];
  const next = sources[(at + 1) % sources.length];
  const ls = lettersOf(s.id);
  const place = s.place && s.place !== 'Barcelona' ? s.place : '';
  const order = [...ls].sort((a, b) => a.ch.localeCompare(b.ch) || a.lc - b.lc || a.id.localeCompare(b.id));
  const chars = new Set(ls.map((l) => l.ch)).size;
  const reads = readText(s, ls);
  const gaps = reads ? (reads.match(/_/g) || []).length : 0;
  const sameBarri = place ? sources.filter((x) => x !== s && x.place === s.place).slice(0, 6) : [];
  const href = (x) => `#/archive/${encodeURIComponent(x.id)}`;

  // the wordmark: the sign, as cut, full width; its first line docks under the bar
  const lines = reading(s, ls);
  const wm = h('header', { class: 'sp-wm' }, lines,
    h('div', { class: 'sp-no' }, h('span', { class: 'label' }, 'N°'), h('span', { class: 'sp-num' }, s.n)));

  // left: the ledger (facts run together, like a catalogue entry), then the set
  const ledger = h('div', { class: 'sp-ledger' },
    h('ul', { class: 'sp-dots label' }, dot(`N° ${s.n}`), dot(s.title), dot([place || 'Barcelona', s.district].filter(Boolean).join(', '))),
    h('p', { class: 'sp-dense label' },
      h('b', {}, 'Sign '), `${s.title}. `,
      h('b', {}, 'Kind '), `${s.kind || 'Street photograph'}. `,
      place ? [h('b', {}, 'Barri '), `${place}. `] : null,
      s.district ? [h('b', {}, 'District '), `${s.district}. `] : null,
      s.address ? [h('b', {}, 'Street '), `${s.address}. `] : null,
      s.material ? [h('b', {}, 'Material '), `${s.material}. `] : null,
      s.technique ? [h('b', {}, 'Lettering '), `${s.technique}. `] : null,
      h('b', {}, 'Cut '), `${plural(ls.length, 'letter')}, ${plural(chars, 'character')}`,
      gaps ? [', ', h('span', { class: 'sp-o' }, `${plural(gaps, 'gap')}`)] : null, '. ',
      reads ? [h('b', {}, 'Reads '), `${reads}. `] : null,
      s.at ? [h('b', {}, 'At '), `${s.at[0]} E ${s.at[1]} N, ±50 m. `] : h('span', {}, 'No place recorded. '),
      s.created ? [h('b', {}, 'Added '), `${day(s.created)}. `] : null,
      s.featured ? [h('b', {}, 'Featured'), '. '] : null,
      sameBarri.length ? [h('b', {}, 'Same barri '), ...sameBarri.flatMap((x, i) => [i ? ', ' : '', h('a', { href: href(x) }, `N° ${x.n} ${x.title}`)]), '.'] : null));
  const set = h('section', { class: 'sp-set', 'aria-label': 'Every letter cut from this sign' },
    h('div', { class: 'label sp-set-head' }, h('span', {}, 'The set'), h('span', {}, plural(ls.length, 'letter'))),
    h('div', { class: 'sp-set-row' }, ...order.map((l) => {
      const { hh, dy } = metrics(l, 40);
      const b = letterButton(l, { eager: true }, go(s, l));
      b.style.height = `${hh}px`; b.style.marginBottom = `${-dy}px`;
      return b;
    })));
  const about = s.about ? h('p', { class: 'sp-about' }, s.about) : null;
  const left = h('div', { class: 'sp-left' }, ledger, about, token.get() ? notesForm(s) : null, set);

  // centre: the photo, a plain rectangle in full colour
  const img = h('img', { src: photoUrl(s.hd || s.photo), alt: `${s.title}, ${s.kind || 'source photo'}`, decoding: 'async' });
  img.addEventListener('load', () => img.classList.add('in'), { once: true });
  if (img.complete) img.classList.add('in');
  const mid = h('figure', { class: 'sp-mid' }, img);

  // right: captions, what you can do with it, and the next sign named in its own letters
  const nb = (x, dir) => h('a', { class: `sp-nb ${dir}`, href: href(x) },
    h('span', { class: 'label' }, dir === 'prev' ? `← Previous · N° ${x.n}` : `Next · N° ${x.n} ${x.title} →`), nameplate(x, 34));
  const right = h('div', { class: 'sp-right' },
    h('ul', { class: 'sp-dots label' }, dot(s.title), dot(s.kind || 'Street photograph'), s.created ? dot(`Added ${day(s.created)}`) : null, dot('Full colour · as taken')),
    h('div', { class: 'sp-acts label' },
      h('a', { class: 'sp-act primary', href: `#/make?src=${encodeURIComponent(s.id)}` }, h('span', {}, 'Set these letters in Make'), h('span', {}, '→')),
      h('a', { class: 'sp-act', href: `#/archive?view=list&near=${encodeURIComponent(s.id)}` }, h('span', {}, 'Photos like it'), h('span', {}, '→')),
      h('a', { class: 'sp-act', href: '#/archive' }, h('span', {}, 'Back to the archive'), h('span', {}, '→'))),
    h('nav', { class: 'sp-next', 'aria-label': 'Neighbouring photos' }, nb(next, 'next'), nb(prev, 'prev')));

  // phone: one column at a time
  const cols = h('div', { class: 'sp-cols', dataset: { tab: 'photo' } }, left, mid, right);
  const tabs = h('div', { class: 'sp-tabs label', role: 'tablist', 'aria-label': 'Show' }, ...[['photo', 'Photo'], ['letters', 'Letters'], ['ledger', 'Ledger']].map(([k, t]) =>
    h('button', { type: 'button', role: 'tab', class: 'tag', 'aria-selected': String(k === 'photo'), onclick: (e) => {
      cols.dataset.tab = k;
      for (const b of tabs.children) b.setAttribute('aria-selected', String(b === e.currentTarget));
    } }, t)));

  const art = h('article', { class: `sp${s.featured ? ' sp-featured' : ''}`, 'aria-label': `N° ${s.n} ${s.title}` }, wm, tabs, cols);
  dock(art, lines, s);

  // the rail: step between photos; the arrow keys do the same
  document.body.classList.add('src-page');
  railTags(tag(`← ${prev.n}`, href(prev), { label: `Previous, N° ${prev.n} ${prev.title}` }),
    tag(`N° ${s.n} ${s.title}`, null, { on: true }),
    tag(`${next.n} →`, href(next), { label: `Next, N° ${next.n} ${next.title}` }),
    tag('Drum', '#/archive'), tag('List', '#/archive?view=list'));
  railPos(`${at + 1} / ${sources.length}`);
  const onKey = (e) => {
    if (!art.isConnected) { removeEventListener('keydown', onKey); return; }
    if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || document.querySelector('dialog[open]')) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowLeft') location.hash = href(prev);
    else if (e.key === 'ArrowRight') location.hash = href(next);
  };
  addEventListener('keydown', onKey);
  return art;
}

// Admin only (the workshop is unlocked): the hand-written notes, saved to the photo.
function notesForm(s) {
  const fields = [['about', 'About', 600, true], ['address', 'Street', 80], ['material', 'Material', 60], ['technique', 'Lettering', 60]];
  const inputs = {};
  const status = h('span', { class: 'label', role: 'status' });
  const f = h('form', { class: 'sp-notes label', onsubmit: async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(fields.map(([k]) => [k, inputs[k].value]));
    status.textContent = 'Saving…';
    try {
      await api(`sources/${encodeURIComponent(s.id)}`, { method: 'PATCH', admin: true, body });
      status.textContent = 'Saved';
      await loadArchive({ force: true });
    } catch (err) { status.textContent = err.message; }
  } },
  h('div', { class: 'sp-notes-head' }, 'Notes · admin'),
  ...fields.map(([k, label, max, long]) => {
    inputs[k] = h(long ? 'textarea' : 'input', { name: k, maxlength: String(max), rows: long ? '4' : null, value: long ? null : (s[k] || '') });
    if (long) inputs[k].value = s[k] || '';
    return h('label', {}, h('span', {}, label), inputs[k]);
  }),
  h('div', { class: 'sp-notes-foot' }, h('button', { type: 'submit', class: 'tag' }, 'Save'), status));
  return f;
}

// The sign's first line docks under the bar as you scroll: it shrinks evenly (never stretched) as
// it nears the bar, and where it meets it a strip takes over and holds it there, with the N°.
const DOCK_CAP = 30, DOCK_RUN = 240;   // the docked line's height; how far before the bar it starts to shrink
function dock(art, lines, s) {
  const first = lines.querySelector('.sp-line');
  if (!first) return;
  // copied when it docks, so the letters have loaded and been sized
  const fresh = () => { const c = first.cloneNode(true); c.inert = true; c.className = 'sp-line sp-dock-line'; c.style.cssText = ''; return c; };
  let copy = h('div', { class: 'sp-line sp-dock-line' });
  // the copy keeps its letters' sizes (set in container units) inside a box as wide as the original's column
  const box = h('div', { class: 'sp-dock-box' }, copy);
  const strip = h('div', { class: 'sp-dock', 'aria-hidden': 'true', hidden: true }, box, h('span', { class: 'label sp-dock-n' }, `N° ${s.n}`));
  const room = h('div', { class: 'sp-room', 'aria-hidden': 'true' });   // enough scroll for the line to reach the bar
  art.append(strip, room);
  // how far the line travels before it docks: from where it sits at the top of the page, at most DOCK_RUN
  let run = DOCK_RUN;
  const roomFor = () => {
    room.style.height = '0px';
    const t0 = first.style.transform; first.style.transform = '';
    run = Math.max(1, Math.min(DOCK_RUN, first.getBoundingClientRect().top + scrollY - document.querySelector('.bar').offsetHeight - 13));
    first.style.transform = t0;
    const bar = document.querySelector('.bar').getBoundingClientRect().bottom + 5 + 8;
    const need = first.getBoundingClientRect().top + scrollY - bar + 2;
    const max = document.documentElement.scrollHeight - innerHeight;
    room.style.height = `${Math.max(0, need - max)}px`;
  };
  let raf = 0;
  const tick = () => {
    raf = 0;
    if (!art.isConnected) { removeEventListener('scroll', on); removeEventListener('resize', on); return; }
    const bar = document.querySelector('.bar').getBoundingClientRect().bottom + 5;
    const y = bar + 8;                            // where the docked line's top sits
    const h0 = first.offsetHeight || 1;
    const k = Math.min(1, DOCK_CAP / h0);
    // where the line's top would be unscaled: its box, minus nothing (we scale from its top left)
    const top = first.getBoundingClientRect().top;
    const p = Math.min(1, Math.max(0, 1 - (top - y) / run));
    const docked = top <= y;
    if (docked && strip.hidden) { const c = fresh(); copy.replaceWith(c); copy = c; }
    strip.hidden = !docked;
    first.style.visibility = docked ? 'hidden' : '';
    first.style.transform = !reduced() && p > 0 && !docked ? `scale(${1 + (k - 1) * p})` : '';
    if (docked) {
      strip.style.top = `${bar}px`;
      const col = lines.getBoundingClientRect();
      box.style.left = `${col.left}px`;
      box.style.width = `${col.width}px`;
      copy.style.transform = `scale(${k})`;
    }
  };
  const on = (e) => { if (e?.type === 'resize') roomFor(); if (!raf) raf = requestAnimationFrame(tick); };
  addEventListener('scroll', on, { passive: true });
  addEventListener('resize', on, { passive: true });
  requestAnimationFrame(() => { roomFor(); tick(); });
}

export function update(route) { view?.update(route); }

function buildDialog() {
  const el = h('dialog', { class: 'entry', 'aria-label': 'Letter entry' });
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
  el.addEventListener('close', () => {
    if (location.hash.includes('letter=')) history.replaceState(null, '', location.hash.replace(/[?&]letter=[^&]*/, '').replace(/\?$/, ''));
  });

  function open(l) {
    const s = state.sourceById.get(l.src);
    const onBench = state.bench.includes(l.id);
    const sendBtn = h('button', { type: 'button', class: `primary${onBench ? ' on' : ''}`, 'aria-pressed': String(onBench), onclick: () => {
      if (addToBench(l.id)) toast(`${l.lc ? l.ch.toLowerCase() : l.ch} sent to the bench`);
      else toast('Already on the bench');
      sendBtn.classList.add('on'); sendBtn.setAttribute('aria-pressed', 'true'); sendBtn.textContent = 'On the bench';
    } }, onBench ? 'On the bench' : 'Send to bench');
    const isAdmin = Boolean(token.get());
    // Other versions of the same character: discovery inside the entry.
    const siblings = state.archive.letters.filter((x) => x.ch === l.ch && x.id !== l.id);
    const pickSib = seeded(l.id);
    const shown = siblings.length > 10 ? Array.from({ length: 10 }, () => siblings[Math.floor(pickSib() * siblings.length)]).filter((v, i, a) => a.indexOf(v) === i) : siblings;
    el.replaceChildren(...[h('div', { class: 'entry-grid' },
      h('div', { class: 'entry-letter', role: 'img', 'aria-label': describe(l) }, glyph(l, { eager: true })),
      h('div', { class: 'entry-info' },
        h('div', { class: 'label' }, `Entry · ${l.lc ? l.ch.toLowerCase() : l.ch}${l.lc ? ' (lowercase)' : ''}`),
        h('dl', { class: 'label' },
          h('dt', {}, 'Id'), h('dd', {}, l.id),
          h('dt', {}, 'Source'), h('dd', {}, s ? h('a', { href: `#/archive/${encodeURIComponent(s.id)}`, onclick: () => el.close() }, `N° ${s.n} ${s.title}`) : l.src),
          h('dt', {}, 'Kind'), h('dd', {}, s?.kind || '—'),
          h('dt', {}, 'Place'), h('dd', {}, s?.place || '—')),
        s?.photo ? h('img', { src: photoUrl(s.photo), alt: s.title, loading: 'lazy' }) : null,
        h('div', { class: 'row' },
          sendBtn,
          h('button', { type: 'button', onclick: () => el.close(), autofocus: true }, 'Close'),
          isAdmin ? h('button', { type: 'button', onclick: () => remove(l) }, 'Delete') : null))),
      shown.length ? h('div', { class: 'entry-sibs' },
        h('a', { class: 'label', href: `#/archive?spec=${encodeURIComponent(l.ch)}`, onclick: () => el.close() }, `All ${siblings.length + 1} ${l.ch} →`),
        h('div', { class: 'sibs' }, ...shown.map((x) => letterButton(x, { eager: true }, () => open(x))))) : null].filter(Boolean));
    if (!el.open) el.showModal();
  }

  async function remove(l) {
    if (!confirm(`Delete ${l.id} from the archive? This removes its vector file and cannot be undone.`)) return;
    try {
      await api(`letters/${encodeURIComponent(l.id)}`, { method: 'DELETE', admin: true });
      el.close();
      toast(`${l.id} deleted`);
      await loadArchive({ force: true });
    } catch (err) { toast(err.message, { alert: true }); }
  }

  return { el, open };
}
