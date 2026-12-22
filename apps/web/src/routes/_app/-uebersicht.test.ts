import { germanDay } from "@haben/core";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  einrichtung: null as { fehlt: boolean; offen: ("rechtsform" | "kleinunternehmer")[] } | null,
  ausgeblendet: [] as string[],
}));
vi.mock("../../server/functions/backup.ts", () => ({}));
vi.mock("../../server/functions/invoices.ts", () => ({}));
vi.mock("../../server/functions/vat.ts", () => ({}));
vi.mock("../../server/functions/liquiditaet.ts", () => ({}));
vi.mock("../../server/functions/finanzamt.ts", () => ({ markPostfachDocument: () => undefined }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  useRouteContext: () => ({ ausgeblendet: state.ausgeblendet }),
  createFileRoute: () => (options: unknown) => ({
    options,
    useLoaderData: () => state.data,
    useRouteContext: () => ({ einrichtung: state.einrichtung, user: { name: "Max Mustermann", role: "inhaber" } }),
  }),
  // Die Seite nutzt den Router nur zum Neuladen nach dem Abhaken eines Bescheids
  useRouter: () => ({ invalidate: async () => undefined }),
  // Mit id setzt der Link sie ein, damit ein Test das Ziel sieht (Kontakt einer Aufgabe); andere Parameter bleiben stehen
  Link: ({ children, to, params, className }: { children: ReactNode; to: string; params?: { id?: string }; className?: string }) =>
    createElement("a", { href: params?.id ? to.replace("$id", params.id) : to, className }, children),
}));
import { EricHinweis } from "../../components/EricHinweis.tsx";
import { Route } from "./index.tsx";

function fixture() {
  return {
    period: { year: 2026, month: 10 },
    previousMonth: { year: 2026, month: 10 },
    computedKz83: 0,
    transit: 0,
    vatPaid: 0,
    vatOpen: [],
    dueDate: "2026-11-10",
    exempt: false,
    kleinunternehmer: true,
    afaPending: [],
    appeals: [],
    current: null,
    recent: [],
    certificate: null,
    companyIssues: [],
    companyName: "Musterfirma",
    mode: "simuliert",
    ustIdUngueltig: [] as { contactId: string; kontakt: string; nummer: string; meldung: string }[],
    fristenUeberfaellig: [] as { id: string; titel: string; datum: string; link: string }[],
    /** Offene Belege für die Aufgabe „N Belege zu prüfen“ (getOverview) */
    belegeOffen: 0,
    invoices: {
      openTotal: 0,
      openCount: 0,
      overdueCount: 0,
      drafts: 0,
      recent: [],
      bank: [],
      payables: { total: 0, count: 0, overdueCount: 0, nextDue: null },
      revenuePreviousMonth: 0,
    },
    backup: { failed: [], overdue: false, state: "ok" },
  };
}

const hinweis = renderToStaticMarkup(createElement(EricHinweis));
const render = () => renderToStaticMarkup(createElement(Route.options.component as ComponentType));
/** Was in „Zu erledigen“ ohne Klick zu sehen ist, und was hinter „n weitere“ steht (TrimmedList) */
const MEHR = 'class="trimmed-more"';
const sichtbar = (html: string) => (html.includes(MEHR) ? html.slice(0, html.indexOf(MEHR)) : html);
const weitere = (html: string) => (html.includes(MEHR) ? html.slice(html.indexOf(MEHR)) : "");

