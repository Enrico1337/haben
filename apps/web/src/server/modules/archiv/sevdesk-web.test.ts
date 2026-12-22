import {
  aufzeichnenderFetch,
  SevdeskClient,
  sevdeskSicherungsplan,
  type SevWebAntwort,
  speicherImArbeitsspeicher,
  teilBauen,
  teileEinteilen,
} from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ausVorlage from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/beleg-aus-vorlage.json";
import bankLog from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account-transaction-log.json";
import bankUmsatz from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account-transaction.json";
import bankKonto from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/check-account.json";
import feed from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/feed.json";
import mahnungen from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/mahnung-mit-rechnung.json";
import dauerbelege from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/beleg-wiederkehrend-rv.json";
import tagRelation from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/tag-relation.json";
import tag from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/tag.json";
import voranmeldungen from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/vat-report.json";
import vorlagenWkr from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/rechnungsvorlage-wkr.json";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, type SevdeskFakeRequest, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * #3629, Akzeptanzkriterium: Eine Sicherung aus der Web-Oberfläche ergibt dieselben Belege, Kontakte, Zahlungen und
 * Dateien wie ein Abruf über die API desselben Kontos. Dieselben Antworten laufen einmal mit Token durch den Client und
 * einmal über das Skript (Sicherungsplan, Aufzeichnung, ZIP-Teile) und die Wiedergabe in Haben. Ruft der Umzug etwas auf,
 * das der Plan nicht sichert, fehlt es in der Wiedergabe, und die Bestände weichen ab.
 */

const TOKEN = "0123456789abcdef0123456789abcdef";
const PDF = (name: string) => new TextEncoder().encode(`%PDF-1.4\n% ${name}\n%%EOF\n`);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]);
const pdfAntwort = (name: string) =>
  json({ objects: { filename: `${name}.pdf`, mimeType: "application/pdf", base64encoded: true, content: Buffer.from(PDF(name)).toString("base64") } });

/** Zwölf Rechnungen: ab zehn holt der Umzug die Positionen im Massenabruf; eine passt nicht zur Summe und kommt einzeln */
const RECHNUNGEN = Array.from({ length: 12 }, (_, n) => ({
  id: String(101 + n),
  objectName: "Invoice",
  invoiceNumber: `RE-${1001 + n}`,
  contact: { id: "7", objectName: "Contact" },
  invoiceDate: `2024-0${1 + (n % 9)}-05T00:00:00+01:00`,
  timeToPay: "14",
  status: n % 3 === 0 ? "1000" : "200",
  invoiceType: "RE",
  currency: "EUR",
  sumNet: "100.00",
  sumTax: "19.00",
  sumGross: "119.00",
  paidAmount: n % 3 === 0 ? 119 : 0,
  payDate: n % 3 === 0 ? "2024-03-20T00:00:00+01:00" : null,
  taxType: "default",
}));
const position = (rechnung: string, sumNet: string) => ({
  id: `p${rechnung}`,
  objectName: "InvoicePos",
  invoice: { id: rechnung, objectName: "Invoice" },
  taxRate: "19",
  sumNet,
  sumTax: "19",
  accountingType: { id: "ID_70", objectName: "AccountingType" },
});

const GUTSCHRIFT = {
  id: "201",
  objectName: "CreditNote",
  creditNoteNumber: "GU-1",
  contact: { id: "7", objectName: "Contact" },
  creditNoteDate: "2024-05-02T00:00:00+02:00",
  status: "1000",
  sumNet: "-50.00",
  sumTax: "-9.50",
  sumGross: "-59.50",
  bookingCategory: "ACCOUNTING_TYPE",
  accountingType: { id: "ID_71", objectName: "AccountingType" },
};

const BELEG = {
  id: "301",
  objectName: "Voucher",
  voucherDate: "2024-02-10T00:00:00+01:00",
  supplier: { id: "12", objectName: "Contact" },
  supplierName: "Bürohaus GmbH",
  description: "B-2024-17",
  document: { id: "880", objectName: "Document" },
  status: "100",
  sumNet: "100.00",
  sumTax: "19.00",
  sumGross: "119.00",
  paidAmount: 0,
  creditDebit: "C",
  voucherType: "VOU",
  currency: "EUR",
};

const AUFTRAG = {
  id: "401",
  objectName: "Order",
  orderNumber: "AN-1",
  orderType: "AN",
  status: "200",
  orderDate: "2024-01-20T00:00:00+01:00",
  contact: { id: "7", objectName: "Contact" },
  sumNet: "0",
  sumTax: "0",
  sumGross: "0",
  currency: "EUR",
};

