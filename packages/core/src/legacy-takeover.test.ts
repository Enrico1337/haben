import { describe, expect, it } from "vitest";
import { WIRTSCHAFTSJAHR_KALENDERJAHR } from "./wirtschaftsjahr.ts";
import { legacyOpenAt, legacySettlement, takeoverCutoff, takeoverCutoffConflict, takeoverCutoffIssue, type LegacyOpenVoucher } from "./legacy-takeover.ts";

const invoice = (payment: LegacyOpenVoucher["payment"], status = "open"): LegacyOpenVoucher => ({ gross: 119_000, status, payment });
const paid = (date: string, amount: number, type = "partPaymentFinancialTransaction") => ({ type, date, amount });

describe("legacyOpenAt: offen am Stichtag", () => {
  it("ohne Zahlungen ist der ganze Betrag offen", () => {
    expect(legacyOpenAt(invoice({ openAmount: 119_000, items: [] }), "2025-12-31")).toEqual({
      open: 119_000,
      paidAfter: 0,
      issue: null,
    });
  });

  it("im Januar bezahlt: am 31.12. ganz offen, die Zahlung kommt in Haben an", () => {
    const voucher = invoice({ openAmount: 0, items: [paid("2026-01-15", 119_000)] }, "paid");
    expect(legacyOpenAt(voucher, "2025-12-31")).toEqual({ open: 119_000, paidAfter: 119_000, issue: null });
  });

  // Am Stichtag selbst bezahlt zählt als bezahlt
  it.each(["2025-12-20", "2025-12-31"])("am %s bezahlt: am Stichtag nicht offen", (datum) => {
    const voucher = invoice({ openAmount: 0, items: [paid(datum, 119_000)] }, "paid");
    expect(legacyOpenAt(voucher, "2025-12-31").open).toBe(0);
  });

  it("Teilzahlung vor dem Stichtag mindert den offenen Betrag, eine danach nicht", () => {
    const voucher = invoice({
      openAmount: 19_000,
      items: [paid("2025-11-30", 50_000), paid("2026-01-10", 50_000, "manualPayment")],
    });
    expect(legacyOpenAt(voucher, "2025-12-31")).toEqual({ open: 69_000, paidAfter: 50_000, issue: null });
  });

  it("Ausgabebelege: Beträge mit negativem Vorzeichen", () => {
    const voucher: LegacyOpenVoucher = {
      gross: 11_900,
      status: "paid",
      payment: { openAmount: 0, items: [paid("2026-01-05", -11_900)] },
    };
    expect(legacyOpenAt(voucher, "2025-12-31")).toEqual({ open: 11_900, paidAfter: 11_900, issue: null });
  });

  it("Skonto und Forderungsausfall nach dem Stichtag gehören in Haben; am Stichtag war der Betrag offen", () => {
    const voucher = invoice(
      {
        openAmount: 0,
        items: [paid("2026-01-15", 116_620), paid("2026-01-15", 2_380, "cashDiscount")],
      },
      "paid",
    );
    expect(legacyOpenAt(voucher, "2025-12-31")).toEqual({ open: 119_000, paidAfter: 116_620, issue: null });
  });

  it("sonstige Differenz aus sevDesk (#3629) nach dem Stichtag wie Skonto", () => {
    const voucher = invoice({ openAmount: 0, items: [paid("2026-01-15", 118_999), paid("2026-01-15", 1, "paymentDifference")] }, "paid");
    expect(legacyOpenAt(voucher, "2025-12-31")).toEqual({ open: 119_000, paidAfter: 118_999, issue: null });
  });

  it("Mahngebühr gegen die Zahlung vor dem Stichtag: nichts offen", () => {
    const voucher = invoice({ openAmount: 0, items: [paid("2025-11-15", 119_500), paid("2025-11-15", -500, "dunningFee")] }, "paid");
    expect(legacyOpenAt(voucher, "2025-12-31")).toEqual({ open: 0, paidAfter: 0, issue: null });
  });

  it("Mahngebühr und Kursschwankung nach dem Stichtag: offen ist die Forderung, angekommen der Anteil darauf", () => {
    const fee = invoice({ openAmount: 0, items: [paid("2026-01-15", 119_500), paid("2026-01-15", -500, "dunningFee")] }, "paid");
    expect(legacyOpenAt(fee, "2025-12-31")).toEqual({ open: 119_000, paidAfter: 119_000, issue: null });
    const loss = invoice({ openAmount: 0, items: [paid("2026-01-15", 118_000), paid("2026-01-15", 1_000, "exchangeRateDifference")] }, "paid");
    expect(legacyOpenAt(loss, "2025-12-31")).toEqual({ open: 119_000, paidAfter: 119_000, issue: null });
  });

  it("unbekannte Zahlungsart oder Zahlung ohne Datum nach dem Stichtag: Stand unklar", () => {
    const unknown = invoice({ openAmount: 0, items: [paid("2026-01-15", 119_000, "somethingNew")] }, "paid");
    expect(legacyOpenAt(unknown, "2025-12-31").issue).toMatch(/somethingNew/);
    const undated = invoice({ openAmount: 0, items: [paid("", 119_000)] }, "paid");
    expect(legacyOpenAt(undated, "2025-12-31").issue).toMatch(/ohne Datum/);
  });

  it("Zahlungen über dem Betrag: Stand unklar", () => {
    const voucher = invoice({ openAmount: 119_000, items: [paid("2026-01-15", 10_000)] });
    expect(legacyOpenAt(voucher, "2025-12-31").issue).toMatch(/passen nicht/);
  });

  it("ohne Zahlungsdaten entscheidet der Status wie bisher", () => {
    expect(legacyOpenAt(invoice(null, "overdue"), "2025-12-31").open).toBe(119_000);
    expect(legacyOpenAt(invoice(null, "paid"), "2025-12-31").open).toBe(0);
  });

  it("Zahlungsstorno nach dem Stichtag macht einen am Stichtag bezahlten Beleg nicht rückwirkend offen", () => {
    const full = invoice({
      openAmount: 119_000,
      items: [paid("2025-12-10", 119_000, "payment"), paid("2026-02-01", -119_000, "payment")],
    });
    expect(legacyOpenAt(full, "2025-12-31")).toEqual({ open: 0, paidAfter: 0, issue: null });

    const partial = invoice({
      openAmount: 40_000,
      items: [paid("2025-11-10", 79_000, "payment"), paid("2025-12-10", 40_000, "payment"), paid("2026-02-01", -40_000, "payment")],
    });
    expect(legacyOpenAt(partial, "2025-12-31")).toEqual({ open: 0, paidAfter: 0, issue: null });

    const expense: LegacyOpenVoucher = {
      gross: 11_900,
      status: "open",
      payment: { openAmount: 11_900, items: [paid("2025-12-10", -11_900, "payment"), paid("2026-02-01", 11_900, "payment")] },
    };
    expect(legacyOpenAt(expense, "2025-12-31")).toEqual({ open: 0, paidAfter: 0, issue: null });

    // Zahlung + Storno am selben Tag (Storno sortiert vor Zahlung), erneute Zahlung im Folgejahr
    const sameDay = invoice({
      openAmount: 0,
      items: [paid("2025-12-10", -119_000, "payment"), paid("2025-12-10", 119_000, "payment"), paid("2026-01-15", 119_000, "payment")],
    });
    expect(legacyOpenAt(sameDay, "2025-12-31")).toEqual({ open: 119_000, paidAfter: 119_000, issue: null });

    // Überhöhtes Storno nach Stichtag: open bleibt >= 0 und meldet Unstimmigkeit
    const overReversed = invoice({
      openAmount: 10_000,
      items: [paid("2025-12-10", 100_000, "payment"), paid("2026-02-01", -50_000, "payment")],
    });
    expect(legacyOpenAt(overReversed, "2025-12-31")).toEqual({ open: 0, paidAfter: 0, issue: "Zahlungen passen nicht zum Betrag" });
  });
});

