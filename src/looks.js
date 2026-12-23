// Drawn faces and hair for the mannequin, as SVG. The head is centred on x = 201,
// from y = 24 at the top to y = 108 at the chin.
export const HAIR_COLORS = ['#17120f', '#3b2417', '#6b4226', '#9c6b3f', '#d2a760', '#efdcaa', '#a43c1f', '#8f9299', '#e9e9ec', '#b23a6b', '#33539e'];
export const EYE_COLORS = ['#4a2c17', '#7a5230', '#6d7a3a', '#3f7d58', '#4a7fb0', '#7c8a96'];

const X = 202;
const LINE = '#2c1710';

/* ---------- faces ---------- */

// eye: half width, half height, tilt. brow: thickness, arch. lips: half width, fullness.
export const FACES = {
  none: { name: 'Blank' },
  soft: { name: 'Soft', eye: [7.5, 4, -3], brow: [2, 3], nose: 4.5, lips: [9, 3.4], lash: true },
  bright: { name: 'Bright', eye: [7.5, 5, 0], brow: [1.8, 4], nose: 4, lips: [10, 3], smile: 2.5, lash: true },
  sharp: { name: 'Sharp', eye: [8, 3.3, -9], brow: [2.4, 3.6], nose: 4, lips: [8.5, 3.6], lash: true },
  calm: { name: 'Calm', eye: [7.5, 3, 2], brow: [2.4, 1.6], nose: 5.5, lips: [9.5, 3.2] },
  strong: { name: 'Strong', eye: [7, 3.1, -2], brow: [3.6, 1.2], nose: 5.8, lips: [9.5, 2.3] },
  freckled: { name: 'Freckled', eye: [7.5, 4.4, 1], brow: [2.2, 2.6], nose: 4.6, lips: [9.5, 2.8], smile: 1.8, freckles: true },
};
export const BEARDS = { none: 'None', stubble: 'Stubble', moustache: 'Moustache', beard: 'Beard' };

const FRECKLES = [[-19, 79], [-15, 82], [-12, 78], [-9, 81], [-3, 76], [2, 77], [9, 80], [12, 77], [15, 82], [19, 79]];

export function faceSvg(style, eyeColor, browColor) {
  const f = FACES[style];
  if (!f?.eye) return '';
  const [w, h, tilt] = f.eye;
  const [thick, arch] = f.brow;
  const eye = (side) => `<g transform="translate(${X + side * 16} 66) scale(${side} 1) rotate(${tilt})">
      <path d="M${-w} 1Q0 ${-h * 2} ${w} 0Q0 ${h * 1.7} ${-w} 1Z" fill="#fff"/>
      <circle r="${h * 0.86}" cy="-.2" fill="${eyeColor}"/><circle r="${h * 0.42}" cy="-.2" fill="#140c08"/>
      <circle r=".9" cx="${side * 1.3}" cy="-1.5" fill="#fff"/>
      <path d="M${-w} 1Q0 ${-h * 2} ${w} 0${f.lash ? 'l2.4 -1.8' : ''}" fill="none" stroke="${LINE}" stroke-width="${f.lash ? 1.7 : 1.2}" stroke-linecap="round"/>
      <path d="M${-w + 1} ${-h - 1}Q0 ${-h * 2 - 2} ${w} ${-h}" fill="none" stroke="${LINE}" stroke-width=".7" opacity=".4"/>
    </g>
    <path d="M${X + side * 8.5} 56.5Q${X + side * 17} ${55 - arch * 1.6} ${X + side * 26} 57" fill="none" stroke="${browColor}" stroke-width="${thick}" stroke-linecap="round" opacity=".9"/>`;
  const [lw, full] = f.lips, up = f.smile ?? 0, y = 93;
  return `<g class="face-drawn">${eye(-1)}${eye(1)}
    <path d="M${X - 2} 68Q${X - 4} 77 ${X - f.nose} 80.5" fill="none" stroke="${LINE}" stroke-width="1" opacity=".22"/>
    <path d="M${X - f.nose} 81Q${X - f.nose / 2} 84.5 ${X} 83Q${X + f.nose / 2} 84.5 ${X + f.nose} 81" fill="none" stroke="${LINE}" stroke-width="1.3" stroke-linecap="round" opacity=".5"/>
    ${f.freckles ? FRECKLES.map(([x, at]) => `<circle cx="${X + x}" cy="${at}" r=".8" fill="#8a4a2a" opacity=".6"/>`).join('') : ''}
    <path d="M${X - lw} ${y - up}Q${X - 3} ${y - full * 1.3} ${X} ${y - full * 0.7}Q${X + 3} ${y - full * 1.3} ${X + lw} ${y - up}Q${X} ${y + full * 2 + up} ${X - lw} ${y - up}Z" fill="#a9444a" opacity=".72"/>
    <path d="M${X - lw} ${y - up}Q${X} ${y + 1 + up} ${X + lw} ${y - up}" fill="none" stroke="#5c1c20" stroke-width="1" stroke-linecap="round" opacity=".7"/>
  </g>`;
}

