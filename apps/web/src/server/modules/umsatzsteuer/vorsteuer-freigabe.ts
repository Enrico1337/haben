import { leistungNichtAusgefuehrt, leistungsdatum, vorsteuerAusgleichPosting, type TaxShare } from "@haben/core";
import { eq, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { anteilZumRechnungsdatum, belegTotals, customRateOf, fuehrtFreigabe, parkart, satzZumSchluessel, ZWISCHENKONTEN } from "./vorsteuer-anteile.ts";
import { post } from "../buchhaltung/index.ts";
import { vorsteuerKost1 } from "./vorsteuer-kost1.ts";
import { type Books, freigabeUmkehren, type Gesperrt, jahrGeschlossen, offeneFreigaben, spaeteresJahr } from "./freigabe-journal.ts";
import type { Beleg13b } from "./steuer13b-anteil.ts";
import { ausstehend13b, bezahltAmGetrennt, freigabe13bAmAusfuehrung, freigabe13bNachziehen, nachholen13b } from "./steuer13b-freigabe.ts";

/*
 * Vorsteuer aus einem Leistungszeitraum, der beim Buchen noch nicht ausgeführt war (#693): Sie liegt auf dem
 * Zwischenkonto (SKR03 1548, SKR04 1434) und gehört in den Monat der Ausführung, nicht in den der Zahlung. Wer auf Ziel
 * zahlt, bekäme sie sonst erst im Folgejahr — bei Zahlungsziel Januar ginge die Vorsteuer des Vorjahres an der
 * Voranmeldung vorbei, obwohl § 15 Abs. 1 Satz 1 Nr. 1 UStG mit Leistung und Rechnung erfüllt ist.
 *
 * Deshalb schreibt Haben beim Buchen eine zweite Buchung mit dem Datum der Ausführung; sie zieht die Vorsteuer vom
 * Zwischenkonto auf das Vorsteuerkonto, und Kz 66 sieht sie in diesem Monat. Eine Zahlung nach der Ausführung bucht
 * dann nur noch Verbindlichkeit gegen Bank: Der Ausgleich (vorsteuer-ausgleich.ts) findet nichts mehr vor, weil er das
 * Journal liest.
 *
 * Wird vor der Ausführung gezahlt, ist der bezahlte Anteil schon mit der Zahlung abziehbar: § 15 Abs. 1 Satz 1 Nr. 1
 * Satz 3 UStG verlangt Rechnung und Zahlung, nicht die Ausführung (UStAE 15.3 Abs. 1 Satz 2), frühestens also zum
 * Rechnungsdatum. Weil die vorausdatierte Freigabe dann schon im Journal steht, wird sie beim Ereignis nachgezogen
 * (freigabeNachziehen): Die Zahlung hebt sie auf, ihr Anteil wird an ihrem eigenen Tag frei (bei Zahlung vor dem
 * Rechnungsdatum mit einer eigenen Freigabe zum Rechnungsdatum), und der Rest wird wieder zum Ausführungsdatum
 * festgeschrieben. Dasselbe gilt für Aufhebung, Verrechnung und Ausbuchung. So steht keine Steuer zweimal in der
 * Voranmeldung, und das Zwischenkonto endet bei null.
 *
 * Nicht hierher gehören Gutschriften, die bereits Bezahltes erstatten (#786, § 17 Abs. 1 UStG): Ihre Minderung hängt am
 * Ausgleich, nicht an der Ausführung. § 13b aus dem Drittland, innergemeinschaftlicher Erwerb und Einfuhrumsatzsteuer
 * haben ihren eigenen Zeitpunkt; vorsteuerWartetAufAusfuehrung (@haben/core) lässt sie deshalb schon nicht auf das
 * Zwischenkonto. § 13b Abs. 1 mit Leistung nach dem Belegmonat parkt Steuer und Vorsteuer zusammen (#2181); dessen
 * Freigabe steht in steuer13b-freigabe.ts, die öffentlichen Funktionen hier geben dorthin ab.
 *
 * Liegt der Tag der Ausführung in einem späteren Jahr als heute, bucht keiner dieser Wege die Freigabe (#2201,
 * spaeteresJahr); der stündliche Lauf bucht sie an ihrem Tag (freigabe-faellig.ts). Ein Ereignis danach, bevor der Lauf
 * sie gebucht hat, holt sie zuerst zu ihrem Tag nach.
 */

/**
 * Was zu diesem Beleg noch auf dem Zwischenkonto steht, je Steuersatz, mit dem Vorzeichen der Buchung: bei einer
 * Rechnung positiv (Soll), bei einer Gutschrift negativ. Gelesen wird das ganze Journal des Belegs — Buchung,
 * Zuordnungen, Verrechnungen, Ausbuchungen samt Skonto und die Freigaben selbst. Der Saldo ist die Wahrheit über das, was noch
 * wartet; er stimmt auch nach einer Aufhebung oder einem Wechsel des Kontenrahmens.
 *
 * Nicht dasselbe wie bisherUmgebucht (vorsteuer-anteile.ts): Hier zählen die Buchung des Belegs, jedes Skonto und
 * alle Freigaben mit, die Bemessungsgrundlage trägt das Vorzeichen von Soll und Haben, und Sätze ohne Steuer fallen weg.
 * Das ergibt, was noch freizugeben ist; dort, was die Ausgleiche schon gezogen haben. Ein Parameter für beides hätte
 * drei Schalter und eine andere Rechnung der Grundlage, deshalb sind es zwei Abfragen.
 *
 * Mit `bis` nur die Buchungen bis zu diesem Tag: der Stand am Tag der Ausführung, ohne das, was ein späteres Ereignis
 * (etwa eine Aufhebung) wieder auf das Zwischenkonto gelegt hat; das gibt freigabeNachziehen an dessen eigenem Tag frei.
 */
async function zwischenkontoSaldo(tx: Tx, documentId: string, bis: string | null = null): Promise<TaxShare[]> {
  const rows = await tx.execute<{ tax_code: string | null; bewegt: number; basis: number }>(sql`
    select l.tax_code,
           sum(l.debit - l.credit)::bigint as bewegt,
           sum(case when l.debit <> 0 then coalesce(l.basis, 0) else -coalesce(l.basis, 0) end)::bigint as basis
      from journal_lines l
      join journal_entries e on e.id = l.entry_id
     where (l.account = ${ZWISCHENKONTEN[0]!} or l.account = ${ZWISCHENKONTEN[1]!})
       and ((e.source_type = 'document' and e.source_id = ${documentId})
         or (e.source_type = 'allocation' and e.source_id in (select id from allocations where document_id = ${documentId}))
         or (e.source_type = 'freigabe' and e.source_id = ${documentId})
         or (e.source_type = 'verrechnung' and e.source_id in (select id from document_settlements where document_id = ${documentId}))
         -- Auch Skonto: Es schreibt seinen Anteil vom Zwischenkonto ab, und die Freigabe darf ihn nicht noch einmal ziehen
         or (e.source_type = 'ausbuchung' and e.source_id in (select id from write_offs where document_id = ${documentId})))
       and (${bis}::date is null or e.date <= ${bis}::date)
     group by l.tax_code`);
  const customRate = await customRateOf(tx, documentId);
  return [...rows].flatMap((r) => {
    const rate = satzZumSchluessel(r.tax_code, customRate);
    const tax = Number(r.bewegt);
    return rate === null || tax === 0 ? [] : [{ rate, base: Number(r.basis), tax }];
  });
}

/** Beleg, wie ihn eine Freigabe für Text und Quelle braucht */
interface FreigabeBeleg {
  id: string;
  invoiceNumber: string | null;
  supplierName: string | null;
}

/**
 * Bucht eine Freigabe vom Zwischenkonto auf die Vorsteuer. `anteile` mit dem Vorzeichen des Ausgleichs: negativ heißt
 * frei, die Buchung geht dann Haben Zwischenkonto, Soll Vorsteuer. Ob ihr Tag schon gebucht werden darf, prüft der
 * Aufrufer: Eine Freigabe zur Ausführung in einem späteren Jahr wartet (#2201), eine am Tag eines Ereignisses nicht, denn
 * das Ereignis selbst steht schon in seinem Jahr.
 */
async function freigabeBuchen(tx: Tx, books: Books, doc: FreigabeBeleg, date: string, anteile: TaxShare[], zumRechnungsdatum = false) {
  return await post(tx, books, {
    date,
    description: `Vorsteuer aus Leistungszeitraum${zumRechnungsdatum ? " zum Rechnungsdatum" : ""}: ${doc.supplierName ?? "Beleg"}${doc.invoiceNumber ? ` · ${doc.invoiceNumber}` : ""}`,
    sourceType: "freigabe",
    sourceId: doc.id,
    // Je KOST1 nach dem Stand des Zwischenkontos (#484)
    lines: vorsteuerAusgleichPosting(anteile, books.kontenrahmen, await vorsteuerKost1(tx, doc.id, anteile, date)),
  });
}

/** Der Stand des Zwischenkontos als Freigabe: umgekehrte Richtung des Parkens */
const alsFreigabe = (stand: TaxShare[]): TaxShare[] => stand.map((a) => ({ rate: a.rate, base: -a.base, tax: -a.tax }));

/**
 * „Bezahlt am“ für den Vorsteuer-Pfad (#3625): nur bei privat bezahlt mit Angabe; bar bezahlte und privat ohne Angabe
 * geben null, damit ihre Vorsteuer wie bisher am Tag der Ausführung frei wird (die Barzahlung steht am Kassenbuch, nicht
 * am Belegdatum)
 */
export const privatBezahltAm = (doc: { payment: string; paidAt?: string | null }): string | null => (doc.payment === "privat" ? (doc.paidAt ?? null) : null);

/**
 * Tag, an dem die geparkte Vorsteuer dieses Belegs abziehbar wird: die Ausführung, mit „Bezahlt am“ davor (#3625) der Tag
 * der Zahlung, frühestens der der Rechnung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG, UStAE 15.3 Abs. 1 Satz 2). Die privat
 * bezahlte Rechnung ist an diesem Tag bezahlt, auch wenn die Leistung erst später ausgeführt ist.
 */
function vorsteuerFreigabetag(doc: Beleg13b, bezahltAm: string | null): string {
  const am = leistungsdatum({ belegdatum: doc.documentDate!, leistungVon: doc.serviceFrom, leistungBis: doc.serviceTo });
  if (bezahltAm === null || bezahltAm >= am) return am;
  return bezahltAm > doc.documentDate! ? bezahltAm : doc.documentDate!;
}

/**
 * Was zur Ausführung noch freizugeben ist, wenn ihr Tag bis `bis` liegt: der Stand des Zwischenkontos an diesem Tag. Null
 * ohne Leistung nach dem Belegdatum, an einem gesperrten Tag (abgeschlossenes Jahr: dann bleibt es beim Ausgleich mit der
 * Zahlung) und wenn nichts mehr wartet. Nach der Freigabe zum Ausführungsdatum ist der Stand dort null, und daran ändert
 * sich nachträglich nichts (Aufhebungen wirken an ihrem Tag, #782); übrig bleibt also nur eine Freigabe, die auf ihr
 * Jahr wartet (#2201). Bucht nichts; die Gutschrift „erstattet bereits Bezahltes“ (#786) schließt der Aufrufer aus.
 * `bezahltAm`: bei privat bezahlt mit „Bezahlt am“ der Tag der Zahlung, sonst null (siehe vorsteuerFreigabetag).
 */
export async function vorsteuerAusstehend(
  tx: Tx,
  doc: Beleg13b,
  bis: string | null,
  gesperrt: Gesperrt,
  bezahltAm: string | null = null,
): Promise<{ tag: string; anteile: TaxShare[] } | null> {
  if (!doc.documentDate) return null;
  const angabe = { belegdatum: doc.documentDate, leistungVon: doc.serviceFrom, leistungBis: doc.serviceTo };
  if (!leistungNichtAusgefuehrt(angabe)) return null;
  const am = vorsteuerFreigabetag(doc, bezahltAm);
  if ((bis !== null && am > bis) || (await gesperrt(am))) return null;
  const stand = await zwischenkontoSaldo(tx, doc.id, am);
  return stand.length === 0 ? null : { tag: am, anteile: alsFreigabe(stand) };
}

/** Bucht die ausstehende Freigabe zur Ausführung (vorsteuerAusstehend); ein Tag in einem späteren Jahr wartet */
export async function vorsteuerNachholen(
  tx: Tx,
  doc: Beleg13b,
  books: Books,
  bis: string | null,
  gesperrt: Gesperrt,
  bezahltAm: string | null = null,
): Promise<string | null> {
  const offen = await vorsteuerAusstehend(tx, doc, bis, gesperrt, bezahltAm);
  return offen && !spaeteresJahr(offen.tag) ? await freigabeBuchen(tx, books, doc, offen.tag, offen.anteile) : null;
}

/**
 * Gibt die beim Buchen geparkte Vorsteuer im Monat der Ausführung frei. Liefert die ID der Buchung oder null, wenn es
 * nichts freizugeben gibt: keine Leistung nach dem Belegdatum, keine Steuer auf dem Zwischenkonto, schon freigegeben,
 * das Jahr der Ausführung ist abgeschlossen (dann bleibt es beim Ausgleich mit der Zahlung) oder ihr Tag liegt in einem
 * späteren Jahr (dann bucht sie der stündliche Lauf, #2201). Die geparkte Steuer nach § 13b gibt steuer13b-freigabe.ts
 * frei, auch mit Teilleistungen je Monat bei einer Rechnung nach der Leistung (#2182); `bezahltAm` gilt nur dort (bar oder
 * privat getrennt bezahlt).
 */
export async function freigabeAmAusfuehrung(tx: Tx, doc: Beleg13b, books: Books, bezahltAm: string | null = null): Promise<string | null> {
  if (!doc.documentDate) return null;
  // Zuerst die Buchung selbst: Mit Teilleistungen je Monat parkt § 13b auch bei einer Rechnung nach der Leistung
  if ((await parkart(tx, doc.id)) === "13b") return await freigabe13bAmAusfuehrung(tx, doc, books, bezahltAm);
  // Abgeschlossenes Jahr: Dann bleibt es beim Ausgleich mit der Zahlung, statt die Buchung des Belegs scheitern zu
  // lassen. Nur dieser eine Fall wird vorher geprüft; ein LedgerError kann auch vom Wechsel des Kontenrahmens oder von
  // geänderten Firmendaten kommen, und der darf nicht stillschweigend eine Buchung verschlucken.
  return await vorsteuerNachholen(tx, doc, books, null, (tag) => jahrGeschlossen(tx, tag), bezahltAm);
}

/**
 * Dreht die Freigaben beim Storno eines Belegs zurück. Am Tag des Stornos, aber nie vor der Freigabe selbst: Eine
 * Freigabe, die erst mit der Ausführung fällig wäre, wird in ihrem eigenen Monat aufgehoben, damit dort keine Minderung
 * ohne Gegenstück entsteht. Wartet eine Freigabe bis zum Tag des Stornos noch auf den stündlichen Lauf (#2201), wird sie
 * vorher zu ihrem Tag gebucht: Bis zum Storno stand der Beleg, und seine Vorsteuer gehörte in den Monat der Ausführung.
 */
export async function freigabeStornieren(tx: Tx, books: Books, documentId: string, stornoAm: string): Promise<number> {
  await freigabenNachholen(tx, documentId, books, stornoAm, (tag) => jahrGeschlossen(tx, tag));
  let anzahl = 0;
  for (const freigabe of await offeneFreigaben(tx, documentId)) {
    await freigabeUmkehren(tx, books, documentId, freigabe, freigabe.date > stornoAm ? freigabe.date : stornoAm);
    anzahl += 1;
  }
  return anzahl;
}

/**
 * Zieht die Freigabe nach einer Zahlung oder deren Aufhebung nach: Eine Zahlung vor
 * der Ausführung nimmt die vorausdatierte Freigabe zurück, gibt ihren Anteil an ihrem eigenen Tag frei (das bucht
 * vorsteuer-ausgleich.ts in der Zeile der Zuordnung) und schreibt den Rest wieder zum Ausführungsdatum fest. Das hängt
 * nicht am stündlichen Lauf (freigabe-faellig.ts): Der bucht nur, was auf sein Jahr wartet (#2201), datiert auf dessen
 * Tag, damit die Voranmeldung nicht davon abhängt, wann er gelaufen ist.
 *
 * Hat sich am Stand nichts geändert — etwa eine Zahlung nach der Ausführung —, bleibt die Freigabe stehen und es
 * entstehen keine Buchungen. Ohne Freigabe (Gutschrift „erstattet bereits Bezahltes“, abgeschlossenes Jahr) passiert
 * nichts; dann bleibt es beim Ausgleich mit der Zahlung.
 *
 * `datum` ist der Tag des Ereignisses (Zahlung, Aufhebung, Verrechnung, Ausbuchung). Liegt er an oder nach der
 * Ausführung, ist die Vorsteuer mit Leistung und Rechnung abziehbar und das Ereignis ändert daran nichts mehr: Was es
 * auf das Zwischenkonto zurücklegt, wird am selben Tag wieder frei. Der Monat der Ausführung bleibt unberührt, er kann
 * schon gemeldet sein.
 */
export async function freigabeNachziehen(tx: Tx, documentId: string, books: Books, datum: string): Promise<boolean> {
  const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, documentId));
  if (!doc?.documentDate) return false;
  if ((await parkart(tx, doc.id)) === "13b") return await freigabe13bNachziehen(tx, doc, books, datum);
  const angabe = { belegdatum: doc.documentDate, leistungVon: doc.serviceFrom, leistungBis: doc.serviceTo };
  if (!leistungNichtAusgefuehrt(angabe)) return false;
  const am = leistungsdatum(angabe);
  // Nur Belege mit Freigabe zum Leistungsdatum, auch einer wartenden; die Gutschrift nach § 17 Abs. 1 UStG hat keine
  if (!(await fuehrtFreigabe(tx, doc.id))) return false;

  // Nach der Ausführung: zuerst eine Freigabe, die noch auf den stündlichen Lauf wartet (#2201), zu ihrem Tag; dann den
  // zurückgelegten Stand am Tag des Ereignisses freigeben, nichts rückwirkend. Ist er null, deckt die Freigabe zum
  // Ausführungsdatum den Rest schon genau — es entstehen keine Buchungen ohne Anlass.
  if (datum >= am) {
    await vorsteuerNachholen(tx, doc, books, datum, (tag) => jahrGeschlossen(tx, tag));
    const stand = await zwischenkontoSaldo(tx, doc.id);
    if (stand.length === 0) return true;
    await freigabeBuchen(tx, books, doc, datum, alsFreigabe(stand));
    return true;
  }

  // 1. Die Freigaben zum Ausführungsdatum zurücknehmen, in ihrem eigenen Monat: Sie deckten den Stand von vor diesem
  //    Ereignis. Rückwirkend gemindert wird dabei nichts — Aufhebung und neue Freigabe stehen am selben Tag. Die Freigaben
  //    zum Rechnungsdatum (früher datiert) bleiben stehen; ihr Monat kann schon gemeldet sein. Ebenso eine Freigabe nach
  //    der Ausführung: Ein Ereignis nach ihr (etwa eine Aufhebung) hat sie an seinem Tag gebucht, sie gleicht dessen
  //    Umbuchung im selben Monat aus und bleibt dort (#2202, wie bei § 13b in steuer13b-freigabe.ts)
  for (const freigabe of await offeneFreigaben(tx, doc.id)) {
    if (freigabe.date === am) await freigabeUmkehren(tx, books, doc.id, freigabe, freigabe.date);
  }

  // 2. Vorkasse vor dem Rechnungsdatum: Der Ausgleich hat nichts gezogen, weil die Rechnung noch nicht vorlag
  //    (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG, UStAE 15.3 Abs. 1 Satz 2). Der bezahlte Anteil wird deshalb mit eigener
  //    Freigabe zum Rechnungsdatum abziehbar. Ändert ein späteres Ereignis diesen Anteil (Aufhebung, weitere Vorkasse),
  //    bucht es nur den Unterschied, an seinem eigenen Tag, frühestens zum Rechnungsdatum: Eine Aufhebung wirkt an ihrem
  //    Tag (#782) und ändert keinen schon gemeldeten Monat.
  const tag = datum > doc.documentDate ? datum : doc.documentDate;
  if (!(await jahrGeschlossen(tx, tag))) {
    const unterschied = await anteilZumRechnungsdatum(tx, doc, await belegTotals(tx, doc), tag);
    // Wie vorsteuerAusgleichPosting: Sätze ohne Steuer (0 %) ergeben keine Buchungszeile (#2026)
    if (unterschied.some((a) => a.rate !== 0 && a.tax !== 0)) {
      await freigabeBuchen(tx, books, doc, tag, unterschied, true);
    }
  }

  // 3. Was jetzt wartet, wieder zum Ausführungsdatum freigeben (liegt es in einem späteren Jahr, später im Lauf)
  const rest = await zwischenkontoSaldo(tx, doc.id);
  if (rest.length === 0 || spaeteresJahr(am)) return true;
  if (await jahrGeschlossen(tx, am)) return true;

  await freigabeBuchen(tx, books, doc, am, alsFreigabe(rest));
  return true;
}

