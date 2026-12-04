import { describe, expect, it, vi } from "vitest";
import { executeCommand } from "../src/portfolio";
import type { D1Database, D1PreparedStatement } from "../src/types";

function holdingDb(ticker:string,asset_type:string):D1Database{
 let sql="";
 const statement={
  bind(){return statement},
  async first<T=Record<string,unknown>>():Promise<T|null>{
   if(sql.startsWith("SELECT sellable FROM instrument_config"))return {sellable:0} as T;
   return {ticker,asset_type,currency:"MYR",qty:2507.8502,avg_cost:1.01,yahoo_symbol:null,name:"Maybank Retail Money Market-I Fund",manual_price:1.0169,vol_class:"low"} as T;
  },
  async all(){return{results:[]}},
  async run(){return{success:true,meta:{changes:0}}},
 } as unknown as D1PreparedStatement;
 return {prepare:vi.fn((query:string)=>{sql=query;return statement}),batch:vi.fn(async()=>[])} as unknown as D1Database;
}

describe("position sellability safeguards",()=>{
 it("blocks a sell from the instrument configuration before any write",async()=>{
  const db=holdingDb("18003765.FD","mmf");
  await expect(executeCommand(db,{kind:"sell",ticker:"18003765.FD",qty:100,price:1.0169,fee:0})).rejects.toThrow("18003765.FD is marked non-sellable");
  expect(db.batch).not.toHaveBeenCalled();
 });
});
