// Verwaltung: Kundenseite (immer gleich aufgebaut), Zahlungen, Guthaben, Unterschriften, Kassenbuch
import { rpc } from './api.js';
import { h, clear, fmt, toast, openDialog, confirmDialog, run, field, empty } from './ui.js';
import { giftMini } from './sheet.js';

// owner.js reicht hier herein, was gemeinsam gebraucht wird: token(), state(), load(), render(), cardBlock(c), peopleBlock(f), sellCard(f), reportCards(familyId), showCustomer(id)
let ctx;
export function initCustomers(c) { ctx = c; }

const view = { id: null, detail: null, filter: 'alle', q: '', all: {} };
const call = (name, params) => rpc(name, { p_token: ctx.token(), ...params });
const cust = () => ctx.state().cust;
const infoOf = (id) => cust().families.find((x) => x.id === id);
const familyOf = (id) => ctx.state().families.find((f) => f.id === id);
const fDate = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
const date = (d) => fDate.format(new Date(String(d).length === 10 ? `${d}T12:00:00` : d));
const today = () => fmt.dayKey(new Date());
const METHOD = { bar: 'bar', paypal: 'PayPal', unbekannt: 'Art nicht eingetragen' };
export const methodText = (m) => METHOD[m] || '';
const n1 = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- Laden
const EMPTY = { families: [], bookings: [], doc_types: [], signatures: [] };
export async function loadCustomers(range) {
  const [c, d] = await Promise.all([
    call('owner_customers_state', { p_from: range.from.toISOString(), p_to: range.to.toISOString() }),
    view.id ? call('owner_customer', { p_family: view.id }) : null,
  ]);
  if (view.id) view.detail = d;
  return { ...EMPTY, ...(c || {}), money: new Map(((c && c.bookings) || []).map((b) => [b.id, b])) };
}
export function closeCustomer() { view.id = null; view.detail = null; }
export async function openCustomer(id) {
  view.id = id; view.detail = null; view.all = {};
  ctx.render(); window.scrollTo(0, 0);
  try {
    const d = await call('owner_customer', { p_family: id });
    if (view.id === id) { view.detail = d; ctx.render(); }
  } catch (e) { toast(e.message); if (view.id === id) { closeCustomer(); ctx.render(); } }
}

// ---------------------------------------------------------------- Ampel
const LIGHT = {
  gruen: { cls: 'yes', text: 'Zuverlässig' }, gelb: { cls: 'part', text: 'Sagt öfter ab' },
  rot: { cls: 'no', text: 'Unzuverlässig' }, neu: { cls: 'new', text: 'Noch neu' },
};
const lightBadge = (stats) => { const l = LIGHT[stats?.light] || LIGHT.neu; return h('span', { class: `pay-badge ${l.cls}` }, l.text); };

// ---------------------------------------------------------------- Zahlungsart und Datum
function payFields() {
  let method = null;
  const box = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Zahlungsart' });
  const draw = () => clear(box, [['bar', 'Bar'], ['paypal', 'PayPal']].map(([id, label]) => h('button', {
    type: 'button', 'aria-pressed': String(method === id), onclick: () => { method = id; draw(); },
  }, label)));
  draw();
  const on = h('input', { type: 'date', value: today(), max: today() });
  return {
    body: h('div', { class: 'form-grid' }, h('div', { class: 'stack', style: { gap: '6px' } }, h('strong', null, 'Wie bezahlt?'), box), field('Bezahlt am', on)),
    get: () => {
      if (!method) throw new Error('Bitte Bar oder PayPal antippen.');
      if (!on.value) throw new Error('Bitte das Datum eintragen.');
      return { p_method: method, p_on: on.value };
    },
  };
}
export { payFields };

// ---------------------------------------------------------------- Eine Stunde: war da? bezahlt?
// b: { id, family, name, title, price, gift, paid, method, no_charge, card, attendance, over }; price = Rest nach Gutschein
const plusGift = (b) => (Number(b.gift) > 0 ? `, dazu ${fmt.euro(b.gift)} mit Gutschein` : '');
const onlyGift = (b) => !b.card && !b.paid && !b.no_charge && Number(b.gift) > 0 && !(Number(b.price) > 0);
export function lessonDialog(b, { ask = false } = {}) {
  const done = (fn, okText) => async () => { await fn(); toast(okText); ctx.load(); };
  const pay = (method) => done(() => call('owner_pay', { p_family: b.family, p_bookings: [b.id], p_cards: null, p_method: method, p_on: null }), `Bezahlt (${METHOD[method]}).`);
  const free = (v) => done(() => call('owner_set_free', { p_booking: b.id, p_free: v }), v ? 'Diese Stunde kostet nichts.' : 'Die Stunde zählt wieder.');
  const att = (v, text) => async () => {
    await call('owner_set_attendance', { p_booking: b.id, p_value: v }); toast(text); await ctx.load();
    if (!b.card && !b.paid && !b.no_charge && Number(b.price) > 0) setTimeout(() => lessonDialog({ ...b, attendance: v }, { ask: true }), 0);
  };
  const open = !b.card && !b.paid && !b.no_charge && Number(b.price) > 0;
  const text = b.card ? (b.no_charge ? 'Von der Karte wird nichts abgezogen.' : b.attendance === 'war_nicht_da' ? `War nicht da. Die Stunde ist von „${b.card}“ abgezogen.` : `Geht von „${b.card}“ ab.`)
    : onlyGift(b) ? `Mit Gutschein bezahlt: ${fmt.euro(b.gift)}`
    : b.paid ? `Bezahlt: ${fmt.euro(b.price)}${b.method ? ` (${METHOD[b.method]})` : ''}${plusGift(b)}`
      : b.no_charge ? (b.no_charge === 'vorher' ? 'Diese Stunde war vor der Einführung der Bezahlliste.' : 'Diese Stunde kostet nichts (Ausnahme).')
        : b.attendance === 'war_nicht_da' ? `War nicht da, muss aber trotzdem bezahlen: ${fmt.euro(b.price)}` : `Zu bezahlen: ${fmt.euro(b.price)}${Number(b.gift) > 0 ? `. ${fmt.euro(b.gift)} sind schon mit Gutschein bezahlt.` : ''}`;
  openDialog({
    title: ask ? `Hat ${b.name} bezahlt?` : b.name,
    body: h('div', { class: 'stack' }, h('p', null, b.title), h('p', { class: open && b.over ? 'result pay-due' : 'result' }, h('strong', null, text)),
      ask ? null : h('p', { class: 'small' }, 'Hier kannst du alles nachtragen oder berichtigen.')),
    actions: [
      ...(open ? [{ label: 'Bar bezahlt', class: 'primary block', onClick: pay('bar') }, { label: 'Mit PayPal bezahlt', class: 'primary block', onClick: pay('paypal') }] : []),
      !ask && b.over && b.attendance !== 'war_da' ? { label: 'War da', class: 'block', onClick: att('war_da', 'Eingetragen: war da.') } : null,
      !ask && b.over && b.attendance !== 'war_nicht_da' ? { label: 'War nicht da', class: 'block', onClick: att('war_nicht_da', b.card ? 'Eingetragen. Die Stunde ist von der Karte abgezogen.' : 'Eingetragen: war nicht da.') } : null,
      !b.paid && !b.no_charge && (b.attendance === 'war_nicht_da' || !ask) ? { label: b.card ? 'Ausnahme: nicht abziehen' : 'Ausnahme: kostenlos', class: 'ghost block', onClick: free(true) } : null,
      b.no_charge && b.no_charge !== 'vorher' ? { label: b.card ? 'Doch von der Karte abziehen' : 'Doch bezahlen lassen', class: 'block', onClick: free(false) } : null,
      b.paid ? { label: 'Zahlung zurücknehmen', class: 'danger block', onClick: done(() => call('owner_unpay', { p_booking: b.id }), 'Zahlung zurückgenommen.') } : null,
      { label: ask ? 'Noch nicht bezahlt' : 'Schließen', class: 'ghost block' },
    ].filter(Boolean),
  });
}

