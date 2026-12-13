/* The exercise figure player: a figure doing the exercise, the working muscle in red,
   side / other view, variants (bar, dumbbells…), and the common mistakes shown in motion. */
import { PAT, EXMAP, setGlow } from './figures-lib.js';
import { session } from '../state.js';
import { esc, ic, addActions } from '../ui.js';

export const hasFigure = name => !!EXMAP[name];

const F = { cur: 0, vi: 0, view: 0, bad: -1, play: true, T: 0, last: 0, t0: 0, name: '', back: null };
let raf = 0;

const pattern = () => PAT[F.cur];
const variant = () => { const vs = pattern().variants || []; return vs.length ? vs[Math.min(F.vi, vs.length - 1)].V : null; };

/* the drawing area that fits the whole movement (measured once per pattern, view and variant) */
const boxes = {};
function boundsOf(svg) {
  let b = null;
  for (const el of svg.children) {
    const t = el.tagName;
    if (t === 'text' || (t === 'rect' && +el.getAttribute('width') >= 900) || (t === 'line' && el.getAttribute('stroke') === '#3A4652')) continue;
    let r; try { r = el.getBBox(); } catch (_) { continue; }
    if (!r || (!r.width && !r.height)) continue;
    b = b ? { x0: Math.min(b.x0, r.x), y0: Math.min(b.y0, r.y), x1: Math.max(b.x1, r.x + r.width), y1: Math.max(b.y1, r.y + r.height) } : { x0: r.x, y0: r.y, x1: r.x + r.width, y1: r.y + r.height };
  }
  return b;
}
function fitBox() {
  const x = pattern(), k = `${x.id}_${F.view}_${F.vi}`;
  if (boxes[k]) return boxes[k];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.style.cssText = 'position:absolute;left:-9999px;width:380px;height:270px';
  document.body.appendChild(svg);
  let u = null;
  const nb = (x.bad[F.view] || []).length;
  for (let bd = -1; bd < nb; bd++) for (const e of [0, .35, .7, 1]) {
    svg.innerHTML = x.views[F.view](e, bd, variant());
    const b = boundsOf(svg);
    if (b) u = u ? { x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) } : b;
  }
  svg.remove();
  if (!u) return { x: 0, y: 0, w: 380, h: 270 };
  const AR = 380 / 270, w0 = u.x1 - u.x0 + 34, h0 = u.y1 - u.y0 + 66;
  const w = Math.max(w0, h0 * AR), h = w / AR, cx = (u.x0 + u.x1) / 2, top = u.y0 - 42;
  return boxes[k] = { x: cx - w / 2, y: top - Math.max(0, (h - h0) / 2), w, h };
}

/* one repetition: down (0–42%), hold, up (52–92%), rest */
const ease = t => t * t * (3 - 2 * t);
const depth = T => T < .42 ? ease(T / .42) : T < .52 ? 1 : T < .92 ? 1 - ease((T - .52) / .40) : 0;

