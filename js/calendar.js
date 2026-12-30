// Kalender-Ansicht (Tag / Woche / Monat / Jahr) – gleich für Kunden und Verwaltung.
// Einträge: { id, start, end, title, color: 'free'|'full'|'mine'|'wish'|'off' }
import { h } from './ui.js';

export const VIEWS = [
  { id: 'tag', label: 'Tag' },
  { id: 'woche', label: 'Woche' },
  { id: 'monat', label: 'Monat' },
  { id: 'jahr', label: 'Jahr' },
];
const WD = ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const COLOR_ORDER = { mine: 0, wish: 1, free: 2, full: 3, off: 4 };

export const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const mondayOf = (d) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const hm = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

// Zeitraum, den eine Ansicht zeigt (zum Laden der Daten)
export function rangeOf(view, cursor) {
  const c = startOfDay(cursor);
  if (view === 'tag') return { from: c, to: addDays(c, 1) };
  if (view === 'woche') { const m = mondayOf(c); return { from: m, to: addDays(m, 7) }; }
  if (view === 'jahr') return { from: new Date(c.getFullYear(), 0, 1), to: new Date(c.getFullYear() + 1, 0, 1) };
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const from = mondayOf(first);
  return { from, to: addDays(from, 42) };
}

function shift(view, cursor, dir) {
  const c = new Date(cursor);
  if (view === 'tag') return addDays(c, dir);
  if (view === 'woche') return addDays(c, 7 * dir);
  if (view === 'jahr') return new Date(c.getFullYear() + dir, c.getMonth(), 1);
  return new Date(c.getFullYear(), c.getMonth() + dir, 1);
}

function titleOf(view, cursor) {
  const c = new Date(cursor);
  if (view === 'tag') return c.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  if (view === 'woche') {
    const m = mondayOf(c); const s = addDays(m, 6);
    return `${m.getDate()}.${m.getMonth() + 1}. – ${s.getDate()}.${s.getMonth() + 1}.${s.getFullYear()}`;
  }
  if (view === 'jahr') return String(c.getFullYear());
  return `${MONTHS[c.getMonth()]} ${c.getFullYear()}`;
}

// ---------- Ferien, Feiertage, freie Tage: [{ kind, label, from: 'JJJJ-MM-TT', to }]
const FREE_ORDER = { feiertag: 0, eigen: 1, beweglich: 2, ferien: 3 };
const FREE_SHORT = {
  Weihnachtsferien: 'Weihnachten', Faschingsferien: 'Fasching', Osterferien: 'Ostern', Pfingstferien: 'Pfingsten', Sommerferien: 'Sommer', Herbstferien: 'Herbst',
  'Heilige Drei Könige': 'Könige', 'Christi Himmelfahrt': 'Himmelf.', 'Tag der Deutschen Einheit': 'Einheit', 'Tag der Arbeit': '1. Mai', Allerheiligen: 'Allerheil.',
  '1. Weihnachtstag': 'Feiertag', '2. Weihnachtstag': 'Feiertag', Ostersonntag: 'Ostern', Ostermontag: 'Ostern', Pfingstsonntag: 'Pfingst.', Pfingstmontag: 'Pfingst.',
  'Beweglicher Ferientag': 'frei', Fronleichnam: 'Fronleich.',
};
export const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const isWe = (d) => d.getDay() === 0 || d.getDay() === 6;
export const FREE_LEGEND = [{ color: 'we', label: 'Wochenende' }, { color: 'fk ferien', label: 'Ferien' }, { color: 'fk feiertag', label: 'Feiertag' }, { color: 'fk eigen', label: 'freier Tag' }];
function freeFinder(freeDays) {
  const list = [...(freeDays || [])].sort((a, b) => FREE_ORDER[a.kind] - FREE_ORDER[b.kind]);
  return (d) => { const k = isoDay(d); return list.filter((f) => f.from <= k && k <= f.to); };
}
// Der Name steht einmal je Woche am ersten freien Tag und läuft über die folgenden Tage
function freeLabel(days, i, free, gap, sameMonth) {
  const at = (j) => (j < 0 || Math.floor(j / 7) !== Math.floor(i / 7) || !days[j]
    || (sameMonth && days[j].getMonth() !== days[i].getMonth()) ? undefined : free(days[j])[0]);
  const f = at(i);
  if (!f) return null;
  if (at(i - 1) === f) return h('span', { class: 'fl' });
  let len = 1;
  while (at(i + len) === f) len += 1;
  return h('span', { class: 'fl' }, h('b', { style: { width: `calc(${len * 100}% + ${(len - 1) * gap}px)` } }, FREE_SHORT[f.label] || f.label));
}

