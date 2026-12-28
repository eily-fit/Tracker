/* Workouts screen.
   Top row: כוח / ריצה / אירובי (only the kinds switched on) + שלי + יומן, and this week's strip.
   כוח: "התחל אימון" builds a workout from now; nothing starts by itself.
   שלי: folders of your own fixed workouts, creating them, and the exercise list.
   יומן: a card per week → its workouts → one workout (view, edit, delete); "בחר כמה" to delete or move several. */
import { S, session, profileChanged, putWorkout, dropWorkout } from '../state.js';
import { $, esc, N, ic, fmt, header, headerBack, addActions, toast } from '../ui.js';
import { STYPES, KINDS, CARDIO, kindsOn, shown, volumeParts, volumeOf, loadOf, exList, exInfo, isoToday, short, weekOf, setText, historyOf, bestOf, nextType, newId } from '../gym/model.js';
import { stopRest, letSleep } from '../gym/rest.js';
import { hasFigure, openFigure } from '../gym/figures.js';
import { G, activeView, startWorkout, editWorkout, openPicker, whenPicked, pickExercise, feelBlock } from './workout-active.js';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const render = () => session.render();
Object.assign(G, { view: G.view || 'home', tab: G.tab || null, start: G.start || { type: null, place: 'gym', eq: 'משקולות חופשיות' }, folder: '', week: null, select: null, cardio: CARDIO[0] });

export function workoutScreen() {
  if (G.view === 'active' && S.active) return activeView();
  if (G.view.startsWith('workout:')) return workoutView(G.view.slice(8));
  if (G.view === 'plan' && G.plan) return planEditor();
  return home();
}

/* ---------- home ---------- */
const tab = () => {
  const ok = kindsOn().map(k => k[0]).concat(['mine', 'journal']);
  return ok.includes(G.tab) ? G.tab : ok[0];
};

const topRow = () => `<div class="top3"><div class="tbig">${kindsOn().map(([k, t]) => `<button type="button" data-a="gTab" data-v="${k}" class="${tab() === k ? 'on' : ''}"><i class="dt dt-${k}"></i>${t}</button>`).join('')}</div>${[['mine', 'star', 'שלי'], ['journal', 'book', 'יומן']].map(([k, i, t]) => `<button type="button" class="tsq${tab() === k ? ' on' : ''}" data-a="gTab" data-v="${k}"><span>${ic(i)}</span><small>${t}</small></button>`).join('')}</div>`;

function weekStrip() {
  const d = new Date(), sun = new Date(d);
  sun.setDate(d.getDate() - d.getDay());
  const list = shown();
  let count = 0;
  const cells = [0, 1, 2, 3, 4, 5, 6].map(i => {
    const x = new Date(sun); x.setDate(sun.getDate() + i);
    const iso = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const has = list.some(w => w.date === iso);
    if (has) count++;
    return `<div class="${iso === isoToday() ? 'td' : ''}"><span>${'אבגדהוש'[i]}׳</span><i class="${has ? 'full' : ''}"></i></div>`;
  }).join('');
  const goal = kindsOn().reduce((a, [k]) => a + ((S.weekPlan || {})[k] || 0), 0);
  return `<div class="wk7">${cells}</div><div class="wksum"><span>השבוע: ${N(count)} מתוך ${N(goal)} אימונים</span><span>${d.getDay() >= 5 ? 'סוף השבוע' : 'עוד ' + N(6 - d.getDay()) + ' ימים בשבוע'}</span></div>`;
}

function home() {
  const t = tab(), main = kindsOn()[0][0];
  /* inside שלי or יומן there is always a way back to the main tab */
  const head = t === 'mine' || t === 'journal'
    ? headerBack(`יום ${DAYS[new Date().getDay()]}`, t === 'mine' ? 'שלי' : 'יומן', 'gTab', main)
    : header(`יום ${DAYS[new Date().getDay()]}`, 'אימונים');
  return `${head}${topRow()}${weekStrip()}
  ${t === 'strength' ? startCard() : t === 'run' ? runTab() : t === 'cardio' ? cardioTab() : t === 'mine' ? mineTab() : journalTab()}`;
}

