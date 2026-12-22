import { TAX_RATES } from "@haben/core";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { loadFile, sniff } from "../../storage.ts";
import { belegeDerDateiAblegen } from "./ablegen.ts";
import { DocumentError } from "./document-error.ts";
import type { Document } from "./documents.ts";
import { aktualisiereAusBeleg, einliefernAusBeleg, wiederOeffnen, type OutgoingRow } from "./inbox-ausgang.ts";
import { supplierSuggestion, type SupplierSuggestion } from "./lieferantenvorschlag.ts";
import { contactIdByName } from "./own-invoice.ts";
import { rechnungZurDatei } from "./rechnung-zur-datei.ts";
import { GUTSCHRIFT_GRUND, inVorlageLautKi } from "./vorlagegrundlage.ts";

/*
 * Erhaltene Gutschrift aus einem Beleg übernehmen (#2584): Die Datei liegt schon in Haben; sie wird als wartende
 * Ausgangsrechnung eingeliefert, ohne zweiten Upload, und das Formular „Zu übernehmen“ füllt sich aus der Auslesung.
 * Gebucht wird erst dort nach der Prüfung; danach gilt der Beleg als abgelegt (rechnung-uebernommen.ts).
 */

const RATES = new Set<number>(TAX_RATES);

/** Der wartende Eintrag, den das Formular öffnet, oder die Rechnung, die es dafür schon gibt */
export type GutschriftEinlieferung = { postfach: string } | { schonUebernommen: true; invoiceId: string | null };

/**
 * Die Gutschrift aus dem Beleg als wartende Ausgangsrechnung anlegen. War dieselbe Datei schon übernommen, entsteht keine
 * zweite Rechnung: Der Beleg gilt als abgelegt, die vorhandene Rechnung kommt zurück. Eine verworfene Datei wird wieder
 * angeboten, denn der Nutzer will sie jetzt übernehmen.
 */
export async function einliefernGutschrift(actor: string, documentId: string): Promise<GutschriftEinlieferung> {
  const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, documentId));
  if (!doc) throw new DocumentError("Der Beleg fehlt.");
  if (doc.status !== "neu" || doc.lockedAt) throw new DocumentError("Der Beleg ist schon gebucht.");
  if (doc.abgelegtAm) throw new DocumentError("Der Beleg ist abgelegt.");
  if (doc.recurringDocumentId !== null) throw new DocumentError("Der Beleg gehört zu einem Dauerbeleg und wird über ihn gebucht.");
  if (await inVorlageLautKi(documentId)) throw new DocumentError("Der Beleg ist in eine Vorlage übernommen und wird über den Dauerbeleg gebucht.");
  if (!doc.extraction?.gutschrift) throw new DocumentError("Haben erkennt in diesem Beleg keine Gutschrift. Nutze „Ausgangsrechnung hochladen“.");
  const bytes = new Uint8Array(await loadFile(doc.sha256));
  if (sniff(bytes)?.kind !== "pdf") throw new DocumentError("Eine Gutschrift übernimmt Haben nur als PDF.");
  const amounts = await db
    .select({ taxRate: schema.documentAmounts.taxRate, net: schema.documentAmounts.net, tax: schema.documentAmounts.tax })
    .from(schema.documentAmounts)
    .where(eq(schema.documentAmounts.documentId, documentId));
  // Bei einer E-Rechnung vom Typ 389 ist der Käufer der Aussteller; ihre Anschrift nennt sie nicht. Sonst liefert die
  // Auslesung (KI) Name, Anschrift, USt-IdNr. und E-Mail des Ausstellers.
  const typ389 = ausstellerAusEInvoice(doc);
  const kunde = typ389 ?? (await supplierSuggestion(documentId)).contact;
  const aussteller = kunde.name ?? (typ389 ? "" : doc.supplierName.trim());
  const kontakt = typ389 ? await contactIdByName(aussteller) : (doc.supplierContactId ?? (await contactIdByName(aussteller)));
  const angaben = angabenAusBeleg(doc, amounts, kontakt, kunde);
  const sender = aussteller || doc.filename;
  const { row } = await einliefernAusBeleg(actor, { bytes, filename: doc.filename }, { sender, angaben });
  if (row.status === "uebernommen") {
    // Nach dem Storno legte ein weiterer Klick den Beleg nur wieder ab und führte zur stornierten Rechnung (#3543)
    const { rechnungId, rechnungStorniert } = await rechnungZurDatei(doc.sha256);
    if (rechnungStorniert)
      throw new DocumentError(
        "Die Rechnung aus dieser Datei ist storniert, ihre Nummer bleibt vergeben. Unter „Ausgangsrechnung hochladen“ nimmt Haben die Datei nur mit einer anderen Nummer noch einmal an.",
      );
    await withActor(actor, (tx) => belegeDerDateiAblegen(tx, doc.sha256, GUTSCHRIFT_GRUND));
    // Der Eintrag kennt nur seine eigene Übernahme; nach Storno und neuer Übernahme gilt eine andere Rechnung
    return { schonUebernommen: true, invoiceId: rechnungId ?? row.invoiceId };
  }
  if (row.status === "verworfen") await wiederOeffnen(actor, row.id);
  // Wartet die Datei schon, gilt der jetzige Stand: Die Auslesung oder die Zuordnung zum Kunden kann sich geändert haben
  if (row.status === "offen" || row.status === "verworfen") await aktualisiereAusBeleg(actor, row.id, { sender, angaben });
  return { postfach: row.id };
}

