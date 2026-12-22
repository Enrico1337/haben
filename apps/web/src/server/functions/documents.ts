import { notFound } from "@tanstack/react-router";
import { BELEGKATEGORIEN, betriebeAktiv, kategorieMitKonto, kursUeberfaellig, type Kontenrahmen, PRIVATENTNAHME, privatZulaessig } from "@haben/core";
import { belegKursMonat, buchungsvorschau, kursAusstehend, lautBelegGelesen, loadInboxSettings } from "../modules/belege/index.ts";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  belegeMitGleicherNummer,
  belegliste,
  belegOhneSphaere,
  betriebeDerPositionen,
  bookDocument,
  cancelDocument,
  cancellationInputSchema,
  cancellationIssues,
  deleteDocument,
  deleteExtractionKey,
  detailVorlage,
  documentCancellation,
  documentIdsByText,
  documentInputSchema,
  documentNavigation,
  dauerbelegName,
  extractedAt,
  belegErkennung,
  extractionAvailable,
  extractionSettings,
  getDocument,
  loadExtractionLimits,
  pageBookingIssues,
  plannedCancellationDate,
  queueExtraction,
  queueOverview,
  reenterDocument,
  reextractQueued,
  resumeExtractionQueue,
  saveExtractionKey,
  storedExtractionSchema,
  supplierCategory,
  supplierPayment,
  supplierSuggestion,
  updateDocument,
  zeigtZahlungen,
} from "../modules/belege/index.ts";
import {
  belegGirocodeFuer,
  documentBankAllocations,
  documentIbanCheck,
  documentPaymentList,
  documentSepaTransfers,
  listSettlements,
  openAmount,
  reversalSchema,
  reverseSettlement,
  settleDocuments,
  settlementCandidates,
  settlementSchema,
  zahlungVonHandMoeglich,
} from "../modules/bank/index.ts";
import { authMiddleware, readMiddleware } from "../middleware.ts";
import { ownAccountsOverview } from "../modules/eigene-konten/index.ts";
import { listBetriebe, kostenstellenZurWahl } from "../modules/kostenstellen/index.ts";
import {
  extractionLimitsSchema,
  gbrPartnerNumberSchema,
  listContactChoices,
  listGbrPartners,
  loadCompany,
  saveExtractionLimits,
  setExtractionPaused,
} from "../modules/stammdaten/index.ts";
import { buchungenZu } from "../modules/buchhaltung/index.ts";
import { db, schema } from "../db/index.ts";
import { eq } from "drizzle-orm";
import { UserError } from "../errors.ts";
import { today } from "../today.ts";
import { detailId, textSucheSchema } from "./schemas.ts";
import { beleglisteSchema } from "../../lib/belegliste.ts";
import { inBackground } from "./hintergrund.ts";

/** Kategorien zur Auswahl, die Bezeichnung mit der Nummer des Kontos im Kontenrahmen der Firma (#1438) */
const categoryOptions = (kontenrahmen: Kontenrahmen) => BELEGKATEGORIEN.map((value) => ({ value, label: kategorieMitKonto(kontenrahmen, value) }));

export const getDocuments = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(beleglisteSchema)
  .handler(async ({ data, context }) => {
    const inbox = context.user.role === "inhaber" ? await loadInboxSettings() : null;
    return {
      ...(await belegliste(data, (await loadCompany()).kontenrahmen)),
      aiAvailable: await extractionAvailable(),
      queue: await queueOverview(),
      inbox: inbox?.enabled ? { username: inbox.username, folder: inbox.folder, lastRunAt: inbox.lastRunAt, lastError: inbox.lastError } : null,
    };
  });

/** Belege, die über Positionsbeschreibung oder Notiz zur Suche der Liste passen (#2075), solange die Liste im Browser sucht */
export const getDocumentTextHits = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(textSucheSchema)
  .handler(({ data }) => documentIdsByText(data.suche));