/* ---------- כוח: start a workout ---------- */
function startCard() {
  if (S.active) return `<div class="hero"><div class="lbl" style="color:#c9c1e6">${S.active.id ? 'עריכת אימון' : 'אימון פעיל'}</div><div style="font-size:22px;font-weight:800">${esc(S.active.name)}</div><div class="lbl" style="color:#c9c1e6">${N(S.active.done.length)} תרגילים נשמרו</div>
    <div style="display:grid;grid-template-columns:2fr 1fr;gap:8px;margin-top:12px"><button type="button" class="btn v" data-a="gView" data-v="active">חזור לאימון</button><button type="button" class="btn" data-a="gCancel">${S.active.id ? 'בטל עריכה' : 'בטל אימון'}</button></div></div>
    <div class="lbl" style="text-align:center">כדי להתחיל אימון חדש, קודם מסיימים או מבטלים את זה.</div>`;
  const st = G.start, type = st.type || nextType();
  const eqOpts = [['משקולות חופשיות', 'dumb', 'משקולות חופשיות'], ['מכונה', 'machine', 'מכונות']];
  return `<div class="card"><div class="t" style="font-size:20px">התחל אימון</div><div class="lbl">בוחרים סוג, מקום וציוד, ובוחרים תרגילים תוך כדי. אימון קבוע מתחילים מתוך "שלי".</div>
  <div class="lbl" style="margin-top:12px">סוג האימון</div><div class="tiles5">${STYPES.map(([t, i, sub]) => `<button type="button" class="tl5${type === t ? ' on' : ''}" data-a="gType" data-v="${t}">${ic(i)}<b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>
  <div class="lbl" style="margin-top:12px">מקום</div><div class="tiles2">${[['gym', 'gym', 'חדר כושר'], ['home', 'home', 'בית']].map(([k, i, t]) => `<button type="button" class="tl2b${st.place === k ? ' on' : ''}" data-a="gPlace" data-v="${k}">${ic(i)}<b>${t}</b></button>`).join('')}</div>
  <div class="lbl" style="margin-top:12px">ציוד</div><div class="tiles2">${eqOpts.map(([k, i, t]) => `<button type="button" class="tl2b${st.eq === k ? ' on' : ''}" data-a="gEquip" data-v="${k}">${ic(i)}<b>${t}</b></button>`).join('')}</div>
  <label class="fl" style="margin-top:12px"><span class="lbl">תאריך האימון</span><input id="wDate" type="date" value="${isoToday()}" max="${isoToday()}"></label>
  <label class="fl" style="margin-top:10px"><span class="lbl">שם נוסף (לא חובה)</span><input id="wSuffix" placeholder="לדוגמה: רגליים או ידיים"></label>
  <button class="btn lime" type="button" data-a="gStart" style="margin-top:14px">התחל אימון</button></div>`;
}

/* ---------- שלי ---------- */
const planRow = name => {
  const p = S.plans[name];
  return `<div class="mealr"><span class="dot" style="background:#9d8cff22;color:var(--vi)">${ic('dumb')}</span><div style="flex:1"><b style="display:block">${esc(name)}</b><span class="lbl">${p.folder ? esc(p.folder) + ' · ' : ''}${N(p.items.length)} תרגילים</span></div><button type="button" class="chip" data-a="planEdit" data-v="${esc(name)}">עריכה</button><button type="button" class="chip on" data-a="planStart" data-v="${esc(name)}">התחל</button></div>`;
};
const exResults = q => q ? exList().filter(x => x.n.includes(q)).slice(0, 8).map(x => `<button type="button" data-a="exPage" data-v="${esc(x.n)}"><span>${esc(x.n)}<small>${esc(x.g)} · ${esc(x.e)}</small></span><span style="color:var(--vi)">${ic('back')}</span></button>`).join('') : '';

function mineTab() {
  const f = G.folder, names = Object.keys(S.plans).filter(n => !f || S.plans[n].folder === f);
  return `<div class="chips"><button type="button" class="chip${!f ? ' on' : ''}" data-a="gFolder" data-v="">כל התיקיות</button>${STYPES.map(t => `<button type="button" class="chip${f === t[0] ? ' on' : ''}" data-a="gFolder" data-v="${t[0]}">${t[0]}</button>`).join('')}</div>
  <div class="card"><div class="t">האימונים הקבועים שלי${f ? ' · ' + esc(f) : ''}</div>${names.length ? names.map(planRow).join('') : '<div class="lbl">עוד אין. בונים פעם אחת ומתחילים בלחיצה.</div>'}<button class="btn v" type="button" data-a="planEdit" data-v="" style="margin-top:10px">${ic('plus')} צור אימון קבוע</button></div>
  <div class="card"><div class="t">תרגילים</div><div class="lbl">חפש תרגיל כדי לראות הסבר, שיא ופעמים קודמות.</div><div class="inp" style="margin-top:8px"><span>${ic('search')}</span><input id="exQ" placeholder="למשל: לחיצת חזה" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:36px"></div><div class="sug" id="exRes"></div></div>`;
}

