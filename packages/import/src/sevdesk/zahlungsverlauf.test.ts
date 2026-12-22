import { describe, expect, it } from "vitest";
import corrections from "../../test-fixtures/sevdesk/buchhaltung-1.0/accounting-correction.json" with { type: "json" };
import logs from "../../test-fixtures/sevdesk/buchhaltung-1.0/statusverlauf.json" with { type: "json" };
import type { SevPaymentItem } from "./map.ts";
import {
  mapSevCorrections,
  mapSevStatusPayments,
  sevAccountingCorrectionSchema,
  sevHistoryItems,
  sevStatusLogSchema,
  type SevCorrection,
  type SevStatusPayment,
} from "./zahlungsverlauf.ts";

const statusPayments = () =>
  mapSevStatusPayments({
    invoice: logs.InvoiceLog.objects.map((l) => sevStatusLogSchema.parse(l)),
    voucher: logs.VoucherLog.objects.map((l) => sevStatusLogSchema.parse(l)),
    creditNote: logs.CreditNoteLog.objects.map((l) => sevStatusLogSchema.parse(l)),
  });

const bank = (sourceId: string, date: string, amount: number, create = `${date}T12:00:00+01:00`): SevPaymentItem => ({
  sourceId,
  transactionId: `tx-${sourceId}`,
  accountId: "501",
  date,
  amount,
  create,
});

describe("Statusverlauf (InvoiceLog, VoucherLog, CreditNoteLog)", () => {
  it("liest die Einzelzahlungen mit Tag und Betrag je Beleg, ohne Statuswechsel ohne Betrag", () => {
    const byVoucher = statusPayments();
    expect(byVoucher.get("invoice/9202")).toEqual([
      expect.objectContaining({ sourceId: "invoicelog/8112", date: "2024-10-02", amount: 50000 }),
      expect.objectContaining({ sourceId: "invoicelog/8113", date: "2024-10-17", amount: 69000 }),
    ]);
    expect(byVoucher.has("creditnote/9301")).toBe(false);
  });

  it("verwirft Zahlungen vor einer aufgehobenen Zuordnung (Status 1000 zurück auf 200)", () => {
    expect(statusPayments().get("invoice/9201")).toEqual([expect.objectContaining({ sourceId: "invoicelog/8105", date: "2024-02-14", amount: 119000 })]);
  });

  it("behält eine Rückzahlung mit negativem Betrag und lässt Einträge über 0 € weg", () => {
    expect(
      statusPayments()
        .get("voucher/9102")!
        .map((p) => p.amount),
    ).toEqual([-173, 1130]);
    expect(
      statusPayments()
        .get("voucher/9104")!
        .map((p) => p.amount),
    ).toEqual([1334]);
  });

  it("verwirft auch Zahlungen, die vor dem Zurücksetzen auf teilweise bezahlt standen", () => {
    const parse = (id: string, from: string, to: string, amount: string | null, create: string) =>
      sevStatusLogSchema.parse({
        id,
        objectName: "InvoiceLog",
        create,
        invoice: { id: "1", objectName: "Invoice" },
        fromStatus: from,
        toStatus: to,
        ammountPayed: amount,
        bookingDate: create,
      });
    const result = mapSevStatusPayments({
      invoice: [
        parse("1", "200", "750", "100", "2025-01-01T10:00:00+01:00"),
        parse("2", "750", "200", null, "2025-01-02T10:00:00+01:00"),
        parse("3", "200", "1000", "119", "2025-01-03T10:00:00+01:00"),
      ],
      voucher: [],
      creditNote: [],
    });
    expect(result.get("invoice/1")!.map((p) => p.sourceId)).toEqual(["invoicelog/3"]);
  });
});

