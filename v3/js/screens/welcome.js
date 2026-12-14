/* The welcome questionnaire for a new user (and again from Settings).
   hello → details (+BMI) → goal and pace → your day → workouts → summary (calories and protein, explained) → the tour.
   Full screen, one question per screen, a back arrow on every step. */
import { S, session, update, todayIso, openDay } from '../state.js';
import { ic, esc, N, fmt, addActions, toast } from '../ui.js';
import { startTour } from '../tour.js';
import { syncPhone } from '../events.js';
import { serverOn } from '../server.js';

const GOALS = {
  lose: { t: 'חיטוב', s: 'להוריד שומן', what: 'אוכלים פחות ממה שהגוף שורף, כדי שהגוף ישתמש בשומן.', how: 'חלבון גבוה ואימוני כוח שומרים על השריר בזמן שהשומן יורד.' },
  gain: { t: 'מסה נקייה', s: 'לעלות במשקל, בעיקר שריר', what: 'אוכלים קצת יותר ממה שהגוף שורף, כדי שיהיה לגוף חומר לבנות שריר.', how: 'עודף קטן: רוב העלייה היא שריר. עודף גדול לא בונה יותר שריר, רק מוסיף שומן.' },
  recomp: { t: 'שריר וירידה בשומן', s: 'לבנות שריר ולהוריד שומן, בלי שהמשקל יזוז הרבה', what: 'אוכלים טיפה מתחת למה שהגוף שורף. המשקל כמעט לא זז, אבל הגוף משתנה.', how: 'מתאים במיוחד למי שמתחיל להתאמן או חוזר אחרי הפסקה.' },
  maintain: { t: 'שמירה', s: 'להישאר באותו משקל', what: 'אוכלים בערך מה שהגוף שורף.', how: 'המשקל נשאר יציב, ושומרים על הכושר.' }
};
const PCT = { lose: { slow: -.10, normal: -.15, fast: -.20 }, gain: { slow: .03, normal: .05, fast: .08 }, recomp: { slow: -.02, normal: -.05, fast: -.08 }, maintain: { slow: 0, normal: 0, fast: 0 } };
const RATES = [['slow', 'איטי'], ['normal', 'מתון'], ['fast', 'מהיר']];
const WHY = { lose: 'מתון מספיק מהר כדי לראות שינוי, ומספיק לאט כדי לשמור על השריר בלי להיות רעב כל הזמן.', gain: 'מתון בונה שריר כמעט באותו קצב כמו מהיר, אבל עם הרבה פחות שומן.', recomp: 'מתון נותן לגוף מספיק אוכל לבנות שריר, ועדיין להוריד שומן לאט.' };
const JOBS = [['desk', 'יושב רוב היום', 'משרד, לימודים, שמירה, נהיגה'], ['feet', 'הרבה על הרגליים', 'מכירות, מלצרות, הוראה'], ['physical', 'עבודה פיזית', 'בניין, מחסן, חקלאות']];
/* the steps. A new user also gets the phone set-up, once: putting the app on the home screen (only if it was
   opened in the browser) and connecting the phone calendar, step by step. Running the questionnaire again skips them. */
const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const stepsOf = () => W.only ? ['יומן'] : ['שלום', ...(!S.onboarded && !isApp() ? ['מסך הבית'] : []), 'פרטים', 'מטרה', 'היום', 'אימונים', 'סיכום', ...(!S.onboarded ? ['יומן'] : [])];

let W = null;   // { step, d: answers, adj, adjP }