// Anzeige an einer Einzelstunde im Kalender
export function moneyPill(m, over) {
  if (!m) return null;
  if (onlyGift(m)) return h('span', { class: 'pay-badge yes' }, 'Mit Gutschein bezahlt');
  if (m.paid) return h('span', { class: 'pay-badge yes' }, `Bezahlt${m.method ? ` (${METHOD[m.method]})` : ''}${plusGift(m)}`);
  if (m.no_charge) return m.no_charge === 'kostenlos' ? h('span', { class: 'pill' }, 'Kostenlos') : null;
  return Number(m.price) > 0 ? h('span', { class: `pay-badge ${over ? 'no' : 'new'}` }, `${fmt.euro(m.price)} ${over ? 'offen' : 'noch nicht bezahlt'}${plusGift(m)}`) : null;
}

// ---------------------------------------------------------------- Zahlung für mehrere Sachen eintragen
function payDialogFamily(f, d) {
  const items = [...d.open, ...d.upcoming];
  const pf = payFields();
  const sum = h('p', { class: 'result' });
  const rows = items.map((x, i) => ({ x, box: h('input', { type: 'checkbox', checked: i < d.open.length, onchange: () => upd() }) }));
  const picked = () => rows.filter((r) => r.box.checked).map((r) => r.x);
  function upd() { clear(sum, h('strong', null, `Zusammen: ${fmt.euro(picked().reduce((a, x) => a + Number(x.amount), 0))}`)); }
  const list = (rs) => h('div', { class: 'dates' }, rs.map(({ x, box }) => h('label', { class: 'check' }, box,
    h('span', null, `${x.rider}: ${x.title}`, h('span', { class: 'small' }, `${x.kind === 'karte' ? ' · Rest der Karte' : ` · ${fmt.when(x.at)}`} · ${fmt.euro(x.amount)}`)))));
  upd();
  openDialog({
    title: `Zahlung – ${f.display_name}`,
    body: h('div', { class: 'form-grid' },
      d.open.length ? [h('strong', null, 'Noch offen'), list(rows.slice(0, d.open.length))] : h('p', null, 'Gerade ist nichts offen.'),
      d.upcoming.length ? [h('strong', null, 'Schon gebucht, kommt noch'), list(rows.slice(d.open.length))] : null,
      items.length ? [sum, pf.body] : null),
    actions: [
      items.length ? { label: 'Als bezahlt eintragen', class: 'primary block', onClick: async () => {
        const p = picked();
        if (!p.length) throw new Error('Bitte antippen, was bezahlt wurde.');
        const r = await call('owner_pay', { p_family: f.id, p_bookings: p.filter((x) => x.kind === 'stunde').map((x) => x.id), p_cards: p.filter((x) => x.kind === 'karte').map((x) => x.id), ...pf.get() });
        toast(`${fmt.euro(r.sum)} eingetragen.`); ctx.load();
      } } : null,
      { label: 'Andere Stunden im Voraus bezahlt', class: 'block', onClick: () => { setTimeout(() => prepaidDialog(f), 0); } },
      { label: 'Abbrechen', class: 'ghost block' },
    ].filter(Boolean),
  });
}

