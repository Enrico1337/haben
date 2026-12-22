import { tabTitel } from "../../../../lib/tab-titel.ts";
import { DUNNING_LEVELS, daysOverdue, formatEuro, type DunningLevel } from "@haben/core";
import { Link, createFileRoute } from "@tanstack/react-router";
import { InvoiceTabs } from "../../../../components/InvoiceTabs.tsx";
import { formatDate } from "../../../../lib/format.ts";
import { useBereichAktiv } from "../../../../lib/use-bereich.ts";
import { getOverdue } from "../../../../server/functions/dunning.ts";
import { fremdeStufe, fristText, tageText } from "./-mahnung-texte.ts";
import { NewTabLink } from "../../../../components/NewTabLink.tsx";

export const Route = createFileRoute("/_app/rechnungen/mahnwesen/")({
  loader: () => getOverdue(),
  head: () => ({ meta: [{ title: tabTitel("Mahnwesen") }] }),
  component: DunningPage,
});

function DunningPage() {
  const { items, today } = Route.useLoaderData();
  const mahnwesen = useBereichAktiv("mahnwesen");
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/rechnungen">Rechnungen</Link> › Mahnwesen
          </div>
          <h1>Mahnwesen</h1>
        </div>
      </div>
      <InvoiceTabs />
      <section className="card" aria-label="Überfällige Rechnungen">
        {items.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Keine überfälligen Rechnungen. Ob eine Rechnung bezahlt ist, ergibt sich aus den Zuordnungen im Bankabgleich.
          </p>
        ) : (
          <div className="table">
            <div className="table-row head dunning-cols">
              <div>Rechnung</div>
              <div>Kunde</div>
              <div>Überfällig</div>
              <div className="num">Offen</div>
              <div>Zuletzt</div>
              <div />
            </div>
            {items.map((invoice) => (
              <div key={invoice.id} className="table-row dunning-cols">
                <div className="mono small">
                  <Link to="/rechnungen/$id" params={{ id: invoice.id }}>
                    {invoice.number}
                  </Link>
                </div>
                <div>{invoice.customer}</div>
                <div className="small">
                  {tageText(daysOverdue(invoice.dueDate, today))}
                  <span className="overdue-word"> überfällig</span>
                  <div className="muted">fällig {formatDate(invoice.dueDate)}</div>
                </div>
                <div className="num">{formatEuro(invoice.open)}</div>
                <div className="small">
                  {invoice.lastDunning ? (
                    <>
                      <NewTabLink href={`/api/mahnung/${invoice.lastDunning.id}`}>{DUNNING_LEVELS[invoice.lastDunning.level as DunningLevel].label}</NewTabLink>{" "}
                      vom {formatDate(invoice.lastDunning.date)}
                      <div className="muted">{fristText(invoice.waiting, invoice.lastDunning.dueDate)}</div>
                    </>
                  ) : invoice.importedDunning ? (
                    <>
                      {invoice.importedDunning.fileId ? (
                        <NewTabLink href={`/api/archiv/mahnungsdatei/${invoice.importedDunning.fileId}`}>
                          {fremdeStufe(invoice.importedDunning.source, invoice.importedDunning.sourceLevel)}
                        </NewTabLink>
                      ) : (
                        fremdeStufe(invoice.importedDunning.source, invoice.importedDunning.sourceLevel)
                      )}{" "}
                      vom {formatDate(invoice.importedDunning.date)}
                      {invoice.importedDunning.dueDate && <div className="muted">{fristText(invoice.waiting, invoice.importedDunning.dueDate)}</div>}
                    </>
                  ) : (
                    <span className="muted">noch nicht gemahnt</span>
                  )}
                </div>
                <div style={{ textAlign: "right" }}>
                  {invoice.abgetreten ? (
                    <span className="small muted">Forderung abgetreten</span>
                  ) : mahnwesen ? (
                    <Link to="/rechnungen/mahnwesen/$id" params={{ id: invoice.id }} className="btn btn-sm">
                      {DUNNING_LEVELS[invoice.nextLevel].label}
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <p className="small muted">
        Mahngebühr, Frist und Basiszinssatz stellst du in den{" "}
        <Link to="/einstellungen" search={{ bereich: "firma" }} hash="company-dunning">
          Einstellungen
        </Link>{" "}
        ein.
      </p>
    </>
  );
}
