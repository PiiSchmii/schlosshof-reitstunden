// Mitteilungen aufs Handy ein- und ausschalten (gemeinsam für Kunden-App und Verwaltung)
import { rpc, session } from './api.js';
import { h, run } from './ui.js';

const ROOT = new URL('../', import.meta.url);

function b64urlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Lohnt sich der Hinweis "Mitteilungen einschalten?" auf diesem Gerät?
export const canOfferPush = () => location.protocol === 'https:'
  && ((supported() && Notification.permission === 'default') || (!supported() && isIos() && !standalone()));

// Die Seite kann sich währenddessen neu aufbauen: immer die zuletzt gezeigte Anzeige aktualisieren
let current = null;

// role: 'family' | 'owner'
export function pushControls({ role, token, hint }) {
  const status = h('p', { class: 'small' }, 'Wird geprüft …');
  const onBtn = h('button', { class: 'primary', type: 'button' }, 'Auf diesem Gerät einschalten');
  const offBtn = h('button', { class: 'ghost', type: 'button' }, 'Auf diesem Gerät ausschalten');
  onBtn.hidden = true; offBtn.hidden = true;

  const registration = () => navigator.serviceWorker.getRegistration(ROOT.href);
  const subscription = async () => { const reg = await registration(); return reg ? reg.pushManager.getSubscription() : null; };
  const config = (endpoint) => rpc(`${role}_push_config`, { p_token: token, p_endpoint: endpoint || null });

  const refresh = async () => {
    onBtn.hidden = true; offBtn.hidden = true;
    if (location.protocol !== 'https:') { status.textContent = 'Mitteilungen gehen nur in der veröffentlichten App.'; return; }
    if (!supported()) {
      status.textContent = isIos() && !standalone()
        ? 'Auf dem iPhone oder iPad: Tippe zuerst in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Öffne die App danach vom Home-Bildschirm und schalte die Mitteilungen hier ein.'
        : 'Dieser Browser unterstützt keine Mitteilungen.';
      return;
    }
    if (Notification.permission === 'denied') {
      status.textContent = 'Mitteilungen sind für diese App blockiert. Bitte erlaube sie in den Einstellungen des Handys oder Browsers.';
      return;
    }
    const sub = await subscription();
    if (sub && (await config(sub.endpoint)).active) { status.textContent = '✓ Auf diesem Gerät eingeschaltet.'; offBtn.hidden = false; } else { status.textContent = 'Auf diesem Gerät aus.'; onBtn.hidden = false; }
  };

  onBtn.addEventListener('click', () => run(onBtn, async () => {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Ohne deine Erlaubnis kann die App keine Mitteilungen zeigen.');
    const cfg = await config();
    if (!cfg || !cfg.public_key) throw new Error('Der Mitteilungs-Dienst ist noch nicht bereit.');
    const reg = (await registration()) || await navigator.serviceWorker.register(new URL('sw.js', ROOT).href, { scope: ROOT.pathname });
    await reg.update().catch(() => {});
    // Ohne aktiven Hintergrund-Dienst würde das Warten nie enden: nach 15 Sekunden verständlich abbrechen
    await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => { setTimeout(() => no(new Error('Das hat nicht geklappt. Bitte schließe die App ganz, öffne sie neu und versuche es noch einmal.')), 15000); })]);
    const sub = (await reg.pushManager.getSubscription())
      || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(cfg.public_key) });
    const j = sub.toJSON();
    await rpc(`${role}_save_push_subscription`, { p_token: token, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    await current();
  }, 'Mitteilungen sind eingeschaltet.'));

  offBtn.addEventListener('click', () => run(offBtn, async () => {
    const sub = await subscription();
    if (sub) {
      await rpc(`${role}_remove_push_subscription`, { p_token: token, p_endpoint: sub.endpoint });
      // Beide Apps teilen sich auf Android ein Abo: nur ganz beenden, wenn die andere hier nicht angemeldet ist
      if (!session.get(role === 'owner' ? 'family' : 'owner')) await sub.unsubscribe();
    }
    await current();
  }, 'Mitteilungen auf diesem Gerät ausgeschaltet.'));

  current = refresh;
  refresh().catch(() => { status.textContent = 'Der Status konnte nicht geprüft werden.'; });
  return h('div', { class: 'stack' }, status, h('div', { class: 'row' }, onBtn, offBtn), h('p', { class: 'small' }, hint));
}
