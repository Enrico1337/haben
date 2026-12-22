import { einzelBilanzgewinn } from "./bilanzgewinn.ts";
import { abgabeNichtErsetzt } from "./abgabe-stand.ts";
import {
  anlagenspiegelZeile,
  depreciationAccount,
  ebilanzPosition,
  ebilanzZuordnung,
  einzelKapitalZuordnung,
  gewinnermittlungImJahr,
  isEinzelunternehmen,
  isKapitalgesellschaft,
  nutztHandelsplan,
  restbuchwertKonto,
  toElsterSteuernummer,
  type AnlagenspiegelZeile,
  type Cents,
  type Kontenrahmen,
} from "@haben/core";
import {
  buildEbilanzXml,
  EbilanzError,
  type EbilanzKontensaldo,
  ebilanzKontensalden,
  ebilanzPruefen,
  type EbilanzTaxonomie,
  ebilanzTaxonomie,
  ebilanzWerte,
  type ElsterClient,
  type ElsterResult,
} from "@haben/elster";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { accountName, iabAnlagenUeberleitungen, ledgerRange, listAssets, saldenliste } from "../buchhaltung/index.ts";
import { jahresabschluss } from "../jahresabschluss/index.ts";
import { kapgErklaerungAngaben } from "../koerperschaft/index.ts";
import { abschlussVermerke } from "./abschluss-vermerke.ts";
import { ebilanzDavon } from "./restlaufzeiten.ts";
import { ericKennt, PRODUKT_VERSION, uebermitteln } from "../elster/index.ts";
import { companyIssuesWithField, loadCompany, wirtschaftsjahrEinstellung, type Company, type CompanyField } from "../stammdaten/index.ts";

/*
 * E-Bilanz (§ 5b EStG) einer GmbH oder UG: Bilanz und GuV in der HGB-Taxonomie des Wirtschaftsjahres (6.9 bis 2026, 6.10
 * ab 2027, ebilanzTaxonomie in @haben/elster) aus den Salden des Jahres (Kontenzuordnung in @haben/core, ebilanz.ts), mit
 * dem Kontennachweis je Konto, Betriebsvermögensvergleich aus den Eigenkapitalkonten, Anlagenspiegel
 * aus dem Anlagenverzeichnis, Davon-Positionen zu Restlaufzeiten aus den bestätigten Angaben (§ 268 Abs. 4 und 5 HGB;
 * die Taxonomie verlangt sie nicht, sie gehören aber zur Handelsbilanz). Prüfen, Test und Senden laufen wie die Jahreserklärungen über das ELSTER-Gateway und
 * stehen im selben Protokoll (annual_submissions, Formular „ebilanz“). Echt gesendet wird nur ein abgeschlossenes Jahr.
 */

export class EbilanzSubmitError extends UserError {}

export interface EbilanzHinweis {
  tone: "fehler" | "hinweis";
  text: string;
  /** Fehlende Firmendaten führen in die Einstellungen, Bereich Firma */
  companyData?: true;
  /** Feld der Firmendaten, in das der Link springt */
  feld?: CompanyField;
}

export interface EbilanzDaten {
  rechtsform?: "gmbh" | "ug" | "einzelunternehmen" | "ek";
  einkunftsart?: "gewerbe" | "selbstaendig";
  /** Beginnmonat des Wirtschaftsjahres (#2880) */
  beginnMonat: number;
  /** Gründungstag, wenn das Jahr oder sein Vorjahr mit ihm beginnt (#2881) */
  gruendung: string | null;
  taxonomie: EbilanzTaxonomie;
  werte: Record<string, Cents>;
  /** Kontennachweis: Saldo je Konto auf seiner Position */
  konten: EbilanzKontensaldo[];
  bvv: { eigenkapitalVorjahr: Cents; ausschuettungen: Cents; einlagen: Cents };
  anlagen: AnlagenspiegelZeile[];
}

const EIGENKAPITAL = "bs.eqLiab.equity.";

