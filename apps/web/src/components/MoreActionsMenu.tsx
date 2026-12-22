import { type CSSProperties, type KeyboardEvent, type PointerEventHandler, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./Icon.tsx";
import { NewTabLink } from "./NewTabLink.tsx";

export type ActionMenuItem = {
  key: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
  /** Filter statt Aktion: gewählt oder nicht, mit Häkchen am Ende der Zeile */
  checked?: boolean;
  /** Mit `checked`: Von diesen Punkten gilt immer genau einer */
  radio?: boolean;
  /** Linie davor, etwa vor „Alle Verbindungen“ am Ende des Menüs einer Karte; am ersten Punkt keine */
  trenner?: boolean;
  /** Gefahr, etwa Löschen: roter Text */
  danger?: boolean;
  /** ID eines Satzes, der den Punkt beschreibt, etwa warum er gerade gesperrt ist */
  beschreibung?: string;
  /** Kurzer Satz klein unter dem Punkt, etwa warum er gesperrt ist („Steht schon als Zeile darunter“) */
  hinweis?: string;
  /** Ein Link statt einer Aktion, etwa „Original herunterladen“: Der Browser lädt die Datei, onSelect entfällt */
  href?: string;
  /** Öffnet den Link über `NewTabLink` in einem neuen Tab (mit Screenreader-Hinweis) */
  newTab?: boolean;
  onSelect?: () => void;
};

function enabledMenuItems(menu: HTMLElement | null): HTMLElement[] {
  if (!menu) return [];
  return [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
}

/**
 * Lage eines schwebenden Menüs: fest über der Seite, bündig mit der rechten Kante des Auslösers, unter ihm oder, wenn
 * unten der Platz fehlt, über ihm, mit 8px Abstand zum Fenster. Passt es auf keiner Seite, rückt es so weit hoch, dass
 * es unten im Fenster endet. Beim Rollen und bei einer Größenänderung rückt es mit; schlösse es dabei, ginge es schon
 * zu, wenn der Browser beim Öffnen den ersten Punkt in den Blick rollt. Ändert sich der Inhalt (`stand`), misst es neu.
 */
export function useSchwebendeLage(
  aktiv: boolean,
  ausloeser: RefObject<HTMLButtonElement | null>,
  menu: RefObject<HTMLDivElement | null>,
  stand?: unknown,
): CSSProperties | undefined {
  const [lage, setLage] = useState<CSSProperties | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stand` löst nur das neue Messen aus, gelesen wird er nicht
  useLayoutEffect(() => {
    if (!aktiv) return setLage(undefined);
    const ausrichten = () => {
      const knopf = ausloeser.current?.getBoundingClientRect();
      if (!knopf) return;
      const breite = menu.current?.offsetWidth ?? 0;
      const hoehe = menu.current?.offsetHeight ?? 0;
      const unten = knopf.bottom + 4 + hoehe <= window.innerHeight - 8;
      const oben = knopf.top - 4 - hoehe >= 8;
      setLage({
        position: "fixed",
        top: unten ? knopf.bottom + 4 : oben ? knopf.top - 4 - hoehe : Math.max(8, window.innerHeight - 8 - hoehe),
        left: Math.max(8, Math.min(knopf.right - breite, window.innerWidth - breite - 8)),
        right: "auto",
      });
    };
    ausrichten();
    window.addEventListener("scroll", ausrichten, { capture: true, passive: true });
    window.addEventListener("resize", ausrichten);
    return () => {
      window.removeEventListener("scroll", ausrichten, { capture: true });
      window.removeEventListener("resize", ausrichten);
    };
  }, [aktiv, ausloeser, menu, stand]);
  return lage;
}

/** Tasten im offenen Menü: Pfeile, Pos1 und Ende wandern, Escape und Tab schließen es */
function menuTaste(e: KeyboardEvent, menu: HTMLElement | null, schliessen: (focusTrigger: boolean) => void) {
  const all = enabledMenuItems(menu);
  if (all.length === 0) {
    if (e.key === "Escape") {
      e.preventDefault();
      schliessen(true);
    }
    return;
  }
  const at = all.indexOf(document.activeElement as HTMLElement);
  const move = (to: number) => {
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  };
  if (e.key === "ArrowDown") move(at + 1);
  else if (e.key === "ArrowUp") move(at - 1);
  else if (e.key === "Home") move(0);
  else if (e.key === "End") move(all.length - 1);
  else if (e.key === " " && document.activeElement instanceof HTMLAnchorElement) {
    // Ein Link löst nur mit Enter aus; im Menü gilt die Leertaste wie bei den Knöpfen daneben (WAI-ARIA APG), und die Seite rollt nicht
    e.preventDefault();
    document.activeElement.click();
  } else if (e.key === "Escape") {
    e.preventDefault();
    schliessen(true);
  } else if (e.key === "Tab") schliessen(false);
}

/**
 * Menüknopf `⋯` für weitere Aktionen in der Aktionsleiste am Handy (#396, Variante E), nach dem Muster „Menu Button“
 * der WAI-ARIA APG: öffnet mit Enter, Leertaste oder Pfeil nach unten/oben, hält die Pfeiltasten im Menü und setzt den
 * Fokus bei Escape zurück auf den Auslöser. Mit `text` ist der Auslöser ein Knopf mit Text und `chevron-down`
 * („Konto verbinden ▾“ auf der Bankseite, #1951); sein Text ist dann auch der Name des Menüs, mit `label` davor („Filter: Offen · 9“).
 */
export function MoreActionsMenu({
  id,
  label,
  text,
  icon = "more",
  items,
  triggerRef,
  griff,
  primary = false,
  ghost = false,
  schwebend = false,
}: {
  /** ID des Auslösers, etwa als Ziel für den Fokus */
  id?: string | undefined;
  label?: string;
  text?: string;
  /** Symbol des Auslösers ohne Text, ab Werk `⋯` */
  icon?: IconName;
  items: ActionMenuItem[];
  triggerRef?: RefObject<HTMLButtonElement | null>;
  /** Der Auslöser ist zugleich Griff zum Ziehen (SortableBlock): Ziehen verschiebt, ein Klick öffnet das Menü */
  griff?: { ref: (node: HTMLElement | null) => void; onPointerDown?: PointerEventHandler };
  /** Auslöser mit Text als Hauptaktion des Kopfs („Konto verbinden ▾“, #1951) */
  primary?: boolean;
  /** Auslöser ohne Rahmen, etwa `⋯` auf einer Karte oder am Ende einer Zeile */
  ghost?: boolean;
  /**
   * Das Menü schwebt fest über der Seite statt im Fluss seines Behälters: für einen Auslöser in einer Fläche, die
   * überlaufenden Inhalt abschneidet (rollbare Kartenleiste, Karte mit Tabelle). Bündig mit der rechten Kante des
   * Auslösers, so weit der Platz reicht; beim Rollen rückt es mit. Höher als das Fenster rollt es in sich.
   */
  schwebend?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [initialFocus, setInitialFocus] = useState<"first" | "last">("first");
  const container = useRef<HTMLDivElement>(null);
  const ownTrigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const name = text ? (label ? `${label}: ${text}` : text) : (label ?? "Weitere Aktionen");

  const setTriggerRef = (node: HTMLButtonElement | null) => {
    ownTrigger.current = node;
    if (triggerRef) triggerRef.current = node;
    griff?.ref(node);
  };

  const closeMenu = (focusTrigger: boolean) => {
    setOpen(false);
    if (focusTrigger) ownTrigger.current?.focus();
  };

  const lage = useSchwebendeLage(schwebend && open, ownTrigger, menu);

  useEffect(() => {
    if (!open) return;
    const all = enabledMenuItems(menu.current);
    (initialFocus === "last" ? all.at(-1) : all[0])?.focus();
    const outside = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, initialFocus]);

  const onTriggerKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setInitialFocus(e.key === "ArrowUp" ? "last" : "first");
      setOpen(true);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={container} className="more-actions-menu">
      <button
        ref={setTriggerRef}
        id={id}
        type="button"
        className={`btn${text ? "" : " btn-icon"}${primary ? " btn-primary" : ""}${ghost ? " btn-ghost" : ""}${griff ? " griff" : ""}`}
        aria-label={name === text ? undefined : name}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          setInitialFocus("first");
          setOpen((was) => !was);
        }}
        onKeyDown={onTriggerKey}
        onPointerDown={griff?.onPointerDown}
      >
        {text ? (
          <>
            <span className="ellipsis">{text}</span>
            <Icon name="chevron-down" size={16} />
          </>
        ) : (
          <Icon name={icon} size={16} />
        )}
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={name}
          className={schwebend ? "split-menu split-menu-schwebend" : "split-menu"}
          style={lage}
          onKeyDown={(e) => menuTaste(e, menu.current, closeMenu)}
        >
          <MenuPunkte items={items} schliessen={() => closeMenu(true)} />
        </div>
      )}
    </div>
  );
}

/** Die Punkte des Menüs; ein Klick schließt es (Fokus zurück auf den Auslöser) und führt den Punkt aus */
export function MenuPunkte({ items, schliessen }: { items: ActionMenuItem[]; schliessen: () => void }) {
  return items.map((item, index) => [
    item.trenner && index > 0 && <hr key={`${item.key}-trenner`} className="split-menu-trenner" />,
    item.href ? (
      item.newTab ? (
        <NewTabLink key={item.key} href={item.href} role="menuitem" tabIndex={-1} aria-describedby={item.beschreibung} onClick={schliessen}>
          {item.icon && <Icon name={item.icon} size={16} />}
          <span>{item.label}</span>
        </NewTabLink>
      ) : (
        <a key={item.key} href={item.href} role="menuitem" tabIndex={-1} aria-describedby={item.beschreibung} onClick={schliessen}>
          {item.icon && <Icon name={item.icon} size={16} />}
          <span>{item.label}</span>
        </a>
      )
    ) : (
      <button
        key={item.key}
        type="button"
        role={item.checked === undefined ? "menuitem" : item.radio ? "menuitemradio" : "menuitemcheckbox"}
        aria-checked={item.checked}
        className={item.danger ? "danger" : undefined}
        tabIndex={-1}
        disabled={item.disabled}
        aria-describedby={item.beschreibung}
        onClick={() => {
          schliessen();
          item.onSelect?.();
        }}
      >
        {item.icon && <Icon name={item.icon} size={16} />}
        {item.hinweis ? (
          <span className="split-menu-text">
            <span>{item.label}</span>
            <span className="small muted">{item.hinweis}</span>
          </span>
        ) : (
          <span>{item.label}</span>
        )}
        {item.checked && <Icon name="check" size={16} />}
      </button>
    ),
  ]);
}
