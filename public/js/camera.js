// Your face on the postcard: camera (or a photo from this device) → 3·2·1 in found numerals →
// drag the outline to cut → a flat one-colour face on the stage.
// Privacy: nothing leaves the browser. The frame is never uploaded or stored; the camera is
// switched off the moment the picture is taken, and whenever the dialog closes.
import { variantsFor } from './store.js';
import { h, glyph } from './ui.js';
import { addFace } from './shapes.js';
import { reduced } from './motion.js';

const POINTS = 18;          // handles on the cut outline
const MAX_SIDE = 900;       // px kept of the cut-out (greyscale, in memory)

export function openCamera() {
  return new Promise((resolve) => {
    let stream = null;
    let result = null;
    const stop = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

    const body = h('div', { class: 'cam-body' });
    const dialog = h('dialog', { class: 'camera', 'aria-label': 'Your face' },
      h('div', { class: 'cam-head label' }, h('span', {}, 'Face'),
        h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Close ×')),
      body);
    dialog.addEventListener('close', () => { stop(); dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();

    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      try { cut(await createImageBitmap(f, { imageOrientation: 'from-image' }), false); }
      catch { notice('That file could not be read'); }
    });

    // 1. Notice
    function notice(problem = '') {
      body.replaceChildren(
        h('p', { class: 'cam-note label' }, h('b', {}, 'Camera stays on this device.'), ' Nothing is uploaded or saved.'),
        problem ? h('p', { class: 'label blue', role: 'alert' }, problem) : '',
        h('div', { class: 'row' },
          navigator.mediaDevices?.getUserMedia && !problem ? h('button', { type: 'button', class: 'primary', onclick: live }, 'Open camera') : null,
          h('button', { type: 'button', onclick: () => file.click() }, 'Use a photo')),
        file);
    }

    // 2. Live view with an oval guide, then 3·2·1
    async function live() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      } catch (e) {
        notice(e.name === 'NotAllowedError' ? 'Camera not allowed · use a photo instead' : 'No camera found · use a photo instead');
        return;
      }
      if (!dialog.open) { stop(); return; }
      const video = h('video', { class: 'cam-video', autoplay: true, muted: true, playsinline: true });
      video.muted = true; video.playsInline = true;
      video.srcObject = stream;
      const count = h('div', { class: 'cam-count', 'aria-live': 'assertive' });
      const take = h('button', { type: 'button', class: 'primary', onclick: shoot }, 'Take');
      body.replaceChildren(
        h('div', { class: 'cam-frame' }, video, ovalGuide(), count),
        h('div', { class: 'row' }, take, h('button', { type: 'button', onclick: () => { stop(); file.click(); } }, 'Use a photo')));
      await video.play().catch(() => {});

      async function shoot() {
        take.disabled = true;
        for (const n of ['3', '2', '1']) {
          const vs = variantsFor(n);
          const l = vs[Math.floor(Math.random() * vs.length)];
          count.replaceChildren(...(l ? [glyph(l, { height: '42%', tint: 'paper', eager: true })] : []));
          count.setAttribute('aria-label', n);
          await wait(reduced() ? 400 : 750);
          if (!stream) return;
        }
        count.replaceChildren();
        const w = video.videoWidth, hh = video.videoHeight;
        const frame = new OffscreenCanvas(w, hh);
        const fx = frame.getContext('2d');
        fx.translate(w, 0); fx.scale(-1, 1);   // as seen in the mirror
        fx.drawImage(video, 0, 0, w, hh);
        stop();                                  // the camera goes off now
        cut(frame, true);
      }
    }

    // 3. Cut: drag the outline's points around the face
    function cut(src, fromCamera) {
      const W = src.width, H = src.height;
      const view = h('canvas', { class: 'cam-still' });
      const vw = Math.min(900, W), vh = Math.round(vw * (H / W));
      view.width = vw; view.height = vh;
      const vx = view.getContext('2d');
      vx.filter = 'grayscale(1)';
      vx.drawImage(src, 0, 0, vw, vh);
      // start as an oval in the middle (the guide's shape)
      const poly = Array.from({ length: POINTS }, (_, i) => {
        const a = (i / POINTS) * Math.PI * 2 - Math.PI / 2;
        const rx = fromCamera ? 0.21 * (H / W) * 1.0 : 0.3, ry = fromCamera ? 0.36 : 0.38;
        return [0.5 + Math.cos(a) * rx, 0.47 + Math.sin(a) * ry];
      });
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'cam-cut');
      const outline = document.createElementNS(ns, 'polygon');
      outline.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.append(outline);
      const handles = poly.map((p, i) => {
        const b = h('button', { type: 'button', class: 'cam-pt', 'aria-label': `Outline point ${i + 1}, arrow keys move it` });
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault(); b.setPointerCapture(e.pointerId);
          const r = svg.getBoundingClientRect();
          const move = (ev) => { p[0] = clamp((ev.clientX - r.left) / r.width); p[1] = clamp((ev.clientY - r.top) / r.height); draw(); };
          const up = () => { b.removeEventListener('pointermove', move); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); };
          b.addEventListener('pointermove', move); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
        });
        b.addEventListener('keydown', (e) => {
          const d = e.shiftKey ? 0.03 : 0.008;
          const k = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
          if (!k) return;
          e.preventDefault(); p[0] = clamp(p[0] + k[0]); p[1] = clamp(p[1] + k[1]); draw();
        });
        return b;
      });
      function draw() {
        outline.setAttribute('points', poly.map(([x, y]) => `${x},${y}`).join(' '));
        handles.forEach((b, i) => { b.style.left = `${poly[i][0] * 100}%`; b.style.top = `${poly[i][1] * 100}%`; });
      }
      draw();
      let colour = 'ink';
      const colourSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Colour' },
        ...['ink', 'blue'].map((c) => h('button', { type: 'button', dataset: { c }, 'aria-pressed': String(c === colour), onclick: () => {
          colour = c; for (const b of colourSeg.children) b.setAttribute('aria-pressed', String(b.dataset.c === c));
        } }, c)));
      body.replaceChildren(
        h('p', { class: 'label' }, 'Drag the points around your face'),
        h('div', { class: 'cam-frame still', style: { aspectRatio: `${W} / ${H}` } }, view, svg, ...handles),
        h('div', { class: 'row' }, colourSeg,
          h('button', { type: 'button', class: 'primary', onclick: done }, 'Cut out →'),
          h('button', { type: 'button', onclick: () => notice() }, 'Again')));
      handles[0].focus({ preventScroll: true });

      function done() {
        const xs = poly.map((p) => p[0] * W), ys = poly.map((p) => p[1] * H);
        const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys));
        const bw = Math.max(8, Math.min(W, Math.max(...xs)) - x0), bh = Math.max(8, Math.min(H, Math.max(...ys)) - y0);
        const k = Math.min(1, MAX_SIDE / Math.max(bw, bh));
        const out = document.createElement('canvas');
        out.width = Math.round(bw * k); out.height = Math.round(bh * k);
        const ox = out.getContext('2d');
        ox.filter = 'grayscale(1)';
        ox.drawImage(src, x0, y0, bw, bh, 0, 0, out.width, out.height);
        const rel = poly.map(([x, y]) => [(x * W - x0) / bw, (y * H - y0) / bh]);
        result = { id: addFace({ src: out, poly: rel, w: bw, h: bh }), c: colour };
        src.close?.();
        dialog.close();
      }
    }

    notice();
  });
}

function ovalGuide() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'xMidYMid meet'); svg.setAttribute('class', 'cam-guide');
  svg.setAttribute('aria-hidden', 'true');
  const e = document.createElementNS(ns, 'ellipse');
  e.setAttribute('cx', 50); e.setAttribute('cy', 47); e.setAttribute('rx', 21); e.setAttribute('ry', 36);
  e.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(e);
  return svg;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v) => Math.min(1, Math.max(0, v));