/**
 * Die Angaben einer Beleg-Gutschrift für das Formular, auch für Einträge aus der Zeit vor der Kunden- und
 * Anschriftsvorbelegung (#2584): Fehlt der Kunde, wird er über den Absendernamen (den Aussteller) gesucht; der Name steht
 * dann am Feld, damit „Neuen Kunden anlegen“ ihn vorträgt.
 */
export async function angabenFuerAusBeleg(row: OutgoingRow): Promise<Record<string, unknown> | null> {
  if (row.herkunft !== "beleg") return row.angaben;
  const { buyerName, ...angaben } = { ...(row.angaben ?? {}) };
  const kontakt = angaben.buyerContact as { name?: unknown } | undefined;
  const aussteller =
    typeof kontakt?.name === "string" && kontakt.name.trim() !== ""
      ? kontakt.name
      : typeof buyerName === "string"
        ? buyerName
        : row.sender !== row.filename
          ? row.sender
          : "";
  if (!angaben.buyerContact && aussteller) angaben.buyerContact = { name: aussteller };
  if (!angaben.contactId) {
    const id = await contactIdByName(aussteller);
    if (id) angaben.contactId = id;
  }
  return angaben;
}

/**
 * Bei einer E-Rechnung vom Typ 389 stellt der Käufer die Gutschrift aus; der Verkäufer sind wir (EN 16931, Self-billed
 * invoice). Name und USt-IdNr. des Käufers sind alles, was die Datei nennt.
 */
function ausstellerAusEInvoice(doc: Document): SupplierSuggestion["contact"] | null {
  const e = doc.extraction;
  if (e?.typeCode !== "389") return null;
  const buyer = e.buyer as { name?: string | null; vatId?: string | null } | null | undefined;
  const name = buyer?.name?.trim();
  const ustId = buyer?.vatId?.trim();
  return name || ustId ? { ...(name ? { name } : {}), ...(ustId ? { ustId } : {}) } : null;
}

/**
 * Die Angaben, die das Formular vorbefüllen: Nummer, Datum, Kunde und Steuer aus der Auslesung, Beträge ohne Vorzeichen.
 * `contactId` ist der zum Ausstellernamen passende Kontakt (der am Beleg gewählte geht vor), `kunde` seine Anschrift aus
 * der Auslesung für den Dialog „Neuen Kunden anlegen“.
 */
function angabenAusBeleg(
  doc: Pick<Document, "invoiceNumber" | "documentDate" | "dueDate" | "supplierContactId" | "serviceFrom" | "serviceTo">,
  amounts: { taxRate: number; net: number; tax: number }[],
  contactId: string | null,
  kunde: SupplierSuggestion["contact"],
): Record<string, unknown> {
  const taxes = amounts
    .filter((a) => RATES.has(a.taxRate) && Math.abs(a.net) > 0)
    .map((a) => ({ rate: a.taxRate, net: Math.abs(a.net), tax: Math.abs(a.tax) }));
  const dueDate = doc.dueDate ?? doc.documentDate;
  return {
    ...(doc.invoiceNumber.trim() ? { number: doc.invoiceNumber.trim() } : {}),
    ...(doc.documentDate ? { issueDate: doc.documentDate } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(contactId ? { contactId } : {}),
    ...(Object.keys(kunde).length > 0 ? { buyerContact: kunde } : {}),
    ...(doc.serviceFrom ? { serviceFrom: doc.serviceFrom } : {}),
    ...(doc.serviceTo ? { serviceTo: doc.serviceTo } : {}),
    ...(taxes.length > 0 ? { taxes } : {}),
    art: "gutschrift",
  };
}
