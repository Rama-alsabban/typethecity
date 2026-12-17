// PROTOTYPE B: a source page as an editorial spread.
// Left: the photograph, full colour, a plain rectangle, held still while you read; under it the caption as a ruled table.
// Right: the sign re-set with its own cut letters, line by line as it reads, sized so the widest line fills the column.
// Below: the full set of letters A–Z (the sign's specimen), then the neighbours, each named by its own letters.
import { state, loadArchive, lettersOf } from '/js/store.js';
import { h, glyph, letterButton, photoUrl, metrics, plural } from '/js/ui.js';
import { WEAK } from '/js/weak.js';

const main = document.getElementById('main');
const TRACK = 0.06, SPACE = 0.42, GAP = 0.5;   // in caps

const tokOf = (l) => l.id.split('_')[0] + l.id.slice(l.id.lastIndexOf('_') + 1);

function readOrder(s, ls) {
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

const go = (s, l) => () => { location.href = `/#/archive/${encodeURIComponent(s.id)}?letter=${encodeURIComponent(l.id)}`; };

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

function reading(s, ls) {
  const read = readOrder(s, ls);
  const box = h('div', { class: 'sp-lines', 'aria-label': `Letters from ${s.title}, as the sign reads` });
  let lines = read ? read.lines : [[ls.filter((l) => !WEAK.has(l.id)).slice(0, 12)]];
  let shown = lines;
  if (read) {   // the first lines, up to about 28 letters; the rest on request
    shown = []; let n = 0;
    for (const ln of lines) { if (shown.length && n >= 28) break; shown.push(ln); n += ln.flat().filter(Boolean).length; }
  }
  const fit = (ls2, max) => Math.min(max, 98 / Math.max(...ls2.map(lineUnits)));
  box.append(...setLines(s, shown, fit(shown, 30)));
  if (shown.length < lines.length) {
    const more = h('button', { type: 'button', class: 'sp-more label', onclick: () => {
      box.replaceChildren(...setLines(s, lines, fit(lines, 30)));
    } }, `+ ${lines.length - shown.length} more lines`);
    box.append(more);
  }
  return box;
}

// The sign's first word, small, set in its own letters: how a neighbour is named.
function nameplate(s, px) {
  const ls = lettersOf(s.id);
  const read = readOrder(s, ls);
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

async function start() {
  await loadArchive();
  const id = new URLSearchParams(location.search).get('id') || 'barcelona';
  const sources = state.archive.sources;
  const at = Math.max(0, sources.findIndex((x) => x.id === id));
  const s = sources[at];
  const prev = sources[(at - 1 + sources.length) % sources.length];
  const next = sources[(at + 1) % sources.length];
  const ls = lettersOf(s.id);
  const place = s.place && s.place !== 'Barcelona' ? s.place : 'Barcelona';
  document.title = `N° ${s.n} ${s.title} (proto)`;

  const order = [...ls].sort((a, b) => a.ch.localeCompare(b.ch) || a.lc - b.lc || a.id.localeCompare(b.id));
  const chars = new Set(ls.map((l) => l.ch)).size;

  const caption = h('dl', { class: 'sp-cap label' },
    h('dt', {}, 'Sign'), h('dd', {}, s.title),
    h('dt', {}, 'Barri'), h('dd', {}, place),
    s.district ? [h('dt', {}, 'District'), h('dd', {}, s.district)] : null,
    h('dt', {}, 'Letters'), h('dd', {}, `${ls.length} cut · ${chars} characters`),
    h('dt', {}, 'Kind'), h('dd', {}, s.kind || 'Street photograph'));

  const link = (x, dir) => h('a', { class: `sp-nb ${dir}`, href: `/proto/source?id=${encodeURIComponent(x.id)}` },
    h('span', { class: 'label' }, dir === 'prev' ? `← N° ${x.n}` : `N° ${x.n} →`), nameplate(x, 44));

  main.append(h('article', { class: 'sp', 'aria-label': `N° ${s.n} ${s.title}` },
    h('div', { class: 'sp-top label' },
      h('a', { href: '/proto/images' }, '← Archive'),
      h('span', {}, `${at + 1} / ${sources.length}`)),
    h('div', { class: 'sp-spread' },
      h('figure', { class: 'sp-photo' },
        h('img', { src: photoUrl(s.photo), alt: `${s.title}, ${s.kind || 'source photo'}`, decoding: 'async' }),
        caption),
      h('div', { class: 'sp-read' },
        h('div', { class: 'sp-no' }, h('span', { class: 'label' }, 'N°'), h('span', { class: 'sp-num' }, s.n)),
        reading(s, ls),
        h('a', { class: 'sp-make label', href: `/#/make?src=${encodeURIComponent(s.id)}` }, h('span', {}, 'Set these letters in Make'), h('span', {}, '→')),
        h('section', { class: 'sp-set', 'aria-label': 'Every letter cut from this sign' },
      h('div', { class: 'label sp-set-head' }, h('span', {}, 'The set'), h('span', {}, plural(ls.length, 'letter'))),
      h('div', { class: 'sp-set-row' }, ...order.map((l) => {
        const { hh, dy } = metrics(l, 40);
        const b = letterButton(l, { eager: true }, go(s, l));
        b.style.height = `${hh}px`; b.style.marginBottom = `${-dy}px`;
        return b;
      }))))),
    h('nav', { class: 'sp-nav', 'aria-label': 'Neighbouring photos' }, link(prev, 'prev'), link(next, 'next'))));
}

start().catch((err) => { main.replaceChildren(h('p', { class: 'label pad' }, String(err.message || err))); });
