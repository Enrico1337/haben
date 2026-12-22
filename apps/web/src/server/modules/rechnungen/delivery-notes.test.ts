import type postgres from "postgres";
import type { DeliveryNoteDocument } from "@haben/dokumente";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { loadFile } from "../../storage.ts";

const seen = vi.hoisted(() => ({ notes: [] as DeliveryNoteDocument[] }));
vi.mock("@haben/dokumente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@haben/dokumente")>();
  return {
    ...original,
    buildDeliveryNotePdf: (doc: DeliveryNoteDocument) => {
      seen.notes.push(doc);
      return original.buildDeliveryNotePdf(doc);
    },
  };
});

/** Lieferschein als eigener Beleg zur festgeschriebenen Auftragsbestätigung (#2479, Entscheidungen in #1572) */
describe.skipIf(!testDatabaseUrl)("Lieferscheine (Postgres)", () => {
  let notes: typeof import("./delivery-notes.ts") & typeof import("./delivery-notes-read.ts") & typeof import("./delivery-note-error.ts");
  let changes: typeof import("./delivery-note-changes.ts");
  let quotes: typeof import("./quotes.ts");
  let quoteDrafts: typeof import("./quote-drafts.ts");
  let quotesRead: typeof import("./quotes-read.ts");
  let quoteDecision: typeof import("./quote-decision.ts");
  let confirmations: typeof import("./order-confirmations.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;
  const lager = { name: "Nordwerk Lager Süd", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
  const lines = [
    { description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk." as const, unitPrice: 25_000, taxRate: 1900 as const },
    { description: "Montagesatz", quantity: 4_000, unit: "Stk." as const, unitPrice: 3_500, taxRate: 1900 as const },
  ];

  beforeAll(async () => {
    sql = await setupTestDb();
    notes = {
      ...(await import("./delivery-notes.ts")),
      ...(await import("./delivery-notes-read.ts")),
      ...(await import("./delivery-note-error.ts")),
    };
    changes = await import("./delivery-note-changes.ts");
    quotes = await import("./quotes.ts");
    quoteDrafts = await import("./quote-drafts.ts");
    quotesRead = await import("./quotes-read.ts");
    quoteDecision = await import("./quote-decision.ts");
    confirmations = await import("./order-confirmations.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, order_confirmations, quote_choices, quote_lines, quotes,
      quote_number_counters, contact_versions, contacts, company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    contactId = (
      await contacts.createContact(actor, {
        kundennummer: "",
        name: "Nordwerk Software GmbH",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;
    seen.notes.length = 0;
  });

  /** Direkte Bestätigung ohne Angebot */
  async function bestaetigung() {
    const { confirmation } = await confirmations.createOrderConfirmation(
      actor,
      confirmations.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", lines }),
      "2026-10-02",
      {
        id: crypto.randomUUID(),
      },
    );
    return confirmation;
  }

  /** Bestätigung aus einem angenommenen Angebot mit abweichender Lieferanschrift und nicht gewählter optionaler Position */
  async function ausAngebot() {
    const draft = await quoteDrafts.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      deliveryAddress: lager,
      lines: [...lines, { description: "Wartungsvertrag", quantity: 1_000, unit: "Psch.", unitPrice: 50_000, taxRate: 1900, kind: "optional" }],
    } as never);
    const quote = await quotes.finalizeQuote(actor, draft.id);
    await quoteDecision.setQuoteDecision(actor, quote.id, "angenommen");
    // Die Bestätigung liegt frühestens am Tag der Annahme (#2499)
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    const { confirmation } = await confirmations.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-02", { id: crypto.randomUUID() });
    return { quote, confirmation };
  }

  const mengen = async (id: string) => (await notes.getDeliveryNote(id))!.lines.map((l) => [l.position, l.description, l.ordered, l.delivered, l.quantity]);

  it("Entwurf mit den Positionen der Bestätigung und der Restmenge", async () => {
    await expect(notes.createDeliveryNoteDraft(actor, crypto.randomUUID(), "2026-10-05")).rejects.toThrow(/nicht gefunden/);
    const { confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    expect(await notes.getDeliveryNote(id)).toMatchObject({
      status: "draft",
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      confirmation: { id: confirmation.id, number: "AB-2026-001" },
    });
    // Die nicht gewählte optionale Position steht nicht in der Bestätigung
    expect(await mengen(id)).toEqual([
      [1, "Steuergerät SG-200", 10_000, 0, 10_000],
      [2, "Montagesatz", 4_000, 0, 4_000],
    ]);
  });

  it("Speichern vor dem Festschreiben überschreibt nicht, was ein zweiter Tab gespeichert hat", async () => {
    const { confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    const entwurf = (quantity: number) => ({ issueDate: "2026-10-06", deliveryDate: "2026-10-06", note: "", lines: [{ position: 1, quantity }] });
    const tabA = await notes.updateDeliveryNoteDraft(actor, id, entwurf(1_000));
    const tabB = await notes.updateDeliveryNoteDraft(actor, id, entwurf(5_000));
    await expect(notes.updateDeliveryNoteDraft(actor, id, entwurf(1_000), tabA.version)).rejects.toThrow(/zwischenzeitlich geändert/);
    await expect(notes.finalizeDeliveryNote(actor, id, tabA.version)).rejects.toThrow(/zwischenzeitlich geändert/);
    const { version } = await notes.updateDeliveryNoteDraft(actor, id, entwurf(4_000), tabB.version);
    await notes.finalizeDeliveryNote(actor, id, version);
    const [row] = await sql`select document from delivery_notes where id = ${id}`;
    expect(row!.document.lines).toMatchObject([{ position: 1, quantity: 4_000 }]);
  });

  it("Festschreiben: eigene Nummer je Jahr, PDF gespeichert, unveränderlich; nur festgeschriebene zählen als geliefert", async () => {
    const { confirmation } = await ausAngebot();
    const first = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, first.id, {
      issueDate: "2026-10-06",
      deliveryDate: "2026-10-06",
      note: "Teillieferung",
      lines: [
        { position: 1, quantity: 6_000 },
        { position: 2, quantity: 0 },
      ],
    });
    // Ein Entwurf liefert noch nichts
    const zweiter = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    expect((await mengen(zweiter.id)).map((l) => l[3])).toEqual([0, 0]);
    await notes.deleteDeliveryNoteDraft(actor, zweiter.id);

    expect(await notes.finalizeDeliveryNote(actor, first.id)).toEqual({ id: first.id, number: "LS-2026-001" });
    expect(await sql`select 1 from delivery_note_drafts`).toHaveLength(0);
    const [row] = await sql`select number, order_confirmation_id, contact_id, document, pdf, pdf_sha256 from delivery_notes`;
    expect(row).toMatchObject({ number: "LS-2026-001", order_confirmation_id: confirmation.id, contact_id: contactId });
    // Das PDF liegt im Dokumentenspeicher, nicht in der Zeile (#2835)
    expect(row!.pdf).toBeNull();
    expect((await loadFile(row!.pdf_sha256)).subarray(0, 5).toString()).toBe("%PDF-");
    // Position ohne Menge steht nicht darauf; die übrigen behalten die Nummer der Bestätigung
    expect(row!.document.lines).toEqual([expect.objectContaining({ position: 1, description: "Steuergerät SG-200", quantity: 6_000 })]);
    await expect(sql`update delivery_notes set number = 'LS-2026-099'`).rejects.toThrow();
    await expect(sql`delete from delivery_notes`).rejects.toThrow();
    await expect(notes.updateDeliveryNoteDraft(actor, first.id, { issueDate: "2026-10-06", deliveryDate: "2026-10-06", note: "", lines: [] })).rejects.toThrow(
      /nicht gefunden|festgeschrieben/,
    );
    expect(await notes.getDeliveryNote(crypto.randomUUID())).toBeNull();
    expect((await notes.deliveryNoteFile(first.id)).filename).toBe("Lieferschein-LS-2026-001.pdf");

    // Bezug zur Bestätigung, eigene Nummer und die Lieferanschrift aus dem Angebot im PDF
    expect(seen.notes.at(-1)).toMatchObject({
      number: "LS-2026-001",
      reference: { kind: "auftragsbestaetigung", number: "AB-2026-001", issueDate: "2026-10-02" },
      deliveryAddress: { name: "Nordwerk Lager Süd", ort: "München" },
      note: "Teillieferung",
    });

    // Der nächste Entwurf schlägt den Rest vor; neues Jahr, neuer Zähler
    const next = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-12-30");
    expect(await mengen(next.id)).toEqual([
      [1, "Steuergerät SG-200", 10_000, 6_000, 4_000],
      [2, "Montagesatz", 4_000, 0, 4_000],
    ]);
    await notes.updateDeliveryNoteDraft(actor, next.id, {
      issueDate: "2027-01-04",
      deliveryDate: "2027-01-04",
      note: "",
      lines: [{ position: 1, quantity: 4_000 }],
    });
    expect((await notes.finalizeDeliveryNote(actor, next.id)).number).toBe("LS-2027-001");
    expect((await notes.listDeliveryNotes({ confirmationId: confirmation.id })).map((n) => [n.number, n.status])).toEqual([
      ["LS-2027-001", "final"],
      ["LS-2026-001", "final"],
    ]);
    expect(await notes.listDeliveryNotes({ quoteId: confirmation.quoteId! })).toHaveLength(2);
  });

  it("Die Antwort zum Angebot bleibt, sobald ein Lieferschein festgeschrieben ist", async () => {
    const { quote, confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    // Ein Entwurf hält die Antwort nicht fest
    await quoteDecision.setQuoteDecision(actor, quote.id, "angenommen");
    await notes.finalizeDeliveryNote(actor, id);
    for (const decision of [null, "abgelehnt"] as const) {
      await expect(quoteDecision.setQuoteDecision(actor, quote.id, decision)).rejects.toThrow(/Lieferschein LS-2026-001/);
    }
    expect((await quotesRead.getQuote(quote.id))!.quote.decision).toBe("angenommen");
  });

  it("schreibt keinen Lieferschein fest, wenn die Annahme des Angebots zurückgenommen ist", async () => {
    const { quote, confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    // Mit nur einem Entwurf lässt sich die Antwort noch zurücknehmen
    await quoteDecision.setQuoteDecision(actor, quote.id, null);
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/angenommen/);
    expect(await sql`select 1 from delivery_notes`).toHaveLength(0);
  });

  it("zwei gleichzeitig festgeschriebene Lieferscheine bekommen fortlaufende Nummern", async () => {
    const confirmation = await bestaetigung();
    const a = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    const b = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    const numbers = await Promise.all([notes.finalizeDeliveryNote(actor, a.id), notes.finalizeDeliveryNote(actor, b.id)]);
    expect(numbers.map((n) => n.number).sort()).toEqual(["LS-2026-001", "LS-2026-002"]);
  });

  it("geliefert zählt je Auftragsbestätigung, nicht über alle", async () => {
    const erste = await bestaetigung();
    const zweite = await bestaetigung();
    const { id } = await notes.createDeliveryNoteDraft(actor, erste.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 3_000 }],
    });
    await notes.finalizeDeliveryNote(actor, id);
    const andere = await notes.createDeliveryNoteDraft(actor, zweite.id, "2026-10-06");
    expect((await mengen(andere.id)).map((l) => [l[3], l[4]])).toEqual([
      [0, 10_000],
      [0, 4_000],
    ]);
  });

  it("Lieferdatum ist bei einer Bestätigung nur mit „Leistung ab“ der Leistungstag, nicht der Tag des Anlegens", async () => {
    const { confirmation } = await confirmations.createOrderConfirmation(
      actor,
      confirmations.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", serviceFrom: "2026-10-03", lines }),
      "2026-10-02",
      { id: crypto.randomUUID() },
    );
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-20");
    expect((await notes.getDeliveryNote(id))!.deliveryDate).toBe("2026-10-03");
  });

  it("Nummer im Format aus den Einstellungen", async () => {
    const confirmation = await bestaetigung();
    await sql`update company set delivery_note_number_format = 'L{JJ}{MM}-{NNNN}' where id = 1`;
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    expect((await notes.finalizeDeliveryNote(actor, id)).number).toBe("L2610-0001");
  });

  it("Übermenge ist ein Hinweis mit Restmenge, keine Sperre", async () => {
    const confirmation = await bestaetigung();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 11_000 }],
    });
    expect((await notes.getDeliveryNote(id))!.overDeliveries).toEqual([{ position: 1, remainder: 10_000, quantity: 11_000 }]);
    expect((await notes.finalizeDeliveryNote(actor, id)).number).toBe("LS-2026-001");
  });

  it("lehnt fremde Positionen und einen Lieferschein ohne Menge ab", async () => {
    const confirmation = await bestaetigung();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await expect(
      notes.updateDeliveryNoteDraft(actor, id, { issueDate: "2026-10-05", deliveryDate: "2026-10-05", note: "", lines: [{ position: 3, quantity: 1_000 }] }),
    ).rejects.toThrow(/gehört nicht zur Auftragsbestätigung/);
    await notes.updateDeliveryNoteDraft(actor, id, { issueDate: "2026-10-05", deliveryDate: "2026-10-05", note: "", lines: [] });
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/Mindestens eine Position/);
  });

  // REST-API (#2433): Angaben beim Anlegen, Text je Position, Lieferanschrift am Entwurf, externe Referenz
  it("legt mit Angaben an: nur genannte Positionen, angehängter Text, eigene Lieferanschrift, einmal je externer Referenz", async () => {
    const { confirmation } = await ausAngebot();
    const reference = { externalSource: "versand", externalId: "PAKET-1" };
    const input = {
      deliveryDate: "2026-10-07",
      deliveryAddress: { name: "Baustelle Nord", strasse: "Feldweg 1", plz: "24103", ort: "Kiel", land: "DE" },
      lines: [{ position: 2, quantity: 1_000, detail: "S/N 4711" }],
    };
    const [a, b] = await Promise.all([
      notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05", input, reference),
      notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05", input, reference),
    ]);
    expect(a.id).toBe(b.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    const draft = (await notes.getDeliveryNote(a.id))!;
    expect(draft).toMatchObject({ deliveryDate: "2026-10-07", deliveryAddress: { ort: "Kiel" }, externalSource: "versand", externalId: "PAKET-1" });
    expect(draft.lines.map((l) => [l.position, l.quantity, l.addedDetail])).toEqual([
      [1, 0, ""],
      [2, 1_000, "S/N 4711"],
    ]);
    await notes.finalizeDeliveryNote(actor, a.id);
    expect(seen.notes.at(-1)).toMatchObject({ deliveryAddress: { name: "Baustelle Nord" }, lines: [{ description: "Montagesatz", detail: "S/N 4711" }] });
    // Auch festgeschrieben bleibt die Referenz: ein weiterer Aufruf legt nichts an
    expect(await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05", input, reference)).toEqual({ id: a.id, created: false });
    // Ohne Angabe die Lieferanschrift der Bestätigung, null = die des Kunden
    const ohne = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    expect((await notes.getDeliveryNote(ohne.id))!.deliveryAddress).toMatchObject({ name: "Nordwerk Lager Süd" });
    const kunde = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05", { deliveryAddress: null });
    expect((await notes.getDeliveryNote(kunde.id))!.deliveryAddress).toBeNull();
  });

  it("nennt bei unbekannter, doppelter Position und zu langem Text das Feld", async () => {
    const confirmation = await bestaetigung();
    const felder = async (lines: { position: number; quantity: number; detail?: string }[]) => {
      try {
        await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05", { lines });
      } catch (error) {
        return (error as { felder: string[] }).felder;
      }
      return null;
    };
    expect(await felder([{ position: 9, quantity: 1_000 }])).toEqual(["lines.0.position"]);
    expect(
      await felder([
        { position: 1, quantity: 1_000 },
        { position: 1, quantity: 1_000 },
      ]),
    ).toEqual(["lines.1.position"]);
    expect(await felder([{ position: 1, quantity: 1_000, detail: "x".repeat(2001) }])).toEqual(["lines.0.detail"]);
  });

  it("Ändern oder Löschen eines festgeschriebenen meldet DeliveryNoteLockedError (REST-API: 409)", async () => {
    const confirmation = await bestaetigung();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.finalizeDeliveryNote(actor, id);
    const input = { issueDate: "2026-10-05", deliveryDate: "2026-10-05", note: "", lines: [] };
    await expect(notes.updateDeliveryNoteDraft(actor, id, input)).rejects.toBeInstanceOf(notes.DeliveryNoteLockedError);
    await expect(notes.deleteDeliveryNoteDraft(actor, id)).rejects.toBeInstanceOf(notes.DeliveryNoteLockedError);
    await expect(notes.deleteDeliveryNoteDraft(actor, crypto.randomUUID())).rejects.not.toBeInstanceOf(notes.DeliveryNoteLockedError);
  });

  it("übernimmt Lieferanschrift, Hinweis und Positionstext in die Korrektur", async () => {
    const confirmation = await bestaetigung();
    const address = { name: "Baustelle Nord", strasse: "Feldweg 1", plz: "24103", ort: "Kiel", land: "DE" };
    const original = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05", {
      deliveryDate: "2026-10-07",
      deliveryAddress: address,
      note: "Bitte am Tor abgeben",
      lines: [{ position: 2, quantity: 1_000, detail: "S/N 4711" }],
    });
    await notes.finalizeDeliveryNote(actor, original.id);
    const correction = await changes.correctDeliveryNote(actor, original.id, "2026-10-08");
    const draft = (await notes.getDeliveryNote(correction.id))!;
    expect(draft).toMatchObject({ deliveryDate: "2026-10-07", deliveryAddress: address, note: "Bitte am Tor abgeben" });
    expect(draft.lines.map((line) => [line.position, line.quantity, line.addedDetail])).toEqual([
      [1, 0, ""],
      [2, 1_000, "S/N 4711"],
    ]);
  });

  it("Storno: der Lieferschein bleibt, seine Mengen zählen wieder als offen", async () => {
    const { confirmation } = await ausAngebot();
    const first = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, first.id, {
      issueDate: "2026-10-06",
      deliveryDate: "2026-10-06",
      note: "",
      lines: [
        { position: 1, quantity: 10_000 },
        { position: 2, quantity: 4_000 },
      ],
    });
    await notes.finalizeDeliveryNote(actor, first.id);

    expect(await changes.cancelDeliveryNote(actor, first.id, "2026-10-10")).toEqual({ date: "2026-10-10" });
    expect(await notes.getDeliveryNote(first.id)).toMatchObject({
      status: "final",
      number: "LS-2026-001",
      cancelled: "2026-10-10",
      replacedBy: null,
    });
    // Das PDF bleibt, die Stornozeile ist nur anhängbar
    expect((await notes.deliveryNoteFile(first.id)).filename).toBe("Lieferschein-LS-2026-001.pdf");
    await expect(sql`update delivery_note_cancellations set date = '2026-10-12'`).rejects.toThrow();
    await expect(sql`delete from delivery_note_cancellations`).rejects.toThrow();

    // Ein neuer Entwurf schlägt wieder die ganze Menge vor
    const next = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-11");
    expect(await mengen(next.id)).toEqual([
      [1, "Steuergerät SG-200", 10_000, 0, 10_000],
      [2, "Montagesatz", 4_000, 0, 4_000],
    ]);
    await expect(changes.cancelDeliveryNote(actor, first.id, "2026-10-11")).rejects.toThrow(/schon storniert/);
    await expect(changes.correctDeliveryNote(actor, first.id, "2026-10-11")).rejects.toThrow(/schon storniert/);
    expect((await notes.listDeliveryNotes({ confirmationId: confirmation.id })).map((n) => [n.number, n.status, n.cancelled])).toEqual([
      [null, "draft", null],
      ["LS-2026-001", "final", "2026-10-10"],
    ]);
  });

  it("Korrektur ersetzt den alten Lieferschein; offene Mengen folgen dem neuen", async () => {
    const { quote, confirmation } = await ausAngebot();
    const first = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, first.id, {
      issueDate: "2026-10-06",
      deliveryDate: "2026-10-06",
      note: "Teillieferung",
      lines: [{ position: 1, quantity: 10_000 }],
    });
    await notes.finalizeDeliveryNote(actor, first.id);

    // Der Entwurf übernimmt die Mengen des alten; der ersetzte zählt dabei noch nicht als geliefert
    const { id } = await changes.correctDeliveryNote(actor, first.id, "2026-10-08");
    expect(await notes.getDeliveryNote(id)).toMatchObject({
      status: "draft",
      replaces: { id: first.id, number: "LS-2026-001" },
    });
    expect(await mengen(id)).toEqual([
      [1, "Steuergerät SG-200", 10_000, 0, 10_000],
      [2, "Montagesatz", 4_000, 0, 0],
    ]);
    // Ein zweiter Aufruf öffnet denselben Entwurf; stornieren geht erst, wenn er weg ist
    expect(await changes.correctDeliveryNote(actor, first.id, "2026-10-09")).toEqual({ id });
    await expect(changes.cancelDeliveryNote(actor, first.id, "2026-10-09")).rejects.toThrow(/Korrekturentwurf/);

    await notes.updateDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-09",
      deliveryDate: "2026-10-06",
      note: "",
      lines: [{ position: 1, quantity: 6_000 }],
    });
    expect(await notes.finalizeDeliveryNote(actor, id)).toEqual({ id, number: "LS-2026-002" });
    // Der Korrekturbezug steht im gespeicherten Dokument und damit im PDF
    expect(seen.notes.at(-1)).toMatchObject({ replaces: { number: "LS-2026-001", date: "2026-10-06" } });
    expect(await notes.getDeliveryNote(first.id)).toMatchObject({
      status: "final",
      number: "LS-2026-001",
      cancelled: null,
      replacedBy: { id, number: "LS-2026-002" },
    });
    expect(await notes.getDeliveryNote(id)).toMatchObject({ status: "final", number: "LS-2026-002", replaces: { id: first.id, number: "LS-2026-001" } });
    // Nur der neue zählt als geliefert
    const next = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-12");
    expect((await mengen(next.id)).map((l) => [l[3], l[4]])).toEqual([
      [6_000, 4_000],
      [0, 4_000],
    ]);
    // Der neue hält die Antwort des Angebots fest, der ersetzte lässt sich nicht mehr ändern
    await expect(quoteDecision.setQuoteDecision(actor, quote.id, null)).rejects.toThrow(/Lieferschein LS-2026-002/);
    await expect(changes.cancelDeliveryNote(actor, first.id, "2026-10-12")).rejects.toThrow(/ersetzt/);
    await expect(changes.correctDeliveryNote(actor, first.id, "2026-10-12")).rejects.toThrow(/ersetzt/);
    // Der neue lässt sich selbst korrigieren
    expect((await notes.getDeliveryNote((await changes.correctDeliveryNote(actor, id, "2026-10-13")).id))!.replaces).toEqual({
      id,
      number: "LS-2026-002",
    });
    expect((await notes.listDeliveryNotes({ confirmationId: confirmation.id })).map((n) => [n.number, n.status, n.replacedBy, n.replacesNumber])).toEqual([
      [null, "draft", null, "LS-2026-002"],
      [null, "draft", null, null],
      ["LS-2026-002", "final", null, "LS-2026-001"],
      ["LS-2026-001", "final", "LS-2026-002", null],
    ]);
  });

  it("Lieferstand zählt einen Korrekturentwurf nicht zusätzlich als Entwurf", async () => {
    const confirmation = await bestaetigung();
    const first = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, first.id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 6_000 }],
    });
    await notes.finalizeDeliveryNote(actor, first.id);
    await changes.correctDeliveryNote(actor, first.id, "2026-10-06");
    const state = (await notes.confirmationDeliveryState(confirmation.id))!;
    expect(state.lines[0]).toMatchObject({ confirmed: 10_000, delivered: 6_000, inDrafts: 0, open: 4_000 });
    expect(state.deliveryNotes).toEqual([
      expect.objectContaining({ number: null, status: "draft" }),
      expect.objectContaining({ number: "LS-2026-001", status: "final" }),
    ]);
  });

  it("storniert gibt die Antwort des Angebots wieder frei", async () => {
    const { quote, confirmation } = await ausAngebot();
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.finalizeDeliveryNote(actor, id);
    await expect(quoteDecision.setQuoteDecision(actor, quote.id, null)).rejects.toThrow(/Lieferschein LS-2026-001/);
    await changes.cancelDeliveryNote(actor, id, "2026-10-10");
    await quoteDecision.setQuoteDecision(actor, quote.id, null);
    expect((await quotesRead.getQuote(quote.id))!.quote.decision).toBeNull();
  });

  it("Storno der Korrektur reaktiviert den ersetzten Lieferschein nicht", async () => {
    const confirmation = await bestaetigung();
    const original = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await notes.updateDeliveryNoteDraft(actor, original.id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 10_000 }],
    });
    await notes.finalizeDeliveryNote(actor, original.id);

    const correction = await changes.correctDeliveryNote(actor, original.id, "2026-10-06");
    await notes.updateDeliveryNoteDraft(actor, correction.id, {
      issueDate: "2026-10-06",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 6_000 }],
    });
    await notes.finalizeDeliveryNote(actor, correction.id);
    await changes.cancelDeliveryNote(actor, correction.id, "2026-10-07");

    const state = (await notes.confirmationDeliveryState(confirmation.id))!;
    expect(state.lines[0]).toMatchObject({ confirmed: 10_000, delivered: 0, inDrafts: 0, open: 10_000 });
    expect(state.deliveryNotes.map(({ number, status }) => [number, status])).toEqual([
      ["LS-2026-002", "final"],
      ["LS-2026-001", "final"],
    ]);
    expect(await notes.getDeliveryNote(correction.id)).toMatchObject({ cancelled: "2026-10-07" });
    expect(await notes.getDeliveryNote(original.id)).toMatchObject({ replacedBy: { number: "LS-2026-002" } });
  });
});
