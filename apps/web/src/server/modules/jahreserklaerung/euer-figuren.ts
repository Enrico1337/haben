import type { Cents, EuerResult, ExpenseCategory, PauschaleArt } from "@haben/core";
import type { AveuerAnlage, EuerFigureKey, EuerFigures } from "@haben/elster";
import type { listAssets } from "../buchhaltung/index.ts";
import { EUER_CATEGORY_FIELDS, PAUSCHALE_FIELDS } from "./euer-feldzuordnung.ts";

/** Verteilt die EÜR von Haben auf die Zeilen der Anlage EÜR. Summen und Gewinn bleiben gleich. */
export function euerFigures(euer: EuerResult): EuerFigures {
  const figures: EuerFigures = {};
  const add = (key: EuerFigureKey, cents: Cents) => {
    if (cents !== 0) figures[key] = (figures[key] ?? 0) + cents;
  };
  for (const line of [...euer.einnahmen, ...euer.ausgaben]) {
    if (line.key.startsWith("ausgabe:")) {
      const category = line.key.slice("ausgabe:".length) as ExpenseCategory;
      add(category in EUER_CATEGORY_FIELDS ? EUER_CATEGORY_FIELDS[category as keyof typeof EUER_CATEGORY_FIELDS] : "uebrige", line.amount);
      continue;
    }
    if (line.key.startsWith("pauschale:")) {
      add(PAUSCHALE_FIELDS[line.key.slice("pauschale:".length) as PauschaleArt], line.amount);
      continue;
    }
    const key = (
      {
        einnahmenKleinunternehmer: "kleinunternehmer",
        einnahmenSteuerpflichtig: "steuerpflichtig",
        einnahmenSteuerfrei: "steuerfrei",
        // Zeile 19 „Veräußerung oder Entnahme von Anlagevermögen“ (E6000801), Entnahme einer Anlage (#1970)
        anlagenabgang: "anlagenabgang",
        privateKfz: "privateKfz",
        sachentnahmen: "sachentnahmen",
        vereinnahmteUst: "vereinnahmteUst",
        ustEntnahmen: "vereinnahmteUst",
        erstatteteUst: "erstatteteUst",
        afa: "afaBeweglich",
        sonderAfa: "sonderAfa",
        gwg: "gwg",
        sammelposten: "sammelposten",
        restbuchwert: "restbuchwert",
        personal: "personal",
        // Zinsen und Zuschläge zu betrieblichen Steuern: übrige unbeschränkt abziehbare Betriebsausgaben, nicht die
        // Schuldzinsen der Zeilen 55 und 56 (die rechnen für § 4 Abs. 4a EStG mit Darlehenszinsen)
        steuerNebenleistungen: "uebrige",
        schuldzinsenAnlage: "schuldzinsenAnlage",
        schuldzinsen: "schuldzinsen",
        vorsteuer: "vorsteuer",
        gezahlteUst: "gezahlteUst",
        // Kursgewinne sind nicht steuerbare Einnahmen, Kursverluste übrige Ausgaben
        kursgewinne: "steuerfrei",
        kursverluste: "uebrige",
        // Nur bei GmbH und UG, die keine Anlage EÜR abgeben (#2650); hier nur, damit jede Zeile ein Feld hat
        sonstigeEinnahmen: "steuerfrei",
        sonstigeAusgaben: "uebrige",
      } as const
    )[line.key as Exclude<EuerResult["einnahmen"][number]["key"], `ausgabe:${string}` | `pauschale:${string}`>];
    add(key, line.amount);
  }
  if (euer.bewirtungNichtAbziehbar !== 0) figures.bewirtungNichtAbziehbar = euer.bewirtungNichtAbziehbar;
  if (euer.geschenkeNichtAbziehbar !== 0) figures.geschenkeNichtAbziehbar = euer.geschenkeNichtAbziehbar;
  if (euer.gewerbesteuerNichtAbziehbar !== 0) figures.gewerbesteuerNichtAbziehbar = euer.gewerbesteuerNichtAbziehbar;
  return figures;
}

/** Die Anlagen der AVEÜR (ohne GWG) aus dem Anlagenverzeichnis des Jahres */
export function aveuerAnlagen(assets: Awaited<ReturnType<typeof listAssets>>): AveuerAnlage[] {
  return assets
    .filter((a) => a.year && a.method !== "gwg")
    .map((a) => ({
      gruppe: a.method === "sammelposten" ? "sammelposten" : a.kind === "kfz" ? "kfz" : a.kind === "buero" ? "buero" : "andere",
      bezeichnung: a.name,
      anschaffung: a.acquisitionDate,
      // ELSTER-Hilfe zur AVEÜR: Anschaffungskosten und Zugänge nach Herabsetzung gemäß § 7g Abs. 2 EStG.
      anschaffungskosten: a.steuerlicheAnschaffungskosten,
      // Zugänge des Jahres stehen wie bei EasyCash&Tax im Buchwert zu Beginn
      buchwertBeginn: a.year!.opening + a.year!.addition,
      afa: a.year!.depreciation,
      sonderAfa: a.year!.specialDepreciation,
      abgang: a.year!.disposal,
      buchwertEnde: a.year!.closing,
      // Antrieb ist bei erfasster Privatnutzung und bei der AfA nach § 7 Abs. 2a EStG bekannt; sonst gilt das Kfz als Verbrenner
      ...(a.kind === "kfz"
        ? { elektro: a.method === "elektro" || (a.privateUse && a.privateUse.vehicle !== "fahrrad" ? a.privateUse.drive !== "verbrenner" : false) }
        : {}),
    }));
}
