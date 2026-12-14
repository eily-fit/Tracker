/* The calendar: a month with the days that have events, the events of the chosen day, adding an event,
   and for each event: how to handle it, its size, add it to the phone calendar, delete. */
import { S, session, todayIso } from '../state.js';
import { esc, N, fmt, ic, addActions, toast } from '../ui.js';
import { events, eventsOn, saveEvent, removeEvent, addToPhone, syncPhone, goalFor, daysUntil, SIZES, TYPES, PLANS } from '../events.js';

const C = session.cal = session.cal || { month: null, day: null, step: 'month', edit: null };
const render = () => session.render();
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const DN = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const dm = iso => `${+iso.slice(8)}.${+iso.slice(5, 7)}`;
const whenText = e => { const n = daysUntil(e.date); return n === 0 ? 'היום' : n === 1 ? 'מחר' : n > 1 ? `בעוד ${n} ימים` : n === -1 ? 'אתמול' : `לפני ${-n} ימים`; };

export function openCalendar(iso) {
  const t = iso || session.day?.iso || todayIso();
  C.month = t.slice(0, 7); C.day = t; C.step = 'month'; C.edit = null;
  session.sheet = calSheet;
  render();
  if (S.calUrl) syncPhone(false).then(r => { if (r && session.sheet === calSheet) render(); }).catch(() => {});
}

function monthGrid() {
  const [y, m] = C.month.split('-').map(Number), first = new Date(y, m - 1, 1), n = new Date(y, m, 0).getDate(), t = todayIso();
  const has = new Set(events().map(e => e.date));
  let cells = '';
  for (let i = 0; i < first.getDay(); i++) cells += '<span></span>';
  for (let d = 1; d <= n; d++) {
    const iso = `${C.month}-${String(d).padStart(2, '0')}`;
    cells += `<button type="button" class="cd${iso === C.day ? ' on' : ''}${iso === t ? ' now' : ''}" data-a="calDay" data-v="${iso}"><b class="nums">${d}</b>${has.has(iso) ? '<i></i>' : ''}</button>`;
  }
  return `<div class="cal-head"><button type="button" class="ib" data-a="calMonth" data-v="-1" aria-label="חודש קודם">${ic('back')}</button><b>${MONTHS[m - 1]} ${y}</b><button type="button" class="ib" data-a="calMonth" data-v="1" aria-label="חודש הבא">${ic('next')}</button></div>
  <div class="cal-grid">${DN.map(x => `<small>${x}</small>`).join('')}${cells}</div>`;
}

const evRow = e => `<button type="button" class="ev" data-a="calOpen" data-v="${e.id}"><span class="ev-d"><b class="nums">${dm(e.date)}</b><small>${e.time ? N(e.time) : whenText(e)}</small></span>
  <span class="ev-t"><b>${esc(e.title)}</b><small>${e.src === 'phone' ? 'מהיומן בטלפון · ' : ''}${e.plan ? (PLANS.find(p => p[0] === e.plan) || [, ''])[1] : 'עוד לא בחרת איך להתמודד'}</small></span>${ic('back')}</button>`;

function calSheet() {
  if (C.step === 'edit') return editSheet();
  const day = eventsOn(C.day), up = events().filter(e => e.date >= todayIso()).slice(0, 8);
  return {
    title: 'היומן',
    body: `${monthGrid()}
    <div class="lbl" style="margin-top:4px"><b>${dm(C.day)}</b> · היעד ביום הזה: ${N(fmt(goalFor(C.day)))} קל׳</div>
    ${day.length ? day.map(evRow).join('') : '<div class="lbl">אין אירועים ביום הזה.</div>'}
    <button type="button" class="btn" data-a="calNew" style="min-height:44px">${ic('plus')} אירוע ב־${dm(C.day)}</button>
    ${up.length ? `<div class="lbl" style="margin-top:10px;font-weight:700">האירועים הקרובים</div>${up.map(evRow).join('')}` : ''}
    ${S.calUrl ? `<div class="lbl">מחובר ליומן בטלפון. <button type="button" class="lk" data-a="calSync">סנכרן עכשיו</button></div>` : `<div class="lbl">רוצה שהאירועים מהיומן בטלפון יופיעו כאן לבד? הגדרות ← יומן ואירועים.</div>`}`
  };
}

