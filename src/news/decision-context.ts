import { loadPortfolioNews, type PortfolioNewsContext } from "./context";
import { classifyPortfolioNewsWithIlmu } from "./llm-classifier";
import type { ComputedReport } from "../calc/report";
import type { Env } from "../types";

/** Loads cached keyword news and applies the optional validated ILMU classifier. */
export async function loadDecisionNews(report: ComputedReport, env: Env): Promise<PortfolioNewsContext> {
 const keywordNews = await loadPortfolioNews(report, env.CACHE);
 return classifyPortfolioNewsWithIlmu(keywordNews, report, env, env.DB!, fetch);
}
