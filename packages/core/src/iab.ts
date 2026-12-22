import type { ScheduleYear } from "./afa.ts";
import { afaJahr, jahresende } from "./afa-stufenplan.ts";

// § 7g Abs. 1 EStG: getrennte Grenzen für Gewinn und offene Abzugsbeträge je Betrieb (BMF vom 15.06.2022, Rz. 10: betriebsbezogener
// Höchstbetrag; Rz. 15: bei mehreren Betrieben für jeden gesondert zu prüfen). Der Aufrufer übergibt den Bestand des Betriebs.
const IAB_GRENZE = 20_000_000;

export function iabAbzug(gewinn: number | null, offenerAltbestand: number | null, erwarteteKosten: number): number | null {
  if (gewinn === null || offenerAltbestand === null) return null;
  if (gewinn > IAB_GRENZE) return 0;
  return Math.max(0, Math.min(IAB_GRENZE - offenerAltbestand, Math.floor(erwarteteKosten / 2)));
}

/**
 * Prüft das Mindestende der Nutzung nach § 7g Abs. 4 Satz 1 EStG: bis zum Ende des dem Wirtschaftsjahr der Anschaffung
 * folgenden Wirtschaftsjahres (#2880).
 */
export function iabAbgangZuFrueh(anschaffung: string, abgang: string | null, beginnMonat = 1): boolean {
  return abgang !== null && abgang < jahresende(afaJahr(anschaffung, { beginnMonat }) + 1, { beginnMonat });
}

// § 7g Abs. 2 EStG: Kosten und Hinzurechnung begrenzen die Herabsetzung je Wirtschaftsgut.
export function iabHinzurechnung(
  abzugsjahr: number,
  investitionsjahr: number,
  offenerBetrag: number,
  kosten: number,
  hinzurechnung: number,
  herabsetzung: number,
): number {
  if (investitionsjahr <= abzugsjahr || investitionsjahr > abzugsjahr + 3) {
    throw new RangeError("Die Anlage liegt außerhalb der Investitionsfrist.");
  }
  if (
    ![offenerBetrag, kosten, hinzurechnung, herabsetzung].every(Number.isSafeInteger) ||
    hinzurechnung <= 0 ||
    hinzurechnung > Math.min(offenerBetrag, Math.floor(kosten / 2))
  ) {
    throw new RangeError("Die Hinzurechnung überschreitet den verfügbaren Betrag oder 50 % der Kosten.");
  }
  if (herabsetzung < 0 || herabsetzung > hinzurechnung) {
    throw new RangeError("Die Herabsetzung darf höchstens der Hinzurechnung entsprechen.");
  }
  return kosten - herabsetzung;
}

// § 7g Abs. 3 EStG: Nach Ende der Investitionsfrist ist das Abzugsjahr zu korrigieren.
export function iabRestkorrektur(abzugsjahr: number, letztesAbgeschlossenesJahr: number, offenerBetrag: number) {
  if (letztesAbgeschlossenesJahr < abzugsjahr + 3 || offenerBetrag <= 0) return null;
  return { jahr: abzugsjahr, betrag: offenerBetrag };
}

export interface IabTeilzuordnung {
  iabId: string;
  abzugsjahr: number;
  verfuegbar: number;
  hinzurechnung: number;
  herabsetzung: number;
}

/** Die 50-%-Grenze nach § 7g Abs. 2 EStG gilt pro Wirtschaftsgut über alle IAB hinweg. */
export function iabAnlagenbasis(investitionsjahr: number, kosten: number, zuordnungen: readonly IabTeilzuordnung[]): number {
  const verwendet = new Set<string>();
  let hinzurechnung = 0;
  let herabsetzung = 0;
  for (const teil of zuordnungen) {
    if (verwendet.has(teil.iabId)) throw new RangeError("Ein IAB darf je Anlage nur einmal zugeordnet werden.");
    verwendet.add(teil.iabId);
    iabHinzurechnung(teil.abzugsjahr, investitionsjahr, teil.verfuegbar, kosten, teil.hinzurechnung, teil.herabsetzung);
    hinzurechnung += teil.hinzurechnung;
    herabsetzung += teil.herabsetzung;
  }
  if (hinzurechnung > Math.floor(kosten / 2)) {
    throw new RangeError("Die Hinzurechnungen überschreiten zusammen 50 % der Kosten.");
  }
  return kosten - herabsetzung;
}

export interface IabGewinnbetraege {
  iabAbzug?: number;
  iabHinzurechnungVorjahr?: number;
  iabHinzurechnungVorZweiJahren?: number;
  iabHinzurechnungVorDreiJahren?: number;
}

/** Gewinnkorrektur nach § 7g Abs. 1 und Abs. 2 Satz 1. Die Herabsetzung wirkt über die Anlagenwerte. */
export function iabGewinnkorrektur({
  iabAbzug = 0,
  iabHinzurechnungVorjahr = 0,
  iabHinzurechnungVorZweiJahren = 0,
  iabHinzurechnungVorDreiJahren = 0,
}: IabGewinnbetraege): number {
  return iabHinzurechnungVorjahr + iabHinzurechnungVorZweiJahren + iabHinzurechnungVorDreiJahren - iabAbzug;
}

/** Steuerplan minus Handelsplan. Die Gewinnabweichung erfasst nur die im Jahr wirksamen Beträge. */
export function iabAnlagenueberleitung(handel: ScheduleYear, steuer: ScheduleYear) {
  if (handel.year !== steuer.year) throw new RangeError("Die Anlagenpläne müssen dasselbe Wirtschaftsjahr betreffen.");
  const zugang = steuer.addition - handel.addition;
  const afa = steuer.depreciation + (steuer.specialDepreciation ?? 0) - handel.depreciation - (handel.specialDepreciation ?? 0);
  const abgang = steuer.disposal - handel.disposal;
  return {
    anfang: steuer.opening - handel.opening,
    zugang,
    afa,
    abgang,
    ende: steuer.closing - handel.closing,
    gewinn: zugang - afa - abgang,
  };
}
