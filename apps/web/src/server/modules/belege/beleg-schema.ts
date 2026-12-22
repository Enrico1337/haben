import {
  ASSET_KIND_KEYS,
  ASSET_METHOD_KEYS,
  CURRENCY_CODE,
  CUSTOM_RATE_MAX,
  parseExchangeRate,
  SELF_ASSESSED_TAX_KEYS,
  VOLLER_ABZUG,
  inBasisPoints,
  inCents,
  teilleistungenProblem,
} from "@haben/core";
import { z } from "zod";
import { today } from "../../today.ts";
import { MAX_POSITIONEN, positionInputSchema } from "./splits.ts";

const isoDate = z.iso.date();
const cents = inCents(z.number().int().min(-100_000_000_00).max(100_000_000_00));

const ENTFALLEN = { error: "Kategorie, eigenes Konto, Kostenstellen und Privatanteil stehen in den Positionen. Lade die Seite neu und speichere noch einmal." };

const documentFields = z.object({
  supplierName: z.string().trim().max(200),
  supplierUstId: z.string().trim().max(20),
  /** Aus den Kontakten gewählter Lieferant; null = frei eingetragen */
  supplierContactId: z.uuid().nullable().default(null),
  invoiceNumber: z.string().trim().max(100),
  documentDate: isoDate.nullable(),
  dueDate: isoDate.nullable(),
  /** Leistungszeitraum aus dem Beleg (#693): „ausgeführt am“ ist der letzte Tag, siehe leistungsdatum() in @haben/core */
  serviceFrom: isoDate.nullable().default(null),
  serviceTo: isoDate.nullable().default(null),
  /**
   * Kontierung am ganzen Beleg und die Aufteilung `splits` nimmt die Eingabe seit #1975 nicht mehr an; sie stehen in
   * `positions`. Leer (null, 0, []) bleiben die Felder erlaubt, etwa aus einem offenen Tab von davor, mit Inhalt lehnt
   * Haben sie ab, statt sie still fallen zu lassen. Gespeichert wird keins davon.
   */
  category: z.null(ENTFALLEN).optional(),
  ownAccountId: z.null(ENTFALLEN).optional(),
  kost1Id: z.null(ENTFALLEN).optional(),
  kost2Id: z.null(ENTFALLEN).optional(),
  privateShare: z.literal(0, ENTFALLEN).optional(),
  splits: z.array(z.unknown()).max(0, ENTFALLEN).optional(),
  payment: z.enum(["bank", "privat", "kasse"]),
  /**
   * „Bezahlt am“ bei „Privat bezahlt (Privateinlage)“ (#3625): der Tag des Abflusses (§ 11 Abs. 2 Satz 1 EStG), nicht
   * vor dem Belegdatum und nicht in der Zukunft; null = Belegdatum wie bisher. Die Vorsteuer zählt im Monat des
   * Belegdatums, soweit die Leistung bis dahin ausgeführt ist, sonst im Monat der Zahlung, wenn sie vor der Ausführung
   * liegt.
   */
  paidAt: isoDate.nullable().default(null),
  note: z.string().max(2000),
  /** § 15 Abs. 4 UStG: wirtschaftlich zugeordneter Anteil in Basispunkten; null erbt die Firmendaten. */
  vorsteuerAnteil: inBasisPoints(z.number().int().min(0).max(VOLLER_ABZUG)).nullable().default(null),
  /**
   * Gutschrift erstattet bereits Bezahltes (#786): etwa ein Guthaben aus der Jahresabrechnung oder ein Bonus auf eine
   * schon bezahlte Rechnung. Die Vorsteuerminderung wird dann erst mit der Erstattung oder Verrechnung gezogen
   * (§ 17 Abs. 1 Satz 2 und 8 UStG) und steht bis dahin auf dem Zwischenkonto. Nur an Gutschriften.
   */
  erstattetBezahltes: z.boolean().default(false),
  /**
   * Teilleistungen je Monat bei § 13b Abs. 1 UStG (#2182): Steuer je Teilleistung zum Monatsende, gleichmäßig verteilt.
   * Nur mit EU-Leistung und einem Leistungszeitraum über mehrere Monate (teilleistungenProblem)
   */
  teilleistungen13b: z.boolean().default(false),
  /** Der eigene Satz ist der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG, #696); erst damit Vorsteuer */
  averageTaxRateApplies: z.boolean().default(false),
  /** Der Satz, dem der Haken gilt (das Formular schickt ihn); nur Eingabe, keine Spalte (average-rate-confirmation.ts) */
  averageTaxRate: z.number().int().min(1).max(CUSTOM_RATE_MAX).nullable().optional(),
  /** § 13b oder innergemeinschaftlicher Erwerb: Steuer schuldest du selbst; die Beträge tragen die selbst berechnete Steuer */
  reverseCharge: z.enum(SELF_ASSESSED_TAX_KEYS).nullable().default(null),
  /** Nur bei Kategorie „anlage“ */
  asset: z
    .object({
      name: z.string().trim().min(1, "Bezeichnung der Anlage fehlt").max(200),
      kind: z.enum(ASSET_KIND_KEYS),
      method: z.enum(ASSET_METHOD_KEYS),
      usefulLifeMonths: z.number().int().min(1).max(600).nullable(),
    })
    .nullable()
    .default(null),
  /** Währung des Belegs; bei Fremdwährung tragen die Zeilen die Originalbeträge, Euro rechnet Haben mit dem Kurs aus */
  currency: z.string().trim().toUpperCase().regex(CURRENCY_CODE, "Währung als dreistelliger Code, z. B. USD").default("EUR"),
  /** 1 EUR = Kurs Fremdwährung, z. B. "1,0812"; leer, solange der Kurs noch fehlt */
  exchangeRate: z
    .string()
    .nullable()
    .default(null)
    .transform((value, ctx) => {
      if (value === null || value.trim() === "") return null;
      const rate = parseExchangeRate(value);
      if (!rate) ctx.addIssue({ code: "custom", message: "Umrechnungskurs ungültig, z. B. 1,0812" });
      return rate;
    }),
  /** Kursdatum bei einem Tageskurs (wenn das Finanzamt ihn gestattet hat) oder einem Kurs aus der Bankabrechnung */
  exchangeRateDate: isoDate.nullable().default(null),
  amounts: z
    .array(
      z.object({
        // 19, 7, 0 % oder ein eigener Satz bis 25 % (#696); ob er gebucht werden kann, prüft customRateProblem
        taxRate: inBasisPoints(z.number().int().min(0).max(CUSTOM_RATE_MAX)),
        net: cents,
        tax: cents,
        /** null erbt den Anteil des Belegs. */
        vorsteuerAnteil: inBasisPoints(z.number().int().min(0).max(VOLLER_ABZUG)).nullable().default(null),
        /** Nur bei Fremdwährung: Beträge laut Beleg in der Fremdwährung */
        originalNet: cents.nullable().default(null),
        originalTax: cents.nullable().default(null),
      }),
    )
    // 19, 7, 0 % und höchstens ein eigener Satz (#696)
    .max(4)
    .refine((rows) => new Set(rows.map((r) => r.taxRate)).size === rows.length, "Jeder Steuersatz nur einmal"),
  /**
   * Positionen des Belegs (#1975): Kategorie, Beschreibung, Netto in Belegwährung, Satz und eigenes Konto. Die Beträge je
   * Satz folgen daraus; `amounts` nennt dann nur noch je Satz die Steuer laut Rechnung (falls abweichend), den
   * Vorsteueranteil und bei Fremdwährung die Steuer laut Beleg. Ein Privatanteil ist eine Position `privatentnahme`.
   */
  positions: z.array(positionInputSchema).max(MAX_POSITIONEN).default([]),
  /**
   * Gesamt laut Beleg in Belegwährung (#1975), nur zum Abgleich mit den Positionen; null = kein Abgleich. Fehlt das Feld,
   * bleibt der gespeicherte Wert, etwa die Vorbelegung aus der Auslesung.
   */
  statedGross: cents.nullable().optional(),
  /**
   * Abrechnung über einen Zeitraum (#3005): die drei Zeilen, die Summe der Kostenpositionen und der Betrag, den der Beleg
   * trägt. Die Positionen sind dann die Aufstellung der Kosten; gebucht wird die Differenz, deren Aufteilung auf die
   * Steuersätze der Server aus den Kostenpositionen rechnet. Fehlt das Feld (ältere Masken), bleibt der gespeicherte Wert.
   */
  abrechnung: z
    .object({
      aufwand: cents,
      zahlungen: z.array(cents).max(24),
      saldo: cents.nullable(),
      kostensumme: cents,
      betrag: cents,
    })
    .nullable()
    .optional(),
  /**
   * Sätze, deren Steuer laut Beleg die Auslesung gelesen hat, ohne dass eine Position sie hat, und die im Formular
   * korrigiert oder entfernt sind (#1975, „Satz falsch ausgelesen“): Sie fallen aus `documents.extraction`
   */
  lautBelegVerworfen: z
    .array(inBasisPoints(z.number().int().min(0).max(CUSTOM_RATE_MAX)))
    .max(8)
    .default([]),
});

