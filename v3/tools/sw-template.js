/* FitPro 3 offline helper (made by tools/build-sw.py: do not edit sw.js by hand). Its scope is this folder only.
   The whole app is saved on the phone when a version is installed, so it opens at once, with or without internet,
   and the food list works offline. A new version is downloaded in the background as one full set and used from
   the next opening (or right away with "עדכן"). Firebase library files and the font never change, so they are kept too. */
const VERSION = '__VERSION__';
const CACHE = 'fitpro3-' + VERSION;
const FILES = __FILES__;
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
    } catch (_) { return Response.error(); }
  })());
});
