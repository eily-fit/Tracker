/* Home: the calorie ring on top, "מה אכלת?" and the day's meals. */
import { S, session, MEALS, openDay, isoOf, todayIso } from '../state.js';
import { loadDay } from '../cloud.js';
import { kcalOf, macroOf, labelOf } from '../food.js';
import { header, ic, esc, N, fmt, addActions } from '../ui.js';
import { openAdd, openEdit, removeItem, openVoice } from './addfood.js';
import { serverOn } from '../server.js';
import { openCheckin } from './progress.js';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const LOOK = { 'בוקר': ['sun', '#f5b14a'], 'צהריים': ['bowl', '#9d8cff'], 'ערב': ['moon', '#5fd0ff'], 'ביניים': ['cup', '#ff7ab6'] };
const C = 2 * Math.PI * 50;

const ring = (eat, goal) => `<div class="ring" style="width:100px;height:100px"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6c5cff"/><stop offset="1" stop-color="#ff7ab6"/></linearGradient></defs><circle cx="60" cy="60" r="50" fill="none" stroke="#262133" stroke-width="12"/>${eat > 0 ? `<circle cx="60" cy="60" r="50" fill="none" stroke="url(#rg)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * Math.min(eat / goal, 1)).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><div class="in"><b class="nums" style="font-size:22px">${fmt(Math.abs(goal - eat))}</b><span>${eat > goal ? 'עברת' : 'נשארו'}</span></div></div>`;
const mini = (v, g, color) => `<div class="ring" style="width:54px;height:54px;margin:0 auto 3px"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="none" stroke="#262133" stroke-width="13"/>${v > 0 ? `<circle cx="60" cy="60" r="50" fill="none" stroke="${color}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${(C * Math.min(v / g, 1)).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><div class="in"><b class="nums" style="font-size:13px">${v}</b></div></div>`;

/* carbs and fat targets follow the calories: protein as set, fat 25% of calories, carbs the rest */
const targets = () => {
  const fat = Math.round(S.goal * 0.25 / 9);
  return { p: S.protein, f: fat, c: Math.max(0, Math.round((S.goal - S.protein * 4 - fat * 9) / 4)) };
};

function dayTitle(iso) {
  const d = new Date(iso + 'T12:00:00'), t = todayIso();
  const y = isoOf(new Date(Date.now() - 864e5));
  const when = iso === t ? 'היום' : iso === y ? 'אתמול' : `יום ${DAYS[d.getDay()]}`;
  return `${when}, ${N(d.getDate() + '.' + (d.getMonth() + 1))}`;
}

/* the weekly check-in reminder: on the chosen day, and if missed, also the day after. Then it stops. */
function checkinDue() {
  const t = todayIso(), dow = new Date(t + 'T12:00:00').getDay(), ci = S.ciDay || 0;
  if (dow === ci) return S.lastCheckin !== t;
  if (dow === (ci + 1) % 7) return !S.lastCheckin || S.lastCheckin < isoOf(new Date(new Date(t + 'T12:00:00').getTime() - 864e5));
  return false;
}

/* the switch at the top: one day, or the whole week */
const modeSeg = () => `<div class="seg" style="margin:-4px 0 12px">${[['day', 'יום'], ['week', 'שבוע']].map(([k, t]) => `<button type="button" class="${(session.homeMode || 'day') === k ? 'on' : ''}" data-a="homeMode" data-v="${k}">${t}</button>`).join('')}</div>`;

export function homeScreen() {
  return (session.homeMode === 'week' ? weekScreen : dayScreen)();
}

