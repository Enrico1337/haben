import { kalenderjahr } from "@haben/core/wirtschaftsjahr";
import { isSevOrderImportable, SEV_AUFTRAG_PDF_VERSIONEN } from "../auftrag.ts";
import type { SevdeskClient } from "../client.ts";
import { mapSevStoredDocument } from "../dateiablage.ts";
import { sevFileExpectation } from "../dateistand.ts";
import { isStatus } from "../error.ts";
import { isSevDunning } from "../mahnung.ts";
import { isSevCreditNoteImportable, isSevInvoiceImportable, isSevVoucherImportable } from "../map.ts";
import { type SevPositionenArt, sevPositionenQuelle } from "../positionen-quelle.ts";
import type { SevCreditNote, SevInvoice, SevOrder, SevVoucher } from "../types.ts";
import { isSevVatReportArchivable, mapSevVatReport } from "../voranmeldung.ts";

/*
 * Was das Sicherungsskript abruft (#3629): dieselben Methoden des SevdeskClient, die der Umzug in Haben beim ersten Lauf
 * aufruft (apps/web/src/server/modules/archiv/sevdesk.ts und die Schritte daneben), mit denselben Filtern. Pfade, Abfragen
 * und Blättern stehen nur im Client; hier steht nur, welche Methode mit welcher Kennung läuft. Wo der Umzug nach seinem
 * Datenbestand entscheidet (etwa Dateien früherer Läufe), holt der Plan alles, was dabei gebraucht werden kann.
 *
 * Ruft der Umzug etwas auf, das hier fehlt, findet Haben die Antwort nicht in der Sicherung: Der Test
 * sevdesk-web.test.ts (apps/web) spielt beide Wege mit denselben Antworten durch und schlägt dann fehl.
 */

export interface SevPlanFehler {
  schritt: string;
  message: string;
}

export interface SevPlanErgebnis {
  /** Kalenderjahre mit Rechnungen, Gutschriften oder Belegen: für die DATEV-Exporte */
  jahre: number[];
  fehler: SevPlanFehler[];
}

type Gelistet =
  | { kind: "invoice"; id: string; raw: SevInvoice }
  | { kind: "creditnote"; id: string; raw: SevCreditNote }
  | { kind: "voucher"; id: string; raw: SevVoucher }
  | { kind: "order"; id: string; raw: SevOrder };

type Ref = { id?: unknown; objectName?: unknown } | null | undefined;
const refId = (ref: unknown): string | null => {
  const id = (ref as Ref)?.id;
  return id == null || String(id) === "" ? null : String(id);
};

