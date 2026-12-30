// Reitgutschein als A4-Blatt: Hufeisen mit den steigenden Pferden vom Schlosshof, Maße in gutschein/blatt.css
import { LOGO, h, fmt, openDialog } from './ui.js';

// Nur feste Zeichnungen, nie Texte von Nutzern
const draw = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstElementChild; };

const PHOTO = new URL('../assets/steigende-pferde.jpg', import.meta.url).href;
const fDate = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
const date = (d) => fDate.format(new Date(d));
let serial = 0; // mehrere Gutscheine auf einer Seite: eigene Namen für die Zeichnung
const GOLD = '#A98235';
const SHOE = 'M84 284C48 240 26 196 26 146C26 72 80 24 150 24C220 24 274 72 274 146C274 196 252 240 216 284';

const frame = () => {
  const r = (i, c) => `M${i + c} ${i}H${210 - i - c}A${c} ${c} 0 0 0 ${210 - i} ${i + c}V${296 - i - c}A${c} ${c} 0 0 0 ${210 - i - c} ${296 - i}H${i + c}A${c} ${c} 0 0 0 ${i} ${296 - i - c}V${i + c}A${c} ${c} 0 0 0 ${i + c} ${i}Z`;
  const dots = [[10.5, 10.5], [199.5, 10.5], [10.5, 285.5], [199.5, 285.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${GOLD}"/>`).join('');
  return draw(`<svg class="sheet-frame" viewBox="0 0 210 296" aria-hidden="true"><g fill="none" stroke="${GOLD}"><path d="${r(9, 9)}" stroke-width="1"/><path d="${r(11.5, 9)}" stroke-width=".35"/></g>${dots}</svg>`);
};

const shoe = (n = ++serial) => draw(`<svg class="sheet-shoe" viewBox="5 3 290 296" role="img" aria-label="Zwei steigende Pferde am Schlosshof in einem Hufeisen">
  <defs>
    <clipPath id="shoe-in${n}"><path d="${SHOE}Z"/></clipPath>
    <path id="shoe-line${n}" d="M31.5 146C31.5 75 83 29.500 150 29.500C217 29.500 268.500 75 268.500 146"/>
  </defs>
  <g clip-path="url(#shoe-in${n})"><image href="${PHOTO}" x="20" y="20" width="260" height="276" preserveAspectRatio="none"/></g>
  <g fill="none">
    <path d="${SHOE}" stroke="${GOLD}" stroke-width="37"/>
    <path d="${SHOE}" stroke="#fff" stroke-width="34.500"/>
    <path d="${SHOE}" stroke="#0F4C4C" stroke-width="32.500"/>
    <path d="${SHOE}" stroke="#fff" stroke-width="10" pathLength="1000" stroke-dasharray="0 90 14 60 14 60 14 60 14 348 14 60 14 60 14 60 14 90"/>
    <path d="M69.300 296L98.700 272M230.700 296L201.300 272" stroke="${GOLD}" stroke-width="1.500"/>
  </g>
  <text font-size="19" letter-spacing="5" fill="#F3E3BC" text-anchor="middle"><textPath href="#shoe-line${n}" startOffset="50.700%">SCHLOSSHOF</textPath></text>
</svg>`);

const rule = () => draw(`<svg class="sheet-rule" viewBox="0 0 96 9" aria-hidden="true"><g fill="none" stroke="${GOLD}"><path d="M0 4.500H39M57 4.500H96" stroke-width=".45"/><path d="M45.600 8C43.200 5.500 43.300 1.200 48 1.200C52.700 1.200 52.800 5.500 50.400 8" stroke-width="1.500"/></g><circle cx="40.500" cy="4.500" r=".8" fill="${GOLD}"/><circle cx="55.500" cy="4.500" r=".8" fill="${GOLD}"/></svg>`);

const line = (cls, text, max) => h('p', { class: `${cls}${String(text).length > max ? ' long' : ''}` }, text);
// Betrag wie auf Papier: alte Beträge durchgestrichen, der Rest steht daneben
const amountLine = ({ old, now }) => {
  const rest = now === null ? '' : `noch ${euro(now)}`;
  return h('p', { class: `sheet-what sheet-rest${[...old.map(euro), rest].join(' ').length > 22 ? ' many' : ''}` }, old.map((n) => [h('s', { 'aria-label': `vorher ${euro(n)}` }, euro(n)), ' ']), rest ? h('strong', null, rest) : null, h('span', null, ' für Reitstunden'));
};

// Stempel mit dem Schlosshof-Logo: kommt drauf, wenn alles eingelöst ist
const stamp = (at) => h('div', { class: 'sheet-stamp' }, h('img', { src: LOGO, alt: '' }), h('strong', null, 'Eingelöst'), at ? h('span', null, date(at)) : null);

export function giftSheet({ name, title, giver, occasion, paid, done, doneAt, balance = null }) {
  return h('div', { class: 'sheet-wrap' }, h('article', { class: `sheet${occasion ? ' with-occasion' : ''}${balance ? ' with-rest' : ''}` }, frame(),
    h('div', { class: 'sheet-in' }, shoe(),
      h('h2', { class: 'sheet-title' }, 'Reitgutschein'),
      occasion ? line('sheet-occasion', occasion, 24) : null,
      h('p', { class: 'sheet-for' }, 'für'), line('sheet-name', name, 16), rule(),
      balance ? amountLine(balance) : line('sheet-what', title, 30),
      h('p', { class: 'sheet-wish' }, 'Viel Freude auf dem Pferd wünscht dir'), line('sheet-from', giver, 28),
      h('div', { class: 'sheet-foot' }, h('img', { src: LOGO, alt: '' }),
        h('p', null, h('strong', null, 'Pferdepension Schlosshof'), h('br'), paid ? `Holzgerlingen, bezahlt am ${date(paid)}` : 'Holzgerlingen, noch nicht bezahlt'))),
    done ? stamp(doneAt) : null));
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
const sheetOf = (g) => giftSheet({ name: g.name, title: g.title, giver: g.giver, occasion: g.occasion, paid: g.paid_at, done: g.done, doneAt: g.done_at, balance: balanceOf(g) });

export function giftMini(g, { note = null, big = null, extra = null } = {}) {
  const [cls, text] = giftStatus(g);
  const mini = sheetOf(g); mini.setAttribute('aria-hidden', 'true');
  return h('div', { class: 'gift-mini' },
    h('button', { class: 'gift-mini-sheet', type: 'button', 'aria-label': `Gutschein von ${g.giver} für ${g.name} groß ansehen`,
      onclick: () => openDialog({ title: `Gutschein für ${g.name}`, body: h('div', { class: 'stack' }, sheetOf(g), big), actions: [{ label: 'Schließen', class: 'ghost' }] }) }, mini),
    h('div', { class: 'stack' }, h('strong', null, `${g.giver} schenkt ${g.name}`), h('p', null, `${g.title}${g.occasion ? ` · ${g.occasion}` : ''}`),
      h('span', { class: `pay-badge ${cls}` }, text), useLines(g), note ? h('p', { class: 'small' }, note) : null, extra));
}