export function beardSvg(style, color) {
  const moustache = `<path d="M${X} 86Q${X - 7} 84 ${X - 13} 91.5Q${X - 6} 91 ${X} 89.5Q${X + 6} 91 ${X + 13} 91.5Q${X + 7} 84 ${X} 86Z" fill="${color}"/>`;
  const jaw = `<path d="M167 66Q168 84 180 93Q187 107 204 109Q218 107 226 97Q236 86 236 66Q232 84 221 87Q211 84 ${X} 85Q192 84 183 87Q172 84 168 66Z
    M${X - 11} 92Q${X} 88 ${X + 11} 92Q${X} 102 ${X - 11} 92Z" fill="${color}" fill-rule="evenodd"/>`;
  if (style === 'moustache') return moustache;
  if (style === 'beard') return jaw;
  if (style === 'stubble') return `<g opacity=".28">${jaw}</g>`;
  return '';
}

/* ---------- hair ---------- */

// The hair around the face. `lift` is how far it stands off the head and `line`
// how low it comes on the forehead.
const cap = (lift, line = 40, ear = 74) =>
  `M${166 - lift} ${ear}C${160 - lift} 44 ${174 - lift} ${22 - lift} 201 ${22 - lift}C${229 + lift} ${22 - lift} ${243 + lift} 44 ${237 + lift} ${ear}` +
  `Q236 ${line + 14} 224 ${line + 3}Q201 ${line - 5} 179 ${line + 3}Q168 ${line + 14} ${166 - lift} ${ear}Z`;

// Thin lines that follow the hair, lighter and darker than it.
const strands = (paths) => `<path d="${paths}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".16"/>
  <path d="${paths}" transform="translate(2.5 1.5)" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" opacity=".2"/>`;
const CROWN = 'M172 50Q178 28 200 23M184 42Q190 28 204 24M219 42Q216 28 206 24M232 52Q228 30 210 24';

const circles = (list) => list.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
const ring = (cx, cy, rx, ry, from, to, count, r) =>
  Array.from({ length: count }, (_, i) => {
    const a = (from + (to - from) * i / (count - 1)) * Math.PI / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a), r + (i % 3)];
  });
const CURL = (list) => list.map(([x, y, r]) => `M${x - r * 0.5} ${y + r * 0.2}a${r * 0.55} ${r * 0.55} 0 1 1 ${r * 0.8} ${r * 0.3}`).join('');

const curlsFront = ring(201, 58, 43, 38, 170, 370, 15, 11).concat(ring(201, 50, 27, 18, 190, 350, 8, 10));
const curlsBack = ring(201, 74, 54, 58, 115, 425, 24, 15);
const braid = (x, side) => {
  let out = '';
  for (let i = 0; i < 11; i++) {
    const cx = x + side * (i < 3 ? i * 3 : 8), y = 88 + i * 13;
    out += `<ellipse cx="${cx - 3}" cy="${y}" rx="7.5" ry="8.5" transform="rotate(28 ${cx - 3} ${y})"/><ellipse cx="${cx + 3}" cy="${y + 6}" rx="7.5" ry="8.5" transform="rotate(-28 ${cx + 3} ${y + 6})"/>`;
  }
  return out;
};
const braidLines = (x, side) => Array.from({ length: 11 }, (_, i) => {
  const cx = x + side * (i < 3 ? i * 3 : 8), y = 88 + i * 13;
  return `M${cx - 7} ${y - 4}L${cx + 2} ${y + 3}M${cx + 8} ${y + 2}L${cx - 1} ${y + 9}`;
}).join('');

