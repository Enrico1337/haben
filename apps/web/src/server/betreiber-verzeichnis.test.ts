import { copyFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { betreiberDatei, ladeBetreiberVerzeichnis } from "./betreiber-verzeichnis.ts";
import { manifest } from "./manifest.ts";

const ordner = () => mkdtempSync(join(tmpdir(), "betreiber-"));
const request = (pfad: string) => new Request(new URL(pfad, "https://buchhaltung.example"));
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>Nord</title></svg>';

it("ohne Verzeichnis oder mit leerer ConfigMap bleibt das Manifest von Haben erhalten", async () => {
  for (const pfad of [undefined, "", ordner()]) {
    const { marke, dateien } = ladeBetreiberVerzeichnis(pfad);
    expect(JSON.stringify(marke)).toBe("{}");
    expect(dateien.size).toBe(0);
    const antwort = manifest(marke);
    expect(antwort.headers.get("cache-control")).toBe("no-cache");
    expect(antwort.headers.get("content-type")).toBe("application/manifest+json");
    expect(await antwort.json()).toMatchObject({
      name: "Haben – Buchhaltung",
      short_name: "Haben",
      start_url: "/",
      display: "standalone",
      icons: [{ src: "/icon-192.png" }, { src: "/icon-512.png" }, { src: "/icon-maskable-512.png", purpose: "maskable" }, { src: "/favicon.svg" }],
      share_target: { action: "/api/belege/teilen" },
    });
  }
});

it.each([
  ["betreiber.toml", "[brand", /TOML/],
  ["betreiber.toml", "[brand]\nnam='Nord'", /brand\.nam.*unbekannt/],
  ["betreiber.toml", "[unbekannt]", /unbekannt/],
  ["betreiber.toml", "[brand]\nname=42", /brand\.name/],
  ["betreiber.toml", "[brand]\nname='  '", /brand\.name/],
  ["betreiber.toml", "[appearance]\ntheme='blau'", /appearance\.theme.*Ungültige Option.*wald/],
  ["betreiber.toml", "[appearance]\nmode='hell'", /appearance\.mode.*Ungültige Option.*light/],
  ["betreiber.toml", "[appearance]\nfarbe='wald'", /appearance\.farbe.*unbekannt/],
  ["betreiber.css", Buffer.alloc(1024 * 1024 + 1), /1 MiB/],
  ["symbol.svg", "<html></html>", /SVG/],
  ["logo-on-light.svg", "<svg>", /SVG/],
  ["symbol.svg", '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>', /SVG/],
  ["logo-on-dark.svg", '<svg xmlns="http://www.w3.org/1999/xhtml"></svg>', /SVG/],
  ["icon-512.png", "keine Grafik", /512/],
  ["font.woff2", "wOF2", /WOFF2/],
  ["logo-on-dark.svg", Buffer.alloc(1024 * 1024 + 1), /1 MiB/],
] as const)("verweigert den Start bei %s mit Dateiname und Grund (%#)", (name, inhalt, grund) => {
  const pfad = ordner();
  writeFileSync(join(pfad, name), inhalt);
  expect(() => ladeBetreiberVerzeichnis(pfad)).toThrow(new RegExp(`^${name}: .*${grund.source}`));
});

it.each([
  ["light", "hell"],
  ["dark", "dunkel"],
  ["system", "system"],
])("übersetzt mode = %s in den Modus %s der Oberfläche", (mode, modus) => {
  const pfad = ordner();
  writeFileSync(join(pfad, "betreiber.toml"), `[appearance]\nmode = "${mode}"`);
  expect(ladeBetreiberVerzeichnis(pfad).marke.modus).toBe(modus);
});

it("akzeptiert ConfigMap-Verweise nach innen, lehnt fremde Ziele und Unterverzeichnisse ab", () => {
  const pfad = ordner();
  mkdirSync(join(pfad, "..version"));
  writeFileSync(join(pfad, "..version", "symbol.svg"), svg);
  symlinkSync("..version/symbol.svg", join(pfad, "symbol.svg"));
  expect(ladeBetreiberVerzeichnis(pfad).marke.symbol).toBeDefined();
  const fremd = join(ordner(), "logo.svg");
  writeFileSync(fremd, svg);
  symlinkSync(fremd, join(pfad, "logo-on-light.svg"));
  expect(() => ladeBetreiberVerzeichnis(pfad)).toThrow(/logo-on-light.svg.*außerhalb/);
  const anderer = ordner();
  mkdirSync(join(anderer, "betreiber.toml"));
  expect(() => ladeBetreiberVerzeichnis(anderer)).toThrow(/betreiber.toml.*Datei/);
});

it("liefert bis zum Neustart den alten Stand und gibt eine veraltete Adresse danach nicht wieder frei", async () => {
  const pfad = ordner();
  writeFileSync(join(pfad, "symbol.svg"), svg);
  const alt = ladeBetreiberVerzeichnis(pfad);
  const url = alt.marke.symbol!;
  writeFileSync(join(pfad, "symbol.svg"), svg.replace("Nord", "West"));
  const antwort = betreiberDatei(request(url), "symbol.svg", alt);
  expect(await antwort.text()).toBe(svg);
  expect(antwort.headers.get("content-type")).toBe("image/svg+xml");
  expect(antwort.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(antwort.headers.get("x-content-type-options")).toBe("nosniff");
  expect(antwort.headers.get("content-security-policy")).toMatch(/^sandbox;/);
  const neu = ladeBetreiberVerzeichnis(pfad);
  expect(neu.marke.symbol).not.toBe(url);
  for (const adresse of [url, "/api/betreiber/symbol.svg", `${neu.marke.symbol}&v=alt`]) {
    const fehler = betreiberDatei(request(adresse), "symbol.svg", neu);
    expect(fehler.status).toBe(404);
    expect(fehler.headers.get("cache-control")).toBe("no-store");
  }
  expect(await betreiberDatei(request(neu.marke.symbol!), "symbol.svg", neu).text()).toContain("West");
});

it("veröffentlicht nur Marke und Dateien aus der Liste und bindet die Schrift mit Prüfsumme ein", async () => {
  const pfad = ordner();
  writeFileSync(join(pfad, "betreiber.toml"), "[brand]\nname='Nord & West' # öffentlicher Name");
  writeFileSync(join(pfad, "intern.svg"), svg);
  copyFileSync(new URL("../fonts/letterhead/letterhead-font-a-regular.woff2", import.meta.url), join(pfad, "font.woff2"));
  for (const icon of ["icon-512.png", "icon-maskable-512.png"]) copyFileSync(new URL(`../../public/${icon}`, import.meta.url), join(pfad, icon));
  const stand = ladeBetreiberVerzeichnis(pfad);
  expect(stand.marke.produktname).toBe("Nord & West");
  for (const datei of ["betreiber.toml", "intern.svg", "__proto__", "../intern.svg"]) {
    expect(betreiberDatei(request(`/api/betreiber/${datei}`), datei, stand).status).toBe(404);
    expect(stand.dateien.has(datei)).toBe(false);
  }
  const css = await betreiberDatei(request(stand.marke.css!), "betreiber.css", stand).text();
  expect(css).toContain(stand.dateien.get("font.woff2")!.adresse);
  expect(css).toContain("--sans:Betreiberschrift");
  expect(await manifest(stand.marke).json()).toMatchObject({
    name: "Nord & West",
    short_name: "Nord & West",
    icons: [{ src: stand.marke.icon }, { src: stand.marke.maskierbar, purpose: "maskable" }],
  });
});

it("erkennt den SVG-Namensraum auch mit Präfix am Wurzelelement", () => {
  const pfad = ordner();
  const symbol = join(pfad, "symbol.svg");
  writeFileSync(symbol, '<bild:svg xmlns:bild="http://www.w3.org/2000/svg"/>');
  expect(ladeBetreiberVerzeichnis(pfad).marke.symbol).toBeDefined();
  writeFileSync(symbol, '<bild:svg xmlns:bild="urn:andere" xmlns="http://www.w3.org/2000/svg"/>');
  expect(() => ladeBetreiberVerzeichnis(pfad)).toThrow(/symbol.svg.*SVG/);
});

it("prüft Namensräume je SVG-Gruppe, auch bei mehreren gleichnamigen Elementen", () => {
  const pfad = ordner();
  const symbol = join(pfad, "symbol.svg");
  const gruppe = '<g xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#kreis"/></g>';
  const bild = (zweite: string) => `<svg xmlns="http://www.w3.org/2000/svg"><defs><circle id="kreis" r="15"/></defs>${gruppe}${zweite}</svg>`;
  writeFileSync(symbol, bild(gruppe));
  expect(ladeBetreiberVerzeichnis(pfad).marke.symbol).toBeDefined();
  writeFileSync(symbol, bild('<g><use xlink:href="#kreis"/></g>'));
  expect(() => ladeBetreiberVerzeichnis(pfad)).toThrow(/symbol.svg.*xlink/);
});

it("verweigert den Start, wenn ein SVG einen nicht deklarierten Namensraum verwendet", () => {
  const pfad = ordner();
  const symbol = join(pfad, "symbol.svg");
  const inhalt = '<defs><circle id="kreis" cx="20" cy="20" r="15"/></defs><use xlink:href="#kreis"/>';
  const bild = (attribute: string) => `<svg xmlns="http://www.w3.org/2000/svg" ${attribute} viewBox="0 0 40 40">${inhalt}</svg>`;
  writeFileSync(symbol, bild('xmlns:xlink="http://www.w3.org/1999/xlink"'));
  expect(ladeBetreiberVerzeichnis(pfad).marke.symbol).toBeDefined();
  writeFileSync(symbol, bild(""));
  expect(() => ladeBetreiberVerzeichnis(pfad)).toThrow(/symbol.svg.*SVG/);
});

it("liefert Betreiber-CSS auch ohne Schrift und ändert die Prüfsumme nach dem Neustart", async () => {
  const pfad = ordner();
  writeFileSync(join(pfad, "betreiber.toml"), "[appearance]\ntheme='pflaume'\nmode='light'");
  const stil = ":root { --finding: red; }";
  writeFileSync(join(pfad, "betreiber.css"), stil);
  const alt = ladeBetreiberVerzeichnis(pfad);
  expect(alt.marke).toMatchObject({ theme: "pflaume", modus: "hell" });
  const url = alt.marke.css!;
  writeFileSync(join(pfad, "betreiber.css"), ":root { --finding: blue; }");
  const antwort = betreiberDatei(request(url), "betreiber.css", alt);
  expect(await antwort.text()).toBe(stil);
  expect(antwort.headers.get("content-type")).toBe("text/css");
  expect(antwort.headers.get("cache-control")).toContain("immutable");
  const neu = ladeBetreiberVerzeichnis(pfad);
  expect(neu.marke.css).not.toBe(url);
  expect(betreiberDatei(request(url), "betreiber.css", neu).status).toBe(404);
  copyFileSync(new URL("../fonts/letterhead/letterhead-font-a-regular.woff2", import.meta.url), join(pfad, "font.woff2"));
  const mitSchrift = ladeBetreiberVerzeichnis(pfad);
  expect(mitSchrift.marke.css).not.toBe(neu.marke.css);
  expect(mitSchrift.dateien.get("betreiber.css")?.daten.toString()).toMatch(/^:root .*blue.*\n@font-face/);
});

const portal = `[[links]]
name = "  Portal "
url = "https://portal.example"
position = "before"
open = "same-tab"
`;

function mitLinks(toml: string) {
  const pfad = ordner();
  writeFileSync(join(pfad, "betreiber.toml"), toml);
  return ladeBetreiberVerzeichnis(pfad, "https://buchhaltung.example");
}

it("behält die Darstellung bei Betreiberlinks und trennt öffentliche Angaben von Linkzielen (#3242)", () => {
  const { marke, links } = mitLinks(`[brand]
name = "Studio Nord"
[appearance]
theme = "graphit"
mode = "system"
${portal}`);
  expect(JSON.parse(JSON.stringify(marke))).toEqual({ produktname: "Studio Nord", theme: "graphit", modus: "system" });
  expect(links.map((link) => link.url)).toEqual(["https://portal.example/"]);
});

it("liest Links getrennt von der öffentlichen Marke, in Dateireihenfolge und mit Vorgaben (#3242)", () => {
  expect(ladeBetreiberVerzeichnis().links).toEqual([]);
  const { links, marke } = mitLinks(`${portal}
[[links]]
name = "Hilfe"
url = "https://hilfe.example"
[[links]]
name = "Archiv"
url = "https://archiv.example"
open = "frame"
position = "before"
[[links]]
name = "Konto"
url = "https://konto.example"
position = "after"
open = "new-tab"`);
  expect(links).toEqual([
    { id: "betreiber-1", name: "Portal", url: "https://portal.example/", position: "before", openMode: "same_tab" },
    { id: "betreiber-2", name: "Hilfe", url: "https://hilfe.example/", position: "after", openMode: "new_tab" },
    { id: "betreiber-3", name: "Archiv", url: "https://archiv.example/", position: "before", openMode: "frame" },
    { id: "betreiber-4", name: "Konto", url: "https://konto.example/", position: "after", openMode: "new_tab" },
  ]);
  expect(JSON.stringify(marke)).toBe("{}");
});

it.each([
  ["name", " ", "Name fehlt"],
  ["name", "a".repeat(41), "40 Zeichen"],
  ["url", "ftp://daten.example", "https://"],
  ["url", "https://test:wort@daten.example", "Passwort"],
  ["url", "https://buchhaltung.example:443/a", "andere"],
  ["position", "oben", "before oder after"],
  ["position", "davor", "before oder after"],
  ["open", "fenster", "same-tab, new-tab oder frame"],
  ["open", "same_tab", "same-tab, new-tab oder frame"],
  ["oeffnen", "hier", "unbekannt"],
  ["ziel", "tab", "unbekannt"],
  ["mode", "ja", "true oder false"],
  ["mode", "true", "true oder false"],
])("nennt bei ungültigem Feld %s am zweiten Link Datei, Eintrag und Grund", (feld, wert, grund) => {
  const zweite = { name: "Hilfe", url: "https://hilfe.example", [feld]: wert };
  const toml =
    portal +
    "[[links]]\n" +
    Object.entries(zweite)
      .map(([k, v]) => `${k} = "${v}"`)
      .join("\n");
  expect(() => mitLinks(toml)).toThrow(new RegExp(`betreiber.toml.*links\\[2\\].${feld}.*${grund}`));
});

it("nimmt mode = true an Links im selben und im neuen Tab (#3394)", () => {
  const { links } = mitLinks(`[[links]]
name = "Portal"
url = "https://portal.example"
open = "same-tab"
mode = true
[[links]]
name = "Konto"
url = "https://konto.example"
mode = true
[[links]]
name = "Hilfe"
url = "https://hilfe.example"
mode = false
[[links]]
name = "Archiv"
url = "https://archiv.example"
open = "frame"
mode = false`);
  expect(links).toEqual([
    { id: "betreiber-1", name: "Portal", url: "https://portal.example/", position: "after", openMode: "same_tab", passesMode: true },
    { id: "betreiber-2", name: "Konto", url: "https://konto.example/", position: "after", openMode: "new_tab", passesMode: true },
    { id: "betreiber-3", name: "Hilfe", url: "https://hilfe.example/", position: "after", openMode: "new_tab" },
    { id: "betreiber-4", name: "Archiv", url: "https://archiv.example/", position: "after", openMode: "frame" },
  ]);
  expect(links.filter((link) => "passesMode" in link).map((link) => link.id)).toEqual(["betreiber-1", "betreiber-2"]);
});

it("lehnt mode = true mit open = frame ab (#3394)", () => {
  expect(() => mitLinks('[[links]]\nname = "Archiv"\nurl = "https://archiv.example"\nopen = "frame"\nmode = true')).toThrow(
    /betreiber.toml.*links\[1\].mode.*same-tab oder new-tab/,
  );
});

it("erklärt auch ein fehlendes Feld am Link auf Deutsch (#3242)", () => {
  expect(() => mitLinks('[[links]]\nname = "Archiv"')).toThrow(/betreiber.toml.*links\[1\].url.*erwartet/i);
});

it("nimmt theme_color und background_color aus [appearance] ins Manifest, nur mit betreiber.css (#3332)", async () => {
  const pfad = ordner();
  writeFileSync(join(pfad, "betreiber.css"), ":root{--accent:#0b6e99}");
  writeFileSync(join(pfad, "betreiber.toml"), '[appearance]\ntheme_color = "#0a0a0c"\nbackground_color = "#f4f5f2"');
  const stand = ladeBetreiberVerzeichnis(pfad);
  expect(await manifest(stand.marke).json()).toMatchObject({ theme_color: "#0a0a0c", background_color: "#f4f5f2" });

  writeFileSync(join(pfad, "betreiber.toml"), '[appearance]\ntheme_color = "#0a0a0c"');
  expect(await manifest(ladeBetreiberVerzeichnis(pfad).marke).json()).toMatchObject({ theme_color: "#0a0a0c", background_color: "#F4F5F2" });

  writeFileSync(join(pfad, "betreiber.toml"), '[appearance]\ntheme_color = "schwarz"');
  expect(() => ladeBetreiberVerzeichnis(pfad)).toThrow(/betreiber.toml.*theme_color.*Hex-Farbe/);

  const ohneCss = ordner();
  writeFileSync(join(ohneCss, "betreiber.toml"), '[appearance]\ntheme_color = "#0a0a0c"');
  expect(() => ladeBetreiberVerzeichnis(ohneCss)).toThrow(/betreiber.toml.*theme_color.*betreiber.css/);

  const nurSchrift = ordner();
  copyFileSync(new URL("../fonts/letterhead/letterhead-font-a-regular.woff2", import.meta.url), join(nurSchrift, "font.woff2"));
  writeFileSync(join(nurSchrift, "betreiber.toml"), '[appearance]\ntheme_color = "#0a0a0c"');
  expect(() => ladeBetreiberVerzeichnis(nurSchrift)).toThrow(/betreiber.toml.*theme_color.*betreiber.css/);

  const nurHintergrund = ordner();
  writeFileSync(join(nurHintergrund, "betreiber.css"), ":root{--accent:#0b6e99}");
  writeFileSync(join(nurHintergrund, "betreiber.toml"), '[appearance]\nbackground_color = "#f4f5f2"');
  expect(await manifest(ladeBetreiberVerzeichnis(nurHintergrund).marke).json()).toMatchObject({ theme_color: "#16211C", background_color: "#f4f5f2" });
});
