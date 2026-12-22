import { and, eq, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { melden } from "../webhooks/index.ts";
import { addDocumentCashEntry, lockCash } from "../bank/index.ts";
import { openBooks } from "../buchhaltung/index.ts";
import { freigabeAmAusfuehrung } from "../umsatzsteuer/index.ts";
import { anlageAusBeleg } from "./beleg-anlage.ts";
import { betriebeDerPositionen } from "./beleg-betriebe.ts";
import { type BelegBuchenOptionen, belegGesellschafter } from "./beleg-gesellschafter.ts";
import { lockOpen } from "./beleg-speichern.ts";
import { belegBuchungstagIn, belegbuchungPlanen, belegSummen, bucheBelegzeilen, leistungNochNichtAusgefuehrt, wirksameVorsteuer } from "./belegbuchung.ts";
import { belegZahlungBuchen, belegZahlungstag, zahlungGetrennt } from "./belegzahlung.ts";
import { pruefeBuchungsreife } from "./buchungsreife.ts";
import { kursAusstehend } from "./kurs.ts";
import { belegKategorie, loadPositionen } from "./positionen.ts";

/** Wie bookDocument, in einer laufenden Transaktion; etwa zusammen mit der Zuordnung im Bankabgleich */
export async function bookDocumentIn(tx: Tx, id: string, optionen: BelegBuchenOptionen = {}): Promise<void> {
  const doc = await lockOpen(tx, id);
  // Kasse vor der ersten Buchung sperren, wie beim Kassenbuch selbst (siehe lockCash)
  if (doc.payment === "kasse") await lockCash(tx);
  const company = await openBooks(tx);
  const amounts = await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
  const positionen = await loadPositionen(id, tx);
  // Abziehbarer Anteil der Vorsteuer: beim Buchen am Beleg festgehalten, damit spätere Auswertungen stimmen
  const betriebe = await betriebeDerPositionen(tx, positionen, company);
  const { vorsteuerAnteil, wirksameBetraege, vorsteuerAbzug, anteile } = wirksameVorsteuer(company, doc, amounts, positionen, betriebe);
  // Vor der Prüfung, die die Anlage an diesem Tag prüft; ohne Belegdatum lehnt die Prüfung ab
  const tag = await belegBuchungstagIn(tx, doc, company);
  // Kurs des Monats noch nicht veröffentlicht: Alles andere muss passen, dann wartet der Beleg und applyPublishedRates
  // bucht ihn mit dem Kurs, sobald er da ist. Jede Änderung am Beleg nimmt das zurück (updateDocumentIn)
  const kursMonat = kursAusstehend(doc, company.tageskurs);
  await pruefeBuchungsreife(tx, doc, amounts, positionen, company, wirksameBetraege, tag, kursMonat !== null, betriebe);
  if (kursMonat) {
    // Wer freigibt, gibt auch die spätere Buchung frei: Der Akteur der Transaktion bleibt am Beleg (siehe wartendBuchen)
    const [{ actor }] = (await tx.execute(sql`select current_setting('haben.actor', true) as actor`)) as unknown as [{ actor: string | null }];
    await tx
      .update(schema.documents)
      .set({ status: "wartend", gbrPartnerNumber: optionen.gbrPartnerNumber ?? null, wartendVon: actor || null, wartendFehler: null, updatedAt: new Date() })
      .where(eq(schema.documents.id, id));
    return;
  }
  const buchungstag = tag!;

  // Je Satz die Beträge vom Beleg übernehmen, nicht nachrechnen: die Steuer steht auf der Rechnung.
  const totals = belegSummen(doc, amounts);
  const asset = belegKategorie(positionen) === "anlage" ? doc.asset : null;
  const now = new Date();
  // Bar oder privat bezahlt und früher gebucht (#2147) oder privat mit „Bezahlt am“ (#3625): der Beleg gegen
  // Verbindlichkeiten, die Zahlung zum Tag der Zahlung; dann parkt er wie über die Bank bezahlt, die Zahlung gibt den
  // Rest der Steuer nach § 13b frei (#2182)
  const { lines, getrennt, wieBank } = await belegbuchungPlanen(tx, doc, amounts, positionen, company, buchungstag, { betriebe });
  const gesellschafter = await belegGesellschafter(tx, company, lines, getrennt && doc.payment === "privat", optionen.gbrPartnerNumber);
  const entryId = await bucheBelegzeilen(tx, company, {
    date: buchungstag,
    description: `Beleg ${doc.invoiceNumber || doc.filename} · ${doc.supplierName}`,
    sourceType: "document",
    sourceId: id,
    gbrPartnerNumber: gesellschafter.beleg,
    lines,
  });
  // Leistung beim Buchen noch nicht ausgeführt: Die Vorsteuer verlässt das Zwischenkonto im Monat der Ausführung (#693),
  // nicht erst mit der Zahlung. Die Freigabe entsteht als eigene Buchung, damit der Beleg selbst unverändert bleibt.
  if (leistungNochNichtAusgefuehrt(wieBank, positionen)) await freigabeAmAusfuehrung(tx, wieBank, company, getrennt ? belegZahlungstag(doc) : null);
  // zahlungGetrennt wie in belegbuchungPlanen, hier für den Typ der Bezahlung
  const zahlungId = zahlungGetrennt(doc, buchungstag) ? await belegZahlungBuchen(tx, company, doc, totals.gross, gesellschafter.zahlung) : entryId;
  // Bar aus der Kasse: Zeile im Kassenbuch; lehnt ab, wenn der Bestand dadurch negativ würde
  if (doc.payment === "kasse") {
    await addDocumentCashEntry(tx, {
      id,
      date: doc.documentDate!,
      gross: totals.gross,
      text: `${doc.supplierName}${doc.invoiceNumber ? ` · ${doc.invoiceNumber}` : ""}`,
      journalEntryId: zahlungId,
    });
  }
  // Vor dem Sperren festhalten: Entwürfe erben, gebuchte Satzzeilen tragen stets die tatsächlich angewandten Werte.
  for (const a of wirksameBetraege)
    await tx.update(schema.documentAmounts).set({ vorsteuerAnteil: a.vorsteuerAnteil }).where(eq(schema.documentAmounts.id, a.id));
  // Ebenso je betrieblicher Position (#484): ein gemischter Satz hat seinen Abzug nur hier
  for (const [{ position }, anteil] of anteile)
    await tx
      .update(schema.documentSplits)
      .set({ vorsteuerAnteil: anteil })
      .where(and(eq(schema.documentSplits.documentId, id), eq(schema.documentSplits.position, position)));
  await tx
    .update(schema.documents)
    .set({ status: "gebucht", gbrPartnerNumber: null, wartendVon: null, wartendFehler: null, vorsteuerAbzug, vorsteuerAnteil, lockedAt: now, updatedAt: now })
    .where(eq(schema.documents.id, id));
  if (asset) await anlageAusBeleg(tx, id, asset, positionen, company, buchungstag, totals.net, wirksameBetraege);
  await melden(tx, "beleg.gebucht", id);
}
