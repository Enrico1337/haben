import { betriebeAktiv, betriebeGruppe, GRUPPE_OHNE_BETRIEB, GRUPPE_OHNE_KOST1, type BetriebeGruppe } from "@haben/core";
import { db, type Db, type Tx } from "../../db/index.ts";
import { betriebJeKennung, listBetriebe, listCostCenters } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { addiere, gruppenBuchungen, guvZeilen, leereSumme } from "./kost1-bericht.ts";

/*
 * Bericht je Betrieb (#484, Stufe 1): Erträge und Aufwendungen nach Buchungsdatum, aus dem Journal. Der Betrieb steht an der
 * KOST1-Kostenstelle, deren Kennung die Buchungszeile trägt; weil er ab dem Anlegen fest ist, bleibt eine frühere Buchung in
 * ihrem Betrieb. Neben den Betrieben stehen KOST1-Kennungen ohne Betrieb (Altbestand aus der Zeit vor dem Einschalten) und Zeilen
 * ohne KOST1, die zum Fallback-Betrieb gehören, aber getrennt ausgewiesen werden. Die Summe aller Gruppen ist das Gesamtergebnis
 * nach Buchungsdatum, nicht der Gewinn der EÜR nach Zufluss; die EÜR je Betrieb folgt mit Stufe 3.
 */

export interface BetriebeZeitraum {
  von: string;
  bis: string;
  gruppe?: BetriebeGruppe;
  seite: number;
}

/** Ertrag, Aufwand und Ergebnis je Betrieb im Zeitraum; mit `gruppe` dazu deren Buchungszeilen */
export async function betriebeBericht({ von, bis, gruppe, seite }: BetriebeZeitraum, q: Db | Tx = db) {
  if (!betriebeAktiv(await loadCompany(q))) return null;
  const [zeilen, kostenstellen, betriebe] = await Promise.all([guvZeilen(von, bis, q), listCostCenters(q), listBetriebe(q)]);
  const kennungen = betriebJeKennung(kostenstellen);
  const fallback = betriebe.find((b) => b.isFallback);
  const summen = new Map<BetriebeGruppe, ReturnType<typeof leereSumme>>(
    [...betriebe.map((b) => b.id), GRUPPE_OHNE_BETRIEB, GRUPPE_OHNE_KOST1].map((g) => [g, leereSumme()]),
  );
  const gesamt = leereSumme();
  const mitZeilen = new Set<BetriebeGruppe>();
  for (const zeile of zeilen) {
    const g = betriebeGruppe(zeile.code, kennungen);
    const summe = summen.get(g)!;
    addiere(summe, zeile.art, zeile.betrag);
    addiere(gesamt, zeile.art, zeile.betrag);
    mitZeilen.add(g);
  }
  const gruppen = [
    ...betriebe.map((b) => ({ gruppe: b.id, name: b.name, isFallback: b.isFallback, hinweis: null as string | null, ...summen.get(b.id)! })),
    // Altbestand zeigt der Bericht nur, wenn er im Zeitraum gebucht ist
    ...(mitZeilen.has(GRUPPE_OHNE_BETRIEB)
      ? [{ gruppe: GRUPPE_OHNE_BETRIEB, name: "KOST1 ohne Betrieb", isFallback: false, hinweis: null, ...summen.get(GRUPPE_OHNE_BETRIEB)! }]
      : []),
    {
      gruppe: GRUPPE_OHNE_KOST1,
      name: "Ohne KOST1",
      isFallback: false,
      hinweis: fallback ? `Gehört zu ${fallback.name}` : null,
      ...summen.get(GRUPPE_OHNE_KOST1)!,
    },
  ];
  if (gruppe === undefined) return { gruppen, gesamt, buchungen: [], weitere: false };
  const passende = zeilen.filter((z) => betriebeGruppe(z.code, kennungen) === gruppe);
  return { gruppen, gesamt, ...(await gruppenBuchungen(von, bis, passende, seite, q)) };
}
