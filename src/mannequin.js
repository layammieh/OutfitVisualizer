// Reshapes the mannequin photo: body type, weight, height and pose. The arms are
// cut from the photo once, then put back at new angles for each pose. All
// numbers here are in the photo's own pixels.
import mannequinUrl from './assets/mannequin.webp';

const PHOTO = { w: 384, h: 1104 };
const AXIS = 153; // the middle of the body
const MIRROR = 312; // x + MIRROR's mirror image: swaps the two shoulders
export const SPRITE = { x: -210, y: 0, w: 726, h: 1104, axis: AXIS };

export const BODY_TYPES = {
  average: { name: 'Average', at: [1, 1, 1, 1, 1] }, // shoulders, chest, waist, hips, thighs
  hourglass: { name: 'Hourglass', at: [1.04, 1.05, 0.91, 1.08, 1.05] },
  pear: { name: 'Pear', at: [0.94, 0.95, 1, 1.13, 1.11] },
  inverted: { name: 'Broad shoulders', at: [1.13, 1.07, 1.03, 0.94, 0.94] },
  straight: { name: 'Straight', at: [1, 1, 1.1, 0.95, 0.96] },
  round: { name: 'Round', at: [1, 1.08, 1.25, 1.08, 1.02] },
};

// Each arm is [turn at the shoulder, turn at the elbow] in degrees, outward
// being positive, or 'hip' for the photo's own hand-on-hip arm.
export const POSES = {
  classic: { name: 'Hand on hip', left: [0, 0], right: 'hip' },
  relaxed: { name: 'Relaxed', left: [0, 0], right: [0, 0] },
  hips: { name: 'Hands on hips', left: 'hip', right: 'hip', apart: 26 },
  open: { name: 'Arms out', left: [32, 0], right: [32, 0], apart: 26 },
  front: { name: 'Hands in front', left: [10, -46], right: [10, -46] },
  behind: { name: 'Hands behind back', left: [10, -46], right: [10, -46], behind: true },
  wave: { name: 'Wave', left: [0, 0], right: [30, 128] },
  raised: { name: 'Hands raised', left: [30, 112], right: [30, 112], apart: 26 },
};

const num = (n, fallback) => (n != null && Number.isFinite(Number(n)) ? Number(n) : fallback);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// How much taller and wider than the photo each part of the body is.
export function shapeOf(figure) {
  const tall = clamp(num(figure.height, 170), 145, 195) / 170;
  // For the same weight, a taller body is a narrower one.
  const wide = Math.sqrt(clamp(num(figure.weight, 60), 35, 150) / 60 / tall);
  const [shoulders, chest, waist, hips, thighs] = (BODY_TYPES[figure.type] ?? BODY_TYPES.average).at;
  const by = (amount, type = 1) => (1 + (wide - 1) * amount) * type;
  return {
    tall, arms: by(0.7),
    shoulders: by(0.6, shoulders), chest: by(0.9, chest), waist: by(1.25, waist), hips: by(1.1, hips),
    // Width at each height, from the top of the head to the feet.
    rows: [
      [0, tall], [140, tall], [165, (tall + by(0.4)) / 2], [205, by(0.6, shoulders)], [290, by(0.9, chest)],
      [385, by(1.25, waist)], [500, by(1.1, hips)], [640, by(1.1, thighs)], [780, by(0.7)],
      [860, by(0.75)], [1000, by(0.4)], [1104, by(0.35)],
    ],
  };
}

function widthAt(rows, y) {
  const i = Math.max(1, rows.findIndex(([at]) => at >= y));
  const [y0, a] = rows[i - 1], [y1, b] = rows[i];
  const t = clamp((y - y0) / (y1 - y0), 0, 1);
  return a + (b - a) * t * t * (3 - 2 * t);
}

/* ---------- cutting up the photo ---------- */

const TORSO = '0,0 384,0 384,180 262,196 256,222 246,252 250,262 250,418 228,427 232,445 236,465 239,490 241,515 243,535 250,560 250,1104 40,1104 40,630 59,620 59,560 61,500 66,465 74,430 86,400 87,380 83,345 76,322 68,300 60,262 52,232 52,205 44,188 0,185';
const ARM = '0,190 40,196 56,215 68,240 74,275 76,318 75,345 73,390 68,424 60,460 55,500 53,540 57,556 57,572 46,585 46,620 0,620';
const HIP_ARM = '240,250 240,215 258,185 384,185 384,540 242,540 238,480 240,440 262,434 284,392 298,345 284,312 255,268 246,256';
const HIP_FOREARM = '320,325 384,325 384,360 292,480 246,514 234,508 214,517 209,519 205,514 207,508 200,509 195,506 198,499 208,490 203,488 205,483 200,480 203,473 218,463 235,457 245,447 268,441';
const SHOULDER = [66, 220, 20];
const ELBOW = [47, 385, 19];

