/* Adding food: a sheet that rises from the bottom.
   type → (split into items) → items → edit one item → (change kind) → save to a meal.
   The same sheet edits an item that is already saved (opened from the home screen). */
import { S, session, MEALS, update, dayChanged } from '../state.js';
import { serverOn, call, toBase64, shrinkPhoto } from '../server.js';
import { startScan, stopScan, readPhoto, findProduct, keepProduct, productItem, readLabel, validCode } from './barcode.js';
import { aiItem, search, parse, makeItem, setUnitPrefs, retype, vagueAsk, setMyFoods, foodKey, unitsFor, setFavs, unitsOf, isWeight, setUnit, setKind, kindsOf, kcalOf, macroOf, gramsOf, labelOf, foodById, isolate, nameOf } from '../food.js';
import { $, esc, N, ic, fmt, addActions, toast } from '../ui.js';

let add = null;   // { step, text, items, meal, ed, editing: {meal, idx} | null }

export function autoMeal() {
  const h = new Date().getHours(), m = S.mealH || { b: 11, l: 16, d: 22 }, start = S.dayStart || 0;
  if (h < Math.max(4, start)) return 'ביניים';
  return h < m.b ? 'בוקר' : h < m.l ? 'צהריים' : h < m.d ? 'ערב' : 'ביניים';
}

/* a new item goes on top of the list, so its amount can be changed without scrolling down */
const addTop = (...xs) => add.items.unshift(...xs);
let draft = null;   // a list closed with ✕ before saving: comes back the next time the screen opens
export function openAdd(meal, focus = true) {
  setUnitPrefs(S.unitPref); setMyFoods(S.myFoods); setFavs(S.favs);
  if (draft && draft.items.length && Date.now() - draft.at < 6 * 3600e3) {
    add = { ...draft.add, step: 'items', editing: null }; if (meal) add.meal = meal; draft = null;
    session.sheet = addSheet; session.onSheetClose = sheetX; session.render();
    toast('החזרתי את מה שהתחלת. אפשר להמשיך או למחוק');
    return;
  }
  draft = null;
  add = { step: 'type', text: '', items: [], meal: meal || autoMeal(), ed: 0, editing: null };
  session.onSheetClose = sheetX;
  session.sheet = addSheet;
  session.render();
  if (focus) setTimeout(() => $('#addq')?.focus(), 60);
}

/* ✕ on an inner screen goes back to the list; ✕ on the list keeps it for next time (it is not lost) */
function sheetX() {
  if (!add || session.sheet !== addSheet) return true;
  if (add.editing) { stopScan(); return true; }
  if (['edit', 'kind', 'saved', 'bc'].includes(add.step) || (add.step === 'scan' && add.items.length)) { stopScan(); add.step = add.items.length ? 'items' : 'type'; rerender(); return false; }
  if (add.step === 'scan') { stopScan(); add.step = 'type'; rerender(); return false; }
  stopRec(true); stopScan();
  if (add.items.some(x => !x.unknown)) { draft = { add: structuredClone(add), items: add.items, at: Date.now() }; toast('הרשימה נשמרה בצד. תפתח שוב כדי להמשיך'); }
  add = null; session.onSheetClose = null;
  return true;
}
export function openEdit(meal, idx) {
  session.onSheetClose = sheetX;
  add = { step: 'edit', text: '', items: [structuredClone(session.day.meals[meal][idx])], meal, ed: 0, editing: { meal, idx } };
  session.sheet = addSheet;
  session.render();
}

const close = () => { stopRec(true); stopScan(); add = null; draft = null; session.onSheetClose = null; session.sheet = null; session.render(); };
const rerender = () => session.render();
const totalK = items => items.reduce((a, x) => a + (x.unknown ? 0 : kcalOf(x)), 0);

/* ---------- the sheet ---------- */
function addSheet() {
  const a = add;
  if (a.step === 'edit') return editStep(a);
  if (a.step === 'kind') return kindStep(a);
  if (a.step === 'items') return itemsStep(a);
  if (a.step === 'saved') return savedStep(a);
  if (a.step === 'scan') return scanStep(a);
  if (a.step === 'bc') return bcStep(a);
  return typeStep(a);
}

