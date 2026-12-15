/* Firebase: sign-in and the user's data. The rest of the app talks to the cloud only through this file. */
import { FIREBASE, FIREBASE_SDK, DATA_ROOT, ADMIN_EMAILS } from './config.js';

const [{ initializeApp }, A, F] = await Promise.all([
  import(`${FIREBASE_SDK}/firebase-app.js`),
  import(`${FIREBASE_SDK}/firebase-auth.js`),
  import(`${FIREBASE_SDK}/firebase-firestore.js`)
]);

const app = initializeApp(FIREBASE);
const auth = A.getAuth(app);
const db = F.initializeFirestore(app, {
  localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() })
});

/* ---------- sign-in ---------- */
export const onUser = cb => A.onAuthStateChanged(auth, u => cb(u ? {
  uid: u.uid,
  email: u.email || '',
  admin: ADMIN_EMAILS.includes((u.email || '').toLowerCase())
} : null));

export const login = (email, pass) => A.signInWithEmailAndPassword(auth, email.trim(), pass);
export const logout = () => A.signOut(auth);
/* the sign-in token the FitPro 3 server checks on every call */
export const idToken = () => auth.currentUser ? auth.currentUser.getIdToken() : Promise.reject(new Error('צריך להיות מחובר'));
export const signup = (email, pass) => A.createUserWithEmailAndPassword(auth, email.trim(), pass);
export const resetPassword = email => A.sendPasswordResetEmail(auth, email.trim());

const AUTH_ERRORS = {
  'auth/invalid-email': 'המייל לא תקין',
  'auth/invalid-credential': 'המייל או הסיסמה לא נכונים',
  'auth/wrong-password': 'המייל או הסיסמה לא נכונים',
  'auth/user-not-found': 'אין משתמש עם המייל הזה',
  'auth/too-many-requests': 'יותר מדי ניסיונות. נסה שוב עוד כמה דקות',
  'auth/network-request-failed': 'אין חיבור לאינטרנט',
  'auth/missing-password': 'חסרה סיסמה',
  'auth/email-already-in-use': 'כבר יש חשבון עם המייל הזה. נסה להיכנס',
  'auth/weak-password': 'הסיסמה קצרה מדי. לפחות 6 תווים',
  'auth/operation-not-allowed': 'ההרשמה סגורה כרגע. דבר עם המנהל'
};
export const authError = e => AUTH_ERRORS[e && e.code] || 'משהו השתבש. נסה שוב';

/* ---------- reading without waiting for a bad connection ----------
   Everything read once is also kept on the phone. With no internet, read the phone copy right away;
   with a slow one, wait at most a moment for the internet and then take the phone copy.
   A read that has neither (never opened on this phone, and no internet) fails with code 'unavailable'. */
const OFFLINE = () => Object.assign(new Error('אין חיבור'), { code: 'unavailable' });
let slowUntil = 0;               // after one slow answer, the next minute reads the phone copy at once
async function quick(fromServer, fromPhone, ms = 1500) {
  if (!navigator.onLine || Date.now() < slowUntil) { try { return await fromPhone(); } catch (_) { throw OFFLINE(); } }
  let timer;
  const net = fromServer().then(v => ({ v }), e => ({ e }));
  const late = new Promise(r => { timer = setTimeout(() => r({ late: true }), ms); });
  const first = await Promise.race([net, late]); clearTimeout(timer);
  if (first.v !== undefined) return first.v;
  if (first.e && first.e.code === 'permission-denied') throw first.e;
  if (first.late) slowUntil = Date.now() + 60000;
  try { return await fromPhone(); }
  catch (_) {                                   // not on the phone: wait for the internet after all, a little longer
    const t2 = await Promise.race([net, new Promise(r => setTimeout(() => r({ late: true }), 3000))]);
    if (t2.v !== undefined) return t2.v;
    throw (t2.e && t2.e.code === 'permission-denied') ? t2.e : OFFLINE();
  }
}
const quickDoc = ref => quick(() => F.getDoc(ref), () => F.getDocFromCache(ref));
const quickDocs = ref => quick(() => F.getDocs(ref), () => F.getDocsFromCache(ref));
export const isOffline = e => e && (e.code === 'unavailable' || e.code === 'failed-precondition');

