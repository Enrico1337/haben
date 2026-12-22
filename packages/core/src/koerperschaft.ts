import { ERTRAGSTEUER_KONTEN as KONTEN, BEWIRTUNG_NICHT_ABZIEHBAR } from "./ertragsteuer-konten.ts";
import { iabGewinnkorrektur, type IabGewinnbetraege } from "./iab.ts";
import type { BasisPoints, Cents, Prozent } from "./money.ts";
import { EXPENSE_CATEGORIES, type Kontenrahmen } from "./posting.ts";
import { nichtAbziehbareNebenleistungen } from "./steuerzahlung.ts";
import { gewerbesteuer, type GewstHinzurechnung, hinzurechnungAusSalden } from "./gewerbesteuer.ts";
import { abrunden, anteil, VERLUST_SOCKEL, verlustabzug } from "./steuer-rechnen.ts";

/*
 * Körperschaftsteuer, Solidaritätszuschlag und Gewerbesteuer einer GmbH oder UG aus dem Jahresergebnis, als Grundlage
 * für die Steuerrückstellungen im Jahresabschluss und die Erklärungen. Die Konten stammen aus dem DATEV-Kontenrahmen
 * 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175).
 *
 * Gerechnet wird, was eine kleine GmbH typischerweise hat: nicht abziehbare Aufwendungen (Steuern vom Einkommen und
 * Ertrag, Gewerbesteuer, nicht abziehbare Bewirtung und Geschenke), Verlustvortrag mit Mindestbesteuerung, die
 * Hinzurechnung nach § 8 Nr. 1 GewStG. Nicht berücksichtigt: steuerfreie Erträge (§ 8b KStG), Spendenabzug (§ 9 KStG),
 * verdeckte Gewinnausschüttungen und Einlagen, Kürzungen nach § 9 GewStG, Verlustrücktrag (§ 10d Abs. 1 EStG).
 */

/** § 23 Abs. 1 KStG */
export const KST_SATZ: BasisPoints = 1500;
/** § 4 SolZG */
export const SOLI_SATZ: BasisPoints = 550;

/** Über dem Sockel abziehbarer Anteil in Basispunkten: KSt 70 % für 2024 bis 2027 (Wachstumschancengesetz), sonst 60 % */
const verlustQuoteKst = (year: number): BasisPoints => (year >= 2024 && year <= 2027 ? 7000 : 6000);

/** Konten für die Rückstellung und den Aufwand der Steuern */
export function steuerKonten(kontenrahmen: Kontenrahmen) {
  const k = KONTEN[kontenrahmen];
  return { kst: k.kst[0], soli: k.soli[0], gewst: k.gewst[0], rueckstellungKst: k.rueckstellungKst, rueckstellungGewst: k.rueckstellungGewst };
}

export interface KapgSteuerAngaben {
  /** Hebesatz der Gemeinde in Prozent, z. B. 400 */
  hebesatz: Prozent;
  /** Verbleibender Verlustvortrag zum 31.12. des Vorjahres laut Bescheid */
  verlustvortragKst: Cents;
  /** Vortragsfähiger Gewerbeverlust zum 31.12. des Vorjahres laut Bescheid */
  verlustvortragGewst: Cents;
  /** Im Verlustjahr: Rücktrag in die zwei Vorjahre (höchstens 1 Mio. €, § 10d Abs. 1 EStG); 0 = Verzicht */
  verlustruecktrag?: Cents;
}

export interface KapgSteuerZeile {
  text: string;
  betrag: Cents;
}

/** Zeile der Anlage GK, in die eine Hinzurechnung gehört (Zeilen 81 bis 84 und 90) */
export type HinzurechnungGk = "kst" | "soli" | "kapest" | "gewst" | "sonstige";

export interface KapgSteuern {
  jahresergebnis: Cents;
  /** Nicht abziehbare Aufwendungen, die das Einkommen erhöhen (Erstattungen negativ) */
  hinzurechnungen: (KapgSteuerZeile & { gk: HinzurechnungGk })[];
  /** Einkommen vor Verlustabzug; zugleich Gewinn aus Gewerbebetrieb (§ 7 GewStG) */
  einkommen: Cents;
  verlustabzugKst: Cents;
  /** Zu versteuerndes Einkommen, volle Euro */
  zvE: Cents;
  kst: Cents;
  soli: Cents;
  verlustvortragKst: Cents;
  /** Hinzurechnung je Gruppe: Aufwand in voller Höhe (brutto) und der Anteil daraus (betrag) */
  gewstHinzurechnungen: GewstHinzurechnung[];
  /** Hinzurechnung nach § 8 Nr. 1 GewStG: ein Viertel der Summe über dem Freibetrag */
  hinzurechnungGewst: Cents;
  verlustabzugGewst: Cents;
  /** Gewerbeertrag, auf volle 100 € abgerundet (§ 11 Abs. 1 Satz 3 GewStG); kein Freibetrag bei Kapitalgesellschaften */
  gewerbeertrag: Cents;
  messbetrag: Cents;
  gewst: Cents;
  verlustvortragGewst: Cents;
  /** Schon als Aufwand gebucht (Vorauszahlungen, frühere Rückstellung), Soll positiv */
  gebucht: { kst: Cents; soli: Cents; gewst: Cents };
  /** Noch zu buchende Rückstellung, Körperschaftsteuer mit Soli (negativ: Erstattung) */
  rueckstellung: { kst: Cents; gewst: Cents };
}

