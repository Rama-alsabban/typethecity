// Objects: physical things from the photographs, printed only with the letters cut from their own
// photo, built as flat nets that fold into 3D with CSS transforms (no library). Sizes in millimetres.
import { h, glyph, seeded, letterUrl, metrics } from './ui.js';
import { state, lettersOf, COLOURS } from './store.js';

// Sizes follow the photographed face's own proportions. `faces`: the sides the camera saw, cut out of
// the photo with SAM 2 and straightened (recognize-letter/tools/object_faces.py), stored in R2 objects/.
// Every side the camera never saw carries the letters cut from that photo instead.
export const OBJECTS = [
  { id: 'milk', name: 'Oat milk carton', src: 'bebida-de', kind: 'box', w: 75, h: 195, d: 60, words: ['bebida', 'AVENA'], faces: { front: 'milk-front' } },
  { id: 'card', name: 'T-mobilitat card', src: 't-mobilitat', kind: 'box', w: 86, h: 51.5, d: 2, words: ['T', 'mobilitat'], faces: { front: 'card-front' } },
  { id: 'rice', name: 'Rice drink carton', src: 'arroz', kind: 'box', w: 79, h: 200, d: 58, words: ['ARROZ'], faces: { front: 'rice-front' } },
  { id: 'sardines', name: 'Sardine tin', src: 'sardinhas', kind: 'box', w: 105, h: 59, d: 24, words: ['SARDINHAS'], faces: { front: 'sardines-front' } },
  { id: 'cockles', name: 'Cockle tin', src: 'berberechos', kind: 'tin', d: 84, h: 34, words: ['BERBERECHOS'], faces: { lid: 'cockles-lid' } },
  { id: 'glovo', name: 'Glovo delivery box', src: 'glovo', kind: 'box', w: 225, h: 260, d: 200, words: ['Glovo'], faces: { front: 'glovo-front' } },
];
export const faceUrl = (name) => `/img/objects/${encodeURIComponent(name)}.webp`;

const N = 20;                 // sides of a round tin
const TRACK = 0.05, GAP = 0.45, SPACE = 0.32, LEAD = 1.16;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);

const unitW = (l) => metrics(l, 1).hh * l.w / l.h;

// Picks a collected version of each character from this object's own letters; none = a gap.
function picker(letters, rnd) {
  const used = new Set();
  return (ch) => {
    const C = ch.toUpperCase();
    const lower = ch !== C;
    const same = letters.filter((l) => l.ch === C && l.lc === lower);
    const any = same.length ? same : letters.filter((l) => l.ch === C);
    if (!any.length) return null;
    const fresh = any.filter((l) => !used.has(l.id));
    const pool = fresh.length ? fresh : any;
    const l = pool[Math.floor(rnd() * pool.length)];
    used.add(l.id);
    return l;
  };
}

// Sets words flush left in a box, choosing the line breaks that give the largest letters.
function setWords(words, pick, box) {
  const ws = words.map((w) => [...w].map((ch) => (/[\p{L}\p{N}]/u.test(ch) ? pick(ch) : null)));
  const width = (line) => line.reduce((sum, w, i) => sum + (i ? SPACE : 0)
    + w.reduce((a, l) => a + (l ? unitW(l) + TRACK : GAP), 0), 0);
  let best = null;
  for (let mask = 0; mask < 1 << (ws.length - 1); mask++) {
    const lines = [[ws[0]]];
    for (let i = 1; i < ws.length; i++) (mask >> (i - 1)) & 1 ? lines.push([ws[i]]) : lines.at(-1).push(ws[i]);
    const s = Math.min(box.w / Math.max(...lines.map(width)), box.h / (lines.length * LEAD));
    if (!best || s > best.s) best = { s, lines };
  }
  const { s, lines } = best;
  const items = [];
  let y = box.y + (box.h - (lines.length * LEAD - (LEAD - 1)) * s) / 2;
  for (const line of lines) {
    let x = box.x;
    line.forEach((w, wi) => {
      if (wi) x += SPACE * s;
      for (const l of w) {
        if (!l) { x += GAP * s; continue; }
        const { hh, dy } = metrics(l, s);
        const lw = hh * l.w / l.h;
        items.push({ l, x, y: y + s + dy - hh, w: lw, h: hh });
        x += lw + TRACK * s;
      }
    });
    y += s * LEAD;
  }
  return items;
}

