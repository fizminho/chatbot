import { describe, expect, it } from "vitest";
import { upsertLoserJournal, upsertLoserWatchlist, upsertLoserOutcomes } from "../src/calc/losers/journal";
import type { D1Database, D1PreparedStatement } from "../src/types";

function fakeDb() {
  const batches: Array<Array<{sql:string;values:unknown[]}>> = [];
  const db = {
    prepare(sql:string) {
      const row:{sql:string;values:unknown[]}={sql,values:[]};
      const statement:D1PreparedStatement={
        bind(...values:unknown[]){row.values=values;return statement;},
        async first<T=Record<string,unknown>>(){return null as T|null;},
        async all<T=Record<string,unknown>>(){return {results:[] as T[]};},
        async run(){return {success:true,meta:{changes:1}};},
      };
      Object.assign(statement,{__row:row});
      return statement;
    },
    async batch(statements:D1PreparedStatement[]) {
      batches.push(statements.map(statement=>(statement as unknown as {__row:{sql:string;values:unknown[]}}).__row));
      return statements.map(()=>({success:true,meta:{changes:1}}));
    },
  };
  return {db:db as unknown as D1Database,batches};
}
const journalRow = {
  market:"US" as const,ticker:"TEST",yahooSymbol:"TEST",asOfDate:"2026-12-04",
  losersVerdict:"watch_trigger_pending" as const,dropCause:"gap_event" as const,
  retDay:-.08,gapPct:-.06,relVolume:2.4,residualZ:-2.5,stabilisationCount:1,
  trendContext:"pullback_in_uptrend" as const,close:20,stop:18,tp1:25,atr:1.2,
  features:{source:"daily_losers",benchmarkAvailable:true},
};
describe("Daily Losers journal persistence",()=>{
  it("upserts idempotently by market, ticker, date and policy version",async()=>{
    const state=fakeDb();
    expect(await upsertLoserJournal(state.db,[journalRow],new Date("2026-12-04T12:00:00Z"))).toBe(1);
    const query=state.batches[0][0];
    expect(query.sql).toContain("ON CONFLICT(market,ticker,as_of_date,policy_version)");
    expect(query.sql).toContain("in_pool=1");
    expect(query.values).toContain("TEST");
    expect(query.sql).toContain("'losers_v2.0'");
    expect((query.sql.match(/\\?/g) ?? []).length).toBe(query.values.length);
  });
  it("stores a ten-weekday watchlist expiry and preserves an unexpired add date",async()=>{
    const state=fakeDb();
    await upsertLoserWatchlist(state.db,[{market:"US",ticker:"TEST",addedDate:"2026-12-04",triggerLevel:21,triggerText:"Close above 21",lastVerdict:"watch_trigger_pending"}],new Date("2026-12-04T12:00:00Z"));
    const query=state.batches[0][0];
    expect(query.values[3]).toBe("2026-12-18");
    expect(query.sql).toContain("loser_watchlist.expires_date < excluded.added_date");
  });
  it("upserts forward outcomes by journal and horizon",async()=>{
    const state=fakeDb();
    const outcome={horizonDays:5 as const,fwdReturnPct:4,fwdExcessVsBenchmarkPct:2,maePct:-3,mfePct:6,stopHit:false,resolvedAt:"2026-12-31T00:00:00.000Z"};
    expect(await upsertLoserOutcomes(state.db,[{journalId:"journal-1",outcome}])).toBe(1);
    expect(state.batches[0][0].sql).toContain("ON CONFLICT(journal_id,horizon_days)");
    expect(state.batches[0][0].values).toContain(0);
  });
  it("rejects invalid ticker, dates and oversized features before writing",async()=>{
    const state=fakeDb();
    await expect(upsertLoserJournal(state.db,[{...journalRow,ticker:"bad ticker"}])).rejects.toThrow(/Invalid Daily Losers journal/);
    await expect(upsertLoserJournal(state.db,[{...journalRow,asOfDate:"2026-02-31"}])).rejects.toThrow(/Invalid Daily Losers journal/);
    await expect(upsertLoserJournal(state.db,[{...journalRow,features:{payload:"x".repeat(21000)}}])).rejects.toThrow(/Invalid Daily Losers journal/);
    expect(state.batches).toHaveLength(0);
  });
});
