import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDauerbelegForm, pruefeVorlagegrundlagen, saveDauerbeleg } from "./dauerbelege.ts";

/*
 * saveDauerbeleg ohne hochgeladene Datei (#3298): Mit `beleg` kommt die Datei aus dem Speicher (derselbe SHA-256 wie der
 * Beleg), ohne `beleg` bleibt „Ohne Dokument kein Beleg.“ Die Server Function wird mit ersetzter HTTP-Laufzeit ausgeführt.
 * getDauerbelegForm nimmt jede Beleg-Kennung ohne Laengenrand an; unpassendes ergibt in `vorlageAusBeleg` das leere Formular.
 */
const M = vi.hoisted(() => ({
  createDauerbeleg: vi.fn(),
  createDauerbelegAusBeleg: vi.fn(),
  updateDauerbeleg: vi.fn(),
  vorlageAusBeleg: vi.fn(),
  offeneOriginaleZurSha: vi.fn(async () => [] as { id: string; name: string }[]),
  shaAusBeleg: vi.fn(async () => null as string | null),
  formContext: vi.fn(async () => ({ suppliers: [], categories: [], kleinunternehmer: false, today: "2026-12-16" })),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (pruefen: unknown) => ({
        handler: (h: (args: { data: unknown; context: unknown }) => unknown) => async (args: { data: unknown; context: unknown }) => {
          // Die Server Functions geben teils eine Prueffunktion, teils ein Zod-Schema an `.validator`
          const data =
            typeof pruefen === "function"
              ? (pruefen as (wert: unknown) => unknown)(args.data)
              : (pruefen as { parse: (wert: unknown) => unknown }).parse(args.data);
          return h({ ...args, data });
        },
      }),
      handler: (h: (args: { context: unknown }) => unknown) => async (args: { context: unknown }) => h(args),
    }),
  }),
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));
vi.mock("../modules/stammdaten/index.ts", () => ({
  listContactChoices: vi.fn(async () => []),
  loadCompany: vi.fn(async () => ({ kontenrahmen: "SKR03", kleinunternehmer: false })),
}));
// formContext holt seit #2825 auch die Kostenstellen; der Baustein zieht die Konfiguration (AUTH_SECRET) beim Laden
vi.mock("../modules/kostenstellen/index.ts", () => ({ kostenstellenZurWahl: vi.fn(async () => []) }));
vi.mock("../modules/belege/index.ts", async () => {
  const { z } = await import("zod");
  return {
    dauerbelegInputSchema: z.object({
      name: z.string(),
      supplierName: z.string(),
      supplierUstId: z.string(),
      supplierContactId: z.string().nullable(),
      reference: z.string(),
      payment: z.enum(["bank", "privat", "kasse"]),
      amounts: z.array(z.object({ taxRate: z.number(), net: z.number(), tax: z.number(), category: z.string(), description: z.string() })),
      taxShown: z.boolean(),
      kleinbetrag: z.boolean(),
      note: z.string(),
      recurrence: z.string(),
      nextDate: z.string(),
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      dueDays: z.number(),
    }),
    DAUERBELEG_AKTIONEN: ["pausieren", "fortsetzen", "beenden"],
    bookAndAllocateSchema: z.object({}).loose(),
    MAX_DOCUMENT_SIZE: 20 * 1024 * 1024,
    createDauerbeleg: M.createDauerbeleg,
    createDauerbelegAusBeleg: M.createDauerbelegAusBeleg,
    updateDauerbeleg: M.updateDauerbeleg,
    vorlageAusBeleg: M.vorlageAusBeleg,
    offeneOriginaleZurSha: M.offeneOriginaleZurSha,
    shaAusBeleg: M.shaAusBeleg,
  };
});

const belegId = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const VORLAGE = {
  name: "Abschlag Nordlicht Energie",
  supplierName: "Nordlicht Energie",
  supplierUstId: "",
  supplierContactId: null,
  reference: "",
  payment: "bank",
  amounts: [{ taxRate: 1900, net: 12100, tax: 2299, category: "sonstiges", description: "Abschlag Strom" }],
  taxShown: true,
  kleinbetrag: false,
  note: "",
  recurrence: "P1M",
  nextDate: "2027-01-01",
  startDate: "2027-01-01",
  endDate: null,
  dueDays: 0,
};

const speichern = saveDauerbeleg as unknown as (args: { data: unknown; context: { user: { id: string } } }) => Promise<{ id: string }>;
const formAngaben = getDauerbelegForm as unknown as (args: { data: unknown; context: { user: { id: string } } }) => Promise<{ vorlage: unknown }>;
const sichtcheck = pruefeVorlagegrundlagen as unknown as (args: { data: unknown; context: { user: { id: string } } }) => Promise<{
  treffer: { id: string; name: string }[];
}>;

function formular(eintraege: Record<string, string> = {}): FormData {
  const data = new FormData();
  data.set("vorlage", JSON.stringify(VORLAGE));
  for (const [name, wert] of Object.entries(eintraege)) data.set(name, wert);
  return data;
}

const aufruf = (data: unknown) => ({ data, context: { user: { id: "nutzer-1" } } });