/**
 * Betriebsvermögensvergleich aus den Eigenkapitalkonten: Eigenkapital am Ende des Vorjahres ist ihr EB-Wert (Vortrag und
 * Eröffnungsbuchungen), Einlagen sind die Buchungen im Haben des Jahres, Ausschüttungen die im Soll. Das Jahresergebnis
 * steht auf keinem Konto (Haben schließt die GuV nicht ab), deshalb ergibt der Vergleich genau die GuV.
 */
function betriebsvermoegen(
  kontenrahmen: Kontenrahmen,
  rows: readonly { account: string; vortrag: Cents; sollJahr: Cents; habenJahr: Cents }[],
  einzelunternehmen = false,
): EbilanzDaten["bvv"] {
  const equity = rows.filter((r) => ebilanzPosition(kontenrahmen, r.account, 1, einzelunternehmen)?.startsWith(EIGENKAPITAL));
  return {
    eigenkapitalVorjahr: -equity.reduce((sum, r) => sum + r.vortrag, 0),
    einlagen: equity.reduce((sum, r) => sum + r.habenJahr, 0),
    ausschuettungen: equity.reduce((sum, r) => sum + r.sollJahr, 0),
  };
}

/**
 * Gründungstag und Taxonomie der E-Bilanz des Jahres (#2881): Im Jahr der Gründung beginnt sie mit dem Gründungstag der
 * Körperschaftsteuererklärung, die ihn aus den Firmendaten vorschlägt; danach richtet sich die Taxonomie. Im Jahr danach
 * beginnt mit ihm das Vorjahr, deshalb gilt dort der aus der Erklärung des Vorjahres. Einzelunternehmen haben keinen.
 */
async function ebilanzRahmen(year: number, company: Company): Promise<{ gruendung: string | null; taxonomie: EbilanzTaxonomie }> {
  const angabe = async (y: number) => (await kapgErklaerungAngaben(y)).angaben.gruendung;
  const gruendung = isKapitalgesellschaft(company.rechtsform) ? ((await angabe(year)) ?? (await angabe(year - 1))) : null;
  return { gruendung, taxonomie: ebilanzTaxonomie(year, company.wirtschaftsjahrBeginn, gruendung) };
}

/** Anlagenspiegel des Jahres; bei GmbH und UG mit den steuerlichen Anschaffungskosten der Überleitung */
async function ebilanzAnlagen(year: number, company: Company, ueberleitungen: Awaited<ReturnType<typeof iabAnlagenUeberleitungen>>) {
  const steueranlagen = new Map(ueberleitungen.map((row) => [row.asset.id, row]));
  const anlagen: AnlagenspiegelZeile[] = [];
  for (const asset of await listAssets(year)) {
    const steuer = steueranlagen.get(asset.id);
    const zeile = anlagenspiegelZeile(
      company.kontenrahmen,
      {
        account: asset.account,
        acquisitionDate: asset.acquisitionDate,
        cost: nutztHandelsplan(company.rechtsform) ? (steuer?.steuerlicheAnschaffungskosten ?? asset.cost) : asset.steuerlicheAnschaffungskosten,
        method: asset.method,
        usefulLifeMonths: asset.usefulLifeMonths,
        opening: asset.openingDate && asset.openingBookValue !== null ? { date: asset.openingDate, bookValue: asset.openingBookValue } : null,
        disposalDate: asset.disposalDate,
      },
      steuer?.steuerplan ?? asset.schedule,
      year,
    );
    if (zeile) anlagen.push(zeile);
  }
  return anlagen;
}

