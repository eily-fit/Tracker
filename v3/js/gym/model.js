/* Workouts: the exercise list, kinds of workout, and what can be learned from past workouts. */
import { S, session, todayIso } from '../state.js';

export const GROUPS = ['חזה', 'גב', 'כתפיים', 'יד קדמית', 'יד אחורית', 'רגליים', 'בטן'];
/* two kinds of equipment only; body-weight exercises count with the free weights */
export const EQUIP = [['משקולות חופשיות', 'משקולות חופשיות'], ['מכונה', 'מכונות']];
export const normEquip = eq => eq === 'מכונה' ? 'מכונה' : 'משקולות חופשיות';
export const fitsEquip = (x, eq) => x.e === 'שלי' || (normEquip(eq) === 'מכונה' ? x.e === 'מכונה' : x.e !== 'מכונה');
/* strength workout types = the folders of fixed workouts: [name, icon, muscles, first muscle tab] */
export const STYPES = [['דחיפה', 'up', 'חזה, כתפיים, יד אחורית', 'חזה'], ['משיכה', 'down', 'גב, יד קדמית', 'גב'], ['רגליים', 'legs', 'ירכיים, ישבן, שוקיים', 'רגליים'], ['משולב', 'body', '', 'חזה'], ['אחר', 'dots', '', 'חזה']];
/* the muscles shown first in a workout of each type; the rest open under "עוד" */
export const MUSCLES_OF = { 'דחיפה': ['חזה', 'כתפיים', 'יד אחורית'], 'משיכה': ['גב', 'יד קדמית'], 'רגליים': ['רגליים', 'בטן'] };
export const KINDS = [['strength', 'כוח'], ['run', 'ריצה'], ['cardio', 'אירובי']];
export const CARDIO = ['הליכון', 'אופניים', 'אליפטיקל', 'חתירה', 'מדרגות'];

let LIB = [];
export async function loadExercises() {
  if (!LIB.length) LIB = (await (await fetch('data/exercises.json')).json()).filter(x => x.g !== 'אירובי');
}
export const exList = () => LIB.concat(S.customEx || []);
export const exInfo = n => exList().find(x => x.n === n) || { n, g: '', e: '', i: '' };

/* kinds that are switched on; what is off is hidden everywhere */
export const kindsOn = () => KINDS.filter(([k]) => S.types[k]);
export const shown = () => session.workouts.filter(w => S.types[w.kind]);
export const strength = () => session.workouts.filter(w => w.kind === 'strength');

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const isoToday = todayIso;
export const short = iso => { const [, m, d] = iso.split('-'); return `${+d}.${+m}`; };
export const weekOf = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - d.getDay()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fmtTime = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/* "14 × 7 + 10 × 4": a set with its sub-sets */
export const setText = s => [s, ...(s.subs || [])].filter((x, i) => i === 0 || +x.r).map(x => `${x.w || 0} × ${x.r}`).join(' + ');

/* every time an exercise was done, newest first */
/* "היה חלש" / "היה טוב מאוד": for one exercise, or for the whole workout (an exercise without its own mark takes the workout's) */
export const feelOf = (w, it) => (it && it.feel) || w.feel || '';

