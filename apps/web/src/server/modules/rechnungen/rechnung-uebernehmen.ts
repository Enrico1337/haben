import type { OutgoingTaxDetails, TaxTreatment } from "@haben/core";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { lockOpenDocumentsOfFile } from "../../db/document-file-lock.ts";
import { schema, type Tx } from "../../db/index.ts";
import type { Company, Contact } from "../stammdaten/index.ts";
import { textebeneNachUpload } from "../textebene/index.ts";
import { InvoiceError } from "./invoice-error.ts";
import { exemptRule, igDeliveryReportDate } from "./invoice-tax.ts";
import { storeInvoiceTaxes } from "./invoice-taxes.ts";
import { buyerFrom, sellerFrom } from "./invoice-document.ts";
import { withAdvanceVatChange } from "./advance-vat.ts";
import { sha256 } from "./invoice-finalize.ts";
import type { Invoice } from "./invoices.ts";
import type { RebuiltInvoice } from "./positionen-nachbilden.ts";
import { storeGeneratedPdf } from "../../erzeugtes-pdf.ts";

/** Eine Rechnung, die woanders geschrieben wurde und in Haben festgeschrieben vorliegen soll (Fremdsystem, Umzug) */
export interface TakenOverInvoice extends RebuiltInvoice {
  company: Company;
  contact: Contact;
  /** Nummer des Quellsystems; sie bleibt unverändert und darf in Haben noch nicht vergeben sein */
  number: string;
  issueDate: string;
  dueDate: string;
  paymentTermDays: number;
  serviceFrom: string | null;
  serviceTo: string | null;
  /** Leistungsdatum, wenn es sich vom Rechnungsdatum unterscheidet; sonst leer */
  serviceDate?: string | null;
  taxTreatment: TaxTreatment;
  exemptionReason?: string;
  /** Befreiungsvorschrift und tatsächlicher Leistungsort; ohne Angabe ungeklärt */
  taxDetails?: OutgoingTaxDetails | null;
  note: string;
  /** Das Original: wird nicht neu erzeugt */
  pdf: Uint8Array;
  /** Eingebettete oder mitgelieferte E-Rechnung des Originals */
  xml: string | null;
  /** Wo die Rechnung herkommt: ein Fremdsystem (externe Referenz) oder der Beleg des Quellprogramms beim Umzug */
  origin: { externalSource: string; externalId: string } | { lexofficeVoucherId: string };
  /** Bestellnummer, Auftragsnummer und Verwendungszweck (BT-13, BT-14, BT-83) aus dem Fremdsystem (#2554); ohne Angabe leer */
  referenzen?: { buyerOrderReference: string; sellerOrderReference: string; paymentReference: string };
  /**
   * Storno aus dem Fremdsystem (#1900): hebt die Rechnung `correctsId` auf und trägt deren Käufer, wie ein Storno in Haben
   * (buyerForFinalization); sonst eine Rechnung mit dem Käufer von heute
   */
  storno?: Pick<Invoice, "id" | "buyer" | "issueDate" | "igDeliveryReportDate">;
  /**
   * Korrektur mit negativen Summen: Gutschrift an einen Kunden aus dem Altprogramm (#472) oder Storno bzw. Korrektur aus dem
   * Fremdsystem zu einer Rechnung vor dem Start in Haben (#2911). `correctsId` ist die in Haben übernommene Rechnung, auf die
   * sie sich bezieht; null, wenn diese in den alten Büchern liegt. Mit `original` (Korrektur aus dem Fremdsystem zu einer
   * übernommenen Rechnung, #3108) trägt sie deren Käufer wie das Storno
   */
  korrektur?: { correctsId: string | null; original?: Pick<Invoice, "buyer" | "issueDate" | "igDeliveryReportDate"> };
}

const kindOf = (p: Pick<TakenOverInvoice, "storno" | "korrektur">) => (p.storno ? "storno" : p.korrektur ? "korrektur" : "rechnung");

/**
 * Klammer um jede Übernahme aus dem Fremdsystem: sperrt zuerst die offenen Belege derselben Datei, die am Ende abgelegt werden.
 * Ausgelesen wird erst nach erfolgreicher Buchung, damit der PDF-Leser keine Sperren auf Nummernkreis und Audit-Kette hält.
 */
export async function postForeignInvoice(actor: string, pdf: Uint8Array, post: (tx: Tx) => Promise<{ id: string }>) {
  const invoice = await withActor(actor, async (tx) => {
    await lockOpenDocumentsOfFile(tx, sha256(pdf));
    return post(tx);
  });
  await textebeneNachUpload({ quelle: "fremdrechnung", id: invoice.id, actor }, pdf);
  return invoice;
}