/* ---------- barcode: scanning, and a product that is not known yet ---------- */
function scanStep(a) {
  const busy = a.bcBusy;
  return {
    back: ['adToType'], title: 'סריקת ברקוד',
    body: busy ? `<div class="ai-busy"><span class="spin"></span>${esc(busy)}</div>`
      : `<div class="bc-cam">${a.camErr ? `<div class="bc-noc">${esc(a.camErr)}</div>` : `<video id="bcVid" playsinline muted></video><div class="bc-frame"></div>`}</div>
      <div class="lbl" style="text-align:center">${a.camErr ? 'אפשר לצלם את הברקוד או להקליד את המספר שמתחתיו' : 'כוון את המצלמה לברקוד. הוא נקרא לבד'}</div>
      ${a.bcErr ? `<div class="wq-err">${esc(a.bcErr)}</div>` : ''}
      <label class="btn" style="min-height:44px">${ic('cam')} צלם את הברקוד<input id="bcPhoto" type="file" accept="image/*" hidden></label>
      <div class="inp"><input id="bcNum" inputmode="numeric" dir="ltr" placeholder="או הקלד את מספר הברקוד" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:44px;min-width:0"><button type="button" class="chip" data-a="adBcNum">חפש</button></div>
      ${Object.keys(S.barcodes || {}).length ? `<div class="lbl">מוצרים שסרקת: ${N(Object.keys(S.barcodes).length)} (נמצאים גם בלי אינטרנט)</div>` : ''}`,
    foot: ''
  };
}
function bcStep(a) {
  const p = a.bc, f = (k, label, unit) => `<label class="bc-f"><span>${label}</span><input data-bc="${k}" inputmode="decimal" value="${p.per[k] ?? ''}" dir="ltr"><small>${unit}</small></label>`;
  return {
    back: ['adScan'], title: p.partial ? 'השלם את פרטי המוצר' : 'מוצר חדש',
    body: `<div class="lbl">${p.partial ? 'מצאתי את המוצר, אבל חסרים בו ערכים. השלם מהאריזה, פעם אחת.' : 'המוצר עוד לא במאגר. מלא פעם אחת מהאריזה, ומהפעם הבאה הוא יעלה לבד.'} <span class="nums" dir="ltr">${esc(p.code)}</span></div>
    ${a.bcBusy ? `<div class="ai-busy"><span class="spin"></span>${esc(a.bcBusy)}</div>` : serverOn() ? `<label class="btn" style="min-height:44px">${ic('cam')} צלם את טבלת הערכים (AI ימלא)<input id="bcLabel" type="file" accept="image/*" hidden></label>` : ''}
    <label class="bc-f wide"><span>שם המוצר</span><input data-bc="n" value="${esc(p.n || '')}" placeholder="למשל: יוגורט חלבון 0%"></label>
    <div class="lbl">ערכים ל־100 גרם (כמו שכתוב בטבלה):</div>
    <div class="bc-grid">${f(0, 'קלוריות', 'קל׳')}${f(1, 'חלבון', 'גרם')}${f(2, 'פחמימות', 'גרם')}${f(3, 'שומן', 'גרם')}</div>
    <label class="bc-f wide"><span>משקל יחידה/מנה (לא חובה)</span><input data-bc="s" inputmode="decimal" value="${p.serving ?? ''}" dir="ltr"><small>גרם</small></label>`,
    foot: `<button type="button" class="btn v" data-a="adBcSave">שמור והוסף</button>`
  };
}
async function bcLookup(code) {
  add.bcBusy = 'מחפש את המוצר…'; add.bcErr = ''; rerender();
  const p = await findProduct(code);
  add.bcBusy = '';
  if (p && (p.src === 'mine' || p.complete)) {
    if (p.src !== 'mine') keepProduct(p);
    addTop(productItem(p)); add.step = 'items'; rerender();
    toast(p.src === 'mine' ? 'מהמוצרים ששמרת' : 'נמצא. כדאי לבדוק מול האריזה');
    return;
  }
  add.bc = p ? { ...p, partial: true, per: p.per.slice() } : { code, n: '', per: [null, null, null, null], serving: null };
  if (!p && !navigator.onLine) toast('אין אינטרנט לחפש את המוצר. אפשר למלא אותו עכשיו');
  add.step = 'bc'; rerender();
}
function beginCam() {
  const v = document.getElementById('bcVid');
  if (!v || add.camErr) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { add.camErr = 'המצלמה לא זמינה כאן'; return rerender(); }
  startScan(v, code => bcLookup(code)).catch(e => {
    if (!add || add.step !== 'scan') return;
    add.camErr = /NotAllowed|Permission/i.test(e && e.name || '') ? 'לא ניתנה הרשאה למצלמה' : (e && e.message && /[א-ת]/.test(e.message) ? e.message : 'המצלמה לא נפתחה');
    rerender();
  });
}
document.addEventListener('input', e => {
  if (!add || !add.bc || !e.target.dataset || e.target.dataset.bc == null) return;
  const k = e.target.dataset.bc, v = e.target.value;
  if (k === 'n') add.bc.n = v; else if (k === 's') add.bc.serving = v === '' ? null : +v; else add.bc.per[+k] = v === '' ? null : +v;
});
document.addEventListener('change', async e => {
  if (!add) return;
  if (e.target.id === 'bcPhoto' && e.target.files[0]) {
    const f = e.target.files[0]; e.target.value = ''; stopScan();
    add.bcBusy = 'קורא את הברקוד…'; rerender();
    try { const code = await readPhoto(f); add.bcBusy = ''; await bcLookup(code); }
    catch (err) { add.bcBusy = ''; add.bcErr = err.message; rerender(); }
  }
  if (e.target.id === 'bcLabel' && e.target.files[0]) {
    const f = e.target.files[0]; e.target.value = '';
    add.bcBusy = 'ה־AI קורא את הטבלה…'; rerender();
    try { const r = await readLabel(f); add.bc.per = r.per.slice(0, 4); if (!add.bc.n) add.bc.n = r.n; if (r.serving && !add.bc.serving) add.bc.serving = r.serving; toast('מולא מהטבלה. כדאי לבדוק מול האריזה'); }
    catch (err) { toast(err.message || 'לא הצלחתי לקרוא'); }
    add.bcBusy = ''; rerender();
  }
});

/* ---------- regular products: single things he has often (a protein shake), each with its own name and amount ---------- */
const isFav = x => !!x.fav && (S.favs || []).some(f => f.id === x.fav);
function favItem(x) { const y = structuredClone(x); delete y.g; delete y.gn; delete y.opts; delete y.vw; delete y.fav; return y; }

