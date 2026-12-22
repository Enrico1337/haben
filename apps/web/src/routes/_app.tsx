import { NavSchriftzug, NavZeichen } from "../components/Schriftzug.tsx";
import { Link, Outlet, type ParsedLocation, createFileRoute, redirect, useRouter, useRouterState } from "@tanstack/react-router";
import { type PointerEvent, type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../components/Icon.tsx";
import { NavTip, NavVarianten, symbolWechseln } from "../components/NavMenu.tsx";
import type { FlyoutWeg } from "../components/NavFlyout.tsx";
import { getAuthState } from "../server/functions/setup.ts";
import { currentYear, type WirtschaftsjahrEinstellung } from "@haben/core";
import { CommandPalette } from "../components/CommandPalette.tsx";
import { TastenkuerzelDialog } from "../components/TastenkuerzelDialog.tsx";
import { Kuerzel } from "../components/Kuerzel.tsx";
import { isDialogOpen } from "../components/ConfirmDialog.tsx";
import { ariaKuerzel } from "../lib/tastatur.ts";
import { PALETTE_ALT_KUERZEL, PALETTE_KUERZEL } from "../lib/tastenkuerzel.ts";
import { DESKTOP_MEDIA, useEinklappKuerzel } from "../lib/use-einklapp-kuerzel.ts";
import { navRechtsform } from "../lib/navigation.ts";
import { readNavCollapsed, saveNavCollapsed, subscribeNavCollapsed } from "../lib/nav-rail.ts";
import { usePageHeadHeight, useScrolled } from "../lib/use-page-head.ts";
import { ImAppLayout, SeitenLaden } from "../components/Fehlerseiten.tsx";
import { navigationZustand } from "../lib/app-navigation.ts";
import { STEUERBERATUNG_START, siehtSeite } from "../lib/rollen.ts";
import { modeForRedirect } from "../lib/theme.ts";
import { anzeigeStand } from "../lib/anmeldestatus.ts";
import { merkeSsoKonto, vergissSsoKonto } from "../lib/sso-erneuerung.ts";
import { SsoErneuerungStatus } from "../components/SsoErneuerungStatus.tsx";

type AuthState = Awaited<ReturnType<typeof getAuthState>>;

/** Was Layout und Seiten aus dem Anmeldestatus lesen (Route.useRouteContext) */
function appKontext(state: AuthState, user: NonNullable<AuthState["user"]>) {
  return {
    user,
    oidc: state.oidc,
    betreiber: state.betreiber,
    rechtsform: state.rechtsform ?? "einzelunternehmen",
    bilanzAbJahr: state.bilanzAbJahr,
    bilanzEinstieg: state.bilanzEinstieg,
    wirtschaftsjahrBeginn: state.wirtschaftsjahrBeginn,
    // Für jahrText, stichtagText und zeitraumText (lib/jahre.ts): Beginn und Gründungstag (#2881)
    wirtschaftsjahr: { beginnMonat: state.wirtschaftsjahrBeginn, gruendung: state.gruendung } satisfies WirtschaftsjahrEinstellung,
    kontenrahmen: state.kontenrahmen ?? "SKR03",
    eigeneSeiten: state.eigeneSeiten,
    hatMitarbeiter: state.hatMitarbeiter,
    ausgeblendet: state.ausgeblendet,
    einrichtung: state.einrichtung,
    firma: state.firma,
    zeichen: state.zeichen,
    firmen: state.firmen,
    firmenportal: state.firmenportal,
    heute: state.heute,
  };
}

type AppKontext = ReturnType<typeof appKontext>;

/** Leitet ohne Sitzung zur Anmeldung, vor der Einrichtung zur Einrichtung, die Steuerberatung auf ihre Seiten */
async function anmeldestatusPruefen(location: ParsedLocation): Promise<AppKontext> {
  const state = await getAuthState();
  if (!state.initialized) throw redirect({ to: "/setup" });
  // Nach Ablauf der SSO-Frist von selbst neu anmelden und hierher zurück (#2048), sonst zur Anmeldeseite
  if (!state.user && state.sitzungAbgelaufen) throw redirect({ href: `/login?anmelden=erneut&weiter=${encodeURIComponent(location.href)}` });
  // Ein übergebener Modus geht mit, die Zielseite übernimmt ihn (#3394)
  if (!state.user) throw redirect({ href: `/login${modeForRedirect(location.searchStr)}` });
  // Die Steuerberatung sieht nur ihre Seiten; die Server Functions prüfen das unabhängig davon selbst
  if (!siehtSeite(state.user.role, location.pathname)) throw redirect({ href: `${STEUERBERATUNG_START}${modeForRedirect(location.searchStr)}` });
  return appKontext(state, state.user);
}

/** Stand der angezeigten Seite: Ändert eine Navigation nur die Suchparameter, fragt beforeLoad nicht neu am Server (#2250) */
const angezeigterStand = anzeigeStand<AppKontext>();

export const Route = createFileRoute("/_app")({
  beforeLoad: async (optionen) => {
    const { location } = optionen;
    return angezeigterStand.fuer(location.pathname, layoutUngueltig(optionen)) ?? (await anmeldestatusPruefen(location));
  },
  component: AppLayout,
});

/**
 * Ob `router.invalidate` das Layout für ungültig erklärt hat; das gilt bis zum nächsten Laden (router-core, `invalidate`).
 * Die Matches nur so weit getypt wie gebraucht: Ihr voller Typ hängt am Routenbaum und damit an dieser Route selbst.
 */
function layoutUngueltig(optionen: object): boolean {
  const { matches } = optionen as { matches: readonly { routeId: string; invalid: boolean }[] };
  return matches.some((match) => match.routeId === "/_app" && match.invalid);
}

/** Merkt den Stand zum Pfad der angezeigten Seite und vergisst ihn, sobald das Layout verschwindet */
function useAngezeigtenStandMerken(pfad: string) {
  const stand = Route.useRouteContext();
  useEffect(() => angezeigterStand.merken(pfad, stand), [pfad, stand]);
  useEffect(() => angezeigterStand.vergessen, []);
}

function useFirmaBrand() {
  const firmaRef = useRef<HTMLSpanElement>(null);
  const [firmaVoll, setFirmaVoll] = useState<string | null>(null);
  // Den vollen Namen nur zeigen, wenn die Marke ihn kürzt (zwei Zeilen am Desktop); am Handy gibt es kein Aufklappen
  function firmaAufklappen() {
    const name = firmaRef.current;
    if (name && window.matchMedia(DESKTOP_MEDIA).matches && name.scrollHeight > name.clientHeight + 1) setFirmaVoll(name.textContent);
  }
  const firmaZuklappen = () => setFirmaVoll(null);
  // Der Zeiger schließt den Namen nicht, solange „Haben“ per Tastatur fokussiert ist (WCAG 1.4.13, „persistent“); nach einem Mausklick hat der Link Fokus ohne :focus-visible, dann schließt das Verlassen ihn
  const firmaZeigerWeg = (event: PointerEvent<HTMLAnchorElement>) => {
    if (!event.currentTarget.matches(":focus-visible")) setFirmaVoll(null);
  };
  // Escape schließt den aufgeklappten Namen auch dann, wenn nur der Zeiger darauf steht und der Fokus woanders ist (WCAG 1.4.13)
  useEffect(() => {
    if (firmaVoll === null) return;
    function zu(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Vor den Tasten der Seite (Esc in der Belegansicht geht sonst zurück zur Liste)
      event.preventDefault();
      event.stopPropagation();
      setFirmaVoll(null);
    }
    window.addEventListener("keydown", zu, true);
    return () => window.removeEventListener("keydown", zu, true);
  }, [firmaVoll]);
  return { firmaRef, firmaVoll, firmaAufklappen, firmaZuklappen, firmaZeigerWeg };
}

/**
 * Zustand der eingeklappten Leiste. Welche Fassung zu sehen ist, entscheidet allein CSS ([data-nav] und die Breite),
 * damit der Server beide liefert und beim Laden nichts nachrückt.
 */
function useRailState() {
  const collapsed = useSyncExternalStore(subscribeNavCollapsed, readNavCollapsed, () => false);
  const [openFlyout, setOpenFlyout] = useState<{ key: string; weg: FlyoutWeg } | null>(null);

  useEffect(() => {
    if (!collapsed) setOpenFlyout(null);
    const mq = window.matchMedia(DESKTOP_MEDIA);
    const zu = () => setOpenFlyout(null);
    mq.addEventListener("change", zu);
    return () => mq.removeEventListener("change", zu);
  }, [collapsed]);

  return { collapsed, openFlyout, setOpenFlyout };
}

/**
 * Esc blendet den Hinweis unter Zeiger oder Fokus aus, bis beides weiterzieht (WCAG 1.4.13, „dismissible“): die Namen der
 * eingeklappten Leiste, die Hinweise am Status (components/Status.tsx, .status-tip) und Erklärungen auf Abruf
 */
function useNavTipEscape() {
  useEffect(() => {
    const root = document.documentElement;
    // Namen der Leiste gibt es nur eingeklappt am Desktop (styles.css); schmal bleibt Esc dort für die Seite
    const desktop = window.matchMedia("not all and (max-width: 860px)");
    // Die Symbole, deren Hinweis Esc ausgeblendet hat
    let ausgeblendet: Element[] = [];
    const taste = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const erklaerungen = document.querySelectorAll('.erklaerung:has(> [role="tooltip"]:not([hidden]))');
      if (erklaerungen.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        for (const erklaerung of erklaerungen) erklaerung.dispatchEvent(new Event("cancel"));
        return;
      }
      if (root.dataset.navTip === "aus") return;
      const leiste = root.dataset.nav && desktop.matches ? ".nav-tip-anker:is(:hover, :focus-visible), " : "";
      const anker = [
        ...document.querySelectorAll(
          `${leiste}.status:hover:has(> .status-tip), a:focus-visible:has(.status-tip), .btn:is(:hover, :focus-visible):has(> .btn-tip)`,
        ),
      ];
      if (anker.length === 0) return;
      // Vor den Tasten der Seite (Esc in der Belegansicht geht sonst zurück zur Liste)
      event.preventDefault();
      event.stopPropagation();
      ausgeblendet = anker;
      root.dataset.navTip = "aus";
    };
    const wieder = () => {
      ausgeblendet = [];
      delete root.dataset.navTip;
    };
    // Erst wenn der Zeiger das Symbol verlässt (nicht beim Wechsel vom Knopf auf sein svg) und es keinen Fokus mehr hat
    const zeigerRaus = (event: globalThis.PointerEvent) => {
      const ziel = event.relatedTarget as Node | null;
      if (ausgeblendet.some((anker) => anker.contains(ziel) || anker.matches(":focus-visible"))) return;
      wieder();
    };
    window.addEventListener("keydown", taste, true);
    document.addEventListener("focusin", wieder);
    document.addEventListener("pointerout", zeigerRaus);
    return () => {
      window.removeEventListener("keydown", taste, true);
      document.removeEventListener("focusin", wieder);
      document.removeEventListener("pointerout", zeigerRaus);
    };
  }, []);
}

