import { invoiceDueDate } from "./holidays.ts";
import type { Versteuerung } from "./kontenplan.ts";
import type { LiquiditaetsPosten } from "./liquiditaet.ts";
import type { Cents } from "./money.ts";
import { formatPercent } from "./skonto.ts";
import type { Bundesland } from "./steuernummer.ts";
import type { PlanRowStatus, PlanShare } from "./zahlungsplan.ts";

/*
 * Abschläge aus dem Zahlungsplan angenommener Angebote in der Liquiditätsvorschau (#2538). Der Plan nennt je Zeile nur
 * einen Text („bei Lieferung“), kein Datum, und das angenommene Angebot ist versiegelt; den Termin schätzt Haben deshalb:
 * - Entwurf der Abschlagsrechnung: zu seiner Fälligkeit, erwartet; liegt sie vor heute, heute plus sein Zahlungsziel.
 * - Zeile ohne Rechnung: die erste Zeile des Plans (Anzahlung „bei Auftragserteilung“) zur Annahme plus Zahlungsziel der
 *   Firmendaten, jede weitere zum Ende des Leistungszeitraums plus Zahlungsziel, frühestens ab heute, geschätzt. Eine
 *   weitere Zeile rückt nicht vor, nur weil die erste schon abgerechnet ist: Sie hängt am Fortschritt der Leistung
 *   („bei Lieferung“), nicht an der Annahme. Ohne Leistungszeitraum fehlen die weiteren; das sagt ein Hinweis.
 * Festgeschriebene und bezahlte Zeilen stehen schon als offene Forderung bzw. Anforderung in der Vorschau, die letzte
 * Zeile (Rest) rechnet die Schlussrechnung ab: beide zählen hier nicht.
 *
 * Umsatzsteuer: Bei Ist entsteht sie am Zahltag (§ 13 Abs. 1 Nr. 1 Buchst. b UStG). Bei Soll ist ein Abschlag vor dem Ende
 * der Leistung eine Anzahlung, die Steuer entsteht ebenfalls mit der Vereinnahmung (Buchst. a Satz 4); kommt er erst danach,
 * entsteht sie im Monat der Leistung (Satz 1), bei einem Entwurf über eine Teilleistung am Ende der Teilleistung (Satz 2).
 * Ende der Leistung ist das des Entwurfs, sonst das des Angebots. Anders als bei einer festgeschriebenen Rechnung steht davon
 * noch nichts im Journal.
 */

export interface AbschlagEntwurf {
  gross: Cents;
  tax: Cents;
  dueDate: string;
  paymentTermDays: number;
  /** `advance_type = 'teilleistung'` */
  teilleistung: boolean;
  serviceTo: string | null;
  /** Zahlart Lastschrift: Der Kunde zahlt am Fälligkeitstag, sein Zahlungsverhalten gilt nicht */
  lastschrift: boolean;
}

export interface AbschlagZeile {
  label: string;
  share: PlanShare;
  status: PlanRowStatus;
  /** Aus dem Plan (`planSchedule`), für eine Zeile ohne Rechnung */
  gross: Cents;
  tax: Cents;
  /** Nicht stornierter Entwurf der Abschlagsrechnung, bei Status `entwurf` */
  entwurf: AbschlagEntwurf | null;
}

export interface AbschlagPlan {
  /** ID des Angebots, Quelle des Postens */
  id: string;
  nummer: string;
  kunde: string;
  /** Tag der Annahme */
  angenommenAm: string;
  /** Ende des Leistungszeitraums am Angebot */
  leistungBis: string | null;
  zeilen: AbschlagZeile[];
}

export interface AbschlagRegeln {
  heute: string;
  /** Zahlungsziel neuer Abschlagsrechnungen in Tagen (Firmendaten) */
  zahlungsziel: number;
  bundesland: Bundesland | null;
  versteuerung: (datum: string) => Versteuerung;
  kleinunternehmer: (datum: string) => boolean;
  /** Tag, an dem der Kunde erfahrungsgemäß zahlt (#2759), oder null, wenn die Fälligkeit bleibt */
  erwartung: (faellig: string) => { datum: string; zahlungsverhalten: { faellig: string; tage: number } } | null;
}

