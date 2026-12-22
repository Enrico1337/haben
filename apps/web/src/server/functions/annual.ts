import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  AnnualError,
  annualOverview,
  arbeitszimmerAufstellungVorhanden,
  berichtigung15aSchema,
  loescheBerichtigung15a,
  speichereBerichtigung15a,
  euerZeilenFuerListe,
  gbrFeststellung,
  gbrKapitalkonten,
  gbrOhneZuordnung,
  gbrGewstAnsicht,
  kapgErklaerungen,
  meinElsterWerte,
  submitAnnual,
  submitKapg,
  submitGbrGewst,
  gbrGewstVersandSchema,
  vermerkBetrag,
  vermerkFelder,
  vermerkPruefung,
  vermerkeJahresabgabe,
  speichereErklaerteZeilen,
  zeilenwerteSchema,
} from "../modules/jahreserklaerung/index.ts";
import { zeilenForm } from "../../lib/zeilenwerte.ts";
import { loadCompany } from "../modules/stammdaten/index.ts";
import { elsterClient, elsterMode, loadActiveCertificate, starteAuftrag } from "../modules/elster/index.ts";
import { env } from "../env.ts";
import { kapgErklaerungSchema, saveKapgErklaerungAngaben } from "../modules/koerperschaft/index.ts";
import { authMiddleware } from "../middleware.ts";
import { reportYears } from "../modules/auswertungen/index.ts";
import { today } from "../today.ts";
import { yearSchema } from "./schemas.ts";
import { UserError } from "../errors.ts";
import { MAX_DOCUMENT_SIZE } from "../modules/belege/index.ts";
import { kalenderjahr } from "@haben/core";

export const getAnnualReturns = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(async ({ data: year }) => {
    const now = today();
    const company = await loadCompany();
    const gbr = company.rechtsform === "gbr";
    const [overview, years, certificate, kapg] = await Promise.all([
      annualOverview(year, now),
      reportYears(),
      loadActiveCertificate(),
      kapgErklaerungen(year, now),
    ]);
    // Kalenderjahr: Veranlagungszeitraum der Jahreserklärung
    const current = kalenderjahr(now);
    return {
      ...overview,
      /** Das Jahr läuft noch: Abgeben geht erst danach */
      laufend: year >= current,
      kapg,
      gbr: gbr ? await gbrFeststellung(year, overview.euer.gewinn) : null,
      // Kapital- und Privatkonten je Gesellschafter (#2540)
      gbrKapital: gbr ? await gbrKapitalkonten(year, overview.euer.gewinn) : null,
      // Einlagen und Entnahmen ohne Gesellschafter an der Buchung, nachträglich zuzuordnen (#2540)
      gbrZuordnung: gbr ? await gbrOhneZuordnung(year) : null,
      // Der Abruf der Jahresaufstellung hängt an der Datenlage, nicht an der Zahl der Anlage EÜR (#2934): ein Beleg auf
      // Ziel steht im Journal und damit auf dem Blatt, in figures.arbeitszimmer erst mit der Zahlung (§ 11 EStG)
      arbeitszimmerAufstellung: await arbeitszimmerAufstellungVorhanden(year),
      gbrGewerbesteuer: gbr ? await gbrGewstAnsicht(year, overview.euer.gewinn) : null,
      // Zeilen der Anlage EÜR aus derselben Fassung, die übermittelt wird: Der Ausschluss der Tagespauschale fällt
      // aus der Zeile und nicht nur aus der Summe (#3151)
      euerRows: euerZeilenFuerListe(overview.euer),
      // Abgeschlossene Jahre mit Daten, dazu das Vorjahr
      years: [...new Set([...years.filter((y) => y < current), current - 1, ...(gbr ? [current] : [])])].sort((a, b) => b - a),
      certificate: certificate ? { filename: certificate.filename, validUntil: certificate.validUntil } : null,
      mode: elsterMode(),
      herstellerIdConfigured: Boolean(env().ELSTER_HERSTELLER_ID) && elsterMode() === "eric",
    };
  });

export const submitAnnualReturn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      form: z.enum(["ust", "euer"]),
      year: yearSchema,
      kind: z.enum(["validate", "test", "send"]),
      berichtigung: z.boolean().optional(),
      pin: z.string().max(64).optional(),
    }),
  )
  .handler(({ data, context }) =>
    starteAuftrag({
      schluessel: `jahreserklaerung.${data.form}.${data.year}`,
      vorgang: data.kind,
      actor: context.user.id,
      arbeit: async () => {
        const result = await submitAnnual(context.user.id, data.form, data.year, elsterClient(), {
          kind: data.kind,
          berichtigung: data.berichtigung,
          pin: data.pin,
          herstellerId: env().ELSTER_HERSTELLER_ID,
          today: today(),
        });
        return { ok: result.ok, code: result.code, message: result.message, transferTicket: result.transferTicket ?? null };
      },
    }),
  );

/**
 * Abgabe außerhalb von Haben vermerken (WISO, Accountable, ELSTER-Portal): Tag, Transferticket, Betrag, Begründung und
 * optional das Übermittlungsprotokoll. Weicht der Betrag vom gerechneten Wert ab, geht der Vermerk nur mit dem Haken
 * "Abweichung bestätigt" durch; der Hinweis in der Antwort bleibt zusätzlich für die Anzeige.
 */
