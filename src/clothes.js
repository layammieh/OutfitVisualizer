// Finds the clothes in a photo of someone wearing them.
const LABELS = 18;
const BODY = [2, 11, 12, 13, 14, 15]; // hair, face, legs, arms
const WANTED = {
  top: [4, 7], // upper clothes, dress
  bottom: [5, 6, 8], // skirt, pants, belt
};

let worker;
let serial = 0;
const waiting = new Map();

function fail(message) {
  waiting.forEach(({ reject }) => reject(new Error(message)));
  waiting.clear();
  worker?.terminate();
  worker = null;
}

function readPhoto(photo) {
  if (!worker) {
    worker = new Worker(new URL('./clothes.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) job?.reject(new Error(data.error));
      else job?.resolve(data);
    };
    worker.onerror = () => fail('The clothes detector could not start.');
  }
  return new Promise((resolve, reject) => {
    const id = ++serial;
    waiting.set(id, { resolve, reject });
    const { data, width, height } = photo;
    worker.postMessage({ id, data: new Uint8ClampedArray(data), width, height });
  });
}

async function look(photo, kind) {
  const { labels, w, h, scores } = await readPhoto(photo);
  if (labels !== LABELS) throw new Error('The clothes detector gave an unexpected answer.');
  const cells = w * h;
  const chance = new Float32Array(cells);
  let body = 0, found = 0, arms = 0;
  for (let i = 0; i < cells; i++) {
    let max = -Infinity, best = 0;
    for (let l = 0; l < labels; l++) {
      const s = scores[l * cells + i];
      if (s > max) { max = s; best = l; }
    }
    let total = 0, wanted = 0;
    for (let l = 0; l < labels; l++) {
      const p = Math.exp(scores[l * cells + i] - max);
      total += p;
      if (WANTED[kind].includes(l)) wanted += p;
    }
    chance[i] = wanted / total;
    if (BODY.includes(best)) body++;
    if (best === 14 || best === 15) arms++;
    if (chance[i] > 0.5) found++;
  }
  return { chance, w, h, body: body / cells, found: found / cells, arms: arms / cells };
}

// The garment's surroundings, with enough of the body left in to recognise it.
function closeUp({ chance, w, h }, photo) {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  chance.forEach((p, i) => {
    if (p <= 0.5) return;
    const x = i % w, y = Math.floor(i / w);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
  });
  const padX = (x1 - x0) * 0.3, padY = (y1 - y0) * 0.3;
  const left = Math.floor((Math.max(0, x0 - padX) / w) * photo.width);
  const top = Math.floor((Math.max(0, y0 - padY) / h) * photo.height);
  const right = Math.ceil((Math.min(w, x1 + padX) / w) * photo.width);
  const bottom = Math.ceil((Math.min(h, y1 + padY) / h) * photo.height);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function crop(photo, { x, y, w, h }) {
  const out = new ImageData(w, h);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * photo.width + x) * 4;
    out.data.set(photo.data.subarray(from, from + w * 4), row * w * 4);
  }
  return out;
}

// Returns how likely each spot is to be the wanted garment, as a small grid
// covering `area` of the photo, plus whether a person and the garment were
// found. A garment that fills little of the photo gets a second, closer look
// for cleaner edges.
export async function findClothes(photo, kind) {
  const whole = { x: 0, y: 0, w: photo.width, h: photo.height };
  const first = await look(photo, kind);
  const result = {
    ...first, area: whole, hasPerson: first.body > 0.004, hasGarment: first.found > 0.01,
    // Little more than hands showing means the sleeves are long.
    longSleeves: kind === 'top' && first.arms < first.found * 0.1,
  };
  if (!result.hasPerson || !result.hasGarment) return result;
  const area = closeUp(first, photo);
  const share = (area.w * area.h) / (whole.w * whole.h);
  if (share > 0.7) return result;
  const second = await look(crop(photo, area), kind);
  // Too close can confuse the detector, so only trust a similar-sized answer.
  const sameSize = (second.found * share) / first.found;
  if (sameSize < 0.8 || sameSize > 1.25) return result;
  return { ...result, chance: second.chance, w: second.w, h: second.h, area };
}
