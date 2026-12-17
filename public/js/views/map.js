// Map: "Plànol de lletres". Every photo stands at the place it was taken (GPS, rounded to 50 m),
// with its own letters standing on the ground. One canvas, letters drawn from the glyph pack.
// The plan is turned 45° so the Eixample grid runs square to the screen and the sea lies below.
// Three steps: city (one letter per place, barri names set in that barri's letters), barri (a row
// of letters per place), close (all letters, each one a link). Type one character to light every
// copy of it; type a word to walk it: the nearest places that gave each letter, in order.
// Nothing is invented: a name borrows real letters from nearby places or the archive; only a character
// the archive never collected is a gap. Photos without GPS sit in a tray.
import { state, subscribe, COLOURS, LABEL_COLOURS, setCompLines } from '../store.js';
import { openFinder } from './viewfinder.js';
import { h, glyph, metrics, plural } from '../ui.js';
import { paths, loadPack } from '../glyphpack.js';
import { INCOMPLETE } from '../incomplete.js';
import { WEAK } from '../weak.js';

const C0 = [430500, 4583500];               // turn the plan around central Barcelona (UTM 31N metres)
const COS = Math.SQRT1_2, SIN = Math.SQRT1_2; // 45°: north-east runs to the right, the sea below
const BARRI = 0.32, CLOSE = 1.1;             // px per metre where the barri and close steps begin
const ZMIN = 0.05, ZMAX = 4;
const MONO = '10px "IBM Plex Mono", ui-monospace, monospace';
const LEAD = (l) => !INCOMPLETE.has(l.id) && !WEAK.has(l.id);
const SHORT = {
  'el Parc i la Llacuna del Poblenou': 'POBLENOU', "la Dreta de l'Eixample": 'EIXAMPLE', 'el Barri Gòtic': 'GÒTIC',
  'Sant Pere, Santa Caterina i la Ribera': 'RIBERA', "el Camp d'en Grassot i Gràcia Nova": 'GRÀCIA NOVA',
  "l'Antiga Esquerra de l'Eixample": 'ESQUERRA', 'Provençals del Poblenou': 'PROVENÇALS',
  'la Vila Olímpica del Poblenou': 'VILA OLÍMPICA', 'Diagonal Mar i el Front Marítim del Poblenou': 'DIAGONAL MAR',
};
const COAST = new Set(['la Marina del Prat Vermell', 'la Marina de Port', 'el Poble-sec', 'el Barri Gòtic', 'la Barceloneta',
  'la Vila Olímpica del Poblenou', 'el Poblenou', 'Diagonal Mar i el Front Marítim del Poblenou', 'el Besòs i el Maresme']);
