import type { PositionNewsContext } from "./context";
import { NEGATIVE_MATERIAL, isDirectionalNews, signalFor, type NewsDecisionSignal } from "../calc/news-assessment";

/** The part of a news check consumed by the deterministic decision engine. */
export interface NewsFindings {
  /** Unavailable means the check could not be made; it is never treated as no negative news. */
  status: "checked" | "unavailable";
  signal: NewsDecisionSignal;
  /** Fresh/recent directional headline with a high-materiality or capital, debt/liquidity, legal/regulatory topic. */
  negativeMaterialNews: boolean;
  /** Negative headline tone without a material topic. This blocks additions but is not proof of harm. */
  negativeTone: boolean;
  checkedAt: string;
  note: string;
}

export function summarizeNewsFindings(news: PositionNewsContext | undefined, checkedAt: string): NewsFindings {
  if (!news || news.newsStatus === "unavailable") {
    return {
      status: "unavailable",
      signal: "unavailable",
      negativeMaterialNews: false,
      negativeTone: false,
      checkedAt,
      note: news?.retrievalError ?? "News was not checked.",
    };
  }
  const usable = news.articles.filter(article =>
    (article.freshness === "fresh" || article.freshness === "recent") && isDirectionalNews(article));
  const negativeMaterialNews = usable.some(article =>
    article.headlineTone === "potentially_negative" &&
    (article.materiality === "high" || article.categories.some(category => NEGATIVE_MATERIAL.has(category))));
  const signal = signalFor(news.articles, news.newsStatus);
  const negativeTone = !negativeMaterialNews && signal === "negative";
  return {
    status: "checked",
    signal,
    negativeMaterialNews,
    negativeTone,
    checkedAt,
    note: news.newsStatus === "no_recent_articles"
      ? "No recent headlines were found; that is not proof that no material news exists."
      : "Headlines were checked; tone and materiality labels are triage, not verified facts.",
  };
}
