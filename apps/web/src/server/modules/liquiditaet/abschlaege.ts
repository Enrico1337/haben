import { abschlagPosten, abschlagZaehlt, type AbschlagZeile, type LiquiditaetsPosten } from "@haben/core";
import { acceptedQuotePlans, type PlanDraft } from "../rechnungen/index.ts";
import type { Kontext } from "./kontext.ts";
import { erwartung, ladeZahlungsverhalten } from "./zahlungsverhalten.ts";

/*
 * Abschläge aus den Zahlungsplänen angenommener Angebote (#2538): Termine und Steuer schätzt `abschlagPosten` im Kern.
 * Sie folgen dem Zahlungsverhalten des Kunden wie seine offenen Rechnungen (#2759). Ein Angebot in fremder Währung fehlt
 * mit einem Hinweis: Die Vorschau rechnet in Euro.
 */

const entwurf = (d: PlanDraft) => ({
  gross: d.gross,
  tax: d.tax,
  dueDate: d.dueDate,
  paymentTermDays: d.paymentTermDays,
  teilleistung: d.advanceType === "teilleistung",
  serviceTo: d.serviceTo,
  lastschrift: d.paymentMethod === "lastschrift",
});

export async function abschlaegePosten(k: Kontext): Promise<{ posten: LiquiditaetsPosten[]; hinweise: string[] }> {
  const plaene = await acceptedQuotePlans(k.heute);
  if (plaene.length === 0) return { posten: [], hinweise: [] };
  const verhalten = await ladeZahlungsverhalten(k, []);
  const ergebnisse = plaene.map((plan) => {
    const zeilen: AbschlagZeile[] = plan.rows.map((r) => ({
      label: r.label,
      share: r.share,
      // Ein Entwurf „bereits bezahlt“ ist schon auf dem Konto
      status: r.draft?.paymentMethod === "bereits_bezahlt" ? "bezahlt" : r.status,
      gross: r.gross,
      tax: r.tax,
      entwurf: r.draft ? entwurf(r.draft) : null,
    }));
    if (plan.currency !== "EUR") {
      // Der Hinweis nur, solange ein Abschlag fehlt; festgeschriebene stehen als offene Forderung
      const fehlt = zeilen.some(abschlagZaehlt);
      return {
        posten: [],
        hinweis: fehlt ? `Angebot ${plan.number ?? ""}: Der Zahlungsplan in ${plan.currency} fehlt in der Vorschau, sie rechnet in Euro.` : null,
      };
    }
    const median = plan.contactId ? verhalten.mediane.get(plan.contactId) : undefined;
    return abschlagPosten(
      { id: plan.id, nummer: plan.number ?? "", kunde: plan.customer, angenommenAm: plan.decidedOn, leistungBis: plan.serviceTo, zeilen },
      {
        heute: k.heute,
        zahlungsziel: k.zahlungsziel,
        bundesland: k.bundesland,
        versteuerung: k.versteuerung,
        kleinunternehmer: k.kleinunternehmer,
        erwartung: (faellig) => erwartung(k, faellig, median),
      },
    );
  });
  return { posten: ergebnisse.flatMap((e) => e.posten), hinweise: ergebnisse.flatMap((e) => (e.hinweis ? [e.hinweis] : [])) };
}
