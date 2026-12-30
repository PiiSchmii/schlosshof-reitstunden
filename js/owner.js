// Owner-Ansicht (Kim / Pia): Aufgaben, Kalender, Familien, Einstellungen
import { rpc, session, setUnauthorizedHandler } from './api.js';
import {
  LOGO, h, clear, icon, fmt, relDay, groupByDay, toast, openDialog, confirmDialog, run, field, empty,
  toLocalInput, fromLocalInput, ALLOWED_DISCOUNTS, priceWithRewards, priceLine, cancelThread, payBadge,
} from './ui.js';
import { pushControls } from './push.js';
import { calendarView, FREE_LEGEND, dayList, rangeOf, savedView, saveView, startOfDay, isoDay } from './calendar.js';
import {
  initCustomers, loadCustomers, viewCustomers, openCustomer, closeCustomer, lessonDialog, moneyPill, payFields, methodText, refundDialog,
  peopleMissingDocs, showMissingDocs, reviewDocs, reviewCard, announceDocs, docSettings, cashSettings,
} from './customers.js';

import { initVouchers, loadVouchers, viewVouchers } from './vouchers.js';

let root;
let token = null;
let state = null;
let tab = 'aufgaben';
let taskView = 'offen';
let settingsCat = null;
// Kalender: gewählte Ansicht (Tag/Woche/Monat/Jahr), angezeigtes und ausgewähltes Datum
const OCAL_KEY = 'schlosshof.owner.calView';
const ocal = { view: savedView(OCAL_KEY, 'monat'), cursor: startOfDay(new Date()), selected: startOfDay(new Date()) };
const ocalRange = () => rangeOf(ocal.view, ocal.cursor);
let loading = false;
let openSlots = new Set();
const askedQuestions = new Set();
const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

function mondayOf(d) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x;
}
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
// Link zur Familien-App (Hauptordner), egal ob die Verwaltung unter …/verwaltung/ läuft
const familyLink = () => new URL('../', import.meta.url).href;

export function startOwner(el) {
  root = el;
  initCustomers({ token: () => token, state: () => state, load: () => load(), render: () => render(), cardBlock, peopleBlock, sellCard: (f) => ownerCreateCardDialog(f),
    reportCards: (id) => reports().filter((r) => r.family === id).map(reportCard), showCustomer });
  initVouchers({ token: () => token, state: () => state, load: () => load(), render: () => { if (tab === 'gutscheine') render(); }, showCustomer });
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
    const [s, pending, prices, cards, done, cancelCases, info, cust] = await Promise.all([
      rpc('owner_state', { p_token: token, p_from: ocalRange().from.toISOString(), p_to: ocalRange().to.toISOString() }),
      rpc('owner_pending_families', { p_token: token }),
      rpc('owner_price_info', { p_token: token }),
      rpc('owner_cards_state', { p_token: token }),
      rpc('owner_done_tasks', { p_token: token }),
      rpc('owner_cancel_cases', { p_token: token }),
      rpc('owner_series_info', { p_token: token }),
      loadCustomers(ocalRange()),
      tab === 'gutscheine' ? loadVouchers() : null,
    ]);
    state = s;
    state.cust = cust;
    state.done = done || [];
    state.cases = cancelCases || [];
    state.info = info || { free_days: [], due: [], rounds: [] };
    // Muss bezahlt werden oder wird noch im Storno-Chat geklärt: keine Frage nach der Teilnahme
    state.tasks.attendance = state.tasks.attendance.filter((a) => { const c = caseOf(a.booking_id); return !(c && (c.outcome === 'bezahlen' || !c.outcome)); });
    state.pending = pending || [];
    state.cardInfo = cards || { type_rules: [], products: [], cards: [] };
    state.cardByBooking = new Map();
    state.cardInfo.cards.forEach((c) => c.booking_ids.forEach((id) => state.cardByBooking.set(id, c)));
    state.priceInfo = new Map(((prices && prices.bookings) || []).map((x) => [x.booking_id, x]));
    state.slotBase = new Map(((prices && prices.slots) || []).map((x) => [x.slot_id, x.base]));
    render();
    askLastMinute();
    announceDocs();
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
      h('div', { class: 'brand' }, h('img', { src: LOGO, alt: 'Logo Schlosshof' }),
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
  return state.pending.length + t.last_minute_questions.length + openCases().length + attendanceSlots().length + reports().length + gifts().length
    + t.requests.filter((r) => r.last_by === 'familie').length + t.redemptions.length + newCards().length + payCards().length
    + state.info.due.length + (movableHint() ? 1 : 0) + reviewDocs().length;
}

// Storno-Chat: Kim ist dran, oder die Stunde ist vorbei und es kam keine Antwort mehr
const caseOf = (bookingId) => state.cases.find((c) => c.booking_id === bookingId);
const isOver = (c) => new Date(c.starts_at) <= new Date();
const openCases = () => state.cases.filter((c) => !c.outcome && c.status !== 'storniert' && (c.turn === 'owner' || isOver(c)));
const waitingCases = () => state.cases.filter((c) => !c.outcome && c.status !== 'storniert' && c.turn === 'kunde' && !isOver(c));

// Bezahlung: nach jeder stattgefundenen Stunde fragen, bis alles bezahlt ist; neue Karten einmal ansehen
const payCards = () => state.cardInfo.cards.filter((c) => !c.paid_at && c.pay_due);
const newCards = () => state.cardInfo.cards.filter((c) => !c.paid_at && !c.seen && !c.pay_due);
const openEuro = (c) => Number(c.price_euro) - Number(c.paid_euro || 0);
const leadText = (min) => (min <= 0 ? 'bis Beginn' : `bis ${fmt.minutes(min)} vorher`);
const cardStatus = (c) => {
  const s = c.summary;
  return `${s.used} abgehakt · ${s.booked} gebucht${s.waiting ? ` · ${s.waiting} kurzfristig abgesagt (wartet auf Nachrücker)` : ''}${s.available ? ` · ${s.available} noch frei` : ''} – von ${s.total}`;
};

const payCard = (c, kind, amount, how) => rpc('owner_card_payment', { p_token: token, p_card: c.id, p_kind: kind, p_amount: amount ?? null, ...(how || {}) });
async function rejectCard(c, btn) {
  const n = c.summary.booked;
  if (!(await confirmDialog('Karte ablehnen', `${c.label} von ${c.rider_name} ablehnen?${n ? ` Alle kommenden Termine dieser Karte (${n}) werden abgesagt und die Plätze sind wieder frei.` : ''}${Number(c.paid_euro) > 0 ? ` Achtung: ${fmt.euro(c.paid_euro)} wurden schon bezahlt.` : ''}`, 'Karte ablehnen', true))) return;
  act(btn, () => rpc('owner_cancel_card', { p_token: token, p_card: c.id }), 'Kartenanfrage abgelehnt, die Plätze sind wieder frei.');
}
const cardHead = (c, sub) => h('div', { class: 'spread' },
  h('div', null, h('strong', null, `${c.rider_name} (${c.family_name})`), h('p', { class: 'small' }, sub)),
  h('strong', { class: 'price' }, fmt.euro(c.price_euro)));

function newCardCard(c) {
  return h('article', { class: 'card compact' },
    cardHead(c, `${c.label} · ${fmt.when(c.created_at)}${Number(c.discount_pct) > 0 ? ` · ${Number(c.discount_pct)} % Stammkunden-Rabatt` : ''}`),
    h('p', { class: 'small' }, `${c.summary.booked} von ${c.lessons} Terminen schon reserviert. Nach dem Freischalten bekommt der Kunde eine Nachricht und kann alle Termine buchen, auch wenn noch nicht bezahlt ist.`),
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: (e) => act(e.currentTarget, () => payCard(c, 'gesehen'), 'Karte freigeschaltet.') }, 'Freischalten'),
      h('button', { class: 'small', type: 'button', onclick: () => payDialog(c) }, 'Bezahlt und freischalten'),
      h('button', { class: 'danger small', type: 'button', onclick: (e) => rejectCard(c, e.currentTarget) }, 'Ablehnen')));
}

function payTaskCard(c) {
  return h('article', { class: 'card compact' },
    cardHead(c, `${c.label} · ${c.done_count} von ${c.lessons} Stunden vorbei`),
    payBadge(c),
    h('p', null, Number(c.paid_euro) > 0 ? `Ist der Rest von ${fmt.euro(openEuro(c))} jetzt bezahlt?` : 'Wurde die Karte bezahlt?'),
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: (e) => act(e.currentTarget, () => payCard(c, 'alles', null, { p_method: 'bar' }), 'Ganz bezahlt (bar).') }, 'Bar bezahlt'),
      h('button', { class: 'primary small', type: 'button', onclick: (e) => act(e.currentTarget, () => payCard(c, 'alles', null, { p_method: 'paypal' }), 'Ganz bezahlt (PayPal).') }, 'PayPal bezahlt'),
      h('button', { class: 'small', type: 'button', onclick: () => payDialog(c) }, 'Teilweise bezahlt'),
      h('button', { class: 'small', type: 'button', onclick: (e) => act(e.currentTarget, () => payCard(c, 'nichts'), 'Nach der nächsten Stunde wirst du wieder gefragt.') }, Number(c.paid_euro) > 0 ? 'Nichts Neues' : 'Gar nicht bezahlt')));
}

// ---------------------------------------------------------------- PayPal: Kunde hat eine Zahlung gemeldet
const reports = () => state.cust.reports || [];
function showCustomer(id) { tab = 'familien'; openCustomer(id); }
const reportOf = (bookingId) => reports().find((r) => r.items.some((x) => x.id === bookingId));
function reportCard(r) {
  const answer = (ok) => async (e) => {
    const btn = e.currentTarget;
    if (!ok && !(await confirmDialog('Nichts angekommen?', `${r.name} bekommt eine Nachricht, dass ${fmt.euro(r.amount)} noch nicht da sind. Der Betrag gilt wieder als offen.`, 'Nicht angekommen'))) return;
    const res = await act(btn, () => rpc('owner_paypal_answer', { p_token: token, p_id: r.id, p_ok: ok }), ok ? 'Als bezahlt eingetragen.' : 'Der Kunde bekommt Bescheid.');
    if (res && (Number(res.rest) > 0 || res.credit)) openDialog({ title: 'Kurz beachten', body: h('div', { class: 'stack' },
      res.credit ? h('p', null, `${res.credit === 1 ? 'Eine Stunde wurde' : `${res.credit} Stunden wurden`} inzwischen abgesagt. Das Geld dafür ist jetzt Guthaben beim Kunden.`) : null,
      Number(res.rest) > 0 ? h('p', null, `${fmt.euro(res.rest)} gehören zu etwas, das es nicht mehr gibt. Bitte klär das mit ${r.name}.`) : null), actions: [{ label: 'Alles klar', class: 'primary' }] });
  };
  return h('article', { class: 'card compact' },
    h('div', { class: 'spread' }, h('strong', null, `${r.name}: per PayPal bezahlt`), h('strong', { class: 'price' }, fmt.euro(r.amount))),
    h('p', { class: 'small' }, `Gemeldet: ${fmt.when(r.at)}`),
    h('div', null, r.items.map((x) => h('button', { class: 'line', type: 'button', onclick: () => showCustomer(r.family) }, h('span', { class: 'spread' },
      h('span', null, h('strong', null, `${x.rider}: ${x.title}`), h('br'), h('span', { class: 'small' }, x.kind === 'stunde' ? fmt.when(x.at) : 'Karte')), h('span', { class: 'price' }, fmt.euro(x.amount)))))),
    h('p', null, 'Ist das Geld bei PayPal angekommen?'),
    h('div', { class: 'two-buttons' }, h('button', { class: 'primary', type: 'button', onclick: answer(true) }, 'Ja'),
      h('button', { type: 'button', onclick: answer(false) }, 'Nein')));
}

// ---------------------------------------------------------------- Gutschein: jemand schenkt einem Kunden etwas
const gifts = () => state.cust.gifts || [];
function giftCard(g) {
  const yes = (method) => async (e) => {
    const res = await act(e.currentTarget, () => rpc('owner_gift_answer', { p_token: token, p_id: g.id, p_ok: true, p_method: method }), 'Bezahlt. Das Geschenk ist gutgeschrieben.');
    if (res?.applied && res.left !== undefined) toast(`Bezahlt. Der Betrag ist schon von ${res.applied === 1 ? 'einem gebuchten Termin' : `${res.applied} gebuchten Terminen`} abgezogen.`);
    else if (res?.applied) toast(res.applied === 1 ? 'Bezahlt. Ein schon gebuchter Termin ist damit bezahlt.' : `Bezahlt. ${res.applied} schon gebuchte Termine sind damit bezahlt.`);
  };
  const no = async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog('Kein Geld bekommen?', `Der Gutschein von ${g.giver} wird abgelehnt und nichts gutgeschrieben. ${g.giver} sieht das beim Öffnen des Links. Wenn das Geld nur noch unterwegs ist, lass die Aufgabe einfach stehen.`, 'Ablehnen', true))) return;
    act(btn, async () => { await rpc('owner_gift_answer', { p_token: token, p_id: g.id, p_ok: false }); return true; }, 'Gutschein abgelehnt.');
  };
  const btn = (m, label) => h('button', { class: g.method === m ? 'primary' : '', type: 'button', onclick: yes(m) }, label);
  return h('article', { class: 'card compact' },
    h('div', { class: 'spread' }, h('strong', null, `${g.giver} schenkt ${g.rider}`), h('strong', { class: 'price' }, fmt.euro(g.amount))),
    h('p', null, `${g.title}${g.occasion ? ` · ${g.occasion}` : ''}`), h('p', { class: 'small' }, `Kunde: ${g.name} · ${fmt.when(g.at)}`),
    h('p', null, g.method === 'paypal' ? 'Will mit PayPal bezahlen. Ist das Geld da?' : 'Will bar bezahlen. Hast du das Geld bekommen?'),
    h('div', { class: 'two-buttons' }, g.method === 'paypal' ? [btn('paypal', 'Ja, PayPal'), btn('bar', 'Ja, bar')] : [btn('bar', 'Ja, bar'), btn('paypal', 'Ja, PayPal')]),
    h('button', { class: 'small ghost', type: 'button', onclick: no }, 'Nein, ablehnen'));
}

// ---------------------------------------------------------------- Ganze Reitstunde auf einmal: wer war da, wer hat bezahlt?
const attendanceSlots = () => {
  const m = new Map();
  state.tasks.attendance.forEach((a) => { if (!m.has(a.slot_id)) m.set(a.slot_id, { id: a.slot_id, title: a.type_label, at: a.starts_at, rows: [] }); m.get(a.slot_id).rows.push(settleRow(a.booking_id, a.rider_name, a.family_name)); });
  return [...m.values()];
};
function settleRow(id, name, family, att) {
  const m = moneyOf(id); const rep = reportOf(id);
  return { id, name, family, att: att && att !== 'offen' ? att : 'war_da', card: m?.card, price: Number(m?.price || 0), gift: Number(m?.gift || 0), rep,
    pays: !!m && !m.card && !m.paid && !m.no_charge && !rep && Number(m.price) > 0, paid: !!m?.paid, method: null };
}
const settleBadge = (r) => (r.card ? h('span', { class: 'pill info' }, r.card) : r.rep ? h('span', { class: 'pill asked' }, 'PayPal gemeldet') : r.paid ? h('span', { class: 'pill free' }, 'Schon bezahlt') : r.pays ? h('span', { class: 'pill' }, `${fmt.euro(r.price)}${r.gift ? `, dazu ${fmt.euro(r.gift)} Gutschein` : ''}`) : r.gift ? h('span', { class: 'pill free' }, 'Mit Gutschein bezahlt') : null);
const settle = (slotId, rows) => rpc('owner_settle_slot', { p_token: token, p_slot: slotId, p_rows: rows.map((r) => ({ booking: r.id, att: r.att, method: r.pays ? r.method : null })) });
const settledText = (r) => (Number(r.sum) > 0 ? `Gespeichert, ${fmt.euro(r.sum)} bezahlt.` : 'Gespeichert.');