/* ---------- the calculation (same as the old app) ---------- */
export function targets(d) {
  const w = +d.weight, h = +d.height, a = +d.age;
  if (!(a >= 13 && a <= 100 && h >= 120 && h <= 230 && w >= 30 && w <= 300)) return null;
  const male = d.sex !== 'f', bmi = w / ((h / 100) ** 2);
  const bmr = 10 * w + 6.25 * h - 5 * a + (male ? 5 : -161);          // what the body burns resting (Mifflin-St Jeor)
  const base = bmr * { desk: 1.4, feet: 1.6, physical: 1.8 }[d.job];   // with the kind of day you have
  const days = Math.min(6, (d.str || 0) + (d.run ? d.runs : 0) + (d.cardio ? d.cars : 0));
  const exercise = 2.5 * w * (d.dur / 60) * days / 7;                  // workouts, spread over the week
  const tdee = base + exercise;
  let pct = PCT[d.goal][d.goal === 'maintain' ? 'normal' : d.rate];
  const careful = a < 18 || bmi < 18.5;                                // never a deficit for teens or underweight
  if (careful && pct < 0) pct = 0;
  let change = tdee * pct;
  if (change < 0) change = Math.max(change, d.goal === 'recomp' ? -200 : -500);
  const cal = Math.round(Math.max(male ? 1500 : 1200, tdee + change) / 10) * 10;
  const refW = bmi >= 30 ? 25 * (h / 100) ** 2 : w, gkg = { lose: 2, recomp: 2, gain: 1.8, maintain: 1.6 }[d.goal];
  return { bmi: Math.round(bmi * 10) / 10, bmiCat: bmi < 18.5 ? 'נמוך מהתקין' : bmi < 25 ? 'תקין' : bmi < 30 ? 'מעל התקין' : 'גבוה', bmr: Math.round(bmr), base: Math.round(base),
    exercise: Math.round(exercise), tdee: Math.round(tdee), change: Math.round(cal - tdee), cal, prot: Math.round(refW * gkg), gkg, careful, weekly: Math.round((cal - tdee) * 7 / 7700 * 100) / 100 };
}

/* only accounts opened after the questionnaire existed (13.12.2026, evening) get it by themselves.
   Everyone from before never sees it pop up; it is always there in Settings ← חשבון. */
const SINCE = '2026-12-13T22:00:00Z';
export const needsWelcome = () => !S.onboarded && !!S.createdAt && S.createdAt > SINCE;

export function openWelcome() {
  const p = S.profile || {};
  W = { step: 0, adj: 0, adjP: 0, cal: calStart(), d: {
    name: S.name || '', sex: p.sex || 'm', age: p.age || '', height: p.height || '', weight: p.weight || ((S.weights || []).slice(-1)[0] || {}).kg || '',
    goal: p.goal || '', rate: p.rate || 'normal', job: p.job || '', night: (S.dayStart || 0) > 0,
    str: (S.weekPlan || {}).strength ?? 3, dur: p.dur || 40, run: !!(S.types || {}).run, runs: (S.weekPlan || {}).run || 2, cardio: !!(S.types || {}).cardio, cars: (S.weekPlan || {}).cardio || 2 } };
  session.welcome = true;
  session.render();
}

/* ---------- the screen ---------- */
const opt = (on, action, value, title, sub) => `<button type="button" class="wq-opt${on ? ' on' : ''}" data-a="${action}" data-v="${value}"><span><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${on ? ic('check') : ''}</button>`;
const field = (id, label, value, unit, extra = '') => `<label class="wq-f"><span>${label}</span><span class="wq-in"><input id="${id}" value="${esc(value)}" inputmode="numeric" ${extra}>${unit ? `<em>${unit}</em>` : ''}</span></label>`;
const nudge = (action, label) => `<div class="stp" style="justify-content:center;margin-top:6px"><button type="button" data-a="${action}" data-v="-1" aria-label="פחות ${label}">−</button><button type="button" data-a="${action}" data-v="1" aria-label="יותר ${label}">+</button></div>`;
const step = (v, action, min, max) => `<div class="stp"><button type="button" data-a="${action}" data-v="-1" ${v <= min ? 'disabled' : ''} aria-label="פחות">−</button><b class="nums">${v}</b><button type="button" data-a="${action}" data-v="1" ${v >= max ? 'disabled' : ''} aria-label="יותר">+</button></div>`;

/* the calendar guide on its own (from Settings) */
export function openCalGuide() {
  W = { step: 0, only: true, d: {}, cal: calStart() };
  session.welcome = true;
  session.render();
}

