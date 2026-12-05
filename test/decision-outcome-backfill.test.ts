import { describe, expect, it, vi } from "vitest";
import { runDecisionOutcomeBackfill } from "../src/calc/decision/journal";
import type { D1Database, D1PreparedStatement } from "../src/types";

function weekdayCandles(latestDate: string) {
  const result=[];
  const cursor=new Date("2026-01-01T00:00:00Z");
  const end=new Date(latestDate+"T00:00:00Z");
  let index=0;
  while(cursor<=end) {
    const day=cursor.getUTCDay();
    if(day!==0&&day!==6) {
      const close=100+index++;
      result.push({date:cursor.toISOString().slice(0,10),timestamp:Math.floor(cursor.getTime()/1000),
        open:close,high:close+2,low:close-2,close,volume:1000});
    }
    cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  return result;
}
function database(rows: unknown[]) {
  const queries:string[]=[];
  const db={
    prepare(sql:string) {
      queries.push(sql);
      const statement={
        bind(..._args:unknown[]){return statement;},
        async all<T>() { return {results:(sql.includes("SELECT j.ticker,COUNT") ? [{ticker:"AAA",unresolved_count:3,oldest_date:"2026-01-02"}] : rows) as T[]}; },
        async first<T>() { return null as T|null; },
        async run(){return {success:true};},
      };
      return statement;
    },
    async batch(statements:D1PreparedStatement[]) { return statements.map(()=>({success:true,meta:{changes:1}})); },
  };
  return {db:db as unknown as D1Database,queries};
}
describe("decision outcome scheduled backfill",()=>{
  it("uses only cached Yahoo candles and caps work at fifty journal rows",async()=>{
    const rows=Array.from({length:51},(_,i)=>({id:"j"+i,ticker:"AAA",as_of_date:"2026-01-02",close:100,stop:95,tp1:105,tp2:110}));
    const state=database(rows);
    const retainedKeys:string[]=[];
    const cache={
      async get(key:string) {
        if(key==="market:yahoo:daily:v5:AAA") return JSON.stringify({
          symbol:"AAA",currency:"USD",exchangeTimezone:"UTC",exchangeName:"NMS",fullExchangeName:"Nasdaq",
          regularMarketPrice:null,regularMarketTime:null,candles:weekdayCandles("2026-04-30"),source:"yahoo",
          fetchedAt:"2026-04-30T00:00:00.000Z",splits:[],
        });
        return null;
      },
      async put(key:string){retainedKeys.push(key);},
    };
    const fetchSpy=vi.spyOn(globalThis,"fetch").mockRejectedValue(new Error("network must not be used"));
    const result=await runDecisionOutcomeBackfill(state.db,cache,Date.parse("2026-04-30T00:30:00Z"));
    expect(result).toMatchObject({status:"complete",tickersSelected:1,tickersLoaded:1,journalRowsProcessed:50});
    expect(result.outcomeRowsUpserted).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(retainedKeys).toContain("market:yahoo:evaluation:v1:AAA");
    fetchSpy.mockRestore();
  });
});