/**
 * Steuern des Jahres aus den GuV-Salden (Soll − Haben, nur das Jahr) und dem Jahresergebnis. Die schon gebuchten
 * Steuern werden wieder hinzugerechnet; deshalb ändert eine gebuchte Rückstellung das Ergebnis nicht.
 *
 * `konto` ist bei einem eigenen Sachkonto (#270) die gebuchte Nummer, `account` das Konto der Elternkategorie. Die
 * Hinzurechnung zählt nach der gebuchten Nummer, wenn sie im Kontenrahmen zu einer Gruppe gehört, denn so liest die
 * Steuerberatung sie im DATEV-Export; sonst nach der Elternkategorie (#1348).
 */
export function kapgSteuern(
  kontenrahmen: Kontenrahmen,
  year: number,
  salden: readonly { account: string; saldo: Cents; konto?: string }[],
  jahresergebnis: Cents,
  angaben: KapgSteuerAngaben,
  iab: IabGewinnbetraege = {},
  steuerlicheAnlagenkorrektur: Cents = 0,
): KapgSteuern {
  const saldo = new Map<string, Cents>();
  for (const s of salden) saldo.set(s.account, (saldo.get(s.account) ?? 0) + s.saldo);
  const summe = (konten: readonly string[]) => konten.reduce((sum, k) => sum + (saldo.get(k) ?? 0), 0);
  const k = KONTEN[kontenrahmen];

  const bewirtung = Math.max(0, saldo.get(EXPENSE_CATEGORIES.bewirtung[kontenrahmen]) ?? 0);
  const hinzurechnungen: (KapgSteuerZeile & { gk: HinzurechnungGk })[] = [
    { gk: "kst" as const, text: "Körperschaftsteuer (§ 10 Nr. 2 KStG)", betrag: summe([...k.kst, ...k.kstVorjahre]) },
    { gk: "soli" as const, text: "Solidaritätszuschlag (§ 10 Nr. 2 KStG)", betrag: summe([...k.soli, ...k.soliWeitere]) },
    { gk: "kapest" as const, text: "Kapitalertragsteuer (§ 10 Nr. 2 KStG)", betrag: summe(k.kapest) },
    { gk: "gewst" as const, text: "Gewerbesteuer (§ 4 Abs. 5b EStG)", betrag: summe([...k.gewst, ...k.gewstVorjahre]) },
    { gk: "sonstige" as const, text: "Nicht abziehbare Geschenke, Bewirtung und Betriebsausgaben (§ 4 Abs. 5 EStG)", betrag: summe(k.nichtAbziehbar) },
    // Zinsen und Zuschläge zu Körperschaft- und Gewerbesteuer (steuerzahlung.ts); die Konten trennen die Steuerart nicht
    {
      gk: "sonstige" as const,
      text: "Nicht abziehbare Nebenleistungen zu Steuern (§ 10 Nr. 2 KStG, § 4 Abs. 5b EStG)",
      betrag: summe(nichtAbziehbareNebenleistungen(kontenrahmen)),
    },
    {
      gk: "sonstige" as const,
      text: "30 % der Bewirtungskosten (§ 4 Abs. 5 Nr. 2 EStG)",
      betrag: Math.round((bewirtung * BEWIRTUNG_NICHT_ABZIEHBAR) / 10_000),
    },
  ].filter((z) => z.betrag !== 0);
  const einkommen = jahresergebnis + steuerlicheAnlagenkorrektur + iabGewinnkorrektur(iab) + hinzurechnungen.reduce((sum, z) => sum + z.betrag, 0);

  const verlustabzugKst = verlustabzug(einkommen, angaben.verlustvortragKst, verlustQuoteKst(year));
  // Den Rücktrag gibt es bei der Gewerbesteuer nicht (§ 10a GewStG)
  const ruecktrag = Math.min(angaben.verlustruecktrag ?? 0, Math.max(0, -einkommen), VERLUST_SOCKEL);
  const zvE = abrunden(einkommen - verlustabzugKst, 100);
  const kst = anteil(zvE, KST_SATZ);
  const soli = anteil(kst, SOLI_SATZ);

  // Kapitalgesellschaften haben keinen Freibetrag (§ 11 Abs. 1 Satz 3 GewStG)
  const g = gewerbesteuer(
    einkommen,
    hinzurechnungAusSalden(kontenrahmen, year, salden),
    { hebesatz: angaben.hebesatz, verlustvortrag: angaben.verlustvortragGewst },
    0,
  );

  const gebucht = { kst: summe(k.kst), soli: summe(k.soli), gewst: summe(k.gewst) };
  return {
    jahresergebnis,
    hinzurechnungen,
    einkommen,
    verlustabzugKst,
    zvE,
    kst,
    soli,
    verlustvortragKst: angaben.verlustvortragKst - verlustabzugKst + Math.max(0, -einkommen) - ruecktrag,
    gewstHinzurechnungen: g.hinzurechnungen,
    hinzurechnungGewst: g.hinzurechnung,
    verlustabzugGewst: g.verlustabzug,
    gewerbeertrag: g.gewerbeertrag,
    messbetrag: g.messbetrag,
    gewst: g.gewst,
    verlustvortragGewst: g.verlustvortrag,
    gebucht,
    rueckstellung: { kst: kst + soli - gebucht.kst - gebucht.soli, gewst: g.gewst - gebucht.gewst },
  };
}

/** Konten, deren Saldo die Steuerberechnung liest */
export const KAPG_STEUER_KONTEN = KONTEN;
