import {
  abziehbarerAnteil,
  anteileDesSatzes,
  firmaDesBetriebs,
  vorgabenJePosition,
  wirksameAnteile,
  ELEKTRO_NUR_EINZELUNTERNEHMEN,
  einfuhrumsatzsteuerIssues,
  einzigeKontierung,
  customRateProblem,
  elektroAvailable,
  formatEuro,
  isCustomRate,
  VOLLER_ABZUG,
  assetIssues,
  maxDegressiveRate,
  privatZulaessig,
  satzIssues,
  taxOf,
  teilleistungenProblem,
  usesUsefulLife,
  positionenOhneVorsteuerabzug,
  saetzeOhneVorsteuerabzug,
  vorsteuerabzugProblem,
  type AssetKind,
  type AssetMethod,
  type BasisPoints,
  type Cents,
  type Rechtsform,
} from "@haben/core";
import type { Tx } from "../../db/index.ts";
import { periodReported } from "../buchhaltung/index.ts";
import { documentOwnAccountProblems } from "../eigene-konten/index.ts";
import type { Company } from "../stammdaten/index.ts";
import { today } from "../../today.ts";
import { belegOhneSphaere } from "./beleg-sphaeren.ts";
import { belegBuchungstag, leistungNochNichtAusgefuehrt, totalsOf } from "./belegbuchung.ts";
import { betriebeVorsteuerHinweise, type BetriebeJePosition } from "./beleg-betriebe.ts";
import { igErwerbFirmaIssues, igErwerbIssues } from "./beleg-erwerb.ts";
import { taxRateDate } from "./average-rate-confirmation.ts";
import { kursHinweis } from "./kurs.ts";
import type { DocumentInput } from "./beleg-schema.ts";
import { DocumentError } from "./document-error.ts";
import type { Document, DocumentAmount } from "./documents.ts";

/** Beleg mit dem abgeleiteten Zustand `inVorlage` (#3298), für die Buchungsprüfung */
type DocumentMitZustand = Document & { inVorlage?: boolean };
import { belegKategorie, einzigePosition, ganzPrivat, istEntnahme, privatteil, type Belegposition } from "./positionen.ts";
import { ABRECHNUNG_VERSCHIEDENE_ANTEILE, abrechnungPrivatteil } from "./abrechnung-privatanteil.ts";
import { splitBookingIssues, splitLines } from "./splits.ts";
import { VORLAGE_BUCHEN_TEXT, vorlagegrundlageInTx } from "./vorlagegrundlage.ts";

/*
 * Was vor dem Buchen eines Belegs fehlt (aus documents.ts). Geprüft wird über die Positionen (#1975): Eine betriebliche
 * Kontierung neben Entnahmen wie ein Beleg mit einer Kategorie, mehrere wie eine Aufteilung.
 */

/**
 * Warum „erstattet bereits Bezahltes“ an diesem Beleg nicht geht; null = in Ordnung. Die Angabe sagt, was die Gutschrift
 * mindert, und wird ausdrücklich gesetzt, nie aus dem Zahlungsstand abgeleitet: Der kann sich nach dem Belegdatum noch
 * ändern, und die Voranmeldung des Belegmonats ist dann womöglich schon abgegeben (#786).
 */
export function erstattetBezahltesProblem(
  summen: { gross: Cents },
  reverseCharge: string | null,
  payment: "bank" | "privat" | "kasse",
  category?: string | null,
): string | null {
  if (summen.gross >= 0) return "„Erstattet bereits Bezahltes“ gibt es nur an einer Gutschrift, also an einem negativen Beleg";
  if (reverseCharge) return "„Erstattet bereits Bezahltes“ gibt es nicht bei § 13b oder innergemeinschaftlichem Erwerb";
  if (category === "einfuhrumsatzsteuer") return "„Erstattet bereits Bezahltes“ gibt es nicht beim Bescheid des Zolls";
  // Ausgleichen geht nur über die Bank (Erstattung, Verrechnung, Ausbuchung); privat oder bar bezahlt käme die
  // Vorsteuerminderung nie vom Zwischenkonto herunter
  if (payment !== "bank") return "„Erstattet bereits Bezahltes“ gibt es nur an Belegen, die über die Bank bezahlt sind";
  return null;
}

