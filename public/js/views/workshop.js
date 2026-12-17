// Workshop: the admin bench. Cut letters out of real photos, review contributed finds.
import { state, token, loadArchive, subscribe, lettersOf } from '../store.js';
import { h, api, toast, photoUrl, preparePhoto, fileName } from '../ui.js';

export function mount(main, route) {
  const root = h('div', { class: 'work' });
  main.append(root);
  let teardown = null;

  async function start() {
    if (!token.get()) { gate(); return; }
    try {
      await api('session', { admin: true });
    } catch (err) {
      if (err.status === 401) token.clear();
      gate(err.status === 401 ? 'Token not accepted' : err.message);
      return;
    }
    teardown = bench(root, route);
  }

  function gate(msg = '') {
    const input = h('input', { type: 'password', id: 'admin-token', autocomplete: 'current-password', required: true });
    const status = h('p', { class: 'label', role: 'status' }, msg);
    const form = h('form', { class: 'gate' },
      h('div', { class: 'label' }, 'Workshop · admin'),
      h('label', { class: 'field', for: 'admin-token' }, h('span', { class: 'label' }, 'Admin token'), input),
      h('div', { class: 'row' }, h('button', { type: 'submit' }, 'Enter')),
      status);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!input.value) return;
      token.set(input.value.trim());
      root.replaceChildren();
      start();
    });
    root.replaceChildren(form);
    input.focus();
  }

  start();
  return () => teardown?.();
}

