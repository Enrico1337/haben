import { type Connection, request } from "./anfragen.ts";
import { contentType, type RawResponse } from "./antwort.ts";
import { isStatus } from "./error.ts";
import type { SevFile } from "./types.ts";

/** E-Rechnungs-XML einer Rechnung; null, wenn die Rechnung keine E-Rechnung ist. sevDesk liefert es roh oder in JSON verpackt. */
export async function invoiceXml(connection: Connection, path: string): Promise<SevFile | null> {
  const res = await xmlResponse(connection, path);
  if (!res) return null;
  const text = new TextDecoder().decode(res.bytes);
  const xml = contentType(res.headers).includes("json") ? unwrap(text) : text;
  if (!xml.trimStart().startsWith("<")) return null;
  return { bytes: new TextEncoder().encode(xml), mimeType: "application/xml", filename: null };
}

async function xmlResponse(connection: Connection, path: string): Promise<RawResponse | null> {
  try {
    return await request(connection, path, {}, "application/json, application/xml");
  } catch (e) {
    if (isStatus(e, 400, 404, 406, 422)) return null;
    throw e;
  }
}

function unwrap(text: string): string {
  try {
    const objects = (JSON.parse(text) as { objects?: unknown }).objects;
    return typeof objects === "string" ? objects : "";
  } catch {
    return "";
  }
}
