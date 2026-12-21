/* Long press (or ⋯) on a food line or on a whole meal: change amount, move to another meal,
   move to another day (then pick the meal there), or delete. */
import { S, session, MEALS, dayChanged, todayIso, update } from '../state.js';
import { loadDay, saveDay } from '../cloud.js';
import { kcalOf, isWeight, gramsOf } from '../food.js';
import { esc, N, fmt, ic, addActions, toast } from '../ui.js';
import { openEdit, removeItems } from './addfood.js';

let M = null;   // { kind: 'i' | 'g', meal, idxs, name, step, date, to, factor }
const render = () => session.render();
const items = () => M.idxs.map(i => session.day.meals[M.meal][i]).filter(Boolean);
const dm = iso => `${+iso.slice(8)}.${+iso.slice(5, 7)}`;

/* v: "i|meal|index" for one line, "g|meal|groupId" for a whole meal */
export function openFoodMenu(v) {
  const [kind, meal, key] = v.split('|'), list = session.day.meals[meal] || [];
  const idxs = kind === 'g' ? list.map((x, i) => x.g === key ? i : -1).filter(i => i >= 0) : [+key];
  if (!idxs.length || !list[idxs[0]]) return;
  M = { kind, meal, idxs, name: kind === 'g' ? list[idxs[0]].gn || 'ארוחה' : list[idxs[0]].n, step: 'main', date: session.day.iso, to: meal, factor: 1 };
  session.sheet = menuSheet;
  render();
}

function menuSheet() {
  const its = items(), k = its.reduce((a, x) => a + kcalOf(x), 0);
  const head = `<div class="lbl">${M.kind === 'g' ? `ארוחה · ${N(its.length)} פריטים · ` : ''}${N(fmt(k))} קל׳ · ${esc(M.meal)}</div>`;
  if (M.step === 'meal') return {
    back: ['fmStep', 'main'], title: 'לאיזו ארוחה להעביר?',
    body: `${head}<div class="fm-list">${MEALS.filter(m => m !== M.meal).map(m => `<button type="button" data-a="fmToMeal" data-v="${m}">${m}</button>`).join('')}</div>`
  };
  if (M.step === 'day') return {
    back: ['fmStep', 'main'], title: M.copy ? 'לאן לשכפל?' : 'לאיזה יום להעביר?',
    body: `${head}<div class="fm-days">${(M.copy ? [-1, 0, 1] : [-1, 1]).map(n => { const d = shift(session.day.iso, n); return `<button type="button" class="chip${M.date === d ? ' on' : ''}" data-a="fmDate" data-v="${d}">${n < 0 ? 'יום קודם' : n ? 'יום הבא' : 'אותו יום'} · ${N(dm(d))}</button>`; }).join('')}</div>
    <label class="lbl" style="display:block;margin-top:6px">או בחר תאריך<input id="fmDate" type="date" value="${M.date}" style="display:block;width:100%;margin-top:6px;background:var(--card2);border:1px solid var(--line);border-radius:12px;color:inherit;font:16px Heebo,sans-serif;min-height:46px;padding:0 12px"></label>
    <div class="lbl" style="margin-top:10px">לאיזו ארוחה באותו יום?</div>
    <div class="chips">${MEALS.map(m => `<button type="button" class="chip${M.to === m ? ' on' : ''}" data-a="fmTo" data-v="${m}">${m}</button>`).join('')}</div>`,
    foot: `<button type="button" class="btn v" data-a="${M.copy ? 'fmCopyOk' : 'fmToDay'}">${M.copy ? 'שכפל' : 'העבר'} ל${M.to} · ${N(dm(M.date))}</button>`
  };
  if (M.step === 'save') return {
    back: ['fmStep', 'main'], title: 'שמור כארוחה קבועה',
    body: `${head}<div class="lbl">בפעם הבאה מספיק לכתוב או להגיד את השם, וכל הפריטים נכנסים. אפשר לשנות אחרי.</div>
      <div class="inp"><input id="fmSaveName" value="${esc(M.saveName)}" placeholder="למשל: טוסט נקניק" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:44px;min-width:0"></div>
      <div class="lbl">באיזו תיקייה?</div><div class="chips">${MEALS.map(m => `<button type="button" class="chip${(M.cat || M.meal) === m ? ' on' : ''}" data-a="fmCat" data-v="${m}">${m}</button>`).join('')}</div>
      ${(S.savedMeals || []).some(m => m.name === M.saveName.trim()) ? '<div class="lbl" style="color:#ffb86b">כבר יש ארוחה קבועה בשם הזה. שמירה תחליף אותה.</div>' : ''}`,
    foot: `<button type="button" class="btn v" data-a="fmSaveOk">שמור</button>`
  };
  if (M.step === 'qty') {
    const nk = Math.round(k * M.factor), g0 = Math.round(items().reduce((a, x) => a + gramsOf(x), 0));
    return {
      back: ['fmStep', 'main'], title: 'כמה מהארוחה?',
      body: `${head}
      ${g0 ? `<div class="card fm-g"><div><div class="lbl">כל הארוחה כמו שנרשמה</div><b>${N(fmt(g0))} גרם</b></div>
        <label><span class="lbl">כמה גרם אכלת?</span><input id="fmGrams" type="number" inputmode="numeric" value="${Math.round(g0 * M.factor)}" aria-label="כמה גרם אכלת"></label></div>
        <div class="lbl" style="text-align:center">או לפי חלק מהמנה:</div>` : ''}
      <div class="stp" style="justify-content:center;margin:10px 0"><button type="button" data-a="fmFactor" data-v="-1" aria-label="פחות">−</button><b class="nums" style="font-size:22px;min-width:90px;text-align:center">${M.factor === 1 ? 'כמו שהיה' : M.factor === 0.5 ? 'חצי' : '×' + M.factor}</b><button type="button" data-a="fmFactor" data-v="1" aria-label="יותר">+</button></div>
      <div class="card" style="background:var(--card2);text-align:center"><b class="nums" id="fmKcal" style="font-size:26px">${fmt(nk)}</b><div class="lbl">קלוריות אחרי השינוי</div></div>
      <div class="lbl">כל הפריטים בארוחה משתנים באותו יחס. לשנות פריט אחד, לוחצים עליו.</div>`,
      foot: `<button type="button" class="btn v" data-a="fmQtyOk">עדכן</button>`
    };
  }
  return {
    title: esc(M.name),
    body: `${head}<div class="fm-list">
      <button type="button" data-a="fmQty">${ic('swap')}<span>שנה כמות</span></button>
      <button type="button" data-a="fmCopy">${ic('plus')}<span>${M.kind === 'g' ? 'שכפל את הארוחה' : 'שכפל'}</span></button>
      <button type="button" data-a="fmStep" data-v="meal">${ic('bowl')}<span>העבר לארוחה אחרת</span></button>
      <button type="button" data-a="fmStep" data-v="day">${ic('book')}<span>העבר ליום אחר</span></button>
      <button type="button" data-a="fmSave">${ic('star')}<span>שמור כארוחה קבועה</span></button>
      <button type="button" class="del" data-a="fmDel">${ic('trash')}<span>${M.kind === 'g' ? 'מחק את כל הארוחה' : 'מחק'}</span></button></div>`
  };
}

