/* Offline support. The network always wins, so a new deploy shows up at once;
   the cache only answers when there is no connection. */
const CACHE = 'crateyard-1';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/viz.js', 'js/runner.js', 'js/games.js', 'js/app.js', 'js/harbor.js', 'vendor/three.min.js',
  'data/lessons.json', 'data/practice.json', 'data/reference.json', 'data/games.json', 'data/cookbook.json', 'data/libraries.json',
  'vendor/fonts/big-shoulders-800.woff2', 'vendor/fonts/barlow-400.woff2', 'vendor/fonts/barlow-600.woff2', 'vendor/fonts/fira-code-400.woff2',
  'icons/icon.svg'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('crateyard-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()));
      return r;
    } catch (err) {
      return (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' && await c.match('index.html')) || Response.error();
    }
  })());
});
