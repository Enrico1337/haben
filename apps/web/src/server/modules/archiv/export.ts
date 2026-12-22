import { eq, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { today } from "../../today.ts";
import { refreshOwnAccountNames } from "../eigene-konten/index.ts";
import { abgegebeneFeststellung, euerYear, gbrReport, mitGewerbesteuer } from "../jahreserklaerung/index.ts";
import { procedureMarkdown } from "../verfahrensdoku/index.ts";
import { mitIndexXml } from "./beschreibung.ts";
import { csv } from "./csv.ts";
import { auditCsv, pruefwertText } from "./export-audit.ts";
import { bankFiles } from "./export-bank.ts";
import { bookingFiles } from "./export-bookings.ts";
import { documentFiles } from "./export-documents.ts";
import { invoiceFiles, quoteFiles } from "./export-invoices.ts";
import { legacyFiles, orderFiles } from "./export-legacy.ts";
import { sevdeskHistoryFiles } from "./export-legacy-verlauf.ts";
import { sevdeskTimeFiles } from "./export-legacy-zeiten.ts";
import { masterDataFiles } from "./export-master-data.ts";
import { orderConfirmationFiles } from "./export-order-confirmations.ts";
import { deliveryNoteFiles } from "./export-delivery-notes.ts";
import { HABEN_VERSION, readme } from "./export-readme.ts";
import { gewstNachweis } from "./gbr-gewst-nachweis.ts";
import { gewerbesteuerArchiv } from "./gbr-gewst-csv.ts";
import { gbrReportCsv } from "./gbr-csv.ts";
import { vatFiles } from "./export-vat.ts";
import { type ArchiveFile, zipArchive } from "./export-zip.ts";
import { externalImportArchive } from "./external-import-archive.ts";
import { dunningFiles } from "./mahnungen-export.ts";
import { VERSIONEN_HEADER, versionenFuerArchiv } from "./versionen.ts";
import { vatReportFiles } from "./voranmeldungen-export.ts";
import { kalenderjahr } from "@haben/core";

/**
 * Jahresarchiv als ZIP: alle Rechnungen, Belege, Buchungen, Bankumsätze, Voranmeldungen,
 * Stammdaten und das Änderungsprotokoll eines Kalenderjahrs für die Aufbewahrung.
 *
 * Das ZIP wird mit fflate Datei für Datei erzeugt und als Stream ausgeliefert: Es liegt immer
 * höchstens eine Datei im Speicher, und der nächste Beleg wird erst gelesen, wenn der Client
 * den vorigen abgenommen hat. Das ELSTER-Zertifikat gehört nie ins Archiv.
 *
 * Die Teile des Archivs stehen in eigenen Dateien (export-*.ts); diese Datei setzt sie in der Reihenfolge des Archivs
 * zusammen.
 */

const encoder = new TextEncoder();

/** Das ZIP-Archiv eines Kalenderjahrs als Byte-Stücke */
export function exportYear(year: number, now = new Date()): AsyncGenerator<Uint8Array> {
  return zipArchive(withIndex(withProcedure(yearFiles(year, now), now), year), now);
}

/** Hängt die Verfahrensdokumentation in der Fassung beim Erstellen des Archivs an (#860, GoBD Rz. 154), wie unter Einstellungen › Prüfung und Betrieb */
async function* withProcedure(files: AsyncIterable<ArchiveFile>, now: Date): AsyncGenerator<ArchiveFile> {
  yield* files;
  yield { path: "verfahrensdokumentation.md", content: encoder.encode(await procedureMarkdown(now)), compress: true };
}

/** Hängt die index.xml (Beschreibungsstandard der Finanzverwaltung, #546) hinter die Dateien des Jahres */
async function* withIndex(files: AsyncIterable<ArchiveFile>, year: number): AsyncGenerator<ArchiveFile> {
  const [company] = await db.select({ name: schema.company.name, ort: schema.company.ort }).from(schema.company).where(eq(schema.company.id, 1));
  yield* mitIndexXml(files, { name: company?.name || "–", ort: company?.ort || "–", jahr: year, version: HABEN_VERSION });
}

export function exportFilename(year: number, now = new Date()): string {
  return `Haben-${year}-${today(now)}.zip`;
}

/** Kalenderjahre mit Daten (jahr.ts), absteigend; das laufende und das vorige Jahr sind immer dabei. */
export async function exportYears(now = new Date()): Promise<number[]> {
  // Kalenderjahr: das Archiv ist nach Kalenderjahren geordnet (jahr.ts)
  const rows = await db.execute<{ y: number }>(sql`
    select extract(year from issue_date)::int as y from (
      select issue_date from invoices where status = 'final'
      -- Belegdatum statt number_year: Beim durchlaufenden Zähler ist der Kreis 0 (#3610)
      union select issue_date from order_confirmations
      union select issue_date from delivery_notes
    ) belege
    union select extract(year from coalesce(document_date, (uploaded_at at time zone 'Europe/Berlin')::date))::int from documents
    union select extract(year from date)::int from (select date from journal_entries union all select date from gbr_special_items) as buchungen
    union select extract(year from booking_date)::int from bank_transactions where bank_account_id not in (select id from bank_accounts where excluded_at is not null)
    union select year::int from vat_returns
    union select year::int from gbr_shares
    union select year::int from annual_submissions where form = 'gewst' and kind in ('vermerk','send') and ok and figures ? 'gbrGewerbesteuer'
    union select year::int from corporate_tax_inputs where data ? 'gbrGewerbesteuer'
    union select extract(year from date)::int from lexoffice_vouchers
    union select extract(year from date)::int from legacy_order_documents
    union select extract(year from date)::int from datev_bookings
    union select extract(year from date)::int from legacy_bank_transactions
    union select extract(year from date)::int from legacy_feed_entries where date is not null
    union select substring(t->>'date' from 1 for 4)::int from sevdesk_list_snapshots s, jsonb_array_elements(s.raw) t
      where s.endpoint = 'ContactTimeTracking' and t->>'date' ~ '^[0-9]{4}-'
    union select year::int from legacy_vat_reports
    union select year::int from archive_files where year is not null`);
  const current = kalenderjahr(today(now));
  const years = new Set([current, current - 1, ...rows.map((r) => Number(r.y))]);
  return [...years].sort((a, b) => b - a);
}

async function* yearFiles(year: number, now: Date): AsyncGenerator<ArchiveFile> {
  // Beginn des Exports nach der Uhr der Datenbank: Importe danach zählen für den Altbestand nicht (export-legacy-bank.ts)
  const [start] = await db.execute<{ at: string }>(sql`select clock_timestamp() as at`);
  const [company] = await db.select().from(schema.company).where(eq(schema.company.id, 1));
  const problems: string[] = [];
  await refreshOwnAccountNames();

  yield { path: "LIESMICH.txt", content: encoder.encode(readme(year, now, company)), compress: true };
  yield* externalImportArchive(year);

  const invoiceNumbers = yield* invoiceFiles(year, problems);
  yield* quoteFiles(year, problems);
  yield* orderConfirmationFiles(year, problems);
  yield* deliveryNoteFiles(year, problems);
  const documentPaths = yield* documentFiles(year, company, problems, invoiceNumbers);
  yield* bookingFiles(year, company?.rechtsform === "gbr", problems, today(now));
  const accounts = yield* bankFiles(year, invoiceNumbers, documentPaths, problems);
  yield* vatFiles(year, problems);
  yield* gewstNachweis(year);
  // GbR: Gewinnanteile, Einlagen und Entnahmen je Gesellschafter für die Feststellung (#639), nach dem Vermerk der
  // Anlage EÜR so, wie sie abgegeben wurde
  if (company?.rechtsform === "gbr") {
    const report = (await abgegebeneFeststellung(year))?.feststellung ?? (await mitGewerbesteuer(await gbrReport(year, (await euerYear(year)).gewinn)));
    const gewst = await gewerbesteuerArchiv(year);
    if (gewst) yield gewst;
    if (report.gewichtSumme > 0) yield { path: "steuer/feststellung.csv", content: gbrReportCsv(report), compress: true };
  }

  // Altbestand aus Lexoffice und sevDesk ----------------------------------------
  yield* legacyFiles(year, problems, new Date(start!.at));
  yield* orderFiles(year, problems);
  yield* dunningFiles(year, problems);
  yield* await vatReportFiles(year, problems);
  yield* sevdeskHistoryFiles(year);
  yield* sevdeskTimeFiles(year);

  // Stammdaten ------------------------------------------------------------
  yield* masterDataFiles(year, company, accounts);

  // Änderungsprotokoll, seitenweise gelesen ----------------------------------
  yield { path: "protokoll/audit.csv", content: auditCsv(year), compress: true };
  yield { path: "protokoll/pruefwert.txt", content: encoder.encode(await pruefwertText(year, now)), compress: true };
  yield { path: "protokoll/versionen.csv", content: csv(VERSIONEN_HEADER, await versionenFuerArchiv(year)), compress: true };

  if (problems.length > 0) {
    yield { path: "FEHLER.txt", content: encoder.encode(`Beim Erstellen des Archivs fehlten Dateien:\n\n${problems.join("\n")}\n`), compress: true };
  }
}
