// Service Worker: speichert nur die App-Dateien (Offline-Hülle). Daten aus der Datenbank werden NIE gespeichert.
const VERSION = 'v6';
const SHELL = [
  './', 'index.html', 'styles.css', 'config.js', 'manifest.webmanifest',
  'verwaltung/', 'verwaltung/manifest.webmanifest',
  'js/main.js', 'js/api.js', 'js/ui.js', 'js/family.js', 'js/owner.js', 'js/calendar.js',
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
    }).catch(() => caches.match(e.request).then((r) => r || caches.match(url.pathname.includes('/verwaltung') ? 'verwaltung/' : 'index.html'))),
  );
});

// Push-Benachrichtigungen für Kim (Inhalt ist auf dem Weg verschlüsselt)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Schlosshof', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Schlosshof Reitstunden', {
    body: d.body || '',
    icon: 'assets/verwaltung-icon-192.png',
    badge: 'assets/icon-192.png',
    data: { url: './verwaltung/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL('./verwaltung/', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.includes('/verwaltung/') && 'focus' in c) return c.focus();
    }
    return self.clients.openWindow(target);
  }));
});