export function welcomeScreen() {
  const d = W.d, STEPS = stepsOf(), s = W.step, name = STEPS[s], last = s === STEPS.length - 1;
  const bar = STEPS.length > 6 ? `<div class="wq-prog">${STEPS.map((_, i) => `<span class="${i < s ? 'done' : i === s ? 'on' : ''}"></span>`).join('')}</div><div class="lbl wq-where">שלב <span class="nums">${s + 1}</span> מתוך <span class="nums">${STEPS.length}</span> · ${name}</div>`
    : STEPS.length > 1 ? `<div class="wq-bar">${STEPS.map((t, i) => `<span class="${i <= s ? 'on' : ''}">${t}</span>`).join('')}</div>` : '';
  const top = `<div class="wq-top">${s ? `<button type="button" class="ib back" data-a="wqBack" aria-label="חזרה">${ic('back')}</button>` : '<span></span>'}${S.onboarded || W.only ? `<button type="button" class="wq-skip" data-a="wqClose">סגור</button>` : `<button type="button" class="wq-skip" data-a="wqSkip">דלג</button>`}</div>`;
  const PAGES = { 'שלום': hello, 'מסך הבית': homeScreen, 'פרטים': details, 'מטרה': goal, 'היום': day, 'אימונים': train, 'סיכום': summary, 'יומן': calPage };
  if (name === 'יומן') return `<div class="wq">${top}${bar}<div class="wq-body">${calPage()}</div><div class="wq-foot">${calFoot()}</div></div>`;
  return `<div class="wq">${top}${bar}<div class="wq-body">${PAGES[name](d)}</div>
  <div class="wq-foot">${last && S.onboarded
    ? `<button type="button" class="btn v" data-a="wqClose">סגור בלי לשנות כלום</button><button type="button" class="btn" data-a="wqApply" style="margin-top:8px;min-height:46px">עדכן את היעדים שלי לפי השאלון</button>`
    : `<button type="button" class="btn v" data-a="wqNext">${last ? 'בוא נתחיל' : s === 0 ? 'יאללה' : 'הבא'}</button>`}</div></div>`;
}

const hello = d => `<h1 class="wq-h">ברוך הבא ל־FitPro</h1>
  <p class="wq-p">כמה שאלות קצרות, ונחשב לך כמה לאכול וכמה חלבון. זה לוקח בערך דקה, ואפשר לשנות הכל אחר כך בהגדרות.</p>
  <label class="wq-f"><span>איך קוראים לך?</span><span class="wq-in"><input id="wqName" value="${esc(d.name)}" placeholder="השם שלך" autocomplete="given-name" inputmode="text"></span></label>`;

function details(d) {
  const t = targets(d);
  return `<h1 class="wq-h">קצת עליך</h1><p class="wq-p">בשביל לחשב כמה הגוף שלך שורף ביום.</p>
  <div class="seg">${[['m', 'גבר'], ['f', 'אישה']].map(([k, n]) => `<button type="button" class="${d.sex === k ? 'on' : ''}" data-a="wqSex" data-v="${k}">${n}</button>`).join('')}</div>
  <div class="wq-grid">${field('wqAge', 'גיל', d.age, 'שנים')}${field('wqH', 'גובה', d.height, 'ס״מ')}${field('wqW', 'משקל', d.weight, 'ק״ג', 'inputmode="decimal"')}</div>
  <div class="card wq-note" id="wqBmi">${bmiHTML(t)}</div>`;
}
const bmiHTML = t => t ? `<b>מדד מסת גוף: <span class="nums">${t.bmi}</span></b> · ${t.bmiCat}<small>זה רק מספר כללי לפי גובה ומשקל. הוא לא יודע כמה שריר יש לך.</small>` : '<small>אחרי שתמלא גיל, גובה ומשקל, יופיע כאן מדד מסת הגוף.</small>';

