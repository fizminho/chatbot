import { describe, expect, it, vi } from "vitest";
import { fetchGoogleNewsRss, NewsRetrievalError } from "../src/news/rss";

const NOW = new Date("2026-12-01T12:00:00.000Z");

function feed(items: Array<{ title: string; link: string; publisher: string; date: string }>): Response {
  const xml = "<rss><channel>" + items.map(item =>
    "<item><title>" + item.title + "</title><link>" + item.link + "</link><source>" +
    item.publisher + "</source><pubDate>" + item.date + "</pubDate></item>"
  ).join("") + "</channel></rss>";
  return new Response(xml, { status: 200, headers: { "Content-Type": "application/rss+xml" } });
}

function mockFetch(responses: Array<Response | Error>) {
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error("Unexpected provider request");
    return next;
  });
}

describe("aggregated portfolio news discovery", () => {
  it("queries both free providers, merges results, deduplicates syndicated headlines and sorts newest first", async () => {
    const fetcher = mockFetch([
      feed([
        { title: "Acme wins major supply contract", link: "https://news.example.com/story?utm_source=google", publisher: "Example News", date: "Tue, 01 Dec 2026 09:00:00 GMT" },
        { title: "Acme quarterly profit rises", link: "https://news.example.com/earnings", publisher: "Finance Daily", date: "Tue, 01 Dec 2026 08:00:00 GMT" },
      ]),
      feed([
        { title: "Acme wins major supply contract", link: "https://news.example.com/story?utm_source=bing", publisher: "Example News", date: "Tue, 01 Dec 2026 10:00:00 GMT" },
        { title: "Acme announces dividend", link: "https://market.example.com/dividend", publisher: "Market Wire", date: "Tue, 01 Dec 2026 11:00:00 GMT" },
      ]),
    ]);

    const articles = await fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[0][0])).toContain("news.google.com");
    expect(String(fetcher.mock.calls[1][0])).toContain("bing.com/news");
    expect(articles).toHaveLength(3);
    expect(articles.map(article => article.title)).toEqual([
      "Acme announces dividend",
      "Acme wins major supply contract",
      "Acme quarterly profit rises",
    ]);
    const duplicate = articles.find(article => article.title === "Acme wins major supply contract");
    expect(duplicate?.publishedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(duplicate?.source).toBe("bing_news_rss");
  });

  it("keeps usable articles when one provider fails", async () => {
    const fetcher = mockFetch([
      new Error("Google unavailable"),
      feed([
        { title: "Acme debt refinancing completed", link: "https://market.example.com/debt", publisher: "Market Wire", date: "Tue, 01 Dec 2026 10:00:00 GMT" },
      ]),
    ]);

    const articles = await fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW);
    expect(articles).toHaveLength(1);
    expect(articles[0].source).toBe("bing_news_rss");
  });

  it("does not label coverage as empty when one provider fails and the other returns no articles", async () => {
    const fetcher = mockFetch([
      new Response("<rss><channel></channel></rss>", { status: 200 }),
      new Error("Bing unavailable"),
    ]);

    await expect(fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW))
      .rejects.toMatchObject({ name: "NewsRetrievalError", attempts: ["Google News RSS: successful feed returned no usable articles", "Bing News RSS: Bing unavailable", "Yahoo Finance RSS: Unexpected provider request"] });
  });

  it("parses Atom entries and their href links when a provider returns an Atom feed", async () => {
    const atom = new Response(
      '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Acme wins a major contract</title><link rel="alternate" href="https://news.example.com/atom-story"/><published>2026-12-01T10:00:00Z</published><source><title>Example News</title></source></entry></feed>',
      { status: 200, headers: { "Content-Type": "application/atom+xml" } },
    );
    const fetcher = mockFetch([atom, new Response("<rss><channel></channel></rss>", { status: 200 })]);

    const articles = await fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW);

    expect(articles).toHaveLength(1);
    expect(articles[0]).toMatchObject({
      title: "Acme wins a major contract",
      url: "https://news.example.com/atom-story",
      publisher: "Example News",
      publishedAt: "2026-12-01T10:00:00.000Z",
      source: "google_news_rss",
    });
  });

  it("skips Google during its cooldown and still uses Bing", async () => {
    const fetcher = mockFetch([
      feed([{ title: "Acme update", link: "https://market.example.com/update", publisher: "Market Wire", date: "Tue, 01 Dec 2026 10:00:00 GMT" }]),
    ]);
    const articles = await fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW, {
      googleCooldownUntil: NOW.getTime() + 15 * 60_000,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toContain("bing.com/news");
    expect(articles[0].source).toBe("bing_news_rss");
  });

  it("reports retrieval unavailable only when both providers fail", async () => {
    const fetcher = mockFetch([
      new Error("Google unavailable"),
      new Error("Bing unavailable"),
    ]);

    await expect(fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW))
      .rejects.toBeInstanceOf(NewsRetrievalError);
  });

  it("retries a provider once after HTTP 503 and uses the retry result", async () => {
    const fetcher = mockFetch([
      new Response("unavailable", { status: 503 }),
      feed([{ title: "Acme wins contract", link: "https://news.example.com/a", publisher: "Example News", date: "Tue, 01 Dec 2026 09:00:00 GMT" }]),
      new Response("<rss><channel></channel></rss>", { status: 200 }),
    ]);

    const articles = await fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW);

    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(articles).toHaveLength(1);
    expect(articles[0].source).toBe("google_news_rss");
  });

  it("sends browser-style request headers", async () => {
    const fetcher = mockFetch([
      feed([{ title: "Acme wins contract", link: "https://news.example.com/a", publisher: "Example News", date: "Tue, 01 Dec 2026 09:00:00 GMT" }]),
      new Response("<rss><channel></channel></rss>", { status: 200 }),
    ]);
    await fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW);
    const headers = fetcher.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBeTruthy();
  });

  it("falls back to Yahoo Finance RSS when Google and Bing both fail", async () => {
    const fetcher = mockFetch([
      new Response("x", { status: 503 }), new Response("x", { status: 503 }),
      new Response("x", { status: 503 }), new Response("x", { status: 503 }),
      feed([{ title: "Acme dividend declared", link: "https://finance.example.com/d", publisher: "Yahoo Finance", date: "Tue, 01 Dec 2026 09:00:00 GMT" }]),
    ]);

    const articles = await fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW);

    expect(articles).toHaveLength(1);
    expect(articles[0].source).toBe("yahoo_finance_rss");
    expect(String(fetcher.mock.calls[4][0])).toContain("feeds.finance.yahoo.com");
  });
});
