/* Home: the calorie ring on top, "מה אכלת?" and the day's meals. */
import { S, session, MEALS, openDay, isoOf, todayIso } from '../state.js';
import { loadDay } from '../cloud.js';
import { kcalOf, macroOf, labelOf } from '../food.js';
import { header, ic, esc, N, fmt, addActions, toast } from '../ui.js';
import { openAdd, openEdit, removeItem, openVoice } from './addfood.js';
import { serverOn } from '../server.js';
import { openCheckin } from './progress.js';
import { openFoodMenu } from './foodmenu.js';
import { openCalendar } from './calendar.js';
import { goalFor, goalShift, eventsOn, needsPlan, daysUntil, saveEvent, PLANS, SIZES } from '../events.js';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const LOOK = { 'בוקר': ['sun', '#f5b14a'], 'צהריים': ['bowl', 'var(--vi)'], 'ערב': ['moon', '#5fd0ff'], 'ביניים': ['cup', 'var(--pk)'] };
const C = 2 * Math.PI * 50;

const ring = (eat, goal) => `<div class="ring" style="width:100px;height:100px"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--vi2)"/><stop offset="1" style="stop-color:var(--pk)"/></linearGradient></defs><circle cx="60" cy="60" r="50" fill="none" stroke="#262133" stroke-width="12"/>${eat > 0 ? `<circle cx="60" cy="60" r="50" fill="none" stroke="url(#rg)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * Math.min(eat / goal, 1)).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><div class="in"><b class="nums" style="font-size:22px">${fmt(Math.abs(goal - eat))}</b><span>${eat > goal ? 'עברת' : 'נשארו'}</span></div></div>`;
const mini = (v, g, color) => `<div class="ring" style="width:54px;height:54px;margin:0 auto 3px"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="none" stroke="#262133" stroke-width="13"/>${v > 0 ? `<circle cx="60" cy="60" r="50" fill="none" style="stroke:${color}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${(C * Math.min(v / g, 1)).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><div class="in"><b class="nums" style="font-size:13px">${v}</b></div></div>`;

/* carbs and fat targets follow the calories: protein as set, fat 25% of calories, carbs the rest */
const targets = (goal = S.goal) => {
  const fat = Math.round(goal * 0.25 / 9);
  return { p: S.protein, f: fat, c: Math.max(0, Math.round((goal - S.protein * 4 - fat * 9) / 4)) };
};

/* an event in the next few days with no plan yet: ask how to handle it, right on the home screen */
function eventAsk() {
  const e = needsPlan();
  if (!e) return '';
  const n = daysUntil(e.date), when = n === 0 ? 'היום' : n === 1 ? 'מחר' : `בעוד ${n} ימים`;
  return `<div class="card ev-ask"><div class="lbl" style="color:var(--vi);font-weight:700">${ic('cal')} ${when} יש לך אירוע</div><b style="font-size:17px">${esc(e.title)}</b>
    <div class="lbl">איך תרצה להתמודד איתו?</div>
    <div class="ev-plans">${PLANS.map(([k, t, s]) => `<button type="button" data-a="evAsk" data-v="${e.id}|${k}"><b>${t}</b><small>${s}</small></button>`).join('')}</div>
    <button type="button" class="lk" data-a="calOpen" data-v="${e.id}" style="margin-top:4px">כמה אוכל יהיה שם? פרטים</button></div>`;
}
/* on a day with events: what is on, and why the goal moved */
function dayNote(iso) {
  const ev = eventsOn(iso), sh = goalShift(iso);
  if (!ev.length && !sh) return '';
  return `<button type="button" class="ev-note" data-a="openCalDay" data-v="${iso}">${ic('cal')}<span>${ev.length ? esc(ev.map(e => e.title).join(' · ')) : 'יום לפני או אחרי אירוע'}${sh ? ` · היעד ${sh > 0 ? 'גדל' : 'קטן'} ב־${N(fmt(Math.abs(sh)))}` : ''}</span></button>`;
}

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

