/*
 * Textwerte und Zeilen für iCalendar (RFC 5545, Kalender-Abo der Fristen) und vCard 3.0 (RFC 2426, Adressbuch per
 * CardDAV): Beide maskieren Backslash, Semikolon, Komma und Zeilenumbruch gleich und falten Zeilen nach 75 Oktetten.
 */

/** Ein Textwert mit maskiertem Backslash, Semikolon, Komma und Zeilenumbruch */
export const textWert = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n?|\n/g, "\\n");

/** Zeile höchstens 75 Oktette lang, Fortsetzung mit Zeilenumbruch und Leerzeichen; ein Zeichen wird nie geteilt */
export function faltZeile(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= 75) return line;
  const parts = [...line].reduce<string[]>(
    (acc, char) => {
      const current = acc[acc.length - 1]!;
      // Die erste Zeile hat 75 Oktette, jede Fortsetzung 74 hinter dem führenden Leerzeichen
      if (Buffer.byteLength(current + char, "utf8") > (acc.length === 1 ? 75 : 74)) acc.push(char);
      else acc[acc.length - 1] = current + char;
      return acc;
    },
    [""],
  );
  return parts.join("\r\n ");
}
