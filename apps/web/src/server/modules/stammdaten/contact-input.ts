import {
  inCents,
  joinEmails,
  MAX_EMAIL_RECIPIENTS,
  normalizeTelefon,
  personenkontoProblem,
  KEINE_KONTAKT_VORGABE,
  KEINE_KONTAKT_VORGABE_GRUND,
  keineKontaktVorgabe,
  section4ProvisionSchema,
  skontoProblem,
  skontoStufenSchema,
  splitEmails,
  TAX_TREATMENT_KEYS,
  telefonProblem,
  VAT_TERRITORIES,
  type PersonenkontoRolle,
  type VatTerritory,
} from "@haben/core";
import { z } from "zod";
import { kommunikationSchema } from "./kommunikation.ts";
import { lieferanschriftenSchema } from "./lieferanschriften.ts";

function personenkonto(rolle: PersonenkontoRolle) {
  return z.optional(
    z.nullable(z.number()).superRefine((nr, ctx) => {
      const problem = nr === null ? null : personenkontoProblem(rolle, nr);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  );
}

export const contactSchema = z.object({
  kundennummer: z.string().trim().max(40),
  name: z.string().trim().min(1, "Name fehlt").max(200),
  /** Abteilung, c/o, Gebäude oder Stockwerk (#914); fehlt = leer */
  adresszusatz: z.string().trim().max(100).default(""),
  strasse: z.string().trim().max(200),
  plz: z.string().trim().max(10),
  ort: z.string().trim().max(100),
  land: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/, "Ländercode wie DE"),
  vatTerritory: z
    .enum(Object.keys(VAT_TERRITORIES) as VatTerritory[])
    .nullable()
    .optional(),
  /**
   * Eine oder mehrere Adressen als Text, durch Komma getrennt (API, Import); gespeichert mit „, “. Das Formular schickt
   * kommunikation, dann gilt die Liste (unten).
   */
  email: z
    .string()
    .trim()
    .max(1000)
    .default("")
    .refine((value) => splitEmails(value).length <= MAX_EMAIL_RECIPIENTS, `Höchstens ${MAX_EMAIL_RECIPIENTS} E-Mail-Adressen`)
    .refine((value) => splitEmails(value).every((v) => z.email().safeParse(v).success), "Keine gültige E-Mail-Adresse")
    .transform((value) => joinEmails(splitEmails(value))),
  /** Fehlt = leer, wie bei Kontakten von vor #322; wie email, solange keine Liste kommt */
  telefon: z
    .string()
    .default("")
    .superRefine((value, ctx) => {
      const problem = telefonProblem(value);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    })
    .transform(normalizeTelefon),
  ustId: z.union([
    z.literal(""),
    z
      .string()
      .trim()
      .regex(/^[A-Z]{2}[0-9A-Z+*.]{2,12}$/, "USt-IdNr. hat die Form DE123456789"),
  ]),
  iban: z.union([
    z.literal(""),
    z
      .string()
      .trim()
      .regex(/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/, "IBAN ohne Leerzeichen"),
  ]),
  leitwegId: z.string().trim().max(46, "Leitweg-ID: höchstens 46 Zeichen"),
  /** Unsere Lieferantennummer beim Kunden (#711), im XML Verkäuferkennung BT-29; fehlt = leer */
  unsereLieferantennummer: z.string().trim().max(40, "Unsere Lieferantennummer: höchstens 40 Zeichen").default(""),
  defaultFormat: z.enum(["zugferd", "xrechnung-cii", "xrechnung-ubl"]).nullable(),
  /**
   * Skonto für Rechnungen an diesen Kunden; null = Vorgabe aus den Firmendaten, leer = kein Skonto, fehlt = unverändert.
   * Eine Frist länger als das Zahlungsziel der Rechnung entfällt dort (defaultSkonto).
   */
  skonto: z.optional(z.nullable(skontoStufenSchema)).superRefine((skonto, ctx) => {
    // Ohne Zahlungsziel des Kunden: nur doppelte Fristen und die Reihenfolge der Sätze prüfen
    const problem = skonto ? skontoProblem(skonto, 120) : null;
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  }),
  /** Gespeicherte Lieferanschriften (#913), höchstens eine als Vorgabe; fehlt = unverändert */
  lieferanschriften: z.optional(lieferanschriftenSchema),
  /** Sprache von Rechnungen und Angeboten */
  language: z.enum(["de", "en"]).default("de"),
  /** Rollen; mindestens eine (cleanRoles). Fehlt = Kunde wie bisher */
  isCustomer: z.boolean().default(true),
  isSupplier: z.boolean().default(false),
  lieferantennummer: z.string().trim().max(40).default(""),
  /** Sammelkontakt (#3442), nur für Kunden; fehlt = unverändert */
  isSammelkontakt: z
    .optional(z.boolean())
    .describe(
      "Sammelkontakt nur für Kunden: Rechnungen an Privatkunden ohne USt-IdNr., die ein Fremdsystem mit dieser contactId einliefert, gelten bei „Alle eindeutigen übernehmen“ als eindeutig; fehlt: unverändert",
    ),
  /** DATEV-Personenkonten (#327); null = keins, fehlt = unverändert */
  debitorNr: personenkonto("debitor"),
  kreditorNr: personenkonto("kreditor"),
  /** Stundensatz in Cent für Leistungseinträge (#417); null = keiner, fehlt = unverändert */
  hourlyRateCents: z.optional(
    z.nullable(inCents(z.number().int("Stundensatz in ganzen Cent").min(0, "Stundensatz nicht negativ").max(100_000_00, "Stundensatz: höchstens 100.000 €"))),
  ),
  /**
   * Umsatzsteuer-Behandlung für neue Rechnungen, Angebote und Vorlagen (#2512); null = wie in den Einstellungen, fehlt =
   * unverändert. Zur Kleinunternehmerregelung muss sie erst beim Entwurf passen (kontaktSteuerVorgabe); was nur einen
   * einzelnen Vorgang betrifft, lehnt sie ab wie die Auswahl am Kontakt (KEINE_KONTAKT_VORGABE).
   */
  // exclude statt refine: So fehlt der Wert auch in der Liste der OpenAPI, und ein Tippfehler bekommt die übliche Meldung
  taxTreatment: z.optional(
    z.nullable(
      z.enum(TAX_TREATMENT_KEYS).exclude(KEINE_KONTAKT_VORGABE, { error: (iss) => (keineKontaktVorgabe(iss.input) ? KEINE_KONTAKT_VORGABE_GRUND : undefined) }),
    ),
  ),
  /** Vorschrift nach § 4 UStG zu „steuerfrei“ (#2512); bei anderen Behandlungen gespeichert als null */
  taxExemption: z.optional(z.nullable(section4ProvisionSchema)),
  /** Bankverbindung für neue Rechnungen und Angebote (#1887); null = Standard, fehlt = unverändert */
  bankverbindungId: z.optional(z.nullable(z.uuid())),
  /** Alle Kontaktwege mit Zweck (#912); fehlt = aus email und telefon, sonst gilt die Liste */
  kommunikation: z.optional(kommunikationSchema),
});

export type ContactInput = z.input<typeof contactSchema>;
