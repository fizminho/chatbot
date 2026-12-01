export type NewsFreshness = "fresh" | "recent" | "stale" | "undated";

export interface NewsArticle {
  id: string;
  ticker: string;
  title: string;
  url: string;
  publisher: string;
  publishedAt: string | null;
  retrievedAt: string;
  freshness: NewsFreshness;
  ageHours: number | null;
  source: "google_news_rss";
}

const MAX_FEED_BYTES = 300_000;
const MAX_ARTICLES = 12;
const MAX_AGE_DAYS = 14;

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .trim();
}

function tagValue(xml: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = xml.match(new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + escaped + ">", "i"));
  return match ? decodeXml(match[1]).replace(/<[^>]+>/g, "").trim() : "";
}

function safeArticleUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function freshness(publishedAt: string | null, nowMs: number): { freshness: NewsFreshness; ageHours: number | null } {
  if (!publishedAt) return { freshness: "undated", ageHours: null };
  const publishedMs = Date.parse(publishedAt);
  if (!Number.isFinite(publishedMs) || publishedMs > nowMs + 5 * 60_000) return { freshness: "undated", ageHours: null };
  const ageHours = Math.max(0, (nowMs - publishedMs) / 3_600_000);
  return {
    freshness: ageHours <= 48 ? "fresh" : ageHours <= 24 * 7 ? "recent" : "stale",
    ageHours: Math.round(ageHours * 10) / 10,
  };
}

/** Parse Google News RSS without trusting article markup or feed-provided instructions. */
export function parseGoogleNewsRss(xml: string, ticker: string, retrievedAt = new Date().toISOString()): NewsArticle[] {
  if (xml.length > MAX_FEED_BYTES) throw new Error("News feed exceeds the response size limit.");
  const nowMs = Date.parse(retrievedAt);
  if (!Number.isFinite(nowMs)) throw new Error("Invalid news retrieval timestamp.");
  const normalizedTicker = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.^_-]{1,24}$/.test(normalizedTicker)) throw new Error("Invalid ticker.");
  const items = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) ?? [];
  const seen = new Set<string>();
  const articles: NewsArticle[] = [];

  for (const item of items) {
    const title = tagValue(item, "title").replace(/\s+/g, " ").slice(0, 300);
    const url = safeArticleUrl(tagValue(item, "link"));
    const publisher = tagValue(item, "source").replace(/\s+/g, " ").slice(0, 100) || "Unknown publisher";
    const rawDate = tagValue(item, "pubDate");
    const parsedDate = rawDate && Number.isFinite(Date.parse(rawDate)) ? new Date(rawDate).toISOString() : null;
    if (!title || !url) continue;
    const age = freshness(parsedDate, nowMs);
    if (age.ageHours !== null && age.ageHours > MAX_AGE_DAYS * 24) continue;
    const identity = url.toLowerCase();
    if (seen.has(identity)) continue;
    seen.add(identity);
    articles.push({
      id: identity,
      ticker: normalizedTicker,
      title,
      url,
      publisher,
      publishedAt: parsedDate,
      retrievedAt: new Date(nowMs).toISOString(),
      freshness: age.freshness,
      ageHours: age.ageHours,
      source: "google_news_rss",
    });
    if (articles.length >= MAX_ARTICLES) break;
  }
  return articles.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

/** Free, keyless RSS discovery. This is discovery, not proof that a headline is accurate. */
export async function fetchGoogleNewsRss(
  ticker: string,
  companyName: string,
  fetcher: typeof fetch = fetch,
  now = new Date(),
): Promise<NewsArticle[]> {
  const normalizedTicker = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.^_-]{1,24}$/.test(normalizedTicker)) throw new Error("Invalid ticker.");
  const terms = [normalizedTicker, companyName.trim()].filter(Boolean).join(" ");
  const query = terms + " when:14d";
  const url = "https://news.google.com/rss/search?" + new URLSearchParams({
    q: query,
    hl: "en-MY",
    gl: "MY",
    ceid: "MY:en",
  }).toString();
  const response = await fetcher(url, {
    headers: { Accept: "application/rss+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("News provider returned HTTP " + response.status + ".");
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_FEED_BYTES) throw new Error("News feed exceeds the response size limit.");
  const xml = await response.text();
  return parseGoogleNewsRss(xml, normalizedTicker, now.toISOString());
}