export const getDocumentDetail = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(detailId)
  .handler(async ({ data, context }) => {
    const result = await getDocument(data);
    if (!result) throw notFound();
    const company = await loadCompany();
    const { extraction, ...document } = result.document;
    const vorlage = await detailVorlage(data, result.document, extraction);
    const [asset] = await db.select({ id: schema.assets.id }).from(schema.assets).where(eq(schema.assets.documentId, data));
    const { cancellation, reentryId } = await documentCancellation(data);
    const kursMonat = result.document.status === "wartend" ? belegKursMonat(result.document) : null;
    const betriebe = result.document.lockedAt ? null : await betriebeDerPositionen(db, result.positionen, company);
    return {
      document,
      ...vorlage,
      // Laut KI gar kein Beleg (#2353), aus der Rohantwort, die auf dem Server bleibt
      ...(await belegErkennung(data)),
      // Der Prozentsatz steht am Beleg selbst (Altbestand); die Vorschau rechnet ihn wie gebucht
      privatanteilAmBeleg: result.document.privateShare !== 0,
      // Nur der Zeitpunkt der Auslesung, für den Hinweis neben den Belegdaten
      extractedAt: extractedAt(extraction),
      // Was die Auslesung als Gesamt und Steuer je Satz gelesen hat: Das Formular markiert diese Werte (#1975)
      lautBeleg: lautBelegGelesen(extraction),
      cancellation,
      reentryId,
      // Buchung des Belegs, Freigabe der Vorsteuer (#693) und Storno im Journal (#1855)
      buchungen: result.document.lockedAt ? ((await buchungenZu(["document", "freigabe", "belegzahlung"], [data])).get(data) ?? []) : [],
      sepaTransfers: await documentSepaTransfers(data),
      // Zahlungen über die Bank oder bar, je mit dem Weg zum Umsatz bzw. ins Kassenbuch (#2187)
      payments: zeigtZahlungen(result.document, cancellation !== null) ? await documentPaymentList(data) : null,
      // GiroCode zum Überweisen, solange der Beleg über die Bank offen ist; bezahlen kann nur der Inhaber (#1967)
      girocode: await belegGirocodeFuer(context.user.role, data, today()),
      // „Zahlung von Hand eintragen“ (#1867), solange der Beleg über das Konto offen ist und ein Konto dafür da ist
      zahlungVonHand: await zahlungVonHandMoeglich(context.user.role, { kind: "document", documentId: data }),
      // IBAN der E-Rechnung gegen die des Kontakts (#410)
      ibanCheck: await documentIbanCheck(data),
      // Bestätigter Umfang einschließlich ganzer Aufteilungen; der Storno prüft ihn erneut in seiner Transaktion.
      cancellationAllocations: result.document.lockedAt && !cancellation && result.document.payment === "bank" ? await documentBankAllocations(data) : [],
      // Was gegen einen Storno spricht; Bankzuordnungen werden nach ausdrücklicher Bestätigung mit aufgehoben.
      cancellationIssues: result.document.lockedAt && !cancellation ? cancellationIssues(result.document, result.positionen) : [],
      // Datum, das ein Storno heute bekäme: im noch offenen Zeitraum der Belegbuchung oder heute
      cancellationDate: result.document.lockedAt && !cancellation ? await plannedCancellationDate(data, today()) : null,
      today: today(),
      // Vor und zurück in der Reihenfolge der Belegliste
      navigation: await documentNavigation(data),
      assetId: asset?.id ?? null,
      privateShares: company.privateShares,
      rechtsform: company.rechtsform,
      // GbR: Gesellschafter zur Wahl beim Buchen eines privat bezahlten Belegs oder Privatanteils (#2540)
      gbrPartners: company.rechtsform === "gbr" && !result.document.lockedAt ? await listGbrPartners() : null,
      kleinunternehmer: company.kleinunternehmer,
      ohneVorsteuerabzug: company.ohneVorsteuerabzug,
      tageskurs: company.tageskurs,
      amounts: result.amounts,
      // Positionen des Belegs (#1975), `parentId` als Platz (ab 1) der Ausgangsposition; bei festgeschriebenem Altbestand
      // eine je Satz mit Kategorie und Konto des Belegs (positionenJeBeleg), sein Privatanteil steht dann am Beleg
      positionen: result.positionen,
      // Je Hinweis das Feld, an dem er liegt: Die Seite klappt dessen Abschnitt dafür auf (abschnittVon)
      issues: result.document.lockedAt
        ? []
        : pageBookingIssues({ ...result.document, inVorlage: vorlage.inVorlage }, result.amounts, today(), result.positionen, {
            ...company,
            betriebe: betriebe ?? new Map(),
            ohneSphaere: await belegOhneSphaere(db, company, result.positionen),
          }),
      // Wartend: Monat, auf dessen USt-Umrechnungskurs der Beleg wartet
      kursMonat,
      // Buchen jetzt hieße warten: Monat des noch nicht veröffentlichten Kurses, für die Rückfrage beim Buchen
      kursAusstehend: result.document.lockedAt ? null : kursAusstehend(result.document, company.tageskurs),
      // Der Kurs fehlt über die Warnschwelle hinaus (nur Anzeige, siehe KURS_UEBERFAELLIG_NACH_TAGEN)
      kursUeberfaellig: kursMonat !== null && kursUeberfaellig(kursMonat, today()),
      // Andere Belege desselben Lieferanten mit derselben Rechnungsnummer: Hinweis auf eine mögliche Dublette (#1314)
      gleicheNummer: await belegeMitGleicherNummer(result.document),
      categoryHint: result.document.lockedAt ? null : await supplierCategory(result.document),
      paymentHint: result.document.lockedAt ? null : await supplierPayment(result.document),
      aiAvailable: await extractionAvailable(),
      categories: categoryOptions(company.kontenrahmen),
      // Eine ganz private Position (#1975): nur im Einzelunternehmen, nur an einer Position, nicht als Kategorie des Belegs
      entnahme: privatZulaessig(company.rechtsform) ? { value: PRIVATENTNAHME, label: kategorieMitKonto(company.kontenrahmen, PRIVATENTNAHME) } : null,
      // Eigene Sachkonten (#270) zur Wahl bei der Kategorie und je Zeile der Aufteilung
      ownAccounts: (await ownAccountsOverview()).accounts,
      kostenstellen: await kostenstellenZurWahl(),
      // Die Betriebe mit ihrem Vorsteuerabzug für die Vorsteuervorschau des Entwurfs (#484); null ohne eingeschaltete Betriebe
      betriebe: betriebeAktiv(company) ? await listBetriebe() : null,
      // Vorschlag für „Neuen Lieferanten anlegen“ aus E-Rechnung oder Auslesung; die IBAN nur zum ausdrücklichen Übernehmen (#329)
      supplierSuggestion: result.document.lockedAt ? null : await supplierSuggestion(data),
      suppliers: await listContactChoices("lieferant"),
      // Aus einem Dauerbeleg angelegt: Name der Vorlage für den Verweis
      dauerbeleg: result.document.recurringDocumentId
        ? { id: result.document.recurringDocumentId, name: await dauerbelegName(result.document.recurringDocumentId) }
        : null,
    };
  });

