/* The workout in progress (kept in the profile as S.active, so it survives closing the app),
   the exercise picker, the rest sheet and the summary at the end. */
import { S, session, profileChanged, putWorkout } from '../state.js';
import { $, esc, N, ic, addActions, toast } from '../ui.js';
import { GROUPS, EQUIP, MUSCLES_OF, normEquip, fitsEquip, volumeOf, volumeParts, exList, exInfo, isoToday, short, setText, lastOf, bestOf, score, sidesFor, sidesOf, newSet, newCurrent, fillFromLast, newId, fmtTime, weakTwice, suggestFor, historyOf, usage, loadOf, LOADS, bodyKg, exKey } from '../gym/model.js';
import { hasFigure, openFigure } from '../gym/figures.js';
import { rest, restFor, startRest, stopRest, adjustRest, wakeSound, whenRestEnds, whenRestChanges, letSleep } from '../gym/rest.js';

export const G = session.gym = session.gym || {};
const W = () => S.active;
const C = () => S.active.cur;
const render = () => session.render();

whenRestEnds(() => { if (session.sheet === restSheet) session.sheet = null; render(); });

/* ---------- start / finish ---------- */
/* type: דחיפה / משיכה / רגליים … decides which muscles show first */
export function startWorkout(name, date, plan, firstGroup, eq, type) {
  wakeSound();
  S.active = { id: null, name, type: type || null, date: date || isoToday(), startedAt: Date.now(), plan: plan || null, done: [], cur: newCurrent(firstGroup, eq), edit: null };
  const p = plan && S.plans[plan];
  if (p && p.items[0]) { const c = C(); c.ex = p.items[0]; c.g = exInfo(c.ex).g || c.g; fillFromLast(c); }
  profileChanged();
  G.view = 'active';
  session.tab = 'workout';
}

/* open a finished workout for editing */
export function editWorkout(w) {
  S.active = {
    id: w.id, name: w.name, date: w.date, plan: null, edit: null, cur: newCurrent(),
    done: w.items.map(it => ({ ex: it.ex, note: it.note || '', sets: it.sets.map(x => ({ ...newSet(), ...x, subs: [...(x.subs || [])] })) }))
  };
  profileChanged();
  G.view = 'active';
}

function finishWorkout() {
  const A = W(), c = A.cur;
  if (c.ex && c.sets.some(s => +s.r > 0)) saveExercise(true);     // also an exercise opened again for a change
  const items = A.done.map(it => ({
    ex: it.ex, note: it.note || '',
    sets: it.sets.filter(s => +s.r > 0).map(s => ({ w: s.w, r: s.r, side: s.side, note: s.note, subs: (s.subs || []).filter(x => +x.r > 0) }))
  })).filter(it => it.sets.length);
  /* records: the best set of an exercise beat the best set ever done before */
  const records = [];
  for (const it of items) {
    const before = bestOf(it.ex), now = it.sets.reduce((m, x) => score(x) > score(m) ? x : m, it.sets[0]);
    if (before && score(now) > score(before)) records.push({ ex: it.ex, before: setText(before), now: setText(now) });
  }
  const minutes = A.startedAt && !A.id ? Math.max(1, Math.round((Date.now() - A.startedAt) / 60000)) : null;
  const wasEdit = !!A.id;
  stopRest(); letSleep();
  S.active = null;
  profileChanged();
  if (!items.length) { G.view = 'home'; render(); toast('האימון בוטל, לא נרשם אף סט'); return; }
  const w = { id: A.id || newId(), kind: 'strength', name: A.name, date: A.date, items, volume: Math.round(volumeOf(items)) };
  if (minutes) w.minutes = minutes;
  putWorkout(w);
  if (wasEdit) { G.view = 'workout:' + w.id; render(); toast('האימון עודכן'); return; }
  G.view = 'home';
  G.summary = { w, records };
  session.sheet = summarySheet;
  render();
  if (records.length) setTimeout(confetti, 200);
}

