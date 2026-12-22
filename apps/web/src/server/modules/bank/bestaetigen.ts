import { withActor } from "../../db/actor.ts";
import { BESTAETIGEN_HOECHSTENS } from "../../../lib/bestaetigen-grenze.ts";
import { listAccounts, ownAccounts } from "./accounts.ts";
import { allocateIn, allocateSplitIn, type Part } from "./allocation.ts";
import { allocateTransferIn } from "./transfers.ts";
import { openItems } from "./offene-posten.ts";
import { type Buchungsoptionen, lockPaymentTargets, lockTransactions } from "./payment-booking.ts";
import { listTransactions } from "./transaction-list.ts";
import { BankError } from "./bank-error.ts";
import { mitHinweisen } from "./umsatzauswahl.ts";

const germanDate = (day: string) => day.split("-").reverse().join(".");

type Zeile = Awaited<ReturnType<typeof mitHinweisen>>[number];

/** Zusätzliche Prüfung je Umsatz am neu berechneten Vorschlag, mit den offenen Posten, aus denen er stammt */
export type NurWenn = (zeile: Zeile | undefined, items: Awaited<ReturnType<typeof openItems>>) => boolean;

/**
 * Bestätigt die Vorschläge der Liste (#1440): bucht je Umsatz genau das, was die Liste als Vorschlag zeigt, über
 * allocateIn, also dieselbe Buchung wie „Zuordnen“ bzw. „Buchen“. Der Vorschlag wird hier neu berechnet und nicht vom
 * Browser übernommen. Alles geschieht in einer Transaktion: Scheitert ein Umsatz, wird nichts gebucht, und die Meldung
 * nennt ihn. Ein Geldtransit bucht beide Seiten (#2856), auch wenn nur eine markiert ist, und ein Paar mit zwei Haken
 * einmal. Zurück kommt die Zahl der gebuchten Umsätze. Mit `nur` (auto-zuordnung.ts) bucht dies nur die Umsätze, die
 * die Prüfung bestehen, und übergeht die übrigen ohne Fehler; `buchung` gibt die Optionen der Zahlung weiter
 * (`Buchungsoptionen`, nur für einen Vorschlag ohne Aufteilung, wie ihn die Automatik bucht).
 */
export async function bestaetigeVorschlaege(
  actor: string,
  transactionIds: readonly string[],
  { nur, buchung }: { nur?: NurWenn; buchung?: Buchungsoptionen } = {},
): Promise<number> {
  const gewaehlt = [...new Set(transactionIds)];
  if (gewaehlt.length === 0) throw new BankError("Kein Umsatz gewählt.");
  if (gewaehlt.length > BESTAETIGEN_HOECHSTENS) throw new BankError(`Höchstens ${BESTAETIGEN_HOECHSTENS} Umsätze auf einmal.`);
  const konten = await listAccounts();
  const rows = await listTransactions(
    konten.map((k) => k.id),
    "alle",
    "",
    undefined,
    undefined,
    gewaehlt,
  );
  const [items, own] = await Promise.all([openItems(), ownAccounts()]);
  const mitVorschlag = await mitHinweisen(rows, items, own, konten);
  const byId = new Map(mitVorschlag.map((row) => [row.id, row]));
  // Die Automatik lässt aus, was ihre Prüfung am frisch berechneten Vorschlag nicht besteht, statt den Lauf abzubrechen
  const ids = nur ? gewaehlt.filter((id) => nur(byId.get(id), items)) : gewaehlt;
  if (ids.length === 0) return 0;
  const name = (row: { counterpartyName: string; bookingDate: string; amount: number }) =>
    `${row.counterpartyName || "ohne Gegenpartei"} vom ${germanDate(row.bookingDate)}`;
  // Erst alles prüfen, dann buchen: Ein Umsatz ohne Vorschlag soll nichts anderes mitreißen
  const vorschlaege = ids.map((id) => {
    const row = byId.get(id);
    if (!row) throw new BankError("Ein gewählter Umsatz ist nicht mehr vorhanden.");
    if (!row.bestaetigung) throw new BankError(`Für den Umsatz ${name(row)} gibt es keinen Vorschlag zum Bestätigen. Es wurde nichts gebucht.`);
    return { row, bestaetigung: row.bestaetigung };
  });
  const ziele = vorschlaege.flatMap(({ row, bestaetigung }) => {
    if ("transfer" in bestaetigung) return [];
    const teile: Part[] = "split" in bestaetigung ? bestaetigung.split.parts : [bestaetigung.input];
    return teile.map((teil) => ({ ...teil, counterpartyIban: row.counterpartyIban }));
  });
  const gegenseiten = vorschlaege.flatMap(({ bestaetigung }) => ("transfer" in bestaetigung ? [bestaetigung.transfer.counterpartId] : []));
  // Jedes Paar einmal, auch wenn beide Seiten markiert sind
  const gebucht = new Set<string>();
  const arbeit = vorschlaege.filter(({ bestaetigung }) => {
    if (!("transfer" in bestaetigung)) return true;
    const { transactionId, counterpartId } = bestaetigung.transfer;
    if (gebucht.has(transactionId) || gebucht.has(counterpartId)) return false;
    gebucht.add(transactionId).add(counterpartId);
    return true;
  });
  await withActor(actor, async (tx) => {
    await lockTransactions(tx, [...ids, ...gegenseiten]);
    await lockPaymentTargets(tx, ziele);
    for (const { row, bestaetigung } of arbeit) {
      try {
        if ("transfer" in bestaetigung) await allocateTransferIn(tx, bestaetigung.transfer);
        else await ("split" in bestaetigung ? allocateSplitIn(tx, bestaetigung.split) : allocateIn(tx, bestaetigung.input, buchung));
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Unbekannter Fehler";
        throw new BankError(`Umsatz ${name(row)}: ${reason} Es wurde nichts gebucht.`);
      }
    }
  });
  return arbeit.reduce((summe, { bestaetigung }) => summe + ("transfer" in bestaetigung ? 2 : 1), 0);
}
