// Kleine UI-Helfer. Daten werden IMMER als Text eingesetzt (nie als HTML) – Schutz vor Code-Einschleusung.

// Logo-Pfad relativ zu dieser Datei – stimmt in der Familien-App (…/) und in der Verwaltung (…/verwaltung/)
export const LOGO = new URL('../assets/logo.png', import.meta.url).href;

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v); // CSP-konform
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'required') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el, ...children) { el.replaceChildren(); append(el, children); return el; }

// ---------- Icons (feste Grafiken, keine Daten) ----------
const ICONS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  shoe: '<path d="M6 20c-1.5-2-3-5-3-9a9 9 0 0 1 18 0c0 4-1.5 7-3 9"/><path d="M6 20h3M15 20h3"/><path d="M8 16c-1-1.5-1.5-3.2-1.5-5a5.5 5.5 0 0 1 11 0c0 1.8-.5 3.5-1.5 5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.5c2.5.2 4.4 1.8 5 4.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/><path d="M12 8c-2-3-6-3-6-.5S10 8 12 8zM12 8c2-3 6-3 6-.5S14 8 12 8z"/>',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name] || '';
  return svg;
}

// ---------- Datum & Zahlen (immer deutsche Zeit) ----------
const TZ = 'Europe/Berlin';
const fDay = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const fShort = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit' });
const fTime = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const fKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fEuro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

export const fmt = {
  day: (d) => fDay.format(new Date(d)),
  short: (d) => fShort.format(new Date(d)),
  time: (d) => fTime.format(new Date(d)),
  dayKey: (d) => fKey.format(new Date(d)),
  when: (d) => `${fShort.format(new Date(d))}, ${fTime.format(new Date(d))} Uhr`,
  range: (a, b) => {
    const sameDay = fKey.format(new Date(a)) === fKey.format(new Date(b));
    return sameDay ? `${fTime.format(new Date(a))}–${fTime.format(new Date(b))} Uhr`
                   : `${fShort.format(new Date(a))} ${fTime.format(new Date(a))} bis ${fShort.format(new Date(b))} ${fTime.format(new Date(b))}`;
  },
  euro: (n) => (n === null || n === undefined ? '' : fEuro.format(Number(n))),
  minutes: (m) => (m >= 120 && m % 60 === 0 ? `${m / 60} Std.` : m >= 60 ? `${Math.floor(m / 60)} Std. ${m % 60 ? (m % 60) + ' Min.' : ''}`.trim() : `${m} Min.`),
  reward: (type, value) => (type === 'discount' ? `${value} % Rabatt` : String(value)),
};

// Endpreis mit Belohnungen. Rabatte werden zusammengezählt (z. B. 5 % + 10 % = 15 %),
// höchstens 100 %. Goodies ändern den Preis nicht. Gerundet auf Cent.
export function priceWithRewards(base, rewards) {
  const list = (rewards || []).filter(Boolean);
  const pct = Math.min(100, list.filter((r) => r.reward_type === 'discount').reduce((s, r) => s + Number(r.reward_value || 0), 0));
  const b = Number(base || 0);
  const final = Math.round(b * (100 - pct)) / 100;
  return { base: b, pct, final, discounted: pct > 0 };
}

// Kurzer Text: "16,20 € statt 18,00 €" bzw. nur der Preis
export function priceLine(base, rewards) {
  const p = priceWithRewards(base, rewards);
  return p.discounted ? `${fmt.euro(p.final)} statt ${fmt.euro(p.base)}` : fmt.euro(p.base);
}

export function relDay(d) {
  const key = fmt.dayKey(d);
  const today = fmt.dayKey(new Date());
  const tomorrow = fmt.dayKey(new Date(Date.now() + 864e5));
  if (key === today) return `Heute, ${fmt.day(d)}`;
  if (key === tomorrow) return `Morgen, ${fmt.day(d)}`;
  return fmt.day(d);
}

export function groupByDay(items, getDate) {
  const groups = new Map();
  for (const it of items) {
    const k = fmt.dayKey(getDate(it));
    if (!groups.has(k)) groups.set(k, { date: getDate(it), items: [] });
    groups.get(k).items.push(it);
  }
  return [...groups.values()];
}

// Wert für <input type="datetime-local"> in lokaler Zeit
export function toLocalInput(d) {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
}
export function fromLocalInput(s) { return s ? new Date(s).toISOString() : null; }

