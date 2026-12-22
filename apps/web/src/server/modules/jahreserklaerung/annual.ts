import { einzelBilanzgewinn } from "./bilanzgewinn.ts";
import { abgabeNichtErsetzt } from "./abgabe-stand.ts";
import { kleinunternehmerAbzuege } from "./euer-ku.ts";
import { isEinzelunternehmen, gewinnermittlungImJahr } from "@haben/core";
import { euerTotals, euerUstUmgliedern, type ElsterClient, type ElsterResult, type EuerFigures } from "@haben/elster";
import { and, desc, eq } from "drizzle-orm";
import { afaBuchenStand, iabEuerWerte, jahrespauschaleBetrag, listAssets, pendingLeasedVehicles, tagespauschaleAusschluss } from "../buchhaltung/index.ts";
import { kleinunternehmerForYear, missingAnnualFields, loadCompany, versteuerungForYear, type CompanyField } from "../stammdaten/index.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import {
  euerForYear,
  lohnZahlungenUmJahreswechsel,
  umsatzsteuerVorjahreUmJahreswechsel,
  UST_ZAHLUNGEN_BETRIEBE,
  ustZahlungenZumEinfrieren,
  vorauszahlungVorjahrHinweis,
  zehnTageKennzeichen,
} from "../auswertungen/index.ts";
import { uebermitteln } from "../elster/index.ts";

export { AnnualError } from "./fehler.ts";
import { AnnualError } from "./fehler.ts";
import { erklaerteZeilen } from "./zeilenwerte.ts";
import { gesendeteEuerWerte, iabBerichtigungNoetig, submissions } from "./abgaben.ts";
import { privateMovements } from "./entnahmen-einlagen.ts";
import { aveuerAnlagen, euerFigures } from "./euer-figuren.ts";
import { euerYearJeBetrieb } from "./euer-betriebe.ts";
import { abweichungHinweis, companyDataIssues, yearIssues } from "./erklaerung-hinweise.ts";
import { annualXml, type Checked } from "./erklaerung-xml.ts";
import { estGewinnIssues, type EstGewinn } from "./est-gewinn.ts";
import { euerIssues } from "./euer-hinweise.ts";
import type { AnnualForm, AnnualSubmitOptions, EuerYear } from "./typen.ts";
import { ustIssues, ustYear, type UstYear } from "./ust-erklaerung.ts";

// Bleiben aus annual.ts importierbar für index.ts und mein-elster.ts, deren Importzeilen #3000 und #2978 berühren
export { loadAnnualProtocol } from "./abgaben.ts";
export { annualXml } from "./erklaerung-xml.ts";
export { estGewinnIssues } from "./est-gewinn.ts";
export type { AnnualForm } from "./typen.ts";

// ------------------------------------------------------------------ Anlage EÜR

