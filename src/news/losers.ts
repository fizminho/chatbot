import { fetchGoogleNewsRss, NewsRetrievalError, type NewsArticle } from "./rss";
import type { KVNamespace } from "../types";
import type { DropCause } from "../calc/losers/drop-cause";

export interface LoserNewsCandidate {
  ticker: string;
  name: string;
  market: "US" | "MY";
  dropCause: DropCause;
  residualZ: number | null;
  /** Deterministic technical research score; higher-priority candidates use the limited news budget first. */
  researchScore?: number;
}

export interface LoserNewsAssessment {
  ticker: string;
  market: "US" | "MY";
  status: "available" | "no_recent_articles" | "unavailable" | "not_checked";
  articles: NewsArticle[];
  materialNegative: boolean | null;
  earningsRelated: boolean;
  unexplainedGap: boolean;
  requiredWaitSessions: 0 | 3 | 5;
  retrievalError: string | null;
}

export interface LoserNewsBatch {
  assessments: LoserNewsAssessment[];
  requested: number;
  checked: number;
  skippedMarketWide: number;
  deferredByBudget: number;
  providerCallsPerTickerMax: 1;
}

const NEWS_CAUSES = new Set<DropCause>(["gap_event", "capitulation", "drift_selloff"]);
const MAX_PER_MARKET = 10;
const SUCCESS_TTL = 15 * 60;
const EMPTY_TTL = 5 * 60;
const ERROR_TTL = 2 * 60;
const CACHE_PREFIX = "loser-news:v2:";

function materialNegative(articles: NewsArticle[]): boolean {
  // These are hard-risk event categories even when a headline is written neutrally.
  return articles.some(article =>
    /private placement|rights issue|share placement|fund.?raising|dilution|convertible notes?|debt|loan|borrowing|liquidity|default|restructur|impairment|lawsuit|court|regulator|regulatory|investigation|fine|penalty|suspension|delist/i.test(article.title)
  );
}

function earningsRelated(articles: NewsArticle[]): boolean {
  return articles.some(article => /earnings|quarterly results|financial results|results announcement|profit warning|earnings release/.test(article.title.toLowerCase()));
}

function emptyAssessment(candidate: LoserNewsCandidate, status: LoserNewsAssessment["status"], error: string | null): LoserNewsAssessment {
  const unexplainedGap = candidate.dropCause === "gap_event" &&
    (candidate.residualZ === null || candidate.residualZ <= -2) &&
    (status === "no_recent_articles" || status === "unavailable");
  return {
    ticker: candidate.ticker, market: candidate.market, status, articles: [],
    materialNegative: status === "unavailable" ? null : false,
    earningsRelated: false, unexplainedGap,
    requiredWaitSessions: candidate.dropCause === "gap_event" ? unexplainedGap ? 5 : 3 : 0,
    retrievalError: error,
  };
}

/**
 * Rank news-eligible names by the same deterministic research score used by the basket planner.
 * Missing scores sort last; ticker and market provide stable tie-breakers.
 */
export function rankLoserNewsCandidates(candidates: LoserNewsCandidate[]): LoserNewsCandidate[] {
  const score = (candidate: LoserNewsCandidate): number =>
    typeof candidate.researchScore === "number" && Number.isFinite(candidate.researchScore)
      ? candidate.researchScore
      : Number.NEGATIVE_INFINITY;
  return [...candidates].sort((a, b) =>
    score(b) - score(a) || a.ticker.localeCompare(b.ticker) || a.market.localeCompare(b.market)
  );
}

/**
 * News is a bounded evidence overlay only. It checks the highest-ranked eligible names,
 * up to ten per market, and never creates or upgrades a candidate verdict.
 */
