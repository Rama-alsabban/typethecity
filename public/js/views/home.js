// Home: a living letter composition. No hero, no gallery.
// The archive's letters run a loop: a turning ring, a cloud, a fall into one letter, the
// word (with each letter's source N° under it), then a field of letters around it.
// Blue means one thing here: a letter from the same photo as a letter in the word.
import { EASE, DUR } from '../motion.js';
import { state, variantsFor, missingLetters, subscribe } from '../store.js';
// a shade for one letter of the crowd: mostly the deep and middle blues, the light ones sparing
const SHADE_WEIGHTS = [['b1', 0.22], ['b2', 0.27], ['b3', 0.22], ['b4', 0.18], ['b5', 0.11]];
const shadeOf = (r) => { let t = 0; for (const [b, w] of SHADE_WEIGHTS) { t += w; if (r < t) return b; } return 'b5'; };
import { h, glyph, describe, seeded, plural } from '../ui.js';
import { INCOMPLETE } from '../incomplete.js';
import { WEAK } from '../weak.js';
const LEAD = (l) => !INCOMPLETE.has(l.id) && !WEAK.has(l.id);
import { firstVisit, play } from '../opening.js';

const WORDS = ['BARCELONA', 'CARRER', 'TALLER', 'EL BORN', 'LLETRES', 'AMOR', 'CIUTAT'];
const ROUND = new Set('OCGQSDU0689');
const DIAG = new Set('AVWYXKZ47');

// Optical sidebearing by shape class: rounds and diagonals sit closer.
function track(ch, size) {
  return size * (0.07 - (ROUND.has(ch) ? 0.035 : 0) - (DIAG.has(ch) ? 0.045 : 0));
}

