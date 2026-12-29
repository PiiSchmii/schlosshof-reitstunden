// Familien-Ansicht: freie Termine, buchen, stornieren, Reitstundenkarten, Terminwünsche
import { rpc, session, setUnauthorizedHandler } from './api.js';
import {
  LOGO, h, clear, icon, fmt, relDay, groupByDay, toast, openDialog, confirmDialog, run, field, empty,
  toLocalInput, fromLocalInput, priceWithRewards, cancelThread,
} from './ui.js';
import { pushControls, canOfferPush } from './push.js';
import { calendarView, dayList, savedView, saveView, startOfDay } from './calendar.js';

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
    if (!state.pending) { announceCancel(); announceFreed(); }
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
    h('main', null, viewAnnouncements(), content),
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
      h('button', { class: 'block', type: 'button', onclick: renameDialog }, 'Name ändern'),
      h('p', { class: 'small' }, 'Kommt eine Person dazu, reitet jemand nicht mehr mit oder stimmt das Alter nicht? Dann sag bitte Kim Bescheid.')),
    h('article', { class: 'card', id: 'push-card' },
      h('h2', null, 'Mitteilungen aufs Handy'), familyPush()),
    h('article', { class: 'card' },
      h('h2', null, 'Auf einem zweiten Gerät anmelden'),
      h('p', null, 'Öffne die App auf dem anderen Gerät und melde dich mit deinem Namen und deinem persönlichen Code an. Du siehst dort dieselben Buchungen und Karten.'),
      h('p', { class: 'small' }, 'Code vergessen? Kim kann ihn dir noch einmal schicken.')),
    h('button', { class: 'block', type: 'button', onclick: logout }, 'Auf diesem Gerät abmelden'),
  ];
}

const familyPush = () => pushControls({ role: 'family', token, hint: 'Du bekommst eine Mitteilung, wenn Kim auf eine Stornierung oder einen Terminwunsch antwortet, eine Stunde absagt oder verschiebt oder deine Karte bestätigt.' });

// Einmaliger Hinweis bei den Terminen, bis eingeschaltet oder weggetippt
const PUSH_HINT_KEY = 'schlosshof.pushHint';
function pushHint() {
  if (localStorage.getItem(PUSH_HINT_KEY) || !canOfferPush()) return null;
  const done = () => localStorage.setItem(PUSH_HINT_KEY, '1');
  return h('article', { class: 'card compact' },
    h('strong', null, 'Mitteilungen aufs Handy?'),
    h('p', { class: 'small' }, 'Dann erfährst du sofort, wenn Kim dir antwortet oder eine Stunde ausfällt.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: () => { done(); tab = 'konto'; render(); document.querySelector('#push-card')?.scrollIntoView({ block: 'center' }); } }, 'Einschalten'),
      h('button', { class: 'ghost small', type: 'button', onclick: () => { done(); render(); } }, 'Nicht jetzt')));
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
      h('p', { class: 'small' }, 'Kommt eine Person dazu oder reitet jemand nicht mehr mit? Dann sag bitte Kim Bescheid.')),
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
const usableCards = (typeId) => cards().filter((c) => c.paid && c.lesson_type_id === typeId && c.summary.available > 0);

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

function calItems() {
  const slots = state.slots || [];
  const ids = new Set(slots.map((s) => s.id));
  const items = slots.map((s) => ({
    id: s.id, start: s.starts_at, end: s.ends_at, kind: 'slot', ref: s,
    title: s.type_label,
    color: (s.my_rider_ids || []).length ? 'mine' : (s.free > 0 && s.bookable ? 'free' : 'full'),
  }));
  // Eigene Stunden, die nicht (mehr) in der Liste der freien Termine stehen (z. B. Terminwunsch, vergangen)
  const extra = new Map();
  (state.bookings || []).filter((b) => b.status !== 'storniert' && !ids.has(b.slot_id)).forEach((b) => {
    if (!extra.has(b.slot_id)) extra.set(b.slot_id, { id: b.slot_id, start: b.starts_at, end: b.ends_at, kind: 'own', title: b.type_label, color: 'mine', refs: [] });
    extra.get(b.slot_id).refs.push(b);
  });
  return items.concat([...extra.values()]);
}