describe("Übersicht: relevante Voranmeldungshinweise (#691)", () => {
  beforeEach(() => {
    state.data = fixture();
  });

  it("Kleinunternehmer ohne Anmeldungen sehen keine regulären UStVA- oder ERiC-Aufforderungen", () => {
    const html = render();
    expect(html).not.toContain("Voranmeldung Oktober 2026");
    expect(html).not.toContain("USt-Zahllast");
    expect(html).not.toContain(hinweis);
    expect(html).not.toContain("Letzte Voranmeldungen");
    expect(html).not.toContain("ELSTER-Zertifikat");
    expect(html).toContain("Neue Rechnung");
  });

  it("bei Regelbesteuerung bleiben Voranmeldung, Fälligkeit, Aufgabe und ERiC-Hinweis sichtbar", () => {
    state.data.kleinunternehmer = false;
    (state.data.invoices as { revenuePreviousMonth: number }).revenuePreviousMonth = 100000;
    // Frist in der Zukunft, sonst stünde „überfällig“ da
    state.data.dueDate = "2099-01-10";
    const html = render();
    expect(html).toContain("Voranmeldung Oktober 2026 senden");
    expect(html).toContain("Voranmeldung fällig 10.01.2099");
    expect(html).toContain("USt-Zahllast Oktober 2026");
    expect(html).toContain(hinweis);
  });

  it("bei Befreiung ohne vorhandene Anmeldung entsteht keine Voranmeldungsaufforderung", () => {
    state.data.kleinunternehmer = false;
    state.data.exempt = true;
    const html = render();
    expect(html).not.toContain("Voranmeldung Oktober 2026");
    expect(html).not.toContain("USt-Zahllast");
    expect(html).not.toContain(hinweis);
  });

  it("vorhandene übermittelte Anmeldung bleibt auch für einen Kleinunternehmer erreichbar", () => {
    state.data.current = { status: "sent", kz83: 1900, sentAt: "2026-11-09T12:00:00Z" };
    state.data.recent = [{ id: "test-vat", year: 2026, month: 10, kz83: 1900, sentAt: "2026-11-09T12:00:00Z", berichtigt: false }];
    const html = render();
    expect(html).toContain("USt-Zahllast Oktober 2026");
    expect(html).toContain("Letzte Voranmeldungen");
    expect(html).toContain("19,00");
    expect(html).not.toContain("Voranmeldung Oktober 2026 senden");
    expect(html).not.toMatch(/Voranmeldung (über)?fällig/);
    // Weg 2 aus #1857: Der Zeitraum bleibt, wie er ist, die Übersicht sagt aber, dass er abgegeben ist
    expect(html).toContain("Voranmeldung Oktober 2026 · abgegeben");
  });

  it("offene Zahllast einer älteren Anmeldung bleibt sichtbar, ohne eine neue Aufgabe zu erfinden", () => {
    state.data.vatOpen = [{ vatReturnId: "test-vat", year: 2026, month: 9, offen: 1900, faellig: "2026-10-12", berichtigt: false }];
    const html = render();
    expect(html).toContain("Umsatzsteuer September 2026 nicht bezahlt");
    expect(html).not.toContain("Voranmeldung Oktober 2026 senden");
    expect(html).not.toMatch(/Voranmeldung (über)?fällig/);
  });

  it.each([1900, -1900])("berechnete Steuerbeträge bleiben auch ohne reguläre Abgabepflicht sichtbar (%i Cent)", (amount) => {
    state.data.computedKz83 = amount;
    const html = render();
    expect(html).toContain("USt-Zahllast Oktober 2026");
    expect(html).toContain("19,00");
    expect(html).toContain("/umsatzsteuer/$zeitraum");
    expect(html).not.toContain("Voranmeldung Oktober 2026 senden");
    expect(html).not.toMatch(/Voranmeldung (über)?fällig/);
  });
});

