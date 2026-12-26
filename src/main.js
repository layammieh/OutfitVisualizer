import '@fontsource-variable/afacad-flux';
import '@fontsource-variable/instrument-sans';
import './style.css';
import flatLayUrl from './assets/flat-lay.webp';
import { openStore, isCloud } from './store/index.js';
import { loadPhoto, cutOut, cutFromPerson, finishCutOut, facePhoto } from './cutout.js';
import { findClothes } from './clothes.js';
import {
  figureSvg, garmentRect, completeFigure, DEFAULT_FIGURE, DEFAULT_FIT, TONES,
} from './figure.js';
import { prepareMannequin, BODY_TYPES, POSES } from './mannequin.js';
import { playIntro } from './intro.js';
import { FACES, BEARDS, HAIR, HAIR_COLORS, EYE_COLORS } from './looks.js';

const introDone = playIntro();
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
  selected: null, // the piece being adjusted: 'top', 'bottom' or null
});

const garmentById = (id) => state.garments.find((g) => g.id === id) ?? null;

let toastTimer;
function toast(message, failed = false) {
  $('toast').textContent = message;
  $('toast').classList.toggle('failed', failed);
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), failed ? 7000 : 4500);
}

// Puts a server's message in plain words.
function explain(err) {
  const said = err?.message ?? '';
  if (!navigator.onLine || /failed to fetch|networkerror|load failed/i.test(said)) return 'Check your internet connection and try again.';
  if (/invalid login credentials/i.test(said)) return 'Email or password is incorrect.';
  if (/already (been )?registered/i.test(said)) return 'That email already has an account. Log in instead.';
  if (/email not confirmed/i.test(said)) return 'Open the confirmation link we emailed you, then log in.';
  if (/rate limit|too many/i.test(said)) return 'Too many tries. Wait a minute, then try again.';
  if (err?.name === 'QuotaExceededError') return 'This browser is out of space. Delete a few pieces and try again.';
  return said || 'Something went wrong. Please try again.';
}

/* ---------- checking what people type ---------- */

// Shows a message under a field, or clears it when there is none.
function mark(input, message) {
  $(input.getAttribute('aria-describedby').split(' ')[0]).textContent = message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}
// Takes [input, message] pairs, marks them all and goes to the first problem.
function allGood(...checks) {
  checks.forEach(([input, message]) => mark(input, message));
  const wrong = checks.find(([, message]) => message);
  wrong?.[0].focus();
  return !wrong;
}
// A message goes away as soon as the person starts fixing it.
document.addEventListener('input', ({ target }) => {
  if (target.getAttribute('aria-invalid')) mark(target, '');
});

function emailProblem({ value, validity }) {
  if (!value.trim()) return 'Enter your email.';
  return validity.typeMismatch || !/@[^@\s]+\.[^@\s.]+$/.test(value.trim()) ? 'Enter a full email, like you@example.com.' : '';
}
function passwordProblem({ value }) {
  if (!value) return 'Enter your password.';
  if (mode !== 'signup') return '';
  if (!value.trim()) return 'Use more than just spaces.';
  return value.length < 8 ? `Use at least 8 characters. You have ${value.length}.` : '';
}
const nameProblem = ({ value }) => (value.trim() ? '' : 'Give it a name so you can find it later.');
function dateProblem({ value, validity }) {
  if (validity.badInput) return 'That date does not exist. Pick another one.';
  if (!value) return 'Pick the day you will wear it.';
  const year = Number(value.split('-')[0]), last = new Date().getFullYear() + 5;
  return year < 2000 || year > last ? `Pick a year from 2000 to ${last}.` : '';
}
function checkPhoto(file) {
  if (!file.size) throw new Error('That file is empty. Choose another photo.');
  if (file.type && !file.type.startsWith('image/')) throw new Error('That is not a photo. Use a JPG, PNG or WebP image.');
  if (file.size > 25 * 1024 * 1024) throw new Error('That photo is over 25 MB. Choose a smaller one.');
}

// Asks before deleting. Resolves to true only for the Delete button.
function ask(title, text) {
  const box = $('ask-dialog');
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  box.returnValue = '';
  box.showModal();
  return new Promise((done) => { box.onclose = () => done(box.returnValue === 'yes'); });
}

