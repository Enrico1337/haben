import { KERN_TEXTE } from "@speicherstadt/gobd-kern/verfahrensdoku";
import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pkg from "../../../../../../package.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const GEHEIMNISSE = {
  tokenHash: "TOKEN-HASH-4711",
  tokenPrefix: "hb_Zz9Q",
  zertifikat: "GEHEIMES-ZERTIFIKAT-4711",
  postfach: "POSTFACH-PASSWORT-4711",
  ablage: "ARCHIV-TOKEN-4711",
  bank: "BANK-SITZUNG-4711",
  backup: "BACKUP-PASSWORT-4711",
};

const DETAILS = {
  verantwortlich: "Max Mustermann, vertreten durch Erika Mustermann",
  datensicherung: "Täglich mit dem Backup-Container, monatlich auf eine externe Platte im Tresor.",
  aufbewahrungsort: "Server im Büro in Regensburg, Sicherung bei einem Anbieter in Deutschland.",
  papierbelege: "Es wird nicht gescannt; Papierbelege liegen im Ordner im Büro.",
  serverbetrieb: "Selbst betrieben, Updates spielt Max Mustermann monatlich ein.",
  schluesselablage: "Im Passwortmanager, Notfallzugang beim Steuerbüro.",
  ergaenzungen: "",
};

