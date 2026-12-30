// Service Worker: speichert nur die App-Dateien (Offline-Hülle). Daten aus der Datenbank werden NIE gespeichert.
const VERSION = 'v24';
const SHELL = [
  './', 'index.html', 'styles.css', 'config.js', 'manifest.webmanifest',
  'verwaltung/', 'verwaltung/manifest.webmanifest', 'gutschein/', 'gutschein/blatt.css', 'gutschein/druck.css', 'js/gift.js', 'js/sheet.js', 'js/logo.js', 'js/vouchers.js',
  'assets/steigende-pferde.jpg', 'assets/pagella-regular.woff', 'assets/pagella-italic.woff',
  'js/main.js', 'js/api.js', 'js/ui.js', 'js/family.js', 'js/owner.js', 'js/customers.js', 'js/calendar.js', 'js/push.js', 'js/ics.js',
  'assets/logo.png', 'assets/koppel.jpg', 'assets/icon-192.png', 'assets/icon-512.png',
  'assets/verwaltung-icon-192.png', 'assets/verwaltung-icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // API-Aufrufe unberührt
  // Erst Netz (immer aktuelle Version), bei fehlender Verbindung die gespeicherte Datei
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match(url.pathname.includes('/verwaltung') ? 'verwaltung/' : url.pathname.includes('/gutschein') ? 'gutschein/' : 'index.html'))),
  );
});

// Mitteilungen (Inhalt ist auf dem Weg verschlüsselt). app: 'kunde' oder 'verwaltung' (ohne Angabe: Verwaltung)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Schlosshof', body: e.data ? e.data.text() : '' }; }
  const kunde = d.app === 'kunde';
  e.waitUntil(self.registration.showNotification(d.title || 'Schlosshof Reitstunden', {
    body: d.body || '',
    icon: kunde ? 'assets/icon-192.png' : 'assets/verwaltung-icon-192.png',
    badge: 'assets/icon-192.png',
    data: { app: kunde ? 'kunde' : 'verwaltung' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const kunde = e.notification.data?.app === 'kunde';
  const target = new URL(kunde ? './' : './verwaltung/', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope) && c.url.includes('/verwaltung') !== kunde && 'focus' in c) return c.focus();
    }
    return self.clients.openWindow(target);
  }));
});