// Runs something that saves, with the button disabled and failures shown.
async function attempt(button, what, action, busy) {
  const words = button?.textContent;
  if (button) button.disabled = true;
  if (busy) button.textContent = busy;
  try {
    await action();
    return true;
  } catch (err) {
    toast(`${what} ${explain(err)}`.trim(), true);
    return false;
  } finally {
    if (button) button.disabled = false;
    if (busy) button.textContent = words;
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

/* ---------- pages ---------- */

const VIEWS = { home: 'Home Lookbook', closet: 'Closet Gallery', builder: 'Outfit Builder' };
function showView() {
  const name = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'home';
  for (const view of Object.keys(VIEWS)) $(`view-${view}`).hidden = view !== name;
  for (const link of document.querySelectorAll('header nav a')) {
    if (link.hash === `#${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  showPanel(null);
  if (!$('app').hidden) document.title = `${VIEWS[name]} | Melommy Wardrobe`;
  scrollTo(0, 0);
}
const go = (name) => { if (location.hash === `#${name}`) showView(); else location.hash = name; };
window.onhashchange = showView;

/* ---------- account ---------- */

let mode = 'signup';
function setMode(next) {
  mode = next;
  const signup = mode === 'signup';
  $('auth-submit').textContent = signup ? 'Create account' : 'Log in';
  $('auth-switch').textContent = signup ? 'I already have an account' : 'Create a new account';
  $('password-hint').hidden = !signup;
  $('auth-form').password.autocomplete = signup ? 'new-password' : 'current-password';
  authMessage('');
  mark($('auth-form').email, '');
  mark($('auth-form').password, '');
  showPassword(false);
}
function authMessage(text, good = false) {
  $('auth-error').textContent = text;
  $('auth-error').classList.toggle('good', good);
}
function showPassword(show) {
  $('auth-form').password.type = show ? 'text' : 'password';
  $('password-show').textContent = show ? 'Hide' : 'Show';
  $('password-show').setAttribute('aria-pressed', show);
}
$('password-show').onclick = () => showPassword($('auth-form').password.type === 'password');

function showAuth() {
  $('app').hidden = true;
  $('auth').hidden = false;
  document.title = 'Melommy Wardrobe';
  $('local-note').hidden = isCloud;
}

$('auth-switch').onclick = () => setMode(mode === 'signup' ? 'login' : 'signup');

$('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  authMessage('');
  if (!allGood([form.email, emailProblem(form.email)], [form.password, passwordProblem(form.password)])) return;
  const signup = mode === 'signup';
  $('auth-submit').disabled = true;
  $('auth-submit').textContent = signup ? 'Creating your account…' : 'Logging in…';
  try {
    const args = [form.email.value.trim(), form.password.value];
    const result = signup ? await store.signUp(...args) : await store.signIn(...args);
    if (result.needsConfirmation) {
      setMode('login');
      authMessage('Almost done. Check your email for a confirmation link, then log in.', true);
      return;
    }
    await enter(result);
    form.reset();
    showPassword(false);
    if (signup) toast('Your account is ready. Add your first piece to begin.');
  } catch (err) {
    authMessage(explain(err));
  } finally {
    $('auth-submit').disabled = false;
    $('auth-submit').textContent = mode === 'signup' ? 'Create account' : 'Log in';
  }
};

$('sign-out').onclick = async () => {
  await flushSaves();
  await store.signOut();
  state.garments.forEach((g) => g.url && URL.revokeObjectURL(g.url));
  state = emptyState();
  setMode('login');
  showAuth();
  authMessage('You are logged out.', true);
};

function openProfile(open) {
  $('profile-menu').hidden = !open;
  $('profile-button').setAttribute('aria-expanded', open);
  if (open) $('profile-counts').textContent = `${count(state.garments.length, 'piece')} and ${count(state.outfits.length, 'saved outfit')}`;
}
$('profile-button').onclick = () => openProfile($('profile-menu').hidden);
document.addEventListener('pointerdown', ({ target }) => { if (!$('profile').contains(target)) openProfile(false); });
$('profile').addEventListener('focusout', ({ relatedTarget }) => {
  if (relatedTarget && !$('profile').contains(relatedTarget)) openProfile(false);
});
$('profile').addEventListener('keydown', ({ key }) => {
  if (key !== 'Escape' || $('profile-menu').hidden) return;
  openProfile(false);
  $('profile-button').focus();
});

async function enter(user) {
  const [garments, outfits, figure] = await Promise.all([
    store.listGarments(), store.listOutfits(), store.getFigure(),
  ]);
  state = { ...emptyState(), garments, outfits, figure: completeFigure(figure) };
  await prepareMannequin(state.figure);
  $('who').textContent = user.email;
  $('profile-button').textContent = user.email[0].toUpperCase();
  openProfile(false);
  $('save-form').reset();
  $('save-form').date.value = today();
  $('auth').hidden = true;
  $('app').hidden = false;
  showView();
  buildFigureControls();
  showTab('top');
  const planned = outfits.find((o) => o.worn_on === today());
  if (planned) wear(planned);
  else renderAll();
}

/* ---------- rendering ---------- */

// "Tucked" means the bottom is drawn over the top. It is saved with the outfit.
const inFront = (kind) => (kind === 'bottom') === Boolean(state.tucked);

function drawFigure() {
  const top = garmentById(state.worn.top);
  const bottom = garmentById(state.worn.bottom);
  if (!garmentById(state.worn[state.selected])) state.selected = null;
  const { selected } = state;
  $('resize').hidden = !selected;
  if (selected) $('resize-name').textContent = garmentById(state.worn[selected]).name;
  // Front and back only mean something when there are two pieces.
  for (const button of $('resize').querySelectorAll('[data-layer]')) {
    button.hidden = !(top && bottom);
    button.disabled = (button.dataset.layer === 'front') === inFront(selected);
  }
  const wearing = [top, bottom].filter(Boolean).map((g) => g.name).join(' with ');
  $('mirror').innerHTML = figureSvg({
    figure: state.figure, top, bottom,
    topFit: state.fit.top, bottomFit: state.fit.bottom, tucked: state.tucked, selected,
    label: esc(wearing ? `Figure wearing ${wearing}` : 'Figure with no clothes chosen yet'),
  });
  $('stage-hint').textContent = wearing
    ? selected ? 'Drag the pink dots to resize it, the round arrow to rotate it, or the piece itself to move it.' : 'Tap a piece to resize, rotate or move it.'
    : state.garments.length ? 'Pick a top and a bottom to try them on.' : 'Add a photo of a top or bottom to start.';
}

const editButtons = (g) => `
  <button type="button" class="remove rename" data-rename="${g.id}" aria-label="Rename ${esc(g.name)}">Rename</button>
  <button type="button" class="remove" data-remove="${g.id}" aria-label="Delete ${esc(g.name)}">Delete</button>`;

function drawRail(kind) {
  const items = state.garments.filter((g) => g.kind === kind);
  $(`rail-${kind}`).innerHTML = items.length
    ? items.map((g) => `
      <li>
        <button type="button" class="hanger" data-wear="${g.id}" aria-pressed="${state.worn[kind] === g.id}">
          ${g.url ? `<img src="${g.url}" alt="">` : '<span class="missing">Photo unavailable</span>'}
          <span>${esc(g.name)}</span>
        </button>
        <div class="edit">${editButtons(g)}</div>
      </li>`).join('')
    : `<li class="empty">No ${kind}s yet.</li>`;
}

// Tops and bottoms share one box, one tab each.
function showTab(kind) {
  for (const k of KINDS) {
    const on = k === kind;
    $(`tab-${k}`).setAttribute('aria-selected', on);
    $(`tab-${k}`).tabIndex = on ? 0 : -1;
    $(`tab-${k}-panel`).hidden = $(`add-${k}`).hidden = !on;
  }
}
for (const kind of KINDS) {
  $(`tab-${kind}`).onclick = () => showTab(kind);
  $(`tab-${kind}`).onkeydown = ({ key }) => {
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
    const other = kind === 'top' ? 'bottom' : 'top';
    showTab(other);
    $(`tab-${other}`).focus();
  };
}

const SCALE = [0.4, 2.5]; // smallest and largest a piece can be made
const FITS = [
  ['sx', 'Width', ...SCALE, 0.01], ['sy', 'Length', ...SCALE, 0.01],
  ['r', 'Rotate', -180, 180, 0.5],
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

const filters = { looks: 'all', closet: 'all' };
const isPlanned = (o) => o.worn_on >= today();
const arrow = '<svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg>';
const photoOf = (g) => (g.url ? `<img src="${g.url}" alt="">` : '<span class="missing">Photo unavailable</span>');
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function drawHistory() {
  const looks = state.outfits.filter((o) => filters.looks === 'all' || isPlanned(o) === (filters.looks === 'planned'));
  $('stat-outfits').textContent = state.outfits.length;
  $('stat-planned').textContent = state.outfits.filter((o) => o.worn_on > today()).length;
  if (!state.outfits.length) {
    $('history').innerHTML = `<li class="card first">
      <img src="${flatLayUrl}" alt="" width="900" height="672">
      <div><h3>Your first look goes here</h3>
      <p>Put a top and a bottom together in the Outfit Builder and save it. It will show up on this page.</p>
      <a class="go" href="#builder">Open Outfit Builder ${arrow}</a></div></li>`;
    return;
  }
  $('history').innerHTML = looks.map((o) => {
    const top = garmentById(o.top_id);
    const bottom = garmentById(o.bottom_id);
    const pieces = [top, bottom].filter(Boolean);
    const date = niceDate(o.worn_on);
    const what = `${o.name || 'Outfit'}, ${date}`;
    return `<li class="card">
      <div class="card-picture">${figureSvg({ figure: state.figure, top, bottom, topFit: o.top_fit, bottomFit: o.bottom_fit, tucked: o.tucked, label: '' })}</div>
      <div class="card-title">
        <div><h3>${esc(o.name || 'Outfit')}</h3><small>${count(pieces.length, 'piece')}, ${esc(date)}</small></div>
        <span class="badge ${isPlanned(o) ? '' : 'grey'}">${o.worn_on === today() ? 'Today' : isPlanned(o) ? 'Planned' : 'Worn'}</span>
      </div>
      <p>${esc(pieces.map((g) => g.name).join(' with ') || 'These clothes were deleted.')}</p>
      <div class="card-actions">
        <button type="button" class="go" data-outfit="${o.id}" aria-label="Load ${esc(what)} in Outfit Builder">Load in Outfit Builder ${arrow}</button>
        <button type="button" class="remove" data-forget="${o.id}" aria-label="Delete ${esc(what)}">Delete</button>
      </div>
    </li>`;
  }).join('') || `<li class="empty">No ${filters.looks} looks yet.</li>`;
}

function drawCloset() {
  const { garments } = state;
  const shown = garments.filter((g) => filters.closet === 'all' || g.kind === filters.closet);
  $('stat-pieces').textContent = garments.length;
  $('browse').textContent = garments.length ? `Browse ${count(garments.length, 'piece')}` : 'Browse closet';
  $('closet-list').innerHTML = shown.map((g) => `<li class="card">
      <div class="card-picture">${photoOf(g)}</div>
      <div class="card-title"><h3>${esc(g.name)}</h3><span class="badge ${g.kind === 'top' ? '' : 'grey'}">${g.kind === 'top' ? 'Top' : 'Bottom'}</span></div>
      <div class="card-actions">
        <button type="button" class="go" data-try="${g.id}" aria-label="Try on ${esc(g.name)}">Try it on ${arrow}</button>
        <div class="edit">${editButtons(g)}</div>
      </div>
    </li>`).join('') || `<li class="empty">
      <p>${filters.closet === 'all' ? 'Add a photo of a top or a bottom to start your closet.' : `No ${filters.closet}s yet.`}</p>
      <button type="button" class="primary" data-open-add>Add piece</button></li>`;
  $('recent').hidden = !garments.length;
  $('recent-list').innerHTML = garments.slice(0, 4).map((g) => `<li>
      ${photoOf(g)}
      <div><h3>${esc(g.name)}</h3><small>${g.kind === 'top' ? 'Top' : 'Bottom'}</small></div>
      <button type="button" class="chip soft" data-try="${g.id}" aria-label="Try on ${esc(g.name)}">Try it on</button>
    </li>`).join('');
}

for (const key of ['looks', 'closet']) {
  const group = $(key === 'looks' ? 'look-filters' : 'closet-filters');
  group.onclick = ({ target }) => {
    const value = target.dataset[key];
    if (!value) return;
    filters[key] = value;
    for (const chip of group.children) chip.setAttribute('aria-pressed', chip === target);
    if (key === 'looks') drawHistory(); else drawCloset();
  };
}

const NOTES = [
  'Keep one piece plain when the other has a pattern.',
  'A roomy top looks neater over a slim bottom, and the other way round.',
  'Tuck the top in to make your legs look longer.',
  'Pink and teal go together, whatever the season.',
  'Stuck? Pick the bottom first, then find a top for it.',
  'Plan tomorrow’s outfit tonight and sleep a little longer.',
  'Wear the piece you have been saving. Today is a good day for it.',
];
$('style-note').textContent = NOTES[new Date().getDay()];
function drawClothes() {
  drawFigure();
  KINDS.forEach(drawRail);
  drawCloset();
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
    const { fit: kind, key } = target.dataset;
    const patch = { [key]: Number(target.value) };
    changeFit(kind, key === 'sx' || key === 'sy' ? resized(kind, state.fit[kind], patch) : patch);
    // Resizing a rotated piece also moves it, so keep the other sliders right.
    for (const input of $('fit-controls').querySelectorAll(`[data-fit="${kind}"]`)) {
      if (input !== target) input.value = state.fit[kind][input.dataset.key];
    }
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

// Pieces turn around their middle but grow from their top edge. On a rotated
// piece, a new length has to come with a small move to keep that edge in place.
function resized(kind, from, size) {
  if (!from.r) return size;
  const height = (fit) => garmentRect(kind, garmentById(state.worn[kind]).metrics, state.figure, fit).h;
  const grow = (height({ ...from, ...size }) - height(from)) / 2;
  const angle = from.r * Math.PI / 180;
  return {
    ...size,
    dx: inRange(from.dx - grow * Math.sin(angle), [-60, 60]),
    dy: inRange(from.dy - grow * (1 - Math.cos(angle)), [-90, 90]),
  };
}

// Keeps an angle between -180 and 180, in half degrees.
const angleOf = (degrees) => Math.round((degrees - 360 * Math.round(degrees / 360)) * 2) / 2;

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
  const from = { ...state.fit[kind] };
  const rect = garmentRect(kind, garmentById(state.worn[kind]).metrics, state.figure, from);
  const { a: zoom, e: left, f: top } = $('mirror').firstElementChild.getScreenCTM();
  const scale = 1 / zoom; // drawing units per screen pixel
  // Pieces turn around their middle, and grow from the middle of their top edge.
  const angle = from.r * Math.PI / 180;
  const middle = {
    x: left + (200 + from.dx) / scale,
    y: top + (rect.y + rect.h / 2) / scale,
  };
  const half = rect.h / 2 / scale;
  const pin = { x: middle.x + half * Math.sin(angle), y: middle.y - half * Math.cos(angle) };
  // Where the pointer is from the pin, along the piece's own width and length.
  const along = ({ clientX, clientY }) => {
    const x = clientX - pin.x, y = clientY - pin.y;
    return { x: x * Math.cos(angle) + y * Math.sin(angle), y: y * Math.cos(angle) - x * Math.sin(angle) };
  };
  const bearing = ({ clientX, clientY }) => Math.atan2(clientY - middle.y, clientX - middle.x) * 180 / Math.PI;
  drag = { kind, handle, scale, from, along, start: along(e), bearing, startBearing: bearing(e), x: e.clientX, y: e.clientY };
  $('mirror').setPointerCapture(e.pointerId);
  select(kind);
};
$('mirror').onpointermove = (e) => {
  if (!drag) return;
  const { kind, handle, scale, from, start } = drag;
  const now = drag.along(e);
  const ratio = (to, was) => Math.max(0, to) / Math.max(1, was);
  if (handle === 'rotate') {
    changeFit(kind, { r: angleOf(from.r + drag.bearing(e) - drag.startBearing) });
  } else if (handle?.startsWith('width')) {
    const side = Math.sign(start.x) || 1;
    changeFit(kind, { sx: inRange(from.sx * ratio(now.x * side, start.x * side), SCALE) });
  } else if (handle === 'length') {
    changeFit(kind, resized(kind, from, { sy: inRange(from.sy * ratio(now.y, start.y), SCALE) }));
  } else if (handle) {
    const far = ({ x, y }) => Math.hypot(x, y);
    changeFit(kind, resized(kind, from, scaledFit(from, far(now) / Math.max(1, far(start)))));
  } else {
    const move = (was, by, limit) => Math.round(Math.max(-limit, Math.min(limit, was + by * scale)));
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
  if (target.dataset.layer) {
    state.tucked = (kind === 'bottom') === (target.dataset.layer === 'front');
    drawFigure();
    drawFitControls();
    // The button just used is now off, so the keyboard moves to the other one.
    return $('resize').querySelector('[data-layer]:enabled').focus();
  }
  const fit = state.fit[kind];
  if (target.dataset.scale) changeFit(kind, resized(kind, fit, scaledFit(fit, Number(target.dataset.scale))));
  else if (target.dataset.turn) changeFit(kind, { r: angleOf(fit.r + Number(target.dataset.turn)) });
  else if (target.id === 'resize-reset') changeFit(kind, DEFAULT_FIT);
  else return;
  drawFitControls();
};

$('app').addEventListener('click', async ({ target }) => {
  if (target.closest('[data-open-add]')) return $('add-dialog').showModal();
  const tryId = target.closest('[data-try]')?.dataset.try;
  if (tryId) {
    const garment = garmentById(tryId);
    putOn(garment.kind, garment);
    state.selected = garment.kind;
    showTab(garment.kind);
    drawClothes();
    return go('builder');
  }
  const wearId = target.closest('[data-wear]')?.dataset.wear;
  if (wearId) {
    const garment = garmentById(wearId);
    putOn(garment.kind, state.worn[garment.kind] === wearId ? null : garment);
    state.selected = state.worn[garment.kind] ? garment.kind : null;
    drawClothes();
    document.querySelector(`[data-wear="${wearId}"]`)?.focus();
    return;
  }
  const renameId = target.closest('[data-rename]')?.dataset.rename;
  if (renameId) return openRename(garmentById(renameId));
  const button = target.closest('[data-remove]');
  if (!button) return;
  const garment = garmentById(button.dataset.remove);
  const uses = state.outfits.filter((o) => o.top_id === garment.id || o.bottom_id === garment.id).length;
  const note = uses ? ` It will also disappear from ${count(uses, 'saved outfit')}.` : '';
  if (!await ask(`Delete “${garment.name}”?`, `You cannot undo this.${note}`)) return;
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
    toast(`“${garment.name}” was deleted.`);
  });
});

/* ---------- renaming a piece ---------- */

let renaming = null;
function openRename(garment) {
  renaming = garment;
  const input = $('rename-name');
  $('rename-title').textContent = garment.kind === 'top' ? 'Rename top' : 'Rename bottom';
  input.value = garment.name;
  mark(input, '');
  countLetters();
  $('rename-dialog').showModal();
  input.select();
}
const countLetters = () => { $('rename-hint').textContent = `${$('rename-name').value.length} of 60 characters`; };
$('rename-name').oninput = countLetters;
$('rename-cancel').onclick = () => $('rename-dialog').close();
$('rename-form').onsubmit = async (e) => {
  e.preventDefault();
  const input = $('rename-name'), garment = renaming;
  if ($('rename-save').disabled || !allGood([input, nameProblem(input)])) return;
  const name = input.value.trim().replace(/\s+/g, ' ');
  if (name === garment.name) return $('rename-dialog').close();
  $('rename-save').disabled = true;
  try {
    await store.renameGarment(garment.id, name);
    garment.name = name;
    renderAll();
    $('rename-dialog').close();
    document.querySelector(`.view:not([hidden]) [data-rename="${garment.id}"]`)?.focus();
    toast(`Renamed to “${name}”.`);
  } catch (err) {
    mark(input, `The name was not saved. ${explain(err)}`);
  } finally {
    $('rename-save').disabled = false;
  }
};

/* ---------- outfits ---------- */

$('save-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const { worn, fit, tucked } = state;
  if (!worn.top && !worn.bottom) {
    return toast(state.garments.length ? 'Put on a top or a bottom first, then save.' : 'Add a top or a bottom first, then save.', true);
  }
  if (!allGood([form.date, dateProblem(form.date)])) return;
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
    toast(`Outfit saved for ${niceDate(saved.worn_on).replace('Today', 'today')}. Find it in your lookbook on Home.`);
  }, 'Saving…');
};

$('history').onclick = async ({ target }) => {
  const id = target.closest('[data-outfit]')?.dataset.outfit;
  if (id) {
    wear(state.outfits.find((o) => o.id === id));
    go('builder');
    return;
  }
  const button = target.closest('[data-forget]');
  if (!button || !await ask('Delete this outfit?', 'It will leave your lookbook. Your clothes stay in your closet.')) return;
  await attempt(button, 'It was not deleted.', async () => {
    await store.deleteOutfit(button.dataset.forget);
    state.outfits = state.outfits.filter((o) => o.id !== button.dataset.forget);
    drawHistory();
    toast('The outfit was deleted.');
  });
};

/* ---------- the figure ---------- */

const inFeet = (cm) => { const inches = Math.round(cm / 2.54); return `${Math.floor(inches / 12)}′${inches % 12}″`; };
const UNITS = {
  height: (cm) => `${cm} cm (${inFeet(cm)})`,
  weight: (kg) => `${kg} kg (${Math.round(kg * 2.2046)} lb)`,
};

// The fit and mannequin settings take the place of the clothes, so the
// mannequin stays in view while it changes. `name` is 'fit', 'figure' or null.
let panel = null;
function showPanel(name) {
  panel = name;
  $('clothes-panel').hidden = Boolean(name);
  for (const button of document.querySelectorAll('[data-panel]')) {
    const open = button.dataset.panel === name;
    button.setAttribute('aria-expanded', open);
    $(`${button.dataset.panel}-panel`).hidden = !open;
  }
}
for (const button of document.querySelectorAll('[data-panel]')) {
  button.onclick = () => {
    const name = button.dataset.panel;
    showPanel(panel === name ? null : name);
    if (!panel) return;
    $(`${name}-title`).focus({ preventScroll: true });
    if (matchMedia('(max-width: 760px)').matches) $(`${name}-panel`).scrollIntoView();
  };
}
for (const done of document.querySelectorAll('[data-panel-done]')) {
  done.onclick = () => {
    const button = document.querySelector(`[data-panel=${panel}]`);
    showPanel(null);
    button.focus({ preventScroll: true });
  };
}

function buildFigureControls() {
  const f = state.figure;
  const swatches = (key, colors, label) => `
    <fieldset class="swatches"><legend>${label}</legend>
      ${colors.map((c, i) => `<label style="--c:${c}"><input type="radio" name="${key}" value="${c}" aria-label="${label} ${i + 1}" ${f[key] === c ? 'checked' : ''}></label>`).join('')}
      <label class="custom">Other<input type="color" name="${key}" value="${esc(f[key])}" aria-label="${label}, any color"></label>
    </fieldset>`;
  const choices = (key, options, label) => `
    <fieldset class="chips"><legend>${label}</legend>
      ${Object.entries(options).map(([value, o]) => `<label><input type="radio" name="${key}" value="${value}" ${f[key] === value ? 'checked' : ''}><span>${o.name ?? o}</span></label>`).join('')}
    </fieldset>`;
  const measure = (key, label, min, max) =>
    slider(`name="${key}"`, `${label} <output id="${key}-value">${UNITS[key](f[key])}</output>`, min, max, 1, f[key]);
  const check = (key, label) =>
    `<label class="check"><input type="checkbox" name="${key}" ${f[key] ? 'checked' : ''}> ${label}</label>`;
  $('figure-controls').innerHTML = `
    <section>
      ${choices('pose', POSES, '<h3>Pose</h3>')}
      ${check('flip', 'Face the other way')}
      <p class="hint">Clothes keep their own shape, so sleeves do not follow the arms. Long sleeves cover them.</p>
    </section>
    <section><h3>Body</h3>
      ${measure('height', 'Height', 145, 195)}
      ${measure('weight', 'Weight', 35, 150)}
      ${choices('type', BODY_TYPES, 'Body type')}
      ${check('flat', 'Flat chest')}
      ${swatches('tone', TONES, 'Skin tone')}
    </section>
    <section><h3>Hair</h3>
      ${choices('hair', HAIR, 'Style')}
      ${swatches('hairColor', HAIR_COLORS, 'Hair color')}
    </section>
    <section><h3>Face</h3>
      ${f.face ? '<p class="hint">Remove your photo to use a drawn face.</p>' : `
        ${choices('style', FACES, 'Drawn face')}
        ${choices('beard', BEARDS, 'Facial hair')}
        ${swatches('eyes', EYE_COLORS, 'Eye color')}`}
      <div class="face">
        <label class="button">${f.face ? 'Change face photo' : 'Use my face photo'}<input class="file" type="file" accept="image/*" id="face-file"></label>
        ${f.face ? `<button type="button" class="link" id="face-remove">Remove photo</button>
          ${slider('name="faceZoom"', 'Face size', 0.8, 4, 0.05, f.faceZoom)}
          ${slider('name="faceX"', 'Face left or right', -90, 90, 1, f.faceX)}
          ${slider('name="faceY"', 'Face up or down', -90, 90, 1, f.faceY)}` : ''}
      </div>
    </section>`;
}

// Redraws once the mannequin is ready. While one is being drawn, only the
// newest change waits, so dragging a slider does not build up a queue.
let redrawing = false, redrawAgain = false;
async function redrawFigure() {
  redrawAgain = true;
  if (redrawing) return;
  redrawing = true;
  try {
    while (redrawAgain) {
      redrawAgain = false;
      await prepareMannequin(state.figure);
      drawFigure();
    }
  } catch (err) {
    toast(`The mannequin was not updated. ${explain(err)}`, true);
  } finally {
    redrawing = false;
  }
}

function changeFigure(patch) {
  state.figure = { ...state.figure, ...patch };
  redrawFigure();
  const figure = state.figure;
  saveSoon('figure', async () => {
    await store.saveFigure(figure);
    await prepareMannequin(figure);
    drawHistory();
  });
}

$('figure-controls').oninput = ({ target }) => {
  const { name, type, value, checked } = target;
  if (!name) return;
  changeFigure({ [name]: type === 'range' ? Number(value) : type === 'checkbox' ? checked : value });
  if (UNITS[name]) $(`${name}-value`).textContent = UNITS[name](Number(value));
  if (type === 'color') {
    for (const radio of $('figure-controls').querySelectorAll(`[type=radio][name="${name}"]`)) radio.checked = radio.value === value;
  }
};
$('figure-controls').onchange = async ({ target }) => {
  if (target.id !== 'face-file' || !target.files[0]) return;
  await attempt(null, 'The photo was not added.', async () => {
    checkPhoto(target.files[0]);
    changeFigure({ face: await facePhoto(target.files[0]), faceZoom: 1, faceX: 0, faceY: 0 });
    buildFigureControls();
    toast('Your face photo was added.');
  });
};
$('figure-controls').onclick = ({ target }) => {
  if (target.id !== 'face-remove') return;
  changeFigure({ face: null });
  buildFigureControls();
  toast('Your face photo was removed.');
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
  const loading = cut.mode === 'worn' && Boolean(cut.looking);
  $('cut-loading').hidden = !loading;
  $('cut-photo').setAttribute('aria-busy', loading);
}

// Looks for a person. `chosen` is true when the person picked "Someone wearing them".
async function detect(chosen) {
  const mine = cut;
  mine.chosen ||= chosen;
  if (mine.looking) return; // already on it
  mine.looking = true;
  drawCut();
  const stillHere = () => cut === mine;
  $('cut-status').textContent = 'Looking for the clothes. The first time takes longer while the detector downloads (about 30 MB).';
  try {
    const clothes = await findClothes(mine.photo, mine.kind);
    mine.looking = false;
    if (!stillHere()) return;
    mine.clothes = clothes;
    const word = mine.kind === 'top' ? 'top' : 'bottom';
    if (!mine.touched && clothes.hasPerson && clothes.hasGarment) cutMode('worn');
    $('cut-status').textContent = mine.mode === 'worn' && !clothes.hasGarment
      ? `No ${word} was found on a person in this photo. Try a clearer photo.` : '';
  } catch {
    mine.looking = false;
    if (!stillHere()) return;
    if (mine.mode === 'worn') cutMode('flat');
    $('cut-status').textContent = mine.chosen || !mine.touched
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
    $('add-dialog').close();
    if (!file) return;
    await attempt(null, 'The photo was not added.', async () => {
      checkPhoto(file);
      cut = { kind, photo: await loadPhoto(file), taps: [] };
      $('cut-title').textContent = `Add ${kind}`;
      $('cut-loading-text').textContent = `Finding the ${kind}…`;
      cutMode('flat');
      $('cut-name').value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 60);
      $('cut-error').textContent = '';
      mark($('cut-name'), '');
      drawCut();
      $('cut-dialog').showModal();
      detect(false);
    });
  };
});
$('add-cancel').onclick = () => $('add-dialog').close();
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
  if (!allGood([$('cut-name'), nameProblem($('cut-name'))])) return;
  $('cut-save').disabled = true;
  $('cut-save').textContent = 'Adding…';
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
    showTab(kind);
    drawClothes();
    $('cut-dialog').close();
    go('builder');
    toast(`“${garment.name}” was added to your ${kind}s.`);
  } catch (err) {
    $('cut-error').textContent = explain(err);
  } finally {
    $('cut-save').textContent = 'Add to wardrobe';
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
  authMessage(`Your wardrobe could not be loaded. Reload the page to try again. ${explain(err)}`);
}
introDone();