/* ---------- the fixed meals: a folder for each meal of the day (בוקר, צהריים, ערב, ביניים) ---------- */
export const catOf = m => MEALS.includes(m.cat) ? m.cat : 'אחרות';
const mealK = m => Math.round(m.items.reduce((s, x) => s + kcalOf(x), 0));
function savedStep(a) {
  const all = S.savedMeals || [], cats = [...MEALS, ...(all.some(m => catOf(m) === 'אחרות') ? ['אחרות'] : [])];
  const has = c => all.some(m => catOf(m) === c);
  const tab = cats.includes(a.fTab) ? a.fTab : has(a.meal) ? a.meal : cats.find(has) || a.meal;
  a.fCur = tab;
  return {
    back: ['adToType'], title: 'הארוחות הקבועות שלי',
    body: `<div class="seg fold-tabs">${cats.map(c => `<button type="button" class="${tab === c ? 'on' : ''}" data-a="adFTab" data-v="${c}">${c}<small class="nums">${all.filter(m => catOf(m) === c).length}</small></button>`).join('')}</div>
    <div class="inp" style="margin-top:8px">${ic('search')}<input id="adFq" value="${esc(a.fq || '')}" placeholder="חפש ארוחה קבועה (שם או מה יש בה)" autocomplete="off" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:42px;min-width:0"></div>
    <div id="foldList">${foldList(a)}</div>
    <div class="lbl" style="margin-top:4px">לחיצה על ארוחה מוסיפה אותה ל:</div>${mealChips(a)}`,
    foot: ''
  };
}
/* the meals of the open folder, or, while searching, matches from every folder */
function foldList(a) {
  const q = normName(a.fq || '').toLowerCase(), all = S.savedMeals || [];
  const hit = m => normName(m.name + ' ' + m.items.map(x => x.n).join(' ')).toLowerCase().includes(q);
  const list = all.map((m, j) => ({ m, j })).filter(x => q ? hit(x.m) : catOf(x.m) === a.fCur);
  if (!list.length) return q ? `<div class="soon">לא מצאתי ארוחה קבועה עם "${esc(a.fq)}".</div>`
    : `<div class="soon">אין עדיין ארוחות קבועות בתיקייה של ${a.fCur}.<br>כשבונים ארוחה, לוחצים "שמור גם כארוחה קבועה" ובוחרים תיקייה.</div>`;
  return list.map(({ m, j }) => `<button type="button" class="fold-meal" data-a="adSaved" data-v="${j}"><span><b>${ic('star')} ${esc(m.name)}</b><small>${q ? `<span class="fold-cat">${catOf(m)}</span> ` : ''}${esc(m.items.map(x => x.n).join(' · '))}</small></span><em><b class="nums">${fmt(mealK(m))}</b> קל׳</em></button>`).join('');
}
document.addEventListener('input', e => {
  if (!add || e.target.id !== 'adFq') return;
  add.fq = e.target.value;
  const el = document.getElementById('foldList'); if (el) el.innerHTML = foldList(add);
});
const catChips = (on, action) => `<div class="chips">${MEALS.map(m => `<button type="button" class="chip${on === m ? ' on' : ''}" data-a="${action}" data-v="${m}">${m}</button>`).join('')}</div>`;

const mealChips = a => `<div class="chips">${MEALS.map(m => `<button type="button" class="chip${a.meal === m ? ' on' : ''}" data-a="adMeal" data-v="${m}">${m}</button>`).join('')}</div>`;

function typeStep(a) {
  const recent = (S.recent || []).filter(r => foodById(r.id)).slice(0, 8);
  return {
    title: 'מה אכלת?',
    body: `${mealChips(a)}
    <div class="inp" style="align-items:flex-start"><textarea id="addq" rows="2" placeholder="למשל: 200 גרם פרגית, שתי פרוסות לחם וכוס חלב" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;resize:none;min-height:52px">${esc(a.text)}</textarea></div>
    ${toolsRow(a)}
    <div id="sug" class="sug">${sugHTML(a.text)}</div>
    ${(S.favs || []).length ? `<div class="lbl">המוצרים הקבועים שלי</div><div class="chips favs">${S.favs.map(f => `<button type="button" class="chip" data-a="adFav" data-v="${esc(f.id)}">${ic('heart')}${esc(f.name)}</button>`).join('')}</div>` : ''}
    <button type="button" class="fold-btn" data-a="adFolder"><span>${ic('star')}</span><b>הארוחות הקבועות שלי</b><small>${(S.savedMeals || []).length ? `${N((S.savedMeals || []).length)} ארוחות · לפי בוקר, צהריים וערב` : 'עוד אין'}</small>${ic('back')}</button>
    ${recent.length ? `<div class="lbl">אכלת לאחרונה</div><div class="chips">${recent.map((r, j) => `<button type="button" class="chip" data-a="adRecent" data-v="${j}">${esc(makeItem(r.id, r.u, r.q).n)}</button>`).join('')}</div>` : ''}`,
    foot: `<div style="display:grid;grid-template-columns:${a.items.length ? '1fr 2fr' : '1fr'};gap:8px">${a.items.length ? `<button type="button" class="btn" data-a="adToItems">חזרה (${N(a.items.length)})</button>` : ''}<button type="button" class="btn v" data-a="adParse">המשך</button></div>`
  };
}

/* speak, photograph, or let the AI estimate what was typed. Shown only when the server is connected. */
function toolsRow(a) {
  if (!serverOn()) return `<div class="ai-tools one"><button type="button" class="ai-t" data-a="adScan">${ic('barcode')}<span>ברקוד</span></button></div>`;
  if (a.busy) return `<div class="ai-busy"><span class="spin"></span>${esc(a.busy)}</div>`;
  if (a.rec === 'on') return `<div class="rec-card"><div class="rec-top"><span class="rec-dot"></span>מקליט… <span id="recT" class="nums">0:00</span></div>
    <div class="lbl" style="text-align:center">תגיד מה אכלת, למשל: ״שתי ביצים, פרוסת לחם וקפה עם חלב״</div>
    <button type="button" class="rec-done" data-a="adMic">סיימתי</button><button type="button" class="rec-x" data-a="adRecX">בטל</button></div>`;
  const rec = false;
  return `<div class="ai-tools">
    <button type="button" class="ai-t${rec ? ' rec' : ''}" data-a="adMic">${ic(rec ? 'check' : 'mic')}<span>${rec ? 'סיימתי' : 'הקלט'}</span></button>
    <label class="ai-t">${ic('cam')}<span>צלם ארוחה</span><input id="adPhoto" type="file" accept="image/*" hidden></label>
    <button type="button" class="ai-t" data-a="adAi">${ic('star')}<span>הערכת AI</span></button>
    <button type="button" class="ai-t" data-a="adScan">${ic('barcode')}<span>ברקוד</span></button>
  </div>${rec ? '<div class="lbl" style="text-align:center;color:#ff8a80">מקליט… תגיד מה אכלת, ואז ״סיימתי״</div>' : ''}`;
}

