/* Settings, in folders. Everything here really works in this version.
   Things that need the app's server (AI, voice, barcode, calendar, holidays, notifications) arrive in stage 6.
   The admin folder is seen only by the admin (and hidden when "see as a regular user" is on). */
import { S, session, update, flush, MEALS, todayIso, dayChanged } from '../state.js';
import { logout, loadAllDays, loadMembers, loadRequests, deleteRequest, sendRequest, isPermissionError } from '../cloud.js';
import { VERSION } from '../config.js';
import { serverOn, call } from '../server.js';
import { openWelcome, openCalGuide } from './welcome.js';
import { offline, offlineCheck } from '../offline.js';
import { syncPhone } from '../events.js';
import { startTour } from '../tour.js';
import { header, ic, esc, N, stepper, fmt, addActions, toast } from '../ui.js';
import { kindsOn, KINDS, newId } from '../gym/model.js';
import { playEndSound, wakeSound } from '../gym/rest.js';
import { kcalOf, macroOf, labelOf } from '../food.js';
import { loadDay, saveDay } from '../cloud.js';

const APP_URL = 'https://eily-fit.github.io/Tracker/v3/';
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const SOUNDS = [['chime', 'פעמונים'], ['beeps', 'צפצופים חזקים'], ['voice', 'קול עם משפט שלי'], ['none', 'שקט']];
const REQ_KINDS = ['מאכל חסר', 'תרגיל חסר', 'תקלה', 'רעיון'];

const open = session.settingsOpen = session.settingsOpen || {};
const A = session.admin = { members: null, reqs: null, state: 'idle' };   // admin lists, loaded when needed
const isAdmin = () => session.user && session.user.admin;
const render = () => session.render();

/* ---------- small building blocks ---------- */
const row = (title, sub, ctl = '') => `<div class="it"><div class="tx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${ctl}</div>`;
const chipsRow = (title, sub, chips) => `<div class="it" style="flex-direction:column;align-items:stretch"><div class="tx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div><div class="chips" style="margin-top:6px">${chips}</div></div>`;
const sub = t => `<div class="lbl" style="margin:14px 0 2px;color:var(--vi);font-weight:700">${t}</div>`;
const toggle = (on, action, value, label) => `<button type="button" class="tg${on ? ' on' : ''}" data-a="${action}" data-v="${value}" aria-pressed="${!!on}" aria-label="${label}"></button>`;
const chip = (on, action, value, text) => `<button type="button" class="chip${on ? ' on' : ''}" data-a="${action}" data-v="${value}">${text}</button>`;
const hour = h => N(String(h).padStart(2, '0') + ':00');
const folder = (id, title, subtitle, body, adm) =>
  `<details class="sf${adm ? ' adm' : ''}" data-f="${id}"${open[id] ? ' open' : ''}><summary><span><b>${title}</b><small>${subtitle}</small></span>${ic('back')}</summary><div class="sfb">${body}</div></details>`;
const textInput = (id, value, ph, extra = '') =>
  `<div class="inp" style="margin-top:8px"><input id="${id}" value="${esc(value)}" placeholder="${ph}" ${extra} style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:38px;min-width:0"></div>`;