/**
 * opts: {
 *   items, view, cursor (Date), selected (Date),
 *   onChange({view, cursor, selected}) – neue Ansicht/Datum (App lädt ggf. neu und zeichnet),
 *   dayDetail(date, items) – Inhalt unter dem Kalender für den gewählten Tag,
 *   legend: [{color, label}],
 *   freeDays: Ferien, Feiertage und freie Tage
 * }
 */
export function calendarView(opts) {
  const { items, view, cursor, selected, onChange, dayDetail, legend } = opts;
  const free = freeFinder(opts.freeDays);
  const byDay = new Map();
  items.forEach((it) => {
    const k = dayKey(new Date(it.start));
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(it);
  });
  byDay.forEach((list) => list.sort((a, b) => new Date(a.start) - new Date(b.start)));
  const today = new Date();
  const go = (patch) => onChange({ view, cursor, selected, ...patch });
  const pick = (d) => go({ selected: startOfDay(d), cursor: startOfDay(d) });
  const step = (dir) => { slideIn = dir; const c = shift(view, cursor, dir); go({ cursor: c, selected: view === 'tag' ? c : selected }); };

  const head = h('div', { class: 'cal-head' },
    h('button', { class: 'small', type: 'button', 'aria-label': 'Zurück', onclick: () => step(-1) }, '‹'),
    h('strong', { class: 'cal-title' }, titleOf(view, cursor)),
    h('button', { class: 'small', type: 'button', 'aria-label': 'Weiter', onclick: () => step(1) }, '›'),
    h('button', { class: 'small ghost', type: 'button', onclick: () => go({ cursor: startOfDay(today), selected: startOfDay(today) }) }, 'Heute'));

  const switcher = h('div', { class: 'segmented cal-views', role: 'group', 'aria-label': 'Ansicht' },
    VIEWS.map((v) => h('button', {
      type: 'button', 'aria-pressed': String(v.id === view),
      onclick: () => go({ view: v.id, cursor: selected || cursor }),
    }, v.label)));

  let body;
  if (view === 'monat') body = monthGrid(cursor, byDay, selected, today, pick, free);
  else if (view === 'jahr') body = yearGrid(cursor, byDay, today, (d) => go({ view: 'monat', cursor: d, selected: d }), free);
  else body = timeGrid(view === 'tag' ? [startOfDay(cursor)] : Array.from({ length: 7 }, (_, i) => addDays(mondayOf(cursor), i)), byDay, selected, today, pick, free);

  const pane = h('div', { class: `cal-pane${slideIn ? (slideIn > 0 ? ' in-next' : ' in-prev') : ''}` }, body);
  slideIn = 0;
  const swipeArea = h('div', { class: 'cal-swipe' }, pane);
  addSwipe(swipeArea, pane, step);

  const showDetail = view !== 'jahr' && selected;
  return h('div', { class: 'cal' },
    head, switcher,
    legend ? h('div', { class: 'cal-legend' }, legend.map((l) => h('span', null, h('i', { class: `dot ${l.color}` }), l.label))) : null,
    swipeArea,
    showDetail ? h('section', { class: 'cal-detail' },
      h('h2', { class: 'cal-detail-head' },
        h('span', { class: 'big' }, String(selected.getDate())),
        h('span', null, `${selected.toLocaleDateString('de-DE', { weekday: 'long' })}, ${MONTHS[selected.getMonth()]}`)),
      free(selected).length ? h('p', { class: 'row' }, free(selected).map((f) => h('span', { class: `pill fk ${f.kind}` }, f.label))) : null,
      dayDetail(selected, byDay.get(dayKey(selected)) || [])) : null);
}

