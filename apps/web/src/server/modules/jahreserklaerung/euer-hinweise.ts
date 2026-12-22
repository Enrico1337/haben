import { EUER_IAB_KORREKTUREN, euerVorzeichenMeldungen } from "@haben/elster";
import { offeneAfaText } from "../../../lib/offene-afa.ts";
import { arbeitszimmerIssues } from "./arbeitszimmer-hinweise.ts";
import type { EuerYear, Issue, IssueOptions } from "./typen.ts";

type EuerOptionen = IssueOptions & {
  /** Die Gewerbesteuer kann trotz leerer EÜR eigene Beträge haben, etwa einen festgestellten Verlustvortrag. */
  gewstMitWerten?: boolean;
};

export function euerIssues(data: EuerYear, { vermerkt = false, gewstMitWerten = false }: EuerOptionen = {}): Issue[] {
  const issues: Issue[] = [];
  for (const text of data.importHinweise) issues.push({ tone: "hinweis", text });
  // Gezahlte und erstattete Umsatzsteuer nehmen kein Vorzeichen an. Ein negativer Saldo wird umgegliedert (#933, #708).
  for (const text of data.ustUmgliederung) issues.push({ tone: "hinweis", text, link: "/bank" });
  // Rückfall: bliebe danach ein negativer Betrag übrig, lehnt ERiC beim Senden ab (#708)
  for (const text of euerVorzeichenMeldungen(data.figures, data.year)) issues.push({ tone: "fehler", text, link: "/bank" });
  if (data.pendingAssets + data.pendingVehicles > 0) {
    issues.push({
      tone: "fehler",
      text: `Für ${offeneAfaText({ anlagen: data.pendingAssets, fahrzeuge: data.pendingVehicles })} ist die AfA bzw. Privatnutzung des Jahres noch nicht gebucht; Entnahmen und Anlagenverzeichnis wären unvollständig.`,
      link: "/anlagen",
      aktion: "afa-buchen",
    });
  }
  // Siehe ustIssues: der Vermerk „außerhalb von Haben abgegeben“ ersetzt die Meldung über Habens leere Daten
  if (data.offeneIabReste > 0)
    issues.push({ tone: "fehler", text: "Offene Investitionsabzugsbeträge mit abgelaufener Frist sind im Abzugsjahr zu korrigieren.", link: "/anlagen" });
  if (data.offeneIabPruefungen > 0) issues.push({ tone: "fehler", text: "Beim Investitionsabzugsbetrag fehlen Angaben zur Prüfung.", link: "/anlagen" });
  if (!vermerkt && !gewstMitWerten && data.einnahmen === 0 && data.ausgaben === 0 && !EUER_IAB_KORREKTUREN.some((feld) => data.figures[feld]))
    issues.push({ tone: "fehler", text: "Keine Betriebseinnahmen und -ausgaben im Jahr." });
  if (data.lohnUmJahreswechsel > 0) {
    issues.push({
      tone: "hinweis",
      text: `${data.lohnUmJahreswechsel === 1 ? "Eine Lohnzahlung liegt" : `${data.lohnUmJahreswechsel} Lohnzahlungen liegen`} zwischen 22. Dezember und 10. Januar. Regelmäßig wiederkehrende Ausgaben gehören dann in das Jahr, zu dem sie wirtschaftlich gehören (§ 11 Abs. 2 Satz 2 EStG), etwa die Lohnsteuer für Dezember. Haben zählt sie am Tag der Zahlung; prüfe die Zuordnung mit der Steuerberatung.`,
      link: "/bank",
    });
  }
  if (data.ustUmJahreswechsel > 0) {
    issues.push({
      tone: "hinweis",
      text: `${data.ustUmJahreswechsel === 1 ? "Eine Zahlung" : `${data.ustUmJahreswechsel} Zahlungen`} „Umsatzsteuer früherer Jahre“ zwischen 22. Dezember und 10. Januar. Eine Abschlusszahlung zählt im Jahr der Zahlung. Ist es die Vorauszahlung für Dezember bzw. das vierte Quartal, ordne sie der Voranmeldung zu: Ohne Dauerfristverlängerung ist sie am 10. Januar fällig, und Haben zählt sie dann im Vorjahr (§ 11 Abs. 2 Satz 2 EStG).`,
      link: "/bank",
    });
  }
  if (data.vorauszahlungHinweis) issues.push({ tone: "hinweis", text: data.vorauszahlungHinweis, link: "/bank" });
  issues.push(...arbeitszimmerIssues(data));
  return issues;
}
