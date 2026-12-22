import { beitragsTeile, kalenderjahr, kalenderjahrZeitraum, type EuerAusJournal } from "@haben/core";
import type { Db, Tx } from "../../db/index.ts";
import { euerAusJournal } from "./euer-journal.ts";
import type { EuerBeitraege } from "./euer-journal-buchungen.ts";
import { euerAusDemJournal } from "./euer-quelle.ts";
import { euerAbschlussDifferenzen, euerBeitragszeilen, euerZeilenart, type EuerSummenzeile } from "./kostenstellen-euer-summen.ts";

type Quelle = Parameters<EuerBeitraege>[0];

export interface KostenstellenEuerZeile extends EuerSummenzeile {
  buchungId: string | null;
  datum: string | null;
  buchungsdatum: string | null;
  text: string;
  konto: string | null;
  code: string | null;
  belegId: string | null;
}

/** Verwendet die gerundeten Beträge der EÜR. Nur der Kontennachweis gibt eine belegte KOST-Zuordnung vor. */
function beitragJeKostenstelle(quelle: Quelle, beitrag: EuerAusJournal, dimension: "kost1" | "kost2", zeilen: KostenstellenEuerZeile[]) {
  const grundlage = {
    buchungId: quelle.sourceType === "verrechnung" ? null : quelle.id,
    datum: quelle.date,
    buchungsdatum: quelle.buchungsdatum ?? quelle.date,
    text: quelle.sourceType === "verrechnung" ? "Verrechnung" : (quelle.beschreibung ?? ""),
    belegId: quelle.sourceType === "verrechnung" ? quelle.documentId : null,
  };
  for (const teil of beitragsTeile(beitrag)) {
    zeilen.push({ ...grundlage, key: teil.key, art: euerZeilenart(teil.key), betrag: teil.betrag, konto: teil.konto, code: teil[dimension] });
  }
}

/**
 * Das wirksame Datum kommt aus derselben EÜR wie die Beträge (§ 11 EStG, https://www.gesetze-im-internet.de/estg/__11.html).
 * Der Jahresabgleich ergänzt nur EÜR-Beträge ohne den einzelnen Zahlungsbezug.
 */
export async function kostenstellenEuer(von: string, bis: string, dimension: "kost1" | "kost2", q: Db | Tx) {
  const jahr = kalenderjahr(von);
  const zeilen: KostenstellenEuerZeile[] = [];
  const journal = await euerAusJournal(
    jahr,
    q,
    false,
    (quelle, beitrag) => {
      if (quelle.date >= von && quelle.date <= bis) beitragJeKostenstelle(quelle, beitrag, dimension, zeilen);
    },
    true,
  );
  // Kalenderjahr: Die EÜR gibt es nur ohne Bilanz, eine GmbH oder UG bilanziert immer (#2880)
  const ganzesJahr = kalenderjahrZeitraum(jahr);
  if (von === ganzesJahr.von && bis === ganzesJahr.bis) {
    const ergebnis = await euerAusDemJournal(jahr, q, { journal });
    for (const zeile of euerAbschlussDifferenzen(euerBeitragszeilen(journal.summe), ergebnis)) {
      zeilen.push({ ...zeile, buchungId: null, datum: null, buchungsdatum: null, text: "EÜR-Jahreswert", konto: null, code: null, belegId: null });
    }
  }
  return zeilen;
}
