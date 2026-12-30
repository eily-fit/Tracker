/* The signed-in user's data, and saving it to the cloud.
   Saved data: the profile (settings, plans, the workout in progress, recent foods, deleted items),
   one document per day of food, and one document per finished workout. */
import { fixChain } from './food.js';
import { saveMember, loadProfile, saveProfile, loadDay, saveDay, loadWorkouts, saveWorkout, deleteWorkout, loadPhotos, savePhoto, deletePhoto, isPermissionError, isOffline, loadDayServer } from './cloud.js';

export const MEALS = ['בוקר', 'צהריים', 'ערב', 'ביניים'];

/* Everything a new user starts with. Each later stage adds its own part here. */
const DEFAULTS = {
  name: '',
  goal: 2900,
  protein: 130,
  recent: [],       // last foods added: { id, u, q }
  trash: [],        // deleted items, kept 4 days: { iso, meal, item, at }
  /* workouts */
  types: { strength: true, run: false, cardio: false },   // what is off disappears everywhere
  weekPlan: { strength: 3, run: 2, cardio: 2 },           // times a week
  plans: {},        // fixed workouts: { name: { folder, items: [exercise names] } }
  customEx: [],     // own exercises: { g, n, e, i }
  restDef: 90,      // seconds
  restEx: {},       // rest per exercise
  autoRest: true,   // rest starts when you start typing a set
  defSets: 3,       // sets ready for an exercise done for the first time
  sound: 'chime',   // chime | beeps | voice | none
  phrase: '',       // said at the end of rest when sound is voice
  active: null,     // the workout in progress
  /* progress */
  weights: [],      // weigh-ins: { d: 'yyyy-mm-dd', kg }
  mkeys: ['טבור', 'חזה', 'יד', 'ירך'],  // the measurements you track (you add and remove them)
  mshow: ['טבור', 'חזה', 'יד', 'ירך'],  // which of them have a graph
  measures: {},     // { טבור: [{ d, cm }] }
  createdAt: null,
  /* settings (stage 5) */
  mealH: { b: 11, l: 16, d: 22 },   // breakfast until 11:00, lunch until 16:00, dinner until 22:00
  dayStart: 0,      // the hour a new day starts (night shifts: later)
  ciDay: 0,         // weekly check-in day, 0 = Sunday
  asUser: false     // admin: see the app as a regular user
};
const TRASH_DAYS = 4;

export const S = {};            // the profile (saved)
export const session = {        // this run only (not saved)
  user: null,
  tab: 'home',
  sync: 'ok',                   // ok | saving | offline | denied
  day: null,                    // { iso, meals: { בוקר: [...] } }
  workouts: [],                 // finished workouts, all kinds
  photos: null                  // progress photos, loaded the first time they are needed
};

let uid = null, listeners = [];
export const onSyncChange = fn => listeners.push(fn);
const setSync = v => { session.sync = v; listeners.forEach(f => f(v)); };

/* ---------- dates ---------- */
export const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/* "today" starts at the hour chosen in settings, so a night shift stays on one day */
export const todayIso = () => isoOf(new Date(Date.now() - (S.dayStart || 0) * 3600e3));

/* ---------- sign-in / sign-out ---------- */
/* ---------- opening fast: a copy of the last state on the phone ----------
   Signing in checks with the internet first, which can take a few seconds. Meanwhile the app shows the last
   state kept on the phone (settings and today's food), and anything added during those seconds is kept:
   once the cloud data arrives, the newer local changes win and are saved. */
const SNAP = 'fp3snap';
let snapTimer = null, preview = null;
function writeSnapNow() {
  const id = uid || (preview && preview.uid);
  if (!id || !session.user) return;
  try { localStorage.setItem(SNAP, JSON.stringify({ uid: id, email: session.user.email || '', at: Date.now(), S, day: session.day && session.day.iso === todayIso() ? session.day : null })); } catch (_) {}
}
function writeSnap() { clearTimeout(snapTimer); snapTimer = setTimeout(writeSnapNow, 400); }
export function readSnap() {
  try { const x = JSON.parse(localStorage.getItem(SNAP) || 'null'); return x && x.uid && x.S && Date.now() - x.at < 45 * 864e5 ? x : null; } catch (_) { return null; }
}
export const dropSnap = () => { try { localStorage.removeItem(SNAP); } catch (_) {} };
export function startPreview(snap) {
  preview = { uid: snap.uid, profile: null, days: {}, later: [] };
  session.user = { uid: snap.uid, email: snap.email, preview: true };
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, structuredClone(DEFAULTS), snap.S);
  const iso = todayIso();
  session.day = snap.day && snap.day.iso === iso ? { iso, meals: Object.assign(emptyMeals(), snap.day.meals) } : { iso, meals: emptyMeals() };
  session.workouts = session.workouts || [];
}
export const previewUid = () => preview && preview.uid;

