import { betriebeAktiv, bwaZeitraum, filingPeriodSchema, gewinnermittlungImJahr, SPHAEREN_GRUPPEN, sphaerenAktiv, wirtschaftsjahrZu } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { versteuerungForYear, loadCompany, wirtschaftsjahrDerFirma, wirtschaftsjahrEinstellung } from "../modules/stammdaten/index.ts";
import { readMiddleware } from "../middleware.ts";
import {
  betriebeBericht,
  betriebeUmsatzsteuer,
  betriebeUstZahlungen,
  betriebeUstStandardzeitraum,
  euerForYear,
  gesamtumsatzForYear,
  kostenstellenBericht,
  kundenBericht,
  openPositions,
  reportYears,
  sphaerenBericht,
} from "../modules/auswertungen/index.ts";
import { today } from "../today.ts";
import { yearSchema, zeitraumSchema } from "./schemas.ts";

/** EÜR, Monatswerte und offene Posten für die Seite „Auswertungen“ */
export const getReports = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ year: yearSchema, stichtag: z.literal("31.12.").optional() }))
  .handler(async ({ data }) => {
    const now = today();
    // Der Schalter „31.12.“ zeigt den Abschlussstand des gewählten Jahres: Offen und überfällig rechnen zum Jahresende,
    // Zahlungen und Belege danach zählen nicht (#1110). Einen Abschlussstand gibt es nur für ein vergangenes Jahr; steht
    // der Parameter bei einem laufenden oder künftigen Jahr in der Adresse, gilt der Stand von heute.
    // Abschlussstand am Bilanzstichtag, dem Ende des Wirtschaftsjahres (#2880)
    const company = await loadCompany();
    const laufend = wirtschaftsjahrZu(now, wirtschaftsjahrEinstellung(company)).jahr;
    const abschluss = data.stichtag && data.year < laufend ? wirtschaftsjahrDerFirma(company, data.year).bis : null;
    const stand = abschluss ?? now;
    const [euer, open, years, versteuerung, gesamtumsatz] = await Promise.all([
      euerForYear(data.year),
      openPositions(stand, abschluss ? { bis: abschluss } : {}),
      reportYears(),
      versteuerungForYear(data.year),
      data.year >= 2025 ? gesamtumsatzForYear(data.year) : null,
    ]);
    return {
      euer,
      open,
      years,
      today: now,
      stand,
      stichtag: abschluss ? data.stichtag! : null,
      versteuerung,
      gesamtumsatz,
      sphaeren: sphaerenAktiv(company),
      betriebe: betriebeAktiv(company),
      gewinnermittlung: gewinnermittlungImJahr(company, data.year),
    };
  });

export const getKostenstellenBericht = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(
    z.object({
      year: yearSchema,
      monat: z.number().int().min(1).max(12).optional(),
      kost: z.string().max(36).optional(),
      dimension: z.enum(["kost1", "kost2"]).optional(),
      modus: z.enum(["buchung", "euer"]).optional(),
      seite: z.number().int().min(1).max(100_000).default(1),
    }),
  )
  .handler(async ({ data }) => {
    const company = await loadCompany();
    const einstellung = wirtschaftsjahrEinstellung(company);
    const zeitraum = data.monat ? bwaZeitraum("monat", data.year, data.monat, einstellung) : bwaZeitraum("jahr", data.year, undefined, einstellung);
    const euerMoeglich = gewinnermittlungImJahr(company, data.year) === "euer";
    const modus = euerMoeglich && data.modus === "euer" ? "euer" : "buchung";
    const dimension = data.dimension ?? "kost1";
    return {
      ...(await kostenstellenBericht({ ...zeitraum, kostenstelle: data.kost, seite: data.seite, dimension, modus })),
      dimension,
      modus,
      euerMoeglich,
    };
  });

/** Sphärenbericht einer steuerbegünstigten GmbH oder UG (#497): Ertrag und Aufwand je Sphäre nach Buchungsdatum */
export const getSphaerenBericht = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(
    z.object({
      year: yearSchema,
      monat: z.number().int().min(1).max(12).optional(),
      gruppe: z.enum(SPHAEREN_GRUPPEN).optional(),
      seite: z.number().int().min(1).max(100_000).default(1),
    }),
  )
  .handler(async ({ data }) => {
    const einstellung = wirtschaftsjahrEinstellung(await loadCompany());
    const zeitraum = data.monat ? bwaZeitraum("monat", data.year, data.monat, einstellung) : bwaZeitraum("jahr", data.year, undefined, einstellung);
    return sphaerenBericht({ ...zeitraum, gruppe: data.gruppe, seite: data.seite });
  });
/** Bericht je Betrieb eines Einzelunternehmers (#484): Ertrag und Aufwand je Betrieb nach Buchungsdatum */
export const getBetriebeBericht = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(
    z.object({
      year: yearSchema,
      monat: z.number().int().min(1).max(12).optional(),
      gruppe: z.string().max(40).optional(),
      seite: z.number().int().min(1).max(100_000).default(1),
    }),
  )
  .handler(async ({ data }) => {
    const einstellung = wirtschaftsjahrEinstellung(await loadCompany());
    const zeitraum = data.monat ? bwaZeitraum("monat", data.year, data.monat, einstellung) : bwaZeitraum("jahr", data.year, undefined, einstellung);
    return betriebeBericht({ ...zeitraum, gruppe: data.gruppe, seite: data.seite });
  });

/** Umsatzsteuer je Betrieb (#484): Kennzahlen und Zahllast eines Monats oder Quartals wie die Voranmeldung, nach der KOST1 der Buchungen */
export const getBetriebeUmsatzsteuer = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(filingPeriodSchema)
  .handler(({ data }) => betriebeUmsatzsteuer(data));

/** Zahlungen ans Finanzamt je Betrieb für ein Jahr (#484, Stufe 2b), mit den Zeilen der Anlage EÜR */
export const getBetriebeUstZahlungen = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(yearSchema)
  .handler(({ data }) => betriebeUstZahlungen(data));

/** Der Zeitraum der Umsatzsteuer je Betrieb ohne Angabe (Monat 1 bis 12 oder Quartal 41 bis 44), nach dem Voranmeldungszeitraum der Firma */
export const getBetriebeUstStandardzeitraum = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(yearSchema)
  .handler(async ({ data }) => (await betriebeUstStandardzeitraum(data)).month);

/** Rangliste, Abhängigkeit und Zahlungsdauer je Kunde für „Auswertungen › Kunden“ */
export const getKundenBericht = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ zeitraum: zeitraumSchema }))
  .handler(({ data }) => kundenBericht(data.zeitraum, today()));
