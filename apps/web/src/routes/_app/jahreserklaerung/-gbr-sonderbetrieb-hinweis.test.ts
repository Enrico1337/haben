import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SonderbetriebHinweis } from "./-gbr-sonderbetrieb-hinweis.tsx";

/* Sondervergütungen sind in der Anlage EÜR Betriebsausgabe; als Entnahme gebucht nicht erfassen */
describe("SonderbetriebHinweis", () => {
  const text = renderToStaticMarkup(createElement(SonderbetriebHinweis)).replace(/<[^>]+>/g, "");

  it("sagt, dass die Sondervergütung in der Anlage EÜR Betriebsausgabe bleibt", () => {
    expect(text).toContain("In der Anlage EÜR der GbR bleibt das Betriebsausgabe");
  });

  it("nennt den Fall Entnahme oder Gewinnvorab, der nicht erfasst wird", () => {
    expect(text).toContain("Ist die Zahlung als Entnahme oder Gewinnvorab gebucht, erfasse sie hier nicht, sonst zählt sie doppelt.");
  });

  it("nennt den Vorabgewinn als Grenze und verweist auf § 35 Abs. 2 Satz 2 EStG (#2541)", () => {
    expect(text).toContain("Eine als Entnahme ausgezahlte Tätigkeitsvergütung kann Vorabgewinn sein");
    expect(text).toContain("Vorabgewinne bildet Haben nicht ab");
    expect(renderToStaticMarkup(createElement(SonderbetriebHinweis))).toContain('href="https://www.gesetze-im-internet.de/estg/__35.html"');
  });

  it("sagt nur von Sonderbetriebseinnahmen und -ausgaben, dass sie nicht in der Anlage EÜR stehen", () => {
    expect(text).toContain("Sonderbetriebseinnahmen und -ausgaben hat der Gesellschafter selbst für die GbR");
    expect(text).not.toMatch(/Sondervergütung[^.]*nicht in der Anlage EÜR/);
  });
});
