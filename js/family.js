// Familien-Ansicht: freie Termine, buchen, stornieren, Reitstundenkarten, Terminwünsche
import { rpc, session, setUnauthorizedHandler } from './api.js';
import {
  LOGO, h, clear, icon, fmt, relDay, groupByDay, toast, openDialog, confirmDialog, run, field, empty,
  toLocalInput, fromLocalInput, priceWithRewards, cancelThread, payBadge,
} from './ui.js';
import { giftMini } from './sheet.js';
import { pushControls, canOfferPush } from './push.js';
import { calendarView, dayList, savedView, saveView, startOfDay, mondayOf, addDays, FREE_LEGEND } from './calendar.js';
import { saveToCalendar } from './ics.js';

let root;
let token = null;
let state = null;
let tab = 'termine';
let loading = false;
let bookedView = 'gebucht'; // gebucht | vergangen
let cardView = 'meine'; // meine | moeglich

const DISMISSED_KEY = 'schlosshof.dismissed';
const dismissed = new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]'));

export function startFamily(el) {
  root = el;
  setUnauthorizedHandler(() => { session.clear('family'); token = null; state = null; renderLogin('Bitte melde dich neu an.'); });
  const s = session.get('family');
  if (s && s.token) { token = s.token; load(); } else renderLogin();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoRefresh(); });
  setInterval(autoRefresh, 60000);
}

function autoRefresh() {
  if (!token || document.hidden || document.querySelector('dialog[open]')) return;
  if (tab === 'wunsch' && document.querySelector('#wish-form')) return; // Eingaben nicht überschreiben
  load();
}

async function load() {
  if (loading) return;
  loading = true;
  try {
    state = await rpc('family_state', { p_token: token });
    render();
    if (!state.pending) { announceReady(); announceCancel(); announceAdded(); announcePriority(); announceFreed(); }
  } catch (e) {
    if (!state && token) clear(root, h('div', { class: 'loading' }, h('p', null, e.message)));
    else if (token) toast(e.message);
  } finally { loading = false; }
}

// ---------------------------------------------------------------- Login
function renderLogin(message) {
  const name = h('input', { id: 'login-name', autocomplete: 'given-name', required: true });
  const code = h('input', { id: 'login-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', required: true, maxlength: 12 });
  const err = h('p', { class: message ? 'error' : 'error hidden', role: 'alert' }, message || '');
  const btn = h('button', { class: 'primary block', type: 'submit' }, 'Anmelden');
  const form = h('form', {
    class: 'card',
    onsubmit: async (e) => {
      e.preventDefault();
      err.classList.add('hidden');
      btn.disabled = true;
      try {
        const res = await rpc('family_login', { p_name: name.value, p_code: code.value });
        token = res.token;
        session.set('family', { token: res.token, name: res.name });
        tab = 'termine';
        clear(root, h('div', { class: 'loading' }, 'Wird geladen …'));
        await load();
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      } finally { btn.disabled = false; }
    },
  },
    h('h2', null, 'Anmelden'),
    field('Vorname oder Nachname', name, 'Ein Vorname aus deinem Konto oder der Nachname, mit dem du dich angemeldet hast.'),
    field('Persönlicher Code', code, 'Den Code hast du bei der Anmeldung bekommen.'),
    err,
    btn,
  );
  loginShell(form, h('div', { class: 'card' },
    h('h2', null, 'Neu hier?'),
    h('p', { class: 'muted' }, 'Melde dich an – für dich selbst, für dein Kind oder für mehrere Personen. Kim schaltet dich dann frei.'),
    h('button', { type: 'button', class: 'block', onclick: () => renderRegister() }, 'Neu anmelden'),
  ));
}

