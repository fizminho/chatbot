import { describe, expect, it, vi } from "vitest";
import { fetchGoogleNewsRss, parseGoogleNewsRss } from "../../src/news/rss";

const now = "2026-12-01T12:00:00.000Z";
const feed = (items: string) => `<?xml version="1.0"?><rss><channel>${items}</channel></rss>`;
const item = (title: string, link: string, date: string, source = "Example News") =>
  `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${date}</pubDate><source>${source}</source></item>`;

describe("Google News RSS normalisation", () => {
  it("normalises publisher, publication timestamp, freshness and ticker", () => {
    const xml = feed(item("Company wins major contract", "https://example.com/story", "Tue, 01 Dec 2026 10:00:00 GMT"));
    expect(parseGoogleNewsRss(xml, "abc", now)).toMatchObject([{
      ticker: "ABC",
      title: "Company wins major contract",
      publisher: "Example News",
      publishedAt: "2026-12-01T10:00:00.000Z",
      freshness: "fresh",
      ageHours: 2,
      source: "google_news_rss",
    }]);
  });

  it("deduplicates identical URLs and sorts newest first", () => {
    const xml = feed(
      item("Older", "https://example.com/old", "Mon, 30 Nov 2026 10:00:00 GMT") +
      item("Newer", "https://example.com/new", "Tue, 01 Dec 2026 11:00:00 GMT") +
      item("Duplicate", "https://example.com/new", "Tue, 01 Dec 2026 11:00:00 GMT"),
    );
    const result = parseGoogleNewsRss(xml, "ABC", now);
    expect(result.map(article => article.title)).toEqual(["Newer", "Older"]);
  });

  it("drops unsafe URLs, malformed links and articles older than 14 days", () => {
    const xml = feed(
      item("Unsafe", "http://example.com/insecure", "Tue, 01 Dec 2026 10:00:00 GMT") +
      item("Old", "https://example.com/old", "Mon, 10 Nov 2026 10:00:00 GMT") +
      item("Good", "https://example.com/good", "Tue, 01 Dec 2026 10:00:00 GMT"),
    );
    expect(parseGoogleNewsRss(xml, "ABC", now).map(article => article.title)).toEqual(["Good"]);
  });

  it("labels undated and future-dated items as undated instead of fresh", () => {
    const xml = feed(
      "<item><title>No date</title><link>https://example.com/no-date</link></item>" +
      item("Future", "https://example.com/future", "Tue, 01 Dec 2026 13:00:00 GMT"),
    );
    expect(parseGoogleNewsRss(xml, "ABC", now).map(article => article.freshness)).toEqual(["undated", "undated"]);
  });

  it("rejects invalid tickers and oversized feeds", () => {
    expect(() => parseGoogleNewsRss(feed(""), "bad ticker", now)).toThrow("Invalid ticker");
    expect(() => parseGoogleNewsRss("x".repeat(300_001), "ABC", now)).toThrow("size limit");
  });

  it("uses the Malaysia Google News RSS query and also queries Bing", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      if (calls.length === 1) {
        const url = new URL(String(input));
        expect(url.hostname).toBe("news.google.com");
        expect(url.searchParams.get("gl")).toBe("MY");
        const query = url.searchParams.get("q") ?? "";
        expect(query).toContain('"ABC Berhad" OR ABC');
        expect(query).toContain("when:14d");
        return new Response(feed(item("ABC update", "https://example.com/abc", "Tue, 01 Dec 2026 10:00:00 GMT")), { status: 200 });
      }
      expect(new URL(String(input)).hostname).toBe("www.bing.com");
      return new Response(feed(""), { status: 200 });
    });
    const result = await fetchGoogleNewsRss("ABC", "ABC Berhad", fetcher, new Date(now));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(calls[1]).toContain("bing.com/news/search");
    expect(result[0].ticker).toBe("ABC");

    await expect(fetchGoogleNewsRss("ABC", "ABC", async () => new Response("unavailable", { status: 503 }), new Date(now)))
      .rejects.toThrow("HTTP 503");
  });

  it("does not treat an HTML block page as a successful empty feed", async () => {
    const fetcher = vi.fn(async () => new Response("<html>blocked</html>", { status: 200 }));
    await expect(fetchGoogleNewsRss("ABC", "ABC", fetcher, new Date(now))).rejects.toThrow("valid RSS/XML");
    // Google, Bing, then the Yahoo Finance fallback; non-transient parse errors are not retried.
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("retains Bing RSS results when Google News is unavailable", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      if (String(input).includes("news.google.com")) return new Response("blocked", { status: 503 });
      return new Response(feed(item("ABC update from Bing", "https://example.com/bing", "Tue, 01 Dec 2026 10:00:00 GMT", "Bing Publisher")), { status: 200 });
    });
    const result = await fetchGoogleNewsRss("ABC", "ABC Berhad", fetcher, new Date(now));
    // Google is retried once after the 503, then Bing succeeds.
    expect(calls).toHaveLength(3);
    expect(calls[2]).toContain("bing.com/news/search");
    expect(result[0]).toMatchObject({ source: "bing_news_rss", publisher: "Bing Publisher" });
  });
});
