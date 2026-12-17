// Web Worker: segmentation, connected components and vector tracing for the Workshop cutter.
// Pipeline (same as the original one): colour/threshold segmentation → connected components →
// label by hand (in the UI) → trace each letter's outline to a flat SVG path.
// Nothing here draws or invents a shape: every path follows real pixels of the photo.

let W = 0;
let H = 0;
let rgba = null;      // Uint8ClampedArray
let labels = null;    // Int32Array, component id per pixel (0 = background)
let boxes = new Map(); // comp id -> {x0,y0,x1,y1} inclusive

self.onmessage = (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') load(msg);
    else if (msg.type === 'segment') segment(msg);
    else if (msg.type === 'trace') traceAll(msg);
    else if (msg.type === 'split') split(msg);
    else if (msg.type === 'pixel') pixel(msg);
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: String(err && err.message || err) });
  }
};

function load({ bitmap, id }) {
  W = bitmap.width;
  H = bitmap.height;
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  rgba = ctx.getImageData(0, 0, W, H).data;
  labels = null;
  boxes = new Map();
  self.postMessage({ type: 'loaded', id, w: W, h: H, otsu: otsu() });
}

function lum(i) { return 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]; }

function otsu() {
  const hist = new Float64Array(256);
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4 * 3) {
    if (rgba[i + 3] < 128) continue;
    hist[Math.round(lum(i))]++; n++;
  }
  if (!n) return 128;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0; let wB = 0; let best = 0; let thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB; const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

function pixel({ x, y, id }) {
  const i = (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4;
  self.postMessage({ type: 'pixel', id, rgb: [rgba[i], rgba[i + 1], rgba[i + 2]] });
}

function segment({ id, mode, threshold, color, tolerance, minArea, region, clean }) {
  if (!rgba) throw new Error('No image loaded');
  const rx0 = region ? Math.max(0, Math.floor(region.x)) : 0;
  const ry0 = region ? Math.max(0, Math.floor(region.y)) : 0;
  const rx1 = region ? Math.min(W, Math.ceil(region.x + region.w)) : W;
  const ry1 = region ? Math.min(H, Math.ceil(region.y + region.h)) : H;

  let mask = new Uint8Array(W * H);
  const tol2 = tolerance * tolerance;
  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const p = y * W + x;
      const i = p * 4;
      if (rgba[i + 3] < 128) continue;
      let on = false;
      if (mode === 'dark') on = lum(i) < threshold;
      else if (mode === 'light') on = lum(i) > threshold;
      else {
        const dr = rgba[i] - color[0]; const dg = rgba[i + 1] - color[1]; const db = rgba[i + 2] - color[2];
        on = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11 < tol2 * 0.5;
      }
      if (on) mask[p] = 1;
    }
  }
  if (clean) mask = majority(mask, rx0, ry0, rx1, ry1);

  // Connected components, 8-connected, iterative flood fill.
  labels = new Int32Array(W * H);
  boxes = new Map();
  const comps = [];
  const stack = new Int32Array(W * H);
  let next = 1;
  const regionArea = (rx1 - rx0) * (ry1 - ry0);
  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const p = y * W + x;
      if (!mask[p] || labels[p]) continue;
      const lab = next++;
      let sp = 0; stack[sp++] = p; labels[p] = lab;
      let area = 0; let x0 = x; let x1 = x; let y0 = y; let y1 = y;
      while (sp) {
        const q = stack[--sp];
        const qx = q % W; const qy = (q - qx) / W;
        area++;
        if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = qy + dy; if (ny < ry0 || ny >= ry1) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = qx + dx; if (nx < rx0 || nx >= rx1) continue;
            const r = ny * W + nx;
            if (mask[r] && !labels[r]) { labels[r] = lab; stack[sp++] = r; }
          }
        }
      }
      boxes.set(lab, { x0, y0, x1, y1 });
      // Skip specks and the background-sized blob.
      if (area >= minArea && area < regionArea * 0.4) comps.push({ id: lab, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area });
    }
  }
  comps.sort((a, b) => b.area - a.area);
  const tooMany = comps.length > 800;
  const out = tooMany ? comps.slice(0, 800) : comps;
  out.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  self.postMessage({ type: 'segmented', id, comps: out, total: comps.length, tooMany, mask }, [mask.buffer]);
}

function majority(mask, rx0, ry0, rx1, ry1) {
  const out = new Uint8Array(mask.length);
  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy; if (ny < ry0 || ny >= ry1) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx; if (nx < rx0 || nx >= rx1) continue;
          s += mask[ny * W + nx];
        }
      }
      out[y * W + x] = s >= 5 ? 1 : 0;
    }
  }
  return out;
}

