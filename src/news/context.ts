import type { ComputedReport } from "../calc/report";
import type { KVNamespace } from "../types";
import { fetchGoogleNewsRss, NewsRetrievalError, type NewsArticle } from "./rss";

export type NewsEventCategory =
  | "earnings" | "contract_or_order" | "guidance" | "capital_raise"
  | "debt_or_liquidity" | "regulatory_or_legal" | "management"
  | "dividend_or_buyback" | "sector_or_macro" | "other";

export interface ClassifiedNewsArticle extends NewsArticle {
  categories: NewsEventCategory[];
  headlineTone: "potentially_positive" | "potentially_negative" | "mixed_or_unclear";
  eventNature: "company_specific" | "sector_or_macro" | "general_commentary" | "unclear";
  materiality: "high" | "medium" | "low" | "unverified";
  thesisRelevance: "direct_fundamental" | "indirect_context" | "commentary_only" | "unassessed";
  primarySourceVerified: false;
}

export interface PositionNewsContext {
  ticker: string;
  name: string;
  newsStatus: "available" | "no_recent_articles" | "unavailable";
  articles: ClassifiedNewsArticle[];
  retrievalError?: string | null;
}

export interface PortfolioNewsContext {
  provider: "Google News RSS + Bing News RSS";
  retrievedAt: string;
  coverage: { requested: number; successful: number; unavailableTickers: string[]; partialTickers: string[] };
  positions: PositionNewsContext[];
  limitations: string[];
}

const CACHE_VERSION = "v4";
const SUCCESS_TTL_SECONDS = 15 * 60;
const EMPTY_TTL_SECONDS = 5 * 60;
const GOOGLE_COOLDOWN_KEY = "portfolio-news:provider:google:cooldown:v1";
const GOOGLE_COOLDOWN_TTL_SECONDS = 15 * 60;
const MAX_TICKERS = 8;

function classifyHeadline(article: NewsArticle): ClassifiedNewsArticle {
  const title = article.title.toLowerCase();
  const categories: NewsEventCategory[] = [];
  const add = (category: NewsEventCategory, pattern: RegExp) => {
    if (pattern.test(title)) categories.push(category);
  };
  add("earnings", /earnings|quarterly results|financial results|profit|loss|revenue|net income/);
  add("contract_or_order", /contract|order book|purchase order|deal worth|project award|wins? (?:a )?(?:tender|bid|project)/);
  add("guidance", /guidance|outlook|forecast|expects? (?:revenue|profit|growth)|raises? (?:its )?forecast|cuts? (?:its )?forecast/);
  add("capital_raise", /private placement|rights issue|share placement|fund.?raising|warrants?|dilution|convertible notes?/);
  add("debt_or_liquidity", /debt|loan|borrowing|liquidity|default|restructur|impairment/);
  add("regulatory_or_legal", /lawsuit|court|regulator|regulatory|investigation|fine|penalty|suspension|delist/);
  add("management", /resign|appointed|appoints|ceo|cfo|chairman|director/);
  add("dividend_or_buyback", /dividend|share buyback|buyback|special distribution/);
  add("sector_or_macro", /interest rate|inflation|tariff|crude oil|ringgit|semiconductor|property market|sector/);
  if (!categories.length) categories.push("other");

  const positive = /wins?|awarded|record profit|profit rises?|revenue rises?|raises? guidance|dividend|buyback|upgrade|expands?|approval|secured/;
  const negative = /loss|falls?|declines?|cuts? guidance|downgrade|lawsuit|investigation|fine|penalty|default|dilution|placement|suspension|delist|resigns?|impairment|miss(?:es|ed) estimates?|profit drops?|revenue drops?/;
  const hasPositive = positive.test(title);
  const hasNegative = negative.test(title);
  const headlineTone = hasPositive && hasNegative ? "mixed_or_unclear"
    : hasPositive ? "potentially_positive"
    : hasNegative ? "potentially_negative" : "mixed_or_unclear";
  const companyCategories = categories.filter(category => category !== "sector_or_macro" && category !== "other");
  const eventNature = companyCategories.length ? "company_specific" as const
    : categories.includes("sector_or_macro") ? "sector_or_macro" as const
    : title.trim().length > 0 ? "general_commentary" as const : "unclear" as const;
  const highMateriality = categories.some(category => category === "capital_raise" || category === "debt_or_liquidity" || category === "regulatory_or_legal");
  const mediumMateriality = categories.some(category => category === "earnings" || category === "guidance" || category === "contract_or_order" || category === "management");
  const materiality = highMateriality ? "high" as const : mediumMateriality ? "medium" as const
    : categories.includes("dividend_or_buyback") ? "low" as const : "unverified" as const;
  const thesisRelevance = eventNature === "company_specific" ? "direct_fundamental" as const
    : eventNature === "sector_or_macro" ? "indirect_context" as const
    : eventNature === "general_commentary" ? "commentary_only" as const : "unassessed" as const;
  return { ...article, categories, headlineTone, eventNature, materiality, thesisRelevance, primarySourceVerified: false };
}

function cacheKey(ticker: string, name: string): string {
  return "portfolio-news:" + CACHE_VERSION + ":" +
    encodeURIComponent(ticker.toUpperCase()) + ":" +
    encodeURIComponent(name.trim().toLowerCase()).slice(0, 100);
}

