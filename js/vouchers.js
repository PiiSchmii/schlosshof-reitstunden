// Verwaltung: alle Gutscheine auf einen Blick, auch solche ohne Kundenkonto (Kim stellt sie selbst aus)
import { rpc } from './api.js';
import { h, clear, fmt, toast, openDialog, confirmDialog, field, empty } from './ui.js';
import { giftMini, giftSheet, textEditor } from './sheet.js';
import { payFields, methodText } from './customers.js';

let ctx;
export function initVouchers(c) { ctx = c; }
const call = (name, params) => rpc(name, { p_token: ctx.token(), ...params });
const view = { data: null, list: 'unterwegs', year: 'alle', q: '', loading: false };
const euro = (n) => fmt.euro(n).replace(',00', '');
const yearOf = (d) => fmt.dayKey(new Date(d)).slice(0, 4);
const fDate = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
const date = (d) => fDate.format(new Date(d));
const today = () => fmt.dayKey(new Date());

export async function loadVouchers() { view.data = await call('owner_gifts_overview'); }
async function refresh() { await loadVouchers(); ctx.render(); }
// Nach einer Änderung: Übersicht sofort, Aufgaben und Kunden mit
const changed = async (text) => { toast(text); await refresh(); ctx.load(); };

const closed = (g) => g.done || g.refunded;
const unpaid = (g) => g.status === 'offen';
const parseEuro = (t) => { const x = t.replace(/[€\s]/g, '').replace(',', '.'); return /^\d+(\.\d{1,2})?$/.test(x) ? Number(x) : NaN; };
const linkOf = (g) => new URL(`../gutschein/#${g.free ? `frei.${g.token}` : `${g.token}.${g.id}`}`, import.meta.url).href;

// ---------------------------------------------------------------- Übersicht
export function viewVouchers() {
  const head = h('div', { class: 'section-head' }, h('h1', null, 'Gutscheine'), h('button', { class: 'primary', type: 'button', onclick: () => editDialog() }, 'Gutschein ausstellen'));
  if (!view.data) {
    if (!view.loading) { view.loading = true; refresh().catch((e) => toast(e.message)).finally(() => { view.loading = false; }); }
    return [head, h('p', { class: 'muted' }, 'Wird geladen …')];
  }
  const years = [...new Set(view.data.gifts.map((g) => yearOf(g.at)))].sort().reverse();
  if (view.year !== 'alle' && !years.includes(view.year)) view.year = 'alle';
  const box = h('div', { class: 'stack' }); const tiles = h('div', { class: 'tiles' }); const tabs = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Welche Gutscheine' });
  const search = h('input', { type: 'search', placeholder: 'Name suchen', value: view.q, 'aria-label': 'Gutschein suchen', oninput: () => { view.q = search.value; draw(); } });
  const year = h('select', { onchange: () => { view.year = year.value; draw(); } }, h('option', { value: 'alle' }, 'Alle Jahre'), years.map((y) => h('option', { value: y, selected: y === view.year }, y)));
  const tile = (label, value, sub) => h('div', { class: 'tile' }, h('span', { class: 'small' }, label), h('strong', null, value), h('span', { class: 'small' }, sub || ''));
  function draw() {
    const inYear = view.data.gifts.filter((g) => view.year === 'alle' || yearOf(g.at) === view.year);
    const out = inYear.filter((g) => !closed(g)); const old = inYear.filter(closed); const owe = out.filter(unpaid); const paid = out.filter((g) => !unpaid(g));
    const sum = (list, k) => list.reduce((a, g) => a + Number(g[k]), 0);
    const hours = sum(paid.filter((g) => g.kind !== 'betrag'), 'left'); const noKonto = inYear.filter((g) => g.free && !g.assigned).length;
    clear(tiles, tile('Ausgestellt', String(inYear.length), `${euro(sum(inYear, 'amount'))}, davon ${noKonto} ohne Kundenkonto`), tile('Unterwegs', String(out.length), `${old.length} schon eingelöst`),
      tile('Noch nicht bezahlt', euro(sum(owe, 'amount')), `${owe.length} ${owe.length === 1 ? 'Gutschein' : 'Gutscheine'}`), tile('Noch frei', euro(sum(paid.filter((g) => g.kind === 'betrag'), 'left')), hours ? `und ${hours} ${hours === 1 ? 'Stunde' : 'Stunden'}` : 'bezahlt, noch nicht eingelöst'));
    clear(tabs, [['unterwegs', `Unterwegs (${out.length})`], ['fertig', `Eingelöst (${old.length})`]].map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(view.list === id), onclick: () => { view.list = id; draw(); } }, label)));
    const q = view.q.trim().toLowerCase(); const hit = (g) => !q || [g.name, g.giver, g.customer].some((x) => (x || '').toLowerCase().includes(q));
    const group = (title, list) => (list.length ? h('section', { class: 'card' }, h('h2', null, title), list.map(row)) : null);
    const show = view.list === 'fertig' ? [group('Eingelöst oder zurückgezahlt', old.filter(hit))] : [group('Noch nicht bezahlt', owe.filter(hit)), group('Bezahlt, noch nicht ganz eingelöst', paid.filter(hit))];
    clear(box, show.some(Boolean) ? show : empty(q ? 'Niemand gefunden.' : view.list === 'fertig' ? 'Hier stehen alle Gutscheine, die ganz eingelöst sind.' : 'Gerade ist kein Gutschein unterwegs.'));
  }
  draw();
  return [head, h('p', { class: 'muted' }, 'Hier siehst du alle Gutscheine: die aus der App und die, die du selbst ausgestellt hast.'), years.length > 1 ? field('Jahr', year) : null, tiles, tabs, search, box];
}