export async function loadLoserNews(
  candidates: LoserNewsCandidate[],
  cache?: KVNamespace,
  fetcher: typeof fetch = fetch,
  now = new Date(),
): Promise<LoserNewsBatch> {
  const selected: LoserNewsCandidate[] = [];
  const counts: Record<"US" | "MY", number> = { US: 0, MY: 0 };
  let skippedMarketWide = 0;
  for (const candidate of rankLoserNewsCandidates(candidates)) {
    if (!NEWS_CAUSES.has(candidate.dropCause)) {
      if (candidate.dropCause === "market_wide") skippedMarketWide++;
      continue;
    }
    if (counts[candidate.market] >= MAX_PER_MARKET) continue;
    const ticker = candidate.ticker.trim().toUpperCase();
    if (!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)) continue;
    if (selected.some(item => item.market === candidate.market && item.ticker.toUpperCase() === ticker)) continue;
    selected.push({ ...candidate, ticker });
    counts[candidate.market]++;
  }

  const assessments: LoserNewsAssessment[] = [];
  const cooldownKey = "loser-news:google-cooldown:v2";
  let googleCooldownUntil = 0;
  if (cache) {
    try { const cachedCooldown = await cache.get(cooldownKey); const parsed = cachedCooldown ? JSON.parse(cachedCooldown) as { until?: number } : null; if (parsed && Number.isFinite(parsed.until)) googleCooldownUntil = parsed.until!; } catch { /* best-effort provider cooldown */ }
  }
  for (const candidate of selected) {
    const key = CACHE_PREFIX + candidate.market + ":" + encodeURIComponent(candidate.ticker);
    if (cache) {
      try {
        const cached = await cache.get(key);
        if (cached) {
          const parsed = JSON.parse(cached) as LoserNewsAssessment & { savedAt?: string };
          if (parsed.ticker === candidate.ticker && parsed.market === candidate.market &&
              ["available", "no_recent_articles", "unavailable"].includes(parsed.status) &&
              Array.isArray(parsed.articles)) {
            assessments.push(parsed);
            continue;
          }
        }
      } catch { /* Cache is best-effort; retrieve fresh evidence. */ }
    }
    try {
      const articles = await fetchGoogleNewsRss(candidate.ticker, candidate.name, fetcher, now, {
        providerLimit: 1,
        yahooFallback: false,
        maxAttempts: 1,
        googleCooldownUntil,
        onGoogleFailure: async () => {
          googleCooldownUntil = now.getTime() + 15 * 60 * 1000;
          if (cache) await cache.put(cooldownKey, JSON.stringify({ until: googleCooldownUntil }), { expirationTtl: 15 * 60 });
        },
      });
      const recentArticles = articles.filter(article => article.freshness === "fresh" || article.freshness === "recent");
      const status = recentArticles.length ? "available" : "no_recent_articles";
      const negative = materialNegative(recentArticles);
      const earnings = earningsRelated(recentArticles);
      const unexplainedGap = candidate.dropCause === "gap_event" &&
        (candidate.residualZ === null || candidate.residualZ <= -2) && recentArticles.length === 0;
      const assessment: LoserNewsAssessment = {
        ticker: candidate.ticker, market: candidate.market, status, articles: articles.slice(0, 8),
        materialNegative: negative, earningsRelated: earnings, unexplainedGap,
        requiredWaitSessions: candidate.dropCause === "gap_event" ? (earnings || unexplainedGap ? 5 : 3) : 0,
        retrievalError: null,
      };
      assessments.push(assessment);
      if (cache) await cache.put(key, JSON.stringify(assessment), { expirationTtl: articles.length ? SUCCESS_TTL : EMPTY_TTL });
    } catch (error) {
      const detail = error instanceof NewsRetrievalError ? error.message : error instanceof Error ? error.message : "News retrieval failed.";
      const assessment = emptyAssessment(candidate, "unavailable", detail.slice(0, 240));
      assessments.push(assessment);
      if (cache) await cache.put(key, JSON.stringify(assessment), { expirationTtl: ERROR_TTL });
    }
  }

  return {
    assessments, requested: selected.length, checked: assessments.length,
    skippedMarketWide, deferredByBudget: 0, providerCallsPerTickerMax: 1,
  };
}
