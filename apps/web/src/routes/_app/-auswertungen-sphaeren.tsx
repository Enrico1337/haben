import { formatEuro, type WirtschaftsjahrEinstellung } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import type { getSphaerenBericht } from "../../server/functions/reports.ts";
import { Kost1Ansicht, type Kost1Texte } from "./-auswertungen-kost1.tsx";

type Bericht = NonNullable<Awaited<ReturnType<typeof getSphaerenBericht>>>;
type Gruppe = Bericht["gruppen"][number]["gruppe"];

const TEXTE: Kost1Texte = {
  titel: "Sphären",
  gruppe: "Sphäre",
  ueberschrift: "Ertrag und Aufwand je Sphäre",
  erklaerung:
    "Nach Buchungsdatum, aus der KOST1-Kennung jeder Buchungszeile. Die Summe ist das Ergebnis der GuV im selben Zeitraum. Der reine Ausgleich einer Forderung oder Verbindlichkeit ändert das Ergebnis nicht.",
  gesamt: "Ergebnis der GuV",
  buchungenLabel: "Seiten der Sphärenbuchungen",
};

/** Sphärenbericht (#497): Ertrag, Aufwand und Ergebnis je Sphäre, mit Durchstieg zu den Buchungszeilen */
export function SphaerenAnsicht({
  data,
  jahr,
  wj,
  monat,
  gruppe,
  seite,
}: {
  data: Bericht;
  jahr: number;
  wj: WirtschaftsjahrEinstellung;
  monat?: number;
  gruppe?: Gruppe;
  seite: number;
}) {
  const saldo = data.gruppen.find((g) => g.gruppe === "sammelposten")?.ergebnis ?? 0;
  return (
    <Kost1Ansicht<Gruppe>
      data={data}
      texte={TEXTE}
      jahr={jahr}
      wj={wj}
      monat={monat}
      gruppe={gruppe}
      seite={seite}
      hinweis={
        monat === undefined &&
        saldo !== 0 && (
          <div className="banner banner-info" role="note">
            <Icon name="info" />
            <span>
              Prüfe zum Jahresende, ob noch Kosten auf die Sphären zu verteilen sind. Der Saldo des Sammelpostens beträgt {formatEuro(saldo)}.{" "}
              <Link to="/auswertungen" search={{ jahr, sphaeren: "ja", gruppe: "sammelposten" }} hash="kost1-einzelbuchungen">
                Buchungen des Sammelpostens ansehen
              </Link>
            </span>
          </div>
        )
      }
      suche={(angaben) => ({ sphaeren: "ja", ...angaben })}
    />
  );
}
