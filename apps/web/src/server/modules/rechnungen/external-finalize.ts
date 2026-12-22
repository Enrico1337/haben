import { and, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { mitSperrPlatz } from "../../db/sperr-platz.ts";
import { reportInternalError, userMessage } from "../../errors.ts";
import { underSendLock } from "../elster/index.ts";
import { loadMailSettings } from "../mail/index.ts";
import { DRAFT_CHANGED, withDraftVersion } from "./draft-version.ts";
import { InvoiceError } from "./invoice-error.ts";
import { finalizeInvoice, finalizeIssues } from "./invoice-finalize.ts";
import { sendInvoiceMailWithTemplate } from "./invoice-mail.ts";
import { customerEmail } from "./mail-empfaenger.ts";
import { getInvoice, type Invoice } from "./invoices.ts";
import type { UmsatzStand } from "./umsatzgrenze.ts";

/*
 * Festschreiben und Versenden eines Entwurfs aus einer externen Quelle (#1918), etwa einer eBay-Bestellung, die ein
 * Dienst über die REST-API angelegt hat. Derselbe Ablauf wie „Sofort festschreiben“ der wiederkehrenden Rechnungen
 * (recurring.ts): erst festschreiben, dann mit der Vorlage an die Adresse des Kunden. Welche Bestellung festgeschrieben
 * wird, entscheidet der Dienst; Haben schreibt nur fest, wenn nichts dagegen spricht, und nur Entwürfe der Quelle, für
 * die das Token in Haben freigegeben ist.
 *
 * Ohne den Schalter `auchUnbezahlt` am Token gilt das nur für „Bereits bezahlt“. Mit ihm schreibt ein Dienst auch
 * Entwürfe mit Überweisung oder Lastschrift fest, etwa eine Abo-Plattform, die im Voraus abrechnet: derselbe Weg
 * (finalizeInvoice), dieselben Hinweise, die Rechnung bleibt offen, bis der Bankabgleich die Zahlung zuordnet.
 *
 * Geprüft wird am gelesenen Stand des Entwurfs. Festgeschrieben wird nur, wenn er unter der Sperre noch derselbe ist
 * (draft-version.ts); sonst, etwa nach einem PATCH eines zweiten Tokens, beginnt die Prüfung von vorn. Eine stornierte
 * Rechnung versendet die API nicht, auch wenn das in Haben von Hand geht.
 */

export type Versand = { status: "gesendet" | "schon_gesendet" | "nicht_verlangt" } | { status: "fehlgeschlagen"; fehler: string };

export type ExternalFinalizeResult =
  | { ok: true; invoice: Invoice; finalized: boolean; versand: Versand }
  | { ok: false; code: "not_found" | "forbidden" | "unprocessable"; message: string; issues?: string[] };

const refused = (code: "not_found" | "forbidden" | "unprocessable", message: string, issues?: string[]): ExternalFinalizeResult => ({
  ok: false,
  code,
  message,
  ...(issues ? { issues } : {}),
});

/** Warum die Mail mit der Vorlage nicht gehen könnte (wie in sendInvoiceMailWithTemplate), schon am Entwurf; sonst null */
async function mailProblem(invoice: Invoice): Promise<string | null> {
  if (!(await loadMailSettings())) return "Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).";
  if (!(await customerEmail(invoice))) return "Der Kunde hat keine E-Mail-Adresse.";
  return null;
}

async function sentByMail(id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: schema.mailLog.id })
    .from(schema.mailLog)
    .where(and(eq(schema.mailLog.invoiceId, id), eq(schema.mailLog.kind, "rechnung"), eq(schema.mailLog.ok, true)))
    .limit(1);
  return !!row;
}

async function sendUnlessSent(actor: string, id: string): Promise<Versand> {
  if (await sentByMail(id)) return { status: "schon_gesendet" };
  // Während des Wartens kann jemand die Rechnung in Haben storniert haben
  const now = await getInvoice(id);
  if (now && storniert(now.correctedBy)) return { status: "fehlgeschlagen", fehler: "Die Rechnung wurde inzwischen storniert. Keine Mail gesendet." };
  const sent = await sendInvoiceMailWithTemplate(actor, id);
  return sent.ok ? { status: "gesendet" } : { status: "fehlgeschlagen", fehler: sent.error ?? "unbekannter Fehler" };
}

/**
 * Mail mit der Vorlage, höchstens eine erfolgreiche je Rechnung (#3589): Unter der Sperre wartet ein gleichzeitiger Aufruf, bis
 * der Versand des ersten in mail_log steht, und sieht dann, ob er noch nötig ist. Ein Fehler macht das Festschreiben nicht
 * rückgängig und steht in der Antwort.
 */
async function sendOnce(actor: string, id: string): Promise<Versand> {
  try {
    return await mitSperrPlatz(() => underSendLock(`haben.rechnung-versand.${id}`, "send", () => sendUnlessSent(actor, id)));
  } catch (error) {
    return { status: "fehlgeschlagen", fehler: userMessage(error) ?? reportInternalError("Versand nach dem Festschreiben über die API", error) };
  }
}

