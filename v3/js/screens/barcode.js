/* Barcode: scan a packaged product and add it.
   Where a product is looked for, in order:
     1. the user's own products (S.barcodes): every product scanned once is kept, works offline too;
     2. Open Food Facts, a free world product list (many Israeli products), asked straight from the app: no AI, no cost;
     3. not found: the values per 100 g are typed once from the package, or read by the AI from a photo of the
        nutrition table (one AI request, only the first time). Then it is kept for next time.
   Reading the barcode: the phone's own reader when it has one (Android Chrome), else the ZXing library (iPhone);
   a photo of the barcode, or typing the number, always works. */
import { S, update } from '../state.js';
import { serverOn, call, shrinkPhoto } from '../server.js';

const ZX = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
let zxing = null;
function loadZX() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  if (zxing) return zxing;
  zxing = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = ZX; s.async = true;
    s.onload = () => window.ZXing ? ok(window.ZXing) : no(new Error('x'));
    s.onerror = () => { zxing = null; no(new Error('לא הצלחתי לטעון את קורא הברקוד. צריך אינטרנט בפעם הראשונה')); };
    document.head.appendChild(s);
  });
  return zxing;
}
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];
const native = () => 'BarcodeDetector' in window;
const clean = c => String(c || '').replace(/\D/g, '');
export const validCode = c => /^\d{8,14}$/.test(clean(c));

/* ---------- live camera ---------- */
let live = null;   // { stream, stop }
export async function startScan(video, onCode) {
  stopScan();
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
  video.srcObject = stream; video.setAttribute('playsinline', ''); video.muted = true;
  await video.play().catch(() => {});
  let stopped = false, reader = null;
  const watch = setInterval(() => { if (!document.contains(video)) stopScan(); }, 500);   // the screen was closed
  live = { stream, stop: () => { clearInterval(watch); stopped = true; try { reader && reader.reset(); } catch (_) {} stream.getTracks().forEach(t => t.stop()); } };
  const found = c => { if (stopped || !validCode(c)) return false; stopScan(); try { navigator.vibrate && navigator.vibrate(60); } catch (_) {} onCode(clean(c)); return true; };
  if (native()) {
    const det = new window.BarcodeDetector({ formats: FORMATS });
    const tick = async () => {
      if (stopped) return;
      try { const r = await det.detect(video); if (r[0] && found(r[0].rawValue)) return; } catch (_) {}
      setTimeout(tick, 180);
    };
    tick();
    return;
  }
  const Z = await loadZX();
  if (stopped) return;
  const hints = new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128]]]);
  reader = new Z.BrowserMultiFormatReader(hints, 250);
  reader.decodeFromStream(stream, video, r => { if (r) found(r.getText()); });
}
export function stopScan() { if (live) { live.stop(); live = null; } }

/* ---------- a photo of the barcode ---------- */
export async function readPhoto(file) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('התמונה לא נפתחה')); i.src = URL.createObjectURL(file); });
  if (native()) {
    try { const r = await new window.BarcodeDetector({ formats: FORMATS }).detect(img); if (r[0] && validCode(r[0].rawValue)) return clean(r[0].rawValue); } catch (_) {}
  }
  const Z = await loadZX();
  const reader = new Z.BrowserMultiFormatReader();
  for (const scale of [1, 0.6, 1.6]) {      // a few sizes: a small or a huge photo can hide the lines
    try {
      const c = document.createElement('canvas'), w = Math.min(2000, img.naturalWidth * scale), h = img.naturalHeight * (w / img.naturalWidth);
      c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
      const r = await reader.decodeFromImageUrl(c.toDataURL('image/jpeg', .92));
      if (r && validCode(r.getText())) return clean(r.getText());
    } catch (_) {}
  }
  throw new Error('לא מצאתי ברקוד בתמונה. נסה מקרוב יותר, או הקלד את המספר');
}

/* ---------- finding the product ---------- */
const num = v => { const n = Number(v); return isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null; };
export async function findProduct(code) {
  code = clean(code);
  const mine = (S.barcodes || {})[code];
  if (mine) return { ...mine, code, src: 'mine' };
  if (!navigator.onLine) return null;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_he,generic_name,brands,nutriments,serving_quantity`, { signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json(), p = j && j.product;
    if (!p || j.status === 0) return null;
    const n = p.nutriments || {};
    let kcal = num(n['energy-kcal_100g']);
    if (kcal == null && n['energy_100g'] != null) kcal = num(n['energy_100g'] / 4.184);
    const per = [kcal, num(n.proteins_100g), num(n.carbohydrates_100g), num(n.fat_100g)];
    const name = String(p.product_name_he || p.product_name || p.generic_name || '').trim();
    const brand = String(p.brands || '').split(',')[0].trim();
    return { code, src: 'off', n: (name || 'מוצר ' + code) + (brand && !name.includes(brand) ? ' · ' + brand : ''), per, serving: num(p.serving_quantity) || null, complete: per.every(v => v != null) && !!name };
  } catch (_) { return null; }
  finally { clearTimeout(t); }
}

/* keep a product in the user's own list (newest first, at most 500) */
export function keepProduct(p) {
  const all = { ...(S.barcodes || {}) };
  delete all[p.code];
  const keep = { [p.code]: { n: p.n, per: p.per.map(v => +v || 0), serving: p.serving || null } };
  const rest = Object.entries(all).slice(0, 499);
  update({ barcodes: Object.assign(keep, Object.fromEntries(rest)) });
}

/* the item that goes into the meal list */
export const productItem = p => ({ id: 'ai', my: true, bc: p.code, n: p.n, u: 'גרם', gu: 1, q: Math.round(p.serving || 100), per: p.per.map(v => +v || 0) });

/* the AI reads a photo of the nutrition table (values per 100 g) */
export async function readLabel(file) {
  if (!serverOn()) throw new Error('ה־AI לא מחובר');
  const res = await call('photo', { image: await shrinkPhoto(file), note: 'זו תמונה של טבלת הערכים התזונתיים שעל אריזת מוצר, לא ארוחה. החזר פריט אחד בלבד: שם המוצר אם כתוב, והערכים ל־100 גרם בדיוק כפי שכתובים בטבלה (אם כתוב רק למנה, חשב ל־100 גרם). grams = משקל מנה אם כתוב, אחרת 100.' }, 90000);
  const x = res.items && res.items[0];
  if (!x) throw new Error('ה־AI לא הצליח לקרוא את הטבלה');
  return { n: x.n, per: x.per, serving: x.g && x.g !== 100 ? x.g : null };
}
