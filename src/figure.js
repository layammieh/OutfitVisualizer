// Draws the mannequin and its clothes as one SVG string. The body is centred on
// x = 200 with its feet near y = 768, whatever its height.
import { shapeOf, mannequinPictures, SPRITE } from './mannequin.js';
import { faceSvg, beardSvg, hairSvg, HAIR_COLORS, EYE_COLORS } from './looks.js';

// Leaves room for tall figures, big hair and arms held out.
export const VIEW = { x: -55, y: -115, w: 510, h: 910 };const CX = 200;
const TOP_Y = 130; // where a collar sits
const FEET_Y = 768;
const WAIST_Y = 288; // where a waistband sits
const FULL_LEG = 436; // waistband to ankle
// Half widths of the mannequin at the shoulders, chest and waist.
const BODY = { shoulders: 74, chest: 53, waist: 46 };

export const TONES = [
  '#ffffff', '#fbe6d8', '#f6d7c3', '#eabf9f', '#e0b080', '#d9a27a', '#c68642', '#b97c52', '#8c5836', '#6f4428', '#5b3825', '#3d251a',
];
export const DEFAULT_FIGURE = {
  height: 170, weight: 60, type: 'average', flat: false, pose: 'classic', flip: false, tone: TONES[0],
  style: 'none', eyes: EYE_COLORS[0], beard: 'none', hair: 'none', hairColor: HAIR_COLORS[1],
  face: null, faceZoom: 1, faceX: 0, faceY: 0,
};
// Fills in what a saved figure does not have. Older ones had a body width
// ("build") instead of a weight.
export function completeFigure({ build, ...saved } = {}) {
  const weight = saved.weight ?? Math.round(DEFAULT_FIGURE.weight * (Number(build) || 1) ** 2);
  return { ...DEFAULT_FIGURE, ...saved, weight };
}
export const DEFAULT_FIT = { dx: 0, dy: 0, sx: 1, sy: 1, r: 0 }; // r: degrees clockwise

