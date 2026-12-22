import { NewTabLink } from "../../../components/NewTabLink.tsx";

/**
 * Was in den Sonderbetrieb gehört (#2541): Eine Sondervergütung ist in der GbR Betriebsausgabe und
 * kommt hier zusätzlich zum Gesellschafter. Als Entnahme oder Gewinnvorab gebucht, mindert sie den Gewinn nicht; dann
 * zählte sie hier doppelt. Vorabgewinne bildet Haben nicht ab (#2541); beim Anteil am
 * Gewerbesteuer-Messbetrag zählen sie nicht (§ 35 Abs. 2 Satz 2 EStG).
 */
export function SonderbetriebHinweis() {
  return (
    <div className="small muted stack" style={{ gap: 4 }}>
      <p style={{ margin: 0 }}>
        <strong>Sondervergütung:</strong> was die GbR einem Gesellschafter für seine Arbeit, ein Darlehen oder ein überlassenes Wirtschaftsgut zahlt, etwa Miete
        für sein Büro. In der Anlage EÜR der GbR bleibt das Betriebsausgabe; hier erfasst du es zusätzlich, damit es in der Feststellung bei ihm zählt. Ist die
        Zahlung als Entnahme oder Gewinnvorab gebucht, erfasse sie hier nicht, sonst zählt sie doppelt.
      </p>
      <p style={{ margin: 0 }}>
        <strong>Sonderbetriebseinnahmen und -ausgaben</strong> hat der Gesellschafter selbst für die GbR, etwa für sein eigenes Auto. Sie stehen nicht in der
        Anlage EÜR der GbR.
      </p>
      <p style={{ margin: 0 }}>
        <strong>Vorabgewinn:</strong> Eine als Entnahme ausgezahlte Tätigkeitsvergütung kann Vorabgewinn sein. Vorabgewinne bildet Haben nicht ab; die
        Feststellung passt du dann außerhalb an. Beim Anteil am Gewerbesteuer-Messbetrag sind sie nicht zu berücksichtigen (
        <NewTabLink href="https://www.gesetze-im-internet.de/estg/__35.html">§ 35 Abs. 2 Satz 2 EStG</NewTabLink>
        ).
      </p>
    </div>
  );
}
