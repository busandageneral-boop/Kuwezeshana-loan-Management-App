/* KUWEZESHANA service worker: opens the app fast and shows an offline page when there is no network.
   Account data (/api/…) is NEVER stored on the device: it always comes fresh from the server. */
const VERSION = 'kw-2.10.0';
const SHELL = ['/', '/staff', '/app', '/offline.html', '/assets/app-page.js?v=2.10.0', '/assets/app-install.js?v=2.10.0', '/manifest.webmanifest',
  '/assets/app.css?v=2.10.0', '/assets/home.css?v=2.10.0', '/assets/theme.js?v=2.10.0', '/assets/common.js?v=2.10.0', '/assets/i18n-staff.js?v=2.10.0', '/assets/home.js?v=2.10.0', '/assets/staff.js?v=2.10.0',
  '/assets/icon.svg', '/assets/icon-192.png', '/assets/fonts/literata-400.woff2', '/assets/fonts/literata-600.woff2', '/assets/fonts/literata-700.woff2'];

const pageKey = (u) => (u.pathname.startsWith('/staff') ? '/staff' : ['/app', '/pakua'].includes(u.pathname) ? '/app' : '/');
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;               // other sites and changes: straight to the network
  if (url.pathname.startsWith('/api/') || url.pathname === '/mcp' || url.pathname.startsWith('/.well-known/')) return; // never cache account data
  if (req.mode === 'navigate') {                                                     // pages: network first, then the saved copy, then offline page
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(pageKey(url), copy)); } return r; })
      .catch(async () => (await caches.match(pageKey(url))) || caches.match('/offline.html')));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') { // files: saved copy at once, refreshed in the background
    e.respondWith(caches.match(req).then((hit) => {
      const fresh = fetch(req).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return r; }).catch(() => hit);
      return hit || fresh;
    }));
  }
});
