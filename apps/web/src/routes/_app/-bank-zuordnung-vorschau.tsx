import { BelegVorschau } from "../../components/BelegVorschau.tsx";
import { Icon } from "../../components/Icon.tsx";
import { vorgangZumBeleg } from "../../components/Ledger.tsx";
import { PdfVorschau } from "../../components/PdfVorschau.tsx";
import { PreviewDialog } from "../../components/PreviewDialog.tsx";
import type { Allocation } from "./-bank-daten.ts";

/** Was die Vorschau zeigt: das gespeicherte PDF einer Rechnung oder die Datei eines Belegs */
export type VorschauZiel = { art: "rechnung"; id: string } | { art: "beleg"; id: string; mimeType: string; filename: string };

/** Offene Vorschau: ihr Ziel, der Titel und der Knopf, der den Fokus zurückbekommt */
export type OffeneVorschau = { ziel: VorschauZiel; titel: string; knopf: HTMLButtonElement };

/** Rechnung oder Beleg einer Zuordnung; null, wenn sie keines von beiden hat */
export function vorschauZiel(a: Allocation): VorschauZiel | null {
  const ziel = vorgangZumBeleg(a);
  if (!ziel || ziel.to === "/bank") return null;
  return ziel.to === "/rechnungen/$id"
    ? { art: "rechnung", id: ziel.id }
    : { art: "beleg", id: ziel.id, mimeType: a.documentMimeType ?? "", filename: a.documentFilename ?? "" };
}

/**
 * Symbolknopf „Vorschau“ einer Zuordnung mit Rechnung oder Beleg (#2187). Ohne Ziel steht ein leerer Platz in Knopfgröße,
 * damit „Aufheben“ in allen Zeilen an derselben Stelle steht und kein Tipp aufs Auge ihn trifft
 */
export function VorschauKnopf({ a, titel, onOpen }: { a: Allocation; titel: string; onOpen: (offen: OffeneVorschau) => void }) {
  const ziel = vorschauZiel(a);
  if (!ziel) return <span className="btn-icon btn-sm" aria-hidden="true" />;
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost btn-icon"
      aria-label={`Vorschau: ${titel}`}
      aria-haspopup="dialog"
      title="Vorschau"
      onClick={(e) => onOpen({ ziel, titel, knopf: e.currentTarget })}
    >
      <Icon name="eye" size={16} />
    </button>
  );
}

/**
 * Beleg oder gespeichertes PDF der Rechnung in der Überblendung der Belegeditoren (PreviewDialog), ohne Gestaltung: Die
 * Bankseite bleibt darunter mit Auswahl und Rollposition stehen, ihre Tastenkürzel ruhen, solange der Dialog offen ist
 */
export function ZuordnungVorschau({ offen, onClose }: { offen: OffeneVorschau; onClose: () => void }) {
  const { ziel } = offen;
  return (
    <PreviewDialog
      label={offen.titel}
      caption={ziel.art === "rechnung" ? "Gespeichertes PDF" : ziel.filename}
      onClosing={() => offen.knopf.focus()}
      onDismissed={() => {}}
      onClose={onClose}
      designPanel={null}
      designOpen={false}
      onToggleDesign={() => {}}
    >
      {ziel.art === "rechnung" ? <PdfVorschau src={`/api/rechnung/${ziel.id}/pdf`} title={`PDF: ${offen.titel}`} /> : <BelegVorschau beleg={ziel} />}
    </PreviewDialog>
  );
}
