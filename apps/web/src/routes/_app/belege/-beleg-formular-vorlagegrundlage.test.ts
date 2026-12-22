import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DocumentForm } from "./-beleg-formular.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";

// Verdrahtung des Kein-Beleg-Hinweises (#3386): Der Baustein `VorlagePositionen` prüft den Hinweis für sich allein; hier
// läuft das echte Formular mit den Daten der Detailseite, damit ein fehlendes Durchreichen `keinBeleg={…}` auffällt.

const mocks = vi.hoisted(() => ({ form: {}, aktionen: {} }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: unknown; params?: { id?: string } }) => createElement("a", { "data-dauerbeleg": params?.id }, children as never),
  useRouter: () => ({ invalidate: vi.fn() }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));
vi.mock("../../../server/functions/documents.ts", () => ({ checkSameInvoiceNumber: vi.fn() }));
vi.mock("./-beleg-zustand.ts", () => ({ useDocumentForm: () => mocks.form }));
vi.mock("./-beleg-aktionen.tsx", () => ({ useBelegAktionen: () => mocks.aktionen, useBelegFormApi: () => {} }));
vi.mock("./-beleg-belegdaten.tsx", () => ({ Belegdaten: () => null }));
vi.mock("./-beleg-positionen-tabelle.tsx", () => ({ Positionen: () => null }));
vi.mock("./-beleg-steuer-satz.tsx", () => ({ SteuerSatzHinweis: () => null, steuerHinweiseAmBeleg: () => [] }));
vi.mock("./-beleg-so-wird-gebucht.tsx", () => ({ SoWirdGebucht: () => null }));
vi.mock("./-beleg-weitere-angaben.tsx", () => ({ Notiz: () => null, SteuerUndWaehrung: () => null }));
vi.mock("../../../components/Accordion.tsx", () => ({ Accordion: ({ children }: { children: unknown }) => createElement("div", null, children as never) }));
vi.mock("../../../components/ConfirmDialog.tsx", () => ({
  ConfirmDialog: ({ open, children }: { open: boolean; children: unknown }) => (open ? createElement("dialog", null, children as never) : null),
}));
vi.mock("../../../components/Field.tsx", () => ({ Field: () => null }));
vi.mock("../../../components/GbrPartnerSelect.tsx", () => ({ GbrPartnerSelect: () => null }));
vi.mock("../../../components/Icon.tsx", () => ({ Icon: () => null }));
vi.mock("../../../components/NoticeBanner.tsx", () => ({ NoticeBanner: () => null }));
vi.mock("../../../components/Ledger.tsx", () => ({ BuchungLinks: () => null }));
vi.mock("../../../components/UstIdVorFestschreiben.tsx", () => ({ UstIdVorBuchen: () => null }));

/** Formularzustand, wie ihn `useDocumentForm` liefert, soweit das Formular ihn beim Anzeigen liest */
function form(): Record<string, unknown> {
  return {
    notice: null,
    locked: false,
    running: false,
    busy: false,
    readOnly: false,
    dirty: false,
    form: { current: null },
    onSave: () => {},
    supplierName: "",
    supplierUstId: "",
    supplierContactId: null,
    invoiceNumber: "",
    documentDate: null,
    belegBetrag: null,
    foreign: false,
    currencyCode: "EUR",
    reverseCharge: null,
    gross: null,
    saetze: [],
    positionen: [],
    zusatzSaetze: [],
  };
}

const aktionen = {
  weiterMoeglich: false,
  buchenGesperrt: false,
  gesellschafter: null,
  confirming: false,
  confirmingDelete: false,
  ablegenOffen: false,
  setConfirming: () => {},
  setConfirmingDelete: () => {},
  setAblegenOffen: () => {},
  bookNow: () => {},
  deleteNow: () => {},
  ablegenNow: () => {},
  zuruecknehmenNow: () => {},
  gutschrift: { offen: false, oeffnen: () => {}, schliessen: () => {}, now: () => {} },
};

