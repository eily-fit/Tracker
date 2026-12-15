/* Talking to the FitPro 3 server (its own Apps Script). Every call carries the user's sign-in token. */
import { SCRIPT_URL } from './config.js';
import { idToken } from './cloud.js';

export const serverOn = () => !!SCRIPT_URL;

export async function call(fn, data = {}, timeoutMs = 60000) {
  if (!SCRIPT_URL) throw new Error('השרת עוד לא מחובר');
  if (!navigator.onLine) throw new Error('אין אינטרנט, אז ה־AI לא זמין כרגע. מה שנמצא במאגר כבר נכנס');
  const token = await idToken();
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
  let r;
  try {
    // text/plain keeps the browser from a pre-check the server can't answer
    r = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ fn, token, data }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctl.signal });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'השרת לא ענה בזמן. נסה שוב' : 'אין חיבור לשרת. בדוק אינטרנט');
  } finally { clearTimeout(t); }
  let out;
  try { out = await r.json(); } catch (_) { throw new Error('תשובה לא תקינה מהשרת'); }
  if (!out.ok) throw new Error(String(out.error || 'שגיאה בשרת').replace(/^AUTH: /, ''));
  return out.result;
}

/* a file or blob as base64 text */
export const toBase64 = blob => new Promise((ok, bad) => {
  const fr = new FileReader();
  fr.onload = () => ok(String(fr.result).split(',')[1] || '');
  fr.onerror = () => bad(new Error('לא הצלחתי לקרוא את הקובץ'));
  fr.readAsDataURL(blob);
});

/* a photo made smaller (longest side 900px) as base64 JPEG */
export const shrinkPhoto = file => new Promise((ok, bad) => {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    ok(c.toDataURL('image/jpeg', 0.72).split(',')[1]);
  };
  img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('לא הצלחתי לפתוח את התמונה')); };
  img.src = url;
});
