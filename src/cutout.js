// Turns a photo of a garment into a cut-out, entirely in the browser: no paid
// background-removal service and the original photo never leaves the device.
const MAX_SIDE = 900;

export async function loadPhoto(file, maxSide = MAX_SIDE) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file could not be opened as a photo. Use a JPG, PNG or WebP image.');
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

const borderPixels = (w, h) => {
  const list = [];
  for (let x = 0; x < w; x++) list.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) list.push(y * w, y * w + w - 1);
  return list;
};

function borderColor({ data, width, height }) {
  const px = borderPixels(width, height);
  return [0, 1, 2].map((c) => {
    const values = px.map((i) => data[i * 4 + c]).sort((a, b) => a - b);
    return values[values.length >> 1];
  });
}

// Spreads outward from the seeds through every connected pixel close to `color`.
function flood({ data, width: w, height: h }, seeds, color, tolerance, removed) {
  const limit = tolerance * tolerance * 3;
  const close = (i) => {
    const p = i * 4;
    const r = data[p] - color[0], g = data[p + 1] - color[1], b = data[p + 2] - color[2];
    return r * r + g * g + b * b <= limit;
  };
  const stack = [];
  const visit = (i) => {
    if (!removed[i] && close(i)) { removed[i] = 1; stack.push(i); }
  };
  seeds.forEach(visit);
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
}

// Drops specks and shadows: only pieces at least 5% as big as the largest stay.
function keepLargePieces(removed, w, h) {
  const label = new Int32Array(w * h);
  const sizes = [0];
  for (let start = 0; start < label.length; start++) {
    if (removed[start] || label[start]) continue;
    const n = sizes.length;
    let size = 0;
    const stack = [start];
    label[start] = n;
    while (stack.length) {
      const i = stack.pop();
      size++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < label.length && !removed[j] && !label[j]) { label[j] = n; stack.push(j); }
      }
    }
    sizes.push(size);
  }
  const min = sizes.reduce((a, b) => Math.max(a, b), 0) * 0.05;
  for (let i = 0; i < label.length; i++) if (!removed[i] && sizes[label[i]] < min) removed[i] = 1;
}

// `taps` are extra spots the person pointed at as background.
export function cutOut(photo, tolerance, taps = []) {
  const { data, width: w, height: h } = photo;
  const removed = new Uint8Array(w * h);
  let hasAlpha = false;
  for (let i = 0; i < removed.length; i++) {
    if (data[i * 4 + 3] < 30) { removed[i] = 1; hasAlpha = true; }
  }
  // A picture that is already transparent has been cut out before.
  if (!hasAlpha && tolerance > 0) {
    flood(photo, borderPixels(w, h), borderColor(photo), tolerance, removed);
  }
  for (const { x, y } of taps) {
    const i = y * w + x;
    flood(photo, [i], [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]], Math.max(12, tolerance), removed);
  }
  keepLargePieces(removed, w, h);

  const out = new ImageData(new Uint8ClampedArray(data), w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (removed[i]) { out.data[i * 4 + 3] = 0; continue; }
      // Soften the edge by how many neighbours are background.
      let gone = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && removed[ny * w + nx]) gone++;
        }
      }
      if (gone) out.data[i * 4 + 3] *= 1 - gone / 9;
    }
  }
  return out;
}

