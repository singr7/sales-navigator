// Panacea Bioedge Sales Navigator — service worker: app shell cached, API always live.
const VERSION = 'rsg-v2';
const SHELL = [
  '/', '/css/app.css', '/css/fonts.css', '/fonts/manrope.woff2', '/fonts/instrument-serif.woff2', '/fonts/instrument-serif-italic.woff2', '/js/app.js', '/js/core.js', '/js/charts.js', '/js/forms.js',
  '/js/views/home.js', '/js/views/plan.js', '/js/views/checkin.js', '/js/views/leads.js', '/js/views/followups.js',
  '/js/views/demos.js', '/js/views/visits.js', '/js/views/outreach.js', '/js/views/partners.js', '/js/views/expenses.js',
  '/js/views/insights.js', '/js/views/settings.js', '/js/views/auth.js',
  '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return; // never cache data
  if (url.origin !== location.origin) return;
  // network-first for our files (always fresh when online), cache fallback offline
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request.mode === 'navigate' ? '/' : e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request).then((r) => r || caches.match('/')))
  );
});