function goal(d) {
  const g = GOALS[d.goal];
  return `<h1 class="wq-h">מה המטרה?</h1>
  ${Object.entries(GOALS).map(([k, x]) => opt(d.goal === k, 'wqGoal', k, x.t, x.s)).join('')}
  ${g ? `<div class="card wq-note"><b>מה עושים</b><small>${g.what} ${g.how}</small></div>
  ${d.goal !== 'maintain' ? `<div class="wq-sub">באיזה קצב?</div><div class="seg">${RATES.map(([k, n]) => `<button type="button" class="${d.rate === k ? 'on' : ''}" data-a="wqRate" data-v="${k}">${n}${k === 'normal' ? ' (מומלץ)' : ''}</button>`).join('')}</div><div class="lbl">${WHY[d.goal]}</div>` : ''}` : ''}`;
}

const day = d => `<h1 class="wq-h">איך נראה היום שלך?</h1><p class="wq-p">לא כולל אימונים, עליהם בשלב הבא.</p>
  ${JOBS.map(([k, t, s]) => opt(d.job === k, 'wqJob', k, t, s)).join('')}
  <div class="wq-sub">עובד גם בלילות?</div>
  ${opt(d.night, 'wqNight', '', 'כן, יש לי משמרות לילה', 'היום באפליקציה יתחיל ב־4 בבוקר ולא בחצות, כדי שארוחה בלילה תיספר לאותו יום')}`;

const train = d => `<h1 class="wq-h">אימונים</h1>
  <div class="it"><div class="tx"><b>אימוני כוח בשבוע</b><small>חדר כושר או משקולות</small></div>${step(d.str, 'wqStr', 0, 6)}</div>
  <div class="wq-sub">כמה זמן אימון בערך?</div>
  <div class="seg">${[30, 40, 50].map(m => `<button type="button" class="${d.dur === m ? 'on' : ''}" data-a="wqDur" data-v="${m}">${m === 50 ? 'שעה' : m + ' דק׳'}</button>`).join('')}</div>
  <div class="wq-sub">עוד משהו?</div>
  ${opt(d.run, 'wqRun', '', 'ריצה', 'מוסיף באפליקציה לשונית לריצות')}
  ${d.run ? `<div class="it"><div class="tx"><b>ריצות בשבוע</b></div>${step(d.runs, 'wqRuns', 1, 6)}</div>` : ''}
  ${opt(d.cardio, 'wqCardio', '', 'אירובי', 'הליכון, אופניים, אליפטיקל')}
  ${d.cardio ? `<div class="it"><div class="tx"><b>אירובי בשבוע</b></div>${step(d.cars, 'wqCars', 1, 6)}</div>` : ''}`;

function summary(d) {
  const t = targets(d);
  if (!t) return `<h1 class="wq-h">חסר משהו</h1><p class="wq-p">תחזור לשלב "פרטים" ותמלא גיל, גובה ומשקל.</p>`;
  const cal = t.cal + W.adj, prot = t.prot + W.adjP, g = GOALS[d.goal];
  return `<h1 class="wq-h">${d.name ? esc(d.name) + ', זה' : 'זה'} היעד שלך</h1>
  <div class="hero wq-res"><div><div class="nums wq-big">${fmt(cal)}</div><div class="lbl">קלוריות ביום</div>${nudge('wqAdj', 'קלוריות')}</div>
  <div><div class="nums wq-big">${prot}</div><div class="lbl">גרם חלבון ביום</div>${nudge('wqAdjP', 'חלבון')}</div></div>
  <div class="card wq-note"><b>איך הגענו לזה</b>
    <div class="wq-row"><span>הגוף שורף במנוחה</span><b class="nums">${fmt(t.bmr)}</b></div>
    <div class="wq-row"><span>עם היום שלך</span><b class="nums">${fmt(t.base)}</b></div>
    <div class="wq-row"><span>האימונים, בממוצע ליום</span><b class="nums">+${fmt(t.exercise)}</b></div>
    <div class="wq-row"><span>בסך הכל הגוף שורף</span><b class="nums">${fmt(t.tdee)}</b></div>
    <div class="wq-row"><span>${g.t}</span><b class="nums">${t.change > 0 ? '+' : ''}${fmt(t.change)}</b></div>
    <small>חלבון: <span class="nums">${t.gkg}</span> גרם לכל קילו משקל. ${t.weekly ? `בקצב הזה המשקל ${t.weekly > 0 ? 'יעלה' : 'ירד'} בערך <span class="nums">${Math.abs(t.weekly)}</span> ק״ג בשבוע.` : 'המשקל אמור להישאר יציב.'}</small>
    ${t.careful && PCT[d.goal][d.rate] < 0 ? '<small style="color:#ffd27a">לפי הגיל או המשקל, לא שמנו גירעון. אם בכל זאת רוצים לרדת, כדאי לדבר עם רופא או דיאטנית.</small>' : ''}
  </div>
  ${S.onboarded ? `<div class="lbl" style="color:var(--vi)">שום דבר לא השתנה. ההגדרות שלך נשארות כמו שהן, אלא אם תלחץ למטה על "עדכן את היעדים שלי". עכשיו: ${N(fmt(S.goal))} קלוריות ו־${N(S.protein)} גרם חלבון.</div>` : ''}
  <div class="lbl">המספרים האלה הם נקודת התחלה. אחרי שבועיים־שלושה מסתכלים על ממוצע השקילות ומתקנים.</div>`;
}

