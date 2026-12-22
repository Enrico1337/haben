import { Link, useNavigate } from "@tanstack/react-router";
import { type RefObject, useRef } from "react";
import { ActionBar } from "../../../components/ActionBar.tsx";
import type { useBelegDuplizieren } from "../../../components/BelegDuplizieren.tsx";
import { type DocumentPreview, PreviewButton } from "../../../components/DocumentPreview.tsx";
import { DocumentStatus } from "../../../components/DocumentStatus.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "../../../components/MoreActionsMenu.tsx";
import { ablegenRuecknehmbar, alsVorlageAnlegenMoeglich, istVorlagegrundlage, VORLAGE_NEU_AUSLESEN_TEXT } from "../../../lib/belegliste.ts";
import { useKuerzelText } from "../../../lib/tastatur.ts";
import { useBereichAktiv } from "../../../lib/use-bereich.ts";
import { BUCHEN_KUERZEL } from "../../../lib/tastenkuerzel.ts";
import type { BelegFormApi } from "./-beleg-aktionen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";

/** Was der Kopf vom Formular wissen muss; das Formular meldet es, weil es sich nach dem Speichern neu aufbaut */
export type BelegHeadState = {
  inhaber: boolean;
  dirty: boolean;
  busy: boolean;
  api: RefObject<BelegFormApi | null>;
  duplizieren: ReturnType<typeof useBelegDuplizieren>;
};

/**
 * Seitenkopf der Belegansicht (Runde 3 des Entwurfs zu #1975): Titel mit Status, rechts oben das Blättern, darunter
 * Speichern, „Buchen“ und `⋯` am Ende wie in den anderen Ansichten. Ist der Beleg ausgeblendet, steht davor
 * „Vorschau“. Am Handy stehen die Aktionen in der Leiste unten (BelegActionBar), das Blättern bleibt eine eigene Zeile.
 */
export function BelegHead({
  data,
  headState,
  preview,
  go,
}: {
  data: Detail;
  headState: BelegHeadState;
  preview: DocumentPreview;
  go: (id: string | null) => void;
}) {
  const { document: doc, navigation } = data;
  const offen = istOffen(data, headState.inhaber);
  const vorlage = istVorlagegrundlage(data.zustand);
  const bookTitle = useKuerzelText(BUCHEN_KUERZEL);
  const gesperrt = headState.busy || laeuft(doc);
  return (
    <div className="page-head beleg-head">
      <div className="beleg-head-title">
        <div className="eyebrow">
          <Link to="/belege">Belege</Link> <span className="beleg-head-file">› {doc.filename}</span>
        </div>
        {/* Status neben dem Titel wie bei Rechnung und Angebot (DESIGN.md › Seitenkopf); am Handy bricht er darunter */}
        <div className="title-with-status">
          <h1>{doc.supplierName || "Neuer Beleg"}</h1>
          <DocumentStatus
            status={doc.status}
            extractionStatus={doc.extractionStatus}
            cancelled={data.cancellation !== null}
            keinBeleg={data.keinBeleg}
            abgelegtAm={doc.abgelegtAm}
            abgelegtGrund={doc.abgelegtGrund}
            inVorlage={data.inVorlage}
            kursMonat={data.kursMonat}
          />
        </div>
      </div>
      <BelegBlaettern navigation={navigation} go={go} />
      <div className="actions">
        {!preview.pinned && <PreviewButton preview={preview} />}
        {offen && (
          <>
            <button type="submit" form="beleg-form" className="btn" disabled={gesperrt || !headState.dirty}>
              Speichern
            </button>
            {/* Eine Vorlagegrundlage wird nie selbst gebucht (#3298, #3386): Der Knopf fehlt ganz, statt gesperrt dazustehen */}
            {!vorlage && (
              <button type="button" className="btn btn-primary" disabled={gesperrt} title={bookTitle} onClick={() => headState.api.current?.book()}>
                Buchen
              </button>
            )}
          </>
        )}
        <BelegMenu data={data} headState={headState} />
        {headState.duplizieren.input}
      </div>
    </div>
  );
}

/** Leiste am unteren Rand am Handy: `⋯` links, daneben der Beleg als Blatt von unten, Speichern und Buchen */
export function BelegActionBar({ data, headState, preview }: { data: Detail; headState: BelegHeadState; preview: DocumentPreview }) {
  const barPreviewBtn = useRef<HTMLButtonElement>(null);
  const gesperrt = headState.busy || laeuft(data.document);
  const vorlage = istVorlagegrundlage(data.zustand);
  return (
    <ActionBar>
      <BelegMenu data={data} headState={headState} />
      {/* Wie im Rechnungseditor: Safari fokussiert Knöpfe beim Tippen nicht, die Überblendung merkt sich diesen als Auslöser */}
      <PreviewButton
        text="Beleg"
        preview={{
          ...preview,
          triggerRef: barPreviewBtn,
          openOverlay: () => {
            barPreviewBtn.current?.focus({ preventScroll: true });
            preview.openOverlay();
          },
        }}
      />
      {istOffen(data, headState.inhaber) && (
        <>
          <button type="submit" form="beleg-form" className="btn" disabled={gesperrt || !headState.dirty}>
            Speichern
          </button>
          {!vorlage && (
            <button type="button" className="btn btn-primary" disabled={gesperrt} onClick={() => headState.api.current?.book()}>
              Buchen
            </button>
          )}
        </>
      )}
    </ActionBar>
  );
}