describe("takeoverCutoff: Stichtag der Übernahme", () => {
  const base = {
    rechtsform: "einzelunternehmen" as const,
    openingDate: null,
    stapelYear: null,
    lastVoucherDate: "2025-11-30",
    firstTakeoverDate: null,
    today: "2026-02-10",
  };

  it("Einzelunternehmen: 31.12. des letzten Jahres der alten Buchhaltung, gebucht zum 1.1.", () => {
    expect(takeoverCutoff(base)).toEqual({ date: "2025-12-31", bookingDate: "2026-01-01", fixed: null });
  });

  it("alte Buchhaltung läuft ins laufende Jahr: Tag vor heute", () => {
    expect(takeoverCutoff({ ...base, lastVoucherDate: "2026-01-20" })).toEqual({ date: "2026-02-09", bookingDate: "2026-02-10", fixed: null });
  });

  it("der DATEV-Stapel zählt zum letzten Jahr der alten Buchhaltung", () => {
    expect(takeoverCutoff({ ...base, lastVoucherDate: "2024-10-01", stapelYear: 2025 }).date).toBe("2025-12-31");
  });

  it("ohne Daten: 31.12. des Vorjahres", () => {
    expect(takeoverCutoff({ ...base, lastVoucherDate: null }).date).toBe("2025-12-31");
  });

  it("ein gewählter Stichtag gilt, solange nichts ihn festlegt", () => {
    expect(takeoverCutoff({ ...base, requested: "2026-01-31" })).toEqual({ date: "2026-01-31", bookingDate: "2026-02-01", fixed: null });
  });

  it("mit gebuchter Eröffnung beginnen die Bücher dort; der Stichtag ist der Tag davor", () => {
    const cutoff = takeoverCutoff({ ...base, rechtsform: "gmbh", openingDate: "2026-01-01", requested: "2026-01-31" });
    expect(cutoff).toEqual({ date: "2025-12-31", bookingDate: "2026-01-01", fixed: expect.stringMatching(/Eröffnung/) });
  });

  it("GmbH mit DATEV-Stapel: Ende des Stapeljahres, wie die Eröffnung aus dem Stapel", () => {
    const cutoff = takeoverCutoff({ ...base, rechtsform: "ug", stapelYear: 2025, lastVoucherDate: "2026-01-20" });
    expect(cutoff).toEqual({ date: "2025-12-31", bookingDate: "2026-01-01", fixed: expect.stringMatching(/DATEV-Stapel/) });
  });

  it("GmbH ohne Stapel: immer ein 31.12., auch wenn die alte Buchhaltung ins laufende Jahr reicht", () => {
    expect(takeoverCutoff({ ...base, rechtsform: "gmbh", lastVoucherDate: "2026-01-20" }).date).toBe("2025-12-31");
  });
});

