// Archive · List (was Discover): the city by source, and a way to send a find.
import { state, lettersOf, subscribe } from '../store.js';
import { h, glyph, toast, api, preparePhoto, fileName } from '../ui.js';
import { WEAK } from '../weak.js';

export function mount(main) {
  const list = h('div', { class: 'disc-list', role: 'list' });
  const root = h('div', { class: 'disc' },
    list,
    findForm());
  main.append(root);

  function render() {
    const { sources } = state.archive;
    if (!sources.length) {
      list.replaceChildren(h('p', { class: 'label muted', style: { padding: '14px 0' } }, 'No sources yet'));
      return;
    }
    list.replaceChildren(...sources.map((s) => {
      const ls = lettersOf(s.id);
      return h('a', { class: 'disc-row', role: 'listitem', href: `#/archive/${encodeURIComponent(s.id)}`, 'aria-label': `${s.title}, ${ls.length} letters. Open in archive` },
        h('span', { class: 'label' }, `N° ${s.n}`),
        h('span', { class: 'title' }, s.title, s.kind ? h('span', { class: 'label muted', style: { display: 'block', marginTop: '4px' } }, s.kind) : null),
        h('span', { class: 'few' }, ...[...ls.filter((l) => !WEAK.has(l.id)), ...ls.filter((l) => WEAK.has(l.id))].slice(0, 6).map((l) => glyph(l))),
        h('span', { class: 'label place' }, s.place || '—'),
        h('span', { class: 'label num' }, `${ls.length}`));
    }));
  }

  render();
  return subscribe((what) => { if (what === 'archive') render(); });
}

export function findForm() {
  const preview = h('img', { class: 'preview', alt: '', hidden: true });
  const photo = h('input', { type: 'file', name: 'photo', accept: 'image/*', required: true, id: 'find-photo' });
  const title = h('input', { name: 'title', required: true, maxLength: 80, placeholder: 'What is it? e.g. Ferreteria sign', id: 'find-title', autocomplete: 'off' });
  const place = h('input', { name: 'place', maxLength: 80, placeholder: 'Street or neighbourhood', id: 'find-place', autocomplete: 'off' });
  const note = h('input', { name: 'note', maxLength: 280, placeholder: 'Optional note', id: 'find-note', autocomplete: 'off' });
  const geo = h('input', { type: 'checkbox', id: 'find-geo' });
  const geoStat = h('span', { class: 'label muted' });
  const submit = h('button', { type: 'submit', class: 'primary' }, 'Send find');
  const status = h('p', { class: 'label w12', role: 'status' });
  let coords = null;
  let prepared = null;

  photo.addEventListener('change', async () => {
    prepared = null;
    preview.hidden = true;
    const f = photo.files[0];
    if (!f) return;
    status.textContent = 'Preparing photo…';
    try {
      prepared = await preparePhoto(f);
      if (preview.src) URL.revokeObjectURL(preview.src);
      preview.src = URL.createObjectURL(prepared.blob);
      preview.hidden = false;
      status.textContent = '';
      if (!title.value) title.focus();
    } catch (err) {
      photo.value = '';
      status.textContent = err.message;
    }
  });

  geo.addEventListener('change', () => {
    coords = null;
    if (!geo.checked) { geoStat.textContent = ''; return; }
    if (!navigator.geolocation) { geoStat.textContent = 'Location not available'; geo.checked = false; return; }
    geoStat.textContent = 'Locating…';
    navigator.geolocation.getCurrentPosition(
      (p) => { coords = { lat: p.coords.latitude, lng: p.coords.longitude }; geoStat.textContent = `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`; },
      () => { geo.checked = false; geoStat.textContent = 'Location not shared'; },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  });

  const form = h('form', { class: 'find-form', novalidate: true },
    h('h2', {}, 'Send a find'),
    h('label', { class: 'field w6', for: 'find-photo' }, h('span', {}, 'Photo'), photo),
    h('div', { class: 'w6' }, preview),
    h('label', { class: 'field w6', for: 'find-title' }, h('span', {}, 'Title'), title),
    h('label', { class: 'field w6', for: 'find-place' }, h('span', {}, 'Place'), place),
    h('label', { class: 'field w12', for: 'find-note' }, h('span', {}, 'Note'), note),
    h('div', { class: 'row w12' }, h('label', { class: 'row', for: 'find-geo' }, geo, 'Mark my location'), geoStat),
    h('div', { class: 'row w12' }, submit),
    status);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!photo.files[0]) { status.textContent = 'Add a photo'; photo.focus(); return; }
    if (!prepared) { status.textContent = 'Photo is still being prepared'; return; }
    if (!title.value.trim()) { status.textContent = 'Add a title'; title.focus(); return; }
    const fd = new FormData();
    fd.append('photo', prepared.blob, fileName(prepared.blob, 'find'));
    fd.append('title', title.value);
    fd.append('place', place.value);
    fd.append('note', note.value);
    if (coords) { fd.append('lat', coords.lat); fd.append('lng', coords.lng); }
    submit.disabled = true;
    status.textContent = 'Sending…';
    try {
      await api('finds', { method: 'POST', body: fd });
      form.reset();
      if (preview.src) URL.revokeObjectURL(preview.src);
      preview.removeAttribute('src');
      preview.hidden = true;
      prepared = null; coords = null; geoStat.textContent = '';
      status.textContent = 'Received. It joins the archive after review.';
      toast('Find received');
    } catch (err) {
      status.textContent = err.message;
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}