function loginShell(...cards) {
  clear(root, h('div', { class: 'login' },
    h('div', { class: 'hero', role: 'img', 'aria-label': 'Pferde auf der Koppel am Schlosshof' }),
    h('div', { class: 'panel' },
      h('div', { class: 'brand' },
        h('img', { src: LOGO, alt: 'Logo Schlosshof' }),
        h('div', null, h('h1', null, 'Reitstunden'), h('p', null, 'Schlosshof Holzgerlingen')),
      ),
      ...cards,
    ),
  ));
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- Selbst-Anmeldung
function renderRegister() {
  const famName = h('input', { autocomplete: 'family-name', required: true, maxlength: 60 });
  const kids = h('div', { class: 'kids' });
  const note = h('textarea', { maxlength: 300, rows: 3 });
  const err = h('p', { class: 'error hidden', role: 'alert' });
  const btn = h('button', { class: 'primary block', type: 'submit' }, 'Anmeldung absenden');
  const thisYear = new Date().getFullYear();

  const addKid = () => {
    if (kids.children.length >= 6) return;
    const first = h('input', { autocomplete: 'off', required: true, maxlength: 40, 'data-kid': 'name' });
    const year = h('input', {
      type: 'number', inputmode: 'numeric', required: true, min: thisYear - 99, max: thisYear, 'data-kid': 'year',
    });
    const n = kids.children.length + 1;
    const row = h('fieldset', { class: 'kid' },
      h('legend', null, `Person ${n}`),
      field('Vorname', first),
      field('Geburtsjahr', year, 'Daraus berechnen wir das Alter – kein genaues Geburtsdatum nötig.'),
      n > 1 ? h('button', { type: 'button', class: 'ghost small', onclick: () => { row.remove(); renumber(); } }, 'Entfernen') : null,
    );
    kids.append(row);
    addBtn.hidden = kids.children.length >= 6;
  };
  const renumber = () => {
    [...kids.children].forEach((r, i) => { r.querySelector('legend').textContent = `Person ${i + 1}`; });
    addBtn.hidden = kids.children.length >= 6;
  };
  const addBtn = h('button', { type: 'button', class: '', onclick: addKid }, '+ Weitere Person');
  addKid();

  const form = h('form', {
    class: 'card',
    onsubmit: async (e) => {
      e.preventDefault();
      err.classList.add('hidden');
      const riders = [...kids.children].map((r) => ({
        first_name: r.querySelector('[data-kid=name]').value.trim(),
        birth_year: r.querySelector('[data-kid=year]').value.trim(),
      }));
      btn.disabled = true;
      try {
        const res = await rpc('family_register', { p_family_name: famName.value, p_riders: riders, p_note: note.value });
        token = res.token;
        session.set('family', { token: res.token, name: res.name });
        await openDialog({
          title: 'Angemeldet!',
          dismissable: false,
          body: h('div', { class: 'stack' },
            h('p', null, 'Das ist dein persönlicher Code. Bitte notiere ihn – du brauchst ihn, um dich auf einem anderen Handy anzumelden:'),
            h('p', { class: 'code' }, res.code),
            h('p', { class: 'muted' }, 'Zum Anmelden: ein Vorname aus deinem Konto oder dein Nachname + dieser Code.'),
          ),
          actions: [{ label: 'Notiert', value: true, class: 'primary' }],
        });
        await load();
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      } finally { btn.disabled = false; }
    },
  },
    h('h2', null, 'Neu anmelden'),
    h('p', { class: 'muted small' }, 'Egal ob du selbst reitest, dein Kind oder ihr zu mehreren: Trag alle ein, die reiten möchten. Nur für dich selbst? Dann trag nur dich als Person 1 ein.'),
    field('Nachname', famName, 'Bei mehreren Personen z. B. euer gemeinsamer Nachname.'),
    kids,
    addBtn,
    field('Nachricht an Kim (freiwillig)', note, 'Z. B. wer reiten möchte oder wie Kim dich erreicht.'),
    h('p', { class: 'muted small' }, 'Wir speichern nur Nachname, Vornamen und Geburtsjahre – nur für die Reitstunden-Planung. Du kannst Kim jederzeit bitten, alles zu löschen.'),
    err,
    btn,
    h('button', { type: 'button', class: 'ghost block', onclick: () => renderLogin() }, 'Zurück zur Anmeldung'),
  );
  loginShell(form);
}

function renderPending() {
  clear(root, h('div', { class: 'app' },
    h('header', { class: 'topbar' },
      h('img', { src: LOGO, alt: '' }),
      h('div', { class: 'title' }, h('strong', null, 'Schlosshof Reitstunden'), h('span', null, state.family.name)),
    ),
    h('main', null,
      h('div', { class: 'card' },
        h('h2', null, 'Fast geschafft!'),
        h('p', null, 'Deine Anmeldung ist bei Kim angekommen. Sobald sie dich freischaltet, siehst du hier die freien Termine und kannst buchen.'),
        h('p', { class: 'muted' }, 'Angemeldet: ' + state.riders.map((r) => `${r.first_name}${r.age != null ? ` (${r.age})` : ''}`).join(', ')),
        h('button', { type: 'button', class: '', onclick: () => load() }, 'Nachsehen, ob freigeschaltet'),
      ),
      h('div', { class: 'card' }, h('h2', null, 'Mitteilungen aufs Handy'),
        h('p', { class: 'small' }, 'Schalte sie ein, dann erfährst du, sobald Kim dich freischaltet.'), familyPush()),
    ),
  ));
}

// ---------------------------------------------------------------- Rahmen
function render() {
  if (state.pending) { renderPending(); return; }
  const y = window.scrollY;
  const openWish = (state.requests || []).find((r) => r.status === 'offen');
  const wishWaiting = openWish && last(openWish.proposals)?.by === 'owner';

  const tabs = [
    { id: 'termine', label: 'Termine', icon: 'calendar' },
    { id: 'meine', label: 'Gebucht', icon: 'list', count: cases().filter((c) => c.turn === 'kunde' && c.is_future).length },
    { id: 'karte', label: 'Karten', icon: 'shoe' },
    { id: 'wunsch', label: 'Wunsch', icon: 'chat', count: wishWaiting ? 1 : 0 },
    { id: 'konto', label: 'Konto', icon: 'people' },
  ];

  const content = {
    termine: viewSlots, meine: viewBookings, karte: viewCards, wunsch: viewWish, konto: viewAccount,
  }[tab]();

  clear(root, h('div', { class: 'app' },
    h('header', { class: 'topbar' },
      h('img', { src: LOGO, alt: '' }),
      h('div', { class: 'title' }, h('strong', null, 'Schlosshof Reitstunden'), h('span', null, state.family.name)),
    ),
    h('main', null, reminderCard(), viewAnnouncements(), content),
    h('nav', { class: 'tabbar', 'aria-label': 'Bereiche' }, h('div', { class: 'inner' },
      tabs.map((t) => h('button', {
        type: 'button',
        'aria-current': tab === t.id ? 'page' : null,
        onclick: () => { tab = t.id; bookedView = 'gebucht'; render(); window.scrollTo(0, 0); },
      }, icon(t.icon), t.label, t.count ? h('span', { class: 'count', 'aria-label': 'neu' }, String(t.count)) : null)),
    )),
  ));
  window.scrollTo(0, y);
}

// Umschalter mit zwei Möglichkeiten (links/rechts)
function switcher(label, options, current, onPick) {
  return h('div', { class: 'segmented', role: 'group', 'aria-label': label }, options.map(([id, text]) => h('button', {
    type: 'button', 'aria-pressed': String(current === id), onclick: () => { onPick(id); render(); },
  }, text)));
}

// ---------------------------------------------------------------- Konto
function viewAccount() {
  return [
    h('h1', null, 'Mein Konto'),
    h('article', { class: 'card' },
      h('div', null, h('p', { class: 'small muted' }, 'Name'), h('h2', null, state.family.name)),
      h('div', null, h('p', { class: 'small muted' }, state.riders.length === 1 ? 'Wer reitet' : 'Wer reitet mit'),
        state.riders.length
          ? h('ul', { class: 'plain' }, state.riders.map((r) => h('li', null, h('strong', null, r.first_name), r.age != null ? ` · ${r.age} Jahre` : '')))
          : h('p', null, 'Noch niemand eingetragen.')),
      h('button', { class: 'primary block', type: 'button', onclick: addPersonDialog }, 'Person hinzufügen'),
      h('button', { class: 'block', type: 'button', onclick: renameDialog }, 'Name ändern'),
      h('p', { class: 'small' }, 'Reitet jemand nicht mehr mit oder stimmt das Alter nicht? Dann sag bitte Kim Bescheid.')),
    moneyCard(),
    giftList(),
    h('article', { class: 'card', id: 'push-card' },
      h('h2', null, 'Mitteilungen aufs Handy'), familyPush()),
    h('article', { class: 'card' },
      h('h2', null, 'Auf einem zweiten Gerät anmelden'),
      h('p', null, 'Öffne die App auf dem anderen Gerät und melde dich mit deinem Namen und deinem persönlichen Code an. Du siehst dort dieselben Buchungen und Karten.'),
      h('p', { class: 'small' }, 'Code vergessen? Kim kann ihn dir noch einmal schicken.')),
    h('button', { class: 'block', type: 'button', onclick: logout }, 'Auf diesem Gerät abmelden'),
    statsCard(),
  ];
}

// ---------------------------------------------------------------- Nächste Reitstunde: was mitbringen?
const nextLesson = () => state.account?.next || null;
const dayText = (day) => fmt.short(`${day}T12:00:00`);
// PayPal: Der Tipp auf "PayPal öffnen" meldet die Zahlung gleich bei Kim. Kim bestätigt den Eingang.
// Der PayPal-Name kommt aus Kims Einstellungen und ist in der Datenbank geprüft. An PayPal geht nur der Betrag.
const reported = (id) => (state.account?.reported || []).includes(id);
const openItems = () => (state.account?.open || []).filter((x) => !x.reported);
// Was von einer Stunde schon mit einem Gutschein bezahlt ist
const giftPart = (id) => Number(state.account?.gift_parts?.[id] || 0);
const euroGift = (n) => `${fmt.euro(n)} sind mit deinem Gutschein bezahlt.`;
const sumOf = (list) => Math.round(list.reduce((a, x) => a + Number(x.amount), 0) * 100) / 100;
// Alles, was für den nächsten Reittag zu bezahlen ist
const nextItems = (n) => [...openItems(), ...n.lessons.filter((l) => Number(l.amount) > 0).map((l) => ({ ...l, kind: 'stunde' }))];
// Ohne Freigabe schickt die Datenbank keinen PayPal-Namen: dann gibt es nirgends einen Knopf oder Hinweis
function paypalButton(items, cls = 'primary block') {
  const total = sumOf(items);
  if (!(total > 0) || !state.account?.paypal) return null;
  return h('button', { class: cls, type: 'button', onclick: (e) => { e.currentTarget.closest('dialog')?.close(); paypalDialog(items, total); } },
    `${fmt.euro(total)} mit PayPal bezahlen`);
}
const howToPay = () => (state.account?.paypal ? 'Passend in bar oder mit PayPal.' : 'Am liebsten passend.');
const payAtKim = () => (state.account?.paypal ? 'Bezahlt wird bei Kim, bar oder mit PayPal.' : 'Bezahlt wird bei Kim.');
// Eine gebuchte Einzelstunde, die noch zu bezahlen ist (nicht mit Karte, nicht bezahlt, nicht gemeldet, keine Absage offen)
function payItem(b) {
  if (!b.is_future || b.status !== 'aktiv' || cardOfBooking(b.id) || reported(b.id) || (state.account?.settled || []).includes(b.id)) return null;
  const cc = caseOf(b.id);
  if (cc && cc.outcome !== 'kommt') return null;
  const gift = giftPart(b.id);
  const amount = Math.round((priceWithRewards(b.price_euro, [b.last_minute_reward]).final - gift) * 100) / 100;
  return amount > 0 ? { id: b.id, kind: 'stunde', amount, gift, at: b.starts_at, rider: b.rider_name || riderName(b.rider_id), title: b.type_label } : null;
}
const withdrawPaypal = (id) => rpc('family_withdraw_paypal', { p_token: token, p_id: id });
function paypalDialog(items, total) {
  const name = state.account?.paypal;
  const ids = (k) => items.filter((x) => x.kind === k).map((x) => x.id);
  // keepalive: Die Meldung kommt auch an, wenn das Handy sofort zu PayPal wechselt
  const report = () => rpc('family_report_paypal', { p_token: token, p_bookings: ids('stunde'), p_cards: ids('karte'), p_total: total }, { keepalive: true });
  const amount = () => h('p', { class: 'bring' }, 'Betrag: ', h('strong', null, fmt.euro(total)));

  let sent = null; let busy = false;
  const info = h('div', { class: 'stack' });
  const link = h('a', { class: 'btn-link', href: `https://paypal.me/${encodeURIComponent(name)}/${total.toFixed(2)}EUR`, target: '_blank', rel: 'noopener noreferrer', onclick: async () => {
    if (sent || busy) return;
    busy = true;
    try { sent = await report(); link.textContent = 'PayPal noch einmal öffnen'; load(); } catch (e) { clear(info, h('p', { class: 'error' }, `Kim hat noch nicht Bescheid bekommen: ${e.message}`)); busy = false; return; }
    busy = false;
    clear(info, h('p', { class: 'result' }, h('strong', null, 'Kim weiß Bescheid.'), ' Sobald das Geld da ist, steht hier „bezahlt“.'),
      h('button', { class: 'small', type: 'button', onclick: async (e) => {
        const btn = e.currentTarget;
        if (await run(btn, async () => { await withdrawPaypal(sent); return true; }, 'In Ordnung, der Betrag ist wieder offen.')) { btn.closest('dialog').close(); load(); }
      } }, 'Ich habe doch nicht bezahlt'));
  } }, 'PayPal öffnen');
  clear(info, h('p', null, 'Der Betrag steht schon drin. Kim bekommt gleich Bescheid, was du bezahlst.'), h('p', { class: 'small' }, 'Bei PayPal gelten die Regeln von PayPal. Von uns bekommt PayPal nur den Betrag.'));
  openDialog({ title: 'Mit PayPal bezahlen', body: h('div', { class: 'stack' }, amount(), link, info), actions: [{ label: 'Schließen', class: 'ghost' }] });
}
function bringBlock(n) {
  const total = Number(n.total);
  if (!total && Number(n.checking) > 0) return h('p', { class: 'result' }, h('strong', null, 'Danke für deine PayPal-Zahlung!'), ` Kim schaut nach, ob ${fmt.euro(n.checking)} angekommen sind. Du musst kein Geld mitbringen.`);
  const gift = n.lessons.reduce((a, l) => a + Number(l.gift || 0), 0);
  if (!total) return h('p', { class: 'result' }, h('strong', null, 'Schon alles bezahlt.'), ` ${gift ? `${euroGift(gift)} ` : ''}Du musst kein Geld mitbringen.`);
  const today = total - Number(n.open);
  return [
    h('p', { class: 'bring' }, 'Bitte denk an den Betrag: ', h('strong', null, fmt.euro(total))),
    gift ? h('p', { class: 'result' }, euroGift(gift)) : null,
    Number(n.open) > 0 ? h('p', { class: 'small' }, `${today > 0 ? `${fmt.euro(today)} für die Reitstunde und ` : ''}${fmt.euro(n.open)}, die noch offen sind. Genaueres steht unter „Konto“.`) : null,
    h('p', { class: 'small' }, howToPay()), paypalButton(nextItems(n))];
}
// Großer freundlicher Gruß, hellgrün hinterlegt. Der Abschied wechselt.
const BYE = ['Deine Kim', 'Liebe Grüße, Kim', 'Viele Grüße, Kim', 'Bis bald, Kim'];
function greetBox(title, text, seed) {
  const i = [...String(seed)].reduce((a, c) => a + c.charCodeAt(0), 0) % BYE.length;
  return h('div', { class: 'greet' }, h('strong', null, title), text ? h('p', null, text) : null, h('p', { class: 'bye' }, BYE[i]));
}
const lessonLines = (n) => n.lessons.map((l) => h('p', null, h('strong', null, `${relDay(l.at)}, ${fmt.time(l.at)} Uhr`), h('br'), `${l.rider} · ${l.title}`));

// Ab dem Tag vorher: freundliche Erinnerung ganz oben, bis sie weggetippt wird
const REMIND_KEY = 'schlosshof.reminderSeen';
const reminderKey = (n) => `${n.day}|${n.total}|${n.lessons.map((l) => l.id).join()}`;
const reminderDue = () => {
  const n = nextLesson();
  return n && n.day <= fmt.dayKey(new Date(Date.now() + 864e5)) && localStorage.getItem(REMIND_KEY) !== reminderKey(n) ? n : null;
};
let reminderShown = null; // nur beim ersten Zeigen von oben hereinschieben
function reminderCard() {
  const n = reminderDue();
  if (!n) return null;
  const first = reminderShown !== reminderKey(n); reminderShown = reminderKey(n);
  return h('section', { class: first ? 'card reminder slide' : 'card reminder', 'aria-label': 'Erinnerung' },
    greetBox(n.greeting.title, n.greeting.text, n.day), lessonLines(n), bringBlock(n),
    h('button', { class: 'block', type: 'button', onclick: () => { localStorage.setItem(REMIND_KEY, reminderKey(n)); render(); } }, 'Alles klar'));
}
// Sonst ganz oben bei den Terminen: wann, wie viel, und gleich bezahlen
function nextCard() {
  const n = nextLesson();
  if (!n || reminderDue()) return null;
  return h('article', { class: 'card compact next-lesson' }, h('h3', null, 'Deine nächste Reitstunde'),
    h('div', null, n.lessons.map((l) => h('p', null, h('strong', null, `${dayText(n.day)}, ${fmt.time(l.at)} Uhr`), ` · ${l.rider}`))), bringBlock(n));
}
// Direkt nach dem Buchen: was wurde gebucht und wie viel Geld wird gebraucht?
function bookedDialog(title, { slots, riders, asked = false, extra = null }) {
  const fresh = (state.bookings || []).filter((b) => slots.includes(b.slot_id) && riders.includes(b.rider_id) && b.is_future && b.status === 'aktiv')
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  // Der nächste Reittag wurde gerade gezeigt: nicht gleich noch einmal als Erinnerung
  const due = reminderDue();
  if (due && due.lessons.every((l) => fresh.some((b) => b.id === l.id))) { localStorage.setItem(REMIND_KEY, reminderKey(due)); render(); }
  const starts = [...new Set(fresh.map((b) => b.starts_at))];
  const label = fresh[0]?.type_label || 'Reitstunde';
  const cardIds = fresh.map((b) => cardOfBooking(b.id)?.id).filter(Boolean);
  const single = fresh.map(payItem).filter(Boolean);
  const gift = fresh.reduce((a, b) => a + giftPart(b.id), 0);
  const items = [...single, ...openItems().filter((x) => x.kind === 'karte' && cardIds.includes(x.id))];
  const each = starts.length > 1 && items.length === single.length && single.every((x) => x.amount === single[0].amount);
  const money = asked ? h('p', null, 'Kim schaltet deine Karte noch frei. So lange ist alles für dich reserviert.')
    : items.length ? [h('p', { class: 'bring' }, 'Bitte denk an den Betrag: ', h('strong', null, each ? `${fmt.euro(single[0].amount)} je Termin` : fmt.euro(sumOf(items)))),
      h('p', { class: 'small' }, `${howToPay()} Genaueres unter „Konto“.`), paypalButton(items)]
      : h('p', null, cardIds.length ? 'Geht von deiner Karte ab, du musst kein Geld mitbringen.' : 'Schon alles bezahlt.');
  return openDialog({
    title,
    body: h('div', { class: 'stack' },
      greetBox(riders.length > 1 ? 'Super, ich freue mich auf euch!' : 'Super, ich freue mich auf dich!', null, starts[0] || title),
      h('div', { class: 'booked-what' },
        starts.length === 1 ? h('strong', null, `${label} am ${fmt.day(starts[0])} um ${fmt.time(starts[0])} Uhr`)
          : [h('strong', null, label), h('ul', { class: 'plain small' }, starts.map((d) => h('li', null, fmt.when(d))))],
        h('p', null, riders.map(riderName).join(' und '))),
      extra, gift ? h('p', { class: 'result' }, euroGift(gift)) : null, money, calendarButton(fresh.filter(firm))),
    actions: [{ label: 'Alles klar', class: 'block' }],
  });
}

// ---------------------------------------------------------------- In den Handy-Kalender
const waiting = (c) => !!c && !c.confirmed && !c.paid && !c.prepaid; // Karte angefragt, Kim hat sie noch nicht freigeschaltet
const firm = (b) => b.is_future && b.status === 'aktiv' && !waiting(cardOfBooking(b.id));
function calendarButton(list) {
  if (!list.length) return null;
  return h('button', { class: 'block', type: 'button', onclick: () => {
    saveToCalendar(list.map((b) => ({ id: b.id, start: b.starts_at, end: b.ends_at, title: `Reitstunde ${b.rider_name}` })));
    toast('Öffne jetzt die Datei „reitstunden.ics“, dann übernimmt sie dein Kalender. Die Erinnerung ist auf eine Stunde vorher gestellt.');
  } }, list.length > 1 ? `Alle ${list.length} in meinen Handy-Kalender` : 'In meinen Handy-Kalender');
}


// ---------------------------------------------------------------- Karte freigeschaltet: deutlich zeigen und gleich zum Buchen führen
const READY_KEY = 'schlosshof.cardReady';
const datesText = (n) => (n === 1 ? 'deinen Termin' : `deine ${n} Termine`);
function announceReady() {
  if (document.querySelector('dialog[open]')) return;
  const seen = JSON.parse(localStorage.getItem(READY_KEY) || '[]');
  const c = cards().find((x) => !x.prepaid && x.confirmed && x.confirmed_at && Date.now() - new Date(x.confirmed_at) < 14 * 864e5 && !seen.includes(x.id));
  if (!c) return;
  localStorage.setItem(READY_KEY, JSON.stringify([...seen, c.id].slice(-50)));
  const n = c.summary.available;
  openDialog({
    title: `Super, deine ${c.label} ist freigeschaltet!`,
    body: h('div', { class: 'stack' }, h('p', null, `Für ${riderName(c.rider_id)}.`),
      h('p', { class: 'result' }, h('strong', null, n ? `Buche am besten noch heute ${datesText(n)}.` : 'Deine Termine sind jetzt fest gebucht.')),
      n ? h('p', { class: 'small' }, 'So hast du deine Wunschzeiten sicher. Du kannst auch schon buchen, wenn die Karte noch nicht bezahlt ist.') : null),
    actions: n ? [{ label: 'Später', class: 'ghost' }, { label: 'Termine buchen', class: 'primary', onClick: () => { setTimeout(() => bookWithCardFlow(c), 0); } }] : [{ label: 'Alles klar', class: 'primary' }],
  });
}
// Bleibt bei den Terminen stehen, bis der erste Termin gebucht ist
const readyCards = () => cards().filter((c) => !c.prepaid && c.confirmed && c.summary.available > 0 && c.summary.available === c.summary.total).map((c) => h('article', { class: 'card highlight' },
  h('h3', null, `Deine ${c.label} ist freigeschaltet`), h('p', null, `Buche am besten gleich ${datesText(c.summary.available)} für ${riderName(c.rider_id)}.`),
  h('button', { class: 'primary block', type: 'button', onclick: () => bookWithCardFlow(c) }, 'Termine buchen')));

// Was ist offen, was ist im Voraus bezahlt, was wurde schon bezahlt
const PAY_WHY = { zu_spaet: 'zu spät abgesagt', nicht_da: 'nicht gekommen' };
const PAY_HOW = { bar: 'bar', paypal: 'PayPal' };
function moneyCard() {
  const a = state.account;
  if (!a) return null;
  const items = openItems(); const open = sumOf(items);
  const checking = (a.reports || []).filter((r) => r.status === 'offen'); const missing = (a.reports || []).filter((r) => r.status === 'nicht_da');
  const ahead = cards().filter((c) => c.paid && c.summary.available > 0);
  const vouchers = (a.gifts || []).filter((g) => g.kind === 'betrag' && g.status === 'bezahlt' && Number(g.left) > 0);
  const coming = (state.bookings || []).map(payItem).filter(Boolean).sort((x, y) => new Date(x.at) - new Date(y.at));
  const line = (left, right, sub) => h('div', { class: 'person' }, h('div', { class: 'spread' }, h('span', null, left), h('strong', { class: 'price' }, right)), sub ? h('span', { class: 'small' }, sub) : null);
  return h('article', { class: 'card', id: 'money-card' },
    h('h2', null, open ? 'Noch offene Beträge' : 'Deine Zahlungen'),
    missing.map((r) => h('p', { class: 'result pay-due' }, `Kim hat deine PayPal-Zahlung über ${fmt.euro(r.amount)} vom ${fmt.short(r.at)} noch nicht gefunden. Bitte schau noch einmal nach.`)),
    checking.map((r) => h('p', { class: 'result' }, h('strong', null, `${fmt.euro(r.amount)} mit PayPal gemeldet.`), ' Kim schaut nach, ob das Geld da ist.', h('br'),
      h('button', { class: 'small ghost', type: 'button', onclick: async (e) => { if (await run(e.currentTarget, async () => { await withdrawPaypal(r.id); return true; }, 'In Ordnung, der Betrag ist wieder offen.')) load(); } }, 'Ich habe doch nicht bezahlt'))),
    open || !checking.length ? h('p', { class: open ? 'result pay-due' : 'result' }, h('strong', null, open ? `Bitte bezahle noch: ${fmt.euro(open)}` : coming.length ? 'Gerade ist nichts offen. Danke!' : 'Alles bezahlt. Danke!')) : null,
    paypalButton(items),
    items.map((x) => line(`${x.rider}: ${x.title}`, fmt.euro(x.amount), x.kind === 'karte' ? 'Karte' : `${fmt.when(x.at)}${PAY_WHY[x.reason] ? ` · ${PAY_WHY[x.reason]}` : ''}`)),
    coming.length ? [h('h3', null, 'Für deine nächsten Reitstunden'), coming.slice(0, 5).map((x) => [line(`${x.rider}: ${x.title}`, fmt.euro(x.amount), `${fmt.when(x.at)}${x.gift ? ` · ${fmt.euro(x.gift)} schon mit Gutschein bezahlt` : ''}`), paypalButton([x], 'small')]),
      coming.length > 5 ? h('p', { class: 'small' }, 'Alle weiteren stehen unter „Gebucht“.') : null] : null,
    ahead.length || vouchers.length ? [h('h3', null, 'Schon im Voraus bezahlt'), ahead.map((c) => line(`${riderName(c.rider_id)}: ${c.label}`, `noch ${c.summary.available} frei`)),
      vouchers.map((g) => line(`${g.name}: Gutschein von ${g.giver}`, `noch ${fmt.euro(g.left)}`))] : null,
    a.payments.length ? h('details', null, h('summary', null, 'Das hast du schon bezahlt'),
      a.payments.map((p) => line(p.title, fmt.euro(p.amount), `${fmt.day(p.at)}${PAY_HOW[p.method] ? ` · ${PAY_HOW[p.method]}` : ''}`))) : null);
}

// Ganz unten, bewusst kurz und ohne Beträge
function statsCard() {
  const s = state.account?.stats;
  if (!s) return null;
  const row = (l, n) => h('div', { class: 'spread small' }, h('span', null, l), h('strong', null, String(n)));
  return h('article', { class: 'card compact' }, h('strong', null, 'Deine Reitstunden'),
    row('Genommen', s.taken), row('Rechtzeitig storniert', s.ontime), row('Zu spät storniert oder nicht gekommen', s.late));
}

const familyPush = () => pushControls({ role: 'family', token, hint: 'Du bekommst am Tag vorher eine Erinnerung an deine Reitstunde mit dem Betrag. Außerdem eine Mitteilung, wenn Kim auf eine Stornierung oder einen Terminwunsch antwortet, eine Stunde absagt oder verschiebt, deine Karte freischaltet oder wenn du neue Termine zuerst buchen darfst.' });

// Einmaliger Hinweis bei den Terminen, bis eingeschaltet oder weggetippt
const PUSH_HINT_KEY = 'schlosshof.pushHint';
function pushHint() {
  if (localStorage.getItem(PUSH_HINT_KEY) || !canOfferPush()) return null;
  const done = () => localStorage.setItem(PUSH_HINT_KEY, '1');
  return h('article', { class: 'card compact' },
    h('strong', null, 'Mitteilungen aufs Handy?'),
    h('p', { class: 'small' }, 'Dann erinnern wir dich am Tag vorher an deine Reitstunde, und du erfährst sofort, wenn eine Stunde ausfällt.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: () => { done(); tab = 'konto'; render(); document.querySelector('#push-card')?.scrollIntoView({ block: 'center' }); } }, 'Einschalten'),
      h('button', { class: 'ghost small', type: 'button', onclick: () => { done(); render(); } }, 'Nicht jetzt')));
}

function addPersonDialog() {
  const y = new Date().getFullYear();
  const first = h('input', { autocomplete: 'off', maxlength: 40 });
  const year = h('input', { type: 'number', inputmode: 'numeric', min: y - 99, max: y, placeholder: `z. B. ${y - 10}` });
  openDialog({
    title: 'Person hinzufügen',
    body: h('div', { class: 'form-grid' }, h('p', null, 'Zum Beispiel ein Geschwisterkind. Du kannst danach gleich Stunden für diese Person buchen.'),
      field('Vorname', first), field('Geburtsjahr', year), h('p', { class: 'small' }, 'Kim bekommt eine Nachricht, dass jemand dazugekommen ist.')),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Hinzufügen', class: 'primary', onClick: async () => {
      await rpc('family_add_rider', { p_token: token, p_first_name: first.value, p_birth_year: Number(year.value) || null });
      toast(`${first.value.trim()} ist jetzt dabei.`); load();
    } }],
  });
}

