import { DUNNING_LEVELS, formatEuro, positionNumbers, type DunningLevel } from "@haben/core";
import { Link, useNavigate, useRouter, getRouteApi } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { DeliveryNotesCard } from "../../../components/DeliveryNotesCard.tsx";
import { InvoiceAttachments } from "../../../components/InvoiceAttachments.tsx";
import { RechnungVerrechnung } from "../../../components/RechnungVerrechnung.tsx";
import { SendMailForm } from "../../../components/SendMail.tsx";
import { formatDate, formatDateTime } from "../../../lib/format.ts";
import { zeigtZahlungskarte } from "../../../lib/invoice.ts";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { useAction } from "../../../lib/use-action.ts";
import { useBereichAktiv } from "../../../lib/use-bereich.ts";
import type { CorrectionSelection } from "../../../server/modules/rechnungen/index.ts";
import { cancelFinalInvoice, correctFinalInvoice } from "../../../server/functions/invoices.ts";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { KorrekturAktionen } from "../../../components/KorrekturAktionen.tsx";
import { OutcomeStatus } from "../../../components/Status.tsx";
import { PdfVorschau } from "../../../components/PdfVorschau.tsx";
import { Payments, WriteOffs } from "./-rechnung-zahlungen.tsx";
import { beimKunden, type Detail, naechsterSchritt, titleOf, versendet } from "./-rechnung-daten.ts";
import { Korrekturen } from "./-rechnung-korrekturen.tsx";
import { RechnungKopf } from "./-rechnung-kopf.tsx";
import { RechnungAngaben } from "./-rechnung-angaben.tsx";
import { NewTabLink } from "../../../components/NewTabLink.tsx";

const route = getRouteApi("/_app/rechnungen/$id");

export function FinalInvoice({ data }: { data: Detail }) {
  const { invoice, correctedBy } = data;
  // Die Steuerberatung sieht die Rechnung, ändert und versendet aber nichts
  const inhaber = route.useRouteContext().user.role === "inhaber";
  const mahnwesen = useBereichAktiv("mahnwesen");
  // Ausgeblendete Lieferscheine (Einstellungen › Bereiche) nehmen Karte und Knopf mit; vorhandene bleiben sichtbar
  const lieferscheine = useBereichAktiv("/lieferscheine");
  // Ohne Kasse im Menü auch kein Weg zur Barzahlung; gebuchte Barzahlungen bleiben in der Liste
  const kasse = useBereichAktiv("/kasse");
  const router = useRouter();
  const { busy, notice, run } = useAction();
  /** Was gerade per E-Mail versendet wird: die Rechnung oder eine Mahnung */
  const [mailing, setMailing] = useState<{ kind: "rechnung" | "mahnung"; id: string } | null>(null);
  const [mailNotice, setMailNotice] = useState<string | null>(null);
  const startMail = (kind: "rechnung" | "mahnung", id: string) => {
    setMailNotice(null);
    setMailing({ kind, id });
  };
  const mailDone = (message: string) => {
    setMailing(null);
    setMailNotice(message);
    void router.invalidate();
  };
  const cancelled = correctedBy.find((c) => c.kind === "storno" && c.status === "final");
  const canAmend = inhaber && invoice.kind === "rechnung" && !cancelled;
  // Die Steuerberatung hat keinen nächsten Schritt: Sie sendet und mahnt nicht
  const schritt = inhaber ? naechsterSchritt({ listStatus: data.listStatus, beimKunden: beimKunden(data), mahnwesen: mahnwesen && !invoice.factoring }) : null;

  return (
    <>
      <RechnungKopf data={data} inhaber={inhaber} action={{ busy, run }} cancelled={cancelled} />
      <NoticeBanner notice={notice} />

      <div className="grid-main">
        <PdfVorschau src={`/api/rechnung/${invoice.id}/pdf`} title={`PDF der Rechnung ${invoice.number}`} />
        <div className="stack">
          <RechnungAngaben data={data} cancelled={cancelled} />

          <InvoiceAttachments ownerId={invoice.id} attachments={data.attachments} editable={false} canAdd={inhaber} />

          <MailKarte
            data={data}
            inhaber={inhaber}
            primaer={schritt === "senden"}
            formOffen={mailing?.kind === "rechnung"}
            notice={mailNotice}
            onSend={() => startMail("rechnung", invoice.id)}
            onDone={mailDone}
          />

          <Mahnverlauf
            data={data}
            inhaber={inhaber}
            mahnwesen={mahnwesen}
            primaer={schritt === "mahnen"}
            mailingId={mailing?.kind === "mahnung" ? mailing.id : undefined}
            onMail={(id) => startMail("mahnung", id)}
            onMailDone={mailDone}
          />

          {inhaber && zeigtZahlungskarte(invoice.kind, data.payments.length, data.open) && (
            <Payments
              invoiceId={invoice.id}
              payments={data.payments}
              open={data.open}
              cashable={kasse && invoice.kind !== "storno" && invoice.currency === "EUR"}
              zahlungVonHand={data.zahlungVonHand}
            />
          )}

          {inhaber && invoice.kind !== "storno" && (data.open > 0 || data.writeOffs.length > 0) && (
            <WriteOffs invoiceId={invoice.id} open={data.open} ausbuchbar={data.ausbuchbar} writeOffs={data.writeOffs} />
          )}

          {invoice.status === "final" && invoice.kind !== "storno" && <RechnungVerrechnung invoiceId={invoice.id} readOnly={!inhaber} />}

          {/* Lieferscheine aus der Rechnung (#2995), nur für den Inhaber wie die Seiten der Lieferscheine */}
          {inhaber && invoice.kind === "rechnung" && (lieferscheine || data.deliveryNotes.length > 0) && (
            <DeliveryNotesCard notes={data.deliveryNotes} quelle={{ invoiceId: invoice.id }} canCreate={lieferscheine} />
          )}

          {correctedBy.length > 0 && <Korrekturen correctedBy={correctedBy} />}

          {canAmend && <Korrigieren data={data} action={{ busy, run }} />}
        </div>
      </div>
    </>
  );
}

