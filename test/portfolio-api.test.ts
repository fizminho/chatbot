import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { executeCommand } from "../src/portfolio";
import type { D1Database, D1PreparedStatement, Env } from "../src/types";

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));

vi.mock("../src/portfolio", () => ({
  executeCommand: vi.fn(async () => "Portfolio action saved."),
}));

function mutationDb(): D1Database {
  const records = new Map<string, { request_hash: string; status: string; response_status: number | null; response_body: string | null }>();
  return {
    prepare(sql: string) {
      let values: unknown[] = [];
      const statement = {
        bind(...args: unknown[]) { values = args; return statement; },
        toString() { return sql; },
        async first<T = Record<string, unknown>>() {
          const key = String(values[1] ?? "");
          return (records.get(key) ?? null) as T | null;
        },
        async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE INTO portfolio_mutations")) {
            const key = String(values[1]);
            if (records.has(key)) return { success: true, meta: { changes: 0 } };
            records.set(key, { request_hash: String(values[2]), status: "processing", response_status: null, response_body: null });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE portfolio_mutations")) {
            const key = String(values[4]);
            const record = records.get(key);
            if (record) { record.status = "completed"; record.response_status = Number(values[0]); record.response_body = String(values[1]); }
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      } as D1PreparedStatement;
      return statement;
    },
    async batch() { return []; },
  } as D1Database;
}