// Wischen: nach links = weiter, nach rechts = zurück. Hoch und runter scrollt wie gewohnt.
let slideIn = 0;
function addSwipe(area, pane, step) {
  let x0 = 0; let y0 = 0; let t0 = 0; let dx = 0;
  let mode = null; // null | 'start' | 'quer'
  let swiped = false;
  const back = () => { mode = null; pane.classList.remove('drag'); pane.style.transform = ''; pane.style.opacity = ''; };
  area.addEventListener('touchstart', (e) => {
    swiped = false;
    if (e.touches.length !== 1) { back(); return; }
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); dx = 0;
    // Ganz am Bildschirmrand wischt das Handy selbst zurück
    mode = x0 < 18 || x0 > window.innerWidth - 18 ? null : 'start';
  }, { passive: true });
  area.addEventListener('touchmove', (e) => {
    if (!mode) return;
    if (e.touches.length !== 1) { back(); return; }
    dx = e.touches[0].clientX - x0;
    const dy = e.touches[0].clientY - y0;
    if (mode === 'start') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.3) { mode = null; return; }
      mode = 'quer'; swiped = true; pane.classList.add('drag');
    }
    pane.style.transform = `translateX(${dx}px)`;
  }, { passive: true });
  area.addEventListener('touchend', () => {
    if (mode !== 'quer') { mode = null; return; }
    const far = Math.abs(dx) > area.clientWidth * 0.22;
    const quick = Math.abs(dx) > 35 && Date.now() - t0 < 300;
    const dir = dx < 0 ? 1 : -1;
    back();
    if (!far && !quick) return;
    // Bis die neuen Termine da sind, ist der alte Ausschnitt ausgeblendet
    pane.style.transform = `translateX(${-dir * 40}%)`; pane.style.opacity = '0';
    setTimeout(back, 4000);
    step(dir);
  });
  area.addEventListener('touchcancel', back);
  // Nach dem Wischen keinen Tag antippen
  area.addEventListener('click', (e) => { if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); } }, true);
}

function bars(list, max) {
  const sorted = [...list].sort((a, b) => COLOR_ORDER[a.color] - COLOR_ORDER[b.color] || new Date(a.start) - new Date(b.start));
  return [sorted.slice(0, max).map((it) => h('i', { class: `bar ${it.color}` })),
    sorted.length > max ? h('span', { class: 'more' }, `+${sorted.length - max}`) : null];
}

function monthGrid(cursor, byDay, selected, today, pick, free) {
  const c = new Date(cursor);
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const start = mondayOf(first);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  return h('div', { class: 'cal-month' },
    WD.map((d, i) => h('div', { class: i === 6 ? 'wd sun' : 'wd' }, d)),
    days.map((d, i) => {
      const list = byDay.get(dayKey(d)) || [];
      const fd = free(d);
      const cls = ['day', fd.length ? `fk ${fd[0].kind}` : '', d.getMonth() !== c.getMonth() ? 'other' : '', sameDay(d, today) ? 'today' : '',
        selected && sameDay(d, selected) ? 'sel' : '', isWe(d) ? 'we' : '', (d.getDay() === 0) ? 'sun' : ''].filter(Boolean).join(' ');
      return h('button', {
        type: 'button', class: cls, onclick: () => pick(d),
        'aria-label': `${d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}: ${list.length ? `${list.length} Termin(e)` : 'keine Termine'}${fd.length ? `, ${fd.map((f) => f.label).join(', ')}` : ''}`,
      }, h('span', { class: 'num' }, String(d.getDate())), freeLabel(days, i, free, 4, true), h('span', { class: 'bars' }, bars(list, 3)));
    }));
}

function yearGrid(cursor, byDay, today, openMonth, free) {
  const y = new Date(cursor).getFullYear();
  return h('div', { class: 'cal-year' }, Array.from({ length: 12 }, (_, m) => {
    const first = new Date(y, m, 1);
    const start = mondayOf(first);
    return h('button', { type: 'button', class: 'mini', onclick: () => openMonth(first), 'aria-label': `${MONTHS[m]} ${y} öffnen` },
      h('strong', null, MONTHS[m]),
      h('span', { class: 'mini-grid' }, Array.from({ length: 42 }, (_, i) => {
        const d = addDays(start, i);
        if (d.getMonth() !== m) return h('i', { class: 'md empty' });
        const list = byDay.get(dayKey(d)) || [];
        const best = list.length ? [...list].sort((a, b) => COLOR_ORDER[a.color] - COLOR_ORDER[b.color])[0].color : '';
        const fd = free(d)[0];
        return h('i', { class: `md ${best || `${fd ? `fk ${fd.kind}` : ''}${isWe(d) ? ' we' : ''}`}${sameDay(d, today) ? ' today' : ''}` }, String(d.getDate()));
      })));
  }));
}

