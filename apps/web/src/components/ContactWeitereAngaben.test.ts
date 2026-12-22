import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Contact, ContactInput } from "../server/modules/stammdaten/index.ts";
import { steuerVorgabeGruppen, steuerVorgabeKurz } from "./ContactSteuerVorgabe.tsx";
import { initialValues } from "./ContactForm.tsx";
import { ContactWeitereAngaben, feldFehler, type KontaktWeitereWerte, kontaktWeitereKurz, weitereAngabenFeld } from "./ContactWeitereAngaben.tsx";

// ContactForm importiert Server-Funktionen, die ohne Env-Variablen beim Laden scheitern; initialValues braucht keinen Server
vi.mock("../server/functions/contacts.ts", () => ({ saveContact: vi.fn(), findContactsByUstIdFn: vi.fn() }));

const leer: KontaktWeitereWerte = {
  debitorNr: "",
  kreditorNr: "",
  hourlyRate: "",
  leitwegId: "",
  unsereLieferantennummer: "",
  defaultFormat: "",
  ownSkonto: false,
  skonto: [],
};
const initial = {
  leitwegId: "991-01234-44",
  unsereLieferantennummer: "70815",
  debitorNr: 10050,
  hourlyRateCents: 9500,
  defaultFormat: "xrechnung-cii",
} as ContactInput;

function render(offen: boolean, mehr: { initial?: ContactInput; kleinunternehmer?: boolean } = {}) {
  return renderToStaticMarkup(
    createElement(ContactWeitereAngaben, {
      initial: mehr.initial ?? initial,
      kleinunternehmer: mehr.kleinunternehmer,
      ownSkonto: false,
      onOwnSkonto: () => {},
      skontoRows: [],
      onSkontoRows: () => {},
      offen,
      onOffen: () => {},
    }),
  );
}

