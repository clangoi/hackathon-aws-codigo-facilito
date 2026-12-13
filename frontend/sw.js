// Resguardo service worker: lets the page be installed and open without a connection.
// It only stores the page's own files (HTML, JS, icons). It never stores photos, videos,
// or answers from the detection server: those requests are not touched.
const CACHE = 'resguardo-v3';
const SHELL = ['./', 'index.html', 'privacidad.html', 'i18n.js', 'app.js', 'video-tracks.js', 'manifest.webmanifest',
  'assets/logo.webp', 'assets/logo-grande.webp', 'assets/favicon.png', 'assets/icon-192.png', 'assets/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first, so updates show right away; the stored copy is only used offline.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // cache: 'no-cache' asks the server every time: the host lets browsers show a stored copy while
  // it checks for a new one, so right after a deploy the page could mix old and new files.
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(resp => {
        if (resp.ok && SHELL.some(p => url.pathname.endsWith('/' + p.replace('./', '')) || (p === './' && url.pathname.endsWith('/')))) {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
