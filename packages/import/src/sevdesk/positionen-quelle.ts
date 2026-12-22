import { lexToCents } from "../lexoffice/map.ts";
import type { SevdeskClient } from "./client.ts";
import { sevNumber } from "./map.ts";

/** Belegarten des Abrufs aus sevDesk (Listed in apps/web sevdesk.ts, Sicherungsplan der Web-Oberfläche) */
export type SevPositionenArt = "invoice" | "creditnote" | "voucher" | "order";

/** Ab so vielen offenen Belegen einer Art holt der Lauf ihre Positionen im Massenabruf statt je Beleg */
const cent = (v: string | number | null | undefined) => lexToCents(sevNumber(v));
const MASSENABRUF_AB = 10;

/**
 * Positionen je Beleg, für viele offene Belege einer Art einmal im Massenabruf (#472), sonst je Beleg. Fehlt ein Beleg im
 * Massenabruf, etwa weil er danach angelegt wurde, fragt der Lauf ihn einzeln ab.
 */
export function sevPositionenQuelle(client: SevdeskClient, offen: readonly { kind: SevPositionenArt }[], alle: readonly { kind: SevPositionenArt }[]) {
  const zaehlen = (liste: readonly { kind: SevPositionenArt }[]) => {
    const je = new Map<SevPositionenArt, number>();
    for (const i of liste) je.set(i.kind, (je.get(i.kind) ?? 0) + 1);
    return je;
  };
  const offenJeArt = zaehlen(offen);
  const alleJeArt = zaehlen(alle);
  // Massenabruf erst ab zehn offenen Belegen und nur, wenn sie mindestens die Hälfte der Art sind; sonst lüde ein
  // Folgelauf mit wenigen neuen Belegen alle Positionen des Bestands
  const lohnt = (kind: SevPositionenArt) => {
    const n = offenJeArt.get(kind) ?? 0;
    return n >= MASSENABRUF_AB && n * 2 >= (alleJeArt.get(kind) ?? 0);
  };
  const vorab = new Map<string, Promise<Map<string, unknown[]> | null>>();
  const massen = <P extends { sumNet?: string | number | null }>(
    kind: SevPositionenArt,
    laden: () => Promise<Map<string, P[]>>,
    einzeln: (id: string) => Promise<P[]>,
  ) => {
    /** `sumNet`: Netto des Belegs; passt die Summe der Positionen aus dem Massenabruf nicht, kommt der Beleg einzeln */
    return async (id: string, sumNet?: string | number | null): Promise<P[]> => {
      if (!lohnt(kind)) return einzeln(id);
      // Scheitert der Massenabruf, fragt der Lauf je Beleg wie ohne ihn; Token- und Abbruchfehler kommen dort wieder
      if (!vorab.has(kind))
        vorab.set(
          kind,
          (laden() as Promise<Map<string, unknown[]>>).catch(() => null),
        );
      const alle = (await vorab.get(kind)!) as Map<string, P[]> | null;
      const gefunden = alle?.get(id);
      // Seiten über offset sind kein Schnappschuss: Wird zwischen zwei Seiten etwas gelöscht, fehlt hier eine Position
      if (!gefunden || (sumNet != null && cent(sumNet) !== gefunden.reduce((s, p) => s + cent(p.sumNet), 0))) return einzeln(id);
      return gefunden;
    };
  };
  return {
    invoice: massen(
      "invoice",
      () => client.allDocumentPositions("invoice"),
      (id) => client.invoicePositions(id),
    ),
    creditnote: massen(
      "creditnote",
      () => client.allDocumentPositions("creditNote"),
      (id) => client.creditNotePositions(id),
    ),
    voucher: massen(
      "voucher",
      () => client.allVoucherPositions(),
      (id) => client.voucherPositions(id),
    ),
    order: massen(
      "order",
      () => client.allDocumentPositions("order"),
      (id) => client.orderPositions(id),
    ),
  };
}

export type SevPositionenQuelle = ReturnType<typeof sevPositionenQuelle>;
