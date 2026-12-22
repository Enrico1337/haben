import type { JournalKennzahlen } from "@haben/core";
import { KZ_TEXT } from "./umsatzsteuer/-kennzahl-texte.ts";

/** Zeilen der Kennzahlen wie in der Voranmeldung; Bemessung und Steuer je Zeile, soweit es sie gibt */
export const ZEILEN: { kz: string; label: string; bemessung?: keyof JournalKennzahlen; steuer?: keyof JournalKennzahlen }[] = [
  { kz: "81", label: KZ_TEXT["81"], bemessung: "kz81", steuer: "tax81" },
  { kz: "86", label: KZ_TEXT["86"], bemessung: "kz86", steuer: "tax86" },
  { kz: "87", label: KZ_TEXT["87"], bemessung: "kz87" },
  { kz: "21", label: KZ_TEXT["21"], bemessung: "kz21" },
  { kz: "60", label: KZ_TEXT["60"], bemessung: "kz60" },
  { kz: "45", label: KZ_TEXT["45"], bemessung: "kz45" },
  { kz: "50", label: KZ_TEXT["50"], bemessung: "kz50" },
  { kz: "48", label: KZ_TEXT["48"], bemessung: "kz48" },
  { kz: "41", label: KZ_TEXT["41"], bemessung: "kz41" },
  { kz: "43", label: KZ_TEXT["43"], bemessung: "kz43" },
  { kz: "46 / 47", label: KZ_TEXT["46"], bemessung: "kz46", steuer: "kz47" },
  { kz: "84 / 85", label: KZ_TEXT["84"], bemessung: "kz84", steuer: "kz85" },
  { kz: "89", label: KZ_TEXT["89"], bemessung: "kz89", steuer: "tax89" },
  { kz: "93", label: KZ_TEXT["93"], bemessung: "kz93", steuer: "tax93" },
  { kz: "66", label: KZ_TEXT["66"], steuer: "kz66" },
  { kz: "67", label: KZ_TEXT["67"], steuer: "kz67" },
  { kz: "61", label: KZ_TEXT["61"], steuer: "kz61" },
  { kz: "62", label: KZ_TEXT["62"], steuer: "kz62" },
  { kz: "–", label: "Regulär besteuerte Umsätze zu 0 %, in keiner Kennzahl gemeldet", bemessung: "steuerfrei" },
];

/** Zeilen der Gruppe, die etwas tragen */
export const belegteZeilen = (k: JournalKennzahlen) => ZEILEN.filter((z) => (z.bemessung && k[z.bemessung] !== 0) || (z.steuer && k[z.steuer] !== 0));

/** Spaltenköpfe der Jahresansicht: Zeilen der Anlage EÜR im Vordruck des Jahres (`euerUstZeilen`); `gezahltKurz` beschriftet die Zelle am Handy (100 px breit) */
export const zahlungsSpalten = (zeilen: { erstattet: number; gezahlt: number }) => ({
  gezahlt: `An das Finanzamt gezahlt (Zeile ${zeilen.gezahlt})`,
  gezahltKurz: `Gezahlt (Zeile ${zeilen.gezahlt})`,
  erstattet: `Erstattet (Zeile ${zeilen.erstattet})`,
});

export const OHNE_BEZUG = "Ohne Bezug auf eine Voranmeldung";
export const REST = "Buchungen ohne Zuordnung (gegen die gemeinsame Anlage EÜR)";

/**
 * Zeilen des Dialogs eines Betriebs: seine Zahlungen und, beim Betrieb für Buchungen ohne KOST1, der Rest, der in seiner Zeile mitzählt.
 * Die Anteile ergeben so gezahlt minus erstattet der Zeile.
 */
export function dialogZeilen(
  zahlungen: readonly { id: string; datum: string; konto: string | null; betrag: number; anteil: number; eingefroren?: boolean }[],
  rest: number,
): { id: string; datum: string | null; konto: string; betrag: number | null; anteil: number; eingefroren?: boolean }[] {
  return [
    ...zahlungen.map((z) => ({ ...z, konto: z.konto ?? OHNE_BEZUG })),
    ...(rest === 0 ? [] : [{ id: "rest", datum: null, konto: REST, betrag: null, anteil: rest }]),
  ];
}