export async function startUser(user) {
  const pv = preview && preview.uid === user.uid ? preview : null;
  preview = null;
  uid = user.uid;
  session.user = user;
  for (const k of Object.keys(S)) delete S[k];
  if (!pv) session.workouts = [];
  let saved = null;
  profileUnread = false;
  try { saved = await loadProfile(uid); }
  catch (e) { setSync(isPermissionError(e) ? 'denied' : 'offline'); profileUnread = isOffline(e); }
  Object.assign(S, structuredClone(DEFAULTS), saved || {});
  if (pv && pv.profile) { Object.assign(S, pv.profile); queue('profile'); }     // changed while opening: the newer one wins
  else {
    const snap = readSnap();
    if (snap && snap.uid === uid && (snap.S.savedAt || 0) > ((saved && saved.savedAt) || 0)) { Object.assign(S, structuredClone(snap.S)); queue('profile'); }
  }
  const fresh = S.trash.filter(x => Date.now() - x.at < TRASH_DAYS * 864e5);
  if (fresh.length !== S.trash.length) { S.trash = fresh; queue('profile'); }
  if (!saved && session.sync !== 'denied' && !profileUnread) { S.createdAt = new Date().toISOString(); queue('profile'); }
  /* profiles made before the four basic measurements were the default */
  if (S.mkeys.length === 1 && S.mkeys[0] === 'טבור' && !S.mkeysSet) {
    S.mkeys = [...DEFAULTS.mkeys]; S.mshow = [...new Set([...S.mshow, ...DEFAULTS.mshow])]; S.mkeysSet = true; queue('profile');
  }
  if (session.sync !== 'denied') {
    saveMember(uid, { email: user.email || '', name: S.name || '', joined: S.createdAt || '', seen: todayIso() }).catch(() => {});
  }
  await openDay(todayIso());
  if (pv) {
    for (const iso of Object.keys(pv.days)) {
      if (session.day && session.day.iso === iso) { session.day.meals = Object.assign(emptyMeals(), pv.days[iso]); queue('day:' + iso); }
      else queue('day:' + iso, u => saveDay(u, iso, { meals: pv.days[iso] }));
    }
    for (const [what, fn] of pv.later) queue(what, fn);
  }
  writeSnap();
  /* the workouts are not needed for the first screen: they arrive a moment later */
  session.workoutsReady = loadWorkouts(uid).then(w => { const ids = new Set(w.map(x => x.id)); session.workouts = [...w, ...(session.workouts || []).filter(x => !ids.has(x.id))]; }, e => { session.workouts = session.workouts || []; setSync(isPermissionError(e) ? 'denied' : 'offline'); });
}

export function stopUser() {
  uid = null; preview = null; dropSnap();
  session.user = null;
  session.day = null;
  session.workouts = [];
  session.photos = null;
  for (const k of Object.keys(S)) delete S[k];
}

/* ---------- days ---------- */
const emptyMeals = () => Object.fromEntries(MEALS.map(m => [m, []]));

/* A day that could not be read at all (never opened on this phone, and no internet) is "unread":
   what is added to it is kept, and once online it is joined with what the internet already has, never written over it.
   The same for the profile: until it is read, settings are not saved over the real ones. */
const unread = new Set();
let profileUnread = false;
export async function openDay(iso) {
  let saved = null;
  try { saved = await loadDay(uid, iso); unread.delete(iso); }
  catch (e) { setSync(isPermissionError(e) ? 'denied' : 'offline'); if (isOffline(e)) unread.add(iso); }
  session.day = { iso, meals: Object.assign(emptyMeals(), saved && saved.meals), at: (saved && saved.at) || 0 };
  const snap = readSnap();
  if (snap && snap.uid === uid && snap.day && snap.day.iso === iso && (snap.day.at || 0) > session.day.at && !unread.has(iso)) {
    session.day.meals = Object.assign(emptyMeals(), structuredClone(snap.day.meals)); session.day.at = snap.day.at; queue('day:' + iso);
  }
  if (MEALS.reduce((n, m) => n + fixChain(session.day.meals[m]), 0) && !unread.has(iso)) queue('day:' + iso);
}

/* call after changing session.day */
export const dayChanged = () => queue('day:' + session.day.iso);

/* ---------- workouts ---------- */
export function putWorkout(w) {
  const i = session.workouts.findIndex(x => x.id === w.id);
  if (i >= 0) session.workouts[i] = w; else session.workouts.push(w);
  const copy = structuredClone(w);
  queue('w:' + w.id, forUid => saveWorkout(forUid, copy));
}

export function dropWorkout(id) {
  session.workouts = session.workouts.filter(x => x.id !== id);
  queue('w:' + id, forUid => deleteWorkout(forUid, id));
}

/* ---------- progress photos ---------- */
let photosLoading = null;
export function getPhotos() {
  if (session.photos) return Promise.resolve(session.photos);
  photosLoading = photosLoading || loadPhotos(uid)
    .then(list => { session.photos = list; return list; })
    .catch(e => { session.photos = []; setSync(isPermissionError(e) ? 'denied' : 'offline'); return []; })
    .finally(() => { photosLoading = null; });
  return photosLoading;
}
export function addPhoto(p) {
  session.photos = [...(session.photos || []), p];
  queue('p:' + p.id, forUid => savePhoto(forUid, p));
}
export function removePhoto(id) {
  session.photos = (session.photos || []).filter(p => p.id !== id);
  queue('p:' + id, forUid => deletePhoto(forUid, id));
}