function calDetail(it) {
  const mineBookings = (state.bookings || []).filter((b) => b.slot_id === it.id && b.status !== 'storniert');
  if (it.kind === 'own') return mineBookings.map(bookingCard);
  return [slotCard(it.ref), mineBookings.map(bookingCard)];
}

function viewSlots() {
  const head = h('div', { class: 'section-head' }, h('h1', null, 'Termine'));
  if (!state.riders.length) return [head, empty('In deinem Konto ist noch niemand zum Reiten eingetragen. Bitte sag Kim Bescheid.')];
  const items = calItems();
  return [head, pushHint(),
    items.length ? null : h('p', { class: 'muted' }, 'Gerade sind keine Termine eingestellt. Schau bald wieder vorbei!'),
    calendarView({
      items, view: cal.view, cursor: cal.cursor, selected: cal.selected,
      legend: [{ color: 'free', label: 'frei' }, { color: 'full', label: 'ausgebucht' }, { color: 'mine', label: 'von dir gebucht' }],
      onChange: (next) => { Object.assign(cal, next); saveView(CAL_KEY, cal.view); render(); },
      dayDetail: (date, list) => dayList(list, calDetail),
    })];
}

function slotCard(s) {
  const mine = s.my_rider_ids || [];
  const remaining = state.riders.filter((r) => !mine.includes(r.id));
  const offers = s.offers || [];
  let action = null;
  if (remaining.length) {
    if (s.free <= 0) action = h('button', { class: 'block', disabled: true }, 'Ausgebucht');
    else if (!s.bookable) action = h('button', { class: 'block', disabled: true }, 'Buchung geschlossen');
    else action = h('button', { class: 'primary block', type: 'button', onclick: (e) => bookFlow(s, remaining, e.currentTarget) }, 'Stunde buchen');
  }
  const cardButtons = s.free > 0 && s.bookable
    ? usableCards(s.lesson_type_id).filter((c) => !mine.includes(c.rider_id)).map((c) => h('button', {
        class: 'block', type: 'button',
        onclick: async (e) => {
          if (!(await confirmDialog('Mit Karte buchen', `${riderName(c.rider_id)}: ${s.type_label} am ${fmt.when(s.starts_at)} mit der ${c.label} buchen? Danach ist auf der Karte noch ${c.summary.available - 1} Stunde(n) frei.`, 'Mit Karte buchen'))) return;
          const r = await run(e.currentTarget, () => rpc('family_book_card', { p_token: token, p_card: c.id, p_slot: s.id }), 'Mit Karte gebucht.');
          if (r !== undefined) load();
        },
      }, `Mit Karte buchen (${riderName(c.rider_id)}, noch ${c.summary.available} frei)`))
    : [];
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
  const pays = results.map((r) => {
    const p = priceWithRewards(slot.price_euro, [r.last_minute_reward]);
    return p.discounted ? `${riderName(r.id)} zahlt für diese Stunde nur ${fmt.euro(p.final)} statt ${fmt.euro(p.base)}.` : null;
  }).filter(Boolean);
  if (bonuses.length) {
    await openDialog({
      title: 'Gebucht – mit Bonus!',
      body: h('div', { class: 'stack' }, bonuses.map((b) => h('div', { class: 'bonus' }, icon('gift'), b)),
        pays.map((t) => h('p', { class: 'pay' }, h('strong', null, t))),
        h('p', { class: 'small' }, 'Kim löst den Bonus vor Ort für dich ein.')),
      actions: [{ label: 'Super', class: 'primary' }],
    });
  } else toast(results.length > 1 ? 'Stunden gebucht.' : 'Stunde gebucht.');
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
      ? [cases().filter((c) => c.outcome === 'storniert' && c.is_future).map(cancelledCaseCard),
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
  if (card) {
    rewards.push(h('p', null, h('span', { class: 'pill info' }, `Mit ${card.label} gebucht`)));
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
    if (!b.is_future) status = { war_da: h('span', { class: 'pill free' }, 'Stattgefunden – abgestempelt'), war_nicht_da: h('span', { class: 'pill info' }, 'Nicht stattgefunden – nicht abgezogen'), offen: h('span', { class: 'pill full' }, 'Kim stempelt die Stunde noch ab') }[b.attendance] || null;
  } else if (b.is_future) {
    if (b.status === 'storno_angefragt') {
      status = h('span', { class: 'pill warn' }, 'Stornierung angefragt – Kim entscheidet');
      actions = [cc ? caseThread(cc) : null, h('div', { class: 'row' },
        cc ? h('button', { class: 'small', type: 'button', onclick: () => caseTextDialog(b) }, 'Nachricht schreiben') : null,
        h('button', { class: 'small', type: 'button', onclick: (e) => withdraw(b, e.currentTarget) }, 'Anfrage zurückziehen'))];
    } else if (cc && cc.outcome !== 'kommt') {
      [status, actions] = casePart(b, cc, pay.final);
    } else if (b.can_cancel_free) {
      actions = h('button', { class: 'danger small', type: 'button', onclick: (e) => cancel(b, e.currentTarget) }, 'Stunde stornieren');
    } else {
      actions = h('div', { class: 'stack', style: { gap: '6px' } },
        h('button', { class: 'danger small', type: 'button', onclick: (e) => cancel(b, e.currentTarget) }, 'Stornierung anfragen'),
        h('p', { class: 'small' }, 'Weniger als 24 Stunden vorher: Kim muss zustimmen.'));
    }
  } else if (cc && cc.outcome === 'bezahlen') {
    [status, actions] = casePart(b, cc, pay.final);
  } else {
    status = {
      war_da: h('span', { class: 'pill free' }, 'War da'),
      war_nicht_da: h('span', { class: 'pill full' }, 'Nicht da gewesen'),
      offen: h('span', { class: 'pill full' }, 'Teilnahme wird noch bestätigt'),
    }[b.attendance];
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
    ersatz: `${c.sub_name || 'Jemand anderes'} übernimmt die Reitstunde${c.orig_name ? ` von ${c.orig_name}` : ''}.`,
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
      h('p', { class: 'small' }, 'Kim schaut, ob das passt, und bestätigt es dir hier.')),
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
          ? h('p', { class: c.outcome === 'bezahlen' ? 'result pay-due' : 'result' }, h('strong', null, caseResult(c, b ? priceWithRewards(b.price_euro, [b.last_minute_reward]).final : null)))
          : h('p', null, m.kind === 'ablehnung' ? 'Kim hat die Stornierung abgelehnt. Bitte antworte, wie es weitergeht.' : 'Kim hat dir geschrieben.'),
        m.body ? h('div', { class: 'bubble' }, h('p', { class: 'who' }, 'Kim'), h('p', { class: 'pre' }, m.body)) : null);
    })),
    actions: [
      { label: 'Schließen', class: 'ghost' },
      { label: 'Ansehen', class: 'primary', onClick: () => { tab = 'meine'; bookedView = 'gebucht'; render(); window.scrollTo(0, 0); } },
    ],
  });
}

