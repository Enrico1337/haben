import { euerTotals, euerUstUmgliedern, type EuerFigures } from "@haben/elster";
import { iabEuerWerte, jahrespauschaleBetrag, listAssets, pendingLeasedVehicles, tagespauschaleAusschluss } from "../buchhaltung/index.ts";
import {
  euerJeBetrieb,
  lohnZahlungenUmJahreswechsel,
  umsatzsteuerVorjahreUmJahreswechsel,
  vorauszahlungVorjahrHinweis,
  zehnTageKennzeichen,
} from "../auswertungen/index.ts";
import { db } from "../../db/index.ts";
import { privateMovementsJeBetrieb } from "./entnahmen-einlagen.ts";
import { kleinunternehmerAbzuege } from "./euer-ku.ts";
import { aveuerAnlagen, euerFigures } from "./euer-figuren.ts";
import { AnnualError } from "./fehler.ts";
import type { EuerYear } from "./typen.ts";

/*
 * Anlage EÜR eines Betriebs (#484, Stufe 3, euerYear mit Betrieb): Zeilen, Entnahmen und Einlagen, IAB, Pauschalen und AVEÜR des Betriebs
 * (Zuordnung: auswertungen/betriebe-euer.ts). Die Hinweise zum Jahreswechsel gelten für die Firma und stehen bei jedem Betrieb gleich.
 * Kleinunternehmer-Abzüge und gemietete oder geleaste Fahrzeuge gehören zum Rückfall-Betrieb.
 */
export async function euerYearJeBetrieb(year: number, betrieb: string): Promise<EuerYear> {
  const alle = await euerJeBetrieb(year);
  if (!alle) throw new AnnualError("Mehrere Betriebe sind nicht eingeschaltet.");
  const { zuordnung } = alle;
  const eintrag = alle.je.get(betrieb);
  if (!eintrag) throw new AnnualError("Betrieb nicht gefunden.");
  const imBetrieb = (id: string) => (zuordnung.betriebJeAnlage.get(id) ?? zuordnung.rueckfall) === betrieb;
  const rueckfall = betrieb === zuordnung.rueckfall;
  const { euer } = eintrag;
  const [bewegungen, assets, lohnUmJahreswechsel, ustUmJahreswechsel, vorauszahlungHinweis, zehnTage, iab, ausschluss, jahrespauschale, pendingVehicles] =
    await Promise.all([
      privateMovementsJeBetrieb(year, zuordnung),
      listAssets(year),
      lohnZahlungenUmJahreswechsel(year),
      umsatzsteuerVorjahreUmJahreswechsel(year),
      vorauszahlungVorjahrHinweis(year),
      zehnTageKennzeichen(year),
      iabEuerWerte(year, db, betrieb),
      tagespauschaleAusschluss(year, db, betrieb),
      jahrespauschaleBetrag(year, db, betrieb),
      rueckfall ? pendingLeasedVehicles(year) : 0,
    ]);
  const eigene = assets.filter((a) => imBetrieb(a.id));
  const roheFiguren: EuerFigures = { ...euerFigures(euer), ...(bewegungen.get(betrieb) ?? {}), ...iab.figures };
  const kuAbzuege = rueckfall ? await kleinunternehmerAbzuege(year, euer.importKuAbzuege) : undefined;
  if (kuAbzuege !== undefined) roheFiguren.kleinunternehmerAbzuege = kuAbzuege;
  const { figures, umgliederungen } = euerUstUmgliedern(roheFiguren, year);
  return {
    year,
    figures,
    ...euerTotals(figures, ausschluss.betrag),
    tagespauschaleAusschluss: ausschluss,
    jahrespauschale,
    anlagen: aveuerAnlagen(eigene),
    pendingAssets: eigene.filter((a) => a.pending).length,
    pendingVehicles,
    offeneIabPruefungen: iab.offeneIabPruefungen,
    offeneIabReste: iab.offeneIabReste,
    lohnUmJahreswechsel,
    ustUmJahreswechsel,
    vorauszahlungHinweis,
    importHinweise: euer.importHinweise ?? [],
    zehnTage,
    ustUmgliederung: umgliederungen,
  };
}
