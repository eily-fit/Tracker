/* The food database (data/foods.json): search, free-text splitting, units and calories.
   A logged item keeps a copy of its values, so a later database update never changes past days:
   { id, n: name, u: unit, gu: grams per unit, q: amount, per: [kcal, protein, carbs, fat] per 100 g } */

let DB = null;

const norm = s => String(s || '').replace(/[׳'`]/g, '').replace(/[״"]/g, '').replace(/\s+/g, ' ').trim();

const DRINK = /^(משקה|מיץ|יין|בירה|וודקה|ערק|ויסקי|ליקר|קולה|סודה|מים|חלב(?!ון|ה)|קפה|תה(?=[\s,]|$)|שוקו|לימונדה|נקטר|שייק|סיידר|קפוצינו|אספרסו|לאטה|אייס)/;
const NOT_DRINK = /אבקה|יבש|גרגרים|טחון|מרוכז|ממרח|פודינג|גלידה|קרם|עוגה|עוגיות|מאפה|מוס/;
const isDrink = name => DRINK.test(norm(name)) && !NOT_DRINK.test(name);

export async function loadFoods() {
  if (DB) return DB;
  const d = await (await fetch('data/foods.json')).json();
  const byId = new Map(), basicOf = new Map(), famOf = new Map();
  for (const [id, name, kc, p, c, f, pairs] of d.foods) {
    const units = [];
    for (let i = 0; i < pairs.length; i += 2) {
      const u = d.units[pairs[i]], g = pairs[i + 1];
      if (g > 0 && !units.some(x => x[0] === u)) units.push([u, g]);
    }
    byId.set(id, { id, name, per: [kc, p, c, f], units, drink: isDrink(name) });
  }
  const basics = d.basics.map(([name, aliases, id, unit, grams, cooked, chain]) => {
    const b = { name, aliases: aliases ? aliases.split(',').map(norm).filter(Boolean) : [], id, unit, grams, cooked: !!cooked, chain: !!chain, key: norm(name) };
    basicOf.set(id, b);
    return b;
  });
  for (const [name, def, ids] of d.families) {
    const fam = { name, def, ids };
    for (const id of ids) if (!famOf.has(id)) famOf.set(id, fam);
  }
  const all = [...byId.values()].map(f => ({ f, key: norm(f.name) }));
  DB = { byId, basics, basicOf, famOf, all };
  return DB;
}

export const foodById = id => DB.byId.get(id);
export const nameOf = id => (DB.basicOf.get(id) || {}).name || (DB.byId.get(id) || {}).name || '';

/* units shown for a food: grams (or ml for drinks) first, then its real units with their weight */
/* slices: a food with any slice size gets all three (thin, medium, thick), so the size can always be changed.
   Missing sizes come from the usual ratio in the food list (thin 1 : medium 1.75 : thick 2.5); a plain "פרוסה" counts as medium. */
const SL = ['פרוסה דקה', 'פרוסה בינונית', 'פרוסה עבה'], SLR = [1, 1.75, 2.5];
function withSlices(units) {
  const g = Object.fromEntries(units), plain = g['פרוסה'];
  if (plain == null && !SL.some(u => g[u] != null)) return units;
  const known = SL.map((u, i) => g[u] ?? (i === 1 ? plain : null));
  const ref = known.findIndex(v => v != null), base = known[ref] / SLR[ref];
  const sl = SL.map((u, i) => [u, known[i] ?? Math.round(base * SLR[i])]);
  return [...sl, ...units.filter(([u]) => u !== 'פרוסה' && !SL.includes(u))];
}
/* the size the user chose last time for a food ("my slices are thick") */
let PREF = {};
export const setUnitPrefs = p => { PREF = p || {}; };
export function unitsOf(id) {
  const f = DB.byId.get(id);
  if (!f) return [['גרם', 1]];          // a food estimated by AI: grams only
  let units = withSlices(f.units);
  /* pure oil: a spoon of oil weighs about 13.5 g and a teaspoon about 4.5 g (the list says 10 and 3, which is too little) */
  if (f.per[0] >= 850 && /^שמן/.test(nameOf(id))) units = units.map(([u, g]) => [u, u === 'כף' ? 13.5 : u === 'כפית' ? 4.5 : g]);
  return [[f.drink ? 'מ״ל' : 'גרם', 1], ...units];
}
export const isWeight = u => u === 'גרם' || u === 'מ״ל';

/* ---------- search ---------- */
/* brands written in English in the food list, said in Hebrew ("אוראו" finds OREO) */
const BRAND = { 'אוראו': 'עוגיות OREO', 'אוריאו': 'עוגיות OREO', 'טוויקס': 'TWIX', 'קינדר': 'KINDER', 'לוטוס': 'LOTUS', 'ציריוס': 'CHEERIOS', 'קלוגס': 'KELLOGGS', 'קורני': 'CORNY', 'קוואקר': 'QUAKER', 'אנשור': 'ENSURE', 'טוסו': 'TUSSO', 'גויה': 'JOYA' };
export function search(q, limit = 8) {
  const raw = norm(q).split(' ').filter(Boolean);
  let words = raw.flatMap(w => (BRAND[w] || w).split(' ')).filter((w, i, a) => a.indexOf(w) === i);
  if (words.length !== raw.length && !searchWords(words, 1).length) words = raw.map(w => BRAND[w] ? BRAND[w].split(' ').pop() : w);   // "גלידה אוראו": just the brand
  const r = searchWords(words, limit);
  if (r.length && r[0].rank < 3) return r;
  /* plural: "ביצים" → "ביצ", "פיתות" → "פית"; an everyday name found this way comes first */
  const stem = words.map(w => w.length > 3 ? w.replace(/(ים|ות)$/, '') : w);
  const rs = searchWords(stem, limit);
  return rs.length && rs[0].rank < 3 ? rs : r;
}

const CHAIN = /^(ביפרש|ביפרשׁ|bfresh|b-fresh)$/i;
function searchWords(words, limit) {
  if (!words.length) return [];
  const exact = key => key === words.join(' ') || key.startsWith(words[0] + ' ');
  const has = key => words.every(w => key.includes(w));
  const starts = key => key.startsWith(words[0]);
  const out = [], seen = new Set();
  const push = (id, name, rank) => { if (!seen.has(id)) { seen.add(id); out.push({ id, name, rank }); } };
  /* a chain's drinks (ביפרש) come first only when the chain is named; otherwise after the regular foods ("צבר" is the fruit) */
  const chainAsked = words.some(w => CHAIN.test(w));
  for (const b of DB.basics) {
    const later = b.chain && !chainAsked ? 4.5 : 0;
    if (exact(b.key) && has(b.key)) push(b.id, b.name, 0 + later);
    else if (starts(b.key) && has(b.key)) push(b.id, b.name, 0.5 + later);
    else if (b.aliases.some(a => a.startsWith(words[0]) && has(a))) push(b.id, b.name, 1 + later);
    else if (has(b.key) || b.aliases.some(has)) push(b.id, b.name, 2 + later);
  }
  /* the rest of the database: each word must start a word ("פרג" finds פרגית, not אספרגוס) */
  const atWord = key => words.every(w => key.startsWith(w) || key.includes(' ' + w) || key.includes(',' + w));
  for (const { f, key } of DB.all) {
    if (seen.has(f.id) || !atWord(key)) continue;
    push(f.id, f.name, starts(key) ? 3 : 4);
  }
  return out.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length).slice(0, limit);
}

/* other kinds of the same food, for "החלף סוג" */
export function kindsOf(id) {
  const fam = DB.famOf.get(id);
  return fam ? fam.ids.filter(x => DB.byId.has(x)).map(x => ({ id: x, name: nameOf(x) })) : [];
}

/* ---------- items ---------- */
function portion(id) {
  const b = DB.basicOf.get(id), units = unitsOf(id);
  if (PREF[id] && units.some(x => x[0] === PREF[id])) return { u: PREF[id], q: isWeight(PREF[id]) ? 100 : 1 };
  if (units[1] && units[1][0] === 'פרוסה דקה') return { u: 'פרוסה בינונית', q: 1 };
  if (b) {
    if (isWeight(b.unit) || b.unit === 'גרם') return { u: units[0][0], q: b.grams || 100 };
    if (units.some(x => x[0] === b.unit)) return { u: b.unit, q: 1 };
  }
  return units[1] ? { u: units[1][0], q: 1 } : { u: units[0][0], q: 100 };
}

export function makeItem(id, u, q) {
  const f = DB.byId.get(id), units = unitsOf(id);
  const p = u ? { u, q } : portion(id);
  const unit = units.find(x => x[0] === p.u) || units[0];
  return { id, n: nameOf(id), u: unit[0], gu: unit[1], q: p.q ?? (isWeight(unit[0]) ? 100 : 1), per: f.per.slice() };
}

export const gramsOf = it => it.q * it.gu;
export const kcalOf = it => Math.round(gramsOf(it) * it.per[0] / 100);
export const macroOf = (it, k) => gramsOf(it) * it.per[{ p: 1, c: 2, f: 3 }[k]] / 100;

/* change the amount's unit, keeping about the same weight */
function likeOf(name) {
  const words = foodKey(name).split(' ').filter(w => w.length > 1 && !/\d/.test(w));
  if (!words.length) return null;
  for (const h of search(words.join(' '), 5)) { const nm = norm(nameOf(h.id)); if (words.every(w => nm.includes(w))) return h.id; }
  return null;
}
/* B-FRESH drinks logged before Dec 17 2026 had protein and carbs swapped: take the values from the list again */
export function fixChain(items) {
  let n = 0;
  for (const it of items || []) {
    if (!DB || !(it.id >= 20001 && it.id < 20200)) continue;
    const f = DB.byId.get(it.id);
    if (f && it.per && (it.per[1] !== f.per[1] || it.per[2] !== f.per[2])) { it.per = f.per.slice(); n++; }
  }
  return n;
}
export function unitsFor(it) {
  if (it.id !== 'ai') return unitsOf(it.id);
  if (it.like === undefined) it.like = likeOf(it.n);
  return it.like && DB.byId.has(it.like) ? [['גרם', 1], ...unitsOf(it.like).slice(1)] : [['גרם', 1]];
}
export function setUnit(it, u) {
  const unit = unitsFor(it).find(x => x[0] === u);
  if (!unit) return it;
  const g = gramsOf(it);
  it.u = unit[0]; it.gu = unit[1];
  it.q = isWeight(u) ? Math.max(5, Math.round(g / 5) * 5) : Math.max(0.5, Math.round(g / unit[1] * 2) / 2);
  return it;
}

/* switch to another kind (white rice to brown rice); same unit if it exists, otherwise same weight */
export function setKind(it, id) {
  const units = unitsOf(id), g = gramsOf(it);
  const same = units.find(x => x[0] === it.u);
  const next = makeItem(id, same ? same[0] : units[0][0], same ? it.q : Math.round(g));
  return Object.assign(it, next);
}

/* unit names like "ביצה L" are isolated (\u2068 … \u2069) so the Latin letter doesn't flip the line */
export const isolate = t => '\u2068' + t + '\u2069';
export const labelOf = it => it.old && !isWeight(it.u) ? `${fmtQ(it.q)} ${isolate(it.u)}` : isWeight(it.u)
  ? `${fmtQ(it.q)} ${it.u}`
  : `${it.q === 0.5 ? 'חצי' : fmtQ(it.q)} ${isolate(it.u)} · ${Math.round(gramsOf(it))} ${DB.byId.get(it.id)?.drink ? 'מ״ל' : 'ג׳'}`;
const fmtQ = q => Number.isInteger(q) ? String(q) : String(+q.toFixed(1));

/* a food the AI estimated: its own name and values per 100 grams, in grams */
export const aiItem = x => ({ id: 'ai', ai: true, n: x.n, u: 'גרם', gu: 1, q: Math.max(1, Math.round(x.g)), per: x.per.slice(0, 4), why: x.why || '' });

/* ---------- free text: "200 גרם פרגית, שתי פרוסות לחם וכוס חלב" ---------- */
const NUMW = { 'חצי': .5, 'אחד': 1, 'אחת': 1, 'שני': 2, 'שתי': 2, 'שתיים': 2, 'שניים': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6 };
/* words that are too general ("עוף", "בשר", "דג"): a sensible default, plus a quick choice right under the item.
   The kind chosen last time becomes the default next time. */
const VAGUE = {
  'עוף': [805, 8186, 850, 815, 1053], 'בשר': [609, 610, 624, 1478, 667], 'בשר בקר': [609, 610, 624, 1478],
  'דג': [8260, 1298, 1360], 'גבינה צהובה': [8606, 431, 8609, 472], 'צהובה': [8606, 431, 8609, 472], 'הודו': [944, 982], 'בקר': [609, 610, 624, 1478]
};
const VAGUE_ASK = { 'עוף': 'איזה עוף?', 'בשר': 'איזה בשר?', 'בשר בקר': 'איזה בשר?', 'בקר': 'איזה בשר?', 'דג': 'איזה דג?', 'גבינה צהובה': 'כמה אחוז?', 'צהובה': 'כמה אחוז?', 'הודו': 'איזה הודו?' };
export const vagueAsk = w => VAGUE_ASK[w] || 'איזה סוג?';
export function retype(it, id) {          // the same amount, another kind of food
  const g = gramsOf(it), n = makeItem(id);
  if (isWeight(it.u) || isWeight(n.u)) { n.u = unitsOf(id)[0][0]; n.gu = 1; n.q = Math.max(5, Math.round(g)); }
  return n;
}
const PLURAL = { 'כפות הגשה': 'מנה', 'כף הגשה': 'מנה', 'כפות': 'כף', 'כפיות': 'כפית', 'כוסות': 'כוס', 'פרוסות': 'פרוסה', 'יחידות': 'יחידה', 'גביעים': 'גביע', 'מנות': 'מנה', 'קופסאות': 'קופסה', 'משולשים': 'משולש', 'פחיות': 'פחית', 'בקבוקים': 'בקבוק', 'שקיות': 'שקית', 'פרוסת': 'פרוסה', 'מנת': 'מנה', 'קופסת': 'קופסה', 'יחידת': 'יחידה' };
const UNIT_WORDS = ['כפות הגשה', 'כף הגשה', 'גרם', 'ג', 'מל', 'מ״ל', 'כף', 'כפית', 'כוס', 'פרוסה', 'יחידה', 'גביע', 'מנה', 'קופסה', 'משולש', 'פחית', 'בקבוק', 'שקית', ...Object.keys(PLURAL)];

const TENS = { 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40, 'חמישים': 50, 'שישים': 60, 'שבעים': 70, 'שמונים': 80, 'תשעים': 90 };
const ONES = { 'אחד': 1, 'אחת': 1, 'שתיים': 2, 'שניים': 2, 'שתי': 2, 'שני': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9 };
const BIG = { 'מאה': 100, 'מאתיים': 200, 'שלוש מאות': 300, 'ארבע מאות': 400, 'חמש מאות': 500 };
/* "עשרים ושמונה" → 28, "מאה וחמישים" → 150, "שמונה אחוז" → 8%: said numbers become digits first, so "ו" inside them is not a split */
export function wordsToNumbers(t) {
  let s = ' ' + String(t) + ' ';
  const tens = Object.keys(TENS).join('|'), ones = Object.keys(ONES).sort((a, b) => b.length - a.length).join('|'), big = Object.keys(BIG).sort((a, b) => b.length - a.length).join('|');
  s = s.replace(new RegExp(`(?<=\\s)(${big})\\s+ו(${tens})(?:\\s+ו(${ones}))?(?=\\s|[,.])`, 'g'), (m, b, t2, o) => BIG[b] + TENS[t2] + (o ? ONES[o] : 0));
  s = s.replace(new RegExp(`(?<=\\s)(${big})\\s+ו(${ones})(?=\\s|[,.])`, 'g'), (m, b, o) => BIG[b] + ONES[o]);
  s = s.replace(new RegExp(`(?<=\\s)(${tens})\\s+ו(${ones})(?=\\s|[,.])`, 'g'), (m, t2, o) => TENS[t2] + ONES[o]);
  s = s.replace(new RegExp(`(?<=\\s)(${tens}|${big})(?=\\s|[,.])`, 'g'), m => TENS[m] || BIG[m]);
  s = s.replace(new RegExp(`(?<=\\s)(${ones})\\s+אחוז`, 'g'), (m, o) => ONES[o] + '%');
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*אחוז/g, '$1%');
  return s.trim();
}

