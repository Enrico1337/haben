import { z } from "zod";
import { EntpackGrenzeError, entpackBudget, unzipBegrenzt } from "../../entpack-grenze.ts";
import {
  antwortAlsResponse,
  auftragNachPdf,
  SEV_WEB_FORMAT,
  SEV_WEB_TEILE_HOECHSTENS,
  SEV_WEB_VERSION,
  type SevWebAntwort,
  sevWebSchluessel,
} from "./format.ts";

/*
 * Haben liest die Teile einer Sicherung aus der Web-Oberfläche von sevDesk (#3629) und spielt die Antworten über
 * wiedergabeFetch in den SevdeskClient ein, statt mit API-Token zu fragen. Fehlt eine Antwort, meldet der fetch 410
 * mit dem Schlüssel: Der Client wirft dann wie bei einem Fehler von sevDesk, und der Umzug führt den Beleg unter den
 * fehlgeschlagenen.
 */

export class SevdeskWebSicherungError extends Error {}

const manifestSchema = z
  .looseObject({
    format: z.string(),
    version: z.number().int(),
    sicherung: z.string().min(1),
    teil: z.number().int().min(1),
    teile: z.number().int().min(1).max(SEV_WEB_TEILE_HOECHSTENS),
    erstellt: z.string(),
    stichtag: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((m) => m.teil <= m.teile);

/** Gültiger Fetch-Header-Wert (ByteString ohne NUL, CR, LF), sonst wirft Headers.set beim Wiedergabe-Lauf */
const headerWert = z.string().regex(/^[^\0\r\n\u0100-\uffff]*$/);

const eintragSchema = z.object({
  schluessel: z.string().min(1),
  status: z.number().int().min(200).max(599),
  contentType: headerWert.nullable(),
  contentDisposition: headerWert.nullable(),
  datei: z.string().min(1),
});

export interface SevWebSicherung {
  sicherung: string;
  erstellt: string;
  stichtag: string;
  antworten: Map<string, SevWebAntwort>;
}

const decoder = new TextDecoder();

function json(files: Record<string, Uint8Array>, name: string, teil: string): unknown {
  const bytes = files[name];
  if (!bytes) throw new SevdeskWebSicherungError(`${teil}: ${name} fehlt – das ist keine Sicherung aus dem Skript für sevDesk.`);
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    throw new SevdeskWebSicherungError(`${teil}: ${name} ist kein gültiges JSON.`);
  }
}

function entpacken(part: { name: string; bytes: Uint8Array }, budget: ReturnType<typeof entpackBudget>): Record<string, Uint8Array> {
  try {
    return unzipBegrenzt(part.bytes, budget);
  } catch (error) {
    if (error instanceof EntpackGrenzeError) throw new SevdeskWebSicherungError(`${part.name}: entpackt viel größer als die ZIP-Datei, wird nicht gelesen.`);
    throw new SevdeskWebSicherungError(`${part.name}: keine gültige ZIP-Datei.`);
  }
}

/** Liest alle Teile einer Sicherung; sie müssen vollständig sein und aus demselben Lauf stammen. Doppelte Teile zählen einmal. */
export function leseSevdeskSicherung(parts: { name: string; bytes: Uint8Array }[]): SevWebSicherung {
  if (parts.length === 0) throw new SevdeskWebSicherungError("Keine Datei ausgewählt.");
  const budget = entpackBudget(parts.reduce((sum, p) => sum + p.bytes.length, 0));
  const antworten = new Map<string, SevWebAntwort>();
  const gelesen = new Set<number>();
  const koepfe: z.infer<typeof manifestSchema>[] = [];
  for (const part of parts) {
    const files = entpacken(part, budget);
    const manifest = manifestSchema.safeParse(json(files, "manifest.json", part.name));
    if (!manifest.success || manifest.data.format !== SEV_WEB_FORMAT)
      throw new SevdeskWebSicherungError(`${part.name}: keine Sicherung aus dem Skript für sevDesk.`);
    const m = manifest.data;
    if (m.version > SEV_WEB_VERSION)
      throw new SevdeskWebSicherungError(`${part.name}: Die Sicherung hat Version ${m.version}; diese Version von Haben liest bis Version ${SEV_WEB_VERSION}.`);
    const erster = koepfe[0];
    if (erster && (erster.sicherung !== m.sicherung || erster.teile !== m.teile))
      throw new SevdeskWebSicherungError(`${part.name} gehört zu einer anderen Sicherung. Lade nur die Teile eines Laufs zusammen hoch.`);
    koepfe.push(m);
    gelesen.add(m.teil);
    const eintraege = z.array(eintragSchema).safeParse(json(files, "anfragen.json", part.name));
    if (!eintraege.success) throw new SevdeskWebSicherungError(`${part.name}: anfragen.json hat ein unerwartetes Format.`);
    for (const e of eintraege.data) {
      const body = Object.hasOwn(files, e.datei) ? files[e.datei] : undefined;
      if (!body) throw new SevdeskWebSicherungError(`${part.name}: ${e.datei} fehlt.`);
      antworten.set(e.schluessel, { status: e.status, contentType: e.contentType, contentDisposition: e.contentDisposition, body });
    }
  }
  const kopf = koepfe[0]!;
  const fehlend = Array.from({ length: kopf.teile }, (_, i) => i + 1).filter((t) => !gelesen.has(t));
  if (fehlend.length)
    throw new SevdeskWebSicherungError(
      `Es fehlen ${fehlend.length === 1 ? "Teil" : "die Teile"} ${fehlend.join(", ")} von ${kopf.teile}. Lade alle Teile der Sicherung zusammen hoch.`,
    );
  return { sicherung: kopf.sicherung, erstellt: kopf.erstellt, stichtag: kopf.stichtag, antworten };
}

/** fetch für den SevdeskClient aus einer Sicherung; `fehlend` sammelt die Schlüssel, die nicht darin stehen */
export function wiedergabeFetch(sicherung: Pick<SevWebSicherung, "antworten">, baseUrl: string): { fetch: typeof fetch; fehlend: string[] } {
  const fehlend: string[] = [];
  const nachPdf = auftragNachPdf();
  const wiedergabe = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    const schluessel = nachPdf(sevWebSchluessel(init.method ?? "GET", url, baseUrl));
    const antwort = sicherung.antworten.get(schluessel);
    if (antwort) return antwortAlsResponse(antwort);
    fehlend.push(schluessel);
    const message = `Nicht in der Sicherung: ${schluessel}. Führe das Skript in sevDesk aus der aktuellen Version von Haben erneut aus.`;
    return new Response(JSON.stringify({ error: { message } }), { status: 410, headers: { "content-type": "application/json" } });
  };
  return { fetch: wiedergabe as typeof fetch, fehlend };
}
