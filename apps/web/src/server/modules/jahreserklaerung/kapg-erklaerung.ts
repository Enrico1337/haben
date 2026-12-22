import { abgabeNichtErsetzt } from "./abgabe-stand.ts";
import { isKapitalgesellschaft, type KapgSteuerAngaben, type KapgSteuern } from "@haben/core";
import {
  buildGewStXml,
  buildKstXml,
  GEWST_JAHRE,
  KST_JAHRE,
  kstBerechnung,
  type ElsterClient,
  type ElsterResult,
  type GewStXmlInput,
  type KstXmlInput,
} from "@haben/elster";
import { desc, eq, sql } from "drizzle-orm";
import { gewstAufwand, jahresangaben } from "./erklaerung-xml.ts";
import { protokolliereErklaerung } from "./abgaben.ts";
import { db, schema } from "../../db/index.ts";
import { einlagekontoJahr } from "../ausschuettung/index.ts";
import { iabAnlagenGewinn, iabEuerWerte } from "../buchhaltung/index.ts";
import { jahresabschluss } from "../jahresabschluss/index.ts";
import { uebermitteln } from "../elster/index.ts";
import { companyIssuesWithField, loadCompany, missingAnnualFields, type Company, type CompanyField } from "../stammdaten/index.ts";
import { kapgErklaerungAngaben, kapgSteuernJahr, KoerperschaftError, type KapgErklaerungAngaben } from "../koerperschaft/index.ts";
import { jahresvermerke } from "./vermerk.ts";

/*
 * Körperschaft- und Gewerbesteuererklärung einer GmbH oder UG über ELSTER: Werte aus der Steuerberechnung des Jahres
 * (koerperschaft/koerperschaft.ts), dazu die Angaben zur Erklärung (Anteilseigner, Verträge, Gründung). Prüfen, Test und Senden wie
 * die anderen Jahreserklärungen über das ELSTER-Gateway, Protokoll in annual_submissions (Formular kst bzw. gewst).
 * Echt gesendet wird erst, wenn das Jahr abgeschlossen ist: Die Erklärung beruht auf dem Jahresabschluss.
 */

export type KapgForm = "kst" | "gewst";

export interface KapgHinweis {
  tone: "fehler" | "hinweis";
  text: string;
  link?: "/einstellungen" | "/abschluss" | "#kapg-angaben";
  /** Bereich der Einstellungen für den Link; am Handy zeigt /einstellungen ohne Bereich nur die Liste */
  bereich?: "firma";
  /** Feld der Firmendaten, in das der Link springt */
  feld?: CompanyField;
  /** Sperrt nur, weil das Jahr noch läuft (`Issue.laufend`) */
  laufend?: true;
}

const FORM_NAME: Record<KapgForm, string> = { kst: "Körperschaftsteuererklärung", gewst: "Gewerbesteuererklärung" };
const JAHRE: Record<KapgForm, readonly number[]> = { kst: KST_JAHRE, gewst: GEWST_JAHRE };

interface Grundlagen {
  company: Company;
  steuern: KapgSteuern | null;
  /** Hebesatz und Vorträge des Jahres, auf denen steuern beruht */
  steuerAngaben: KapgSteuerAngaben | null;
  erklaerung: KapgErklaerungAngaben;
  closed: boolean;
  iabOffen: boolean;
  iab: Awaited<ReturnType<typeof iabEuerWerte>>["figures"];
  anlagenkorrektur: number;
  /**
   * Fehler aus dem Jahresabschluss (Jahr nicht vorbei, offene Belege, AfA, Kontrollen der Bilanz). Sie sperren nur ein
   * offenes Jahr; in einem abgeschlossenen bleiben nur die Kontrollen der Bilanz, und die lassen sich dort nicht mehr
   * korrigieren. Dann sind sie ein Hinweis (Entscheidung des Maintainers zu #2100).
   */
  abschlussFehler: Pick<KapgHinweis, "text" | "laufend">[];
  /** Ausschüttungen des Jahres, Eigen- und Nennkapital für die Anlage KSt 1 F */
  einlagekonto: Awaited<ReturnType<typeof einlagekontoJahr>>;
}