const shift = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };

/* take the lines out of today's meal; a single line taken out of a meal stops belonging to it */
function takeOut() {
  const list = session.day.meals[M.meal];
  const out = [...M.idxs].sort((a, b) => b - a).map(i => list.splice(i, 1)[0]).filter(Boolean).reverse();
  if (M.kind === 'i') out.forEach(x => { delete x.g; delete x.gn; });
  return out;
}
const done = msg => { M = null; session.sheet = null; if (session.week) session.week.days = {}; render(); toast(msg); };

document.addEventListener('input', e => { if (M && e.target.id === 'fmSaveName') M.saveName = e.target.value; });
document.addEventListener('input', e => { if (M && e.target.id === 'fmDate' && e.target.value) { M.date = e.target.value; render(); } });

addActions({
  fmStep: v => { M.step = v; M.copy = false; if (v === 'day' && M.date === session.day.iso) M.date = shift(session.day.iso, 1); render(); },
  /* a copy of the line or the whole meal, to any day and meal; the original stays where it is */
  fmCopy: () => { M.copy = true; M.date = session.day.iso; M.to = M.meal; M.step = 'day'; render(); },
  async fmCopyOk() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(M.date)) return toast('בחר תאריך');
    const g = 'g' + Date.now().toString(36), its = items().map(x => { const y = structuredClone(x); if (M.kind === 'g') y.g = g; else { delete y.g; delete y.gn; } return y; });
    if (M.date === session.day.iso) { session.day.meals[M.to].unshift(...its); session.open = M.to; dayChanged(); return done(`שוכפל ל${M.to}`); }
    const uid = session.user.uid;
    try {
      const doc = (await loadDay(uid, M.date)) || {};
      const meals = Object.fromEntries(MEALS.map(m => [m, (doc.meals && doc.meals[m]) || []]));
      meals[M.to] = [...its, ...meals[M.to]];
      await Promise.race([saveDay(uid, M.date, { meals }), new Promise(r => setTimeout(r, 1500))]);   // offline: kept on the phone, sent later
    } catch (_) { return toast('לא הצלחתי לשכפל. בדוק חיבור ונסה שוב'); }
    done(`שוכפל ל${M.to} ב־${dm(M.date)}`);
  },
  fmCat: v => { M.saveName = document.getElementById('fmSaveName')?.value ?? M.saveName; M.cat = v; render(); },
  fmSave: () => { M.saveName = M.kind === 'g' ? M.name : ''; M.step = 'save'; render(); setTimeout(() => document.getElementById('fmSaveName')?.focus(), 60); },
  fmSaveOk: () => {
    const name = String(M.saveName || '').trim();
    if (name.length < 2) return toast('תן שם לארוחה');
    const its = items().map(x => { const y = structuredClone(x); delete y.g; delete y.gn; return y; });
    const list = (S.savedMeals || []).filter(m => m.name !== name);
    update({ savedMeals: [{ id: 'm' + Date.now().toString(36), name, cat: M.cat || M.meal, items: its }, ...list].slice(0, 60) });
    done(`נשמר בתיקייה של ${M.cat || M.meal}. בפעם הבאה: "מה אכלת?" ← הארוחות הקבועות שלי`);
  },
  fmQty: () => {
    if (M.kind === 'i') { const { meal, idxs } = M; M = null; openEdit(meal, idxs[0]); return; }
    M.step = 'qty'; M.factor = 1; render();
  },
  fmFactor: v => { const steps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3]; let i = steps.indexOf(M.factor); if (i < 0) i = steps.findIndex(x => x > M.factor) - (+v > 0 ? 1 : 0); M.factor = steps[Math.max(0, Math.min(steps.length - 1, i + +v))]; render(); },
  fmQtyOk: () => {
    for (const x of items()) x.q = isWeight(x.u) ? Math.max(1, Math.round(x.q * M.factor)) : Math.max(0.25, Math.round(x.q * M.factor * 4) / 4);
    dayChanged(); done('הכמות עודכנה');
  },
  fmToMeal: v => {
    const moved = takeOut();
    session.day.meals[v].unshift(...moved);
    session.open = v;
    dayChanged(); done(`הועבר ל${v}`);
  },
  fmDate: v => { M.date = v; render(); },
  fmTo: v => { M.to = v; render(); },
  async fmToDay() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(M.date)) return toast('בחר תאריך');
    if (M.date === session.day.iso) { if (M.to === M.meal) return toast('זה אותו יום ואותה ארוחה'); const moved = takeOut(); session.day.meals[M.to].unshift(...moved); dayChanged(); return done(`הועבר ל${M.to}`); }
    const uid = session.user.uid, its = items().map(x => structuredClone(x));
    if (M.kind === 'i') its.forEach(x => { delete x.g; delete x.gn; });
    try {
      const doc = (await loadDay(uid, M.date)) || {};
      const meals = Object.fromEntries(MEALS.map(m => [m, (doc.meals && doc.meals[m]) || []]));
      meals[M.to] = [...its, ...meals[M.to]];
      await Promise.race([saveDay(uid, M.date, { meals }), new Promise(r => setTimeout(r, 1500))]);   // offline: kept on the phone, sent later
    } catch (_) { return toast('לא הצלחתי להעביר. בדוק חיבור ונסה שוב'); }
    takeOut(); dayChanged();
    done(`הועבר ל${M.to} ב־${dm(M.date)}${M.date > todayIso() ? ' (יום עתידי)' : ''}`);
  },
  fmDel: () => { const { meal, idxs } = M; M = null; session.sheet = null; removeItems(meal, idxs); }
});