/** Die Anlage EÜR des Jahres; mit `betrieb` (id, nur bei eingeschalteten Betrieben, #484) die dieses Betriebs, sonst die gemeinsame */
export async function euerYear(year: number, betrieb?: string): Promise<EuerYear> {
  if (betrieb !== undefined) return euerYearJeBetrieb(year, betrieb);
  const [euer, movements, assets, lohnUmJahreswechsel, ustUmJahreswechsel, vorauszahlungHinweis, zehnTage, iab, ausschluss] = await Promise.all([
    euerForYear(year),
    privateMovements(year),
    listAssets(year),
    lohnZahlungenUmJahreswechsel(year),
    umsatzsteuerVorjahreUmJahreswechsel(year),
    vorauszahlungVorjahrHinweis(year),
    zehnTageKennzeichen(year),
    iabEuerWerte(year),
    tagespauschaleAusschluss(year),
  ]);
  // figures.arbeitszimmer trägt die Belege UND die Pauschale; der Betrag der Pauschale trennt beide für den Hinweis
  const pauschaleArbeitszimmer = await jahrespauschaleBetrag(year);
  // Negative Umsatzsteuer zwischen Zahlung und Erstattung umgliedern, damit Anzeige und Übermittlung gleich sind (#933)
  const roheFiguren: EuerFigures = { ...euerFigures(euer), ...movements, ...iab.figures };
  const kuAbzuege = await kleinunternehmerAbzuege(year, euer.importKuAbzuege);
  if (kuAbzuege !== undefined) roheFiguren.kleinunternehmerAbzuege = kuAbzuege;
  const { figures, umgliederungen: ustUmgliederung } = euerUstUmgliedern(roheFiguren, year);
  const anlagen = aveuerAnlagen(assets);

  const pendingAssets = assets.filter((a) => a.pending).length;
  const pendingVehicles = await pendingLeasedVehicles(year);
  return {
    year,
    figures,
    ...euerTotals(figures, ausschluss.betrag),
    tagespauschaleAusschluss: ausschluss,
    jahrespauschale: pauschaleArbeitszimmer,
    anlagen,
    pendingAssets,
    pendingVehicles,
    offeneIabPruefungen: iab.offeneIabPruefungen,
    offeneIabReste: iab.offeneIabReste,
    lohnUmJahreswechsel,
    ustUmJahreswechsel,
    vorauszahlungHinweis,
    importHinweise: euer.importHinweise ?? [],
    zehnTage,
    ustUmgliederung,
  };
}

// ------------------------------------------------------------------ Übersicht und Übermittlung

