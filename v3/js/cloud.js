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
export const resetPassword = email => A.sendPasswordResetEmail(auth, email.trim());

const AUTH_ERRORS = {
  'auth/invalid-email': 'המייל לא תקין',
  'auth/invalid-credential': 'המייל או הסיסמה לא נכונים',
  'auth/wrong-password': 'המייל או הסיסמה לא נכונים',
  'auth/user-not-found': 'אין משתמש עם המייל הזה',
  'auth/too-many-requests': 'יותר מדי ניסיונות. נסה שוב עוד כמה דקות',
  'auth/network-request-failed': 'אין חיבור לאינטרנט',
  'auth/missing-password': 'חסרה סיסמה'
};
export const authError = e => AUTH_ERRORS[e && e.code] || 'משהו השתבש. נסה שוב';

/* ---------- the user's data: fitpro3/{uid} ---------- */
const userDoc = uid => F.doc(db, DATA_ROOT, uid);

/* returns the saved profile, or null for a new user */
export async function loadProfile(uid) {
  const snap = await F.getDoc(userDoc(uid));
  return snap.exists() ? snap.data() : null;
}

export const saveProfile = (uid, data) => F.setDoc(userDoc(uid), data, { merge: true });

/* one document per day: fitpro3/{uid}/days/{yyyy-mm-dd} = { meals: { בוקר: [items], ... } } */
const dayDoc = (uid, iso) => F.doc(db, DATA_ROOT, uid, 'days', iso);

export async function loadDay(uid, iso) {
  const snap = await F.getDoc(dayDoc(uid, iso));
  return snap.exists() ? snap.data() : null;
}

export const saveDay = (uid, iso, data) => F.setDoc(dayDoc(uid, iso), data);

/* one document per workout (strength, run or cardio): fitpro3/{uid}/workouts/{id} */
const workoutsCol = uid => F.collection(db, DATA_ROOT, uid, 'workouts');

export async function loadWorkouts(uid) {
  const snap = await F.getDocs(workoutsCol(uid));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

export const saveWorkout = (uid, w) => F.setDoc(F.doc(db, DATA_ROOT, uid, 'workouts', w.id), w);
export const deleteWorkout = (uid, id) => F.deleteDoc(F.doc(db, DATA_ROOT, uid, 'workouts', id));

/* progress photos, made small in the phone first: fitpro3/{uid}/photos/{id} = { d, type, data } */
const photosCol = uid => F.collection(db, DATA_ROOT, uid, 'photos');
export async function loadPhotos(uid) {
  const snap = await F.getDocs(photosCol(uid));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}
export const savePhoto = (uid, p) => F.setDoc(F.doc(db, DATA_ROOT, uid, 'photos', p.id), p);
export const deletePhoto = (uid, id) => F.deleteDoc(F.doc(db, DATA_ROOT, uid, 'photos', id));

export const isPermissionError = e => e && e.code === 'permission-denied';