describe("saveDauerbeleg aus einem Beleg (#3298)", () => {
  beforeEach(() => {
    for (const fn of Object.values(M)) fn.mockReset();
    M.createDauerbeleg.mockResolvedValue({ id: "vorlage-upload" });
    M.createDauerbelegAusBeleg.mockResolvedValue({ id: "vorlage-aus-beleg" });
    M.updateDauerbeleg.mockResolvedValue({ id: "vorlage-geaendert" });
    M.vorlageAusBeleg.mockResolvedValue(null);
  });

  it("nimmt mit beleg keine Datei an und lädt sie aus dem Speicher", async () => {
    const ergebnis = await speichern(aufruf(formular({ beleg: belegId })));
    expect(M.createDauerbelegAusBeleg).toHaveBeenCalledWith("nutzer-1", belegId, expect.objectContaining({ name: "Abschlag Nordlicht Energie" }));
    expect(M.createDauerbeleg).not.toHaveBeenCalled();
    expect(ergebnis).toEqual({ id: "vorlage-aus-beleg" });
  });

  it("verlangt ohne Datei und ohne Beleg weiterhin eine Datei", async () => {
    await expect(speichern(aufruf(formular()))).rejects.toThrow("Vertrag oder Dauerrechnung fehlt. Ohne Dokument kein Beleg.");
    expect(M.createDauerbeleg).not.toHaveBeenCalled();
    expect(M.createDauerbelegAusBeleg).not.toHaveBeenCalled();
  });

  it("behandelt eine ungültige Beleg-Kennung wie keine", async () => {
    await expect(speichern(aufruf(formular({ beleg: "quatsch" })))).rejects.toThrow("Ohne Dokument kein Beleg.");
    expect(M.createDauerbelegAusBeleg).not.toHaveBeenCalled();
  });

  it("legt mit hochgeladener Datei weiterhin direkt an", async () => {
    const form = formular();
    form.set("datei", new File([new TextEncoder().encode("%PDF-1.4\n%%EOF\n")], "vertrag.pdf", { type: "application/pdf" }));
    const ergebnis = await speichern(aufruf(form));
    expect(M.createDauerbeleg).toHaveBeenCalledWith(
      "nutzer-1",
      expect.objectContaining({ name: "Abschlag Nordlicht Energie" }),
      expect.objectContaining({ filename: "vertrag.pdf" }),
    );
    expect(M.createDauerbelegAusBeleg).not.toHaveBeenCalled();
    expect(ergebnis).toEqual({ id: "vorlage-upload" });
  });

  it("getDauerbelegForm nimmt eine Beleg-Kennung ueber 200 Zeichen ohne Schemafehler an", async () => {
    // Gegenprobe zu `.max(200)` im Validator: eine lange Kennung erreicht `vorlageAusBeleg`, das sie als keine UUID erkennt
    const lang = "a".repeat(201);
    const ergebnis = await formAngaben(aufruf({ beleg: lang }));
    expect(M.vorlageAusBeleg).toHaveBeenCalledWith(lang, expect.any(String));
    expect(ergebnis.vorlage).toBeNull();
  });

  it("getDauerbelegForm fragt ohne Beleg-Kennung nicht nach einer Vorlage", async () => {
    const ergebnis = await formAngaben(aufruf(undefined));
    expect(M.vorlageAusBeleg).not.toHaveBeenCalled();
    expect(ergebnis.vorlage).toBeNull();
  });
});

describe("pruefeVorlagegrundlagen: Sichtcheck vor dem Sperren (#3386)", () => {
  beforeEach(() => {
    for (const fn of Object.values(M)) fn.mockReset();
    M.offeneOriginaleZurSha.mockResolvedValue([{ id: "beleg-1", name: "Nordlicht Energie" }]);
    M.shaAusBeleg.mockResolvedValue("a".repeat(64));
  });

  it("hasht die hochgeladene Datei und liefert die offenen Originale, ohne zu speichern", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const form = new FormData();
    form.set("datei", new File([bytes], "abschlagsplan.pdf", { type: "application/pdf" }));
    const ergebnis = await sichtcheck(aufruf(form));
    const { sha256Of } = await import("../storage.ts");
    expect(M.offeneOriginaleZurSha).toHaveBeenCalledWith(sha256Of(bytes));
    expect(M.createDauerbeleg).not.toHaveBeenCalled();
    expect(M.createDauerbelegAusBeleg).not.toHaveBeenCalled();
    expect(ergebnis.treffer).toEqual([{ id: "beleg-1", name: "Nordlicht Energie" }]);
  });

  it("nimmt für „Dauerbeleg aus Beleg anlegen“ die Datei des Belegs über seine Kennung", async () => {
    const form = new FormData();
    form.set("beleg", belegId);
    const ergebnis = await sichtcheck(aufruf(form));
    expect(M.shaAusBeleg).toHaveBeenCalledWith(belegId);
    expect(M.offeneOriginaleZurSha).toHaveBeenCalledWith("a".repeat(64));
    expect(ergebnis.treffer).toHaveLength(1);
  });

  it("liefert ohne Treffer eine leere Liste und verlangt Datei oder Beleg", async () => {
    M.offeneOriginaleZurSha.mockResolvedValue([]);
    const form = new FormData();
    form.set("beleg", belegId);
    expect(await sichtcheck(aufruf(form))).toEqual({ treffer: [] });
    await expect(sichtcheck(aufruf(new FormData()))).rejects.toThrow("Datei oder Beleg fehlt.");
    const quatsch = new FormData();
    quatsch.set("beleg", "quatsch");
    await expect(sichtcheck(aufruf(quatsch))).rejects.toThrow("Datei oder Beleg fehlt.");
    await expect(sichtcheck(aufruf({}))).rejects.toThrow("FormData erwartet");
  });
});
