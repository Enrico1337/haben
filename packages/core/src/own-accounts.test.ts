import { describe, expect, it } from "vitest";
import { kostenartOf } from "./bwa-kostenart.ts";
import { ebilanzPosition } from "./ebilanz.ts";
import { bereichPosten } from "./hgb.ts";
import { euerZuordnung } from "./journal-euer.ts";
import { GEWST_HINZURECHNUNG_KONTEN, GEWST_HINZURECHNUNG_STANDARDKONTEN, hinzurechnungArt } from "./gewerbesteuer.ts";
import { ledgerManagedAccounts } from "./manual.ts";
import {
  ownAccountNameProblem,
  ownAccountNumberProblem,
  ownAccountNumberReserved,
  ownAccountParents,
  ownAccountProblem,
  reservedAccountNumbers,
  resolveOwnAccount,
} from "./own-accounts.ts";
import { EXPENSE_CATEGORIES, type ExpenseCategory, type Kontenrahmen } from "./posting.ts";

/*
 * Eigene Sachkonten (#270, Stufe 1): ein Aufwandskonto mit eigener Nummer und eigenem Namen, das für Steuer, EÜR und E-Bilanz
 * wie seine Elternkategorie zählt. Regeln für Nummer und Elternkategorie, und die Auflösung auf das Konto der Elternkategorie.
 */

const KR: Kontenrahmen[] = ["SKR03", "SKR04"];
const frei = { SKR03: "4999", SKR04: "6999" } as const;

describe.each(KR)("Elternkategorien (%s)", (kr) => {
  it("sind Aufwand mit Konto in der Aufwandsklasse des Kontenrahmens", () => {
    const klasse = kr === "SKR03" ? "4" : "6";
    for (const kategorie of ownAccountParents(kr)) expect(EXPENSE_CATEGORIES[kategorie][kr].startsWith(klasse), kategorie).toBe(true);
    expect(ownAccountParents(kr)).toContain("software");
    expect(ownAccountParents(kr)).toContain("bewirtung");
  });

  it("lassen Anlagen, Hardware, Einfuhrumsatzsteuer, Wareneinkauf, Fremdleistung, Kontoführung und Kfz-Steuer aus", () => {
    const parents = ownAccountParents(kr) as ExpenseCategory[];
    for (const k of [
      "anlage",
      "hardware",
      "einfuhrumsatzsteuer",
      "wareneinkauf",
      "bezugsnebenkosten",
      "zoelle",
      "fremdleistung",
      "geldverkehr",
      "kfzSteuer",
    ] as const) {
      expect(parents, k).not.toContain(k);
    }
  });
});

