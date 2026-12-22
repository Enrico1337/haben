import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { gemischterAbzug, hatMehrereBetriebe, saetzeOhneVorsteuerabzug, type PostingLine, type TaxCode, zeilenWieHeute } from "@haben/core";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { isUniqueViolation } from "../../errors.ts";
import { documentBankAllocations, lockAllocatedTransactions, lockCash, reverseAllocationIn, reverseDocumentCashEntry } from "../bank/index.ts";
import { loadOwnAccountNumbers } from "../eigene-konten/index.ts";
import { openBooks, periodReported, post } from "../buchhaltung/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { anteileGegenBetriebe, betriebeDerPositionen } from "./beleg-betriebe.ts";
import { belegZeilen } from "./belegbuchung.ts";
import { belegZahlungStornieren } from "./belegzahlung.ts";
import { freigabeStornieren, PARKKONTEN } from "../umsatzsteuer/index.ts";

export { vatPeriodsOf } from "../buchhaltung/index.ts";
import { DocumentError } from "./document-error.ts";
import type { Document } from "./documents.ts";
import {
  belegKategorie,
  hatGespeichertePositionen,
  loadPositionen,
  ohnePlatz,
  positionenAusBeleg,
  schreibePositionen,
  sperreEigeneKonten,
  sperreKostenstellen,
  type Belegposition,
} from "./positionen.ts";

/*
 * Storno gebuchter Belege (#237), nach dem Muster der Stornorechnung: Die Belegbuchung wird mit vertauschten Seiten
 * zurückgebucht. Ist der Zeitraum der Belegbuchung schon gemeldet (Voranmeldung gesendet oder vermerkt, Jahreserklärung
 * gesendet, Jahr abgeschlossen), am Tag des Stornos: Die abgegebene Voranmeldung bleibt unberührt, die Korrektur steht im
 * laufenden Zeitraum (§ 17 Abs. 1 UStG). Ist er noch offen, im Zeitraum der Belegbuchung: Ein Erfassungsfehler, etwa ein
 * vertauschtes Belegdatum, verschiebt dann keine Vorsteuer in einen Zeitraum, in den sie nicht gehört. Der Beleg selbst
 * ändert sich nicht, er bleibt gesperrt und versiegelt; den Storno hält eine eigene, nur anhängbare Zeile in
 * `document_cancellations` fest. Neu erfasst wird als neuer Entwurf mit derselben Datei. Die mit aufgehobenen
 * Bankzuordnungen tragen dasselbe Datum wie der Storno; ihre Gegenzeilen wirken also im selben Zeitraum.
 */

export const cancellationInputSchema = z.object({
  reason: z.string().trim().max(500).default(""),
  allocationIds: z.array(z.uuid()).default([]),
});

export type CancellationInput = z.input<typeof cancellationInputSchema>;
export type DocumentCancellation = typeof schema.documentCancellations.$inferSelect;

/** Was gegen einen Storno spricht; leere Liste = stornierbar. Bank- und Kassenstand prüft cancelDocument selbst. */
export function cancellationIssues(doc: Pick<Document, "lockedAt" | "lexofficeVoucherId">, positionen: readonly Belegposition[]): string[] {
  if (!doc.lockedAt) return ["Der Beleg ist noch nicht gebucht; einen Entwurf änderst oder löschst du einfach."];
  if (doc.lexofficeVoucherId) return ["Aus einem Umzug übernommene Belege sind im bisherigen Programm gebucht und lassen sich hier nicht stornieren."];
  // Die Anlage aus dem Beleg bleibt im Verzeichnis und würde weiter abgeschrieben; ihr Abgang gehört ins Anlagenverzeichnis
  if (belegKategorie(positionen) === "anlage")
    return ["Belege zu Anlagegütern lassen sich nicht stornieren. Erfasse stattdessen den Abgang im Anlagenverzeichnis."];
  return [];
}

