/* Service worker: precache the app shell, cache map tiles and feed data for offline use. */
const VERSION = 'stp-210320ab79';
const SHELL = VERSION + '-shell';
const TILES = 'stp-tiles';
const DATA = 'stp-data';
const MAX_TILES = 400; // opaque tile responses count heavily against storage quota

const SHELL_FILES = ['./', './index.html', './app.enc', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k.endsWith('-shell') && k !== SHELL).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Same-origin app shell: cache first, refresh in background.
  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(hit => {
        const net = fetch(req).then(res => {
          if (res.ok) caches.open(SHELL).then(c => c.put(req, res.clone()));
          return res;
        }).catch(() => hit || caches.match('./index.html'));
        return hit || net;
      })
    );
    return;
  }

  // Map tiles: cache first so explored terrain works offline.
  if (url.hostname === 'trek.nasa.gov' || url.hostname === 'gibs.earthdata.nasa.gov') {
    e.respondWith(
      caches.open(TILES).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok || res.type === 'opaque') { c.put(req, res.clone()); trimTiles(); }
        return res;
      })))
    );
    return;
  }

  // APOD images and other cross-origin images: stale-while-revalidate.
  if (req.destination === 'image') {
    e.respondWith(
      caches.open(DATA).then(c => c.match(req).then(hit => {
        const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }).catch(() => hit);
        return hit || net;
      }))
    );
  }
  // JSON feeds fall through to the network; the app keeps its own offline copies.
});