/** Versand der Rechnung per E-Mail und das Protokoll dazu; „Rechnung senden“ ist die Hauptaktion, solange das der nächste Schritt ist */
function MailKarte({
  data,
  inhaber,
  primaer,
  formOffen,
  notice,
  onSend,
  onDone,
}: {
  data: Detail;
  inhaber: boolean;
  primaer: boolean;
  formOffen: boolean;
  notice: string | null;
  onSend: () => void;
  onDone: (message: string) => void;
}) {
  const { invoice } = data;
  return (
    <section className="card" aria-labelledby="mail-heading">
      <h2 id="mail-heading">Per E-Mail</h2>
      {data.mails.length > 0 ? (
        data.mails.map((m) => (
          <div key={m.id} className="history-row">
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {m.kind === "mahnung" ? "Mahnung" : titleOf(invoice)} an {m.recipient}
              <span className="small muted" style={{ display: "block" }}>
                {formatDateTime(m.createdAt)}
                {!m.ok && ` · ${m.error}`}
                {m.ok && m.sentFolder && ` · abgelegt in „${m.sentFolder}“`}
                {m.ok && m.sentFolderError && ` · ${m.sentFolderError}`}
              </span>
              {m.attachments.length > 0 && (
                <span className="small muted" style={{ display: "block" }}>
                  Anhang: {m.attachments.join(", ")}
                </span>
              )}
            </span>
            <OutcomeStatus ok={m.ok}>{m.ok ? "Gesendet" : "Fehlgeschlagen"}</OutcomeStatus>
          </div>
        ))
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Noch nicht per E-Mail versendet.
        </p>
      )}
      {notice && (
        <div className="banner banner-ok" role="status">
          {notice}
        </div>
      )}
      {!inhaber ? null : formOffen ? (
        <SendMailForm kind="rechnung" id={invoice.id} onDone={onDone} />
      ) : (
        <div className="actions">
          <button type="button" className={primaer ? "btn btn-primary" : "btn"} onClick={onSend}>
            {versendet(data.mails) ? "Erneut senden" : `${titleOf(invoice)} senden`}
          </button>
        </div>
      )}
    </section>
  );
}