describe("Statusverlauf zum Stand der Archivkopie", () => {
  const entry = (id: string, from: string, to: string, amount: string | null, create: string) =>
    sevStatusLogSchema.parse({
      id,
      objectName: "InvoiceLog",
      create,
      invoice: { id: "1", objectName: "Invoice" },
      fromStatus: from,
      toStatus: to,
      ammountPayed: amount,
      bookingDate: create,
    });
  const logs = [
    entry("1", "200", "750", "50", "2025-01-01T10:00:00+01:00"),
    entry("2", "750", "200", null, "2025-01-03T10:00:00+01:00"),
    entry("3", "200", "750", "60", "2025-01-04T10:00:00+01:00"),
  ];

  it("hebt eine Zahlung nicht auf, wenn die Aufhebung erst nach dem Abruf des Belegs kam", () => {
    const result = mapSevStatusPayments({ invoice: logs, voucher: [], creditNote: [] }, () => "2025-01-02T12:00:00+01:00");
    expect(result.get("invoice/1")!.map((p) => p.sourceId)).toEqual(["invoicelog/1", "invoicelog/3"]);
  });

  it("ohne Abrufzeit gilt der letzte Stand", () => {
    expect(
      mapSevStatusPayments({ invoice: logs, voucher: [], creditNote: [] })
        .get("invoice/1")!
        .map((p) => p.sourceId),
    ).toEqual(["invoicelog/3"]);
  });
});

describe("Korrekturen (AccountingCorrection)", () => {
  const byVoucher = () => mapSevCorrections(corrections.objects.map((c) => sevAccountingCorrectionSchema.parse(c)));

  it("liest Art und Betrag in Cent je Beleg", () => {
    expect(byVoucher().get("voucher/9101")).toEqual([expect.objectContaining({ sourceId: "correction/7001", type: "O", amount: 1 })]);
    expect(byVoucher().get("voucher/9102")).toEqual([expect.objectContaining({ type: "MTC", amount: 0 })]);
  });
});

