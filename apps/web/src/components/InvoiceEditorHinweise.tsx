import { istKleinbetragsrechnung, leistungsdatum, TAX_TREATMENTS, type TaxTreatment } from "@haben/core";
import { formatDate } from "../lib/format.ts";
import { NewTabLink } from "./NewTabLink.tsx";

/** Hinweise im Rechnungseditor (#1253): Klartext zuerst, Paragraf daneben; nur Anzeige, sie ändern nichts an Buchung oder Steuer */

/** Tooltip am Knopf „Festschreiben“; für Tastatur und Handy beschreibt ihn der Banner unten (`FINALIZE_HINT_ID`) mit derselben Folge */
export const FINALIZE_HINT = "Danach nicht mehr änderbar, Haben vergibt die Nummer";

/**
 * Erster Satz der Rückfrage beim Festschreiben einer Rechnung. Sagt nichts über Buchung: Nicht jede Rechnung bucht dabei, eine
 * Anzahlungsanforderung bei GmbH und UG etwa nicht (`advanceInvoicePosting` in `advance-invoice.ts`); Nummer, PDF und XML entstehen immer
 * (docs/rechnungen.md, „Was beim Festschreiben passiert“).
 */
export const FINALIZE_DIALOG_TEXT = "Haben vergibt die Nummer und erzeugt PDF und XML.";

/** Entscheidungshilfe zum E-Rechnungsformat, siehe docs/rechnungen.md, „Format wählen“ */
export const FORMAT_HINT =
  "ZUGFeRD passt für die meisten Kunden. XRechnung nur, wenn der Kunde sie verlangt, etwa Behörden mit Leitweg-ID; CII und UBL sind zwei Schreibweisen davon, im Zweifel CII.";

export const FINALIZE_HINT_ID = "invoice-finalize-hint";

/**
 * Was vor dem Festschreiben fehlt, in einem Satz: „Firmendaten:“ einmal vor allem, was dort fehlt, die übrigen Punkte mit
 * Semikolon dahinter, damit sie nicht wie ein Teil der Firmendaten aussehen (#2108)
 */
export function vorFestschreibenText(firmendaten: readonly string[], weitere: readonly string[]): string {
  const teile = [...(firmendaten.length > 0 ? [`Firmendaten: ${firmendaten.join(", ")}`] : []), ...weitere];
  return `Vor dem Festschreiben: ${teile.join("; ")}.`;
}

export type ServiceHintState = "angebot" | "teilleistung" | "normal" | "rechnung";

/**
 * Welcher Hinweis zu „Leistung von“ und „Leistung bis“ passt: Im Angebot erscheint ohne Angabe keine Zeile (`packages/dokumente/src/quote.ts`); bei einer Abschlagsrechnung mit erbrachter
 * Teilleistung ist das Feld Pflicht (`finalizeIssues` in `invoice-finalize.ts`); an einer normalen Rechnung (kein Abschlag, EUR, deutsche Steuer geschuldet: `vatPayable`) löst ein eingetragener
 * Tag das Vorauszahlungsverfahren aus, leer nicht (`advanceProcedure` in `advance-procedure.ts`); sonst, auch bei Schlussrechnung, Storno und Korrektur,
 * gilt leer das Rechnungsdatum wie in PDF und XML (`servicePeriod`, `leistungsdatum`). Dauerbelege haben ihr eigenes Formular (`RecurringForm`).
 */
export function serviceHintState(editor: {
  kind: string;
  variant: string | null;
  advanceType: string;
  currency: string;
  taxTreatment: string;
}): ServiceHintState {
  if (editor.kind === "angebot") return "angebot";
  if (editor.kind !== "rechnung") return "rechnung";
  if (editor.variant === "abschlag" && editor.advanceType === "teilleistung") return "teilleistung";
  const vatPayable = editor.taxTreatment in TAX_TREATMENTS && TAX_TREATMENTS[editor.taxTreatment as TaxTreatment].vatPayable;
  return editor.variant === null && editor.currency === "EUR" && vatPayable ? "normal" : "rechnung";
}

const ANGEBOT = "Leer: steht nicht im Angebot.";
const TEILLEISTUNG = { von: "Tag der erbrachten Teilleistung, Pflicht.", bis: "Nur bei einem Zeitraum: sein letzter Tag, er zählt dann als Leistungstag." };
const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;
const tag = (value: string) => (ISO_TAG.test(value) ? value : null);

/** Was der Hinweis zum Leistungszeitraum liest: ISO-Tage, leer oder ungültig als "" */
export type ServiceDates = { issueDate: string; serviceFrom: string; serviceTo: string };

/**
 * Text je Feld (#355): statt der Regel das Datum, das gerade gilt, eine Zeile unter den Feldern. Leer gilt das Rechnungsdatum
 * (`leistungsdatum`); an einer normalen Rechnung macht erst ein eingetragener Tag eine frühere Zahlung zur Vorauszahlung, bei
 * einem Zeitraum zählt sein Ende (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG, `advanceProcedure`). Kleinunternehmer sehen den Satz
 * zur Vorauszahlung nicht (Behandlung „kleinunternehmer“ ist nicht `vatPayable`). Nur bei erbrachter Teilleistung unterscheiden
 * sich die Felder, dort ist allein „Leistung von“ Pflicht
 */
