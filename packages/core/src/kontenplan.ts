import { INPUT_TAX_2020_ACCOUNTS } from "./input-tax-2020.ts";
import { isKapitalgesellschaft, type Rechtsform } from "./rechtsform.ts";

/*
 * Kontenrahmen, die bebuchten Konten je Rahmen, die Ausgabenkategorien und die Kontenbezeichnungen. Teil von
 * posting.ts, das alles weiterreicht.
 */

export type Kontenrahmen = "SKR03" | "SKR04";
export type Versteuerung = "ist" | "soll";

/** Konten, die Haben bisher bebucht. Vor dem Echtbetrieb mit dem Steuerberater abgleichen. */
export const ACCOUNTS = {
  SKR03: {
    forderungen: "1400",
    bank: "1200",
    kasse: "1000",
    erloese: { 1900: "8400", 700: "8300", 0: "8200" },
    /** Regulär zu 0 % nach § 12 Abs. 3 UStG (#3407): DATEV 2026 „Erlöse 0 % USt“, AM ohne Steuer, Kz 87; `erloese[0]` ohne Kennzahl */
    erloeseNullsatz: "8290",
    erloeseSonder: {
      reverse_charge: "8336",
      bauleistung_13b: "8337",
      drittland: "8338",
      eu_sonstige: "8339",
      ig_lieferung: "8125",
      ausfuhr: "8120",
      steuerfrei_vorsteuer: "8150",
      steuerfrei: "8100",
      kleinunternehmer: "8192",
    },
    ust: { 1900: "1776", 700: "1771" },
    ustNichtFaellig: { 1900: "1766", 700: "1761" },
    /**
     * Vorsteuer je Satz; `custom` für einen eigenen Satz am Eingangsbeleg (#696), etwa den Durchschnittssatz eines Land- oder
     * Forstwirts (§ 24 UStG): DATEV-Kontenrahmen SKR03 2026, 1570 „Abziehbare Vorsteuer“, kein Automatikkonto, Kz 66.
     * 16 % und 5 % (1.7.–31.12.2020, § 28 UStG) bis Buchungsjahr 2023 auf 1575 „Abziehbare Vorsteuer 16 %“ und 1568
     * „Abziehbare Vorsteuer 5 %“, ab 2024 auf 1570: DATEV hat 1575/1568 zum Jahreswechsel 2023/2024 gelöscht bzw. reserviert
     * (DATEV Dok.-Nr. 1029365, Kap. 4.1; input-tax-2020.ts). Die Schlüssel 9 und 8 arbeiteten in der Zeit mit 16 % und 5 %
     * (DATEV-Serviceinformation Dok.-Nr. 1018040, Abschnitt 5).
     */
    vorsteuer: { 1900: "1576", 700: "1571", ...INPUT_TAX_2020_ACCOUNTS.SKR03 },
    /**
     * Zwischenkonto für die Vorsteuer einer Gutschrift, die bereits Bezahltes erstattet (#786): Die Berichtigung wird nach
     * § 17 Abs. 1 Satz 2 und 8 UStG erst gezogen, wenn das Geld zurückkommt oder verrechnet wird. DATEV-Kontenrahmen 2026,
     * SKR03 1548 „Vorsteuer in Folgeperiode/im Folgejahr abziehbar“ (sonstige Vermögensgegenstände; kein Automatikkonto,
     * keine eigene Kennzahl, also nicht in Kz 66).
     */
    vorsteuerNochNichtAbziehbar: "1548",
    /** § 13b: selbst geschuldete Umsatzsteuer und die Vorsteuer daraus */
    ustRc: "1787",
    vorsteuerRc: "1577",
    /**
     * § 13b Abs. 1 mit Leistung nach dem Belegmonat (#2181): die selbst geschuldete Steuer, die erst mit Ablauf des Monats
     * der Leistung bzw. der Zahlung entsteht, bis zur Umbuchung auf ustRc. DATEV-Kontenrahmen 2026, SKR03 1725
     * „Umsatzsteuer in Folgeperiode fällig (§§ 13 Abs. 1 Nr. 6 und 13b Abs. 2 UStG)“ (S. 10, sonstige Verbindlichkeiten,
     * kein Automatikkonto, keine Kennzahl). Die Vorsteuer daraus wartet auf vorsteuerNochNichtAbziehbar mit VSt13b.
     */
    ustRcNochNichtEntstanden: "1725",
    /**
     * Innergemeinschaftlicher Erwerb (§ 1a UStG): Erwerbsteuer und Vorsteuer daraus, je Satz (DATEV-Kontenrahmen SKR03 2026;
     * 1772 und 1572 sind die Konten ohne Satz, Haben nimmt sie für 7 %). Kein Automatikkonto: Haben bucht die Steuer selbst.
     */
    ustIge: { 1900: "1774", 700: "1772" },
    vorsteuerIge: { 1900: "1574", 700: "1572" },
    verbindlichkeiten: "1600",
    /** DATEV SKR03 2026, Art.-Nr. 11174, S. 10: Anzahlungen ohne AM-Funktion; Umsatzsteuer wird separat gebucht. */
    erhalteneAnzahlungen: "1710",
    /**
     * Verrechnungskonto für zwei Belege ohne Zahlung (#274, #786): DATEV-Kontenrahmen 2026, SKR03 1590 „Durchlaufende
     * Posten“ (sonstige Vermögensgegenstände oder sonstige Verbindlichkeiten). Je Verrechnung bucht jede Belegseite ihren
     * Anteil hierher, Rechnung und Gutschrift zusammen auf null; kein Automatikkonto, die Buchung trägt keine Steuer.
     */
    verrechnung: "1590",
    privateinlagen: "1890",
    privatentnahmen: "1800",
    /** Spenden aus dem Betrieb, im Einzelunternehmen privat (Sonderausgabe, § 10b EStG); DATEV SKR03 1840 „Zuwendungen, Spenden“ */
    spenden: "1840",
    /** GmbH, UG: Gesellschafter-Verrechnungskonto statt Privat (DATEV SKR03: Verbindlichkeiten gegenüber Gesellschaftern) */
    gesellschafter: "0730",
    /** GmbH, UG: einbehaltene KapESt, Soli und KiSt auf offene Ausschüttungen (DATEV SKR03 1746) */
    kapestEinbehalt: "1746",
    geldtransit: "1360",
    ustVorauszahlung: "1780",
    /** Sondervorauszahlung bei Dauerfristverlängerung, „Umsatzsteuer-Vorauszahlungen 1/11“ (DATEV SKR03 1781) */
    sondervorauszahlung: "1781",
    nebenkostenGeldverkehr: "4970",
    saldenvortrag: "9000",
    /** Bezahlte Mahngebühren, Pauschalen und Verzugszinsen: kein Entgelt für eine Leistung, deshalb ohne Umsatzsteuer */
    mahnerloes: "2650",
    /**
     * Gezahlte Mahngebühren und Verzugskosten an Lieferanten (Aufwand, ohne Vorsteuer, kein Entgelt für eine Leistung):
     * DATEV SKR03 4900 „Sonstige betriebliche Aufwendungen“, wie die Kategorie „sonstiges“ (EXPENSE_CATEGORIES); in der EÜR
     * unter „Sonstiger Aufwand“, den übrigen Betriebsausgaben (Anleitung zur Anlage EÜR 2025)
     */
    mahngebuehrGezahlt: "4900",
    /**
     * Gezahlte Verzugszinsen an Lieferanten: DATEV SKR03 2110 „Zinsaufwendungen für kurzfristige Verbindlichkeiten“, wie
     * die Zinsen eines kurzfristigen Darlehens (darlehen.ts); in der EÜR „Übrige Schuldzinsen“, Zeile 56 (§ 4 Abs. 4a EStG,
     * Anleitung zur Anlage EÜR 2025)
     */
    verzugszinsGezahlt: "2110",
    /** Zinsen auf Guthaben eines betrieblichen Kontos (DATEV SKR03 2650 „Sonstige Zinsen und ähnliche Erträge“) */
    zinsertraege: "2650",
    /**
     * Echter Schadenersatz und Entschädigungen ohne Leistungsaustausch, nicht steuerbar (UStAE 1.3 Abs. 1): DATEV-
     * Kontenrahmen 2026, SKR03 2742 „Versicherungsentschädigungen und Schadenersatzleistungen“ (S. 17), kein Automatikkonto
     */
    schadenersatz: "2742",
    /** Sonstige betriebliche Erträge mit Umsatzsteuer, direkt gebucht (#2347); kein Automatikkonto, dasselbe Konto wie `kartenCashback` */
    sonstigeErtraege: "8603",
    /** DATEV SKR03 2026, Art.-Nr. 11174, S. 27: Sonstige betriebliche Erträge ohne Umsatzsteuer-Automatik. */
    kartenCashback: "8603",
    /** Ausbuchungen (§ 17 UStG): gewährte und erhaltene Skonti, Forderungsverluste */
    skontiGewaehrt: "8730",
    skontiErhalten: "3730",
    forderungsverluste: "2400",
    /** Kursdifferenzen bei Fremdwährung: ohne Umsatzsteuer, die bleibt beim Kurs der Rechnung (§ 16 Abs. 6 UStG) */
    kursAufwand: "2150",
    kursErtrag: "2660",
  },
  SKR04: {
    forderungen: "1200",
    bank: "1800",
    kasse: "1600",
    erloese: { 1900: "4400", 700: "4300", 0: "4200" },
    erloeseNullsatz: "4290",
    erloeseSonder: {
      reverse_charge: "4336",
      bauleistung_13b: "4337",
      drittland: "4338",
      eu_sonstige: "4339",
      ig_lieferung: "4125",
      ausfuhr: "4120",
      steuerfrei_vorsteuer: "4150",
      steuerfrei: "4100",
      kleinunternehmer: "4184",
    },
    ust: { 1900: "3806", 700: "3801" },
    ustNichtFaellig: { 1900: "3816", 700: "3811" },
    /**
     * Wie SKR03; `custom`: DATEV-Kontenrahmen SKR04 2026, 1400 „Abziehbare Vorsteuer“ (#696). 16 % und 5 %: bis
     * Buchungsjahr 2023 auf 1405 und 1403, ab 2024 auf 1400 (DATEV Dok.-Nr. 1029365, Kap. 4.1)
     */
    vorsteuer: { 1900: "1406", 700: "1401", ...INPUT_TAX_2020_ACCOUNTS.SKR04 },
    /** Zwischenkonto wie SKR03 1548; DATEV-Kontenrahmen 2026, SKR04 1434 „Vorsteuer in Folgeperiode/im Folgejahr abziehbar“ */
    vorsteuerNochNichtAbziehbar: "1434",
    ustRc: "3837",
    vorsteuerRc: "1407",
    /** Wie SKR03 1725; DATEV-Kontenrahmen 2026, SKR04 3865 „Umsatzsteuer in Folgeperiode fällig (§§ 13 Abs. 1 Nr. 6 und 13b Abs. 2 UStG)“ (S. 14) */
    ustRcNochNichtEntstanden: "3865",
    /** Innergemeinschaftlicher Erwerb (DATEV-Kontenrahmen SKR04 2026; 3802 und 1402 ohne Satz, für 7 %) */
    ustIge: { 1900: "3804", 700: "3802" },
    vorsteuerIge: { 1900: "1404", 700: "1402" },
    verbindlichkeiten: "3300",
    /** DATEV SKR04 2026, Art.-Nr. 11175, S. 11: Anzahlungen ohne AM-Funktion; Umsatzsteuer wird separat gebucht. */
    erhalteneAnzahlungen: "3250",
    /** Verrechnungskonto wie SKR03 1590; DATEV-Kontenrahmen 2026, SKR04 1370 „Durchlaufende Posten“ */
    verrechnung: "1370",
    privateinlagen: "2180",
    privatentnahmen: "2100",
    /** DATEV SKR04 2250 „Zuwendungen, Spenden“ */
    spenden: "2250",
    /** GmbH, UG: Gesellschafter-Verrechnungskonto statt Privat (DATEV SKR04: Verbindlichkeiten gegenüber Gesellschaftern) */
    gesellschafter: "3510",
    kapestEinbehalt: "3760",
    geldtransit: "1460",
    ustVorauszahlung: "3820",
    /** „Umsatzsteuer-Vorauszahlung 1/11“ (DATEV SKR04 3830) */
    sondervorauszahlung: "3830",
    nebenkostenGeldverkehr: "6855",
    saldenvortrag: "9000",
    mahnerloes: "7100",
    /** Wie SKR03 4900; DATEV SKR04 6300 „Sonstige betriebliche Aufwendungen“ */
    mahngebuehrGezahlt: "6300",
    /** Wie SKR03 2110; DATEV SKR04 7310 „Zinsaufwendungen für kurzfristige Verbindlichkeiten“ */
    verzugszinsGezahlt: "7310",
    zinsertraege: "7100",
    /** Wie SKR03 2742; DATEV-Kontenrahmen 2026, SKR04 4970 „Versicherungsentschädigungen und Schadenersatzleistungen“ (S. 18) */
    schadenersatz: "4970",
    /** Wie SKR03 8603 (#2347) */
    sonstigeErtraege: "4830",
    /** DATEV SKR04 2026, Art.-Nr. 11175, S. 17: Sonstige betriebliche Erträge ohne Umsatzsteuer-Automatik. */
    kartenCashback: "4830",
    skontiGewaehrt: "4730",
    skontiErhalten: "5730",
    forderungsverluste: "6930",
    kursAufwand: "6880",
    kursErtrag: "4840",
  },
} as const;