describe("Zahlungsverlauf eines Belegs", () => {
  const log = (sourceId: string, date: string, amount: number, create = `${date}T12:00:00+01:00`): SevStatusPayment => ({
    sourceId,
    date,
    amount,
    create,
    raw: {},
  });
  const correction = (type: SevCorrection["type"], amount: number, create = "2025-09-19T21:53:21+02:00"): SevCorrection => ({
    sourceId: `correction/${type}`,
    type,
    amount,
    create,
    raw: {},
  });

  it("zählt eine Zahlung aus Statusverlauf und Bankzuordnung einmal (gleicher Tag, gleicher Betrag)", () => {
    const items = sevHistoryItems({
      income: false,
      gross: 31789,
      bank: [bank("8001", "2025-07-31", -31788)],
      status: [log("voucherlog/6101", "2025-07-31", 31788)],
      corrections: [],
    });
    expect(items).toEqual([]);
  });

  it("nimmt eine Zahlung ohne Bankumsatz mit dem Vorzeichen der Zahlungsrichtung auf", () => {
    expect(sevHistoryItems({ income: false, gross: 3808, bank: [], status: [log("voucherlog/6106", "2023-06-12", 3808)], corrections: [] })).toEqual([
      expect.objectContaining({ sourceId: "voucherlog/6106", kind: "payment", date: "2023-06-12", amount: -3808 }),
    ]);
    expect(sevHistoryItems({ income: true, gross: 119000, bank: [], status: [log("invoicelog/1", "2024-01-02", 119000)], corrections: [] })).toEqual([
      expect.objectContaining({ amount: 119000 }),
    ]);
    // Gutschrift an einen Kunden (Einnahme mit negativem Brutto): Geld fließt ab
    expect(sevHistoryItems({ income: true, gross: -5000, bank: [], status: [log("creditnotelog/1", "2024-01-02", 5000)], corrections: [] })).toEqual([
      expect.objectContaining({ amount: -5000 }),
    ]);
  });

  it("ordnet zwei gleiche Zahlungen am selben Tag je einer Bankzuordnung zu", () => {
    const items = sevHistoryItems({
      income: true,
      gross: 476000,
      bank: [bank("a", "2026-08-21", 200000)],
      status: [log("invoicelog/1", "2026-08-21", 200000), log("invoicelog/2", "2026-08-21", 200000)],
      corrections: [],
    });
    expect(items.map((i) => i.sourceId)).toEqual(["invoicelog/2"]);
  });

  it("hält eine Rückzahlung im Statusverlauf nicht für den Bankeingang über denselben Betrag", () => {
    const items = sevHistoryItems({
      income: true,
      gross: 11900,
      bank: [bank("1", "2025-01-02", 11900)],
      status: [log("invoicelog/2", "2025-01-02", -11900), log("invoicelog/1", "2025-01-02", 11900)],
      corrections: [],
    });
    expect(items).toEqual([expect.objectContaining({ sourceId: "invoicelog/2", amount: -11900 })]);
  });

  it("legt die Korrektur „Sonstiges“ (O) auf den Tag der letzten Zahlung, in Richtung der Zahlung", () => {
    const items = sevHistoryItems({
      income: false,
      gross: 31789,
      bank: [bank("8001", "2025-07-31", -31788, "2025-09-19T21:53:20+02:00")],
      status: [],
      corrections: [correction("O", 1)],
    });
    expect(items).toEqual([expect.objectContaining({ sourceId: "correction/O", kind: "O", date: "2025-07-31", amount: -1 })]);
  });

  it("bucht aus MTC, Teilzahlung und Sammelbuchung nichts", () => {
    const items = sevHistoryItems({
      income: true,
      gross: 10000,
      bank: [bank("1", "2025-01-10", 9650)],
      status: [],
      corrections: [correction("MTC", 0), correction("N", 350), correction("-", 350)],
    });
    expect(items).toEqual([]);
  });

  it("Skonto (CB) mindert wie eine Zahlung, Mahngebühr (OF) gegen die Zahlung", () => {
    const cb = sevHistoryItems({
      income: true,
      gross: 11900,
      bank: [bank("1", "2025-03-10", 11662)],
      status: [],
      corrections: [correction("CB", 238, "2025-03-11T08:00:00+01:00")],
    });
    expect(cb).toEqual([expect.objectContaining({ kind: "CB", date: "2025-03-10", amount: 238 })]);
    const of = sevHistoryItems({
      income: true,
      gross: 11900,
      bank: [bank("1", "2025-03-10", 12400)],
      status: [],
      corrections: [correction("OF", 500, "2025-03-11T08:00:00+01:00")],
    });
    expect(of).toEqual([expect.objectContaining({ kind: "OF", amount: -500 })]);
  });

  it("Kursdifferenz (CF) folgt der Differenz: Gewinn gegen, Verlust in Richtung der Zahlung", () => {
    const gain = sevHistoryItems({
      income: true,
      gross: 10000,
      bank: [bank("1", "2025-03-10", 10300)],
      status: [],
      corrections: [correction("CF", 300, "2025-03-11T08:00:00+01:00")],
    });
    expect(gain).toEqual([expect.objectContaining({ kind: "CF", amount: -300 })]);
    const loss = sevHistoryItems({
      income: true,
      gross: 10000,
      bank: [bank("1", "2025-03-10", 9700)],
      status: [],
      corrections: [correction("CF", 300, "2025-03-11T08:00:00+01:00")],
    });
    expect(loss).toEqual([expect.objectContaining({ kind: "CF", amount: 300 })]);
  });

  it("nimmt ohne Zahlung bis zur Korrektur deren Tag", () => {
    const items = sevHistoryItems({ income: true, gross: 1, bank: [], status: [], corrections: [correction("O", 1, "2025-05-02T08:00:00+02:00")] });
    expect(items).toEqual([expect.objectContaining({ date: "2025-05-02", amount: 1 })]);
  });
});
