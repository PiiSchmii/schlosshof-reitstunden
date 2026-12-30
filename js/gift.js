// Geschenk-Seite: ohne App und ohne Anmeldung, nur mit dem geheimen Link (…/gutschein/#link oder #link.gutschein)
// Der Teil hinter # wird vom Browser nie an den Webserver geschickt.
import { rpc } from './api.js';
import { LOGO, h, clear, fmt, field, run, confirmDialog } from './ui.js';
import { giftSheet, textEditor } from './sheet.js';

const root = document.getElementById('root');
let link = null; let free = false; let giftId = null; let page = null; let picked = null; let giver = '';
const KEY = () => `schlosshof.gift.${link.slice(0, 12)}`;

function readHash() {
  // #frei.link = fertiger Gutschein von Kim, ohne Kundenkonto
  const raw = location.hash.slice(1); free = raw.startsWith('frei.');
  const [l, g] = (free ? raw.slice(5) : raw).split('.');
  link = /^[0-9a-f]{40}$/.test(l || '') ? l : null;
  giftId = /^[0-9a-f-]{36}$/.test(g || '') ? g : (link && localStorage.getItem(KEY())) || null;
  picked = null;
}
function remember(id) {
  giftId = id;
  if (id) localStorage.setItem(KEY(), id); else localStorage.removeItem(KEY());
  history.replaceState(null, '', `#${link}${id ? `.${id}` : ''}`);
}

async function load() {
  if (!link) { renderClosed(); return; }
  try {
    if (free) { page = await rpc('gift_free', { p_link: link }); renderFree(page); return; }
    page = await rpc('gift_page', { p_link: link, p_gift: giftId });
    if (giftId && !page.gift) remember(null);
    render();
  } catch (e) {
    if (e.code === 'GUTSCHEIN_UNGUELTIG') renderClosed();
    else if (!page) clear(root, h('div', { class: 'loading' }, h('div', { class: 'stack' }, h('p', null, e.message), h('button', { type: 'button', onclick: load }, 'Noch einmal versuchen'))));
  }
}

const frame = (...content) => { clear(root, h('div', { class: 'login gift-page' },
  h('div', { class: 'hero', role: 'img', 'aria-label': 'Pferde auf der Koppel am Schlosshof' }),
  h('div', { class: 'panel' },
    h('div', { class: 'brand' }, h('img', { src: LOGO, alt: 'Logo Schlosshof' }), h('div', null, h('h1', null, 'Reitgutschein'), h('p', null, 'Schlosshof Holzgerlingen'))),
    content))); };

function renderClosed() {
  frame(h('article', { class: 'card' }, h('h2', null, 'Dieser Link gilt nicht mehr'),
    h('p', null, 'Bitte frag nach einem neuen Link bei der Person, die ihn dir geschickt hat.')));
}

function render() {
  if (!page.gift) { frame(chooser()); return; }
  ({ offen: renderWaiting, bezahlt: renderVoucher, nicht_da: renderMissing }[page.gift.status])(page.gift);
}