/** Nach der Rücknahme der Bankzuordnungen darf keine separate Ausbuchung am Beleg verbleiben. */
async function settled(tx: Tx, documentId: string): Promise<number> {
  const [row] = await tx.execute<{ settled: string }>(sql`
    select coalesce((select sum(amount) from allocations where document_id = ${documentId}), 0)
         + coalesce((select sum(amount) from write_offs where document_id = ${documentId}), 0)
         + coalesce((select sum(amount) from document_settlements where document_id = ${documentId}), 0) as settled`);
  return Number(row?.settled ?? 0);
}

/** Bestätigter Umfang; die Gegenzeilen bleiben in der withActor-Transaktion des Belegstornos. */
async function reverseConfirmedAllocations(tx: Tx, doc: Pick<Document, "id" | "payment">, allocationIds: string[], date: string) {
  const allocations = doc.payment === "bank" ? await documentBankAllocations(doc.id, tx) : [];
  if (allocations.length > 0 && allocationIds.length === 0) {
    throw new DocumentError("Der Beleg ist schon einer Zahlung zugeordnet. Hebe erst im Bankabgleich die Zuordnung auf, dann stornierst du ihn.");
  }
  const expected = allocations
    .map((a) => a.id)
    .sort()
    .join();
  if ([...allocationIds].sort().join() !== expected) {
    throw new DocumentError("Die Bankzuordnungen haben sich geändert. Lade den Beleg neu und bestätige den aktuellen Umfang.");
  }
  const groups = new Map(allocations.map((a) => [a.splitId ?? a.id, a.id]));
  // Originale bleiben nachvollziehbar (§ 146 Abs. 4 AO); scheitert der Storno, werden auch die Bankgegenzeilen zurückgerollt.
  // https://www.gesetze-im-internet.de/ao_1977/__146.html
  for (const allocationId of groups.values()) await reverseAllocationIn(tx, allocationId, date);
}

/**
 * Steht die Vorsteuer des Belegs auf dem Zwischenkonto (Leistung beim Buchen noch nicht ausgeführt, #693, oder Gutschrift
 * „erstattet bereits Bezahltes“, #786) oder die Steuer nach § 13b auf ihrem Parkkonto (#2181, ohne Vorsteuerabzug gibt es
 * nur diese Zeile), hat jede Zahlung ihren Anteil umgebucht, und ihre Aufhebung
 * nimmt ihn am Tag des Stornos zurück. Der Storno liegt dann nie vor der jüngsten aufgehobenen Zahlung: Sonst minderte er
 * die Vorsteuer in einem Zeitraum, in dem sie noch nicht zählte (§ 17 Abs. 1 UStG, Berichtigung im Zeitraum der Änderung).
 */
async function nieVorDerUmbuchung(q: Db | Tx, entryId: string, doc: Pick<Document, "id" | "payment">, allocationIds: string[] | "alle", date: string) {
  if (doc.payment !== "bank" || allocationIds.length === 0) return date;
  const zeilen = await q.select({ account: schema.journalLines.account }).from(schema.journalLines).where(eq(schema.journalLines.entryId, entryId));
  if (!zeilen.some((z) => PARKKONTEN.includes(z.account))) return date;
  const zuordnungen = await documentBankAllocations(doc.id, q);
  const tage = (allocationIds === "alle" ? zuordnungen : zuordnungen.filter((a) => allocationIds.includes(a.id))).map((a) => a.date);
  return tage.reduce((spaetester, tag) => (tag.localeCompare(spaetester) > 0 ? tag : spaetester), date);
}

/** Die Buchung des Belegs; ein Storno hat reverses_id und zählt nicht */
async function documentEntry(tx: Db | Tx, documentId: string) {
  const [entry] = await tx
    .select()
    .from(schema.journalEntries)
    .where(and(eq(schema.journalEntries.sourceType, "document"), eq(schema.journalEntries.sourceId, documentId), isNull(schema.journalEntries.reversesId)));
  if (!entry) throw new DocumentError("Zum Beleg gibt es keine Buchung.");
  return entry;
}

