import { describe, expect, it } from "vitest";
import {
  amazonAusgleichMarktplatz,
  amazonAusgleichMatcher,
  eindeutigeGegenbuchung,
  findTransferCounterpart,
  freieGegenbuchungFehler,
  providerMatcher,
  suggestDirectBooking,
  type OwnAccount,
} from "./matching.ts";

const business: OwnAccount = { id: "g", name: "Geschäftskonto", iban: "DE02100100100006820101", purpose: "geschaeft" };
const tax: OwnAccount = { id: "s", name: "Steuerkonto", iban: "DE12120300001234567890", purpose: "steuer" };
const savings: OwnAccount = { id: "r", name: "Rücklagen", iban: "DE89370400440532013000", purpose: "ruecklage" };
const personal: OwnAccount = { id: "p", name: "Privat", iban: "DE75512108001245126199", purpose: "privat" };
const all = [business, tax, savings, personal];

const tx = (over: Partial<{ amount: number; counterpartyName: string; counterpartyIban: string | null; purpose: string }>) => ({
  bookingDate: "2026-10-01",
  amount: -60_000,
  counterpartyName: "",
  counterpartyIban: null,
  purpose: "",
  ...over,
});

describe("suggestDirectBooking", () => {
  it("Überweisung auf ein eigenes Konto ist Geldtransit, auch mit Leerzeichen in der IBAN", () => {
    expect(suggestDirectBooking(tx({ counterpartyIban: "DE12 1203 0000 1234 5678 90" }), business, all)).toEqual({
      kind: "geldtransit",
      reasons: ["Gegenkonto ist dein Konto Steuerkonto"],
      counterAccountId: "s",
    });
    expect(suggestDirectBooking(tx({ amount: 100_000, counterpartyIban: business.iban }), savings, all)?.kind).toBe("geldtransit");
  });

  it("Überweisung auf das Privatkonto ist Privatentnahme, nicht Geldtransit", () => {
    expect(suggestDirectBooking(tx({ counterpartyIban: personal.iban }), business, all)).toEqual({
      kind: "privat",
      reasons: ["Gegenkonto ist dein Privatkonto Privat"],
    });
  });

  it("Finanzamt auf dem Steuerkonto: Lastschrift und Erstattung als Umsatzsteuer", () => {
    expect(suggestDirectBooking(tx({ counterpartyName: "Finanzamt Regensburg", purpose: "USt 09.26 StNr 244/123/45678" }), tax, all)).toEqual({
      kind: "ustVorauszahlung",
      reasons: ["Lastschrift des Finanzamts auf dem Steuerkonto"],
    });
    expect(
      suggestDirectBooking(tx({ amount: 12_000, counterpartyName: "Landeshauptkasse Bayern", purpose: "Erstattung Umsatzsteuer 08/2026" }), tax, all)?.reasons,
    ).toEqual(["Erstattung des Finanzamts auf das Steuerkonto"]);
  });

  it("Sondervorauszahlung des Finanzamts: eigenes Konto 1/11 (SKR03 1781, SKR04 3830), nicht die laufende Vorauszahlung", () => {
    for (const purpose of ["Umsatzsteuer-Sondervorauszahlung 2026 StNr 244/123/45678", "USt-SVZ 2026", "USt 1/11 2026"]) {
      expect(suggestDirectBooking(tx({ counterpartyName: "Finanzamt Regensburg", purpose }), tax, all)?.kind, purpose).toBe("sondervorauszahlung");
    }
  });

  it("Sondervorauszahlung: der Grund nennt keine Richtung, denn auch eine Erstattung ist möglich (#3029)", () => {
    for (const amount of [-400_000, 400_000]) {
      expect(suggestDirectBooking(tx({ amount, counterpartyName: "Finanzamt Regensburg", purpose: "USt-SVZ 2026" }), tax, all)?.reasons).toEqual([
        "Der Verwendungszweck nennt die Sondervorauszahlung",
      ]);
    }
  });

  it("Einkommensteuer oder unklarer Zweck auf dem Steuerkonto: kein Umsatzsteuer-Vorschlag", () => {
    expect(
      suggestDirectBooking(tx({ counterpartyName: "Finanzamt Regensburg", purpose: "ESt-Vorauszahlung III/2026 StNr 244/123/45678" }), tax, all),
    ).toBeNull();
    expect(suggestDirectBooking(tx({ counterpartyName: "Finanzamt Regensburg", purpose: "USt und ESt 2025" }), tax, all)).toBeNull();
    expect(suggestDirectBooking(tx({ counterpartyName: "Finanzamt Regensburg", purpose: "StNr 244/123/45678" }), tax, all)).toBeNull();
  });

  it("Finanzamt auf dem Geschäftskonto bleibt ohne Vorschlag (kann auch Einkommensteuer sein)", () => {
    expect(suggestDirectBooking(tx({ counterpartyName: "Finanzamt Regensburg", purpose: "USt 09.26" }), business, all)).toBeNull();
  });

  it("die eigene IBAN des Kontos selbst zählt nicht als Gegenkonto", () => {
    expect(suggestDirectBooking(tx({ counterpartyIban: business.iban }), business, all)).toBeNull();
  });
});

