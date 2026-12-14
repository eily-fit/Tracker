/* FitPro 3 server (Google Apps Script). Separate from the old app's server; nothing here touches the old one.
   What it does: AI food estimate from text, AI estimate from a meal photo, turning a voice recording into text,
   and reading the user's phone calendar from the link he pasted (so events show up in the app).
   Who may use it: only people signed in to FitPro 3. Every call carries the user's Firebase sign-in token,
   and the server checks it with Google before doing anything.
   The AI key is NOT in this file. It lives only in this project's Script Properties as OPENAI_API_KEY. */

const CFG = Object.freeze({
  version: '3.11.0',
  firebaseKey: 'AIzaSyCNaUpS96A4wiZ_ahFWX1fr5omzjP9qm9M',   // the app's public Firebase web key (already public inside the app), used only to check sign-ins
  admin: 'eilybshimon@gmail.com',
  model: 'gpt-6-luna',                    // the AI model for food estimates (same as the old app)
  voiceModel: 'gpt-4o-transcribe',        // the stronger listening model; can be changed in Script Properties as VOICE_MODEL, no code change
  perDay: { admin: 40, user: 15 },        // AI requests per person per day
  timezone: 'Asia/Jerusalem'
});

/* ---------- entry point: the app sends {fn, token, data} ---------- */
function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const user = whoIs_(req.token);
    const fn = FNS[String(req.fn || '')];
    if (!fn) throw new Error('פעולה לא מוכרת: ' + String(req.fn || ''));
    out = { ok: true, result: fn(req.data || {}, user) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('FitPro 3 server ' + CFG.version).setMimeType(ContentService.MimeType.TEXT);
}

const FNS = {
  ping: (d, u) => ({ version: CFG.version, hasKey: !!key_(), admin: u.admin, left: left_(u) }),
  food: (d, u) => foodFromText_(d, u),
  photo: (d, u) => foodFromPhoto_(d, u),
  voice: (d, u) => voiceToText_(d, u),
  cal: (d, u) => calendarEvents_(d, u)
};

/* ---------- who is calling: checks the Firebase sign-in token with Google ---------- */
function whoIs_(token) {
  token = String(token || '');
  if (token.length < 100) throw new Error('AUTH: צריך להיות מחובר לאפליקציה');
  const cache = CacheService.getScriptCache();
  const k = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).slice(0, 40);
  const hit = cache.get(k);
  if (hit) return JSON.parse(hit);
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + CFG.firebaseKey, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) throw new Error('AUTH: החיבור פג. סגור ופתח את האפליקציה');
  const acc = (JSON.parse(r.getContentText()).users || [])[0];
  if (!acc || !acc.localId) throw new Error('AUTH: משתמש לא מוכר');
  const user = { uid: acc.localId, email: String(acc.email || '').toLowerCase(), admin: String(acc.email || '').toLowerCase() === CFG.admin };
  cache.put(k, JSON.stringify(user), 1800);   // a sign-in token lives an hour; we trust a checked one for 30 minutes
  return user;
}

/* ---------- daily limit per person ---------- */
const today_ = () => Utilities.formatDate(new Date(), CFG.timezone, 'yyyy-MM-dd');
function left_(u) {
  const n = Number(PropertiesService.getScriptProperties().getProperty('Q_' + today_() + '_' + u.uid) || 0);
  return Math.max(0, (u.admin ? CFG.perDay.admin : CFG.perDay.user) - n);
}
function useOne_(u) {
  const props = PropertiesService.getScriptProperties(), day = today_(), k = 'Q_' + day + '_' + u.uid;
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const n = Number(props.getProperty(k) || 0), limit = u.admin ? CFG.perDay.admin : CFG.perDay.user;
    if (n >= limit) throw new Error('הגעת ל־' + limit + ' בקשות AI להיום. מחר זה מתאפס');
    if (n === 0) props.getKeys().forEach(x => { if (x.indexOf('Q_') === 0 && x.indexOf('Q_' + day) !== 0) props.deleteProperty(x); });   // clear old days
    props.setProperty(k, String(n + 1));
  } finally { lock.releaseLock(); }
}

function key_() { return PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY'); }
function needKey_() {
  const k = key_();
  if (!k) throw new Error('עוד לא הוכנס מפתח AI בשרת. המנהל צריך להוסיף אותו');
  return k;
}

/* ---------- AI food estimate ---------- */
const SCHEMA = { type: 'object', additionalProperties: false, required: ['name', 'note', 'items'], properties: {
  name: { type: 'string' }, note: { type: 'string' },
  items: { type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['label', 'grams', 'calories', 'protein', 'carbs', 'fat', 'assumption'],
    properties: { label: { type: 'string' }, grams: { type: 'number' }, calories: { type: 'number' }, protein: { type: 'number' },
      carbs: { type: 'number' }, fat: { type: 'number' }, assumption: { type: 'string' } } } }
} };
const RULES = 'You estimate nutrition for a personal food diary. Write name, note, labels and assumptions in Hebrew. ' +
  'Split mixed dishes into separate, simple ingredients the user can edit. grams = edible weight of each ingredient. ' +
  'calories, protein, carbs and fat are PER 100 GRAMS, never totals. Include likely cooking oil or sauce as separate items. ' +
  'Keep each assumption short (one line). Give a reasonable estimate, not false certainty. ' +
  'Do not include ingredients the user excludes. If the user gives a quantity, use it exactly.';

