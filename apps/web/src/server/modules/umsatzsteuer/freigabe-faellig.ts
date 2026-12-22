import { eq, sql } from "drizzle-orm";
import { isReadOnly, withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { datumGesperrt, openBooks } from "../buchhaltung/index.ts";
import { type Gesperrt, jahrGeschlossen } from "./freigabe-journal.ts";
import { ausstehend13b, bezahltAmGetrennt } from "./steuer13b-freigabe.ts";
import { fuehrtFreigabe, PARKKONTEN, parkart } from "./vorsteuer-anteile.ts";
import type { PreflightIssue } from "./vat-figures.ts";
import { freigabenAusstehend, freigabenNachholen, privatBezahltAm, vorsteuerAusstehend } from "./vorsteuer-freigabe.ts";
import { kalenderjahrZeitraum, kalenderjahr } from "@haben/core";

/*
 * Freigaben, die auf ihr Jahr warten (#2201): Liegt der Tag einer Umbuchung vom Parkkonto — Vorsteuer aus einem
 * Leistungszeitraum (#693), Steuer nach § 13b (#2181), Teilleistungen je Monat (#2182) — in einem späteren Jahr als heute,
 * bucht Haben sie nicht beim Buchen des Belegs oder beim Nachziehen nach einer Zahlung (spaeteresJahr). Eine Buchung im
 * neuen Jahr sperrte sonst schon im Dezember Kontenrahmen und Versteuerung für das neue Jahr, und nach einem Wechsel zum
 * Jahreswechsel stünde sie im alten Rahmen.
 *
 * Der stündliche Lauf (runDueFreigaben) bucht sie, sobald ihr Tag da ist, datiert auf diesen Tag, nicht auf heute: Lief
 * der Server nicht, holt er sie nach, und die Voranmeldung des Monats stimmt trotzdem. Gebucht wird im dann eingestellten
 * Kontenrahmen; der Stand kann auf dem Parkkonto des alten stehen (ZWISCHENKONTEN, PARKKONTEN). Lässt sich am Tag nicht
 * buchen (datumGesperrt, etwa ein abgeschlossenes Jahr), überspringt er ihn wie das Buchen des Belegs: Die Steuer bleibt
 * dann bis zur Zahlung geparkt. Ein Ereignis an dem Beleg (Zahlung, Aufhebung, Storno) holt eine fällige Freigabe vorher
 * selbst nach (freigabenNachholen).
 *
 * Fällt der Lauf aus (HABEN_SCHEDULER=off auf allen Instanzen, ein Fehler), holt das Öffnen der Voranmeldung die fälligen
 * Freigaben nach (freigabenVorDerVoranmeldung, Entscheidung des Maintainers): Sonst fehlte ihre Steuer dort ohne Hinweis.
 *
 * Was noch aussteht, rechnet Haben aus dem Journal und nicht aus einer Vormerkung: Nach jeder Freigabe ist der Stand an
 * ihrem Tag ausgeglichen (vorsteuerAusstehend, ausstehend13b); übrig bleibt nur, was noch auf sein Jahr wartet.
 */

/** Die Parkkonten beider Kontenrahmen als Liste für `in (…)` */
const PARKKONTEN_SQL = sql.join(
  PARKKONTEN.map((konto) => sql`${konto}`),
  sql`, `,
);

/**
 * Gebuchte, nicht stornierte Belege, deren Belegbuchung Steuer geparkt hat und deren Leistung frühestens am Tag
 * `leistungAb` endet; mit `beginntBis` nur solche, deren Leistung bis dahin begonnen hat (vorher ist kein Tag fällig).
 * Die Gutschrift „erstattet bereits Bezahltes“ (#786) parkt ohne Freigabe und fällt weg.
 */
async function kandidaten(q: Db | Tx, leistungAb: string, beginntBis: string | null): Promise<string[]> {
  const rows = await q.execute<{ id: string }>(sql`
    select d.id from documents d
     where d.status = 'gebucht' and d.document_date is not null and d.gross >= 0 and not d.erstattet_bezahltes
       and coalesce(d.service_to, d.service_from) >= ${leistungAb}::date
       and (${beginntBis}::date is null or coalesce(d.service_from, d.service_to) <= ${beginntBis}::date)
       and not exists (select 1 from document_cancellations c where c.document_id = d.id)
       and exists (select 1 from journal_entries e join journal_lines l on l.entry_id = e.id
                    where e.source_type = 'document' and e.source_id = d.id and e.reverses_id is null
                      and l.account in (${PARKKONTEN_SQL}))
     order by d.document_date, d.id`);
  return [...rows].map((r) => r.id);
}

/**
 * Bucht die Freigaben, deren Tag bis `heute` liegt und die noch ausstehen, je Beleg in einer eigenen Transaktion. Belege
 * mit einer Leistung, die vor dem Vorjahr endete, sieht der Lauf nicht mehr an: Ihre Tage hätte er längst gebucht. Ein
 * Fehler an einem Beleg hält die übrigen nicht auf; er steht in `fehler` und kommt beim nächsten Lauf wieder dran.
 */
export async function runDueFreigaben(heute: string, actor = "system:freigaben"): Promise<{ gebucht: number; fehler: string[] }> {
  let gebucht = 0;
  const fehler: string[] = [];
  for (const id of await kandidaten(db, vorjahrVon(heute), heute)) {
    try {
      // Erst ohne Sperre nachsehen: Die meisten Kandidaten sind längst freigegeben, und der Lauf kommt jede Stunde
      if (!(await steht(id, heute))) continue;
      gebucht += await withActor(actor, async (tx) => {
        // Wie eine Zuordnung (documentBooking): Zwei gleichzeitige Wege dürfen dieselbe Freigabe nicht zweimal buchen
        await tx.select({ id: schema.documents.id }).from(schema.documents).where(eq(schema.documents.id, id)).for("update");
        return await freigabenNachholen(tx, id, await openBooks(tx), heute, await gesperrtIn(tx));
      });
    } catch (error) {
      fehler.push(`Freigabe zu Beleg ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { gebucht, fehler };
}

/** Erster Tag des Vorjahres: Leistungen, die davor endeten, hätte der Lauf längst freigegeben */
const vorjahrVon = (heute: string) => kalenderjahrZeitraum(kalenderjahr(heute) - 1).von;

/** Steht für den Beleg bis `heute` eine Freigabe aus? Ohne Sperre und ohne Buchung */
const steht = (id: string, heute: string) => db.transaction(async (tx) => await freigabenAusstehend(tx, id, heute, await gesperrtIn(tx)));

/** Tage, an denen sich nicht buchen lässt (datumGesperrt), im eingestellten Kontenrahmen */
async function gesperrtIn(tx: Tx): Promise<Gesperrt> {
  const books = await openBooks(tx);
  return async (tag) => (await datumGesperrt(tx, books, tag)) !== null;
}

/**
 * Was an fälligen Freigaben aussteht, als Warnung, ohne zu buchen: für den Lesezugriff der Steuerberatung und die
 * KI-Werkzeuge zur Voranmeldung (Entscheidung von Thomas, #2231: ein Lesewerkzeug bucht nichts).
 */
export async function ausstehendeFreigaben(heute: string): Promise<PreflightIssue[]> {
  let n = 0;
  for (const id of await kandidaten(db, vorjahrVon(heute), heute)) if (await steht(id, heute)) n += 1;
  if (n === 0) return [];
  return [
    {
      tone: "warn",
      text: `${n} fällige ${n === 1 ? "Umbuchung vom Zwischenkonto steht" : "Umbuchungen vom Zwischenkonto stehen"} noch aus; ihre Steuer fehlt in der Voranmeldung, bis der stündliche Lauf sie bucht oder der Inhaber die Voranmeldung öffnet.`,
      link: "/belege",
      belegFilter: "gebucht",
    },
  ];
}

/**
 * Vor dem Anzeigen der Voranmeldung und ihres Abgleichs: fällige Freigaben nachholen, falls der stündliche Lauf ausfiel,
 * wie er datiert auf ihren Tag. Was sich nicht buchen ließ, kommt als Meldung in die Vorprüfung. Mit Lesezugriff
 * (Steuerberatung) bucht Haben nichts, sondern warnt, was aussteht. `lauf` nur für Tests.
 */
export async function freigabenVorDerVoranmeldung(heute: string, lauf = runDueFreigaben): Promise<PreflightIssue[]> {
  if (isReadOnly()) return ausstehendeFreigaben(heute);
  const { fehler } = await lauf(heute);
  return fehler.map((text) => ({
    tone: "warn",
    text: `Eine fällige Umbuchung vom Zwischenkonto ließ sich nicht buchen (${text}); ihre Steuer fehlt in der Voranmeldung.`,
    link: "/belege",
    belegFilter: "gebucht",
  }));
}

/**
 * Umbuchungen vom Parkkonto, deren Tag im Zeitraum `[von, bis)` liegt, aber erst nach `heute`: Der Lauf bucht sie an
 * ihrem Tag (#2201), bis dahin fehlt ihre Steuer in den Kennzahlen eines künftigen Zeitraums, obwohl der Beleg schon
 * dorthin gehört. Als Hinweis in der Vorprüfung, damit eine Kennzahl ohne sie nicht falsch wirkt.
 */
export async function kuenftigeFreigaben(von: string, bis: string, heute: string): Promise<PreflightIssue[]> {
  if (bis <= heute) return [];
  const imZeitraum = (tag: string) => tag > heute && tag >= von && tag < bis;
  const n = await db.transaction(async (tx) => {
    const gesperrt: Gesperrt = (tag) => jahrGeschlossen(tx, tag);
    let anzahl = 0;
    for (const id of await kandidaten(tx, von, null)) {
      const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id));
      if (!doc || !(await fuehrtFreigabe(tx, id))) continue;
      const wartet =
        (await parkart(tx, id)) === "13b"
          ? (await ausstehend13b(tx, doc, null, gesperrt, bezahltAmGetrennt(doc))).some((o) => imZeitraum(o.tag))
          : await vorsteuerAusstehend(tx, doc, null, gesperrt, privatBezahltAm(doc)).then(
              (offen) => offen !== null && imZeitraum(offen.tag) && offen.anteile.some((a) => a.tax !== 0),
            );
      if (wartet) anzahl += 1;
    }
    return anzahl;
  });
  if (n === 0) return [];
  return [
    {
      tone: "info",
      text: `${n === 1 ? "Ein Beleg wartet" : `${n} Belege warten`} auf die Umbuchung vom Zwischenkonto an einem Tag in diesem Zeitraum; Haben bucht sie an diesem Tag, bis dahin fehlt ihre Steuer in den Kennzahlen.`,
      link: "/belege",
      belegFilter: "gebucht",
    },
  ];
}

/**
 * Belege, deren Vorsteuer noch auf eine Freigabe an einem Tag ab `ab` wartet, als „Lieferant · Nummer“: Vorsteuer aus
 * #693 und der abziehbare Teil der Steuer nach § 13b. Solange es sie gibt, lässt sich Kleinunternehmer nicht einschalten
 * (settings-guard.ts): Die Vorsteuer wird erst mit der Freigabe abziehbar, als Kleinunternehmer entfiele der Abzug.
 */
export async function wartendeVorsteuer(tx: Tx, ab: string): Promise<string[]> {
  const belege: string[] = [];
  const gesperrt: Gesperrt = (tag) => jahrGeschlossen(tx, tag);
  for (const id of await kandidaten(tx, ab, null)) {
    const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id));
    if (!doc || !(await fuehrtFreigabe(tx, id))) continue;
    let wartet: boolean;
    if ((await parkart(tx, id)) === "13b") {
      wartet = (await ausstehend13b(tx, doc, null, gesperrt, bezahltAmGetrennt(doc))).some((o) => o.tag >= ab && o.teil.abziehbar !== 0);
    } else {
      const offen = await vorsteuerAusstehend(tx, doc, null, gesperrt, privatBezahltAm(doc));
      wartet = offen !== null && offen.tag >= ab && offen.anteile.some((a) => a.tax !== 0);
    }
    if (wartet) belege.push(`${doc.supplierName || "Beleg"} · ${doc.invoiceNumber || doc.filename}`);
  }
  return belege;
}

/**
 * Vor dem Anteil eines Ausgleichs an einem Beleg nach § 13b (bank/vorsteuer-ausgleich.ts): Freigaben bis `bis` (Ende des
 * Monats des Ausgleichs), die noch auf ihr Jahr warten, zuerst zu ihrem Tag. Sonst zöge der Ausgleich ihren Teil in seinen
 * eigenen Monat, obwohl die Steuer schon mit Ablauf des Monats der Leistung entstanden ist (§ 13b Abs. 1 UStG).
 */
export async function faelligeFreigabenNachholen(tx: Tx, documentId: string, bis: string): Promise<number> {
  return await freigabenNachholen(tx, documentId, await openBooks(tx), bis, (tag) => jahrGeschlossen(tx, tag));
}