// Keeps only the garment from a photo of someone wearing it. `strength` moves
// the cut line: higher trims closer, lower keeps more.
export function cutFromPerson(photo, { chance, w: gw, h: gh, area }, strength, taps = []) {
  const { data, width: w, height: h } = photo;
  const cut = 0.2 + 0.6 * strength;
  const alpha = new Float32Array(w * h);
  const removed = new Uint8Array(w * h);
  removed.fill(1);
  for (let y = area.y; y < area.y + area.h; y++) {
    const gy = Math.min(gh - 1, Math.max(0, ((y - area.y + 0.5) / area.h) * gh - 0.5));
    const y0 = Math.floor(gy), y1 = Math.min(gh - 1, y0 + 1), fy = gy - y0;
    for (let x = area.x; x < area.x + area.w; x++) {
      const gx = Math.min(gw - 1, Math.max(0, ((x - area.x + 0.5) / area.w) * gw - 0.5));
      const x0 = Math.floor(gx), x1 = Math.min(gw - 1, x0 + 1), fx = gx - x0;
      const p =
        (chance[y0 * gw + x0] * (1 - fx) + chance[y0 * gw + x1] * fx) * (1 - fy) +
        (chance[y1 * gw + x0] * (1 - fx) + chance[y1 * gw + x1] * fx) * fy;
      const i = y * w + x;
      alpha[i] = Math.min(1, Math.max(0, (p - cut) / 0.16 + 0.5));
      if (alpha[i] >= 0.1) removed[i] = 0;
    }
  }
  for (const { x, y } of taps) {
    const i = y * w + x;
    flood(photo, [i], [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]], 22, removed);
  }
  keepLargePieces(removed, w, h);
  const out = new ImageData(new Uint8ClampedArray(data), w, h);
  for (let i = 0; i < removed.length; i++) out.data[i * 4 + 3] *= removed[i] ? 0 : alpha[i];
  return out;
}

function bounds({ data, width: w, height: h }) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 40) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Measures the part that goes round the body, leaving sleeves out: the
// waistband of a bottom, or the torso of a top below the armpits. When a top is
// being worn, sleeves hang against the torso, so the shoulders are used instead.
function bodySpan(image, box, kind, worn) {
  const rows = kind === 'bottom' ? (worn ? [0.08, 0.12, 0.16] : [0.02, 0.04, 0.06]) : worn ? [0.15, 0.18, 0.21] : [0.62, 0.68, 0.74, 0.8];
  const solid = (x, y) => image.data[(y * image.width + x) * 4 + 3] > 40;
  const spans = [];
  for (const at of rows) {
    const y = box.y + Math.min(box.h - 1, Math.floor(box.h * at));
    let start = -1, best = null;
    for (let x = box.x; x <= box.x + box.w; x++) {
      const on = x < box.x + box.w && solid(x, y);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (!best || x - start > best[1] - best[0]) best = [start, x];
        start = -1;
      }
    }
    if (best) spans.push(best);
  }
  if (!spans.length) return { left: 0, right: 1 };
  spans.sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
  const [l, r] = spans[spans.length >> 1];
  // A torn edge can leave only a sliver to measure. Use the full width instead.
  if (r - l < box.w * 0.25) return { left: 0, right: 1 };
  return { left: (l - box.x) / box.w, right: (r - box.x) / box.w };
}

// The middle of whatever sits at the garment's left edge: the end of a sleeve.
function cuff(image, box) {
  const depth = Math.max(1, Math.round(box.w * 0.08));
  let sum = 0, count = 0;
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + depth; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] > 40) { sum += y - box.y; count++; }
    }
  }
  return { x: 0.05, y: count ? sum / count / box.h : 0 };
}

export async function finishCutOut(image, kind, worn = false) {
  const box = bounds(image);
  if (!box || box.w < 20 || box.h < 20) {
    throw new Error('Nothing is left of the garment. Move the removal slider left, or undo a tap.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = box.w;
  canvas.height = box.h;
  canvas.getContext('2d').putImageData(image, -box.x, -box.y);
  // Safari cannot write WebP and falls back to PNG by itself.
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/webp', 0.88));
  if (!blob) throw new Error('The cut-out could not be saved. Try a smaller photo.');
  const metrics = { w: box.w, h: box.h, worn, ...bodySpan(image, box, kind, worn) };
  if (kind === 'top') metrics.cuff = cuff(image, box);
  return { blob, metrics };
}

// A small square of the face, light enough to store with the figure settings.
export async function facePhoto(file) {
  const photo = await loadPhoto(file, 640);
  const source = document.createElement('canvas');
  source.width = photo.width;
  source.height = photo.height;
  source.getContext('2d').putImageData(photo, 0, 0);
  const side = Math.min(photo.width, photo.height);
  const out = document.createElement('canvas');
  out.width = out.height = Math.min(side, 420);
  out.getContext('2d').drawImage(
    source, (photo.width - side) / 2, (photo.height - side) / 2, side, side, 0, 0, out.width, out.height
  );
  return out.toDataURL('image/jpeg', 0.85);
}