// wie bei Rechnungen (invoices.ts): sonst nähme leistungsdatum() ein Ende vor dem Beginn als „ausgeführt am“
export const documentInputSchema = documentFields
  .refine((d) => !d.serviceFrom || !d.serviceTo || d.serviceFrom <= d.serviceTo, {
    message: "Leistungszeitraum endet vor seinem Beginn",
    path: ["serviceTo"],
  })
  // „Bezahlt am“ (#3625): nur bei privat bezahlt und nicht vor dem Belegdatum; leer heißt Belegdatum
  .refine((d) => d.paidAt === null || d.payment === "privat", {
    message: "„Bezahlt am“ gibt es nur bei „Privat bezahlt (Privateinlage)“",
    path: ["paidAt"],
  })
  .refine((d) => d.paidAt === null || (d.documentDate !== null && d.paidAt >= d.documentDate), {
    message: "„Bezahlt am“ darf nicht vor dem Belegdatum liegen",
    path: ["paidAt"],
  })
  // Ein Tag in der Zukunft bucht die Zahlung sofort in ein künftiges Jahr und sperrt dort den Jahreswechsel (#3625)
  .refine((d) => d.paidAt === null || d.paidAt <= today(), {
    message: "„Bezahlt am“ darf nicht in der Zukunft liegen",
    path: ["paidAt"],
  })
  // Das Formular schickt das Häkchen nur, wo es gilt; ein gesetztes an einem Beleg, an dem es nichts ändern könnte, wäre ein Fehler
  .superRefine((d, ctx) => {
    const problem = d.teilleistungen13b ? teilleistungenProblem({ reverseCharge: d.reverseCharge, von: d.serviceFrom, bis: d.serviceTo }) : null;
    if (problem) ctx.addIssue({ code: "custom", message: problem, path: ["teilleistungen13b"] });
  })
  .transform(({ category: _c, ownAccountId: _o, kost1Id: _k1, kost2Id: _k2, privateShare: _p, splits: _s, ...beleg }) => beleg);

export type DocumentInput = z.input<typeof documentInputSchema>;

/**
 * „Bezahlt am“ bleibt beim Neuauslesen eines Belegs nur, wo es gilt: privat bezahlt und nicht vor dem (neuen) Belegdatum;
 * sonst fällt es auf das Belegdatum zurück, wie ohne Angabe (#3625)
 */
export function gueltigesBezahltAm(payment: "bank" | "privat" | "kasse", paidAt: string | null, documentDate: string | null): string | null {
  return payment === "privat" && paidAt !== null && documentDate !== null && paidAt >= documentDate ? paidAt : null;
}
