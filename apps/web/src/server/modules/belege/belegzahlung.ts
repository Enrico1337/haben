import { belegZahlungPosting, type PostingLine, type TaxCode } from "@haben/core";
import { and, asc, eq, isNull } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { post, type openBooks } from "../buchhaltung/index.ts";
import type { Document } from "./documents.ts";

/*
 * Zahlung eines bar oder privat bezahlten Belegs als eigene Buchung (#2147). Entsteht die Steuer vor dem Belegdatum (§ 13b,
 * Erwerb), bucht Haben den Beleg zu diesem Tag gegen Verbindlichkeiten wie einen über die Bank bezahlten; die Zahlung
 * folgt zum Belegdatum: Verbindlichkeiten an Kasse bzw. Privateinlage. So bleiben Kassenbuch und Abfluss in der EÜR
 * (§ 11 Abs. 2 EStG) beim Tag der Zahlung. Bei „Privat bezahlt“ kann dieser Tag als „Bezahlt am“ auch nach dem Belegdatum
 * liegen (#3625): Der Beleg steht am Belegdatum gegen Verbindlichkeiten, die Zahlung an ihrem Tag; die Vorsteuer zählt im
 * Monat des Belegdatums, soweit die Leistung bis dahin ausgeführt ist, sonst im Monat der Zahlung, wenn sie vor der
 * Ausführung liegt (§ 15 Abs. 1 Satz 1 Nr. 1 UStG). Herkunft „belegzahlung“, Quelle ist der Beleg, wie „freigabe“ (#693).
 */

type Books = Awaited<ReturnType<typeof openBooks>>;

/** Was den Tag der Zahlung bestimmt; `paidAt` fehlt bei älteren Aufrufern und heißt dann Belegdatum */
type Zahlungsbeleg = Pick<Document, "payment" | "documentDate"> & { paidAt?: string | null };

/** Tag der Zahlung: bei „Privat bezahlt“ das angegebene „Bezahlt am“, sonst das Belegdatum (#3625) */
export function belegZahlungstag(doc: Zahlungsbeleg): string {
  return (doc.payment === "privat" ? doc.paidAt : null) ?? doc.documentDate!;
}

/**
 * Getrennt buchen: bar oder privat bezahlt und zu einem früheren Tag als dem Belegdatum gebucht (#2147), oder privat
 * bezahlt mit einem „Bezahlt am“ nach dem Belegdatum (#3625)
 */
export function zahlungGetrennt(doc: Zahlungsbeleg, buchungstag: string): doc is typeof doc & { payment: "privat" | "kasse" } {
  return doc.payment !== "bank" && (buchungstag !== doc.documentDate || (doc.payment === "privat" && doc.paidAt != null && doc.paidAt !== doc.documentDate));
}

/** Bucht die Zahlung zum Tag der Zahlung (Belegdatum oder „Bezahlt am“); gibt die Buchung zurück, an der die Zeile im Kassenbuch hängt */
export async function belegZahlungBuchen(
  tx: Tx,
  books: Books,
  doc: Pick<Document, "id" | "documentDate" | "invoiceNumber" | "filename" | "supplierName"> & { payment: "privat" | "kasse"; paidAt?: string | null },
  betrag: number,
  /** GbR: Gesellschafter der Privateinlage (#2540) */
  gbrPartnerNumber: number | null = null,
): Promise<string> {
  return post(tx, books, {
    date: belegZahlungstag(doc),
    description: `${doc.payment === "kasse" ? "Bar bezahlt" : "Privat bezahlt"}: Beleg ${doc.invoiceNumber || doc.filename} · ${doc.supplierName}`,
    sourceType: "belegzahlung",
    sourceId: doc.id,
    gbrPartnerNumber,
    lines: belegZahlungPosting(betrag, doc.payment, books.kontenrahmen, books.rechtsform),
  });
}

/**
 * Storno der Zahlung mit dem Storno des Belegs: Gegenbuchung mit getauschten Seiten, nie vor der Zahlung selbst. Gibt die
 * Gegenbuchung zurück, an der die Gegenzeile im Kassenbuch hängt; null ohne getrennte Zahlung.
 */
export async function belegZahlungStornieren(tx: Tx, books: Books, documentId: string, date: string): Promise<string | null> {
  const e = schema.journalEntries;
  const [zahlung] = await tx
    .select()
    .from(e)
    .where(and(eq(e.sourceType, "belegzahlung"), eq(e.sourceId, documentId), isNull(e.reversesId)));
  if (!zahlung) return null;
  const zeilen = await tx
    .select({
      account: schema.journalLines.account,
      debit: schema.journalLines.debit,
      credit: schema.journalLines.credit,
      taxCode: schema.journalLines.taxCode,
    })
    .from(schema.journalLines)
    .where(eq(schema.journalLines.entryId, zahlung.id))
    .orderBy(asc(schema.journalLines.id));
  const lines: PostingLine[] = zeilen.map((l) => ({ account: l.account, debit: l.credit, credit: l.debit, taxCode: l.taxCode as TaxCode | null }));
  return post(tx, books, {
    date: date.localeCompare(zahlung.date) < 0 ? zahlung.date : date,
    description: `Storno: ${zahlung.description}`,
    sourceType: "belegzahlung",
    sourceId: documentId,
    reversesId: zahlung.id,
    lines,
  });
}
