import { quoteRevisionProblem } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { QuoteStatus } from "../../../components/QuoteStatus.tsx";
import type { Detail } from "./-finales-angebot.tsx";

/**
 * Kopf der Seite: Überschrift mit Status, darunter der Bezug zur vorigen und nächsten Fassung (#1570), rechts PDF-Download,
 * Kopieren und „Neue Revision“. Gibt es den Entwurf der nächsten Revision schon, führt der Knopf dorthin. Geht keine Revision
 * mehr, fehlt der Knopf und der Grund steht unter dem Kopf (DESIGN.md, Gesperrte Knöpfe); bei einer ersetzten Fassung nennt
 * ihn schon der Link auf die Nachfolgerin. Auch mit Entwurf: Wird die Fassung danach angenommen, lässt er sich nicht mehr
 * festschreiben, der Grund steht dann neben dem Link, über den man den Entwurf löscht.
 */
export function QuoteHead({ data, busy, onCopy }: { data: Detail; busy: boolean; onCopy: (revision: boolean) => void }) {
  const { quote, invoice, listStatus, revisions, billing, orderConfirmations } = data;
  const nextDraft = revisions.next?.status === "draft" ? revisions.next : null;
  const followUps = { invoice: billing.some((b) => !b.cancelled), orderConfirmation: orderConfirmations.length > 0 };
  const revisionProblem = quoteRevisionProblem(quote, followUps);
  const canRevise = !nextDraft && revisionProblem === null;
  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">
          <Link to="/angebote">Angebote</Link> › Angebot
        </div>
        {/* Status neben der Überschrift wie bei der Rechnung: bleibt mit dem stehenden Kopf sichtbar */}
        <div className="title-with-status">
          <h1>Angebot {quote.number}</h1>
          {/* Ohne replacedBy: Wodurch ersetzt, sagt der Link darunter */}
          <QuoteStatus quote={{ listStatus, validUntil: quote.validUntil, invoiceNumber: invoice?.number ?? null }} />
        </div>
        <QuoteVersions revisions={revisions} />
        {revisionProblem && revisions.next?.status !== "final" && (
          <p className="small muted" style={{ margin: 0 }}>
            {revisionProblem}
          </p>
        )}
      </div>
      <div className="actions">
        <a className="btn" href={`/api/angebot/${quote.id}?download`}>
          PDF herunterladen
        </a>
        <button type="button" className="btn" onClick={() => onCopy(false)} disabled={busy}>
          Kopieren
        </button>
        {nextDraft && (
          <Link className="btn" to="/angebote/$id" params={{ id: nextDraft.id }}>
            Revision {nextDraft.revision} bearbeiten
          </Link>
        )}
        {canRevise && (
          <button type="button" className="btn" onClick={() => onCopy(true)} disabled={busy}>
            Neue Revision
          </button>
        )}
      </div>
    </div>
  );
}

/** Vorige und nächste festgeschriebene Fassung als Links; der Entwurf der nächsten steht als Knopf rechts */
function QuoteVersions({ revisions }: { revisions: Detail["revisions"] }) {
  const { previous, next } = revisions;
  const nextFinal = next?.status === "final" ? next : null;
  if (!previous && !nextFinal) return null;
  return (
    <p className="small muted" style={{ margin: 0 }}>
      {previous && (
        <>
          Ersetzt{" "}
          <Link to="/angebote/$id" params={{ id: previous.id }}>
            {previous.number}
          </Link>
        </>
      )}
      {previous && nextFinal && " · "}
      {nextFinal && (
        <>
          Ersetzt durch{" "}
          <Link to="/angebote/$id" params={{ id: nextFinal.id }}>
            {nextFinal.number}
          </Link>
        </>
      )}
    </p>
  );
}
