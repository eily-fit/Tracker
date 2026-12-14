/* Progress: weigh-ins and their weekly average, your own measurements, and progress photos.
   Main screen: the trend and graphs. Inside: measurements (this week first, the rest by filter),
   the photo gallery by type, and comparing photos a week, two weeks or a month apart. */
import { S, session, profileChanged, getPhotos, addPhoto, removePhoto } from '../state.js';
import { $, esc, N, ic, header, headerBack, stepper, addActions, toast } from '../ui.js';
import { isoToday, short, weekOf, newId } from '../gym/model.js';

const P = session.prog = { view: 'main', filter: 'week', ptype: 'חזית', cmp: 'month' };
const PTYPES = ['חזית', 'צד', 'גב'];
const COLORS = ['#ff7ab6', '#5fd0ff', '#6fe3b4', '#f5b14a'];
const render = () => session.render();
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
const addDaysIso = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/* ---------- numbers ---------- */
const sortedWeights = () => [...S.weights].sort((a, b) => a.d.localeCompare(b.d));

/* one average per week (Sunday to Saturday) */
function weeklyAverages() {
  const groups = {};
  for (const w of S.weights) (groups[weekOf(w.d)] = groups[weekOf(w.d)] || []).push(w.kg);
  return Object.keys(groups).sort().map(k => ({ week: k, kg: +(groups[k].reduce((a, b) => a + b, 0) / groups[k].length).toFixed(2) }));
}

/* the nearest weigh-in to a date (up to 3 days away) */
const weightNear = iso => {
  let best = null;
  for (const w of S.weights) { const g = Math.abs(daysBetween(w.d, iso)); if (g <= 3 && (!best || g < best.g)) best = { g, kg: w.kg }; }
  return best ? best.kg : null;
};

/* three steady numbers on every small graph: start, middle, end */
function pinLabels(vals, pts, W, H) {
  if (vals.length < 2) return '';
  const idx = [...new Set([0, Math.floor((vals.length - 1) / 2), vals.length - 1])];
  return idx.map(j => { const x = pts[j][0] / W * 100, y = pts[j][1] / H * 100, low = y < 40;
    const side = j === 0 ? 'left:' + x.toFixed(1) + '%' : j === vals.length - 1 ? 'right:' + (100 - x).toFixed(1) + '%' : 'left:' + x.toFixed(1) + '%;transform:translateX(-50%)';
    return `<span class="pinl nums" style="${side};${low ? 'top:calc(' + y.toFixed(1) + '% + 7px)' : 'bottom:calc(' + (100 - y).toFixed(1) + '% + 7px)'}">${+vals[j].toFixed(1)}</span>`; }).join('');
}

/* ---------- a simple line chart ---------- */
function line(vals, color, id, H = 100) {
  const mn = Math.min(...vals) - .2, mx = Math.max(...vals) + .2, W = 300;
  const pts = vals.map((v, j) => [10 + j * (W - 20) / Math.max(vals.length - 1, 1), H - 10 - (v - mn) / (mx - mn) * (H - 26)]);
  const d = pts.map(p => p.map(x => x.toFixed(1)).join(',')).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="גרף"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><polygon points="10,${H} ${d} ${W - 10},${H}" fill="url(#${id})"/><polyline points="${d}" fill="none" stroke="${color}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>${pts.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.2" fill="${color}"/>`).join('')}</svg>${pinLabels(vals, pts, W, H)}`;
}

/* ---------- screen ---------- */
export function progressScreen() {
  if (P.view === 'measures') return measuresView();
  if (P.view === 'photos') return photosView();
  if (P.view === 'compare') return compareView();
  if (P.view === 'metric') return metricView();
  return mainView();
}