function foodFromText_(d, u) {
  const text = String(d.text || '').trim();
  if (text.length < 2 || text.length > 600) throw new Error('כתוב מה אכלת, במשפט אחד או שניים');
  const key = needKey_();
  const cache = CacheService.getScriptCache();
  const ck = 'ai_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, CFG.version + '|' + text)).slice(0, 40);
  const hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  useOne_(u);
  const res = askAI_(key, 'Food: ' + text, RULES, text);
  cache.put(ck, JSON.stringify(res), 21600);
  return res;
}

function foodFromPhoto_(d, u) {
  const img = String(d.image || '').replace(/^data:image\/[a-z]+;base64,/, ''), note = String(d.note || '').trim().slice(0, 400);
  if (img.length < 1000 || img.length > 3000000 || !/^[A-Za-z0-9+/=]+$/.test(img)) throw new Error('התמונה לא תקינה או גדולה מדי');
  const key = needKey_();
  useOne_(u);
  const input = [{ role: 'user', content: [
    { type: 'input_text', text: 'Photo of a meal for a food diary.' + (note ? ' User note: ' + note : '') +
      '\nIdentify every food on the plate and estimate edible grams from the visible portion (a dinner plate is about 26 cm).' },
    { type: 'input_image', image_url: 'data:image/jpeg;base64,' + img }] }];
  return askAI_(key, input, RULES + ' If the photo shows no food, return one item "לא זוהה מזון" with grams 1 and calories 1, and say so in note.', 'ארוחה מתמונה');
}

function askAI_(key, input, rules, fallbackName) {
  const req = { model: CFG.model, store: false, reasoning: { effort: 'low' }, max_output_tokens: 2400, instructions: rules, input: input,
    text: { format: { type: 'json_schema', name: 'nutrition', strict: true, schema: SCHEMA } } };
  let r;
  try {
    r = UrlFetchApp.fetch('https://api.openai.com/v1/responses', { method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify(req), muteHttpExceptions: true });
  } catch (e) { throw new Error('אין חיבור ל־AI כרגע. נסה שוב עוד מעט'); }
  const code = r.getResponseCode();
  if (code === 401) throw new Error('מפתח ה־AI בשרת לא תקין');
  if (code === 429) throw new Error('ה־AI עצר את הבקשה (מגבלה או יתרה בחשבון)');
  if (code !== 200) throw new Error('בקשת ה־AI נכשלה (קוד ' + code + ')');
  let body, parsed;
  try {
    body = JSON.parse(r.getContentText());
    const text = (body.output || []).flatMap(o => o.content || []).filter(x => x.type === 'output_text').map(x => x.text).join('');
    parsed = JSON.parse(text);
  } catch (e) { throw new Error('התשובה מה־AI הגיעה חלקית. נסה שוב'); }
  if (!Array.isArray(parsed.items) || !parsed.items.length || parsed.items.length > 16) throw new Error('ה־AI לא החזיר רשימה תקינה. נסה לכתוב אחרת');
  const items = parsed.items.map(x => {
    const g = Number(x.grams), v = [x.calories, x.protein, x.carbs, x.fat].map(Number);
    if (!String(x.label || '').trim() || !(g > 0 && g <= 5000) || v.some(n => !(n >= 0 && n <= 900))) throw new Error('בתשובת ה־AI יש מספר לא הגיוני. נסה שוב');
    return { n: String(x.label).slice(0, 80), g: Math.round(g), per: v.map(n => Math.round(n * 10) / 10), why: String(x.assumption || '').slice(0, 200) };
  });
  return { name: String(parsed.name || fallbackName).slice(0, 100), note: String(parsed.note || '').slice(0, 400), items: items };
}

/* ---------- voice: a short recording becomes text ---------- */
/* words that come up when people say what they ate, so the listener expects them (Hebrew numbers and units especially) */
const VOICE_HINT = 'יומן אוכל בעברית. אכלתי שתי ביצים, שלוש פרוסות לחם, 200 גרם חזה עוף, פרגית, שניצל, אורז, פסטה, ' +
  'קוטג׳ 5%, גבינה לבנה, יוגורט, חלב, טחינה, חומוס, סלט ירקות, אבוקדו, טונה, שקשוקה, פיתה, לחמנייה, בננה, תפוח, ' +
  'כף שמן זית, כפית סוכר, כוס קפה עם חלב, שייק חלבון, חטיף חלבון, גרם, כף, כפית, כוס, פרוסה, יחידה, מנה, חצי.';