async function grundlagen(year: number, today: string): Promise<Grundlagen | null> {
  const company = await loadCompany();
  if (!isKapitalgesellschaft(company.rechtsform)) return null;
  const [jahr, { angaben }, abschluss, einlagekonto, iab, anlagenkorrektur] = await Promise.all([
    kapgSteuernJahr(year),
    kapgErklaerungAngaben(year),
    jahresabschluss(year, today),
    einlagekontoJahr(company, year),
    iabEuerWerte(year),
    iabAnlagenGewinn(year),
  ]);
  return {
    company,
    steuern: jahr?.gespeichert ? jahr.steuern : null,
    steuerAngaben: jahr?.gespeichert ? jahr.angaben : null,
    erklaerung: angaben,
    closed: abschluss.kapitalgesellschaft ? Boolean(abschluss.status) : false,
    abschlussFehler: abschluss.kapitalgesellschaft
      ? abschluss.issues.filter((i) => i.tone === "fehler").map(({ text, laufend }) => ({ text, ...(laufend && { laufend }) }))
      : [],
    einlagekonto,
    iab: iab.figures,
    anlagenkorrektur,
    iabOffen: iab.offeneIabPruefungen > 0 || iab.offeneIabReste > 0,
  };
}

function issuesFor(form: KapgForm, year: number, g: Grundlagen): KapgHinweis[] {
  const issues: KapgHinweis[] = [
    ...(JAHRE[form].includes(year)
      ? []
      : [{ tone: "fehler" as const, text: `Die ${FORM_NAME[form]} kennt Haben für ${JAHRE[form].join(" und ")}, nicht für ${year}.` }]),
    // Die Gewerbesteuererklärung nennt den Gegenstand des Unternehmens (Art des Betriebs) im selben Satz
    ...companyIssuesWithField(g.company, form === "gewst" ? missingAnnualFields(g.company) : []).map(({ text, feld }) => ({
      tone: "fehler" as const,
      text,
      link: "/einstellungen" as const,
      bereich: "firma" as const,
      feld,
    })),
    ...g.abschlussFehler.map((fehler) => ({ ...fehler, tone: g.closed ? ("hinweis" as const) : ("fehler" as const), link: "/abschluss" as const })),
  ];
  if (g.iabOffen) issues.push({ tone: "fehler", text: "Offene IAB-Pr\u00fcfungen oder abgelaufene Restbetr\u00e4ge sind zu kl\u00e4ren." });
  if (!g.steuern) issues.push({ tone: "fehler", text: "Hebesatz und Verlustvorträge fehlen; sie stehen beim Jahresabschluss.", link: "/abschluss" });
  if (form === "kst" && g.erklaerung.anteilseigner.length === 0) issues.push({ tone: "fehler", text: "Die Anteilseigner fehlen.", link: "#kapg-angaben" });
  if (!g.closed) issues.push({ tone: "hinweis", text: `Echt senden lässt sich die Erklärung erst, wenn ${year} abgeschlossen ist.`, link: "/abschluss" });
  return issues;
}

const rechtsform = (company: Company) => (company.rechtsform === "ug" ? "ug" : "gmbh");

type Bereit = Grundlagen & { steuern: KapgSteuern; steuerAngaben: KapgSteuerAngaben };

/** Werte der Körperschaftsteuererklärung aus Berechnung und Angaben; die Summen rechnet der Baustein selbst */
export function kstInput(year: number, g: Bereit, test: boolean, herstellerId: string): KstXmlInput {
  const h = { kst: 0, soli: 0, kapest: 0, gewst: 0, sonstige: 0 };
  for (const z of g.steuern.hinzurechnungen) h[z.gk] += z.betrag;
  const e = g.erklaerung;
  return {
    ...jahresangaben(year, g.company, test, herstellerId),
    rechtsform: rechtsform(g.company),
    sitz: g.company.ort,
    beginnMonat: g.company.wirtschaftsjahrBeginn,
    ...(e.gruendung ? { gruendung: e.gruendung } : {}),
    anteilseigner: e.anteilseigner,
    jahresergebnis: g.steuern.jahresergebnis + g.anlagenkorrektur,
    iab: g.iab,
    hinzurechnungen: h,
    verlustvortrag: g.steuerAngaben.verlustvortragKst,
    verlustruecktrag: g.steuerAngaben.verlustruecktrag ?? 0,
    einlagekonto: e.einlagekonto,
    ...g.einlagekonto,
    vertraege: e.vertraege,
  };
}