export function homeScreen() {
  return dayScreen();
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
    const got = await Promise.all(list.map(x => x === session.day.iso ? session.day : loadDay(session.user.uid, x).catch(() => null)));
    list.forEach((x, i) => { W.days[x] = sumOf(got[i] && got[i].meals); });
  } catch (_) {}
  W.loading = false;
  if (session.tab === 'home' && !session.sheet) session.render();
}
/* the strip of the week's days at the top: tap a day to open it, arrows move a week */
function weekStrip() {
  const t = todayIso(), sel = session.day.iso;
  if (!W.start) W.start = sundayOf(sel);
  W.days[sel] = sumOf(session.day.meals);
  const isos = Array.from({ length: 7 }, (_, i) => addDays(W.start, i));
  if (!W.loading && isos.some(x => x <= t && !W.days[x])) loadWeek();
  const thisWeek = W.start === sundayOf(t);
  return `<div class="wstrip"><button type="button" class="ib" data-a="weekMove" data-v="-1" aria-label="שבוע קודם">${ic('back')}</button>
    <div class="wdays">${isos.map(x => {
      const v = W.days[x], fut = x > t, gx = goalFor(x), p = v && v.n ? Math.min(1, v.k / gx) : 0;
      return `<button type="button" class="wd${x === sel ? ' on' : ''}${x === t ? ' now' : ''}" data-a="weekDay" data-v="${x}" ${fut ? 'disabled' : ''} aria-label="${DAYS[new Date(x + 'T12:00:00').getDay()]} ${+x.slice(8)}">
        <small>${'אבגדהוש'[new Date(x + 'T12:00:00').getDay()]}׳</small>
        <span class="wr" style="--p:${(p * 100).toFixed(0)}%${v && v.k > gx ? ';--c:var(--pk)' : ''}${eventsOn(x).length ? '' : ''}"><b class="nums">${+x.slice(8)}</b></span></button>`;
    }).join('')}</div>
    <button type="button" class="ib" data-a="weekMove" data-v="1" ${thisWeek ? 'disabled style="visibility:hidden"' : ''} aria-label="שבוע הבא">${ic('next')}</button></div>`;
}

function dayScreen() {
  const G = goalFor(session.day.iso);
  const day = session.day, all = MEALS.flatMap(m => day.meals[m]);
  const eat = all.reduce((a, x) => a + kcalOf(x), 0);
  const mac = k => Math.round(all.reduce((a, x) => a + macroOf(x, k), 0));
  const T = targets(G), isToday = day.iso === todayIso();
  return `${header(dayTitle(day.iso), S.name ? 'המעקב של ' + esc(S.name) : 'המעקב שלי', `<span style="display:flex;gap:6px;align-items:center">${isToday ? '' : `<button type="button" class="chip" data-a="weekDay" data-v="${todayIso()}">להיום</button>`}<button type="button" class="ib" data-a="openCal" aria-label="היומן">${ic('cal')}</button></span>`)}
  ${weekStrip()}
  ${dayNote(day.iso)}
  <div class="hero"><div style="display:flex;align-items:center;gap:14px">${ring(eat, G)}<div><div class="lbl" style="color:var(--mute)">${isToday ? 'אכלת היום' : 'אכלת'}</div><div class="nums" style="font-size:28px;font-weight:800;line-height:1.1">${fmt(eat)}</div><div class="lbl" style="color:var(--mute)">מתוך ${N(fmt(G))}</div></div></div>
  <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:12px;text-align:center;font-size:12px;color:var(--mute)">${[['חלבון', mac('p'), T.p, 'var(--vi)'], ['פחמימות', mac('c'), T.c, 'var(--pk)'], ['שומן', mac('f'), T.f, '#5fd0ff']].map(m => `<div>${mini(m[1], m[2], m[3])}${m[0]}</div>`).join('')}</div>
  <div class="ask" style="margin-top:14px"><button type="button" class="ask-t" data-a="openAdd">מה אכלת?</button>${serverOn() ? `<button type="button" class="sm" data-a="homeMic" aria-label="הקלט מה אכלת">${ic('mic')}</button>` : `<button type="button" class="sm" data-a="openAdd" aria-label="הוסף">${ic('plus')}</button>`}</div></div>
  ${isToday ? eventAsk() : ''}
  ${isToday && checkinDue() ? `<button type="button" class="card ci-due" data-a="homeCheckin">${ic('ruler')}<span><b>היום צ׳ק־אין שבועי</b><small>משקל, היקפים ותמונות. שתי דקות.</small></span>${ic('back')}</button>` : ''}
  ${MEALS.map(m => mealRow(m, day.meals[m])).join('')}`;
}

