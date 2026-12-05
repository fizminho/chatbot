import { describe, expect, it } from "vitest";
import { upsertDecisionOutcomes, listPendingDecisionOutcomeTickers, getDecisionOutcomeReadiness } from "../../src/calc/decision/journal";
import type { D1Database, D1PreparedStatement } from "../../src/types";

function fakeDb() {
  const sql: string[] = [];
  const bound: unknown[][] = [];
  const db = {
    prepare(query: string) {
      sql.push(query);
      let values: unknown[] = [];
      const statement = {
        bind(...args: unknown[]) { values=args; bound.push(args); return statement; },
        async all<T>() { return { results: [] as T[] }; },
        async first<T>() { return null as T|null; },
        async run() { return { success:true, meta:{changes:1} }; },
      };
      return statement;
    },
    async batch(statements: D1PreparedStatement[]) { return statements.map(()=>({success:true,meta:{changes:1}})); },
  };
  return { db: db as unknown as D1Database, sql, bound };
}

describe("decision outcome journal persistence", () => {
  it("queries unresolved ticker groups with highest backlog first", async () => {
    const state=fakeDb();
    await listPendingDecisionOutcomeTickers(state.db,"2026-12-04",12);
    expect(state.sql[0]).toContain("decision_journal");
    expect(state.sql[0]).toContain("decision_outcome");
    expect(state.sql[0]).toContain("ORDER BY unresolved_count DESC");
    expect(state.bound[0]).toEqual(["2026-12-04",12]);
  });

  it("upserts outcome rows by journal and horizon", async () => {
    const state=fakeDb();
    const records=([5,20,60] as const).map(horizonDays=>({
      journalId:"j1",
      outcome:{horizonDays,fwdReturnPct:2,maePct:-3,mfePct:5,stopHit:false,tp1Hit:true,tp2Hit:false,resolvedAt:"2026-12-04T00:00:00.000Z"},
    }));
    await upsertDecisionOutcomes(state.db,records);
    expect(state.sql[0]).toContain("ON CONFLICT(journal_id,horizon_days) DO UPDATE");
    expect(state.bound).toHaveLength(3);
    expect(state.bound[0]).toEqual(["j1",5,2,-3,5,0,1,0,"2026-12-04T00:00:00.000Z"]);
  });
});

describe("decision outcome readiness diagnostic", () => {
  it("returns a zeroed snapshot when the journal is empty", async () => {
    const state=fakeDb();
    const cache={async get(){return null;},async put(){},async delete(){},async list(){return {keys:[],list_complete:true};}} as unknown as import("../../src/types").KVNamespace;
    const result=await getDecisionOutcomeReadiness(state.db,cache,Date.parse("2026-12-05T01:50:00.000Z"));
    expect(result.status).toBe("available");
    expect(result.totalJournalRows).toBe(0);
    expect(result.journalRowsScanned).toBe(0);
    expect(result.eligibleUnresolvedRowsByHorizon).toEqual({five:0,twenty:0,sixty:0});
    expect(state.sql.some(query=>query.includes("COUNT(DISTINCT ticker)"))).toBe(true);
  });
});
