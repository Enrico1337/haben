import { getTableColumns, type Table } from "drizzle-orm";
// Direkt aus dem Schema statt über db/index.ts: felder.test.ts läuft ohne Datenbank
import * as schema from "../../db/schema.ts";

/*
 * Welche Spalten der Export der Einstellungen mitnimmt (#488) und welche er bewusst auslässt, je Tabelle mit Grund.
 * felder.test.ts prüft, dass jede Spalte in genau einer der beiden Listen steht: Eine neue Spalte muss jemand
 * zuordnen, statt still mitzugehen oder still zu fehlen. Zugangsdaten bleiben draußen, die richtet man in der neuen
 * Instanz bewusst neu ein; ebenso alles, was nur für diese Instanz gilt (Bestätigungen, Freigaben, Zählerstände).
 */

type Spalte<T extends Table> = keyof T["_"]["columns"] & string;

type Felder<T extends Table, K extends Spalte<T>> = {
  table: T;
  mit: readonly K[];
  ohne: Partial<Record<Exclude<Spalte<T>, K>, string>>;
};

const felder = <T extends Table, const K extends Spalte<T>>(
  table: T,
  mit: readonly K[],
  ohne: Partial<Record<Exclude<Spalte<T>, K>, string>>,
): Felder<T, K> => ({
  table,
  mit,
  ohne,
});

const ANGELEGT = "Zeitpunkt der Anlage in dieser Instanz";
const GEAENDERT = "Zeitpunkt der letzten Änderung in dieser Instanz";
const ANGELEGT_VON = "Person aus dieser Instanz";
const EINE_ZEILE = "Tabelle mit genau einer Zeile";

