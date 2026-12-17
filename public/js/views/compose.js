// Make: one composition, one stage. Type to set letters at the caret; click a letter to select it
// (handles, size, rotate, colour, layer); with nothing selected the side panel is the export.
import { state, variantsFor, saveComp, flushComp, subscribe, removeFromBench, FORMATS, COLOURS, BASE_COLOURS, seedComp } from '../store.js';
import { h, glyph, letterButton, toast } from '../ui.js';
import { design, designsFor, hasDesign, SCHEMES, creditColour, legible } from '../designs.js';
import { renderItems, fitStage, itemGeometry, aspectOf, newUid } from '../stage.js';
import { exportPng, ledger, receipt, RECEIPT_TYPE } from '../export.js';
import { getFace } from '../shapes.js';
import { BENDS, MAX_BENDS } from '../bends.js';

const SIZES = { S: 0.07, M: 0.12, L: 0.2, XL: 0.34 };
const HISTORY_MAX = 120;

// Typesetting found letters. Sizes are fractions of the line's cap height s.
const X_HEIGHT = 0.68;
const DESC = 0.28;
const XCH = new Set('ACEMNORSUVWXZ');   // lowercase that sits within the x-height
const DESCH = new Set('GJPQY');         // lowercase with a descender
const ROUND = new Set('OCGQSDU0689');
const DIAG = new Set('AVWYXKZ47');
function setting(l, s, base) {
  if (!l.lc) return { hgt: s, yc: base - s / 2 };
  if (XCH.has(l.ch)) return { hgt: s * X_HEIGHT, yc: base - (s * X_HEIGHT) / 2 };
  if (DESCH.has(l.ch)) { const hgt = s * (X_HEIGHT + DESC); return { hgt, yc: base - s * X_HEIGHT + hgt / 2 }; }
  return { hgt: s, yc: base - s / 2 };            // ascenders (b d f h k l t i)
}
// Traced boxes have no sidebearings: rounds and diagonals sit closer, stems get air.
function trackFor(ch, s) { return s * (0.07 - (ROUND.has(ch) ? 0.035 : 0) - (DIAG.has(ch) ? 0.045 : 0)); }

const round3 = (v) => Math.round(v * 1000) / 1000;

