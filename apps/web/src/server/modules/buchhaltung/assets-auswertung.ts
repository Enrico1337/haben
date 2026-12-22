import { iabAnlagenueberleitung, nutztHandelsplan, wirtschaftsjahrZu, type EuerDepreciation, type EuerWithdrawals } from "@haben/core";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { loadCompany, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import { withdrawalForYear } from "./asset-entnahme.ts";
import { kleinunternehmerInYear } from "./asset-kleinunternehmer.ts";
import { bookedPrivateUse, canBookYear, listAssets, privateUseAsBooked, privateUseForYear, scheduleOf } from "./assets.ts";
import { iabHerabsetzungen } from "./iab.ts";
import type { AfaBuchenStand } from "../../../lib/offene-afa.ts";
import { listLeasedVehicles, pendingLeasedVehicles, vehicleWithdrawalsForEuer } from "./leased-vehicles.ts";

/** Abschreibungen eines Jahres für die EÜR, aus dem Plan (gebucht oder nicht); mit `assetIds` nur die dieser Anlagen (EÜR je Betrieb, #484) */
export async function depreciationForEuer(year: number, q: Db | Tx = db, assetIds?: ReadonlySet<string>): Promise<EuerDepreciation> {
  const assets = (await q.select().from(schema.assets)).filter((asset) => !assetIds || assetIds.has(asset.id));
  const company = await loadCompany(q);
  const tax = !nutztHandelsplan(company.rechtsform);
  const beginnMonat = company.wirtschaftsjahrBeginn;
  const minderungen = tax
    ? await iabHerabsetzungen(
        assets.map((asset) => asset.id),
        q,
      )
    : new Map<string, number>();
  const result: EuerDepreciation = {
    afa: 0,
    gwg: 0,
    sammelposten: 0,
    restbuchwert: 0,
  };
  for (const asset of assets) {
    const row = scheduleOf(asset, year, { beginnMonat, tax, herabsetzung: minderungen.get(asset.id) }).find((r) => r.year === year);
    if (!row) continue;
    if (asset.method === "gwg") result.gwg += row.depreciation;
    else if (asset.method === "sammelposten") result.sammelposten += row.depreciation;
    else result.afa += row.depreciation;
    if (row.specialDepreciation) result.sonderAfa = (result.sonderAfa ?? 0) + row.specialDepreciation;
    result.restbuchwert += row.disposal;
  }
  return result;
}

/**
 * Privatnutzung (beim Fahrrad nur Umsatzsteuer) und entnommene Anlagen eines Jahres für die EÜR, je mit der Umsatzsteuer
 * darauf; die Privatnutzung schon gebuchter Anlagen wie gebucht, damit EÜR und Abgleich zum Journal passen.
 * Mit `assetIds` nur die dieser Anlagen und ohne gemietete und geleaste Fahrzeuge (EÜR je Betrieb, #484: sie gehören zum Rückfall-Betrieb).
 */
export async function withdrawalsForEuer(year: number, q: Db | Tx = db, assetIds?: ReadonlySet<string>): Promise<EuerWithdrawals> {
  const assets = (await q.select().from(schema.assets)).filter((asset) => !assetIds || assetIds.has(asset.id));
  // Gemietete und geleaste Fahrzeuge (#3085) zählen wie ein Firmenwagen im Anlagenverzeichnis
  const fahrzeuge = assetIds ? { privateKfz: 0, ustEntnahmen: 0 } : await vehicleWithdrawalsForEuer(year, q);
  const result: EuerWithdrawals = { privateKfz: fahrzeuge.privateKfz, anlagenabgang: 0, ustEntnahmen: fahrzeuge.ustEntnahmen };
  const kleinunternehmer = await kleinunternehmerInYear(year, q);
  const gebucht = await bookedPrivateUse(year, q);
  for (const asset of assets) {
    const use = privateUseAsBooked(privateUseForYear(asset, year, kleinunternehmer), gebucht.get(asset.id));
    const withdrawal = withdrawalForYear(asset, year, kleinunternehmer);
    result.privateKfz += use?.withdrawal ?? 0;
    result.anlagenabgang += withdrawal?.value ?? 0;
    result.ustEntnahmen += (use?.vat ?? 0) + (withdrawal?.umsatz.vat ?? 0);
  }
  return result;
}

/** Privatnutzung eines Monats für die Voranmeldung (Kz 81), je Fahrzeug oder Fahrrad */
export async function privateUseForMonth(year: number, month: number, q: Db | Tx = db) {
  const assets = await q.select().from(schema.assets);
  const kleinunternehmer = await kleinunternehmerInYear(year, q);
  return assets.flatMap((asset) => {
    const use = privateUseForYear(asset, year, kleinunternehmer);
    const index = use?.months.indexOf(month) ?? -1;
    const used = index >= 0 ? use!.byMonth[index]! : null;
    if (!used || used.vatBase === 0) return [];
    return [
      {
        assetId: asset.id,
        name: asset.name,
        base: used.vatBase,
        tax: used.vat,
      },
    ];
  });
}

/**
 * Jahre mit noch nicht gebuchter AfA, die sich schon buchen lassen (Vorjahr, im letzten Monat auch das laufende);
 * Jahre sind Wirtschaftsjahre (#2880)
 */
export async function pendingDepreciation(today: string): Promise<{ year: number; count: number; vehicles: number }[]> {
  const einstellung = wirtschaftsjahrEinstellung(await loadCompany());
  const current = wirtschaftsjahrZu(today, einstellung).jahr;
  const result: { year: number; count: number; vehicles: number }[] = [];
  for (const year of [current - 1, current]) {
    if (!canBookYear(year, today, einstellung.beginnMonat)) continue;
    const { anlagen, fahrzeuge } = await offeneAfa(year);
    if (anlagen + fahrzeuge > 0) result.push({ year, count: anlagen, vehicles: fahrzeuge });
  }
  return result;
}

/** Was „AfA … buchen“ im Jahr noch bucht: Anlagen und gemietete oder geleaste Fahrzeuge (#3085) */
export async function offeneAfa(year: number, q: Db | Tx = db): Promise<{ anlagen: number; fahrzeuge: number }> {
  return { anlagen: (await listAssets(year, q)).filter((a) => a.pending).length, fahrzeuge: await pendingLeasedVehicles(year, q) };
}

type Anlagen = Awaited<ReturnType<typeof listAssets>>;
type Fahrzeuge = Awaited<ReturnType<typeof listLeasedVehicles>>;

/**
 * Was „AfA … buchen“ im Jahr bucht, für die Rückfrage auf Anlagen und Jahreserklärung (#2884). Buchbar, wenn etwas offen
 * ist, ab dem letzten Monat des Wirtschaftsjahres (#2880) und nur, wenn kein früheres Jahr offen ist; sonst lehnte bookDepreciation mit
 * „Zuerst … früherer Jahre buchen“ ab.
 * `listen`: die Anlagen und Fahrzeuge des Jahres, wenn der Aufrufer sie schon geladen hat (getAssets).
 */
export async function afaBuchenStand(
  year: number,
  today: string,
  q: Db | Tx = db,
  listen?: { anlagen: Anlagen; fahrzeuge: Fahrzeuge },
): Promise<AfaBuchenStand> {
  const anlagen = listen?.anlagen ?? (await listAssets(year, q));
  const fahrzeuge = listen?.fahrzeuge ?? (await listLeasedVehicles(year, q));
  const offen = anlagen.filter((a) => a.pending);
  const offeneFahrzeuge = fahrzeuge.filter((v) => v.pending).map((v) => v.name);
  const etwasOffen = offen.length + offeneFahrzeuge.length > 0;
  const { beginnMonat } = wirtschaftsjahrEinstellung(await loadCompany(q));
  return {
    jahr: year,
    anlagen: offen.length,
    summe: offen.reduce((s, a) => s + (a.year?.depreciation ?? 0) + (a.year?.specialDepreciation ?? 0), 0),
    fahrzeuge: offeneFahrzeuge,
    buchbar: etwasOffen && canBookYear(year, today, beginnMonat) && !(await fruehereJahreOffen(year, anlagen, fahrzeuge, beginnMonat, q)),
  };
}

/**
 * Ob in einem Jahr vor `year` noch AfA oder Privatnutzung offen ist, ab dem ersten Jahr einer Anlage bzw. eines Fahrzeugs.
 * Dieselbe Bedingung wie die Meldung „Zuerst … früherer Jahre buchen“ in bookDepreciation (todoOfYear, vehiclesTodo):
 * `pending` aus listAssets und listLeasedVehicles ist Arbeit im Jahr, die nicht gebucht ist.
 */
async function fruehereJahreOffen(year: number, anlagen: Anlagen, fahrzeuge: Fahrzeuge, beginnMonat: number, q: Db | Tx): Promise<boolean> {
  // Erstes Wirtschaftsjahr einer Anlage bzw. eines Fahrzeugs (#2880)
  const jahr = (datum: string) => wirtschaftsjahrZu(datum, { beginnMonat }).jahr;
  const erstesJahr = Math.min(year, ...anlagen.map((a) => jahr(a.openingDate ?? a.acquisitionDate)), ...fahrzeuge.map((v) => jahr(v.leaseStart)));
  // Vom Vorjahr rückwärts bis zum ersten Jahr; die Abfragen nacheinander, damit das erste offene Jahr den Rest spart
  for (const y of Array.from({ length: year - erstesJahr }, (_, i) => year - 1 - i)) {
    const { anlagen: a, fahrzeuge: f } = await offeneAfa(y, q);
    if (a + f > 0) return true;
  }
  return false;
}

/** Betroffene Anlagen mit Handelsplan, Steuerplan und der Abweichung im Wirtschaftsjahr. */
export async function iabAnlagenUeberleitungen(year: number, q: Db | Tx = db) {
  const assets = await q.select().from(schema.assets);
  const beginnMonat = (await loadCompany(q)).wirtschaftsjahrBeginn;
  const minderungen = await iabHerabsetzungen(
    assets.map(({ id }) => id),
    q,
  );
  return assets.flatMap((asset) => {
    const minderung = minderungen.get(asset.id) ?? 0;
    if (!minderung && !asset.specialDepreciation.some(({ amount }) => amount > 0)) return [];
    const handelsplan = scheduleOf(asset, year, { beginnMonat });
    const steuerplan = scheduleOf(asset, year, { beginnMonat, tax: true, herabsetzung: minderung });
    const handel = handelsplan.find((row) => row.year === year);
    const steuer = steuerplan.find((row) => row.year === year);
    if (!handel && !steuer) return [];
    const leer = { year, opening: 0, addition: 0, depreciation: 0, disposal: 0, closing: 0 };
    return [
      {
        asset,
        steuerplan,
        sonderAfa: steuer?.specialDepreciation ?? 0,
        steuerlicheAnschaffungskosten: asset.cost - minderung,
        differenz: iabAnlagenueberleitung(handel ?? leer, steuer ?? leer),
      },
    ];
  });
}

export async function iabAnlagenGewinn(year: number, q: Db | Tx = db): Promise<number> {
  return (await iabAnlagenUeberleitungen(year, q)).reduce((sum, { differenz }) => sum + differenz.gewinn, 0);
}