function exPageSheet() {
  const n = G.exPage, x = exInfo(n), H = historyOf(n), b = bestOf(n);
  return {
    title: esc(n),
    body: `<div style="display:flex;align-items:center;gap:10px"><div class="lbl" style="flex:1">${esc(x.g)} · ${esc(x.e)}</div>${hasFigure(n) ? `<button type="button" class="ib vid" data-a="exHowTo" data-v="${esc(n)}" aria-label="סרטון: איך עושים">${ic('video')}</button>` : ''}</div>${hasFigure(n) ? '' : `<div class="lbl">${esc(x.i || '')}</div>`}
    <div class="grid2"><div class="card" style="background:var(--card2);text-align:center"><div class="lbl">השיא שלך</div><b class="nums">${b ? esc(setText(b)) : '—'}</b></div><div class="card" style="background:var(--card2);text-align:center"><div class="lbl">פעם אחרונה</div><b class="nums">${H[0] ? short(H[0].date) : '—'}</b></div></div>
    ${H.length ? `<div class="lbl">ארבע הפעמים האחרונות</div><div class="card" style="background:var(--card2)">${H.slice(0, 4).map(h => `<div class="it"><div class="tx"><b class="nums">${short(h.date)}</b><small class="nums">${esc(h.sets.map(setText).join(' | '))}</small></div></div>`).join('')}</div>` : ''}`,
    foot: `<button class="btn v" type="button" data-a="exToWorkout" data-v="${esc(n)}">הוסף לאימון</button>`
  };
}

/* ---------- fixed-workout editor ---------- */
function planEditor() {
  const P = G.plan;
  return `<div class="hd"><button class="ib" type="button" data-a="gView" data-v="home" aria-label="חזרה">${ic('back')}</button><div style="flex:1"><small>אימון קבוע</small><strong>${P.orig ? 'עריכה' : 'אימון קבוע חדש'}</strong></div></div>
  <div class="inp"><input id="planName" value="${esc(P.name)}" placeholder="שם, למשל: רגליים" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:40px"></div>
  <div class="lbl">תיקייה</div><div class="chips">${STYPES.map(t => `<button type="button" class="chip${P.folder === t[0] ? ' on' : ''}" data-a="planFolder" data-v="${t[0]}">${t[0]}</button>`).join('')}</div>
  <button class="btn v" type="button" data-a="planAddEx">${ic('plus')} הוסף תרגיל</button>
  ${P.items.length ? `<div class="card">${P.items.map((x, j) => `<div class="it"><span class="n2">${j + 1}</span><div class="tx"><b>${esc(x)}</b><small>${esc(exInfo(x).g)} · ${esc(exInfo(x).e)}</small></div><button type="button" class="ib sm3" data-a="planMove" data-v="${j}|-1" aria-label="למעלה">▲</button><button type="button" class="ib sm3" data-a="planMove" data-v="${j}|1" aria-label="למטה">▼</button><button type="button" class="ib sm3" data-a="planDel" data-v="${j}" aria-label="הסר">${ic('trash')}</button></div>`).join('')}</div>` : '<div class="lbl">תרגיל חדש תמיד נכנס ראשון.</div>'}
  <button class="btn v" type="button" data-a="planSave">שמור</button>
  ${P.orig ? `<button class="btn" type="button" data-a="planRemove" style="min-height:44px">${ic('trash')} מחק את האימון הקבוע</button>` : ''}`;
}
whenPicked(name => { G.plan.items.unshift(name); });

/* ---------- יומן ---------- */
const kindName = k => (KINDS.find(x => x[0] === k) || [k, ''])[1];
const summaryOf = w => w.kind === 'strength' ? w.items.map(x => x.ex).slice(0, 3).join(', ') : w.kind === 'run' ? `${w.km} ק״מ · ${w.min} דקות` : `${w.machine} · ${w.min} דקות`;

