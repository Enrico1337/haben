import type { z } from "zod";
import {
  belegKategorie,
  belegOhneSphaere,
  betriebeDerPositionen,
  bookingIssues,
  documentCancellation,
  documentFileProblem,
  countDocuments,
  getDocument,
  inVorlageLautKi,
  listDocuments,
  uploadDocument,
  type DocumentReference,
} from "../belege/index.ts";
import { type DocumentKind, sniff } from "../../storage.ts";
import { assetIdOfDocument } from "../buchhaltung/index.ts";
import { loadCompany, type Company } from "../stammdaten/index.ts";
import { fail, fileProblemFailure, notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import { db } from "../../db/index.ts";
import { documentQuerySchema, documentUploadSchema, type documentSchema, type documentSummarySchema } from "./belege-schemas.ts";

/*
 * Belege über die REST-API (#104): eigene Werkzeuge, Dokumentenarchive und Skripte liefern Eingangsbelege, die wie beim
 * Upload unter Belege als „Zu prüfen“ landen; dazu lesen sie den Stand. Prüfen, Buchen, Ändern und Löschen bleiben in
 * Haben, auf die Seite zeigt `url` in jeder Antwort.
 */

// „Kein Beleg“ (#2353) und der Hinweis „angekündigter Abschlag“ (#3398) geben die API nicht aus; ein einzelner Beleg
// kommt ohne die Spalten der Liste. Seit #3298 stehen `abgelegtAm`, `abgelegtGrund` und `inVorlage` auch an der
// Einzelansicht; `status` bleibt roh (`neu`).
type ListRow = Omit<Awaited<ReturnType<typeof listDocuments>>[number], "splitCount" | "ownAccount" | "keinBeleg" | "angekuendigterAbschlag" | "kursMonat">;
/** Mit der Rechtsform: bookingIssues meldet eine Entnahmezeile bei GmbH und UG wie das Buchen (#1975) */
type Loaded = NonNullable<Awaited<ReturnType<typeof getDocument>>> &
  Awaited<ReturnType<typeof documentCancellation>> & {
    company: Pick<Company, "rechtsform" | "kleinunternehmer" | "ohneVorsteuerabzug">;
    inVorlage: boolean;
    assetId: string | null;
    betriebe: Awaited<ReturnType<typeof betriebeDerPositionen>>;
    ohneSphaere: string | null;
  };

const DOCUMENT_NOT_FOUND = "Beleg nicht gefunden.";
const location = (id: string) => `/api/v1/belege/${id}`;

const backgroundWork = new Set<Promise<void>>();

/** KI-Auslesung und Textebene laufen nach der Antwort weiter, wie beim Upload in Haben; Fehler landen am Beleg oder im Log */
const inBackground = (work: Promise<void>) => {
  const tracked = work.catch((error: unknown) => console.error("Belegauslesung", error)).finally(() => backgroundWork.delete(tracked));
  backgroundWork.add(tracked);
};

/** Wartet auf offene Hintergrundarbeit der Beleg-API (Textebene, KI-Auslesung), bevor Tests die Tabellen leeren */
export async function drainDocumentBackgroundForTests(): Promise<void> {
  while (backgroundWork.size > 0) await Promise.all([...backgroundWork]);
}

function summaryOut(row: ListRow, baseUrl: string): z.output<typeof documentSummarySchema> {
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    status: row.status,
    abgelegtAm: row.abgelegtAm?.toISOString() ?? null,
    abgelegtGrund: row.abgelegtGrund,
    inVorlage: Boolean(row.inVorlage),
    booked: row.lockedAt !== null,
    extractionStatus: row.extractionStatus,
    supplierName: row.supplierName,
    invoiceNumber: row.invoiceNumber,
    documentDate: row.documentDate,
    category: row.category,
    currency: row.currency,
    gross: row.gross,
    externalSource: row.externalSource,
    externalId: row.externalId,
    uploadedAt: row.uploadedAt.toISOString(),
    bookedAt: row.lockedAt?.toISOString() ?? null,
    cancelledOn: row.cancelledOn,
    url: `${baseUrl}/belege/${row.id}`,
  };
}

function documentOut(
  { document, amounts, positionen, cancellation, reentryId, company, inVorlage, betriebe, ohneSphaere, assetId }: Loaded,
  request: ApiRequest,
): z.output<typeof documentSchema> {
  // Vorlagegrundlagen (#3298) haben keine Buchungspositionen: Kategorie und Zeilen bleiben leer, die Splits nur gespeichert
  const vorlagegrundlage = document.abgelegtAm !== null || inVorlage;
  return {
    ...summaryOut(
      { ...document, inVorlage, category: vorlagegrundlage ? null : belegKategorie(positionen), cancelledOn: cancellation?.date ?? null },
      request.baseUrl,
    ),
    size: document.size,
    extractedBy: document.extractedBy,
    extractionError: document.extractionError,
    supplierUstId: document.supplierUstId,
    dueDate: document.dueDate,
    payment: document.payment,
    note: document.note,
    net: document.net,
    tax: document.tax,
    vorsteuerAnteil: document.vorsteuerAnteil,
    vorsteuerAbzug: document.vorsteuerAbzug,
    amounts: amounts.map(({ taxRate, net, tax, vorsteuerAnteil }) => ({ taxRate, net, tax, vorsteuerAnteil })),
    lines: vorlagegrundlage
      ? []
      : positionen.map(({ category, description, taxRate, net, tax, vorsteuerAnteil }) => ({
          category,
          description,
          taxRate,
          net,
          tax,
          vorsteuerAnteil: vorsteuerAnteil ?? null,
        })),
    issues: document.lockedAt ? [] : bookingIssues({ ...document, inVorlage }, amounts, request.today, positionen, { ...company, betriebe, ohneSphaere }),
    replacedById: reentryId,
    replacesId: document.replacesDocumentId,
    assetId,
    updatedAt: document.updatedAt.toISOString(),
  };
}

