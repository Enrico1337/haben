import { DARLEHEN_KONTEN } from "./darlehen.ts";
import { KAPG_STEUER_KONTEN } from "./koerperschaft.ts";
import { ACCOUNT_NAMES } from "./kontennamen.ts";
import { ACCOUNTS, type Kontenrahmen } from "./kontenplan.ts";
import { nichtAbziehbareNebenleistungen, STEUER_KONTEN } from "./steuerzahlung.ts";

/*
 * Kontoart eines Buchungskontos aus einem Altprogramm, das je Position die Kontonummer nennt (sevDesk, #472): ob die
 * Position weder Einnahme noch Ausgabe ist. Nach der Nummer, nicht nach dem Namen, den man in sevDesk frei vergeben kann;
 * Nummern nach DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175), wie sie Haben selbst bucht:
 *
 * - privat: Privatentnahmen, -einlagen, Privatsteuern (SKR03 1810, SKR04 2150: Einkommensteuer samt Soli und
 *   Kirchensteuer), Spenden, Sonderausgaben und außergewöhnliche Belastungen. Im Einzelunternehmen keine Betriebsausgabe bzw. -einnahme (§ 4 Abs. 1 Satz 2 und 8 EStG,
 *   § 12 Nr. 1 und 3 EStG).
 * - geldtransit: Umbuchung zwischen eigenen Konten.
 * - darlehen: Aufnahme und Tilgung, auch eines gewährten Darlehens (Forderung: SKR03 1550, 1551, 1555; SKR04 1360,
 *   1361, 1365); die Zinsen stehen auf eigenen Konten und bleiben Ausgabe bzw. Einnahme.
 * - kapital, gesellschafter, ertragsteuern: Gezeichnetes Kapital, Verbindlichkeiten gegenüber Gesellschaftern,
 *   Körperschaftsteuer, Solidaritätszuschlag und Gewerbesteuer (GmbH und UG). Zu den Ertragsteuern auch die nicht
 *   abziehbaren Nebenleistungen zu Steuern (Zinsen nach §§ 233a bis 237 AO, Verspätungszuschläge; SKR03 2102, 2104, 2105,
 *   2108, 4397; SKR04 7302, 7304, 7306, 7308, 6437): keine Betriebsausgabe (§ 4 Abs. 5b, § 12 Nr. 3 EStG, § 10 Nr. 2
 *   KStG). Die abziehbaren (zur Umsatzsteuer) bleiben Ausgabe.
 * - umsatzsteuer: Umsatzsteuer-Vorauszahlungen (SKR03 1780, SKR04 3820) und Umsatzsteuer aus Vorjahren (SKR03 1790, 1791;
 *   SKR04 3841, 3845), wie die EÜR von Haben sie einordnet (journal-euer.ts); Zahllast wie Erstattung.
 * - sondervorauszahlung: bei Dauerfristverlängerung (SKR03 1781, SKR04 3830); getrennt, weil der Bankabgleich sie auf ihr
 *   eigenes Konto bucht. In der EÜR eigene Zeilen („An das Finanzamt gezahlte“ bzw. „Vom Finanzamt erstattete Umsatzsteuer“),
 *   kein Umsatz und keine Ausgabe mit Steuersatz.
 */

export type LegacyAccountKind = "privat" | "geldtransit" | "darlehen" | "kapital" | "gesellschafter" | "ertragsteuern" | "umsatzsteuer" | "sondervorauszahlung";

/** Konten, die nicht in ACCOUNTS stehen (DATEV-Kontenrahmen 2026) */
const OWN: Record<Kontenrahmen, { privatsteuern: string; privatSonstige: string[]; kapital: string; darlehenGewaehrt: string[] }> = {
  // Sonderausgaben beschränkt und unbeschränkt abzugsfähig, außergewöhnliche Belastungen
  SKR03: { privatsteuern: "1810", privatSonstige: ["1820", "1830", "1850"], kapital: "0800", darlehenGewaehrt: ["1550", "1551", "1555"] },
  SKR04: { privatsteuern: "2150", privatSonstige: ["2200", "2230", "2280"], kapital: "2900", darlehenGewaehrt: ["1360", "1361", "1365"] },
};

const KINDS: Record<Kontenrahmen, Map<string, LegacyAccountKind>> = { SKR03: accountKinds("SKR03"), SKR04: accountKinds("SKR04") };

function accountKinds(kr: Kontenrahmen): Map<string, LegacyAccountKind> {
  const a = ACCOUNTS[kr];
  const out = new Map<string, LegacyAccountKind>();
  for (const account of [a.privatentnahmen, a.privateinlagen, a.spenden, OWN[kr].privatsteuern, ...OWN[kr].privatSonstige]) out.set(account, "privat");
  out.set(a.geldtransit, "geldtransit");
  const darlehen = DARLEHEN_KONTEN[kr];
  for (const account of [...Object.values(darlehen.bank), ...Object.values(darlehen.sonstige), ...OWN[kr].darlehenGewaehrt]) out.set(account, "darlehen");
  out.set(OWN[kr].kapital, "kapital");
  // Verbindlichkeiten gegenüber Gesellschaftern samt Restlaufzeiten, wie in ACCOUNT_NAMES
  for (const [account, name] of Object.entries(ACCOUNT_NAMES[kr]))
    if (name.startsWith("Verbindlichkeiten gegenüber Gesellschaftern")) out.set(account, "gesellschafter");
  const steuer = KAPG_STEUER_KONTEN[kr];
  for (const account of [...steuer.kst, ...steuer.kstVorjahre, ...steuer.soli, ...steuer.soliWeitere, ...steuer.gewst, ...steuer.gewstVorjahre])
    out.set(account, "ertragsteuern");
  for (const account of nichtAbziehbareNebenleistungen(kr)) out.set(account, "ertragsteuern");
  for (const account of [a.ustVorauszahlung, STEUER_KONTEN[kr].ustVorjahr, STEUER_KONTEN[kr].ustFruehereJahre]) out.set(account, "umsatzsteuer");
  out.set(a.sondervorauszahlung, "sondervorauszahlung");
  return out;
}

/** Kontoart einer Kontonummer; null = Einnahme bzw. Ausgabe oder nicht erkannt */
export function legacyAccountKind(kr: Kontenrahmen, account: string): LegacyAccountKind | null {
  const trimmed = account.trim();
  if (!/^[0-9]{1,4}$/.test(trimmed)) return null;
  return KINDS[kr].get(trimmed.padStart(4, "0")) ?? null;
}

/**
 * Kontoart aus allen gespeicherten Antworten des Kontostamms zu einem Konto (skr03 nach SKR03, skr04 nach SKR04). Jede
 * genannte Nummer muss dieselbe Art ergeben; eine Antwort ohne Nummer zählt nicht. Ohne jede Nummer oder bei Widerspruch
 * null, die Position bleibt Einnahme bzw. Ausgabe.
 */
export function legacyAccountKindOf(answers: readonly { skr03?: string | null; skr04?: string | null }[]): LegacyAccountKind | null {
  const kinds = new Set<LegacyAccountKind | null>();
  for (const answer of answers) {
    for (const kr of ["SKR03", "SKR04"] as const) {
      const value = (kr === "SKR03" ? answer.skr03 : answer.skr04)?.trim() ?? "";
      if (value !== "") kinds.add(legacyAccountKind(kr, value));
    }
  }
  return kinds.size === 1 ? [...kinds][0]! : null;
}
