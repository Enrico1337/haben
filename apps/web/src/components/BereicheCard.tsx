import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { FUNKTIONEN, MENUEPUNKT_WIRKUNG } from "../lib/bereiche.ts";
import { NAV_GROUPS, type NavGroup, navLinkSichtbar, navRechtsform } from "../lib/navigation.ts";
import { currentYear } from "@haben/core";
import { useAction } from "../lib/use-action.ts";
import { saveBereicheSetting } from "../server/functions/einrichtung.ts";
import { Icon } from "./Icon.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/**
 * Einstellungen › Bereiche (#266): eine Karte mit den Menüpunkten in den Gruppen der Navigation, je Gruppe ein Schalter für
 * alle, und eine mit den Funktionen ohne Menüpunkt. Ein Klick speichert sofort, die Navigation zeigt es gleich. Feste
 * Menüpunkte stehen ausgegraut da, damit die Liste der Navigation gleicht; Menüpunkte, die es für die Firma nicht gibt
 * (Pauschalen in der GmbH, SV-Meldeportal ohne Mitarbeiter), fehlen wie dort.
 */
export function BereicheCard({ ausgeblendet }: { ausgeblendet: readonly string[] }) {
  const router = useRouter();
  const { rechtsform, bilanzAbJahr, bilanzEinstieg, hatMitarbeiter } = useRouteContext({ from: "/_app" });
  const save = useServerFn(saveBereicheSetting);
  const { notice, run } = useAction();
  // Der Haken folgt dem Klick sofort; schlägt das Speichern fehl, gilt wieder der gespeicherte Stand
  const [lokal, setLokal] = useState<readonly string[]>(ausgeblendet);
  // Solange ein Klick auf sein Speichern wartet, ist jeder neu geladene Stand älter als die Haken (#2964): Er überschriebe
  // den Klick, und der nächste Klick speicherte den alten Stand samt seiner eigenen Änderung
  const offen = useRef(0);
  const gespeichert = useRef(ausgeblendet);
  useEffect(() => {
    gespeichert.current = ausgeblendet;
    if (offen.current === 0) setLokal(ausgeblendet);
  }, [ausgeblendet]);
  // Die Meldung steht bei der Gruppe, in der geklickt wurde, nicht am Ende der langen Liste
  const [quelle, setQuelle] = useState<string | null>(null);
  // Gespeichert wird nacheinander, jedes Mal der ganze Stand: Die Haken bleiben bedienbar und behalten den Fokus
  // (ein gesperrtes Feld verlöre ihn), und ein späterer Klick überholt keinen früheren
  const kette = useRef<Promise<unknown>>(Promise.resolve());

  const kontext = { ...navRechtsform({ rechtsform, bilanzAbJahr, bilanzEinstieg }, currentYear()), hatMitarbeiter };
  // Der Schalter einer Gruppe nimmt auch Menüpunkte mit, die gerade fehlen: ohne Mitarbeiter etwa das SV-Meldeportal
  const gruppen = NAV_GROUPS.map((group) => ({
    ...group,
    links: group.links.filter((link) => navLinkSichtbar(link, kontext)),
    alle: group.links.filter((link) => !link.fest).map((link) => link.to),
  })).filter((group) => group.links.length > 0);

  function speichern(wo: string, schluessel: readonly string[], sichtbar: boolean, meldung: string) {
    const naechste = sichtbar ? lokal.filter((s) => !schluessel.includes(s)) : [...new Set([...lokal, ...schluessel])].sort();
    setLokal(naechste);
    setQuelle(wo);
    offen.current += 1;
    kette.current = kette.current.then(() =>
      run(async () => {
        await save({ data: { ausgeblendet: naechste } });
        await router.invalidate();
      }, meldung).then((ok) => {
        offen.current -= 1;
        // Ein späterer Klick speichert den ganzen Stand ohnehin noch einmal
        if (!ok && offen.current === 0) setLokal(gespeichert.current);
      }),
    );
  }

  return (
    <>
      <section className="card stack" aria-labelledby="bereiche-heading">
        <h2 id="bereiche-heading">Bereiche im Menü</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Was du abhakst, steht im Menü und in der Schnellsuche, samt den Knöpfen, die dorthin führen. Daten, Auswertungen und direkte Links bleiben auch
          ausgeblendet erreichbar. Ausgegraute Menüpunkte braucht jede Buchhaltung, sie stehen immer im Menü.
        </p>
        <div className="bereiche-gruppen">
          {gruppen.map((group) => (
            <MenueGruppe
              key={group.label}
              group={group}
              ausgeblendet={lokal}
              umschalten={(link, sichtbar) =>
                speichern(group.label, [link.to], sichtbar, sichtbar ? `${link.label} steht wieder im Menü.` : `${link.label} ist ausgeblendet.`)
              }
              gruppeUmschalten={(sichtbar) =>
                speichern(
                  group.label,
                  group.alle,
                  sichtbar,
                  sichtbar ? `${group.label} steht wieder ganz im Menü.` : `${group.label}: Menüpunkte ausgeblendet.`,
                )
              }
            >
              {quelle === group.label && <NoticeBanner notice={notice} />}
            </MenueGruppe>
          ))}
        </div>
        <div className="actions">
          <Link to="/einrichtung" className="btn">
            Fragen erneut durchgehen
          </Link>
        </div>
      </section>
      <section className="card stack" aria-labelledby="bereiche-funktionen">
        <h2 id="bereiche-funktionen">Funktionen</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Knöpfe, Reiter und Hinweise ohne eigenen Menüpunkt. Was du mit den Knöpfen schon erstellt hast, bleibt zu sehen.
        </p>
        <ul className="bereiche-liste">
          {FUNKTIONEN.map((funktion) => {
            const hint = `bereich-${funktion.id}-hint`;
            return (
              <li key={funktion.id} className="checkbox-hinted">
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={!lokal.includes(funktion.id)}
                    aria-describedby={hint}
                    onChange={(e) =>
                      speichern(
                        "funktionen",
                        [funktion.id],
                        e.target.checked,
                        e.target.checked ? `${funktion.label} ist wieder sichtbar.` : `${funktion.label} ist ausgeblendet.`,
                      )
                    }
                  />
                  <span>{funktion.label}</span>
                </label>
                <span id={hint} className="field-hint">
                  {funktion.wirkung}
                </span>
              </li>
            );
          })}
        </ul>
        {quelle === "funktionen" && <NoticeBanner notice={notice} />}
      </section>
    </>
  );
}

type NavLink = NavGroup["links"][number];

/** Eine Gruppe der Navigation: oben der Schalter für alle ausblendbaren Menüpunkte, halb gesetzt, wenn nur ein Teil der gezeigten sichtbar ist */
function MenueGruppe({
  group,
  ausgeblendet,
  umschalten,
  gruppeUmschalten,
  children,
}: {
  group: NavGroup;
  ausgeblendet: readonly string[];
  umschalten: (link: NavLink, sichtbar: boolean) => void;
  gruppeUmschalten: (sichtbar: boolean) => void;
  /** Die Meldung zum letzten Klick in dieser Gruppe */
  children?: ReactNode;
}) {
  const ausblendbar = group.links.filter((link) => !link.fest).map((link) => link.to);
  const aus = ausblendbar.filter((to) => ausgeblendet.includes(to)).length;
  const kopf = useId();
  const id = useId();
  return (
    <div role="group" aria-labelledby={kopf} className="bereiche-gruppe">
      <label className="checkbox bereiche-gruppe-kopf">
        <input
          type="checkbox"
          checked={aus === 0}
          ref={(el) => {
            if (el) el.indeterminate = aus > 0 && aus < ausblendbar.length;
          }}
          disabled={ausblendbar.length === 0}
          onChange={(e) => gruppeUmschalten(e.target.checked)}
        />
        <span id={kopf}>{group.label}</span>
      </label>
      <ul className="bereiche-liste">
        {group.links.map((link) => {
          const hint = `${id}${link.to.replaceAll("/", "-")}`;
          const wirkung = link.fest ? "Immer im Menü" : MENUEPUNKT_WIRKUNG[link.to];
          return (
            <li key={link.to} className="checkbox-hinted">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={link.fest || !ausgeblendet.includes(link.to)}
                  disabled={link.fest}
                  aria-describedby={wirkung ? hint : undefined}
                  onChange={(e) => umschalten(link, e.target.checked)}
                />
                <Icon name={link.icon} size={15} />
                <span>{link.label}</span>
              </label>
              {wirkung && (
                <span id={hint} className="field-hint">
                  {wirkung}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {children}
    </div>
  );
}