async function cancel(b, btn) {
  const late = !b.can_cancel_free;
  const ok = await confirmDialog(
    late ? 'Stornierung anfragen' : 'Stunde stornieren',
    late ? `Die Stunde von ${b.rider_name} beginnt in weniger als 24 Stunden. Kim muss die Stornierung bestätigen.`
         : `Möchtest du die Stunde von ${b.rider_name} am ${fmt.when(b.starts_at)} stornieren?`,
    late ? 'Stornierung anfragen' : 'Stunde stornieren', true);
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
    cardView === 'meine' ? viewMyCards() : viewOfferedCards(),
  ];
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
      ? [h('p', { class: 'muted' }, 'Mit einer Karte bezahlst du mehrere Stunden im Voraus. Die Termine buchst du selbst oder machst sie mit Kim aus.'), products.map(productCard)]
      : empty('Gerade bietet Kim keine Karten an.'),
  ];
}

function cardLine(b) {
  if (b.status === 'storniert') {
    return { zurueck: 'abgesagt – nicht abgezogen', offen: 'kurzfristig abgesagt – wartet, ob jemand anderes den Platz bucht', verfallen: 'kurzfristig abgesagt, niemand nachgerückt – abgestempelt' }[b.card_credit] || 'abgesagt';
  }
  if (b.is_future) return 'gebucht';
  return { war_da: 'stattgefunden – abgestempelt', war_nicht_da: 'nicht stattgefunden – nicht abgezogen' }[b.attendance] || 'Kim stempelt noch ab';
}