/* ---------- putting the app on the home screen (only when it was opened in the browser) ---------- */
function homeScreen() {
  const ip = isIphone();
  return `<h1 class="wq-h">קודם, שים את האפליקציה במסך הבית</h1>
  <p class="wq-p">ככה היא נפתחת כמו אפליקציה רגילה, במסך מלא, והשעון של המנוחה וההתראות עובדים טוב. עושים את זה פעם אחת.</p>
  <div class="card wq-guide"><ol class="wq-steps">${(ip ? [
    'למטה בספארי לוחצים על כפתור השיתוף <span class="wq-key">⬆︎</span> (ריבוע עם חץ למעלה).',
    'גוללים קצת למטה ולוחצים <b>הוסף למסך הבית</b>.',
    'למעלה מימין לוחצים <b>הוסף</b>.',
    'סוגרים את ספארי ופותחים את <b>FitPro</b> מהמסך הבית. נכנסים עם אותו מייל, והשאלות ימשיכו משם.'
  ] : [
    'למעלה בכרום לוחצים על <span class="wq-key">⋮</span> (שלוש נקודות).',
    'לוחצים <b>הוספה למסך הבית</b> או <b>התקנת אפליקציה</b>.',
    'מאשרים, ופותחים את <b>FitPro</b> מהמסך הבית.'
  ]).map(t => `<li>${t}</li>`).join('')}</ol></div>
  <div class="lbl">רוצה לעשות את זה אחר כך? אפשר להמשיך כאן, ולהוסיף למסך הבית מתי שנוח.</div>`;
}

