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
  source: "google_news_rss" | "bing_news_rss" | "yahoo_finance_rss";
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

function linkHref(xml: string): string {
  const match = xml.match(/<link\b[^>]*\bhref\s*=\s*(['"])(.*?)\1/i);
  return match ? decodeXml(match[2]) : "";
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

/** Parse an RSS feed without trusting article markup or feed-provided instructions. */
function parseNewsRss(xml: string, ticker: string, retrievedAt: string, source: NewsArticle["source"]): NewsArticle[] {
  if (xml.length > MAX_FEED_BYTES) throw new Error("News feed exceeds the response size limit.");
  const nowMs = Date.parse(retrievedAt);
  if (!Number.isFinite(nowMs)) throw new Error("Invalid news retrieval timestamp.");
  const normalizedTicker = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.^_-]{1,24}$/.test(normalizedTicker)) throw new Error("Invalid ticker.");
  const items = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) ??
    xml.match(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi) ?? [];
  const seen = new Set<string>();
  const articles: NewsArticle[] = [];

  for (const item of items) {
    const title = tagValue(item, "title").replace(/\s+/g, " ").slice(0, 300);
    const url = safeArticleUrl(tagValue(item, "link") || linkHref(item));
    const publisher = tagValue(item, "source").replace(/\s+/g, " ").slice(0, 100) || "Unknown publisher";
    const rawDate = tagValue(item, "pubDate") || tagValue(item, "published") || tagValue(item, "updated");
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
      source,
    });
    if (articles.length >= MAX_ARTICLES) break;
  }
  return articles.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

/** Public RSS discovery parser. The feed is untrusted and is never treated as a primary source. */
export function parseGoogleNewsRss(xml: string, ticker: string, retrievedAt = new Date().toISOString()): NewsArticle[] {
  return parseNewsRss(xml, ticker, retrievedAt, "google_news_rss");
}

export interface NewsProviderControls {
  /** Unix epoch milliseconds until Google News RSS should be skipped. */
  googleCooldownUntil?: number;
  /** Called after a Google provider failure so the caller can persist a shared cooldown. */
  onGoogleFailure?: (reason: string) => void | Promise<void>;
  /** Optional bounded provider count for high-volume discovery workflows. */
  providerLimit?: 1 | 2;
  /** Disable the third Yahoo fallback when the caller has a strict subrequest budget. */
  yahooFallback?: boolean;
  /** Limit HTTP attempts per selected provider. */
  maxAttempts?: 1 | 2;
}

export class NewsRetrievalError extends Error {
  readonly attempts: string[];
  constructor(attempts: string[]) {
    super(attempts.join("; ").slice(0, 500) || "No news provider returned usable coverage.");
    this.name = "NewsRetrievalError";
    this.attempts = attempts.slice(0, 6);
  }
}

