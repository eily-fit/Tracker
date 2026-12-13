/* Settings. Stage 1: account, daily targets (to check that saving to the cloud works), sign out.
   The full settings and the admin area arrive in stage 5. */
import { S, session, update, flush } from '../state.js';
import { logout } from '../cloud.js';
import { VERSION } from '../config.js';
import { header, ic, esc, stepper, fmt, addActions, toast } from '../ui.js';

export const settingsScreen = () => {
  const u = session.user;
  return `${header('FitPro', 'הגדרות')}
  <div class="card">
    <div class="it"><div class="tx"><b>${esc(u.email)}</b><small>${u.admin ? 'מנהל' : 'משתמש'}</small></div>${ic('user')}</div>
    <div class="it"><div class="tx"><b>השם שלי</b><small>מופיע בכותרת של מסך הבית</small></div></div>
    <div class="inp"><input id="stName" value="${esc(S.name)}" placeholder="איך קוראים לך?" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:40px"></div>
  </div>
  <div class="card">
    <div class="it"><div class="tx"><b>קלוריות ביום</b></div>${stepper(fmt(S.goal), 'stGoal', 50)}</div>
    <div class="it"><div class="tx"><b>חלבון</b><small>גרם ביום</small></div>${stepper(S.protein, 'stProt', 5)}</div>
  </div>
  <button type="button" class="btn" data-a="stLogout" style="min-height:48px">${ic('out')} התנתק</button>
  <div class="lbl" style="text-align:center">FitPro ${VERSION}</div>`;
};

export function bindSettings() {
  const n = document.getElementById('stName');
  if (n) n.oninput = () => update({ name: n.value.trim() });
}

addActions({
  stGoal: v => { update({ goal: Math.min(6000, Math.max(1200, S.goal + +v)) }); session.render(); },
  stProt: v => { update({ protein: Math.min(300, Math.max(40, S.protein + +v)) }); session.render(); },
  async stLogout() { await flush(); await logout(); toast('התנתקת'); }
});