export { taxRateDate };

/** Was vor dem Buchen fehlt, als Satz; `feld` nennt das Feld am Beleg, an dem es liegt, benannt wie in `documentInputSchema` */
export interface BookingIssue {
  text: string;
  feld?: keyof DocumentInput;
}

type PruefFirma = Pick<Company, "rechtsform" | "kleinunternehmer" | "ohneVorsteuerabzug"> & {
  tageskurs?: boolean;
  betriebe?: BetriebeJePosition;
  ohneSphaere?: string | null;
};

/** Was vor dem Buchen fehlt; leere Liste = bereit. Geprüft werden die Positionen (#1975). */
export function bookingIssues(
  doc: DocumentMitZustand,
  amounts: DocumentAmount[],
  todayDate: string,
  positionen: readonly Belegposition[],
  company?: PruefFirma,
): string[] {
  // Mit der Firma wie die Belegseite: Ein Kleinunternehmer braucht für 7,8 % keine Bestätigung § 24 (#696)
  const issues = company ? pageBookingIssues(doc, amounts, todayDate, positionen, company) : bookingIssueList(doc, amounts, todayDate, positionen);
  return issues.map((issue) => issue.text);
}

/**
 * Passt die Kontierung? Ohne Positionen oder mit einer ohne Kategorie fehlt sie. Eine betriebliche Kontierung neben
 * Entnahmen oder nur Entnahmen (ganzPrivat) brauchen nur Positionen, die je Satz die Beträge ergeben; mehrere prüft
 * splitBookingIssues wie eine Aufteilung.
 */
function kontierungIssues(doc: Document, amounts: DocumentAmount[], positionen: readonly Belegposition[], rechtsform?: Rechtsform): string[] {
  if (positionen.length === 0 || positionen.some((p) => p.category === null)) return ["Kategorie fehlt"];
  if (doc.abrechnung) return abrechnungKontierung(amounts, positionen, rechtsform);
  const eine = einzigeKontierung(positionen, (p) => JSON.stringify([p.category, p.ownAccountId, p.kost1Id ?? null, p.kost2Id ?? null]));
  if (!eine && !ganzPrivat(positionen)) return splitBookingIssues(doc, amounts, positionen, rechtsform);
  const issues: string[] = [];
  // Eine Entnahme gibt es nur im Einzelunternehmen; in GmbH und UG ist privat Genutztes Arbeitslohn oder verdeckte
  // Gewinnausschüttung (privatZulaessig, wie in der Buchung)
  if (rechtsform && !privatZulaessig(rechtsform) && positionen.some(istEntnahme)) issues.push("Einen Privatanteil gibt es nur im Einzelunternehmen");
  return [...issues, ...satzIssues(splitLines(positionen), amounts)];
}

/**
 * Bei einer Abrechnung über einen Zeitraum bucht die Differenz auf eine Kontierung (Kategorie, eigenes Konto und
 * Kostenstellen); die Positionen sind die Aufstellung der Kosten und werden nicht gebucht (#3005). Ein Privatanteil an
 * einer Kostenposition ist entschieden: Er gilt für die Differenz dieser Position, gebucht wird weiter die Differenz,
 * und die Vorsteuer trägt nur der betriebliche Teil (belegbuchung.ts). Mehrere Kontierungen und verschiedene
 * Privatanteile in einem Beleg sind es nicht: Der Beleg hält dann an, statt still etwas anderes zu buchen, als die
 * Aufstellung zeigt.
 */
