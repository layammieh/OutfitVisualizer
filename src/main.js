import '@fontsource-variable/bricolage-grotesque';
import './style.css';
import { openStore, isCloud } from './store/index.js';
import { loadPhoto, cutOut, cutFromPerson, finishCutOut, facePhoto } from './cutout.js';
import { findClothes } from './clothes.js';
import {
  figureSvg, garmentRect, VIEW, DEFAULT_FIGURE, DEFAULT_FIT, TONES,
} from './figure.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KINDS = ['top', 'bottom'];

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const niceDate = (iso) =>
  iso === today()
    ? 'Today'
    : new Date(`${iso}T12:00`).toLocaleDateString(undefined, {
        weekday: 'short', month: 'short', day: 'numeric',
        year: iso.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric',
      });

let store;
let state;
const emptyState = () => ({
  garments: [], outfits: [], figure: { ...DEFAULT_FIGURE },
  worn: { top: null, bottom: null }, // garment ids
  fit: { top: { ...DEFAULT_FIT }, bottom: { ...DEFAULT_FIT } },
  tucked: false,
  selected: null, // the piece being resized: 'top', 'bottom' or null
});

const garmentById = (id) => state.garments.find((g) => g.id === id) ?? null;

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4500);
}

// Runs something that saves, with the button disabled and failures shown.
async function attempt(button, what, action) {
  if (button) button.disabled = true;
  try {
    await action();
    return true;
  } catch (err) {
    toast(`${what} ${err.message}`.trim());
    return false;
  } finally {
    if (button) button.disabled = false;
  }
}

// Sliders fire constantly, so wait for a pause before saving. Whatever is
// still waiting is flushed on log out and when the page is hidden.
const pending = new Map();
function saveSoon(key, action) {
  clearTimeout(pending.get(key)?.timer);
  const run = () => {
    pending.delete(key);
    return attempt(null, 'Your change was not saved.', action);
  };
  pending.set(key, { run, timer: setTimeout(run, 600) });
}
const flushSaves = () =>
  Promise.all([...pending.values()].map(({ run, timer }) => (clearTimeout(timer), run())));
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSaves(); });

/* ---------- account ---------- */

let mode = 'signup';
function setMode(next) {
  mode = next;
  const signup = mode === 'signup';
  $('auth-submit').textContent = signup ? 'Create account' : 'Log in';
  $('auth-switch').textContent = signup ? 'I already have an account' : 'Create a new account';
  $('password-hint').hidden = !signup;
  $('auth-form').password.autocomplete = signup ? 'new-password' : 'current-password';
  $('auth-error').textContent = '';
}

function showAuth() {
  $('app').hidden = true;
  $('auth').hidden = false;
  $('auth-figure').innerHTML = figureSvg({ figure: DEFAULT_FIGURE, label: '' });
  $('local-note').hidden = isCloud;
}

$('auth-switch').onclick = () => setMode(mode === 'signup' ? 'login' : 'signup');

$('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  $('auth-error').textContent = '';
  $('auth-submit').disabled = true;
  try {
    const args = [form.email.value.trim(), form.password.value];
    const result = mode === 'signup' ? await store.signUp(...args) : await store.signIn(...args);
    if (result.needsConfirmation) {
      setMode('login');
      $('auth-error').textContent = 'Check your email for a confirmation link, then log in.';
      return;
    }
    form.reset();
    await enter(result);
  } catch (err) {
    $('auth-error').textContent = err.message;
  } finally {
    $('auth-submit').disabled = false;
  }
};

$('sign-out').onclick = async () => {
  await flushSaves();
  await store.signOut();
  state.garments.forEach((g) => g.url && URL.revokeObjectURL(g.url));
  state = emptyState();
  setMode('login');
  showAuth();
};