// Every letter the photo gave, in the order it was cut, in rows that fill the box.
function flow(letters, box) {
  const lay = (s) => {
    const items = [];
    let x = box.x, y = box.y;
    for (const l of letters) {
      const { hh, dy } = metrics(l, s);
      const lw = hh * l.w / l.h;
      if (x > box.x && x + lw > box.x + box.w) { x = box.x; y += s * 1.3; }
      items.push({ l, x, y: y + s + dy - hh, w: lw, h: hh });
      x += lw + TRACK * s;
    }
    return { items, bottom: y + s * 1.3 };
  };
  let lo = 0.5, hi = box.h;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (lay(m).bottom <= box.y + box.h) lo = m; else hi = m; }
  return lay(lo).items;
}

const face = (role, w, h, bg, ink, extra = {}) => ({ role, w, h, bg, ink, items: [], labels: [], children: [], off: 0, ...extra });

function sourceNo(src) { return state.archive.sources.find((s) => s.id === src)?.n ?? '—'; }

export function model(def, seed = 0) {
  const src = state.archive.sources.find((s) => s.id === def.src);
  const letters = lettersOf(def.src);
  const rnd = seeded(`${def.id}:${seed}`);
  const pick = picker(letters, rnd);
  const title = (src?.title || def.src).toUpperCase();
  const tag = `N° ${sourceNo(def.src)} · ${title}`;
  const count = `${letters.length} LETTERS · BARCELONA`;
  const m = { def, letters, tag, count };

  if (def.kind === 'tin') {
    const r = def.d / 2, pw = Math.PI * def.d / N, H = def.h, pad = H * 0.12;
    const strip = face('strip', pw * N, H, 'paper', 'ink');
    strip.items = [
      ...setWords(def.words, pick, { x: pad, y: pad, w: strip.w * 0.56, h: H - 2 * pad }),
      ...flow(letters, { x: strip.w * 0.6, y: pad, w: strip.w * 0.4 - pad, h: H - 2 * pad }),
    ];
    const panels = Array.from({ length: N }, (_, i) => face('panel', pw, H, 'paper', 'ink',
      { hinge: i ? 'right' : null, angle: 360 / N, start: 0, span: 0.75, clip: { strip, x: i * pw } }));
    for (let i = 1; i < N; i++) panels[i - 1].children.push(panels[i]);
    const lid = face('lid', def.d, def.d, 'blue', 'paper', { hinge: 'top', angle: 90, off: (pw - def.d) / 2, start: 0.55, span: 0.45, round: true });
    const first = def.faces?.lid ? null : pick(def.words[0][0]);
    lid.tex = def.faces?.lid;
    if (first) { const hh = def.d * 0.5; lid.items.push({ l: first, x: r - hh * first.w / first.h / 2, y: r - hh / 2, w: hh * first.w / first.h, h: hh }); }
    const base = face('base', def.d, def.d, 'ink', 'paper', { hinge: 'bottom', angle: -90, off: (pw - def.d) / 2, start: 0.55, span: 0.45, round: true });
    base.labels.push({ text: tag, x: r, y: r, size: def.d * 0.045, center: true });
    panels[0].children.push(lid, base);
    const apothem = pw / (2 * Math.tan(Math.PI / N));
    return Object.assign(m, {
      root: panels[0], strip,
      flat: { w: pw * N, h: H + 2 * def.d }, solid: Math.max(def.d, H) * 1.25,
      origin: (t) => ({ x: -lerp(pw * N / 2, pw / 2, t), y: -H / 2, z: apothem * t }),
      points: () => Array.from({ length: 16 }, (_, i) => [[r * Math.cos(i / 8 * Math.PI), -H / 2, r * Math.sin(i / 8 * Math.PI)],
        [r * Math.cos(i / 8 * Math.PI), H / 2, r * Math.sin(i / 8 * Math.PI)]]).flat(),
    });
  }

  const { w: W, h: H, d: D } = def;
  const pad = Math.min(W, H) * 0.08;
  const front = face('front', W, H, 'paper', 'ink');
  front.tex = def.faces?.front;
  if (!front.tex) front.items = setWords(def.words, pick, { x: pad, y: pad, w: W - 2 * pad, h: H - 2 * pad });
  const back = face('back', W, H, 'paper', 'ink', { hinge: 'right', angle: 90, start: 0.3, span: 0.55 });
  back.items = flow(letters, { x: pad, y: pad, w: W - 2 * pad, h: H - 2 * pad });
  const left = face('left', D, H, 'ink', 'paper', { hinge: 'left', angle: -90, start: 0, span: 0.55 });
  const right = face('right', D, H, 'ink', 'paper', { hinge: 'right', angle: 90, start: 0, span: 0.55, children: [back] });
  const top = face('top', W, D, 'blue', 'paper', { hinge: 'top', angle: 90, start: 0.45, span: 0.55 });
  const bottom = face('bottom', W, D, 'blue', 'paper', { hinge: 'bottom', angle: -90, start: 0.45, span: 0.55 });
  if (D >= 12) {
    const size = Math.min(D * 0.16, 3.4);
    left.labels.push({ text: tag, x: D / 2, y: H / 2, size, vertical: true, center: true });
    right.labels.push({ text: count, x: D / 2, y: H / 2, size, vertical: true, center: true });
    bottom.labels.push({ text: def.name.toUpperCase(), x: W / 2, y: D / 2, size, center: true });
    const first = pick(def.words.at(-1)[0]);
    if (first) {
      const hh = D * 0.7, lw = hh * first.w / first.h;
      top.items.push({ l: first, x: (W - lw) / 2, y: (D - hh) / 2, w: lw, h: hh });
    }
  }
  front.children.push(left, right, top, bottom);
  return Object.assign(m, {
    root: front,
    flat: { w: 2 * W + 2 * D, h: H + 2 * D }, solid: Math.hypot(W, H, D),
    origin: (t) => ({ x: -lerp(W, W / 2, t), y: -H / 2, z: (D / 2) * t }),
    points: () => [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a * W / 2, b * H / 2, c * D / 2]))),
  });
}

