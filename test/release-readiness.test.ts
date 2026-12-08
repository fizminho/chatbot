import {describe,it,expect,vi} from "vitest";
import worker from "../src/index";
import type {Env} from "../src/types";

vi.mock("../src/auth",()=>({
 isAccessConfigured:()=>true,
 authenticateAccess:vi.fn(async()=>({subject:"owner"})),
}));

const schema:Record<string,string[]>={
 holdings:["ticker","qty","avg_cost","currency"],
 transactions:["id","ticker","side","qty","price","fee","ts","currency","usd_myr_rate"],
 settings:["key","value"],
 chat_messages:["session_id","role","content","ts"],
 position_monitoring_history:["ticker","as_of_date","recorded_at","close_price","status","evidence_score","evidence_confidence","evidence_json","levels_authority"],
 position_trailing_state:["ticker","quantity","average_cost","highest_close","high_watermark_date","trailing_stop","updated_at"],
 portfolio_mutations:["actor","idempotency_key","request_hash","operation","request_json","status","created_at"],
 cash_movements:["id","currency","movement_type","amount","description","reference_ticker","ts","actor"],
 dividends:["id","ticker","currency","gross_amount","tax_amount","net_amount","shares","per_share","ex_date","pay_date","ts","actor"],
 portfolio_value_history:["currency","snapshot_date","recorded_at","total_value","net_external_flow","completeness"],
 holding_ai_analyses:["id","ticker","created_at","model","prompt_version","news_snapshot_json","analysis_text","created_by"],
 decision_journal:["id","ticker","as_of_date","policy_version","action","news_decision","close","features_json","created_at"],
 decision_outcome:["journal_id","horizon_days","stop_regret_10","resolved_at"],
 instrument_config:["ticker","asset_type","sellable","lot_size","fractional","strategy","updated_at"],
 loser_candidate_journal:["id","market","ticker","yahoo_symbol","as_of_date","policy_version","losers_verdict","drop_cause","close","features_json","in_pool","created_at"],
 loser_watchlist:["market","ticker","added_date","expires_date","trigger_level","trigger_text","last_verdict","updated_at"],
 loser_outcome:["journal_id","horizon_days","fwd_return_pct","fwd_excess_vs_benchmark_pct","mae_pct","mfe_pct","stop_hit","resolved_at"],
 decision_monitoring_triggers:["id","ticker","trigger_key","condition","level","status","first_seen_at","last_evaluated_at","last_transition_at","decision_journal_id","seen_at","expires_at"],
};

function fakeD1(missingAuthority=false){
 const db={
  prepare(sql:string){
   const statement={
    bind(){return statement;},
    async first<T=Record<string,unknown>>(){return null as T|null;},
    async run(){return {success:true};},
    async all<T=Record<string,unknown>>(){
     if(sql.includes("sqlite_master"))return {results:Object.keys(schema).map(name=>({name})) as unknown as T[]};
     const table=sql.match(/PRAGMA table_info\(([^)]+)\)/)?.[1]??"";
     const columns=[...(schema[table]??[])];
     if(missingAuthority&&table==="position_monitoring_history")return {results:columns.filter(name=>name!=="levels_authority").map(name=>({name})) as unknown as T[]};
     return {results:columns.map(name=>({name})) as unknown as T[]};
    },
   };
   return statement;
  },
 };
 return db as unknown as NonNullable<Env["DB"]>;
}

describe("GET /api/diagnostics production release readiness",()=>{
 it("reports migration 0020 as incomplete when levels_authority is missing",async()=>{
  const response=await worker.fetch(new Request("https://sembang.example/api/diagnostics"),{
   ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",DB:fakeD1(true),
  } as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {status:string;database:{tables:Array<{table:string;ready:boolean;missingColumns:string[]}>}};
  expect(body.status).toBe("incomplete");
  expect(body.database.tables.find(table=>table.table==="position_monitoring_history")).toMatchObject({
   ready:false,missingColumns:["levels_authority"],
  });
 });

 it("reports readiness and the actual Cloudflare deployment version metadata",async()=>{
  const metadata={id:"cf-version-123",tag:"release-test",timestamp:"2026-12-07T10:00:00.000Z"};
  const response=await worker.fetch(new Request("https://sembang.example/api/diagnostics"),{
   ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",DB:fakeD1(),CF_VERSION_METADATA:metadata,
   APP_VERSION:"test-build",
  } as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {status:string;workerVersion:string;deployment:{versionId:string;versionTag:string;createdAt:string};database:{ready:boolean}};
  expect(body.status).toBe("ready");
  expect(body.workerVersion).toBe("test-build");
  expect(body.database.ready).toBe(true);
  expect(body.deployment).toEqual({versionId:metadata.id,versionTag:metadata.tag,createdAt:metadata.timestamp});
 });
});
