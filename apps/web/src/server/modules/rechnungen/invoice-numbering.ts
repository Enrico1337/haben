import { formatDocumentNumber, kalenderjahr } from "@haben/core";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { InvoiceError } from "./invoice-error.ts";
import { circleFor, lastNumber, numberSettings, setNextNumber as setNextCounter, type NumberKind } from "./number-counter.ts";

/*
 * Nummernkreise von Rechnung, Angebot, Auftragsbestätigung und Lieferschein (#3610): nächste Nummer anzeigen und setzen;
 * beim Zähler je Kunde (#1426, nur Rechnung und Angebot) je Art ein eigener Kreis pro Kunde
 */

const LABEL: Record<NumberKind, string> = {
  rechnung: "Rechnungen",
  angebot: "Angebote",
  auftragsbestaetigung: "Auftragsbestätigungen",
  lieferschein: "Lieferscheine",
};

/** Der Kreis eines Kunden gibt es nur, solange der Zähler der Art je Kunde kreist (#1426) */
function assertContactCircle(perCustomer: boolean, kind: NumberKind, contactId: string | null) {
  if (contactId !== null && !perCustomer) throw new InvoiceError(`Der Zähler je Kunde ist für ${LABEL[kind]} nicht eingeschaltet.`);
}

/**
 * Nächste Nummer eines Kreises für ein Datum (heute), z. B. um nach Lexoffice oder sevDesk nahtlos weiterzuzählen.
 * Mit durchlaufendem Zähler ist es der eine Kreis 0, sonst das Jahr (#328); mit `contactId` der Kreis dieses Kunden
 * beim Zähler je Kunde (#1426).
 */
export async function numbering(date: string, kind: NumberKind = "rechnung", contactId: string | null = null) {
  const { format, running, circle, last } = await db.transaction(async (tx) => {
    const { format, running, perCustomer } = await numberSettings(tx, kind);
    assertContactCircle(perCustomer, kind, contactId);
    const circle = running ? 0 : kalenderjahr(date);
    return { format, running, circle, last: await lastNumber(tx, kind, circle, contactId) };
  });
  const [contact] = contactId
    ? await db.select({ kundennummer: schema.contacts.kundennummer }).from(schema.contacts).where(eq(schema.contacts.id, contactId))
    : [];
  return {
    kind,
    date,
    year: kalenderjahr(date),
    running,
    circle,
    last,
    next: formatDocumentNumber(format, date, last + 1, contact?.kundennummer ?? undefined),
  };
}

export async function setNextNumber(actor: string, date: string, next: number, kind: NumberKind = "rechnung", contactId: string | null = null) {
  const result = await withActor(actor, async (tx) => {
    // Nur lesen: loadCompany legte die Firmenzeile an, wenn sie fehlt, und das gehört nicht in eine Fehlermeldung
    const { format, perCustomer } = await numberSettings(tx, kind);
    assertContactCircle(perCustomer, kind, contactId);
    const [contact] = contactId
      ? await tx.select({ kundennummer: schema.contacts.kundennummer }).from(schema.contacts).where(eq(schema.contacts.id, contactId))
      : [];
    if (contactId !== null && !contact) throw new InvoiceError("Kontakt nicht gefunden.");
    const set = await setNextCounter(tx, kind, await circleFor(tx, kind, date), next, contactId);
    if (set.ok) return set;
    return { ...set, format, kundennummer: contact?.kundennummer ?? undefined };
  });
  if (!result.ok)
    throw new InvoiceError(`Die nächste Nummer muss größer als ${formatDocumentNumber(result.format, date, result.last, result.kundennummer)} sein.`);
}

/** Die Nummernkreise eines Kunden: je Art nur, wenn deren Zähler je Kunde läuft, sonst null statt Fehler (#1426) */
export async function contactNumbering(date: string, contactId: string) {
  const company = await loadCompany();
  const [invoice, quote] = await Promise.all([
    company.invoiceCounterPerCustomer ? numbering(date, "rechnung", contactId) : null,
    company.quoteCounterPerCustomer ? numbering(date, "angebot", contactId) : null,
  ]);
  return { invoice, quote };
}
