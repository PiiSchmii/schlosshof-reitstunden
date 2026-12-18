import { startFamily } from './family.js';
import { startOwner } from './owner.js';

// Zwei getrennte, einzeln installierbare Apps:
//   Familien:   …/            (index.html, Bereich „./“)
//   Verwaltung: …/verwaltung/ (eigener Ordner, eigener Bereich, eigenes Symbol)
// Getrennte Ordner sind nötig, damit das Handy beide Apps nebeneinander auf dem Startbildschirm behält.
const ROOT = new URL('../', import.meta.url);
const OWNER_URL = new URL('verwaltung/', ROOT).href;
const isOwnerPage = /\/verwaltung\/(index\.html)?$/.test(location.pathname);

if (!isOwnerPage && location.hash.startsWith('#owner')) {
  location.replace(OWNER_URL); // alter Link …/#owner
} else {
  document.title = isOwnerPage ? 'Schlosshof – Verwaltung' : 'Schlosshof Reitstunden';
  (isOwnerPage ? startOwner : startFamily)(document.getElementById('root'));
  window.addEventListener('hashchange', () => { if (!isOwnerPage && location.hash.startsWith('#owner')) location.replace(OWNER_URL); });
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register(new URL('sw.js', ROOT).href, { scope: ROOT.pathname }).catch(() => {});
}