function mainView() {
  const wa = weeklyAverages().slice(-12);
  const cur = wa[wa.length - 1], prev = wa[Math.max(wa.length - 5, 0)];
  const diff = cur && prev ? +(cur.kg - prev.kg).toFixed(2) : 0;
  const since = cur && prev && cur !== prev ? Math.max(1, Math.round(daysBetween(prev.week, cur.week) / 7)) : 0;
  const graphs = S.mshow.filter(k => S.mkeys.includes(k) && (S.measures[k] || []).length > 1);
  return `${header('לפי שבועות', 'התקדמות')}
  <div class="hero"><div class="lbl" style="color:#c9c1e6">ממוצע השבוע האחרון</div>
    ${cur ? `<div style="display:flex;align-items:baseline;gap:8px"><b class="nums" style="font-size:34px">${cur.kg}</b><span>ק״ג</span></div>
    ${since ? `<div style="font-size:13.5px">${diff >= 0 ? 'עלייה' : 'ירידה'} של ${N(Math.abs(diff))} ק״ג ב${since === 1 ? 'שבוע' : `־${N(since)} שבועות`}</div>` : '<div class="lbl" style="color:#c9c1e6">עוד שבוע של שקילות, ותראה מגמה</div>'}`
    : '<div style="font-size:18px;font-weight:700">עוד אין שקילות</div><div class="lbl" style="color:#c9c1e6">שוקלים פעם או פעמיים בשבוע, והממוצע מראה את המגמה האמיתית</div>'}
  </div>
  <div class="grid2"><button type="button" class="btn v" data-a="prWeigh">${ic('scale')} שקילה</button><button type="button" class="btn" data-a="prCheckin">${ic('ruler')} צ׳ק־אין שבועי</button></div>
  ${wa.length > 1 ? `<div class="card tapc" data-a="prMetric" data-v="weight" role="button" tabindex="0"><div class="t">משקל, ממוצע שבועי<span class="lbl">${ic('back')}</span></div><div class="fig">${line(wa.map(w => w.kg), '#9d8cff', 'g1')}</div><div class="lbl" dir="ltr" style="display:flex;justify-content:space-between"><span class="nums">${short(wa[0].week)}</span><span class="nums">${short(wa[wa.length - 1].week)}</span></div><div class="lbl">כל נקודה היא ממוצע של שבוע. לחיצה פותחת את כל הפרטים.</div></div>` : ''}
  ${S.mshow.filter(k => S.mkeys.includes(k) && (S.measures[k] || []).length < 2).length ? `<div class="lbl" style="text-align:center">גרף של ${S.mshow.filter(k => S.mkeys.includes(k) && (S.measures[k] || []).length < 2).map(esc).join(', ')} יופיע אחרי שתי מדידות</div>` : ''}
  ${graphs.map((k, j) => { const L = S.measures[k].slice(-12); return `<div class="card tapc" data-a="prMetric" data-v="${esc(k)}" role="button" tabindex="0"><div class="t">היקף ${esc(k)}<span class="lbl">${N(L[L.length - 1].cm)} ס״מ ${ic('back')}</span></div><div class="fig" style="height:80px">${line(L.map(x => x.cm), COLORS[j % 4], 'gm' + j, 80)}</div></div>`; }).join('')}
  ${photoStrip()}
  <div class="grid2"><button type="button" class="tile" data-a="prView" data-v="photos">${ic('cam')}<span>תמונות</span></button><button type="button" class="tile" data-a="prView" data-v="measures">${ic('ruler')}<span>מדידות</span></button></div>`;
}

/* ---------- one measure on its own page: the graph with every point, numbers, and the full list ---------- */
function metricPoints() {
  const m = P.metric, from = P.mRange === 'month' ? addDaysIso(isoToday(), -31) : P.mRange === 'q' ? addDaysIso(isoToday(), -92) : '';
  if (m === 'weight') {
    if (P.mWeekly !== false) {
      const g = {};
      for (const w of S.weights) if (w.d >= from) (g[weekOf(w.d)] = g[weekOf(w.d)] || []).push(w);
      return Object.keys(g).sort().map(k => ({ d: k, v: +(g[k].reduce((a, w) => a + w.kg, 0) / g[k].length).toFixed(1), n: g[k].length, sub: g[k].map(w => `${short(w.d)}: ${w.kg}`).join(' · ') }));
    }
    return sortedWeights().filter(w => w.d >= from).map(w => ({ d: w.d, v: w.kg }));
  }
  return [...(S.measures[m] || [])].sort((a, b) => a.d.localeCompare(b.d)).filter(x => x.d >= from).map(x => ({ d: x.d, v: x.cm }));
}