describe("Übersicht: ausgeblendete Bereiche", () => {
  beforeEach(() => {
    state.data = fixture();
    (state.data.invoices as { overdueCount: number }).overdueCount = 2;
    state.ausgeblendet = [];
  });
  afterEach(() => {
    state.ausgeblendet = [];
  });

  it("zeigt sonst „Neue Rechnung“ und führt Überfälliges ins Mahnwesen", () => {
    const html = render();
    expect(html).toContain("Neue Rechnung");
    expect(html).toContain(`href="/rechnungen/mahnwesen"`);
  });

  it("lässt ohne „Rechnungen schreiben“ die Knöpfe weg und führt ohne Mahnwesen zu den Rechnungen", () => {
    state.ausgeblendet = ["rechnungserstellung", "mahnwesen"];
    const html = render();
    expect(html).toMatch(/<a [^>]*href="\/rechnungen"[^>]*>(?:(?!<\/a>)[\s\S])*2 Rechnungen überfällig(?:(?!<\/a>)[\s\S])*Ansehen/);
    for (const fehlt of ["Neue Rechnung", "Erste Rechnung schreiben", "/rechnungen/neu", "/rechnungen/mahnwesen", "Mahnen"]) expect(html).not.toContain(fehlt);
  });
});

// Meldungen gibt die Steuerberatung ab (#3248): Die Übersicht lässt die ELSTER-Hinweise weg, Voranmeldung und Fristen bleiben
describe("Übersicht: ELSTER-Hinweise bei Abgabe durch die Steuerberatung", () => {
  beforeEach(() => {
    state.data = fixture();
    state.data.kleinunternehmer = false;
    state.data.dueDate = "2099-01-10";
    state.ausgeblendet = [];
  });
  afterEach(() => {
    state.ausgeblendet = [];
  });

  it("zeigt ohne die Auswahl ERiC-Hinweis, Aufgabe und Zeile zum Zertifikat wie bisher", () => {
    const html = render();
    expect(html).toContain(hinweis);
    expect(html).toContain("ELSTER-Zertifikat hinterlegen");
    expect(html).toContain("ELSTER-Zertifikat: nicht hinterlegt");
  });

  it("blendet mit der Auswahl den ERiC-Hinweis aus", () => {
    state.ausgeblendet = ["elsterhinweise"];
    expect(render()).not.toContain(hinweis);
  });

  it("blendet mit der Auswahl die Aufgabe „ELSTER-Zertifikat hinterlegen“ aus", () => {
    state.ausgeblendet = ["elsterhinweise"];
    expect(render()).not.toContain("ELSTER-Zertifikat hinterlegen");
  });

  it("blendet mit der Auswahl die Zeile zum Zertifikat aus, auch mit hinterlegtem Zertifikat", () => {
    state.ausgeblendet = ["elsterhinweise"];
    expect(render()).not.toContain("ELSTER-Zertifikat: nicht hinterlegt");
    state.data.certificate = { filename: "max.pfx", validUntil: "2099-06-30" };
    expect(render()).not.toContain("ELSTER-Zertifikat: max.pfx");
    state.ausgeblendet = [];
    expect(render()).toContain("ELSTER-Zertifikat: max.pfx · gültig bis 30.06.2099");
  });

  it("meldet ein hinterlegtes Zertifikat, das bald abläuft, auch mit der Auswahl", () => {
    state.ausgeblendet = ["elsterhinweise"];
    const bald = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    state.data.certificate = { filename: "max.pfx", validUntil: bald };
    expect(render()).toContain("ELSTER-Zertifikat läuft bald ab");
  });

  it("lässt mit der Auswahl Voranmeldung und Fristen stehen", () => {
    state.ausgeblendet = ["elsterhinweise"];
    (state.data.invoices as { revenuePreviousMonth: number }).revenuePreviousMonth = 100000;
    const html = render();
    expect(html).toContain("Voranmeldung Oktober 2026 senden");
    expect(html).toContain("Voranmeldung fällig 10.01.2099");
    expect(html).toContain("Letzte Voranmeldungen");
  });
});

