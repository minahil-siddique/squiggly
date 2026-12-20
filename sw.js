// Fetch the newest files when online, and use the saved copy when offline.
const CACHE = 'squiggly';

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.location.origin)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(request, response.clone()));
      return response;
    } catch (error) {
      const saved = await cache.match(request, { ignoreSearch: true });
      if (saved) return saved;
      throw error;
    }
  })());
});

// Save the page on the first visit, so it already works offline the second time.
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([
    './', 'index.html', 'style.css', 'manifest.webmanifest',
    'vendor/three.min.js', 'js/engine.js', 'js/drawing.js', 'js/toys.js', 'js/app.js',
    'fonts/cherry-bomb-one.woff2', 'fonts/fredoka.woff2', 'icons/icon-192.png', 'icons/icon-512.png',
  ])));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
