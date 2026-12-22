import { inCents } from "@haben/core";
import { z } from "zod";

/** Zahlungen in GET /rechnungen/{id} (#3551); eigene Datei, weil schemas.ts an der Grenze von 400 Zeilen liegt */
export const paymentsSchema = z
  .array(
    z.object({
      id: z.uuid(),
      date: z.iso.date().describe("Wirktag der Zahlung"),
      amount: inCents(z.number().int()).describe("Cent, mit dem Vorzeichen von paid: Gegenzeile und Rücklastschrift negativ"),
      kind: z
        .enum(["bank", "kasse", "verrechnung", "ausbuchung"])
        .describe("Bankzuordnung, Kassenbuch, Verrechnung oder Ausbuchung (Skonto, Forderungsausfall, Kursdifferenz)"),
      reverses: z.uuid().nullable().describe("Gegenzeile: id der aufgehobenen Zahlung"),
    }),
  )
  .describe(
    "Zahlungen auf die Rechnung, beim Rechnungsaustausch auch auf die ersetzten Rechnungen (bei einer Schlussrechnung in der Bilanz auf die ganze Kette), mit Gegenzeilen, nach Datum; die Summe ist paid",
  );
