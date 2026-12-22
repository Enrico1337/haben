import {
  emailText,
  kommunikationAusText,
  type KommunikationEintrag,
  normalizeUstId,
  PERSONENKONTO_LABEL,
  type PersonenkontoRolle,
  personenkontoProblem,
  sortSkonto,
  type TaxTreatment,
  telefonText,
  vatTerritoriesFor,
} from "@haben/core";
import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { isUniqueViolation } from "../../errors.ts";
import { melden } from "../webhooks/index.ts";
import { assertBankverbindungWaehlbar } from "./bankverbindungen.ts";
import type { ContactInput } from "./contact-input.ts";
import type { ContactReference } from "./contact-reference.ts";
import { contactSearchFilter } from "./contact-search.ts";
import { assertIban, assertPlz, assertUstId, ContactError } from "./contact-feldpruefung.ts";
import { takeCustomerNumber } from "./customer-numbers.ts";
import { customerNumberLocked } from "./kundennummer-sperre.ts";
import { assertLedgerAccountsFree } from "./reserved-ledger-accounts.ts";

export { contactSchema, type ContactInput } from "./contact-input.ts";

export type ContactRole = "kunde" | "lieferant";

export type Contact = typeof schema.contacts.$inferSelect;

export { ContactError } from "./contact-feldpruefung.ts";

/** Gesamtzahl für die Kontaktliste, einschließlich archivierter Kontakte. */
export const contactCount = () => db.$count(schema.contacts);

/** Kontakte nach Name; mit role nur Kunden bzw. nur Lieferanten (wer beides ist, steht in beiden) */
export async function listContacts(includeArchived = false, role?: ContactRole, query = ""): Promise<Contact[]> {
  const roleFilter = role === "kunde" ? eq(schema.contacts.isCustomer, true) : role === "lieferant" ? eq(schema.contacts.isSupplier, true) : undefined;
  return db
    .select()
    .from(schema.contacts)
    .where(and(includeArchived ? undefined : isNull(schema.contacts.archivedAt), roleFilter, query ? contactSearchFilter(query, true) : undefined))
    .orderBy(asc(schema.contacts.name));
}

/**
 * Meldung, wenn ein Kontakt in der Rolle nicht gewählt werden kann (Kunde bei Rechnung, Angebot, Vorlage und Textbaustein,
 * Lieferant bei Beleg und Dauerbeleg), sonst null. Das Formular zeigt nur passende Kontakte; geprüft wird hier, weil auch
 * die API und ein veraltetes Formular Kontakte zuordnen. Fehlt der Kontakt, gilt `missing`.
 */
export async function contactRoleProblem(client: Db | Tx, contactId: string, role: ContactRole, missing = "Kontakt nicht gefunden."): Promise<string | null> {
  const [contact] = await client
    .select({ name: schema.contacts.name, isCustomer: schema.contacts.isCustomer, isSupplier: schema.contacts.isSupplier })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, contactId));
  if (!contact) return missing;
  if (role === "kunde" ? contact.isCustomer : contact.isSupplier) return null;
  const label = role === "kunde" ? "Kunde" : "Lieferant";
  return `„${contact.name}“ ist kein ${label}. Setze beim Kontakt den Haken „${label}“, dann lässt er sich hier wählen.`;
}

/** Kontakt mit gleicher USt-IdNr., als Hinweis beim Anlegen oder Ändern (ContactForm) */
export interface UstIdMatch {
  id: string;
  name: string;
  ustId: string;
  isCustomer: boolean;
  isSupplier: boolean;
  archived: boolean;
}

/** Gespeichert ist die Nummer, wie sie eingegeben wurde; verglichen wird wie normalizeUstId (ohne Punkte und Bindestriche, GR als EL) */
const ustIdWieNormalisiert = sql`regexp_replace(regexp_replace(upper(${schema.contacts.ustId}), '[[:space:]./-]', '', 'g'), '^GR', 'EL')`;

