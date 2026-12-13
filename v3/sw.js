/* FitPro 3 offline helper. Its scope is this folder only, so the old app's helper never serves FitPro 3 files.
   App files: newest from the network first; the saved copy only when there is no internet.
   Firebase library files never change for a fixed version, so they are kept. */
const CACHE = 'fitpro3-v2';
const FB = 'https://www.gstatic.com/firebasejs/';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('fitpro3-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.url.startsWith(FB)) {
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  const key = url.origin + url.pathname;
  e.respondWith(caches.open(CACHE).then(async c => {
    try {
      const res = await fetch(req, { cache: 'no-store' });
      if (res.ok) c.put(key, res.clone());
      return res;
    } catch (_) {
      return (await c.match(key)) || Response.error();
    }
  }));
});
