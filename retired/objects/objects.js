// Objects: things from the photographs in a pile; open one to turn it and fold it flat.
import { h } from '../ui.js';
import { OBJECTS, build, reach, netSvg } from '../objects3d.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Resting poses in the pile: x = centre as a share of the width, z = depth, angles in degrees.
const POSES = {
  glovo: { x: 0.79, z: -80, rx: -14, ry: -26, rz: 0 },
  rice: { x: 0.6, z: -10, rx: -10, ry: 32, rz: -9 },
  milk: { x: 0.49, z: 30, rx: -12, ry: -38, rz: 4 },
  sardines: { x: 0.33, z: 50, rx: 24, ry: 18, rz: -14 },
  cockles: { x: 0.19, z: -20, rx: -58, ry: 0, rz: 12 },
  card: { x: 0.42, z: 110, rx: 72, ry: 0, rz: -26 },
};

let view = null;

export function mount(main, route) {
  const root = h('div', { class: 'obj-page' });
  main.append(root);
  let stop = null;
  const show = (r) => {
    if (stop) stop();
    root.replaceChildren();
    const def = OBJECTS.find((o) => o.id === r.rest[0]);
    stop = def ? detail(root, def) : pile(root);
  };
  view = { update: show };
  show(route);
  return () => { if (stop) stop(); view = null; };
}

export function update(route) { view?.update(route); }

// ---------- the pile ----------

function pile(root) {
  const floor = h('div', { class: 'pile', role: 'list', 'aria-label': 'Objects' });
  root.append(h('div', { class: 'obj-head' },
    h('span', { class: 'label' }, `Objects · ${OBJECTS.length} things from the photographs`),
    h('span', { class: 'label muted' }, 'Open one to fold it flat')), floor);

  const items = [];
  const layout = () => {
    floor.replaceChildren();
    items.length = 0;
    const W = floor.clientWidth, H = floor.clientHeight;
    const S = Math.max(0.45, Math.min(1.35, W / 1000));
    OBJECTS.forEach((def, i) => {
      const p = POSES[def.id];
      const obj = build(def, { scale: S });
      obj.setRotation(0, 0);
      obj.el.querySelector('.spin').style.transform = `rotateX(${p.rx}deg) rotateY(${p.ry}deg) rotateZ(${p.rz}deg)`;
      const low = reach(obj.model, p.rx, p.ry, p.rz) * S;
      const n = obj.model.letters.length;
      const a = h('a', { class: 'pile-item', role: 'listitem', href: `#/objects/${def.id}`, 'aria-label': `${def.name}, ${n} letters. Open` },
        h('div', { class: 'drop' }, h('div', { class: 'lift' }, obj.el)),
        h('span', { class: 'label pile-name' }, def.name));
      // the camera looks down from 40% height, so things nearer the viewer land lower: lift them by their depth
      a.style.transform = `translate3d(${p.x * W}px, ${H * 0.9 - low - Math.max(0, p.z) * 0.55}px, ${p.z}px)`;
      a.style.zIndex = String(Math.round(p.z + 400));
      floor.append(a);
      items.push({ a, i });
    });
  };
  layout();
  if (!reduce()) {
    for (const { a, i } of items) {
      a.querySelector('.drop').animate([
        { transform: 'translateY(-110vh) rotateZ(-8deg)' },
        { transform: 'translateY(0) rotateZ(0)', offset: 0.72, easing: 'cubic-bezier(.3,0,.7,.4)' },
        { transform: 'translateY(-3%) rotateZ(1deg)', offset: 0.86 },
        { transform: 'translateY(0) rotateZ(0)' },
      ], { duration: 900, delay: 140 * i, easing: 'cubic-bezier(.45,0,.9,.5)', fill: 'backwards' });
    }
  }
  let w = innerWidth;
  const onResize = () => { if (Math.abs(innerWidth - w) > 40) { w = innerWidth; layout(); } };
  addEventListener('resize', onResize);
  return () => removeEventListener('resize', onResize);
}

// ---------- one object ----------