async function enter(user) {
  const [garments, outfits, figure] = await Promise.all([
    store.listGarments(), store.listOutfits(), store.getFigure(),
  ]);
  state = { ...emptyState(), garments, outfits, figure: { ...DEFAULT_FIGURE, ...figure } };
  $('who').textContent = user.email;
  $('save-form').reset();
  $('save-form').date.value = today();
  $('auth').hidden = true;
  $('app').hidden = false;
  buildFigureControls();
  const planned = outfits.find((o) => o.worn_on === today());
  if (planned) wear(planned);
  else renderAll();
}

/* ---------- rendering ---------- */

function drawFigure() {
  const top = garmentById(state.worn.top);
  const bottom = garmentById(state.worn.bottom);
  if (!garmentById(state.worn[state.selected])) state.selected = null;
  const { selected } = state;
  $('resize').hidden = !selected;
  if (selected) $('resize-name').textContent = garmentById(state.worn[selected]).name;
  const wearing = [top, bottom].filter(Boolean).map((g) => g.name).join(' with ');
  $('mirror').innerHTML = figureSvg({
    figure: state.figure, top, bottom,
    topFit: state.fit.top, bottomFit: state.fit.bottom, tucked: state.tucked, selected,
    label: esc(wearing ? `Figure wearing ${wearing}` : 'Figure with no clothes chosen yet'),
  });
  $('stage-hint').textContent = wearing
    ? selected ? 'Drag the yellow dots to resize it, or drag the piece to move it.' : 'Tap a piece to resize or move it.'
    : state.garments.length ? 'Pick a top and a bottom to try them on.' : 'Add a photo of a top or bottom to start.';
}

function drawRail(kind) {
  const items = state.garments.filter((g) => g.kind === kind);
  $(`rail-${kind}`).innerHTML = items.length
    ? items.map((g) => `
      <li>
        <button type="button" class="hanger" data-wear="${g.id}" aria-pressed="${state.worn[kind] === g.id}">
          ${g.url ? `<img src="${g.url}" alt="">` : '<span class="missing">Photo unavailable</span>'}
          <span>${esc(g.name)}</span>
        </button>
        <button type="button" class="remove" data-remove="${g.id}" aria-label="Delete ${esc(g.name)}">Delete</button>
      </li>`).join('')
    : `<li class="empty">No ${kind}s yet.</li>`;
}

const SCALE = [0.4, 2.5]; // smallest and largest a piece can be made
const FITS = [
  ['sx', 'Width', ...SCALE, 0.01], ['sy', 'Length', ...SCALE, 0.01],
  ['dy', 'Up or down', -90, 90, 1], ['dx', 'Left or right', -60, 60, 1],
];
const slider = (attrs, label, min, max, step, value) =>
  `<label>${label}<input type="range" ${attrs} min="${min}" max="${max}" step="${step}" value="${value}"></label>`;

function drawFitControls() {
  const worn = KINDS.filter((k) => garmentById(state.worn[k]));
  if (!worn.length) {
    $('fit-controls').innerHTML = '<p class="hint">Put something on the figure first.</p>';
    return;
  }
  $('fit-controls').innerHTML = worn.map((kind) => `
    <fieldset>
      <legend>${esc(garmentById(state.worn[kind]).name)}</legend>
      ${FITS.map(([key, label, min, max, step]) =>
        slider(`data-fit="${kind}" data-key="${key}"`, label, min, max, step, state.fit[kind][key])).join('')}
      <button type="button" class="link" data-reset="${kind}">Reset fit</button>
    </fieldset>`).join('') +
    (worn.length === 2
      ? `<label class="check"><input type="checkbox" id="tucked" ${state.tucked ? 'checked' : ''}> Tuck the top in</label>`
      : '');
}

