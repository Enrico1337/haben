// Woran Liste und Detail eine Zuordnung der Automatik erkennen (auto-zuordnung.ts)

import { type SQL, sql } from "drizzle-orm";

/** Akteur der Zuordnungen ohne Klick im Änderungsprotokoll; daran erkennen Liste und Detail sie (`automatischZugeordnetSql`) */
export const AUTO_ZUORDNUNG_ACTOR = "system:bank-zuordnung";

/**
 * Ob ein Umsatz eine noch gültige Zuordnung der Automatik trägt: Das Änderungsprotokoll nennt beim Anlegen der Zuordnung
 * ihren Akteur. Eine eigene Spalte an `allocations` gibt es nicht; wer gebucht hat, steht nur im Protokoll.
 */
export const automatischZugeordnetSql = (zuordnung: SQL) => sql<boolean>`exists (
  select 1 from audit_log l
   where l.table_name = 'allocations' and l.row_id = ${zuordnung}::text and l.action = 'INSERT' and l.actor = ${AUTO_ZUORDNUNG_ACTOR})`;