function renameDialog() {
  const famName = h('input', { autocomplete: 'off', maxlength: 60, value: state.family.name });
  const people = state.riders.map((r) => ({ id: r.id, input: h('input', { autocomplete: 'off', maxlength: 40, value: r.first_name }) }));
  openDialog({
    title: 'Name ändern',
    body: h('div', { class: 'form-grid' },
      field('Nachname', famName),
      people.map((p, i) => field(people.length > 1 ? `Vorname (Person ${i + 1})` : 'Vorname', p.input)),
      h('p', { class: 'small' }, 'Buchungen und Karten bleiben erhalten. Dein Code bleibt gleich – beim nächsten Anmelden gilt der neue Name.'),
      h('p', { class: 'small' }, 'Reitet jemand nicht mehr mit? Dann sag bitte Kim Bescheid.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Speichern', class: 'primary',
        onClick: async () => {
          await rpc('family_rename', {
            p_token: token, p_family_name: famName.value,
            p_riders: people.map((p) => ({ id: p.id, first_name: p.input.value })),
          });
          session.set('family', { token, name: famName.value.trim() });
          toast('Name gespeichert.');
          load();
        },
      },
    ],
  });
}

async function logout() {
  if (!(await confirmDialog('Abmelden', 'Möchtest du dich auf diesem Gerät abmelden?', 'Abmelden'))) return;
  try { await rpc('logout', { p_token: token }); } catch { /* egal */ }
  session.clear('family');
  token = null; state = null;
  renderLogin();
}

function viewAnnouncements() {
  const list = (state.announcements || []).filter((a) => !dismissed.has(a.id));
  return list.map((a) => h('section', { class: 'notice', 'aria-label': 'Ankündigung' },
    h('h3', null, a.title),
    a.body ? h('p', null, a.body) : null,
    h('button', {
      class: 'close', type: 'button', 'aria-label': 'Ankündigung schließen',
      onclick: () => { dismissed.add(a.id); localStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissed])); render(); },
    }, '✕'),
  ));
}

const last = (arr) => (arr && arr.length ? arr[arr.length - 1] : null);
const riderName = (id) => state.riders.find((r) => r.id === id)?.first_name || '';

// ---------------------------------------------------------------- Reitstundenkarten (Hilfen)
const cards = () => state.cards || [];
const cardOfBooking = (bookingId) => cards().find((c) => c.bookings.some((x) => x.id === bookingId));
const cardBookingInfo = (bookingId) => cardOfBooking(bookingId)?.bookings.find((x) => x.id === bookingId);
const usableCards = (typeId) => cards().filter((c) => c.lesson_type_id === typeId && c.summary.available > 0);
const productsFor = (typeId) => (state.card_products || []).filter((p) => p.lesson_type_id === typeId);

// ---------------------------------------------------------------- Vorrang: Stammkunden dürfen neue Serientermine zuerst buchen
const rounds = () => state.priority_rounds || [];
const roundSlots = (r) => (state.slots || []).filter((s) => s.series_id === r.series_id && s.priority_until && s.free > 0 && s.bookable);
const roundOpen = (r) => r.riders.filter((x) => riderName(x.id) && !(state.slots || []).some((s) => s.series_id === r.series_id && s.priority_until && (s.my_rider_ids || []).includes(x.id)));
const lastPriorityDay = (r) => fmt.short(new Date(new Date(r.priority_until).getTime() - 3600e3));
const allowed = (s, riderId) => !s.priority_until || rounds().some((r) => r.series_id === s.series_id && r.riders.some((x) => x.id === riderId));
function startRound(r) {
  const first = roundSlots(r)[0];
  if (!first) { toast('Gerade ist kein Platz mehr frei.'); return; }
  const rider = (roundOpen(r)[0] || r.riders[0]).id;
  const card = usableCards(first.lesson_type_id).find((c) => c.rider_id === rider);
  if (card || productsFor(first.lesson_type_id).length) planDialog({ typeId: first.lesson_type_id, slot: first, card, riderId: rider });
  else { tab = 'termine'; cal.cursor = startOfDay(new Date(first.starts_at)); cal.selected = cal.cursor; render(); }
}
const roundText = (r) => {
  const names = r.riders.map((x) => riderName(x.id)).filter(Boolean);
  return [
    h('p', null, h('strong', null, r.title), h('br'), `Neue Termine bis ${fmt.short(`${r.to}T12:00:00`)}`),
    h('p', null, `${names.join(' und ')} ${names.length > 1 ? 'waren' : 'war'} regelmäßig dabei. Deshalb wirst du zuerst gefragt, bevor die Termine an alle anderen gehen. Bitte buche gleich.`),
    h('p', { class: 'pay' }, `Dein Vorrang gilt bis ${lastPriorityDay(r)}${Number(r.discount_pct) ? ` Bis dahin bekommst du ${Number(r.discount_pct)} % Rabatt auf eine neue Karte.` : ''}`),
  ];
};
const ROUND_KEY = 'schlosshof.roundSeen';
function announcePriority() {
  if (document.querySelector('dialog[open]')) return;
  const seen = JSON.parse(localStorage.getItem(ROUND_KEY) || '[]');
  const r = rounds().find((x) => !seen.includes(x.id) && roundOpen(x).length && roundSlots(x).length);
  if (!r) return;
  localStorage.setItem(ROUND_KEY, JSON.stringify([...seen, r.id].slice(-50)));
  openDialog({
    title: 'Du darfst zuerst buchen',
    body: h('div', { class: 'stack' }, roundText(r)),
    actions: [{ label: 'Später', class: 'ghost' }, { label: 'Jetzt buchen', class: 'primary', onClick: () => { setTimeout(() => startRound(r), 0); } }],
  });
}
const roundBanners = () => rounds().filter((r) => roundOpen(r).length && roundSlots(r).length).map((r) => h('article', { class: 'card highlight' },
  h('h3', null, 'Du darfst zuerst buchen'), roundText(r),
  h('button', { class: 'primary block', type: 'button', onclick: () => startRound(r) }, 'Termine buchen')));