export const fileAnnualElsewhere = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
    const fields = z
      .object({
        form: z.enum(["ust", "euer", "kst", "gewst"]),
        // FormData liefert Text; die Jahresgrenzen prüft yearSchema
        year: z.coerce.number().pipe(yearSchema),
        // Tag, Ticket, Betrag und Begründung prüfen wie das Modul; hier nur die Form des FormData-Felds davor
        ...vermerkFelder,
        // Fehlt das Feld (Körperschaft-, Gewerbesteuer, #1073), liefert FormData null; z.coerce machte daraus 0
        amount: z.preprocess((wert) => wert ?? undefined, z.coerce.number().int().pipe(vermerkBetrag).optional()),
        // Der Haken kommt als "1" oder "on"; fehlt er, ist die Abweichung nicht bestätigt
        abweichungBestaetigt: z
          .string()
          .nullish()
          .transform((wert) => wert === "1" || wert === "on"),
      })
      .safeParse(Object.fromEntries(["form", "year", "filedOn", "transferTicket", "amount", "note", "abweichungBestaetigt"].map((k) => [k, data.get(k)])));
    if (!fields.success) throw new UserError(fields.error.issues[0]?.message ?? "Angaben unvollständig.");
    const protokoll = data.get("protokoll");
    if (protokoll instanceof File && protokoll.size > MAX_DOCUMENT_SIZE) throw new UserError("Das Protokoll ist größer als 20 MB.");
    return { ...fields.data, file: protokoll instanceof File && protokoll.size > 0 ? protokoll : null };
  })
  .handler(async ({ data, context }) => {
    try {
      const bytes = data.file ? new Uint8Array(await data.file.arrayBuffer()) : undefined;
      await vermerkeJahresabgabe(context.user.id, data.form, data.year, {
        filedOn: data.filedOn,
        transferTicket: data.transferTicket,
        amount: data.amount,
        note: data.note,
        abweichungBestaetigt: data.abweichungBestaetigt,
        ...(data.file && bytes ? { file: { bytes } } : {}),
      });
      // Der Vergleich ist nur ein Hinweis: Scheitert er, bleibt der Vermerk trotzdem gespeichert
      const pruefung = await vermerkPruefung(data.form, data.year, data.amount ?? null).catch(() => null);
      return { ok: true as const, hinweis: pruefung?.hinweis ?? null };
    } catch (error) {
      if (error instanceof AnnualError) return { ok: false as const, message: error.message };
      throw error;
    }
  });

/**
 * Zeilenwerte einer außerhalb von Haben abgegebenen Erklärung erfassen (#997). Die Zeilen gehören zu einem
 * vorhandenen Vermerk; Feldkennungen prüft das Modul gegen die Liste der jeweiligen Erklärungsart.
 */
export const saveAnnualFigures = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    const geprueft = zeilenwerteSchema.extend({ form: zeilenForm, year: yearSchema }).safeParse(data);
    if (!geprueft.success) throw new UserError(geprueft.error.issues[0]?.message ?? "Angaben unvollständig.");
    return geprueft.data;
  })
  .handler(async ({ data, context }) => {
    try {
      const anzahl = await speichereErklaerteZeilen(context.user.id, data.form, data.year, data.zeilen);
      return { ok: true as const, anzahl };
    } catch (error) {
      if (error instanceof AnnualError) return { ok: false as const, message: error.message };
      throw error;
    }
  });

/** Werte einer Jahreserklärung für die Erweiterung, die Mein ELSTER ausfüllt */
export const getMeinElsterWerte = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ form: z.enum(["ust", "euer", "est"]), year: yearSchema }))
  .handler(async ({ data }) => meinElsterWerte(data.form, data.year, today()));

/** GmbH und UG: Körperschaft- oder Gewerbesteuererklärung prüfen oder senden */
export const submitKapgReturn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      form: z.enum(["kst", "gewst"]),
      year: yearSchema,
      kind: z.enum(["validate", "test", "send"]),
      pin: z.string().max(64).optional(),
      berichtigung: z.boolean().optional(),
    }),
  )
  .handler(({ data, context }) =>
    starteAuftrag({
      schluessel: `jahreserklaerung.${data.form}.${data.year}`,
      vorgang: data.kind,
      actor: context.user.id,
      arbeit: async () => {
        const result = await submitKapg(context.user.id, data.form, data.year, elsterClient(), {
          kind: data.kind,
          berichtigung: data.berichtigung,
          pin: data.pin,
          herstellerId: env().ELSTER_HERSTELLER_ID,
          today: today(),
        });
        return { ok: result.ok, code: result.code, message: result.message, transferTicket: result.transferTicket ?? null };
      },
    }),
  );

export const submitGbrGewstReturn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      year: yearSchema,
      kind: z.enum(["validate", "test", "send"]),
      pin: z.string().max(64).optional(),
      angaben: gbrGewstVersandSchema,
    }),
  )
  .handler(({ data, context }) =>
    starteAuftrag({
      schluessel: `jahreserklaerung.gewst.${data.year}`,
      vorgang: data.kind,
      actor: context.user.id,
      arbeit: async () => {
        const { ok, code, message, transferTicket } = await submitGbrGewst(context.user.id, data.year, elsterClient(), {
          kind: data.kind,
          pin: data.pin,
          angaben: data.angaben,
          today: today(),
          herstellerId: env().ELSTER_HERSTELLER_ID,
        });
        return { ok, code, message, transferTicket: transferTicket ?? null };
      },
    }),
  );

export const saveKapgErklaerung = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, angaben: kapgErklaerungSchema }))
  .handler(({ data, context }) => saveKapgErklaerungAngaben(context.user.id, data.year, data.angaben));

/** Berichtigung nach § 15a für die Umsatzsteuererklärung eines Jahres eintragen oder ändern (#3144) */
export const saveBerichtigung15a = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, angaben: berichtigung15aSchema }))
  .handler(({ data, context }) => speichereBerichtigung15a(context.user.id, data.year, data.angaben));

export const deleteBerichtigung15a = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema }))
  .handler(({ data, context }) => loescheBerichtigung15a(context.user.id, data.year));
