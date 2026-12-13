/* The signed-in user's data, and saving it to the cloud.
   Two kinds of saved data: the profile (settings, recent foods, deleted items) and one document per day. */
import { loadProfile, saveProfile, loadDay, saveDay, isPermissionError } from './cloud.js';

export const MEALS = ['בוקר', 'צהריים', 'ערב', 'ביניים'];

/* Everything a new user starts with. Each later stage adds its own part here. */
const DEFAULTS = {
  name: '',
  goal: 2900,
  protein: 130,
  recent: [],       // last foods added: { id, u, q }
  trash: [],        // deleted items, kept 4 days: { iso, meal, item, at }
  createdAt: null
};
const TRASH_DAYS = 4;

export const S = {};            // the profile (saved)
export const session = {        // this run only (not saved)
  user: null,
  tab: 'home',
  sync: 'ok',                   // ok | saving | offline | denied
  day: null                     // { iso, meals: { בוקר: [...] } }
};

let uid = null, listeners = [];
export const onSyncChange = fn => listeners.push(fn);
const setSync = v => { session.sync = v; listeners.forEach(f => f(v)); };

/* ---------- dates ---------- */
export const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayIso = () => isoOf(new Date());

/* ---------- sign-in / sign-out ---------- */
export async function startUser(user) {
  uid = user.uid;
  session.user = user;
  for (const k of Object.keys(S)) delete S[k];
  let saved = null;
  try { saved = await loadProfile(uid); }
  catch (e) { setSync(isPermissionError(e) ? 'denied' : 'offline'); }
  Object.assign(S, structuredClone(DEFAULTS), saved || {});
  const fresh = S.trash.filter(x => Date.now() - x.at < TRASH_DAYS * 864e5);
  if (fresh.length !== S.trash.length) { S.trash = fresh; queue('profile'); }
  if (!saved && session.sync !== 'denied') { S.createdAt = new Date().toISOString(); queue('profile'); }
  await openDay(todayIso());
}

export function stopUser() {
  uid = null;
  session.user = null;
  session.day = null;
  for (const k of Object.keys(S)) delete S[k];
}

/* ---------- days ---------- */
const emptyMeals = () => Object.fromEntries(MEALS.map(m => [m, []]));

export async function openDay(iso) {
  let saved = null;
  try { saved = await loadDay(uid, iso); }
  catch (e) { setSync(isPermissionError(e) ? 'denied' : 'offline'); }
  session.day = { iso, meals: Object.assign(emptyMeals(), saved && saved.meals) };
}

/* call after changing session.day */
export const dayChanged = () => queue('day:' + session.day.iso);

/* ---------- profile ---------- */
export function update(patch) {
  Object.assign(S, patch);
  queue('profile');
}

/* ---------- saving: grouped, about a second after the last change ---------- */
const pending = {};   // what -> { timer, run }
function queue(what) {
  if (!uid) return;
  clearTimeout(pending[what]?.timer);
  setSync('saving');
  const forUid = uid;
  const iso = what.startsWith('day:') ? what.slice(4) : null;
  /* the data is copied now, so switching days before the save never loses a change */
  const data = iso ? { meals: structuredClone(session.day.meals) } : structuredClone(S);
  const run = async () => {
    clearTimeout(pending[what]?.timer);
    delete pending[what];
    try {
      await (iso ? saveDay(forUid, iso, data) : saveProfile(forUid, data));
      if (!Object.keys(pending).length) setSync(navigator.onLine ? 'ok' : 'offline');
    } catch (e) {
      setSync(isPermissionError(e) ? 'denied' : 'offline');
    }
  };
  pending[what] = { timer: setTimeout(run, 800), run };
}

/* save everything waiting right now (before signing out) */
export const flush = () => Promise.all(Object.values(pending).map(p => p.run()));

window.addEventListener('online', () => {
  if (session.sync !== 'offline' || !uid) return;
  queue('profile');
  if (session.day) dayChanged();
});