// Where the mannequin photo sits in the drawing.
const PICTURE = { y: 9.6, scale: 0.7023 };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const num = (n, fallback) => (Number.isFinite(Number(n)) ? Number(n) : fallback);
const hex = (c, fallback) => (/^#[0-9a-f]{6}$/i.test(c) ? c : fallback);

// Where a garment lands before the person adjusts it. Clothes photographed flat
// are much wider than a body seen from the front, so width is matched to the
// body and length is worked out separately from the garment's own proportions.
export function garmentRect(kind, metrics, figure, fit = DEFAULT_FIT) {
  const shape = shapeOf(figure);
  const span = Math.max(0.1, metrics.right - metrics.left);
  // A worn top was measured across the shoulders (see bodySpan in cutout.js).
  const topWidth = metrics.worn ? 2 * BODY.shoulders * 1.1 : 2 * BODY.chest * 1.2;
  const bodyWidth = kind === 'top'
    ? topWidth * (metrics.worn ? shape.shoulders : shape.chest)
    : 2 * BODY.waist * 1.16 * (shape.waist + shape.hips) / 2;
  const ratio = metrics.h / (metrics.w * span); // length compared with body width
  const baseW = bodyWidth / span;
  const baseH = kind === 'top' ? clamp(ratio * 172, 110, 420) : clamp(ratio * (metrics.worn ? 150 : 176), 90, FULL_LEG);
  const w = baseW * fit.sx;
  const center = (metrics.left + metrics.right) / 2;
  return {
    x: CX - w * center + fit.dx,
    y: FEET_Y - (FEET_Y - (kind === 'top' ? TOP_Y - (metrics.worn ? 6 : 0) : WAIST_Y)) * shape.tall + fit.dy,
    w,
    h: baseH * shape.tall * fit.sy,
  };
}

// Pieces turn around the middle of the garment.
const turn = (rect, fit) => `rotate(${num(fit.r, 0)} ${CX + fit.dx} ${rect.y + rect.h / 2})`;

// The mannequin's arms cannot bend to follow long sleeves, so they are hidden
// and the sleeves stand in for them.
function hasLongSleeves(top, fit) {
  if (!top?.url) return false;
  const { worn, longSleeves, cuff } = top.metrics;
  if (worn) return Boolean(longSleeves);
  if (!cuff) return false;
  // Measured on the standard body, so changing the figure never changes the answer.
  const r = garmentRect('top', top.metrics, DEFAULT_FIGURE, fit);
  const out = CX - BODY.chest - (r.x + r.w * cuff.x);
  return Math.hypot(out, r.y + r.h * cuff.y - 154) > 150;
}

function garment(item, kind, figure, fit) {
  if (!item?.url) return '';
  const r = garmentRect(kind, item.metrics, figure, fit);
  return `<image class="garment" data-kind="${kind}" href="${item.url}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" transform="${turn(r, fit)}" preserveAspectRatio="none"/>`;
}

function facePhoto(f, id) {
  if (typeof f.face !== 'string' || !f.face.startsWith('data:image/')) return '';
  const size = 96 * num(f.faceZoom, 1);
  const x = CX - size / 2 + num(f.faceX, 0);
  const y = 64 - size / 2 + num(f.faceY, 0);
  return `<clipPath id="${id}-face"><ellipse cx="${CX}" cy="64" rx="38" ry="47"/></clipPath>
    <image href="${f.face.replace(/["<>&]/g, '')}" x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id}-face)"/>`;
}

// The frame around the piece being adjusted. Corners change its size, the
// sides its width, the bottom its length and the arrow above it its angle.
function resizeFrame(item, kind, figure, fit) {
  if (!item?.url) return '';
  const rect = garmentRect(kind, item.metrics, figure, fit);
  const { x, y, w, h } = rect;
  const midX = x + w / 2, turnY = y - 46;
  const handle = (name, cx, cy) => `<g class="handle" data-kind="${kind}" data-handle="${name}">
    <circle cx="${cx}" cy="${cy}" r="24" fill="transparent"/>
    <circle cx="${cx}" cy="${cy}" r="9" fill="#ea5f9c" stroke="#fff" stroke-width="2.5"/></g>`;
  return `<g transform="${turn(rect, fit)}"><path class="frame" d="M${midX} ${y}V${turnY}" stroke="#a72866" stroke-width="2"/>
    <rect class="frame" x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#a72866" stroke-width="2" stroke-dasharray="7 5"/>
    ${handle('width-left', x, y + h / 2)}${handle('width-right', x + w, y + h / 2)}${handle('length', x + w / 2, y + h)}
    ${handle('size-left', x, y + h)}${handle('size-right', x + w, y + h)}
    <g class="handle" data-kind="${kind}" data-handle="rotate" transform="translate(${midX} ${turnY})">
      <circle r="24" fill="transparent"/><circle r="13" fill="#a72866" stroke="#fff" stroke-width="2"/>
      <path d="M5.5 -3.5A6.5 6.5 0 1 0 6.5 1M6.5 -7.5V-2.8H1.8" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </g></g>`;
}

let serial = 0;

export function figureSvg({ figure, top, bottom, topFit, bottomFit, tucked, label, selected }) {
  const f = completeFigure(figure);
  const id = `fig${++serial}`;
  const tFit = { ...DEFAULT_FIT, ...topFit };
  const bFit = { ...DEFAULT_FIT, ...bottomFit };
  const topSvg = garment(top, 'top', f, tFit);
  const bottomSvg = garment(bottom, 'bottom', f, bFit);
  const hideArms = hasLongSleeves(top, tFit);
  const { tall, hips } = shapeOf(f);
  const pictures = mannequinPictures(f);

  // Shades the white mannequin with the chosen tone by scaling each channel.
  const tone = hex(f.tone, TONES[0]);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16) / 255);
  const side = f.flip ? -1 : 1;
  const place = `translate(${CX} ${FEET_Y}) scale(${side * PICTURE.scale} ${PICTURE.scale * tall}) translate(${-SPRITE.axis} ${(PICTURE.y - FEET_Y) / PICTURE.scale})`;
  const layer = (img, name) => (img
    ? `<g class="${name}" transform="${place}"><image href="${img.src}" x="${SPRITE.x}" y="${SPRITE.y}" width="${SPRITE.w}" height="${SPRITE.h}" filter="url(#${id}-tone)"/></g>`
    : '');
  const arms = hideArms ? '' : layer(pictures?.arms, 'arms');
  const body = layer(pictures?.body, 'body');

  // The head grows with the height, from the feet up.
  const onHead = (svg, mirrored) => (svg
    ? `<g class="head" transform="translate(${CX} ${FEET_Y}) scale(${mirrored ? side * tall : tall} ${tall}) translate(${-CX} ${-FEET_Y})">${svg}</g>`
    : '');
  const hairColor = hex(f.hairColor, HAIR_COLORS[1]);
  const photo = facePhoto(f, id);

  return `<svg viewBox="${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}" role="img" aria-label="${label}">
    <defs>
      <filter id="${id}-tone" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
        <feColorMatrix values="${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0"/>
      </filter>
    </defs>
    <ellipse cx="${CX + 5 * side}" cy="${FEET_Y}" rx="${92 * Math.max(1, hips)}" ry="11" fill="#24181c" opacity=".14"/>
    ${onHead(hairSvg(f.hair, hairColor, 'back'), true)}
    ${pictures?.behind ? arms + body : body + arms}
    ${photo ? onHead(photo) : onHead(faceSvg(f.style, hex(f.eyes, EYE_COLORS[0]), hairColor) + beardSvg(f.beard, hairColor), true)}
    ${tucked ? topSvg + bottomSvg : bottomSvg + topSvg}
    ${onHead(hairSvg(f.hair, hairColor, 'front'), true)}
    ${hideArms ? '' : layer(pictures?.front, 'front')}
    ${selected ? resizeFrame(...(selected === 'top' ? [top, 'top', f, tFit] : [bottom, 'bottom', f, bFit])) : ''}
  </svg>`;
}