/**
 * Gegenkonto für Geld zwischen Unternehmen und Inhaber: im Einzelunternehmen Privateinlage (Geld kommt ins Unternehmen)
 * bzw. Privatentnahme, in GmbH und UG für beide Richtungen das Gesellschafter-Verrechnungskonto. Eine Kapitalgesellschaft
 * hat kein Privat; was der Gesellschafter auslegt oder bekommt, ist eine Forderung bzw. Verbindlichkeit ihm gegenüber.
 */
export function ownerAccount(kontenrahmen: Kontenrahmen, rechtsform: Rechtsform, direction: "einlage" | "entnahme"): string {
  const accounts = ACCOUNTS[kontenrahmen];
  if (isKapitalgesellschaft(rechtsform)) return accounts.gesellschafter;
  return direction === "einlage" ? accounts.privateinlagen : accounts.privatentnahmen;
}

/**
 * Was eine Ausgabenkategorie kann. Jede Kategorie nennt unter `nicht`, was für sie nicht gilt; so beantwortet eine neue
 * Kategorie jede Frage an einer Stelle, statt in verstreuten Listen zu fehlen (#1975):
 *
 * - `aufwand`: Betriebsausgabe in EÜR und BWA. Nicht beim Anlagegut (wirkt über die AfA), bei der Einfuhrumsatzsteuer
 *   (ist Vorsteuer, Kz 62) und bei der Privatentnahme (#1975): Sie ist keine Betriebsausgabe (§ 4 Abs. 1 Satz 2,
 *   § 12 Nr. 1 EStG).
 * - `direkt`: unter „Direkt buchen“ ohne Beleg wählbar. Nicht, wo es den Beleg braucht: Anlagegut und geringwertiges
 *   Wirtschaftsgut für das Anlagenverzeichnis, Einfuhrumsatzsteuer für den Bescheid des Zolls, Bewirtung für den
 *   Bewirtungsbeleg (§ 4 Abs. 5 Satz 1 Nr. 2 Satz 2 EStG), Geschenke beider Kategorien für die Empfänger (§ 4 Abs. 7
 *   EStG); und nicht bei Kontoführung und Gebühren, die „Direkt buchen“ schon als eigenen Eintrag hat, und bei der
 *   Privatentnahme: Sie entsteht nur in einer Aufteilung.
 * - `eigenesKonto`: Elternkategorie eines eigenen Sachkontos (#270). Nicht bei Kategorien ohne Aufwandsbuchung, mit eigener
 *   Behandlung oder als Wareneinsatz: Anlagegut, Hardware, Einfuhrumsatzsteuer, Kontoführung, Wareneinkauf, Bezugsnebenkosten, Zölle, Fremdleistungen,
 *   Kfz-Steuer, Privatentnahme und nicht abziehbare Geschenke, für die niemand ein Sachkonto anlegt. Zusätzlich muss
 *   das Konto in der Aufwandsklasse liegen (ownAccountParents).
 * - `dauerbeleg`: Vorlage für wiederkehrende Belege. Nicht beim Anlagegut, das je Anschaffung eine eigene Anlage wird, und
 *   nicht bei der Privatentnahme: Eine wiederkehrende Entnahme ist keine Vorlage. Ebenso nicht bei nicht abziehbaren
 *   Geschenken, die einzeln mit ihrem Empfänger aufzuzeichnen sind (§ 4 Abs. 7 EStG).
 */