function metricView() {
  const m = P.metric, isW = m === 'weight', unit = isW ? 'ק״ג' : 'ס״מ', pts = metricPoints();
  const color = isW ? 'var(--vi)' : COLORS[Math.max(0, S.mkeys.indexOf(m)) % 4];
  const first = pts[0], last = pts[pts.length - 1], vals = pts.map(p => p.v);
  const ch = first && last && pts.length > 1 ? +(last.v - first.v).toFixed(1) : null;
  const sel = pts[P.mSel ?? pts.length - 1];
  /* points as tappable dots on top of the line */
  let chart = '';
  if (pts.length > 1) {
    const mn = Math.min(...vals), mx = Math.max(...vals), pad = (mx - mn) * .15 || .5, lo = mn - pad, hi = mx + pad;
    const X = j => 4 + j * 92 / (pts.length - 1), Y = v => 88 - (v - lo) / (hi - lo) * 80;
    chart = `<div class="mchart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.map((p, j) => `${X(j).toFixed(2)},${Y(p.v).toFixed(2)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" style="stroke:${color}"/></svg>
      ${pts.map((p, j) => `<button type="button" class="mdot${p === sel ? ' on' : ''}" style="left:${X(j).toFixed(2)}%;top:${Y(p.v).toFixed(2)}%;--c:${color}" data-a="prMSel" data-v="${j}" aria-label="${short(p.d)}: ${p.v} ${unit}"></button>`).join('')}
      <span class="mlab hi nums">${mx}</span><span class="mlab lo nums">${mn}</span></div>
      <div class="lbl" dir="ltr" style="display:flex;justify-content:space-between"><span class="nums">${short(first.d)}</span><span class="nums">${short(last.d)}</span></div>`;
  }
  const rows = [...pts].reverse().map((p, i, arr) => { const prev = arr[i + 1], d = prev ? +(p.v - prev.v).toFixed(1) : null;
    return `<div class="it mrow"><div class="tx"><b class="nums">${isW && P.mWeekly !== false ? 'שבוע של ' + short(p.d) : short(p.d)}</b>${p.n ? `<small>${p.n === 1 ? 'שקילה אחת' : p.n + ' שקילות'}: ${esc(p.sub)}</small>` : ''}</div><em><b class="nums">${p.v}</b> ${unit}${d ? ` <span class="md-d ${d > 0 ? 'up' : 'dn'}">${N((d > 0 ? '+' : '−') + Math.abs(d))}</span>` : ''}</em></div>`; }).join('');
  return `${headerBack('התקדמות', isW ? 'משקל' : 'היקף ' + esc(m), 'prView', 'main')}
  <div class="seg">${[['month', 'חודש'], ['q', '3 חודשים'], ['all', 'הכל']].map(([k, t]) => `<button type="button" class="${(P.mRange || 'all') === k ? 'on' : ''}" data-a="prMRange" data-v="${k}">${t}</button>`).join('')}</div>
  ${isW ? `<div class="seg">${[['w', 'ממוצע שבועי'], ['d', 'כל שקילה']].map(([k, t]) => `<button type="button" class="${(P.mWeekly !== false) === (k === 'w') ? 'on' : ''}" data-a="prMWeekly" data-v="${k}">${t}</button>`).join('')}</div>` : ''}
  ${pts.length ? `<div class="mstats"><div><small>התחלה</small><b class="nums">${first.v}</b></div><div><small>עכשיו</small><b class="nums">${last.v}</b></div><div><small>שינוי</small><b class="nums" style="color:${ch > 0 ? 'var(--pk)' : ch < 0 ? '#5fd0ff' : 'inherit'}">${ch == null ? '—' : (ch > 0 ? '+' : ch < 0 ? '−' : '') + Math.abs(ch)}</b></div></div>` : ''}
  ${pts.length > 1 ? `<div class="card">${sel ? `<div class="msel"><b class="nums">${sel.v} ${unit}</b><span>${isW && sel.n ? (sel.n === 1 ? `שקילה אחת בשבוע של ${short(sel.d)}` : `ממוצע של ${sel.n} שקילות בשבוע של ${short(sel.d)}`) : short(sel.d)}</span></div>` : ''}${chart}<div class="lbl">לוחצים על נקודה כדי לראות את המספר שלה.</div></div>`
    : `<div class="soon">${pts.length ? 'צריך עוד מדידה אחת כדי לראות גרף.' : 'אין מדידות בתקופה הזאת.'}</div>`}
  ${rows ? `<div class="card" style="padding:4px 14px">${rows}</div>` : ''}`;
}

/* the latest photos, next to the graphs */
function photoStrip() {
  if (!session.photos) { getPhotos().then(render); return ''; }
  const L = [...session.photos].sort((a, b) => b.d.localeCompare(a.d)).slice(0, 3);
  if (!L.length) return '';
  return `<div class="card"><div class="t">תמונות אחרונות<button type="button" class="chip" data-a="prView" data-v="compare">השווה</button></div><div class="gal" style="grid-template-columns:repeat(3,minmax(0,1fr))">${L.map(thumb).join('')}</div></div>`;
}

const thumb = p => `<button type="button" class="photo" data-a="prPhoto" data-v="${p.id}"><img src="${p.data}" alt="תמונת התקדמות ${esc(p.type)} ${esc(short(p.d))}" style="width:100%;height:100%;object-fit:cover"><span class="nums">${short(p.d)}</span></button>`;

/* ---------- measurements ---------- */
function measuresView() {
  const f = P.filter, today = isoToday();
  const from = f === 'week' ? weekOf(today) : f === 'month' ? addDaysIso(today, -30) : '';
  const allW = sortedWeights();
  /* every date that has a weigh-in or a measurement, newest first: one row per date */
  const dates = [...new Set([...allW.map(w => w.d), ...S.mkeys.flatMap(k => (S.measures[k] || []).map(x => x.d))])]
    .filter(d => d >= from).sort().reverse();
  const before = (list, d, val) => { const prev = list.filter(x => x.d < d).pop(); return prev ? val - prev.v : null; };
  const delta = v => v == null || Math.abs(v) < 0.05 ? '' : `<span class="md-d ${v > 0 ? 'up' : 'dn'}">${N((v > 0 ? '+' : '−') + Math.abs(Math.round(v * 10) / 10))}</span>`;
  const DN = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const rows = dates.map(d => {
    const w = allW.find(x => x.d === d);
    const wd = w ? before(allW.map(x => ({ d: x.d, v: x.kg })), d, w.kg) : null;
    const ms = S.mkeys.map(k => { const L = [...(S.measures[k] || [])].sort((a, b) => a.d.localeCompare(b.d)), m = L.find(x => x.d === d); return m ? { k, cm: m.cm, dd: before(L.map(x => ({ d: x.d, v: x.cm })), d, m.cm) } : null; }).filter(Boolean);
    return `<div class="md-row"><div class="md-date"><b class="nums">${short(d)}</b><small>יום ${DN[new Date(d + 'T12:00:00').getDay()]}</small></div>
      <div class="md-vals">${w ? `<div class="md-w"><b class="nums">${w.kg}</b> ק״ג ${delta(wd)}</div>` : '<div class="md-w lbl">בלי שקילה</div>'}
      ${ms.length ? `<div class="md-ms">${ms.map(m => `<span>${esc(m.k)} <b class="nums">${m.cm}</b>${delta(m.dd)}</span>`).join('')}</div>` : ''}</div>
      <button type="button" class="ib sm3" data-a="prDayMenu" data-v="${d}" aria-label="אפשרויות">${ic('dots')}</button></div>`;
  }).join('');
  return `${headerBack('התקדמות', 'מדידות', 'prView', 'main', `<button type="button" class="chip" data-a="prCheckin">${ic('plus')}מדידה</button>`)}
  <div class="seg">${[['week', 'השבוע'], ['month', 'החודש'], ['all', 'הכל']].map(([k, t]) => `<button type="button" class="${f === k ? 'on' : ''}" data-a="prFilter" data-v="${k}">${t}</button>`).join('')}</div>
  <div class="card" style="padding:4px 14px">${rows || `<div class="lbl" style="padding:12px 0">${f === 'week' ? 'השבוע עוד לא נמדדת.' : 'אין מדידות בתקופה הזאת.'}</div>`}</div>
  <div class="lbl">כל שורה היא יום אחד: המשקל וההיקפים של אותו יום. המספר הקטן הוא השינוי מהפעם הקודמת.</div>
  <div class="card"><div class="t">ההיקפים שלי</div>
    ${S.mkeys.map(k => { const on = S.mshow.includes(k); return `<div class="it"><div class="tx"><b>${esc(k)}</b></div><span style="display:flex;gap:6px;align-items:center"><button type="button" class="chip sm4${on ? ' on' : ''}" data-a="prShow" data-v="${esc(k)}">${on ? 'בגרף' : 'להראות בגרף'}</button><button type="button" class="ib sm3" data-a="prDelKey" data-v="${esc(k)}" aria-label="הסר את ההיקף">${ic('trash')}</button></span></div>`; }).join('')}
    <div class="inp" style="margin-top:8px"><input id="prNewKey" placeholder="להוסיף היקף: כתפיים, צוואר…" style="flex:1;background:none;border:0;color:inherit;font:16px Heebo,sans-serif;min-height:36px"><button type="button" class="chip on" data-a="prAddKey">הוסף</button></div></div>`;
}

/* ⋯ on a date: delete that day's weigh-in, or its measurements */
function dayMenuSheet() {
  const d = P.menuDay, w = S.weights.some(x => x.d === d), m = S.mkeys.some(k => (S.measures[k] || []).some(x => x.d === d));
  return {
    title: 'מדידות של ' + short(d),
    body: `<div class="fm-list">${w ? `<button type="button" class="del" data-a="prDelW" data-v="${d}">${ic('trash')}<span>מחק את השקילה</span></button>` : ''}
      ${m ? `<button type="button" class="del" data-a="prDelM" data-v="${d}">${ic('trash')}<span>מחק את ההיקפים של היום הזה</span></button>` : ''}</div>`
  };
}

/* ---------- photos ---------- */
const photoInput = `<label class="chip on" style="cursor:pointer">${ic('cam')}הוסף<input type="file" accept="image/*" id="prFile" hidden></label>`;

function photosView() {
  if (!session.photos) { getPhotos().then(render); return `${headerBack('התקדמות', 'תמונות', 'prView', 'main')}<div class="lbl">טוען…</div>`; }
  const L = session.photos.filter(p => p.type === P.ptype).sort((a, b) => b.d.localeCompare(a.d));
  return `${headerBack('התקדמות', 'תמונות', 'prView', 'main', photoInput)}
  <div class="seg">${PTYPES.map(t => `<button type="button" class="${P.ptype === t ? 'on' : ''}" data-a="prType" data-v="${t}">${t}</button>`).join('')}</div>
  ${L.length ? `<div class="gal">${L.map(thumb).join('')}</div>${L.length > 1 ? '<button class="btn v" type="button" data-a="prView" data-v="compare">השווה בין תמונות</button>' : ''}` : `<div class="soon">עוד אין תמונות ${esc(P.ptype)}. מצלמים באותה תאורה ובאותה עמידה, פעם בשבוע.</div>`}`;
}

/* the newest photo of the type against the one taken about a week / two weeks / a month earlier */
function compareView() {
  if (!session.photos) { getPhotos().then(render); return `${headerBack('תמונות', 'השוואה', 'prView', 'photos')}<div class="lbl">טוען…</div>`; }
  const L = session.photos.filter(p => p.type === P.ptype).sort((a, b) => a.d.localeCompare(b.d));
  const back = { week: 7, two: 14, month: 30 }[P.cmp];
  const b = L[L.length - 1];
  const a = b && L.filter(p => p !== b).reduce((best, p) => !best || Math.abs(daysBetween(p.d, b.d) - back) < Math.abs(daysBetween(best.d, b.d) - back) ? p : best, null);
  const kg = p => { const v = weightNear(p.d); return v == null ? '—' : v; };
  return `${headerBack('תמונות', 'השוואה', 'prView', 'photos')}
  <div class="seg">${PTYPES.map(t => `<button type="button" class="${P.ptype === t ? 'on' : ''}" data-a="prType" data-v="${t}">${t}</button>`).join('')}</div>
  <div class="seg">${[['week', 'שבוע'], ['two', 'שבועיים'], ['month', 'חודש']].map(([k, t]) => `<button type="button" class="${P.cmp === k ? 'on' : ''}" data-a="prCmp" data-v="${k}">${t}</button>`).join('')}</div>
  ${a && b ? `<div class="cmp">${thumb(a)}${thumb(b)}</div>
  <div class="grid2"><div class="card" style="text-align:center"><div class="lbl">אז</div><b>${N(kg(a))} ק״ג</b></div><div class="card" style="text-align:center"><div class="lbl">עכשיו</div><b>${N(kg(b))} ק״ג</b></div></div>
  <div class="lbl" style="text-align:center">${N(daysBetween(a.d, b.d))} ימים בין התמונות</div>`
  : `<div class="soon">צריך לפחות שתי תמונות ${esc(P.ptype)} כדי להשוות.</div>`}`;
}

function photoSheet() {
  const p = (session.photos || []).find(x => x.id === P.photo);
  if (!p) return { title: 'תמונה', body: '' };
  const kg = weightNear(p.d);
  return {
    title: `${esc(p.type)} · ${N(short(p.d))}`,
    body: `<img src="${p.data}" alt="תמונת התקדמות" style="width:100%;border-radius:18px">${kg != null ? `<div class="lbl" style="text-align:center">משקל באותו שבוע: ${N(kg)} ק״ג</div>` : ''}`,
    foot: `<button type="button" class="btn" data-a="prDelPhoto" data-v="${p.id}">${ic('trash')} מחק את התמונה</button>`
  };
}

/* ---------- weigh-in and weekly check-in ---------- */
const lastKg = () => { const w = sortedWeights(); return w.length ? w[w.length - 1].kg : 70; };
const lastCm = k => { const L = S.measures[k] || []; return L.length ? L[L.length - 1].cm : null; };

function weighSheet() {
  return {
    title: 'שקילה',
    body: `<div class="lbl">הכי מדויק: בבוקר, אחרי שירותים, לפני שאוכלים.</div>
    <div class="it" style="border:0"><div class="tx"><b>משקל</b><small>ק״ג</small></div>${stepper(P.kg.toFixed(1), 'prKg', 0.1)}</div>
    <label class="fl"><span class="lbl">תאריך</span><input id="prDate" type="date" value="${P.date}" max="${isoToday()}"></label>`,
    foot: `<button class="btn v" type="button" data-a="prSaveWeigh">שמור</button>`
  };
}

/* the weekly check-in goes step by step: weight → measurements → photos → summary */
const STEPS = ['משקל', 'היקפים', 'תמונות', 'סיכום'];
const dots = step => `<div style="display:flex;gap:6px;justify-content:center">${STEPS.map((t, i) => `<span style="flex:1;max-width:70px;text-align:center;font-size:12px;color:${i <= step ? 'var(--ink)' : 'var(--mute)'}"><i style="display:block;height:4px;border-radius:4px;margin-bottom:4px;background:${i <= step ? 'var(--vi)' : 'var(--line)'}"></i>${t}</span>`).join('')}</div>`;

export function openCheckin() {
  P.kg = lastKg(); P.cm = Object.fromEntries(S.mkeys.map(k => [k, lastCm(k)])); P.newPhotos = []; P.step = 0;
  session.sheet = checkinSheet; render();
}

function checkinSheet() {
  const st = P.step, back = st > 0 ? ['prStep', st - 1] : null;
  if (st === 0) return {
    back, title: 'צ׳ק־אין שבועי',
    body: `${dots(0)}<div class="lbl" style="text-align:center">משקל הבוקר. הכי מדויק אחרי שירותים, לפני שאוכלים.</div>
    <div style="display:flex;justify-content:center;margin:10px 0">${stepper(P.kg.toFixed(1), 'prKg', 0.1)}</div><div class="lbl" style="text-align:center">ק״ג</div>`,
    foot: `<button class="btn v" type="button" data-a="prStep" data-v="1">הבא: היקפים</button>`
  };
  if (st === 1) return {
    back, title: 'צ׳ק־אין שבועי',
    body: `${dots(1)}<div class="lbl">מודדים באותה נקודה כל שבוע. היקף שלא מדדת אפשר להשאיר ריק.</div>
    ${S.mkeys.map(k => `<div class="it"><div class="tx"><b>היקף ${esc(k)}</b><small>ס״מ${lastCm(k) ? ` · בפעם הקודמת ${N(lastCm(k))}` : ' · פעם ראשונה'}</small></div><div class="cmstep"><button type="button" data-a="prCmStep" data-v="${esc(k)}|-1" aria-label="פחות">−</button><input class="tin" data-cm="${esc(k)}" type="number" inputmode="decimal" step="0.5" value="${P.cm[k] ?? ''}" placeholder="—" aria-label="היקף ${esc(k)} בסנטימטרים"><button type="button" data-a="prCmStep" data-v="${esc(k)}|1" aria-label="יותר">+</button></div></div>`).join('')}`,
    foot: `<button class="btn v" type="button" data-a="prStep" data-v="2">הבא: תמונות</button>`
  };
  if (st === 2) return {
    back, title: 'צ׳ק־אין שבועי',
    body: `${dots(2)}<div class="lbl">אותה תאורה, אותה עמידה, כל שבוע. אפשר לדלג.</div>
    <div class="grid3">${PTYPES.map(t => { const p = P.newPhotos.find(x => x.type === t);
      return `<label class="photo" style="cursor:pointer">${p ? `<img src="${p.data}" alt="תמונת ${t}" style="width:100%;height:100%;object-fit:cover">` : `<span class="ph-empty">${ic('cam')}</span>`}<span>${t}</span><input type="file" accept="image/*" data-ptype="${t}" class="prCheckFile" hidden></label>`; }).join('')}</div>`,
    foot: `<button class="btn v" type="button" data-a="prStep" data-v="3">${P.newPhotos.length ? 'הבא: סיכום' : 'דלג לסיכום'}</button>`
  };
  const prevKg = lastKg(), dk = +(P.kg - prevKg).toFixed(1);
  return {
    back, title: 'צ׳ק־אין שבועי',
    body: `${dots(3)}<div class="card" style="background:var(--card2)">
      <div class="it"><div class="tx"><b>משקל</b>${S.weights.length ? `<small>${dk === 0 ? 'כמו בפעם הקודמת' : `${dk > 0 ? 'עלייה' : 'ירידה'} של ${N(Math.abs(dk))}`}</small>` : ''}</div><em>${N(P.kg.toFixed(1))} ק״ג</em></div>
      ${S.mkeys.filter(k => parseFloat(P.cm[k]) > 0).map(k => { const prev = lastCm(k), v = parseFloat(P.cm[k]), d = prev ? +(v - prev).toFixed(1) : null;
        return `<div class="it"><div class="tx"><b>היקף ${esc(k)}</b>${d != null ? `<small>${d === 0 ? 'ללא שינוי' : `${d > 0 ? 'עלייה' : 'ירידה'} של ${N(Math.abs(d))}`}</small>` : ''}</div><em>${N(v)} ס״מ</em></div>`; }).join('')}
      <div class="it"><div class="tx"><b>תמונות</b></div><em>${P.newPhotos.length ? N(P.newPhotos.length) : 'בלי'}</em></div></div>`,
    foot: `<button class="btn v" type="button" data-a="prSaveCheckin">שמור צ׳ק־אין</button>`
  };
}

function saveWeight(d, kg) {
  S.weights = [...S.weights.filter(w => w.d !== d), { d, kg: +kg.toFixed(1) }];
  profileChanged();
}

/* photos are made small in the phone (longest side 900 px) so they load fast and fit in the cloud */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 900 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

/* a photo chosen inside the check-in waits there until the check-in is saved */
document.addEventListener('change', async e => {
  if (!e.target.classList.contains('prCheckFile') || !e.target.files[0]) return;
  try {
    const data = await shrink(e.target.files[0]), type = e.target.dataset.ptype;
    P.newPhotos = [...P.newPhotos.filter(x => x.type !== type), { id: newId(), d: isoToday(), type, data }];
    render();
  } catch (_) { toast('לא הצלחתי לפתוח את התמונה'); }
});

document.addEventListener('change', async e => {
  if (e.target.id !== 'prFile' || !e.target.files[0]) return;
  try {
    const data = await shrink(e.target.files[0]);
    await getPhotos();
    const p = { id: newId(), d: isoToday(), type: P.ptype, data };
    addPhoto(p); toast('התמונה נשמרה');
    render();
  } catch (_) { toast('לא הצלחתי לפתוח את התמונה'); }
});

/* ---------- actions ---------- */
addActions({
  prView: v => { P.view = v; render(); $('#scr').scrollTop = 0; },
  prMetric: v => { P.metric = v; P.mSel = null; P.view = 'metric'; render(); $('#scr').scrollTop = 0; },
  prMSel: v => { P.mSel = +v; render(); },
  prMRange: v => { P.mRange = v; P.mSel = null; render(); },
  prMWeekly: v => { P.mWeekly = v === 'w'; P.mSel = null; render(); },
  prFilter: v => { P.filter = v; render(); },
  prType: v => { P.ptype = v; render(); },
  prCmp: v => { P.cmp = v; render(); },
  prPhoto: v => { P.photo = v; session.sheet = photoSheet; render(); },
  prDelPhoto: v => toast('למחוק את התמונה?', { action: 'prDelPhotoYes', label: 'כן, מחק', value: v }),
  prDelPhotoYes: v => { removePhoto(v); session.sheet = null; render(); toast('נמחקה'); },
  prWeigh: () => { P.kg = lastKg(); P.date = isoToday(); session.sheet = weighSheet; render(); },
  prCheckin: () => openCheckin(),
  prStep: v => { P.step = +v; render(); },
  prKg: v => { P.kg = Math.max(30, Math.min(250, +(P.kg + +v).toFixed(1))); render(); },
  prSaveWeigh: () => {
    const d = $('#prDate')?.value || isoToday();
    saveWeight(d, P.kg); session.sheet = null; render(); toast(`נשמר: ${P.kg.toFixed(1)} ק״ג`);
  },
  prSaveCheckin: () => {
    const d = isoToday();
    S.lastCheckin = d;
    saveWeight(d, P.kg);
    const m = { ...S.measures };
    for (const k of S.mkeys) {
      const v = parseFloat(P.cm[k]);
      if (v > 0) m[k] = [...(m[k] || []).filter(x => x.d !== d), { d, cm: v }].sort((a, b) => a.d.localeCompare(b.d));
    }
    S.measures = m;
    profileChanged();
    P.newPhotos.forEach(addPhoto);
    session.sheet = null; render(); toast('הצ׳ק־אין נשמר');
  },
  prDelW: v => { S.weights = S.weights.filter(w => w.d !== v); profileChanged(); session.sheet = null; render(); toast('נמחקה'); },
  prCmStep: v => {
    const [key, d] = v.split('|'), cur = parseFloat(String(P.cm[key] ?? '').replace(',', '.'));
    const base = isFinite(cur) ? cur + 0.5 * +d : (lastCm(key) || 0);
    P.cm[key] = String(Math.max(0, Math.round(base * 2) / 2));
    const el = document.querySelector(`[data-cm="${CSS.escape(key)}"]`);
    if (el) el.value = P.cm[key]; else render();
  },
  prDayMenu: v => { P.menuDay = v; session.sheet = dayMenuSheet; render(); },
  prDelM: v => toast('למחוק את ההיקפים של ' + short(v) + '?', { action: 'prDelMYes', label: 'מחק', value: v }),
  prDelMYes: v => {
    for (const k in S.measures) S.measures[k] = (S.measures[k] || []).filter(x => x.d !== v);
    profileChanged(); session.sheet = null; render(); toast('נמחק');
  },
  prShow: v => { S.mshow = S.mshow.includes(v) ? S.mshow.filter(k => k !== v) : [...S.mshow, v]; profileChanged(); render(); },
  prDelKey: v => toast(`להסיר את היקף ה${v}? המדידות שלו יימחקו`, { action: 'prDelKeyYes', label: 'כן, הסר', value: v }),
  prDelKeyYes: v => {
    S.mkeys = S.mkeys.filter(k => k !== v); S.mshow = S.mshow.filter(k => k !== v); S.mkeysSet = true;
    const m = { ...S.measures }; delete m[v]; S.measures = m;
    profileChanged(); render(); toast('הוסר');
  },
  prAddKey: () => {
    const n = ($('#prNewKey')?.value || '').trim();
    if (!n) { toast('כתוב שם להיקף'); return; }
    if (S.mkeys.includes(n)) { toast('כבר קיים'); return; }
    S.mkeys = [...S.mkeys, n]; S.mshow = [...S.mshow, n]; S.mkeysSet = true;
    profileChanged(); render(); toast('נוסף. ימולא בצ׳ק־אין הבא');
  }
});

/* the measurement boxes in the check-in */
document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.cm && P.cm) P.cm[e.target.dataset.cm] = e.target.value; });
