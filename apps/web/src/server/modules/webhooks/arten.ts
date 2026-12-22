/**
 * Ereignisarten der Webhooks (#3186). Jede Art gehört zu einem Bereich der REST-API, in dem der Empfänger das Objekt
 * liest, und zu dessen Leserecht: Nur ein Token mit diesem Recht darf die Art abonnieren. Bankumsätze fehlen, weil die
 * API sie nicht lesen lässt.
 */

/** Art, Bezeichnung für die Oberfläche und Pfad der REST-API, unter dem der Empfänger das Objekt liest */
export const WEBHOOK_EREIGNISSE = {
  "rechnung.festgeschrieben": { label: "Rechnung festgeschrieben", gruppe: "Rechnungen", pfad: "rechnungen", recht: "rechnungen:lesen" },
  "rechnung.versendet": { label: "Rechnung per E-Mail versendet", gruppe: "Rechnungen", pfad: "rechnungen", recht: "rechnungen:lesen" },
  "rechnung.bezahlt": { label: "Rechnung vollständig bezahlt", gruppe: "Rechnungen", pfad: "rechnungen", recht: "rechnungen:lesen" },
  "rechnung.zahlung": { label: "Zahlung zur Rechnung zugeordnet oder aufgehoben", gruppe: "Rechnungen", pfad: "rechnungen", recht: "rechnungen:lesen" },
  "rechnung.storniert": { label: "Rechnung storniert", gruppe: "Rechnungen", pfad: "rechnungen", recht: "rechnungen:lesen" },
  "angebot.festgeschrieben": { label: "Angebot festgeschrieben", gruppe: "Angebote", pfad: "angebote", recht: "angebote:lesen" },
  "angebot.angenommen": { label: "Angebot angenommen", gruppe: "Angebote", pfad: "angebote", recht: "angebote:lesen" },
  "angebot.abgelehnt": { label: "Angebot abgelehnt", gruppe: "Angebote", pfad: "angebote", recht: "angebote:lesen" },
  "beleg.hochgeladen": { label: "Beleg hochgeladen", gruppe: "Belege", pfad: "belege", recht: "belege:lesen" },
  "beleg.gebucht": { label: "Beleg gebucht", gruppe: "Belege", pfad: "belege", recht: "belege:lesen" },
  "beleg.bezahlt": { label: "Beleg vollständig bezahlt", gruppe: "Belege", pfad: "belege", recht: "belege:lesen" },
  "kontakt.angelegt": { label: "Kontakt angelegt", gruppe: "Kontakte", pfad: "kontakte", recht: "kontakte:lesen" },
  "kontakt.geaendert": { label: "Kontakt geändert", gruppe: "Kontakte", pfad: "kontakte", recht: "kontakte:lesen" },
} as const;

export type WebhookEreignis = keyof typeof WEBHOOK_EREIGNISSE;

export const EREIGNIS_ARTEN = Object.keys(WEBHOOK_EREIGNISSE) as [WebhookEreignis, ...WebhookEreignis[]];