function abrechnungKontierung(
  amounts: readonly { taxRate: BasisPoints; net: Cents; tax: Cents }[],
  positionen: readonly Belegposition[],
  rechtsform?: Rechtsform,
): string[] {
  // Ein Privatanteil ist im Einzelunternehmen eine Entnahme; in GmbH und UG wäre er Arbeitslohn oder verdeckte
  // Gewinnausschüttung (privatZulaessig, wie in der Buchung)
  if (rechtsform && !privatZulaessig(rechtsform) && positionen.some(istEntnahme)) return ["Einen Privatanteil gibt es nur im Einzelunternehmen"];
  const eine = einzigeKontierung(positionen, (p) => JSON.stringify([p.category, p.ownAccountId, p.kost1Id ?? null, p.kost2Id ?? null]));
  // Eine rein private Abrechnung hat keine betriebliche Kontierung; sie bucht wie ganzPrivat einen Beleg und nicht wie eine Aufteilung
  if (!eine && !ganzPrivat(positionen))
    return [
      "Bei einer Abrechnung bucht die Differenz auf eine Kontierung (Kategorie, eigenes Konto, Kostenstelle); die Positionen tragen mehrere. Lege für jede Kontierung einen Beleg an",
    ];
  if (abrechnungPrivatteil(amounts, positionen).verschieden) return [ABRECHNUNG_VERSCHIEDENE_ANTEILE];
  // Die Positionen tragen die Kosten, die Beträge die Differenz: satzIssues vergliche beides und meldete jeden Beleg als Fehler
  return [];
}

/**
 * Die Betragsprobe #3212 auf dem Server: Der Betrag des Belegs ist der Saldo laut Abrechnung, mit demselben Vorzeichen.
 * Der Saldo im Merker trägt das Vorzeichen des Rechenwegs (Guthaben negativ) und übersteht das Speichern; die Maske
 * nennt denselben Fehler, und hier hält die Probe das Buchen an, auch wenn ein Entwurf das falsche Vorzeichen trägt.
 */
function abrechnungBetragProblem(doc: Document, amounts: DocumentAmount[]): string | null {
  const { abrechnung } = doc;
  if (!abrechnung || abrechnung.saldo === null) return null;
  const gross = totalsOf(amounts, doc.reverseCharge).gross;
  if (gross === abrechnung.saldo) return null;
  return `Der Betrag ist ${formatEuro(gross)}, der Saldo laut Abrechnung ${formatEuro(abrechnung.saldo)}. Trag den Betrag ein, den der Beleg als Saldo nennt.`;
}

/**
 * Hinweise „Vor dem Buchen“ für die Belegseite: wie bookingIssueList, der Vorsteuerabzug zum eigenen Satz aber nach der Firma
 * wie beim Buchen (abziehbarerAnteil, wirksameVorsteuer: ein Satz mit nicht abziehbaren Geschenken nie). Ein Kleinunternehmer braucht für 7,8 % keine Bestätigung, also zeigt die Seite keine
 */
export function pageBookingIssues(
  doc: DocumentMitZustand,
  amounts: DocumentAmount[],
  todayDate: string,
  positionen: readonly Belegposition[],
  /**
   * `betriebe`: die Betriebe der Positionen (betriebeDerPositionen), bei mehreren Betrieben mit eigenem Abzug (#484);
   * `ohneSphaere`: was an Sphären fehlt (belegOhneSphaere, #3325)
   */
  company: PruefFirma,
): BookingIssue[] {
  const customAmount = amounts.find((a) => isCustomRate(a.taxRate, taxRateDate(doc, todayDate), Boolean(doc.reverseCharge)));
  const betriebe = company.betriebe ?? new Map();
  const vorgaben = vorgabenJePosition(company, betriebe);
  const anteil = anteilNachFirma(firmaDesBetriebs(company, betriebe), doc, amounts, vorgaben, positionenOhneVorsteuerabzug(positionen));
  const ohneAbzug = saetzeOhneVorsteuerabzug(positionen);
  const deductible = customAmount && !ohneAbzug.has(customAmount.taxRate) ? anteil(customAmount.taxRate) > 0 : false;
  return [
    ...bookingIssueList(doc, amounts, todayDate, positionen, company.rechtsform, undefined, deductible, company.tageskurs, anteil),
    ...betriebeVorsteuerHinweise(doc, amounts, vorgaben && wirksameAnteile(vorgaben, ohneAbzug), leistungNochNichtAusgefuehrt(doc, positionen)),
    ...(company.ohneSphaere ? [{ text: company.ohneSphaere }] : []),
  ];
}

/**
 * Anteil je Satz nach Firma und Angabe am Beleg, wie wirksameVorsteuer ihn ohne nicht abziehbare Geschenke setzt; bei
 * mehreren Betrieben (`vorgaben`) der größte Abzug der Positionen des Satzes, die selbst Vorsteuer tragen: ein Geschenk oder ein
 * Gegenstand unter 10 % Nutzung (`ohneAbzug`) sperrt keine andere Position, die ohnehin nichts verliert (#484)
 */