const spaeter = (a: string, b: string) => (a > b ? a : b);

/** Ob eine Zeile in der Vorschau zählt: weder festgeschrieben noch bezahlt noch der Rest */
export const abschlagZaehlt = (zeile: Pick<AbschlagZeile, "share" | "status">): boolean =>
  zeile.share.kind !== "rest" && (zeile.status === "offen" || zeile.status === "entwurf");

/** „2. Abschlag 40 % · AN-2026-004 · Muster GmbH“ */
function abschlagText(plan: AbschlagPlan, zeile: AbschlagZeile, index: number): string {
  const anteil = zeile.share.kind === "prozent" ? ` ${formatPercent(zeile.share.value)}` : "";
  return [`${index + 1}. ${zeile.label}${anteil}`, plan.nummer, plan.kunde].filter(Boolean).join(" · ");
}

/** Fälligkeit und Sicherheit einer Zeile; null, wenn sich ohne Leistungszeitraum kein Termin schätzen lässt */
function termin(plan: AbschlagPlan, zeile: AbschlagZeile, erste: boolean, r: AbschlagRegeln): { faellig: string; geschaetzt: boolean } | null {
  const e = zeile.entwurf;
  if (e) return { faellig: e.dueDate >= r.heute ? e.dueDate : invoiceDueDate(r.heute, e.paymentTermDays, r.bundesland), geschaetzt: false };
  const ab = erste ? plan.angenommenAm : plan.leistungBis;
  if (!ab) return null;
  return { faellig: invoiceDueDate(spaeter(ab, r.heute), r.zahlungsziel, r.bundesland), geschaetzt: true };
}

/** Posten der noch nicht festgeschriebenen Abschläge eines Plans und ein Hinweis, wenn welche ohne Termin fehlen */
export function abschlagPosten(plan: AbschlagPlan, r: AbschlagRegeln): { posten: LiquiditaetsPosten[]; hinweis: string | null } {
  const zeilen = plan.zeilen.map((zeile, index) => ({ zeile, index })).filter(({ zeile }) => abschlagZaehlt(zeile));
  const geplant = zeilen.map(({ zeile, index }) => ({ zeile, index, termin: termin(plan, zeile, index === 0, r) }));
  const posten = geplant.flatMap(({ zeile, index, termin }) => {
    if (!termin) return [];
    const e = zeile.entwurf;
    const erwartet = e?.lastschrift ? null : r.erwartung(termin.faellig);
    const datum = erwartet?.datum ?? termin.faellig;
    const leistungsende = e?.serviceTo ?? plan.leistungBis;
    const steuerTag = r.versteuerung(datum) === "soll" && leistungsende && leistungsende < datum ? leistungsende : datum;
    const steuer = r.kleinunternehmer(datum) ? 0 : (e?.tax ?? zeile.tax);
    const betrag = e?.gross ?? zeile.gross;
    if (betrag <= 0) return [];
    return [
      {
        datum,
        betrag,
        richtung: "ein" as const,
        text: abschlagText(plan, zeile, index),
        quelle: { art: "abschlag" as const, id: plan.id },
        sicherheit: termin.geschaetzt ? ("geschaetzt" as const) : ("erwartet" as const),
        ...(erwartet ? { zahlungsverhalten: erwartet.zahlungsverhalten } : {}),
        ...(steuer !== 0 ? { steuer: { betrag: steuer, datum: steuerTag } } : {}),
      },
    ];
  });
  const ohneTermin = geplant.filter((g) => g.termin === null).length;
  const hinweis =
    ohneTermin === 0
      ? null
      : `Angebot ${plan.nummer}: ${ohneTermin === 1 ? "Ein Abschlag" : `${ohneTermin} Abschläge`} aus dem Zahlungsplan ${ohneTermin === 1 ? "fehlt" : "fehlen"} in der Vorschau, weil das Angebot keinen Leistungszeitraum nennt.`;
  return { posten, hinweis };
}