// ---------------------------------------------------------------- Einzelstunden im Voraus
function prepaidDialog(f) {
  const riders = f.riders.filter((r) => r.active); const types = ctx.state().lesson_types.filter((t) => t.active);
  if (!riders.length || !types.length) { toast(riders.length ? 'Bitte zuerst einen Stundentyp anlegen.' : 'Bitte zuerst eine Person hinzufügen.'); return; }
  const rider = h('select', null, riders.map((r) => h('option', { value: r.id }, r.first_name)));
  const type = h('select', null, types.map((t) => h('option', { value: t.id }, `${t.label} (${fmt.euro(t.default_price_euro)})`)));
  const count = h('input', { type: 'number', min: 1, max: 30, inputmode: 'numeric', value: 4 });
  const price = h('input', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal' });
  const apply = h('input', { type: 'checkbox', checked: true });
  let own = false;
  const upd = () => { if (!own) price.value = (Number(count.value || 0) * Number(types.find((t) => t.id === type.value).default_price_euro || 0)).toFixed(2); };
  price.addEventListener('input', () => { own = price.value !== ''; }); count.addEventListener('input', upd); type.addEventListener('change', upd);
  upd();
  const pf = payFields();
  openDialog({
    title: `Im Voraus bezahlt – ${f.display_name}`,
    body: h('div', { class: 'form-grid' }, field('Für wen?', rider), field('Welche Stunden?', type),
      h('div', { class: 'two' }, field('Wie viele?', count), field('Zusammen in €', price)), pf.body,
      h('label', { class: 'check' }, apply, 'Schon gebuchte, noch nicht bezahlte Stunden gleich davon abziehen'),
      h('p', { class: 'small' }, 'Bucht der Kunde später so eine Stunde, zieht die App sie von allein ab.')),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Eintragen', class: 'primary', onClick: async () => {
      const n = Number(count.value);
      if (!Number.isInteger(n) || n < 1 || n > 30) throw new Error('Bitte 1 bis 30 Stunden eintragen.');
      if (!(Number(price.value) > 0)) throw new Error('Bitte den Betrag eintragen.');
      const r = await call('owner_create_prepaid', { p_rider: rider.value, p_type: type.value, p_lessons: n, p_price: Number(price.value), ...pf.get(), p_apply: apply.checked });
      toast(r.applied ? `Eingetragen. ${n1(r.applied, 'gebuchte Stunde', 'gebuchte Stunden')} gleich abgezogen.` : 'Eingetragen.'); ctx.load();
    } }],
  });
}

export function refundDialog(c) {
  const free = c.summary.available; const sum = Math.round((Number(c.price_euro) * free * 100) / c.lessons) / 100;
  const pf = payFields();
  openDialog({
    title: `Geld zurück – ${c.rider_name}`,
    body: h('div', { class: 'form-grid' }, h('p', null, `${c.label}: ${n1(free, 'Stunde ist', 'Stunden sind')} noch frei. Das sind `, h('strong', null, fmt.euro(sum)), '. Danach sind diese Stunden weg.'), pf.body,
      h('p', { class: 'small' }, 'Die App überweist nichts. Du gibst das Geld selbst zurück, hier wird es nur eingetragen.')),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Zurückgezahlt', class: 'danger', onClick: async () => {
      const r = await call('owner_refund_card', { p_card: c.id, ...pf.get() }); toast(`${fmt.euro(r.sum)} als zurückgezahlt eingetragen.`); ctx.load();
    } }],
  });
}

// ---------------------------------------------------------------- Unterschriften
const activeDocs = () => cust().doc_types.filter((d) => d.active);
const signaturesOf = (riderId, typeId) => cust().signatures.filter((s) => s.rider === riderId && s.type === typeId);
function docStatus(riderId, d) {
  const s = signaturesOf(riderId, d.id)[0];
  if (!s) return { ok: false, cls: 'no', text: 'Fehlt noch' };
  if (s.version !== d.version) return { ok: false, cls: 'part', s, text: `Alte Fassung (${s.version}), bitte neu unterschreiben` };
  const until = new Date(`${s.signed_on}T12:00:00`); until.setMonth(until.getMonth() + d.renew_months);
  if (until < new Date()) return { ok: false, cls: 'part', s, text: `Älter als ${n1(d.renew_months, 'Monat', 'Monate')}, bitte erneuern` };
  return { ok: true, cls: 'yes', s, until, text: `Unterschrieben am ${date(s.signed_on)}, gilt bis ${date(until)}` };
}
const docsMissing = (f) => (f.active && infoOf(f.id) ? f.riders.filter((r) => r.active).reduce((n, r) => n + activeDocs().filter((d) => !docStatus(r.id, d).ok).length, 0) : 0);
export const peopleMissingDocs = () => ctx.state().families.filter((f) => f.active && infoOf(f.id)).flatMap((f) => f.riders.filter((r) => r.active && activeDocs().some((d) => !docStatus(r.id, d).ok))).length;
export function showMissingDocs() { closeCustomer(); view.filter = 'unterlagen'; view.q = ''; }

export const reviewDocs = () => activeDocs().filter((d) => d.review_due);
const reviewed = (d) => call('owner_doc_reviewed', { p_id: d.id });
export function reviewCard(d) {
  return h('article', { class: 'card compact' }, h('strong', null, `Hast du an „${d.name}“ etwas geändert?`),
    h('p', { class: 'small' }, `Aktuelle Fassung: ${d.version}. Diese Frage kommt alle ${d.renew_months} Monate.`),
    h('div', { class: 'row' },
      h('button', { class: 'small', type: 'button', onclick: async (e) => { if (await run(e.currentTarget, () => reviewed(d), 'In Ordnung.') !== undefined) ctx.load(); } }, 'Nein, alles gleich'),
      h('button', { class: 'small primary', type: 'button', onclick: () => docTypeDialog(d) }, 'Ja, neue Fassung')));
}
const POPUP_KEY = 'schlosshof.owner.docPopup';
export function announceDocs() {
  const d = reviewDocs()[0];
  if (!d || document.querySelector('dialog[open]') || localStorage.getItem(POPUP_KEY) === today()) return;
  localStorage.setItem(POPUP_KEY, today());
  openDialog({
    title: `„${d.name}“ prüfen`,
    body: h('div', { class: 'stack' }, h('p', null, `Hast du an „${d.name}“ etwas geändert? Aktuelle Fassung: ${d.version}.`),
      h('p', { class: 'small' }, 'Bei einer neuen Fassung zeigt dir die App, wer noch neu unterschreiben muss.')),
    actions: [{ label: 'Später', class: 'ghost block' },
      { label: 'Nein, alles gleich', class: 'block', onClick: async () => { await reviewed(d); toast('In Ordnung.'); ctx.load(); } },
      { label: 'Ja, neue Fassung', class: 'primary block', onClick: () => { setTimeout(() => docTypeDialog(d), 0); } }],
  });
}

