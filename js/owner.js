// Owner-Ansicht (Kim / Pia): Aufgaben, Kalender, Familien, Einstellungen
import { rpc, session, setUnauthorizedHandler } from './api.js';
import {
  h, clear, icon, fmt, relDay, groupByDay, toast, openDialog, confirmDialog, run, field, empty,
  toLocalInput, fromLocalInput, ALLOWED_DISCOUNTS, priceWithRewards, priceLine,
} from './ui.js';

let root;
let token = null;
let state = null;
let tab = 'aufgaben';
let weekStart = mondayOf(new Date());
let loading = false;
let openSlots = new Set();
const askedQuestions = new Set();
const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

function mondayOf(d) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x;
}
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const familyLink = () => `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;

export function startOwner(el) {
  root = el;
  setUnauthorizedHandler(() => { session.clear('owner'); token = null; state = null; renderLogin('Bitte melde dich neu an.'); });
  const s = session.get('owner');
  if (s && s.token) { token = s.token; load(); } else renderLogin();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoRefresh(); });
  setInterval(autoRefresh, 60000);
}

function autoRefresh() {
  if (!token || document.hidden || document.querySelector('dialog[open]')) return;
  load();
}

async function load() {
  if (loading) return;
  loading = true;
  try {
    const [s, pending, prices, cards] = await Promise.all([
      rpc('owner_state', { p_token: token, p_from: weekStart.toISOString(), p_to: addDays(weekStart, 7).toISOString() }),
      rpc('owner_pending_families', { p_token: token }),
      rpc('owner_price_info', { p_token: token }),
      rpc('owner_cards_state', { p_token: token }),
    ]);
    state = s;
    state.pending = pending || [];
    state.cardInfo = cards || { type_rules: [], products: [], cards: [] };
    state.cardByBooking = new Map();
    state.cardInfo.cards.forEach((c) => c.booking_ids.forEach((id) => state.cardByBooking.set(id, c)));
    state.priceInfo = new Map(((prices && prices.bookings) || []).map((x) => [x.booking_id, x]));
    state.slotBase = new Map(((prices && prices.slots) || []).map((x) => [x.slot_id, x.base]));
    render();
    askLastMinute();
  } catch (e) {
    if (!state && token) clear(root, h('div', { class: 'loading' }, h('p', null, e.message)));
    else if (token) toast(e.message);
  } finally { loading = false; }
}

// ---------------------------------------------------------------- Login
function renderLogin(message) {
  const code = h('input', { type: 'password', autocomplete: 'current-password', autocapitalize: 'characters', spellcheck: 'false', required: true });
  const err = h('p', { class: message ? 'error' : 'error hidden', role: 'alert' }, message || '');
  const btn = h('button', { class: 'primary block', type: 'submit' }, 'Anmelden');
  clear(root, h('div', { class: 'login' },
    h('div', { class: 'hero', role: 'img', 'aria-label': 'Pferde auf der Koppel am Schlosshof' }),
    h('div', { class: 'panel' },
      h('div', { class: 'brand' }, h('img', { src: 'assets/logo.png', alt: 'Logo Schlosshof' }),
        h('div', null, h('h1', null, 'Verwaltung'), h('p', null, 'Schlosshof Reitstunden'))),
      h('form', {
        class: 'card',
        onsubmit: async (e) => {
          e.preventDefault(); err.classList.add('hidden'); btn.disabled = true;
          try {
            const res = await rpc('owner_login', { p_code: code.value });
            token = res.token; session.set('owner', { token: res.token, name: res.name });
            clear(root, h('div', { class: 'loading' }, 'Wird geladen …'));
            await load();
          } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); } finally { btn.disabled = false; }
        },
      }, h('h2', null, 'Anmelden'), field('Owner-Code', code), err, btn),
    ),
  ));
}

// ---------------------------------------------------------------- Rahmen
function taskCount() {
  const t = state.tasks;
  return state.pending.length + t.last_minute_questions.length + t.cancel_requests.length + t.attendance.length
    + t.requests.filter((r) => r.last_by === 'familie').length + t.redemptions.length + unpaidCards().length;
}

const unpaidCards = () => state.cardInfo.cards.filter((c) => !c.paid_at);
const leadText = (min) => (min <= 0 ? 'bis Beginn' : `bis ${fmt.minutes(min)} vorher`);
const cardStatus = (c) => {
  const s = c.summary;
  return `${s.used} abgehakt · ${s.booked} gebucht${s.waiting ? ` · ${s.waiting} kurzfristig abgesagt (wartet auf Nachrücker)` : ''}${s.available ? ` · ${s.available} noch frei` : ''} – von ${s.total}`;
};

function unpaidCardCard(c) {
  return h('article', { class: 'card compact' },
    h('div', { class: 'spread' },
      h('div', null, h('strong', null, `${c.rider_name} (${c.family_name})`),
        h('p', { class: 'small' }, `möchte ${c.label} · angefragt ${fmt.when(c.created_at)}`)),
      h('strong', { class: 'price' }, fmt.euro(c.price_euro))),
    h('p', { class: 'small' }, 'Erst nach deiner Bestätigung kann die Familie Termine mit der Karte buchen.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_mark_card_paid', { p_token: token, p_card: c.id, p_paid: true }), 'Karte bestätigt – die Familie kann jetzt buchen.') }, 'Bezahlt – bestätigen'),
      h('button', {
        class: 'danger small', type: 'button',
        onclick: async (e) => {
          if (await confirmDialog('Kartenanfrage ablehnen', `Anfrage von ${c.rider_name} (${c.label}) ablehnen?`, 'Ablehnen', true)) {
            act(e.currentTarget, () => rpc('owner_cancel_card', { p_token: token, p_card: c.id }), 'Anfrage abgelehnt.');
          }
        },
      }, 'Ablehnen')));
}

// Bei Kartenstunden heißen die Teilnahme-Knöpfe anders: abhaken oder nicht abziehen (Ersatz)
const attLabels = (bookingId) => (state.cardByBooking.get(bookingId)
  ? { yes: 'Hat stattgefunden – abhaken', no: 'Nicht stattgefunden – nicht abziehen' }
  : { yes: 'War da', no: 'War nicht da' });

function adjustCardDialog(c) {
  const auto = c.summary.used - c.used_adjust;
  const sel = h('select', null, Array.from({ length: c.lessons + 1 }, (_, n) => h('option', { value: n, selected: n === c.summary.used }, `${n} von ${c.lessons}`)));
  openDialog({
    title: `${c.label} – ${c.rider_name}`,
    body: h('div', { class: 'stack' },
      h('p', null, cardStatus(c)),
      field('Verbrauchte Stunden', sel),
      h('p', { class: 'small' }, `Automatisch gezählt: ${auto} (Stunden, die du als „stattgefunden“ abgehakt hast, und kurzfristig abgesagte Stunden, die niemand übernommen hat). Hier kannst du die Zahl von Hand ändern.`)),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Speichern', class: 'primary', onClick: async () => { await rpc('owner_adjust_card', { p_token: token, p_card: c.id, p_used_adjust: Number(sel.value) - auto }); toast('Gespeichert.'); load(); } },
    ],
  });
}

function render() {
  const y = window.scrollY;
  const tabs = [
    { id: 'aufgaben', label: 'Aufgaben', icon: 'tasks', count: taskCount() },
    { id: 'kalender', label: 'Kalender', icon: 'calendar' },
    { id: 'familien', label: 'Familien', icon: 'people' },
    { id: 'einstellungen', label: 'Einstellungen', icon: 'gear' },
  ];
  const content = { aufgaben: viewTasks, kalender: viewCalendar, familien: viewFamilies, einstellungen: viewSettings }[tab]();
  clear(root, h('div', { class: 'app' },
    h('header', { class: 'topbar' },
      h('img', { src: 'assets/logo.png', alt: '' }),
      h('div', { class: 'title' }, h('strong', null, 'Reitstunden-Verwaltung'), h('span', null, `Angemeldet: ${state.me}`)),
      h('button', { type: 'button', onclick: () => load() }, 'Aktualisieren'),
    ),
    h('main', null, content),
    h('nav', { class: 'tabbar', 'aria-label': 'Bereiche' }, h('div', { class: 'inner' },
      tabs.map((t) => h('button', {
        type: 'button', 'aria-current': tab === t.id ? 'page' : null,
        onclick: () => { tab = t.id; render(); window.scrollTo(0, 0); },
      }, icon(t.icon), t.label, t.count ? h('span', { class: 'count', 'aria-label': `${t.count} offen` }, String(t.count)) : null)),
    )),
  ));
  window.scrollTo(0, y);
}

async function act(btn, fn, okText) {
  const r = await run(btn, fn, okText);
  if (r !== undefined) await load();
  return r;
}

// ---------------------------------------------------------------- Aufgaben
function viewTasks() {
  const t = state.tasks;
  const myTurnRequests = t.requests.filter((r) => r.last_by === 'familie');
  const waitingRequests = t.requests.filter((r) => r.last_by === 'owner');
  const full = fullCards();
  const sections = [];

  if (state.pending.length) sections.push(section('Neue Anmeldungen', state.pending.map(pendingCard)));
  if (unpaidCards().length) sections.push(section('Kartenanfragen bestätigen', unpaidCards().map(unpaidCardCard)));

  if (t.last_minute_questions.length) sections.push(section('Platz frei geworden', t.last_minute_questions.map((q) => h('article', { class: 'card highlight' },
    h('h3', null, `${q.type_label} · ${relDay(q.starts_at)}, ${fmt.time(q.starts_at)} Uhr`),
    h('p', null, `${q.cancelled_rider} wurde storniert (${q.cancelled_by === 'owner' ? 'von dir' : 'von der Familie'}). Noch ${q.hours_left} Stunden bis Beginn.`),
    h('div', { class: 'row' },
      h('button', { class: 'accent', type: 'button', onclick: () => lastMinuteDialog(q) }, 'Nachrücker-Aktion anbieten'),
      h('button', { class: 'ghost', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_decide_last_minute', { p_token: token, p_question: q.id, p_accept: false }), 'Keine Aktion – der Platz ist einfach wieder frei.') }, 'Keine Aktion')),
  ))));

  if (t.cancel_requests.length) sections.push(section('Storno-Anfragen (unter 24 Stunden)', t.cancel_requests.map((c) => h('article', { class: 'card' },
    h('h3', null, `${c.rider_name} (${c.family_name})`),
    h('p', null, `${c.type_label} · ${fmt.when(c.starts_at)}`),
    h('p', { class: 'small' }, 'Wenn du bestätigst, gibt es für diese Stunde keinen Stempel.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_decide_cancel_request', { p_token: token, p_booking: c.booking_id, p_approve: true }), 'Stornierung bestätigt.') }, 'Stornierung bestätigen'),
      h('button', { type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_decide_cancel_request', { p_token: token, p_booking: c.booking_id, p_approve: false }), 'Abgelehnt – die Stunde bleibt gebucht.') }, 'Ablehnen')),
  ))));

  if (myTurnRequests.length) sections.push(section('Terminwünsche', myTurnRequests.map(requestCard)));

  if (t.attendance.length) sections.push(section('Teilnahme bestätigen', t.attendance.map((a) => h('article', { class: 'card compact' },
    h('p', null, h('strong', null, a.rider_name), ` (${a.family_name}) – ${state.cardByBooking.get(a.booking_id) ? `${state.cardByBooking.get(a.booking_id).label}: ` : 'war bei '}${a.type_label}, ${fmt.when(a.starts_at)}${state.cardByBooking.get(a.booking_id) ? '' : ' dabei?'}`),
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: (e) => setAttendance(a.booking_id, 'war_da', e.currentTarget) }, attLabels(a.booking_id).yes),
      h('button', { class: 'small', type: 'button', onclick: (e) => setAttendance(a.booking_id, 'war_nicht_da', e.currentTarget) }, attLabels(a.booking_id).no)),
  ))));

  if (t.redemptions.length) sections.push(section('Belohnungen einlösen', t.redemptions.map((r) => h('article', { class: 'card compact' },
    h('div', { class: 'bonus' }, icon('gift'), `${r.kind === 'treue' ? 'Stempelkarte' : 'Nachrücker-Bonus'}: ${fmt.reward(r.reward_type, r.reward_value)}`),
    h('p', null, `${r.rider_name} (${r.family_name}) · ${r.type_label}, ${fmt.when(r.starts_at)}`),
    payLine(r.booking_id),
    h('div', { class: 'row' }, h('button', { class: 'primary small', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_mark_redeemed', { p_token: token, p_booking: r.booking_id, p_kind: r.kind }), 'Als eingelöst abgehakt.') }, 'Eingelöst')),
  ))));

  if (full.length) sections.push(section('Volle Stempelkarten (noch keine Stunde gebucht)', full.map((f) => h('article', { class: 'card compact' },
    h('p', null, h('strong', null, f.family), ` – ${f.program}: ${fmt.reward(f.reward_type, f.reward_value)}`),
    h('p', { class: 'small' }, 'Wird bei der nächsten gebuchten Stunde automatisch eingelöst.'),
  ))));

  if (waitingRequests.length) sections.push(section('Warten auf Antwort der Familie', waitingRequests.map((r) => h('article', { class: 'card compact' },
    h('p', null, `${r.rider_name} (${r.family_name}) · ${r.type_label}`),
    h('p', { class: 'small' }, `Dein Vorschlag: ${last(r.proposals).options.map(fmt.when).join(' / ')}`),
  ))));

  return [h('h1', null, 'Aufgaben'), sections.length ? sections : empty('Alles erledigt. Schön!')];
}

const section = (title, children) => h('section', { class: 'stack' }, h('h2', { class: 'day-label' }, title), children);
const last = (arr) => (arr && arr.length ? arr[arr.length - 1] : null);

function fullCards() {
  const out = [];
  for (const f of state.families) {
    for (const l of f.loyalty) {
      const p = state.programs.find((x) => x.id === l.program_id && x.active);
      if (p && l.stamps >= p.stamp_goal) out.push({ family: f.display_name, program: p.name, reward_type: p.reward_type, reward_value: p.reward_value });
    }
  }
  return out;
}

async function setAttendance(bookingId, value, btn) {
  const r = await run(btn, () => rpc('owner_set_attendance', { p_token: token, p_booking: bookingId, p_value: value }));
  if (r === undefined) return;
  toast(value === 'war_da' ? (r.stamp ? 'Gespeichert – Stempel vergeben.' : 'Gespeichert – kein Stempel (Einlöse-Stunde oder kein Programm).')
    : value === 'war_nicht_da' ? 'Gespeichert – kein Stempel vergeben.' : 'Zurückgesetzt.');
  load();
}

// "Zu zahlen: 16,20 € statt 18,00 €" für Buchungen mit Belohnung
function payLine(bookingId) {
  const pi = state.priceInfo && state.priceInfo.get(bookingId);
  if (!pi) return null;
  const rewards = [pi.loyalty, pi.last_minute].filter(Boolean);
  const p = priceWithRewards(pi.base, rewards);
  const goodies = rewards.filter((r) => r.reward_type === 'goodie').map((r) => r.reward_value);
  return h('p', { class: 'pay' }, 'Zu zahlen: ', h('strong', null, fmt.euro(p.final)),
    p.discounted ? ` statt ${fmt.euro(p.base)} (−${p.pct} %)` : '',
    goodies.length ? ` + Goodie: ${goodies.join(', ')}` : '');
}

function rewardPicker(base) {
  let type = 'discount';
  const pct = h('select', null, ALLOWED_DISCOUNTS.map((v) => h('option', { value: v, selected: v === 10 }, `${v} %`)));
  const goodie = h('input', { maxlength: 80, placeholder: 'z. B. Cappy geschenkt' });
  const pctField = field('Rabatt', pct);
  const goodieField = field('Goodie', goodie);
  goodieField.classList.add('hidden');
  const bDisc = h('button', { type: 'button', 'aria-pressed': 'true' }, 'Rabatt in %');
  const bGood = h('button', { type: 'button', 'aria-pressed': 'false' }, 'Goodie');
  const setType = (t) => {
    type = t;
    bDisc.setAttribute('aria-pressed', String(t === 'discount'));
    bGood.setAttribute('aria-pressed', String(t === 'goodie'));
    pctField.classList.toggle('hidden', t !== 'discount');
    goodieField.classList.toggle('hidden', t !== 'goodie');
  };
  const preview = h('p', { class: 'bonus' });
  const updatePreview = () => {
    const has = base !== undefined && base !== null;
    preview.classList.toggle('hidden', !has);
    if (!has) return;
    preview.textContent = type === 'discount'
      ? `Wer nachrückt, zahlt dann ${priceLine(base, [{ reward_type: 'discount', reward_value: pct.value }])}.`
      : `Wer nachrückt, zahlt ${fmt.euro(base)} und bekommt das Goodie.`;
  };
  bDisc.addEventListener('click', () => { setType('discount'); updatePreview(); });
  bGood.addEventListener('click', () => { setType('goodie'); updatePreview(); });
  pct.addEventListener('change', updatePreview);
  updatePreview();
  return {
    node: h('div', { class: 'stack' }, h('div', { class: 'segmented', role: 'group', 'aria-label': 'Art der Belohnung' }, bDisc, bGood), pctField, goodieField, preview),
    value: () => ({ type, value: type === 'discount' ? pct.value : goodie.value.trim() }),
  };
}

function lastMinuteDialog(q) {
  askedQuestions.add(q.id);
  const pick = rewardPicker(state.slotBase && state.slotBase.get(q.slot_id));
  return openDialog({
    title: 'Platz frei geworden',
    body: h('div', { class: 'stack' },
      h('p', null, `Bei ${q.type_label} am ${fmt.when(q.starts_at)} ist ein Platz frei geworden (noch ${q.hours_left} Stunden). Nachrücker-Aktion anbieten?`),
      pick.node,
      h('p', { class: 'small' }, 'Wer den Platz zuerst bucht, bekommt die Belohnung. Bucht niemand bis zum Buchungsschluss, verfällt sie.')),
    actions: [
      { label: 'Später', class: 'ghost' },
      { label: 'Nein', onClick: async () => { await rpc('owner_decide_last_minute', { p_token: token, p_question: q.id, p_accept: false }); toast('Keine Aktion.'); load(); } },
      {
        label: 'Aktion starten', class: 'accent',
        onClick: async () => {
          const v = pick.value();
          await rpc('owner_decide_last_minute', { p_token: token, p_question: q.id, p_accept: true, p_reward_type: v.type, p_reward_value: v.value });
          toast('Nachrücker-Aktion ist aktiv.'); load();
        },
      },
    ],
  });
}

function askLastMinute() {
  if (document.querySelector('dialog[open]')) return;
  const q = state.tasks.last_minute_questions.find((x) => !askedQuestions.has(x.id));
  if (q) lastMinuteDialog(q);
}

function requestCard(r) {
  const lastP = last(r.proposals);
  return h('article', { class: 'card' },
    h('h3', null, `${r.rider_name}${r.age ? ` (${r.age})` : ''} · ${r.family_name}`),
    h('p', { class: 'small' }, `${r.type_label}, ${fmt.minutes(r.duration_min)}`),
    h('div', { class: 'thread' }, r.proposals.map((p) => h('div', { class: p.by === 'owner' ? 'bubble me' : 'bubble' },
      h('p', { class: 'who' }, p.by === 'owner' ? 'Dein Vorschlag' : 'Wunsch der Familie'),
      h('ul', null, p.options.map((o) => h('li', null, fmt.when(o)))),
      p.message ? h('p', null, p.message) : null))),
    h('div', { class: 'stack' },
      lastP.options.map((o) => h('button', { class: 'primary block', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_respond_request', { p_token: token, p_request: r.id, p_action: 'annehmen', p_chosen: o }), 'Angenommen – Termin ist eingetragen und gebucht.') }, `${fmt.when(o)} annehmen`)),
      h('button', { class: 'block', type: 'button', onclick: () => counterDialog(r) }, 'Gegenvorschlag machen'),
      h('button', { class: 'danger block', type: 'button', onclick: async (e) => { if (await confirmDialog('Wunsch ablehnen', 'Diesen Terminwunsch ablehnen?', 'Ablehnen', true)) act(e.currentTarget, () => rpc('owner_respond_request', { p_token: token, p_request: r.id, p_action: 'ablehnen' }), 'Wunsch abgelehnt.'); } }, 'Ablehnen')),
  );
}

function counterDialog(r) {
  const inputs = [0, 1, 2].map(() => h('input', { type: 'datetime-local', step: 900 }));
  const msg = h('textarea', { maxlength: 500 });
  openDialog({
    title: 'Gegenvorschlag',
    body: h('div', { class: 'stack' }, inputs.map((i, n) => field(`Termin ${n + 1}${n ? ' (optional)' : ''}`, i)), field('Nachricht (optional)', msg)),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Vorschlag senden', class: 'primary',
        onClick: async () => {
          const options = inputs.map((i) => fromLocalInput(i.value)).filter(Boolean);
          if (!options.length) throw new Error('Bitte mindestens einen Termin angeben.');
          await rpc('owner_respond_request', { p_token: token, p_request: r.id, p_action: 'gegenvorschlag', p_options: options, p_message: msg.value || null });
          toast('Gegenvorschlag gesendet.'); load();
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- Kalender
function viewCalendar() {
  const end = addDays(weekStart, 6);
  const nav = h('div', { class: 'week-nav' },
    h('button', { class: 'small', type: 'button', 'aria-label': 'Vorige Woche', onclick: () => { weekStart = addDays(weekStart, -7); load(); } }, '‹'),
    h('span', null, `${fmt.short(weekStart)} – ${fmt.short(end)}`),
    h('button', { class: 'small', type: 'button', 'aria-label': 'Nächste Woche', onclick: () => { weekStart = addDays(weekStart, 7); load(); } }, '›'),
  );
  const slots = state.slots || [];
  return [
    h('div', { class: 'section-head' }, h('h1', null, 'Kalender'),
      h('button', { class: 'ghost small', type: 'button', onclick: () => { weekStart = mondayOf(new Date()); load(); } }, 'Diese Woche')),
    nav,
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'button', onclick: () => slotDialog() }, 'Termin anlegen'),
      h('button', { type: 'button', onclick: () => seriesDialog() }, 'Serie anlegen')),
    slots.length ? groupByDay(slots, (s) => s.starts_at).map((g) => h('section', { class: 'stack' },
      h('h2', { class: 'day-label' }, relDay(g.date)), g.items.map(ownerSlotCard)))
      : empty('In dieser Woche sind keine Termine eingetragen.'),
  ];
}

function ownerSlotCard(s) {
  const active = s.bookings.filter((b) => b.status !== 'storniert');
  const cancelled = s.bookings.filter((b) => b.status === 'storniert');
  const started = new Date(s.starts_at) <= new Date();
  const isOpen = openSlots.has(s.id);
  const tags = [
    s.series_id ? h('span', { class: 'pill info' }, s.detached ? 'Serie (geändert)' : 'Serie') : null,
    s.from_request ? h('span', { class: 'pill info' }, 'Terminwunsch') : null,
    s.cancelled_at ? h('span', { class: 'pill danger' }, 'Abgesagt') : null,
    ...s.offers.map((o) => h('span', { class: 'pill warn' }, o.status === 'aktiv' ? `Bonus aktiv: ${fmt.reward(o.reward_type, o.reward_value)}${o.reward_type === 'discount' ? ` → ${fmt.euro(priceWithRewards(s.effective_price, [o]).final)}` : ''}` : `Bonus vergeben: ${fmt.reward(o.reward_type, o.reward_value)}`)),
  ].filter(Boolean);

  const details = isOpen ? h('div', { class: 'stack' },
    h('div', { class: 'people' }, active.length ? active.map((b) => bookingRow(s, b, started)) : h('p', { class: 'small' }, 'Noch niemand angemeldet.')),
    cancelled.length ? h('details', null, h('summary', null, `${cancelled.length} storniert`),
      cancelled.map((b) => h('p', { class: 'small' }, `${b.rider_name} (${b.family_name}) – storniert ${b.cancelled_by === 'owner' ? 'von Kim/Pia' : 'von der Familie'}, ${fmt.when(b.cancelled_at)}${b.late_cancel ? ', kurzfristig' : ''}`))) : null,
    s.cancelled_at ? null : h('div', { class: 'row' },
      active.length < s.capacity ? h('button', { class: 'small', type: 'button', onclick: () => addRiderDialog(s) }, 'Kind eintragen') : null,
      h('button', { class: 'small', type: 'button', onclick: () => slotDialog(s) }, 'Bearbeiten'),
      h('button', { class: 'small danger', type: 'button', onclick: (e) => cancelSlot(s, e.currentTarget) }, 'Termin absagen')),
  ) : null;

  return h('article', { class: s.cancelled_at ? 'card cancelled' : 'card' },
    h('button', {
      class: 'ghost', type: 'button', 'aria-expanded': String(isOpen),
      style: { textAlign: 'left', padding: '0', minHeight: '0', border: '0', color: 'inherit', fontWeight: '400' },
      onclick: () => { if (isOpen) openSlots.delete(s.id); else openSlots.add(s.id); render(); },
    },
      h('div', { class: 'spread' },
        h('div', { class: 'stack', style: { gap: '4px' } },
          h('h3', null, s.type_label),
          h('div', { class: 'meta' }, h('span', { class: 'time' }, fmt.range(s.starts_at, s.ends_at)), h('span', { class: 'price' }, fmt.euro(s.effective_price)))),
        h('span', { class: s.taken >= s.capacity ? 'pill full' : 'pill free' }, `${s.taken} / ${s.capacity} belegt`)),
    ),
    tags.length ? h('div', { class: 'row' }, tags) : null,
    s.note ? h('p', { class: 'small' }, s.note) : null,
    !isOpen && active.length ? h('p', { class: 'small' }, active.map((b) => b.rider_name).join(', ')) : null,
    details,
  );
}

function bookingRow(s, b, started) {
  const card = state.cardByBooking.get(b.id);
  const rewards = [
    card ? h('span', { class: 'pill info' }, card.label) : null,
    b.redeem_program_id ? h('span', { class: 'pill warn' }, b.loyalty_redeemed_at ? 'Stempelkarte eingelöst' : 'Stempelkarte einlösen') : null,
    b.last_minute_offer_id ? h('span', { class: 'pill warn' }, b.last_minute_redeemed_at ? 'Nachrücker-Bonus eingelöst' : 'Nachrücker-Bonus einlösen') : null,
    b.status === 'storno_angefragt' ? h('span', { class: 'pill danger' }, 'Storno angefragt') : null,
    b.stamp ? h('span', { class: 'pill free' }, 'Stempel vergeben') : null,
  ].filter(Boolean);
  let controls;
  if (started) {
    controls = h('div', { class: 'row' },
      h('button', { class: b.attendance === 'war_da' ? 'small done' : 'small', type: 'button', 'aria-pressed': String(b.attendance === 'war_da'), onclick: (e) => setAttendance(b.id, 'war_da', e.currentTarget) }, attLabels(b.id).yes),
      h('button', { class: b.attendance === 'war_nicht_da' ? 'small done' : 'small', type: 'button', 'aria-pressed': String(b.attendance === 'war_nicht_da'), onclick: (e) => setAttendance(b.id, 'war_nicht_da', e.currentTarget) }, attLabels(b.id).no),
      b.attendance !== 'offen' ? h('button', { class: 'small ghost', type: 'button', onclick: (e) => setAttendance(b.id, 'offen', e.currentTarget) }, 'Rückgängig') : null);
  } else {
    controls = h('div', { class: 'row' }, h('button', {
      class: 'small danger', type: 'button',
      onclick: async (e) => {
        const late = new Date(s.starts_at) - new Date() < 24 * 3600e3;
        if (await confirmDialog('Buchung stornieren', `${b.rider_name} aus diesem Termin austragen?${late ? ' (Kurzfristig: kein Stempel für diese Stunde.)' : ''}`, 'Stornieren', true)) {
          act(e.currentTarget, () => rpc('owner_cancel_booking', { p_token: token, p_booking: b.id }), 'Buchung storniert.');
        }
      },
    }, 'Stornieren'));
  }
  return h('div', { class: 'person' },
    h('div', { class: 'spread' },
      h('div', null, h('strong', null, `${b.rider_name}${b.age ? ` (${b.age})` : ''}`), ' · ', b.family_name),
      h('span', { class: 'small' }, b.source === 'owner' ? 'von dir eingetragen' : b.source === 'wunsch' ? 'Terminwunsch' : `gebucht ${fmt.when(b.booked_at)}`)),
    rewards.length ? h('div', { class: 'row' }, rewards) : null,
    payLine(b.id),
    controls,
  );
}

async function cancelSlot(s, btn) {
  const n = s.bookings.filter((b) => b.status !== 'storniert').length;
  if (!(await confirmDialog('Termin absagen', `${s.type_label} am ${fmt.when(s.starts_at)} absagen?${n ? ` ${n} Buchung(en) werden storniert – bitte informiere die Familien.` : ''}`, 'Termin absagen', true))) return;
  act(btn, () => rpc('owner_cancel_slot', { p_token: token, p_slot: s.id }), 'Termin abgesagt.');
}

function typeSelect(selected, onlyActive = true) {
  return h('select', null, state.lesson_types.filter((t) => t.active || !onlyActive || t.id === selected)
    .map((t) => h('option', { value: t.id, selected: t.id === selected }, t.label)));
}
const typeById = (id) => state.lesson_types.find((t) => t.id === id);

function slotDialog(s) {
  const type = typeSelect(s ? s.lesson_type_id : state.lesson_types.find((t) => t.active)?.id);
  const defStart = new Date(); defStart.setDate(defStart.getDate() + 1); defStart.setHours(10, 0, 0, 0);
  const start = h('input', { type: 'datetime-local', step: 900, value: toLocalInput(s ? s.starts_at : defStart) });
  const endIn = h('input', { type: 'datetime-local', step: 900 });
  const cap = h('input', { type: 'number', min: 1, max: 50, inputmode: 'numeric' });
  const price = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal' });
  const note = h('input', { maxlength: 200, value: s?.note || '' });
  const applyType = () => {
    const t = typeById(type.value); if (!t) return;
    if (start.value) endIn.value = toLocalInput(new Date(new Date(start.value).getTime() + t.default_duration_min * 60e3));
    if (!s) cap.value = t.default_capacity;
    price.placeholder = `Standard: ${fmt.euro(t.default_price_euro)}`;
  };
  if (s) { endIn.value = toLocalInput(s.ends_at); cap.value = s.capacity; price.value = s.price_euro ?? ''; price.placeholder = `Standard: ${fmt.euro(typeById(s.lesson_type_id)?.default_price_euro)}`; }
  else applyType();
  type.addEventListener('change', applyType);
  start.addEventListener('change', () => { const t = typeById(type.value); if (t) endIn.value = toLocalInput(new Date(new Date(start.value).getTime() + t.default_duration_min * 60e3)); });

  openDialog({
    title: s ? 'Termin bearbeiten' : 'Termin anlegen',
    body: h('div', { class: 'form-grid' },
      field('Art der Stunde', type),
      h('div', { class: 'two' }, field('Beginn', start), field('Ende', endIn, 'Bei Ferienkursen auch ein späterer Tag')),
      h('div', { class: 'two' }, field('Plätze', cap), field('Preis in € (leer = Standard)', price)),
      field('Hinweis (optional)', note),
      s && s.series_id ? h('p', { class: 'small' }, 'Dieser Termin gehört zu einer Serie. Die Änderung gilt nur für diesen einen Termin.') : null),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: s ? 'Änderung speichern' : 'Termin anlegen', class: 'primary',
        onClick: async () => {
          if (!start.value || !endIn.value) throw new Error('Bitte Beginn und Ende angeben.');
          await rpc('owner_save_slot', {
            p_token: token, p_id: s ? s.id : null, p_lesson_type: type.value,
            p_starts_at: fromLocalInput(start.value), p_ends_at: fromLocalInput(endIn.value),
            p_capacity: Number(cap.value), p_price_euro: price.value === '' ? null : Number(price.value),
            p_note: note.value || null,
          });
          toast(s ? 'Termin gespeichert.' : 'Termin angelegt – er ist sofort buchbar.');
          weekStart = mondayOf(new Date(start.value));
          load();
        },
      },
    ],
  });
}

function seriesDialog() {
  const first = state.lesson_types.find((t) => t.active);
  const type = typeSelect(first?.id);
  const weekday = h('select', null, WEEKDAYS.map((d, i) => h('option', { value: i + 1, selected: i === 5 }, d)));
  const time = h('input', { type: 'time', step: 900, value: '10:00' });
  const dur = h('input', { type: 'number', min: 15, step: 15, value: first?.default_duration_min || 60 });
  const cap = h('input', { type: 'number', min: 1, max: 50, value: first?.default_capacity || 1 });
  const price = h('input', { type: 'number', min: 0, step: '0.5', placeholder: `Standard: ${fmt.euro(first?.default_price_euro)}` });
  const today = new Date();
  const from = h('input', { type: 'date', value: toLocalInput(today).slice(0, 10) });
  const until = h('input', { type: 'date' });
  type.addEventListener('change', () => { const t = typeById(type.value); if (t) { dur.value = t.default_duration_min; cap.value = t.default_capacity; price.placeholder = `Standard: ${fmt.euro(t.default_price_euro)}`; } });
  openDialog({
    title: 'Serie anlegen',
    body: h('div', { class: 'form-grid' },
      h('p', { class: 'small' }, 'Die App legt die Einzeltermine automatisch an (immer 12 Wochen im Voraus). Einzelne Termine kannst du später ändern oder absagen.'),
      field('Art der Stunde', type),
      h('div', { class: 'two' }, field('Wochentag', weekday), field('Uhrzeit', time)),
      h('div', { class: 'two' }, field('Dauer (Min.)', dur), field('Plätze', cap)),
      field('Preis in € (leer = Standard)', price),
      h('div', { class: 'two' }, field('Ab', from), field('Bis (optional)', until))),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Serie anlegen', class: 'primary',
        onClick: async () => {
          await rpc('owner_create_series', {
            p_token: token, p_lesson_type: type.value, p_weekday: Number(weekday.value), p_start_time: time.value,
            p_duration_min: Number(dur.value), p_capacity: Number(cap.value),
            p_price_euro: price.value === '' ? null : Number(price.value),
            p_start_date: from.value || null, p_end_date: until.value || null, p_horizon_weeks: 12,
          });
          toast('Serie angelegt.'); load();
        },
      },
    ],
  });
}

function addRiderDialog(s) {
  const taken = new Set(s.bookings.filter((b) => b.status !== 'storniert').map((b) => b.rider_id));
  const sel = h('select', null, state.families.filter((f) => f.active).map((f) => h('optgroup', { label: f.display_name },
    f.riders.filter((r) => r.active && !taken.has(r.id)).map((r) => h('option', { value: r.id }, `${r.first_name}${r.age ? ` (${r.age})` : ''}`)))));
  openDialog({
    title: 'Kind eintragen',
    body: h('div', { class: 'stack' }, h('p', null, `${s.type_label}, ${fmt.when(s.starts_at)}`), field('Reitschüler', sel),
      h('p', { class: 'small' }, 'Z. B. nach einer telefonischen Anmeldung. Gilt auch nach Buchungsschluss.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Eintragen', class: 'primary', onClick: async () => { if (!sel.value) throw new Error('Bitte ein Kind wählen.'); await rpc('owner_book', { p_token: token, p_slot: s.id, p_rider: sel.value }); toast('Eingetragen.'); load(); } },
    ],
  });
}

// ---------------------------------------------------------------- Familien
let familyFilter = '';
function viewFamilies() {
  const search = h('input', { type: 'search', placeholder: 'Familie oder Kind suchen', value: familyFilter, 'aria-label': 'Suchen' });
  const list = h('div', { class: 'stack' });
  const draw = () => {
    const q = familyFilter.trim().toLowerCase();
    const fams = state.families.filter((f) => !q || f.display_name.toLowerCase().includes(q) || f.riders.some((r) => r.first_name.toLowerCase().includes(q)));
    clear(list, fams.length ? fams.map(familyCard) : empty('Keine Familie gefunden.'));
  };
  search.addEventListener('input', () => { familyFilter = search.value; draw(); });
  draw();
  return [
    h('div', { class: 'section-head' }, h('h1', null, 'Familien'), h('button', { class: 'primary', type: 'button', onclick: newFamilyDialog }, 'Familie anlegen')),
    search, list,
  ];
}

function shareText(f) {
  const name = f.riders.find((r) => r.active)?.first_name || f.display_name;
  return `Hallo! Hier könnt ihr eure Reitstunden am Schlosshof buchen:\n${familyLink()}\n\nName: ${name}\nCode: ${f.code}\n\nTipp: Seite öffnen und „Zum Startbildschirm hinzufügen" wählen, dann habt ihr die App immer dabei.`;
}

