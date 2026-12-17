// Make → Bends: what a visitor's hand does to a collected letter, after Type Playground.
// The letter's own pixels are only moved or worn away, never redrawn or replaced. The same code
// draws the stage and the export, so the poster prints what was on screen.
// Breathe is motion only (CSS on the stage); a print holds it still.

export const BENDS = [
  ['wave', 'Wavy'],
  ['melt', 'Melt'],
  ['grain', 'Photocopy'],
  ['breathe', 'Breathe'],
];
export const MAX_BENDS = 6;
// The bent picture overflows the letter's box by PAD letter-heights on every side.
export const PAD = 0.3;

const drawn = (fx) => (fx || []).filter((b) => b !== 'breathe');
export const hasDrawnBends = (it) => drawn(it.fx).length > 0;

// A small seeded random from the item's uid, so drips and grain stay put between renders.
function rng(str) {
  let s = 2166136261;
  for (let i = 0; i < str.length; i++) s = Math.imul(s ^ str.charCodeAt(i), 16777619);
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507);
    s = Math.imul(s ^ (s >>> 13), 3266489909);
    return ((s ^= s >>> 16) >>> 0) / 4294967296;
  };
}

// tile: the tinted letter at w × h. Returns a canvas (w + 2p) × (h + 2p), p = PAD·h.
export function bend(tile, fx, seed = 'x') {
  const w = tile.width, h = tile.height, p = Math.round(PAD * h);
  const W = w + 2 * p, H = h + 2 * p;
  let cur = new OffscreenCanvas(W, H);
  cur.getContext('2d').drawImage(tile, p, p);
  const list = drawn(fx);
  list.forEach((b, i) => {
    const rand = rng(`${seed}:${b}:${i}`);
    const strength = list.slice(0, i + 1).filter((x) => x === b).length;   // stacking a bend again pushes it further
    cur = (b === 'wave' ? wave : b === 'melt' ? melt : grain)(cur, h, rand, strength);
  });
  return cur;
}

function pixels(c) {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  return ctx.getImageData(0, 0, c.width, c.height);
}
function toCanvas(img) {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

// Wavy: every row slides sideways along a sine, a letter-height and a half per wave.
function wave(c, h, rand, k) {
  const src = pixels(c), out = new ImageData(src.width, src.height);
  const amp = 0.075 * h * k, len = h * (0.9 + 0.3 * rand()), ph = rand() * Math.PI * 2;
  const { width: W, height: H } = src;
  for (let y = 0; y < H; y++) {
    const dx = Math.round(amp * Math.sin((y / len) * Math.PI * 2 + ph));
    for (let x = 0; x < W; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= W) continue;
      const a = (y * W + x) * 4, b = (y * W + sx) * 4;
      out.data[a] = src.data[b]; out.data[a + 1] = src.data[b + 1]; out.data[a + 2] = src.data[b + 2]; out.data[a + 3] = src.data[b + 3];
    }
  }
  return toCanvas(out);
}

// Melt: the lower part of the letter runs down in drips of uneven length.
function melt(c, h, rand, k) {
  const src = pixels(c), out = new ImageData(src.width, src.height);
  const { width: W, height: H } = src;
  const pad = Math.round(PAD * h), top = pad + h * 0.35, bottom = pad + h;
  // drip length per column: a few smooth bumps
  const n = 5 + Math.floor(rand() * 4), drops = [];
  for (let i = 0; i < n; i++) drops.push({ x: rand() * W, w: (0.04 + rand() * 0.08) * h, d: (0.1 + rand() * 0.18) * h * k });
  const drip = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    let d = 0.02 * h * k;
    for (const o of drops) d = Math.max(d, o.d * Math.exp(-(((x - o.x) / o.w) ** 2)));
    drip[x] = Math.min(d, pad * 0.95);
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // how far this row has run: nothing above `top`, all of the drip below the letter's foot
      const t = Math.min(1, Math.max(0, (y - top) / (bottom - top)));
      const sy = Math.round(y - drip[x] * t * t);
      // below the foot, the drip carries the foot's last pixel down
      const yy = Math.min(Math.max(0, sy), H - 1);
      const a = (y * W + x) * 4, b = (yy * W + x) * 4;
      out.data[a] = src.data[b]; out.data[a + 1] = src.data[b + 1]; out.data[a + 2] = src.data[b + 2]; out.data[a + 3] = src.data[b + 3];
    }
  }
  return toCanvas(out);
}

// Photocopy: the edges wear away in toner grain; a few specks land beside the letter.
function grain(c, h, rand, k) {
  const img = pixels(c), { width: W, height: H, data } = img;
  const cell = Math.max(1, Math.round(h / 180));
  const cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
  const noise = new Float32Array(cols * rows);
  for (let i = 0; i < noise.length; i++) noise[i] = rand();
  // the ink colour, from the first solid pixel
  let ink = null;
  for (let i = 3; i < data.length && !ink; i += 4) if (data[i] > 200) ink = [data[i - 3], data[i - 2], data[i - 1]];
  // a soft copy of the letter's shape (box blur by summed area): solid inside, a slope at the edge
  const r = Math.max(1, Math.round(0.025 * h * k));
  const sum = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += data[(y * W + x) * 4 + 3] / 255; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row; }
  }
  const soft = (x, y) => {
    const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    return (sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const a = (y * W + x) * 4, n = noise[Math.floor(y / cell) * cols + Math.floor(x / cell)];
      const on = soft(x, y) > 0.22 + 0.62 * n;
      if (on && ink) { data[a] = ink[0]; data[a + 1] = ink[1]; data[a + 2] = ink[2]; }
      data[a + 3] = on ? 255 : 0;
    }
  }
  if (ink) {
    const ctx = c.getContext('2d');
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = `rgb(${ink.join(',')})`;
    const specks = Math.round(30 * k);
    for (let i = 0; i < specks; i++) {
      const s = cell * (1 + Math.floor(rand() * 2));
      ctx.fillRect(Math.floor(rand() * W), Math.floor(rand() * H), s, s);
    }
    return c;
  }
  return toCanvas(img);
}