/* a meal's lines: things saved together show as one meal with its own header; long press (or ⋯) opens the menu */
function mealLines(m, items) {
  const line = (x, j, inGroup) => `<div class="fl${inGroup ? ' in' : ''}" data-lp="i|${m}|${j}"><button type="button" data-a="editItem" data-v="${m}|${j}" class="fl-t"><span>${esc(x.n)}<small>${esc(labelOf(x))}</small></span></button><span class="fl-k">${N(fmt(kcalOf(x)))}<button type="button" class="ib sm3" data-a="foodMenu" data-v="i|${m}|${j}" aria-label="אפשרויות">${ic('dots')}</button></span></div>`;
  let out = '', j = 0;
  while (j < items.length) {
    const x = items[j];
    if (x.g) {
      let e = j; while (e + 1 < items.length && items[e + 1].g === x.g) e++;
      const grp = items.slice(j, e + 1), k = grp.reduce((a, y) => a + kcalOf(y), 0);
      out += `<div class="grp"><div class="grp-h" data-lp="g|${m}|${x.g}"><b>${esc(x.gn || 'ארוחה')}</b><span class="fl-k">${N(fmt(k))}<button type="button" class="ib sm3" data-a="foodMenu" data-v="g|${m}|${x.g}" aria-label="אפשרויות לארוחה">${ic('dots')}</button></span></div>${grp.map((y, i) => line(y, j + i, true)).join('')}</div>`;
      j = e + 1;
    } else { out += line(x, j, false); j++; }
  }
  return out;
}

function mealRow(m, items) {
  const [icon, color] = LOOK[m], k = items.reduce((a, x) => a + kcalOf(x), 0), open = session.open === m;
  return `<div class="mealr" style="flex-direction:column;align-items:stretch">
    <div style="display:flex;align-items:center;gap:10px"><button type="button" class="mh2" data-a="openMeal" data-v="${m}" aria-expanded="${open}"><span class="dot" style="background:color-mix(in srgb, ${color} 14%, transparent);color:${color}">${ic(icon)}</span><b>${m}</b>${items.length ? `<em class="nums">${fmt(k)}</em>` : ''}</button><button type="button" class="pl2" data-a="openAdd" data-v="${m}" aria-label="הוסף ל${m}">${ic('plus')}</button></div>
    ${open && items.length ? `<div class="items2">${mealLines(m, items)}</div>` : ''}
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
  foodMenu: v => openFoodMenu(v),
  openCalDay: v => openCalendar(v),
  evAsk: v => {
    const [id, plan] = v.split('|'), e = (S.events || []).find(x => x.id === id);
    if (!e) return;
    saveEvent({ ...e, plan, from: todayIso() });
    session.render();
    toast(plan === 'none' ? 'סגור, תיהנה' : plan === 'before' ? 'היעד בימים עד האירוע ירד קצת, וביום עצמו יעלה' : 'היעד ביום האירוע יעלה, ובימים שאחרי ירד קצת');
  },
  delItem: v => { const [m, j] = v.split('|'); removeItem(m, +j); },
  weekMove: v => { W.start = addDays(W.start, 7 * +v); if (W.start > todayIso()) W.start = sundayOf(todayIso()); session.render(); },
  weekDay: async v => { if (v > todayIso()) return; await openDay(v); W.start = sundayOf(v); session.render(); },
  dayPrev: () => goDay(-1),
  dayNext: () => goDay(1)
});