// ---------- DOM ----------

function placeItems(parent, items, S, ink, dx = 0) {
  for (const it of items) {
    const g = glyph(it.l, { tint: ink, eager: true, height: it.h * S });
    g.style.left = `${(it.x - dx) * S}px`;
    g.style.top = `${it.y * S}px`;
    g.style.width = `${it.w * S}px`;
    parent.append(g);
  }
}

function buildFace(f, S, parent) {
  const el = h('div', { class: `face role-${f.role}${f.round ? ' round' : ''}` });
  Object.assign(el.style, { width: `${f.w * S}px`, height: `${f.h * S}px` });
  const o = `${f.off * S}px`;
  if (f.hinge === 'right') Object.assign(el.style, { left: `${parent.w * S}px`, top: o, transformOrigin: '0 50%' });
  if (f.hinge === 'left') Object.assign(el.style, { left: `${-f.w * S}px`, top: o, transformOrigin: '100% 50%' });
  if (f.hinge === 'top') Object.assign(el.style, { top: `${-f.h * S}px`, left: o, transformOrigin: '50% 100%' });
  if (f.hinge === 'bottom') Object.assign(el.style, { top: `${parent.h * S}px`, left: o, transformOrigin: '50% 0' });
  const skin = h('div', { class: `skin bg-${f.bg}` });
  if (f.tex) skin.append(h('img', { class: 'tex', src: faceUrl(f.tex), alt: '', draggable: false, decoding: 'async' }));
  if (f.clip) {
    const surface = h('div', { class: 'surface' });
    Object.assign(surface.style, { width: `${f.clip.strip.w * S}px`, left: `${-f.clip.x * S}px` });
    placeItems(surface, f.clip.strip.items, S, f.clip.strip.ink);
    skin.append(surface);
  } else {
    placeItems(skin, f.items, S, f.ink);
  }
  for (const lb of f.labels) {
    const t = h('span', { class: `face-label${lb.vertical ? ' vertical' : ''}` }, lb.text);
    Object.assign(t.style, { left: `${lb.x * S}px`, top: `${lb.y * S}px`, fontSize: `${lb.size * S}px`, color: f.ink === 'paper' ? 'var(--paper)' : 'var(--ink)' });
    skin.append(t);
  }
  el.append(skin, h('div', { class: 'inside' }));
  for (const c of f.children) el.append(buildFace(c, S, f));
  f.el = el;
  return el;
}