describe.each(KR)("Prüfung beim Anlegen (%s)", (kr) => {
  const ok = { kontenrahmen: kr, account: frei[kr], name: "Software: Entwicklung", parentCategory: "software" as const };

  it("nimmt ein freies vierstelliges Konto der Aufwandsklasse", () => {
    expect(ownAccountProblem(ok)).toBeNull();
  });

  it("nimmt Verpackungsmaterial und Ausgangsfrachten als Elternkategorie, nicht aber deren eigene Nummer (#2918)", () => {
    expect(ownAccountParents(kr)).toEqual(expect.arrayContaining(["verpackung", "ausgangsfrachten"]));
    // Unterkonten neben dem Konto der Kategorie: SKR03 4711/4731, SKR04 6711/6741
    const neben = { SKR03: ["4711", "4731"], SKR04: ["6711", "6741"] }[kr];
    expect(ownAccountProblem({ ...ok, account: neben[0]!, name: "Versandkartons", parentCategory: "verpackung" })).toBeNull();
    expect(ownAccountProblem({ ...ok, account: neben[1]!, name: "Paketdienst", parentCategory: "ausgangsfrachten" })).toBeNull();
    const eigene = EXPENSE_CATEGORIES.ausgangsfrachten[kr];
    expect(ownAccountProblem({ ...ok, account: eigene, name: "Paketdienst", parentCategory: "ausgangsfrachten" })).toMatch(/belegt/);
  });

  it("nimmt Entsorgung als Elternkategorie, nicht aber deren eigene Nummer (#3301)", () => {
    expect(ownAccountParents(kr)).toContain("entsorgung");
    // Im DATEV-Kontenrahmen 2026 freie Nummern: Zwischen 4965 und 4969 liegen im SKR03 Unterkonten der Hinzurechnung
    // (§ 8 Nr. 1 d GewStG), SKR04 6858 ist „Veräußerungskosten § 3 Nr. 40 EStG …“
    const neben = { SKR03: "4989", SKR04: "6851" }[kr];
    expect(ownAccountProblem({ ...ok, account: neben, name: "Containerdienst", parentCategory: "entsorgung" })).toBeNull();
    const eigene = EXPENSE_CATEGORIES.entsorgung[kr];
    expect(ownAccountProblem({ ...ok, account: eigene, name: "Containerdienst", parentCategory: "betriebsbedarf" })).toMatch(/belegt/);
  });

  it("verlangt genau vier Ziffern", () => {
    for (const account of ["", "499", "49999", "49a9", " 4999", "4,99"]) expect(ownAccountProblem({ ...ok, account }), account).toMatch(/vier Ziffern/);
  });

  it("verlangt die Aufwandsklasse des Kontenrahmens", () => {
    const falsch = kr === "SKR03" ? "8999" : "4999";
    expect(ownAccountProblem({ ...ok, account: falsch })).toMatch(kr === "SKR03" ? /4000 bis 4999/ : /6000 bis 6999/);
  });

  it("lehnt die Nummer eines Systemkontos ab, auch die der Kategorien selbst", () => {
    for (const nummer of reservedAccountNumbers(kr)) {
      // Unterkonten der Hinzurechnung (#1348) lehnt die Prüfung mit dem Grund ab, dass die Elternkategorie nicht zur Gruppe zählt
      if (nummer[0] === (kr === "SKR03" ? "4" : "6")) expect(ownAccountProblem({ ...ok, account: nummer }), nummer).toMatch(/belegt|Hinzurechnung/);
    }
    expect(ownAccountProblem({ ...ok, account: EXPENSE_CATEGORIES.software[kr] })).toMatch(/belegt/);
  });

  it("verlangt einen Namen und eine zulässige Elternkategorie", () => {
    expect(ownAccountProblem({ ...ok, name: "  " })).toMatch(/Name/);
    expect(ownAccountProblem({ ...ok, name: "x".repeat(81) })).toMatch(/Name/);
    // gezählt wie in der Datenbank: Zeichen, nicht UTF-16-Einheiten
    expect(ownAccountProblem({ ...ok, name: "😀".repeat(41) })).toBeNull();
    expect(ownAccountProblem({ ...ok, parentCategory: "anlage" as never })).toMatch(/Elternkategorie/);
    expect(ownAccountProblem({ ...ok, parentCategory: "gibtsnicht" as never })).toMatch(/Elternkategorie/);
    // Das häusliche Arbeitszimmer führt keine eigenen Konten (ADR arbeitszimmer-eine-kategorie: nur 4288 bzw. 6348)
    expect(ownAccountProblem({ ...ok, parentCategory: "arbeitszimmer" })).toMatch(/Elternkategorie/);
  });

  // Das Formular nennt jeden Fehler an seinem Feld (#2110): Nummer und Name getrennt, die Nummer auch ohne Elternkategorie
  it("trennt die Fehler der Nummer von denen des Namens", () => {
    expect(ownAccountNumberProblem(ok)).toBeNull();
    expect(ownAccountNameProblem("")).toMatch(/Name/);
    expect(ownAccountNumberProblem({ kontenrahmen: kr, account: "49", parentCategory: null })).toMatch(/vier Ziffern/);
    expect(ownAccountNumberProblem({ kontenrahmen: kr, account: EXPENSE_CATEGORIES.software[kr], parentCategory: null })).toMatch(/belegt/);
    // Den Bereich der Kategorie prüft die Nummer erst mit Kategorie
    expect(ownAccountNumberProblem({ kontenrahmen: kr, account: frei[kr], parentCategory: null })).toBeNull();
  });
});

describe("Systemkonten", () => {
  it("enthalten Konten aus allen Bereichen, getrennt nach Kontenrahmen", () => {
    const skr03 = reservedAccountNumbers("SKR03");
    const skr04 = reservedAccountNumbers("SKR04");
    // Bank, Erlöse, Steuer, Lohn, Privat, Gesellschafter, Anlagen, Körperschaftsteuer-Aufwand
    for (const nummer of ["1200", "8400", "1576", "4320", "1800", "0730", "0490", "4964", "4650"]) expect(skr03.has(nummer), `SKR03 ${nummer}`).toBe(true);
    for (const nummer of ["1800", "4400", "1406", "6837", "6640", "2100", "3510"]) expect(skr04.has(nummer), `SKR04 ${nummer}`).toBe(true);
    // Eine SKR04-Nummer wird im SKR03 nicht gesperrt, wenn sie dort nichts bedeutet
    expect(skr03.has("6837")).toBe(false);
  });

  it("enthalten das Konto der Homeoffice-Pauschale und das, auf dem bestehende Pauschalen stehen (#2015)", () => {
    for (const nummer of ["4287", "4288"]) expect(reservedAccountNumbers("SKR03").has(nummer), nummer).toBe(true);
    for (const nummer of ["6347", "6348"]) expect(reservedAccountNumbers("SKR04").has(nummer), nummer).toBe(true);
  });
});