function anteilNachFirma(
  company: Pick<Company, "kleinunternehmer" | "ohneVorsteuerabzug">,
  doc: Pick<Document, "vorsteuerAnteil">,
  amounts: readonly Pick<DocumentAmount, "taxRate" | "vorsteuerAnteil">[],
  vorgaben: ReadonlyMap<Belegposition, BasisPoints> | null = null,
  ohneAbzug: ReadonlySet<Belegposition> = new Set(),
): (taxRate: BasisPoints) => BasisPoints {
  return (taxRate) => {
    const jeBetrieb = vorgaben ? anteileDesSatzes(new Map([...vorgaben].filter(([p]) => !ohneAbzug.has(p))), taxRate) : [];
    if (jeBetrieb.length > 0) return Math.max(...jeBetrieb);
    return abziehbarerAnteil(company, amounts.find((a) => a.taxRate === taxRate)?.vorsteuerAnteil ?? abziehbarerAnteil(company, doc.vorsteuerAnteil));
  };
}

/**
 * Wie bookingIssues, je Hinweis mit dem Feld, an dem er liegt. `buchungstag`: der Tag, zu dem gebucht und angeschafft
 * wird; beim Buchen steht er fest (Rückfall auf das Belegdatum, wenn sich am Wunschtag nicht buchen lässt), sonst der Wunschtag.
 */
