import { z } from "zod";
import { mandateInputSchema, revocationInputSchema } from "../stammdaten/index.ts";
import { isoDate, page, pageQuery, requestSchemas, responseSchemas, timestamp } from "./schemas.ts";

/* Schemas der REST-API für SEPA-Lastschriftmandate (#2637). Die Eingaben bauen auf den Schemas der Oberfläche auf, damit die API wie sie prüft. */

const fields = mandateInputSchema.shape;

export const mandateCreateSchema = z
  .object({
    reference: fields.reference.describe("Mandatsreferenz wie auf dem Mandat, bis 35 Zeichen; je Gläubiger nur einmal, Groß- und Kleinschreibung zählen nicht"),
    signedOn: fields.signedOn.describe("Datum der Unterschrift, JJJJ-MM-TT; nicht in der Zukunft"),
    scheme: fields.scheme.describe("CORE = Basislastschrift, B2B = Firmenlastschrift"),
    firstSequence: fields.firstSequence.describe("FRST für ein neues Mandat, RCUR, wenn vor Haben schon eingezogen wurde"),
    lastCollectionBefore: fields.lastCollectionBefore.describe(
      "Letzter Einzug vor Haben, nur bei übernommenen Mandaten (dann firstSequence RCUR); zählt für den Verfall nach 36 Monaten",
    ),
    debtorName: fields.debtorName.describe("Kontoinhaber"),
    debtorIban: fields.debtorIban.describe("IBAN des Kontoinhabers, im EWR; Leerzeichen erlaubt"),
    debtorBic: fields.debtorBic.describe("BIC, freiwillig"),
  })
  .strict()
  .register(requestSchemas, { id: "MandateCreate" });

export const mandateRevocationSchema = z
  .object({
    revokedOn: revocationInputSchema.shape.revokedOn.describe("Ab diesem Tag gilt das Mandat nicht mehr, JJJJ-MM-TT; nicht vor der Unterschrift"),
    reason: revocationInputSchema.shape.reason.describe("Grund, frei; fehlt: leer"),
  })
  .strict()
  .register(requestSchemas, { id: "MandateRevocation" });

export const MANDATE_REASONS = ["noch_nicht_gueltig", "widerrufen", "abgelaufen"] as const;

const statusSchema = z
  .object({
    date: isoDate.describe("Stichtag (am, sonst heute)"),
    valid: z.boolean().describe("Ob Haben am Stichtag auf das Mandat einziehen darf"),
    reason: z
      .enum(MANDATE_REASONS)
      .nullable()
      .describe("Warum nicht: noch_nicht_gueltig (vor der Unterschrift), widerrufen, abgelaufen (36 Monate ohne Einzug); null, wenn gültig"),
    validUntil: isoDate.nullable().describe("Bei gültigem Mandat: letzter Tag, an dem es ohne weiteren Einzug gilt"),
    since: isoDate
      .nullable()
      .describe("Bei widerrufen und abgelaufen: ab diesem Tag nicht mehr gültig; bei noch_nicht_gueltig: gültig ab diesem Tag (Unterschrift)"),
  })
  .describe("Status am Stichtag");

export const mandateSchema = z
  .object({
    id: z.uuid(),
    contactId: z.uuid().describe("Kunde, zu dem das Mandat gehört"),
    reference: z.string(),
    signedOn: isoDate,
    scheme: z.enum(["CORE", "B2B"]),
    firstSequence: z.enum(["FRST", "RCUR"]).describe("Sequenz des ersten Einzugs aus Haben"),
    lastCollectionBefore: isoDate.nullable(),
    debtorName: z.string(),
    debtorIban: z.string().describe("Ohne Leerzeichen"),
    debtorBic: z.string().describe("Großbuchstaben, leer ohne Angabe"),
    hasFile: z.boolean().describe("Ob in Haben das unterschriebene Mandat als PDF liegt; das PDF selbst gibt die API nicht heraus"),
    revocation: z.object({ revokedOn: isoDate, reason: z.string(), createdAt: timestamp }).nullable().describe("Widerruf, null: keiner"),
    status: statusSchema,
    url: z.url().describe("Seite des Kontakts in Haben, dort stehen seine Mandate"),
    createdAt: timestamp,
  })
  .register(responseSchemas, { id: "Mandate" });

export const mandateListSchema = page(mandateSchema).register(responseSchemas, { id: "MandateList" });

export const mandateCreatedSchema = mandateSchema
  .extend({ angelegt: z.boolean().describe("true: neu angelegt (201); false: dasselbe Mandat gab es schon (200), nichts angelegt") })
  .register(responseSchemas, { id: "MandateCreated" });

export const mandateRevokedSchema = mandateSchema
  .extend({ widerrufen: z.boolean().describe("true: jetzt widerrufen; false: derselbe Widerruf lag schon vor, nichts geändert") })
  .register(responseSchemas, { id: "MandateRevoked" });

export const mandateQuerySchema = z.object({
  am: fields.signedOn.optional().describe("Stichtag für den Status, JJJJ-MM-TT; fehlt: heute (Kalendertag in Deutschland)"),
});

export const mandateListQuerySchema = z.object({ ...mandateQuerySchema.shape, ...pageQuery });