// ---------------------------------------------------------------- Mehrere Termine auf einmal mit Karte buchen
const slotKey = (d) => `${new Date(d).getDay()}|${fmt.time(d)}`;
const WD_ADV = ['sonntags', 'montags', 'dienstags', 'mittwochs', 'donnerstags', 'freitags', 'samstags'];
// slot = angetippter Termin (bestimmt den Rhythmus), card = vorhandene Karte, sonst neue Karte
function planDialog({ typeId, slot, card, riderId, product }) {
  const products = product ? [product] : productsFor(typeId);
  const riders = card ? state.riders.filter((r) => r.id === card.rider_id) : state.riders;
  if (!riders.length) return undefined;
  const rider = h('select', null, riders.map((r) => h('option', { value: r.id, selected: r.id === riderId }, r.first_name)));
  const prod = h('select', null, products.map((p) => h('option', { value: p.id }, `${p.label} (${fmt.euro(p.price_euro)})`)));
  const avail = card ? card.summary.available : 0;
  let newCards = card ? 0 : 1;
  let showAll = !slot;
  let chosen = new Set();
  const p = () => products.find((x) => x.id === prod.value);
  const candidates = () => (state.slots || []).filter((s) => s.lesson_type_id === typeId && s.free > 0 && s.bookable
    && !(s.my_rider_ids || []).includes(rider.value) && allowed(s, rider.value));
  const rhythm = () => (slot ? candidates().filter((s) => slotKey(s.starts_at) === slotKey(slot.starts_at) && s.starts_at >= slot.starts_at) : []);
  const max = () => avail + newCards * (p()?.lessons || 0);
  const suggest = () => { chosen = new Set(rhythm().slice(0, max()).map((s) => s.id)); };
  const round = () => rounds().find((r) => Number(r.discount_pct) > 0 && r.riders.some((x) => x.id === rider.value)
    && candidates().some((s) => chosen.has(s.id) && s.series_id === r.series_id && s.priority_until));
  const priceOf = () => { const pr = Number(p()?.price_euro || 0); const r = round(); return r ? Math.round(pr * (100 - Number(r.discount_pct))) / 100 : pr; };
  const need = () => (chosen.size > avail && p() ? Math.ceil((chosen.size - avail) / p().lessons) : 0);

  const amount = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Wie viele Termine?' });
  const counter = h('p', { class: 'pill info' });
  const list = h('div', { class: 'dates' });
  const more = h('button', { type: 'button', class: 'small', onclick: () => { showAll = !showAll; draw(); } });
  const sum = h('div', { class: 'stack' });
  const note = h('p', { class: 'small' });
  const upd = () => {
    note.textContent = !card || need() ? `Kim schaltet deine Karte noch frei. Deine Termine sind ab jetzt für dich reserviert. ${payAtKim()}` : waiting(card) ? 'Die Plätze sind für dich reserviert, bis Kim deine Karte freischaltet.' : 'Die Plätze sind sofort fest für dich gebucht.';
    counter.textContent = `${chosen.size} von ${max()} Terminen gewählt`;
    const n = need(); const r = round();
    const left = avail + n * (p()?.lessons || 0) - chosen.size;
    clear(sum,
      n ? h('p', { class: 'pay' }, `${n} × ${p().label}: `, h('strong', null, fmt.euro(n * priceOf())), r ? ` statt ${fmt.euro(n * Number(p().price_euro))} (${Number(r.discount_pct)} % Stammkunden-Rabatt)` : '') : null,
      chosen.size && left > 0 ? h('p', { class: 'small' }, `${left} ${left === 1 ? 'Stunde bleibt' : 'Stunden bleiben'} auf der Karte. Die Termine dafür kannst du später buchen.`) : null);
  };
  const draw = () => {
    const opts = card ? [0, 1, 2] : [1, 2, 3];
    clear(amount, opts.filter((n) => (n === 0 ? true : p())).map((n) => h('button', {
      type: 'button', 'aria-pressed': String(n === newCards), onclick: () => { newCards = n; suggest(); draw(); },
    }, `${avail + n * (p()?.lessons || 0)} Termine`)));
    amount.hidden = !p();
    const base = showAll ? candidates() : rhythm();
    // Schon gewählte Termine bleiben sichtbar
    const shown = candidates().filter((s) => chosen.has(s.id) || base.includes(s));
    clear(list, shown.length ? shown.map((s) => {
      const box = h('input', { type: 'checkbox', checked: chosen.has(s.id) });
      box.addEventListener('change', () => {
        if (box.checked && chosen.size >= max()) { box.checked = false; toast(`Du kannst höchstens ${max()} Termine wählen. Nimm zuerst einen anderen heraus.`); return; }
        if (box.checked) chosen.add(s.id); else chosen.delete(s.id);
        upd();
      });
      return h('label', { class: 'check' }, box, h('span', null, `${fmt.short(s.starts_at)}, ${fmt.range(s.starts_at, s.ends_at)}`, h('span', { class: 'small' }, ` · ${s.free} frei`)));
    }) : h('p', { class: 'small' }, 'Gerade sind keine passenden Termine frei.'));
    more.textContent = showAll ? `Nur ${slot ? `${WD_ADV[new Date(slot.starts_at).getDay()]}, ${fmt.time(slot.starts_at)} Uhr` : ''} zeigen` : 'Auch andere Tage zeigen';
    more.hidden = !slot;
    upd();
  };
  rider.addEventListener('change', () => { suggest(); draw(); });
  prod.addEventListener('change', () => { suggest(); draw(); });
  suggest(); draw();
  let booked = 0; let asked = false;
  return openDialog({
    title: card ? `Mit Karte buchen: ${riderName(card.rider_id)}` : 'Karte mit Terminen anfragen',
    body: h('div', { class: 'form-grid' },
      card ? h('p', null, `${card.label}: noch ${avail} ${avail === 1 ? 'Stunde' : 'Stunden'} frei.`) : null,
      riders.length > 1 ? field('Wer reitet?', rider) : (card ? null : h('p', null, `Für ${riders[0].first_name}`)),
      !card && products.length > 1 ? field('Karte', prod) : null,
      amount,
      slot ? h('p', { class: 'small' }, `Vorschlag: die nächsten freien Termine ${WD_ADV[new Date(slot.starts_at).getDay()]} um ${fmt.time(slot.starts_at)} Uhr. Du kannst alles ändern.`) : null,
      counter, list, more, sum, note),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: waiting(card) ? 'Reservieren' : card ? 'Fest buchen' : 'Karte anfragen', class: 'primary', onClick: async () => {
        if (!chosen.size) throw new Error('Bitte mindestens einen Termin wählen.');
        const n = need(); const r = round();
        const res = await rpc('family_book_series', {
          p_token: token, p_rider: rider.value, p_slots: [...chosen], p_card: card ? card.id : null, p_product: n ? prod.value : null,
          p_round: n && r ? r.id : null, p_total: Math.round(n * priceOf() * 100) / 100,
        });
        booked = res.booked; asked = n > 0 || waiting(card);
      } },
    ],
  }).then(async () => {
    if (!booked) return;
    await load();
    bookedDialog(asked ? 'Angefragt!' : booked === 1 ? 'Gebucht!' : `${booked} Termine gebucht!`, { slots: [...chosen], riders: [rider.value], asked });
  });
}

// Reitferienkurs: alle Tage auf einmal oder einzelne Tage
function courseDialog(slot) {
  const rider = h('select', null, state.riders.map((r) => h('option', { value: r.id }, r.first_name)));
  const list = h('div', { class: 'dates' }); const sum = h('p', { class: 'pay' });
  let boxes = [];
  const picked = () => boxes.filter((b) => b.box.checked).map((b) => b.s);
  const upd = () => { const d = picked(); sum.textContent = `${d.length} ${d.length === 1 ? 'Tag' : 'Tage'}: ${fmt.euro(d.reduce((a, s) => a + Number(s.price_euro || 0), 0))}`; };
  const draw = () => {
    boxes = (state.slots || []).filter((s) => s.series_id === slot.series_id && s.free > 0 && s.bookable && !(s.my_rider_ids || []).includes(rider.value))
      .map((s) => ({ s, box: h('input', { type: 'checkbox', checked: true, onchange: upd }) }));
    clear(list, boxes.length ? boxes.map(({ s, box }) => h('label', { class: 'check' }, box, h('span', null, `${fmt.short(s.starts_at)}, ${fmt.range(s.starts_at, s.ends_at)}`, h('span', { class: 'small' }, ` · ${s.free} frei`))))
      : h('p', { class: 'small' }, 'Kein Tag mehr frei.'));
    upd();
  };
  rider.addEventListener('change', draw); draw();
  let booked = 0; let days = [];
  openDialog({
    title: 'Kurs buchen',
    body: h('div', { class: 'form-grid' }, h('p', null, slot.type_label),
      state.riders.length > 1 ? field('Wer reitet?', rider) : h('p', null, `Für ${state.riders[0].first_name}`),
      list, sum, h('p', { class: 'small' }, 'Kostenlos stornieren kannst du jeden Tag bis 24 Stunden vor Beginn.')),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Fest buchen', class: 'primary', onClick: async () => {
      const d = picked();
      if (!d.length) throw new Error('Bitte mindestens einen Tag wählen.');
      const res = await rpc('family_book_series', { p_token: token, p_rider: rider.value, p_slots: d.map((s) => s.id), p_card: null, p_product: null, p_round: null,
        p_total: Math.round(d.reduce((a, s) => a + Number(s.price_euro || 0), 0) * 100) / 100 });
      booked = res.booked; days = d.map((s) => s.id);
    } }],
  }).then(async () => {
    if (!booked) return;
    await load();
    bookedDialog(booked === 1 ? 'Gebucht!' : `${booked} Tage gebucht!`, { slots: days, riders: [rider.value] });
  });
}

// Frei gewordene Plätze (andere Familie hat abgesagt): einmal kurz Bescheid geben
const FREED_KEY = 'schlosshof.freedSeen';
function announceFreed() {
  const seen = new Set(JSON.parse(localStorage.getItem(FREED_KEY) || '[]'));
  const list = (state.freed || []).map((id) => (state.slots || []).find((s) => s.id === id))
    .filter((s) => s && s.free > 0 && s.bookable && !seen.has(s.id)
      && state.riders.some((r) => !(s.my_rider_ids || []).includes(r.id)));
  if (!list.length || document.querySelector('dialog[open]')) return;
  list.forEach((s) => seen.add(s.id));
  localStorage.setItem(FREED_KEY, JSON.stringify([...seen].slice(-100)));
  openDialog({
    title: list.length > 1 ? 'Plätze frei geworden!' : 'Platz frei geworden!',
    body: h('div', { class: 'stack' },
      h('p', null, 'Jemand hat abgesagt. Wer schnell ist, kann nachrücken:'),
      list.map((s) => h('div', { class: 'bonus' }, icon('calendar'), `${s.type_label}: ${relDay(s.starts_at)}, ${fmt.range(s.starts_at, s.ends_at)}`))),
    actions: [
      { label: 'Später', class: 'ghost' },
      { label: 'Zu den Terminen', class: 'primary', onClick: () => { tab = 'termine'; render(); window.scrollTo(0, 0); } },
    ],
  });
}

// ---------------------------------------------------------------- Termine (Kalender)
const CAL_KEY = 'schlosshof.family.calView';
const cal = { view: savedView(CAL_KEY, 'monat'), cursor: startOfDay(new Date()), selected: startOfDay(new Date()) };

// Offene Terminwünsche (und frisch abgelehnte) an den gewünschten Tagen
function wishItems() {
  return (state.requests || []).flatMap((r) => {
    const open = r.status === 'offen'; const rejected = r.status === 'abgelehnt' && r.closed_by !== 'familie';
    if (!open && !rejected) return [];
    return (last(r.proposals)?.options || []).filter((o) => new Date(o) > new Date()).map((o, i) => ({
      id: `w-${r.id}-${i}`, start: o, end: new Date(new Date(o).getTime() + r.duration_min * 6e4).toISOString(), kind: 'wish', ref: r,
      title: open ? 'Angefragt' : 'Abgelehnt', color: open ? 'wish' : 'off',
    }));
  });
}
// Noch nicht freigeschaltete Karte: die Termine sind erst angefragt
const onlyAsked = (slotId) => {
  const mine = (state.bookings || []).filter((b) => b.slot_id === slotId && b.status !== 'storniert');
  return mine.length > 0 && mine.every((b) => waiting(cardOfBooking(b.id)));
};