function voiceToText_(d, u) {
  const b64 = String(d.audio || '').replace(/^data:[^;]+;base64,/, ''), mime = String(d.mime || 'audio/mp4').split(';')[0];
  if (b64.length < 500 || b64.length > 4000000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw new Error('ההקלטה קצרה או ארוכה מדי');
  const key = needKey_();
  useOne_(u);
  const ext = mime.indexOf('webm') >= 0 ? 'webm' : mime.indexOf('ogg') >= 0 ? 'ogg' : mime.indexOf('wav') >= 0 ? 'wav' : 'm4a';
  const r = UrlFetchApp.fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'post',
    headers: { Authorization: 'Bearer ' + key }, muteHttpExceptions: true,
    payload: { file: Utilities.newBlob(Utilities.base64Decode(b64), mime, 'voice.' + ext),
      model: PropertiesService.getScriptProperties().getProperty('VOICE_MODEL') || CFG.voiceModel, language: 'he', temperature: '0',
      prompt: VOICE_HINT } });
  const code = r.getResponseCode();
  if (code === 401) throw new Error('מפתח ה־AI בשרת לא תקין');
  if (code !== 200) throw new Error('לא הצלחתי להבין את ההקלטה (קוד ' + code + ')');
  const text = String(JSON.parse(r.getContentText()).text || '').trim();
  if (!text) throw new Error('לא שמעתי כלום. נסה שוב, קרוב יותר לטלפון');
  return { text: text.slice(0, 600) };
}

/* ---------- the phone calendar: read the user's calendar link (iCloud / Google "iCal" address) ----------
   Returns the events from yesterday to 90 days ahead: { id, title, date, time }. Nothing is stored on the server. */
function calendarEvents_(d, u) {
  let url = String(d.url || '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https:\/\/[^\s]+$/.test(url) || url.length > 1000) throw new Error('הקישור ליומן לא תקין');
  const cache = CacheService.getScriptCache();
  const ck = 'cal_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, u.uid + '|' + url)).slice(0, 40);
  if (!d.fresh) { const hit = cache.get(ck); if (hit) return JSON.parse(hit); }
  let r;
  try { r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { Accept: 'text/calendar' } }); }
  catch (e) { throw new Error('לא הצלחתי להגיע ליומן. בדוק שהקישור נכון'); }
  if (r.getResponseCode() !== 200) throw new Error('היומן לא נפתח (קוד ' + r.getResponseCode() + '). בדוק שהיומן משותף כציבורי');
  const text = r.getContentText().replace(/\r?\n[ \t]/g, '');               // unfold long lines
  if (text.indexOf('BEGIN:VCALENDAR') < 0) throw new Error('הקישור לא מוביל ליומן');
  const tz = CFG.timezone, now = new Date(), from = new Date(now.getTime() - 864e5), to = new Date(now.getTime() + 90 * 864e5);
  const out = [];
  text.split('BEGIN:VEVENT').slice(1).forEach(block => {
    const body = block.split('END:VEVENT')[0], get = k => { const m = body.match(new RegExp('^' + k + '(;[^:\\n]*)?:(.*)$', 'm')); return m ? { p: m[1] || '', v: m[2].trim() } : null; };
    const st = get('DTSTART'), sum = get('SUMMARY'), uid = get('UID');
    if (!st) return;
    let when, allDay = /VALUE=DATE(?!-)/.test(st.p) || /^\d{8}$/.test(st.v);
    const m = st.v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
    if (!m) return;
    if (allDay) when = new Date(+m[1], +m[2] - 1, +m[3], 12);
    else if (m[7]) when = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    else when = new Date(Utilities.formatDate(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])), 'UTC', "yyyy-MM-dd'T'HH:mm:ss") + offsetOf_(tz));
    if (when < from || when > to) return;
    const title = (sum ? sum.v : 'אירוע').replace(/\\,/g, ',').replace(/\;/g, ';').replace(/\\n/gi, ' ').slice(0, 120);
    out.push({ id: (uid ? uid.v : title + st.v).slice(0, 200), title, date: Utilities.formatDate(when, tz, 'yyyy-MM-dd'), time: allDay ? '' : Utilities.formatDate(when, tz, 'HH:mm') });
  });
  out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const res = { events: out.slice(0, 150) };
  cache.put(ck, JSON.stringify(res), 900);
  return res;
}
function offsetOf_(tz) { const z = Utilities.formatDate(new Date(), tz, 'Z'); return z.slice(0, 3) + ':' + z.slice(3); }