const mitJahr = (r: Record<string, unknown>) => ({ ...r, reportingYear: "2024", reportingPeriodCode: "monthly" });

/** Ein Konto in Buchhaltungsversion 1.0 mit allem, was der Umzug abruft */
function konto({ path, url, list }: SevdeskFakeRequest): Response | undefined {
  const q = url.searchParams;
  switch (path) {
    case "/Contact":
      return list([
        { id: "7", name: "Berliner Kindl GmbH", customerNumber: "1001" },
        { id: "12", name: "Bürohaus GmbH" },
        ...vorlagenWkr.map((v, n) => ({ id: v.invoice.contact.id, name: `Kunde ${n + 1}`, customerNumber: String(2001 + n) })),
      ]);
    case "/ContactAddress":
      return list([{ id: 1, contact: { id: "7", objectName: "Contact" }, street: "Weg 2", zip: "50667", city: "Köln", country: { id: 1, code: "de" } }]);
    case "/CommunicationWay":
      return list([{ id: 1, contact: { id: "7" }, type: "EMAIL", value: "kindl@example.com", main: true }]);
    case "/Invoice":
      if (q.get("invoiceType") === "MA") return list([mahnungen[0]!.invoice]);
      if (q.get("invoiceType") === "WKR") return list(vorlagenWkr.map((v) => v.invoice));
      return list(RECHNUNGEN);
    case "/InvoicePos":
      return list(RECHNUNGEN.map((r) => position(r.id, r.id === "105" ? "90" : "100")));
    case "/CreditNote":
      return list([GUTSCHRIFT]);
    case "/Voucher":
      if (q.get("voucherType") === "RV") return list([ausVorlage.vorlage, ...dauerbelege.map((d) => d.voucher)]);
      return list([BELEG, ausVorlage.beleg]);
    case "/Voucher/ID_1":
      return json({ objects: [ausVorlage.vorlage] });
    case "/VoucherPos":
      return list([
        { id: `vp${q.get("voucher[id]")}`, voucher: { id: q.get("voucher[id]") }, taxRate: "19", sumNet: "100", sumTax: "19", accountingType: { id: "ID_72" } },
      ]);
    case "/Document/ID_5":
      return json({ objects: [{ id: "ID_5", objectName: "Document", create: "2024-01-01T00:00:00+01:00" }] });
    case "/Order":
      return list([AUFTRAG]);
    case "/Order/401":
      return json({ objects: [AUFTRAG] });
    case "/Order/401/getRelatedObjects":
      return json({ objects: [] });
    case "/Order/401/getPdf":
      return pdfAntwort("AN-1");
    case "/VatReport":
      return list(voranmeldungen.objects.map(mitJahr));
    case "/CheckAccount":
      return list(bankKonto.objects);
    case "/CheckAccountTransaction":
      return list(bankUmsatz.objects);
    case "/CheckAccountTransactionLog":
      return list(bankLog.objects);
    // Teilzahlung ohne Bankumsatz auf eine offene Rechnung: kommt nur aus dem Statusverlauf
    case "/InvoiceLog":
      return list([
        {
          id: "9901",
          objectName: "InvoiceLog",
          invoice: { id: "102", objectName: "Invoice" },
          fromStatus: "200",
          toStatus: "750",
          ammountPayed: "50",
          bookingDate: "2024-04-02T00:00:00+02:00",
          create: "2024-04-02T09:00:00+02:00",
        },
      ]);
    case "/VoucherLog":
    case "/CreditNoteLog":
    case "/AccountingCorrection":
      return list([]);
    case "/Tag":
      return list(tag.objects);
    case "/TagRelation":
      return list(tagRelation.objects);
    case "/Feed":
      return list(feed.objects);
    // Dateiablage (#3629): eine Datei am Kontakt, dazu das PDF einer Rechnung, das der Plan über getPdf schon holt
    case "/DocumentFolder":
      return list([
        { id: "1", objectName: "DocumentFolder", name: "Kunden" },
        { id: "2", objectName: "DocumentFolder", name: "Berliner Kindl GmbH", parent: { id: "1" }, object: { id: "7", objectName: "Contact" } },
      ]);
    case "/Document":
      return list([
        {
          id: "DA1",
          objectName: "Document",
          create: "2024-03-01T10:00:00+01:00",
          object: { id: "7", objectName: "Contact" },
          folder: { id: "2" },
          filename: "Vertrag",
          extension: "pdf",
        },
        {
          id: "DA2",
          objectName: "Document",
          create: "2024-03-02T10:00:00+01:00",
          baseObject: { id: "101", objectName: "Invoice" },
          folder: { id: "2" },
          filename: "RE-1001",
          extension: "pdf",
        },
      ]);
    case "/Document/DA1/download":
      return new Response(new TextEncoder().encode("%PDF-1.4 Vertrag"), { headers: { "content-type": "application/pdf" } });
    case "/ContactTimeTracking":
      return list([
        {
          id: "T1",
          objectName: "ContactTimeTracking",
          contact: { id: "7" },
          date: "2024-04-02",
          quantity: "1.5",
          hourlyNet: "80",
          sumNet: "120",
          description: "Beratung",
        },
      ]);
    case "/TextTemplate":
      return list([
        { id: "TT1", objectName: "TextTemplate", name: "Kopftext", text: "<p>Guten Tag</p>", objectType: "RE", textType: "HEAD", category: "DOCUMENT" },
      ]);
  }
  if (/^\/(Invoice|CreditNote)\/[^/]+\/getPdf$/.test(path)) return pdfAntwort(path.split("/")[2]!);
  if (/^\/Invoice\/[^/]+\/getXml$/.test(path)) return json({ error: { message: "keine E-Rechnung" } }, 400);
  const wkr = vorlagenWkr.find((v) => path === `/Invoice/${v.invoice.id}/getPositions`);
  if (wkr) return list(wkr.positions);
  if (/^\/Invoice\/[^/]+\/getPositions$/.test(path)) return list([position(path.split("/")[2]!, "100")]);
  if (/^\/Document\/[^/]+\/download$/.test(path)) return new Response(JPEG, { headers: { "content-type": "image/jpeg" } });
  if (/^\/CheckAccount\/[^/]+\/getBalanceAtDate$/.test(path)) return json({ objects: "1234.5" });
  return undefined;
}

