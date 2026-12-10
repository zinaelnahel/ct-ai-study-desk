// Offline support. The build fills in the version and file list. Online visitors always get the newest files;
// the saved copy is used only when the network is not available.
const CACHE = 'ctai-quest-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, {cache: 'reload'})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names.filter(name => name.startsWith('ctai-quest-') && name !== CACHE).map(name => caches.delete(name))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).catch(async error => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(event.request.mode === 'navigate' ? '/' : event.request, {ignoreSearch: true});
    if (saved) return saved;
    throw error;
  }));
});