/**
 * Buchungsdatum der Gegenbuchung. Ist der Zeitraum der Belegbuchung noch nicht gemeldet, ihr Datum; sonst der Tag des
 * Stornos, nie vor dem Belegdatum (sonst minderte der Storno einen Zeitraum, in dem der Beleg noch gar nicht zählt).
 * Bar aus der Kasse immer am Tag des Stornos: Das Kassenbuch wird zeitnah und in der Reihenfolge der Tage geführt, eine
 * zurückdatierte Gegenzeile bekäme eine Nummer hinter späteren Zeilen.
 */
export async function cancellationDate(
  q: Db | Tx,
  input: { entryDate: string; documentDate: string | null; payment: string },
  todayDate: string,
): Promise<string> {
  const current = input.documentDate && input.documentDate > todayDate ? input.documentDate : todayDate;
  if (input.payment === "kasse" || input.entryDate >= current) return current;
  return (await periodReported(q, input.entryDate)) ? current : input.entryDate;
}

/**
 * Das Datum, das ein Storno heute bekäme; für den Hinweis vor dem Stornieren. Null ohne Belegbuchung. Der Dialog bestätigt
 * alle Bankzuordnungen des Belegs (reverseConfirmedAllocations), deshalb zählen für nieVorDerUmbuchung alle.
 */
export async function plannedCancellationDate(id: string, todayDate: string): Promise<string | null> {
  const [doc] = await db
    .select({ documentDate: schema.documents.documentDate, payment: schema.documents.payment })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  if (!doc) return null;
  const entry = await documentEntry(db, id).catch(() => null);
  if (!entry) return null;
  return nieVorDerUmbuchung(
    db,
    entry.id,
    { id, payment: doc.payment },
    "alle",
    await cancellationDate(db, { entryDate: entry.date, documentDate: doc.documentDate, payment: doc.payment }, todayDate),
  );
}

/**
 * Die Zeilen des Belegs, wie Haben ihn heute bucht; null, wenn die heutige Buchungslogik ihn nicht mehr annimmt (etwa eine
 * später verschärfte Regel). Dann bleibt es beim Storno der gebuchten Zeilen.
 */
function heutigeBelegZeilen(
  doc: Document,
  amounts: { taxRate: number; net: number; tax: number }[],
  positionen: readonly Belegposition[],
  books: Awaited<ReturnType<typeof openBooks>>,
  eigene: ReadonlyMap<string, string>,
): PostingLine[] | null {
  try {
    return belegZeilen(doc, amounts, positionen, books, doc.vorsteuerAnteil ?? doc.vorsteuerAbzug, eigene);
  } catch {
    return null;
  }
}

/**
 * Storniert einen gebuchten Beleg: Gegenbuchung im noch offenen Zeitraum der Belegbuchung, sonst am Tag des Stornos
 * (siehe cancellationDate), bei Barzahlung eine Gegenzeile im Kassenbuch, dazu die Zeile in `document_cancellations`.
 * Ein abgeschlossenes Jahr lehnt das Hauptbuch ab.
 */