describe("Auflösung", () => {
  const eigene = new Map<string, ExpenseCategory>([
    ["4999", "software"],
    ["6999", "bewirtung"],
  ]);

  it("gibt für ein eigenes Konto das Konto seiner Elternkategorie", () => {
    expect(resolveOwnAccount("SKR03", "4999", eigene)).toBe("4964");
    expect(resolveOwnAccount("SKR04", "6999", eigene)).toBe("6640");
  });

  it("lässt jedes andere Konto unverändert", () => {
    expect(resolveOwnAccount("SKR03", "4964", eigene)).toBe("4964");
    expect(resolveOwnAccount("SKR03", "1200", eigene)).toBe("1200");
    expect(resolveOwnAccount("SKR03", "4999", new Map())).toBe("4999");
  });
});

describe.each(KR)("Systemkonten, ausdrücklich aufgezählt (%s, #270)", (kr) => {
  it("sperrt die Standardkonten der Gewerbesteuer-Hinzurechnung: ein eigenes Konto dort nähme ihnen die Hinzurechnung", () => {
    const konten = Object.values(GEWST_HINZURECHNUNG_STANDARDKONTEN[kr]).flat();
    expect(konten.length).toBeGreaterThan(8);
    for (const nummer of konten) expect(reservedAccountNumbers(kr).has(nummer), nummer).toBe(true);
  });

  it("sperrt jedes Konto, das das Hauptbuch selbst bebucht (Bank, Kasse, Forderungen, Verbindlichkeiten, Steuer, Anlagen)", () => {
    for (const nummer of ledgerManagedAccounts(kr).keys()) expect(reservedAccountNumbers(kr).has(nummer), nummer).toBe(true);
  });
});

describe("Gesperrte Nummer wie das Konto der Elternkategorie (#2363)", () => {
  const anlegen = (kontenrahmen: Kontenrahmen, account: string, parentCategory: ExpenseCategory) =>
    ownAccountProblem({ kontenrahmen, account, name: "Leasing Maschinen", parentCategory });

  it.each([
    ["SKR03", "4810"],
    ["SKR04", "6498"],
  ] as const)("%s: Mietleasing für technische Anlagen und Maschinen (%s) geht unter Leasing für Geräte", (kr, nummer) => {
    expect(reservedAccountNumbers(kr).has(nummer)).toBe(true);
    expect(anlegen(kr, nummer, "geraeteLeasing")).toBeNull();
    // Hinzurechnung und E-Bilanz bleiben nach der Auflösung auf das Konto der Kategorie gleich
    const aufgeloest = resolveOwnAccount(kr, nummer, new Map([[nummer, "geraeteLeasing"]]));
    expect(aufgeloest).toBe(EXPENSE_CATEGORIES.geraeteLeasing[kr]);
    expect(ebilanzPosition(kr, aufgeloest, 1)).toBe(ebilanzPosition(kr, nummer, 1));
    expect(GEWST_HINZURECHNUNG_KONTEN[kr].beweglich).toEqual(expect.arrayContaining([nummer, aufgeloest]));
  });

  it.each([
    ["SKR03", "4960"],
    ["SKR04", "6835"],
  ] as const)("%s: Miete beweglicher Wirtschaftsgüter (%s) geht nicht unter Leasing für Geräte, die E-Bilanz führt sie unter Miete", (kr, nummer) => {
    expect(ebilanzPosition(kr, nummer, 1)).not.toBe(ebilanzPosition(kr, EXPENSE_CATEGORIES.geraeteLeasing[kr], 1));
    expect(anlegen(kr, nummer, "geraeteLeasing")).toMatch(/belegt/);
  });

  it.each(KR)("%s: unter einer anderen Elternkategorie, ohne Elternkategorie und als Konto der Kategorie selbst bleibt sie gesperrt", (kr) => {
    const nummer = kr === "SKR03" ? "4810" : "6498";
    expect(anlegen(kr, nummer, "sonstiges")).toMatch(/zählt im DATEV-Kontenrahmen zur Hinzurechnung/);
    // Gruppe und E-Bilanz wie Kfz-Leasing, in der BWA aber nicht bei den Fahrzeugkosten
    expect(anlegen(kr, nummer, "kfzLeasing")).toMatch(/belegt/);
    expect(ownAccountNumberProblem({ kontenrahmen: kr, account: nummer, parentCategory: null })).toMatch(/belegt/);
    expect(anlegen(kr, EXPENSE_CATEGORIES.geraeteLeasing[kr], "geraeteLeasing")).toMatch(/belegt/);
    expect(ownAccountNumberReserved(kr, nummer, "gibtsnicht" as ExpenseCategory)).toBe(true);
  });

  it.each([
    ["SKR03", "4550"],
    ["SKR04", "6550"],
  ] as const)("%s: Garagenmiete (%s) zählt in der BWA bei den Fahrzeugkosten und geht nicht unter Miete für Geschäftsräume", (kr, nummer) => {
    expect(GEWST_HINZURECHNUNG_KONTEN[kr].unbeweglich).toEqual(expect.arrayContaining([nummer, EXPENSE_CATEGORIES.miete[kr]]));
    expect(anlegen(kr, nummer, "miete")).toMatch(/belegt/);
  });

  it.each(KR)("%s: frei wird nur eine Nummer, die Haben weder bebucht noch im Hauptbuch führt, in Gruppe, Position und Kostenart wie die Kategorie", (kr) => {
    const klasse = kr === "SKR03" ? "4" : "6";
    for (const parent of ownAccountParents(kr)) {
      const konto = EXPENSE_CATEGORIES[parent][kr];
      for (const nummer of reservedAccountNumbers(kr)) {
        if (!nummer.startsWith(klasse) || ownAccountNumberReserved(kr, nummer, parent)) continue;
        expect(ledgerManagedAccounts(kr).has(nummer), nummer).toBe(false);
        expect(
          Object.values(EXPENSE_CATEGORIES).some((k) => k[kr] === nummer),
          nummer,
        ).toBe(false);
        const gruppe = Object.entries(GEWST_HINZURECHNUNG_KONTEN[kr]).find(([, konten]) => konten.includes(nummer))?.[0];
        expect(gruppe, `${parent} ${nummer}`).toBeDefined();
        expect(GEWST_HINZURECHNUNG_KONTEN[kr][gruppe!], `${parent} ${nummer}`).toContain(konto);
        expect(ebilanzPosition(kr, nummer, 1), `${parent} ${nummer}`).toBe(ebilanzPosition(kr, konto, 1));
        expect(kostenartOf(kr, nummer), `${parent} ${nummer}`).toBe(kostenartOf(kr, konto));
      }
    }
  });
});

