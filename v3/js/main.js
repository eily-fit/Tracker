/* FitPro 3: starts the app, shows the sign-in or the four screens, and the bottom menu. */
import { onUser } from './cloud.js';
import { S, session, startUser, stopUser, onSyncChange } from './state.js';
import { $, ic, addActions } from './ui.js';
import { loginScreen } from './screens/login.js';
import { homeScreen } from './screens/home.js';
import { workoutScreen } from './screens/workout.js';
import { progressScreen } from './screens/progress.js';
import { settingsScreen, bindSettings } from './screens/settings.js';

const TABS = [
  ['home', 'home', 'בית', homeScreen],
  ['workout', 'dumb', 'אימון', workoutScreen],
  ['progress', 'chart', 'התקדמות', progressScreen],
  ['settings', 'gear', 'הגדרות', settingsScreen]
];

const SYNC_TEXT = { ok: 'נשמר בענן', saving: 'שומר…', offline: 'אין חיבור, יישמר כשיחזור', denied: 'אין הרשאה לשמור בענן' };

function render() {
  const app = $('#app');
  if (!session.user) { app.innerHTML = loginScreen(); return; }
  const tab = TABS.find(t => t[0] === session.tab) || TABS[0];
  const keep = $('#scr')?.scrollTop || 0, same = app.dataset.tab === tab[0];
  app.dataset.tab = tab[0];
  app.innerHTML = `<div class="scr" id="scr">${tab[3]()}${syncLine()}</div>
  <nav class="nav">${TABS.map(t => `<button type="button" data-a="tab" data-v="${t[0]}" class="${t[0] === tab[0] ? 'on' : ''}">${ic(t[1])}${t[2]}</button>`).join('')}</nav>`;
  if (same) $('#scr').scrollTop = keep;
  if (tab[0] === 'settings') bindSettings();
}
session.render = render;

const syncLine = () => `<div class="sync ${session.sync === 'ok' || session.sync === 'saving' ? '' : session.sync === 'denied' ? 'err' : 'off'}" id="sync"><i></i>${SYNC_TEXT[session.sync]}</div>`;
onSyncChange(() => { const el = $('#sync'); if (el) el.outerHTML = syncLine(); });

addActions({
  tab: v => { session.tab = v; render(); $('#scr').scrollTop = 0; }
});

onUser(async user => {
  if (!user) { stopUser(); render(); return; }
  $('#app').innerHTML = '<div class="boot">טוען…</div>';
  await startUser(user);
  render();
});

/* own offline helper for this folder only */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