describe("findTransferCounterpart", () => {
  const source = "DE02 1001 0010 0006 8201 01";
  const candidates = [
    { id: "a", bookingDate: "2026-10-05", amount: 60_000, open: 60_000, counterpartyIban: "DE02100100100006820101" },
    { id: "b", bookingDate: "2026-10-02", amount: 60_000, open: 60_000, counterpartyIban: "DE02100100100006820101" },
    { id: "c", bookingDate: "2026-10-01", amount: 60_000, open: 0, counterpartyIban: "DE02100100100006820101" },
    { id: "d", bookingDate: "2026-10-01", amount: 59_999, open: 59_999, counterpartyIban: "DE02100100100006820101" },
    // Erstattung des Finanzamts über denselben Betrag am selben Tag: kein Geldtransit
    { id: "e", bookingDate: "2026-10-01", amount: 60_000, open: 60_000, counterpartyIban: "DE76750000000075001007" },
    { id: "f", bookingDate: "2026-10-01", amount: 60_000, open: 60_000, counterpartyIban: null },
  ];

  it("nimmt die zeitlich nächste ganz offene Gegenbuchung, deren Gegenkonto das Ausgangskonto ist", () => {
    expect(findTransferCounterpart({ bookingDate: "2026-10-01", amount: -60_000 }, source, candidates)?.id).toBe("b");
  });

  it("ohne Treffer mit IBAN eine Gegenbuchung ohne Gegen-IBAN, nie eine fremde Zahlung", () => {
    expect(
      findTransferCounterpart(
        { bookingDate: "2026-10-01", amount: -60_000 },
        source,
        candidates.filter((c) => c.id === "e" || c.id === "f"),
      )?.id,
    ).toBe("f");
    expect(
      findTransferCounterpart(
        { bookingDate: "2026-10-01", amount: -60_000 },
        source,
        candidates.filter((c) => c.id === "e"),
      ),
    ).toBeNull();
  });

  it("nichts innerhalb von fünf Tagen: kein Treffer", () => {
    expect(findTransferCounterpart({ bookingDate: "2026-10-20", amount: -60_000 }, source, candidates)).toBeNull();
  });
});