function canvas(w, h) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  return el;
}

// Copies the outlined parts of a picture with slightly soft edges, which hides
// the joins.
function cut(source, outlines, circles = []) {
  const mask = canvas(PHOTO.w / 3, PHOTO.h / 3);
  const m = mask.getContext('2d');
  m.scale(1 / 3, 1 / 3);
  for (const outline of outlines) {
    m.beginPath();
    outline.split(' ').forEach((p) => m.lineTo(...p.split(',').map(Number)));
    m.fill();
  }
  for (const [x, y, r] of circles) {
    m.beginPath();
    m.arc(x, y, r, 0, 7);
    m.fill();
  }
  const out = canvas(PHOTO.w, PHOTO.h);
  const g = out.getContext('2d');
  g.drawImage(mask, 0, 0, PHOTO.w, PHOTO.h);
  g.globalCompositeOperation = 'source-in';
  g.drawImage(source, 0, 0);
  return out;
}

// The light comes from the photo's right, so an arm moved to the other side
// needs lighter or darker shoulders to match.
function relight(source, rgb, strength) {
  const out = canvas(PHOTO.w, PHOTO.h);
  const g = out.getContext('2d');
  g.drawImage(source, 0, 0);
  const fade = g.createLinearGradient(0, 190, 0, 480);
  fade.addColorStop(0, `rgb(${rgb} / ${strength})`);
  fade.addColorStop(1, `rgb(${rgb} / ${strength * 0.3})`);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = fade;
  g.fillRect(0, 0, PHOTO.w, PHOTO.h);
  return out;
}

// Paints over an area by blending from the row above it to the row below it.
function smoothOver(pixels, { x0, x1, y0, y1, above, below, amount }) {
  const { data, width } = pixels;
  const sample = (x, y, [lo, hi], c) => {
    let sum = 0;
    for (let i = -3; i <= 3; i++) sum += data[(y * width + clamp(x + i, lo, hi)) * 4 + c];
    return sum / 7;
  };
  const next = [];
  for (let y = y0; y <= y1; y++) {
    const t = (y - y0) / (y1 - y0);
    for (let x = x0; x <= x1; x++) {
      const k = amount(x, y);
      if (k <= 0) continue;
      const at = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const smooth = sample(x, y0, above, c) * (1 - t) + sample(x, y1, below, c) * t;
        next.push([at + c, data[at + c] * (1 - k) + smooth * k]);
      }
      if (k === 1) next.push([at + 3, 255]);
    }
  }
  for (const [i, v] of next) data[i] = v;
}

let loading;
function loadParts() {
  loading ??= (async () => {
    const photo = new Image();
    photo.src = mannequinUrl;
    await photo.decode();
    const work = canvas(PHOTO.w, PHOTO.h);
    const g = work.getContext('2d', { willReadFrequently: true });
    g.drawImage(photo, 0, 0);
    const pixels = g.getImageData(0, 0, PHOTO.w, PHOTO.h);
    // Take the hand off the hip, for poses where it is somewhere else.
    // The photo has a bright sliver of background between the thighs.
    for (let y = 552; y < 650; y++) {
      for (let x = 141; x < 156; x++) {
        const at = (y * PHOTO.w + x) * 4;
        const beside = (y * PHOTO.w + (x < 148 ? 139 : 157)) * 4;
        for (let c = 0; c < 3; c++) pixels.data[at + c] = Math.min(pixels.data[at + c], pixels.data[beside + c] * (0.9 + Math.abs(x - 148) * 0.013));
      }
    }
    smoothOver(pixels, {
      x0: 184, x1: 246, y0: 430, y1: 532, above: [100, 222], below: [100, 234],
      amount: (x) => clamp((x - 184) / 10, 0, 1),
    });
    g.putImageData(pixels, 0, 0);
    const torso = cut(work, [TORSO]);
    smoothOver(pixels, {
      x0: 60, x1: 240, y0: 222, y1: 350, above: [66, 236], below: [96, 208],
      amount: (x, y) => clamp((1 - Math.hypot((x - 150) / 104, (y - 286) / 64)) * 5, 0, 0.96),
    });
    g.putImageData(pixels, 0, 0);
    const [, elbowY] = ELBOW;
    const arm = cut(photo, [ARM], [SHOULDER]);
    const hipArm = cut(photo, [HIP_ARM, HIP_FOREARM]);
    // Every piece an arm can need, cut from one picture of each arm.
    const pieces = (hanging, hip) => ({
      upper: cut(hanging, [`0,0 384,0 384,${elbowY} 0,${elbowY}`], [ELBOW]),
      fore: cut(hanging, [`0,${elbowY} 384,${elbowY} 384,1104 0,1104`], [ELBOW]),
      hipArm: hip, hipFore: cut(hip, [HIP_FOREARM]),
    });
    return {
      torso, flatTorso: cut(work, [TORSO]),
      left: pieces(arm, relight(hipArm, '0 0 0', 0.2)),
      right: pieces(relight(arm, '255 255 255', 0.55), hipArm),
    };
  })().catch((err) => { loading = null; throw err; });
  return loading;
}