describe.skipIf(!testDatabaseUrl)("Verfahrensdokumentation aus der Instanz (Postgres)", () => {
  let sql: postgres.Sql;
  let doku: typeof import("./index.ts");
  const now = new Date("2026-11-16T10:00:00Z");

  beforeAll(async () => {
    sql = await setupTestDb();
    doku = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await sql`delete from procedure_details`;
    await sql`delete from backup_status`;
  });

  async function seed() {
    await sql`delete from "user"`;
    await sql`insert into "user" (id, name, email, role, created_at) values
      ('inhaber-1', 'Max Mustermann', 'max@example.com', 'inhaber', '2026-01-05T09:00:00Z'),
      ('stb-1', 'Steuerbüro Beispiel', 'stb@example.com', 'steuerberatung', '2026-02-01T09:00:00Z')`;
    const firma = {
      id: 1,
      name: "Mustermann IT",
      strasse: "Musterstraße 12",
      plz: "93047",
      ort: "Regensburg",
      kontenrahmen: "SKR04",
      versteuerung: "soll",
      mcp_enabled: true,
    };
    await sql`insert into company ${sql(firma)} on conflict (id) do update set ${sql(firma)}`;
    await sql`insert into backup_status (kind, ok, snapshot, message, target, at) values
      ('backup', true, 'a1b2c3d4', '120 Dateien', ${`rest:https://nutzer:${GEHEIMNISSE.backup}@backup.example/haben`}, '2026-11-16T02:00:00Z'),
      ('restore_check', true, 'a1b2c3d4', 'Kette und Siegel geprüft', 'rest:https://backup.example/haben', '2026-11-15T03:00:00Z'),
      ('restore_check', false, null, ${`Fatal: unable to open repository at rest:https://nutzer:${GEHEIMNISSE.backup}@backup.example/haben`}, null, '2026-11-16T03:00:00Z')`;
    await sql`delete from mcp_tokens`;
    await sql`insert into mcp_tokens (name, token_hash, prefix, scopes, expires_at)
      values ('Claude am Laptop', ${GEHEIMNISSE.tokenHash}, ${GEHEIMNISSE.tokenPrefix}, ${["haben:lesen"]}, '2027-06-01T00:00:00Z')`;
    await sql`insert into mcp_tokens (name, token_hash, prefix, scopes, finalize_source, expires_at)
      values ('Shop', ${`${GEHEIMNISSE.tokenHash}-2`}, ${GEHEIMNISSE.tokenPrefix}, ${["rechnungen:festschreiben"]}, 'ebay', '2027-06-01T00:00:00Z')`;
    await sql`insert into mcp_tokens (name, token_hash, prefix, scopes, finalize_source, finalize_unpaid, expires_at)
      values ('Abo', ${`${GEHEIMNISSE.tokenHash}-3`}, ${GEHEIMNISSE.tokenPrefix}, ${["rechnungen:festschreiben"]}, 'abo', true, '2027-06-01T00:00:00Z')`;
    await sql`delete from elster_certificates`;
    await sql`insert into elster_certificates (filename, ciphertext, valid_until, pin_ciphertext)
      values ('zertifikat.pfx', ${Buffer.from(GEHEIMNISSE.zertifikat)}, '2028-03-31', ${Buffer.from(GEHEIMNISSE.zertifikat)})`;
    await sql`delete from inbox_settings`;
    await sql`insert into inbox_settings (host, port, secure, username, ciphertext)
      values ('imap.example.com', 993, true, 'belege@example.com', ${Buffer.from(GEHEIMNISSE.postfach)})`;
    await sql`delete from archive_target`;
    await sql`insert into archive_target (url, file_field, header_name, ciphertext, since)
      values ('https://archiv.example/api/upload?schluessel=geheim', 'datei', 'Authorization', ${Buffer.from(GEHEIMNISSE.ablage)}, '2026-11-02T09:00:00Z')`;
  }

  it("nennt Zugänge mit Rolle, die Datenbankrolle und das Backup-Ziel", async () => {
    await seed();
    const text = doku.buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now);
    const md = JSON.stringify(text);
    const zugaenge = text.abschnitte.find((a) => a.titel.includes("Zugänge"))!;
    expect(zugaenge.liste).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Max Mustermann \(max@example\.com\): Inhaber/),
        expect.stringMatching(/^Steuerbüro Beispiel \(stb@example\.com\): Steuerberatung/),
      ]),
    );
    expect(zugaenge.liste).toContainEqual(expect.stringMatching(/^API-Token „Claude am Laptop“: haben:lesen, gültig bis/));
    // Festschreiben über die API gilt nur für eine Quelle (#1918); die gehört zum Recht
    expect(zugaenge.liste).toContainEqual(
      expect.stringMatching(/^API-Token „Shop“: rechnungen:festschreiben \(nur Entwürfe der Quelle „ebay“, nur „Bereits bezahlt“\), gültig bis/),
    );
    // Der Schalter für unbezahlte Entwürfe steht beim Recht, damit die Dokumentation nennt, was ohne Klick gebucht wird
    expect(zugaenge.liste).toContainEqual(
      expect.stringMatching(
        /^API-Token „Abo“: rechnungen:festschreiben \(nur Entwürfe der Quelle „abo“, auch unbezahlte, Freigabe im Änderungsprotokoll als „unbezahlt-freigegeben“\), gültig bis/,
      ),
    );
    // Wer festschreiben darf, wer unbezahlte Entwürfe freigibt und wie das protokolliert ist, steht im Absatz zu den Tokens (#3558)
    const festschreiben =
      /Festschreiben über die API: .*ohne Klick.*wie von Hand.*nur, wenn der Inhaber.*beim Anlegen.*nicht ändern.*„unbezahlt-freigegeben“.*Widerruf/;
    expect(zugaenge.absaetze.join("\n")).toMatch(festschreiben);
    const stand = await doku.readInstanzStand(now);
    const ohneFestschreiben = { ...stand, tokens: stand.tokens.filter((t) => !t.scopes.includes("rechnungen:festschreiben")) };
    const ohne = doku.buildProcedureDocument(ohneFestschreiben, { ...DETAILS }, now).abschnitte.find((a) => a.titel.includes("Zugänge"))!;
    expect(ohne.absaetze.join("\n")).not.toMatch(/Festschreiben über die API/);
    const [rolle] = await sql<{ login: string }[]>`select session_user as login`;
    const system = text.abschnitte.find((a) => a.titel.startsWith("3."))!.absaetze.join("\n");
    expect(system).toContain(`„${rolle!.login}“`);
    // Siegel über Dokumente mit Formatversion (#2780)
    expect(system).toContain("Versiegelt wird der Inhalt als Dokument");
    expect(system).toContain("gleicht die Tabellen mit dem Dokument ab");
    const betrieb = text.abschnitte.find((a) => a.titel.startsWith("6."))!.absaetze.join("\n");
    expect(betrieb).toContain("nach rest:https://backup.example/haben");
    expect(betrieb).toMatch(/Letzter bestandener Test-Restore: .*Kette und Siegel geprüft/);
    expect(betrieb).toContain("schlug fehl: Fatal: unable to open repository at rest:https://backup.example/haben");
    expect(md).toContain("Kontenrahmen: SKR04 (DATEV). Soll-Versteuerung");
    expect(md).toContain("Postfach belege@example.com auf imap.example.com");
    // Nur der Ursprung der Adresse: Pfad und Anfrage können Kennungen tragen
    expect(md).toContain("seit 02.11.2026 zusätzlich als Kopie an das Dokumentenarchiv unter https://archiv.example;");
    expect(md).not.toContain("schluessel=geheim");
    expect(md).toContain("ELSTER-Zertifikat ist hinterlegt, gültig bis 31.03.2028");
  });

  it("beschreibt das Kassenbuch, sobald es Zeilen hat (#3363)", async () => {
    await seed();
    const erfassung = async () =>
      doku
        .buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now)
        .abschnitte.find((a) => a.titel.startsWith("2."))!
        .absaetze.join("\n");
    expect(await erfassung()).not.toContain("Kassenbuch");
    const { createCashEntry } = await import("../bank/index.ts");
    await createCashEntry("inhaber-1", { kind: "einlage", date: "2026-11-02", amount: 10_000 }, "2026-11-16");
    expect(await erfassung()).not.toContain("Tag der Übernahme");
    expect(await erfassung()).toMatch(/Das Kassenbuch führt der Betrieb in Haben: .*sofort gebucht und ist damit festgeschrieben.*den Tag der Erfassung/);
    await sql`insert into cash_entries (number, date, amount, kind, text) values (2, '2026-01-05', 5000, 'import', 'Übernommene Kassenbewegung')`;
    expect(await erfassung()).toContain("Bei Kassenbewegungen aus einem früheren Programm ist das der Tag der Übernahme.");
  });

  it("beschreibt die Zuordnung ohne Klick nur für die Konten, an denen sie eingeschaltet ist", async () => {
    await seed();
    await sql`delete from bank_accounts`;
    await sql`insert into bank_accounts (name, iban) values ('Geschäftskonto', 'DE89370400440532013000'), ('Rücklage', 'DE02100100100006820101')`;
    const erfassung = async () =>
      doku
        .buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now)
        .abschnitte.find((a) => a.titel.startsWith("2."))!
        .absaetze.join("\n");
    expect(await erfassung()).not.toContain("ohne Klick");
    await sql`update bank_accounts set auto_allocation_enabled = true where name = 'Geschäftskonto'`;
    expect(await erfassung()).toMatch(
      /Auf dem Konto „Geschäftskonto“ ordnet Haben eindeutige Zahlungseingänge ohne Klick .*Akteur „system:bank-zuordnung“.*lässt sich aufheben/,
    );
    expect(await erfassung()).not.toContain("„Rücklage“ ordnet");
  });

  /** Abschnitt 2 der Dokumentation mit einem Konto, an dem die Zuordnung ohne Klick eingeschaltet ist */
  async function erfassungMitAutomatik() {
    await seed();
    await sql`delete from bank_accounts`;
    await sql`insert into bank_accounts (name, iban, auto_allocation_enabled) values ('Geschäftskonto', 'DE89370400440532013000', true)`;
    return doku
      .buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now)
      .abschnitte.find((a) => a.titel.startsWith("2."))!
      .absaetze.join("\n");
  }

  it("nennt alle Merkmale, an denen die Zuordnung ohne Klick die Rechnung erkennt, auch ihren Verwendungszweck", async () => {
    // eindeutigeRechnungszahlung (packages/core) bucht auch auf den Verwendungszweck der Rechnung (BT-83), nicht nur
    // auf die Nummer oder die Lastschrift-Referenz; die Verfahrensdokumentation muss das Verfahren vollständig beschreiben
    const text = await erfassungMitAutomatik();
    expect(text).toMatch(/ohne Klick.*Verwendungszweck der Rechnung/);
    // Die Nummer zählt ohne Klick nur ganz und für sich stehend, nicht nur ihr Ziffernteil (matching-eindeutig.ts)
    expect(text).toMatch(/ohne Klick.*ganze Nummer.*ohne Buchstaben oder Ziffern direkt davor oder danach/);
  });

  it("zählt zum gemeldeten Zeitraum der Zuordnung ohne Klick auch eine vermerkte Jahreserklärung", async () => {
    // periodReported (buchhaltung/gemeldet.ts) zählt Jahreserklärungen, die gesendet oder vermerkt sind
    expect(await erfassungMitAutomatik()).toMatch(/ohne Klick.*gesendete oder vermerkte Jahreserklärung/);
  });

  it("nennt, dass Umsätze aus einer externen Quelle der REST-API nie ohne Klick gebucht werden", async () => {
    // auto-zuordnung.ts übergeht sie: Das Recht bank:importieren liefert nur und bucht nichts
    expect(await erfassungMitAutomatik()).toMatch(/ohne Klick.*externe Quelle über die REST-API.*nie ohne Klick.*„bank:importieren“/);
  });

  it("beschreibt die Grenzen der Zuordnung ohne Klick: Währung, gemeldeter Zeitraum, IBAN, stillgelegtes Konto", async () => {
    // Was auto-zuordnung.ts zusätzlich zur Eindeutigkeit verlangt oder unterlässt, gehört zur Beschreibung des Verfahrens
    await seed();
    await sql`delete from bank_accounts`;
    await sql`insert into bank_accounts (name, iban, auto_allocation_enabled, closed_on)
      values ('Geschäftskonto', 'DE89370400440532013000', true, null), ('Altkonto', 'DE02100100100006820101', true, '2026-01-31')`;
    const text = doku
      .buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now)
      .abschnitte.find((a) => a.titel.startsWith("2."))!
      .absaetze.join("\n");
    expect(text).toContain("Auf dem Konto „Geschäftskonto“ ordnet Haben");
    expect(text).not.toContain("„Altkonto“");
    expect(text).toMatch(/ohne Klick.*Zahlungseingang in Euro/);
    expect(text).toMatch(/ohne Klick.*schon gemeldet.*bleibt .*Vorschlag/);
    expect(text).toMatch(/ohne Klick.*IBAN des Zahlers.*nicht am Kontakt/);
    expect(text).toMatch(/ohne Klick.*stillgelegt/);
  });

  it("nennt bei einem Postfach in Microsoft 365 den Dienst statt eines Servers", async () => {
    await seed();
    await sql`update inbox_settings set transport = 'graph', host = null, port = null, secure = null, ciphertext = null, username = 'rechnungen@example.com'`;
    const md = JSON.stringify(doku.buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now));
    expect(md).toContain("Postfach rechnungen@example.com auf Microsoft 365 (Graph)");
    expect(md).not.toContain("auf null");
  });

  it("nennt den Zähler je Kunde nur an der Art, für die er läuft (#1426)", async () => {
    await seed();
    await sql`update company set invoice_counter_per_customer = true`;
    const text = doku.buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now);
    const liste = text.abschnitte.find((a) => a.titel.startsWith("2."))!.liste!;
    expect(liste.find((e) => e.startsWith("Rechnungsnummern"))).toContain(
      "jeder Kunde hat einen eigenen Zähler; Storno und Korrektur zählen im Kreis, den die Einstellung beim Festschreiben ergibt",
    );
    expect(liste.find((e) => e.startsWith("Angebotsnummern"))).not.toContain("eigenen Zähler");
  });

  it("enthält keine Geheimnisse, weder im Datenmodell noch im Markdown", async () => {
    await seed();
    const document = doku.buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now);
    const ausgaben = [JSON.stringify(document), await doku.procedureMarkdown(now)];
    for (const ausgabe of ausgaben) for (const geheim of Object.values(GEHEIMNISSE)) expect(ausgabe).not.toContain(geheim);
  });

  it("speichert die Angaben mit Änderungsprotokoll und dem Konto als Akteur", async () => {
    await doku.saveProcedureDetails("inhaber-1", { ...DETAILS, datensicherung: "Erste Fassung" });
    await doku.saveProcedureDetails("inhaber-1", { ...DETAILS });
    expect(await doku.loadProcedureDetails()).toMatchObject(DETAILS);
    const eintraege = await sql<{ actor: string; action: string; old: string | null; neu: string }[]>`
      select actor, action, old_value ->> 'datensicherung' as old, new_value ->> 'datensicherung' as neu
      from audit_log where table_name = 'procedure_details' order by seq`;
    expect(eintraege.slice(-2)).toEqual([
      { actor: "inhaber-1", action: "INSERT", old: null, neu: "Erste Fassung" },
      { actor: "inhaber-1", action: "UPDATE", old: "Erste Fassung", neu: DETAILS.datensicherung },
    ]);
    await expect(sql`truncate procedure_details`).rejects.toThrow(/nicht geleert/);
  });

  it("kürzt Leerzeichen und lehnt zu lange Angaben ab", async () => {
    await doku.saveProcedureDetails("inhaber-1", { ...DETAILS, verantwortlich: "  Max  " });
    expect((await doku.loadProcedureDetails()).verantwortlich).toBe("Max");
    await expect(doku.saveProcedureDetails("inhaber-1", { ...DETAILS, schluesselablage: "x".repeat(2001) })).rejects.toThrow(/höchstens 2000/);
  });

  it("trägt Datum und Haben-Version als Stand und listet die eingesetzten Versionen", async () => {
    await sql`insert into app_versions (version, postgres_version, started_at) values ('0.8.0', '18.1', '2026-10-01T08:00:00Z')`;
    const document = await doku.procedureDocument(now);
    expect(document.stand).toEqual({ datum: "2026-11-16", programm: "Haben", version: pkg.version });
    const versionen = document.abschnitte.find((a) => a.titel.startsWith("4."))!;
    expect(versionen.liste).toContainEqual(expect.stringMatching(/^Haben 0\.8\.0 seit .*PostgreSQL 18\.1: https:\/\//));
    expect(await doku.procedureMarkdown(now)).toContain(`Stand: 2026-11-16 · Haben ${pkg.version}`);
  });

  it("nennt fehlende Angaben als Lücken und ist erst mit allen vollständig", async () => {
    await seed();
    const leer = await doku.procedureDocument(now);
    expect(leer.vollstaendig).toBe(false);
    expect(leer.abschnitte.flatMap((a) => a.luecken ?? [])).toContain("Beschreibung der Datensicherung (wie, wohin, wie oft, wer die Wiederherstellung prüft)");
    await doku.saveProcedureDetails("inhaber-1", { ...DETAILS });
    const voll = await doku.procedureDocument(now);
    expect(voll.abschnitte.flatMap((a) => a.luecken ?? [])).toEqual([]);
    expect(voll.vollstaendig).toBe(true);
  });

  it("legt die aktuelle Fassung ins Jahresarchiv", async () => {
    await seed();
    await doku.saveProcedureDetails("inhaber-1", { ...DETAILS });
    const { exportYear } = await import("../archiv/index.ts");
    const chunks: Uint8Array[] = [];
    for await (const chunk of exportYear(2026, now)) chunks.push(chunk);
    const files = unzipSync(Buffer.concat(chunks));
    const md = new TextDecoder().decode(files["verfahrensdokumentation.md"]);
    expect(md).toContain("# Verfahrensdokumentation Mustermann IT");
    expect(md).toContain(`Stand: 2026-11-16 · Haben ${pkg.version} · vollständig`);
    expect(md).toContain(DETAILS.serverbetrieb);
    expect(new TextDecoder().decode(files["pruefsummen.sha256"])).toContain("verfahrensdokumentation.md");
    expect(new TextDecoder().decode(files["LIESMICH.txt"])).toContain("verfahrensdokumentation.md");
  });

  // Aktualisierte Installation: Die Migration zu den Dokumenten (0480) hat den Bestand als Format 0 überführt und das in der
  // Kette vermerkt; die Verfahrensdokumentation erklärt, was dessen Dokument belegt (Review #3096, GoBD Rz. 142)
  it("erklärt die Umstellung vorhandener Siegel auf Format 0 nur, wenn es sie gab", async () => {
    await seed();
    const ohne = doku.buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now);
    expect(JSON.stringify(ohne)).not.toContain("Format 0");
    await sql`insert into audit_log (actor, table_name, row_id, action, old_value, new_value)
      values ('system:migration', 'seal_documents', null, 'INSERT', null, ${JSON.stringify({ anzahl: 26, hinweis: "Siegel vom Schema gelöst (#2780)" })}::jsonb)`;
    const mit = doku.buildProcedureDocument(await doku.readInstanzStand(now), { ...DETAILS }, now);
    const system = mit.abschnitte.find((a) => a.titel.startsWith("3."))!.absaetze.join("\n");
    // Den Zeitpunkt setzt die Kette selbst
    expect(system).toMatch(/Bei der Umstellung am \d{2}\.\d{2}\.\d{4} behielten die 26 vorhandenen Siegel ihren ursprünglichen Hash/);
    expect(system).toContain("als Format 0 abgelegt");
    expect(system).toContain("belegt das Dokument nur den Stand bei der Umstellung");
  });

  // Belegdateien verschlüsselt im Dateisystem (#3434): Der Absatz aus dem GoBD-Kern steht nur mit STORAGE_ENCRYPTION_KEY da
  it("beschreibt verschlüsselte Belegdateien nur mit STORAGE_ENCRYPTION_KEY", async () => {
    await seed();
    const stand = await doku.readInstanzStand(now);
    expect(stand.belegeVerschluesselt).toBe(false);
    const text = (verschluesselt: boolean) =>
      JSON.stringify(doku.buildProcedureDocument({ ...stand, belegeVerschluesselt: verschluesselt }, { ...DETAILS }, now));
    expect(text(false)).not.toContain(KERN_TEXTE.dateienVerschluesselt);
    expect(text(true)).toContain(KERN_TEXTE.dateienVerschluesselt);
    expect(text(true)).toContain(KERN_TEXTE.dateienImDateisystem);
    // Verschlüsselt liegt kein Beleg unter seinem SHA-256; der Text der Anwenderdokumentation sagt das auch nicht
    expect(text(true)).not.toContain("unter ihrem SHA-256 gespeichert");
  });
});