/** Detailseite einer „In Vorlage übernommenen“ Vorlagegrundlage; `keinBeleg` ist das Rohflag aus fertiger Auslesung, `keinBelegInVorlage` dasselbe auch bei wartender, laufender oder gescheiterter Neuauslesung */
function detail({ keinBeleg = false, keinBelegInVorlage = false }: { keinBeleg?: boolean; keinBelegInVorlage?: boolean }): Detail {
  return {
    zustand: "in_vorlage",
    inVorlage: true,
    angekuendigterAbschlag: false,
    keinBeleg,
    keinBelegInVorlage,
    vorlagen: [],
    abschlag: [],
    issues: [],
    gleicheNummer: [],
    buchungen: [],
    cancellation: null,
    dauerbeleg: null,
    kursMonat: null,
    kursAusstehend: null,
    kursUeberfaellig: false,
    gbrPartners: null,
    document: {
      id: "beleg-1",
      supplierName: "",
      supplierUstId: "",
      supplierContactId: null,
      invoiceNumber: "",
      status: "neu",
      lockedAt: null,
      extractionStatus: "fertig",
      extractionError: null,
      currency: "EUR",
      abgelegtAm: null,
      abgelegtGrund: null,
      recurringDocumentId: null,
      wartendFehler: null,
      gross: 0,
      serviceFrom: null,
      serviceTo: null,
    },
  } as unknown as Detail;
}

function render(data: Detail): string {
  return renderToStaticMarkup(
    createElement(DocumentForm, {
      data,
      inhaber: true,
      onDirtyChange: () => {},
      onBusyChange: () => {},
      onSaetzeChange: () => {},
      soWirdGebucht: { offen: false, setOffen: () => {} },
    }),
  );
}

describe("Belegformular einer Vorlagegrundlage (#3386)", () => {
  it("reicht das Kein-Beleg-Flag der Detailseite bis zum Hinweis durch", () => {
    mocks.form = form();
    mocks.aktionen = aktionen;
    const markup = render(detail({ keinBeleg: true, keinBelegInVorlage: true }));
    expect(markup).toContain("Mit Beträgen gespeichert fällt der Hinweis „Laut KI kein Beleg“ weg");
    expect(markup).not.toContain("gebucht wird über den Dauerbeleg");
  });

  it("hält den Hinweis auch, wenn die vorgesehene Auslesung wartet, läuft oder gescheitert ist (nur keinBelegInVorlage gesetzt)", () => {
    mocks.form = form();
    mocks.aktionen = aktionen;
    // So kommt die Seite bei extraction_status wartet/laeuft/fehler: das Rohflag der fertigen Auslesung ist false
    const markup = render(detail({ keinBeleg: false, keinBelegInVorlage: true }));
    expect(markup).toContain("Mit Beträgen gespeichert fällt der Hinweis „Laut KI kein Beleg“ weg");
    expect(markup).not.toContain("gebucht wird über den Dauerbeleg");
  });

  it("sagt beim Abschlag weiterhin, dass über den Dauerbeleg gebucht wird", () => {
    mocks.form = form();
    mocks.aktionen = aktionen;
    const markup = render(detail({}));
    expect(markup).toContain("Gilt nur für die Anzeige des Belegs — gebucht wird über den Dauerbeleg.");
    expect(markup).not.toContain("Laut KI kein Beleg");
  });

  it("zeigt den Hinweis der Auslesung nicht mehr, sobald die Datei als Ausgangsrechnung übernommen ist (#3543)", () => {
    mocks.form = form();
    mocks.aktionen = aktionen;
    const mitGrund = (abgelegtGrund: string) => {
      const data = detail({});
      const document = {
        ...data.document,
        abgelegtAm: "2026-12-16T10:00:00Z",
        abgelegtGrund,
        extractionError: "Das ist eine eigene Ausgangsrechnung, keine Ausgabe.",
      };
      return render({ ...data, zustand: "abgelegt", inVorlage: false, rechnungId: null, rechnungStorniert: false, document } as unknown as Detail);
    };
    expect(mitGrund("kein_buchungsbeleg")).toContain("keine Ausgabe.");
    expect(mitGrund("ausgangsrechnung")).not.toContain("keine Ausgabe.");
    expect(mitGrund("gutschrift")).not.toContain("keine Ausgabe.");
  });

  it("verspricht im Dialog „Beleg ablegen?“ das Rückgängig nur, solange keine Rechnung aus derselben Datei gilt (#3543)", () => {
    mocks.form = form();
    mocks.aktionen = { ...aktionen, ablegenOffen: true };
    const dialog = (rechnungId: string | null, rechnungStorniert = false) =>
      render({ ...detail({}), zustand: "neu", inVorlage: false, rechnungId, rechnungStorniert } as unknown as Detail);
    expect(dialog(null)).toContain("gezählt. Rückgängig geht jederzeit.");
    expect(dialog("rechnung-1", true)).toContain("gezählt. Rückgängig geht jederzeit.");
    expect(dialog("rechnung-1")).toContain("gezählt. Dieselbe Datei ist als Ausgangsrechnung gebucht; rückgängig geht es erst nach deren Storno.");
    expect(dialog("rechnung-1")).not.toContain("jederzeit");
  });
});