export async function loadPortfolioNews(
  report: ComputedReport,
  cache?: KVNamespace,
  fetcher: typeof fetch = fetch,
  now = new Date(),
): Promise<PortfolioNewsContext> {
  const positions = report.positions
    .filter(position => position.assetType !== "mmf" && position.portfolio.quantity > 0)
    .slice(0, MAX_TICKERS);
  const output: PositionNewsContext[] = [];
  const unavailableTickers: string[] = [];
  const partialTickers: string[] = [];
  let successful = 0;
  let googleCooldownUntil = 0;

  if (cache) {
    try {
      const savedCooldown = await cache.get(GOOGLE_COOLDOWN_KEY);
      if (savedCooldown) {
        const parsed = JSON.parse(savedCooldown) as { until?: number };
        if (typeof parsed.until === "number" && parsed.until > now.getTime()) googleCooldownUntil = parsed.until;
      }
    } catch {
      // A malformed or unavailable provider-health key must not block news retrieval.
    }
  }

  // Sequential bounded retrieval avoids a burst of external requests from one chat message.
  for (const position of positions) {
    const ticker = position.portfolio.ticker;
    const name = position.name || ticker;
    const key = cacheKey(ticker, name);
    let articles: NewsArticle[] | null = null;
    let unavailable = false;
    let retrievalError: string | null = null;

    if (cache) {
      try {
        const cached = await cache.get(key);
        if (cached) {
          const parsed = JSON.parse(cached) as { articles?: NewsArticle[] };
          if (Array.isArray(parsed.articles)) articles = parsed.articles;
        }
      } catch {
        // Cache faults must not block the portfolio report or news discovery.
      }
    }

    if (articles === null && !unavailable) {
      const googleWasCoolingDown = googleCooldownUntil > now.getTime();
      let googleFailed = false;
      try {
        articles = await fetchGoogleNewsRss(ticker, name, fetcher, now, {
          googleCooldownUntil,
          onGoogleFailure: async reason => {
            googleFailed = true;
            const cooldownMs = /HTTP 429|HTTP 503|timeout|abort|network|fetch failed/i.test(reason)
              ? GOOGLE_COOLDOWN_TTL_SECONDS * 1000
              : 5 * 60 * 1000;
            googleCooldownUntil = Math.max(googleCooldownUntil, now.getTime() + cooldownMs);
            if (cache) {
              try {
                await cache.put(GOOGLE_COOLDOWN_KEY, JSON.stringify({
                  until: googleCooldownUntil,
                  reason: reason.slice(0, 160),
                }), { expirationTtl: Math.ceil(cooldownMs / 1000) });
              } catch { /* Provider cooldown persistence is best-effort. */ }
            }
          },
        });
        if (googleWasCoolingDown || googleFailed) partialTickers.push(ticker);
        if (cache) {
          try {
            await cache.put(key, JSON.stringify({ articles }), {
              expirationTtl: articles.length ? SUCCESS_TTL_SECONDS : EMPTY_TTL_SECONDS,
            });
          } catch { /* Cache write failure is non-fatal. */ }
        }
        } catch (error) {
        unavailable = true;
        retrievalError = error instanceof NewsRetrievalError
          ? error.message
          : error instanceof Error ? error.message.slice(0, 240) : "Unknown provider error";
      }
    }

    if (!unavailable) successful++;
    else if (!unavailableTickers.includes(ticker)) unavailableTickers.push(ticker);
    if (!unavailable && googleCooldownUntil > now.getTime() && !partialTickers.includes(ticker) && articles !== null) {
      // A result returned while Google is paused is Bing-only and therefore partial coverage.
      partialTickers.push(ticker);
    }
    const safeArticles = (articles ?? []).slice(0, 8).map(classifyHeadline);
    output.push({
      ticker,
      name,
      newsStatus: unavailable ? "unavailable" : safeArticles.length ? "available" : "no_recent_articles",
      articles: safeArticles,
      retrievalError,
    });
  }

  return {
    provider: "Google News RSS + Bing News RSS",
    retrievedAt: now.toISOString(),
    coverage: { requested: positions.length, successful, unavailableTickers, partialTickers },
    positions: output,
    limitations: [
      "Headlines are discovery signals, not verified facts or investment advice.",
      "Headline tone, event type and materiality are keyword-based triage labels, not verified facts; open the source before acting.",
      "Company-specific items are separated from sector context and general commentary. High materiality is a verification priority, not proof of impact.",
      "No recent headline is not evidence that a company has no material news.",
      "Google News RSS and Bing News RSS are queried independently and merged; syndicated duplicates are collapsed by headline and publisher.",
      "Both feeds may omit articles and may identify a ticker ambiguously. Confirm the issuer and event at the publisher or a company/exchange/regulator source.",
      "Google News HTTP 429/503, timeouts and network failures trigger a shared 15-minute KV cooldown to avoid repeatedly hitting an unhealthy provider across tickers and chat requests. Other Google failures trigger a shorter 5-minute cooldown.",
      "While Google News is cooling down, results rely on Bing News RSS and are marked as partial coverage; an empty Bing result is unavailable, not proof that no recent news exists.",
      "Provider failures are not cached as news results; successful empty feeds are cached briefly.",
      "News does not change computed indicators, stop-loss, take-profit or position quantities.",
    ],
  };
}