describe("Zahlungsdienstleister", () => {
  const paypal: OwnAccount = { id: "pp", name: "PayPal", iban: null, purpose: "zahlungsdienstleister", provider: "paypal" };
  const accounts = [...all, paypal];

  it("Auszahlung im Export des Dienstleisters ist Geldtransit, eine Zahlung an einen Händler nicht", () => {
    expect(suggestDirectBooking(tx({ counterpartyName: "DKB", purpose: "Allgemeine Abbuchung · 4WD" }), paypal, accounts)?.kind).toBe("geldtransit");
    expect(suggestDirectBooking(tx({ counterpartyName: "Händler GmbH", purpose: "Express-Zahlung gesendet · 5XY" }), paypal, accounts)).toBeNull();
  });

  it("Amazon: Ausgleich gegen einen anderen Marktplatz ist Geldtransit zum Konto dieses Marktplatzes (#2565)", () => {
    const de: OwnAccount = { id: "az-de", name: "Amazon DE", iban: null, purpose: "zahlungsdienstleister", provider: "amazon", marketplace: "Amazon.de" };
    const fr: OwnAccount = { id: "az-fr", name: "Amazon FR", iban: null, purpose: "zahlungsdienstleister", provider: "amazon", marketplace: "Amazon.fr" };
    expect(
      suggestDirectBooking(tx({ amount: 119, counterpartyName: "Amazon", purpose: "Ausgleich gegen Amazon.de · Cross-Account Debt Adjustment for DE" }), fr, [
        ...all,
        de,
        fr,
      ]),
    ).toEqual({
      kind: "geldtransit",
      reasons: ["Ausgleich gegen Amazon DE"],
      counterAccountId: "az-de",
    });
    // Ohne Konto für diesen Marktplatz bleibt es offen
    expect(
      suggestDirectBooking(tx({ amount: 119, counterpartyName: "Amazon", purpose: "Ausgleich gegen Amazon.se · Cross-Account Debt Adjustment for SE" }), fr, [
        ...all,
        de,
        fr,
      ]),
    ).toBeNull();
  });

  it("amazonAusgleichMarktplatz und amazonAusgleichMatcher erkennen nur echte Marktplatzausgleiche (#3659)", () => {
    expect(amazonAusgleichMarktplatz("Ausgleich gegen Amazon.de · Cross-Account Debt Adjustment for DE")).toBe("Amazon.de");
    expect(amazonAusgleichMarktplatz("Ausgleich gegen Amazon.co.uk · Cross-Account Debt Adjustment against UK")).toBe("Amazon.co.uk");
    expect(amazonAusgleichMarktplatz("Ausgleich gegen Amazon.com.be · Cross-Account Debt Adjustment for BE")).toBe("Amazon.com.be");
    expect(amazonAusgleichMarktplatz("Verkauf · Bestellung 999-1")).toBeNull();
    expect(amazonAusgleichMarktplatz(null)).toBeNull();
    expect(amazonAusgleichMarktplatz(undefined)).toBeNull();

    const matcher = amazonAusgleichMatcher("Amazon.de");
    expect(matcher).not.toBeNull();
    expect(amazonAusgleichMatcher(null)).toBeNull();
    const verkauf = { id: "v", bookingDate: "2026-09-21", amount: -2136, open: -2136, counterpartyName: "Amazon", purpose: "Verkauf · Bestellung 999-1" };
    const ausgleich = {
      id: "a",
      bookingDate: "2026-09-22",
      amount: -2136,
      open: -2136,
      counterpartyName: "Amazon",
      purpose: "Ausgleich gegen Amazon.de · Cross-Account Debt Adjustment for DE",
    };
    // Ein normaler Verkauf auf dem Ziel-Amazon-Konto darf nicht als Gegenbuchung gewählt werden
    expect(findTransferCounterpart({ bookingDate: "2026-09-21", amount: 2136 }, null, [verkauf], matcher, true)).toBeNull();
    // Auch wenn der Verkauf zeitlich näher liegt, gewinnt der echte Ausgleich
    expect(findTransferCounterpart({ bookingDate: "2026-09-21", amount: 2136 }, null, [verkauf, ausgleich], matcher, true)?.id).toBe("a");
  });

  it("auf der Bank: Gegenpartei PayPal ist Geldtransit nur mit Gegenbuchung", () => {
    expect(suggestDirectBooking(tx({ amount: 466_450, counterpartyName: "PayPal Europe S.a.r.l. et Cie S.C.A" }), business, accounts)).toEqual({
      kind: "geldtransit",
      reasons: ["Gegenpartei ist dein Zahlungsdienstleister PayPal"],
      counterAccountId: "pp",
      requiresCounterpart: true,
    });
  });

  it("Gegenbuchung auf der Bank über den Namen des Dienstleisters, wenn das Ausgangskonto keine IBAN hat", () => {
    const candidates = [
      { id: "x", bookingDate: "2026-10-06", amount: 466_450, open: 466_450, counterpartyIban: "LU89751000135104200E", counterpartyName: "PayPal Europe" },
      { id: "y", bookingDate: "2026-10-05", amount: 466_450, open: 466_450, counterpartyIban: "DE02100100100006820101", counterpartyName: "Kunde" },
    ];
    expect(findTransferCounterpart({ bookingDate: "2026-10-05", amount: -466_450 }, null, candidates, providerMatcher(paypal))?.id).toBe("x");
  });

  it("Lastschrift von PayPal auf der Bank: Gegenstück ist die Bankgutschrift im PayPal-Konto, ohne IBAN und Namen (#2025)", () => {
    const lastschrift = { ...tx({ amount: -699, counterpartyName: "PayPal Europe S.a.r.l. et Cie S.C.A" }), bookingDate: "2026-02-14" };
    expect(suggestDirectBooking(lastschrift, business, accounts)).toMatchObject({ kind: "geldtransit", counterAccountId: "pp", requiresCounterpart: true });
    const gutschrift = { id: "g", bookingDate: "2026-02-12", amount: 699, open: 699, counterpartyIban: null, counterpartyName: "" };
    expect(findTransferCounterpart(lastschrift, business.iban, [gutschrift])?.id).toBe("g");
    expect(findTransferCounterpart(lastschrift, business.iban, [])).toBeNull();
  });

  describe("App Store: Auszahlung am Verwendungszweck, auch vom Absender „Apple Inc“ (#1628)", () => {
    const appstore: OwnAccount = { id: "as", name: "App Store", iban: null, purpose: "zahlungsdienstleister", provider: "appstore" };
    const proceeds = "CCI : 0300000003,PURP:DEVELOPER PROCEEDS,APPLE";

    it("auf der Bank: Geldtransit mit Gegenbuchung, eine andere Zahlung von „Apple Inc“ nicht", () => {
      for (const counterpartyName of ["APPLE DISTRIBUTION INTL LTD 062", "Apple Inc"]) {
        expect(suggestDirectBooking(tx({ amount: 40_000, counterpartyName, purpose: proceeds }), business, [...all, appstore]), counterpartyName).toMatchObject(
          {
            kind: "geldtransit",
            counterAccountId: "as",
            requiresCounterpart: true,
          },
        );
      }
      expect(
        suggestDirectBooking(tx({ amount: 40_000, counterpartyName: "Apple Inc", purpose: "Erstattung Bestellung W000000001" }), business, [...all, appstore]),
      ).toBeNull();
    });

    it("Gegenbuchung auf der Bank über den Verwendungszweck", () => {
      const candidate = { bookingDate: "2026-10-06", amount: 40_000, open: 40_000, counterpartyIban: "GB33BUKB20201555555555", counterpartyName: "Apple Inc" };
      const candidates = [
        { ...candidate, id: "erstattung", purpose: "Erstattung Bestellung W000000001" },
        { ...candidate, id: "auszahlung", bookingDate: "2026-10-07", purpose: proceeds },
      ];
      expect(findTransferCounterpart({ bookingDate: "2026-10-05", amount: -40_000 }, null, candidates, providerMatcher(appstore))?.id).toBe("auszahlung");
    });

    it("der Verwendungszweck gilt nur für den App Store", () => {
      expect(providerMatcher(paypal)!({ counterpartyName: "Apple Inc", purpose: proceeds })).toBe(false);
      expect(providerMatcher({ provider: "sonstige" })).toBeNull();
    });
  });
});