/** Werte, BVV und Anlagenspiegel des Jahres und was die Übermittlung hindert */
export async function ebilanzDaten(year: number, company: Company): Promise<{ daten: EbilanzDaten; issues: EbilanzHinweis[]; iabStand: string }> {
  const kontenrahmen = company.kontenrahmen;
  const rows = (await saldenliste(ledgerRange(wirtschaftsjahrEinstellung(company), year), { aufgeloest: true })).filter((r) => r.kontenrahmen === kontenrahmen);
  const einzelunternehmen = isEinzelunternehmen(company.rechtsform);
  const { zuordnung: roh, fehlend } = ebilanzZuordnung(kontenrahmen, rows, einzelunternehmen);
  const zuordnung = einzelunternehmen ? einzelKapitalZuordnung(kontenrahmen, rows, roh) : roh;
  const konto = (account: string) => `${account}${accountName(kontenrahmen, account) ? ` ${accountName(kontenrahmen, account)}` : ""}`;
  const issues: EbilanzHinweis[] = fehlend.map(({ account }) => ({
    tone: "fehler",
    text: account.startsWith("9")
      ? `Konto ${konto(account)} ist nicht ausgeglichen; die E-Bilanz braucht eine vollständige Eröffnung.`
      : `Konto ${konto(account)} hat keine Position in der E-Bilanz; umbuchen oder die E-Bilanz von der Steuerberatung senden lassen.`,
  }));
  const ueberleitungen = nutztHandelsplan(company.rechtsform) ? await iabAnlagenUeberleitungen(year) : [];
  const anlagen = await ebilanzAnlagen(year, company, ueberleitungen);
  const davon = (await ebilanzDavon(year, kontenrahmen)) ?? {};
  const { gruendung, taxonomie } = await ebilanzRahmen(year, company);
  const werte = { ...ebilanzWerte(zuordnung, taxonomie, einzelunternehmen), ...davon, ...(einzelunternehmen ? (await einzelBilanzgewinn(year)).fpl : {}) };
  const bvv = betriebsvermoegen(kontenrahmen, rows, einzelunternehmen);
  const aendern = (position: string, betrag: Cents) => {
    if (betrag !== 0) werte[position] = (werte[position] ?? 0) + betrag;
  };
  for (const { asset, differenz, sonderAfa } of ueberleitungen) {
    const position = ebilanzPosition(kontenrahmen, asset.account, 1);
    const aufwand = ebilanzPosition(kontenrahmen, depreciationAccount(asset.kind, asset.method, kontenrahmen), 1);
    if (!position || !aufwand) throw new EbilanzError("Kontenzuordnung der Anlage im steuerlichen Abschreibungsplan fehlt.");
    aendern(position, differenz.ende);
    aendern(aufwand, differenz.afa - differenz.zugang - sonderAfa);
    aendern("is.netIncome.regular.operatingTC.deprAmort.fixAss.specific.impairment", sonderAfa);
    if (differenz.abgang !== 0) {
      const konto = restbuchwertKonto(kontenrahmen, null, 0);
      const restbuchwert = ebilanzPosition(kontenrahmen, konto, 1);
      if (!restbuchwert) throw new EbilanzError("Kontenzuordnung des Anlagenabgangs im steuerlichen Abschreibungsplan fehlt.");
      aendern(restbuchwert, differenz.abgang);
    }
    aendern("bs.eqLiab.equity.retainedEarnings", differenz.anfang);
    aendern("bs.eqLiab.equity.netIncome", differenz.gewinn);
    bvv.eigenkapitalVorjahr += differenz.anfang;
  }
  return {
    daten: {
      rechtsform: company.rechtsform === "gbr" ? undefined : company.rechtsform,
      einkunftsart: company.einkunftsart ?? undefined,
      beginnMonat: company.wirtschaftsjahrBeginn,
      gruendung,
      taxonomie,
      werte,
      konten: ebilanzKontensalden(zuordnung, (account) => accountName(kontenrahmen, account), taxonomie),
      bvv,
      anlagen,
    },
    issues,
    iabStand: JSON.stringify(
      ueberleitungen
        .flatMap(({ asset, differenz: d, sonderAfa }) => {
          if (!sonderAfa && !d.anfang && !d.zugang && !d.afa && !d.abgang && !d.ende) return [];
          return [[asset.id, d.anfang, d.zugang, d.afa, d.abgang, d.ende, ...(sonderAfa ? [sonderAfa] : [])]];
        })
        .sort(([a], [b]) => String(a).localeCompare(String(b))),
    ),
  };
}