async function copy(text, okText) {
  try { await navigator.clipboard.writeText(text); toast(okText); } catch { toast('Kopieren hat nicht geklappt – bitte von Hand markieren.'); }
}

function familyCard(f) {
  const stamps = f.loyalty.map((l) => {
    const p = state.programs.find((x) => x.id === l.program_id);
    return p ? `${p.name}: ${l.stamps}/${p.stamp_goal}` : null;
  }).filter(Boolean);
  return h('article', { class: f.active ? 'card' : 'card cancelled' },
    h('div', { class: 'spread' }, h('h2', null, f.display_name), f.active ? null : h('span', { class: 'pill full' }, 'Deaktiviert'),
      state.pending.some((p) => p.id === f.id) ? h('span', { class: 'pill' }, 'Wartet auf Freigabe') : null),
    h('div', { class: 'people' },
      f.riders.length ? f.riders.map((r) => h('div', { class: 'person' }, h('div', { class: 'spread' },
        h('span', null, h('strong', null, r.first_name), r.birth_year ? ` · Jg. ${r.birth_year} (${r.age} J.)` : '', r.active ? '' : ' · inaktiv'),
        h('button', { class: 'small ghost', type: 'button', onclick: () => riderDialog(f, r) }, 'Bearbeiten'))))
        : h('p', { class: 'small' }, 'Noch kein Kind eingetragen.')),
    stamps.length ? h('p', { class: 'small' }, `Stempel: ${stamps.join(' · ')}`) : null,
    state.cardInfo.cards.filter((c) => c.family_id === f.id).map((c) => h('div', { class: 'person' },
      h('div', { class: 'spread' },
        h('span', null, h('strong', null, `${c.rider_name}: ${c.label}`), c.paid_at ? ' · bestätigt' : ' · ', c.paid_at ? null : h('span', { class: 'pill warn' }, 'wartet auf Bestätigung')),
        h('button', { class: 'small ghost', type: 'button', onclick: () => adjustCardDialog(c) }, 'Korrigieren')),
      h('p', { class: 'small' }, cardStatus(c)))),
    h('div', { class: 'row' },
      h('button', { class: 'small primary', type: 'button', onclick: () => riderDialog(f) }, 'Kind hinzufügen'),
      h('button', { class: 'small', type: 'button', onclick: () => editFamilyDialog(f) }, 'Bearbeiten'),
      h('button', { class: 'small ghost', type: 'button', onclick: () => accessDialog(f) }, 'Zugang erneut schicken')),
  );
}