function drawHistory() {
  $('history').innerHTML = state.outfits.length
    ? state.outfits.map((o) => {
        const top = garmentById(o.top_id);
        const bottom = garmentById(o.bottom_id);
        const pieces = [top, bottom].filter(Boolean).map((g) => g.name).join(', ');
        const what = `${o.name || 'Outfit'}, ${niceDate(o.worn_on)}`;
        return `<li>
          <button type="button" class="past" data-outfit="${o.id}" aria-label="Wear ${esc(what)}">
            ${figureSvg({ figure: state.figure, top, bottom, topFit: o.top_fit, bottomFit: o.bottom_fit, tucked: o.tucked, label: '' })}
            <span><b>${esc(niceDate(o.worn_on))}</b>${o.name ? `<span>${esc(o.name)}</span>` : ''}
            <small>${esc(pieces || 'These clothes were deleted')}</small></span>
          </button>
          <button type="button" class="remove" data-forget="${o.id}" aria-label="Delete ${esc(what)}">Delete</button>
        </li>`;
      }).join('')
    : '<li class="empty">Outfits you save show up here, newest first.</li>';
}

function drawClothes() {
  drawFigure();
  KINDS.forEach(drawRail);
  drawFitControls();
}
function renderAll() {
  drawClothes();
  drawHistory();
}

/* ---------- wearing clothes ---------- */

function putOn(kind, garment) {
  state.worn[kind] = garment?.id ?? null;
  state.fit[kind] = { ...DEFAULT_FIT, ...garment?.fit };
}

function wear(outfit) {
  for (const kind of KINDS) {
    const garment = garmentById(outfit[`${kind}_id`]);
    putOn(kind, garment);
    if (garment) state.fit[kind] = { ...DEFAULT_FIT, ...outfit[`${kind}_fit`] };
  }
  state.tucked = outfit.tucked;
  state.selected = null;
  renderAll();
}

function changeFit(kind, patch) {
  const garment = garmentById(state.worn[kind]);
  if (!garment) return;
  const fit = { ...state.fit[kind], ...patch };
  state.fit[kind] = fit;
  garment.fit = fit;
  drawFigure();
  saveSoon(garment.id, () => store.saveFit(garment.id, fit));
}

$('fit-controls').oninput = ({ target }) => {
  if (target.id === 'tucked') {
    state.tucked = target.checked;
    drawFigure();
  } else if (target.dataset.fit) {
    changeFit(target.dataset.fit, { [target.dataset.key]: Number(target.value) });
  }
};
$('fit-controls').onclick = ({ target }) => {
  const kind = target.dataset.reset;
  if (!kind) return;
  changeFit(kind, DEFAULT_FIT);
  drawFitControls();
};

const inRange = (n, [min, max]) => Math.round(Math.max(min, Math.min(max, n)) * 1000) / 1000;

// Multiplies the size, stopping both sides together at the limits so the piece
// keeps its shape.
function scaledFit({ sx, sy }, by) {
  const lowest = SCALE[0] / Math.min(sx, sy), highest = SCALE[1] / Math.max(sx, sy);
  const k = Math.max(lowest, Math.min(highest, by));
  return { sx: inRange(sx * k, SCALE), sy: inRange(sy * k, SCALE) };
}

function select(kind) {
  state.selected = kind;
  drawFigure();
}

let drag = null;
$('mirror').onpointerdown = (e) => {
  if (e.button || drag) return;
  const target = e.target.closest('[data-kind]');
  if (!target) return select(null);
  e.preventDefault();
  const { kind, handle } = target.dataset;
  const box = $('mirror').firstElementChild.getBoundingClientRect();
  const from = { ...state.fit[kind] };
  const rect = garmentRect(kind, garmentById(state.worn[kind]).metrics, state.figure, from);
  const scale = VIEW.h / box.height;
  // Pieces grow from the middle of the body and down from their top edge.
  const pin = {
    x: box.left + box.width / 2 + from.dx / scale,
    y: box.top + rect.y / scale,
  };
  drag = { kind, handle, scale, from, pin, x: e.clientX, y: e.clientY };
  $('mirror').setPointerCapture(e.pointerId);
  select(kind);
};
$('mirror').onpointermove = (e) => {
  if (!drag) return;
  const { kind, handle, scale, from, pin } = drag;
  const ratio = (now, start) => Math.max(0, now) / Math.max(1, start);
  if (handle?.startsWith('width')) {
    const side = Math.sign(drag.x - pin.x) || 1;
    changeFit(kind, { sx: inRange(from.sx * ratio((e.clientX - pin.x) * side, (drag.x - pin.x) * side), SCALE) });
  } else if (handle === 'length') {
    changeFit(kind, { sy: inRange(from.sy * ratio(e.clientY - pin.y, drag.y - pin.y), SCALE) });
  } else if (handle) {
    const far = (x, y) => Math.hypot(x - pin.x, y - pin.y);
    changeFit(kind, scaledFit(from, far(e.clientX, e.clientY) / Math.max(1, far(drag.x, drag.y))));
  } else {
    const move = (start, by, limit) => Math.round(Math.max(-limit, Math.min(limit, start + by * scale)));
    changeFit(kind, {
      dx: move(from.dx, e.clientX - drag.x, 60),
      dy: move(from.dy, e.clientY - drag.y, 90),
    });
  }
};
$('mirror').onpointerup = $('mirror').onpointercancel = () => {
  if (drag) drawFitControls();
  drag = null;
};