/* ---------- the folders ---------- */
function foodFolder() {
  const m = S.mealH;
  return sub('יעדים יומיים')
    + row('קלוריות ביום', '', stepper(fmt(S.goal), 'stGoal', 50))
    + row('חלבון', 'גרם ביום', stepper(S.protein, 'stProt', 5))
    + `<div class="lbl">פחמימות ושומן מחושבים לבד מהקלוריות: שומן רבע מהקלוריות, פחמימות כל השאר.</div>`
    + sub('שעות הארוחות')
    + `<div class="lbl">לפי השעות האלה ״מה אכלת?״ יודע לאיזו ארוחה להכניס.</div>`
    + row('בוקר עד', '', stepper(hour(m.b), 'stMeal', 'b'))
    + row('צהריים עד', '', stepper(hour(m.l), 'stMeal', 'l'))
    + row('ערב עד', 'אחר כך זה ביניים', stepper(hour(m.d), 'stMeal', 'd'))
    + sub('ארוחות קבועות')
    + ((S.savedMeals || []).length
      ? [...MEALS, 'אחרות'].map(c => { const L = S.savedMeals.map((m, j) => ({ m, j })).filter(x => (MEALS.includes(x.m.cat) ? x.m.cat : 'אחרות') === c);
          return L.length ? `<div class="lbl fold-h">${c}</div>` + L.map(({ m, j }) => row(esc(m.name), `${N(m.items.length)} פריטים · ${N(fmt(Math.round(m.items.reduce((a, x) => a + kcalOf(x), 0))))} קל׳`,
            `<span style="display:flex;gap:6px;align-items:center"><button type="button" class="chip" data-a="stMealCat" data-v="${j}" aria-label="העבר לתיקייה אחרת">${MEALS.includes(m.cat) ? m.cat : 'בחר תיקייה'}</button><button type="button" class="ib sm3" data-a="stMealDel" data-v="${j}" aria-label="מחק">${ic('trash')}</button></span>`)).join('') : ''; }).join('')
        + '<div class="lbl">לחיצה על שם התיקייה ליד ארוחה מעבירה אותה לתיקייה הבאה.</div>'
      : '<div class="lbl">עוד אין. כשבונים ארוחה: "שמור גם כארוחה קבועה".</div>')
    + sub('מוצרים קבועים')
    + ((S.favs || []).length
      ? S.favs.map(f => row(esc(f.name), `${esc(labelOf(f.item))} · ${N(fmt(kcalOf(f.item)))} קל׳`, `<button type="button" class="ib sm3" data-a="stFavDel" data-v="${esc(f.id)}" aria-label="מחק">${ic('trash')}</button>`)).join('')
      : '<div class="lbl">עוד אין. בכל פריט: "שמור במוצרים הקבועים שלי".</div>')
    + sub('יום חדש')
    + chipsRow('מתי מתחיל יום חדש', 'בשעה הזאת העיגול מתאפס. עובד בלילות? בחר שעה מאוחרת.',
      [0, 2, 4, 6].map(h => chip((S.dayStart || 0) === h, 'stDayStart', h, h ? hour(h) : 'חצות')).join(''));
}

function trainFolder() {
  const kinds = kindsOn();
  return sub('סוגי אימון')
    + `<div class="lbl">מה שכבוי לא מופיע בכלל. שום דבר לא נמחק, ואפשר להדליק שוב.</div>`
    + KINDS.map(([k, t]) => row(t, k === 'strength' ? 'תמיד דלוק' : '', k === 'strength' ? '' : toggle(S.types[k], 'stType', k, t))).join('')
    + sub('כמה פעמים בשבוע')
    + `<div class="lbl">הפס של השבוע במסך האימונים סופר לפי זה.</div>`
    + kinds.map(([k, t]) => row(t, 'פעמים בשבוע', stepper((S.weekPlan || {})[k] || 0, 'stPlan', k))).join('')
    + sub('חישוב המשקל')
    + `<div class="lbl">ב"כמה הרמתי": משקולות יד נספרות פעמיים (שתי ידיים), ובמוט נספרים שני הצדדים ועוד המוט.</div>`
    + row('משקל המוט', 'מוט אולימפי רגיל: 20 ק״ג', stepper(`${S.barKg ?? 20} ק״ג`, 'stBar', 2.5))
    + sub('טיימר מנוחה')
    + row('מתחיל לבד', 'ברגע שמתחילים להקליד משקל או חזרות', toggle(S.autoRest !== false, 'stAutoRest', '', 'מתחיל לבד'))
    + row('מנוחה רגילה', 'אפשר לשנות לכל תרגיל בנפרד, תוך כדי אימון', stepper(`${Math.floor(S.restDef / 60)}:${String(S.restDef % 60).padStart(2, '0')}`, 'stRest', 15))
    + chipsRow('צליל בסוף המנוחה', '', SOUNDS.map(([k, t]) => chip((S.sound || 'chime') === k, 'stSound', k, t)).join(''))
    + (S.sound === 'voice' ? textInput('stPhrase', S.phrase || '', 'המשפט שלך, למשל: יאללה, עוד סט') : '')
    + `<button type="button" class="chip" data-a="stSoundTest" style="margin-top:8px">${ic('play')} השמע</button>`

}