function newFamilyDialog() {
  const name = h('input', { maxlength: 80, placeholder: 'z. B. Familie Müller' });
  const kid = h('input', { maxlength: 40 });
  const year = h('input', { type: 'number', min: 1920, max: new Date().getFullYear(), inputmode: 'numeric' });
  openDialog({
    title: 'Familie anlegen',
    body: h('div', { class: 'form-grid' }, field('Familienname', name),
      h('div', { class: 'two' }, field('Erstes Kind: Vorname', kid), field('Geburtsjahr', year)),
      h('p', { class: 'small' }, 'Weitere Kinder kannst du danach hinzufügen. Der Zugangscode wird automatisch erzeugt.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Familie anlegen', class: 'primary',
        onClick: async () => {
          if (!name.value.trim()) throw new Error('Bitte einen Familiennamen eingeben.');
          const res = await rpc('owner_save_family', { p_token: token, p_id: null, p_display_name: name.value, p_active: true });
          if (kid.value.trim()) await rpc('owner_save_rider', { p_token: token, p_id: null, p_family: res.id, p_first_name: kid.value, p_birth_year: year.value ? Number(year.value) : null, p_active: true });
          await load();
          const f = state.families.find((x) => x.id === res.id);
          setTimeout(() => showCode(f), 50);
        },
      },
    ],
  });
}

