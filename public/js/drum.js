// The Archive's opening, laid out as an editorial spread: three columns over a ruled panel.
//   left   the place: its name in its own cut letters, N°, barri, district, where the camera stood
//   centre every photo on a folding strip, turned by scrolling (vertical or sideways); the middle
//          photo faces you whole and in colour, its neighbours fold toward you, almost flat, duotone
//   right  the letterforms: how the sign is set (capitals, lowercase, numerals), what was cut, every
//          character once
//   edge   every N°, the middle one blue; it folds away to a narrow strip
// Only what the archive holds is shown: no invented history.
// The panel at the foot keeps the reference's three ruled columns (Barris · Photos · Archive) of
// small square tags in staggered rows, the current ones blue. ?ch=X: only the photos that gave an X.
// Photos stay plain rectangles, each filling its panel (CLAUDE.md rule 3).
import { state, lettersOf } from './store.js';
import { h, glyph, photoUrl, metrics, plural, seeded } from './ui.js';
import { firstLetters } from './wall.js';
import { reduced } from './motion.js';
import { aboutTag } from './about.js';

const SHOW = 3;   // photos drawn either side of the middle
const placeOf = (s) => s.place || 'Barcelona';
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const IX_KEY = 'tl.drumIndex';
// each photo's own proportions (width / height), learnt as it loads and kept for the next visit to the drum
const RATIO = new Map();

