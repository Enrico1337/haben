import { describe, expect, it } from "vitest";
import { beitragsTeile } from "./euer-beitragsteile.ts";
import { leereEuerAusJournal, type EuerAusJournal } from "./journal-euer.ts";

const beitrag = (): EuerAusJournal => ({
  ...leereEuerAusJournal(true),
  zeilen: { "ausgabe:software": 1_500, personal: 200 },
  bewirtungNichtAbziehbar: 300,
  gewerbesteuerNichtAbziehbar: 50,
  konten: [
    {
      zeile: "ausgabe:software",
      kontenrahmen: "SKR03",
      konto: "4964",
      betrag: 1_000,
      kostenanteile: [
        { kost1: "A", kost2: null, betrag: 600 },
        { kost1: "B", kost2: "X", betrag: 400 },
      ],
    },
    { zeile: "bewirtungNichtAbziehbar", kontenrahmen: "SKR03", konto: "4650", betrag: 100, kostenanteile: [{ kost1: "A", kost2: null, betrag: 100 }] },
  ],
});

describe("beitragsTeile", () => {
  it("teilt die Konten nach Kostenstellen und lässt den Rest je Zeile ohne Konto und Kostenstelle", () => {
    expect(beitragsTeile(beitrag())).toEqual([
      { key: "ausgabe:software", betrag: 600, konto: "4964", kost1: "A", kost2: null },
      { key: "ausgabe:software", betrag: 400, konto: "4964", kost1: "B", kost2: "X" },
      { key: "ausgabe:software", betrag: 500, konto: null, kost1: null, kost2: null },
      { key: "personal", betrag: 200, konto: null, kost1: null, kost2: null },
    ]);
  });

  it("nennt mit mitNichtAbziehbar auch die nicht abziehbaren Teile samt Rest", () => {
    const teile = beitragsTeile(beitrag(), true).filter((t) => t.key.endsWith("NichtAbziehbar"));
    expect(teile).toEqual([
      { key: "bewirtungNichtAbziehbar", betrag: 100, konto: "4650", kost1: "A", kost2: null },
      { key: "bewirtungNichtAbziehbar", betrag: 200, konto: null, kost1: null, kost2: null },
      { key: "gewerbesteuerNichtAbziehbar", betrag: 50, konto: null, kost1: null, kost2: null },
    ]);
  });
});
