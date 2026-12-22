import { describe, expect, it } from "vitest";
import { buildPageSection, buildRemoteSections, statusMessage } from "./befehlspalette.ts";
import { NAV_GROUPS, sichtbareNavSeiten } from "./navigation.ts";
import { SETTINGS_AREAS } from "./settings-areas.ts";

describe("Befehlspalette-Ergebnisse (#617)", () => {
  const seiten = sichtbareNavSeiten({ modus: null, inhaber: true, gesellschaft: false, bilanz: false, hatMitarbeiter: true, eigeneSeiten: [] });

  const sampleResult = {
    contacts: {
      hits: [{ id: "c1", name: "Bergblick Software GmbH", kundennummer: "10001", lieferantennummer: "", ort: "München", isCustomer: true, isSupplier: false }],
      more: false,
    },
    invoices: {
      hits: [
        {
          id: "i1",
          number: "RE-2026-004",
          customer: "Bergblick Software GmbH",
          gross: 17850,
          status: "final" as const,
          kind: "rechnung" as const,
          issueDate: "2026-10-05",
          listStatus: "offen" as const,
          dunning: null,
          dueDate: "2026-10-19",
          paid: 0,
          open: 17850,
          settledOn: null,
          cancelledBy: null,
          correctsNumber: null,
          fundstelle: null,
        },
      ],
      more: false,
    },
    quotes: {
      hits: [
        {
          id: "q1",
          number: "AN-2026-002",
          customer: "Bergblick Software GmbH",
          gross: 9500,
          currency: "EUR",
          listStatus: "offen" as const,
          issueDate: "2026-10-05",
          validUntil: "2026-10-31",
          invoiceNumber: null,
          fundstelle: null,
        },
      ],
      more: false,
    },
    documents: {
      hits: [
        {
          id: "d1",
          supplierName: "Bergblick Cloud AG",
          invoiceNumber: "BLG-99",
          filename: "beleg.pdf",
          documentDate: "2026-10-04",
          gross: 4590,
          currency: "EUR",
          status: "gebucht" as const,
          extractionStatus: "fertig" as const,
          cancelled: false,
          cancelledOn: null,
          lockedAt: new Date("2026-10-04"),
          uploadedAt: new Date("2026-10-04"),
          recurringDocumentId: null,
          fundstelle: null,
        },
      ],
      more: false,
    },
    bankTransactions: { hits: [], more: false },
    bookings: { hits: [], more: false },
    accounts: { hits: [], more: false },
    recurringInvoices: { hits: [], more: false },
    deliveryNotes: { hits: [], more: false },
    recurringDocuments: { hits: [], more: false },
    articles: { hits: [], more: false },
    textBlocks: { hits: [], more: false },
    serviceEntries: { hits: [], more: false },
    assets: { hits: [], more: false },
    loans: { hits: [], more: false },
    cashEntries: { hits: [], more: false },
    pauschalen: { hits: [], more: false },
    employees: { hits: [], more: false },
    vatReturns: { hits: [], more: false },
    zmSubmissions: { hits: [], more: false },
    postfachDocuments: { hits: [], more: false },
    archive: { hits: [], more: false },
  };

  it("filtert Seiten nach Suchbegriff und begrenzt ohne Suchbegriff auf 5", () => {
    expect(buildPageSection(seiten, "")?.items).toHaveLength(5);
    expect(buildPageSection(seiten, "")?.items[0]).toMatchObject({ title: "Übersicht", meta: "" });
    const rechnungen = buildPageSection(seiten, "Rech");
    expect(rechnungen?.items.some((item) => item.title === "Rechnungen")).toBe(true);
    expect(buildPageSection(seiten, "zzzz-nicht-vorhanden")).toBeNull();
  });

  it("nennt unter einer Seite ihre Gruppe mit dem Satz der Gruppe (#1253), unter der Übersicht nichts", () => {
    const bank = buildPageSection(seiten, "Bank")?.items.find((item) => item.title === "Bank");
    const geld = NAV_GROUPS.find((gruppe) => gruppe.label === "Geld");
    expect(geld?.hinweis).toBeTruthy();
    expect(bank?.meta).toBe(`Geld: ${geld?.hinweis}`);
    expect(buildPageSection(seiten, "")?.items[0]?.meta).toBe("");
  });

  // Fachwörter stehen in `keywords`, nicht im Untertext; wer sie eintippt, muss den Bereich weiter finden (#1253)
  it.each([
    ["ust", "waehrung"],
    ["tokens", "ki"],
    ["api-token", "ki"],
    ["belegauslesung", "ki"],
    ["eric", "elster"],
    ["mcp", "ki"],
    ["bmf", "waehrung"],
    ["tageskurs", "waehrung"],
    ["datev", "export"],
    ["ablage", "export"],
    ["steuerberatung", "export"],
    ["instanz", "export"],
    ["backup", "betrieb"],
    ["kette prüfen", "betrieb"],
    ["version", "betrieb"],
    ["datenbankzugriff", "betrieb"],
    ["verfahrensdokumentation", "betrieb"],
    ["archiv durchsuchen", "bereiche"],
    ["zertifikat", "elster"],
    ["handelsregister", "firma"],
    ["privatanteile", "firma"],
    ["basiszinssatz", "firma"],
    ["betriebe", "konten"],
    ["betrieb", "konten"],
  ])("findet bei „%s“ den Einstellungsbereich %s", (suche, bereich) => {
    const bereiche = seiten.filter((s) => s.settingsArea);
    expect(buildPageSection(bereiche, suche)?.items.map((item) => item.id) ?? []).toContain(`page-einstellungen-${bereich}`);
  });

  it("findet jeden Bereich über jedes Wort seines alten Untertexts (#1253)", () => {
    const alt = {
      elster: "Zertifikat und ERiC",
      waehrung: "USt-Umrechnungskurse des BMF",
      ki: "MCP, API-Tokens, Belegauslesung",
      export: "Jahresarchiv, DATEV, Ablage",
      betrieb: "Backup, Prüfung, Version",
      bereiche: "Menüpunkte ausblenden",
    };
    const bereiche = seiten.filter((s) => s.settingsArea);
    for (const [bereich, text] of Object.entries(alt))
      for (const wort of text.split(/[\s,]+/).filter((w) => !["und", "des"].includes(w)))
        expect(buildPageSection(bereiche, wort)?.items.map((item) => item.id) ?? [], wort).toContain(`page-einstellungen-${bereich}`);
  });

  it("findet den Tageskurs nur unter Fremdwährung, nicht mehr unter Firma (#2459)", () => {
    const bereiche = seiten.filter((s) => s.settingsArea);
    expect(buildPageSection(bereiche, "tageskurs")?.items.map((item) => item.id)).toEqual(["page-einstellungen-waehrung"]);
  });

  it("führt jeden Bereich der Einstellungen als Seite der Schnellsuche, auch die erweiterten (#2459)", () => {
    const gefunden = seiten.filter((s) => s.settingsArea).map((s) => s.settingsArea);
    expect(gefunden).toEqual(SETTINGS_AREAS.map((area) => area.id));
  });

  it("stellt die Bereiche je Gruppe zusammen: erst die häufigen, dann „Erweitert“", () => {
    const gruppen = SETTINGS_AREAS.map((area) => area.gruppe);
    expect(gruppen).toEqual([...gruppen].sort((a, b) => Number(a === "erweitert") - Number(b === "erweitert")));
    expect(SETTINGS_AREAS.filter((area) => area.gruppe === "erweitert").map((area) => area.id)).toEqual([
      "bereiche",
      "konten",
      "waehrung",
      "ki",
      "seiten",
      "import",
      "export",
      "betrieb",
    ]);
  });

  it("hält die Untertexte der Bereiche in Klartext: eine Zeile, ohne Klammern", () => {
    for (const { label, hint } of SETTINGS_AREAS) expect(hint, label).toMatch(/^[^()\n]+$/);
  });

  it("baut für Inhaber alle vier Gruppen jeweils mit Link zur gefilterten Liste", () => {
    const sections = buildRemoteSections(sampleResult, true);
    expect(sections.map((s) => s.label)).toEqual(["Kontakte", "Rechnungen", "Angebote", "Belege"]);
    expect(sections[0]?.to).toBe("/kontakte");
    expect(sections[1]?.to).toBe("/rechnungen");
    expect(sections[2]?.to).toBe("/angebote");
    expect(sections[3]?.to).toBe("/belege");
  });

  it("zeigt unter dem Treffer die Fundstelle, wenn er nur über Position oder Text passt (#2075)", () => {
    const result = {
      ...sampleResult,
      invoices: { hits: [{ ...sampleResult.invoices.hits[0]!, fundstelle: "Position: Wartung Objekt Nord" }], more: false },
      quotes: { hits: [{ ...sampleResult.quotes.hits[0]!, fundstelle: "Einleitung: Sanierung im Objekt Nord" }], more: false },
      documents: { hits: [{ ...sampleResult.documents.hits[0]!, fundstelle: "Notiz: für Objekt Nord" }], more: false },
    };
    const meta = Object.fromEntries(buildRemoteSections(result, true).map((s) => [s.id, s.items[0]?.meta]));
    expect(meta.rechnungen).toBe("Bergblick Software GmbH · 05.10.2026 · Position: Wartung Objekt Nord");
    expect(meta.angebote).toBe("Bergblick Software GmbH · 05.10.2026 · Einleitung: Sanierung im Objekt Nord");
    expect(meta.belege).toBe("BLG-99 · 04.10.2026 · Notiz: für Objekt Nord");
  });

  it("blendet für die Steuerberatung Kontakte und Angebote aus", () => {
    const sections = buildRemoteSections(sampleResult, false);
    expect(sections.map((s) => s.label)).toEqual(["Rechnungen", "Belege"]);
  });

  it("öffnet einen Bankumsatz im Konto, zu dem er gehört, nicht im ersten Konto", () => {
    const umsatz = {
      id: "11111111-1111-4111-8111-111111111111",
      bankAccountId: "22222222-2222-4222-8222-222222222222",
      bookingDate: "2026-11-14",
      amount: -123456,
      currency: "EUR",
      counterpartyName: "Cloud Hosting GmbH",
      purpose: "Rechnung 42",
      accountName: "Zweitkonto",
      hint: "belegFehlt" as const,
      open: -123456,
      ibanLast4: "9900",
    };
    const sections = buildRemoteSections({ ...sampleResult, bankTransactions: { hits: [umsatz], more: false } }, true);
    const item = sections.find((s) => s.id === "bank")?.items[0];
    expect(item).toMatchObject({ to: "/bank", search: { konto: umsatz.bankAccountId, umsatz: umsatz.id, filter: "alle" } });
  });

  it("zeigt Lieferscheine mit Kunde, Datum und Auftragsbestätigung und öffnet ihre Seite, nur für den Inhaber (#2479)", () => {
    const hit = { id: "d1", number: "LS-2026-004", issueDate: "2026-10-06", customer: "Nordwerk Software GmbH", confirmationNumber: "AB-2026-002" };
    const result = { ...sampleResult, deliveryNotes: { hits: [hit], more: false } };
    const item = buildRemoteSections(result, true)
      .find((s) => s.label === "Lieferscheine")
      ?.items.at(0);
    expect(item).toMatchObject({
      title: "Lieferschein LS-2026-004",
      meta: "Nordwerk Software GmbH · 06.10.2026 · zu AB-2026-002",
      to: "/lieferscheine/$id",
      params: { id: "d1" },
    });
    expect(buildRemoteSections(result, false).map((s) => s.label)).not.toContain("Lieferscheine");
  });

  it("zeigt einen freien Lieferschein ohne Auftragsbestätigung ohne „zu …“ (#390)", () => {
    const hit = { id: "d2", number: "LS-2026-005", issueDate: "2026-10-06", customer: "Messebau Nord GmbH", confirmationNumber: null };
    const item = buildRemoteSections({ ...sampleResult, deliveryNotes: { hits: [hit], more: false } }, true)
      .find((s) => s.label === "Lieferscheine")
      ?.items.at(0);
    expect(item?.meta).toBe("Messebau Nord GmbH · 06.10.2026");
  });

  it("zeigt Art, Geber und Übermittlung mit ihren Bezeichnungen statt der gespeicherten Schlüssel", () => {
    const sections = buildRemoteSections(
      {
        ...sampleResult,
        loans: { hits: [{ id: "l1", name: "Kredit", lender: "bank", openingBalance: 0, balance: 4800000, openingDate: null }], more: false },
        pauschalen: { hits: [{ id: "p1", art: "fahrt", date: "2026-09-15", description: "Kundentermin", amount: 3600, storniert: false }], more: false },
        employees: { hits: [{ id: "e1", personalnummer: 7, vorname: "Berta", nachname: "Muster", art: "beschaeftigt" }], more: false },
        zmSubmissions: {
          hits: [{ id: "z1", year: 2026, month: 41, kind: "send", ok: true, code: 0, createdAt: new Date("2026-04-10") }],
          more: false,
        },
      },
      true,
    );
    const meta = (id: string) => sections.flatMap((s) => s.items).find((item) => item.id === id)?.meta;
    expect(meta("loan-l1")).toBe("Kreditinstitut");
    expect(meta("pauschale-p1")).toBe("Fahrten mit dem Privatfahrzeug · 15.09.2026");
    expect(meta("employee-e1")).toBe("Personalnr. 7 · Sozialversicherungspflichtig beschäftigt");
    expect(meta("zm-z1")).toBe("Übermittlung");
  });

  it("gibt den Treffern aus Stufe 2 ihren Zustand für die Status-Komponente ihrer Seite", () => {
    const umsatz = (id: string, konto: string) => ({
      id,
      bankAccountId: konto,
      bookingDate: "2026-10-01",
      amount: -250000,
      currency: "EUR",
      counterpartyName: "Bank",
      purpose: "Rate",
      accountName: "Konto",
      hint: "teilweise" as const,
      open: -50000,
      ibanLast4: null,
    });
    const einKonto = buildRemoteSections({ ...sampleResult, bankTransactions: { hits: [umsatz("a", "k1"), umsatz("b", "k1")], more: true } }, true);
    const bank = einKonto.find((s) => s.id === "bank");
    expect(bank?.items[0]).toMatchObject({ status: { kind: "bank", tx: { hint: "teilweise", open: -50000 } } });
    // „Alle anzeigen“ sucht über alle Konten, auch wenn die ersten Treffer in einem liegen: weitere können in anderen stehen
    expect(bank).toMatchObject({ to: "/bank", moreSearch: { konto: "alle", filter: "alle" } });
    const zweiKonten = buildRemoteSections({ ...sampleResult, bankTransactions: { hits: [umsatz("a", "k1"), umsatz("b", "k2")], more: false } }, true);
    expect(zweiKonten.find((s) => s.id === "bank")).toMatchObject({ to: "/bank", moreSearch: { konto: "alle", filter: "alle" } });

    const vat = { id: "v1", year: 2026, month: 41, status: "draft" as const, sentAt: null, berichtigt: false, filedOn: null, dueDate: "2026-05-11" };
    const sections = buildRemoteSections(
      {
        ...sampleResult,
        vatReturns: { hits: [vat], more: false },
        zmSubmissions: { hits: [{ id: "z1", year: 2026, month: 41, kind: "send", ok: false, code: 610001, createdAt: new Date("2026-04-10") }], more: false },
        recurringInvoices: {
          hits: [
            {
              id: "r1",
              name: "Wartung",
              customer: "Kunde",
              recurrence: "P1M",
              nextDate: "2026-12-01",
              active: false,
              lastError: "kaputt",
            },
            { id: "r2", name: "Support", customer: "Kunde", recurrence: "P2W", nextDate: "2026-12-07", active: true, lastError: null },
          ],
          more: false,
        },
        recurringDocuments: {
          hits: [{ id: "d1", name: "Miete", supplierName: "Vermieter", recurrence: "P1M", nextDate: "2026-12-01", status: "pausiert", lastError: null }],
          more: false,
        },
        pauschalen: { hits: [{ id: "p1", art: "fahrt", date: "2026-09-15", description: "Termin", amount: 3600, storniert: true }], more: false },
      },
      true,
    );
    const status = (id: string) => sections.flatMap((s) => s.items).find((item) => item.id === id);
    expect(status("vat-v1")).toMatchObject({ status: { kind: "vat", vat }, params: { zeitraum: "2026-Q1" } });
    expect(status("zm-z1")).toMatchObject({ status: { kind: "zm", ok: false, code: 610001 }, params: { quartal: "2026-Q1" } });
    expect(status("rec-inv-r1")).toMatchObject({ status: { kind: "recurringInvoice", active: false, lastError: "kaputt" } });
    expect(status("rec-inv-r1")?.meta).toBe("Kunde · monatlich · nächster Termin 01.12.2026");
    expect(status("rec-inv-r2")?.meta).toBe("Kunde · alle 2 Wochen · nächster Termin 07.12.2026");
    expect(status("rec-doc-d1")).toMatchObject({ status: { kind: "recurringDocument", status: "pausiert", lastError: null } });
    expect(status("pauschale-p1")).toMatchObject({ status: { kind: "pauschale", storniert: true } });
  });

  it("nennt Zeiteinträge in der Gruppe der Artikel und Textbausteine beim Namen der Seite", () => {
    const eintrag = { id: "s1", workedOn: "2026-10-05", minutes: 90, description: "Konzept", project: "", customer: "Bergblick Software GmbH" };
    const sections = buildRemoteSections({ ...sampleResult, serviceEntries: { hits: [eintrag], more: false } }, true);
    const katalog = sections.find((s) => s.id === "katalog");
    expect(katalog?.label).toBe("Artikel, Textbausteine & Zeiteinträge");
    expect(katalog?.items[0]).toMatchObject({ title: "Konzept", icon: "clock", to: "/leistungen" });
    const ohneText = buildRemoteSections({ ...sampleResult, serviceEntries: { hits: [{ ...eintrag, description: "" }], more: false } }, true);
    expect(ohneText.find((s) => s.id === "katalog")?.items[0]).toMatchObject({ title: "Zeiteintrag" });
  });

  it("formuliert die Statusmeldung für Screenreader im Singular und Plural", () => {
    expect(statusMessage(true, 3, 0)).toBe("Suche läuft …");
    expect(statusMessage(false, 2, 0)).toBe("Keine Treffer gefunden.");
    expect(statusMessage(false, 2, 1)).toBe("1 Treffer.");
    expect(statusMessage(false, 2, 4)).toBe("4 Treffer.");
  });
});