// Fragen zur Einrichtung (#266): Die Übersicht erinnert, solange sie fehlen oder etwas offen ist
describe("Übersicht: Fragen zur Einrichtung", () => {
  beforeEach(() => {
    state.data = fixture();
    state.einrichtung = null;
  });

  it("erinnert eine neue Instanz an die Fragen", () => {
    state.einrichtung = { fehlt: true, offen: [] };
    const html = render();
    expect(html).toContain("Haben einrichten");
    expect(html).toContain('href="/einrichtung"');
  });

  it("erinnert an Rechtsform und Kleinunternehmer, solange sie offen sind", () => {
    state.einrichtung = { fehlt: false, offen: ["rechtsform", "kleinunternehmer"] };
    const html = render();
    expect(html).toContain("Rechtsform festlegen");
    expect(html).toContain("Kleinunternehmer klären");
    expect(html).not.toContain("Haben einrichten");
  });

  it("ohne Fragen und Offenes kein Hinweis", () => {
    state.einrichtung = { fehlt: false, offen: [] };
    const html = render();
    expect(html).not.toContain("Haben einrichten");
    expect(html).not.toContain("Kleinunternehmer klären");
  });
});

// Hinweise in Alltagssprache (#1253): Fachwort bleibt erkennbar, Ziel (Link) bleibt
describe("Übersicht: Hinweise in Klartext", () => {
  beforeEach(() => {
    state.data = fixture();
    state.einrichtung = null;
  });

  it("Geldtransit: sagt, was zwischen den Konten fehlt, in beiden Richtungen", () => {
    state.data.transit = 50000;
    let html = render();
    expect(html).toContain("Geldtransit nicht ausgeglichen");
    expect(html).toContain("500,00");
    expect(html).toContain("abgegangen, aber auf keinem deiner Konten angekommen");
    expect(html).toContain("Beim Geldtransit, dem Geld zwischen deinen eigenen Konten, fehlt die Gegenbuchung");
    expect(html).toContain('href="/bank"');
    state.data.transit = -50000;
    html = render();
    expect(html).toContain("angekommen, ohne dass es woanders abgegangen ist");
  });

  it("AfA: Abschreibung ausgeschrieben, AfA in Klammern, Ziel bleibt das Anlagenverzeichnis", () => {
    state.data.afaPending = [{ year: 2025, count: 2, vehicles: 0 }];
    let html = render();
    expect(html).toContain("Abschreibung (AfA) 2025 buchen");
    expect(html).toContain("Noch nicht gebucht für 2 Anlagen");
    expect(html).toContain('href="/anlagen"');
    // Nur ein gemietetes oder geleastes Fahrzeug (#3085): Privatnutzung statt AfA
    state.data.afaPending = [{ year: 2025, count: 0, vehicles: 1 }];
    html = render();
    expect(html).toContain("Privatnutzung 2025 buchen");
    expect(html).toContain("Noch nicht gebucht für ein Fahrzeug");
    // Beides offen: der Titel nennt beides, wie der Knopf im Anlagenverzeichnis (Review #3143)
    state.data.afaPending = [{ year: 2025, count: 1, vehicles: 1 }];
    html = render();
    expect(html).toContain("AfA und Privatnutzung 2025 buchen");
    expect(html).toContain("Noch nicht gebucht für eine Anlage und ein Fahrzeug");
  });
});

