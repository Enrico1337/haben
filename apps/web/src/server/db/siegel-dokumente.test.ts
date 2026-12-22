import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { bestandJeArt, type Kontenrahmen } from "./test-siegel-bestand.ts";

/*
 * Siegel über Dokumente mit Formatversion (#2780, 0480): Jede Art wird beim Festschreiben als Dokument versiegelt, aus dem
 * sich ihre Zeilen samt Kindzeilen wieder aufbauen lassen; eine Änderung an den Tabellen meldet die Prüfung als Abgleich,
 * getrennt vom Siegel; Umbenennen bricht kein Siegel. Je Kontenrahmen ein Bestand, weil Buchungen, Belege und Anlagen ihre
 * Konten tragen.
 */

/** Spalten, die mit dem Festschreiben nicht fest sind und deshalb nicht im Dokument stehen (0044, 0342/0407) */
const NICHT_IM_DOKUMENT: Record<string, string[]> = {
  quotes: ["decision", "decided_at", "invoice_id", "updated_at"],
  assets: ["name", "note", "created_at", "updated_at", "disposal_date", "disposal_withdrawal", "linear_from_year", "special_depreciation"],
};

/** Vom Fahrzeug nimmt das gebuchte Jahr nur die Grundlagen der Privatnutzung auf; Bezeichnung und Notiz bleiben änderbar (#3085) */
const FAHRZEUG_NICHT_IM_DOKUMENT = ["name", "note", "created_at", "updated_at"];

type Befund = { art: string; tabelle: string; zeile: string | null; befund: string };