function calItems() {
  // Vorbei: nur noch die Art der Stunde, nie freie Plätze. Eigene gebuchte Stunden bleiben ganz normal sichtbar.
  const over = (s) => new Date(s.starts_at) <= new Date();
  const mineIds = new Set((state.bookings || []).filter((b) => b.status !== 'storniert').map((b) => b.slot_id));
  const past = new Map([...(state.past_slots || []), ...(state.slots || []).filter(over)].filter((s) => !mineIds.has(s.id)).map((s) => [s.id, s]));
  const slots = (state.slots || []).filter((s) => !over(s));
  const ids = new Set(slots.map((s) => s.id));
  const items = slots.map((s) => ({
    id: s.id, start: s.starts_at, end: s.ends_at, kind: 'slot', ref: s,
    title: s.type_label,
    color: (s.my_rider_ids || []).length ? (onlyAsked(s.id) ? 'wish' : 'mine') : (s.free > 0 && s.bookable ? 'free' : 'full'),
  }));
  // Eigene Stunden, die nicht (mehr) in der Liste der freien Termine stehen (z. B. Terminwunsch, vergangen)
  const extra = new Map();
  (state.bookings || []).filter((b) => b.status !== 'storniert' && !ids.has(b.slot_id)).forEach((b) => {
    if (!extra.has(b.slot_id)) extra.set(b.slot_id, { id: b.slot_id, start: b.starts_at, end: b.ends_at, kind: 'own', title: b.type_label, color: b.is_future && onlyAsked(b.slot_id) ? 'wish' : 'mine', refs: [] });
    extra.get(b.slot_id).refs.push(b);
  });
  return items.concat([...extra.values()], wishItems(), [...past.values()].map((s) => ({ id: s.id, start: s.starts_at, end: s.ends_at, kind: 'past', title: [s.type_label, ...(s.mine || [])].join(' · '), color: (s.mine || []).length ? 'mine' : 'past' })));
}

// Unter dem Kalender zum Ausklappen: die übrigen freien Termine in der Woche des gewählten Tages
let weekOpen = false;
function weekFree() {
  if (cal.view === 'jahr') return null;
  const from = mondayOf(cal.selected); const to = addDays(from, 7);
  const list = (state.slots || []).filter((s) => { const d = new Date(s.starts_at); return d >= from && d < to && startOfDay(d).getTime() !== cal.selected.getTime(); })
    .filter((s) => s.free > 0 && s.bookable && new Date(s.starts_at) > new Date() && state.riders.some((r) => !(s.my_rider_ids || []).includes(r.id) && allowed(s, r.id)))
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  if (!list.length) return null;
  return h('details', { class: 'card compact next-free', open: weekOpen, ontoggle: (e) => { weekOpen = e.currentTarget.open; } },
    h('summary', null, `${list.length === 1 ? '1 weiterer freier Termin' : `${list.length} weitere freie Termine`} in dieser Woche`),
    list.map((s) => h('button', { class: 'line', type: 'button', onclick: () => {
      cal.cursor = startOfDay(new Date(s.starts_at)); cal.selected = cal.cursor; if (cal.view === 'jahr') cal.view = 'monat';
      render(); document.querySelector('.cal-detail')?.scrollIntoView({ block: 'start' });
    } }, h('span', { class: 'spread' }, h('span', null, h('strong', null, `${fmt.short(s.starts_at)}, ${fmt.time(s.starts_at)} Uhr`), h('br'), h('span', { class: 'small' }, s.type_label)),
      h('span', { class: 'pill free' }, `${s.free} frei`)))));
}

function calDetail(it) {
  if (it.kind === 'past') return h('div', { class: 'slot-mini' }, h('span', null, it.title));
  if (it.kind === 'wish') {
    const open = it.ref.status === 'offen';
    return h('article', { class: 'card compact' }, h('strong', null, `${it.ref.rider_name} · ${it.ref.type_label}`),
      h('div', null, h('span', { class: open ? 'pill asked' : 'pill full' }, open ? 'Von dir angefragt' : 'Abgelehnt')),
      open ? h('button', { class: 'small', type: 'button', onclick: () => { tab = 'wunsch'; render(); window.scrollTo(0, 0); } }, 'Terminwunsch ansehen') : null);
  }
  const mineBookings = (state.bookings || []).filter((b) => b.slot_id === it.id && b.status !== 'storniert');
  if (it.kind === 'own') return mineBookings.map(bookingCard);
  // Ausgebucht oder geschlossen: nur eine schmale Zeile, damit die freien Termine auffallen
  if (!(it.ref.free > 0 && it.ref.bookable)) {
    return mineBookings.length ? mineBookings.map(bookingCard)
      : h('div', { class: 'slot-mini' }, h('span', null, it.ref.type_label), h('span', null, it.ref.free > 0 ? 'Buchung geschlossen' : 'Ausgebucht'));
  }
  return [slotCard(it.ref), mineBookings.map(bookingCard)];
}

function viewSlots() {
  const head = h('div', { class: 'section-head' }, h('h1', null, 'Termine'));
  if (!state.riders.length) return [head, empty('In deinem Konto ist noch niemand zum Reiten eingetragen. Bitte sag Kim Bescheid.')];
  const items = calItems();
  return [head, nextCard(), readyCards(), roundBanners(), pushHint(),
    items.length ? null : h('p', { class: 'muted' }, 'Gerade sind keine Termine eingestellt. Schau bald wieder vorbei!'),
    calendarView({
      freeDays: state.free_days,
      items, view: cal.view, cursor: cal.cursor, selected: cal.selected,
      legend: [{ color: 'free', label: 'frei' }, { color: 'full', label: 'ausgebucht' }, { color: 'mine', label: 'von dir gebucht' }, { color: 'wish', label: 'von dir angefragt' },
        ...(items.some((i) => i.color === 'off') ? [{ color: 'off', label: 'abgelehnt' }] : []), ...FREE_LEGEND],
      onChange: (next) => { Object.assign(cal, next); saveView(CAL_KEY, cal.view); render(); },
      dayDetail: (date, list) => dayList(list, calDetail),
    }), weekFree()];
}

function slotCard(s) {
  const mine = s.my_rider_ids || [];
  const remaining = state.riders.filter((r) => !mine.includes(r.id) && allowed(s, r.id));
  const offers = s.offers || [];
  let action = null;
  if (remaining.length) {
    if (s.free <= 0) action = h('button', { class: 'block', disabled: true }, 'Ausgebucht');
    else if (!s.bookable) action = h('button', { class: 'block', disabled: true }, 'Buchung geschlossen');
    else action = h('button', { class: s.course || productsFor(s.lesson_type_id).length || usableCards(s.lesson_type_id).length ? 'block' : 'primary block', type: 'button', onclick: (e) => bookFlow(s, remaining, e.currentTarget) }, s.course ? 'Nur diesen Tag buchen' : 'Nur diese Stunde buchen');
  }
  const canBook = s.free > 0 && s.bookable && remaining.length > 0;
  const own = canBook ? usableCards(s.lesson_type_id).filter((c) => remaining.some((r) => r.id === c.rider_id)) : [];
  const cardButtons = [
    canBook && s.course ? h('button', { class: 'primary block', type: 'button', onclick: () => courseDialog(s) }, 'Ganzen Kurs buchen') : null,
    own.map((c) => h('button', { class: 'primary block', type: 'button', onclick: () => planDialog({ typeId: s.lesson_type_id, slot: s, card: c }) },
      `${c.prepaid ? 'Schon bezahlte Stunde buchen' : 'Mit Karte buchen'} (${riderName(c.rider_id)}, noch ${c.summary.available} frei)`)),
    canBook && !own.length && !s.course ? productsFor(s.lesson_type_id).slice(0, 3).map((p) => h('button', {
      class: 'primary block', type: 'button', onclick: () => planDialog({ typeId: s.lesson_type_id, slot: s, product: p, riderId: remaining[0].id }),
    }, `${p.lessons} Termine mit ${p.label} anfragen`)) : null,
  ];
  const freed = (state.freed || []).includes(s.id) && s.free > 0;
  return h('article', { class: offers.length ? 'card highlight' : 'card' },
    h('div', { class: 'spread' },
      h('div', { class: 'stack', style: { gap: '4px' } },
        h('h3', null, s.type_label),
        h('div', { class: 'meta' },
          h('span', { class: 'time' }, fmt.range(s.starts_at, s.ends_at)),
          h('span', null, fmt.minutes(s.duration_min)),
          h('span', { class: 'price' }, fmt.euro(s.price_euro)),
        ),
      ),
      s.free > 0
        ? h('span', { class: 'pill free' }, `${s.free} von ${s.capacity} frei`)
        : h('span', { class: 'pill full' }, 'Ausgebucht'),
    ),
    s.note ? h('p', { class: 'small' }, s.note) : null,
    offers.length ? h('div', { class: 'bonus' }, icon('gift'),
      h('span', null, `Nachrücker-Bonus: ${fmt.reward(offers[0].reward_type, offers[0].reward_value)}`,
        offers.length > 1 ? ` (${offers.length} Plätze)` : ' – nur für diesen Platz!',
        offers[0].reward_type === 'discount'
          ? h('strong', { class: 'pay-inline' }, `Du zahlst nur ${fmt.euro(priceWithRewards(s.price_euro, [offers[0]]).final)} statt ${fmt.euro(s.price_euro)}.`)
          : null)) : null,
    freed ? h('p', null, h('span', { class: 'pill warn' }, 'Platz frei geworden')) : null,
    s.priority_until ? h('p', null, h('span', { class: 'pill warn' }, 'Für dich zuerst freigegeben')) : null,
    mine.length ? h('p', null, h('span', { class: 'pill info' }, `Angemeldet: ${mine.map(riderName).join(', ')}`)) : null,
    cardButtons,
    action,
  );
}

async function bookFlow(slot, remaining, btn) {
  const boxes = remaining.map((r) => h('input', { type: 'checkbox', value: r.id, checked: remaining.length === 1 }));
  const body = h('div', { class: 'stack' },
    h('p', null, h('strong', null, slot.type_label), h('br'),
      `${relDay(slot.starts_at)}, ${fmt.range(slot.starts_at, slot.ends_at)}`, h('br'),
      `Preis: ${fmt.euro(slot.price_euro)}`),
    remaining.length > 1
      ? h('fieldset', null, h('legend', null, 'Wer reitet?'),
          remaining.map((r, i) => h('label', { class: 'check' }, boxes[i], r.first_name)))
      : h('p', null, `Für ${remaining[0].first_name}`),
    slot.course ? null : usableCards(slot.lesson_type_id).filter((c) => c.prepaid && remaining.some((r) => r.id === c.rider_id)).map((c) => h('p', { class: 'result' },
      `Für ${riderName(c.rider_id)} schon bezahlt: Die Stunde wird von „${c.label}“ abgezogen (noch ${c.summary.available} frei).`)),
    (state.account?.gifts || []).filter((g) => g.kind === 'betrag' && g.status === 'bezahlt' && Number(g.left) > 0 && remaining.some((r) => r.id === g.rider)).map((g) => h('p', { class: 'result' },
      `Gutschein von ${g.giver} für ${g.name}: Bis zu ${fmt.euro(g.left)} werden von allein abgezogen.`)),
    h('p', { class: 'small' }, 'Kostenlos stornieren kannst du bis 24 Stunden vor Beginn.'),
  );
  const results = [];
  const ok = await openDialog({
    title: 'Stunde buchen',
    body,
    actions: [
      { label: 'Abbrechen', class: 'ghost', value: false },
      {
        label: 'Stunde buchen', class: 'primary',
        onClick: async () => {
          const ids = boxes.filter((b) => b.checked).map((b) => b.value);
          if (!ids.length) throw new Error('Bitte wähle mindestens eine Person aus.');
          for (const id of ids) {
            const r = await rpc('family_book', { p_token: token, p_slot: slot.id, p_rider: id });
            results.push({ id, ...r });
          }
          return true;
        },
      },
    ],
  });
  if (ok !== true) { if (results.length) load(); return; }
  await load();
  const bonuses = results.flatMap((r) => [
    r.last_minute_reward ? `${riderName(r.id)}: Nachrücker-Bonus – ${fmt.reward(r.last_minute_reward.reward_type, r.last_minute_reward.reward_value)}` : null,
  ].filter(Boolean));
  await bookedDialog(bonuses.length ? 'Gebucht, mit Bonus!' : 'Gebucht!', { slots: [slot.id], riders: results.map((r) => r.id),
    extra: bonuses.length ? bonuses.map((b) => h('div', { class: 'bonus' }, icon('gift'), b)) : null });
}

