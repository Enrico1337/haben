import { z } from "zod";
import { all, checkAborted, type Connection, createConnection, json, optionalFile, pages, request, type SevdeskClientOptions } from "./anfragen.ts";
import { parseJson } from "./antwort.ts";
import { invoiceXml } from "./e-rechnung-xml.ts";
import { DATEV_EXPORT_QUERY } from "./datev-auftrag.ts";
import { DATEV_EXPORT_MAX_BYTES, downloadDatevExport } from "./datev-download.ts";
import { SevdeskApiError } from "./error.ts";
import { byParent } from "./nach-beleg.ts";
import {
  listSchema,
  sevAccountingTypeSchema,
  sevBookkeepingVersionSchema,
  sevCheckAccountSchema,
  sevCheckAccountTransactionLogSchema,
  sevCheckAccountTransactionSchema,
  sevCommunicationWaySchema,
  sevContactAddressSchema,
  sevContactSchema,
  sevCreditNoteSchema,
  sevDocumentPosSchema,
  sevDocumentSchema,
  sevInvoiceSchema,
  sevOrderSchema,
  sevPartSchema,
  sevRelatedObjectsResponseSchema,
  sevUnitySchema,
  sevVoucherPosSchema,
  sevVatReportSchema,
  sevTaxSetSchema,
  sevVoucherSchema,
  type SevAccountingType,
  type SevCheckAccount,
  type SevCheckAccountTransaction,
  type SevCheckAccountTransactionLog,
  type SevCommunicationWay,
  type SevContact,
  type SevContactAddress,
  type SevCreditNote,
  type SevDocument,
  type SevDocumentPos,
  type SevFile,
  type SevInvoice,
  type SevOrder,
  type SevPart,
  type SevUnity,
  type SevVatReport,
  type SevTaxSet,
  type SevVoucher,
  type SevVoucherPos,
} from "./types.ts";
import { type SevAsset, sevAssetSchema } from "./types-anlagen.ts";
import {
  SEV_ARCHIVE_LISTS,
  sevContactCustomFieldSchema,
  sevContactCustomFieldSettingSchema,
  sevFeedSchema,
  sevTagRelationSchema,
  sevTagSchema,
  type SevArchiveListItem,
  type SevContactCustomField,
  type SevContactCustomFieldSetting,
  type SevFeed,
  type SevTag,
  type SevTagRelation,
} from "./types-zusatzdaten.ts";
import { type SevAccountingContact, sevAccountingContactSchema } from "./personenkonten.ts";
import { type SevAccountingCorrection, sevAccountingCorrectionSchema, type SevStatusLog, sevStatusLogSchema } from "./zahlungsverlauf.ts";

export { SevdeskApiError };

/**
 * Lesender Client für die sevDesk-API. Alle Requests laufen nacheinander durch eine Drossel.
 * Der API-Token steht unverändert im Header Authorization.
 *
 * Die zurückgegebenen Objekte sind das vollständige JSON der API und können so archiviert werden.
 */
export class SevdeskClient {
  readonly #connection: Connection;

  constructor(options: SevdeskClientOptions) {
    this.#connection = createConnection(options);
  }

  // ------------------------------------------------------------ Endpunkte

