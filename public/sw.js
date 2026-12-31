/* Bump VERSION whenever por.wasm or the shell changes: this cache is
 * cache-first, so a stale engine would otherwise be served forever. */
const VERSION = 'pooria-playground-v2';
const SHELL = ['./', './por.wasm', './manifest.webmanifest'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(caches.match(request).then(cached => {
    if (cached) return cached;
    return fetch(request).then(response => {
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        caches.open(VERSION).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(() => {
      // Only navigations may fall back to the cached shell. Serving
      // index.html for a failed por.wasm/module request (the old
      // behaviour) surfaces as a confusing MIME/compile error in the
      // worker; fail that request honestly instead.
      if (request.mode === 'navigate') return caches.match('./');
      return caches.match(request).then(cachedOrNull => cachedOrNull || new Response('offline', { status: 503 }));
    });
  }));
});
