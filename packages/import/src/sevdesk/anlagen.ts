import { datumDeutsch } from "@haben/core";
import { ASSET_ACCOUNTS, type AssetKind, type Cents, depreciationSchedule, GWG_LIMIT, type Kontenrahmen, assetAccount, kalenderjahr } from "@haben/core";
import { assetKeys, assetKindFromText, type AssetRow } from "../csv-import/assets.ts";
import { duplicateKey, type DuplicateKey } from "../csv-import/plan.ts";
import { lexDate, lexToCents } from "../lexoffice/map.ts";
import { sevDatevNumbers } from "./kategorie.ts";
import { sevNumber } from "./map.ts";
import type { SevAsset } from "./types-anlagen.ts";

/*
 * Anlagenverzeichnis aus sevDesk als Vorschlag für „Anlage übernehmen“ (docs/sevdesk.md, docs/anlagen.md). GET /Asset
 * liefert Anschaffungsdatum, Nettokaufpreis, Nutzungsdauer in Jahren und Verkaufsdatum, aber weder die AfA-Methode noch
 * bisherige Abschreibungen. sevDesk kennt nur lineare AfA und die Sofortabschreibung (Nutzungsdauer 0), keine degressive
 * AfA und keinen Sammelposten. Den Restbuchwert zum Vortag rechnet Haben deshalb selbst: linear und monatsgenau nach
 * § 7 Abs. 1 Satz 1 und 4 EStG, mit demselben Plan, mit dem es danach weiter abschreibt. Alles, was sich daraus nicht
 * sicher ergibt, meldet der Vorschlag, statt zu raten.
 *
 * Beim Wechsel mitten im Jahr kommen die Anlagen zum 01.01., die offenen Posten erst zum Stichtag danach. Was dazwischen
 * angeschafft wurde, steht samt Beleg und Vorsteuer in sevDesk. Haben übernimmt es zum Anschaffungstag mit den vollen
 * Kosten und schreibt ab dem Anschaffungsmonat ab, wie bei einem Zugang im Jahr (§ 7 Abs. 1 Satz 4, § 6 Abs. 2 EStG).
 * Als Beleg in Haben gebucht, zöge es die Vorsteuer ein zweites Mal.
 */

export type SevAnlageStand =
  /** Restbuchwert über 0: übernehmen, nach Bestätigung */
  | "uebernehmen"
  /** Zum ersten Tag in Haben voll abgeschrieben oder abgegangen: nichts zu übernehmen (docs/anlagen.md) */
  | "erledigt"
  /** Lässt sich nicht sicher abbilden: von Hand mit „Anlage übernehmen“ */
  | "ausgeschlossen";

export interface SevAnlage {
  sevId: string;
  nummer: string;
  name: string;
  acquisitionDate: string | null;
  cost: Cents;
  method: "linear" | "gwg" | null;
  usefulLifeMonths: number | null;
  /** Art, soweit sie aus dem Buchungskonto in sevDesk sicher folgt; null = vor dem Übernehmen wählen */
  kind: AssetKind | null;
  /** Name des Buchungskontos in sevDesk */
  kategorie: string | null;
  /** Anlagekonto laut sevDesk, nur bei dessen eigenen Anlagekonten (Pkw, Maschine) */
  sevKonto: { SKR03: string | null; SKR04: string | null } | null;
  /** Erster Tag in Haben dieser Anlage: der 01.01. oder, im Jahr des Wechsels angeschafft, der Anschaffungstag */
  openingDate: string;
  openingBookValue: Cents | null;
  stand: SevAnlageStand;
  /** Warum erledigt oder ausgeschlossen */
  grund: string | null;
  hinweise: string[];
}

/** Kontonummer aus sevDesk („320“) vierstellig wie in Haben („0320“) */
const konto = (value: string | null | undefined) => (value && /^\d{1,4}$/.test(value.trim()) ? value.trim().padStart(4, "0") : null);

