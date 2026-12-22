import type { Cents } from "@haben/core";
import { lexToCents } from "../lexoffice/map.ts";
import { refId, sevNumber } from "./map.ts";
import { sevFlag } from "./kontaktfelder.ts";
import type { SevContactTimeTracking, SevTextTemplate } from "./types-zusatzdaten.ts";
import { sevPlainText } from "./vorlagen.ts";

/*
 * Zeiten und Textvorlagen aus sevDesk (#3629), nur fürs Archiv: Die Antworten bleiben unverändert in
 * sevdesk_list_snapshots, diese Funktionen lesen sie für den Jahresexport. Aufbau belegt am echten Konto (Version 1.0,
 * test-fixtures/sevdesk/buchhaltung-1.0/zeiten-textvorlagen.json).
 */

export interface SevTimeEntry {
  externalId: string;
  /** Kalendertag von `date`, wie sevDesk ihn in deutscher Zeit schreibt; null, wenn unlesbar */
  date: string | null;
  contactId: string | null;
  userId: string | null;
  /** `quantity` ist in Stunden; auf ganze Minuten gerundet */
  minutes: number;
  billable: boolean;
  /** Abgerechnet am (`usedAt`), Kalendertag; null = offen */
  usedAt: string | null;
  status: string;
  hourlyNet: Cents;
  sumNet: Cents;
  sumGross: Cents;
  taxRate: string;
  description: string;
}

const day = (value: string | null | undefined) => /^\d{4}-\d{2}-\d{2}/.exec(value ?? "")?.[0] ?? null;

export function mapSevTimeTracking(raw: SevContactTimeTracking): SevTimeEntry {
  return {
    externalId: String(raw.id),
    date: day(raw.date),
    contactId: raw.contact?.objectName === "Contact" ? refId(raw.contact) : null,
    userId: refId(raw.employee),
    minutes: Math.round(sevNumber(raw.quantity) * 60),
    billable: sevFlag(raw.billable),
    usedAt: day(raw.usedAt),
    status: raw.status == null ? "" : String(raw.status),
    hourlyNet: lexToCents(sevNumber(raw.hourlyNet)),
    sumNet: lexToCents(sevNumber(raw.sumNet)),
    sumGross: lexToCents(sevNumber(raw.sumGross)),
    taxRate: raw.taxRate == null ? "" : String(raw.taxRate),
    description: raw.description?.trim() ?? "",
  };
}

/** Belegarten der Textvorlagen, wie sevDesk sie im Feld `objectType` kürzt */
const OBJECT_TYPES: Record<string, string> = {
  ALL: "alle",
  RE: "Rechnung",
  AN: "Angebot",
  AB: "Auftragsbestätigung",
  LI: "Lieferschein",
  GU: "Gutschrift",
  MA: "Mahnung",
  PAYMENT_CONFIRMATION: "Zahlungsbestätigung",
};

const TEXT_TYPES: Record<string, string> = { HEAD: "Kopftext", FOOT: "Fußtext", TEXT: "Text", SIGNATURE: "Signatur" };

const CATEGORIES: Record<string, string> = { DOCUMENT: "Beleg", MAIL: "E-Mail" };

export interface SevTextTemplateRow {
  externalId: string;
  name: string;
  /** Belegart, etwa „Rechnung“; unbekannte Kürzel bleiben, wie sevDesk sie schreibt */
  objectType: string;
  textType: string;
  category: string;
  /** Vorgabe für die Belegart */
  main: boolean;
  /** Ohne HTML, für den Export lesbar; das HTML steht daneben */
  text: string;
  html: string;
}

export function mapSevTextTemplate(raw: SevTextTemplate): SevTextTemplateRow {
  const label = (labels: Record<string, string>, value: string | null | undefined) => (value ? (labels[value] ?? value) : "");
  return {
    externalId: String(raw.id),
    name: raw.name?.trim() ?? "",
    objectType: label(OBJECT_TYPES, raw.objectType),
    textType: label(TEXT_TYPES, raw.textType),
    category: label(CATEGORIES, raw.category),
    main: sevFlag(raw.main),
    text: sevPlainText(raw.text),
    html: raw.text ?? "",
  };
}
