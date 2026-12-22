import { z } from "zod";
import { id, ref, sevContactSchema, str } from "./types.ts";

/* Zod-Schemas für Tags, eigene Kontaktfelder und Verlauf (#2377, #2378); Grundsätze wie in types.ts */

/** GET /Tag: Name eines Tags; an Objekte hängt ihn erst GET /TagRelation */
export const sevTagSchema = z.looseObject({ id, objectName: str, name: str });
export type SevTag = z.infer<typeof sevTagSchema>;

/** GET /TagRelation: ein Tag an einem Objekt (Voucher, Invoice, Order, CreditNote, Contact) */
export const sevTagRelationSchema = z.looseObject({ id, objectName: str, tag: ref, object: ref });
export type SevTagRelation = z.infer<typeof sevTagRelationSchema>;

/** GET /ContactCustomField: Wert eines eigenen Feldes an einem Kontakt; den Namen trägt die Einstellung (OpenAPI, im Testkonto leer) */
export const sevContactCustomFieldSchema = z.looseObject({ id, objectName: str, contact: ref, contactCustomFieldSetting: ref, value: str });
export type SevContactCustomField = z.infer<typeof sevContactCustomFieldSchema>;

/** GET /ContactCustomFieldSetting: Name und Beschreibung eines eigenen Kontaktfeldes */
export const sevContactCustomFieldSettingSchema = z.looseObject({ id, objectName: str, name: str, description: str });
export type SevContactCustomFieldSetting = z.infer<typeof sevContactCustomFieldSettingSchema>;

/**
 * GET /Feed, in der OpenAPI nicht beschrieben: der Reiter „Verlauf“ eines Objekts. `type.id` 1 ist eine Notiz (Text von
 * einer Person, `update` nach dem Bearbeiten später als `create`), alle anderen Typen sind Einträge des Systems mit festem
 * Text, Status oder Betrag; 2 („Kontakt angelegt“) trägt den Text "null" (belegt am Testkonto, Version 1.0).
 */
export const sevFeedSchema = z.looseObject({ id, objectName: str, create: str, update: str, object: ref, text: str, type: ref, user: ref });
export type SevFeed = z.infer<typeof sevFeedSchema>;

/*
 * Dateiablage, Zeiten und Textvorlagen (#3629), belegt am echten Konto (Version 1.0, 20.12.2026,
 * test-fixtures/sevdesk/buchhaltung-1.0/dateiablage.json und zeiten-textvorlagen.json)
 */

/**
 * GET /Document: eine Datei der Dateiablage. An einem Kontakt steht sie in dessen Ordner (`object`, `folder`); `baseObject`
 * zeigt auf die Rechnung oder den Auftrag, deren PDF sevDesk dort ablegt. Ohne `object` liegt sie ohne Bezug in der Ablage.
 * `filename` trägt keine Endung, die steht in `extension`. Dateien von Belegen (Voucher) liefert die Liste nicht.
 */
export const sevStoredDocumentSchema = z.looseObject({
  id,
  objectName: str,
  create: str,
  update: str,
  object: ref,
  baseObject: ref,
  folder: ref,
  filename: str,
  extension: str,
  mimeType: str,
  filesize: z.union([z.string(), z.number()]).nullish(),
  contentHash: str,
  description: str,
});
export type SevStoredDocument = z.infer<typeof sevStoredDocumentSchema>;

/** GET /DocumentFolder: Ordner der Dateiablage; je Kontakt einer unter „Kunden“ (id 1), `object` ist der ganze Kontakt */
export const sevDocumentFolderSchema = z.looseObject({ id, objectName: str, name: str, parent: ref, object: ref });
export type SevDocumentFolder = z.infer<typeof sevDocumentFolderSchema>;

/** GET /ContactTimeTracking: erfasste Zeit an einem Kontakt; `quantity` in Stunden, Beträge als Text */
export const sevContactTimeTrackingSchema = z.looseObject({
  id,
  objectName: str,
  contact: ref,
  employee: ref,
  date: str,
  status: z.union([z.string(), z.number()]).nullish(),
  billable: z.union([z.string(), z.number(), z.boolean()]).nullish(),
  quantity: z.union([z.string(), z.number()]).nullish(),
  taxRate: z.union([z.string(), z.number()]).nullish(),
  hourlyNet: z.union([z.string(), z.number()]).nullish(),
  sumNet: z.union([z.string(), z.number()]).nullish(),
  sumGross: z.union([z.string(), z.number()]).nullish(),
  usedAt: str,
  description: str,
});
export type SevContactTimeTracking = z.infer<typeof sevContactTimeTrackingSchema>;

/** GET /TextTemplate: Textvorlage; `objectType` RE, AN, MA, ALL, …, `textType` HEAD, FOOT, TEXT, SIGNATURE, `category` DOCUMENT oder MAIL */
export const sevTextTemplateSchema = z.looseObject({
  id,
  objectName: str,
  name: str,
  text: str,
  objectType: str,
  textType: str,
  category: str,
  main: z.union([z.string(), z.number(), z.boolean()]).nullish(),
});
export type SevTextTemplate = z.infer<typeof sevTextTemplateSchema>;

/** Wahrheitswert: sevDesk schreibt "1"/"0", die OpenAPI "true"/"false" */
const flag = z.union([z.string(), z.number(), z.boolean()]).nullish();
const numeric = z.union([z.string(), z.number()]).nullish();

/** Weitere Felder am Kontakt laut OpenAPI (#3629): Wahrheitswerte als "1"/"0", Zahlen als Text; kontaktfelder.ts */
export const sevContactDetailsSchema = sevContactSchema.extend({
  buyerReference: str,
  governmentAgency: flag,
  exemptVat: flag,
  defaultTimeToPay: numeric,
  defaultDiscountAmount: numeric,
  defaultDiscountPercentage: flag,
  defaultCashbackTime: numeric,
  defaultCashbackPercent: numeric,
  bankAccount: str,
  bankNumber: str,
  mandateReference: str,
});
export type SevContactWithDetails = z.infer<typeof sevContactDetailsSchema>;

/** Listen, die Haben nur archiviert (#3629), mit Pfad und Schema; abgerufen über SevdeskClient.archiveList */
export const SEV_ARCHIVE_LISTS = {
  /** Dateiablage: alle Dateien mit Ordner, Kontakt und `baseObject`; Dateien von Belegen sind nicht dabei */
  Document: { path: "/Document", schema: sevStoredDocumentSchema },
  DocumentFolder: { path: "/DocumentFolder", schema: sevDocumentFolderSchema },
  ContactTimeTracking: { path: "/ContactTimeTracking", schema: sevContactTimeTrackingSchema },
  TextTemplate: { path: "/TextTemplate", schema: sevTextTemplateSchema },
} as const;
export type SevArchiveList = keyof typeof SEV_ARCHIVE_LISTS;
export type SevArchiveListItem<K extends SevArchiveList> = z.infer<(typeof SEV_ARCHIVE_LISTS)[K]["schema"]>;
