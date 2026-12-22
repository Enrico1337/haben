import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import type { ArchiveFile } from "./export-zip.ts";

/** Nur der erfolgreiche Echtversand der GbR ist ein Nachweis. Das Transferticket bleibt auch ohne Protokoll-PDF erhalten. */
export async function* gewstNachweis(year: number): AsyncGenerator<ArchiveFile> {
  const a = schema.annualSubmissions;
  const [sendung] = await db
    .select({
      zeit: a.createdAt,
      ticket: a.transferTicket,
      xml: a.requestXml,
      antwort: a.serverResponseXml,
      pdf: a.protocolPdf,
    })
    .from(a)
    .where(and(eq(a.year, year), eq(a.form, "gewst"), eq(a.kind, "send"), eq(a.ok, true), sql`${a.figures} ? 'gbrGewerbesteuer'`));
  if (!sendung) return;
  const ordner = "steuer/gewerbesteuer";
  const datei = (name: string, inhalt: string) => ({ path: `${ordner}/${name}`, content: new TextEncoder().encode(inhalt), compress: true });
  yield datei(
    "nachweis.json",
    `${JSON.stringify(
      {
        formular: "GewSt 1 A",
        jahr: year,
        protokolliertAm: sendung.zeit.toISOString(),
        transferticket: sendung.ticket,
      },
      null,
      2,
    )}\n`,
  );
  yield datei("erklaerung.xml", sendung.xml);
  if (sendung.antwort) yield datei("antwort.xml", sendung.antwort);
  if (sendung.pdf) yield { path: `${ordner}/protokoll.pdf`, content: sendung.pdf, compress: false };
}