$('resize').onclick = ({ target }) => {
  const kind = state.selected;
  if (target.id === 'resize-done') return select(null);
  if (target.dataset.scale) changeFit(kind, scaledFit(state.fit[kind], Number(target.dataset.scale)));
  else if (target.id === 'resize-reset') changeFit(kind, DEFAULT_FIT);
  else return;
  drawFitControls();
};

document.querySelector('.wardrobe').addEventListener('click', async ({ target }) => {
  const wearId = target.closest('[data-wear]')?.dataset.wear;
  if (wearId) {
    const garment = garmentById(wearId);
    putOn(garment.kind, state.worn[garment.kind] === wearId ? null : garment);
    state.selected = state.worn[garment.kind] ? garment.kind : null;
    drawClothes();
    document.querySelector(`[data-wear="${wearId}"]`)?.focus();
    return;
  }
  const button = target.closest('[data-remove]');
  if (!button) return;
  const garment = garmentById(button.dataset.remove);
  const uses = state.outfits.filter((o) => o.top_id === garment.id || o.bottom_id === garment.id).length;
  const note = uses ? ` It will disappear from ${uses} saved outfit${uses > 1 ? 's' : ''}.` : '';
  if (!confirm(`Delete "${garment.name}"?${note}`)) return;
  await attempt(button, 'It was not deleted.', async () => {
    clearTimeout(pending.get(garment.id)?.timer);
    pending.delete(garment.id);
    await store.deleteGarment(garment);
    state.garments = state.garments.filter((g) => g !== garment);
    for (const o of state.outfits) {
      for (const kind of KINDS) if (o[`${kind}_id`] === garment.id) o[`${kind}_id`] = null;
    }
    if (state.worn[garment.kind] === garment.id) putOn(garment.kind, null);
    if (garment.url) URL.revokeObjectURL(garment.url);
    renderAll();
  });
});

/* ---------- outfits ---------- */

$('save-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const { worn, fit, tucked } = state;
  if (!worn.top && !worn.bottom) return toast('Put on a top or a bottom first.');
  await attempt(form.querySelector('button'), 'Your outfit was not saved.', async () => {
    const saved = await store.addOutfit({
      worn_on: form.date.value,
      name: form.name.value.trim(),
      top_id: worn.top, bottom_id: worn.bottom,
      top_fit: worn.top && { ...fit.top }, bottom_fit: worn.bottom && { ...fit.bottom },
      tucked,
    });
    state.outfits = [saved, ...state.outfits].sort((a, b) => b.worn_on.localeCompare(a.worn_on));
    form.name.value = '';
    drawHistory();
    toast(`Outfit saved for ${niceDate(saved.worn_on).replace('Today', 'today')}.`);
  });
};

