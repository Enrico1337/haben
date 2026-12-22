import { ACCOUNTS, isLegacyLineOnNewInputTaxAccount, roundHalfAwayFromZero, type AufstellungBelegQuelle, type Kontenrahmen } from "@haben/core";
import type { Beleg, Betraege } from "./arbeitszimmer-belege.ts";

/*
 * Beträge, Anzeigespalten, Bezeichnungen und Belegquellen der Arbeitszimmer-Jahresaufstellung (#3538). Reine Rechnung ohne
 * Datenbank; die Zeilen selbst stellen arbeitszimmer-aufstellung-kostenzeilen.ts und arbeitszimmer-aufstellung.ts zusammen.
 */

/**
 * Der Steuersatz einer Aufwandszeile, wie er in ihrem Steuerschlüssel steht (`inputTaxCode`, posting.ts). Ohne Eintrag
 * bleibt der Satz offen: `keineVSt` trägt den Aufwand ohne Vorsteuerabzug, `VStAndere` einen eigenen Satz.
 */
const STEUERSCHLUESSEL: Readonly<Record<string, number>> = { VSt19: 1900, VSt7: 700, VSt16: 1600, VSt5: 500 };
const satzAusSchluessel = (schluessel: string | null): number | null => (schluessel === null ? null : (STEUERSCHLUESSEL[schluessel] ?? null));

/** Die Konten der abziehbaren Vorsteuer im Rahmen der Buchung (Blocker 3, Tabelle 3.1; kontenplan.ts) */
function vorsteuerKonten(kontenrahmen: Kontenrahmen): Set<string> {
  const a = ACCOUNTS[kontenrahmen];
  return new Set<string>([...Object.values(a.vorsteuer), a.vorsteuerNochNichtAbziehbar, a.vorsteuerRc, ...Object.values(a.vorsteuerIge)]);
}

/**
 * Eine Vorsteuerzeile derselben Buchung: Konto der abziehbaren Vorsteuer, aber nicht die Bestandsregel der EÜR
 * (`isLegacyLineOnNewInputTaxAccount` aus @haben/core: die 2020-Konten 16 %, 5 % und der eigene Satz zählen nur mit
 * passendem Schlüssel). Dieselbe Regel wie die EÜR, nicht eine zweite Fassung daneben.
 */
export function istVorsteuerzeile(kontenrahmen: Kontenrahmen, zeile: { account: string; taxCode: string | null }): boolean {
  return vorsteuerKonten(kontenrahmen).has(zeile.account) && !isLegacyLineOnNewInputTaxAccount(kontenrahmen, zeile);
}

/** Kein Betrag aus einer Position: die nicht abziehbare Vorsteuer neben dem Netto (§ 15 Abs. 4 UStG) */
const OHNE: Betraege = { netto: 0, steuer: 0, privat: 0 };

/** Der Betrag einer Zeile: `offen` heißt, zwei Gruppen tragen denselben Betrag (#3000); `ohnePosition`, keine Gruppe bildet ihn mit Netto und Steuer */
export interface Zuordnung {
  betraege: Betraege;
  beschreibung: string;
  offen: boolean;
  ohnePosition: boolean;
}

/**
 * Die Beträge einer Buchungszeile. Das Journal bildet je Konto, Steuerschlüssel und Kostenstelle eine Aufwandszeile
 * (`sammleAufwandszeilen`, document-split.ts), der Beleg hält dieselben Gruppen aus seinen Positionen (bei einer
 * Abrechnung aus ihrem Saldo, arbeitszimmer-belege.ts): Netto, Steuer und die Entnahme dieser Gruppe gehören zu dieser
 * Zeile, nicht die Summe des Steuersatzes — sonst trüge jede Zeile zweier Kostenstellen den ganzen Privatanteil. Den Satz
 * nennt der Steuerschlüssel (VSt19, VSt7 …); ohne ihn bucht das Journal je Satz `Netto + Steuer` (`keineVSt`, etwa ohne
 * Vorsteuerabzug), und die Zeile gehört zu der Gruppe mit ihrem Betrag. Hat eine Buchung nur eine Zeile auf dem Konto,
 * trägt diese den ganzen Beleg — aber nur, wenn ihr Betrag zu ihm passt: mit Satz im Schlüssel sein Netto, unter
 * `keineVSt` Netto und Steuer zusammen. Sonst trägt sie keinen Betrag aus dem Beleg.
 *
 * Ohne Satz im Schlüssel entscheidet der Betrag, und er entscheidet nur, wenn er es belegt: genau eine Gruppe trifft ihn
 * genau, oder genau eine liegt im Cent-Spielraum. Zwei Gruppen mit demselben Betrag (etwa 19 % und 0 % nebeneinander unter
 * `keineVSt`) lassen sich aus dem Journal nicht auseinanderhalten; dann trägt die Zeile keinen dieser Beträge und das Blatt
 * sagt es, statt dass sie still die erste Gruppe übernimmt (#3000).
 */
