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

  it("returns an empty list only when at least one provider successfully returns an empty feed", async () => {
    const fetcher = mockFetch([
      new Response("<rss><channel></channel></rss>", { status: 200 }),
      new Error("Bing unavailable"),
    ]);

    await expect(fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW)).resolves.toEqual([]);
  });

  it("reports retrieval unavailable only when both providers fail", async () => {
    const fetcher = mockFetch([
      new Error("Google unavailable"),
      new Error("Bing unavailable"),
    ]);

    await expect(fetchGoogleNewsRss("ACME", "Acme Berhad", fetcher, NOW))
      .rejects.toBeInstanceOf(NewsRetrievalError);
  });
});