function saveExercise(silent) {
  const A = W(), c = A.cur;
  if (!c.ex) { toast('בחר תרגיל קודם'); return false; }
  if (!c.sets.some(s => +s.r > 0)) { toast('רשום חזרות לפחות בסט אחד'); return false; }
  const item = { ex: c.ex, note: c.note, sets: c.sets.map(s => ({ ...s, subs: [...s.subs] })) };
  const before = bestOf(c.ex), now = item.sets.filter(s => +s.r > 0).reduce((m, x) => !m || score(x) > score(m) ? x : m, null);
  const record = before && now && score(now) > score(before);
  if (A.edit != null) A.done[A.edit] = item; else A.done.push(item);
  A.edit = null;
  /* with a fixed workout, the next exercise not done yet comes up by itself */
  const p = A.plan && S.plans[A.plan];
  const next = p ? p.items.find(x => !A.done.some(d => d.ex === x)) || '' : '';
  A.cur = newCurrent(next ? exInfo(next).g : c.g, c.eq);
  if (next) { A.cur.ex = next; fillFromLast(A.cur); }
  profileChanged();
  if (!silent) { toast(record ? `שיא חדש ב${item.ex}!` : 'התרגיל נשמר'); if (!rest) startRest(restFor(item.ex)); }   // a rest already running keeps going
  return true;
}

