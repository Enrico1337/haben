import {
  auslandsSaetze,
  entfernungspauschale,
  fahrtKilometergeld,
  fahrzeugLabel,
  homeofficeSatz,
  jahrespauschaleArbeitszimmer,
  jahrespauschaleNochNicht,
  kalenderjahr,
  kalenderjahrZeitraum,
  MONTHS,
  REISETAG_LABEL,
  verpflegungBetrag,
  verpflegungSaetze,
  type Cents,
  type PauschaleArt,
} from "@haben/core";
import { and, eq, gte, lt } from "drizzle-orm";
import type { z } from "zod";
import { land } from "../../../lib/land.ts";
import { schema, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import type { pauschaleInputSchema } from "./pauschalen.ts";

/**
 * Die Vorbereitung je Art von Pauschale: prüft die Eingabe gegen die Grenzen (Tage im Monat und Jahr, Zukunft, Sätze)
 * und rechnet Betrag, Datum und Buchungstext aus. Gebucht wird in `pauschalen.ts`.
 */

export class PauschaleError extends UserError {}

const monatsName = (monat: number): string => MONTHS[monat - 1] ?? String(monat);

const lastDayOfMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

const daysInMonth = (month: string) => Number(lastDayOfMonth(month).slice(8, 10));

const nextMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

const germanMonth = (month: string) =>
  new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

const formatKm = (km: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(km);

/** Tage einer Art (Homeoffice, Wege zur Betriebsstätte) in einem Zeitraum nach Storno (Stornozeilen zählen negativ) */
async function tageEinerArt(tx: Tx, art: "homeoffice" | "entfernung", from: string, to: string): Promise<number> {
  const rows = await tx
    .select({ amount: schema.pauschalen.amount, details: schema.pauschalen.details })
    .from(schema.pauschalen)
    .where(and(eq(schema.pauschalen.art, art), gte(schema.pauschalen.date, from), lt(schema.pauschalen.date, to)));
  return rows.reduce((sum, r) => sum + Math.sign(r.amount) * Number(r.details.tage ?? 0), 0);
}

export interface Prepared {
  art: PauschaleArt;
  date: string;
  description: string;
  // Die Monate der Jahrespauschale stehen als Liste darin, die übrigen Arten als einzelne Werte
  details: Record<string, string | number | boolean | number[]>;
  amount: Cents;
  /** Buchungstext */
  text: string;
}

/** Jahrespauschale Arbeitszimmer (§ 4 Abs. 5 Satz 1 Nr. 6b EStG): einmal je Jahr, am 31.12. gebucht */
async function prepareArbeitszimmer(tx: Tx, input: Extract<z.output<typeof pauschaleInputSchema>, { art: "arbeitszimmer" }>, today: string): Promise<Prepared> {
  const zuFrueh = jahrespauschaleNochNicht(input.jahr, today);
  if (zuFrueh) throw new PauschaleError(zuFrueh);
  const monate = [...new Set(input.monate)].sort((a, b) => a - b);
  const betrag = jahrespauschaleArbeitszimmer(input.jahr, monate);
  if (betrag === 0) throw new PauschaleError("Die Jahrespauschale für das Arbeitszimmer gibt es erst ab 2023.");
  // Nur einmal je Jahr, und nach einem Storno wieder: Ein Storno ist eine eigene Zeile mit reversesId,
  // die aufgehobene zählt nicht mehr
  const zeilen = await tx
    .select({ id: schema.pauschalen.id, reversesId: schema.pauschalen.reversesId })
    .from(schema.pauschalen)
    .where(
      and(
        eq(schema.pauschalen.art, "arbeitszimmer"),
        gte(schema.pauschalen.date, kalenderjahrZeitraum(input.jahr).von),
        lt(schema.pauschalen.date, kalenderjahrZeitraum(input.jahr + 1).von),
      ),
    );
  const aufgehoben = new Set(zeilen.flatMap((z) => (z.reversesId ? [z.reversesId] : [])));
  if (zeilen.some((z) => !z.reversesId && !aufgehoben.has(z.id))) {
    throw new PauschaleError(`Für ${input.jahr} ist die Jahrespauschale schon gebucht. Hebe sie auf, statt sie ein zweites Mal zu buchen.`);
  }
  return {
    art: "arbeitszimmer",
    date: kalenderjahrZeitraum(input.jahr).bis,
    description: input.description,
    details: { jahr: input.jahr, monate },
    amount: betrag,
    text: `Arbeitszimmer ${input.jahr}: Jahrespauschale, ${monate.length} Monat${monate.length === 1 ? "" : "e"} (${monate.map(monatsName).join(", ")})`,
  };
}

export async function prepare(tx: Tx, input: z.output<typeof pauschaleInputSchema>, today: string): Promise<Prepared> {
  switch (input.art) {
    case "homeoffice": {
      const year = kalenderjahr(input.month);
      const satz = homeofficeSatz(year);
      if (!satz) throw new PauschaleError("Die Homeoffice-Pauschale gibt es erst ab 2020.");
      if (input.month > today.slice(0, 7)) throw new PauschaleError("Der Monat liegt in der Zukunft.");
      const date = lastDayOfMonth(input.month);
      const imMonat = await tageEinerArt(tx, "homeoffice", `${input.month}-01`, `${nextMonth(input.month)}-01`);
      if (imMonat + input.tage > daysInMonth(input.month)) {
        throw new PauschaleError(`Der ${germanMonth(input.month)} hat nur ${daysInMonth(input.month)} Tage; eingetragen sind schon ${imMonat}.`);
      }
      const imJahr = await tageEinerArt(tx, "homeoffice", kalenderjahrZeitraum(year).von, kalenderjahrZeitraum(year + 1).von);
      if (imJahr + input.tage > satz.maxTage) {
        throw new PauschaleError(`Für ${year} gibt es die Pauschale für höchstens ${satz.maxTage} Tage; eingetragen sind schon ${imJahr}.`);
      }
      return {
        art: "homeoffice",
        date,
        description: input.description,
        details: { tage: input.tage },
        amount: input.tage * satz.proTag,
        text: `Homeoffice ${germanMonth(input.month)}: ${input.tage} Tag${input.tage === 1 ? "" : "e"}`,
      };
    }
    case "fahrt": {
      if (input.date > today) throw new PauschaleError("Das Datum liegt in der Zukunft.");
      // Dieselbe Rechnung wie im Formular: Strecke auf eine Nachkommastelle, Satz des Landes für Datum und Fahrzeug
      const fahrt = fahrtKilometergeld(land.kilometergeld, { datum: input.date, km: input.km, fahrzeug: input.fahrzeug, hinUndZurueck: input.hinUndZurueck });
      if (!fahrt) throw new PauschaleError("Für dieses Datum und Fahrzeug gibt es keinen Kilometersatz.");
      return {
        art: "fahrt",
        date: input.date,
        description: input.description,
        // Satz und Rechtsstand bleiben an der Buchung, auch wenn sich der Satz später ändert
        details: { km: fahrt.einfach / 1000, fahrzeug: input.fahrzeug, hinUndZurueck: input.hinUndZurueck, satz: fahrt.satz, stand: fahrt.stand },
        amount: fahrt.betrag,
        text: `Fahrt ${input.description}: ${formatKm(fahrt.strecke / 1000)} km ${fahrzeugLabel(land.kilometergeld, input.fahrzeug)}`,
      };
    }
    case "entfernung": {
      const year = kalenderjahr(input.month);
      if (input.month > today.slice(0, 7)) throw new PauschaleError("Der Monat liegt in der Zukunft.");
      const imMonat = await tageEinerArt(tx, "entfernung", `${input.month}-01`, `${nextMonth(input.month)}-01`);
      if (imMonat + input.tage > daysInMonth(input.month)) {
        throw new PauschaleError(`Der ${germanMonth(input.month)} hat nur ${daysInMonth(input.month)} Tage; eingetragen sind schon ${imMonat}.`);
      }
      const km = Math.floor(input.km);
      return {
        art: "entfernung",
        date: lastDayOfMonth(input.month),
        description: input.betriebsstaette,
        details: { tage: input.tage, km, betriebsstaette: input.betriebsstaette },
        amount: entfernungspauschale(year, input.tage, km),
        text: `Wege zur Betriebsstätte ${germanMonth(input.month)}: ${input.tage} Tag${input.tage === 1 ? "" : "e"} × ${km} km, ${input.betriebsstaette}`,
      };
    }
    case "arbeitszimmer":
      return prepareArbeitszimmer(tx, input, today);
    case "verpflegung": {
      if (input.date > today) throw new PauschaleError("Das Datum liegt in der Zukunft.");
      const year = kalenderjahr(input.date);
      const ausland = input.ausland ? auslandsSaetze(year, input.ausland) : null;
      if (input.ausland && !ausland) throw new PauschaleError(`Für „${input.ausland}“ kennt Haben ${year} keinen Satz aus dem BMF-Schreiben.`);
      const amount = verpflegungBetrag(ausland ?? verpflegungSaetze(year), input.tag);
      return {
        art: "verpflegung",
        date: input.date,
        description: input.description,
        // Land und Fundstelle bleiben am Eigenbeleg (Archiv, pauschalen.csv)
        details: { tag: input.tag, ...(ausland && { ausland: ausland.name, quelle: ausland.quelle }) },
        amount,
        text: `Verpflegung ${input.description}: ${REISETAG_LABEL[input.tag]}${ausland ? `, ${ausland.name}` : ""}`,
      };
    }
  }
}