/* dictation often comes without commas: "236 גרם עוף 270 גרם אורז 50 גרם תפוח אדמה".
   When one piece holds more than one amount, cut it into one food per amount
   (before each new amount when the amount comes first, after "amount + unit" when the food comes first). "5%" is not an amount. */
const AMT = '\\d+(?:[.,]\\d+)?(?![\\d.,]|\\s*%)';
let RUN_UNITS = null;
function splitRuns(seg) {
  const words = Object.keys(NUMW), lead = new RegExp('^\\s*ו?(?:\\d|(?:' + words.join('|') + ')(?![א-ת]))');
  const amounts = (seg.match(new RegExp(AMT, 'g')) || []).length + (lead.test(seg) && !/^\s*ו?\d/.test(seg) ? 1 : 0);
  if (amounts < 2) return [seg];
  if (lead.test(seg)) return seg.replace(new RegExp('([א-ת׳"\'a-zA-Z%])\\s+(?=' + AMT + ')', 'g'), '$1\u0001').split('\u0001');
  RUN_UNITS = RUN_UNITS || [...UNIT_WORDS].sort((a, b) => b.length - a.length).map(u => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return seg.replace(new RegExp('(' + AMT + '(?:\\s*(?:' + RUN_UNITS + ')(?![א-ת]))?)\\s+(?=[א-ת])(?!(?:' + RUN_UNITS + ')(?![א-ת]))', 'g'), '$1\u0001').split('\u0001');
}

/* foods the AI estimated once are kept in the user's own list, so the next time they come from there, not from the AI */
let MY = {};
/* the user's regular products ("שייק חלבון"): said by their name, they come in as saved (name, amount, unit) */
let FAVS = [];
export const setFavs = f => { FAVS = f || []; };
export const setMyFoods = m => { MY = m || {}; };
const COOK = /\s(מבושל|מבושלת|מבושלים|מבושלות|צלוי|צלויה|אפוי|אפויה|בתנור|על האש|מטוגן|מטוגנת|על הגריל|בגריל|ביתי|ביתית)$/;
export const foodKey = t => norm(wordsToNumbers(String(t || ''))).replace(/\d+(?:[.,]\d+)?%?/g, ' ')
  .replace(new RegExp('(^|\\s)(' + [...UNIT_WORDS].sort((a, b) => b.length - a.length).join('|') + ')(?=\\s|$)', 'g'), ' ')
  .replace(/[()\-,.]/g, ' ').replace(/^\s*ו(?=[א-ת]{2})/, '').replace(/\s+/g, ' ').trim();

export function parse(text) {
  const segs = wordsToNumbers(text).replace(/אכלתי|שתיתי|היום|בערך/g, ' ')
    .split(/,|:|\n|\.\s|\.$|\s+ו[-־]?(?=\d)|\s+ו(?=[א-ת]{2})|\s+עם\s+/)
    .flatMap(splitRuns)
    .map(s => s.replace(/^[\s.!?;:״"'׳-]+|[\s.!?;:״"'׳-]+$/g, '').replace(/^ו(?=\d|שתי|שני|שלוש|ארבע|חמש|חצי|אחד|אחת|כוס|כפ|פרוס|קופס|גביע)/, '').trim())
    .filter(s => /[א-ת\w]{2}/.test(s));      /* a lone "." from dictation is not a food */
  const out = [];
  for (const seg of segs) {
    let s = ' ' + norm(seg) + ' ', q = null, uw = null;
    const m = s.match(/(\d+(?:[.,]\d+)?)(?!\s*%|[.,\d])/);   /* "5%" is fat, not an amount */
    if (m) { q = +m[1].replace(',', '.'); s = s.replace(m[0], ' '); }
    else for (const w in NUMW) if (s.includes(' ' + w + ' ')) { q = NUMW[w]; s = s.replace(' ' + w + ' ', ' '); break; }
    for (const w of UNIT_WORDS) if (s.includes(' ' + w + ' ')) { uw = PLURAL[w] === undefined ? w : PLURAL[w]; s = s.replace(' ' + w + ' ', ' '); break; }
    let sz = null;
    if (uw === 'פרוסה') { const z = s.match(/\s(דקה|דקות|בינונית|בינוניות|עבה|עבות)\s/); if (z) { sz = { דקות: 'דקה', בינוניות: 'בינונית', עבות: 'עבה' }[z[1]] || z[1]; s = s.replace(z[0], ' '); } }
    /* cup / egg size: "ריו L", "שייק גדול" → the unit that ends with that size, when the food has one */
    let cs = null;
    const cz = s.match(/\s(s|m|l|xl|קטן|קטנה|בינוני|בינונית|גדול|גדולה)\s/i);
    if (cz) { cs = { קטן: 'S', קטנה: 'S', בינוני: 'M', בינונית: 'M', גדול: 'L', גדולה: 'L' }[cz[1]] || cz[1].toUpperCase(); if (/^[a-z]+$/i.test(cz[1])) s = s.replace(cz[0], ' '); }
    const query = s.replace(/\s(של|גדול|גדולה|קטן|קטנה)\s/g, ' ').trim();
    const vq = query.replace(/^ו(?=[א-ת]{2})/, ''), vq2 = vq.replace(COOK, '');
    const fav = FAVS.find(f => foodKey(f.name) === foodKey(vq));
    if (fav) {
      const it = structuredClone(fav.item);
      if (q != null) {                 // "300 גרם שייק חלבון" = that weight; "2 שייק חלבון" = twice the saved amount
        if (uw && (isWeight(uw) || uw === 'גרם' || uw === 'ג' || uw === 'מל' || uw === 'מ״ל')) { it.u = it.id === 'ai' ? 'גרם' : unitsOf(it.id)[0][0]; it.gu = 1; it.q = q; }
        else it.q = Math.round(it.q * q * 100) / 100;
      }
      it.fav = fav.id; out.push(it); continue;
    }
    const mine = MY[foodKey(vq)];
    if (mine && !VAGUE[vq] && !VAGUE[vq2] && !(search(query, 1)[0] || (/^ו[א-ת]{2}/.test(query) && search(query.slice(1), 1)[0]))) {                          // from the user's own list (the AI's answer from before)
      const g = q != null && (!uw || isWeight(uw) || uw === 'גרם') ? q : Math.round((mine.g || 100) * (q || 1));
      out.push({ id: 'ai', my: true, n: mine.n, u: 'גרם', gu: 1, q: Math.max(1, g), per: mine.per.slice(0, 4) });
      continue;
    }
    const vague = VAGUE[vq] ? vq : VAGUE[vq2] ? vq2 : null;
    const hit = vague ? { id: VAGUE[vague].includes(+PREF['~' + vague]) ? +PREF['~' + vague] : VAGUE[vague][0] }
      : search(query, 1)[0] || (/^ו[א-ת]{2}/.test(query) ? search(query.slice(1), 1)[0] : null);   /* "וקפה" = "קפה" */
    if (!hit) { out.push({ unknown: true, text: seg.trim() }); continue; }
    const units = unitsOf(hit.id);
    let unit = null;
    if (uw === 'ג' || uw === 'גרם' || uw === 'מל' || uw === 'מ״ל') unit = units[0][0];
    else if (uw === 'פרוסה') {        // "פרוסה עבה", "פרוסה דקה", or plain: the size from last time, else medium
      unit = sz ? 'פרוסה ' + sz : (PREF[hit.id] || '').startsWith('פרוסה') ? PREF[hit.id] : 'פרוסה בינונית';
      if (!units.some(x => x[0] === unit)) unit = (units.find(x => x[0].startsWith('פרוסה')) || [null])[0];
    }
    else if (uw) {
      const b = DB.basicOf.get(hit.id);
      unit = (b && b.unit.startsWith(uw) && units.find(x => x[0] === b.unit)) ? b.unit : (units.find(x => x[0].startsWith(uw)) || [null])[0];
    }
    if (cs && !isWeight(unit || 'x') && !(uw && unit && unit.startsWith('פרוסה'))) { const hw = { S: /\s(קטנה|קטן)$/, M: /\s(בינונית|בינוני)$/, L: /\s(גדולה|גדול)$/ }[cs];
      const su = units.find(x => x[0].endsWith(' ' + cs)) || (hw && /[א-ת]/.test(cz[1]) && units.find(x => hw.test(x[0]))); if (su) unit = su[0]; }
    if (!unit && q != null && q >= 20) unit = units[0][0];        // "200 פרגית" means grams
    const it = makeItem(hit.id, unit, unit ? q ?? (isWeight(unit) ? 100 : 1) : undefined);
    if (!unit && q != null) it.q = q;
    if (vague) { it.vw = vague; it.opts = VAGUE[vague].filter(x => DB.byId.has(x)); }
    out.push(it);
  }
  return out;
}
