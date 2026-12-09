import {describe,it,expect} from "vitest";
import type {Env} from "../src/types";
import {enqueueLoserBaselineCandidates,listPendingLoserBaselineQueue,markLoserBaselineQueue,normalizeLoserBaselineBatchSize,resolveLoserBatchCeiling,claimLoserBaselineQueue} from "../src/calc/losers/journal";

function fakeD1(){
 const batches:Array<Array<{sql:string;values:unknown[]}>>=[];
 const prepared:Array<{sql:string;values:unknown[]}>=[];
 const db={
  prepare(sql:string){
   const row={sql,values:[] as unknown[]};prepared.push(row);
   const statement={
    bind(...values:unknown[]){row.values=values;return statement;},
    async all<T=Record<string,unknown>>(){return {results:[] as T[]};},
    async run(){return {success:true,meta:{changes:1}};},
   };
   return statement;
  },
  async batch(statements:Array<unknown>){
   batches.push(statements.map(statement=>{
    const row=prepared[prepared.length-statements.length+batches.length];
    return row;
   }).filter((row):row is {sql:string;values:unknown[]}=>!!row));
   return statements.map(()=>({success:true,meta:{changes:1}}));
  },
 };
 return {db:db as unknown as NonNullable<Env["DB"]>,batches,prepared};
}
const row={market:"MY" as const,ticker:"1155",yahooSymbol:"1155.KL",name:"Maybank",providerAsOf:"2026-12-04T09:00:00Z",
 providerSessionDate:"2026-12-04",providerPrice:10,providerChangePct:-2,providerVolume:100000,providerTradedValue:1000000,tradingStatus:"active"};

describe("Daily Losers baseline validation queue",()=>{
 it("supports a 12-candidate batch while preserving the safe default when unset",()=>{
  expect(normalizeLoserBaselineBatchSize(undefined)).toBe(2);
  expect(normalizeLoserBaselineBatchSize(2)).toBe(2);
  expect(normalizeLoserBaselineBatchSize(12,12)).toBe(12);
  expect(normalizeLoserBaselineBatchSize(99,12)).toBe(12);
  expect(normalizeLoserBaselineBatchSize(0,12)).toBe(1);
  expect(normalizeLoserBaselineBatchSize(4.8,12)).toBe(4);
 });
 it("allows a configured ceiling up to 12",()=>{
  expect(resolveLoserBatchCeiling(undefined)).toBe(2);
  expect(resolveLoserBatchCeiling("4")).toBe(4);
  expect(resolveLoserBatchCeiling("12")).toBe(12);
  expect(resolveLoserBatchCeiling("99")).toBe(12);
  expect(resolveLoserBatchCeiling("abc")).toBe(2);
  expect(normalizeLoserBaselineBatchSize(12,12)).toBe(12);
  expect(normalizeLoserBaselineBatchSize(undefined,12)).toBe(2);
 });
 it("leases queue rows atomically so parallel lanes never overlap",async()=>{
  const state=fakeD1();
  await claimLoserBaselineQueue(state.db,12,new Date("2026-12-05T00:00:00.000Z"),"US");
  const sql=state.prepared[0].sql;
  expect(sql).toContain("UPDATE loser_baseline_queue SET next_attempt_at=?");
  expect(sql).toContain("RETURNING id,market,ticker");
  expect(sql).toContain("attempts<5");
  expect(sql).toContain("AND market=?");
  expect(state.prepared[0].values).toEqual(["2026-12-05T00:02:00.000Z","2026-12-05T00:00:00.000Z","2026-12-05T00:00:00.000Z","US",12]);
 });
 it("persists provider session metadata idempotently",async()=>{
  const state=fakeD1();
  const count=await enqueueLoserBaselineCandidates(state.db,[row],new Date("2026-12-05T00:00:00Z"));
  expect(count).toBe(1);
  expect(state.batches).toHaveLength(1);
  expect(state.prepared[0].sql).toContain("INSERT INTO loser_baseline_queue");
  expect(state.prepared[0].sql).toContain("ON CONFLICT(market,ticker,provider_session_date) DO UPDATE SET");
  expect(state.prepared[0].sql).toContain("status=CASE WHEN loser_baseline_queue.status IN ('processed','rejected')");
  expect(state.prepared[0].sql).toContain("provider_price IS NOT excluded.provider_price");
  expect(state.prepared[0].sql).toContain("last_error=CASE WHEN");
  expect(state.prepared[0].sql).toContain("json_extract(j.features_json,'$.fullUniverseAssessment')=1");
  expect(state.prepared[0].sql).toContain("attempts=CASE WHEN (");
  expect(state.prepared[0].values).toContain("2026-12-04");
  expect(state.prepared[0].values).toContain("1155.KL");
 });
 it("rejects invalid provider dates before writing",async()=>{
  const state=fakeD1();
  await expect(enqueueLoserBaselineCandidates(state.db,[{...row,providerSessionDate:"2026-02-30"}])).rejects.toThrow("Invalid Daily Losers baseline queue row");
  expect(state.batches).toHaveLength(0);
 });
 it("bounds pending reads and excludes exhausted retry rows",async()=>{
  const state=fakeD1();
  await listPendingLoserBaselineQueue(state.db,500,new Date("2026-12-05T00:00:00.000Z"));
  expect(state.prepared[0].sql).toContain("attempts<5");
  expect(state.prepared[0].sql).toContain("status='pending'");
  expect(state.prepared[0].sql).toContain("next_attempt_at<=?");
  expect(state.prepared[0].values).toEqual(["2026-12-05T00:00:00.000Z",20]);
 });
 it("turns a fifth failed retry into a terminal rejection",async()=>{
  const state=fakeD1();
  await markLoserBaselineQueue(state.db,"queue-id","retry","Yahoo history unavailable",new Date("2026-12-05T00:00:00Z"));
  expect(state.prepared[0].sql).toContain("attempts+1>=5 THEN 'rejected'");
  expect(state.prepared[0].values.slice(0,3)).toEqual(["retry","retry","retry"]);
  expect(state.prepared[0].values[7]).toBe("queue-id");
 });
 it("defers missing-candle rows for 24 hours without consuming an attempt",async()=>{
  const state=fakeD1(),now=new Date("2026-12-05T00:00:00.000Z");
  await markLoserBaselineQueue(state.db,"queue-id","defer","Yahoo history does not contain the original provider session yet.",now);
  expect(state.prepared[0].sql).toContain("attempts=attempts+CASE WHEN ?='defer' THEN 0 ELSE 1 END");
  expect(state.prepared[0].values.slice(0,4)).toEqual(["defer","defer","defer","defer"]);
  expect(state.prepared[0].values[6]).toBe("2026-12-06T00:00:00.000Z");
  expect(state.prepared[0].values[7]).toBe("queue-id");
 });
 it("backs off transient provider failures for six hours",async()=>{
  const state=fakeD1(),now=new Date("2026-12-05T00:00:00.000Z");
  await markLoserBaselineQueue(state.db,"queue-id","retry","Yahoo HTTP 503",now);
  expect(state.prepared[0].values[6]).toBe("2026-12-05T06:00:00.000Z");
 });
});