// ---------------------------------------------------------------- 1. Aussuchen
const OWN = { kind: 'betrag', id: null, title: 'Eigener Betrag', info: 'Du bestimmst, wie viel du schenkst' };
let ownAmount = ''; let texts = null;
function chooser() {
  const err = h('p', { class: 'error hidden', role: 'alert' });
  const name = h('input', { autocomplete: 'name', maxlength: 40, value: giver, placeholder: 'z. B. Oma Helga', oninput: () => { giver = name.value; preview(); } });
  const own = h('input', { inputmode: 'decimal', autocomplete: 'off', maxlength: 8, value: ownAmount, placeholder: 'z. B. 30', oninput: () => { ownAmount = own.value; preview(); } });
  const editor = textEditor(texts ? { occasion: texts.occasion || '', message: texts.message || '' } : {}, () => { texts = editor.get(); preview(); });
  const sample = h('div', { class: 'gift-preview' });
  function preview() {
    const n = picked?.kind === 'betrag' ? amountOf() : null;
    clear(sample, giftSheet({ name: page.name, giver: giver.trim(), ...editor.get(), title: !picked ? 'Dein Geschenk' : picked.kind === 'betrag' ? (n ? `${fmt.euro(n).replace(',00', '')} für Reitstunden` : 'Dein Betrag für Reitstunden') : picked.title }));
  }
  const ownBox = field('Wie viel Euro möchtest du schenken?', own, `Von 5 bis 500 €. Der Betrag wird beim Buchen von allein abgezogen. Kostet die Reitstunde mehr, zahlt ${page.name} nur noch den Rest.`);
  const amountOf = () => { const t = ownAmount.replace(/[€\s]/g, '').replace(',', '.'); const n = /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN; return n >= 5 && n <= 500 ? n : null; };
  const give = (method) => async (e) => {
    const btns = [...e.currentTarget.parentNode.querySelectorAll('button')];
    err.classList.add('hidden');
    const fail = (t) => { err.textContent = t; err.classList.remove('hidden'); };
    if (!picked) { fail('Bitte such zuerst ein Geschenk aus.'); return; }
    const price = picked.kind === 'betrag' ? amountOf() : picked.price;
    if (price === null) { fail('Bitte trag einen Betrag von 5 bis 500 Euro ein.'); own.focus(); return; }
    if (giver.trim().length < 2) { fail('Bitte trag deinen Namen ein.'); name.focus(); return; }
    btns.forEach((b) => { b.disabled = true; });
    try {
      const id = await rpc('gift_give', { p_link: link, p_kind: picked.kind, p_item: picked.id, p_giver: giver, p_method: method, p_amount: price, p_occasion: editor.get().occasion, p_message: editor.get().message });
      remember(id); await load(); window.scrollTo(0, 0);
    } catch (ex) { fail(ex.message); btns.forEach((b) => { b.disabled = false; }); if (ex.code === 'BETRAG_GEAENDERT') { picked = null; load(); } }
  };
  const list = h('div', { class: 'stack', role: 'group', 'aria-label': 'Geschenk aussuchen' });
  const draw = () => clear(list, [...page.offers, OWN].map((o) => h('button', { class: 'choice gift-choice', type: 'button', 'aria-pressed': String(!!picked && picked.id === o.id), onclick: () => { picked = o; draw(); preview(); if (o === OWN) own.focus(); } },
    h('span', null, o.title, o.info ? h('span', { class: 'sub' }, o.info) : null), o.price ? h('span', { class: 'price' }, fmt.euro(o.price)) : null)), picked === OWN ? ownBox : null);
  draw(); preview();
  return h('article', { class: 'card' },
    h('h2', null, `Schenke ${page.name} eine Reitstunde`),
    h('p', null, 'Du brauchst keine App und keine Anmeldung.'),
    h('h3', null, 'Was möchtest du schenken?'), list,
    field('Dein Name', name, 'Der Name steht auf dem Gutschein.'),
    editor.el, h('h3', null, 'So sieht dein Gutschein aus'), sample, err,
    h('div', { class: 'stack' },
      page.paypal ? h('button', { class: 'primary block', type: 'button', onclick: give('paypal') }, 'Mit PayPal bezahlen') : null,
      h('button', { class: page.paypal ? 'block' : 'primary block', type: 'button', onclick: give('bar') }, page.paypal ? 'Bar bei Kim bezahlen' : 'Gutschein bestellen und bar bei Kim bezahlen')),
    h('p', { class: 'small' }, 'Kim vom Schlosshof bekommt deinen Namen und deine Auswahl. Mehr wird nicht gespeichert.'));
}

// ---------------------------------------------------------------- 2. Bezahlen
const what = (g) => h('div', { class: 'booked-what' }, h('strong', null, g.title), h('p', null, `für ${page.name}, von ${g.giver}`));
const reload = () => h('button', { class: 'block', type: 'button', onclick: (e) => run(e.currentTarget, load) }, 'Ist der Gutschein schon fertig?');
async function change(e) {
  const btn = e.currentTarget;
  if (!(await confirmDialog('Etwas anderes aussuchen?', 'Deine Auswahl wird gelöscht und du kannst neu anfangen. Mach das nur, wenn du noch nicht bezahlt hast.', 'Neu aussuchen'))) return;
  if (await run(btn, async () => { await rpc('gift_withdraw', { p_link: link, p_gift: giftId }); return true; })) { remember(null); load(); }
}
const changeButton = () => h('button', { class: 'ghost block', type: 'button', onclick: change }, 'Ich möchte etwas ändern');
const paypalLink = (g) => h('a', { class: 'btn-link', href: `https://paypal.me/${encodeURIComponent(page.paypal)}/${Number(g.amount).toFixed(2)}EUR`, target: '_blank', rel: 'noopener noreferrer' }, `${fmt.euro(g.amount)} mit PayPal bezahlen`);

