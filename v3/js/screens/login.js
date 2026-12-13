/* Sign-in screen. Same email and password as the old app. */
import { login, resetPassword, authError } from '../cloud.js';
import { $, addActions, toast } from '../ui.js';

export const loginScreen = () => `<div class="login">
  <h1>FitPro</h1>
  <p>אוכל ואימונים, בלי כאב ראש.</p>
  <label>מייל<input id="lgE" type="email" autocomplete="email" inputmode="email" dir="ltr"></label>
  <label>סיסמה<input id="lgP" type="password" autocomplete="current-password" dir="ltr"></label>
  <div class="err" id="lgErr" role="alert"></div>
  <button type="button" class="btn v" data-a="doLogin">כניסה</button>
  <button type="button" class="lk" data-a="forgot">שכחתי סיסמה</button>
</div>`;

const err = t => { $('#lgErr').textContent = t; };

addActions({
  async doLogin(v, btn) {
    const email = $('#lgE').value, pass = $('#lgP').value;
    if (!email || !pass) return err('צריך מייל וסיסמה');
    err('');
    btn.disabled = true; btn.textContent = 'נכנס…';
    try { await login(email, pass); }
    catch (e) { err(authError(e)); btn.disabled = false; btn.textContent = 'כניסה'; }
  },
  async forgot() {
    const email = $('#lgE').value;
    if (!email) return err('כתוב קודם את המייל שלך');
    try { await resetPassword(email); err(''); toast('שלחתי לך מייל לאיפוס סיסמה'); }
    catch (e) { err(authError(e)); }
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.target.id === 'lgE' || e.target.id === 'lgP')) document.querySelector('[data-a="doLogin"]')?.click();
});