const shortName = (n) => SHORT[n] || n.replace(/^(el |la |l'|els |les )/i, '').toUpperCase();
// a character as the archive stores it: accents dropped, Ñ and Ç kept
// Ñ and Ç are always themselves; an accented vowel uses its own cut when the archive has one, else the plain vowel.
let haveChars = null, haveN = -1;
const have = (u) => {
  if (haveN !== state.archive.letters.length) { haveChars = new Set(state.archive.letters.map((l) => l.ch)); haveN = state.archive.letters.length; }
  return haveChars.has(u);
};
const key = (ch) => {
  const u = ch.toUpperCase();
  if (/[ÑÇ]/.test(u)) return u;
  if (/[ÀÁÈÉÍÏÒÓÚÜ]/.test(u) && have(u)) return u;
  return u.normalize('NFD').replace(/[̀-ͯ]/g, '');
};
const turn = ([x, y]) => [COS * (x - C0[0]) + SIN * (y - C0[1]), SIN * (x - C0[0]) - COS * (y - C0[1])];

let geo = null;
const loadGeo = () => geo || (geo = fetch('/data/barris.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('map data')))));
let view = null;

export function mount(main, route0) {
  const canvas = h('canvas', { class: 'map-canvas', tabindex: '0', role: 'img', 'aria-label': 'Map of Barcelona with the letters found at each place' });
  const input = h('input', { class: 'map-q', type: 'text', maxlength: '24', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'Type a letter or a word', 'aria-label': 'Light a letter, or walk a word across the city' });
  const info = h('span', { class: 'label' });
  const status = h('span', { class: 'label muted', 'aria-live': 'polite' });
  const walk = h('div', { class: 'map-walk', hidden: true });
  const tray = h('div', { class: 'map-tray' });
  const list = h('nav', { class: 'sr-only', 'aria-label': 'Places on the map' });
  const zoomBtn = (label, f, name) => h('button', { type: 'button', class: 'map-zoom', 'aria-label': name, onclick: () => zoomBy(f) }, label);
  const root = h('div', { class: 'map-page' },
    canvas,
    h('div', { class: 'map-head' }, info, h('label', { class: 'map-search' }, input), status),
    h('div', { class: 'map-zooms' }, zoomBtn('+', 1.6, 'Zoom in'), zoomBtn('−', 1 / 1.6, 'Zoom out')),
    tray, walk,
    h('p', { class: 'map-credit label muted' }, h('span', { class: 'wide' }, 'Neighbourhood outlines: '), 'Ajuntament de Barcelona, CC BY 4.0'),
    list);
  main.append(root);

  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, dpr = 1;
  let cam = { x: 0, y: 0, z: 0.3 };
  let places = [], barris = [], sea = null, names = [], unplaced = [];
  let layout = null, layoutZ = 0;
  let hover = null, q = '', walked = null, filterCh = null;
  let frame = 0, anim = 0;

  // ---------- data ----------

  function build() {
    const srcs = state.archive.sources;
    const byKey = new Map();
    unplaced = [];
    for (const s of srcs) {
      const ls = state.archive.letters.filter((l) => l.src === s.id);
      if (!s.at) { unplaced.push({ s, ls }); continue; }
      const k = s.at.join();
      if (!byKey.has(k)) {
        const [x, y] = turn(s.at);
        byKey.set(k, { x, y, sources: [], letters: [], barri: s.place });
      }
      const p = byKey.get(k);
      p.sources.push(s);
      p.letters.push(...ls);
    }
    places = [...byKey.values()].filter((p) => p.letters.length);
    for (const p of places) {
      p.sources.sort((a, b) => a.n.localeCompare(b.n));
      const rank = (l) => (LEAD(l) ? 0 : 2) + (l.lc ? 1 : 0);
      p.letters.sort((a, b) => rank(a) - rank(b) || b.h - a.h);
      p.label = `N° ${p.sources[0].n}${p.sources.length > 1 ? ` +${p.sources.length - 1} photos` : ''}`;
    }
    places.sort((a, b) => b.letters.length - a.letters.length);
    // barri names: first the letters that barri gave, then the nearest places' letters, then the
    // whole archive. Every letter is a real cut; only a character the archive never collected is a gap.
    names = barris.filter((b) => places.some((p) => p.barri === b.name)).map((b) => {
      const home = places.filter((p) => p.barri === b.name);
      const hx = home.reduce((t, p) => t + p.x, 0) / home.length, hy = home.reduce((t, p) => t + p.y, 0) / home.length;
      const used = new Set();
      const word = [...shortName(b.name)].map((ch) => {
        if (ch === ' ') return { space: true };
        const l = borrow(key(ch), false, hx, hy, (p) => p.barri === b.name, used);
        return { l, ch };
      });
      const letters = word.filter((u) => !u.space);
      return { b, word, mono: letters.filter((u) => u.l).length < letters.length / 2 };
    });
    tray.replaceChildren(
      h('span', { class: 'label' }, `Sense lloc · ${unplaced.length}`),
      ...unplaced.filter((u) => u.ls.length).map(({ s, ls }) => h('a', { href: `#/archive/${encodeURIComponent(s.id)}`, title: `N° ${s.n} · ${s.title} · no location` },
        glyph(ls.find((l) => !l.lc && LEAD(l)) || ls[0], { height: 30 }))));
    const byBarri = new Map();
    for (const p of places) for (const s of p.sources) (byBarri.get(p.barri) || byBarri.set(p.barri, []).get(p.barri)).push(s);
    list.replaceChildren(...[...byBarri].map(([b, ss]) => h('div', {}, h('h2', {}, b),
      h('ul', {}, ...ss.map((s) => h('li', {}, h('a', { href: `#/archive/${encodeURIComponent(s.id)}` }, `N° ${s.n} ${s.title}`)))))));
    info.textContent = `Map · ${plural(places.length, 'place')} · ${state.archive.sources.length - unplaced.length} photos located`;
    layoutZ = 0;
  }

  function shapes(data) {
    barris = data.barris.map((b) => ({ ...b, rings: b.rings.map((r) => r.map(turn)) }));
    // The sea: below the city's lowest edge, between the two river mouths. Read from the outlines,
    // as the lower envelope of every neighbourhood ring in the turned plan.
    // Only the neighbourhoods on the water count (so the sea never climbs the river borders), and the
    // envelope is sampled along every edge, not only at corners, so long straight stretches count.
    const coast = barris.filter((b) => COAST.has(b.name));
    const pts = coast.flatMap((b) => b.rings.flat());
    const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
    const step = 40, low = new Map();
    const put = (i, y) => { if (!low.has(i) || low.get(i) < y) low.set(i, y); };
    for (const b of coast) for (const r of b.rings) r.forEach((a, k) => {
      const c = r[(k + 1) % r.length];
      const [ax, bx] = a[0] < c[0] ? [a, c] : [c, a];
      for (let i = Math.ceil((ax[0] - x0) / step); i <= Math.floor((bx[0] - x0) / step); i++) {
        const x = x0 + i * step, t = bx[0] === ax[0] ? 0 : (x - ax[0]) / (bx[0] - ax[0]);
        put(i, ax[1] + t * (bx[1] - ax[1]));
      }
    });
    const edge = [...low].sort((a, b) => a[0] - b[0]).map(([i, y]) => [x0 + i * step, y]);
    sea = { edge, x0, x1 };
  }

  // ---------- camera ----------

  const toScreen = (x, y) => [W / 2 + (x - cam.x) * cam.z, H / 2 + (y - cam.y) * cam.z];
  const toWorld = (sx, sy) => [cam.x + (sx - W / 2) / cam.z, cam.y + (sy - H / 2) / cam.z];
  const level = () => (cam.z >= CLOSE ? 2 : cam.z >= BARRI ? 1 : 0);

  function frameAll() {
    // open on where the photos are, not on the whole city: the densest 85% of places
    if (!places.length) return;
    const xs = places.map((p) => p.x).sort((a, b) => a - b), ys = places.map((p) => p.y).sort((a, b) => a - b);
    const cut = Math.floor(places.length * 0.075);
    const bx = [xs[cut], xs[xs.length - 1 - cut]], by = [ys[cut], ys[ys.length - 1 - cut]];
    cam.x = (bx[0] + bx[1]) / 2; cam.y = (by[0] + by[1]) / 2;
    cam.z = Math.min(0.9, Math.max(ZMIN, Math.min((W * 0.8) / (bx[1] - bx[0] + 400), (H * 0.7) / (by[1] - by[0] + 400))));
  }

  function zoomTo(z, sx = W / 2, sy = H / 2, ms = 360) {
    z = Math.min(ZMAX, Math.max(ZMIN, z));
    const [wx, wy] = toWorld(sx, sy);
    const from = { ...cam };
    const to = { z, x: wx - (sx - W / 2) / z, y: wy - (sy - H / 2) / z };
    cancelAnimationFrame(anim);
    if (reduce || !ms) { cam = to; changed(); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 4;
      const zz = from.z * (to.z / from.z) ** e; // zoom moves evenly in scale
      const a = e;
      cam = { z: zz, x: from.x + (to.x - from.x) * a, y: from.y + (to.y - from.y) * a };
      draw();
      if (k < 1) anim = requestAnimationFrame(step); else changed();
    };
    anim = requestAnimationFrame(step);
  }
  const zoomBy = (f, sx, sy) => zoomTo(cam.z * f, sx, sy);
  function flyTo(x, y, z) {
    const [sx, sy] = toScreen(x, y);
    // zoom about the point so it ends in the middle
    const to = { x, y, z: Math.min(ZMAX, z) };
    if (reduce) { cam = to; changed(); return; }
    const from = { ...cam }, t0 = performance.now();
    cancelAnimationFrame(anim);
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 600), e = 1 - (1 - k) ** 4;
      cam = { z: from.z * (to.z / from.z) ** e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      draw();
      if (k < 1) anim = requestAnimationFrame(step); else changed();
    };
    anim = requestAnimationFrame(step);
    return [sx, sy];
  }

  function changed() {
    draw();
    const p = new URLSearchParams();
    p.set('z', cam.z.toFixed(3));
    p.set('c', `${Math.round(cam.x)},${Math.round(cam.y)}`);
    if (q) p.set('q', q);
    if (look) p.set('look', look);
    history.replaceState(null, '', `#/map?${p}`);
  }

  // ---------- layout: where each place's letters stand at this zoom ----------
  // Collisions are checked in screen space (world position x zoom), so the result holds while panning.

  // A letter for ch: from `own` places first, then the nearest located places, then any photo in
  // the archive. Never drawn, never a font: null only when the archive has no such character.
  function borrow(k, lower, x, y, own, used, ownSrc) {
    const ok = (l) => l.ch === k && !used.has(l.id);
    const best = (vs) => vs.find((l) => l.lc === lower && LEAD(l)) || vs.find((l) => l.lc === lower) || vs.find(LEAD) || vs[0];
    let l = ownSrc ? best(ownSrc.filter(ok)) : null;
    if (!l) l = best(places.filter(own).flatMap((p) => p.letters).filter(ok));
    if (!l) {
      const near = [...places].sort((a, c) => Math.hypot(a.x - x, a.y - y) - Math.hypot(c.x - x, c.y - y));
      for (const p of near) { l = best(p.letters.filter(ok)); if (l) break; }
    }
    if (!l) l = best(state.archive.letters.filter(ok));
    if (l) used.add(l.id);
    return l || null;
  }

  // The photo's own title, set first in the letters cut from that photo, then borrowed (see borrow).
  function titleSet(p) {
    const s = p.sources[0];
    const own = p.letters.filter((l) => l.src === s.id);
    const used = new Set();
    const words = s.title.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 16);
    return [...words].map((ch) => {
      if (ch === ' ') return { space: true };
      const l = borrow(key(ch), ch !== ch.toUpperCase(), p.x, p.y, (q) => q === p, used, own);
      return l ? { l } : { gap: true };
    });
  }

  function placeLayout() {
    const lv = level();
    const boxes = [];
    const hit = (b) => boxes.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
    const out = new Map();
    const cap = lv === 2 ? 30 : lv === 1 ? 22 : 18;
    const maxW = lv === 2 ? 300 : 9999;
    const track = cap * 0.08;
    for (const p of places) {
      let units;
      if (lv === 0) units = [{ l: (filterCh && p.letters.find((l) => l.ch === filterCh)) || p.letters[0] }];
      else if (lv === 1 && !filterCh) units = titleSet(p);
      else units = (filterCh ? [...p.letters.filter((l) => l.ch === filterCh), ...p.letters.filter((l) => l.ch !== filterCh)] : p.letters).slice(0, 40).map((l) => ({ l }));
      const shown = units.filter((u) => u.l).length;
      const rows = [[]]; let rowW = 0;
      for (const u of units) {
        const m = u.l ? metrics(u.l, cap) : { hh: cap * 0.7, dy: 0 };
        const w = u.space ? cap * 0.3 : u.gap ? cap * 0.5 : m.hh * u.l.w / u.l.h;
        if (rowW + w > maxW && rows.at(-1).length) { rows.push([]); rowW = 0; }
        rows.at(-1).push({ ...u, w, hh: m.hh, dy: m.dy, dx: rowW });
        rowW += w + track;
      }
      const lineH = cap * 1.35;
      const bw = Math.max(...rows.map((r) => (r.length ? r.at(-1).dx + r.at(-1).w : 0))), bh = rows.length * lineH + (lv ? 14 : 0);
      const ax = p.x * cam.z, ay = p.y * cam.z;
      // stand right above the point if there is room, else walk out on a spiral and draw a leader
      let pos = null;
      for (let ring = 0; ring < 16 && !pos; ring++) {
        const r = ring * (lv ? 22 : 12);
        const n = ring ? 10 + ring * 2 : 1;
        for (let i = 0; i < n; i++) {
          const t = -Math.PI / 2 + (i / n) * Math.PI * 2;
          const b = { x: Math.cos(t) * r - bw / 2, y: Math.sin(t) * r * 0.8 - bh - 6, w: bw, h: bh };
          if (!hit({ ...b, x: b.x + ax, y: b.y + ay })) { pos = b; break; }
        }
      }
      if (!pos) { out.set(p, { dotOnly: true }); continue; }
      boxes.push({ ...pos, x: pos.x + ax, y: pos.y + ay });
      out.set(p, { box: pos, rows, lineH, cap, more: lv === 2 ? p.letters.length - shown : 0 });
    }
    return out;
  }

  // ---------- walking a word across the city ----------

  function walkWord(word) {
    const chars = [...word].filter((c) => c.trim() || c === ' ');
    const want = chars.map((c) => (c === ' ' ? null : key(c)));
    const options = want.map((k) => (k ? places.filter((p) => p.letters.some((l) => l.ch === k)) : []));
    const firstReal = want.findIndex((k, i) => k && options[i].length);
    if (firstReal < 0) return { stops: want.map((k, i) => ({ ch: chars[i], gap: !!k, space: !k })), km: 0 };
    let best = null;
    for (const start of options[firstReal]) {
      // a walk, not a shop: each place gives one letter of the word, unless no other place has it
      let at = start, dist = 0; const pick = []; const been = new Set();
      for (let i = 0; i < want.length; i++) {
        if (!want[i]) { pick.push({ ch: ' ', space: true }); continue; }
        if (!options[i].length) { pick.push({ ch: chars[i], gap: true }); continue; }
        const fresh = options[i].filter((p) => !been.has(p));
        const pool = fresh.length ? fresh : options[i];
        const next = i === firstReal ? start : pool.reduce((m, p) => (Math.hypot(p.x - at.x, p.y - at.y) < Math.hypot(m.x - at.x, m.y - at.y) ? p : m));
        been.add(next);
        dist += Math.hypot(next.x - at.x, next.y - at.y);
        pick.push({ ch: chars[i], place: next }); at = next;
      }
      if (!best || dist < best.dist) best = { dist, pick };
    }
    // the letter at each stop: same case as typed when the place has it, not yet used, best cut first
    const used = new Set();
    for (const s of best.pick) {
      if (!s.place) continue;
      const k = key(s.ch), lower = s.ch !== s.ch.toUpperCase();
      const vs = s.place.letters.filter((l) => l.ch === k && !used.has(l.id));
      const pref = vs.filter((l) => l.lc === lower);
      s.l = (pref.find(LEAD) || pref[0] || vs.find(LEAD) || vs[0] || s.place.letters.find((l) => l.ch === k));
      used.add(s.l.id);
    }
    return { stops: best.pick, km: best.dist / 1000 };
  }

  function setQuery(v, { push = true } = {}) {
    q = v.slice(0, 24);
    if (input.value !== q) input.value = q;
    const t = q.trim();
    filterCh = null; walked = null;
    if ([...t].length === 1 && /[\p{L}\p{N}✿]/u.test(t)) filterCh = key(t);
    else if (t.length > 1) walked = walkWord(t);
    if (filterCh) {
      const n = places.reduce((a, p) => a + p.letters.filter((l) => l.ch === filterCh).length, 0);
      const at = places.filter((p) => p.letters.some((l) => l.ch === filterCh)).length;
      status.textContent = `${filterCh} · ${n} · ${plural(at, 'place')}`;
    } else if (walked) {
      const gaps = walked.stops.filter((s) => s.gap).length;
      status.textContent = `${walked.km.toFixed(1)} km${gaps ? ` · ${plural(gaps, 'gap')}` : ''}`;
    } else status.textContent = '';
    renderWalk();
    layoutZ = 0;
    if (push) changed(); else draw();
  }

  function renderWalk() {
    walk.hidden = !walked;
    if (!walked) return walk.replaceChildren();
    walk.replaceChildren(
      h('div', { class: 'walk-word' }, ...walked.stops.map((s) => {
        if (s.space) return h('span', { class: 'walk-space' });
        if (s.gap) return h('span', { class: 'walk-stop gap', title: `No located ${s.ch} yet` }, h('span', { class: 'walk-gap' }), h('span', { class: 'label' }, `[${s.ch}]`));
        const src = state.sourceById.get(s.l.src);
        return h('button', { type: 'button', class: 'walk-stop', title: `${src?.title || ''} · ${s.place.barri}`, onclick: () => flyTo(s.place.x, s.place.y, Math.max(cam.z, CLOSE)) },
          glyph(s.l, { height: metrics(s.l, W < 720 ? 34 : 56).hh }), h('span', { class: 'label' }, `${src ? src.n : ''}`));
      })),
      h('div', { class: 'walk-foot' },
        h('span', { class: 'label muted' }, walked.stops.filter((s) => s.place).map((s) => shortName(s.place.barri)).filter((n, i, a) => n !== a[i - 1]).join(' → ')),
        h('button', { type: 'button', class: 'label', onclick: toCreate }, 'Set in Make →')));
  }

  function toCreate() {
    const lines = [[]];
    for (const s of walked.stops) {
      if (s.space) { lines.push([]); continue; }
      lines.at(-1).push(s.l || null);
    }
    setCompLines(lines.filter((l) => l.length));
    location.hash = '#/make';
  }

  // ---------- drawing ----------

  function letterAt(l, x, base, hh, dy, color) {
    const p = paths.get(l.id);
    if (!p) return;
    const k = hh / l.h;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * (base - hh + dy));
    ctx.fillStyle = color;
    ctx.fill(p, 'evenodd');
  }

  function draw() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!W) return;
    const lv = level();
    if (Math.abs(cam.z - layoutZ) / cam.z > 0.04 || !layout) { layout = placeLayout(); layoutZ = cam.z; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLOURS.paper;
    ctx.fillRect(0, 0, W, H);

    // sea
    if (sea) {
      ctx.beginPath();
      const first = toScreen(sea.edge[0][0], sea.edge[0][1]);
      ctx.moveTo(first[0], first[1]);
      for (const [x, y] of sea.edge) { const s = toScreen(x, y); ctx.lineTo(s[0], s[1]); }
      const last = toScreen(sea.edge.at(-1)[0], sea.edge.at(-1)[1]);
      ctx.lineTo(last[0], H + 4000); ctx.lineTo(first[0], H + 4000); ctx.closePath();
      ctx.fillStyle = COLOURS.blue;
      ctx.fill();
    }
    // neighbourhood outlines: hairlines, a little darker where letters were found
    for (const b of barris) {
      const found = names.some((n) => n.b === b);
      ctx.beginPath();
      for (const r of b.rings) r.forEach(([x, y], i) => { const s = toScreen(x, y); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); });
      ctx.closePath();
      ctx.strokeStyle = found ? 'rgba(17,17,17,.55)' : 'rgba(17,17,17,.22)';
      ctx.lineWidth = found ? 0.75 : 0.5;
      ctx.stroke();
    }
    // barri names in found letters (city and barri steps)
    if (lv < 2) {
      ctx.globalAlpha = lv === 0 ? 1 : 0.28;
      const taken = [];
      for (const n of names) {
        if (n.mono) {
          const ring = n.b.rings.reduce((m, r) => (r.length > m.length ? r : m));
          const [mx, my] = toScreen(ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.font = MONO; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = COLOURS.ink; ctx.fillText(shortName(n.b.name), mx, my); ctx.textAlign = 'start';
          continue;
        }
        const ring = n.b.rings.reduce((m, r) => (r.length > m.length ? r : m));
        const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
        const cap = Math.max(11, Math.min(46, W * 0.045, 150 * cam.z));
        const units = n.word.map((u) => (u.space ? cap * 0.35 : u.l ? metrics(u.l, cap).hh * u.l.w / u.l.h + cap * 0.06 : cap * 0.6));
        const tw = units.reduce((a, b) => a + b, 0);
        let x = toScreen(cx, cy)[0] - tw / 2;
        let base = toScreen(cx, cy)[1] + cap / 2;
        // names never sit on each other: step down a line until clear
        for (let k = 0; k < 4 && taken.some((o) => x < o.x + o.w && x + tw > o.x && base - cap < o.y + o.h && base > o.y); k++) base += cap * 1.2;
        taken.push({ x, y: base - cap, w: tw, h: cap * 1.15 });
        n.word.forEach((u, i) => {
          if (u.l) { const m = metrics(u.l, cap); letterAt(u.l, x, base, m.hh, m.dy, COLOURS.ink); }
          else if (!u.space) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = LABEL_COLOURS.orange; ctx.fillRect(x + 1, Math.round(base) - 1, cap * 0.43, 1); }   // the one gap style: a blank on the baseline
          x += units[i];
        });
      }
      ctx.globalAlpha = 1;
    }
    // the walked line, under the letters
    if (walked) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = COLOURS.blue; ctx.lineWidth = 2; ctx.setLineDash([]);
      ctx.beginPath();
      walked.stops.filter((s) => s.place).forEach((s, i) => { const [x, y] = toScreen(s.place.x, s.place.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
    }
    // places
    const inRoute = new Set(walked ? walked.stops.filter((s) => s.l).map((s) => s.l.id) : []);
    const routePlaces = new Set(walked ? walked.stops.filter((s) => s.place).map((s) => s.place) : []);
    hits = [];
    for (const p of places) {
      const [sx, sy] = toScreen(p.x, p.y);
      if (sx < -360 || sx > W + 360 || sy < -360 || sy > H + 360) continue;
      const lay = layout.get(p);
      const on = hover === p || routePlaces.has(p);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = on ? COLOURS.blue : COLOURS.ink;
      ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5);
      if (!lay || lay.dotOnly) { hits.push({ p, x: sx - 8, y: sy - 8, w: 16, h: 16 }); continue; }
      const bx = sx + lay.box.x, by = sy + lay.box.y;
      // leader from the point to the letters' baseline when they had to step aside
      const lead = Math.hypot(lay.box.x + lay.box.w / 2, lay.box.y + lay.box.h + 6) > 4;
      if (lead) {
        ctx.strokeStyle = on ? COLOURS.blue : 'rgba(17,17,17,.6)'; ctx.lineWidth = 0.5;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(bx + lay.box.w / 2, by + lay.rows.length * lay.lineH); ctx.stroke();
      }
      lay.rows.forEach((row, ri) => {
        const base = by + (ri + 1) * lay.lineH - lay.lineH * 0.2;
        for (const it of row) {
          if (it.space) continue;
          if (it.gap) {
            // the one gap style: a blank on the baseline
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = COLOURS.ink; ctx.globalAlpha = 1;
            ctx.fillRect(bx + it.dx, Math.round(base) - 1, it.w * 0.86, 1);
            continue;
          }
          const lit = inRoute.has(it.l.id) || (filterCh && it.l.ch === filterCh) || on;
          const faded = (filterCh && it.l.ch !== filterCh) || (walked && routePlaces.size && !routePlaces.has(p));
          ctx.globalAlpha = faded ? 0.22 : 1;
          letterAt(it.l, bx + it.dx, base, it.hh, it.dy, lit ? COLOURS.blue : COLOURS.ink);
          if (lv === 2) hits.push({ p, l: it.l, x: bx + it.dx, y: base - it.hh, w: it.w, h: it.hh + it.dy });
        }
      });
      ctx.globalAlpha = 1;
      if (lv >= 1) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = MONO; ctx.textBaseline = 'top';
        ctx.fillStyle = on ? COLOURS.blue : COLOURS.ink;
        const more = lay.more > 0 ? ` +${lay.more}` : '';
        ctx.fillText(`${p.label}${more}`.toUpperCase(), bx, by + lay.rows.length * lay.lineH + 2);
      }
      hits.push({ p, x: bx, y: by, w: lay.box.w, h: lay.box.h });
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  let hits = [];
  const redraw = () => { if (!frame) frame = requestAnimationFrame(draw); };

  // ---------- input ----------

  const pointers = new Map();
  let drag = null, pinch = null, moved = false;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    moved = false;
    if (pointers.size === 1) drag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: cam.z, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 };
      drag = null;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const z = Math.min(ZMAX, Math.max(ZMIN, pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d));
      const [wx, wy] = toWorld(pinch.mx, pinch.my);
      cam.z = z; cam.x = wx - (pinch.mx - W / 2) / z; cam.y = wy - (pinch.my - H / 2) / z;
      moved = true; redraw(); return;
    }
    if (drag) {
      const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (moved) { cam.x = drag.cx - dx / cam.z; cam.y = drag.cy - dy / cam.z; canvas.style.cursor = 'grabbing'; redraw(); }
      return;
    }
    const t = pick(e.offsetX, e.offsetY);
    const p = t ? t.p : null;
    if (p !== hover) { hover = p; redraw(); }
    canvas.style.cursor = t ? 'pointer' : 'grab';
    canvas.title = t ? (t.l ? `${t.l.ch} · ${state.sourceById.get(t.l.src)?.title || ''}` : `${p.label} · ${p.sources.map((s) => s.title).join(', ')} · ${p.barri}`) : '';
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) {
      const wasDrag = moved;
      drag = null; canvas.style.cursor = 'grab';
      if (wasDrag) changed();
      else if (e.type === 'pointerup') activate(pick(e.offsetX, e.offsetY));
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (hover && !drag) { hover = null; redraw(); } });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cancelAnimationFrame(anim);
    const [wx, wy] = toWorld(e.offsetX, e.offsetY);
    cam.z = Math.min(ZMAX, Math.max(ZMIN, cam.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
    cam.x = wx - (e.offsetX - W / 2) / cam.z; cam.y = wy - (e.offsetY - H / 2) / cam.z;
    redraw();
    clearTimeout(wheelT); wheelT = setTimeout(changed, 200);
  }, { passive: false });
  let wheelT = 0;
  canvas.addEventListener('keydown', (e) => {
    const step = 90 / cam.z;
    const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (k) { e.preventDefault(); cam.x += k[0]; cam.y += k[1]; changed(); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.6); }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.6); }
    if (e.key === 'Escape') setQuery('');
  });

  function pick(x, y) {
    for (let i = hits.length - 1; i >= 0; i--) {
      const t = hits[i];
      if (x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) return t;
    }
    return null;
  }
  function activate(t) {
    if (!t) return;
    if (t.l) { location.hash = `#/archive/${encodeURIComponent(t.l.src)}?letter=${encodeURIComponent(t.l.id)}`; return; }
    if (level() < 2) flyTo(t.p.x, t.p.y, level() === 0 ? BARRI * 1.3 : CLOSE * 1.25);
    else location.hash = `#/map?look=${encodeURIComponent(t.p.sources[0].id)}`;
  }

  input.addEventListener('input', () => setQuery(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setQuery('');
    if (e.key === 'Enter' && walked) {
      const s = walked.stops.filter((x) => x.place);
      if (s.length) {
        const xs = s.map((x) => x.place.x), ys = s.map((x) => x.place.y);
        const z = Math.min(CLOSE * 0.95, (W * 0.7) / (Math.max(...xs) - Math.min(...xs) + 300), (H * 0.55) / (Math.max(...ys) - Math.min(...ys) + 300));
        flyTo((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, z);
      }
    }
  });

  // ---------- size, data, state ----------

  const ro = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    layoutZ = 0; draw();
  });

  function fromRoute(r) {
    const z = Number(r.query.get('z'));
    const c = (r.query.get('c') || '').split(',').map(Number);
    if (z > 0 && c.length === 2 && c.every(Number.isFinite)) cam = { z: Math.min(ZMAX, Math.max(ZMIN, z)), x: c[0], y: c[1] };
    setQuery(r.query.get('q') || '', { push: false });
    showLook(r.query.get('look'));
  }

  // ---------- look closer: the place's photos under a viewfinder, over the map ----------
  let look = null, closeLook = null;
  function showLook(id) {
    const s = id ? state.sourceById.get(id) : null;
    const want = s?.photo ? id : null;
    if (want === look) return;
    const was = look;
    closeLook?.(); closeLook = null; look = null;
    root.classList.remove('in-look');
    if (!want) { if (id || was) changed(); return; }
    look = want;
    const here = places.find((p) => p.sources.includes(s));
    if (here && level() < 2) { cam.x = here.x; cam.y = here.y; cam.z = Math.max(cam.z, CLOSE * 1.25); }
    root.classList.add('in-look');
    closeLook = openFinder(root, s, { here, onClose: () => { showLook(null); canvas.focus({ preventScroll: true }); } });
    changed();
  }

  let ready = false;
  loadGeo().then((data) => {
    if (!root.isConnected) return;
    shapes(data);
    build();
    ro.observe(canvas);
    const r0 = canvas.getBoundingClientRect(); W = r0.width; H = r0.height;
    frameAll();
    fromRoute(route0);
    ready = true;
    draw();
  }).catch(() => { info.textContent = 'The map could not be loaded'; });
  // letters arrive as the glyph pack streams in: redraw a few times a second until it is complete
  const tick = setInterval(redraw, 250);
  loadPack().then(() => { clearInterval(tick); redraw(); }).catch(() => clearInterval(tick));
  const unsub = subscribe(() => { if (ready) { build(); setQuery(q, { push: false }); } });

  view = { update: (r) => { if (ready) fromRoute(r); } };
  return () => { closeLook?.(); ro.disconnect(); unsub(); clearInterval(tick); cancelAnimationFrame(frame); cancelAnimationFrame(anim); view = null; };
}

export function update(walked) { view?.update(walked); }