function detail(root, def) {
  const stage = h('div', { class: 'obj-stage', 'aria-label': `${def.name}. Drag to turn` });
  const range = h('input', { type: 'range', min: 0, max: 100, value: 100, id: 'obj-fold', 'aria-label': 'Fold' });
  const toggle = h('button', { type: 'button' }, 'Flatten');
  const shuffle = h('button', { type: 'button' }, 'Other letters');
  const save = h('button', { type: 'button' }, 'Export net · SVG');
  let seed = 0, obj = null, rx = -16, ry = -32, t = 1, raf = 0, drag = null;

  const others = OBJECTS.map((o) => h('a', { href: `#/objects/${o.id}`, class: `label${o.id === def.id ? ' on' : ''}`, 'aria-current': o.id === def.id ? 'page' : null }, o.name));
  root.append(
    h('div', { class: 'obj-head' },
      h('a', { class: 'label', href: '#/objects' }, '← Objects'),
      h('span', { class: 'label' }, def.name),
      h('a', { class: 'label muted', href: `#/archive/${encodeURIComponent(def.src)}` }, 'Photograph ↗')),
    stage,
    h('div', { class: 'obj-controls' },
      h('label', { class: 'label', for: 'obj-fold' }, 'Fold'), range, toggle, shuffle, save),
    h('nav', { class: 'obj-others', 'aria-label': 'Other objects' }, ...others));

  // Built at the closed object's size; the flat net is shown smaller so it always fits.
  let shrink = 1;
  const fit = () => {
    const m = build(def).model;
    const W = stage.clientWidth * 0.9, H = stage.clientHeight * 0.86;
    const solid = Math.min(W, H) / m.solid * 1.15;
    shrink = Math.min(1, Math.min(W / m.flat.w, H / m.flat.h) / solid);
    return solid;
  };
  const sizeFor = () => { obj.el.style.scale = String(shrink + (1 - shrink) * t); };
  const render = () => {
    obj = build(def, { scale: fit(), seed });
    sizeFor();
    obj.setRotation(rx, ry);
    obj.setFold(t);
    stage.replaceChildren(obj.el);
    root.querySelector('.obj-head .label:nth-child(2)').textContent = `${def.name} · ${obj.model.tag} · ${obj.model.letters.length} letters`;
  };
  render();

  const setT = (v) => { t = v; obj.setFold(t); sizeFor(); range.value = String(Math.round(t * 100)); toggle.textContent = t > 0.5 ? 'Flatten' : 'Fold up'; };
  const animateTo = (target) => {
    cancelAnimationFrame(raf);
    if (reduce()) { setT(target); return; }
    const from = t, t0 = performance.now(), dur = 1500 * Math.abs(target - from) + 1;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      setT(from + (target - from) * k);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  range.addEventListener('input', () => { cancelAnimationFrame(raf); setT(range.value / 100); });
  toggle.addEventListener('click', () => animateTo(t > 0.5 ? 0 : 1));
  shuffle.addEventListener('click', () => { seed++; render(); });
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      const svg = await netSvg(obj.model);
      const a = h('a', { href: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), download: `${def.id}-net.svg` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } finally { save.disabled = false; }
  });

  // drag to turn; left alone, a folded object keeps turning slowly
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, rx, ry }; stage.setPointerCapture(e.pointerId); stage.classList.add('grabbing'); });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    ry = drag.ry + (e.clientX - drag.x) * 0.45;
    rx = Math.max(-80, Math.min(80, drag.rx - (e.clientY - drag.y) * 0.45));
    obj.setRotation(rx, ry);
  });
  const end = () => { drag = null; stage.classList.remove('grabbing'); };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  let idle = 0;
  const tick = () => {
    if (!drag && t > 0.98 && !reduce()) { ry += 0.12; obj.setRotation(rx, ry); }
    idle = requestAnimationFrame(tick);
  };
  idle = requestAnimationFrame(tick);

  let w = innerWidth;
  const onResize = () => { if (Math.abs(innerWidth - w) > 40) { w = innerWidth; render(); } };
  addEventListener('resize', onResize);
  return () => { cancelAnimationFrame(raf); cancelAnimationFrame(idle); removeEventListener('resize', onResize); };
}