function showCode(f) { accessDialog(f, 'Familie angelegt'); }

// Code nur auf Nachfrage zeigen: zum erneuten Schicken (vergessen, neues Handy) oder neu erzeugen
function accessDialog(f, title = 'Zugang erneut schicken') {
  openDialog({
    title,
    body: h('div', { class: 'stack' },
      h('p', null, `Zugangscode für ${f.display_name}:`),
      h('p', null, h('span', { class: 'code', 'aria-label': `Code ${f.code.split('').join(' ')}` }, f.code)),
      h('p', { class: 'small' }, 'Kopiere den Text mit Link und Code und schick ihn der Familie, z. B. per WhatsApp. Zum Anmelden braucht sie den Vornamen eines Kindes oder den Familiennamen plus diesen Code.'),
      h('div', { class: 'row' }, h('button', {
        class: 'small danger', type: 'button',
        onclick: async (e) => {
          if (!(await confirmDialog('Neuen Code erstellen', 'Nur nötig, wenn der Code in falsche Hände geraten ist. Der alte Code funktioniert danach nicht mehr, und die Familie wird auf allen Geräten abgemeldet.', 'Neuen Code erstellen', true))) return;
          const code = await run(e.currentTarget, () => rpc('owner_new_family_code', { p_token: token, p_family: f.id }));
          if (code) { document.querySelector('dialog[open]')?.close(); await load(); accessDialog(state.families.find((x) => x.id === f.id), 'Neuer Code erstellt'); }
        },
      }, 'Neuen Code erstellen'))),
    actions: [
      { label: 'Schließen', class: 'ghost' },
      { label: 'Text kopieren', class: 'primary', onClick: async () => { await copy(shareText(f), 'Text kopiert – jetzt z. B. in WhatsApp einfügen.'); return false; } },
    ],
  });
}

