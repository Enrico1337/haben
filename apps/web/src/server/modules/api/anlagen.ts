import { ASSET_KIND_KEYS, ASSET_METHOD_KEYS, inBasisPoints, inCents, sichtbareAnlagen, wirtschaftsjahrZu, type ScheduleYear } from "@haben/core";
import { z } from "zod";
import { ERSTES_JAHR, LETZTES_JAHR } from "../../../lib/jahre.ts";
import { getAsset, listAssets, type Asset } from "../buchhaltung/index.ts";
import { listCostCenters } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import type { ApiRoute } from "./routes.ts";
import { CENTS, isoDate, page, pageQuery, responseSchemas } from "./schemas.ts";

/*
 * Anlagenverzeichnis über die REST-API (#3467): ein eigenes Werkzeug zeigt, was eine Anlage gekostet hat, wie sie
 * abgeschrieben wird und welcher Beleg dazugehört. Nur lesen; Anlegen, Ändern und Abschreiben bleiben in Haben. Die
 * Zahlen sind die der Seite Anlagen (listAssets, sichtbareAnlagen), bei GmbH und UG der Plan nach Handelsrecht.
 */

const cents = inCents(z.number().int()).describe(CENTS);

const assetShape = {
  id: z.uuid(),
  name: z.string().describe("Bezeichnung"),
  kind: z.enum(ASSET_KIND_KEYS).describe("Art der Anlage, bestimmt das Anlagekonto"),
  method: z.enum(ASSET_METHOD_KEYS).describe("Abschreibungsart"),
  account: z.string().describe("Anlagekonto im Kontenrahmen der Firma"),
  acquisitionDate: isoDate.describe("Anschaffungsdatum"),
  cost: cents.describe(`Anschaffungskosten netto (ohne Vorsteuerabzug brutto); ${CENTS}`),
  usefulLifeMonths: z.number().int().nullable().describe("Nutzungsdauer in Monaten; null bei Methoden ohne Nutzungsdauer, etwa GWG"),
  degressiveRate: inBasisPoints(z.number().int()).nullable().describe("Satz der degressiven AfA in Basispunkten, 2500 = 25 %; sonst null"),
  disposalDate: isoDate.nullable().describe("Abgang durch Verkauf, Verschrottung oder Entnahme; null im Bestand"),
  costCenters: z.object({ kost1: z.string().nullable(), kost2: z.string().nullable() }).describe("Kostenstellen (Nummern) der Anlage; null ohne Zuordnung"),
  documentId: z.uuid().nullable().describe("Beleg, aus dem die Anlage beim Buchen entstand (GET /belege/{id}); null bei einer übernommenen Anlage"),
  url: z.url().describe("Seite der Anlage in Haben"),
};

const scheduleYearSchema = z.object({
  year: z.number().int().describe("Wirtschaftsjahr"),
  opening: cents.describe("Buchwert am Jahresanfang, im Jahr der Übernahme zum ersten Tag in Haben"),
  addition: cents.describe("Zugang im Jahr der Anschaffung"),
  depreciation: cents.describe("AfA des Jahres"),
  specialDepreciation: cents.describe("Sonder-AfA des Jahres (§ 7g EStG); 0 ohne"),
  disposal: cents.describe("Restbuchwert beim Abgang, als Aufwand gebucht"),
  closing: cents.describe("Buchwert am Jahresende (Restbuchwert)"),
});

const status = z.enum(["active", "disposed"]);

const assetSummarySchema = z
  .object({
    ...assetShape,
    status: status.describe("Stand am Ende des Jahres: active im Bestand, disposed abgegangen"),
    fiscalYear: scheduleYearSchema.describe("Zeile des Anlagenverzeichnisses im abgefragten Jahr, wie auf der Seite Anlagen"),
    privateUse: z
      .object({
        months: z.array(z.number().int()).describe("Monate des Jahres mit privater Nutzung, 1 bis 12"),
        withdrawal: cents.describe("Entnahme für die private Nutzung; beim Fahrrad 0"),
        vat: cents.describe("Umsatzsteuer auf die private Nutzung"),
      })
      .nullable()
      .describe("Private Nutzung im Jahr (Firmenwagen, Fahrrad), im gebuchten Jahr wie gebucht; null ohne"),
    pending: z.boolean().describe("Im Jahr ist noch etwas zu buchen (AfA, Privatnutzung oder Entnahme); false, wenn gebucht oder nichts anfällt"),
  })
  .register(responseSchemas, { id: "AssetSummary" });

export const assetListSchema = page(assetSummarySchema)
  .extend({ year: z.number().int().describe("Abgefragtes Wirtschaftsjahr") })
  .register(responseSchemas, { id: "AssetList" });

export const assetDetailSchema = z
  .object({
    ...assetShape,
    status: status.describe("Stand heute: active im Bestand, disposed abgegangen"),
    schedule: z
      .array(scheduleYearSchema)
      .describe(
        "Ganzer Abschreibungsplan je Jahr mit AfA und Restbuchwert, bis zum Ende der Nutzungsdauer oder bis zum Abgang; mit Erinnerungswert bis zum laufenden Jahr. Ein Sammelposten läuft nach einem Abgang weiter über seine fünf Jahre (§ 6 Abs. 2a Satz 3 EStG)",
      ),
  })
  .register(responseSchemas, { id: "Asset" });

