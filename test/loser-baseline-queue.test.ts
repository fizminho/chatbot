import {describe,it,expect} from "vitest";
import type {Env} from "../src/types";
import {enqueueLoserBaselineCandidates,listPendingLoserBaselineQueue,markLoserBaselineQueue,normalizeLoserBaselineBatchSize} from "../src/calc/losers/journal";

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
 it("bounds manual research batches to ten and keeps scheduled default at two",()=>{
  expect(normalizeLoserBaselineBatchSize(undefined)).toBe(2);
  expect(normalizeLoserBaselineBatchSize(10)).toBe(10);
  expect(normalizeLoserBaselineBatchSize(99)).toBe(10);
  expect(normalizeLoserBaselineBatchSize(0)).toBe(1);
  expect(normalizeLoserBaselineBatchSize(4.8)).toBe(4);
 });
 it("persists provider session metadata idempotently",async()=>{
  const state=fakeD1();
  const count=await enqueueLoserBaselineCandidates(state.db,[row],new Date("2026-12-05T00:00:00Z"));
  expect(count).toBe(1);
  expect(state.batches).toHaveLength(1);
  expect(state.prepared[0].sql).toContain("INSERT INTO loser_baseline_queue");
  expect(state.prepared[0].sql).toContain("ON CONFLICT(market,ticker,provider_session_date) DO NOTHING");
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
  await listPendingLoserBaselineQueue(state.db,500);
  expect(state.prepared[0].sql).toContain("attempts<5");
  expect(state.prepared[0].sql).toContain("status='pending'");
  expect(state.prepared[0].values).toEqual([20]);
 });
 it("turns a fifth failed retry into a terminal rejection",async()=>{
  const state=fakeD1();
  await markLoserBaselineQueue(state.db,"queue-id","retry","Yahoo history unavailable",new Date("2026-12-05T00:00:00Z"));
  expect(state.prepared[0].sql).toContain("attempts+1>=5 THEN 'rejected'");
  expect(state.prepared[0].values.slice(0,3)).toEqual(["retry","retry","retry"]);
  expect(state.prepared[0].values[5]).toBe("queue-id");
 });
});
