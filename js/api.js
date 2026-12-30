// Verbindung zur Datenbank: ausschließlich über die freigegebenen RPC-Funktionen
const { supabaseUrl, supabaseKey } = window.SCHLOSSHOF_CONFIG;

const MESSAGES = {
  NICHT_ANGEMELDET: 'Bitte melde dich neu an.',
  CODE_FALSCH: 'Name oder Code stimmt nicht. Bitte prüfe die Eingabe.',
  ZU_VIELE_VERSUCHE: 'Zu viele Versuche. Bitte warte 15 Minuten.',
  AUSGEBUCHT: 'Diese Stunde ist leider schon ausgebucht.',
  SCHON_GEBUCHT: 'Diese Person ist für diese Stunde schon angemeldet.',
  BUCHUNGSSCHLUSS: 'Für diesen Termin ist die Buchung schon geschlossen.',
  KARTE_NICHT_GEFUNDEN: 'Diese Karte gibt es nicht (mehr).',
  KARTE_FALSCHER_TYP: 'Diese Karte gilt nicht für diese Stundenart.',
  KARTE_ABSAGE_ZU_SPAET: 'Absagen ist für diese Stunde nicht mehr möglich – sie zählt als verbraucht.',
  NICHT_MEHR_AENDERBAR: 'Das lässt sich nicht mehr ändern (der Termin ist zu nah oder schon vergeben).',
  KARTE_SCHON_BENUTZT: 'Mit dieser Karte sind schon Termine gebucht – bitte zuerst die Termine absagen.',
  SERIE_UNGUELTIG: 'Bitte die Angaben prüfen. Das Ende muss nach dem Anfang liegen und darf höchstens 13 Monate voraus sein.',
  KARTE_NICHT_BESTAETIGT: 'Kim hat diese Karte noch nicht bestätigt. Danach kannst du Termine buchen.',
  KARTE_TERMINE_ANZAHL: 'Bitte genau so viele Termine wählen, wie die Karte Stunden hat.',
  KARTE_KEIN_GUTHABEN: 'Auf dieser Karte ist keine Stunde mehr frei.',
  ZU_VIELE_OFFENE_KARTEN: 'Es sind schon mehrere Karten noch nicht bezahlt. Bitte zuerst mit Kim klären.',
  TERMIN_NICHT_GEFUNDEN: 'Diesen Termin gibt es nicht mehr.',
  TERMIN_VORBEI: 'Dieser Termin hat schon begonnen.',
  TERMIN_HAT_VERLAUF: 'Bei diesem Termin ist schon Anwesenheit oder eine Einlösung eingetragen. Damit die Karten stimmen, kann er nicht gelöscht werden – du kannst ihn aber absagen.',
  REITSCHUELER_NICHT_GEFUNDEN: 'Person nicht gefunden.',
  BUCHUNG_NICHT_GEFUNDEN: 'Diese Buchung gibt es nicht mehr.',
  WUNSCH_SCHON_OFFEN: 'Du hast schon einen offenen Terminwunsch.',
  OPTIONEN_1_BIS_3: 'Bitte 1 bis 3 Termine angeben.',
  OPTION_IN_VERGANGENHEIT: 'Ein Termin liegt in der Vergangenheit.',
  OPTION_UNGUELTIG: 'Dieser Termin war nicht vorgeschlagen.',
  ANDERE_SEITE_IST_DRAN: 'Die andere Seite ist gerade mit Antworten dran.',
  WUNSCH_NICHT_OFFEN: 'Dieser Wunsch ist bereits abgeschlossen.',
  WUNSCH_NICHT_GEFUNDEN: 'Wunsch nicht gefunden.',
  STUNDENTYP_NICHT_GEFUNDEN: 'Stundentyp nicht gefunden.',
  RABATT_UNGUELTIG: 'Dieser Rabatt-Wert ist nicht erlaubt.',
  GOODIE_FEHLT: 'Bitte das Goodie eintragen.',
  BELOHNUNG_UNGUELTIG: 'Bitte eine Belohnung wählen.',
  FRAGE_NICHT_OFFEN: 'Diese Frage ist schon erledigt.',
  KEINE_STORNO_ANFRAGE: 'Diese Storno-Anfrage gibt es nicht mehr.',
  NICHTS_EINZULOESEN: 'Hier gibt es nichts (mehr) einzulösen.',
  PUSH_NICHT_UNTERSTUETZT: 'Mitteilungen gehen mit diesem Browser leider nicht. Bitte nimm Chrome, Firefox oder Safari.',
  STORNO_ABGELEHNT: 'Kim hat die Stornierung abgelehnt. Bitte antworte Kim unter „Gebucht“.',
  STORNO_ENTSCHIEDEN: 'Darüber ist schon entschieden. Bitte lade die Seite neu.',
  ZU_VIELE_NACHRICHTEN: 'Das sind zu viele Nachrichten. Bitte sprich direkt mit Kim.',
  KAPAZITAET_KLEINER_ALS_BUCHUNGEN: 'Es sind schon mehr Personen angemeldet als Plätze.',
  ENDE_VOR_BEGINN: 'Das Ende liegt vor dem Beginn.',
  CODE_ZU_KURZ: 'Der neue Code braucht mindestens 8 Zeichen.',
  WERT_UNGUELTIG: 'Ungültiger Wert.',
  OFFLINE: 'Keine Internetverbindung. Bitte später noch einmal versuchen.',
  NICHT_FREIGEGEBEN: 'Dein Zugang ist noch nicht freigeschaltet. Kim meldet sich.',
  ZU_VIELE_ANMELDUNGEN: 'Gerade sind sehr viele Anmeldungen offen. Bitte später noch einmal versuchen oder Kim direkt fragen.',
  NAME_UNGUELTIG: 'Bitte einen Nachnamen eingeben (2 bis 60 Zeichen).',
  VORNAME_UNGUELTIG: 'Bitte für jede Person einen Vornamen eingeben (höchstens 40 Zeichen).',
  KINDER_UNGUELTIG: 'Bitte für jede Person Vorname und Geburtsjahr (vierstellig) eingeben.',
  UNGUELTIG: 'Ungültige Eingabe.',
  NOCH_NICHT_FREI: 'Dieser Termin ist gerade noch für die Stammkunden reserviert. Bitte versuche es in ein paar Tagen noch einmal.',
  PREIS_GEAENDERT: 'Der Preis hat sich gerade geändert. Es wurde nichts gebucht – bitte öffne die Buchung noch einmal.',
  BETRAG_UNGUELTIG: 'Bitte einen Betrag eintragen, der nicht höher ist als der offene Rest.',
  SCHON_BEZAHLT: 'Das ist schon bezahlt.',
  FERIEN_UNGUELTIG: 'Bitte Name, ersten und letzten Tag prüfen (höchstens 4 Monate am Stück).',
  ZAHLUNGSART_FEHLT: 'Bitte Bar oder PayPal antippen.',
  DATUM_UNGUELTIG: 'Bitte das Datum prüfen. Es darf nicht in der Zukunft liegen.',
  NICHTS_GEWAEHLT: 'Bitte antippen, was bezahlt wurde.',
  UNTERLAGE_NICHT_GEFUNDEN: 'Diese Unterlage gibt es nicht mehr.',
  FOTO_UNGUELTIG: 'Dieses Foto konnte nicht gespeichert werden. Bitte mach ein neues.',
  ZU_VIELE_FOTOS: 'Mehr als 6 Fotos je Unterschrift gehen nicht.',
  PAYPAL_NOCH_ZU: 'Bezahlen mit PayPal ist noch nicht freigeschaltet. Bitte bezahl bei Kim.',
  PAYPAL_UNGUELTIG: 'Bitte nur deinen PayPal.Me-Namen oder den Link paypal.me/DeinName eintragen.',
  SCHON_GEMELDET: 'Diese Zahlung hast du schon gemeldet. Kim schaut nach.',
  BETRAG_GEAENDERT: 'Der Betrag hat sich gerade geändert. Bitte schließe das Fenster und lade die Seite neu.',
  PERSON_SCHON_DA: 'Diese Person ist schon in deinem Konto.',
  ZU_VIELE_PERSONEN: 'Mehr Personen gehen in einem Konto nicht. Bitte sag Kim Bescheid.',
  GUTSCHEIN_UNGUELTIG: 'Dieser Gutschein-Link gilt nicht mehr.',
  GUTSCHEIN_UNBEZAHLT: 'Der Gutschein ist noch nicht bezahlt. Bitte trag zuerst die Bezahlung ein.',
  GUTSCHEIN_REST: 'So viel ist auf dem Gutschein nicht mehr drauf.',
  GUTSCHEIN_BETRAG: 'Bitte trag einen Betrag von 5 bis 500 Euro ein.',
  GUTSCHEIN_AUSWAHL: 'Dieses Geschenk gibt es gerade nicht mehr. Bitte lade die Seite neu.',
  GUTSCHEIN_ZU_VIELE: 'Hier sind schon mehrere Gutscheine noch nicht bezahlt. Bitte melde dich bei Kim.',
  GEBER_FEHLT: 'Bitte trag deinen Namen ein (2 bis 40 Zeichen).',
  AKTION_UNGUELTIG: 'Das hat nicht geklappt. Bitte lade die Seite neu.',
};

export class ApiError extends Error {
  constructor(code) {
    super(MESSAGES[code] || 'Etwas ist schiefgelaufen. Bitte versuche es noch einmal.');
    this.code = code;
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function rpc(name, params = {}, options = {}) {
  let res;
  try {
    res = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      cache: 'no-store',
      ...options,
    });
  } catch {
    throw new ApiError('OFFLINE');
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const code = data && data.message ? String(data.message) : 'UNBEKANNT';
    if (code === 'NICHT_ANGEMELDET') onUnauthorized();
    throw new ApiError(code);
  }
  if (data && typeof data === 'object' && data.error) throw new ApiError(data.error);
  return data;
}

// Sitzungen (Token) im Gerät merken
const KEY = (role) => `schlosshof.${role}.session`;
export const session = {
  get(role) { try { return JSON.parse(localStorage.getItem(KEY(role))); } catch { return null; } },
  set(role, value) { localStorage.setItem(KEY(role), JSON.stringify(value)); },
  clear(role) { localStorage.removeItem(KEY(role)); },
};