/** Anlagekonto laut sevDesk (Nummer unter 1000 in SKR03 oder SKR04), jeder Kontenrahmen für sich */
function sevKontoOf(numbers: { skr03?: string | null; skr04?: string | null } | null): SevAnlage["sevKonto"] {
  const anlage = (value: string | null | undefined) => {
    const account = konto(value);
    return account !== null && account < "1000" ? account : null;
  };
  const out = { SKR03: anlage(numbers?.skr03), SKR04: anlage(numbers?.skr04) };
  return out.SKR03 || out.SKR04 ? out : null;
}

/** Buchungskonten von sevDesk, deren Art feststeht (translationCode des Kontostamms, 1.0) */
const KIND_BY_CODE: Record<string, AssetKind> = {
  ACCOUNTING_TYPE_CARS: "kfz",
  ACCOUNTING_TYPE_VEHICLE: "kfz",
};

/** Anlagearten, deren Anlagekonto nur zu ihnen gehört (ASSET_ACCOUNTS); EDV und Büro teilen sich eines */
const KIND_BY_ACCOUNT: readonly AssetKind[] = ["kfz", "transport"];

/** Buchungskonto aus Buchhaltungsversion 2.0: Art nach den Nummern, jede genannte muss dieselbe ergeben */
function datevKindOf(account: NonNullable<SevAsset["accountDatev"]>): { kind: AssetKind | null; ausschluss: null; hinweis: string | null } {
  const { skr03, skr04 } = sevDatevNumbers(account);
  const numbers = [
    ["SKR03", konto(skr03)],
    ["SKR04", konto(skr04)],
  ] as const;
  if (numbers.every(([, n]) => n === null)) return { kind: null, ausschluss: null, hinweis: "Art wählen: sevDesk nennt das Buchungskonto ohne Nummer" };
  const kinds = new Set(numbers.filter(([, n]) => n !== null).map(([kr, n]) => KIND_BY_ACCOUNT.find((k) => ASSET_ACCOUNTS[kr].anlage[k] === n) ?? null));
  const kind = kinds.size === 1 ? [...kinds][0]! : null;
  const name = account.name?.trim() || account.name03?.trim() || String(account.id);
  return { kind, ausschluss: null, hinweis: kind ? null : `Art wählen: Das Konto „${name}“ in sevDesk legt sie nicht fest` };
}

function kindOf(asset: SevAsset): { kind: AssetKind | null; ausschluss: string | null; hinweis: string | null } {
  const type = asset.accountingType;
  if (!type) {
    if (asset.accountDatev) return datevKindOf(asset.accountDatev);
    return { kind: null, ausschluss: null, hinweis: "Art wählen: sevDesk nennt kein Buchungskonto" };
  }
  const code = type.translationCode ?? "";
  if (code === "ACCOUNTING_TYPE_BUILDINGS") return { kind: null, ausschluss: "Gebäude führt Haben nicht im Anlagenverzeichnis", hinweis: null };
  if (KIND_BY_CODE[code]) return { kind: KIND_BY_CODE[code], ausschluss: null, hinweis: null };
  const name = type.name?.trim() ?? "";
  // Eigene Buchungskonten (mit sevClient, ohne translationCode) tragen nur den Namen, den der Kunde vergeben hat
  if (type.sevClient && !code) {
    const kind = assetKindFromText(name);
    if (kind) return { kind, ausschluss: null, hinweis: null };
  }
  return { kind: null, ausschluss: null, hinweis: `Art wählen: Die Kategorie „${name || type.id}“ in sevDesk legt sie nicht fest` };
}

/**
 * Bildet eine Anlage aus sevDesk auf den Vorschlag zum ersten Tag in Haben ab. `openingDate` muss ein 1. Januar sein: Nur
 * dann ist der Restbuchwert der Buchwert am Ende des Vorjahres im linearen Plan. `firstDay` ist der erste Tag in Haben,
 * der Tag nach dem Stichtag der offenen Posten; ohne ihn gilt der Wechsel zum `openingDate`.
 */
