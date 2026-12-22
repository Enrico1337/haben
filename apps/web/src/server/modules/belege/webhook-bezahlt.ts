import { documentListStatus } from "@haben/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { paidByTarget } from "../rechnungen/index.ts";
import { melden, WEBHOOK_ACTOR } from "../webhooks/index.ts";

/**
 * Abgleich für das Webhook-Ereignis beleg.bezahlt (#3499), wie bezahltMelden für Rechnungen: meldet im Takt des Zustellers
 * jeden gebuchten, nicht stornierten Beleg einmal, sobald nichts mehr offen ist. Über das Geschäftskonto zählt der
 * Zahlungsstand der Belegliste; bar oder privat bezahlt ist ein Beleg mit dem Buchen. webhook_beleg_bezahlt merkt sich
 * gemeldete Belege, auch ohne Abonnenten. Gibt die Zahl der Belege zurück, für die eine Zustellung entstand.
 */
export async function belegBezahltMelden(): Promise<number> {
  const d = schema.documents;
  const kandidaten = await db
    .select({ id: d.id, payment: d.payment, gross: d.gross })
    .from(d)
    .leftJoin(schema.documentCancellations, eq(schema.documentCancellations.documentId, d.id))
    .where(
      and(
        eq(d.status, "gebucht"),
        isNull(schema.documentCancellations.documentId),
        sql`not exists (select 1 from webhook_beleg_bezahlt b where b.document_id = ${d.id})`,
      ),
    );
  const paid = await paidByTarget(
    "document_id",
    kandidaten.filter((k) => k.payment === "bank").map((k) => k.id),
  );
  const bezahlt = kandidaten.filter((k) => k.payment !== "bank" || documentListStatus(k.gross, paid.get(k.id) ?? 0) === "bezahlt");
  if (bezahlt.length === 0) return 0;
  return withActor(WEBHOOK_ACTOR, async (tx) => {
    const neu = await tx
      .insert(schema.webhookBelegBezahlt)
      .values(bezahlt.map((k) => ({ documentId: k.id })))
      .onConflictDoNothing()
      .returning({ documentId: schema.webhookBelegBezahlt.documentId });
    // Nacheinander: alle Meldungen laufen in derselben Transaktion
    const zustellungen: number[] = [];
    for (const { documentId } of neu) zustellungen.push(await melden(tx, "beleg.bezahlt", documentId));
    return zustellungen.filter((n) => n > 0).length;
  });
}
