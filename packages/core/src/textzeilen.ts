/*
 * Textwerte und Zeilen für iCalendar (RFC 5545, Abschnitte 3.1 und 3.3.11; Kalender-Abo der Fristen) und vCard 3.0
 * (RFC 2426, Abschnitte 2.6 und 4; Adressbuch per CardDAV): Beide maskieren Backslash, Semikolon, Komma und
 * Zeilenumbruch gleich und falten Zeilen nach 75 Oktetten.
 */

const oktette = (text: string) => new TextEncoder().encode(text).length;

/** Ein Textwert mit maskiertem Backslash, Semikolon, Komma und Zeilenumbruch */
export const textWert = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n?|\n/g, "\\n");

/** Zeile höchstens 75 Oktette lang, Fortsetzung mit Zeilenumbruch und Leerzeichen; ein Zeichen wird nie geteilt */
export function faltZeile(line: string): string {
  if (oktette(line) <= 75) return line;
  const parts: string[] = [];
  // let: das Stück, das gerade wächst; passt ein Zeichen nicht mehr hinein, beginnt mit ihm das nächste
  let current = "";
  for (const char of line) {
    // Die erste Zeile hat 75 Oktette, jede Fortsetzung 74 hinter dem führenden Leerzeichen
    if (oktette(current + char) > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = char;
    } else current += char;
  }
  return [...parts, current].join("\r\n ");
}
