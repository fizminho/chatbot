import { describe, expect, it, vi } from "vitest";
import { loadPortfolioNews } from "../../src/news/context";
import type { ComputedReport } from "../../src/calc/report";
import type { KVNamespace } from "../../src/types";

const report = (rows: Array<{ticker:string;name:string;quantity:number;assetType?:"equity"|"etf"|"mmf"}>) => ({
  positions: rows.map(row => ({
    name: row.name,
    assetType: row.assetType ?? "equity",
    portfolio: { ticker: row.ticker, quantity: row.quantity },
  })),
}) as unknown as ComputedReport;

function memoryCache(): KVNamespace & { values: Map<string,string> } {
  const values = new Map<string,string>();
  return {
    values,
    async get(key) { return values.get(key) ?? null; },
    async put(key,value) { values.set(key,value); },
  };
}

describe("portfolio news context", () => {
  it("fetches only held non-MMF positions and classifies headlines", async () => {
    const cache = memoryCache();
    const fetcher = vi.fn(async () => new Response(
      '<rss><channel><item><title><![CDATA[ABC wins major contract]]></title><link>https://example.com/story</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><source>Example News</source></item></channel></rss>',
      { status: 200 },
    ));
    const result = await loadPortfolioNews(report([
      {ticker:"ABC",name:"ABC Berhad",quantity:100},
      {ticker:"CASH",name:"Cash fund",quantity:100,assetType:"mmf"},
      {ticker:"ZERO",name:"Zero position",quantity:0},
    ]), cache, fetcher, new Date("2026-12-01T12:00:00.000Z"));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].articles[0].categories).toContain("contract_or_order");
    expect(result.positions[0].articles[0].headlineTone).toBe("potentially_positive");
    expect(result.positions[0].articles[0]).toMatchObject({eventNature:"company_specific",materiality:"medium",thesisRelevance:"direct_fundamental",primarySourceVerified:false});
  });

  it("uses cached results and does not refetch", async () => {
    const cache = memoryCache();
    const first = await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]), cache,
      async () => new Response('<rss><channel></channel></rss>'), new Date("2026-12-01T12:00:00.000Z"));
    const second = await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]), cache, vi.fn(),
      new Date("2026-12-01T12:01:00.000Z"));
    expect(first.positions[0].newsStatus).toBe("no_recent_articles");
    expect(second.positions[0].newsStatus).toBe("no_recent_articles");
  });

  it("bypasses the short-lived article cache when an explicit refresh is requested", async () => {
    const cache = memoryCache();
    await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]), cache,
      async () => new Response('<rss><channel><item><title>Older cached story</title><link>https://example.com/old</link></item></channel></rss>', {status:200}),
      new Date("2026-12-01T12:00:00.000Z"));
    const fetcher = vi.fn(async () => new Response(
      '<rss><channel><item><title>Fresh refreshed story</title><link>https://example.com/new</link></item></channel></rss>',
      {status:200},
    ));
    const refreshed = await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]), cache, fetcher,
      new Date("2026-12-01T12:01:00.000Z"), true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(refreshed.positions[0].articles[0].title).toBe("Fresh refreshed story");
  });

  it("isolates provider failures and reports unavailable coverage", async () => {
    const result = await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]),
      undefined, async () => new Response("unavailable", {status:503}));
    expect(result.coverage.unavailableTickers).toEqual(["ABC"]);
    expect(result.positions[0].newsStatus).toBe("unavailable");
    expect(result.positions[0].retrievalError).toContain("HTTP 503");
  });

  it("does not cache total provider failures and cools down Google before the next chat request", async () => {
    const cache = memoryCache();
    let calls = 0;
    const failed = await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]), cache,
      async () => { calls++; return new Response("unavailable", {status:503}); }, new Date("2026-12-01T12:00:00.000Z"));
    const recovered = await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]), cache,
      async () => {
        calls++;
        return new Response('<rss><channel><item><title>ABC update</title><link>https://example.com/a</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>', {status:200});
      }, new Date("2026-12-01T12:01:00.000Z"));
    expect(failed.positions[0].newsStatus).toBe("unavailable");
    expect(recovered.positions[0].newsStatus).toBe("available");
    expect(calls).toBe(7);
    expect(recovered.coverage.partialTickers).toEqual(["ABC"]);
  });

  it("does not call an empty Bing result no-news while Google is cooling down", async () => {
    const cache = memoryCache();
    cache.values.set("portfolio-news:provider:google:cooldown:v1", JSON.stringify({
      until: new Date("2026-12-01T12:15:00.000Z").getTime(),
    }));
    const result = await loadPortfolioNews(report([{ticker:"ABC",name:"ABC",quantity:1}]), cache,
      async () => new Response("<rss><channel></channel></rss>", {status:200}),
      new Date("2026-12-01T12:01:00.000Z"));
    expect(result.positions[0].newsStatus).toBe("unavailable");
    expect(result.positions[0].retrievalError).toContain("skipped during provider cooldown");
    expect(result.coverage.unavailableTickers).toEqual(["ABC"]);
  });

  it("backs off Google across held tickers and marks Bing-only results as partial", async () => {
    const cache = memoryCache();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("news.google.com")) return new Response("temporarily unavailable", {status:503});
      return new Response('<rss><channel><item><title>Company update</title><link>https://example.com/update</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>', {status:200});
    });
    const result = await loadPortfolioNews(report([
      {ticker:"AAA",name:"Alpha Berhad",quantity:1},
      {ticker:"BBB",name:"Beta Berhad",quantity:1},
    ]), cache, fetcher, new Date("2026-12-01T12:00:00.000Z"));
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(String(fetcher.mock.calls[0][0])).toContain("news.google.com");
    expect(String(fetcher.mock.calls[1][0])).toContain("news.google.com");
    expect(String(fetcher.mock.calls[2][0])).toContain("bing.com/news");
    expect(String(fetcher.mock.calls[3][0])).toContain("bing.com/news");
    expect(result.coverage.partialTickers).toEqual(["AAA", "BBB"]);
    expect(result.positions.every(position => position.newsStatus === "available")).toBe(true);
  });
});
