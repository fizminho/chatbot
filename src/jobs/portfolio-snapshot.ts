import { executeCommand } from "../portfolio";
import { runDecisionOutcomeBackfill } from "../calc/decision/journal";
import { persistDecisionMonitoringTriggers } from "../calc/decision/triggers";
import { loadDecisionNews } from "../news/decision-context";
import { malaysiaDate } from "../time";
import type { ComputedReport } from "../calc/report";
import type { D1Database, Env } from "../types";

export async function runDailyPortfolioSnapshot(env:Env,scheduledTime:number):Promise<void>{
 if(!env.DB)throw new Error("Daily portfolio snapshot skipped: D1 binding is unavailable.");
 const captured:{report:ComputedReport|null}={report:null};
 // The same deterministic report path records position monitoring and trailing state.
 await executeCommand(env.DB,{kind:"report"},env.CACHE,async computed=>{captured.report=computed;return "";},{newsLoader:report=>loadDecisionNews(report,env)});
 if(!captured.report)throw new Error("Daily portfolio value snapshot skipped: report unavailable.");
 const triggers=await persistDecisionMonitoringTriggers(env.DB,captured.report,scheduledTime);
 console.info("Decision monitoring trigger evaluation completed",triggers);
 const outcomes=await runDecisionOutcomeBackfill(env.DB,env.CACHE,scheduledTime);
 console.info("Decision Engine outcome backfill completed",outcomes);
 await persistPortfolioValueSnapshots(env.DB,captured.report,scheduledTime);
 console.info("Daily portfolio and position snapshots completed",{scheduledAt:new Date(scheduledTime).toISOString()});
}

async function persistPortfolioValueSnapshots(db:D1Database,report:ComputedReport,scheduledTime:number):Promise<void>{
 const snapshotDate=malaysiaDate(scheduledTime),recordedAt=new Date(scheduledTime).toISOString();
 const positions=report.positions;
 for(const currency of report.currencies){
  const members=positions.filter(position=>position.portfolio.currency===currency.currency&&position.portfolio.quantity>0);
  const priced=members.filter(position=>position.portfolio.marketValue!==null);
  const unpriced=members.length-priced.length;
  const completeness=currency.totalValue===null?"incomplete":members.some(position=>position.source==="manual")?"manual_data":"complete";
  const previous=await db.prepare("SELECT recorded_at FROM portfolio_value_history WHERE currency=? AND snapshot_date<? ORDER BY snapshot_date DESC LIMIT 1").bind(currency.currency,snapshotDate).first<{recorded_at:string}>();
  const previousTime=previous?.recorded_at??null;
  const flow=await db.prepare("SELECT COALESCE(SUM(amount),0) AS amount FROM cash_movements WHERE currency=? AND movement_type IN ('opening_balance','deposit','withdrawal','adjustment') AND ts>? AND ts<=?").bind(currency.currency,previousTime??"0000-01-01T00:00:00.000Z",recordedAt).first<{amount:number}>();
  const investedValue=priced.reduce((sum,position)=>sum+(position.portfolio.marketValue??0),0);
  await db.prepare("INSERT INTO portfolio_value_history(currency,snapshot_date,recorded_at,total_value,invested_value,cash_balance,net_external_flow,position_count,priced_positions,unpriced_positions,completeness) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(currency,snapshot_date) DO UPDATE SET recorded_at=excluded.recorded_at,total_value=excluded.total_value,invested_value=excluded.invested_value,cash_balance=excluded.cash_balance,net_external_flow=excluded.net_external_flow,position_count=excluded.position_count,priced_positions=excluded.priced_positions,unpriced_positions=excluded.unpriced_positions,completeness=excluded.completeness")
   .bind(currency.currency,snapshotDate,recordedAt,currency.totalValue,investedValue,currency.cash,flow?.amount??0,members.length,priced.length,unpriced,completeness).run();
 }
}