/**
 * Mögliche Dublette zu den Eingaben im Formular, noch vor dem Speichern (#1314, #1378): Lieferant und Rechnungsnummer
 * wie gerade getippt oder ausgelesen; der Hinweis und der Buchungsdialog zeigen so nie einen alten Stand.
 */
export const checkSameInvoiceNumber = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      id: z.uuid(),
      supplierName: z.string().max(200),
      supplierUstId: z.string().max(50),
      supplierContactId: z.uuid().nullable(),
      invoiceNumber: z.string().max(100),
      gross: z.number().int(),
      recurringDocumentId: z.uuid().nullable(),
    }),
  )
  .handler(({ data }) => belegeMitGleicherNummer(data));

export const saveDocument = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), document: documentInputSchema }))
  .handler(async ({ data, context }) => {
    await updateDocument(context.user.id, data.id, data.document);
    return { ok: true };
  });

/** „So wird gebucht“ (#1975): die Buchungszeilen zum Stand des Formulars, ohne zu speichern */
export const previewDocumentBooking = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), document: documentInputSchema }))
  .handler(({ data }) => buchungsvorschau(data.id, data.document));

export const bookDocumentFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), gbrPartnerNumber: gbrPartnerNumberSchema.optional() }))
  .handler(async ({ data, context }) => {
    await bookDocument(context.user.id, data.id, { gbrPartnerNumber: data.gbrPartnerNumber });
    return { ok: true };
  });