function draw() {
  const svg = document.getElementById('fgSvg');
  if (!svg) return;
  const x = pattern(), d = x.loop ? F.T : depth(F.T), moving = F.T >= .52 && F.T < .92;
  setGlow((moving ? .95 : .4) * (.82 + .18 * Math.sin((performance.now() - F.t0) / 200)));
  const vb = fitBox();
  svg.innerHTML = x.views[F.view](d, F.bad, variant());
  svg.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`);
  svg.querySelectorAll('text[data-cap]').forEach(t => { t.setAttribute('x', (vb.x + vb.w / 2).toFixed(1)); t.setAttribute('y', (vb.y + 22).toFixed(1)); });
  svg.querySelectorAll('rect').forEach(r => {
    if (+r.getAttribute('width') >= 900) { r.setAttribute('x', vb.x - 300); r.setAttribute('width', vb.w + 600); if (+r.getAttribute('height') >= 900) { r.setAttribute('y', vb.y - 300); r.setAttribute('height', vb.h + 600); } }
  });
  const ph = document.getElementById('fgPhase');
  if (ph) ph.textContent = x.loop ? x.ph[0] : F.T < .42 ? x.ph[0] : F.T < .52 ? x.ph[1] : F.T < .92 ? x.ph[2] : x.ph[3];
}

function frame(now) {
  if (session.sheet !== figureSheet) { raf = 0; return; }
  const dt = Math.min(.1, (now - F.last) / 1000);
  F.last = now;
  if (F.play) F.T = (F.T + dt / (pattern().period || 5.2)) % 1;
  try { draw(); } catch (_) {}
  raf = requestAnimationFrame(frame);
}

/* back: [action, value] to return to where the figure was opened from */
export function openFigure(name, back) {
  const m = EXMAP[name];
  if (!m) return false;
  const i = PAT.findIndex(x => x.id === m[0]);
  if (i < 0) return false;
  Object.assign(F, { cur: i, vi: m[1] | 0, view: 0, bad: -1, play: true, T: 0, name, back: back || null });
  session.sheet = figureSheet;
  session.render();
  F.last = F.t0 = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
  return true;
}

function figureSheet() {
  const x = pattern(), vs = x.variants || [], bl = x.bad[F.view] || [];
  if (F.bad >= bl.length) F.bad = -1;
  const showBad = F.bad >= 0;
  return {
    back: F.back,
    title: esc(F.name),
    body: `<div class="lbl" style="color:#ff8a80;margin-top:-6px">שריר עובד: ${esc(x.m)}</div>
    ${vs.length > 1 ? `<div class="seg">${vs.map((v, i) => `<button type="button" class="${i === F.vi ? 'on' : ''}" data-a="fgVar" data-v="${i}">${esc(v.n)}</button>`).join('')}</div>` : ''}
    ${x.views[1] ? `<div class="seg">${x.v.map((t, i) => `<button type="button" class="${i === F.view ? 'on' : ''}" data-a="fgView" data-v="${i}">${esc(t)}</button>`).join('')}</div>` : ''}
    <svg id="fgSvg" class="fig-svg ${showBad ? 'bad' : 'good'}" viewBox="0 0 380 270" role="img" aria-label="הדגמה של ${esc(F.name)}"></svg>
    <div id="fgPhase" class="fig-phase"></div>
    ${bl.length ? `<div class="seg"><button type="button" class="${showBad ? '' : 'on'}" data-a="fgMode" data-v="good">${ic('check')} ככה עושים</button><button type="button" class="${showBad ? 'on' : ''}" data-a="fgMode" data-v="bad">טעויות נפוצות</button></div>` : ''}
    ${showBad ? `<div class="chips">${bl.map((b, i) => `<button type="button" class="chip${i === F.bad ? ' on' : ''}" data-a="fgBad" data-v="${i}">${esc(b.t)}</button>`).join('')}</div>
      <div class="fig-note bad"><b>איך מתקנים:</b> ${esc(bl[F.bad].fix)}</div>`
    : `<ul class="fig-cues">${x.good.map(c => `<li>${esc(c)}</li>`).join('')}</ul><div class="fig-note">האדום מראה איזה שריר עובד עכשיו.</div>`}`,
    foot: `<button type="button" class="btn" data-a="fgPlay">${F.play ? 'עצור' : '▶ הפעל'}</button>`
  };
}

const redraw = () => { session.render(); requestAnimationFrame(draw); };
addActions({
  fgVar: v => { F.vi = +v; F.bad = -1; redraw(); },
  fgView: v => { F.view = +v; F.bad = -1; redraw(); },
  fgMode: v => { F.bad = v === 'bad' ? 0 : -1; redraw(); },
  fgBad: v => { F.bad = +v; redraw(); },
  fgPlay: () => { F.play = !F.play; redraw(); }
});
