/* Every outside connection of FitPro 3 is set here, and only here. */

/* Firebase: same project as the old app for sign-in only.
   FitPro 3 keeps all of its data under its own top-level collection (DATA_ROOT),
   so nothing mixes with the old app's data. This web config is public by design;
   access is controlled by the Firestore security rules. */
export const FIREBASE = {
  apiKey: 'AIzaSyCNaUpS96A4wiZ_ahFWX1fr5omzjP9qm9M',
  authDomain: 'fitpro-250c7.firebaseapp.com',
  projectId: 'fitpro-250c7',
  storageBucket: 'fitpro-250c7.firebasestorage.app',
  messagingSenderId: '753223506846',
  appId: '1:753223506846:web:59b211f5f9d206d729d48f'
};

export const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/11.0.2';

/* fitpro3/{uid} holds one user's data. No other path is used. */
export const DATA_ROOT = 'fitpro3';

export const ADMIN_EMAILS = ['eilybshimon@gmail.com'];

/* The new, separate Google Apps Script (AI, calendar, food database). Added in stage 6. */
export const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbz2kVdz0njuSoQgIj1SBEPZXhTkiPvIaqrJ5VUl1W_naya6PuEWQmXUI1-DMR6SaayxIg/exec';

export const VERSION = '3.27.1';