export function mount(main, route) {
  seedComp();
  const comp = state.comp;
  // a design made before the contrast check: letters that would vanish on their field are recoloured
  if (hasDesign(comp) && legible(comp.items, FORMATS[comp.format] || FORMATS.postcard)) saveComp();
  let selected = null;
  let benchView = 'bench';
  let benchCh = 'A';               // character shown when the bench lists All
  let typeSize = sessionStorage.getItem('tl.typeSize') || 'M';
  let cursor = { x: 0.06, y: 0.2 };
  let lineStart = 0.06;           // x where the current block of lines starts
  const typed = [];              // stack for Backspace: { uid|null, cursor }
  const cycle = new Map();       // char -> next variant index
  const undo = [];
  const redo = [];

  // ---------- DOM ----------
  const layer = h('div', { class: 'layer', style: { position: 'absolute', inset: '0' } });
  const caret = h('div', { class: 'caret', 'aria-hidden': 'true' });
  const hint = h('div', { class: 'hint label' });
  const captionLine = h('div', { class: 'caption-line label', 'aria-hidden': 'true' });
  const receiptEl = h('div', { class: 'receipt', 'aria-hidden': 'true' });
  receiptEl.style.setProperty('--rt', `${RECEIPT_TYPE * 100}cqh`);
  const handleScale = h('div', { class: 'handle scale', title: 'Scale', hidden: true });
  const handleRotate = h('div', { class: 'handle rotate', title: 'Rotate (Shift snaps)', hidden: true });
  const handleWide = h('div', { class: 'handle wide', title: 'Stretch or squeeze sideways', hidden: true });
  const handleTall = h('div', { class: 'handle tall', title: 'Stretch or squeeze up and down', hidden: true });
  const stage = h('div', { class: `stage ${comp.format}`, tabindex: '0', role: 'application', 'aria-label': 'Stage. Type to set letters, or select one to change it' },
    layer, caret, handleScale, handleRotate, handleWide, handleTall, hint, captionLine, receiptEl);
  const typeInput = h('input', { class: 'type-input', 'aria-label': 'Type letters onto the stage', autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off', spellcheck: false, inputmode: 'text' });
  const area = h('div', { class: 'c-area mk-area' }, stage, typeInput);

  // The type line under the poster: what you are typing, with the one yellow thing, the caret.
  const typedText = h('span', { class: 'mk-typed' });
  let typedStr = '';
  const showTyped = () => { typedText.textContent = typedStr.slice(-60); };
  const typeLine = h('div', { class: 'mk-type', onclick: (e) => { if (!e.target.closest('button')) focusTyping(); } },
    h('span', { class: 'mk-type-k label' }, 'Type'),
    h('span', { class: 'mk-type-text' }, typedText, h('span', { class: 'mk-caret', 'aria-hidden': 'true' })),
    h('span', { class: 'mk-keys label' },
      h('button', { type: 'button', onclick: () => { typedStr += ' ↵ '; showTyped(); newLine(); focusTyping(); } }, '↵ Line'),
      h('button', { type: 'button', onclick: () => { backspace(); focusTyping(); }, 'aria-label': 'Delete last letter' }, '⌫')));
  const bed = h('div', { class: 'mk-bed' }, area, typeLine);

  // The rail: tools as words, not boxes.
  const opt = (label, attrs = {}) => h('button', { type: 'button', class: 'mk-opt', ...attrs }, label);
  const formatSeg = h('div', { class: 'mk-opts', role: 'group', 'aria-label': 'Format' },
    ...Object.entries(FORMATS).map(([k, f]) => opt(f.label.split(' ')[0], { dataset: { format: k }, 'aria-pressed': String(comp.format === k), onclick: () => setFormat(k) })));
  const sizeSeg = h('div', { class: 'mk-opts mk-sizes', role: 'group', 'aria-label': 'Letter size' },
    ...Object.keys(SIZES).map((k) => opt(k, { dataset: { size: k, s: k }, 'aria-pressed': String(typeSize === k), onclick: () => {
      typeSize = k; sessionStorage.setItem('tl.typeSize', k);
      for (const b of sizeSeg.children) b.setAttribute('aria-pressed', String(b.dataset.size === k));
      placeCaret(); focusTyping();
    } })));
  const addSeg = h('div', { class: 'mk-opts', role: 'group', 'aria-label': 'Add' },
    opt('+ Face', { onclick: () => addKind('face'), title: 'Your face, from the camera or a photo' }),
    opt('+ Burst', { onclick: () => addKind('burst') }),
    opt('+ Box', { onclick: () => addKind('box') }));
  // Design: a whole poster or postcard set from the words typed so far (or the city's own words).
  const designSeg = h('div', { class: 'mk-opts', role: 'group', 'aria-label': 'Design' });
  let held = null;   // the design on the page: { id, seed, scheme }
  const undoBtn = opt('Undo', { onclick: doUndo, title: 'Undo (⌘Z)' });
  const redoBtn = opt('Redo', { onclick: doRedo, title: 'Redo (⇧⌘Z)' });
  const clearBtn = opt('Clear', { onclick: clearAll });
  const group = (label, el, cls = '') => h('div', { class: `mk-group ${cls}` }, h('span', { class: 'label mk-k' }, label), el);
  const tools = h('nav', { class: 'mk-rail', 'aria-label': 'Tools' },
    group('Format', formatSeg), group('Design', designSeg), group('Size', sizeSeg), group('Add', addSeg),
    group('Edit', h('div', { class: 'mk-opts' }, undoBtn, redoBtn, clearBtn), 'mk-edit'));

  const side = h('aside', { class: 'c-side mk-side', 'aria-label': 'Selected letter or export' });

  const benchItems = h('div', { class: 'bench-items', role: 'list' });
  const benchCount = h('span', { class: 'label' });
  const benchSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Bench view' },
    h('button', { type: 'button', dataset: { v: 'bench' }, onclick: () => setBenchView('bench') }, 'Bench'),
    h('button', { type: 'button', dataset: { v: 'all' }, onclick: () => setBenchView('all') }, 'All'));
  const benchFilter = h('div', { class: 'bench-filter', role: 'group', 'aria-label': 'Character' });
  const bench = h('div', { class: 'c-bench mk-bench' }, h('div', { class: 'bench-head' }, benchCount, benchSeg, benchFilter), benchItems);

  const root = h('div', { class: 'compose make mk' }, tools, bed, side, bench);
  main.append(root);

  // ---------- history ----------
  // History entries hold the items and the caret, so undo puts both back.
  function snapshot(items = comp.items) { return JSON.stringify({ items, cursor, lineStart, format: comp.format }); }
  function restore(json) {
    const snap = JSON.parse(json);
    comp.items = snap.items;
    // a design switched the page's shape with its letters: undo puts both back
    if (snap.format && snap.format !== comp.format && FORMATS[snap.format]) {
      comp.format = snap.format;
      for (const b of formatSeg.children) b.setAttribute('aria-pressed', String(b.dataset.format === comp.format));
      fit(); showDesigns();
    }
    cursor = snap.cursor;
    lineStart = snap.lineStart;
  }
  function commit() {
    undo.push(snapshot());
    if (undo.length > HISTORY_MAX) undo.shift();
    redo.length = 0;
    updateHistoryBtns();
  }
  function doUndo() {
    if (!undo.length) return;
    redo.push(snapshot());
    restore(undo.pop());
    typed.length = 0;
    if (selected && !comp.items.some((i) => i.uid === selected)) selected = null;
    changed();
  }
  function doRedo() {
    if (!redo.length) return;
    undo.push(snapshot());
    restore(redo.pop());
    typed.length = 0;
    if (selected && !comp.items.some((i) => i.uid === selected)) selected = null;
    changed();
  }
  function updateHistoryBtns() {
    undoBtn.disabled = !undo.length;
    redoBtn.disabled = !redo.length;
    clearBtn.disabled = !comp.items.length;
  }

  // ---------- render ----------
  function changed() {
    saveComp();
    render();
  }
  // A short drop when a letter is placed, so the click has a visible answer.
  function land(uid) {
    const el = layer.querySelector(`[data-uid="${uid}"]`);
    if (!el) return;
    el.classList.remove('landed'); void el.offsetWidth; el.classList.add('landed');
    el.addEventListener('animationend', () => el.classList.remove('landed'), { once: true });
  }
  function render() {
    renderItems(layer, comp.items, { selected });
    hint.textContent = comp.items.length ? '' : (state.archive.letters.length
      ? 'Type, or pick letters from the bench'
      : 'The archive is empty');
    renderCaption();
    placeCaret();
    placeHandles();
    updateHistoryBtns();
    renderSide();
  }
  function sel() { return comp.items.find((i) => i.uid === selected) || null; }

  function placeCaret() {
    caret.hidden = !!sel();
    if (caret.hidden) return;
    const s = SIZES[typeSize];
    caret.style.left = `${cursor.x * 100}%`;
    caret.style.top = `${(cursor.y - s) * 100}%`;
    caret.style.height = `${s * 100}%`;
  }

  function placeHandles() {
    const it = sel();
    const show = !!it;
    handleScale.hidden = !show;
    handleRotate.hidden = !show;
    handleWide.hidden = handleTall.hidden = !show || !!it.kind;
    if (!show) return;
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const g = itemGeometry(it, W, H);
    const [sx, sy] = g.map(g.ww / 2 + 6, g.hh / 2 + 6);
    const [rx, ry] = g.map(0, -g.hh / 2 - 26);
    Object.assign(handleScale.style, { left: `${sx}px`, top: `${sy}px` });
    Object.assign(handleRotate.style, { left: `${rx}px`, top: `${ry}px` });
    if (it.kind) return;
    const turn = `translate(-50%, -50%) rotate(${it.r}deg)`;
    const [wx, wy] = g.map(g.ww / 2 + 7, 0), [tx, ty] = g.map(0, g.hh / 2 + 7);
    Object.assign(handleWide.style, { left: `${wx}px`, top: `${wy}px`, transform: turn });
    Object.assign(handleTall.style, { left: `${tx}px`, top: `${ty}px`, transform: turn });
  }

  // ---------- format & fit ----------
  function fit() { fitStage(stage, area, comp.format); placeHandles(); }
  function setFormat(k) {
    if (comp.format === k) return;
    const redesign = held && hasDesign(comp);
    if (redesign) commit();
    comp.format = k;
    for (const b of formatSeg.children) b.setAttribute('aria-pressed', String(b.dataset.format === k));
    fit();
    // a design is set for its page's shape: on a new shape, set the matching one again
    if (redesign) {
      // the same place in the new format's list (each format has its own designs)
      const list = designsFor(k), from = ['poster', 'postcard', 'ticket'].map(designsFor).find((l) => l.some((d) => d[0] === held.id)) || [];
      const at = Math.max(0, from.findIndex((d) => d[0] === held.id)) % list.length;
      setDesign(list.some((d) => d[0] === held.id) ? held.id : list[at][0], { keep: true, noCommit: true });
    } else changed();
    showDesigns();
    exportRefs?.info();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(area);

  // ---------- placing letters ----------
  // The Ticket keeps its right side for the receipt.
  function maxX() { return 0.97 - (FORMATS[comp.format].receipt || 0); }
  function stageRatio() { return stage.clientWidth / Math.max(1, stage.clientHeight); }

  function placeLetter(l, { fromTyping = false } = {}) {
    const s = SIZES[typeSize];
    const wF = (setting(l, s, 0).hgt * (l.w / l.h)) / stageRatio();
    const track = trackFor(l.ch, s) / stageRatio();
    // Past the right edge: the word being typed moves to the next line whole (a word longer
    // than the line breaks where it must). The baseline is taken after the wrap, so a wrapped
    // letter never lands on the line above. No room below: nothing is placed.
    if (cursor.x + wF > maxX() && cursor.x > lineStart + 0.02) {
      if (!roomBelow()) { toast('No room for another line. Try a smaller size', { alert: true }); return null; }
      commit();
      wrapWord();
    } else commit();
    // Set like type, not like stickers: lowercase at x-height, descenders below the baseline.
    const { hgt, yc } = setting(l, s, cursor.y);
    const it = { uid: newUid(), letter: l.id, x: cursor.x + wF / 2, y: yc, s: hgt, r: 0, k: 0, c: 'ink' };
    comp.items.push(it);
    typed.push({ uid: it.uid, cursor: { ...cursor } });
    cursor = { x: cursor.x + wF + track, y: cursor.y };
    selected = null;
    changed();
    land(it.uid);
    return it;
  }
  function addGap(widthFactor = 0.4) {
    const s = SIZES[typeSize];
    typed.push({ uid: null, cursor: { ...cursor } });
    cursor = { x: Math.min(maxX(), cursor.x + (s * widthFactor) / stageRatio()), y: cursor.y };
    placeCaret();
  }
  // Baseline to baseline: a cap height, the descender, and air, so a g or y never touches the capitals below.
  const LEADING = 1 + DESC + 0.1;
  // The last baseline sits above the caption line; past it there is no room, and lines are never piled up.
  const BOTTOM = 0.9;
  function roomBelow() { const s = SIZES[typeSize]; return cursor.y + s * LEADING + s * DESC <= BOTTOM; }
  function newLine(record = true) {
    const s = SIZES[typeSize];
    if (!roomBelow()) { toast('No room for another line. Try a smaller size', { alert: true }); return false; }
    if (record) typed.push({ uid: null, cursor: { ...cursor } });
    cursor = { x: lineStart, y: cursor.y + s * LEADING };
    placeCaret();
    return true;
  }
  // The letters typed since the last space on this line, moved together to the start of the next line.
  function wrapWord() {
    const y0 = cursor.y;
    let k = typed.length;
    while (k > 0 && typed[k - 1].uid && typed[k - 1].cursor.y === y0) k--;
    const word = typed.slice(k);
    const startX = word.length ? word[0].cursor.x : cursor.x;
    if (!newLine(false)) return false;
    if (!word.length || startX <= lineStart + 0.001) return true;   // the word already fills the line: break it here
    const dx = lineStart - startX, dy = cursor.y - y0;
    for (const t of word) {
      const it = comp.items.find((i) => i.uid === t.uid);
      if (it) { it.x += dx; it.y += dy; }
      t.cursor = { x: t.cursor.x + dx, y: t.cursor.y + dy };
    }
    const last = word[word.length - 1], lastIt = comp.items.find((i) => i.uid === last.uid);
    // continue right after the moved word
    cursor = { x: lastIt ? lastIt.x + (lastIt.x - last.cursor.x) + trackFor(state.byId.get(lastIt.letter)?.ch || '', SIZES[typeSize]) / stageRatio() : lineStart, y: cursor.y };
    return true;
  }
  function backspace() {
    typedStr = typedStr.endsWith(' ↵ ') ? typedStr.slice(0, -3) : [...typedStr].slice(0, -1).join(''); showTyped();
    const last = typed.pop();
    if (!last) {
      // Nothing typed this session: remove the newest item instead.
      const it = comp.items[comp.items.length - 1];
      if (!it) return;
      commit();
      comp.items.pop();
      changed();
      return;
    }
    cursor = last.cursor;
    if (last.uid && comp.items.some((i) => i.uid === last.uid)) {
      commit();
      comp.items = comp.items.filter((i) => i.uid !== last.uid);
      if (selected === last.uid) selected = null;
      changed();
    } else placeCaret();
  }

  function typeChar(ch) {
    typedStr += ch === '\n' ? ' ↵ ' : ch.toUpperCase(); showTyped();
    if (ch === ' ') { addGap(); return; }
    if (ch === '\n') { newLine(); return; }
    if (ch === '*') ch = '✿'; // the panot flower
    if (!/\p{L}|\p{N}|✿/u.test(ch)) return;
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    // Ñ and Ç are always themselves; an accented vowel uses its own cut when the archive has one, else the plain vowel.
    const own = ch.toUpperCase();
    const key = /[ñçÑÇ]/.test(ch) ? own : /[ÀÁÈÉÍÏÒÓÚÜ]/.test(own) && variantsFor(own).length ? own : base.toUpperCase();
    const vs = variantsFor(key);
    if (!vs.length) {
      toast(`No ${key} in the archive yet`, { alert: true });
      addGap(0.6);
      return;
    }
    // Start at a random version, then cycle, so a word mixes the city's hands.
    const i = cycle.has(key) ? cycle.get(key) : Math.floor(Math.random() * Math.max(1, vs.filter((l) => !l.lc).length || vs.length));
    cycle.set(key, (i + 1) % vs.length);
    placeLetter(vs[i % vs.length], { fromTyping: true });
  }

  function focusTyping() {
    typeInput.focus({ preventScroll: true });
    stage.classList.add('typing');
  }
  typeInput.addEventListener('blur', () => stage.classList.remove('typing'));
  typeInput.addEventListener('input', (e) => {
    if (e.isComposing) return;
    const text = typeInput.value;
    typeInput.value = '';
    for (const ch of text) typeChar(ch);
  });
  typeInput.addEventListener('compositionend', () => {
    const text = typeInput.value;
    typeInput.value = '';
    for (const ch of text) typeChar(ch);
  });
  typeInput.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Backspace' && !typeInput.value) { e.preventDefault(); backspace(); }
    else if (e.key === 'Enter') { e.preventDefault(); typedStr += ' ↵ '; showTyped(); newLine(); }
    else if (e.key === 'Escape') { typeInput.blur(); }
  });

  // ---------- pointer: select, drag, handles ----------
  let drag = null;

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const itemEl = e.target.closest('.item');
    const rect = stage.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;

    if (e.target === handleWide || e.target === handleTall) {
      const it = sel();
      if (!it || it.kind) return;
      e.preventDefault();
      const g = itemGeometry(it, rect.width, rect.height);
      const rad = (it.r * Math.PI) / 180;
      const local = (cx, cy) => { const ox = cx - rect.left - g.cx, oy = cy - rect.top - g.cy; return [ox * Math.cos(rad) + oy * Math.sin(rad), -ox * Math.sin(rad) + oy * Math.cos(rad)]; };
      const [lx, ly] = local(e.clientX, e.clientY);
      drag = { kind: e.target === handleWide ? 'wide' : 'tall', it, rect, g, start: { ...it, w: it.w || 1 }, local, l0: Math.max(4, Math.abs(e.target === handleWide ? lx : ly)), committed: false };
      stage.setPointerCapture(e.pointerId);
      return;
    }

    if (e.target === handleScale || e.target === handleRotate) {
      const it = sel();
      if (!it) return;
      e.preventDefault();
      const g = itemGeometry(it, rect.width, rect.height);
      const ox = e.clientX - rect.left - g.cx;
      const oy = e.clientY - rect.top - g.cy;
      drag = { kind: e.target === handleScale ? 'scale' : 'rotate', it, rect, g, start: { ...it },
        d0: Math.hypot(ox, oy) || 1, a0: Math.atan2(oy, ox), committed: false };
      stage.setPointerCapture(e.pointerId);
      return;
    }

    if (itemEl) {
      e.preventDefault();
      const it = comp.items.find((i) => i.uid === itemEl.dataset.uid);
      if (!it) return;
      selected = it.uid;
      drag = { kind: 'move', it, rect, start: { ...it }, px, py, committed: false, moved: false };
      stage.setPointerCapture(e.pointerId);
      render();
      return;
    }

    // Empty stage: deselect and move the caret here.
    selected = null;
    {
      cursor = { x: Math.min(0.95, Math.max(0, px)), y: Math.min(0.99, py + SIZES[typeSize] / 2) };
      lineStart = cursor.x;
      typed.length = 0;
    }
    render();
    focusTyping();
  });

  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { rect, it, start } = drag;
    if (!drag.committed) {
      // Commit to history only once something actually changes.
      const moved = drag.kind !== 'move' || Math.hypot((e.clientX - rect.left) / rect.width - drag.px, (e.clientY - rect.top) / rect.height - drag.py) > 0.003;
      if (!moved) return;
      undo.push(snapshot(comp.items.map((i) => (i.uid === it.uid ? start : i))));
      redo.length = 0;
      drag.committed = true;
    }
    if (drag.kind === 'move') {
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      it.x = clamp(start.x + (px - drag.px), -0.2, 1.2);
      it.y = clamp(start.y + (py - drag.py), -0.2, 1.2);
    } else if (drag.kind === 'wide' || drag.kind === 'tall') {
      const [lx, ly] = drag.local(e.clientX, e.clientY);
      const f = Math.max(4, Math.abs(drag.kind === 'wide' ? lx : ly)) / drag.l0;
      if (drag.kind === 'wide') it.w = round3(clamp(start.w * f, 0.2, 5));
      else {
        // taller or shorter, the width on the page stays where it was
        it.s = clamp(start.s * f, 0.015, 1.5);
        it.w = round3(clamp((start.w * start.s) / it.s, 0.2, 5));
      }
    } else {
      const ox = e.clientX - rect.left - drag.g.cx;
      const oy = e.clientY - rect.top - drag.g.cy;
      if (drag.kind === 'scale') {
        it.s = clamp(start.s * (Math.hypot(ox, oy) / drag.d0), 0.015, 1.5);
      } else {
        let r = start.r + ((Math.atan2(oy, ox) - drag.a0) * 180) / Math.PI;
        r = ((r + 540) % 360) - 180;
        if (e.shiftKey) r = Math.round(r / 15) * 15;
        it.r = Math.round(r * 10) / 10;
      }
    }
    renderItems(layer, comp.items, { selected });
    placeHandles();
    syncSide();
  });

  const endDrag = (e) => {
    if (!drag) return;
    try { stage.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const wasCommitted = drag.committed;
    drag = null;
    if (wasCommitted) changed();
    else stage.focus({ preventScroll: true }); // a click selects: arrows and Delete now act on it
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('lostpointercapture', endDrag);

  // ---------- keyboard (stage focused / experiment) ----------
  function onKey(e) {
    if (!document.contains(root)) return;
    const inField = e.target.closest('input, textarea, select') && e.target !== typeInput;
    if (inField) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if (e.target === typeInput) return;
    const it = sel();
    if (!mod && e.key.length === 1 && !(it && (e.key === '[' || e.key === ']')) && document.activeElement === stage) {
      // Stage has focus but not the hidden input: typing lets go of the selection and sets letters.
      e.preventDefault(); selected = null; typeChar(e.key); focusTyping(); render(); return;
    }
    if (!it) return;
    if (e.target !== stage && !stage.contains(e.target) && e.target !== document.body) return;
    const step = e.shiftKey ? 0.02 : 0.004;
    const k = e.key;
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); removeSelected(); }
    else if (k === 'Escape') { selected = null; render(); }
    else if (k.startsWith('Arrow')) {
      e.preventDefault();
      commit();
      if (k === 'ArrowLeft') it.x -= step;
      if (k === 'ArrowRight') it.x += step;
      if (k === 'ArrowUp') it.y -= step;
      if (k === 'ArrowDown') it.y += step;
      changed();
    } else if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicate(1); }
    else if (k === ']') { e.preventDefault(); layerMove(e.shiftKey ? 'front' : 'up'); }
    else if (k === '[') { e.preventDefault(); layerMove(e.shiftKey ? 'back' : 'down'); }
  }
  document.addEventListener('keydown', onKey);

  // ---------- faces, bursts, boxes ----------
  // ---------- designs ----------
  function showDesigns() {
    designSeg.replaceChildren(
      ...designsFor(comp.format).map(([id, label]) => opt(label, { dataset: { design: id }, 'aria-pressed': String(held?.id === id && hasDesign(comp)), onclick: () => setDesign(id) })),
      opt('Shuffle', { title: 'Other letters, other colours', onclick: () => setDesign(held && hasDesign(comp) ? held.id : designsFor(comp.format)[0][0], { shuffle: true }) }));
  }
  function setDesign(id, { shuffle = false, keep = false, noCommit = false } = {}) {
    const words = typedStr.replace(/ ↵ /g, ' ').split(/\s+/).filter(Boolean).slice(-10);
    if (!held) held = { id, seed: Date.now(), scheme: 0 };
    else if (shuffle) { held.seed = Date.now(); held.scheme = (held.scheme + 1) % SCHEMES.length; }
    else if (!keep && held.id === id && hasDesign(comp)) held.seed = Date.now();   // pressed again: other letters
    held.id = id;
    if (!noCommit) commit();
    comp.items = design(id, words, { format: FORMATS[comp.format], seed: held.seed, scheme: held.scheme, uid: newUid });
    typed.length = 0;
    selected = null;
    changed();
    showDesigns();
    exportRefs?.info();
  }
  showDesigns();
  async function addKind(kind) {
    let it;
    if (kind === 'face') {
      const { openCamera } = await import('../camera.js');
      const got = await openCamera();
      if (!got || !document.contains(root)) return;
      const f = getFace(got.id);
      const s = comp.format === 'poster' ? 0.42 : 0.62;
      const x = Math.min(0.5, 0.06 + (s * (f.w / f.h)) / stageRatio() / 2 + 0.04);
      it = { uid: newUid(), kind: 'face', face: got.id, x, y: 0.5, s, r: 0, k: 0, c: got.c };
    } else if (kind === 'burst') {
      it = { uid: newUid(), kind, seed: Math.floor(Math.random() * 1e6), a: 1.2, x: 0.7, y: 0.3, s: 0.36, r: 0, k: 0, c: 'blue' };
    } else {
      it = { uid: newUid(), kind, seed: 1, a: 1.8, t: 0.2, x: 0.62, y: 0.26, s: 0.3, r: 0, k: 0, c: 'ink' };
    }
    commit();
    comp.items.push(it);
    selected = it.uid;
    changed();
    land(it.uid);
    if (kind === 'box') {   // type the words straight into the box
      const W = 0.86 * it.s * it.a / stageRatio();
      cursor = { x: it.x - W / 2 + 0.02, y: it.y - it.s * 0.5 + it.s * 0.18 + SIZES[typeSize] };
      lineStart = cursor.x;
      selected = null;
      render();
      focusTyping();
    }
  }

  // ---------- item operations ----------
  function update(fn) { const it = sel(); if (!it) return; commit(); fn(it); changed(); }
  function removeSelected() {
    const it = sel(); if (!it) return;
    commit();
    comp.items = comp.items.filter((i) => i !== it);
    selected = null;
    changed();
  }
  function duplicate(count = 1, step = 0.04) {
    const it = sel(); if (!it) return;
    commit();
    let last = it;
    const at = comp.items.indexOf(it);
    const copies = [];
    for (let n = 1; n <= count; n++) {
      last = { ...it, uid: newUid(), x: it.x + step * n, y: it.y + step * n * 0.6 };
      copies.push(last);
    }
    comp.items.splice(at + 1, 0, ...copies);
    selected = last.uid;
    changed();
  }
  function layerMove(where) {
    const it = sel(); if (!it) return;
    const i = comp.items.indexOf(it);
    const j = { up: Math.min(comp.items.length - 1, i + 1), down: Math.max(0, i - 1), front: comp.items.length - 1, back: 0 }[where];
    if (i === j) return;
    commit();
    comp.items.splice(i, 1);
    comp.items.splice(j, 0, it);
    changed();
  }
  function clearAll() {
    if (!comp.items.length) return;
    if (!confirm('Clear the whole stage? You can undo this.')) return;
    commit();
    comp.items = [];
    selected = null;
    typed.length = 0;
    cursor = { x: 0.06, y: 0.2 };
    lineStart = 0.06;
    changed();
  }

  // ---------- experiment side panel ----------
  let sideRefs = null;
  function renderSide() {
    const it = sel();
    if (!it) {
      sideRefs = null;
      if (exportRefs) exportRefs.info(); else exportPanel();
      return;
    }
    if (sideRefs && sideRefs.uid === it.uid) { syncSide(); return; }
    exportRefs = null;
    const l = it.kind ? null : state.byId.get(it.letter);
    const range = (label, min, max, stepV, get, set, fmt) => {
      const out = h('span', { class: 'label' });
      const input = h('input', { type: 'range', min, max, step: stepV, 'aria-label': label });
      let pending = false;
      input.addEventListener('pointerdown', () => { pending = true; });
      input.addEventListener('input', () => {
        const cur = sel(); if (!cur) return;
        if (pending || !input.dataset.live) { commit(); pending = false; input.dataset.live = '1'; }
        set(cur, Number(input.value));
        out.textContent = fmt(Number(input.value));
        saveComp();
        renderItems(layer, comp.items, { selected });
        placeHandles();
      });
      input.addEventListener('change', () => { delete input.dataset.live; });
      const sync = () => { const cur = sel(); if (!cur) return; input.value = get(cur); out.textContent = fmt(get(cur)); };
      return { el: h('label', { class: 'group' }, h('span', { class: 'row label', style: { justifyContent: 'space-between' } }, label, out), input), sync };
    };
    const size = range('Size', 0.015, 1.5, 0.005, (i) => i.s, (i, v) => { i.s = v; }, (v) => `${Math.round(v * 100)}%`);
    const rot = range('Rotate', -180, 180, 1, (i) => i.r, (i, v) => { i.r = v; }, (v) => `${Math.round(v)}°`);
    const skew = range('Lean', -45, 45, 1, (i) => i.k, (i, v) => { i.k = v; }, (v) => `${Math.round(v)}°`);
    const colourSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Colour' },
      ...Object.keys(COLOURS).filter((c) => (hasDesign(comp) || BASE_COLOURS.includes(c)) && (it.kind !== 'face' || c !== 'paper')).map((c) => h('button', { type: 'button', dataset: { c }, onclick: () => update((i) => { i.c = c; }) }, c)));
    const repeatN = h('input', { type: 'number', min: 1, max: 40, value: 4, 'aria-label': 'Copies', style: { width: '56px', borderBottom: '1px solid' } });
    const repeatStep = h('input', { type: 'number', min: -50, max: 50, value: 4, 'aria-label': 'Step %', style: { width: '56px', borderBottom: '1px solid' } });
    const width = it.kind && it.kind !== 'face' ? range('Width', 0.5, 4, 0.05, (i) => i.a, (i, v) => { i.a = v; }, (v) => `${v.toFixed(1)}×`) : null;
    const extra = it.kind === 'burst'
      ? h('button', { type: 'button', onclick: () => update((i) => { i.seed = Math.floor(Math.random() * 1e6); }) }, 'New shape')
      : it.kind === 'box'
        ? h('div', { class: 'group' }, h('span', { class: 'label' }, 'Tail'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Tail' },
          h('button', { type: 'button', 'aria-pressed': String((it.t ?? 0.2) < 0.5), onclick: () => update((i) => { i.t = 0.2; }) }, 'Left'),
          h('button', { type: 'button', 'aria-pressed': String((it.t ?? 0.2) >= 0.5), onclick: () => update((i) => { i.t = 0.8; }) }, 'Right')))
        : null;
    const stretch = l ? range('Stretch', 0.2, 5, 0.01, (i) => i.w || 1, (i, v) => { i.w = v; }, (v) => `${v.toFixed(2)}×`) : null;
    const bendStack = h('div', { class: 'row bend-stack' });
    const bends = l ? h('div', { class: 'group' }, h('span', { class: 'label' }, 'Bends'),
      h('div', { class: 'row' }, ...BENDS.map(([k, label]) => h('button', { type: 'button', title: 'Click again to stack it', onclick: () => {
        if ((sel()?.fx || []).length >= MAX_BENDS) return;
        update((i) => { i.fx = [...(i.fx || []), k]; });
      } }, `+ ${label}`))), bendStack) : null;
    const name = { face: 'Your face · this tab only', burst: 'Burst', box: 'Speech box · type inside' }[it.kind];
    side.replaceChildren(
      h('div', { class: 'group' }, h('span', { class: 'label' }, 'Selected'),
        l ? h('div', { class: 'row' }, glyph(l, { height: 48 }), h('span', { class: 'label' }, l.id)) : h('span', { class: 'label' }, name)),
      size.el, ...(stretch ? [stretch.el] : []), ...(width ? [width.el] : []), rot.el, skew.el, extra || "", bends || "",
      h('div', { class: 'group' }, h('span', { class: 'label' }, 'Colour'), colourSeg),
      h('div', { class: 'group' }, h('span', { class: 'label' }, 'Layer'),
        h('div', { class: 'row' },
          h('button', { type: 'button', onclick: () => layerMove('back'), title: 'To back (⇧[)' }, 'Back'),
          h('button', { type: 'button', onclick: () => layerMove('down'), title: 'Down ([)' }, '↓'),
          h('button', { type: 'button', onclick: () => layerMove('up'), title: 'Up (])' }, '↑'),
          h('button', { type: 'button', onclick: () => layerMove('front'), title: 'To front (⇧])' }, 'Front'))),
      h('div', { class: 'group' }, h('span', { class: 'label' }, 'Repeat'),
        h('div', { class: 'row' }, repeatN, h('span', { class: 'label' }, '×'), repeatStep, h('span', { class: 'label' }, '%'),
          h('button', { type: 'button', onclick: () => {
            const n = clamp(Math.round(Number(repeatN.value) || 1), 1, 40);
            const st = clamp(Number(repeatStep.value) || 0, -50, 50) / 100;
            duplicate(n, st);
          } }, 'Repeat'))),
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: () => duplicate(1) }, 'Duplicate'),
        h('button', { type: 'button', title: 'Upright, unstretched, no bends', onclick: () => update((i) => { i.r = 0; i.k = 0; if (!i.kind) { delete i.w; delete i.fx; } }) }, 'Reset'),
        h('button', { type: 'button', onclick: removeSelected }, 'Delete')),
      h('button', { type: 'button', class: 'label done', onclick: () => { selected = null; render(); focusTyping(); } }, 'Done · export →'),
    );
    const syncBends = () => {
      const cur = sel(); if (!cur || cur.kind) return;
      const names = Object.fromEntries(BENDS);
      bendStack.replaceChildren(...(cur.fx || []).map((k, n) => h('button', { type: 'button', class: 'bend-chip', 'aria-label': `Remove ${names[k]}`, onclick: () => update((i) => { i.fx.splice(n, 1); if (!i.fx.length) delete i.fx; }) },
        `${String(n + 1).padStart(2, '0')} ${names[k]} ×`)));
    };
    sideRefs = { uid: it.uid, syncs: [size.sync, rot.sync, skew.sync, ...(stretch ? [stretch.sync, syncBends] : []), ...(width ? [width.sync] : [])], colourSeg };
    syncSide();
  }
  function syncSide() {
    const it = sel();
    if (!it || !sideRefs) return;
    for (const s of sideRefs.syncs) s();
    for (const b of sideRefs.colourSeg.children) b.setAttribute('aria-pressed', String(b.dataset.c === it.c));
  }

  // ---------- export (was Generate) ----------
  // The stage is the poster: its caption line (caption · count, then the letter ledger) is drawn on it.
  function defaultCaption() {
    const used = [...new Set(comp.items.map((i) => state.byId.get(i.letter)?.src).filter(Boolean))]
      .map((id) => state.sourceById.get(id)?.title).filter(Boolean);
    return `Type the City${used.length ? ` · ${used.slice(0, 3).join(', ')}` : ''} · ${new Date().getFullYear()}`;
  }
  function renderCaption() {
    captionLine.replaceChildren();
    const ticket = !!FORMATS[comp.format].receipt;
    receiptEl.hidden = !ticket;
    captionLine.hidden = ticket;
    if (ticket) { renderReceipt(); return; }
    const led = ledger(comp);
    const cap = comp.caption ?? '';
    const cc = creditColour(comp);
    captionLine.style.color = cc; captionLine.style.setProperty('--ink', cc);
    if (cap.trim() || led.text) captionLine.append(h('div', { class: 'cap-row' }, h('span', {}, cap), h('span', {}, led.count)), led.text ? h('div', { class: 'ledger' }, led.text) : '');
  }
  // The Ticket's receipt, as the export prints it (export.js drawReceipt).
  function renderReceipt() {
    const { lines, count } = receipt(comp);
    const cap = (comp.caption ?? '').trim();
    const room = Math.max(1, Math.floor((0.92 - (cap ? 6 : 5) * RECEIPT_TYPE * 1.45) / (RECEIPT_TYPE * 1.45)));
    const shown = lines.length > room ? lines.slice(0, room - 1) : lines;
    receiptEl.replaceChildren(
      h('div', { class: 'r-row b' }, h('span', {}, 'TYPE THE CITY')),
      h('div', { class: 'r-row' }, h('span', {}, 'TICKET'), h('span', {}, new Date().toISOString().slice(0, 10))),
      cap ? h('div', { class: 'r-row cap' }, h('span', {}, cap)) : '',
      h('div', { class: 'r-rule' }),
      ...shown.map((ln) => h('div', { class: 'r-row' }, h('span', { class: 'r-ch' }, ln.ch), h('span', { class: 'r-n' }, ln.n), h('span', { class: 'r-place' }, ln.place))),
      lines.length > shown.length ? h('div', { class: 'r-row' }, h('span', {}, `+ ${lines.length - shown.length} more`)) : '',
      h('div', { class: 'r-rule' }),
      h('div', { class: 'r-row b' }, h('span', {}, 'TOTAL'), h('span', {}, count)));
  }
  let exportRefs = null;
  function exportPanel() {
    if (comp.caption === undefined) comp.caption = defaultCaption();
    const caption = h('input', { id: 'make-caption', maxLength: 120, value: comp.caption, autocomplete: 'off' });
    const scaleSel = h('select', { id: 'make-scale', 'aria-label': 'Resolution' },
      h('option', { value: '1' }, 'Print · 300 dpi'), h('option', { value: '0.5' }, 'Screen · 150 dpi'));
    const exportBtn = h('button', { type: 'button', class: 'primary', onclick: () => doExport(false) }, 'Export PNG');
    const shareBtn = navigator.canShare ? h('button', { type: 'button', onclick: () => doExport(true) }, 'Share') : null;
    const status = h('p', { class: 'label', role: 'status' });
    const sizeInfo = h('p', { class: 'label muted' });
    const info = () => {
      const [w, hh] = FORMATS[comp.format].px, k = Number(scaleSel.value);
      const nl = comp.items.filter((i) => !i.kind).length;
      sizeInfo.textContent = `${FORMATS[comp.format].label} · ${Math.round(w * k)} × ${Math.round(hh * k)} px · ${nl} ${nl === 1 ? 'letter' : 'letters'}`;
      exportBtn.disabled = !comp.items.length;
      if (shareBtn) shareBtn.disabled = !comp.items.length;
    };
    caption.addEventListener('input', () => { comp.caption = caption.value; saveComp(); renderCaption(); });
    scaleSel.addEventListener('change', info);
    async function doExport(share) {
      if (!comp.items.length) return;
      exportBtn.disabled = true; if (shareBtn) shareBtn.disabled = true;
      status.textContent = 'Rendering…';
      try {
        const blob = await exportPng(comp, { caption: caption.value.trim(), scale: Number(scaleSel.value),
          onProgress: (p) => { status.textContent = `Rendering… ${Math.round(p * 100)}%`; } });
        const name = `bcn-type-lab-${comp.format}-${new Date().toISOString().slice(0, 10)}.png`;
        const file = new File([blob], name, { type: 'image/png' });
        if (share && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: 'Type the City' }).catch((e) => { if (e.name !== 'AbortError') throw e; });
          status.textContent = 'Shared';
        } else {
          const a = h('a', { href: URL.createObjectURL(blob), download: name });
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          status.textContent = `Saved ${name}`;
          toast('PNG exported');
        }
      } catch (err) {
        console.error(err);
        status.textContent = `Export failed: ${err.message}`;
      } finally { info(); }
    }
    side.replaceChildren(
      h('div', { class: 'group' }, h('span', { class: 'label' }, 'Export')),
      h('label', { class: 'field', for: 'make-caption' }, h('span', { class: 'label muted' }, 'Caption line'), caption),
      h('label', { class: 'field', for: 'make-scale' }, h('span', { class: 'label muted' }, 'Resolution'), scaleSel),
      sizeInfo, h('div', { class: 'row' }, exportBtn, shareBtn), status);
    exportRefs = { info };
    info();
  }

  // ---------- bench ----------
  function setBenchView(v) { benchView = v; renderBench(); }
  function renderBench() {
    for (const b of benchSeg.children) b.setAttribute('aria-pressed', String(b.dataset.v === benchView));
    benchFilter.hidden = benchView !== 'all';
    if (benchView === 'all') {
      const chars = [...new Set(state.archive.letters.map((l) => l.ch))].sort((a, b) => a.localeCompare(b, 'es'));
      if (!chars.includes(benchCh)) benchCh = chars[0] || 'A';
      benchFilter.replaceChildren(...chars.map((c) => h('button', { type: 'button', 'aria-pressed': String(c === benchCh), onclick: () => { benchCh = c; renderBench(); } }, c)));
    }
    const ids = benchView === 'bench' ? state.bench : state.archive.letters.filter((l) => l.ch === benchCh).map((l) => l.id);
    benchCount.textContent = benchView === 'bench' ? `Bench · ${state.bench.length}` : `All ${benchCh} · ${ids.length}`;
    if (!ids.length) {
      benchItems.replaceChildren(h('span', { class: 'label bench-empty' },
        benchView === 'bench' ? (state.archive.letters.length ? 'Bench empty · send letters from the Archive, or use All' : 'The archive is empty') : 'The archive is empty'));
      return;
    }
    benchItems.replaceChildren(...ids.map((id) => {
      const l = state.byId.get(id);
      if (!l) return null;
      return h('div', { class: 'bench-item', role: 'listitem' },
        letterButton(l, {}, () => { placeLetter(l); focusTyping(); }),
        benchView === 'bench' ? h('button', { type: 'button', class: 'rm', 'aria-label': `Remove ${l.id} from the bench`, onclick: () => removeFromBench(id) }, '×') : null);
    }));
  }

  // ---------- start ----------
  setBenchView(state.bench.length ? 'bench' : 'all');
  fit();
  // Start the caret below whatever is already on the stage.
  if (comp.items.length) {
    const bottom = Math.max(...comp.items.map((i) => i.y + i.s / 2));
    cursor = { x: 0.06, y: Math.min(0.95, bottom + SIZES[typeSize] * 1.12) };
  }
  render();
  requestAnimationFrame(focusTyping);

  const unsub = subscribe((what) => {
    if (what === 'bench' || what === 'archive') renderBench();
    if (what === 'archive') render();
  });

  return () => {
    ro.disconnect();
    document.removeEventListener('keydown', onKey);
    unsub();
    flushComp();
  };
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
void aspectOf;