export function serviceHintText(state: ServiceHintState, dates: ServiceDates): { von: string; bis: string } {
  if (state === "angebot") return { von: ANGEBOT, bis: ANGEBOT };
  if (state === "teilleistung") return TEILLEISTUNG;
  const von = tag(dates.serviceFrom);
  const bis = tag(dates.serviceTo);
  const beleg = tag(dates.issueDate);
  const normal = state === "normal";
  const teile =
    !von && !bis
      ? [`Leer gilt das Rechnungsdatum${beleg ? ` (${formatDate(beleg)})` : ""}.`, normal && "Erst mit Leistungstag erkennt Haben eine Vorauszahlung."]
      : [
          von && bis && von !== bis ? `Leistungszeitraum ${formatDate(von)} bis ${formatDate(bis)}.` : `Leistungsdatum ${formatDate((von ?? bis) as string)}.`,
          normal &&
            `Zahlungen vor dem ${formatDate(leistungsdatum({ belegdatum: beleg ?? "", leistungVon: von, leistungBis: bis }))} gelten als Vorauszahlung.`,
        ];
  const satz = teile.filter(Boolean).join(" ");
  return { von: satz, bis: satz };
}

export const ADVANCE_DOCS = "https://haben.app/rechnungen.html#vorauszahlung-auf-normale-rechnungen";

/** Ein gemeinsamer Hinweis für beide Felder, bei erbrachter Teilleistung je Feld einer */
export const serviceHintIds = (state: ServiceHintState) =>
  state === "teilleistung"
    ? { von: "invoice-service-hint-von", bis: "invoice-service-hint-bis" }
    : { von: "invoice-service-hint", bis: "invoice-service-hint" };

/** Hinweis unter „Leistung von“ und „Leistung bis“; die Felder verweisen mit `serviceHintIds` darauf */
export function ServiceHint({ state, dates }: { state: ServiceHintState; dates: ServiceDates }) {
  const ids = serviceHintIds(state);
  const text = serviceHintText(state, dates);
  return (
    <>
      <span id={ids.von} className="field-hint" style={{ gridColumn: "1 / -1" }}>
        {state === "normal" ? <MitVorauszahlungLink text={text.von} /> : text.von}
      </span>
      {ids.bis !== ids.von && (
        <span id={ids.bis} className="field-hint" style={{ gridColumn: "1 / -1" }}>
          {text.bis}
        </span>
      )}
    </>
  );
}

/** Das Wort „Vorauszahlung“ im Satz führt in die Doku, statt eines eigenen „Mehr zur …“ dahinter */
function MitVorauszahlungLink({ text }: { text: string }) {
  const [vor, nach] = text.split("Vorauszahlung");
  if (nach === undefined) return text;
  return (
    <>
      {vor}
      <NewTabLink href={ADVANCE_DOCS}>Vorauszahlung</NewTabLink>
      {nach}
    </>
  );
}

export const FOREIGN_CURRENCY_DOCS = "https://haben.app/rechnungen.html#rechnungen-in-fremdwährung";
export const QUOTE_CURRENCY_DOCS = "https://haben.app/angebote.html#angebote-in-fremdwährung";

/** Hinweis bei einer Fremdwährung, drei kurze Sätze; Einzelheiten stehen in der Doku, `id` verbindet ihn mit Währung und Kurs */
export function ForeignCurrencyHint({ currencyCode, rateInfo, quote = false }: { currencyCode: string; rateInfo: string | null; quote?: boolean }) {
  if (quote) {
    return (
      <span id="invoice-currency-hint" className="small" style={{ gridColumn: "1 / -1" }}>
        Beträge in {currencyCode || "der Fremdwährung"}. Ein Angebot trägt keinen Kurs: Den Kurs bekommt die Rechnung daraus nach dem Monat der Leistung. Ein
        Zahlungsplan mit Abschlägen geht nur ohne deutsche Umsatzsteuer. <NewTabLink href={QUOTE_CURRENCY_DOCS}>Angebote in Fremdwährung</NewTabLink>
      </span>
    );
  }
  return (
    <span id="invoice-currency-hint" className="small" style={{ gridColumn: "1 / -1" }}>
      {rateInfo && <strong>{rateInfo}. </strong>}
      Beträge in {currencyCode || "der Fremdwährung"}, die Umsatzsteuer zusätzlich in Euro. Gebucht wird in Euro; leerer Kurs = Umsatzsteuer-Umrechnungskurs des
      Leistungsmonats, sobald veröffentlicht. Kein GiroCode, keine Mahnung; Abschläge nur ohne deutsche Steuer oder als Teilleistung.{" "}
      <NewTabLink href={FOREIGN_CURRENCY_DOCS}>Rechnungen in Fremdwährung</NewTabLink>
    </span>
  );
}

/** Hinweis am Feld „Kunde“, wenn eine Kleinbetragsrechnung ohne vollständige Anschrift auskommt (#3639) */
export const KLEINBETRAG_ANSCHRIFT_HINT = "Die Anschrift des Kunden ist nicht nötig: Bis 250 € genügt eine Kleinbetragsrechnung (§ 33 UStDV).";

/**
 * Ob am Kunden der Hinweis zur Kleinbetragsrechnung steht (#3639): Am Kontakt fehlt Straße, PLZ oder Ort, und der Beleg kommt
 * nach `istKleinbetragsrechnung` ohne sie aus (https://www.gesetze-im-internet.de/ustdv_1980/__33.html). Sonst meldet „Vor dem
 * Festschreiben“ die unvollständige Anschrift.
 */
export function kleinbetragOhneAnschrift(editor: {
  kind: string;
  variant: string | null;
  format: string;
  currency: string;
  gross: number;
  taxTreatment: TaxTreatment;
  contact: { strasse: string; plz: string; ort: string } | null;
}): boolean {
  const { contact } = editor;
  if (editor.kind === "angebot" || !contact) return false;
  const unvollstaendig = [contact.strasse, contact.plz, contact.ort].some((feld) => !feld.trim());
  return unvollstaendig && istKleinbetragsrechnung(editor);
}