const assetQuerySchema = z
  .object({
    year: z.coerce.number().int().min(ERSTES_JAHR).max(LETZTES_JAHR).optional().describe("Wirtschaftsjahr; fehlt es, das laufende"),
    status: status.optional().describe("Nur Anlagen im Bestand (active) oder abgegangene (disposed), jeweils am Ende des Jahres"),
    ...pageQuery,
  })
  .strict();

async function costCenterCodes() {
  const codes = new Map((await listCostCenters()).map((c) => [c.id, c.code]));
  return (asset: Asset) => ({
    kost1: asset.kost1Id ? (codes.get(asset.kost1Id) ?? null) : null,
    kost2: asset.kost2Id ? (codes.get(asset.kost2Id) ?? null) : null,
  });
}

function assetOut(asset: Asset, kost: (asset: Asset) => { kost1: string | null; kost2: string | null }, baseUrl: string) {
  return {
    id: asset.id,
    name: asset.name,
    kind: asset.kind,
    method: asset.method,
    account: asset.account,
    acquisitionDate: asset.acquisitionDate,
    cost: asset.cost,
    usefulLifeMonths: asset.usefulLifeMonths,
    degressiveRate: asset.degressiveRate,
    disposalDate: asset.disposalDate,
    costCenters: kost(asset),
    documentId: asset.documentId,
    url: `${baseUrl}/anlagen/${asset.id}`,
  };
}

const scheduleYearOut = (row: ScheduleYear) => ({ ...row, specialDepreciation: row.specialDepreciation ?? 0 });

async function listAssetsHandler(request: ApiRequest): Promise<ApiResult> {
  const query = validate(assetQuerySchema, request.query);
  if ("failure" in query) return query.failure;
  const { limit, offset } = query.data;
  const { wirtschaftsjahrBeginn: beginnMonat } = await loadCompany();
  const year = query.data.year ?? wirtschaftsjahrZu(request.today, { beginnMonat }).jahr;
  const disposed = (asset: Asset) => asset.disposalDate !== null && wirtschaftsjahrZu(asset.disposalDate, { beginnMonat }).jahr <= year;
  const matching = sichtbareAnlagen(await listAssets(year), year).filter(
    (asset) => !query.data.status || (query.data.status === "disposed") === disposed(asset),
  );
  const kost = await costCenterCodes();
  return ok({
    year,
    data: matching.slice(offset, offset + limit).map((asset) => ({
      ...assetOut(asset, kost, request.baseUrl),
      status: disposed(asset) ? "disposed" : "active",
      // Wie die Zeile der Seite Anlagen: ohne Zeile im Plan steht der Buchwert, sonst 0
      fiscalYear: asset.year
        ? scheduleYearOut(asset.year)
        : { year, opening: asset.closing ?? 0, addition: 0, depreciation: 0, specialDepreciation: 0, disposal: 0, closing: asset.closing ?? 0 },
      privateUse:
        asset.privateUseYear && asset.privateUseYear.months.length > 0
          ? { months: asset.privateUseYear.months, withdrawal: asset.privateUseYear.withdrawal, vat: asset.privateUseYear.vat }
          : null,
      pending: asset.pending,
    })),
    total: matching.length,
    limit,
    offset,
  } satisfies z.input<typeof assetListSchema>);
}

async function getAssetHandler(request: ApiRequest): Promise<ApiResult> {
  const found = await getAsset(request.params.id!);
  if (!found) return notFound("Anlage nicht gefunden.");
  const { asset, schedule } = found;
  return ok({
    ...assetOut(asset, await costCenterCodes(), request.baseUrl),
    status: asset.disposalDate !== null && asset.disposalDate <= request.today ? "disposed" : "active",
    schedule: schedule.map(scheduleYearOut),
  } satisfies z.input<typeof assetDetailSchema>);
}

export const ASSET_ROUTES: ApiRoute[] = [
  {
    method: "GET",
    path: "/anlagen",
    scope: "anlagen:lesen",
    tag: "Anlagen",
    summary: "Anlagenverzeichnis eines Jahres",
    description:
      "Dieselben Anlagen und Zahlen wie die Seite Anlagen für das Jahr: Buchwert am Jahresanfang, Zugang, AfA, Abgang und Restbuchwert am Jahresende, " +
      "dazu der Beleg, aus dem die Anlage entstand. Sortiert nach Anschaffungsdatum und Bezeichnung.",
    query: assetQuerySchema,
    responses: { 200: { schema: "AssetList", description: "Eine Seite Anlagen des Jahres" } },
    handler: listAssetsHandler,
  },
  {
    method: "GET",
    path: "/anlagen/{id}",
    scope: "anlagen:lesen",
    tag: "Anlagen",
    summary: "Anlage lesen",
    description:
      "Stammdaten der Anlage mit Beleg und ganzem Abschreibungsplan bis zum Ende der Nutzungsdauer oder bis zum Abgang; ein Sammelposten über seine fünf Jahre.",
    responses: { 200: { schema: "Asset", description: "Die Anlage" } },
    handler: getAssetHandler,
  },
];
