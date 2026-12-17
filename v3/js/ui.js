/* Small shared building blocks for every screen: icons, text helpers, header, toast, actions. */

export const $ = s => document.querySelector(s);
export const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* numbers keep left-to-right order inside Hebrew text */
export const N = v => `<span class="nums">${esc(v)}</span>`;
export const fmt = n => Number(n).toLocaleString('en');

const I = {
  star: '<path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  book: '<path d="M4 5.5C6.5 4 9.5 4 12 5.5v14C9.5 18 6.5 18 4 19.5z"/><path d="M20 5.5C17.5 4 14.5 4 12 5.5v14c2.5-1.5 5.5-1.5 8 0z"/>',
  up: '<path d="M5 4h14M12 20V8M7 13l5-5 5 5"/>',
  down: '<path d="M5 20h14M12 4v12M7 11l5 5 5-5"/>',
  legs: '<path d="M9 3c0 6-2 9-2 18M15 3c0 6 2 9 2 18M7 21h3M14 21h3"/>',
  body: '<circle cx="12" cy="4.5" r="2"/><path d="M5 9h14M12 9v6M12 15l-4 6M12 15l4 6"/>',
  dots: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  gym: '<path d="M4 10 12 4l8 6v10H4z"/><path d="M8 15h8M9 13v4M15 13v4"/>',
  machine: '<path d="M7 3v18M7 5h4M7 9h6M7 13h4M17 8v13M14 21h6"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  video: '<rect x="2.5" y="4.5" width="19" height="15" rx="3.5"/><path d="M10 9v6l5-3z" fill="currentColor"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  barcode: '<path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/>',
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  ruler: '<path d="M4 16 16 4l4 4L8 20z"/><path d="M8 12l2 2M11 9l2 2M14 6l2 2"/>',
  scale: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9.5a4 4 0 0 1 6 0M12 9.5l1.5-1.5"/>',
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  dumb: '<path d="M3 9v6M6 7v10M18 7v10M21 9v6M6 12h12"/>',
  chart: '<path d="M4 19h16M6 15l4-4 3 3 5-6"/><path d="M15 8h3v3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="m9 6 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  mic: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  next: '<path d="m15 6-6 6 6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
  bowl: '<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0Z"/><path d="M8 11c0-3 1.5-5 4-6"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z"/>',
  cup: '<path d="M7 8h10l-1.2 12H8.2z"/><path d="M6 8h12M12 8l2-5"/>'
};
export const ic = k => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${I[k] || ''}</svg>`;

export const header = (small, big, right = '') =>
  `<div class="hd"><div style="flex:1"><small>${small}</small><strong>${big}</strong></div>${right}</div>`;

/* a header with a back button on the right (where a back button sits in Hebrew) */
export const headerBack = (small, big, action, value = '', right = '') =>
  `<div class="hd"><button class="ib" type="button" data-a="${action}" data-v="${value}" aria-label="חזרה">${ic('back')}</button><div style="flex:1"><small>${small}</small><strong>${big}</strong></div>${right}</div>`;

export const stepper = (value, action, step) =>
  `<div class="stp"><button type="button" data-a="${action}" data-v="${-step}" aria-label="פחות">−</button><b class="nums">${value}</b><button type="button" data-a="${action}" data-v="${step}" aria-label="יותר">+</button></div>`;

/* ---------- toast (with an optional button, e.g. "החזר") ---------- */
let toastTimer = null;
export function toast(text, button) {
  document.querySelector('.toast2')?.remove();
  const el = document.createElement('div');
  el.className = 'toast2';
  el.innerHTML = ic('check') + `<span style="flex:1">${esc(text)}</span>` +
    (button ? `<button type="button" class="chip" data-a="${button.action}" data-v="${esc(button.value ?? '')}">${esc(button.label)}</button>` : '');
  $('#app').appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), button ? 4000 : 1800);
}
export const hideToast = () => document.querySelector('.toast2')?.remove();

/* ---------- actions: buttons say data-a="name" data-v="value" ---------- */
const actions = {};
export const addActions = obj => {
  for (const k of Object.keys(obj)) {
    if (actions[k]) throw new Error('action name used twice: ' + k);
    actions[k] = obj[k];
  }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b || !actions[b.dataset.a]) return;
  actions[b.dataset.a](b.dataset.v, b, e);
});