/**
 * Bucht die Freigaben dieses Belegs, deren Tag bis `bis` liegt und die noch ausstehen: vor allem die, die auf ihr Jahr
 * gewartet haben (#2201). Für die Vorsteuer aus #693 und die Steuer nach § 13b (#2181, #2182); nichts bei Belegen, die
 * ihre Steuer nicht über Freigaben führen (fuehrtFreigabe). Ein Tag in einem späteren Jahr als heute wartet weiter.
 * Liefert die Zahl der Buchungen.
 */
export async function freigabenNachholen(tx: Tx, documentId: string, books: Books, bis: string, gesperrt: Gesperrt): Promise<number> {
  const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, documentId));
  if (!doc?.documentDate || !(await fuehrtFreigabe(tx, doc.id))) return 0;
  if ((await parkart(tx, doc.id)) === "13b") return (await nachholen13b(tx, doc, books, bis, gesperrt, bezahltAmGetrennt(doc))).length;
  return (await vorsteuerNachholen(tx, doc, books, bis, gesperrt, privatBezahltAm(doc))) ? 1 : 0;
}

/** Würde freigabenNachholen für diesen Beleg bis `bis` jetzt etwas buchen? Bucht nichts, sperrt nichts */
export async function freigabenAusstehend(tx: Tx, documentId: string, bis: string, gesperrt: Gesperrt): Promise<boolean> {
  const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, documentId));
  if (!doc?.documentDate || !(await fuehrtFreigabe(tx, doc.id))) return false;
  if ((await parkart(tx, doc.id)) === "13b") return (await ausstehend13b(tx, doc, bis, gesperrt, bezahltAmGetrennt(doc))).some((o) => !spaeteresJahr(o.tag));
  const offen = await vorsteuerAusstehend(tx, doc, bis, gesperrt, privatBezahltAm(doc));
  return offen !== null && !spaeteresJahr(offen.tag);
}