// `back` is drawn behind the body, `front` over the head and shoulders.
export const HAIR = {
  none: { name: 'None' },
  buzz: { name: 'Buzz cut', front: `<path d="${cap(0.5, 42, 66)}" opacity=".78"/>` },
  short: {
    name: 'Short',
    front: `<path d="M165 72C156 44 168 14 199 12C232 8 248 38 238 72Q236 58 230 50Q214 50 200 40Q188 50 174 50Q168 58 165 72Z"/>${strands('M176 46Q182 24 204 18M190 42Q198 26 216 20M206 42Q216 30 228 30M222 47Q230 42 235 46')}`,
  },
  parted: {
    name: 'Side part',
    front: `<path d="M165 76C154 42 168 12 200 11C236 9 249 42 238 76Q237 60 231 52Q206 50 184 34Q178 48 170 54Q166 62 165 76Z"/>${strands('M186 32Q204 20 226 30M188 35Q212 34 234 50M182 32Q172 38 167 58')}`,
  },
  bob: {
    name: 'Bob',
    back: '<path d="M160 60C152 100 154 112 162 122Q201 130 241 122C249 112 250 100 242 60Z"/>',
    front: `<path d="M201 14C166 12 152 40 156 82Q155 108 161 122Q172 126 179 119Q171 98 173 74Q176 50 196 38Q222 48 230 74Q233 98 225 119Q232 126 242 122Q248 108 247 82C250 40 236 12 201 14Z"/>${strands('M196 20Q166 36 164 84Q163 104 168 118M206 20Q238 36 239 84Q240 104 235 118M197 27Q174 42 169 74')}`,
  },
  long: {
    name: 'Long straight',
    back: '<path d="M158 60C146 120 146 190 150 242Q200 256 252 242C256 190 256 120 244 60Z"/>',
    front: `<path d="M201 13C166 11 151 40 155 84Q148 140 150 214Q160 222 172 216Q178 150 173 108Q170 60 199 36Q230 58 230 108Q226 150 232 216Q243 222 253 214Q255 140 248 84C251 40 236 11 201 13Z"/>${strands('M195 20Q164 36 163 90Q157 150 160 214M207 20Q239 36 240 90Q246 150 243 214M197 26Q172 44 168 88Q168 150 167 212M205 26Q232 46 235 90Q236 150 236 212')}`,
  },
  wavy: {
    name: 'Long wavy',
    back: '<path d="M156 60C136 90 152 110 142 140C134 168 150 184 142 214Q150 238 172 232Q200 246 232 232Q254 238 260 214C252 184 268 168 260 140C250 110 266 90 246 60Z"/>',
    front: `<path d="M201 11C164 9 147 38 153 78C142 100 156 116 147 142C139 166 154 180 147 208Q158 220 171 210C178 186 164 170 173 146C182 122 166 104 172 78Q178 48 199 36Q224 48 231 78C237 104 221 122 230 146C239 170 225 186 232 210Q245 220 256 208C249 180 264 166 256 142C247 116 261 100 250 78C256 38 238 9 201 11Z"/>${strands('M194 19Q160 36 161 82C152 104 165 120 157 146C149 168 163 184 157 208M208 19Q242 36 242 82C251 104 238 120 246 146C254 168 240 184 246 208M196 26Q170 44 166 84C160 106 173 122 165 148')}`,
  },
  curly: {
    name: 'Curly',
    back: '<ellipse cx="201" cy="78" rx="54" ry="56"/>' + circles(curlsBack),
    front: circles(curlsFront) + strands(CURL(curlsFront)),
  },
  ponytail: {
    name: 'Ponytail',
    back: '<path d="M206 20C250 -6 280 40 270 96C264 134 278 156 262 190Q246 178 246 140C244 100 250 60 222 40Z"/>',
    front: `<path d="${cap(3, 42)}"/>${strands(CROWN)}`,
  },
  bun: {
    name: 'Bun',
    front: `<circle cx="203" cy="4" r="19"/><path d="${cap(3, 42)}"/>${strands(`${CROWN}M190 4Q200 -10 214 0M192 11Q206 2 218 8`)}`,
  },
  braids: {
    name: 'Braids',
    front: `${braid(164, -1)}${braid(239, 1)}<path d="${cap(4, 42, 86)}"/>${strands(`${CROWN}M201 20V36${braidLines(164, -1)}${braidLines(239, 1)}`)}`,
  },
};

export function hairSvg(style, color, layer) {
  const drawing = HAIR[style]?.[layer];
  if (!drawing) return '';
  // The back is a little darker, so the face and neck stand out from it.
  return `<g class="hair" fill="${color}">${drawing}</g>${layer === 'back' ? `<g class="hair" fill="#000" opacity=".25">${drawing}</g>` : ''}`;
}
