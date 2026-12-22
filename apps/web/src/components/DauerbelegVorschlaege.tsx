import { formatEuro, type Suggestion } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { Fragment, type ReactNode } from "react";
import { formatDate } from "../lib/format.ts";
import { MatchSummary } from "./MatchSummary.tsx";

/**
 * Bankabgleich: ungebuchte Belege aus Dauerbelegen mit passendem Betrag. Gebucht wird erst auf Klick, zusammen mit der
 * Zuordnung; wer erst prüfen will, öffnet den Beleg. Mit § 13b oder Erwerb bleibt nur das Prüfen: Gebucht wird auf der
 * Belegseite, deren Rückfrage bei § 13b EU und Erwerb die USt-IdNr. beim BZSt prüft (#1595). `aktion` stellt den Knopf,
 * am ersten Beleg mit dem Menü der übrigen Wege.
 */
export function DauerbelegVorschlaege({
  suggestions,
  gegenpartei,
  busy,
  onBook,
  aktion = (knopf) => knopf,
}: {
  suggestions: (Suggestion & { selfAssessed: boolean })[];
  /** Name am Umsatz; heißt der Lieferant anders, steht er dabei */
  gegenpartei?: string | null;
  busy: boolean;
  onBook: (documentId: string) => void;
  aktion?: (knopf: ReactNode) => ReactNode;
}) {
  const erster = suggestions.find((s) => !s.selfAssessed);
  return suggestions.map((s) => {
    const beleg = (text: string, className?: string) => (
      <Link to="/belege/$id" params={{ id: s.item.id }} className={className}>
        {text}
      </Link>
    );
    const knopf = s.selfAssessed ? (
      beleg("Beleg prüfen", "btn")
    ) : (
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onBook(s.item.id)}>
        Buchen und zuordnen
      </button>
    );
    return (
      <Fragment key={s.item.id}>
        <MatchSummary
          label="Dauerbeleg"
          title={beleg(s.item.number || s.item.partyName)}
          rows={[
            ["Lieferant", s.item.number && s.item.partyName !== gegenpartei && s.item.partyName],
            ["Fällig", s.item.dueDate && formatDate(s.item.dueDate)],
            ["Offen", Math.abs(s.item.open) !== Math.abs(s.amount) && formatEuro(Math.abs(s.item.open))],
          ]}
          reasons={[`Vom ${formatDate(s.item.date)}, noch nicht gebucht`, ...s.reasons]}
          note={
            s.selfAssessed
              ? "Mit § 13b oder innergemeinschaftlichem Erwerb buchst du den Beleg auf der Belegseite."
              : "Bucht den Beleg wie „Buchen“ auf der Belegseite und danach Verbindlichkeiten an Bank."
          }
        />
        <div className="tx-aktion">{s === erster ? aktion(knopf) : knopf}</div>
      </Fragment>
    );
  });
}
