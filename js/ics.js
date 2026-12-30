// Reitstunden in den Handy-Kalender: Die Kalenderdatei entsteht direkt auf dem Gerät, nichts wird verschickt.
const stamp = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
const esc = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
// Zeilen dürfen höchstens 75 Bytes lang sein
function fold(line) {
  const out = []; let cur = ''; let n = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (n + b > 73) { out.push(cur); cur = ' '; n = 1; }
    cur += ch; n += b;
  }
  return [...out, cur].join('\r\n');
}

// events: [{ id, start, end, title }]
export function calendarText(events) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Schlosshof Reitstunden//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...events.flatMap((e) => ['BEGIN:VEVENT', `UID:${e.id}@schlosshof-reitstunden`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`,
      `SUMMARY:${esc(e.title)}`, 'LOCATION:Pferdepension Schlosshof\\, Holzgerlingen',
      // Erinnerung eine Stunde vorher
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)} in einer Stunde`, 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT']),
    'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}

export function saveToCalendar(events) {
  const url = URL.createObjectURL(new Blob([calendarText(events)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'reitstunden.ics';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