function journalTab() {
  const all = shown().sort((a, b) => b.date.localeCompare(a.date)), sel = G.select;
  const weeks = {};
  all.forEach(w => { (weeks[weekOf(w.date)] = weeks[weekOf(w.date)] || []).push(w); });
  const keys = Object.keys(weeks).sort().reverse();
  return `<div class="chips"><button type="button" class="chip${sel ? ' on' : ''}" data-a="jSelect">${sel ? 'סיום בחירה' : 'בחר כמה'}</button>${sel && sel.length ? `<button type="button" class="chip" data-a="jDelete">${ic('trash')} מחק ${N(sel.length)}</button><label class="chip" style="gap:4px">העבר ליום <input type="date" id="jMove" max="${isoToday()}" style="background:none;border:0;color:inherit;font:13px Heebo;width:120px"></label>` : ''}</div>
  ${keys.map(k => {
    const L = weeks[k], open = G.week === k || (G.week == null && keys[0] === k);
    const sets = L.filter(w => w.kind === 'strength').reduce((a, w) => a + w.items.reduce((x, y) => x + y.sets.length, 0), 0);
    return `<div class="card"><button type="button" class="wkh" data-a="jWeek" data-v="${k}" aria-expanded="${open}"><b>שבוע ${N(short(k))}</b><span class="lbl">${N(L.length)} אימונים${sets ? ` · ${N(sets)} סטים` : ''}</span></button>${open ? `<div class="tl2">${L.map(w => `<button type="button" class="tlr${sel && sel.includes(w.id) ? ' sel' : ''}" data-a="${sel ? 'jPick' : 'gView'}" data-v="${sel ? w.id : 'workout:' + w.id}"><i></i><div style="flex:1;text-align:start"><b>${esc(w.kind === 'strength' ? w.name : kindName(w.kind))}${w.feel === 'weak' ? '<span class="jtag w">חלש</span>' : w.feel === 'good' ? '<span class="jtag g">טוב מאוד</span>' : ''}</b><small>${esc(summaryOf(w))}</small></div><span class="lbl nums">${short(w.date)}</span></button>`).join('')}</div>` : ''}</div>`;
  }).join('') || '<div class="lbl">עוד אין אימונים ביומן.</div>'}`;
}

function workoutView(id) {
  const w = session.workouts.find(x => x.id === id);
  if (!w || !S.types[w.kind]) { G.view = 'home'; return home(); }
  const back = `<button class="ib" type="button" data-a="gView" data-v="home" aria-label="חזרה">${ic('back')}</button>`;
  if (w.kind !== 'strength') return `<div class="hd">${back}<div style="flex:1"><small>${N(short(w.date))}</small><strong>${kindName(w.kind)}</strong></div></div>
    <div class="card"><b>${esc(summaryOf(w))}</b></div>
    <button class="btn" type="button" data-a="wDelete" data-v="${w.id}" style="min-height:44px">${ic('trash')} מחק</button>`;
  return `<div class="hd">${back}<div style="flex:1"><small>${N(short(w.date))}${volNow(w) ? ' · ' + N(volumeParts(volNow(w))[0]) + ' ' + volumeParts(volNow(w))[1] : ''}${w.minutes ? ' · ' + N(w.minutes) + ' דקות' : ''}</small><strong>${esc(w.name)}</strong></div></div>
  ${w.items.map(it => `<div class="card"><div class="t">${esc(it.ex)}<span class="lbl">${esc(exInfo(it.ex).g)}</span></div>${countLine(it)}${it.sets.map((x, j) => `<div class="it"><div class="tx"><b class="nums">${esc(setText(x))}</b><small>סט ${j + 1}${x.side && !/^שתי/.test(x.side) ? ' · ' + esc(x.side) : ''}${x.note ? ' · ' + esc(x.note) : ''}</small></div></div>`).join('')}${it.note ? `<div class="lbl">${esc(it.note)}</div>` : ''}</div>`).join('')}
  ${feelBlock(w)}
  <button class="btn" type="button" data-a="wEdit" data-v="${w.id}" style="min-height:44px">עריכת האימון</button>
  <button class="btn" type="button" data-a="wDelete" data-v="${w.id}" style="min-height:44px">${ic('trash')} מחק את האימון</button>`;
}

