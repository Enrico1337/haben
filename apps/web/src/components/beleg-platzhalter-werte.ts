import {
  ANGEBOT_PLATZHALTER,
  anredeVon,
  BELEG_PLATZHALTER,
  type BelegPlatzhalter,
  gruppierteIban,
  pickPlaceholders,
  RECHNUNG_PLATZHALTER,
  RECURRING_PLACEHOLDERS,
} from "@haben/core";
import { invoiceKindTitle, texts } from "@haben/dokumente/i18n";
import { type PlaceholderGroup, placeholderGroups, placeholderKeys } from "../lib/placeholders.ts";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/** Alle Namen, die die Ersetzung im Beleg kennt: Was nur das Angebot hat, setzt sie in der Rechnung leer ein und umgekehrt */
export const BELEG_NAMEN = Object.keys(BELEG_PLATZHALTER);

/** Die Platzhalter des Zeitraums als eine Gruppe; ihr Name sagt in Serie und Textbausteinen, dass der Serienlauf sie einsetzt */
export const SERIE_ZEITRAUM: PlaceholderGroup = { ...placeholderGroups(RECURRING_PLACEHOLDERS)[0]!, label: "Wiederkehrende Rechnung" };

/**
 * Kopf- und Fußtext der Serie: die Platzhalter der Rechnung, die beim Festschreiben gelten, und die des Zeitraums, die der
 * Serienlauf einsetzt. Ohne Werte, die stehen erst am Termin fest.
 */
export const SERIE_PLATZHALTER = [...placeholderGroups(RECHNUNG_PLATZHALTER), SERIE_ZEITRAUM];

/** Was die Ersetzung in der Serie kennt: {gueltig} setzt die Rechnung leer ein, statt es stehen zu lassen */
export const SERIE_NAMEN = [...BELEG_NAMEN, ...placeholderKeys([SERIE_ZEITRAUM])];

/** Auftragsbestätigung: {faellig} und {gueltig} setzt das Festschreiben leer ein (bestaetigungMitPlatzhaltern), angeboten wird der Rest */
export const BESTAETIGUNG_PLATZHALTER = placeholderGroups({
  ...pickPlaceholders(
    BELEG_PLATZHALTER,
    (Object.keys(BELEG_PLATZHALTER) as BelegPlatzhalter[]).filter((key) => key !== "faellig" && key !== "gueltig"),
  ),
  // Was der Katalog für Rechnung und Angebot beschreibt, setzt hier die Bestätigung ein
  art: { ...BELEG_PLATZHALTER.art, description: "Auftragsbestätigung" },
  datum: { ...BELEG_PLATZHALTER.datum, label: "Datum der Bestätigung" },
});

/** Eine halb getippte Währung wie „US“ wirft in Intl.NumberFormat: Dann bleibt der Betrag ohne Wert, statt den Editor abstürzen zu lassen */
function belegTexte(sprache: InvoiceEditorModel["language"], waehrung: string) {
  try {
    return { t: texts(sprache, waehrung), mitBetrag: true };
  } catch {
    return { t: texts(sprache), mitBetrag: false };
  }
}

/**
 * Platzhalter für Kopf- und Fußtext mit ihren Werten im Editor, so wie Vorschau und Festschreiben sie setzen
 * (rechnungsWerte und angebotsWerte in server/modules/rechnungen/beleg-platzhalter.ts): in der Sprache und Währung des
 * Belegs. Was der Editor nicht kennt, etwa die BIC oder die IBAN ohne gewähltes Zahlungskonto, bleibt ohne Wert; das Menü
 * zeigt dann nur den Namen.
 */
export function belegPlatzhalter(editor: InvoiceEditorModel, firma: string | null): PlaceholderGroup[] {
  const { quote, serviceFrom: von, serviceTo: bis } = editor;
  const { t, mitBetrag } = belegTexte(editor.language, editor.currencyCode);
  const datum = (iso: string) => (iso ? t.date(iso) : "");
  const person = editor.contactPersons.find((p) => p.id === editor.contactPersonId);
  const konto = editor.bankverbindungen.find((b) => b.id === editor.bankverbindungId);
  const factoring = editor.kind === "rechnung" && editor.paymentMethod === "ueberweisung" ? editor.factoring : null;
  const iban = factoring ? factoring.iban : konto?.iban;
  const values: Record<string, string | undefined> = {
    art: editor.kind === "angebot" ? t.titles.angebot : invoiceKindTitle(t, { kind: editor.kind, variant: editor.variant }),
    nummer: editor.nextNumber,
    datum: datum(editor.issueDate),
    betrag: mitBetrag ? t.money(editor.previewGross) : undefined,
    faellig: datum(editor.dueDate),
    gueltig: datum(editor.validUntil),
    leistungszeitraum: von && bis && von !== bis ? `${datum(von)} – ${datum(bis)}` : datum(von || bis),
    kunde: editor.contact?.name ?? "",
    ansprechpartner: person?.name ?? "",
    anrede: anredeVon(person),
    firma: firma ?? undefined,
    iban: iban ? gruppierteIban(iban) : undefined,
  };
  return placeholderGroups(quote ? ANGEBOT_PLATZHALTER : RECHNUNG_PLATZHALTER, values);
}