function docTypeDialog(d) {
  const name = h('input', { maxlength: 60, value: d?.name || '', placeholder: 'z. B. Reitordnung' });
  const ver = h('input', { maxlength: 40, value: d?.version || 'Version 1', placeholder: 'z. B. Stand 01/2027' });
  const months = h('select', null, [12, 24, 36, 60].concat(d && ![12, 24, 36, 60].includes(d.renew_months) ? [d.renew_months] : []).map((m) => h('option', { value: m, selected: m === (d?.renew_months || 36) }, m % 12 ? `${m} Monaten` : n1(m / 12, 'Jahr', 'Jahren'))));
  const active = h('input', { type: 'checkbox', checked: d ? d.active : true });
  openDialog({
    title: d ? 'Unterlage bearbeiten' : 'Unterlage anlegen',
    body: h('div', { class: 'form-grid' }, field('Name', name), field('Aktuelle Fassung', ver, 'Änderst du die Fassung, müssen alle neu unterschreiben.'), field('Erneuern nach', months),
      d ? h('label', { class: 'check' }, active, 'Wird gebraucht (sonst fragt die App nicht danach)') : null),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Speichern', class: 'primary', onClick: async () => {
      if (!name.value.trim() || !ver.value.trim()) throw new Error('Bitte Name und Fassung eintragen.');
      if (d && ver.value.trim() !== d.version && !(await confirmDialog('Neue Fassung', `Ab jetzt gilt „${ver.value.trim()}“. Alle Unterschriften unter „${d.version}“ werden als alt angezeigt.`, 'Neue Fassung speichern'))) return false;
      await call('owner_save_doc_type', { p_id: d ? d.id : null, p_name: name.value, p_version: ver.value, p_renew_months: Number(months.value), p_active: active.checked });
      toast('Gespeichert.'); ctx.load(); return true;
    } }],
  });
}

// Foto verkleinern und neu speichern: spart Platz und entfernt versteckte Angaben wie den Aufnahmeort
async function shrink(file) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    img = await new Promise((ok, no) => {
      const r = new FileReader(); r.onerror = no;
      r.onload = () => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = r.result; }; r.readAsDataURL(file);
    }).catch(() => { throw new Error('Dieses Bild lässt sich nicht öffnen. Bitte ein normales Foto nehmen.'); });
  }
  for (let max = 1800, q = 0.75; max > 600; max -= 300, q -= 0.05) {
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = h('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', q).split(',')[1];
    if (data.length < 1600000) return data;
  }
  throw new Error('Das Foto ist zu groß.');
}

function signDialog(r, d) {
  const olds = signaturesOf(r.id, d.id);
  const on = h('input', { type: 'date', value: today(), max: today() });
  const current = h('input', { type: 'checkbox', checked: true });
  const ver = h('input', { maxlength: 40, placeholder: 'z. B. Stand 2019' });
  const verBox = field('Welche Fassung steht auf dem Blatt?', ver); verBox.hidden = true;
  current.addEventListener('change', () => { verBox.hidden = current.checked; });
  const photos = h('input', { type: 'file', accept: 'image/*', multiple: true });
  const drop = h('input', { type: 'checkbox', checked: true });
  openDialog({
    title: `${d.name} – ${r.first_name}`,
    body: h('div', { class: 'form-grid' }, field('Unterschrieben am', on), h('label', { class: 'check' }, current, `Aktuelle Fassung (${d.version})`), verBox,
      field('Foto vom Blatt (bis zu 6 Seiten)', photos, 'Freiwillig. Nur du und Pia könnt es in der Verwaltung öffnen.'),
      olds.length ? [h('label', { class: 'check' }, drop, 'Alte Unterschrift mit Foto löschen'),
        h('p', { class: 'small' }, 'Haken wegnehmen, wenn es in der alten Zeit einen Unfall gab. Dann kann das alte Blatt noch wichtig sein.')] : null,
      h('p', { class: 'small' }, 'Bei Kindern unterschreiben die Eltern. Das Papier bitte trotzdem aufheben.')),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Speichern', class: 'primary', onClick: async () => {
      const files = [...photos.files];
      if (files.length > 6) throw new Error('Bitte höchstens 6 Fotos auswählen.');
      if (!on.value) throw new Error('Bitte das Datum eintragen.');
      if (!current.checked && !ver.value.trim()) throw new Error('Bitte die Fassung eintragen.');
      const data = []; for (const f of files) data.push(await shrink(f));
      const id = await call('owner_save_signature', { p_type: d.id, p_rider: r.id, p_signed_on: on.value, p_version: current.checked ? d.version : ver.value });
      try { for (const x of data) await call('owner_add_doc_photo', { p_signature: id, p_data: x }); } catch (e) {
        await call('owner_delete_signature', { p_id: id }).catch(() => {}); throw e; // nichts Halbes stehen lassen, das alte Blatt bleibt
      }
      if (drop.checked) for (const o of olds) await call('owner_delete_signature', { p_id: o.id });
      toast('Gespeichert.'); ctx.load();
    } }],
  });
}

