/**
 * Der Betreiber kann die Farbe festlegen und den Modus vorgeben. Die persönliche Wahl liegt im Browser (localStorage).
 * Jede Farbe gibt es hell und dunkel; `<html>` trägt die Farbe in data-theme und den Modus in data-mode (light, dark).
 */
export const THEMES = [
  { id: "wald", label: "Wald" },
  { id: "ozean", label: "Ozean" },
  { id: "pflaume", label: "Pflaume" },
  { id: "graphit", label: "Graphit" },
] as const;

/** In der Reihenfolge der Auswahl: „System“ zuerst, weil es der Standard ist */
export const MODES = [
  { id: "system", label: "System" },
  { id: "hell", label: "Hell" },
  { id: "dunkel", label: "Dunkel" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type ModeId = (typeof MODES)[number]["id"];

export const THEME_KEY = "haben-theme";
export const MODE_KEY = "haben-modus";
export const DEFAULT_THEME: ThemeId = "wald";
/** Ohne Wahl und Vorgabe folgt Haben dem Gerät, ein gespeicherter Modus, auch „Hell“, bleibt */
export const DEFAULT_MODE: ModeId = "system";

/** Frühere Werte von THEME_KEY, als Farbe und Modus; gilt, solange kein Modus gespeichert ist */
const LEGACY: Record<string, [ThemeId, ModeId]> = {
  nacht: ["wald", "dunkel"],
  tiefsee: ["ozean", "dunkel"],
  auto: ["wald", "system"],
};

/**
 * Suchparameter, mit dem eine andere Anwendung den Modus übergibt, etwa ein Link des Betreibers zurück zu Haben (#3394).
 * Haben hängt ihn an Links des Betreibers mit `mode = true` an (withMode).
 */
export const MODE_PARAM = "modus";

function paramName(teil: string): string {
  const name = teil.split("=")[0]!;
  try {
    return decodeURIComponent(name.replace(/\+/g, " "));
  } catch {
    return name;
  }
}

/**
 * Hängt den Modus als `?modus=` an eine absolute Adresse; ein vorhandener `modus` wird ersetzt, übrige Parameter und
 * Anker bleiben Zeichen für Zeichen (#3394)
 */
export function withMode(url: string, modus: ModeId): string {
  const ziel = new URL(url);
  const rest = ziel.search
    .slice(1)
    .split("&")
    .filter((teil) => teil !== "" && paramName(teil) !== MODE_PARAM);
  ziel.search = [...rest, `${MODE_PARAM}=${modus}`].join("&");
  return ziel.href;
}

/**
 * Suchteil für eine Weiterleitung des Servers (Anmeldung, Startseite der Steuerberatung): nur ein gültiger Modus geht mit,
 * damit THEME_SCRIPT ihn auf der Zielseite übernimmt; sonst leer (#3394)
 */
export function modeForRedirect(searchStr: string): string {
  const werte = new URLSearchParams(searchStr).getAll(MODE_PARAM);
  return werte.length === 1 && MODES.some((m) => m.id === werte[0]) ? `?${MODE_PARAM}=${werte[0]}` : "";
}

/** Ein übergebener Modus, der sich nicht speichern ließ; setzt THEME_SCRIPT, gilt bis zur eigenen Wahl */
type PassedMode = { __habenModus?: string };

/**
 * Läuft als Inline-Skript im <head>, bevor die Seite gezeichnet wird, damit nichts aufblitzt.
 * „System“ folgt der Einstellung des Geräts, auch wenn sie sich später ändert.
 * Trägt die Adresse genau einen gültigen Modus in `?modus=` (#3394), wird er zur gespeicherten Wahl und verschwindet aus
 * der Adresse; andere Werte bleiben, denn die Auswertungen nutzen `modus` für Buchung und EÜR.
 */
export const THEME_SCRIPT = `(function(){var tk=${JSON.stringify(THEME_KEY)},mk=${JSON.stringify(MODE_KEY)},mp=${JSON.stringify(MODE_PARAM)},themes=${JSON.stringify(THEMES.map((t) => t.id))},modes=${JSON.stringify(MODES.map((m) => m.id))},legacy=${JSON.stringify(LEGACY)};
var e=document.documentElement,b=e.dataset.basis,v=e.dataset.vorgabe;
var m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)");
function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
function key(s){var k=s.split("=")[0];try{return decodeURIComponent(k.replace(/\\+/g," "))}catch(x){return k}}
var p=typeof location!=="undefined"&&typeof URLSearchParams!=="undefined"?new URLSearchParams(location.search).getAll(mp):[];
if(p.length===1&&modes.indexOf(p[0])>=0){try{localStorage.setItem(mk,p[0])}catch(x){window.__habenModus=p[0]}
var r=location.search.slice(1).split("&").filter(function(s){return key(s)!==mp}).join("&");
try{history.replaceState(history.state,"",location.pathname+(r?"?"+r:"")+location.hash)}catch(x){}}
function apply(){var t=get(tk),u=window.__habenModus,mo=modes.indexOf(u)>=0?u:get(mk),l=Object.prototype.hasOwnProperty.call(legacy,t)?legacy[t]:null;
var theme=themes.indexOf(t)>=0?t:l?l[0]:${JSON.stringify(DEFAULT_THEME)};
if(modes.indexOf(mo)<0)mo=l?l[1]:v||${JSON.stringify(DEFAULT_MODE)};
e.dataset.theme=b||theme;e.dataset.mode=mo==="dunkel"||(mo==="system"&&m&&m.matches)?"dark":"light"}
apply();if(m&&m.addEventListener)m.addEventListener("change",apply);window.__habenTheme=apply})();`;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function legacy(): [ThemeId, ModeId] | null {
  const value = stored(THEME_KEY);
  return value !== null && Object.hasOwn(LEGACY, value) ? LEGACY[value]! : null;
}

/** Eine Wahl, die sich nicht speichern ließ (Speicher gesperrt oder voll): Sie gilt bis zum Neuladen */
let unsaved: { theme: ThemeId; mode: ModeId | undefined } | null = null;

/** Was die Auswahl gerade zur Probe zeigt (previewTheme): nur die geprobte Spalte, die andere bleibt bei der Wahl */
type Preview = { theme?: ThemeId | null; mode?: ModeId | null };
let preview: Preview | null = null;

function basis(): ThemeId | undefined {
  return typeof document === "undefined" ? undefined : (document.documentElement.dataset.basis as ThemeId | undefined);
}

export function readTheme(): ThemeId {
  const fest = basis();
  if (fest) return fest;
  if (unsaved) return unsaved.theme;
  const value = stored(THEME_KEY);
  if (THEMES.some((t) => t.id === value)) return value as ThemeId;
  return legacy()?.[0] ?? DEFAULT_THEME;
}

function passedMode(): ModeId | undefined {
  const value = typeof window === "undefined" ? undefined : (window as PassedMode).__habenModus;
  return MODES.some((m) => m.id === value) ? (value as ModeId) : undefined;
}

function chosenMode(): ModeId | undefined {
  if (unsaved?.mode) return unsaved.mode;
  const passed = passedMode();
  if (passed) return passed;
  const value = stored(MODE_KEY);
  if (MODES.some((m) => m.id === value)) return value as ModeId;
  return legacy()?.[1];
}

function modePreset(): ModeId | undefined {
  return typeof document === "undefined" ? undefined : (document.documentElement.dataset.vorgabe as ModeId | undefined);
}

export function readMode(): ModeId {
  return chosenMode() ?? modePreset() ?? DEFAULT_MODE;
}

const listeners = new Set<() => void>();

/** Ein anderer Tab hat Farbe oder Modus gespeichert: einmal zeigen, dann alle Felder melden */
function fromOtherTab(event: StorageEvent) {
  if (event.key !== THEME_KEY && event.key !== MODE_KEY) return;
  applyChoice();
  for (const listener of listeners) listener();
}

/**
 * Für useSyncExternalStore: meldet Änderungen aus saveTheme und saveMode und aus einem anderen Tab (Ereignis `storage`);
 * dann zeigt auch dieser Tab die neue Wahl. Ein Listener auf `storage` für alle Felder, sonst zeigte jedes Feld die Wahl
 * für sich und in wechselnder Reihenfolge mit der Probe
 */
export function subscribeTheme(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", fromOtherTab);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", fromOtherTab);
  };
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Stellt das Gerät gerade dunkel dar? Ohne matchMedia (Server, Tests) hell */
export function deviceIsDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

/** Für useSyncExternalStore: meldet, wenn das Gerät zwischen hell und dunkel wechselt */
export function subscribeDevice(listener: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

/** Setzt data-theme und data-mode an <html>, ohne etwas zu speichern */
function paint(theme: ThemeId, mode: ModeId) {
  document.documentElement.dataset.theme = basis() ?? theme;
  document.documentElement.dataset.mode = mode === "dunkel" || (mode === "system" && deviceIsDark()) ? "dark" : "light";
}

/**
 * Zeigt die Wahl: die gespeicherte über das Skript im <head>, damit „System“ dem Gerät weiter folgt, darüber eine
 * flüchtige Wahl oder eine laufende Probe, die das Skript nicht kennt
 */
function applyChoice() {
  const apply = (window as { __habenTheme?: () => void }).__habenTheme;
  // readTheme und readMode liefern die flüchtige Wahl schon selbst
  if (apply && !preview && !unsaved) apply();
  else paint(preview?.theme ?? readTheme(), preview?.mode ?? readMode());
}

let watchingDevice = false;

/**
 * Wechselt das Gerät zwischen hell und dunkel, zeigt das Skript im <head> die gespeicherte Wahl; danach kommen flüchtige
 * Wahl und Probe wieder darüber. Angemeldet erst, wenn es eine von beiden gibt, also nach dem Skript
 */
function watchDevice() {
  if (watchingDevice || typeof window.matchMedia !== "function") return;
  const media = window.matchMedia(DARK_QUERY);
  if (typeof media.addEventListener !== "function") return;
  watchingDevice = true;
  media.addEventListener("change", () => {
    if (preview || unsaved) applyChoice();
  });
}

function save(theme: ThemeId, mode: ModeId | undefined) {
  try {
    // Bei fester Basis bleibt die frühere Farbwahl erhalten, falls der Betreiber die Vorgabe wieder entfernt.
    if (!basis()) localStorage.setItem(THEME_KEY, theme);
    if (mode) {
      localStorage.setItem(MODE_KEY, mode);
      // Die eigene Wahl ist gespeichert und gilt jetzt vor einem übergebenen Modus, auch im Skript im <head>
      if (typeof window !== "undefined") delete (window as PassedMode).__habenModus;
    }
    unsaved = null;
  } catch {
    // Speicher gesperrt oder voll: Die Wahl gilt bis zum Neuladen, auch im Feld, nach einer Probe und beim Gerätewechsel
    unsaved = { theme, mode };
    watchDevice();
  }
  applyChoice();
  for (const listener of listeners) listener();
}

/**
 * Zeigt Farbe und Modus zur Probe, solange man in der Auswahl darüberfährt, ohne zu speichern; null zeigt wieder die
 * gespeicherte Wahl
 */
export function previewTheme(next: Preview | null) {
  preview = next && (next.theme || next.mode) ? next : null;
  if (preview) watchDevice();
  applyChoice();
}

export function saveTheme(theme: ThemeId) {
  // Beim Überschreiben von „nacht“ und „tiefsee“ den früher gewählten Modus mitnehmen. Eine Vorgabe bleibt veränderlich.
  save(theme, modePreset() ? chosenMode() : readMode());
}

export function saveMode(mode: ModeId) {
  save(readTheme(), mode);
}

/**
 * Die Farbe der Browserleiste (meta theme-color) folgt der Navigation in Farbe und Modus. Der Server kennt die Wahl
 * nicht und liefert die Navigation von Wald hell; danach setzt das jede Änderung an data-theme oder data-mode neu,
 * auch „System“, wenn das Gerät umschaltet. Gibt das Ende der Beobachtung zurück.
 */
export function syncThemeColor(): () => void {
  const root = document.documentElement;
  const update = () => {
    const nav = getComputedStyle(root).getPropertyValue("--nav").trim();
    if (nav) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", nav);
  };
  update();
  const observer = new MutationObserver(update);
  observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-mode"] });
  return () => observer.disconnect();
}