/* ---------- profile ---------- */
export function update(patch) {
  Object.assign(S, patch);
  queue('profile');
}

/* call after changing something inside S directly (for example the workout in progress) */
export const profileChanged = () => queue('profile');

/* ---------- saving: grouped, about a second after the last change ---------- */
const pending = {};   // what -> { timer, run }
/* the app leaving the screen (home button, switching apps, locking): send everything waiting right now,
   and keep the phone copy up to date, because the phone may stop the app at any moment after this */
function flushAll() {
  for (const k of Object.keys(pending)) { try { pending[k].run(); } catch (_) {} }
  clearTimeout(snapTimer); writeSnapNow();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
window.addEventListener('pagehide', flushAll);

function queue(what, saveFn) {
  if (!uid) {
    if (!preview) return;
    if (what === 'profile') { S.savedAt = Date.now(); preview.profile = structuredClone(S); }
    else if (what.startsWith('day:') && !saveFn) { session.day.at = Date.now(); preview.days[what.slice(4)] = structuredClone(session.day.meals); }
    else if (saveFn) preview.later.push([what, saveFn]);
    writeSnap();
    return;
  }
  if (what === 'profile') S.savedAt = Date.now();             // which copy is newer: the phone's or the cloud's
  else if (what.startsWith('day:') && !saveFn && session.day) session.day.at = Date.now();
  writeSnap();
  clearTimeout(pending[what]?.timer);
  setSync('saving');
  const forUid = uid;
  /* the data is copied now, so switching days before the save never loses a change */
  if (!saveFn) {
    const iso = what.startsWith('day:') ? what.slice(4) : null;
    const data = iso ? { meals: structuredClone(session.day.meals), at: session.day.at || Date.now() } : structuredClone(S);
    saveFn = iso ? (u => unread.has(iso) ? joinDay(u, iso, data) : saveDay(u, iso, data)) : (u => profileUnread ? Promise.reject(OFF()) : saveProfile(u, data));
  }
  const run = async () => {
    clearTimeout(pending[what]?.timer);
    delete pending[what];
    try {
      await saveFn(forUid);
      if (!Object.keys(pending).length) setSync(navigator.onLine ? 'ok' : 'offline');
    } catch (e) {
      setSync(isPermissionError(e) ? 'denied' : 'offline');
    }
  };
  pending[what] = { timer: setTimeout(run, 800), run };
}

const OFF = () => Object.assign(new Error('offline'), { code: 'unavailable' });
const held = {};      // unread days with changes, waiting for the internet: iso -> data
async function joinDay(u, iso, data) {
  held[iso] = data;
  if (!navigator.onLine) throw OFF();
  const there = await loadDayServer(u, iso);       // fails while offline: stays held
  const meals = {};
  for (const m of MEALS) {
    const a = (there && there.meals && there.meals[m]) || [], seen = new Set(a.map(x => JSON.stringify(x)));
    meals[m] = [...(data.meals[m] || []).filter(x => !seen.has(JSON.stringify(x))), ...a];
  }
  await saveDay(u, iso, { meals });
  delete held[iso]; unread.delete(iso);
  if (session.day && session.day.iso === iso) session.day.meals = Object.assign(emptyMeals(), meals);
}

/* save everything waiting right now (before signing out) */
export const flush = () => Promise.all(Object.values(pending).map(p => p.run()));

/* a weak connection that comes back does not always say so: every half minute, try the waiting days again */
setInterval(async () => {
  if (!uid || !navigator.onLine) return;
  for (const iso of Object.keys(held)) { const d = held[iso]; queue('day:' + iso, u => joinDay(u, iso, d)); }
  const day = session.day;
  if (day && unread.has(day.iso) && !held[day.iso]) {
    try {
      const there = await loadDayServer(uid, day.iso);
      if (session.day !== day || held[day.iso]) return;
      unread.delete(day.iso);
      for (const m of MEALS) day.meals[m] = [...(day.meals[m] || []), ...((there && there.meals && there.meals[m]) || [])];
      session.render && session.render();
    } catch (_) {}
  }
}, 30000);

window.addEventListener('online', async () => {
  if (!uid) return;
  if (profileUnread) {                              // read the real profile now, before anything is saved
    try { const p = await loadProfile(uid); profileUnread = false; for (const k of Object.keys(S)) delete S[k]; Object.assign(S, structuredClone(DEFAULTS), p || {}); session.render && session.render(); } catch (_) { return; }
  }
  for (const iso of Object.keys(held)) { const d = held[iso]; queue('day:' + iso, u => joinDay(u, iso, d)); }
  if (session.sync !== 'offline') return;
  queue('profile');
  if (session.day) dayChanged();
});
