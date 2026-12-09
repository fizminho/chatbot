import {describe,it,expect} from "vitest";
import type {D1Database} from "../src/types";
import {loadLoserAssessments,saveLoserAssessments,providerSessionDate,resolveLoserResultTtlMs,LOSER_ASSESSMENT_POLICY_VERSION} from "../src/calc/losers/assessment-store";

function fakeD1(rows:Array<{ticker:string;session_date:string;provider_fingerprint:string;policy_version:string;payload_json:string;saved_at:string}>=[]){
 const prepared:Array<{sql:string;values:unknown[]}>=[];const batches:number[]=[];
 const db={
  prepare(sql:string){const row={sql,values:[] as unknown[]};prepared.push(row);
   const st={bind(...v:unknown[]){row.values=v;return st;},async all<T>(){return {results:rows as unknown as T[]};}};return st;},
  async batch(s:unknown[]){batches.push(s.length);return s.map(()=>({success:true}));},
 };
 return {db:db as unknown as D1Database,prepared,batches};
}
describe("Daily Losers saved assessments",()=>{
 it("defaults to 24h and clamps the configured TTL",()=>{
  expect(resolveLoserResultTtlMs({})).toBe(24*60*60*1000);
  expect(resolveLoserResultTtlMs({LOSERS_RESULT_TTL_MINUTES:"5"})).toBe(15*60*1000);
  expect(resolveLoserResultTtlMs({LOSERS_RESULT_TTL_MINUTES:"99999"})).toBe(48*60*60*1000);
 });
 it("derives the exchange-local session date",()=>{
  expect(providerSessionDate("US","2026-12-04")).toBe("2026-12-04");
  expect(providerSessionDate("MY","2026-12-04T17:00:00Z")).toBe("2026-12-05");
  expect(providerSessionDate("US","not a date")).toBeNull();
 });
 it("upserts in one batch and prunes old rows",async()=>{
  const state=fakeD1();
  await saveLoserAssessments(state.db,[{market:"US",ticker:"abc",sessionDate:"2026-12-04",providerFingerprint:"snapshot-1",payload:{a:1}}],new Date("2026-12-05T00:00:00Z"));
  expect(state.batches).toEqual([2]);
  expect(state.prepared[0].sql).toContain("ON CONFLICT(market,ticker,session_date) DO UPDATE");
  expect(state.prepared[0].values.slice(0,3)).toEqual(["US","ABC","2026-12-04"]);
  expect(state.prepared[1].sql).toContain("DELETE FROM loser_assessment_cache");
 });
 it("returns only rows matching the wanted session and skips malformed payloads",async()=>{
  const state=fakeD1([
   {ticker:"AAA",session_date:"2026-12-04",provider_fingerprint:"snapshot-aaa",policy_version:LOSER_ASSESSMENT_POLICY_VERSION,payload_json:'{"x":1}',saved_at:"2026-12-04T10:00:00Z"},
   {ticker:"BBB",session_date:"2026-12-03",provider_fingerprint:"snapshot-bbb",policy_version:LOSER_ASSESSMENT_POLICY_VERSION,payload_json:'{"x":2}',saved_at:"2026-12-04T10:00:00Z"},
   {ticker:"CCC",session_date:"2026-12-04",provider_fingerprint:"snapshot-ccc",policy_version:LOSER_ASSESSMENT_POLICY_VERSION,payload_json:"{bad",saved_at:"2026-12-04T10:00:00Z"},
  ]);
  const found=await loadLoserAssessments(state.db,"US",new Map([["AAA","2026-12-04"],["BBB","2026-12-04"],["CCC","2026-12-04"]]),3600000,new Map([["AAA","snapshot-aaa"],["BBB","snapshot-bbb"],["CCC","snapshot-ccc"]]),new Date("2026-12-04T11:00:00Z"));
  expect([...found.keys()]).toEqual(["AAA"]);
 });
});