// Zeitraster für Tag und Woche (Stunden links, Einträge als farbige Blöcke)
function timeGrid(days, byDay, selected, today, pick, free) {
  const all = days.flatMap((d) => byDay.get(dayKey(d)) || []);
  let from = 8; let to = 19;
  all.forEach((it) => {
    const s = new Date(it.start); const e = new Date(it.end);
    from = Math.min(from, s.getHours());
    to = Math.max(to, e.getHours() + (e.getMinutes() ? 1 : 0));
  });
  const HOUR = 44; // Pixel je Stunde
  const height = (to - from) * HOUR;
  const single = days.length === 1;
  return h('div', { class: single ? 'cal-time single' : 'cal-time' },
    h('div', { class: 'tg-head' }, h('span'), days.map((d, i) => h('button', {
      type: 'button', class: ['tg-day', free(d).length ? `fk ${free(d)[0].kind}` : '', isWe(d) ? 'we' : '', sameDay(d, today) ? 'today' : '', selected && sameDay(d, selected) ? 'sel' : ''].filter(Boolean).join(' '),
      onclick: () => pick(d),
    }, h('span', null, WD[(d.getDay() + 6) % 7]), h('strong', null, String(d.getDate())), freeLabel(days, i, free, 0, false)))),
    h('div', { class: 'tg-body', style: { height: `${height}px` } },
      h('div', { class: 'tg-hours' }, Array.from({ length: to - from }, (_, i) => h('span', { style: { top: `${i * HOUR}px` } }, `${from + i}:00`))),
      days.map((d) => {
        const list = byDay.get(dayKey(d)) || [];
        return h('div', { class: isWe(d) && !free(d).length ? 'tg-col we' : 'tg-col', onclick: (e) => { if (e.target === e.currentTarget) pick(d); } },
          Array.from({ length: to - from }, (_, i) => h('i', { class: 'tg-line', style: { top: `${i * HOUR}px` } })),
          layout(list).map(({ it, col, cols }) => {
            const s = new Date(it.start); const e = new Date(it.end);
            const top = ((s.getHours() - from) + s.getMinutes() / 60) * HOUR;
            const hgt = Math.max(((e - s) / 3600e3) * HOUR - 2, 18);
            return h('button', {
              type: 'button', class: `tg-ev ${it.color}`,
              style: { top: `${top}px`, height: `${hgt}px`, left: `${(col / cols) * 100}%`, width: `${100 / cols}%` },
              onclick: () => pick(d),
              'aria-label': `${hm(s)}–${hm(e)} ${it.title}`,
            }, h('span', { class: 't' }, hm(s)), single || cols === 1 ? h('span', { class: 'n' }, it.title) : null);
          }));
      })));
}

// Überlappende Termine nebeneinander legen
function layout(list) {
  const sorted = [...list].sort((a, b) => new Date(a.start) - new Date(b.start));
  const out = []; let group = []; let groupEnd = 0;
  const flush = () => {
    const colsEnd = [];
    group.forEach((g) => {
      const s = new Date(g.it.start).getTime();
      let c = colsEnd.findIndex((end) => end <= s);
      if (c < 0) { c = colsEnd.length; colsEnd.push(0); }
      colsEnd[c] = new Date(g.it.end).getTime();
      g.col = c;
    });
    group.forEach((g) => { g.cols = colsEnd.length; out.push(g); });
    group = [];
  };
  sorted.forEach((it) => {
    const s = new Date(it.start).getTime();
    if (group.length && s >= groupEnd) flush();
    group.push({ it });
    groupEnd = Math.max(groupEnd, new Date(it.end).getTime());
  });
  if (group.length) flush();
  return out;
}

// Liste der Termine eines Tages im Stil „Uhrzeit | Farbstrich | Titel“
export function dayList(items, render) {
  if (!items.length) return [h('p', { class: 'muted' }, 'An diesem Tag sind keine Termine.')];
  return items.map((it) => h('div', { class: 'cal-item' },
    h('div', { class: 'cal-item-time' }, hm(new Date(it.start))),
    h('i', { class: `cal-item-bar ${it.color}` }),
    h('div', { class: 'cal-item-body' }, render(it))));
}

// Gewählte Ansicht merken (je App)
export function savedView(key, fallback = 'monat') {
  const v = localStorage.getItem(key);
  return VIEWS.some((x) => x.id === v) ? v : fallback;
}
export function saveView(key, v) { localStorage.setItem(key, v); }
