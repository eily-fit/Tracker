/* One time, for the admin only: copy his data from the old app (users/{uid}/chunks + photos) into FitPro 3.
   Nothing in the old app is changed or deleted. Runs by itself once; if it stops in the middle it runs again
   next time and skips what is already here (no doubles). */
import { S, session, update, MEALS, openDay, todayIso, putWorkout } from './state.js';
import { loadOldChunks, loadOldPhotos, loadDay, saveDay, savePhoto } from './cloud.js';
import { kcalOf } from './food.js';
import { takeOldLink } from './events.js';
import { toast } from './ui.js';

const TZ = 'Asia/Jerusalem';
const isoOfAny = v => {
  if (v && typeof v === 'object' && v.$d) v = v.$d;
  const s = String(v || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d) ? '' : d.toLocaleDateString('en-CA', { timeZone: TZ });
};
const isDeleted = v => v === true || String(v).toUpperCase() === 'TRUE';
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const mealOf = c => { c = String(c || ''); return c.includes('בוקר') ? 'בוקר' : c.includes('צהר') ? 'צהריים' : c.includes('ערב') ? 'ערב' : 'ביניים'; };

/* a chunk's rows may be text holding a list, text holding text (saved twice), or an object of rows; always end with a list */
function asRows(r) {
  for (let i = 0; i < 3 && typeof r === 'string'; i++) { try { r = JSON.parse(r || '[]'); } catch (_) { return []; } }
  if (Array.isArray(r)) return r;
  if (r && typeof r === 'object') return Object.keys(r).filter(k => /^\d+$/.test(k)).sort((a, b) => a - b).map(k => r[k]);
  return [];
}

