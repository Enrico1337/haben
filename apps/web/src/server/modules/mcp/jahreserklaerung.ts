import { euerEinesBetriebs, euerForYear } from "../auswertungen/index.ts";
import { annualOverview } from "../jahreserklaerung/index.ts";
import { euro, link, type McpTool, tool, yearSchema } from "./werkzeug.ts";
import { kalenderjahr } from "@haben/core";
import { z } from "zod";
import { McpError } from "./tokens.ts";

/*
 * Werkzeuge zum Jahr: euer (Einnahmen-Überschuss-Rechnung) und jahreserklaerung.
 */

export const JAHRESERKLAERUNG_TOOLS: McpTool[] = [
  tool({
    name: "euer",
    title: "Einnahmen-Überschuss-Rechnung",
    description:
      "EÜR eines Jahres: Betriebseinnahmen und -ausgaben je Posten, Gewinn und die Monatswerte (netto). Ohne Jahr das laufende. " +
      "Mit betrieb (Name oder id, nur bei eingeschalteten Betrieben) die Zeilen dieses Betriebs ohne Monatswerte, dazu ohneZuordnung: " +
      "die Wirkung auf den Gewinn, die Haben dem Rückfall-Betrieb mangels Kostenstelle zurechnet.",
    scope: "haben:lesen",
    input: { jahr: yearSchema.optional(), betrieb: z.string().trim().min(1).optional() },
    run: async ({ jahr, betrieb }, { today }) => {
      // Kalenderjahr: Veranlagungszeitraum der Jahreserklärung
      const year = jahr ?? kalenderjahr(today);
      const je = betrieb === undefined ? null : await euerEinesBetriebs(year, betrieb);
      if (je && "fehler" in je) throw new McpError(je.fehler);
      const euer = je ? je.euer.euer : await euerForYear(year);
      const lines = (items: typeof euer.einnahmen) => items.map((l) => ({ posten: l.label, betrag: euro(l.amount), ...(l.note ? { hinweis: l.note } : {}) }));
      return {
        jahr: year,
        einnahmen: lines(euer.einnahmen),
        ausgaben: lines(euer.ausgaben),
        summeEinnahmen: euro(euer.totalEinnahmen),
        summeAusgaben: euro(euer.totalAusgaben),
        gewinn: euro(euer.gewinn),
        bewirtungNichtAbziehbar: euro(euer.bewirtungNichtAbziehbar),
        geschenkeNichtAbziehbar: euro(euer.geschenkeNichtAbziehbar),
        gewerbesteuerNichtAbziehbar: euro(euer.gewerbesteuerNichtAbziehbar),
        ...(je
          ? { betrieb: je.betrieb.name, ohneZuordnung: euro(je.euer.ohneZuordnung), ...(je.euer.hinweise.length ? { hinweise: je.euer.hinweise } : {}) }
          : {
              monate: euer.monthly.einnahmen.map((einnahmen, i) => ({
                monat: i + 1,
                einnahmen: euro(einnahmen),
                ausgaben: euro(euer.monthly.ausgaben[i] ?? 0),
              })),
            }),
        link: link("/auswertungen"),
      };
    },
  }),

  tool({
    name: "jahreserklaerung",
    title: "Jahreserklärungen",
    description:
      "Stand der Jahreserklärungen eines Jahres (Umsatzsteuererklärung, Anlage EÜR): was noch fehlt oder zu prüfen ist, was schon " +
      "gesendet wurde, dazu im Einzelunternehmen der Gewinn für Anlage S bzw. G der Einkommensteuer. Die Einkommensteuererklärung " +
      "selbst gibt man in Mein ELSTER ab; Haben rechnet keine Einkommensteuer. Ohne Jahr das Vorjahr.",
    scope: "haben:lesen",
    input: { jahr: yearSchema.optional() },
    run: async ({ jahr }, { today }) => {
      // Kalenderjahr: Veranlagungszeitraum der Jahreserklärung
      const year = jahr ?? kalenderjahr(today) - 1;
      const overview = await annualOverview(year, today);
      // Mit Zeitraum führt der Link auf den betroffenen Voranmeldungszeitraum statt auf den laufenden (#869)
      const issues = (list: { tone: string; text: string; link?: string; zeitraum?: string }[]) =>
        list.map((i) => ({ art: i.tone, hinweis: i.text, ...(i.link ? { link: link(i.zeitraum ? `/umsatzsteuer/${i.zeitraum}` : i.link) } : {}) }));
      const sent = (s: { createdAt: Date } | null) => (s ? { gesendetAm: s.createdAt } : null);
      const { est } = overview;
      return {
        jahr: year,
        versteuerung: overview.versteuerung,
        umsatzsteuererklaerung: {
          steuer: euro(overview.ust.steuer),
          abschlusszahlung: euro(overview.ust.abschluss),
          monateOhneVoranmeldung: overview.ust.missingMonths,
          hinweise: issues(overview.ust.issues),
          gesendet: sent(overview.ust.sent),
        },
        euer: {
          einnahmen: euro(overview.euer.einnahmen),
          ausgaben: euro(overview.euer.ausgaben),
          gewinn: euro(overview.euer.gewinn),
          hinweise: issues(overview.euer.issues),
          gesendet: sent(overview.euer.sent),
        },
        fuerDieEinkommensteuer: est
          ? {
              anlage: est.einkunftsart === "gewerbe" ? "G" : est.einkunftsart === "selbstaendig" ? "S" : null,
              taetigkeit: est.taetigkeit,
              gewinn: euro(est.gewinn),
              hinweise: issues(est.issues),
            }
          : null,
        link: link(`/jahreserklaerung/${year}`),
      };
    },
  }),
];