export function gewstInput(year: number, g: Bereit, test: boolean, herstellerId: string): GewStXmlInput {
  return {
    ...jahresangaben(year, g.company, test, herstellerId),
    rechtsform: rechtsform(g.company),
    gegenstand: g.company.taetigkeit,
    betriebsstaette: { plz: g.company.plz, ort: g.company.ort },
    gewinn: g.steuern.einkommen,
    hinzurechnungen: gewstAufwand(g.steuern.gewstHinzurechnungen),
    rechteBeschraenktStpfl: g.erklaerung.rechteBeschraenktStpfl,
    verlustvortrag: g.steuerAngaben.verlustvortragGewst,
  };
}

function iabStand(g: Grundlagen) {
  return {
    abzug: g.iab.iabAbzug ?? 0,
    vorjahr: g.iab.iabHinzurechnungVorjahr ?? 0,
    vorZweiJahren: g.iab.iabHinzurechnungVorZweiJahren ?? 0,
    vorDreiJahren: g.iab.iabHinzurechnungVorDreiJahren ?? 0,
    anlagenkorrektur: g.anlagenkorrektur,
  };
}

function iabStandGeaendert(vorher: unknown, g: Grundlagen): boolean {
  if (typeof vorher !== "object" || !vorher) return false;
  return Object.entries(iabStand(g)).some(([name, wert]) => (vorher as Record<string, unknown>)[name] !== wert);
}

async function history(year: number) {
  return db
    .select({
      id: schema.annualSubmissions.id,
      form: schema.annualSubmissions.form,
      kind: schema.annualSubmissions.kind,
      ok: schema.annualSubmissions.ok,
      aktuell: abgabeNichtErsetzt,
      iabStand: sql<unknown>`${schema.annualSubmissions.figures}->'iabStand'`,
      createdAt: schema.annualSubmissions.createdAt,
    })
    .from(schema.annualSubmissions)
    .where(eq(schema.annualSubmissions.year, year))
    .orderBy(desc(schema.annualSubmissions.createdAt));
}

/** Stand der beiden Erklärungen für die Seite Jahreserklärung; null für Einzelunternehmen */
export async function kapgErklaerungen(year: number, today: string) {
  const g = await grundlagen(year, today);
  if (!g) return null;
  const sent = await history(year);
  // Wann die Erklärung übermittelt wurde, wie bei der Umsatzsteuer, sonst null
  const gesendet = (form: KapgForm) => {
    const sendung = sent.find((h) => h.form === form && h.kind === "send" && h.ok && h.aktuell);
    return sendung ? { createdAt: sendung.createdAt, iabBerichtigung: iabStandGeaendert(sendung.iabStand, g) } : null;
  };
  // Außerhalb von Haben abgegeben (#2174), etwa von der Steuerberatung über DATEV; wie der Vermerk der Umsatzsteuer
  const vermerke = await jahresvermerke(year);
  const vermerkt = (form: KapgForm) => {
    const v = vermerke.find((x) => x.form === form);
    return v ? { id: v.id, filedOn: v.filedOn, transferTicket: v.transferTicket, note: v.note, amount: v.amount, hasPdf: v.hasPdf } : null;
  };
  const { angaben, gespeichert } = await kapgErklaerungAngaben(year);
  const bereit: Bereit | null = g.steuern && g.steuerAngaben ? { ...g, steuern: g.steuern, steuerAngaben: g.steuerAngaben } : null;
  const s = bereit?.steuern;
  return {
    angaben,
    gespeichert,
    closed: g.closed,
    kst: {
      issues: issuesFor("kst", year, g),
      sent: gesendet("kst"),
      submitted: vermerkt("kst"),
      werte: bereit ? kstBerechnung(kstInput(year, bereit, true, "")) : null,
    },
    gewst: {
      issues: issuesFor("gewst", year, g),
      sent: gesendet("gewst"),
      submitted: vermerkt("gewst"),
      werte: s ? { gewinn: s.einkommen, gewerbeertrag: s.gewerbeertrag, messbetrag: s.messbetrag, gewst: s.gewst } : null,
    },
  };
}

