import { useSyncExternalStore } from "react";
import { type ModeId, readMode, subscribeTheme } from "./theme.ts";

/**
 * Der gewählte Modus für Links, die ihn weitergeben (#3394). Auf dem Server und bis zur Hydration null: Die Wahl liegt
 * im Browser, das Server-HTML trägt die Adresse deshalb ohne `?modus=`, und der erste Durchlauf im Browser gleicht ihm.
 */
export function useGewaehlterModus(): ModeId | null {
  return useSyncExternalStore(subscribeTheme, readMode, () => null);
}