/** Beleg mit Beträgen und Storno */
async function load(id: string): Promise<Loaded | null> {
  const loaded = await getDocument(id);
  if (!loaded) return null;
  const company = await loadCompany();
  return {
    ...loaded,
    ...(await documentCancellation(id)),
    company,
    inVorlage: await inVorlageLautKi(id),
    betriebe: await betriebeDerPositionen(db, loaded.positionen, company),
    ohneSphaere: await belegOhneSphaere(db, company, loaded.positionen),
    assetId: await assetIdOfDocument(id),
  };
}

async function respondWith(id: string, request: ApiRequest, status = 200, headers: Record<string, string> = {}): Promise<ApiResult> {
  const loaded = await load(id);
  if (!loaded) return notFound(DOCUMENT_NOT_FOUND);
  return ok(documentOut(loaded, request), status, headers);
}

export async function listDocumentsHandler(request: ApiRequest): Promise<ApiResult> {
  const query = validate(documentQuerySchema, request.query);
  if ("failure" in query) return query.failure;
  const { limit, offset, ...filter } = query.data;
  const [rows, total] = await Promise.all([listDocuments(filter, { limit, offset }), countDocuments(filter)]);
  return ok({ data: rows.map((row) => summaryOut(row, request.baseUrl)), total, limit, offset });
}

export async function getDocumentHandler(request: ApiRequest): Promise<ApiResult> {
  return respondWith(request.params.id!, request);
}

const sameReference = (document: Loaded["document"], reference: DocumentReference | null) =>
  reference === null || (document.externalSource === reference.externalSource && document.externalId === reference.externalId);

/**
 * Dieselbe Datei gibt es schon (Ablage nach SHA-256, ein Beleg je Datei). Ohne Referenz oder mit derselben ist das der
 * gewünschte Beleg: 200 wie beim Upload in Haben, der „schon vorhanden“ meldet. Mit einer anderen Referenz nicht: Ein
 * Werkzeug würde sich sonst den Beleg zu einem anderen Dokument merken, deshalb 409 mit dem vorhandenen Beleg.
 */
async function existing(id: string, reference: DocumentReference | null, request: ApiRequest): Promise<ApiResult> {
  const loaded = await load(id);
  if (!loaded) return notFound(DOCUMENT_NOT_FOUND);
  if (sameReference(loaded.document, reference)) return ok(documentOut(loaded, request), 200, { Location: location(id) });
  const { externalSource, externalId } = loaded.document;
  const known = externalSource ? `mit der Referenz ${externalSource}/${externalId}` : "ohne Referenz";
  return fail("conflict", `Diese Datei liegt in Haben schon als Beleg ${id} ${known} vor. Jede Datei gibt es nur einmal.`, {
    existingId: id,
    headers: { Location: location(id) },
  });
}

/** Endungen der Formate, die Haben annimmt; ein Datum wie „Rechnung 24.11.2026“ endet damit nicht auf einer. */
const DATEIENDUNG = /\.(?:pdf|jpe?g|png|webp|hei[cf]|xml)$/i;

/**
 * Anzeigename des Belegs. Werkzeuge mit festem Feldnamen schicken die Datei als „document.pdf“ und kennen den richtigen
 * Namen nur als eigenes Feld (#1904): Dann gilt der mitgeschickte Name. Pfadanteile und Steuerzeichen fallen weg, und
 * ohne Endung kommt die des erkannten Dateityps dazu. Bleibt nichts übrig, etwa bei einem leeren Platzhalter der Quelle,
 * gilt der Name aus dem Upload.
 */
function belegDateiname(wunsch: string, original: string, kind: DocumentKind): string {
  // Ein Zeilenumbruch im Namen landete sonst in der Liste und in Fehlermeldungen
  const bereinigt = wunsch.replace(/\p{Cc}/gu, "");
  const name = bereinigt.split(/[\\/]/).pop()?.trim() ?? "";
  if (!name.replace(DATEIENDUNG, "")) return original;
  if (DATEIENDUNG.test(name)) return name;
  const endung = kind === "jpeg" ? ".jpg" : `.${kind}`;
  // Platz für die Endung lassen, sonst schneidet das Speichern bei 200 Zeichen sie wieder ab
  return `${name.slice(0, 200 - endung.length)}${endung}`;
}

/** Neuer Beleg wie beim Upload unter Belege; mit externer Referenz idempotent */
export async function createDocumentHandler(request: ApiRequest): Promise<ApiResult> {
  const input = validate(documentUploadSchema, request.body);
  if ("failure" in input) return input.failure;
  const { note, externalSource, externalId } = input.data;
  // Genau eines der beiden Felder ist gesetzt (documentUploadSchema); Fehler nennen das Feld, in dem die Datei kam
  const field = input.data.datei ? "datei" : "file";
  const datei = (input.data.datei ?? input.data.file)!;
  const original = datei.name || "beleg";
  const bytes = new Uint8Array(await datei.arrayBuffer());
  const problem = documentFileProblem({ bytes, filename: original });
  if (problem) return fileProblemFailure(problem, field);

  const filename = belegDateiname(input.data.dateiname ?? "", original, sniff(bytes)!.kind);
  const reference = externalSource && externalId ? { externalSource, externalId } : null;
  const { id, duplicate } = await uploadDocument(request.actor, { bytes, filename }, { background: inBackground, note, ...(reference ? { reference } : {}) });
  if (duplicate) return existing(id, reference, request);
  return respondWith(id, request, 201, { Location: location(id) });
}