const confetti = () => {
  const el = document.createElement('div');
  el.className = 'conf';
  el.innerHTML = Array.from({ length: 40 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${['#9d8cff', '#ff7ab6', '#5fd0ff', '#6fe3b4'][i % 4]};animation-delay:${(i % 10) * .05}s"></i>`).join('');
  $('#app').appendChild(el);
  setTimeout(() => el.remove(), 2200);
};

/* ---------- the screen ---------- */
/* the rest clock can be dragged anywhere on the screen; where you leave it, it stays */
const pillPos = () => { const p = S.restPos; return p ? `style="inset-inline-start:auto;left:${(p.x * 100).toFixed(1)}%;bottom:${Math.round(p.b)}px;transform:translateX(-50%)"` : ''; };
/* the workouts arrive a moment after opening: an exercise picked before that gets its "last time" now */
export function refreshAfterLoad() {
  const A = S.active; if (!A || !A.cur || !A.cur.ex) return false;
  const typed = A.cur.sets.some(s => +s.r > 0 || +s.w > 0);
  if (!typed && lastOf(A.cur.ex)) { fillFromLast(A.cur); profileChanged(); }
  return true;
}
/* the rest clock appears when a rest starts and disappears when it ends */
whenRestChanges(() => { const slot = document.getElementById('restSlot'); if (slot) slot.innerHTML = rest ? restPill() : ''; });
/* how the weight of this exercise is counted, in one line; an exercise of his own asks once */
function loadNote(ex) {
  const info = exInfo(ex), L = loadOf(ex);
  if (info.e === 'שלי' && !info.load) return `<div class="load-q"><div class="lbl">איך לספור את המשקל בתרגיל הזה?</div><div class="chips">${LOADS.map(([k, t]) => `<button type="button" class="chip sm4" data-a="wLoad" data-v="${k}">${t}</button>`).join('')}</div></div>`;
  if (L === 'bar') return `<div class="lbl load-l">מוט: מקלידים כמה יש בכל צד. בסיכום נספרים שני הצדדים ועוד המוט (${N(S.barKg ?? 20)} ק״ג)</div>`;
  if (L === 'db') return `<div class="lbl load-l">מקלידים משקולת אחת. "שתי ידיים" נספר פעמיים בסיכום</div>`;
  if (L === 'bw') return `<div class="lbl load-l">משקל גוף: מקלידים רק תוספת (חגורה, אפוד), או משאירים ריק. בסיכום נספר ${bodyKg() ? `גם משקל הגוף שלך (${N(bodyKg())} ק״ג)` : 'גם משקל הגוף, אחרי שקילה ראשונה'}</div>`;
  return '';
}
const restPill = () => `<button type="button" class="rpill" data-a="wRest" aria-label="מנוחה. אפשר לגרור" ${pillPos()}>${ic('clock')}<b class="nums" id="restSmall">${fmtTime(rest ? Math.max(rest.left, 0) : S.restDef)}</b></button>`;

export function activeView() {
  const A = W(), c = A.cur, info = c.ex ? exInfo(c.ex) : null, last = c.ex ? lastOf(c.ex) : null, sides = sidesOf(c.g, c.ex ? loadOf(c.ex) : 'as');
  const plan = A.plan && S.plans[A.plan];
  return `<div class="hd"><button class="ib" type="button" data-a="gView" data-v="home" aria-label="חזרה">${ic('back')}</button><div style="flex:1"><small>${N(short(A.date))} · ${A.id ? 'עריכת אימון' : 'אימון פעיל'}</small><input id="wName" class="tin" value="${esc(A.name)}" aria-label="שם האימון"></div><span id="restSlot">${rest ? restPill() : ''}</span></div>
  ${plan ? `<div class="card"><div class="lbl">האימון הקבוע: ${esc(A.plan)}</div><div class="chips" style="margin-top:6px">${plan.items.map((x, j) => { const done = A.done.some(d => d.ex === x); return `<button type="button" class="chip${c.ex === x ? ' on' : ''}${done ? ' dn3' : ''}" data-a="wLoadEx" data-v="${esc(x)}">${done ? ic('check') : ''}${N((j + 1) + '.')} ${esc(x)}</button>`; }).join('')}</div></div>` : ''}
  ${musclePanel(A, c)}
  <div class="card">
    <div class="lbl">תרגיל</div><div class="pickl"><button type="button" class="pickb" data-a="pickOpen" data-v="cur"><span>${c.ex ? esc(c.ex) : 'בחר תרגיל'}</span><span>▾</span></button>${c.ex && hasFigure(c.ex) ? `<button type="button" class="ib vid" data-a="wHowTo" aria-label="סרטון: איך עושים">${ic('video')}</button>` : ''}<button type="button" class="ib" data-a="pickOpen" data-v="new" aria-label="תרגיל חדש">${ic('plus')}</button></div>
    ${info && !hasFigure(c.ex) ? `<div class="lbl" style="margin-top:8px">${esc(info.e)}${info.i ? ' · ' + esc(info.i) : ''}</div>` : ''}
    ${c.ex ? lastCard(c, last) : ''}
    ${c.ex ? loadNote(c.ex) : ''}
    <div class="shead"><span>סט</span><span>${c.ex && loadOf(c.ex) === 'bar' ? 'בכל צד' : c.ex && loadOf(c.ex) === 'db' ? 'משקולת אחת' : c.ex && loadOf(c.ex) === 'bw' ? 'תוספת' : 'משקל'}</span><span>חזרות</span><span></span></div>
    ${c.sets.map((s, j) => `<div class="setc"><div class="setg"><span class="n">${j + 1}</span><input data-set="${j}|w" inputmode="decimal" value="${esc(s.w)}" placeholder="ק״ג" aria-label="משקל"><input data-set="${j}|r" inputmode="numeric" value="${esc(s.r)}" placeholder="${s.rTarget ? 'יעד ' + s.rTarget : 'חזרות'}" aria-label="חזרות"><button type="button" class="ib sm3" data-a="wDelSet" data-v="${j}" aria-label="מחק סט">${ic('x')}</button></div>
      <div class="chips" style="margin-top:6px">${sides.map(o => `<button type="button" class="chip sm4${(sides.includes(s.side) ? s.side : sides[0]) === o ? ' on' : ''}" data-a="wSide" data-v="${j}|${o}">${o}</button>`).join('')}<button type="button" class="chip sm4${s.open ? ' on' : ''}" data-a="wNoteOpen" data-v="${j}">הערה / תת־סט</button></div>
      ${s.open ? `<div class="subbox"><input data-set="${j}|note" value="${esc(s.note)}" placeholder="הערה לסט" class="subin"><div class="lbl">תת־סט: שינוי משקל בתוך הסט</div>${(s.subs.length ? s.subs : [{ w: '', r: '' }]).map((x, k) => `<div class="subg"><input data-sub="${j}|${k}|w" inputmode="decimal" value="${esc(x.w)}" placeholder="ק״ג" aria-label="משקל בתת־סט"><input data-sub="${j}|${k}|r" inputmode="numeric" value="${esc(x.r)}" placeholder="חזרות" aria-label="חזרות בתת־סט"></div>`).join('')}<button type="button" class="chip sm4" data-a="wAddSub" data-v="${j}">${ic('plus')} עוד תת־סט</button></div>` : ''}</div>`).join('')}
    <div class="grid2" style="margin-top:8px"><button type="button" class="btn" data-a="wAddSet" style="min-height:44px">${ic('plus')} הוסף סט</button><button type="button" class="btn" data-a="wAddSame" style="min-height:44px">${ic('plus')} סט עם אותו משקל</button></div>
    <label class="fl" style="margin-top:8px"><span class="lbl">הערה לתרגיל</span><input id="wExNote" value="${esc(c.note)}" placeholder="לא חובה"></label>
    <div style="display:grid;grid-template-columns:2fr 1fr;gap:8px;margin-top:10px"><button class="btn v" type="button" data-a="wSaveEx">${A.edit != null ? 'עדכן תרגיל' : 'שמור תרגיל'}</button><button class="btn" type="button" data-a="wFinish">${A.id ? 'שמור שינויים' : 'סיים אימון'}</button></div>
  </div>
  ${A.done.length ? `<div class="lbl">נשמרו באימון הזה</div>${A.done.map((d, j) => `<button type="button" class="mealr" data-a="wEditDone" data-v="${j}"><div style="flex:1;text-align:start"><b style="display:block">${esc(d.ex)}</b><span class="lbl nums">${esc(d.sets.filter(s => +s.r > 0).map(setText).join(' | '))}</span></div><span class="chip">עריכה</span></button>`).join('')}` : ''}`;
}

/* muscles of this workout's type first, the rest under "עוד"; equipment below, all in one box */
function musclePanel(A, c) {
  /* a workout started before types were kept: take the type from its name ("דחיפה · ...") */
  const type = A.type || Object.keys(MUSCLES_OF).find(t => A.name.startsWith(t));
  const main = MUSCLES_OF[type] || GROUPS;
  const first = main.includes(c.g) ? main : [...main, c.g];
  const rest = GROUPS.filter(g => !first.includes(g));
  const btn = g => `<button type="button" class="${c.g === g ? 'on' : ''}" data-a="wGroup" data-v="${g}">${g}</button>`;
  return `<div class="card" style="padding:12px">
    <div class="lbl" style="margin-bottom:6px">שריר</div>
    <div class="seg">${first.map(btn).join('')}${rest.length ? `<button type="button" data-a="wMoreMuscles" aria-expanded="${!!G.moreMuscles}">${G.moreMuscles ? 'פחות ▴' : 'עוד ▾'}</button>` : ''}</div>
    ${G.moreMuscles && rest.length ? `<div class="seg" style="margin-top:6px">${rest.map(btn).join('')}</div>` : ''}
    <div class="lbl" style="margin:10px 0 6px">ציוד</div>
    <div class="seg">${EQUIP.map(([k, t]) => `<button type="button" class="${normEquip(c.eq) === k ? 'on' : ''}" data-a="wEquip" data-v="${k}">${t}</button>`).join('')}</div>
  </div>`;
}

/* ---------- picker (also used by the fixed-workout editor) ---------- */
/* in a workout the list follows the muscle and equipment already chosen on the screen;
   for a fixed workout only the muscles of its folder are offered */
export function openPicker(forWhat, group, eq, folder) {
  G.pick = { for: forWhat, q: '', g: group || 'חזה', eq: forWhat === 'plan' ? null : normEquip(eq), folder: folder || null };
  session.sheet = pickerSheet;
  render();
  if (forWhat === 'new') setTimeout(() => $('#exNew')?.focus(), 60);
}

const pickList = () => {
  const { q, g, eq } = G.pick, t = q.trim();
  /* the chosen equipment first (free weights: dumbbells and bars), then the rest (body weight) */
  const eqRank = x => !eq || x.e === 'שלי' || x.e === normEquip(eq) ? 0 : 1;
  const U = usage(), L = exList().filter(x => t ? x.n.includes(t) : x.g === g && (!eq || fitsEquip(x, eq)))
    .map((x, i) => [x, i]).sort((a, b) => (U[exKey(b[0].n)] || 0) - (U[exKey(a[0].n)] || 0) || eqRank(a[0]) - eqRank(b[0]) || a[1] - b[1]).map(a => a[0]);
  return L.map(x => `<button type="button" data-a="pickEx" data-v="${esc(x.n)}"><span>${esc(x.n)}<small>${esc(x.g)} · ${esc(x.e)}</small></span><span style="color:var(--vi)">${ic('plus')}</span></button>`).join('') || '<div class="lbl">לא נמצא. אפשר להוסיף תרגיל משלך למטה.</div>';
};

function pickerSheet() {
  const P = G.pick;
  const plan = P.for === 'plan', muscles = MUSCLES_OF[P.folder] || GROUPS;
  const eqName = P.eq ? (EQUIP.find(e => e[0] === P.eq) || [])[1] : '';
  return {
    title: plan ? 'בחר תרגיל' : `${P.g}${eqName ? ' · ' + eqName : ''}`,
    body: `<div class="inp"><span>${ic('search')}</span><input id="pickQ" value="${esc(P.q)}" placeholder="חפש תרגיל" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:36px"></div>
    ${plan && muscles.length > 1 ? `<div class="seg">${muscles.map(g => `<button type="button" class="${P.g === g ? 'on' : ''}" data-a="pickGroup" data-v="${g}">${g}</button>`).join('')}</div>` : ''}
    <div class="sug" id="pickList">${pickList()}</div>
    <div class="lbl">תרגיל חדש</div><div class="inp"><input id="exNew" placeholder="שם התרגיל" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:36px"><button type="button" class="chip on" data-a="pickCustom">הוסף ל${esc(P.g)}</button></div>`
  };
}

let onPick = null;   // set by the fixed-workout editor
export const whenPicked = fn => { onPick = fn; };

export function pickExercise(name) {
  session.sheet = null;
  if (G.pick.for === 'plan' && onPick) { onPick(name); render(); return; }
  if (!S.active) startWorkout('אימון חופשי', isoToday(), null, exInfo(name).g);
  let c = C();
  const typed = c.ex && c.sets.some(s => +s.r > 0 || +s.w > 0);
  if (typed && c.ex !== name) {
    if (G.pick.for === 'cur') {            // "change exercise" with sets already typed: the sets stay, only the exercise changes
      c.ex = name; c.g = exInfo(name).g || c.g;
      profileChanged(); G.view = 'active'; session.tab = 'workout'; render(); toast('התרגיל הוחלף, הסטים נשארו'); return;
    }
    keepCurrent(); c = C();                 // a new exercise: what was typed is saved first, never lost
  }
  c.ex = name; c.g = exInfo(name).g || c.g; fillFromLast(c);
  W().edit = null;
  profileChanged();
  G.view = 'active'; session.tab = 'workout';
  render();
}

/* ---------- rest sheet ---------- */
function restSheet() {
  const ex = S.active && C().ex;
  return {
    title: 'מנוחה',
    body: `<div style="text-align:center"><div class="nums" id="restBig" style="font-size:56px;font-weight:800;line-height:1.1">${fmtTime(Math.max(rest ? rest.left : restFor(ex), 0))}</div><div class="lbl">${rest ? 'מתוך ' + fmtTime(rest.total) : 'מתחיל לבד כשרושמים תוצאה בסט'}</div></div>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px"><button class="btn" type="button" data-a="restAdj" data-v="-15">${N('−15')} שניות</button><button class="btn" type="button" data-a="restAdj" data-v="15">${N('+15')} שניות</button></div>
    <div class="lbl">זמן קבוע ${ex ? 'ל' + esc(ex) : 'למנוחה'}</div><div class="chips">${[60, 90, 120, 150, 180, 240].map(t => `<button type="button" class="chip${restFor(ex) === t ? ' on' : ''}" data-a="restSet" data-v="${t}">${N(fmtTime(t))}</button>`).join('')}</div>`,
    foot: `<div class="grid2"><button class="btn" type="button" data-a="restGo">התחל עכשיו</button><button class="btn" type="button" data-a="restSkip">דלג</button></div>`
  };
}

/* how was it: for the whole workout, and for each exercise */
export const feelBtns = (id, idx, cur) => `<div class="feel"><button type="button" class="fw${cur === 'weak' ? ' on' : ''}" data-a="wFeel" data-v="${id}|${idx}|weak">היה חלש</button><button type="button" class="fg${cur === 'good' ? ' on' : ''}" data-a="wFeel" data-v="${id}|${idx}|good">היה טוב מאוד</button></div>`;
export function feelBlock(w) {
  return `<div class="card" style="background:var(--card2)"><b>איך היה האימון?</b><div class="lbl">לכל האימון, או לכל תרגיל לחוד. מה שסומן ״חלש״ לא נכנס ל״פעם שעברה״.</div>${feelBtns(w.id, -1, w.feel || '')}
    ${w.items.map((it, i) => { const q = it.feel === 'weak' || (!it.feel && w.feel === 'weak') ? weakTwice(it.ex) : null;
      return `<div class="feel-ex"><span>${esc(it.ex)}</span>${feelBtns(w.id, i, it.feel || '')}${q ? `<div class="feel-tip"><b>פעמיים ברצף זה היה חלש.</b> ${q.to ? `בפעם הבאה כדאי להתחיל ב־${N(q.to)} ק״ג במקום ${N(q.from)}, ולעלות חזרה לאט.` : 'בפעם הבאה כדאי קצת פחות חזרות או גרסה קלה יותר.'}</div>` : ''}</div>`; }).join('')}</div>`;
}

/* last time, set by set, and what to aim for today */
const fmtR = r => (Math.round(+r * 2) / 2).toString();
function lastCard(c, last) {
  if (!last) return `<div class="lc"><div class="lc-h"><b>פעם ראשונה בתרגיל הזה</b></div><div class="lbl">אחרי האימון הזה תופיע כאן הפעם הקודמת, והמלצה לפעם הבאה.</div></div>`;
  const sug = suggestFor(c.ex), hist = historyOf(c.ex), skipped = hist[0] && hist[0].date !== last.date, onlyWeak = last.feel === 'weak';
  return `<div class="lc"><div class="lc-h"><b>פעם קודמת</b><small class="nums">${short(last.date)}</small>${skipped ? '<small class="lc-w">(הפעם החלשה לא נספרת)</small>' : onlyWeak ? '<small class="lc-w">(סומנה כחלשה)</small>' : ''}</div>
    <div class="lc-sets">${last.sets.filter(x => +x.r || +x.w).map((x, j) => `<span><small>סט ${j + 1}</small><b class="nums">${fmtR(x.r || 0)}</b><em>חזרות</em><em class="lc-kg">${x.w ? N(x.w) + ' ק״ג' : 'משקל גוף'}</em>${(x.subs || []).filter(y => +y.r).map(y => `<em class="lc-sub">ואז ${N(fmtR(y.r))} × ${y.w ? N(y.w) + ' ק״ג' : 'גוף'}</em>`).join('')}</span>`).join('')}</div>
    ${sug ? `<div class="lc-s ${sug.tone}"><div><small>היום כדאי</small><b>${sug.w ? `${N(sug.w)} ק״ג <span style="color:var(--mute);font-weight:400">·</span> ` : ''}${N(sug.r)} חזרות</b><p>${esc(sug.why)}</p></div><button type="button" class="chip on" data-a="wUseSug">מלא</button></div>` : ''}</div>`;
}

function summarySheet() {
  const { w, records } = G.summary, sets = w.items.reduce((a, b) => a + b.sets.length, 0);
  const tile = (v, t) => `<div class="card" style="background:var(--card2);text-align:center;padding:12px"><b class="nums" style="font-size:20px">${v}</b><div class="lbl">${t}</div></div>`;
  return {
    title: 'כל הכבוד, סיימת',
    body: `<div style="text-align:center"><div style="font-size:24px;font-weight:800">${esc(w.name)}</div></div>
    <div class="hero" style="text-align:center"><div class="lbl" style="color:#c9c1e6">סך הכל הרמת</div><div style="font-size:34px;font-weight:800">${N(volumeParts(w.volume)[0])} ${volumeParts(w.volume)[1]}</div></div>
    <div class="grid3">${tile(w.items.length, 'תרגילים')}${tile(sets, 'סטים')}${tile(w.minutes || '—', 'דקות')}</div>
    ${records.length ? `<div class="card" style="background:var(--card2)"><div style="display:flex;align-items:center;gap:8px;font-weight:800;color:#ffd27a">${ic('star')} ${records.length === 1 ? 'שברת שיא' : `שברת ${N(records.length)} שיאים`}</div>${records.map(r => `<div class="it"><div class="tx"><b>${esc(r.ex)}</b><small>קודם ${N(r.before)}</small></div><em class="nums">${esc(r.now)}</em></div>`).join('')}</div>` : '<div class="lbl" style="text-align:center">הפעם בלי שיא חדש. ממשיכים.</div>'}
    ${feelBlock(w)}
    <div class="lbl" style="text-align:center">האימון נשמר ביומן.</div>`,
    foot: `<button class="btn v" type="button" data-a="closeSheet">סגור</button>`
  };
}

/* ---------- typing: saved without redrawing; the first number typed in a set starts the rest ---------- */
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'pickQ') { G.pick.q = t.value; $('#pickList').innerHTML = pickList(); return; }
  if (!S.active) return;
  if (t.id === 'wName') { S.active.name = t.value; profileChanged(); return; }
  if (t.id === 'wExNote') { C().note = t.value; profileChanged(); return; }
  if (t.dataset.set) {
    const [j, f] = t.dataset.set.split('|'), s = C().sets[+j];
    s[f] = t.value;
    if ((f === 'r' || f === 'w') && t.value && !s.restStarted && C().ex && S.autoRest !== false) {
      s.restStarted = true; wakeSound(); if (!rest) startRest(restFor(C().ex));   // never restarts a running rest
    }
    profileChanged();
    return;
  }
  if (t.dataset.sub) {
    const [j, k, f] = t.dataset.sub.split('|'), s = C().sets[+j];
    while (s.subs.length <= +k) s.subs.push({ w: '', r: '' });
    s.subs[+k][f] = t.value;
    profileChanged();
  }
});