/* ---------- the user's data: fitpro3/{uid} ---------- */
const userDoc = uid => F.doc(db, DATA_ROOT, uid);

/* returns the saved profile, or null for a new user */
export async function loadProfile(uid) {
  const snap = await quickDoc(userDoc(uid));
  return snap.exists() ? snap.data() : null;
}

export const saveProfile = (uid, data) => F.setDoc(userDoc(uid), data, { merge: true });

/* one document per day: fitpro3/{uid}/days/{yyyy-mm-dd} = { meals: { בוקר: [items], ... } } */
const dayDoc = (uid, iso) => F.doc(db, DATA_ROOT, uid, 'days', iso);

export async function loadDay(uid, iso) {
  const snap = await quickDoc(dayDoc(uid, iso));
  return snap.exists() ? snap.data() : null;
}
/* the day as the internet has it (used once back online, to join a day written offline with what was already there) */
export async function loadDayServer(uid, iso) {
  const snap = await F.getDocFromServer(dayDoc(uid, iso));
  return snap.exists() ? snap.data() : null;
}

export const saveDay = (uid, iso, data) => F.setDoc(dayDoc(uid, iso), data);

/* one document per workout (strength, run or cardio): fitpro3/{uid}/workouts/{id} */
const workoutsCol = uid => F.collection(db, DATA_ROOT, uid, 'workouts');

export async function loadWorkouts(uid) {
  const snap = await quickDocs(workoutsCol(uid));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

export const saveWorkout = (uid, w) => F.setDoc(F.doc(db, DATA_ROOT, uid, 'workouts', w.id), w);
export const deleteWorkout = (uid, id) => F.deleteDoc(F.doc(db, DATA_ROOT, uid, 'workouts', id));

/* progress photos, made small in the phone first: fitpro3/{uid}/photos/{id} = { d, type, data } */
const photosCol = uid => F.collection(db, DATA_ROOT, uid, 'photos');
export async function loadPhotos(uid) {
  const snap = await quickDocs(photosCol(uid));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}
export const savePhoto = (uid, p) => F.setDoc(F.doc(db, DATA_ROOT, uid, 'photos', p.id), p);
export const deletePhoto = (uid, id) => F.deleteDoc(F.doc(db, DATA_ROOT, uid, 'photos', id));

export const isPermissionError = e => e && e.code === 'permission-denied';

/* all food days, for the backup file */
export async function loadAllDays(uid) {
  const snap = await F.getDocs(F.collection(db, DATA_ROOT, uid, 'days'));
  return snap.docs.map(d => ({ iso: d.id, ...d.data() }));
}

/* ---------- shared with the admin (only these two, never the user's data) ----------
   fitpro3_members/{uid}: name, email, when joined, last time in the app. The user writes only his own,
   only the admin reads the list.
   fitpro3_requests/{id}: requests a user sends to the admin. Only the admin reads and clears them. */
const MEMBERS = 'fitpro3_members', REQUESTS = 'fitpro3_requests';
export const saveMember = (uid, data) => F.setDoc(F.doc(db, MEMBERS, uid), data, { merge: true });
export async function loadMembers() {
  const snap = await F.getDocs(F.collection(db, MEMBERS));
  return snap.docs.map(d => ({ ...d.data(), uid: d.id }));
}
export const sendRequest = r => F.setDoc(F.doc(db, REQUESTS, r.id), r);
export async function loadRequests() {
  const snap = await F.getDocs(F.collection(db, REQUESTS));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}
export const deleteRequest = id => F.deleteDoc(F.doc(db, REQUESTS, id));

/* the old app's data (read only, used once to bring the admin's history over) */
export async function loadOldChunks(uid) {
  const snap = await F.getDocs(F.collection(db, 'users', uid, 'chunks'));
  return snap.docs.map(d => d.data());
}
export async function loadOldPhotos(uid) {
  const snap = await F.getDocs(F.collection(db, 'users', uid, 'photos'));
  return snap.docs.map(d => d.data());
}