function xmlFor(year: number, company: Company, daten: EbilanzDaten, test: boolean, herstellerId: string, erstellt: string, berichtigt = false): string {
  return buildEbilanzXml({
    year,
    steuernummer13: toElsterSteuernummer(company.steuernummer, company.bundesland!),
    firma: { name: company.name, strasse: company.strasse, plz: company.plz, ort: company.ort, telefon: company.telefon, email: company.email },
    ...daten,
    herstellerId,
    produktVersion: PRODUKT_VERSION,
    test,
    erstellt,
    berichtigt,
  });
}

export async function ebilanzSubmissions(year: number) {
  return (
    db
      .select({
        id: schema.annualSubmissions.id,
        kind: schema.annualSubmissions.kind,
        ok: schema.annualSubmissions.ok,
        aktuell: abgabeNichtErsetzt,
        iabStand: sql<string | null>`${schema.annualSubmissions.figures}->>'iabStand'`,
        correctsId: schema.annualSubmissions.correctsId,
        code: schema.annualSubmissions.code,
        message: schema.annualSubmissions.message,
        transferTicket: schema.annualSubmissions.transferTicket,
        hasPdf: sql<boolean>`${schema.annualSubmissions.protocolPdf} is not null`,
        createdAt: schema.annualSubmissions.createdAt,
      })
      .from(schema.annualSubmissions)
      // Die E-Bilanz kennt hier nur Prüfung, Test und Sendung; ihr Vermerk steht in abschluss_vermerke (#2174). Der Filter
      // bleibt, damit später ergänzte Arten nicht im Verlauf der E-Bilanz auftauchen; er verengt den Typ nicht.
      .where(
        and(
          eq(schema.annualSubmissions.form, "ebilanz"),
          eq(schema.annualSubmissions.year, year),
          inArray(schema.annualSubmissions.kind, ["validate", "test", "send"]),
        ),
      )
      .orderBy(desc(schema.annualSubmissions.createdAt))
  );
}

/** Stand der E-Bilanz eines Jahres für die Abschluss-Seite; null für Einzelunternehmen */
export async function ebilanzOverview(year: number, today: string) {
  const company = await loadCompany();
  if (gewinnermittlungImJahr(company, year) !== "bilanz") return null;
  const rahmen = await ebilanzRahmen(year, company);
  const issues = await ebilanzIssues(year, today, company, rahmen);
  const [history, vermerke] = await Promise.all([ebilanzSubmissions(year), abschlussVermerke(year)]);
  const sent = history.find((h) => h.kind === "send" && h.ok && h.aktuell) ?? null;
  const iabBerichtigung = Boolean(sent?.iabStand && !issues.some((i) => i.tone === "fehler") && sent.iabStand !== (await ebilanzDaten(year, company)).iabStand);
  return {
    taxonomie: rahmen.taxonomie,
    issues,
    history,
    sent,
    iabBerichtigung,
    vermerk: vermerke.ebilanz,
  };
}

/**
 * Alles, was gegen die Übermittlung spricht: Firmendaten, offene Punkte des Abschlusses, Konten ohne Position und
 * Widersprüche, die erst der Baustein findet (Anlagenspiegel gegen Bilanz, Betriebsvermögensvergleich gegen GuV).
 */