/**
 * Kontakte aller Rollen mit derselben USt-IdNr., auch archivierte; excludeId nimmt den Kontakt aus, den das Formular
 * gerade ändert. Der Hinweis soll eine Dublette verhindern, ohne Kontakte still zusammenzuführen. Aus mehr als fünf
 * Treffern bleiben die ersten fünf; wanted (die Rollen des neuen Kontakts) stellt die Kontakte voran, die alle diese
 * Rollen haben, denn nur einen solchen kann man statt eines neuen wählen.
 */
export async function findContactsByUstId(
  ustId: string,
  excludeId?: string,
  wanted: { isCustomer?: boolean; isSupplier?: boolean } = {},
): Promise<UstIdMatch[]> {
  const nummer = normalizeUstId(ustId);
  if (!nummer) return [];
  const rows = await db
    .select({
      id: schema.contacts.id,
      name: schema.contacts.name,
      ustId: schema.contacts.ustId,
      isCustomer: schema.contacts.isCustomer,
      isSupplier: schema.contacts.isSupplier,
      archivedAt: schema.contacts.archivedAt,
    })
    .from(schema.contacts)
    .where(and(sql`${ustIdWieNormalisiert} = ${nummer}`, excludeId ? ne(schema.contacts.id, excludeId) : undefined))
    // Aktive zuerst: Ein archivierter Kontakt darf einen aktiven mit derselben USt-IdNr. nicht verdecken; dann die mit den
    // gewünschten Rollen, damit sie nicht hinter fünf anderen aus der Liste fallen
    .orderBy(
      sql`${schema.contacts.archivedAt} is not null`,
      sql`not (${wanted.isCustomer ? schema.contacts.isCustomer : sql`true`} and ${wanted.isSupplier ? schema.contacts.isSupplier : sql`true`})`,
      asc(schema.contacts.name),
    )
    .limit(5);
  return rows.map(({ archivedAt, ...rest }) => ({ ...rest, archived: archivedAt !== null }));
}

export async function getContact(id: string) {
  const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, id));
  if (!contact) return null;
  const versions = await db
    .select({ version: schema.contactVersions.version, createdAt: schema.contactVersions.createdAt })
    .from(schema.contactVersions)
    .where(eq(schema.contactVersions.contactId, id))
    .orderBy(desc(schema.contactVersions.version));
  return { contact, versions };
}

/** Eine Vorschrift nach § 4 hat am Kontakt nur „steuerfrei“, wie die Auswahl am Entwurf (kontaktSteuerVorgabe) */
const mitVorschrift = (treatment: TaxTreatment | null) => treatment === "steuerfrei";

function clean(input: ContactInput, bisher: KommunikationEintrag[] = []) {
  const isCustomer = input.isCustomer ?? true;
  const isSupplier = input.isSupplier ?? false;
  if (!isCustomer && !isSupplier) throw new ContactError("Ein Kontakt ist Kunde oder Lieferant oder beides.");
  if (input.vatTerritory && !vatTerritoriesFor(input.land).includes(input.vatTerritory)) {
    throw new ContactError("Das Umsatzsteuer-Sondergebiet passt nicht zum Land.", { felder: ["vatTerritory"] });
  }
  for (const rolle of ["debitor", "kreditor"] as const) {
    const nr = input[`${rolle}Nr`];
    const problem = nr == null ? null : personenkontoProblem(rolle, nr);
    if (problem) throw new ContactError(problem, { felder: [`${rolle}Nr`] });
  }
  if (input.isSammelkontakt && !isCustomer) throw new ContactError("Ein Sammelkontakt gibt es nur für Kunden.", { felder: ["isSammelkontakt"] });
  const kommunikation = input.kommunikation ?? kommunikationAusText({ email: input.email, telefon: input.telefon }, bisher);
  return {
    ...input,
    isCustomer,
    isSupplier,
    // Wer kein Kunde mehr ist, ist auch kein Sammelkontakt mehr
    ...(isCustomer ? {} : { isSammelkontakt: false }),
    lieferantennummer: input.lieferantennummer?.trim() || null,
    kundennummer: input.kundennummer || null,
    kommunikation,
    email: emailText(kommunikation),
    telefon: telefonText(kommunikation),
    ustId: input.ustId.replace(/\s/g, "").toUpperCase(),
    iban: input.iban.replace(/\s/g, "").toUpperCase(),
    ...(input.skonto === undefined ? {} : { skonto: input.skonto && sortSkonto(input.skonto) }),
    // Die Vorschrift gehört nur zu „steuerfrei“ (#2512): nur zusammen mit der Behandlung; fehlt sie, bleiben beide, wie sie sind
    taxExemption: input.taxTreatment === undefined ? undefined : mitVorschrift(input.taxTreatment) ? (input.taxExemption ?? null) : null,
  };
}