function bench(root, route) {
  const worker = new Worker(new URL('../trace-worker.js', import.meta.url));
  let reqId = 0;
  const pending = new Map();
  worker.onmessage = (e) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    if (e.data.type === 'error') p.reject(new Error(e.data.message)); else p.resolve(e.data);
  };
  worker.onerror = (e) => { toast(`Cutter error: ${e.message}`, { alert: true }); };
  const call = (msg, transfer = []) => new Promise((resolve, reject) => {
    const id = ++reqId;
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...msg, id }, transfer);
  });

  // ---------- state ----------
  const S = {
    source: null,         // { kind: 'new'|'existing'|'uncut', id?, title, kindText, place, blob? }
    bitmap: null,         // display bitmap
    imgW: 0, imgH: 0,
    mode: 'dark', threshold: 128, color: [17, 17, 17], tolerance: 60, minArea: 40, clean: true,
    region: null,
    pieces: [],           // { key, ids, x0, x1, x, y, w, h, label }
    selected: new Set(),
    tool: 'select',
    view: 'photo',
    zoom: 1,
    maskCanvas: null,
    tray: [],             // { key, ch, lc, d, w, h, url }
  };
  let pieceKey = 0;

  // ---------- 1. source ----------
  const srcSection = h('section', { 'aria-label': 'Source' });
  const newPhoto = h('input', { type: 'file', accept: 'image/*', id: 'ws-photo' });
  const newTitle = h('input', { id: 'ws-title', maxLength: 80, placeholder: 'e.g. Las Fritas', autocomplete: 'off' });
  const newKind = h('input', { id: 'ws-kind', maxLength: 80, placeholder: 'e.g. Tiled shopfront sign', autocomplete: 'off' });
  const newPlace = h('input', { id: 'ws-place', maxLength: 80, placeholder: 'e.g. El Born', autocomplete: 'off' });
  const existingList = h('div', { class: 'opts' });
  const uncutList = h('div', { class: 'opts' });
  const srcStatus = h('p', { class: 'label', role: 'status' });

  srcSection.append(
    h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('h2', { class: 'label', style: { margin: 0 } }, '1 · Choose a photo'),
      h('button', { type: 'button', onclick: () => { token.clear(); location.reload(); } }, 'Lock workshop')),
    h('div', { class: 'src-pick' },
      h('div', {},
        h('span', { class: 'label muted' }, 'New source photo'),
        newPhoto,
        h('label', { class: 'field', for: 'ws-title' }, h('span', { class: 'label' }, 'Title'), newTitle),
        h('label', { class: 'field', for: 'ws-kind' }, h('span', { class: 'label' }, 'Kind'), newKind),
        h('label', { class: 'field', for: 'ws-place' }, h('span', { class: 'label' }, 'Place'), newPlace),
        h('div', { class: 'row' },
          h('button', { type: 'button', onclick: useNew }, 'Start cutting'),
          h('button', { type: 'button', onclick: saveUncut }, 'Save as not yet cut'))),
      h('div', {}, h('span', { class: 'label muted' }, 'Add letters to a source'), existingList),
      h('div', {}, h('span', { class: 'label muted' }, 'Photographed, not yet cut'), uncutList)),
    srcStatus);

  function renderLists() {
    const { sources, uncut } = state.archive;
    existingList.replaceChildren(...(sources.length ? sources.map((s) => h('div', { class: 'row', style: { flexWrap: 'nowrap' } },
      h('button', { type: 'button', style: { flex: 1 }, onclick: () => useExisting(s) }, `N° ${s.n} ${s.title}`, h('span', { class: 'muted' }, `${lettersOf(s.id).length}`)),
      h('button', { type: 'button', 'aria-label': `Delete source ${s.title}`, onclick: () => deleteSource(s) }, '×'))) : [h('span', { class: 'label muted' }, 'None yet')]));
    uncutList.replaceChildren(...(uncut.length ? uncut.map((u) => h('div', { class: 'row', style: { flexWrap: 'nowrap' } },
      h('button', { type: 'button', style: { flex: 1 }, onclick: () => useUncut(u) }, u.title, h('span', { class: 'muted' }, 'cut')),
      h('button', { type: 'button', 'aria-label': `Delete ${u.title}`, onclick: () => deleteUncut(u) }, '×'))) : [h('span', { class: 'label muted' }, 'None')]));
  }

  async function readNewPhoto() {
    const f = newPhoto.files[0];
    if (!f) throw new Error('Choose a photo');
    if (!newTitle.value.trim()) { newTitle.focus(); throw new Error('Add a title'); }
    return preparePhoto(f);
  }

  async function useNew() {
    try {
      srcStatus.textContent = 'Preparing photo…';
      const p = await readNewPhoto();
      S.source = { kind: 'new', title: newTitle.value.trim(), kindText: newKind.value.trim(), place: newPlace.value.trim(), blob: p.blob };
      await openImage(p.blob);
    } catch (err) { srcStatus.textContent = err.message; }
  }

  async function saveUncut() {
    try {
      srcStatus.textContent = 'Uploading…';
      const p = await readNewPhoto();
      const fd = new FormData();
      fd.append('photo', p.blob, fileName(p.blob));
      fd.append('title', newTitle.value);
      fd.append('kind', newKind.value);
      fd.append('place', newPlace.value);
      await api('uncut', { method: 'POST', body: fd, admin: true });
      newPhoto.value = ''; newTitle.value = ''; newKind.value = ''; newPlace.value = '';
      srcStatus.textContent = 'Saved to "photographed, not yet cut"';
      await loadArchive({ force: true });
    } catch (err) { srcStatus.textContent = err.message; }
  }

  async function useExisting(s) {
    S.source = { kind: 'existing', id: s.id, title: s.title };
    await openFromUrl(s.photo);
  }
  async function useUncut(u) {
    S.source = { kind: 'uncut', id: u.id, title: u.title, kindText: u.kind || '', place: u.place || '' };
    await openFromUrl(u.photo);
  }
  async function openFromUrl(key) {
    if (!key) { srcStatus.textContent = 'This source has no photo'; return; }
    try {
      srcStatus.textContent = 'Loading photo…';
      const res = await fetch(photoUrl(key));
      if (!res.ok) throw new Error('Photo not found in storage');
      await openImage(await res.blob());
    } catch (err) { srcStatus.textContent = err.message; }
  }

  async function deleteSource(s) {
    const n = lettersOf(s.id).length;
    if (!confirm(`Delete source "${s.title}" with its photo and ${n} letters? This cannot be undone.`)) return;
    try {
      await api(`sources/${encodeURIComponent(s.id)}`, { method: 'DELETE', admin: true });
      if (S.source?.id === s.id) resetCutter();
      toast('Source deleted');
      await loadArchive({ force: true });
    } catch (err) { toast(err.message, { alert: true }); }
  }
  async function deleteUncut(u) {
    if (!confirm(`Delete the photo "${u.title}"? This cannot be undone.`)) return;
    try {
      await api(`uncut/${encodeURIComponent(u.id)}`, { method: 'DELETE', admin: true });
      if (S.source?.id === u.id) resetCutter();
      await loadArchive({ force: true });
    } catch (err) { toast(err.message, { alert: true }); }
  }

  // ---------- 2. cutter ----------
  const cutSection = h('section', { 'aria-label': 'Cut letters', hidden: true });
  const canvas = h('canvas', { 'aria-label': 'Photo. Select shapes and type a character to label them' });
  const wrap = h('div', { class: 'cut-canvas-wrap', tabindex: '0' }, canvas);
  const cutTitle = h('h2', { class: 'label', style: { margin: 0 } });
  const stat = h('p', { class: 'label stat', role: 'status' });
  const seg = (name, opts, get, set) => {
    const el = h('div', { class: 'seg', role: 'group', 'aria-label': name },
      ...opts.map(([v, label]) => h('button', { type: 'button', dataset: { v }, onclick: () => { set(v); sync(); } }, label)));
    const sync = () => { for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.v === get())); };
    sync();
    return { el, sync };
  };
  const modeSeg = seg('Segmentation', [['dark', 'Dark'], ['light', 'Light'], ['colour', 'Colour']], () => S.mode, (v) => {
    S.mode = v;
    if (v === 'colour') { setTool('pick'); stat.textContent = 'Click the letter colour in the photo'; } else resegment();
  });
  const toolSeg = seg('Tool', [['select', 'Select'], ['region', 'Region'], ['split', 'Split'], ['pick', 'Pick colour']], () => S.tool, (v) => setTool(v));
  const viewSeg = seg('View', [['photo', 'Photo'], ['mask', 'Mask']], () => S.view, (v) => { S.view = v; draw(); });
  const thr = h('input', { type: 'range', min: 1, max: 254, value: 128, 'aria-label': 'Threshold' });
  const thrOut = h('span', { class: 'label' });
  const tol = h('input', { type: 'range', min: 5, max: 200, value: 60, 'aria-label': 'Colour tolerance' });
  const tolOut = h('span', { class: 'label' });
  const minA = h('input', { type: 'range', min: 4, max: 3000, value: 40, 'aria-label': 'Minimum shape size' });
  const minOut = h('span', { class: 'label' });
  const cleanBox = h('input', { type: 'checkbox', checked: true, id: 'ws-clean' });
  const zoom = h('input', { type: 'range', min: 1, max: 6, step: 0.25, value: 1, 'aria-label': 'Zoom' });
  const swatch = h('span', { style: { display: 'inline-block', width: '18px', height: '18px', border: '1px solid' } });
  const charIn = h('input', { id: 'ws-char', maxLength: 1, style: { width: '48px', fontSize: '18px', textAlign: 'center' }, autocomplete: 'off', 'aria-label': 'Character' });
  const lcBox = h('input', { type: 'checkbox', id: 'ws-lc' });

  const ctrl = (label, input, out) => h('label', { class: 'group' }, h('span', { class: 'row label', style: { justifyContent: 'space-between' } }, label, out), input);
  const side = h('div', { class: 'cut-side' },
    h('div', { class: 'group' }, h('span', { class: 'label' }, 'Tool'), toolSeg.el),
    h('div', { class: 'group' }, h('span', { class: 'label' }, 'Letters are'), h('div', { class: 'row' }, modeSeg.el, swatch)),
    ctrl('Threshold', thr, thrOut),
    ctrl('Colour tolerance', tol, tolOut),
    ctrl('Min size', minA, minOut),
    h('label', { class: 'row label', for: 'ws-clean' }, cleanBox, 'Clean specks'),
    h('div', { class: 'group' }, h('span', { class: 'label' }, 'View'), h('div', { class: 'row' }, viewSeg.el, h('button', { type: 'button', onclick: () => { S.region = null; resegment(); } }, 'Clear region'))),
    ctrl('Zoom', zoom, h('span', {})),
    h('hr'),
    h('div', { class: 'group' }, h('span', { class: 'label' }, 'Selected shapes'),
      h('div', { class: 'row' },
        h('label', { class: 'field', for: 'ws-char' }, charIn),
        h('label', { class: 'row label', for: 'ws-lc' }, lcBox, 'Lowercase'),
        h('button', { type: 'button', onclick: () => labelSelected(charIn.value, lcBox.checked) }, 'Label')),
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: mergeSelected }, 'Merge'),
        h('button', { type: 'button', onclick: ignoreSelected }, 'Ignore'),
        h('button', { type: 'button', onclick: autoNext, title: 'Select the next unlabelled shape (Tab)' }, 'Next'))),
    h('p', { class: 'label muted' }, 'Click a shape, then type its character: a → lowercase, A → uppercase. Shift-click to select several, Merge joins them (i + dot). Split cuts touching letters.'));
  cutSection.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } }, cutTitle, stat), h('div', { class: 'cutter' }, wrap, side));

  function setTool(v) { S.tool = v; toolSeg.sync(); canvas.style.cursor = v === 'select' ? 'pointer' : 'crosshair'; }

  async function openImage(blob) {
    const display = await createImageBitmap(blob);
    const forWorker = await createImageBitmap(blob);
    S.bitmap?.close?.();
    S.bitmap = display;
    S.imgW = display.width;
    S.imgH = display.height;
    S.region = null; S.pieces = []; S.selected.clear(); S.maskCanvas = null;
    const res = await call({ type: 'load', bitmap: forWorker }, [forWorker]);
    S.threshold = res.otsu;
    thr.value = res.otsu;
    S.minArea = Math.max(12, Math.round(S.imgW * S.imgH * 0.00002));
    minA.value = S.minArea;
    cutSection.hidden = false;
    traySection.hidden = false;
    cutTitle.textContent = `2 · Cut · ${S.source.title}${S.source.kind === 'new' ? ' (new source)' : ''}`;
    srcStatus.textContent = '';
    syncOutputs();
    await resegment();
    cutSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    wrap.focus({ preventScroll: true });
  }

  function resetCutter() {
    S.source = null; S.pieces = []; S.selected.clear();
    cutSection.hidden = true;
    traySection.hidden = !S.tray.length;
  }

  function syncOutputs() {
    thrOut.textContent = thr.value;
    tolOut.textContent = tol.value;
    minOut.textContent = `${minA.value} px`;
    swatch.style.background = `rgb(${S.color.join(',')})`;
    thr.disabled = S.mode === 'colour';
    tol.disabled = S.mode !== 'colour';
  }

  let segTimer = 0;
  let segSeq = 0;
  function queueSegment() { clearTimeout(segTimer); segTimer = setTimeout(resegment, 140); }
  async function resegment() {
    syncOutputs();
    if (!S.bitmap) return;
    const my = ++segSeq;
    stat.textContent = 'Finding shapes…';
    try {
      const res = await call({ type: 'segment', mode: S.mode, threshold: Number(thr.value), color: S.color, tolerance: Number(tol.value), minArea: Number(minA.value), region: S.region, clean: cleanBox.checked });
      if (my !== segSeq) return;
      S.pieces = res.comps.map((c) => ({ key: ++pieceKey, ids: [c.id], x0: null, x1: null, x: c.x, y: c.y, w: c.w, h: c.h, label: null }));
      S.selected.clear();
      buildMask(res.mask);
      stat.textContent = `${res.total} shapes${res.tooMany ? ' · too many, showing the largest 800 · raise min size or set a region' : ''}`;
      draw();
    } catch (err) { stat.textContent = err.message; }
  }
  for (const el of [thr, tol, minA]) el.addEventListener('input', () => { syncOutputs(); queueSegment(); });
  cleanBox.addEventListener('change', resegment);
  zoom.addEventListener('input', () => { S.zoom = Number(zoom.value); draw(); });

  function buildMask(mask) {
    const c = new OffscreenCanvas(S.imgW, S.imgH);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S.imgW, S.imgH);
    const d = img.data;
    for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
      if (mask[p]) { d[i] = 17; d[i + 1] = 17; d[i + 2] = 17; } else { d[i] = 241; d[i + 1] = 238; d[i + 2] = 230; }
      d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    S.maskCanvas = c;
  }

  // ---------- drawing ----------
  let scale = 1;
  // At zoom 1 the photo fills the width; tall photos scroll inside the frame.
  function fitScale() { return Math.min(Math.max(200, wrap.clientWidth - 2) / S.imgW, 4); }
  function draw() {
    if (!S.bitmap) return;
    scale = fitScale() * S.zoom;
    const dpr = devicePixelRatio || 1;
    const cw = Math.round(S.imgW * scale);
    const ch = Math.round(S.imgH * scale);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#F5E6D3';
    ctx.fillRect(0, 0, S.imgW, S.imgH);
    ctx.drawImage(S.view === 'mask' && S.maskCanvas ? S.maskCanvas : S.bitmap, 0, 0);
    const px = 1 / scale;
    if (S.region) {
      ctx.strokeStyle = '#1F3FBF'; ctx.lineWidth = 2 * px; ctx.setLineDash([6 * px, 4 * px]);
      ctx.strokeRect(S.region.x, S.region.y, S.region.w, S.region.h);
      ctx.setLineDash([]);
    }
    ctx.font = `500 ${12 * px}px "IBM Plex Mono", monospace`;
    ctx.textBaseline = 'bottom';
    for (const p of S.pieces) {
      const sel = S.selected.has(p.key);
      ctx.lineWidth = (sel ? 3 : p.label ? 2 : 1) * px;
      ctx.strokeStyle = sel ? '#111111' : '#1F3FBF';
      ctx.strokeRect(p.x - 1, p.y - 1, p.w + 2, p.h + 2);
      if (p.label) {
        const t = p.label.lc ? p.label.ch.toLowerCase() : p.label.ch;
        const tw = ctx.measureText(t).width + 6 * px;
        ctx.fillStyle = '#1F3FBF';
        ctx.fillRect(p.x - 1, p.y - 1 - 16 * px, tw, 16 * px);
        ctx.fillStyle = '#F5E6D3';
        ctx.fillText(t, p.x - 1 + 3 * px, p.y - 1 - 2 * px);
      }
    }
    if (dragRect) {
      ctx.strokeStyle = '#1F3FBF'; ctx.lineWidth = 1 * px;
      ctx.strokeRect(dragRect.x, dragRect.y, dragRect.w, dragRect.h);
    }
  }
  const ro = new ResizeObserver(() => draw());
  ro.observe(wrap);

  // ---------- canvas interaction ----------
  let dragRect = null;
  let dragStart = null;
  const toImg = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  const pieceAt = (pt) => {
    let best = null;
    for (const p of S.pieces) {
      if (pt.x >= p.x - 2 && pt.x <= p.x + p.w + 2 && pt.y >= p.y - 2 && pt.y <= p.y + p.h + 2) {
        if (!best || p.w * p.h < best.w * best.h) best = p;
      }
    }
    return best;
  };

  canvas.addEventListener('pointerdown', async (e) => {
    if (!S.bitmap || e.button !== 0) return;
    const pt = toImg(e);
    wrap.focus({ preventScroll: true });
    if (S.tool === 'region') {
      dragStart = pt; dragRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (S.tool === 'pick') {
      const res = await call({ type: 'pixel', x: Math.round(pt.x), y: Math.round(pt.y) });
      S.color = res.rgb; S.mode = 'colour'; modeSeg.sync(); setTool('select');
      await resegment();
      return;
    }
    const p = pieceAt(pt);
    if (S.tool === 'split') {
      if (!p) { stat.textContent = 'Click inside a shape to split it'; return; }
      const res = await call({ type: 'split', piece: { ids: p.ids, x0: p.x0, x1: p.x1 }, at: pt.x });
      if (res.parts.length < 2) { stat.textContent = 'Nothing to split there'; return; }
      const i = S.pieces.indexOf(p);
      const parts = res.parts.map((q) => ({ key: ++pieceKey, ...q, label: null }));
      S.pieces.splice(i, 1, ...parts);
      dropTray(p.key);
      S.selected = new Set([parts[0].key]);
      stat.textContent = 'Split · keep clicking to split more, or switch to Select';
      draw();
      return;
    }
    if (!p) { S.selected.clear(); draw(); return; }
    if (e.shiftKey || e.metaKey) {
      if (S.selected.has(p.key)) S.selected.delete(p.key); else S.selected.add(p.key);
    } else S.selected = new Set([p.key]);
    if (p.label) { charIn.value = p.label.ch; lcBox.checked = p.label.lc; }
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragStart) return;
    const pt = toImg(e);
    dragRect = { x: Math.min(dragStart.x, pt.x), y: Math.min(dragStart.y, pt.y), w: Math.abs(pt.x - dragStart.x), h: Math.abs(pt.y - dragStart.y) };
    draw();
  });
  canvas.addEventListener('pointerup', () => {
    if (!dragStart) return;
    const r = dragRect;
    dragStart = null; dragRect = null;
    if (r && r.w > 8 && r.h > 8) { S.region = r; setTool('select'); zoomTo(r); resegment(); } else draw();
  });

  // Zoom so a rectangle (image px) fills the view, then scroll to it.
  function zoomTo(r) {
    const f = fitScale();
    const want = Math.min((wrap.clientWidth * 0.92) / (r.w * f), (wrap.clientHeight * 0.92) / (r.h * f));
    S.zoom = Math.max(1, Math.min(Number(zoom.max), Math.round(want * 4) / 4));
    zoom.value = S.zoom;
    draw();
    wrap.scrollTo({ left: r.x * scale - (wrap.clientWidth - r.w * scale) / 2, top: r.y * scale - 20 });
  }

  wrap.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Tab') { if (S.pieces.length) { e.preventDefault(); autoNext(e.shiftKey); } return; }
    if (e.key === 'Escape') { S.selected.clear(); draw(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); ignoreSelected(); return; }
    if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key) && S.selected.size) {
      e.preventDefault();
      // Uppercase if the key itself is uppercase or Shift is held (Caps Lock gives an uppercase key).
      const lc = !(e.shiftKey || e.key !== e.key.toLowerCase());
      labelSelected(e.key, lc).then(() => autoNext());
    }
  });

  function selectedPieces() { return S.pieces.filter((p) => S.selected.has(p.key)); }

  function mergeSelected() {
    const ps = selectedPieces();
    if (ps.length < 2) { stat.textContent = 'Shift-click two or more shapes to merge'; return null; }
    const ids = [...new Set(ps.flatMap((p) => p.ids))];
    const x0s = ps.map((p) => p.x0); const x1s = ps.map((p) => p.x1);
    const merged = {
      key: ++pieceKey, ids,
      x0: x0s.includes(null) ? null : Math.min(...x0s),
      x1: x1s.includes(null) ? null : Math.max(...x1s),
      x: Math.min(...ps.map((p) => p.x)), y: Math.min(...ps.map((p) => p.y)),
      w: 0, h: 0, label: null,
    };
    merged.w = Math.max(...ps.map((p) => p.x + p.w)) - merged.x;
    merged.h = Math.max(...ps.map((p) => p.y + p.h)) - merged.y;
    for (const p of ps) dropTray(p.key);
    const at = S.pieces.indexOf(ps[0]);
    S.pieces = S.pieces.filter((p) => !S.selected.has(p.key));
    S.pieces.splice(Math.min(at, S.pieces.length), 0, merged);
    S.selected = new Set([merged.key]);
    draw();
    return merged;
  }

  function ignoreSelected() {
    if (!S.selected.size) return;
    for (const k of S.selected) dropTray(k);
    S.pieces = S.pieces.filter((p) => !S.selected.has(p.key));
    S.selected.clear();
    draw();
  }

  function autoNext(back = false) {
    const list = S.pieces.filter((p) => !p.label);
    if (!list.length) { stat.textContent = 'All shapes labelled or ignored'; return; }
    const cur = S.pieces.find((p) => S.selected.has(p.key));
    let idx = cur ? list.indexOf(cur) : -1;
    if (idx < 0) {
      // Continue reading order after the current piece.
      idx = cur ? list.findIndex((p) => (p.y > cur.y + cur.h / 2) || (Math.abs(p.y - cur.y) < cur.h / 2 && p.x > cur.x)) : 0;
      if (idx < 0) idx = 0;
    } else idx = (idx + (back ? -1 : 1) + list.length) % list.length;
    const p = list[idx];
    S.selected = new Set([p.key]);
    draw();
    // Scroll only if it is out of view, so the shapes under the pointer do not move.
    const vx = p.x * scale - wrap.scrollLeft; const vy = p.y * scale - wrap.scrollTop;
    const out = vx < 0 || vy < 0 || vx + p.w * scale > wrap.clientWidth || vy + p.h * scale > wrap.clientHeight;
    if (out) wrap.scrollTo({ left: p.x * scale - wrap.clientWidth / 2, top: p.y * scale - wrap.clientHeight / 2, behavior: 'smooth' });
  }

  async function labelSelected(raw, lc) {
    const chRaw = String(raw || '').trim().slice(0, 1);
    if (!chRaw) { charIn.focus(); stat.textContent = 'Type a character'; return; }
    const ch = chRaw.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const chFinal = /[ñçÑÇàáèéíïòóúüÀÁÈÉÍÏÒÓÚÜ]/.test(chRaw) ? chRaw.toUpperCase() : ch;
    if (!/^[A-Z0-9ÑÇÀÁÈÉÍÏÒÓÚÜ✿]$/u.test(chFinal)) { stat.textContent = 'Use A–Z, 0–9, Ñ, Ç, À–Ü or ✿'; return; }
    let ps = selectedPieces();
    if (!ps.length) { stat.textContent = 'Select a shape first'; return; }
    if (ps.length > 1) { const m = mergeSelected(); if (!m) return; ps = [m]; }
    const p = ps[0];
    const isLc = /[0-9]/.test(chFinal) ? false : Boolean(lc);
    p.label = { ch: chFinal, lc: isLc };
    draw();
    try {
      const res = await call({ type: 'trace', pieces: [{ key: p.key, ids: p.ids, x0: p.x0, x1: p.x1 }] });
      const t = res.letters[0];
      if (!t) { stat.textContent = 'Could not trace that shape'; p.label = null; draw(); return; }
      dropTray(p.key);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t.w} ${t.h}" width="${t.w}" height="${t.h}"><path fill="#000" fill-rule="evenodd" d="${t.d}"/></svg>`;
      S.tray.push({ key: p.key, ch: chFinal, lc: isLc, d: t.d, w: t.w, h: t.h, url: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) });
      renderTray();
      stat.textContent = `${isLc ? chFinal.toLowerCase() : chFinal} traced · ${S.tray.length} on the tray`;
      charIn.value = '';
    } catch (err) { stat.textContent = err.message; }
  }

  // ---------- 3. tray ----------
  const traySection = h('section', { 'aria-label': 'Traced letters', hidden: true });
  const trayEl = h('div', { class: 'tray' });
  const saveBtn = h('button', { type: 'button', class: 'primary', onclick: saveTray }, 'Save to archive');
  const trayStat = h('p', { class: 'label', role: 'status' });
  traySection.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', { class: 'label', style: { margin: 0 } }, '3 · Traced letters'), saveBtn), trayEl, trayStat);

  function dropTray(key) {
    const i = S.tray.findIndex((t) => t.key === key);
    if (i >= 0) { URL.revokeObjectURL(S.tray[i].url); S.tray.splice(i, 1); renderTray(); }
  }
  function renderTray() {
    saveBtn.disabled = !S.tray.length;
    saveBtn.textContent = S.tray.length ? `Save ${S.tray.length} to archive` : 'Save to archive';
    if (!S.tray.length) { trayEl.replaceChildren(h('span', { class: 'label muted' }, 'Label shapes to trace them here')); return; }
    trayEl.replaceChildren(...S.tray.map((t) => {
      const g = h('span', { class: 'glyph', 'aria-hidden': 'true' });
      g.style.setProperty('--m', `url("${t.url}")`);
      g.style.aspectRatio = `${t.w} / ${t.h}`;
      return h('div', { class: 't' }, g, h('span', { class: 'label' }, t.lc ? t.ch.toLowerCase() : t.ch),
        h('button', { type: 'button', 'aria-label': `Remove ${t.ch}`, onclick: () => {
          const p = S.pieces.find((x) => x.key === t.key); if (p) p.label = null;
          dropTray(t.key); draw();
        } }, 'Remove'));
    }));
  }

  async function saveTray() {
    if (!S.tray.length || !S.source) return;
    saveBtn.disabled = true;
    trayStat.textContent = 'Saving…';
    try {
      let srcId = S.source.id;
      if (S.source.kind === 'new' || S.source.kind === 'uncut') {
        const fd = new FormData();
        fd.append('title', S.source.title);
        fd.append('kind', S.source.kindText || '');
        fd.append('place', S.source.place || '');
        if (S.source.kind === 'new') fd.append('photo', S.source.blob, fileName(S.source.blob));
        else fd.append('fromUncut', S.source.id);
        const { source } = await api('sources', { method: 'POST', body: fd, admin: true });
        srcId = source.id;
        S.source = { kind: 'existing', id: source.id, title: source.title };
        cutTitle.textContent = `2 · Cut · ${source.title}`;
        newPhoto.value = ''; newTitle.value = ''; newKind.value = ''; newPlace.value = '';
      }
      let saved = 0;
      for (let i = 0; i < S.tray.length; i += 100) {
        const chunk = S.tray.slice(i, i + 100);
        const res = await api('letters', { method: 'POST', admin: true, body: { src: srcId, letters: chunk.map(({ ch, lc, d, w, h: hh }) => ({ ch, lc, d, w, h: hh })) } });
        saved += res.letters.length;
      }
      for (const t of S.tray) URL.revokeObjectURL(t.url);
      S.tray = [];
      for (const p of S.pieces) if (p.label) p.saved = true;
      S.pieces = S.pieces.filter((p) => !p.label);
      S.selected.clear();
      renderTray(); draw();
      trayStat.textContent = `Saved ${saved} letters to the archive`;
      toast(`${saved} letters saved`);
      await loadArchive({ force: true });
    } catch (err) {
      trayStat.textContent = err.message;
      if (err.status === 401) { token.clear(); toast('Token expired, reload to sign in again', { alert: true }); }
    } finally {
      saveBtn.disabled = !S.tray.length;
    }
  }

  // ---------- 4. finds ----------
  const findsSection = h('section', { 'aria-label': 'Finds waiting for review' });
  const findsList = h('div', { class: 'finds' });
  findsSection.append(h('div', { class: 'row', style: { justifyContent: 'space-between' } },
    h('h2', { class: 'label', style: { margin: 0 } }, '4 · Finds waiting for review'),
    h('button', { type: 'button', onclick: loadFinds }, 'Refresh')), findsList);
  const findUrls = [];

  async function loadFinds() {
    findsList.replaceChildren(h('p', { class: 'label muted' }, 'Loading…'));
    try {
      const { finds } = await api('finds', { admin: true });
      for (const u of findUrls.splice(0)) URL.revokeObjectURL(u);
      if (!finds.length) { findsList.replaceChildren(h('p', { class: 'label muted', style: { padding: '12px 0' } }, 'No finds waiting')); return; }
      findsList.replaceChildren(...finds.map((f) => {
        const img = h('img', { alt: f.title });
        api(`finds/${encodeURIComponent(f.id)}/photo`, { admin: true, raw: true })
          .then((r) => r.blob()).then((b) => { const u = URL.createObjectURL(b); findUrls.push(u); img.src = u; }).catch(() => {});
        return h('div', { class: 'find' }, img,
          h('div', { class: 'meta label' },
            h('span', { class: 't' }, f.title),
            h('span', {}, [f.place, f.geo ? `${f.geo.lat}, ${f.geo.lng}` : null].filter(Boolean).join(' · ') || '—'),
            f.note ? h('span', { class: 'muted', style: { textTransform: 'none' } }, f.note) : null,
            h('span', { class: 'muted' }, new Date(f.created).toLocaleString())),
          h('div', { class: 'row' },
            h('button', { type: 'button', onclick: async (e) => {
              e.target.disabled = true;
              try { await api(`finds/${encodeURIComponent(f.id)}/accept`, { method: 'POST', admin: true }); toast('Accepted · now in "not yet cut"'); await loadArchive({ force: true }); loadFinds(); } catch (err) { toast(err.message, { alert: true }); e.target.disabled = false; }
            } }, 'Accept'),
            h('button', { type: 'button', onclick: async (e) => {
              if (!confirm(`Reject "${f.title}"? Its photo is deleted.`)) return;
              e.target.disabled = true;
              try { await api(`finds/${encodeURIComponent(f.id)}`, { method: 'DELETE', admin: true }); loadFinds(); } catch (err) { toast(err.message, { alert: true }); e.target.disabled = false; }
            } }, 'Reject')));
      }));
    } catch (err) { findsList.replaceChildren(h('p', { class: 'label' }, err.message)); }
  }

  // ---------- start ----------
  root.replaceChildren(srcSection, cutSection, traySection, findsSection);
  renderLists();
  renderTray();
  loadFinds();
  const unsub = subscribe((what) => { if (what === 'archive') renderLists(); });
  const wantUncut = route.query.get('uncut');
  if (wantUncut) {
    const u = state.archive.uncut.find((x) => x.id === wantUncut);
    if (u) useUncut(u);
  }

  return () => {
    unsub();
    ro.disconnect();
    worker.terminate();
    for (const t of S.tray) URL.revokeObjectURL(t.url);
    for (const u of findUrls) URL.revokeObjectURL(u);
    S.bitmap?.close?.();
  };
}