export function buildDrum({ ch = null } = {}) {
  const phone = innerWidth < 720;
  let list = state.archive.sources.filter((s) => s.photo && lettersOf(s.id).length);
  if (ch) { const has = new Set(state.archive.letters.filter((l) => l.ch === ch).map((l) => l.src)); list = list.filter((s) => has.has(s.id)); }
  // featured photos first, then by barri, so the strip walks the city
  list = [...list].sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || placeOf(a).localeCompare(placeOf(b)) || a.n.localeCompare(b.n));
  const N = list.length;
  const section = h('section', { class: 'dr', 'aria-label': ch ? `Photos with ${ch}` : 'Every photo, on a folding strip. Scroll to turn it' });
  if (!N) return section;
  const STEP = phone ? 70 : 96;   // page pixels per photo
  const still = reduced();
  const rand = seeded('drum-nav');
  let ixOpen = false;
  try { ixOpen = !phone && localStorage.getItem(IX_KEY) === 'open'; } catch { /* private mode */ }
  section.classList.toggle('ix-open', ixOpen);

  // ---- the strip ----
  const cards = list.map((s, k) => {
    const img = h('img', { alt: '', decoding: 'async', draggable: 'false' });
    const a = h('a', { class: 'dr-card', href: `#/archive/${encodeURIComponent(s.id)}`, tabindex: '-1', 'aria-hidden': 'true', hidden: true }, img);
    a.addEventListener('click', (e) => { if (dragged || k !== front) { e.preventDefault(); if (!dragged) goTo(k); } });
    return { s, a, img, loaded: false, ratio: RATIO.get(s.photo) || 0.75, w: 0, h: 0 };
  });
  const drum = h('div', { class: 'dr-drum' }, ...cards.map((c) => c.a));
  const zoom = h('div', { class: 'dr-zoom' }, drum);
  // on a phone the two side columns shrink to a caption under the strip
  const capName = h('a', { class: 'dr-capname' });
  const capLine = h('span', { class: 'dr-capline' });
  const capL = h('div', { class: 'dr-cap dr-cap-l label' }, capName, capLine);
  const stage = h('div', { class: 'dr-stage', tabindex: '0', 'aria-label': 'The strip of photos. Arrow keys turn it; Enter opens the photo in the middle.' }, zoom, capL);

  // ---- left: the place ----
  const no = h('p', { class: 'dr-no label' });
  const name = h('a', { class: 'dr-name' });
  const title = h('p', { class: 'dr-title' });
  const about = h('p', { class: 'dr-about' });
  const placeDl = h('dl', { class: 'dr-dl label' });
  const open = h('a', { class: 'dr-open label' }, 'Open the page →');
  const left = h('aside', { class: 'dr-side dr-left', 'aria-label': 'The place' },
    h('div', { class: 'dr-sync' }, no, name, title, about), h('div', { class: 'dr-sync dr-foot' }, placeDl, open));
  // ---- right: the letterforms ----
  const setDl = h('dl', { class: 'dr-dl label' });
  const forms = h('div', { class: 'dr-forms' });
  const right = h('aside', { class: 'dr-side dr-right', 'aria-label': 'The letterforms' },
    h('div', { class: 'dr-sync' }, h('p', { class: 'dr-kicker label' }, 'Letterforms'), setDl), h('div', { class: 'dr-sync dr-foot' }, forms));
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });

  // ---- edge: every N°, the middle one marked; folds to a strip ----
  const ixList = h('div', { class: 'dr-ixlist' }, ...list.map((s, k) =>
    h('a', { href: `#/archive/${encodeURIComponent(s.id)}`, title: s.title, onclick: (e) => { e.preventDefault(); goTo(k); } }, `N° ${s.n}`)));
  const ixNow = h('span', { class: 'dr-ixnow', 'aria-hidden': 'true' });
  const ixBtn = h('button', { type: 'button', class: 'dr-ixbtn label', 'aria-expanded': String(ixOpen), 'aria-label': 'Every N°', onclick: () => setIx(!ixOpen) }, ixOpen ? 'N° ×' : 'N°');
  const index = h('nav', { class: 'dr-index', 'aria-label': 'Photos by number' }, ixBtn, ixList, ixNow);

  // ---- the panel at the foot: three ruled columns of tags, on the spread's own grid ----
  const staggered = (tags) => { for (const t of tags) t.style.marginLeft = `${Math.round(rand() * 5) * 0.75}em`; return tags; };
  const barris = [...new Set(list.map(placeOf))];
  const barriTags = barris.map((b) => h('a', { class: 'tag', href: '#/archive', onclick: (e) => { e.preventDefault(); goTo(list.findIndex((s) => placeOf(s) === b)); } }, b));
  const ixTag = h('button', { type: 'button', class: 'tag', 'aria-expanded': String(ixOpen), onclick: () => setIx(!ixOpen) }, 'N° index');
  const col = (head, body, cls) => h('div', { class: `dr-col ${cls}` }, h('div', { class: 'dr-head label' }, head), body);
  const photosBox = h('div', { class: 'dr-tags' });
  const navEl = h('nav', { class: 'dr-nav label', 'aria-label': 'Archive' },
    col(h('span', {}, 'Barris ', h('b', {}, String(barris.length))), h('div', { class: 'dr-tags' }, ...staggered(barriTags)), 'dr-col-l'),
    col(h('span', {}, 'Photos ', h('b', {}, String(N))), photosBox, 'dr-col-c'),
    col('Archive', h('div', { class: 'dr-tags' }, ...staggered([
      h('a', { class: 'tag on', href: '#/archive', 'aria-current': 'page' }, 'Drum'),
      h('a', { class: 'tag', href: '#/archive?view=list' }, 'List'),
      ixTag,
      h('a', { class: 'tag', href: '#/map' }, 'Map'),
      h('a', { class: 'tag', href: '#/make' }, 'Make'),
      aboutTag(),
    ])), 'dr-col-r'));

  const sticky = h('div', { class: 'dr-sticky' }, left, stage, right, index, navEl, live);
  section.append(sticky);
  section.style.height = `calc(100dvh - var(--bar-h) - var(--ci-h, 0px) + ${(N - 1) * STEP}px)`;

  function setIx(to) {
    ixOpen = to;
    section.classList.toggle('ix-open', to);
    ixBtn.textContent = to ? 'N° ×' : 'N°';
    ixBtn.setAttribute('aria-expanded', String(to)); ixTag.setAttribute('aria-expanded', String(to));
    ixTag.classList.toggle('on', to);
    try { localStorage.setItem(IX_KEY, to ? 'open' : 'shut'); } catch { /* private mode */ }
    if (to) setTimeout(() => centreIndex(front), 380);
  }
  ixTag.classList.toggle('on', ixOpen);

  // the photos column shows the photos of the barri in the middle; it changes as the strip walks on
  let shownBarri = null, photoTags = [];
  function fillPhotos(b) {
    if (b === shownBarri) return;
    shownBarri = b;
    const r = seeded(`drum-${b}`);
    photoTags = [];
    photosBox.replaceChildren(...list.map((s, k) => {
      if (placeOf(s) !== b) return null;
      const t = h('a', { class: 'tag', href: `#/archive/${encodeURIComponent(s.id)}`, onclick: (e) => { e.preventDefault(); goTo(k); } }, s.title);
      t.style.marginLeft = `${Math.round(r() * 5) * 0.75}em`;
      photoTags[k] = t;
      return t;
    }).filter(Boolean));
  }
  function centreIndex(k) {
    const a = ixList.children[k]; if (!a || !ixOpen) return;
    const ir = ixList.getBoundingClientRect(), lr = a.getBoundingClientRect();
    ixList.scrollTop += lr.top - ir.top - ir.height / 2 + lr.height / 2;
  }

  // what the archive holds about a photo, and nothing more
  const row = (dt, dd) => (dd == null || dd === '' ? [] : [h('dt', {}, dt), h('dd', {}, dd)]);
  function facts(s) {
    const ls = lettersOf(s.id);
    const caps = ls.filter((l) => !l.lc && /\p{L}/u.test(l.ch)).length;
    const lower = ls.filter((l) => l.lc).length;
    const nums = ls.filter((l) => /\p{N}/u.test(l.ch)).length;
    const gaps = s.seq ? s.seq.split(/[/ .]/).filter((t) => t === '_').length : 0;
    const set = lower && caps ? 'Mixed case' : lower ? 'Lowercase' : caps ? 'Capitals' : nums ? 'Numerals' : '';
    return { ls, caps, lower, nums, gaps, set, chars: new Set(ls.map((l) => `${l.ch}${l.lc ? 'l' : 'u'}`)).size };
  }

  let front = -1;
  function show(k) {
    if (k === front) return;
    const was = front;
    front = k;
    const s = list[k];
    if (!s) { front = was; return; }
    const f = facts(s), b = placeOf(s), down = was >= 0 && k > was;
    const href = `#/archive/${encodeURIComponent(s.id)}`;
    // left
    name.href = open.href = capName.href = href;
    name.setAttribute('aria-label', `N° ${s.n}, ${s.title}`);
    capName.setAttribute('aria-label', `N° ${s.n}, ${s.title}`);
    no.replaceChildren(`N° ${s.n}`, h('span', {}, `${k + 1} / ${N}`));
    name.replaceChildren(...letters(s, nameCap, 14, down));
    title.textContent = s.title;
    about.textContent = s.about || '';
    about.hidden = !s.about;
    const st = s.street;
    placeDl.replaceChildren(
      ...row('Street', s.address),
      ...row('Barri', b),
      ...row('District', s.district),
      ...(st ? row('At', `${st.lat.toFixed(3)}° N · ${st.lng.toFixed(3)}° E`) : []),
      ...(st && Number.isFinite(st.heading) ? row('Facing', COMPASS[Math.round(st.heading / 45) % 8]) : []),
      ...row('Kind', s.kind));
    // right
    setDl.replaceChildren(
      ...row('Material', s.material),
      ...row('Lettering', s.technique),
      ...row('Set in', f.set),
      ...row('Cut', plural(f.ls.length, 'letter')),
      ...row('Characters', String(f.chars)),
      ...(f.caps ? row('Capitals', String(f.caps)) : []),
      ...(f.lower ? row('Lowercase', String(f.lower)) : []),
      ...(f.nums ? row('Numerals', String(f.nums)) : []),
      ...(f.gaps ? row('Gaps', String(f.gaps)) : []));
    forms.replaceChildren(...distinct(s).map((l) => {
      const g = glyph(l, { eager: true });
      const { hh, dy } = metrics(l, formCap);
      g.style.height = `${hh}px`; g.style.marginBottom = `${-dy}px`;
      return g;
    }));
    // phone caption
    capName.replaceChildren(...letters(s, 22, 10, down));
    capLine.textContent = `N° ${s.n} · ${b} · ${k + 1} / ${N}`;
    // the columns follow with a short fade
    if (!still && was >= 0) for (const el of sticky.querySelectorAll('.dr-sync')) el.animate([{ opacity: 0.15, transform: `translateY(${down ? 6 : -6}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' });
    cards.forEach((c, i) => c.a.classList.toggle('front', i === k));
    // the N° edge
    const links = ixList.children;
    if (was >= 0 && links[was]) { links[was].classList.remove('on'); links[was].removeAttribute('aria-current'); }
    links[k].classList.add('on'); links[k].setAttribute('aria-current', 'true');
    ixNow.textContent = `N° ${s.n}`;
    centreIndex(k);
    // the panel: this photo's barri and this photo, blue
    barriTags.forEach((t, i) => t.classList.toggle('on', barris[i] === b));
    fillPhotos(b);
    photoTags.forEach((t, i) => t && t.classList.toggle('on', i === k));
    const pt = photoTags[k];
    if (pt) { const br = photosBox.getBoundingClientRect(), tr = pt.getBoundingClientRect(); if (tr.top < br.top || tr.bottom > br.bottom) photosBox.scrollTop += tr.top - br.top - 4; if (tr.left < br.left || tr.right > br.right) photosBox.scrollLeft += tr.left - br.left - 8; }
    live.textContent = `N° ${s.n} ${s.title}`;
  }
  // every character the sign gave, once, in reading order
  function distinct(s) {
    const seen = new Set(), out = [];
    for (const l of [...firstLetters(s, 999), ...lettersOf(s.id)]) {
      if (!l || l === 'sp') continue;
      const key = `${l.ch}${l.lc ? 'l' : 'u'}`;
      if (seen.has(key)) continue;
      seen.add(key); out.push(l);
    }
    return out.slice(0, 40);
  }
  // the name in its own cut letters (gaps in orange)
  function letters(s, cap, max, down) {
    const out = firstLetters(s, max).map((l) => {
      if (l === 'sp') return h('span', { class: 'dr-sp', style: { width: `${cap * 0.36}px` } });
      if (!l) return h('span', { class: 'dr-gap', style: { width: `${cap * 0.5}px`, height: `${cap}px` } });
      const g = glyph(l, { eager: true });
      const { hh, dy } = metrics(l, cap);
      g.style.height = `${hh}px`; g.style.marginBottom = `${-dy}px`;
      return g;
    });
    if (!still && front >= 0) out.forEach((g, i) => g.animate([{ opacity: 0, transform: `translateY(${down ? 24 : -24}%)` }, { opacity: 1, transform: 'none' }],
      { duration: 320, delay: i * 18, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
    return out;
  }

  // ---- geometry ----
  // The strip is a chain of flat panels hinged at small gaps, each panel the shape of its own photo
  // (almost all are upright), so nothing is cropped or stretched. Each panel's tilt depends on its
  // distance from the middle: none in the middle, quickly steep, almost flat further out, folding
  // toward you.
  let boxW = 400, boxH = 520, GAP = 10, P = 1600, nameCap = 56, formCap = 30;
  const MAX = 86;   // the farthest panels lie almost flat
  function size() {
    // the letter index above stays on screen: the strip sticks just below it
    const ci = section.parentElement?.querySelector('.char-index');
    section.style.setProperty('--ci-h', `${ci ? ci.offsetHeight : 0}px`);
    const r = stage.getBoundingClientRect();
    // the middle photo, whole: as tall as the stage allows, never wider than the column
    boxH = Math.max(160, r.height * (phone ? 0.6 : 0.7));
    boxW = Math.min(r.width * (phone ? 0.9 : 0.92), innerWidth * (phone ? 0.9 : 0.44));
    GAP = Math.max(6, boxH * 0.03);
    P = boxH * 3.2;   // the eye close: the folded panels gain depth
    zoom.style.perspective = `${Math.round(P)}px`;
    nameCap = Math.max(34, Math.min(72, left.getBoundingClientRect().width / 6));
    formCap = Math.max(22, Math.min(34, right.getBoundingClientRect().width / 10));
    cards.forEach(fit);
  }
  function fit(c) {
    let h = boxH, w = h * c.ratio;
    if (w > boxW) { w = boxW; h = w / c.ratio; }
    c.w = w; c.h = h;
    c.a.style.width = `${w.toFixed(1)}px`; c.a.style.height = `${h.toFixed(1)}px`;
  }
  // the full photo (the largest kept), never a crop or a thumbnail
  function load(c) {
    if (c.loaded) return;
    c.loaded = true;
    c.img.addEventListener('load', () => {
      const r = c.img.naturalWidth / c.img.naturalHeight;
      if (r > 0 && Math.abs(r - c.ratio) > 0.002) { c.ratio = r; RATIO.set(c.s.photo, r); fit(c); front = -1; kick(); }
    }, { once: true });
    c.img.src = photoUrl(c.s.photo);
  }
  // once the strip settles, the middle photo swaps to its sharper copy (loaded aside first, so it never
  // blanks); the folded ones keep the lighter file
  function sharpen(c) {
    if (!c || !c.s.hd || c.sharp) return;
    c.sharp = true;
    const pre = new Image();
    pre.decoding = 'async';
    pre.onload = () => { c.img.src = pre.src; };
    pre.src = photoUrl(c.s.hd);
  }
  const tilt = (d, k) => Math.sign(d) * MAX * (1 - Math.exp(-Math.abs(d) * k));
  // place panels i0..i1 as a hinged chain; returns the strip point at `pos`, which sits mid-stage
  const ys = new Float64Array(N), zs = new Float64Array(N), as = new Float64Array(N);
  function chain(pos, k, i0, i1) {
    const j = Math.max(i0, Math.min(i1, Math.floor(pos)));
    for (let i = i0; i <= i1; i++) as[i] = tilt(i - pos, k);
    ys[j] = 0; zs[j] = 0;
    const rad = Math.PI / 180;
    // from one panel's middle to the next: half of each, and the gap between
    const step = (a, b, sa, sb) => [(cards[a].h + GAP) / 2 * Math.cos(sa * rad) + (cards[b].h + GAP) / 2 * Math.cos(sb * rad),
                                    (cards[a].h + GAP) / 2 * Math.sin(sa * rad) + (cards[b].h + GAP) / 2 * Math.sin(sb * rad)];
    for (let i = j + 1; i <= i1; i++) { const [dy, dz] = step(i - 1, i, as[i - 1], as[i]); ys[i] = ys[i - 1] + dy; zs[i] = zs[i - 1] + dz; }
    for (let i = j - 1; i >= i0; i--) { const [dy, dz] = step(i + 1, i, as[i + 1], as[i]); ys[i] = ys[i + 1] - dy; zs[i] = zs[i + 1] - dz; }
    const t = pos - j, j2 = Math.min(i1, j + 1);
    return [ys[j] + (ys[j2] - ys[j]) * t, zs[j] + (zs[j2] - zs[j]) * t];
  }

  // ---- motion: the page's scroll says where the strip should be; a spring carries it there ----
  const stickTop = () => parseFloat(getComputedStyle(sticky).top) || 0;
  const docTop = () => section.getBoundingClientRect().top + scrollY;
  let target = 0, pos = 0, vel = 0, fold = 0, raf = 0, t0 = 0, snapT = 0;
  const K = 0.05, C = 2 * Math.sqrt(K) * 1.04;   // just past critical: it gathers speed, then lands without a bounce
  function goal() { target = Math.max(0, Math.min(N - 1, (stickTop() - section.getBoundingClientRect().top) / STEP)); }
  function frame(now) {
    raf = 0;
    if (!section.isConnected) { detach(); return; }
    let dt = Math.min(64, now - t0) / 16.7; t0 = now;
    if (still) { pos = target; vel = 0; }
    else while (dt > 0) { const s = Math.min(1, dt); vel += ((target - pos) * K - vel * C) * s; pos += vel * s; dt -= s; }
    if (Math.abs(target - pos) < 0.0006 && Math.abs(vel) < 0.0006) { pos = target; vel = 0; }
    fold += (Math.min(1, Math.abs(vel) * 6) - fold) * 0.2;
    const k = 1.75 + (still ? 0 : fold * 0.7);   // folds tighter while it moves
    const i0 = Math.max(0, Math.floor(pos) - SHOW - 1), i1 = Math.min(N - 1, Math.ceil(pos) + SHOW + 1);
    const [cy, cz] = chain(pos, k, i0, i1);
    for (let i = 0; i < N; i++) {
      const c = cards[i], d = i - pos;
      if (i < i0 || i > i1 || Math.abs(d) > SHOW + 0.5 || zs[i] - cz > P * 0.72) { if (!c.a.hidden) c.a.hidden = true; continue; }
      c.a.hidden = false;
      c.a.style.transform = `translate(-50%, -50%) translate3d(0, ${(ys[i] - cy).toFixed(1)}px, ${(zs[i] - cz).toFixed(1)}px) rotateX(${as[i].toFixed(2)}deg)`;
      c.a.style.setProperty('--dim', (Math.min(1, Math.abs(as[i]) / MAX) * 0.42).toFixed(3));
      c.a.style.zIndex = String(100 - Math.round(Math.abs(d) * 10));
    }
    for (let i = Math.max(0, Math.round(pos) - SHOW - 2); i <= Math.min(N - 1, Math.round(pos) + SHOW + 2); i++) load(cards[i]);
    show(Math.round(pos));
    if (pos !== target || fold > 0.002) raf = requestAnimationFrame(frame);
    else sharpen(cards[Math.round(pos)]);
  }
  const kick = () => { if (!raf) { t0 = performance.now(); raf = requestAnimationFrame(frame); } };
  // when the scrolling stops between two photos, ease to the nearer one
  function snap() {
    const top = section.getBoundingClientRect().top, p = (stickTop() - top) / STEP;
    if (p <= 0 || p >= N - 1 || dragging) return;
    const off = (Math.round(p) - p) * STEP;
    if (Math.abs(off) > 1) scrollBy({ top: off, behavior: still ? 'auto' : 'smooth' });
  }
  // while the strip fills the screen its panel is the navigation: the rail at the foot steps away
  function railAway() { document.body.classList.toggle('in-drum', section.isConnected && section.getBoundingClientRect().bottom > innerHeight - 2); }
  const onScroll = () => { goal(); kick(); railAway(); clearTimeout(snapT); snapT = setTimeout(snap, 170); };
  const onResize = () => { size(); goal(); front = -1; kick(); railAway(); };
  function goTo(k) { if (k >= 0) scrollTo({ top: docTop() - stickTop() + k * STEP, behavior: still ? 'auto' : 'smooth' }); }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onResize, { passive: true });
  addEventListener('hashchange', railAway);
  const ro = new ResizeObserver(onResize);
  ro.observe(stage);
  function detach() {
    removeEventListener('scroll', onScroll); removeEventListener('resize', onResize); removeEventListener('hashchange', railAway);
    ro.disconnect(); clearTimeout(snapT); document.body.classList.remove('in-drum');
  }
  // leaving the page: give the rail back at once
  new MutationObserver((_, mo) => { if (!section.isConnected) { mo.disconnect(); detach(); } }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });

  // ---- hands ----
  // a trackpad's sideways swipe turns the strip too (an upright swipe already scrolls the page)
  section.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || e.target.closest('.dr-tags, .dr-ixlist')) return;
    e.preventDefault();
    scrollBy(0, e.deltaX * (e.deltaMode === 1 ? 16 : 1));
  }, { passive: false });
  // drag with a mouse (touch scrolls the page, which turns it)
  let dragging = null, dragged = false;
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    dragging = { y: e.clientY, id: e.pointerId }; dragged = false;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const dy = e.clientY - dragging.y;
    if (!dragged && Math.abs(dy) < 5) return;
    if (!dragged) { dragged = true; stage.setPointerCapture(e.pointerId); stage.classList.add('grabbing'); }
    dragging.y = e.clientY;
    scrollBy(0, (-dy * STEP) / boxH);
  });
  const letGo = () => {
    if (!dragging) return;
    dragging = null; stage.classList.remove('grabbing');
    snap();
    setTimeout(() => { dragged = false; }, 0);
  };
  stage.addEventListener('pointerup', letGo);
  stage.addEventListener('pointercancel', letGo);
  section.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    const step = { ArrowDown: 1, ArrowRight: 1, PageDown: 5, ArrowUp: -1, ArrowLeft: -1, PageUp: -5 }[e.key];
    if (step) { e.preventDefault(); goTo(Math.max(0, Math.min(N - 1, front + step))); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); goTo(e.key === 'Home' ? 0 : N - 1); return; }
    if (e.key === 'Enter' && e.target === stage) { e.preventDefault(); location.hash = `#/archive/${encodeURIComponent(list[front].id)}`; }
  });

  requestAnimationFrame(() => { size(); goal(); pos = target; t0 = performance.now(); front = -1; frame(t0); railAway(); });
  show(0);
  return section;
}