/* ---------- putting it back together ---------- */

function drawTorso(g, source, rows, apart) {
  const split = 147, crotch = 560;
  for (let y = 0; y < PHOTO.h; y++) {
    const k = widthAt(rows, y);
    const at = (x) => AXIS + (x - AXIS) * k;
    if (y < crotch) {
      g.drawImage(source, 0, y, PHOTO.w, 1, at(0), y, PHOTO.w * k, 1);
    } else {
      const shift = apart * (y - crotch) / (PHOTO.h - crotch);
      g.drawImage(source, 0, y, split, 1, at(0) - shift, y, split * k, 1);
      g.drawImage(source, split, y, PHOTO.w - split, 1, at(split) + shift, y, (PHOTO.w - split) * k, 1);
    }
  }
}

// Draws the arm on the photo's left, or its mirror image for the other side.
function drawArm(g, parts, shape, arm, right, frontOnly) {
  const p = right ? parts.right : parts.left;
  const shoulderOut = (widthAt(shape.rows, 215) - 1) * 91;
  const hipOut = (widthAt(shape.rows, 490) - 1) * 90;
  g.save();
  if (right) g.transform(-1, 0, 0, 1, MIRROR, 0);
  if (arm === 'hip') {
    // Slanted so the shoulder and the hand both stay on the body.
    const slant = (hipOut - shoulderOut) / 265;
    g.transform(1, 0, -slant, 1, slant * 215 - shoulderOut, 0);
    g.transform(-1, 0, 0, 1, MIRROR, 0);
    g.drawImage(frontOnly ? p.hipFore : p.hipArm, 0, 0);
  } else {
    const [sx, sy] = SHOULDER, [ex, ey] = ELBOW;
    const clear = Math.max(0, Math.atan((hipOut - shoulderOut) / 285)); // keeps the arm off wide hips
    const bend = arm[1] * Math.PI / 180;
    g.translate(sx - shoulderOut, sy);
    g.rotate(Math.max(arm[0] * Math.PI / 180, clear));
    g.scale(shape.arms, 1);
    g.translate(-sx, -sy);
    if (!frontOnly) g.drawImage(p.upper, 0, 0);
    // Turn first, then widen, so a bent forearm is not skewed.
    g.translate(ex, ey);
    g.scale(1 / shape.arms, 1);
    g.rotate(bend);
    g.scale(shape.arms, 1);
    g.translate(-ex, -ey);
    g.drawImage(p.fore, 0, 0);
  }
  g.restore();
}

const toPicture = async (el) => {
  const blob = await new Promise((resolve) => el.toBlob(resolve));
  if (!blob) throw new Error('The mannequin could not be drawn.');
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  await img.decode();
  return img; // kept, so the browser can show it again without a flash
};

const keyOf = ({ height, weight, type, flat, pose }) => [height, weight, type, Boolean(flat), pose].join();
const ready = new Map(); // key -> { body, arms, front }
let latest = null;

// Draws the pictures for this figure. figureSvg needs this to have finished.
export async function prepareMannequin(figure) {
  const key = keyOf(figure);
  if (ready.has(key)) return;
  const p = await loadParts();
  const shape = shapeOf(figure);
  const pose = POSES[figure.pose] ?? POSES.classic;
  const layer = (draw) => {
    const el = canvas(SPRITE.w, SPRITE.h);
    const g = el.getContext('2d');
    g.translate(-SPRITE.x, -SPRITE.y);
    draw(g);
    return toPicture(el);
  };
  const arms = (g, frontOnly) => {
    drawArm(g, p, shape, pose.left, false, frontOnly);
    drawArm(g, p, shape, pose.right, true, frontOnly);
  };
  const [body, back, front] = await Promise.all([
    layer((g) => drawTorso(g, figure.flat ? p.flatTorso : p.torso, shape.rows, pose.apart ?? 0)),
    layer((g) => arms(g, false)),
    pose.behind ? null : layer((g) => arms(g, true)),
  ]);
  ready.set(key, { body, arms: back, front, behind: Boolean(pose.behind) });
  latest = key;
  if (ready.size > 6) {
    const [oldest, old] = ready.entries().next().value;
    ready.delete(oldest);
    for (const img of [old.body, old.arms, old.front]) if (img) URL.revokeObjectURL(img.src);
  }
}

export const mannequinPictures = (figure) => ready.get(keyOf(figure)) ?? ready.get(latest) ?? null;