function row(g) {
  const own = g.free && !g.assigned; const left = Number(g.left); const lastUse = own ? [...g.uses].reverse().find((u) => u.id) : null;
  const btn = (label, fn, cls = 'small') => h('button', { class: cls, type: 'button', onclick: fn }, label);
  const where = g.customer ? `Kunde: ${g.customer}` : g.assigned ? 'Kunde gelöscht' : 'Ohne Kundenkonto';
  const money = unpaid(g) ? `${fmt.euro(g.amount)}, ausgestellt am ${date(g.at)}` : `${fmt.euro(g.amount)} bezahlt am ${date(g.paid_at)}${g.method ? `, ${methodText(g.method)}` : ''}`;
  const main = [
    own && unpaid(g) ? btn('Bezahlung eintragen', () => payDialog(g), 'small primary') : null,
    own && !unpaid(g) && left > 0 ? btn('Einlösen', () => useDialog(g), 'small primary') : null,
    own && left > 0 ? btn('Kunde zuordnen', () => assignDialog(g)) : null,
    !closed(g) && (g.free || !unpaid(g)) ? btn('Verschicken', () => sendDialog(g)) : null,
    g.family ? btn('Kunde öffnen', () => ctx.showCustomer(g.family)) : null];
  const rest = own ? [
    !closed(g) ? btn('Namen und Text ändern', () => editDialog(g)) : null,
    lastUse && !g.refunded ? btn('Letztes Einlösen zurücknehmen', () => unuse(g, lastUse), 'small ghost') : null,
    unpaid(g) ? btn('Löschen', () => remove(g), 'small ghost') : left > 0 ? btn('Geld zurückgeben', () => refund(g), 'small ghost') : null].filter(Boolean) : [];
  return giftMini(g, { note: `${where}. ${money}`, extra: h('div', { class: 'stack' }, h('div', { class: 'row' }, main),
    g.assigned && unpaid(g) ? h('p', { class: 'small' }, 'Ob das Geld da ist, fragt dich die App bei den Aufgaben.') : null,
    rest.length ? h('details', null, h('summary', { class: 'small' }, 'Mehr'), h('div', { class: 'row' }, rest)) : null) });
}