function settleCard(g) {
  const paying = g.rows.filter((r) => r.pays);
  const all = (method) => async (e) => {
    const res = await run(e.currentTarget, () => settle(g.id, g.rows.map((r) => ({ ...r, att: 'war_da', method }))));
    if (res) { toast(settledText(res)); load(); }
  };
  const who = g.rows.length > 1 ? 'Alle da' : 'War da';
  return h('article', { class: 'card compact' },
    h('div', null, h('strong', null, g.title), h('p', { class: 'small' }, fmt.when(g.at))),
    g.rows.map((r) => h('div', { class: 'spread' }, h('span', null, r.name, h('span', { class: 'small' }, ` · ${r.family}`)), settleBadge(r))),
    g.rows.some((r) => r.card) ? h('p', { class: 'small' }, 'Mit Karte: Die Stunde wird von der Karte abgezogen.') : null,
    h('div', { class: 'stack', style: { gap: '8px' } },
      paying.length ? [h('button', { class: 'primary block', type: 'button', onclick: all('bar') }, `${who}, ${paying.length > 1 ? 'alle ' : ''}bar bezahlt`),
        h('button', { class: 'primary block', type: 'button', onclick: all('paypal') }, `${who}, ${paying.length > 1 ? 'alle ' : ''}mit PayPal bezahlt`)]
        : h('button', { class: 'primary block', type: 'button', onclick: all(null) }, who),
      h('button', { class: 'block', type: 'button', onclick: () => settleDialog(g) }, 'Einzeln einstellen')));
}

function settleDialog(g) {
  const rows = g.rows.map((r) => ({ ...r }));
  const box = h('div', { class: 'stack' }); const sum = h('p', { class: 'result' });
  const seg = (label, opts, cur, pick) => h('div', { class: 'segmented', role: 'group', 'aria-label': label }, opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(cur === v), onclick: () => { pick(v); draw(); } }, t)));
  const setAll = (fn) => () => { rows.forEach(fn); draw(); };
  const paying = rows.some((r) => r.pays);
  function draw() {
    clear(box, rows.map((r) => h('div', { class: 'person' }, h('div', { class: 'spread' }, h('strong', null, r.name), settleBadge(r)),
      seg(`${r.name}: da?`, [['war_da', 'War da'], ['war_nicht_da', 'Nicht da']], r.att, (v) => { r.att = v; }),
      r.pays ? seg(`${r.name}: bezahlt?`, [[null, 'Noch offen'], ['bar', 'Bar'], ['paypal', 'PayPal']], r.method, (v) => { r.method = v; }) : null)));
    clear(sum, h('strong', null, `Bezahlt: ${fmt.euro(rows.filter((r) => r.pays && r.method).reduce((a, r) => a + r.price, 0))}`));
  }
  draw();
  openDialog({
    title: `${g.title}, ${fmt.when(g.at)}`,
    body: h('div', { class: 'stack' }, h('div', { class: 'row' }, h('button', { class: 'small', type: 'button', onclick: setAll((r) => { r.att = 'war_da'; }) }, 'Alle da'),
      paying ? [h('button', { class: 'small', type: 'button', onclick: setAll((r) => { r.method = 'bar'; }) }, 'Alle bar'), h('button', { class: 'small', type: 'button', onclick: setAll((r) => { r.method = 'paypal'; }) }, 'Alle PayPal')] : null),
    box, paying ? sum : null, h('p', { class: 'small' }, 'Wer nicht da war, muss trotzdem bezahlen. Bei einer Karte ist die Stunde dann weg. Ausnahmen kannst du danach beim Kunden eintragen.')),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Speichern', class: 'primary', onClick: async () => { toast(settledText(await settle(g.id, rows))); load(); } }],
  });
}

function payDialog(c) {
  const amount = h('input', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', placeholder: `offen: ${fmt.euro(openEuro(c))}` });
  const pf = payFields();
  const send = (label, cls, kind, okText) => ({ label, class: `${cls} block`, onClick: async () => {
    if (kind === 'teil' && !(Number(amount.value) > 0)) throw new Error('Bitte den bezahlten Betrag eintragen.');
    await payCard(c, kind, kind === 'teil' ? Number(amount.value) : null, kind === 'alles' || kind === 'teil' ? pf.get() : null); toast(okText); load();
  } });
  openDialog({
    title: `Bezahlung – ${c.rider_name}`,
    body: h('div', { class: 'stack' },
      h('p', null, `${c.label}: ${fmt.euro(c.price_euro)}`), payBadge(c),
      (c.payments || []).length ? h('ul', { class: 'plain small' }, c.payments.map((p) => h('li', null, `${fmt.short(p.at)}: ${fmt.euro(p.amount)}${p.method ? `, ${methodText(p.method)}` : ''}`))) : null,
      c.paid_at ? null : pf.body,
      c.paid_at ? null : field('Teilbetrag in €', amount, 'Nur ausfüllen, wenn ein Teil bezahlt wurde.')),
    actions: [
      ...(c.paid_at ? [] : [
        send(`Ganz bezahlt (${fmt.euro(openEuro(c))})`, 'primary', 'alles', 'Ganz bezahlt.'),
        send('Teilbetrag speichern', '', 'teil', 'Teilzahlung gespeichert.'),
        send(Number(c.paid_euro) > 0 ? 'Nichts Neues bezahlt' : 'Gar nicht bezahlt', '', 'nichts', 'Nach der nächsten Stunde wirst du wieder gefragt.')]),
      ...((c.payments || []).length && !c.prepaid ? [send('Letzte Zahlung zurücknehmen', 'danger', 'zurueck', 'Zahlung zurückgenommen.')] : []),
      { label: 'Schließen', class: 'ghost block' },
    ],
  });
}

// Auch wer nicht da war, muss bezahlen; bei Karten ist die Stunde dann weg. Ausnahmen gehen über lessonDialog
const attLabels = () => ({ yes: 'War da', no: 'War nicht da' });
// Alles, was lessonDialog über eine Buchung wissen muss
function moneyOf(bookingId) {
  const m = state.cust.money.get(bookingId);
  if (!m) return null;
  return { ...m, title: `${m.type}, ${fmt.when(m.at)}`, card: state.cardByBooking.get(bookingId)?.label || m.card, over: new Date(m.ends_at) <= new Date() };
}

function adjustCardDialog(c) {
  const auto = c.summary.used - c.used_adjust;
  const sel = h('select', null, Array.from({ length: c.lessons + 1 }, (_, n) => h('option', { value: n, selected: n === c.summary.used }, `${n} von ${c.lessons}`)));
  openDialog({
    title: `${c.label} – ${c.rider_name}`,
    body: h('div', { class: 'stack' },
      h('p', null, cardStatus(c)),
      field('Verbrauchte Stunden', sel),
      h('p', { class: 'small' }, `Automatisch gezählt: ${auto} (Stunden, bei denen der Kunde da war oder einfach nicht kam, und kurzfristig abgesagte Stunden, die niemand übernommen hat). Hier kannst du die Zahl von Hand ändern.`)),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Speichern', class: 'primary', onClick: async () => { await rpc('owner_adjust_card', { p_token: token, p_card: c.id, p_used_adjust: Number(sel.value) - auto }); toast('Gespeichert.'); load(); } },
    ],
  });
}

// Ersparnis einer Karte (Vergleichspreis von Kim oder automatisch Anzahl × Stundenpreis)
const normalOf = (p) => (p.normal_price_euro != null ? Number(p.normal_price_euro) : (p.auto_normal_euro != null ? Number(p.auto_normal_euro) : null));
const savingText = (p) => {
  const n = normalOf(p);
  return n != null && n > Number(p.price_euro) ? ` (statt ${fmt.euro(n)}, spart ${fmt.euro(n - Number(p.price_euro))})` : '';
};
// Passende Karte mit freier Stunde für eine Person und einen Stundentyp
const usableCardFor = (riderId, typeId) => state.cardInfo.cards.find((c) => c.rider_id === riderId && c.lesson_type_id === typeId && c.summary.available > 0);

function ownerCreateCardDialog(f) {
  const products = state.cardInfo.products.filter((p) => p.active);
  const prod = h('select', null, products.map((p) => h('option', { value: p.id }, `${p.label} – ${fmt.euro(p.price_euro)}`)));
  const rider = h('select', null, f.riders.filter((r) => r.active).map((r) => h('option', { value: r.id }, r.first_name)));
  const paid = h('input', { type: 'checkbox', checked: true });
  if (!products.length) { toast('Bitte zuerst unter „Einstellungen“ eine Karte anlegen.'); return; }
  if (!f.riders.some((r) => r.active)) { toast('Bitte zuerst eine Person hinzufügen.'); return; }
  const pf = payFields();
  paid.addEventListener('change', () => { pf.body.hidden = !paid.checked; });
  const bookNow = h('input', { type: 'checkbox', checked: true });
  openDialog({
    title: `Reitstundenkarte – ${f.display_name}`,
    body: h('div', { class: 'form-grid' }, field('Karte', prod), field('Für', rider),
      h('label', { class: 'check' }, paid, 'Ist schon bezahlt'), pf.body,
      h('label', { class: 'check' }, bookNow, 'Danach gleich die ausgemachten Termine eintragen'),
      h('p', { class: 'small' }, 'Ohne Haken bei „bezahlt“ fragt dich die App nach jeder Stunde, ob bezahlt wurde.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Anlegen', class: 'primary',
        onClick: async () => {
          const id = await rpc('owner_create_card', { p_token: token, p_product: prod.value, p_rider: rider.value, p_paid: paid.checked, ...(paid.checked ? pf.get() : {}) });
          toast('Karte angelegt.');
          await load();
          const c = state.cardInfo.cards.find((x) => x.id === id);
          if (c && bookNow.checked) setTimeout(() => ownerCardBookDialog(c), 0);
        },
      },
    ],
  });
}

async function ownerCardBookDialog(c) {
  const max = c.summary.available;
  let list;
  try { list = await rpc('owner_card_open_slots', { p_token: token, p_card: c.id }); } catch (e) { toast(e.message); return; }
  if (!list.length) { toast('Es gibt keinen passenden freien Termin. Lege zuerst einen Termin im Kalender an.'); return; }
  const boxes = list.map((s) => h('input', { type: 'checkbox', value: s.id }));
  const counter = h('p', { class: 'pill info' });
  const upd = () => {
    const n = boxes.filter((b) => b.checked).length;
    counter.textContent = `${n} von höchstens ${max} ausgewählt`;
    boxes.forEach((b) => { b.disabled = !b.checked && n >= max; });
  };
  boxes.forEach((b) => b.addEventListener('change', upd));
  upd();
  openDialog({
    title: `Termine eintragen – ${c.rider_name}`,
    body: h('div', { class: 'stack' },
      h('p', null, `${c.label}: noch ${max} ${max === 1 ? 'Stunde' : 'Stunden'} frei. Wähle die Termine, die ihr ausgemacht habt.`),
      counter,
      h('div', { class: 'stack' }, list.map((s, i) => h('label', { class: 'check' }, boxes[i],
        `${fmt.when(s.starts_at)} · ${s.free} von ${s.capacity} frei`))),
      h('p', { class: 'small' }, 'Fehlt ein Termin? Lege ihn im Kalender an (auch als einzelnen Termin), dann taucht er hier auf.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Eintragen', class: 'primary',
        onClick: async () => {
          const ids = boxes.filter((b) => b.checked).map((b) => b.value);
          if (!ids.length) throw new Error('Bitte mindestens einen Termin auswählen.');
          let ok = 0;
          try {
            for (const id of ids) { await rpc('owner_book_card', { p_token: token, p_card: c.id, p_slot: id }); ok += 1; }
          } finally { if (ok) load(); }
          toast(`${ok} ${ok === 1 ? 'Termin' : 'Termine'} von der Karte eingetragen.`);
        },
      },
    ],
  });
}

