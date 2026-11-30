import {describe,expect,it,vi} from "vitest";
import {parseCommand} from "../src/commands";
import {executeCommand} from "../src/portfolio";
import type {D1Database,D1PreparedStatement} from "../src/types";

const csv=`ticker,yahoo_symbol,name,type,ccy,qty,avg_cost,vol_class
SPUS,SPUS,Tidal ETF Trust SP Funds S&P 500 Shariah Index Exclusions ETF,etf,USD,15.0997,55.308,normal
NVDA,NVDA,NVIDIA,equity,USD,3,156.42,normal
0482,0482.BMS,MYDCD,equity,MYR,2100,0.55,normal
0480,0480.BMS,SKACAP,equity,MYR,2900,0.39,normal
18003765.FD,-,Maybank Retail Money Market-I Fund,mmf,MYR,2507.8502,1.01,normal`;

const expected=[
  ["SPUS","SPUS","Tidal ETF Trust SP Funds S&P 500 Shariah Index Exclusions ETF","etf","USD",15.0997,55.308,"normal"],
  ["NVDA","NVDA","NVIDIA","equity","USD",3,156.42,"normal"],
  ["0482","0482.KL","MYDCD","equity","MYR",2100,0.55,"normal"],
  ["0480","0480.KL","SKACAP","equity","MYR",2900,0.39,"normal"],
  ["18003765.FD",null,"Maybank Retail Money Market-I Fund","mmf","MYR",2507.8502,1.01,"normal"],
];

describe("five-position portfolio import acceptance",()=>{
  it("parses the supplied positions and builds exact D1 upserts",async()=>{
    const command=parseCommand("/import\n"+csv);
    expect(command.kind).toBe("import");
    if(command.kind!=="import") throw new Error("Expected import command");
    expect(command.rows).toHaveLength(5);
    expect(command.rows.map(r=>r.ticker)).toEqual(["SPUS","NVDA","0482","0480","18003765.FD"]);
    expect(command.rows.map(r=>r.yahooSymbol)).toEqual(["SPUS","NVDA","0482.KL","0480.KL",null]);
    expect(command.rows.map(r=>[r.ticker,r.yahooSymbol,r.name,r.assetType,r.currency,r.qty,r.avgCost,r.volClass])).toEqual(expected);

    const bindings:unknown[][]=[];
    const statements:D1PreparedStatement[]=[];
    const batch=vi.fn(async (items:D1PreparedStatement[])=>{statements.push(...items);return [];});
    const db={
      prepare:vi.fn((sql:string)=>{
        expect(sql).toContain("INSERT INTO holdings");
        return {bind:(...values:unknown[])=>{bindings.push(values);return {} as D1PreparedStatement;}};
      }),
      batch,
    } as unknown as D1Database;

    const reply=await executeCommand(db,command);
    expect(reply).toBe("Imported 5 holdings. Existing matching tickers were replaced with the imported quantities and average costs.");
    expect(batch).toHaveBeenCalledTimes(1);
    expect(statements).toHaveLength(5);
    expect(bindings).toHaveLength(5);
    expect(bindings.map(row=>row.slice(0,8))).toEqual(expected);
  });

  it("renders the exact imported quantities and average costs in /holdings",async()=>{
    const rows=expected.map(row=>({
      ticker:row[0],yahoo_symbol:row[1],name:row[2],asset_type:row[3],currency:row[4],
      qty:row[5],avg_cost:row[6],manual_price:null,vol_class:row[7],
    }));
    const db={
      prepare:vi.fn((sql:string)=>({
        bind:()=>({}),
        all:async()=>({results:sql.includes("FROM holdings")?rows:[]}),
      })),
    } as unknown as D1Database;
    const reply=await executeCommand(db,parseCommand("/holdings"));
    for(const row of expected){
      expect(reply).toContain(`${row[0]} | ${row[2]} | ${row[3]} | ${row[4]} | ${row[5]} | ${Number(row[6]).toFixed(4)}`);
    }
    expect(reply).toContain("Cash: USD 0 | MYR 0");
  });

  it("accepts the supplied Maybank MMF NAV as a manual NAV command",()=>{
    expect(parseCommand("/nav 18003765.FD 1.0169")).toEqual({
      kind:"nav",ticker:"18003765.FD",price:1.0169,
    });
  });
});