// A folding object: setFold(0) is the flat net, setFold(1) the closed object.
export function build(def, { scale = 1, seed = 0 } = {}) {
  const m = model(def, seed);
  const spin = h('div', { class: 'spin' });
  const root = buildFace(m.root, scale, null);
  spin.append(root);
  const el = h('div', { class: 'obj3d' }, spin);
  let t = 1, rx = 0, ry = 0;
  const walk = (f, fn) => { fn(f); f.children.forEach((c) => walk(c, fn)); };
  const apply = () => {
    walk(m.root, (f) => {
      if (!f.hinge) return;
      const a = f.angle * ease(clamp01((t - f.start) / f.span));
      f.el.style.transform = f.hinge === 'left' || f.hinge === 'right' ? `rotateY(${a}deg)` : `rotateX(${a}deg)`;
    });
    const o = m.origin(t);
    root.style.transform = `translate3d(${o.x * scale}px, ${o.y * scale}px, ${o.z * scale}px)`;
    spin.style.transform = `rotateX(${rx * t}deg) rotateY(${ry * t}deg)`;
  };
  apply();
  return {
    el, model: m,
    get fold() { return t; },
    setFold(v) { t = clamp01(v); apply(); },
    setRotation(x, y) { rx = x; ry = y; apply(); },
  };
}

// How far below its centre an object reaches when turned (rotateX · rotateY · rotateZ), in mm.
export function reach(m, rx, ry, rz) {
  const r = (d) => d * Math.PI / 180;
  let low = 0;
  for (let [x, y, z] of m.points()) {
    [x, y] = [x * Math.cos(r(rz)) - y * Math.sin(r(rz)), x * Math.sin(r(rz)) + y * Math.cos(r(rz))];
    [x, z] = [x * Math.cos(r(ry)) + z * Math.sin(r(ry)), -x * Math.sin(r(ry)) + z * Math.cos(r(ry))];
    [y, z] = [y * Math.cos(r(rx)) - z * Math.sin(r(rx)), y * Math.sin(r(rx)) + z * Math.cos(r(rx))];
    low = Math.max(low, y);
  }
  return low;
}

// ---------- flat net as SVG, at real size (1 unit = 1 mm) ----------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function letterPath(l) {
  const text = await (await fetch(letterUrl(l.id, l.v))).text();
  return { vb: text.match(/viewBox="([^"]+)"/)[1], d: text.match(/\sd="([^"]+)"/)[1] };
}