function riderDialog(f, r) {
  const name = h('input', { maxlength: 40, value: r?.first_name || '' });
  const year = h('input', { type: 'number', min: 1920, max: new Date().getFullYear(), inputmode: 'numeric', value: r?.birth_year ?? '' });
  const active = h('input', { type: 'checkbox', checked: r ? r.active : true });
  openDialog({
    title: r ? 'Kind bearbeiten' : `Kind hinzufügen – ${f.display_name}`,
    body: h('div', { class: 'form-grid' }, h('div', { class: 'two' }, field('Vorname', name), field('Geburtsjahr', year)),
      r ? h('label', { class: 'check' }, active, 'Aktiv (kann gebucht werden)') : null),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Speichern', class: 'primary',
        onClick: async () => {
          if (!name.value.trim()) throw new Error('Bitte einen Vornamen eingeben.');
          await rpc('owner_save_rider', { p_token: token, p_id: r ? r.id : null, p_family: f.id, p_first_name: name.value, p_birth_year: year.value ? Number(year.value) : null, p_active: r ? active.checked : true });
          toast('Gespeichert.'); load();
        },
      },
    ],
  });
}

function editFamilyDialog(f) {
  const name = h('input', { maxlength: 80, value: f.display_name });
  const active = h('input', { type: 'checkbox', checked: f.active });
  openDialog({
    title: 'Familie bearbeiten',
    body: h('div', { class: 'form-grid' }, field('Familienname', name),
      h('label', { class: 'check' }, active, 'Aktiv (kann sich anmelden)'),
      h('div', { class: 'row' },
        h('button', {
          class: 'small danger', type: 'button',
          onclick: async (e) => {
            if (!(await confirmDialog('Familie endgültig löschen', `${f.display_name} mit allen Kindern, Buchungen und Stempeln endgültig löschen? Das kann nicht rückgängig gemacht werden.`, 'Endgültig löschen', true))) return;
            const ok = await run(e.currentTarget, () => rpc('owner_delete_family', { p_token: token, p_family: f.id }), 'Familie gelöscht.');
            if (ok !== undefined) { document.querySelector('dialog[open]')?.close(); load(); }
          },
        }, 'Familie löschen'))),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Speichern', class: 'primary', onClick: async () => { await rpc('owner_save_family', { p_token: token, p_id: f.id, p_display_name: name.value, p_active: active.checked }); toast('Gespeichert.'); load(); } },
    ],
  });
}