export type KategorieEigenschaft = "aufwand" | "direkt" | "eigenesKonto" | "dauerbeleg";

interface Kategoriesteckbrief {
  label: string;
  SKR03: string;
  SKR04: string;
  /** Ein einheitlicher Gegenstand mit Mindestnutzung nach § 15 Abs. 1 Satz 2 UStG */
  gegenstand?: true;
  /** Was für die Kategorie nicht gilt; leer = alles */
  nicht: readonly KategorieEigenschaft[];
}

/**
 * Ausgabenkategorien für Belege mit Aufwandskonto je Kontenrahmen und ihrem Steckbrief (KategorieEigenschaft).
 * Vor dem Echtbetrieb mit dem Steuerberater abgleichen.
 */
export const EXPENSE_CATEGORIES = {
  software: { label: "Software und Lizenzen", SKR03: "4964", SKR04: "6837", nicht: [] },
  edv: { label: "Hosting und IT-Dienste", SKR03: "4806", SKR04: "6495", nicht: [] },
  // DATEV „Reparaturen und Instandhaltung von anderen Anlagen und Betriebs- und Geschäftsausstattung“ (#312); EDV und Kfz
  // haben eigene Kategorien
  reparatur: { label: "Reparatur und Instandhaltung (Ausstattung, ohne EDV und Kfz)", SKR03: "4805", SKR04: "6470", nicht: [] },
  // DATEV „Miete (unbewegliche Wirtschaftsgüter)“: Geschäftsräume und betrieblich genutzte Grundstücke (#312)
  miete: { label: "Miete für Geschäftsräume", SKR03: "4210", SKR04: "6310", nicht: [] },
  // Häusliches Arbeitszimmer nach § 4 Abs. 5 Satz 1 Nr. 6b EStG (#2391): 4288/6348 sind die DATEV-Konten dafür.
  // Kein direkter Aufwand, weil der Anteil aus einem Beleg über den Gesamtbetrag entsteht; kein eigenes Konto, weil
  // 4288 und 6348 die einzigen Konten für diesen Zweck sind (ADR arbeitszimmer-eine-kategorie)
  arbeitszimmer: { label: "Häusliches Arbeitszimmer (abziehbarer Anteil)", SKR03: "4288", SKR04: "6348", nicht: ["direkt", "eigenesKonto"] },
  // Miete und Leasing beweglicher Wirtschaftsgüter ohne Fahrzeuge (#2363), getrennt wie im DATEV-Kontenrahmen 2026 (G K):
  // „Mieten für Einrichtungen (bewegliche Wirtschaftsgüter)“ und „Mietleasing bewegliche Wirtschaftsgüter für Betriebs- und
  // Geschäftsausstattung“. Die E-Bilanz trennt sie ebenso (leaseMoveable, leasingAll.moveable); Anlage EÜR und Hinzurechnung
  // nach § 8 Nr. 1 d GewStG nicht (Kz 222, ein Fünftel, koerperschaft.ts)
  geraeteMiete: { label: "Miete für Geräte und Ausstattung (ohne Kfz)", SKR03: "4960", SKR04: "6835", nicht: [] },
  geraeteLeasing: { label: "Leasing für Geräte und Ausstattung (ohne Kfz)", SKR03: "4965", SKR04: "6840", nicht: [] },
  hardware: { gegenstand: true, label: "Hardware (GWG bis 800 € netto)", SKR03: "0480", SKR04: "0670", nicht: ["direkt", "eigenesKonto"] },
  telefon: { label: "Telefon", SKR03: "4920", SKR04: "6805", nicht: [] },
  internet: { label: "Internet", SKR03: "4925", SKR04: "6810", nicht: [] },
  buero: { label: "Bürobedarf", SKR03: "4930", SKR04: "6815", nicht: [] },
  // DATEV „Sonstiger Betriebsbedarf“: laufendes Verbrauchsmaterial außer Bürobedarf (#312)
  betriebsbedarf: { label: "Sonstiger Betriebsbedarf", SKR03: "4980", SKR04: "6850", nicht: [] },
  // DATEV-Kontenrahmen 2026 „Aufwendungen für Abraum- und Abfallbeseitigung“ (#3301); nicht die Rückstellung dafür
  // (SKR03 0973, SKR04 3085)
  entsorgung: { label: "Entsorgung", SKR03: "4969", SKR04: "6859", nicht: [] },
  literatur: { label: "Fachliteratur", SKR03: "4940", SKR04: "6820", nicht: [] },
  fortbildung: { label: "Fortbildung", SKR03: "4945", SKR04: "6821", nicht: [] },
  fahrtkosten: { label: "Reisekosten: Fahrten", SKR03: "4673", SKR04: "6673", nicht: [] },
  uebernachtung: { label: "Reisekosten: Übernachtung", SKR03: "4676", SKR04: "6680", nicht: [] },
  porto: { label: "Porto", SKR03: "4910", SKR04: "6800", nicht: [] },
  // DATEV „Kosten der Warenabgabe“ (#2918): Verpackung für die Ware und der Versand der Ware an Kunden, nicht die Post der
  // Verwaltung (Porto). Gehört nicht dazu: Eingangsfrachten beim Wareneinkauf (bezugsnebenkosten)
  verpackung: { label: "Verpackungsmaterial", SKR03: "4710", SKR04: "6710", nicht: [] },
  ausgangsfrachten: { label: "Ausgangsfrachten (Versand an Kunden)", SKR03: "4730", SKR04: "6740", nicht: [] },
  werbung: { label: "Werbung", SKR03: "4600", SKR04: "6600", nicht: [] },
  // Bewirtung: 70 % Betriebsausgabe, die Vorsteuer voll (§ 4 Abs. 5 Nr. 2 EStG); die Aufteilung macht die EÜR
  bewirtung: { label: "Bewirtung von Geschäftspartnern (70 % abziehbar)", SKR03: "4650", SKR04: "6640", nicht: ["direkt"] },
  geschenke: { label: "Geschenke an Geschäftspartner (bis 50 € je Empfänger und Jahr)", SKR03: "4630", SKR04: "6610", nicht: ["direkt"] },
  // Über der Freigrenze von 50 € je Empfänger und Jahr: Betriebsausgabe, die den Gewinn nicht mindern darf (§ 4 Abs. 5
  // Satz 1 Nr. 1 EStG), keine Entnahme (§ 4 Abs. 1 Satz 2 EStG). Die Vorsteuer ist nicht abziehbar (§ 15 Abs. 1a UStG),
  // gebucht wird brutto (KEIN_VORSTEUERABZUG); in der Anlage EÜR steht der Betrag nur in Zeile 62 „nicht abziehbar“
  // (#2474). DATEV „Geschenke nicht abzugsfähig ohne § 37b EStG“; die Pauschalsteuer nach § 37b EStG ist nicht abgebildet.
  geschenkeNichtAbziehbar: {
    label: "Geschenke an Geschäftspartner (über 50 € je Empfänger und Jahr, nicht abziehbar)",
    SKR03: "4635",
    SKR04: "6620",
    nicht: ["direkt", "eigenesKonto", "dauerbeleg"],
  },
  beratung: { label: "Rechts- und Beratungskosten", SKR03: "4950", SKR04: "6825", nicht: [] },
  buchfuehrung: { label: "Buchführung und Steuerberatung", SKR03: "4955", SKR04: "6830", nicht: [] },
  // Waren zum Weiterverkauf; DATEV „Wareneingang“, Vorsteuer je nach Beleg
  wareneinkauf: { gegenstand: true, label: "Wareneinkauf (Handelsware)", SKR03: "3200", SKR04: "5200", nicht: ["eigenesKonto"] },
  // DATEV „Bezugsnebenkosten“ (#3374; Kontenrahmen 2026, SKR03 Art.-Nr. 11174, SKR04 11175): Fracht und Versand beim Einkauf der Ware (§ 255 Abs. 1 HGB), nicht an Kunden (ausgangsfrachten), nicht die Post (porto)
  // Wie der Wareneinkauf in der EÜR „einschließlich der Nebenkosten“, in der BWA im Material- und Wareneinkauf; kein Gegenstand mit Mindestnutzung (§ 15 Abs. 1 Satz 2 UStG): Fracht ist eine sonstige Leistung
  bezugsnebenkosten: { label: "Bezugsnebenkosten (Fracht und Versand beim Wareneinkauf)", SKR03: "3800", SKR04: "5800", nicht: ["eigenesKonto"] },
  // DATEV „Zölle und Einfuhrabgaben“ (#3601, Kontenrahmen 2026): ohne Steuerfunktion, Zoll ohne Umsatzsteuer; Anschaffungsnebenkosten wie die Bezugsnebenkosten (§ 255 Abs. 1 HGB)
  zoelle: { label: "Zölle und Einfuhrabgaben", SKR03: "3850", SKR04: "5840", nicht: ["eigenesKonto"] },
  fremdleistung: { label: "Fremdleistungen", SKR03: "3100", SKR04: "5900", nicht: ["eigenesKonto"] },
  geldverkehr: { label: "Kontoführung und Gebühren", SKR03: "4970", SKR04: "6855", nicht: ["direkt", "eigenesKonto"] },
  kfzBetrieb: { label: "Kfz: Laden, Tanken, Wartung", SKR03: "4530", SKR04: "6530", nicht: [] },
  kfzVersicherung: { label: "Kfz: Versicherung", SKR03: "4520", SKR04: "6520", nicht: [] },
  kfzSteuer: { label: "Kfz: Steuer", SKR03: "4510", SKR04: "7685", nicht: ["eigenesKonto"] },
  kfzReparatur: { label: "Kfz: Reparaturen", SKR03: "4540", SKR04: "6540", nicht: [] },
  kfzLeasing: { label: "Kfz: Leasing", SKR03: "4570", SKR04: "6560", nicht: [] },
  // DATEV „Sonstige Fahrzeugkosten“: was nicht Laden/Tanken, Versicherung, Steuer, Reparatur oder Leasing ist (#312)
  kfzSonstige: { label: "Kfz: sonstige Kosten", SKR03: "4580", SKR04: "6570", nicht: [] },
  versicherung: { label: "Versicherungen", SKR03: "4360", SKR04: "6400", nicht: [] },
  beitraege: { label: "Beiträge", SKR03: "4380", SKR04: "6420", nicht: [] },
  // Personalaufwand (soziale Abgaben, § 275 Abs. 2 Nr. 6b HGB), DATEV „Beiträge zur Berufsgenossenschaft“ (#312)
  berufsgenossenschaft: { label: "Beiträge zur Berufsgenossenschaft", SKR03: "4138", SKR04: "6120", nicht: [] },
  // DATEV „Versorgungskassen“: betriebliche Altersversorgung der Arbeitnehmer (§ 4c EStG). Die eigene Vorsorge des
  // Inhabers ist keine Betriebsausgabe (§ 12 Nr. 1 EStG), sie ist eine Entnahme (#312)
  versorgungskassen: { label: "Versorgungskassen (Altersversorgung der Arbeitnehmer)", SKR03: "4160", SKR04: "6150", nicht: [] },
  sonstiges: { label: "Sonstiger Aufwand", SKR03: "4900", SKR04: "6300", nicht: [] },
  // Kein Aufwand: gebucht wird auf das Anlagekonto der Anlage, abgeschrieben über das Anlagenverzeichnis
  anlage: {
    gegenstand: true,
    label: "Anlagegut (wird abgeschrieben)",
    SKR03: "0490",
    SKR04: "0690",
    nicht: ["aufwand", "direkt", "eigenesKonto", "dauerbeleg"],
  },
  // Kein Aufwand: Bescheid des Zolls über die Einfuhrumsatzsteuer, der ganze Betrag ist Vorsteuer (§ 15 Abs. 1 Satz 1 Nr. 2
  // UStG, Kz 62); DATEV-Kontenrahmen 2026 „Entstandene Einfuhrumsatzsteuer“ (SKR03 1588, SKR04 1433)
  einfuhrumsatzsteuer: { label: "Einfuhrumsatzsteuer (Bescheid des Zolls)", SKR03: "1588", SKR04: "1433", nicht: ["aufwand", "direkt", "eigenesKonto"] },
  // Kein Aufwand: die Privatentnahme (#1975). Sie steht brutto auf dem Entnahmekonto und trägt keine Vorsteuer: Eine
  // Entnahme ist keine Betriebsausgabe (§ 4 Abs. 1 Satz 2, § 12 Nr. 1 EStG), abziehbar ist nur die betriebliche
  // Verwendung (§ 15 Abs. 1 Satz 1 Nr. 1 UStG). Sie entsteht nur als Zeile einer Aufteilung, nicht als Kategorie eines
  // Belegs (BELEGKATEGORIEN), und nur im Einzelunternehmen; GmbH und UG kennen kein Privat.
  privatentnahme: { label: "Privatentnahme", SKR03: "1800", SKR04: "2100", nicht: ["aufwand", "direkt", "eigenesKonto", "dauerbeleg"] },
} as const satisfies Record<string, Kategoriesteckbrief>;