// Aufbau (#1253): „Zu erledigen“ zuerst, nach Dringlichkeit, lange Listen gekürzt wie jede Liste (TrimmedList, #355)
describe("Übersicht: Aufbau", () => {
  beforeEach(() => {
    state.data = fixture();
    state.einrichtung = null;
  });

  it("grüßt im Titel mit dem Vornamen, der Satz steht im Kopf vor den Aktionen (Handy) und unter dem Kopf (Desktop)", () => {
    const html = render();
    expect(html).toMatch(/<h1>(Guten Morgen, |Hallo, |Guten Abend, |Hallo, Nachteule )Max<\/h1>/);
    expect(html).not.toContain("<h1>Übersicht</h1>");
    const kopf = html.indexOf('class="begruessung begruessung-kopf"');
    const aktionen = html.indexOf('class="actions"');
    expect(kopf).toBeGreaterThan(html.indexOf("</h1>"));
    expect(kopf).toBeLessThan(aktionen);
    expect(html.indexOf('class="begruessung begruessung-fluss"')).toBeGreaterThan(aktionen);
  });

  it("zeigt bis zu sechs Aufgaben ganz, nach Dringlichkeit, und das vor den Kennzahlen", () => {
    state.data.kleinunternehmer = false;
    state.data.transit = 50000; // Warnung
    state.data.afaPending = [{ year: 2025, count: 2 }]; // Hinweis
    (state.data.invoices as { drafts: number }).drafts = 1; // Anstehendes
    (state.data.invoices as { openCount: number }).openCount = 1; // Kennzahlen sichtbar
    state.data.backup = { failed: [], overdue: false, state: "keins" }; // Anstehendes
    const html = render();
    // Voranmeldung ist überfällig (Fälligkeit 10.11.): nahe Frist vor der Warnung zum Geldtransit, dann die AfA, Anstehendes zuletzt
    const reihenfolge = ["Voranmeldung Oktober 2026 senden", "Geldtransit nicht ausgeglichen", "Abschreibung (AfA) 2025 buchen", "Backup einrichten"];
    const stellen = reihenfolge.map((titel) => html.indexOf(titel));
    expect(stellen.every((stelle) => stelle > 0)).toBe(true);
    expect(stellen).toEqual([...stellen].sort((a, b) => a - b));
    expect(html).toContain("1 Rechnungsentwurf");
    expect(html).toContain("ELSTER-Zertifikat hinterlegen");
    expect(html).not.toContain("trimmed-more");
    expect(html).not.toMatch(/<details|<summary/);
    expect(html.indexOf("Zu erledigen")).toBeLessThan(html.indexOf("Offene Forderungen"));
  });

  it("ab sieben Aufgaben stehen die fünf dringendsten da, der Rest hinter „n weitere“", () => {
    state.data.kleinunternehmer = false;
    state.data.transit = 50000;
    state.data.afaPending = [{ year: 2025, count: 2 }];
    (state.data.invoices as { drafts: number; overdueCount: number }).drafts = 1;
    (state.data.invoices as { overdueCount: number }).overdueCount = 2;
    state.data.backup = { failed: [], overdue: false, state: "keins" };
    const html = render();
    expect(sichtbar(html)).toContain("Geldtransit nicht ausgeglichen");
    expect(sichtbar(html)).toContain("Voranmeldung Oktober 2026 senden");
    expect(sichtbar(html)).toContain("2 Rechnungen überfällig");
    expect(html).toMatch(/aria-expanded="false" aria-controls="[^"]+">2 weitere<\/button>/);
    expect(sichtbar(html)).not.toContain("Backup einrichten");
    expect(weitere(html)).toContain("Backup einrichten");
  });

  it("die Voranmeldung steht als Aufgabe, nicht mehr zusätzlich als Knopf im Kopf", () => {
    state.data.kleinunternehmer = false;
    expect(render()).not.toContain("btn-ghost");
  });

  it("ist die Voranmeldung gesendet, bleibt der Weg dorthin als stiller Link im Kopf", () => {
    state.data.current = { status: "sent", kz83: 1900, sentAt: "2026-11-09T12:00:00Z" };
    const html = render();
    expect(html).toContain('class="btn btn-ghost"');
    // #1857 Weg 2: Der Zeitraum bleibt, die Übersicht sagt aber, dass er abgegeben ist
    expect(html).toContain("Voranmeldung Oktober 2026 · abgegeben</a>");
  });

  it("vierteljährlich gesendet: das Quartal trägt den Zusatz, ein Entwurf nicht (#1857)", () => {
    state.data.period = { year: 2026, month: 43 };
    state.data.current = { status: "sent", kz83: 1900, sentAt: "2026-10-09T12:00:00Z" };
    expect(render()).toContain("Voranmeldung 3. Quartal 2026 · abgegeben</a>");
    state.data.current = { status: "draft", kz83: 1900, sentAt: null };
    const html = render();
    expect(html).toContain("Voranmeldung 3. Quartal 2026</a>");
    expect(html).not.toContain("abgegeben");
  });

  it("leere Instanz: Knopf „Erste Rechnung schreiben“, keine Karten mit 0,00 €", () => {
    const html = render();
    expect(html).toContain("Erste Rechnung schreiben");
    expect(html).toContain('href="/rechnungen/neu"');
    expect(html).not.toContain("Offene Forderungen");
    expect(html).not.toContain("0,00");
  });

  it("mit Daten erscheinen die Karten, und der Knopf entfällt", () => {
    const invoices = state.data.invoices as { recent: unknown[]; openCount: number; openTotal: number };
    invoices.recent = [{ id: "r1", number: "2026-001", customer: "Nordwerk", gross: 11900, listStatus: "bezahlt" }];
    invoices.openCount = 1;
    invoices.openTotal = 11900;
    const html = render();
    expect(html).toContain("Offene Forderungen");
    expect(html).toContain("Umsatz Oktober (netto)");
    expect(html).not.toContain("Erste Rechnung schreiben");
  });

  // Jede Zahl allein reicht für die Kennzahlenreihe; sonst verschwänden Karten mit Zahlen (`ohneKennzahlen`)
  const konto = { id: "k1", name: "Girokonto", purpose: "geschaeft", balance: 0, balanceDate: null, openCount: 0, staleOpenCount: 0 };
  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ["festgeschriebene Rechnung", { recent: [{ id: "r1", number: "2026-001", customer: "Nordwerk", gross: 11900, listStatus: "bezahlt" }] }, {}],
    ["offene Forderung", { openCount: 1 }, {}],
    ["offene Verbindlichkeit", { payables: { total: 0, count: 1, overdueCount: 0, nextDue: null } }, {}],
    ["Umsatz im Vormonat", { revenuePreviousMonth: -5000 }, {}],
    ["Zahllast", {}, { computedKz83: -1900 }],
    ["Voranmeldung des Zeitraums", {}, { current: { status: "draft", kz83: 0, sentAt: null } }],
    ["Kontostand 0,00 €", { bank: [konto] }, {}],
  ])("Kennzahlen erscheinen schon mit %s allein", (_name, rechnungen, uebersicht) => {
    Object.assign(state.data, uebersicht);
    Object.assign(state.data.invoices as object, rechnungen);
    expect(render()).toContain("Umsatz Oktober (netto)");
  });

  // Beim Kleinunternehmer zeigt die Reihe kein Steuerkonto: Dessen Stand allein ergäbe nur Karten mit 0,00 €
  it("Kleinunternehmer mit Stand nur auf dem Steuerkonto: keine Karten mit 0,00 €", () => {
    (state.data.invoices as { bank: unknown[] }).bank = [{ ...konto, name: "Rücklage", purpose: "steuer", balance: 50000 }];
    const html = render();
    expect(html).not.toContain("Offene Forderungen");
    expect(html).not.toContain("0,00");
  });

  // Nahe Fristen (Voranmeldung, Bescheid, Zertifikat; bis 14 Tage) gehen vor, nach Fälligkeit; sonst verschwänden sie hinter den Warnungen
  // Kalendertage, nicht n * 24 Stunden: Sonst kippt es in den zwei Wochen vor der Zeitumstellung zwischen 23 und 1 Uhr
  const inTagen = (n: number) => {
    const tag = new Date(`${germanDay()}T12:00:00Z`);
    tag.setUTCDate(tag.getUTCDate() + n);
    return tag.toISOString().slice(0, 10);
  };

  it("Voranmeldung in 5 Tagen bleibt sichtbar, auch bei drei Warnungen davor (früher: Knopf im Kopf)", () => {
    const d = state.data as ReturnType<typeof fixture> & Record<string, unknown>;
    d.kleinunternehmer = false;
    d.dueDate = inTagen(5);
    d.transit = 50000;
    (d.invoices as { overdueCount: number; openCount: number }).overdueCount = 2;
    (d.invoices as { openCount: number }).openCount = 2;
    d.backup = { failed: [], overdue: true, state: "ok" };
    const html = render();
    expect(sichtbar(html)).toContain("Voranmeldung Oktober 2026 senden");
  });

  it("Einspruchsfrist morgen steht vor „Rechtsform festlegen“ und weiteren Warnungen", () => {
    const d = state.data as Record<string, unknown>;
    state.einrichtung = { fehlt: false, offen: ["rechtsform"] };
    d.transit = 50000;
    (d.invoices as { overdueCount: number; openCount: number }).overdueCount = 2;
    (d.invoices as { openCount: number }).openCount = 2;
    d.appeals = [{ id: "b1", veranlagungszeitraum: 2025, datenart: "ESB", fristende: inTagen(1) }];
    const html = render();
    expect(sichtbar(html)).toContain("Bescheid 2025 prüfen");
  });

  it("Fristen stehen nach Fälligkeit; rutscht die Voranmeldung hinter „n weitere“, bleibt der Weg als Knopf im Kopf", () => {
    const d = state.data as Record<string, unknown>;
    d.kleinunternehmer = false;
    d.dueDate = inTagen(5);
    // Fünf Bescheide bis Tag 4 vor der Voranmeldung an Tag 5, dazu das Zertifikat: sieben Aufgaben, fünf davon zu sehen
    d.appeals = [1, 2, 3, 4, 5].map((n) => ({ id: `b${n}`, veranlagungszeitraum: 2020 + n, datenart: "ESB", fristende: inTagen(Math.min(n, 4)) }));
    const html = render();
    const zuerst = sichtbar(html);
    expect(zuerst.indexOf("Bescheid 2021 prüfen")).toBeLessThan(zuerst.indexOf("Bescheid 2022 prüfen"));
    expect(zuerst).toContain("Bescheid 2025 prüfen");
    expect(zuerst).not.toContain("Voranmeldung Oktober 2026 senden");
    expect(weitere(html)).toContain("Voranmeldung Oktober 2026 senden");
    expect(zuerst).toContain('class="btn btn-ghost"');
  });

  // Platzt die Lastschrift, gilt die Steuer nicht als am Fälligkeitstag entrichtet (§ 224 Abs. 2 Nr. 3 AO), es drohen Säumniszuschläge (§ 240 AO)
  it("Steuerkonto deckt die Zahllast nicht: die Fälligkeit zählt als Frist und geht der späteren Voranmeldung vor", () => {
    const d = state.data as Record<string, unknown>;
    d.kleinunternehmer = false;
    d.dueDate = inTagen(5);
    d.computedKz83 = 100000;
    (d.invoices as { bank: unknown[] }).bank = [
      { id: "s1", name: "Rücklage", purpose: "steuer", balance: 20000, balanceDate: null, openCount: 0, staleOpenCount: 0 },
    ];
    d.appeals = [1, 2].map((n) => ({ id: `b${n}`, veranlagungszeitraum: 2020 + n, datenart: "ESB", fristende: inTagen(n) }));
    const zuerst = sichtbar(render());
    expect(zuerst).toContain("Steuerkonto Rücklage deckt die Zahllast nicht");
    expect(zuerst).toContain("Es fehlen 800,00");
    expect(zuerst.indexOf("Bescheid 2022 prüfen")).toBeLessThan(zuerst.indexOf("deckt die Zahllast nicht"));
  });

  /** Fünf Warnungen und das Zertifikat: Mit der Voranmeldung sind es sieben Aufgaben, fünf davon zu sehen */
  const fuenfWarnungen = () => {
    const d = state.data as ReturnType<typeof fixture> & Record<string, unknown>;
    d.kleinunternehmer = false;
    d.transit = 50000;
    (d.invoices as { overdueCount: number; openCount: number }).overdueCount = 2;
    (d.invoices as { openCount: number }).openCount = 2;
    (d as Record<string, unknown>).companyIssues = ["Steuernummer fehlt"];
    (d as Record<string, unknown>).backup = { failed: [{ kind: "backup", run: { at: "2026-11-01T03:00:00Z", message: null } }], overdue: true, state: "ok" };
    return d;
  };

  it("eine ferne Frist (25 Tage) kommt nach den Warnungen, der Kopfknopf bleibt", () => {
    fuenfWarnungen().dueDate = inTagen(25);
    const html = render();
    expect(sichtbar(html)).not.toContain("Voranmeldung Oktober 2026 senden");
    expect(weitere(html)).toContain("Voranmeldung Oktober 2026 senden");
    expect(sichtbar(html)).toContain('class="btn btn-ghost"');
  });

  it.each([
    [14, true],
    [15, false],
  ])("die Grenze der nahen Frist: in %i Tagen vorn = %s", (tage, vorn) => {
    fuenfWarnungen().dueDate = inTagen(tage);
    expect(sichtbar(render()).includes("Voranmeldung Oktober 2026 senden")).toBe(vorn);
  });

  describe("Grenze der nahen Frist rund um die Zeitumstellung", () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ["Frühjahr, 23:30 MEZ", "2027-03-20T22:30:00Z"],
      ["Herbst, 00:30 MESZ", "2026-10-19T22:30:00Z"],
    ])("%s: 14 Tage vorn, 15 nicht", (_name, jetzt) => {
      vi.setSystemTime(new Date(jetzt));
      fuenfWarnungen();
      for (const [tage, vorn] of [
        [14, true],
        [15, false],
      ] as const) {
        (state.data as Record<string, unknown>).dueDate = inTagen(tage);
        expect(sichtbar(render()).includes("Voranmeldung Oktober 2026 senden"), `in ${tage} Tagen`).toBe(vorn);
      }
    });
  });
});