describe("eindeutigeGegenbuchung", () => {
  const ibans: Record<string, string> = { g: business.iban!, s: tax.iban! };
  const ibanVon = (id: string) => ibans[id];
  const seite = (id: string, konto: string, over: Partial<{ amount: number; bookingDate: string; open: number; counterpartyIban: string | null }> = {}) => {
    const amount = over.amount ?? 60_000;
    return { id, bankAccountId: konto, bookingDate: "2026-10-01", amount, open: amount, counterpartyIban: konto === "g" ? tax.iban! : business.iban!, ...over };
  };
  const aus = seite("aus", "g", { amount: -60_000 });
  const ein = seite("ein", "s");

  it("genau eine Gegenbuchung, die auf das Ausgangskonto zeigt, ist eindeutig, von beiden Seiten", () => {
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, ein])?.id).toBe("ein");
    expect(eindeutigeGegenbuchung(ein, ibanVon, [aus, ein])?.id).toBe("aus");
  });

  it("zwei passende Gegenbuchungen: keine ist eindeutig", () => {
    const zweite = seite("ein2", "s", { bookingDate: "2026-10-03" });
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, ein, zweite])).toBeNull();
  });

  it("ein zweiter gleicher Ausgang auf dem Ausgangskonto macht die Gegenbuchung mehrdeutig", () => {
    const zweiter = seite("aus2", "g", { amount: -60_000, bookingDate: "2026-10-02" });
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, zweiter, ein])).toBeNull();
    expect(eindeutigeGegenbuchung(ein, ibanVon, [aus, zweiter, ein])).toBeNull();
  });

  it("fünf Tage reichen, sechs nicht; teilweise zugeordnet zählt nicht", () => {
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, seite("ein", "s", { bookingDate: "2026-10-06" })])?.id).toBe("ein");
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, seite("ein", "s", { bookingDate: "2026-10-07" })])).toBeNull();
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, seite("ein", "s", { open: 10_000 })])).toBeNull();
  });

  it("eine Seite nennt ein anderes Gegenkonto oder keine nennt eins: nicht eindeutig", () => {
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, seite("ein", "s", { counterpartyIban: "DE76750000000075001007" })])).toBeNull();
    const ohne = (id: string, k: string, a: number) => seite(id, k, { amount: a, counterpartyIban: null });
    expect(eindeutigeGegenbuchung(ohne("a", "g", -60_000), ibanVon, [ohne("a", "g", -60_000), ohne("b", "s", 60_000)])).toBeNull();
    // Eine Seite ohne Gegen-IBAN genügt, wenn die andere das Konto nennt
    expect(eindeutigeGegenbuchung(aus, ibanVon, [aus, seite("ein", "s", { counterpartyIban: null })])?.id).toBe("ein");
  });
});