/* long press: about half a second on a line or a meal opens the menu; a short tap keeps doing what it did */
let lp = null, swallow = false;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('[data-lp]');
  if (!el) return;
  lp = { x: e.clientX, y: e.clientY, t: setTimeout(() => { lp = null; swallow = true; setTimeout(() => { swallow = false; }, 700); if (navigator.vibrate) navigator.vibrate(15); openFoodMenu(el.dataset.lp); }, 480) };
});
const cancel = () => { if (lp) { clearTimeout(lp.t); lp = null; } };
document.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) cancel(); });
document.addEventListener('pointerup', cancel);
document.addEventListener('pointercancel', cancel);
document.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-lp]')) e.preventDefault(); });

/* typing the grams eaten sets the share of the whole meal; the numbers update in place */
document.addEventListener('input', e => {
  if (!M || M.step !== 'qty' || e.target.id !== 'fmGrams') return;
  const g0 = items().reduce((a, x) => a + gramsOf(x), 0), v = +e.target.value;
  if (!(g0 > 0 && v > 0)) return;
  M.factor = Math.round(v / g0 * 1000) / 1000;
  const k = document.getElementById('fmKcal'); if (k) k.textContent = fmt(Math.round(items().reduce((a, x) => a + kcalOf(x), 0) * M.factor));
});