/* ---------- connecting the phone calendar, one small step at a time ---------- */
function calStart() { return { os: isIphone() ? 'ios' : '', sub: 0, url: S.calUrl || '', busy: false, ok: !!S.calUrl, n: 0, err: '' }; }
const CAL = {
  ios: [
    { t: 'יוצרים לוח שנה של FitPro', s: 'פותחים את אפליקציית <b>לוח שנה</b> של האייפון. למטה באמצע לוחצים <b>לוחות שנה</b>, ואז למטה משמאל <b>הוסף לוח שנה</b> ← <b>הוסף לוח שנה</b>. בשם כותבים <b>FitPro</b>, בוחרים צבע (למשל ירוק) ולוחצים <b>סיום</b>.', open: true },
    { t: 'הופכים אותו לציבורי', s: 'באותה רשימה של לוחות השנה, לוחצים על <b>ⓘ</b> שליד FitPro. גוללים למטה ומדליקים את <b>לוח שנה ציבורי</b>.', note: '"ציבורי" אומר רק שמי שיש לו את הקישור הארוך יכול לקרוא אותו. אף אחד לא ימצא אותו בלי הקישור, ושמים בו רק אירועים שקשורים לאוכל ולאימונים.' },
    { t: 'מעתיקים את הקישור', s: 'מיד מתחת למתג מופיע <b>שתף קישור…</b>. לוחצים עליו ← <b>העתק</b>.' },
    { t: 'מדביקים כאן', paste: true }
  ],
  google: [
    { t: 'פותחים את ההגדרות של יומן גוגל', s: 'לוחצים על הכפתור למטה. ייפתח האתר של יומן גוגל (אם צריך, נכנסים עם החשבון של היומן).', link: 'https://calendar.google.com/calendar/r/settings' },
    { t: 'בוחרים את היומן', s: 'בצד, תחת <b>הגדרות של היומנים שלי</b>, לוחצים על היומן שרוצים (אפשר ליצור יומן חדש בשם FitPro דרך <b>הוספת יומן</b>).' },
    { t: 'מעתיקים את הכתובת הסודית', s: 'גוללים למטה עד <b>כתובת סודית בפורמט iCal</b>, ולוחצים על סמל ההעתקה שלידה.', note: 'זו כתובת סודית: לא שולחים אותה לאף אחד.' },
    { t: 'מדביקים כאן', paste: true }
  ]
};
function calPage() {
  const c = W.cal;
  const head = `<h1 class="wq-h">מחברים את היומן בטלפון</h1>
  <p class="wq-p">אירועים שתכניס ליומן (חתונה, ארוחה משפחתית, יום הולדת) יופיעו באפליקציה לבד. כמה ימים לפני, האפליקציה תשאל איך להתכונן, ותזיז את יעד הקלוריות סביב האירוע. עושים את זה פעם אחת, וזהו.</p>`;
  if (c.ok) return `${head}<div class="card wq-done">${ic('check')}<div><b>היומן מחובר</b><small>${c.n ? `הגיעו ${N(c.n)} אירועים מהיומן. ` : ''}מעכשיו, כל אירוע שתשים ביומן הזה יגיע לאפליקציה לבד.</small></div></div>`;
  if (!c.os) return `${head}<div class="wq-sub">איזה יומן יש לך?</div>
    ${opt(false, 'wqCalOs', 'ios', 'אייפון', 'לוח השנה של אפל')}${opt(false, 'wqCalOs', 'google', 'יומן גוגל', 'אנדרואיד, או אייפון עם יומן גוגל')}`;
  const L = CAL[c.os], st = L[c.sub];
  return `${head}
  <div class="wq-prog">${L.map((_, i) => `<span class="${i < c.sub ? 'done' : i === c.sub ? 'on' : ''}"></span>`).join('')}</div>
  <div class="card wq-guide"><div class="wq-num nums">${c.sub + 1}</div><b class="wq-gt">${st.t}</b>
  ${st.paste ? `<div class="lbl">הקישור מתחיל ב־<span dir="ltr">webcal://</span> או <span dir="ltr">https://</span></div>
    <input id="wqCalUrl" class="wq-url" dir="ltr" inputmode="url" placeholder="הדבק כאן את הקישור" value="${esc(c.url)}">
    ${navigator.clipboard && navigator.clipboard.readText ? `<button type="button" class="btn" data-a="wqCalPaste" style="min-height:42px;margin-top:8px">הדבק מהלוח</button>` : ''}
    ${c.err ? `<div class="wq-err">${esc(c.err)}</div>` : ''}`
    : `<p class="wq-p" style="color:inherit">${st.s}</p>${st.note ? `<div class="lbl">${st.note}</div>` : ''}
    ${st.open ? `<a class="btn" href="calshow:" style="min-height:42px;margin-top:4px">פתח את לוח השנה</a>` : ''}
    ${st.link ? `<a class="btn" href="${st.link}" target="_blank" rel="noopener" style="min-height:42px;margin-top:4px">פתח את יומן גוגל</a>` : ''}`}
  </div>
  <button type="button" class="wq-link" data-a="wqCalOs" data-v="">${c.os === 'ios' ? 'אני משתמש ביומן גוגל' : 'יש לי אייפון ואני משתמש ביומן שלו'}</button>`;
}
function calFoot() {
  const c = W.cal, end = W.only ? 'סיום' : 'בוא נתחיל';
  if (c.ok) return `<button type="button" class="btn v" data-a="wqNext">${end}</button>`;
  if (!c.os) return `<button type="button" class="btn" data-a="wqNext">${W.only ? 'סגור' : 'לא עכשיו, בוא נתחיל'}</button>`;
  const st = CAL[c.os][c.sub];
  return `${st.paste ? `<button type="button" class="btn v" data-a="wqCalGo" ${c.busy ? 'disabled' : ''}>${c.busy ? 'מתחבר…' : 'חבר את היומן'}</button>`
    : `<button type="button" class="btn v" data-a="wqCalStep" data-v="1">עשיתי, הבא</button>`}
  <div class="grid2" style="margin-top:8px">${c.sub ? `<button type="button" class="btn" data-a="wqCalStep" data-v="-1" style="min-height:42px">שלב קודם</button>` : '<span></span>'}<button type="button" class="btn" data-a="wqNext" style="min-height:42px">${W.only ? 'סגור' : 'אחר כך'}</button></div>`;
}