// Bounding box of a piece: a set of components, optionally clipped to [x0, x1).
function pieceBox(ids, cx0 = -Infinity, cx1 = Infinity) {
  const set = new Set(ids);
  let bx0 = Infinity; let by0 = Infinity; let bx1 = -Infinity; let by1 = -Infinity;
  for (const id of ids) {
    const b = boxes.get(id); if (!b) continue;
    bx0 = Math.min(bx0, b.x0); by0 = Math.min(by0, b.y0); bx1 = Math.max(bx1, b.x1); by1 = Math.max(by1, b.y1);
  }
  if (bx0 === Infinity) return null;
  const sx0 = Math.max(bx0, Math.ceil(cx0)); const sx1 = Math.min(bx1, Math.ceil(cx1) - 1);
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; let area = 0;
  for (let y = by0; y <= by1; y++) {
    for (let x = sx0; x <= sx1; x++) {
      if (set.has(labels[y * W + x])) {
        area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (!area) return null;
  return { x0, y0, x1, y1, set, area };
}

function split({ id, piece, at }) {
  const cut = Math.round(at);
  const left = pieceBox(piece.ids, piece.x0 ?? -Infinity, Math.min(piece.x1 ?? Infinity, cut));
  const right = pieceBox(piece.ids, Math.max(piece.x0 ?? -Infinity, cut), piece.x1 ?? Infinity);
  const pack = (b, x0, x1) => b && { ids: piece.ids, x0, x1, x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 };
  self.postMessage({ type: 'split', id, parts: [
    pack(left, piece.x0 ?? null, Math.min(piece.x1 ?? Infinity, cut)),
    pack(right, Math.max(piece.x0 ?? -Infinity, cut), piece.x1 ?? null),
  ].filter(Boolean).map((p) => ({ ...p, x0: Number.isFinite(p.x0) ? p.x0 : null, x1: Number.isFinite(p.x1) ? p.x1 : null })) });
}

function traceAll({ id, pieces }) {
  const out = [];
  for (const p of pieces) {
    const r = tracePiece(p);
    if (r) out.push({ key: p.key, ...r });
  }
  self.postMessage({ type: 'traced', id, letters: out });
}

function tracePiece(p) {
  const b = pieceBox(p.ids, p.x0 ?? -Infinity, p.x1 ?? Infinity);
  if (!b) return null;
  const w = b.x1 - b.x0 + 1;
  const h = b.y1 - b.y0 + 1;
  const gw = w + 2; const gh = h + 2;
  const g = new Uint8Array(gw * gh);
  const cx0 = p.x0 ?? -Infinity; const cx1 = p.x1 ?? Infinity;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = b.x0 + x;
      if (sx < cx0 || sx >= cx1) continue;
      if (b.set.has(labels[(b.y0 + y) * W + sx])) g[(y + 1) * gw + (x + 1)] = 1;
    }
  }
  const loops = traceLoops(g, gw, gh);
  const parts = [];
  for (const loop of loops) {
    const pts = loop.map(([vx, vy]) => [vx - 1, vy - 1]);
    if (Math.abs(polyArea(pts)) < 2) continue;
    const simple = simplifyClosed(dropCollinear(pts), 0.8);
    if (simple.length < 3) continue;
    parts.push(smoothPath(simple));
  }
  if (!parts.length) return null;
  return { d: parts.join(''), w, h };
}

// Crack-following on the pixel lattice: one closed loop per boundary (outer edges and holes).
function traceLoops(g, gw, gh) {
  const VW = gw + 1;
  const out = new Map(); // vertex -> [target vertices]
  const add = (ax, ay, bx, by) => {
    const a = ay * VW + ax;
    const list = out.get(a);
    if (list) list.push(by * VW + bx); else out.set(a, [by * VW + bx]);
  };
  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      if (!g[y * gw + x]) continue;
      if (!g[(y - 1) * gw + x]) add(x, y, x + 1, y);
      if (!g[y * gw + x + 1]) add(x + 1, y, x + 1, y + 1);
      if (!g[(y + 1) * gw + x]) add(x + 1, y + 1, x, y + 1);
      if (!g[y * gw + x - 1]) add(x, y + 1, x, y);
    }
  }
  const loops = [];
  for (const [start, list] of out) {
    while (list.length) {
      const loop = [];
      let v = start;
      let guard = 0;
      do {
        loop.push([v % VW, Math.floor(v / VW)]);
        const l = out.get(v);
        if (!l || !l.length) break;
        v = l.pop();
      } while (v !== start && ++guard < 4_000_000);
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return a / 2;
}

function dropCollinear(pts) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n]; const b = pts[i]; const c = pts[(i + 1) % n];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cross !== 0) out.push(b);
  }
  return out;
}

function simplifyClosed(pts, eps) {
  if (pts.length < 4) return pts;
  // Split the ring at the two most distant points, simplify each half.
  let far = 0; let best = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > best) { best = d; far = i; }
  }
  const a = rdp(pts.slice(0, far + 1), eps);
  const b = rdp(pts.slice(far).concat([pts[0]]), eps);
  return a.slice(0, -1).concat(b.slice(0, -1));
}

function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0]; const [bx, by] = pts[pts.length - 1];
  const dx = bx - ax; const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  let idx = 0; let max = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [pts[0], pts[pts.length - 1]];
  const left = rdp(pts.slice(0, idx + 1), eps);
  return left.slice(0, -1).concat(rdp(pts.slice(idx), eps));
}

const f = (v) => (Math.round(v * 10) / 10).toString();

// Curves through segment midpoints; sharp corners (as in serifs and stems) stay sharp.
function smoothPath(pts) {
  const n = pts.length;
  const mid = (i) => { const a = pts[i % n]; const b = pts[(i + 1) % n]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  const sharp = (i) => {
    const a = pts[(i - 1 + n) % n]; const b = pts[i]; const c = pts[(i + 1) % n];
    const v1 = [b[0] - a[0], b[1] - a[1]]; const v2 = [c[0] - b[0], c[1] - b[1]];
    const l1 = Math.hypot(...v1); const l2 = Math.hypot(...v2);
    if (l1 < 1.5 || l2 < 1.5) return false;
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2);
    return cos < 0.55 && (l1 > 3 || l2 > 3); // turn sharper than ~57°
  };
  const start = mid(n - 1);
  let d = `M${f(start[0])} ${f(start[1])}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i]; const m = mid(i);
    if (sharp(i)) d += `L${f(p[0])} ${f(p[1])}L${f(m[0])} ${f(m[1])}`;
    else d += `Q${f(p[0])} ${f(p[1])} ${f(m[0])} ${f(m[1])}`;
  }
  return `${d}Z`;
}
