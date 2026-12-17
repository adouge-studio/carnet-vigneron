// Service worker : l'application fonctionne sans réseau (dans les vignes !)
// Les données de l'utilisateur ne passent jamais par ici : elles restent dans le stockage du téléphone.
const CACHE = 'carnet-vigneron-v16';
const FILES = ['./', './index.html', './mesure.js', './manifest.webmanifest', './icon.svg',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];
// Photos aériennes déjà regardées : gardées pour pouvoir mesurer sans réseau (environ 15 Mo au plus)
const PHOTOS = 'cv-photos', PHOTOS_MAX = 600;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== PHOTOS).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

let ajouts = 0;
async function photo(request) {
  const c = await caches.open(PHOTOS), deja = await c.match(request);
  if (deja) return deja;
  const res = await fetch(request);
  if (res.ok) {
    await c.put(request, res.clone()).catch(() => {});       // téléphone plein : la photo s'affiche quand même
    if (++ajouts % 40 === 0) {                                // de temps en temps, on retire les plus anciennes
      const cles = await c.keys();
      await Promise.all(cles.slice(0, Math.max(0, cles.length - PHOTOS_MAX)).map(k => c.delete(k)));
    }
  }
  return res;
}

// Réseau d'abord (pour recevoir les mises à jour), sinon la copie enregistrée sur le téléphone
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname === 'data.geopf.fr' && url.pathname === '/wmts') return e.respondWith(photo(e.request));
  if (url.origin !== location.origin) return;             // recherche de commune : jamais gardée
  if (url.pathname.endsWith('/version.json')) return;     // toujours demandé au site, jamais gardé en copie
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
