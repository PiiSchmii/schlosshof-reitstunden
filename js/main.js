import { startFamily } from './family.js';
import { startOwner } from './owner.js';

// Zwei Zugänge: Familien (Standard) und Owner (#owner)
const roleOf = () => (location.hash.startsWith('#owner') ? 'owner' : 'family');
const role = roleOf();
document.title = role === 'owner' ? 'Schlosshof – Verwaltung' : 'Schlosshof Reitstunden';
(role === 'owner' ? startOwner : startFamily)(document.getElementById('root'));
window.addEventListener('hashchange', () => { if (roleOf() !== role) location.reload(); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
