/* FitPro 3 offline helper (made by tools/build-sw.py: do not edit sw.js by hand). Its scope is this folder only.
   The whole app is saved on the phone when a version is installed, so it opens at once, with or without internet,
   and the food list works offline. A new version is downloaded in the background as one full set and used from
   the next opening (or right away with "עדכן"). Firebase library files and the font never change, so they are kept too. */
const VERSION = "3.25.3";
const CACHE = 'fitpro3-' + VERSION;
const FILES = ["./", "css/app.css", "data/exercises.json", "data/foods.json", "icons/fitpro-180.png", "icons/fitpro-192.png", "icons/fitpro-512.png", "index.html", "js/cloud.js", "js/config.js", "js/events.js", "js/food.js", "js/gym/figures-lib.js", "js/gym/figures.js", "js/gym/model.js", "js/gym/rest.js", "js/main.js", "js/migrate.js", "js/offline.js", "js/screens/addfood.js", "js/screens/barcode.js", "js/screens/calendar.js", "js/screens/foodmenu.js", "js/screens/home.js", "js/screens/login.js", "js/screens/progress.js", "js/screens/settings.js", "js/screens/welcome.js", "js/screens/workout-active.js", "js/screens/workout.js", "js/server.js", "js/state.js", "js/tour.js", "js/ui.js", "manifest.webmanifest"];
const SDK = 'https://www.gstatic.com/firebasejs/11.0.2/';
const ZX = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';   // the barcode reader
const KEEP = [SDK + 'firebase-app.js', SDK + 'firebase-auth.js', SDK + 'firebase-firestore.js', ZX];
const isKept = u => u.startsWith('https://www.gstatic.com/firebasejs/') || u.startsWith('https://cdn.jsdelivr.net/npm/@zxing/') || u.startsWith('https://fonts.googleapis.com/') || u.startsWith('https://fonts.gstatic.com/');

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  /* the libraries and font: reuse a saved copy from the previous version when there is one */
  for (const u of KEEP) { const old = await caches.match(u); if (old) await c.put(u, old); else { try { await c.add(u); } catch (_) {} } }
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  const keep = await caches.open(CACHE);
  for (const k of await caches.keys()) {
    if (!k.startsWith('fitpro3-') || k === CACHE) continue;
    const old = await caches.open(k);           // carry the font files over before dropping the old set
    for (const r of await old.keys()) if (isKept(r.url) && !(await keep.match(r))) await keep.put(r, await old.match(r));
    await caches.delete(k);
  }
  await self.clients.claim();
})()));

/* the page asks "is everything saved on the phone?" (and to fill in anything missing).
   Answers { have, total }: when have === total the app opens fully without internet. */
async function repair(fill) {
  const c = await caches.open(CACHE);
  let have = 0;
  const all = [...FILES, ...KEEP];
  for (const f of all) {
    let hit = await c.match(f);
    if (!hit && fill) { try { const r = await fetch(new Request(f, { cache: 'reload' })); if (r.ok) { await c.put(f, r.clone()); hit = r; } } catch (_) {} }
    if (hit) have++;
  }
  return { have, total: all.length, version: VERSION };
}
self.addEventListener('message', e => {
  if (!e.data || (e.data.t !== 'repair' && e.data.t !== 'status')) return;
  e.waitUntil(repair(e.data.t === 'repair').then(r => e.source && e.source.postMessage({ t: 'offline', ...r })));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (isKept(req.url)) {                        // never changes: saved copy first
    e.respondWith((async () => {
      const hit = await caches.match(req, { ignoreSearch: false });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') (await caches.open(CACHE)).put(req, res.clone());
      return res;
    })());
    return;
  }
  const scope = new URL(self.registration.scope).pathname;
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scope)) return;
  if (url.searchParams.has('check')) return;    // the "is there a new version" check always asks the internet
  const key = url.pathname === scope || url.pathname === scope + 'index.html' ? './' : url.pathname.slice(scope.length);
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(key) || await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    } catch (_) {
      if (req.mode === 'navigate') { const home = await c.match('./') || await c.match('index.html'); if (home) return home; }
      return Response.error();
    }
  })());
});
