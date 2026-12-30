// Offline support for the Overtime app: network first (so updates arrive), cached copy when offline.
const CACHE = 'overtime-v91';
const SHELL = [
  './', 'index.html', 'app.js', 'hospital.js', 'usage.js', 'contact.js', 'screen.js', 'grampians.js', 'rmh.js', 'austin.js', 'overtime.css', 'manifest.webmanifest',
  'form/unrostered-overtime-claim.pdf', 'form/grampians-claim.pdf', 'form/rmh-claim.pdf', 'form/austin-overtime.pdf', 'form/austin-oncall.pdf',
  'icons/vic-claims-180.png', 'icons/vic-claims-192.png', 'icons/vic-claims-512.png',
  '../styles.css', '../vendor/pdf-lib.min.js', '../vendor/qrcode.js',
  'oncall/', '../app.js', '../vendor/jspdf.umd.min.js', '../vendor/jspdf.plugin.autotable.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('overtime-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    // GitHub lets phones reuse files for 10 minutes: always ask whether there's a newer one.
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