function render() {
  const y = window.scrollY;
  const tabs = [
    { id: 'aufgaben', label: 'Aufgaben', icon: 'tasks', count: taskCount() },
    { id: 'kalender', label: 'Kalender', icon: 'calendar' },
    { id: 'familien', label: 'Kunden', icon: 'people' },
    { id: 'gutscheine', label: 'Gutscheine', icon: 'gift' },
    { id: 'einstellungen', label: 'Einstellungen', icon: 'gear' },
  ];
  const content = { aufgaben: viewTasks, kalender: viewCalendar, familien: () => viewCustomers(newFamilyDialog), gutscheine: viewVouchers, einstellungen: viewSettings }[tab]();
  clear(root, h('div', { class: 'app' },
    h('header', { class: 'topbar' },
      h('img', { src: LOGO, alt: '' }),
      h('div', { class: 'title' }, h('strong', null, 'Reitstunden-Verwaltung'), h('span', null, `Angemeldet: ${state.me}`)),
      h('button', { type: 'button', onclick: () => load() }, 'Aktualisieren'),
    ),
    h('main', null, content),
    h('nav', { class: 'tabbar', 'aria-label': 'Bereiche' }, h('div', { class: 'inner' },
      tabs.map((t) => h('button', {
        type: 'button', 'aria-current': tab === t.id ? 'page' : null,
        onclick: () => { tab = t.id; closeCustomer(); render(); window.scrollTo(0, 0); },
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
  const sections = [];

  if (state.pending.length) sections.push(section('Neue Anmeldungen', state.pending.map(pendingCard)));
  if (reports().length) sections.push(section('PayPal-Zahlung angekommen?', reports().map(reportCard)));
  if (gifts().length) sections.push(section('Gutschein bezahlt?', gifts().map(giftCard)));
  if (payCards().length) sections.push(section('Wurde bezahlt?', payCards().map(payTaskCard)));
  if (state.info.due.length) sections.push(section('Serie endet: weiterführen?', state.info.due.map(dueCard)));
  if (newCards().length) sections.push(section('Kartenanfragen', newCards().map(newCardCard)));
  if (movableHint()) sections.push(section('Einmal im Jahr', [movableCard()]));
  if (reviewDocs().length) sections.push(section('Unterlagen prüfen', reviewDocs().map(reviewCard)));

  if (t.last_minute_questions.length) sections.push(section('Platz frei geworden', t.last_minute_questions.map((q) => h('article', { class: 'card highlight' },
    h('h3', null, `${q.type_label} · ${relDay(q.starts_at)}, ${fmt.time(q.starts_at)} Uhr`),
    h('p', null, `${q.cancelled_rider} wurde storniert (${q.cancelled_by === 'owner' ? 'von dir' : 'vom Kunden'}). Noch ${q.hours_left} Stunden bis Beginn.`),
    h('div', { class: 'row' },
      h('button', { class: 'accent', type: 'button', onclick: () => lastMinuteDialog(q) }, 'Nachrücker-Aktion anbieten'),
      h('button', { class: 'ghost', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_decide_last_minute', { p_token: token, p_question: q.id, p_accept: false }), 'Keine Aktion – der Platz ist einfach wieder frei.') }, 'Keine Aktion')),
  ))));

  if (openCases().length) sections.push(section('Kurzfristige Stornierungen', openCases().map(caseCard)));

  if (myTurnRequests.length) sections.push(section('Terminwünsche', myTurnRequests.map(requestCard)));

  if (t.attendance.length) sections.push(section('Wer war da?', attendanceSlots().map(settleCard)));

  if (t.redemptions.length) sections.push(section('Belohnungen einlösen', t.redemptions.map((r) => h('article', { class: 'card compact' },
    h('div', { class: 'bonus' }, icon('gift'), `Nachrücker-Bonus: ${fmt.reward(r.reward_type, r.reward_value)}`),
    h('p', null, `${r.rider_name} (${r.family_name}) · ${r.type_label}, ${fmt.when(r.starts_at)}`),
    payLine(r.booking_id),
    h('div', { class: 'row' }, h('button', { class: 'primary small', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_mark_redeemed', { p_token: token, p_booking: r.booking_id, p_kind: r.kind }), 'Als eingelöst abgehakt.') }, 'Eingelöst')),
  ))));

  if (state.info.rounds.length) sections.push(section('Stammkunden haben gerade Vorrang', state.info.rounds.map(roundCard)));

  const missing = peopleMissingDocs();
  if (missing) sections.push(section('Unterschriften', [h('article', { class: 'card compact' },
    h('p', null, `Bei ${missing} ${missing === 1 ? 'Person' : 'Personen'} fehlt eine Unterschrift oder sie muss erneuert werden.`),
    h('div', { class: 'row' }, h('button', { class: 'small', type: 'button', onclick: () => { showMissingDocs(); tab = 'familien'; render(); window.scrollTo(0, 0); } }, 'Ansehen')))]));

  if (waitingCases().length) sections.push(section('Stornierung abgelehnt – wartet auf Antwort', waitingCases().map(caseCard)));

  if (waitingRequests.length) sections.push(section('Warten auf Antwort', waitingRequests.map((r) => h('article', { class: 'card compact' },
    h('p', null, `${r.rider_name} (${r.family_name}) · ${r.type_label}`),
    h('p', { class: 'small' }, `Dein Vorschlag: ${last(r.proposals).options.map(fmt.when).join(' / ')}`),
  ))));

  return [h('h1', null, 'Aufgaben'), taskSwitch(),
    taskView === 'erledigt' ? viewDone() : (sections.length ? sections : empty('Alles erledigt. Schön!'))];
}

// ---------------------------------------------------------------- Storno-Chat
const ownerThread = (c) => cancelThread(c.messages, 'owner', { owner: 'Du', kunde: c.family_name });
function casePill(bookingId) {
  const c = caseOf(bookingId);
  if (!c) return null;
  if (!c.outcome) return c.rejected ? h('span', { class: 'pill warn' }, 'Storno wird geklärt') : null;
  return {
    ersatz: h('span', { class: 'pill free' }, `${c.sub_name || 'Ersatz'} reitet statt ${c.orig_name}`),
    bezahlen: h('span', { class: 'pill danger' }, 'Kommt nicht – muss bezahlt werden'),
  }[c.outcome] || null;
}

// Tausch: jemand aus der Kundenliste übernimmt die Stunde. x: Fall oder Buchung mit Termin
function swapDialog(x, message = '') {
  const waitingIds = state.pending.map((f) => f.id);
  const inSlot = state.slots.find((s) => s.id === x.slot_id)?.bookings.filter((b) => b.status !== 'storniert').map((b) => b.rider_id) || [];
  const who = x.orig_name || x.rider_name; const want = (x.sub_name || '').trim().toLowerCase();
  const people = state.families.filter((f) => f.active && !waitingIds.includes(f.id)).flatMap((f) => f.riders.filter((r) => r.active && r.id !== x.rider_id && !inSlot.includes(r.id)).map((r) => ({ id: r.id, name: r.first_name, family: f.display_name, same: f.riders.some((y) => y.id === x.rider_id) })))
    .sort((a, b) => a.name.localeCompare(b.name, 'de') || a.family.localeCompare(b.family, 'de'));
  const words = want.split(/[^\p{L}-]+/u).filter(Boolean);
  const match = x.sub_rider ? people.filter((p) => p.id === x.sub_rider) : want ? people.filter((p) => words.includes(p.name.toLowerCase())) : [];
  const sel = h('select', null, h('option', { value: '' }, 'Bitte auswählen'), people.map((p) => h('option', { value: p.id, selected: match.length === 1 && match[0].id === p.id }, `${p.name} (${p.family})`)));
  const info = h('p', { class: 'small' });
  const tell = () => { info.textContent = people.find((p) => p.id === sel.value)?.same ? 'Gleiches Konto: Nur der Name wird getauscht, bezahlt wird wie bisher.' : `${who} wird ausgetragen und muss nichts bezahlen. Die neue Person wird eingetragen und bezahlt die Stunde. Beide sehen das gleich in ihrer App.`; };
  sel.addEventListener('change', tell); tell();
  const msg = h('textarea', { maxlength: 300, rows: 2 }); msg.value = message;
  const hint = !want ? null : match.length === 1 ? `${who} hat ${x.sub_name} vorgeschlagen. Bitte schau, ob das die richtige Person ist.`
    : match.length ? `${who} hat ${x.sub_name} vorgeschlagen. Den Namen gibt es ${match.length} Mal, bitte wähl die richtige Person.` : `${who} hat ${x.sub_name} vorgeschlagen. Diesen Namen gibt es in deiner Kundenliste nicht.`;
  openDialog({
    title: `Wer reitet statt ${who}?`,
    body: h('div', { class: 'form-grid' }, h('p', null, `${x.type_label} · ${fmt.when(x.starts_at)}`), hint ? h('p', { class: 'result' }, hint) : null,
      field('Person aus deiner Kundenliste', sel), field(`Nachricht an ${who} (freiwillig)`, msg),
      info),
    actions: [
      { label: 'Tauschen', class: 'primary block', onClick: async () => {
        if (!sel.value) throw new Error('Bitte eine Person auswählen.');
        const r = await rpc('owner_swap_booking', { p_token: token, p_booking: x.booking_id, p_rider: sel.value, p_message: msg.value || null });
        toast(`${r.name} ist eingetragen, ${who} ist ausgetragen.`); load();
      } },
      want && !match.length ? { label: `${x.sub_name} hat kein Konto, darf aber reiten`, class: 'block', onClick: async () => {
        if (!(await confirmDialog(`${x.sub_name} darf reiten?`, `Die Stunde bleibt beim Konto von ${who} und wird auch von dort bezahlt.`, 'Ja, darf reiten'))) return false;
        await rpc('owner_cancel_answer', { p_token: token, p_booking: x.booking_id, p_action: 'ersatz', p_message: msg.value || null });
        toast(`${x.sub_name} ist als Ersatz bestätigt.`); load(); return true;
      } } : null,
      { label: 'Abbrechen', class: 'ghost block' },
    ].filter(Boolean),
  });
}

function caseCard(c) {
  const lastMsg = last(c.messages);
  const state1 = !c.rejected ? (c.sub_name ? `möchte kurzfristig stornieren. ${c.sub_name} kann übernehmen` : 'möchte kurzfristig stornieren')
    : c.turn === 'kunde' ? (isOver(c) ? 'Es kam keine Antwort mehr, die Stunde ist vorbei.' : 'Du hast geantwortet.')
      : c.sub_name ? `schlägt vor: ${c.sub_name} reitet` : lastMsg?.kind === 'keine' ? 'hat keine Alternative gefunden' : 'hat dir geschrieben';
  return h('article', { class: 'card' },
    h('h3', null, `${c.orig_name || c.rider_name} (${c.family_name})`),
    h('p', null, `${c.type_label} · ${fmt.when(c.starts_at)}`),
    h('p', null, h('strong', null, state1)),
    lastMsg?.body ? h('div', { class: lastMsg.by === 'owner' ? 'bubble me' : 'bubble' }, h('p', { class: 'pre' }, lastMsg.body)) : null,
    h('div', { class: 'row' },
      !c.rejected ? [
        h('button', { class: c.sub_name ? 'primary' : '', type: 'button', onclick: () => swapDialog(c) }, c.sub_name ? `${c.sub_name} eintragen` : 'Jemand anderen eintragen'),
        h('button', { class: c.sub_name ? '' : 'primary', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_cancel_answer', { p_token: token, p_booking: c.booking_id, p_action: 'stornieren' }), 'Stornierung bestätigt.') }, 'Stornierung bestätigen'),
        h('button', { type: 'button', onclick: () => caseDialog(c) }, 'Ablehnen …'),
      ] : [
        h('button', { class: c.sub_name ? 'primary' : '', type: 'button', onclick: () => swapDialog(c) }, c.sub_name ? `${c.sub_name} eintragen` : 'Jemand anderen eintragen'),
        h('button', { type: 'button', onclick: () => caseDialog(c) }, 'Antworten / entscheiden'),
      ]));
}

// Verlauf ansehen, Text antippen oder selbst schreiben, entscheiden. Der Kunde sieht alles in seiner App.
async function caseDialog(c) {
  if (c.outcome || c.status === 'storniert') {
    openDialog({ title: 'Storno-Chat', body: ownerThread(c), actions: [{ label: 'Schließen', class: 'primary' }] });
    return;
  }
  let texts = [];
  try { texts = await rpc('owner_reply_texts', { p_token: token }) || []; } catch (e) { toast(e.message); return; }
  const msg = h('textarea', { maxlength: 300, rows: 3, placeholder: 'z. B. Die Pferde sind schon fest eingeteilt.' });
  const remember = h('input', { type: 'checkbox' });
  const list = h('div', { class: 'stack', style: { gap: '8px' } });
  const draw = () => clear(list, texts.length
    ? texts.map((x) => h('div', { class: 'suggest' },
      h('button', {
        type: 'button', class: 'small',
        onclick: () => {
          const now = msg.value.trim();
          if (!now.includes(x.body)) msg.value = (now ? `${now} ${x.body}` : x.body).slice(0, 300);
        },
      }, x.body),
      h('button', {
        type: 'button', class: 'small ghost', 'aria-label': `Vorschlag löschen: ${x.body}`,
        onclick: async (e) => {
          const r = await run(e.currentTarget, () => rpc('owner_delete_reply_text', { p_token: token, p_id: x.id }), 'Vorschlag gelöscht.');
          if (r !== undefined) { texts = texts.filter((y) => y.id !== x.id); draw(); }
        },
      }, '✕')))
    : h('p', { class: 'small' }, 'Noch keine Vorschläge.'));
  draw();
  const send = (label, cls, action, okText) => ({
    label, class: `${cls} block`,
    onClick: async () => {
      if (action === 'text' && !msg.value.trim()) throw new Error('Bitte zuerst eine Nachricht schreiben.');
      await rpc('owner_cancel_answer', { p_token: token, p_booking: c.booking_id, p_action: action, p_message: msg.value, p_remember: remember.checked });
      toast(okText); load();
    },
  });
  openDialog({
    title: c.rejected ? 'Antworten / entscheiden' : 'Stornierung ablehnen',
    body: h('div', { class: 'stack' },
      h('p', null, `${c.orig_name || c.rider_name} (${c.family_name}) · ${c.type_label}, ${fmt.when(c.starts_at)}`),
      ownerThread(c),
      h('p', { class: 'small' }, 'Vorschlag antippen oder selbst schreiben:'),
      list,
      field('Nachricht an den Kunden (freiwillig)', msg),
      h('label', { class: 'check' }, remember, 'Diesen Text als Vorschlag merken')),
    actions: c.rejected ? [
      { label: c.sub_name ? `${c.sub_name} eintragen` : 'Jemand anderen eintragen', class: c.sub_name ? 'primary block' : 'block', onClick: () => { setTimeout(() => swapDialog(c, msg.value), 0); } },
      c.sub_name ? send(`${c.sub_name} passt nicht`, '', 'ablehnen', 'Abgelehnt – der Kunde kann noch einmal antworten.') : null,
      send('Nur Nachricht schicken', '', 'text', 'Nachricht geschickt.'),
      send('Stunde muss bezahlt werden', 'danger', 'bezahlen', 'Der Kunde sieht jetzt, dass er bezahlen muss.'),
      send('Doch kostenlos stornieren', '', 'stornieren', 'Kostenlos storniert.'),
      { label: 'Abbrechen', class: 'ghost block' },
    ].filter(Boolean) : [
      send('Stornierung ablehnen', 'danger', 'ablehnen', 'Abgelehnt – der Kunde kann jetzt antworten.'),
      { label: 'Abbrechen', class: 'ghost block' },
    ],
  });
}

function taskSwitch() {
  const b = (id, label) => h('button', {
    type: 'button', 'aria-pressed': String(taskView === id),
    onclick: () => { taskView = id; render(); window.scrollTo(0, 0); },
  }, label);
  return h('div', { class: 'segmented', role: 'group', 'aria-label': 'Aufgaben anzeigen' },
    b('offen', `Zu erledigen${taskCount() ? ` (${taskCount()})` : ''}`), b('erledigt', `Erledigt (${state.done.length})`));
}

// ---------------------------------------------------------------- Erledigte Aufgaben (7 Tage)
const DONE_KIND = {
  teilnahme: 'Teilnahme', storno: 'Storno-Anfrage', karte: 'Karte',
  bonus: 'Nachrücker-Bonus eingelöst', nachruecker: 'Platz frei geworden', anmeldung: 'Neue Anmeldung',
};
function doneResult(d) {
  const card = d.info === 'karte';
  const map = {
    teilnahme: { war_da: 'War da', war_nicht_da: card ? 'War nicht da (Kartenstunde)' : 'War nicht da' },
    storno: { bestaetigt: 'Stornierung bestätigt', abgelehnt: 'Stornierung abgelehnt', ersatz: `Ersatz reitet: ${d.info || ''}`, bezahlen: 'Muss bezahlt werden', kommt: 'Kommt doch' },
    karte: { bestaetigt: 'Ganz bezahlt', abgelehnt: 'Abgelehnt' },
    bonus: { eingeloest: 'Eingelöst' },
    nachruecker: { ja: `Aktion angeboten${d.info ? `: ${d.info}` : ''}`, nein: 'Keine Aktion' },
    anmeldung: { freigegeben: 'Freigegeben' },
  };
  return (map[d.kind] || {})[d.result] || d.result;
}
const daysLeft = (d) => Math.max(1, 7 - Math.floor((Date.now() - new Date(d.done_at)) / 86400000));

function viewDone() {
  if (!state.done.length) return empty('In den letzten 7 Tagen wurde nichts erledigt.');
  return [
    h('p', { class: 'small muted' }, 'Erledigte Aufgaben bleiben 7 Tage hier. So lange kannst du sie noch ändern oder wieder öffnen – danach verschwinden sie.'),
    groupByDay(state.done, (d) => d.done_at).map((g) => h('section', { class: 'stack' },
      h('h2', { class: 'day-label' }, relDay(g.date)), g.items.map(doneCard))),
  ];
}

function reopen(d, btn, okText) {
  return act(btn, () => rpc('owner_reopen_task', { p_token: token, p_kind: d.kind, p_ref: d.ref_id }), okText);
}

function doneCard(d) {
  let controls = null;
  if (d.kind === 'teilnahme' && d.can_reopen) {
    const other = d.result === 'war_da' ? 'war_nicht_da' : 'war_da';
    const lab = { war_da: 'Doch da gewesen', war_nicht_da: 'Doch nicht da gewesen' };
    controls = h('div', { class: 'row' },
      h('button', { class: 'small', type: 'button', onclick: (e) => setAttendance(d.ref_id, other, e.currentTarget) }, lab[other]),
      h('button', { class: 'small ghost', type: 'button', onclick: (e) => reopen(d, e.currentTarget, 'Wieder bei „Zu erledigen“.') }, 'Wieder öffnen'));
  } else if (d.can_reopen) {
    const label = {
      storno: 'Doch noch einmal entscheiden', karte: d.result === 'bestaetigt' ? 'Doch nicht ganz bezahlt' : 'Doch noch einmal entscheiden',
      bonus: 'Doch nicht eingelöst', nachruecker: 'Doch noch einmal entscheiden',
    }[d.kind] || 'Wieder öffnen';
    controls = h('div', { class: 'row' },
      h('button', { class: 'small ghost', type: 'button', onclick: (e) => reopen(d, e.currentTarget, d.kind === 'karte' && d.result === 'bestaetigt' ? 'Letzte Zahlung zurückgenommen.' : 'Wieder bei „Zu erledigen“.') }, label));
  } else {
    const why = {
      anmeldung: 'Ändern unter „Kunden“.',
      storno: d.result === 'bestaetigt' ? 'Rückgängig: die Person im Kalender wieder eintragen.' : null,
      karte: 'Ändern unter „Kunden“ bei der Karte.',
      nachruecker: 'Der Platz ist schon vergeben oder der Buchungsschluss vorbei.',
    }[d.kind];
    controls = why ? h('p', { class: 'small muted' }, why) : null;
  }
  return h('article', { class: 'card compact' },
    h('div', { class: 'spread' },
      h('span', { class: 'small muted' }, `${DONE_KIND[d.kind] || d.kind} · ${fmt.time(d.done_at)} Uhr`),
      h('span', { class: 'small muted' }, `noch ${daysLeft(d)} ${daysLeft(d) === 1 ? 'Tag' : 'Tage'}`)),
    h('p', null, h('strong', null, d.title)),
    h('p', null, h('span', { class: 'pill free' }, doneResult(d))),
    d.kind === 'storno' && d.info && d.result !== 'ersatz' ? h('p', { class: 'small pre' }, `Deine Nachricht: ${d.info}`) : null,
    controls);
}

const section = (title, children) => h('section', { class: 'stack' }, h('h2', { class: 'day-label' }, title), children);
const last = (arr) => (arr && arr.length ? arr[arr.length - 1] : null);

async function setAttendance(bookingId, value, btn) {
  const r = await run(btn, () => rpc('owner_set_attendance', { p_token: token, p_booking: bookingId, p_value: value }));
  if (r === undefined) return;
  const onCard = state.cardByBooking.has(bookingId);
  toast(value === 'offen' ? 'Zurückgesetzt.' : value === 'war_nicht_da' && onCard ? 'War nicht da: 1 Stunde von der Karte abgezogen.' : 'Gespeichert.');
  await load();
  // Einzelstunde: gleich nach der Bezahlung fragen, auch wenn der Kunde nicht da war
  const m = value !== 'offen' && !onCard ? moneyOf(bookingId) : null;
  if (m && !m.paid && !m.no_charge && Number(m.price) > 0 && !document.querySelector('dialog[open]')) { lessonDialog({ ...m, attendance: value }, { ask: true }); return; }
  // Kartenstunde abgehakt und noch nicht alles bezahlt: gleich nachfragen
  const c = value !== 'offen' ? state.cardByBooking.get(bookingId) : null;
  if (c && !c.paid_at && c.pay_due && !document.querySelector('dialog[open]')) payDialog(c);
}

// "Zu zahlen: 16,20 € statt 18,00 €" für Buchungen mit Belohnung
function payLine(bookingId) {
  const pi = state.priceInfo && state.priceInfo.get(bookingId);
  if (!pi) return null;
  const rewards = [pi.last_minute].filter(Boolean);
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
      h('p', { class: 'who' }, p.by === 'owner' ? 'Dein Vorschlag' : 'Kundenwunsch'),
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
  const items = (state.slots || []).map((s) => ({
    id: s.id, start: s.starts_at, end: s.ends_at, ref: s,
    title: `${s.from_request ? 'Wunsch: ' : ''}${s.type_label} (${s.taken}/${s.capacity})`,
    color: s.cancelled_at ? 'off' : s.from_request ? 'wish' : (s.taken >= s.capacity ? 'full' : 'free'),
  })).concat(state.tasks.requests.flatMap((r) => last(r.proposals).options.filter((o) => new Date(o) > new Date()).map((o, i) => ({
    id: `w-${r.id}-${i}`, start: o, end: new Date(new Date(o).getTime() + r.duration_min * 6e4).toISOString(), wish: r, title: `Wunsch: ${r.rider_name}`, color: 'wish',
  }))));
  return [
    h('div', { class: 'section-head' }, h('h1', null, 'Kalender')),
    h('button', { class: 'primary block', type: 'button', onclick: () => newLessonDialog(ocal.selected) }, 'Reitstunden anlegen'),
    calendarView({
      freeDays: state.info.free_days,
      items, view: ocal.view, cursor: ocal.cursor, selected: ocal.selected,
      legend: [{ color: 'free', label: 'Plätze frei' }, { color: 'full', label: 'ausgebucht' }, { color: 'off', label: 'abgesagt' }, { color: 'wish', label: 'Terminwunsch' }, ...FREE_LEGEND],
      onChange: (next) => {
        const before = ocalRange();
        Object.assign(ocal, next); saveView(OCAL_KEY, ocal.view);
        const after = ocalRange();
        if (before.from.getTime() !== after.from.getTime() || before.to.getTime() !== after.to.getTime()) load(); else render();
      },
      dayDetail: (date, list) => [
        dayList(list, (it) => (it.wish ? wishCard(it.wish) : ownerSlotCard(it.ref))),
        h('button', { class: 'block', type: 'button', onclick: () => newLessonDialog(date) },
          `+ Reitstunde am ${date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })} anlegen`),
        h('button', { class: 'block ghost', type: 'button', onclick: () => freeDayDialog(null, date) }, 'Tag oder Zeitraum als frei eintragen'),
      ],
    }),
  ];
}

// Offener Wunsch im Kalender: noch nichts gebucht. Wartet er auf den Kunden, gibt es nichts zu tun.
const wishCard = (r) => (r.last_by === 'familie' ? requestCard(r) : h('article', { class: 'card compact' }, h('strong', null, `${r.rider_name} · ${r.family_name}`),
  h('p', { class: 'small' }, `${r.type_label}, dein Vorschlag`), h('div', null, h('span', { class: 'pill asked' }, 'Wartet auf den Kunden'))));

function ownerSlotCard(s) {
  const active = s.bookings.filter((b) => b.status !== 'storniert');
  const cancelled = s.bookings.filter((b) => b.status === 'storniert');
  const started = new Date(s.starts_at) <= new Date();
  const isOpen = openSlots.has(s.id);
  const present = active.filter((b) => { const c = caseOf(b.id); return !(c && (c.outcome === 'bezahlen' || !c.outcome)); });
  const tags = [
    s.series_id ? h('span', { class: 'pill info' }, s.detached ? 'Serie (geändert)' : 'Serie') : null,
    s.from_request ? h('span', { class: 'pill asked' }, 'Terminwunsch') : null,
    s.cancelled_at ? h('span', { class: 'pill danger' }, 'Abgesagt') : null,
    ...s.offers.map((o) => h('span', { class: 'pill warn' }, o.status === 'aktiv' ? `Bonus aktiv: ${fmt.reward(o.reward_type, o.reward_value)}${o.reward_type === 'discount' ? ` → ${fmt.euro(priceWithRewards(s.effective_price, [o]).final)}` : ''}` : `Bonus vergeben: ${fmt.reward(o.reward_type, o.reward_value)}`)),
  ].filter(Boolean);

  const details = isOpen ? h('div', { class: 'stack' },
    started && !s.cancelled_at && present.length ? h('button', { class: 'primary block', type: 'button',
      onclick: () => settleDialog({ id: s.id, title: s.type_label, at: s.starts_at, rows: present.map((b) => settleRow(b.id, b.rider_name, b.family_name, b.attendance)) }) }, 'Wer war da, wer hat bezahlt?') : null,
    h('div', { class: 'people' }, active.length ? active.map((b) => bookingRow(s, b, started)) : h('p', { class: 'small' }, 'Noch niemand angemeldet.')),
    cancelled.length ? h('details', null, h('summary', null, `${cancelled.length} storniert`),
      cancelled.map((b) => h('p', { class: 'small' }, `${b.rider_name} (${b.family_name}) – storniert ${b.cancelled_by === 'owner' ? 'von Kim/Pia' : 'vom Kunden'}, ${fmt.when(b.cancelled_at)}${b.late_cancel ? ', kurzfristig' : ''}`))) : null,
    s.cancelled_at ? h('div', { class: 'row' },
      h('button', { class: 'small', type: 'button', onclick: (e) => restoreSlot(s, e.currentTarget) }, 'Absage zurücknehmen'),
      h('button', { class: 'small danger', type: 'button', onclick: (e) => deleteSlot(s, e.currentTarget) }, 'Ganz löschen'))
    : h('div', { class: 'row' },
      h('button', { class: 'small', type: 'button', onclick: () => addRiderDialog(s) }, 'Person eintragen'),
      h('button', { class: 'small', type: 'button', onclick: () => slotDialog(s) }, 'Bearbeiten'),
      h('button', { class: 'small danger', type: 'button', onclick: (e) => cancelSlot(s, e.currentTarget) }, 'Termin absagen'),
      h('button', { class: 'small danger', type: 'button', onclick: (e) => deleteSlot(s, e.currentTarget) }, 'Ganz löschen')),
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
    card ? h('span', { class: 'pill info' }, card.label) : moneyPill(state.cust.money.get(b.id), new Date(s.ends_at) <= new Date()),
    card && state.cust.money.get(b.id)?.no_charge ? h('span', { class: 'pill' }, 'Nicht abgezogen') : null,
    casePill(b.id),
    b.last_minute_offer_id ? h('span', { class: 'pill warn' }, b.last_minute_redeemed_at ? 'Nachrücker-Bonus eingelöst' : 'Nachrücker-Bonus einlösen') : null,
    b.status === 'storno_angefragt' ? h('span', { class: 'pill danger' }, 'Storno angefragt') : null,
  ].filter(Boolean);
  let controls;
  if (started) {
    controls = h('div', { class: 'row' },
      h('button', { class: b.attendance === 'war_da' ? 'small done' : 'small', type: 'button', 'aria-pressed': String(b.attendance === 'war_da'), onclick: (e) => setAttendance(b.id, 'war_da', e.currentTarget) }, attLabels(b.id).yes),
      h('button', { class: b.attendance === 'war_nicht_da' ? 'small done' : 'small', type: 'button', 'aria-pressed': String(b.attendance === 'war_nicht_da'), onclick: (e) => setAttendance(b.id, 'war_nicht_da', e.currentTarget) }, attLabels(b.id).no),
      b.attendance !== 'offen' ? h('button', { class: 'small ghost', type: 'button', onclick: (e) => setAttendance(b.id, 'offen', e.currentTarget) }, 'Rückgängig') : null,
      b.attendance === 'offen' ? h('button', { class: 'small ghost', type: 'button', onclick: async (e) => {
        if (await confirmDialog('Austragen', `${b.rider_name} aus diesem Termin austragen? (Z. B. wenn versehentlich eingetragen.)`, 'Austragen', true)) {
          act(e.currentTarget, () => rpc('owner_cancel_booking', { p_token: token, p_booking: b.id }), 'Ausgetragen.');
        }
      } }, 'Austragen') : null);
  } else {
    controls = h('div', { class: 'row' }, h('button', {
      class: 'small danger', type: 'button',
      onclick: async (e) => {
        if (await confirmDialog('Buchung stornieren', `${b.rider_name} aus diesem Termin austragen?`, 'Stornieren', true)) {
          act(e.currentTarget, () => rpc('owner_cancel_booking', { p_token: token, p_booking: b.id }), 'Buchung storniert.');
        }
      },
    }, 'Stornieren'),
    h('button', { class: 'small', type: 'button', onclick: () => swapDialog({ sub_name: null, ...caseOf(b.id), booking_id: b.id, slot_id: s.id, rider_id: b.rider_id, rider_name: b.rider_name, orig_name: b.rider_name, type_label: s.type_label, starts_at: s.starts_at }) }, 'Jemand anderen eintragen'));
  }
  return h('div', { class: 'person' },
    h('div', { class: 'spread' },
      h('div', null, h('strong', null, `${b.rider_name}${b.age ? ` (${b.age})` : ''}`), ' · ', b.family_name),
      h('span', { class: 'small' }, b.source === 'owner' ? 'von dir eingetragen' : b.source === 'wunsch' ? 'Terminwunsch' : `gebucht ${fmt.when(b.booked_at)}`)),
    rewards.length ? h('div', { class: 'row' }, rewards) : null,
    payLine(b.id),
    caseOf(b.id) ? h('button', { class: 'small', type: 'button', onclick: () => caseDialog(caseOf(b.id)) }, 'Storno-Chat ansehen') : null,
    controls,
    moneyOf(b.id) && (!card || started) ? h('div', { class: 'row' }, h('button', { class: 'small', type: 'button', onclick: () => lessonDialog({ ...moneyOf(b.id), attendance: b.attendance }) }, card ? 'Ausnahme eintragen' : 'Bezahlung')) : null,
  );
}

async function cancelSlot(s, btn) {
  const n = s.bookings.filter((b) => b.status !== 'storniert').length;
  if (!(await confirmDialog('Termin absagen', `${s.type_label} am ${fmt.when(s.starts_at)} absagen?${n ? ` ${n} Buchung(en) werden storniert – bitte informiere die Betroffenen.` : ''}`, 'Termin absagen', true))) return;
  act(btn, () => rpc('owner_cancel_slot', { p_token: token, p_slot: s.id }), 'Termin abgesagt.');
}

async function restoreSlot(s, btn) {
  if (!(await confirmDialog('Absage zurücknehmen', `${s.type_label} am ${fmt.when(s.starts_at)} wieder freigeben? Der Termin ist dann wieder buchbar. Wer vorher gebucht war, ist weiterhin storniert und muss neu eingetragen werden.`, 'Wieder freigeben'))) return;
  act(btn, () => rpc('owner_restore_slot', { p_token: token, p_slot: s.id }), 'Termin ist wieder buchbar.');
}

async function deleteSlot(s, btn) {
  const n = s.bookings.filter((b) => b.status !== 'storniert').length;
  const text = `${s.type_label} am ${fmt.when(s.starts_at)} ganz aus dem Kalender löschen?`
    + (n ? ` ${n} Buchung(en) werden storniert – bitte informiere die Betroffenen. Kartenstunden gehen auf die Karte zurück.` : '')
    + (s.series_id ? ' Nur dieser eine Termin wird gelöscht, die übrigen Termine der Serie bleiben.' : '')
    + ' Das kann nicht rückgängig gemacht werden.';
  if (!(await confirmDialog('Termin ganz löschen', text, 'Endgültig löschen', true))) return;
  openSlots.delete(s.id);
  act(btn, () => rpc('owner_delete_slot', { p_token: token, p_slot: s.id }), 'Termin gelöscht.');
}

function typeSelect(selected, onlyActive = true) {
  return h('select', null, state.lesson_types.filter((t) => t.active || !onlyActive || t.id === selected)
    .map((t) => h('option', { value: t.id, selected: t.id === selected }, t.label)));
}
const typeById = (id) => state.lesson_types.find((t) => t.id === id);
// Preis steht immer schon drin. Unverändert = Standardpreis (null), dann gilt er auch nach einer Preisänderung.
const defaultPrice = (t) => (t?.default_price_euro == null ? '' : String(Number(t.default_price_euro)));
const priceValue = (inp, typeId) => (inp.value === '' || Number(inp.value) === Number(typeById(typeId)?.default_price_euro) ? null : Number(inp.value));

function slotDialog(s, onDate, typeId) {
  const type = typeSelect(s ? s.lesson_type_id : ((typeId && typeById(typeId)) || state.lesson_types.find((t) => t.active))?.id);
  const defStart = onDate ? new Date(onDate) : new Date();
  if (!onDate) defStart.setDate(defStart.getDate() + 1);
  const first = toLocalInput(s ? s.starts_at : defStart);
  // Das Datum kommt vom angetippten Tag. Ein Tipp darauf klappt den Kalender aus.
  const day = h('input', { type: 'date', value: first.slice(0, 10), onclick: (e) => { try { e.currentTarget.showPicker(); } catch { /* öffnet sich von selbst */ } } });
  const dayName = h('span', { class: 'hint' });
  const showDay = () => { dayName.textContent = day.value ? `${parseDay(day.value).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. Zum Ändern antippen.` : ''; };
  day.addEventListener('change', showDay); showDay();
  const start = h('input', { type: 'time', step: 900, value: s ? first.slice(11, 16) : '10:00' });
  const endIn = h('input', { type: 'time', step: 900 });
  const setEnd = () => { const t = typeById(type.value); if (t && start.value) endIn.value = toTime(Math.min(toMin(start.value) + t.default_duration_min, 1439)); };
  const cap = h('input', { type: 'number', min: 1, max: 50, inputmode: 'numeric' });
  const price = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal' });
  const note = h('input', { maxlength: 200, value: s?.note || '' });
  const applyType = () => {
    const t = typeById(type.value); if (!t) return;
    setEnd();
    if (!s) cap.value = t.default_capacity;
    price.value = defaultPrice(t);
  };
  if (s) { endIn.value = toLocalInput(s.ends_at).slice(11, 16); cap.value = s.capacity; price.value = s.price_euro != null ? String(Number(s.price_euro)) : defaultPrice(typeById(s.lesson_type_id)); }
  else applyType();
  type.addEventListener('change', applyType);
  start.addEventListener('change', setEnd);

  openDialog({
    title: s ? 'Termin bearbeiten' : 'Einmalige Reitstunde',
    body: h('div', { class: 'form-grid' },
      h('label', null, 'Datum', day, dayName),
      field('Art der Stunde', type),
      h('div', { class: 'two keep' }, field('Beginn', start), field('Ende', endIn)),
      h('div', { class: 'two keep' }, field('Plätze', cap), field('Preis in €', price)),
      field('Hinweis (optional)', note),
      s && s.series_id ? h('p', { class: 'small' }, 'Dieser Termin gehört zu einer Serie. Die Änderung gilt nur für diesen einen Termin.') : null),
    actions: [
      ...(s ? [] : [backAction(onDate, typeId)]),
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: s ? 'Änderung speichern' : 'Anlegen', class: 'primary',
        onClick: async () => {
          if (!day.value) throw new Error('Bitte das Datum angeben.');
          if (!start.value || !endIn.value) throw new Error('Bitte Beginn und Ende angeben.');
          if (endIn.value <= start.value) throw new Error('Das Ende muss nach dem Beginn liegen.');
          await rpc('owner_save_slot', {
            p_token: token, p_id: s ? s.id : null, p_lesson_type: type.value,
            p_starts_at: fromLocalInput(`${day.value}T${start.value}`), p_ends_at: fromLocalInput(`${day.value}T${endIn.value}`),
            p_capacity: Number(cap.value), p_price_euro: priceValue(price, type.value),
            p_note: note.value || null,
          });
          toast(s ? 'Termin gespeichert.' : 'Termin angelegt – er ist sofort buchbar.');
          ocal.cursor = parseDay(day.value); ocal.selected = ocal.cursor;
          load();
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- Reitstunden anlegen: zuerst die Art wählen
function newLessonDialog(date, typeId) {
  const go = (label, text, fn) => ({ label: h('span', null, label, h('span', { class: 'sub' }, text)), class: 'block choice', onClick: () => { setTimeout(fn, 0); } });
  openDialog({
    title: 'Was möchtest du anlegen?',
    actions: [
      go('Einmalige Reitstunde', 'Ein einzelner Termin', () => slotDialog(null, date, typeId)),
      go('Regelmäßige Reitstunde', 'Z. B. immer dienstags', () => seriesDialog(typeId, date)),
      go('Zeitraum', 'Z. B. Reitferienkurs vom 1. bis 5. August, jeden Tag von 9 bis 12 Uhr', () => courseDialog(typeId, date)),
      { label: 'Abbrechen', class: 'ghost block' },
    ],
  });
}
const backAction = (date, typeId) => ({ label: 'Zurück', class: 'to-left', onClick: () => { setTimeout(() => newLessonDialog(date, typeId), 0); } });

// ---------- Ferien und Ende einer Serie
const parseDay = (s) => new Date(`${s}T00:00:00`);
const dm = (s) => fmt.short(`${s}T12:00:00`);
const isFree = (d) => { const k = isoDay(d); return state.info.free_days.some((f) => f.from <= k && k <= f.to); };
const holidaysAfter = (iso) => state.info.free_days.filter((f) => f.kind === 'ferien' && f.from > iso);
const minusDay = (iso) => isoDay(addDays(parseDay(iso), -1));
function addMonths(d, n) { const x = new Date(d); const day = x.getDate(); x.setMonth(x.getMonth() + n); if (x.getDate() !== day) x.setDate(0); return x; }

// Auswahl "bis wann?": bis zu den Ferien, 2/3/6 Monate, eigenes Datum, ohne Ende
function endPicker(getStart, { open = false, onChange = () => {} } = {}) {
  const sel = h('select');
  const own = h('input', { type: 'date' });
  const ownField = field('Letzter Tag', own);
  const fill = () => {
    const start = getStart(); const keep = sel.value;
    const hol = holidaysAfter(isoDay(addDays(parseDay(start), 13))).filter((f) => parseDay(f.from) <= addDays(new Date(), 398)).slice(0, 5);
    const opts = [
      ...hol.map((f) => [`h${f.id}`, `bis zu den ${f.label} (bis ${dm(minusDay(f.from))})`]),
      ['m1', '1 Monat'], ['m2', '2 Monate'], ['m3', '3 Monate'], ['m6', '6 Monate'], ['m12', '12 Monate'], ['own', 'eigenes Datum'],
      ...(open ? [['open', 'ohne Ende (läuft immer weiter)']] : []),
    ];
    clear(sel, opts.map(([v, l]) => h('option', { value: v }, l)));
    sel.value = opts.some(([v]) => v === keep) ? keep : opts[0][0];
  };
  const value = () => {
    if (sel.value === 'open') return null;
    if (sel.value === 'own') return own.value || '';
    if (sel.value[0] === 'm') return isoDay(addDays(addMonths(parseDay(getStart()), Number(sel.value.slice(1))), -1));
    return minusDay(state.info.free_days.find((f) => `h${f.id}` === sel.value).from);
  };
  const upd = () => { ownField.classList.toggle('hidden', sel.value !== 'own'); onChange(); };
  sel.addEventListener('change', upd); own.addEventListener('change', upd);
  fill(); ownField.classList.toggle('hidden', sel.value !== 'own');
  return { nodes: [field('Wie lange?', sel), ownField], value, refresh: fill };
}
function checkEnd(end, start) {
  if (end === '') throw new Error('Bitte den letzten Tag eintragen.');
  if (end && end < start) throw new Error('Der letzte Tag liegt vor dem ersten.');
  if (end && parseDay(end) > addDays(new Date(), 398)) throw new Error('Bitte höchstens 13 Monate im Voraus planen.');
}

// Vorrang und Rabatt für Stammkunden (von Kim frei einstellbar)
function priorityFields(s = {}) {
  const on = h('input', { type: 'checkbox', checked: s.priority ?? true });
  const days = h('input', { type: 'number', min: 1, max: 60, inputmode: 'numeric', value: s.priority_days ?? 5 });
  const pct = h('input', { type: 'number', min: 0, max: 100, step: '0.5', inputmode: 'decimal', value: Number(s.discount_pct ?? 0) });
  const min = h('input', { type: 'number', min: 1, max: 30, inputmode: 'numeric', value: s.regular_min ?? 6 });
  const more = h('div', { class: 'form-grid' },
    h('div', { class: 'two' }, field('Vorrang (Tage)', days), field('Rabatt in %', pct, '0 = kein Rabatt')),
    field('Stammkunde ab … Terminen in dieser Serie', min));
  const sync = () => more.classList.toggle('hidden', !on.checked);
  on.addEventListener('change', sync); sync();
  return {
    node: h('fieldset', null, h('legend', null, 'Stammkunden'),
      h('label', { class: 'check' }, on, 'Beim Verlängern zuerst fragen'),
      h('p', { class: 'small' }, 'Wer regelmäßig dabei war, sieht die neuen Termine vor allen anderen. Der Rabatt gilt nur für Stammkunden, die in dieser Zeit eine neue Karte buchen.'), more),
    value: () => ({ p_priority: on.checked, p_priority_days: Number(days.value) || 5, p_discount_pct: Number(pct.value) || 0, p_regular_min: Number(min.value) || 6 }),
  };
}

// Wochentage zum Antippen
function weekdayPicker(selected, onChange) {
  const set = new Set(selected);
  const btns = WEEKDAYS.map((d, i) => h('button', {
    type: 'button', 'aria-label': d, 'aria-pressed': String(set.has(i + 1)),
    onclick: (e) => { if (set.has(i + 1)) set.delete(i + 1); else set.add(i + 1); e.currentTarget.setAttribute('aria-pressed', String(set.has(i + 1))); onChange(); },
  }, d.slice(0, 2)));
  return { node: h('div', { class: 'weekdays', role: 'group', 'aria-label': 'Wochentage' }, btns), value: () => [...set].sort((a, b) => a - b) };
}

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Bestehende Serie verlängern: neue Termine, Stammkunden zuerst
function extendDialog(s) {
  const start = isoDay(addDays(parseDay(s.end_date), 1));
  const info = h('p', { class: 'pay series-preview' });
  const end = endPicker(() => start, { onChange: () => sync() });
  const prio = priorityFields(s);
  const due = state.info.due.find((d) => d.series_id === s.id);
  function sync() {
    const e = end.value();
    const dates = e ? nextDates({ ...s, end_date: e }, 200).filter((d) => isoDay(d) >= start) : [];
    info.textContent = e ? `${dates.length} neue Termine: ${dates.slice(0, 3).map((d) => fmt.short(d)).join(', ')}${dates.length > 3 ? ` … ${fmt.short(dates[dates.length - 1])}` : ''}` : '';
  }
  sync();
  openDialog({
    title: 'Serie weiterführen',
    body: h('div', { class: 'form-grid' },
      h('p', null, `${s.type_label}: ${seriesText(s)}. Bisher bis ${dm(s.end_date)}`),
      end.nodes, info, prio.node,
      due ? h('p', { class: 'small' }, due.regulars.length ? `Stammkunden im Moment: ${due.regulars.map((r) => `${r.name}, ${r.n}×`).join(' · ')}` : 'Im Moment gibt es in dieser Serie noch keine Stammkunden. Dann sind die neuen Termine sofort für alle frei.') : null),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Weiterführen', class: 'primary', onClick: async () => {
        const e = end.value(); checkEnd(e, start);
        const r = await rpc('owner_extend_series', { p_token: token, p_series: s.id, p_end_date: e, ...prio.value() });
        toast(r.regulars ? `${r.slots} Termine angelegt. ${r.regulars} Stammkunden werden zuerst gefragt.` : `${r.slots} Termine angelegt, für alle buchbar.`);
        load();
      } },
    ],
  });
}

function seriesSettingsDialog(s) {
  const skip = h('input', { type: 'checkbox', checked: s.skip_free });
  const prio = priorityFields(s);
  openDialog({
    title: 'Regeln der Serie',
    body: h('div', { class: 'form-grid' }, h('p', null, `${s.type_label}: ${seriesText(s)}`),
      h('label', { class: 'check' }, skip, 'In Ferien und an freien Tagen keine Termine'), prio.node),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Speichern', class: 'primary', onClick: async () => {
        const r = await rpc('owner_update_series', { p_token: token, p_series: s.id, p_skip_free: skip.checked, ...prio.value() });
        toast('Gespeichert.'); await load(); warnBooked(r);
      } },
    ],
  });
}
// Gebuchte Termine an freien Tagen sagt die App nie von selbst ab
function warnBooked(r) {
  if (!r || !r.booked) return;
  setTimeout(() => openDialog({ title: 'Bitte noch prüfen',
    body: h('p', null, `An freien Tagen ${r.booked === 1 ? 'gibt es noch 1 Termin' : `gibt es noch ${r.booked} Termine`} mit Buchungen. Diese bleiben stehen. Wenn sie ausfallen sollen, sage sie im Kalender ab.`),
    actions: [{ label: 'Verstanden', class: 'primary' }] }), 50);
}

const seriesById = (id) => state.series.find((s) => s.id === id);
function dueCard(d) {
  const s = seriesById(d.series_id);
  if (!s) return null;
  return h('article', { class: 'card' },
    h('h3', null, `${s.type_label}: ${seriesText(s)}`),
    h('p', null, `${s.end_date < isoDay(new Date()) ? 'War zu Ende am' : 'Endet am'} ${dm(s.end_date)} Möchtest du diesen Rhythmus weiterführen?`),
    d.regulars.length ? h('p', { class: 'small' }, `Stammkunden: ${d.regulars.map((r) => r.name).join(', ')}`) : null,
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: () => extendDialog(s) }, 'Weiterführen'),
      h('button', { class: 'small', type: 'button', onclick: (e) => act(e.currentTarget, () => rpc('owner_decline_extend', { p_token: token, p_series: s.id }), 'In Ordnung, die Serie endet wie geplant.') }, 'Nicht weiterführen')));
}
function roundCard(r) {
  const s = seriesById(r.series_id);
  if (!s) return null;
  const lastDay = isoDay(addDays(new Date(r.priority_until), -1));
  return h('article', { class: 'card compact' },
    h('strong', null, `${s.type_label}: ${seriesText(s)}`),
    h('p', { class: 'small' }, `Neue Termine ${dm(r.from)} bis ${dm(r.to)} Vorrang bis ${dm(lastDay)}, danach für alle frei.${Number(r.discount_pct) ? ` Rabatt: ${Number(r.discount_pct)} %.` : ''}`),
    h('ul', { class: 'plain small' }, r.regulars.map((x) => h('li', null, `${x.name}: ${x.booked ? `${x.booked} gebucht` : 'noch nicht gebucht'}`))),
    h('div', { class: 'row' },
      h('button', { class: 'small', type: 'button', onclick: () => roundDialog(r, lastDay) }, 'Ändern'),
      h('button', { class: 'small', type: 'button', onclick: async (e) => {
        const btn = e.currentTarget;
        if (await confirmDialog('Für alle freigeben', 'Die Termine sofort für alle Kunden freigeben? Vorrang und Rabatt enden damit.', 'Freigeben')) act(btn, () => rpc('owner_update_round', { p_token: token, p_round: r.id, p_last_day: null, p_discount_pct: Number(r.discount_pct) }), 'Für alle freigegeben.');
      } }, 'Sofort für alle freigeben')));
}
function roundDialog(r, lastDay) {
  const until = h('input', { type: 'date', value: lastDay });
  const pct = h('input', { type: 'number', min: 0, max: 100, step: '0.5', value: Number(r.discount_pct) });
  openDialog({
    title: 'Vorrang ändern', body: h('div', { class: 'form-grid' }, field('Vorrang bis einschließlich', until), field('Rabatt in %', pct)),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Speichern', class: 'primary', onClick: async () => {
      if (!until.value) throw new Error('Bitte ein Datum wählen.');
      await rpc('owner_update_round', { p_token: token, p_round: r.id, p_last_day: until.value, p_discount_pct: Number(pct.value) || 0 }); toast('Gespeichert.'); load();
    } }],
  });
}

// ---------- Ferien & freie Tage
const FREE_KINDS = [['ferien', 'Ferien'], ['beweglich', 'Beweglicher Ferientag'], ['feiertag', 'Feiertag'], ['eigen', 'Eigener freier Tag']];
function freeDayDialog(f, date) {
  const kind = h('select', null, FREE_KINDS.map(([v, l]) => h('option', { value: v, selected: v === (f?.kind || 'eigen') }, l)));
  const label = h('input', { maxlength: 40, value: f?.label || '', placeholder: 'z. B. Hoffest, Urlaub' });
  const from = h('input', { type: 'date', value: f?.from || isoDay(date || new Date()) });
  const to = h('input', { type: 'date', value: f?.to || isoDay(date || new Date()) });
  from.addEventListener('change', () => { if (to.value < from.value) to.value = from.value; });
  openDialog({
    title: f ? 'Freie Zeit ändern' : 'Freie Zeit eintragen',
    body: h('div', { class: 'form-grid' }, field('Art', kind), field('Name', label, 'Steht so im Kalender, auch bei den Kunden.'),
      h('div', { class: 'two' }, field('Erster Tag', from), field('Letzter Tag', to)),
      h('p', { class: 'small' }, 'Regelmäßige Reitstunden fallen an diesen Tagen aus. Reitferienkurse und einzelne Termine kannst du trotzdem anlegen.')),
    actions: [
      f ? { label: 'Löschen', class: 'danger', onClick: async () => { await rpc('owner_delete_free_day', { p_token: token, p_id: f.id }); toast('Gelöscht. Regelmäßige Termine sind dort wieder da.'); load(); } }
        : { label: 'Abbrechen', class: 'ghost' },
      { label: 'Speichern', class: 'primary', onClick: async () => {
        const name = label.value.trim() || FREE_KINDS.find(([v]) => v === kind.value)[1];
        const r = await rpc('owner_save_free_day', { p_token: token, p_id: f?.id || null, p_kind: kind.value, p_label: name, p_from: from.value || null, p_to: to.value || null });
        toast('Gespeichert.'); await load(); warnBooked(r);
      } },
    ].filter(Boolean),
  });
}
// Einmal im Jahr: bewegliche Ferientage des neuen Schuljahres fehlen noch
const MOVABLE_KEY = 'schlosshof.movableDone';
const movableHint = () => (state.info.movable_missing && localStorage.getItem(MOVABLE_KEY) !== state.info.movable_missing ? state.info.movable_missing : null);
function movableCard() {
  return h('article', { class: 'card compact' }, h('strong', null, `Ferien im Schuljahr ${state.info.movable_missing}`),
    h('p', { class: 'small' }, 'Die beweglichen Ferientage und die Faschingsferien legen die Schulen jedes Jahr neu fest. Bitte schau auf dem Ferienplan der Holzgerlinger Schulen nach und trage sie ein.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary small', type: 'button', onclick: () => freeDayDialog() }, 'Eintragen'),
      h('button', { class: 'small', type: 'button', onclick: () => { localStorage.setItem(MOVABLE_KEY, state.info.movable_missing); render(); } }, 'Erledigt')));
}
function freeDaysSection() {
  const today = isoDay(new Date());
  const row = (f) => h('div', { class: 'spread' },
    h('div', null, h('span', { class: `pill fk ${f.kind}` }, f.label), h('p', { class: 'small' }, f.from === f.to ? dm(f.from) + f.from.slice(0, 4) : `${dm(f.from)}${f.from.slice(0, 4)} bis ${dm(f.to)}${f.to.slice(0, 4)}`)),
    h('button', { class: 'small ghost', type: 'button', onclick: () => freeDayDialog(f) }, 'Ändern'));
  const list = state.info.free_days.filter((f) => f.to >= today);
  const soon = isoDay(addDays(new Date(), 365));
  const later = list.filter((f) => f.from > soon);
  return [
    h('p', { class: 'small muted' }, `Eingetragen sind die Ferien der Holzgerlinger Schulen, danach die amtlichen Ferien in Baden-Württemberg${state.info.holidays_until ? ` (bis ${state.info.holidays_until.slice(0, 4)})` : ''}. Du kannst alles ändern.`),
    h('button', { class: 'primary', type: 'button', onclick: () => freeDayDialog() }, 'Freie Zeit eintragen'),
    h('article', { class: 'card compact' }, list.filter((f) => f.from <= soon).map(row)),
    later.length ? h('details', null, h('summary', null, `Spätere Jahre (${later.length})`), h('article', { class: 'card compact' }, later.map(row))) : null,
  ];
}

// ---------------------------------------------------------------- Wiederkehrende Termine
const WD_ADJ = ['montags', 'dienstags', 'mittwochs', 'donnerstags', 'freitags', 'samstags', 'sonntags'];
const ordinal = (n) => (n === -1 ? 'letzten' : `${n}.`);
const joinUnd = (arr) => (arr.length < 2 ? arr.join('') : `${arr.slice(0, -1).join(', ')} und ${arr[arr.length - 1]}`);

function seriesText(s) {
  const wd = WEEKDAYS[s.weekday - 1];
  const time = `${String(s.start_time).slice(0, 5)} Uhr`;
  if (s.pattern === 'monatlich') {
    const weeks = [...(s.month_weeks || [])].sort((a, b) => (a === -1 ? 9 : a) - (b === -1 ? 9 : b));
    return `Jeden ${joinUnd(weeks.map(ordinal))} ${wd} im Monat, ${time}`;
  }
  if (s.pattern === 'monatstag') return `Jeden Monat am ${s.month_day}., ${time}`;
  if (s.pattern === 'taeglich') return `Kurs ${dm(s.start_date)} bis ${dm(s.end_date)}, ${(s.weekdays || []).map((n) => WEEKDAYS[n - 1].slice(0, 2)).join(' ')}, ${time}`;
  return s.interval_weeks > 1 ? `Alle ${s.interval_weeks} Wochen ${WD_ADJ[s.weekday - 1]}, ${time}` : `Jeden ${wd}, ${time}`;
}

// Gleiche Regel wie in der Datenbank (app.series_matches), für die Vorschau
function seriesMatches(s, d) {
  const isodow = ((d.getDay() + 6) % 7) + 1;
  if (s.skip_free && isFree(d)) return false;
  if (s.pattern === 'monatstag') return d.getDate() === s.month_day;
  if (s.pattern === 'taeglich') return s.weekdays.includes(isodow);
  if (isodow !== s.weekday) return false;
  if (s.pattern === 'monatlich') {
    const nth = Math.floor((d.getDate() - 1) / 7) + 1;
    const lastOfMonth = addDays(d, 7).getMonth() !== d.getMonth();
    return s.month_weeks.includes(nth) || (s.month_weeks.includes(-1) && lastOfMonth);
  }
  const start = new Date(s.start_date + 'T00:00:00');
  const anchor = addDays(start, (s.weekday - (((start.getDay() + 6) % 7) + 1) + 7) % 7);
  if (d < anchor) return false;
  return Math.round((d - anchor) / (7 * 86400000)) % s.interval_weeks === 0;
}
function nextDates(s, n = 4) {
  const out = [];
  let d = new Date(); d.setHours(0, 0, 0, 0);
  const start = new Date(s.start_date + 'T00:00:00');
  if (start > d) d = start;
  const end = s.end_date ? new Date(s.end_date + 'T00:00:00') : null;
  for (let i = 0; i < 800 && out.length < n; i++, d = addDays(d, 1)) {
    if (end && d > end) break;
    if (seriesMatches(s, d)) out.push(new Date(d));
  }
  return out;
}

// Zeitraum / Reitferienkurs: jeden Tag von–bis zur selben Uhrzeit
function courseDialog(typeId, onDate) {
  const first = (typeId && typeById(typeId)) || state.lesson_types.find((t) => t.active);
  const type = typeSelect(first?.id);
  const today = isoDay(new Date());
  const startIso = onDate && isoDay(onDate) >= today ? isoDay(onDate) : today;
  const hol = state.info.free_days.filter((f) => f.kind === 'ferien' && f.to >= today).slice(0, 8);
  const pick = h('select', null, h('option', { value: '' }, 'selbst eintragen'), hol.map((f) => h('option', { value: f.id }, `${f.label} (${dm(f.from)} bis ${dm(f.to)})`)));
  const from = h('input', { type: 'date', value: startIso });
  const to = h('input', { type: 'date', value: isoDay(addDays(parseDay(startIso), 4)) });
  const t1 = h('input', { type: 'time', step: 900, value: '09:00' });
  const t2 = h('input', { type: 'time', step: 900, value: '12:00' });
  const cap = h('input', { type: 'number', min: 1, max: 50, inputmode: 'numeric', value: first?.default_capacity || 1 });
  const price = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal', value: defaultPrice(first) });
  const preview = h('p', { class: 'pay series-preview' });
  const days = weekdayPicker([1, 2, 3, 4, 5], () => sync());
  const current = () => ({ pattern: 'taeglich', weekdays: days.value(), start_date: from.value, end_date: to.value });
  function sync() {
    if (!from.value || !to.value) { preview.textContent = 'Bitte ersten und letzten Tag eintragen.'; return; }
    const d = nextDates(current(), 130);
    preview.textContent = d.length ? `${d.length} ${d.length === 1 ? 'Tag' : 'Tage'}: ${fmt.short(d[0])}${d.length > 1 ? ` bis ${fmt.short(d[d.length - 1])}` : ''}, jeweils ${t1.value} bis ${t2.value} Uhr` : 'In diesem Zeitraum liegt keiner der gewählten Wochentage.';
  }
  pick.addEventListener('change', () => { const f = hol.find((x) => x.id === pick.value); if (f) { from.value = f.from < today ? today : f.from; to.value = f.to; } sync(); });
  type.addEventListener('change', () => { const t = typeById(type.value); if (t) { cap.value = t.default_capacity; price.value = defaultPrice(t); } });
  [from, to, t1, t2].forEach((el) => el.addEventListener('change', sync));
  sync();
  openDialog({
    title: 'Zeitraum / Reitferienkurs',
    body: h('div', { class: 'form-grid' },
      field('Art der Stunde', type), field('Ferien übernehmen', pick),
      h('div', { class: 'two' }, field('Erster Tag', from), field('Letzter Tag', to)),
      h('div', { class: 'stack' }, h('strong', { class: 'small' }, 'An diesen Tagen'), days.node),
      h('div', { class: 'two' }, field('Von', t1), field('Bis', t2)),
      h('div', { class: 'two' }, field('Plätze', cap), field('Preis pro Tag in €', price)),
      preview,
      h('p', { class: 'small' }, 'Kunden können den ganzen Kurs auf einmal oder einzelne Tage buchen.')),
    actions: [
      backAction(onDate, typeId),
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Anlegen', class: 'primary', onClick: async () => {
        checkEnd(to.value, from.value);
        if (!from.value) throw new Error('Bitte den ersten Tag eintragen.');
        if (!t1.value || !t2.value || t2.value <= t1.value) throw new Error('Bitte die Uhrzeit prüfen.');
        const n = nextDates(current(), 130).length;
        if (!n) throw new Error('In diesem Zeitraum liegt keiner der gewählten Wochentage.');
        await rpc('owner_create_series', {
          p_token: token, p_lesson_type: type.value, p_weekday: 1, p_start_time: t1.value, p_duration_min: toMin(t2.value) - toMin(t1.value),
          p_capacity: Number(cap.value), p_price_euro: priceValue(price, type.value),
          p_start_date: from.value, p_end_date: to.value, p_pattern: 'taeglich', p_weekdays: days.value(), p_priority: false, p_skip_free: false,
        });
        ocal.cursor = parseDay(from.value); ocal.selected = ocal.cursor;
        toast(`Kurs mit ${n} ${n === 1 ? 'Tag' : 'Tagen'} angelegt.`); load();
      } },
    ],
  });
}

function seriesDialog(typeId, onDate) {
  const first = (typeId && typeById(typeId)) || state.lesson_types.find((t) => t.active);
  const type = typeSelect(first?.id);
  const base = onDate && startOfDay(onDate) >= startOfDay(new Date()) ? onDate : new Date();
  const weekday = weekdayPicker([((onDate || new Date()).getDay() + 6) % 7 + 1], () => sync());
  const every = h('select', null, [1, 2, 3, 4].map((n) => h('option', { value: n }, n === 1 ? 'jede Woche' : `alle ${n} Wochen`)));
  const weekBoxes = [1, 2, 3, 4, 5, -1].map((n) => h('input', { type: 'checkbox', value: n, checked: n === 1 }));
  const weekList = h('fieldset', null, h('legend', null, 'Welche im Monat?'),
    h('div', { class: 'row' }, weekBoxes.map((b) => h('label', { class: 'check' }, b, b.value === '-1' ? 'letzter' : `${b.value}.`))));
  const monthDay = h('select', null, Array.from({ length: 31 }, (_, i) => h('option', { value: i + 1 }, `${i + 1}.`)));
  const time = h('input', { type: 'time', step: 900, value: '15:00' });
  const dur = h('input', { type: 'number', min: 15, step: 15, value: first?.default_duration_min || 60 });
  const timeEnd = h('input', { type: 'time', step: 900, value: toTime(15 * 60 + (first?.default_duration_min || 60)) });
  const skip = h('input', { type: 'checkbox', checked: true });
  const prio = priorityFields();
  // Von 15 bis 17 Uhr mit 60 Minuten je Stunde = zwei Gruppen nacheinander
  const starts = () => {
    if (!time.value || !timeEnd.value || !(Number(dur.value) > 0)) return [];
    const out = []; const d = Number(dur.value);
    for (let m = toMin(time.value); m + d <= toMin(timeEnd.value); m += d) out.push(toTime(m));
    return out;
  };
  const rest = () => (starts().length ? (toMin(timeEnd.value) - toMin(time.value)) % Number(dur.value) : 0);
  const cap = h('input', { type: 'number', min: 1, max: 50, value: first?.default_capacity || 1 });
  const price = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal', value: defaultPrice(first) });
  const from = h('input', { type: 'date', value: isoDay(base) });
  const end = endPicker(() => from.value || isoDay(new Date()), { open: true, onChange: () => sync() });
  const preview = h('p', { class: 'pay series-preview' });
  let pattern = 'woechentlich';

  const fWeekday = h('div', { class: 'stack' }, h('strong', { class: 'small' }, 'Wochentag (auch mehrere)'), weekday.node); const fEvery = field('Wiederholen', every);
  const fMonthDay = field('Tag im Monat', monthDay);
  const pBtns = [['woechentlich', 'Wöchentlich'], ['monatlich', 'Bestimmte Wochen im Monat'], ['monatstag', 'Fester Tag im Monat']]
    .map(([id, label]) => h('button', { type: 'button', onclick: () => { pattern = id; sync(); } }, label));
  const current = () => ({
    pattern, weekday: weekday.value()[0] || 1, skip_free: skip.checked, interval_weeks: Number(every.value),
    month_weeks: weekBoxes.filter((b) => b.checked).map((b) => Number(b.value)), month_day: Number(monthDay.value),
    start_time: time.value || '00:00', start_date: from.value || isoDay(new Date()), end_date: end.value() || null,
  });
  function sync() {
    pBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(['woechentlich', 'monatlich', 'monatstag'][i] === pattern)));
    fWeekday.classList.toggle('hidden', pattern === 'monatstag');
    fEvery.classList.toggle('hidden', pattern !== 'woechentlich');
    weekList.classList.toggle('hidden', pattern !== 'monatlich');
    fMonthDay.classList.toggle('hidden', pattern !== 'monatstag');
    const s = current();
    if (pattern === 'monatlich' && !s.month_weeks.length) { preview.textContent = 'Bitte mindestens eine Woche ankreuzen.'; return; }
    const wds = pattern === 'monatstag' ? [1] : weekday.value();
    if (!wds.length) { preview.textContent = 'Bitte mindestens einen Wochentag antippen.'; return; }
    const st = starts();
    if (!st.length) { preview.textContent = 'Bitte die Uhrzeiten prüfen: Das Ende muss mindestens eine Stundenlänge nach dem Beginn liegen.'; return; }
    const lim = s.end_date ? 400 : 4;
    const dates = wds.flatMap((w) => nextDates({ ...s, weekday: w }, lim)).sort((a, b) => a - b);
    const groups = st.length > 1 ? `${st.length} Gruppen nacheinander: ${st.map((x) => `${x}–${toTime(toMin(x) + Number(dur.value))}`).join(', ')} Uhr. ` : `${st[0]}–${toTime(toMin(st[0]) + Number(dur.value))} Uhr. `;
    preview.textContent = groups + (rest() ? `Achtung: ${rest()} Minuten bleiben übrig. ` : '')
      + (dates.length ? `${s.end_date ? `${dates.length} Tage: ` : 'Nächste Tage: '}${dates.slice(0, 4).map((d) => fmt.short(d)).join(', ')}${s.end_date && dates.length > 4 ? ` … ${fmt.short(dates[dates.length - 1])}` : ''}` : 'Keine Termine in dieser Zeit.');
  }
  from.addEventListener('change', () => end.refresh());
  time.addEventListener('change', () => { if (time.value && (!timeEnd.value || toMin(timeEnd.value) < toMin(time.value) + Number(dur.value))) timeEnd.value = toTime(Math.min(toMin(time.value) + Number(dur.value), 1439)); });
  [every, monthDay, time, timeEnd, dur, skip, from, ...weekBoxes].forEach((el) => el.addEventListener('change', sync));
  type.addEventListener('change', () => { const t = typeById(type.value); if (t) { dur.value = t.default_duration_min; timeEnd.value = toTime(Math.min(toMin(time.value || '15:00') + t.default_duration_min, 1439)); sync(); cap.value = t.default_capacity; price.value = defaultPrice(t); } });
  sync();

  openDialog({
    title: 'Regelmäßige Reitstunde',
    body: h('div', { class: 'form-grid' },
      field('Art der Stunde', type),
      h('div', { class: 'segmented wrap', role: 'group', 'aria-label': 'Wie oft?' }, pBtns),
      fWeekday, fEvery, weekList, fMonthDay,
      h('div', { class: 'two' }, field('Von', time), field('Bis', timeEnd)),
      field('Dauer einer Stunde (Min.)', dur, 'Von 15 bis 17 Uhr mit 60 Minuten ergibt zwei Gruppen, mit 120 Minuten eine.'),
      h('div', { class: 'two' }, field('Plätze je Gruppe', cap), field('Preis in €', price)),
      field('Ab', from), end.nodes,
      h('label', { class: 'check' }, skip, 'In Ferien und an freien Tagen keine Termine'),
      preview, prio.node,
      h('p', { class: 'small' }, 'Bevor die Serie endet, fragt dich die App, ob du sie weiterführen möchtest. Einzelne Termine kannst du im Kalender ändern oder absagen.')),
    actions: [
      backAction(onDate, typeId),
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Anlegen', class: 'primary',
        onClick: async () => {
          const s = current();
          if (pattern === 'monatlich' && !s.month_weeks.length) throw new Error('Bitte mindestens eine Woche im Monat ankreuzen.');
          const wds = pattern === 'monatstag' ? [1] : weekday.value();
          if (!wds.length) throw new Error('Bitte mindestens einen Wochentag antippen.');
          if (!starts().length) throw new Error('Bitte die Uhrzeiten prüfen.');
          checkEnd(end.value(), s.start_date);
          for (const w of wds) {
            for (const st of starts()) {
              await rpc('owner_create_series', {
                p_token: token, p_lesson_type: type.value, p_weekday: w, p_start_time: st,
                p_duration_min: Number(dur.value), p_capacity: Number(cap.value),
                p_price_euro: priceValue(price, type.value),
                p_start_date: s.start_date, p_end_date: s.end_date, p_horizon_weeks: 12,
                p_pattern: pattern, p_interval_weeks: s.interval_weeks,
                p_month_weeks: pattern === 'monatlich' ? s.month_weeks : null, p_month_day: pattern === 'monatstag' ? s.month_day : null,
                p_skip_free: skip.checked, ...prio.value(),
              });
            }
          }
          toast('Regelmäßige Reitstunde angelegt.'); load();
        },
      },
    ],
  });
}

function addRiderDialog(s) {
  const taken = new Set(s.bookings.filter((b) => b.status !== 'storniert').map((b) => b.rider_id));
  const sel = h('select', null, state.families.filter((f) => f.active).map((f) => h('optgroup', { label: f.display_name },
    f.riders.filter((r) => r.active && !taken.has(r.id)).map((r) => h('option', { value: r.id }, `${r.first_name}${r.age ? ` (${r.age})` : ''}`)))));
  // Hat die Person eine passende Reitstundenkarte, kann der Termin direkt von der Karte gehen
  const useCard = h('input', { type: 'checkbox', checked: true });
  const cardBox = h('label', { class: 'check' }, useCard, h('span'));
  const updCard = () => {
    const c = usableCardFor(sel.value, s.lesson_type_id);
    cardBox.hidden = !c;
    useCard.disabled = !!c?.prepaid; if (c?.prepaid) useCard.checked = true; // Guthaben wird immer zuerst benutzt
    if (c) cardBox.lastChild.textContent = `${c.prepaid ? 'Wird abgezogen von' : 'Von der Karte abbuchen'}: ${c.label} (noch ${c.summary.available} frei)`;
  };
  sel.addEventListener('change', updCard);
  updCard();
  const isFull = s.taken >= s.capacity;
  const addSeat = h('input', { type: 'checkbox', checked: true });
  const seatBox = isFull ? h('label', { class: 'check' }, addSeat,
    h('span', null, `Termin ist voll – einen Platz dazu (dann ${s.capacity + 1} statt ${s.capacity} Plätze)`)) : null;
  openDialog({
    title: 'Person eintragen',
    body: h('div', { class: 'stack' }, h('p', null, `${s.type_label}, ${fmt.when(s.starts_at)}`), field('Person', sel), seatBox, cardBox,
      h('p', { class: 'small' }, 'Z. B. nach einer telefonischen Anmeldung oder einem ausgemachten Kartentermin. Geht jederzeit – auch nach Buchungsschluss oder nachträglich.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Eintragen', class: 'primary',
        onClick: async () => {
          if (!sel.value) throw new Error('Bitte eine Person wählen.');
          if (isFull) {
            if (!addSeat.checked) throw new Error('Der Termin ist voll. Setze den Haken für einen Platz mehr.');
            await rpc('owner_save_slot', { p_token: token, p_id: s.id, p_lesson_type: s.lesson_type_id, p_starts_at: s.starts_at,
              p_ends_at: s.ends_at, p_capacity: s.capacity + 1, p_price_euro: s.price_euro, p_note: s.note });
          }
          const c = usableCardFor(sel.value, s.lesson_type_id);
          if (c && useCard.checked) {
            await rpc('owner_book_card', { p_token: token, p_card: c.id, p_slot: s.id });
            toast(`Eingetragen – von ${c.label} abgebucht.`);
          } else {
            await rpc('owner_book', { p_token: token, p_slot: s.id, p_rider: sel.value });
            toast('Eingetragen.');
          }
          load();
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- Kunden (Liste und Kundenseite: customers.js)
function shareText(f) {
  const name = f.riders.find((r) => r.active)?.first_name || f.display_name;
  return `Hallo! Hier kannst du deine Reitstunden am Schlosshof buchen:\n${familyLink()}\n\nName: ${name}\nCode: ${f.code}\n\nTipp: Seite öffnen und „Zum Startbildschirm hinzufügen" wählen, dann hast du die App immer dabei.`;
}

async function copy(text, okText) {
  try { await navigator.clipboard.writeText(text); toast(okText); } catch { toast('Kopieren hat nicht geklappt – bitte von Hand markieren.'); }
}

function cardBlock(c) {
  return h('div', { class: 'person' },
    h('div', { class: 'spread' },
      h('span', null, h('strong', null, `${c.rider_name}: ${c.label}`), ` · ${fmt.euro(c.price_euro)}`),
      c.prepaid ? null : h('button', { class: 'small ghost', type: 'button', onclick: () => adjustCardDialog(c) }, 'Korrigieren')),
    h('p', { class: 'small' }, cardStatus(c)),
    payBadge(c),
    h('div', { class: 'row' },
      c.summary.available ? h('button', { class: 'small', type: 'button', onclick: () => ownerCardBookDialog(c) }, `Termine eintragen (noch ${c.summary.available} frei)`) : null,
      c.prepaid ? null : h('button', { class: 'small', type: 'button', onclick: () => payDialog(c) }, 'Bezahlung'),
      c.paid_at && c.summary.available ? h('button', { class: 'small ghost', type: 'button', onclick: () => refundDialog(c) }, 'Geld zurück') : null,
      c.paid_at ? null : h('button', { class: 'small danger', type: 'button', onclick: (e) => rejectCard(c, e.currentTarget) }, 'Karte ablehnen')));
}

function peopleBlock(f) {
  return [
    h('div', { class: 'people' },
      f.riders.length ? f.riders.map((r) => h('div', { class: 'person' }, h('div', { class: 'spread' },
        h('span', null, h('strong', null, r.first_name), r.birth_year ? ` · Jg. ${r.birth_year} (${r.age} J.)` : '', r.active ? '' : ' · inaktiv'),
        h('button', { class: 'small ghost', type: 'button', onclick: () => riderDialog(f, r) }, 'Bearbeiten'))))
        : h('p', { class: 'small' }, 'Noch niemand eingetragen.')),
    h('div', { class: 'row' },
      h('button', { class: 'small primary', type: 'button', onclick: () => riderDialog(f) }, 'Person hinzufügen'),
      h('button', { class: 'small', type: 'button', onclick: () => editFamilyDialog(f) }, 'Bearbeiten'),
      h('button', { class: 'small ghost', type: 'button', onclick: () => accessDialog(f) }, 'Zugang erneut schicken')),
  ];
}

function newFamilyDialog() {
  const name = h('input', { maxlength: 80, placeholder: 'z. B. Müller oder Familie Müller' });
  const kid = h('input', { maxlength: 40 });
  const year = h('input', { type: 'number', min: 1920, max: new Date().getFullYear(), inputmode: 'numeric' });
  openDialog({
    title: 'Kunde anlegen',
    body: h('div', { class: 'form-grid' }, field('Name', name),
      h('div', { class: 'two' }, field('Erste Person: Vorname', kid), field('Geburtsjahr', year)),
      h('p', { class: 'small' }, 'Wer reitet (eine oder mehrere Personen), trägst du danach ein. Der Zugangscode wird automatisch erzeugt.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Kunde anlegen', class: 'primary',
        onClick: async () => {
          if (!name.value.trim()) throw new Error('Bitte einen Namen eingeben.');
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

function showCode(f) { accessDialog(f, 'Kunde angelegt'); }

// Code nur auf Nachfrage zeigen: zum erneuten Schicken (vergessen, neues Handy) oder neu erzeugen
function accessDialog(f, title = 'Zugang erneut schicken') {
  openDialog({
    title,
    body: h('div', { class: 'stack' },
      h('p', null, `Zugangscode für ${f.display_name}:`),
      h('p', null, h('span', { class: 'code', 'aria-label': `Code ${f.code.split('').join(' ')}` }, f.code)),
      h('p', { class: 'small' }, 'Kopiere den Text mit Link und Code und schick ihn dem Kunden, z. B. per WhatsApp. Zum Anmelden braucht man einen Vornamen aus dem Konto oder den Nachnamen plus diesen Code.'),
      h('div', { class: 'row' }, h('button', {
        class: 'small danger', type: 'button',
        onclick: async (e) => {
          if (!(await confirmDialog('Neuen Code erstellen', 'Nur nötig, wenn der Code in falsche Hände geraten ist. Der alte Code funktioniert danach nicht mehr, und das Konto wird auf allen Geräten abgemeldet.', 'Neuen Code erstellen', true))) return;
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
    title: r ? 'Person bearbeiten' : `Person hinzufügen – ${f.display_name}`,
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
    title: 'Kunde bearbeiten',
    body: h('div', { class: 'form-grid' }, field('Name', name),
      h('label', { class: 'check' }, active, 'Aktiv (kann sich anmelden)'),
      h('div', { class: 'row' },
        h('button', {
          class: 'small danger', type: 'button',
          onclick: async (e) => {
            if (!(await confirmDialog('Kunde endgültig löschen', `${f.display_name} mit allen Personen, Buchungen, Karten und Unterschriften samt Fotos endgültig löschen? Nur die Zahlungen bleiben mit Namen in der Zahlungsübersicht. Das kann nicht rückgängig gemacht werden.`, 'Endgültig löschen', true))) return;
            const ok = await run(e.currentTarget, () => rpc('owner_delete_family', { p_token: token, p_family: f.id }), 'Kunde gelöscht.');
            if (ok !== undefined) { document.querySelector('dialog[open]')?.close(); load(); }
          },
        }, 'Kunde löschen'))),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Speichern', class: 'primary', onClick: async () => { await rpc('owner_save_family', { p_token: token, p_id: f.id, p_display_name: name.value, p_active: active.checked }); toast('Gespeichert.'); load(); } },
    ],
  });
}

// ---------------------------------------------------------------- Einstellungen
const activeSeries = () => state.series.filter((s) => s.active && (!s.end_date || s.end_date >= isoDay(addDays(new Date(), s.pattern === 'taeglich' ? 0 : -14))));
const SETTINGS_CATS = [
  { id: 'stunden', title: 'Stundentypen, Preise & wiederkehrende Termine', sub: () => `${state.lesson_types.filter((t) => t.active).length} Stundentypen · ${activeSeries().length} wiederkehrende Termine` },
  { id: 'ferien', title: 'Ferien & freie Tage', sub: () => { const f = state.info.free_days.find((x) => x.kind === 'ferien' && x.to >= isoDay(new Date())); return f ? `Als Nächstes: ${f.label} (${dm(f.from)} bis ${dm(f.to)})` : 'Ferien, Feiertage, eigene freie Tage'; } },
  { id: 'karten', title: 'Reitstundenkarten', sub: () => `${state.cardInfo.products.filter((p) => p.active).length} Karten im Angebot (z. B. 6er-Karte)` },
  { id: 'kasse', title: 'Zahlungen & PayPal', sub: () => 'Einnahmen je Monat, PayPal-Knopf für Kunden' },
  { id: 'unterlagen', title: 'Unterlagen & Unterschriften', sub: () => state.cust.doc_types.filter((d) => d.active).map((d) => d.name).join(', ') || 'AGB, Haftungsausschluss …' },
  { id: 'ankuendigungen', title: 'Ankündigungen', sub: () => `${state.announcements.length} sichtbar` },
  { id: 'konto', title: 'Benachrichtigungen & Zugang', sub: () => 'Push, Einladung, eigener Code, Abmelden' },
];

function viewSettings() {
  const cat = SETTINGS_CATS.find((c) => c.id === settingsCat);
  if (!cat) {
    return [h('h1', null, 'Einstellungen'),
      h('nav', { class: 'stack', 'aria-label': 'Einstellungen' }, SETTINGS_CATS.map((c) => h('button', {
        class: 'card cat-link', type: 'button', onclick: () => { settingsCat = c.id; render(); window.scrollTo(0, 0); },
      }, h('span', null, h('strong', null, c.title), h('span', { class: 'small muted' }, c.sub())), h('span', { 'aria-hidden': 'true' }, '›'))))];
  }
  const sections = settingsSections();
  return [
    h('button', { class: 'back', type: 'button', onclick: () => { settingsCat = null; render(); window.scrollTo(0, 0); } }, h('span', { class: 'arrow', 'aria-hidden': 'true' }, '←'), 'Alle Einstellungen'),
    h('h1', null, cat.title),
    sections[cat.id],
  ];
}

function typeCard(t) {
  const series = activeSeries().filter((s) => s.lesson_type_id === t.id);
  return h('article', { class: t.active ? 'card compact' : 'card compact cancelled' },
    h('div', { class: 'spread' },
      h('div', null, h('strong', null, t.label), h('p', { class: 'small' }, `${fmt.minutes(t.default_duration_min)} · ${t.default_capacity} ${t.default_capacity === 1 ? 'Platz' : 'Plätze'} · ${fmt.euro(t.default_price_euro)}${t.active ? '' : ' · ausgeblendet'}`),
        ruleOf(t.id) ? h('p', { class: 'small' }, `Buchen ${leadText(ruleOf(t.id).book_until_min)} · Kartenstunde ohne Abzug absagen ${leadText(ruleOf(t.id).card_cancel_min)}`) : null),
      h('button', { class: 'small ghost', type: 'button', onclick: () => typeDialog(t) }, 'Bearbeiten')),
    t.active ? h('div', { class: 'stack', style: { gap: '6px' } },
      h('p', { class: 'small muted' }, 'Wiederkehrende Termine:'),
      series.length ? series.map((s) => h('div', { class: 'person' },
        h('div', null, h('strong', { class: 'small' }, seriesText(s)),
          h('p', { class: 'small' }, `${fmt.minutes(s.duration_min)} · ${s.capacity} Plätze${s.price_euro != null ? ` · ${fmt.euro(s.price_euro)}` : ''}${s.end_date ? ` · bis ${fmt.short(s.end_date + 'T12:00:00')}` : ''}`)),
        h('div', { class: 'row' },
          s.end_date && s.pattern !== 'taeglich' ? h('button', { class: 'small', type: 'button', onclick: () => extendDialog(s) }, 'Weiterführen') : null,
          s.pattern !== 'taeglich' ? h('button', { class: 'small', type: 'button', onclick: () => seriesSettingsDialog(s) }, 'Regeln ändern') : null,
          h('button', { class: 'small danger', type: 'button', onclick: () => endSeriesDialog(s) }, 'Beenden'))))
        : h('p', { class: 'small' }, 'Keine.'),
      h('button', { class: 'small', type: 'button', onclick: () => newLessonDialog(null, t.id) }, '+ Reitstunden anlegen')) : null);
}

function settingsSections() {
  return {
    stunden: [
      h('p', { class: 'small muted' }, 'Hier legst du die Arten von Stunden mit Preis an – und je Stundentyp, wann sie regelmäßig stattfinden (z. B. jeden Samstag, alle 2 Wochen oder am 1. Samstag im Monat).'),
      state.lesson_types.map(typeCard),
      h('button', { class: 'primary', type: 'button', onclick: () => typeDialog() }, 'Stundentyp anlegen'),
    ],
    ferien: freeDaysSection(),
    kasse: settingsCat === 'kasse' ? cashSettings() : null,
    unterlagen: docSettings(),
    karten: [
      state.cardInfo.products.length ? state.cardInfo.products.map((p) => h('article', { class: p.active ? 'card compact' : 'card compact cancelled' },
        h('div', { class: 'spread' },
          h('div', null, h('strong', null, p.label),
            h('p', { class: 'small' }, `${p.lessons} × ${p.type_label} · ${fmt.euro(p.price_euro)}${savingText(p)}${p.active ? '' : ' · ausgeblendet'}`),
            p.description ? h('p', { class: 'small muted' }, p.description) : null),
          h('button', { class: 'small ghost', type: 'button', onclick: () => cardProductDialog(p) }, 'Bearbeiten'))))
        : h('p', { class: 'small' }, 'Noch keine Karte. Kunden können Karten anfragen, sobald du eine anlegst.'),
      h('button', { class: 'primary', type: 'button', onclick: () => cardProductDialog() }, 'Karte anlegen'),
    ],
    ankuendigungen: [
      h('p', { class: 'small muted' }, 'Ankündigungen sehen alle Kunden oben in ihrer App.'),
      state.announcements.length ? state.announcements.map((a) => h('article', { class: 'card compact' },
        h('div', { class: 'spread' },
          h('div', null, h('strong', null, a.title), a.body ? h('p', { class: 'small' }, a.body) : null,
            h('p', { class: 'small' }, a.valid_until ? `Sichtbar bis ${fmt.short(a.valid_until + 'T12:00:00')}` : 'Ohne Ablaufdatum')),
          h('button', { class: 'small danger', type: 'button', onclick: async (e) => { if (await confirmDialog('Ankündigung löschen', `„${a.title}" löschen?`, 'Löschen', true)) act(e.currentTarget, () => rpc('owner_delete_announcement', { p_token: token, p_id: a.id }), 'Gelöscht.'); } }, 'Löschen'))))
        : h('p', { class: 'small' }, 'Keine Ankündigungen.'),
      h('button', { class: 'primary', type: 'button', onclick: announcementDialog }, 'Ankündigung veröffentlichen'),
    ],
    konto: [
      section('Benachrichtigungen', [pushControls({ role: 'owner', token, hint: 'Du bekommst eine Nachricht bei neuen Buchungen, Stornierungen, Antworten im Storno-Chat, Terminwünschen, neuen Karten und neuen Anmeldungen.' })]),
      section('Zugang', [
        h('div', { class: 'row' },
          h('button', { type: 'button', onclick: () => copy(inviteText(), 'Einladung kopiert – jetzt z. B. in WhatsApp einfügen.') }, 'Einladungstext kopieren'),
          h('button', { type: 'button', onclick: changeCodeDialog }, 'Meinen Code ändern'),
          h('button', { class: 'danger', type: 'button', onclick: logout }, 'Abmelden')),
      ]),
    ],
  };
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
  const price = h('input', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', value: p?.price_euro ?? '' });
  const pct = h('input', { type: 'number', min: 0, max: 100, step: '1', inputmode: 'decimal', placeholder: 'z. B. 10' });
  const active = h('input', { type: 'checkbox', checked: p ? p.active : true });
  const normal = h('input', { type: 'number', min: 0, step: '0.5', inputmode: 'decimal', value: p?.normal_price_euro ?? '' });
  const desc = h('textarea', { maxlength: 300, rows: 2, placeholder: 'z. B. Termine machen wir zusammen fest aus.' }, p?.description || '');
  const preview = h('p', { class: 'pay' });
  // Vergleichspreis: von Kim eingetragen oder automatisch Anzahl × Normalpreis des Stundentyps
  const autoNormal = () => {
    const t = typeById(type.value);
    return t && t.default_price_euro != null ? Number(lessons.value || 0) * Number(t.default_price_euro) : null;
  };
  let byPct = false; // zuletzt den Rabatt eingetippt? Dann folgt der Preis dem Rabatt, sonst umgekehrt
  const update = () => {
    const a = autoNormal();
    normal.placeholder = a != null ? `automatisch ${fmt.euro(a)}` : 'z. B. 120';
    const n = normal.value !== '' ? Number(normal.value) : a;
    if (byPct && n) price.value = String(Math.round(n * (100 - Math.min(100, Math.max(0, Number(pct.value))))) / 100);
    else if (!byPct) pct.value = n && price.value !== '' && n > Number(price.value) ? String(Math.round((1 - Number(price.value) / n) * 1000) / 10) : '';
    const pr = Number(price.value || 0);
    preview.textContent = n != null && price.value !== '' && n > pr
      ? `Kunden sehen: statt ${fmt.euro(n)} nur ${fmt.euro(pr)} – du sparst ${fmt.euro(n - pr)}.`
      : 'Ohne Ersparnis-Hinweis (Vergleichspreis fehlt oder ist nicht höher als der Kartenpreis).';
  };
  pct.addEventListener('input', () => { byPct = pct.value !== ''; if (byPct) update(); });
  price.addEventListener('input', () => { byPct = false; });
  [type, lessons, price, normal].forEach((el) => { el.addEventListener('input', update); el.addEventListener('change', update); });
  update();
  openDialog({
    title: p ? 'Karte bearbeiten' : 'Karte anlegen',
    body: h('div', { class: 'form-grid' }, field('Bezeichnung', label), field('Gilt für', type),
      h('div', { class: 'two' }, field('Anzahl Stunden', lessons), field('Kartenpreis in €', price)),
      field('Rabatt in % (freiwillig)', pct, 'Prozent eintippen, dann wird der Kartenpreis ausgerechnet. Oder den Preis direkt eintragen.'),
      field('Vergleichspreis in € (freiwillig)', normal, 'So viel würden die Stunden einzeln kosten. Leer lassen = automatisch aus dem Stundenpreis.'),
      preview,
      field('Beschreibung (freiwillig)', desc, 'Sehen die Kunden bei der Karte.'),
      h('label', { class: 'check' }, active, 'Kunden können diese Karte anfragen'),
      h('p', { class: 'small' }, 'Die Kunden fragen die Karte in der App an (oder du legst sie unter „Kunden“ direkt an). Die Termine können sofort gebucht werden, von den Kunden selbst oder von dir. Nach jeder Stunde fragt dich die App, ob bezahlt wurde. Änderungen gelten nur für neue Karten.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Speichern', class: 'primary',
        onClick: async () => {
          if (!label.value.trim()) throw new Error('Bitte eine Bezeichnung eingeben.');
          if (!price.value) throw new Error('Bitte einen Preis eingeben.');
          await rpc('owner_save_card_product', {
            p_token: token, p_id: p ? p.id : null, p_lesson_type: type.value, p_label: label.value, p_lessons: Number(lessons.value),
            p_price_euro: Number(price.value), p_active: active.checked,
            p_normal_price_euro: normal.value !== '' ? Number(normal.value) : null, p_description: desc.value,
          });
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
  const bookUntil = leadSelect(rule ? rule.book_until_min : 720);
  const cardCancel = leadSelect(rule ? rule.card_cancel_min : 1440);
  const recurring = h('input', { type: 'checkbox', checked: !t });
  openDialog({
    title: t ? 'Stundentyp bearbeiten' : 'Stundentyp anlegen',
    body: h('div', { class: 'form-grid' }, field('Bezeichnung', label),
      h('div', { class: 'two' }, field('Dauer (Min.)', dur), field('Standardpreis in €', price)),
      field('Plätze (Standard)', cap),
      h('div', { class: 'two' }, field('Buchen möglich bis', bookUntil), field('Kartenstunde ohne Abzug absagen bis', cardCancel)),
      h('label', { class: 'check' }, active, 'Aktiv'),
      h('label', { class: 'check' }, recurring, 'Danach gleich wiederkehrende Termine anlegen (z. B. jeden Samstag)'),
      h('p', { class: 'small' }, 'Preisänderungen gelten für alle Termine ohne eigenen Preis. Sagt jemand eine Kartenstunde später ab, wird sie nur dann nicht abgezogen, wenn jemand anderes den Platz bucht.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      {
        label: 'Speichern', class: 'primary',
        onClick: async () => {
          if (!label.value.trim()) throw new Error('Bitte eine Bezeichnung eingeben.');
          const id = await rpc('owner_save_lesson_type', { p_token: token, p_id: t ? t.id : null, p_label: label.value, p_duration_min: Number(dur.value), p_price_euro: Number(price.value || 0), p_default_capacity: Number(cap.value || 1), p_active: active.checked, p_sort: t ? t.sort : state.lesson_types.length + 1 });
          await rpc('owner_save_lesson_rules', { p_token: token, p_type: id || t.id, p_book_until_min: Number(bookUntil.value), p_card_cancel_min: Number(cardCancel.value) });
          toast('Gespeichert.');
          await load();
          if (recurring.checked && active.checked) setTimeout(() => seriesDialog(id || t.id), 50);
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
    title: 'Wiederkehrenden Termin beenden',
    body: h('div', { class: 'stack' }, h('p', null, `${seriesText(s)} – ${s.type_label}`),
      field('Letzter Termin am', until),
      h('p', { class: 'small' }, 'Alle späteren Termine davon werden abgesagt (auch gebuchte). Einzeln geänderte Termine bleiben bestehen.')),
    actions: [
      { label: 'Abbrechen', class: 'ghost' },
      { label: 'Beenden', class: 'danger', onClick: async () => { await rpc('owner_end_series', { p_token: token, p_series: s.id, p_end_date: until.value }); toast('Beendet.'); load(); } },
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
  return `Hallo! Hier kannst du deine Reitstunden am Schlosshof buchen:\n${familyLink()}\n\nBeim ersten Mal auf „Neu anmelden" tippen und alle eintragen, die reiten möchten – ob nur du selbst, dein Kind oder mehrere Personen. Ich schalte dich dann frei.\n\nTipp: Seite öffnen und „Zum Startbildschirm hinzufügen" wählen, dann hast du die App immer dabei.`;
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
