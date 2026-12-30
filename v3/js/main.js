/* FitPro 3: starts the app, shows the sign-in or the four screens, and the bottom menu. */
import { onUser } from './cloud.js';
import { S, session, startUser, stopUser, onSyncChange, MEALS, dayChanged, update, readSnap, startPreview, previewUid } from './state.js';
import { $, ic, esc, addActions, toast } from './ui.js';
import { VERSION } from './config.js';
import { loadFoods, fixChain } from './food.js';
import { offlineCheck } from './offline.js';
import { loadExercises, fmtTime } from './gym/model.js';
import { rest } from './gym/rest.js';
import { loginScreen } from './screens/login.js';
import { homeScreen } from './screens/home.js';
import { workoutScreen } from './screens/workout.js';
import { refreshAfterLoad } from './screens/workout-active.js';
import { progressScreen } from './screens/progress.js';
import { settingsScreen, bindSettings } from './screens/settings.js';
import { welcomeScreen, needsWelcome, openWelcome } from './screens/welcome.js';
import { migrateOnce, calLinkOnce } from './migrate.js';
import { syncPhone } from './events.js';

const TABS = [
  ['home', 'home', 'בית', homeScreen],
  ['workout', 'dumb', 'אימון', workoutScreen],
  ['progress', 'chart', 'התקדמות', progressScreen],
  ['settings', 'gear', 'הגדרות', settingsScreen]
];

const SYNC_TEXT = { ok: 'נשמר בענן', saving: 'שומר…', offline: 'אין חיבור, יישמר כשיחזור', denied: 'אין הרשאה לשמור בענן' };

function render() {
  const app = $('#app');
  document.documentElement.dataset.theme = S.theme === 'green' ? 'green' : '';
  if (!session.user) { app.innerHTML = loginScreen(); return; }
  if (session.welcome) { app.dataset.tab = 'welcome'; app.innerHTML = welcomeScreen(); return; }
  const tab = TABS.find(t => t[0] === session.tab) || TABS[0];
  const keep = $('#scr')?.scrollTop || 0, same = app.dataset.tab === tab[0];
  app.dataset.tab = tab[0];
  const sheetEl = $('#app .sheet'), sheetKeep = sheetEl ? sheetEl.scrollTop : 0;
  app.innerHTML = `<div class="scr" id="scr">${tab[3]()}${syncLine()}</div>
  ${workoutBar(tab[0])}
  <nav class="nav">${TABS.map(t => `<button type="button" data-a="tab" data-v="${t[0]}" class="${t[0] === tab[0] ? 'on' : ''}">${ic(t[1])}${t[2]}</button>`).join('')}</nav>
  ${sheetHTML()}`;
  if (same) $('#scr').scrollTop = keep;
  if (sheetEl && $('#app .sheet')) $('#app .sheet').scrollTop = sheetKeep;
  if (tab[0] === 'settings') bindSettings();
}
session.render = render;

/* a workout is in progress and you are somewhere else: one tap takes you back to it */
function workoutBar(tab) {
  const A = S.active;
  if (!A || (tab === 'workout' && session.gym?.view === 'active')) return '';
  return `<button type="button" class="restbar" data-a="backToWorkout">${ic('dumb')}<div style="flex:1;min-width:0"><small class="lbl" style="display:block">${A.id ? 'עריכת אימון' : 'אימון פעיל'}</small><b style="font-size:16px">${esc(A.name)}</b></div>${rest ? `<b class="nums" id="restSmall">${fmtTime(Math.max(rest.left, 0))}</b>` : ''}<span class="chip on">חזרה לאימון</span></button>`;
}

/* a sheet rising from the bottom: session.sheet is a function returning { title, body, foot, back: [action, value] } */
function sheetHTML() {
  if (!session.sheet) return '';
  const s = session.sheet();
  const back = s.back ? `<button type="button" class="ib back" data-a="${s.back[0]}" data-v="${s.back[1] ?? ''}" aria-label="חזרה">${ic('back')}</button>` : '';
  return `<div class="veil" data-a="closeSheet"></div><div class="sheet" role="dialog" aria-label="${esc(String(s.title).replace(/<[^>]+>/g, ''))}"><div class="hnd"></div><h3>${back}<span style="flex:1">${s.title}</span><button type="button" class="ib" data-a="closeSheet" aria-label="סגור">${ic('x')}</button></h3>${s.body}${s.foot || ''}</div>`;
}