export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;

export const EXPENSE_CATEGORY_KEYS = Object.keys(EXPENSE_CATEGORIES) as [ExpenseCategory, ...ExpenseCategory[]];

/** Die Kategorie der Privatentnahme (#1975); sie steht nur als Zeile einer Aufteilung, nie am ganzen Beleg */
export const PRIVATENTNAHME = "privatentnahme" as const satisfies ExpenseCategory;

/**
 * Kategorien ohne Vorsteuerabzug, unabhängig von Firmendaten und Angabe am Beleg: Geschenke über der Freigrenze
 * (§ 15 Abs. 1a UStG). Beim Buchen wird der Abzugsanteil ihres Steuersatzes 0 (belegbuchung.ts); so gilt er in Buchung,
 * Voranmeldung und EÜR wie jeder gespeicherte Anteil.
 */
export const KEIN_VORSTEUERABZUG: ReadonlySet<ExpenseCategory> = new Set<ExpenseCategory>(["geschenkeNichtAbziehbar"]);

/** Ob eine Kategorie die Privatentnahme ist; die eine Stelle, an der das entschieden wird */
export function istPrivatentnahme(kategorie: string): boolean {
  return kategorie === PRIVATENTNAHME;
}

/**
 * Kategorien, die ein Beleg tragen darf: Belegkategorie, Aufteilungszeile, KI-Auslesung, Vorgabe des Lieferanten,
 * Vorbelegung des Privatanteils. Die Privatentnahme fehlt: Sie ist keine Kategorie für Vorgaben, sondern eine Position,
 * die der Belegeditor nur im Einzelunternehmen eigens anbietet (`entnahme` im Detail des Belegs) oder die beim Abspalten
 * eines Privatanteils entsteht (#1975).
 *
 * Der Steckbrief kennt dafür keine Eigenschaft; die eine Ausnahme steht deshalb hier an dieser Stelle statt in jeder
 * Auswahl einzeln.
 */