/* the old tables: first row is the column names */
function tables(chunks) {
  const byT = {};
  for (const c of chunks) if (c && c.t) (byT[c.t] = byT[c.t] || []).push(c);
  const out = {};
  for (const [t, list] of Object.entries(byT)) {
    const rows = [];
    for (const c of list.sort((a, b) => a.n - b.n)) {
      let r = c.rows;
      r = asRows(r);
      const start = (+c.n || 0) * (+c.size || 100);
      r.forEach((x, i) => { rows[start + i] = x; });
    }
    const head = (rows[0] || []).map(String);
    out[t] = rows.slice(1).filter(r => Array.isArray(r) && r.length).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  return out;
}

/* an old food line keeps its totals; here it becomes an item whose values give exactly those totals */
function itemOf(e) {
  const amount = num(e.amount) || 1, unit = String(e.unit || '').trim() || 'מנה';
  const grams = /^(גרם|ג|g|גר)$/.test(unit), ml = /^(מ״ל|מל|ml)$/.test(unit);
  const q = Math.round(amount * 10) / 10, gu = 1;
  const per = [num(e.calories), num(e.protein), num(e.carbs), num(e.fat)].map(v => Math.round(v / q * 1000) / 10);
  return { id: 'old', old: true, n: String(e.food_name || 'מאכל').slice(0, 80), u: grams ? 'גרם' : ml ? 'מ״ל' : unit, gu, q, per };
}

export async function migrateOnce() {
  if (!session.user || !session.user.admin || S.v2imported) return;
  const uid = session.user.uid;
  let chunks;
  try { chunks = await loadOldChunks(uid); }
  catch (e) { update({ v2problems: ['קריאה: ' + String(e.code || e.message).slice(0, 80)] }); toast('לא הצלחתי לקרוא את האפליקציה הישנה: ' + String(e.code || e.message).slice(0, 60)); return; }
  if (!chunks.length) { update({ v2imported: 'empty' }); return; }
  toast('מעביר את הנתונים מהאפליקציה הישנה…');
  const T = tables(chunks), count = { days: 0, foods: 0, workouts: 0, weights: 0, measures: 0, photos: 0 }, problems = [];
  const part = async (name, job) => { try { await job(); } catch (e) { problems.push(name + ': ' + String((e && (e.code || e.message)) || e).slice(0, 80)); } };

  /* 1. food, day by day; what is already here stays, the same line is never added twice */
  await part('אוכל', async () => {
  const byDay = {};
  for (const e of T.App_Entries || []) {
    if (isDeleted(e.deleted)) continue;
    const d = isoOfAny(e.date);
    if (!d || !(num(e.calories) > 0 || num(e.protein) > 0)) continue;
    (byDay[d] = byDay[d] || []).push(e);
  }
  for (const [d, list] of Object.entries(byDay).sort()) {
    const doc = (await loadDay(uid, d)) || { meals: {} };
    const meals = Object.fromEntries(MEALS.map(m => [m, (doc.meals && doc.meals[m]) || []]));
    const have = new Set(MEALS.flatMap(m => meals[m].map(x => x.n + '|' + kcalOf(x))));
    let added = 0;
    for (const e of list) {
      const it = itemOf(e), key = it.n + '|' + kcalOf(it);
      if (have.has(key)) continue;
      have.add(key); meals[mealOf(e.category)].push(it); added++;
    }
    if (added) {
      try { await saveDay(uid, d, { meals }); count.days++; count.foods += added; }
      catch (e) { problems.push('יום ' + d + ': ' + String(e.code || e.message).slice(0, 60)); }
    }
  }
  });

  /* 2. weigh-ins and measurements */
  const weights = [...(S.weights || [])], measures = { ...(S.measures || {}) };
  await part('שקילות', async () => {
  for (const r of T.App_DailySummary || []) {
    const d = isoOfAny(r.date), kg = num(r.weight_kg);
    if (d && kg > 25 && !weights.some(w => w.d === d)) { weights.push({ d, kg: Math.round(kg * 10) / 10 }); count.weights++; }
  }
  const MK = { waist_navel_cm: 'טבור', chest_cm: 'חזה', arm_cm: 'יד', thigh_cm: 'ירך' };
  for (const r of T.App_BodyMeasurements || []) {
    const d = isoOfAny(r.date);
    if (!d) continue;
    for (const [col, k] of Object.entries(MK)) {
      const cm = num(r[col]);
      if (cm > 5 && !(measures[k] || []).some(x => x.d === d)) { measures[k] = [...(measures[k] || []), { d, cm }]; count.measures++; }
    }
  }
  for (const k in measures) measures[k].sort((a, b) => a.d.localeCompare(b.d));
  weights.sort((a, b) => a.d.localeCompare(b.d));
  });

  /* 3. workouts: sets grouped by workout, with the old workout's name, date and length */
  await part('אימונים', async () => {
  const sessions = Object.fromEntries((T.App_WorkoutSessions || []).map(s => [String(s.session_id), s]));
  const groups = {};
  for (const s of T.App_Workouts || []) {
    if (isDeleted(s.deleted) || !(num(s.reps) > 0) || !String(s.exercise || '').trim()) continue;
    const key = String(s.session_id || s.workout_id || isoOfAny(s.date));
    (groups[key] = groups[key] || []).push(s);
  }
  if (session.workoutsReady) await session.workoutsReady;
  const haveW = new Set(session.workouts.map(w => w.id));
  for (const [key, sets] of Object.entries(groups)) {
    const id = 'old-' + key.replace(/[^\w-]/g, '').slice(0, 60);
    if (haveW.has(id)) continue;
    const ss = sessions[key] || {}, items = [];
    for (const s of sets.sort((a, b) => num(a.set_number) - num(b.set_number))) {
      const ex = String(s.exercise).trim();
      let it = items.find(x => x.ex === ex);
      if (!it) items.push(it = { ex, note: '', sets: [] });
      it.sets.push({ w: num(s.weight_kg) || '', r: num(s.reps), side: String(s.side || ''), note: String(s.set_note || ''), subs: [] });
    }
    const volume = items.reduce((a, it) => a + it.sets.reduce((b, x) => b + (+x.w || 0) * (+x.r || 0), 0), 0);
    const w = { id, kind: 'strength', name: String(ss.name || sets[0].session_name || sets[0].muscle_group || 'אימון'),
      date: isoOfAny(ss.date || sets[0].date), items, volume: Math.round(volume) };
    if (num(ss.duration_minutes) > 0) w.minutes = Math.round(num(ss.duration_minutes));
    if (w.date) { putWorkout(w); count.workouts++; }
  }
  });

  /* 4. progress photos */
  try {
    const have = new Set((session.photos || []).map(p => p.id));
    const POSE = { front: 'חזית', side: 'צד', back: 'גב', 'חזית': 'חזית', 'צד': 'צד', 'גב': 'גב' };
    for (const p of await loadOldPhotos(uid)) {
      const id = 'old-' + String(p.id || '').replace(/[^\w-]/g, '').slice(0, 60), data = String(p.image || p.thumb || '');
      if (have.has(id) || !data.startsWith('data:image') || data.length > 900000) continue;
      const rec = { id, d: isoOfAny(p.date), type: POSE[p.pose] || 'חזית', data };
      await savePhoto(uid, rec);
      session.photos = [...(session.photos || []), rec]; count.photos++;
    }
  } catch (_) {}

  update({ weights, measures, ...(problems.length ? { v2problems: problems.slice(0, 20) } : { v2imported: todayIso() }) });
  try { await openDay(session.day.iso); } catch (_) {}
  session.render();
  const parts = [count.foods && `${count.foods} מאכלים ב־${count.days} ימים`, count.workouts && `${count.workouts} אימונים`,
    count.weights && `${count.weights} שקילות`, count.measures && `${count.measures} מדידות`, count.photos && `${count.photos} תמונות`].filter(Boolean);
  if (problems.length) toast('חלק מההעברה לא הצליח: ' + problems[0] + (parts.length ? '. מה שכן עבר: ' + parts.join(', ') : ''));
  else toast(parts.length ? 'הועבר מהאפליקציה הישנה: ' + parts.join(', ') : 'לא נמצא מה להעביר מהאפליקציה הישנה');
}

/* once, for the admin: the calendar link he set in the old app */
export async function calLinkOnce() {
  if (!session.user || !session.user.admin || S.calLinkChecked) return;
  let chunks;
  try { chunks = await loadOldChunks(session.user.uid); } catch (_) { return; }
  const p = chunks.find(c => c && c.t === '__props');
  let props = null;
  try { props = p ? asRows.length && JSON.parse(typeof p.rows === 'string' ? p.rows : '{}') : null; } catch (_) {}
  if (typeof props === 'string') { try { props = JSON.parse(props); } catch (_) { props = null; } }
  takeOldLink(props);
  update({ calLinkChecked: true });
}
