// Reitgutschein als A4-Blatt: Hufeisen mit den steigenden Pferden vom Schlosshof, Maße in gutschein/blatt.css
import { LOGO, h } from './ui.js';

// Nur feste Zeichnungen, nie Texte von Nutzern
const draw = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstElementChild; };

const GOLD = '#A98235';
const SHOE = 'M84 284C48 240 26 196 26 146C26 72 80 24 150 24C220 24 274 72 274 146C274 196 252 240 216 284';

const frame = () => {
  const r = (i, c) => `M${i + c} ${i}H${210 - i - c}A${c} ${c} 0 0 0 ${210 - i} ${i + c}V${296 - i - c}A${c} ${c} 0 0 0 ${210 - i - c} ${296 - i}H${i + c}A${c} ${c} 0 0 0 ${i} ${296 - i - c}V${i + c}A${c} ${c} 0 0 0 ${i + c} ${i}Z`;
  const dots = [[10.5, 10.5], [199.5, 10.5], [10.5, 285.5], [199.5, 285.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${GOLD}"/>`).join('');
  return draw(`<svg class="sheet-frame" viewBox="0 0 210 296" aria-hidden="true"><g fill="none" stroke="${GOLD}"><path d="${r(9, 9)}" stroke-width="1"/><path d="${r(11.5, 9)}" stroke-width=".35"/></g>${dots}</svg>`);
};

const shoe = () => draw(`<svg class="sheet-shoe" viewBox="5 3 290 296" role="img" aria-label="Zwei steigende Pferde am Schlosshof in einem Hufeisen">
  <defs>
    <clipPath id="shoe-in"><path d="${SHOE}Z"/></clipPath>
    <path id="shoe-line" d="M31.5 146C31.5 75 83 29.500 150 29.500C217 29.500 268.500 75 268.500 146"/>
  </defs>
  <g clip-path="url(#shoe-in)"><image href="../assets/steigende-pferde.jpg" x="20" y="20" width="260" height="276" preserveAspectRatio="none"/></g>
  <g fill="none">
    <path d="${SHOE}" stroke="${GOLD}" stroke-width="37"/>
    <path d="${SHOE}" stroke="#fff" stroke-width="34.500"/>
    <path d="${SHOE}" stroke="#0F4C4C" stroke-width="32.500"/>
    <path d="${SHOE}" stroke="#fff" stroke-width="10" pathLength="1000" stroke-dasharray="0 90 14 60 14 60 14 60 14 348 14 60 14 60 14 60 14 90"/>
    <path d="M69.300 296L98.700 272M230.700 296L201.300 272" stroke="${GOLD}" stroke-width="1.500"/>
  </g>
  <text font-size="19" letter-spacing="5" fill="#F3E3BC" text-anchor="middle"><textPath href="#shoe-line" startOffset="50.700%">SCHLOSSHOF</textPath></text>
</svg>`);

const rule = () => draw(`<svg class="sheet-rule" viewBox="0 0 96 9" aria-hidden="true"><g fill="none" stroke="${GOLD}"><path d="M0 4.500H39M57 4.500H96" stroke-width=".45"/><path d="M45.600 8C43.200 5.500 43.300 1.200 48 1.200C52.700 1.200 52.800 5.500 50.400 8" stroke-width="1.500"/></g><circle cx="40.500" cy="4.500" r=".8" fill="${GOLD}"/><circle cx="55.500" cy="4.500" r=".8" fill="${GOLD}"/></svg>`);

const line = (cls, text, max) => h('p', { class: `${cls}${String(text).length > max ? ' long' : ''}` }, text);

export function giftSheet({ name, title, giver, paid }) {
  return h('div', { class: 'sheet-wrap' }, h('article', { class: 'sheet' }, frame(),
    h('div', { class: 'sheet-in' }, shoe(),
      h('h2', { class: 'sheet-title' }, 'Reitgutschein'),
      h('p', { class: 'sheet-for' }, 'für'), line('sheet-name', name, 16), rule(),
      line('sheet-what', title, 30),
      h('p', { class: 'sheet-wish' }, 'Viel Freude auf dem Pferd wünscht dir'), line('sheet-from', giver, 28),
      h('div', { class: 'sheet-foot' }, h('img', { src: LOGO, alt: '' }),
        h('p', null, h('strong', null, 'Pferdepension Schlosshof'), h('br'), `Holzgerlingen, bezahlt am ${paid}`)))));
}
