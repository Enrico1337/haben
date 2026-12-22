import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocumentStatus } from "./DocumentStatus.tsx";

const html = (props: Partial<Parameters<typeof DocumentStatus>[0]>) =>
  renderToStaticMarkup(createElement(DocumentStatus, { status: "neu", extractionStatus: "fertig", ...props }));

describe("DocumentStatus bei Vorlagegrundlagen (#3298)", () => {
  it("nennt „In Vorlage übernommen“ statt „Zu prüfen“", () => {
    const markup = html({ inVorlage: true });
    expect(markup).toContain("In Vorlage übernommen");
    expect(markup).toContain("über Dauerbeleg");
    expect(markup).not.toContain("Zu prüfen");
  });

  it("nennt „Abgelegt“ und lässt abgelegt vor in Vorlage gelten", () => {
    const markup = html({ abgelegtAm: "2026-12-16T10:00:00.000Z", inVorlage: true });
    expect(markup).toContain("Abgelegt");
    expect(markup).toContain("kein Buchungsbeleg");
    expect(markup).not.toContain("In Vorlage übernommen");
  });

  it("nennt bei einer übernommenen Datei, als was sie übernommen ist (#2584, #3543)", () => {
    const abgelegtAm = "2026-12-16T10:00:00.000Z";
    expect(html({ abgelegtAm, abgelegtGrund: "gutschrift" })).toContain(">als Gutschrift<");
    expect(html({ abgelegtAm, abgelegtGrund: "ausgangsrechnung" })).toContain(">als Ausgangsrechnung<");
  });

  it("lässt Gebuchtes und den übrigen Alltag unberührt", () => {
    const gebucht = html({ status: "gebucht", inVorlage: true });
    expect(gebucht).toContain("Gebucht");
    expect(gebucht).not.toContain("In Vorlage übernommen");
    expect(html({})).toContain("Zu prüfen");
  });
});

describe("DocumentStatus bei Termin-Belegen aus einem Dauerbeleg (#3399)", () => {
  it("nennt „angelegt“ statt „hochgeladen“", () => {
    const markup = html({ uploadedAt: "2026-12-17T10:00:00.000Z", ausDauerbeleg: true });
    expect(markup).toContain("angelegt 17.12.");
    expect(markup).not.toContain("hochgeladen");
  });

  it("ein hochgeladenes Original bleibt „hochgeladen“", () => {
    const markup = html({ uploadedAt: "2026-12-17T10:00:00.000Z" });
    expect(markup).toContain("hochgeladen 17.12.");
    expect(markup).not.toContain("angelegt");
  });
});
