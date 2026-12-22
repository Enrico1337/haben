import { z } from "zod";
import { LINE_DETAIL_MAX } from "@haben/core";
import { draftSchema, externalReferenceSchema, findInvoiceByReference, getQuote, LineDetailError, QuoteError, quoteToInvoice } from "../rechnungen/index.ts";
import { isUniqueViolation } from "../../errors.ts";
import { fail, notFound, validate, type ApiRequest, type ApiResult } from "./http.ts";
import { respondCreated, respondToReference } from "./invoices.ts";
import type { ApiRoute } from "./routes.ts";
import { lineInputSchema, requestSchemas } from "./schemas.ts";

/*
 * Rechnungsentwurf aus einem Angebot über die REST-API (#2432): derselbe Weg wie „Rechnung aus Angebot“ in Haben
 * (quoteToInvoice), nur die Rechnung über alles. Abschlags- und Schlussrechnung sowie Änderungen am Entwurf bleiben in Haben.
 */

const quoteInvoiceCreateSchema = z
  .object({
    choices: z
      .array(z.number().int().min(1).max(200))
      .max(200)
      .optional()
      .describe("Gewählte optionale und alternative Positionen (Nummer der Position im Angebot); fehlt = die gespeicherte Auswahl"),
    lines: z
      .array(lineInputSchema)
      .max(200)
      .optional()
      .describe("Zusatzzeilen nach den Positionen des Angebots; ein Gesamtrabatt des Angebots gilt auch für sie"),
    lineDetails: z
      .array(
        z
          .object({
            position: z.number().int().min(1).max(200).describe("Nummer der Position im Angebot, wie bei choices"),
            detail: z.string().trim().min(1).max(LINE_DETAIL_MAX).describe("Text, etwa Seriennummern"),
          })
          .strict(),
      )
      .max(200)
      .optional()
      .describe(
        "Text je Position, in einer neuen Zeile an deren Positionstext angehängt (im PDF unter der Bezeichnung, in der E-Rechnung BT-154), etwa Seriennummern",
      ),
    deliveryAddress: draftSchema.shape.deliveryAddress
      .removeDefault()
      .optional()
      .describe(
        "Lieferanschrift dieser Rechnung wie bei Rechnungsentwürfen (name, adresszusatz, strasse, plz, ort, land); fehlt = die des Angebots, null = wie Rechnungsanschrift",
      ),
    externalSource: externalReferenceSchema.shape.externalSource.optional().describe("Quellsystem; nur zusammen mit externalId"),
    externalId: externalReferenceSchema.shape.externalId
      .optional()
      .describe("Vorgang im Quellsystem; mit externalSource eindeutig, ein zweiter Aufruf liefert die vorhandene Rechnung (storniert: 409)"),
  })
  .strict()
  .refine((d) => (d.externalSource === undefined) === (d.externalId === undefined), {
    message: "externalSource und externalId nur zusammen angeben",
    path: ["externalId"],
  })
  .register(requestSchemas, { id: "QuoteInvoiceCreate" });

async function createInvoiceFromQuoteHandler(request: ApiRequest): Promise<ApiResult> {
  const parsed = validate(quoteInvoiceCreateSchema, request.body);
  if ("failure" in parsed) return parsed.failure;
  const { choices, lines, lineDetails, deliveryAddress, externalSource, externalId } = parsed.data;
  const reference = externalSource !== undefined && externalId !== undefined ? { externalSource, externalId } : undefined;
  const existing = reference && (await findInvoiceByReference(reference));
  if (existing) return respondToReference(existing.id, request);
  if (!(await getQuote(request.params.id!))) return notFound("Angebot nicht gefunden.");
  try {
    const extraLines = lines?.map((line) => ({ ...line, discount: null }));
    const invoice = await quoteToInvoice(request.actor, request.params.id!, request.today, null, {
      choices: choices ?? null,
      extraLines,
      lineDetails,
      reference,
      deliveryAddress,
    });
    return respondCreated(invoice.id, request);
  } catch (error) {
    // Gleichzeitig mit derselben Referenz: Die andere Anfrage hat den Entwurf angelegt, entweder am eindeutigen Index
    // oder, weil sie das Angebot zuerst gesperrt hat, an „bereits eine Rechnung“
    const raced = reference && (isUniqueViolation(error, "invoices_external_ref") || error instanceof QuoteError);
    const winner = raced ? await findInvoiceByReference(reference) : null;
    if (winner) return respondToReference(winner.id, request);
    if (error instanceof LineDetailError)
      return fail("unprocessable", error.message, { issues: error.felder.map((path) => ({ path, message: error.message })) });
    if (error instanceof QuoteError) return fail("conflict", error.message);
    throw error;
  }
}

export const QUOTE_INVOICE_ROUTES: ApiRoute[] = [
  {
    method: "POST",
    path: "/angebote/{id}/rechnung",
    scope: "rechnungen:entwuerfe",
    tag: "Angebote",
    summary: "Rechnungsentwurf aus einem Angebot anlegen",
    description:
      "Wie „Rechnung aus Angebot“ in Haben: Kunde, Positionen samt Rabatten, Referenzen und Umsatzsteuer aus dem festgeschriebenen Angebot, Datum heute; das Angebot gilt danach als angenommen. Zusatzzeilen folgen den Positionen, lineDetails hängt Text an einzelne Positionen an. Der Entwurf lässt sich nur in Haben ändern; festgeschrieben und versendet wird er wie jeder API-Entwurf in Haben, ein bereits bezahlter mit externer Referenz auch über POST /rechnungen/{id}/festschreiben.",
    requestBody: "QuoteInvoiceCreate",
    responses: {
      201: { schema: "Invoice", description: "Entwurf angelegt; Location führt zur Rechnung" },
      200: { schema: "Invoice", description: "Mit derselben externen Referenz gibt es schon eine nicht stornierte Rechnung; sie kommt unverändert zurück" },
    },
    errors: {
      409: "Das Angebot ist Entwurf, abgelehnt, durch eine neue Revision ersetzt oder schon abgerechnet, zu einer seiner Auftragsbestätigungen gibt es schon eine Rechnung, es hat festgeschriebene Abschläge (dann die Schlussrechnung in Haben), oder die Rechnung zur externen Referenz ist storniert (existingId nennt sie)",
      422: "Die Auswahl passt nicht zu den Positionen des Angebots, oder mit den Zusatzzeilen wären es mehr als 200 Positionen oder der Gesamtrabatt läge über der Summe, oder lineDetails nennt eine Position außerhalb des Auftrags oder macht ihren Text zu lang (issues nennt das Feld)",
    },
    handler: createInvoiceFromQuoteHandler,
  },
];
