import { describe, expect, it } from "vitest";
import type { D1Database } from "../src/types";
import {
  loadLoserAssessments,
  loserProviderSnapshotFingerprint,
  LOSER_ASSESSMENT_POLICY_VERSION,
} from "../src/calc/losers/assessment-store";

function mockDb(rows: Array<Record<string, unknown>>, captured: { sql?: string; bindings?: unknown[] }): D1Database {
  return {
    prepare(sql: string) {
      captured.sql = sql;
      return {
        bind(...bindings: unknown[]) {
          captured.bindings = bindings;
          return this;
        },
        async all() { return { results: rows }; },
      };
    },
  } as unknown as D1Database;
}

describe("Daily Losers assessment cache identity", () => {
  const snapshot = {
    ticker: "ABC",
    price: 12.5,
    changePercent: -3.2,
    volume: 100000,
    tradedValue: 1250000,
    providerAsOf: "2026-12-08T16:00:00.000Z",
    tradingStatus: null,
  };

  it("fingerprints all provider facts that can change the displayed snapshot", () => {
    const original = loserProviderSnapshotFingerprint(snapshot);
    expect(original).toBe(loserProviderSnapshotFingerprint({ ...snapshot, ticker: "abc" }));
    expect(loserProviderSnapshotFingerprint({ ...snapshot, price: 12.6 })).not.toBe(original);
    expect(loserProviderSnapshotFingerprint({ ...snapshot, changePercent: -4 })).not.toBe(original);
    expect(loserProviderSnapshotFingerprint({ ...snapshot, volume: 200000 })).not.toBe(original);
    expect(loserProviderSnapshotFingerprint({ ...snapshot, providerAsOf: "2026-12-09T16:00:00.000Z" })).not.toBe(original);
  });

  it("reuses an assessment only when provider fingerprint and policy version match", async () => {
    const fingerprint = loserProviderSnapshotFingerprint(snapshot);
    const captured: { sql?: string; bindings?: unknown[] } = {};
    const rows = [{
      ticker: "ABC",
      session_date: "2026-12-08",
      provider_fingerprint: fingerprint,
      policy_version: LOSER_ASSESSMENT_POLICY_VERSION,
      payload_json: JSON.stringify({ ticker: "ABC", liquidityStatus: "liquid" }),
      saved_at: "2026-12-09T00:00:00.000Z",
    }];
    const wanted = new Map([["ABC", "2026-12-08"]]);
    const fingerprints = new Map([["ABC", fingerprint]]);
    const loaded = await loadLoserAssessments(
      mockDb(rows, captured), "US", wanted, 24 * 60 * 60 * 1000, fingerprints,
      new Date("2026-12-09T01:00:00.000Z"),
    );
    expect(loaded.get("ABC")?.payload).toMatchObject({ liquidityStatus: "liquid" });
    expect(captured.sql).toContain("policy_version=?");
    expect(captured.sql).toContain("provider_fingerprint");
  });

  it("rejects an assessment when the provider snapshot has changed", async () => {
    const captured: { sql?: string; bindings?: unknown[] } = {};
    const loaded = await loadLoserAssessments(
      mockDb([{
        ticker: "ABC",
        session_date: "2026-12-08",
        provider_fingerprint: "old-provider-snapshot",
        policy_version: LOSER_ASSESSMENT_POLICY_VERSION,
        payload_json: JSON.stringify({ price: 12.5 }),
        saved_at: "2026-12-09T00:00:00.000Z",
      }], captured),
      "US",
      new Map([["ABC", "2026-12-08"]]),
      24 * 60 * 60 * 1000,
      new Map([["ABC", "new-provider-snapshot"]]),
      new Date("2026-12-09T01:00:00.000Z"),
    );
    expect(loaded.has("ABC")).toBe(false);
  });
});
