/* Small shared building blocks for every screen: icons, text helpers, header, toast, actions. */

export const $ = s => document.querySelector(s);
export const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* numbers keep left-to-right order inside Hebrew text */
export const N = v => `<span class="nums">${esc(v)}</span>`;
export const fmt = n => Number(n).toLocaleString('en');

const I = {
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
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>'
};
export const ic = k => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${I[k] || ''}</svg>`;

export const header = (small, big, right = '') =>
  `<div class="hd"><div style="flex:1"><small>${small}</small><strong>${big}</strong></div>${right}</div>`;

export const stepper = (value, action, step) =>
  `<div class="stp"><button type="button" data-a="${action}" data-v="${-step}" aria-label="פחות">−</button><b class="nums">${value}</b><button type="button" data-a="${action}" data-v="${step}" aria-label="יותר">+</button></div>`;

/* ---------- toast ---------- */
let toastTimer = null;
export function toast(text) {
  document.querySelector('.toast2')?.remove();
  const el = document.createElement('div');
  el.className = 'toast2';
  el.innerHTML = ic('check') + esc(text);
  $('#app').appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 1800);
}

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