export function betraegeDerZeile(
  beleg: Beleg,
  zeile: { taxCode: string | null; kost1: string | null; kost2: string | null; betrieblich: number },
  allein: boolean,
): Zuordnung {
  const satz = satzAusSchluessel(zeile.taxCode);
  const betrag = Math.abs(zeile.betrieblich);
  if (allein) {
    // Ein Cent Spiel wie unten, weil die Steuer je Satz gerundet wird
    const erwartet = zeile.taxCode === "keineVSt" ? beleg.ganz.netto + beleg.ganz.steuer : beleg.ganz.netto;
    const satzPasst = satz === null || beleg.gruppen.some((g) => g.satz === satz);
    if (satzPasst && Math.abs(Math.abs(erwartet) - betrag) <= 1)
      return { betraege: beleg.ganz, beschreibung: beleg.ganz.beschreibung, offen: false, ohnePosition: false };
    return { betraege: OHNE, beschreibung: "", offen: false, ohnePosition: true };
  }
  const eigene = beleg.gruppen.filter((g) => g.kost1 === zeile.kost1 && g.kost2 === zeile.kost2);
  if (satz !== null) {
    // Der Satz im Schlüssel benennt die Gruppe; nennt er zwei, ist auch das kein Beleg für eine davon
    const treffer = eigene.filter((g) => g.satz === satz);
    if (treffer.length === 1) return { betraege: treffer[0]!, beschreibung: treffer[0]!.beschreibung, offen: false, ohnePosition: false };
    return { betraege: OHNE, beschreibung: "", offen: treffer.length > 1, ohnePosition: treffer.length === 0 };
  }
  // Ein Cent Spiel, weil die Steuer je Satz gerundet wird
  const kandidaten = eigene.filter((g) => Math.abs(Math.abs(g.netto + g.steuer) - betrag) <= 1);
  // Gibt es einen genauen Treffer, entscheidet er: Die Zeile trägt den Betrag dieser Gruppe centgenau, eine zweite liegt
  // nur im Spielraum daneben. Bleiben zwei genaue oder zwei ungenaue Treffer, entscheidet nichts mehr.
  const genau = kandidaten.filter((g) => Math.abs(g.netto + g.steuer) === betrag);
  const eindeutig = genau.length === 1 ? genau[0] : kandidaten.length === 1 ? kandidaten[0] : undefined;
  if (eindeutig) return { betraege: eindeutig, beschreibung: eindeutig.beschreibung, offen: false, ohnePosition: false };
  const beschreibung = kandidaten.length > 1 ? kandidaten[0]!.beschreibung : "";
  return { betraege: OHNE, beschreibung, offen: kandidaten.length > 1, ohnePosition: kandidaten.length === 0 };
}

/** Die Anzeigespalten Betr. netto, USt betr., Betr. brutto und Privat brutto einer Zeile */
export interface Anzeige {
  netto: number;
  steuer: number;
  brutto: number;
  privat: number;
}

/** Kumulativer Anteil eines Ereignisses an einem vollen Betrag einer Belegzeile (Blocker 2.3) */
function anteilig(feld: number, linie: number, bisher: number, danach: number): number {
  if (linie === 0) return 0;
  return roundHalfAwayFromZero((feld * danach) / linie) - roundHalfAwayFromZero((feld * bisher) / linie);
}

/**
 * Die Spalten einer Teilzahlungszeile aus dem vollen Betrag der Belegzeile und dem kumulierten Anteil (Blocker 2.3).
 * `ohnePosition` steht in den Spalten mit 0,00 € — ihr Betrag ist kein Bruttobetrag einer Position, sondern die zusätzlich
 * gebuchte nicht abziehbare Vorsteuer (§ 15 Abs. 4 UStG), die sonst doppelt in Betr. brutto/Gesamt zählte; er steht in
 * E6003101 und wird im Hinweis genannt. `offen` trägt ihren gebuchten Anteil unter Betr. brutto, weil er ein Bruttobetrag
 * einer nicht zuordenbaren Position ist.
 */