/* ---------- actions ---------- */
const autoRest = () => { if (!rest && C().ex && S.autoRest !== false) startRest(restFor(C().ex)); };
const change = fn => v => { fn(v); profileChanged(); render(); };

addActions({
  wHowTo: () => openFigure(C().ex),
  wUseSug: () => {
    const c = C(), sug = suggestFor(c.ex);
    if (!sug) return;
    c.sets.forEach(x => { if (!+x.r) { if (sug.w) x.w = sug.w; x.rTarget = sug.r; } });
    render(); toast(`מילאתי ${sug.w ? sug.w + ' ק״ג' : ''} בכל הסטים. היעד: ${sug.r} חזרות`);
  },
  wFeel: v => {
    const [id, i, val] = v.split('|'), w = session.workouts.find(x => x.id === id);
    if (!w) return;
    const t = +i < 0 ? w : w.items[+i];
    t.feel = t.feel === val ? '' : val;
    if (!t.feel) delete t.feel;
    putWorkout(w);
    if (G.summary && G.summary.w.id === id) G.summary.w = w;
    render();
  },
  wRest: () => { wakeSound(); session.sheet = restSheet; render(); },
  wLoadEx: change(v => {
    const A = W();
    if (C().ex === v) return;
    const d = A.done.findIndex(x => x.ex === v);
    if (d >= 0) { loadDone(d); return; }
    if (C().ex && C().sets.some(s => +s.r > 0)) keepCurrent();
    A.cur = newCurrent(exInfo(v).g, C().eq); A.cur.ex = v; fillFromLast(A.cur); A.edit = null;
  }),
  wGroup: change(v => { C().g = v; G.moreMuscles = false; }),
  wMoreMuscles: () => { G.moreMuscles = !G.moreMuscles; render(); },
  wEquip: change(v => { C().eq = v; }),
  wLoad: v => { const ex = C().ex; S.customEx = (S.customEx || []).map(x => x.n === ex ? { ...x, load: v } : x); profileChanged(); render(); },
  /* the choice is kept for this exercise: the next sets now, and the next time it is done */
  wSide: change(v => { const [j, o] = v.split('|'), c = C(), was = c.sets[+j].side || '';
    c.sets.forEach((x, i) => { if (i === +j || (i > +j && (x.side || '') === was)) x.side = o; });
    if (c.ex) S.exSide = { ...(S.exSide || {}), [exKey(c.ex)]: o }; }),
  wNoteOpen: change(v => { const s = C().sets[+v]; s.open = !s.open; if (s.open && !s.subs.length) s.subs.push({ w: '', r: '' }); }),
  wAddSub: change(v => { C().sets[+v].subs.push({ w: '', r: '' }); }),
  wDelSet: change(v => { const a = C().sets; if (a.length > 1) a.splice(+v, 1); }),
  wAddSet: change(() => { C().sets.push(newSet()); autoRest(); }),
  wAddSame: change(() => { const a = C().sets; a.push(newSet(a[a.length - 1])); autoRest(); }),
  wSaveEx: () => { if (saveExercise(false)) render(); },
  wEditDone: change(v => loadDone(+v)),
  wFinish: () => finishWorkout(),
  pickOpen: v => openPicker(v, S.active ? C().g : 'חזה', S.active ? C().eq : null),
  pickGroup: v => { G.pick.g = v; G.pick.q = ''; render(); },
  pickEx: v => pickExercise(v),
  pickCustom: () => {
    const n = ($('#exNew')?.value || '').trim();
    if (!n) { toast('כתוב שם לתרגיל'); return; }
    if (!exList().some(x => x.n === n)) { S.customEx = [...(S.customEx || []), { g: G.pick.g, n, e: 'שלי', i: '' }]; profileChanged(); }
    pickExercise(n);
  },
  restAdj: v => { if (rest) adjustRest(+v); else { S.restDef = Math.max(15, S.restDef + +v); profileChanged(); render(); } },
  restSet: v => {
    const ex = S.active && C().ex;
    if (ex) S.restEx = { ...(S.restEx || {}), [ex]: +v }; else S.restDef = +v;
    profileChanged();
    if (rest) { rest.left = +v; rest.total = +v; }
    toast(`נשמר: ${fmtTime(+v)}${ex ? ' ל' + ex : ''}`);
    render();
  },
  restGo: () => { wakeSound(); startRest(S.active && C().ex ? restFor(C().ex) : S.restDef); session.sheet = null; render(); },
  restSkip: () => { stopRest(); session.sheet = null; render(); }
});

