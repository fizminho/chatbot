import {describe,it,expect,vi} from "vitest";
import {loserBaselineQueueStatusEndpoint} from "../src/routes/opportunities";
import type {Env} from "../src/types";

vi.mock("../src/auth",()=>({isAccessConfigured:()=>true,authenticateAccess:vi.fn(async()=>({subject:"owner"}))}));

describe("Daily Losers queue status session/backlog separation",()=>{
 it("returns latest-session counts separately from older and total pending rows",async()=>{
  const statements:string[]=[];
  const db={
   prepare(sql:string){
    statements.push(sql);
    const statement={
     bind(){return statement;},
     async first<T=Record<string,unknown>>(){
      if(sql.includes("sqlite_master"))return {name:"loser_baseline_queue"} as T;
      if(sql.includes("COUNT(*) AS total"))return {total:173,pending:173,eligible_pending:90,processed:12,rejected:3,exhausted_pending:4,max_attempts:5,oldest_pending_at:"2026-12-01T00:00:00.000Z",next_retry_at:null} as T;
      return null;
     },
     async all<T=Record<string,unknown>>(){
      if(sql.includes("WITH latest AS"))return {results:[{market:"MY",sessionDate:"2026-12-08",total:83,processed:5,rejected:2,ready:70,deferred:6,pending:76,olderPending:97,totalPending:173,lastQueueChangeAt:"2026-12-09T00:00:00.000Z"}] as T[]};
      return {results:[] as T[]};
     },
    };
    return statement;
   },
  };
  const response=await loserBaselineQueueStatusEndpoint(
   new Request("https://sembang.example/api/opportunities/losers/queue-status"),
   {ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",DB:db as unknown as NonNullable<Env["DB"]>} as Env,
  );
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Record<string,{total:number;pending:number;olderPending:number;totalPending:number}>};
  expect(body.markets.MY).toMatchObject({total:83,pending:76,olderPending:97,totalPending:173});
  expect(statements.find(sql=>sql.includes("WITH latest AS"))).toContain("provider_session_date<l.session_date");
  expect(statements.find(sql=>sql.includes("WITH latest AS"))).toContain("allq.status='pending'");
 });
});