export function bookingIssueList(
  doc: DocumentMitZustand,
  amounts: DocumentAmount[],
  todayDate: string,
  positionen: readonly Belegposition[],
  rechtsform?: Rechtsform,
  buchungstag?: string | null,
  /**
   * Bucht der Beleg Vorsteuer zum eigenen Satz (#696)? Ohne Angabe nach dem Anteil am Beleg; mit Firma (Kleinunternehmer,
   * Vorgabe ohne Abzug) weiß es erst, wer sie kennt
   */
  vorsteuerAbzug?: boolean,
  /** Gestatteter Tageskurs: Auf den Monatskurs des BMF wartet kein Beleg, er braucht seinen eigenen Kurs */
  tageskurs = false,
  /** Abziehbarer Anteil je Satz ohne die Geschenke (anteilNachFirma); ohne Firma nach der Angabe am Beleg, sonst voll */
  anteil: (taxRate: BasisPoints) => BasisPoints = (taxRate) =>
    amounts.find((a) => a.taxRate === taxRate)?.vorsteuerAnteil ?? doc.vorsteuerAnteil ?? VOLLER_ABZUG,
): BookingIssue[] {
  // Vorlagegrundlage (#3298): abgelegt oder in eine Vorlage übernommen, nie buchen; kein Betrag, keine Ausgabe
  if (doc.abgelegtAm || doc.inVorlage) return [{ text: VORLAGE_BUCHEN_TEXT }];
  const issues: BookingIssue[] = [];
  const add = (...texts: string[]) => issues.push(...texts.map((text) => ({ text })));
  const category = belegKategorie(positionen);
  // Die Vorgaben richten sich nach dem Tag der Leistung (§ 27 Abs. 1 UStG); ohne Belegdatum nach heute
  const date = taxRateDate(doc, todayDate);
  const customAmount = amounts.find((a) => isCustomRate(a.taxRate, date, Boolean(doc.reverseCharge)));
  const rateCheck = {
    rates: amounts.map((a) => a.taxRate),
    date,
    averageTaxRateApplies: doc.averageTaxRateApplies,
    vorsteuerAbzug: vorsteuerAbzug ?? (customAmount?.vorsteuerAnteil ?? doc.vorsteuerAnteil) !== 0,
    reverseCharge: doc.reverseCharge,
    currency: doc.currency,
    category,
  };
  const rateProblem = customRateProblem(rateCheck);
  // Am Haken § 24 steht nur die Bitte um Bestätigung: Mit Haken wäre sie weg. Andere Gründe (Einfuhrumsatzsteuer,
  // Fremdwährung, zwei eigene Sätze) bleiben auch mit Haken und stehen ohne Feld
  const onlyConfirmation = customRateProblem({ ...rateCheck, averageTaxRateApplies: true }) === null;
  if (rateProblem) issues.push({ text: rateProblem.replace(/\.$/, ""), ...(onlyConfirmation ? { feld: "averageTaxRateApplies" as const } : {}) });
  if (!doc.supplierName) add("Lieferant fehlt");
  if (!doc.documentDate) add("Belegdatum fehlt");
  // „Bezahlt am“ (#3625): nur bei privat bezahlt, nie vor dem Belegdatum und nicht in der Zukunft; ein Entwurf verstößt nicht dagegen (Schema)
  if (doc.paidAt != null && doc.payment !== "privat") add("„Bezahlt am“ gibt es nur bei „Privat bezahlt (Privateinlage)“");
  else if (doc.paidAt != null && doc.documentDate !== null && doc.paidAt < doc.documentDate)
    issues.push({ text: "„Bezahlt am“ darf nicht vor dem Belegdatum liegen", feld: "paidAt" });
  else if (doc.paidAt != null && doc.paidAt > todayDate) issues.push({ text: "„Bezahlt am“ darf nicht in der Zukunft liegen", feld: "paidAt" });
  add(...kontierungIssues(doc, amounts, positionen, rechtsform));
  // Die Betragsprobe gegen den Saldo gilt auch auf dem Server (#3212): Die Maske nennt denselben Satz, ein Entwurf mit
  // falschem Vorzeichen im Feld ließe sich aber speichern, und die Richtung steht im Merker (`saldo`), nicht im Betrag.
  const betragProblem = abrechnungBetragProblem(doc, amounts);
  if (betragProblem) issues.push({ text: betragProblem, feld: "abrechnung" });
  // Nicht abziehbare Geschenke (#2474): ohne Vorsteuer zu ihrem Satz, nicht mit § 13b oder Erwerb
  const ohneAbzug = vorsteuerabzugProblem(positionen, doc.reverseCharge, anteil);
  if (ohneAbzug) add(ohneAbzug);
  const foreign = doc.currency !== "EUR";
  const kurs = foreign ? kursHinweis(doc, todayDate, tageskurs) : null;
  if (kurs) issues.push({ text: kurs, feld: "exchangeRate" });
  if (foreign && amounts.some((a) => a.originalNet === null || a.originalTax === null)) add(`Beträge in ${doc.currency} fehlen`);
  // Bei Fremdwährung zählen die Beträge laut Beleg; ohne Kurs stehen die Euro-Beträge noch auf 0
  const values = foreign ? amounts.map((a) => ({ net: a.originalNet ?? 0, tax: a.originalTax ?? 0 })) : amounts;
  if (values.length === 0 || values.every((a) => a.net === 0 && a.tax === 0)) add("Beträge fehlen");
  // Mit Kurs, aber umgerechnet 0,00 € (winzige Beträge oder ein falscher Kurs): eine Buchung ohne Zeilen ginge nicht
  else if (foreign && doc.exchangeRate && amounts.every((a) => a.net === 0 && a.tax === 0))
    issues.push({ text: "Umgerechnet 0,00 €, bitte den Kurs prüfen", feld: "exchangeRate" });
  // Vor #331 ließ sich die selbst geschuldete Steuer von Hand ändern; solche Entwürfe erst neu speichern
  if (doc.reverseCharge && !foreign && amounts.some((a) => a.tax !== taxOf(a.net, a.taxRate))) {
    add(`${doc.reverseCharge === "ig_erwerb" ? "Erwerbsteuer" : "Steuer § 13b"} passt nicht zu Netto und Satz; öffne den Beleg und speichere ihn`);
  }
  if (doc.reverseCharge === "ig_erwerb") issues.push(...igErwerbIssues(doc, amounts));
  else if (doc.reverseCharge) {
    if (amounts.some((a) => a.taxRate === 0)) add("Bei § 13b steht jede Zeile auf 19 % oder 7 %");
    if (category === "anlage") add("Bei Anlagegütern wird § 13b nicht unterstützt");
    // § 13b Abs. 1, Abs. 2 Nr. 1 und Nr. 4 UStG: nur sonstige Leistungen und Werklieferungen; Waren sind innergemeinschaftlicher Erwerb (§ 1a UStG) oder Einfuhr
    if (category === "wareneinkauf") add("Bei Wareneinkäufen gilt § 13b nicht");
  }
  const teilleistungen = teilleistungenIssue(doc, foreign);
  if (teilleistungen) issues.push({ text: teilleistungen, feld: "teilleistungen13b" });
  if (category === "anlage") {
    const net = amounts.reduce((s, a) => s + a.net, 0);
    if (!doc.asset) add("Angaben zur Anlage fehlen");
    else if (doc.privateShare > 0 || positionen.some(istEntnahme)) add("Ein Privatanteil bei Anlagegütern wird nicht unterstützt");
    // In Fremdwährung ohne Kurs stehen die Euro-Beträge noch auf 0: Betrag und AfA prüft erst die Buchung mit Kurs
    else if (foreign && !doc.exchangeRate) return issues;
    else if (net <= 0) add("Gutschriften zu Anlagen werden nicht unterstützt");
    // Am Tag, an dem Haben die Anlage anschafft: beim Erwerb mit später Rechnung nicht das Belegdatum (#2139)
    else if (doc.documentDate) add(...assetIssues(documentScheduleAsset(doc.asset, buchungstag ?? belegBuchungstag(doc), net)));
  }
  return issues;
}