// ---------------------------------------------------------------- Meine Stunden
function viewBookings() {
  const all = state.bookings || [];
  const future = all.filter((b) => b.is_future);
  const past = all.filter((b) => !b.is_future).reverse();
  return [
    h('h1', null, 'Meine Stunden'),
    switcher('Stunden anzeigen', [['gebucht', 'Gebucht'], ['vergangen', 'Vergangen']], bookedView, (v) => { bookedView = v; }),
    bookedView === 'gebucht'
      ? [cases().filter((c) => c.status === 'storniert' && c.outcome && c.is_future).map(cancelledCaseCard),
        future.filter(firm).length > 1 ? calendarButton(future.filter(firm)) : null,
        future.length ? future.map(bookingCard) : empty('Du hast gerade keine Stunden gebucht.')]
      : [h('p', { class: 'muted small' }, 'Deine Stunden der letzten 2 Monate, die neueste zuerst.'),
        past.length ? past.map(bookingCard) : empty('In den letzten 2 Monaten gab es keine Stunden.')],
  ];
}

function bookingCard(b) {
  const rewards = [
    b.last_minute_reward ? h('div', { class: 'bonus' }, icon('gift'), `Nachrücker-Bonus: ${fmt.reward(b.last_minute_reward.reward_type, b.last_minute_reward.reward_value)}`) : null,
  ];
  const pay = priceWithRewards(b.price_euro, [b.last_minute_reward]);
  if (pay.discounted && b.status !== 'storniert') {
    rewards.push(h('p', { class: 'pay' }, 'Du zahlst nur ', h('strong', null, fmt.euro(pay.final)), ` statt ${fmt.euro(pay.base)} (−${pay.pct} %).`));
  }
  let status = null;
  let actions = null;
  const cc = caseOf(b.id);
  const card = cardOfBooking(b.id);
  const ci = card ? cardBookingInfo(b.id) : null;
  const gift = card ? 0 : giftPart(b.id);
  const rest = Math.max(0, Math.round((pay.final - gift) * 100) / 100);
  if (gift && b.status !== 'storniert') rewards.push(h('p', null, h('span', { class: 'pill free' }, `${fmt.euro(gift)} mit Gutschein bezahlt`)));
  const toPay = payItem(b);
  if (toPay) rewards.push(paypalButton([toPay], 'small'));
  else if (b.is_future && reported(b.id)) rewards.push(h('p', null, h('span', { class: 'pill info' }, 'PayPal gemeldet, Kim schaut nach')));
  if (card) {
    rewards.push(h('p', null, waiting(card) && b.is_future ? h('span', { class: 'pill asked' }, `Angefragt mit ${card.label}, Kim schaltet sie noch frei`) : h('span', { class: 'pill info' }, `Mit ${card.label} gebucht`)));
    if (b.is_future && ci.can_cancel) {
      const early = new Date(ci.cancel_until) > new Date();
      actions = h('div', { class: 'stack', style: { gap: '6px' } },
        h('button', { class: 'danger small', type: 'button', onclick: (e) => cancelCard(b, card, ci, e.currentTarget) }, 'Absagen'),
        h('p', { class: 'small' }, early
          ? `Bis ${fmt.when(ci.cancel_until)} absagen: Die Stunde bleibt auf deiner Karte.`
          : 'Kurzfristig: Die Stunde wird nur dann nicht abgezogen, wenn jemand anderes den Platz noch bucht.'));
    }
  }
  if (card) {
    if (!b.is_future) status = { war_da: h('span', { class: 'pill free' }, 'Stattgefunden – abgestempelt'), war_nicht_da: ci?.no_charge ? h('span', { class: 'pill info' }, 'Nicht abgezogen') : h('span', { class: 'pill full' }, 'Nicht da gewesen – abgestempelt'), offen: h('span', { class: 'pill full' }, 'Kim stempelt die Stunde noch ab') }[b.attendance] || null;
  } else if (b.is_future) {
    if (b.status === 'storno_angefragt') {
      status = h('span', { class: 'pill warn' }, 'Stornierung angefragt – Kim entscheidet');
      actions = [cc ? caseThread(cc) : null, h('div', { class: 'row' },
        cc ? h('button', { class: 'small primary', type: 'button', onclick: () => caseSubDialog(b) }, cc.sub_name ? 'Anderen Namen nennen' : 'Jemand anderes kann reiten') : null,
        cc ? h('button', { class: 'small', type: 'button', onclick: () => caseTextDialog(b) }, 'Nachricht schreiben') : null,
        h('button', { class: 'small', type: 'button', onclick: (e) => withdraw(b, e.currentTarget) }, 'Anfrage zurückziehen'))];
    } else if (cc && cc.outcome !== 'kommt') {
      [status, actions] = casePart(b, cc, rest);
    } else if (b.can_cancel_free) {
      actions = h('button', { class: 'danger small', type: 'button', onclick: (e) => cancel(b, e.currentTarget) }, 'Stunde stornieren');
    } else {
      actions = h('div', { class: 'stack', style: { gap: '6px' } },
        h('button', { class: 'danger small', type: 'button', onclick: (e) => cancel(b, e.currentTarget) }, 'Stornierung anfragen'),
        h('p', { class: 'small' }, 'Weniger als 24 Stunden vorher: Kim muss zustimmen.'));
    }
  } else if (cc && cc.outcome === 'bezahlen') {
    [status, actions] = casePart(b, cc, rest);
  } else {
    status = {
      war_da: h('span', { class: 'pill free' }, 'War da'),
      war_nicht_da: h('span', { class: 'pill full' }, 'Nicht da gewesen'),
      offen: h('span', { class: 'pill full' }, 'Teilnahme wird noch bestätigt'),
    }[b.attendance];
  }
  if (!card && b.is_future && b.status === 'aktiv' && !(cc && cc.outcome)) {
    const done = (state.account?.settled || []).includes(b.id);
    if (reported(b.id) && !done) rewards.unshift(h('p', null, h('span', { class: 'pill info' }, 'Mit PayPal bezahlt, Kim schaut noch nach')));
    else if (done || rest > 0) rewards.unshift(h('p', null, h('span', { class: done ? 'pill free' : 'pill warn' }, done ? 'Schon bezahlt' : `Bitte mitbringen: ${fmt.euro(rest)}`)));
  }
  return h('article', { class: 'card' },
    h('div', { class: 'spread' },
      h('div', { class: 'stack', style: { gap: '4px' } },
        h('h3', null, `${b.rider_name} · ${b.type_label}`),
        h('div', { class: 'meta' },
          h('span', null, relDay(b.starts_at)),
          h('span', { class: 'time' }, fmt.range(b.starts_at, b.ends_at)),
          card ? null : h('span', { class: 'price' }, fmt.euro(b.price_euro)),
        ),
      ),
    ),
    status ? h('p', null, status) : null,
    rewards,
    firm(b) ? calendarButton([b]) : null,
    actions,
  );
}

// ---------------------------------------------------------------- Storno-Chat (kurzfristige Absage mit Kim klären)
const cases = () => state.cancel_cases || [];
const caseOf = (bookingId) => cases().find((c) => c.booking_id === bookingId);
const caseThread = (c) => cancelThread(c.messages, 'kunde', { owner: 'Kim', kunde: 'Du' });

// Klares Ergebnis in einem Satz
function caseResult(c, price) {
  return {
    ersatz: c.status === 'storniert' ? `${c.orig_name ? `${c.orig_name} wurde` : 'Du wurdest'} erfolgreich ausgetragen. ${c.sub_name || 'Jemand anderes'} übernimmt die Reitstunde, du musst nichts bezahlen.`
      : `${c.sub_name || 'Jemand anderes'} übernimmt die Reitstunde${c.orig_name ? ` von ${c.orig_name}` : ''}.`,
    bezahlen: `Du musst die Reitstunde wegen kurzfristiger Absage bezahlen${price != null ? `: ${fmt.euro(price)}` : ''}.`,
    storniert: 'Die Reitstunde ist storniert. Du musst nichts bezahlen.',
    kommt: 'Die Reitstunde bleibt gebucht.',
  }[c.outcome];
}

function casePart(b, c, price) {
  if (c.outcome) {
    const cls = c.outcome === 'bezahlen' ? 'result pay-due' : 'result';
    return [null, [h('p', { class: cls }, h('strong', null, caseResult(c, price))),
      h('details', null, h('summary', null, 'Nachrichten ansehen'), caseThread(c))]];
  }
  const mine = c.turn === 'kunde';
  return [
    h('span', { class: mine ? 'pill danger' : 'pill warn' }, mine ? 'Stornierung abgelehnt' : 'Kim prüft deine Antwort'),
    [caseThread(c),
      mine ? h('p', null, h('strong', null, 'Wie geht es weiter? Bitte antworte Kim:')) : null,
      h('div', { class: 'stack', style: { gap: '8px' } },
        h('button', { class: mine ? 'primary block' : 'block', type: 'button', onclick: () => caseSubDialog(b) }, 'Jemand anderes reitet'),
        mine ? h('button', { class: 'block', type: 'button', onclick: () => caseNoneDialog(b) }, 'Ich habe keine Alternative') : null,
        h('button', { class: 'block', type: 'button', onclick: () => caseComeDialog(b) }, `${b.rider_name} kommt doch`),
        h('button', { class: 'ghost block', type: 'button', onclick: () => caseTextDialog(b) }, 'Nachricht schreiben'))],
  ];
}

function cancelledCaseCard(c) {
  return h('article', { class: 'card compact' },
    h('strong', null, `${c.orig_name || ''} · ${c.type_label}`), h('p', { class: 'small' }, fmt.when(c.starts_at)),
    h('p', { class: 'result' }, h('strong', null, caseResult(c))),
    h('details', null, h('summary', null, 'Nachrichten ansehen'), caseThread(c)));
}

const sendCase = async (b, kind, extra = {}) => {
  await rpc('family_cancel_reply', { p_token: token, p_booking: b.id, p_kind: kind, p_rider: extra.rider || null, p_name: extra.name || null, p_text: extra.text || null });
  toast('An Kim geschickt.');
  load();
};
const caseText = (rows = 2, placeholder = '') => h('textarea', { maxlength: 300, rows, placeholder });

function caseSubDialog(b) {
  const taken = (state.bookings || []).filter((x) => x.slot_id === b.slot_id && x.status !== 'storniert').map((x) => x.rider_id);
  const others = state.riders.filter((r) => r.id !== b.rider_id && !taken.includes(r.id));
  const sel = h('select', null, others.map((r) => h('option', { value: r.id }, r.first_name)), h('option', { value: '' }, 'Anderen Namen eintragen'));
  const name = h('input', { maxlength: 60, autocomplete: 'off', placeholder: 'z. B. Lena' });
  const nameField = field('Name', name);
  const sync = () => nameField.classList.toggle('hidden', sel.value !== '');
  sel.addEventListener('change', sync); sync();
  const text = caseText(2, 'z. B. Sie ist schon oft geritten.');
  openDialog({
    title: 'Jemand anderes reitet',
    body: h('div', { class: 'form-grid' },
      h('p', null, `Wer reitet statt ${b.rider_name} am ${fmt.when(b.starts_at)}?`),
      others.length ? field('Wer?', sel) : null, nameField, field('Nachricht an Kim (freiwillig)', text),
      h('p', { class: 'small' }, `Reitet die Person auch am Schlosshof, trägt Kim sie ein. ${b.rider_name} wird dann ausgetragen und du musst nichts bezahlen.`)),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'An Kim schicken', class: 'primary', onClick: async () => {
        if (!sel.value && !name.value.trim()) throw new Error('Bitte einen Namen eintragen.');
        await sendCase(b, 'vorschlag', { rider: sel.value, name: name.value, text: text.value });
      } },
    ],
  });
}

function caseNoneDialog(b) {
  const text = caseText();
  openDialog({
    title: 'Keine Alternative',
    body: h('div', { class: 'form-grid' },
      h('p', null, `Niemand kann statt ${b.rider_name} reiten? Dann entscheidet Kim, ob du die Stunde bezahlen musst. Du siehst das Ergebnis hier.`),
      field('Nachricht an Kim (freiwillig)', text)),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'An Kim schicken', class: 'primary', onClick: () => sendCase(b, 'keine', { text: text.value }) }],
  });
}

function caseComeDialog(b) {
  openDialog({
    title: `${b.rider_name} kommt doch`,
    body: h('p', null, `Die Stunde am ${fmt.when(b.starts_at)} bleibt ganz normal gebucht.`),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Ja, kommt doch', class: 'primary', onClick: () => sendCase(b, 'kommt') }],
  });
}

function caseTextDialog(b) {
  const text = caseText(3);
  openDialog({
    title: 'Nachricht an Kim',
    body: field('Nachricht', text),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Schicken', class: 'primary', onClick: async () => {
      if (!text.value.trim()) throw new Error('Bitte etwas schreiben.');
      await sendCase(b, 'text', { text: text.value });
    } }],
  });
}