// ---------------------------------------------------------------- Ausstellen und ändern
function editDialog(g = null) {
  const name = h('input', { maxlength: 40, autocomplete: 'off', value: g?.name || '', placeholder: 'z. B. Leonie', oninput: () => preview() });
  const giver = h('input', { maxlength: 40, autocomplete: 'off', value: g?.giver || '', placeholder: 'z. B. Oma Helga', oninput: () => preview() });
  const offers = view.data?.offers || [];
  const what = h('select', { onchange: () => { amountBox.hidden = what.value !== ''; preview(); } }, h('option', { value: '' }, 'Eigener Betrag'), offers.map((o, i) => h('option', { value: String(i) }, `${o.title} (${fmt.euro(o.price)})`)));
  const amount = h('input', { inputmode: 'decimal', maxlength: 8, autocomplete: 'off', placeholder: 'z. B. 50', oninput: () => preview() });
  const amountBox = field('Betrag in Euro', amount, 'Von 5 bis 500 €.');
  const editor = textEditor({ occasion: g?.occasion || '', message: g?.message || '' }, () => preview());
  let method = null; const paid = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Schon bezahlt?' });
  const drawPaid = () => clear(paid, [[null, 'Noch nicht'], ['bar', 'Ja, bar'], ['paypal', 'Ja, PayPal']].map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(method === id), onclick: () => { method = id; drawPaid(); preview(); } }, label)));
  const sample = h('div', { class: 'gift-preview' });
  const offer = () => (what.value === '' ? null : offers[Number(what.value)]);
  function preview() {
    const n = parseEuro(amount.value); const o = offer();
    clear(sample, giftSheet({ name: name.value.trim(), giver: giver.value.trim(), ...editor.get(), title: g ? g.title : o ? o.title : n > 0 ? `${euro(n)} für Reitstunden` : 'Betrag für Reitstunden', paid: g ? g.paid_at : method ? new Date() : null }));
  }
  drawPaid(); preview();
  openDialog({
    title: g ? 'Gutschein ändern' : 'Gutschein ausstellen',
    body: h('div', { class: 'form-grid' },
      g ? h('p', null, `${g.title}. Der Wert lässt sich nicht mehr ändern.`) : [field('Was wird verschenkt?', what), amountBox],
      field('Für wen? (freiwillig)', name, 'Leer lassen geht auch. Dann ist auf dem Gutschein eine Linie für den Namen.'), field('Von wem? (freiwillig)', giver),
      editor.el, g ? null : h('div', { class: 'stack' }, h('strong', null, 'Schon bezahlt?'), paid), h('strong', null, 'So sieht er aus'), sample),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: g ? 'Speichern' : 'Ausstellen', class: 'primary', onClick: async () => {
      const o = offer(); const n = o ? o.price : parseEuro(amount.value); const t = editor.get();
      if (!g && !(n >= 5 && (o || n <= 500))) throw new Error('Bitte trag einen Betrag von 5 bis 500 Euro ein.');
      if (giver.value.trim().length === 1) throw new Error('Bitte schreib den Namen der schenkenden Person aus.');
      const id = await call('owner_free_gift_save', { p_id: g?.id || null, p_name: name.value || null, p_giver: giver.value || null, p_kind: g ? null : o ? o.kind : 'betrag', p_item: g || !o ? null : o.id, p_amount: g ? null : n,
        p_occasion: t.occasion, p_message: t.message, p_method: g ? null : method });
      view.list = 'unterwegs'; await changed(g ? 'Gespeichert.' : 'Gutschein ausgestellt.');
      const made = g ? null : view.data.gifts.find((x) => x.id === id);
      if (made) setTimeout(() => sendDialog(made), 0);
    } }],
  });
}