function renderWaiting(g) {
  const pp = g.method === 'paypal' && page.paypal;
  frame(h('article', { class: 'card' },
    h('div', { class: 'greet' }, h('strong', null, 'Was für ein schönes Geschenk!'), h('p', null, 'Jetzt fehlt nur noch die Bezahlung.')),
    what(g),
    pp ? [paypalLink(g), h('p', null, 'Der Betrag steht schon drin. Schreib bei PayPal als Nachricht am besten ', h('strong', null, `„Gutschein ${page.name}“`), ' dazu.')]
      : h('p', { class: 'bring' }, 'Bitte bezahl ', h('strong', null, fmt.euro(g.amount)), ' in bar bei Kim am Schlosshof. Du kannst das Geld auch jemandem mitgeben.'),
    h('p', { class: 'result' }, h('strong', null, 'So geht es weiter: '), 'Sobald Kim das Geld hat, wird dein Geschenk gutgeschrieben. Öffne dann diesen Link noch einmal, hier liegt dein Gutschein zum Ausdrucken.'),
    reload(), changeButton()));
}

function renderMissing(g) {
  frame(h('article', { class: 'card' }, h('h2', null, 'Das Geld ist noch nicht da'),
    what(g), h('p', { class: 'result pay-due' }, `Kim hat ${fmt.euro(g.amount)} noch nicht gefunden. Hast du schon bezahlt? Dann melde dich bitte bei Kim.`),
    h('button', { class: 'primary block', type: 'button', onclick: change }, 'Noch einmal neu aussuchen')));
}

// ---------------------------------------------------------------- 3. Gutschein
function renderVoucher(g) {
  frame(
    giftSheet({ name: page.name, title: g.title, giver: g.giver, occasion: g.occasion, message: g.message, paid: g.paid_at }),
    h('div', { class: 'stack no-print' },
      h('p', { class: 'result' }, h('strong', null, 'Vielen Dank!'), ` Das Geschenk ist schon bei ${page.name} gutgeschrieben${g.lessons ? '' : ' und wird beim Buchen von allein abgezogen'}. Der Gutschein ist nur zum Überreichen, er muss nicht vorgezeigt werden.`),
      h('button', { class: 'primary block', type: 'button', onclick: () => window.print() }, 'Gutschein ausdrucken'),
      h('p', { class: 'small' }, 'Kein Drucker? Mach einfach ein Bildschirmfoto und schick es weiter.'),
      page.open ? h('button', { class: 'block', type: 'button', onclick: () => { remember(null); load(); window.scrollTo(0, 0); } }, 'Noch etwas schenken') : null));
}

// Gutschein, den Kim selbst ausgestellt hat: nur ansehen und ausdrucken
function renderFree(g) {
  frame(
    giftSheet({ name: g.name, title: g.title, giver: g.giver, occasion: g.occasion, message: g.message, paid: g.paid_at }),
    h('div', { class: 'stack no-print' },
      h('p', { class: 'result' }, 'Zum Einlösen einfach bei Kim am Schlosshof melden und einen Termin ausmachen.', g.name && g.giver ? null : ' Was noch fehlt, kannst du nach dem Ausdrucken von Hand auf die Linie schreiben.'),
      h('button', { class: 'primary block', type: 'button', onclick: () => window.print() }, 'Gutschein ausdrucken'),
      h('p', { class: 'small' }, 'Kein Drucker? Mach einfach ein Bildschirmfoto und schick es weiter.')));
}

window.addEventListener('hashchange', () => { readHash(); page = null; load(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && page?.gift?.status === 'offen' && !document.querySelector('dialog[open]')) load(); });
readHash(); load();
