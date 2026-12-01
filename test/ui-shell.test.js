import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");

describe("mobile navigation shell", () => {
  it("keeps all six primary destinations in one bottom-navigation row", () => {
    const nav = html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    expect([...nav.matchAll(/class="nav-item(?: active)?"/g)]).toHaveLength(6);
    expect(css).toMatch(/\.bottom-nav\{[^}]*grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  });

  it("keeps the primary navigation aligned with the six main views", () => {
    const destinations = ["overview", "holdings", "analysis", "performance", "activity", "assistant"];
    for (const destination of destinations) {
      expect(html).toContain(`data-view="${destination}"`);
      expect(html).toContain(`id="view-${destination}"`);
    }
  });
});
