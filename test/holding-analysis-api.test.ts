import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { ComputedReport } from "../src/calc/report";
import type { D1Database, Env, KVNamespace } from "../src/types";

const report = {
 generatedAt:"2026-12-02T10:00:00.000Z",
 positions:[{name:"ABC Berhad",assetType:"equity",portfolio:{ticker:"ABC",quantity:10}}],
 currencies:[],
} as unknown as ComputedReport;
const newsContext = {
 provider:"Google News RSS + Bing News RSS (+ Yahoo Finance RSS fallback)",
 retrievedAt:"2026-12-02T10:01:00.000Z",
 coverage:{requested:1,successful:1,unavailableTickers:[],partialTickers:[]},
 positions:[{ticker:"ABC",name:"ABC Berhad",newsStatus:"available",articles:[{id:"a",ticker:"ABC",title:"ABC wins a contract",url:"https://example.com/news",publisher:"Example",publishedAt:"2026-12-02T09:00:00.000Z",retrievedAt:"2026-12-02T10:01:00.000Z",freshness:"fresh",ageHours:1,source:"bing_news_rss",categories:["contract_or_order"],headlineTone:"potentially_positive",eventNature:"company_specific",materiality:"medium",thesisRelevance:"direct_fundamental",primarySourceVerified:false}]}],
 limitations:["Discovery only"],
};
const loadPortfolioNews=vi.fn(async(..._args:any[])=>newsContext);
const generateRoutedPortfolioAdvice=vi.fn(async(..._args:any[])=>({ok:true,text:"## Executive view\nReview the current evidence.",provider:"gemini",model:"gemini-3.8-flash"}));
const buildNewsAwarePortfolioDecision=vi.fn((..._args:any[])=>({positions:[{ticker:"ABC",decision:"hold",newsImpact:"context_only"}]}));
const buildReportPositionScenarioContext=vi.fn((..._args:any[])=>[]);
vi.mock("../src/auth",()=>({isAccessConfigured:()=>true,authenticateAccess:vi.fn(async()=>({subject:"owner"}))}));
vi.mock("../src/portfolio",()=>({executeCommand:vi.fn(async(_db:unknown,_command:unknown,_cache:unknown,formatter?: (value:ComputedReport,fallback:string)=>Promise<string>)=>formatter?formatter(report,"fallback"):"ok")}));
vi.mock("../src/news/context",()=>({loadPortfolioNews:(...args:any[])=>loadPortfolioNews(...args)}));
vi.mock("../src/ai/router",()=>({generateRoutedPortfolioAdvice:(...args:any[])=>generateRoutedPortfolioAdvice(...args)}));
vi.mock("../src/calc/news-assessment",()=>({buildNewsAwarePortfolioDecision:(...args:any[])=>buildNewsAwarePortfolioDecision(...args)}));
vi.mock("../src/calc/position-scenarios",()=>({buildReportPositionScenarioContext:(...args:any[])=>buildReportPositionScenarioContext(...args)}));
vi.mock("../src/data/fx",()=>({getUsdMyrRate:vi.fn(async()=>{throw new Error("FX unavailable")})}));

function makeDb(){
 const inserted:unknown[][]=[];
 const db={
  prepare(sql:string){
   let values:unknown[]=[];
   return {
    bind(...args:unknown[]){values=args;return this},
    async first<T>():Promise<T|null>{
     if(sql.includes("FROM holdings"))return {ticker:"ABC",name:"ABC Berhad",asset_type:"equity",qty:10} as T;
     if(sql.includes("chat_rate_limit_counters"))return {request_count:1} as T;
     return null;
    },
    async all<T>():Promise<{results:T[]}>{return {results:[]} },
    async run(){if(sql.startsWith("INSERT INTO holding_ai_analyses"))inserted.push(values);return {success:true,meta:{changes:1}};},
   };
  },
  async batch(){return []},
 };
 return {db:db as unknown as D1Database,inserted};
}
function makeEnv(db:D1Database):Env{
 const cache:KVNamespace={async get(){return null},async put(){}};
 return {DB:db,CACHE:cache,GEMINI_API_KEY:"test-key",ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env;
}
describe("per-holding saved AI analysis",()=>{
 beforeEach(()=>{vi.clearAllMocks()});
 it("locks the create-analysis response field names used by the frontend",async()=>{
  const {db,inserted}=makeDb();
  const response=await worker.fetch(new Request("https://sembang.example/api/positions/ABC/analyse",{method:"POST",headers:{Origin:"https://sembang.example","Content-Type":"application/json"},body:"{}"}),makeEnv(db));
  expect(response.status).toBe(201);
  const body=await response.json() as {analysis:Record<string,unknown>};
  expect(Object.keys(body)).toEqual(["analysis"]);
  expect(Object.keys(body.analysis).sort()).toEqual(["createdAt","decision","id","model","newsRetrievedAt","newsSnapshot","promptVersion","provider","reportGeneratedAt","text","ticker"]);
  expect(body.analysis.ticker).toBe("ABC");
  expect(body.analysis.text).toContain("Executive view");
  expect((body.analysis.newsSnapshot as {positions:unknown[]}).positions).toHaveLength(1);
  expect(loadPortfolioNews).toHaveBeenCalledWith(expect.objectContaining({positions:[expect.objectContaining({portfolio:expect.objectContaining({ticker:"ABC"})})]}),expect.anything(),expect.any(Function),expect.any(Date),true);
  expect(generateRoutedPortfolioAdvice).toHaveBeenCalledTimes(1);
  expect(inserted).toHaveLength(1);
  expect(inserted[0]).toHaveLength(12);
  expect(inserted[0][5]).toBe("portfolio_prompt_v2.6");
  expect(body.analysis).toMatchObject({provider:"gemini",model:"gemini-3.8-flash",promptVersion:"portfolio_prompt_v2.6"});
 });
 it("locks the saved-history envelope and returns an empty collection for a new holding",async()=>{
  const {db}=makeDb();
  const response=await worker.fetch(new Request("https://sembang.example/api/positions/ABC/analyses"),makeEnv(db));
  expect(response.status).toBe(200);
  const body=await response.json() as {ticker:string;analyses:unknown[]};
  expect(Object.keys(body).sort()).toEqual(["analyses","ticker"]);
  expect(body).toMatchObject({ticker:"ABC",analyses:[]});
 });
});