function sendDialog(g) {
  const url = linkOf(g); const text = `Reitgutschein vom Schlosshof${g.name ? ` für ${g.name}` : ''}: Hier kannst du ihn ansehen und ausdrucken.`;
  openDialog({ title: 'Gutschein verschicken', body: h('div', { class: 'stack' },
    unpaid(g) ? h('p', { class: 'result pay-due' }, 'Auf dem Gutschein steht noch „Noch nicht bezahlt“. Sobald du die Bezahlung einträgst, ändert sich das unter demselben Link von allein.') : null,
    h('a', { class: 'btn-link', href: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Mit WhatsApp schicken'),
    navigator.share ? h('button', { class: 'block', type: 'button', onclick: () => navigator.share({ title: 'Reitgutschein', text, url }).catch(() => {}) }, 'Anders schicken') : null,
    h('a', { class: 'btn-link', href: url, target: '_blank', rel: 'noopener' }, 'Öffnen und ausdrucken'),
    h('button', { class: 'block', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Link kopiert.'); } catch { toast('Kopieren hat nicht geklappt. Bitte nimm einen anderen Knopf.'); } } }, 'Link kopieren'),
    h('p', { class: 'small' }, 'Wer den Link hat, sieht nur diesen Gutschein. Soll es eine Überraschung bleiben, schick ihn nur der Person, die schenkt.')),
  actions: [{ label: 'Schließen', class: 'ghost' }] });
}

// ---------------------------------------------------------------- Bezahlt, eingelöst, zugeordnet
function payDialog(g) {
  const f = payFields();
  openDialog({ title: 'Bezahlung eintragen', body: h('div', { class: 'stack' }, h('p', null, `${g.title}, `, h('strong', null, fmt.euro(g.amount))), f.body),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Ist bezahlt', class: 'primary', onClick: async () => { await call('owner_free_gift_pay', { p_id: g.id, ...f.get() }); await changed('Als bezahlt eingetragen.'); } }] });
}

function useDialog(g) {
  const money = g.kind === 'betrag'; const left = Number(g.left);
  const qty = money ? h('input', { inputmode: 'decimal', maxlength: 8, autocomplete: 'off', value: String(left).replace('.', ',') })
    : h('select', null, Array.from({ length: left }, (_, i) => h('option', { value: String(i + 1) }, `${i + 1} ${i ? 'Stunden' : 'Stunde'}`)));
  const on = h('input', { type: 'date', value: today(), max: today() }); const note = h('input', { maxlength: 60, autocomplete: 'off', placeholder: 'z. B. Einzelstunde' });
  openDialog({ title: 'Gutschein einlösen', body: h('div', { class: 'form-grid' }, h('p', null, 'Noch frei: ', h('strong', null, money ? fmt.euro(left) : `${left} ${left === 1 ? 'Stunde' : 'Stunden'}`)),
    field(money ? 'Wie viel wird abgezogen?' : 'Wie viele Stunden?', qty, money ? 'Kostet die Stunde weniger, trag nur diesen Betrag ein. Der Rest bleibt auf dem Gutschein.' : null), field('Wann?', on), field('Wofür? (freiwillig)', note)),
  actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Einlösen', class: 'primary', onClick: async () => {
    const n = money ? parseEuro(qty.value) : Number(qty.value);
    if (!(n > 0)) throw new Error('Bitte trag einen Betrag ein.');
    if (n > left) throw new Error(`Es sind nur noch ${fmt.euro(left)} frei.`);
    if (!on.value) throw new Error('Bitte das Datum eintragen.');
    const r = await call('owner_free_gift_use', { p_id: g.id, p_qty: n, p_on: on.value, p_note: note.value || null });
    await changed(Number(r.left) > 0 ? `Eingelöst. Noch ${money ? fmt.euro(r.left) : `${r.left} Stunden`} frei.` : 'Eingelöst. Der Gutschein ist jetzt aufgebraucht.');
  } }] });
}
async function unuse(g, u) {
  if (!(await confirmDialog('Einlösen zurücknehmen?', `Der Eintrag vom ${date(u.at)}${u.amount ? ` über ${fmt.euro(u.amount)}` : ''} wird entfernt und ist wieder frei.`, 'Zurücknehmen'))) return;
  try { await call('owner_free_gift_unuse', { p_use: u.id }); await changed('Zurückgenommen.'); } catch (e) { toast(e.message); }
}

function assignDialog(g) {
  const s = ctx.state(); const waiting = s.pending.map((f) => f.id); const want = (g.name || '').trim().toLowerCase();
  const people = s.families.filter((f) => f.active && !waiting.includes(f.id)).flatMap((f) => f.riders.filter((r) => r.active).map((r) => ({ id: r.id, name: r.first_name, family: f.display_name })))
    .sort((a, b) => a.name.localeCompare(b.name, 'de') || a.family.localeCompare(b.family, 'de'));
  const match = people.filter((p) => want && want.split(/\s+/).includes(p.name.toLowerCase()));
  const sel = h('select', null, h('option', { value: '' }, 'Bitte auswählen'), people.map((p) => h('option', { value: p.id, selected: match.length === 1 && match[0].id === p.id }, `${p.name} (${p.family})`)));
  openDialog({ title: 'Einem Kunden zuordnen', body: h('div', { class: 'form-grid' },
    h('p', null, `${g.title}. ${unpaid(g) ? 'Er ist noch nicht bezahlt. Die Frage nach dem Geld steht danach bei deinen Aufgaben.' : 'Was noch frei ist, wird beim Kunden gutgeschrieben und beim Buchen von allein abgezogen.'}`),
    field('Wer bekommt den Gutschein?', sel, 'Noch nicht dabei? Dann leg zuerst unter „Kunden“ ein Konto an.'), h('p', { class: 'small' }, 'Der Kunde sieht den Gutschein danach in der App. Bei einer Überraschung warte bis nach dem Verschenken. Das Zuordnen lässt sich nicht rückgängig machen.')),
  actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Zuordnen', class: 'primary', onClick: async () => {
    if (!sel.value) throw new Error('Bitte eine Person auswählen.');
    const r = await call('owner_free_gift_assign', { p_id: g.id, p_rider: sel.value });
    await changed(r.paid ? `Der Gutschein gehört jetzt ${r.name}.` : `Zugeordnet. Ob ${r.name} schon bezahlt ist, steht bei den Aufgaben.`);
  } }] });
}

async function remove(g) {
  if (!(await confirmDialog('Gutschein löschen?', 'Er ist noch nicht bezahlt. Der Link und der Gutschein sind danach weg.', 'Löschen', true))) return;
  try { await call('owner_free_gift_close', { p_id: g.id }); await changed('Gutschein gelöscht.'); } catch (e) { toast(e.message); }
}
function refund(g) {
  const back = (m) => async () => { const r = await call('owner_free_gift_close', { p_id: g.id, p_method: m }); await changed(`${fmt.euro(r.sum)} als zurückgezahlt eingetragen.`); };
  openDialog({ title: 'Geld zurückgeben', body: h('div', { class: 'stack' }, h('p', null, 'Der Rest vom Gutschein wird ausgezahlt. Danach ist er nicht mehr gültig.'), h('p', { class: 'small' }, 'Die App überweist nichts. Du gibst das Geld selbst zurück, hier wird es nur eingetragen.')),
    actions: [{ label: 'Bar zurückgegeben', class: 'danger block', onClick: back('bar') }, { label: 'Mit PayPal zurückgegeben', class: 'danger block', onClick: back('paypal') }, { label: 'Abbrechen', class: 'ghost block' }] });
}