/**
 * Legt die Rechnung festgeschrieben an (Rechnung, Positionen, Steuerzeilen, Verkäufer und Käufer von heute, Original, `lockedAt`),
 * ohne den eigenen Nummernkreis zu berühren. Gebucht wird nicht: Das unterscheidet sich je Weg (laufende Rechnung wie beim
 * Festschreiben, Umzug mit Eröffnungsbuchung) und bleibt beim Aufrufer.
 * `numberTaken` liefert den Fehler, wenn die Nummer schon vergeben ist; ohne Angabe ein `InvoiceError`.
 */
export async function createTakenOverInvoice(
  tx: Tx,
  p: TakenOverInvoice,
  numberTaken: (number: string) => Error = (number) => new InvoiceError(`Die Rechnungsnummer ${number} gibt es in Haben schon.`),
): Promise<Invoice> {
  const [clash] = await tx.select({ id: schema.invoices.id }).from(schema.invoices).where(eq(schema.invoices.number, p.number));
  if (clash) throw numberTaken(p.number);
  // Das Original liegt im Dokumentenspeicher (beim Umzug schon als Archivdatei), bevor etwas geschrieben wird; die Zeile
  // trägt nur seinen SHA-256 (#2835)
  const pdfSha256 = await storeGeneratedPdf(tx, p.pdf);
  const [draft] = await tx
    .insert(schema.invoices)
    .values({
      kind: kindOf(p),
      correctsId: p.storno?.id ?? p.korrektur?.correctsId ?? null,
      // Eine Korrektur ohne Original braucht die Herkunft schon beim Anlegen (invoices_corrects_original)
      ...(p.korrektur ? p.origin : {}),
      contactId: p.contact.id,
      issueDate: p.issueDate,
      serviceFrom: p.serviceFrom,
      serviceTo: p.serviceTo,
      paymentTermDays: p.paymentTermDays,
      dueDate: p.dueDate,
      note: p.note,
      priceMode: p.priceMode,
      taxTreatment: p.taxTreatment,
      exemptionReason: p.exemptionReason ?? "",
      taxDetails: p.taxDetails ?? null,
      ...p.referenzen,
      net: p.totals.net,
      tax: p.totals.tax,
      gross: p.totals.gross,
    })
    .returning({ id: schema.invoices.id });
  const id = draft!.id;
  await tx.insert(schema.invoiceLines).values(p.lines.map((l) => ({ ...l, invoiceId: id })));
  await storeInvoiceTaxes(tx, id, p.totals.taxes);
  const now = new Date();
  // Wie beim eigenen Festschreiben (invoice-finalize.ts): Mindern Storno oder Korrektur eine schon bezahlte Rechnung, hält
  // die Umbuchung „Umsatzsteuer bis zur Rückzahlung“ die Minderung bei Soll bis zur Rückzahlung (#853)
  const [invoice] = await withAdvanceVatChange(tx, id, () =>
    tx
      .update(schema.invoices)
      .set({
        status: "final",
        number: p.number,
        ...p.origin,
        contactVersion: p.contact.version,
        seller: sellerFrom(p.company),
        buyer: (p.storno ?? p.korrektur?.original)?.buyer ?? buyerFrom(p.contact),
        ...(p.serviceDate ? { serviceDate: p.serviceDate } : {}),
        igDeliveryReportDate: "externalSource" in p.origin ? igDeliveryReportDate({ ...p, kind: kindOf(p) }, p.storno ?? p.korrektur?.original) : null,
        pdfSha256,
        xml: p.xml,
        xmlSha256: p.xml ? sha256(p.xml) : null,
        // Fremdrechnungen zählen wie eigene nach der Leistung; aus Lexoffice übernommene meldet die Voranmeldung nicht (#1312)
        exemptRule: exemptRule({
          kind: kindOf(p),
          taxTreatment: p.taxTreatment,
          lexofficeVoucherId: "lexofficeVoucherId" in p.origin ? p.origin.lexofficeVoucherId : null,
        }),
        // Storno und Korrektur mindern schon Vereinnahmtes erst mit der Rückzahlung, wie beim Festschreiben (procedureColumns, #853);
        // eine Korrektur zu einer Rechnung vor dem Start (ohne correctsId, #2911) rechnet der Plan nicht (advance-vat-plan.ts, ausAltenBuechern)
        ...(p.storno || p.korrektur ? { reductionRule: "rueckgewaehr" as const } : {}),
        lockedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.invoices.id, id))
      .returning(),
  );
  return invoice!;
}