describe.each(KR)("Wirkung der Auflösung auf EÜR und E-Bilanz (%s, #270)", (kr) => {
  const eigenes = frei[kr];
  const eigene = new Map<string, ExpenseCategory>([[eigenes, "software"]]);
  const software = EXPENSE_CATEGORIES.software[kr];

  it("ohne Auflösung fiele ein eigenes Konto aus der EÜR; aufgelöst zählt es wie die Kategorie, in EÜR und E-Bilanz", () => {
    expect(euerZuordnung(kr, eigenes)).toBeNull();
    const aufgeloest = resolveOwnAccount(kr, eigenes, eigene);
    expect(aufgeloest).toBe(software);
    expect(euerZuordnung(kr, aufgeloest)).toBe("ausgabe:software");
    expect(euerZuordnung(kr, aufgeloest)).toBe(euerZuordnung(kr, software));
    expect(ebilanzPosition(kr, aufgeloest, 1)).toBe(ebilanzPosition(kr, software, 1));
    expect(ebilanzPosition(kr, software, 1)).not.toBeNull();
  });

  it("eine unbekannte Elternkategorie (entfernt oder umbenannt) bricht nicht ab, das Konto bleibt, wie es ist", () => {
    expect(resolveOwnAccount(kr, eigenes, new Map([[eigenes, "gibtsnicht" as ExpenseCategory]]))).toBe(eigenes);
  });
});

