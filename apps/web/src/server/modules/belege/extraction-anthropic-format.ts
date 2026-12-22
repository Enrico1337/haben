import { betaJSONSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import { z } from "zod";
import { extractionSchema } from "./extraction-schema.ts";

/*
 * Das gemeinsame Schema in der Form, die Anthropic annimmt (#3687). Die API übersetzt es in eine Grammatik und lehnt zu
 * große mit 400 ab („The compiled grammar is too large“). Teuer sind Felder mit Union, also auch jedes „Text oder null“:
 * Bis Claude 5.5 sind höchstens 16 erlaubt, daneben gilt eine Grenze ohne Zahl für die ganze Grammatik
 * (https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules#schema-complexity-limits).
 *
 * Deshalb fragt Haben diese Felder hier als Pflichttext ab und liest einen leeren Text als null. Auswahlen, Listen und
 * Objekte behalten ihr null. Die Antwort geht danach durch dasselbe Zod-Schema wie bei jedem Anbieter. Mit einem Modell
 * nach Claude 5.5 fällt die Grenze von 16 weg, und Anthropic rät dort zu null; dann kann der Umweg entfallen.
 *
 * Das Schema steht ohne `$ref` da: Daneben verwirft das SDK die Beschreibung eines Felds.
 */

type Schema = z.core.JSONSchema.JSONSchema;

const JSON_SCHEMA = z.toJSONSchema(extractionSchema);

/** So gibt Zod `z.string().nullable()` aus */
const istTextOderNull = ({ type }: Schema) => Array.isArray(type) && type.length === 2 && type.includes("string") && type.includes("null");

/** Dasselbe Schema mit Pflichttext, wo „Text oder null“ stand, auch in Unterobjekten; Einträge von Listen bleiben */
function mitPflichttext(schema: Schema): Schema {
  if (istTextOderNull(schema)) {
    return { type: "string", description: [schema.description, "leerer Text statt null, wenn die Angabe fehlt"].filter(Boolean).join("; ") };
  }
  return {
    ...schema,
    ...(schema.anyOf && { anyOf: schema.anyOf.map(mitPflichttext) }),
    ...(schema.properties && {
      properties: Object.fromEntries(Object.entries(schema.properties).map(([name, feld]) => [name, mitPflichttext(feld as Schema)])),
    }),
  };
}

/** Rückweg: leerer Text wird null, aber nur in Feldern, die null erlauben; das Wort „null“ zählt als leer */
function leerAlsNull(schema: Schema, wert: unknown): unknown {
  if (istTextOderNull(schema)) return typeof wert === "string" && ["", "null"].includes(wert.trim()) ? null : wert;
  const { properties } = schema.anyOf?.find((variante) => variante.type !== "null") ?? schema;
  if (!properties || !wert || typeof wert !== "object" || Array.isArray(wert)) return wert;
  return Object.fromEntries(Object.entries(wert).map(([name, feld]) => [name, properties[name] ? leerAlsNull(properties[name] as Schema, feld) : feld]));
}

/** Ausgabeformat für `messages.parse`: gesendet wird das Schema mit Pflichttexten, geprüft gegen `extractionSchema` */
export const ANTHROPIC_FORMAT = {
  ...betaJSONSchemaOutputFormat(mitPflichttext(JSON_SCHEMA) as { type: "object" }),
  parse: (content: string) => extractionSchema.parse(leerAlsNull(JSON_SCHEMA, JSON.parse(content))),
};