const syncLine = () => `<div class="sync ${session.sync === 'ok' || session.sync === 'saving' ? '' : session.sync === 'denied' ? 'err' : 'off'}" id="sync"><i></i>${SYNC_TEXT[session.sync]}</div>`;
onSyncChange(() => { const el = $('#sync'); if (el) el.outerHTML = syncLine(); });

addActions({
  tab: v => { session.tab = v; session.sheet = null; render(); $('#scr').scrollTop = 0; },
  closeSheet: () => { if (session.onSheetClose && session.onSheetClose() === false) return; session.onSheetClose = null; session.sheet = null; render(); },
  backToWorkout: () => { session.tab = 'workout'; session.gym.view = 'active'; session.sheet = null; render(); $('#scr').scrollTop = 0; }
});

/* open at once from the copy on the phone, while signing in checks with the internet */
let previewing = false;
(async () => {
  const snap = readSnap();
  if (!snap) return;
  try { await loadFoods(); } catch (_) { return; }
  if (session.user && !session.user.preview) return;      // the real sign-in already finished
  startPreview(snap); previewing = true;
  if (!session.welcome) render();
})();

onUser(async user => {
  if (!user) { previewing = false; stopUser(); render(); return; }
  const quiet = previewing && previewUid() === user.uid;
  previewing = false;
  if (!quiet) $('#app').innerHTML = '<div class="boot">טוען…</div>';
  try { await Promise.all([startUser(user), loadFoods(), loadExercises()]); }
  catch (e) { $('#app').innerHTML = '<div class="boot">לא הצלחתי לטעון. בדוק את החיבור ונסה שוב.</div>'; return; }
  if (session.day && MEALS.reduce((n, m) => n + fixChain(session.day.meals[m]), 0)) dayChanged();   // B-FRESH values fixed
  if ((S.savedMeals || []).reduce((n, m) => n + fixChain(m.items), 0)) update({ savedMeals: S.savedMeals });
  if (needsWelcome()) openWelcome(); else render();
  session.workoutsReady && session.workoutsReady.then(() => { refreshAfterLoad(); if (session.tab !== 'home') render(); });
  checkForUpdate();
  setTimeout(() => { if (navigator.onLine) offlineCheck(true); }, 4000);   // fill in anything not saved yet
  setTimeout(() => calLinkOnce().then(() => syncPhone(false)).then(r => { if (r) render(); }).catch(() => {}), 2500);
  setTimeout(() => migrateOnce().catch(e => toast('ההעברה נעצרה: ' + String((e && (e.code || e.message)) || e).slice(0, 90))), 1500);
});

/* a newer version on the server? offer to load it (the phone may keep old files for a few minutes) */
async function checkForUpdate() {
  try {
    const t = await (await fetch('js/config.js?check=' + Date.now(), { cache: 'no-store' })).text();
    const v = (t.match(/VERSION = '([^']+)'/) || [])[1];
    if (v && v !== VERSION) toast(`יש גרסה חדשה (${v})`, { action: 'appUpdate', label: 'עדכן' });
  } catch (_) {}
}
addActions({
  /* take the new version: let the offline helper download the whole new set, then open it.
     If the phone has not noticed the new helper yet, drop the saved files and load fresh from the internet. */
  async appUpdate() {
    toast('מעדכן…');
    try {
      const r = await navigator.serviceWorker.getRegistration();
      if (r) await r.update();
      const w = r && (r.installing || r.waiting);
      if (w) await new Promise(res => { w.addEventListener('statechange', () => { if (w.state === 'activated' || w.state === 'redundant') res(); }); setTimeout(res, 20000); });
      else await offlineCheck(true, 20000);      // same version: just make sure every file is saved
    } catch (_) {}
    location.reload();
  }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && session.user) checkForUpdate(); });
