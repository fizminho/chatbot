import { describe, expect, it } from "vitest";
import * as dom from "../public/modules/dom.js";
import * as format from "../public/modules/format.js";
import * as markdown from "../public/modules/markdown.js";
import * as chat from "../public/modules/chat.js";
import * as decision from "../public/modules/decision.js";
import * as decisionPerformance from "../public/modules/decision-performance.js";
import * as dashboard from "../public/modules/dashboard.js";
import * as holdings from "../public/modules/holdings.js";
import * as news from "../public/modules/news.js";
import * as opportunities from "../public/modules/opportunities.js";
import * as position from "../public/modules/position.js";

describe("browser module graph", () => {
  it("imports every feature module without touching the DOM at module load", () => {
    expect(typeof dom.el).toBe("function");
    expect(typeof dom.$).toBe("function");
    expect(typeof format.money).toBe("function");
    expect(typeof markdown.renderMarkdown).toBe("function");
    expect(typeof chat.initChat).toBe("function");
    expect(typeof decision.renderDecisionPanel).toBe("function");
    expect(typeof decisionPerformance.renderDecisionPerformance).toBe("function");
    expect(typeof decisionPerformance.loadDecisionPerformance).toBe("function");
    expect(typeof dashboard.renderDashboard).toBe("function");
    expect(typeof holdings.renderHoldingsView).toBe("function");
    expect(typeof news.renderNewsInto).toBe("function");
    expect(typeof news.renderHoldingAnalyses).toBe("function");
    expect(typeof opportunities.renderLoserMarkets).toBe("function");
    expect(typeof opportunities.renderOpportunity).toBe("function");
    expect(typeof position.renderPositionLevels).toBe("function");
  });
});