export async function cancelDocument(actor: string, id: string, input: CancellationInput, todayDate: string): Promise<DocumentCancellation> {
  const { reason, allocationIds } = cancellationInputSchema.parse(input);
  return withActor(actor, async (tx) => {
    const [peek] = await tx.select({ payment: schema.documents.payment }).from(schema.documents).where(eq(schema.documents.id, id));
    if (!peek) throw new DocumentError("Beleg nicht gefunden.");
    // Erst die Umsätze, dann den Beleg, wie beim Zuordnen. Ob der bestätigte Umfang noch stimmt, prüft reverseConfirmedAllocations.
    await lockAllocatedTransactions(tx, allocationIds);
    // Kasse vor der ersten Änderung sperren, wie beim Buchen des Belegs (siehe lockCash)
    if (peek.payment === "kasse") await lockCash(tx);
    const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id)).for("update");
    if (!doc) throw new DocumentError("Beleg nicht gefunden.");
    const positionen = await loadPositionen(id, tx);
    const issues = cancellationIssues(doc, positionen);
    if (issues.length > 0) throw new DocumentError(issues[0]!);
    const [already] = await tx
      .select({ id: schema.documentCancellations.id })
      .from(schema.documentCancellations)
      .where(eq(schema.documentCancellations.documentId, id));
    if (already) throw new DocumentError("Der Beleg ist bereits storniert.");
    const original = await documentEntry(tx, id);
    // Das Datum des Stornos gilt auch für die mit aufgehobenen Bankzuordnungen (#782): eine Gegenbuchung, ein Zeitraum.
    // Es steht deshalb fest, bevor reverseAllocationIn die Zuordnungen zurücknimmt.
    const date = await nieVorDerUmbuchung(
      tx,
      original.id,
      doc,
      allocationIds,
      await cancellationDate(tx, { entryDate: original.date, documentDate: doc.documentDate, payment: doc.payment }, todayDate),
    );
    await reverseConfirmedAllocations(tx, doc, allocationIds, date);
    if (doc.payment === "bank" && (await settled(tx, id)) !== 0) {
      throw new DocumentError("Dem Beleg ist noch eine separate Ausbuchung zugeordnet. Hebe diese im Bankabgleich auf, dann stornierst du ihn.");
    }

    const books = await openBooks(tx);
    // Gleiche Kontonummern bedeuten in einem anderen Kontenrahmen etwas anderes
    if (original.kontenrahmen !== books.kontenrahmen) {
      throw new DocumentError(
        `Der Beleg ist im Kontenrahmen ${original.kontenrahmen} gebucht, eingestellt ist jetzt ${books.kontenrahmen}. Stornieren geht nach dem Wechsel nicht mehr.`,
      );
    }
    const lines = await tx
      .select({
        account: schema.journalLines.account,
        debit: schema.journalLines.debit,
        credit: schema.journalLines.credit,
        taxCode: schema.journalLines.taxCode,
        kost1: schema.journalLines.kost1,
        kost2: schema.journalLines.kost2,
        euerGruppierung: schema.journalLines.euerGruppierung,
      })
      .from(schema.journalLines)
      .where(eq(schema.journalLines.entryId, original.id))
      .orderBy(asc(schema.journalLines.id));
    // Im heutigen Format, wenn es auf jedem Konto dasselbe ergibt (zeilenWieHeute): Ältere Buchungen tragen den
    // Steuerschlüssel am privaten Teil noch nicht (#551, #1116)
    const gebucht: PostingLine[] = lines.map((l) => ({ ...l, taxCode: l.taxCode as TaxCode | null }));
    let zeilen = gebucht;
    // Kostenstellen sind Abbild beim Buchen. Bei diesen Zeilen gilt die originale Aufteilung auch im Storno.
    if (!gebucht.some((l) => l.kost1 != null || l.kost2 != null)) {
      const amounts = await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
      zeilen = zeilenWieHeute(gebucht, heutigeBelegZeilen(doc, amounts, positionen, books, await loadOwnAccountNumbers(tx)) ?? []);
    }
    const journalEntryId = await post(tx, books, {
      date,
      description: `Storno: ${original.description}`,
      sourceType: "document",
      sourceId: id,
      reversesId: original.id,
      // Soll und Haben getauscht, Steuerschlüssel wie gebucht
      lines: zeilen.map((l) => ({ ...l, debit: l.credit, credit: l.debit })),
    });
    // Getrennt gebuchte Zahlung (bar oder privat, #2147) mit zurück; die Gegenzeile im Kassenbuch hängt dann an ihr
    const zahlungStorno = await belegZahlungStornieren(tx, books, id, date);
    if (doc.payment === "kasse") {
      await reverseDocumentCashEntry(tx, {
        documentId: id,
        date,
        text: `Storno: ${doc.supplierName}${doc.invoiceNumber ? ` · ${doc.invoiceNumber}` : ""}`,
        journalEntryId: zahlungStorno ?? journalEntryId,
      });
    }
    // Eine beim Buchen freigegebene Vorsteuer (#693) nimmt der Storno mit zurück; sonst bliebe sie auf dem Vorsteuerkonto,
    // ohne dass der Beleg noch steht
    await freigabeStornieren(tx, books, id, date);
    const [row] = await tx.insert(schema.documentCancellations).values({ documentId: id, date, reason, journalEntryId }).returning();
    return row!;
  });
}