/**
 * Teilleistungen je Monat (#2182): wie das Schema (teilleistungenProblem), dazu keine Gutschrift (sie berichtigt im
 * Zeitraum der Änderung, § 17 UStG) und keine Fremdwährung (je Teilleistung gälte der Kurs ihres Monats; Grenze,
 * docs/belege.md).
 */
function teilleistungenIssue(doc: Document, foreign: boolean): string | null {
  if (!doc.teilleistungen13b) return null;
  const problem = teilleistungenProblem({ reverseCharge: doc.reverseCharge, von: doc.serviceFrom, bis: doc.serviceTo });
  if (problem) return problem;
  if (doc.gross < 0) return "Teilleistungen je Monat gibt es nicht an einer Gutschrift";
  if (foreign) return "Teilleistungen in Fremdwährung als einzelne Belege erfassen";
  return null;
}

/**
 * Anlage aus dem Beleg: Nutzungsdauer nur bei linear und degressiv, bei degressiv der Höchstsatz (§ 7 Abs. 2 EStG).
 * Satz, Wechsel zur linearen AfA und Erinnerungswert lassen sich an der Anlage bis zur ersten AfA noch ändern.
 */
export function documentAssetMethod(asset: { method: AssetMethod; usefulLifeMonths: number | null }, acquisitionDate: string) {
  const usefulLifeMonths = usesUsefulLife(asset.method) ? asset.usefulLifeMonths : null;
  const degressiveRate = asset.method === "degressiv" && usefulLifeMonths ? maxDegressiveRate(acquisitionDate, usefulLifeMonths) : null;
  return { usefulLifeMonths, degressiveRate };
}

function documentScheduleAsset(asset: { kind: AssetKind; method: AssetMethod; usefulLifeMonths: number | null }, acquisitionDate: string, cost: Cents) {
  return { acquisitionDate, cost, kind: asset.kind, method: asset.method, ...documentAssetMethod(asset, acquisitionDate) };
}

/**
 * Lehnt das Buchen ab, solange etwas fehlt: die Hinweise aus bookingIssueList und was erst die Firma und der gespeicherte
 * Stand zeigen (Rechtsform, Erwerb, Einfuhrumsatzsteuer, gemeldeter Zeitraum, eigene Konten).
 */
