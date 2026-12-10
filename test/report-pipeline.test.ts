import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeCommand } from "../src/portfolio";
import type { ComputedReport } from "../src/calc/report";
import type { D1Database, D1PreparedStatement } from "../src/types";

vi.mock("../src/data/yahoo", () => ({
  getYahooDailyData: vi.fn(),
  getCachedYahooDailyData: vi.fn(async () => null),
  yahooCandleDate: (timestamp: number) => new Date(timestamp * 1000).toISOString().slice(0, 10),
}));
vi.mock("../src/data/benchmarks", () => ({
  getBenchmarkDailyData: vi.fn(async () => null),
  remainingYahooRefreshSlots: vi.fn((used: number) => Math.max(0, 12 - used)),
}));
vi.mock("../src/data/fx", () => ({
  getUsdMyrRate: vi.fn(async () => ({ symbol: "MYR=X", rate: 4.2, asOf: "2026-12-04", source: "cache", fetchedAt: "2026-12-05T00:00:00.000Z" })),
}));

const NOW_DAY = Date.UTC(2026, 11, 4);

/** 140 daily bars of a steady uptrend with a pullback, ending at 2026-12-04. */
function candles(count = 140, lastClose = 150) {
  return Array.from({ length: count }, (_, index) => {
    const fromEnd = count - 1 - index;
    const close = lastClose - fromEnd * 0.4 + (index % 7 === 0 ? 0.6 : 0);
    return { timestamp: (NOW_DAY - fromEnd * 86400000) / 1000, open: close - 0.3, high: close + 1.2, low: close - 1.2, close, volume: 1_000_000 };
  });
}

const yahoo = (symbol: string, bars = candles()) => ({
  symbol, currency: "USD", exchangeTimezone: "America/New_York", exchangeName: "NMS", fullExchangeName: "NasdaqGS",
  regularMarketPrice: bars[bars.length - 1].close, regularMarketTime: null, candles: bars,
  source: "cache" as const, fetchedAt: "2026-12-05T00:00:00.000Z", splits: [],
});

function fakeDb(overrides: { trailingRow?: Record<string, unknown> | null; anchorRows?: Array<Record<string, unknown>> } = {}) {
  const runs: Array<{ sql: string; args: unknown[] }> = [];
  const holding = { ticker: "TST", name: "Test Corp", yahoo_symbol: "TST", asset_type: "equity", currency: "USD", qty: 10, avg_cost: 120, manual_price: null, vol_class: "normal", updated_at: "2026-10-01T00:00:00.000Z" };
  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const rows = (): unknown[] => {
        if (sql.includes("FROM holdings")) return [holding];
        if (sql.includes("FROM transactions")) return [{ id: 1, ticker: "TST", side: "buy", qty: 10, price: 120, fee: 0, ts: "2026-10-01T00:00:00.000Z", currency: "USD", usd_myr_rate: null }];
        if (sql.includes("FROM cash_movements")) return [{ currency: "USD", amount: 1000 }];
        if (sql.includes("take_profit1 IS NOT NULL")) return overrides.anchorRows ?? [];
        return [];
      };
      const statement = {
        bind(...values: unknown[]) { args = values; return statement; },
        async first() {
          if (sql.includes("levels_structural_since")) return { value: "2026-11-01T00:00:00.000Z" };
          if (sql.includes("FROM position_trailing_state")) return overrides.trailingRow ?? null;
          if (sql.includes("FROM settings")) return null;
          if (sql.includes("FROM holdings")) return holding;
          return null;
        },
        async all() { return { results: rows() }; },
        async run() { runs.push({ sql, args }); return { success: true, meta: { changes: 1 } }; },
      } as unknown as D1PreparedStatement;
      return statement;
    },
    batch: vi.fn(async () => []),
  } as unknown as D1Database;
  return { db, runs };
}

async function report(db: D1Database, options?: Parameters<typeof executeCommand>[4]): Promise<{ report: ComputedReport; text: string }> {
  let captured: ComputedReport | null = null;
  const text = await executeCommand(db, { kind: "report" }, undefined, async (computed, fallback) => { captured = computed; return fallback; }, options);
  if (!captured) throw new Error("report was not produced");
  return { report: captured, text };
}