/* the exercise on screen, saved before another one takes its place (sets with reps only; an empty one is dropped) */
function keepCurrent() {
  const A = W(), c = A.cur;
  if (c.ex && c.sets.some(s => +s.r > 0)) { saveExercise(true); return true; }
  A.cur = newCurrent(c.g, c.eq); A.edit = null;
  return false;
}
function loadDone(i) {
  const A = W();
  const ex = A.done[i] && A.done[i].ex;
  if (A.cur.ex && A.cur.ex !== ex && A.cur.sets.some(s => +s.r > 0)) { keepCurrent(); i = A.done.findIndex(x => x.ex === ex); if (i < 0) return; }
  const d = A.done[i];
  A.cur = { g: exInfo(d.ex).g || 'חזה', eq: normEquip(exInfo(d.ex).e), ex: d.ex, note: d.note || '', sets: d.sets.map(s => ({ ...s, subs: [...(s.subs || [])], open: !!(s.note || (s.subs || []).length) })) };
  A.edit = i;
}

let drag = null, dragged = false;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.rpill');
  if (!el) return;
  const r = el.getBoundingClientRect();
  drag = { el, sx: e.clientX, sy: e.clientY, cx: r.left + r.width / 2, by: window.innerHeight - r.bottom, moved: false };
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) < 8) return;
  drag.moved = true;
  const W = window.innerWidth, H = window.innerHeight, half = drag.el.offsetWidth / 2 + 8, x = Math.min(W - half, Math.max(half, drag.cx + dx)), b = Math.min(H - 140, Math.max(70, drag.by - dy));
  Object.assign(drag.el.style, { insetInlineStart: 'auto', left: x + 'px', bottom: b + 'px', transform: 'translateX(-50%)' });
  drag.x = x / W; drag.b = b;
  e.preventDefault();
}, { passive: false });
document.addEventListener('pointerup', () => {
  if (drag && drag.moved) { dragged = true; S.restPos = { x: drag.x, b: drag.b }; profileChanged(); setTimeout(() => { dragged = false; }, 300); }
  drag = null;
});
document.addEventListener('click', e => { if (dragged && e.target.closest('.rpill')) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
