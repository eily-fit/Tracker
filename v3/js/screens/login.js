/* Sign-in screen. Same email and password as the old app. */
import { login, signup, resetPassword, authError } from '../cloud.js';
import { $, addActions, toast } from '../ui.js';

let mode = 'in';   // in = sign in, up = new account

export const loginScreen = () => {
  const up = mode === 'up';
  return `<div class="login">
  <h1>FitPro</h1>
  <p>${up ? 'פותחים חשבון. הנתונים שלך שמורים רק לך.' : 'אוכל ואימונים, בלי כאב ראש.'}</p>
  <label>מייל<input id="lgE" type="email" autocomplete="email" inputmode="email" dir="ltr"></label>
  <label>סיסמה${up ? ' (לפחות 6 תווים)' : ''}<input id="lgP" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" dir="ltr"></label>
  ${up ? '<label>שוב את הסיסמה<input id="lgP2" type="password" autocomplete="new-password" dir="ltr"></label>' : ''}
  <div class="err" id="lgErr" role="alert"></div>
  <button type="button" class="btn v" data-a="doLogin">${up ? 'פתח חשבון' : 'כניסה'}</button>
  ${up ? '<button type="button" class="lk" data-a="lgMode" data-v="in">כבר יש לי חשבון</button>'
       : '<button type="button" class="lk" data-a="forgot">שכחתי סיסמה</button><button type="button" class="lk" data-a="lgMode" data-v="up">אין לי חשבון, להרשמה</button>'}
</div>`;
};

const err = t => { $('#lgErr').textContent = t; };

addActions({
  async doLogin(v, btn) {
    const email = $('#lgE').value, pass = $('#lgP').value, up = mode === 'up';
    if (!email || !pass) return err('צריך מייל וסיסמה');
    if (up && pass !== $('#lgP2').value) return err('הסיסמאות לא זהות');
    err('');
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = up ? 'פותח…' : 'נכנס…';
    try { await (up ? signup(email, pass) : login(email, pass)); mode = 'in'; }
    catch (e) { err(authError(e)); btn.disabled = false; btn.textContent = label; }
  },
  lgMode(v) {
    mode = v;
    const app = document.getElementById('app'), email = $('#lgE').value;
    app.innerHTML = loginScreen();
    $('#lgE').value = email;
  },
  async forgot() {
    const email = $('#lgE').value;
    if (!email) return err('כתוב קודם את המייל שלך');
    try { await resetPassword(email); err(''); toast('שלחתי לך מייל לאיפוס סיסמה'); }
    catch (e) { err(authError(e)); }
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && /^lgE|^lgP/.test(e.target.id)) document.querySelector('[data-a="doLogin"]')?.click();
});