// Neues von Kim: einmal als Fenster zeigen, danach steht es bei der Stunde unter "Gebucht"
const CASE_KEY = 'schlosshof.cancelSeen';
function announceCancel() {
  if (document.querySelector('dialog[open]')) return;
  const seen = JSON.parse(localStorage.getItem(CASE_KEY) || '[]');
  const fresh = cases().filter((c) => last(c.messages)?.by === 'owner' && last(c.messages).kind !== 'neu' && !seen.includes(`${c.booking_id}|${c.updated_at}`));
  if (!fresh.length) return;
  localStorage.setItem(CASE_KEY, JSON.stringify([...seen, ...fresh.map((c) => `${c.booking_id}|${c.updated_at}`)].slice(-100)));
  openDialog({
    title: 'Neues zu deiner Stornierung',
    body: h('div', { class: 'stack' }, fresh.map((c) => {
      const b = (state.bookings || []).find((x) => x.id === c.booking_id);
      const m = last(c.messages);
      return h('div', { class: 'stack' },
        h('p', null, h('strong', null, `${c.orig_name || ''} · ${c.type_label}`), h('br'), fmt.when(c.starts_at)),
        c.outcome
          ? h('p', { class: c.outcome === 'bezahlen' ? 'result pay-due' : 'result' }, h('strong', null, caseResult(c, b ? priceWithRewards(b.price_euro, [b.last_minute_reward]).final - giftPart(b.id) : null)))
          : h('p', null, m.kind === 'ablehnung' ? 'Kim hat die Stornierung abgelehnt. Bitte antworte, wie es weitergeht.' : 'Kim hat dir geschrieben.'),
        m.body ? h('div', { class: 'bubble' }, h('p', { class: 'who' }, 'Kim'), h('p', { class: 'pre' }, m.body)) : null);
    })),
    actions: [
      { label: 'Schließen', class: 'ghost' },
      { label: 'Ansehen', class: 'primary', onClick: () => { tab = 'meine'; bookedView = 'gebucht'; render(); window.scrollTo(0, 0); } },
    ],
  });
}

// Kim hat dich statt jemand anderem eingetragen: einmal als Fenster zeigen
const ADDED_KEY = 'schlosshof.addedSeen';
function announceAdded() {
  if (document.querySelector('dialog[open]')) return;
  const seen = JSON.parse(localStorage.getItem(ADDED_KEY) || '[]');
  const fresh = (state.added || []).filter((x) => !seen.includes(x.id));
  if (!fresh.length) return;
  localStorage.setItem(ADDED_KEY, JSON.stringify([...seen, ...fresh.map((x) => x.id)].slice(-100)));
  openDialog({
    title: 'Du wurdest zu einer Reitstunde hinzugefügt',
    body: h('div', { class: 'stack' }, fresh.map((x) => h('div', { class: 'booked-what' }, h('strong', null, `${x.rider}: ${x.title}`), h('p', null, `${relDay(x.at)}, ${fmt.time(x.at)} Uhr`),
      h('p', null, Number(x.amount) > 0 ? `Bitte denk an den Betrag: ${fmt.euro(x.amount)}` : 'Du musst kein Geld mitbringen.'))),
    h('p', null, 'Es ist ein Platz frei geworden und Kim hat dich eingetragen. Passt es nicht? Dann sag Kim bitte gleich Bescheid.')),
    actions: [{ label: 'Ansehen', class: 'block', onClick: () => { tab = 'meine'; bookedView = 'gebucht'; render(); window.scrollTo(0, 0); } }, { label: 'Alles klar', class: 'primary block' }],
  });
}

// Weniger als 24 Stunden vorher: gleich fragen, ob jemand anderes reiten kann
async function cancelLate(b) {
  const name = h('input', { maxlength: 60, autocomplete: 'off', placeholder: 'z. B. Leonie' });
  const ok = await openDialog({
    title: 'Stornierung anfragen',
    body: h('div', { class: 'form-grid' },
      h('p', null, `Die Stunde von ${b.rider_name} beginnt in weniger als 24 Stunden. Kim muss die Stornierung bestätigen.`),
      field('Kann jemand anderes reiten? (freiwillig)', name, `Trag den Namen ein. Reitet die Person auch am Schlosshof, trägt Kim sie ein und ${b.rider_name} wird ausgetragen.`)),
    actions: [{ label: 'Abbrechen', class: 'ghost', value: false }, { label: 'Stornierung anfragen', class: 'danger', onClick: async () => {
      const sub = name.value.trim();
      const res = await rpc('family_cancel', { p_token: token, p_booking: b.id });
      if (sub && res === 'angefragt') {
        try { await rpc('family_cancel_reply', { p_token: token, p_booking: b.id, p_kind: 'vorschlag', p_rider: null, p_name: sub, p_text: null }); } catch { toast('Angefragt. Der Name kam nicht an, bitte trag ihn unter „Gebucht“ noch einmal ein.'); return true; }
      }
      toast(res === 'storniert' ? 'Stunde storniert.' : 'Anfrage an Kim gesendet.');
      return true;
    } }],
  });
  if (ok === true) load();
}

async function cancel(b, btn) {
  const late = !b.can_cancel_free;
  if (late) { cancelLate(b); return; }
  const ok = await confirmDialog('Stunde stornieren', `Möchtest du die Stunde von ${b.rider_name} am ${fmt.when(b.starts_at)} stornieren?`, 'Stunde stornieren', true);
  if (!ok) return;
  const res = await run(btn, () => rpc('family_cancel', { p_token: token, p_booking: b.id }));
  if (res === 'storniert') toast('Stunde storniert.');
  if (res === 'angefragt') toast('Anfrage an Kim gesendet.');
  if (res) load();
}

async function cancelCard(b, card, ci, btn) {
  const early = new Date(ci.cancel_until) > new Date();
  const ok = await confirmDialog('Kartenstunde absagen',
    early
      ? `Stunde von ${b.rider_name} am ${fmt.when(b.starts_at)} absagen? Die Stunde bleibt auf deiner ${card.label} – du kannst dafür einen anderen Termin buchen.`
      : `Die Stunde von ${b.rider_name} am ${fmt.when(b.starts_at)} ist kurzfristig. Der Platz wird für andere frei. Bucht ihn noch jemand anderes, wird bei dir nichts abgezogen. Bucht ihn niemand, wird die Stunde auf deiner Karte abgestempelt.`,
    'Absagen', true);
  if (!ok) return;
  const res = await run(btn, () => rpc('family_cancel', { p_token: token, p_booking: b.id }), 'Abgesagt – der Platz ist jetzt für andere frei.');
  if (res) load();
}

async function withdraw(b, btn) {
  const r = await run(btn, () => rpc('family_withdraw_cancel', { p_token: token, p_booking: b.id }), 'Anfrage zurückgezogen. Die Stunde bleibt gebucht.');
  if (r !== undefined) load();
}

// ---------------------------------------------------------------- Reitstundenkarten (vorab bezahlte Stunden)
const savingOf = (p) => {
  const n = p.normal_price_euro != null ? Number(p.normal_price_euro) : null;
  return n != null && n > Number(p.price_euro) ? { normal: n, save: n - Number(p.price_euro) } : null;
};
function productCard(p) {
  const s = savingOf(p);
  return h('article', { class: 'card compact' },
    h('div', { class: 'spread' },
      h('div', null, h('strong', null, p.label), h('p', { class: 'small' }, `${p.lessons} × ${p.type_label}`)),
      h('div', { style: { textAlign: 'right' } },
        s ? h('p', { class: 'small muted' }, h('s', null, fmt.euro(s.normal))) : null,
        h('strong', { class: 'price' }, fmt.euro(p.price_euro)))),
    s ? h('p', null, h('span', { class: 'pill free' }, `Du sparst ${fmt.euro(s.save)} (${Math.round((s.save / s.normal) * 100)} %)`)) : null,
    p.description ? h('p', { class: 'small' }, p.description) : null,
    h('button', { class: 'primary block', type: 'button', onclick: () => buyCardFlow(p) }, `${p.label} anfragen`));
}
function viewCards() {
  return [
    h('h1', null, 'Karten'),
    switcher('Karten anzeigen', [['meine', 'Meine Karten'], ['moeglich', 'Mögliche Karten']], cardView, (v) => { cardView = v; }),
    giftList(),
    cardView === 'meine' ? viewMyCards() : viewOfferedCards(),
    giftWishCard(),
  ];
}