/** Mit `reference` die Referenz eines Dienstes (#3500); dieselbe Referenz liefert createContactForReference, nicht diese Funktion */
export async function createContact(actor: string, input: ContactInput, reference?: ContactReference): Promise<Contact> {
  assertPlz(input);
  assertIban(input);
  assertUstId(input);
  return withActor(actor, async (tx) => {
    const contact = await insertContact(tx, input, { reference });
    await melden(tx, "kontakt.angelegt", contact.id);
    return contact;
  });
}

/**
 * Legt einen Kontakt in der laufenden Transaktion an; auch für den CSV-Import, der alle Zeilen in einer Transaktion anlegt.
 * `id` und `vergeben: false` nur für die Übernahme aus einer anderen Instanz (#488): Ansprechpartner und Textbausteine
 * behalten ihren Kontakt, und ein Kunde ohne Nummer bleibt ohne, wie er dort war.
 */
export async function insertContact(
  tx: Tx,
  input: ContactInput,
  { id, vergeben = true, reference }: { id?: string; vergeben?: boolean; reference?: ContactReference } = {},
): Promise<Contact> {
  const values = clean(input);
  await assertBankverbindungWaehlbar(tx, values.bankverbindungId);
  // Ohne eigene Nummer vergibt Haben die nächste, wenn in den Einstellungen ein Format steht; nur an Kunden,
  // ein reiner Lieferant hat keine Kundennummer (#224)
  // Eine eigene Nummer geht immer über die Sperre der Firmenzeile, damit keine gleichzeitige Vergabe sie doppelt nimmt
  const kundennummer = values.kundennummer || (vergeben && values.isCustomer) ? await takeCustomerNumber(tx, values.kundennummer) : null;
  await assertLedgerAccountsFree(tx, values, null, personenkontoError);
  const [created] = await samePersonenkonto(tx, () =>
    tx
      .insert(schema.contacts)
      .values({ ...values, kundennummer, ...reference, ...(id ? { id } : {}) })
      .returning(),
  );
  return created!;
}

const personenkontoError = (message: string, rolle: PersonenkontoRolle) => new ContactError(message, { felder: [`${rolle}Nr`] });

/**
 * Debitor und Kreditor sind eindeutig (Unique-Constraints in contacts). Statt des Fehlers der Datenbank nennt die Meldung
 * den Kontakt, der die Nummer schon hat. Ein Savepoint hält die Transaktion des Aufrufers für die Abfrage benutzbar.
 */
