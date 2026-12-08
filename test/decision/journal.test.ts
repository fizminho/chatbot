import { describe, expect, it } from "vitest";
import { upsertDecisionOutcomes, listPendingDecisionOutcomeTickers, getDecisionOutcomeReadiness, getDecisionOutcomeEvaluation } from "../../src/calc/decision/journal";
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
    expect(state.sql[0]).toContain("ORDER BY unresolved_rows DESC");
    expect(state.bound[0]).toEqual(["2026-12-04",12]);
  });

  it("upserts outcome rows by journal and horizon", async () => {
    const state=fakeDb();
    const records=([5,20,60] as const).map(horizonDays=>({
      journalId:"j1",
      outcome:{horizonDays,fwdReturnPct:2,maePct:-3,mfePct:5,stopHit:false,tp1Hit:true,tp2Hit:false,stopRegret10:false,resolvedAt:"2026-12-04T00:00:00.000Z"},
    }));
    await upsertDecisionOutcomes(state.db,records);
    expect(state.sql[0]).toContain("ON CONFLICT(journal_id,horizon_days) DO UPDATE");
    expect(state.sql[0]).toContain("stop_regret_10");
    expect(state.bound).toHaveLength(3);
    expect(state.bound[0]).toEqual(["j1",5,2,-3,5,0,1,0,0,"2026-12-04T00:00:00.000Z"]);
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


describe("Decision Engine v1/v2 evaluation comparison", () => {
  it("keeps forward outcomes separate by policy and reports paired action changes and flip rates", async () => {
    const queries:string[]=[];
    const db={
      prepare(sql:string) {
        queries.push(sql);
        const statement={
          bind(..._args:unknown[]) { return statement; },
          async all<T>() {
            if(sql.includes("GROUP BY j.policy_version,o.horizon_days")) return {results:[
              {policy_version:"decision_v1",horizon_days:5,sample_count:4,latest_decision_date:"2026-12-01",latest_resolved_at:"2026-12-05T00:00:00Z",
                avg_forward_return_pct:1.234,avg_mae_pct:-2,avg_mfe_pct:3,stop_hit_rate_pct:25,tp1_hit_rate_pct:50,tp2_hit_rate_pct:0},
              {policy_version:"decision_v2.0",horizon_days:5,sample_count:3,latest_decision_date:"2026-12-01",latest_resolved_at:"2026-12-05T00:00:00Z",
                avg_forward_return_pct:2,avg_mae_pct:-1,avg_mfe_pct:4,stop_hit_rate_pct:0,tp1_hit_rate_pct:33.333,tp2_hit_rate_pct:0},
            ] as T[]};
            if(sql.includes("LAG(comparable_action)")) return {results:[
              {policy_version:"decision_v1",snapshot_count:10,transition_count:8,flip_count:4},
              {policy_version:"decision_v2.0",snapshot_count:10,transition_count:8,flip_count:2},
            ] as T[]};
            return {results:[] as T[]};
          },
          async first<T>() { return {paired_count:8,same_action_count:6,changed_action_count:2} as T; },
          async run() { return {success:true}; },
        };
        return statement;
      },
      async batch() { return []; },
    } as unknown as D1Database;
    const result=await getDecisionOutcomeEvaluation(db);
    expect(result.byPolicyVersion).toHaveLength(6);
    expect(result.byPolicyVersion.find(row=>row.policyVersion==="decision_v1"&&row.horizonDays===5))
      .toMatchObject({sampleCount:4,avgForwardReturnPct:1.23});
    expect(result.byPolicyVersion.find(row=>row.policyVersion==="decision_v2.0"&&row.horizonDays===5))
      .toMatchObject({sampleCount:3,avgForwardReturnPct:2});
    expect(result.pairedDecisions).toEqual({
      pairedCount:8,sameActionCount:6,changedActionCount:2,changedActionPct:25,
    });
    expect(result.actionFlipRates).toEqual([
      {policyVersion:"decision_v1",snapshotCount:10,transitionCount:8,flipCount:4,flipRatePct:50},
      {policyVersion:"decision_v2.0",snapshotCount:10,transitionCount:8,flipCount:2,flipRatePct:25},
    ]);
    expect(queries.some(query=>query.includes("LAG(comparable_action)"))).toBe(true);
    expect(queries.some(query=>query.includes("v1.action=v2.legacy_action"))).toBe(true);
    const policyQuery=queries.find(query=>query.includes("GROUP BY j.policy_version,o.horizon_days"))??"";
    expect(policyQuery).toContain("SELECT j.policy_version,o.horizon_days");
    expect(policyQuery).not.toContain("j.horizon_days");
  });
});
