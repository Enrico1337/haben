import { sevNumber } from "./map.ts";
import type { SevContact } from "./types.ts";
import { sevContactDetailsSchema, type SevContactWithDetails } from "./types-zusatzdaten.ts";

/*
 * Weitere Felder am Kontakt (#3629, Felder laut OpenAPI https://api.sevdesk.de/openapi.yaml). `buyerReference` ist in
 * sevDesk eine allgemeine Käuferreferenz; als Leitweg-ID füllt sie nur ein leeres Feld in Haben, wie beim Umzug aus FastBill
 * (fastbill/kunden.ts), und nur in der Form einer Leitweg-ID: Mit Leitweg-ID schlägt Haben XRechnung vor (lib/invoice.ts),
 * und am echten Konto standen dort nur Werte wie „9“. Behörde, Zahlungsziel und Rabatt haben am Kontakt in Haben kein Feld;
 * Skonto und Bankverbindung kommen nach #3629 nur ins Archiv, die Mandatsreferenz ebenso. Alle stehen mit der Antwort im
 * Archiv und im Jahresexport. Ein SEPA-Mandat entsteht nicht: sevDesk nennt kein Datum der Unterschrift.
 */

/** Wie im Kontaktformular (contactSchema): höchstens 46 Zeichen */
const MAX_LEITWEG_ID = 46;

/**
 * Form der Leitweg-ID nach der KoSIT-Formatspezifikation Leitweg-ID: Grobadressierung aus 2 bis 12 Ziffern, wahlweise
 * Feinadressierung aus bis zu 30 Buchstaben und Ziffern, Prüfziffer aus 2 Ziffern, getrennt durch Bindestriche
 */
const LEITWEG_ID_FORM = /^\d{2,12}(-[A-Za-z0-9]{1,30})?-\d{2}$/;

/** Grund, warum Haben „umsatzsteuerbefreit“ nicht übernimmt; der Abruf nennt ihn, solange der Kontakt keine Vorgabe hat */
export const SEV_EXEMPT_VAT_HINT =
  "in sevDesk umsatzsteuerbefreit; sevDesk nennt nicht, warum (etwa eine Befreiung nach § 4 UStG, eine Ausfuhr, Reverse Charge nach § 13b UStG oder Kleinunternehmer nach § 19 UStG). Umsatzsteuer am Kontakt selbst wählen";

const text = (value: string | number | boolean | null | undefined) => (value == null ? "" : String(value).trim());

/** sevDesk schreibt Wahrheitswerte als "1"/"0", in der OpenAPI als "true"/"false" */
export function sevFlag(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

/** Zahl in deutscher Schreibweise ohne Nullen am Ende („2,5“) */
const german = (value: string | number | null | undefined) => String(sevNumber(value)).replace(".", ",");

export interface SevContactDetails {
  sevdeskId: string;
  /** Leer, wenn sevDesk keine nennt oder die Käuferreferenz keine Leitweg-ID ist */
  leitwegId: string;
  /** Was Haben nicht übernimmt, mit Grund; der Abruf nennt es nur, solange das Feld in Haben leer ist */
  problems: { leitwegId?: string; steuerfrei?: string };
  /** Angaben, die Haben nur archiviert, für den Jahresexport; leere fallen weg */
  archiveOnly: { name: string; value: string }[];
}

/** Liest die Felder aus der Antwort von GET /Contact; der Client prüft nur die übrigen */
export function mapSevContactDetails(raw: SevContact): SevContactDetails {
  const c = sevContactDetailsSchema.parse(raw);
  const buyerReference = text(c.buyerReference);
  const problems: SevContactDetails["problems"] = {};
  const valid = buyerReference.length <= MAX_LEITWEG_ID && LEITWEG_ID_FORM.test(buyerReference);
  if (buyerReference && buyerReference.length > MAX_LEITWEG_ID) problems.leitwegId = `Leitweg-ID: höchstens ${MAX_LEITWEG_ID} Zeichen`;
  else if (buyerReference && !valid) problems.leitwegId = `Käuferreferenz „${buyerReference}“ ist keine Leitweg-ID, nur im Archiv`;
  if (sevFlag(c.exemptVat)) problems.steuerfrei = SEV_EXEMPT_VAT_HINT;
  return { sevdeskId: String(c.id), leitwegId: valid ? buyerReference : "", problems, archiveOnly: sevContactArchiveFields(c) };
}

/** Felder des Kontakts, die Haben archiviert, als Name und Wert; auch die Käuferreferenz, wie sevDesk sie führt */
export function sevContactArchiveFields(raw: SevContact | SevContactWithDetails): { name: string; value: string }[] {
  const c = sevContactDetailsSchema.parse(raw);
  const fields: { name: string; value: string }[] = [];
  const add = (name: string, value: string) => {
    if (value) fields.push({ name, value });
  };
  add("Käuferreferenz", text(c.buyerReference));
  if (sevFlag(c.governmentAgency)) add("Behörde", "ja");
  const timeToPay = text(c.defaultTimeToPay);
  if (timeToPay) add("Zahlungsziel", `${german(timeToPay)} Tage`);
  const discount = text(c.defaultDiscountAmount);
  if (discount && sevNumber(discount) !== 0) add("Rabatt", sevFlag(c.defaultDiscountPercentage) ? `${german(discount)} %` : `${german(discount)} €`);
  const cashbackPercent = text(c.defaultCashbackPercent);
  const cashbackTime = text(c.defaultCashbackTime);
  if (cashbackPercent && sevNumber(cashbackPercent) !== 0)
    add("Skonto", cashbackTime ? `${german(cashbackPercent)} % in ${german(cashbackTime)} Tagen` : `${german(cashbackPercent)} %`);
  if (sevFlag(c.exemptVat)) add("Umsatzsteuerbefreit", "ja");
  add("IBAN", text(c.bankAccount));
  add("BIC", text(c.bankNumber));
  add("Mandatsreferenz", text(c.mandateReference));
  return fields;
}
