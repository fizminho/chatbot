import { describe, expect, it, vi } from "vitest";
import { loadLoserNews, type LoserNewsCandidate } from "../../src/news/losers";
import type { KVNamespace } from "../../src/types";

function candidate(ticker: string, market: "US" | "MY", dropCause: LoserNewsCandidate["dropCause"] = "gap_event"): LoserNewsCandidate {
  return { ticker, name: "Example " + ticker, market, dropCause, residualZ: -2.4 };
}
function cache(): KVNamespace {
  const values = new Map<string, string>();
  return {
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, value); },
  };
}
function feed(title = ""): Response {
  const item = title ? "<item><title>" + title + "</title><link>https://news.example/story</link><source>Example News</source><pubDate>Fri, 04 Dec 2026 10:00:00 GMT</pubDate></item>" : "";
  return new Response("<rss><channel>" + item + "</channel></rss>", { status: 200, headers: { "Content-Type": "application/rss+xml" } });
}

describe("Daily Losers budgeted news overlay", () => {
  it("checks at most ten eligible names per market and skips market-wide declines", async () => {
    const candidates = [
      ...Array.from({ length: 12 }, (_, i) => candidate("US" + i, "US")),
      ...Array.from({ length: 12 }, (_, i) => candidate("MY" + i, "MY", "capitulation")),
      candidate("SPY", "US", "market_wide"),
    ];
    const fetcher = vi.fn(async () => feed());
    const result = await loadLoserNews(candidates, undefined, fetcher as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    expect(result.requested).toBe(20);
    expect(result.checked).toBe(20);
    expect(result.skippedMarketWide).toBe(1);
    expect(result.deferredByBudget).toBe(0);
    expect(result.providerCallsPerTickerMax).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(20);
  });

  it("marks a large unexplained gap as a five-session wait when no articles are found", async () => {
    const result = await loadLoserNews([candidate("GAP", "US")], undefined, vi.fn(async () => feed()) as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    expect(result.assessments[0]).toMatchObject({
      status: "no_recent_articles", materialNegative: false, unexplainedGap: true, requiredWaitSessions: 5,
    });
  });

  it("flags material capital, debt and regulatory headlines without relying on sentiment adjectives", async () => {
    const fetcher = vi.fn(async () => feed("Company announces private placement to raise capital"));
    const result = await loadLoserNews([candidate("RAISE", "US", "drift_selloff")], undefined, fetcher as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    expect(result.assessments[0].materialNegative).toBe(true);
  });

  it("marks earnings-related gap events for a five-session wait", async () => {
    const fetcher = vi.fn(async () => feed("Company reports quarterly earnings results"));
    const result = await loadLoserNews([candidate("EARN", "MY")], undefined, fetcher as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    expect(result.assessments[0]).toMatchObject({ earningsRelated: true, requiredWaitSessions: 5 });
  });

  it("does not interpret unavailable coverage as no news or as safe", async () => {
    const fetcher = vi.fn(async () => new Response("provider error", { status: 503 }));
    const result = await loadLoserNews([candidate("ERR", "US")], undefined, fetcher as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    expect(result.assessments[0]).toMatchObject({
      status: "unavailable", materialNegative: null, unexplainedGap: true, requiredWaitSessions: 5,
    });
  });

  it("cools down a failing Google feed and keeps one provider request per remaining ticker", async () => {
    const kv = cache();
    const fetcher = vi.fn(async () => new Response("provider error", { status: 503 }));
    const result = await loadLoserNews([candidate("FAIL1", "US"), candidate("FAIL2", "US")], kv, fetcher as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.providerCallsPerTickerMax).toBe(1);
    expect(await kv.get("loser-news:google-cooldown:v2")).not.toBeNull();
  });

  it("reuses cached evidence without additional provider calls", async () => {
    const kv = cache();
    const fetcher = vi.fn(async () => feed("Company announces private placement"));
    await loadLoserNews([candidate("CACHE", "US", "capitulation")], kv, fetcher as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    const firstCalls = fetcher.mock.calls.length;
    const result = await loadLoserNews([candidate("CACHE", "US", "capitulation")], kv, fetcher as typeof fetch, new Date("2026-12-04T12:00:00.000Z"));
    expect(fetcher.mock.calls.length).toBe(firstCalls);
    expect(result.assessments[0].materialNegative).toBe(true);
  });
});