function useMobileMenuEscape(menuOpen: boolean, paletteOpen: boolean, onClose: () => void, toggle: RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    if (!menuOpen || paletteOpen) return;
    function onKey(event: KeyboardEvent) {
      // Ein aufgeklappter Bereich im Menü (Firma wechseln) schließt zuerst sich selbst; der Desktop-Umschalter und die
      // verborgene schmale Leiste blockieren Esc nicht
      // Ein Dialog über dem Menü (Tastenkürzel) schließt zuerst sich selbst
      if (event.key !== "Escape" || isDialogOpen() || document.querySelector('#hauptmenue .nav-variante-voll [aria-expanded="true"]:not(.nav-collapse-btn)'))
        return;
      // Vor den Tasten der Seite (Esc in der Belegansicht geht sonst zurück zur Liste)
      event.preventDefault();
      onClose();
      toggle.current?.focus();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menuOpen, paletteOpen, onClose, toggle]);
}

function useSsoKonto(user: AppKontext["user"]) {
  useEffect(() => {
    merkeSsoKonto({ id: user.id, role: user.role, ssoExpiresAt: user.ssoExpiresAt });
  }, [user.id, user.role, user.ssoExpiresAt]);
  useEffect(() => vergissSsoKonto, []);
}

function AppLayout() {
  const { user, rechtsform, bilanzAbJahr, bilanzEinstieg, eigeneSeiten, hatMitarbeiter, ausgeblendet, oidc } = Route.useRouteContext();
  const { gesellschaft, bilanz, gbr } = navRechtsform({ rechtsform, bilanzAbJahr, bilanzEinstieg }, currentYear());
  const inhaber = user.role === "inhaber";
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { collapsed, openFlyout, setOpenFlyout } = useRailState();
  useNavTipEscape();
  useEinklappKuerzel();
  useSsoKonto(user);
  // Die Navigation markiert das Ziel sofort; solange eine andere Seite lädt, zeigt <main> die Ladeansicht statt der alten Seite
  const { resolvedPathname, navPathname, wechseltSeite } = useRouterState({
    select: (state) =>
      navigationZustand({
        status: state.status,
        locationPathname: state.location.pathname,
        resolvedPathname: state.resolvedLocation?.pathname,
        matchPathname: state.matches.at(-1)?.pathname,
      }),
  });
  useAngezeigtenStandMerken(resolvedPathname);
  const main = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const firstPath = useRef(resolvedPathname);
  usePageHeadHeight(main, wechseltSeite ? null : navPathname);
  const scrolled = useScrolled();

  // Nach dem Seitenwechsel steht der Fokus am Anfang des Inhalts, nicht mehr auf dem geklickten Link;
  // Filter und Suche (nur Suchparameter) lassen ihn, wo er ist
  useEffect(() => {
    if (resolvedPathname === firstPath.current) return;
    firstPath.current = resolvedPathname;
    setOpenFlyout(null);
    if (!main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true });
  }, [resolvedPathname, setOpenFlyout]);

  useMobileMenuEscape(menuOpen, paletteOpen, () => setMenuOpen(false), toggle);

  async function signOut() {
    // Erst beim Abmelden laden: der Auth-Client bringt den Passkey-Code mit, den nur Anmeldung und Einstellungen brauchen
    const { authClient } = await import("../lib/auth-client.ts");
    await authClient.signOut();
    // Vorgeladene Seiten und der Anmeldestatus gehören zur beendeten Sitzung
    angezeigterStand.vergessen();
    vergissSsoKonto();
    router.clearCache();
    await router.navigate({ to: "/login" });
  }

  return (
    <div className="shell" data-scrolled={scrolled || undefined}>
      <a href="#inhalt" className="skip-link">
        Zum Inhalt springen
      </a>
      <nav className={`nav${menuOpen ? " open" : ""}`} aria-label="Hauptnavigation" onKeyDown={symbolWechseln}>
        <NavBrand inhaber={inhaber} />
        <NavSearch onOpen={() => setPaletteOpen(true)} />
        <button
          ref={toggle}
          type="button"
          className="nav-toggle"
          aria-expanded={menuOpen}
          aria-controls="hauptmenue"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icon name={menuOpen ? "close" : "menu"} /> Menü
        </button>
        {/* Auf dem Handy schließt ein Klick auf einen Link das Menü */}
        <div className="nav-body" id="hauptmenue" onClick={(event) => (event.target as HTMLElement).closest("a") && setMenuOpen(false)}>
          <NavVarianten
            collapsed={collapsed}
            onToggleCollapse={() => saveNavCollapsed(!collapsed)}
            openFlyout={openFlyout}
            onFlyoutOpen={(key, weg) => setOpenFlyout({ key, weg })}
            onFlyoutClose={(key) => setOpenFlyout((offen) => (offen?.key === key ? null : offen))}
            onSignOut={signOut}
          />
        </div>
      </nav>
      <main className="main" id="inhalt" ref={main} tabIndex={-1}>
        <SsoErneuerungStatus />
        <ImAppLayout.Provider value>{wechseltSeite ? <SeitenLaden /> : <Outlet />}</ImAppLayout.Provider>
      </main>
      <CommandPalette
        open={paletteOpen}
        oidcOnly={oidc.only}
        onOpen={() => setPaletteOpen(true)}
        onClose={() => setPaletteOpen(false)}
        onNavigate={() => setMenuOpen(false)}
        inhaber={inhaber}
        gesellschaft={gesellschaft}
        bilanz={bilanz}
        gbr={gbr}
        hatMitarbeiter={hatMitarbeiter}
        ausgeblendet={ausgeblendet}
        eigeneSeiten={eigeneSeiten}
      />
      <TastenkuerzelDialog />
    </div>
  );
}