export async function netSvg(m) {
  const paths = new Map();
  const all = [];
  const out = [], folds = [], cuts = [], texs = [];
  const tint = (c) => COLOURS[c];
  const items = (list, ox, oy, ink) => list.forEach((it) => all.push({ it, x: ox + it.x, y: oy + it.y, ink }));
  const put = (f, x, y) => {
    if (f.round) {
      out.push(`<circle cx="${x + f.w / 2}" cy="${y + f.h / 2}" r="${f.w / 2}" fill="${tint(f.bg)}"/>`);
      cuts.push(`<circle cx="${x + f.w / 2}" cy="${y + f.h / 2}" r="${f.w / 2}"/>`);
    } else if (f.role !== 'panel') {
      out.push(`<rect x="${x}" y="${y}" width="${f.w}" height="${f.h}" fill="${tint(f.bg)}"/>`);
      const edges = { top: [x, y, x + f.w, y], bottom: [x, y + f.h, x + f.w, y + f.h], left: [x, y, x, y + f.h], right: [x + f.w, y, x + f.w, y + f.h] };
      const foldSides = new Set(f.children.map((c) => c.hinge));
      if (f.hinge) foldSides.add({ right: 'left', left: 'right', top: 'bottom', bottom: 'top' }[f.hinge]);
      for (const [side, [a, b, c, d]] of Object.entries(edges)) (foldSides.has(side) ? folds : cuts).push(`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`);
    }
    if (f.tex) texs.push({ name: f.tex, x, y, w: f.w, h: f.h });
    items(f.items, x, y, f.ink);
    for (const lb of f.labels) {
      const tr = lb.vertical ? ` transform="rotate(90 ${x + lb.x} ${y + lb.y})"` : '';
      out.push(`<text x="${x + lb.x}" y="${y + lb.y}" font-size="${lb.size}" fill="${tint(f.ink)}" text-anchor="middle" dominant-baseline="middle"${tr}>${esc(lb.text)}</text>`);
    }
    for (const c of f.children) {
      const p = { right: [x + f.w, y + c.off], left: [x - c.w, y + c.off], top: [x + c.off, y - c.h], bottom: [x + c.off, y + f.h] }[c.hinge];
      put(c, ...p);
    }
  };
  let tab;
  if (m.strip) {
    const s = m.strip;
    out.push(`<rect x="0" y="0" width="${s.w}" height="${s.h}" fill="${tint(s.bg)}"/>`);
    cuts.push(`<line x1="0" y1="0" x2="${s.w}" y2="0"/>`, `<line x1="0" y1="${s.h}" x2="${s.w}" y2="${s.h}"/>`, `<line x1="0" y1="0" x2="0" y2="${s.h}"/>`);
    folds.push(`<line x1="${s.w}" y1="0" x2="${s.w}" y2="${s.h}"/>`);
    items(s.items, 0, 0, s.ink);
    tab = [s.w, 0, s.h];
    const pw = m.root.w;
    for (const c of m.root.children) put(c, c.off, c.hinge === 'top' ? -c.h : s.h);
    void pw;
  } else {
    put(m.root, 0, 0);
    const W = m.def.w, D = m.def.d;
    tab = [2 * W + D, 0, m.def.h];
  }
  // one glue tab on the last free edge, so the net closes into the object
  const [tx, ty, th] = tab, tw = Math.min(12, th * 0.3);
  cuts.push(`<polyline points="${tx},${ty} ${tx + tw},${ty + tw} ${tx + tw},${ty + th - tw} ${tx},${ty + th}"/>`);
  out.push(`<text x="${tx + tw / 2}" y="${ty + th / 2}" font-size="${Math.min(2.6, tw * 0.3)}" fill="${COLOURS.ink}" text-anchor="middle" dominant-baseline="middle" transform="rotate(90 ${tx + tw / 2} ${ty + th / 2})">GLUE</text>`);

  // photo faces travel inside the file, so the net prints anywhere
  for (const t of texs) {
    const blob = await (await fetch(faceUrl(t.name))).blob();
    const uri = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
    out.push(`<image href="${uri}" x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" preserveAspectRatio="none"/>`);
  }
  for (const a of all) if (!paths.has(a.it.l.id)) paths.set(a.it.l.id, letterPath(a.it.l));
  const resolved = new Map(await Promise.all([...paths].map(async ([id, p]) => [id, await p])));
  for (const { it, x, y, ink } of all) {
    const p = resolved.get(it.l.id);
    out.push(`<svg x="${x}" y="${y}" width="${it.w}" height="${it.h}" viewBox="${p.vb}" preserveAspectRatio="none"><path fill="${tint(ink)}" fill-rule="evenodd" d="${p.d}"/></svg>`);
  }

  const minX = m.strip ? Math.min(0, m.root.children[0].off) : -m.def.d;
  const minY = m.strip ? -m.def.d : -m.def.d;
  const maxX = m.strip ? m.strip.w + 12 : 2 * m.def.w + 2 * m.def.d + 12;
  const maxY = m.strip ? m.strip.h + m.def.d : m.def.h + m.def.d;
  const M = 12, x0 = minX - M, y0 = minY - M, w = maxX - minX + 2 * M, h = maxY - minY + 2 * M + 8;
  const caption = `${m.def.name.toUpperCase()} · ${m.tag} · ${m.letters.length} LETTERS — CUT ON INK · FOLD ON DASHED BLUE`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="${x0} ${y0} ${w} ${h}">
<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${COLOURS.paper}"/>
<g font-family="IBM Plex Mono, monospace" letter-spacing="0.08em">${out.join('')}</g>
<g fill="none" stroke="${COLOURS.ink}" stroke-width="0.3">${cuts.join('')}</g>
<g fill="none" stroke="${COLOURS.blue}" stroke-width="0.3" stroke-dasharray="2 1.5">${folds.join('')}</g>
<text x="${x0 + M}" y="${y0 + h - M / 2}" font-family="IBM Plex Mono, monospace" font-size="2.4" letter-spacing="0.08em" fill="${COLOURS.ink}">${esc(caption)}</text>
</svg>`;
}
