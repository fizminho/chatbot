import { describe, expect, it } from "vitest";
import { upsertLoserJournal, upsertLoserWatchlist, upsertLoserOutcomes, getPreviousLoserRegimeInput, listPendingLoserOutcomes, listActiveLoserWatchlistWithSymbols, enqueueLoserBaselineCandidates, markLoserWatchlistExpired } from "../src/calc/losers/journal";
import type { D1Database, D1PreparedStatement } from "../src/types";

function fakeDb(firstResult:unknown=null,allResults:unknown[] = []) {
  const batches: Array<Array<{sql:string;values:unknown[]}>> = [];
  const queries:string[]=[];
  const db = {
    prepare(sql:string) {
      queries.push(sql);
      const row:{sql:string;values:unknown[]}={sql,values:[]};
      const statement:D1PreparedStatement={
        bind(...values:unknown[]){row.values=values;return statement;},
        async first<T=Record<string,unknown>>(){return firstResult as T|null;},
        async all<T=Record<string,unknown>>(){return {results:allResults as T[]};},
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
  return {db:db as unknown as D1Database,batches,queries};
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
    expect((query.sql.match(/\?/g) ?? []).length).toBe(query.values.length);
  });
  it("reopens completed or rejected queue rows when the provider snapshot changes",async()=>{
    const state=fakeDb();
    await enqueueLoserBaselineCandidates(state.db,[{
      market:"US",ticker:"TEST",yahooSymbol:"TEST",name:"Test Inc",providerAsOf:"2026-12-04T21:00:00Z",
      providerSessionDate:"2026-12-04",providerPrice:20,providerChangePct:-5,providerVolume:100000,
      providerTradedValue:2000000,tradingStatus:null,
    }],new Date("2026-12-05T00:00:00Z"));
    const query=state.batches[0][0];
    expect(query.sql).toContain("status IN ('processed','rejected')");
    expect(query.sql).toContain("provider_price IS NOT excluded.provider_price");
    expect(query.sql).toContain("provider_change_pct IS NOT excluded.provider_change_pct");
    expect(query.sql).toContain("attempts=CASE WHEN");
    expect(query.sql).toContain("last_error=CASE WHEN");
  });
  it("uses a 30-calendar-day safety expiry and preserves an unexpired add date",async()=>{
    const state=fakeDb();
    await upsertLoserWatchlist(state.db,[{market:"US",ticker:"TEST",addedDate:"2026-12-04",triggerLevel:21,triggerText:"Close above 21",lastVerdict:"watch_trigger_pending"}],new Date("2026-12-04T12:00:00Z"));
    const query=state.batches[0][0];
    expect(query.values[3]).toBe("2027-01-03");
    expect(query.sql).toContain("loser_watchlist.expires_date <= excluded.added_date");
  });
  it("marks a watchlist row expired immediately after its tenth observed session",async()=>{
    const state=fakeDb();
    await markLoserWatchlistExpired(state.db,"MY","1155","2026-12-04","2026-12-04T09:30:00Z");
    expect(state.queries[0]).toContain("UPDATE loser_watchlist SET expires_date=?,last_verdict='expired'");
  });
  it("upserts forward outcomes by journal and horizon",async()=>{
    const state=fakeDb();
    const outcome={horizonDays:5 as const,fwdReturnPct:4,fwdExcessVsBenchmarkPct:2,maePct:-3,mfePct:6,stopHit:false,resolvedAt:"2026-12-31T00:00:00.000Z"};
    expect(await upsertLoserOutcomes(state.db,[{journalId:"journal-1",outcome}])).toBe(1);
    expect(state.batches[0][0].sql).toContain("ON CONFLICT(journal_id,horizon_days)");
    expect(state.batches[0][0].sql).toContain("DO UPDATE SET");
    expect(state.batches[0][0].sql).toContain("COALESCE(loser_outcome.fwd_excess_vs_benchmark_pct,excluded.fwd_excess_vs_benchmark_pct)");
    expect(state.batches[0][0].values).toContain(0);
  });
  it("loads only a valid previous regime evidence snapshot",async()=>{
    const evidence={barsAvailable:60,adx14:28,sma20SlopeAtr:.7,close:20,sma60:18,bbWidthPercentile:35,atrPctPercentile:45};
    const state=fakeDb({features_json:JSON.stringify({regimeEvidence:evidence})});
    expect(await getPreviousLoserRegimeInput(state.db,"US","TEST","2026-12-05")).toEqual(evidence);
    expect(state.queries[0]).toContain("as_of_date<?");
    const invalid=fakeDb({features_json:JSON.stringify({regimeEvidence:{...evidence,adx14:"bad"}})});
    expect(await getPreviousLoserRegimeInput(invalid.db,"US","TEST","2026-12-05")).toBeNull();
  });
  it("lists pending outcomes without reprocessing completed journal rows",async()=>{
    const rows=[{id:"j1",market:"US",ticker:"TEST",yahoo_symbol:"TEST",as_of_date:"2026-12-01",close:20,stop:18}];
    const state=fakeDb(null,rows);
    expect(await listPendingLoserOutcomes(state.db,"2026-12-04",50)).toEqual(rows);
    expect(state.queries[0]).toContain("COUNT(*)");
    expect(state.queries[0]).toContain("j.in_pool=1");
  });
  it("joins active watchlist entries to their latest journal Yahoo symbol",async()=>{
    const rows=[{market:"MY",ticker:"1155",added_date:"2026-12-01",expires_date:"2026-12-15",trigger_level:5,trigger_text:"Close above 5",last_verdict:"watch_trigger_pending",updated_at:"2026-12-04T00:00:00Z",yahoo_symbol:"1155.KL"}];
    const state=fakeDb(null,rows);
    expect(await listActiveLoserWatchlistWithSymbols(state.db,"2026-12-04")).toEqual(rows);
    expect(state.queries[0]).toContain("SELECT j.yahoo_symbol");
  });
  it("rejects invalid ticker, dates and oversized features before writing",async()=>{
    const state=fakeDb();
    await expect(upsertLoserJournal(state.db,[{...journalRow,ticker:"bad ticker"}])).rejects.toThrow(/Invalid Daily Losers journal/);
    await expect(upsertLoserJournal(state.db,[{...journalRow,asOfDate:"2026-02-31"}])).rejects.toThrow(/Invalid Daily Losers journal/);
    await expect(upsertLoserJournal(state.db,[{...journalRow,features:{payload:"x".repeat(21000)}}])).rejects.toThrow(/Invalid Daily Losers journal/);
    expect(state.batches).toHaveLength(0);
  });
});