describe.skipIf(!testDatabaseUrl).each<Kontenrahmen>(["SKR03", "SKR04"])("Siegel über Dokumente, %s (Postgres)", (kontenrahmen) => {
  let sql: postgres.Sql;
  let ids: Record<string, string>;

  beforeAll(async () => {
    sql = await setupTestDb();
    ids = await bestandJeArt(sql, kontenrahmen);
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const befunde = (tx: postgres.Sql | postgres.TransactionSql = sql) => tx<Befund[]>`select art, tabelle, zeile, befund from haben_integrity_problems()`;

  /** In einer Transaktion, die danach zurückgerollt wird */
  async function zurueckgerollt<T>(work: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    let result: T | undefined;
    const rollback = new Error("rollback");
    await sql
      .begin(async (tx) => {
        result = await work(tx);
        throw rollback;
      })
      .catch((error) => {
        if (error !== rollback) throw error;
      });
    return result as T;
  }

  /** Wie ein Betreiber mit vollem Zugriff: an den Triggern vorbei */
  async function vorbei(tx: postgres.TransactionSql, work: () => Promise<unknown>) {
    await tx`set local session_replication_role = replica`;
    await work();
    await tx`set local session_replication_role = origin`;
  }

  async function dokument(art: string): Promise<{ format: number; digest: string; body: string; hash: string }> {
    const [row] = await sql<{ format: number; digest: string; body: string; hash: string }[]>`
      select s.format, s.digest, d.body, encode(sha256(convert_to(d.body, 'UTF8')), 'hex') as hash
        from seals s join seal_documents d on d.seal_id = s.id where s.table_name = ${art} and s.row_id = ${ids[art]!}`;
    return row!;
  }

  it("versiegelt jede Art als Dokument mit ihrem neuesten Format, das Siegel ist der Hash des Dokuments", async () => {
    const arten = await sql<{ table_name: string; format: number }[]>`select table_name, max(format) as format from seal_formats group by 1 order by 1`;
    expect(Object.keys(ids).sort()).toEqual(arten.map((a) => a.table_name));
    // Format 1 seit 0480; invoices Format 3 mit EU-Anzahlungen (0505, #2862), Format 4 mit Kostenstellen (0531, #2521),
    // Format 5 mit Abtretungsangaben (0542, #1966);
    // documents Format 2 mit dem Merker abrechnung (0497, #3080), Format 3 mit abgelegt_am/abgelegt_grund (0519, #3298),
    // Format 4 mit document_splits.vorsteuer_anteil (0541, #484), Format 5 mit paid_at (0554, #3625);
    // asset_depreciations und leased_vehicle_years Format 2 mit haben_wirtschaftsjahr (0491, #2880);
    // vat_returns Format 2 mit Kz 64 (0495, #3144), Format 3 mit Kz 87 (0535, #3407);
    // quotes Format 2 mit revision/replaces_quote_id (0543, #1570)
    expect(arten.filter((a) => a.format !== 1)).toEqual([
      { table_name: "asset_depreciations", format: 2 },
      { table_name: "documents", format: 5 },
      { table_name: "invoices", format: 5 },
      { table_name: "leased_vehicle_years", format: 2 },
      { table_name: "quotes", format: 2 },
      { table_name: "vat_returns", format: 3 },
    ]);
    for (const { table_name: art, format: neuestes } of arten) {
      const { format, digest, hash } = await dokument(art);
      expect({ art, format, digest }).toEqual({ art, format: neuestes, digest: hash });
    }
    expect(await befunde()).toEqual([]);
    // Eine neue Installation hatte keine Siegel umzustellen, also keinen Hinweis dazu in der Kette
    expect(await sql`select actor from audit_log where table_name = 'seal_documents'`).toEqual([]);
  });

  it.each(["journal_entries", "invoices", "documents", "vat_returns", "cash_entries", "allocations", "pauschalen", "asset_depreciations"])(
    "baut %s samt Kindzeilen aus dem Dokument wieder auf",
    async (art) => aufbauen(art),
  );

  it.each(["document_cancellations", "payslips", "payslip_cancellations", "quotes", "assets", "leased_vehicle_years"])(
    "baut %s aus dem Dokument wieder auf",
    async (art) => aufbauen(art),
  );

  /**
   * Die Zeile aus dem Dokument (mit den PDFs aus seal_contents) gleicht der in der Tabelle, Spalte für Spalte, ebenso jede
   * Liste von Kindzeilen ihrer Tabelle; jede Spalte steht im Dokument außer denen, die nach dem Festschreiben änderbar sind.
   */
  async function aufbauen(art: string) {
    const { body } = await dokument(art);
    const doc = JSON.parse(body) as Record<string, unknown>;
    const [zeile] = await sql<{ ist: Record<string, unknown>; aufgebaut: Record<string, unknown> }[]>`
      select to_jsonb(t) as ist,
             to_jsonb(jsonb_populate_record(null::${sql(art)}, ${await mitInhalten(doc)}::jsonb)) as aufgebaut
        from ${sql(art)} t where t.id = ${ids[art]!}`;
    const spalten = Object.keys(zeile!.ist).filter((s) => !(NICHT_IM_DOKUMENT[art] ?? []).includes(s));
    expect(Object.keys(doc)).toEqual(expect.arrayContaining(spalten));
    expect(pick(zeile!.aufgebaut, spalten)).toEqual(pick(zeile!.ist, spalten));
    expect(spalten).toContain("id");
    for (const [kind, liste] of Object.entries(doc).filter(([schluessel, wert]) => Array.isArray(wert) && !spalten.includes(schluessel))) {
      const [kinder] = await sql<{ ist: unknown[]; aufgebaut: unknown[] }[]>`
        select (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from jsonb_populate_recordset(null::${sql(kind)}, ${JSON.stringify(liste)}::jsonb) r) as aufgebaut,
               (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from ${sql(kind)} c where to_jsonb(c) @> ${JSON.stringify(fremdschluessel(kind, ids[art]!))}::jsonb) as ist`;
      expect(sortiert(kinder!.aufgebaut)).toEqual(sortiert(kinder!.ist));
      expect(kinder!.ist.length).toBeGreaterThan(0);
    }
  }

  /** PDF: Im Dokument steht der SHA-256, der Inhalt liegt in seal_contents; für den Aufbau wieder als bytea (Hex) */
  async function mitInhalten(doc: Record<string, unknown>): Promise<string> {
    if (typeof doc.pdf !== "string") return JSON.stringify(doc);
    const [inhalt] = await sql<{ hex: string }[]>`select encode(content, 'hex') as hex from seal_contents where sha256 = ${doc.pdf}`;
    return JSON.stringify({ ...doc, pdf: `\\x${inhalt!.hex}` });
  }

  it("legt das PDF einmal unter seinem Hash ab und nennt im Dokument nur den Hash", async () => {
    for (const art of ["invoices", "quotes", "payslips"]) {
      const doc = JSON.parse((await dokument(art)).body) as { pdf: string };
      const [row] = await sql<{ gleich: boolean }[]>`
        select c.content = t.pdf as gleich from ${sql(art)} t join seal_contents c on c.sha256 = ${doc.pdf} where t.id = ${ids[art]!}`;
      expect({ art, gleich: row?.gleich }).toEqual({ art, gleich: true });
    }
  });

  it("meldet eine Änderung an den Tabellen als Abgleich, ein geändertes Dokument zusätzlich am Siegel", async () => {
    const beleg = ids.documents!;
    const tabellen = await zurueckgerollt(async (tx) => {
      await vorbei(tx, () => tx`update document_splits set net = net + 1 where document_id = ${beleg}`);
      return befunde(tx);
    });
    expect(tabellen).toEqual([{ art: "abgleich", tabelle: "documents", zeile: beleg, befund: "Tabellen weichen vom Dokument ab" }]);
    const dokumentGeaendert = await zurueckgerollt(async (tx) => {
      await vorbei(
        tx,
        () => tx`update seal_documents set body = replace(body, '"supplier_name": "', '"supplier_name": "X')
                  where seal_id = (select id from seals where row_id = ${beleg})`,
      );
      return befunde(tx);
    });
    expect(dokumentGeaendert).toEqual([
      { art: "siegel", tabelle: "documents", zeile: beleg, befund: "Inhalt passt nicht zum Siegel" },
      { art: "abgleich", tabelle: "documents", zeile: beleg, befund: "Tabellen weichen vom Dokument ab" },
    ]);
    const inhalt = await zurueckgerollt(async (tx) => {
      await vorbei(tx, () => tx`delete from seal_contents`);
      return befunde(tx);
    });
    expect(inhalt.filter((b) => b.befund === "Inhalt zum Dokument fehlt").map((b) => b.tabelle)).toEqual(["invoices", "payslips", "quotes"]);
  });

  it("meldet ein Format, das nicht so in der Kette steht", async () => {
    const found = await zurueckgerollt(async (tx) => {
      await vorbei(tx, () => tx`update seal_formats set builder = 'haben_doc_pauschalen_0' where table_name = 'pauschalen' and format = 1`);
      return befunde(tx);
    });
    expect(found).toContainEqual({ art: "siegel", tabelle: "pauschalen", zeile: null, befund: "Format weicht vom Eintrag im Audit-Log ab" });
  });

  it("meldet ein gelöschtes Dokument und eine Dokumentfunktion ohne BEGIN ATOMIC", async () => {
    const kasse = ids.cash_entries!;
    const ohneDokument = await zurueckgerollt(async (tx) => {
      await vorbei(tx, () => tx`delete from seal_documents where seal_id = (select id from seals where table_name = 'cash_entries' and row_id = ${kasse})`);
      return befunde(tx);
    });
    expect(ohneDokument).toEqual([{ art: "siegel", tabelle: "cash_entries", zeile: kasse, befund: "Dokument zum Siegel fehlt" }]);
    // Dasselbe Dokument, aber mit dem Rumpf als Text: Die Funktion folgte keinem Umbenennen mehr
    const alsText = await zurueckgerollt(async (tx) => {
      await tx`create or replace function haben_doc_cash_entries_1(rid uuid) returns jsonb language sql stable
        as $f$ select public.haben_doc_cash_entries_0(rid) -> 'cash_entries' $f$`;
      return befunde(tx);
    });
    expect(alsText).toEqual([
      { art: "siegel", tabelle: "cash_entries", zeile: null, befund: "Dokumentfunktion haben_doc_cash_entries_1 ist nicht mit BEGIN ATOMIC angelegt" },
    ]);
  });

  it("lässt document_splits und eine Spalte der Belege umbenennen, ohne dass die Prüfung etwas meldet", async () => {
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx`alter table document_splits rename to beleg_aufteilungen`;
      await tx`alter table beleg_aufteilungen rename column net to netto`;
      await tx`alter table documents rename column private_share to privatanteil`;
      await tx`select haben_migration_check()`;
      return befunde(tx);
    });
    expect(found).toEqual([]);
  });

  it("lässt den Typ einer Spalte ändern, wenn die Migration die Dokumentfunktion für die alten Zeilen gleich neu anlegt", async () => {
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      // Beide Formate lesen die Spalte; Postgres lehnt den Typwechsel ab, solange es sie gibt
      const alt = await tx<{ def: string }[]>`select pg_get_functiondef(p.oid) as def from pg_proc p
        where p.proname in ('haben_doc_cash_entries_0', 'haben_doc_cash_entries_1') order by p.proname`;
      await tx`drop function haben_doc_cash_entries_0(uuid), haben_doc_cash_entries_1(uuid)`;
      await tx`alter table cash_entries alter column text type varchar(500)`;
      // Dieselben Funktionen, die Spalte wieder als text: Für die alten Zeilen entsteht dasselbe Dokument
      for (const { def } of alt) await tx.unsafe(def.replace("'text', t.text", "'text', (t.text)::text"));
      expect(await tx`select count(*)::int as n from pg_proc where proname like 'haben_doc_cash_entries_%' and prosqlbody is not null`).toEqual([{ n: 2 }]);
      await tx`select haben_migration_check()`;
      return befunde(tx);
    });
    expect(found).toEqual([]);
  });

  it("versiegelt nach einer neuen Spalte mit einem neuen Format, ältere Siegel behalten ihres", async () => {
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx`alter table pauschalen add column vermerk text`;
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_pauschalen_2', '{"tabelle": "pauschalen"}') as q`;
      await tx.unsafe(neu!.q);
      await tx`select haben_seal_format('pauschalen', 'haben_doc_pauschalen_2')`;
      await tx`select haben_migration_check()`;
      const [p] = await tx`insert into pauschalen (art, date, description, details, amount, journal_entry_id, vermerk)
        select art, date, description, details, amount, journal_entry_id, 'neu' from pauschalen where id = ${ids.pauschalen!} returning id`;
      const formate = await tx`select row_id = ${p!.id} as neu, format from seals where table_name = 'pauschalen' order by id`;
      expect(formate).toEqual([
        { neu: false, format: 1 },
        { neu: true, format: 2 },
      ]);
      const [doc] = await tx`select d.body::jsonb ->> 'vermerk' as vermerk from seals s join seal_documents d on d.seal_id = s.id where s.row_id = ${p!.id}`;
      expect(doc).toEqual({ vermerk: "neu" });
      await tx`set constraints all immediate`;
      return befunde(tx);
    });
    expect(found).toEqual([]);
  });

  // Ein älteres Format liest eine spätere Spalte nicht; dass sie an seinen Zeilen leer bleibt oder beim Standardwert, prüft
  // die Prüfung trotzdem, sonst ließe sie sich an festgeschriebenen Zeilen unbemerkt füllen
  it.each([
    ["ohne Standardwert", "text", "'x'"],
    ["mit Standardwert", "boolean not null default false", "true"],
  ])("meldet eine spätere Spalte %s, die an einer Zeile eines älteren Formats geändert wurde", async (_, typ, wert) => {
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx.unsafe(`alter table pauschalen add column vermerk ${typ}`);
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_pauschalen_2', '{"tabelle": "pauschalen"}') as q`;
      await tx.unsafe(neu!.q);
      await tx`select haben_seal_format('pauschalen', 'haben_doc_pauschalen_2')`;
      await tx`select haben_migration_check()`;
      await vorbei(tx, () => tx.unsafe(`update pauschalen set vermerk = ${wert} where id = '${ids.pauschalen!}'`));
      await tx`set constraints all immediate`;
      return befunde(tx);
    });
    expect(found).toEqual([
      { art: "siegel", tabelle: "pauschalen", zeile: ids.pauschalen, befund: "Spalte pauschalen.vermerk geändert, die das Siegel nicht abdeckt" },
    ]);
  });

  // Den zulässigen Wert hält das Format fest, das die Spalte zuerst liest; ein später geänderter Standardwert lässt einen
  // Befund nicht verschwinden (Review #3096, Frage 2)
  it("behält den Befund an einer späteren Spalte, wenn eine Migration danach ihren Standardwert ändert", async () => {
    const befund = { art: "siegel", tabelle: "pauschalen", zeile: ids.pauschalen, befund: "Spalte pauschalen.vermerk geändert, die das Siegel nicht abdeckt" };
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx`alter table pauschalen add column vermerk text`;
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_pauschalen_2', '{"tabelle": "pauschalen"}') as q`;
      await tx.unsafe(neu!.q);
      await tx`select haben_seal_format('pauschalen', 'haben_doc_pauschalen_2')`;
      await tx`select haben_migration_check()`;
      await vorbei(tx, () => tx`update pauschalen set vermerk = 'abgerechnet' where id = ${ids.pauschalen!}`);
      await tx`set constraints all immediate`;
      expect(await befunde(tx)).toEqual([befund]);
      await tx`select haben_migration_begin()`;
      await tx`alter table pauschalen alter column vermerk set default 'abgerechnet'`;
      await tx`select haben_migration_check()`;
      return befunde(tx);
    });
    expect(found).toEqual([befund]);
  });

  // Kindzeilen ordnet die Prüfung zu wie die Dokumentfunktion (teile[].fk), nicht nach dem ersten Fremdschlüssel: Nach
  // einem Restore stünde deduction_of vor invoice_id (Review #3096, Frage 3). Das Neuanlegen von invoice_id stellt das nach.
  it("ordnet eine spätere Spalte einer Kindtabelle über ihre Rechnung zu, auch wenn der Fremdschlüssel neu angelegt ist", async () => {
    const befund = { art: "siegel", tabelle: "invoices", zeile: ids.invoices, befund: "Spalte invoice_lines.vermerk geändert, die das Siegel nicht abdeckt" };
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx`alter table invoice_lines add column vermerk text`;
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_invoices_6', ${JSON.stringify({
        tabelle: "invoices",
        teile: [
          { tabelle: "invoice_lines", fk: "invoice_id", reihenfolge: ["id"] },
          { tabelle: "invoice_taxes", fk: "invoice_id", reihenfolge: ["rate"] },
          { tabelle: "invoice_attachments", fk: "invoice_id", reihenfolge: ["id"] },
        ],
      })}::jsonb) as q`;
      await tx.unsafe(neu!.q);
      await tx`select haben_seal_format('invoices', 'haben_doc_invoices_6', haben_seal_paths('invoices', '{}'))`;
      await tx`select haben_migration_check()`;
      await vorbei(tx, () => tx`update invoice_lines set vermerk = 'nachgetragen' where invoice_id = ${ids.invoices!}`);
      await tx`set constraints all immediate`;
      expect(await befunde(tx)).toEqual([befund]);
      const [fk] = await tx<{ name: string; def: string }[]>`
        select c.conname as name, pg_get_constraintdef(c.oid) as def from pg_constraint c
         where c.conrelid = 'invoice_lines'::regclass and c.contype = 'f'
           and c.conkey = array[(select attnum from pg_attribute where attrelid = 'invoice_lines'::regclass and attname = 'invoice_id')]`;
      await tx.unsafe(`alter table invoice_lines drop constraint "${fk!.name}"`);
      await tx.unsafe(`alter table invoice_lines add constraint "${fk!.name}" ${fk!.def}`);
      return befunde(tx);
    });
    expect(found).toEqual([befund]);
  });

  it("lehnt ein Format ab, dessen Dokument eine neue Spalte nicht unter ihrem Namen führt", async () => {
    const fehler = await zurueckgerollt(async (tx) => {
      await tx`alter table pauschalen add column vermerk text`;
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_pauschalen_2', '{"tabelle": "pauschalen"}') as q`;
      // Dieselbe Funktion, nur führt sie vermerk unter einem anderen Schlüssel
      expect(neu!.q).toContain("'vermerk', t.vermerk");
      await tx.unsafe(neu!.q.replace("'vermerk', t.vermerk", "'notiz', t.vermerk"));
      return tx`select haben_seal_format('pauschalen', 'haben_doc_pauschalen_2')`.then(
        () => null,
        (error: Error) => error.message,
      );
    });
    expect(fehler).toMatch(/vermerk/);
  });

  it("meldet eine Zeile in einer späteren Kindtabelle zu einem Siegel eines älteren Formats", async () => {
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx`create table pauschalen_notizen (id uuid primary key default gen_random_uuid(), pauschale_id uuid not null references pauschalen (id), text text not null)`;
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_pauschalen_2',
        '{"tabelle": "pauschalen", "teile": [{"tabelle": "pauschalen_notizen", "fk": "pauschale_id", "reihenfolge": ["id"]}]}') as q`;
      await tx.unsafe(neu!.q);
      await tx`select haben_seal_format('pauschalen', 'haben_doc_pauschalen_2')`;
      await tx`select haben_migration_check()`;
      await tx`insert into pauschalen_notizen (pauschale_id, text) values (${ids.pauschalen!}, 'nachgetragen')`;
      await tx`set constraints all immediate`;
      return befunde(tx);
    });
    expect(found).toEqual([
      { art: "siegel", tabelle: "pauschalen", zeile: ids.pauschalen, befund: "Zeile in pauschalen_notizen eingefügt, die das Siegel nicht abdeckt" },
    ]);
  });

  // Die Sperre hält die ganze Zeile fest, also gehört jede Spalte ins Dokument; eine neue Spalte braucht ein neues Format
  // in derselben Migration. Welche Spalten eine Dokumentfunktion liest, weiß der Katalog, weil sie mit BEGIN ATOMIC
  // angelegt ist.
  it("liest im neuesten Format jede Spalte der versiegelten Tabellen und ihrer Kindtabellen", async () => {
    const fehlend = await sql<{ art: string; spalte: string }[]>`
      select f.table_name as art, format('%s.%s', c.relname, a.attname) as spalte
        from seal_formats f
        join pg_depend t on t.classid = 'pg_proc'::regclass and t.objid = to_regprocedure(format('public.%I(uuid)', f.builder))
         and t.refclassid = 'pg_class'::regclass
        join pg_class c on c.oid = t.refobjid
        join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       where f.format = (select max(g.format) from seal_formats g where g.table_name = f.table_name)
         and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = t.objid
                           and d.refclassid = 'pg_class'::regclass and d.refobjid = c.oid and d.refobjsubid = a.attnum)
       group by 1, 2 order by 1, 2`;
    const erwartet = [
      ...NICHT_IM_DOKUMENT.quotes!.map((s) => ({ art: "quotes", spalte: `quotes.${s}` })),
      // Die AfA nimmt von ihrer Anlage nur die Werte bis zu ihrem Jahr auf
      ...["account", "acquisition_date", "cost", "created_at", "degressive_rate", "document_id", "kind", "kost1_id", "kost2_id"]
        .concat(["memo_value", "method", "name", "note", "opening_book_value", "opening_date", "opening_entry_id", "private_use"])
        .concat(["updated_at", "useful_life_months"])
        .map((s) => ({ art: "asset_depreciations", spalte: `assets.${s}` })),
      ...NICHT_IM_DOKUMENT.assets!.map((s) => ({ art: "assets", spalte: `assets.${s}` })),
      ...FAHRZEUG_NICHT_IM_DOKUMENT.map((s) => ({ art: "leased_vehicle_years", spalte: `leased_vehicles.${s}` })),
    ];
    expect([...fehlend].sort((a, b) => `${a.art} ${a.spalte}`.localeCompare(`${b.art} ${b.spalte}`))).toEqual(
      erwartet.sort((a, b) => `${a.art} ${a.spalte}`.localeCompare(`${b.art} ${b.spalte}`)),
    );
  });

  // Die Klammer vergleicht in beide Richtungen: Ein Befund, der durch die Migration verschwindet, etwa weil sie eine
  // Funktion der Prüfung falsch neu anlegt, bricht sie ebenso ab; gewollt sagt die Migration es ausdrücklich (Review #3096)
  it("bricht eine Migration ab, die einen Befund verschwinden lässt, außer sie sagt es ausdrücklich", async () => {
    const beleg = ids.documents!;
    const prueferAustauschen = (tx: postgres.TransactionSql) =>
      tx`create or replace function haben_seal_matches(body text, doc jsonb, nr integer, cols jsonb) returns boolean
        language sql stable set search_path = public, pg_temp as 'select true'`;
    await expect(
      zurueckgerollt(async (tx) => {
        await vorbei(tx, () => tx`update documents set supplier_name = 'Andere' where id = ${beleg}`);
        await tx`select haben_migration_begin()`;
        await prueferAustauschen(tx);
        await tx`select haben_migration_check()`;
      }),
    ).rejects.toThrow(/Die Migration lässt 1 Befunde verschwinden, zuerst: abgleich documents/);
    const found = await zurueckgerollt(async (tx) => {
      await vorbei(tx, () => tx`update documents set supplier_name = 'Andere' where id = ${beleg}`);
      await tx`select haben_migration_begin()`;
      await prueferAustauschen(tx);
      await tx`select haben_migration_check(befunde_beseitigen => true)`;
      return befunde(tx);
    });
    expect(found).toEqual([]);
  });

  // Was das vorige Format las, liest auch das neue, sonst fiele etwa eine Kindtabelle unbemerkt aus dem Siegel; eine gewollte
  // Ausnahme nennt die Migration (Review #3096)
  it("lehnt ein Format ab, das eine Kindtabelle oder Spalte des vorigen nicht mehr liest, außer die Migration nennt sie", async () => {
    const fehler = await zurueckgerollt(async (tx) => {
      await tx`alter table journal_entries add column vermerk text`;
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_journal_entries_2', '{"tabelle": "journal_entries"}') as q`;
      await tx.unsafe(neu!.q);
      return tx`select haben_seal_format('journal_entries', 'haben_doc_journal_entries_2')`.then(
        () => null,
        (error: Error) => error.message,
      );
    });
    expect(fehler).toMatch(/liest nicht mehr, was Format 1 las: journal_lines\.id, .*journal_lines\.debit/);
    const nr = await zurueckgerollt(async (tx) => {
      await tx`alter table pauschalen add column vermerk text`;
      const [neu] = await tx<
        { q: string }[]
      >`select haben_seal_builder_sql('haben_doc_pauschalen_2', '{"tabelle": "pauschalen", "ohne": ["description"]}') as q`;
      await tx.unsafe(neu!.q);
      const [r] = await tx<
        { nr: number }[]
      >`select haben_seal_format('pauschalen', 'haben_doc_pauschalen_2', '{}', weglassen => '{pauschalen.description}') as nr`;
      return r!.nr;
    });
    expect(nr).toBe(2);
  });

  // Ein Standardwert ändert keinen Siegelinhalt: Format 1 hat den Wert im Dokument, Format 0 und spätere Felder halten ihren
  // Wert fest. Es braucht nur die Klammer und den neuen Sollbestand.
  it("lässt den Standardwert einer versiegelten Spalte ändern und entfernen, ohne dass die Prüfung etwas meldet", async () => {
    const found = await zurueckgerollt(async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx`alter table document_splits alter column description set default 'Neu'`;
      await tx`alter table documents alter column note drop default`;
      await tx`select haben_migration_check()`;
      return befunde(tx);
    });
    expect(found).toEqual([]);
  });

  it("bricht eine Migration ab, die einen neuen Befund erzeugt, und lässt einen alten stehen", async () => {
    const beleg = ids.documents!;
    await expect(
      zurueckgerollt(async (tx) => {
        await tx`select haben_migration_begin()`;
        await vorbei(tx, () => tx`update documents set supplier_name = 'Andere' where id = ${beleg}`);
        await tx`select haben_migration_check()`;
      }),
    ).rejects.toThrow(/Die Migration erzeugt 1 neue Befunde, zuerst: abgleich documents/);
    const found = await zurueckgerollt(async (tx) => {
      await vorbei(tx, () => tx`update documents set supplier_name = 'Andere' where id = ${beleg}`);
      await tx`select haben_migration_begin()`;
      await tx`alter table documents rename column note to notiz`;
      await tx`select haben_migration_check()`;
      return befunde(tx);
    });
    expect(found).toEqual([{ art: "abgleich", tabelle: "documents", zeile: beleg, befund: "Tabellen weichen vom Dokument ab" }]);
  });
});

function pick(row: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, row[k]]));
}

function sortiert(rows: unknown[]): string[] {
  return rows.map((r) => JSON.stringify(r)).sort();
}

/** Spalte, über die eine Kindtabelle zu ihrem Datensatz gehört */
function fremdschluessel(kind: string, id: string): Record<string, string> {
  const spalte: Record<string, string> = {
    journal_lines: "entry_id",
    invoice_lines: "invoice_id",
    invoice_taxes: "invoice_id",
    invoice_attachments: "invoice_id",
    document_amounts: "document_id",
    document_splits: "document_id",
    vat_return_filings: "vat_return_id",
    quote_lines: "quote_id",
    quote_attachments: "quote_id",
  };
  return { [spalte[kind]!]: id };
}
