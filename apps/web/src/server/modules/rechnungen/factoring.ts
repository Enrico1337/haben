import { compactIban, isValidIban } from "@haben/core";
import { z } from "zod";

// XML 1.0 erlaubt Tab, LF und CR, aber keine anderen C0-Steuerzeichen oder einzelnen Surrogate.
const xmlText = z
  .string()
  .regex(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: XML 1.0 erlaubt diese drei Steuerzeichen.
    /^[\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]*$/u,
    "Der Text enthält ein für E-Rechnungen ungültiges Zeichen.",
  )
  .trim();

export const factoringSchema = z.object({
  name: xmlText.min(1, "Name des Zahlungsempfängers angeben.").max(120),
  iban: z.string().trim().max(80).transform(compactIban).refine(isValidIban, "Gültige IBAN des Zahlungsempfängers angeben."),
  accountHolder: xmlText.max(120).optional(),
  notice: xmlText.min(1, "Abtretungsvermerk angeben.").max(2000),
});

export const factoringPaymentProblem = "Ein abweichender Zahlungsempfänger ist nur bei Rechnungen per Überweisung möglich.";