// Alles auf einmal abhaken: Das Papier liegt unterschrieben bei Kim
function signAllDialog(r, open) {
  const on = h('input', { type: 'date', value: today(), max: today() });
  const boxes = open.map(() => h('input', { type: 'checkbox', checked: true }));
  openDialog({
    title: `${r.first_name}: auf Papier unterschrieben`,
    body: h('div', { class: 'form-grid' }, h('div', null, open.map((d, i) => h('label', { class: 'check' }, boxes[i], d.name))), field('Unterschrieben am', on),
      h('p', { class: 'small' }, 'Bei Kindern unterschreiben die Eltern. Das Papier bitte gut aufheben. Wenn es abläuft, bekommst du eine Aufgabe.')),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Eintragen', class: 'primary', onClick: async () => {
      const pick = open.filter((d, i) => boxes[i].checked);
      if (!pick.length) throw new Error('Bitte antippen, was unterschrieben ist.');
      if (!on.value) throw new Error('Bitte das Datum eintragen.');
      try { for (const d of pick) await call('owner_save_signature', { p_type: d.id, p_rider: r.id, p_signed_on: on.value, p_version: d.version }); } finally { ctx.load(); }
      toast('Eingetragen.');
    } }],
  });
}
const signAllButton = (r) => {
  const open = activeDocs().filter((d) => !docStatus(r.id, d).ok);
  return open.length ? h('button', { class: 'primary small', type: 'button', onclick: () => signAllDialog(r, open) }, 'Unterschrift eintragen') : null;
};
// Ablage: alle Personen auf einen Blick, zuerst die, bei denen etwas fehlt
function docArchive() {
  const people = ctx.state().families.filter((f) => f.active && infoOf(f.id)).flatMap((f) => f.riders.filter((r) => r.active).map((r) => ({ f, r, miss: activeDocs().filter((d) => !docStatus(r.id, d).ok).length })))
    .sort((a, b) => (b.miss > 0) - (a.miss > 0) || a.f.display_name.localeCompare(b.f.display_name, 'de'));
  if (!people.length || !activeDocs().length) return null;
  const done = people.filter((p) => !p.miss).length;
  return [h('h2', { class: 'day-label' }, 'Ablage'), h('p', { class: done === people.length ? 'result' : 'result pay-due' }, h('strong', null, done === people.length ? 'Alles unterschrieben.' : `${done} von ${people.length} Personen haben alles unterschrieben.`)),
    people.map(({ f, r }) => h('article', { class: 'card compact' },
      h('div', { class: 'spread' }, h('span', null, h('strong', null, r.first_name), h('span', { class: 'small' }, ` · ${f.display_name}`)), h('button', { class: 'small ghost', type: 'button', onclick: () => ctx.showCustomer(f.id) }, 'Kunde öffnen')),
      activeDocs().map((d) => { const st = docStatus(r.id, d); return h('div', { class: 'spread small' }, h('span', null, d.name), h('span', { class: `pay-badge ${st.cls}` }, st.ok ? `gilt bis ${date(st.until)}` : st.s ? 'Bitte erneuern' : 'Fehlt noch')); }),
      signAllButton(r)))];
}

async function photosDialog(s, title) {
  let list;
  try { list = await call('owner_doc_photos', { p_signature: s.id }); } catch (e) { toast(e.message); return; }
  openDialog({
    title,
    body: h('div', { class: 'stack' }, h('p', { class: 'small' }, `Unterschrieben am ${date(s.signed_on)} · ${s.version} · Zum Vergrößern antippen.`),
      list.map((x, i) => h('div', { class: 'doc-photo' }, h('img', { src: `data:image/jpeg;base64,${x}`, alt: `Seite ${i + 1}`, onclick: (e) => e.currentTarget.parentNode.classList.toggle('big') })))),
    actions: [{ label: 'Schließen', class: 'primary' }],
  });
}

function docRows(f) {
  const riders = f.riders.filter((r) => r.active);
  if (!riders.length || !activeDocs().length) return h('p', { class: 'small' }, riders.length ? 'Unterlagen legst du unter „Einstellungen“ an.' : 'Noch niemand eingetragen.');
  return riders.map((r) => h('div', { class: 'person' }, h('div', { class: 'spread' }, h('strong', null, r.first_name), signAllButton(r)), activeDocs().map((d) => {
    const st = docStatus(r.id, d); const all = signaturesOf(r.id, d.id);
    return h('div', { class: 'stack', style: { gap: '4px' } },
      h('div', { class: 'spread' }, h('span', null, d.name), h('button', { class: 'small ghost', type: 'button', onclick: () => signDialog(r, d) }, st.s ? 'Erneuern' : 'Mit Foto')),
      h('span', { class: `pay-badge ${st.cls}` }, st.text),
      all.map((s) => h('div', { class: 'row small' }, `${date(s.signed_on)} · ${s.version}`,
        s.photos ? h('button', { class: 'small ghost', type: 'button', onclick: () => photosDialog(s, `${d.name} – ${r.first_name}`) }, `Foto ansehen${s.photos > 1 ? ` (${s.photos})` : ''}`) : ' · ohne Foto',
        h('button', { class: 'small ghost', type: 'button', onclick: async (e) => {
          const btn = e.currentTarget;
          if (!(await confirmDialog('Unterschrift löschen', `${d.name} von ${r.first_name} vom ${date(s.signed_on)}${s.photos ? ' mit Foto' : ''} endgültig löschen?`, 'Löschen', true))) return;
          if (await run(btn, () => call('owner_delete_signature', { p_id: s.id }), 'Gelöscht.') !== undefined) ctx.load();
        } }, 'Löschen'))));
  })));
}

