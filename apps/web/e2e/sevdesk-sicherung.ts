import { aufzeichnenderFetch, SevdeskClient, sevdeskSicherungsplan, speicherImArbeitsspeicher, teilBauen, teileEinteilen } from "@haben/import";
import { json, sevdeskFakeFetch } from "../src/server/modules/archiv/test-sevdesk-api.ts";

/**
 * Eine kleine Sicherung, wie sevdesk-sicherung.js sie herunterlädt (#3629): der Plan läuft über die Aufzeichnung gegen ein
 * nachgestelltes Konto mit einem Kunden und einer bezahlten Rechnung samt PDF, in mehrere ZIP-Teile geteilt.
 */
export async function sevdeskSicherungTeile(): Promise<{ name: string; bytes: Uint8Array }[]> {
  const pdf = Buffer.from("%PDF-1.4\n% RE-WEB-1\n%%EOF\n").toString("base64");
  const rechnung = {
    id: "9101",
    objectName: "Invoice",
    invoiceNumber: "RE-WEB-1",
    contact: { id: "9001", objectName: "Contact" },
    invoiceDate: "2024-03-05T00:00:00+01:00",
    status: "1000",
    invoiceType: "RE",
    currency: "EUR",
    sumNet: "100.00",
    sumTax: "19.00",
    sumGross: "119.00",
    paidAmount: 119,
    payDate: "2024-03-20T00:00:00+01:00",
    taxType: "default",
  };
  const seite = sevdeskFakeFetch(({ path, list }) => {
    if (path === "/Contact") return list([{ id: "9001", name: "Web-Sicherung GmbH", customerNumber: "9001" }]);
    if (path === "/Invoice") return list([rechnung]);
    if (path === "/Invoice/9101/getPositions") return list([{ id: "1", taxRate: "19", sumNet: "100", sumTax: "19" }]);
    if (path === "/Invoice/9101/getPdf") return json({ objects: { filename: "RE-WEB-1.pdf", mimeType: "application/pdf", base64encoded: true, content: pdf } });
    return undefined;
  });
  const speicher = speicherImArbeitsspeicher();
  const origin = "https://my.sevdesk.de";
  const { fetch } = aufzeichnenderFetch({ fetch: seite, speicher, origin, baseUrl: `${origin}/api/v1` });
  const stichtag = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  await sevdeskSicherungsplan(new SevdeskClient({ apiKey: "web-sitzung", baseUrl: `${origin}/api/v1`, fetch, minIntervalMs: 0, maxRetries: 0 }), { stichtag });
  const einteilung = teileEinteilen(
    [...speicher.antworten].map(([k, a]) => [k, a.body.byteLength]),
    400,
  );
  const kopf = { sicherung: crypto.randomUUID(), erstellt: new Date().toISOString(), stichtag, origin };
  return einteilung.map((schluessel, n) => ({
    name: `sevdesk-sicherung-${stichtag}-teil-${String(n + 1).padStart(2, "0")}.zip`,
    bytes: teilBauen(
      kopf,
      n + 1,
      einteilung.length,
      schluessel.map((k) => [k, speicher.antworten.get(k)!]),
    ),
  }));
}