export const BELEGKATEGORIEN = EXPENSE_CATEGORY_KEYS.filter((k) => k !== PRIVATENTNAHME) as [ExpenseCategory, ...ExpenseCategory[]];

/** Bei vertretbaren Sachen und sonstigen Leistungen gilt die Mindestnutzung nicht (UStAE 15.2c Abs. 2 Nr. 1). */
export function istGegenstand(kategorie: string | null): boolean {
  return kategorie !== null && Object.hasOwn(EXPENSE_CATEGORIES, kategorie) && "gegenstand" in EXPENSE_CATEGORIES[kategorie as ExpenseCategory];
}

/** Ob die Kategorie die Eigenschaft hat (KategorieEigenschaft); eine unbekannte Kategorie hat keine */
export function hatEigenschaft(kategorie: string, eigenschaft: KategorieEigenschaft): boolean {
  if (!Object.hasOwn(EXPENSE_CATEGORIES, kategorie)) return false;
  return !(EXPENSE_CATEGORIES[kategorie as ExpenseCategory].nicht as readonly string[]).includes(eigenschaft);
}

/** Die Kategorien mit der Eigenschaft, in der Reihenfolge der Tabelle */
export function kategorienMit(eigenschaft: KategorieEigenschaft): ExpenseCategory[] {
  return EXPENSE_CATEGORY_KEYS.filter((kategorie) => hatEigenschaft(kategorie, eigenschaft));
}