export function mapSevAsset(asset: SevAsset, openingDate: string, firstDay: string = openingDate): SevAnlage {
  if (!openingDate.endsWith("-01-01")) throw new Error("Anlagen aus sevDesk nur zum 01.01. übernehmen");
  const acquisitionDate = lexDate(asset.acquisitionDate);
  const cost = lexToCents(sevNumber(asset.purchasePrice));
  const years = sevNumber(asset.usefulLife);
  const status = String(asset.status ?? "");
  const type = asset.accountingType;
  const datev = type ? null : asset.accountDatev;
  const numbers = type ?? (datev ? sevDatevNumbers(datev) : null);
  const { kind, ausschluss, hinweis } = kindOf(asset);
  const base: SevAnlage = {
    sevId: String(asset.id),
    nummer: String(asset.assetNumber ?? ""),
    name: asset.name?.trim() || `Anlage ${asset.assetNumber ?? asset.id}`,
    acquisitionDate,
    cost,
    method: null,
    usefulLifeMonths: null,
    kind,
    kategorie: type?.name ?? (datev?.name || datev?.name03 || null),
    sevKonto: sevKontoOf(numbers),
    openingDate,
    openingBookValue: null,
    stand: "ausgeschlossen",
    grund: null,
    hinweise: hinweis ? [hinweis] : [],
  };
  const exclude = (grund: string): SevAnlage => ({ ...base, stand: "ausgeschlossen", grund });

  if (!acquisitionDate) return exclude("Ohne Anschaffungsdatum");
  if (cost <= 0) return exclude("Ohne Kaufpreis");
  if (lexToCents(sevNumber(asset.purchasePriceAccounting)) !== cost) return exclude("Kaufpreis und gebuchter Betrag weichen in sevDesk voneinander ab");
  if (!Number.isInteger(years) || years < 0) return exclude(`Nutzungsdauer „${asset.usefulLife}“ ist keine Zahl ganzer Jahre`);
  const saleDate = lexDate(asset.saleDate);
  if (saleDate && saleDate < openingDate) return { ...base, stand: "erledigt", grund: `Am ${datumDeutsch(saleDate)} abgegangen` };
  // Ab dem ersten Tag in Haben gehört die Anschaffung in dessen Bücher; beginnt Haben später, gilt der Anschaffungstag
  if (acquisitionDate >= firstDay) {
    return exclude("Am oder nach dem ersten Tag in Haben angeschafft: als Beleg mit der Kategorie Anlagegut buchen");
  }
  if (ausschluss) return exclude(ausschluss);

  // In 1.0 belegt: 100 bei Nutzungsdauer über 0, 500 bei Sofortabschreibung (test-fixtures/sevdesk); mehr beschreibt sevDesk nicht
  if (years === 0 && status !== "500") return exclude(`Status ${status} bei Nutzungsdauer 0 ist nicht belegt`);
  if (years === 0 && cost > GWG_LIMIT) return exclude("Sofort abgeschrieben, aber über 800 € netto: in sevDesk prüfen");
  if (years > 0 && status !== "100") return exclude(`Status ${status} bei Nutzungsdauer ${years} Jahre ist nicht belegt`);

  const method = years === 0 ? ("gwg" as const) : ("linear" as const);
  const usefulLifeMonths = years === 0 ? null : years * 12;
  const hinweise = [...base.hinweise];
  if (years === 1) {
    hinweise.push("Nutzungsdauer 1 Jahr: Haben schreibt wie sevDesk linear über 12 Monate ab; Computer nach BMF vom 22.02.2022 übernimmst du von Hand");
  }
  if (saleDate) hinweise.push(`In sevDesk am ${datumDeutsch(saleDate)} verkauft: Abgang nach dem Übernehmen auf der Seite der Anlage eintragen`);

  // Im Jahr des Wechsels vor dem ersten Tag in Haben angeschafft: zum Anschaffungstag mit den vollen Kosten, damit der
  // Plan wie bei einem Zugang im Jahr rechnet, linear ab dem Anschaffungsmonat, ein GWG ganz im Anschaffungsjahr
  if (acquisitionDate >= openingDate) {
    hinweise.unshift("Im Jahr des Wechsels angeschafft: Beleg und Vorsteuer stehen in sevDesk, Haben übernimmt die Anlage ohne Beleg zum Anschaffungstag");
    return { ...base, method, usefulLifeMonths, openingDate: acquisitionDate, openingBookValue: cost, stand: "uebernehmen", hinweise };
  }
  if (method === "gwg") {
    return { ...base, method, openingBookValue: 0, stand: "erledigt", grund: "Geringwertiges Wirtschaftsgut, im Anschaffungsjahr voll abgeschrieben" };
  }
  // Kalenderjahr: sevDesk liefert Restbuchwerte zum 31.12., die Übernahme ist am 01.01. (oben geprüft)
  const lastYear = kalenderjahr(openingDate) - 1;
  const plan = depreciationSchedule({ acquisitionDate, cost, method, usefulLifeMonths }, lastYear);
  const bookValue = plan.find((r) => r.year === lastYear)?.closing ?? 0;
  const linear = { ...base, method, usefulLifeMonths, openingBookValue: bookValue };
  if (bookValue === 0) return { ...linear, stand: "erledigt", grund: "Zum ersten Tag in Haben voll abgeschrieben" };
  return { ...linear, stand: "uebernehmen", hinweise };
}

