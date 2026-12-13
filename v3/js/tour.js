/* The tour: on the real screens, the screen dims and one thing lights up, with a short card.
   "הבא" moves on (switching screens by itself), "דלג" ends it. Shown once after the questionnaire, again from Settings. */
import { S, session, update } from './state.js';
import { serverOn } from './server.js';

const STEPS = [
  { tab: 'home', sel: '.hero', t: 'כמה נשאר לך היום', x: 'העיגול מראה כמה קלוריות נשארו להיום. מתחת: חלבון, פחמימות ושומן.' },
  { tab: 'home', sel: '.ask .ask-t', t: 'מוסיפים אוכל', x: 'לוחצים על "מה אכלת?" וכותבים כמו שמדברים: "שתי ביצים, פרוסת לחם וקפה עם חלב". האפליקציה מפרקת לבד.' },
  { tab: 'home', sel: '[data-a="homeMic"]', t: 'או פשוט אומרים', x: 'לוחצים על המיקרופון, אומרים מה אכלת, ו"סיימתי". מה שלא נמצא במאגר, ה־AI מעריך.', when: () => serverOn() },
  { tab: 'home', sel: '.mealr', t: 'הארוחות', x: 'לחיצה על ארוחה פותחת אותה. שם רואים מה אכלת, ואפשר לתקן או למחוק.' },
  { tab: 'workout', sel: '.tbig', t: 'מתחילים אימון', x: 'בוחרים סוג אימון, מקום וציוד, ולוחצים "התחל אימון". רושמים סטים, והמנוחה נספרת לבד.' },
  { tab: 'workout', sel: '[data-a="gTab"][data-v="mine"]', t: 'שלי', x: 'אימונים קבועים ורשימת כל התרגילים. ליד כל תרגיל יש סרטון שמראה איך עושים.' },
  { tab: 'workout', sel: '[data-a="gTab"][data-v="journal"]', t: 'יומן', x: 'כל האימונים שעשית, שבוע אחרי שבוע. בסוף כל אימון רואים כמה הרמת ואם שברת שיא.' },
  { tab: 'progress', sel: '[data-a="prWeigh"]', t: 'שקילה וצ׳ק־אין', x: 'שוקלים פעם־פעמיים בשבוע. פעם בשבוע צ׳ק־אין: משקל, היקפים ותמונות. הגרף מראה ממוצע, לא קפיצות של יום.' },
  { tab: 'settings', sel: 'details.sf', t: 'הכל פה', x: 'יעדים, שעות ארוחות, אימונים וצלילים. גם השאלון והסיור הזה נמצאים כאן, בתיקייה "חשבון".' }
];

let T = null;   // { i, list }

export function startTour() {
  T = { i: 0, list: STEPS.filter(s => !s.when || s.when()) };
  show();
}

function end() {
  document.getElementById('tour')?.remove();
  window.removeEventListener('resize', place);
  T = null;
  update({ toured: true });
  session.tab = 'home'; session.render();
}

function show() {
  const s = T.list[T.i];
  if (session.tab !== s.tab || session.sheet) { session.sheet = null; session.tab = s.tab; session.render(); }
  let box = document.getElementById('tour');
  if (!box) {
    box = document.createElement('div');
    box.id = 'tour';
    box.innerHTML = '<div class="tr-hole"></div><div class="tr-card" role="dialog" aria-live="polite"></div>';
    document.body.appendChild(box);
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      if (b.dataset.t === 'skip') return end();
      if (b.dataset.t === 'back') { T.i = Math.max(0, T.i - 1); return show(); }
      if (T.i >= T.list.length - 1) return end();
      T.i++; show();
    });
    window.addEventListener('resize', place);
  }
  const last = T.i === T.list.length - 1;
  box.querySelector('.tr-card').innerHTML = `<div class="tr-n">${T.i + 1} מתוך ${T.list.length}</div><b>${s.t}</b><p>${s.x}</p>
    <div class="tr-b">${T.i ? '<button type="button" data-t="back">חזרה</button>' : '<button type="button" data-t="skip">דלג</button>'}<button type="button" class="go" data-t="next">${last ? 'סיימתי, יאללה' : 'הבא'}</button></div>`;
  const el = document.querySelector('#app ' + s.sel);
  if (el) el.scrollIntoView({ block: 'center' });
  requestAnimationFrame(() => requestAnimationFrame(place));
}

/* the lit spot sits on the thing; the card goes above or below it, wherever there is room */
function place() {
  if (!T) return;
  const s = T.list[T.i], el = document.querySelector('#app ' + s.sel), box = document.getElementById('tour');
  if (!box) return;
  const hole = box.querySelector('.tr-hole'), card = box.querySelector('.tr-card'), vh = window.innerHeight;
  if (!el) { hole.style.cssText = 'top:50%;left:50%;width:0;height:0'; card.style.top = '30%'; return; }
  const r = el.getBoundingClientRect(), pad = 6;
  hole.style.cssText = `top:${r.top - pad}px;left:${r.left - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
  const below = r.bottom + 14, ch = card.offsetHeight;
  card.style.top = (below + ch < vh - 10 ? below : Math.max(10, r.top - ch - 14)) + 'px';
}