  /** "1.0" oder "2.0"; dient zugleich als Prüfung des Tokens. */
  async bookkeepingSystemVersion(): Promise<string> {
    const data = await json(this.#connection, "/Tools/bookkeepingSystemVersion", {}, sevBookkeepingVersionSchema);
    return data.objects.version ?? "";
  }

  /** Alle Kontakte, Organisationen und Personen (depth=1). */
  contacts(): AsyncGenerator<SevContact> {
    return pages(this.#connection, "/Contact", { depth: "1" }, sevContactSchema);
  }

  /** Debitor- und Kreditornummern der Kontakte (DATEV-Personenkonten), auch zu gelöschten Kontakten */
  accountingContacts(): AsyncGenerator<SevAccountingContact> {
    return pages(this.#connection, "/AccountingContact", {}, sevAccountingContactSchema);
  }

  /** Alle Adressen; mit dem Land samt ISO-Code. */
  contactAddresses(): AsyncGenerator<SevContactAddress> {
    return pages(this.#connection, "/ContactAddress", { embed: "country" }, sevContactAddressSchema);
  }

  /** Alle E-Mail-Adressen. */
  emailAddresses(): AsyncGenerator<SevCommunicationWay> {
    return pages(this.#connection, "/CommunicationWay", { type: "EMAIL" }, sevCommunicationWaySchema);
  }

  invoices(): AsyncGenerator<SevInvoice> {
    return pages(this.#connection, "/Invoice", {}, sevInvoiceSchema);
  }

  /** Mahnungen; die Liste ohne Filter enthält sie nicht (test-fixtures/sevdesk, Buchhaltungsversion 1.0). */
  dunnings(): AsyncGenerator<SevInvoice> {
    return pages(this.#connection, "/Invoice", { invoiceType: "MA" }, sevInvoiceSchema);
  }

  /** Übermittelte Umsatzsteuer-Voranmeldungen samt Testfällen (testCase 1); Protokoll-PDF unter document (Version 1.0 belegt). */
  vatReports(): AsyncGenerator<SevVatReport> {
    return pages(this.#connection, "/VatReport", {}, sevVatReportSchema);
  }

  /** Eigene Steuerarten (taxType custom eines Belegs verweist per taxSet darauf), mit den Kennzahlen der Voranmeldung (Version 1.0 belegt). */
  taxSets(): AsyncGenerator<SevTaxSet> {
    return pages(this.#connection, "/TaxSet", {}, sevTaxSetSchema);
  }

  /** Vorlagen wiederkehrender Rechnungen; ohne den Filter invoiceType=WKR fehlen sie in GET /Invoice (Version 1.0 belegt). */
  recurringInvoices(): AsyncGenerator<SevInvoice> {
    return pages(this.#connection, "/Invoice", { invoiceType: "WKR" }, sevInvoiceSchema);
  }

  creditNotes(): AsyncGenerator<SevCreditNote> {
    return pages(this.#connection, "/CreditNote", {}, sevCreditNoteSchema);
  }

  vouchers(): AsyncGenerator<SevVoucher> {
    return pages(this.#connection, "/Voucher", {}, sevVoucherSchema);
  }

  /** Vorlagen wiederkehrender Belege; die Liste ohne Filter enthält sie in Version 1.0 auch, mit Filter sicher nur sie. */
  recurringVouchers(): AsyncGenerator<SevVoucher> {
    return pages(this.#connection, "/Voucher", { voucherType: "RV" }, sevVoucherSchema);
  }

  /** Ein Beleg, auch eine Vorlage wiederkehrender Belege (RV); sevDesk liefert ihn als Liste mit einem Eintrag. */
  async voucher(voucherId: string): Promise<SevVoucher> {
    const path = `/Voucher/${enc(voucherId)}`;
    const data = await json(this.#connection, path, {}, listSchema(sevVoucherSchema));
    if (data.objects.length !== 1 || String(data.objects[0]!.id) !== voucherId) throw new SevdeskApiError("Beleg nicht eindeutig gefunden.", 200, path);
    return data.objects[0]!;
  }

  /** Zahlungskonten: Bank, Kasse, Zahlungsdienst; IBAN und Kontostand bleiben in der Antwort */
  checkAccounts(): AsyncGenerator<SevCheckAccount> {
    return pages(this.#connection, "/CheckAccount", {}, sevCheckAccountSchema);
  }

  /**
   * Stand eines Zahlungskontos am Ende des Tages: die Summe aller Umsätze, die sevDesk kennt, gleich welcher Status. Kein
   * Kontostand der Bank, wenn sevDesk frühe Umsätze nicht kennt (OpenAPI getBalanceAtDate; im Konto belegt, test-fixtures).
   * sevDesk liefert Text ohne Nullen am Ende („-23.8“, „0“).
   */
  async balanceAtDate(checkAccountId: string, date: string): Promise<string> {
    const data = await json(
      this.#connection,
      `/CheckAccount/${enc(checkAccountId)}/getBalanceAtDate`,
      { date },
      z.looseObject({ objects: z.union([z.string(), z.number()]) }),
    );
    return String(data.objects);
  }

  /**
   * Alle Bankumsätze aller Zahlungskonten, auch die ohne Zuordnung zu einem Beleg (offen, privat, Umbuchung). Ohne Filter
   * liefert sevDesk jeden Umsatz einmal (Version 1.0 belegt, test-fixtures/sevdesk).
   */
  checkAccountTransactions(): AsyncGenerator<SevCheckAccountTransaction> {
    return pages(this.#connection, "/CheckAccountTransaction", {}, sevCheckAccountTransactionSchema);
  }

  /**
   * Alle Zuordnungen von Bankumsätzen zu Belegen, mit eingebettetem Umsatz. Ein Filter auf das Objekt (object[id])
   * ignoriert V1, deshalb seitenweise alle und die Zuordnung in map.ts.
   */
  checkAccountTransactionLogs(): AsyncGenerator<SevCheckAccountTransactionLog> {
    return pages(this.#connection, "/CheckAccountTransactionLog", { embed: "checkAccountTransaction" }, sevCheckAccountTransactionLogSchema);
  }

  /** Kontostamm eines Buchungskontos mit der Nummer eigener Konten (#3629); als Liste mit einem Eintrag oder als Objekt. */
  async accountingType(accountingTypeId: string): Promise<SevAccountingType> {
    const path = `/AccountingType/${enc(accountingTypeId)}`;
    const data = await json(
      this.#connection,
      path,
      { embed: "accountingSystemNumber" },
      z.looseObject({ objects: z.union([z.array(sevAccountingTypeSchema), sevAccountingTypeSchema]) }),
    );
    const objects = Array.isArray(data.objects) ? data.objects : [data.objects];
    if (objects.length !== 1 || String(objects[0]!.id) !== accountingTypeId) throw new SevdeskApiError("Buchungskonto nicht eindeutig gefunden.", 200, path);
    return objects[0]!;
  }

  /** Anlagenverzeichnis mit eingebettetem Buchungskonto; nur lesen, sevDesk liefert keine bisherige AfA */
  assets(): AsyncGenerator<SevAsset> {
    return pages(this.#connection, "/Asset", { embed: "accountingType" }, sevAssetSchema);
  }

  /** Artikel, aktive und inaktive */
  parts(): AsyncGenerator<SevPart> {
    return pages(this.#connection, "/Part", {}, sevPartSchema);
  }

  /** Einheiten, feste von sevDesk und eigene; Artikel nennen sie nur als ID */
  unities(): AsyncGenerator<SevUnity> {
    return pages(this.#connection, "/Unity", {}, sevUnitySchema);
  }

  /** Tags; welche an welchem Objekt hängen, liefert tagRelations() */
  tags(): AsyncGenerator<SevTag> {
    return pages(this.#connection, "/Tag", {}, sevTagSchema);
  }

  /** Zuordnungen von Tags an Objekte, ohne embed: mit embed=tag,object bricht sevDesk an einem gelöschten Beleg mit 404 ab */
  tagRelations(): AsyncGenerator<SevTagRelation> {
    return pages(this.#connection, "/TagRelation", {}, sevTagRelationSchema);
  }

  /** Werte eigener Kontaktfelder */
  contactCustomFields(): AsyncGenerator<SevContactCustomField> {
    return pages(this.#connection, "/ContactCustomField", {}, sevContactCustomFieldSchema);
  }

  /** Eigene Kontaktfelder: Name und Beschreibung */
  contactCustomFieldSettings(): AsyncGenerator<SevContactCustomFieldSetting> {
    return pages(this.#connection, "/ContactCustomFieldSetting", {}, sevContactCustomFieldSettingSchema);
  }

  /** Verlauf aller Objekte (GET /Feed, nicht in der OpenAPI): Notizen und Einträge des Systems */
  feed(): AsyncGenerator<SevFeed> {
    return pages(this.#connection, "/Feed", {}, sevFeedSchema);
  }

  orders(): AsyncGenerator<SevOrder> {
    return pages(this.#connection, "/Order", {}, sevOrderSchema);
  }

  async order(orderId: string): Promise<SevOrder> {
    const path = `/Order/${enc(orderId)}`;
    const data = await json(this.#connection, path, {}, listSchema(sevOrderSchema));
    if (data.objects.length !== 1 || String(data.objects[0]!.id) !== orderId)
      throw new SevdeskApiError("Auftragsdokument nicht eindeutig gefunden.", 200, path);
    return data.objects[0]!;
  }

  /** Nur nach frischer Prüfung der Buchhaltungsversion (1.0 oder 2.0) im Import; preventSendBy, keine Wiederholung und keine Weiterleitung. */
  orderPdf(orderId: string): Promise<SevFile | null> {
    return optionalFile(this.#connection, `/Order/${enc(orderId)}/getPdf`, { preventSendBy: "true" }, { maxRetries: 0, redirect: "error" });
  }

  async orderPositions(orderId: string): Promise<SevDocumentPos[]> {
    return all(this.#connection, `/Order/${enc(orderId)}/getPositions`, {}, sevDocumentPosSchema);
  }

  async orderRelatedObjects(orderId: string) {
    const data = await json(this.#connection, `/Order/${enc(orderId)}/getRelatedObjects`, {}, sevRelatedObjectsResponseSchema);
    return data.objects;
  }

  /**
   * Alle Positionen einer Belegart in einem Durchgang, nach Beleg: eine Anfrage je 100 Positionen statt einer je Beleg.
   * Inhalt Feld für Feld wie beim Abruf je Beleg (Version 1.0 belegt, test-fixtures/sevdesk/…/positionen-massenabruf.json);
   * `GET /InvoicePos` liefert auch die Positionen der Vorlagen wiederkehrender Rechnungen.
   */
  async allDocumentPositions(kind: "invoice" | "order" | "creditNote"): Promise<Map<string, SevDocumentPos[]>> {
    const path = { invoice: "/InvoicePos", order: "/OrderPos", creditNote: "/CreditNotePos" }[kind];
    return byParent(await all(this.#connection, path, {}, sevDocumentPosSchema), kind);
  }

  async allVoucherPositions(): Promise<Map<string, SevVoucherPos[]>> {
    return byParent(await all(this.#connection, "/VoucherPos", {}, sevVoucherPosSchema), "voucher");
  }

  async invoicePositions(invoiceId: string): Promise<SevDocumentPos[]> {
    return all(this.#connection, `/Invoice/${enc(invoiceId)}/getPositions`, {}, sevDocumentPosSchema);
  }

  async creditNotePositions(creditNoteId: string): Promise<SevDocumentPos[]> {
    return all(this.#connection, "/CreditNotePos", { "creditNote[id]": creditNoteId, "creditNote[objectName]": "CreditNote" }, sevDocumentPosSchema);
  }

  async voucherPositions(voucherId: string): Promise<SevVoucherPos[]> {
    return all(this.#connection, "/VoucherPos", { "voucher[id]": voucherId, "voucher[objectName]": "Voucher" }, sevVoucherPosSchema);
  }

  /** PDF einer Rechnung. preventSendBy: der Abruf darf die Rechnung nicht als versendet markieren. */
  async invoicePdf(invoiceId: string): Promise<SevFile | null> {
    return optionalFile(this.#connection, `/Invoice/${enc(invoiceId)}/getPdf`, { preventSendBy: "true" });
  }

  async creditNotePdf(creditNoteId: string): Promise<SevFile | null> {
    return optionalFile(this.#connection, `/CreditNote/${enc(creditNoteId)}/getPdf`, { preventSendBy: "true" });
  }

  /** E-Rechnungs-XML; null, wenn die Rechnung keine E-Rechnung ist. */
  invoiceXml(invoiceId: string): Promise<SevFile | null> {
    return invoiceXml(this.#connection, `/Invoice/${enc(invoiceId)}/getXml`);
  }

  /** Angaben zu einer Datei ohne ihren Inhalt; sevDesk liefert sie als Liste mit einem Eintrag oder als Objekt. */
  async documentInfo(documentId: string): Promise<SevDocument> {
    const path = `/Document/${enc(documentId)}`;
    const data = await json(this.#connection, path, {}, z.looseObject({ objects: z.union([z.array(sevDocumentSchema), sevDocumentSchema]) }));
    const objects = Array.isArray(data.objects) ? data.objects : [data.objects];
    if (objects.length !== 1 || String(objects[0]!.id) !== documentId) throw new SevdeskApiError("Datei nicht eindeutig gefunden.", 200, path);
    return objects[0]!;
  }

  /** Listen nur fürs Archiv: Dateiablage, Ordner, Zeiten und Textvorlagen (#3629, SEV_ARCHIVE_LISTS) */
  archiveList<K extends keyof typeof SEV_ARCHIVE_LISTS>(name: K): AsyncGenerator<SevArchiveListItem<K>> {
    return pages(this.#connection, SEV_ARCHIVE_LISTS[name].path, {}, SEV_ARCHIVE_LISTS[name].schema) as AsyncGenerator<SevArchiveListItem<K>>;
  }

  /** Korrekturen zu Zahlungsdifferenzen (Skonto, Gebühren, Sonstiges …), nicht in der OpenAPI (#3629) */
  accountingCorrections(): AsyncGenerator<SevAccountingCorrection> {
    return pages(this.#connection, "/AccountingCorrection", {}, sevAccountingCorrectionSchema);
  }

  /** Statusverlauf einer Belegart mit Tag und Betrag jeder Zahlung, nicht in der OpenAPI (#3629) */
  statusLogs(kind: "Invoice" | "Voucher" | "CreditNote"): AsyncGenerator<SevStatusLog> {
    return pages(this.#connection, `/${kind}Log`, {}, sevStatusLogSchema);
  }

  // ------------------------------------------------------------ DATEV-Export (#472)

  /**
   * Startet einen DATEV-Exportauftrag (Buchungsstapel und Stammdaten als ZIP) für den Zeitraum. **Der einzige Aufruf, der
   * in sevDesk etwas anlegt:** sevDesk nimmt ihn nur als POST an. `enshrineDocuments` steht fest auf `false`, nichts wird
   * festgeschrieben, und es gibt keine Wiederholung, damit kein zweiter Auftrag entsteht. Belegt an einem echten Konto
   * (Version 1.0): Belege, Rechnungen, Gutschriften und Bankumsätze waren danach unverändert
   * (test-fixtures/sevdesk/buchhaltung-1.0/datev-exportauftrag.json). `accountingYearBegin` setzt Haben nie.
   */
  async createDatevExportJob(from: string, to: string): Promise<string> {
    const path = "/Export/createDatevCsvZipExportJob";
    const res = await request(this.#connection, path, DATEV_EXPORT_QUERY(from, to), "application/json", { method: "POST", maxRetries: 0, redirect: "error" });
    const data = parseJson(res, path, z.looseObject({ objects: z.string().min(1) }));
    return data.objects;
  }

  /** Kennung, mit der sich der Fortschritt eines Exportauftrags abfragen lässt */
  async datevExportProgressHash(jobId: string): Promise<string> {
    const data = await json(
      this.#connection,
      "/Progress/generateDownloadHash",
      { jobId },
      z.looseObject({ objects: z.looseObject({ progressHash: z.string().min(1) }) }),
    );
    return data.objects.progressHash;
  }

  /** Fortschritt in Prozent; null, solange sevDesk den Auftrag noch nicht kennt (`objects: false`) */
  async datevExportProgress(hash: string): Promise<{ percent: number; failure: boolean; errors: unknown[] } | null> {
    const schema = z.looseObject({
      objects: z.union([z.literal(false), z.looseObject({ percent: z.number(), failure: z.boolean().optional(), errors: z.array(z.unknown()).optional() })]),
    });
    const data = await json(this.#connection, "/Progress/getProgress", { hash }, schema);
    if (data.objects === false) return null;
    return { percent: data.objects.percent, failure: data.objects.failure ?? false, errors: data.objects.errors ?? [] };
  }

  /** Link und Dateiname des fertigen Exports */
  async datevExportDownloadInfo(jobId: string): Promise<{ link: string; filename: string | null }> {
    const schema = z.looseObject({ objects: z.looseObject({ link: z.string().min(1), filename: z.string().nullish() }) });
    const data = await json(this.#connection, "/ExportJob/jobDownloadInfo", { jobId }, schema);
    return { link: data.objects.link, filename: data.objects.filename ?? null };
  }

  /** Lädt die ZIP-Datei über den Link aus `datevExportDownloadInfo`, nur vom Dateispeicher von sevDesk (`downloadDatevExport`) */
  async datevExportDownload(link: string, maxBytes = DATEV_EXPORT_MAX_BYTES): Promise<Uint8Array> {
    checkAborted(this.#connection, "/ExportJob/download");
    return downloadDatevExport(this.#connection.fetch, link, { signal: this.#connection.signal, maxBytes });
  }

  /** Datei eines Belegs (Document); null, wenn sevDesk sie nicht herausgibt (404). */
  async document(documentId: string): Promise<SevFile | null> {
    return optionalFile(this.#connection, `/Document/${enc(documentId)}/download`, {});
  }
}

// ------------------------------------------------------------ Hilfsfunktionen

function enc(id: string): string {
  return encodeURIComponent(id);
}
