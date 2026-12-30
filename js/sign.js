// Kunden-App: Unterlagen lesen und mit dem Finger unterschreiben
import { rpc } from './api.js';
import { h, clear, toast, openDialog, field } from './ui.js';

function signPad() {
  const canvas = h('canvas', { class: 'sign-pad', 'aria-label': 'Hier mit dem Finger unterschreiben' });
  let g = null; let length = 0; let at = null;
  // Erst beim Zeichnen vorbereiten: vorher ist die Breite im Fenster noch nicht bekannt
  const prepare = () => {
    if (g) return;
    const k = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * k); canvas.height = Math.round(canvas.clientHeight * k);
    g = canvas.getContext('2d'); g.scale(k, k);
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    g.strokeStyle = '#1b2a4a'; g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round';
  };
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); prepare(); at = pos(e); try { canvas.setPointerCapture(e.pointerId); } catch { /* egal */ } });
  canvas.addEventListener('pointermove', (e) => {
    if (!at) return;
    const p = pos(e);
    g.beginPath(); g.moveTo(at.x, at.y); g.lineTo(p.x, p.y); g.stroke();
    length += Math.hypot(p.x - at.x, p.y - at.y); at = p;
  });
  const end = () => { at = null; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  return {
    node: h('div', { class: 'stack', style: { gap: '6px' } }, h('strong', null, 'Unterschrift'), canvas,
      h('button', { class: 'small ghost', type: 'button', onclick: () => { g = null; length = 0; clear(canvas); canvas.width = canvas.clientWidth; } }, 'Noch einmal neu')),
    data: () => {
      if (length < 60) throw new Error('Bitte unterschreibe mit dem Finger im weißen Feld.');
      return canvas.toDataURL('image/png').split(',')[1];
    },
  };
}

// doc: { type, name }, people: [{ id, first_name, age }], für die noch unterschrieben werden muss
export async function signDialog({ token, doc, people, onDone }) {
  let text;
  try { text = await rpc('family_doc_text', { p_token: token, p_type: doc.type }); } catch (e) { toast(e.message); return; }
  const boxes = people.map((r) => ({ r, box: h('input', { type: 'checkbox', checked: true }) }));
  const agree = h('input', { type: 'checkbox' });
  const parent = h('input', { type: 'checkbox' });
  const name = h('input', { maxlength: 80, autocomplete: 'name' });
  const pad = signPad();
  const picked = () => boxes.filter((x) => x.box.checked).map((x) => x.r);
  const minor = (r) => r.age == null || r.age < 18;
  const parentRow = h('label', { class: 'check' }, parent, 'Ich bin erziehungsberechtigt und unterschreibe für mein Kind');
  const sync = () => { parentRow.hidden = !picked().some(minor); };
  boxes.forEach((x) => x.box.addEventListener('change', sync)); sync();
  let done = 0;
  await openDialog({
    title: text.name,
    body: h('div', { class: 'form-grid' },
      h('p', { class: 'small' }, `Fassung: ${text.version}. Bitte lies den Text in Ruhe durch.`),
      h('div', { class: 'doc-text', tabindex: '0' }, text.body),
      h('fieldset', null, h('legend', null, 'Für wen?'), boxes.map((x) => h('label', { class: 'check' }, x.box, x.r.first_name))),
      h('label', { class: 'check' }, agree, 'Ich habe den Text gelesen und bin einverstanden'), parentRow,
      field('Dein Vor- und Nachname', name, 'Der Name der Person, die unterschreibt.'), pad.node),
    actions: [{ label: 'Abbrechen', class: 'ghost' }, { label: 'Unterschreiben', class: 'primary', onClick: async () => {
      const who = picked();
      if (!who.length) throw new Error('Bitte mindestens eine Person antippen.');
      if (!agree.checked) throw new Error('Bitte bestätige, dass du den Text gelesen hast.');
      if (who.some(minor) && !parent.checked) throw new Error('Bei Kindern müssen die Eltern unterschreiben. Bitte bestätige das.');
      if (!/\S\s+\S/.test(name.value.trim())) throw new Error('Bitte Vor- und Nachnamen eintragen.');
      const image = pad.data();
      for (const r of who) {
        if (r.signed) continue; // nach einem Fehler mittendrin nicht doppelt
        await rpc('family_sign_doc', { p_token: token, p_type: doc.type, p_rider: r.id, p_version: text.version, p_name: name.value, p_image: image });
        r.signed = true; done += 1;
      }
    } }],
  });
  if (done) { toast('Danke, unterschrieben.'); onDone(); }
}
