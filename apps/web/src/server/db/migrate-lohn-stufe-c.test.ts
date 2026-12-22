import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { migrieren, migrationsDb } from "./test-migrationen.ts";

// #2833: Der aktuelle Rechenkern kann Stufe C nicht mehr erzeugen. Deshalb vor dem Update die damaligen
// Monatswerte einspielen, über die echten Trigger festschreiben und über das Journal buchen.
describe.skipIf(!testDatabaseUrl)("Migration: Lohn Stufe C im Bestand (Postgres)", () => {
  let sql: postgres.Sql;
  let lohn: typeof import("../modules/lohn/index.ts");
  let sv: typeof import("../modules/sv-meldungen/index.ts");
  let abschlussModul: typeof import("../modules/jahresabschluss/index.ts");
  let vorher: Awaited<ReturnType<typeof stand>>;
  let employeeId: string;
  let zumMinijob: string;
  let zuC: string;
  let fest: string;
  let entwurf: string;
  const pdf = Buffer.from("%PDF-1.7 Gehalt Oktober 2026");
  const heute = "2026-12-01";

  async function stand() {
    return {
      mitarbeiter: await sql`select * from employees order by id`,
      abrechnungen: await sql`select * from payslips order by month, id`,
      vermerke: await sql`select * from sv_portal_filings order by id`,
      buchungen: await sql`select * from journal_entries order by id`,
      zeilen: await sql`select * from journal_lines order by id`,
      siegel: await sql`select table_name, row_id, digest from seals order by table_name, row_id`,
      kette: await sql`select seq, row_hash from audit_log order by seq`,
      letzte: await sql`select * from audit_chain`,
    };
  }

  /** Frische Datenbank bis vor der Sperre, der Bestand über die Trigger, dann das Update */
  beforeAll(async () => {
    await (await setupTestDb()).end();
    sql = await migrationsDb();
    await migrieren(sql, "0507_lohn_stufe_c_bestand", { vorgriff: true });
    lohn = await import("../modules/lohn/index.ts");
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
       values (1, 'Nordlicht', 'Testweg 3', '28217', 'Bremen', 'test@example.com', '60/145/12345', 'HB', 'SKR04', 'soll', 'gmbh')`;
    const [e] =
      await sql`insert into employees (personalnummer, vorname, nachname, geburtsdatum, art, monatsgehalt, eintritt, krankenkasse, krankenkasse_betriebsnummer)
       values (1, 'Max', 'Beispiel', '1980-04-12', 'beschaeftigt', 400000, '2026-10-01', 'Testkasse', '12345678') returning id`;
    employeeId = e!.id;
    fest = await abrechnung(10);
    entwurf = await abrechnung(11);
    await sql`update payslips set locked_at = now(), gegengeprueft = true, pdf = ${pdf}, sha256 = ${"a".repeat(64)} where id = ${fest}`;
    await lohn.nachbuchen("test", fest);
    await wechselVorUpdate();
    const { storeFile } = await import("../storage.ts");
    const hash = await storeFile(pdf);
    await sql`insert into sv_portal_filings (gegenstand, art, titel, datum, werte, protokoll_sha256, protokoll_dateiname, protokoll_mime_type, protokoll_groesse)
      values ('beitragsnachweis:2026-10:12345678', 'beitragsnachweis', 'Oktober · Testkasse', '2026-10-22', '[]', ${hash}, 'Abgabe.pdf', 'application/pdf', ${pdf.length})`;
    vorher = await stand();
    await migrieren(sql);
    sv = await import("../modules/sv-meldungen/index.ts");
    abschlussModul = await import("../modules/jahresabschluss/index.ts");
  }, 180_000);

  afterAll(async () => {
    await sql?.end();
  });

  // Vor dem Update ließ sich die Beschäftigungsart nach dem Anlegen des Entwurfs noch ändern.
  async function wechselVorUpdate() {
    zuC = await lohn.saveEmployee("test", null, {
      vorname: "Elena",
      nachname: "Muster",
      geburtsdatum: "1990-01-01",
      eintritt: "2026-02-01",
      austritt: "2026-02-28",
      steuerklasse: 1,
      art: "minijob",
      monatsgehalt: 52000,
    });
    await lohn.abrechnen("test", { year: 2026, month: 2, zahltag: "2026-02-26" });
    await sql`update employees set art='beschaeftigt' where id=${zuC}`;
    const [e] = await sql`insert into employees (personalnummer,vorname,nachname,geburtsdatum,art,monatsgehalt,eintritt,austritt)
      values (3,'Jan','Test','1990-01-01','beschaeftigt',400000,'2026-01-01','2026-02-28') returning id`;
    zumMinijob = e!.id;
    const januar = await abrechnung(1, zumMinijob);
    await sql`update payslips set locked_at = now(), gegengeprueft = true, pdf = ${pdf}, sha256 = ${"a".repeat(64)} where id = ${januar}`;
    await abrechnung(2, zumMinijob);
    await sql`update employees set art='minijob', monatsgehalt=52000 where id=${zumMinijob}`;
  }

  async function abrechnung(monat: number, id = employeeId) {
    const { payslipMitarbeiter } = await import("../modules/lohn/employees.ts");
    const person = payslipMitarbeiter((await lohn.getEmployee(id))!);
    const sv = {
      personengruppe: "beschaeftigt",
      bemessung: { kvPv: 400000, rvAv: 400000, arbeitnehmer: null },
      kv: { an: 29200, ag: 29200 },
      kvZusatz: { an: 6200, ag: 6200 },
      pv: { an: 7200, ag: 7200 },
      rv: { an: 37200, ag: 37200 },
      av: { an: 5200, ag: 5200 },
      umlagen: { u1: 6400, u2: 1760, insolvenzgeld: 600 },
      pauschsteuer: 0,
      arbeitnehmer: 85000,
      arbeitgeber: 93760,
    };
    const tag = `2026-${String(monat).padStart(2, "0")}-26`;
    const [lauf] =
      await sql`insert into payroll_runs (year, month, zahltag) values (2026, ${monat}, ${tag}) on conflict (year, month) do update set zahltag=excluded.zahltag returning id`;
    const [p] = await sql`insert into payslips (run_id, employee_id, year, month, zahltag, mitarbeiter, bestandteile, brutto, steuer_brutto,
      sv_brutto, pauschal_brutto, lohnsteuer, soli, kirchensteuer, sv_arbeitnehmer, sv_arbeitgeber, pauschsteuer, sv, netto, auszahlung,
      steuertage, sv_tage, stufe, gegenpruefen)
      values (${lauf!.id}, ${id}, 2026, ${monat}, ${tag}, ${JSON.stringify(person)}::jsonb, '[]', 400000, 400000, 400000, 0,
       53066, 0, 0, 85000, 93760, 0, ${JSON.stringify(sv)}::jsonb, 261934, 261934, 30, 30, 'C', true) returning id`;
    return p!.id as string;
  }

  it("erhält PDF, Lohnkonto, Buchung, Entwurf, Siegel und Audit-Kette ohne Befund", async () => {
    expect(vorher.buchungen).toHaveLength(1);
    expect(vorher.siegel.map((s) => s.table_name)).toEqual(expect.arrayContaining(["payslips", "journal_entries"]));
    // 0519, 0531, 0535, 0541, 0542, 0543 und 0554 protokollieren jeweils ein neues Siegelformat.
    // Bestand und bisherige Audit-Kette bleiben gleich.
    const nachher = await stand();
    expect(nachher.kette.slice(0, vorher.kette.length)).toEqual(vorher.kette);
    const nachgetragen = await sql`select actor, table_name, action, new_value from audit_log where seq > ${Number(vorher.kette.at(-1)?.seq)} order by seq`;
    expect(nachgetragen).toHaveLength(7);
    expect(nachgetragen).toMatchObject([
      { actor: "system:migration", table_name: "seal_formats", action: "INSERT", new_value: { table_name: "documents", format: 3 } },
      { actor: "system:migration", table_name: "seal_formats", action: "INSERT", new_value: { table_name: "invoices", format: 4 } },
      { actor: "system:migration", table_name: "seal_formats", action: "INSERT", new_value: { table_name: "vat_returns", format: 3 } },
      { actor: "system:migration", table_name: "seal_formats", action: "INSERT", new_value: { table_name: "documents", format: 4 } },
      { actor: "system:migration", table_name: "seal_formats", action: "INSERT", new_value: { table_name: "invoices", format: 5 } },
      { actor: "system:migration", table_name: "seal_formats", action: "INSERT", new_value: { table_name: "quotes", format: 2 } },
      { actor: "system:migration", table_name: "seal_formats", action: "INSERT", new_value: { table_name: "documents", format: 5 } },
    ]);
    expect({ ...nachher, kette: vorher.kette, letzte: vorher.letzte }).toEqual(vorher);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
    expect(Buffer.from((await lohn.abrechnungDatei(fest, heute))!.data)).toEqual(pdf);
    expect((await lohn.lohnkontoDesJahres(employeeId, 2026))!.konto.zeilen).toMatchObject([{ monat: 10, brutto: 400000, netto: 261934 }]);
    expect((await lohn.monatsuebersicht(2026, 11)).zeilen[0]?.payslips[0]).toMatchObject({ id: entwurf, stufe: "C", lockedAt: null });
    expect((await lohn.lstaOverview({ year: 2026, zeitraum: 10 }, heute)).kennzahlen?.kz42.lfdJahr).toBe(53066);
    const november = await lohn.lstaOverview({ year: 2026, zeitraum: 11 }, heute);
    expect(november.issues.some((i) => i.text.includes("Entwurf"))).toBe(false);
    expect(await sv.ausfuellliste(2026, 10, heute)).toMatchObject({ meldungen: [], beitragsnachweise: [], ohneSv: [] });
    const abschluss = await abschlussModul.jahresabschluss(2026, "2027-01-10");
    expect(abschluss.issues?.filter((i) => i.tone === "fehler" && i.text.includes("Max Beispiel: Lohn"))).toEqual([]);
  });

  it("wertet die Festschreibung aus, ohne den Entwurf anzumahnen oder das Gehalt fortzuschreiben", async () => {
    const bescheinigungen = await lohn.lstbUebersicht(2026, "2027-01-10");
    expect(bescheinigungen.mitarbeiter.find((m) => m.id === employeeId)?.ergebnis).toMatchObject({
      status: "offen",
      meldung: expect.stringContaining("Für November, Dezember fehlt eine festgeschriebene Abrechnung"),
    });
    const vorschau = await lohn.lohnVorschau(heute, "2027-01-31");
    expect(vorschau.anteile.filter((a) => a.monat >= 10)).toMatchObject([
      { jahr: 2026, monat: 10, herkunft: "gebucht", betrag: 261934, einzugsstelle: { name: "Testkasse", betriebsnummer: "12345678" } },
    ]);
  });

  it("zeigt alte Abgaben und Protokolle unabhängig von der Ausfüllliste", async () => {
    const liste = await sv.ausfuellliste(2026, 10, heute);
    expect(liste.fruehereVermerke).toMatchObject([{ titel: "Oktober · Testkasse", protokollDateiname: "Abgabe.pdf" }]);
    expect((await sv.loadProtokoll(liste.fruehereVermerke[0]!.id))?.bytes).toEqual(pdf);
  });

  it("schreibt beim Wechsel zum Minijob das frühere Gehalt aus C auch ohne berechenbaren Folgemonat nicht fort", async () => {
    await sql`update company set bundesland = null where id = 1`;
    try {
      const vorschau = await lohn.lohnVorschau("2026-02-01", "2026-02-28");
      expect(vorschau.anteile.filter((a) => a.monat === 2 && a.herkunft === "fortgeschrieben")).toEqual([]);
      expect(vorschau.luecken).toContainEqual(expect.objectContaining({ monat: 2, grund: "unbekannt" }));
    } finally {
      await sql`update company set bundesland = 'HB' where id = 1`;
    }
  });

  it("erzeugt nach Wechsel zum Minijob keine Meldungen und keinen Nachweis für den früheren C-Monat", async () => {
    const januar = await sv.ausfuellliste(2026, 1, heute);
    expect(januar.beitragsnachweise).toEqual([]);
    expect(januar.meldungen.map((m) => m.art)).toEqual([]);
    const fristen = (await sv.svFristen(heute, heute)).map((f) => f.id);
    expect(fristen).not.toContain("svbn-2026-01-98000006");
    expect(fristen).toContain("svbn-2026-02-98000006");
  });

  it("behandelt einen früheren C-Entwurf nach Wechsel zum Minijob nicht als aktive Abrechnung", async () => {
    const monat = await lohn.monatsuebersicht(2026, 2);
    expect(monat.zeilen.find((z) => z.employee.id === zumMinijob)?.vorschau).toMatchObject({ ok: true, brutto: 52000 });
  });

  it("erhält nach beiden Wechselrichtungen die alten Entwürfe und rechnet den Minijob genau einmal ab", async () => {
    const februar = { year: 2026, month: 2, zahltag: "2026-02-27" };
    expect(await lohn.abrechnen("test", februar)).toEqual({ angelegt: 1, fehler: [] });
    expect(await lohn.abrechnen("test", februar)).toEqual({ angelegt: 0, fehler: [] });
    expect(await sql`select employee_id, zahltag::text, stufe from payslips where month=2 order by zahltag, stufe`).toEqual([
      { employee_id: zuC, zahltag: "2026-02-26", stufe: "B" },
      { employee_id: zumMinijob, zahltag: "2026-02-26", stufe: "C" },
      { employee_id: zumMinijob, zahltag: "2026-02-27", stufe: "B" },
    ]);
    await expect(sql`update payslips set employee_id=${zumMinijob} where employee_id=${zuC} and month=2`).rejects.toThrow(/schon eine Abrechnung/);
    await expect(sql`update payslips set employee_id=${employeeId}, month=10 where employee_id=${zuC} and month=2`).rejects.toThrow(/schon eine Abrechnung/);
  });

  it("nennt die festgeschriebene C-Abrechnung in einer späteren Minijob-Abmeldung nicht als fehlend", async () => {
    const person = (await lohn.getEmployee(zumMinijob))!;
    await lohn.saveEmployee("test", zumMinijob, {
      ...person,
      strasse: "Lindenweg 1",
      plz: "28195",
      ort: "Bremen",
      steuerId: "86095742719",
      personengruppe: "109",
      beitragsgruppen: "6100",
      svNummer: "12120480m131",
    });
    await lohn.abrechnen("test", { year: 2026, month: 2, zahltag: "2026-02-27" });
    const [entwurf] = await sql`select id from payslips where employee_id=${zumMinijob} and month=2 and stufe='B'`;
    await lohn.entwurfNeuBerechnen("test", { id: entwurf!.id });
    await lohn.festschreiben("test", { id: entwurf!.id }, heute);
    const liste = await sv.ausfuellliste(2026, 2, heute);
    const abmeldung = liste.meldungen.find((m) => m.employeeId === zumMinijob && m.art === "abmeldung")!;
    expect(abmeldung.hinweise.join(" ")).not.toContain("Ohne festgeschriebene Abrechnung");
    expect(abmeldung.hinweise.join(" ")).toContain("Andere Beschäftigungsart in 01/2026");
    const felder = abmeldung.abschnitte.flatMap((a) => a.felder);
    for (const name of ["Beschäftigungszeit von", "Beitragspflichtiges Bruttoarbeitsentgelt in Euro"]) {
      expect(felder.find((f) => f.name === name)).toMatchObject({ wert: "", fehlt: true });
    }
    expect(felder.find((f) => f.name === "Beschäftigungszeit bis")?.wert).toBe("28.02.2026");
  });

  it("weist neue C-Daten, Umwidmen und Festschreiben auch mit früherer Bestätigung ab", async () => {
    await expect(sql`insert into employees (personalnummer,vorname,nachname,geburtsdatum,art,monatsgehalt,eintritt)
      values (8,'Eva','Muster','1980-01-01','beschaeftigt',400000,'2026-10-01')`).rejects.toThrow(/Stufe C/);
    await expect(sql`update employees set art='minijob' where id=${employeeId}`).rejects.toThrow(/Stufe C/);
    await expect(lohn.abrechnen("test", { year: 2026, month: 12, zahltag: "2026-12-28" })).rejects.toThrow(/extern/);
    await expect(abrechnung(12)).rejects.toThrow(/Stufe C/);
    await expect(sql`update payslips set gegengeprueft=true, locked_at=now(), pdf=${pdf}, sha256=${"b".repeat(64)} where id=${entwurf}`).rejects.toThrow(
      /Stufe C/,
    );
    await expect(sql`update payslips set stufe='B' where id=${entwurf}`).rejects.toThrow(/Stufe C/);
    await expect(sql`delete from payslips where id=${entwurf}`).rejects.toThrow(/Stufe C/);
    await expect(sql`insert into payslip_cancellations (payslip_id, date) values (${fest}, ${heute})`).rejects.toThrow(/Stufe C/);
    await expect(lohn.entwurfNeuBerechnen("test", { id: entwurf })).rejects.toThrow(/nur noch lesbar/);
    await expect(lohn.entwurfLoeschen("test", entwurf)).rejects.toThrow(/nur noch lesbar/);
    await expect(lohn.festschreiben("test", { id: entwurf }, heute)).rejects.toThrow(/nur noch lesbar/);
    await expect(lohn.stornieren("test", { id: fest }, heute)).rejects.toThrow(/nur noch lesbar/);
  });

  it("lehnt das Umwidmen der C-Stammdaten schon im Server ab, erlaubt aber den Vermerk zur externen Abrechnung", async () => {
    const person = (await lohn.getEmployee(employeeId))!;
    await expect(lohn.saveEmployee("test", employeeId, { ...person, art: "minijob", monatsgehalt: 52000 })).rejects.toThrow(lohn.LohnError);
    const vermerke = [{ von: "2026-11", bis: null, grund: "extern" as const }];
    await lohn.saveLohnVermerke("test", employeeId, vermerke);
    expect(await lohn.getEmployee(employeeId)).toMatchObject({ art: "beschaeftigt", monatsgehalt: 400000, lohnVermerke: vermerke });
  });

  it("rechnet den Minijob im selben Monat ab, ohne den Zahltag des alten Entwurfs zu ändern", async () => {
    await lohn.saveEmployee("test", null, {
      vorname: "Mia",
      nachname: "Aushilfe",
      geburtsdatum: "1990-01-01",
      eintritt: "2026-11-01",
      steuerklasse: 1,
      art: "minijob",
      monatsgehalt: 52000,
    });
    expect(await lohn.abrechnen("test", { year: 2026, month: 11, zahltag: "2026-11-30" })).toEqual({ angelegt: 1, fehler: [] });
    expect(await sql`select zahltag::text,stufe from payslips where month=11 order by stufe`).toEqual([
      { zahltag: "2026-11-30", stufe: "B" },
      { zahltag: "2026-11-26", stufe: "C" },
    ]);
  });
});