// ---------------------------------------------------------------- Kundenliste
export function viewCustomers(onNew) {
  if (view.id && !familyOf(view.id)) closeCustomer();
  if (view.id) return customerPage(familyOf(view.id));
  const s = ctx.state();
  const total = cust().families.reduce((a, x) => a + Number(x.open), 0);
  const search = h('input', { type: 'search', placeholder: 'Name suchen', value: view.q, 'aria-label': 'Suchen' });
  const list = h('div', { class: 'stack' }); const chips = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Kunden filtern' });
  const draw = () => {
    clear(chips, [['alle', 'Alle'], ['offen', 'Muss zahlen'], ['unterlagen', 'Unterschrift fehlt']].map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(view.filter === id), onclick: () => { view.filter = id; draw(); } }, label)));
    const q = view.q.trim().toLowerCase();
    const fams = s.families.filter((f) => (!q || f.display_name.toLowerCase().includes(q) || f.riders.some((r) => r.first_name.toLowerCase().includes(q)))
      && (view.filter === 'alle' || (view.filter === 'offen' ? Number(infoOf(f.id)?.open) > 0 : docsMissing(f) > 0)));
    clear(list, fams.length ? fams.map(row) : empty({ alle: 'Niemand gefunden.', offen: 'Alle haben bezahlt.', unterlagen: 'Alle Unterschriften sind da.' }[view.filter]));
  };
  const row = (f) => {
    const i = infoOf(f.id); const miss = docsMissing(f);
    return h('button', { class: `card cust-row${f.active ? '' : ' cancelled'}`, type: 'button', onclick: () => openCustomer(f.id) },
      h('span', { class: 'stack', style: { gap: '6px' } }, h('strong', null, f.display_name), h('span', { class: 'small' }, f.riders.filter((r) => r.active).map((r) => r.first_name).join(', ') || 'Noch niemand eingetragen'),
        h('span', { class: 'row' }, i ? lightBadge(i.stats) : h('span', { class: 'pill warn' }, 'Wartet auf Freigabe'),
          (cust().reports || []).some((x) => x.family === f.id) ? h('span', { class: 'pill asked' }, 'PayPal bitte prüfen') : null,
          i && Number(i.open) > 0 ? h('span', { class: 'pill danger' }, `${fmt.euro(i.open)} offen`) : null,
          i && Number(i.gift_left) > 0 ? h('span', { class: 'pill info' }, `Gutschein: noch ${fmt.euro(i.gift_left)}`) : null,
          i && i.ahead > 0 ? h('span', { class: 'pill info' }, `${n1(i.ahead, 'Stunde', 'Stunden')} im Voraus`) : null,
          miss ? h('span', { class: 'pill warn' }, 'Unterschrift fehlt') : null, f.active ? null : h('span', { class: 'pill full' }, 'Deaktiviert'))),
      h('span', { class: 'go', 'aria-hidden': 'true' }, '›'));
  };
  search.addEventListener('input', () => { view.q = search.value; draw(); });
  draw();
  return [h('div', { class: 'section-head' }, h('h1', null, 'Kunden'), h('button', { class: 'primary', type: 'button', onclick: onNew }, 'Kunde anlegen')),
    total > 0 ? h('p', { class: 'result pay-due' }, h('strong', null, `Insgesamt noch offen: ${fmt.euro(total)}`)) : null, search, chips, list];
}

// ---------------------------------------------------------------- Kundenseite: bei allen gleich aufgebaut
const tile = (label, value, sub, cls = '') => h('div', { class: `tile ${cls}` }, h('span', { class: 'small' }, label), h('strong', null, value), h('span', { class: 'small' }, sub || ''));
const block = (title, ...children) => h('section', { class: 'card' }, h('h2', null, title), children);
function more(key, items, render, first = 6) {
  const all = view.all[key];
  return [items.slice(0, all ? undefined : first).map(render),
    items.length > first ? h('button', { class: 'small', type: 'button', onclick: () => { view.all[key] = !all; ctx.render(); } }, all ? 'Weniger zeigen' : `Alle ${items.length} zeigen`) : null];
}

function lessonState(x) {
  const pay = () => (x.card ? (x.no_charge ? 'nicht abgezogen' : x.gift_card ? 'mit Gutschein bezahlt' : x.prepaid ? 'im Voraus bezahlt' : x.card) : onlyGift(x) ? `${fmt.euro(x.gift)} mit Gutschein bezahlt` : x.paid ? `${fmt.euro(x.price)} bezahlt${x.method ? `, ${METHOD[x.method]}` : ''}${plusGift(x)}` : x.no_charge === 'kostenlos' ? 'kostenlos' : x.no_charge ? '' : Number(x.price) > 0 ? `${fmt.euro(x.price)} ${x.over ? 'offen' : 'noch nicht bezahlt'}${plusGift(x)}` : '');
  const due = !x.card && !x.paid && !x.no_charge && x.over && Number(x.price) > 0;
  const m = {
    ausgefallen: ['new', 'Von dir abgesagt'], von_dir: ['new', 'Von dir ausgetragen'], rechtzeitig: ['part', 'Rechtzeitig abgesagt'],
    zu_spaet: ['no', 'Zu spät abgesagt'], zu_spaet_zahlen: ['no', 'Zu spät abgesagt, muss bezahlen'], angefragt: ['part', 'Möchte stornieren'],
  }[x.state];
  const [cls, text] = m || (!x.over ? ['new', 'Gebucht'] : { war_da: ['yes', 'War da'], war_nicht_da: ['no', 'War nicht da'] }[x.attendance] || ['new', 'Noch nicht abgehakt']);
  const lost = x.state === 'zu_spaet' && x.card ? (x.card_credit === 'verfallen' ? 'von der Karte abgezogen' : x.card_credit === 'zurueck' ? 'nicht abgezogen' : 'wartet auf Nachrücker') : '';
  return { cls, text, due, money: ['aktiv', 'zu_spaet_zahlen', 'angefragt'].includes(x.state) ? pay() : lost };
}
function historyRow(f, x) {
  const s = lessonState(x); const editable = ['aktiv', 'zu_spaet_zahlen'].includes(x.state);
  const inner = [h('span', { class: 'spread' }, h('strong', null, fmt.when(x.at)), h('span', { class: `pay-badge ${s.cls}` }, s.text)),
    h('span', { class: 'small' }, `${new Date(x.at).getFullYear() === new Date().getFullYear() ? '' : `${date(x.at)} · `}${x.rider} · ${x.type}${x.holiday ? ' · in den Ferien' : ''}`), s.money ? h('span', { class: s.due ? 'small due' : 'small' }, s.money) : null];
  return editable ? h('button', { class: 'person line', type: 'button', onclick: () => lessonDialog({ id: x.id, family: f.id, name: x.rider, title: `${x.type}, ${fmt.when(x.at)}`, price: x.price, gift: x.gift, paid: x.paid, method: x.method, no_charge: x.no_charge, card: x.card, attendance: x.attendance, over: x.over }) }, inner)
    : h('div', { class: 'person line' }, inner);
}
const OPEN_WHY = { zu_spaet: 'zu spät abgesagt', nicht_da: 'war nicht da' };
const payRow = (p) => h('div', { class: 'person' }, h('div', { class: 'spread' }, h('span', null, p.title), h('strong', { class: 'price' }, fmt.euro(p.amount))), h('span', { class: 'small' }, `${date(p.at)} · ${METHOD[p.method]}`));