/** Was gegen das Festschreiben spricht, bevor etwas geschrieben wird; null, wenn es losgehen kann */
async function draftProblem(invoice: Invoice, senden: boolean, auchUnbezahlt: boolean): Promise<ExternalFinalizeResult | null> {
  if (!auchUnbezahlt && invoice.paymentMethod !== "bereits_bezahlt") {
    return refused("unprocessable", "Über die API werden nur Entwürfe mit der Zahlungsart „Bereits bezahlt“ festgeschrieben.");
  }
  const issues = await finalizeIssues(invoice.id);
  if (issues.length > 0) return refused("unprocessable", `Noch nicht bereit: ${issues.join(", ")}.`, issues);
  const problem = senden ? await mailProblem(invoice) : null;
  return problem ? refused("unprocessable", `${problem} Nichts festgeschrieben.`) : null;
}

/**
 * Festschreiben, nur auf dem geprüften Stand `version`. Hat jemand den Entwurf seit der Prüfung geändert, kommt
 * „geaendert“ zurück; hat ein anderer ihn schon festgeschrieben (etwa ein Wiederholen nach einer Zeitüberschreitung),
 * „festgeschrieben“ statt des Fehlers aus lockDraft. Beides prüft attempt am neuen Stand noch einmal. Die Rückfrage zur Kleinunternehmergrenze kann ein
 * Token nicht bestätigen: UmsatzgrenzeError wird zur 422.
 */
async function finalizeChecked(actor: string, id: string, umsatzStand: UmsatzStand, version: string): Promise<Invoice | "geaendert" | "festgeschrieben"> {
  try {
    return await finalizeInvoice(actor, id, umsatzStand, undefined, version);
  } catch (error) {
    const now = await getInvoice(id);
    if (now && now.invoice.status !== "draft") return "festgeschrieben";
    if (error instanceof InvoiceError && error.message === DRAFT_CHANGED) return "geaendert";
    throw error;
  }
}

/** Ein Storno nimmt die ganze Rechnung zurück; eine Zahlungsaufforderung danach wäre falsch */
const storniert = (correctedBy: { kind: string; status: string }[]) => correctedBy.some((c) => c.kind === "storno" && c.status === "final");

type Optionen = { source: string; senden: boolean; umsatzStand: UmsatzStand; auchUnbezahlt?: boolean };

/**
 * Schreibt den Entwurf fest und versendet ihn auf Wunsch. Idempotent: Eine schon festgeschriebene Rechnung kommt
 * unverändert zurück; mit `senden` geht sie nur dann per E-Mail, wenn sie noch nie erfolgreich gegangen ist.
 */
export async function finalizeExternalDraft(actor: string, id: string, optionen: Optionen): Promise<ExternalFinalizeResult> {
  return attempt(actor, id, optionen, 1);
}

async function attempt(actor: string, id: string, optionen: Optionen, versuch: number): Promise<ExternalFinalizeResult> {
  const { source, senden, umsatzStand, auchUnbezahlt = false } = optionen;
  const { version, result: found } = await withDraftVersion("rechnung", id, () => getInvoice(id));
  if (!found || !version) return refused("not_found", "Rechnung nicht gefunden.");
  const { invoice } = found;
  if (invoice.kind !== "rechnung" || !invoice.externalSource) {
    return refused("unprocessable", "Über die API werden nur Rechnungsentwürfe mit externer Referenz (externalSource) festgeschrieben.");
  }
  if (invoice.externalSource !== source) {
    return refused("forbidden", `Dieses Token darf nur Entwürfe der Quelle „${source}“ festschreiben, diese Rechnung kommt aus „${invoice.externalSource}“.`);
  }
  if (invoice.status !== "draft") {
    // Auch eine in Haben von Hand festgeschriebene Rechnung der Quelle geht ohne den Schalter nur mit „Bereits bezahlt“ per API hinaus
    if (senden && !auchUnbezahlt && invoice.paymentMethod !== "bereits_bezahlt") {
      return refused("unprocessable", "Über die API werden nur Rechnungen mit der Zahlungsart „Bereits bezahlt“ versendet.");
    }
    if (senden && storniert(found.correctedBy)) {
      return refused("unprocessable", "Die Rechnung ist storniert. Über die API werden keine stornierten Rechnungen versendet.");
    }
    return { ok: true, invoice, finalized: false, versand: senden ? await sendOnce(actor, id) : { status: "nicht_verlangt" } };
  }
  const problem = await draftProblem(invoice, senden, auchUnbezahlt);
  if (problem) return problem;
  const result = await finalizeChecked(actor, id, umsatzStand, version);
  // Ohne Zähler: Festgeschrieben bleibt festgeschrieben, der nächste Durchlauf endet oben mit den Sperren für den Versand
  if (result === "festgeschrieben") return attempt(actor, id, optionen, versuch);
  if (result === "geaendert") {
    if (versuch < 3) return attempt(actor, id, optionen, versuch + 1);
    return refused("unprocessable", "Der Entwurf wurde während des Festschreibens mehrmals geändert. Nichts festgeschrieben.");
  }
  return { ok: true, invoice: result, finalized: true, versand: senden ? await sendOnce(actor, id) : { status: "nicht_verlangt" } };
}