function requestEnv(db: D1Database = mutationDb()): Env {
  return { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env;
}
describe("portfolio management APIs", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates a position through the existing domain command and normalises Bursa symbols", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions", {
        method: "POST",
        headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "create-position-000001" },
        body: JSON.stringify({ ticker: "0482", yahooSymbol: "0482.BMS", name: "Example Berhad", assetType: "equity", currency: "MYR" }),
      }),
      requestEnv(),
    );
    expect(response.status).toBe(201);
    expect(executeCommand).toHaveBeenCalledWith(expect.anything(), {
      kind: "newpos", ticker: "0482", yahooSymbol: "0482.KL", name: "Example Berhad", assetType: "equity", currency: "MYR",
    }, undefined);
  });

  it("records buys and sells using the same existing accounting commands", async () => {
    for (const [side, kind] of [["buy", "add"], ["sell", "sell"]] as const) {
      const response = await worker.fetch(
        new Request("https://sembang.example/api/positions/NVDA/trades", {
          method: "POST",
          headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "trade-action-00000001" },
          body: JSON.stringify({ side, quantity: 2, price: 150, fee: 1 }),
        }),
        requestEnv(),
      );
      expect(response.status).toBe(201);
      expect(Object.keys(await response.json()).sort()).toEqual(["message", "side", "ticker"]);
      expect(executeCommand).toHaveBeenLastCalledWith(expect.anything(), {
        kind, ticker: "NVDA", qty: 2, price: 150, fee: 1,
      }, undefined);
    }
  });

  it("rejects mutations without a same-origin Origin header", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker: "NVDA", name: "NVIDIA", assetType: "equity", currency: "USD" }),
      }),
      requestEnv(),
    );
    expect(response.status).toBe(403);
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it("does not allow metadata updates to overwrite quantity or average cost", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions/NVDA", {
        method: "PATCH",
        headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
        body: JSON.stringify({ qty: 99, avg_cost: 1 }),
      }),
      requestEnv(),
    );
    expect(response.status).toBe(400);
  });

  it("replays an identical retry without executing the portfolio command twice", async () => {
    const db = mutationDb();
    const makeRequest = () => new Request("https://sembang.example/api/positions", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "same-create-key-00001" },
      body: JSON.stringify({ ticker: "NVDA", name: "NVIDIA", assetType: "equity", currency: "USD" }),
    });
    const first = await worker.fetch(makeRequest(), requestEnv(db));
    const second = await worker.fetch(makeRequest(), requestEnv(db));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.headers.get("Idempotency-Replayed")).toBe("true");
    expect(executeCommand).toHaveBeenCalledTimes(1);
  });

  it("rejects reuse of an idempotency key for different portfolio details", async () => {
    const db = mutationDb();
    const makeRequest = (name: string) => new Request("https://sembang.example/api/positions", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "conflicting-create-0001" },
      body: JSON.stringify({ ticker: "NVDA", name, assetType: "equity", currency: "USD" }),
    });
    expect((await worker.fetch(makeRequest("NVIDIA"), requestEnv(db))).status).toBe(201);
    const conflict = await worker.fetch(makeRequest("NVIDIA Corporation"), requestEnv(db));
    expect(conflict.status).toBe(409);
    expect(executeCommand).toHaveBeenCalledTimes(1);
  });

  it("requires an idempotency key before any portfolio mutation", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/positions", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ ticker: "NVDA", name: "NVIDIA", assetType: "equity", currency: "USD" }),
    }), requestEnv());
    expect(response.status).toBe(400);
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it("previews zero-quantity position imports without overwriting existing tickers", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/import/preview", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ positions: [{ ticker: "NVDA", name: "NVIDIA", assetType: "equity", currency: "USD", yahooSymbol: "NVDA", volClass: "normal" }] }),
    }), requestEnv());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ valid: true, createdCount: 1, rows: [{ ticker: "NVDA", yahooSymbol: "NVDA" }] });
  });

  it("rejects duplicate tickers and invalid metadata in an import preview", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/import/preview", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ positions: [
        { ticker: "NVDA", name: "NVIDIA", assetType: "equity", currency: "USD" },
        { ticker: "NVDA", name: "Duplicate", assetType: "equity", currency: "USD" },
      ] }),
    }), requestEnv());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ valid: false, errors: [expect.stringContaining("duplicate ticker")] });
  });

  it("imports new position drafts through audited idempotent confirmation", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/import/confirm", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "portfolio-import-request-0001" },
      body: JSON.stringify({ positions: [{ ticker: "NVDA", name: "NVIDIA", assetType: "equity", currency: "USD", yahooSymbol: "NVDA", volClass: "normal" }] }),
    }), requestEnv());
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ imported: 1, tickers: ["NVDA"] });
  });

  it("exports a private JSON backup without exposing chat or audit tables", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/export"), requestEnv());
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toContain("sembang-portfolio-backup.json");
    const backup = await response.json() as { format: string; schemaVersion: number; data: Record<string, unknown> };
    expect(backup).toMatchObject({ format: "sembang-portfolio-backup", schemaVersion: 1 });
    expect(Object.keys(backup.data)).toEqual(["holdings", "transactions", "cashMovements", "dividends", "settings", "monitoringHistory", "trailingState", "portfolioValueHistory"]);
  });

  const validPortfolioBackup = () => ({
    format: "sembang-portfolio-backup",
    schemaVersion: 1,
    exportedAt: "2026-12-01T00:00:00.000Z",
    data: {
      holdings: [{ ticker: "NVDA", yahoo_symbol: "NVDA", name: "NVIDIA", asset_type: "equity", currency: "USD", qty: 2, avg_cost: 150, manual_price: null, vol_class: "normal", updated_at: "2026-12-01T00:00:00.000Z" }],
      transactions: [{ id: 7, ticker: "NVDA", side: "buy", qty: 2, price: 150, fee: 1, ts: "2026-12-01T00:00:00.000Z", currency: "USD" }],
      cashMovements: [{ id: 3, currency: "USD", movement_type: "trade_buy", amount: -301, description: "Buy NVDA", reference_ticker: "NVDA", ts: "2026-12-01T00:00:00.000Z", actor: "owner" }],
      dividends: [{ id: 4, ticker: "NVDA", currency: "USD", gross_amount: 2, tax_amount: 0, net_amount: 2, shares: null, per_share: null, ex_date: null, pay_date: "2026-12-01", ts: "2026-12-01T00:00:00.000Z", actor: "owner" }],
      settings: [{ key: "base_currency", value: "USD" }, { key: "max_loss_pct", value: "20" }, { key: "rr_min", value: "1.5" }],
      monitoringHistory: [],
      trailingState: [],
      portfolioValueHistory: [],
    },
  });

  it("accepts older schema-v1 backups without a dividend array or captured FX rates", async () => {
    const backup = validPortfolioBackup();
    delete (backup.data as Record<string, unknown>).dividends;
    const response = await worker.fetch(new Request("https://sembang.example/api/restore/preview", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ backup }),
    }), requestEnv());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ valid: true, counts: { dividends: 0 } });
  });

  it("keeps transaction history for tickers no longer held", async () => {
    const backup = validPortfolioBackup();
    backup.data.transactions[0].ticker = "CLOSED";
    const response = await worker.fetch(new Request("https://sembang.example/api/restore/preview", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ backup }),
    }), requestEnv());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ valid: true });
  });

  it("previews a complete backup and reports the current portfolio counts", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/restore/preview", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ backup: validPortfolioBackup() }),
    }), requestEnv());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ valid: true, counts: { holdings: 1, transactions: 1, cashMovements: 1 }, confirmation: "RESTORE PORTFOLIO" });
  });

  it("rejects unsupported, incomplete or cross-reference-invalid backups", async () => {
    const backup = validPortfolioBackup();
    backup.data.transactions[0].ticker = "BAD TICKER";
    const response = await worker.fetch(new Request("https://sembang.example/api/restore/preview", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ backup }),
    }), requestEnv());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ valid: false, errors: [expect.stringContaining("invalid fields")] });
  });

  it("requires the explicit restore phrase before any restore write", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/restore/confirm", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "portfolio-restore-request-0001" },
      body: JSON.stringify({ backup: validPortfolioBackup(), confirmation: "yes" }),
    }), requestEnv());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "confirmation_required" });
  });

  it("restores all portfolio tables in one audited atomic D1 batch", async () => {
    const db = mutationDb();
    const batch = vi.spyOn(db, "batch").mockResolvedValue([]);
    const response = await worker.fetch(new Request("https://sembang.example/api/restore/confirm", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "portfolio-restore-request-0002" },
      body: JSON.stringify({ backup: validPortfolioBackup(), confirmation: "RESTORE PORTFOLIO" }),
    }), requestEnv(db));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ restored: true, counts: { holdings: 1, transactions: 1, cashMovements: 1, dividends: 1 } });
    expect(batch).toHaveBeenCalledTimes(1);
    const statements = batch.mock.calls[0][0];
    expect(statements.some(statement => String(statement).includes("DELETE FROM holdings"))).toBe(true);
    expect(statements.some(statement => String(statement).includes("INSERT INTO transactions"))).toBe(true);
    expect(statements.some(statement => String(statement).includes("INSERT INTO cash_movements"))).toBe(true);
    expect(statements.some(statement => String(statement).includes("INSERT INTO dividends"))).toBe(true);
  });

  it("serves paginated activity without requiring a GET Origin header", async () => {
    const db = {
      prepare(sql: string) {
        const statement: D1PreparedStatement = {
          bind() { return statement; },
          async first<T = Record<string, unknown>>() { return null as T | null; },
          async all<T = Record<string, unknown>>() { return { results: [{ id: 8, ticker: "NVDA", side: "buy", qty: 2, price: 150, fee: 1, ts: "2026-12-01T12:00:00.000Z", currency: "USD" }] as T[] }; },
          async run() { return { success: true, meta: { changes: 0 } }; },
        };
        return statement;
      },
      async batch() { return []; },
    } as unknown as D1Database;
    const response = await worker.fetch(new Request("https://sembang.example/api/activity?limit=10"), requestEnv(db));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ transactions: [{ ticker: "NVDA", currency: "USD" }], nextCursor: null });
  });
  it("records cash movements through an audited same-origin mutation", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/cash-movements", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "cash-deposit-request-0001" },
      body: JSON.stringify({ currency: "MYR", type: "deposit", amount: 500, description: "Monthly funding" }),
    }), requestEnv());
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ currency: "MYR", amount: 500 });
  });

  it("converts withdrawals and fees into negative cash movements", async () => {
    const withdrawal = await worker.fetch(new Request("https://sembang.example/api/cash-movements", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "cash-withdrawal-0001" },
      body: JSON.stringify({ currency: "USD", type: "withdrawal", amount: 25, description: "Transfer out" }),
    }), requestEnv());
    expect(withdrawal.status).toBe(201);
    expect(await withdrawal.json()).toMatchObject({ amount: -25 });
  });

  it("rejects negative amounts for normal cash movement types", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/cash-movements", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json", "Idempotency-Key": "cash-invalid-request-01" },
      body: JSON.stringify({ currency: "USD", type: "deposit", amount: -10, description: "Invalid deposit" }),
    }), requestEnv());
    expect(response.status).toBe(400);
  });

  it("serves the cash ledger and portfolio history without requiring a GET Origin header", async () => {
    const db = requestEnv().DB!;
    const cash = await worker.fetch(new Request("https://sembang.example/api/cash-movements"), requestEnv(db));
    expect(cash.status).toBe(200);
    expect(await cash.json()).toMatchObject({ movements: [], balances: [] });
    const history = await worker.fetch(new Request("https://sembang.example/api/portfolio-history?currency=USD"), requestEnv(db));
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({ currency: "USD", points: [], summary: null });
  });


  it("reports authenticated D1 schema readiness without returning portfolio records", async () => {
    const schema: Record<string, string[]> = {
      holdings: ["ticker","qty","avg_cost","currency"],
      transactions: ["id","ticker","side","qty","price","fee","ts","currency","usd_myr_rate"],
      settings: ["key","value"],
      chat_messages: ["session_id","role","content","ts"],
      position_monitoring_history: ["ticker","as_of_date","recorded_at","close_price","status","evidence_score","evidence_confidence","evidence_json","levels_authority"],
      position_trailing_state: ["ticker","quantity","average_cost","highest_close","high_watermark_date","trailing_stop","updated_at"],
      portfolio_mutations: ["actor","idempotency_key","request_hash","operation","request_json","status","created_at"],
      cash_movements: ["id","currency","movement_type","amount","description","reference_ticker","ts","actor"],
      dividends: ["id","ticker","currency","gross_amount","tax_amount","net_amount","shares","per_share","ex_date","pay_date","ts","actor"],
      portfolio_value_history: ["currency","snapshot_date","recorded_at","total_value","net_external_flow","completeness"],
      holding_ai_analyses: ["id","ticker","created_at","model","prompt_version","news_snapshot_json","analysis_text","created_by"],
      decision_journal: ["id","ticker","as_of_date","policy_version","action","legacy_action","news_decision","score","conviction","coverage","regime","close","stop","tp1","tp2","atr","features_json","gates_json","created_at"],
      decision_outcome: ["journal_id","horizon_days","fwd_return_pct","mae_pct","mfe_pct","stop_hit","tp1_hit","tp2_hit","stop_regret_10","resolved_at"],
      instrument_config: ["ticker","asset_type","sellable","lot_size","fractional","min_order_value","strategy","sector","benchmark","next_event_date","notes","updated_at"],
      loser_candidate_journal: ["id","market","ticker","yahoo_symbol","as_of_date","policy_version","losers_verdict","drop_cause","ret_day","gap_pct","rel_volume","residual_z","stabilisation_count","trend_context","close","stop","tp1","atr","features_json","in_pool","created_at"],
      loser_watchlist: ["market","ticker","added_date","expires_date","trigger_level","trigger_text","last_verdict","updated_at"],
      loser_outcome: ["journal_id","horizon_days","fwd_return_pct","fwd_excess_vs_benchmark_pct","mae_pct","mfe_pct","stop_hit","resolved_at"],
      decision_monitoring_triggers: ["id","ticker","trigger_key","condition","level","status","first_seen_at","last_evaluated_at","last_transition_at","decision_journal_id","seen_at","expires_at"],
    };
    const makeDb = (columns: Record<string, string[]>): D1Database => ({
      prepare(sql: string) {
        const statement: D1PreparedStatement = {
          bind() { return statement; },
          async first<T = Record<string, unknown>>() { return null as T | null; },
          async all<T = Record<string, unknown>>() {
            if (sql.includes("sqlite_master")) return { results: Object.keys(columns).map(name => ({ name })) as T[] };
            const table = sql.match(/PRAGMA table_info\(([^)]+)\)/)?.[1] ?? "";
            return { results: (columns[table] ?? []).map(name => ({ name })) as T[] };
          },
          async run() { return { success: true, meta: { changes: 0 } }; },
        };
        return statement;
      },
      async batch() { return []; },
    } as D1Database);
    const ready = await worker.fetch(new Request("https://sembang.example/api/diagnostics"), requestEnv(makeDb(schema)));
    expect(ready.status).toBe(200);
    expect(await ready.json()).toMatchObject({ status: "ready", database: { ready: true } });

    const incompleteSchema = { ...schema, transactions: schema.transactions.filter(column => column !== "currency") };
    const incomplete = await worker.fetch(new Request("https://sembang.example/api/diagnostics"), requestEnv(makeDb(incompleteSchema)));
    expect(incomplete.status).toBe(200);
    expect(await incomplete.json()).toMatchObject({
      status: "incomplete",
      database: { ready: false, tables: expect.arrayContaining([expect.objectContaining({ table: "transactions", ready: false, missingColumns: ["currency"] })]) },
    });
  });


});