// ---------------------------------------------------------------- Einstellungen
function viewSettings() {
  return [
    h('h1', null, 'Einstellungen'),
    section('Stundentypen & Preise', [
      state.lesson_types.map((t) => h('article', { class: t.active ? 'card compact' : 'card compact cancelled' },
        h('div', { class: 'spread' },
          h('div', null, h('strong', null, t.label), h('p', { class: 'small' }, `${fmt.minutes(t.default_duration_min)} · ${t.default_capacity} ${t.default_capacity === 1 ? 'Platz' : 'Plätze'} · ${fmt.euro(t.default_price_euro)}${t.active ? '' : ' · ausgeblendet'}`),
            ruleOf(t.id) ? h('p', { class: 'small' }, `Buchen ${leadText(ruleOf(t.id).book_until_min)} · Kartenstunde ohne Abzug absagen ${leadText(ruleOf(t.id).card_cancel_min)}`) : null),
          h('button', { class: 'small ghost', type: 'button', onclick: () => typeDialog(t) }, 'Bearbeiten')))),
      h('button', { type: 'button', onclick: () => typeDialog() }, 'Stundentyp anlegen'),
    ]),
    section('Reitstundenkarten (z. B. 6er-Karte)', [
      state.cardInfo.products.length ? state.cardInfo.products.map((p) => h('article', { class: p.active ? 'card compact' : 'card compact cancelled' },
        h('div', { class: 'spread' },
          h('div', null, h('strong', null, p.label),
            h('p', { class: 'small' }, `${p.lessons} × ${p.type_label} · ${fmt.euro(p.price_euro)}${p.active ? '' : ' · ausgeblendet'}`)),
          h('button', { class: 'small ghost', type: 'button', onclick: () => cardProductDialog(p) }, 'Bearbeiten'))))
        : h('p', { class: 'small' }, 'Noch keine Karte. Familien können Karten kaufen, sobald du eine anlegst.'),
      h('button', { type: 'button', onclick: () => cardProductDialog() }, 'Karte anlegen'),
    ]),
    section('Treueprogramme', [
      state.programs.length ? state.programs.map((p) => h('article', { class: p.active ? 'card compact' : 'card compact cancelled' },
        h('div', { class: 'spread' },
          h('div', null, h('strong', null, p.name),
            h('p', { class: 'small' }, `${p.stamp_goal} Stempel → ${fmt.reward(p.reward_type, p.reward_value)} · ${p.all_types ? 'alle Stunden' : p.lesson_type_ids.map((id) => typeById(id)?.label).filter(Boolean).join(', ')}${p.active ? '' : ' · inaktiv'}`)),
          h('button', { class: 'small ghost', type: 'button', onclick: () => programDialog(p) }, 'Bearbeiten'))))
        : h('p', { class: 'small' }, 'Noch kein Treueprogramm.'),
      h('button', { type: 'button', onclick: () => programDialog() }, 'Treueprogramm anlegen'),
    ]),
    section('Ankündigungen', [
      state.announcements.length ? state.announcements.map((a) => h('article', { class: 'card compact' },
        h('div', { class: 'spread' },
          h('div', null, h('strong', null, a.title), a.body ? h('p', { class: 'small' }, a.body) : null,
            h('p', { class: 'small' }, a.valid_until ? `Sichtbar bis ${fmt.short(a.valid_until + 'T12:00:00')}` : 'Ohne Ablaufdatum')),
          h('button', { class: 'small danger', type: 'button', onclick: async (e) => { if (await confirmDialog('Ankündigung löschen', `„${a.title}" löschen?`, 'Löschen', true)) act(e.currentTarget, () => rpc('owner_delete_announcement', { p_token: token, p_id: a.id }), 'Gelöscht.'); } }, 'Löschen'))))
        : h('p', { class: 'small' }, 'Keine Ankündigungen.'),
      h('button', { type: 'button', onclick: announcementDialog }, 'Ankündigung veröffentlichen'),
    ]),
    section('Serien', [
      state.series.filter((s) => s.active).length ? state.series.filter((s) => s.active).map((s) => h('article', { class: 'card compact' },
        h('div', { class: 'spread' },
          h('div', null, h('strong', null, `Jeden ${WEEKDAYS[s.weekday - 1]}, ${s.start_time.slice(0, 5)} Uhr`),
            h('p', { class: 'small' }, `${s.type_label} · ${fmt.minutes(s.duration_min)} · ${s.capacity} Plätze${s.end_date ? ` · bis ${fmt.short(s.end_date + 'T12:00:00')}` : ''}`)),
          h('button', { class: 'small danger', type: 'button', onclick: () => endSeriesDialog(s) }, 'Serie beenden'))))
        : h('p', { class: 'small' }, 'Keine laufenden Serien. Neue Serien legst du im Kalender an.'),
    ]),
    section('Benachrichtigungen', [pushControls()]),
    section('Zugang', [
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: () => copy(inviteText(), 'Einladung kopiert – jetzt z. B. in WhatsApp einfügen.') }, 'Einladungstext kopieren'),
        h('button', { type: 'button', onclick: changeCodeDialog }, 'Meinen Code ändern'),
        h('button', { class: 'danger', type: 'button', onclick: logout }, 'Abmelden')),
    ]),
  ];
}