export const deleteDocumentFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await deleteDocument(context.user.id, data);
    return { ok: true };
  });

/** Einstellungen › KI-Assistenten und API: welcher Anbieter Belege ausliest; ohne Schlüssel */
export const getExtractionSettings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => ({ ...(await extractionSettings()), limits: await loadExtractionLimits() }));

/** Zugang der KI-Auslesung in den Einstellungen; gilt nur, solange die Umgebung keinen Anbieter vorgibt */
export const saveExtractionKeyFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(storedExtractionSchema)
  .handler(async ({ data, context }) => {
    await saveExtractionKey(context.user.id, data);
    // Belege, die bis eben auf eine Auslesung gewartet haben, kommen jetzt dran
    inBackground(resumeExtractionQueue());
    return { ok: true };
  });

export const deleteExtractionKeyFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await deleteExtractionKey(context.user.id);
    return { ok: true };
  });

/** Grenzen des KI-Dienstes (#1735): Tokens je Anfrage, Anfragen und Tokens pro Minute; leer = keine Grenze */
export const saveExtractionLimitsFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(extractionLimitsSchema)
  .handler(async ({ data, context }) => {
    await saveExtractionLimits(context.user.id, data);
    // Mehr Arbeiter erlaubt: Sie fangen gleich an
    inBackground(resumeExtractionQueue());
    return { ok: true };
  });

const extractionMissing = () =>
  new UserError(
    "Die KI-Auslesung ist nicht eingerichtet: Zugang unter Einstellungen › KI-Assistenten und API oder ANTHROPIC_API_KEY bzw. EXTRACTION_BASE_URL.",
  );

/** „Mit KI neu auslesen“ an einem Beleg: vor allen Wartenden, denn wer auf den Beleg schaut, wartet darauf */
export const reextractDocument = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    if (!(await extractionAvailable())) throw extractionMissing();
    // Eine Vorlagegrundlage lehnt reextractQueued mit der Meldung aus dem Menü ab (#3386)
    const { work } = await reextractQueued(context.user.id, data);
    inBackground(work);
    return { ok: true };
  });

/** „Neu auslesen“ und „Fehlgeschlagene neu auslesen“ in der Belegliste: in der Reihenfolge der Liste beim Klick */
export const reextractDocuments = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.array(z.uuid()).min(1).max(10_000))
  .handler(async ({ data, context }) => {
    if (!(await extractionAvailable())) throw extractionMissing();
    const { queued, work } = await queueExtraction(context.user.id, data);
    inBackground(work);
    return { queued };
  });

/** Warteschlange der KI-Auslesung anhalten oder fortsetzen; ein laufender Beleg wird noch fertig */
export const pauseExtraction = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.boolean())
  .handler(async ({ data, context }) => {
    await setExtractionPaused(context.user.id, data);
    if (!data) inBackground(resumeExtractionQueue());
    return { ok: true };
  });

export const cancelDocumentFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), cancellation: cancellationInputSchema }))
  .handler(async ({ data, context }) => {
    await cancelDocument(context.user.id, data.id, data.cancellation, today());
    return { ok: true };
  });

export const reenterDocumentFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => ({ id: await reenterDocument(context.user.id, data) }));

/**
 * Verrechnung zweier Eingangsbelege ohne Zahlung (#274): Gutschrift und Rechnung gleichen sich aus,
 * ohne dass ein Bankumsatz entsteht. Gibt die Verrechnung samt Gegenbelegen zurück.
 */
export const settleDocumentsFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(settlementSchema)
  .handler(async ({ data, context }) => settleDocuments(context.user.id, data));

export const reverseSettlementFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(reversalSchema)
  .handler(async ({ data, context }) => {
    await reverseSettlement(context.user.id, data.id, data.date, data.note);
    return { ok: true };
  });

/** Verrechnungen eines Belegs und die offenen Belege desselben Lieferanten als Gegenbeleg */
export const getDocumentSettlements = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(async ({ data }) => ({
    settlements: await listSettlements(data),
    candidates: await settlementCandidates(data),
    open: await openAmount(data),
  }));