function NavBrand({ inhaber }: { inhaber: boolean }) {
  const { firma, zeichen } = Route.useRouteContext();
  const { firmaRef, firmaVoll, firmaAufklappen, firmaZuklappen, firmaZeigerWeg } = useFirmaBrand();
  return (
    <Link
      to={inhaber ? "/" : STEUERBERATUNG_START}
      className="brand nav-tip-anker"
      onPointerEnter={firmaAufklappen}
      onFocus={firmaAufklappen}
      onPointerLeave={firmaZeigerWeg}
      onBlur={firmaZuklappen}
    >
      <NavZeichen firma={zeichen} />
      <NavSchriftzug>
        {/* Mehrere Firmen (#504): Der Name unter der Marke zeigt, in welcher Instanz man gerade arbeitet. Ist er länger
                als zwei Zeilen, klappt er beim Überfahren und mit Fokus nach unten ganz auf (nur am Desktop); das
                Element dafür ist für Hilfstechnik verborgen, der Name steht schon in der Marke */}
        {firma && (
          <span className="brand-firma" ref={firmaRef}>
            {firma}
          </span>
        )}
        {firmaVoll !== null && (
          <span className="brand-firma-voll" aria-hidden="true">
            {firmaVoll}
          </span>
        )}
      </NavSchriftzug>
    </Link>
  );
}

function NavSearch({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      className="btn btn-icon nav-search-btn nav-tip-anker"
      onClick={(event) => {
        event.currentTarget.focus();
        onOpen();
      }}
      aria-keyshortcuts={`${ariaKuerzel(PALETTE_KUERZEL)} ${ariaKuerzel(PALETTE_ALT_KUERZEL)}`}
    >
      <Icon name="search" size={18} />
      <span className="nav-search-label">Suche</span>
      <NavTip>Suche</NavTip>
      <Kuerzel tasten={PALETTE_KUERZEL} className="nav-kbd" aria-hidden="true" />
      <Kuerzel tasten={PALETTE_ALT_KUERZEL} className="nav-kbd" aria-hidden="true" />
    </button>
  );
}
