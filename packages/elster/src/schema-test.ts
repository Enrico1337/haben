import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/** Prüft eine Datei gegen ein Schema mit javax.xml.validation (Java 11 startet eine einzelne Quelldatei direkt) */
const VALIDATOR = `
import javax.xml.XMLConstants;
import javax.xml.transform.stream.StreamSource;
import javax.xml.validation.SchemaFactory;
public class XsdPruefen {
  public static void main(String[] a) throws Exception {
    SchemaFactory.newInstance(XMLConstants.W3C_XML_SCHEMA_NS_URI).newSchema(new java.io.File(a[0])).newValidator().validate(new StreamSource(new java.io.File(a[1])));
  }
}`;

/** ELSTER-XML gegen ein lokales Schema; gibt die Fehlermeldung zurück, leer wenn gültig */
export function gegenXsd(xml: string, schema: string): string {
  const dir = mkdtempSync(join(tmpdir(), "elster-"));
  try {
    const file = join(dir, "nutzdaten.xml");
    writeFileSync(file, xml);
    writeFileSync(join(dir, "XsdPruefen.java"), VALIDATOR);
    // E20 hat mehr als 5.000 Knoten im Inhaltsmodell. Das höhere Limit gilt nur für die lokalen Tests.
    execFileSync("java", ["-Djdk.xml.maxOccurLimit=100000", join(dir, "XsdPruefen.java"), schema, file], { stdio: "pipe" });
    return "";
  } catch (error) {
    return String((error as { stderr?: Buffer }).stderr ?? error);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
