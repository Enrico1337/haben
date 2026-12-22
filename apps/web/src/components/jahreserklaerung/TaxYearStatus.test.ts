import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JAHR_LAEUFT_ID, TaxYearStatus } from "./TaxYearStatus.tsx";
import type { Data } from "./typen.ts";

const offen = { sent: null, submitted: null };
const gesendet = { sent: { createdAt: "2026-03-01T10:00:00Z" }, submitted: null };
const vermerkt = { sent: null, submitted: { filedOn: "2026-02-10", amount: null } };
const html = (data: object) =>
  renderToStaticMarkup(createElement(TaxYearStatus, { data: { year: 2025, laufend: false, kapg: null, ...data } as unknown as Data }));

describe("TaxYearStatus", () => {
  it("sagt im laufenden Jahr einmal, ab wann man abgibt; die gesperrten Knöpfe zeigen darauf", () => {
    const markup = html({ laufend: true, ust: offen, euer: offen });
    expect(markup).toContain(`id="${JAHR_LAEUFT_ID}"`);
    expect(markup).toContain("Läuft noch");
    expect(markup).toContain("Abgabe ab 01.01.2026");
  });

  it("schweigt, solange eine Erklärung offen ist: ihr Stand steht an ihrer Karte", () => {
    expect(html({ ust: offen, euer: offen })).toBe("");
    expect(html({ ust: gesendet, euer: offen })).toBe("");
  });

  it("wartet bei der gewerblichen GbR auf die Prüfung der Pflicht oder den Vermerk", () => {
    const basis = { ust: gesendet, euer: vermerkt, gbr: {}, history: [] };
    const pflicht = { gespeichert: true, steuer: { erklaerungsgruende: ["gewerbeertrag"] } };
    expect(html({ ...basis, gbrGewerbesteuer: { gespeichert: false } })).toBe("");
    expect(html({ ...basis, gbrGewerbesteuer: pflicht })).toBe("");
    expect(html({ ...basis, gbrGewerbesteuer: pflicht, history: [{ form: "gewst", kind: "test", ok: true }] })).toBe("");
    expect(html({ ...basis, gbrGewerbesteuer: pflicht, history: [{ form: "gewst", kind: "send", ok: false }] })).toBe("");
    expect(html({ ...basis, gbrGewerbesteuer: pflicht, history: [{ form: "gewst", kind: "send", ok: true }] })).toContain("Alle abgegeben");
    expect(html({ ...basis, gbrGewerbesteuer: pflicht, history: [{ form: "gewst", kind: "vermerk", ok: true }] })).toContain("Alle abgegeben");
    expect(html({ ...basis, gbrGewerbesteuer: { gespeichert: true, steuer: { erklaerungsgruende: [] } } })).toContain("Alle abgegeben");
  });

  it("meldet alle abgegeben, übermittelt oder außerhalb vermerkt (#2174)", () => {
    expect(html({ ust: gesendet, euer: vermerkt })).toContain("Alle abgegeben");
  });

  // Kleinunternehmer ab 2024: nicht geschuldet (§ 18 Abs. 3 UStG), also nichts offen
  it("wartet nicht auf eine Umsatzsteuererklärung, die niemand schuldet", () => {
    expect(html({ ust: { ...offen, geschuldet: false }, euer: gesendet })).toContain("Alle abgegeben");
    expect(html({ ust: { ...offen, geschuldet: false }, euer: offen })).toBe("");
  });

  it("verlangt in GmbH und UG Körperschaft- und Gewerbesteuer statt der Anlage EÜR (#2115)", () => {
    expect(html({ ust: gesendet, euer: offen, kapg: { kst: vermerkt, gewst: offen } })).toBe("");
    expect(html({ ust: gesendet, euer: offen, kapg: { kst: vermerkt, gewst: gesendet } })).toContain("Alle abgegeben");
  });

  // Ihren Stand kennt Haben nicht: gesondert festgestellt (§ 180 AO, #639) bzw. in Mein ELSTER abgegeben (#2739)
  it("nimmt Feststellung und Einkommensteuer ausdrücklich aus", () => {
    const fertig = { ust: gesendet, euer: vermerkt };
    expect(html({ ...fertig, gbr: { rows: [] }, est: null })).toContain("ohne Feststellung");
    expect(html({ ...fertig, gbr: null, est: { gewinn: 100 } })).toContain("ohne Einkommensteuer");
    expect(html({ ust: gesendet, gbr: null, est: null, kapg: { kst: gesendet, gewst: gesendet } })).not.toContain("ohne");
  });

  it("wartet auch in der GbR auf die Anlage EÜR (#639)", () => {
    expect(html({ ust: gesendet, euer: offen, gbr: { rows: [] }, est: null })).toBe("");
  });

  it("verlangt im bilanzierenden Einzelunternehmen keine Anlage EÜR (#418)", () => {
    expect(html({ ust: gesendet, euer: offen, gewinnermittlung: "bilanz" })).toContain("Alle abgegeben");
  });
});