describe("Übersicht: USt-IdNr. laut BZSt nicht gültig (#1489)", () => {
  beforeEach(() => {
    state.data = fixture();
  });

  it("nennt Kunde, Nummer und Meldung als Aufgabe mit Link zum Kontakt", () => {
    state.data.ustIdUngueltig = [
      { contactId: "c1", kontakt: "Donaublick GmbH", nummer: "ATU12345678", meldung: "Nicht mehr gültig; gültig war sie vom 2019-03-01 bis 2026-03-10" },
    ];
    const html = render();
    expect(html).toContain("USt-IdNr. von Donaublick GmbH laut BZSt nicht gültig");
    expect(html).toContain("ATU12345678: Nicht mehr gültig; gültig war sie vom 2019-03-01 bis 2026-03-10");
    expect(html).toContain('<a href="/kontakte/c1" class="todo">');
  });

  it("ohne ungültige Nummer keine Aufgabe dazu", () => {
    expect(render()).not.toContain("laut BZSt nicht gültig");
  });
});

describe("Übersicht: offene Belege (#3401)", () => {
  beforeEach(() => {
    state.data = fixture();
  });

  it("mit offenen Belegen steht „N Belege zu prüfen“ unter „Zu erledigen“ und führt zur Liste „Zu prüfen“", () => {
    state.data.belegeOffen = 4;
    const html = render();
    expect(sichtbar(html)).toContain("4 Belege zu prüfen");
    expect(html).toContain('<a href="/belege?status=pruefen" class="todo">');
  });

  it("ohne offene Belege fehlt der Eintrag", () => {
    state.data.belegeOffen = 0;
    expect(render()).not.toContain("Belege zu prüfen");
  });
});