export function mount(main, route = {}) {
  const stage = h('div', { class: 'home-stage', 'aria-label': 'Letter composition' });
  const credit = h('div', { class: 'credit', 'aria-hidden': 'true' });
  const wordLabel = h('span', { class: 'label' });
  const nextBtn = h('button', { type: 'button', onclick: () => next() }, 'Next word');
  const replayBtn = h('button', { type: 'button', class: 'link', onclick: () => openWith() }, 'Replay opening');
  const info = h('span', { class: 'label' });
  const foot = h('div', { class: 'home-foot' }, h('div', { class: 'row' }, wordLabel, nextBtn, replayBtn), info);
  main.append(stage, credit, foot);

  let wordIndex = 0;
  let seedBump = 0;
  let anims = [];
  let pieces = [];          // { el, btn, cx, cy, reach, sat } cached for the pointer lean
  let busy = false;
  let opening = null;       // the cutting log, while it runs
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  let reduce = mq.matches;

  // ---------- the loop: ring → cloud → collapse → word → field ----------
  // One set of letters moves through five formations. Each piece has a fixed box (its
  // largest size) and every formation is a transform of it, so letters only ever shrink
  // from their drawn size and stay sharp.
  let run = 0;              // bumps to stop a running loop
  let hovering = false;     // the loop waits on the word and the field while a letter is pointed at
  let wordBox = null;

  function layout({ enter = true, start = 'ring' } = {}) {
    run++;
    for (const a of anims) a.cancel();
    anims = [];
    pieces = [];
    stage.replaceChildren();
    credit.replaceChildren();
    main.querySelector('.home-empty')?.remove();

    const letters = state.archive.letters;
    const missing = missingLetters();
    info.textContent = `${plural(letters.length, 'letter')} · ${plural(state.archive.sources.length, 'source')}${missing.length && letters.length ? ` · missing ${missing.join(' ')}` : ''}`;

    if (!letters.length) {
      wordLabel.textContent = '';
      nextBtn.hidden = true;
      replayBtn.hidden = true;
      main.append(h('div', { class: 'home-empty' },
        h('div', { class: 'gaps', 'aria-hidden': 'true' }, ...'BARCELONA'.split('').map(() => h('span'))),
        h('p', { class: 'label' }, 'The archive is empty'),
        h('a', { class: 'btn', href: '#/workshop' }, 'Cut the first letters')));
      return;
    }
    nextBtn.hidden = false;
    replayBtn.hidden = false;

    const word = WORDS[wordIndex];
    wordLabel.textContent = word;
    const rand = seeded(`${word}-${seedBump}`);
    const W = innerWidth;
    const H = innerHeight;
    const M = Math.min(W, H);
    const small = W < 700;
    const footH = foot.offsetHeight || 60;
    const top = 64, bottom = H - footH - 8;

    // The word: one line, centred, letters at a shared optical cap height.
    const picks = word.split('').map((ch) => {
      if (ch === ' ') return { space: true, ch, ratio: 0.32 };
      const all = variantsFor(ch).filter((l) => !l.lc && LEAD(l));
      const big = all.filter((l) => l.h >= 90);
      const vs = big.length ? big : all.length ? all : variantsFor(ch).filter(LEAD);
      if (!vs.length) return { gap: true, ch, ratio: 0.6 };
      const l = vs[Math.floor(rand() * vs.length)];
      return { l, ch, ratio: l.w / l.h };
    });
    const unit = (p) => p.ratio + (p.space ? 0 : track(p.ch, 1));
    const totalRatio = picks.reduce((s, p) => s + unit(p), 0);
    const lineH = Math.min(H * (small ? 0.2 : 0.34), (W * 0.88) / totalRatio);
    let x = (W - totalRatio * lineH) / 2;
    const x0 = x;
    const baseY = H * 0.47 + lineH * 0.32;
    const used = new Set();
    const wordSrc = new Set();
    credit.style.top = `${baseY + lineH * 0.1}px`;

    const word0 = [];
    picks.forEach((p) => {
      const w = p.ratio * lineH;
      if (p.gap) {
        stage.append(h('span', { class: 'gap-mark piece fixed', title: `No ${p.ch} in the archive yet`, style: { left: `${x}px`, top: `${baseY - lineH * 0.7}px`, width: `${w}px`, height: `${lineH * 0.7}px` } }));
        credit.append(h('span', { class: 'gap', style: { left: `${x}px`, width: `${w}px` } }, `[${p.ch}]`));
      } else if (!p.space) {
        used.add(p.l.id);
        wordSrc.add(p.l.src);
        const hJit = lineH * (0.96 + rand() * 0.08);
        word0.push({ l: p.l, spell: { cx: x + w / 2, cy: baseY - hJit / 2, h: hJit, r: (rand() - 0.5) * 3, o: 1 } });
        const n = state.sourceById.get(p.l.src)?.n || '';
        credit.append(h('a', { href: `#/archive/${encodeURIComponent(p.l.src)}`, tabindex: '-1', style: { left: `${x}px`, width: `${w}px` } }, n));
      }
      x += unit(p) * lineH;
    });
    wordBox = { x0: x0 - lineH * 0.25, x1: x + lineH * 0.25, y0: baseY - lineH * 1.2, y1: baseY + lineH * 0.1 + 34 };

    // The others: a crowd from the whole archive, each in one of the blues, spread at random so
    // overlapping letters part. A few come from the word's own photos; they print royal blue (b3).
    const N = small ? 110 : 210;
    const rest = letters.filter((l) => !used.has(l.id) && l.h >= 40 && LEAD(l));
    const kin = rest.filter((l) => wordSrc.has(l.src));
    const crowd = [];
    for (let i = 0; i < N && rest.length; i++) {
      const fromKin = i < Math.min(6, kin.length);
      const pool = fromKin ? kin : rest;
      const l = pool.splice(Math.floor(rand() * pool.length), 1)[0];
      if (fromKin) rest.splice(rest.indexOf(l), 1);
      if (l) crowd.push({ l, tint: fromKin ? 'b3' : shadeOf(rand()) });
    }

    // Field: a grid over the whole page with a hole where the word stands.
    const hole = (cx, cy, c) => cx + c / 2 > wordBox.x0 && cx - c / 2 < wordBox.x1 && cy + c / 2 > wordBox.y0 && cy - c / 2 < wordBox.y1;
    let cell = Math.sqrt(Math.max(1, (W * (bottom - top)) - (wordBox.x1 - wordBox.x0) * (wordBox.y1 - wordBox.y0)) / crowd.length);
    let cells = [];
    for (let tries = 0; tries < 8; tries++) {
      cells = [];
      const cols = Math.floor(W / cell), rows = Math.floor((bottom - top) / cell);
      const ox = (W - cols * cell) / 2 + cell / 2, oy = top + ((bottom - top) - rows * cell) / 2 + cell / 2;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const cx = ox + c * cell, cy = oy + r * cell;
        if (!hole(cx, cy, cell)) cells.push([cx, cy]);
      }
      if (cells.length >= crowd.length) break;
      cell *= 0.94;
    }
    // shuffle which letter lands in which cell
    const order = cells.map((c, i) => [rand(), i]).sort((p, q) => p[0] - q[0]).map((p) => cells[p[1]]);

    const all = [...word0.map((w) => ({ ...w, word: true })), ...crowd];
    const count = all.length;
    const ringH = M * (small ? 0.075 : 0.06);
    all.forEach((p, k) => {
      const ratio = p.l.w / p.l.h;
      // ring: a thick, turning vortex
      const t = k / count;
      const rBase = ((((t * 360 * 3 + 90) % 360) + 360) % 360) - 180;
      p.ring = (spin) => {
        const ang = t * Math.PI * 2 * 3 + spin;
        const R = M * (0.2 + 0.11 * ((k * 7) % 11) / 11);
        return { cx: W / 2 + Math.cos(ang) * R, cy: H * 0.5 + Math.sin(ang) * R, h: ringH * (0.85 + ((k * 5) % 7) / 20), r: rBase + (spin * 180) / Math.PI, o: 1 };
      };
      // cloud: scattered over the page, small, turned
      const cx = rand() * W, cy = top + rand() * (bottom - top);
      const ch = M * (0.025 + rand() * 0.05), cr = (rand() - 0.5) * 70;
      const dx = (rand() - 0.5) * M * 0.12, dy = (rand() - 0.5) * M * 0.12;
      p.cloud = (drift) => ({ cx: cx + dx * drift, cy: cy + dy * drift, h: ch, r: cr + drift * 6, o: 1 });
      // collapse: everything falls into the first letter of the word
      const hero = k === 0;
      const big = Math.min(H * 0.5, (W * 0.6) / ratio);
      p.collapse = hero ? { cx: W / 2, cy: H * 0.48, h: big, r: 0, o: 1 }
        : { cx: W / 2 + (rand() - 0.5) * 20, cy: H * 0.48 + (rand() - 0.5) * 20, h: Math.max(2, ch * 0.15), r: cr, o: 0 };
      // word: the word stands; the crowd waits, folded, at the centre
      if (!p.word) p.spell = { ...p.collapse, o: 0 };
      // field: the crowd fills the grid; extras stay folded
      const c = order[k - word0.length];
      p.field = p.word ? p.spell
        : c ? { cx: c[0], cy: c[1], h: Math.min(cell * 0.7, (cell * 0.78) / ratio), r: 0, o: 1 } : p.spell;
      // the box: the largest size this letter is ever shown at
      p.h0 = Math.max(p.ring(0).h, ch, p.collapse.h, p.spell.h, p.field.h);
      p.w0 = p.h0 * ratio;
      makePiece(p, k);
    });

    if (reduce) { place('field'); credit.style.opacity = 1; return; }
    if (start === 'field') { place('field'); credit.style.opacity = 1; loop(run, 'field'); return; }
    place('ring', -0.5, 0);
    credit.style.opacity = 0;
    if (enter) loop(run, 'ring');
  }

  const tf = (p, f) => `translate(${(f.cx - p.w0 / 2).toFixed(1)}px, ${(f.cy - p.h0 / 2).toFixed(1)}px) rotate(${f.r.toFixed(1)}deg) scale(${(f.h / p.h0).toFixed(4)})`;
  function target(p, form, arg) {
    const f = form === 'ring' ? p.ring(arg) : form === 'cloud' ? p.cloud(arg) : p[form];
    return f;
  }
  function makePiece(p, k) {
    const l = p.l;
    p.btn = h('button', { class: 'letter-btn', type: 'button', 'aria-label': `${describe(l)}. Open in archive`, tabindex: p.word ? '0' : '-1',
      onclick: () => { location.hash = `#/archive/${encodeURIComponent(l.src)}?letter=${encodeURIComponent(l.id)}`; } },
    glyph(l, { tint: p.tint, eager: true }));
    p.el = h('div', { class: `piece${p.word ? ' word' : ' sat'}`, style: { left: '0px', top: '0px', width: `${p.w0}px`, height: `${p.h0}px` } }, p.btn);
    p.el.addEventListener('pointerenter', () => { hovering = true; });
    p.el.addEventListener('pointerleave', () => { hovering = false; });
    p.k = k;
    p.sat = !p.word;
    stage.append(p.el);
    pieces.push(p);
  }
  // Jump every piece to a formation, no motion.
  function place(form, arg, opacity) {
    for (const p of pieces) {
      const f = target(p, form, arg);
      p.cur = { ...f, o: opacity ?? f.o };
      p.el.style.transform = tf(p, p.cur);
      p.el.style.opacity = p.cur.o;
      p.el.style.pointerEvents = p.cur.o ? '' : 'none';
      cacheLean(p);
    }
  }
  // Move every piece to a formation; resolves when the last one lands.
  function go(form, arg, { dur, easing = EASE.out, stagger = 0, opacity } = {}) {
    const list = [];
    for (const p of pieces) {
      const f = target(p, form, arg);
      const to = { ...f, o: opacity ?? f.o };
      const delay = typeof stagger === 'function' ? stagger(p) : stagger * Math.min(p.k, 60);
      const a = p.el.animate([
        { transform: tf(p, p.cur), opacity: p.cur.o },
        { transform: tf(p, to), opacity: to.o },
      ], { duration: dur, delay, easing, fill: 'backwards' });
      p.el.style.transform = tf(p, to);
      p.el.style.opacity = to.o;
      p.el.style.pointerEvents = to.o ? '' : 'none';
      p.cur = to;
      cacheLean(p);
      anims.push(a);
      list.push(a.finished);
    }
    return Promise.allSettled(list).then(() => { anims = anims.filter((a) => a.playState === 'running'); });
  }
  function cacheLean(p) { p.cx = p.cur.cx; p.cy = p.cur.cy; p.reach = 120 + p.cur.h * 0.5; }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function hold(id, ms) {
    await sleep(ms);
    while (hovering && id === run) await sleep(250);   // a letter is being looked at: wait
  }
  async function loop(id, from) {
    const alive = () => id === run;
    const wordFirst = (p) => (p.word ? 80 + p.k * 70 : 0);
    if (from === 'ring') {
      await go('ring', 0, { dur: 700, stagger: 4 });                       if (!alive()) return;
      await go('ring', 0.9, { dur: 1900, easing: 'linear' });              if (!alive()) return;
      await go('cloud', 0, { dur: 1000, stagger: 3 });                     if (!alive()) return;
      await go('cloud', 1, { dur: 1500, easing: EASE.soft });              if (!alive()) return;
      await go('collapse', 0, { dur: 800, easing: 'cubic-bezier(.7, 0, .2, 1)', stagger: 2 }); if (!alive()) return;
      await sleep(450);                                                     if (!alive()) return;
      credit.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.slow, delay: 700, fill: 'forwards', easing: EASE.out });
      await go('spell', 0, { dur: 950, stagger: wordFirst });              if (!alive()) return;
      await hold(id, 3400);                                                 if (!alive()) return;
      await go('field', 0, { dur: 1100, stagger: 3 });                     if (!alive()) return;
    }
    credit.style.opacity = 1;
    await hold(id, 2600);                                                   if (!alive()) return;
    credit.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.base, fill: 'forwards' });
    await go('field', 0, { dur: 420, easing: EASE.in, opacity: 0 });       if (!alive()) return;
    wordIndex = (wordIndex + 1) % WORDS.length;
    seedBump++;
    layout();
  }

  async function next() {
    if (busy) return;
    busy = true;
    run++;
    for (const a of anims) a.cancel();
    anims = [];
    if (!reduce && pieces.length) {
      // freeze where they are, then fade out
      for (const p of pieces) { p.el.style.transform = tf(p, p.cur); }
      credit.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.quick, fill: 'forwards' });
      await go('field', 0, { dur: 300, easing: EASE.in, opacity: 0 }).catch(() => {});
    }
    wordIndex = (wordIndex + 1) % WORDS.length;
    seedBump++;
    layout();
    busy = false;
  }

  // Satellites lean away from the pointer; the word only tilts. Positions are cached at
  // layout time, so a pointer move writes transforms and never reads layout.
  let px = -9999; let py = -9999; let raf = 0;
  const onMove = (e) => { px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(lean); };
  const onLeave = () => { px = py = -9999; if (!raf) raf = requestAnimationFrame(lean); };
  function lean() {
    raf = 0;
    for (const p of pieces) {
      const dx = p.cx - px; const dy = p.cy - py;
      const d = Math.hypot(dx, dy);
      if (d < p.reach) {
        const f = (1 - d / p.reach) ** 2 * (p.sat ? 28 : 4);
        p.btn.style.transform = `translate(${(dx / (d || 1)) * f}px, ${(dy / (d || 1)) * f}px) rotate(${(dx / (d || 1)) * f * 0.3}deg)`;
        p.leaning = true;
      } else if (p.leaning) { p.btn.style.transform = ''; p.leaning = false; }
    }
  }
  function bindPointer() {
    stage.removeEventListener('pointermove', onMove);
    stage.removeEventListener('pointerleave', onLeave);
    if (!reduce) {
      stage.addEventListener('pointermove', onMove);
      stage.addEventListener('pointerleave', onLeave);
    }
  }
  const onMotionPref = () => { reduce = mq.matches; bindPointer(); layout({ enter: false }); };
  mq.addEventListener('change', onMotionPref);
  bindPointer();

  // The opening plays once, on the first visit, when the site is opened on the homepage.
  function openWith() {
    if (opening?.running || !state.archive.letters.length) return;
    opening = play({
      targets: () => pieces.filter((p) => p.cur.o).map((p) => ({ l: p.l, x: p.cur.cx - (p.w0 * p.cur.h / p.h0) / 2, y: p.cur.cy - p.cur.h / 2, w: p.w0 * p.cur.h / p.h0, h: p.cur.h, rot: p.cur.r, tint: p.tint, sat: p.sat })),
      info,
      reduce,
    });
  }
  const first = route.first && firstVisit() && state.archive.letters.length > 0;
  layout(first ? { start: 'field' } : {});
  if (first) openWith();
  let t = 0;
  const onResize = () => { clearTimeout(t); t = setTimeout(() => layout({ enter: false }), 150); };
  addEventListener('resize', onResize);
  const unsub = subscribe((what) => { if (what === 'archive') layout({ enter: false }); });
  return () => {
    removeEventListener('resize', onResize); unsub(); mq.removeEventListener('change', onMotionPref);
    run++; for (const a of anims) a.cancel(); cancelAnimationFrame(raf);
    opening?.cancel();
  };
}