export function anzeigeFuerTeil(zuordnung: Zuordnung | null, linie: number, bisher: number, danach: number, anteilBetrieblich: number): Anzeige {
  if (!zuordnung) return { netto: anteilBetrieblich, steuer: 0, brutto: anteilBetrieblich, privat: 0 };
  if (zuordnung.ohnePosition) return { netto: 0, steuer: 0, brutto: 0, privat: 0 };
  if (zuordnung.offen) return { netto: 0, steuer: 0, brutto: anteilBetrieblich, privat: 0 };
  const vorzeichen = Math.sign(linie) || 1;
  const netto = anteilig(vorzeichen * Math.abs(zuordnung.betraege.netto), linie, bisher, danach);
  const steuer = anteilig(vorzeichen * Math.abs(zuordnung.betraege.steuer), linie, bisher, danach);
  const privat = anteilig(vorzeichen * Math.abs(zuordnung.betraege.privat), linie, bisher, danach);
  return { netto, steuer, brutto: netto + steuer, privat };
}

/** Die Spalten einer voll gebuchten Zeile: dieselben Regeln wie bei der Teilzahlung, ohne Aufteilung */
export function anzeigeVoll(zuordnung: Zuordnung | null, betrieblich: number): Anzeige {
  if (!zuordnung) return { netto: betrieblich, steuer: 0, brutto: betrieblich, privat: 0 };
  if (zuordnung.ohnePosition) return { netto: 0, steuer: 0, brutto: 0, privat: 0 };
  if (zuordnung.offen) return { netto: 0, steuer: 0, brutto: betrieblich, privat: 0 };
  const vorzeichen = Math.sign(betrieblich) || 1;
  const netto = vorzeichen * Math.abs(zuordnung.betraege.netto);
  const steuer = vorzeichen * Math.abs(zuordnung.betraege.steuer);
  const privat = vorzeichen * Math.abs(zuordnung.betraege.privat);
  return { netto, steuer, brutto: netto + steuer, privat };
}

/** Bezeichnung einer Zeile: Gruppenbeschreibung → Dauerbeleg-Name → Lieferant → fester Ersatztext (#3519) */
export function bezeichnungAus(zuordnung: Zuordnung | null, beleg: Beleg | undefined): string {
  const text = zuordnung?.beschreibung ?? "";
  if (text.trim() !== "") return text;
  if ((beleg?.dauerbelegName ?? "").trim() !== "") return beleg!.dauerbelegName!;
  if ((beleg?.supplierName ?? "").trim() !== "") return beleg!.supplierName;
  return "Aufwendungen für das häusliche Arbeitszimmer";
}

/** Die Belegquelle eines Dokuments aus den geladenen Metadaten; ohne Beleg bleiben die Angaben leer */
export function quelleFuerDokument(dokumentId: string, beleg: Beleg | undefined): AufstellungBelegQuelle {
  return {
    id: dokumentId,
    // #3579: Maßgeblich ist die Quelldatei (`documents.sha256`), nicht die Dauerbeleg-Vorlage; alle
    // Rollen und Perioden derselben Datei teilen sich eine Kennung. Ohne Beleg steht die Buchung für sich selbst.
    quelldokument: beleg?.quelldokument ?? dokumentId,
    rechnungsnummer: beleg?.invoiceNumber ?? null,
    dateiname: beleg?.dateiname ?? null,
    belegdatum: beleg?.documentDate ?? null,
    lieferant: beleg?.supplierName ?? null,
    vorlagenname: beleg?.dauerbelegName ?? null,
    beschreibung: beleg?.beschreibung ?? null,
    dokumentId,
  };
}

/** Die Belegquelle einer Buchung ohne Dokument (manuell, Import, Konto ohne Beleg) */
export function quelleOhneDokument(schluessel: string): AufstellungBelegQuelle {
  return {
    id: schluessel,
    quelldokument: schluessel,
    rechnungsnummer: null,
    dateiname: null,
    belegdatum: null,
    lieferant: null,
    vorlagenname: null,
    beschreibung: null,
    dokumentId: null,
  };
}
