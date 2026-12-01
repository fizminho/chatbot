import { describe, expect, it } from "vitest";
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
      expect(_statements).toHaveLength(3);
      return [{ success: true, meta: { changes: 1 } }, { success: true, meta: { changes: 1 } }, { success: true, meta: { changes: 1 } }];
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
    expect(insert?.values.at(-1)).toBe("MYR");
    const cash = prepared.find(item => item.sql.includes("INSERT INTO cash_movements"));
    expect(cash?.sql).toContain("trade_buy");
    expect(cash?.values).toEqual(["MYR", 2, 11, 0.5, "Buy ABC", "ABC", expect.any(String)]);
  });

  it("stores the holding's native currency when recording a sell", async () => {
    const { db, prepared } = database("USD", 5);
    await executeCommand(db, { kind: "sell", ticker: "ABC", qty: 2, price: 12, fee: 0.5 });
    const insert = prepared.find(item => item.sql.includes("INSERT INTO transactions"));
    expect(insert?.sql).toContain("currency");
    expect(insert?.values.at(-1)).toBe("USD");
    const cash = prepared.find(item => item.sql.includes("INSERT INTO cash_movements"));
    expect(cash?.sql).toContain("trade_sell");
    expect(cash?.values).toEqual(["USD", 2, 12, 0.5, "Sell ABC", "ABC", expect.any(String)]);
  });
});