/** Hinweis, wenn sevDesk ein anderes Anlagekonto führte als Haben für die Art nimmt */
export function sevKontoHinweis(anlage: SevAnlage, kind: AssetKind, kontenrahmen: Kontenrahmen): string | null {
  const sev = anlage.sevKonto?.[kontenrahmen];
  if (!sev || !anlage.method) return null;
  const haben = assetAccount(kind, anlage.method, kontenrahmen);
  return sev === haben ? null : `sevDesk führte die Anlage auf ${sev}, Haben bucht sie auf ${haben}`;
}

/** Vermerk in der Notiz; an ihm erkennt Haben die Anlage bei einem weiteren Abruf wieder */
export const sevAnlageNotiz = (anlage: Pick<SevAnlage, "nummer" | "sevId">) => `Aus sevDesk: Anlage Nr. ${anlage.nummer}, ID ${anlage.sevId}`;

/** Schlüssel einer schon übernommenen Anlage aus ihrer Notiz */
export function sevAnlageKeys(note: string | null): DuplicateKey[] {
  const match = /Aus sevDesk: Anlage Nr\. [^,\n]*, ID (\S+)/.exec(note ?? "");
  return match ? duplicateKey("sevDesk-Anlage ID", match[1]) : [];
}

/**
 * Bezeichnung, Anschaffung und Kosten je Anlage, gleiche durchgezählt: Zwei gleiche Monitore aus einer Rechnung sind in
 * sevDesk zwei Anlagen. Die zweite ist erst dann eine Dublette, wenn es in Haben schon zwei gleiche gibt.
 */
export function numberedAssetKeys(assets: readonly { name: string; acquisitionDate: string; cost: Cents }[]): DuplicateKey[][] {
  const seen = new Map<string, number>();
  return assets.map((a) =>
    assetKeys(a).map((key) => {
      const count = (seen.get(key.value) ?? 0) + 1;
      seen.set(key.value, count);
      return count === 1 ? key : { ...key, value: `${key.value} · ${count}.` };
    }),
  );
}

/** Zeile für die Übernahme mit der gewählten Art; nur für Vorschläge mit Stand „uebernehmen“ */
export function sevAnlageRow(anlage: SevAnlage, kind: AssetKind): AssetRow {
  if (anlage.stand !== "uebernehmen" || !anlage.acquisitionDate || !anlage.method || anlage.openingBookValue === null) {
    throw new Error(`Anlage ${anlage.nummer} ist kein Vorschlag zum Übernehmen`);
  }
  return {
    name: anlage.name,
    kind,
    method: anlage.method,
    acquisitionDate: anlage.acquisitionDate,
    cost: anlage.cost,
    usefulLifeMonths: anlage.usefulLifeMonths,
    degressiveRate: null,
    openingDate: anlage.openingDate,
    openingBookValue: anlage.openingBookValue,
    note: sevAnlageNotiz(anlage),
  };
}