// ---------------------------------------------------------------- Gutscheine des Kunden: was wurde geschenkt, was ist eingelöst
function giftRefund(g) {
  const back = (method) => async () => { const r = await call('owner_gift_refund', { p_id: g.id, p_method: method }); toast(`${fmt.euro(r.sum)} als zurückgezahlt eingetragen.`); ctx.load(); };
  openDialog({ title: 'Gutschein zurückzahlen', body: h('div', { class: 'stack' }, h('p', null, `Vom Gutschein von ${g.giver} sind noch `, h('strong', null, fmt.euro(g.left)), ' übrig. Danach ist dieser Betrag weg.'),
    h('p', { class: 'small' }, 'Die App überweist nichts. Du gibst das Geld selbst zurück, hier wird es nur eingetragen.')),
  actions: [{ label: 'Bar zurückgegeben', class: 'danger block', onClick: back('bar') }, { label: 'Mit PayPal zurückgegeben', class: 'danger block', onClick: back('paypal') }, { label: 'Abbrechen', class: 'ghost block' }] });
}
const giftRow = (g) => giftMini(g, {
  note: g.status === 'offen' ? `${fmt.euro(g.amount)}, will ${g.method === 'paypal' ? 'mit PayPal' : 'bar'} bezahlen. Die Frage dazu steht bei deinen Aufgaben.` : `${fmt.euro(g.amount)} bezahlt am ${date(g.paid_at)}, ${METHOD[g.method]}`,
  extra: g.kind === 'betrag' && g.status === 'bezahlt' && Number(g.left) > 0 ? h('button', { class: 'small ghost', type: 'button', onclick: () => giftRefund(g) }, 'Geld zurückgeben') : null });

function customerPage(f) {
  const d = view.detail;
  const back = h('button', { class: 'back', type: 'button', onclick: () => { closeCustomer(); ctx.render(); window.scrollTo(0, 0); } }, h('span', { class: 'arrow', 'aria-hidden': 'true' }, '←'), 'Alle Kunden');
  if (!d) return [back, h('h1', null, f.display_name), h('p', { class: 'muted' }, 'Wird geladen …')];
  const s = d.stats; const open = d.open.reduce((a, x) => a + Number(x.amount), 0);
  const cards = ctx.state().cardInfo.cards.filter((c) => c.family_id === f.id);
  const ahead = cards.filter((c) => c.paid_at).reduce((a, c) => a + c.summary.available, 0);
  const gifts = d.gifts || []; const giftLeft = gifts.filter((g) => g.kind === 'betrag' && g.status === 'bezahlt').reduce((a, g) => a + Number(g.left), 0);
  const been = d.history.filter((x) => x.state === 'aktiv' && x.over && x.attendance === 'war_da');
  const parts = [[been.filter((x) => x.card && !x.prepaid).length, 'mit Karte'], [been.filter((x) => !x.card || x.prepaid).length, 'einzeln'], [been.filter((x) => x.holiday).length, 'davon in den Ferien']].filter(([n]) => n);
  return [
    back,
    h('div', { class: 'spread' }, h('div', null, h('h1', null, f.display_name), h('p', { class: 'small' }, `Kunde seit ${date(d.since)}`)), lightBadge(s)),
    ctx.reportCards(f.id),
    h('div', { class: 'tiles' },
      tile('Noch offen', fmt.euro(open), open ? n1(d.open.length, 'Posten', 'Posten') : 'alles bezahlt', open ? 'bad' : 'good'),
      tile('Im Voraus bezahlt', n1(ahead, 'Stunde', 'Stunden'), giftLeft ? `und ${fmt.euro(giftLeft)} Gutschein` : ahead ? 'noch frei' : ''),
      tile('Umsatz dieses Jahr', fmt.euro(d.revenue.year), `gesamt ${fmt.euro(d.revenue.total)}`),
      tile('War da', `${s.taken} ×`, `${s.booked} × gebucht`)),
    h('button', { class: 'primary block', type: 'button', onclick: () => payDialogFamily(f, d) }, 'Zahlung eintragen'),
    h('div', { class: 'tiles' },
      h('button', { type: 'button', onclick: () => prepaidDialog(f) }, 'Stunden im Voraus'),
      h('button', { type: 'button', onclick: () => ctx.sellCard(f) }, 'Karte verkauft')),
    block('Noch zu bezahlen', d.open.length ? d.open.map((x) => h('div', { class: 'person' }, h('div', { class: 'spread' }, h('span', null, `${x.rider}: ${x.title}`), h('strong', { class: 'price due' }, fmt.euro(x.amount))),
      h('span', { class: 'small' }, x.kind === 'karte' ? 'Rest der Karte' : `${fmt.when(x.at)}${OPEN_WHY[x.reason] ? ` · ${OPEN_WHY[x.reason]}` : ''}`))) : h('p', { class: 'small' }, 'Nichts offen.')),
    gifts.length ? block('Gutscheine', more('gutscheine', gifts, giftRow, 3)) : null,
    block('Karten und Stunden im Voraus', cards.length ? cards.map(ctx.cardBlock) : h('p', { class: 'small' }, 'Gerade keine.')),
    block('Zuverlässigkeit', h('div', null, lightBadge(s)),
      h('div', { class: 'facts' }, [['War da', s.taken], ['Rechtzeitig abgesagt', s.ontime], ['Zu spät abgesagt', s.late], ['Nicht gekommen', s.no_show]].map(([l, n]) => h('div', { class: 'spread' }, h('span', null, l), h('strong', null, String(n))))),
      h('p', { class: 'small' }, `Die Farbe zählt nur die letzten 4 Monate: ${s.r_ontime} × rechtzeitig abgesagt, ${s.r_late} × zu spät oder nicht gekommen. Gelb: ab 3 rechtzeitigen Absagen oder 1 × zu spät. Rot: ab 2 × zu spät.`)),
    block('Unterschriften', docRows(f)),
    block('Alle Stunden', parts.length ? h('p', { class: 'small' }, parts.map(([n, l]) => `${n} ${l}`).join(' · ')) : null, d.history.length ? more('stunden', d.history, (x) => historyRow(f, x)) : h('p', { class: 'small' }, 'Noch keine Stunden.')),
    block('Zahlungen', d.payments.length ? more('zahlungen', d.payments, payRow, 5) : h('p', { class: 'small' }, 'Noch keine Zahlungen.')),
    block('Personen und Zugang', ctx.peopleBlock(f)),
  ];
}