/** Tabellen, die ein Lauf füllt, ohne Kennungen und Zeitstempel: das Ergebnis des Umzugs */
async function bestand(sql: postgres.Sql, tabellen: string[]) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ohne = (v: unknown): unknown => {
    if (typeof v === "string") return uuid.test(v) ? "<uuid>" : v;
    if (Array.isArray(v)) return v.map(ohne);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k]) => !/(_at|At)$/.test(k) && k !== "id" && k !== "seq")
          .map(([k, x]) => [k, ohne(x)]),
      );
    return v;
  };
  const out: Record<string, string[]> = {};
  for (const t of tabellen) {
    const rows = await sql.unsafe(`select row_to_json(t) as r from public."${t}" t`);
    out[t] = rows.map((r) => JSON.stringify(ohne(r.r))).sort();
  }
  return out;
}

describe.skipIf(!testDatabaseUrl)("sevDesk: Sicherung aus der Web-Oberfläche wie Abruf über die API (Postgres)", () => {
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let web: typeof import("./sevdesk-web.ts");
  let sicherung: { name: string; bytes: Uint8Array }[] = [];

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    web = await import("./sevdesk-web.ts");
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist', 'einzelunternehmen')`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Tabellen mit Zeilen, ohne die von Lauf und Protokoll */
  async function gefuellt(): Promise<string[]> {
    const rows = await sql<{ t: string }[]>`select relname as t from pg_stat_user_tables where schemaname = 'public' order by 1`;
    const out: string[] = [];
    for (const { t } of rows) {
      if (["audit_log", "audit_chain", "lexoffice_imports", "sevdesk_connection", "company"].includes(t) || t.startsWith("__")) continue;
      const [n] = await sql.unsafe(`select count(*)::int as n from public."${t}"`);
      if (n!.n > 0) out.push(t);
    }
    return out;
  }

  it("ergibt mit denselben Antworten dieselben Belege, Kontakte, Zahlungen und Dateien", async () => {
    const vorher = new Set(await gefuellt());

    // 1. Abruf über die API mit Token
    await sql`insert into sevdesk_connection (id, ciphertext, bookkeeping_version) values (1, ${Buffer.from("x")}, '1.0') on conflict do nothing`;
    const { encrypt } = await import("../../crypto.ts");
    await sql`update sevdesk_connection set ciphertext = ${encrypt(Buffer.from(TOKEN))}`;
    const apiAufrufe = new Set<string>();
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch((r) => {
            apiAufrufe.add(`${r.method} ${r.path}`);
            if (r.headers.get("authorization") !== TOKEN) return json({ message: "Authentication required" }, 401);
            return konto(r);
          }),
        }),
    );
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const [apiLauf] = await sql`select status, progress from lexoffice_imports order by started_at desc limit 1`;
    expect(apiLauf!.status).toBe("fertig");
    const tabellen = (await gefuellt()).filter((t) => !vorher.has(t));
    const api = await bestand(sql, tabellen);
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining(["contacts", "lexoffice_vouchers", "lexoffice_voucher_files", "legacy_bank_transactions", "archive_files"]),
    );
    expect(api.archive_files!.filter((r) => r.includes("sevDesk-Dateiablage"))).toHaveLength(1);

    // 2. Das Skript im Browser: Plan über die Aufzeichnung, ohne Token, mit der Anmeldung der Seite
    const speicher = speicherImArbeitsspeicher();
    const seite = sevdeskFakeFetch((r) => {
      if (r.headers.has("authorization")) return json({ message: "Authentication required" }, 401);
      return konto(r);
    });
    const { fetch } = aufzeichnenderFetch({ fetch: seite, speicher, origin: "https://my.sevdesk.de", baseUrl: "https://my.sevdesk.de/api/v1" });
    const browser = new SevdeskClient({ apiKey: "web-sitzung", baseUrl: "https://my.sevdesk.de/api/v1", fetch, minIntervalMs: 0, maxRetries: 0 });
    const stichtag = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
    const plan = await sevdeskSicherungsplan(browser, { stichtag });
    expect(plan.jahre).toEqual([2024]);
    const einteilung = teileEinteilen(
      [...speicher.antworten].map(([k, a]) => [k, a.body.byteLength] as [string, number]),
      8_000,
    );
    expect(einteilung.length).toBeGreaterThan(1);
    const kopf = { sicherung: "lauf-1", erstellt: new Date().toISOString(), stichtag, origin: "https://my.sevdesk.de" };
    const teile = einteilung.map((schluessel, n) => ({
      name: `sevdesk-sicherung-teil-${n + 1}.zip`,
      bytes: teilBauen(
        kopf,
        n + 1,
        einteilung.length,
        schluessel.map((k) => [k, speicher.antworten.get(k)!] as [string, SevWebAntwort]),
      ),
    }));

    // 3. Leeren und in Haben aus der Sicherung übernehmen, ohne Token
    await leeren(sql)(Object.assign([`truncate ${tabellen.map((t) => `"${t}"`).join(", ")} cascade`], { raw: [] }) as unknown as TemplateStringsArray);
    await sql`delete from sevdesk_connection`;
    await web.startSevdeskWebImport("test-user", teile, { wait: true });
    const [webLauf] = await sql`select status, progress from lexoffice_imports order by started_at desc limit 1`;
    expect(webLauf!.status).toBe("fertig");
    expect(webLauf!.progress.sevdeskWeb).toEqual({ erstellt: kopf.erstellt });
    expect(apiLauf!.progress.failed).toEqual([]);
    expect(webLauf!.progress.failed).toEqual([]);
    expect(await bestand(sql, tabellen)).toEqual(api);
    expect(api.legacy_voucher_payments?.some((r) => r.includes("invoicelog/9901"))).toBe(true);
    expect(apiAufrufe.size).toBeGreaterThan(20);
    sicherung = teile;
  }, 60_000);

  it("holt in einem Folgelauf einzelne offene Belege aus derselben Sicherung nach", async () => {
    expect(sicherung.length).toBeGreaterThan(0);
    // Wie nach einem fehlgeschlagenen Beleg: eine der zwölf Rechnungen ist nicht übernommen, die übrigen schon. Haben fragt
    // dann nicht je Beleg, sondern wie das Skript im Massenabruf, sonst fehlt die Antwort in der Sicherung
    const [rechnung] = await sql<{ id: string }[]>`select lexoffice_id as id from lexoffice_vouchers where lexoffice_id like 'invoice/%' order by 1 limit 1`;
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from lexoffice_vouchers where lexoffice_id = ${rechnung!.id}`;
    });
    await web.startSevdeskWebImport("test-user", sicherung, { wait: true });
    const [lauf] = await sql`select status, progress from lexoffice_imports order by started_at desc limit 1`;
    expect(lauf!.status).toBe("fertig");
    expect(lauf!.progress.failed).toEqual([]);
    const [wieder] = await sql`select count(*)::int as n from lexoffice_vouchers where lexoffice_id = ${rechnung!.id}`;
    expect(wieder!.n).toBe(1);
  }, 60_000);
});
