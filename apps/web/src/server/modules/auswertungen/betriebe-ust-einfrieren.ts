import type { Cents } from "@haben/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import type { BetriebeUstZahlungen } from "./betriebe-ust-zahlungen.ts";

/*
 * Zahlungen ans Finanzamt je Betrieb nach der Abgabe der Anlage EÜR (#484, Stufe 3). Haben teilt sie beim Lesen nach dem heutigen
 * Journal (betriebe-ust-zahlungen.ts). Jede Abgabe einer Anlage EÜR, übermittelt oder vermerkt, hält deshalb in ihren Werten
 * (annual_submissions.figures, wie ZEHN_TAGE_REGEL) unter UST_ZAHLUNGEN_BETRIEBE fest, wie die Zahlungen verteilt waren, die im Jahr
 * zählen: je Zuordnung der Anteil jedes Betriebs. Gelesen werden diese Anteile statt der Formel, auch wenn eine spätere Buchung die Formel ändert.
 * Das gilt für alle Betriebe, auch wenn nur einer abgibt: Die Anteile einer Zahlung ergeben nur zusammen ihren Betrag.
 * Ohne eingeschaltete Betriebe schreibt Haben den Schlüssel nicht. Abgaben von vor dieser Regel tragen ihn nicht; ihr Jahr bleibt geteilt.
 */

/** Schlüssel in den gespeicherten Werten (annual_submissions.figures) einer Anlage EÜR mit eingeschalteten Betrieben ab #484 */
export const UST_ZAHLUNGEN_BETRIEBE = "ustZahlungenBetriebe";

/** Zuordnung zu Betrieb zu Anteil in Cent */
export type FesteAnteile = Record<string, Record<string, Cents>>;

/** Die Anteile, die eine Abgabe der Anlage EÜR festhält: die der Zahlungen, die im Jahr zählen; Betriebe ohne Anteil fehlen */
export function anteileZumEinfrieren(zahlungen: BetriebeUstZahlungen): FesteAnteile {
  const fest: FesteAnteile = {};
  for (const b of zahlungen.betriebe) {
    for (const z of b.zahlungen) fest[z.id] = { ...fest[z.id], [b.gruppe]: z.anteil };
  }
  return fest;
}

const istAnteil = (wert: unknown): wert is Record<string, number> =>
  typeof wert === "object" && wert !== null && Object.values(wert).every((v) => Number.isSafeInteger(v));

/**
 * Die festen Anteile je Zuordnung aus allen gültigen Abgaben der Anlage EÜR (übermittelt oder vermerkt, erfolgreich), gleich welchen
 * Jahres. Zählt eine Zuordnung in mehreren Abgaben, gilt die älteste; eine Berichtigung rechnet mit den festen Anteilen und hält dieselben fest.
 * Testübermittlungen und Prüfläufe zählen nicht.
 */
export async function eingefroreneAnteile(q: Db | Tx): Promise<Map<string, Map<string, Cents>>> {
  const s = schema.annualSubmissions;
  const rows = await q
    .select({ fest: sql<unknown>`${s.figures} -> ${UST_ZAHLUNGEN_BETRIEBE}` })
    .from(s)
    .where(and(eq(s.form, "euer"), inArray(s.kind, ["send", "vermerk"]), eq(s.ok, true), sql`${s.figures} -> ${UST_ZAHLUNGEN_BETRIEBE} is not null`))
    .orderBy(asc(s.createdAt), asc(s.id));
  const anteile = new Map<string, Map<string, Cents>>();
  for (const { fest } of rows) {
    if (typeof fest !== "object" || fest === null) continue;
    for (const [id, je] of Object.entries(fest)) if (!anteile.has(id) && istAnteil(je)) anteile.set(id, new Map(Object.entries(je)));
  }
  return anteile;
}
