import { EXPENSE_CATEGORIES, guvArt, type ExpenseCategory } from "@haben/core";
import type { Db, Tx } from "../../db/index.ts";
import { ohneSphaere, SPHAERE_ANLEGEN } from "../kostenstellen/index.ts";
import type { Company } from "../stammdaten/index.ts";
import type { Belegposition } from "./positionen.ts";

/** Anlagen, Einfuhrumsatzsteuer und Entnahmen stehen auf Bestandskonten. Ein eigenes Konto folgt seiner Kategorie. */
const istErfolg = (rahmen: Company["kontenrahmen"], category: string | null) =>
  category !== null && Object.hasOwn(EXPENSE_CATEGORIES, category) && guvArt(rahmen, EXPENSE_CATEGORIES[category as ExpenseCategory][rahmen]) !== null;

/** Was den Positionen eines Belegs an Sphären fehlt (#3325); null = nichts. In Fremdwährung ohne Kurs zählt der Betrag laut Beleg. */
export async function belegOhneSphaere(
  q: Db | Tx,
  company: Pick<Company, "kontenrahmen" | "rechtsform" | "sphaeren">,
  positionen: readonly Belegposition[],
): Promise<string | null> {
  const erfolg = positionen.flatMap((p, i) =>
    istErfolg(company.kontenrahmen, p.category) && (p.net !== 0 || (p.originalNet ?? 0) !== 0) ? [{ ort: `Position ${i + 1}`, kost1Id: p.kost1Id }] : [],
  );
  const problem = await ohneSphaere(q, company, erfolg);
  return problem && `${problem}; wähle dort eine KOST1 mit Sphäre. ${SPHAERE_ANLEGEN}`;
}
