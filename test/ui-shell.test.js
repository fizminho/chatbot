import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");

describe("mobile navigation shell", () => {
  it("keeps all seven primary destinations in one bottom-navigation row", () => {
    const nav = html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    expect([...nav.matchAll(/class="nav-item(?: active)?"/g)]).toHaveLength(7);
    expect(css).toMatch(/\.bottom-nav\{[^}]*grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  });

  it("keeps the primary navigation aligned with the six main views", () => {
    const destinations = ["overview", "holdings", "analysis", "movers", "performance", "activity", "assistant"];
    for (const destination of destinations) {
      expect(html).toContain(`data-view="${destination}"`);
      expect(html).toContain(`id="view-${destination}"`);
    }
  });
});

const appJs = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

describe("v2 UX additions", () => {
  it("exposes news panels, holdings sort/filter and keeps seven nav destinations", () => {
    for (const id of ["news-content", "news-refresh", "position-news", "holding-sort", "holding-status", "holding-reset", "holdings-count"]) {
      expect(html).toContain(`id="${id}"`);
    }
    const nav = html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    expect([...nav.matchAll(/class="nav-item(?: active)?"/g)]).toHaveLength(7);
  });

  it("only links https headlines with noopener and uses text nodes for feed content", () => {
    expect(appJs).toContain("safeHttps");
    expect(appJs).toContain("noopener noreferrer");
    expect(appJs).not.toMatch(/news[\s\S]{0,200}innerHTML/);
  });

  it("supports deep links via the URL hash", () => {
    expect(appJs).toContain("popstate");
    expect(appJs).toContain("routeFromLocation");
  });
});


describe("transaction action modal", () => {
  it("restores the form fields whenever a new action is opened", () => {
    const openAction = appJs.slice(appJs.indexOf("function openAction("), appJs.indexOf("\nfunction closeAction("));
    expect(openAction).toContain('fields.hidden=false;');
    expect(openAction).toMatch(/fields\.hidden=false;fields\.replaceChildren\(\)/);
    for (const mode of ['"trade"', '"edit"']) expect(openAction).toContain(mode);
  });
});

describe("daily losers shortlist",()=>{
 it("provides separate market budgets and provider-ranked analysis output",()=>{
  for(const id of ["losers-refresh","losers-us-budget","losers-my-budget","losers-status","losers-results"])expect(html).toContain(`id="${id}"`);
  expect(appJs).toContain("/api/opportunities/losers");
  expect(appJs).toContain('spend:market.market==="US"?usBudget:myBudget');
  expect(appJs).toContain("candidate.yahooSymbol");
 });
});
