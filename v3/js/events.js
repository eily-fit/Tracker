/* Events (a wedding, a restaurant, a family dinner): the app's own and the ones from the phone calendar.
   A few days before an event the app asks how to handle it, and the daily goal around it follows the answer:
   save before (a bit less each day before, more on the day), balance after (more on the day, a bit less the days after),
   or just enjoy (nothing changes). */
import { S, session, update, todayIso } from './state.js';
import { serverOn, call } from './server.js';

export const SIZES = [['small', 'קטן', 400], ['medium', 'בינוני', 800], ['large', 'גדול', 1300]];
export const TYPES = ['מסעדה', 'חתונה', 'ארוחה משפחתית', 'מסיבה', 'אחר'];
export const PLANS = [['before', 'לחסוך לפני', 'קצת פחות בכל יום לפני, ויותר ביום האירוע'], ['after', 'לאזן אחרי', 'יותר ביום האירוע, וקצת פחות בימים שאחרי'], ['none', 'פשוט ליהנות', 'שום דבר לא משתנה']];
const extraOf = e => (SIZES.find(s => s[0] === e.size) || SIZES[1])[2];

export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
export const daysUntil = iso => Math.round((new Date(iso + 'T12:00:00') - new Date(todayIso() + 'T12:00:00')) / 864e5);
export const events = () => (S.events || []).filter(e => !e.hidden).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
export const eventsOn = iso => events().filter(e => e.date === iso);

/* how much the goal moves on a day because of events around it (negative = eat less) */
export function goalShift(iso) {
  let shift = 0;
  for (const e of events()) {
    if (!e.plan || e.plan === 'none') continue;
    const x = extraOf(e);
    if (iso === e.date) { shift += x; continue; }
    if (e.plan === 'before') {
      const start = e.from && e.from < e.date ? e.from : addDays(e.date, -3);
      const n = Math.max(1, Math.min(5, daysUntilFrom(start, e.date)));
      const first = addDays(e.date, -n);
      if (iso >= first && iso < e.date) shift -= Math.min(400, Math.round(x / n / 10) * 10);
    }
    if (e.plan === 'after' && iso > e.date && iso <= addDays(e.date, 3)) shift -= Math.min(400, Math.round(x / 3 / 10) * 10);
  }
  return shift;
}
const daysUntilFrom = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
export const goalFor = iso => Math.max(1200, (S.goal || 2900) + goalShift(iso));

/* an event coming up in the next few days that has no plan yet: the home screen asks about it */
export const needsPlan = () => events().find(e => { const n = daysUntil(e.date); return n >= 0 && n <= (S.evAsk ?? 3) && !e.plan; }) || null;

export function saveEvent(e) {
  const list = (S.events || []).filter(x => x.id !== e.id);
  update({ events: [...list, e].slice(-300) });
}
export function removeEvent(id) {
  const e = (S.events || []).find(x => x.id === id);
  if (!e) return;
  // an event from the phone stays hidden (so the next sync does not bring it back); one of ours is simply removed
  update({ events: e.src === 'phone' ? S.events.map(x => x.id === id ? { ...x, hidden: true } : x) : S.events.filter(x => x.id !== id) });
}

/* the phone calendar: read it from the link in Settings and merge it in */
export async function syncPhone(force) {
  if (!S.calUrl || !serverOn()) return null;
  if (!force && S.calLast && Date.now() - S.calLast < 15 * 60e3) return null;
  const { events: got } = await call('cal', { url: S.calUrl, fresh: !!force }, 45000);
  const today = todayIso(), keep = (S.events || []).filter(e => e.src !== 'phone' || e.date < today);
  const old = Object.fromEntries((S.events || []).filter(e => e.src === 'phone').map(e => [e.pid, e]));
  let added = 0;
  for (const g of got) {
    const ex = old[g.id];
    if (ex && ex.date < today) continue;
    if (!ex) added++;
    keep.push({ ...(ex || { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), src: 'phone', size: 'medium', type: 'אחר' }), pid: g.id, title: g.title, date: g.date, time: g.time });
  }
  update({ events: keep.slice(-300), calLast: Date.now() });
  return { count: got.length, added };
}

/* "add to the phone calendar": the iPhone opens its own add-event screen */
export function addToPhone(e) {
  const d = e.date.replace(/-/g, ''), t = (e.time || '').replace(':', '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const when = t ? `DTSTART;TZID=Asia/Jerusalem:${d}T${t}00\r\nDURATION:PT2H` : `DTSTART;VALUE=DATE:${d}\r\nDTEND;VALUE=DATE:${addDays(e.date, 1).replace(/-/g, '')}`;
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//FitPro//HE\r\nBEGIN:VEVENT\r\nUID:${e.id}@fitpro\r\nDTSTAMP:${stamp}\r\n${when}\r\nSUMMARY:${String(e.title).replace(/[,;\\]/g, m => '\\' + m)}\r\nEND:VEVENT\r\nEND:VCALENDAR`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  a.download = 'event.ics';
  document.body.appendChild(a); a.click(); a.remove();
}

/* once, for the admin: the calendar link from the old app comes along */
export function takeOldLink(props) {
  if (S.calUrl || !props || !props.CAL_URL) return;
  update({ calUrl: String(props.CAL_URL) });
}
export const sessionEvents = session;