function riderCardView(c) {
  const s = c.summary;
  // Nummerierte Felder; genommene Stunden bekommen das Schlosshof-Logo als Stempel
  const boxes = Array.from({ length: s.total }, (_, i) => h('div', {
    class: i < s.used ? 'lesson-box done' : (i < s.used + s.booked + s.waiting ? 'lesson-box booked' : 'lesson-box'), 'aria-hidden': 'true',
  }, i < s.used ? h('img', { src: LOGO, alt: '' }) : String(i + 1)));
  const product = (state.card_products || []).find((p) => p.id === c.product_id);
  const usedUp = c.paid && s.used >= s.total;
  return h('article', { class: 'card' },
    h('div', { class: 'spread' },
      h('div', null, h('h2', null, `${c.label} – ${riderName(c.rider_id)}`),
        h('p', { class: 'small' }, `${c.paid ? 'seit' : 'angefragt am'} ${fmt.short(c.created_at)} · ${fmt.euro(c.price_euro)}`)),
      c.paid ? h('span', { class: 'pill free' }, 'bestätigt') : h('span', { class: 'pill warn' }, 'wartet auf Kim')),
    c.paid ? [
      h('div', { class: 'lesson-boxes', role: 'img', 'aria-label': `${s.used} von ${s.total} Stunden genommen` }, boxes),
      h('p', null, h('strong', null, `${s.used} von ${s.total} genommen`), ` · ${s.booked} gebucht${s.waiting ? ` · ${s.waiting} kurzfristig abgesagt` : ''} · ${s.available} noch frei`),
      s.available ? h('button', { class: 'primary block', type: 'button', onclick: () => bookWithCardFlow(c) }, `Termine buchen (noch ${s.available} frei)`) : null,
      usedUp ? h('p', { class: 'pay' }, 'Diese Karte ist aufgebraucht. Für weitere Stunden einfach eine neue Karte anfragen.') : null,
      usedUp && product ? h('button', { class: 'block', type: 'button', onclick: () => buyCardFlow(product) }, `Neue ${product.label} anfragen`) : null,
      c.bookings.length ? h('ul', { class: 'plain small' }, c.bookings.map((b) => h('li', null, `${fmt.when(b.starts_at)} – ${cardLine(b)}`))) : null,
    ] : [
      h('p', { class: 'pay' }, 'Bitte ', h('strong', null, fmt.euro(c.price_euro)), ' bei Kim bezahlen. Sobald Kim die Karte bestätigt, kannst du hier die Termine buchen.'),
      h('button', {
        class: 'small ghost', type: 'button',
        onclick: async (e) => {
          if (!(await confirmDialog('Anfrage zurückziehen', `Anfrage für ${c.label} zurückziehen?`, 'Zurückziehen', true))) return;
          const r = await run(e.currentTarget, () => rpc('family_withdraw_card', { p_token: token, p_card: c.id }), 'Anfrage zurückgezogen.');
          if (r !== undefined) load();
        },
      }, 'Anfrage zurückziehen'),
    ],
  );
}

