// Guarda la app en el teléfono para que abra sin internet. Subir el número al cambiar archivos.
const CACHE = 'precios-4';
const FILES = ['./', 'style.css', 'logic.js', 'app.js', 'cloud.js', 'config.js', 'vendor/firebase.js', 'manifest.webmanifest', 'vendor/zxing.js', 'vendor/zxing-wasm.js',
  'fonts/bc600.woff2', 'fonts/bc700.woff2', 'fonts/b500.woff2', 'fonts/b700.woff2', 'icons/icon-192.png', 'icons/icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('precios-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
