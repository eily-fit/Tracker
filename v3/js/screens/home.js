/* Home: the calorie ring on top, "מה אכלת?" and today's meals. Food logging arrives in stage 2. */
import { S } from '../state.js';
import { header, ic, esc, N, fmt } from '../ui.js';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MEALS = [['בוקר', '#f6b54a'], ['צהריים', '#9d8cff'], ['ערב', '#5fd0ff'], ['ביניים', '#ff7ab6']];
const C = 2 * Math.PI * 50;

const ring = (eat, goal) => `<div class="ring" style="width:100px;height:100px"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6c5cff"/><stop offset="1" stop-color="#ff7ab6"/></linearGradient></defs><circle cx="60" cy="60" r="50" fill="none" stroke="#262133" stroke-width="12"/>${eat > 0 ? `<circle cx="60" cy="60" r="50" fill="none" stroke="url(#rg)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * Math.min(eat / goal, 1)).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><div class="in"><b class="nums" style="font-size:22px">${fmt(Math.max(goal - eat, 0))}</b><span>${eat > goal ? 'עברת' : 'נשארו'}</span></div></div>`;
const mini = (v, g, color) => `<div class="ring" style="width:54px;height:54px;margin:0 auto 3px"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="none" stroke="#262133" stroke-width="13"/>${v > 0 ? `<circle cx="60" cy="60" r="50" fill="none" stroke="${color}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${(C * Math.min(v / g, 1)).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><div class="in"><b class="nums" style="font-size:13px">${v}</b></div></div>`;

export function homeScreen() {
  const d = new Date(), eat = 0;
  return `${header(`יום ${DAYS[d.getDay()]}, ${N(d.getDate() + '.' + (d.getMonth() + 1))}`, S.name ? 'בוקר טוב, ' + esc(S.name) : 'בוקר טוב')}
  <div class="hero"><div style="display:flex;align-items:center;gap:14px">${ring(eat, S.goal)}<div><div class="lbl" style="color:#c9c1e6">אכלת היום</div><div class="nums" style="font-size:28px;font-weight:800;line-height:1.1">${fmt(eat)}</div><div class="lbl" style="color:#c9c1e6">מתוך ${N(fmt(S.goal))}</div></div></div>
  <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:12px;text-align:center;font-size:12px;color:#c9c1e6">${[['חלבון', 0, S.protein, '#9d8cff'], ['פחמימות', 0, 360, '#ff7ab6'], ['שומן', 0, 85, '#5fd0ff']].map(m => `<div>${mini(m[1], m[2], m[3])}${m[0]}</div>`).join('')}</div>
  <div class="ask" style="margin-top:14px;opacity:.55"><span>מה אכלת?</span><span class="sm">${ic('mic')}</span></div></div>
  ${MEALS.map(([m, c]) => `<div class="mealr"><span class="dot" style="background:${c}22;color:${c}">${ic('plus')}</span><b style="flex:1">${m}</b></div>`).join('')}
  <div class="soon">הוספת אוכל מגיעה בשלב הבא.</div>`;
}