// ---------- Toast ----------
let toastTimer;
export function toast(text) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const t = h('div', { class: 'toast', role: 'status' }, text);
  document.body.appendChild(t);
  toastTimer = setTimeout(() => t.remove(), 3500);
}

// ---------- Dialog ----------
// actions: [{ label, class, onClick: async () => true|false (true = schließen), value }]
export function openDialog({ title, body, actions = [], dismissable = true }) {
  return new Promise((resolve) => {
    const err = h('p', { class: 'error hidden', role: 'alert' });
    const dlg = h('dialog', { 'aria-label': title });
    const buttons = actions.map((a) => h('button', {
      class: a.class || '',
      type: 'button',
      onclick: async (e) => {
        const btn = e.currentTarget;
        err.classList.add('hidden');
        btn.disabled = true;
        try {
          const ok = a.onClick ? await a.onClick() : true;
          if (ok !== false) { dlg.close(); resolve(a.value ?? true); }
        } catch (ex) {
          err.textContent = ex.message;
          err.classList.remove('hidden');
        } finally { btn.disabled = false; }
      },
    }, a.label));
    dlg.appendChild(h('div', { class: 'dlg' }, h('h2', null, title), body || null, err, h('div', { class: 'dlg-actions' }, buttons)));
    dlg.addEventListener('cancel', (e) => { if (!dismissable) e.preventDefault(); else resolve(null); });
    dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 0));
    document.body.appendChild(dlg);
    dlg.showModal();
  });
}

export function confirmDialog(title, text, okLabel, danger = false) {
  return openDialog({
    title,
    body: h('p', null, text),
    actions: [
      { label: 'Abbrechen', class: 'ghost', value: false },
      { label: okLabel, class: danger ? 'danger' : 'primary', value: true },
    ],
  }).then((v) => v === true);
}

// Fehler eines Button-Klicks als Toast zeigen
export async function run(btn, fn, okText) {
  if (btn) btn.disabled = true;
  try {
    const r = await fn();
    if (okText) toast(okText);
    return r;
  } catch (e) {
    toast(e.message);
    return undefined;
  } finally {
    if (btn && btn.isConnected) btn.disabled = false;
  }
}

export function field(labelText, input, hint) {
  return h('label', null, labelText, input, hint ? h('span', { class: 'hint' }, hint) : null);
}

export function empty(text) {
  return h('div', { class: 'empty' }, h('img', { src: LOGO, alt: '' }), h('p', null, text));
}

export const ALLOWED_DISCOUNTS = [
  ...Array.from({ length: 10 }, (_, i) => i + 1),
  15, 20, 25, 30, 35, 40, 45, 50,
  60, 70, 80, 90, 100,
];

// Storno-Chat: Verlauf zwischen Kim und Kunde. meRole = wer gerade schaut, names = Anzeigenamen je Rolle
const CANCEL_KIND = {
  anfrage: () => 'Stornierung angefragt', ablehnung: () => 'Stornierung abgelehnt', neu: () => 'Kim entscheidet noch einmal',
  text: () => null, vorschlag: (m) => `Jemand anderes reitet: ${m.name || 'Name gelöscht'}`, keine: () => 'Keine Alternative gefunden',
  ersatz: (m) => `${m.name || 'Jemand anderes'} übernimmt die Stunde`, bezahlen: () => 'Die Stunde muss bezahlt werden',
  storniert: () => 'Storniert – kostet nichts', kommt: () => 'Kommt doch zur Stunde',
};
export function cancelThread(messages, meRole, names) {
  return h('div', { class: 'thread' }, (messages || []).map((m) => {
    const label = (CANCEL_KIND[m.kind] || (() => null))(m);
    return h('div', { class: m.by === meRole ? 'bubble me' : 'bubble' },
      h('p', { class: 'who' }, `${names[m.by]} · ${fmt.when(m.at)}`),
      label ? h('p', null, h('strong', null, label)) : null,
      m.body ? h('p', { class: 'pre' }, m.body) : null);
  }));
}

// Zahlungsstand einer Karte: nur Anzeige, nicht anklickbar
export function payBadge(c) {
  const price = Number(c.price_euro || 0); const got = Number(c.paid_euro || 0);
  const [cls, text] = c.paid || c.paid_at ? ['yes', 'Bezahlt']
    : got > 0 ? ['part', `Teilbezahlt: ${fmt.euro(got)}, noch ${fmt.euro(price - got)} offen`]
      : ['no', 'Noch nicht bezahlt'];
  return h('span', { class: `pay-badge ${cls}` }, text);
}