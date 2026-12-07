// Offline cache for Stability 3D. Bump VERSION on every release; the CI check verifies that
// every shipped module, data file and asset is listed in PRECACHE.

const VERSION = 'stability3d-v0.3.2';

const PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './data/bonjean.json',
  './data/conditions.json',
  './data/downflooding.json',
  './data/frames.json',
  './data/gm-limits.json',
  './data/hydrostatics.json',
  './data/kn.json',
  './data/lightship.json',
  './data/limits.json',
  './data/ship.json',
  './data/tanks.json',
  './src/app/data.js',
  './src/app/labels.js',
  './src/app/main.js',
  './src/app/persist.js',
  './src/app/pwa.js',
  './src/app/store.js',
  './src/edu/notes.js',
  './src/edu/quiz.js',
  './src/edu/scenarios.js',
  './src/edu/sentences.js',
  './src/engine/cargo.js',
  './src/engine/condition.js',
  './src/engine/hydrostatics.js',
  './src/engine/index.js',
  './src/engine/interp.js',
  './src/engine/model.js',
  './src/engine/presets.js',
  './src/engine/sequence.js',
  './src/engine/stability.js',
  './src/engine/strength.js',
  './src/engine/survey.js',
  './src/engine/units.js',
  './src/engine/wave.js',
  './src/engine/weather.js',
  './src/scene/geometry.js',
  './src/scene/scene.js',
  './src/ui/charts.js',
  './src/ui/panel.js',
  './src/ui/plan.js',
  './src/ui/points.js',
  './src/ui/quiz-view.js',
  './src/ui/report.js',
  './src/ui/results.js',
  './src/ui/tools-view.js',
  './vendor/three/three.module.min.js',
  './vendor/three/three.core.min.js',
  './vendor/three/addons/controls/OrbitControls.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('stability3d-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// Cache first for the versioned shell; navigation falls back to the cached index when offline.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(
      (hit) =>
        hit ??
        fetch(req)
          .then((res) => {
            if (res.ok && res.type === 'basic') {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          })
          .catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
    ),
  );
});