describe("Weitere Angaben am Kontakt", () => {
  it("nennt in der Überschrift, was gesetzt ist, sonst was im Bereich steht", () => {
    expect(kontaktWeitereKurz(leer)).toBe("optional: DATEV-Konten, Skonto, Stundensatz, Leitweg-ID, Unsere Lieferantennummer, Umsatzsteuer, Rechnungsformat");
    expect(kontaktWeitereKurz({ ...leer, leitwegId: "991-01234-44", ownSkonto: true, skonto: [{ days: 10, percent: 200 }] })).toBe(
      "Leitweg-ID gesetzt · Skonto 2 % in 10 Tagen",
    );
    expect(kontaktWeitereKurz({ ...leer, debitorNr: " 10050 ", hourlyRate: "95,00", defaultFormat: "zugferd" })).toBe(
      "DATEV-Debitor 10050 · Stundensatz 95,00 € · Format ZUGFeRD",
    );
  });

  it("nennt die Lieferantennummer beim Kunden (BT-29) in der Überschrift, wenn sie gesetzt ist", () => {
    expect(kontaktWeitereKurz({ ...leer, unsereLieferantennummer: " 4711 " })).toBe("Unsere Lieferantennummer 4711");
    expect(kontaktWeitereKurz({ ...leer, leitwegId: "991-01234-44", unsereLieferantennummer: "70815" })).toBe(
      "Leitweg-ID gesetzt · Unsere Lieferantennummer 70815",
    );
    expect(kontaktWeitereKurz({ ...leer, unsereLieferantennummer: "  " })).toContain("optional:");
  });

  it("zeigt eigenes Skonto ohne Stufe als „ohne Skonto“ und krumme Sätze mit Komma", () => {
    expect(kontaktWeitereKurz({ ...leer, ownSkonto: true })).toBe("ohne Skonto");
    expect(
      kontaktWeitereKurz({
        ...leer,
        ownSkonto: true,
        skonto: [
          { days: 7, percent: 250 },
          { days: 30, percent: 100 },
        ],
      }),
    ).toBe("Skonto 2,50 % in 7 Tagen, 1 % in 30 Tagen");
  });

  it("ist zu, bis die Seite ihn aufklappt, und behält alle Felder samt Werten im Bereich", () => {
    const zu = render(false);
    expect(zu).not.toMatch(/<details[^>]* open/);
    expect(zu).toContain("Leitweg-ID gesetzt");
    for (const feld of ["debitorNr", "kreditorNr", "hourlyRateCents", "leitwegId", "unsereLieferantennummer", "defaultFormat"])
      expect(zu, feld).toContain(`name="${feld}"`);
    expect(zu).toContain('value="10050"');
    expect(zu).toContain('value="95,00"');
    expect(zu).toContain('value="991-01234-44"');
    expect(zu).toContain('value="70815"');
    expect(zu).toContain("Unsere Lieferantennummer 70815");
    expect(render(true)).toMatch(/<details[^>]* open/);
  });

  it("zeigt die Umsatzsteuer-Vorgabe nur mit Kleinunternehmer-Stand der Firma, samt versteckten Werten (#2512)", () => {
    // Ohne Stand (Dialog) fehlt das Feld; dann schickt das Formular nichts, und die Vorgabe bleibt
    expect(render(true)).not.toContain('name="taxTreatment"');
    const frei = render(true, { initial: { ...initial, taxTreatment: "steuerfrei", taxExemption: { number: "21" } }, kleinunternehmer: false });
    expect(frei).toContain('<input type="hidden" name="taxTreatment" value="steuerfrei"/>');
    expect(frei).toContain('name="taxExemption" value="{&quot;number&quot;:&quot;21&quot;}"');
    expect(frei).toContain("Umsatzsteuer Inland: Steuerfreie Leistung");
    const ohne = render(true, { kleinunternehmer: true });
    expect(ohne).toContain('<input type="hidden" name="taxTreatment" value=""/>');
    expect(ohne).toContain("wie in den Einstellungen");
  });

  it("zeigt eine schon gespeicherte, gesperrte Vorgabe als „wie in den Einstellungen“; Speichern lässt sie weg", () => {
    // So konnte es die API vor der Sperre speichern
    const gespeichert = { ...initial, id: "k1", taxTreatment: "nicht_steuerbar" } as unknown as Contact;
    const werte = initialValues(gespeichert, undefined);
    expect(werte.taxTreatment).toBeNull();
    expect(render(true, { initial: werte, kleinunternehmer: false })).toContain('<input type="hidden" name="taxTreatment" value=""/>');
    expect(initialValues({ ...gespeichert, taxTreatment: "bauleistung_13b" }, undefined).taxTreatment).toBe("bauleistung_13b");
  });

  it("nennt die Vorgabe in der Überschrift", () => {
    expect(kontaktWeitereKurz({ ...leer, steuer: steuerVorgabeKurz("bauleistung_13b") })).toBe(
      "Umsatzsteuer Inland: Bauleistung, Kunde schuldet die Steuer (Reverse Charge)",
    );
    expect(kontaktWeitereKurz({ ...leer, steuer: steuerVorgabeKurz("") })).toContain("optional:");
  });

  it("sperrt für Kleinunternehmer, was § 19 ausschließt; „wie in den Einstellungen“ steht vorn", () => {
    const gesperrt = (kleinunternehmer: boolean) =>
      steuerVorgabeGruppen(kleinunternehmer)
        .flatMap((g) => g.options)
        .filter((o) => o.disabledReason)
        .map((o) => o.value);
    expect(steuerVorgabeGruppen(true)[0]!.options[0]).toMatchObject({ value: "", label: "wie in den Einstellungen" });
    expect(gesperrt(true)).toContain("bauleistung_13b");
    expect(gesperrt(true)).not.toContain("kleinunternehmer");
    expect(gesperrt(false).sort()).toEqual(["kleinunternehmer", "nicht_steuerbar"]);
  });

  it("sperrt Schadensersatz als Vorgabe und verspricht keinen Grund, den es am Kontakt nicht gibt", () => {
    const optionen = steuerVorgabeGruppen(false).flatMap((g) => g.options);
    const eintrag = (value: string) => optionen.find((o) => o.value === value);
    // Ein einzelner Vorgang ohne Leistungsaustausch, keine Vorgabe je Kunde; im Beleg bleibt er wählbar
    expect(eintrag("nicht_steuerbar")?.disabledReason).toMatch(/im Beleg/);
    // Den Grund bei „mit Vorsteuerabzug“ wählt man im Beleg; nur „steuerfrei“ hat am Kontakt eine Vorschrift darunter
    expect(eintrag("steuerfrei_vorsteuer")?.description).not.toMatch(/darunter/);
    expect(eintrag("steuerfrei_vorsteuer")?.description).toMatch(/im Beleg/);
    expect(eintrag("steuerfrei")?.description).toMatch(/darunter/);
  });

  it("stellt Umsatzsteuer und Befreiungsvorschrift über die volle Breite untereinander", () => {
    const frei = render(true, { initial: { ...initial, taxTreatment: "steuerfrei", taxExemption: { number: "21" } }, kleinunternehmer: false });
    // Im zweispaltigen Raster stünde die Vorschrift sonst links unter dem Feld davor statt unter „Umsatzsteuer“
    for (const label of ["Umsatzsteuer", "Befreiungsvorschrift"]) {
      expect(frei).toMatch(new RegExp(`<div class="field" style="grid-column:1 / -1;?"><label [^>]*>${label}</label>`));
    }
  });

  it("schreibt „1 Tag“ im Singular", () => {
    expect(kontaktWeitereKurz({ ...leer, ownSkonto: true, skonto: [{ days: 1, percent: 300 }] })).toBe("Skonto 3 % in 1 Tag");
  });

  it("erkennt das Feld im Bereich an `felder` des Fehlers, vom Server und aus dem Browser", () => {
    const vomServer = (...felder: string[]) => Object.assign(new Error("Meldung"), { felder });
    expect(weitereAngabenFeld(vomServer("debitorNr"))).toBe("debitorNr");
    expect(weitereAngabenFeld(vomServer("contact", "skonto", "days"))).toBe("skonto");
    expect(weitereAngabenFeld(vomServer("unsereLieferantennummer"))).toBe("unsereLieferantennummer");
    expect(weitereAngabenFeld(feldFehler("hourlyRateCents", "Stundensatz fehlt"))).toBe("hourlyRateCents");
    // Auch ein Kontakt, dessen Name ein Stichwort trägt, trifft nicht das falsche Feld: Der Text zählt nicht
    expect(weitereAngabenFeld(Object.assign(new Error("Kreditor 70087 hat schon „Debitor Müller GmbH“."), { felder: ["kreditorNr"] }))).toBe("kreditorNr");
    for (const fehler of [vomServer("name"), vomServer(), new Error("Debitor: 10000 bis 69999"), null]) expect(weitereAngabenFeld(fehler)).toBeUndefined();
  });
});