function editSheet() {
  const e = C.edit, isNew = !(S.events || []).some(x => x.id === e.id);
  return {
    back: ['calBack', ''],
    title: isNew ? 'אירוע חדש' : esc(e.title),
    body: `${e.src === 'phone' ? '<div class="lbl">האירוע הזה מגיע מהיומן בטלפון. את השם והתאריך משנים שם.</div>' : `
    <label class="lbl">מה האירוע?<div class="inp" style="margin-top:6px"><input id="evTitle" value="${esc(e.title)}" placeholder="למשל: חתונה של דני" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:40px;min-width:0"></div></label>
    <div class="grid2"><label class="lbl">תאריך<input id="evDate" type="date" value="${e.date}" class="ev-in"></label><label class="lbl">שעה (לא חובה)<input id="evTime" type="time" value="${e.time || ''}" class="ev-in"></label></div>
    <div class="chips">${TYPES.map(t => `<button type="button" class="chip${e.type === t ? ' on' : ''}" data-a="evType" data-v="${t}">${t}</button>`).join('')}</div>`}
    <div class="lbl" style="font-weight:700;margin-top:6px">כמה אוכל יהיה שם?</div>
    <div class="seg">${SIZES.map(([k, t, x]) => `<button type="button" class="${e.size === k ? 'on' : ''}" data-a="evSize" data-v="${k}">${t} · ${N('+' + x)}</button>`).join('')}</div>
    <div class="lbl" style="font-weight:700;margin-top:6px">איך להתמודד?</div>
    ${PLANS.map(([k, t, s]) => `<button type="button" class="wq-opt${e.plan === k ? ' on' : ''}" data-a="evPlan" data-v="${k}"><span><b>${t}</b><small>${s}</small></span>${e.plan === k ? ic('check') : ''}</button>`).join('')}
    ${!isNew ? `<div class="grid2" style="margin-top:6px">${e.src === 'phone' ? '' : `<button type="button" class="btn" data-a="evPhone" style="min-height:44px">הוסף ליומן בטלפון</button>`}<button type="button" class="btn" data-a="evDel" style="min-height:44px;color:#ff9a9a">מחק</button></div>` : ''}`,
    foot: `<button type="button" class="btn v" data-a="evSave">${isNew ? 'שמור אירוע' : 'שמור'}</button>`
  };
}

document.addEventListener('input', ev => {
  if (!C.edit) return;
  const id = ev.target.id;
  if (id === 'evTitle') C.edit.title = ev.target.value;
  if (id === 'evDate' && ev.target.value) C.edit.date = ev.target.value;
  if (id === 'evTime') C.edit.time = ev.target.value;
});

addActions({
  openCal: () => openCalendar(),
  calMonth: v => { const [y, m] = C.month.split('-').map(Number), d = new Date(y, m - 1 + +v, 1); C.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render(); },
  calDay: v => { C.day = v; render(); },
  calNew: () => { C.edit = { id: 'e' + Date.now().toString(36), src: 'app', title: '', date: C.day, time: '', type: 'מסעדה', size: 'medium', plan: '' }; C.step = 'edit'; render(); },
  calOpen: v => { const e = (S.events || []).find(x => x.id === v); if (!e) return; if (session.sheet !== calSheet) { C.month = e.date.slice(0, 7); C.day = e.date; session.sheet = calSheet; } C.edit = { ...e }; C.step = 'edit'; render(); },
  calBack: () => { C.step = 'month'; C.edit = null; render(); },
  evType: v => { C.edit.type = v; render(); },
  evSize: v => { C.edit.size = v; render(); },
  evPlan: v => { C.edit.plan = C.edit.plan === v ? '' : v; if (C.edit.plan && !C.edit.from) C.edit.from = todayIso(); render(); },
  evSave: () => {
    const e = C.edit;
    if (!String(e.title).trim()) return toast('כתוב מה האירוע');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return toast('בחר תאריך');
    const isNew = !(S.events || []).some(x => x.id === e.id);
    saveEvent({ ...e, title: String(e.title).trim().slice(0, 120) });
    C.day = e.date; C.month = e.date.slice(0, 7); C.step = 'month'; C.edit = null; render();
    if (isNew) toast('האירוע נשמר', { action: 'evPhoneLast', label: 'הוסף גם ליומן בטלפון', value: e.id });
    else toast('נשמר');
  },
  evPhone: () => addToPhone(C.edit),
  evPhoneLast: v => { const e = (S.events || []).find(x => x.id === v); if (e) addToPhone(e); },
  evDel: () => toast('למחוק את האירוע?', { action: 'evDelYes', label: 'מחק', value: C.edit.id }),
  evDelYes: v => { removeEvent(v); C.step = 'month'; C.edit = null; render(); toast('נמחק'); },
  async calSync() {
    toast('מסנכרן…');
    try { const r = await syncPhone(true); render(); toast(r ? `סונכרן: ${r.count} אירועים מהיומן${r.added ? `, ${r.added} חדשים` : ''}` : 'אין יומן מחובר'); }
    catch (e) { toast(e.message); }
  }
});
