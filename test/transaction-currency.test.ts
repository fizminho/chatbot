import { describe, expect, it, vi } from "vitest";
vi.mock("../src/data/fx",()=>({getUsdMyrRate:vi.fn(async()=>({rate:4.5123,asOf:"2026-12-05",source:"yahoo"}))}));
import { executeCommand } from "../src/portfolio";
import type { D1Database, D1PreparedStatement, D1Result } from "../src/types";

function database(currency: "USD" | "MYR", quantity: number) {
  const prepared: Array<{ sql: string; values: unknown[] }> = [];
  let holdingReads = 0;
  const current = { ticker: "ABC", yahoo_symbol: "ABC", name: "ABC Inc", asset_type: "equity", currency, qty: quantity, avg_cost: 10, manual_price: null, vol_class: "normal" };
  const db = {
    prepare(sql: string) {
      const record = { sql, values: [] as unknown[] };
      prepared.push(record);
      const statement: D1PreparedStatement = {
        bind(...values: unknown[]) { record.values = values; return statement; },
        async first<T = Record<string, unknown>>() {
          if (sql.includes("FROM transactions t LEFT JOIN holdings h")) return {id:42,ticker:"ABC",currency,usd_myr_rate:null,holding_currency:currency} as T;
          if (sql.includes("FROM holdings")) {
            holdingReads++;
            return { ...current, qty: holdingReads > 1 ? (quantity === 5 ? 7 : 3) : quantity } as T;
          }
          return null as T | null;
        },
        async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
      return statement;
    },
    async batch(_statements: D1PreparedStatement[]): Promise<D1Result[]> {
      expect(_statements.length).toBeGreaterThanOrEqual(3);
      return _statements.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  } as unknown as D1Database;
  return { db, prepared };
}

describe("transaction currency ledger", () => {
  it("stores the holding's native currency when recording a buy", async () => {
    const { db, prepared } = database("MYR", 5);
    await executeCommand(db, { kind: "add", ticker: "ABC", qty: 2, price: 11, fee: 0.5 });
    const insert = prepared.find(item => item.sql.includes("INSERT INTO transactions"));
    expect(insert?.sql).toContain("currency");
    expect(insert?.values.at(-2)).toBe("MYR");
    expect(insert?.values.at(-1)).toBeNull();
    expect(insert?.sql).toContain("usd_myr_rate");
    const cash = prepared.find(item => item.sql.includes("INSERT INTO cash_movements"));
    expect(cash?.sql).toContain("trade_buy");
    expect(cash?.values).toEqual(["MYR", 2, 11, 0.5, "Buy ABC", "ABC", expect.any(String)]);
  });

  it("captures the current validated FX rate when recording a USD buy and a cache is available", async () => {
    const { db, prepared } = database("USD", 5);
    await executeCommand(db, { kind: "add", ticker: "ABC", qty: 2, price: 11, fee: 0.5 }, {} as never);
    const insert = prepared.find(item => item.sql.includes("INSERT INTO transactions"));
    expect(insert?.values.at(-2)).toBe("USD");
    expect(insert?.values.at(-1)).toBe(4.5123);
  });

  it("allows a manual trade-date FX rate for an older USD transaction with no stored rate", async () => {
    const { db, prepared } = database("USD", 5);
    await executeCommand(db, { kind: "fxrate", transactionId: 42, rate: 4.5 });
    const update = prepared.find(item => item.sql.includes("UPDATE transactions SET currency='USD'"));
    expect(update?.values).toEqual([4.5, 42]);
  });

  it("stores the holding's native currency when recording a sell", async () => {
    const { db, prepared } = database("USD", 5);
    await executeCommand(db, { kind: "sell", ticker: "ABC", qty: 2, price: 12, fee: 0.5 });
    const insert = prepared.find(item => item.sql.includes("INSERT INTO transactions"));
    expect(insert?.sql).toContain("currency");
    expect(insert?.values.at(-2)).toBe("USD");
    expect(insert?.values.at(-1)).toBeNull();
    expect(insert?.sql).toContain("usd_myr_rate");
    const cash = prepared.find(item => item.sql.includes("INSERT INTO cash_movements"));
    expect(cash?.sql).toContain("trade_sell");
    expect(cash?.values).toEqual(["USD", 2, 12, 0.5, "Sell ABC", "ABC", expect.any(String)]);
  });
});