const ruleOf = (typeId) => state.cardInfo.type_rules.find((r) => r.id === typeId);
const LEADS = [1, 15, 30, 60, 120, 180, 240, 360, 480, 720, 1440, 2880];
function leadSelect(current) {
  const opts = LEADS.includes(current) ? LEADS : [...LEADS, current].sort((a, b) => a - b);
  return h('select', null, opts.map((m) => h('option', { value: m, selected: m === current }, `${fmt.minutes(m)} vorher`)));
}

function cardProductDialog(p) {
  const label = h('input', { maxlength: 60, value: p?.label || '', placeholder: 'z. B. 6er-Karte Gruppenstunde' });
  const type = typeSelect(p?.lesson_type_id);
  const lessons = h('input', { type: 'number', min: 1, max: 30, inputmode: 'numeric', value: p?.lessons ?? 6 });
  const price = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal', value: p?.price_euro ?? '' });
  const active = h('input', { type: 'checkbox', checked: p ? p.active : true });
  openDialog({
    title: p ? 'Karte bearbeiten' : 'Karte anlegen',
    body: h('div', { class: 'form-grid' }, field('Bezeichnung', label), field('Gilt für', type),
      h('div', { class: 'two' }, field('Anzahl Stunden', lessons), field('Preis in €', price)),
      h('label', { class: 'check' }, active, 'Familien können diese Karte kaufen'),
      h('p', { class: 'small' }, 'Die Familie fragt die Karte in der App an. Sobald du sie als bezahlt bestätigst, kann sie Termine damit buchen. Kartenstunden bekommen keine Stempel der Stempelkarte. Änderungen gelten nur für neue Karten.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Speichern', class: 'primary',
        onClick: async () => {
          if (!label.value.trim()) throw new Error('Bitte eine Bezeichnung eingeben.');
          if (!price.value) throw new Error('Bitte einen Preis eingeben.');
          await rpc('owner_save_card_product', { p_token: token, p_id: p ? p.id : null, p_lesson_type: type.value, p_label: label.value, p_lessons: Number(lessons.value), p_price_euro: Number(price.value), p_active: active.checked });
          toast('Gespeichert.'); load();
        },
      },
    ],
  });
}

function typeDialog(t) {
  const label = h('input', { maxlength: 60, value: t?.label || '' });
  const dur = h('input', { type: 'number', min: 5, step: 5, value: t?.default_duration_min ?? 60 });
  const price = h('input', { type: 'number', min: 0, step: '0.5', value: t?.default_price_euro ?? '' });
  const cap = h('input', { type: 'number', min: 1, max: 50, value: t?.default_capacity ?? 1 });
  const active = h('input', { type: 'checkbox', checked: t ? t.active : true });
  const rule = t ? ruleOf(t.id) : null;
  const bookUntil = leadSelect(rule ? rule.book_until_min : 240);
  const cardCancel = leadSelect(rule ? rule.card_cancel_min : 120);
  openDialog({
    title: t ? 'Stundentyp bearbeiten' : 'Stundentyp anlegen',
    body: h('div', { class: 'form-grid' }, field('Bezeichnung', label),
      h('div', { class: 'two' }, field('Dauer (Min.)', dur), field('Standardpreis in €', price)),
      field('Plätze (Standard)', cap),
      h('div', { class: 'two' }, field('Buchen möglich bis', bookUntil), field('Kartenstunde ohne Abzug absagen bis', cardCancel)),
      h('label', { class: 'check' }, active, 'Aktiv'),
      h('p', { class: 'small' }, 'Preisänderungen gelten für alle Termine ohne eigenen Preis. Sagt jemand eine Kartenstunde später ab, wird sie nur dann nicht abgezogen, wenn ein anderes Kind den Platz bucht.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Speichern', class: 'primary',
        onClick: async () => {
          if (!label.value.trim()) throw new Error('Bitte eine Bezeichnung eingeben.');
          const id = await rpc('owner_save_lesson_type', { p_token: token, p_id: t ? t.id : null, p_label: label.value, p_duration_min: Number(dur.value), p_price_euro: Number(price.value || 0), p_default_capacity: Number(cap.value || 1), p_active: active.checked, p_sort: t ? t.sort : state.lesson_types.length + 1 });
          await rpc('owner_save_lesson_rules', { p_token: token, p_type: id || t.id, p_book_until_min: Number(bookUntil.value), p_card_cancel_min: Number(cardCancel.value) });
          toast('Gespeichert.'); load();
        },
      },
    ],
  });
}

function programDialog(p) {
  const name = h('input', { maxlength: 60, value: p?.name || '' });
  const all = h('input', { type: 'checkbox', checked: p ? p.all_types : false });
  const boxes = state.lesson_types.map((t) => h('input', { type: 'checkbox', value: t.id, checked: p ? p.lesson_type_ids.includes(t.id) : false }));
  const typeList = h('fieldset', null, h('legend', null, 'Welche Stunden zählen?'),
    state.lesson_types.map((t, i) => h('label', { class: 'check' }, boxes[i], t.label)));
  const syncAll = () => typeList.classList.toggle('hidden', all.checked);
  all.addEventListener('change', syncAll); syncAll();
  const goal = h('select', null, Array.from({ length: 20 }, (_, i) => h('option', { value: i + 1, selected: (p?.stamp_goal ?? 10) === i + 1 }, String(i + 1))));
  let rtype = p?.reward_type || 'discount';
  const pct = h('input', { type: 'number', min: 1, max: 100, value: p && p.reward_type === 'discount' ? p.reward_value : 5 });
  const goodie = h('input', { maxlength: 80, value: p && p.reward_type === 'goodie' ? p.reward_value : '', placeholder: 'z. B. Cap, T-Shirt' });
  const pctF = field('Rabatt in %', pct); const goodF = field('Goodie', goodie);
  const bD = h('button', { type: 'button' }, 'Rabatt in %'); const bG = h('button', { type: 'button' }, 'Goodie');
  const setR = (t) => { rtype = t; bD.setAttribute('aria-pressed', String(t === 'discount')); bG.setAttribute('aria-pressed', String(t === 'goodie')); pctF.classList.toggle('hidden', t !== 'discount'); goodF.classList.toggle('hidden', t !== 'goodie'); };
  bD.addEventListener('click', () => setR('discount')); bG.addEventListener('click', () => setR('goodie')); setR(rtype);
  const active = h('input', { type: 'checkbox', checked: p ? p.active : true });
  openDialog({
    title: p ? 'Treueprogramm bearbeiten' : 'Treueprogramm anlegen',
    body: h('div', { class: 'form-grid' }, field('Name', name),
      h('label', { class: 'check' }, all, 'Alle Stunden zählen'), typeList,
      field('Stempel bis zur Belohnung', goal),
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Art der Belohnung' }, bD, bG), pctF, goodF,
      h('label', { class: 'check' }, active, 'Aktiv'),
      h('p', { class: 'small' }, 'Jeder Stundentyp kann nur in einem aktiven Programm sein.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Speichern', class: 'primary',
        onClick: async () => {
          const ids = boxes.filter((b) => b.checked).map((b) => b.value);
          if (!name.value.trim()) throw new Error('Bitte einen Namen eingeben.');
          if (!all.checked && !ids.length) throw new Error('Bitte mindestens einen Stundentyp wählen.');
          const value = rtype === 'discount' ? String(pct.value) : goodie.value.trim();
          if (!value) throw new Error('Bitte die Belohnung angeben.');
          await rpc('owner_save_program', { p_token: token, p_id: p ? p.id : null, p_name: name.value, p_all_types: all.checked, p_lesson_type_ids: all.checked ? [] : ids, p_stamp_goal: Number(goal.value), p_reward_type: rtype, p_reward_value: value, p_active: active.checked });
          toast('Gespeichert.'); load();
        },
      },
    ],
  });
}