export async function annualOverview(year: number, today: string) {
  const company = await loadCompany();
  const [ust, euer, history] = await Promise.all([ustYear(year), euerYear(year), submissions(year)]);
  const steuergewinn = isEinzelunternehmen(company.rechtsform) && gewinnermittlungImJahr(company, year) === "bilanz" ? await einzelBilanzgewinn(year) : euer;
  // Eine Zeile für alles, was in den Firmendaten fehlt; die Anlage EÜR nennt dazu Einkunftsart und Art des Betriebs
  const base = (weitere: CompanyField[] = []) => [...yearIssues(year, today), ...companyDataIssues(company, weitere)];
  const ersetzt = new Set(history.filter((h) => h.kind === "send" && h.ok).map((h) => h.correctsId));
  const sent = (form: AnnualForm) => history.find((h) => h.form === form && h.kind === "send" && h.ok && !ersetzt.has(h.id)) ?? null;
  // Eine außerhalb von Haben abgegebene Erklärung zählt als erledigt und trägt ihren Betrag (Umsatzsteuer: Abschlusszahlung, EÜR: Gewinn)
  const euerAbgabe = sent("euer");
  const iabBerichtigung = euerAbgabe ? iabBerichtigungNoetig(await gesendeteEuerWerte(euerAbgabe.id), euer.figures) : false;
  const submitted = (form: AnnualForm) => {
    const vermerk = history.find((h) => h.form === form && h.kind === "vermerk" && h.ok);
    if (!vermerk) return null;
    return {
      id: vermerk.id,
      filedOn: vermerk.filedOn,
      transferTicket: vermerk.transferTicket,
      note: vermerk.note,
      amount: vermerk.amount,
      hasPdf: vermerk.hasPdf,
    };
  };
  // Ein Vermerk „außerhalb von Haben abgegeben“ nimmt den Meldungen zu Habens leerem Jahr den Grund (#869)
  const ustVermerk = submitted("ust");
  const euerVermerk = submitted("euer");
  const [ustZeilen, euerZeilen] = await Promise.all([erklaerteZeilen(ustVermerk?.id ?? null), erklaerteZeilen(euerVermerk?.id ?? null)]);
  const kleinunternehmer = await kleinunternehmerForYear(year);
  /*
   * Die Summenzeilen der Seite zeigen nach einem Vermerk die erklärte Zahl (#1076): Habens eigene Rechnung kennt die
   * Veranlagung nicht, und in einem Jahr ohne Buchungen kehrt sie sogar das Vorzeichen um (0,00 - erklärtes Soll).
   * Die gerechneten Werte bleiben daneben stehen, weil vermerkPruefung und der Abweichungshinweis sie brauchen.
   */
  const ustAnzeige = {
    vorauszahlungen: ustZeilen.vorauszahlungen ?? ust.figures.vorauszahlungen,
    abschluss: ustZeilen.abschluss ?? ust.abschluss,
    ausVermerk: { vorauszahlungen: ustZeilen.vorauszahlungen !== undefined, abschluss: ustZeilen.abschluss !== undefined },
  };
  return {
    year,
    ust: {
      ...ust,
      issues: [...base(), ...ustIssues(kleinunternehmer, ust, year, { vermerkt: ustVermerk !== null }), ...abweichungHinweis("ust", ustZeilen, ustVermerk)],
      // Kleinunternehmer geben ab 2024 keine Umsatzsteuererklärung mehr ab (§ 18 Abs. 3 UStG), wie in den Fristen
      geschuldet: !kleinunternehmer || year < 2024,
      sent: sent("ust"),
      submitted: ustVermerk,
      erklaert: ustZeilen,
      anzeige: ustAnzeige,
    },
    euer: {
      ...euer,
      issues: [
        ...base(missingAnnualFields(company)),
        ...euerIssues(euer, { vermerkt: euerVermerk !== null }),
        ...abweichungHinweis("euer", euerZeilen, euerVermerk),
      ],
      sent: euerAbgabe,
      // Für den Knopf am Fehler zur fehlenden AfA (#2884)
      afaBuchen: euer.pendingAssets + euer.pendingVehicles > 0 ? await afaBuchenStand(year, today) : null,
      iabBerichtigung,
      submitted: euerVermerk,
      erklaert: euerZeilen,
    },
    // Nur im Einzelunternehmen: Der Gewinn einer GbR steht in der Feststellung, eine GmbH oder UG zahlt keine Einkommensteuer
    est: isEinzelunternehmen(company.rechtsform)
      ? ({
          einkunftsart: company.einkunftsart,
          taetigkeit: company.taetigkeit,
          gewinn: steuergewinn.gewinn,
          gewinnermittlung: gewinnermittlungImJahr(company, year),
          uebergang: "uebergang" in steuergewinn ? steuergewinn.uebergang : 0,
          issues: estGewinnIssues(company, steuergewinn, year, today),
        } satisfies EstGewinn)
      : null,
    history,
    versteuerung: await versteuerungForYear(year),
    rechtsform: company.rechtsform,
    gewinnermittlung: gewinnermittlungImJahr(company, year),
  };
}

/** Prüft oder übermittelt eine Jahreserklärung über das ELSTER-Gateway; jeder Versuch wird mit XML und Werten gespeichert. */
export function submitAnnual(actor: string, form: AnnualForm, year: number, client: ElsterClient, options: AnnualSubmitOptions): Promise<ElsterResult> {
  return uebermitteln(client, {
    sperre: `haben.jahreserklaerung.${form}.${year}`,
    vorgang: options.kind,
    herstellerId: options.herstellerId,
    pin: options.pin,
    vorbereiten: ({ test, herstellerId }) => prepare(form, year, options, test, herstellerId),
    protokollieren: (result, xml, { figures, correctsId }) =>
      withActor(actor, (tx) =>
        tx.insert(schema.annualSubmissions).values({
          form,
          year,
          kind: options.kind,
          ok: result.ok,
          code: result.code,
          message: result.message,
          transferTicket: result.transferTicket ?? null,
          figures,
          correctsId,
          requestXml: xml,
          responseXml: result.responseXml,
          serverResponseXml: result.serverResponseXml,
          protocolPdf: result.pdf ? Buffer.from(result.pdf) : null,
        }),
      ),
  });
}

