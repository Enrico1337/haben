import { designWithDefaults } from "@haben/core";
import { startvorlage } from "@haben/dokumente";
import { testschrift } from "@haben/dokumente/testschrift";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { SETTINGS_EXPORT_VERSION } from "./format.ts";
import { withChecksum } from "./integritaet.ts";

const KUNDE = "0b6a1c1e-5d7e-4f0a-9a43-1f2d3c4b5a60";
const LAGER = { name: "Nordwerk GmbH, Lager Süd", adresszusatz: "Tor 3", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE", vorgabe: true };
const LIEFERANT = "5a2b8c4d-1e3f-4a5b-8c6d-7e8f9a0b1c2d";
const NORD = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const LAYOUT = "4f1e2d3c-6b5a-4978-8a1b-2c3d4e5f6a70";
const SCHRIFT = testschrift();
const PNG = new Uint8Array(readFileSync(new URL("../../../../public/icon-192.png", import.meta.url)));
const PDF = new TextEncoder().encode("%PDF-1.7\nAllgemeine Geschäftsbedingungen\n%%EOF\n");
const HEUTE = "2026-12-20";
const ERIKA = { idnr: "65929970489", anrede: "Frau", vorname: "Erika", name: "Mustermann", geburtsdatum: "1980-05-17" };
const actor = "inhaber-neu";

/** Die JSON aus dem ZIP, wie der Import sie liest */
const einstellungen = (zip: Uint8Array) => JSON.parse(strFromU8(unzipSync(zip)["einstellungen.json"]!));

/** Dasselbe ZIP mit ersetzten Dateien */
const neuGepackt = (dateien: Record<string, Uint8Array>, ersetzt: Record<string, Uint8Array>) => zipSync({ ...dateien, ...ersetzt });

/**
 * Das ZIP, nachdem Safari es beim Laden entpackt hat (Voreinstellung „Sichere Dateien nach dem Laden öffnen“, das ZIP
 * kommt in den Papierkorb) und der Finder den Ordner mit „Komprimieren“ wieder gepackt hat: alles im Ordner, mit
 * Ordnereinträgen und unter __MACOSX/ den erweiterten Attributen je Datei. Aufbau wie `ditto -c -k --sequesterRsrc --keepParent`.
 */
function vomFinderNeuGepackt(zip: Uint8Array, ordner: string): Uint8Array {
  const leer = new Uint8Array(0);
  const attribute = strToU8("Mac OS X        ATTR com.apple.quarantine");
  const neu: Record<string, Uint8Array> = { [`${ordner}/`]: leer, "__MACOSX/": leer, [`__MACOSX/${ordner}/`]: leer };
  for (const [name, bytes] of Object.entries(unzipSync(zip))) {
    neu[`${ordner}/${name}`] = bytes;
    if (name.endsWith("/")) {
      neu[`__MACOSX/${ordner}/${name}`] = leer;
      neu[`__MACOSX/${ordner}/._${name.slice(0, -1)}`] = attribute;
    } else {
      const teile = name.split("/");
      const datei = teile.pop()!;
      neu[`__MACOSX/${ordner}/${teile.map((teil) => `${teil}/`).join("")}._${datei}`] = attribute;
    }
  }
  return zipSync(neu);
}

type Zeile = Record<string, unknown>;
const gesetzt = (zeile: Zeile, feld: string) => ({ ...zeile, [feld]: zeile[feld] !== null });
const ohneId = (zeilen: Zeile[]) => zeilen.map(({ id: _, ...zeile }) => zeile);

type Datei = Zeile & {
  company: Zeile & { dunning: Zeile };
  einrichtung: Zeile;
  letterheadProfiles: Zeile[];
  units: Zeile[];
  bankverbindungen: Zeile[];
  articles: Zeile[];
  contacts: Zeile[];
  contactPersons: Zeile[];
  textBlocks: Zeile[];
  ownAccounts: Zeile[];
};

/** Was der Import neu vergibt (IDs, Zeitpunkte) oder vervollständigt (Vorgaben), gleich gemacht; alles andere muss ankommen */
function vergleichbar(datei: Datei) {
  const { exportedAt: _a, appVersion: _v, sha256: _s, ...rest } = datei;
  return {
    ...rest,
    company: { ...gesetzt(datei.company, "companySavedAt"), dunning: { autoBaseRate: false, baseRateSince: null, ...datei.company.dunning } },
    einrichtung: gesetzt(datei.einrichtung, "fragenAt"),
    letterheadProfiles: ohneId(datei.letterheadProfiles).map((profil) => ({ ...profil, settings: designWithDefaults(profil.settings as never) })),
    units: ohneId(datei.units).map((zeile) => gesetzt(zeile, "archivedAt")),
    articles: ohneId(datei.articles).map((zeile) => gesetzt(zeile, "archivedAt")),
    contacts: datei.contacts.map((zeile) => gesetzt(zeile, "archivedAt")),
    contactPersons: ohneId(datei.contactPersons).map((zeile) => gesetzt(zeile, "deactivatedAt")),
    textBlocks: ohneId(datei.textBlocks).map((zeile) => gesetzt(zeile, "archivedAt")),
    ownAccounts: ohneId(datei.ownAccounts).map((zeile) => gesetzt(zeile, "archivedAt")),
  };
}

describe.skipIf(!testDatabaseUrl)("Einstellungen übernehmen (Postgres)", () => {
  let instanzwechsel: typeof import("./index.ts");
  let storage: typeof import("../../storage.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    instanzwechsel = await import("./index.ts");
    storage = await import("../../storage.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Alles leeren, was eine neue Instanz nicht hat */
  const neuBeginnen = () =>
    leeren(
      sql,
    )`truncate company, einrichtung, bankverbindungen, contacts, contact_persons, text_blocks, articles, units, own_accounts, beleg_layouts, letterhead_profiles,
      company_logo, letterhead_background, custom_fonts, quote_default_attachments, custom_pages, procedure_details, invoice_number_counters, quote_number_counters,
      mail_settings, audit_log, audit_chain cascade`;

  beforeEach(async () => {
    await neuBeginnen();
  });

  /** Die Testinstanz, aus der exportiert wird; alle Werte so, wie die Formulare sie annehmen */
  async function testinstanz() {
    await sql`insert into company(id, name, strasse, plz, ort, postanschrift_adresszusatz, postanschrift_strasse, postanschrift_plz, postanschrift_ort, email, steuernummer, ust_id, iban, bic, kontenrahmen, versteuerung, payment_term_days,
        invoice_number_format, quote_number_format, delivery_note_number_format, invoice_counter_running, customer_number_format, customer_number_next, datev_berater_nr, datev_mandant_nr,
        taxpayer, nav_color, archive_search, mcp_enabled, firmendaten_gespeichert_at, mindestbestand, zahlungssatz, schlusssatz_angebot, liquiditaet_lohn,
        order_confirmation_number_format, order_confirmation_counter_running)
      values (1, 'Muster Design', 'Lindenstraße 4', '04109', 'Leipzig', 'c/o Musterbüro#12', 'Brühl 1', '04109', 'Leipzig', 'rechnung@muster.example', '231/815/08150', 'DE123456789', 'DE89370400440532013000',
        'COBADEFFXXX', 'SKR04', 'soll', 21, 'RE-{NNNN}', 'AN-{JJJJ}-{NNN}', 'LI-{JJ}-{NNNN}', true, 'K-{NNNN}', 42, '12345', '678',
        ${JSON.stringify({ a: ERIKA })}::jsonb, '#1D4ED8', false, true, now(), 500000, 'Bitte zahle bis {faellig}.', 'Gilt bis {gueltig}.', false,
        'AB{NNNN}', true)`;
    await sql`insert into einrichtung(id, ausgeblendete_bereiche, fragen_at) values (1, ${JSON.stringify(["personal"])}::jsonb, now())`;
    // Weitere Zahlungskonten (#1887): eins als bevorzugtes des Kunden, eins ohne Kontakt
    await sql`insert into bankverbindungen(id, bezeichnung, iban, bank) values (${NORD}, 'Objekt Nord', 'DE02120300000000202051', 'Deutsche Kreditbank')`;
    await sql`insert into bankverbindungen(bezeichnung, iban) values ('Rücklage', 'DE75512108001245126199')`;
    await sql`insert into contacts(id, kundennummer, name, adresszusatz, ort, email, kommunikation, debitor_nr, lexoffice_id, bankverbindung_id, lieferanschriften, vat_territory, tax_treatment, tax_exemption, is_sammelkontakt, external_source, external_id)
      values (${KUNDE}, 'K-0041', 'Nordwerk GmbH', 'Abteilung Einkauf', 'Helgoland', 'einkauf@nordwerk.example',
        '[{"art":"email","zweck":"allgemein","wert":"einkauf@nordwerk.example"}]'::jsonb, 10041, 'lx-41', ${NORD}, ${JSON.stringify([LAGER])}::jsonb, 'helgoland',
        'steuerfrei', '{"number":"21"}'::jsonb, true, 'abo', 'K-4711')`;
    await sql`insert into contacts(id, is_customer, is_supplier, name, archived_at) values (${LIEFERANT}, false, true, 'Altlieferant KG', now())`;
    await sql`insert into contact_persons(contact_id, name, funktion, anrede, created_by) values (${KUNDE}, 'Jana Peters', 'Einkauf', 'Sehr geehrte Frau Peters', 'test-user')`;
    await sql`insert into text_blocks(name, kind, text, contact_id) values ('Rahmenvertrag', 'kopf', 'Gemäß Rahmenvertrag RV-17 berechnen wir:', ${KUNDE})`;
    await sql`insert into units(label, code) values ('Lizenz', 'C62')`;
    await sql`insert into articles(number, description, description_en, detail_en, unit, unit_price, tax_rate) values ('L-1', 'Jahreslizenz', 'Annual licence', 'One seat', 'Lizenz', 49000, 1900)`;
    await sql`insert into own_accounts(kontenrahmen, account, name, parent_category, created_by) values ('SKR04', '6999', 'Software-Abos', 'software', 'test-user')`;
    await sql`insert into beleg_layouts(id, name, art, source, sha256, schema_version, packages)
      values (${LAYOUT}, 'Mein Layout', 'beleg', ${startvorlage("beleg")}, 'x', 1, '[]'::jsonb)`;
    // Wie ein Profil seit Migration 0312 (#113), mit accentFromLayout; ohne gilt es als Datei von davor
    await sql`insert into letterhead_profiles(name, is_default, settings)
      values ('Standard', true, ${JSON.stringify({ accent: "#1F6FEB", font: "plex-sans", accentFromLayout: false, layouts: { rechnung: { kind: "eigen", id: LAYOUT } } })}::jsonb)`;
    await sql`insert into company_logo(id, logo, format, sha256) values (1, ${Buffer.from(PNG)}, 'png', 'x')`;
    await sql`insert into custom_fonts(family, style, filename, font, sha256, embedding_restricted)
      values ('Testschrift A', 'Regular', 'Haus schrift.ttf', ${Buffer.from(SCHRIFT)}, 'x', false)`;
    const sha256 = await storage.storeFile(PDF);
    await sql`insert into quote_default_attachments(filename, mime_type, sha256, size) values ('AGB.pdf', 'application/pdf', ${sha256}, ${PDF.length})`;
    await sql`insert into custom_pages(name, url, position, open_mode) values ('Wiki', 'https://wiki.example.org/', 'before', 'same_tab')`;
    await sql`insert into procedure_details(id, verantwortlich) values (1, 'Erika Mustermann')`;
    await mailEinrichten();
    await sql`update mail_settings set from_name = 'Muster Design', reply_to = 'antworten@muster.example', templates = ${JSON.stringify({ "rechnung:de": { subject: "Rechnung {nummer}", body: "Hallo" } })}::jsonb`;
  }

  /** Versand mit Zugang, wie ihn jemand vor dem Übernehmen einrichtet */
  async function mailEinrichten() {
    await sql`insert into mail_settings(id, transport, host, port, secure, username, ciphertext, from_address, reminder_to)
      values (1, 'smtp', 'smtp.example.org', 587, false, 'versand@example.org', ${Buffer.from("x")}, 'rechnung@muster.example', 'erika@muster.example')`;
  }

  /** Exportieren, die Testinstanz verwerfen: danach ist die Datenbank wie eine neue Instanz */
  async function exportierenUndNeu(): Promise<Uint8Array> {
    const text = await instanzwechsel.exportSettingsZip(new Date("2026-12-20T10:00:00Z"));
    await neuBeginnen();
    return text;
  }

  it("übernimmt Firmendaten, Gestaltung und Stammdaten mit ihren Verweisen", async () => {
    await testinstanz();
    const text = await exportierenUndNeu();
    await mailEinrichten();

    const result = await instanzwechsel.importSettings(actor, text, HEUTE);

    expect(result).toEqual({ contacts: 2, articles: 1, textBlocks: 1, layouts: 1, mail: true });
    const [firma] = await sql`select * from company`;
    expect(firma).toMatchObject({
      name: "Muster Design",
      plz: "04109",
      kontenrahmen: "SKR04",
      versteuerung: "soll",
      payment_term_days: 21,
      invoice_number_format: "RE-{NNNN}",
      // Nummernformat der Lieferscheine (#2479)
      delivery_note_number_format: "LI-{JJ}-{NNNN}",
      delivery_note_counter_running: false,
      // Auftragsbestätigungen (#3610)
      order_confirmation_number_format: "AB{NNNN}",
      order_confirmation_counter_running: true,
      invoice_counter_running: true,
      customer_number_format: "K-{NNNN}",
      customer_number_next: 42,
      datev_berater_nr: "12345",
      taxpayer: { a: ERIKA },
      nav_color: "#1D4ED8",
      archive_search: false,
      mcp_enabled: false,
      // bigint liest die Testverbindung als Zahl, wie Drizzle in der App (#2587)
      mindestbestand: 500_000,
      liquiditaet_lohn: false,
    });
    expect(firma!.firmendaten_gespeichert_at).not.toBeNull();
    expect([firma!.postanschrift_adresszusatz, firma!.postanschrift_strasse, firma!.postanschrift_plz, firma!.postanschrift_ort]).toEqual([
      "c/o Musterbüro#12",
      "Brühl 1",
      "04109",
      "Leipzig",
    ]);
    expect([firma!.zahlungssatz, firma!.schlusssatz_angebot]).toEqual(["Bitte zahle bis {faellig}.", "Gilt bis {gueltig}."]);
    expect((await sql`select ausgeblendete_bereiche from einrichtung`)[0]!.ausgeblendete_bereiche).toEqual(["/lohn", "/sv-meldeportal"]);

    const kontakte = await sql`select id, kundennummer, name, debitor_nr, lexoffice_id, archived_at from contacts order by name`;
    expect(kontakte.map((k) => [k.id, k.kundennummer, k.name, k.debitor_nr, k.lexoffice_id, k.archived_at !== null])).toEqual([
      [LIEFERANT, null, "Altlieferant KG", null, null, true],
      [KUNDE, "K-0041", "Nordwerk GmbH", 10041, "lx-41", false],
    ]);
    expect(
      (
        await sql`select bankverbindung_id, adresszusatz, lieferanschriften, vat_territory, tax_treatment, tax_exemption, is_sammelkontakt,
          external_source, external_id from contacts where id = ${KUNDE}`
      )[0],
    ).toEqual({
      bankverbindung_id: NORD,
      // Referenz eines Dienstes (#3500): Er findet den Kontakt nach dem Umzug wieder
      external_source: "abo",
      external_id: "K-4711",
      // Sammelkontakt (#3442)
      is_sammelkontakt: true,
      adresszusatz: "Abteilung Einkauf",
      // Gespeicherte Lieferanschriften (#913) gehen mit, samt Vorgabe
      lieferanschriften: [LAGER],
      vat_territory: "helgoland",
      // Umsatzsteuer-Vorgabe samt Vorschrift (#2512)
      tax_treatment: "steuerfrei",
      tax_exemption: { number: "21" },
    });
    const bankverbindungen = await sql`select id, bezeichnung, iban, bank from bankverbindungen order by bezeichnung`;
    expect(bankverbindungen.map((b) => [b.bezeichnung, b.iban, b.bank])).toEqual([
      ["Objekt Nord", "DE02120300000000202051", "Deutsche Kreditbank"],
      ["Rücklage", "DE75512108001245126199", ""],
    ]);
    expect(bankverbindungen[0]!.id).toBe(NORD);
    expect(await sql`select contact_id, name, funktion, anrede, created_by from contact_persons`).toEqual([
      { contact_id: KUNDE, name: "Jana Peters", funktion: "Einkauf", anrede: "Sehr geehrte Frau Peters", created_by: actor },
    ]);
    expect((await sql`select contact_id from text_blocks`)[0]!.contact_id).toBe(KUNDE);
    expect(await sql`select number, unit, unit_price, description_en, detail_en from articles`).toEqual([
      { number: "L-1", unit: "Lizenz", unit_price: 49000, description_en: "Annual licence", detail_en: "One seat" },
    ]);
    expect(await sql`select kontenrahmen, account, name, created_by from own_accounts`).toEqual([
      { kontenrahmen: "SKR04", account: "6999", name: "Software-Abos", created_by: actor },
    ]);
    expect(await sql`select name, url, position, open_mode from custom_pages`).toEqual([
      { name: "Wiki", url: "https://wiki.example.org/", position: "before", open_mode: "same_tab" },
    ]);
    expect((await sql`select verantwortlich from procedure_details`)[0]!.verantwortlich).toBe("Erika Mustermann");
  });

  it("übernimmt einen Kontakt, an dem schon Schadensersatz als Vorgabe gespeichert ist, ohne diese Vorgabe (#2512)", async () => {
    await testinstanz();
    // So konnte es die API vor der Sperre speichern; die Vorgabe wirkte nie, die Übernahme lässt sie weg
    await sql`update contacts set tax_treatment = 'nicht_steuerbar', tax_exemption = null where id = ${KUNDE}`;
    const zip = await exportierenUndNeu();
    await instanzwechsel.importSettings(actor, zip, HEUTE);
    expect(await sql`select name, tax_treatment from contacts where id = ${KUNDE}`).toEqual([{ name: "Nordwerk GmbH", tax_treatment: null }]);
  });

  it("ergibt nach dem Übernehmen wieder dieselbe Datei, bis auf neue IDs und Zeitpunkte", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const vorher = einstellungen(zip);
    await mailEinrichten();

    await instanzwechsel.importSettings(actor, zip, HEUTE);

    const nachher = einstellungen(await instanzwechsel.exportSettingsZip(new Date("2026-12-20T10:00:00Z")));
    expect(vergleichbar(nachher)).toEqual(vergleichbar(vorher));
  });

  it.each([
    {
      fall: "SKR03, Ist, Kleinunternehmer",
      kontenrahmen: "SKR03",
      versteuerung: "ist",
      kleinunternehmer: true,
      regelbesteuerungAb: null,
      rechtsform: "einzelunternehmen",
      konto: "4999",
    },
    {
      fall: "SKR04, Soll, GmbH, Regelbesteuerung ab März 2025",
      kontenrahmen: "SKR04",
      versteuerung: "soll",
      kleinunternehmer: false,
      regelbesteuerungAb: "2025-03-01",
      rechtsform: "gmbh",
      konto: "6999",
    },
  ])(
    "ergibt auch mit $fall nach dem Übernehmen wieder dieselbe Datei",
    async ({ kontenrahmen, versteuerung, kleinunternehmer, regelbesteuerungAb, rechtsform, konto }) => {
      await testinstanz();
      const gmbh = rechtsform === "gmbh";
      await sql`update company set kontenrahmen = ${kontenrahmen}, versteuerung = ${versteuerung}, kleinunternehmer = ${kleinunternehmer}, rechtsform = ${rechtsform},
      regelbesteuerung_ab = ${regelbesteuerungAb}, registergericht = ${gmbh ? "Amtsgericht Leipzig" : ""}, registernummer = ${gmbh ? "HRB 12345" : ""}, geschaeftsfuehrer = ${gmbh ? "Erika Mustermann" : ""},
      wirtschaftsjahr_beginn = ${gmbh ? 10 : 1}`;
      // Nummer und Kontenrahmen eines eigenen Kontos ändern sich nie (Trigger 0211): neu anlegen
      await sql`delete from own_accounts`;
      await sql`insert into own_accounts(kontenrahmen, account, name, parent_category, created_by) values (${kontenrahmen}, ${konto}, 'Software-Abos', 'software', 'test-user')`;
      const zip = await exportierenUndNeu();
      await mailEinrichten();

      await instanzwechsel.importSettings(actor, zip, HEUTE);

      const nachher = einstellungen(await instanzwechsel.exportSettingsZip(new Date("2026-12-20T10:00:00Z")));
      expect(vergleichbar(nachher)).toEqual(vergleichbar(einstellungen(zip)));
      expect(nachher.company).toMatchObject({
        kontenrahmen,
        versteuerung,
        kleinunternehmer,
        regelbesteuerungAb,
        rechtsform,
        wirtschaftsjahrBeginn: gmbh ? 10 : 1,
      });
      expect(nachher.ownAccounts).toEqual([expect.objectContaining({ kontenrahmen, account: konto })]);
    },
  );

  it("übernimmt Kontenrahmen und Beginn auch, wenn die neue Instanz schon ein abweichendes Wirtschaftsjahr gespeichert hat (#2881)", async () => {
    await testinstanz();
    await sql`update company set kontenrahmen = 'SKR04', rechtsform = 'gmbh', registergericht = 'Amtsgericht Leipzig', registernummer = 'HRB 12345',
      geschaeftsfuehrer = 'Erika Mustermann', wirtschaftsjahr_beginn = 10`;
    await sql`delete from own_accounts`;
    const zip = await exportierenUndNeu();
    await mailEinrichten();
    // Die Firmendaten der neuen Instanz dürfen schon eingerichtet sein; die Datei überschreibt sie (#488)
    await sql`insert into company(id, name, kontenrahmen, rechtsform, wirtschaftsjahr_beginn) values (1, 'Neu', 'SKR03', 'gmbh', 10)`;

    await instanzwechsel.importSettings(actor, zip, HEUTE);

    const nachher = einstellungen(await instanzwechsel.exportSettingsZip(new Date("2026-12-20T10:00:00Z")));
    expect(nachher.company).toMatchObject({ kontenrahmen: "SKR04", rechtsform: "gmbh", wirtschaftsjahrBeginn: 10 });
  });

  it("übersetzt die Fragen einer Datei älterer Versionen in ihre Menüpunkte, feste und unbekannte fallen weg", async () => {
    const { einrichtungUebernehmen } = await import("../stammdaten/uebernahme.ts");
    const { withActor } = await import("../../db/actor.ts");
    await withActor(actor, (tx) =>
      einrichtungUebernehmen(tx, { ausgeblendeteBereiche: ["anlagen", "mahnwesen", "/rechnungen", "gibtsnicht"], fragenAt: null, offen: [] }),
    );
    expect((await sql`select ausgeblendete_bereiche from einrichtung`)[0]!.ausgeblendete_bereiche).toEqual(["/anlagen", "/darlehen", "mahnwesen"]);
  });

  it("wartet auf eine gleichzeitige Änderung der Fußzeile, damit zusammengeführt keine fünfte Spalte entsteht (#1651)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    await mailEinrichten();
    let freigeben!: () => void;
    const offen = new Promise<void>((resolve) => {
      freigeben = resolve;
    });
    const andere = sql.begin(async (t) => {
      await t`select pg_advisory_xact_lock(hashtext('haben.fusszeile'))`;
      await offen;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    let fertig = false;
    const uebernahme = instanzwechsel.importSettings(actor, zip, HEUTE).then(() => {
      fertig = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(fertig).toBe(false);
    freigeben();
    await andere;
    await uebernahme;
    expect(fertig).toBe(true);
  });

  it("übernimmt Logo, Schriften, Layout samt Zuordnung, Standardanhang und E-Mail-Vorlagen, ohne den Zugang zu ändern", async () => {
    await testinstanz();
    const text = await exportierenUndNeu();
    await mailEinrichten();

    await instanzwechsel.importSettings(actor, text, HEUTE);

    const [logo] = await sql`select logo, sha256 from company_logo`;
    expect(new Uint8Array(logo!.logo)).toEqual(PNG);
    expect(logo!.sha256).toBe(createHash("sha256").update(PNG).digest("hex"));
    const [schrift] = await sql`select family, style, filename, font, sha256 from custom_fonts`;
    expect(schrift).toMatchObject({ family: "Testschrift A", style: "Regular", filename: "Haus schrift.ttf" });
    expect(new Uint8Array(schrift!.font)).toEqual(SCHRIFT);
    expect(schrift!.sha256).toBe(createHash("sha256").update(SCHRIFT).digest("hex"));
    expect(await sql`select id, name, approved_sha256 from beleg_layouts`).toEqual([{ id: LAYOUT, name: "Mein Layout", approved_sha256: null }]);
    const [profil] = await sql`select settings from letterhead_profiles where is_default`;
    expect(profil!.settings).toMatchObject({ accent: "#1F6FEB", layouts: { rechnung: { kind: "eigen", id: LAYOUT }, mahnung: { kind: "eingebaut" } } });
    const [anhang] = await sql`select filename, sha256 from quote_default_attachments`;
    expect(anhang!.filename).toBe("AGB.pdf");
    expect(new Uint8Array(await storage.loadFile(anhang!.sha256))).toEqual(PDF);
    const [mail] = await sql`select host, username, from_name, reply_to, templates from mail_settings`;
    expect(mail).toEqual({
      host: "smtp.example.org",
      username: "versand@example.org",
      from_name: "Muster Design",
      reply_to: "antworten@muster.example",
      templates: { "rechnung:de": { subject: "Rechnung {nummer}", body: "Hallo" } },
    });
  });

  it("übernimmt jedes eingebaute Layout aus dem Katalog samt Optionen (#113)", async () => {
    await testinstanz();
    const settings = {
      accent: "#1F6FEB",
      font: "layout",
      accentFromLayout: true,
      layouts: { rechnung: { kind: "eingebaut", id: "modern" } },
      layoutOptions: { modern: { akzent: "sparsam" } },
    };
    await sql`update letterhead_profiles set settings = ${JSON.stringify(settings)}::jsonb`;

    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    const [profil] = await sql`select settings from letterhead_profiles where is_default`;
    expect(profil!.settings).toMatchObject({ ...settings, layouts: { rechnung: { kind: "eingebaut", id: "modern" } } });
  });

  it("liest eine Datei von vor Migration 0312 wie die Migration: bisheriges Layout, bisherige Schrift, eigene Farbe (#113)", async () => {
    await testinstanz();
    // So stand das Profil vor 0312 in der Datenbank: eingebaut hieß „klassisch“, Schrift und accentFromLayout fehlen
    const alt = {
      accent: "#1F6FEB",
      logoSize: "l",
      layouts: { rechnung: { kind: "eingebaut", id: "klassisch" }, mahnung: { kind: "eingebaut", id: "klassisch" } },
    };
    await sql`update letterhead_profiles set settings = ${JSON.stringify(alt)}::jsonb`;

    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    const [profil] = await sql`select settings from letterhead_profiles where is_default`;
    expect(profil!.settings).toMatchObject({
      accent: "#1F6FEB",
      logoSize: "l",
      font: "plex-sans",
      accentFromLayout: false,
      layouts: { rechnung: { kind: "eingebaut", id: "klar" }, mahnung: { kind: "eingebaut", id: "klar" } },
      layoutOptions: { klar: { fassung: "klassisch" } },
    });
  });

  it("übernimmt ein Layout mit Paketen als freigegeben, geladen werden sie erst auf Klick; Pakete müssen zum Quelltext passen", async () => {
    await testinstanz();
    const source = `#import "@preview/cetz:0.3.4": canvas\n${startvorlage("beleg")}`;
    const cetz = [{ name: "@preview/cetz", version: "0.3.4" }];
    await sql`update beleg_layouts set source = ${source}, packages = ${JSON.stringify(cetz)}::jsonb where id = ${LAYOUT}`;
    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    const [layout] = await sql`select packages, sha256, approved_sha256 from beleg_layouts`;
    expect(layout).toEqual({ packages: cetz, sha256: createHash("sha256").update(source).digest("hex"), approved_sha256: layout!.sha256 });

    await neuBeginnen();
    await testinstanz();
    await sql`update beleg_layouts set source = ${source}, packages = '[]'::jsonb where id = ${LAYOUT}`;
    await expect(instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE)).rejects.toThrow(
      "Layout „Mein Layout“: Die Pakete passen nicht zum Quelltext.",
    );
  });

  it("setzt ein eigenes Layout ohne Pakete wie beim Hochladen zur Probe und lehnt eines ohne Pflichtangaben ab", async () => {
    await testinstanz();
    await sql`update beleg_layouts set source = '#let rechnung(daten) = [Rechnung]' where id = ${LAYOUT}`;

    await expect(instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE)).rejects.toThrow(
      /^Layout „Mein Layout“: Das Layout verwendet diese Pflichtfelder nicht/,
    );
    expect(await sql`select 1 from beleg_layouts`).toEqual([]);
  });

  it.each([
    ["ein Paket nur im Kommentar nennt", "// @preview/cetz:0.3.4\n#let rechnung(daten) = [Rechnung]"],
    // Kein #import: Typst lädt nichts, die Meldung kommt aus dem Layout selbst
    ["nur die Meldung eines fehlenden Pakets nachahmt", `// @preview/cetz:0.3.4\n#panic("failed to download package")\n${startvorlage("beleg")}`],
  ])("gibt ein Layout nicht frei, das %s", async (_, source) => {
    await testinstanz();
    const cetz = [{ name: "@preview/cetz", version: "0.3.4" }];
    await sql`update beleg_layouts set source = ${source}, packages = ${JSON.stringify(cetz)}::jsonb where id = ${LAYOUT}`;

    await expect(instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE)).rejects.toThrow();
    expect(await sql`select 1 from beleg_layouts`).toEqual([]);
  });

  it("gibt ein Layout nicht frei, das ein anderes Paket lädt als die Datei nennt", async () => {
    await testinstanz();
    const cetz = [{ name: "@preview/cetz", version: "0.3.4" }];
    // cetz steht nur im Kommentar; den zusammengesetzten Namen sieht erst Typst beim Setzen
    const source = `// @preview/cetz:0.3.4\n#import "@preview/" + "tablex:0.0.8": tablex\n${startvorlage("beleg")}`;
    await sql`update beleg_layouts set source = ${source}, packages = ${JSON.stringify(cetz)}::jsonb where id = ${LAYOUT}`;

    await expect(instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE)).rejects.toThrow("@preview/tablex:0.0.8");
    expect(await sql`select 1 from beleg_layouts`).toEqual([]);
  });

  it("gibt ein Layout nicht frei, wenn nur die Paketliste das zusammengesetzt geladene Paket nennt", async () => {
    await testinstanz();
    // „Pakete neu laden“ lädt die Pakete aus dem Quelltext, nicht die Liste der Datei
    const liste = [
      { name: "@preview/cetz", version: "0.3.4" },
      { name: "@preview/tablex", version: "0.0.8" },
    ];
    const source = `// @preview/cetz:0.3.4\n#import "@preview/" + "tablex:0.0.8": tablex\n${startvorlage("beleg")}`;
    await sql`update beleg_layouts set source = ${source}, packages = ${JSON.stringify(liste)}::jsonb where id = ${LAYOUT}`;

    await expect(instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE)).rejects.toThrow("@preview/tablex:0.0.8");
    expect(await sql`select 1 from beleg_layouts`).toEqual([]);
  });

  it("gibt ein Layout frei, das ohne seine Pakete auch an einer Folge davon scheitert", async () => {
    await testinstanz();
    const cetz = [{ name: "@preview/cetz", version: "0.3.4" }];
    // Ohne cetz fehlt der Wert, den der zweite #context abfragt; Typst meldet dazu „array is empty“
    const source = `#context { import "@preview/cetz:0.3.4": canvas; [#metadata(1) <wert>] }\n#context query(<wert>).first().value\n${startvorlage("beleg")}`;
    await sql`update beleg_layouts set source = ${source}, packages = ${JSON.stringify(cetz)}::jsonb where id = ${LAYOUT}`;

    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    const sha256 = createHash("sha256").update(source).digest("hex");
    expect(await sql`select packages, approved_sha256 from beleg_layouts`).toEqual([{ packages: cetz, approved_sha256: sha256 }]);
  });

  it("speichert ein Layout, das ohne seine Pakete setzt, wie eines ohne Pakete: geprüft und ohne Freigabe", async () => {
    await testinstanz();
    const cetz = [{ name: "@preview/cetz", version: "0.3.4" }];
    const source = `// Früher: #import "@preview/cetz:0.3.4": canvas\n${startvorlage("beleg")}`;
    await sql`update beleg_layouts set source = ${source}, packages = ${JSON.stringify(cetz)}::jsonb where id = ${LAYOUT}`;

    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    expect(await sql`select packages, approved_sha256 from beleg_layouts`).toEqual([{ packages: [], approved_sha256: null }]);
  });

  it("lehnt ein Layout ab, dessen Quelltext kein Paket lädt, wenn die Datei trotzdem Pakete nennt", async () => {
    await testinstanz();
    // Die Liste in der Datei allein macht kein Layout mit Paketen: Ohne #import im Quelltext gäbe es nichts nachzuladen,
    // „Pakete neu laden“ prüfte es nie, es bliebe ohne Probesatz freigegeben und setzte trotzdem
    const cetz = [{ name: "@preview/cetz", version: "0.3.4" }];
    await sql`update beleg_layouts set source = '#let rechnung(daten) = [Rechnung]', packages = ${JSON.stringify(cetz)}::jsonb where id = ${LAYOUT}`;

    await expect(instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE)).rejects.toThrow(
      "Layout „Mein Layout“: Die Pakete passen nicht zum Quelltext.",
    );
    expect(await sql`select 1 from beleg_layouts`).toEqual([]);
  });

  it("schreibt jede Änderung mit der Person ins Änderungsprotokoll", async () => {
    await testinstanz();
    const text = await exportierenUndNeu();
    const vorher = (await sql`select coalesce(max(id), 0) as id from audit_log`)[0]!.id;

    await instanzwechsel.importSettings(actor, text, HEUTE);

    const eintraege = await sql`select distinct actor, table_name from audit_log where id > ${vorher} and table_name in ('company', 'contacts', 'articles')`;
    expect(eintraege.map((e) => e.table_name).sort()).toEqual(["articles", "company", "contacts"]);
    expect(new Set(eintraege.map((e) => e.actor))).toEqual(new Set([actor]));
  });

  it("legt ohne eingerichteten Versand keine E-Mail-Einstellungen an und sagt es", async () => {
    await testinstanz();
    const text = await exportierenUndNeu();

    expect((await instanzwechsel.importSettings(actor, text, HEUTE)).mail).toBe(false);
    expect(await sql`select id from mail_settings`).toEqual([]);
  });

  it("lässt offene Fragen offen, wenn die Firmendaten in der alten Instanz nie bewusst gespeichert wurden", async () => {
    await testinstanz();
    await sql`update company set firmendaten_gespeichert_at = null`;
    await sql`update einrichtung set offen = '["kleinunternehmer"]'::jsonb`;

    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    expect((await sql`select offen from einrichtung`)[0]!.offen).toEqual(["kleinunternehmer"]);
    expect((await sql`select firmendaten_gespeichert_at from company`)[0]!.firmendaten_gespeichert_at).toBeNull();
  });

  it("gibt einem Kunden ohne Kundennummer keine neue und lässt den Zähler stehen", async () => {
    await testinstanz();
    await sql`insert into contacts(name) values ('Ohne Nummer GmbH')`;

    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    expect((await sql`select kundennummer from contacts where name = 'Ohne Nummer GmbH'`)[0]!.kundennummer).toBeNull();
    expect((await sql`select customer_number_next from company`)[0]!.customer_number_next).toBe(42);
  });

  it("meldet ungültige Werte auf Deutsch", async () => {
    await testinstanz();
    await sql`update contacts set language = 'xx' where id = ${KUNDE}`;

    await expect(instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE)).rejects.toThrow(
      /^Kontakt „Nordwerk GmbH“ \(language\): Ungültige Option/,
    );
  });

  it("hält beim Übernehmen die Höchstzahl eigener Layouts des Betreibers ein (LAYOUTS_MAX_COUNT)", async () => {
    const layouts = await import("../stammdaten/layout-uebernahme.ts");
    const { withActor } = await import("../../db/actor.ts");
    const layout = (id: string, name: string) => ({ id, name, art: "beleg" as const, source: startvorlage("beleg"), schemaVersion: 1, packages: [] });

    await expect(
      withActor(actor, async (tx) => {
        await layouts.insertImportedLayout(tx, layout(LAYOUT, "Eins"), { maxCount: 1 });
        await layouts.insertImportedLayout(tx, layout(KUNDE, "Zwei"), { maxCount: 1 });
      }),
    ).rejects.toThrow(/mehr erlaubt diese Installation nicht/);
  });

  it("lehnt eine Instanz ab, in der schon Stammdaten oder Belege angelegt sind, und ändert nichts", async () => {
    await testinstanz();
    const text = await exportierenUndNeu();
    await sql`insert into company(id, name) values (1, 'Neue Firma')`;
    await sql`insert into contacts(name) values ('Schon da GmbH')`;

    await expect(instanzwechsel.importSettings(actor, text, HEUTE)).rejects.toThrow(
      "Einstellungen lassen sich nur in eine neue Instanz übernehmen. Hier gibt es schon Kontakte.",
    );
    expect((await sql`select name from company`)[0]!.name).toBe("Neue Firma");
    expect(await sql`select name from contacts`).toEqual([{ name: "Schon da GmbH" }]);
  });

  it("übernimmt alles oder nichts und nennt den Eintrag, der nicht passt", async () => {
    await testinstanz();
    await sql`update contacts set email = 'keine-adresse' where id = ${KUNDE}`;
    const text = await exportierenUndNeu();

    await expect(instanzwechsel.importSettings(actor, text, HEUTE)).rejects.toThrow(/^Kontakt „Nordwerk GmbH“ \(email\): Keine gültige E-Mail-Adresse/);
    for (const tabelle of ["company", "contacts", "units", "articles", "company_logo", "beleg_layouts"])
      expect(await sql`select 1 from ${sql(tabelle)}`, tabelle).toEqual([]);
  });

  it("liest eine Datei der Version 1: die Standard-Einleitungen der Firmendaten werden Standard-Bausteine (#1494)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    const alt = withChecksum({ ...inhalt, version: 1, company: { ...inhalt.company, invoiceIntro: "Für meine Leistungen berechne ich:", quoteIntro: "" } });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select kind, text, standard_fuer from text_blocks where standard_fuer is not null`).toEqual([
      { kind: "kopf", text: "Für meine Leistungen berechne ich:", standard_fuer: "rechnung" },
    ]);
  });

  it.each([
    [20, "Sehr geehrte Damen und Herren,\nunsere Rechnung ist noch offen."],
    [21, "unsere Rechnung ist noch offen."],
  ])("liest eine Datei der Version %i: die Anrede der Mahnung steht danach in der Standard-Einleitung (#355)", async (version, erinnerung) => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    const baustein = (name: string, kind: string, text: string, standardFuer: string | null) => ({
      name,
      kind,
      text,
      contactId: null,
      standardFuer,
      archivedAt: null,
    });
    const textBlocks = [
      baustein("Erinnerung", "kopf", "unsere Rechnung ist noch offen.", "mahnstufe_1"),
      baustein("Mahnung", "kopf", "Guten Tag {ansprechpartner}, bitte zahlen.", "mahnstufe_2"),
      baustein("Schluss", "fuss", "Rufen Sie mich gern an.", "mahnstufe_1"),
      baustein("Rechnung", "kopf", "Ich berechne Ihnen:", "rechnung"),
    ];
    const datei = withChecksum({ ...inhalt, version, textBlocks });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(datei)) }), HEUTE);
    expect(Object.fromEntries((await sql`select name, text from text_blocks`).map((r) => [r.name, r.text]))).toEqual({
      Erinnerung: erinnerung,
      Mahnung: "Guten Tag {ansprechpartner}, bitte zahlen.",
      Schluss: "Rufen Sie mich gern an.",
      Rechnung: "Ich berechne Ihnen:",
    });
  });

  it("liest eine Datei der Version 2: Artikel ohne Kennzeichen für § 35a EStG bekommen „Material und Sonstiges“ (#712)", async () => {
    await testinstanz();
    await sql`update articles set arbeitskosten = true`;
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.articles).toEqual([expect.objectContaining({ arbeitskosten: true })]);
    const artikel = inhalt.articles.map(({ arbeitskosten: _a, ...rest }: Record<string, unknown>) => rest);
    const alt = withChecksum({ ...inhalt, version: 2, articles: artikel });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select description, arbeitskosten from articles`).toEqual([{ description: "Jahreslizenz", arbeitskosten: false }]);
  });

  it("liest eine Datei der Version 5: Kontakte ohne Adresszusatz bekommen einen leeren (#914)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.contacts).toContainEqual(expect.objectContaining({ adresszusatz: "Abteilung Einkauf" }));
    const kontakte = inhalt.contacts.map(({ adresszusatz: _z, ...rest }: Record<string, unknown>) => rest);
    const alt = withChecksum({ ...inhalt, version: 5, contacts: kontakte });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select adresszusatz from contacts where id = ${KUNDE}`).toEqual([{ adresszusatz: "" }]);
  });

  it.each([20, 21, 22, 23])("liest Version %i mit Regelbesteuerungsdatum und Kontakten ohne manuelles Sondergebiet (#2392)", async (version) => {
    await testinstanz();
    await sql`update company set kleinunternehmer = false, regelbesteuerung_ab = '2025-03-01'`;
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.contacts).toContainEqual(expect.objectContaining({ vatTerritory: "helgoland" }));
    const kontakte = inhalt.contacts.map(({ vatTerritory: _gebiet, ...rest }: Record<string, unknown>) => rest);
    const alt = withChecksum({ ...inhalt, version, contacts: kontakte });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select kommunikation, lieferanschriften, vat_territory from contacts where id = ${KUNDE}`).toEqual([
      { kommunikation: [{ art: "email", zweck: "allgemein", wert: "einkauf@nordwerk.example" }], lieferanschriften: [LAGER], vat_territory: null },
    ]);
    expect(await sql`select regelbesteuerung_ab::text as tag from company`).toEqual([{ tag: "2025-03-01" }]);
  });

  it("liest eine Datei der Version 27: Kontakte ohne Umsatzsteuer-Vorgabe bekommen keine (#2512)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.contacts).toContainEqual(expect.objectContaining({ taxTreatment: "steuerfrei", taxExemption: { number: "21" } }));
    const kontakte = inhalt.contacts.map(({ taxTreatment: _b, taxExemption: _v, ...rest }: Record<string, unknown>) => rest);
    const alt = withChecksum({ ...inhalt, version: 27, contacts: kontakte });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select tax_treatment, tax_exemption from contacts where id = ${KUNDE}`).toEqual([{ tax_treatment: null, tax_exemption: null }]);
  });

  it("liest eine Datei der Version 30: Kontakte ohne externe Referenz bekommen keine (#3500)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.contacts).toContainEqual(expect.objectContaining({ externalSource: "abo", externalId: "K-4711" }));
    const kontakte = inhalt.contacts.map(({ externalSource: _q, externalId: _k, ...rest }: Record<string, unknown>) => rest);
    const alt = withChecksum({ ...inhalt, version: 30, contacts: kontakte });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select name, external_source, external_id from contacts order by name`).toEqual([
      { name: "Altlieferant KG", external_source: null, external_id: null },
      { name: "Nordwerk GmbH", external_source: null, external_id: null },
    ]);
  });

  it("übernimmt eigene Seiten der Version 21 hinter der Navigation und behält das Öffnen bei (#3242)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    const customPages = [
      { name: "Lager", url: "https://lager.example/" },
      { name: "Portal", url: "https://portal.example/", openInNewTab: true },
      { name: "Wiki", url: "https://wiki.example/", openInNewTab: false },
    ];
    const alt = withChecksum({ ...inhalt, version: 21, customPages });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select name, position, open_mode from custom_pages order by name`).toEqual([
      { name: "Lager", position: "after", open_mode: "frame" },
      { name: "Portal", position: "after", open_mode: "new_tab" },
      { name: "Wiki", position: "after", open_mode: "frame" },
    ]);
  });

  it("liest eine Datei der Version 6: E-Mail-Einstellungen ohne Antwortadresse bekommen eine leere (#2045)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.mail.replyTo).toBe("antworten@muster.example");
    const { replyTo: _r, ...mail } = inhalt.mail;
    const alt = withChecksum({ ...inhalt, version: 6, mail });
    await mailEinrichten();
    const result = await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(result.mail).toBe(true);
    expect(await sql`select from_name, reply_to from mail_settings`).toEqual([{ from_name: "Muster Design", reply_to: "" }]);
  });

  describe("benannte E-Mail-Vorlagen (#2501)", () => {
    const wartung = { id: "w1", name: "Wartung", kind: "rechnung", language: "de", subject: "Wartung {nummer}", body: "Nächster Termin im Mai" };
    const webdesign = { id: "w2", name: "Webdesign", kind: "angebot", language: "en", subject: "Website quote {nummer}", body: "" };

    it("übernimmt die benannten Vorlagen aus einer Datei der aktuellen Version", async () => {
      await testinstanz();
      await sql`update mail_settings set named_templates = ${JSON.stringify([wartung, webdesign])}::jsonb`;
      const zip = await exportierenUndNeu();
      expect(einstellungen(zip).mail.namedTemplates).toEqual([wartung, webdesign]);
      await mailEinrichten();

      expect((await instanzwechsel.importSettings(actor, zip, HEUTE)).mail).toBe(true);

      expect(await sql`select named_templates from mail_settings`).toEqual([{ named_templates: [wartung, webdesign] }]);
    });

    it("eine Datei der Version 16 hat keine; die Instanz behält ihre", async () => {
      await testinstanz();
      const zip = await exportierenUndNeu();
      const { sha256: _, ...inhalt } = einstellungen(zip);
      const { namedTemplates: _n, ...mail } = inhalt.mail;
      const alt = withChecksum({ ...inhalt, version: 16, mail });
      await mailEinrichten();
      await sql`update mail_settings set named_templates = ${JSON.stringify([wartung])}::jsonb`;

      await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);

      expect(await sql`select named_templates from mail_settings`).toEqual([{ named_templates: [wartung] }]);
    });
  });

  it("liest eine Datei der Version 7: Firmendaten ohne Mindestbestand bekommen keinen (#1381)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.company.mindestbestand).toBe(500000);
    const { mindestbestand: _m, ...company } = inhalt.company;
    const alt = withChecksum({ ...inhalt, version: 7, company });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select name, mindestbestand from company`).toEqual([{ name: "Muster Design", mindestbestand: null }]);
  });

  it("liest eine Datei der Version 8: Firmendaten ohne abweichende Postanschrift bekommen eine leere (#923)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.company.postanschriftAdresszusatz).toBe("c/o Musterbüro#12");
    const { postanschriftAdresszusatz: _z, postanschriftStrasse: _s, postanschriftPlz: _p, postanschriftOrt: _o, ...company } = inhalt.company;
    const alt = withChecksum({ ...inhalt, version: 8, company });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select name, postanschrift_adresszusatz, postanschrift_strasse, postanschrift_plz, postanschrift_ort from company`).toEqual([
      { name: "Muster Design", postanschrift_adresszusatz: "", postanschrift_strasse: "", postanschrift_plz: "", postanschrift_ort: "" },
    ]);
  });

  it("liest eine Datei der Version 9: Firmendaten ohne eigenen Satz unter der Summe bekommen die Vorgabe (#1211)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.company.zahlungssatz).toBe("Bitte zahle bis {faellig}.");
    const { zahlungssatz: _z, schlusssatzAngebot: _s, ...company } = inhalt.company;
    const alt = withChecksum({ ...inhalt, version: 9, company });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select name, zahlungssatz, schlusssatz_angebot from company`).toEqual([
      { name: "Muster Design", zahlungssatz: "", schlusssatz_angebot: "" },
    ]);
  });

  it("liest eine Datei der Version 10: Firmendaten ohne Schalter für den Lohn in der Liquiditätsvorschau bekommen „automatisch“ (#1381)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.company.liquiditaetLohn).toBe(false);
    const { liquiditaetLohn: _l, ...company } = inhalt.company;
    const alt = withChecksum({ ...inhalt, version: 10, company });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select name, mindestbestand, liquiditaet_lohn from company`).toEqual([
      { name: "Muster Design", mindestbestand: 500_000, liquiditaet_lohn: null },
    ]);
  });

  it("liest eine Datei der Version 25: Firmendaten ohne Schalter für das Zahlungsverhalten bekommen „an“ (#2759)", async () => {
    await testinstanz();
    await sql`update company set liquiditaet_zahlungsverhalten = false`;
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.company.liquiditaetZahlungsverhalten).toBe(false);
    const { liquiditaetZahlungsverhalten: _z, ...company } = inhalt.company;
    const alt = withChecksum({ ...inhalt, version: 25, company });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select liquiditaet_zahlungsverhalten from company`).toEqual([{ liquiditaet_zahlungsverhalten: true }]);
  });

  it("liest eine Datei der Version 11: Artikel ohne englische Texte kommen ohne an (#2150)", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    const articles = inhalt.articles.map(({ descriptionEn: _d, detailEn: _t, ...artikel }: Zeile) => artikel);
    const alt = withChecksum({ ...inhalt, version: 11, articles });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select number, description_en, detail_en from articles`).toEqual([{ number: "L-1", description_en: "", detail_en: "" }]);
  });

  it.each([21, 22])("liest eine Datei der Version %i: Ansprechpartner ohne Anrede bekommen eine leere (#3129)", async (version) => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const { sha256: _, ...inhalt } = einstellungen(zip);
    expect(inhalt.contactPersons).toContainEqual(expect.objectContaining({ anrede: "Sehr geehrte Frau Peters" }));
    const personen = inhalt.contactPersons.map(({ anrede: _a, ...person }: Zeile) => person);
    const alt = withChecksum({ ...inhalt, version, contactPersons: personen });
    await instanzwechsel.importSettings(actor, neuGepackt(unzipSync(zip), { "einstellungen.json": strToU8(JSON.stringify(alt)) }), HEUTE);
    expect(await sql`select name, anrede from contact_persons`).toEqual([{ name: "Jana Peters", anrede: "" }]);
  });

  it("lehnt ein verändertes oder beschädigtes ZIP ab, bevor es etwas schreibt", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const dateien = unzipSync(zip);

    const geaendert = einstellungen(zip);
    geaendert.company.iban = "DE02120300000000202051";
    await expect(
      instanzwechsel.importSettings(actor, neuGepackt(dateien, { "einstellungen.json": strToU8(JSON.stringify(geaendert)) }), HEUTE),
    ).rejects.toThrow(/Prüfsumme stimmt nicht/);
    await expect(instanzwechsel.importSettings(actor, neuGepackt(dateien, { "logo.png": PNG.subarray(0, 20) }), HEUTE)).rejects.toThrow(
      "Logo: logo.png fehlt im ZIP oder passt nicht zur Prüfsumme.",
    );
    await expect(instanzwechsel.importSettings(actor, zip.subarray(0, Math.floor(zip.length / 2)), HEUTE)).rejects.toThrow(/keine ZIP-Datei oder beschädigt/);

    expect(await sql`select 1 from company`).toEqual([]);
  });

  it("entpackt nur bis zur Grenze, ein ZIP mit riesigem Inhalt bricht ab (Zip-Bombe)", async () => {
    const { readSettingsZip } = await import("./lesen.ts");
    const bombe = zipSync({ "einstellungen.json": new Uint8Array(2 * 1024 * 1024) });

    expect(bombe.length).toBeLessThan(20_000);
    expect(() => readSettingsZip(bombe, { maxEntries: 20, maxUnpackedBytes: 1024 * 1024 })).toThrow(/entpackt größer/);
    const viele = zipSync(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${i}.txt`, strToU8("x")])));
    expect(() => readSettingsZip(viele, { maxEntries: 20, maxUnpackedBytes: 1024 * 1024 })).toThrow(/mehr als 20 Einträge/);
  });

  it("akzeptiert PDF-Briefpapier, aber kein PDF als Firmenlogo", async () => {
    await testinstanz();
    const zip = await exportierenUndNeu();
    const dateien = unzipSync(zip);
    const { sha256: _sha256, ...inhalt } = einstellungen(zip);
    const { readSettingsZip } = await import("./lesen.ts");

    const pdfBriefpapier = withChecksum({
      ...inhalt,
      background: { format: "pdf", file: "briefpapier.pdf", sha256: createHash("sha256").update(PDF).digest("hex") },
    });
    expect(() => readSettingsZip(neuGepackt(dateien, { "briefpapier.pdf": PDF, "einstellungen.json": strToU8(JSON.stringify(pdfBriefpapier)) }))).not.toThrow();

    const pdfLogo = withChecksum({ ...inhalt, logo: { ...inhalt.logo, format: "pdf" } });
    expect(() => readSettingsZip(neuGepackt(dateien, { "einstellungen.json": strToU8(JSON.stringify(pdfLogo)) }))).toThrow(/logo\.format/);
  });

  it("übernimmt das ZIP auch, wenn Safari es entpackt und der Finder den Ordner wieder gepackt hat", async () => {
    await testinstanz();
    // Zehn Standardanhänge, so viele, wie es geben kann: Mit den Attributen unter __MACOSX/ hat das ZIP fast doppelt so viele Einträge
    for (let i = 2; i <= 10; i++) {
      const pdf = new TextEncoder().encode(`%PDF-1.7\nAnhang ${i}\n%%EOF\n`);
      await sql`insert into quote_default_attachments(filename, mime_type, sha256, size) values (${`Anhang ${i}.pdf`}, 'application/pdf', ${await storage.storeFile(pdf)}, ${pdf.length})`;
    }
    const zip = await exportierenUndNeu();

    await instanzwechsel.importSettings(actor, vomFinderNeuGepackt(zip, "Haben-Einstellungen-2026-12-20"), HEUTE);

    expect((await sql`select name from company`)[0]!.name).toBe("Muster Design");
    expect((await sql`select logo from company_logo`)[0]!.logo).toEqual(Buffer.from(PNG));
    expect(await sql`select count(*)::int as anzahl from quote_default_attachments`).toEqual([{ anzahl: 10 }]);
  });

  it("übernimmt einen Textbaustein, dessen Kontakt inzwischen kein Kunde mehr ist", async () => {
    await testinstanz();
    // Erlaubt in der alten Instanz: updateTextBlock lässt den Kontakt am Baustein, auch wenn er nur noch Lieferant ist
    await sql`update contacts set is_customer = false, is_supplier = true, is_sammelkontakt = false where id = ${KUNDE}`;

    await instanzwechsel.importSettings(actor, await exportierenUndNeu(), HEUTE);

    expect(await sql`select name, contact_id from text_blocks`).toEqual([{ name: "Rahmenvertrag", contact_id: KUNDE }]);
  });

  it("lässt bei Microsoft Graph ohne eigenes Postfach das Postfach des Versands, wie es war", async () => {
    await testinstanz();
    const text = await exportierenUndNeu();
    await sql`insert into mail_settings(id, transport, graph_tenant_id, graph_client_id, graph_auth, ciphertext, from_address, reminder_to)
      values (1, 'graph', 'firma.onmicrosoft.com', '0b6a1c1e-5d7e-4f0a-9a43-1f2d3c4b5a61', 'secret', ${Buffer.from("x")}, 'versand@echt.example', 'erika@echt.example')`;

    expect((await instanzwechsel.importSettings(actor, text, HEUTE)).mail).toBe(true);

    // Aus diesem Postfach sendet Graph (transport-graph.ts: graphMailbox || fromAddress); es gehört zum Zugang
    const [mail] = await sql`select graph_mailbox, from_address from mail_settings`;
    expect(mail!.graph_mailbox ?? mail!.from_address).toBe("versand@echt.example");
  });

  it("übernimmt den Voranmeldungszeitraum, nach dem die Einrichtung in der alten Instanz gefragt hat", async () => {
    await testinstanz();
    // Antwort „vierteljährlich“ auf die Frage zur Voranmeldung: einrichtungSpeichern schreibt sie in vat_frequencies
    await sql`insert into vat_frequencies(year, from_month, frequency) values (2026, 1, 'vierteljaehrlich')`;
    const text = await exportierenUndNeu();
    await leeren(sql)`truncate vat_frequencies`;

    await instanzwechsel.importSettings(actor, text, HEUTE);

    // Die neue Instanz fragt danach nicht mehr (Firmenname und fragenAt aus der Datei, fragenFehlen in lib/einrichtung.ts)
    const { einrichtungStand } = await import("../auswertungen/index.ts");
    expect((await einrichtungStand(HEUTE)).stand.voranmeldung).toBe("vierteljaehrlich");
  });

  it("lehnt eine fremde Datei und eine aus einer neueren Version ab", async () => {
    await expect(instanzwechsel.importSettings(actor, strToU8(JSON.stringify({ name: "Kontakte" })), HEUTE)).rejects.toThrow(/keine ZIP-Datei/);
    await expect(instanzwechsel.importSettings(actor, zipSync({ "kontakte.csv": strToU8("Name\n") }), HEUTE)).rejects.toThrow(
      "Das ist keine Einstellungsdatei von Haben: Im ZIP fehlt einstellungen.json.",
    );
    const neuer = zipSync({ "einstellungen.json": strToU8(JSON.stringify({ format: "haben-einstellungen", version: SETTINGS_EXPORT_VERSION + 1 })) });
    await expect(instanzwechsel.importSettings(actor, neuer, HEUTE)).rejects.toThrow(/neueren Version von Haben/);
  });
});
