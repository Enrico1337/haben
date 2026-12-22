import {
  abschluss,
  HOECHSTER_HEBESATZ,
  isKapitalgesellschaft,
  kapgSteuern,
  mindestHebesatz,
  resolveOwnAccount,
  STEUER_KONTEN,
  steuerKonten,
  type KapgSteuerAngaben,
  type KapgSteuern,
  wirtschaftsjahrZu,
  type Kontenrahmen,
  type Prozent,
  inBasisPoints,
  inCents,
  inProzent,
} from "@haben/core";
import { and, eq, gt, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { createManualEntry, iabAnlagenGewinn, iabEuerWerte, ledgerRange, saldenliste } from "../buchhaltung/index.ts";
import { loadOwnAccountParents } from "../eigene-konten/index.ts";
import { type Company, loadCompany, wirtschaftsjahrDerFirma, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";

/*
 * Körperschaft- und Gewerbesteuer einer GmbH oder UG: Angaben je Jahr (Hebesatz, Verlustvorträge laut Bescheid), die
 * Berechnung aus dem Jahresergebnis (kapgSteuern in @haben/core) und die Steuerrückstellungen als Buchung zum 31.12.
 */

export class KoerperschaftError extends UserError {}

const cents = inCents(z.number().int().min(0).max(100_000_000_000_00));

/** Den Mindesthebesatz prüft saveKapgAngaben, denn er hängt vom Jahr ab */
export const kapgAngabenSchema = z.object({
  hebesatz: inProzent(z.number().int("Hebesatz in ganzen Prozent").max(HOECHSTER_HEBESATZ, "Hebesatz bitte prüfen")),
  verlustvortragKst: cents,
  verlustvortragGewst: cents,
  verlustruecktrag: cents.default(0),
});

export type KapgAngabenInput = z.input<typeof kapgAngabenSchema>;

const isoDate = z.iso.date("Datum im Format JJJJ-MM-TT");

/** Angaben, die nur die Erklärungen brauchen: Anteilseigner, Verträge, Gründung, Einlagekonto */
export const kapgErklaerungSchema = z.object({
  gruendung: isoDate.nullable().default(null),
  einlagekonto: inCents(z.number().int().min(-100_000_000_000_00).max(100_000_000_000_00)).default(0),
  rechteBeschraenktStpfl: cents.default(0),
  anteilseigner: z
    .array(
      z
        .object({
          name: z.string().trim().min(1, "Name des Anteilseigners fehlt").max(200),
          strasse: z.string().trim().min(1, "Straße des Anteilseigners fehlt").max(200),
          plzOrt: z.string().trim().min(1, "PLZ und Ort des Anteilseigners fehlen").max(200),
          idnr: z
            .string()
            .regex(/^\d{11}$/, "Identifikationsnummer mit 11 Ziffern")
            .optional(),
          steuernummer13: z
            .string()
            .regex(/^\d{13}$/, "Steuernummer im ELSTER-Format mit 13 Ziffern")
            .optional(),
          beteiligung: cents,
          /** Hundertstel Prozent */
          anteil: inBasisPoints(z.number().int().min(1).max(10_000)),
          seit: isoDate.optional(),
          geaendert: z.boolean().default(false),
          /** Für den Abzug bei Ausschüttungen: Kirchensteuerabzugsmerkmal (KiStAM) vom Bundeszentralamt für Steuern */
          kirchensteuer: inProzent(z.union([z.literal(0), z.literal(8), z.literal(9)])).default(0),
          religionsschluessel: z
            .string()
            .regex(/^\d{6}$/, "Religionsschlüssel aus dem Kirchensteuerabzugsmerkmal hat sechs Ziffern")
            .optional(),
          /** Für die Steuerbescheinigung: Muster II verlangt die Religionsgemeinschaft mit Namen, nicht den Schlüssel */
          religionsgemeinschaft: z.string().trim().max(200).optional(),
        })
        .refine((a) => a.kirchensteuer === 0 || a.religionsschluessel, "Zur Kirchensteuer fehlt der Religionsschlüssel")
        .refine((a) => a.idnr || a.steuernummer13, "Identifikationsnummer oder Steuernummer des Anteilseigners fehlt"),
    )
    .max(20)
    .default([]),
  vertraege: z
    .array(
      z.object({
        art: z.string().trim().min(1, "Vertragsart fehlt").max(200),
        datum: isoDate,
        partner: z.string().trim().min(1, "Vertragspartner fehlt").max(200),
        verguetung: cents,
      }),
    )
    .max(20)
    .default([]),
});

export type KapgErklaerungAngaben = z.output<typeof kapgErklaerungSchema>;
export type KapgErklaerungInput = z.input<typeof kapgErklaerungSchema>;

/*
 * Gespeichert je Jahr als ein JSON: die Steuerangaben (Hebesatz, Vorträge) oben, die Angaben zur Erklärung unter
 * „erklaerung“, die Gewerbesteuer einer gewerblichen GbR unter „gbrGewerbesteuer“ (#2542). Jedes Formular speichert seinen
 * Teil, die anderen bleiben.
 */
async function storedRow(year: number, q: Db | Tx = db): Promise<Record<string, unknown> | null> {
  const [row] = await q.select({ data: schema.corporateTaxInputs.data }).from(schema.corporateTaxInputs).where(eq(schema.corporateTaxInputs.year, year));
  return row?.data ?? null;
}

/** Unter Jahresabschluss gespeicherte Angaben des Jahres (Hebesatz, Verlustvorträge), ohne Fortschreibung aus dem Vorjahr */
export async function storedAngaben(year: number): Promise<KapgSteuerAngaben | null> {
  const row = await storedRow(year);
  const parsed = row ? kapgAngabenSchema.safeParse(row) : null;
  return parsed?.success ? parsed.data : null;
}

/** Angaben zur Erklärung des Jahres; ohne gespeicherte die des Vorjahres (Anteilseigner und Verträge bleiben meist gleich) */
export async function kapgErklaerungAngaben(year: number, q: Db | Tx = db): Promise<{ angaben: KapgErklaerungAngaben; gespeichert: boolean }> {
  const read = async (y: number) => {
    const raw = (await storedRow(y, q))?.erklaerung;
    const parsed = raw ? kapgErklaerungSchema.safeParse(raw) : null;
    return parsed?.success ? parsed.data : null;
  };
  const eigene = await read(year);
  if (eigene) return { angaben: eigene, gespeichert: true };
  const vorjahr = await read(year - 1);
  const gruendung = gruendungImJahr(await loadCompany(q), year);
  // Aus dem Vorjahr: Gründung und Änderungsvermerke gelten nicht fort; die Gründung schlagen die Firmendaten vor
  if (vorjahr) return { angaben: { ...vorjahr, gruendung, anteilseigner: vorjahr.anteilseigner.map((a) => ({ ...a, geaendert: false })) }, gespeichert: false };
  return { angaben: { ...kapgErklaerungSchema.parse({}), gruendung }, gespeichert: false };
}

/**
 * Vorschlag für das Gründungsdatum der Erklärung: das aus den Firmendaten, wenn es im Wirtschaftsjahr `year` liegt
 * (#2881). Dann ist `year` ein Rumpfwirtschaftsjahr ab der Gründung (§ 8b Satz 2 Nr. 1 EStDV) oder beginnt mit ihr.
 */
function gruendungImJahr(company: Company, year: number): string | null {
  const { foundedOn } = company;
  return foundedOn && wirtschaftsjahrZu(foundedOn, wirtschaftsjahrEinstellung(company)).jahr === year ? foundedOn : null;
}

/**
 * Ergänzt die Angaben des Jahres um patch, in einem Schritt in der Datenbank (jsonb ||): Speichern beide Formulare
 * gleichzeitig, bleibt der Teil des anderen erhalten.
 */
async function merge(actor: string, year: number, patch: Record<string, unknown>): Promise<void> {
  await withActor(actor, (tx) =>
    tx
      .insert(schema.corporateTaxInputs)
      .values({ year, data: patch })
      .onConflictDoUpdate({
        target: schema.corporateTaxInputs.year,
        set: { data: sql`${schema.corporateTaxInputs.data} || excluded.data`, updatedAt: new Date() },
      }),
  );
}

/** Teil „gbrGewerbesteuer“ der Angaben (#2542), ungeprüft; die Angaben der GmbH bleiben außen vor */
export async function gbrGewerbesteuerGespeichert(year: number): Promise<unknown> {
  return (await storedRow(year))?.gbrGewerbesteuer;
}

/** Speichert nur den Teil „gbrGewerbesteuer“; einen anderen Schlüssel kann der Aufrufer nicht überschreiben */
export async function gbrGewerbesteuerSpeichern(actor: string, year: number, angaben: Record<string, unknown>): Promise<void> {
  await merge(actor, year, { gbrGewerbesteuer: angaben });
}

/**
 * Steht im Jahr eine Steuerrückstellung? Gezählt wird jede Buchung mit Datum im Jahr, die ein Rückstellungskonto
 * (steuerKonten) im Haben bebucht, auch eine von Hand. Nicht dazu gehören die Eröffnung (Bestand aus dem Vorjahr), eine
 * Gegenbuchung, eine Buchung, die noch im selben Jahr storniert ist, und eine Rückstellung für Vorjahre, etwa nach einer
 * Betriebsprüfung: Sie trägt im Soll ein Steuerkonto für Vorjahre (STEUER_KONTEN) und hängt nicht an den Angaben des
 * Jahres. Steht in derselben Buchung auch Steueraufwand des Jahres im Soll, zählt sie wieder. Zahlung und Auflösung einer Rückstellung des Vorjahres stehen im Soll. Die Konten gelten je Kontenrahmen der
 * Buchung, nicht der Firma von heute. Den offenen Betrag einer Rückstellung für den Bankabgleich rechnet
 * `offeneRueckstellung` in bank/steuerzahlung.ts, das ist eine andere Frage.
 */
async function rueckstellungGebucht(year: number): Promise<boolean> {
  const { von, bis } = wirtschaftsjahrDerFirma(await loadCompany(), year);
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const storno = alias(schema.journalEntries, "storno");
  const vorjahre = alias(schema.journalLines, "vorjahre");
  const laufend = alias(schema.journalLines, "laufend");
  const alle: Kontenrahmen[] = ["SKR03", "SKR04"];
  const konten = alle.map((kontenrahmen) => {
    const k = steuerKonten(kontenrahmen);
    return and(eq(e.kontenrahmen, kontenrahmen), inArray(l.account, [k.rueckstellungKst, k.rueckstellungGewst]));
  });
  const vorjahresKonten = alle.map((kontenrahmen) => {
    const k = STEUER_KONTEN[kontenrahmen];
    return and(eq(e.kontenrahmen, kontenrahmen), inArray(vorjahre.account, [k.kstVorjahre, k.soliVorjahre, k.gewstVorjahre]));
  });
  const laufendeKonten = alle.map((kontenrahmen) => {
    const k = STEUER_KONTEN[kontenrahmen];
    return and(eq(e.kontenrahmen, kontenrahmen), inArray(laufend.account, [k.kst, k.soli, k.gewst]));
  });
  const [row] = await db
    .select({ id: e.id })
    .from(e)
    .innerJoin(l, eq(l.entryId, e.id))
    .leftJoin(storno, and(eq(storno.reversesId, e.id), lte(storno.date, bis)))
    .leftJoin(vorjahre, and(eq(vorjahre.entryId, e.id), gt(vorjahre.debit, 0), or(...vorjahresKonten)))
    .leftJoin(laufend, and(eq(laufend.entryId, e.id), gt(laufend.debit, 0), or(...laufendeKonten)))
    .where(
      and(
        gte(e.date, von),
        lte(e.date, bis),
        ne(e.sourceType, "eroeffnung"),
        isNull(e.reversesId),
        isNull(storno.id),
        or(isNull(vorjahre.id), isNotNull(laufend.id)),
        gt(l.credit, 0),
        or(...konten),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Warum sich die gespeicherten Angaben des Jahres nicht mehr ändern lassen, sonst null (#2119): Das Jahr ist
 * abgeschlossen und eine Steuerrückstellung gebucht, die aus den Angaben gerechnet ist und sich nicht mehr anpassen
 * lässt. Ohne Rückstellung, etwa im Verlustjahr, gehen die Angaben nur in die Erklärung ein und bleiben änderbar.
 * Fehlen sie, lassen sie sich immer speichern, denn die Erklärung verlangt sie.
 */
async function sperrgrund(year: number, gespeichert: boolean): Promise<string | null> {
  if (!gespeichert) return null;
  const [closed] = await db.select({ year: schema.yearClosings.year }).from(schema.yearClosings).where(eq(schema.yearClosings.year, year));
  if (!closed || !(await rueckstellungGebucht(year))) return null;
  return `${year} ist abgeschlossen und eine Steuerrückstellung für das Jahr gebucht; die Angaben lassen sich nicht mehr ändern.`;
}

export async function saveKapgAngaben(actor: string, year: number, input: KapgAngabenInput): Promise<void> {
  const angaben = kapgAngabenSchema.parse(input);
  const gesperrt = await sperrgrund(year, (await storedAngaben(year)) !== null);
  if (gesperrt) throw new KoerperschaftError(gesperrt);
  const mindest = mindestHebesatz(year);
  if (angaben.hebesatz < mindest) throw new KoerperschaftError(`Der Hebesatz beträgt ${year} mindestens ${mindest} %.`);
  await merge(actor, year, angaben);
}

export async function saveKapgErklaerungAngaben(actor: string, year: number, input: KapgErklaerungInput): Promise<void> {
  const erklaerung = kapgErklaerungSchema.parse(input);
  // Im Wirtschaftsjahr `year` gegründet (#2880)
  const wj = wirtschaftsjahrDerFirma(await loadCompany(), year);
  if (erklaerung.gruendung && (erklaerung.gruendung < wj.von || erklaerung.gruendung > wj.bis)) {
    throw new KoerperschaftError(`Das Gründungsdatum liegt nicht in ${year}.`);
  }
  const summe = erklaerung.anteilseigner.reduce((sum, a) => sum + a.anteil, 0);
  if (erklaerung.anteilseigner.length > 0 && summe !== 10_000) {
    throw new KoerperschaftError(`Die Anteile ergeben zusammen ${(summe / 100).toLocaleString("de-DE")} %, nicht 100 %.`);
  }
  await merge(actor, year, { erklaerung });
}

/** Salden und Jahresergebnis des Jahres; null, wenn das Unternehmen keine Kapitalgesellschaft ist */
async function berechne(year: number, angaben: KapgSteuerAngaben): Promise<KapgSteuern | null> {
  const company = await loadCompany();
  if (!isKapitalgesellschaft(company.rechtsform)) return null;
  // Eigene Sachkonten auf das Konto der Elternkategorie aufgelöst, mit der gebuchten Nummer für die Hinzurechnung (kapgSteuern)
  const rows = (await saldenliste(ledgerRange(wirtschaftsjahrEinstellung(company), year))).filter((r) => r.kontenrahmen === company.kontenrahmen);
  const eigene = await loadOwnAccountParents(company.kontenrahmen);
  const salden = rows.map((r) => ({ account: resolveOwnAccount(company.kontenrahmen, r.account, eigene), konto: r.account, saldo: r.saldo }));
  const [iab, anlagenkorrektur] = await Promise.all([iabEuerWerte(year), iabAnlagenGewinn(year)]);
  return kapgSteuern(company.kontenrahmen, year, salden, abschluss(company.kontenrahmen, salden).jahresergebnis, angaben, iab.figures, anlagenkorrektur);
}

/**
 * Angaben des Jahres. Ohne gespeicherte gelten die des Vorjahres fortgeschrieben: derselbe Hebesatz, mindestens der
 * Mindesthebesatz des Jahres (§ 16 Abs. 4 Satz 2 GewStG), die Verlustvorträge nach der Berechnung des Vorjahres. Ohne
 * beides fehlt der Hebesatz. `angehobenVon` nennt den Hebesatz des Vorjahres, wenn er unter dem Mindesthebesatz lag, damit
 * der Hinweis zum Vorschlag die Anhebung zeigt (#1310).
 */
async function angabenFor(year: number): Promise<{ angaben: KapgSteuerAngaben | null; gespeichert: boolean; angehobenVon: Prozent | null }> {
  const stored = await storedAngaben(year);
  if (stored) return { angaben: stored, gespeichert: true, angehobenVon: null };
  const vorjahr = await storedAngaben(year - 1);
  if (!vorjahr) return { angaben: null, gespeichert: false, angehobenVon: null };
  const s = await berechne(year - 1, vorjahr);
  const mindest = mindestHebesatz(year);
  return {
    angaben: {
      hebesatz: Math.max(vorjahr.hebesatz, mindest),
      verlustvortragKst: s?.verlustvortragKst ?? 0,
      verlustvortragGewst: s?.verlustvortragGewst ?? 0,
      verlustruecktrag: 0,
    },
    gespeichert: false,
    angehobenVon: vorjahr.hebesatz < mindest ? vorjahr.hebesatz : null,
  };
}

/** Angaben und Berechnung für die Abschluss-Seite, `sperre` nennt den Grund, wenn sich die Angaben nicht mehr ändern lassen; null für Einzelunternehmen */
export async function kapgSteuernJahr(year: number): Promise<{
  angaben: KapgSteuerAngaben | null;
  gespeichert: boolean;
  angehobenVon: Prozent | null;
  steuern: KapgSteuern | null;
  konten: ReturnType<typeof steuerKonten>;
  sperre: string | null;
} | null> {
  const company = await loadCompany();
  if (!isKapitalgesellschaft(company.rechtsform)) return null;
  const { angaben, gespeichert, angehobenVon } = await angabenFor(year);
  return {
    angaben,
    gespeichert,
    angehobenVon,
    steuern: angaben ? await berechne(year, angaben) : null,
    konten: steuerKonten(company.kontenrahmen),
    sperre: await sperrgrund(year, gespeichert),
  };
}

/**
 * Bucht die noch fehlenden Steuerrückstellungen zum Schluss des Wirtschaftsjahres als Umbuchung: Körperschaftsteuer und Solidaritätszuschlag
 * an Körperschaftsteuerrückstellung, Gewerbesteuer an Gewerbesteuerrückstellung. Eine Erstattung bucht Haben nicht;
 * die Forderung gegen das Finanzamt klärt ihr mit der Steuerberatung.
 */
export async function bookSteuerrueckstellungen(actor: string, year: number, today: string): Promise<string> {
  const jahr = await kapgSteuernJahr(year);
  if (!jahr) throw new KoerperschaftError("Steuerrückstellungen bucht Haben nur für GmbH und UG.");
  if (!jahr.steuern || !jahr.gespeichert) throw new KoerperschaftError("Erst Hebesatz und Verlustvorträge für das Jahr speichern.");
  const s = jahr.steuern;
  const k = jahr.konten;
  if (s.rueckstellung.kst <= 0 && s.rueckstellung.gewst <= 0) throw new KoerperschaftError("Es ist keine Steuerrückstellung zu buchen.");
  // Je Konto, was zur Steuer des Jahres noch fehlt; ein Überhang (etwa beim Soli) steht im Haben
  const zeile = (account: string, betrag: number) => (betrag === 0 ? [] : [{ account, debit: Math.max(betrag, 0), credit: Math.max(-betrag, 0) }]);
  const lines = [
    ...(s.rueckstellung.kst > 0
      ? [...zeile(k.kst, s.kst - s.gebucht.kst), ...zeile(k.soli, s.soli - s.gebucht.soli), ...zeile(k.rueckstellungKst, -s.rueckstellung.kst)]
      : []),
    ...(s.rueckstellung.gewst > 0 ? [...zeile(k.gewst, s.rueckstellung.gewst), ...zeile(k.rueckstellungGewst, -s.rueckstellung.gewst)] : []),
  ];
  // Zum Schluss des Wirtschaftsjahres (#2880)
  const bis = wirtschaftsjahrDerFirma(await loadCompany(), year).bis;
  return createManualEntry(actor, { kind: "umbuchung", date: bis, description: `Steuerrückstellungen ${year}`, lines }, today);
}