/* suggestions for what is being typed now (the part after the last comma) */
function sugHTML(text) {
  const part = String(text).split(/,|\n/).pop().trim();
  if (part.length < 2 || /\d/.test(part)) return '';
  return search(part, 6).map(r => {
    const it = makeItem(r.id);
    return `<button type="button" data-a="adPick" data-v="${r.id}"><span>${esc(r.name)}<small>${esc(labelOf(it))}</small></span><span class="nums">${fmt(kcalOf(it))}</span></button>`;
  }).join('');
}

function itemsStep(a) {
  return {
    back: ['adMore'],
    title: `${a.meal} · ${N(fmt(totalK(a.items)))} קל׳`,
    body: `${mealChips(a)}<div class="card" style="background:var(--card2);padding:4px 14px">${a.items.map((x, j) => x.unknown
      ? `<div class="it"><div class="tx"><b>לא מצאתי: ${esc(x.text)}</b><small>אפשר לחפש בשם אחר</small></div><span style="display:flex;gap:6px"><button type="button" class="chip" data-a="adFind" data-v="${j}">${ic('search')}חפש</button>${serverOn() ? `<button type="button" class="chip" data-a="adAiOne" data-v="${j}">${ic('star')}AI</button>` : ''}<button type="button" class="ib sm3" data-a="adDel" data-v="${j}" aria-label="הסר">${ic('x')}</button></span></div>`
      : `<div class="it" style="border-bottom:1px solid var(--line)"><div class="tx"><button type="button" data-a="adEdit" data-v="${j}" style="background:none;border:0;color:inherit;font:inherit;text-align:start;padding:0;cursor:pointer"><b>${esc(x.n)}${x.ai ? ' <span class="ai-tag">AI</span>' : x.bc ? ' <span class="my-tag">ברקוד</span>' : x.my ? ' <span class="my-tag">שלי</span>' : ''}</b></button>
          <div class="qrow"><button type="button" data-a="adQtyAt" data-v="${j}:-1" aria-label="פחות">−</button><button type="button" class="qlab" data-a="adEdit" data-v="${j}" aria-label="שנה מידה או יחידה">${esc(labelOf(x))}<span class="qcar">▾</span></button><button type="button" data-a="adQtyAt" data-v="${j}:1" aria-label="יותר">+</button></div>
          ${x.opts ? `<div class="lbl" style="margin-top:6px">${vagueAsk(x.vw)}</div><div class="chips vq">${x.opts.map(id => `<button type="button" class="chip${id === x.id ? ' on' : ''}" data-a="adKind1" data-v="${j}:${id}">${esc(nameOf(id).replace(/\s*\(.*\)$/, ''))}</button>`).join('')}</div>` : ''}</div>
          <span style="display:flex;flex-direction:column;align-items:flex-end;gap:6px"><em class="nums">${fmt(kcalOf(x))}</em><button type="button" class="ib sm3" data-a="adDelRow" data-v="${j}" aria-label="הסר את ${esc(x.n)}">${ic('trash')}</button></span></div>`).join('')}</div>
    ${a.items.some(x => x.ai) ? `<div class="lbl">${ic('star')} מה שמסומן AI זו הערכה. מתקנים כמות עם − ו־+, או לוחצים על השם.${a.aiNote ? ' ' + esc(a.aiNote) : ''}</div>` : ''}
    <div class="oilrow"><span>שמן לבישול:</span><button type="button" class="chip" data-a="adOil" data-v="כף">+ כף</button><button type="button" class="chip" data-a="adOil" data-v="כפית">+ כפית</button><button type="button" class="chip" data-a="adOil" data-v="ספריי">+ ספריי</button></div>
    <button type="button" class="btn" data-a="adMore" style="min-height:44px">${ic('plus')} עוד משהו</button>
    ${!a.editing && a.items.some(x => !x.unknown) ? `<button type="button" class="wq-opt${a.keep ? ' on' : ''}" data-a="adKeep" style="margin-top:4px"><span><b>${ic('star')} שמור גם כארוחה קבועה</b><small>בפעם הבאה מוסיפים אותה בלחיצה אחת, או אומרים את השם שלה</small></span>${a.keep ? ic('check') : ''}</button>` : ''}
 ${a.keep && !a.editing ? `<div class="lbl">באיזו תיקייה לשמור אותה?</div>${catChips(a.keepCat || a.meal, 'adKeepCat')}` : ''}
    ${a.items.filter(x => !x.unknown).length > 1 && !a.editing || a.keep && !a.editing ? `<div class="lbl">${a.keep ? 'שם לארוחה הקבועה:' : 'הפריטים יישמרו יחד כארוחה אחת. שם לארוחה (לא חובה):'}</div><div class="inp"><input id="adGname" value="${esc(a.gname || '')}" placeholder="${esc(autoName(a.items.filter(x => !x.unknown)))}" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:40px;min-width:0"></div>` : ''}`,
    foot: `<button type="button" class="btn v" data-a="adSave">שמור ל${a.meal}</button>`
  };
}

