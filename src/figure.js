// Draws the mannequin and its clothes as one SVG string. Everything is drawn on
// a 400 x 800 canvas with the body centred on x = 200.
import mannequinUrl from './assets/mannequin.webp';

export const VIEW = { w: 400, h: 800 };
const CX = 200;
const TOP_Y = 130; // where a collar sits
const WAIST_Y = 288; // where a waistband sits
const FULL_LEG = 436; // waistband to ankle
// Half widths of the mannequin at the shoulders, chest and waist.
const BODY = { shoulders: 74, chest: 53, waist: 46 };

export const TONES = ['#ffffff', '#f6d7c3', '#eabf9f', '#d9a27a', '#b97c52', '#8c5836', '#5b3825'];
export const DEFAULT_FIGURE = {
  build: 1, tone: TONES[0], face: null, faceZoom: 1, faceX: 0, faceY: 0,
};
export const DEFAULT_FIT = { dx: 0, dy: 0, sx: 1, sy: 1 };

// Outlines traced on mannequin.webp, in that picture's own pixels.
const PICTURE = { w: 384, h: 1104, x: 92.5, y: 9.6, scale: 0.7023 };
const HANGING_ARM = '0,190 40,196 56,215 74,250 80,318 88,352 76,390 70,424 60,460 55,500 56,620 0,620';
const BENT_ARM = '238,255 240,215 258,185 384,185 384,540 242,540 238,480 226,442 212,392 222,345';
const HANGING_FOREARM = '0,380 78,380 70,424 60,460 55,500 56,620 0,620';
const BENT_FOREARM = '320,325 384,325 384,360 292,480 246,514 234,508 214,517 209,519 205,514 207,508 200,509 195,506 198,499 208,490 203,488 205,483 200,480 203,473 218,463 235,457 245,447 268,441';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const num = (n, fallback) => (Number.isFinite(Number(n)) ? Number(n) : fallback);
const hex = (c, fallback) => (/^#[0-9a-f]{6}$/i.test(c) ? c : fallback);

// Where a garment lands before the person adjusts it. Clothes photographed flat
// are much wider than a body seen from the front, so width is matched to the
// body and length is worked out separately from the garment's own proportions.
export function garmentRect(kind, metrics, figure, fit = DEFAULT_FIT) {
  const build = num(figure.build, 1);
  const span = Math.max(0.1, metrics.right - metrics.left);
  // A worn top was measured across the shoulders (see bodySpan in cutout.js).
  const topWidth = metrics.worn ? 2 * BODY.shoulders * 1.1 : 2 * BODY.chest * 1.2;
  const bodyWidth = (kind === 'top' ? topWidth : 2 * BODY.waist * 1.16) * build;
  const ratio = metrics.h / (metrics.w * span); // length compared with body width
  const baseW = bodyWidth / span;
  const baseH = kind === 'top' ? clamp(ratio * 172, 110, 420) : clamp(ratio * (metrics.worn ? 150 : 176), 90, FULL_LEG);
  const w = baseW * fit.sx;
  const center = (metrics.left + metrics.right) / 2;
  return {
    x: CX - w * center + fit.dx,
    y: (kind === 'top' ? TOP_Y - (metrics.worn ? 6 : 0) : WAIST_Y) + fit.dy,
    w,
    h: baseH * fit.sy,
  };
}

// The mannequin's arms cannot bend to follow long sleeves, so they are hidden
// and the sleeves stand in for them.
function hasLongSleeves(top, figure, fit) {
  if (!top?.url) return false;
  const { worn, longSleeves, cuff } = top.metrics;
  if (worn) return Boolean(longSleeves);
  if (!cuff) return false;
  const r = garmentRect('top', top.metrics, figure, fit);
  const out = CX - BODY.chest * num(figure.build, 1) - (r.x + r.w * cuff.x);
  return Math.hypot(out, r.y + r.h * cuff.y - 154) > 150;
}

function garment(item, kind, figure, fit) {
  if (!item?.url) return '';
  const r = garmentRect(kind, item.metrics, figure, fit);
  return `<image class="garment" data-kind="${kind}" href="${item.url}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" preserveAspectRatio="none"/>`;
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
// sides its width and the bottom its length.
function resizeFrame(item, kind, figure, fit) {
  if (!item?.url) return '';
  const { x, y, w, h } = garmentRect(kind, item.metrics, figure, fit);
  const handle = (name, cx, cy) => `<g class="handle" data-kind="${kind}" data-handle="${name}">
    <circle cx="${cx}" cy="${cy}" r="24" fill="transparent"/>
    <circle cx="${cx}" cy="${cy}" r="9" fill="#ffcf3f" stroke="#1b2140" stroke-width="2.5"/></g>`;
  return `<rect class="frame" x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#1b2140" stroke-width="2" stroke-dasharray="7 5"/>
    ${handle('width-left', x, y + h / 2)}${handle('width-right', x + w, y + h / 2)}${handle('length', x + w / 2, y + h)}
    ${handle('size-left', x, y + h)}${handle('size-right', x + w, y + h)}`;
}

let serial = 0;

export function figureSvg({ figure, top, bottom, topFit, bottomFit, tucked, label, selected }) {
  const f = { ...DEFAULT_FIGURE, ...figure };
  const id = `fig${++serial}`;
  const tFit = { ...DEFAULT_FIT, ...topFit };
  const bFit = { ...DEFAULT_FIT, ...bottomFit };
  const topSvg = garment(top, 'top', f, tFit);
  const bottomSvg = garment(bottom, 'bottom', f, bFit);
  const hideArms = hasLongSleeves(top, f, tFit);

  // Legs are hidden behind a bottom so none of them shows between its legs.
  let legs = '';
  if (bottomSvg) {
    const r = garmentRect('bottom', bottom.metrics, f, bFit);
    const y = (r.y + 6 - PICTURE.y) / PICTURE.scale;
    const h = (r.h * (r.h > 350 ? 0.98 : 0.92) - 6) / PICTURE.scale;
    legs = `<rect y="${y}" width="${PICTURE.w}" height="${Math.max(0, h)}" fill="#000"/>`;
  }
  const armFill = hideArms ? '#000' : '#fff';

  // Shades the white mannequin with the chosen tone by scaling each channel.
  const tone = hex(f.tone, TONES[0]);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16) / 255);
  const build = clamp(num(f.build, 1), 0.7, 1.6);
  const place = `translate(${CX} 0) scale(${build} 1) translate(${PICTURE.x - CX} ${PICTURE.y}) scale(${PICTURE.scale})`;
  const picture = `<image href="${mannequinUrl}" width="${PICTURE.w}" height="${PICTURE.h}" filter="url(#${id}-tone)"/>`;

  return `<svg viewBox="0 0 ${VIEW.w} ${VIEW.h}" role="img" aria-label="${label}">
    <defs>
      <filter id="${id}-tone" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
        <feColorMatrix values="${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0"/>
      </filter>
      <mask id="${id}-body" maskUnits="userSpaceOnUse" x="0" y="0" width="${PICTURE.w}" height="${PICTURE.h}">
        <rect width="${PICTURE.w}" height="${PICTURE.h}" fill="#fff"/>${legs}
        <polygon points="${HANGING_ARM}" fill="${armFill}"/><polygon points="${BENT_ARM}" fill="${armFill}"/>
      </mask>
      <clipPath id="${id}-front"><polygon points="${HANGING_FOREARM}"/><polygon points="${BENT_FOREARM}"/></clipPath>
    </defs>
    <ellipse cx="205" cy="768" rx="${92 * build}" ry="11" fill="#1b2140" opacity=".16"/>
    <g transform="${place}"><g mask="url(#${id}-body)">${picture}</g></g>
    ${tucked ? topSvg + bottomSvg : bottomSvg + topSvg}
    ${hideArms ? '' : `<g class="front" transform="${place}"><g clip-path="url(#${id}-front)">${picture}</g></g>`}
    ${facePhoto(f, id)}
    ${selected ? resizeFrame(...(selected === 'top' ? [top, 'top', f, tFit] : [bottom, 'bottom', f, bFit])) : ''}
  </svg>`;
}
