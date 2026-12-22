import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type BelegHeadState, BelegActionBar, BelegHead, belegMenuItems } from "./-beleg-head.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children?: ReactNode; to: string }) => createElement("a", { href: to, ...rest }, children),
  useNavigate: () => async () => {},
  useRouteContext: () => ({ ausgeblendet: [] }),
}));

/*
 * „Als Vorlage anlegen“ (#3298) im Menü `⋯` des Belegs: nur bei offenem Original mit dem Hinweis „angekündigter Abschlag“
 * oder „Laut KI kein Beleg“ und ohne Vorlage mit derselben Datei. Der Punkt führt auf `/dauerbelege/neu?beleg=<id>`.
 */
describe("Beleg-Menü: Als Vorlage anlegen (#3298)", () => {
  const belegId = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";

  function angaben(override: { document?: Record<string, unknown>; rest?: Record<string, unknown> } = {}) {
    return {
      document: {
        id: belegId,
        status: "neu",
        recurringDocumentId: null,
        abgelegtAm: null,
        extractionStatus: "fertig",
        mimeType: "application/pdf",
        ...override.document,
      },
      zustand: "neu",
      inVorlage: false,
      angekuendigterAbschlag: true,
      vorlagen: [],
      assetId: null,
      aiAvailable: true,
      cancellation: null,
      keinBeleg: false,
      kursMonat: null,
      navigation: { position: 0 },
      ...override.rest,
    } as unknown as Detail;
  }

  function kopf(inhaber = true): BelegHeadState {
    return { inhaber, dirty: false, busy: false, api: { current: null }, duplizieren: { busy: false, waehlen: () => {} } } as unknown as BelegHeadState;
  }

  const punkte = (data: Detail, head = kopf()) => belegMenuItems(data, head, vi.fn(), vi.fn());

  it("zeigt den Punkt am offenen Original mit Hinweis und ohne Vorlage", () => {
    const eintrag = punkte(angaben()).find((i) => i.label === "Als Vorlage anlegen");
    expect(eintrag).toBeDefined();
    expect(eintrag).toMatchObject({ key: "vorlage", disabled: false });
  });

  it("führt auf das Dauerbeleg-Formular mit der Beleg-Kennung", () => {
    const zurVorlage = vi.fn();
    const eintrag = belegMenuItems(angaben(), kopf(), vi.fn(), zurVorlage).find((i) => i.key === "vorlage");
    eintrag?.onSelect?.();
    expect(zurVorlage).toHaveBeenCalledWith(belegId);
  });

  it("zeigt ihn nicht, wenn die Dauerbelege unter Einstellungen › Bereiche ausgeblendet sind", () => {
    expect(belegMenuItems(angaben(), kopf(), vi.fn(), null).some((i) => i.key === "vorlage")).toBe(false);
  });

  it("zeigt ihn ohne Hinweis auf einen angekündigten Abschlag nicht", () => {
    expect(punkte(angaben({ rest: { angekuendigterAbschlag: false } })).some((i) => i.key === "vorlage")).toBe(false);
  });

  it("zeigt ihn auch bei „Laut KI kein Beleg“ (Vertrag) am offenen Original", () => {
    const eintrag = punkte(angaben({ rest: { angekuendigterAbschlag: false, keinBeleg: true } })).find((i) => i.key === "vorlage");
    expect(eintrag).toMatchObject({ key: "vorlage", label: "Als Vorlage anlegen", disabled: false });
  });

  it("zeigt ihn nicht, wenn eine Vorlage mit derselben Datei besteht", () => {
    expect(
      punkte(angaben({ rest: { vorlagen: [{ id: "vorlage-1", name: "Abschlag" }], inVorlage: true, zustand: "in_vorlage" } })).some((i) => i.key === "vorlage"),
    ).toBe(false);
  });

  it("zeigt ihn bei abgelegten, gebuchten und Termin-Belegen nicht", () => {
    expect(punkte(angaben({ document: { abgelegtAm: "2026-12-16T10:00:00Z" }, rest: { zustand: "abgelegt" } })).some((i) => i.key === "vorlage")).toBe(false);
    expect(
      punkte(angaben({ document: { status: "gebucht", extractionStatus: "fertig" }, rest: { zustand: "gebucht" } })).some((i) => i.key === "vorlage"),
    ).toBe(false);
    expect(punkte(angaben({ document: { recurringDocumentId: "vorlage-1" } })).some((i) => i.key === "vorlage")).toBe(false);
  });

  it("zeigt ihn nicht, wer nicht buchen darf", () => {
    expect(punkte(angaben(), kopf(false)).some((i) => i.key === "vorlage")).toBe(false);
  });

  it("rendert an einer Vorlagegrundlage keinen Buchen-Knopf (Kopf und Handy-Leiste)", () => {
    const gerendert = (zustand: Detail["zustand"], dokument: Record<string, unknown> = {}) =>
      renderToStaticMarkup(
        createElement(BelegHead, {
          data: angaben({ document: dokument, rest: { zustand, inVorlage: zustand === "in_vorlage" } }),
          headState: kopf(),
          preview: { pinned: true } as Parameters<typeof BelegHead>[0]["preview"],
          go: () => {},
        }),
      );
    const leiste = (zustand: Detail["zustand"]) =>
      renderToStaticMarkup(
        createElement(BelegActionBar, {
          data: angaben({ rest: { zustand, inVorlage: zustand === "in_vorlage" } }),
          headState: kopf(),
          preview: { pinned: true } as Parameters<typeof BelegActionBar>[0]["preview"],
        }),
      );
    for (const zustand of ["abgelegt", "in_vorlage"] as const) {
      const kopfHtml = gerendert(zustand, zustand === "abgelegt" ? { abgelegtAm: "2026-12-16T10:00:00Z" } : {});
      expect(kopfHtml).toContain("Speichern");
      expect(kopfHtml).not.toContain(">Buchen<");
      expect(kopfHtml).not.toContain("wird über den Dauerbeleg gebucht.");
      expect(leiste(zustand)).not.toContain(">Buchen<");
    }
    // Ein offener Beleg behält den Knopf
    const offen = gerendert("neu");
    expect(offen).toContain(">Buchen<");
    expect(leiste("neu")).toContain(">Buchen<");
  });

  it("beschriftet die Statusanzeige bei Abgelegt und In Vorlage übernommen", () => {
    const gerendert = (zustand: Detail["zustand"], dokument: Record<string, unknown> = {}) =>
      renderToStaticMarkup(
        createElement(BelegHead, {
          data: angaben({ document: dokument, rest: { zustand, inVorlage: zustand === "in_vorlage" } }),
          headState: kopf(),
          preview: { pinned: true } as Parameters<typeof BelegHead>[0]["preview"],
          go: () => {},
        }),
      );
    expect(gerendert("abgelegt", { abgelegtAm: "2026-12-16T10:00:00Z" })).toContain("Abgelegt");
    expect(gerendert("in_vorlage")).toContain("In Vorlage übernommen");
  });

  it("bietet „Ablegen rückgängig“ an einer übernommenen Datei erst nach dem Storno der Rechnung an (#3543)", () => {
    const ruecknehmbar = (abgelegtGrund: string, rechnungStorniert: boolean, head = kopf(), rechnungId: string | null = "r-1") =>
      punkte(
        angaben({ document: { abgelegtAm: "2026-12-16T10:00:00Z", abgelegtGrund }, rest: { zustand: "abgelegt", rechnungId, rechnungStorniert } }),
        head,
      ).some((i) => i.label === "Ablegen rückgängig");
    expect(ruecknehmbar("kein_buchungsbeleg", false, kopf(), null)).toBe(true);
    // Auch ein vorher von Hand abgelegter Beleg bleibt abgelegt, solange die Rechnung aus derselben Datei gilt
    for (const grund of ["kein_buchungsbeleg", "gutschrift", "ausgangsrechnung"]) {
      expect(ruecknehmbar(grund, false)).toBe(false);
      expect(ruecknehmbar(grund, true)).toBe(true);
      expect(ruecknehmbar(grund, true, kopf(false))).toBe(false);
    }
  });

  it("sperrt „Mit KI neu auslesen“ an der Vorlagegrundlage und nennt den Grund", () => {
    const punkt = (rest: Record<string, unknown>) => punkte(angaben({ rest })).find((i) => i.key === "ki");
    expect(punkt({})).toMatchObject({ disabled: false });
    expect(punkt({})?.hinweis).toBeUndefined();
    for (const zustand of ["abgelegt", "in_vorlage"] as const) {
      expect(punkt({ zustand, inVorlage: zustand === "in_vorlage" })).toMatchObject({
        disabled: true,
        hinweis: "Eine Vorlagegrundlage wird nicht neu ausgelesen.",
      });
    }
  });
});
