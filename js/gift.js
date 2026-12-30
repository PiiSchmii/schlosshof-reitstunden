// Geschenk-Seite: ohne App und ohne Anmeldung, nur mit dem geheimen Link (…/gutschein/#link oder #link.gutschein)
// Der Teil hinter # wird vom Browser nie an den Webserver geschickt.
import { rpc } from './api.js';
import { LOGO, h, clear, icon, fmt, field, run, confirmDialog } from './ui.js';

const root = document.getElementById('root');
let link = null; let giftId = null; let page = null; let picked = null; let giver = '';
const KEY = () => `schlosshof.gift.${link.slice(0, 12)}`;

function readHash() {
  const [l, g] = location.hash.slice(1).split('.');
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
function chooser() {
  if (!page.offers.length) return h('article', { class: 'card' }, h('h2', null, `Ein Geschenk für ${page.name}`), h('p', null, 'Gerade gibt es keine Gutscheine. Bitte frag Kim direkt.'));
  const err = h('p', { class: 'error hidden', role: 'alert' });
  const name = h('input', { autocomplete: 'name', maxlength: 40, value: giver, placeholder: 'z. B. Oma Helga', oninput: () => { giver = name.value; } });
  const give = (method) => async (e) => {
    const btns = [...e.currentTarget.parentNode.querySelectorAll('button')];
    err.classList.add('hidden');
    const fail = (t) => { err.textContent = t; err.classList.remove('hidden'); };
    if (!picked) { fail('Bitte such zuerst ein Geschenk aus.'); return; }
    if (giver.trim().length < 2) { fail('Bitte trag deinen Namen ein.'); name.focus(); return; }
    btns.forEach((b) => { b.disabled = true; });
    try {
      const id = await rpc('gift_give', { p_link: link, p_kind: picked.kind, p_item: picked.id, p_giver: giver, p_method: method, p_amount: picked.price });
      remember(id); await load(); window.scrollTo(0, 0);
    } catch (ex) { fail(ex.message); btns.forEach((b) => { b.disabled = false; }); if (ex.code === 'BETRAG_GEAENDERT') { picked = null; load(); } }
  };
  const list = h('div', { class: 'stack', role: 'group', 'aria-label': 'Geschenk aussuchen' });
  const draw = () => clear(list, page.offers.map((o) => h('button', { class: 'choice gift-choice', type: 'button', 'aria-pressed': String(picked?.id === o.id), onclick: () => { picked = o; draw(); } },
    h('span', null, o.title, o.info ? h('span', { class: 'sub' }, o.info) : null), h('span', { class: 'price' }, fmt.euro(o.price)))));
  draw();
  return h('article', { class: 'card' },
    h('h2', null, `Schenke ${page.name} eine Reitstunde`),
    h('p', null, 'Du brauchst keine App und keine Anmeldung.'),
    h('h3', null, 'Was möchtest du schenken?'), list,
    field('Dein Name', name, 'Der Name steht auf dem Gutschein.'), err,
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
    h('p', { class: 'result' }, h('strong', null, 'So geht es weiter: '), 'Sobald Kim das Geld hat, wird die Reitstunde gutgeschrieben. Öffne dann diesen Link noch einmal, hier liegt dein Gutschein zum Ausdrucken.'),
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
    h('article', { class: 'voucher' },
      h('div', { class: 'voucher-ribbon' }, icon('gift')),
      h('p', { class: 'voucher-kicker' }, 'Gutschein'),
      h('p', { class: 'voucher-for' }, 'für'), h('p', { class: 'voucher-name' }, page.name),
      h('p', { class: 'voucher-what' }, g.title),
      h('p', null, 'Viel Freude auf dem Pferd wünscht dir'), h('p', { class: 'voucher-from' }, g.giver),
      h('div', { class: 'voucher-foot' }, h('img', { src: LOGO, alt: '' }), h('p', null, h('strong', null, 'Schlosshof Holzgerlingen'), h('br'), `Bezahlt am ${new Date(g.paid_at).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })}`))),
    h('div', { class: 'stack no-print' },
      h('p', { class: 'result' }, h('strong', null, 'Vielen Dank!'), ` Das Geschenk ist schon bei ${page.name} gutgeschrieben. Der Gutschein ist nur zum Überreichen, er muss nicht eingelöst werden.`),
      h('button', { class: 'primary block', type: 'button', onclick: () => window.print() }, 'Gutschein ausdrucken'),
      h('p', { class: 'small' }, 'Kein Drucker? Mach einfach ein Bildschirmfoto und schick es weiter.'),
      page.open ? h('button', { class: 'block', type: 'button', onclick: () => { remember(null); load(); window.scrollTo(0, 0); } }, 'Noch etwas schenken') : null));
}

window.addEventListener('hashchange', () => { readHash(); page = null; load(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && page?.gift?.status === 'offen' && !document.querySelector('dialog[open]')) load(); });
readHash(); load();
