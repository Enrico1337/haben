import { createFileRoute } from "@tanstack/react-router";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../../server/db/index.ts";
import { lesend } from "../../../server/lese-route.ts";
import { ersteSeite, vorschaubild } from "../../../server/modules/belege/index.ts";
import { loadFile } from "../../../server/storage.ts";
import { generatedPdf } from "../../../server/erzeugtes-pdf.ts";

const eingabe = z.object({ art: z.enum(["beleg", "rechnung"]), id: z.uuid() });

async function belegBild(id: string) {
  const [doc] = await db
    .select({ sha256: schema.documents.sha256, mimeType: schema.documents.mimeType })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return doc?.mimeType === "application/pdf" ? vorschaubild(doc.sha256, () => loadFile(doc.sha256)) : null;
}

/** Nur festgeschriebene Rechnungen: Ihr PDF liegt fertig vor und ändert sich nicht */
async function rechnungBild(id: string, grossFuer: string | null) {
  const [row] = await db
    .select({ number: schema.invoices.number, pdf: schema.invoices.pdf, sha256: schema.invoices.pdfSha256 })
    .from(schema.invoices)
    .where(eq(schema.invoices.id, id));
  const pdf = row?.number ? await generatedPdf(row.pdf, row.sha256) : null;
  if (!pdf) return null;
  if (!grossFuer) return vorschaubild(`rechnung:${id}`, async () => pdf);
  return ersteSeite(grossFuer, `rechnung:${id}`, async () => pdf);
}

const nichtGefunden = () => new Response("Nicht gefunden", { status: 404 });

/** Erste Seite eines PDF als kleines Bild (#2253): /api/vorschaubild/beleg/<id> oder /rechnung/<id>, diese mit ?gross lesbar */
export const Route = createFileRoute("/api/vorschaubild/$art/$id")({
  server: {
    handlers: {
      GET: lesend<"art" | "id">(async ({ request, params }, user) => {
        const angaben = eingabe.safeParse(params);
        if (!angaben.success) return nichtGefunden();
        const { art, id } = angaben.data;
        // Lesefehler können Belegtext enthalten. Die Liste zeigt bei 404 ihr Symbol.
        const bild = await (art === "beleg" ? belegBild(id) : rechnungBild(id, new URL(request.url).searchParams.has("gross") ? user.id : null)).catch(
          () => null,
        );
        if (bild === "ausgelastet") return new Response("Vorschau ausgelastet", { status: 429, headers: { "Cache-Control": "no-store" } });
        if (!bild) return nichtGefunden();
        return new Response(new Uint8Array("typ" in bild ? bild.bytes : bild), {
          headers: {
            "Content-Type": "typ" in bild ? bild.typ : "image/png",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
          },
        });
      }),
    },
  },
});