/** `⋯` mit allem Seltenen: Anlage, Original, Duplizieren, neu Auslesen und Löschen */
function BelegMenu({ data, headState }: { data: Detail; headState: BelegHeadState }) {
  const navigate = useNavigate();
  const dauerbelege = useBereichAktiv("/dauerbelege");
  return (
    <MoreActionsMenu
      items={belegMenuItems(
        data,
        headState,
        (id) => void navigate({ to: "/anlagen/$id", params: { id } }),
        dauerbelege ? (id) => void navigate({ to: "/dauerbelege/neu", search: { beleg: id } }) : null,
        (id) => void navigate({ to: "/rechnungen/$id", params: { id } }),
      )}
    />
  );
}

/** `zurVorlage` null: Dauerbelege unter Einstellungen › Bereiche ausgeblendet, dann fehlt „Als Vorlage anlegen“ */
export function belegMenuItems(
  data: Detail,
  headState: BelegHeadState,
  zurAnlage: (id: string) => void,
  zurVorlage: ((id: string) => void) | null,
  zurRechnung: (id: string) => void = () => {},
): ActionMenuItem[] {
  const { document: doc, assetId, aiAvailable } = data;
  const offen = istOffen(data, headState.inhaber);
  const gesperrt = headState.busy || laeuft(doc);
  const vorlage = istVorlagegrundlage(data.zustand);
  const auslesbar = aiAvailable && doc.mimeType !== "application/xml" && doc.mimeType !== "image/heic";
  const original = doc.status === "neu" && doc.recurringDocumentId === null;
  const rechnung = data.rechnungId;
  return [
    ...(assetId ? [{ key: "anlage", label: "Zur Anlage", onSelect: () => zurAnlage(assetId) }] : []),
    ...(rechnung ? [{ key: "rechnung", label: "Zur Rechnung", onSelect: () => zurRechnung(rechnung) }] : []),
    {
      key: "original",
      label: "Original herunterladen",
      href: `/api/beleg/${doc.id}?download`,
    },
    ...(headState.inhaber && !laeuft(doc)
      ? [{ key: "duplizieren", label: "Beleg duplizieren", disabled: headState.duplizieren.busy, onSelect: headState.duplizieren.waehlen }]
      : []),
    ...(zurVorlage &&
    headState.inhaber &&
    alsVorlageAnlegenMoeglich(doc, { angekuendigterAbschlag: data.angekuendigterAbschlag, keinBeleg: data.keinBeleg }, data.vorlagen)
      ? [{ key: "vorlage", label: "Als Vorlage anlegen", disabled: gesperrt, onSelect: () => zurVorlage(doc.id) }]
      : []),
    // Erhaltene Gutschrift (#2584): Der Kunde hat sie ausgestellt; die Datei wird als Ausgangsrechnung übernommen
    ...(headState.inhaber && data.gutschrift && original && !doc.abgelegtAm && !data.inVorlage && doc.mimeType === "application/pdf"
      ? [
          {
            key: "gutschrift",
            label: "Als Gutschrift übernehmen",
            disabled: gesperrt,
            ...(gesperrt ? { hinweis: "Der Beleg wird gerade ausgelesen oder gespeichert." } : {}),
            onSelect: () => headState.api.current?.gutschrift(),
          },
        ]
      : []),
    ...(headState.inhaber && original && !doc.abgelegtAm && !data.inVorlage
      ? [{ key: "ablegen", label: "Ablegen — kein Buchungsbeleg", disabled: gesperrt, onSelect: () => headState.api.current?.ablegen() }]
      : []),
    ...(headState.inhaber && data.zustand === "abgelegt" && ablegenRuecknehmbar(data)
      ? [{ key: "zuruecknehmen", label: "Ablegen rückgängig", disabled: gesperrt, onSelect: () => headState.api.current?.ablegenZuruecknehmen() }]
      : []),
    ...(offen && auslesbar
      ? [
          {
            key: "ki",
            label: "Mit KI neu auslesen",
            disabled: gesperrt || vorlage,
            hinweis: vorlage ? VORLAGE_NEU_AUSLESEN_TEXT : undefined,
            onSelect: () => headState.api.current?.reextract(),
          },
        ]
      : []),
    ...(offen
      ? [
          {
            key: "loeschen",
            label: "Löschen",
            danger: true,
            trenner: true,
            disabled: gesperrt || vorlage,
            onSelect: () => headState.api.current?.delete(),
          },
        ]
      : []),
  ];
}

/** Noch zu buchen und von jemandem, der buchen darf; die Steuerberatung sieht den Beleg wie einen gebuchten */
function istOffen(data: Detail, inhaber: boolean): boolean {
  return inhaber && data.document.status !== "gebucht";
}

function laeuft(doc: Detail["document"]): boolean {
  return doc.extractionStatus === "laeuft" || doc.extractionStatus === "wartet";
}

/** Vorheriger und nächster Beleg, mit der Position in der Liste; go fragt bei ungespeicherten Änderungen erst nach */
function BelegBlaettern({ navigation, go }: { navigation: Detail["navigation"]; go: (id: string | null) => void }) {
  if (navigation.position <= 0) return null;
  return (
    <div className="doc-nav" role="group" aria-label="Zwischen Belegen wechseln">
      <button type="button" className="btn btn-ghost" onClick={() => go(navigation.previousId)} disabled={!navigation.previousId} title="Vorheriger Beleg (K)">
        <Icon name="chevron-left" size={16} />
        <span className="doc-nav-label">Vorheriger</span>
      </button>
      <span className="small muted">
        {navigation.position} von {navigation.total}
      </span>
      <button type="button" className="btn btn-ghost" onClick={() => go(navigation.nextId)} disabled={!navigation.nextId} title="Nächster Beleg (J)">
        <span className="doc-nav-label">Nächster</span>
        <Icon name="chevron-right" size={16} />
      </button>
    </div>
  );
}
