import { z } from "zod";
import type { Section4Provision } from "./gesamtumsatz.ts";
import { section4Note, type OutgoingTaxDetails } from "./outgoing-tax.ts";
import { fixedRate, type TaxTreatment } from "./treatment.ts";

/** Eine Vorschrift nach § 4 UStG als Nummer (mit Zusatz wie „4b“) und Buchstabe, am Entwurf und am Kontakt (#2512) */
export const section4ProvisionSchema = z.object({
  number: z.string().regex(/^(?:[1-9]|[12][0-9])(?:[abc])?$/),
  letter: z
    .string()
    .regex(/^[a-i]$/)
    .nullable()
    .optional(),
}) satisfies z.ZodType<Section4Provision>;

/** Was ein Kleinunternehmer in der Auswahl „Umsatzsteuer“ wählen kann; § 19 steht vorn */
export const KLEINUNTERNEHMER_BEHANDLUNGEN: readonly TaxTreatment[] = [
  "kleinunternehmer",
  "steuerfrei",
  "reverse_charge",
  "drittland",
  "eu_sonstige",
  "nicht_steuerbar",
];

/**
 * Was nicht als Vorgabe je Kunde taugt (#2512): Schadensersatz oder Mahnkosten ohne Leistungsaustausch betreffen einen
 * einzelnen Vorgang. Im Beleg bleibt die Behandlung wählbar; am Kontakt sperren sie Auswahl und Schema mit diesem Grund.
 */
export const KEINE_KONTAKT_VORGABE = ["nicht_steuerbar"] as const satisfies readonly TaxTreatment[];
export const KEINE_KONTAKT_VORGABE_GRUND = "Ein einzelner Vorgang, keine Vorgabe je Kunde; im Beleg wählbar.";

/** Ist das eine Behandlung, die am Kontakt nicht als Vorgabe stehen darf? Nimmt auch ungeprüfte Werte, etwa aus einer Datei */
export const keineKontaktVorgabe = (treatment: unknown): boolean => (KEINE_KONTAKT_VORGABE as readonly unknown[]).includes(treatment);

/**
 * Eine gespeicherte Vorgabe, die wieder eingelesen wird (Formular, PATCH, Instanzwechsel): Was gesperrt ist, aber vor der
 * Sperre über die API gespeichert werden konnte, gilt als keine Vorgabe. So scheitert das Speichern daran nicht, und die
 * Vorgabe, die nie wirkte, fällt weg.
 */
export const gespeicherteKontaktVorgabe = (treatment: TaxTreatment | null | undefined): KontaktVorgabe | null =>
  treatment && !keineKontaktVorgabe(treatment) ? (treatment as KontaktVorgabe) : null;

/** Was am Kontakt als Vorgabe stehen darf */
export type KontaktVorgabe = Exclude<TaxTreatment, (typeof KEINE_KONTAKT_VORGABE)[number]>;

/** Passt die Behandlung zur Kleinunternehmerregelung aus den Firmendaten? Ohne Regelung gibt es § 19 nicht. */
export function behandlungPasstZurFirma(treatment: TaxTreatment, kleinunternehmer: boolean): boolean {
  return kleinunternehmer ? KLEINUNTERNEHMER_BEHANDLUNGEN.includes(treatment) : treatment !== "kleinunternehmer";
}

/** Die Umsatzsteuer-Vorgabe am Kontakt (#2512); null = wie in den Einstellungen */
export interface KontaktSteuer {
  taxTreatment: TaxTreatment | null;
  /** Vorschrift nach § 4 UStG, nur bei „steuerfrei“ (§ 4 Nr. 14 Buchst. a oder Nr. 21, wie die Auswahl am Entwurf) */
  taxExemption: Section4Provision | null;
}

/**
 * Die Behandlung, mit der ein neuer Entwurf für diesen Kunden beginnt, samt Vorschrift bei „steuerfrei“. Bei „steuerfrei
 * mit Vorsteuerabzug“ hängt die Vorschrift am Hinweistext des Entwurfs (VORSTEUER_BEFREIUNGEN) und bleibt dort zu wählen.
 * null, wenn der Kontakt keine Vorgabe hat oder sie nicht zur Kleinunternehmerregelung der Firma passt: Dann gilt die
 * Vorgabe aus den Firmendaten. Ob die Voraussetzungen beim Kunden noch gelten, prüft erst das Festschreiben.
 */
export function kontaktSteuerVorgabe(
  contact: KontaktSteuer | null | undefined,
  kleinunternehmer: boolean,
): { taxTreatment: TaxTreatment; exemption: Section4Provision | null } | null {
  const treatment = contact?.taxTreatment;
  // Eine schon gespeicherte Vorgabe, die es nicht geben soll, wirkt nicht
  if (!treatment || keineKontaktVorgabe(treatment) || !behandlungPasstZurFirma(treatment, kleinunternehmer)) return null;
  return { taxTreatment: treatment, exemption: treatment === "steuerfrei" ? (contact.taxExemption ?? null) : null };
}

/**
 * Die Steuerfelder eines neuen Entwurfs nach der Vorgabe des Kunden, wie die Auswahl im Editor sie setzt: Behandlung, bei
 * „steuerfrei“ die Vorschrift samt Hinweis, sonst keine Zuordnung. null, wenn der Entwurf bei seiner Vorgabe bleibt.
 */
export function kontaktSteuerFelder(
  contact: Partial<KontaktSteuer> | null | undefined,
  kleinunternehmer: boolean,
): { taxTreatment: TaxTreatment; taxDetails: OutgoingTaxDetails; exemptionReason: string } | null {
  const vorgabe = kontaktSteuerVorgabe(contact && { taxTreatment: contact.taxTreatment ?? null, taxExemption: contact.taxExemption ?? null }, kleinunternehmer);
  if (!vorgabe) return null;
  return {
    taxTreatment: vorgabe.taxTreatment,
    taxDetails: { exemption: vorgabe.exemption, ancillary: null, foreignPlace: null, assetDisposal: false },
    exemptionReason: section4Note(vorgabe.exemption) ?? "",
  };
}

/** Positionen mit dem festen Satz der Behandlung (ohne Steuerausweis 0 %), sonst unverändert; wie die Auswahl im Editor */
export function mitFestemSatz<P extends { taxRate: number }>(lines: readonly P[], treatment: TaxTreatment): P[] {
  const rate = fixedRate(treatment);
  return rate === null ? [...lines] : lines.map((line) => ({ ...line, taxRate: rate }));
}