/* ---------- ריצה / אירובי (only when switched on in the settings) ---------- */
function runTab() {
  const R = shown().filter(w => w.kind === 'run').sort((a, b) => b.date.localeCompare(a.date));
  const wk = R.filter(r => weekOf(r.date) === weekOf(isoToday())).reduce((a, r) => a + +r.km, 0);
  return `<div class="hero"><div class="lbl" style="color:#c9c1e6">השבוע</div><b class="nums" style="font-size:30px">${wk.toFixed(1)}</b> ק״מ</div>
  <div class="card"><div class="t">רשום ריצה</div><div class="grid2" style="margin-top:8px"><label class="fl"><span class="lbl">ק״מ</span><input id="runKm" inputmode="decimal" placeholder="5"></label><label class="fl"><span class="lbl">דקות</span><input id="runMin" inputmode="numeric" placeholder="30"></label></div><button class="btn v" type="button" data-a="runSave" style="margin-top:10px">שמור ריצה</button></div>
  ${R.map(r => `<button type="button" class="mealr" data-a="gView" data-v="workout:${r.id}"><b style="flex:1;text-align:start">${N(r.km)} ק״מ · ${N(r.min)} דקות</b><span class="lbl nums">${short(r.date)}</span></button>`).join('')}`;
}

function cardioTab() {
  const R = shown().filter(w => w.kind === 'cardio').sort((a, b) => b.date.localeCompare(a.date));
  return `<div class="card"><div class="t">רשום אירובי</div><div class="chips" style="margin-top:8px">${CARDIO.map(m => `<button type="button" class="chip${G.cardio === m ? ' on' : ''}" data-a="cardioMachine" data-v="${m}">${m}</button>`).join('')}</div><label class="fl" style="margin-top:8px"><span class="lbl">דקות</span><input id="cardioMin" inputmode="numeric" placeholder="20"></label><button class="btn v" type="button" data-a="cardioSave" style="margin-top:10px">שמור</button></div>
  ${R.map(r => `<button type="button" class="mealr" data-a="gView" data-v="workout:${r.id}"><b style="flex:1;text-align:start">${esc(r.machine)} · ${N(r.min)} דקות</b><span class="lbl nums">${short(r.date)}</span></button>`).join('')}`;
}

/* ---------- typing and dates ---------- */
document.addEventListener('input', e => {
  if (e.target.id === 'exQ') $('#exRes').innerHTML = exResults(e.target.value.trim());
  if (e.target.id === 'planName' && G.plan) G.plan.name = e.target.value;
});
document.addEventListener('change', e => {
  if (e.target.id !== 'jMove' || !G.select || !G.select.length || !e.target.value) return;
  const d = e.target.value;
  session.workouts.filter(w => G.select.includes(w.id)).forEach(w => putWorkout({ ...w, date: d }));
  G.select = null;
  render();
  toast('הועברו');
});

/* ---------- actions ---------- */
/* a workout's total, counted again with today's rules (two dumbbells, both bar sides + the bar, body weight),
   so old workouts and new ones are counted the same way */
/* under each exercise: how much it adds to the total, and how its weight was counted */
const HOW = { bar: 'מוט: כל צד ×2 + המוט', db: 'משקולת בכל יד ×2', one: 'משקולת אחת, כמו שהוקלד', bw: 'משקל גוף + תוספת', as: 'כמו שהוקלד' };
function countLine(it) {
  const kg = Math.round(volumeOf([it])), each = it.sets.some(x => /^כל /.test(x.side || ''));
  return `<div class="lbl" style="margin-top:2px">נספר בסיכום: <b class="nums">${N(fmt(kg))}</b> ק״ג · ${HOW[loadOf(it.ex)]}${each ? ' · סטים של "כל צד בנפרד" ×2' : ''}</div>`;
}
const volNow = w => w.items && w.items.length ? Math.round(volumeOf(w.items)) : (w.volume || 0);

