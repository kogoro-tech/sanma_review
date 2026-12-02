const CACHE_NAME = 'mahjong-review-v3';
const PRECACHE_PATHS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/db.js',
  './js/image-utils.js',
  './js/cropper.js',
  './js/image-stage.js',
  './js/app.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

function resolveScopedUrl(relPath) {
  return new URL(relPath, self.registration.scope).toString();
}

self.addEventListener('install', (event) => {
  const urls = PRECACHE_PATHS.map(resolveScopedUrl);
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(urls))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const scope = self.registration.scope;
  const url = new URL(request.url);
  if (!url.href.startsWith(scope)) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match(resolveScopedUrl('./index.html'));
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        });
    })
  );
});
