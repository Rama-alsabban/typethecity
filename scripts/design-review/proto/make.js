// PROTOTYPE C: Make as a press bed. Layout mock with the real stage renderer and real letters.
// The workspace is blue ground; the poster is the one paper object on it. Tools are a quiet typographic
// rail (no boxes); the type line under the stage is the typing affordance (the taxi-yellow caret is the
// one yellow thing); the bench is a strip of letters drifting along the bottom.
// Working here: typing (re-sets the poster from the type line), Return, Backspace, formats, selecting a
// letter (shows the selected panel). Sizes, + Face/Burst/Box, undo/redo, export are visual only.
// Nothing is saved: this page never writes tl.comp.
import { state, loadArchive, variantsFor, FORMATS } from '/js/store.js';
import { h, glyph, letterButton, seeded, toast } from '/js/ui.js';
import { renderItems, fitStage } from '/js/stage.js';
import { WEAK } from '/js/weak.js';

const main = document.getElementById('main');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

async function start() {
  await loadArchive();
  let format = 'poster';
  let size = 'M';
  let text = 'LLETRES\nDEL\nCARRER';
  let selected = null;
  const picks = new Map();   // position -> letter, so a letter keeps its cut while you type around it
  const comp = { items: [] };

  const pick = (ch, i) => {
    const key = `${i}:${ch}`;
    if (picks.has(key)) return picks.get(key);
    const vs = variantsFor(ch).filter((l) => !l.lc && !WEAK.has(l.id) && l.h >= 80);
    const all = vs.length ? vs : variantsFor(ch);
    const l = all.length ? all[Math.floor(seeded(key)() * all.length)] : null;
    picks.set(key, l);
    return l;
  };
  // the poster, set from the type line: centred lines, one size, the longest line fills 84%
  function layout() {
    const ratio = FORMATS[format].ratio;
    let i = 0;
    const lines = text.split('\n').map((ln) => [...ln].map((ch) => (ch === ' ' ? ' ' : pick(ch.toUpperCase(), i++))));
    const track = 0.06;
    const unit = (l) => (l === ' ' ? 0.42 : l ? l.w / l.h : 0.6) + track;
    const widest = Math.max(1, ...lines.map((ls) => ls.reduce((a, l) => a + unit(l), 0)));
    const usable = 0.84 * (1 - (FORMATS[format].receipt || 0));
    const s = Math.min(0.22, (usable * ratio) / widest, 0.8 / Math.max(1, lines.length * 1.08));
    let y = 0.5 - (lines.length * s * 1.08) / 2;
    comp.items = [];
    let n = 0;
    for (const ls of lines) {
      let x = 0.08;
      for (const l of ls) {
        const wF = (s * (l === ' ' ? 0.42 : l ? l.w / l.h : 0.6)) / ratio;
        if (l && l !== ' ') comp.items.push({ uid: `p${n++}`, letter: l.id, x: x + wF / 2, y: y + s / 2, s, r: 0, k: 0, c: 'ink' });
        x += wF + (s * track) / ratio;
      }
      y += s * 1.08;
    }
  }

  // ---------- stage ----------
  const layer = h('div', { class: 'layer', style: { position: 'absolute', inset: '0' } });
  const stage = h('div', { class: `stage ${format}`, tabindex: '0', 'aria-label': 'Poster' }, layer);
  const area = h('div', { class: 'mk-area' }, stage);
  const typed = h('span', { class: 'mk-typed' });
  const typeLine = h('label', { class: 'mk-type' },
    h('span', { class: 'mk-type-k label' }, 'Type'),
    h('span', { class: 'mk-type-text' }, typed, h('span', { class: 'mk-caret', 'aria-hidden': 'true' })),
    h('span', { class: 'mk-keys label' },
      h('button', { type: 'button', onclick: () => key('Enter') }, '↵ Line'),
      h('button', { type: 'button', onclick: () => key('Backspace'), 'aria-label': 'Delete last letter' }, '⌫')));
  const hidden = h('input', { class: 'type-input', 'aria-label': 'Type letters onto the poster', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false });
  typeLine.append(hidden);

  // ---------- rail ----------
  const opt = (label, on, fn, extra = {}) => h('button', { type: 'button', class: 'mk-opt', 'aria-pressed': String(on), onclick: fn, ...extra }, label);
  const fmtGroup = h('div', { class: 'mk-opts' });
  const sizeGroup = h('div', { class: 'mk-opts mk-sizes' });
  function drawRail() {
    fmtGroup.replaceChildren(...Object.entries({ postcard: 'Postal', ticket: 'Ticket', poster: 'Cartell' })
      .map(([k, lab]) => opt(lab, format === k, () => { format = k; selected = null; drawRail(); redraw(); })));
    sizeGroup.replaceChildren(...['S', 'M', 'L', 'XL'].map((k) => opt(k, size === k, () => { size = k; drawRail(); }, { dataset: { s: k } })));
  }
  const rail = h('nav', { class: 'mk-rail', 'aria-label': 'Tools' },
    h('div', { class: 'mk-group' }, h('span', { class: 'label mk-k' }, 'Format'), fmtGroup),
    h('div', { class: 'mk-group' }, h('span', { class: 'label mk-k' }, 'Size'), sizeGroup),
    h('div', { class: 'mk-group' }, h('span', { class: 'label mk-k' }, 'Add'),
      h('div', { class: 'mk-opts' }, ...['+ Face', '+ Burst', '+ Box'].map((t) => opt(t, false, () => toast(`${t.slice(2)}: as today`))))),
    h('div', { class: 'mk-group mk-edit' }, h('span', { class: 'label mk-k' }, 'Edit'),
      h('div', { class: 'mk-opts' }, opt('Undo', false, () => {}), opt('Redo', false, () => {}, { disabled: true }), opt('Clear', false, () => { text = ''; redraw(); }))));

  // ---------- side: export, or the selected letter ----------
  const side = h('aside', { class: 'mk-side', 'aria-label': 'Selected letter or export' });
  function drawSide() {
    const it = comp.items.find((i) => i.uid === selected);
    if (!it) {
      side.replaceChildren(
        h('div', { class: 'mk-k label' }, 'Export'),
        h('label', { class: 'mk-field' }, h('span', { class: 'label' }, 'Caption line'), h('input', { placeholder: 'Carrer de…', maxLength: 120 })),
        h('label', { class: 'mk-field' }, h('span', { class: 'label' }, 'Resolution'),
          h('select', {}, h('option', {}, 'Print · 300 dpi'), h('option', {}, 'Screen · 150 dpi'))),
        h('p', { class: 'label mk-dim' }, `${FORMATS[format].label} · ${FORMATS[format].px.join(' × ')} px · ${comp.items.length} letters`),
        h('button', { type: 'button', class: 'mk-export', onclick: () => toast('Export: as today') }, h('span', {}, 'Export PNG'), h('span', {}, '↓')));
      return;
    }
    const l = state.byId.get(it.letter);
    const sw = (c) => h('button', { type: 'button', class: `mk-sw sw-${c}`, 'aria-pressed': String(it.c === c), 'aria-label': c, onclick: () => { it.c = c; redraw(false); drawSide(); } });
    const range = (label, val) => h('label', { class: 'mk-field' }, h('span', { class: 'label' }, label), h('input', { type: 'range', min: 0, max: 100, value: val }));
    side.replaceChildren(
      h('div', { class: 'mk-k label' }, 'Selected'),
      h('div', { class: 'mk-sel' }, glyph(l, { eager: true, height: 120, tint: 'paper' }), h('span', { class: 'label' }, l.id)),
      range('Size', 50), range('Rotate', 50), range('Lean', 50),
      h('div', { class: 'mk-field' }, h('span', { class: 'label' }, 'Colour'), h('div', { class: 'mk-sws' }, sw('ink'), sw('blue'), sw('paper'))),
      h('div', { class: 'mk-field' }, h('span', { class: 'label' }, 'Layer'), h('div', { class: 'mk-opts mk-row' }, ...['Back', '↓', '↑', 'Front'].map((t) => opt(t, false, () => {})))),
      h('div', { class: 'mk-opts mk-row' }, ...['Duplicate', 'Repeat ×4', 'Reset', 'Delete'].map((t) => opt(t, false, () => {}))),
      h('button', { type: 'button', class: 'mk-done label', onclick: () => { selected = null; redraw(false); } }, 'Done · export →'));
  }

  // ---------- bench: a strip of letters drifting by ----------
  const bench = state.bench.map((id) => state.byId.get(id)).filter(Boolean);
  const rnd = seeded('bench');
  const pool = state.archive.letters.filter((l) => !WEAK.has(l.id) && l.h >= 90);
  const shown = bench.length >= 12 ? bench : Array.from({ length: 28 }, () => pool[Math.floor(rnd() * pool.length)]);
  const track = h('div', { class: 'mk-track' }, ...[0, 1].map((copy) => h('div', { class: 'mk-run', 'aria-hidden': copy ? 'true' : null },
    ...shown.map((l) => letterButton(l, { eager: true, tint: 'paper' }, () => toast('On the poster: as today'))))));
  const benchEl = h('section', { class: 'mk-bench', 'aria-label': 'Bench' },
    h('div', { class: 'mk-bench-k' }, h('span', { class: 'label' }, bench.length >= 12 ? `Bench · ${bench.length}` : 'Bench'), h('span', { class: 'label mk-dim' }, 'All →')),
    h('div', { class: 'mk-strip' }, track));

  const root = h('div', { class: 'mk' }, rail, h('section', { class: 'mk-bed' }, area, typeLine), side, benchEl);
  main.append(root);

  // ---------- behaviour ----------
  function redraw(relayout = true) {
    if (relayout) layout();
    fitStage(stage, area, format);
    renderItems(layer, comp.items, { selected });
    const t = text.replace(/\n/g, ' ↵ ');
    const keep = innerWidth < 720 ? 16 : 48;   // the end of what you typed stays in view
    typed.textContent = t.length > keep ? `…${t.slice(-keep)}` : t;
    drawSide();
  }
  function key(k) {
    if (k === 'Enter') text += '\n';
    else if (k === 'Backspace') text = text.slice(0, -1);
    else if (k.length === 1 && /[\p{L}\p{N} ]/u.test(k)) text += k.toUpperCase();
    else return false;
    selected = null; redraw();
    return true;
  }
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest('.mk-side')) return;
    if (e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;   // the button answers itself
    if (key(e.key)) e.preventDefault();
  });
  stage.addEventListener('click', (e) => {
    const el = e.target.closest('.item');
    selected = el ? el.dataset.uid : null;
    redraw(false);
  });
  typeLine.addEventListener('click', () => hidden.focus({ preventScroll: true }));
  new ResizeObserver(() => fitStage(stage, area, format)).observe(area);
  drawRail();
  redraw();
  root.classList.toggle('still', reduce.matches);
}

start().catch((err) => { main.replaceChildren(h('p', { class: 'label pad' }, String(err.message || err))); });
