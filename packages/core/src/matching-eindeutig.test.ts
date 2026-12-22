import { describe, expect, it } from "vitest";
import { skontoZahlfristen } from "./skonto.ts";
import { eindeutigeRechnungszahlung, suggestMatches, type MatchTransaction, type OpenItem } from "./matching.ts";

const rechnung = (over: Partial<OpenItem> = {}): OpenItem => ({
  type: "invoice",
  id: "r31",
  number: "2026-031",
  date: "2026-09-05",
  dueDate: "2026-09-19",
  open: 59_500,
  partyName: "Nordwerk Software GmbH",
  partyIbans: [],
  ...over,
});

const umsatz = (over: Partial<MatchTransaction> = {}): MatchTransaction => ({
  bookingDate: "2026-10-01",
  amount: 59_500,
  counterpartyName: "NORDWERK SOFTWARE GMBH",
  purpose: "Rechnung 2026-031",
  ...over,
});

/** Wie die Automatik: alle Vorschläge, nicht nur der beste; der Umsatz in Euro, wenn nichts anderes steht */
const eindeutig = (tx: MatchTransaction, items: OpenItem[], currency = "EUR") =>
  eindeutigeRechnungszahlung({ ...tx, currency }, suggestMatches(tx, items, items.length));

describe("eindeutigeRechnungszahlung", () => {
  it("exakter Betrag und Rechnungsnummer im Verwendungszweck, sonst kein Posten: eindeutig", () => {
    expect(eindeutig(umsatz(), [rechnung()])?.item.id).toBe("r31");
  });

  it("eine weitere, größere Rechnung desselben Kunden ohne Nummer im Verwendungszweck stört nicht", () => {
    const andere = rechnung({ id: "r40", number: "2026-040", open: 119_000, partyIbans: ["DE89370400440532013000"] });
    expect(eindeutig(umsatz({ counterpartyIban: "DE89370400440532013000" }), [rechnung(), andere])?.item.id).toBe("r31");
  });

  it("die EndToEndId einer Lastschrift aus Haben zählt wie die Rechnungsnummer", () => {
    const item = rechnung({ references: ["HABEN-LS-20261001-0001"] });
    expect(eindeutig(umsatz({ purpose: "Einzug", endToEndId: "HABEN-LS-20261001-0001" }), [item])?.item.id).toBe("r31");
  });

  it("der eindeutige Verwendungszweck einer Rechnung aus einem Fremdsystem zählt wie die Rechnungsnummer", () => {
    const item = rechnung({ number: "SHOP-1042", paymentReference: "Bestellung 77123456" });
    expect(eindeutig(umsatz({ purpose: "Bestellung 77123456" }), [item])?.item.id).toBe("r31");
  });

  it("ein Umsatz in anderer Währung als die Rechnung: kein Treffer, auch bei gleichem Betrag und ganzer Nummer", () => {
    expect(eindeutig(umsatz(), [rechnung()], "USD")).toBeNull();
    expect(eindeutig(umsatz(), [rechnung({ currency: "EUR" })], "CHF")).toBeNull();
  });

  it("ohne Rechnungsnummer im Verwendungszweck: kein Treffer, auch bei exaktem Betrag, IBAN und Name", () => {
    const item = rechnung({ partyIbans: ["DE89370400440532013000"] });
    expect(eindeutig(umsatz({ purpose: "Danke", counterpartyIban: "DE89370400440532013000" }), [item])).toBeNull();
  });

  it("abweichender Betrag: kein Treffer", () => {
    expect(eindeutig(umsatz({ amount: 59_400 }), [rechnung()])).toBeNull();
    expect(eindeutig(umsatz({ amount: 60_000 }), [rechnung()])).toBeNull();
  });

  it("zwei Rechnungen mit demselben Betrag: kein Treffer, auch wenn nur eine Nummer genannt ist", () => {
    expect(eindeutig(umsatz(), [rechnung(), rechnung({ id: "r32", number: "2026-032" })])).toBeNull();
  });

  it("zwei Rechnungsnummern im Verwendungszweck: kein Treffer", () => {
    const zweite = rechnung({ id: "r32", number: "2026-032", open: 119_000 });
    expect(eindeutig(umsatz({ purpose: "Rechnungen 2026-031 und 2026-032" }), [rechnung(), zweite])).toBeNull();
  });

  it("ein Beleg oder eine Voranmeldung mit demselben Betrag (Erstattung): kein Treffer", () => {
    const beleg: OpenItem = { type: "document", id: "b1", number: "G-17", date: "2026-09-30", open: 59_500, partyName: "Lieferant", partyIbans: [] };
    expect(eindeutig(umsatz(), [rechnung(), beleg])).toBeNull();
  });

  it("Zahlung mit Skonto: kein Treffer", () => {
    const item = rechnung({ skonto: skontoZahlfristen([{ days: 30, percent: 200 }], "2026-09-05", 59_500, null) });
    expect(eindeutig(umsatz({ amount: 58_310 }), [item])).toBeNull();
  });

  it("Rechnung mit offener Korrektur: kein Treffer, auch wenn der volle Betrag kommt", () => {
    const item = rechnung({ openCorrections: [{ id: "k1", number: "2026-033", open: -10_000 }] });
    expect(eindeutig(umsatz(), [item])).toBeNull();
    expect(eindeutig(umsatz({ amount: 49_500 }), [item])).toBeNull();
  });

  it("Rechnung in Fremdwährung: kein Treffer", () => {
    expect(eindeutig(umsatz(), [rechnung({ currency: "USD" })])).toBeNull();
  });

  it("Ausgang: kein Treffer, auch bei einer Erstattung mit Rechnungsnummer", () => {
    expect(eindeutig(umsatz({ amount: -59_500 }), [rechnung({ open: -59_500 })])).toBeNull();
  });

  describe("Rechnungsnummer mit Buchstaben: nur vollständig und für sich stehend", () => {
    const re1001 = rechnung({ number: "RE-1001" });

    it("„Rechnung RE-1001 vom …“: eindeutig", () => {
      expect(eindeutig(umsatz({ purpose: "Rechnung RE-1001 vom 05.09.2026" }), [re1001])?.item.id).toBe("r31");
    });

    it("klein geschrieben und mit Leerzeichen statt Bindestrich: eindeutig", () => {
      expect(eindeutig(umsatz({ purpose: "re 1001" }), [re1001])?.item.id).toBe("r31");
      expect(eindeutig(umsatz({ purpose: "Rg. RE1001" }), [re1001])?.item.id).toBe("r31");
    });

    it("„Ware 1001“ nennt nur die Ziffern: kein Treffer, obwohl der Betrag genau passt", () => {
      expect(eindeutig(umsatz({ purpose: "Ware 1001" }), [re1001])).toBeNull();
    });

    it("die Nummer als Teil einer längeren Folge („XRE-1001“, „RE-10012“): kein Treffer", () => {
      expect(eindeutig(umsatz({ purpose: "Zahlung XRE-1001" }), [re1001])).toBeNull();
      expect(eindeutig(umsatz({ purpose: "Zahlung RE-10012" }), [re1001])).toBeNull();
    });

    it("„Ware 1001“ bleibt ein Vorschlag zum Bestätigen", () => {
      const [vorschlag] = suggestMatches(umsatz({ purpose: "Ware 1001" }), [re1001], 1);
      expect(vorschlag?.item.id).toBe("r31");
    });
  });

  it("ohne Vorschlag: kein Treffer", () => {
    expect(eindeutigeRechnungszahlung({ ...umsatz(), currency: "EUR" }, [])).toBeNull();
  });
});