function progressFolder() {
  return sub('צ׳ק־אין שבועי')
    + chipsRow('באיזה יום', 'ביום הזה מופיעה תזכורת במסך הבית. לא עשית? היא מופיעה גם למחרת, וזהו.',
      DAYS.map((d, i) => chip((S.ciDay || 0) === i, 'stCiDay', i, d)).join(''));
}

/* the calendar: link to the phone calendar, and how early to ask about an event */
function calFolder() {
  const on = !!S.calUrl, n = (S.events || []).filter(e => e.src === 'phone' && !e.hidden).length;
  return sub('לשאול על אירוע')
    + chipsRow('כמה ימים לפני', 'כמה ימים לפני אירוע מופיעה השאלה במסך הבית: לחסוך לפני, לאזן אחרי או פשוט ליהנות.', [1, 2, 3, 5, 7].map(d => chip((S.evAsk ?? 3) === d, 'stEvAsk', d, d === 1 ? 'יום' : `${d} ימים`)).join(''))
    + sub('חיבור ליומן בטלפון')
    + (on ? `<div class="lbl" style="color:#6ee7a8">מחובר · ${N(n)} אירועים מהיומן${S.calLast ? ` · סונכרן ${new Date(S.calLast).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</div>
        <div class="grid2" style="margin-top:8px"><button type="button" class="btn" data-a="stCalSync" style="min-height:42px">סנכרן עכשיו</button><button type="button" class="btn" data-a="stCalOff" style="min-height:42px">נתק</button></div>`
      : `<div class="lbl">אירועים שתכניס ליומן מסוים בטלפון יופיעו כאן לבד. ככה עושים את זה באייפון:</div>
        <ol class="howto-list"><li>באפליקציית <b>לוח שנה</b>, למטה: <b>לוחות שנה</b> ← <b>הוסף לוח שנה</b>. קורא לו FitPro ובוחר צבע (למשל ירוק).</li>
        <li>לוחץ על ⓘ ליד FitPro ומדליק <b>לוח שנה ציבורי</b>.</li><li>לוחץ <b>שתף קישור</b> ← <b>העתק</b>, ומדביק כאן.</li></ol>
        <div class="lbl">מעכשיו, כל אירוע שתשים בלוח FitPro, האפליקציה תדע עליו.</div>`)
    + (on ? '' : `<button type="button" class="btn v" data-a="stCalGuide" style="min-height:44px;margin-top:8px">חבר איתי צעד אחר צעד</button><div class="lbl" style="text-align:center;margin-top:6px">או להדביק כאן ישר:</div>`)
    + textInput('stCalUrl', S.calUrl || '', 'webcal://… או https://…', 'dir="ltr" inputmode="url"')
    + `<button type="button" class="btn v" data-a="stCalSave" style="min-height:44px;margin-top:8px">${on ? 'עדכן קישור' : 'חבר'}</button>`;
}

function accountFolder() {
  const u = session.user;
  return sub('מראה')
    + chipsRow('צבעי האפליקציה', 'אפשר להחליף מתי שרוצים', [['', 'סגול־ורוד'], ['green', 'ירוק־שחור, כמו פעם']].map(([k, t]) => chip((S.theme || '') === k, 'stTheme', k, t)).join(''))
    + sub('השם שלי')
    + `<div class="lbl">מופיע למעלה במסך הבית: ״המעקב של…״</div>` + textInput('stName', S.name, 'איך קוראים לך?')
    + sub('התחלה מחדש')
    + `<div class="lbl">השאלון מחשב מחדש קלוריות וחלבון. הנתונים שלך לא נמחקים.</div>`
    + `<div class="grid2" style="margin-top:8px"><button type="button" class="btn" data-a="stWelcome" style="min-height:44px">השאלון</button><button type="button" class="btn" data-a="stTour" style="min-height:44px">הסיור באפליקציה</button></div>`
    + sub('החשבון')
    + row(esc(u.email), u.admin ? 'מנהל' : 'משתמש', ic('user'))
    + `<button type="button" class="btn" data-a="stLogout" style="min-height:44px;margin-top:8px">${ic('out')} התנתק</button>`;
}

function moreFolder() {
  const trash = S.trash || [];
  return sub('בקשה למנהל')
    + `<div class="lbl">חסר מאכל או תרגיל? משהו לא עובד? רעיון? זה מגיע ישר למנהל.</div>`
    + `<button type="button" class="btn" data-a="stReq" style="min-height:44px;margin-top:8px">שלח בקשה</button>`
    + sub('גיבוי')
    + row('הורד את כל הנתונים', 'אוכל, אימונים ומשקל, בקובץ שנפתח באקסל', `<button type="button" class="chip" data-a="stExport">הורד</button>`)
    + sub('אוכל שנמחק')
    + `<div class="lbl">מה שמחקת נשמר כאן 4 ימים, ואז נמחק לגמרי.</div>`
    + (trash.length
      ? trash.map((x, j) => row(esc(x.item.n || ''), `${esc(x.meal)} · ${N(x.iso.slice(8) + '.' + +x.iso.slice(5, 7))} · ${N(Math.round(kcalOf(x.item)))} קל׳`, `<button type="button" class="chip" data-a="stUntrash" data-v="${j}">החזר</button>`)).join('')
        + `<button type="button" class="btn" data-a="stTrashAll" style="min-height:42px;margin-top:8px">רוקן הכול</button>`
      : '<div class="lbl">אין כרגע כלום.</div>');
}

function adminFolder() {
  if (A.state === 'idle') loadAdmin();
  const lists = A.state === 'loading' ? '<div class="lbl">טוען…</div>'
    : A.state === 'denied' ? `<div class="soon">כדי לראות משתמשים ובקשות, צריך להוסיף ב־Firebase את הכלל של הניהול. כתבתי לך בצ׳אט מה להדביק.</div>`
    : A.state === 'error' ? `<div class="lbl">לא הצלחתי לטעון. בדוק חיבור.</div><button type="button" class="chip" data-a="stAdminReload">נסה שוב</button>`
    : membersHTML() + sub(`בקשות משתמשים ${A.reqs.length ? N(A.reqs.length) : ''}`) + requestsHTML();
  return serverHTML() + `<button type="button" class="btn v" data-a="stInvite" style="min-height:46px">${ic('user')} שלח את האפליקציה למשתמש</button>`
    + sub('משתמשים') + lists;
}

const ago = iso => {
  if (!iso) return '';
  const days = Math.round((new Date(todayIso() + 'T12:00:00') - new Date(iso.slice(0, 10) + 'T12:00:00')) / 864e5);
  return days <= 0 ? 'היום' : days === 1 ? 'אתמול' : `לפני ${days} ימים`;
};
function membersHTML() {
  const list = [...A.members].sort((a, b) => (b.seen || '').localeCompare(a.seen || ''));
  const invites = (S.invites || []).filter(x => !list.some(m => x.n && m.name === x.n));
  if (!list.length && !invites.length) return '<div class="lbl">עוד אין משתמשים.</div>';
  return list.map(m => row(esc(m.name || m.email), `נכנס ${ago(m.seen)}${m.joined ? ` · הצטרף ${ago(m.joined)}` : ''}`)).join('')
    + invites.map((x, j) => row(esc(x.n || 'בלי שם'), `הוזמן ${ago(x.d)} · עוד לא נכנס`, `<button type="button" class="ib sm3" data-a="stInvDel" data-v="${j}" aria-label="מחק הזמנה">${ic('x')}</button>`)).join('');
}
function requestsHTML() {
  if (!A.reqs.length) return '<div class="lbl">אין בקשות פתוחות.</div>';
  return [...A.reqs].sort((a, b) => b.at - a.at).map(r => `<div class="it" style="align-items:flex-start"><div class="tx"><b style="font-weight:500">${esc(r.t)}</b><small>${esc(r.who)} · ${esc(r.kind)} · ${ago(new Date(r.at).toISOString())}</small></div><button type="button" class="chip on" data-a="stReqDone" data-v="${esc(r.id)}">טופל</button></div>`).join('');
}
/* the FitPro 3 server: connected? AI key in place? */
function serverHTML() {
  if (!serverOn()) return `<div class="soon" style="margin-bottom:10px">השרת (AI, הקלטה, תמונה) עוד לא מחובר.</div>`;
  const p = A.ping;
  const line = !p ? 'בודק…' : p.error ? `לא מחובר: ${esc(p.error)}` : !p.hasKey ? 'מחובר, אבל חסר מפתח AI בשרת' : `מחובר · נשארו לך ${N(p.left)} בקשות AI היום`;
  const good = p && !p.error && p.hasKey;
  return `<div class="it" style="margin-bottom:6px"><div class="tx"><b>שרת</b><small style="color:${good ? '#6ee7a8' : p ? '#ffb4a8' : 'var(--mute)'}">${line}</small></div><button type="button" class="chip" data-a="stPing">בדוק</button></div>`;
}
async function pingServer(show = true) {
  A.ping = null;
  if (show && session.tab === 'settings') render();
  try { A.ping = await call('ping', {}, 30000); } catch (e) { A.ping = { error: e.message }; }
  if (session.tab === 'settings') render();
}

async function loadAdmin() {
  A.state = 'loading';
  if (serverOn()) pingServer(false);
  try { [A.members, A.reqs] = await Promise.all([loadMembers(), loadRequests()]); A.state = 'ok'; }
  catch (e) { A.state = isPermissionError(e) ? 'denied' : 'error'; }
  if (session.tab === 'settings') render();
}

export const settingsScreen = () => {
  return `${header('FitPro', 'הגדרות')}
  ${folder('food', 'אוכל ויעדים', 'קלוריות, חלבון, שעות ארוחות ויום חדש', foodFolder())}
  ${folder('train', 'אימונים', 'סוגים, תוכנית שבועית, מנוחה וצליל', trainFolder())}
  ${folder('cal', 'יומן ואירועים', 'חיבור ליומן בטלפון, ומתי לשאול על אירוע', calFolder())}
  ${folder('prog', 'התקדמות', 'יום הצ׳ק־אין השבועי', progressFolder())}
  ${folder('acc', 'חשבון ומראה', 'צבעים, שם, שאלון, מייל והתנתקות', accountFolder())}
  ${offlineRow()}
  ${folder('more', 'בקשות, גיבוי ומה שנמחק', 'בקשה למנהל, הורדת נתונים, החזרת אוכל', moreFolder())}
  ${isAdmin() ? folder('adm', 'ניהול', 'רק אתה רואה את זה', adminFolder(), 1) : ''}
  <div class="lbl" style="text-align:center" dir="ltr">FitPro ${esc(VERSION)}</div>`;
};

/* text fields save as you type; folders remember if they are open */
export function bindSettings() {
  const n = document.getElementById('stName');
  if (n) n.oninput = () => update({ name: n.value.trim() });
  const p = document.getElementById('stPhrase');
  if (p) p.oninput = () => update({ phrase: p.value.trim() });
  document.querySelectorAll('details.sf').forEach(d => { d.ontoggle = () => { open[d.dataset.f] = d.open; }; });
}

/* ---------- the invite sheet ---------- */
let invName = '';
const invMsg = () => `היי${invName ? ' ' + invName : ''}! הנה FitPro, אפליקציה למעקב אוכל ואימונים:\n${APP_URL}\nנכנסים, לוחצים ״אין לי חשבון, להרשמה״ ופותחים חשבון עם מייל וסיסמה. הנתונים שלך שמורים רק לך.`;
/* the link is shown left-to-right so it doesn't flip inside the Hebrew text */
const msgHTML = m => esc(m).replace(APP_URL, `<bdi dir="ltr">${APP_URL}</bdi>`);
const BTN = 'min-height:48px;text-decoration:none;color:inherit;display:flex;align-items:center;justify-content:center;gap:8px';
function inviteSheet() {
  const m = invMsg();
  return {
    title: 'שלח את האפליקציה',
    body: `<div class="lbl">למי שולחים? (לא חובה)</div>${textInput('invName', invName, 'שם')}
    <div class="lbl">המשתמש פותח חשבון משלו. הנתונים שלו נפרדים משלך, והוא לא רואה את הניהול.</div>
    <div id="invMsg" class="card" style="background:var(--card2);font-size:14px;line-height:1.6;white-space:pre-line">${msgHTML(m)}</div>`,
    foot: `<a id="invWa" class="btn v" style="${BTN};color:#fff" href="https://wa.me/?text=${encodeURIComponent(m)}" target="_blank" rel="noopener" data-a="stInvSent">שלח בוואטסאפ</a>
    <div class="grid2" style="margin-top:8px"><a id="invSms" class="btn" style="${BTN}" href="sms:?&body=${encodeURIComponent(m)}" data-a="stInvSent">הודעה רגילה</a><button type="button" class="btn" data-a="stInvCopy">העתק</button></div>`
  };
}
document.addEventListener('input', e => {
  if (e.target.id !== 'invName') return;
  invName = e.target.value.trim();
  const m = invMsg();
  document.getElementById('invMsg').innerHTML = msgHTML(m);
  document.getElementById('invWa').href = 'https://wa.me/?text=' + encodeURIComponent(m);
  document.getElementById('invSms').href = 'sms:?&body=' + encodeURIComponent(m);
});

/* ---------- the request sheet ---------- */
let req = { kind: REQ_KINDS[0], t: '' };
function requestSheet() {
  return {
    title: 'בקשה למנהל',
    body: `<div class="chips">${REQ_KINDS.map(k => chip(req.kind === k, 'stReqKind', k, k)).join('')}</div>
    <div class="inp" style="margin-top:4px"><textarea id="reqT" rows="4" placeholder="${req.kind === 'מאכל חסר' ? 'איזה מאכל? אם יש, כתוב גם קלוריות ל־100 גרם' : req.kind === 'תרגיל חסר' ? 'איזה תרגיל? לאיזה שריר?' : 'מה קרה? או מה הרעיון?'}" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;resize:none;padding:8px 0">${esc(req.t)}</textarea></div>`,
    foot: `<button type="button" class="btn v" data-a="stReqSend">שלח</button>`
  };
}
document.addEventListener('input', e => { if (e.target.id === 'reqT') req.t = e.target.value; });

/* ---------- backup: one file that opens in Excel ---------- */
async function exportAll() {
  toast('מכין את הקובץ…');
  let days = [];
  try { days = await loadAllDays(session.user.uid); } catch (_) { return toast('לא הצלחתי לטעון את האוכל. בדוק חיבור'); }
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['סוג', 'תאריך', 'פרט', 'כמות', 'קלוריות', 'חלבון']];
  for (const d of days.sort((a, b) => a.iso.localeCompare(b.iso)))
    for (const m of MEALS) for (const it of (d.meals && d.meals[m]) || [])
      rows.push(['אוכל · ' + m, d.iso, it.n || '', labelOf(it), Math.round(kcalOf(it)), Math.round(macroOf(it, 'p'))]);
  for (const w of [...session.workouts].sort((a, b) => (a.date || '').localeCompare(b.date || '')))
    for (const e of w.items || [{ ex: w.name || '' }])
      rows.push(['אימון · ' + (w.name || ''), w.date || '', e.ex || '', (e.sets || []).filter(s => s.r).map(s => `${s.w || 0}×${s.r}`).join(' '), '', '']);
  for (const w of [...S.weights].sort((a, b) => a.d.localeCompare(b.d))) rows.push(['שקילה', w.d, 'משקל', w.kg, '', '']);
  for (const [k, list] of Object.entries(S.measures || {})) for (const x of list) rows.push(['היקף', x.d, k, x.cm, '', '']);
  const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `FitPro-${todayIso()}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- give back a deleted food ---------- */
async function untrash(j) {
  const t = S.trash[j];
  if (!t) return;
  const back = { ...t.item };
  if (session.day && session.day.iso === t.iso) {
    const list = session.day.meals[t.meal];
    list.splice(Math.min(t.idx ?? 0, list.length), 0, back);
    dayChanged();
  } else {
    try {
      const d = (await loadDay(session.user.uid, t.iso)) || { meals: {} };
      d.meals = d.meals || {};
      d.meals[t.meal] = [...(d.meals[t.meal] || []), back];
      await Promise.race([saveDay(session.user.uid, t.iso, d), new Promise(r => setTimeout(r, 1500))]);
    } catch (_) { return toast('לא הצלחתי להחזיר. בדוק חיבור'); }
  }
  update({ trash: S.trash.filter((_, i) => i !== j) });
  render(); toast('הוחזר');
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/* without internet: is the whole app saved on this phone? */
function offlineRow() {
  if (!('serviceWorker' in navigator)) return '';
  if (!offline.total && !offline.asked) { offline.asked = true; offlineCheck(false).then(() => session.render && session.render()); }
  const ok = offline.total && offline.have === offline.total;
  return `<div class="card off-row"><div><b>${ok ? '✓ מוכן לעבודה בלי אינטרנט' : offline.total ? 'עוד לא הכל שמור לעבודה בלי אינטרנט' : 'בודק אם האפליקציה שמורה על הטלפון…'}</b>
    <small>${offline.total ? `${N(offline.have)} מתוך ${N(offline.total)} חלקים שמורים על הטלפון${ok ? '. מאגר המזון והמוצרים שסרקת עובדים גם בלי אינטרנט' : ''}` : ''}</small></div>
    ${ok ? '' : `<button type="button" class="chip" data-a="stOffFix">${offline.busy ? 'שומר…' : 'שמור עכשיו'}</button>`}</div>`;
}

addActions({
  async stOffFix() { if (!navigator.onLine) return toast('צריך אינטרנט כדי לשמור'); offline.busy = true; session.render(); await offlineCheck(true, 30000); offline.busy = false; session.render(); },
  stGoal: v => { update({ goal: clamp(S.goal + +v, 1200, 6000) }); render(); },
  stProt: v => { update({ protein: clamp(S.protein + +v, 40, 300) }); render(); },
  stMeal: v => {
    const [k, d] = [String(v).replace('-', ''), String(v).startsWith('-') ? -1 : 1];
    const m = { ...S.mealH }, lim = { b: [6, 14], l: [12, 19], d: [18, 24] }[k];
    m[k] = clamp(m[k] + d, ...lim);
    if (m.l <= m.b) m.l = m.b + 1;
    if (m.d <= m.l) m.d = m.l + 1;
    update({ mealH: m }); render();
  },
  stDayStart: v => { update({ dayStart: +v }); render(); },
  stType: v => { update({ types: { ...S.types, [v]: !S.types[v] } }); render(); },
  stPlan: v => {
    const [k, d] = [String(v).replace('-', ''), String(v).startsWith('-') ? -1 : 1];
    update({ weekPlan: { ...S.weekPlan, [k]: clamp(((S.weekPlan || {})[k] || 0) + d, 0, 7) } }); render();
  },
  stAutoRest: () => { update({ autoRest: S.autoRest === false }); render(); },
  stRest: v => { update({ restDef: clamp(S.restDef + +v, 15, 600) }); render(); },
  stSound: v => { update({ sound: v }); wakeSound(); playEndSound(); render(); },
  stSoundTest: () => { wakeSound(); playEndSound(); },
  stSets: v => { update({ defSets: clamp((S.defSets || 3) + +v, 1, 8) }); render(); },
  stTheme: v => { update({ theme: v }); render(); },
  stWelcome: () => openWelcome(),
  stBar: v => { update({ barKg: Math.max(0, Math.min(40, (S.barKg ?? 20) + +v)) }); render(); },
  stFavDel: v => { update({ favs: (S.favs || []).filter(f => f.id !== v) }); render(); toast('נמחק'); },
  stMealDel: v => { const m = (S.savedMeals || [])[+v]; if (!m) return; toast(`למחוק את "${m.name}"?`, { action: 'stMealDelYes', label: 'מחק', value: v }); },
  stMealCat: v => { const L = [...(S.savedMeals || [])], m = L[+v]; if (!m) return; const i = MEALS.indexOf(m.cat); L[+v] = { ...m, cat: MEALS[(i + 1) % MEALS.length] }; update({ savedMeals: L }); render(); },
  stMealDelYes: v => { update({ savedMeals: (S.savedMeals || []).filter((_, i) => i !== +v) }); render(); toast('נמחק'); },
  stEvAsk: v => { update({ evAsk: +v }); render(); },
  async stCalSave() {
    const v = (document.getElementById('stCalUrl')?.value || '').trim().replace(/^webcal:\/\//i, 'https://');
    if (!/^https:\/\/\S+$/.test(v)) return toast('הדבק את הקישור ליומן');
    if (!serverOn()) return toast('השרת לא מחובר');
    update({ calUrl: v, calLast: 0 });
    toast('מתחבר ליומן…');
    try { const r = await syncPhone(true); render(); toast(`מחובר! ${r.count} אירועים מהיומן`); }
    catch (e) { toast(e.message); }
  },
  async stCalSync() { try { const r = await syncPhone(true); render(); toast(`סונכרן: ${r.count} אירועים`); } catch (e) { toast(e.message); } },
  stCalOff: () => toast('לנתק את היומן? אירועים שכבר הגיעו יישארו', { action: 'stCalOffYes', label: 'נתק' }),
  stCalOffYes: () => { update({ calUrl: '', calLast: 0 }); render(); toast('היומן נותק'); },
  stTour: () => startTour(),
  stCalGuide: () => openCalGuide(),
  stCiDay: v => { update({ ciDay: +v }); render(); },
  async stLogout() { await flush(); Object.assign(A, { members: null, reqs: null, state: 'idle' }); await logout(); toast('התנתקת'); },
  /* requests */
  stReq: () => { req = { kind: REQ_KINDS[0], t: '' }; session.sheet = requestSheet; render(); },
  stReqKind: v => { req.kind = v; render(); },
  async stReqSend() {
    const t = req.t.trim();
    if (t.length < 2) return toast('כתוב מה הבקשה');
    const r = { id: newId(), uid: session.user.uid, who: S.name || session.user.email, email: session.user.email, kind: req.kind, t, at: Date.now() };
    try { await sendRequest(r); } catch (e) { return toast(isPermissionError(e) ? 'השליחה עוד לא פתוחה. המנהל צריך לסיים הגדרה' : 'לא נשלח. בדוק חיבור ונסה שוב'); }
    session.sheet = null; render(); toast('נשלח למנהל');
  },
  /* backup and trash */
  stExport: () => exportAll(),
  stUntrash: v => untrash(+v),
  stTrashAll: () => toast('למחוק לגמרי את כל מה שבפח?', { action: 'stTrashAllYes', label: 'מחק' }),
  stTrashAllYes: () => { update({ trash: [] }); render(); toast('הפח ריק'); },
  /* admin */
  stInvite: () => { invName = ''; session.sheet = inviteSheet; render(); },
  stInvSent: () => { update({ invites: [...(S.invites || []), { n: invName, d: todayIso() }].slice(-30) }); setTimeout(() => { session.sheet = null; render(); }, 400); },
  async stInvCopy() {
    try { await navigator.clipboard.writeText(invMsg()); toast('הועתק. אפשר להדביק בכל מקום'); }
    catch (_) { toast('לא הצלחתי להעתיק. סמן את ההודעה והעתק ידנית'); }
    update({ invites: [...(S.invites || []), { n: invName, d: todayIso() }].slice(-30) });
  },
  stInvDel: v => { update({ invites: (S.invites || []).filter((_, i) => i !== +v) }); render(); },
  async stReqDone(v) {
    try { await deleteRequest(v); } catch (_) { return toast('לא הצלחתי. בדוק חיבור'); }
    A.reqs = A.reqs.filter(r => r.id !== v); render(); toast('סומן כטופל');
  },
  stAdminReload: () => loadAdmin(),
  stPing: () => pingServer()
});