/** Storno eines Belegs und, falls schon neu erfasst, der neue Entwurf */
export async function documentCancellation(id: string): Promise<{ cancellation: DocumentCancellation | null; reentryId: string | null }> {
  const [cancellation] = await db.select().from(schema.documentCancellations).where(eq(schema.documentCancellations.documentId, id));
  if (!cancellation) return { cancellation: null, reentryId: null };
  const [reentry] = await db.select({ id: schema.documents.id }).from(schema.documents).where(eq(schema.documents.replacesDocumentId, id));
  return { cancellation, reentryId: reentry?.id ?? null };
}

/**
 * Neu erfassen: ein Entwurf mit derselben Datei und den Feldern des stornierten Belegs, mit Beträgen und Aufteilung, zum
 * Korrigieren und neu Buchen.
 * Je storniertem Beleg einer; gibt es ihn schon, liefert Haben ihn.
 */
export async function reenterDocument(actor: string, id: string): Promise<string> {
  const [cancellation] = await db
    .select({ id: schema.documentCancellations.id })
    .from(schema.documentCancellations)
    .where(eq(schema.documentCancellations.documentId, id));
  if (!cancellation) throw new DocumentError("Neu erfassen geht nur bei einem stornierten Beleg.");
  // Eindeutig je storniertem Beleg (documents_replaces)
  const existing = async () => (await db.select({ id: schema.documents.id }).from(schema.documents).where(eq(schema.documents.replacesDocumentId, id)))[0]?.id;
  const known = await existing();
  if (known) return known;
  try {
    return await withActor(actor, async (tx) => {
      const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id));
      const amounts = await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
      const d = doc!;
      // Positionen (#1975) wie gebucht, mit derselben Steuer je Position. Ein Beleg aus der Zeit davor bekommt sie aus
      // Kategorie, eigenem Konto und Privatanteil, dieser nach der Regel für den Privatanteil (bruttoAnteile). Ihre Konten
      // vor dem Anlegen sperren: Das schreibt schon ins Audit-Log
      const positionen = (await hatGespeichertePositionen(id, tx))
        ? await loadPositionen(id, tx)
        : positionenAusBeleg({ ...d, fremd: d.currency !== "EUR" }, amounts);
      await sperreEigeneKonten(tx, positionen);
      await sperreKostenstellen(tx, positionen);
      // Positionen in mehreren Betrieben oder ein gemischter Satz (#484): Der Satzanteil bleibt nur, wo er vom Abzug der
      // Betriebe abweicht (Altbeleg), der am Beleg nie, sonst sperrt betriebeVorsteuerHinweise das erneute Buchen (wie duplizieren.ts)
      const firma = await loadCompany(tx);
      const betriebe = await betriebeDerPositionen(tx, positionen, firma);
      const mehrere = hatMehrereBetriebe(betriebe);
      const nachBetrieb = mehrere || amounts.some((a) => gemischterAbzug(positionen, a.taxRate) !== null);
      const gegenBetriebe = mehrere ? anteileGegenBetriebe(firma, betriebe, positionen, d, amounts) : null;
      const [created] = await tx
        .insert(schema.documents)
        .values({
          sha256: d.sha256,
          filename: d.filename,
          mimeType: d.mimeType,
          size: d.size,
          extractedBy: d.extractedBy,
          supplierName: d.supplierName,
          supplierUstId: d.supplierUstId,
          supplierContactId: d.supplierContactId,
          invoiceNumber: d.invoiceNumber,
          documentDate: d.documentDate,
          dueDate: d.dueDate,
          // Mit dem Leistungszeitraum bleibt auch der Monat des Kurses (#2093) und die Zuordnung der Vorsteuer (#693)
          serviceFrom: d.serviceFrom,
          serviceTo: d.serviceTo,
          payment: d.payment,
          // Dieselbe Zahlung wie am stornierten Beleg: auch ihr „Bezahlt am“ (#3625)
          paidAt: d.paidAt,
          note: d.note,
          currency: d.currency,
          exchangeRate: d.exchangeRate,
          exchangeRateSource: d.exchangeRateSource,
          exchangeRateDate: d.exchangeRateDate,
          net: d.net,
          tax: d.tax,
          gross: d.gross,
          // Dieselbe Datei, dasselbe Gesamt laut Beleg (#1975)
          statedGross: d.statedGross,
          asset: d.asset,
          // Belege mit festgehaltenem Anteil je Position (#484): null am Beleg heißt Anteil je Betrieb, nicht „voll“.
          // Nur der Altbestand ohne diese Angaben fällt auf seinen Boolean zurück.
          vorsteuerAnteil: nachBetrieb
            ? null
            : (d.vorsteuerAnteil ?? (positionen.some((p) => p.vorsteuerAnteil != null) ? null : d.vorsteuerAbzug ? 10_000 : 0)),
          reverseCharge: d.reverseCharge,
          // Die Neuerfassung mindert dasselbe Entgelt; die Angabe „erstattet bereits Bezahltes“ bleibt (#786)
          erstattetBezahltes: d.erstattetBezahltes,
          // Mit dem Leistungszeitraum bleiben die Teilleistungen je Monat (#2182)
          teilleistungen13b: d.teilleistungen13b,
          // Dieselben Beträge und Daten: Die Bestätigung § 24 gilt weiter (#696)
          averageTaxRateApplies: d.averageTaxRateApplies,
          // Die Neuerfassung bleibt eine Abrechnung; ohne den Merker buchte sie die Kostensumme statt der Differenz
          abrechnung: d.abrechnung,
          replacesDocumentId: id,
        })
        .returning({ id: schema.documents.id });
      // Den Anteil 0 eines Satzes mit nicht abziehbaren Geschenken setzt das Buchen (wirksameVorsteuer, #2474); geerbt hielte
      // er auch, wenn die Neuerfassung eine andere Kategorie bekommt (wie duplizieren.ts)
      const ohneAbzug = saetzeOhneVorsteuerabzug(positionen);
      if (amounts.length > 0) {
        await tx.insert(schema.documentAmounts).values(
          amounts.map((a, i) => ({
            documentId: created!.id,
            taxRate: a.taxRate,
            net: a.net,
            tax: a.tax,
            vorsteuerAnteil: gegenBetriebe ? gegenBetriebe[i]! : nachBetrieb || ohneAbzug.has(a.taxRate) ? null : a.vorsteuerAnteil,
            originalNet: a.originalNet,
            originalTax: a.originalTax,
          })),
        );
      }
      await schreibePositionen(tx, created!.id, ohnePlatz(positionen));
      return created!.id;
    });
  } catch (error) {
    // Gleichzeitig neu erfasst: der andere Entwurf gilt
    if (!isUniqueViolation(error, "documents_replaces")) throw error;
    return (await existing())!;
  }
}