$('history').onclick = async ({ target }) => {
  const id = target.closest('[data-outfit]')?.dataset.outfit;
  if (id) {
    wear(state.outfits.find((o) => o.id === id));
    $('mirror').scrollIntoView({ block: 'nearest' });
    return;
  }
  const button = target.closest('[data-forget]');
  if (!button || !confirm('Delete this outfit from your history?')) return;
  await attempt(button, 'It was not deleted.', async () => {
    await store.deleteOutfit(button.dataset.forget);
    state.outfits = state.outfits.filter((o) => o.id !== button.dataset.forget);
    drawHistory();
  });
};

/* ---------- the figure ---------- */

function buildFigureControls() {
  const f = state.figure;
  const swatches = (key, colors, label) => `
    <fieldset class="swatches"><legend>${label}</legend>
      ${colors.map((c, i) => `<label style="--c:${c}"><input type="radio" name="${key}" value="${c}" aria-label="${label} ${i + 1}" ${f[key] === c ? 'checked' : ''}></label>`).join('')}
    </fieldset>`;
  $('figure-controls').innerHTML = `
    ${slider('name="build"', 'Body width', 0.85, 1.4, 0.01, f.build)}
    ${swatches('tone', TONES, 'Mannequin color')}
    <div class="face">
      <label class="button">${f.face ? 'Change face photo' : 'Use my face photo'}<input class="file" type="file" accept="image/*" id="face-file"></label>
      ${f.face ? `<button type="button" class="link" id="face-remove">Remove photo</button>
        ${slider('name="faceZoom"', 'Face size', 0.8, 4, 0.05, f.faceZoom)}
        ${slider('name="faceX"', 'Face left or right', -90, 90, 1, f.faceX)}
        ${slider('name="faceY"', 'Face up or down', -90, 90, 1, f.faceY)}` : ''}
    </div>`;
}

function changeFigure(patch) {
  state.figure = { ...state.figure, ...patch };
  drawFigure();
  const figure = state.figure;
  saveSoon('figure', async () => {
    await store.saveFigure(figure);
    drawHistory();
  });
}

$('figure-controls').oninput = ({ target }) => {
  if (!target.name) return;
  changeFigure({ [target.name]: target.type === 'range' ? Number(target.value) : target.value });
};
$('figure-controls').onchange = async ({ target }) => {
  if (target.id !== 'face-file' || !target.files[0]) return;
  await attempt(null, 'The photo was not added.', async () => {
    changeFigure({ face: await facePhoto(target.files[0]), faceZoom: 1, faceX: 0, faceY: 0 });
    buildFigureControls();
  });
};
$('figure-controls').onclick = ({ target }) => {
  if (target.id !== 'face-remove') return;
  changeFigure({ face: null });
  buildFigureControls();
};

/* ---------- adding a garment ---------- */

let cut = null;
const cutMode = (value) => {
  document.querySelectorAll('[name=cut-mode]').forEach((r) => { r.checked = r.value === value; });
  cut.mode = value;
  $('cut-tolerance').value = value === 'worn' ? 50 : 30;
};

function drawCut() {
  if (!cut) return;
  const amount = Number($('cut-tolerance').value);
  const canvas = $('cut-canvas');
  canvas.width = cut.photo.width;
  canvas.height = cut.photo.height;
  // Until the detector answers, show the untouched photo.
  if (cut.mode === 'worn') cut.result = cut.clothes ? cutFromPerson(cut.photo, cut.clothes, amount / 100, cut.taps) : null;
  else cut.result = cutOut(cut.photo, amount * 1.1, cut.taps);
  canvas.getContext('2d').putImageData(cut.result ?? cut.photo, 0, 0);
  $('cut-undo').disabled = !cut.taps.length;
  $('cut-save').disabled = !cut.result;
}