addActions({
  gTab: v => { G.tab = v; G.view = 'home'; render(); },
  gView: v => { G.view = v; render(); $('#scr').scrollTop = 0; },
  gType: v => { G.start.type = v; render(); },
  gPlace: v => { G.start.place = v; if (v === 'home') G.start.eq = 'משקולות חופשיות'; render(); },
  gEquip: v => { G.start.eq = v; render(); },
  gStart: () => {
    const type = G.start.type || nextType(), suffix = ($('#wSuffix')?.value || '').trim(), date = $('#wDate')?.value || isoToday();
    const T = STYPES.find(x => x[0] === type), eq = G.start.eq;
    startWorkout(type + (suffix ? ' · ' + suffix : ''), date, null, T ? T[3] : 'חזה', eq, type);
    render(); $('#scr').scrollTop = 0;
  },
  gFolder: v => { G.folder = v; render(); },
  gCancel: () => toast(S.active.id ? 'לבטל את השינויים באימון?' : 'לבטל את האימון? מה שרשמת בו יימחק', { action: 'gCancelYes', label: 'כן, בטל' }),
  gCancelYes: () => { stopRest(); letSleep(); S.active = null; profileChanged(); G.view = 'home'; render(); toast('בוטל'); },
  exPage: v => { G.exPage = v; session.sheet = exPageSheet; render(); },
  exToWorkout: v => pickExercise(v),
  exHowTo: v => openFigure(v, ['exPage', v]),
  planEdit: v => {
    const p = v && S.plans[v];
    G.plan = { orig: v || '', name: v || '', folder: p ? p.folder : (G.folder || 'דחיפה'), items: p ? [...p.items] : [] };
    G.view = 'plan'; render(); $('#scr').scrollTop = 0;
  },
  planFolder: v => { G.plan.folder = v; render(); },
  planAddEx: () => openPicker('plan', STYPES.find(t => t[0] === G.plan.folder)?.[3] || 'חזה', null, G.plan.folder),
  planMove: v => { const [j, d] = v.split('|').map(Number), a = G.plan.items, k = j + d; if (k >= 0 && k < a.length) { [a[j], a[k]] = [a[k], a[j]]; render(); } },
  planDel: v => { G.plan.items.splice(+v, 1); render(); },
  planSave: () => {
    const P = G.plan, name = P.name.trim();
    if (!name) { toast('תן שם לאימון'); return; }
    if (!P.items.length) { toast('הוסף לפחות תרגיל אחד'); return; }
    if (P.orig !== name && S.plans[name]) { toast('כבר יש אימון קבוע בשם הזה'); return; }
    const plans = { ...S.plans };
    if (P.orig && P.orig !== name) delete plans[P.orig];
    plans[name] = { folder: P.folder, items: P.items };
    S.plans = plans;
    profileChanged();
    G.folder = P.folder; G.plan = null; G.view = 'home'; G.tab = 'mine';
    render(); toast('נשמר');
  },
  planRemove: () => {
    const plans = { ...S.plans }; delete plans[G.plan.orig]; S.plans = plans; profileChanged();
    G.plan = null; G.view = 'home'; G.tab = 'mine'; render(); toast('נמחק');
  },
  planStart: v => {
    if (S.active) { toast('יש כבר אימון פעיל'); G.view = 'active'; render(); return; }
    const p = S.plans[v], T = STYPES.find(t => t[0] === p.folder);
    startWorkout(v, isoToday(), v, T ? T[3] : 'חזה', G.start.eq, p.folder);
    render(); $('#scr').scrollTop = 0;
  },
  jWeek: v => { G.week = G.week === v ? '' : v; render(); },
  jSelect: () => { G.select = G.select ? null : []; render(); },
  jPick: v => { const a = G.select, i = a.indexOf(v); if (i < 0) a.push(v); else a.splice(i, 1); render(); },
  jDelete: () => { G.select.forEach(dropWorkout); G.select = null; render(); toast('נמחקו'); },
  wEdit: v => {
    if (S.active) { toast('יש אימון פעיל. סיים אותו קודם'); return; }
    editWorkout(session.workouts.find(w => w.id === v)); render(); $('#scr').scrollTop = 0;
  },
  wDelete: v => { dropWorkout(v); G.view = 'home'; G.tab = 'journal'; render(); toast('נמחק'); },
  runSave: () => {
    const km = +($('#runKm')?.value || 0), min = +($('#runMin')?.value || 0);
    if (!km) { toast('כמה ק״מ?'); return; }
    putWorkout({ id: newId(), kind: 'run', date: isoToday(), km, min });
    render(); toast('הריצה נשמרה');
  },
  cardioMachine: v => { G.cardio = v; render(); },
  cardioSave: () => {
    const min = +($('#cardioMin')?.value || 0);
    if (!min) { toast('כמה דקות?'); return; }
    putWorkout({ id: newId(), kind: 'cardio', date: isoToday(), machine: G.cardio, min });
    render(); toast('נשמר');
  }
});