export async function pruefeBuchungsreife(
  tx: Tx,
  doc: Document,
  amounts: DocumentAmount[],
  positionen: readonly Belegposition[],
  company: Company,
  wirksameBetraege: readonly { taxRate: BasisPoints; vorsteuerAnteil: number | null }[],
  buchungstag: string | null,
  /** Der Beleg soll auf den noch nicht veröffentlichten Kurs warten: Hinweise zum Kurs halten nicht an */
  kursAbwarten = false,
  /** Die Betriebe der Positionen (#484) */
  betriebe: BetriebeJePosition = new Map(),
): Promise<void> {
  // Dieselbe Sperre wie im UI, am gespeicherten Stand statt an dem des Formulars (#3298)
  if (await vorlagegrundlageInTx(tx, doc.id)) throw new DocumentError(VORLAGE_BUCHEN_TEXT);
  const customAmount = wirksameBetraege.find((a) => isCustomRate(a.taxRate, taxRateDate(doc, today()), Boolean(doc.reverseCharge)));
  const vorgaben = vorgabenJePosition(company, betriebe);
  const ohneAbzug = saetzeOhneVorsteuerabzug(positionen);
  const alle = [
    ...bookingIssueList(
      doc,
      amounts,
      today(),
      positionen,
      company.rechtsform,
      buchungstag,
      customAmount !== undefined && (customAmount.vorsteuerAnteil ?? VOLLER_ABZUG) > 0,
      company.tageskurs,
      anteilNachFirma(firmaDesBetriebs(company, betriebe), doc, amounts, vorgaben, positionenOhneVorsteuerabzug(positionen)),
    ),
    ...betriebeVorsteuerHinweise(doc, amounts, vorgaben && wirksameAnteile(vorgaben, ohneAbzug), leistungNochNichtAusgefuehrt(doc, positionen)),
  ];
  const vorab = kursAbwarten ? alle.filter((issue) => issue.feld !== "exchangeRate") : alle;
  const issues = vorab.map((issue) => issue.text);
  const eine = einzigePosition(positionen);
  const category = belegKategorie(positionen);
  const vollerAbzug = wirksameBetraege.every((a) => a.vorsteuerAnteil === VOLLER_ABZUG);
  if (category === "anlage" && doc.asset?.method === "elektro" && !elektroAvailable(company.rechtsform)) issues.push(ELEKTRO_NUR_EINZELUNTERNEHMEN);
  issues.push(...igErwerbFirmaIssues(doc, category, company, vollerAbzug));
  // Einfuhrumsatzsteuer (Kz 62): nur der Bescheid des Zolls allein, als Vorsteuer
  if (eine?.category === "einfuhrumsatzsteuer") {
    const rows = amounts.map((a) => ({ rate: a.taxRate, base: a.net, tax: a.tax }));
    issues.push(...einfuhrumsatzsteuerIssues({ taxes: rows }, vollerAbzug, privatteil(doc, positionen), doc.reverseCharge));
  }
  if (!eine && positionen.some((p) => p.category === "einfuhrumsatzsteuer"))
    issues.push("Die Einfuhrumsatzsteuer lässt sich nicht mit anderen Kategorien aufteilen");
  // Gutschrift, die bereits Bezahltes erstattet (#786): nur an einer Gutschrift und nur im noch nicht gemeldeten Zeitraum
  if (doc.erstattetBezahltes) {
    const problem = erstattetBezahltesProblem(totalsOf(amounts, doc.reverseCharge), doc.reverseCharge, doc.payment, category);
    if (problem) issues.push(problem);
    else if (doc.documentDate && (await periodReported(tx, doc.documentDate))) {
      issues.push("Der Belegmonat ist schon gemeldet; die Vorsteuerminderung nach § 17 Abs. 1 Satz 2 UStG lässt sich nicht mehr in ihm ziehen");
    }
  }
  // Eigene Sachkonten (#270): Kontenrahmen oder Kategorie können sich seit dem Speichern geändert haben; das Konto selbst
  // darf archiviert sein. Die Konten stehen in den Positionen
  const gespeichert = positionen.map((p) => p.ownAccountId);
  const konten = await documentOwnAccountProblems(tx, positionen, gespeichert);
  issues.push(...konten.map((p) => p.replace(/.$/, "")));
  const sphaeren = await belegOhneSphaere(tx, company, positionen);
  if (sphaeren) issues.push(sphaeren);
  // Mit den Feldern der Hinweise, damit die Seite sie zeigen kann
  const felder = vorab.flatMap((issue) => (issue.feld ? [issue.feld] : []));
  if (issues.length > 0) throw new DocumentError(`Noch nicht bereit: ${issues.join(", ")}.`, { felder });
}