/** Gleiche Werte, unabhängig von der Reihenfolge der Felder (wie isDeepStrictEqual in order-pdfs.ts, ohne node:util) */
function gleich(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && gleich((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

const alle = async <T>(liste: AsyncGenerator<T>): Promise<T[]> => {
  const out: T[] = [];
  for await (const o of liste) out.push(o);
  return out;
};

/** Läuft den Plan ab. `melde` bekommt Fortschritt; ein 401 (Sitzung abgelaufen) bricht ab, andere Fehler zählen je Schritt. */
export async function sevdeskSicherungsplan(
  client: SevdeskClient,
  { stichtag, melde = () => {} }: { stichtag: string; melde?: (text: string) => void },
): Promise<SevPlanErgebnis> {
  const fehler: SevPlanFehler[] = [];
  const schritt = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch (error) {
      if (isStatus(error, 401)) throw error;
      fehler.push({ schritt: name, message: error instanceof Error ? error.message : String(error) });
      melde(`Fehler bei ${name}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };

  const version = await client.bookkeepingSystemVersion();
  melde(`Buchhaltungsversion ${version}. Kontakte und Artikel …`);
  await schritt("Kontakte", async () => {
    await alle(client.contactAddresses());
    await alle(client.emailAddresses());
    await alle(client.contacts());
  });
  await schritt("Personenkonten", () => alle(client.accountingContacts()));
  await schritt("Artikel", async () => {
    await alle(client.parts());
    await alle(client.unities());
  });

  melde("Rechnungen, Gutschriften, Belege und Aufträge …");
  const gelistet = await liste(client, schritt);
  const mitPdf = await belege(client, gelistet, version, schritt, melde);
  await nurArchiv(client, schritt, melde);
  await dateiablage(client, mitPdf, schritt, melde);
  await vorlagen(client, gelistet, schritt, melde);
  melde("Zahlungen und Bankumsätze …");
  await schritt("Zahlungen", async () => {
    await alle(client.checkAccountTransactionLogs());
    await alle(client.checkAccounts());
  });
  // Korrekturen und Statusverläufe stehen nicht in der OpenAPI: Fehlt einer (404), sichert die Aufzeichnung die Antwort,
  // und der Umzug arbeitet wie über die API ohne ihn weiter
  const ohne404 = async (liste: AsyncGenerator<unknown>) => {
    try {
      await alle(liste);
    } catch (error) {
      if (!isStatus(error, 404)) throw error;
    }
  };
  await schritt("Korrekturen", () => ohne404(client.accountingCorrections()));
  for (const art of ["Invoice", "Voucher", "CreditNote"] as const) await schritt(`Statusverlauf ${art}`, () => ohne404(client.statusLogs(art)));
  await schritt("Bankumsätze", async () => {
    const konten = await alle(client.checkAccounts());
    await alle(client.checkAccountTransactions());
    for (const konto of konten) await schritt(`Kontostand ${konto.name ?? konto.id}`, () => client.balanceAtDate(String(konto.id), stichtag));
  });

  const jahre = new Set<number>();
  for (const g of gelistet) {
    const raw = g.raw as { invoiceDate?: unknown; creditNoteDate?: unknown; voucherDate?: unknown };
    const year = kalenderjahr(String(raw.invoiceDate ?? raw.creditNoteDate ?? raw.voucherDate ?? ""));
    if (g.kind !== "order" && Number.isInteger(year) && year >= 2000) jahre.add(year);
  }
  return { jahre: [...jahre].sort(), fehler };
}

type Schritt = <T>(name: string, run: () => Promise<T>) => Promise<T | null>;

/** Wie listSevdeskDocuments: alle Rechnungen, Gutschriften, Belege und Aufträge, übernommen werden die gefilterten */
async function liste(client: SevdeskClient, schritt: Schritt): Promise<Gelistet[]> {
  const out: Gelistet[] = [];
  for (const raw of (await schritt("Rechnungen", () => alle(client.invoices()))) ?? [])
    if (isSevInvoiceImportable(raw)) out.push({ kind: "invoice", id: String(raw.id), raw });
  for (const raw of (await schritt("Gutschriften", () => alle(client.creditNotes()))) ?? [])
    if (isSevCreditNoteImportable(raw)) out.push({ kind: "creditnote", id: String(raw.id), raw });
  for (const raw of (await schritt("Belege", () => alle(client.vouchers()))) ?? [])
    if (isSevVoucherImportable(raw)) out.push({ kind: "voucher", id: String(raw.id), raw });
  for (const raw of (await schritt("Aufträge", () => alle(client.orders()))) ?? [])
    if (isSevOrderImportable(raw)) out.push({ kind: "order", id: String(raw.id), raw });
  return out;
}

/**
 * Je Beleg Positionen und Dateien wie importListed und fetchSevdeskFiles, dazu die Buchungskonten (sevdesk-kontoart-abruf).
 * Gibt die Rechnungen und Gutschriften (`invoice/<id>`) zurück, deren PDF getPdf geliefert hat.
 */
async function belege(client: SevdeskClient, gelistet: Gelistet[], version: string, schritt: Schritt, melde: (text: string) => void): Promise<Set<string>> {
  const positionen = sevPositionenQuelle(client, gelistet as { kind: SevPositionenArt }[], gelistet as { kind: SevPositionenArt }[]);
  const konten = new Set<string>();
  const auftragsPdf = { gestoppt: false };
  const mitPdf = new Set<string>();
  for (const [n, g] of gelistet.entries()) {
    if (n % 50 === 0) melde(`Beleg ${n + 1} von ${gelistet.length} …`);
    await schritt(`${g.kind}/${g.id}`, async () => {
      const pos = await positionen[g.kind](g.id, g.raw.sumNet);
      if (g.kind === "invoice") {
        if (await client.invoicePdf(g.id)) mitPdf.add(`${g.kind}/${g.id}`);
        await client.invoiceXml(g.id).catch((error: unknown) => {
          if (isStatus(error, 401)) throw error;
        });
      } else if (g.kind === "creditnote") {
        if (await client.creditNotePdf(g.id)) mitPdf.add(`${g.kind}/${g.id}`);
        const raw = g.raw as { bookingCategory?: unknown; accountingType?: unknown };
        const konto = refId(raw.accountingType);
        if (String(raw.bookingCategory ?? "").toUpperCase() === "ACCOUNTING_TYPE" && konto) konten.add(konto);
      } else if (g.kind === "voucher") {
        const erwartet = sevFileExpectation("voucher", g.raw);
        if (erwartet.kind === "verweis") await client.document(erwartet.documentId);
      } else {
        await client.orderRelatedObjects(g.id);
        // Wie createOrderPdfImporter: PDF nur in geprüfter Version, Stand vor und nach dem PDF (auftragNachPdf), auch nach
        // einem gescheiterten Abruf; nach einem Fehler oder einer Änderung kein weiteres Auftrags-PDF
        const vorher = await client.order(g.id);
        if (!SEV_AUFTRAG_PDF_VERSIONEN.has(version) || auftragsPdf.gestoppt) return;
        const fehler = await client.orderPdf(g.id).then(
          () => null,
          (error: unknown) => error,
        );
        if (isStatus(fehler, 401)) throw fehler;
        const unveraendert = gleich(await client.order(g.id), vorher);
        if (unveraendert && !fehler) return;
        auftragsPdf.gestoppt = true;
        melde(`Auftrag ${g.id}: Abruf des PDFs ${fehler ? "gescheitert" : "hat ihn geändert"}. Weitere Auftrags-PDFs holt das Skript nicht; Haben nennt sie.`);
        if (fehler) throw fehler;
      }
      // Buchungskonten der Positionen in Version 1.0 (sevdeskPositionAccount): ohne accountDatev zählt accountingType
      if (version !== "2.0" && g.kind !== "order")
        for (const p of pos as { accountDatev?: unknown; accountingType?: unknown }[]) {
          const konto = refId(p.accountDatev) ? null : refId(p.accountingType);
          if (konto) konten.add(konto);
        }
    });
  }
  for (const id of [...konten].sort()) await schritt(`Buchungskonto ${id}`, () => client.accountingType(id));
  return mitPdf;
}

/** Wie importSevdeskArchiveOnly: Mahnungen mit PDF, Voranmeldungen mit Protokoll, Steuerarten, Tags, Kontaktfelder, Verlauf */
async function nurArchiv(client: SevdeskClient, schritt: Schritt, melde: (text: string) => void) {
  melde("Mahnungen, Voranmeldungen, Tags und Verlauf …");
  for (const raw of (await schritt("Mahnungen", () => alle(client.dunnings()))) ?? [])
    if (isSevDunning(raw)) await schritt(`Mahnung ${raw.id}`, () => client.invoicePdf(String(raw.id)));
  for (const raw of (await schritt("Voranmeldungen", () => alle(client.vatReports()))) ?? []) {
    if (!isSevVatReportArchivable(raw)) continue;
    await schritt(`Voranmeldung ${raw.id}`, async () => {
      const documentId = mapSevVatReport(raw).documentId;
      if (documentId) await client.document(documentId);
    });
  }
  await schritt("Steuerarten", () => alle(client.taxSets()));
  await schritt("Tags", () => alle(client.tags()));
  await schritt("Tag-Zuordnungen", () => alle(client.tagRelations()));
  await schritt("Kontaktfelder", () => alle(client.contactCustomFields()));
  await schritt("Eigene Kontaktfelder", () => alle(client.contactCustomFieldSettings()));
  await schritt("Verlauf", () => alle(client.feed()));
  await schritt("Ordner der Dateiablage", () => alle(client.archiveList("DocumentFolder")));
  await schritt("Zeiten", () => alle(client.archiveList("ContactTimeTracking")));
  await schritt("Textvorlagen", () => alle(client.archiveList("TextTemplate")));
}

/**
 * Wie importSevdeskFileStore: die Liste der Dateiablage und jede Datei darin. Ausgenommen sind Kopien von Rechnungen und
 * Gutschriften, deren PDF getPdf schon geliefert hat (`mitPdf`); ob Haben sie noch braucht, entscheidet erst der Lauf.
 */
async function dateiablage(client: SevdeskClient, mitPdf: Set<string>, schritt: Schritt, melde: (text: string) => void) {
  melde("Dateiablage …");
  for (const raw of (await schritt("Dateiablage", () => alle(client.archiveList("Document")))) ?? []) {
    const datei = mapSevStoredDocument(raw, new Map());
    if (datei.baseObject && mitPdf.has(datei.baseObject)) continue;
    await schritt(`Datei ${datei.documentId}`, () => client.document(datei.documentId));
  }
}

/** Vorlagen wiederkehrender Belege und Rechnungen samt Dateien (sevdesk-dauerbelege, sevdesk-vorlagen-dateien, sevdesk-vorlagen) */
async function vorlagen(client: SevdeskClient, gelistet: Gelistet[], schritt: Schritt, melde: (text: string) => void) {
  melde("Vorlagen wiederkehrender Belege und Rechnungen …");
  for (const raw of (await schritt("Wiederkehrende Belege", () => alle(client.recurringVouchers()))) ?? []) {
    if ((raw.voucherType ?? "").toUpperCase() !== "RV") continue;
    await schritt(`Vorlage ${raw.id}`, async () => {
      await client.voucherPositions(String(raw.id));
      const documentId = refId(raw.document);
      if (documentId) await client.document(documentId);
    });
  }
  // Belege aus einer Vorlage ohne eigene Datei bekommen die Datei der Vorlage
  const ausVorlage = new Set<string>();
  for (const g of gelistet) {
    if (g.kind !== "voucher" || refId(g.raw.document)) continue;
    const origin = (g.raw as { origin?: Ref }).origin;
    if (origin?.objectName === "Voucher" && refId(origin)) ausVorlage.add(refId(origin)!);
  }
  for (const id of [...ausVorlage].sort())
    await schritt(`Vorlage ${id}`, async () => {
      const vorlage = await client.voucher(id);
      const documentId = refId(vorlage.document);
      if ((vorlage.voucherType ?? "").toUpperCase() !== "RV" || !documentId) return;
      await client.documentInfo(documentId);
      await client.document(documentId);
    });
  for (const raw of (await schritt("Wiederkehrende Rechnungen", () => alle(client.recurringInvoices()))) ?? [])
    if ((raw.invoiceType ?? "").toUpperCase() === "WKR") await schritt(`Rechnungsvorlage ${raw.id}`, () => client.invoicePositions(String(raw.id)));
}
