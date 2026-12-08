import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Loads the portfolio-risk renderer from public/modules/dashboard.js and runs it against a tiny DOM stub.
// It guards the historical-not-forecast labelling and withholds figures unless status is ready.
const source = readFileSync(new URL("../public/modules/dashboard.js", import.meta.url), "utf8");

class Node {
  constructor(tag) {
    this.tagName = tag;
    this.className = "";
    this.children = [];
    this.dataset = {};
    this.text = "";
  }
  set textContent(value) {
    this.text = String(value);
    this.children = [];
  }
  get textContent() {
    return this.text + this.children.map(child => child.textContent).join("");
  }
  append(...nodes) {
    for (const node of nodes) if (typeof node !== "string") this.children.push(node);
    return this;
  }
  replaceChildren(...nodes) {
    this.children = [...nodes];
    this.text = "";
  }
  addEventListener() {}
  get childElementCount() {
    return this.children.length;
  }
}

function load() {
  const nodes = new Map();
  const $ = selector => {
    if (!nodes.has(selector)) nodes.set(selector, new Node("div"));
    return nodes.get(selector);
  };
  const document = {
    createElement: tag => new Node(tag),
    createDocumentFragment: () => new Node("fragment"),
    querySelector: $,
  };
  const pick = name => {
    const start = source.indexOf(`function ${name}(`);
    expect(start).toBeGreaterThan(-1);
    // Each renderer is a top-level function; take until the next top-level function declaration.
    const next = source.indexOf("\nfunction ", start + 1);
    return source.slice(start, next === -1 ? undefined : next);
  };
  const body = [
    "const $=(s)=>__$(s);",
    "const el=(tag,cls,text)=>{const n=__doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};",
    'const number=(v,d=2)=>{if(v===null||v===undefined||!Number.isFinite(Number(v)))return "N/A";return Number(v).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d})};',
    'const chip=(s)=>{const n=__doc.createElement("span");n.className="status-chip";n.textContent=String(s);return n};',
    pick("pctText"),
    pick("renderPortfolioRiskV2"),
    "return {renderPortfolioRiskV2};",
  ].join("\n");
  const api = new Function("__$", "__doc", body)($, document);
  return { api, nodes };
}

describe("portfolio risk renderer (§17.5)", () => {
  it("labels historical measures as not forecasts and withholds figures when status is not ready", () => {
    const { api, nodes } = load();
    api.renderPortfolioRiskV2({
      portfolioRiskV2: {
        status: "insufficient_history",
        methodology: "historical_daily_returns_myr",
        observations: 12,
        notes: ["Need 40 observations."],
      },
    });
    const text = nodes.get("#portfolio-risk-content").textContent;
    expect(text).toContain("Historical daily-return measures");
    expect(text).toContain("they are not forecasts");
    expect(text).toContain("Figures are withheld");
    expect(text).not.toContain("VaR");
  });
});