/* ---------- the week: Sunday to Saturday, each day with its calories and protein ---------- */
const sundayOf = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - d.getDay()); return isoOf(d); };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); };
const W = session.week = session.week || { start: null, days: {}, loading: false };
const sumOf = meals => {
  const all = MEALS.flatMap(m => (meals && meals[m]) || []);
  return { k: all.reduce((a, x) => a + kcalOf(x), 0), p: Math.round(all.reduce((a, x) => a + macroOf(x, 'p'), 0)), n: all.length };
};
async function loadWeek() {
  W.loading = true;
  const list = Array.from({ length: 7 }, (_, i) => addDays(W.start, i)).filter(x => x <= todayIso());
  try {
    const got = await Promise.all(list.map(x => x === session.day.iso ? session.day : loadDay(session.user.uid, x)));
    list.forEach((x, i) => { W.days[x] = sumOf(got[i] && got[i].meals); });
  } catch (_) {}
  W.loading = false;
  if (session.homeMode === 'week' && session.tab === 'home') session.render();
}
function weekScreen() {
  const t = todayIso();
  if (!W.start) W.start = sundayOf(t);
  W.days[session.day.iso] = sumOf(session.day.meals);   // the open day is always fresh
  const isos = Array.from({ length: 7 }, (_, i) => addDays(W.start, i));
  if (!W.loading && isos.some(x => x <= t && !W.days[x])) loadWeek();
  const past = isos.filter(x => x <= t && W.days[x] && W.days[x].n);
  const avgK = past.length ? Math.round(past.reduce((a, x) => a + W.days[x].k, 0) / past.length) : 0;
  const avgP = past.length ? Math.round(past.reduce((a, x) => a + W.days[x].p, 0) / past.length) : 0;
  const thisWeek = W.start === sundayOf(t), end = addDays(W.start, 6);
  const dm = x => `${+x.slice(8)}.${+x.slice(5, 7)}`;
  const nav = `<div style="display:flex;gap:6px"><button type="button" class="ib" data-a="weekMove" data-v="-1" aria-label="שבוע קודם">${ic('back')}</button>${thisWeek ? '' : `<button type="button" class="ib" data-a="weekMove" data-v="1" aria-label="שבוע הבא">${ic('next')}</button>`}</div>`;
  return `${header(`${dm(W.start)} עד ${dm(end)}`, thisWeek ? 'השבוע' : 'שבוע קודם', nav)}
  ${modeSeg()}
  <div class="hero"><div class="lbl" style="color:#c9c1e6">ממוצע ליום${past.length === 1 ? ', לפי יום אחד עם רישום' : past.length ? `, לפי ${N(past.length)} ימים עם רישום` : ''}</div>
    <div style="display:flex;gap:18px;align-items:baseline;margin-top:4px"><div><b class="nums" style="font-size:30px">${past.length ? fmt(avgK) : '—'}</b> <span class="lbl" style="color:#c9c1e6">מתוך ${N(fmt(S.goal))}</span></div><div><b class="nums" style="font-size:20px">${past.length ? avgP : '—'}</b> <span class="lbl" style="color:#c9c1e6">ג׳ חלבון</span></div></div>
    ${past.length ? `<div class="lbl" style="color:#c9c1e6;margin-top:6px">${avgK > S.goal ? `בממוצע ${N(fmt(avgK - S.goal))} מעל היעד` : avgK < S.goal ? `בממוצע ${N(fmt(S.goal - avgK))} מתחת ליעד` : 'בדיוק על היעד'}</div>` : ''}</div>
  <div class="card" style="padding:4px 14px">${isos.map(x => {
    const v = W.days[x], future = x > t, pct = v ? Math.min(1, v.k / S.goal) : 0, over = v && v.k > S.goal;
    return `<button type="button" class="wk-day${x === t ? ' today' : ''}" data-a="weekDay" data-v="${x}" ${future ? 'disabled' : ''}>
      <span class="wk-n"><b>${DAYS[new Date(x + 'T12:00:00').getDay()]}</b><small class="nums">${dm(x)}</small></span>
      <span class="wk-bar"><i style="width:${(pct * 100).toFixed(0)}%;${over ? 'background:#ff7ab6' : ''}"></i></span>
      <span class="wk-v">${future ? '' : !v ? '…' : v.n ? `<b class="nums">${fmt(v.k)}</b><small class="nums">${v.p} ג׳ חלבון</small>` : '<small>לא נרשם</small>'}</span></button>`;
  }).join('')}</div>
  <div class="lbl" style="text-align:center">לחיצה על יום פותחת אותו</div>`;
}

