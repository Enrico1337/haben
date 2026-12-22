import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon.tsx";
import { seitenbildUrl } from "../../lib/belegseiten.ts";
import type { Detail } from "./-bank-daten.ts";
import { type OffeneVorschau, type VorschauZiel, vorschauZiel, ZuordnungVorschau } from "./-bank-zuordnung-vorschau.tsx";
import type { Zuordnung } from "./-bank-zuordnung-zustand.ts";

type Preview = { ziel: VorschauZiel; titel: string };
type Item = Detail["candidates"][number];

function itemPreview(item: Item): Preview | null {
  const name = item.number || item.partyName;
  if (item.type === "invoice") return { ziel: { art: "rechnung", id: item.id }, titel: `Rechnung ${name}` };
  if (item.type === "document") return { ziel: { art: "beleg", id: item.id, mimeType: "", filename: "" }, titel: `Beleg ${name}` };
  return null;
}

/** Der Beleg zum Umsatz: der gewählte oder vorgeschlagene, sonst der zuletzt zugeordnete */
export function linkedDocument(z: Zuordnung, nurVorschlag: boolean): Preview | null {
  const item = nurVorschlag ? z.detail.dauerbelege.find((d) => !d.selfAssessed)?.item : z.rest.target;
  if (item) return itemPreview(item);
  for (const a of z.detail.allocations.toReversed()) {
    const ziel = a.reversed ? null : vorschauZiel(a);
    if (ziel) return { ziel, titel: ziel.art === "rechnung" ? `Rechnung ${a.invoiceNumber ?? ""}` : `Beleg ${a.documentNumber || a.documentSupplier || ""}` };
  }
  return null;
}

/** Bilder der ersten Seite; ein Beleg ist meist ein PDF, sonst selbst ein Bild */
const quellen = (ziel: VorschauZiel) =>
  ziel.art === "rechnung" ? [`/api/vorschaubild/rechnung/${ziel.id}?gross`] : [seitenbildUrl(ziel.id, 1, 1000), `/api/beleg/${ziel.id}`];

/**
 * Erste Seite des Belegs im freien Platz unten im Panel; ein Klick öffnet ihn groß. Ohne Beleg oder ohne Bild (XML, HEIC)
 * steht ein leises Symbol da. Mit `key` je Beleg einsetzen: Der nächste beginnt wieder mit seinem ersten Bild.
 */
export function DocumentThumbnail({ preview }: { preview: Preview | null }) {
  const [versuch, setVersuch] = useState(0);
  const [offen, setOffen] = useState<(OffeneVorschau & { lauf: number }) | null>(null);
  const lauf = useRef(0);
  const src = preview && quellen(preview.ziel)[versuch];
  // Beim schnellen Blättern ist der Server kurz ausgelastet (429): einmal neu, dann bleibt es beim Symbol
  const erneut = useRef(true);
  const gescheitert = Boolean(preview && !src);
  useEffect(() => {
    if (!gescheitert || !erneut.current) return;
    const uhr = setTimeout(() => {
      erneut.current = false;
      setVersuch(0);
    }, 3000);
    return () => clearTimeout(uhr);
  }, [gescheitert]);
  if (!preview || !src)
    return (
      <div className="tx-miniatur tx-miniatur-leer">
        <Icon name="receipt" size={24} />
        <span>{preview ? "Keine Vorschau" : "Kein Beleg gewählt"}</span>
      </div>
    );
  const { ziel, titel } = preview;
  // Welches Bild geladen hat, sagt auch, was die Datei ist
  const gross: VorschauZiel = ziel.art === "beleg" && !ziel.mimeType ? { ...ziel, mimeType: versuch === 0 ? "application/pdf" : "image/*" } : ziel;
  return (
    <>
      <button
        type="button"
        className="tx-miniatur"
        aria-label={`Vorschau: ${titel}`}
        aria-haspopup="dialog"
        title="Vergrößern"
        onClick={(e) => setOffen({ ziel: gross, titel, knopf: e.currentTarget, lauf: ++lauf.current })}
      >
        <img
          key={src}
          // Scheitert das Bild schon vor dem Start von React, meldet es keinen Fehler mehr
          ref={(bild) => {
            if (bild?.complete && bild.naturalWidth === 0) setVersuch(versuch + 1);
          }}
          src={src}
          alt=""
          onError={() => setVersuch(versuch + 1)}
        />
      </button>
      {offen && <ZuordnungVorschau key={offen.lauf} offen={offen} onClose={() => setOffen((akt) => (akt?.lauf === offen.lauf ? null : akt))} />}
    </>
  );
}