export interface KapgSubmitOptions {
  kind: "validate" | "test" | "send";
  pin?: string;
  berichtigung?: boolean;
  herstellerId?: string;
  today: string;
}

/** Prüft oder übermittelt die Körperschaft- bzw. Gewerbesteuererklärung; jeder Versuch steht mit XML und Werten im Protokoll */
export function submitKapg(actor: string, form: KapgForm, year: number, client: ElsterClient, options: KapgSubmitOptions): Promise<ElsterResult> {
  return uebermitteln<{ correctsId: string | null; figures: Record<string, unknown> }>(client, {
    sperre: `haben.jahreserklaerung.${form}.${year}`,
    vorgang: options.kind,
    herstellerId: options.herstellerId,
    pin: options.pin,
    vorbereiten: async ({ test, herstellerId }) => {
      const g = await grundlagen(year, options.today);
      if (!g) throw new KoerperschaftError(`Die ${FORM_NAME[form]} gibt es nur für GmbH und UG.`);
      const blocking = issuesFor(form, year, g).filter((i) => i.tone === "fehler");
      if (blocking.length > 0) throw new KoerperschaftError(blocking.map((i) => i.text).join(" "));
      let correctsId: string | null = null;
      if (options.kind === "send" || options.berichtigung) {
        if (options.kind === "send" && !g.closed) throw new KoerperschaftError(`Das Jahr ${year} ist noch nicht abgeschlossen.`);
        const bisher = await history(year);
        const letzteAbgabe = bisher.find((h) => h.form === form && h.kind === "send" && h.ok && h.aktuell);
        if (options.berichtigung) {
          if (!letzteAbgabe) throw new KoerperschaftError("Für die Berichtigung fehlt eine erfolgreiche Abgabe aus Haben.");
          if (!iabStandGeaendert(letzteAbgabe.iabStand, g))
            throw new KoerperschaftError("Seit der letzten Abgabe ist keine Änderung durch IAB oder Sonder-AfA nachweisbar.");
          correctsId = letzteAbgabe.id;
        } else if (letzteAbgabe) {
          throw new KoerperschaftError(`Diese ${FORM_NAME[form]} ist schon übermittelt. Eine Berichtigung geht über das ELSTER-Portal.`);
        }
        // Eine außerhalb von Haben abgegebene Erklärung ersetzt die Übermittlung; beides wäre eine doppelte Abgabe (#2174)
        if (bisher.some((h) => h.form === form && h.kind === "vermerk")) {
          throw new KoerperschaftError(`Die ${FORM_NAME[form]} ist außerhalb von Haben abgegeben; eine Übermittlung aus Haben ist nicht mehr vorgesehen.`);
        }
      }
      const withSteuern: Bereit = { ...g, steuern: g.steuern!, steuerAngaben: g.steuerAngaben! };
      if (form === "kst") {
        const input = kstInput(year, withSteuern, test, herstellerId);
        return {
          xml: buildKstXml(input),
          daten: { correctsId, figures: { ...kstBerechnung(input), anteilseigner: input.anteilseigner.length, iabStand: iabStand(g) } },
        };
      }
      const input = gewstInput(year, withSteuern, test, herstellerId);
      return {
        xml: buildGewStXml(input),
        daten: {
          correctsId,
          figures: { gewinn: input.gewinn, hinzurechnungen: input.hinzurechnungen, verlustvortrag: input.verlustvortrag, iabStand: iabStand(g) },
        },
      };
    },
    protokollieren: (result, xml, { figures, correctsId }) => protokolliereErklaerung(actor, form, year, options.kind, result, xml, figures, correctsId),
  });
}
