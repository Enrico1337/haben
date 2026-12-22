import { type Cents, type HinzurechnungArt, toElsterSteuernummer } from "@haben/core";
import { type GewStXmlInput, buildEuerXml, buildUstErklaerungXml } from "@haben/elster";
import { ZEHN_TAGE_REGEL } from "../auswertungen/index.ts";
import { PRODUKT_VERSION } from "../elster/index.ts";
import { type loadCompany, versteuerungForYear } from "../stammdaten/index.ts";
import type { AnnualForm, EuerYear } from "./typen.ts";
import type { UstYear } from "./ust-erklaerung.ts";

export type Checked = { company: Awaited<ReturnType<typeof loadCompany>>; data: UstYear | EuerYear };

export function jahresangaben(year: number, company: Checked["company"], test: boolean, herstellerId: string) {
  return {
    year,
    steuernummer13: toElsterSteuernummer(company.steuernummer, company.bundesland!),
    bundesland: company.bundesland!,
    absender: { name: company.name, strasse: company.strasse, plz: company.plz, ort: company.ort },
    herstellerId,
    produktVersion: PRODUKT_VERSION,
    test,
  };
}

/** Die GewSt 1 A fragt nach dem vollen Aufwand je Gruppe, nicht dem daraus berechneten Finanzierungsanteil. */
export function gewstAufwand(gruppen: readonly { art: HinzurechnungArt; brutto: Cents }[]) {
  const h: GewStXmlInput["hinzurechnungen"] = { zinsen: 0, renten: 0, stilleGesellschafter: 0, beweglich: 0, elektro: 0, unbeweglich: 0, rechte: 0 };
  for (const z of gruppen) h[z.art] += z.brutto;
  return h;
}

/** Das XML der Erklärung und die Werte, die mit einem Versuch gespeichert werden */
export async function annualXml(form: AnnualForm, year: number, { company, data }: Checked, test: boolean, herstellerId: string) {
  const common = jahresangaben(year, company, test, herstellerId);
  let xml: string;
  let figures: Record<string, unknown>;
  if (form === "ust") {
    const ust = data as UstYear;
    // Die Erklärung geht im Folgejahr raus; maßgeblich ist die Versteuerung des Jahres, nicht die aktuelle
    xml = buildUstErklaerungXml({ ...common, versteuerung: await versteuerungForYear(year), figures: ust.figures });
    figures = { ...ust.figures, steuer: ust.steuer, abschluss: ust.abschluss };
  } else {
    const euer = data as EuerYear;
    xml = buildEuerXml({
      ...common,
      allgemein: { artDesBetriebs: company.taetigkeit.trim(), einkunftsart: company.einkunftsart! },
      figures: euer.figures,
      anlagen: euer.anlagen,
      tagespauschaleAusschluss: euer.tagespauschaleAusschluss.betrag,
    });
    figures = { ...euer.figures, gewinn: euer.gewinn, anlagen: euer.anlagen, [ZEHN_TAGE_REGEL]: euer.zehnTage };
  }

  return { xml, daten: figures };
}
