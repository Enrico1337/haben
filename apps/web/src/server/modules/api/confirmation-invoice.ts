import { inMillis, LINE_DETAIL_MAX } from "@haben/core";
import { z } from "zod";
import { isUniqueViolation } from "../../errors.ts";
import {
  ConfirmationInvoiceError,
  confirmationToInvoice,
  draftSchema,
  externalReferenceSchema,
  findInvoiceByReference,
  getOrderConfirmation,
  LineDetailError,
  paidIssues,
} from "../rechnungen/index.ts";
import { fail, notFound, validate, type ApiRequest, type ApiResult } from "./http.ts";
import { respondCreated, respondToReference } from "./invoices.ts";
import type { ApiRoute } from "./routes.ts";
import { requestSchemas } from "./schemas.ts";

/*
 * Rechnungsentwurf zur Auftragsbestätigung über die REST-API (#2828): derselbe Weg wie „Rechnung erstellen“ an der
 * Bestätigung in Haben (confirmationToInvoice). Geändert wird der Entwurf nur in Haben; was ein Dienst setzen muss (bereits bezahlt,
 * Fußtext, #3530), setzt er beim Anlegen. Einen bereits bezahlten Entwurf mit Referenz schreibt POST /rechnungen/{id}/festschreiben fest.
 */

const position = z.int().min(1).max(10_000).describe("Nummer der Position in der Auftragsbestätigung");
const createSchema = z
  .strictObject({
    quantities: z
      .array(
        z.strictObject({
          position,
          quantity: inMillis(z.int().min(0).max(1_000_000_000)).describe("Menge in Tausendsteln: 1 Stück = 1000; 0 = nicht berechnen"),
        }),
      )
      .max(500)
      .optional()
      .describe(
        "Menge je Position; nicht genannte Positionen fehlen in der Rechnung. Fehlt = je Position, was noch nicht berechnet ist (auch nicht in Entwürfen)",
      ),
    lineDetails: z
      .array(z.strictObject({ position, detail: z.string().trim().min(1).max(LINE_DETAIL_MAX).describe("Text, etwa Seriennummern") }))
      .max(500)
      .optional()
      .describe("Text je Position, in einer neuen Zeile an deren Positionstext angehängt (im PDF unter der Bezeichnung, in der E-Rechnung BT-154)"),
    deliveryAddress: draftSchema.shape.deliveryAddress
      .removeDefault()
      .optional()
      .describe("Lieferanschrift dieser Rechnung wie bei Rechnungsentwürfen; fehlt = die der Bestätigung, null = wie Rechnungsanschrift"),
    paymentMethod: z
      .enum(["ueberweisung", "bereits_bezahlt"])
      .optional()
      .describe("Zahlungsart; bereits_bezahlt erfordert paidVia und paidOn. Fehlt = ueberweisung; Lastschrift wählst du in Haben"),
    paidVia: draftSchema.shape.paidVia.removeDefault().optional().describe("Bei bereits_bezahlt: Zahlungsdienstleister (z. B. eBay) oder bar"),
    paidOn: draftSchema.shape.paidOn.removeDefault().optional().describe("Bei bereits_bezahlt: Zahlungsdatum JJJJ-MM-TT, auch vor dem Rechnungsdatum"),
    note: draftSchema.shape.note.optional().describe("Fußtext unter den Summen; fehlt = Verweis auf die Auftragsbestätigung"),
    externalSource: externalReferenceSchema.shape.externalSource.optional().describe("Quellsystem; nur zusammen mit externalId"),
    externalId: externalReferenceSchema.shape.externalId
      .optional()
      .describe(
        "Vorgang im Quellsystem, je Rechnung eine eigene; mit externalSource eindeutig, ein zweiter Aufruf liefert die vorhandene Rechnung (storniert: 409)",
      ),
  })
  .refine((d) => (d.externalSource === undefined) === (d.externalId === undefined), {
    message: "externalSource und externalId nur zusammen angeben",
    path: ["externalId"],
  })
  .superRefine((d, ctx) => {
    if (d.paymentMethod === "bereits_bezahlt") paidIssues(d, ctx);
  })
  .register(requestSchemas, { id: "OrderConfirmationInvoiceCreate" });

async function create(request: ApiRequest): Promise<ApiResult> {
  const parsed = validate(createSchema, request.body);
  if ("failure" in parsed) return parsed.failure;
  const { externalSource, externalId, paymentMethod, paidVia, paidOn, ...options } = parsed.data;
  const reference = externalSource !== undefined && externalId !== undefined ? { externalSource, externalId } : undefined;
  const existing = reference && (await findInvoiceByReference(reference));
  if (existing) return respondToReference(existing.id, request);
  if (!(await getOrderConfirmation(request.params.id!))) return notFound("Auftragsbestätigung nicht gefunden.");
  try {
    const invoice = await confirmationToInvoice(request.actor, request.params.id!, request.today, {
      ...options,
      payment: { paymentMethod, paidVia, paidOn },
      reference,
    });
    return respondCreated(invoice.id, request);
  } catch (error) {
    // Gleichzeitig mit derselben Referenz: Die andere Anfrage hat den Entwurf am eindeutigen Index schon angelegt
    const winner = reference && isUniqueViolation(error, "invoices_external_ref") ? await findInvoiceByReference(reference) : null;
    if (winner) return respondToReference(winner.id, request);
    if (error instanceof LineDetailError)
      return fail("unprocessable", error.message, { issues: error.felder.map((path) => ({ path, message: error.message })) });
    if (error instanceof ConfirmationInvoiceError) return fail("conflict", error.message);
    throw error;
  }
}

export const CONFIRMATION_INVOICE_ROUTES: ApiRoute[] = [
  {
    method: "POST",
    path: "/auftragsbestaetigungen/{id}/rechnung",
    scope: "rechnungen:entwuerfe",
    tag: "Auftragsbestätigungen",
    summary: "Rechnungsentwurf zur Auftragsbestätigung anlegen",
    description:
      "Wie „Rechnung erstellen“ an der Bestätigung in Haben: Kunde, Positionen mit Einzelpreis, Rabatt und Steuersatz, Referenzen und Umsatzsteuer aus der Bestätigung, Datum heute, die Menge je Position aus quantities oder alles noch nicht Berechnete. Mehrere Rechnungen je Bestätigung sind möglich; GET /auftragsbestaetigungen/{id} nennt je Position invoiced. Mit paymentMethod bereits_bezahlt und externer Referenz schreibt POST /rechnungen/{id}/festschreiben den Entwurf fest; ändern lässt er sich nur in Haben.",
    requestBody: "OrderConfirmationInvoiceCreate",
    responses: {
      201: { schema: "Invoice", description: "Entwurf angelegt; Location führt zur Rechnung" },
      200: { schema: "Invoice", description: "Mit derselben externen Referenz gibt es schon eine nicht stornierte Rechnung; sie kommt unverändert zurück" },
    },
    errors: {
      409: "Nichts mehr zu berechnen, das Angebot der Bestätigung wird schon am Angebot (Rechnung aus Angebot, Abschlag, Schlussrechnung) oder über eine andere Auftragsbestätigung desselben Angebots abgerechnet, ein fester Rabatt passt nicht zu einer Teilmenge, oder die Rechnung zur externen Referenz ist storniert (existingId nennt sie)",
      422: "quantities oder lineDetails nennt eine Position außerhalb der Bestätigung bzw. dieser Rechnung, eine Position zweimal oder macht ihren Text zu lang (issues nennt das Feld)",
    },
    handler: create,
  },
];