describe("takeoverCutoff nach der ersten Übernahme", () => {
  const base = {
    rechtsform: "einzelunternehmen" as const,
    openingDate: null,
    stapelYear: null,
    lastVoucherDate: "2025-11-30",
    firstTakeoverDate: "2025-07-01",
    today: "2026-02-10",
  };

  it("Einzelunternehmen: der Tag vor der ersten Übernahme, fest; ein anderer gewählter Stichtag ist ein Konflikt", () => {
    expect(takeoverCutoff(base)).toEqual({ date: "2025-06-30", bookingDate: "2025-07-01", fixed: expect.stringMatching(/01\.07\.2025 übernommen/) });
    expect(takeoverCutoff({ ...base, requested: "2025-12-31" }).date).toBe("2025-06-30");
    expect(takeoverCutoffConflict("2025-12-31", base)).toMatch(/fest auf dem 30\.06\.2025/);
    expect(takeoverCutoffConflict("2025-06-30", base)).toBeNull();
  });

  it("eine Eröffnung geht vor; GmbH und UG bleiben bei Eröffnung und Stapel", () => {
    const opened = { ...base, openingDate: "2026-01-01" };
    expect(takeoverCutoff(opened).date).toBe("2025-12-31");
    expect(takeoverCutoffConflict("2025-11-30", opened)).toBeNull();
    const gmbh = { ...base, rechtsform: "gmbh" as const, firstTakeoverDate: "2026-01-01" };
    expect(takeoverCutoff({ ...gmbh, requested: "2024-12-31" })).toEqual({ date: "2024-12-31", bookingDate: "2025-01-01", fixed: null });
    expect(takeoverCutoffConflict("2024-12-31", gmbh)).toBeNull();
  });
});

describe("takeoverCutoffIssue", () => {
  it("der Stichtag liegt vor heute", () => {
    expect(takeoverCutoffIssue("2026-02-10", "einzelunternehmen", "2026-02-10", { rechtsform: "einzelunternehmen" }, WIRTSCHAFTSJAHR_KALENDERJAHR)).toMatch(
      /vor heute/,
    );
    expect(takeoverCutoffIssue("2026-02-09", "einzelunternehmen", "2026-02-10", { rechtsform: "einzelunternehmen" }, WIRTSCHAFTSJAHR_KALENDERJAHR)).toBeNull();
  });

  it("GmbH und UG: der Stichtag ist ein 31.12., weil die Eröffnung am 1.1. steht", () => {
    expect(takeoverCutoffIssue("2025-11-30", "gmbh", "2026-02-10", { rechtsform: "gmbh" }, WIRTSCHAFTSJAHR_KALENDERJAHR)).toMatch(/31\. Dezember/);
    expect(takeoverCutoffIssue("2025-12-31", "ug", "2026-02-10", { rechtsform: "ug" }, WIRTSCHAFTSJAHR_KALENDERJAHR)).toBeNull();
  });

  it("kein gültiges Datum", () => {
    expect(takeoverCutoffIssue("2025-02-30", "einzelunternehmen", "2026-02-10", { rechtsform: "einzelunternehmen" }, WIRTSCHAFTSJAHR_KALENDERJAHR)).toMatch(
      /Datum/,
    );
  });
});

