import {describe,expect,it,vi} from "vitest";
import {parseCommand} from "../src/commands";
import {executeCommand} from "../src/portfolio";
import type {D1Database,D1PreparedStatement} from "../src/types";

const csv=`ticker,yahoo_symbol,name,type,ccy,qty,avg_cost,vol_class
SPUS,SPUS,SP Funds S&P 500 Sharia Industry Exclusions ETF,etf,USD,1,1,normal
NVDA,NVDA,NVIDIA Corporation,equity,USD,100,1,high
0482,0482.BMS,Malaysian listed equity,equity,MYR,2100,1,normal
0480,0480.BMS,Malaysian listed equity,equity,MYR,1000,1,normal
MAYBANKMMF,-,Maybank Money Market Fund,mmf,MYR,1,1,low`;

// Synthetic cost/quantity placeholders are intentional: this verifies the five-row
// import contract and D1 upsert mapping, not the user's live portfolio values.
describe("five-position import acceptance contract",()=>{
  it("parses all five asset types/currencies and builds five D1 upserts",async()=>{
    const command=parseCommand("/import\n"+csv);
    expect(command.kind).toBe("import");
    if(command.kind!=="import") throw new Error("Expected import command");
    expect(command.rows).toHaveLength(5);
    expect(command.rows.map(r=>r.ticker)).toEqual(["SPUS","NVDA","0482","0480","MAYBANKMMF"]);
    expect(command.rows.map(r=>r.yahooSymbol)).toEqual(["SPUS","NVDA","0482.KL","0480.KL",null]);
    expect(command.rows[4]).toMatchObject({assetType:"mmf",currency:"MYR"});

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
    expect(bindings[0].slice(0,8)).toEqual(["SPUS","SPUS","SP Funds S&P 500 Sharia Industry Exclusions ETF","etf","USD",1,1,"normal"]);
    expect(bindings[1].slice(0,8)).toEqual(["NVDA","NVDA","NVIDIA Corporation","equity","USD",100,1,"high"]);
    expect(bindings[2].slice(0,8)).toEqual(["0482","0482.KL","Malaysian listed equity","equity","MYR",2100,1,"normal"]);
    expect(bindings[3].slice(0,8)).toEqual(["0480","0480.KL","Malaysian listed equity","equity","MYR",1000,1,"normal"]);
    expect(bindings[4].slice(0,8)).toEqual(["MAYBANKMMF",null,"Maybank Money Market Fund","mmf","MYR",1,1,"low"]);
  });
});