// ---------------------------------------------------------------- Einstellungen: Unterlagen, Kassenbuch
export function docSettings() {
  return [h('p', { class: 'small muted' }, 'Diese Unterlagen unterschreibt jeder Reiter bei dir auf Papier, bei Kindern die Eltern. Hier hakst du ab, dass das Papier bei dir liegt. Kunden sehen das nicht.'),
    docArchive(), h('h2', { class: 'day-label' }, 'Welche Unterlagen?'),
    cust().doc_types.map((d) => h('article', { class: d.active ? 'card compact' : 'card compact cancelled' }, h('div', { class: 'spread' },
      h('div', null, h('strong', null, d.name), h('p', { class: 'small' }, `${d.version} · erneuern nach ${d.renew_months % 12 ? `${d.renew_months} Monaten` : n1(d.renew_months / 12, 'Jahr', 'Jahren')}${d.active ? '' : ' · wird nicht gebraucht'}`)),
      h('button', { class: 'small ghost', type: 'button', onclick: () => docTypeDialog(d) }, 'Bearbeiten')))),
    h('button', { class: 'primary', type: 'button', onclick: () => docTypeDialog() }, 'Unterlage anlegen')];
}

// PayPal.Me-Name: Kunden bekommen damit einen Knopf, der PayPal mit dem richtigen Betrag öffnet
function paypalCard() {
  const inp = h('input', { maxlength: 80, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', value: cust().paypal || '', placeholder: 'z. B. paypal.me/DeinName' });
  return h('article', { class: 'card compact' }, h('strong', null, 'PayPal-Knopf für Kunden'),
    cust().paypal_open === false ? h('p', { class: 'result' }, h('strong', null, 'Testphase: '), 'Den Knopf sieht im Moment nur Pia Schmid, alle anderen Kunden noch nicht. Du kannst deinen Link schon eintragen.') : null,
    h('p', { class: 'small' }, cust().paypal ? cust().paypal_open === false ? 'Dein Link ist gespeichert.' : 'Eingeschaltet. Kunden öffnen PayPal mit einem Tipp, der Betrag steht schon drin.' : 'Trag deinen PayPal.Me-Link ein. Kunden öffnen PayPal dann mit einem Tipp, der Betrag steht schon drin.'),
    field('Dein PayPal.Me-Link', inp, 'Nur den Link paypal.me/DeinName, keine E-Mail-Adresse und kein Passwort. Leer lassen, wenn du keinen Knopf möchtest.'),
    h('p', { class: 'small' }, 'Kunden mit PayPal-Knopf sehen diesen Link. Tippt jemand auf „PayPal öffnen“, bekommst du eine Aufgabe und bestätigst mit Ja oder Nein, ob das Geld da ist.'),
    h('div', { class: 'row' }, h('button', { class: 'small', type: 'button', onclick: async (e) => { if (await run(e.currentTarget, async () => { await call('owner_save_paypal', { p_name: inp.value }); return true; }, 'Gespeichert.')) ctx.load(); } }, 'Speichern'),
      cust().paypal ? h('a', { class: 'small', href: `https://paypal.me/${encodeURIComponent(cust().paypal)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Link prüfen') : null));
}

const cash = { month: null };
export function cashSettings() {
  const now = new Date(); if (!cash.month) cash.month = new Date(now.getFullYear(), now.getMonth(), 1);
  const box = h('div', { class: 'stack' }); const title = h('strong', null);
  const next = h('button', { class: 'small', type: 'button', 'aria-label': 'Nächster Monat', onclick: () => step(1) }, '›');
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const step = (n) => { cash.month = new Date(cash.month.getFullYear(), cash.month.getMonth() + n, 1); draw(); };
  async function draw() {
    const m = cash.month; title.textContent = m.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    next.disabled = m.getFullYear() === now.getFullYear() && m.getMonth() === now.getMonth();
    clear(box, h('p', { class: 'muted' }, 'Wird geladen …'));
    let rows;
    try { rows = await call('owner_payments', { p_from: iso(m), p_to: iso(new Date(m.getFullYear(), m.getMonth() + 1, 0)) }); } catch (e) { clear(box, h('p', { class: 'error' }, e.message)); return; }
    if (m !== cash.month) return;
    const sum = (k) => rows.filter((r) => !k || r.method === k).reduce((a, r) => a + Number(r.amount), 0);
    clear(box, h('div', { class: 'tiles' }, tile('Bar', fmt.euro(sum('bar'))), tile('PayPal', fmt.euro(sum('paypal'))), tile('Zusammen', fmt.euro(sum()), sum('unbekannt') ? `davon ${fmt.euro(sum('unbekannt'))} ohne Art` : ''), tile('Zahlungen', String(rows.length))),
      rows.length ? h('section', { class: 'card' }, rows.map((r) => h('div', { class: 'person' }, h('div', { class: 'spread' }, h('strong', null, `${r.name}${r.deleted ? ' (gelöscht)' : ''}`), h('strong', { class: 'price' }, fmt.euro(r.amount))), h('span', { class: 'small' }, `${date(r.at)} · ${METHOD[r.method]} · ${r.title}`)))) : empty('In diesem Monat gibt es keine Zahlungen.'));
  }
  draw();
  return [paypalCard(), h('div', { class: 'week-nav' }, h('button', { class: 'small', type: 'button', 'aria-label': 'Voriger Monat', onclick: () => step(-1) }, '‹'), title, next), box,
    h('p', { class: 'small muted' }, 'Diese Übersicht hilft dir beim Nachsehen. Sie ersetzt keine Buchhaltung. Löschst du einen Kunden, bleiben seine Zahlungen mit Namen hier stehen.')];
}