/* ---------- moving between steps ---------- */
function problem(s, d) {
  s = stepsOf()[s];
  if (s === 'פרטים') {
    if (!(+d.age >= 13 && +d.age <= 100)) return 'כתוב גיל';
    if (!(+d.height >= 120 && +d.height <= 230)) return 'כתוב גובה בס״מ, למשל 174';
    if (!(+d.weight >= 30 && +d.weight <= 300)) return 'כתוב משקל בק״ג, למשל 63.5';
  }
  if (s === 'מטרה' && !d.goal) return 'בחר מטרה';
  if (s === 'היום' && !d.job) return 'בחר איך נראה היום שלך';
  return '';
}

async function finish() {
  if (W.only) { W = null; session.welcome = false; return session.render(); }
  const d = W.d, t = targets(d);
  if (!t) return;
  const iso = todayIso(), kg = Math.round(+d.weight * 10) / 10;
  const hadWeight = (S.weights || []).some(w => w.d === iso), again = !!S.onboarded;
  if (again) update({ welcomeUndo: { name: S.name, goal: S.goal, protein: S.protein, types: S.types, weekPlan: S.weekPlan, dayStart: S.dayStart, profile: S.profile || null } });
  update({
    name: d.name.trim(), goal: t.cal + W.adj, protein: t.prot + W.adjP,
    types: { ...(S.types || {}), strength: true, run: d.run, cardio: d.cardio },
    weekPlan: { ...(S.weekPlan || {}), strength: d.str, run: d.run ? d.runs : 0, cardio: d.cardio ? d.cars : 0 },
    dayStart: d.night ? 4 : 0,
    profile: { sex: d.sex, age: +d.age, height: +d.height, weight: kg, goal: d.goal, rate: d.rate, job: d.job, dur: d.dur, at: iso },
    weights: hadWeight || again ? S.weights : [...(S.weights || []), { d: iso, kg }],
    onboarded: S.onboarded || iso
  });
  if (W.only) { W = null; session.welcome = false; return session.render(); }
  W = null; session.welcome = false; session.tab = 'home';
  if (session.day && session.day.iso !== todayIso()) await openDay(todayIso());   // the day start may have moved
  session.render();
  if (!S.toured) startTour();
  else toast('היעדים עודכנו לפי השאלון', { action: 'wqUndo', label: 'בטל' });
}

const num = v => v.replace(',', '.').replace(/[^\d.]/g, '');
document.addEventListener('input', e => {
  if (!W) return;
  const id = e.target.id, v = e.target.value;
  if (id === 'wqName') W.d.name = v;
  if (id === 'wqAge') W.d.age = num(v);
  if (id === 'wqH') W.d.height = num(v);
  if (id === 'wqW') W.d.weight = num(v);
  if (/^wq[AHW]/.test(id)) { const el = document.getElementById('wqBmi'); if (el) el.innerHTML = bmiHTML(targets({ ...W.d, goal: 'maintain', job: 'desk' })); }
});