function announcementDialog() {
  const title = h('input', { maxlength: 80 });
  const body = h('textarea', { maxlength: 600 });
  const until = h('input', { type: 'date' });
  openDialog({
    title: 'Ankündigung veröffentlichen',
    body: h('div', { class: 'form-grid' }, field('Titel', title), field('Text', body), field('Sichtbar bis (optional)', until)),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Veröffentlichen', class: 'primary', onClick: async () => { if (!title.value.trim()) throw new Error('Bitte einen Titel eingeben.'); await rpc('owner_save_announcement', { p_token: token, p_id: null, p_title: title.value, p_body: body.value, p_valid_until: until.value || null }); toast('Veröffentlicht.'); load(); } },
    ],
  });
}

function endSeriesDialog(s) {
  const until = h('input', { type: 'date', value: toLocalInput(new Date()).slice(0, 10) });
  openDialog({
    title: 'Serie beenden',
    body: h('div', { class: 'stack' }, h('p', null, `Jeden ${WEEKDAYS[s.weekday - 1]}, ${s.start_time.slice(0, 5)} Uhr – ${s.type_label}`),
      field('Letzter Termin am', until),
      h('p', { class: 'small' }, 'Alle späteren Termine dieser Serie werden abgesagt (auch gebuchte). Einzeln geänderte Termine bleiben bestehen.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Serie beenden', class: 'danger', onClick: async () => { await rpc('owner_end_series', { p_token: token, p_series: s.id, p_end_date: until.value }); toast('Serie beendet.'); load(); } },
    ],
  });
}

function changeCodeDialog() {
  const a = h('input', { type: 'password', autocomplete: 'new-password' });
  const b = h('input', { type: 'password', autocomplete: 'new-password' });
  openDialog({
    title: 'Meinen Code ändern',
    body: h('div', { class: 'form-grid' }, field('Neuer Code', a, 'Mindestens 8 Zeichen'), field('Neuen Code wiederholen', b)),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Code ändern', class: 'primary', onClick: async () => { if (a.value !== b.value) throw new Error('Die beiden Eingaben stimmen nicht überein.'); await rpc('owner_change_code', { p_token: token, p_new_code: a.value }); toast('Code geändert.'); } },
    ],
  });
}

async function logout() {
  if (!(await confirmDialog('Abmelden', 'Auf diesem Gerät abmelden?', 'Abmelden'))) return;
  try { await rpc('logout', { p_token: token }); } catch { /* egal */ }
  session.clear('owner'); token = null; state = null; renderLogin();
}

// ---------------------------------------------------------------- Selbst-Anmeldungen
function inviteText() {
  return `Hallo! Hier könnt ihr eure Reitstunden am Schlosshof buchen:\n${familyLink()}\n\nBeim ersten Mal auf „Familie anlegen" tippen und eure Kinder eintragen – ich schalte euch dann frei.\n\nTipp: Seite öffnen und „Zum Startbildschirm hinzufügen" wählen, dann habt ihr die App immer dabei.`;
}

function pendingCard(p) {
  return h('article', { class: 'card highlight' },
    h('h3', null, p.display_name),
    h('p', null, p.riders.map((r) => `${r.first_name}${r.age != null ? ` (${r.age} J.)` : ''}`).join(', ')),
    p.note ? h('p', { class: 'small' }, `Nachricht: ${p.note}`) : null,
    h('p', { class: 'small' }, `Angemeldet ${relDay(p.created_at)}, ${fmt.time(p.created_at)} Uhr`),
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_approve_family', { p_token: token, p_family: p.id }), `${p.display_name} ist freigeschaltet.`) }, 'Freischalten'),
      h('button', { class: 'danger', type: 'button', onclick: async (e) => {
        if (await confirmDialog('Anmeldung ablehnen', `Die Anmeldung von „${p.display_name}" ablehnen? Die Daten werden gelöscht.`, 'Ablehnen und löschen', true)) {
          act(e.currentTarget, () => rpc('owner_delete_family', { p_token: token, p_family: p.id }), 'Anmeldung abgelehnt und gelöscht.');
        }
      } }, 'Ablehnen')),
  );
}

// ---------------------------------------------------------------- Push-Benachrichtigungen
function b64urlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function pushControls() {
  const status = h('p', { class: 'small' }, 'Wird geprüft …');
  const onBtn = h('button', { class: 'primary', type: 'button' }, 'Auf diesem Gerät einschalten');
  const offBtn = h('button', { class: 'ghost', type: 'button' }, 'Auf diesem Gerät ausschalten');
  const testHint = h('p', { class: 'small' }, 'Du bekommst eine Nachricht bei neuen Buchungen, Stornierungen, Storno-Anfragen, Terminwünschen und neuen Anmeldungen.');
  onBtn.hidden = true; offBtn.hidden = true;
  const box = h('div', { class: 'stack' }, status, h('div', { class: 'row' }, onBtn, offBtn), testHint);

  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const registration = () => navigator.serviceWorker.getRegistration();

  const refresh = async () => {
    onBtn.hidden = true; offBtn.hidden = true;
    if (location.protocol !== 'https:') { status.textContent = 'Benachrichtigungen gehen nur in der veröffentlichten App.'; return; }
    if (!supported) {
      status.textContent = isIos && !standalone
        ? 'Auf dem iPhone: Diese Seite zuerst über „Teilen → Zum Home-Bildschirm" installieren, dann die App vom Home-Bildschirm öffnen und hier einschalten.'
        : 'Dieser Browser unterstützt keine Benachrichtigungen.';
      return;
    }
    if (Notification.permission === 'denied') {
      status.textContent = 'Benachrichtigungen sind für diese Seite blockiert. Bitte in den Einstellungen des Handys/Browsers erlauben.';
      return;
    }
    const reg = await registration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) { status.textContent = '✓ Auf diesem Gerät eingeschaltet.'; offBtn.hidden = false; } else { status.textContent = 'Auf diesem Gerät aus.'; onBtn.hidden = false; }
  };

  onBtn.addEventListener('click', () => run(onBtn, async () => {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Ohne deine Erlaubnis kann die App keine Benachrichtigungen zeigen.');
    const cfg = await rpc('owner_push_config', { p_token: token });
    if (!cfg || !cfg.public_key) throw new Error('Der Benachrichtigungs-Dienst ist noch nicht bereit.');
    const reg = (await registration()) || await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(cfg.public_key) });
    const j = sub.toJSON();
    await rpc('owner_save_push_subscription', { p_token: token, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    await refresh();
  }, 'Benachrichtigungen sind eingeschaltet.'));

  offBtn.addEventListener('click', () => run(offBtn, async () => {
    const reg = await registration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) {
      await rpc('owner_remove_push_subscription', { p_token: token, p_endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    await refresh();
  }, 'Benachrichtigungen auf diesem Gerät ausgeschaltet.'));

  refresh().catch(() => { status.textContent = 'Status konnte nicht geprüft werden.'; });
  return box;
}