async function buyCardFlow(p) {
  const riders = state.riders;
  const riderSel = h('select', null, riders.map((r) => h('option', { value: r.id }, r.first_name)));
  const ok = await openDialog({
    title: `${p.label} anfragen`,
    body: h('div', { class: 'stack' },
      h('p', null, `${p.lessons} × ${p.type_label} für `, h('strong', null, fmt.euro(p.price_euro)),
        savingOf(p) ? ` statt ${fmt.euro(savingOf(p).normal)} – du sparst ${fmt.euro(savingOf(p).save)}.` : '.'),
      p.description ? h('p', { class: 'small' }, p.description) : null,
      riders.length > 1 ? field('Für wen?', riderSel) : h('p', null, `Für ${riders[0]?.first_name || ''}`),
      h('p', { class: 'small' }, 'Kim bekommt deine Anfrage. Bezahlt wird bei Kim – sobald sie die Karte bestätigt, kannst du die Termine buchen.'),
      h('p', { class: 'small' }, `Absagen: bis ${fmt.minutes(p.card_cancel_min)} vor Beginn wird nichts abgezogen. Später nur dann nicht, wenn jemand anderes den Platz noch bucht.`)),
    actions: [
      { label: 'Abbrechen', class: 'ghost', value: false },
      {
        label: 'Karte anfragen', class: 'primary',
        onClick: async () => { await rpc('family_buy_card', { p_token: token, p_product: p.id, p_rider: riderSel.value }); return true; },
      },
    ],
  });
  if (ok === true) { tab = 'karte'; cardView = 'meine'; await load(); window.scrollTo(0, 0); toast('Anfrage an Kim geschickt.'); }
}

async function bookWithCardFlow(c) {
  const max = c.summary.available;
  const slots = (state.slots || []).filter((s) => s.lesson_type_id === c.lesson_type_id && s.free > 0 && s.bookable && !(s.my_rider_ids || []).includes(c.rider_id));
  if (!slots.length) { toast('Gerade sind keine passenden Termine frei.'); return; }
  const boxes = slots.map((s) => h('input', { type: 'checkbox', value: s.id }));
  const counter = h('p', { class: 'pill info' });
  const update = () => { counter.textContent = `${boxes.filter((b) => b.checked).length} von höchstens ${max} gewählt`; };
  boxes.forEach((b) => b.addEventListener('change', () => {
    if (boxes.filter((x) => x.checked).length > max) { b.checked = false; toast(`Auf der Karte sind noch ${max} Stunden frei.`); }
    update();
  }));
  update();
  let done = 0;
  const ok = await openDialog({
    title: `Termine buchen – ${riderName(c.rider_id)}`,
    body: h('div', { class: 'stack' },
      h('p', { class: 'small' }, `Mit deiner ${c.label}. Die Termine sind danach fest gebucht.`),
      counter,
      slots.map((s, i) => h('label', { class: 'check' }, boxes[i], `${relDay(s.starts_at)}, ${fmt.range(s.starts_at, s.ends_at)} (${s.free} frei)`))),
    actions: [
      { label: 'Abbrechen', class: 'ghost', value: false },
      {
        label: 'Buchen', class: 'primary',
        onClick: async () => {
          const ids = boxes.filter((b) => b.checked && !b.disabled).map((b) => b.value);
          if (!ids.length) throw new Error('Bitte mindestens einen Termin wählen.');
          for (const id of ids) {
            await rpc('family_book_card', { p_token: token, p_card: c.id, p_slot: id });
            boxes.find((b) => b.value === id).disabled = true; done++;
          }
          return true;
        },
      },
    ],
  });
  if (ok === true || done) { await load(); toast(done === 1 ? 'Termin gebucht.' : `${done} Termine gebucht.`); }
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