async function requestFeed(url: string, ticker: string, source: NewsArticle["source"], fetcher: typeof fetch, now: Date, maxAttempts: 1 | 2 = 2): Promise<NewsArticle[]> {
  let lastError: Error = new Error("no attempt made");
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetcher(url, {
        headers: { Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5", "Accept-Language": "en-US,en;q=0.9", "User-Agent": "Mozilla/5.0 (compatible; PortfolioAdvisor/1.0; +https://developers.cloudflare.com/workers/)" },
        signal: AbortSignal.timeout(7_000), cf: { cacheTtl: 300, cacheEverything: true },
      } as RequestInit);
      if (!response.ok) {
        const error = new Error("HTTP " + response.status);
        if ([429, 500, 502, 503, 504].includes(response.status) && attempt < maxAttempts) { lastError = error; await new Promise(resolve => setTimeout(resolve, 400)); continue; }
        throw error;
      }
      const declaredLength = Number(response.headers.get("content-length") ?? "0");
      if (declaredLength > MAX_FEED_BYTES) throw new Error("response exceeded size limit");
      const xml = await response.text();
      if (!/<(?:rss|feed)\b/i.test(xml.trim())) throw new Error("provider response was not valid RSS/XML");
      return parseNewsRss(xml, ticker, now.toISOString(), source);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("network error");
      if (!/HTTP (?:429|5\d\d)|timed? ?out|network|fetch failed|abort/i.test(lastError.message) || attempt >= maxAttempts) throw lastError;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }
  throw lastError;
}

/**
 * Free, keyless discovery from both Google News and Bing News RSS.
 * Results are merged, deduplicated and sorted newest-first; one provider failing
 * does not discard usable coverage from the other provider.
 */
export async function fetchGoogleNewsRss(
  ticker: string,
  companyName: string,
  fetcher: typeof fetch = fetch,
  now = new Date(),
  controls: NewsProviderControls = {},
): Promise<NewsArticle[]> {
  const normalizedTicker = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.^_-]{1,24}$/.test(normalizedTicker)) throw new Error("Invalid ticker.");
  const company = companyName.trim();
  const escapedCompany = company.replace(/"/g, " ").replace(/\s+/g, " ").trim();
  const terms = company
    ? `("${escapedCompany}" OR ${normalizedTicker})`
    : normalizedTicker;
  const query = terms + " when:14d";
  const googleUrl = "https://news.google.com/rss/search?" + new URLSearchParams({
    q: query, hl: "en-MY", gl: "MY", ceid: "MY:en",
  }).toString();
  const bingUrl = "https://www.bing.com/news/search?" + new URLSearchParams({
    q: terms, format: "rss", setlang: "en-MY",
  }).toString();

  const googleCoolingDown = (controls.googleCooldownUntil ?? 0) > now.getTime();
  const providers = [
    ...(!googleCoolingDown ? [{ name: "Google News RSS", url: googleUrl, source: "google_news_rss" as const }] : []),
    { name: "Bing News RSS", url: bingUrl, source: "bing_news_rss" as const },
  ];
  const failures: string[] = googleCoolingDown
    ? ["Google News RSS: skipped during provider cooldown"]
    : [];
  let successfulProviders = 0;
  const combined: NewsArticle[] = [];

  // Keep requests sequential and bounded for Cloudflare's free Worker subrequest budget.
  for (const provider of providers.slice(0, controls.providerLimit ?? providers.length)) {
    try {
      const providerArticles = await requestFeed(provider.url, normalizedTicker, provider.source, fetcher, now, controls.maxAttempts ?? 2);
      combined.push(...providerArticles);
      successfulProviders++;
      if (providerArticles.length === 0) failures.push(provider.name + ": successful feed returned no usable articles");
    } catch (error) {
      const detail = error instanceof Error ? error.message : "network error";
      failures.push(provider.name + ": " + detail.slice(0, 160));
      if (provider.source === "google_news_rss") {
        try { await controls.onGoogleFailure?.(detail.slice(0, 160)); } catch { /* Cooldown persistence is best-effort. */ }
      }
      console.warn("[news] provider retrieval failed", {
        ticker: normalizedTicker, provider: provider.name, reason: detail.slice(0, 160),
      });
    }
  }

  if (combined.length === 0 && controls.yahooFallback !== false) {
    const yahooUrl = "https://feeds.finance.yahoo.com/rss/2.0/headline?" + new URLSearchParams({ s: normalizedTicker, region: "US", lang: "en-US" }).toString();
    try {
      const yahooArticles = await requestFeed(yahooUrl, normalizedTicker, "yahoo_finance_rss", fetcher, now, controls.maxAttempts ?? 2);
      combined.push(...yahooArticles); successfulProviders++;
      if (yahooArticles.length === 0) failures.push("Yahoo Finance RSS: successful feed returned no usable articles");
    } catch (error) {
      const detail = error instanceof Error ? error.message : "network error";
      failures.push("Yahoo Finance RSS: " + detail.slice(0, 160));
    }
  }

  // A successful-but-empty feed cannot stand in for a second provider that failed.
  // Mark coverage unavailable rather than telling users that no recent news exists.
  if (successfulProviders === 0 || (failures.some(failure => !failure.includes("successful feed returned no usable articles")) && combined.length === 0)) {
    throw new NewsRetrievalError(failures);
  }

  // RSS providers often syndicate the same story with different tracking URLs.
  // Deduplicate by normalized headline + publisher, retaining the freshest copy.
  const unique = new Map<string, NewsArticle>();
  for (const article of combined) {
    const identity = article.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
      + "|" + article.publisher.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const previous = unique.get(identity);
    if (!previous || (article.publishedAt ?? "") > (previous.publishedAt ?? "")) unique.set(identity, article);
  }
  return [...unique.values()]
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
    .slice(0, MAX_ARTICLES);
}
