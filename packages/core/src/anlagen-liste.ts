import type { ScheduleYear } from "./afa.ts";
import type { PrivateUse } from "./private-use.ts";

/** Was die Liste der Anlagen von einer Anlage braucht (listAssets in apps/web) */
export interface ListenAnlage {
  /** Zeile des Plans im Jahr, null ohne AfA */
  year: Pick<ScheduleYear, "depreciation" | "specialDepreciation" | "disposal"> | null;
  closing: number | null;
  /** Im Jahr etwas zu buchen und noch nicht gebucht */
  pending: boolean;
  bookedYears: number[];
  privateUse: PrivateUse | null;
  privateUseYear: { months: number[]; withdrawal: number; vat: number } | null;
}

/**
 * Anlagen des Jahres: mit AfA, mit Buchwert, privat genutzt oder mit offener oder gebuchter Buchung im Jahr. Ein Fahrrad
 * nach dem Ende der AfA hat noch Umsatzsteuer auf die Privatnutzung (#530), ein Pkw seine Entnahme, eine abgeschriebene
 * Anlage ihren Abgang als Entnahme; „AfA … buchen“ zählt sie mit, und danach steht sie mit „Gebucht“ da. Die Seite
 * Anlagen und die REST-API (#3467) zeigen dieselbe Auswahl.
 */
export function sichtbareAnlagen<A extends ListenAnlage>(anlagen: A[], jahr: number): A[] {
  return anlagen.filter(
    (a) => a.year !== null || (a.closing !== null && a.closing > 0) || (a.privateUseYear?.months.length ?? 0) > 0 || a.pending || a.bookedYears.includes(jahr),
  );
}
