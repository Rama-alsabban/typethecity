// One press for every photograph on the site: archive prints and the visitor's face.
// A source image is sampled into cells; each cell prints one dot, big where the image is dark.
// One colour only (ink or blue) on transparent, so it sits on paper like the letters.

// Draws into ctx (already scaled to CSS px). src: any drawable; [sx, sy, sw, sh] its region.
// w, h: output size in CSS px. clip: optional Path2D in output px (dots outside it are dropped).
export function halftone(ctx, src, [sx, sy, sw, sh], w, h, { cell = 4, colour = '#111111', clip = null, floor = 0.12 } = {}) {
  const cols = Math.max(1, Math.ceil(w / cell)), rows = Math.max(1, Math.ceil(h / cell));
  const probe = new OffscreenCanvas(cols, rows);
  const pc = probe.getContext('2d', { willReadFrequently: true });
  pc.drawImage(src, sx, sy, sw, sh, 0, 0, cols, rows);
  const px = pc.getImageData(0, 0, cols, rows).data;
  // stretch contrast to this region's own range, so pale signs and dim rooms still print
  const lum = new Float32Array(cols * rows);
  let lo = 255, hi = 0;
  for (let i = 0; i < lum.length; i++) {
    if (px[i * 4 + 3] < 8) { lum[i] = 255; continue; }
    const v = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    lum[i] = v; if (v < lo) lo = v; if (v > hi) hi = v;
  }
  const span = Math.max(24, hi - lo);
  ctx.save();
  if (clip) ctx.clip(clip);
  ctx.fillStyle = colour;
  const rMax = cell * 0.5;   // dots touch only in the deepest blacks
  ctx.beginPath();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const dark = 1 - (lum[y * cols + x] - lo) / span;
      const r = rMax * Math.max(0, dark - floor) ** 0.9;
      if (r < 0.35) continue;
      const cx = x * cell + cell / 2 + (y % 2 ? cell / 2 : 0), cy = y * cell + cell / 2;   // offset rows: a 45° screen
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  ctx.restore();
}

// A rough scissor edge around a w × h rectangle, as a Path2D: points along the sides nudged inward.
export function scissorEdge(w, h, rand, { step = 14, depth = 5 } = {}) {
  const p = new Path2D();
  let first = true;
  const side = (x0, y0, x1, y1, nx, ny) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 0; i < n; i++) {
      const t = i / n, j = 1 + rand() * depth;
      const x = x0 + (x1 - x0) * t + nx * j, y = y0 + (y1 - y0) * t + ny * j;
      if (first) { p.moveTo(x, y); first = false; } else p.lineTo(x, y);
    }
  };
  side(0, 0, w, 0, 0, 1); side(w, 0, w, h, -1, 0); side(w, h, 0, h, 0, -1); side(0, h, 0, 0, 1, 0);
  p.closePath();
  return p;
}
