import type { Bundesland, Cents, Horizont, Kontenrahmen, Rechtsform, Versteuerung } from "@haben/core";
import { horizontEnde, kalenderjahr } from "@haben/core";
import { kleinunternehmerHistory, loadCompany, versteuerungForYear, type Company } from "../stammdaten/index.ts";
import { bankdatenBeginn } from "./konten.ts";

/** Was jeder Adapter braucht: Stichtag, Ende des Horizonts und die Firmendaten, die Termine und Steuer bestimmen */
export interface Kontext {
  heute: string;
  /** Letzter Tag des Horizonts, einschließlich */
  bis: string;
  bundesland: Bundesland | null;
  rechtsform: Rechtsform;
  kontenrahmen: Kontenrahmen;
  taxpayer: Company["taxpayer"];
  /** Ist- oder Sollversteuerung im Jahr eines Tages */
  versteuerung: (datum: string) => Versteuerung;
  /** Kleinunternehmer am Tag: keine Umsatzsteuer, keine Vorsteuer */
  kleinunternehmer: (datum: string) => boolean;
  /** Nur steuerfreie Umsätze ohne Vorsteuerabzug (Firmendaten): Belege ohne eigene Angabe ziehen keine Vorsteuer ab */
  ohneVorsteuerabzug: boolean;
  /** Gründungsdatum aus den Firmendaten: Beginn der Tätigkeit, für den Termin der Sondervorauszahlung im ersten Jahr */
  foundedOn: string | null;
  /** Erster Bankumsatz der Konten im Bestand: Steuertermine vor heute zählen nur danach als überfällig; null ohne Umsätze */
  bankdatenAb: string | null;
  /** Mindestbestand aus den Firmendaten (#1381); null = keine Warnung */
  mindestbestand: Cents | null;
  /** Lohn in der Vorschau aus den Firmendaten (#1381); null = automatisch */
  liquiditaetLohn: boolean | null;
  /** Forderungen zu dem Tag, an dem der Kunde erfahrungsgemäß zahlt (#2759) */
  zahlungsverhalten: boolean;
  /** Zahlungsziel neuer Rechnungen in Tagen (Firmendaten), für Abschläge ohne Rechnung (#2538) */
  zahlungsziel: number;
}

export async function ladeKontext(heute: string, horizont: Horizont): Promise<Kontext> {
  const bis = horizontEnde(heute, horizont);
  const [company, ku, bankdatenAb] = await Promise.all([loadCompany(), kleinunternehmerHistory(), bankdatenBeginn()]);
  const jahre = Array.from({ length: kalenderjahr(bis) - kalenderjahr(heute) + 1 }, (_, i) => kalenderjahr(heute) + i);
  const versteuerung = new Map(await Promise.all(jahre.map(async (jahr) => [jahr, await versteuerungForYear(jahr)] as const)));
  return {
    heute,
    bis,
    bundesland: company.bundesland,
    rechtsform: company.rechtsform,
    kontenrahmen: company.kontenrahmen,
    taxpayer: company.taxpayer,
    // Ein Jahr außerhalb des Horizonts kommt nur bei Posten vor heute vor; dort gilt das Jahr von heute
    versteuerung: (datum) => versteuerung.get(kalenderjahr(datum)) ?? versteuerung.get(kalenderjahr(heute))!,
    kleinunternehmer: ku,
    ohneVorsteuerabzug: company.ohneVorsteuerabzug,
    foundedOn: company.foundedOn,
    bankdatenAb,
    mindestbestand: company.mindestbestand,
    liquiditaetLohn: company.liquiditaetLohn,
    zahlungsverhalten: company.liquiditaetZahlungsverhalten,
    zahlungsziel: company.paymentTermDays,
  };
}