async function samePersonenkonto<T>(tx: Tx, write: () => Promise<T>): Promise<T> {
  try {
    return await tx.transaction(write);
  } catch (error) {
    for (const rolle of ["debitor", "kreditor"] as const) {
      if (!isUniqueViolation(error, `contacts_${rolle}_nr_unique`)) continue;
      const nr = Number(/\((\d+)\)/.exec(String((error as { cause?: { detail?: string } }).cause?.detail))?.[1]);
      const column = rolle === "debitor" ? schema.contacts.debitorNr : schema.contacts.kreditorNr;
      const [owner] = Number.isFinite(nr) ? await tx.select({ name: schema.contacts.name }).from(schema.contacts).where(eq(column, nr)) : [];
      throw new ContactError(`${PERSONENKONTO_LABEL[rolle]} ${nr} hat schon „${owner?.name ?? "einen anderen Kontakt"}“.`, { felder: [`${rolle}Nr`] });
    }
    throw error;
  }
}

/**
 * Änderungen erhöhen per Trigger die Version; alte Stände bleiben in contact_versions. `reference` setzt oder ersetzt die
 * Referenz eines Dienstes (#3500), null entfernt sie, ohne Angabe bleibt sie.
 */
export async function updateContact(actor: string, id: string, input: ContactInput, reference?: ContactReference | null): Promise<Contact> {
  return withActor(actor, async (tx) => {
    const { contacts } = schema;
    const [current] = await tx
      .select({
        kundennummer: contacts.kundennummer,
        plz: contacts.plz,
        land: contacts.land,
        ustId: contacts.ustId,
        iban: contacts.iban,
        debitorNr: contacts.debitorNr,
        kreditorNr: contacts.kreditorNr,
        kommunikation: contacts.kommunikation,
      })
      .from(contacts)
      .where(eq(contacts.id, id));
    if (!current) throw new ContactError("Kontakt nicht gefunden.");
    const values = clean(input, current.kommunikation);
    assertPlz(input, current);
    assertIban(input, current.iban);
    assertUstId(input, current.ustId);
    await assertBankverbindungWaehlbar(tx, values.bankverbindungId);
    if (current.kundennummer !== values.kundennummer && (await customerNumberLocked(tx, id))) {
      throw new ContactError(
        `Die Kundennummer ${current.kundennummer} ist gesperrt, weil festgeschriebene Belege im Nummernkreis dieses Kunden sie in der Nummer tragen.`,
      );
    }
    await assertLedgerAccountsFree(tx, values, current, personenkontoError);
    // Bei ausgelassener Angabe muss der Vergleich auch neben einem gleichzeitigen Speichern die aktuelle Anschrift sehen.
    const vatTerritory =
      values.vatTerritory === undefined
        ? sql`case when ${contacts.land} = ${values.land}
          and ${contacts.plz} = ${values.plz}
          and ${contacts.ort} = ${values.ort}
          and ${contacts.strasse} = ${values.strasse}
          and ${contacts.adresszusatz} = coalesce(${values.adresszusatz ?? null}, ${contacts.adresszusatz})
          then ${contacts.vatTerritory} end`
        : values.vatTerritory;
    const [updated] = await samePersonenkonto(tx, () =>
      tx
        .update(contacts)
        .set({ ...values, vatTerritory, ...(reference === undefined ? {} : (reference ?? { externalSource: null, externalId: null })) })
        .where(eq(contacts.id, id))
        .returning(),
    ).catch((error: unknown) => {
      // Die API prüft vorher und nennt den Kontakt; hier nur, wenn ein anderer die Referenz gleichzeitig bekommen hat
      if (isUniqueViolation(error, "contacts_external_ref")) throw new ContactError("Diese Referenz trägt schon ein anderer Kontakt.");
      throw error;
    });
    if (!updated) throw new ContactError("Kontakt nicht gefunden.");
    await melden(tx, "kontakt.geaendert", id);
    return updated;
  });
}

export async function setContactArchived(actor: string, id: string, archived: boolean) {
  await withActor(actor, async (tx) => {
    const updated = await tx
      .update(schema.contacts)
      .set({ archivedAt: archived ? new Date() : null })
      .where(eq(schema.contacts.id, id))
      .returning({ id: schema.contacts.id });
    if (updated.length > 0) await melden(tx, "kontakt.geaendert", id);
  });
}