/** Unter der Sendesperre: Prüfungen, schon übermittelt?, XML und die gespeicherten Werte */
async function prepare(form: AnnualForm, year: number, options: AnnualSubmitOptions, test: boolean, herstellerId: string) {
  // Eine außerhalb von Haben abgegebene Erklärung ersetzt die Echtübermittlung; beides zugleich wäre eine doppelte Abgabe
  if (options.kind === "send") {
    const [vermerkt] = await db
      .select({ id: schema.annualSubmissions.id })
      .from(schema.annualSubmissions)
      .where(and(eq(schema.annualSubmissions.form, form), eq(schema.annualSubmissions.year, year), eq(schema.annualSubmissions.kind, "vermerk")));
    if (vermerkt) throw new AnnualError("Die Erklärung ist außerhalb von Haben abgegeben; eine Übermittlung aus Haben ist nicht mehr vorgesehen.");
  }
  const checked = await checkAnnual(form, year, options.today);
  const [already] = await db
    .select({ id: schema.annualSubmissions.id })
    .from(schema.annualSubmissions)
    .where(
      and(
        eq(schema.annualSubmissions.form, form),
        eq(schema.annualSubmissions.year, year),
        eq(schema.annualSubmissions.kind, "send"),
        eq(schema.annualSubmissions.ok, true),
        abgabeNichtErsetzt,
      ),
    )
    .orderBy(desc(schema.annualSubmissions.createdAt), desc(schema.annualSubmissions.id))
    .limit(1);
  if (options.berichtigung) {
    if (form !== "euer" || !already) throw new AnnualError("Es gibt keine übermittelte Anlage EÜR für diese Berichtigung.");
    if (!iabBerichtigungNoetig(await gesendeteEuerWerte(already.id), (checked.data as EuerYear).figures)) {
      throw new AnnualError("Seit der letzten Übermittlung haben sich keine IAB-Werte geändert.");
    }
  } else if (already && options.kind === "send") {
    throw new AnnualError("Diese Erklärung ist schon übermittelt. Eine Berichtigung geht über das ELSTER-Portal.");
  }
  const { xml, daten } = await annualXml(form, year, checked, test, herstellerId);
  // Mit eingeschalteten Betrieben hält die Anlage EÜR fest, wie die Zahlungen ans Finanzamt verteilt sind (betriebe-ust-einfrieren.ts)
  const betriebe = form === "euer" ? await ustZahlungenZumEinfrieren(year) : null;
  const figures = betriebe ? { ...daten, [UST_ZAHLUNGEN_BETRIEBE]: betriebe } : daten;
  return { xml, daten: { figures, correctsId: options.berichtigung ? already!.id : null } };
}

/** Firmendaten und Werte des Jahres; Fehler aus den Prüfungen brechen ab */
export async function checkAnnual(form: AnnualForm, year: number, today: string): Promise<Checked> {
  const company = await loadCompany();
  if (form !== "ust" && company.rechtsform === "gbr") {
    throw new AnnualError("Für die GbR stehen die Anlage EÜR und der Gewinn je Gesellschafter unter Feststellung zur Übernahme nach Mein ELSTER bereit.");
  }
  // Eine Kapitalgesellschaft bilanziert und zahlt Körperschaftsteuer: keine Anlage EÜR
  if (form !== "ust" && gewinnermittlungImJahr(company, year) === "bilanz") {
    throw new AnnualError("Im Bilanzjahr gibt es keine Anlage EÜR.");
  }
  const data = form === "ust" ? await ustYear(year) : await euerYear(year);
  const formIssues = form === "ust" ? ustIssues(await kleinunternehmerForYear(year), data as UstYear, year) : euerIssues(data as EuerYear);
  const firma = companyDataIssues(company, form === "euer" ? missingAnnualFields(company) : []);
  const issues = [...yearIssues(year, today), ...firma, ...formIssues].filter((i) => i.tone === "fehler");
  if (issues.length > 0) throw new AnnualError(issues.map((i) => i.text).join(" "));
  return { company, data };
}