/** Kategorie, die eine Betriebsausgabe ist; abgeleitet aus dem Steckbrief, damit ein Record je Aufwand vollständig sein muss */
export type Aufwandskategorie = {
  [K in ExpenseCategory]: "aufwand" extends (typeof EXPENSE_CATEGORIES)[K]["nicht"][number] ? never : K;
}[ExpenseCategory];

/**
 * Anzeige einer Ausgabekategorie mit der Nummer ihres Kontos im Kontenrahmen der Firma („Telefon (6805)“, #1438), nur für die
 * Oberfläche: Buchungstexte, Exporte und gespeicherte Werte bleiben bei der Bezeichnung. Unbekannte Werte (etwa aus einem Import)
 * erscheinen unverändert, das Anlagegut ohne Nummer.
 */
export function kategorieMitKonto(kontenrahmen: Kontenrahmen, kategorie: string): string {
  if (!Object.hasOwn(EXPENSE_CATEGORIES, kategorie)) return kategorie;
  const eintrag = EXPENSE_CATEGORIES[kategorie as ExpenseCategory];
  // Beim Anlagegut steht das Konto erst mit der Art der Anlage fest (Pkw: SKR03 0320, SKR04 0520), nicht mit der Kategorie
  if (kategorie === "anlage") return eintrag.label;
  // Name zuerst, die Nummer in Klammern dahinter: „Telefon (4920)“
  return `${eintrag.label} (${eintrag[kontenrahmen]})`;
}

export { ACCOUNT_NAMES } from "./kontennamen.ts";