export const FELDER = {
  company: felder(
    schema.company,
    [
      "name",
      "strasse",
      "plz",
      "ort",
      "postanschriftAdresszusatz",
      "postanschriftStrasse",
      "postanschriftPlz",
      "postanschriftOrt",
      "email",
      "telefon",
      "steuernummer",
      "ustId",
      "weeeNummer",
      "finanzamt",
      "bundesland",
      "versteuerung",
      "kleinunternehmer",
      "regelbesteuerungAb",
      "ohneVorsteuerabzug",
      "kontenrahmen",
      "rechtsform",
      "wirtschaftsjahrBeginn",
      "sitz",
      "registergericht",
      "registernummer",
      "geschaeftsfuehrer",
      "aufsichtsratVorsitz",
      "bank",
      "iban",
      "bic",
      "kontoinhaber",
      "glaeubigerId",
      "foundedOn",
      "einkunftsart",
      "taetigkeit",
      "paymentTermDays",
      "skonto",
      "zahlungssatz",
      "schlusssatzAngebot",
      "defaultFormat",
      "paymentPlanTemplates",
      "invoiceNumberFormat",
      "quoteNumberFormat",
      "deliveryNoteNumberFormat",
      "orderConfirmationNumberFormat",
      "invoiceCounterRunning",
      "quoteCounterRunning",
      "orderConfirmationCounterRunning",
      "deliveryNoteCounterRunning",
      "customerNumberFormat",
      // Die Kontakte behalten ihre Kundennummern, der Zähler muss dahinter weiterlaufen
      "customerNumberNext",
      "datevBeraterNr",
      "datevMandantNr",
      "datevPersonenkontenAb",
      "taxpayer",
      "privateShares",
      "dunning",
      "tageskurs",
      "navColor",
      "navLogo",
      "archiveSearch",
      "mindestbestand",
      "liquiditaetLohn",
      "liquiditaetZahlungsverhalten",
      // Nur ob die Firmendaten bewusst gespeichert waren: Der Import setzt den Zeitpunkt dann neu, sonst bleibt er leer
      "companySavedAt",
    ],
    {
      id: EINE_ZEILE,
      bilanzAbJahr: "Gehört zu den Büchern und ihrer geprüften Eröffnung, nicht zu übertragbaren Einstellungen",
      bilanzEinstieg: "Gehört zum festgeschriebenen Bilanzbeginn dieser Buchhaltung",
      journalAb: "Gelesen wird es nicht mehr (#1116), es entfällt mit modules/umstellung",
      calendarTokenHash: "Kalender-Abo der Fristen ist ein Zugang, in der neuen Instanz neu anlegen",
      calendarTokenCreatedBy: "Gehört zum Kalender-Abo",
      calendarTokenResponsibleId: "Gehört zum Kalender-Abo",
      calendarTokenDisabledAt: "Gehört zum Kalender-Abo",
      calendarTokenDisabledReason: "Gehört zum Kalender-Abo",
      mcpEnabled: "Zugang für KI-Assistenten und API schaltet man in der neuen Instanz bewusst ein",
      extractionPaused: "Warteschlange der KI-Auslesung gehört zu den Belegen dieser Instanz",
      extractionMaxTokensPerRequest: "Grenzen gehören zum KI-Dienst, den jede Instanz in ihrer Umgebung einrichtet",
      extractionRequestsPerMinute: "Grenzen gehören zum KI-Dienst, den jede Instanz in ihrer Umgebung einrichtet",
      extractionTokensPerMinute: "Grenzen gehören zum KI-Dienst, den jede Instanz in ihrer Umgebung einrichtet",
      extractionMaxParallel: "Grenzen gehören zum KI-Dienst, den jede Instanz in ihrer Umgebung einrichtet",
      invoiceCounterPerCustomer: "Zähler je Kunde bleibt eine Einstellung der Instanz; die Kreise hängen an den Kontakten und zählen dort neu (#1426)",
      quoteCounterPerCustomer: "Zähler je Kunde bleibt eine Einstellung der Instanz; die Kreise hängen an den Kontakten und zählen dort neu (#1426)",
      elsterDatenschutzAt: "Bestätigung der Datenschutzhinweise gilt für die Instanz, in der sie gegeben wurde (ERiC-Lizenz § 5)",
      mehrereBetriebe:
        "Gehört zu den Betrieben (#484) und den Kostenstellen mit ihnen, die der Export nicht mitnimmt; in der neuen Instanz mit ihnen einschalten",
      sphaeren: "Gehört zu den Kostenstellen mit ihren Sphären (#497), die der Export nicht mitnimmt; in der neuen Instanz mit ihnen einschalten",
      updatedAt: GEAENDERT,
    },
  ),
  einrichtung: felder(schema.einrichtung, ["ausgeblendeteBereiche", "fragenAt", "offen"], { id: EINE_ZEILE, updatedAt: GEAENDERT }),
  letterheadProfiles: felder(schema.letterheadProfiles, ["id", "name", "isDefault", "settings"], { updatedAt: GEAENDERT }),
  companyLogo: felder(schema.companyLogo, ["format", "logo"], { id: EINE_ZEILE, sha256: "Ergibt sich aus der Datei", createdAt: ANGELEGT }),
  letterheadBackground: felder(schema.letterheadBackground, ["format", "background"], {
    id: EINE_ZEILE,
    sha256: "Ergibt sich aus der Datei",
    createdAt: ANGELEGT,
  }),
  customFonts: felder(schema.customFonts, ["filename", "font"], {
    id: "Bekommt in der neuen Instanz eine neue ID; nichts verweist darauf",
    family: "Ergibt sich aus der Datei",
    style: "Ergibt sich aus der Datei",
    sha256: "Ergibt sich aus der Datei",
    embeddingRestricted: "Ergibt sich aus der Datei",
    createdAt: ANGELEGT,
  }),
  belegLayouts: felder(schema.belegLayouts, ["id", "name", "art", "source", "schemaVersion", "packages"], {
    sha256: "Ergibt sich aus dem Quelltext",
    approvedSha256: "Ergibt sich beim Import aus dem Quelltext; die Pakete lädt man in der neuen Instanz auf Klick nach, wie nach einem Restore",
    createdAt: ANGELEGT,
    updatedAt: GEAENDERT,
  }),
  units: felder(schema.units, ["id", "label", "code", "archivedAt"], { createdAt: ANGELEGT }),
  articles: felder(
    schema.articles,
    [
      "id",
      "number",
      "description",
      "detail",
      "descriptionEn",
      "detailEn",
      "unit",
      "unitPrice",
      "taxRate",
      "priceIncludesTax",
      "arbeitskosten",
      "note",
      "sevdeskId",
      "archivedAt",
    ],
    { createdAt: ANGELEGT, updatedAt: GEAENDERT },
  ),
  bankverbindungen: felder(schema.bankverbindungen, ["id", "bezeichnung", "iban", "bic", "bank", "kontoinhaber"], { createdAt: ANGELEGT }),
  contacts: felder(
    schema.contacts,
    [
      "id",
      "bankverbindungId",
      "kundennummer",
      "isCustomer",
      "isSupplier",
      "isSammelkontakt",
      "lieferantennummer",
      "name",
      "adresszusatz",
      "strasse",
      "plz",
      "ort",
      "land",
      "vatTerritory",
      "email",
      "telefon",
      "kommunikation",
      "ustId",
      "iban",
      "leitwegId",
      "unsereLieferantennummer",
      "defaultFormat",
      "skonto",
      "lieferanschriften",
      "language",
      "taxTreatment",
      "taxExemption",
      // Herkunft aus einem Umzug: Holt die neue Instanz das Archiv aus demselben Programm, findet sie den Kontakt wieder
      "lexofficeId",
      "sevdeskId",
      "fastbillId",
      "mocoId",
      "papierkramId",
      "debitorNr",
      "kreditorNr",
      "hourlyRateCents",
      // Referenz eines Dienstes (#3500): Er findet den Kontakt auch nach dem Umzug über die REST-API wieder
      "externalSource",
      "externalId",
      "archivedAt",
    ],
    { version: "Zählt die Fassungen für festgeschriebene Belege dieser Instanz, beginnt neu", createdAt: ANGELEGT, updatedAt: GEAENDERT },
  ),
  contactPersons: felder(schema.contactPersons, ["id", "contactId", "name", "email", "telefon", "funktion", "anrede", "deactivatedAt"], {
    createdBy: ANGELEGT_VON,
    createdAt: ANGELEGT,
  }),
  textBlocks: felder(schema.textBlocks, ["id", "name", "kind", "text", "contactId", "standardFuer", "archivedAt"], {
    createdAt: ANGELEGT,
    updatedAt: GEAENDERT,
  }),
  ownAccounts: felder(schema.ownAccounts, ["id", "kontenrahmen", "account", "name", "parentCategory", "archivedAt"], {
    createdBy: ANGELEGT_VON,
    createdAt: ANGELEGT,
    updatedAt: GEAENDERT,
  }),
  mailSettings: felder(
    schema.mailSettings,
    ["fromAddress", "fromName", "replyTo", "reminderTo", "remindersEnabled", "reminderDays", "templates", "namedTemplates", "pruefwertMail"],
    {
      id: EINE_ZEILE,
      transport: "Zugang zum Versand, in der neuen Instanz neu einrichten",
      host: "Zugang zum Versand",
      port: "Zugang zum Versand",
      secure: "Zugang zum Versand",
      username: "Zugang zum Versand",
      ciphertext: "Geheimnis",
      graphTenantId: "Zugang zum Versand",
      graphClientId: "Zugang zum Versand",
      graphAuth: "Zugang zum Versand",
      graphThumbprint: "Zugang zum Versand",
      graphMailbox: "Zugang zum Versand",
      sentFolder: "Zugang zum Versand: Ordner im Postfach dieses Zugangs",
      imapHost: "Zugang zum Versand",
      updatedAt: GEAENDERT,
    },
  ),
  quoteDefaultAttachments: felder(schema.quoteDefaultAttachments, ["filename", "mimeType", "sha256"], {
    id: "Die neue Instanz vergibt eigene",
    size: "Ergibt sich aus der Datei",
    createdAt: ANGELEGT,
  }),
  customPages: felder(schema.customPages, ["name", "url", "position", "openMode"], { id: "Nichts verweist darauf", createdAt: ANGELEGT, updatedAt: GEAENDERT }),
  // Fragt die Einrichtung ab; ohne ihn stünde die neue Instanz ohne Rückfrage auf „monatlich“
  vatFrequencies: felder(schema.vatFrequencies, ["year", "fromMonth", "frequency"], { updatedAt: GEAENDERT }),
  procedureDetails: felder(
    schema.procedureDetails,
    ["verantwortlich", "datensicherung", "aufbewahrungsort", "papierbelege", "serverbetrieb", "schluesselablage", "ergaenzungen"],
    { id: EINE_ZEILE, updatedAt: GEAENDERT },
  ),
} as const;

/** Die Spalten aus `mit` als Auswahl für `db.select(…)` */
export function auswahl<T extends Table, K extends Spalte<T>>({ table, mit }: Felder<T, K>): Pick<T["_"]["columns"], K> {
  const alle = getTableColumns(table);
  return Object.fromEntries(mit.map((key) => [key, alle[key]])) as Pick<T["_"]["columns"], K>;
}
