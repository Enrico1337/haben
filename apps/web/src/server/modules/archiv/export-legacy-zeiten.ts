import { money, csv } from "./csv.ts";
import { contactsBySevdeskId } from "./export-legacy-verlauf.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { legacyTextTemplates, legacyTimeEntries } from "./sevdesk-zusatzdaten.ts";

/*
 * Zeiten und Textvorlagen aus sevDesk im Jahresarchiv (#3629). Die Zeiten kommen aus allen Abrufen (je Kennung die jüngste
 * Fassung) und zählen nach ihrem Tag; die Textvorlagen kommen aus dem jüngsten Abruf, sind wie stammdaten/ der Stand beim Export und stehen in jedem Jahr.
 */

export async function* sevdeskTimeFiles(year: number): AsyncGenerator<ArchiveFile> {
  const times = (await legacyTimeEntries()).filter((t) => t.date?.startsWith(`${year}-`));
  if (times.length) {
    const contacts = new Map((await contactsBySevdeskId(times.flatMap((t) => (t.contactId ? [t.contactId] : [])))).map((c) => [c.sevdeskId, c]));
    yield {
      path: "sevdesk/zeiten.csv",
      content: csv(
        [
          "Datum",
          "Kontakt",
          "Kundennummer",
          "Minuten",
          "Abrechenbar",
          "Abgerechnet am",
          "Stundensatz netto",
          "Netto",
          "Brutto",
          "Steuersatz",
          "Beschreibung",
          "Status in sevDesk",
          "Mitarbeiter in sevDesk",
          "sevDesk-Kontakt-ID",
          "Zeit-ID",
        ],
        times.map((t) => {
          const contact = t.contactId ? contacts.get(t.contactId) : undefined;
          return [
            t.date,
            contact?.name ?? "",
            contact?.kundennummer ?? "",
            t.minutes,
            t.billable,
            t.usedAt ?? "",
            money(t.hourlyNet),
            money(t.sumNet),
            money(t.sumGross),
            t.taxRate,
            t.description,
            t.status,
            t.userId ?? "",
            t.contactId ?? "",
            t.externalId,
          ];
        }),
      ),
      compress: true,
    };
  }
  const templates = await legacyTextTemplates();
  if (templates.length)
    yield {
      path: "sevdesk/textvorlagen.csv",
      content: csv(
        ["Name", "Belegart", "Art", "Verwendung", "Vorgabe", "Text", "HTML", "Vorlage-ID"],
        templates.map((t) => [t.name, t.objectType, t.textType, t.category, t.main, t.text, t.html, t.externalId]),
      ),
      compress: true,
    };
}
