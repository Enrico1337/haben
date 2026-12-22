import type { Uebergangskorrektur, Allocation, Gesellschafterbeschluss, KommunikationEintrag } from "@haben/core";
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  index,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import type { Buyer, DeliveryAddress, DeliveryNoteDocument, InvoiceDocument, Letterhead, NumberedConfirmationDocument, Seller } from "@haben/dokumente";
import type { BankCsvMapping, ImportMovement, ParsedTransaction, WebOmittedCounts } from "@haben/import";
import type { LetterheadDesign, OutgoingTaxDetails, Section4Provision, VatTerritory } from "@haben/core";
import { ABRUF_ANBIETER, ABRUF_AUSLOESER, ABRUF_ERGEBNISSE, type AbrufBezug } from "../../lib/abrufprotokoll.ts";
import {
  ASSET_KIND_KEYS,
  ASSET_METHOD_KEYS,
  BERICHTIGUNG_15A_GRUND_KEYS,
  CAR_DRIVE_KEYS,
  INVOICE_PAYMENT_METHODS,
  PAYMENT_METHODS,
  PRICE_MODES,
  EINKUNFTSART_KEYS,
  RECHTSFORM_KEYS,
  SPHAEREN_AUSWAHL,
  TAX_TREATMENT_KEYS,
  SELF_ASSESSED_TAX_KEYS,
  EXCHANGE_RATE_SOURCE_KEYS,
  DAUERBELEG_STATUS_KEYS,
  STEUERART_KEYS,
  STEUER_POSTEN_KEYS,
  DARLEHENSGEBER_KEYS,
  DARLEHEN_LAUFZEIT_KEYS,
  DARLEHEN_TEIL_KEYS,
  BAREINNAHME_BEHANDLUNG_KEYS,
  DARLEHEN_ZWECK_KEYS,
  DEFAULT_PLAN_TEMPLATES,
  QUOTE_LINE_KINDS,
  type PaymentPlanRow,
  type PlanTemplate,
  type AssetKind,
  type AssetMethod,
  type PrivateUse,
  type PrivateUseRate,
  type AssetWithdrawal,
  type MailNamedTemplate,
  type MailTemplates,
  type SkontoStufe,
  type TaxShare,
  type DirektKategorie,
  BESCHAEFTIGUNGSARTEN,
  KONFESSIONEN,
  type Beschaeftigungsart,
  type Bestandteil,
  type Konfession,
  type LohnStammdaten,
  type LstaKennzahlen,
  type SvBeitraege,
  type BasisPoints,
  type Cents,
  type KirchensteuerSatz,
  type Millis,
  type Prozent,
  PAYMENT_PROVIDER_KEYS,
  INVOICE_RECURRENCE_PATTERN,
  RECURRENCE_KEYS,
  SERVICE_PERIOD_KEYS,
} from "@haben/core";
import type { DauerbelegBetrag, LstbWerte } from "@haben/core";
import { geprueftesJsonb, gespeichertesMahnwesen, pauschalenDetails } from "./jsonb.ts";
import { freitexte, positionsText, suchformSpalte, textebeneVektor } from "./volltext.ts";

export * from "./auth-schema.ts";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/** Liste von JSON-Pfaden (jsonpath[]), etwa die Verweise eines Siegel-Formats auf Inhalte */
const jsonpathArray = customType<{ data: string[]; driverData: string[] }>({
  dataType: () => "jsonpath[]",
});

export const bundeslandEnum = pgEnum("bundesland", ["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH"]);

export const versteuerungEnum = pgEnum("versteuerung", ["ist", "soll"]);

export const kontenrahmenEnum = pgEnum("kontenrahmen", ["SKR03", "SKR04"]);

export const invoiceFormatEnum = pgEnum("invoice_format", ["zugferd", "xrechnung-cii", "xrechnung-ubl"]);

export interface TaxpayerPerson {
  idnr: string;
  anrede: "Herrn" | "Frau";
  vorname: string;
  name: string;
  /** JJJJ-MM-TT */
  geburtsdatum: string;
}

/**
 * Persönliche Angaben für Postfach, Nachrichten und Bankverbindung beim Finanzamt. Was nur die Einkommensteuererklärung
 * brauchte (Religion, Beruf, Ehegatte, Veranlagung, Heiratsdatum), hat die Migration 0452 gelöscht (#2739).
 */
export interface TaxpayerData {
  a?: TaxpayerPerson;
  /** Keine Einkommensteuer-Vorauszahlungen festgesetzt: dann keine Hinweise im Fristenkalender (#1240) */
  keineVorauszahlungen?: boolean;
}

/** Firmendaten, genau eine Zeile (id = 1). */
export const company = pgTable(
  "company",
  {
    id: smallint("id").primaryKey().default(1),
    name: text("name").notNull().default(""),
    strasse: text("strasse").notNull().default(""),
    plz: text("plz").notNull().default(""),
    ort: text("ort").notNull().default(""),
    /**
     * Abweichende Postanschrift für die Belege (#923), etwa c/o bei einem Dienstleister oder ein Postfach. Der Zusatz steht
     * zwischen Name und Straße, in der E-Rechnung BT-36. Ohne Straße gilt die Anschrift oben; ELSTER, Lohn und
     * Bescheinigungen nehmen immer die.
     */
    postanschriftAdresszusatz: text("postanschrift_adresszusatz").notNull().default(""),
    postanschriftStrasse: text("postanschrift_strasse").notNull().default(""),
    postanschriftPlz: text("postanschrift_plz").notNull().default(""),
    postanschriftOrt: text("postanschrift_ort").notNull().default(""),
    email: text("email").notNull().default(""),
    steuernummer: text("steuernummer").notNull().default(""),
    ustId: text("ust_id").notNull().default(""),
    /** WEEE-Registrierungsnummer der Stiftung ear (§ 6 ElektroG), für alle Rechtsformen; steht im Fuß der Belege und in BT-33, leer = keine */
    weeeNummer: text("weee_nummer").notNull().default(""),
    finanzamt: text("finanzamt").notNull().default(""),
    bundesland: bundeslandEnum("bundesland"),
    versteuerung: versteuerungEnum("versteuerung").notNull().default("ist"),
    telefon: text("telefon").notNull().default(""),
    bank: text("bank").notNull().default(""),
    iban: text("iban").notNull().default(""),
    bic: text("bic").notNull().default(""),
    /** Inhaber des Kontos, wenn nicht der Firmenname; leer = Firmenname (GiroCode, BT-85) */
    kontoinhaber: text("kontoinhaber").notNull().default(""),
    /** Gläubiger-Identifikationsnummer für SEPA-Lastschriften (#445), von der Bundesbank vergeben; leer = keine */
    glaeubigerId: text("glaeubiger_id").notNull().default(""),
    kontenrahmen: kontenrahmenEnum("kontenrahmen").notNull().default("SKR03"),
    /** Einzelunternehmen oder Kapitalgesellschaft (GmbH, UG); fest ab der ersten Buchung (drizzle/0096) */
    rechtsform: text("rechtsform", { enum: RECHTSFORM_KEYS }).notNull().default("einzelunternehmen"),
    /** Festgeschriebener Bilanzbeginn zum 1. Januar; null lässt die bisherige Gewinnermittlung bestehen (#418). */
    bilanzAbJahr: smallint("bilanz_ab_jahr"),
    /** EÜR-Wechsel oder Einstieg mit bereits bestehender Bilanzierung; nur über die geprüfte Eröffnung gesetzt. */
    bilanzEinstieg: text("bilanz_einstieg", { enum: ["wechsel", "direkt"] }),
    /** GmbH und UG: Sitz laut Gesellschaftsvertrag (leer = Ort der Anschrift), Registergericht und Handelsregisternummer (§ 264 Abs. 1a HGB) */
    sitz: text("sitz").notNull().default(""),
    registergericht: text("registergericht").notNull().default(""),
    registernummer: text("registernummer").notNull().default(""),
    /** GmbH und UG: alle Geschäftsführer, einer je Zeile, und ggf. der Vorsitzende des Aufsichtsrats (§ 35a Abs. 1 GmbHG) */
    geschaeftsfuehrer: text("geschaeftsfuehrer").notNull().default(""),
    aufsichtsratVorsitz: text("aufsichtsrat_vorsitz").notNull().default(""),
    paymentTermDays: smallint("payment_term_days").notNull().default(14),
    /**
     * Eigener Satz unter der Summe (#1211), mit den Belegplatzhaltern (packages/core/src/beleg-platzhalter.ts): Zahlungssatz
     * der Rechnung und Schlusssatz des Angebots, nur auf Belegen in Deutsch; leer = Vorgabe (SATZ_VORGABE)
     */
    zahlungssatz: text("zahlungssatz").notNull().default(""),
    schlusssatzAngebot: text("schlusssatz_angebot").notNull().default(""),
    /** Vorgabe für das Skonto neuer Rechnungen, je Stufe Frist in Tagen und Satz in Basispunkten; leer = kein Skonto */
    skonto: jsonb("skonto").$type<SkontoStufe[]>().notNull().default([]),
    defaultFormat: invoiceFormatEnum("default_format").notNull().default("zugferd"),
    /** Vorlagen für den Zahlungsplan im Angebot, z. B. „30/40/30“ und „50/50“ */
    paymentPlanTemplates: jsonb("payment_plan_templates").$type<PlanTemplate[]>().notNull().default(DEFAULT_PLAN_TEMPLATES),
    /** Kleinunternehmer nach § 19 UStG: Rechnungen ohne Umsatzsteuer, keine Voranmeldung, kein Vorsteuerabzug */
    kleinunternehmer: boolean("kleinunternehmer").notNull().default(false),
    /**
     * Regelbesteuerung ab (#2772): Tag, ab dem nach dem Kleinunternehmer die Regelbesteuerung gilt, für die Einrichtung
     * nach dem Wechsel auch ohne Kleinunternehmer in Haben. Steht im Snapshot des Protokolls (kleinunternehmerStand);
     * null = ab dem Tag der Umstellung bzw. nie Kleinunternehmer. Sperre: haben_check_company_settings
     */
    regelbesteuerungAb: date("regelbesteuerung_ab", { mode: "string" }),
    foundedOn: date("founded_on", { mode: "string" }),
    /**
     * Monat, in dem das Wirtschaftsjahr beginnt (#701): 1 = Kalenderjahr, 10 = 01.10. bis 30.09. Ab der ersten Buchung
     * oder dem ersten Jahresabschluss fest (haben_check_company_wirtschaftsjahr); Recht und Rechnung in packages/core/src/wirtschaftsjahr.ts
     */
    wirtschaftsjahrBeginn: smallint("wirtschaftsjahr_beginn").notNull().default(1),
    /** Nur steuerfreie Umsätze, die den Vorsteuerabzug ausschließen (§ 15 Abs. 2 Satz 1 Nr. 1 UStG), etwa nach § 4 Nr. 14 oder 21 UStG: Vorgabe für Belege */
    ohneVorsteuerabzug: boolean("ohne_vorsteuerabzug").notNull().default(false),
    /** Für die Anlage EÜR: Einkunftsart und Art des Betriebs */
    einkunftsart: text("einkunftsart", { enum: EINKUNFTSART_KEYS }),
    taetigkeit: text("taetigkeit").notNull().default(""),
    /** Nummernformate mit Platzhaltern {JJJJ}, {JJ}, {MM}, {N…} (packages/core/src/number-format.ts) */
    invoiceNumberFormat: text("invoice_number_format").notNull().default("{JJJJ}-{NNN}"),
    quoteNumberFormat: text("quote_number_format").notNull().default("AN-{JJJJ}-{NNN}"),
    /** Lieferscheine (#2479) und Auftragsbestätigungen (#3610) */
    deliveryNoteNumberFormat: text("delivery_note_number_format").notNull().default("LS-{JJJJ}-{NNN}"),
    orderConfirmationNumberFormat: text("order_confirmation_number_format").notNull().default("AB-{JJJJ}-{NNN}"),
    /** Zähler je Kreis: false = beginnt jedes Jahr bei 1, true = läuft über den Jahreswechsel weiter (#328) */
    invoiceCounterRunning: boolean("invoice_counter_running").notNull().default(false),
    quoteCounterRunning: boolean("quote_counter_running").notNull().default(false),
    orderConfirmationCounterRunning: boolean("order_confirmation_counter_running").notNull().default(false),
    deliveryNoteCounterRunning: boolean("delivery_note_counter_running").notNull().default(false),
    /** Zähler je Kunde: eigener Nummernkreis pro Kontakt statt gemeinsamem Kreis; {KUNDENNR} wird im Format Pflicht (#1426) */
    invoiceCounterPerCustomer: boolean("invoice_counter_per_customer").notNull().default(false),
    quoteCounterPerCustomer: boolean("quote_counter_per_customer").notNull().default(false),
    /** Kundennummern automatisch, z. B. "K-{NNNN}"; leer = von Hand. Der Zähler läuft durch, ohne Jahr */
    customerNumberFormat: text("customer_number_format").notNull().default(""),
    customerNumberNext: integer("customer_number_next").notNull().default(1),
    /** Für den DATEV-Export: Nummern bei der Steuerberatung */
    datevBeraterNr: text("datev_berater_nr").notNull().default(""),
    datevMandantNr: text("datev_mandant_nr").notNull().default(""),
    /**
     * DATEV-Personenkonten im Buchungsstapel ab diesem Jahr (#327); null = Sammelkonten. Gilt ab einem Jahresbeginn; eine
     * Änderung, die abgelaufene oder laufende Jahre mit Buchungen trifft, braucht eine ausdrückliche Bestätigung.
     */
    datevPersonenkontenAb: integer("datev_personenkonten_ab"),
    /**
     * Früheres Stichjahr (#542). Haben liest es nicht mehr (#1116): Migration 0275 hat es nach journal_umstellung übernommen.
     * Die Spalte bleibt, damit eine Instanz, die die Prüfung beim Update nicht besteht, auf derselben Datenbank mit der
     * bisherigen Version weiterlaufen kann; sie entfällt mit modules/umstellung.
     */
    journalAb: integer("journal_ab"),
    /** Persönliche Angaben für ELSTER (Postfach, Bankverbindung): Person A */
    taxpayer: jsonb("taxpayer").$type<TaxpayerData>().notNull().default({}),
    /** Vorgabe für den Privatanteil in Prozent je Belegkategorie, z. B. { telefon: 20 } */
    privateShares: jsonb("private_shares").$type<Record<string, Prozent>>().notNull().default({}),
    /**
     * Mahnwesen: Basiszinssatz (null = keine Verzugszinsen), Mahngebühr je Stufe,
     * Zahlungsfrist in Tagen. autoBaseRate: Basiszinssatz von der Bundesbank automatisch abrufen (ausdrücklich
     * einzuschalten); baseRateSince: Halbjahr (JJJJ-01 oder JJJJ-07), für das der Abruf den Satz bestätigt hat.
     * Beide fehlen in älteren Zeilen.
     */
    dunning: geprueftesJsonb("dunning", gespeichertesMahnwesen)
      .notNull()
      .default({ baseRate: null, fees: { "1": 0, "2": 0, "3": 0 }, deadlineDays: 10 }),
    /** SHA-256 des geheimen Tokens im Kalender-Abo der Fristen; null = kein Abo */
    calendarTokenHash: text("calendar_token_hash"),
    calendarTokenCreatedBy: text("calendar_token_created_by"),
    calendarTokenResponsibleId: text("calendar_token_responsible_id"),
    calendarTokenDisabledAt: timestamp("calendar_token_disabled_at", { withTimezone: true }),
    calendarTokenDisabledReason: text("calendar_token_disabled_reason"),
    /** Zugang mit API-Tokens für KI-Assistenten über MCP (/api/mcp) und die REST-API (/api/v1); ausdrücklich einzuschalten, standardmäßig aus */
    mcpEnabled: boolean("mcp_enabled").notNull().default(false),
    /** Das Finanzamt hat den Tageskurs statt der monatlichen USt-Umrechnungskurse gestattet (§ 16 Abs. 6 Satz 3 UStG) */
    tageskurs: boolean("tageskurs").notNull().default(false),
    /** GmbH und UG: Sphären einer steuerbegünstigten Körperschaft an KOST1 erfassen und auswerten (#497); wirkt nur bei Kapitalgesellschaften (sphaerenAktiv) */
    sphaeren: boolean("sphaeren").notNull().default(false),
    /** Einzelunternehmen und e.K.: mehrere Betriebe an KOST1 erfassen und auswerten (#484); wirkt nur dort (betriebeAktiv) */
    mehrereBetriebe: boolean("mehrere_betriebe").notNull().default(false),
    /** Datenschutzhinweise der Finanzverwaltung vor der ersten Nutzung von ERiC bestätigt (ERiC-Lizenz § 5) */
    elsterDatenschutzAt: timestamp("elster_datenschutz_at", { withTimezone: true }),
    /** Nur bewusstes Speichern der Firmendaten; Verwaltungsupdates bestätigen keinen Steuerstatus. */
    companySavedAt: timestamp("firmendaten_gespeichert_at", { withTimezone: true }),
    /**
     * Zeichen der Firma in der Navigation, getrennt von der Beleggestaltung: eigene Farbe des „H“ (#RRGGBB; null = Farbe
     * des Themes) oder, mit navLogo, das Logo der Belege. Fehlt das Logo, gilt wieder die Farbe bzw. das Theme.
     */
    navColor: text("nav_color"),
    navLogo: boolean("nav_logo").notNull().default(false),
    /** Archiv aus dem Umzug in der Schnellsuche mitdurchsuchen (#617); Vorgabe an */
    archiveSearch: boolean("archive_search").notNull().default(true),
    /** Liquiditätsvorschau (#1381): Fällt der erwartete Kontostand darunter, warnen Übersicht und Fristen-Mail; null = keine Warnung */
    mindestbestand: bigint("mindestbestand", { mode: "number" }).$type<Cents>(),
    /**
     * Lohn in der Liquiditätsvorschau (#1381): null = automatisch, an, sobald eine nicht stornierte Abrechnung festgeschrieben ist;
     * true bzw. false ausdrücklich, etwa wenn der Lohn extern abgerechnet und als Beleg gebucht wird
     */
    liquiditaetLohn: boolean("liquiditaet_lohn"),
    /**
     * Zahlungsverhalten in der Liquiditätsvorschau (#2759): Forderungen stehen an dem Tag, an dem der Kunde erfahrungsgemäß
     * zahlt (Median der Tage über Fälligkeit), statt zur Fälligkeit; Vorgabe an
     */
    liquiditaetZahlungsverhalten: boolean("liquiditaet_zahlungsverhalten").notNull().default(true),
    /**
     * KI-Auslesung (#1735): Warteschlange angehalten, und die Grenzen des Dienstes; null = keine Grenze. Haben schickt die
     * nächste Anfrage erst, wenn sie alle gesetzten Grenzen einhält.
     */
    extractionPaused: boolean("extraction_paused").notNull().default(false),
    extractionMaxTokensPerRequest: integer("extraction_max_tokens_per_request"),
    extractionRequestsPerMinute: integer("extraction_requests_per_minute"),
    extractionTokensPerMinute: integer("extraction_tokens_per_minute"),
    /** Höchstens so viele Belege liest Haben gleichzeitig aus */
    extractionMaxParallel: smallint("extraction_max_parallel").notNull().default(4),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("company_single_row", sql`${t.id} = 1`),
    check("company_rechtsform", sql`${t.rechtsform} in ('einzelunternehmen', 'ek', 'gbr', 'gmbh', 'ug')`),
    check(
      "company_bilanz_ab_jahr",
      sql`(${t.bilanzAbJahr} is null and ${t.bilanzEinstieg} is null) or (${t.rechtsform} in ('einzelunternehmen', 'ek') and ${t.bilanzAbJahr} is not null and ${t.bilanzAbJahr} between 2000 and 2100 and ${t.bilanzEinstieg} is not null and ${t.bilanzEinstieg} in ('wechsel', 'direkt'))`,
    ),
    check("company_nav_color", sql`${t.navColor} ~ '^#[0-9A-F]{6}$'`),
    // Abweichende Postanschrift (#923) ganz oder gar nicht, auch an Zod vorbei (Instanzwechsel, künftige Schreibwege)
    check(
      "company_postanschrift_ganz",
      sql`(${t.postanschriftStrasse} = '') = (${t.postanschriftPlz} = '') and (${t.postanschriftPlz} = '') = (${t.postanschriftOrt} = '')`,
    ),
    check("company_extraction_max_parallel", sql`${t.extractionMaxParallel} between 1 and 20`),
    check("company_wirtschaftsjahr_beginn", sql`${t.wirtschaftsjahrBeginn} between 1 and 12`),
    check("company_mindestbestand", sql`${t.mindestbestand} >= 0`),
    // Als Kleinunternehmer gilt keine Regelbesteuerung; ein alter Tag ritte sonst im Protokoll mit (#2772)
    check("company_regelbesteuerung_ab", sql`not ${t.kleinunternehmer} or ${t.regelbesteuerungAb} is null`),
    check(
      "company_extraction_limits",
      sql`coalesce(${t.extractionMaxTokensPerRequest}, 1) > 0 and coalesce(${t.extractionRequestsPerMinute}, 1) > 0 and coalesce(${t.extractionTokensPerMinute}, 1) > 0`,
    ),
  ],
);

/**
 * Weitere Zahlungskonten für Rechnungen und Angebote (#1887); das Standardkonto bleibt in `company`. Wählbar je Entwurf
 * und als Vorgabe am Kontakt. Festgeschriebene Belege tragen eine Kopie im Verkäufer (seller) und keinen Verweis, darum
 * lässt sich jedes löschen; Entwürfe und Kontakte fallen dann auf den Standard zurück.
 */
export const bankverbindungen = pgTable(
  "bankverbindungen",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Kurzbezeichnung für die Auswahl, z. B. „Objekt Nord“; steht nicht auf dem Beleg */
    bezeichnung: text("bezeichnung").notNull(),
    /** Ohne Leerzeichen, in Großbuchstaben */
    iban: text("iban").notNull(),
    bic: text("bic").notNull().default(""),
    bank: text("bank").notNull().default(""),
    /** Inhaber des Kontos, wenn nicht der Firmenname; leer = Firmenname (GiroCode, BT-85) */
    kontoinhaber: text("kontoinhaber").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("bankverbindungen_iban").on(t.iban)],
);

/**
 * Fragen zur Einrichtung und ausgeblendete Bereiche (#266), genau eine Zeile (id = 1), angelegt beim ersten Speichern.
 * Eine eigene Tabelle statt Spalten in `company`: Die Firmendaten bleiben, wie sie sind, und eine Instanz von vor dem
 * Update hat keine Zeile, zeigt also alle Bereiche.
 */
export const einrichtung = pgTable(
  "einrichtung",
  {
    id: smallint("id").primaryKey().default(1),
    /** Bereiche ohne Menüpunkt (lib/bereiche.ts); nur die Navigation, Daten und Links bleiben. Leer = alle sichtbar */
    ausgeblendeteBereiche: jsonb("ausgeblendete_bereiche").$type<string[]>().notNull().default([]),
    /** Fragen zuletzt durchgegangen; null = noch nie */
    fragenAt: timestamp("fragen_at", { withTimezone: true }),
    /** Mit „weiß ich nicht“ beantwortet; die Übersicht erinnert, bis die Firmendaten gespeichert werden */
    offen: jsonb("offen").$type<("rechtsform" | "kleinunternehmer")[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("einrichtung_single_row", sql`${t.id} = 1`)],
);

/** ELSTER-Zertifikatsdatei (.pfx), AES-256-GCM-verschlüsselt. */
export const elsterCertificates = pgTable("elster_certificates", {
  id: uuid("id").primaryKey().defaultRandom(),
  filename: text("filename").notNull(),
  ciphertext: bytea("ciphertext").notNull(),
  validUntil: date("valid_until", { mode: "string" }),
  /** PIN für den automatischen Postfachabruf, nur auf Wunsch, verschlüsselt wie das Zertifikat */
  pinCiphertext: bytea("pin_ciphertext"),
  pinSavedAt: timestamp("pin_saved_at", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vatReturnStatusEnum = pgEnum("vat_return_status", ["draft", "sent"]);

/**
 * Umsatzsteuer-Voranmeldungen. Beträge in Cent.
 * Nach erfolgreicher Echtübermittlung gesetztes locked_at sperrt die Zeile (Trigger).
 */
export const vatReturns = pgTable(
  "vat_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    month: smallint("month").notNull(),
    kz81: bigint("kz81", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz86: bigint("kz86", { mode: "number" }).$type<Cents>().notNull().default(0),
    /**
     * Umsätze zu 0 % nach § 12 Abs. 3 UStG (Photovoltaik, #3407). Ohne Standardwert wie kz64, damit gesendete Anmeldungen von
     * vorher leer bleiben; leer zählt wie 0.
     */
    kz87: bigint("kz87", { mode: "number" }).$type<Cents>(),
    /** Umsätze ohne Steuer: Reverse Charge im EU-Ausland, nicht steuerbar, steuerfrei ohne Vorsteuerabzug */
    kz21: bigint("kz21", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz45: bigint("kz45", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Bauleistungen, für die der Kunde die Steuer schuldet (§ 13b Abs. 5 UStG) */
    kz60: bigint("kz60", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz48: bigint("kz48", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz66: bigint("kz66", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** § 13b als Leistungsempfänger: Bemessungsgrundlagen 46/84, Steuer 47/85, Vorsteuer 67 */
    kz46: bigint("kz46", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz47: bigint("kz47", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz84: bigint("kz84", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz85: bigint("kz85", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz67: bigint("kz67", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Steuerfreie Umsätze mit Vorsteuerabzug: innergemeinschaftlich (41), Ausfuhr und § 4 Nr. 2 bis 7 (43) */
    kz41: bigint("kz41", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz43: bigint("kz43", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Innergemeinschaftlicher Erwerb: Bemessungsgrundlagen 89/93, Vorsteuer daraus 61 */
    kz89: bigint("kz89", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz93: bigint("kz93", { mode: "number" }).$type<Cents>().notNull().default(0),
    kz61: bigint("kz61", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Entstandene Einfuhrumsatzsteuer (§ 15 Abs. 1 Satz 1 Nr. 2 UStG) */
    kz62: bigint("kz62", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Minderung der Bemessungsgrundlage bei Uneinbringlichkeit (§ 17 Abs. 2 Nr. 1 UStG), in Kz 81, 86 und 87 schon enthalten */
    kz50: bigint("kz50", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Abzug der Sondervorauszahlung (Dauerfristverlängerung) in der letzten Voranmeldung des Jahres */
    kz39: bigint("kz39", { mode: "number" }).$type<Cents>().notNull().default(0),
    /**
     * Berichtigung des Vorsteuerabzugs nach § 15a UStG, nur von Hand (#3144): positiv nachträglich abziehbar, negativ
     * zurückzuzahlen. Ohne Standardwert, damit gesendete Anmeldungen von vorher leer bleiben (docs/entwicklung.md, Versiegelte
     * Tabellen ändern); leer zählt wie 0.
     */
    kz64: bigint("kz64", { mode: "number" }).$type<Cents>(),
    kz83: bigint("kz83", { mode: "number" }).$type<Cents>().notNull().default(0),
    status: vatReturnStatusEnum("status").notNull().default("draft"),
    /** Berichtigte Anmeldung (Kz 10) */
    berichtigt: boolean("berichtigt").notNull().default(false),
    /** Kennzahlen aus den Buchungen berechnet oder von Hand überschrieben */
    source: text("source", { enum: ["berechnet", "manuell"] })
      .notNull()
      .default("manuell"),
    overrideReason: text("override_reason"),
    /**
     * „leistung“: Die berechneten Kennzahlen (die Anmeldung selbst bei „berechnet“, sonst `computed`) enthalten in Kz 48
     * die Umsätze als Kleinunternehmer im Zeitraum der Leistung (#1268). Gesetzt beim Speichern des Entwurfs, bei einer
     * Berichtigung von der berichtigten Anmeldung übernommen. Leer heißt gerechnet vor #1811, ob mit diesen Umsätzen (ab
     * 0.13) oder ohne (bis 0.12), ist unbekannt: Nur dann gilt im Abgleich gesendeter Anmeldungen auch Kz 48 ohne sie als
     * unverändert.
     */
    smallBusinessRule: text("small_business_rule", { enum: ["leistung"] }),
    /** Berechnete Werte zum Zeitpunkt des Speicherns, zum Nachvollziehen einer Überschreibung */
    computed: jsonb("computed").$type<{
      kz81: Cents;
      kz86: Cents;
      kz87?: Cents;
      kz21?: Cents;
      kz45?: Cents;
      kz60?: Cents;
      kz48?: Cents;
      kz66: Cents;
      kz46?: Cents;
      kz47?: Cents;
      kz84?: Cents;
      kz85?: Cents;
      kz67?: Cents;
      kz41?: Cents;
      kz43?: Cents;
      kz89?: Cents;
      kz93?: Cents;
      kz61?: Cents;
      kz62?: Cents;
      kz50?: Cents;
      kz39?: Cents;
      kz64?: Cents;
      kz83: Cents;
    }>(),
    correctsId: uuid("corrects_id"),
    transferTicket: text("transfer_ticket"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Zeitraum wie im ELSTER-Feld Zeitraum: 1–12 Monate, 41–44 Kalendervierteljahre
    check("vat_returns_month", sql`${t.month} between 1 and 12 or ${t.month} between 41 and 44`),
    check("vat_returns_small_business_rule", sql`${t.smallBusinessRule} is null or ${t.smallBusinessRule} = 'leistung'`),
    foreignKey({ name: "vat_returns_corrects_fk", columns: [t.correctsId], foreignColumns: [t.id] }),
    // höchstens ein Entwurf je Zeitraum
    uniqueIndex("vat_returns_one_draft_per_period").on(t.year, t.month).where(sql`${t.status} = 'draft'`),
  ],
);

/**
 * Voranmeldungszeitraum (§ 18 Abs. 2 UStG), wie ihn das Finanzamt festgelegt hat: ab Jahr und Monat (1, 4, 7 oder 10)
 * monatlich, vierteljährlich oder keine Voranmeldung. Ein Jahr ohne Zeile übernimmt die letzte Einstellung davor, ganz
 * ohne Zeile gilt monatlich.
 */
export const vatFrequencies = pgTable(
  "vat_frequencies",
  {
    year: smallint("year").notNull(),
    fromMonth: smallint("from_month").notNull().default(1),
    frequency: text("frequency", { enum: ["monatlich", "vierteljaehrlich", "keine"] }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.year, t.fromMonth] }), check("vat_frequencies_from_month", sql`${t.fromMonth} in (1, 4, 7, 10)`)],
);

/**
 * Dauerfristverlängerung je Jahr (§ 46–48 UStDV): besteht sie, und welche Sondervorauszahlung ist angemeldet? Gesetzt
 * mit der Echtübermittlung des Antrags oder von Hand, wenn der Antrag außerhalb von Haben gestellt wurde. Ein Jahr ohne
 * Zeile übernimmt die letzte davor.
 */
export const vatExtensions = pgTable("vat_extensions", {
  year: smallint("year").primaryKey(),
  active: boolean("active").notNull(),
  /** Angemeldete Sondervorauszahlung (volle Euro); null bei vierteljährlicher Abgabe oder ohne Anmeldung */
  sondervorauszahlung: bigint("sondervorauszahlung", { mode: "number" }).$type<Cents>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Prüfungen und Übermittlungen des Antrags auf Dauerfristverlängerung bzw. der Sondervorauszahlung (USt 1 H), nur anhängen */
export const vatExtensionSubmissions = pgTable(
  "vat_extension_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    /** Gemeldete Sondervorauszahlung (Kz 38); null beim Antrag ohne Sondervorauszahlung (vierteljährlich) */
    kz38: bigint("kz38", { mode: "number" }).$type<Cents>(),
    /** Berichtigte Anmeldung der Sondervorauszahlung (Kz 10) */
    berichtigt: boolean("berichtigt").notNull().default(false),
    kind: text("kind", { enum: ["validate", "test", "send"] }).notNull(),
    ok: boolean("ok").notNull(),
    code: integer("code").notNull(),
    message: text("message").notNull(),
    transferTicket: text("transfer_ticket"),
    requestXml: text("request_xml").notNull(),
    responseXml: text("response_xml").notNull(),
    serverResponseXml: text("server_response_xml").notNull(),
    protocolPdf: bytea("protocol_pdf"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vat_extension_submissions_year").on(t.year), check("vat_extension_submissions_kz38", sql`${t.kz38} is null or ${t.kz38} >= 0`)],
);

/**
 * Zusammenfassende Meldung (§ 18a UStG) an das BZSt: jede Prüfung und Übermittlung, nur anhängen. Eine echt übermittelte
 * Meldung bleibt so unverändert; eine Korrektur ist eine neue Zeile als Berichtigung mit den geänderten Meldezeilen.
 */
export const zmSubmissions = pgTable(
  "zm_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    /** Meldezeitraum wie in vat_returns: 1–12 Monate, 41–44 Kalendervierteljahre */
    month: smallint("month").notNull(),
    /** Berichtigte Meldung (meldeart 11) */
    berichtigt: boolean("berichtigt").notNull().default(false),
    /** Gemeldete Zeilen: USt-IdNr., Art (L, S, D) und Betrag; gemeldet in vollen Euro */
    zeilen: jsonb("zeilen").$type<{ ustId: string; art: "L" | "S" | "D"; betrag: Cents }[]>().notNull(),
    kind: text("kind", { enum: ["validate", "test", "send"] }).notNull(),
    ok: boolean("ok").notNull(),
    code: integer("code").notNull(),
    message: text("message").notNull(),
    transferTicket: text("transfer_ticket"),
    requestXml: text("request_xml").notNull(),
    responseXml: text("response_xml").notNull(),
    serverResponseXml: text("server_response_xml").notNull(),
    protocolPdf: bytea("protocol_pdf"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("zm_submissions_period").on(t.year, t.month),
    check("zm_submissions_month", sql`(${t.month} between 1 and 12) or (${t.month} between 41 and 44)`),
  ],
);

/**
 * Abgabevermerk einer Zusammenfassenden Meldung, die außerhalb von Haben abgegeben wurde (Mein ELSTER, BZStOnline-Portal,
 * #2727): Tag der Abgabe, Transferticket oder Vorgangsnummer, die Meldezeilen, die Haben beim Vermerk zeigte, und das
 * Übermittlungsprotokoll als PDF im Dokumentenspeicher (SHA-256). Der Vermerk zählt wie die erste Echtübermittlung;
 * nur anhängen, je Quartal höchstens einer.
 */
export const zmFilings = pgTable(
  "zm_filings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    /** Kalendervierteljahr 41–44; auch bei Monatsmeldungen ein Vermerk je Quartal */
    month: smallint("month").notNull(),
    /** Tag der Abgabe laut Protokoll; bei Monatsmeldungen der Tag der letzten */
    filedOn: date("filed_on", { mode: "string" }).notNull(),
    /** Transferticket (Mein ELSTER) oder Vorgangsnummer (BZStOnline-Portal), wie im Protokoll */
    kennung: text("kennung").notNull(),
    /** Gemeldeter Stand: die Meldezeilen aus den Rechnungen zum Zeitpunkt des Vermerks */
    zeilen: jsonb("zeilen").$type<{ ustId: string; art: "L" | "S" | "D"; betrag: Cents }[]>().notNull(),
    filename: text("filename").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("zm_filings_period").on(t.year, t.month),
    uniqueIndex("zm_filings_kennung").on(t.kennung),
    index("zm_filings_sha256").on(t.sha256),
    check("zm_filings_month", sql`${t.month} between 41 and 44`),
  ],
);

/** Jede Prüfung oder Übermittlung an ELSTER, nur anhängen. */
export const vatReturnSubmissions = pgTable("vat_return_submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  vatReturnId: uuid("vat_return_id")
    .notNull()
    .references(() => vatReturns.id),
  kind: text("kind", { enum: ["validate", "test", "send"] }).notNull(),
  ok: boolean("ok").notNull(),
  code: integer("code").notNull(),
  message: text("message").notNull(),
  transferTicket: text("transfer_ticket"),
  requestXml: text("request_xml").notNull(),
  responseXml: text("response_xml").notNull(),
  serverResponseXml: text("server_response_xml").notNull(),
  protocolPdf: bytea("protocol_pdf"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Abgabevermerk einer Voranmeldung, die außerhalb von Haben abgegeben wurde (XML-Import in Mein ELSTER, Erweiterung,
 * KI-Assistent): Tag der Abgabe, Transferticket, die dort gemeldete Zahllast (gleich Kz 83 der Anmeldung) und das
 * Übermittlungsprotokoll als PDF im Dokumentenspeicher (SHA-256, wie Rechnungsanhänge). Mit dem Vermerk ist die
 * Anmeldung festgeschrieben wie nach einer Übermittlung über ERiC; nur anhängen, je Anmeldung höchstens einer.
 */
export const vatReturnFilings = pgTable(
  "vat_return_filings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vatReturnId: uuid("vat_return_id")
      .notNull()
      .references(() => vatReturns.id),
    filedOn: date("filed_on", { mode: "string" }).notNull(),
    transferTicket: text("transfer_ticket").notNull(),
    kz83: bigint("kz83", { mode: "number" }).$type<Cents>().notNull(),
    filename: text("filename").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * „In der alten Buchhaltung bezahlt“ (#2649): Die Zahlung steht im übernommenen Journal, die Voranmeldung zählt wie
     * Altbestand (zahlung.ts). Fest mit dem Vermerk, im Siegel der Voranmeldung
     */
    paidInPreviousBooks: boolean("paid_in_previous_books").notNull().default(false),
  },
  (t) => [uniqueIndex("vat_return_filings_return").on(t.vatReturnId), index("vat_return_filings_sha256").on(t.sha256)],
);

/**
 * Seit wann abgegebene Voranmeldungen offene Posten sind: der Zeitpunkt der Migration, die die Funktion einführt
 * (0138, auf frischen Installationen also die Installation). Früher über ERiC gesendete Anmeldungen (Altbestand) werden
 * erst mit einer Zahlung mit Bezug ein Posten. Eine Zeile, nur anhängen.
 */
export const vatItemsSince = pgTable(
  "vat_items_since",
  {
    id: integer("id").primaryKey().default(1),
    since: timestamp("since", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("vat_items_since_single", sql`${t.id} = 1`)],
);

/**
 * Prüfungen und Übermittlungen der Jahreserklärungen (Umsatzsteuererklärung, Anlage EÜR), nur anhängen.
 * `figures` hält die gesendeten Werte fest, unabhängig davon, wie sich die Buchungen später ändern.
 * `kind = 'vermerk'` dokumentiert eine außerhalb von Haben abgegebene Erklärung mit Tag, Ticket und Protokoll.
 */
export const annualSubmissions = pgTable(
  "annual_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** GmbH und UG: kst Körperschaftsteuer, gewst Gewerbesteuer, ebilanz E-Bilanz (§ 5b EStG) */
    form: text("form", { enum: ["ust", "euer", "est", "kst", "gewst", "ebilanz"] }).notNull(),
    year: smallint("year").notNull(),
    kind: text("kind", { enum: ["validate", "test", "send", "vermerk"] }).notNull(),
    ok: boolean("ok").notNull(),
    code: integer("code").notNull(),
    message: text("message").notNull(),
    correctsId: uuid("corrects_id"),
    transferTicket: text("transfer_ticket"),
    /** Abgabe außerhalb von Haben: Tag laut Übermittlungsprotokoll und Begründung */
    filedOn: date("filed_on", { mode: "string" }),
    note: text("note"),
    figures: jsonb("figures").$type<Record<string, unknown>>().notNull(),
    requestXml: text("request_xml").notNull(),
    responseXml: text("response_xml").notNull(),
    serverResponseXml: text("server_response_xml").notNull(),
    protocolPdf: bytea("protocol_pdf"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("annual_submissions_form_year").on(t.form, t.year),
    // Je Erklärung und Jahr eine Erstabgabe, je erfolgreich übermitteltem Stand eine Berichtigung.
    uniqueIndex("annual_submissions_sent").on(t.form, t.year).where(sql`${t.kind} = 'send' and ${t.ok} and ${t.correctsId} is null`),
    uniqueIndex("annual_submissions_correction").on(t.correctsId).where(sql`${t.kind} = 'send' and ${t.ok} and ${t.correctsId} is not null`),
    foreignKey({ name: "annual_submissions_corrects_fk", columns: [t.correctsId], foreignColumns: [t.id] }),
    // Je Erklärung und Jahr höchstens ein Vermerk auf eine Abgabe außerhalb von Haben
    uniqueIndex("annual_submissions_vermerk").on(t.form, t.year).where(sql`${t.kind} = 'vermerk'`),
  ],
);

/**
 * Zeilenwerte einer außerhalb von Haben abgegebenen Jahreserklärung, je Feldkennung (#997).
 *
 * Die Zeilen kommen aus dem Übermittlungsprotokoll und lassen sich nicht an `annual_submissions` hängen:
 * der Vermerk ist `append_only`, ein späteres UPDATE scheitert. Sie stehen deshalb daneben, verknüpft
 * über die Übermittlung. Nur anhängbar, auditiert und gegen TRUNCATE gesperrt wie der Vermerk selbst
 * (0235).
 */
export const annualSubmissionFigures = pgTable(
  "annual_submission_figures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => annualSubmissions.id, { onDelete: "restrict" }),
    /** Schlüssel der Erklärung wie in der Übermittlung: `steuerpflichtig`, `base19`, `gewinn`, … */
    field: text("field").notNull(),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("annual_submission_figures_eindeutig").on(t.submissionId, t.field)],
);

/**
 * Nachrichten an das Finanzamt über ELSTER: Sonstige Nachricht, Antrag auf Anpassung der Vorauszahlungen
 * (Betreff dort von Haben: Zeitraum des Antrags, Text = Begründung) und Änderung der Bankverbindung; jede Prüfung und
 * Übermittlung mit XML, nur anhängen.
 */
export const elsterMessages = pgTable("elster_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  topic: text("topic", { enum: ["nachricht", "vorauszahlung", "bankverbindung"] }).notNull(),
  betreff: text("betreff").notNull(),
  text: text("text").notNull(),
  /** Beim Antrag auf Herabsetzung: die Zahlen, auf die er sich stützt */
  figures: jsonb("figures").$type<Record<string, unknown>>(),
  kind: text("kind", { enum: ["validate", "test", "send"] }).notNull(),
  ok: boolean("ok").notNull(),
  code: integer("code").notNull(),
  message: text("message").notNull(),
  transferTicket: text("transfer_ticket"),
  requestXml: text("request_xml").notNull(),
  responseXml: text("response_xml").notNull(),
  serverResponseXml: text("server_response_xml").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Übermittlungen an ELSTER, die im Hintergrund laufen (#1300): Die Anfrage legt den Auftrag an und antwortet sofort, die
 * Oberfläche fragt den Stand ab. Je Abgabe (`schluessel`) läuft höchstens einer. Das Ergebnis steht zusätzlich wie bisher
 * im Protokoll der Abgabe; PIN und XML stehen hier nie.
 */
export const elsterJobs = pgTable(
  "elster_jobs",
  {
    id: uuid("id").primaryKey(),
    /** SHA-256 der Abgabe, z. B. ustva.<id>; ohne PIN oder Nachrichtentext */
    key: text("key").notNull(),
    /** abruf: Postfach, wiederholen schadet nicht */
    operation: text("operation", { enum: ["validate", "test", "send", "fetch"] }).notNull(),
    /** unklar: Der Server lief während einer Echtübermittlung nicht zu Ende; ob ELSTER sie erhalten hat, ist unbekannt */
    status: text("status", { enum: ["running", "completed", "error", "unknown"] })
      .notNull()
      .default("running"),
    /** fertig: die Antwort der Server-Funktion, wie sie früher direkt zurückkam */
    result: jsonb("result").$type<unknown>(),
    /** fehler und unklar: die Meldung für den Nutzer */
    message: text("message"),
    /** unklar: Wann ein neuer Sendeversuch derselben Abgabe einmal darauf hingewiesen hat */
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("elster_jobs_running").on(t.key).where(sql`${t.status} = 'running'`), index("elster_jobs_key").on(t.key)],
);

/**
 * Steuerangaben je Jahr: einer GmbH oder UG zu Körperschaft- und Gewerbesteuer (Hebesatz, Verlustvorträge), einer
 * gewerblichen GbR unter „gbrGewerbesteuer“ (#2542); änderbar, mit Audit
 */
export const corporateTaxInputs = pgTable("corporate_tax_inputs", {
  year: smallint("year").primaryKey(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Berichtigung des Vorsteuerabzugs nach § 15a UStG für die Umsatzsteuererklärung eines Jahres, wie die Steuerberatung sie
 * gerechnet hat (#3144): je Art des Wirtschaftsguts die nachträglich abziehbaren und die zurückzuzahlenden Beträge, die Gründe
 * und eine Begründung. Haben rechnet § 15a nicht (#1810). Änderbar, jede Änderung steht im Audit-Log; was übermittelt ist,
 * steht in `annual_submissions`.
 */
export const inputTaxAdjustments = pgTable(
  "input_tax_adjustments",
  {
    year: smallint("year").primaryKey(),
    /** Grundstücke und Gebäude (§ 15a Abs. 1 Satz 2 UStG): E3008701 nachträglich abziehbar, E3008702 zurückzuzahlen */
    realEstateDeductible: bigint("real_estate_deductible", { mode: "number" }).$type<Cents>().notNull().default(0),
    realEstateRepayable: bigint("real_estate_repayable", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Andere Wirtschaftsgüter und sonstige Leistungen (§ 15a Abs. 1 Satz 1 UStG): E3008801, E3008802 */
    otherDeductible: bigint("other_deductible", { mode: "number" }).$type<Cents>().notNull().default(0),
    otherRepayable: bigint("other_repayable", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Nur einmalig verwendete Wirtschaftsgüter und sonstige Leistungen (§ 15a Abs. 2 UStG): E3008803, E3008804 */
    singleUseDeductible: bigint("single_use_deductible", { mode: "number" }).$type<Cents>().notNull().default(0),
    singleUseRepayable: bigint("single_use_repayable", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Gründe wie im Vordruck (BERICHTIGUNG_15A_GRUENDE); die Art der Wirtschaftsgüter folgt aus den Beträgen */
    reasons: text("reasons", { enum: BERICHTIGUNG_15A_GRUND_KEYS }).array().notNull().default(sql`'{}'::text[]`),
    /** Begründung der Nutzungsänderung aus anderen Gründen, geht an ELSTER (E3008402) */
    otherReason: text("other_reason"),
    /** Begründung des Eintrags, etwa woher die Beträge stammen; nur in Haben */
    note: text("note").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("input_tax_adjustments_year", sql`${t.year} between 2000 and 2100`),
    check(
      "input_tax_adjustments_amounts",
      sql`${t.realEstateDeductible} >= 0 and ${t.realEstateRepayable} >= 0 and ${t.otherDeductible} >= 0 and ${t.otherRepayable} >= 0 and ${t.singleUseDeductible} >= 0 and ${t.singleUseRepayable} >= 0`,
    ),
    check(
      "input_tax_adjustments_reasons",
      // Aus der Konstante, damit Typ und Datenbank dieselben Gründe kennen; ein neuer Grund braucht trotzdem eine Migration
      sql`${t.reasons} <@ array[${sql.raw(BERICHTIGUNG_15A_GRUND_KEYS.map((grund) => `'${grund}'`).join(", "))}]::text[]`,
    ),
  ],
);

/**
 * Restlaufzeiten der Forderungen und Verbindlichkeiten einer GmbH oder UG zum 31.12. des Jahres, wie die Nutzerin sie
 * bestätigt hat (§ 268 Abs. 4 und 5 HGB): je Konto Betrag und Teil mit mehr als einem Jahr, für das Jahr und die
 * Vorjahresspalte der Bilanz. Änderbar, jede Änderung steht im Audit-Log.
 */
export const residualTerms = pgTable("residual_terms", {
  year: smallint("year").primaryKey(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Vermerke zum Jahresabschluss einer GmbH oder UG (#2174): die E-Bilanz außerhalb von Haben übermittelt (§ 5b EStG, etwa
 * von der Steuerberatung über DATEV) und die Bilanz beim Unternehmensregister hinterlegt (§ 326 Abs. 2 HGB). Je Jahr und
 * Art einer, mit Tag. Sie ändern keine Buchung und lassen sich zurücknehmen; jede Änderung steht im Audit-Log.
 */
export const abschlussVermerke = pgTable(
  "abschluss_vermerke",
  {
    // Eigene ID statt (Jahr, Art): Das Audit-Log nennt je Zeile die ID (haben_audit)
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    art: text("art", { enum: ["ebilanz", "hinterlegung"] }).notNull(),
    /** Tag der Übermittlung bzw. der Hinterlegung */
    datum: date("datum", { mode: "string" }).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("abschluss_vermerke_jahr_art").on(t.year, t.art), check("abschluss_vermerke_art", sql`${t.art} in ('ebilanz', 'hinterlegung')`)],
);

/** Ein Gesellschafter in einer Ausschüttung: Anteil, Beträge und Kirchensteuerabzugsmerkmal zum Zeitpunkt des Beschlusses */
export interface AusschuettungEmpfaenger {
  name: string;
  anteil: BasisPoints;
  /** Beteiligung in Euro (Nennbetrag), nach der verteilt wird (§ 29 Abs. 3 Satz 1 GmbHG, #1286); fehlt bei Ausschüttungen vor #1812 */
  beteiligung?: Cents;
  brutto: Cents;
  ausEinlagekonto: Cents;
  ertrag: Cents;
  kapest: Cents;
  soli: Cents;
  kist: Cents;
  netto: Cents;
  kirchensteuer: KirchensteuerSatz;
  religionsschluessel: string | null;
}

/**
 * Gewinnausschüttungen einer GmbH oder UG (Gewinnverwendungsbeschluss) mit Steuerabzug je Gesellschafter. Gebucht als
 * Gewinnvortrag an Gesellschafter-Verrechnungskonto und Einbehaltungen; ein Storno ist eine Gegenbuchung (reverses_id).
 * Nur anhängen, mit Audit.
 */
export const dividends = pgTable("dividends", {
  id: uuid("id").primaryKey().defaultRandom(),
  beschlussDate: date("beschluss_date", { mode: "string" }).notNull(),
  /** Im Beschluss bestimmter Tag der Auszahlung; ohne: Zufluss am Tag nach dem Beschluss (§ 44 Abs. 2 Satz 2 EStG) */
  auszahlungstag: date("auszahlungstag", { mode: "string" }),
  zufluss: date("zufluss", { mode: "string" }).notNull(),
  /** Geschäftsjahr, dessen Gewinn der Beschluss ausschüttet: „für … (Zeitraum)“ in Muster II der Steuerbescheinigung; leer bei älteren Buchungen */
  geschaeftsjahr: integer("geschaeftsjahr"),
  brutto: bigint("brutto", { mode: "number" }).$type<Cents>().notNull(),
  empfaenger: jsonb("empfaenger").$type<AusschuettungEmpfaenger[]>().notNull(),
  entryId: uuid("entry_id")
    .notNull()
    .unique()
    .references(() => journalEntries.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Prüfungen und Übermittlungen der Kapitalertragsteuer-Anmeldung je Ausschüttung; höchstens eine erfolgreiche Echtübermittlung */
export const kapestSubmissions = pgTable(
  "kapest_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dividendId: uuid("dividend_id")
      .notNull()
      .references(() => dividends.id),
    kind: text("kind", { enum: ["validate", "test", "send"] }).notNull(),
    ok: boolean("ok").notNull(),
    code: integer("code").notNull(),
    message: text("message").notNull(),
    transferTicket: text("transfer_ticket"),
    requestXml: text("request_xml").notNull(),
    responseXml: text("response_xml").notNull(),
    serverResponseXml: text("server_response_xml").notNull(),
    protocolPdf: bytea("protocol_pdf"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("kapest_submissions_dividend").on(t.dividendId),
    uniqueIndex("kapest_submissions_sent").on(t.dividendId).where(sql`${t.kind} = 'send' and ${t.ok}`),
  ],
);

/** Abrufe des ELSTER-Postfachs (PostfachAnfrage) und Bestätigungen der Abholung (PostfachBestaetigung) */
export const postfachRequests = pgTable("postfach_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  art: text("art", { enum: ["anfrage", "bestaetigung"] }).notNull(),
  test: boolean("test").notNull(),
  ok: boolean("ok").notNull(),
  code: integer("code").notNull(),
  message: text("message").notNull(),
  /** anfrage: vollständig abgeholte Bereitstellungen; bestaetigung: die bestätigten */
  bereitstellungIds: text("bereitstellung_ids").array().notNull().default(sql`'{}'::text[]`),
  /** Fehler beim Download einzelner Anhänge */
  fehler: jsonb("fehler").$type<{ referenzId: string; fehler: string }[]>().notNull().default([]),
  requestXml: text("request_xml").notNull(),
  responseXml: text("response_xml").notNull(),
  serverResponseXml: text("server_response_xml").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Aus dem ELSTER-Postfach abgeholte Dokumente: Bescheide und Mitteilungen des Finanzamts */
export const postfachDocuments = pgTable(
  "postfach_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    referenzId: text("referenz_id").notNull().unique(),
    bereitstellungId: text("bereitstellung_id").notNull(),
    datenart: text("datenart").notNull(),
    veranlagungszeitraum: text("veranlagungszeitraum").notNull(),
    steuernummer: text("steuernummer").notNull(),
    bescheiddatum: text("bescheiddatum").notNull(),
    dateibezeichnung: text("dateibezeichnung").notNull(),
    mimeType: text("mime_type").notNull(),
    filename: text("filename").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    test: boolean("test").notNull(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => postfachRequests.id),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("postfach_documents_dateibezeichnung_trgm_idx").using("gin", sql`haben_unaccent(${t.dateibezeichnung}) gin_trgm_ops`),
    index("postfach_documents_zeitraum_trgm_idx").using("gin", sql`haben_unaccent(${t.veranlagungszeitraum}) gin_trgm_ops`),
  ],
);

/**
 * Erledigt-Vermerke zu Bescheiden aus dem Postfach (#1819). Wer einen Bescheid geprüft hat, soll nicht bis zum Ablauf der
 * Einspruchsfrist auf die Aufgabe warten. `postfach_documents` ist append-only, deshalb steht der Vermerk als eigenes
 * Ereignis daneben; „wieder offen" ist ein zweites Ereignis, kein Löschen. Wer wann abgehakt hat, steht im Audit-Log.
 */
export const postfachErledigt = pgTable(
  "postfach_erledigt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => postfachDocuments.id, { onDelete: "restrict" }),
    art: text("art", { enum: ["geprueft", "wieder_offen"] }).notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("postfach_erledigt_document").on(t.documentId, t.at), check("postfach_erledigt_art", sql`${t.art} in ('geprueft', 'wieder_offen')`)],
);

/**
 * Zugang für E-Mails von Haben (Rechnungen, Erinnerungen an Fristen), genau eine Zeile (id = 1): SMTP oder Microsoft Graph
 * (`transport`). Bei `smtp` sind Server, Port, Verschlüsselung und Benutzer gesetzt, bei `graph` Tenant, Client und Anmeldeart.
 */
export const mailSettings = pgTable(
  "mail_settings",
  {
    id: smallint("id").primaryKey().default(1),
    /** Versandweg; bestehende Zeilen sind SMTP */
    transport: text("transport", { enum: ["smtp", "graph"] })
      .notNull()
      .default("smtp"),
    host: text("host"),
    port: integer("port"),
    /** true: TLS ab Verbindungsaufbau (meist Port 465); false: STARTTLS (meist Port 587) */
    secure: boolean("secure"),
    username: text("username"),
    /**
     * Das eine Geheimnis des Versandwegs, AES-256-GCM-verschlüsselt wie das Zertifikat; bleibt aus dem Audit-Log:
     * bei SMTP das Passwort, bei Graph das Client Secret oder der private Schlüssel des Zertifikats (PEM)
     */
    ciphertext: bytea("ciphertext"),
    /** Microsoft Graph: Verzeichnis (Tenant) der Entra-ID-App, Anwendungs-ID (Client) und Art der Anmeldung */
    graphTenantId: text("graph_tenant_id"),
    graphClientId: text("graph_client_id"),
    graphAuth: text("graph_auth", { enum: ["secret", "certificate"] }),
    /** SHA-256-Fingerabdruck des Zertifikats (hex), nur bei `certificate`; kein Geheimnis */
    graphThumbprint: text("graph_thumbprint"),
    /** Postfach, aus dem gesendet wird (UPN oder Objekt-ID), wenn es von `from_address` abweicht; leer: `from_address` */
    graphMailbox: text("graph_mailbox"),
    fromAddress: text("from_address").notNull(),
    /** Name vor der Absenderadresse; leer: der Firmenname, ohne den „Haben“ (senderName in mail.ts) */
    fromName: text("from_name").notNull().default(""),
    /** Antwortadresse (Reply-To) aller Mails, wenn Antworten nicht an `from_address` gehen sollen; leer: keine (#2045) */
    replyTo: text("reply_to").notNull().default(""),
    /** SMTP: Ordner im eigenen Postfach, in den Haben jede gesendete Mail per IMAP legt; leer: keine Ablage (#2326) */
    sentFolder: text("sent_folder").notNull().default(""),
    /** IMAP-Server für die Ablage; leer: der SMTP-Server mit „imap.“ statt „smtp.“ (imapHostFor in mail/ablage.ts) */
    imapHost: text("imap_host").notNull().default(""),
    /** Empfänger der Erinnerungen */
    reminderTo: text("reminder_to").notNull(),
    remindersEnabled: boolean("reminders_enabled").notNull().default(true),
    /** Erinnern so viele Tage vor einer Frist, 0 = am Tag selbst */
    reminderDays: smallint("reminder_days").array().notNull().default(sql`'{7,1}'::smallint[]`),
    /**
     * Vorlagen für Rechnungen, Angebote und Mahnungen je Art und Sprache („abschlag:en“ → Betreff und Text); fehlt eine,
     * gilt die allgemeine der Gruppe, sonst der Standardtext (MAIL_TEMPLATE_KINDS in @haben/core)
     */
    templates: jsonb("templates").$type<MailTemplates>().notNull().default({}),
    /** Weitere Vorlagen mit eigenem Namen je Art und Sprache, zur Wahl beim Versand (#2501, mailTemplateChoices in @haben/core) */
    namedTemplates: jsonb("named_templates").$type<MailNamedTemplate[]>().notNull().default([]),
    /** Kopf der Kette im Audit-Log wöchentlich an reminder_to, damit er außerhalb des Servers liegt */
    pruefwertMail: boolean("pruefwert_mail").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("mail_settings_single_row", sql`${t.id} = 1`),
    check(
      "mail_settings_transport",
      sql`(${t.transport} = 'smtp' and ${t.host} is not null and ${t.port} is not null and ${t.secure} is not null and ${t.username} is not null and ${t.ciphertext} is not null)
        or (${t.transport} = 'graph' and ${t.graphTenantId} is not null and ${t.graphClientId} is not null and ${t.graphAuth} is not null and ${t.ciphertext} is not null
        and (${t.graphAuth} <> 'certificate' or ${t.graphThumbprint} is not null))`,
    ),
  ],
);

/**
 * Zugang zu Enable Banking für den Kontoabruf, eingetragen in den Einstellungen; genau eine Zeile (id = 1).
 * Geht vor ENABLE_BANKING_APP_ID/ENABLE_BANKING_KEY aus der Umgebung.
 */
export const enableBankingSettings = pgTable(
  "enable_banking_settings",
  {
    id: smallint("id").primaryKey().default(1),
    applicationId: text("application_id").notNull(),
    /** Privater Schlüssel (PEM), AES-256-GCM-verschlüsselt; bleibt aus dem Audit-Log */
    ciphertext: bytea("ciphertext").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("enable_banking_settings_single_row", sql`${t.id} = 1`)],
);

/**
 * Postfach für eingehende Belege: IMAP mit Passwort (verschlüsselt wie beim SMTP-Zugang) oder Microsoft 365 über Graph mit dem
 * Zugang der App aus `mail_settings`; dann steht in `username` die Adresse des Postfachs, Server und Passwort fehlen.
 */
export const inboxSettings = pgTable(
  "inbox_settings",
  {
    id: smallint("id").primaryKey().default(1),
    /** Zugangsweg; bestehende Zeilen sind IMAP */
    transport: text("transport", { enum: ["imap", "graph"] })
      .notNull()
      .default("imap"),
    host: text("host"),
    port: integer("port"),
    /** true: TLS ab Verbindungsaufbau (Port 993); false: STARTTLS (Port 143) */
    secure: boolean("secure"),
    username: text("username").notNull(),
    ciphertext: bytea("ciphertext"),
    /** Ordner, aus dem Haben ungelesene Mails holt */
    folder: text("folder").notNull().default("INBOX"),
    /** Ordner für Ausgangsrechnungen aus Fremdsystemen; leer: aus */
    outboundFolder: text("outbound_folder"),
    /** Freigegebene Absender (Adresse oder Domain); leer: jeder Absender */
    allowedSenders: text("allowed_senders").array().notNull().default(sql`'{}'::text[]`),
    /** Was mit einer abgelegten Mail im Postfach geschieht: gelesen markieren, in archive_folder verschieben oder löschen */
    afterFetch: text("after_fetch", { enum: ["seen", "move", "delete"] })
      .notNull()
      .default("seen"),
    /** Zielordner bei after_fetch = move */
    archiveFolder: text("archive_folder"),
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    /** Mails nicht freigegebener Absender beim letzten Abruf (nur die Zahl, ohne Absender und Betreff) */
    lastRejected: integer("last_rejected").notNull().default(0),
    lastError: text("last_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("inbox_settings_single_row", sql`${t.id} = 1`),
    check("inbox_settings_after_fetch", sql`${t.afterFetch} in ('seen', 'move', 'delete')`),
    check(
      "inbox_settings_transport",
      sql`(${t.transport} = 'imap' and ${t.host} is not null and ${t.port} is not null and ${t.secure} is not null and ${t.ciphertext} is not null)
        or (${t.transport} = 'graph' and ${t.host} is null and ${t.port} is null and ${t.secure} is null and ${t.ciphertext} is null)`,
    ),
  ],
);

/** Abgerufene Mails mit den daraus angelegten Belegen; je Message-ID genau einmal */
export const inboxMessages = pgTable("inbox_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageId: text("message_id").notNull().unique(),
  /** Aus welchem Ordner die Mail kam */
  direction: text("direction", { enum: ["eingang", "ausgang"] })
    .notNull()
    .default("eingang"),
  sender: text("sender").notNull(),
  subject: text("subject").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  /** Neu angelegte Belege */
  documentIds: uuid("document_ids").array().notNull().default(sql`'{}'::uuid[]`),
  /** Anhänge, die schon als Beleg vorhanden waren */
  duplicates: integer("duplicates").notNull().default(0),
  /** Übersprungene Anhänge mit Grund */
  skipped: text("skipped").array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Ausgangsrechnungen aus dem Ordner für Ausgangsrechnungen des Postfachs (#660): Das PDF liegt abgelegt, die Angaben
 * prüft der Nutzer beim Übernehmen. Eine Datei steht nur einmal da (SHA-256); verworfene Einträge bleiben, damit der
 * Abruf dieselbe Datei nicht wieder anbietet.
 */
export const inboxOutgoing = pgTable("inbox_outgoing", {
  id: uuid("id").primaryKey().defaultRandom(),
  sha256: text("sha256").notNull().unique(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  sender: text("sender").notNull(),
  subject: text("subject").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  status: text("status", { enum: ["offen", "uebernommen", "verworfen"] })
    .notNull()
    .default("offen"),
  /** Die daraus übernommene Rechnung */
  invoiceId: uuid("invoice_id").references(() => invoices.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Woher die Datei kam (#297, #2584): Abruf des Postfachs, REST-API oder ein Beleg; bei der API steht in sender der Name des Tokens */
  herkunft: text("herkunft", { enum: ["email", "api", "beleg"] })
    .notNull()
    .default("email"),
  /** Angaben, die das Fremdsystem über die API mitgeschickt hat; sie füllen das Formular vor, gebucht wird erst nach der Prüfung */
  angaben: jsonb("angaben").$type<Record<string, unknown>>(),
});

/** Gesendete E-Mails; Fristen-Erinnerungen merken sich, welche Frist zu welcher Stufe schon erinnert wurde */
export const mailLog = pgTable("mail_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind", { enum: ["test", "fristen", "rechnung", "mahnung", "angebot", "pruefwert"] }).notNull(),
  /** Versandweg dieses Versuchs; ältere Zeilen sind SMTP */
  transport: text("transport", { enum: ["smtp", "graph"] })
    .notNull()
    .default("smtp"),
  /** Empfänger, bei mehreren durch Komma getrennt */
  recipient: text("recipient").notNull(),
  /** Blindkopie an sich selbst */
  bcc: text("bcc"),
  /** Kopie an den Ansprechpartner des Kunden (#912) */
  cc: text("cc"),
  invoiceId: uuid("invoice_id").references(() => invoices.id),
  dunningId: uuid("dunning_id").references(() => dunnings.id),
  quoteId: uuid("quote_id").references(() => quotes.id),
  /** Dateinamen der Anhänge */
  attachments: text("attachments").array().notNull().default(sql`'{}'::text[]`),
  subject: text("subject").notNull(),
  ok: boolean("ok").notNull(),
  error: text("error"),
  /** Ordner im eigenen Postfach, in dem die gesendete Mail abgelegt ist (#2326); null: keine Ablage */
  sentFolder: text("sent_folder"),
  /** Warum die Ablage nicht gelang; die Mail ist trotzdem gesendet (`ok`) */
  sentFolderError: text("sent_folder_error"),
  /** Fristen-ID und Tage vorher, z. B. ustva-2026-09:7 */
  reminderKeys: text("reminder_keys").array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Pauschalen ohne Beleg (Homeoffice-Tagespauschale, Fahrten mit dem Privatfahrzeug, Verpflegungsmehraufwand,
 * Entfernungspauschale für Wege zur Betriebsstätte), gebucht Aufwand an Privateinlage. Nur anhängen: ein Storno ist eine eigene Zeile mit negativem Betrag.
 */
export const pauschalen = pgTable(
  "pauschalen",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    art: text("art", { enum: ["homeoffice", "fahrt", "verpflegung", "entfernung", "arbeitszimmer"] }).notNull(),
    /** Homeoffice und Entfernungspauschale: letzter Tag des Monats; sonst der Tag der Fahrt bzw. Reise */
    date: date("date", { mode: "string" }).notNull(),
    /** Anlass, Ziel, Kunde */
    description: text("description").notNull(),
    /** Homeoffice: { tage }; Fahrt: { km (einfach, eine Nachkommastelle), fahrzeug, hinUndZurueck, satz, stand };
     * Verpflegung: { tag, ausland?, quelle? } (ausland und quelle nur im Ausland; ältere Einträge mit fruehstueck, mittag, abend);
     * Entfernung: { tage, km, betriebsstaette }; Arbeitszimmer: { jahr, monate } */
    details: geprueftesJsonb("details", pauschalenDetails).notNull(),
    /** Beim Storno negativ */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    /** Storno: die aufgehobene Pauschale */
    reversesId: uuid("reverses_id"),
    journalEntryId: uuid("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "pauschalen_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
    index("pauschalen_description_trgm_idx").using("gin", sql`haben_unaccent(${t.description}) gin_trgm_ops`),
  ],
);

/**
 * Kassenbuch: jede Bewegung der Barkasse mit fortlaufender Nummer, nur anhängen. Bar bezahlte Belege
 * stehen hier mit ihrem Beleg, Bareinnahmen auf Ausgangsrechnungen mit ihrer Rechnung; Einlagen, Entnahmen und
 * Geldtransit von und zur Bank ohne Beleg. Korrekturen nur per Storno (Gegenzeile).
 */
export const cashEntries = pgTable(
  "cash_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Lfd. Nr. im Kassenbuch, lückenlos */
    number: integer("number").notNull().unique(),
    date: date("date", { mode: "string" }).notNull(),
    /** Eingang positiv, Ausgang negativ */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    kind: text("kind", { enum: ["beleg", "einlage", "entnahme", "abhebung", "einzahlung", "rechnung", "einnahme", "import"] }).notNull(),
    text: text("text").notNull(),
    documentId: uuid("document_id").references(() => documents.id),
    /** Bareinnahme auf eine Ausgangsrechnung (Kasse an Forderungen), auch bei ihrer Gegenzeile; mehrere Zeilen je Rechnung bei Teilzahlungen */
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    /** Bareinnahme: Netto und Steuer je Satz, wie gebucht (settlementTaxShares), und für welche Rechnung; wie bei allocations */
    taxShares: jsonb("tax_shares").$type<TaxShare[]>(),
    taxSharesInvoiceId: uuid("tax_shares_invoice_id"),
    /**
     * Bareinnahme ohne Rechnung (kind „einnahme“, #276): Steuerbehandlung und Satz in Basispunkten, siehe
     * packages/core/src/bareinnahme.ts; Voranmeldung und EÜR lesen sie von hier, die Gegenzeile trägt dieselben Angaben
     */
    taxTreatment: text("tax_treatment", { enum: BAREINNAHME_BEHANDLUNG_KEYS }),
    taxRate: integer("tax_rate").$type<BasisPoints>(),
    /** Storno: die aufgehobene Zeile */
    reversesId: uuid("reverses_id"),
    journalEntryId: uuid("journal_entry_id").references(() => journalEntries.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "cash_entries_einnahme",
      sql`case when ${t.kind} = 'einnahme' then ${t.taxTreatment} is not null and ${t.taxRate} is not null else ${t.taxTreatment} is null and ${t.taxRate} is null end`,
    ),
    uniqueIndex("cash_entries_document").on(t.documentId),
    uniqueIndex("cash_entries_reverses").on(t.reversesId),
    index("cash_entries_invoice").on(t.invoiceId),
    check("cash_entries_invoice_kind", sql`(${t.kind} = 'rechnung') = (${t.invoiceId} is not null)`),
    foreignKey({ name: "cash_entries_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
    index("cash_entries_text_trgm_idx").using("gin", sql`haben_unaccent(${t.text}) gin_trgm_ops`),
  ],
);

/**
 * Jede Änderung mit altem und neuem Wert, per Trigger befüllt, nur anhängen. Jeder Eintrag ist mit seinem
 * Vorgänger verkettet: row_hash = SHA-256(prev_hash || Inhalt), berechnet vom Trigger in der Datenbank.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actor: text("actor"),
    tableName: text("table_name").notNull(),
    rowId: text("row_id"),
    action: text("action", { enum: ["INSERT", "UPDATE", "DELETE"] }).notNull(),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    /** Position in der Kette, lückenlos ab 1 in der Reihenfolge der Verkettung */
    seq: bigint("seq", { mode: "number" }).notNull(),
    prevHash: bytea("prev_hash").notNull(),
    rowHash: bytea("row_hash").notNull(),
  },
  (t) => [index("audit_log_at").on(t.at), index("audit_log_row").on(t.tableName, t.rowId), uniqueIndex("audit_log_seq").on(t.seq)],
);

/** Stand ab dem Tag der Umstellung oder dem angegebenen Tag. Die ID ist die Kettenposition der Firmendaten (#2843). */
export const kleinunternehmerChanges = pgTable(
  "kleinunternehmer_changes",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .references(() => auditLog.seq),
    effectiveDate: date("effective_date", { mode: "string" }).notNull(),
    kleinunternehmer: boolean("kleinunternehmer").notNull(),
    explicitDate: boolean("explicit_date").notNull(),
    /** Eine unbestätigte Neuanlage zählt nur für die strenge Sperre ab ihrem Tag, außer die Firma hat die Vorgabe schon benutzt. */
    source: text("source", { enum: ["setting", "used_default", "reset"] })
      .notNull()
      .default("setting"),
  },
  (t) => [
    check("kleinunternehmer_changes_date", sql`isfinite(${t.effectiveDate}) and ${t.effectiveDate} >= '0001-01-01'`),
    check(
      "kleinunternehmer_changes_source",
      sql`${t.source} = 'setting' or (${t.source} in ('used_default', 'reset') and not ${t.kleinunternehmer} and not ${t.explicitDate})`,
    ),
    check("kleinunternehmer_changes_explicit", sql`not ${t.kleinunternehmer} or not ${t.explicitDate}`),
  ],
);

/** Kopf der Kette im Audit-Log, genau eine Zeile; nur der Trigger auf audit_log schreibt sie fort. */
export const auditChain = pgTable(
  "audit_chain",
  {
    id: smallint("id").primaryKey().default(1),
    seq: bigint("seq", { mode: "number" }).notNull(),
    hash: bytea("hash").notNull(),
  },
  (t) => [check("audit_chain_single_row", sql`${t.id} = 1`)],
);

/**
 * Ab welchem Eintrag im Audit-Log die Hashes von PDF und XML gelten (#2038): der Kopf der Kette, bevor die Migration die
 * Hashes des Bestands nachträgt. Ein früherer Eintrag mit omitted_sha256 kann nur angehängt sein und zählt im Abgleich
 * nicht. Eine Zeile, nur anhängen.
 */
export const auditHashSince = pgTable(
  "audit_hash_since",
  {
    id: smallint("id").primaryKey().default(1),
    seq: bigint("seq", { mode: "number" }).notNull(),
  },
  (t) => [check("audit_hash_since_single_row", sql`${t.id} = 1`)],
);

/**
 * Siegel festgeschriebener Datensätze: SHA-256 über ihr Dokument in seal_documents (Zeile samt Kindzeilen wie
 * Buchungszeilen, Positionen, Steuerbeträge), angelegt per Trigger beim Festschreiben; für nur anhängbare Tabellen
 * (Kassenbuch, Zuordnungen, Pauschalen, AfA) beim Einfügen. Steht über das Audit-Log in der Kette.
 * Nur anhängen.
 */
export const seals = pgTable(
  "seals",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tableName: text("table_name", {
      enum: [
        "journal_entries",
        "invoices",
        "documents",
        "vat_returns",
        "cash_entries",
        "allocations",
        "pauschalen",
        "asset_depreciations",
        "leased_vehicle_years",
      ],
    }).notNull(),
    rowId: uuid("row_id").notNull(),
    /** Nur Format 0: Spalten je Tabelle, über die der Hash gebildet ist; spätere neue Spalten bleiben außen vor */
    columns: jsonb("columns").$type<Record<string, string[]>>(),
    /** Format des Dokuments (seal_formats); 0 ist der Bestand aus der Zeit, als das Siegel über die Zeile ging */
    format: integer("format").notNull(),
    digest: text("digest").notNull(),
    /** true: nachträglich für schon festgeschriebene Datensätze angelegt, nicht beim Festschreiben */
    genesis: boolean("genesis").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("seals_row").on(t.tableName, t.rowId)],
);

/** Ein Feld oder eine Kindtabelle, die ein Format als erstes liest (seal_formats.new_fields) */
export type SealNewField = { tabelle: string; feld: string; standard: unknown; teil?: string } | { tabelle: string; teil: string; leer: true };

/**
 * Formate der Siegel je Art (Name der Tabelle bei der Anmeldung): welche Dokumentfunktion das Dokument baut und an
 * welchen Stellen es auf Inhalte in seal_contents verweist. Das höchste Format gilt für neue Siegel. Nur anhängen.
 */
export const sealFormats = pgTable(
  "seal_formats",
  {
    tableName: text("table_name").notNull(),
    format: integer("format").notNull(),
    builder: text("builder").notNull(),
    contentPaths: jsonpathArray("content_paths").notNull().default(sql`'{}'`),
    /**
     * Was dieses Format als erstes liest, mit dem Wert, den Zeilen älterer Formate dort haben dürfen (Standardwert beim
     * Anlegen des Formats, sonst NULL): je Eintrag tabelle und feld, bei einer Kindtabelle dazu teil; eine neue Kindtabelle
     * als teil mit leer. Die Namen sind die Schlüssel im Dokument dieses Formats; sie folgen keinem Umbenennen.
     */
    newFields: jsonb("new_fields").$type<SealNewField[]>().notNull().default(sql`'[]'`),
  },
  (t) => [primaryKey({ columns: [t.tableName, t.format] }), check("seal_formats_builder_prefix", sql`starts_with(${t.builder}, 'haben_')`)],
);

/** Dokument eines Siegels: der Text, über den sein SHA-256 geht. Nur anhängen. */
export const sealDocuments = pgTable("seal_documents", {
  sealId: bigint("seal_id", { mode: "number" })
    .primaryKey()
    .references(() => seals.id),
  body: text("body").notNull(),
});

/** Binärdaten aus Dokumenten (PDF), einmal unter ihrem SHA-256; im Dokument steht der Hash. Nur anhängen. */
export const sealContents = pgTable("seal_contents", {
  sha256: text("sha256").primaryKey().generatedAlwaysAs(sql`encode(sha256(content), 'hex')`),
  content: bytea("content").notNull(),
});

/** Kunden und Lieferanten. Jede Änderung legt per Trigger eine Version in contact_versions ab. */
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kundennummer: text("kundennummer"),
    /** Rollen: ein Kontakt kann Kunde, Lieferant oder beides sein; bestehende Kontakte sind Kunden */
    isCustomer: boolean("is_customer").notNull().default(true),
    isSupplier: boolean("is_supplier").notNull().default(false),
    /** Sammelkontakt (#3442): ein Kunde, dem Fremdrechnungen an Privatkunden ohne USt-IdNr. zugeordnet werden; nur für Kunden */
    isSammelkontakt: boolean("is_sammelkontakt").notNull().default(false),
    /** Nummer beim Lieferanten bzw. eigene Lieferantennummer, frei */
    lieferantennummer: text("lieferantennummer"),
    name: text("name").notNull(),
    /** Adresszusatz (Abteilung, c/o, Gebäude): im PDF eine eigene Zeile, in der E-Rechnung BT-51 (#914) */
    adresszusatz: text("adresszusatz").notNull().default(""),
    strasse: text("strasse").notNull().default(""),
    plz: text("plz").notNull().default(""),
    ort: text("ort").notNull().default(""),
    land: text("land").notNull().default("DE"),
    vatTerritory: text("vat_territory").$type<VatTerritory>(),
    email: text("email").notNull().default(""),
    /** Telefonnummer, wie eingegeben (#322) */
    telefon: text("telefon").notNull().default(""),
    /**
     * Alle Kontaktwege mit Zweck (#912), in der Reihenfolge der Eingabe. `email` und `telefon` bleiben als Text daneben
     * (Suche, API, Import) und folgen dieser Liste; das Speichern hält sie gleich.
     */
    kommunikation: jsonb("kommunikation").$type<KommunikationEintrag[]>().notNull().default([]),
    ustId: text("ust_id").notNull().default(""),
    iban: text("iban").notNull().default(""),
    leitwegId: text("leitweg_id").notNull().default(""),
    /** Unsere Lieferantennummer bei diesem Kunden, vom Kunden vergeben (#711); steht auf der Rechnung, im XML als BT-29 */
    unsereLieferantennummer: text("unsere_lieferantennummer").notNull().default(""),
    defaultFormat: invoiceFormatEnum("default_format"),
    /** Skonto für Rechnungen an diesen Kunden; null = Vorgabe aus den Firmendaten, leer = kein Skonto */
    skonto: jsonb("skonto").$type<SkontoStufe[]>(),
    /**
     * Umsatzsteuer-Behandlung für neue Rechnungen, Angebote und Vorlagen an diesen Kunden (#2512); null = wie in den
     * Firmendaten. Nur eine Vorgabe: Der Entwurf speichert seine eigene Behandlung, das Festschreiben prüft sie.
     */
    taxTreatment: text("tax_treatment", { enum: TAX_TREATMENT_KEYS }),
    /** Vorschrift nach § 4 UStG zur Vorgabe „steuerfrei“ (#2512), sonst null */
    taxExemption: jsonb("tax_exemption").$type<Section4Provision>(),
    /**
     * Gespeicherte Lieferanschriften (#913), höchstens eine als Vorgabe für neue Rechnungen und Angebote. Der Beleg
     * speichert eine Kopie (`delivery_address`), spätere Änderungen hier berühren ihn nicht.
     */
    lieferanschriften: jsonb("lieferanschriften").$type<(DeliveryAddress & { vorgabe: boolean })[]>().notNull().default([]),
    /** Sprache von Rechnungen und Angeboten an diesen Kontakt */
    language: text("language", { enum: ["de", "en"] })
      .notNull()
      .default("de"),
    /** Herkunft aus dem Lexoffice-Import, damit alte Rechnungen und Belege ihm zugeordnet bleiben */
    lexofficeId: text("lexoffice_id").unique(),
    /** Herkunft aus dem sevDesk-Import */
    sevdeskId: text("sevdesk_id").unique(),
    /** Herkunft aus dem FastBill-Import (CUSTOMER_ID) */
    fastbillId: text("fastbill_id").unique(),
    /** Herkunft aus dem MOCO-Import (id der Firma) */
    mocoId: text("moco_id").unique(),
    /** Herkunft aus dem Papierkram-Import (Subdomain und Kontakt-ID) */
    papierkramId: text("papierkram_id").unique(),
    /**
     * DATEV-Personenkonten für den Buchungsstapel (#327), getrennt von Kunden- und Lieferantennummer; beide an einem
     * Kontakt möglich. Bereiche bei vierstelligen Sachkonten nach DATEV-Kontenrahmen SKR 03/04 2026, S. 36.
     */
    debitorNr: integer("debitor_nr").unique(),
    kreditorNr: integer("kreditor_nr").unique(),
    /** Bevorzugtes Zahlungskonto für Rechnungen und Angebote an diesen Kunden (#1887); null = Standard aus den Firmendaten */
    bankverbindungId: uuid("bankverbindung_id").references(() => bankverbindungen.id, { onDelete: "set null" }),
    /** Stundensatz für Leistungseinträge (#417); null = keiner hinterlegt */
    hourlyRateCents: bigint("hourly_rate_cents", { mode: "number" }).$type<Cents>(),
    /**
     * Referenz eines Dienstes außerhalb von Haben (#3500): Quelle und Kennung des Kontakts dort, über die REST-API gesetzt.
     * Gehört zum Kontakt, nicht zur Version, und bleibt beim Ändern; der Stand je Version steht in contact_versions.
     */
    externalSource: text("external_source"),
    externalId: text("external_id"),
    version: integer("version").notNull().default(1),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("contacts_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`),
    index("contacts_kundennummer_trgm_idx").using("gin", sql`haben_unaccent(${t.kundennummer}) gin_trgm_ops`),
    index("contacts_lieferantennummer_trgm_idx").using("gin", sql`haben_unaccent(${t.lieferantennummer}) gin_trgm_ops`),
    index("contacts_email_trgm_idx").using("gin", sql`haben_unaccent(${t.email}) gin_trgm_ops`),
    index("contacts_ort_trgm_idx").using("gin", sql`haben_unaccent(${t.ort}) gin_trgm_ops`),
    index("contacts_ust_id_trgm_idx").using("gin", sql`haben_unaccent(${t.ustId}) gin_trgm_ops`),
    index("contacts_iban_trgm_idx").using("gin", sql`haben_unaccent(${t.iban}) gin_trgm_ops`),
    index("contacts_debitor_nr_trgm_idx").using("gin", sql`haben_unaccent(${t.debitorNr}::text) gin_trgm_ops`),
    index("contacts_kreditor_nr_trgm_idx").using("gin", sql`haben_unaccent(${t.kreditorNr}::text) gin_trgm_ops`),
    // Feldsuche in der Vergleichsform („ABC“ findet „A.B.C.“, #3447), Ausdruck aus volltext.ts
    index("contacts_name_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.name)} gin_trgm_ops`),
    index("contacts_kundennummer_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.kundennummer)} gin_trgm_ops`),
    index("contacts_lieferantennummer_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.lieferantennummer)} gin_trgm_ops`),
    index("contacts_email_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.email)} gin_trgm_ops`),
    index("contacts_ort_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.ort)} gin_trgm_ops`),
    index("contacts_ust_id_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.ustId)} gin_trgm_ops`),
    check("contacts_debitor_nr_bereich", sql`${t.debitorNr} between 10000 and 69999`),
    check("contacts_kreditor_nr_bereich", sql`${t.kreditorNr} between 70000 and 99999`),
    check("contacts_external_ref_pair", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
    uniqueIndex("contacts_external_ref").on(t.externalSource, t.externalId),
  ],
);

/**
 * Eigene Sachkonten (#270, Stufe 1): ein Aufwandskonto mit eigener Nummer und eigenem Namen. Für Steuer, EÜR und E-Bilanz
 * zählt es wie seine Elternkategorie (`parent_category`). Nummer, Kontenrahmen und Elternkategorie ändern sich nie (Trigger,
 * drizzle/0211); wer sich vertippt, löscht das Konto, solange nichts darauf zeigt, und legt es neu an. Der Name ist änderbar.
 */
export const ownAccounts = pgTable(
  "own_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kontenrahmen: kontenrahmenEnum("kontenrahmen").notNull(),
    account: text("account").notNull(),
    name: text("name").notNull(),
    parentCategory: text("parent_category").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("own_accounts_nummer", sql`${t.account} ~ '^[0-9]{4}$'`),
    check("own_accounts_name", sql`length(btrim(${t.name})) between 1 and 80`),
    uniqueIndex("own_accounts_nummer_key").on(t.kontenrahmen, t.account),
    index("own_accounts_account_trgm_idx").using("gin", sql`haben_unaccent(${t.account}) gin_trgm_ops`),
    index("own_accounts_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`),
  ],
);

/**
 * Betriebe eines Einzelunternehmers (#484), Stufe 1: Name und Einkunftsart. Alle Betriebe stehen hier, auch der erste, der beim
 * Einschalten aus den Firmendaten entsteht. Einer ist der Fallback für Buchungszeilen ohne KOST1 (`isFallback`, höchstens
 * einer durch den Teilindex; ein Wechsel wäre ein Update zweier Zeilen in einer Transaktion). Aufgabe eines Betriebs, Steuerdaten
 * und Beginn kommen als weitere Spalten. Nicht löschbar, wie Kostenstellen.
 */
export const betriebe = pgTable(
  "betriebe",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** null nur, weil company.einkunftsart es auch sein kann; neue Betriebe tragen sie immer */
    einkunftsart: text("einkunftsart", { enum: EINKUNFTSART_KEYS }),
    isFallback: boolean("is_fallback").notNull().default(false),
    /** Vorsteuerabzug des Betriebs (§ 15 Abs. 2 und 4 UStG): null wie die Firmendaten, true ohne, false mit Abzug */
    ohneVorsteuerabzug: boolean("ohne_vorsteuerabzug"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("betriebe_name", sql`length(btrim(${t.name})) between 1 and 80`),
    check("betriebe_einkunftsart", sql`${t.einkunftsart} is null or ${t.einkunftsart} in ('gewerbe', 'selbstaendig')`),
    uniqueIndex("betriebe_name_key").on(sql`lower(btrim(${t.name}))`),
    uniqueIndex("betriebe_is_fallback_key").on(t.isFallback).where(sql`${t.isFallback}`),
  ],
);

/** Eigene Kostenstellen. Die Kennung ist je DATEV-Dimension eindeutig und bleibt für gebuchte Zeilen stabil. */
export const costCenters = pgTable(
  "cost_centers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dimension: text("dimension", { enum: ["kost1", "kost2"] }).notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** Sphäre einer steuerbegünstigten Körperschaft (#497), nur an KOST1 und fest ab dem Anlegen; null = keine Zuordnung */
    sphaere: text("sphaere", { enum: SPHAEREN_AUSWAHL }),
    /** Betrieb eines Einzelunternehmers (#484), nur an KOST1 und fest ab dem Anlegen; null = keine Zuordnung */
    betriebId: uuid("betrieb_id").references(() => betriebe.id, { onDelete: "restrict" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("cost_centers_dimension", sql`${t.dimension} in ('kost1', 'kost2')`),
    check("cost_centers_code", sql`${t.code} ~ '^[A-Za-z0-9_][A-Za-z0-9_ ]{0,35}$' and ${t.code} = btrim(${t.code})`),
    check("cost_centers_name", sql`length(btrim(${t.name})) between 1 and 80`),
    // Nur Standardkennungen sind reserviert (sphaerenKennungProblem in @haben/core).
    check(
      "cost_centers_sphaere",
      sql`${t.sphaere} is null or (${t.dimension} = 'kost1' and
        ${t.sphaere} in ('ideell', 'vermoegensverwaltung', 'zweckbetrieb', 'wirtschaftlich', 'sammelposten') and
        ${t.sphaere} = case
        when ${t.code} = '1' then 'ideell'
        when ${t.code} = '2' then 'vermoegensverwaltung'
        when ${t.code} ~ '^3[1-9]?$' then 'zweckbetrieb'
        when ${t.code} ~ '^4[1-9]?$' then 'wirtschaftlich'
        when ${t.code} = '9' then 'sammelposten'
        else ${t.sphaere} end)`,
    ),
    check("cost_centers_betrieb", sql`${t.betriebId} is null or (${t.dimension} = 'kost1' and ${t.sphaere} is null)`),
    uniqueIndex("cost_centers_dimension_code_key").on(t.dimension, t.code),
  ],
);

/**
 * Abrechenbare Leistungen (#417): ein Zeiteintrag je Kunde. Die Dauer steht in Minuten, der Stundensatz als Kopie vom
 * Anlegen (Cent; null = keiner bekannt). Einträge von außen (Kimai, Toggl) tragen Quelle und Kennung, damit ein zweiter
 * Abruf nichts verdoppelt.
 */
export const serviceEntries = pgTable(
  "service_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    workedOn: date("worked_on", { mode: "string" }).notNull(),
    minutes: integer("minutes").notNull(),
    description: text("description").notNull().default(""),
    hourlyRateCents: bigint("hourly_rate_cents", { mode: "number" }).$type<Cents>(),
    /** Erfasst, kommt aber nie in einen Rechnungsentwurf (z. B. interne Zeit) */
    nonBillable: boolean("non_billable").notNull().default(false),
    /** Abrechenbare Dauer in Minuten, wenn sie von der erfassten abweicht; null = die erfasste */
    billableMinutes: integer("billable_minutes"),
    /** Projekt als freier Text, nur zum Gruppieren und Filtern; keine Projektverwaltung */
    project: text("project").notNull().default(""),
    externalSource: text("external_source"),
    externalId: text("external_id"),
    /**
     * Rechnung, auf der der Eintrag abgerechnet ist (Entwurf oder festgeschrieben). Nach dem Storno der Rechnung gilt er wieder als
     * offen und wird beim nächsten Abrechnen neu verknüpft. Eigene Spalte statt an invoices: Neue Spalten dort landen im Siegel.
     */
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("service_entries_minutes", sql`${t.minutes} between 1 and 1440`),
    check("service_entries_billable_minutes", sql`${t.billableMinutes} is null or ${t.billableMinutes} between 1 and 1440`),
    check("service_entries_rate", sql`${t.hourlyRateCents} is null or ${t.hourlyRateCents} >= 0`),
    check("service_entries_extern", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
    uniqueIndex("service_entries_extern_key").on(t.externalSource, t.externalId),
    index("service_entries_contact").on(t.contactId, t.workedOn),
    index("service_entries_invoice").on(t.invoiceId),
    index("service_entries_description_trgm_idx").using("gin", sql`haben_unaccent(${t.description}) gin_trgm_ops`),
    index("service_entries_project_trgm_idx").using("gin", sql`haben_unaccent(${t.project}) gin_trgm_ops`),
  ],
);

/** Stand eines Kontakts je Version, nur anhängen */
export const contactVersions = pgTable(
  "contact_versions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    version: integer("version").notNull(),
    data: jsonb("data").$type<Record<string, string | number | null>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contact_versions_contact_version").on(t.contactId, t.version)],
);

/**
 * Ansprechpartner eines Kontakts (#424): Name, E-Mail, Telefon und Funktion. Änderbar (ein Tippfehler), nicht löschbar:
 * Wer nicht mehr dabei ist, wird deaktiviert. Im Entwurf von Rechnung und Angebot wählbar; beim Festschreiben steht der
 * Stand als `ansprechpartner` im Käufer des Belegs, spätere Änderungen an der Person berühren ihn nicht.
 */
export const contactPersons = pgTable(
  "contact_persons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    name: text("name").notNull(),
    email: text("email").notNull().default(""),
    telefon: text("telefon").notNull().default(""),
    /** Funktion oder Abteilung, nur in Haben; EN 16931 kennt dafür keinen Term */
    funktion: text("funktion").notNull().default(""),
    /** Persönliche Anrede für {anrede} in den Texten des Belegs (#3129), frei, etwa „Sehr geehrte Frau Muster“; leer = „Guten Tag“ */
    anrede: text("anrede").notNull().default(""),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    /** Wer angelegt hat (Benutzer-ID wie im Audit-Log) */
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("contact_persons_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`),
    index("contact_persons_email_trgm_idx").using("gin", sql`haben_unaccent(${t.email}) gin_trgm_ops`),
    // Feldsuche in der Vergleichsform (#3447), Ausdruck aus volltext.ts
    index("contact_persons_name_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.name)} gin_trgm_ops`),
    index("contact_persons_email_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.email)} gin_trgm_ops`),
    index("contact_persons_contact").on(t.contactId),
    check("contact_persons_name", sql`length(btrim(${t.name})) > 0`),
  ],
);

/**
 * SEPA-Lastschriftmandate eines Kunden (#445): nur anhängen. Was sich am Mandat ändert, ist ein neues Mandat; ein
 * Widerruf steht in sepa_mandate_revocations, das unterschriebene Mandat als PDF in sepa_mandate_files.
 */
export const sepaMandates = pgTable(
  "sepa_mandates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    /**
     * Mandatsreferenz (AT-M001), je Gläubiger eindeutig. Groß- und Kleinschreibung zählen nicht (DK, Anlage 3 V3.9,
     * Kap. 2.2.2), daher der eindeutige Index auf lower(reference)
     */
    reference: text("reference").notNull(),
    /** Datum der Unterschrift (AT-M007, DtOfSgntr) */
    signedOn: date("signed_on", { mode: "string" }).notNull(),
    /** Basislastschrift (CORE) oder Firmenlastschrift (B2B) */
    scheme: text("scheme", { enum: ["CORE", "B2B"] }).notNull(),
    /** Sequenz des ersten Einzugs aus Haben: FRST für ein neues Mandat, RCUR, wenn schon vor Haben eingezogen wurde */
    firstSequence: text("first_sequence", { enum: ["FRST", "RCUR"] }).notNull(),
    /** Letzter Einzug vor Haben (für den Verfall nach 36 Monaten); null = keiner oder unbekannt */
    lastCollectionBefore: date("last_collection_before", { mode: "string" }),
    /** Zahlungspflichtiger: Kontoinhaber, IBAN, BIC (optional) */
    debtorName: text("debtor_name").notNull(),
    debtorIban: text("debtor_iban").notNull(),
    debtorBic: text("debtor_bic").notNull().default(""),
    /** Wer angelegt hat (Benutzer-ID wie im Audit-Log) */
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sepa_mandates_reference").on(sql`lower(${t.reference})`),
    index("sepa_mandates_contact").on(t.contactId),
    check("sepa_mandates_scheme", sql`${t.scheme} in ('CORE', 'B2B')`),
    check("sepa_mandates_first_sequence", sql`${t.firstSequence} in ('FRST', 'RCUR')`),
    check("sepa_mandates_reference_format", sql`${t.reference} ~ '^[A-Za-z0-9+?/:().,'' -]{1,35}$'`),
    check("sepa_mandates_last_collection", sql`${t.lastCollectionBefore} is null or ${t.lastCollectionBefore} >= ${t.signedOn}`),
    // Ein Einzug vor Haben heißt: der nächste ist eine Folgelastschrift
    check("sepa_mandates_rcur_with_collection", sql`${t.lastCollectionBefore} is null or ${t.firstSequence} = 'RCUR'`),
  ],
);

/** Unterschriebenes Mandat als PDF im Dokumentenspeicher; nur anhängen, das jüngste gilt */
export const sepaMandateFiles = pgTable(
  "sepa_mandate_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => sepaMandates.id),
    filename: text("filename").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sepa_mandate_files_mandate").on(t.mandateId), index("sepa_mandate_files_sha256").on(t.sha256)],
);

/** Widerruf eines Mandats durch den Kunden; je Mandat höchstens einer, nur anhängen */
export const sepaMandateRevocations = pgTable(
  "sepa_mandate_revocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => sepaMandates.id),
    /** Ab diesem Tag kein Einzug mehr */
    revokedOn: date("revoked_on", { mode: "string" }).notNull(),
    reason: text("reason").notNull().default(""),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sepa_mandate_revocations_mandate").on(t.mandateId)],
);

/**
 * Bestätigungen ausländischer USt-IdNrn. beim BZSt (§ 18e UStG, #1385), nur anhängen: je Antwort des BZSt, die etwas über
 * die Nummer sagt, eine Zeile mit den gesendeten Angaben und dem empfangenen Datensatz unverändert als Nachweis
 * der qualifizierten Abfrage (UStAE 18e.1 Abs. 2 Sätze 3 bis 5, FAQ des BZSt). Fehler des Dienstes stehen nicht hier.
 */
export const ustidBestaetigungen = pgTable(
  "ustid_bestaetigungen",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    art: text("art", { enum: ["einfach", "qualifiziert"] }).notNull(),
    /** Gesendet: eigene und angefragte USt-IdNr., bei qualifizierter Abfrage Name und Anschrift (Straße und PLZ optional) */
    anfragendeUstid: text("anfragende_ustid").notNull(),
    angefragteUstid: text("angefragte_ustid").notNull(),
    firmenname: text("firmenname"),
    strasse: text("strasse"),
    plz: text("plz"),
    ort: text("ort"),
    /** Empfangen: Status (evatr-…), Zeitpunkt der Anfrage beim BZSt, Gültigkeit und Vergleich A bis D je Angabe */
    status: text("status").notNull(),
    anfrageZeitpunkt: timestamp("anfrage_zeitpunkt", { withTimezone: true }).notNull(),
    gueltigAb: text("gueltig_ab"),
    gueltigBis: text("gueltig_bis"),
    ergFirmenname: text("erg_firmenname"),
    ergStrasse: text("erg_strasse"),
    ergPlz: text("erg_plz"),
    ergOrt: text("erg_ort"),
    /** Technische ID der Antwort */
    bzstId: text("bzst_id"),
    /** Der empfangene Datensatz, wie er kam */
    antwort: text("antwort").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ustid_bestaetigungen_contact").on(t.contactId, t.createdAt),
    check("ustid_bestaetigungen_art", sql`${t.art} in ('einfach', 'qualifiziert')`),
    check("ustid_bestaetigungen_status", sql`${t.status} ~ '^evatr-[0-9]{4}$'`),
    check(
      "ustid_bestaetigungen_vergleich",
      sql`coalesce(${t.ergFirmenname}, 'A') in ('A', 'B', 'C', 'D') and coalesce(${t.ergStrasse}, 'A') in ('A', 'B', 'C', 'D') and coalesce(${t.ergPlz}, 'A') in ('A', 'B', 'C', 'D') and coalesce(${t.ergOrt}, 'A') in ('A', 'B', 'C', 'D')`,
    ),
    // Qualifiziert heißt: mit Name und Ort (OpenAPI-Beschreibung der eVatR-API)
    check("ustid_bestaetigungen_qualifiziert", sql`${t.art} = 'einfach' or (${t.firmenname} is not null and ${t.ort} is not null)`),
  ],
);

export const invoiceKindEnum = pgEnum("invoice_kind", ["rechnung", "storno", "korrektur"]);
export const invoiceStatusEnum = pgEnum("invoice_status", ["draft", "final"]);
/** Externe Referenz übernommener Fremdrechnungen, Stornos und Korrekturen. Die externe ID ist ihre Nummer. */
export const FREMDSYSTEM = "fremdsystem";

/** Ausgangsrechnungen. Beträge in Cent, bei Storno und Korrektur negativ. */
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: invoiceKindEnum("kind").notNull().default("rechnung"),
    status: invoiceStatusEnum("status").notNull().default("draft"),
    /** Erst beim Festschreiben vergeben */
    number: text("number").unique(),
    /** Vorbelegung neuer Rechnungspositionen. Die Buchung liest die tatsächliche Zuordnung an der Position. */
    defaultKost1Id: uuid("default_kost1_id").references(() => costCenters.id),
    defaultKost2Id: uuid("default_kost2_id").references(() => costCenters.id),
    /** Kreis des Zählers: Jahr des Belegdatums, 0 = durchlaufender Zähler (counterCircle) */
    numberYear: smallint("number_year"),
    numberCounter: integer("number_counter"),
    /** Kontakt des Kundenkreises, in dem die Nummer vergeben wurde; NULL = gemeinsamer Kreis (#1426) */
    numberContactId: uuid("number_contact_id").references(() => contacts.id, { onDelete: "restrict" }),
    contactId: uuid("contact_id").references(() => contacts.id),
    contactVersion: integer("contact_version"),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    serviceFrom: date("service_from", { mode: "string" }),
    serviceTo: date("service_to", { mode: "string" }),
    /**
     * „Ausgeführt am“, beim Festschreiben eingefroren (#694): Der Leistungsmonat entscheidet bei Soll-Versteuerung,
     * in welchem Zeitraum die Umsatzsteuer gemeldet wird. Altrechnungen ohne Angabe zählen nach Rechnungsdatum.
     */
    serviceDate: date("service_date", { mode: "string" }),
    /** Meldezeitpunkt für Kz 41 und ZM, beim Festschreiben bestimmt. Bestandsrechnungen zählen weiterhin nach Rechnungsdatum. */
    igDeliveryReportDate: date("ig_delivery_report_date", { mode: "string" }),
    /** EU-Anforderung des Einzelunternehmens: die Meldung folgt erst der Schlusslieferung (#2862). */
    igAdvanceOnDelivery: boolean("ig_advance_on_delivery"),
    paymentTermDays: smallint("payment_term_days").notNull().default(14),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    /**
     * Skonto in den Zahlungsbedingungen, je Stufe Frist in Tagen ab dem Rechnungsdatum und Satz in Basispunkten vom
     * ganzen Betrag; im PDF mit Datum und Betrag, in der E-Rechnung als #SKONTO# in BT-20. Leer = ohne Abzug
     */
    skonto: jsonb("skonto").$type<SkontoStufe[]>().notNull().default([]),
    format: invoiceFormatEnum("format").notNull().default("zugferd"),
    /** Einleitung über den Positionen (Kopftext) */
    intro: text("intro").notNull().default(""),
    /** Hinweis unter den Summen (Fußtext) */
    note: text("note").notNull().default(""),
    /**
     * Einleitung und Hinweis mit Platzhaltern, wie sie im Entwurf standen (#1334): beim Festschreiben gesetzt, wenn
     * Platzhalter eingesetzt wurden (intro/note tragen dann die Werte), sonst leer. Kopieren nimmt sie statt der Werte.
     */
    introVorlage: text("intro_vorlage").notNull().default(""),
    noteVorlage: text("note_vorlage").notNull().default(""),
    /** Aufbewahrungshinweis für Grundstücksleistungen (§ 14 Abs. 4 Satz 1 Nr. 9 UStG), getrennt vom freien Fußtext */
    propertyRetention: boolean("property_retention").notNull().default(false),
    /** Positionen gegliedert nummeriert (#2259): 1, 2.1, 2.2 ab Überschriften; aus = durchgehend 1, 2, 3 */
    groupedNumbering: boolean("grouped_numbering").notNull().default(false),
    /**
     * Anhänge in die E-Rechnung (#1279): Beim Festschreiben kommen die Anhänge samt Stundennachweis als rechnungsbegründende
     * Unterlagen (BG-24) ins XML. Aus = das XML wie ohne Anhänge; ältere Rechnungen bleiben aus.
     */
    attachmentsInEInvoice: boolean("attachments_in_einvoice").notNull().default(false),
    /**
     * Referenzen nach EN 16931 (#389), leer = keine: Bestellnummer des Kunden (BT-13), eigene Auftragsnummer (BT-14) und
     * Lieferschein (BT-16). Im XML an ihrem eigenen Feld, im PDF im Kopfblock.
     */
    buyerOrderReference: text("buyer_order_reference").notNull().default(""),
    sellerOrderReference: text("seller_order_reference").notNull().default(""),
    despatchAdviceReference: text("despatch_advice_reference").notNull().default(""),
    /**
     * Verwendungszweck (BT-83) einer Rechnung aus einem Fremdsystem (#2554), leer = keiner. Der Bankabgleich nutzt ihn wie
     * eine zweite Rechnungsnummer. Eigene Rechnungen lassen ihn leer; ihre E-Rechnung nennt dort die Rechnungsnummer.
     */
    paymentReference: text("payment_reference").notNull().default(""),
    /** Sprache des PDFs */
    language: text("language", { enum: ["de", "en"] })
      .notNull()
      .default("de"),
    /** Währung der Rechnung; bei Fremdwährung sind net/tax/gross und invoice_taxes in Euro umgerechnet */
    currency: text("currency").notNull().default("EUR"),
    exchangeRate: numeric("exchange_rate", { precision: 12, scale: 6 }),
    exchangeRateSource: text("exchange_rate_source", { enum: EXCHANGE_RATE_SOURCE_KEYS }),
    exchangeRateDate: date("exchange_rate_date", { mode: "string" }),
    /** Umsatzsteuerliche Behandlung; außer „regulaer“ stehen alle Positionen auf 0 % */
    taxTreatment: text("tax_treatment", { enum: TAX_TREATMENT_KEYS }).notNull().default("regulaer"),
    /** Eigener Befreiungsgrund auf der Rechnung, sonst der Standardtext der Behandlung */
    exemptionReason: text("exemption_reason").notNull().default(""),
    /** Strukturierte Vorschrift/Leistungsort; alter Freitext bleibt ohne automatische Zuordnung erhalten. */
    taxDetails: jsonb("tax_details").$type<OutgoingTaxDetails>(),
    /** Preise netto oder brutto inkl. USt; brutto nur bei regulärer Besteuerung */
    priceMode: text("price_mode", { enum: PRICE_MODES }).notNull().default("netto"),
    correctsId: uuid("corrects_id"),
    /** Abschlags- oder Schlussrechnung; nur bei kind „rechnung“ */
    variant: text("variant", { enum: ["abschlag", "schluss"] }),
    /** null: vor #622 festgeschriebener Abschlag; dessen bisherige Versteuerung bleibt erhalten. */
    advanceType: text("advance_type", { enum: ["anzahlung", "teilleistung"] }),
    /** null: bisheriges Bilanzverfahren; neue GmbH-/UG-Anzahlungen werden erst mit der Leistung als Erlös gebucht. */
    advanceAccounting: text("advance_accounting", { enum: ["deferred"] }),
    /** Ersatz einer stornierten Schlussrechnung; deren bereits realisierte Leistung bleibt bestehen (#750). */
    replacesInvoiceId: uuid("replaces_invoice_id"),
    /**
     * Storno und Korrektur: „rueckgewaehr“ heißt, bereits vereinnahmte Umsatzsteuer mindert sich erst mit der Rückzahlung
     * an den Kunden (§ 17 UStG, UStAE 17.1 Abs. 2 Satz 3, BFH V R 34/09). Gesetzt beim Festschreiben (Trigger
     * invoices_reduction_rule); leer heißt bisheriges Verfahren, das vor #853 festgeschriebene Korrekturen behalten.
     */
    reductionRule: text("reduction_rule", { enum: ["rueckgewaehr"] }),
    /**
     * Rechnung über § 4 UStG (auch Nr. 2 bis 7) oder Ausfuhr: „leistung“ heißt, Kz 48 bzw. 43 der Voranmeldung zählen sie auch bei Ist im
     * Zeitraum der Leistung, Anzahlungen darauf nicht (#1312, Anleitung zur UStVA 2026). Gesetzt beim Festschreiben (Trigger
     * invoices_exempt_rule); leer heißt bisherige Zuordnung wie Kz 81, die vorher festgeschriebene Ketten behalten.
     */
    exemptRule: text("exempt_rule", { enum: ["leistung"] }),
    /** Angebot, aus dem bzw. zu dem die Rechnung entstanden ist; die Schlussrechnung zieht dessen Abschläge ab */
    quoteId: uuid("quote_id").references((): AnyPgColumn => quotes.id),
    /**
     * Auftragsbestätigung, deren Positionen die Rechnung berechnet (#2828); je Position nennt invoice_lines.confirmation_position
     * die Nummer in der Bestätigung. Nur beim Anlegen an der Bestätigung gesetzt, der Editor ändert ihn nicht.
     */
    orderConfirmationId: uuid("order_confirmation_id").references((): AnyPgColumn => orderConfirmations.id),
    /** Abschlagsrechnung zu einer Zeile des Zahlungsplans im Angebot (Index ab 0) */
    paymentPlanRow: smallint("payment_plan_row"),
    /**
     * Gesamtrabatt wie eingegeben: Prozent oder fester Betrag im Preismodus; höchstens eins. Der
     * Abzug je Satz steckt in invoice_taxes (Bemessungsgrundlage nach Rabatt) und folgt aus Zeilennetto minus Grundlage.
     */
    discountPercent: integer("discount_percent").$type<BasisPoints>(),
    discountAmount: bigint("discount_amount", { mode: "number" }).$type<Cents>(),
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull().default(0),
    tax: bigint("tax", { mode: "number" }).$type<Cents>().notNull().default(0),
    gross: bigint("gross", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Verkäufer und Käufer, wie sie auf der festgeschriebenen Rechnung stehen */
    seller: jsonb("seller").$type<Seller>(),
    buyer: jsonb("buyer").$type<Buyer>(),
    /** Abweichende Lieferanschrift (#913, BT-70 und BG-15); null = wie die Anschrift des Kunden */
    deliveryAddress: jsonb("delivery_address").$type<DeliveryAddress>(),
    pdf: bytea("pdf"),
    pdfSha256: text("pdf_sha256"),
    xml: text("xml"),
    xmlSha256: text("xml_sha256"),
    /** Aus einer wiederkehrenden Rechnung erzeugt, mit dem Termin; je Termin genau eine Rechnung */
    /** Zahlungsart (#445): Überweisung oder Einzug per SEPA-Lastschrift mit dem Mandat; eingezogen wird am Fälligkeitstag */
    paymentMethod: text("payment_method", { enum: INVOICE_PAYMENT_METHODS }).notNull().default("ueberweisung"),
    paidVia: text("paid_via"),
    paidOn: date("paid_on", { mode: "string" }),
    sepaMandateId: uuid("sepa_mandate_id").references(() => sepaMandates.id),
    /** Gewählter Ansprechpartner des Kunden (#424); der festgeschriebene Stand steht im Käufer */
    contactPersonId: uuid("contact_person_id").references(() => contactPersons.id),
    /**
     * Zahlungskonto des Entwurfs (#1887); null = Standard aus den Firmendaten. Bei Lastschrift gilt immer der Standard,
     * auf ihn lautet das Gläubigerkonto. Beim Festschreiben geleert: Dann gilt die Kopie im Verkäufer (seller).
     */
    bankverbindungId: uuid("bankverbindung_id").references(() => bankverbindungen.id, { onDelete: "set null" }),
    /** Abtretungsangaben (#1966); beim Festschreiben zusammen mit der Rechnung versiegelt. */
    factoring: jsonb("factoring").$type<NonNullable<InvoiceDocument["factoring"]>>(),
    recurringId: uuid("recurring_id"),
    recurringDate: date("recurring_date", { mode: "string" }),
    /** Offene Rechnung aus Lexoffice übernommen: Original-PDF, Eröffnungsbuchung statt Erlösbuchung */
    lexofficeVoucherId: uuid("lexoffice_voucher_id").unique(),
    /**
     * Vorgang außerhalb von Haben, aus dem ein Entwurf über die REST-API entstanden ist (#199): Plattform, etwa „etsy“,
     * und deren Bestellnummer. Zusammen eindeutig, damit derselbe Vorgang nicht doppelt angelegt wird. Fließt wie jede
     * Spalte ab dem Festschreiben ins Siegel ein und ist danach gesperrt.
     */
    externalSource: text("external_source"),
    externalId: text("external_id"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("invoices_payment_method", sql`${t.paymentMethod} in ('ueberweisung', 'lastschrift', 'bereits_bezahlt')`),
    // Zahlungskonto nur im Entwurf (#1887): festgeschrieben gilt die Kopie im Verkäufer. So berührt ON DELETE SET NULL nie
    // eine gesperrte, versiegelte Zeile, und versiegelt ist hier immer NULL
    check("invoices_bankverbindung_entwurf", sql`${t.status} = 'draft' or ${t.bankverbindungId} is null`),
    check("invoices_factoring_ueberweisung", sql`${t.factoring} is null or (${t.kind} = 'rechnung' and ${t.paymentMethod} = 'ueberweisung')`),
    check(
      "invoices_paid_payment",
      sql`case when ${t.paymentMethod} = 'bereits_bezahlt'
        then ${t.kind} = 'rechnung' and ${t.paidOn} is not null and ${t.paidVia} is not null and length(btrim(${t.paidVia})) between 1 and 120
        else ${t.paidOn} is null and ${t.paidVia} is null end`,
    ),
    // Lastschrift nur mit Mandat, Überweisung ohne
    check("invoices_lastschrift_mandat", sql`(${t.paymentMethod} = 'lastschrift') = (${t.sepaMandateId} is not null)`),
    // Externe Referenz nur vollständig: Plattform und Bestellnummer zusammen
    check("invoices_external_ref_pair", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
    uniqueIndex("invoices_external_ref").on(t.externalSource, t.externalId),
    check("invoices_final_has_number", sql`${t.status} = 'draft' or (${t.number} is not null and ${t.lockedAt} is not null)`),
    check("invoices_variant_kind", sql`${t.variant} is null or ${t.kind} = 'rechnung'`),
    check("invoices_advance_type", sql`${t.advanceType} is null or (${t.variant} = 'abschlag' and ${t.advanceType} in ('anzahlung', 'teilleistung'))`),
    check("invoices_advance_accounting", sql`${t.advanceAccounting} is null or ${t.advanceAccounting} = 'deferred'`),
    check("invoices_reduction_rule", sql`${t.reductionRule} is null or (${t.reductionRule} = 'rueckgewaehr' and ${t.kind} <> 'rechnung')`),
    check(
      "invoices_exempt_rule",
      sql`${t.exemptRule} is null or (${t.exemptRule} = 'leistung' and ${t.kind} = 'rechnung' and ${t.taxTreatment} in ('steuerfrei', 'ausfuhr', 'steuerfrei_vorsteuer'))`,
    ),
    check(
      "invoices_replaces_invoice",
      sql`${t.replacesInvoiceId} is null or (${t.replacesInvoiceId} <> ${t.id} and ${t.kind} = 'rechnung' and ${t.correctsId} is null and
        (${t.variant} is null or (${t.variant} is not distinct from 'schluss' and ${t.advanceAccounting} is not distinct from 'deferred')))`,
    ),
    check("invoices_quote_kind", sql`${t.quoteId} is null or ${t.kind} = 'rechnung'`),
    check("invoices_plan_row", sql`${t.paymentPlanRow} is null or (${t.variant} = 'abschlag' and ${t.quoteId} is not null and ${t.paymentPlanRow} >= 0)`),
    check("invoices_discount", sql`${t.discountPercent} is null or ${t.discountAmount} is null`),
    check("invoices_discount_percent", sql`${t.discountPercent} is null or ${t.discountPercent} between 1 and 10000`),
    // Storno und Korrektur verweisen auf das Original. Ausnahme: eine Korrektur ohne Original in Haben, deren Rechnung in den
    // alten Büchern liegt: aus dem Altprogramm übernommene Gutschrift an einen Kunden (#472) oder Storno bzw. Korrektur aus
    // dem Fremdsystem zu einer Rechnung vor dem Start in Haben (#2911)
    check(
      "invoices_corrects_original",
      sql`${t.kind} = 'rechnung' or ${t.correctsId} is not null or (${t.kind} = 'korrektur' and (${t.lexofficeVoucherId} is not null or ${t.externalSource} is not null))`,
    ),
    // Gleiche laufende Nummer in zwei Kreisen erlaubt, im selben Kreis nicht; Entwürfe tragen noch keinen Kreis.
    // NULLS NOT DISTINCT am Index ergänzt die Migration von Hand — drizzle kennt es an Indexen nicht (#1426).
    uniqueIndex("invoices_number_counter").on(t.numberYear, t.numberContactId, t.numberCounter).where(sql`${t.numberYear} is not null`),
    uniqueIndex("invoices_recurring_date").on(t.recurringId, t.recurringDate),
    index("invoices_number_trgm_idx").using("gin", sql`haben_unaccent(${t.number}) gin_trgm_ops`),
    index("invoices_buyer_order_reference_trgm_idx").using("gin", sql`haben_unaccent(${t.buyerOrderReference}) gin_trgm_ops`),
    index("invoices_seller_order_reference_trgm_idx").using("gin", sql`haben_unaccent(${t.sellerOrderReference}) gin_trgm_ops`),
    index("invoices_buyer_name_trgm_idx").using("gin", sql`haben_unaccent(${t.buyer} ->> 'name') gin_trgm_ops`),
    // Einleitung, Hinweis und Lieferscheinnummer für die Suche (#2075), Ausdruck aus volltext.ts
    index("invoices_texte_trgm_idx").using("gin", sql`haben_unaccent(${freitexte(t.intro, t.note, t.despatchAdviceReference)}) gin_trgm_ops`),
    index("invoices_gross_search_idx").on(t.gross),
    // Datum in der Schnellsuche (#1051); ohne Index las jede Datumssuche alle Rechnungen
    index("invoices_issue_date_search_idx").on(t.issueDate),
    index("invoices_contactId_search_idx").on(t.contactId),
    index("invoices_corrects").on(t.correctsId),
    index("invoices_order_confirmation").on(t.orderConfirmationId),
    index("invoices_quote").on(t.quoteId),
    // höchstens ein festgeschriebenes Storno je Rechnung
    uniqueIndex("invoices_one_storno").on(t.correctsId).where(sql`${t.kind} = 'storno' and ${t.status} = 'final'`),
    uniqueIndex("invoices_one_final_replacement").on(t.replacesInvoiceId).where(sql`${t.status} = 'final'`),
    foreignKey({ name: "invoices_corrects_fk", columns: [t.correctsId], foreignColumns: [t.id] }),
    foreignKey({ name: "invoices_replaces_fk", columns: [t.replacesInvoiceId], foreignColumns: [t.id] }),
    // in 0011 und 0018 von Hand angelegt
    foreignKey({ name: "invoices_recurring_fk", columns: [t.recurringId], foreignColumns: [recurringInvoices.id] }),
    foreignKey({ name: "invoices_lexoffice_voucher_fk", columns: [t.lexofficeVoucherId], foreignColumns: [lexofficeVouchers.id] }),
  ],
);

export const invoiceLines = pgTable(
  "invoice_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    /** Bezeichnung der Position, eine Zeile (BT-153) */
    description: text("description").notNull(),
    /** Beschreibung unter der Bezeichnung, mehrzeilig (BT-154); leer = keine */
    detail: text("detail").notNull().default(""),
    /** Artikelnummer des Verkäufers (BT-155), beim Einfügen aus dem Artikel kopiert; leer = keine (#388) */
    itemNumber: text("item_number").notNull().default(""),
    quantity: integer("quantity").$type<Millis>().notNull(),
    unit: text("unit").notNull(),
    /** Wie eingegeben: netto oder brutto, je nach Preismodus der Rechnung */
    unitPrice: bigint("unit_price", { mode: "number" }).$type<Cents>().notNull(),
    taxRate: smallint("tax_rate").$type<BasisPoints>().notNull(),
    /** Zeilennetto; bei Bruttopreisen der Anteil an der Bemessungsgrundlage des Satzes */
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull(),
    /** Schlussrechnung: Abzug dieser Abschlagsrechnung; erzeugt Haben, nicht der Editor */
    deductionOf: uuid("deduction_of").references(() => invoices.id),
    /** Interne Kostenstellen der Erlösposition */
    kost1Id: uuid("kost1_id").references(() => costCenters.id),
    kost2Id: uuid("kost2_id").references(() => costCenters.id),
    /** Positionsrabatt wie eingegeben: Prozent oder fester Betrag im Preismodus; net ist nach Rabatt */
    discountPercent: integer("discount_percent").$type<BasisPoints>(),
    discountAmount: bigint("discount_amount", { mode: "number" }).$type<Cents>(),
    /** Arbeits-, Maschinen- und Fahrtkosten (§ 35a EStG, BMF vom 09.11.2016 Rz. 39); ihr Anteil steht unter den Summen (#712) */
    arbeitskosten: boolean("arbeitskosten").notNull().default(false),
    /** Überschrift über der Position (#2084); leer = keine */
    heading: text("heading").notNull().default(""),
    /** Zwischensumme nach der Position: Beträge seit der vorigen (#2084) */
    subtotalAfter: boolean("subtotal_after").notNull().default(false),
    /** Einzelpreis, Betrag und Rabatt bleiben auf dem Blatt leer; die E-Rechnung nennt die Position in einer Pauschale (#2084) */
    hidePrice: boolean("hide_price").notNull().default(false),
    /** Nummer der Position in der Auftragsbestätigung der Rechnung (#2828); ihre Menge zählt dort als berechnet. Leer = keine */
    confirmationPosition: smallint("confirmation_position"),
  },
  (t) => [
    index("invoice_lines_invoice").on(t.invoiceId),
    // Positionstext für die Suche (#2075), Ausdruck aus volltext.ts
    index("invoice_lines_text_trgm_idx").using("gin", sql`haben_unaccent(${positionsText(t)}) gin_trgm_ops`),
    check("invoice_lines_discount", sql`${t.discountPercent} is null or ${t.discountAmount} is null`),
    check("invoice_lines_discount_percent", sql`${t.discountPercent} is null or ${t.discountPercent} between 1 and 10000`),
  ],
);

/**
 * Netto und Umsatzsteuer je Steuersatz, einmal beim Speichern berechnet. Voranmeldung, Zahlungsbuchung,
 * Auswertungen, PDF und XML lesen nur diese Werte; mit der Rechnung festgeschrieben.
 */
export const invoiceTaxes = pgTable(
  "invoice_taxes",
  {
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    rate: smallint("rate").$type<BasisPoints>().notNull(),
    base: bigint("base", { mode: "number" }).$type<Cents>().notNull(),
    tax: bigint("tax", { mode: "number" }).$type<Cents>().notNull(),
    /** Nur bei Fremdwährung: Bemessungsgrundlage und Steuer in der Währung der Rechnung, wie auf PDF und XML */
    originalBase: bigint("original_base", { mode: "number" }).$type<Cents>(),
    originalTax: bigint("original_tax", { mode: "number" }).$type<Cents>(),
  },
  (t) => [primaryKey({ columns: [t.invoiceId, t.rate] })],
);

/**
 * Zusätzliche PDF-Anhänge einer Ausgangsrechnung (#272), etwa Stundenzettel oder Leistungsnachweise. Die Datei liegt
 * wie bei Belegen unter ihrem SHA-256 im Dokumentenspeicher; mit der Rechnung festgeschrieben und versiegelt. PDF und
 * XML der Rechnung bleiben davon unberührt.
 */
export const invoiceAttachments = pgTable(
  "invoice_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Dieselbe Datei hängt höchstens einmal an derselben Rechnung
    uniqueIndex("invoice_attachments_file").on(t.invoiceId, t.sha256),
    // Für die Frage, ob eine Datei im Speicher noch gebraucht wird
    index("invoice_attachments_sha256").on(t.sha256),
  ],
);

/**
 * Nachgereichte PDF-Anhänge an einer festgeschriebenen Rechnung (§ 147 Abs. 1 Nr. 3 AO). Nur anhängen, weder
 * änderbar noch löschbar; Rechnung und ihr Siegel bleiben unverändert.
 */
export const invoicePostAttachments = pgTable(
  "invoice_post_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "no action" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("invoice_post_attachments_file").on(t.invoiceId, t.sha256), index("invoice_post_attachments_sha256").on(t.sha256)],
);

/**
 * Letzte vergebene laufende Nummer je Nummernkreis: Jahr des Belegdatums (0 = durchlaufender Zähler) mal Kreis;
 * `contact_id` NULL ist der gemeinsame Kreis wie bisher, sonst der Kundenkreis eines Kontakts (#1426). Lückenlos,
 * weil nur beim Festschreiben gezogen; vorspringen lassen ihn die von Hand gesetzte nächste Nummer und eine Fremdrechnung im eigenen Format (#2569).
 */
export const invoiceNumberCounters = pgTable(
  "invoice_number_counters",
  {
    year: smallint("year").notNull(),
    last: integer("last").notNull(),
    /** Kreis des Zählers: NULL = gemeinsamer Kreis, sonst der Kontakt des Kundenkreises (#1426) */
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "restrict" }),
  },
  (t) => [unique().on(t.year, t.contactId).nullsNotDistinct()],
);

/**
 * Angebote: Entwurf frei änderbar, beim Festschreiben Nummer (eigener Kreis) und PDF, danach fest.
 * Nur Entscheidung (angenommen, abgelehnt) und die daraus erstellte Rechnung lassen sich noch setzen.
 */
export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    externalSource: text("external_source"),
    externalId: text("external_id"),
    status: invoiceStatusEnum("status").notNull().default("draft"),
    /** Nummer wie gedruckt; ab Revision 2 mit Zusatz, etwa „AN-2026-004 Rev. 2“ (quoteRevisionNumber) */
    number: text("number").unique(),
    /**
     * Fassung des Angebots (#1570): leer an der ersten, 2 an der ersten Revision, jede weitere eins mehr. Ohne Standardwert,
     * damit festgeschriebene Angebote nichts eingetragen bekommen. Eine Revision zieht keinen Zähler, ihre Zählerspalten
     * bleiben leer; sie trägt die Nummer der ersten Fassung mit Zusatz.
     */
    revision: smallint("revision"),
    /** Fassung, die diese Revision ersetzt; ersetzt ist jene, sobald diese festgeschrieben ist. Je Fassung höchstens eine */
    replacesQuoteId: uuid("replaces_quote_id")
      .unique()
      .references((): AnyPgColumn => quotes.id, { onDelete: "restrict" }),
    /** Kreis des Zählers: Jahr des Belegdatums, 0 = durchlaufender Zähler (counterCircle) */
    numberYear: smallint("number_year"),
    numberCounter: integer("number_counter"),
    /** Kontakt des Kundenkreises, in dem die Nummer vergeben wurde; NULL = gemeinsamer Kreis (#1426) */
    numberContactId: uuid("number_contact_id").references(() => contacts.id, { onDelete: "restrict" }),
    contactId: uuid("contact_id").references(() => contacts.id),
    contactVersion: integer("contact_version"),
    /** Gewählter Ansprechpartner des Kunden (#424); der festgeschriebene Stand steht im Käufer */
    contactPersonId: uuid("contact_person_id").references(() => contactPersons.id),
    /**
     * Zahlungskonto des Entwurfs (#1887); null = Standard aus den Firmendaten. Beim Festschreiben geleert: Dann gilt die
     * Kopie im Verkäufer (seller).
     */
    bankverbindungId: uuid("bankverbindung_id").references(() => bankverbindungen.id, { onDelete: "set null" }),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    validUntil: date("valid_until", { mode: "string" }).notNull(),
    serviceFrom: date("service_from", { mode: "string" }),
    serviceTo: date("service_to", { mode: "string" }),
    /** Einleitung über den Positionen (Kopftext) */
    intro: text("intro").notNull().default(""),
    note: text("note").notNull().default(""),
    /** Einleitung und Hinweis mit Platzhaltern wie bei Rechnungen (#1334); Kopie, Rechnung und Auftragsbestätigung nehmen sie */
    introVorlage: text("intro_vorlage").notNull().default(""),
    noteVorlage: text("note_vorlage").notNull().default(""),
    /** Positionen gegliedert nummeriert (#2259): 1, 2.1, 2.2 ab Überschriften; aus = durchgehend 1, 2, 3 */
    groupedNumbering: boolean("grouped_numbering").notNull().default(false),
    /**
     * Referenzen nach EN 16931 (#389), leer = keine: Bestellnummer des Kunden (BT-13), eigene Auftragsnummer (BT-14) und
     * Lieferschein (BT-16). Gehen in die Rechnung aus dem Angebot über.
     */
    buyerOrderReference: text("buyer_order_reference").notNull().default(""),
    sellerOrderReference: text("seller_order_reference").notNull().default(""),
    despatchAdviceReference: text("despatch_advice_reference").notNull().default(""),
    language: text("language", { enum: ["de", "en"] })
      .notNull()
      .default("de"),
    /**
     * Währung des Angebots (#2063): Beträge, Zahlungsplan und PDF in dieser Währung. Einen Kurs trägt das Angebot nicht,
     * es wird nicht gebucht; den Kurs bekommt die Rechnung aus dem Angebot nach dem Monat der Leistung.
     */
    currency: text("currency").notNull().default("EUR"),
    taxTreatment: text("tax_treatment", { enum: TAX_TREATMENT_KEYS }).notNull().default("regulaer"),
    exemptionReason: text("exemption_reason").notNull().default(""),
    /** Geht unverändert in Folgebelege über; null bedeutet ungeklärter Bestand. */
    taxDetails: jsonb("tax_details").$type<OutgoingTaxDetails>(),
    /** Preise netto oder brutto inkl. USt, wie bei der Rechnung */
    priceMode: text("price_mode", { enum: PRICE_MODES }).notNull().default("netto"),
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull().default(0),
    tax: bigint("tax", { mode: "number" }).$type<Cents>().notNull().default(0),
    gross: bigint("gross", { mode: "number" }).$type<Cents>().notNull().default(0),
    seller: jsonb("seller").$type<Seller>(),
    buyer: jsonb("buyer").$type<Buyer>(),
    /** Abweichende Lieferanschrift (#913); null = wie die Anschrift des Kunden. Geht in die Rechnung aus dem Angebot über */
    deliveryAddress: jsonb("delivery_address").$type<DeliveryAddress>(),
    pdf: bytea("pdf"),
    pdfSha256: text("pdf_sha256"),
    /** Antwort des Kunden */
    decision: text("decision", { enum: ["angenommen", "abgelehnt"] }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** Rechnung, die aus dem Angebot entstanden ist */
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    /** Gesamtrabatt wie bei der Rechnung: Prozent oder fester Betrag, höchstens eins */
    discountPercent: integer("discount_percent").$type<BasisPoints>(),
    discountAmount: bigint("discount_amount", { mode: "number" }).$type<Cents>(),
    /** Zahlungsplan: je Zeile Prozent, fester Betrag (im Preismodus) oder Rest, mit Fälligkeit als Text; leer = keiner */
    paymentPlan: jsonb("payment_plan").$type<PaymentPlanRow[]>().notNull().default([]),
    /** Zahlungsplan auch in der Auftragsbestätigung */
    paymentPlanInConfirmation: boolean("payment_plan_in_confirmation").notNull().default(false),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("quotes_final_has_number", sql`${t.status} = 'draft' or (${t.number} is not null and ${t.lockedAt} is not null)`),
    // Zahlungskonto nur im Entwurf (#1887), wie bei Rechnungen
    check("quotes_bankverbindung_entwurf", sql`${t.status} = 'draft' or ${t.bankverbindungId} is null`),
    check("quotes_external_ref_pair", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
    uniqueIndex("quotes_external_ref").on(t.externalSource, t.externalId),
    check("quotes_decision_final", sql`${t.decision} is null or ${t.status} = 'final'`),
    check("quotes_discount", sql`${t.discountPercent} is null or ${t.discountAmount} is null`),
    check("quotes_discount_percent", sql`${t.discountPercent} is null or ${t.discountPercent} between 1 and 10000`),
    check("quotes_revision", sql`(${t.revision} is null) = (${t.replacesQuoteId} is null) and coalesce(${t.revision} >= 2, true)`),
    index("quotes_number_trgm_idx").using("gin", sql`haben_unaccent(${t.number}) gin_trgm_ops`),
    index("quotes_buyer_name_trgm_idx").using("gin", sql`haben_unaccent(${t.buyer} ->> 'name') gin_trgm_ops`),
    index("quotes_texte_trgm_idx").using("gin", sql`haben_unaccent(${freitexte(t.intro, t.note)}) gin_trgm_ops`),
    index("quotes_gross_search_idx").on(t.gross),
    index("quotes_contactId_search_idx").on(t.contactId),
    // Kreise wie bei `invoices_number_counter` (#1426)
    uniqueIndex("quotes_number_counter").on(t.numberYear, t.numberContactId, t.numberCounter).where(sql`${t.numberYear} is not null`),
  ],
);

/**
 * Festgeschriebene Auftragsbestätigung (#1572): eigene Nummer im Nummernkreis (#3610), das PDF und der Stand der Daten, aus dem es
 * erzeugt wurde. Nur anhängbar; externe Referenz für Wiederholungen aus der REST-API.
 */
export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull().unique(),
    numberYear: smallint("number_year").notNull(),
    numberCounter: integer("number_counter").notNull(),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    contactId: uuid("contact_id").references(() => contacts.id),
    quoteId: uuid("quote_id").references(() => quotes.id),
    externalSource: text("external_source"),
    externalId: text("external_id"),
    document: jsonb("document").$type<NumberedConfirmationDocument>().notNull(),
    /** Nur bei Zeilen aus der Zeit vor #2835; seither liegt das PDF im Dokumentenspeicher unter `pdfSha256` */
    pdf: bytea("pdf"),
    pdfSha256: text("pdf_sha256"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("order_confirmations_number_counter").on(t.numberYear, t.numberCounter),
    uniqueIndex("order_confirmations_external_ref").on(t.externalSource, t.externalId),
    check("order_confirmations_external_ref_pair", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
    check("order_confirmations_has_pdf", sql`${t.pdf} is not null or ${t.pdfSha256} is not null`),
    // Kalenderjahr: Nummernkreis des Belegs (SQL), 0 = durchlaufender Zähler (#3610)
    check("order_confirmations_number_circle", sql`(${t.numberYear} = 0 or ${t.numberYear} = extract(year from ${t.issueDate})) and ${t.numberCounter} > 0`),
  ],
);

/**
 * Position eines Lieferscheinentwurfs. Zur Auftragsbestätigung: Menge einer ihrer Positionen, `position` wie in ihrem
 * gespeicherten Dokument (#2479). Ohne Bestätigung (#390): die Position selbst, `position` laufend ab 1.
 */
export interface DeliveryNoteLineRef {
  position: number;
  quantity: Millis;
  /** Mit Bestätigung: Text, der an ihren Positionstext angehängt wird, etwa Seriennummern (#2433). Ohne: die Beschreibung */
  detail?: string;
  /** Nur ohne Bestätigung (#390): Bezeichnung, Einheit und Artikelnummer der Position */
  description?: string;
  unit?: string;
  itemNumber?: string;
  /** Nur aus der Rechnung (#390): Gliederung wie auf ihr (#2084, #2259) */
  heading?: string;
  subtotalAfter?: boolean;
}

/**
 * Inhalt des festgeschriebenen Lieferscheins wie gesetzt, ohne Briefpapier. `position` jeder Zeile ist die Position der
 * Auftragsbestätigung; über (Bestätigung, Position) zählt die Lieferung.
 */
export type StoredDeliveryNote = Omit<DeliveryNoteDocument, keyof Letterhead | "lines"> & {
  number: string;
  /** addedDetail: angehängter Text (REST-API, #2433), steht auch schon in `detail` */
  lines: (DeliveryNoteDocument["lines"][number] & { addedDetail?: string })[];
};

/**
 * Lieferschein im Entwurf zu einer festgeschriebenen Auftragsbestätigung (#2479) oder frei ohne sie (#390), bis zum Festschreiben änderbar. Beim
 * Festschreiben entsteht unter derselben id die Zeile in `delivery_notes`, der Entwurf fällt weg. `replacesId` macht ihn
 * zur Korrektur eines festgeschriebenen Lieferscheins (#2711): Er übernimmt dessen Mengen und ersetzt ihn beim Festschreiben.
 */
export const deliveryNoteDrafts = pgTable(
  "delivery_note_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** null = freier Lieferschein ohne Auftragsbestätigung (#390), etwa für ein Leihgerät */
    orderConfirmationId: uuid("order_confirmation_id").references(() => orderConfirmations.id),
    /** Nur ohne Bestätigung (#390): Kunde aus den Kontakten oder `recipient`, frei eingetippt; beide null bis zur Wahl */
    contactId: uuid("contact_id").references(() => contacts.id),
    recipient: jsonb("recipient").$type<DeliveryAddress>(),
    /** Nur ohne Bestätigung (#390): die festgeschriebene Rechnung, aus der der Entwurf kommt; das PDF nennt sie als Bezug */
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    replacesId: uuid("replaces_id").references((): AnyPgColumn => deliveryNotes.id),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    deliveryDate: date("delivery_date", { mode: "string" }).notNull(),
    note: text("note").notNull().default(""),
    lines: jsonb("lines").$type<DeliveryNoteLineRef[]>().notNull(),
    /** Lieferanschrift dieses Lieferscheins (#2433), beim Anlegen die der Bestätigung; null = die des Kunden */
    deliveryAddress: jsonb("delivery_address").$type<DeliveryAddress>(),
    /** Vorgang im Quellsystem der REST-API (#2433), nur zusammen; geht beim Festschreiben an `delivery_notes` über */
    externalSource: text("external_source"),
    externalId: text("external_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("delivery_note_drafts_order_confirmation").on(t.orderConfirmationId),
    // Kontakt oder eingetippter Empfänger nur ohne Auftragsbestätigung (#390), und höchstens eins von beiden
    check("delivery_note_drafts_free_recipient", sql`${t.orderConfirmationId} is null or (${t.contactId} is null and ${t.recipient} is null)`),
    check("delivery_note_drafts_one_recipient", sql`${t.contactId} is null or ${t.recipient} is null`),
    check("delivery_note_drafts_one_reference", sql`${t.orderConfirmationId} is null or ${t.invoiceId} is null`),
    index("delivery_note_drafts_invoice").on(t.invoiceId),
    index("delivery_note_drafts_replaces").on(t.replacesId),
    uniqueIndex("delivery_note_drafts_external_ref").on(t.externalSource, t.externalId),
    check("delivery_note_drafts_external_ref_pair", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
  ],
);

/**
 * Festgeschriebene Lieferscheine (#2479), nur anhängbar wie `order_confirmations`: Nummer und PDF entstehen gemeinsam,
 * der Inhalt steht in `document`. Als geliefert zählen nur diese Zeilen (#1572). `replacesId` verweist bei einer
 * Korrektur auf den ersetzten Lieferschein (#2711); er zählt dann nicht mehr als geliefert.
 */
export const deliveryNotes = pgTable(
  "delivery_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull().unique(),
    numberYear: smallint("number_year").notNull(),
    numberCounter: integer("number_counter").notNull(),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    contactId: uuid("contact_id").references(() => contacts.id),
    /** null = freier Lieferschein ohne Auftragsbestätigung (#390) */
    orderConfirmationId: uuid("order_confirmation_id").references(() => orderConfirmations.id),
    /** Lieferschein aus der Rechnung (#390), ohne Bestätigung */
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    replacesId: uuid("replaces_id"),
    document: jsonb("document").$type<StoredDeliveryNote>().notNull(),
    /** Nur bei Zeilen aus der Zeit vor #2835; seither liegt das PDF im Dokumentenspeicher unter `pdfSha256` */
    pdf: bytea("pdf"),
    pdfSha256: text("pdf_sha256"),
    /** Vorgang im Quellsystem der REST-API (#2433), vom Entwurf übernommen */
    externalSource: text("external_source"),
    externalId: text("external_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("delivery_notes_number_counter").on(t.numberYear, t.numberCounter),
    uniqueIndex("delivery_notes_external_ref").on(t.externalSource, t.externalId),
    check("delivery_notes_external_ref_pair", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
    index("delivery_notes_order_confirmation").on(t.orderConfirmationId),
    index("delivery_notes_invoice").on(t.invoiceId),
    check("delivery_notes_one_reference", sql`${t.orderConfirmationId} is null or ${t.invoiceId} is null`),
    // Je Lieferschein höchstens eine Korrektur; mehrere NULL sind erlaubt
    uniqueIndex("delivery_notes_replaces").on(t.replacesId),
    foreignKey({ name: "delivery_notes_replaces_fk", columns: [t.replacesId], foreignColumns: [t.id] }),
    check("delivery_notes_replaces_self", sql`${t.replacesId} is null or ${t.replacesId} <> ${t.id}`),
    // Schnellsuche (#2479): Nummer und Kunde als Teilstring
    index("delivery_notes_number_trgm_idx").using("gin", sql`haben_unaccent(${t.number}) gin_trgm_ops`),
    index("delivery_notes_customer_trgm_idx").using("gin", sql`haben_unaccent(${t.document} #>> '{buyer,name}') gin_trgm_ops`),
    check("delivery_notes_has_pdf", sql`${t.pdf} is not null or ${t.pdfSha256} is not null`),
    // Kalenderjahr: Nummernkreis des Belegs (SQL), 0 = durchlaufender Zähler (#3610)
    check("delivery_notes_number_circle", sql`(${t.numberYear} = 0 or ${t.numberYear} = extract(year from ${t.issueDate})) and ${t.numberCounter} > 0`),
  ],
);

/**
 * Storno eines festgeschriebenen Lieferscheins (#2711): eigene Zeile, damit `delivery_notes` nur anhängbar bleibt. Der
 * Lieferschein samt PDF bleibt erhalten und zählt nicht mehr als geliefert; den Zeitpunkt nennt `created_at`.
 */
export const deliveryNoteCancellations = pgTable(
  "delivery_note_cancellations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deliveryNoteId: uuid("delivery_note_id")
      .notNull()
      .unique()
      .references(() => deliveryNotes.id),
    /** Tag des Stornos */
    date: date("date", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("delivery_note_cancellations_date").on(t.date)],
);

export const quoteLines = pgTable(
  "quote_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    /** Bezeichnung der Position, eine Zeile */
    description: text("description").notNull(),
    /** Beschreibung unter der Bezeichnung, mehrzeilig; leer = keine */
    detail: text("detail").notNull().default(""),
    /** Artikelnummer des Verkäufers wie bei der Rechnung; geht in die Rechnung aus dem Angebot über */
    itemNumber: text("item_number").notNull().default(""),
    quantity: integer("quantity").$type<Millis>().notNull(),
    unit: text("unit").notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).$type<Cents>().notNull(),
    taxRate: smallint("tax_rate").$type<BasisPoints>().notNull(),
    /** Zeilennetto nach Positionsrabatt */
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull(),
    /** Positionsrabatt wie bei der Rechnung */
    discountPercent: integer("discount_percent").$type<BasisPoints>(),
    discountAmount: bigint("discount_amount", { mode: "number" }).$type<Cents>(),
    /** Optionale Position oder Alternative zur Hauptposition davor; beide zählen nicht zur Angebotssumme. null = normal */
    kind: text("kind", { enum: QUOTE_LINE_KINDS }),
    /** Arbeits-, Maschinen- und Fahrtkosten wie bei der Rechnung; geht in die Rechnung aus dem Angebot über (#712) */
    arbeitskosten: boolean("arbeitskosten").notNull().default(false),
    /** Überschrift über der Position (#2084); leer = keine */
    heading: text("heading").notNull().default(""),
    /** Zwischensumme nach der Position: Beträge seit der vorigen (#2084) */
    subtotalAfter: boolean("subtotal_after").notNull().default(false),
    /** Einzelpreis, Betrag und Rabatt bleiben auf dem Blatt leer; die E-Rechnung nennt die Position in einer Pauschale (#2084) */
    hidePrice: boolean("hide_price").notNull().default(false),
  },
  (t) => [
    index("quote_lines_quote").on(t.quoteId),
    index("quote_lines_text_trgm_idx").using("gin", sql`haben_unaccent(${positionsText(t)}) gin_trgm_ops`),
    check("quote_lines_discount", sql`${t.discountPercent} is null or ${t.discountAmount} is null`),
    check("quote_lines_discount_percent", sql`${t.discountPercent} is null or ${t.discountPercent} between 1 and 10000`),
    check("quote_lines_kind", sql`${t.kind} is null or ${t.kind} in ('optional', 'alternative')`),
  ],
);

/**
 * Auswahl des Kunden bei optionalen und alternativen Positionen eines festgeschriebenen Angebots: je gewählter Position
 * eine Zeile. Rechnung, Abschläge und Auftragsbestätigung übernehmen danach nur die gewählten (Lexware: „Weiterführen“).
 * Änderbar, bis eine Rechnung zum Angebot festgeschrieben ist (Trigger in drizzle/).
 */
export const quoteChoices = pgTable(
  "quote_choices",
  {
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.quoteId, t.position] })],
);

/**
 * Zusätzliche PDF-Anhänge eines Angebots (#415), etwa AGB, Widerrufsbelehrung oder eine Leistungsbeschreibung. Wie
 * invoice_attachments: die Datei liegt unter ihrem SHA-256 im Dokumentenspeicher; mit dem Angebot festgeschrieben
 * (Trigger in drizzle/). Angebote haben kein Siegel, die Anhänge also auch nicht.
 */
export const quoteAttachments = pgTable(
  "quote_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Dieselbe Datei hängt höchstens einmal am selben Angebot
    uniqueIndex("quote_attachments_file").on(t.quoteId, t.sha256),
    // Für die Frage, ob eine Datei im Speicher noch gebraucht wird
    index("quote_attachments_sha256").on(t.sha256),
  ],
);

/**
 * Standardanhänge für Angebote (#415), etwa AGB oder Widerrufsbelehrung, einmal in den Einstellungen hinterlegt. Jedes
 * neue Angebot bekommt sie als eigene Zeilen in quote_attachments; so ist sie beim Senden vorausgewählt und bleibt mit
 * dem Angebot festgeschrieben, auch wenn sich die Einstellung später ändert. Die Datei liegt unter ihrem SHA-256.
 */
export const quoteDefaultAttachments = pgTable(
  "quote_default_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Dieselbe Datei höchstens einmal; der Index dient auch der Frage, ob eine Datei im Speicher noch gebraucht wird
  (t) => [uniqueIndex("quote_default_attachments_file").on(t.sha256)],
);

/** Firmenlogo für Rechnungen, Angebote und Mahnungen; höchstens eine Zeile */
export const companyLogo = pgTable(
  "company_logo",
  {
    id: smallint("id").primaryKey().default(1),
    /** PNG oder JPEG; bleibt wie alle Binärdaten aus dem Änderungsprotokoll */
    logo: bytea("logo").notNull(),
    format: text("format", { enum: ["png", "jpg"] }).notNull(),
    sha256: text("sha256").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("company_logo_single", sql`${t.id} = 1`)],
);

/**
 * Eigene Schriften für eigene Layouts (#1376), OTF oder TTF je Schnitt. Die Vorlage nennt sie über family; die Datei steht
 * wie Logo und Briefpapier nicht im Änderungsprotokoll, nur dass und wann sie kam oder ging.
 */
export const customFonts = pgTable(
  "custom_fonts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Familie und Schnitt aus der Tabelle „name“ der Datei, zur Anzeige */
    family: text("family").notNull(),
    style: text("style").notNull(),
    filename: text("filename").notNull(),
    font: bytea("font").notNull(),
    sha256: text("sha256").notNull(),
    /** fsType der Datei schränkt das Einbetten ein (nur Bitmap, nur ganz); hochgeladen wurde sie mit Bestätigung der Lizenz */
    embeddingRestricted: boolean("embedding_restricted").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("custom_fonts_sha256").on(t.sha256)],
);

/** Briefpapier hinter Rechnungen, Angeboten und Mahnungen; höchstens eine Zeile */
export const letterheadBackground = pgTable(
  "letterhead_background",
  {
    id: smallint("id").primaryKey().default(1),
    /** PNG, JPEG oder geprüftes PDF; bleibt wie alle Binärdaten aus dem Änderungsprotokoll */
    background: bytea("background").notNull(),
    format: text("format", { enum: ["png", "jpg", "pdf"] }).notNull(),
    sha256: text("sha256").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("letterhead_background_single", sql`${t.id} = 1`)],
);

/** Gestaltung der Belege (#113): heute genau ein Standardprofil, die Markenprofile aus #245 werden weitere Zeilen */
export const letterheadProfiles = pgTable(
  "letterhead_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    settings: jsonb("settings").$type<LetterheadDesign>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("letterhead_profiles_default").on(t.isDefault).where(sql`${t.isDefault}`),
    // Die Typst-Vorlagen lesen die Farbe mit rgb(); anderes als #RRGGBB bräche jedes PDF
    check("letterhead_profiles_accent", sql`${t.settings} ->> 'accent' ~ '^#[0-9A-Fa-f]{6}$'`),
  ],
);

/**
 * Eigene Belegvorlagen (#113): Typst-Quelltext mit Namen, für Belege oder Mahnungen. Der Text steht wie alles andere im
 * Änderungsprotokoll. Pakete, die eine Vorlage braucht, sind nur mit Freigabe nutzbar; die Freigabe gilt für genau
 * diesen Quelltext (approved_sha256), eine geänderte Vorlage fragt neu.
 */
export const belegLayouts = pgTable(
  "beleg_layouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    art: text("art", { enum: ["beleg", "mahnung"] }).notNull(),
    source: text("source").notNull(),
    sha256: text("sha256").notNull(),
    /** Version des Feldvertrags, für die das Layout geschrieben ist (LAYOUT_SCHEMA_VERSION) */
    schemaVersion: smallint("schema_version").notNull(),
    /** Pakete, die der Quelltext importiert, z. B. { name: "@preview/cetz", version: "0.3.4" } */
    packages: jsonb("packages").$type<{ name: string; version: string }[]>().notNull().default([]),
    /** SHA-256 des Quelltexts, für den die Pakete freigegeben sind; null = nicht freigegeben */
    approvedSha256: text("approved_sha256"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("beleg_layouts_name").on(t.name), check("beleg_layouts_name_laenge", sql`char_length(${t.name}) between 1 and 60`)],
);

/**
 * Eigene Mengeneinheiten (#748) neben den festen (UNITS): Bezeichnung auf dem Beleg und Code nach UN/ECE Rec. 20/21 für die
 * E-Rechnung (BT-130). Nie gelöscht oder umbenannt, nur archiviert: Entwürfe, Artikel und Vorlagen verweisen über die
 * Bezeichnung darauf, festgeschriebene Rechnungen haben ihr XML schon.
 */
export const units = pgTable(
  "units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    label: text("label").notNull(),
    code: text("code").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Groß- und Kleinschreibung zählen nicht: „M²“ und „m²“ wären auf dem Beleg nicht zu unterscheiden
  (t) => [uniqueIndex("units_label").on(sql`lower(${t.label})`)],
);

/** Artikel und Leistungen zum Einfügen in Rechnungen und Angebote; Preise in Cent, wie eingegeben */
export const articles = pgTable(
  "articles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Eigene Artikelnummer, optional */
    number: text("number").notNull().default(""),
    /** Bezeichnung der Position auf Rechnung und Angebot, eine Zeile */
    description: text("description").notNull(),
    /** Beschreibung unter der Bezeichnung, mehrzeilig; leer = keine */
    detail: text("detail").notNull().default(""),
    /** Bezeichnung und Beschreibung für Belege auf Englisch (#2150); leer = die deutsche */
    descriptionEn: text("description_en").notNull().default(""),
    detailEn: text("detail_en").notNull().default(""),
    unit: text("unit").notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).$type<Cents>().notNull(),
    taxRate: smallint("tax_rate").$type<BasisPoints>().notNull(),
    /** Preis enthält die Umsatzsteuer; passt das nicht zur Rechnung, wird beim Einfügen umgerechnet */
    priceIncludesTax: boolean("price_includes_tax").notNull().default(false),
    /** Vorgabe für die Position: Arbeits-, Maschinen- und Fahrtkosten nach § 35a EStG (#712) */
    arbeitskosten: boolean("arbeitskosten").notNull().default(false),
    /** Interne Notiz, erscheint nicht auf Belegen */
    note: text("note").notNull().default(""),
    /** Herkunft aus dem sevDesk-Abruf (GET /Part); ein neuer Abruf legt den Artikel nicht noch einmal an */
    sevdeskId: text("sevdesk_id").unique(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("articles_number_trgm_idx").using("gin", sql`haben_unaccent(${t.number}) gin_trgm_ops`),
    index("articles_description_trgm_idx").using("gin", sql`haben_unaccent(${t.description}) gin_trgm_ops`),
  ],
);

/** Rabatt je Kunde und Artikel. Ein fester Betrag gilt je Einheit in der Preisart des Artikels. */
export const articleDiscounts = pgTable(
  "article_discounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    articleId: uuid("article_id")
      .notNull()
      .references(() => articles.id),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    discountPercent: integer("discount_percent").$type<BasisPoints>(),
    discountAmount: bigint("discount_amount", { mode: "number" }).$type<Cents>(),
  },
  (t) => [
    unique("article_discounts_pair").on(t.articleId, t.contactId),
    index("article_discounts_contact_idx").on(t.contactId),
    check("article_discounts_one", sql`num_nonnulls(${t.discountPercent}, ${t.discountAmount}) = 1`),
    check("article_discounts_percent", sql`${t.discountPercent} between 1 and 10000`),
    check("article_discounts_amount", sql`${t.discountAmount} > 0`),
  ],
);

export const textBlockKinds = ["kopf", "fuss"] as const;
export type TextBlockKind = (typeof textBlockKinds)[number];
/** Belegarten, für die ein Textbaustein Standard sein kann (#1494), die Mahnung je Stufe (#1678, mahnstufeStandard) */
export const textBlockStandards = ["rechnung", "angebot", "auftragsbestaetigung", "lieferschein", "mahnstufe_1", "mahnstufe_2", "mahnstufe_3"] as const;
export type TextBlockStandard = (typeof textBlockStandards)[number];

/**
 * Textbausteine zum Einfügen in Rechnungen, Angebote und wiederkehrende Rechnungen: Kopftext (Einleitung über den
 * Positionen) oder Fußtext (Hinweis unter den Summen). Eingefügt wird eine Kopie; eine festgeschriebene Rechnung
 * behält ihren Text, auch wenn sich der Baustein später ändert.
 */
export const textBlocks = pgTable(
  "text_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Bezeichnung in der Auswahl, erscheint nicht auf Belegen */
    name: text("name").notNull(),
    kind: text("kind", { enum: textBlockKinds }).notNull(),
    text: text("text").notNull(),
    /** Optional einem Kunden zugeordnet: steht bei dessen Belegen oben in der Auswahl */
    contactId: uuid("contact_id").references(() => contacts.id),
    /**
     * Standard für diese Belegart (#1494), bei der Mahnung für eine Stufe (#1678): füllt neue Belege vor, Kopftext die
     * Einleitung, Fußtext den Hinweis bzw. Schlusstext. Höchstens ein aktiver Baustein je Belegart und Art; null = kein Standard
     */
    standardFuer: text("standard_fuer", { enum: textBlockStandards }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("text_blocks_contact").on(t.contactId),
    check("text_blocks_kind", sql`${t.kind} in ('kopf', 'fuss')`),
    check(
      "text_blocks_standard_fuer",
      sql`${t.standardFuer} is null or ${t.standardFuer} in ('rechnung', 'angebot', 'auftragsbestaetigung', 'lieferschein', 'mahnstufe_1', 'mahnstufe_2', 'mahnstufe_3')`,
    ),
    // Der Lieferschein hat nur einen Hinweis; ein Standard gilt für alle Kunden
    check(
      "text_blocks_standard_passt",
      sql`${t.standardFuer} is null or (${t.contactId} is null and not (${t.standardFuer} = 'lieferschein' and ${t.kind} = 'kopf'))`,
    ),
    uniqueIndex("text_blocks_standard").on(t.standardFuer, t.kind).where(sql`${t.standardFuer} is not null and ${t.archivedAt} is null`),
    index("text_blocks_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`),
    index("text_blocks_text_trgm_idx").using("gin", sql`haben_unaccent(${t.text}) gin_trgm_ops`),
  ],
);

/** Letzte Angebotsnummer je Nummernkreis (Kreise wie bei `invoiceNumberCounters`) */
export const quoteNumberCounters = pgTable(
  "quote_number_counters",
  {
    year: smallint("year").notNull(),
    last: integer("last").notNull(),
    /** Kreis des Zählers: NULL = gemeinsamer Kreis, sonst der Kontakt des Kundenkreises (#1426) */
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "restrict" }),
  },
  (t) => [unique().on(t.year, t.contactId).nullsNotDistinct()],
);

/**
 * Letzte Nummer je Nummernkreis der Auftragsbestätigungen und Lieferscheine (#3610), Kreise wie bei
 * `invoiceNumberCounters`. Einen Zähler je Kunde gibt es hier nicht, `contact_id` ist immer NULL; die Spalte bleibt,
 * damit number-counter.ts alle Arten gleich behandelt.
 */
export const orderConfirmationNumberCounters = pgTable(
  "order_confirmation_number_counters",
  {
    year: smallint("year").notNull(),
    last: integer("last").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "restrict" }),
  },
  (t) => [unique().on(t.year, t.contactId).nullsNotDistinct(), check("order_confirmation_number_counters_shared", sql`${t.contactId} is null`)],
);

export const deliveryNoteNumberCounters = pgTable(
  "delivery_note_number_counters",
  {
    year: smallint("year").notNull(),
    last: integer("last").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "restrict" }),
  },
  (t) => [unique().on(t.year, t.contactId).nullsNotDistinct(), check("delivery_note_number_counters_shared", sql`${t.contactId} is null`)],
);

/** Gesellschafter einer GbR (#639); die Beteiligtennummer (wie in der Feststellungserklärung) ist der Schlüssel und bleibt über die Jahre gleich */
export const gbrPartners = pgTable(
  "gbr_partners",
  {
    id: integer("id").primaryKey(),
    name: text("name").notNull(),
  },
  (t) => [check("gbr_partners_number", sql`${t.id} between 1 and 9999`), check("gbr_partners_name", sql`char_length(trim(${t.name})) between 1 and 200`)],
);

/** Vertraglicher Schlüssel für Gewinn und Verlust eines Jahres (§ 709 Abs. 3 BGB), als Verhältnis ganzer Zahlen */
export const gbrShares = pgTable(
  "gbr_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    partnerNumber: integer("partner_number")
      .notNull()
      .references(() => gbrPartners.id),
    weight: integer("weight").notNull(),
  },
  (t) => [
    uniqueIndex("gbr_shares_year_partner").on(t.year, t.partnerNumber),
    check("gbr_shares_year", sql`${t.year} between 2000 and 2100`),
    check("gbr_shares_weight", sql`${t.weight} between 0 and 1000000`),
  ],
);

/**
 * Stand des Kapitalkontos eines Gesellschafters am 1. Januar (#2540), etwa beim Umstieg auf Haben. Spätere Jahre rechnen von
 * hier weiter: Anfangsstand + Gewinnanteil + Einlagen − Entnahmen. Negativ, wenn mehr entnommen als eingelegt und verdient ist.
 */
export const gbrCapitalOpenings = pgTable(
  "gbr_capital_openings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    partnerNumber: integer("partner_number")
      .notNull()
      .references(() => gbrPartners.id),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
  },
  (t) => [
    uniqueIndex("gbr_capital_openings_year_partner").on(t.year, t.partnerNumber),
    check("gbr_capital_openings_year", sql`${t.year} between 2000 and 2100`),
    check("gbr_capital_openings_amount", sql`${t.amount} between -100000000000 and 100000000000`),
  ],
);

/**
 * GbR: Sondervergütungen (§ 15 Abs. 1 Satz 1 Nr. 2 EStG), Sonderbetriebseinnahmen und -ausgaben (Anleitung zur Anlage EÜR,
 * Anlage SE) eines Gesellschafters (#2541).
 * Kein Geschäftsvorfall der Gesellschaft, deshalb nicht im Journal. Haben legt Posten an und löscht sie; berichtigt wird durch
 * Löschen und neu Erfassen, das Änderungsprotokoll behält beides.
 */
export const gbrSpecialItems = pgTable(
  "gbr_special_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerNumber: integer("partner_number")
      .notNull()
      .references(() => gbrPartners.id),
    date: date("date").notNull(),
    kind: text("kind", { enum: ["einnahme", "ausgabe", "verguetung"] }).notNull(),
    /** Unterart (VERGUETUNG_UNTERARTEN in @haben/core): Pflicht bei einer Sondervergütung, Zinsen bei einer Ausgabe */
    subkind: text("subkind", { enum: ["zinsen", "taetigkeit", "darlehen", "unbeweglich", "beweglich", "rechte"] }),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    text: text("text").notNull(),
    /** Verweis auf einen Beleg der GbR, etwa die Mietrechnung des Gesellschafters; ein gelöschter Entwurf lässt ihn leer */
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("gbr_special_items_date").on(t.date),
    check("gbr_special_items_kind", sql`${t.kind} in ('einnahme', 'ausgabe', 'verguetung')`),
    check(
      "gbr_special_items_subkind",
      sql`(${t.kind} = 'verguetung' and ${t.subkind} is not null and ${t.subkind} in ('taetigkeit', 'darlehen', 'unbeweglich', 'beweglich', 'rechte')) or (${t.kind} = 'ausgabe' and (${t.subkind} is null or ${t.subkind} = 'zinsen')) or (${t.kind} = 'einnahme' and ${t.subkind} is null)`,
    ),
    check("gbr_special_items_amount", sql`${t.amount} between 1 and 100000000000`),
    check("gbr_special_items_text", sql`char_length(trim(${t.text})) between 1 and 200`),
  ],
);

/** Buchungen. Festgeschrieben ab Entstehung; Korrektur nur per Gegenbuchung. */
export const journalEntries = pgTable(
  "journal_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    date: date("date", { mode: "string" }).notNull(),
    description: text("description").notNull(),
    sourceType: text("source_type", {
      enum: [
        "invoice",
        "document",
        "allocation",
        "asset",
        "pauschale",
        "pauschaleArbeitszimmer",
        "kasse",
        "ausbuchung",
        "manuell",
        "eroeffnung",
        "ausschuettung",
        "lohn",
        "import",
        // Verrechnung zweier Belege (#274): bisher ohne Buchung; seit #786 trägt sie die Umbuchung der Vorsteuer aus dem
        // Zwischenkonto, mit #785 kommen die zwei Buchungen je Belegseite dazu
        "verrechnung",
        // Freigabe der Vorsteuer im Monat der Ausführung (#693): eigene Buchung neben der des Belegs, Quelle ist der Beleg
        "freigabe",
        // Zahlung eines bar oder privat bezahlten Belegs, der zum Tag der Steuerentstehung gegen Verbindlichkeiten gebucht
        // ist (#2147): Verbindlichkeiten an Kasse bzw. Privateinlage zum Belegdatum, Quelle ist der Beleg
        "belegzahlung",
        // Privatnutzung eines gemieteten oder geleasten Fahrzeugs (#3085); zählt überall wie die Privatnutzung einer Anlage
        "fahrzeug",
      ],
    }).notNull(),
    sourceId: uuid("source_id").notNull(),
    kontenrahmen: kontenrahmenEnum("kontenrahmen").notNull(),
    reversesId: uuid("reverses_id"),
    /** GbR: Gesellschafter einer Einlage oder Entnahme (#639); eine Gegenbuchung übernimmt ihn von der Ursprungsbuchung */
    gbrPartnerNumber: integer("gbr_partner_number").references(() => gbrPartners.id),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("journal_entries_date").on(t.date),
    index("journal_entries_source").on(t.sourceType, t.sourceId),
    foreignKey({ name: "journal_entries_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
    index("journal_entries_description_trgm_idx").using("gin", sql`haben_unaccent(${t.description}) gin_trgm_ops`),
    // Buchungstext in der Vergleichsform (#3447), Ausdruck aus volltext.ts
    index("journal_entries_description_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.description)} gin_trgm_ops`),
    // Ob eine Buchung storniert ist, fragt die Schnellsuche je Treffer (#617)
    index("journal_entries_reverses_idx").on(t.reversesId).where(sql`${t.reversesId} is not null`),
  ],
);

/**
 * Nachträgliche Zuordnung einer Einlage oder Entnahme der GbR zu einem Gesellschafter (#2540), für Buchungen ohne
 * Gesellschafter (Import, Dauerbeleg, Altbestand). Das festgeschriebene Journal bleibt unverändert; es gilt die Zeile mit
 * der höchsten Version. Nur anhängen: jede Zuordnung ist eine neue Zeile mit wer, wann, vorher und nachher.
 */
export const gbrAssignments = pgTable(
  "gbr_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    journalEntryId: uuid("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id),
    version: smallint("version").notNull(),
    partnerNumber: integer("partner_number")
      .notNull()
      .references(() => gbrPartners.id),
    previousPartnerNumber: integer("previous_partner_number").references(() => gbrPartners.id),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("gbr_assignments_entry_version").on(t.journalEntryId, t.version),
    check("gbr_assignments_version", sql`${t.version} >= 1`),
    check("gbr_assignments_changed", sql`${t.previousPartnerNumber} is distinct from ${t.partnerNumber}`),
  ],
);

/**
 * Abgeschlossene Geschäftsjahre (GmbH, UG). Nur anhängen. Ein Trigger sperrt weitere Buchungen im Jahr (0098).
 * Der Abschluss hält Anzahl und Prüfwert der Buchungen fest. Seit 0501 geht der Prüfwert über ihre Siegeldokumente.
 */
export const yearClosings = pgTable("year_closings", {
  year: integer("year").primaryKey(),
  entries: integer("entries").notNull().default(0),
  digest: text("digest").notNull().default(""),
  closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Einmal geprüfter Einstieg: Eröffnungsbestände und davon getrennte steuerliche Übergangskorrekturen (#418). */
export const accountingTransitions = pgTable(
  "accounting_transitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    kind: text("kind", { enum: ["wechsel", "direkt"] }).notNull(),
    openingEntryId: uuid("opening_entry_id").references(() => journalEntries.id, { onDelete: "restrict" }),
    balances: jsonb("balances").$type<{ account: string; saldo: Cents }[]>().notNull(),
    corrections: jsonb("corrections").$type<Uebergangskorrektur[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("accounting_transitions_einmal").on(sql`(true)`),
    check("accounting_transitions_year", sql`${t.year} between 2000 and 2100`),
    check("accounting_transitions_kind", sql`${t.kind} in ('wechsel','direkt')`),
    check("accounting_transitions_arrays", sql`jsonb_typeof(${t.balances}) = 'array' and jsonb_typeof(${t.corrections}) = 'array'`),
    check("accounting_transitions_direct", sql`${t.kind} <> 'direkt' or ${t.corrections} = '[]'::jsonb`),
  ],
);

/** Unveränderliche Beschlussvorlagen mit Abschlussfassung und dem tatsächlich ausgegebenen PDF. */
export const shareholderResolutions = pgTable("shareholder_resolutions", {
  id: uuid("id").primaryKey().defaultRandom(),
  year: integer("year")
    .notNull()
    .references(() => yearClosings.year),
  snapshot: jsonb("snapshot").$type<Gesellschafterbeschluss>().notNull(),
  filename: text("filename").notNull(),
  sha256: text("sha256").notNull(),
  size: integer("size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Als unterschrieben abgelegte Fassungen; weitere Uploads ergänzen den Verlauf, keine Datei wird überschrieben. */
export const shareholderResolutionFiles = pgTable("shareholder_resolution_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  resolutionId: uuid("resolution_id")
    .notNull()
    .references(() => shareholderResolutions.id),
  filename: text("filename").notNull(),
  sha256: text("sha256").notNull(),
  size: integer("size").notNull(),
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const journalLines = pgTable(
  "journal_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => journalEntries.id),
    account: text("account").notNull(),
    debit: bigint("debit", { mode: "number" }).$type<Cents>().notNull().default(0),
    credit: bigint("credit", { mode: "number" }).$type<Cents>().notNull().default(0),
    taxCode: text("tax_code"),
    /**
     * Bemessungsgrundlage zum Steuerschlüssel, wenn sie nicht der Betrag der Zeile ist, mit Vorzeichen (positiv
     * erhöht die Kennzahl): bei Ist-Versteuerung an der Zahlung (Umbuchung der Umsatzsteuer, Anteil zu 0 % an der
     * Forderung, Anteil ohne Steuer an einer Umsatzsteuerzeile ohne Betrag), #542. Ältere Zeilen haben keine; neue Spalten
     * ändern die Siegel nicht.
     */
    basis: bigint("basis", { mode: "number" }).$type<Cents>(),
    /** Kennungen der Kostenstellen zum Buchungszeitpunkt. */
    kost1: text("kost1"),
    kost2: text("kost2"),
    /** Teilzeilen derselben fachlichen Kontierung bleiben für die EÜR gemeinsam rundbar. */
    euerGruppierung: smallint("euer_gruppierung"),
  },
  (t) => [
    check("journal_lines_one_side", sql`(${t.debit} >= 0 and ${t.credit} >= 0) and (${t.debit} = 0 or ${t.credit} = 0)`),
    index("journal_lines_entry").on(t.entryId),
    index("journal_lines_account").on(t.account),
    // Betragssuche der Schnellsuche (#617): ohne Index liest jede Eingabe, die als Betrag gilt, alle Buchungszeilen
    index("journal_lines_debit_search_idx").on(t.debit),
    index("journal_lines_credit_search_idx").on(t.credit),
  ],
);

/**
 * Dauerbelege (Roadmap Platz 8): Vorlage für wiederkehrende Ausgaben wie Miete, Versicherung, Leasing oder Abos. Ein
 * Hintergrundjob legt zu jedem fälligen Termin einen Eingangsbeleg „Zu prüfen“ an (documents.recurring_document_id),
 * mit dem hinterlegten Vertrag bzw. der Dauerrechnung als Datei. Änderungen gelten nur für künftige Belege, die
 * angelegten bleiben, wie sie sind. Beträge in Cent je Steuersatz.
 */
export const recurringDocuments = pgTable(
  "recurring_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** aktiv, pausiert oder beendet (DAUERBELEG_STATUS); beendet lässt sich fortsetzen (#3111) */
    status: text("status", { enum: DAUERBELEG_STATUS_KEYS }).notNull().default("aktiv"),
    supplierName: text("supplier_name").notNull(),
    supplierUstId: text("supplier_ust_id").notNull().default(""),
    supplierContactId: uuid("supplier_contact_id").references(() => contacts.id),
    /** Vertrags- oder Kundennummer; steht als Rechnungsnummer an jedem Beleg (Verwendungszweck, Bankabgleich) */
    reference: text("reference").notNull().default(""),
    payment: text("payment", { enum: ["bank", "privat", "kasse"] })
      .notNull()
      .default("bank"),
    /**
     * Positionen der Vorlage (#1975): Satz, Netto und Steuer je Zeile, dazu Kategorie und Beschreibung. Eine Kategorie der
     * ganzen Vorlage gibt es seit #355 nicht mehr; die Migration hat sie in die Zeilen ohne eigene geschrieben.
     */
    amounts: jsonb("amounts").$type<DauerbelegBetrag[]>().notNull(),
    /** Das Dokument weist die Umsatzsteuer gesondert aus (Dauerrechnung, Vertrag mit Steuerbetrag); sonst keine Vorsteuer */
    taxShown: boolean("tax_shown").notNull().default(false),
    /**
     * Das Dokument nennt nur Endbetrag und Steuersatz, höchstens 250 € je Termin: Kleinbetragsrechnung nach § 33 UStDV,
     * Vorsteuer aus der Aufteilung (§ 35 Abs. 1 UStDV, #1101). Nie zusammen mit `taxShown`.
     */
    kleinbetrag: boolean("kleinbetrag").notNull().default(false),
    note: text("note").notNull().default(""),
    /** Abstand zweier Belege als Dauer nach ISO 8601 wie bei wiederkehrenden Rechnungen: P1W … P1Y (#1691) */
    recurrence: text("recurrence", { enum: RECURRENCE_KEYS }).notNull(),
    /** Tag im Monat, auf den die Termine fallen (31 = Monatsende); bei Wochen ohne Wirkung */
    anchorDay: smallint("anchor_day").notNull(),
    /** Vertragsbeginn (gilt ab), optional; steuert den Lauf nicht (#3274) */
    startDate: date("start_date", { mode: "string" }),
    nextDate: date("next_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    /** Fällig am = Termin plus so viele Tage */
    dueDays: smallint("due_days").notNull().default(0),
    /**
     * Vertrag oder Dauerrechnung im Dokumentenspeicher; jeder Beleg nutzt die Datei, die beim Anlegen hinterlegt war. Leer nur
     * bei einer übernommenen Vorlage ohne Datei (sevDesk), die nicht aktiv ist: Fortsetzen braucht erst eine Datei.
     */
    sha256: text("sha256"),
    filename: text("filename"),
    mimeType: text("mime_type"),
    size: integer("size"),
    /** Übernommen aus sevDesk: ID der Vorlage wiederkehrender Belege (voucherType RV); ein weiterer Abruf legt sie nicht neu an */
    sevdeskId: text("sevdesk_id").unique(),
    /** Antwort von sevDesk zur Vorlage samt Positionen, unverändert; die Hinweise zur Übernahme liest Haben daraus */
    sevdeskRaw: jsonb("sevdesk_raw").$type<Record<string, unknown>>(),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("recurring_documents_recurrence", sql`${t.recurrence} in ('P1W', 'P2W', 'P4W', 'P1M', 'P2M', 'P3M', 'P6M', 'P1Y')`),
    check("recurring_documents_anchor_day", sql`${t.anchorDay} between 1 and 31`),
    check("recurring_documents_due_days", sql`${t.dueDays} between 0 and 120`),
    check(
      "recurring_documents_file",
      sql`(${t.sha256} is null) = (${t.filename} is null) and (${t.sha256} is null) = (${t.mimeType} is null) and (${t.sha256} is null) = (${t.size} is null)`,
    ),
    check("recurring_documents_active_file", sql`${t.status} <> 'aktiv' or ${t.sha256} is not null`),
    check("recurring_documents_kleinbetrag", sql`not (${t.taxShown} and ${t.kleinbetrag})`),
    index("recurring_documents_sha256").on(t.sha256),
    index("recurring_documents_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`),
    index("recurring_documents_supplier_name_trgm_idx").using("gin", sql`haben_unaccent(${t.supplierName}) gin_trgm_ops`),
  ],
);

/**
 * wartend: in Fremdwährung gebucht, bevor der USt-Umrechnungskurs des Monats veröffentlicht ist; Haben bucht den Beleg,
 * sobald der Kurs da ist (applyPublishedRates). Bis dahin ungesperrt wie „neu“
 */
export const documentStatusEnum = pgEnum("document_status", ["neu", "gebucht", "wartend"]);
/** wartet: in der Warteschlange der KI-Auslesung (#1735) */
export const extractionStatusEnum = pgEnum("extraction_status", ["keine", "laeuft", "fertig", "fehler", "wartet"]);

/** Reihenfolge der Warteschlange der KI-Auslesung (#1735); ein vorgezogener Beleg bekommt den negativen Wert */
export const documentsExtractionQueueSeq = pgSequence("documents_extraction_queue_seq");

/**
 * Anthropic-API-Schlüssel für die KI-Auslesung, in der Oberfläche eingetragen, genau eine Zeile (id = 1). Gilt nur,
 * solange die Umgebung keinen Anbieter vorgibt (extraction-config.ts). Der Schlüssel steht verschlüsselt in
 * `ciphertext`, das haben_audit auslässt.
 */
export const extractionKey = pgTable(
  "extraction_key",
  {
    id: smallint("id").primaryKey().default(1),
    /** anthropic, openai, openrouter, ollama oder openai-compatible */
    provider: text("provider").notNull().default("anthropic"),
    /** Modellname; bei Anthropic fest und deshalb leer */
    model: text("model"),
    /** Basisadresse für OpenAI-kompatible Dienste; leer heißt die Vorgabe des Anbieters */
    endpoint: text("endpoint"),
    /** Verschlüsselter Schlüssel; Ollama und ein eigener Dienst dürfen ohne ihn laufen */
    ciphertext: bytea("ciphertext"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("extraction_key_single_row", sql`${t.id} = 1`)],
);

/**
 * Belege (Eingangsrechnungen, Quittungen). Die Datei liegt im Dateisystem unter ihrem SHA-256;
 * Beträge in Cent, Gutschriften negativ. Beim Buchen gesperrt.
 */
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Ablage nach Inhalt; dieselbe Datei gibt es nur noch einmal als Neuerfassung eines stornierten Belegs */
    sha256: text("sha256").notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    status: documentStatusEnum("status").notNull().default("neu"),
    /** Woher die Felder stammen: zugferd, xrechnung, ki oder manuell */
    extractedBy: text("extracted_by", { enum: ["zugferd", "xrechnung", "ki", "manuell"] }),
    extractionStatus: extractionStatusEnum("extraction_status").notNull().default("keine"),
    extractionError: text("extraction_error"),
    /** Platz in der Warteschlange der KI-Auslesung (#1735), kleiner kommt zuerst; null, solange der Beleg nicht wartet oder ausgelesen wird */
    extractionQueuePosition: bigint("extraction_queue_position", { mode: "number" }),
    /** Rohdaten der Auslesung zum Nachvollziehen */
    extraction: jsonb("extraction").$type<Record<string, unknown>>(),
    supplierName: text("supplier_name").notNull().default(""),
    supplierUstId: text("supplier_ust_id").notNull().default(""),
    /** Aus den Kontakten gewählter Lieferant; Name und USt-IdNr. stehen trotzdem am Beleg, wie sie gebucht wurden */
    supplierContactId: uuid("supplier_contact_id").references(() => contacts.id),
    invoiceNumber: text("invoice_number").notNull().default(""),
    documentDate: date("document_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    /** Leistungszeitraum aus dem Beleg (#693); „ausgeführt am“ ist der letzte Tag, siehe leistungsdatum() in @haben/core */
    serviceFrom: date("service_from", { mode: "string" }),
    serviceTo: date("service_to", { mode: "string" }),
    category: text("category"),
    /** Eigenes Sachkonto (#270) der Kategorie; `category` bleibt die Elternkategorie, auf die Steuer und EÜR rechnen */
    ownAccountId: uuid("own_account_id").references(() => ownAccounts.id),
    payment: text("payment", { enum: ["bank", "privat", "kasse"] })
      .notNull()
      .default("bank"),
    /**
     * „Bezahlt am“ bei „Privat bezahlt (Privateinlage)“ (#3625): der Tag des Abflusses (§ 11 Abs. 2 Satz 1 EStG), nicht
     * vor dem Belegdatum; null = Belegdatum wie bisher. Nur bei `payment = 'privat'` gesetzt. Ohne Standardwert, damit
     * ältere Siegel gültig bleiben.
     */
    paidAt: date("paid_at", { mode: "string" }),
    note: text("note").notNull().default(""),
    currency: text("currency").notNull().default("EUR"),
    /** Bei Fremdwährung: 1 EUR = Kurs Fremdwährung (wie die Umsatzsteuer-Umrechnungskurse des BMF); net/tax/gross sind in Euro umgerechnet */
    exchangeRate: numeric("exchange_rate", { precision: 12, scale: 6 }),
    /** Herkunft des Kurses: USt-Umrechnungskurs des Monats, gestatteter Tageskurs oder von Hand; mit Monat bzw. Kursdatum */
    exchangeRateSource: text("exchange_rate_source", { enum: EXCHANGE_RATE_SOURCE_KEYS }),
    exchangeRateDate: date("exchange_rate_date", { mode: "string" }),
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull().default(0),
    tax: bigint("tax", { mode: "number" }).$type<Cents>().notNull().default(0),
    gross: bigint("gross", { mode: "number" }).$type<Cents>().notNull().default(0),
    /**
     * Gesamt laut Beleg (#1975) in Belegwährung, bei Fremdwährung also wie original_net nicht in Euro; leer = kein Abgleich.
     * Vorbelegt aus KI-Auslesung und E-Rechnung (BT-112). Nur zum Abgleich: Der Rest (restLautBeleg) ist Gesamt minus
     * Brutto der Positionen, gebucht wird immer die Summe der Positionen. bigint wie original_net (HUF, JPY). Ohne
     * Standardwert, damit ältere Siegel gültig bleiben.
     */
    statedGross: bigint("stated_gross", { mode: "number" }).$type<Cents>(),
    /**
     * Abrechnung über einen Zeitraum (#3005): die drei Zeilen des Belegs (Aufwand, Zahlungen, Saldo) und die Summe der
     * Kostenpositionen. Der Betrag des Belegs ist die Differenz aus Aufwand und Zahlungen; die Positionen bleiben die
     * Aufstellung der Kosten und werden nicht gebucht. null = keine Abrechnung. Ohne Standardwert, damit ältere Siegel gültig
     * bleiben; Beträge in Cent. Aufwand und Zahlungen ohne Vorzeichen wie der Beleg sie druckt, `saldo` mit dem Vorzeichen
     * des Rechenwegs (Guthaben negativ), damit die Richtung das Speichern übersteht (#3212).
     */
    abrechnung: jsonb("abrechnung").$type<{
      aufwand: Cents;
      zahlungen: Cents[];
      saldo: Cents | null;
      kostensumme: Cents;
      betrag: Cents;
    }>(),
    /** Bei Kategorie „anlage“: Angaben für die Anlage, die beim Buchen entsteht */
    asset: jsonb("asset").$type<{ name: string; kind: AssetKind; method: AssetMethod; usefulLifeMonths: number | null }>(),
    /** Beim Buchen festgehalten: false ohne Vorsteuerabzug (Kleinunternehmer, Firmenvorgabe oder am Beleg), dann ist die Steuer Teil des Aufwands */
    vorsteuerAbzug: boolean("vorsteuer_abzug").notNull().default(true),
    /**
     * Abziehbarer Anteil der Vorsteuer (10000 = voll, 0 = kein Abzug); null = Vorgabe der Firmendaten.
     * Beim Buchen mit dem angewandten Wert festgehalten; document_amounts kann je Satz überschreiben. vorsteuerAbzug
     * hält fest, ob irgendein Satz Abzug erlaubt; ältere Belege tragen allein diesen Boolean.
     */
    vorsteuerAnteil: smallint("vorsteuer_anteil").$type<BasisPoints>(),
    /** Privatanteil in Prozent (Handy, Internet): nur der Rest ist Aufwand und Vorsteuer */
    privateShare: smallint("private_share").$type<Prozent>().notNull().default(0),
    /**
     * Gutschrift erstattet bereits Bezahltes (#786), etwa ein Guthaben aus der Jahresabrechnung oder ein Bonus auf eine
     * schon bezahlte Rechnung: Die Vorsteuerminderung wird nach § 17 Abs. 1 Satz 2 und 8 UStG erst gezogen, wenn das Geld
     * zurückkommt oder verrechnet wird, und steht bis dahin auf dem Zwischenkonto. Ausdrückliche Angabe, nicht aus dem
     * Zahlungsstand abgeleitet. Nur an Gutschriften (negativer Beleg).
     */
    erstattetBezahltes: boolean("erstattet_bezahltes").notNull().default(false),
    /**
     * Teilleistungen je Monat bei § 13b Abs. 1 UStG (#2182): Die Leistung über mehrere Monate besteht aus monatlichen
     * Teilleistungen (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 2 und 3 UStG, UStAE 13.4); Haben verteilt Netto und Steuer
     * gleichmäßig und gibt die Steuer je Teilleistung zum Monatsende frei. Ausdrückliche Angabe; ohne sie entsteht die
     * Steuer mit Ablauf des Monats, in dem die Leistung endet. Bestehende Belege bleiben ohne.
     */
    teilleistungen13b: boolean("teilleistungen_13b").notNull().default(false),
    /**
     * Der eigene Satz des Belegs (#696, ein Satz außer 19, 7 und 0 %) ist der Durchschnittssatz eines Land- oder Forstwirts
     * nach § 24 UStG: ausdrückliche Bestätigung, ohne die Haben ihn nicht als Vorsteuer bucht (Abgrenzung zu ausländischer
     * Umsatzsteuer). Ohne eigenen Satz bedeutungslos.
     */
    averageTaxRateApplies: boolean("average_tax_rate_applies").notNull().default(false),
    /**
     * § 13b (eu, drittland, bau) oder innergemeinschaftlicher Erwerb (ig_erwerb, § 1a UStG): Die Steuer schuldest du selbst.
     * Die Beträge tragen die selbst berechnete Steuer, gezahlt wird nur netto (gross = net).
     */
    reverseCharge: text("reverse_charge", { enum: SELF_ASSESSED_TAX_KEYS }),
    /** Offener Beleg aus Lexoffice übernommen: Vorsteuer schon dort angemeldet, Eröffnungsbuchung */
    lexofficeVoucherId: uuid("lexoffice_voucher_id").unique(),
    /**
     * Herkunft eines Belegs aus der REST-API (#104): Quelle, etwa „archiv“, und die Kennung des Dokuments dort. Zusammen
     * eindeutig, damit derselbe Beleg nicht doppelt ankommt. Wird nur beim Anlegen gesetzt; fließt wie jede Spalte ab
     * dem Buchen ins Siegel ein und ist danach gesperrt.
     */
    externalSource: text("external_source"),
    externalId: text("external_id"),
    /**
     * Neuerfassung (#237): der stornierte Beleg, den dieser Entwurf ersetzt. Er nutzt dieselbe Datei; wird nur beim
     * Anlegen gesetzt und ist ab dem Buchen mit dem Beleg gesperrt.
     */
    replacesDocumentId: uuid("replaces_document_id"),
    /**
     * Aus einem Dauerbeleg angelegt: die Vorlage und die Periode (Monatserster des Termins, bei Wochen der Termin). Je Vorlage und Periode
     * höchstens ein Beleg, auch bei gleichzeitigen Läufen. Die Datei ist der Vertrag der Vorlage, also dieselbe für
     * alle Belege der Vorlage. Nur beim Anlegen gesetzt, ab dem Buchen mit dem Beleg gesperrt und versiegelt.
     */
    recurringDocumentId: uuid("recurring_document_id").references(() => recurringDocuments.id),
    recurringPeriod: date("recurring_period", { mode: "string" }),
    /**
     * Wartet der Beleg auf den Kurs (Status „wartend“): der beim Buchen gewählte Gesellschafter der GbR (#2540), mit dem
     * Haben ihn bucht, sobald der Kurs da ist. Sonst leer.
     */
    gbrPartnerNumber: integer("gbr_partner_number").references(() => gbrPartners.id),
    /** Wartet der Beleg auf den Kurs: der Nutzer, der ihn zum Buchen freigegeben hat; Akteur der späteren Buchung (GoBD). Sonst leer. */
    wartendVon: text("wartend_von"),
    /** Grund, weshalb eine freigegebene automatische Buchung abgelehnt wurde. */
    wartendFehler: text("wartend_fehler"),
    /**
     * Abgelegt (#3298): `status` bleibt `neu`. Der Grund steht in `abgelegt_grund`: `kein_buchungsbeleg`, optional mit
     * Freitext, oder `gutschrift` bzw. `ausgangsrechnung`, wenn dieselbe Datei als Ausgangsrechnung übernommen ist
     * (#2584, #3543). Rückgängig leert beide Spalten.
     */
    abgelegtAm: timestamp("abgelegt_am", { withTimezone: true }),
    abgelegtGrund: text("abgelegt_grund"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // in 0011 und 0016 von Hand angelegt
  (t) => [
    index("documents_supplier_name_trgm_idx").using("gin", sql`haben_unaccent(${t.supplierName}) gin_trgm_ops`),
    index("documents_invoice_number_trgm_idx").using("gin", sql`haben_unaccent(${t.invoiceNumber}) gin_trgm_ops`),
    index("documents_filename_trgm_idx").using("gin", sql`haben_unaccent(${t.filename}) gin_trgm_ops`),
    // Feldsuche ohne Punkt, Bindestrich und Leerzeichen („EON“ findet „E.ON“, #3360), Ausdruck aus volltext.ts
    index("documents_supplier_name_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.supplierName)} gin_trgm_ops`),
    index("documents_invoice_number_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.invoiceNumber)} gin_trgm_ops`),
    index("documents_filename_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.filename)} gin_trgm_ops`),
    index("documents_note_trgm_idx").using("gin", sql`haben_unaccent(${t.note}) gin_trgm_ops`),
    index("documents_gross_search_idx").on(t.gross),
    index("documents_document_date_search_idx").on(t.documentDate),
    index("documents_extraction_queue_idx").on(t.extractionQueuePosition).where(sql`${t.extractionQueuePosition} is not null`),
    check("documents_private_share_range", sql`${t.privateShare} between 0 and 100`),
    check("documents_vorsteuer_anteil_range", sql`${t.vorsteuerAnteil} between 0 and 10000`),
    foreignKey({ name: "documents_lexoffice_voucher_fk", columns: [t.lexofficeVoucherId], foreignColumns: [lexofficeVouchers.id] }),
    // Externe Referenz nur vollständig: Quelle und Kennung zusammen
    check("documents_external_ref_pair", sql`(${t.externalSource} is null) = (${t.externalId} is null)`),
    uniqueIndex("documents_external_ref").on(t.externalSource, t.externalId),
    // Keine Dubletten beim Hochladen; eine Neuerfassung nutzt dieselbe Datei, je storniertem Beleg höchstens eine
    // Dauerbelege nutzen alle die Datei ihrer Vorlage
    uniqueIndex("documents_sha256").on(t.sha256).where(sql`${t.replacesDocumentId} is null and ${t.recurringDocumentId} is null`),
    check("documents_recurring_pair", sql`(${t.recurringDocumentId} is null) = (${t.recurringPeriod} is null)`),
    uniqueIndex("documents_recurring_period").on(t.recurringDocumentId, t.recurringPeriod),
    uniqueIndex("documents_replaces").on(t.replacesDocumentId),
    foreignKey({ name: "documents_replaces_fk", columns: [t.replacesDocumentId], foreignColumns: [t.id] }),
  ],
);

/**
 * Storno eines gebuchten Belegs (#237): Gegenbuchung im noch nicht gemeldeten Zeitraum der Belegbuchung, sonst am Tag des
 * Stornos; der Beleg selbst bleibt gesperrt und versiegelt.
 * Nur anhängen, mit Siegel; je Beleg höchstens ein Storno.
 */
export const documentCancellations = pgTable("document_cancellations", {
  id: uuid("id").primaryKey().defaultRandom(),
  documentId: uuid("document_id")
    .notNull()
    .unique()
    .references(() => documents.id),
  /**
   * Buchungsdatum der Gegenbuchung: das Datum der Belegbuchung, solange ihr Zeitraum nicht gemeldet ist, sonst der Tag
   * des Stornos, damit abgegebene Voranmeldungen unberührt bleiben (§ 17 UStG). Der Zeitpunkt des Stornos ist created_at.
   */
  date: date("date", { mode: "string" }).notNull(),
  reason: text("reason").notNull().default(""),
  journalEntryId: uuid("journal_entry_id")
    .notNull()
    .unique()
    .references(() => journalEntries.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Beträge eines Belegs je Steuersatz */
export const documentAmounts = pgTable(
  "document_amounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    taxRate: smallint("tax_rate").$type<BasisPoints>().notNull(),
    /** In Euro; bei Fremdwährung aus den Originalbeträgen umgerechnet */
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull(),
    tax: bigint("tax", { mode: "number" }).$type<Cents>().notNull(),
    /** § 15 Abs. 4 UStG: null erbt den Beleg; beim Buchen wird der wirksame Anteil festgehalten. */
    vorsteuerAnteil: smallint("vorsteuer_anteil").$type<BasisPoints>(),
    /** Nur bei Fremdwährung: Beträge in der Währung des Belegs */
    /** bigint: in Währungen wie HUF oder JPY übersteigen schon übliche Beträge den Bereich von integer */
    originalNet: bigint("original_net", { mode: "number" }).$type<Cents>(),
    originalTax: bigint("original_tax", { mode: "number" }).$type<Cents>(),
  },
  (t) => [
    uniqueIndex("document_amounts_rate").on(t.documentId, t.taxRate),
    check("document_amounts_vorsteuer_anteil_range", sql`${t.vorsteuerAnteil} between 0 and 10000`),
  ],
);

/**
 * Positionen eines Belegs (#271, #1975, docs/adr/belege-positionen.md): Kategorie, Steuersatz, Netto und der Anteil an
 * der Steuer des Satzes je Position. Jeder neue oder offene Beleg hat hier seine Kontierung; ein Privatanteil ist eine
 * Position `privatentnahme`. Nur festgeschriebene Belege aus der Zeit davor haben keine Zeilen, für sie gelten
 * `documents.category` und `private_share` (belege/positionen.ts liest beides als Positionen). Der Name der Tabelle
 * bleibt, weil Siegel und `haben_integrity_problems` ihn tragen. Gesperrt mit dem Beleg und Teil seines Siegels.
 */
export const documentSplits = pgTable(
  "document_splits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** Reihenfolge wie eingegeben, ab 1 */
    position: smallint("position").notNull(),
    /** Leer, solange ein Entwurf keiner Kategorie zugeordnet ist; gebucht wird nur mit Kategorie in jeder Position */
    category: text("category"),
    /**
     * Freie Beschreibung der Zeile (#1975). Leer ist der leere Text, nie null: `0310` prüft eine Spalte, die einem
     * alten Siegel fehlt, gegen den Katalog-Default, deshalb bleibt der Default für immer `''`.
     */
    description: text("description").notNull().default(""),
    /** Eigenes Sachkonto (#270) der Kategorie der Zeile */
    ownAccountId: uuid("own_account_id").references(() => ownAccounts.id),
    kost1Id: uuid("kost1_id").references(() => costCenters.id),
    kost2Id: uuid("kost2_id").references(() => costCenters.id),
    taxRate: smallint("tax_rate").$type<BasisPoints>().notNull(),
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull(),
    tax: bigint("tax", { mode: "number" }).$type<Cents>().notNull(),
    /**
     * Nur bei Fremdwährung: Netto der Position laut Beleg (#1975). Euro ergeben sich je Satz aus dem Kurs; die Position
     * behält so ihren Anteil, auch solange der Kurs fehlt und alle Euro-Beträge 0 sind. Ohne Standardwert, damit ältere
     * Siegel ohne die Spalte gültig bleiben.
     */
    originalNet: bigint("original_net", { mode: "number" }).$type<Cents>(),
    /**
     * Position desselben Belegs, zu der diese gehört (#1975, docs/adr/positionen-parent-id.md). Heute nur ein
     * Privatanteil (CHECK): die Position, von der er abgespalten ist. Gespeichert bleibt der Betrag; den Prozentsatz
     * rechnet die Ansicht aus Anteil und Ausgangsposition. Höchstens ein Anteil je Position, die Ausgangsposition gehört
     * selbst zu keiner und ist keine Entnahme, beide haben denselben Satz (Trigger haben_check_split_parent_id, 0368).
     * Wird die Ausgangsposition gelöscht, bleibt der Anteil als gewöhnliche Entnahme stehen: Ein Verweis darf keine
     * Beträge mitnehmen. Ohne Standardwert, damit ältere Siegel gültig bleiben.
     */
    parentId: uuid("parent_id").references((): AnyPgColumn => documentSplits.id, { onDelete: "set null" }),
    /**
     * Nur an einer Entnahme: wie ihr Betrag entstand (#2721, docs/adr/positionen-allocation.md), heute die Fläche
     * `{ kind: "area", business, total }` in Tausendstel. Gebucht und ausgewertet werden weiter nur `net` und `tax`; die
     * Angabe ist der Nachweis und bringt die Zeile beim Öffnen wieder als „nach Fläche“. Geprüft je Art mit
     * allocationSchema (core); der CHECK kennt die Arten. Ohne Standardwert, damit ältere Siegel gültig bleiben.
     */
    allocation: jsonb("allocation").$type<Allocation>(),
    /**
     * § 15 Abs. 4 UStG, bei mehreren Betrieben (#484): beim Buchen an jeder betrieblichen Position festgehalten. Hat ein Satz
     * Positionen mit und ohne Abzug, steht der Abzug nur hier; `document_amounts.vorsteuer_anteil` bleibt dann leer. Ohne
     * Standardwert, damit ältere Siegel gültig bleiben.
     */
    vorsteuerAnteil: smallint("vorsteuer_anteil").$type<BasisPoints>(),
  },
  (t) => [
    uniqueIndex("document_splits_position").on(t.documentId, t.position),
    index("document_splits_description_trgm_idx").using("gin", sql`haben_unaccent(${t.description}) gin_trgm_ops`),
    uniqueIndex("document_splits_parent_id").on(t.parentId),
    check(
      "document_splits_parent_id_entnahme",
      sql`${t.parentId} is null or (${t.category} is not distinct from 'privatentnahme' and ${t.parentId} <> ${t.id})`,
    ),
    check("document_splits_vorsteuer_anteil_range", sql`${t.vorsteuerAnteil} between 0 and 10000`),
    check(
      "document_splits_allocation_entnahme",
      sql`${t.allocation} is null or coalesce(${t.category} = 'privatentnahme' and ${t.allocation} ->> 'kind' = 'area' and jsonb_typeof(${t.allocation} -> 'business') = 'number' and jsonb_typeof(${t.allocation} -> 'total') = 'number', false)`,
    ),
  ],
);

/**
 * Ausgelesener Text von Dateien für die Suche (#2160, docs/adr/suche-pdf-text.md). Abgeleitet und neu erzeugbar, deshalb
 * außerhalb jedes Siegels. Je Quelle eine Spalte mit Fremdschlüssel, genau eine gesetzt: Mit der Datei geht auch ihr
 * Text, gefunden wird nichts Verwaistes.
 */
export const fileTexts = pgTable(
  "file_texts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .unique()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** Original-PDF einer aus einem Fremdsystem übernommenen Rechnung */
    invoiceId: uuid("invoice_id")
      .unique()
      .references(() => invoices.id, { onDelete: "cascade" }),
    /** Datei eines Belegs aus dem Umzug, auch das Original-PDF einer daraus übernommenen Rechnung */
    lexofficeVoucherFileId: uuid("lexoffice_voucher_file_id")
      .unique()
      .references(() => lexofficeVoucherFiles.id, { onDelete: "cascade" }),
    /** Datei eines Auftragsdokuments aus dem Umzug */
    legacyOrderFileId: uuid("legacy_order_file_id")
      .unique()
      .references(() => legacyOrderFiles.id, { onDelete: "cascade" }),
    /**
     * Herkunft des Texts, eine offene Liste (`HERKUNFT_TEXTEBENE`, später etwa die KI-Auslesung): Eine neue Herkunft
     * braucht keine Migration bestehender Einträge
     */
    source: text("source").notNull(),
    /** Leer bei einem Scan ohne Textebene; eine andere Herkunft darf ihn später füllen, Text aus der Textebene geht vor */
    text: text("text"),
    /** Mehr als 50 Seiten oder 1 MB Text: Der Rest fehlt in der Suche */
    truncated: boolean("truncated").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("file_texts_text_tsv_idx").using("gin", textebeneVektor(t.text)),
    check("file_texts_eine_quelle", sql`num_nonnulls(${t.documentId}, ${t.invoiceId}, ${t.lexofficeVoucherFileId}, ${t.legacyOrderFileId}) = 1`),
    check("file_texts_source", sql`${t.source} <> ''`),
  ],
);

/** Bankkonten; der Import ordnet Umsätze über die IBAN zu. */
export const bankAccounts = pgTable(
  "bank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Bei Zahlungsdienstleistern leer: deren Guthaben hat keine IBAN, importiert wird in das gewählte Konto */
    iban: text("iban").unique(),
    /** Wofür das Konto dient (ACCOUNT_PURPOSES); steuert Vorschläge im Bankabgleich und die Vorbelegung beim Finanzamt */
    purpose: text("purpose", { enum: ["geschaeft", "steuer", "ruecklage", "privat", "zahlungsdienstleister"] })
      .notNull()
      .default("geschaeft"),
    /** Nur Zahlungsdienstleister: Anbieter (PAYMENT_PROVIDERS) und Nummer des Verrechnungskontos (1361 … bzw. 1461 …) */
    provider: text("provider", { enum: PAYMENT_PROVIDER_KEYS }),
    /** Nur Amazon: Marktplatz der Abrechnung (marketplace-name, z. B. „Amazon.de“); Pflicht beim Anlegen, nur solange das Konto keine Umsätze hat änderbar */
    marketplace: text("marketplace"),
    ledgerIndex: smallint("ledger_index").unique(),
    /**
     * Eigenes Bank-Sachkonto (#1853): Abstand zur Bank, 1 bis 88, also SKR03 1201–1288 bzw. SKR04 1801–1888; leer bucht auf
     * die Bank 1200 bzw. 1800. Ein Zahlungsdienstleister hat entweder dies oder das Verrechnungskonto (ledgerIndex). Fest,
     * sobald ein Umsatz des Kontos zugeordnet ist oder es einen Anfangsbestand hat (Trigger bank_accounts_geldkonto_fest).
     */
    bankLedgerIndex: smallint("bank_ledger_index").unique(),
    /** Gehört nicht zu dieser Firma (#462): ausgeblendet, kein Abruf, kein Import; nur solange kein Umsatz zugeordnet oder verrechnet ist */
    excludedAt: timestamp("excluded_at", { withTimezone: true }),
    /**
     * Stillgelegt (#2899): letzter Tag des Kontos, etwa nach einem Bankwechsel. Kein Abruf, kein Status, kein Umsatz nach
     * diesem Tag (Trigger bank_transactions_konto_laeuft); die Umsätze bleiben in Liste, Journal und Auswertungen
     */
    closedOn: date("closed_on", { mode: "string" }),
    /** Spaltenzuordnung für die CSV einer Bank, die Haben nicht kennt (#1275); gilt für Dateien mit genau dieser Kopfzeile */
    csvMapping: jsonb("csv_mapping").$type<BankCsvMapping>(),
    /** Vorbelegung bei direkt gebuchten Einnahmen und Ausgaben (#2521). */
    defaultKost1Id: uuid("default_kost1_id").references(() => costCenters.id),
    defaultKost2Id: uuid("default_kost2_id").references(() => costCenters.id),
    /**
     * Eindeutige Zahlungseingänge zu Ausgangsrechnungen ohne Klick zuordnen (auto-zuordnung.ts); aus, solange niemand es
     * am Konto einschaltet. Nur Bankkonten, nie ein Privatkonto oder Zahlungsdienstleister (Check unten)
     */
    autoAllocationEnabled: boolean("auto_allocation_enabled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("bank_accounts_auto_allocation", sql`not ${t.autoAllocationEnabled} or ${t.purpose} in ('geschaeft', 'steuer', 'ruecklage')`),
    check("bank_accounts_purpose", sql`${t.purpose} in ('geschaeft', 'steuer', 'ruecklage', 'privat', 'zahlungsdienstleister')`),
    // Zahlungsdienstleister: Anbieter, keine IBAN, Verrechnungskonto oder Bank-Sachkonto; alle anderen: IBAN, kein Anbieter
    check(
      "bank_accounts_provider",
      sql`(${t.purpose} = 'zahlungsdienstleister' and ${t.provider} is not null and ${t.iban} is null
        and ((${t.ledgerIndex} between 1 and 9 and ${t.bankLedgerIndex} is null) or (${t.ledgerIndex} is null and ${t.bankLedgerIndex} is not null)))
      or (${t.purpose} <> 'zahlungsdienstleister' and ${t.provider} is null and ${t.ledgerIndex} is null and ${t.iban} is not null)`,
    ),
    // Ein privates Konto bucht auf die Privatkonten, nie auf ein Bank-Sachkonto
    check("bank_accounts_bank_ledger", sql`${t.bankLedgerIndex} is null or (${t.bankLedgerIndex} between 1 and 88 and ${t.purpose} <> 'privat')`),
  ],
);

/** Jede importierte Datei, nur anhängen */
export const bankImports = pgTable("bank_imports", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankAccountId: uuid("bank_account_id")
    .notNull()
    .references(() => bankAccounts.id),
  filename: text("filename").notNull(),
  sha256: text("sha256").notNull(),
  format: text("format").notNull(),
  periodFrom: date("period_from", { mode: "string" }),
  periodTo: date("period_to", { mode: "string" }),
  openingBalance: bigint("opening_balance", { mode: "number" }).$type<Cents>(),
  closingBalance: bigint("closing_balance", { mode: "number" }).$type<Cents>(),
  /** Neu angelegt / als Duplikat übersprungen */
  added: integer("added").notNull(),
  skipped: integer("skipped").notNull(),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  /** Zuordnung, mit der eine unbekannte Bank-CSV gelesen wurde (Format csv-zuordnung) */
  csvMapping: jsonb("csv_mapping").$type<BankCsvMapping>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Zugang zur Selling Partner API von Amazon (Einstellungen › Bank, #1947), genau eine Zeile: Client-ID, Client-Secret
 * und Refresh-Token einer selbst autorisierten privaten App, zusammen verschlüsselt
 */
export const amazonSpConnections = pgTable(
  "amazon_sp_connections",
  {
    /** Es gibt genau einen Zugang; der feste Wert hält es dabei */
    id: text("id").primaryKey().default("amazon"),
    /** Letzte Zeichen der Client-ID für die Anzeige */
    keyHint: text("key_hint").notNull().default(""),
    /** Client-ID, Client-Secret und Refresh-Token als JSON: AES-256-GCM */
    ciphertext: bytea("ciphertext").notNull(),
    /** Intervall des Zeitplans: taeglich, woechentlich oder vierzehntaegig */
    pruefIntervall: text("pruef_intervall").notNull().default("taeglich"),
    /** Volle Stunde in deutscher Zeit, ab der geprüft wird (0–23) */
    pruefStunde: integer("pruef_stunde").notNull().default(6),
    /** Zeitplan aktiv; die Vorgabe ist aus, bis jemand ihn einschaltet */
    aktiv: boolean("aktiv").notNull().default(false),
    /** Letzte Prüfung, auch eine ohne neue Abrechnung; null: noch nie */
    lastCheckAt: timestamp("last_check_at", { withTimezone: true }),
    /** Letzter Fehler; null nach einem sauberen Lauf */
    lastError: text("last_error"),
    /** Der letzte Lauf endete am Zeitlimit; der nächste stündliche Lauf macht weiter */
    unvollstaendig: boolean("unvollstaendig").notNull().default(false),
    /** Letzte Änderung des Zeitplans; `updatedAt` meint den Zugang */
    zeitplanUpdatedAt: timestamp("zeitplan_updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Letzte Änderung des Zugangs */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("amazon_sp_connections_id", sql`${t.id} = 'amazon'`),
    check("amazon_sp_connections_intervall", sql`${t.pruefIntervall} in ('taeglich', 'woechentlich', 'vierzehntaegig')`),
    check("amazon_sp_connections_stunde", sql`${t.pruefStunde} between 0 and 23`),
  ],
);

/** Ergebnis eines Settlement Reports im Protokoll; abgeschlossen sind uebernommen und fremdwaehrung (außer in GBP, PLN, SEK, siehe der Teilindex) */
export const AMAZON_REPORT_ERGEBNISSE = ["uebernommen", "fremdwaehrung", "kein_konto", "mehrdeutig", "fehler", "kein_kurs"] as const;
export type AmazonReportErgebnis = (typeof AMAZON_REPORT_ERGEBNISSE)[number];

/**
 * Protokoll der Amazon-Abrechnungen (#1947): eine Zeile je übernommener Abrechnung (Datei oder Abruf) und je Versuch
 * des Abrufs ohne Übernahme. Nur anhängen. Eine Report-ID ist höchstens einmal abgeschlossen (Teilindex).
 */
export const amazonSettlementReports = pgTable(
  "amazon_settlement_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Report-ID bei Amazon; leer beim Dateiimport */
    reportId: text("report_id"),
    settlementId: text("settlement_id"),
    marketplace: text("marketplace"),
    currency: text("currency"),
    periodFrom: date("period_from", { mode: "string" }),
    periodTo: date("period_to", { mode: "string" }),
    ergebnis: text("ergebnis", { enum: AMAZON_REPORT_ERGEBNISSE }).notNull(),
    /** Grund bei fehler, kein_konto, mehrdeutig und kein_kurs */
    meldung: text("meldung"),
    bankAccountId: uuid("bank_account_id").references(() => bankAccounts.id, { onDelete: "restrict" }),
    bankImportId: uuid("bank_import_id").references(() => bankImports.id, { onDelete: "restrict" }),
    quelle: text("quelle", { enum: ["api", "datei"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("amazon_settlement_reports_abgeschlossen").on(t.reportId).where(
      // Abrechnungen in GBP, PLN und SEK übernimmt Haben seit #2565; ein älterer Eintrag als Fremdwährung schließt sie nicht ab
      sql`${t.ergebnis} = 'uebernommen' or (${t.ergebnis} = 'fremdwaehrung' and (${t.currency} is null or ${t.currency} not in ('GBP', 'PLN', 'SEK')))`,
    ),
    check("amazon_settlement_reports_ergebnis", sql`${t.ergebnis} in ('uebernommen', 'fremdwaehrung', 'kein_konto', 'mehrdeutig', 'fehler', 'kein_kurs')`),
    check("amazon_settlement_reports_quelle", sql`${t.quelle} in ('api', 'datei')`),
    check("amazon_settlement_reports_api", sql`(${t.quelle} = 'api') = (${t.reportId} is not null)`),
    check("amazon_settlement_reports_import", sql`(${t.ergebnis} = 'uebernommen') = (${t.bankImportId} is not null and ${t.bankAccountId} is not null)`),
  ],
);

/**
 * Protokoll der Abrufe von Amazon, Etsy, PayPal, Stripe, eBay, Bankverbindungen und Wechselkursen (#2874): je Lauf eine
 * Zeile, auch ohne Neues und bei einem Fehler. Nur anhängen; die Verbindung steht als Momentaufnahme darin, damit ein
 * späteres Löschen der Verbindung den Verlauf nicht mitnimmt.
 */
export const abrufLaeufe = pgTable(
  "abruf_laeufe",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    anbieter: text("anbieter", { enum: ABRUF_ANBIETER }).notNull(),
    verbindungId: text("verbindung_id"),
    verbindungName: text("verbindung_name"),
    ausloeser: text("ausloeser", { enum: ABRUF_AUSLOESER }).notNull(),
    gestartetAm: timestamp("gestartet_am", { withTimezone: true }).notNull(),
    beendetAm: timestamp("beendet_am", { withTimezone: true }).notNull(),
    ergebnis: text("ergebnis", { enum: ABRUF_ERGEBNISSE }).notNull(),
    /** Neue Umsatzzeilen des Laufs, Zahlung und Gebühr getrennt; die Bankseite zeigt beide in einer Zeile */
    neueUmsaetze: integer("neue_umsaetze").notNull().default(0),
    /** Nur Wechselkurse: vom BMF neu übernommene und geänderte Kurse */
    neueKurse: integer("neue_kurse").notNull().default(0),
    geaenderteKurse: integer("geaenderte_kurse").notNull().default(0),
    /** Fehlertext im Wortlaut, vor dem Schreiben von Zugangsdaten befreit und gekürzt */
    meldung: text("meldung"),
    /** Betroffene Konten bzw. Amazon-Reports, damit die Anzeige ohne Nachladen auskommt */
    bezug: jsonb("bezug").$type<AbrufBezug[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("abruf_laeufe_zeit").on(t.gestartetAm, t.id),
    check("abruf_laeufe_anbieter", sql`${t.anbieter} in ('amazon', 'etsy', 'paypal', 'stripe', 'ebay', 'bank', 'wechselkurse')`),
    check("abruf_laeufe_ausloeser", sql`${t.ausloeser} in ('zeitplan', 'hand')`),
    check("abruf_laeufe_ergebnis", sql`${t.ergebnis} in ('ok', 'nichts_neu', 'teilweise', 'fehler')`),
    check("abruf_laeufe_zeit", sql`${t.beendetAm} >= ${t.gestartetAm}`),
    check("abruf_laeufe_zahlen", sql`${t.neueUmsaetze} >= 0 and ${t.neueKurse} >= 0 and ${t.geaenderteKurse} >= 0`),
    check("abruf_laeufe_umsaetze_nur_umsatz", sql`${t.anbieter} <> 'wechselkurse' or ${t.neueUmsaetze} = 0`),
    check("abruf_laeufe_kurse_nur_kurse", sql`${t.anbieter} = 'wechselkurse' or (${t.neueKurse} = 0 and ${t.geaenderteKurse} = 0)`),
    check("abruf_laeufe_meldung", sql`${t.ergebnis} not in ('teilweise', 'fehler') or ${t.meldung} is not null`),
    check("abruf_laeufe_verbindung", sql`${t.anbieter} = 'wechselkurse' or ${t.verbindungName} is not null`),
    check("abruf_laeufe_bezug", sql`jsonb_typeof(${t.bezug}) = 'array'`),
  ],
);

export type BankConnectionAccount = {
  /** Kennung des Kontos bei Enable Banking, gilt für die Dauer der Zustimmung; bei FinTS die IBAN */
  uid: string;
  iban: string;
  /**
   * Kennung des Kontos bei Enable Banking über Zustimmungen hinweg (`identification_hash`), Quellenbindung des
   * Importvertrags (#306); null, wenn die Bank keine nennt, fehlt, solange Haben noch nicht nachgefragt hat
   */
  identificationHash?: string | null;
  name: string;
  bankAccountId: string;
  /** Abgerufen bis einschließlich dieses Tages */
  syncedTo: string | null;
  /** Erster Abruf eines Kontos ohne Umsätze in Haben ab diesem Tag statt ab Jahresbeginn (Umzug unter dem Jahr) */
  fetchFrom?: string;
};

/**
 * Ein Konto in Euro mit IBAN, das die Bank für eine Zustimmung bei Enable Banking freigegeben hat (#2168). Vollständig
 * nennt sie die Konten nur beim Anlegen der Sitzung; Haben merkt sie sich für „Konten wählen“ ohne neue Anmeldung.
 */
export type BankConnectionReleasedAccount = {
  uid: string;
  iban: string;
  identificationHash?: string | null;
  /** Bezeichnung der Bank: Produkt, sonst Beschreibung, sonst Kontoname; leer, wenn sie keine nennt */
  label: string;
};

/**
 * Zustimmungen für den automatischen Kontoabruf über Enable Banking. Die Sitzungskennung liegt
 * verschlüsselt in `ciphertext`; `state` verknüpft die Rückleitung der Bank mit dem Eintrag. Status „wahl“: Die Bank
 * hat die Konten freigegeben, die Person wählt noch, welche Haben übernimmt (#2168).
 */
export const bankConnections = pgTable("bank_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  aspspName: text("aspsp_name").notNull(),
  aspspCountry: text("aspsp_country").notNull(),
  psuType: text("psu_type", { enum: ["personal", "business"] }).notNull(),
  status: text("status", { enum: ["wartet", "wahl", "aktiv", "abgelaufen", "widerrufen", "fehler"] })
    .notNull()
    .default("wartet"),
  state: text("state").unique(),
  ciphertext: bytea("ciphertext"),
  validUntil: timestamp("valid_until", { withTimezone: true }),
  /** Beim Verbinden gewählt: erster Abruf neuer Konten ab diesem Tag; geht beim Abschluss an die Konten */
  fetchFrom: date("fetch_from", { mode: "string" }),
  accounts: jsonb("accounts").$type<BankConnectionAccount[]>().notNull().default([]),
  /** Alle Konten, die die Zustimmung freigibt, gewählt oder nicht; leer bei Zustimmungen von vor #2168 */
  releasedAccounts: jsonb("released_accounts").$type<BankConnectionReleasedAccount[]>().notNull().default([]),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Verbindungen für den Kontoabruf über FinTS (#654): Zugang zum Online-Banking einer Bank. `ciphertext` hält PIN und
 * Bankdaten (BPD, UPD, Kundensystem-ID; modules/bank/fints-geheim.ts); ohne die gespeicherte Kundensystem-ID hielte die
 * Bank jeden Abruf für ein neues Gerät. Status „tan“: Der Abruf im Hintergrund brauchte eine TAN; „fehler“: Die Bank
 * hat abgelehnt (etwa eine falsche PIN), der Hintergrund versucht es nicht wieder, damit die Bank den Zugang nicht sperrt.
 */
export const fintsConnections = pgTable("fints_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankName: text("bank_name").notNull(),
  /** Bankleitzahl, acht Ziffern */
  bankCode: text("bank_code").notNull(),
  /** FinTS-Adresse, wie beim Verbinden eingetragen; danach gilt die aus den BPD */
  url: text("url").notNull(),
  /** Anmeldename (Benutzerkennung) im Online-Banking */
  login: text("login").notNull(),
  /** Kunden-ID, nur wenn die Bank sie getrennt vom Anmeldenamen nennt */
  customerId: text("customer_id"),
  /** PIN und Bankdaten (BPD, UPD, Kundensystem-ID) als JSON, AES-256-GCM-verschlüsselt; bleibt aus dem Audit-Log */
  ciphertext: bytea("ciphertext").notNull(),
  tanMethod: integer("tan_method"),
  tanMedium: text("tan_medium"),
  status: text("status", { enum: ["aktiv", "tan", "fehler"] })
    .notNull()
    .default("aktiv"),
  accounts: jsonb("accounts").$type<BankConnectionAccount[]>().notNull().default([]),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Verbindungen für den Kontoabruf über die Vivid Business API (#1393): ein API-Schlüssel, verschlüsselt in `ciphertext`.
 * `accounts[].uid` ist die `id` des Kontos bei Vivid, zugleich die Kennung der Quellenbindung (import_sources). Status
 * „fehler“: Vivid hat den Schlüssel abgelehnt (abgelaufen, gelöscht, ohne Recht); der Hintergrund versucht es nicht wieder.
 */
export const vividConnections = pgTable("vivid_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** API-Schlüssel, AES-256-GCM-verschlüsselt; bleibt aus dem Audit-Log */
  ciphertext: bytea("ciphertext").notNull(),
  status: text("status", { enum: ["aktiv", "fehler"] })
    .notNull()
    .default("aktiv"),
  accounts: jsonb("accounts").$type<BankConnectionAccount[]>().notNull().default([]),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Importierte Umsätze; unveränderlich ab Import. Eingang positiv, Ausgang negativ. */
export const bankTransactions = pgTable(
  "bank_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bankAccountId: uuid("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id),
    importId: uuid("import_id")
      .notNull()
      .references(() => bankImports.id),
    bookingDate: date("booking_date", { mode: "string" }).notNull(),
    valueDate: date("value_date", { mode: "string" }),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    currency: text("currency").notNull().default("EUR"),
    counterpartyName: text("counterparty_name").notNull().default(""),
    counterpartyIban: text("counterparty_iban"),
    purpose: text("purpose").notNull().default(""),
    type: text("type"),
    bankReference: text("bank_reference"),
    /** Kennung der Überweisung (EndToEndId), soweit die Datei sie nennt; ordnet Überweisungen aus Haben ihrem Beleg zu */
    endToEndId: text("end_to_end_id"),
    dedupHash: text("dedup_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bank_transactions_dedup").on(t.bankAccountId, t.dedupHash),
    index("bank_transactions_account_date").on(t.bankAccountId, t.bookingDate),
    index("bank_transactions_counterparty_name_trgm_idx").using("gin", sql`haben_unaccent(${t.counterpartyName}) gin_trgm_ops`),
    index("bank_transactions_purpose_trgm_idx").using("gin", sql`haben_unaccent(${t.purpose}) gin_trgm_ops`),
    // Feldsuche in der Vergleichsform (#3447), Ausdruck aus volltext.ts
    index("bank_transactions_counterparty_name_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.counterpartyName)} gin_trgm_ops`),
    index("bank_transactions_purpose_suchform_trgm_idx").using("gin", sql`${suchformSpalte(t.purpose)} gin_trgm_ops`),
    index("bank_transactions_counterparty_iban_trgm_idx").using("gin", sql`haben_unaccent(${t.counterpartyIban}) gin_trgm_ops`),
    index("bank_transactions_amount_search_idx").on(t.amount),
    index("bank_transactions_booking_date_search_idx").on(t.bookingDate),
  ],
);

/**
 * Quellenbindung des Importvertrags (#306): Konto und Kennung beim Anbieter. Eine neue Verbindung oder erneute Zustimmung
 * mit derselben Kennung findet dieselbe Bindung, es entsteht kein zweites logisches Konto. Nur anhängen.
 */
export const importSources = pgTable(
  "import_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bankAccountId: uuid("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id),
    provider: text("provider").notNull(),
    /** Enable Banking: `identification_hash` des Kontos */
    externalAccountId: text("external_account_id").notNull(),
    accountKind: text("account_kind", { enum: ["bank", "psp"] }).notNull(),
    /** Erster Tag, den diese Quelle liefert; davor decken Dateien oder frühere Abrufe das Konto ab */
    cutoverDate: date("cutover_date", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("import_sources_identity").on(t.provider, t.externalAccountId), check("import_sources_kind", sql`${t.accountKind} in ('bank', 'psp')`)],
);

/** Die in einem Abruf schon vorhandenen Umsätze; neue verbindet bereits bank_transactions.import_id. */
export const bankImportTransactions = pgTable(
  "bank_import_transactions",
  {
    bankImportId: uuid("bank_import_id")
      .notNull()
      .references(() => bankImports.id),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
  },
  (t) => [primaryKey({ columns: [t.bankImportId, t.transactionId] }), index("bank_import_transactions_transaction").on(t.transactionId, t.bankImportId)],
);

/** Jede angenommene Lieferung des Importvertrags mit ihrem Prüfwert und dem Stand danach; nur anhängen */
export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => importSources.id),
    idempotencyKey: text("idempotency_key").notNull(),
    fetchId: text("fetch_id").notNull(),
    partIndex: integer("part_index").notNull(),
    partLast: boolean("part_last").notNull(),
    coverageFrom: date("coverage_from", { mode: "string" }).notNull(),
    coverageTo: date("coverage_to", { mode: "string" }).notNull(),
    /** Nicht übernommene Ereignisse, die den Zeitraum offen lassen, und der früheste offene Tag */
    blocking: integer("blocking").notNull(),
    openFrom: date("open_from", { mode: "string" }),
    /** `batchFingerprint`: Dieselbe Lieferung noch einmal liefert das bisherige Ergebnis, mit anderem Inhalt ist sie ein Konflikt */
    fingerprint: text("fingerprint").notNull(),
    /** Nachweis mehrfach vergebener Enable-Banking-Referenzen in dieser Lieferung. */
    ambiguousEntryReferences: text("ambiguous_entry_references").array(),
    bankImportId: uuid("bank_import_id")
      .notNull()
      .references(() => bankImports.id),
    /** Vollständig abgerufen bis einschließlich (`advanceCheckpoint`) nach dieser Lieferung */
    checkpoint: date("checkpoint", { mode: "string" }),
    complete: boolean("complete").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("import_batches_key").on(t.sourceId, t.idempotencyKey), index("import_batches_source_created").on(t.sourceId, t.createdAt)],
);

/** Verdacht zwischen zwei gespeicherten Umsätzen. Der Import legt nur offene Vermerke an. */
export const bankDuplicateReviews = pgTable(
  "bank_duplicate_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
    originalTransactionId: uuid("original_transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
    /** Von Hand geprüfte Dublette statt eines automatisch erzeugten Verdachts. */
    manual: boolean("manual").notNull().default(false),
    decision: text("decision", { enum: ["pending", "duplicate", "distinct"] })
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bank_duplicate_reviews_pair")
      .on(sql`least(${t.transactionId}, ${t.originalTransactionId})`, sql`greatest(${t.transactionId}, ${t.originalTransactionId})`)
      .where(sql`not ${t.manual}`),
    // Nach einer Rücknahme kann die manuelle Entscheidung in Gegenrichtung erfolgen.
    uniqueIndex("bank_duplicate_reviews_manual_pair").on(t.transactionId, t.originalTransactionId).where(sql`${t.manual}`),
    index("bank_duplicate_reviews_transaction").on(t.transactionId),
    check("bank_duplicate_reviews_distinct_rows", sql`${t.transactionId} <> ${t.originalTransactionId}`),
    check("bank_duplicate_reviews_decision", sql`${t.decision} in ('pending', 'duplicate', 'distinct')`),
  ],
);

/** Entscheidung oder Gegenzeile zu einem Verdacht. Die Umsätze bleiben gesperrt. */
export const bankDuplicateDecisions = pgTable(
  "bank_duplicate_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => bankDuplicateReviews.id),
    decision: text("decision", { enum: ["pending", "duplicate", "distinct"] }).notNull(),
    reversesId: uuid("reverses_id").references((): AnyPgColumn => bankDuplicateDecisions.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bank_duplicate_decisions_review").on(t.reviewId),
    uniqueIndex("bank_duplicate_decisions_reversal").on(t.reversesId),
    check(
      "bank_duplicate_decisions_kind",
      sql`(${t.decision} in ('duplicate', 'distinct') and ${t.reversesId} is null) or (${t.decision} = 'pending' and ${t.reversesId} is not null)`,
    ),
  ],
);

/** Abschluss der einmaligen Bestandsprüfung, auch wenn kein Verdacht gefunden wurde. */
export const bankDuplicateCheck = pgTable(
  "bank_duplicate_check",
  { id: integer("id").primaryKey(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow() },
  (t) => [check("bank_duplicate_check_single", sql`${t.id} = 1`)],
);

/**
 * Quellenidentität: Jede übernommene Bewegung mit ihrem buchungsrelevanten Kern und dem Umsatz, den sie in Haben ergibt.
 * Daran erkennt Haben sie in späteren Lieferungen wieder; ein anderer Kern ist ein Konflikt. Nur anhängen.
 */
export const importMovements = pgTable(
  "import_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => importSources.id),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => importBatches.id),
    sourceEventId: text("source_event_id").notNull(),
    component: text("component", { enum: ["main", "fee"] }).notNull(),
    kind: text("kind").notNull(),
    bookingDate: date("booking_date", { mode: "string" }).notNull(),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    currency: text("currency").notNull(),
    /** Prüfwert aller Angaben der ersten Lieferung (`knownMovement`) */
    details: text("details").notNull(),
    /**
     * Referenzen der ersten Lieferung (Anbieterreferenz, Ereigniscode, EndToEndId, Bezug bei Erstattung und Rückbelastung,
     * Auszahlung, Bestellung), wie geliefert (#306). Leer bei Bewegungen, die vor dieser Spalte übernommen wurden.
     */
    refs: jsonb("refs").$type<ImportMovement["references"]>(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("import_movements_identity").on(t.sourceId, t.sourceEventId, t.component),
    uniqueIndex("import_movements_transaction").on(t.transactionId),
    check("import_movements_component", sql`${t.component} in ('main', 'fee')`),
  ],
);

/**
 * Konflikt des Importvertrags (#306, 3b): Die Bank liefert eine schon übernommene Bewegung mit anderem Kern (Betrag,
 * Währung, Buchungstag oder Art). Haben hält den gelieferten Kern und den Umsatz fest, den der Abruf daraus angelegt
 * hätte, bis der Nutzer ihn klärt (`import_resolutions`). Je Bewegung und geliefertem Kern ein Eintrag; nur anhängen.
 */
export const importConflicts = pgTable(
  "import_conflicts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Die zuerst übernommene Bewegung; sie nennt Quelle, Ereignis, Komponente und den bisherigen Umsatz */
    movementId: uuid("movement_id")
      .notNull()
      .references(() => importMovements.id),
    kind: text("kind").notNull(),
    bookingDate: date("booking_date", { mode: "string" }).notNull(),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    currency: text("currency").notNull(),
    /** Prüfwert aller gelieferten Angaben (`knownMovement`) */
    details: text("details").notNull(),
    /** Der Umsatz, wie ihn der Abruf angelegt hätte; „Als weiteren Umsatz übernehmen“ legt genau diesen an */
    transaction: jsonb("transaction").$type<ParsedTransaction>().notNull(),
    /** Der abgelehnte Abruf im Importprotokoll, der den Konflikt zuerst gemeldet hat */
    bankImportId: uuid("bank_import_id")
      .notNull()
      .references(() => bankImports.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("import_conflicts_core").on(t.movementId, t.kind, t.bookingDate, t.amount, t.currency)],
);

/**
 * Entscheidung zu einem Konflikt (#306, 3b), genau eine je Konflikt; nur anhängen. „keep“: Der gelieferte Kern gilt
 * künftig als bekannt, der bisherige Umsatz bleibt allein. „add“: Haben hat den gelieferten Umsatz zusätzlich angelegt
 * (`transaction_id`); der bisherige bleibt mit seinen Zuordnungen stehen und zeigt einen Hinweis auf den neuen.
 */
export const importResolutions = pgTable(
  "import_resolutions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conflictId: uuid("conflict_id")
      .notNull()
      .references(() => importConflicts.id),
    decision: text("decision", { enum: ["keep", "add"] }).notNull(),
    transactionId: uuid("transaction_id").references(() => bankTransactions.id),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("import_resolutions_conflict").on(t.conflictId),
    uniqueIndex("import_resolutions_transaction").on(t.transactionId),
    check("import_resolutions_decision", sql`${t.decision} in ('keep', 'add')`),
    check("import_resolutions_transaction", sql`(${t.decision} = 'add') = (${t.transactionId} is not null)`),
  ],
);

/**
 * Ein Umsatz auf einem privaten Konto, für den es dort keine Buchungsart gibt (#1088): Er bleibt ungebucht, zählt nicht
 * als offener Posten und steht als „privat, kein Betriebsvorgang" in der Liste. Die Markierung steht neben dem Umsatz,
 * weil `bank_transactions` anhängend ist; eine Buchung entsteht dabei nicht.
 */
export const bankPrivateMarks = pgTable("bank_private_marks", {
  transactionId: uuid("transaction_id")
    .primaryKey()
    .references(() => bankTransactions.id),
  note: text("note").notNull().default(""),
  markedAt: timestamp("marked_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Erzeugte SEPA-Überweisungsdateien (pain.001) für offene Belege, nur anhängen. Gebucht wird dabei nichts: Bezahlt ist
 * ein Beleg erst, wenn der Bankabgleich die Abbuchung zuordnet.
 */
export const sepaTransfers = pgTable("sepa_transfers", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankAccountId: uuid("bank_account_id")
    .notNull()
    .references(() => bankAccounts.id),
  /** MsgId der Datei, zugleich Dateiname */
  messageId: text("message_id").notNull().unique(),
  executionDate: date("execution_date", { mode: "string" }).notNull(),
  numberOfTransactions: integer("number_of_transactions").notNull(),
  controlSum: bigint("control_sum", { mode: "number" }).$type<Cents>().notNull(),
  /** Die Datei, wie sie heruntergeladen wurde */
  xml: text("xml").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Eine Überweisung der Datei je Beleg; die EndToEndId findet der Bankabgleich im Kontoauszug wieder */
export const sepaTransferItems = pgTable(
  "sepa_transfer_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => sepaTransfers.id),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id),
    endToEndId: text("end_to_end_id").notNull().unique(),
    /** Überwiesener Betrag nach Skonto */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    /** Abgezogenes Skonto; 0 ohne */
    skonto: bigint("skonto", { mode: "number" }).$type<Cents>().notNull().default(0),
    creditorName: text("creditor_name").notNull(),
    creditorIban: text("creditor_iban").notNull(),
    remittance: text("remittance").notNull(),
  },
  (t) => [index("sepa_transfer_items_document").on(t.documentId), check("sepa_transfer_items_amount", sql`${t.amount} > 0 and ${t.skonto} >= 0`)],
);

/** Erzeugte Lastschriftdateien (pain.008, #445) mit Gläubigerkonto, Anzahl, Summe und XML; nur anhängen */
export const sepaDirectDebits = pgTable("sepa_direct_debits", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankAccountId: uuid("bank_account_id")
    .notNull()
    .references(() => bankAccounts.id),
  /** MsgId der Datei, zugleich Dateiname */
  messageId: text("message_id").notNull().unique(),
  numberOfTransactions: integer("number_of_transactions").notNull(),
  controlSum: bigint("control_sum", { mode: "number" }).$type<Cents>().notNull(),
  /** Die Datei, wie sie heruntergeladen wurde */
  xml: text("xml").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Eine Lastschrift der Datei je Rechnung: Mandat, Sequenz, Fälligkeit und Sammler (PmtInfId). Die Bank schreibt jeden
 * Sammler als eine Summe gut; der Bankabgleich teilt sie über diese Zeilen auf die Rechnungen auf. Zählt als Einzug für
 * den Verfall des Mandats nach 36 Monaten.
 */
export const sepaDirectDebitItems = pgTable(
  "sepa_direct_debit_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    directDebitId: uuid("direct_debit_id")
      .notNull()
      .references(() => sepaDirectDebits.id),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => sepaMandates.id),
    paymentInfoId: text("payment_info_id").notNull(),
    endToEndId: text("end_to_end_id").notNull().unique(),
    scheme: text("scheme", { enum: ["CORE", "B2B"] }).notNull(),
    sequence: text("sequence", { enum: ["FRST", "RCUR"] }).notNull(),
    collectionDate: date("collection_date", { mode: "string" }).notNull(),
    /** Eingezogener Betrag */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    debtorName: text("debtor_name").notNull(),
    debtorIban: text("debtor_iban").notNull(),
    remittance: text("remittance").notNull(),
  },
  (t) => [
    index("sepa_direct_debit_items_invoice").on(t.invoiceId),
    index("sepa_direct_debit_items_mandate").on(t.mandateId),
    index("sepa_direct_debit_items_payment_info").on(t.paymentInfoId),
    check("sepa_direct_debit_items_amount", sql`${t.amount} > 0`),
    check("sepa_direct_debit_items_scheme", sql`${t.scheme} in ('CORE', 'B2B')`),
    check("sepa_direct_debit_items_sequence", sql`${t.sequence} in ('FRST', 'RCUR')`),
  ],
);

/**
 * Entscheidung je Beleg, welche IBAN gilt, wenn die E-Rechnung (BT-84) eine andere nennt als der Kontakt (#410): die
 * des Kontakts oder die der E-Rechnung nur für diesen Beleg; hat der Kontakt keine IBAN, die Bestätigung der IBAN aus der
 * E-Rechnung (kontakt_iban leer). Gilt nur für genau dieses Paar; ändert sich eine der
 * beiden, ist neu zu entscheiden. Nur anhängbar, auch nach dem Buchen (Trigger in drizzle/); die jüngste gilt.
 */
export const documentIbanDecisions = pgTable(
  "document_iban_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id),
    /** IBAN im Kontakt beim Entscheiden, ohne Leerzeichen; null = Kontakt ohne IBAN, die der E-Rechnung bestätigt */
    kontaktIban: text("kontakt_iban"),
    /** IBAN aus der E-Rechnung, ohne Leerzeichen */
    rechnungsIban: text("rechnungs_iban").notNull(),
    wahl: text("wahl", { enum: ["kontakt", "e-rechnung"] }).notNull(),
    /** Wer entschieden hat (Benutzer-ID wie im Audit-Log) */
    decidedBy: text("decided_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("document_iban_decisions_document").on(t.documentId),
    check("document_iban_decisions_wahl", sql`${t.wahl} in ('kontakt', 'e-rechnung')`),
    check("document_iban_decisions_abweichend", sql`${t.kontaktIban} is null or ${t.kontaktIban} <> ${t.rechnungsIban}`),
    // Ohne IBAN im Kontakt gibt es nur die Bestätigung der IBAN aus der E-Rechnung
    check("document_iban_decisions_bestaetigt", sql`${t.kontaktIban} is not null or ${t.wahl} = 'e-rechnung'`),
  ],
);

export const allocationKindEnum = pgEnum("allocation_kind", [
  "invoice",
  "document",
  "privat",
  "geldtransit",
  "ustVorauszahlung",
  "gebuehren",
  "mahnerloes",
  "kursdifferenz",
  "kapest",
  "sondervorauszahlung",
  // Zahlungen aus der Lohnabrechnung (docs/lohn-plan.md, PR 4)
  "lohn",
  "lohnsteuer",
  "sozialversicherung",
  // Steuerzahlungen mit Steuerart, Bezugsjahr und Teil; betriebliche Zinserträge (Roadmap Platz 13)
  "steuer",
  "zinsertrag",
  // Auszahlung, Tilgung, Zinsen und Gebühren eines Darlehens (loans)
  "darlehen",
  // Direkt auf eine Einnahme- oder Ausgabekategorie mit Steuersatz (Roadmap Platz 1, #324)
  "kategorie",
  // Private Spende vom Geschäftskonto auf das Privatkonto „Zuwendungen, Spenden“ (Einzelunternehmen)
  "spende",
  // Aufladung eines Guthabens: Ausgabe ohne Vorsteuer auf eine Pflicht-Kostenkategorie (#1356)
  "aufladung",
  // An Lieferanten gezahlte Mahngebühren und Verzugszinsen: Aufwand ohne Vorsteuer (#610)
  "mahngebuehrGezahlt",
  "verzugszinsGezahlt",
  // Überzahlung eines Kunden auf Durchlaufende Posten und ihre Rückzahlung (#2333)
  "ueberzahlung",
]);

/**
 * Darlehen, die das Unternehmen aufgenommen hat (packages/core/src/darlehen.ts): Geber und Restlaufzeit bestimmen das
 * Konto, der Zweck das Zinskonto. Ein laufendes Darlehen bringt seine Restschuld zum Stichtag mit. Nach der ersten
 * Zuordnung sind die Grundlagen fest (Trigger), nur der Name bleibt änderbar.
 */
export const loans = pgTable(
  "loans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    lender: text("lender", { enum: DARLEHENSGEBER_KEYS }).notNull(),
    term: text("term", { enum: DARLEHEN_LAUFZEIT_KEYS }).notNull(),
    purpose: text("purpose", { enum: DARLEHEN_ZWECK_KEYS }).notNull(),
    /** Restschuld eines übernommenen Darlehens am Stichtag; 0 bei einem neuen */
    openingBalance: bigint("opening_balance", { mode: "number" }).$type<Cents>().notNull().default(0),
    openingDate: date("opening_date", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("loans_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`)],
);

/**
 * Zuordnung eines Bankumsatzes (ganz oder teilweise) zu Rechnung, Beleg oder einer Buchung ohne Beleg.
 * Nur anhängen; aufgehoben wird per Gegenzeile mit negativem Betrag (reversesId).
 */
export const allocations = pgTable(
  "allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
    kind: allocationKindEnum("kind").notNull(),
    /**
     * Wirktag der Aufhebung oder Wiederzuordnung; leer heißt Buchungsdatum des Umsatzes. Journal und Nebenbücher
     * buchen beide an diesem Tag, auch wenn der Umsatz Monate älter ist (#782, #1454).
     */
    date: date("date", { mode: "string" }),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    documentId: uuid("document_id").references(() => documents.id),
    /** Mit dem Vorzeichen des Umsatzes; Teile einer Aufteilung auch mit umgekehrtem (z. B. Gebühr in einer Auszahlung) */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    /** Teile einer Aufteilung (Splitbuchung) tragen dieselbe ID und werden nur zusammen aufgehoben */
    splitId: uuid("split_id"),
    reversesId: uuid("reverses_id"),
    /** Ursprüngliche Zuordnung. Die Wiederzuordnung übernimmt den Tag ihrer Aufhebung. */
    reassignsId: uuid("reassigns_id"),
    /**
     * Rechnung: Netto und Steuer je Satz, wie gebucht (settlementTaxShares). Voranmeldung und EÜR lesen diese Werte, damit
     * alle Zahlungen zusammen genau die Steuer der Rechnung ergeben. Ältere Zuordnungen ohne: aus dem Betrag gerechnet.
     */
    taxShares: jsonb("tax_shares").$type<TaxShare[]>(),
    /** Rechnung, für die taxShares gerechnet sind; hängt die Zuordnung woanders, gilt der Anteil nicht (recordedTaxShares) */
    taxSharesInvoiceId: uuid("tax_shares_invoice_id"),
    /**
     * Nur bei „Umsatzsteuer an das Finanzamt“: die Voranmeldung, deren Zahllast bzw. Erstattung die Zahlung betrifft
     * (offener Posten). Gebucht wird wie ohne Bezug; ältere Zuordnungen haben keinen.
     */
    vatReturnId: uuid("vat_return_id").references(() => vatReturns.id),
    /**
     * Nur bei Steuerzahlungen (kind „steuer“): Steuerart, Bezugsjahr und Teil (Steuer oder Nebenleistung), siehe
     * packages/core/src/steuerzahlung.ts. Mit der Zeile gesperrt und versiegelt; die Gegenzeile trägt dieselben Angaben.
     */
    taxType: text("tax_type", { enum: STEUERART_KEYS }),
    taxYear: integer("tax_year"),
    taxItem: text("tax_item", { enum: STEUER_POSTEN_KEYS }),
    /** Nur bei Darlehen (kind „darlehen“): das Darlehen und der Teil (Auszahlung, Tilgung, Zinsen, Gebühren) */
    loanId: uuid("loan_id").references(() => loans.id),
    loanPart: text("loan_part", { enum: DARLEHEN_TEIL_KEYS }),
    /**
     * Nur bei „Direkt buchen“ auf eine Kategorie (kind „kategorie“): Einnahme- oder Ausgabekategorie und Steuersatz in
     * Basispunkten, siehe packages/core/src/direkt-kategorie.ts. Voranmeldung und EÜR lesen sie von hier; die Gegenzeile
     * trägt dieselben Angaben. Kein Enum: Die Ausgabekategorien wachsen, gebuchte Werte bleiben gültig.
     */
    category: text("category").$type<DirektKategorie>(),
    taxRate: integer("tax_rate").$type<BasisPoints>(),
    /** Bei steuerfreien Direkteinnahmen zählt die ausgeführte Leistung für Kz 48. */
    serviceDate: date("service_date", { mode: "string" }),
    /** Strukturierte Befreiung und Einordnung des Hilfsumsatzes für den Gesamtumsatz nach § 19 Abs. 2 UStG. */
    taxExemption: jsonb("tax_exemption").$type<{ provision: Section4Provision; ancillary: boolean | null }>(),
    /**
     * Nur bei „Direkt buchen“ auf eine Kategorie (#270): das eigene Aufwandskonto, dessen Nummer die Aufwandszeile trägt.
     * Leer heißt Konto der Kategorie. Die Aufladung trägt keines, Einnahmen auch nicht (CHECK allocations_kategorie);
     * ohne Kaskade, weil ein verwendetes Konto nur archiviert wird (deleteOwnAccount prüft diese Spalte).
     */
    ownAccountId: uuid("own_account_id").references(() => ownAccounts.id),
    /**
     * Rücklastschrift (#445): die zurückgegebene Lastschrift. Die Zuordnung auf die Rechnung ist dann negativ und öffnet
     * sie wieder; die Gegenzeile beim Aufheben trägt denselben Bezug. Nur an Zuordnungen auf eine Rechnung.
     */
    directDebitItemId: uuid("direct_debit_item_id").references((): AnyPgColumn => sepaDirectDebitItems.id),
    /**
     * Rückzahlung einer Überzahlung (#2333): die Zuordnung, mit der der Kunde zu viel gezahlt hat (kind „ueberzahlung“,
     * Eingang). Die Gegenzeile beim Aufheben trägt denselben Bezug; die Überzahlung selbst trägt keinen.
     */
    overpaymentId: uuid("overpayment_id").references((): AnyPgColumn => allocations.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Als Text verglichen wie allocations_tax: Ohne Bezug ist sie die Überzahlung (Eingang), mit Bezug die Rückzahlung (Ausgang)
    check(
      "allocations_overpayment",
      sql`case when ${t.kind}::text = 'ueberzahlung' then ${t.reversesId} is not null or (${t.amount} > 0) = (${t.overpaymentId} is null) else ${t.overpaymentId} is null end`,
    ),
    index("allocations_overpayment").on(t.overpaymentId),
    check("allocations_direct_debit", sql`${t.directDebitItemId} is null or ${t.kind}::text = 'invoice'`),
    index("allocations_direct_debit").on(t.directDebitItemId),
    check("allocations_target", sql`(${t.kind} <> 'invoice' or ${t.invoiceId} is not null) and (${t.kind} <> 'document' or ${t.documentId} is not null)`),
    // Als Text verglichen: Ein neuer Wert des Enums ist in der Transaktion, die ihn anlegt, noch nicht verwendbar
    check(
      "allocations_tax",
      sql`case when ${t.kind}::text = 'steuer' then ${t.taxType} is not null and ${t.taxYear} is not null and ${t.taxItem} is not null else ${t.taxType} is null and ${t.taxYear} is null and ${t.taxItem} is null end`,
    ),
    check("allocations_vat_return_kind", sql`${t.vatReturnId} is null or ${t.kind} = 'ustVorauszahlung'`),
    // Eine Aufladung trägt wie die Direktbuchung auf eine Kategorie ihre Pflicht-Kostenkategorie (#1356); ein eigenes
    // Aufwandskonto (#270) gibt es nur an „kategorie“, nie an einer Aufladung oder einer anderen Art
    check(
      "allocations_kategorie",
      sql`(case when ${t.kind}::text in ('kategorie', 'aufladung') then ${t.category} is not null and ${t.taxRate} is not null else ${t.category} is null and ${t.taxRate} is null end) and (${t.ownAccountId} is null or ${t.kind}::text = 'kategorie')`,
    ),
    check(
      "allocations_tax_exemption",
      sql`case when ${t.kind}::text = 'kategorie' and ${t.category} = 'steuerfrei' then
        ${t.taxRate} is not distinct from 0 and ${t.serviceDate} is not null
        and jsonb_typeof(${t.taxExemption}->'provision'->'number') is not distinct from 'string'
        and coalesce(jsonb_typeof(${t.taxExemption}->'ancillary') in ('boolean', 'null'), false)
      else ${t.serviceDate} is null and ${t.taxExemption} is null end`,
    ),
    check(
      "allocations_loan",
      sql`case when ${t.kind}::text = 'darlehen' then ${t.loanId} is not null and ${t.loanPart} is not null else ${t.loanId} is null and ${t.loanPart} is null end`,
    ),
    index("allocations_loan").on(t.loanId),
    index("allocations_vat_return").on(t.vatReturnId),
    index("allocations_transaction").on(t.transactionId),
    index("allocations_service_date").on(t.serviceDate).where(sql`${t.serviceDate} is not null and ${t.reversesId} is null`),
    index("allocations_invoice").on(t.invoiceId),
    index("allocations_document").on(t.documentId),
    index("allocations_split").on(t.splitId),
    index("allocations_reassigns").on(t.reassignsId),
    check("allocations_reassignment", sql`${t.reassignsId} is null or (${t.reversesId} is null and ${t.date} is not null and ${t.reassignsId} <> ${t.id})`),
    foreignKey({ name: "allocations_reassigns_fk", columns: [t.reassignsId], foreignColumns: [t.id] }),
    foreignKey({ name: "allocations_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
  ],
);

/** Externe Abrechnungen einer steuerfreien Direktbuchung. Nur anhängen, auch nach Aufhebung bleibt der Bezug zum Original. */
export const allocationFiles = pgTable(
  "allocation_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    allocationId: uuid("allocation_id")
      .notNull()
      .references(() => allocations.id),
    filename: text("filename").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("allocation_files_unique").on(t.allocationId, t.sha256), index("allocation_files_sha256").on(t.sha256)],
);

/**
 * Verrechnung zweier gegenläufiger Umsätze desselben Kontos, die sich aufheben (#457), etwa +1,00 € und −1,00 € einer
 * Kartenprüfung. Beide gelten danach als erledigt, ohne Buchung und ohne Wirkung auf Voranmeldung und EÜR; die Umsätze
 * selbst bleiben unverändert. Nur anhängen; aufgehoben wird per Gegenzeile (reversesId) mit denselben Umsätzen. Der
 * Trigger in drizzle/ prüft Summe null, dasselbe Konto, keine Zuordnung und höchstens eine gültige Verrechnung je Umsatz.
 */
export const bankNeutralizations = pgTable(
  "bank_neutralizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
    counterTransactionId: uuid("counter_transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
    /** Begründung, etwa „PayPal-Autorisierung mit automatischer Rückbuchung“; Pflicht bei der Verrechnung, bei der Gegenzeile frei */
    note: text("note").notNull().default(""),
    reversesId: uuid("reverses_id"),
    /** Wer verrechnet bzw. aufgehoben hat (Benutzer-ID wie im Audit-Log) */
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("bank_neutralizations_two", sql`${t.transactionId} <> ${t.counterTransactionId}`),
    check("bank_neutralizations_note", sql`${t.reversesId} is not null or length(btrim(${t.note})) > 0`),
    index("bank_neutralizations_transaction").on(t.transactionId),
    index("bank_neutralizations_counter").on(t.counterTransactionId),
    uniqueIndex("bank_neutralizations_reverses").on(t.reversesId),
    foreignKey({ name: "bank_neutralizations_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
  ],
);

/**
 * Umsätze von Hand (#1867): eine Zeile je eingetragenem Umsatz und je Gegenzeile eines Stornos. Der Umsatz selbst steht wie
 * jeder andere in bank_transactions, mit einem eigenen Import im Format „hand“. Nur anhängen; die Fundstelle auf dem
 * Kontoauszug steht in bank_manual_entry_references.
 */
export const bankManualEntries = pgTable(
  "bank_manual_entries",
  {
    /** Vergibt die Oberfläche: Ein zweiter Klick auf „Eintragen“ findet den schon angelegten Umsatz */
    id: uuid("id").primaryKey().defaultRandom(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => bankTransactions.id),
    /** Nur die Gegenzeile eines Stornos: der stornierte Eintrag */
    reversesId: uuid("reverses_id"),
    /** Wer eingetragen hat (Benutzer-ID wie im Audit-Log) */
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bank_manual_entries_transaction").on(t.transactionId),
    uniqueIndex("bank_manual_entries_reverses").on(t.reversesId),
    foreignKey({ name: "bank_manual_entries_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
  ],
);

/**
 * Fundstelle eines Umsatzes von Hand auf dem Kontoauszug, etwa „Auszug 3/2027, Blatt 2, Position 5“: ordnet Beleg und
 * Umsatz einander zu; bei vielen Umsätzen reicht die Nummer des Auszugs allein in der Regel nicht (GoBD,
 * BMF-Schreiben vom 28.11.2019, Rz. 71 bis 74).
 * Nur anhängen: Jeder Nachtrag ist eine Zeile, es gilt die letzte; eine leere nimmt die Fundstelle zurück.
 */
export const bankManualEntryReferences = pgTable(
  "bank_manual_entry_references",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => bankManualEntries.id),
    reference: text("reference").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bank_manual_entry_references_entry").on(t.entryId, t.createdAt),
    check("bank_manual_entry_references_reference", sql`length(${t.reference}) <= 200`),
  ],
);

/**
 * Ausbuchung des Rests einer Rechnung oder eines Belegs (§ 17 UStG): gewährtes Skonto, Forderungsausfall,
 * erhaltenes Skonto. Zählt wie eine Zahlung zum Erledigten (Vorzeichen wie eine Zahlung: Rechnung positiv,
 * Beleg negativ), bewegt aber kein Geld. Nur anhängen; aufgehoben wird per Gegenzeile (reversesId).
 */
export const writeOffs = pgTable(
  "write_offs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ["skonto", "forderungsausfall", "skontoErhalten", "kursdifferenz"] }).notNull(),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    documentId: uuid("document_id").references(() => documents.id),
    date: date("date", { mode: "string" }).notNull(),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    /** Zahlung, mit der zusammen ausgebucht wurde (Rest als Skonto); wird mit deren Zuordnung aufgehoben */
    transactionId: uuid("transaction_id").references(() => bankTransactions.id),
    /** Ebenso bei einer Bareinnahme: die Zeile im Kassenbuch; wird mit deren Storno aufgehoben */
    cashEntryId: uuid("cash_entry_id").references(() => cashEntries.id),
    reversesId: uuid("reverses_id"),
    /** Rechnung: Netto und Steuer je Satz, wie gebucht, und für welche Rechnung (wie bei allocations) */
    taxShares: jsonb("tax_shares").$type<TaxShare[]>(),
    taxSharesInvoiceId: uuid("tax_shares_invoice_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "write_offs_target",
      sql`(${t.kind} = 'skontoErhalten' and ${t.documentId} is not null and ${t.invoiceId} is null) or (${t.kind} in ('skonto', 'forderungsausfall') and ${t.invoiceId} is not null and ${t.documentId} is null) or (${t.kind} = 'kursdifferenz' and (${t.invoiceId} is null) <> (${t.documentId} is null) and ${t.transactionId} is not null)`,
    ),
    index("write_offs_invoice").on(t.invoiceId),
    index("write_offs_document").on(t.documentId),
    index("write_offs_transaction").on(t.transactionId),
    index("write_offs_cash_entry").on(t.cashEntryId),
    check("write_offs_payment", sql`${t.transactionId} is null or ${t.cashEntryId} is null`),
    foreignKey({ name: "write_offs_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
  ],
);

/**
 * Verrechnung zweier Eingangsbelege ohne Zahlung: eine Gutschrift des Lieferanten gleicht eine
 * Rechnung aus (#274). Wie bank_neutralizations bewegt sie kein Geld und erfindet keinen Bankumsatz;
 * festgehalten wird nur, dass sich zwei offene Posten gegenseitig erledigen. Je Verrechnung zwei
 * Zeilen, damit jede Seite für sich als erledigt zählt: die eine mit negativem Betrag beim Beleg,
 * die andere mit positivem beim Gegenbeleg. Nur anhängen, aufgehoben wird per Gegenzeile.
 */
export const documentSettlements = pgTable(
  "document_settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Beleg, dessen offener Betrag sich mit dieser Zeile ändert */
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id),
    /** Beleg, gegen den verrechnet wird */
    counterDocumentId: uuid("counter_document_id")
      .notNull()
      .references(() => documents.id),
    /**
     * Kennung des Paars: beide Zeilen einer Verrechnung tragen dieselbe. Die Aufhebung findet damit genau dieses Paar,
     * auch wenn zwischen denselben Belegen mehrfach derselbe Betrag verrechnet wurde; die Gegenzeilen einer Aufhebung
     * bilden ein neues Paar.
     */
    settlementId: uuid("settlement_id").notNull().defaultRandom(),
    date: date("date", { mode: "string" }).notNull(),
    /** Vorzeichen wie eine Zahlung: negativ beim Beleg, positiv bei der Gutschrift */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    note: text("note").notNull().default(""),
    reversesId: uuid("reverses_id"),
    /** Wer verrechnet bzw. aufgehoben hat (Benutzer-ID wie im Audit-Log) */
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("document_settlements_two", sql`${t.documentId} <> ${t.counterDocumentId}`),
    check("document_settlements_amount", sql`${t.amount} <> 0`),
    index("document_settlements_document").on(t.documentId),
    index("document_settlements_counter").on(t.counterDocumentId),
    index("document_settlements_settlement").on(t.settlementId),
    /** Je Paar höchstens eine Zeile pro Beleg: genau zwei Zeilen, eine je Seite */
    uniqueIndex("document_settlements_settlement_document").on(t.settlementId, t.documentId),
    uniqueIndex("document_settlements_reverses").on(t.reversesId),
    foreignKey({ name: "document_settlements_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
  ],
);

/**
 * Verrechnung einer Ausgangsrechnung mit ihrer Kundenkorrektur ohne Zahlung (#877, zweite Stufe aus #274): Die Korrektur
 * mindert die Forderung, der Belegbetrag bleibt stehen. Aufbau wie document_settlements: je Verrechnung zwei Zeilen mit
 * gemeinsamer settlement_id, damit jede Seite für sich als erledigt zählt; aufgehoben wird per Gegenzeilpaar. Betrag mit
 * dem Vorzeichen einer Zahlung: positiv bei der Rechnung, deren offener Rest sinkt, negativ bei der Korrektur, deren
 * Guthaben sich abbaut. Nur anhängen.
 */
export const invoiceSettlements = pgTable(
  "invoice_settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Rechnung oder Korrektur, deren offener Betrag sich mit dieser Zeile ändert */
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    /** Die andere Seite der Verrechnung */
    counterInvoiceId: uuid("counter_invoice_id")
      .notNull()
      .references(() => invoices.id),
    /** Kennung des Paars: beide Zeilen einer Verrechnung tragen dieselbe, die Gegenzeilen ein neues Paar */
    settlementId: uuid("settlement_id").notNull().defaultRandom(),
    date: date("date", { mode: "string" }).notNull(),
    /** Vorzeichen wie eine Zahlung: positiv bei der Rechnung, negativ bei der Korrektur */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    note: text("note").notNull().default(""),
    reversesId: uuid("reverses_id"),
    /** Wer verrechnet bzw. aufgehoben hat (Benutzer-ID wie im Audit-Log) */
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("invoice_settlements_two", sql`${t.invoiceId} <> ${t.counterInvoiceId}`),
    check("invoice_settlements_amount", sql`${t.amount} <> 0`),
    index("invoice_settlements_invoice").on(t.invoiceId),
    index("invoice_settlements_counter").on(t.counterInvoiceId),
    index("invoice_settlements_settlement").on(t.settlementId),
    /** Je Paar höchstens eine Zeile pro Rechnung: genau zwei Zeilen, eine je Seite */
    uniqueIndex("invoice_settlements_settlement_invoice").on(t.settlementId, t.invoiceId),
    uniqueIndex("invoice_settlements_reverses").on(t.reversesId),
    foreignKey({ name: "invoice_settlements_reverses_fk", columns: [t.reversesId], foreignColumns: [t.id] }),
  ],
);

/**
 * Umsatzsteuer-Umrechnungskurse (§ 16 Abs. 6 UStG) je Währung und Monat: 1 EUR = rate. Abgerufen vom BMF oder von Hand
 * eingetragen. Belege und Rechnungen speichern den verwendeten Kurs selbst; ein später geänderter Kurs ändert sie nicht.
 */
export const exchangeRates = pgTable(
  "exchange_rates",
  {
    currency: text("currency").notNull(),
    /** JJJJ-MM */
    month: text("month").notNull(),
    rate: numeric("rate", { precision: 12, scale: 6 }).notNull(),
    source: text("source", { enum: ["bmf", "manuell"] }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.currency, t.month] }),
    check("exchange_rates_currency", sql`${t.currency} ~ '^[A-Z]{3}$' and ${t.currency} <> 'EUR'`),
    check("exchange_rates_month", sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("exchange_rates_rate", sql`${t.rate} > 0`),
  ],
);

/**
 * Original-Exporte und Nachweise (DATEV, IDEA, ELSTER-Protokolle, Kontoauszüge) unverändert unter ihrem SHA-256.
 * Nur anhängen.
 */
export const archiveFiles = pgTable(
  "archive_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ["datev", "idea", "elster", "kontoauszug", "storebericht", "sonstiges"] }).notNull(),
    /** Geschäftsjahr, auf das sich die Datei bezieht */
    year: smallint("year"),
    filename: text("filename").notNull(),
    sha256: text("sha256").notNull().unique(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    note: text("note").notNull().default(""),
    /** Bei DATEV: Kopfzeile, Zeitraum und Warnungen des Parsers */
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("archive_files_year").on(t.year, t.kind)],
);

/**
 * Personenkonten, die ein DATEV-Export schon geschrieben hat (#327), je Kontakt und Rolle die erste Ausgabe. Nur anhängen;
 * ab hier ist die Nummer am Kontakt fest (Trigger in 0172), damit spätere Stapel dasselbe Konto tragen wie frühere.
 */
export const datevPersonenkonten = pgTable(
  "datev_personenkonten",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    rolle: text("rolle", { enum: ["debitor", "kreditor"] }).notNull(),
    nummer: integer("nummer").notNull(),
    /** Jahr des Stapels, in dem die Nummer zuerst stand */
    jahr: integer("jahr").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("datev_personenkonten_kontakt").on(t.contactId, t.rolle),
    uniqueIndex("datev_personenkonten_nummer").on(t.rolle, t.nummer),
    check("datev_personenkonten_rolle", sql`${t.rolle} in ('debitor', 'kreditor')`),
  ],
);

/**
 * Personenkonten, die kein Kontakt in Haben trägt und die Haben trotzdem nie vergibt (Refs #2315): Nummern gelöschter
 * Kontakte aus einem Umzug, unter denen die Steuerberatung noch Buchungen des alten Partners führt. Nur anhängen.
 */
export const reservedLedgerAccounts = pgTable(
  "reserved_ledger_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    role: text("role", { enum: ["debitor", "kreditor"] }).notNull(),
    number: integer("number").notNull(),
    /** Woher die Nummer kommt, etwa `sevdesk` */
    source: text("source").notNull(),
    /** Name des gelöschten Kontakts, soweit die Quelle ihn kennt */
    partnerName: text("partner_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("reserved_ledger_accounts_number").on(t.role, t.number),
    check("reserved_ledger_accounts_role", sql`${t.role} in ('debitor', 'kreditor')`),
  ],
);

/** Buchungen aus einem DATEV-Buchungsstapel, je Zeile unverändert. Nur anhängen. */
export const datevBookings = pgTable(
  "datev_bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileId: uuid("file_id")
      .notNull()
      .references(() => archiveFiles.id),
    /** Zeilennummer in der Originaldatei */
    row: integer("row").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    /** Immer positiv; die Richtung steht in side */
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    side: text("side", { enum: ["S", "H"] }).notNull(),
    currency: text("currency").notNull().default("EUR"),
    account: text("account").notNull(),
    contraAccount: text("contra_account").notNull(),
    buKey: text("bu_key").notNull().default(""),
    voucherField1: text("voucher_field1").notNull().default(""),
    voucherField2: text("voucher_field2").notNull().default(""),
    text: text("text").notNull().default(""),
    documentLink: text("document_link").notNull().default(""),
    raw: jsonb("raw").$type<Record<string, string>>().notNull(),
  },
  (t) => [uniqueIndex("datev_bookings_file_row").on(t.fileId, t.row), index("datev_bookings_date").on(t.date)],
);

/** App-Stores, deren Finanzberichte Haben abruft (Google Play Console, App Store Connect) */
export const STORES = ["googleplay", "appstore"] as const;
export type Store = (typeof STORES)[number];

/** Nicht geheime Angaben eines Store-Zugangs; das Geheimnis (Servicekonto-JSON bzw. .p8) steht nur in ciphertext */
export type StoreConfig = (
  | { store: "googleplay"; bucket: string; clientEmail: string }
  | { store: "appstore"; issuerId: string; keyId: string; vendorNumber: string }
) & {
  /** Kontakt der Store-Gesellschaft (Google Commerce Ltd, Apple Distribution International Ltd …) für die Rechnungsentwürfe */
  contactId?: string;
};

/**
 * Zugang zu den Finanzberichten eines App-Stores, eine Zeile je Store. Der Abruf legt die Berichte unverändert ins Archiv
 * (store_reports); fetch_from ist der älteste Berichtsmonat, den der nächste Abruf noch sucht.
 */
export const storeConnections = pgTable(
  "store_connections",
  {
    store: text("store", { enum: STORES }).primaryKey(),
    config: jsonb("config").$type<StoreConfig>().notNull(),
    /** Servicekonto-JSON (Google) bzw. privater Schlüssel .p8 (Apple), AES-256-GCM-verschlüsselt; bleibt aus dem Audit-Log */
    ciphertext: bytea("ciphertext").notNull(),
    /** Erster Berichtsmonat (Tag 1), den der Abruf noch sucht */
    fetchFrom: date("fetch_from").notNull(),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("store_connections_store", sql`${t.store} in ('googleplay', 'appstore')`),
    check("store_connections_config", sql`${t.config}->>'store' = ${t.store}`),
  ],
);

/**
 * Abgerufene Finanzberichte der App-Stores, je Store, Berichtsart, Monat und Teil genau einer; das Original liegt im
 * Archiv. Nur anhängen: Ein später geänderter Bericht desselben Monats ersetzt den ersten nicht.
 */
export const storeReports = pgTable(
  "store_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    store: text("store", { enum: STORES }).notNull(),
    /** earnings (Google Play, earnings_YYYYMM.zip) oder finance_detail (App Store Connect, FINANCE_DETAIL/Z1) */
    reportKind: text("report_kind", { enum: ["earnings", "finance_detail"] }).notNull(),
    /**
     * Teil des Monats: bei Google der Objektname im Bucket (ein Monat kann aus mehreren Dateien bestehen), bei Apple die
     * Berichtsregion (Z1)
     */
    part: text("part").notNull(),
    /** Berichtsmonat YYYY-MM; bei Apple die Fiskalperiode (Fiskaljahr-Periode, 2026-01 ist der Oktober 2025) */
    period: text("period").notNull(),
    sha256: text("sha256").notNull(),
    archiveFileId: uuid("archive_file_id")
      .notNull()
      .references(() => archiveFiles.id),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("store_reports_period").on(t.store, t.reportKind, t.period, t.part),
    check("store_reports_period_format", sql`${t.period} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check(
      "store_reports_kind",
      sql`(${t.store} = 'googleplay' and ${t.reportKind} = 'earnings') or (${t.store} = 'appstore' and ${t.reportKind} = 'finance_detail')`,
    ),
  ],
);

/**
 * Auszahlungen der App-Stores: Der Bankeingang wird als Geldtransit mit einem Auszahlungsumsatz im Konto des Stores
 * verbunden, den Haben dafür anlegt; covered nennt die Monatsumsätze (bank_reference), die damit bezahlt sind. Bei
 * Apple gleicht ein weiterer Umsatz die Kursdifferenz zwischen umgerechneten Monatsbeträgen und Zahlung aus. Nur anhängen.
 */
export const storePayouts = pgTable("store_payouts", {
  id: uuid("id").primaryKey().defaultRandom(),
  store: text("store", { enum: STORES }).notNull(),
  /** Eingang auf dem Bankkonto */
  bankTransactionId: uuid("bank_transaction_id")
    .notNull()
    .unique()
    .references(() => bankTransactions.id),
  /** Angelegte Auszahlung im Konto des Stores */
  payoutTransactionId: uuid("payout_transaction_id")
    .notNull()
    .unique()
    .references(() => bankTransactions.id),
  /** Angelegte Kursdifferenz im Konto des Stores; null ohne Differenz */
  differenceTransactionId: uuid("difference_transaction_id").references(() => bankTransactions.id),
  covered: text("covered").array().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** API-Schlüssel für Lexware Office, AES-256-GCM-verschlüsselt; eine Zeile */
export const lexofficeConnection = pgTable(
  "lexoffice_connection",
  {
    id: smallint("id").primaryKey().default(1),
    ciphertext: bytea("ciphertext").notNull(),
    organizationName: text("organization_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("lexoffice_connection_single_row", sql`${t.id} = 1`)],
);

/** API-Token für sevDesk, AES-256-GCM-verschlüsselt; eine Zeile */
export const sevdeskConnection = pgTable(
  "sevdesk_connection",
  {
    id: smallint("id").primaryKey().default(1),
    ciphertext: bytea("ciphertext").notNull(),
    /** "1.0" oder "2.0" (sevDesk-Update 2.0) */
    bookkeepingVersion: text("bookkeeping_version").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("sevdesk_connection_single_row", sql`${t.id} = 1`)],
);

/**
 * Zugang zur FastBill-API: Login-E-Mail und API-Schlüssel, der Schlüssel AES-256-GCM-verschlüsselt; eine Zeile.
 * callsPerHour ist die Stundengrenze des Tarifs (Solo 50, Solo-Plus 100, Pro 500, Premium 1000).
 */
export const fastbillConnection = pgTable(
  "fastbill_connection",
  {
    id: smallint("id").primaryKey().default(1),
    email: text("email").notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    callsPerHour: integer("calls_per_hour").notNull().default(50),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("fastbill_connection_single_row", sql`${t.id} = 1`), check("fastbill_connection_calls_per_hour", sql`${t.callsPerHour} between 1 and 10000`)],
);

/** Zugang zur MOCO-API: Subdomain des Kontos und API-Schlüssel, der Schlüssel AES-256-GCM-verschlüsselt; eine Zeile. */
export const mocoConnection = pgTable(
  "moco_connection",
  {
    id: smallint("id").primaryKey().default(1),
    domain: text("domain").notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("moco_connection_single_row", sql`${t.id} = 1`)],
);

/** Zugang zur Papierkram-API für die Subdomain des Quellkontos. Der API-Schlüssel bleibt verschlüsselt. */
export const papierkramConnection = pgTable(
  "papierkram_connection",
  {
    id: smallint("id").primaryKey().default(1),
    domain: text("domain").notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("papierkram_connection_single_row", sql`${t.id} = 1`)],
);

/**
 * Ausgabenbelege aus FastBill, die die API nicht herausgibt (DOCUMENT_URL nur mit Anmeldung im Browser). Der Abruf
 * merkt eine solche Ausgabe als „wartet“ vor, statt sie ohne Datei zu archivieren; das Browser-Skript lädt die Datei
 * in der angemeldeten Sitzung, der Upload setzt „datei“, wer keinen Beleg hat „ohne_beleg“. Der nächste Abruf übernimmt
 * die Ausgabe dann mit Datei bzw. ohne und löscht die Zeile. document_url ist ein Link mit eigenem Schlüssel und steht
 * deshalb nur hier, nicht im Fortschritt des Abrufs.
 * Bewusst ohne Audit-Trigger und im Klartext (Entscheidung des Maintainers in #1002): Die Zeile ist nur ein Zwischenlager
 * und wird beim Archivieren gelöscht, und der Link liefert ohne Anmeldung im Browser keine Datei (0244_fastbill_trigger.sql).
 */
export const fastbillReceipts = pgTable("fastbill_receipts", {
  /** Wie jede Tabelle mit Dateiverweis eine id, über die die Vollprüfung der Dateien den Datensatz nennt */
  id: uuid("id").primaryKey().defaultRandom(),
  /** INVOICE_ID der Ausgabe in FastBill; bei einer Einnahme mit „einnahme-“ davor (fastbillReceiptKey, #1938) */
  expenseId: text("expense_id").notNull().unique(),
  status: text("status", { enum: ["wartet", "datei", "ohne_beleg"] }).notNull(),
  number: text("number").notNull().default(""),
  date: date("date", { mode: "string" }),
  supplier: text("supplier").notNull().default(""),
  gross: bigint("gross", { mode: "number" }).$type<Cents>().notNull().default(0),
  documentUrl: text("document_url"),
  sha256: text("sha256"),
  filename: text("filename"),
  mimeType: text("mime_type"),
  size: integer("size"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Woher ein Altbestand stammt */
/** `sevdesk-export`: Belege aus der Export-ZIP „Buchungsdaten & Belegbilder“ von sevDesk, ohne API-Antwort in `raw` */
export const LEGACY_SOURCES = [
  "lexoffice",
  "sevdesk",
  "buchhaltungsbutler",
  "accountable",
  "wiso",
  "import",
  "fastbill",
  "sevdesk-export",
  "moco",
  "papierkram-export",
  "papierkram",
] as const;
export type LegacySource = (typeof LEGACY_SOURCES)[number];

/**
 * Analyse und offene Posten eines Accountable-Laufs. Steht als JSON am Fortschritt, damit Status und Oberfläche sie ohne
 * erneutes Entpacken lesen; nur der Accountable-Lauf setzt sie. Felder ohne `unknown`, damit die Server Function den
 * Fortschritt ausgeben kann (Screen-Ausgabe verlangt serialisierbare Typen).
 */
export type AccountableProgress = {
  filename: string;
  size: number;
  year: number | null;
  bookings: number;
  vouchers: number;
  withFile: number;
  withoutFile: number;
  privateRows: number;
  missingReceipts: number;
  unknownTaxRows: number;
  invoices: { number: string; documentDate: string; gross: Cents; text: string; row: number }[];
  openItems: { number: string; supplier: string; gross: Cents; date: string; reason: string }[];
  /** Wie viele Buchungen ohne Belegdatei; openItems ist gekürzt */
  openItemCount: number;
  archivedFileId?: string;
  archivedAlready?: boolean;
  note?: string;
};

/** Analyse und Ergebnis eines Laufs mit der Export-ZIP von sevDesk (sevdesk-export.ts); wie AccountableProgress nur serialisierbare Felder */
export type SevdeskExportProgress = {
  filename: string;
  size: number;
  /** Jahre der Belege im Export */
  years: number[];
  bookings: number;
  vouchers: number;
  /** mit Beleglink und Datei */
  withFile: number;
  /** mit Beleglink, die Datei fehlt im Export */
  missingFile: number;
  /** Belegdaten ohne Beleglink: Beleg „ohne Belegbild im Export“ */
  withoutImage: number;
  /** weder Erlös- noch Aufwandskonto (Darlehen, Privat, Zinsen, Steuern, Anlagen) */
  otherAccounts: number;
  /** Jahre mit Belegen aus der API; dort legt der Export keine Belege an */
  apiYears: number[];
  /** Belege in diesen Jahren */
  inApiYears: number;
  /** Geplante bzw. tatsächlich angehängte DATEV-Belegbilder für vorhandene API-Belege. */
  ergaenzteApiDateien?: number;
  /** Über die API geholt, ohne Belegbilder: nur ZIP-Datei und Buchungsstapel, keine Belege (#472) */
  nurStapel?: boolean;
  /** SHA-256 der geprüften ZIP-Datei; Übernehmen nimmt nur genau diese Vorschau */
  pruefsumme?: string;
  /** ZIP liegt schon im Archiv (gleiche Prüfsumme) */
  zipArchived: boolean;
  /** Stapel des Exports: schon im Archiv (gleiche Prüfsumme), Zeitraum schon von einem anderen Stapel belegt, oder neu */
  stacks: { name: string; from: string; to: string; state: "neu" | "vorhanden" | "zeitraum"; other?: string }[];
  /** Hinweise des Lesers, gekürzt; hintCount bleibt vollständig */
  hints: string[];
  hintCount: number;
  archivedFileId?: string;
  stackFileIds?: string[];
  note?: string;
};

/** Analyse und Gegenprobe eines Papierkram-Jahres-ZIPs (#2480) */
export type PapierkramExportProgress = {
  filename: string;
  size: number;
  contacts: number;
  invoices: number;
  expenses: number;
  paymentRows: number;
  bankTransactions: number;
  bankAccounts: number;
  times: number;
  timesFailed: number;
  articles: number;
  articlesFailed: number;
  offers: number;
  deliveryNotes: number;
  dunnings: number;
  draftsSkipped: number;
  withFile: number;
  withoutFile: number;
  invoiceGross: number;
  expenseGross: number;
  paymentsGross: number;
  warnings: string[];
};

export type LexofficeImportProgress = {
  phase: "kontakte" | "liste" | "belege" | "fertig";
  contacts: number;
  contactsLinked: number;
  listed: number;
  imported: number;
  skipped: number;
  files: number;
  failed: { lexofficeId: string; number: string; message: string }[];
  /**
   * Entwürfe, die gar nicht erst in die Belegliste kommen (#1504), weil sie keine Belege sind. Vorgänge ohne Belegart
   * zählt Haben nicht: die API liefert sie ohnehin nicht, und die Sicherung aus der Web-Oberfläche lässt sie schon beim
   * Packen draußen (#183).
   */
  ignored?: { drafts: number };
  /** Im Sicherungsskript für Lexware Office ausgelassene Vorgänge, je Sicherung statt je ZIP-Teil (#1640). */
  webOmitted?: WebOmittedCounts;
  /** Belege aus früheren Läufen, deren fehlende Datei in diesem Lauf doch noch ankam (#1504) */
  nachgeladen?: number;
  /** sevDesk: Vorlagen wiederkehrender Belege, in diesem Lauf als Dauerbelege übernommen */
  recurring?: number;
  /** sevDesk: Lauf aus einer Sicherung aus der Web-Oberfläche (#3629), mit dem Zeitpunkt der Sicherung */
  sevdeskWeb?: { erstellt: string };
  /** BuchhaltungsButler: Archivdateien mit dem DATEV-Stapel des Exports, auch wenn sie schon vorher im Archiv lagen */
  datevFileIds?: string[];
  /** Accountable: Analyse des Exports und offene Posten; nur beim Accountable-Lauf gesetzt */
  accountable?: AccountableProgress;
  /** sevDesk ohne API: Analyse der Export-ZIP und Ergebnis; nur beim Lauf mit der Export-ZIP gesetzt */
  sevdeskExport?: SevdeskExportProgress;
  /** FastBill: Startzeiten der API-Aufrufe der letzten Stunde (ms), damit ein neuer Lauf die Stundengrenze einhält */
  fastbillCalls?: number[];
  /** FastBill: wartet wegen der Stundengrenze bis zu diesem Zeitpunkt (ISO) */
  waitingUntil?: string | null;
  /** FastBill: Ausgaben, die auf ihren Beleg aus dem Browser-Skript warten (fastbill_receipts) */
  fastbillWaiting?: number;
  /** sevDesk: in diesem Lauf archivierte Mahnungen (legacy_dunnings) */
  dunnings?: number;
  /** sevDesk: in diesem Lauf archivierte übermittelte Voranmeldungen (legacy_vat_reports) */
  vatReports?: number;
  /** sevDesk: Vorlagen wiederkehrender Rechnungen, pausiert übernommen, und ihre Platzhalter (#472) */
  sevdeskRecurring?: { imported: number; known: number; placeholders: string[] };
  /** Umzug aus FastBill: übernommene und schon bekannte Vorlagen wiederkehrender Rechnungen */
  fastbillRecurring?: { imported: number; known: number };
  /** Umzug aus FastBill: archivierte, schon vorhandene und Angebote ohne PDF */
  fastbillEstimates?: { imported: number; known: number; withoutPdf: number; pdfNachgeholt?: number };
  /** Umzug aus MOCO: archivierte, schon vorhandene und Angebote ohne PDF */
  mocoOffers?: { imported: number; known: number; withoutPdf: number };
  /** Umzug aus MOCO: übernommene Vorlagen aus wiederkehrenden Zusatzleistungen, schon bekannte und beendete Zusatzleistungen */
  mocoRecurring?: { imported: number; known: number; ended: number };
  /** Papierkram: Angebote im Auftragsarchiv und ihr Dateistand */
  papierkramEstimates?: { imported: number; known: number; withoutPdf: number; pdfNachgeholt: number };
  /** sevDesk: Artikel aus GET /Part, in diesem Lauf neu angelegt, mit vorhandenen verknüpft und schon früher übernommen */
  sevdeskArticles?: { imported: number; linked: number; known: number };
  /** sevDesk: Dateistand der Belege dieses Laufs nach den Zuständen in legacy_file_states (#345) */
  sevdeskFiles?: { ohneDatei: number; abrufFehlgeschlagen: number; anhangFehlt: number; nachgeladen: number };
  /** sevDesk: Bankumsätze aller Konten ins Archiv (legacy_bank_transactions), neu und schon früher abgerufen (#472) */
  sevdeskBank?: { imported: number; known: number; accounts: number };
  /** sevDesk: Einträge je Liste (Tags, Zuordnungen, eigene Kontaktfelder) in sevdesk_list_snapshots (#2377, #2378) */
  sevdeskLists?: Partial<Record<SevdeskListEndpoint, number>>;
  /** sevDesk: Verlauf (GET /Feed) in legacy_feed_entries, neue Fassungen und schon archivierte (#2378) */
  sevdeskFeed?: { imported: number; known: number; notes: number };
  /**
   * sevDesk: Dateiablage (GET /Document) als „Sonstiges“ ins Archiv (#3629): neu abgelegt, schon im Archiv, schon mit Beleg
   * oder Auftrag übernommen
   */
  sevdeskFileStore?: { imported: number; known: number; withVoucher: number };
  /** sevDesk: Debitor- und Kreditornummern an Kontakten: übernommen, schon gleich, nicht übernommen, zu gelöschten und zu nicht übernommenen Kontakten (#472) */
  sevdeskPersonenkonten?: { uebernommen: number; vorhanden: number; abweichend: number; ohneKontakt: number; nichtInHaben: number };
  /** Papierkram-Jahres-ZIP: Analyse und Gegenprobe; nur beim Export-Lauf gesetzt */
  papierkramExport?: PapierkramExportProgress;
  /** Papierkram: Kontoumsätze ins Archiv (legacy_bank_transactions), neu und schon früher */
  papierkramBank?: { imported: number; known: number; accounts: number };
  /** Papierkram-API: gewähltes Startjahr für Belege und vom Anbieter gemeldetes Restkontingent. */
  papierkramAbruf?: { belegeAbJahr?: number; remainingQuota?: number };
  /** Papierkram: Zeiteinträge als service_entries, neu und aktualisiert */
  papierkramTimes?: { created: number; updated: number; failed: number };
  /** Papierkram: Artikel aus Waren_oder_Dienstleistungen, neu und schon vorhanden */
  papierkramArticles?: { imported: number; known: number; failed: number };
  /** Papierkram: Angebote und Lieferscheine (legacy_order_documents), neu und schon vorhanden */
  papierkramOrders?: { imported: number; known: number; files: number };
  /** Papierkram: Mahnungen (legacy_dunnings), neu und schon vorhanden */
  papierkramDunnings?: { imported: number; known: number; files: number };
};

/** Abrufe über die API; der Fortschritt wird während des Laufs fortgeschrieben. */
export const lexofficeImports = pgTable(
  "lexoffice_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source", { enum: LEGACY_SOURCES }).notNull().default("lexoffice"),
    status: text("status", { enum: ["laeuft", "fertig", "fehler", "abgebrochen"] })
      .notNull()
      .default("laeuft"),
    progress: jsonb("progress").$type<LexofficeImportProgress>().notNull(),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  // höchstens ein laufender Abruf, gleich aus welcher Quelle
  (t) => [uniqueIndex("lexoffice_imports_one_running").on(t.status).where(sql`${t.status} = 'laeuft'`)],
);

export type LegacyTaxRow = { rate: BasisPoints; net: Cents; tax: Cents };
export type LegacyCategoryRow = { categoryId: string; name: string; rate: BasisPoints; net: Cents; tax: Cents };
export type LegacyPayment = {
  status: string;
  openAmount: Cents;
  paidDate: string | null;
  items: { type: string; date: string; amount: Cents; account?: string | null }[];
  /** Nur gelesen, nie gespeichert: items aus legacy_voucher_payments (sevdesk) bzw. Rechnung und ihr Storno ohne Zahlung */
  history?: "sevdesk" | "import" | "storno";
  /** Nur gelesen: Datum der Stornorechnung bei history "storno" */
  cancelledOn?: string;
};

/** Kaufmännische Dokumente ohne Buchungswirkung. Der Quellstand bleibt unverändert; Dateien sind getrennte Nachträge. */
export const legacyOrderDocuments = pgTable(
  "legacy_order_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    externalId: text("external_id").notNull().unique(),
    source: text("source", { enum: LEGACY_SOURCES }).notNull().default("sevdesk"),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    kind: text("kind", { enum: ["AN", "AB", "LI"] }).notNull(),
    number: text("number").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    status: text("status").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id),
    contactName: text("contact_name").notNull(),
    currency: text("currency").notNull(),
    net: bigint("net", { mode: "number" }).$type<Cents>(),
    tax: bigint("tax", { mode: "number" }).$type<Cents>(),
    gross: bigint("gross", { mode: "number" }).$type<Cents>(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("legacy_order_documents_date").on(t.date),
    index("legacy_order_documents_number_trgm_idx").using("gin", sql`haben_unaccent(${t.number}) gin_trgm_ops`),
    index("legacy_order_documents_contact_name_trgm_idx").using("gin", sql`haben_unaccent(${t.contactName}) gin_trgm_ops`),
  ],
);

/** Manuell nachgereichte Original-PDFs; jeder Dateistand bleibt erhalten. */
/** Entscheidung in Haben zu einem offen übernommenen Angebot; die Archivkopie bleibt unverändert. */
export const legacyQuoteDecisions = pgTable(
  "legacy_quote_decisions",
  {
    id: uuid("id")
      .primaryKey()
      .references(() => legacyOrderDocuments.id),
    decision: text("decision", { enum: ["accepted", "declined"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("legacy_quote_decisions_decision", sql`${t.decision} in ('accepted', 'declined')`)],
);

export const legacyOrderFiles = pgTable(
  "legacy_order_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => legacyOrderDocuments.id),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    origin: text("origin", { enum: ["sevdesk", "fastbill", "moco", "papierkram", "manuell", "import"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("legacy_order_files_unique").on(t.orderId, t.sha256)],
);

/**
 * Mahnungen aus der bisherigen Buchhaltung (sevDesk: Invoice mit invoiceType MA), je Stufe eine Zeile. Nur Archiv: keine
 * Forderung, kein Umsatz, keine Steuer, deshalb nicht in lexoffice_vouchers. Mit der gemahnten Rechnung verbunden über
 * deren Kennung in der Quelle (lexoffice_vouchers.lexoffice_id), die auch später abgerufen sein kann. Nur anhängen.
 */
export const legacyDunnings = pgTable(
  "legacy_dunnings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    externalId: text("external_id").notNull().unique(),
    source: text("source", { enum: LEGACY_SOURCES }).notNull().default("sevdesk"),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    /** Kennung der gemahnten Rechnung in der Quelle, z. B. "invoice/123"; null ohne Verweis */
    invoiceExternalId: text("invoice_external_id"),
    /** Stufe in der Quelle, bei sevDesk ab 1 (Zahlungserinnerung); null, wenn nicht lesbar */
    level: smallint("level"),
    number: text("number").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    sentDate: date("sent_date", { mode: "string" }),
    status: text("status").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id),
    contactName: text("contact_name").notNull(),
    currency: text("currency").notNull(),
    /** Gemahnter Betrag; Gebühren und Zinsen nur in raw */
    total: bigint("total", { mode: "number" }).$type<Cents>(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("legacy_dunnings_invoice").on(t.invoiceExternalId)],
);

/** Dateien einer archivierten Mahnung (PDF aus der Quelle). Nur anhängen. */
export const legacyDunningFiles = pgTable(
  "legacy_dunning_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dunningId: uuid("dunning_id")
      .notNull()
      .references(() => legacyDunnings.id),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("legacy_dunning_files_unique").on(t.dunningId, t.sha256)],
);

/**
 * Übermittelte Umsatzsteuer-Voranmeldungen aus der bisherigen Buchhaltung (sevDesk: GET /VatReport), nur als Archiv und
 * Nachweis. Nicht in vat_returns: Haben rechnet sie nicht neu, sendet sie nicht, und sie ersetzen oder sperren keine
 * eigene Voranmeldung. Kennzahlen stehen unverändert in raw (reportingValues). Nur anhängen.
 */
export const legacyVatReports = pgTable(
  "legacy_vat_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    externalId: text("external_id").notNull().unique(),
    source: text("source", { enum: LEGACY_SOURCES }).notNull().default("sevdesk"),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    year: smallint("year").notNull(),
    /** Zeitraum wie vat_returns.month: 1–12 Monat, 41–44 Quartal; null, wenn die Quelle ihn anders angibt */
    month: smallint("month"),
    /** Zeitraum, wie die Quelle ihn nennt, z. B. "quarterly 2" */
    periodText: text("period_text").notNull(),
    /** Zeitpunkt der Übermittlung laut Quelle */
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /** true Ist-, false Soll-Versteuerung; null, wenn nicht angegeben */
    actualTaxation: boolean("actual_taxation"),
    corrected: boolean("corrected").notNull(),
    transferTicket: text("transfer_ticket"),
    /** Kz 83, aus raw gelesen; null, wenn sie fehlt */
    kz83: bigint("kz83", { mode: "number" }).$type<Cents>(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("legacy_vat_reports_period").on(t.year, t.month)],
);

/** Übermittlungsprotokoll (PDF) einer archivierten Voranmeldung. Nur anhängen. */
export const legacyVatReportFiles = pgTable(
  "legacy_vat_report_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vatReportId: uuid("vat_report_id")
      .notNull()
      .references(() => legacyVatReports.id),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("legacy_vat_report_files_unique").on(t.vatReportId, t.sha256)],
);

/**
 * Steuerarten aus sevDesk (GET /TaxSet), je Abruf einmal unverändert in raw (Liste der Objekte). Der Abgleich der
 * Umsatzsteuer liest die Kennzahlen eigener Steuerarten (taxType custom) aus dem jüngsten Abruf, auch für früher abgerufene
 * Belege (#472). Nur anhängen.
 */
export const sevdeskTaxSets = pgTable("sevdesk_tax_sets", {
  id: uuid("id").primaryKey().defaultRandom(),
  importId: uuid("import_id")
    .notNull()
    .unique()
    .references(() => lexofficeImports.id),
  raw: jsonb("raw").$type<Record<string, unknown>[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Nachweis jedes begonnenen automatischen PDF-Abrufs, auch wenn kein PDF übernommen werden konnte. */
export const legacyOrderPdfAttempts = pgTable(
  "legacy_order_pdf_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => legacyOrderDocuments.id),
    bookkeepingVersion: text("bookkeeping_version").notNull(),
    before: jsonb("before").$type<Record<string, unknown>>().notNull(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("legacy_order_pdf_attempts_order").on(t.orderId)],
);

/**
 * Rechnungen, Gutschriften und Belege aus Lexoffice, sevDesk, FastBill, BuchhaltungsButler und den anderen Umzugsquellen mit unveränderten Quelldaten. Nur anhängen.
 * Beträge in Cent, Gutschriften negativ. Bei sevDesk steht in lexoffice_id "<art>/<id>", z. B. "invoice/123".
 * Der historische Tabellenname bleibt für Audit und Exporte erhalten.
 */
export const lexofficeVouchers = pgTable(
  "lexoffice_vouchers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lexofficeId: text("lexoffice_id").notNull().unique(),
    source: text("source", { enum: LEGACY_SOURCES }).notNull().default("lexoffice"),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    type: text("type").notNull(),
    direction: text("direction", { enum: ["einnahme", "ausgabe"] }).notNull(),
    number: text("number").notNull().default(""),
    date: date("date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    serviceFrom: date("service_from", { mode: "string" }),
    serviceTo: date("service_to", { mode: "string" }),
    status: text("status").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id),
    contactName: text("contact_name").notNull().default(""),
    currency: text("currency").notNull().default("EUR"),
    net: bigint("net", { mode: "number" }).$type<Cents>().notNull(),
    tax: bigint("tax", { mode: "number" }).$type<Cents>().notNull(),
    gross: bigint("gross", { mode: "number" }).$type<Cents>().notNull(),
    taxes: jsonb("taxes").$type<LegacyTaxRow[]>().notNull(),
    categories: jsonb("categories").$type<LegacyCategoryRow[]>().notNull(),
    payment: jsonb("payment").$type<LegacyPayment>(),
    remark: text("remark").notNull().default(""),
    /** Antwort der API, zum Nachweis */
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("lexoffice_vouchers_date").on(t.date),
    index("lexoffice_vouchers_number").on(t.number),
    // Belegnummer der DATEV-Buchung ohne Leerzeichen und führende Nullen (datevNormalisierteNummer in datev-belegnummer.ts),
    // Ausdruck genau wie dort (#2050)
    index("lexoffice_vouchers_number_normalized").on(sql`regexp_replace(lower(regexp_replace(${t.number}, '\\s+', '', 'g')), '^0+(?=.)', '')`),
    index("lexoffice_vouchers_source").on(t.source),
    index("lexoffice_vouchers_number_trgm_idx").using("gin", sql`haben_unaccent(${t.number}) gin_trgm_ops`),
    index("lexoffice_vouchers_contact_name_trgm_idx").using("gin", sql`haben_unaccent(${t.contactName}) gin_trgm_ops`),
    index("lexoffice_vouchers_remark_trgm_idx").using("gin", sql`haben_unaccent(${t.remark}) gin_trgm_ops`),
  ],
);

/**
 * Einzelzahlungen eines archivierten Belegs, so wie die Quelle sie zugeordnet hat (sevDesk: CheckAccountTransactionLog).
 * Nur anhängen. Die Archivkopie in lexoffice_vouchers bleibt unverändert; ein späterer Abruf ergänzt fehlende Zahlungen.
 * Betrag in Cent mit dem Vorzeichen der Zahlungsrichtung; bei einem geteilten Umsatz nur der diesem Beleg zugeordnete Teil.
 */
export const legacyVoucherPayments = pgTable(
  "legacy_voucher_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    voucherId: uuid("voucher_id")
      .notNull()
      .references(() => lexofficeVouchers.id),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    source: text("source", { enum: LEGACY_SOURCES }).notNull(),
    /** Kennung der Zuordnung in der Quelle; verhindert doppelte Zahlungen bei erneutem Abruf */
    externalId: text("external_id").notNull(),
    transactionId: text("transaction_id"),
    accountId: text("account_id"),
    accountName: text("account_name"),
    date: date("date").notNull(),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("legacy_voucher_payments_source_external").on(t.source, t.externalId), index("legacy_voucher_payments_voucher").on(t.voucherId)],
);

/**
 * Bankumsätze der bisherigen Buchhaltung (sevDesk und Papierkram), alle Konten, auch ohne Zuordnung zu einem
 * Beleg. Nur Archiv: keine Buchung und kein Umsatz im Bankabgleich (#472). Nur anhängen; jeder Umsatz kommt einmal an, ein
 * späterer Abruf ergänzt nur neue.
 */
export const legacyBankTransactions = pgTable(
  "legacy_bank_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    source: text("source", { enum: LEGACY_SOURCES }).notNull(),
    /** Kennung des Umsatzes in der Quelle */
    externalId: text("external_id").notNull(),
    accountId: text("account_id").notNull(),
    accountName: text("account_name"),
    /** Eigene IBAN, normalisiert; leer bei Kasse und Zahlungsdienst */
    accountIban: text("account_iban"),
    accountKind: text("account_kind", { enum: ["bank", "paypal", "offline"] }).notNull(),
    currency: text("currency").notNull(),
    /** Buchungstag bei der Bank */
    date: date("date", { mode: "string" }).notNull(),
    /** Wertstellung */
    valueDate: date("value_date", { mode: "string" }),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    /** Gebühr des Umsatzes, etwa bei PayPal */
    fee: bigint("fee", { mode: "number" }).$type<Cents>(),
    status: text("status").notNull(),
    counterpartyName: text("counterparty_name"),
    counterpartyIban: text("counterparty_iban"),
    purpose: text("purpose"),
    /** Umbuchung zwischen zwei eigenen Konten: Kennung des Umsatzes auf der Gegenseite */
    transferId: text("transfer_id"),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("legacy_bank_transactions_source_external").on(t.source, t.externalId), index("legacy_bank_transactions_date").on(t.date)],
);

/**
 * Stand eines Zahlungskontos in sevDesk beim Abruf (GET /CheckAccount/{id}/getBalanceAtDate mit dem Tag des Abrufs) und
 * das Konto selbst (raw, mit IBAN und `balance`). Daran prüft der Abgleich des Anfangsbestands, ob das Archiv alle Umsätze
 * hat und ob sevDesk frühe Umsätze kennt (#472). Nur anhängen; je Lauf und Konto einmal.
 */
export const sevdeskCheckAccountBalances = pgTable(
  "sevdesk_check_account_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    checkAccountId: text("check_account_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    balance: bigint("balance", { mode: "number" }).$type<Cents>().notNull(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sevdesk_check_account_balances_run").on(t.importId, t.checkAccountId)],
);

/**
 * Anfangsbestand eines Bankkontos zum Stichtag, von einer Person bestätigt oder festgelegt, als Nachtrag (#472). Keine
 * Buchung; bei GmbH und UG Vorschlag für die Eröffnungsbuchung. Nur anhängen; die jüngste Entscheidung je Konto und
 * Stichtag gilt.
 */
export const bankOpeningBalances = pgTable(
  "bank_opening_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bankAccountId: uuid("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id),
    cutoff: date("cutoff", { mode: "string" }).notNull(),
    amount: bigint("amount", { mode: "number" }).$type<Cents>().notNull(),
    kind: text("kind", { enum: ["confirmed", "set"] }).notNull(),
    /** Stand aus der bisherigen Buchhaltung, als die Person entschied */
    suggested: bigint("suggested", { mode: "number" }).$type<Cents>(),
    /** Herkunft: das Fremdsystem des Umzugs oder „eingabe“ von Hand am Konto eines Zahlungsdienstleisters (#2503) oder Bankkonto ohne Salden im Auszug (#2735) */
    source: text("source", { enum: [...LEGACY_SOURCES, "eingabe"] }).notNull(),
    note: text("note"),
    /** Wer entschieden hat (Benutzer-ID wie im Audit-Log) */
    decidedBy: text("decided_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("bank_opening_balances_account").on(t.bankAccountId, t.cutoff), check("bank_opening_balances_kind", sql`${t.kind} in ('confirmed', 'set')`)],
);

/**
 * Listen aus sevDesk, die Haben nur archiviert (#2377, #2378); dazu die Kontakte mit den Feldern, die Haben nur archiviert,
 * die Ordner der Dateiablage, Zeiten und Textvorlagen (#3629)
 */
export const SEVDESK_LIST_ENDPOINTS = [
  "Tag",
  "TagRelation",
  "ContactCustomField",
  "ContactCustomFieldSetting",
  "Contact",
  "DocumentFolder",
  "ContactTimeTracking",
  "TextTemplate",
] as const;
export type SevdeskListEndpoint = (typeof SEVDESK_LIST_ENDPOINTS)[number];

/**
 * Antwort einer Liste aus sevDesk je Abruf, unverändert: Tags mit ihren Zuordnungen an Belege, Aufträge und Kontakte, die
 * eigenen Kontaktfelder, die Kontakte, die Ordner der Dateiablage, Zeiten und Textvorlagen. Haben hat dafür noch keine Funktion; ein späteres Feature zieht sie über die Kennung in sevDesk
 * nach (`contacts.sevdesk_id`, `lexoffice_vouchers.lexoffice_id`). Gelesen wird der jüngste Abruf, die Zeiten aus allen Abrufen. Nur anhängen.
 */
export const sevdeskListSnapshots = pgTable(
  "sevdesk_list_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    endpoint: text("endpoint", { enum: SEVDESK_LIST_ENDPOINTS }).notNull(),
    raw: jsonb("raw").$type<Record<string, unknown>[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sevdesk_list_snapshots_import_endpoint").on(t.importId, t.endpoint)],
);

/**
 * Verlauf eines Objekts in der bisherigen Buchhaltung (sevDesk: GET /Feed, nicht in der OpenAPI): Notizen von Personen
 * (`type_id` 1) und Einträge des Systems, an Kontakten, Belegen, Rechnungen, Aufträgen, Gutschriften und Artikeln. Nur
 * anhängen; eine später bearbeitete Notiz kommt als weitere Fassung an, die frühere bleibt (#2378).
 */
export const legacyFeedEntries = pgTable(
  "legacy_feed_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    source: text("source", { enum: LEGACY_SOURCES }).notNull(),
    /** Kennung des Eintrags in der Quelle */
    externalId: text("external_id").notNull(),
    /** Stand des Eintrags in der Quelle (`update`); je Stand eine Zeile */
    sourceUpdated: text("source_updated").notNull(),
    /** Objekt in der Quelle, etwa Contact oder Voucher, mit seiner Kennung */
    objectName: text("object_name").notNull(),
    objectId: text("object_id").notNull(),
    /** Art des Eintrags in der Quelle; in sevDesk 1 = Notiz */
    typeId: text("type_id").notNull(),
    /** Tag des Eintrags in der Quelle */
    date: date("date", { mode: "string" }),
    text: text("text"),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("legacy_feed_entries_source_external_version").on(t.source, t.externalId, t.sourceUpdated),
    index("legacy_feed_entries_object").on(t.source, t.objectName, t.objectId),
    index("legacy_feed_entries_date").on(t.date),
  ],
);

/**
 * Kontostamm eines Buchungskontos aus sevDesk (GET /AccountingType/{id}), unverändert. Gutschriften mit `bookingCategory`
 * ACCOUNTING_TYPE folgen zur Laufzeit dessen Kontonummern (#472). Nur anhängen; ein gleicher Stand kommt nur einmal an.
 */
export const sevdeskAccountingTypes = pgTable(
  "sevdesk_accounting_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    importId: uuid("import_id")
      .notNull()
      .references(() => lexofficeImports.id),
    accountingTypeId: text("accounting_type_id").notNull(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sevdesk_accounting_types_stand").on(t.accountingTypeId, sql`md5(${t.raw}::text)`)],
);

/**
 * Kontoart einer sevDesk-Gutschrift auf ein Buchungskonto, von Hand festgelegt, wenn der Kontostamm sie nicht klärt (#888).
 * Nachtrag zur Archivkopie, die unverändert bleibt. Nur anhängen; die jüngste Entscheidung gilt. Ein Kontostamm mit
 * erkannter Art geht vor; widerspricht er der Entscheidung, bleibt die Gutschrift unklar (sevdesk-kontoart.ts).
 */
export const sevdeskAccountingTypeDecisions = pgTable(
  "sevdesk_accounting_type_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    voucherId: uuid("voucher_id")
      .notNull()
      .references(() => lexofficeVouchers.id),
    kind: text("kind", { enum: ["erloes", "aufwand"] }).notNull(),
    /** Wer entschieden hat (Benutzer-ID wie im Audit-Log) */
    decidedBy: text("decided_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sevdesk_accounting_type_decisions_voucher").on(t.voucherId),
    check("sevdesk_accounting_type_decisions_kind", sql`${t.kind} in ('erloes', 'aufwand')`),
  ],
);

/**
 * Dateien zu einem Lexoffice-Beleg (Original-PDF, E-Rechnungs-XML, Anhänge). Nur anhängen. Rolle „vorlage“: Datei der
 * sevDesk-Vorlage, aus der ein wiederkehrender Beleg ohne eigene Datei entstand (lexoffice_file_id ist die Datei der Vorlage).
 */
export const lexofficeVoucherFiles = pgTable(
  "lexoffice_voucher_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    voucherId: uuid("voucher_id")
      .notNull()
      .references(() => lexofficeVouchers.id),
    role: text("role", { enum: ["pdf", "xml", "anhang", "vorlage", "datev-export"] }).notNull(),
    lexofficeFileId: text("lexoffice_file_id"),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("lexoffice_voucher_files_unique").on(t.voucherId, t.sha256)],
);

/** Dateistand eines archivierten Belegs, soweit er von „alle Dateien da“ abweicht (#345) */
export const LEGACY_FILE_STATES = [
  "ohne_datei",
  "abruf_fehlgeschlagen",
  "anhang_fehlt",
  "bestaetigt_ohne_datei",
  "bestaetigung_zurueckgenommen",
  "nachgeladen",
  "kein_anhang",
] as const;
export type LegacyFileState = (typeof LEGACY_FILE_STATES)[number];

/**
 * Dateistand eines archivierten Belegs aus sevDesk (#345). Nur anhängen; es gilt die jüngste Zeile je Beleg.
 * - ohne_datei: sevDesk nennt keine Datei (`document` leer). Das beweist nicht, dass es nie eine gab; offen, bis jemand bestätigt.
 * - abruf_fehlgeschlagen: sevDesk nennt eine Datei (oder bei Rechnung und Gutschrift ist das PDF Pflicht), der Abruf scheiterte.
 * - anhang_fehlt: die Hauptdatei ist da, eine weitere erwartete Datei (etwa das XML einer E-Rechnung) nicht.
 * - bestaetigt_ohne_datei: eine Person hat geprüft, dass der Beleg keine Datei hat (bei sevDesk der Abruf, beim
 *   Accountable-Stapel der fehlende Einzelbeleg, bei der Lexoffice-Sicherung die Buchung ohne Beleg), festgehalten mit
 *   created_by und Zeitpunkt.
 * - bestaetigung_zurueckgenommen: eine Person hat eine solche Bestätigung mit Grund zurückgenommen (#1317). Die
 *   Bestätigung bleibt als frühere Zeile stehen, der Beleg gilt wieder als offen.
 * - nachgeladen: ein späterer Abruf hat die fehlende Datei angehängt.
 * - kein_anhang: ein späterer Abruf sagt ohne Fehler, dass es den fehlenden Anhang nicht gibt (keine E-Rechnung).
 */
export const legacyFileStates = pgTable(
  "legacy_file_states",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    voucherId: uuid("voucher_id")
      .notNull()
      .references(() => lexofficeVouchers.id),
    /** Lauf, der den Stand festgestellt hat; null bei der Bestätigung durch eine Person */
    importId: uuid("import_id").references(() => lexofficeImports.id),
    state: text("state", { enum: LEGACY_FILE_STATES }).notNull(),
    /** Welche Datei: pdf, xml, anhang (Datei eines Belegs) oder vorlage (Datei der Vorlage eines wiederkehrenden Belegs, #472) */
    role: text("role", { enum: ["pdf", "xml", "anhang", "vorlage", "datev-export"] }),
    /** Kennung der Datei in der Quelle (sevDesk: Document-ID), soweit bekannt */
    sourceFileId: text("source_file_id"),
    /** Fehlergrund bzw. Herkunft der Bestätigung */
    message: text("message").notNull().default(""),
    /** Benutzer-ID wie im Audit-Log; beim Abruf die Person, die ihn gestartet hat */
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("legacy_file_states_voucher").on(t.voucherId, t.createdAt)],
);

/**
 * Anlagenverzeichnis. Anschaffung per Beleg (Kategorie „anlage“) oder übernommen aus der
 * Vorgänger-Buchhaltung mit Restbuchwert zum Vortag des ersten Tages in Haben. Sobald eine Abschreibung gebucht ist,
 * sind die Berechnungsgrundlagen unveränderlich (Trigger).
 */
export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    kind: text("kind", { enum: ASSET_KIND_KEYS }).notNull(),
    method: text("method", { enum: ASSET_METHOD_KEYS }).notNull(),
    /** Anlagekonto, beim Anlegen festgelegt */
    account: text("account").notNull(),
    kost1Id: uuid("kost1_id").references(() => costCenters.id),
    kost2Id: uuid("kost2_id").references(() => costCenters.id),
    acquisitionDate: date("acquisition_date", { mode: "string" }).notNull(),
    /** Anschaffungskosten netto (ohne Vorsteuerabzug brutto) */
    cost: bigint("cost", { mode: "number" }).$type<Cents>().notNull(),
    usefulLifeMonths: smallint("useful_life_months"),
    /** Degressive AfA (§ 7 Abs. 2 EStG): fester Satz, 3000 = 30 % */
    degressiveRate: smallint("degressive_rate").$type<BasisPoints>(),
    /** Degressive AfA: ab diesem Jahr linear (§ 7 Abs. 3 EStG); auch nach der ersten Buchung für spätere Jahre setzbar */
    linearFromYear: smallint("linear_from_year"),
    /** Erinnerungswert von 1 € bis zum Abgang */
    memoValue: boolean("memo_value").notNull().default(false),
    documentId: uuid("document_id")
      .unique()
      .references(() => documents.id),
    /** Übernahme: Buchwert zum Stichtag; gebucht als Eröffnung gegen den Saldenvortrag */
    openingDate: date("opening_date", { mode: "string" }),
    openingBookValue: bigint("opening_book_value", { mode: "number" }).$type<Cents>(),
    openingEntryId: uuid("opening_entry_id"),
    specialDepreciation: jsonb("special_depreciation").$type<{ year: number; amount: Cents }[]>().notNull().default([]),
    disposalDate: date("disposal_date", { mode: "string" }),
    /** Abgang als Entnahme ins Privatvermögen (#1970): Entnahmewert netto und ob beim Kauf Vorsteuer gezogen wurde; null = Verkauf oder Verschrottung */
    disposalWithdrawal: jsonb("disposal_withdrawal").$type<AssetWithdrawal>(),
    /** Private Nutzung: Firmenwagen nach der Listenpreismethode, Fahrrad unter „Sonstige Transportmittel“ nur Umsatzsteuer (#530) */
    privateUse: jsonb("private_use").$type<PrivateUse>(),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("assets_opening_complete", sql`(${t.openingDate} is null) = (${t.openingBookValue} is null)`),
    check("assets_cost_positive", sql`${t.cost} > 0`),
    check(
      "assets_private_use_vehicle",
      // is not distinct from: Fehlt das Feld, gäbe = null, und null lässt eine Prüfung durch
      sql`${t.privateUse} is null or (${t.kind} = 'kfz' and ${t.privateUse}->>'vehicle' is null) or (${t.kind} = 'transport' and ${t.privateUse}->>'vehicle' is not distinct from 'fahrrad')`,
    ),
    check("assets_withdrawal_disposal", sql`${t.disposalWithdrawal} is null or ${t.disposalDate} is not null`),
    check(
      "assets_degressive_rate",
      sql`(${t.method} = 'degressiv') = (${t.degressiveRate} is not null) and coalesce(${t.degressiveRate}, 1) between 1 and 3000`,
    ),
    check("assets_linear_from_year", sql`${t.linearFromYear} is null or ${t.method} = 'degressiv'`),
    check("assets_elektro_kfz", sql`${t.method} <> 'elektro' or ${t.kind} = 'kfz'`),
    foreignKey({ name: "assets_opening_entry_fk", columns: [t.openingEntryId], foreignColumns: [journalEntries.id] }),
    index("assets_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`),
    index("assets_account_trgm_idx").using("gin", sql`haben_unaccent(${t.account}) gin_trgm_ops`),
    index("assets_note_trgm_idx").using("gin", sql`haben_unaccent(${t.note}) gin_trgm_ops`),
  ],
);

export const iabAbzuege = pgTable(
  "iab_abzuege",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jahr: smallint("jahr").notNull(),
    betrag: bigint("betrag", { mode: "number" }).$type<Cents>().notNull(),
    art: text("art", { enum: ["neu", "altbestand"] }).notNull(),
    kosten: bigint("kosten", { mode: "number" }).$type<Cents>(),
    gewinn: bigint("gewinn", { mode: "number" }).$type<Cents>(),
    bestandVollstaendig: boolean("bestand_vollstaendig").notNull(),
    korrektur: bigint("korrektur", { mode: "number" }).$type<Cents>().notNull().default(0),
    geprueft: boolean("geprueft").notNull(),
    /** Betrieb eines Einzelunternehmers (#484, § 7g Abs. 1 EStG je Betrieb); null = Rückfall-Betrieb bzw. ohne Betriebe */
    betriebId: uuid("betrieb_id").references(() => betriebe.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("iab_abzuege_betrag", sql`${t.betrag} between 1 and 20000000`),
    index("iab_abzuege_jahr_idx").on(t.jahr),
    index("iab_abzuege_betrieb_idx").on(t.betriebId),
  ],
);

export const iabZuordnungen = pgTable(
  "iab_zuordnungen",
  {
    iabId: uuid("iab_id")
      .notNull()
      .references(() => iabAbzuege.id),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => assets.id),
    hinzurechnung: bigint("hinzurechnung", { mode: "number" }).$type<Cents>().notNull(),
    herabsetzung: bigint("herabsetzung", { mode: "number" }).$type<Cents>().notNull(),
    nutzungBestaetigt: boolean("nutzung_bestaetigt").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.iabId, t.assetId] }),
    check("iab_zuordnungen_betrag", sql`${t.hinzurechnung} > 0 and ${t.herabsetzung} between 0 and ${t.hinzurechnung}`),
    index("iab_zuordnungen_asset_idx").on(t.assetId),
  ],
);

/** Gebuchte Abschreibungen je Anlage und Jahr, nur anhängen */
export const assetDepreciations = pgTable(
  "asset_depreciations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => assets.id),
    year: smallint("year").notNull(),
    depreciation: bigint("depreciation", { mode: "number" }).$type<Cents>().notNull(),
    /** Restbuchwert beim Abgang */
    disposal: bigint("disposal", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Privatnutzung im Jahr: Entnahme (beim Fahrrad 0) und Umsatzsteuer */
    privateUse: bigint("private_use", { mode: "number" }).$type<Cents>().notNull().default(0),
    privateUseVat: bigint("private_use_vat", { mode: "number" }).$type<Cents>().notNull().default(0),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => journalEntries.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("asset_depreciations_year").on(t.assetId, t.year)],
);

/**
 * Gemietete und geleaste Fahrzeuge, die auch privat genutzt werden (#3085): Privatnutzung nach der Listenpreismethode wie
 * bei einem Firmenwagen im Anlagenverzeichnis, aber ohne Anlage, AfA und Anlage AVEÜR. Nach der ersten Buchung stehen
 * Listenpreis, Antrieb, Satz, Umsatzsteuer, „Leasing ab“ und „In Haben ab“ fest (Trigger haben_reject_booked_vehicle).
 */
export const leasedVehicles = pgTable(
  "leased_vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Bruttolistenpreis bei Erstzulassung inklusive Sonderausstattung und Umsatzsteuer */
    listPrice: bigint("list_price", { mode: "number" }).$type<Cents>().notNull(),
    drive: text("drive", { enum: CAR_DRIVE_KEYS }).notNull(),
    rate: smallint("rate").$type<PrivateUseRate>().notNull(),
    /** Umsatzsteuer auf die Privatnutzung (aus ohne vollen Vorsteuerabzug aus den Raten); als Kleinunternehmer erst ab der Regelbesteuerung */
    vat: boolean("vat").notNull(),
    /** Beginn des Leasings bzw. der Miete: Ab diesem Monat fällt die Privatnutzung an, er bestimmt Satz und Preisgrenze */
    leaseStart: date("lease_start", { mode: "string" }).notNull(),
    /**
     * „In Haben ab“: ein Monatserster nach dem Beginn, ab dem Haben die Privatnutzung rechnet, wenn sie vorher in einer
     * anderen Buchhaltung oder von Hand gebucht wurde; leer = ab dem Beginn. Der Satz bleibt nach dem Beginn.
     */
    openingDate: date("opening_date", { mode: "string" }),
    /** Ende, einschließlich des Monats */
    leaseEnd: date("lease_end", { mode: "string" }),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("leased_vehicles_list_price_positive", sql`${t.listPrice} > 0`),
    check("leased_vehicles_rate", sql`${t.rate} in (100, 50, 25)`),
    check("leased_vehicles_lease_end", sql`${t.leaseEnd} is null or ${t.leaseEnd} >= ${t.leaseStart}`),
    check(
      "leased_vehicles_opening_date",
      sql`${t.openingDate} is null or (${t.openingDate} > ${t.leaseStart} and extract(day from ${t.openingDate}) = 1 and (${t.leaseEnd} is null or ${t.leaseEnd} >= ${t.openingDate}))`,
    ),
  ],
);

/** Gebuchte Privatnutzung eines Fahrzeugs im Jahr, nur anhängbar und beim Einfügen versiegelt */
export const leasedVehicleYears = pgTable(
  "leased_vehicle_years",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => leasedVehicles.id),
    year: smallint("year").notNull(),
    /** Entnahme und Umsatzsteuer im Jahr */
    privateUse: bigint("private_use", { mode: "number" }).$type<Cents>().notNull(),
    privateUseVat: bigint("private_use_vat", { mode: "number" }).$type<Cents>().notNull(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => journalEntries.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("leased_vehicle_years_year").on(t.vehicleId, t.year)],
);

/**
 * Vorlage für wiederkehrende Rechnungen. Ein Hintergrundjob legt zu jedem fälligen Termin eine Rechnung
 * an (als Entwurf oder festgeschrieben) und rückt den nächsten Termin weiter.
 */
export const recurringInvoices = pgTable(
  "recurring_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    format: invoiceFormatEnum("format").notNull().default("zugferd"),
    paymentTermDays: smallint("payment_term_days").notNull().default(14),
    /** Einleitung über den Positionen; Platzhalter wie bei den Positionen */
    intro: text("intro").notNull().default(""),
    note: text("note").notNull().default(""),
    propertyRetention: boolean("property_retention").notNull().default(false),
    /** Positionen gegliedert nummeriert (#2259): 1, 2.1, 2.2 ab Überschriften; aus = durchgehend 1, 2, 3 */
    groupedNumbering: boolean("grouped_numbering").notNull().default(false),
    taxTreatment: text("tax_treatment", { enum: TAX_TREATMENT_KEYS }).notNull().default("regulaer"),
    exemptionReason: text("exemption_reason").notNull().default(""),
    /** Vorlage und erzeugte Rechnungen verwenden dieselbe explizite Ausgangszuordnung. */
    taxDetails: jsonb("tax_details").$type<OutgoingTaxDetails>(),
    /** Preise der Positionen netto oder brutto inkl. USt; geht an jede erzeugte Rechnung */
    priceMode: text("price_mode", { enum: PRICE_MODES }).notNull().default("netto"),
    /** detail: Beschreibung unter der Bezeichnung; fehlt bei Vorlagen von vor dem Feld */
    lines: jsonb("lines")
      .$type<
        {
          description: string;
          detail?: string;
          itemNumber?: string;
          quantity: Millis;
          unit: string;
          unitPrice: Cents;
          taxRate: BasisPoints;
          /** § 35a EStG (#712); fehlt bei Vorlagen von vor dem Feld */
          arbeitskosten?: boolean;
          /** Überschrift, Zwischensumme und ausgeblendeter Preis auf dem Blatt (#2084); fehlen bei Vorlagen von vor den Feldern */
          heading?: string;
          subtotalAfter?: boolean;
          hidePrice?: boolean;
          /** Interne Kostenzuordnungen (#2521); Vorlagen von vor den Feldern haben keine. */
          kost1Id?: string | null;
          kost2Id?: string | null;
        }[]
      >()
      .notNull(),
    /** Abstand zweier Rechnungen als ISO-8601-Dauer: P1W, P2W, P4W oder PnM/PnY (#2515) */
    recurrence: text("recurrence").notNull(),
    /** Tag im Monat, auf den die Termine fallen (31 = Monatsende); bei Wochen ohne Wirkung */
    anchorDay: smallint("anchor_day").notNull(),
    nextDate: date("next_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    servicePeriod: text("service_period", { enum: SERVICE_PERIOD_KEYS }).notNull().default("laufend"),
    /** entwurf = nur anlegen, festschreiben = Nummer ziehen und buchen */
    mode: text("mode", { enum: ["entwurf", "festschreiben"] })
      .notNull()
      .default("entwurf"),
    /** Zahlungsart der Rechnungen (#445); bei Lastschrift nimmt jeder Lauf das jüngste am Einzugstag gültige Mandat des Kunden */
    paymentMethod: text("payment_method", { enum: PAYMENT_METHODS }).notNull().default("ueberweisung"),
    /** Nur mit festschreiben: die Rechnung gleich per E-Mail an den Kunden schicken */
    sendByMail: boolean("send_by_mail").notNull().default(false),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("recurring_recurrence", sql`${t.recurrence} ~ ${sql.raw(`'${INVOICE_RECURRENCE_PATTERN.source}'`)}`),
    check("recurring_anchor_day", sql`${t.anchorDay} between 1 and 31`),
    index("recurring_invoices_name_trgm_idx").using("gin", sql`haben_unaccent(${t.name}) gin_trgm_ops`),
  ],
);

/**
 * Aus sevDesk übernommene Vorlagen wiederkehrender Rechnungen (invoiceType WKR, #472): Antwort der API, wie Haben sie
 * gelesen hat, und die Vorlage in Haben. Je sevDesk-Vorlage eine Zeile, ein neuer Abruf überspringt sie; wird die Vorlage
 * in Haben gelöscht, bleibt der Nachweis ohne Verweis.
 */
export const sevdeskRecurringTemplates = pgTable("sevdesk_recurring_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  sevdeskId: text("sevdesk_id").notNull().unique(),
  importId: uuid("import_id")
    .notNull()
    .references(() => lexofficeImports.id),
  recurringId: uuid("recurring_id").references(() => recurringInvoices.id, { onDelete: "set null" }),
  /** Status der Vorlage in sevDesk: 50, 100, 1000 */
  status: text("status").notNull(),
  /** Aus den erzeugten Rechnungen abgeleitet; unklar ohne solche */
  billing: text("billing", { enum: ["nachfaellig", "vorschuessig", "unklar"] }).notNull(),
  /** Anzahl der erzeugten Rechnungen, die billing belegen */
  billingEvidence: integer("billing_evidence").notNull().default(0),
  /** Platzhalter von sevDesk wie [%KONTAKTPERSON%], als Text übernommen */
  placeholders: jsonb("placeholders").$type<string[]>().notNull(),
  hints: jsonb("hints").$type<string[]>().notNull(),
  raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Aus FastBill übernommene Vorlagen wiederkehrender Rechnungen (recurring.get): Antwort der API ohne Bankdaten, Hinweise
 * zum Prüfen und die Vorlage in Haben. Je FastBill-Vorlage eine Zeile, ein neuer Abruf überspringt sie; wird die Vorlage
 * in Haben gelöscht, bleibt der Nachweis ohne Verweis.
 */
export const fastbillRecurringTemplates = pgTable("fastbill_recurring_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** INVOICE_ID der Vorlage in FastBill */
  fastbillId: text("fastbill_id").notNull().unique(),
  importId: uuid("import_id")
    .notNull()
    .references(() => lexofficeImports.id),
  recurringId: uuid("recurring_id").references(() => recurringInvoices.id, { onDelete: "set null" }),
  hints: jsonb("hints").$type<string[]>().notNull(),
  raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Aus MOCO übernommene wiederkehrende Zusatzleistungen (GET /recurring_expenses, #2655): je Zusatzleistung eine Zeile mit
 * der Antwort der API und den Hinweisen. Die Zusatzleistungen eines Projekts mit gleichem Intervall, Leistungszeitraum
 * und Termin teilen sich eine Vorlage. Ein neuer Abruf überspringt sie; wird die Vorlage in Haben gelöscht, bleibt der
 * Nachweis ohne Verweis.
 */
export const mocoRecurringTemplates = pgTable("moco_recurring_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** id der Zusatzleistung in MOCO */
  mocoId: text("moco_id").notNull().unique(),
  importId: uuid("import_id")
    .notNull()
    .references(() => lexofficeImports.id),
  recurringId: uuid("recurring_id").references(() => recurringInvoices.id, { onDelete: "set null" }),
  hints: jsonb("hints").$type<string[]>().notNull(),
  raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Mahnungen und Zahlungserinnerungen mit PDF; wie ein verschicktes Schreiben unveränderlich */
export const dunnings = pgTable(
  "dunnings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    /** 1 Zahlungserinnerung, 2 Mahnung, 3 letzte Mahnung */
    level: smallint("level").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    /** Neue Zahlungsfrist */
    dueDate: date("due_date", { mode: "string" }).notNull(),
    open: bigint("open", { mode: "number" }).$type<Cents>().notNull(),
    fee: bigint("fee", { mode: "number" }).$type<Cents>().notNull().default(0),
    flatFee: bigint("flat_fee", { mode: "number" }).$type<Cents>().notNull().default(0),
    interest: bigint("interest", { mode: "number" }).$type<Cents>().notNull().default(0),
    /** Zinssatz (Basiszinssatz plus Aufschlag) */
    interestRate: integer("interest_rate").$type<BasisPoints>().notNull().default(0),
    interestDays: integer("interest_days").notNull().default(0),
    total: bigint("total", { mode: "number" }).$type<Cents>().notNull(),
    intro: text("intro").notNull(),
    closing: text("closing").notNull(),
    /** Nur bei Zeilen aus der Zeit vor #2835; seither liegt das PDF im Dokumentenspeicher unter `pdfSha256` */
    pdf: bytea("pdf"),
    pdfSha256: text("pdf_sha256").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // in 0020 von Hand angelegt
    check("dunnings_level", sql`${t.level} between 1 and 3`),
    index("dunnings_invoice").on(t.invoiceId),
  ],
);

/**
 * Läufe des Backup-Containers (deploy/backup): tägliches Backup und wöchentlicher Test-Restore. Der Container
 * schreibt nach jedem Lauf eine Zeile, die App zeigt den Stand in den Einstellungen und warnt in der Übersicht.
 * Betriebsdaten, keine Buchungsdaten: ohne Audit-Log und Siegel.
 */
export const backupStatus = pgTable(
  "backup_status",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    kind: text("kind", { enum: ["backup", "restore_check"] }).notNull(),
    ok: boolean("ok").notNull(),
    /** restic-Snapshot des Laufs (beim Test-Restore der geprüfte) */
    snapshot: text("snapshot"),
    /** Backup: Größe der gesicherten Daten in Byte */
    bytes: bigint("bytes", { mode: "number" }),
    /** Zusammenfassung oder Fehlermeldung */
    message: text("message").notNull().default(""),
    /** Ziel der Sicherung (RESTIC_REPOSITORY ohne Zugangsdaten), für Einstellungen → Prüfung und Betrieb und die Verfahrensdokumentation; null bei älteren Images */
    target: text("target"),
  },
  (t) => [check("backup_status_kind", sql`${t.kind} in ('backup', 'restore_check')`), index("backup_status_kind_at").on(t.kind, t.at)],
);

/**
 * Befund der Vollprüfung: eine Datei im Dokumentenspeicher, die fehlt, verändert oder nicht lesbar ist, mit dem ersten
 * Datensatz, der auf sie verweist (Reihenfolge von FILE_REFERENCES), und der Zahl der weiteren
 */
export interface FileCheckProblem {
  tabelle: string;
  /** Bezeichnung aus FILE_REFERENCES, etwa „Beleg“ */
  art: string;
  zeile: string;
  datei: string;
  sha256: string;
  befund: "fehlt" | "beschädigt" | "nicht lesbar";
  weitere: number;
}

/**
 * Läufe der Vollprüfung der Dateien im Dokumentenspeicher (modules/auswertungen/file-integrity.ts, #857): Zeitpunkt,
 * Anzahl der geprüften Dateien, die ersten Befunde und der Platzbedarf verwaister Dateien.
 * Betriebsdaten wie backup_status: ohne Audit-Log und Siegel, sonst stünde jeder Lauf in der Kette.
 */
export const fileChecks = pgTable(
  "file_checks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    /** Geprüfte Dateien; eine Datei mit mehreren Verweisen zählt einmal */
    files: integer("files").notNull(),
    /** Dateien mit Befund; gespeichert sind höchstens die ersten MAX_FILE_PROBLEMS */
    problemCount: integer("problem_count").notNull(),
    problems: jsonb("problems").$type<FileCheckProblem[]>().notNull(),
    /** Verwaiste Dateien samt temporären Resten. Bei früheren Läufen unbekannt. */
    orphanCount: integer("orphan_count"),
    orphanBytes: bigint("orphan_bytes", { mode: "number" }),
  },
  (t) => [index("file_checks_at").on(t.at)],
);

/**
 * Per Dynamic Client Registration (RFC 7591) angemeldete OAuth-Clients, etwa ein Connector in claude.ai. Ein Client ist nur
 * eine Beschreibung mit erlaubten Redirect-URIs; Zugriff bekommt er erst mit der Zustimmung des Inhabers, als Zeile in
 * mcp_tokens. Ein Client-Secret steht nur als SHA-256 hier. Zugangsdaten: ohne Audit-Log (wie mcp_tokens).
 */
export const mcpOauthClients = pgTable("mcp_oauth_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Öffentliche client_id, zufällig */
  clientId: text("client_id").notNull().unique(),
  /** SHA-256 des Client-Secrets; leer bei einem öffentlichen Client (token_endpoint_auth_method none) */
  secretHash: text("secret_hash"),
  /** client_name aus der Registrierung, gekürzt; nur zur Anzeige */
  name: text("name").notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * API-Tokens für KI-Assistenten über MCP (/api/mcp) und die REST-API (/api/v1): widerrufbar, mit Ablaufdatum und Rechten. Gespeichert
 * ist nur der SHA-256 des Tokens; das Token selbst gibt es nur beim Anlegen. Zugangsdaten, keine Buchungsdaten: ohne
 * Audit-Log und Siegel (wie die Passkeys).
 */
export const mcpTokens = pgTable("mcp_tokens", {
  /** OAuth (Connectors in claude.ai): Client der Verbindung; leer bei einem selbst angelegten Token */
  oauthClientId: uuid("oauth_client_id").references(() => mcpOauthClients.id),
  /** OAuth: Ablauf des aktuellen Access-Tokens (token_hash); expires_at ist das Ende der Verbindung (Ablauf des Refresh-Tokens) */
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  /** OAuth: SHA-256 des aktuellen Refresh-Tokens; jede Erneuerung tauscht beide Tokens */
  refreshHash: text("refresh_hash").unique(),
  /** OAuth: SHA-256 des vorigen Refresh-Tokens; kommt es noch einmal, ist es kopiert worden und die Verbindung wird widerrufen */
  previousRefreshHash: text("previous_refresh_hash"),
  createdBy: text("created_by"),
  responsibleId: text("responsible_id"),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  disabledReason: text("disabled_reason"),
  id: uuid("id").primaryKey().defaultRandom(),
  /** Vom Nutzer vergeben, z. B. „Claude Code am Laptop“ */
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  /** Anfang des Tokens zum Wiedererkennen, z. B. hb_3fK9 */
  prefix: text("prefix").notNull(),
  /** Rechte des Tokens, TOKEN_SCOPES in modules/mcp/tokens.ts: haben:lesen für MCP, kontakte:…, rechnungen:… und belege:… für die REST-API */
  scopes: text("scopes").array().notNull(),
  /** Mit rechnungen:festschreiben: die externe Quelle (invoices.external_source), deren Entwürfe das Token festschreiben darf (#1918) */
  finalizeSource: text("finalize_source"),
  /** Schalter zu finalize_source: Das Token schreibt auch Entwürfe fest, die nicht „Bereits bezahlt“ sind (Überweisung, Lastschrift) */
  finalizeUnpaid: boolean("finalize_unpaid").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** Protokoll der Werkzeugaufrufe über MCP: Werkzeug, Zeitpunkt, Zugang und Ergebnis, ohne Inhalte. 90 Tage. */
export const mcpCalls = pgTable(
  "mcp_calls",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    tokenId: uuid("token_id")
      .notNull()
      .references(() => mcpTokens.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    ok: boolean("ok").notNull(),
    durationMs: integer("duration_ms").notNull(),
  },
  (t) => [index("mcp_calls_at").on(t.at)],
);

export const customPagePosition = pgEnum("custom_page_position", ["before", "after"]);
export const customPageOpenMode = pgEnum("custom_page_open_mode", ["frame", "new_tab", "same_tab"]);

/** Eigene Seiten (#199, #3242) sind Einstellungen. Jede Änderung steht im Änderungsprotokoll. */
export const customPages = pgTable("custom_pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** HTTP(S)-Adresse auf einer anderen Herkunft als Haben */
  url: text("url").notNull(),
  position: customPagePosition("position").notNull().default("after"),
  openMode: customPageOpenMode("open_mode").notNull().default("frame"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/*
 * Lohn (docs/lohn-plan.md, PR 3): Stammdaten der Mitarbeiter, Lohnläufe je Monat und Abrechnungen je Mitarbeiter. Eine
 * festgeschriebene Abrechnung ist gesperrt und versiegelt wie eine Rechnung; korrigiert wird nur mit Storno
 * (payslip_cancellations) und einer neuen Abrechnung, die auf die stornierte verweist.
 */

export type EmployeeStatusfeststellung = "" | "beantragt" | "versicherungsfrei" | "versicherungspflichtig";

/** Angaben eines Mitarbeiters, wie sie in eine Abrechnung eingehen; die Abrechnung hält sie fest (§ 4 Abs. 1 LStDV) */
export interface PayslipMitarbeiter {
  personalnummer: number;
  vorname: string;
  nachname: string;
  strasse: string;
  plz: string;
  ort: string;
  geburtsdatum: string;
  steuerId: string;
  svNummer: string;
  krankenkasse: string;
  krankenkasseBetriebsnummer: string;
  personengruppe: string;
  beitragsgruppen: string;
  taetigkeitsschluessel: string;
  statusfeststellung: EmployeeStatusfeststellung;
  iban: string;
  lohn: LohnStammdaten;
}

/**
 * Zeitraum, in dem Haben für eine Person keinen Lohn abrechnet (#2100): extern abgerechnet, etwa nach dem Wechsel zur
 * Kanzlei, oder ruhend wie Elternzeit und unbezahlter Urlaub. Monate als JJJJ-MM, bis null für offen.
 */
export interface LohnVermerk {
  von: string;
  bis: string | null;
  grund: "extern" | "ruhend";
}

/** Stammdaten der Mitarbeiter; änderbar, jede Änderung im Audit-Log. Abrechnungen halten ihren Stand selbst fest */
export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personalnummer: integer("personalnummer").notNull().unique(),
    vorname: text("vorname").notNull(),
    nachname: text("nachname").notNull(),
    strasse: text("strasse").notNull().default(""),
    plz: text("plz").notNull().default(""),
    ort: text("ort").notNull().default(""),
    geburtsdatum: date("geburtsdatum", { mode: "string" }).notNull(),
    /** Steuerliche Identifikationsnummer, 11 Ziffern */
    steuerId: text("steuer_id").notNull().default(""),
    steuerklasse: smallint("steuerklasse").notNull().default(1),
    /** Faktor im Faktorverfahren in Tausendsteln; 1000 ohne */
    faktor: integer("faktor").notNull().default(1000),
    /** Zahl der Kinderfreibeträge in Tausendsteln (0,5 = 500) */
    kinderfreibetraege: integer("kinderfreibetraege").notNull().default(0),
    /** Kirchensteuermerkmal (ELStAM), null ohne */
    konfession: text("konfession", { enum: Object.keys(KONFESSIONEN) as [Konfession, ...Konfession[]] }),
    art: text("art", { enum: Object.keys(BESCHAEFTIGUNGSARTEN) as [Beschaeftigungsart, ...Beschaeftigungsart[]] }).notNull(),
    /** Vereinbartes Monatsgehalt, das regelmäßige Entgelt */
    monatsgehalt: bigint("monatsgehalt", { mode: "number" }).$type<Cents>().notNull(),
    krankenversicherung: text("krankenversicherung", { enum: ["gesetzlich", "privat"] })
      .notNull()
      .default("gesetzlich"),
    krankenkasse: text("krankenkasse").notNull().default(""),
    /** Betriebsnummer der Krankenkasse (Einzugsstelle), 8 Ziffern */
    krankenkasseBetriebsnummer: text("krankenkasse_betriebsnummer").notNull().default(""),
    /** Kassenindividueller Zusatzbeitrag */
    zusatzbeitrag: integer("zusatzbeitrag").$type<BasisPoints>().notNull().default(0),
    /** Privat versichert: Beitrag zur Basiskranken- und Pflege-Pflichtversicherung im Monat und Zuschuss des Arbeitgebers */
    pkvBasisbeitrag: bigint("pkv_basisbeitrag", { mode: "number" }).$type<Cents>().notNull().default(0),
    pkvZuschuss: bigint("pkv_zuschuss", { mode: "number" }).$type<Cents>().notNull().default(0),
    kinderlosenzuschlag: boolean("kinderlosenzuschlag").notNull().default(false),
    kinderUnter25: smallint("kinder_unter_25").notNull().default(0),
    /** Umlagesätze der Kasse; U1 null ohne Teilnahme (im Minijob gelten die Sätze der Minijob-Zentrale) */
    u1Satz: integer("u1_satz").$type<BasisPoints>(),
    u2Satz: integer("u2_satz").$type<BasisPoints>().notNull().default(0),
    rvBefreit: boolean("rv_befreit").notNull().default(false),
    pauschsteuer: boolean("pauschsteuer").notNull().default(true),
    personengruppe: text("personengruppe").notNull().default(""),
    beitragsgruppen: text("beitragsgruppen").notNull().default(""),
    taetigkeitsschluessel: text("taetigkeitsschluessel").notNull().default(""),
    /** Versicherungsnummer der Rentenversicherung (§ 147 SGB VI) */
    svNummer: text("sv_nummer").notNull().default(""),
    /** Statusfeststellung (§ 7a SGB IV) für Gesellschafter-Geschäftsführer */
    statusfeststellung: text("statusfeststellung", { enum: ["", "beantragt", "versicherungsfrei", "versicherungspflichtig"] })
      .notNull()
      .default(""),
    eintritt: date("eintritt", { mode: "string" }).notNull(),
    austritt: date("austritt", { mode: "string" }),
    iban: text("iban").notNull().default(""),
    /** Monate ohne Lohn in Haben, nach Beginn geordnet und ohne Überschneidung (saveLohnVermerke) */
    lohnVermerke: jsonb("lohn_vermerke").$type<LohnVermerk[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("employees_steuerklasse", sql`${t.steuerklasse} between 1 and 6`),
    check("employees_austritt", sql`${t.austritt} is null or ${t.austritt} >= ${t.eintritt}`),
    index("employees_vorname_trgm_idx").using("gin", sql`haben_unaccent(${t.vorname}) gin_trgm_ops`),
    index("employees_nachname_trgm_idx").using("gin", sql`haben_unaccent(${t.nachname}) gin_trgm_ops`),
  ],
);

/** Lohnlauf eines Monats mit dem Tag der Lohnzahlung */
export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: integer("year").notNull(),
    month: smallint("month").notNull(),
    zahltag: date("zahltag", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("payroll_runs_month").on(t.year, t.month), check("payroll_runs_month_range", sql`${t.month} between 1 and 12`)],
);

/** Abrechnung je Monat und Mitarbeiter; Entwurf bis zum Festschreiben (locked_at), danach gesperrt und versiegelt */
export const payslips = pgTable(
  "payslips",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => payrollRuns.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    year: integer("year").notNull(),
    month: smallint("month").notNull(),
    zahltag: date("zahltag", { mode: "string" }).notNull(),
    mitarbeiter: jsonb("mitarbeiter").$type<PayslipMitarbeiter>().notNull(),
    bestandteile: jsonb("bestandteile").$type<Bestandteil[]>().notNull(),
    brutto: bigint("brutto", { mode: "number" }).$type<Cents>().notNull(),
    steuerBrutto: bigint("steuer_brutto", { mode: "number" }).$type<Cents>().notNull(),
    svBrutto: bigint("sv_brutto", { mode: "number" }).$type<Cents>().notNull(),
    pauschalBrutto: bigint("pauschal_brutto", { mode: "number" }).$type<Cents>().notNull(),
    lohnsteuer: bigint("lohnsteuer", { mode: "number" }).$type<Cents>().notNull(),
    soli: bigint("soli", { mode: "number" }).$type<Cents>().notNull(),
    kirchensteuer: bigint("kirchensteuer", { mode: "number" }).$type<Cents>().notNull(),
    /** Anteile des Beschäftigten und Aufwand des Arbeitgebers (Anteile, Umlagen, Pauschsteuer); Einzelheiten in `sv` */
    svArbeitnehmer: bigint("sv_arbeitnehmer", { mode: "number" }).$type<Cents>().notNull(),
    svArbeitgeber: bigint("sv_arbeitgeber", { mode: "number" }).$type<Cents>().notNull(),
    pauschsteuer: bigint("pauschsteuer", { mode: "number" }).$type<Cents>().notNull(),
    sv: jsonb("sv").$type<SvBeitraege>().notNull(),
    netto: bigint("netto", { mode: "number" }).$type<Cents>().notNull(),
    auszahlung: bigint("auszahlung", { mode: "number" }).$type<Cents>().notNull(),
    steuertage: smallint("steuertage").notNull(),
    svTage: smallint("sv_tage").notNull(),
    stufe: text("stufe", { enum: ["A", "B", "C"] }).notNull(),
    /** Stufe C im Altbestand, einschließlich der versiegelten Bestätigungen */
    gegenpruefen: boolean("gegenpruefen").notNull(),
    gegengeprueft: boolean("gegengeprueft").notNull().default(false),
    hinweise: jsonb("hinweise").$type<string[]>().notNull().default([]),
    /** Neue Abrechnung nach einem Storno: die stornierte */
    replacesId: uuid("replaces_id").references((): AnyPgColumn => payslips.id),
    pdf: bytea("pdf"),
    sha256: text("sha256"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payslips_employee_month").on(t.employeeId, t.year, t.month),
    uniqueIndex("payslips_replaces").on(t.replacesId),
    // Festgeschrieben mit PDF: im Dokumentenspeicher unter `sha256`, bei Zeilen aus der Zeit vor #2835 in `pdf`
    check("payslips_final_has_pdf", sql`${t.lockedAt} is null or ${t.sha256} is not null`),
    check("payslips_month_range", sql`${t.month} between 1 and 12`),
    check("payslips_gegengeprueft", sql`${t.lockedAt} is null or not ${t.gegenpruefen} or ${t.gegengeprueft}`),
  ],
);

/** Storno einer festgeschriebenen Abrechnung; je Abrechnung höchstens eines, nur anhängbar und versiegelt */
export const payslipCancellations = pgTable("payslip_cancellations", {
  id: uuid("id").primaryKey().defaultRandom(),
  payslipId: uuid("payslip_id")
    .notNull()
    .unique()
    .references(() => payslips.id),
  date: date("date", { mode: "string" }).notNull(),
  reason: text("reason").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/*
 * SV-Meldeportal (docs/lohn-plan.md, PR 6): Haben übermittelt nicht an die Sozialversicherung, es erzeugt nur die
 * Ausfüllliste. Hat der Nutzer einen Beitragsnachweis oder eine Meldung im Portal abgegeben, hält er das hier fest, mit
 * Tag, den Werten der Liste zu diesem Zeitpunkt und auf Wunsch dem Protokoll des Portals als Datei. Nur anhängbar; ein
 * versehentlicher Vermerk wird mit einer neuen Zeile zurückgenommen (`revokes_id`), die alte bleibt sichtbar.
 */
export const svPortalFilings = pgTable(
  "sv_portal_filings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Was abgegeben ist, z. B. `beitragsnachweis:2026-11:15027365` oder `anmeldung:<Mitarbeiter>:2026-11-01` */
    gegenstand: text("gegenstand").notNull(),
    art: text("art", { enum: ["beitragsnachweis", "anmeldung", "sofortmeldung", "abmeldung", "jahresmeldung"] }).notNull(),
    titel: text("titel").notNull(),
    employeeId: uuid("employee_id").references(() => employees.id),
    /** Tag der Abgabe im Portal; bei einer Rücknahme der Tag der Rücknahme */
    datum: date("datum", { mode: "string" }).notNull(),
    /** Felder der Ausfüllliste beim Vermerk, um spätere Änderungen zu erkennen */
    werte: jsonb("werte").$type<SvPortalWert[]>().notNull(),
    notiz: text("notiz").notNull().default(""),
    /** Protokoll aus dem Portal im Dokumentenspeicher (storage.ts) */
    protokollSha256: text("protokoll_sha256"),
    protokollDateiname: text("protokoll_dateiname"),
    protokollMimeType: text("protokoll_mime_type"),
    protokollGroesse: integer("protokoll_groesse"),
    /** Rücknahme eines früheren Vermerks */
    revokesId: uuid("revokes_id").references((): AnyPgColumn => svPortalFilings.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sv_portal_filings_gegenstand").on(t.gegenstand),
    uniqueIndex("sv_portal_filings_revokes").on(t.revokesId),
    check(
      "sv_portal_filings_protokoll",
      sql`(${t.protokollSha256} is null) = (${t.protokollDateiname} is null) and (${t.protokollSha256} is null) = (${t.protokollGroesse} is null) and (${t.protokollSha256} is null) = (${t.protokollMimeType} is null)`,
    ),
  ],
);

/** Ein Feld der Ausfüllliste, wie es beim Vermerk stand */
export interface SvPortalWert {
  abschnitt: string;
  name: string;
  wert: string;
}
/**
 * Anmeldungszeitraum der Lohnsteuer je Jahr (§ 41a Abs. 2 EStG), wenn der Nutzer ihn abweichend vom Vorschlag aus der
 * Lohnsteuer des Vorjahres festlegt (das Finanzamt bestimmt ihn). Ein Jahr ohne Zeile folgt dem Vorschlag.
 */
export const lstaTurnus = pgTable("lsta_turnus", {
  year: smallint("year").primaryKey(),
  turnus: text("turnus", { enum: ["monatlich", "vierteljaehrlich", "jaehrlich"] }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Lohnsteuer-Anmeldung (§ 41a EStG): jede Prüfung und Übermittlung, nur anhängen. Eine echt übermittelte Anmeldung
 * bleibt so unverändert; eine Korrektur ist eine neue Zeile als berichtigte Anmeldung (Kz 10) mit allen Kennzahlen.
 */
export const lstaSubmissions = pgTable(
  "lsta_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    year: smallint("year").notNull(),
    /** Zeitraum wie im Schema: 1–12 Monate, 41–44 Kalendervierteljahre, 19 Kalenderjahr */
    zeitraum: smallint("zeitraum").notNull(),
    /** Berichtigte Anmeldung (Kz 10) */
    berichtigt: boolean("berichtigt").notNull().default(false),
    /** Gemeldete Kennzahlen in Cent (LstaKennzahlen aus @haben/core) */
    kennzahlen: jsonb("kennzahlen").$type<LstaKennzahlen>().notNull(),
    kind: text("kind", { enum: ["validate", "test", "send"] }).notNull(),
    ok: boolean("ok").notNull(),
    code: integer("code").notNull(),
    message: text("message").notNull(),
    transferTicket: text("transfer_ticket"),
    requestXml: text("request_xml").notNull(),
    responseXml: text("response_xml").notNull(),
    serverResponseXml: text("server_response_xml").notNull(),
    protocolPdf: bytea("protocol_pdf"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("lsta_submissions_period").on(t.year, t.zeitraum),
    check("lsta_submissions_zeitraum", sql`(${t.zeitraum} between 1 and 12) or (${t.zeitraum} between 41 and 44) or ${t.zeitraum} = 19`),
  ],
);

/** Angaben zu Arbeitnehmer und Arbeitgeber, wie sie in eine Lohnsteuerbescheinigung eingehen (für Ausdruck und Storno) */
export interface LstbAngaben {
  arbeitnehmer: { idnr: string; ordnungsmerkmal: string; vorname: string; nachname: string; geburtsdatum: string; strasse: string; plz: string; ort: string };
  arbeitgeber: { name: string; steuernummer13: string; finanzamt: string; bundesland: string; strasse: string; plz: string; ort: string };
}

/**
 * Elektronische Lohnsteuerbescheinigung (§ 41b EStG) je Arbeitnehmer und Jahr: jede Prüfung und Übermittlung über ERiC und
 * jeder Vermerk einer Übermittlung im ELSTER-Portal, nur anhängen. Eine übermittelte Bescheinigung bleibt so unverändert;
 * Korrektur und Storno sind neue Zeilen, die mit `ref_km_id` auf die vorige verweisen (§ 93c Abs. 3 AO).
 */
export const lstbSubmissions = pgTable(
  "lstb_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    year: smallint("year").notNull(),
    art: text("art", { enum: ["neu", "korrektur", "storno"] }).notNull(),
    /** validate, test, send: über ERiC; portal: vom Nutzer vermerkt, im ELSTER-Portal übermittelt */
    kind: text("kind", { enum: ["validate", "test", "send", "portal"] }).notNull(),
    /** Kennung der Mitteilung; im Portal vergibt ELSTER sie, dann null */
    kmId: text("km_id"),
    refKmId: text("ref_km_id"),
    /** Bescheinigte Werte in Cent (LstbWerte aus @haben/core); null beim Storno und bei einem Vermerk ohne Werte aus Haben */
    werte: jsonb("werte").$type<LstbWerte>(),
    angaben: jsonb("angaben").$type<LstbAngaben>().notNull(),
    /** Tag der Übermittlung */
    datum: date("datum", { mode: "string" }).notNull(),
    grund: text("grund").notNull().default(""),
    ok: boolean("ok").notNull(),
    code: integer("code").notNull(),
    message: text("message").notNull(),
    transferTicket: text("transfer_ticket"),
    requestXml: text("request_xml").notNull(),
    responseXml: text("response_xml").notNull(),
    serverResponseXml: text("server_response_xml").notNull(),
    protocolPdf: bytea("protocol_pdf"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("lstb_submissions_employee_year").on(t.employeeId, t.year),
    // Jede übermittelte Mitteilung hat eine eigene KmId; Prüfungen und Tests dürfen sie wiederholen
    uniqueIndex("lstb_submissions_km_id").on(t.kmId).where(sql`${t.kind} = 'send' and ${t.ok}`),
    check("lstb_submissions_ref", sql`${t.art} = 'neu' or ${t.kind} = 'portal' or ${t.refKmId} is not null`),
  ],
);

/** Token-Verwaltungsereignisse ohne Hash, Geheimnis oder Claims. Nur anhängen, Audit-Log per Trigger. */
export const tokenEvents = pgTable("token_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  actor: text("actor").notNull(),
  tokenId: text("token_id").notNull(),
  kind: text("kind").notNull(),
  action: text("action").notNull(),
  previousResponsibleId: text("previous_responsible_id"),
  responsibleId: text("responsible_id"),
});

/** Idempotenz und Herkunft des Betreiberimports; keine zweite Zahlungs- oder Auswertungsquelle. */
export const externalImports = pgTable(
  "external_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    kind: text("kind", { enum: ["invoice", "quote", "journal"] }).notNull(),
    payloadHash: text("payload_hash").notNull(),
    voucherId: uuid("voucher_id").references(() => lexofficeVouchers.id),
    orderDocumentId: uuid("order_document_id").references(() => legacyOrderDocuments.id),
    entryId: uuid("entry_id").references(() => journalEntries.id),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("external_imports_identity").on(t.source, t.kind, t.externalId),
    uniqueIndex("external_imports_voucher").on(t.voucherId),
    uniqueIndex("external_imports_order").on(t.orderDocumentId),
    uniqueIndex("external_imports_entry").on(t.entryId),
    check(
      "external_imports_target",
      sql`(${t.kind} = 'invoice' and ${t.voucherId} is not null and ${t.orderDocumentId} is null and ${t.entryId} is null)
      or (${t.kind} = 'quote' and ${t.orderDocumentId} is not null and ${t.voucherId} is null and ${t.entryId} is null)
      or (${t.kind} = 'journal' and ${t.entryId} is not null and ${t.voucherId} is null and ${t.orderDocumentId} is null)`,
    ),
  ],
);

/** Bestätigte Zahlungsbezüge, auch für bereits übernommene Journalbuchungen. Nur anhängen; Originale bleiben unverändert. */
export const externalImportSettlements = pgTable(
  "external_import_settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentImportId: uuid("payment_import_id")
      .notNull()
      .references(() => externalImports.id),
    originalImportId: uuid("original_import_id")
      .notNull()
      .references(() => externalImports.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("external_import_settlements_payment").on(t.paymentImportId),
    index("external_import_settlements_original").on(t.originalImportId),
    check("external_import_settlements_different", sql`${t.paymentImportId} <> ${t.originalImportId}`),
  ],
);

/**
 * Eingesetzte Programm- und Datenbankversionen (#841): jeder Start mit einer neuen Haben- oder PostgreSQL-Version (auch eines älteren Stands beim Zurückrollen)
 * hängt genau eine Zeile an. Nur anhängen (Trigger wie bei audit_log) und im Änderungsprotokoll (audit_log) mitgeschnitten, damit auch
 * nachträglich feststeht, welche Programmlogik zu einem Buchungszeitpunkt galt (GoBD, BMF-Schreiben vom 28.11.2019, Rz. 150 und Rz. 154).
 */
export const appVersions = pgTable("app_versions", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  version: text("version").notNull(),
  postgresVersion: text("postgres_version").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  note: text("note"),
});

/** Befund der Prüfung beim Update auf das Journal als einzige Quelle (#1116): Jahr und was abweicht */
export interface JournalUmstellungBefund {
  jahr: number;
  /** Anzeigetext wie im Abgleich; bei Befunden ohne `schluessel` (vor #1229 gespeichert) auch das Merkmal zum Wiedererkennen */
  text: string;
  /** Seit #1229: Bereich, stabiler Schlüssel und beide Beträge des Postens (AbgleichZeile), unabhängig vom Anzeigetext */
  bereich?: string;
  schluessel?: string;
  journal?: number;
  quelle?: number;
}

/**
 * Umstellung von Voranmeldung und EÜR auf das Journal als einzige Quelle (#1116, docs/adr/journal-als-quelle.md): je
 * Prüfung beim Start eine Zeile, nur anhängen und im Änderungsprotokoll. Die letzte Zeile gilt: „offen“ nach der Migration,
 * solange Jahre vor dem früheren Stichjahr (`stichjahr_vorher`, bis dahin company.journal_ab) ungeprüft sind; „bestanden“,
 * wenn sie aus dem Journal so herauskommen wie vorher; „uebernommen“, wenn die Abweichungen ausdrücklich übernommen sind
 * (HABEN_ABWEICHUNG_UEBERNEHMEN), mit den Befunden.
 */
export const journalUmstellung = pgTable("journal_umstellung", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  stichjahrVorher: integer("stichjahr_vorher"),
  ergebnis: text("ergebnis", { enum: ["offen", "bestanden", "uebernommen"] }).notNull(),
  befunde: jsonb("befunde").$type<JournalUmstellungBefund[]>().notNull().default([]),
  version: text("version"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Zugang zum Zahlungsverlauf von Etsy Payments über die Open API v3 (Einstellungen › Bank). Genau eine Zeile, weil
 * Haben einen Shop je Installation anbindet. Das gemeinsame Geheimnis der Etsy-App und die Zugangs- und
 * Erneuerungstoken liegen verschlüsselt in ciphertext; der App-Schlüssel (keystring) ist nicht geheim. Wird die
 * Verbindung getrennt, bleiben Schlüssel und Geheimnis stehen, damit sie ohne neue Eingabe wieder aufgenommen werden kann.
 */
export const etsyConnections = pgTable(
  "etsy_connections",
  {
    /** Es gibt genau eine Verbindung; der feste Wert hält es dabei */
    id: text("id").primaryKey().default("etsy"),
    /** App-Schlüssel der Etsy-App (keystring) */
    keystring: text("keystring").notNull(),
    /** Kennung und Name des Shops, beim Verbinden von Etsy ermittelt */
    shopId: text("shop_id").notNull().default(""),
    shopName: text("shop_name").notNull().default(""),
    /** Gemeinsames Geheimnis, Token und die offene Anmeldung (state, PKCE-Verifier): AES-256-GCM */
    ciphertext: bytea("ciphertext").notNull(),
    /** Erster Tag, den der nächste Abruf holt (Stand des Abrufs, rückt mit jedem Lauf vor) */
    fetchFrom: date("fetch_from").notNull(),
    /** Der in den Einstellungen gewählte erste Monat (1. des Monats) */
    abrufStart: date("abruf_start").notNull(),
    /** Gebühren und Werbung je Monat zu einer Zeile bündeln, wie die Gebührenrechnung sie zeigt */
    sammelzeilen: boolean("sammelzeilen").notNull().default(true),
    /** Wie oft der Zeitplan abruft: stuendlich, taeglich, woechentlich oder monatlich (ab dem 5.) */
    rhythmus: text("rhythmus").notNull().default("taeglich"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("etsy_connections_id", sql`${t.id} = 'etsy'`),
    check("etsy_connections_rhythmus", sql`${t.rhythmus} in ('stuendlich', 'taeglich', 'woechentlich', 'monatlich')`),
  ],
);

/** Verifizierte Meldungen mit Ergebnis für den Finanzabruf; keine Käuferkennungen oder Rohinhalte. */
export const ebayDeletionNotifications = pgTable("ebay_deletion_notifications", {
  id: text("id").primaryKey(),
  eventAt: timestamp("event_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  result: text("result", { enum: ["keine_kaeuferdaten_finanzaufbewahrung"] }).notNull(),
});

/** Kurzlebige OAuth-Anmeldung, an den Inhaber gebunden. Zugang und Token liegen ausschließlich im Chiffrat. */
export const pspOAuth = pgTable("psp_oauth", {
  id: text("id").primaryKey(),
  actor: text("actor").notNull(),
  provider: text("provider").notNull(),
  phase: text("phase").notNull(),
  ciphertext: bytea("ciphertext").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Zugänge zu Zahlungsdienstleistern über ihre API (Einstellungen › Bank, #1729), eine Zeile je Verbindung. Gemeinsam für
 * alle Anbieter mit Adapter (modules/zahlungsdienstleister/anbieter.ts); welcher es ist, sagt `provider`. Mehrere Verbindungen
 * beim selben Anbieter gehen, jede schreibt in ihr eigenes Konto. Der Zugang (Schlüssel, Client-ID und Secret, Tokens) liegt
 * als JSON-Objekt AES-256-GCM-verschlüsselt in ciphertext; `account_id` ist die Kennung des Kontos beim Anbieter, beim Speichern
 * über die API ermittelt und Kennung der Quellenbindung. Eigenheiten des Anbieters (PayPal: Sandbox, Zeitzone) stehen in
 * `config`, geprüft vom Adapter. Wird eine Verbindung entfernt, verschwindet die Zeile mit dem Abrufstand.
 */
export const pspConnections = pgTable(
  "psp_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Anbieter, Schlüssel eines Adapters (stripe, paypal …); eine Liste in der Datenbank gibt es bewusst nicht */
    provider: text("provider").notNull(),
    /** Frei gewählter Name, etwa „Shop DE“ */
    name: text("name").notNull(),
    /** Konto des Zahlungsdienstleisters in Haben; leer: das älteste noch freie Konto des Anbieters, beim ersten Abruf gesetzt */
    bankAccountId: uuid("bank_account_id").references(() => bankAccounts.id, { onDelete: "set null" }),
    /** Kennung des Kontos beim Anbieter, beim Speichern ermittelt */
    accountId: text("account_id").notNull(),
    /** Letzte Zeichen des Schlüssels oder der Client-ID für die Anzeige, ohne sie zu verraten */
    keyHint: text("key_hint").notNull().default(""),
    /** Eigenheiten des Anbieters, nicht geheim */
    config: jsonb("config").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    /** Der Zugang als JSON-Objekt: AES-256-GCM */
    ciphertext: bytea("ciphertext").notNull(),
    /** Bis wann der Zugang gilt, wenn der Anbieter es sagt (etwa eine Anmeldung, die abläuft); nicht geheim */
    zugangGueltigBis: timestamp("zugang_gueltig_bis", { withTimezone: true }),
    /** Erster Tag, den der nächste Abruf holt (Stand des Abrufs, rückt mit jedem Lauf vor) */
    fetchFrom: date("fetch_from").notNull(),
    /** Der in den Einstellungen gewählte erste Tag */
    abrufStart: date("abruf_start").notNull(),
    /** Wie oft der Zeitplan abruft: stuendlich, taeglich oder woechentlich */
    rhythmus: text("rhythmus").notNull().default("taeglich"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("psp_connections_konto_beim_anbieter").on(t.provider, t.accountId),
    uniqueIndex("psp_connections_konto").on(t.bankAccountId),
    check("psp_connections_provider", sql`${t.provider} ~ '^[a-z][a-z0-9]*$'`),
    check("psp_connections_rhythmus", sql`${t.rhythmus} in ('stuendlich', 'taeglich', 'woechentlich')`),
  ],
);

/** Empfangszugang für eBay: ohne Zeile automatisch, nach dem Trennen einer gewählten Verbindung erneut wählen. */
export const ebayDeletionSettings = pgTable(
  "ebay_deletion_settings",
  {
    id: smallint("id").primaryKey().default(1),
    connectionId: uuid("connection_id").references(() => pspConnections.id, { onDelete: "set null" }),
  },
  (t) => [check("ebay_deletion_settings_single_row", sql`${t.id} = 1`)],
);

/**
 * Angaben zum Betrieb für die Verfahrensdokumentation (#860), genau eine Zeile (id = 1): was Haben nicht wissen kann.
 * Felder und Längen aus dem gemeinsamen Schema in @speicherstadt/gobd-kern/verfahrensdoku; Firma, Rechtsform und Anschrift
 * kommen aus den Firmendaten. Jede Änderung steht im Audit-Log (Rz. 154: nachvollziehbare Änderungshistorie).
 */
export const procedureDetails = pgTable(
  "procedure_details",
  {
    id: smallint("id").primaryKey().default(1),
    verantwortlich: text("verantwortlich").notNull().default(""),
    datensicherung: text("datensicherung").notNull().default(""),
    aufbewahrungsort: text("aufbewahrungsort").notNull().default(""),
    papierbelege: text("papierbelege").notNull().default(""),
    serverbetrieb: text("serverbetrieb").notNull().default(""),
    schluesselablage: text("schluesselablage").notNull().default(""),
    ergaenzungen: text("ergaenzungen").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("procedure_details_single_row", sql`${t.id} = 1`)],
);

/**
 * Weitergabe festgeschriebener Rechnungen an ein Dokumentenarchiv (Ablage), genau eine Zeile (id = 1): Haben
 * schickt jede ab `since` festgeschriebene Rechnung als multipart/form-data an `url`. Ohne Produktnamen: Feldname,
 * Kopfzeile und Zusatzfelder stellt der Inhaber so ein, wie es sein Archiv verlangt. Der Wert der Kopfzeile (meist ein
 * Token) steht verschlüsselt in `ciphertext`, das haben_audit auslässt.
 */
export const archiveTarget = pgTable(
  "archive_target",
  {
    id: smallint("id").primaryKey().default(1),
    url: text("url").notNull(),
    /** Name des Formularfelds mit der Datei, z. B. datei oder document */
    fileField: text("file_field").notNull(),
    /** Kopfzeile für die Anmeldung, z. B. Authorization; ihr Wert in ciphertext */
    headerName: text("header_name"),
    ciphertext: bytea("ciphertext"),
    /** Feste Zusatzfelder; im Wert stehen Platzhalter wie {nummer} */
    fields: jsonb("fields").$type<{ name: string; value: string }[]>().notNull().default([]),
    /** original: E-Rechnung wie festgeschrieben (ZUGFeRD-PDF oder XRechnung-XML); pdf: immer das PDF */
    file: text("file", { enum: ["original", "pdf"] })
      .notNull()
      .default("original"),
    /** Link auf das Dokument im Archiv mit {id} aus der Antwort, z. B. https://archiv.example/dokumente/{id} */
    linkTemplate: text("link_template"),
    enabled: boolean("enabled").notNull().default(true),
    /** Rechnungen, die ab hier festgeschrieben werden, gehen an url; neu gesetzt beim ersten Speichern und bei neuer Adresse */
    since: timestamp("since", { withTimezone: true }).notNull().defaultNow(),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("archive_target_single_row", sql`${t.id} = 1`)],
);

/** Je Rechnung und Adresse eine Weitergabe mit ihrem Ergebnis; übertragen wird nur einmal */
export const archiveDeliveries = pgTable(
  "archive_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    url: text("url").notNull(),
    filename: text("filename").notNull(),
    /** SHA-256 der gesendeten Datei, wie an der Rechnung gespeichert */
    sha256: text("sha256").notNull(),
    status: text("status", { enum: ["uebertragen", "fehler"] }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    httpStatus: integer("http_status"),
    /** id aus der JSON-Antwort des Archivs, falls es eine nennt */
    archiveId: text("archive_id"),
    /** Link auf das Dokument im Archiv, aus der Link-Vorlage beim Übertragen */
    link: text("link"),
    error: text("error"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("archive_deliveries_invoice_url").on(t.invoiceId, t.url)],
);

/**
 * Webhooks (#3186): Haben meldet Ereignisse wie „Rechnung festgeschrieben“ per POST an `url`, signiert nach Standard
 * Webhooks. Angelegt in den Einstellungen oder über die REST-API (dann mit dem Token, das ihn angelegt hat). Das
 * Signatur-Secret steht verschlüsselt in `ciphertext`, das haben_audit auslässt.
 */
export const webhooks = pgTable("webhooks", {
  id: uuid("id").primaryKey().defaultRandom(),
  url: text("url").notNull(),
  /** Ereignisarten aus WEBHOOK_EREIGNISSE, etwa rechnung.festgeschrieben */
  events: text("events").array().notNull(),
  /** Frei gewählte Bezeichnung, etwa der Name des Workflows in n8n */
  description: text("description").notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  ciphertext: bytea("ciphertext").notNull(),
  /**
   * API-Token, das den Webhook angelegt hat; null: in den Einstellungen angelegt, ohne Prüfung eines Tokens. Ein gelöschtes
   * Token nimmt seine Webhooks deshalb mit, statt sie still zu Webhooks des Inhabers zu machen
   */
  tokenId: uuid("token_id").references(() => mcpTokens.id, { onDelete: "cascade" }),
  /** Adresse von Haben beim Anlegen oder Fortsetzen; eine Kopie unter anderer Adresse (Testinstanz aus dem Backup) stellt nichts zu */
  habenUrl: text("haben_url").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Zustellungen der Webhooks (Outbox): Eine Aktion legt je passendem Webhook eine Zeile in ihrer eigenen Transaktion an,
 * der Zusteller sendet danach. Alle Zeilen eines Ereignisses teilen `eventId` (Kopfzeile webhook-id). Betriebsdaten
 * wie backup_status: ohne Audit-Log und Siegel; nach 30 Tagen gelöscht.
 */
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    webhookId: uuid("webhook_id")
      .notNull()
      .references(() => webhooks.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").notNull(),
    type: text("type").notNull(),
    objectId: uuid("object_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    status: text("status", { enum: ["offen", "zugestellt", "aufgegeben"] })
      .notNull()
      .default("offen"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** Ein Zusteller hat die Zeile bis hierhin übernommen; danach darf ein anderer sie holen (mehrere App-Container) */
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    httpStatus: integer("http_status"),
    error: text("error"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (t) => [
    check("webhook_deliveries_status", sql`${t.status} in ('offen', 'zugestellt', 'aufgegeben')`),
    index("webhook_deliveries_faellig").on(t.status, t.nextAttemptAt),
    index("webhook_deliveries_webhook").on(t.webhookId, t.occurredAt),
  ],
);

/**
 * Rechnungen, die der Abgleich für rechnung.bezahlt schon als bezahlt kennt (#3186). Bezahlt ergibt sich aus vielen
 * Wegen (Bank, Kasse, Verrechnung, Ausbuchung); der Abgleich im Takt des Zustellers vergleicht und meldet jede Rechnung
 * einmal. Betriebsdaten wie webhook_deliveries: ohne Audit-Log.
 */
export const webhookBezahlt = pgTable("webhook_bezahlt", {
  invoiceId: uuid("invoice_id")
    .primaryKey()
    .references(() => invoices.id),
  gemeldetAt: timestamp("gemeldet_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Stand der Zahlungen je Rechnung für rechnung.zahlung (#3551): Zahl der Zeilen aus Bank, Kasse, Verrechnung und
 * Ausbuchung. Diese Tabellen nehmen nur an, eine Aufhebung ist eine Gegenzeile; ändert sich die Zahl, meldet der Abgleich.
 */
export const webhookRechnungZahlung = pgTable("webhook_rechnung_zahlung", {
  invoiceId: uuid("invoice_id")
    .primaryKey()
    .references(() => invoices.id),
  zeilen: integer("zeilen").notNull(),
  gemeldetAt: timestamp("gemeldet_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Belege, die der Abgleich für beleg.bezahlt schon als bezahlt kennt (#3499), wie webhook_bezahlt für Rechnungen */
export const webhookBelegBezahlt = pgTable("webhook_beleg_bezahlt", {
  documentId: uuid("document_id")
    .primaryKey()
    .references(() => documents.id),
  gemeldetAt: timestamp("gemeldet_at", { withTimezone: true }).notNull().defaultNow(),
});
