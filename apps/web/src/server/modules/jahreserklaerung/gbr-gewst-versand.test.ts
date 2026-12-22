import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { EricGeprueftClient } from "../../test-eric.ts";

const actor = "test-user";
const today = "2026-03-01";
const werte = { hebesatz: 400, verlustvortrag: 20_000, kuerzungen: 0 };
const merker = { filedOn: today, transferTicket: "GEWST123456", note: "Über Mein ELSTER abgegeben." };

describe.skipIf(!testDatabaseUrl)("GewSt 1 A der GbR über ELSTER (Postgres)", () => {
  let sql: postgres.Sql;
  let steuer: typeof import("./index.ts");
  beforeAll(async () => {
    sql = await setupTestDb();
    steuer = await import("./index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate annual_submissions,corporate_tax_inputs,journal_entries,gbr_partners,gbr_shares,company,elster_certificates cascade`;
  });

  async function firma(rahmen: "SKR03" | "SKR04" = "SKR03") {
    const { encrypt } = await import("../../crypto.ts");
    const { saveGbrPartner } = await import("../stammdaten/index.ts");
    const { createManualEntry } = await import("../buchhaltung/index.ts");
    const skr03 = rahmen === "SKR03";
    await sql`insert into company (id,name,strasse,plz,ort,steuernummer,bundesland,kontenrahmen,versteuerung,rechtsform,einkunftsart,taetigkeit)
      values (1,'Muster GbR','Hafenallee 3','93047','Regensburg','198/113/10010','BY',${rahmen},${skr03 ? "ist" : "soll"},'gbr','gewerbe','Software')`;
    await sql`insert into elster_certificates (filename,ciphertext) values ('test.pfx',${encrypt(new Uint8Array([1, 2, 3]))})`;
    await saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    await saveGbrPartner(actor, { number: 2, name: "Testperson B" });
    await createManualEntry(
      actor,
      {
        date: "2025-01-03",
        description: "Erlös",
        lines: [
          { account: skr03 ? "1800" : "2100", debit: 5_950_000, credit: 0 },
          { account: skr03 ? "8400" : "4400", debit: 0, credit: 5_950_000, taxCode: "USt19" },
        ],
      },
      today,
    );
    await createManualEntry(
      actor,
      {
        date: "2025-02-01",
        description: "Miete",
        lines: [
          { account: skr03 ? "4210" : "6310", debit: 100_000, credit: 0 },
          { account: skr03 ? "1890" : "2180", debit: 0, credit: 100_000 },
        ],
      },
      today,
    );
    await steuer.saveGbrSpecialItem(actor, 2025, {
      partnerNumber: 1,
      kind: "verguetung",
      subkind: "unbeweglich",
      amount: 40_000,
      date: "2025-02-01",
      text: "Raum",
    });
    await steuer.saveGbrGewerbesteuerAngaben(actor, 2025, werte);
  }
  async function optionen() {
    const stand = (await steuer.gbrGewstAnsicht(2025, (await steuer.euerYear(2025)).gewinn))!.stand!;
    return {
      today,
      herstellerId: "12345",
      pin: "test-pin",
      kind: "send" as const,
      angaben: { stand, rechtsform: "gbr" as const, nurHauptvordruck: true as const, nurGrundsteuer: false, rechteBeschraenktStpfl: null },
    };
  }
  // Ohne Netzwerk. Die drei Methoden haben die Schnittstelle des echten Clients.
  function client() {
    const fake = new EricGeprueftClient();
    return { validate: vi.fn(fake.validate.bind(fake)), send: vi.fn(fake.send.bind(fake)), fetchPostfach: fake.fetchPostfach.bind(fake) };
  }

  it.each(["SKR03", "SKR04"] as const)("prüft genau den versandten Stand, einmalige Abgabe und Nachweis im Jahresarchiv (%s)", async (rahmen) => {
    await firma(rahmen);
    const c = client();
    const opts = await optionen();
    const senden = () => steuer.submitGbrGewst(actor, 2025, c, opts);
    const resultate = await Promise.allSettled([senden(), senden()]);
    expect(resultate.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(c.send).toHaveBeenCalledOnce();
    expect(c.validate).toHaveBeenCalledOnce();
    const xml = c.validate.mock.calls[0]![0];
    expect(c.send.mock.calls[0]![0]).toBe(xml);
    expect(xml).not.toContain("<Testmerker>");
    // 59.500 Erlös minus 1.000 Miete plus 400 Sondervergütung. Nur die übrigen 600 sind fremde Miete.
    for (const feld of ["<E4000501>270", "<E4001703>58900", "<E4003602>600", "<E4014801>200"]) expect(xml).toContain(feld);
    const [row] = await sql`select transfer_ticket,protocol_pdf,request_xml,figures from annual_submissions where kind='send'`;
    expect(row!.request_xml).toBe(xml);
    expect(JSON.stringify(row!.figures)).not.toContain("test-pin");
    await expect(steuer.vermerkeJahresabgabe(actor, "gewst", 2025, merker, today)).rejects.toThrow("schon über Haben");
    await steuer.saveGbrGewerbesteuerAngaben(actor, 2025, { ...werte, hebesatz: 450 });
    expect((await steuer.gbrGewstAnsicht(2025, 5_850_000))?.abweichung).toBe(true);
    const { exportYear } = await import("../archiv/export.ts");
    const chunks: Uint8Array[] = [];
    for await (const chunk of exportYear(2025)) chunks.push(chunk);
    const files = unzipSync(Buffer.concat(chunks));
    const text = (pfad: string) => new TextDecoder().decode(files[`steuer/gewerbesteuer/${pfad}`]);
    expect(new TextDecoder().decode(files["LIESMICH.txt"])).toContain("steuer/gewerbesteuer/");
    expect(text("erklaerung.xml")).toBe(xml);
    expect(text("antwort.xml")).toContain(row!.transfer_ticket);
    expect(JSON.parse(text("nachweis.json")).transferticket).toBe(row!.transfer_ticket);
    expect(Buffer.from(files["steuer/gewerbesteuer/protokoll.pdf"]!)).toEqual(Buffer.from(row!.protocol_pdf));
    expect(new TextDecoder().decode(files["steuer/gewerbesteuer.csv"])).toContain("Hebesatz;;400,00");
  });

  it("überträgt Zeile 57 nur nach einer ausdrücklichen Angabe zum Anteil an den Lizenzaufwendungen", async () => {
    await firma();
    const { createManualEntry } = await import("../buchhaltung/index.ts");
    await createManualEntry(
      actor,
      {
        date: "2025-03-01",
        description: "Lizenz",
        lines: [
          { account: "4964", debit: 100_000, credit: 0 },
          { account: "1890", debit: 0, credit: 100_000 },
        ],
      },
      today,
    );
    const c = client();
    const opts = await optionen();
    const pruefen = (betrag: number | null) =>
      steuer.submitGbrGewst(actor, 2025, c, { ...opts, kind: "validate", angaben: { ...opts.angaben, rechtsform: "egbr", rechteBeschraenktStpfl: betrag } });
    await expect(pruefen(null)).rejects.toThrow("beschränkt Steuerpflichtige");
    await expect(pruefen(100_001)).rejects.toThrow("höchstens");
    await pruefen(12_300);
    expect(c.validate).toHaveBeenCalledOnce();
    const xml = c.validate.mock.calls[0]![0];
    for (const feld of ["<E4000501>271", "<E4003703>1000", "<E4004103>123"]) expect(xml).toContain(feld);
  });

  it("weist Echtversand ohne ERiC und eine geänderte Firma vor der Signatur zurück", async () => {
    await firma();
    const opts = await optionen();
    await expect(steuer.submitGbrGewst(actor, 2025, new EricGeprueftClient(), opts)).rejects.toThrow("Ohne ERiC");
    const c = client();
    await sql`update company set taetigkeit='Handel'`;
    await expect(steuer.submitGbrGewst(actor, 2025, c, opts)).rejects.toThrow("Firmendaten");
    expect(c.send).not.toHaveBeenCalled();
    expect(c.validate).not.toHaveBeenCalled();
  });

  it("archiviert nach einer Ablehnung erst den erfolgreichen zweiten Versuch", async () => {
    await firma();
    const opts = await optionen();
    const c = client();
    c.send.mockResolvedValueOnce({ ok: false, code: 1, message: "Abgelehnt", responseXml: "", serverResponseXml: "" });
    const senden = () => steuer.submitGbrGewst(actor, 2025, c, opts);
    expect((await senden()).ok).toBe(false);
    expect(await steuer.abgegebeneGbrGewst(2025)).toBeNull();
    expect((await senden()).ok).toBe(true);
    expect((await steuer.abgegebeneGbrGewst(2025))?.gewinn).toBe(5_850_000);
  });

  it("bricht nach negativer Prüfung ab und protokolliert nur die Prüfung", async () => {
    await firma();
    const c = client();
    c.validate.mockResolvedValueOnce({ ok: false, code: 1, message: "Wert falsch", responseXml: "", serverResponseXml: "" });
    await expect(steuer.submitGbrGewst(actor, 2025, c, await optionen())).rejects.toThrow("Wert falsch");
    expect(c.send).not.toHaveBeenCalled();
    expect([...(await sql`select kind,ok from annual_submissions`)]).toEqual([{ kind: "validate", ok: false }]);
  });

  it("Prüfung und Test sind keine Abgabe, ein Vermerk schließt den Versand aus", async () => {
    await firma();
    const c = client();
    const opts = await optionen();
    await steuer.submitGbrGewst(actor, 2025, c, { ...opts, kind: "validate" });
    expect(c.send).not.toHaveBeenCalled();
    await steuer.submitGbrGewst(actor, 2025, c, { ...opts, kind: "test" });
    expect(c.send.mock.calls[0]![0]).toContain("<Testmerker>");
    expect(await steuer.abgegebeneGbrGewst(2025)).toBeNull();
    const { gewstNachweis } = await import("../archiv/gbr-gewst-nachweis.ts");
    expect((await gewstNachweis(2025).next()).done).toBe(true);
    await steuer.vermerkeJahresabgabe(actor, "gewst", 2025, merker, today);
    await expect(steuer.submitGbrGewst(actor, 2025, c, opts)).rejects.toThrow("schon abgegeben");
    expect(c.send).toHaveBeenCalledOnce();
  });

  it("sperrt veraltete Werte, unklare Kürzungen, laufendes Jahr und freiberufliche GbR", async () => {
    await firma();
    const c = client();
    const opts = await optionen();
    await expect(steuer.submitGbrGewst(actor, 2025, c, { ...opts, today: "2025-12-31" })).rejects.toThrow("Ablauf des Jahres");
    await steuer.saveGbrGewerbesteuerAngaben(actor, 2025, { ...werte, kuerzungen: 51_000 });
    await expect(steuer.submitGbrGewst(actor, 2025, c, opts)).rejects.toThrow("geändert");
    const neu = await optionen();
    await expect(steuer.submitGbrGewst(actor, 2025, c, neu)).rejects.toThrow("Grundsteuer");
    await steuer.submitGbrGewst(actor, 2025, c, { ...neu, kind: "validate", angaben: { ...neu.angaben, nurGrundsteuer: true } });
    expect(c.validate.mock.calls[0]![0]).toContain("<E4008701>510");
    await sql`update company set einkunftsart='selbstaendig'`;
    await expect(steuer.submitGbrGewst(actor, 2025, c, neu)).rejects.toThrow("gewerbliche GbR");
    expect(c.send).not.toHaveBeenCalled();
  });

  it("sperrt den Versand bei abweichendem Gewinn im Vermerk der Anlage EÜR", async () => {
    await firma();
    // In Haben 58.500 € ohne Sonderbetrieb, im Übermittlungsprotokoll dagegen 58.700 €.
    await steuer.vermerkeJahresabgabe(actor, "euer", 2025, { ...merker, amount: 5_870_000, abweichungBestaetigt: true }, today);
    const c = client();
    await expect(steuer.submitGbrGewst(actor, 2025, c, await optionen())).rejects.toThrow("vermerkte Gewinn");
    expect(c.validate).not.toHaveBeenCalled();
    expect(c.send).not.toHaveBeenCalled();
  });

  it("bricht vor der Signatur ab, wenn sich während der Prüfung das Werteblatt ändert", async () => {
    await firma();
    const c = client();
    c.validate.mockImplementationOnce(async (xml) => {
      await steuer.saveGbrGewerbesteuerAngaben(actor, 2025, { ...werte, verlustvortrag: 80_000 });
      return new EricGeprueftClient().validate(xml);
    });
    await expect(steuer.submitGbrGewst(actor, 2025, c, await optionen())).rejects.toThrow("geändert");
    expect(c.send).not.toHaveBeenCalled();
  });

  it("prüft die verpflichtende Erklärung mit festgestelltem Vorjahresverlust auch in einem Jahr ohne Einnahmen und Ausgaben", async () => {
    await firma();
    await steuer.saveGbrGewerbesteuerAngaben(actor, 2024, { ...werte, verlustvortrag: 80_000 });
    expect(await steuer.gbrGewstPflicht(2024)).toBe(true);
    const c = client();
    const opts = await optionen();
    const stand = (await steuer.gbrGewstAnsicht(2024, 0))!.stand!;
    await steuer.submitGbrGewst(actor, 2024, c, { ...opts, kind: "validate", angaben: { ...opts.angaben, stand } });
    expect(c.validate.mock.calls[0]![0]).toContain("<E4001703>0</E4001703>");
    expect(c.validate.mock.calls[0]![0]).toContain("<E4014801>800</E4014801>");
    await steuer.saveGbrGewerbesteuerAngaben(actor, 2024, { ...werte, verlustvortrag: 0 });
    const leer = (await steuer.gbrGewstAnsicht(2024, 0))!.stand!;
    await expect(steuer.submitGbrGewst(actor, 2024, c, { ...opts, kind: "validate", angaben: { ...opts.angaben, stand: leer } })).rejects.toThrow(
      "Keine Betriebseinnahmen",
    );
    expect(c.validate).toHaveBeenCalledOnce();
  });
});