describe.each(KR)("Bereich der Elternkategorie (%s, #270)", (kr) => {
  const klasse = kr === "SKR03" ? "4" : "6";
  const frei = (account: string) => !reservedAccountNumbers(kr).has(account);
  const nummern = Array.from({ length: 1000 }, (_, i) => `${klasse}${String(i).padStart(3, "0")}`).filter(frei);
  const gleich = (a: [string, string | undefined] | null, b: [string, string | undefined] | null) => a !== null && b !== null && a[0] === b[0] && a[1] === b[1];

  it.each(ownAccountParents(kr))(
    "%s: eine freie Nummer im selben Bereich geht, eine in der Aufwandsklasse, aber in einem anderen Bereich, wird abgelehnt",
    (parent) => {
      const bereich = bereichPosten(kr, EXPENSE_CATEGORIES[parent][kr]);
      const passend = nummern.find((n) => gleich(bereichPosten(kr, n), bereich));
      const anders = nummern.find((n) => !gleich(bereichPosten(kr, n), bereich));
      expect(passend, `freie Nummer im Bereich von ${parent}`).toBeDefined();
      expect(ownAccountProblem({ kontenrahmen: kr, account: passend!, name: "Test", parentCategory: parent })).toBeNull();
      expect(anders, `freie Nummer außerhalb des Bereichs von ${parent}`).toBeDefined();
      expect(ownAccountProblem({ kontenrahmen: kr, account: anders!, name: "Test", parentCategory: parent })).toMatch(/Bereich/);
    },
  );

  it("das Beispiel des Maintainers: ein Konto mit Elternkategorie Software im Bereich Personalaufwand wird abgelehnt", () => {
    const personal = nummern.find((n) => bereichPosten(kr, n)?.[0] === "personalaufwand");
    expect(personal).toBeDefined();
    expect(ownAccountProblem({ kontenrahmen: kr, account: personal!, name: "Software", parentCategory: "software" })).toMatch(/Bereich/);
    // und umgekehrt: Berufsgenossenschaft gehört in den Personalaufwand
    expect(ownAccountProblem({ kontenrahmen: kr, account: personal!, name: "BG", parentCategory: "berufsgenossenschaft" })).toBeNull();
  });
});

describe("Unterkonten der Gewerbesteuer-Hinzurechnung (#1348)", () => {
  const anlegen = (kontenrahmen: Kontenrahmen, account: string, parentCategory: ExpenseCategory) =>
    ownAccountProblem({ kontenrahmen, account, name: "Leasing Transporter", parentCategory });

  it.each([
    ["SKR03", "4571"],
    ["SKR04", "6561"],
  ] as const)("%s: %s unter „Kfz: Laden, Tanken, Wartung“ abgelehnt, mit Gruppe und Elternkategorie im Grund", (kr, nummer) => {
    expect(hinzurechnungArt(kr, nummer)).toBe("beweglich");
    expect(anlegen(kr, nummer, "kfzBetrieb")).toBe(
      `Das Konto ${nummer} zählt im DATEV-Kontenrahmen zur Hinzurechnung bei der Gewerbesteuer (Miete, Pacht und Leasing beweglicher Wirtschaftsgüter (§ 8 Nr. 1 d)), die Elternkategorie ${EXPENSE_CATEGORIES.kfzBetrieb.label} (${EXPENSE_CATEGORIES.kfzBetrieb[kr]}) nicht dorthin. Wähle eine Elternkategorie aus derselben Gruppe oder eine andere Nummer.`,
    );
  });

  it.each([
    ["SKR03", "4571"],
    ["SKR04", "6561"],
  ] as const)("%s: %s unter „Kfz: Leasing“ geht, etwa ein Konto je Fahrzeug, und zählt wie das Standardkonto", (kr, nummer) => {
    expect(anlegen(kr, nummer, "kfzLeasing")).toBeNull();
    const aufgeloest = resolveOwnAccount(kr, nummer, new Map([[nummer, "kfzLeasing"]]));
    expect(hinzurechnungArt(kr, aufgeloest)).toBe(hinzurechnungArt(kr, nummer));
    expect(ebilanzPosition(kr, aufgeloest, 1)).toBe(ebilanzPosition(kr, nummer, 1));
  });

  // Tristan im Issue: nur ablehnen, wenn die Elternkategorie nicht zur selben Gruppe gehört; E-Bilanz und Kostenart prüft die
  // Regel aus #2363 nur für die Standardkonten, die Haben kennt
  it.each([
    ["SKR03", "4216"],
    ["SKR03", "4551"],
    ["SKR04", "6551"],
  ] as const)("%s: %s unter „Miete“ geht, dieselbe Gruppe der Hinzurechnung", (kr, nummer) => {
    expect(anlegen(kr, nummer, "miete")).toBeNull();
    expect(ownAccountNumberProblem({ kontenrahmen: kr, account: nummer, parentCategory: null })).toBeNull();
  });

  it.each([
    ["SKR03", "4575", "4580"],
    ["SKR04", "6565", "6570"],
  ] as const)("%s: das nächste Standardkonto beendet den Bereich", (kr, elektro, danach) => {
    expect(hinzurechnungArt(kr, elektro)).toBe("elektro");
    expect(hinzurechnungArt(kr, danach)).toBeUndefined();
  });
});
