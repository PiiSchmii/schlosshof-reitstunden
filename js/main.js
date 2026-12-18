import { startFamily } from './family.js';
import { startOwner } from './owner.js';

// Zwei Zugänge: Familien (index.html) und Verwaltung (verwaltung.html, eigene installierbare App).
// Alter Link …/#owner leitet auf die Verwaltungs-Seite um.
const isOwnerPage = /verwaltung\.html$/.test(location.pathname);
if (!isOwnerPage && location.hash.startsWith('#owner')) {
  location.replace('verwaltung.html');
} else {
  document.title = isOwnerPage ? 'Schlosshof – Verwaltung' : 'Schlosshof Reitstunden';
  (isOwnerPage ? startOwner : startFamily)(document.getElementById('root'));
  window.addEventListener('hashchange', () => { if (!isOwnerPage && location.hash.startsWith('#owner')) location.replace('verwaltung.html'); });
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
