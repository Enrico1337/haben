import {
  abgelegtAls,
  type BelegZahlung,
  belegZahlungAuskunft,
  belegZustand,
  documentStatusText,
  type ExtractionStatus,
  kursMonatKurz,
  wartendHinweis,
} from "../lib/belegliste.ts";
import { formatDayMonth } from "../lib/format.ts";
import type { DocumentListStatus } from "@haben/core";
import { Status, type StatusLook } from "./Status.tsx";

/** Zahlungsstand in der Belegliste wie in der Rechnungsliste (InvoiceStatus): Bezahlt grün, Teilbezahlt als Auskunft, Offen ruhig */
const ZAHLUNG_LOOK: Record<DocumentListStatus, Omit<StatusLook, "text">> = { bezahlt: { tone: "ok" }, teilbezahlt: { tone: "info" }, offen: {} };

export function DocumentStatus({
  status,
  extractionStatus,
  cancelled = false,
  cancelledOn,
  lockedAt,
  uploadedAt,
  ausDauerbeleg = false,
  zahlung = null,
  keinBeleg = false,
  abgelegtAm = null,
  abgelegtGrund = null,
  inVorlage = false,
  kursMonat = null,
}: {
  status: "neu" | "gebucht" | "wartend";
  extractionStatus: ExtractionStatus;
  /** Gebucht und per Gegenbuchung storniert (#237) */
  cancelled?: boolean;
  /** Für die Auskunft unter dem Status, soweit bekannt */
  cancelledOn?: string | null;
  lockedAt?: string | Date | null;
  uploadedAt?: string | Date | null;
  /** Aus einem Dauerbeleg angelegt: dann steht darunter „angelegt“, nicht „hochgeladen“ (#3399) */
  ausDauerbeleg?: boolean;
  /** Nur die Belegliste: Zahlungsstand gebuchter Belege über das Geschäftskonto (#2187) */
  zahlung?: BelegZahlung | null;
  /** Laut KI gar kein Beleg (#2353) */
  keinBeleg?: boolean;
  /** Vorlagegrundlage (#3298): abgelegt gespeichert, in Vorlage übernommen abgeleitet; `abgelegt` geht vor */
  abgelegtAm?: string | Date | null;
  /** Grund der Ablage: kein Buchungsbeleg oder als Gutschrift bzw. Ausgangsrechnung übernommen (#2584, #3543) */
  abgelegtGrund?: string | null;
  inVorlage?: boolean;
  /** Status „wartend“: Monat (JJJJ-MM), auf dessen USt-Umrechnungskurs der Beleg wartet */
  kursMonat?: string | null;
}) {
  const text = documentStatusText({ status, extractionStatus, cancelled, zahlung, keinBeleg, abgelegtAm, inVorlage });
  const zustand = belegZustand({ status, abgelegtAm, inVorlage });
  // Vorlagegrundlage (#3298): nie „Zu prüfen“; abgelegt geht vor der abgeleiteten Übernahme
  if (zustand === "abgelegt") return <Status detail={abgelegtAls(abgelegtGrund)}>{text}</Status>;
  if (zustand === "in_vorlage") return <Status detail="über Dauerbeleg">{text}</Status>;
  if (status === "gebucht" && cancelled)
    return (
      <Status tone="danger" detail={cancelledOn ? `am ${formatDayMonth(cancelledOn)}` : null}>
        {text}
      </Status>
    );
  if (status === "gebucht" && !cancelled && zahlung)
    return (
      <Status {...ZAHLUNG_LOOK[zahlung.stand]} detail={belegZahlungAuskunft(zahlung)}>
        {text}
      </Status>
    );
  // Gebucht, sobald der Kurs bekannt ist: ruhig und blau, denn zu tun ist nichts (DESIGN.md › Status, Stufe)
  if (status === "wartend") {
    const hinweis = wartendHinweis(kursMonat);
    return (
      <Status tone="info" hinweis={hinweis} detail={kursMonat ? `Kurs ${kursMonatKurz(kursMonat)}` : null}>
        {text}
      </Status>
    );
  }
  if (status === "gebucht")
    return (
      <Status tone="ok" detail={lockedAt ? `am ${formatDayMonth(lockedAt)}` : null}>
        {text}
      </Status>
    );
  // Läuft: Der Punkt pulsiert, so sieht man auf einen Blick, welche Belege gerade ausgelesen werden
  if (extractionStatus === "laeuft")
    return (
      <Status tone="info" pulse>
        {text}
      </Status>
    );
  if (extractionStatus === "wartet") return <Status tone="info">{text}</Status>;
  // Ohne Auslesung bleibt der Beleg liegen, bis jemand die Angaben von Hand einträgt
  if (extractionStatus === "fehler")
    return (
      <Status tone="warn" emphasis="urgent" detail="Auslesen fehlgeschlagen">
        {text}
      </Status>
    );
  // Laut KI gar kein Beleg (#2353): ruhig statt „wartet auf dich“; ob er gelöscht wird, entscheidet man am Beleg
  if (keinBeleg) return <Status detail="laut KI">{text}</Status>;
  // Der Eingang wartet auf dich, wie „3 zu prüfen“ im Seitenkopf
  return (
    <Status tone="warn" emphasis="notice" detail={uploadedAt ? `${ausDauerbeleg ? "angelegt" : "hochgeladen"} ${formatDayMonth(uploadedAt)}` : null}>
      {text}
    </Status>
  );
}

export const SOURCE_LABEL = { zugferd: "ZUGFeRD", xrechnung: "XRechnung", ki: "KI", manuell: "Hand" } as const;