describe("freieGegenbuchungFehler (#2094)", () => {
  const seite = (over: Partial<Parameters<typeof freieGegenbuchungFehler>[0]> = {}) => ({
    bankAccountId: "g",
    bookingDate: "2026-02-05",
    amount: -100_000,
    open: -100_000,
    dienstleister: false,
    ...over,
  });
  const gegen = (over: Partial<Parameters<typeof freieGegenbuchungFehler>[0]> = {}) =>
    seite({ bankAccountId: "x", amount: 100_000, open: 100_000, dienstleister: true, ...over });

  it("Bank und Dienstleister, sowie zwei Dienstleister: gleicher Betrag, fünf Tage, ganz offen", () => {
    expect(freieGegenbuchungFehler(seite(), gegen())).toBeNull();
    expect(freieGegenbuchungFehler(gegen(), seite({ dienstleister: true, bankAccountId: "y" }))).toBeNull();
    expect(freieGegenbuchungFehler(seite(), gegen({ bookingDate: "2026-02-10" }))).toBeNull();
  });

  it("lehnt ab: gleiches Konto, anderer Betrag, gleiches Vorzeichen, mehr als fünf Tage, nicht ganz offen, zwei Bankkonten", () => {
    expect(freieGegenbuchungFehler(seite(), gegen({ bankAccountId: "g" }))).toMatch(/verschiedene Konten/);
    expect(freieGegenbuchungFehler(seite(), gegen({ amount: 99_999, open: 99_999 }))).toMatch(/Betrag/);
    expect(freieGegenbuchungFehler(seite(), gegen({ amount: -100_000, open: -100_000 }))).toMatch(/Betrag/);
    expect(freieGegenbuchungFehler(seite({ amount: 0, open: 0 }), gegen({ amount: 0, open: 0 }))).toMatch(/Betrag/);
    expect(freieGegenbuchungFehler(seite(), gegen({ bookingDate: "2026-02-11" }))).toMatch(/fünf Tage/);
    expect(freieGegenbuchungFehler(seite(), gegen({ open: 40_000 }))).toMatch(/ganz offen/);
    expect(freieGegenbuchungFehler(seite({ open: 0 }), gegen())).toMatch(/ganz offen/);
    expect(freieGegenbuchungFehler(seite(), gegen({ dienstleister: false }))).toMatch(/Zahlungsdienstleister/);
  });
});