describe("report pipeline: one engine end to end", () => {
  beforeEach(async () => {
    const mod = await import("../src/data/yahoo");
    vi.mocked(mod.getYahooDailyData).mockReset();
    vi.mocked(mod.getYahooDailyData).mockImplementation(async (symbol: string) => yahoo(symbol));
  });

  it("counts a live USD/MYR Yahoo refresh against the shared 12-symbol budget", async () => {
    const fx = await import("../src/data/fx");
    const benchmarks = await import("../src/data/benchmarks");
    vi.mocked(fx.getUsdMyrRate).mockResolvedValue({
      symbol: "MYR=X", rate: 4.2, asOf: "2026-12-04", source: "yahoo",
      fetchedAt: "2026-12-05T00:00:00.000Z",
    });
    // Keep the benchmark on cache so this assertion isolates the live FX refresh.
    vi.mocked(benchmarks.getBenchmarkDailyData).mockResolvedValue({
      symbol: "SPY", asOf: "2026-12-04", exchangeTimezone: "America/New_York",
      candles: [], source: "cache", fetchedAt: "2026-12-05T00:00:00.000Z",
    });
    vi.mocked(benchmarks.remainingYahooRefreshSlots).mockClear();

    const { db } = fakeDb();
    await report(db);

    expect(benchmarks.remainingYahooRefreshSlots).toHaveBeenCalledWith(1);
    expect(benchmarks.remainingYahooRefreshSlots(1)).toBe(11);
  });

  it("uses the structural levels, the persisted trailing stop and the decision engine for a mature position", async () => {
    const { db, runs } = fakeDb();
    const { report: result, text } = await report(db);
    const position = result.positions[0];
    expect(position.indicatorsV2?.barsAvailable).toBe(140);
    expect(position.regime).not.toBeNull();
    expect(text).toContain("### Indicators v2 and market regime");
    expect(text).toContain("### V2 feature families");
    expect(position.bracket.levelSource).toBe("structural");
    expect(position.bracket.stopLoss).not.toBeNull();
    expect(position.bracket.takeProfit1).not.toBeNull();
    expect(position.bracket.takeProfit2!).toBeGreaterThan(position.bracket.takeProfit1!);
    // The effective stop is never below the structural stop and equals the trailing effective stop when that is higher.
    expect(position.bracket.stopLoss!).toBeGreaterThanOrEqual(position.bracketV2!.stopLoss!);
    expect(position.bracket.stopLoss!).toBe(Math.max(position.bracketV2!.stopLoss!, position.trailingV2!.effectiveStop ?? 0));
    expect(position.decisionV2).not.toBeNull();
    expect(position.decisionV2!.invalidation.level).toBe(position.bracket.stopLoss);
    expect(position.management.title.startsWith("Decision: ")).toBe(true);
    // News was never checked, so adding is blocked and says why; nothing is forced defensively by it.
    expect(position.decisionV2!.addBlockers).toContain("news_assessment_unavailable");
    expect(position.decisionV2!.action).not.toBe("ADD_CANDIDATE");
    // One trailing-state row is written with every column, and the cutover marker is read.
    const trailingWrite = runs.find(entry => entry.sql.startsWith("INSERT INTO position_trailing_state"));
    expect(trailingWrite?.args).toHaveLength(10);
    expect(position.bracket.stopLoss!).toBeGreaterThanOrEqual(position.bracketV2!.stopLoss!);
    // The text never mentions shadow modes or competing level sets.
    expect(text.toLowerCase()).not.toContain("shadow");
    expect(text).toContain("### Brackets v2 (structural levels)");
    expect(text).toContain("V2 structural stops, targets and the ratcheted high-watermark stop are authoritative");
    expect(text).toContain("### Trailing stop v2");
  });

  it("keeps a previously stored higher stop (the ratchet never loosens) and shows it as the effective stop", async () => {
    const trailingRow = {
      ticker: "TST", quantity: 10, average_cost: 120, highest_close: 150, high_watermark_date: "2026-11-20", trailing_stop: 149, last_close: 149,
      last_candle_date: "2026-12-03", atr_multiplier: 3, updated_at: "2026-12-03T00:00:00.000Z", highest_high: 151, high_watermark_high_date: "2026-11-20",
      highest_close_v2: 150, high_watermark_close_date: "2026-11-20", watermark_mode_v2: "high", trailing_stop_v2: 149, initial_risk_per_share_v2: 20,
    };
    const { db } = fakeDb({ trailingRow });
    const { report: result } = await report(db);
    const position = result.positions[0];
    expect(position.bracket.stopLoss!).toBeGreaterThanOrEqual(149);
    expect(position.trailingV2!.effectiveStop!).toBeGreaterThanOrEqual(149);
    expect(position.bracket.levelSource).toBe("structural");
  });

  it("falls back to labelled provisional levels for a listing with under 20 sessions", async () => {
    const mod = await import("../src/data/yahoo");
    vi.mocked(mod.getYahooDailyData).mockImplementation(async (symbol: string) => yahoo(symbol, candles(12)));
    const { db } = fakeDb();
    const { report: result } = await report(db);
    const position = result.positions[0];
    expect(position.bracket.levelSource).toBe("provisional");
    expect(position.bracket.analysisMode).not.toBe("standard");
  });

  it("freezes a target that price has already reached so the reached state is visible", async () => {
    const { db } = fakeDb({ anchorRows: [{ as_of_date: "2026-11-20", take_profit1: 140, take_profit2: 175 }] });
    const { report: result } = await report(db);
    const position = result.positions[0];
    expect(position.portfolio.marketPrice!).toBeGreaterThan(140);
    expect(position.bracket.takeProfit1).toBe(140);
    expect(position.bracket.takeProfit2!).toBeGreaterThanOrEqual(175);
    expect(position.management.status).toMatch(/tp1_reached|tp2_reached/);
  });

  const newsWith = (articles: unknown[], newsStatus: "available" | "no_recent_articles" | "unavailable") => async () => ({
    provider: "Google News RSS + Bing News RSS (+ Yahoo Finance RSS fallback)" as const,
    retrievedAt: new Date().toISOString(),
    coverage: { requested: 1, successful: newsStatus === "unavailable" ? 0 : 1, unavailableTickers: newsStatus === "unavailable" ? ["TST"] : [], partialTickers: [] },
    positions: [{ ticker: "TST", name: "Test Corp", newsStatus, articles: articles as never, retrievalError: null }],
    limitations: [],
  });
  const article = (overrides: Record<string, unknown>) => ({
    id: "n1", ticker: "TST", title: "Test Corp headline", url: "https://example.com/a", publisher: "Example", publishedAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
    retrievedAt: new Date().toISOString(), freshness: "fresh", ageHours: 12, source: "google_news_rss", categories: [], headlineTone: "mixed_or_unclear",
    eventNature: "company_specific", materiality: "low", thesisRelevance: "unassessed", primarySourceVerified: false, ...overrides,
  });

  it("lets fresh material negative news reach the decision as a defensive gate", async () => {
    const { db } = fakeDb();
    const loader = newsWith([article({ headlineTone: "potentially_negative", categories: ["capital_raise"], materiality: "high", thesisRelevance: "direct_fundamental" })], "available");
    const { report: result } = await report(db, { newsLoader: loader });
    const decision = result.positions[0].decisionV2!;
    expect(decision.gatesTriggered).toContain("negative_material_news");
    expect(["WAIT", "TRIM_REVIEW", "REDUCE_RISK", "EXIT_REVIEW"]).toContain(decision.action);
    expect(decision.addBlockers).toContain("negative_material_news");
  });

  it("treats a completed clean news check differently from an unavailable one", async () => {
    const clean = await report(fakeDb().db, { newsLoader: newsWith([], "no_recent_articles") });
    expect(clean.report.positions[0].decisionV2!.addBlockers).not.toContain("news_assessment_unavailable");
    const unavailable = await report(fakeDb().db, { newsLoader: newsWith([], "unavailable") });
    expect(unavailable.report.positions[0].decisionV2!.addBlockers).toContain("news_assessment_unavailable");
    const failing = await report(fakeDb().db, { newsLoader: async () => { throw new Error("provider down"); } });
    expect(failing.report.positions[0].decisionV2!.addBlockers).toContain("news_assessment_unavailable");
  });

  it("negative headline tone without a material topic blocks adding but forces no defensive action", async () => {
    const loader = newsWith([article({ headlineTone: "potentially_negative", categories: ["analyst_rating"], materiality: "low", thesisRelevance: "direct_fundamental" })], "available");
    const { report: result } = await report(fakeDb().db, { newsLoader: loader });
    const decision = result.positions[0].decisionV2!;
    expect(decision.gatesTriggered).not.toContain("negative_material_news");
    expect(decision.addBlockers).not.toContain("negative_material_news");
    expect(decision.gatesTriggered).toContain("negative_news_tone");
    expect(decision.addBlockers).toContain("negative_news_tone");
  });
});