function editStep(a) {
  const x = a.items[a.ed], units = unitsFor(x), kinds = x.id === 'ai' ? [] : kindsOf(x.id), w = isWeight(x.u);
  const drink = foodById(x.id)?.drink;
  return {
    back: a.editing ? null : ['adToItems'],
    title: esc(x.n),
    body: `<div class="card" style="background:var(--card2);display:flex;align-items:center;gap:10px"><div style="flex:1;min-width:0"><div class="lbl">${kinds.length > 1 ? 'סוג' : 'מוצר'} · השם (אפשר לשנות)</div><input id="adName" class="nm-in" value="${esc(x.n)}" aria-label="שם הפריט"></div><button type="button" class="chip" data-a="adKinds">${ic('swap')}${kinds.length > 1 ? 'החלף סוג' : 'החלף'}</button></div>
    ${x.ai && x.why ? `<div class="lbl">${ic('star')} הערכת AI: ${esc(x.why)}</div>` : ''}
    <div class="lbl">כמה? (אפשר ללחוץ על המספר ולהקליד)</div>
    <div class="stp" style="justify-content:center"><button type="button" data-a="adQty" data-v="${w ? -10 : -0.5}" aria-label="פחות">−</button><input id="adq" type="number" inputmode="decimal" value="${x.q}" aria-label="כמות" style="width:96px;text-align:center;background:var(--card2);border:1px solid var(--edge);border-radius:12px;padding:6px 0;color:inherit;font:700 20px Heebo,sans-serif"><button type="button" data-a="adQty" data-v="${w ? 10 : 0.5}" aria-label="יותר">+</button></div>
    <div class="chips">${units.map(([u, g]) => `<button type="button" class="chip${x.u === u ? ' on' : ''}" data-a="adUnit" data-v="${esc(u)}">${esc(isWeight(u) ? u : `${isolate(u)} · ${g} ${drink ? 'מ״ל' : 'ג׳'}`)}</button>`).join('')}</div>
    <div class="lbl" id="adPro" style="text-align:center">${w || x.old ? '' : `בסך הכל ${N(fmt(Math.round(gramsOf(x))))} ${drink ? 'מ״ל' : 'גרם'} · `}${N(Math.round(macroOf(x, 'p')))} גרם חלבון</div>
    ${x.unknown ? '' : `<button type="button" class="wq-opt${isFav(x) ? ' on' : ''}" data-a="adFavToggle"><span><b>${ic('heart')} ${isFav(x) ? 'במוצרים הקבועים שלי' : 'שמור במוצרים הקבועים שלי'}</b><small>${isFav(x) ? 'לחיצה מוציאה אותו משם' : 'יופיע למעלה ב"מה אכלת?", עם השם והכמות האלה. אפשר גם להגיד את השם שלו'}</small></span>${isFav(x) ? ic('check') : ''}</button>`}
    <div class="card" style="background:var(--card2);text-align:center"><b class="nums" id="adKcal" style="font-size:28px">${fmt(kcalOf(x))}</b><div class="lbl">קלוריות</div></div>`,
    foot: `<div style="display:grid;grid-template-columns:1fr 2fr;gap:8px"><button class="btn" type="button" data-a="adDelEd" aria-label="מחק">${ic('trash')}</button><button class="btn v" type="button" data-a="adEdDone">${a.editing ? 'שמור' : 'עדכן'}</button></div>`
  };
}

function kindStep(a) {
  const x = a.items[a.ed];
  return {
    back: ['adKindBack'],
    title: 'החלף סוג',
 body: `<div class="inp"><span>${ic('search')}</span><input id="kq" placeholder="חפש, למשל: גבינה 5%" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:40px"></div>
    <div id="kres" class="sug">${kindList(x, '')}</div>`,
    foot: `<button type="button" class="btn" data-a="adKindBack">חזרה</button>`
  };
}