// ---------------------------------------------------------------- Gutschein: Link verschicken, Beschenkte müssen nichts einlösen
const giftUrl = (link, id) => `${new URL('../gutschein/', import.meta.url).href}#${link}${id ? `.${id}` : ''}`;
function giftWishCard() {
  if (!state.riders.length) return null;
  return h('article', { class: 'card highlight', id: 'gift-card' },
    h('div', { class: 'bonus' }, icon('gift'), 'Reitgutschein wünschen'),
    h('p', null, 'Zum Geburtstag oder zu Weihnachten: Schick Oma, Opa oder Freunden einen Link. Sie suchen eine Reitstunde, eine Karte oder einen eigenen Betrag aus und bezahlen, ganz ohne App.'),
    h('button', { class: 'primary block', type: 'button', onclick: giftDialog }, 'Gutschein-Link verschicken'));
}
// Alle Gutscheine klein mit Stempel; eingelöste bleiben 12 Monate stehen
function giftList() {
  const list = state.account?.gifts || [];
  if (!list.length) return null;
  const line = (g) => giftMini(g, {
    note: g.status === 'offen' ? 'Du kannst schon Termine buchen. Sobald Kim das Geld hat, werden sie damit bezahlt.'
      : Number(g.left) > 0 ? 'Wird beim Buchen von allein abgezogen.' : null,
    big: g.status === 'offen' ? null : h('a', { class: 'btn-link', href: giftUrl(g.link, g.id), target: '_blank', rel: 'noopener' }, 'Zum Ausdrucken öffnen') });
  const old = list.filter((g) => g.done || g.refunded); const now = list.filter((g) => !old.includes(g));
  return h('article', { class: 'card', id: 'gift-list' }, h('h2', null, 'Deine Gutscheine'), now.map(line),
    old.length ? h('details', { open: !now.length }, h('summary', null, 'Schon eingelöst'), old.map(line)) : null);
}
function giftDialog() {
  const who = h('select', { onchange: () => show() }, state.riders.map((r) => h('option', { value: r.id }, r.first_name)));
  const box = h('div', { class: 'stack' });
  async function show() {
    const id = who.value;
    clear(box, h('p', { class: 'small' }, 'Link wird geholt …'));
    let url;
    try { url = giftUrl(await rpc('family_gift_link', { p_token: token, p_rider: id })); } catch (e) { clear(box, h('p', { class: 'error' }, e.message)); return; }
    if (who.value !== id) return;
    const text = `Reitgutschein für ${riderName(id)}: Hier kannst du ganz einfach eine Reitstunde am Schlosshof verschenken.`;
    clear(box,
      h('a', { class: 'btn-link', href: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Mit WhatsApp schicken'),
      navigator.share ? h('button', { class: 'block', type: 'button', onclick: () => navigator.share({ title: 'Reitgutschein', text, url }).catch(() => {}) }, 'Anders schicken') : null,
      h('button', { class: 'block', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Link kopiert.'); } catch { toast('Kopieren hat nicht geklappt. Bitte nimm einen anderen Knopf.'); } } }, 'Link kopieren'),
      h('p', { class: 'small' }, `Wer den Link hat, sieht nur den Vornamen ${riderName(id)} und die Preise. Er gilt etwa ein halbes Jahr, und du kannst ihn an mehrere Leute schicken.`),
      h('button', { class: 'small ghost', type: 'button', onclick: async (e) => {
        const btn = e.currentTarget;
        if (!(await confirmDialog('Link abschalten?', 'Dann kann niemand mehr über diesen Link etwas schenken. Schon bezahlte Gutscheine bleiben gültig.', 'Abschalten', true))) return;
        if (await run(btn, async () => { await rpc('family_gift_link_off', { p_token: token, p_rider: id }); return true; }, 'Der Link gilt nicht mehr.')) btn.closest('dialog')?.close();
      } }, 'Verschickten Link abschalten'));
  }
  openDialog({ title: 'Gutschein-Link verschicken', body: h('div', { class: 'stack' },
    state.riders.length > 1 ? field('Für wen ist das Geschenk?', who) : h('p', null, `Ein Geschenk für ${state.riders[0].first_name}`), box),
  actions: [{ label: 'Schließen', class: 'ghost' }] });
  show();
}

function viewMyCards() {
  if (cards().length) return cards().map(riderCardView);
  return [
    empty('Du hast gerade keine Karte.'),
    h('button', { class: 'primary block', type: 'button', onclick: () => { cardView = 'moeglich'; render(); window.scrollTo(0, 0); } }, 'Mögliche Karten ansehen'),
  ];
}

// Nur Karten, die Kim in der Verwaltung angelegt und freigegeben hat
function viewOfferedCards() {
  const products = state.card_products || [];
  return [
    products.length
      ? [h('p', { class: 'muted' }, `Mit einer Karte bekommst du mehrere Stunden auf einmal. Frag sie hier an, Kim schaltet sie dir frei. Deine Termine kannst du gleich reservieren. ${payAtKim()}`), products.map(productCard)]
      : empty('Gerade bietet Kim keine Karten an.'),
  ];
}

function cardLine(b) {
  if (b.status === 'storniert') {
    return { zurueck: 'abgesagt – nicht abgezogen', offen: 'kurzfristig abgesagt – wartet, ob jemand anderes den Platz bucht', verfallen: 'kurzfristig abgesagt, niemand nachgerückt – abgestempelt' }[b.card_credit] || 'abgesagt';
  }
  if (b.is_future) return 'gebucht';
  if (b.no_charge) return 'nicht abgezogen';
  return { war_da: 'stattgefunden – abgestempelt', war_nicht_da: 'nicht da gewesen – abgestempelt' }[b.attendance] || 'Kim stempelt noch ab';
}

function riderCardView(c) {
  const s = c.summary;
  // Nummerierte Felder; genommene Stunden bekommen das Schlosshof-Logo als Stempel
  const boxes = Array.from({ length: s.total }, (_, i) => h('div', {
    class: i < s.used ? 'lesson-box done' : (i < s.used + s.booked + s.waiting ? 'lesson-box booked' : 'lesson-box'), 'aria-hidden': 'true',
  }, i < s.used ? h('img', { src: LOGO, alt: '' }) : String(i + 1)));
  const product = (state.card_products || []).find((p) => p.id === c.product_id);
  const usedUp = s.used >= s.total;
  const untouched = !c.paid && !Number(c.paid_euro) && s.available === s.total;
  return h('article', { class: 'card' },
    h('div', { class: 'spread' },
      h('div', null, h('h2', null, `${c.label} – ${riderName(c.rider_id)}`),
        h('p', { class: 'small' }, `seit ${fmt.short(c.created_at)} · ${fmt.euro(c.price_euro)}${Number(c.discount_pct) ? ` (${Number(c.discount_pct)} % Stammkunden-Rabatt)` : ''}`))),
    c.prepaid ? null : waiting(c) ? h('div', null, h('span', { class: 'pill asked' }, 'Angefragt'), h('p', { class: 'small' }, 'Kim schaltet deine Karte noch frei. Deine Termine sind so lange für dich reserviert.'))
      : usedUp ? null : h('div', null, h('span', { class: 'pill free' }, 'Freigeschaltet')),
    [
      h('div', { class: 'lesson-boxes', role: 'img', 'aria-label': `${s.used} von ${s.total} Stunden genommen` }, boxes),
      h('p', null, h('strong', null, `${s.used} von ${s.total} genommen`), ` · ${s.booked} gebucht${s.waiting ? ` · ${s.waiting} kurzfristig abgesagt` : ''} · ${s.available} noch frei`),
      s.available ? h('button', { class: 'primary block', type: 'button', onclick: () => bookWithCardFlow(c) }, `Termine buchen (noch ${s.available} frei)`) : null,
      usedUp && !c.prepaid ? h('p', { class: 'pay' }, 'Diese Karte ist aufgebraucht. Für weitere Stunden frag einfach eine neue Karte an.') : null,
      usedUp && product ? h('button', { class: 'block', type: 'button', onclick: () => buyCardFlow(product) }, `Neue ${product.label} anfragen`) : null,
      c.bookings.length ? h('ul', { class: 'plain small' }, c.bookings.map((b) => h('li', null, `${fmt.when(b.starts_at)} – ${cardLine(b)}`))) : null,
      payBadge(c),
      untouched ? h('button', {
        class: 'small ghost', type: 'button',
        onclick: async (e) => {
          const btn = e.currentTarget;
          if (!(await confirmDialog('Anfrage zurückziehen', `Möchtest du die ${c.label} doch nicht? Es ist noch kein Termin gebucht.`, 'Anfrage zurückziehen', true))) return;
          const r = await run(btn, () => rpc('family_withdraw_card', { p_token: token, p_card: c.id }), 'Anfrage zurückgezogen.');
          if (r !== undefined) load();
        },
      }, 'Anfrage zurückziehen') : null,
    ],
  );
}

async function buyCardFlow(p) {
  const riders = state.riders;
  const riderSel = h('select', null, riders.map((r) => h('option', { value: r.id }, r.first_name)));
  let cardId = null;
  const ok = await openDialog({
    title: `${p.label} anfragen`,
    body: h('div', { class: 'stack' },
      h('p', null, `${p.lessons} × ${p.type_label} für `, h('strong', null, fmt.euro(p.price_euro)),
        savingOf(p) ? ` statt ${fmt.euro(savingOf(p).normal)} – du sparst ${fmt.euro(savingOf(p).save)}.` : '.'),
      p.description ? h('p', { class: 'small' }, p.description) : null,
      riders.length > 1 ? field('Für wen?', riderSel) : h('p', null, `Für ${riders[0]?.first_name || ''}`),
      h('p', { class: 'small' }, `Danach wählst du gleich deine Termine, sie werden für dich reserviert. Kim schaltet deine Karte frei. ${payAtKim()}`),
      h('p', { class: 'small' }, `Absagen: bis ${fmt.minutes(p.card_cancel_min)} vor Beginn wird nichts abgezogen. Später nur dann nicht, wenn jemand anderes den Platz noch bucht.`)),
    actions: [
      { label: 'Abbrechen', class: 'ghost', value: false },
      {
        label: 'Karte anfragen', class: 'primary',
        onClick: async () => { cardId = await rpc('family_buy_card', { p_token: token, p_product: p.id, p_rider: riderSel.value }); return true; },
      },
    ],
  });
  if (ok === true) { tab = 'karte'; cardView = 'meine'; await load(); window.scrollTo(0, 0); toast('Karte angefragt. Kim schaltet sie dir frei.');
    const c = cards().find((x) => x.id === cardId);
    if (c && !document.querySelector('dialog[open]')) bookWithCardFlow(c);
  }
}

// Rhythmus aus den schon gebuchten Terminen der Karte vorschlagen, sonst alle freien Termine zeigen
function bookWithCardFlow(c) {
  const free = (state.slots || []).filter((s) => s.lesson_type_id === c.lesson_type_id && s.free > 0 && s.bookable && !(s.my_rider_ids || []).includes(c.rider_id) && allowed(s, c.rider_id));
  if (!free.length) { toast('Gerade sind keine passenden Termine frei.'); return; }
  const lastBooked = last(c.bookings.filter((b) => b.status !== 'storniert'));
  const slot = lastBooked ? free.find((s) => slotKey(s.starts_at) === slotKey(lastBooked.starts_at)) : null;
  planDialog({ typeId: c.lesson_type_id, slot, card: c });
}

// ---------------------------------------------------------------- Terminwunsch
function optionInputs(count = 3) {
  const inputs = Array.from({ length: count }, () => h('input', { type: 'datetime-local', step: 900 }));
  const node = h('div', { class: 'stack' }, inputs.map((inp, i) => field(`Termin ${i + 1}${i === 0 ? '' : ' (optional)'}`, inp)));
  return { node, values: () => inputs.map((i) => fromLocalInput(i.value)).filter(Boolean) };
}

function viewWish() {
  const open = (state.requests || []).find((r) => r.status === 'offen');
  const closed = (state.requests || []).filter((r) => r.status !== 'offen');
  return [
    h('h1', null, 'Terminwunsch'),
    open ? openWishCard(open) : wishForm(),
    closed.length ? [h('h2', { class: 'day-label' }, 'Letzte Wünsche'), closed.map((r) => h('article', { class: 'card compact' },
      h('div', { class: 'spread' }, h('strong', null, `${r.rider_name} · ${r.type_label}`),
        r.status === 'angenommen' ? h('span', { class: 'pill free' }, 'Angenommen') : h('span', { class: 'pill full' }, 'Abgelehnt')),
      r.booked_start ? h('p', { class: 'small' }, `Gebucht: ${fmt.when(r.booked_start)}`) : null,
    ))] : null,
  ];
}

function wishForm() {
  if (!state.riders.length) return empty('In deinem Konto ist noch niemand zum Reiten eingetragen.');
  const rider = h('select', null, state.riders.map((r) => h('option', { value: r.id }, r.first_name)));
  const types = state.lesson_types || [];
  const type = h('select', null, types.map((t) => h('option', { value: t.id }, `${t.label} (${fmt.euro(t.price_euro)})`)));
  const durations = [30, 45, 60, 90, 120];
  const duration = h('select', null, durations.map((d) => h('option', { value: d }, fmt.minutes(d))));
  const syncDuration = () => {
    const t = types.find((x) => x.id === type.value);
    if (t) {
      if (!durations.includes(t.duration_min)) duration.appendChild(h('option', { value: t.duration_min }, fmt.minutes(t.duration_min)));
      duration.value = String(t.duration_min);
    }
  };
  type.addEventListener('change', syncDuration);
  syncDuration();
  const opts = optionInputs(3);
  const msg = h('textarea', { maxlength: 500, placeholder: 'z. B. „Am liebsten nachmittags"' });
  const err = h('p', { class: 'error hidden', role: 'alert' });
  const btn = h('button', { class: 'primary block', type: 'submit' }, 'Wunsch senden');
  return h('form', {
    id: 'wish-form', class: 'card',
    onsubmit: async (e) => {
      e.preventDefault();
      err.classList.add('hidden');
      const options = opts.values();
      if (!options.length) { err.textContent = 'Bitte mindestens einen Termin angeben.'; err.classList.remove('hidden'); return; }
      btn.disabled = true;
      try {
        await rpc('family_create_request', {
          p_token: token, p_rider: rider.value, p_lesson_type: type.value,
          p_duration_min: Number(duration.value), p_options: options, p_message: msg.value || null,
        });
        toast('Wunsch an Kim gesendet.');
        await load();
      } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); } finally { btn.disabled = false; }
    },
  },
    h('p', null, 'Du hättest gern eine Stunde zu einer anderen Zeit? Nenne Kim bis zu drei Termine, die dir passen.'),
    field('Wer reitet?', rider),
    h('div', { class: 'two' }, field('Art der Stunde', type), field('Dauer', duration)),
    opts.node,
    field('Nachricht an Kim (optional)', msg),
    err, btn,
  );
}

function openWishCard(r) {
  const lastP = last(r.proposals);
  const ourTurn = lastP && lastP.by === 'owner';
  const thread = h('div', { class: 'thread' }, (r.proposals || []).map((p) => h('div', { class: p.by === 'familie' ? 'bubble me' : 'bubble' },
    h('p', { class: 'who' }, p.by === 'familie' ? 'Dein Vorschlag' : 'Kims Vorschlag'),
    h('ul', null, p.options.map((o) => h('li', null, fmt.when(o)))),
    p.message ? h('p', null, p.message) : null,
  )));
  const actions = ourTurn
    ? h('div', { class: 'stack' },
        lastP.options.map((o) => h('button', { class: 'primary block', type: 'button', onclick: (e) => respond(r, 'annehmen', e.currentTarget, o) }, `${fmt.when(o)} annehmen`)),
        h('button', { class: 'block', type: 'button', onclick: () => counter(r) }, 'Andere Termine vorschlagen'),
        h('button', { class: 'danger block', type: 'button', onclick: (e) => withdrawWish(r, e.currentTarget) }, 'Wunsch zurückziehen'))
    : h('div', { class: 'stack' },
        h('p', { class: 'pill warn' }, 'Wartet auf Antwort von Kim'),
        h('button', { class: 'danger small', type: 'button', onclick: (e) => withdrawWish(r, e.currentTarget) }, 'Wunsch zurückziehen'));
  return h('article', { class: 'card' },
    h('h2', null, `${r.rider_name} · ${r.type_label}`),
    h('p', { class: 'small' }, `Dauer: ${fmt.minutes(r.duration_min)}`),
    thread,
    actions,
  );
}

async function respond(r, action, btn, chosen, options, message) {
  const res = await run(btn, () => rpc('family_respond_request', {
    p_token: token, p_request: r.id, p_action: action, p_chosen: chosen || null,
    p_options: options || null, p_message: message || null,
  }));
  if (res) {
    toast(action === 'annehmen' ? 'Termin angenommen und gebucht.' : action === 'ablehnen' ? 'Wunsch zurückgezogen.' : 'Vorschlag gesendet.');
    load();
  }
  return res;
}

async function withdrawWish(r, btn) {
  if (!(await confirmDialog('Wunsch zurückziehen', 'Möchtest du diesen Terminwunsch zurückziehen?', 'Wunsch zurückziehen', true))) return;
  respond(r, 'ablehnen', btn);
}

function counter(r) {
  const opts = optionInputs(3);
  const msg = h('textarea', { maxlength: 500 });
  openDialog({
    title: 'Andere Termine vorschlagen',
    body: h('div', { class: 'stack' }, opts.node, field('Nachricht (optional)', msg)),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Vorschlag senden', class: 'primary',
        onClick: async () => {
          const options = opts.values();
          if (!options.length) throw new Error('Bitte mindestens einen Termin angeben.');
          await rpc('family_respond_request', { p_token: token, p_request: r.id, p_action: 'gegenvorschlag', p_options: options, p_message: msg.value || null });
          toast('Vorschlag gesendet.');
          load();
          return true;
        },
      },
    ],
  });
}

// Minimal-Standardwert für Terminfelder: morgen 15:00
export function defaultOptionTime() {
  const d = new Date(Date.now() + 864e5); d.setHours(15, 0, 0, 0); return toLocalInput(d);
}