/* one name, however it was typed: spaces, ׳ or ' , " or ״ */
export const exKey = n => String(n || '').replace(/[׳`']/g, "'").replace(/[״"]/g, '"').replace(/\s+/g, ' ').trim();
export function historyOf(ex) {
  const k = exKey(ex), same = it => exKey(it.ex) === k;
  return strength().filter(w => w.items.some(it => same(it) && it.sets.length))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(w => { const it = w.items.find(same); return { date: w.date, sets: it.sets, feel: feelOf(w, it) }; });
}
/* "last time" skips a time that was weak, so a bad day never sets the next workout's weights;
   when every time so far was weak, the last one is still shown (never "first time" for an exercise already done) */
export const lastOf = ex => { const h = historyOf(ex); return h.find(x => x.feel !== 'weak') || h[0] || null; };

/* weak twice in a row: suggest a lighter start (90% of the top weight, rounded to 2.5) */
export function weakTwice(ex) {
  const h = historyOf(ex);
  if (!(h[0] && h[1] && h[0].feel === 'weak' && h[1].feel === 'weak')) return null;
  const top = Math.max(0, ...h[0].sets.map(s => +s.w || 0));
  return { from: top, to: top ? Math.round(top * 0.9 / 2.5) * 2.5 : 0 };
}

/* a simple strength score to spot a new record: weight with a little credit for reps */
export const score = s => (+s.w || 0) * (1 + (+s.r || 0) / 30);
export function bestOf(ex) {
  let best = null;
  for (const w of strength()) for (const it of w.items) if (it.ex === ex) for (const s of it.sets) if (!best || score(s) > score(best)) best = s;
  return best;
}

/* "כל רגל בנפרד" / "כל יד בנפרד": the same set done once with each side, so it counts twice in the total */
export const sidesFor = g => g === 'רגליים' ? ['שתי רגליים', 'כל רגל בנפרד', 'רגל ימין', 'רגל שמאל'] : ['שתי ידיים', 'כל יד בנפרד', 'יד ימין', 'יד שמאל'];
/* which choices make sense for this exercise:
   bar / pull-ups and dips: none (both hands always);
   two dumbbells: both, right or left (a dumbbell in each hand already counts twice, so no "each side");
   machines and the rest: both, each side on its own (counted twice), right, left */
export function sidesOf(g, load) {
  const all = sidesFor(g);
  if (load === 'bar' || load === 'bw') return [];
  if (load === 'db') return all.filter(x => !/^כל /.test(x));
  return all;
}
export const newSet = prev => ({ w: prev ? prev.w : '', r: '', side: prev ? prev.side : '', note: '', subs: [], open: false });
export const newCurrent = (g, eq) => ({ g: g || 'חזה', eq: normEquip(eq), ex: '', sets: [newSet()], note: '' });

/* the sets of an exercise start from last time's weights, or from the default number of sets */
export function fillFromLast(c) {
  const l = lastOf(c.ex);
  /* one set to start with; more are added with "סט עם אותו משקל" or "הוסף סט" */
  const first = l && l.sets.find(x => +x.r || +x.w);
  const s0 = newSet(); if (first) { s0.w = first.w || ''; s0.side = first.side || ''; }
  const pref = S.exSide && S.exSide[exKey(c.ex)];
  if (pref) s0.side = pref;   // the hands/legs choice made last time for this exercise wins
  c.sets = [s0];
  if (!c.sets.length) c.sets = [newSet()];
}

/* after דחיפה comes משיכה, then רגליים, then דחיפה again */
export function nextType() {
  const last = strength().sort((a, b) => b.date.localeCompare(a.date))[0];
  const order = ['דחיפה', 'משיכה', 'רגליים'];
  const t = last && order.find(o => last.name.startsWith(o));
  return t ? order[(order.indexOf(t) + 1) % 3] : 'דחיפה';
}

/* total weight moved: weight × reps of every set and sub-set */
/* how the typed weight is counted in "how much I lifted":
   bar  = the weight on each side → both sides + the bar itself (S.barKg, 20 kg unless changed)
   db   = one dumbbell in each hand → twice, or once when a single hand/leg is marked
   one  = a single dumbbell held in both hands (goblet squat) → as typed
   as   = a machine or body weight → as typed */
export function loadOf(name) {
  const x = exInfo(name);
  if (x.load) return x.load;
  if (/מוט/.test(name)) return 'bar';
  if (x.e === 'משקולות חופשיות') return /משקולת(?!ות)/.test(name) ? 'one' : 'db';
  if (BODY.test(name) && !/תמיכ/.test(name)) return 'bw';   // assisted pull-ups (with support) stay as typed
  return 'as';
}
export const LOADS = [['as', 'מכונה / כמו שהוקלד'], ['db', 'משקולת בכל יד'], ['bar', 'מוט (כל צד)'], ['bw', 'משקל גוף + תוספת']];
/* exercises that lift your own body: what you type is extra weight (a belt, a vest), added to your body weight.
   Push-ups lift about two thirds of it. Other body-weight moves (plank, sit-ups…) are not counted. */
const BODY = /(^|\s)(מתח|עליות|מקבילים|דיפס)(\s|$)|שכיבות סמיכה/;
export const bodyKg = () => { const w = (S.weights || []).slice().sort((a, b) => a.d.localeCompare(b.d)).pop(); return w ? +w.kg : 0; };
const oneSide = side => !!side && !/^(שתי|כל )/.test(side);
const eachSide = side => /^כל /.test(side || '');
export function realKg(w, side, load) {
  if (w === '' || w == null || isNaN(+w)) return 0;
  w = +w;
  if (load === 'bar') return w * 2 + (S.barKg ?? 20);
  if (load === 'db') return oneSide(side) ? w : w * 2;
  return w;
}
export function realKgOf(w, side, load, name) {
  let kg;
  if (load === 'bw') { const bw = bodyKg() * (/שכיבות סמיכה/.test(name) ? 0.65 : 1); kg = bw + (+w || 0); }
  else kg = realKg(w, side, load);
  /* each side on its own: done twice (dumbbells in each hand are already counted twice) */
  return eachSide(side) && (load === 'as' || load === 'one') ? kg * 2 : kg;   // only where that choice is offered
}
export const volumeOf = items => items.reduce((a, it) => { const L = loadOf(it.ex); return a + it.sets.reduce((b, s) =>
  b + [s, ...(s.subs || [])].reduce((c, x) => c + realKgOf(x.w, s.side, L, it.ex) * (+x.r || 0), 0), 0); }, 0);
/* [number, unit] so the number can sit in its own left-to-right span */
export const volumeParts = kg => kg >= 1000 ? [(kg / 1000).toFixed(1), 'טון'] : [String(Math.round(kg)), 'ק״ג'];
export const fmtVolume = kg => volumeParts(kg).join(' ');

/* how many times each exercise was done in the last 90 days: the ones you do most come first in the lists */
export function usage() {
  const from = new Date(Date.now() - 90 * 864e5).toLocaleDateString('en-CA'), n = {};
  for (const w of strength()) if (w.date >= from) for (const it of w.items) if (it.sets && it.sets.some(s => +s.r)) n[exKey(it.ex)] = (n[exKey(it.ex)] || 0) + 1;
  return n;
}

/* what to aim for today, from last time (a weak time is skipped, two weak times in a row → go lighter).
   Double progression: same weight until every set reaches the top of the range, then a little more weight. */
export function suggestFor(ex) {
  const h = historyOf(ex), lastAny = h[0], last = lastOf(ex);
  if (!last) return null;
  const work = last.sets.filter(s => +s.r > 0);
  if (!work.length) return null;
  const w = Math.max(...work.map(s => +s.w || 0)), top = work.filter(s => (+s.w || 0) === w), reps = top.map(s => +s.r);
  const minR = Math.min(...reps), lo = 8, hi = 12, twice = weakTwice(ex);
  if (twice) return { w: twice.to || w, r: lo, why: 'פעמיים ברצף זה היה חלש: מורידים קצת משקל ובונים חזרה', tone: 'warn' };
  if (lastAny && lastAny.feel === 'weak') return { w, r: Math.max(lo, Math.round(minR)), why: 'בפעם האחרונה היה חלש, אז מנסים שוב את מה שהלך לפני כן', tone: 'warn' };
  if (!w) return { w: 0, r: Math.round(minR) + 1, why: 'משקל גוף: חזרה אחת יותר בכל סט', tone: 'up' };
  if (minR >= hi) { const step = w >= 40 ? 2.5 : w >= 10 ? 2 : 1; return { w: Math.round((w + step) * 2) / 2, r: lo, why: `הגעת ל־${hi} חזרות בכל הסטים: עולים במשקל וחוזרים ל־${lo}`, tone: 'up' }; }
  return { w, r: Math.min(hi, Math.floor(minR) + 1), why: `אותו משקל, וחזרה אחת יותר בכל סט (עד ${hi}, ואז עולים במשקל)`, tone: 'same' };
}