/* the food's own kinds first; while typing, also anything else from the database */
function kindList(x, q) {
  const kinds = (x.id === 'ai' ? [] : kindsOf(x.id)).filter(k => !q || k.name.includes(q));
  /* "מלא" while on white rice looks for "אורז מלא" first */
  const base = x.n.split(/[\s,(]/)[0];
  const more = q.length >= 2 ? [...search(base + ' ' + q, 6), ...search(q, 6)]
    .filter((r, i, arr) => arr.findIndex(y => y.id === r.id) === i && !kinds.some(k => k.id === r.id)) : [];
  const row = k => `<button type="button" data-a="adKind" data-v="${k.id}"><span>${esc(k.name)}</span><span>${k.id === x.id ? ic('check') : ''}</span></button>`;
  return kinds.map(row).join('') + (more.length ? `<div class="lbl" style="padding:8px 4px 2px">עוד מהמאגר</div>${more.map(row).join('')}` : '');
}

/* live typing: update only the list, so the keyboard stays open */
document.addEventListener('input', e => {
  if (!add) return;
  if (e.target.id === 'addq') { add.text = e.target.value; $('#sug').innerHTML = sugHTML(add.text); }
  if (e.target.id === 'adGname') add.gname = e.target.value;
  if (e.target.id === 'adName') { const v = e.target.value.trim(); if (v.length >= 2) add.items[add.ed].n = v.slice(0, 80); }
  if (e.target.id === 'kq') $('#kres').innerHTML = kindList(add.items[add.ed], e.target.value.trim());
  if (e.target.id === 'adq') {
    const v = parseFloat(e.target.value);
    if (v > 0) {                      // update the numbers in place: a full redraw here would swallow the tap on "עדכן"
      const x = add.items[add.ed]; x.q = v;
      const k = document.getElementById('adKcal'); if (k) k.textContent = fmt(kcalOf(x));
      const pr = document.getElementById('adPro'); if (pr) pr.innerHTML = `${isWeight(x.u) || x.old ? '' : `בסך הכל ${N(fmt(Math.round(gramsOf(x))))} גרם · `}${N(Math.round(macroOf(x, 'p')))} גרם חלבון`;
    }
  }
});

/* ---------- actions ---------- */
const autoName = items => items.length <= 2 ? items.map(x => x.n).join(' ו') : `${items[0].n}, ${items[1].n} ועוד ${items.length - 2}`;

function saveToMeal() {
  const a = add, items = a.items.filter(x => !x.unknown).map(x => { if (x.opts) { x = { ...x }; delete x.opts; delete x.vw; } return x; });
  if (!items.length) { toast('אין מה לשמור'); return; }
  const meal = session.day.meals[a.meal];
  let kept = '';
  if (a.keep) {                                            // also a fixed meal, for next time
    const name = (a.gname || '').trim() || autoName(items);
    if (name.length < 2) { toast('תן שם לארוחה הקבועה'); return; }
    const its = items.map(x => { const y = structuredClone(x); delete y.g; delete y.gn; return y; });
    const cat = a.keepCat || a.meal;
    update({ savedMeals: [{ id: 'm' + Date.now().toString(36), name, cat, items: its }, ...(S.savedMeals || []).filter(m => m.name !== name)].slice(0, 60) });
    kept = `${name}" בתיקייה של ${cat}`;  a.gname = name;
  }
  if (items.length > 1) {                                  // saved together = one meal, kept together
    const g = 'g' + Date.now().toString(36), gn = (a.gname || '').trim() || autoName(items);
    items.forEach(x => { x.g = g; x.gn = gn; });
  }
  meal.unshift(...items);                                  // newest on top
  const recent = [...items.filter(x => !x.ai && x.id !== 'ai').map(x => ({ id: x.id, u: x.u, q: x.q })), ...(S.recent || [])]
    .filter((r, i, arr) => arr.findIndex(y => y.id === r.id) === i).slice(0, 12);
  update({ recent });
  dayChanged();
  session.open = a.meal;
  const k = totalK(items);
  close();
  toast(kept ? `נשמר ל${a.meal}, וגם כארוחה קבועה "${kept}` : `נשמר ל${a.meal} · ${fmt(k)} קל׳`);
}

/* ---------- turning text into items: the food list first, the AI for whatever it didn't find ---------- */
/* a saved meal said by name ("טוסט נקניק") comes in whole, with everything saved in it */
const normName = t => String(t || '').replace(/[^\u0590-\u05FFa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim();
const savedByName = t => (S.savedMeals || []).find(m => normName(m.name) === normName(t));
const cloneSaved = m => m.items.map(x => ({ ...structuredClone(x), g: undefined, gn: undefined }));

async function doParse() {
  let text = (add.text || '').trim();
  if (!text) { if (add.items.length) { add.step = 'items'; rerender(); } else toast('כתוב מה אכלת'); return; }
  /* 1. the whole thing is a saved meal, or it starts with one ("טוסט נקניק, ועוד קפה") */
  const parts = text.split(/[,:\n]/), first = parts[0], saved = savedByName(text) || savedByName(first);
  if (saved) {
    addTop(...cloneSaved(saved));
    if (!add.gname) add.gname = saved.name;
    text = savedByName(text) ? '' : parts.slice(1).join(',');
    if (!text.trim()) { add.text = ''; add.step = 'items'; rerender(); toast(`${saved.name}: הכנסתי את מה ששמרת. אפשר לשנות`); return; }
  }
  let got = parse(text);
  /* 2. a dish name and then what is in it ("טוסט חלבי: לחם שחור, גבינה צהובה 28%…"):
        the first part is the meal's name, not one more food, when it isn't found and the rest is a list of foods */
  if (got.length >= 3 && got[0].unknown && !/\d/.test(got[0].text) && got.slice(1).filter(x => !x.unknown).length >= 2) {
    if (!add.gname) add.gname = got[0].text.trim();
    got = got.slice(1);
  }
  const missing = got.filter(x => x.unknown);
  addTop(...got.filter(x => !x.unknown));
  add.text = '';
  if (missing.length && serverOn()) {
    add.step = 'type';
    await busy('מחפש את מה שלא במאגר…', async () => {
      try { takeAI(await call('food', { text: missing.map(x => x.text).join(', ') }), missing.map(x => x.text)); }
      catch (e) { addTop(...missing); throw e; }
    });
  } else addTop(...missing);
  if (add) { add.step = 'items'; rerender(); }
}

/* ---------- AI: text, photo, voice ---------- */
async function busy(label, job) {
  add.busy = label; rerender();
  try { await job(); }
  catch (e) { toast(e.message || 'משהו השתבש'); }
  finally { if (add) { add.busy = ''; rerender(); } }
}
function takeAI(res, asked) {
  addTop(...res.items.map(aiItem));
  if (asked) {                     // keep what the AI said in the user's own list: next time it comes from there, free
    const my = { ...(S.myFoods || {}) }, keep = (k, x) => { if (k && k.length >= 2) my[k] = { n: x.n, per: x.per.slice(0, 4), g: x.g }; };
    res.items.forEach((x, i) => { keep(foodKey(x.n), x); if (asked.length === res.items.length) keep(foodKey(asked[i]), x); });
    const keys = Object.keys(my); if (keys.length > 400) keys.slice(0, keys.length - 400).forEach(k => delete my[k]);
    update({ myFoods: my }); setMyFoods(my);
  }
  add.aiNote = res.note || '';
  add.text = ''; add.step = 'items';
}
const aiText = text => busy('ה־AI מעריך…', async () => takeAI(await call('food', { text }), [text]));

let rec = null;   // { mr, chunks, timer }
async function startRec() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (_) { return toast('צריך לאשר גישה למיקרופון'); }
  const type = ['audio/mp4', 'audio/webm', 'audio/ogg'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const t0 = Date.now();
  rec = { mr, chunks: [], cancel: false, timer: setTimeout(() => stopRec(), 30000),
    tick: setInterval(() => { const el = document.getElementById('recT'), s = Math.floor((Date.now() - t0) / 1000); if (el) el.textContent = `0:${String(s).padStart(2, '0')}`; }, 500) };
  mr.ondataavailable = e => { if (e.data && e.data.size) rec.chunks.push(e.data); };
  mr.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    const cancelled = rec.cancel;
    const blob = new Blob(rec.chunks, { type: mr.mimeType || type || 'audio/mp4' });
    rec = null;
    if (!add) return;
    add.rec = '';
    if (cancelled) { rerender(); return; }
    if (blob.size < 1500) { rerender(); return toast('ההקלטה קצרה מדי'); }
    let heard = '';
    await busy('מתמלל…', async () => {
      heard = (await call('voice', { audio: await toBase64(blob), mime: blob.type })).text;
    });
    if (!add || !heard) return;
    add.text = (add.text ? add.text.trim() + ', ' : '') + heard;
    toast('שמעתי: ' + heard);
    await doParse();
  };
  mr.start();
  add.rec = 'on'; rerender();
}
function stopRec(cancel) { if (rec) { rec.cancel = !!cancel; clearTimeout(rec.timer); clearInterval(rec.tick); if (rec.mr.state !== 'inactive') rec.mr.stop(); } }

/* the mic on the home screen: open "what did you eat" already recording */
export function openVoice() {
  openAdd(null, false);
  startRec();
}

document.addEventListener('change', async e => {
  if (!add || e.target.id !== 'adPhoto' || !e.target.files[0]) return;
  const file = e.target.files[0];
  await busy('ה־AI מסתכל על התמונה…', async () => takeAI(await call('photo', { image: await shrinkPhoto(file), note: (add.text || '').trim() }, 90000)));
});

addActions({
  adRecX: () => stopRec(true),
  adQtyAt: v => {
    const [j, d] = v.split(':').map(Number), x = add.items[j];
    const w = isWeight(x.u), step = w ? (x.q >= 100 ? 10 : 5) : 0.5;
    x.q = Math.max(w ? 5 : 0.5, +(x.q + d * step).toFixed(1));
    rerender();
  },
  adMic: () => { if (add.busy) return; add.rec === 'on' ? stopRec() : startRec(); },
  adAi: () => {
    const text = (add.text || '').trim();
    if (text.length < 2) return toast('כתוב קודם מה אכלת, ואז הערכת AI');
    aiText(text);
  },
  adAiOne: v => {
    const x = add.items[+v];
    add.items.splice(+v, 1);
    busy('ה־AI מעריך…', async () => takeAI(await call('food', { text: x.text })));
  },
  adMeal: v => { add.meal = v; rerender(); },
  adParse: () => doParse(),
  adPick: v => { addTop(makeItem(+v)); add.text = ''; add.step = 'items'; rerender(); },
  adRecent: v => { const r = S.recent[+v]; addTop(makeItem(r.id, r.u, r.q)); add.step = 'items'; rerender(); },
  adScan: () => { add.step = 'scan'; add.camErr = ''; add.bcErr = ''; add.bcBusy = ''; rerender(); setTimeout(beginCam, 60); },
  adBcNum: () => { const c = (document.getElementById('bcNum').value || '').replace(/\D/g, ''); if (!validCode(c)) { add.bcErr = 'ברקוד צריך להיות 8 עד 14 ספרות'; return rerender(); } stopScan(); bcLookup(c); },
  adBcSave: () => {
    const p = add.bc, name = String(p.n || '').trim();
    if (name.length < 2) return toast('תן שם למוצר');
    if (!(p.per[0] > 0 && p.per[0] <= 900)) return toast('מלא קלוריות ל־100 גרם');
    if (p.per.slice(1).some(v => v != null && !(v >= 0 && v <= 100))) return toast('חלבון, פחמימות ושומן הם בין 0 ל־100 גרם');
    const prod = { code: p.code, n: name, per: p.per.map(v => +v || 0), serving: p.serving > 0 ? p.serving : null };
    keepProduct(prod); addTop(productItem(prod)); add.bc = null; add.step = 'items'; rerender();
    toast('נשמר. בפעם הבאה הוא יעלה לבד');
  },
  adFav: v => { const f = (S.favs || []).find(z => z.id === v); if (!f) return; const it = structuredClone(f.item); it.fav = f.id; add.items.unshift(it); add.step = 'items'; rerender(); toast(`נוסף: ${f.name}`); },
  adFavToggle: () => {
    const x = add.items[add.ed], favs = [...(S.favs || [])];
    if (isFav(x)) { update({ favs: favs.filter(f => f.id !== x.fav) }); delete x.fav; toast('הוצא מהמוצרים הקבועים'); }
    else {
      const name = String(x.n || '').trim();
      if (name.length < 2) return toast('תן לו שם');
      const id = 'p' + Date.now().toString(36);
      update({ favs: [{ id, name, item: favItem(x) }, ...favs.filter(f => f.name !== name)].slice(0, 40) }); x.fav = id;
      toast(`נשמר. בפעם הבאה: לחיצה על "${name}" למעלה, או פשוט להגיד את השם`);
    }
    setFavs(S.favs); rerender();
  },
  adFolder: () => { add.step = 'saved'; add.fTab = null; add.fq = ''; rerender(); },
  adFTab: v => { add.fTab = v; add.fq = ''; rerender(); },
  adToType: () => { stopScan(); add.step = 'type'; rerender(); },
  adKeepCat: v => { add.keepCat = v; rerender(); },
  adToItems: () => { add.step = 'items'; rerender(); },
  adMore: () => { add.step = 'type'; rerender(); setTimeout(() => $('#addq')?.focus(), 60); },
  adFind: v => { add.text = add.items[+v].text; add.items.splice(+v, 1); add.step = 'type'; rerender(); setTimeout(() => $('#addq')?.focus(), 60); },
  adSaved: v => {
    const m = (S.savedMeals || [])[+v];
    if (!m) return;
    addTop(...cloneSaved(m));
    if (!add.gname) add.gname = m.name;
    add.step = 'items'; rerender();
  },
  adDelRow: v => {
    const x = add.items.splice(+v, 1)[0];
    if (!x) return;
    add.lastDel = { x, at: +v };
    if (!add.items.length) add.step = 'type';
    rerender();
    toast(`${x.n} הוסר`, { action: 'adUndoRow', label: 'החזר' });
  },
  adUndoRow: () => { const d = add && add.lastDel; if (!d) return; add.items.splice(Math.min(d.at, add.items.length), 0, d.x); add.lastDel = null; add.step = 'items'; rerender(); },
  adDel: v => { add.items.splice(+v, 1); if (!add.items.length) add.step = 'type'; rerender(); },
  adEdit: v => { add.ed = +v; add.step = 'edit'; rerender(); },
  adQty: v => { const x = add.items[add.ed]; x.q = Math.max(isWeight(x.u) ? 5 : 0.5, +(x.q + +v).toFixed(1)); rerender(); },
  adKind1: v => { const [j, id] = v.split(':').map(Number), x = add.items[j]; if (!x) return;
    const n = retype(x, id); n.vw = x.vw; n.opts = x.opts; if (x.g) { n.g = x.g; n.gn = x.gn; } add.items[j] = n;
    update({ unitPref: { ...(S.unitPref || {}), ['~' + x.vw]: id } }); setUnitPrefs(S.unitPref); rerender(); },
  adOil: v => {
    const id = v === 'ספריי' ? 4446 : 4443, u = v === 'ספריי' ? 'ריסוס ספריי' : v;
    const same = add.items.find(x => x.id === id && x.u === u);
    if (same) same.q += 1;
    else { const it = makeItem(id); if (unitsOf(id).some(x => x[0] === u)) setUnit(it, u); it.q = 1; addTop(it); }
    rerender(); toast(v === 'ספריי' ? 'נוסף ריסוס שמן' : `נוספה ${v} שמן`);
  },
  adUnit: v => { const x = add.items[add.ed]; setUnit(x, v); if (x.id !== 'ai' && !x.old) { update({ unitPref: { ...(S.unitPref || {}), [x.id]: x.u } }); setUnitPrefs(S.unitPref); } rerender(); },
  adKinds: () => { add.step = 'kind'; rerender(); },
  adKind: v => { const x = add.items[add.ed];
    if (x.id === 'ai' || !kindsOf(x.id).some(k => k.id === +v)) { const n = retype(x, +v); if (x.g) { n.g = x.g; n.gn = x.gn; } add.items[add.ed] = n; }
    else setKind(x, +v);
    add.step = 'edit'; rerender(); },
  adKindBack: () => { add.step = 'edit'; rerender(); },
  adEdDone: () => {
    const cur = add.items[add.ed];
    if (cur && isFav(cur)) { update({ favs: S.favs.map(f => f.id === cur.fav ? { ...f, name: cur.n, item: favItem(cur) } : f) }); setFavs(S.favs); }
    if (add.editing) {
      const { meal, idx } = add.editing;
      session.day.meals[meal][idx] = add.items[0];
      dayChanged();
      close();
      toast('עודכן');
      return;
    }
    add.step = 'items'; rerender();
  },
  adDelEd: () => {
    if (add.editing) { const { meal, idx } = add.editing; close(); removeItem(meal, idx); return; }
    add.items.splice(add.ed, 1);
    add.step = add.items.length ? 'items' : 'type';
    rerender();
  },
  adKeep: () => { add.keep = !add.keep; rerender(); if (add.keep) setTimeout(() => document.getElementById('adGname')?.focus(), 60); },
  adSave: saveToMeal
});

/* ---------- delete with undo; deleted items are kept 4 days ---------- */
export function removeItem(meal, idx) {
  const item = session.day.meals[meal].splice(idx, 1)[0];
  if (!item) return;
  update({ trash: [{ iso: session.day.iso, meal, idx, item, at: Date.now() }, ...(S.trash || [])].slice(0, 50) });
  dayChanged();
  session.render();
  toast('נמחק', { action: 'undoDel', label: 'החזר' });
}

addActions({
  undoDel: () => {
    const t = S.trash[0];
    if (!t || t.iso !== session.day.iso) return;
    const batch = S.trash.filter(x => x.at === t.at && x.iso === t.iso);      // a whole meal comes back together
    for (const x of [...batch].reverse()) session.day.meals[x.meal].splice(Math.min(x.idx, session.day.meals[x.meal].length), 0, x.item);
    update({ trash: S.trash.slice(batch.length) });
    dayChanged();
    session.render();
    toast('הוחזר');
  }
});

/* delete several lines at once (a whole meal); one "החזר" brings them all back */
export function removeItems(meal, idxs) {
  const at = Date.now(), list = session.day.meals[meal];
  const gone = [...idxs].sort((a, b) => b - a).map(i => ({ iso: session.day.iso, meal, idx: i, item: list.splice(i, 1)[0], at })).filter(x => x.item).reverse();
  if (!gone.length) return;
  update({ trash: [...gone, ...(S.trash || [])].slice(0, 80) });
  dayChanged();
  session.render();
  toast(gone.length > 1 ? `נמחקה ארוחה (${gone.length} פריטים)` : 'נמחק', { action: 'undoDel', label: 'החזר' });
}
