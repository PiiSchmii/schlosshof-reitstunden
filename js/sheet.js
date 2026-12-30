// Reitgutschein als A4-Blatt: Hufeisen mit den steigenden Pferden vom Schlosshof, Maße in gutschein/blatt.css
import { LOGO, h, clear, field, fmt, openDialog } from './ui.js';
import { LOGO_PATH, SHOE_PATH } from './logo.js';

// Nur feste Zeichnungen, nie Texte von Nutzern
const draw = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstElementChild; };

const PHOTO = new URL('../assets/steigende-pferde.jpg', import.meta.url).href;
const fDate = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
const date = (d) => fDate.format(new Date(d));
let serial = 0; // mehrere Gutscheine auf einer Seite: eigene Namen für die Zeichnung
const GOLD = '#A98235';
// Innenseite des Hufeisens, etwas unter den Rand gezogen: dort liegt das Foto
const INSIDE = 'M236 66C195 68 160 88 135 116C110 140 97 165 82 190C74 215 73 245 74 275C76 310 84 345 99 380C108 402 117 418 128 436H325C338 414 349 398 358 380C375 345 388 315 396 285C404 255 406 230 405 205C396 180 388 160 378 145C350 95 300 68 236 66Z';

const frame = () => {
  const r = (i, c) => `M${i + c} ${i}H${210 - i - c}A${c} ${c} 0 0 0 ${210 - i} ${i + c}V${296 - i - c}A${c} ${c} 0 0 0 ${210 - i - c} ${296 - i}H${i + c}A${c} ${c} 0 0 0 ${i} ${296 - i - c}V${i + c}A${c} ${c} 0 0 0 ${i + c} ${i}Z`;
  const dots = [[10.5, 10.5], [199.5, 10.5], [10.5, 285.5], [199.5, 285.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${GOLD}"/>`).join('');
  return draw(`<svg class="sheet-frame" viewBox="0 0 210 296" aria-hidden="true"><g fill="none" stroke="${GOLD}"><path d="${r(9, 9)}" stroke-width="1"/><path d="${r(11.5, 9)}" stroke-width=".35"/></g>${dots}</svg>`);
};

// Das Hufeisen aus dem Schlosshof-Logo mit den Hufen unten, statt der Pferdeköpfe das Foto
const shoe = (n = ++serial) => draw(`<svg class="sheet-shoe" viewBox="0 -1 472 529" role="img" aria-label="Schlosshof-Hufeisen mit zwei steigenden Pferden">
  <defs>
    <clipPath id="shoe-in${n}"><path d="${INSIDE}"/></clipPath>
    <path id="shoe-line${n}" d="M58 235A178 183 0 0 1 414 235"/>
  </defs>
  <g clip-path="url(#shoe-in${n})"><image href="${PHOTO}" x="62" y="62" width="348" height="370" preserveAspectRatio="none"/></g>
  <path d="${SHOE_PATH}" fill="#0F4C4C" fill-rule="evenodd"/>
  <text font-size="31" letter-spacing="7" fill="#F3E3BC" text-anchor="middle"><textPath href="#shoe-line${n}" startOffset="50.600%">SCHLOSSHOF</textPath></text>
</svg>`);

const rule = () => draw(`<svg class="sheet-rule" viewBox="0 0 96 15" aria-hidden="true"><path d="M0 7.500H36M60 7.500H96" fill="none" stroke="${GOLD}" stroke-width=".45"/><circle cx="37.500" cy="7.500" r=".8" fill="${GOLD}"/><circle cx="58.500" cy="7.500" r=".8" fill="${GOLD}"/><path transform="translate(41.280 0) scale(.02846)" d="${LOGO_PATH}" fill="${GOLD}" fill-rule="evenodd"/></svg>`);

const line = (cls, text, max) => h('p', { class: `${cls}${String(text).length > max ? ' long' : ''}` }, text);
// Betrag wie auf Papier: alte Beträge durchgestrichen, der Rest steht daneben
const amountLine = ({ old, now }) => {
  const rest = now === null ? '' : `noch ${euro(now)}`;
  return h('p', { class: `sheet-what sheet-rest${[...old.map(euro), rest].join(' ').length > 22 ? ' many' : ''}` }, old.map((n) => [h('s', { 'aria-label': `vorher ${euro(n)}` }, euro(n)), ' ']), rest ? h('strong', null, rest) : null, h('span', null, ' für Reitstunden'));
};

// Stempel mit dem Schlosshof-Logo: kommt drauf, wenn alles eingelöst ist
const stamp = (at) => h('div', { class: 'sheet-stamp' }, h('img', { src: LOGO, alt: '' }), h('strong', null, 'Eingelöst'), at ? h('span', null, date(at)) : null);

// Gültig 3 Jahre, immer bis zum Jahresende (so wie die gesetzliche Frist)
const yearOf = (d) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', year: 'numeric' }).format(new Date(d)));
export const validUntil = (paid) => `31.12.${yearOf(paid) + 3}`;
// Ohne Namen: eine Linie zum Ausfüllen von Hand
const lineOrBlank = (cls, text, max, label) => (text ? line(cls, text, max) : h('p', { class: `${cls} sheet-blank`, 'aria-label': label }));

export function giftSheet({ name, title, giver, occasion, message, paid, done, doneAt, balance = null }) {
  return h('div', { class: 'sheet-wrap' }, h('article', { class: 'sheet' }, frame(),
    h('div', { class: 'sheet-in' }, shoe(),
      h('h2', { class: 'sheet-title' }, 'Reitgutschein'),
      occasion ? line('sheet-occasion', occasion, 24) : null,
      h('p', { class: 'sheet-for' }, 'für'), lineOrBlank('sheet-name', name, 16, 'Name noch offen'), rule(),
      balance ? amountLine(balance) : line('sheet-what', title, 30),
      message ? h('p', { class: 'sheet-wish sheet-message' }, message) : h('p', { class: 'sheet-wish' }, 'Viel Freude auf dem Pferd wünscht dir'), lineOrBlank('sheet-from', giver, 28, 'Von wem noch offen'),
      h('div', { class: 'sheet-foot' }, h('strong', null, 'Pferdepension Schlosshof'),
        h('p', null, paid ? `Gültig bis ${validUntil(paid)} · bezahlt am ${date(paid)}` : 'Noch nicht bezahlt · nach dem Bezahlen 3 Jahre gültig'),
        h('p', null, 'Tübinger Weg 1 · 71088 Holzgerlingen'))),
    done ? stamp(doneAt) : null));
}

// ---------------------------------------------------------------- Texte auf dem Gutschein: Vorlage oder selbst schreiben
const TEXTS = [
  ['Geburtstag', 'Zum Geburtstag', 'Alles Liebe zu deinem besonderen Tag! Möge dein neues Lebensjahr voller Glück sein und dir viele wunderschöne Stunden mit den Pferden schenken.'],
  ['Weihnachten', 'Frohe Weihnachten', 'Unter dem Baum liegt dieses Jahr ein Stück Pferdeglück. Genieß jede Stunde im Sattel und hab ein wunderschönes Fest!'],
  ['Ostern', 'Frohe Ostern', 'Der Osterhase war am Schlosshof und hat dir etwas Besonderes mitgebracht: Zeit mit den Pferden. Hab ganz viel Freude daran!'],
  ['Konfirmation', 'Zur Konfirmation', 'Von Herzen alles Gute zu deiner Konfirmation! Möge dein Weg voller Vertrauen, Mut und schöner Momente sein, auch im Sattel.'],
  ['Kommunion', 'Zur Kommunion', 'Von Herzen alles Gute zu deiner Kommunion! Mögen dich an diesem Tag und auf all deinen Wegen Freude und Geborgenheit begleiten.'],
  ['Dankeschön', 'Ein herzliches Dankeschön', 'Du hast so viel Gutes getan. Jetzt kommt etwas Schönes zu dir zurück: eine kleine Auszeit bei den Pferden.'],
  ['Einfach so', 'Einfach so', 'Weil es dich gibt und weil du Pferde so liebst. Genieß deine Zeit am Schlosshof!'],
];
export function textEditor({ occasion = '', message = '' } = {}, onChange = () => {}) {
  const own = { occasion, message }; // selbst Geschriebenes bleibt erhalten, auch wenn man Vorlagen durchprobiert
  let chosen = null;
  const head = h('input', { autocomplete: 'off', maxlength: 40, value: occasion, placeholder: 'z. B. Zur Konfirmation' });
  const text = h('textarea', { maxlength: 200, rows: 4, placeholder: 'Schreib hier deinen eigenen Text' }); text.value = message;
  const count = h('p', { class: 'small', 'aria-live': 'polite' }); const chips = h('div', { class: 'text-chips', role: 'group', 'aria-label': 'Vorlage auswählen' });
  const changed = () => { count.textContent = `Noch ${200 - text.value.length} Zeichen`; onChange(); };
  const pick = (id, o, m) => { chosen = id; head.value = o; text.value = m; draw(); changed(); };
  const draw = () => clear(chips, TEXTS.map(([id, o, m]) => h('button', { type: 'button', class: 'small', 'aria-pressed': String(chosen === id), onclick: () => pick(id, o, m) }, id)),
    h('button', { type: 'button', class: 'small', 'aria-pressed': String(chosen === 'eigen'), onclick: () => { pick('eigen', own.occasion, own.message); head.focus(); } }, 'Eigener Text'));
  const typed = () => { own.occasion = head.value; own.message = text.value; changed(); };
  head.addEventListener('input', typed); text.addEventListener('input', typed);
  draw(); count.textContent = `Noch ${200 - text.value.length} Zeichen`;
  return {
    el: h('div', { class: 'stack' }, h('strong', null, 'Text auf dem Gutschein (freiwillig)'), h('p', { class: 'small' }, 'Such eine Vorlage aus oder schreib selbst etwas. Du kannst auch jede Vorlage ändern.'), chips,
      field('Überschrift', head), field('Persönlicher Text', text), count),
    get: () => ({ occasion: head.value.trim() || null, message: text.value.trim().split(/\s*\n\s*/).slice(0, 4).join('\n') || null }),
  };
}

// ---------------------------------------------------------------- Gutschein klein in der App (Kunde und Verwaltung)
const euro = (n) => fmt.euro(n).replace(',00', '');
const lessons = (n) => `${n} ${n === 1 ? 'Stunde' : 'Stunden'}`;
export function giftStatus(g) {
  const left = Number(g.left); const over = g.uses.filter((u) => u.over).length;
  if (g.status === 'offen') return ['part', 'Noch nicht bezahlt'];
  if (g.done) return ['yes', `Eingelöst${g.done_at ? ` am ${date(g.done_at)}` : ''}`];
  if (g.refunded) return ['new', 'Rest wurde zurückgezahlt'];
  if (g.kind === 'betrag') return left > 0 ? ['part', left < Number(g.amount) ? `Noch ${euro(left)} von ${euro(g.amount)} übrig` : `${euro(left)} noch frei`] : ['new', 'Für gebuchte Stunden eingeplant'];
  return left > 0 ? ['part', `Noch ${lessons(left)} frei${over ? `, ${over} eingelöst` : ''}`] : ['new', over ? `${over} eingelöst, Rest ist gebucht` : 'Schon gebucht'];
}
// Restbetrag nach jeder Einlösung, in Cent gerechnet
const restAfter = (g) => { let c = Math.round(Number(g.amount) * 100); return g.uses.map((u) => { c -= Math.round(Number(u.amount || 0) * 100); return c / 100; }); };
const useLines = (g) => {
  const rest = g.kind === 'betrag' ? restAfter(g) : [];
  return g.uses.length ? h('ul', { class: 'plain small' }, g.uses.map((u, i) => h('li', null, `${fmt.short(u.at)}: ${u.title}${u.amount ? `, ${euro(u.amount)}` : ''} ${u.over ? 'eingelöst' : 'eingeplant'}${rest[i] > 0 ? `, danach noch ${euro(rest[i])}` : ''}`))) : null;
};
// Was auf dem Gutschein durchgestrichen ist und was noch gilt. Bei vielen Einlösungen: der erste und der letzte alte Betrag
function balanceOf(g) {
  if (g.kind !== 'betrag' || g.status !== 'bezahlt' || (!g.uses.length && !g.refunded)) return null;
  const all = [Number(g.amount), ...restAfter(g)].filter((n) => n > 0);
  const gone = g.done || g.refunded; const now = Number(g.left);
  const old = all.filter((n) => gone || n > now);
  return { old: old.length > 2 ? [old[0], old[old.length - 1]] : old, now: gone ? null : now };
}
const sheetOf = (g) => giftSheet({ name: g.name, title: g.title, giver: g.giver, occasion: g.occasion, message: g.message, paid: g.paid_at, done: g.done, doneAt: g.done_at, balance: balanceOf(g) });

export function giftMini(g, { note = null, big = null, extra = null } = {}) {
  const [cls, text] = giftStatus(g);
  const mini = sheetOf(g); mini.setAttribute('aria-hidden', 'true');
  const giver = g.giver || 'Ohne Absender'; const name = g.name || 'Name noch offen';
  return h('div', { class: 'gift-mini' },
    h('button', { class: 'gift-mini-sheet', type: 'button', 'aria-label': `Gutschein, ${giver} für ${name}, groß ansehen`,
      onclick: () => openDialog({ title: g.name ? `Gutschein für ${g.name}` : 'Gutschein', body: h('div', { class: 'stack' }, sheetOf(g), big), actions: [{ label: 'Schließen', class: 'ghost' }] }) }, mini),
    h('div', { class: 'stack' }, h('strong', null, g.giver && g.name ? `${g.giver} schenkt ${g.name}` : `${name} · ${giver}`), h('p', null, `${g.title}${g.occasion ? ` · ${g.occasion}` : ''}`),
      h('span', { class: `pay-badge ${cls}` }, text), g.paid_at && !g.done && !g.refunded ? h('p', { class: 'small' }, `Gültig bis ${validUntil(g.paid_at)}`) : null, useLines(g), note ? h('p', { class: 'small' }, note) : null, extra));
}