// Looks for a person. `chosen` is true when the person picked "Someone wearing them".
async function detect(chosen) {
  const mine = cut;
  const stillHere = () => cut === mine;
  $('cut-status').textContent = 'Looking for the clothes. The first time takes longer while the detector downloads (about 30 MB).';
  try {
    const clothes = await findClothes(mine.photo, mine.kind);
    if (!stillHere()) return;
    mine.clothes = clothes;
    const word = mine.kind === 'top' ? 'top' : 'bottom';
    if (!mine.touched && clothes.hasPerson && clothes.hasGarment) cutMode('worn');
    $('cut-status').textContent = mine.mode === 'worn' && !clothes.hasGarment
      ? `No ${word} was found on a person in this photo. Try a clearer photo.` : '';
  } catch {
    if (!stillHere()) return;
    if (mine.mode === 'worn') cutMode('flat');
    $('cut-status').textContent = chosen || !mine.touched
      ? 'The clothes detector could not load, so only the background is removed. Check your connection, then choose "Someone wearing them" to try again.' : '';
  }
  drawCut();
}

document.querySelectorAll('[name=cut-mode]').forEach((radio) => {
  radio.onchange = () => {
    cutMode(radio.value);
    cut.touched = true;
    cut.taps = [];
    drawCut();
    if (radio.value === 'worn' && !cut.clothes) detect(true);
  };
});

let cutFrame;
const drawCutSoon = () => {
  cancelAnimationFrame(cutFrame);
  cutFrame = requestAnimationFrame(drawCut);
};

document.querySelectorAll('[data-add]').forEach((input) => {
  input.onchange = async () => {
    const file = input.files[0];
    const kind = input.dataset.add;
    input.value = '';
    if (!file) return;
    await attempt(null, '', async () => {
      cut = { kind, photo: await loadPhoto(file), taps: [] };
      $('cut-title').textContent = `Add ${kind}`;
      cutMode('flat');
      $('cut-name').value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 60);
      $('cut-error').textContent = '';
      drawCut();
      $('cut-dialog').showModal();
      detect(false);
    });
  };
});
$('cut-tolerance').oninput = drawCutSoon;
$('cut-canvas').onclick = (e) => {
  const box = e.target.getBoundingClientRect();
  const at = (pos, size, max) => Math.min(max - 1, Math.max(0, Math.floor((pos / size) * max)));
  if (!cut.result) return;
  cut.taps.push({
    x: at(e.clientX - box.left, box.width, cut.photo.width),
    y: at(e.clientY - box.top, box.height, cut.photo.height),
  });
  drawCut();
};
$('cut-undo').onclick = () => { cut.taps.pop(); drawCut(); };
$('cut-cancel').onclick = () => $('cut-dialog').close();
// The close event can arrive after the next photo has already been opened.
$('cut-dialog').onclose = () => { if (!$('cut-dialog').open) cut = null; };
$('cut-form').onsubmit = (e) => { e.preventDefault(); $('cut-save').click(); };
$('cut-save').onclick = async () => {
  if (!$('cut-name').value.trim()) {
    $('cut-error').textContent = 'Give it a name so you can find it later.';
    return $('cut-name').focus();
  }
  $('cut-save').disabled = true;
  $('cut-error').textContent = '';
  try {
    const { kind, mode, clothes } = cut;
    cancelAnimationFrame(cutFrame);
    drawCut();
    const { blob, metrics } = await finishCutOut(cut.result, kind, mode === 'worn');
    if (mode === 'worn') metrics.longSleeves = clothes.longSleeves;
    const garment = await store.addGarment({
      kind, name: $('cut-name').value.trim(), blob, metrics, fit: { ...DEFAULT_FIT },
    });
    state.garments.unshift(garment);
    putOn(kind, garment);
    state.selected = kind;
    drawClothes();
    $('cut-dialog').close();
    $('mirror').scrollIntoView({ block: 'nearest' });
  } catch (err) {
    $('cut-error').textContent = err.message;
  } finally {
    $('cut-save').disabled = Boolean(cut && !cut.result);
  }
};

/* ---------- start ---------- */

state = emptyState();
setMode('signup');
try {
  store = await openStore();
  const user = await store.session();
  if (user) await enter(user);
  else showAuth();
} catch (err) {
  showAuth();
  $('auth-error').textContent = `Your wardrobe could not be loaded. Reload the page to try again. ${err.message}`;
}
