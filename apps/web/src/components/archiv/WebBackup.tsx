import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useId, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/format.ts";
import { uploadLexwareBackup, uploadSevdeskBackup } from "../../server/functions/web-sicherung.ts";
import { getImportStatus } from "../../server/functions/umzug-status.ts";
import { FilePicker } from "../FilePicker.tsx";
import { Field } from "../Field.tsx";
import { KonsolenWarnung } from "./KonsolenWarnung.tsx";
import { nachPruefung } from "../../lib/felder-pruefen.ts";
import { NewTabLink } from "../NewTabLink.tsx";

/** Was je Anbieter anders ist; Ablauf und Aufbau des Kastens sind gleich */
const ANBIETER = {
  lexoffice: {
    skript: "/lexware-sicherung.js",
    /** Lexware: jeder Teil ist ein eigener Lauf */
    einzeln: true,
    text: "Für den Umzug holt ein Skript deine Daten über die Web-Oberfläche, mit deiner Anmeldung in Lexware Office: Kontakte, Rechnungen, Gutschriften und Belege mit Original-PDF, E-Rechnungs-XML und Zahlungen. Es liest nur und lädt ZIP-Dateien herunter (je bis etwa 50 MB). Bei tausend Belegen dauert das rund eine Viertelstunde.",
    anmelden: "In app.lexware.de anmelden und die Entwicklerwerkzeuge öffnen (F12), dort die Konsole.",
    fertig: "Wenn die Konsole „Fertig“ meldet, alle heruntergeladenen Teile hier hochladen.",
    weiter: null,
  },
  sevdesk: {
    skript: "/sevdesk-sicherung.js",
    /** sevDesk: alle Teile zusammen, eine Antwort kann in jedem Teil stehen */
    einzeln: false,
    text: "Ein Skript holt deine Daten über die Web-Oberfläche, mit deiner Anmeldung in sevDesk: dieselben wie der Abruf mit API-Token, mit Positionen, Dateien, Zahlungen und Bankumsätzen, danach je Jahr den DATEV-Export. Es liest nur und lädt ZIP-Dateien herunter (je bis etwa 50 MB).",
    anmelden:
      "In my.sevdesk.de anmelden und die Entwicklerwerkzeuge öffnen (F12), dort die Konsole. Die Seite „Mein Steuerberater“ dabei nicht öffnen: Sie bucht beim Laden fehlgeschlagene Buchungen nach.",
    fertig:
      "Meldet sevDesk nach etwa einer Stunde die Anmeldung ab, hält das Skript an: Seite neu laden, Skript wieder einfügen, es setzt fort. Wenn die Konsole „Fertig“ meldet, alle Teile der Sicherung zusammen hier hochladen.",
    weiter: "Die DATEV-Exporte (sevdesk-datev-<Jahr>.zip) lädst du im nächsten Schritt hoch.",
  },
} as const;

type Message = { tone: "ok" | "info" | "danger"; text: string } | null;

/**
 * Umzug ohne API: Das Skript läuft im angemeldeten Lexware Office oder sevDesk und lädt ZIP-Teile herunter. Bei Lexware
 * ist jeder Teil ein eigener Abruf, bei sevDesk gehen alle Teile zusammen in einen; den Fortschritt zeigt der Kasten darunter.
 */
export function WebBackup({ quelle = "lexoffice" }: { quelle?: keyof typeof ANBIETER }) {
  const anbieter = ANBIETER[quelle];
  const router = useRouter();
  const upload = useServerFn(quelle === "sevdesk" ? uploadSevdeskBackup : uploadLexwareBackup);
  const poll = useServerFn(getImportStatus);
  const fileInput = useRef<HTMLInputElement>(null);
  const id = useId();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  const copyScript = async () => {
    try {
      const script = await fetch(anbieter.skript).then((r) => r.text());
      await navigator.clipboard.writeText(script);
      setCopied(true);
    } catch (e) {
      setMessage({ tone: "danger", text: `Kopieren ging nicht (${errorMessage(e)}). Öffne das Skript über den Link und kopiere es von dort.` });
    }
  };

  /** Wartet, bis der gestartete Abruf fertig ist; liefert dessen Fehler oder null */
  async function waitForImport(): Promise<string | null> {
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const run = await poll({ data: { source: quelle } }).catch(() => null);
      if (run && run.status !== "laeuft") return run.status === "fertig" ? null : (run.error ?? "Abgebrochen.");
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const files = [...(fileInput.current?.files ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    if (files.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      // Lexware: ein Lauf je Teil; sevDesk: ein Lauf mit allen Teilen
      const laeufe = anbieter.einzeln ? files.map((f) => [f]) : [files];
      for (const [index, teile] of laeufe.entries()) {
        const file = teile[0]!;
        setMessage({
          tone: "info",
          text: anbieter.einzeln ? `Teil ${index + 1} von ${files.length} (${file.name}) wird übernommen …` : `${files.length} Teile werden übernommen …`,
        });
        const form = new FormData();
        for (const teil of teile) form.append("files", teil);
        await upload({ data: form });
        await router.invalidate();
        const error = await waitForImport();
        await router.invalidate();
        if (error) {
          setMessage({ tone: "danger", text: anbieter.einzeln ? `${file.name}: ${error}` : error });
          return;
        }
      }
      setMessage({
        tone: "ok",
        text: `${files.length === 1 ? "Der Teil ist" : `Alle ${files.length} Teile sind`} übernommen. Prüfe darunter, ob Belege fehlgeschlagen sind.${anbieter.weiter ? ` ${anbieter.weiter}` : ""}`,
      });
      if (fileInput.current) fileInput.current.value = "";
    } catch (e) {
      setMessage({ tone: "danger", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} style={{ margin: 0 }}>
        {quelle === "sevdesk" ? "Ohne API-Token" : "Ohne Public API"}: Sicherung aus der Web-Oberfläche
      </h2>
      <p className="small muted" style={{ margin: 0 }}>
        {anbieter.text}
      </p>
      <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
        <li>{anbieter.anmelden}</li>
        <li>
          Skript einfügen und mit Enter starten. Fragt der Browser beim ersten Einfügen nach einer Bestätigung, tippe ein, was er verlangt (in Chrome, Edge und
          Brave „allow pasting“).
        </li>
        <li>{anbieter.fertig}</li>
      </ol>
      <KonsolenWarnung />
      <div className="actions">
        <button type="button" className="btn" onClick={() => void copyScript()}>
          {copied ? "Kopiert" : "Skript kopieren"}
        </button>
        <NewTabLink className="btn" href={anbieter.skript}>
          Skript ansehen
        </NewTabLink>
      </div>
      <form noValidate className="stack" onSubmit={nachPruefung(onSubmit)} style={{ gap: 12 }}>
        <Field label="Teile der Sicherung (ZIP)">
          {(control) => <FilePicker {...control} inputRef={fileInput} multiple required accept=".zip,application/zip" />}
        </Field>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Übernehme …" : "Hochladen und übernehmen"}
          </button>
        </div>
      </form>
      {message && (
        <div className={`banner banner-${message.tone}`} role={message.tone === "danger" ? "alert" : "status"}>
          {message.text}
        </div>
      )}
    </section>
  );
}
