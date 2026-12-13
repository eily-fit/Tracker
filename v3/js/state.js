/* The signed-in user's state, and saving it to the cloud. */
import { loadProfile, saveProfile, isPermissionError } from './cloud.js';

/* Everything a new user starts with. Each later stage adds its own part here. */
const DEFAULTS = {
  name: '',
  goal: 2900,
  protein: 130,
  createdAt: null
};

export const S = {};          // the profile (saved)
export const session = {      // this run only (not saved)
  user: null,
  tab: 'home',
  sync: 'ok'                  // ok | saving | offline | denied
};

let uid = null, timer = null, listeners = [];
export const onSyncChange = fn => listeners.push(fn);
const setSync = v => { session.sync = v; listeners.forEach(f => f(v)); };

export async function startUser(user) {
  uid = user.uid;
  session.user = user;
  for (const k of Object.keys(S)) delete S[k];
  let saved = null;
  try { saved = await loadProfile(uid); }
  catch (e) { setSync(isPermissionError(e) ? 'denied' : 'offline'); }
  Object.assign(S, structuredClone(DEFAULTS), saved || {});
  if (!saved && session.sync !== 'denied') { S.createdAt = new Date().toISOString(); save(); }
}

export function stopUser() {
  clearTimeout(timer);
  uid = null;
  session.user = null;
  for (const k of Object.keys(S)) delete S[k];
}

/* change something and save it (saves are grouped, about a second after the last change) */
export function update(patch) {
  Object.assign(S, patch);
  save();
}

function save() {
  if (!uid) return;
  clearTimeout(timer);
  setSync('saving');
  const forUid = uid;
  timer = setTimeout(async () => {
    try {
      await saveProfile(forUid, structuredClone(S));
      setSync(navigator.onLine ? 'ok' : 'offline');
    } catch (e) {
      setSync(isPermissionError(e) ? 'denied' : 'offline');
    }
  }, 800);
}

window.addEventListener('online', () => { if (session.sync === 'offline') save(); });