function dayScreen() {
  const day = session.day, all = MEALS.flatMap(m => day.meals[m]);
  const eat = all.reduce((a, x) => a + kcalOf(x), 0);
  const mac = k => Math.round(all.reduce((a, x) => a + macroOf(x, k), 0));
  const T = targets(), isToday = day.iso === todayIso();
  const nav = `<div style="display:flex;gap:6px"><button type="button" class="ib" data-a="dayPrev" aria-label="יום קודם">${ic('back')}</button>${isToday ? '' : `<button type="button" class="ib" data-a="dayNext" aria-label="יום הבא">${ic('next')}</button>`}</div>`;
  return `${header(dayTitle(day.iso), isToday ? (S.name ? 'בוקר טוב, ' + esc(S.name) : 'בוקר טוב') : 'היומן של היום הזה', nav)}
  ${modeSeg()}
  <div class="hero"><div style="display:flex;align-items:center;gap:14px">${ring(eat, S.goal)}<div><div class="lbl" style="color:#c9c1e6">${isToday ? 'אכלת היום' : 'אכלת'}</div><div class="nums" style="font-size:28px;font-weight:800;line-height:1.1">${fmt(eat)}</div><div class="lbl" style="color:#c9c1e6">מתוך ${N(fmt(S.goal))}</div></div></div>
  <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:12px;text-align:center;font-size:12px;color:#c9c1e6">${[['חלבון', mac('p'), T.p, '#9d8cff'], ['פחמימות', mac('c'), T.c, '#ff7ab6'], ['שומן', mac('f'), T.f, '#5fd0ff']].map(m => `<div>${mini(m[1], m[2], m[3])}${m[0]}</div>`).join('')}</div>
  <div class="ask" style="margin-top:14px"><button type="button" class="ask-t" data-a="openAdd">מה אכלת?</button>${serverOn() ? `<button type="button" class="sm" data-a="homeMic" aria-label="הקלט מה אכלת">${ic('mic')}</button>` : `<button type="button" class="sm" data-a="openAdd" aria-label="הוסף">${ic('plus')}</button>`}</div></div>
  ${isToday && checkinDue() ? `<button type="button" class="card ci-due" data-a="homeCheckin">${ic('ruler')}<span><b>היום צ׳ק־אין שבועי</b><small>משקל, היקפים ותמונות. שתי דקות.</small></span>${ic('back')}</button>` : ''}
  ${MEALS.map(m => mealRow(m, day.meals[m])).join('')}`;
}

function mealRow(m, items) {
  const [icon, color] = LOOK[m], k = items.reduce((a, x) => a + kcalOf(x), 0), open = session.open === m;
  return `<div class="mealr" style="flex-direction:column;align-items:stretch">
    <div style="display:flex;align-items:center;gap:10px"><button type="button" class="mh2" data-a="openMeal" data-v="${m}" aria-expanded="${open}"><span class="dot" style="background:${color}22;color:${color}">${ic(icon)}</span><b>${m}</b>${items.length ? `<em class="nums">${fmt(k)}</em>` : ''}</button><button type="button" class="pl2" data-a="openAdd" data-v="${m}" aria-label="הוסף ל${m}">${ic('plus')}</button></div>
    ${open && items.length ? `<div class="items2">${items.map((x, j) => `<div><button type="button" data-a="editItem" data-v="${m}|${j}" style="flex:1;background:none;border:0;text-align:right;padding:0"><span>${esc(x.n)}<small>${esc(labelOf(x))}</small></span></button><span style="display:flex;gap:10px;align-items:center">${N(fmt(kcalOf(x)))}<button type="button" class="ib sm3" data-a="delItem" data-v="${m}|${j}" aria-label="מחק">${ic('trash')}</button></span></div>`).join('')}</div>` : ''}
  </div>`;
}

const goDay = async n => {
  const d = new Date(session.day.iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  const iso = isoOf(d);
  if (iso > todayIso()) return;
  await openDay(iso);
  session.render();
};

addActions({
  openAdd: v => openAdd(v),
  homeMic: () => openVoice(),
  homeCheckin: () => { session.tab = 'progress'; openCheckin(); },
  openMeal: v => { session.open = session.open === v ? null : v; session.render(); },
  editItem: v => { const [m, j] = v.split('|'); openEdit(m, +j); },
  delItem: v => { const [m, j] = v.split('|'); removeItem(m, +j); },
  homeMode: v => { session.homeMode = v; if (v === 'week') { W.start = sundayOf(session.day.iso); W.days = {}; } session.render(); },
  weekMove: v => { W.start = addDays(W.start, 7 * +v); if (W.start > todayIso()) W.start = sundayOf(todayIso()); session.render(); },
  weekDay: async v => { await openDay(v); session.homeMode = 'day'; session.render(); document.getElementById('scr').scrollTop = 0; },
  dayPrev: () => goDay(-1),
  dayNext: () => goDay(1)
});