const re = () => session.render();
addActions({
  wqNext: () => {
    const err = problem(W.step, W.d);
    if (err) return toast(err);
    if (W.step === stepsOf().length - 1) return finish();
    W.step++; re(); document.querySelector('.wq-body')?.scrollTo(0, 0);
  },
  wqApply: () => toast('לעדכן קלוריות, חלבון, אימונים ושעת תחילת היום לפי השאלון?', { action: 'wqApplyYes', label: 'כן, עדכן' }),
  wqApplyYes: () => finish(),
  wqUndo: () => { if (!S.welcomeUndo) return; update({ ...S.welcomeUndo, welcomeUndo: null }); session.render(); toast('ההגדרות חזרו למה שהיו'); },
  wqCalOs: v => { W.cal.os = v || (W.cal.os === 'ios' ? 'google' : 'ios'); W.cal.sub = 0; W.cal.err = ''; re(); },
  wqCalStep: v => { W.cal.sub = Math.max(0, Math.min(CAL[W.cal.os].length - 1, W.cal.sub + +v)); W.cal.err = ''; re(); document.querySelector('.wq-body')?.scrollTo(0, 0); },
  async wqCalPaste() { try { W.cal.url = (await navigator.clipboard.readText()).trim(); W.cal.err = ''; re(); } catch (e) { toast('לחץ לחיצה ארוכה בתוך התיבה ובחר "הדבק"'); } },
  async wqCalGo() {
    const c = W.cal, v = (document.getElementById('wqCalUrl')?.value || c.url || '').trim();
    c.url = v;
    const url = v.replace(/^webcal:\/\//i, 'https://');
    if (!/^https:\/\/\S+$/.test(url)) { c.err = 'זה לא נראה כמו קישור ליומן. תחזור שלב אחורה ותעתיק שוב.'; return re(); }
    if (!serverOn()) { c.err = 'אין כרגע חיבור לשרת. אפשר לחבר אחר כך בהגדרות ← יומן.'; return re(); }
    const before = { calUrl: S.calUrl || '', calLast: S.calLast || 0 };
    c.busy = true; c.err = ''; re();
    update({ calUrl: url, calLast: 0 });
    try { const r = await syncPhone(true); c.ok = true; c.n = r ? r.count : 0; }
    catch (e) { update(before); c.err = e.message || 'לא הצלחתי להתחבר. בדוק את הקישור ונסה שוב.'; }
    if (W) { c.busy = false; re(); }
  },
  wqBack: () => { W.step = Math.max(0, W.step - 1); re(); },
  wqSkip: () => toast('בלי השאלות היעד נשאר 2,900 קלוריות. אפשר לחזור לשאלון מההגדרות', { action: 'wqSkipYes', label: 'דלג בכל זאת' }),
  wqSkipYes: () => { update({ onboarded: todayIso() }); W = null; session.welcome = false; re(); if (!S.toured) startTour(); },
  wqClose: () => { W = null; session.welcome = false; re(); },
  wqSex: v => { W.d.sex = v; re(); },
  wqGoal: v => { W.d.goal = v; W.adj = 0; re(); },
  wqRate: v => { W.d.rate = v; W.adj = 0; re(); },
  wqJob: v => { W.d.job = v; re(); },
  wqNight: () => { W.d.night = !W.d.night; re(); },
  wqStr: v => { W.d.str = Math.max(0, Math.min(6, W.d.str + +v)); re(); },
  wqDur: v => { W.d.dur = +v; re(); },
  wqRun: () => { W.d.run = !W.d.run; re(); },
  wqRuns: v => { W.d.runs = Math.max(1, Math.min(6, W.d.runs + +v)); re(); },
  wqCardio: () => { W.d.cardio = !W.d.cardio; re(); },
  wqCars: v => { W.d.cars = Math.max(1, Math.min(6, W.d.cars + +v)); re(); },
  wqAdj: v => { W.adj += 50 * +v; re(); },
  wqAdjP: v => { W.adjP += 5 * +v; re(); }
});