async function ebilanzIssues(year: number, today: string, company: Company, rahmen?: { taxonomie: EbilanzTaxonomie }): Promise<EbilanzHinweis[]> {
  const abschluss = await jahresabschluss(year, today);
  const { taxonomie } = rahmen ?? (await ebilanzRahmen(year, company));
  const base: EbilanzHinweis[] = [
    ...companyIssuesWithField(company).map(({ text, feld }) => ({ tone: "fehler" as const, text, companyData: true as const, feld })),
    ...(ericKennt(`Bilanz_${taxonomie}`)
      ? []
      : [
          {
            tone: "fehler" as const,
            // BMF-Schreiben vom 8. Juni 2026; das Plugin bringt erst ERiC 45 mit (ERiC-Releasenotes 45.1, Kap. 3.1.8)
            text: `Für ${year} gilt die HGB-Taxonomie ${taxonomie}, die das installierte ERiC nicht prüfen kann. Unter Einstellungen › ELSTER › ERiC eine Version ab 45 installieren.`,
          },
        ]),
    ...(abschluss.bilanzierend ? abschluss.issues.filter((i) => i.tone === "fehler") : []),
    ...(abschluss.bilanzierend && !abschluss.status
      ? [{ tone: "hinweis" as const, text: `Echt senden lässt sich die E-Bilanz erst, wenn ${year} abgeschlossen ist.` }]
      : []),
    ...((await ebilanzDavon(year, company.kontenrahmen))
      ? []
      : [{ tone: "hinweis" as const, text: "Ohne bestätigte Restlaufzeiten fehlen die Davon-Positionen zu Restlaufzeiten bis und über einem Jahr." }]),
  ];
  if (base.some((i) => i.tone === "fehler")) return base;
  const { daten, issues } = await ebilanzDaten(year, company);
  if (issues.length > 0) return [...base, ...issues];
  try {
    ebilanzPruefen({ year, ...daten });
  } catch (error) {
    if (!(error instanceof EbilanzError)) throw error;
    return [...base, { tone: "fehler", text: error.message }];
  }
  return base;
}

export interface EbilanzSubmitOptions {
  kind: "validate" | "test" | "send";
  pin?: string;
  berichtigung?: boolean;
  herstellerId?: string;
  today: string;
}

/** Prüft oder übermittelt die E-Bilanz über das ELSTER-Gateway; jeder Versuch wird mit XML und Werten gespeichert. */
export function submitEbilanz(actor: string, year: number, client: ElsterClient, options: EbilanzSubmitOptions): Promise<ElsterResult> {
  return uebermitteln(client, {
    sperre: `haben.jahreserklaerung.ebilanz.${year}`,
    vorgang: options.kind,
    herstellerId: options.herstellerId,
    pin: options.pin,
    vorbereiten: async ({ test, herstellerId }) => {
      const company = await loadCompany();
      if (gewinnermittlungImJahr(company, year) !== "bilanz") throw new EbilanzSubmitError("Eine E-Bilanz übermittelt Haben nur für GmbH und UG.");
      const blocking = (await ebilanzIssues(year, options.today, company)).filter((i) => i.tone === "fehler");
      if (blocking.length > 0) throw new EbilanzSubmitError(blocking.map((i) => i.text).join(" "));
      const { daten, iabStand } = await ebilanzDaten(year, company);
      let correctsId: string | null = null;
      if (options.kind === "send" || options.berichtigung) {
        const abschluss = await jahresabschluss(year, options.today);
        if (options.kind === "send" && (!abschluss.bilanzierend || !abschluss.status))
          throw new EbilanzSubmitError(`Das Jahr ${year} ist noch nicht abgeschlossen.`);
        const zuletzt = (await ebilanzSubmissions(year)).find((h) => h.kind === "send" && h.ok && h.aktuell);
        if (options.berichtigung) {
          if (!zuletzt?.iabStand || zuletzt.iabStand === iabStand)
            throw new EbilanzSubmitError("Seit der letzten Abgabe ist keine Änderung durch IAB oder Sonder-AfA in der E-Bilanz nachweisbar.");
          correctsId = zuletzt.id;
        } else if (zuletzt) {
          throw new EbilanzSubmitError("Diese E-Bilanz ist schon übermittelt. Eine berichtigte geht über die Steuerberatung oder das ELSTER-Portal.");
        }
        // Außerhalb von Haben übermittelt (#2174): eine zweite Sendung wäre eine doppelte Abgabe
        if ((await abschlussVermerke(year)).ebilanz) {
          throw new EbilanzSubmitError("Die E-Bilanz ist als außerhalb von Haben übermittelt vermerkt; eine Übermittlung aus Haben ist nicht vorgesehen.");
        }
      }
      return {
        xml: xmlFor(year, company, daten, test, herstellerId, options.today, Boolean(correctsId)),
        daten: { figures: { ...daten, iabStand }, correctsId },
      };
    },
    protokollieren: (result, xml, { figures, correctsId }) =>
      withActor(actor, (tx) =>
        tx.insert(schema.annualSubmissions).values({
          form: "ebilanz",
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