describe("GmbH mit Wirtschaftsjahr ab Oktober (#2880)", () => {
  const einstellung = { beginnMonat: 10 };
  const gmbh = {
    rechtsform: "gmbh" as const,
    openingDate: null,
    stapelYear: null,
    lastVoucherDate: null,
    firstTakeoverDate: null,
    today: "2026-11-02",
    einstellung,
  };

  it("Stichtag am Ende des Wirtschaftsjahres, Eröffnung am 1. Oktober", () => {
    expect(takeoverCutoff({ ...gmbh, stapelYear: 2026 })).toEqual({
      date: "2026-09-30",
      bookingDate: "2026-10-01",
      fixed: "Die Eröffnung aus dem DATEV-Stapel 2026 steht am 01.10.2026.",
    });
    // Ohne Stapel: Ende des Vorjahres; am 02.11.2026 läuft das Jahr 2027, das Vorjahr endete am 30.09.2026
    expect(takeoverCutoff({ ...gmbh, lastVoucherDate: "2026-10-20" }).date).toBe("2026-09-30");
    expect(takeoverCutoff({ ...gmbh, lastVoucherDate: "2025-08-31" }).date).toBe("2025-09-30");
  });

  it("ein gewählter Stichtag ist ein 30. September", () => {
    expect(takeoverCutoffIssue("2025-12-31", "gmbh", "2026-11-02", { rechtsform: "gmbh" }, einstellung)).toBe(
      "Bei Bilanzierung ist der Stichtag ein 30. September: Die Eröffnung in Haben steht immer am 1. Oktober.",
    );
    expect(takeoverCutoffIssue("2026-09-30", "gmbh", "2026-11-02", { rechtsform: "gmbh" }, einstellung)).toBeNull();
    // Kalenderjahr: dieselbe Meldung wie bisher
    expect(takeoverCutoffIssue("2025-11-30", "gmbh", "2026-02-10", { rechtsform: "gmbh" }, WIRTSCHAFTSJAHR_KALENDERJAHR)).toBe(
      "Bei Bilanzierung ist der Stichtag ein 31. Dezember: Die Eröffnung in Haben steht immer am 1. Januar.",
    );
  });
});

describe("Bilanzierendes Einzelunternehmen bei der Übernahme (#418)", () => {
  const firma = { rechtsform: "einzelunternehmen" as const, bilanzAbJahr: 2027, bilanzEinstieg: "wechsel" as const };
  const basis = { ...firma, openingDate: null, stapelYear: 2027, lastVoucherDate: null, firstTakeoverDate: null, today: "2028-04-10" };
  it("legt den Stichtag im Bilanzjahr durch den DATEV-Stapel fest", () => {
    expect(takeoverCutoff(basis).fixed).toMatch(/DATEV-Stapel/);
  });
  it("prüft den Beginn in Haben statt das heutige Jahr", () => {
    expect(takeoverCutoffIssue("2026-06-30", firma.rechtsform, basis.today, firma, WIRTSCHAFTSJAHR_KALENDERJAHR)).toBeNull();
    expect(takeoverCutoffIssue("2027-06-30", firma.rechtsform, basis.today, firma, WIRTSCHAFTSJAHR_KALENDERJAHR)).toMatch(/31\. Dezember/);
  });
  it("behält den ersten EÜR-Übernahmestichtag trotz späterem Bilanzwechsel", () => {
    expect(takeoverCutoff({ ...basis, firstTakeoverDate: "2026-07-01" }).date).toBe("2026-06-30");
  });
});

describe("legacySettlement: erledigter Betrag aus Zahlungen und Korrekturen", () => {
  it("Zahlungen einer Richtung zählen ohne Vorzeichen", () => {
    expect(legacySettlement([paid("2025-01-01", -500), paid("2025-01-02", -700)])).toEqual({ mixed: false, settled: 1_200 });
  });

  it("Korrekturen zählen mit Vorzeichen relativ zur Zahlung (Skonto dazu, Mahngebühr ab)", () => {
    expect(legacySettlement([paid("2025-01-01", 11_662), paid("2025-01-01", 238, "cashDiscount")]).settled).toBe(11_900);
    expect(legacySettlement([paid("2025-01-01", 12_400), paid("2025-01-01", -500, "dunningFee")]).settled).toBe(11_900);
  });

  it("Zahlung und Rückbuchung sind gemischt; eine Korrektur gegen die Zahlung nicht", () => {
    expect(legacySettlement([paid("2025-01-01", 1_130), paid("2025-01-15", -173)]).mixed).toBe(true);
    expect(legacySettlement([paid("2025-01-01", 12_400), paid("2025-01-01", -500, "exchangeRateDifference")]).mixed).toBe(false);
  });
});