/** Storno oder Rechnungskorrektur; das Storno erst nach der Rückfrage mit Nummer, Kunde und Betrag. Danach geht es zum neuen Beleg */
function Korrigieren({ data, action }: { data: Detail; action: Pick<ReturnType<typeof useAction>, "busy" | "run"> }) {
  const { invoice, correctedBy } = data;
  const router = useRouter();
  const navigate = useNavigate();
  const cancel = useServerFn(cancelFinalInvoice);
  const correct = useServerFn(correctFinalInvoice);
  const [confirming, setConfirming] = useState(false);
  const onCancel = () => {
    void action.run(async () => {
      const storno = await cancel({ data: invoice.id });
      await router.invalidate();
      await navigate({ to: "/rechnungen/$id", params: { id: storno.id } });
    });
  };
  const onCorrect = (selection?: CorrectionSelection) =>
    action.run(async () => {
      const draft = await correct({ data: { id: invoice.id, selection } });
      await navigate({ to: "/rechnungen/$id", params: { id: draft.id } });
    });
  const buyer = invoice.buyer as { name: string } | null;
  const nummern = positionNumbers(data.lines, invoice.groupedNumbering);
  const hatKorrekturen = correctedBy.some((c) => c.kind === "korrektur" && c.status === "final");
  return (
    <section className="card" aria-labelledby="amend-heading">
      <h2 id="amend-heading">Korrigieren</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Festgeschriebene Rechnungen bleiben unverändert.
      </p>
      <ConfirmDialog
        open={confirming}
        title="Rechnung stornieren?"
        facts={[
          { label: "Nummer", value: invoice.number ?? "–" },
          ...(buyer ? [{ label: "Kunde", value: buyer.name }] : []),
          { label: "Betrag", value: formatEuro(invoice.gross), strong: true },
        ]}
        confirmLabel="Stornieren"
        danger
        onConfirm={onCancel}
        onClose={() => setConfirming(false)}
      >
        <p>
          Es wird sofort eine Stornorechnung mit neuer Nummer erzeugt.
          {hatKorrekturen && " Jede festgeschriebene Korrektur bekommt ein eigenes Storno."}
        </p>
      </ConfirmDialog>
      <KorrekturAktionen
        busy={action.busy}
        positionen={data.lines.flatMap((line, i) => (line.deductionOf ? [] : [{ ...line, nummer: nummern[i]! }]))}
        waehrung={invoice.currency}
        preise={invoice.priceMode}
        rest={data.correctionRemainder}
        onCancel={() => setConfirming(true)}
        onCorrect={onCorrect}
      />
    </section>
  );
}

function Mahnverlauf({
  data,
  inhaber,
  mahnwesen,
  primaer,
  mailingId,
  onMail,
  onMailDone,
}: {
  data: Detail;
  inhaber: boolean;
  mahnwesen: boolean;
  /** Mahnen ist der nächste Schritt: der Knopf ist die Hauptaktion */
  primaer: boolean;
  mailingId: string | undefined;
  onMail: (id: string) => void;
  onMailDone: (message: string) => void;
}) {
  if (data.dunnings.length === 0 && !(mahnwesen && data.overdue)) return null;
  return (
    <section className="card" aria-labelledby="dunning-heading">
      <h2 id="dunning-heading">Mahnungen</h2>
      {data.dunnings.map((d) => (
        <div key={d.id} className="history-row">
          <NewTabLink href={`/api/mahnung/${d.id}`}>
            {DUNNING_LEVELS[d.level as DunningLevel].label} vom {formatDate(d.date)}
          </NewTabLink>
          <span className="small muted">
            {formatEuro(d.total)} bis {formatDate(d.dueDate)}{" "}
            {inhaber && mahnwesen && (
              <button type="button" className="link-button" onClick={() => onMail(d.id)}>
                per E-Mail
              </button>
            )}
          </span>
        </div>
      ))}
      {mahnwesen && mailingId && <SendMailForm key={mailingId} kind="mahnung" id={mailingId} onDone={onMailDone} />}
      {inhaber && mahnwesen && data.overdue && data.invoice.factoring && (
        <p className="small muted">Die Forderung ist abgetreten. Kläre die Mahnung mit dem Zahlungsempfänger.</p>
      )}
      {inhaber && mahnwesen && data.overdue && !data.invoice.factoring && (
        <div className="actions">
          <Link to="/rechnungen/mahnwesen/$id" params={{ id: data.invoice.id }} className={primaer ? "btn btn-primary" : "btn"}>
            {data.dunnings.length === 0 ? "Zahlungserinnerung erstellen" : "Nächste Mahnstufe"}
          </Link>
        </div>
      )}
    </section>
  );
}
